const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createPhenologyExtensions } = require('../src/phenology');
const { createCreatureDomain } = require('../src/creaturePool');
const { createMaterialDomain } = require('../src/floraMaterialPool');

test('creature domain unregister clears production runtime projection and preserves physical journal', () => {
  const vars = { astaria_weather_seed: 'r4-creature-unregister', astaria_creature_journal: [{ op: 'near', id: 'creature:a', floor: 3 }] };
  const rawHost = { getLastMessageId: () => 0, getChatMessages: () => [], getVariables: () => vars,
    insertOrAssignVariables: patch => Object.assign(vars, patch) };
  const chatVars = createChatVarVault(rawHost), domains = createDomainRegistry();
  const injection = createInjectionRegistry(domains);
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem: () => {} });
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: () => 0 });
  const state = { creature: { entries: [{ codexId: 'creature:a' }], rows: [{}], companion: {}, candidates: [{}],
    pickedId: 'creature:a', revealedId: 'creature:a', revealedIds: ['creature:a'], encountered: new Set(['creature:a']),
    unlocked: { 'creature:a': { imageUnmasked: true } }, woken: ['creature:a'], fragmentLights: { 'creature:a': ['appearance'] },
    promptText: 'old prompt', poolSummary: {}, cooldownActive: true, scene: {}, events: [{}], distantEntry: {}, worldAppearEntry: {} } };
  const runtime = createTurnRuntime({ h: chatVars.host, STATE: state, chatVars, domains, pools, injection, coordinator,
    readers: createHostReaders(chatVars.host), environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions: createPhenologyExtensions(), prefsStore: {}, isActive: () => true, deferRuntimeAttachment: true });
  domains.registerDomain(createCreatureDomain());
  assert.equal(runtime.astariaApi.domains.unregister('creature'), true);
  assert.deepEqual(state.creature, { enabled: false, entries: [], rows: [], companion: null, candidates: [],
    pickedId: null, revealedId: null, revealedIds: [], encountered: new Set(), unlocked: {}, woken: [], fragmentLights: {},
    promptText: '', poolSummary: null, cooldownActive: false, scene: null, events: [], distantEntry: null, worldAppearEntry: null,
    guaranteedRefs: [], playerTier: null, playerTierOverride: null, fragmentMode: 'peek' });
  assert.deepEqual(vars.astaria_creature_journal, [{ op: 'near', id: 'creature:a', floor: 3 }]);
});

test('creature domain output reaches material domain through coordinator upstream', () => {
  const raw = { comment: '[DLC][魔物][源生物]', content: '真名: 源生物\n生物分类: 魔造魔宠\n刷新模式: 伴生\n体型: 小型\n外形: 白色。\n栖息地: 奥古斯提姆帝国腹地' };
  const creatureSpec = createCreatureDomain();
  const [creature] = creatureSpec.worldbook.parseEntries([raw]);
  const material = { id: 'material:drop', name: '掉落材料', domain: 'material', sourceCreature: creature.name, regionIds: ['augustium'], rule: { baseWeight: 1 } };
  const domains = createDomainRegistry();
  domains.registerDomain({ ...createMaterialDomain(), worldbook: { parseEntries: () => ({ all: [material], materials: [material], plants: [] }) } });
  domains.registerDomain(creatureSpec);
  domains.ingest([raw]);
  const pools = createPoolCodexService(domains, { getItem: () => null });
  const coordinator = createTurnCoordinator({ domains, pools, injection: {}, estimateTokens: () => 0 });
  const environment = { location: { regionId: 'augustium', subRegionId: 'augustium_redhill', tags: ['forest'] },
    time: { month: 5, periodId: 'noon', totalSlots: 1 }, axes: {}, ecology: {} };
  const run = events => coordinator.evaluateDomains({ msgId: 1, allowCollect: false }, environment, [], { astaria_creature_journal: events },
    { environment, location: environment.location, time: environment.time, seed: 'test' }).outputs;
  const before = run([]), near = run([{ op: 'near', id: creature.codexId, floor: 1 }]);
  assert.equal(before.material.rows[0].reason, 'source-creature-unsatisfied');
  assert.equal(near.creature.revealedId, creature.codexId);
  assert.equal(near.material.rows[0].localGatePassed, true);
  assert.equal(near.material.rows[0].source.found, true);
  assert.equal(near.material.rows[0].source.displayName, creature.name);
});

test('R3 pressure providers are selected by declared capability and merged', () => {
  const domains = { ordered: () => [
    { id: 'a', capabilities: ['pressureProvider'], consumes: [], optionalConsumes: [], evaluate: () => ({ slots: { alpha: { value: 7 }, shared: { value: 5 } } }), preparePressureReplay: () => ({ slots: { alpha: { value: 7 }, shared: { value: 5 } } }) },
    { id: 'b', capabilities: ['pressureProvider'], consumes: [], optionalConsumes: [], evaluate: () => ({ slots: { beta: { value: 9 }, shared: { value: 11 } } }), preparePressureReplay: () => ({ slots: { beta: { value: 9 }, shared: { value: 11 } } }) },
    { id: 'reader', capabilities: ['pressureConsumer'], consumes: [], optionalConsumes: [], evaluate: ({ blackboard }) => ({ pressure: blackboard.base.pressure }) }
  ], getCatalog: () => ({ all: [] }) };
  const pools = { getPoolPolicy: () => ({ enabled: true, modes: {}, mutedIds: [] }), readJournal: () => [], replay: () => ({}) };
  const coordinator = createTurnCoordinator({ domains, pools, injection: {}, estimateTokens: () => 0 });
  const environment = { location: { regionId: 'augustium', subRegionId: 'augustium_redhill' }, time: { totalSlots: 1 }, axes: {}, ecology: {} };
  const result = coordinator.evaluateDomains({ msgId: 1, pureChassisMode: false }, environment, [], {}, { environment });
  assert.equal(result.outputs.reader.pressure.alpha, 7);
  assert.equal(result.outputs.reader.pressure.beta, 9);
  assert.equal(result.blackboard.base.pressure.shared, 11);
  assert.deepEqual(result.diagnostics.pressureSlotConflicts, [{ slot: 'shared', providers: ['a', 'b'], value: 11 }]);
});
