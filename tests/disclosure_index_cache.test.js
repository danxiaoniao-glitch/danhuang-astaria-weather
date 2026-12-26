'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPublicTermIndex } = require('../src/ui/units/textFloatTermIndexUnit');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createCreatureDomain } = require('../src/creaturePool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createChatVarVault, createSharedPrefsStore, resolveDomainJournalKey } = require('../src/storageAdapter');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');

function fixture(t, specs, { liveTurn = false } = {}) {
  let floor = 4;
  let chat = {};
  let occult = false;
  let listCalls = 0;
  let replayCalls = 0, occultReads = 0;
  const chatVars = createChatVarVault({
    getLastMessageId: () => floor,
    getVariables: () => chat,
    insertOrAssignVariables: patch => Object.assign(chat, patch)
  });
  const registry = createDomainRegistry();
  const domains = { ...registry, list() { listCalls++; return registry.list(); } };
  for (const spec of specs) domains.registerDomain(spec);
  const data = new Map();
  const layout = { getItem: key => data.get(key), setItem: (key, value) => { data.set(key, value); return true; } };
  const prefsStore = createSharedPrefsStore(layout, {
    occultSystemEnabled: { read: () => { occultReads++; return occult; }, write: enabled => { occult = enabled; } }
  });
  const service = createPoolCodexService(domains, layout);
  const pools = { ...service, replay(...args) { replayCalls++; return service.replay(...args); } };
  const injection = createInjectionRegistry(domains);
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: () => 0 });
  const runtime = createTurnRuntime({ h: chatVars.host,
    STATE: { creature: { entries: domains.getCatalog('creature')?.all || [] } }, chatVars, domains, pools, injection, coordinator,
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions: {}, prefsStore,
    readers: { getLatestMessageId: () => floor,
      readStatData: () => liveTurn ? { 世界: { 时间: '489年8月24日 上午', 地点: '渡鸦港' } } : {},
      readChatSlice: () => [], getOrCreateSeed: () => 'disclosure-cache', getEternalOverride: () => null,
      getMageBias: () => null, readRecentUserMessages: () => [], readRecentAssistantMessages: () => [] },
    isActive: () => true, deferRuntimeAttachment: true });
  t.after(() => runtime.releaseGeo());
  return { api: runtime.astariaApi, runtime, registry, chatVars,
    get occultReads() { return occultReads; },
    get listCalls() { return listCalls; }, get replayCalls() { return replayCalls; },
    setFloor: value => { floor = value; }, replaceHostVar: (key, value) => { chat[key] = value; },
    changeChat() { chat = {}; runtime.changeChat(); } };
}

function descriptor(id, entries, view = {}) {
  return { id, evaluate: () => ({}), worldbook: { parseEntries: () => entries },
    codexViews: [{ id, domain: id, label: id, kind: id, ...view }] };
}

test('public term rebuild reads each backend domain once and never keeps state across rebuilds', () => {
  const calls = [], rows = ['plant', 'material', 'plant', 'material'].map((kind, i) => ({
    kind, catalogDomain: 'material', subkind: kind, entry: { name: `Name ${i}` }
  }));
  const api = { codex: { getDisclosureIndex: () => ({ rows }), getDomainCodex(domain) { calls.push(domain); return {}; } },
    domains: { getEvaluatedState(domain) { calls.push(`state:${domain}`); return {}; } } };
  const first = buildPublicTermIndex({ api });
  const second = buildPublicTermIndex({ api });
  const batch = ['plant', 'state:plant', 'material', 'state:material'];
  assert.deepEqual(calls, [...batch, ...batch]);
  assert.notStrictEqual(first.rows[0].codex, second.rows[0].codex);
  assert.notStrictEqual(first.rows[0].state, second.rows[0].state);
});

function assertRebuilt(codex, previous) {
  const next = codex.getDisclosureIndex();
  assert.notStrictEqual(next, previous);
  assert.notEqual(next.revision, previous.revision);
  assert.strictEqual(codex.getDisclosureIndex(), next);
  return next;
}

test('500-entry public index and row queries reuse deeply frozen references without replay or catalog enumeration', t => {
  const entries = Array.from({ length: 500 }, (_, i) => ({ id: `entry_${i}`, name: `Entry ${i}`, fragments: [{ key: 'appearance' }] }));
  const f = fixture(t, [descriptor('archive', entries)]);
  const { codex } = f.api;
  const before = f.occultReads;
  const index = codex.getDisclosureIndex();
  assert.equal(f.occultReads - before, 1);
  assert.equal(f.replayCalls, 1);
  assert.equal(index.rows.length, 500);
  const ref = { domain: 'archive', entryId: 'entry_499' };
  const row = index.rows[499];
  for (const value of [index, index.rows, index.views, index.views[0], row, row.entry, row.entry.fragments[0], row.presentation, row.ref]) {
    assert.ok(Object.isFrozen(value));
  }
  assert.throws(() => { row.entry.fragments[0].key = 'mutated'; }, TypeError);
  const initialWork = [f.listCalls, f.replayCalls];
  assert.ok(initialWork[1] > 0, 'the cold index actually evaluated entry presentations');
  const start = performance.now();
  for (let i = 0; i < 30; i++) {
    assert.strictEqual(codex.getDisclosureIndex(), index);
    assert.strictEqual(codex.getDisclosureEntry(ref), row);
    assert.strictEqual(codex.getDisclosureEntry('Entry 499', 'archive'), row);
  }
  const elapsed = performance.now() - start;
  t.diagnostic(`30 warm index and 60 row queries: ${elapsed.toFixed(2)} ms`);
  assert.ok(elapsed < 500, `warm queries took ${elapsed} ms`);
  assert.deepEqual([f.listCalls, f.replayCalls], initialWork);

  entries[499] = { ...entries[499], name: 'Edited at the same catalog size' };
  f.registry.ingest([]);
  const edited = assertRebuilt(codex, index);
  assert.equal(edited.rows.length, 500);
  assert.equal(codex.getDisclosureEntry(ref).name, entries[499].name);
  assert.equal(index.rows[499].name, 'Entry 499');

  f.registry.publishViews({ archive: { rows: [{ entryId: ref.entryId, probability: 0.25, eligibleHere: true }] } });
  const evaluated = assertRebuilt(codex, edited);
  assert.equal(codex.getDisclosureEntry(ref).presentation.probFrac, 0.25);
  f.api.domains.register(descriptor('new_domain', [{ id: 'new', name: 'New' }]));
  assert.equal(assertRebuilt(codex, evaluated).rows.length, 501);
  const added = codex.getDisclosureIndex();
  assert.equal(f.api.domains.unregister('new_domain'), true);
  assert.equal(assertRebuilt(codex, added).rows.length, 500);
});

test('floor cutoff and chat ledger revisions invalidate plant gates before another snapshot is published', t => {
  const ref = { domain: 'plant', entryId: 'material:plant-1' };
  const plant = { id: ref.entryId, name: 'A plant', subkind: 'plant', occultProperty: 'Hidden field' };
  const material = createMaterialDomain();
  const f = fixture(t, [{ ...material, worldbook: { parseEntries: () => [plant] }, codexViews: [material.codexViews[0]] }]);
  const { codex } = f.api;
  const locked = codex.getDisclosureIndex();
  assert.equal(locked.rows[0].imageUnmasked, false);
  const key = resolveDomainJournalKey('material', material.persistence);
  f.chatVars.host.insertOrAssignVariables({ [key]: [{ op: 'near', domain: 'material', entryId: plant.id, floor: 4 }] }, { type: 'chat' });
  const discovered = assertRebuilt(codex, locked);
  assert.equal(discovered.rows[0].unlocked, true);
  assert.equal(discovered.rows[0].imageUnmasked, true);
  assert.equal(discovered.rows[0].sectionFloors[plant.id].appearance, 4);
  f.setFloor(3);
  const rolledBack = assertRebuilt(codex, discovered);
  assert.equal(rolledBack.rows[0].unlocked, false);
  assert.equal(rolledBack.rows[0].imageUnmasked, false);
  assert.deepEqual(rolledBack.rows[0].sectionFloors, {});

  // The vault notices tracked top-level replacements without requiring a full snapshot read first.
  f.replaceHostVar(key, [{ op: 'near', domain: 'material', entryId: plant.id, floor: 3 }]);
  const replaced = assertRebuilt(codex, rolledBack);
  assert.equal(replaced.rows[0].sectionFloors[plant.id].appearance, 3);
  f.changeChat();
  const switched = assertRebuilt(codex, replaced);
  assert.equal(switched.rows[0].unlocked, false);
});

test('public preferences and same-floor manual record/revoke invalidate synchronous disclosure reads', async t => {
  const entry = { id: 'weather:one', name: 'Weather one', occultProperty: 'Hidden field' };
  const ref = { domain: 'weather', entryId: entry.id };
  const f = fixture(t, [descriptor('weather', [entry])]);
  const { codex, store } = f.api;
  const locked = codex.getDisclosureIndex();
  const subscriberReads = [];
  const unsubscribe = store.subscribe(['codex'], () => subscriberReads.push(codex.getDisclosureIndex()));
  codex.manualRecord(ref);
  const recorded = assertRebuilt(codex, locked);
  assert.strictEqual(subscriberReads.at(-1), recorded);
  assert.equal(recorded.rows[0].displayName, entry.name);
  assert.equal(recorded.rows[0].presentation.occultProperty, null);
  await store.patchPrefs({ occultSystemEnabled: true });
  const prefsChanged = assertRebuilt(codex, recorded);
  assert.equal(prefsChanged.rows[0].presentation.occultProperty, entry.occultProperty);
  codex.revokeManualRecord(ref);
  const revoked = assertRebuilt(codex, prefsChanged);
  assert.strictEqual(subscriberReads.at(-1), revoked);
  assert.equal(revoked.rows[0].displayName, '???');
  assert.equal(revoked.rows[0].presentation.occultProperty, null);
  unsubscribe();
  await f.runtime.syncLatest(false, { skipCodex: true });
});

test('creature manual disclosure and revoke update cached fragment and image gates on the same floor', async t => {
  const spec = createCreatureDomain();
  const [entry] = spec.worldbook.parseEntries([{ comment: '[DLC][魔物][试验生物]',
    content: '真名: 试验生物\n生物分类: 魔造魔宠\n体型: 小型\n外形: 白色。\n栖息地: 渡鸦港' }]);
  const ref = { domain: 'creature', entryId: entry.codexId };
  const f = fixture(t, [{ ...spec, worldbook: { parseEntries: () => [entry] } }], { liveTurn: true });
  const { codex } = f.api;
  const locked = codex.getDisclosureIndex();
  await codex.manualRecord(ref);
  const recorded = assertRebuilt(codex, locked);
  assert.equal(recorded.rows[0].imageUnmasked, true);
  assert.equal(recorded.rows[0].fragmentLights[entry.codexId].manual.appearance, 4);
  await codex.revokeManualRecord(ref);
  const revoked = assertRebuilt(codex, recorded);
  assert.equal(revoked.rows[0].unlocked, false);
  assert.equal(revoked.rows[0].imageUnmasked, false);
  assert.deepEqual(revoked.rows[0].fragmentLights, {});
});
