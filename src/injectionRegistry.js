const { hashStr } = require('./poolKernel');
const { domainFrozenDto } = require('./domainRegistry');
const {
  BRIDGE_BOOK_NAME,
  LEGACY_BRIDGE_BOOK_NAME,
  BRIDGE_ENTRY_NAME,
  LEGACY_BRIDGE_ENTRY_NAME,
  isStandaloneBridgeBookName,
  extractBridgeSlotVarKey
} = require('./catalog/worldbookTitleCatalog');
const BOOK_INJECTION_SLOT = Object.freeze({
  domainId: 'book', varKey: 'astaria_book_inject', entryName: '[DLC][扩展][书籍按需注入]', depth: 0, order: 508,
  receiptSource: 'rendered', receiptKinds: Object.freeze(['passive']),
  renderPrompt: ({ delivery }) => delivery?.slotTexts?.book || ''
});
const BOOK_SHOP_SLOT = Object.freeze({
  domainId: 'bookShop', ownerDomainId: 'book', slotId: 'bookShop',
  varKey: 'astaria_book_shop_inject', entryName: '[DLC][扩展][书店目录与购书引导]', depth: 0, order: 509,
  renderPrompt: ({ output }) => output?.shopPrompt || ''
});

function createInjectionRegistry(domains, readDomainEnabled) {
  const slots = new Map();
  const deliverySlotId = Symbol('material delivery');
  const serviceOwner = Symbol('internal injection service');
  const standaloneOwner = Symbol('standalone registry');
  const slotOwners = new WeakMap();
  const retiredKeys = new Set(domains ? ['astaria_weather_inject', 'astaria_creature_inject'] : []);
  let breakdown = domainFrozenDto({ slots: [], totalTokens: 0 });
  function installSlot(spec, identity, owner) {
    const { domainId } = spec;
    const ownerDomainId = spec.ownerDomainId ?? domainId;
    if (typeof domainId !== 'string' || !/^[a-z][a-zA-Z0-9_]*$/.test(domainId) || typeof spec.renderPrompt !== 'function') {
      throw new TypeError('Invalid injection slot');
    }
    if (typeof ownerDomainId !== 'string' || !/^[a-z][a-z0-9_]*$/.test(ownerDomainId)) {
      throw new TypeError('Invalid injection slot');
    }
    const previous = slots.get(identity);
    const builtin = domainId === 'weather' || domainId === 'creature';
    const uid = spec.uid ?? (builtin ? Number(domainId === 'creature') : 2 + (hashStr(spec.slotId ?? domainId) >>> 0));
    const varKey = spec.varKey ?? (builtin ? `astaria_${domainId}_inject` : `astaria_inject_${domainId}`);
    if (!Number.isSafeInteger(uid) || uid < 0 || typeof varKey !== 'string' || !/^[a-z][a-z0-9_]*$/.test(varKey)) throw new TypeError('Invalid injection slot declaration');
    if ([...slots.values()].some(slot => slot.uid === uid && slots.get(identity) !== slot)) throw new Error('Injection UID collision');
    if ([...slots.values()].some(slot => slot.varKey === varKey && slots.get(identity) !== slot)) throw new Error('Injection varKey collision');
    owner ??= requireOwner(ownerDomainId);
    if (previous && isActive(previous) && slotOwners.get(previous) !== owner) throw new Error('Injection slot identity collision');
    const receiptSlotIds = spec.receiptSlotIds ?? [domainId];
    const receiptKinds = spec.receiptKinds ?? null;
    if (!Array.isArray(receiptSlotIds) || receiptSlotIds.some(id => typeof id !== 'string' || !id)
      || receiptKinds != null && (!Array.isArray(receiptKinds) || receiptKinds.some(kind => typeof kind !== 'string' || !kind))) {
      throw new TypeError('Invalid injection receipt declaration');
    }
    const slot = Object.freeze({ ...spec, ownerDomainId, uid, varKey, receiptSlotIds: Object.freeze([...receiptSlotIds]),
      receiptKinds: receiptKinds && Object.freeze([...receiptKinds]) });
    if (previous && previous.varKey !== slot.varKey) retiredKeys.add(previous.varKey);
    slots.set(identity, slot);
    slotOwners.set(slot, owner);
    retiredKeys.delete(slot.varKey);
    return () => {
      if (slots.get(identity) !== slot) return false;
      retiredKeys.add(slot.varKey);
      return slots.delete(identity);
    };
  }
  function requireOwner(domainId) {
    if (!domains) return standaloneOwner;
    const owner = domains.getDescriptor(domainId);
    if (owner?.id !== domainId) throw new Error(`Injection slot requires registered domain: ${domainId}`);
    return owner;
  }
  function registerSlot(spec) {
    return installSlot(spec, spec.domainId);
  }
  // Public delivery declarations are domain-owned just like ordinary slots.
  // uid/varKey/order remain overrideable while omitted fields retain legacy defaults.
  function registerDeliverySlot(declaration) {
    if (!declaration || typeof declaration !== 'object') throw new TypeError('Invalid delivery slot declaration');
    if (!/^[a-z][a-z0-9_]*$/.test(declaration.domainId || '') || typeof declaration.renderPrompt !== 'function') {
      throw new TypeError('Invalid delivery slot declaration');
    }
    const identity = declaration.slotId ?? declaration.domainId;
    if (typeof identity !== 'string' || !/^[a-z][a-z0-9_]*$/.test(identity)) throw new TypeError('Invalid delivery slot identity');
    if (declaration.receiptSource != null && declaration.receiptSource !== 'rendered') throw new TypeError('Invalid delivery receipt source');
    return installSlot({ receiptSlotIds: [identity], ...declaration, receiptSource: 'rendered' }, identity);
  }
  const weatherSlot = { domainId: 'weather', entryName: BRIDGE_ENTRY_NAME, depth: 0, order: 504, allowInPureChassis: true,
    renderPrompt: ({ output }) => output?.prompt || '' };
  const creatureSlot = { domainId: 'creature', entryName: '[DLC][生物][前端生物生态注入]', depth: 0, order: 505,
    receiptSource: 'creature', receiptSlotIds: ['creature'],
    renderPrompt: ({ output }) => output?.prompt || '' };
  // Reserve the shared material wire before attaching any domain declarations.
  installSlot({ domainId: 'material', entryName: '[DLC][扩展][前端风物材料注入]', depth: 0, order: 507,
    receiptSlotIds: ['material'], receiptSource: 'delivery', deliveryVisibility: true,
    renderPrompt: ({ output, delivery }) => delivery?.text ?? output?.promptText ?? '' }, deliverySlotId, serviceOwner);
  if (domains?.bindLifecycle) domains.bindLifecycle(spec => {
    // The lifecycle callback receives the new descriptor before it is published.
    const fallback = spec.id === 'weather' ? weatherSlot : spec.id === 'creature' ? creatureSlot : null;
    const disposers = [];
    if (spec.injectionSlot || fallback) {
      disposers.push(installSlot({ ...fallback, ...spec.injectionSlot, domainId: spec.id, ownerDomainId: spec.id }, spec.id, spec));
    }
    if (Array.isArray(spec.extraInjectionSlots)) {
      for (const extra of spec.extraInjectionSlots) {
        if (!extra || typeof extra !== 'object') continue;
        const extraIdentity = extra.slotId ?? extra.domainId;
        disposers.push(installSlot({ ...extra, ownerDomainId: spec.id }, extraIdentity, spec));
      }
    }
    if (!disposers.length) return;
    return () => {
      let removed = false;
      for (const dispose of disposers) removed = dispose() || removed;
      return removed;
    };
  });
  else { registerSlot(weatherSlot); registerSlot(creatureSlot); }
  function registerSummarySlot() {
    return installSlot({ domainId:'extensions',entryName:'[DLC][扩展][前端自定义域汇总注入]',depth:0,order:506,
      renderPrompt:({domainOutputs,estimateTokens})=>{
        const truncate=(text,limit)=>{let lo=0,hi=text.length;while(lo<hi){const n=Math.ceil((lo+hi)/2);if(estimateTokens(text.slice(0,n))<=limit)lo=n;else hi=n-1;}return text.slice(0,lo);};
        let perDomainTruncated = false;
        const parts=Object.keys(domainOutputs).sort().flatMap(id=>{
          const raw = domainOutputs[id]?.customSummary;
          if (!raw) return [];
          const cut = truncate(raw, 200);
          if (cut.length < raw.length) perDomainTruncated = true;
          return [cut];
        });
        const joined = parts.join('\n');
        const rawTokens = joined ? estimateTokens(joined) : 0;
        const finalOut = truncate(joined, 450);
        return {
          text: finalOut,
          meta: {
            truncated: rawTokens > 450 || perDomainTruncated || finalOut.length < joined.length,
            rawTokens
          }
        };
      }}, 'extensions', serviceOwner);
  }
  function isActive(slot) {
    const owner = slotOwners.get(slot);
    const ownerId = slot.ownerDomainId || slot.domainId;
    return owner === serviceOwner || owner === standaloneOwner || Boolean(owner && domains?.getDescriptor(ownerId) === owner);
  }
  function domainEnabled(id, isDomainEnabled) {
    const descriptor = domains?.getDescriptor(id);
    if (domains && descriptor?.id !== id) return false;
    return isDomainEnabled ? Boolean(isDomainEnabled(id)) : descriptor?.defaultEnabled !== false;
  }
  function isEnabled(slot, isDomainEnabled) {
    const owner = slotOwners.get(slot);
    const ownerId = slot.ownerDomainId || slot.domainId;
    return isActive(slot) && (owner === serviceOwner || owner === standaloneOwner
      || slot.allowWhenDomainDisabled === true || domainEnabled(ownerId, isDomainEnabled));
  }
  const ordered = () => [...slots.values()].filter(isActive).sort((a, b) => a.uid - b.uid);
  function retiredVarKeys() {
    return [...retiredKeys, ...[...slots.values()].filter(slot => !isActive(slot)).map(slot => slot.varKey)];
  }
  const listVarKeys = () => [...new Set([...ordered().map(slot => slot.varKey), ...retiredVarKeys()])];
  function worldbookEntries(isDomainEnabled) {
    return ordered().map(slot => ({
      uid: slot.uid, name: slot.entryName, enabled: isEnabled(slot, isDomainEnabled),
      strategy: { type: 'constant', keys: [], keys_secondary: { logic: 'and_any', keys: [] }, scan_depth: 'same_as_global' },
      position: { type: 'at_depth', role: 'system', depth: slot.depth, order: slot.order },
      content: ["<%- (function () {", `  const w = getLocalVar('${slot.varKey}', { defaults: {} }) || {};`,
        "  if (!w || !w.text) return '';", '  return w.text;', '})() _%>'].join('\n'),
      probability: 100, recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
      effect: { sticky: null, cooldown: null, delay: null }, extra: { source: 'astaria-weather', version: '1.3.2' }
    }));
  }
  async function unbindLegacyBridgeBooks(host) {
    if (!host?.getGlobalWorldbookNames || !host?.rebindGlobalWorldbooks) {
      return { ok: false, unboundBooks: [], reason: 'no_api' };
    }
    try {
      const globals = (await host.getGlobalWorldbookNames() || []).map(String);
      const removed = globals.filter(isStandaloneBridgeBookName);
      if (removed.length > 0) {
        await host.rebindGlobalWorldbooks(globals.filter(n => !isStandaloneBridgeBookName(n)));
      }
      return { ok: true, unboundBooks: removed };
    } catch (error) {
      return { ok: false, unboundBooks: [], reason: error.message };
    }
  }
  async function ensureBridgeWorldbookSlots(host, isDomainEnabled = readDomainEnabled, opts = null) {
    if (!host?.getWorldbook) return { ok: false, bookName: BRIDGE_BOOK_NAME, reason: 'no_api' };
    try {
      const entries = worldbookEntries(isDomainEnabled);
      const activeNonBridgeNames = new Set();
      let globals = null;
      const preScanned = Array.isArray(opts?.scannedRows)
        ? opts.scannedRows.filter(r => r && typeof r === 'object' && !isStandaloneBridgeBookName(r._world || r.world || ''))
        : null;
      const hasNameResolvers = Boolean(host.getCharWorldbookNames || host.getChatWorldbookName || host.getGlobalWorldbookNames);
      if (!preScanned && typeof host.getCharWorldbookNames === 'function') {
        try {
          const cb = await host.getCharWorldbookNames('current');
          if (cb?.primary && !isStandaloneBridgeBookName(cb.primary)) activeNonBridgeNames.add(String(cb.primary));
          if (Array.isArray(cb?.additional)) {
            cb.additional.forEach(n => { if (n && !isStandaloneBridgeBookName(n)) activeNonBridgeNames.add(String(n)); });
          }
        } catch { /* ignore */ }
      }
      if (!preScanned && typeof host.getChatWorldbookName === 'function') {
        try {
          const chatBook = await host.getChatWorldbookName('current');
          if (chatBook && !isStandaloneBridgeBookName(chatBook)) activeNonBridgeNames.add(String(chatBook));
        } catch { /* ignore */ }
      }
      if (typeof host.getGlobalWorldbookNames === 'function') {
        try {
          const gb = await host.getGlobalWorldbookNames();
          if (Array.isArray(gb)) {
            globals = gb.map(String);
            if (!preScanned) globals.forEach(n => { if (n && !isStandaloneBridgeBookName(n)) activeNonBridgeNames.add(n); });
          }
        } catch { /* ignore */ }
      }

      if (preScanned || (hasNameResolvers && activeNonBridgeNames.size > 0)) {
        const foundVarKeys = new Map();
        let mergedPrimaryBook = '';
        if (preScanned) {
          for (const row of preScanned) {
            const varKey = extractBridgeSlotVarKey(row);
            if (!varKey) continue;
            const wbName = String(row._world || row.world || '').trim();
            if (!mergedPrimaryBook && wbName) mergedPrimaryBook = wbName;
            const rowEnabled = row.disable !== true && row.disabled !== true && row.enabled !== false;
            const prev = foundVarKeys.get(varKey);
            if (!prev || (!prev.enabled && rowEnabled)) {
              foundVarKeys.set(varKey, { enabled: rowEnabled, bookName: wbName });
            }
          }
        } else {
          for (const wbName of activeNonBridgeNames) {
            const rows = await Promise.resolve().then(() => host.getWorldbook(wbName)).catch(() => null);
            if (!Array.isArray(rows)) continue;
            for (const row of rows) {
              const varKey = extractBridgeSlotVarKey(row);
              if (!varKey) continue;
              if (!mergedPrimaryBook) mergedPrimaryBook = wbName;
              const rowEnabled = row.disable !== true && row.disabled !== true && row.enabled !== false;
              const prev = foundVarKeys.get(varKey);
              if (!prev || (!prev.enabled && rowEnabled)) {
                foundVarKeys.set(varKey, { enabled: rowEnabled, bookName: wbName });
              }
            }
          }
        }
        if (foundVarKeys.size > 0) {
          const unboundLegacyBooks = [];
          let lingeringBridgeBooks = [];
          if (Array.isArray(globals)) {
            const bridgeGlobals = globals.filter(isStandaloneBridgeBookName);
            if (bridgeGlobals.length > 0) {
              if (typeof host.rebindGlobalWorldbooks === 'function') {
                await host.rebindGlobalWorldbooks(globals.filter(n => !isStandaloneBridgeBookName(n)));
                unboundLegacyBooks.push(...bridgeGlobals);
              } else {
                lingeringBridgeBooks = bridgeGlobals;
              }
            }
          }
          const missingSlots = [];
          for (const slot of ordered()) {
            const hit = foundVarKeys.get(slot.varKey);
            const requiredNow = isEnabled(slot, isDomainEnabled);
            if ((!hit || !hit.enabled) && requiredNow) {
              missingSlots.push(slot.varKey);
            }
          }
          if (missingSlots.length > 0) {
            return {
              ok: false,
              mode: 'merged',
              bookName: mergedPrimaryBook || BRIDGE_BOOK_NAME,
              reason: 'merged_slots_disabled',
              missingSlots,
              ...(unboundLegacyBooks.length ? { unboundLegacyBooks } : {}),
              ...(lingeringBridgeBooks.length ? { lingeringBridgeBooks } : {})
            };
          }
          return {
            ok: true,
            mode: 'merged',
            bookName: mergedPrimaryBook || BRIDGE_BOOK_NAME,
            ...(unboundLegacyBooks.length ? { unboundLegacyBooks } : {}),
            ...(lingeringBridgeBooks.length ? { lingeringBridgeBooks } : {})
          };
        }
      }

      if (!host.createOrReplaceWorldbook) return { ok: false, bookName: BRIDGE_BOOK_NAME, reason: 'no_api' };
      const existing = await Promise.resolve().then(() => host.getWorldbook(BRIDGE_BOOK_NAME)).catch(() => []);
      if (!Array.isArray(existing) || existing.length !== entries.length || entries.some(entry => !existing.some(old =>
        old?.uid === entry.uid && old.name === entry.name && old.content === entry.content && old.enabled === entry.enabled
        && old.position?.depth === entry.position.depth && old.position?.order === entry.position.order))) {
        await host.createOrReplaceWorldbook(BRIDGE_BOOK_NAME, entries);
      }
      if (host.getGlobalWorldbookNames && host.rebindGlobalWorldbooks) {
        const curGlobals = Array.isArray(globals) ? globals : (await host.getGlobalWorldbookNames() || []).map(String);
        const hasNew = curGlobals.includes(BRIDGE_BOOK_NAME);
        const hasLegacy = curGlobals.includes(LEGACY_BRIDGE_BOOK_NAME);
        if (!hasNew || hasLegacy) {
          await host.rebindGlobalWorldbooks([...curGlobals.filter(n => !isStandaloneBridgeBookName(n)), BRIDGE_BOOK_NAME]);
        }
      }
      return { ok: true, bookName: BRIDGE_BOOK_NAME };
    } catch (error) { return { ok: false, bookName: BRIDGE_BOOK_NAME, reason: error.message }; }
  }
  function renderAll(turnCtx, envView, domainOutputs = {}, estimateTokens, delivery, isDomainEnabled = readDomainEnabled) {
    // Shared slots must not resurrect silent output from a disabled provider.
    const serviceOutputs = domains ? Object.fromEntries(Object.entries(domainOutputs)
      .filter(([id]) => domainEnabled(id, isDomainEnabled))) : domainOutputs;
    // Clear retired wires transactionally on every projection (including after a failed write).
    const patch = Object.fromEntries(retiredVarKeys().map(key => [key, { msgId: turnCtx.msgId, text: '' }]));
    const receipts = [];
    const auditSlots = turnCtx.auditInjection ? [] : null;
    // Keep the legacy two-slot breakdown unchanged until the material domain has a runtime output.
    const visibleSlots = ordered().filter(slot => {
      if (!slot.deliveryVisibility || Object.hasOwn(domainOutputs, slot.domainId) || (slot.receiptSource === 'delivery'
        ? delivery?.text : slot.receiptSlotIds.some(id => delivery?.slotTexts?.[id]))) return true;
      patch[slot.varKey] = { msgId: turnCtx.msgId, text: '' };
      return false;
    });
    const readings = visibleSlots.map(slot => {
      const outputs = slotOwners.get(slot) === serviceOwner ? serviceOutputs : domainOutputs;
      const ownerId = slot.ownerDomainId || slot.domainId;
      let enabled = isEnabled(slot, isDomainEnabled) && (!turnCtx.pureChassisMode || slot.allowInPureChassis === true);
      const value = enabled ? slot.renderPrompt({ estimateTokens, turnCtx, envView, domainOutputs: outputs, delivery, output: outputs[ownerId] ?? outputs[slot.domainId] }) : '';
      enabled = enabled && isEnabled(slot, isDomainEnabled);
      const { text = '', meta = {} } = !enabled ? {} : typeof value === 'string' ? { text: value } : value || {};
      const { truncated, rawTokens, ...wireMeta } = meta || {};
      patch[slot.varKey] = { ...wireMeta, msgId: turnCtx.msgId, text };
      auditSlots?.push({ slotId: slot.slotId ?? slot.domainId, varKey: slot.varKey, label: slot.entryName });
      if (text) for (const row of delivery?.receipts || []) {
        if (!slot.receiptSlotIds.includes(row.slotId) || (slot.receiptKinds && !slot.receiptKinds.includes(row.kind))) continue;
        const expected = slot.receiptSource === 'delivery' && row.slotId === 'material' ? delivery.text
          : slot.receiptSource === 'creature' && row.slotId === 'creature' ? delivery.creatureText
            : slot.receiptSource === 'rendered' && Object.hasOwn(delivery.slotTexts || {}, row.slotId)
              ? delivery.slotTexts[row.slotId] : undefined;
        if (text === expected && !receipts.includes(row)) receipts.push(row);
      }
      const tokens = estimateTokens(text);
      return { id: slot.domainId, slotId: slot.slotId ?? slot.domainId, domainId: slot.domainId, ownerDomainId: ownerId,
        varKey: slot.varKey, label: slot.entryName, enabled, chars: text.length, tokens,
        truncated: Boolean(truncated), rawTokens: Number.isFinite(rawTokens) ? rawTokens : tokens };
    });
    return { patch, receipts, ...(auditSlots && { auditSlots }), breakdown: { pureChassisMode: turnCtx.pureChassisMode, slots: readings,
      totalTokens: readings.reduce((sum, item) => sum + item.tokens, 0) } };
  }
  return Object.freeze({ registerSummarySlot, registerSlot, registerDeliverySlot, ensureBridgeWorldbookSlots, unbindLegacyBridgeBooks, renderAll,
    listSlots: ordered, listVarKeys, getTokenBreakdown: () => breakdown,
    publishBreakdown: value => { breakdown = domainFrozenDto(value); } });
}

module.exports = { createInjectionRegistry, BRIDGE_BOOK_NAME, LEGACY_BRIDGE_BOOK_NAME, BRIDGE_ENTRY_NAME, LEGACY_BRIDGE_ENTRY_NAME, BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT };
