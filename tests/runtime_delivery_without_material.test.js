const test = require('node:test');
const assert = require('node:assert/strict');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { estimateTextTokens } = require('../src/bridge');
const { CREATURE_JOURNAL_KEY } = require('../src/creatureJournal');
const { W3_CUE_VAR, w3EntryRef, w3RefKey } = require('../src/virtualGreenLight');
const worldbook = Object.values(require('../worldbooks/世界的世界书.json').entries);

test('unloading material preserves weather and phenology cue delivery and creature wake receipts', async () => {
  const domains = createDomainRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  for (const spec of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions), createMaterialDomain()]) {
    domains.registerDomain(spec);
  }
  domains.ingest(worldbook);
  const vars = { astaria_weather_seed: 'v21-wake', stat_data: { 世界: { 地点: '迷雾村', 时间: '489年5月5日 12:00' } } };
  const messages = [{ role: 'user', message: '听说过深水河鳄吗？' }];
  const commits = [];
  const chatVars = createChatVarVault({
    getLastMessageId: () => messages.length - 1,
    getChatMessages: () => messages,
    getVariables: opts => opts.type === 'chat' ? vars : {},
    insertOrAssignVariables(patch) { commits.push(patch); Object.assign(vars, patch); }
  });
  const injection = createInjectionRegistry(domains);
  const pools = createPoolCodexService(domains, { getItem: () => null });
  const coordinator = createTurnCoordinator({ domains, pools, injection, phenologyExtensions, estimateTokens: estimateTextTokens });
  const STATE = { creature: { entries: domains.getCatalog('creature').all }, catalog: domains.getCatalog('weather'),
    lastScanAt: Date.now(), lastSnapshot: null, bridgeResult: { ok: false, reason: 'no_api' } };
  const runtime = createTurnRuntime({ h: chatVars.host, STATE, chatVars, domains, injection, pools, coordinator,
    readers: createHostReaders(chatVars.host), environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions,
    prefsStore: { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({ companionMaxPerTurn: 0, greenLightTokenBudget: 2000 }) },
    isActive: () => true, deferRuntimeAttachment: true });
  const api = runtime.astariaApi;
  assert.equal(api.domains.unregister('material'), true);
  assert.equal(api.domains.getCatalog('material'), null);
  const weather = domains.getCatalog('weather').byName['暴风雪'];
  const phenology = domains.getCatalog('phenology').all.find(entry => entry.name === '沙海融化');
  const creature = domains.getCatalog('creature').all.find(entry => entry.name === '深水河鳄');
  const creatureRef = w3EntryRef(creature, 'creature');
  const cueKeys = [[weather, 'weather'], [phenology, 'phenology']].map(([entry, domain]) => {
    const ref = w3EntryRef(entry, domain);
    assert.equal(api.injection.queueNextTurnCue(ref).ok, true);
    return w3RefKey(ref);
  });

  await runtime.syncLatest(false, { skipCodex: true });
  assert.ok(vars.astaria_inject_material.text.includes(weather.name));
  assert.ok(vars.astaria_inject_material.text.includes(phenology.name));
  assert.match(vars.astaria_creature_inject.text, /深水河鳄（传闻局部认知/);
  assert.deepEqual(vars[W3_CUE_VAR].map(row => row.status), ['queued', 'queued']);
  assert.equal(vars.astaria_creature_codex?.[creature.codexId], undefined);

  messages.push({ role: 'assistant', message: '先看看四周。' });
  await runtime.syncLatest(false);
  const committed = commits.findLast(patch => patch.astaria_weather_history);
  assert.deepEqual(committed[W3_CUE_VAR].map(row => [row.key, row.status, row.consumedAtMsgId]),
    cueKeys.map(key => [key, 'consumed', 1]));
  assert.deepEqual(committed[CREATURE_JOURNAL_KEY].filter(row => row.op === 'wake'),
    [{ op: 'wake', id: creature.codexId, floor: 1 }]);
  assert.deepEqual(committed.astaria_creature_codex[creature.codexId], { msgId: 1, imageUnmasked: false });
  const floor = committed.astaria_weather_history.at(-1);
  assert.deepEqual(floor.wake.passiveKeys, [w3RefKey(creatureRef)]);
  assert.equal(Object.hasOwn(floor.domains, 'material'), false);
});
