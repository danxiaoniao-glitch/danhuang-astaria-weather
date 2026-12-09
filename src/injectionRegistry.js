const { hashStr } = require('./poolKernel');
const { domainFrozenDto } = require('./domainRegistry');

const BRIDGE_BOOK_NAME = '阿斯塔利亚天象同步';
const BRIDGE_ENTRY_NAME = '[DLC][天气][前端天象同步注入]';

function createInjectionRegistry(domains) {
  const slots = new Map();
  const deliverySlotId = Symbol('material delivery');
  const slotOwners = new WeakMap();
  const retiredKeys = new Set(domains ? ['astaria_weather_inject', 'astaria_creature_inject'] : []);
  let breakdown = domainFrozenDto({ slots: [], totalTokens: 0 });
  function installSlot(spec, identity, owner) {
    const { domainId } = spec;
    if (!/^[a-z][a-z0-9_]*$/.test(domainId) || typeof spec.renderPrompt !== 'function') throw new TypeError('Invalid injection slot');
    const builtin = domainId === 'weather' || domainId === 'creature';
    const uid = builtin ? Number(domainId === 'creature') : 2 + (hashStr(domainId) >>> 0);
    if ([...slots.values()].some(slot => slot.uid === uid && slots.get(identity) !== slot)) throw new Error('Injection UID collision');
    const slot = Object.freeze({ ...spec, uid, varKey: builtin ? `astaria_${domainId}_inject` : `astaria_inject_${domainId}` });
    slots.set(identity, slot);
    if (owner) slotOwners.set(slot, owner);
    retiredKeys.delete(slot.varKey);
    return () => {
      if (slots.get(identity) !== slot) return false;
      retiredKeys.add(slot.varKey);
      return slots.delete(identity);
    };
  }
  function registerSlot(spec) {
    return installSlot(spec, spec.domainId);
  }
  function registerOwnedSlot(spec) {
    return installSlot(spec, spec.domainId, domains?.getDescriptor(spec.domainId));
  }
  const weatherSlot = { domainId: 'weather', entryName: BRIDGE_ENTRY_NAME, depth: 0, order: 504, allowInPureChassis: true,
    renderPrompt: ({ output }) => output?.prompt || '' };
  const creatureSlot = { domainId: 'creature', entryName: '[DLC][生物][前端生物生态注入]', depth: 0, order: 505,
    renderPrompt: ({ output }) => output?.prompt || '' };
  if (domains?.bindLifecycle) domains.bindLifecycle(spec => {
    if (spec.id === 'weather') return registerSlot(weatherSlot);
    if (spec.id === 'creature') return registerSlot(creatureSlot);
  });
  else { registerSlot(weatherSlot); registerSlot(creatureSlot); }
  // Preserve the delivery service's legacy wire and public slot fields.
  installSlot({ domainId: 'material', entryName: '[DLC][扩展][前端风物材料注入]', depth: 0, order: 507,
    renderPrompt: ({ output, delivery }) => delivery?.text ?? output?.promptText ?? '' }, deliverySlotId);
  function registerSummarySlot() {
    return registerSlot({ domainId:'extensions',entryName:'[DLC][扩展][前端自定义域汇总注入]',depth:0,order:506,
      renderPrompt:({domainOutputs,estimateTokens})=>{
        const truncate=(text,limit)=>{let lo=0,hi=text.length;while(lo<hi){const n=Math.ceil((lo+hi)/2);if(estimateTokens(text.slice(0,n))<=limit)lo=n;else hi=n-1;}return text.slice(0,lo);};
        const parts=Object.keys(domainOutputs).sort().flatMap(id=>domainOutputs[id]?.customSummary?[truncate(domainOutputs[id].customSummary,200)]:[]);
        return truncate(parts.join('\n'),450);
      }});
  }
  function isActive(slot) {
    const owner = slotOwners.get(slot);
    return !owner || domains.getDescriptor(slot.domainId) === owner;
  }
  const ordered = () => [...slots.values()].filter(isActive).sort((a, b) => a.uid - b.uid);
  function retiredVarKeys() {
    return [...retiredKeys, ...[...slots.values()].filter(slot => !isActive(slot)).map(slot => slot.varKey)];
  }
  const listVarKeys = () => [...new Set([...ordered().map(slot => slot.varKey), ...retiredVarKeys()])];
  function worldbookEntries() {
    return ordered().map(slot => ({
      uid: slot.uid, name: slot.entryName, enabled: true,
      strategy: { type: 'constant', keys: [], keys_secondary: { logic: 'and_any', keys: [] }, scan_depth: 'same_as_global' },
      position: { type: 'at_depth', role: 'system', depth: slot.depth, order: slot.order },
      content: ["<%- (function () {", `  const w = getLocalVar('${slot.varKey}', { defaults: {} }) || {};`,
        "  if (!w || !w.text) return '';", '  return w.text;', '})() _%>'].join('\n'),
      probability: 100, recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
      effect: { sticky: null, cooldown: null, delay: null }, extra: { source: 'astaria-weather', version: '1.3.2' }
    }));
  }
  async function ensureBridgeWorldbookSlots(host) {
    if (!host?.getWorldbook || !host?.createOrReplaceWorldbook) return { ok: false, bookName: BRIDGE_BOOK_NAME, reason: 'no_api' };
    const entries = worldbookEntries();
    try {
      const existing = await Promise.resolve().then(() => host.getWorldbook(BRIDGE_BOOK_NAME)).catch(() => []);
      if (!Array.isArray(existing) || existing.length !== entries.length || entries.some(entry => !existing.some(old =>
        old?.uid === entry.uid && old.name === entry.name && old.content === entry.content && old.enabled === true
        && old.position?.depth === entry.position.depth && old.position?.order === entry.position.order))) {
        await host.createOrReplaceWorldbook(BRIDGE_BOOK_NAME, entries);
      }
      if (host.getGlobalWorldbookNames && host.rebindGlobalWorldbooks) {
        const globals = await host.getGlobalWorldbookNames() || [];
        if (!globals.includes(BRIDGE_BOOK_NAME)) await host.rebindGlobalWorldbooks([...globals, BRIDGE_BOOK_NAME]);
      }
      return { ok: true, bookName: BRIDGE_BOOK_NAME };
    } catch (error) { return { ok: false, bookName: BRIDGE_BOOK_NAME, reason: error.message }; }
  }
  function renderAll(turnCtx, envView, domainOutputs = {}, estimateTokens, delivery) {
    // Clear retired wires transactionally on every projection (including after a failed write).
    const patch = Object.fromEntries(retiredVarKeys().map(key => [key, { msgId: turnCtx.msgId, text: '' }]));
    const receipts = [];
    const auditSlots = turnCtx.auditInjection ? [] : null;
    // Keep the legacy two-slot breakdown unchanged until the material domain has a runtime output.
    const serviceSlot = slots.get(deliverySlotId);
    const visibleSlots = ordered().filter(slot => slot !== serviceSlot || delivery?.text || Object.hasOwn(domainOutputs, 'material'));
    const readings = visibleSlots.map(slot => {
      const enabled = !turnCtx.pureChassisMode || slot.allowInPureChassis === true;
      const value = enabled ? slot.renderPrompt({ estimateTokens, turnCtx, envView, domainOutputs, delivery, output: domainOutputs[slot.domainId] }) : '';
      const { text = '', meta = {} } = typeof value === 'string' ? { text: value } : value || {};
      patch[slot.varKey] = { ...meta, msgId: turnCtx.msgId, text };
      auditSlots?.push({ slotId: slot.domainId, varKey: slot.varKey, label: slot.entryName });
      if (text && (slot === serviceSlot && text === delivery?.text || slot.domainId === 'creature' && text === delivery?.creatureText)) {
        receipts.push(...(delivery.receipts || []).filter(row => row.slotId === slot.domainId));
      }
      return { id: slot.domainId, domainId: slot.domainId, label: slot.entryName, enabled, chars: text.length, tokens: estimateTokens(text) };
    });
    if (!Object.hasOwn(patch, serviceSlot.varKey)) patch[serviceSlot.varKey] = { msgId: turnCtx.msgId, text: '' };
    return { patch, receipts, ...(auditSlots && { auditSlots }), breakdown: { pureChassisMode: turnCtx.pureChassisMode, slots: readings,
      totalTokens: readings.reduce((sum, item) => sum + item.tokens, 0) } };
  }
  return Object.freeze({ registerSummarySlot, registerSlot, registerOwnedSlot, ensureBridgeWorldbookSlots, renderAll,
    listSlots: ordered, listVarKeys, getTokenBreakdown: () => breakdown,
    publishBreakdown: value => { breakdown = domainFrozenDto(value); } });
}

module.exports = { createInjectionRegistry, BRIDGE_BOOK_NAME, BRIDGE_ENTRY_NAME };
