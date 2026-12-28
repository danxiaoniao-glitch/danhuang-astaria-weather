const { hashStr } = require('./poolKernel');
const { domainFrozenDto } = require('./domainRegistry');
const {
  BRIDGE_BOOK_NAME,
  LEGACY_BRIDGE_BOOK_NAME,
  BRIDGE_ENTRY_NAME,
  LEGACY_BRIDGE_ENTRY_NAME,
  isStandaloneBridgeBookName,
  extractBridgeSlotVarKey,
  isBridgeEntry,
  worldbookHasManagedKey,
  readWorldbookPackFirstLineHeader,
  worldbookDlcTitle,
  readWorldbookRowTitle,
  isStructuredWorldbookTitle
} = require('./catalog/worldbookTitleCatalog');

function injectionIsRowEnabled(row) {
  return Boolean(row && typeof row === 'object' && row.disable !== true && row.disabled !== true && row.enabled !== false);
}

function injectionIsWeatherBridgeRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (extractBridgeSlotVarKey(row) === 'astaria_weather_inject') return true;
  const nm = readWorldbookRowTitle(row);
  return nm === '前端天象同步注入' || nm === '前端同步注入' || /\[(?:前端同步注入|前端天象同步注入)\]/u.test(nm);
}

function injectionIsAstariaLoreRow(rawEntry) {
  if (!rawEntry || typeof rawEntry !== 'object' || isBridgeEntry(rawEntry)) return false;
  if (worldbookHasManagedKey(rawEntry)) return true;
  if (readWorldbookPackFirstLineHeader(rawEntry.content)) return true;
  const title = readWorldbookRowTitle(rawEntry);
  if (isStructuredWorldbookTitle(title)) return true;
  return /^(?:世界天象总览|世界总览)(?:\s*v?\d+\.\d+\.\d+)?$/iu.test(worldbookDlcTitle(title));
}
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

// Only explicit, activated role profiles qualify. Never evaluate EJS, infer a name
// from a trigger/pack label, or keep host entry objects beyond this callback.
function extractActivatedRoleCandidate(row) {
  if (!injectionIsRowEnabled(row) || row.constant || row.strategy?.type === 'constant') return null;
  const keys = row.key ?? row.strategy?.keys;
  if (!Array.isArray(keys) || !keys.some(k => typeof k === 'string' && k.trim())) return null;
  const title = worldbookDlcTitle(readWorldbookRowTitle(row));
  const match = /^\[DLC\]\[(特殊角色|角色)\]\s*\S/u.exec(title);
  if (!match || /任务板|任务助手|情报板|系统定义|角色设定集|势力|地理|(?<!<)种族|地点|武器|装备/u.test(title)) return null;
  const tier = match[1] === '特殊角色' ? 'special' : 'normal';
  const body = typeof row.content === 'string' ? row.content : '';
  const profiles = [...body.matchAll(/"characterName"\s*:\s*"([^"\r\n]+)"/gu)];
  if (profiles.length > 1) return null;
  const name = (profiles[0]?.[1] ?? body.match(/^[ \t]*(?:-\s*)?姓名[：:][ \t]*([^\r\n]+)/mu)?.[1]
    ?? body.match(/^(?:---\s*)?([^\r\n:：]+)[：:]\s*\n\s*(?:档案|基本信息|基础信息|种族)[：:]/u)?.[1] ?? '').trim();
  if (!(/^[\p{L}][\p{L}·・' -]{0,31}$/u.test(name) && !/任务|公告栏|系统|势力|种族|地点|未知|发布人|角色名|设定|委托板/u.test(name))) {
    return null;
  }
  return { name, tier };
}

function injectionPublisherName(row) {
  return extractActivatedRoleCandidate(row)?.name || '';
}

function selectCommissionPublishers(activatedRows, statData) {
  const rows = Array.isArray(activatedRows) ? activatedRows : [];
  const special = [];
  const normal = [];
  const seen = new Set();
  for (const row of rows) {
    const parsed = extractActivatedRoleCandidate(row);
    if (!parsed || seen.has(parsed.name)) continue;
    seen.add(parsed.name);
    if (parsed.tier === 'special') special.push(parsed);
    else normal.push(parsed);
  }
  const ordered = [...special, ...normal];
  const relations = (statData && typeof statData === 'object')
    ? (statData.关系列表 ?? statData.raw?.关系列表 ?? statData.stat_data?.关系列表 ?? null)
    : null;
  const relMap = (relations && typeof relations === 'object' && !Array.isArray(relations)) ? relations : null;
  const eligible = [];
  for (const candidate of ordered) {
    if (relMap && Object.prototype.hasOwnProperty.call(relMap, candidate.name)) {
      const rec = relMap[candidate.name];
      if (rec && typeof rec === 'object') {
        if (rec._隐藏 === true) continue;
        if (rec.在场 === true) continue;
      }
    }
    eligible.push(candidate);
  }
  return eligible;
}

function injectionBindPublisher(events, subscribe, readWindow, estimateTokens) {
  if (!events.GENERATION_STARTED || !events.WORLD_INFO_ACTIVATED || !events.GENERATE_AFTER_DATA) return;
  let listening = false, nominee = '', activatedRoleRows = [];
  const close = () => { listening = false; nominee = ''; activatedRoleRows = []; };
  for (const key of ['CHAT_CHANGED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED',
    'MESSAGE_RECEIVED', 'GENERATION_ENDED', 'GENERATION_STOPPED']) {
    if (events[key]) subscribe(events[key], close);
  }
  // Regenerate can remove the previous reply between STARTED and the fresh WI scan.
  if (events.MESSAGE_DELETED) subscribe(events.MESSAGE_DELETED, () => { nominee = ''; activatedRoleRows = []; });
  subscribe(events.GENERATION_STARTED, (type, options, dryRun) => {
    close();
    listening = !dryRun && !options?.quiet_prompt && !['quiet', 'impersonate'].includes(type);
  });
  subscribe(events.WORLD_INFO_ACTIVATED, rows => {
    if (!listening) return;
    nominee = '';
    activatedRoleRows = [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const candidate = extractActivatedRoleCandidate(row);
        if (!candidate) continue;
        if (!nominee) nominee = candidate.name;
        activatedRoleRows.push({
          name: readWorldbookRowTitle(row),
          comment: row.comment,
          key: Array.isArray(row.key) ? row.key.slice() : (Array.isArray(row.strategy?.keys) ? row.strategy.keys.slice() : ['role']),
          content: `姓名: ${candidate.name}`
        });
      }
    }
  });
  subscribe(events.GENERATE_AFTER_DATA, (data, dryRun) => {
    const name = nominee;
    const capturedRows = activatedRoleRows.slice();
    close();
    if (dryRun || !data) return;
    try {
      const window = readWindow();
      if (!window) return;
      if (window.commissionMode) {
        const eligible = capturedRows.length ? selectCommissionPublishers(capturedRows, window.statData) : [];
        if (typeof window.onActivatedPublishers === 'function') {
          try { window.onActivatedPublishers(eligible); } catch { /* ignore */ }
        }
        let block = String(window.commissionPromptText || '');
        const publisherLine = (window.commissionRefresh && eligible.length)
          ? `\n【优先委托人候选（绿灯激活且当前离场）】${eligible.slice(0, 4).map(item => item.name).join('、')}（优先考虑由其通过信使/行会发布委托；若与品类不符也可自由拟定本地工坊、商行或匿名委托人）。`
          : '';
        if (block && publisherLine && window.commissionAnchor && block.includes(window.commissionAnchor) && !block.includes('【优先委托人候选')) {
          block = block.replace(window.commissionAnchor, () => window.commissionAnchor + publisherLine);
        }
        const prompt = data.prompt;
        const candidates = [...new Set([window.anchor, ...(Array.isArray(window.anchors) ? window.anchors : [])].filter(a => typeof a === 'string' && a))];
        if (block && candidates.length) {
          let delivered = false;
          if (typeof prompt === 'string') {
            if (!prompt.includes('<commission_prompt>')) {
              const hitAnchor = candidates.find(a => prompt.includes(a));
              if (hitAnchor) {
                data.prompt = prompt.replace(hitAnchor, () => `${hitAnchor}\n${block}`);
                delivered = true;
              }
            }
          } else if (Array.isArray(prompt)) {
            if (!prompt.some(m => typeof m?.content === 'string' && m.content.includes('<commission_prompt>'))) {
              let hitAnchor = '';
              let idx = -1;
              for (const cand of candidates) {
                const found = prompt.findIndex(m => typeof m?.content === 'string' && m.content.includes(cand));
                if (found >= 0) { hitAnchor = cand; idx = found; break; }
              }
              if (idx >= 0 && hitAnchor) {
                const nextContent = prompt[idx].content.replace(hitAnchor, () => `${hitAnchor}\n${block}`);
                data.prompt = prompt.map((m, i) => (i === idx ? { ...m, content: nextContent } : m));
                delivered = true;
              }
            }
          }
          if (delivered && typeof window.onCommissionPromptDelivered === 'function') {
            try {
              window.onCommissionPromptDelivered({
                floor: window.floor,
                targetFloor: window.targetFloor,
                refresh: Boolean(window.commissionRefresh),
                reason: String(window.commissionRefreshReason || '')
              });
            } catch { /* ignore */ }
          }
          return;
        }
        if (!block && publisherLine && window.commissionAnchor) {
          if (typeof prompt === 'string') {
            if (prompt.includes(window.commissionAnchor) && !prompt.includes('【优先委托人候选')) {
              data.prompt = prompt.replace(window.commissionAnchor, () => window.commissionAnchor + publisherLine);
            }
          } else if (Array.isArray(prompt)) {
            const idx = prompt.findIndex(m => typeof m?.content === 'string' && m.content.includes(window.commissionAnchor));
            if (idx >= 0 && !prompt[idx].content.includes('【优先委托人候选')) {
              const nextContent = prompt[idx].content.replace(window.commissionAnchor, () => window.commissionAnchor + publisherLine);
              data.prompt = prompt.map((m, i) => (i === idx ? { ...m, content: nextContent } : m));
            }
          }
        }
        return;
      }
      if (!name) return;
      const hint = `\n【委托发布人】若剧情自然引出委托，可优先考虑${name}，不必强行安排。`;
      if (!window?.anchor || !(estimateTokens(hint) <= window.budget)) return;
      const prompt = data.prompt;
      const system = typeof prompt === 'string' ? [prompt] : Array.isArray(prompt)
        ? prompt.map(m => m?.role === 'system' && typeof m.content === 'string' ? m.content : '') : [];
      if (!system.some(s => s.includes(name)) || system.some(s => s.includes('【委托发布人】'))) return;
      const index = system.findIndex(s => s.includes(window.anchor));
      if (index < 0) return;
      const content = system[index].replace(window.anchor, () => window.anchor + hint);
      // Copy on write: even if the host shares message objects, chat stays untouched.
      data.prompt = typeof prompt === 'string' ? content : prompt.map((m, i) => i === index ? { ...m, content } : m);
    } catch { /* Unsupported or immutable request: never interrupt host generation. */ }
  });
}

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
      let globals = null;
      let globalsReadError = '';
      if (typeof host.getGlobalWorldbookNames === 'function') {
        try {
          const gb = await host.getGlobalWorldbookNames();
          if (Array.isArray(gb)) globals = gb.map(String);
        } catch (err) {
          globalsReadError = err?.message ? String(err.message) : String(err || 'read_globals_failed');
        }
      }

      const hasPreScanned = Array.isArray(opts?.scannedRows);
      if (hasPreScanned && opts.scannedRows.length === 0) {
        return { ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending' };
      }

      const nonBridgeRows = [];
      const standaloneBridgeRows = [];
      if (hasPreScanned) {
        for (const row of opts.scannedRows) {
          if (!row || typeof row !== 'object') continue;
          const wb = String(row._world || row.world || '').trim();
          if (isStandaloneBridgeBookName(wb)) standaloneBridgeRows.push(row);
          else nonBridgeRows.push(row);
        }
      } else {
        const activeNonBridgeNames = new Set();
        const activeStandaloneBridgeNames = new Set();
        const collectBookName = rawName => {
          const clean = String(rawName ?? '').trim();
          if (!clean) return;
          if (isStandaloneBridgeBookName(clean)) activeStandaloneBridgeNames.add(clean);
          else activeNonBridgeNames.add(clean);
        };
        if (typeof host.getCharWorldbookNames === 'function') {
          try {
            const cb = await host.getCharWorldbookNames('current');
            if (cb?.primary) collectBookName(cb.primary);
            if (Array.isArray(cb?.additional)) cb.additional.forEach(collectBookName);
          } catch { /* ignore */ }
        }
        if (typeof host.getChatWorldbookName === 'function') {
          try {
            const chatBook = await host.getChatWorldbookName('current');
            if (chatBook) collectBookName(chatBook);
          } catch { /* ignore */ }
        }
        if (Array.isArray(globals)) globals.forEach(collectBookName);

        if (activeNonBridgeNames.size === 0 && activeStandaloneBridgeNames.size === 0) {
          return { ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending' };
        }
        for (const wbName of activeNonBridgeNames) {
          const rows = await Promise.resolve().then(() => host.getWorldbook(wbName)).catch(() => null);
          if (!Array.isArray(rows)) continue;
          for (const row of rows) {
            if (!row || typeof row !== 'object') continue;
            nonBridgeRows.push((row._world || row.world) ? row : { ...row, _world: wbName });
          }
        }
        for (const wbName of activeStandaloneBridgeNames) {
          const rows = await Promise.resolve().then(() => host.getWorldbook(wbName)).catch(() => null);
          if (!Array.isArray(rows)) continue;
          for (const row of rows) {
            if (!row || typeof row !== 'object') continue;
            standaloneBridgeRows.push((row._world || row.world) ? row : { ...row, _world: wbName });
          }
        }
      }

      const foundVarKeys = new Map();
      let mergedPrimaryBook = '';
      let hasAstariaLoreRows = false;
      let astariaMainBook = '';
      for (const row of nonBridgeRows) {
        const wbName = String(row._world || row.world || '').trim();
        const varKey = extractBridgeSlotVarKey(row);
        if (varKey) {
          if (!mergedPrimaryBook && wbName) mergedPrimaryBook = wbName;
          const rowEnabled = injectionIsRowEnabled(row);
          const prev = foundVarKeys.get(varKey);
          if (!prev || (!prev.enabled && rowEnabled)) {
            foundVarKeys.set(varKey, { enabled: rowEnabled, bookName: wbName });
          }
          continue;
        }
        if (injectionIsAstariaLoreRow(row)) {
          hasAstariaLoreRows = true;
          if (!astariaMainBook && wbName) astariaMainBook = wbName;
        }
      }

      if (foundVarKeys.size > 0) {
        const unboundLegacyBooks = [];
        let lingeringBridgeBooks = [];
        let unbindError = '';
        const activeStandaloneNames = Array.from(new Set(
          standaloneBridgeRows
            .filter(injectionIsRowEnabled)
            .map(r => String(r._world || r.world || '').trim())
            .filter(Boolean)
        ));
        if (Array.isArray(globals)) {
          const bridgeGlobals = globals.filter(isStandaloneBridgeBookName);
          if (bridgeGlobals.length > 0) {
            if (opts?.readOnly) {
              lingeringBridgeBooks = [...bridgeGlobals];
            } else if (typeof host.rebindGlobalWorldbooks === 'function') {
              try {
                await host.rebindGlobalWorldbooks(globals.filter(n => !isStandaloneBridgeBookName(n)));
                unboundLegacyBooks.push(...bridgeGlobals);
              } catch (err) {
                lingeringBridgeBooks = [...bridgeGlobals];
                unbindError = err?.message ? String(err.message) : String(err || 'unbind_failed');
              }
            } else {
              lingeringBridgeBooks = [...bridgeGlobals];
              unbindError = 'no_api';
            }
          }
        } else if (activeStandaloneNames.length > 0) {
          lingeringBridgeBooks = [...activeStandaloneNames];
          if (!opts?.readOnly) unbindError = globalsReadError || 'no_api';
        }
        if (!opts?.readOnly && activeStandaloneNames.length > 0) {
          for (const name of activeStandaloneNames) {
            if (!unboundLegacyBooks.includes(name) && !lingeringBridgeBooks.includes(name)) {
              lingeringBridgeBooks.push(name);
              if (!unbindError) unbindError = 'non_global_binding';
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
        const unbindExtras = {
          ...(opts?.readOnly ? { readOnly: true } : {}),
          ...(unboundLegacyBooks.length ? { unboundLegacyBooks } : {}),
          ...(lingeringBridgeBooks.length ? { lingeringBridgeBooks } : {}),
          ...(unbindError ? { unbindError } : {})
        };
        if (missingSlots.length > 0) {
          return {
            ok: false,
            mode: 'merged',
            bookName: mergedPrimaryBook || BRIDGE_BOOK_NAME,
            reason: 'merged_slots_disabled',
            missingSlots,
            ...unbindExtras
          };
        }
        return {
          ok: true,
          mode: 'merged',
          bookName: mergedPrimaryBook || BRIDGE_BOOK_NAME,
          ...unbindExtras
        };
      }

      if (!hasAstariaLoreRows) {
        return { ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending' };
      }

      const standaloneBridgeEntries = standaloneBridgeRows.filter(isBridgeEntry);
      if (standaloneBridgeEntries.length > 0) {
        const standaloneBookName = String(standaloneBridgeEntries[0]._world || standaloneBridgeEntries[0].world || BRIDGE_BOOK_NAME).trim() || BRIDGE_BOOK_NAME;
        if (!opts?.readOnly && !opts?.coldStart && standaloneBookName === BRIDGE_BOOK_NAME && typeof host.createOrReplaceWorldbook === 'function') {
          const entries = worldbookEntries(isDomainEnabled);
          const existing = await Promise.resolve().then(() => host.getWorldbook(BRIDGE_BOOK_NAME)).catch(() => null);
          if (Array.isArray(existing) && existing.length > 0 && (existing.length !== entries.length || entries.some(entry => !existing.some(old =>
            old?.uid === entry.uid && old.name === entry.name && old.content === entry.content && old.enabled === entry.enabled
            && old.position?.depth === entry.position.depth && old.position?.order === entry.position.order)))) {
            await host.createOrReplaceWorldbook(BRIDGE_BOOK_NAME, entries);
            return {
              ok: true,
              mode: 'legacy_standalone',
              bookName: BRIDGE_BOOK_NAME,
              ...(astariaMainBook ? { mainBookName: astariaMainBook } : {}),
              syncedSlots: true
            };
          }
        }
        const enabledStandalone = standaloneBridgeEntries.filter(injectionIsRowEnabled);
        const weatherEntries = standaloneBridgeEntries.filter(injectionIsWeatherBridgeRow);
        const weatherDisabled = weatherEntries.length > 0 && weatherEntries.every(r => !injectionIsRowEnabled(r));
        if (enabledStandalone.length === 0 || weatherDisabled) {
          return {
            ok: false,
            mode: 'legacy_standalone',
            bookName: standaloneBookName,
            ...(astariaMainBook ? { mainBookName: astariaMainBook } : {}),
            reason: 'legacy_bridge_disabled'
          };
        }
        return {
          ok: true,
          mode: 'legacy_standalone',
          bookName: standaloneBookName,
          ...(astariaMainBook ? { mainBookName: astariaMainBook } : {})
        };
      }

      const bridgeGlobals = Array.isArray(globals) ? globals.filter(isStandaloneBridgeBookName) : [];
      return {
        ok: false,
        mode: 'missing_merged_slots',
        bookName: astariaMainBook || BRIDGE_BOOK_NAME,
        reason: 'missing_merged_slots',
        ...(bridgeGlobals.length ? { legacyBridgeBooks: bridgeGlobals } : {})
      };
    } catch (error) { return { ok: false, bookName: BRIDGE_BOOK_NAME, reason: error.message }; }
  }
  async function bindStandaloneBridgeBook(host, isDomainEnabled = readDomainEnabled) {
    if (!host?.getWorldbook || !host?.createOrReplaceWorldbook) {
      return { ok: false, bookName: BRIDGE_BOOK_NAME, reason: 'no_api' };
    }
    try {
      const probe = await ensureBridgeWorldbookSlots(host, isDomainEnabled, { readOnly: true });
      if (probe?.mode === 'merged') {
        return { ok: false, mode: 'merged', bookName: probe.bookName || BRIDGE_BOOK_NAME, reason: 'already_merged' };
      }
      const entries = worldbookEntries(isDomainEnabled);
      const existing = await Promise.resolve().then(() => host.getWorldbook(BRIDGE_BOOK_NAME)).catch(() => []);
      let createdOrUpdated = false;
      if (!Array.isArray(existing) || existing.length !== entries.length || entries.some(entry => !existing.some(old =>
        old?.uid === entry.uid && old.name === entry.name && old.content === entry.content && old.enabled === entry.enabled
        && old.position?.depth === entry.position.depth && old.position?.order === entry.position.order))) {
        await host.createOrReplaceWorldbook(BRIDGE_BOOK_NAME, entries);
        createdOrUpdated = true;
      }
      let boundGlobal = false;
      if (typeof host.getGlobalWorldbookNames === 'function' && typeof host.rebindGlobalWorldbooks === 'function') {
        const curGlobals = ((await host.getGlobalWorldbookNames()) || []).map(String);
        const hasNew = curGlobals.includes(BRIDGE_BOOK_NAME);
        const hasLegacy = curGlobals.includes(LEGACY_BRIDGE_BOOK_NAME);
        if (!hasNew || hasLegacy) {
          await host.rebindGlobalWorldbooks([...curGlobals.filter(n => !isStandaloneBridgeBookName(n)), BRIDGE_BOOK_NAME]);
        }
        boundGlobal = true;
      }
      return { ok: true, mode: 'legacy_standalone', bookName: BRIDGE_BOOK_NAME, createdOrUpdated, boundGlobal };
    } catch (error) {
      return { ok: false, bookName: BRIDGE_BOOK_NAME, reason: error.message };
    }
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
    // A late hint may only extend an existing wire, never revive disabled/standby slots.
    const anchor = patch.astaria_creature_inject?.text || patch.astaria_weather_inject?.text || patch.astaria_inject_material?.text;
    const commissionActive = Boolean(!turnCtx.pureChassisMode && delivery?.commissionMode);
    const publisherWindow = !turnCtx.pureChassisMode && anchor && (commissionActive || delivery?.publisherBudget > 0)
      ? {
          floor: turnCtx.msgId,
          anchor,
          budget: delivery?.publisherBudget || 0,
          ...(commissionActive ? {
            commissionMode: true,
            targetFloor: delivery?.commissionTargetFloor,
            commissionRefresh: Boolean(delivery?.commissionRefresh),
            commissionRefreshReason: String(delivery?.commissionRefreshReason || ''),
            commissionPromptText: String(delivery?.commissionPromptText || ''),
            commissionAnchor: String(delivery?.commissionPublisherAnchor || ''),
            statData: turnCtx.statData || null
          } : {})
        }
      : null;
    return { patch, receipts, ...(publisherWindow && { publisherWindow }), ...(auditSlots && { auditSlots }), breakdown: { pureChassisMode: turnCtx.pureChassisMode, slots: readings,
      totalTokens: readings.reduce((sum, item) => sum + item.tokens, 0) } };
  }
  return Object.freeze({ registerSummarySlot, registerSlot, registerDeliverySlot, ensureBridgeWorldbookSlots, bindStandaloneBridgeBook, unbindLegacyBridgeBooks, renderAll,
    listSlots: ordered, listVarKeys, getTokenBreakdown: () => breakdown,
    publishBreakdown: value => { breakdown = domainFrozenDto(value); } });
}

module.exports = { createInjectionRegistry, injectionBindPublisher, extractActivatedRoleCandidate, selectCommissionPublishers, BRIDGE_BOOK_NAME, LEGACY_BRIDGE_BOOK_NAME, BRIDGE_ENTRY_NAME, LEGACY_BRIDGE_ENTRY_NAME, BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT };
