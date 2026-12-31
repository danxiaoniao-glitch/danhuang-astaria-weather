'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { memoStorageLoadCodex, recordCodexFromSnapshot, loadMemoBook } = require('../src/memoStorage');
const { replayCreatureJournal } = require('../src/creatureJournal');
const { createChatVarVault } = require('../src/storageAdapter');

function mergeOnlyHost(initial = {}) {
  const vars = structuredClone(initial);
  const merge = (dst, src) => {
    for (const [key, value] of Object.entries(src || {})) {
      if (Array.isArray(value)) dst[key] = structuredClone(value);
      else if (value && typeof value === 'object') { dst[key] ||= {}; merge(dst[key], value); }
      else dst[key] = value;
    }
  };
  return { vars, getVariables: () => vars, insertOrAssignVariables: patch => merge(vars, patch) };
}

test('codex story floors become explicit tombstones on merge-only rollback', () => {
  const raw = mergeOnlyHost();
  const vault = createChatVarVault(raw);
  const h = vault.host;
  const snap = { time: { year: 1, month: 2, day: 3, periodLabel: '夜' }, currentRegion: { shortName: '北境' }, localSurprise: { name: '流星雨' } };
  recordCodexFromSnapshot(h, snap, { msgId: 2, autoMintMemo: false, blacklistNames: [], mutedNames: [] });
  assert.deepEqual(memoStorageLoadCodex(h).unlocked['流星雨'].storyFloors, [2]);
  vault.run(() => vault.rollbackAfterFloor(1, []));
  assert.equal(raw.vars.astaria_weather_codex.unlocked['流星雨'].revoked, true);
  assert.deepEqual(raw.vars.astaria_weather_codex.unlocked['流星雨'].storyFloors, []);
  assert.deepEqual(memoStorageLoadCodex(h, { maxFloor: 1 }).unlocked, {});
});

test('rollback preserves permanent codex sources and tombstones untouched automatic pages', () => {
  const raw = mergeOnlyHost({
    astaria_weather_codex: { unlocked: { manual: { storyFloors: [3], storyHistory: [{ floor: 3, firstAt: '3日', region: '西境' }], sources: { story: true, memo: false, manual: true } } } },
    astaria_weather_memo: { entries: {
      untouched: { note: '', updatedAt: 0, originFloor: 3 },
      edited: { note: '玩家笔记', updatedAt: 5, originFloor: 3 },
      cross: { note: '', updatedAt: 0, crossSave: true, originFloor: 3 }
    }, order: ['untouched', 'edited', 'cross'], inbox: [{ name: '纸条', originFloor: 3 }] }
  });
  const vault = createChatVarVault(raw);
  vault.run(() => vault.rollbackAfterFloor(2, []));
  assert.equal(raw.vars.astaria_weather_codex.unlocked.manual.revoked, false);
  assert.equal(memoStorageLoadCodex(vault.host, { maxFloor: 2 }).unlocked.manual.sources.manual, true);
  assert.equal(raw.vars.astaria_weather_memo.entries.untouched, null);
  assert.equal(loadMemoBook(vault.host, { unlocked: {} }).entries.untouched, undefined);
  vault.host.insertOrAssignVariables({ astaria_weather_memo: { entries: { untouched: { name: 'untouched', note: '', updatedAt: 0, originFloor: 4 } }, order: ['untouched'] } }, { type: 'chat' });
  assert.equal(loadMemoBook(vault.host, { unlocked: {} }).entries.untouched.originFloor, 4);
  assert.equal(raw.vars.astaria_weather_memo.entries.edited.note, '玩家笔记');
  assert.equal(raw.vars.astaria_weather_memo.entries.cross.crossSave, true);
  assert.deepEqual(raw.vars.astaria_weather_memo.inbox, []);
});

test('loader retains legacy and manual or memo sources while filtering story floors', () => {
  const h = mergeOnlyHost({ astaria_weather_codex: { unlocked: {
    legacy: { firstAt: 'old' },
    future: { storyFloors: [4], storyHistory: [{ floor: 4, firstAt: 'future', region: 'south' }], sources: { story: true } },
    manual: { storyFloors: [4], sources: { story: true, manual: true } },
    memo: { storyFloors: [4], sources: { story: true, memo: true } }
  } } });
  const data = memoStorageLoadCodex(h, { maxFloor: 2 }).unlocked;
  assert.equal(data.legacy.firstAt, 'old');
  assert.equal(data.future, undefined);
  assert.equal(data.manual.sources.manual, true);
  assert.equal(data.memo.sources.memo, true);
});

test('merge-only rollback revokes future creature cards and re-masks a retained wake', () => {
  const raw = mergeOnlyHost({
    astaria_creature_journal: [
      { floor: 2, msgId: 2, id: 'wake', op: 'wake' },
      { floor: 3, msgId: 3, id: 'wake', op: 'near' },
      { floor: 4, msgId: 4, id: 'future', op: 'near' }
    ],
    astaria_creature_codex: { wake: { msgId: 2, imageUnmasked: true }, future: { msgId: 4, imageUnmasked: true } }
  });
  const vault = createChatVarVault(raw);
  const creatureEntries = ['wake', 'future'].map(codexId => ({ codexId, fragments: [{ key: 'appearance' }] }));
  vault.run(() => vault.rollbackAfterFloor(2, { creatureEntries, replayCreature: replayCreatureJournal }));
  assert.deepEqual(raw.vars.astaria_creature_journal.map(event => event.floor), [2]);
  assert.deepEqual(raw.vars.astaria_creature_codex, { wake: { msgId: 2, imageUnmasked: false }, future: null });
  assert.deepEqual(vault.getSnapshot().astaria_creature_codex, raw.vars.astaria_creature_codex);
});

test('merge-only rollback drops future auto pages and repeat slips, allowing the same floor to be generated again', () => {
  const raw = mergeOnlyHost();
  const vault = createChatVarVault(raw);
  const collection = { autoMintMemo: true, blacklistNames: [], mutedNames: [] };
  function collect(name, msgId) {
    const snap = { time: { month: 1, day: msgId, periodLabel: '夜' }, localSurprise: { name } };
    return recordCodexFromSnapshot(vault.host, snap, { ...collection, msgId });
  }
  collect('保留', 1);
  assert.deepEqual(collect('未来', 3).newlyGrantedPages, ['未来']);
  assert.equal(collect('保留', 3).inboxAdded[0].originFloor, 3);
  assert.equal(raw.vars.astaria_weather_memo.entries.未来.originFloor, 3);
  vault.host.insertOrAssignVariables({ astaria_weather_memo: {
    inbox: [{ name: '旧版重复纸条', dedupKey: '3|旧版重复纸条' }, ...loadMemoBook(vault.host).inbox], ackedTurnKey: '3'
  } }, { type: 'chat' });
  vault.run(() => vault.rollbackAfterFloor(1));
  assert.equal(raw.vars.astaria_weather_memo.entries.未来, null);
  assert.deepEqual(loadMemoBook(vault.host).order, ['保留']);
  assert.deepEqual(raw.vars.astaria_weather_memo.inbox, []);
  assert.deepEqual(raw.vars.astaria_weather_memo.seenInboxKeys, ['1|保留']);
  assert.equal(raw.vars.astaria_weather_memo.ackedTurnKey, '');
  assert.equal(collect('保留', 3).inboxAdded.length, 1);
  assert.deepEqual(collect('未来', 3).newlyGrantedPages, ['未来']);
});

const DOMAINS = ['weather', 'phenology', 'plant', 'material'];
function rollbackRuntimeFixture(worldbookHost = {}) {
  const { createTurnRuntime, createTurnCoordinator } = require('../src/turnCoordinator');
  const { createDomainRegistry } = require('../src/domainRegistry');
  const { createPoolCodexService } = require('../src/poolCodexService');
  const { createHostReaders } = require('../src/hostResolver');
  const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
  let vars = { astaria_weather_seed: 'floor-rollback-test' };
  const messages = [{ role: 'user', message: '开始旅程。' }, { role: 'assistant', message: '第1楼' }];
  let revision = 0;
  const h = {
    ...worldbookHost,
    getLastMessageId: () => messages.length - 1,
    getChatMessages: () => messages,
    getVariables: options => options?.type === 'chat' ? vars : ({ stat_data: { 世界: { 时间: `489年8月${24 + Number(options?.message_id || 0)}日 上午`, 地点: '渡鸦港' } } }),
    insertOrAssignVariables(patch) {
      const merge = (dst, src) => { for (const [key, value] of Object.entries(src || {})) {
        if (Array.isArray(value)) dst[key] = structuredClone(value);
        else if (value && typeof value === 'object') { dst[key] ||= {}; merge(dst[key], value); }
        else dst[key] = value;
      } };
      merge(vars, patch); revision++;
    }
  };
  const chatVars = createChatVarVault(h);
  const domains = createDomainRegistry();
  const entries = {
    weather: [{ id: 'weather:sky-1', entryId: 'weather:sky-1', name: '楼一星雨' }, { id: 'weather:sky-2', entryId: 'weather:sky-2', name: '楼二星雨' }],
    phenology: [{ id: 'p-1', entryId: 'phenology:p-1', name: '楼一现象' }, { id: 'p-2', entryId: 'phenology:p-2', name: '楼二现象' }],
    plant: [{ id: 'material:plant-1', entryId: 'material:plant-1', codexId: 'material:plant-1', name: '楼一植物', domain: 'plant', subkind: 'plant' }, { id: 'material:plant-2', entryId: 'material:plant-2', codexId: 'material:plant-2', name: '楼二植物', domain: 'plant', subkind: 'plant' }],
    material: [{ id: 'material:ore-1', entryId: 'material:ore-1', name: '楼一材料', domain: 'material' }, { id: 'material:ore-2', entryId: 'material:ore-2', name: '楼二材料', domain: 'material' }]
  };
  for (const id of ['weather', 'phenology', 'material']) domains.registerDomain({ id, label: id, version: 1,
    worldbook: { parseEntries: () => id === 'material' ? [...entries.material, ...entries.plant] : entries[id] },
    evaluate: ({ turnCtx }) => id === 'phenology' ? { picked: entries.phenology[Number(turnCtx.msgId) >= 2 ? 1 : 0] } : {},
    collectTurnEvents: id === 'material' ? ({ turnCtx }) => {
      const index = Number(turnCtx.msgId) >= 2 ? 1 : 0;
      return [entries.plant[index], entries.material[index]].map(entry => ({ type: 'unlock', entryId: entry.id, seen: [entry.id], unlocked: { [entry.id]: true } }));
    } : undefined,
    persistence: { storageMode: 'namespaced', initialState: () => ({ seen: [], unlocked: {} }), journalReducer: (state, event) => {
      const seen = new Set(state.seen || []);
      const unlocked = { ...(state.unlocked || {}) };
      for (const key of event.seen || []) seen.add(key);
      if (event.entryId) seen.add(event.entryId);
      if (event.unlocked && typeof event.unlocked === 'object') Object.assign(unlocked, event.unlocked);
      else if (event.entryId) unlocked[event.entryId] = true;
      return { seen: [...seen], unlocked };
    } } });
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem() {} });
  const prefsStore = { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({}) };
  const readers = createHostReaders(chatVars.host);
  const injection = { renderAll: () => ({ patch: {}, breakdown: {} }), publishBreakdown() {}, ensureBridgeWorldbookSlots: async () => ({ ok: true }) };
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: () => 0 });
  const state = { creature: { entries: [] }, lastSnapshot: null, catalog: null, bridgeResult: { ok: true } };
  const runtime = createTurnRuntime({ h: chatVars.host, STATE: state, chatVars, domains, pools, injection, coordinator,
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions: {}, prefsStore, readers,
    isActive: () => true });
  function addNaturalUnlocks(floor) {
    const snapshot = { time: { year: 489, month: 8, day: 24 + floor, periodLabel: '上午', totalSlots: 10 + floor }, currentRegion: { shortName: '渡鸦港' }, localSurprise: { name: entries.weather[floor].name } };
    chatVars.host.insertOrAssignVariables({ astaria_weather_state: snapshot }, { type: 'chat' });
    const msgId = floor === 0 ? 1 : 3;
    recordCodexFromSnapshot(chatVars.host, snapshot, { msgId, autoMintMemo: false, blacklistNames: [], mutedNames: [] });
  }
  function lightIsLive(id, floor) {
    const entry = entries[id][floor];
    const ref = { domain: id, entryId: id === 'phenology' ? entry.name : entry.id, ...(id === 'plant' ? { subkind: 'plant' } : {}) };
    const presentation = runtime.astariaApi.codex.getEntryPresentation(ref);
    assert.ok(presentation, `${id} presentation missing; catalog=${JSON.stringify(domains.getCatalog(id === 'plant' ? 'material' : id))}; ref=${JSON.stringify(ref)}`);
    return presentation.isRevealed;
  }
  function assertLight(id, floor, expected) {
    assert.equal(lightIsLive(id, floor), expected, `${id} floor ${floor + 1} presentation; journal=${JSON.stringify(pools.replay('material', pools.readJournal('material', chatVars.getSnapshot(), Infinity)))}`);
    const codex = runtime.astariaApi.codex.getDomainCodex(id);
    const entry = entries[id][floor];
    const values = Object.values(codex.unlocked || {});
    const aliases = [entry.id, entry.entryId, entry.name, entry.id?.replace(/^phenology:/, '')];
    assert.equal(aliases.some(key => Object.hasOwn(codex.unlocked || {}, key)) || values.some(value => value?.id === entry.id || value?.entryId === entry.id || value === entry.name || value?.name === entry.name), expected,
      `${id} floor ${floor + 1} unlocked`);
  }
  return { vars, messages, runtime, domains, pools, chatVars, entries, addNaturalUnlocks, assertLight, get revision() { return revision; } };
}

function rollbackExtension(rollback, journalKey = 'custom_rollback_events') {
  return { id: 'rollback_archive', evaluate: () => ({}),
    collectTurnEvents: ({ turnCtx }) => [{ entryId: `entry-${turnCtx.msgId}` }],
    persistence: { storageMode: 'namespaced', journalKey, rollback, initialState: { seen: [] },
      journalReducer: (state, event) => ({ seen: [...state.seen, event.entryId] }) } };
}

function markedRollback(calls, provider) {
  return (rows, cutoff) => {
    calls.push({ provider, cutoff });
    return rows.filter(row => row.floor <= cutoff).map(row => ({ ...row, provider }));
  };
}

test('runtime pool rollback executes a private hook at cutoff and saves its result in one transaction', async () => {
  const f = rollbackRuntimeFixture();
  const calls = [];
  f.runtime.astariaApi.domains.register(rollbackExtension(markedRollback(calls, 'runtime')));
  await f.runtime.syncLatest(true);
  f.messages.push({ role: 'user', message: '继续。' }, { role: 'assistant', message: '新一楼' });
  await f.runtime.syncLatest(true);
  const original = structuredClone(f.vars.custom_rollback_events);
  assert.deepEqual(original, [{ entryId: 'entry-1', floor: 1 }, { entryId: 'entry-3', floor: 3 }]);

  f.chatVars.host.insertOrAssignVariables({
    astaria_creature_journal: [{ id: 'wake', op: 'wake', floor: 1, msgId: 1 }, { id: 'wake', op: 'near', floor: 3, msgId: 3 }],
    astaria_creature_codex: { wake: { msgId: 1, imageUnmasked: true } }
  }, { type: 'chat' });
  const options = { creatureEntries: [{ codexId: 'wake', fragments: [{ key: 'appearance' }] }],
    replayCreature: replayCreatureJournal,
    storageRegistry: new Map([['rollback_archive', [{ journalKey: 'custom_rollback_events', rollback() {
      assert.fail('caller registry must not replace the pool private registry');
    } }]]]) };
  const revision = f.revision;
  f.chatVars.run(() => {
    f.pools.rollbackAfterFloor(f.chatVars, 1, options);
    assert.equal(f.revision, revision, 'rollback waits for the enclosing transaction to commit');
    assert.deepEqual(f.chatVars.getStagedView().custom_rollback_events, [{ entryId: 'entry-1', floor: 1, provider: 'runtime' }]);
    assert.deepEqual(f.vars.custom_rollback_events, original, 'host data stays intact before commit');
  });
  assert.deepEqual(calls, [{ provider: 'runtime', cutoff: 1 }]);
  assert.equal(f.revision, revision + 1, 'all rollback results save in one host write');
  assert.deepEqual(f.vars.custom_rollback_events, [{ entryId: 'entry-1', floor: 1, provider: 'runtime' }]);
  assert.deepEqual(f.chatVars.getSnapshot().custom_rollback_events, f.vars.custom_rollback_events);
  assert.deepEqual(f.vars.astaria_creature_codex.wake, { msgId: 1, imageUnmasked: false }, 'creature replay options reach the vault');
  assert.deepEqual(f.pools.replay('rollback_archive', f.pools.readJournal('rollback_archive', f.chatVars.getSnapshot(), 1)), { seen: ['entry-1'] });
});

test('runtime pool replaces same-key hooks through explicit and lazy claims and cleans the active claim on unload', async () => {
  const f = rollbackRuntimeFixture();
  const calls = [];
  const original = rollbackExtension(markedRollback(calls, 'original'));
  f.runtime.astariaApi.domains.register(original);
  await f.runtime.syncLatest(true);
  const rollback = () => f.chatVars.run(() => f.pools.rollbackAfterFloor(f.chatVars, 1));

  const disposeOriginal = f.pools.registerDomainStorage(original.id);
  const disposeExplicit = f.pools.registerDomainStorage(original.id, rollbackExtension(markedRollback(calls, 'explicit')));
  disposeOriginal();
  rollback();
  assert.deepEqual(calls.pop(), { provider: 'explicit', cutoff: 1 });
  assert.equal(f.vars.custom_rollback_events[0].provider, 'explicit');

  // Reading resolves the live runtime descriptor and must reclaim its hook even at the same physical key.
  f.pools.readJournal(original.id, f.chatVars.getSnapshot());
  disposeExplicit();
  rollback();
  assert.deepEqual(calls.pop(), { provider: 'original', cutoff: 1 });
  assert.equal(f.vars.custom_rollback_events[0].provider, 'original');

  f.domains.registerDomain(rollbackExtension(markedRollback(calls, 'replacement')));
  rollback();
  assert.deepEqual(calls.pop(), { provider: 'replacement', cutoff: 1 });
  assert.equal(f.vars.custom_rollback_events[0].provider, 'replacement');

  // A replacement without a hook must use ordinary floor filtering, never the prior hook.
  f.domains.registerDomain(rollbackExtension(undefined));
  f.chatVars.host.insertOrAssignVariables({ custom_rollback_events: [{ floor: 1 }, { floor: 3 }] }, { type: 'chat' });
  rollback();
  assert.deepEqual(f.vars.custom_rollback_events, [{ floor: 1 }]);
  assert.deepEqual(calls, []);

  f.domains.registerDomain(rollbackExtension(markedRollback(calls, 'unloaded')));
  // Force a different lazy claim so unload must dispose the current registration, not its original handle.
  f.pools.registerDomainStorage(original.id, rollbackExtension(markedRollback(calls, 'temporary')));
  f.pools.readJournal(original.id, f.chatVars.getSnapshot());
  assert.equal(f.runtime.astariaApi.domains.unregister(original.id), true);
  assert.ok(!f.pools.journalKeys().includes('custom_rollback_events'));
  const retained = [{ floor: 1 }, { floor: 3 }];
  f.chatVars.host.insertOrAssignVariables({ custom_rollback_events: retained }, { type: 'chat' });
  rollback();
  assert.deepEqual(calls, []);
  assert.deepEqual(f.vars.custom_rollback_events, retained, 'unloaded journals are preserved and no longer rolled back');
});

test('pool rollback registries stay isolated between real runtimes with the same journal key', async () => {
  const left = rollbackRuntimeFixture(), right = rollbackRuntimeFixture();
  const calls = [];
  for (const [provider, f] of [['left', left], ['right', right]]) {
    f.runtime.astariaApi.domains.register(rollbackExtension(markedRollback(calls, provider)));
    await f.runtime.syncLatest(true);
  }
  left.runtime.astariaApi.domains.unregister('rollback_archive');
  right.chatVars.run(() => right.pools.rollbackAfterFloor(right.chatVars, 1));
  assert.deepEqual(calls, [{ provider: 'right', cutoff: 1 }]);
  assert.equal(right.vars.custom_rollback_events[0].provider, 'right');
  assert.deepEqual(left.vars.custom_rollback_events, [{ entryId: 'entry-1', floor: 1 }]);
});

test('merge-only rollback clips only custom manual rows after cutoff, preserving permanent and legacy records', () => {
  const permanent = Object.fromEntries([...DOMAINS, 'book', 'sdk_archive'].map(domain =>
    [domain, { kept: { manual: true, floor: 4 }, revoked: { manual: false, floor: 5 } }]));
  const kept = { atCutoff: { manual: true, floor: 2 }, legacy: { manual: true }, tombstone: null };
  const raw = mergeOnlyHost({ astaria_codex_manual_v1: { ...permanent,
    custom_archive: { ...kept, later: { manual: true, floor: 3 } } } });
  const vault = createChatVarVault(raw);
  const expected = { ...permanent, custom_archive: { ...kept, later: null } };
  for (let i = 0; i < 2; i++) {
    vault.run(() => vault.rollbackAfterFloor(2, []));
    assert.deepEqual(raw.vars.astaria_codex_manual_v1, expected);
    assert.deepEqual(vault.getSnapshot().astaria_codex_manual_v1, expected);
  }
});

test('offline truncation with only a future custom manual record cannot re-unlock on floor reuse', async () => {
  const { worldbookHost } = require('./pack5in1_turn_fixture');
  const domain = 'custom_archive', entryId = '旧卷';
  const manifest = { id: domain, label: '卷宗', mode: 'codex_only', entryPrefix: '[DLC][卷宗]',
    fields: [{ key: '正文', type: 'text', visibility: 'locked', slot: 'section' }] };
  const f = rollbackRuntimeFixture(worldbookHost([
    { uid: 0, comment: '[DLC][图鉴定义][卷宗]', disable: true, content: `<%# astaria-domain-manifest:v1\n${JSON.stringify(manifest)}\n%>` },
    { uid: 1, comment: `[DLC][卷宗][${entryId}]`, content: `${entryId}:\n  正文: 私有记载` }
  ]));
  f.domains.registerDomain(require('../src/engine').createWeatherDomain());
  const { codex, store } = f.runtime.astariaApi;
  f.chatVars.host.insertOrAssignVariables({ astaria_codex_manual_v1: {
    [domain]: { [entryId]: { manual: true, floor: 3 } }, book: { kept: { manual: true, floor: 3 } }
  } }, { type: 'chat' });
  await f.runtime.syncLatest(true);
  assert.equal(store.getLastRollbackCutoff(), 1);
  assert.equal(f.vars.astaria_codex_manual_v1[domain][entryId], null);
  assert.equal(f.vars.astaria_codex_manual_v1.book.kept.manual, true);
  f.messages.push({ role: 'user', message: '继续。' }, { role: 'assistant', message: '新卷' });
  await f.runtime.syncLatest(true);
  assert.equal(codex.getEntryPresentation({ domain, entryId }).isRevealed, false);
  assert.deepEqual(codex.getDomainCodex(domain).manualUnlocked, {});
  codex.manualRecord({ domain, entryId });
  await f.runtime.syncLatest(true);
  assert.equal(codex.getEntryPresentation({ domain, entryId }).manualUnlocked, true);
  assert.equal(codex.getDomainCodex(domain).manualUnlocked[entryId].fields.正文, '私有记载');
  f.runtime.invalidateCreatureFloor(3);
  await f.runtime.syncLatest(true);
  assert.equal(store.getLastRollbackCutoff(), 2);
  assert.equal(codex.getEntryPresentation({ domain, entryId }).isRevealed, false);
  assert.equal(f.vars.astaria_codex_manual_v1[domain][entryId], null);
});

test('runtime codex rollback across weather, phenology, plant and material on message deletion and offline reload', async () => {
  for (const eventMode of [true, false]) {
    const f = rollbackRuntimeFixture();
    // First floor has one permanent manual record in every catalog plus natural floor-one discoveries.
    await f.runtime.syncLatest(true, { skipCodex: true });
    f.addNaturalUnlocks(0);
    for (const id of DOMAINS) {
      const entry = f.entries[id][0];
      f.runtime.astariaApi.codex.manualRecord({ domain: id, entryId: entry.id, ...(id === 'plant' ? { subkind: 'plant' } : {}) });
    }
    f.messages.push({ role: 'user', message: '继续前进。' }, { role: 'assistant', message: '第2楼' });
    f.addNaturalUnlocks(1);
    await f.runtime.syncLatest(true);
    for (const id of DOMAINS) f.assertLight(id, 1, true);
    for (const id of DOMAINS) f.assertLight(id, 0, true);
    f.messages.pop();
    f.messages.pop();
    if (eventMode) {
      // Mirrors main.js MESSAGE_DELETED: invalidate the first floor after current journal.
      f.runtime.invalidateCreatureFloor(1);
    }
    // Without the event, syncLatest detects stale future floors from the shortened chat.
    await f.runtime.syncLatest(true, { skipCodex: true });
    for (const id of DOMAINS) {
      f.assertLight(id, 1, false);
      f.assertLight(id, 0, true);
    }
  }
});
