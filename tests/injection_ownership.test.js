const test = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createInjectionRegistry, BRIDGE_BOOK_NAME } = require('../src/injectionRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createPhenologyExtensions } = require('../src/phenology');

const estimate = text => text.length;
const slot = (text, extra = {}) => ({ entryName: text, depth: 0, order: 520, renderPrompt: () => text, ...extra });
const descriptor = (id, extra = {}) => ({ id, evaluate: () => ({}), ...extra });

function fixture() {
  const vars = { astaria_weather_seed: 'injection-ownership' };
  const messages = [{ role: 'user', message: '出发。' }];
  const mainBook = [{ uid: 1, comment: '[DLC][天气][世界天象总览] v2.2.0', content: '// @version v2.2.0\n总览', enabled: true }];
  let book = [], writes = 0;
  const rawHost = {
    getLastMessageId: () => 0, getChatMessages: () => messages,
    getVariables: opt => opt.type === 'message'
      ? { stat_data: { 世界: { 时间: '489年5月5日 12:00', 地点: '风信子城' } } } : vars,
    insertOrAssignVariables: patch => Object.assign(vars, patch),
    getGlobalWorldbookNames: () => (book.length > 0 ? ['主书', BRIDGE_BOOK_NAME] : ['主书']),
    getWorldbook: name => (name === '主书' ? mainBook : (assert.equal(name, BRIDGE_BOOK_NAME), book)),
    createOrReplaceWorldbook: (name, entries) => { assert.equal(name, BRIDGE_BOOK_NAME); book = entries; writes++; },
  };
  const domains = createDomainRegistry(), injection = createInjectionRegistry(domains);
  const data = new Map();
  const pools = createPoolCodexService(domains, { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) });
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimate });
  const chatVars = createChatVarVault(rawHost);
  const h = chatVars.host;
  const runtime = createTurnRuntime({ h, STATE: { creature: { entries: [] } }, chatVars, domains, pools, injection, coordinator,
    readers: createHostReaders(h), environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions: createPhenologyExtensions(),
    prefsStore: { get: () => false, snapshot: () => ({}) }, isActive: () => true, deferRuntimeAttachment: true });
  return { domains, injection, pools, coordinator, runtime, api: runtime.astariaApi, vars,
    bridgeEntry: key => book.find(entry => entry.content.includes(`'${key}'`)), bridgeWrites: () => writes };
}

test('turn sync clears disabled built-in, ordinary and delivery wires and disables their bridge entries', async () => {
  const { api, pools, coordinator, runtime, vars, bridgeEntry, bridgeWrites } = fixture();
  let renders = 0;
  const ordinary = 'astaria_inject_audit', wake = 'astaria_inject_audit_wake';
  const creature = 'astaria_creature_inject';
  api.domains.register(descriptor('weather'));
  api.domains.register(descriptor('creature'));
  api.domains.register(descriptor('audit', { defaultEnabled: false, injectionSlot: slot('ordinary', {
    renderPrompt() { renders++; return 'ordinary'; }, allowInPureChassis: true,
  }) }));
  api.injection.registerDeliverySlot({ domainId: 'audit', slotId: 'audit_wake', uid: 10, varKey: wake,
    ...slot('wake', { renderPrompt() { renders++; return 'wake'; } }) });
  vars[ordinary] = { text: 'stale' };
  vars[wake] = { text: 'stale' };
  await runtime.syncLatest();
  assert.equal(bridgeWrites(), 0, 'turn sync never auto-creates standalone bridge book before explicit manual bind');
  await api.injection.bindStandaloneBridgeBook();
  assert.equal(renders, 0);
  for (const key of [ordinary, wake]) {
    assert.equal(vars[key].text, '');
    assert.equal(bridgeEntry(key).enabled, false);
  }
  assert.equal(bridgeEntry('astaria_weather_inject').position.order, 504);
  assert.equal(bridgeEntry(creature).position.order, 505);

  await api.pool.setDomainEnabled('audit', true);
  api.injection.registerSlot({ domainId: 'creature', ...slot('creature text') });
  await runtime.syncLatest();
  assert.deepEqual([vars[ordinary].text, vars[wake].text, vars[creature].text], ['ordinary', 'wake', 'creature text']);
  for (const key of [ordinary, wake, creature]) assert.equal(bridgeEntry(key).enabled, true);

  const before = renders;
  await api.pool.setDomainEnabled('audit', false);
  await api.pool.setDomainEnabled('creature', false);
  assert.equal(renders, before);
  for (const key of [ordinary, wake, creature]) {
    assert.equal(vars[key].text, '');
    assert.equal(bridgeEntry(key).enabled, false);
  }
  const writes = bridgeWrites();
  await runtime.syncLatest();
  assert.equal(bridgeWrites(), writes);

  const receipt = { slotId: 'audit_wake', kind: 'passive' };
  pools.patchPolicy('weather', { enabled: false });
  const rendered = coordinator.projectPrompts({ msgId: 2, pureChassisMode: true }, {}, { weather: { prompt: 'stale' } },
    { slotTexts: { audit_wake: 'wake' }, receipts: [receipt] });
  assert.equal(rendered.patch.astaria_weather_inject.text, '');
  assert.equal(rendered.breakdown.totalTokens, 0);
  assert.deepEqual(rendered.receipts, []);
  await runtime.syncLatest();
  assert.equal(vars.astaria_weather_inject.text, '');
  assert.equal(bridgeEntry('astaria_weather_inject').enabled, false);
});

test('runtime registration requires an exact owner and cannot reactivate slots after replacement', async () => {
  const { api, injection, runtime, vars, bridgeEntry } = fixture();
  for (const domainId of ['orphan', 'material', 'extensions']) {
    assert.throws(() => api.injection.registerSlot({ domainId, uid: 10, varKey: 'astaria_orphan',
      ...slot('unowned') }), /requires registered domain/);
    assert.throws(() => api.injection.registerDeliverySlot({ domainId, slotId: 'orphan_wake', uid: 10,
      varKey: 'astaria_orphan_wake', ...slot('unowned') }), /requires registered domain/);
  }
  api.domains.register(descriptor('phenology'));
  assert.throws(() => api.injection.registerSlot({ domainId: 'phenomena', ...slot('alias') }), /requires registered domain/);
  api.domains.register(descriptor('audit'));
  api.injection.registerSlot({ domainId: 'audit', ...slot('old ordinary') });
  const removeOld = api.injection.registerDeliverySlot({ domainId: 'audit', slotId: 'audit_wake', uid: 10,
    varKey: 'astaria_inject_audit_wake', ...slot('old wake') });
  await runtime.syncLatest();
  assert.equal(vars.astaria_inject_audit.text, 'old ordinary');
  assert.equal(vars.astaria_inject_audit_wake.text, 'old wake');
  api.domains.unregister('audit');
  api.domains.register(descriptor('audit', { injectionSlot: slot('new ordinary') }));
  await runtime.syncLatest();
  assert.equal(vars.astaria_inject_audit.text, 'new ordinary');
  assert.equal(vars.astaria_inject_audit_wake.text, '');
  assert.equal(bridgeEntry('astaria_inject_audit_wake'), undefined);
  api.injection.registerDeliverySlot({ domainId: 'audit', slotId: 'audit_wake', uid: 10,
    varKey: 'astaria_inject_audit_wake', ...slot('new wake') });
  assert.equal(removeOld(), false);
  assert.ok(injection.listSlots().some(spec => spec.slotId === 'audit_wake'));
});

test('the shared material wire still delivers with material disabled and ignores its silent output', async () => {
  const { api, domains, injection, pools, coordinator, runtime, bridgeEntry } = fixture();
  const materialKey = 'astaria_inject_material';
  domains.registerDomain(descriptor('material', { defaultEnabled: false }));
  injection.registerSummarySlot();
  const outputs = { material: { promptText: 'silent material', customSummary: 'silent summary' } };
  const project = delivery => coordinator.projectPrompts({ msgId: 3 }, {}, outputs, delivery);
  assert.equal(project().patch[materialKey].text, '');
  assert.equal(project().patch.astaria_inject_extensions.text, '');
  const receipt = { slotId: 'material', kind: 'cue', ref: { domain: 'weather' } };
  assert.equal(pools.getPoolPolicy('material').enabled, false);
  const result = project({ text: 'weather cue', receipts: [receipt] });
  assert.equal(result.patch[materialKey].text, 'weather cue');
  assert.deepEqual(result.receipts, [receipt]);
  await api.injection.bindStandaloneBridgeBook();
  await runtime.syncLatest();
  assert.equal(bridgeEntry(materialKey).enabled, true);
  assert.equal(bridgeEntry(materialKey).position.order, 507);
});
