const test = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createAuthoringRegistry } = require('../src/authoringRegistry');
const { createWeatherDomain } = require('../src/engine');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createChatVarVault } = require('../src/storageAdapter');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createHostReaders } = require('../src/hostResolver');
const { createCreatureDomain } = require('../src/creaturePool');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');

const descriptor = (id, props) => ({ id, evaluate: () => ({}), ...props });
const ids = registry => registry.ordered().map(spec => spec.id);

test('optional dependencies constrain order only when present; strict dependencies and capabilities remain enforced', () => {
  const domains = createDomainRegistry();
  domains.registerDomain(descriptor('reader', { optionalConsumes: ['source'], order: -2 }));
  domains.registerDomain(descriptor('independent', { order: -1 }));
  domains.registerDomain(descriptor('source', { capabilities: ['light'], defaultEnabled: false }));
  assert.deepEqual(ids(domains), ['independent', 'source', 'reader']);
  assert.equal(domains.list().find(x => x.id === 'source').enabled, false);
  domains.registerDomain(descriptor('strict', { requiredCapabilities: ['light'] }));
  assert.throws(() => domains.unregister('source'), /Missing capability/);
  assert.deepEqual(domains.providersOf('light').map(x => x.id), ['source']);
  assert.deepEqual(domains.activeDomains(spec => spec.id !== 'source').map(x => x.id), ['independent', 'reader']);
  assert.throws(() => domains.registerDomain(descriptor('bad', { consumes: ['missing'] })), /Unknown dependency/);
  assert.throws(() => domains.registerDomain(descriptor('source', { optionalConsumes: ['reader'] })), /cycle/);
  domains.unregister('strict');
  domains.unregister('source');
  assert.deepEqual(ids(domains), ['reader', 'independent']);
  domains.registerDomain(descriptor('required', { optional: false }));
  assert.throws(() => domains.unregister('required'), /Required domain/);
  assert.throws(() => domains.ingest([], {}, { remove: ['required'] }), /Required domain/);
});

test('retired slots are excluded immediately and their chat-variable wires are cleared on projection', () => {
  const domains = createDomainRegistry(), injection = createInjectionRegistry(domains);
  domains.registerDomain(descriptor('weather', {}));
  const oldDto = Object.freeze({ prompt: 'old' });
  const slot = injection.listSlots().find(row => row.domainId === 'weather');
  assert.equal(slot.renderPrompt({ output: oldDto }), 'old');
  assert.equal(domains.unregister('weather'), true);
  assert.ok(!injection.listSlots().some(row => row.domainId === 'weather'));
  assert.equal(injection.listVarKeys().includes('astaria_weather_inject'), true);
  assert.deepEqual(injection.renderAll({ msgId: 9, pureChassisMode: false }, {}, {}, text => text.length).patch.astaria_weather_inject,
    { msgId: 9, text: '' });
});

test('material delivery keeps its legacy DTO and clears the wire on a turn with no delivery', () => {
  const domains = createDomainRegistry(), injection = createInjectionRegistry(domains);
  domains.registerDomain(descriptor('material', {}));
  const slot = injection.listSlots().find(row => row.domainId === 'material');
  domains.unregister('material');
  assert.equal(injection.listSlots().find(row => row.domainId === 'material'), slot);
  assert.equal(slot.varKey, 'astaria_inject_material');
  assert.throws(() => injection.registerSlot({ domainId: 'material', renderPrompt: () => 'override' }), /collision/i);
  const ctx = { msgId: 9, pureChassisMode: false };
  const receipt = { key: 'cue', slotId: 'material' };
  const delivered = injection.renderAll(ctx, {}, {}, text => text.length, { text: 'cue', receipts: [receipt] });
  assert.equal(delivered.patch.astaria_inject_material.text, 'cue');
  assert.equal(delivered.breakdown.slots[0].id, 'material');
  assert.deepEqual(delivered.receipts, [receipt]);
  const empty = injection.renderAll(ctx, {}, {}, text => text.length);
  assert.equal(empty.patch.astaria_inject_material.text, '');
  assert.deepEqual(empty.breakdown.slots, []);
});

test('lifecycle rolls back replacement and batch attachments without losing catalogs, views, slots or authoring', () => {
  const domains = createDomainRegistry(), injection = createInjectionRegistry();
  const authoring = createAuthoringRegistry({}, () => {}, () => null, domains.getCatalog);
  const spec = (id, label) => descriptor(id, { label, worldbook: { parseEntries(raw, options) {
    return raw.map(row => ({ id: row.id, label, revision: options?.revision }));
  } } });
  domains.ingest([{ id: 'entry' }], { revision: 7 });
  domains.registerDomain(spec('sample', 'original'));
  domains.publishViews({ sample: { picked: 1 } });
  const oldCatalog = domains.getCatalog('sample'), oldView = domains.getEvaluatedState('sample');
  assert.equal(oldCatalog.all[0].revision, 7);
  const unbindSlot = domains.bindLifecycle(d => injection.registerSlot({ domainId: d.id, renderPrompt: () => d.label }));
  domains.bindLifecycle(d => authoring.registerAdapter(d.id, { label: d.label }));
  domains.bindLifecycle(d => { if (d.id === 'reject') throw Error('cannot attach'); });
  assert.throws(() => domains.ingest([], {}, { upsert: [spec('sample', 'replacement'), spec('reject', 'invalid')] }), /cannot attach/);
  assert.equal(domains.getCatalog('sample'), oldCatalog);
  assert.equal(domains.getEvaluatedState('sample'), oldView);
  assert.equal(authoring.getDomainMeta('sample').label, 'original');
  assert.throws(() => authoring.getDomainMeta('reject'));
  assert.equal(injection.listSlots().find(s => s.domainId === 'sample').renderPrompt(), 'original');
  assert.equal(injection.listSlots().some(s => s.domainId === 'reject'), false);
  domains.unregister('sample');
  assert.equal(injection.listSlots().some(s => s.domainId === 'sample'), false);
  assert.throws(() => authoring.getDomainMeta('sample'));
  domains.publishViews({ sample: { stale: true } });
  domains.registerDomain(spec('sample', 'reinstalled'));
  assert.equal(domains.getEvaluatedState('sample'), null);
  assert.equal(domains.getCatalog('sample').all[0].revision, 7);
  assert.equal(unbindSlot(), true);
  assert.equal(unbindSlot(), false);
  assert.equal(authoring.getDomainMeta('sample').label, 'reinstalled');
});

test('runtime extension registration releases derived resources on UI rollback and preserves them on rejected removal', () => {
  const domains = createDomainRegistry(), injection = createInjectionRegistry(domains);
  const pages = new Set();
  const ui = { registerCodexPage(page) { pages.add(page.id); }, unregisterCodexPage(id) { pages.delete(id); },
    registerHudApplet() { throw Error('attachment refused'); } };
  const chatVars = createChatVarVault({ AstariaWeather: { isReady: true, ui } });
  const { astariaApi: api } = createTurnRuntime({ h: chatVars.host, STATE: { creature: {} }, chatVars, domains, injection,
    pools: createPoolCodexService(domains, { getItem: () => null }), readers: createHostReaders(chatVars.host),
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions: createPhenologyExtensions(),
    prefsStore: {}, isActive: () => true, deferRuntimeAttachment: true });
  const spec = descriptor('sample', { authoring: { label: 'sample adapter' }, injectionSlot: { renderPrompt: () => 'sample prompt' },
    codexPage: { id: 'sample_page' }, environmentModifier: { modify: () => ({}) } });
  const installed = () => injection.listSlots().some(s => s.domainId === 'sample');
  assert.throws(() => api.domains.register({ ...spec, hudApplet: { id: 'hud' } }), /attachment refused/);
  assert.equal(api.domains.getExtensionStatus('sample').status, 'failed');
  assert.equal(domains.getDescriptor('sample'), undefined);
  assert.throws(() => api.authoring.getDomainMeta('sample'));
  assert.equal(installed(), false);
  assert.equal(pages.size, 0);
  api.domains.unregister('sample');
  api.domains.register(spec);
  api.domains.register(descriptor('reader', { consumes: ['sample'] }));
  assert.throws(() => api.domains.unregister('sample'), /Unknown dependency/);
  assert.equal(api.authoring.getDomainMeta('sample').label, 'sample adapter');
  assert.equal(installed(), true);
  assert.equal(pages.has('sample_page'), true);
  api.domains.unregister('reader');
  api.domains.unregister('sample');
  assert.equal(installed(), false);
  assert.equal(pages.size, 0);
  assert.throws(() => api.authoring.getDomainMeta('sample'));
});

test('every built-in descriptor can be unloaded, run a turn and reinstalled without changing default pipeline order', async () => {
  const specs = [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(createPhenologyExtensions()), createMaterialDomain()];
  for (const removed of specs) {
    const domains = createDomainRegistry(), injection = createInjectionRegistry(domains);
    const slots = () => injection.listSlots().map(s => s.domainId).sort();
    for (const spec of specs) domains.registerDomain(spec);
    assert.deepEqual(ids(domains), specs.map(spec => spec.id));
    const allSlots = slots(), vars = { astaria_weather_seed: 'optional-domain' };
    const chatVars = createChatVarVault({ getLastMessageId: () => 1,
      getChatMessages: () => [{ role: 'user', message: '出发' }, { role: 'assistant', message: '继续前行。' }],
      getVariables: opt => opt.type === 'message' ? { stat_data: { 世界: { 时间: '489年5月5日 12:00', 地点: '风信子城' } } } : vars,
      insertOrAssignVariables(patch) { assert.ok(!Object.hasOwn(patch, 'stat_data')); Object.assign(vars, patch); },
      getGlobalWorldbookNames: () => [], getWorldbook: () => [] });
    const pools = createPoolCodexService(domains, { getItem: () => null });
    const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: text => text.length });
    const runtime = createTurnRuntime({ h: chatVars.host, STATE: { creature: { entries: [] } }, chatVars, domains, injection, pools, coordinator,
      readers: createHostReaders(chatVars.host), environmentExtensions: createEnvironmentExtensionRegistry(),
      phenologyExtensions: createPhenologyExtensions(), prefsStore: { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({}) },
      isActive: () => true, deferRuntimeAttachment: true });
    assert.equal(runtime.astariaApi.domains.unregister(removed.id), true);
    assert.throws(() => runtime.astariaApi.authoring.getDomainMeta(removed.id));
    if (removed.id === 'material') assert.throws(() => runtime.astariaApi.authoring.getDomainMeta('plant'));
    assert.deepEqual(ids(domains), specs.filter(spec => spec !== removed).map(spec => spec.id));
    // The legacy material wire is owned by the shared delivery service, not its resource provider.
    const expected = ['weather', 'creature'].includes(removed.id) ? allSlots.filter(id => id !== removed.id) : allSlots;
    assert.deepEqual(slots(), expected);
    await runtime.syncLatest(true);
    assert.ok(runtime.astariaApi.store.getSnapshot(), `missing snapshot after unloading ${removed.id}`);
    assert.equal(runtime.astariaApi.domains.getEvaluatedState(removed.id), null);
    domains.registerDomain(removed);
    assert.deepEqual(slots(), allSlots);
    assert.deepEqual(ids(domains), specs.map(spec => spec.id));
  }
});
