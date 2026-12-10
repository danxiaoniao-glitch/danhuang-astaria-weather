const test = require('node:test');
const assert = require('node:assert/strict');
const { PENDING_NEAR_INSPECTIONS_KEY, createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createPhenologyExtensions, createPhenologyDomain } = require('../src/phenology');
const { estimateTextTokens } = require('../src/bridge');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { worldbookHost, scanFixtureCatalog } = require('./pack5in1_turn_fixture');

function createChat() {
  return {
    messages: [{ is_user: true, mes: '出发。' }, { is_user: false, mes: '远处依稀有些动静。' }],
    vars: { astaria_weather_seed: 'v21-wake', stat_data: { 世界: { 地点: '迷雾村', 时间: '489年5月5日 12:00' } } }
  };
}

async function fixture() {
  const initial = createChat();
  let chat = initial, active = true, rejectCommit = false;
  const writes = [];
  const host = {
    SillyTavern: { getContext: () => ({ chat: chat.messages }) },
    getVariables: opts => opts.type === 'chat' ? chat.vars : {},
    insertOrAssignVariables(patch) {
      if (rejectCommit) throw new Error('rejected chat commit');
      writes.push(patch);
      Object.assign(chat.vars, patch);
    },
    ...worldbookHost()
  };
  const map = new Map();
  const storage = { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
  const chatVars = createChatVarVault(host);
  const domains = createDomainRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  for (const spec of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions), createMaterialDomain()]) domains.registerDomain(spec);
  await scanFixtureCatalog(host, domains);
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry();
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = { creature: { entries: domains.getCatalog('creature').all }, catalog: domains.getCatalog('weather'),
    lastScanAt: Date.now(), bridgeResult: { ok: false, reason: 'no_api' } };
  const runtime = createTurnRuntime({ h: chatVars.host, STATE, chatVars, domains, pools, injection, coordinator, prefsStore,
    readers: createHostReaders(chatVars.host), environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions, isActive: () => active });
  const api = runtime.astariaApi;
  const creature = api.domains.getCatalog('creature').all.find(row => row.name === '深水河鳄');
  const plant = api.domains.getCatalog('material').plants.find(row => row.name === '暗影颠茄');
  assert.ok(creature && plant);
  assert.ok(plant.aliases.includes('颠茄'));
  const pending = () => api.domains.getPendingNearInspections();
  const nearEvents = () => [chat.vars.astaria_creature_journal || [], chat.vars.astaria_domain_material_journal || []]
    .flat().filter(row => row.op === 'near');
  const unmasked = () => [api.codex.getDomainCodex('creature').imageUnmasked[creature.codexId] === true,
    api.codex.getDomainCodex('plant').imageUnmasked[plant.id] === true];
  return { ...initial, api, runtime, domains, creature, plant, pending, nearEvents, unmasked, writes,
    reject: value => { rejectCommit = value; }, stop: () => { active = false; },
    switchChat: next => { chat = next; runtime.changeChat(); }, initial };
}

const send = runtime => runtime.syncLatest(false, { skipCodex: true, auditPreSend: true });

test('clicks only reserve; aliases dedupe, revoke is scoped, and no refresh or assistant floor reveals either entry', async () => {
  const { api, runtime, messages, vars, creature, plant, pending, nearEvents, unmasked, writes } = await fixture();
  await runtime.syncLatest(false);
  const updates = [];
  api.store.subscribe(['pendingNear'], topics => updates.push(topics));
  const requested = await api.domains.triggerNearInspection(creature.name, 1);
  assert.deepEqual(requested, { domain: 'creature', entryId: creature.codexId, name: creature.name,
    originFloor: 1, requestedAtFloor: 1, status: 'pendingNear' });
  assert.ok(Object.isFrozen(requested));
  await api.codex.triggerNearInspection('颠茄', '1');
  assert.equal(writes.at(-1)[PENDING_NEAR_INSPECTIONS_KEY].length, 2);
  const nWrites = writes.length;
  await api.domains.triggerNearInspection(plant.name, 1);
  assert.equal(writes.length, nWrites);
  assert.equal(api.domains.triggerNearInspection('不存在的条目', 1), null);
  assert.equal(api.domains.triggerNearInspection(plant.name, 2), null);
  assert.equal(api.codex.isNearInspectionPending('颠茄', 1), true);
  assert.ok(Object.isFrozen(api.codex.getPendingNearInspections()));
  assert.deepEqual(unmasked(), [false, false]);
  assert.deepEqual(nearEvents(), []);
  assert.equal(updates.length, 2);

  await send(runtime); // Generation fallback on the same (assistant) floor.
  messages.push({ is_user: false, mes: '观察了一下远方。' });
  await runtime.syncLatest(false);
  assert.equal(pending().length, 2);
  assert.deepEqual(unmasked(), [false, false]);
  assert.deepEqual(nearEvents(), []);
  assert.doesNotMatch(vars.astaria_creature_inject.text, /近距遭遇/);
  assert.doesNotMatch(vars.astaria_inject_material.text, /植物近距观察/);

  assert.equal(await api.codex.revokeNearInspection(plant.name, 1), true);
  assert.equal(await api.domains.revokeNearInspection('颠茄', 1), false);
  assert.equal(api.domains.isNearInspectionPending(plant.name, 1), false);
  assert.equal(api.domains.isNearInspectionPending(creature.name, 1), true);
  assert.equal(await api.domains.revokeNearInspection(creature.name, 1), true);
  messages.push({ is_user: true, mes: '继续赶路。' });
  await send(runtime);
  assert.deepEqual(pending(), []);
  assert.deepEqual(unmasked(), [false, false]);
  assert.deepEqual(nearEvents(), []);
  assert.equal(api.domains.isNearInspectionPending(creature.name, 1), false);

  // Removing the floor that contained the revocation restores earlier reservations.
  messages.splice(2);
  await runtime.syncLatest(false);
  assert.equal(pending().length, 2);
  assert.deepEqual(unmasked(), [false, false]);
});

test('both journals and prompts advance atomically on the next completed user floor, and rollback requeues', async () => {
  const { api, runtime, messages, vars, creature, plant, pending, nearEvents, unmasked, writes, reject } = await fixture();
  await runtime.syncLatest(false);
  messages.push({ is_user: false, mes: '我们还有其他事情要办。' });
  await runtime.syncLatest(false);
  // The source can be an older card; advancement is based on the floor at click time.
  await api.domains.triggerNearInspection(creature.name, 1);
  await api.codex.triggerNearInspection(plant.name, 1);
  assert.deepEqual(pending().map(row => [row.originFloor, row.requestedAtFloor]), [[1, 2], [1, 2]]);
  messages.push({ is_user: true, mes: '继续调查。', complete: false });
  await send(runtime);
  assert.deepEqual(nearEvents(), []);
  assert.equal(pending().length, 2);
  messages[3].complete = true;
  reject(true);
  await assert.rejects(send(runtime), /rejected chat commit/);
  assert.deepEqual(unmasked(), [false, false]);
  assert.equal(pending().length, 2);
  assert.deepEqual(nearEvents(), []);
  reject(false);
  await send(runtime);
  const patch = writes.at(-1);
  assert.ok(patch[PENDING_NEAR_INSPECTIONS_KEY].every(row => row.status === 'consumed' && row.resolvedAtFloor === 3));
  assert.ok(patch.astaria_creature_journal.some(row => row.op === 'near' && row.floor === 3));
  assert.ok(patch.astaria_domain_material_journal.some(row => row.op === 'near' && row.floor === 3));
  assert.match(vars.astaria_creature_inject.text, /深水河鳄.*近距遭遇/);
  assert.match(vars.astaria_inject_material.text, /植物近距观察[\s\S]*暗影颠茄/);
  assert.deepEqual(unmasked(), [true, true]);
  assert.deepEqual(pending(), []);
  await send(runtime);
  assert.equal(nearEvents().length, 2);
  assert.equal(await api.domains.revokeNearInspection(creature.name, 1), false);

  messages.pop();
  await runtime.syncLatest(false);
  assert.deepEqual(unmasked(), [false, false]);
  assert.deepEqual(nearEvents(), []);
  assert.equal(pending().length, 2);
  messages.push({ is_user: true, mes: '再次调查。' });
  await send(runtime);
  assert.equal(nearEvents().length, 2);
  assert.deepEqual(pending(), []);
});

test('missed user turns, stale source floors, and unloaded or disabled domains do not disclose', async () => {
  const { api, runtime, domains, messages, vars, creature, plant, pending, nearEvents, unmasked } = await fixture();
  await runtime.syncLatest(false);
  await api.domains.triggerNearInspection(creature.name, 1);
  await api.domains.triggerNearInspection(plant.name, 1);
  // Simulate a native swipe that did not emit an explicit invalidation event.
  messages[1] = { ...messages[1], swipe_id: 1, mes: '另一条支线。' };
  messages.push({ is_user: true, mes: '继续。' });
  await send(runtime);
  assert.deepEqual(pending(), []);
  assert.deepEqual(nearEvents(), []);

  await api.domains.triggerNearInspection(creature.name, 1);
  await api.domains.triggerNearInspection(plant.name, 1);
  await api.pool.setDomainEnabled('creature', false);
  domains.unregister('material');
  domains.registerDomain(createMaterialDomain());
  assert.deepEqual(pending(), []);
  await runtime.syncLatest(false);
  await api.pool.setDomainEnabled('creature', true);
  assert.deepEqual(pending(), []);

  await api.domains.triggerNearInspection(plant.name, 1);
  messages.push({ is_user: true, mes: '未同步的下一句。' });
  assert.equal(await api.domains.revokeNearInspection(plant.name, 1), false, 'the user has already sent the next message');
  messages.push({ is_user: false, mes: '回应。' });
  await runtime.syncLatest(false);
  assert.deepEqual(pending(), []);
  assert.equal(vars[PENDING_NEAR_INSPECTIONS_KEY].at(-1).status, 'expired');
  messages.push({ is_user: true, mes: '更晚的一句。' });
  await send(runtime);
  assert.deepEqual(nearEvents(), []);
  assert.deepEqual(unmasked(), [false, false]);
});

test('queued work cannot cross chats or teardown, and existing near journals still replay', async () => {
  const { api, runtime, switchChat, initial, creature, plant, pending, nearEvents, stop, unmasked } = await fixture();
  await runtime.syncLatest(false);
  await api.domains.triggerNearInspection(plant.name, 1);
  const queued = api.domains.triggerNearInspection(creature.name, 1);
  const next = createChat();
  switchChat(next);
  assert.equal(await queued, null);
  assert.deepEqual(pending(), []);
  next.messages.push({ is_user: true, mes: '另一存档中的发言。' });
  await send(runtime);
  assert.deepEqual(nearEvents(), []);
  assert.equal(next.vars[PENDING_NEAR_INSPECTIONS_KEY], undefined);

  switchChat(initial);
  await runtime.syncLatest(false);
  assert.equal(pending().length, 1);
  const revoke = api.codex.revokeNearInspection(plant.name, 1);
  stop();
  assert.equal(await revoke, false);
  assert.deepEqual(pending(), []);
  assert.equal(initial.vars[PENDING_NEAR_INSPECTIONS_KEY][0].resolvedAtFloor, undefined);

  const legacy = await fixture();
  legacy.vars.astaria_creature_journal = [{ op: 'near', id: legacy.creature.codexId, floor: 1, imageUnmasked: true }];
  legacy.vars.astaria_domain_material_journal = [{ op: 'near', domain: 'material', entryId: legacy.plant.id, floor: 1, imageUnmasked: true }];
  await legacy.runtime.syncLatest(false);
  assert.deepEqual(legacy.unmasked(), [true, true]);
  assert.deepEqual(legacy.pending(), []);
  assert.deepEqual(unmasked(), [false, false]);
});
