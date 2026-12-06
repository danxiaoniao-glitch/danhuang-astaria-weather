'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCodex, recordCodexFromSnapshot } = require('../src/memoStorage');
const { createChatVarVault } = require('../src/storageAdapter');
const { createTurnRuntime, createTurnCoordinator } = require('../src/turnCoordinator');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createHostReaders } = require('../src/hostResolver');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');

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
  assert.deepEqual(loadCodex(h).unlocked['流星雨'].storyFloors, [2]);
  vault.run(() => vault.rollbackAfterFloor(1, []));
  assert.equal(raw.vars.astaria_weather_codex.unlocked['流星雨'].revoked, true);
  assert.deepEqual(raw.vars.astaria_weather_codex.unlocked['流星雨'].storyFloors, []);
  assert.deepEqual(loadCodex(h, { maxFloor: 1 }).unlocked, {});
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
  assert.equal(loadCodex(vault.host, { maxFloor: 2 }).unlocked.manual.sources.manual, true);
  assert.equal(raw.vars.astaria_weather_memo.entries.untouched, null);
  const { loadMemoBook } = require('../src/memoStorage');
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
  const data = loadCodex(h, { maxFloor: 2 }).unlocked;
  assert.equal(data.legacy.firstAt, 'old');
  assert.equal(data.future, undefined);
  assert.equal(data.manual.sources.manual, true);
  assert.equal(data.memo.sources.memo, true);
});

const DOMAINS = ['weather', 'phenology', 'plant', 'material'];
function rollbackRuntimeFixture(eventMode) {
  let vars = { astaria_weather_seed: 'floor-rollback-test' };
  const messages = [{ role: 'user', message: '开始旅程。' }, { role: 'assistant', message: '第1楼' }];
  let revision = 0;
  const h = {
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
  return { vars, messages, runtime, entries, addNaturalUnlocks, assertLight, get revision() { return revision; } };
}

test('runtime codex rollback across weather, phenology, plant and material on message deletion and offline reload', async () => {
  for (const eventMode of [true, false]) {
    const f = rollbackRuntimeFixture(eventMode);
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
