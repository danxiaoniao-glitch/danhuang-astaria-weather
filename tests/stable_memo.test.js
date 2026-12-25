'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createChatVarVault } = require('../src/storageAdapter');
const { memoStorageBracketedLoreEntries, memoStorageLoadCodex, recordCodexFromSnapshot,
  loadMemoBook, saveMemoNote, upsertMemoSticker, claimInboxPaper, tearMemoPage,
  applyMemoCodexSync, importMemoDiaryText, exportMemoDiaryText } = require('../src/memoStorage');
const { memoWeatherKey, memoWeatherName } = require('../src/memoIdentity');
const { createCodexPresentationService } = require('../src/codexPresentationService');
const { parseLoreEntries } = require('../src/loreScanner');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');

const sky = { name: '新天光', code: '002', stableId: 'weather:002', aliases: ['旧天光'],
  legacyW3Id: 'weather:["新书","[DLC][天象][新天光]"]' };
const event = { name: '新海潮', code: '002', stableId: 'phenology:002', id: 'phenology:002', aliases: ['旧海潮'],
  legacyW3Id: 'phenology:["新书","[DLC][现象][新海潮]"]' };
const legacy = { name: '旧卡片', code: '', stableId: 'weather:name:旧卡片' };
function options(weather = sky, phenomenon = event) {
  const all = [weather, legacy];
  return { loreCatalog: { all, enabled: all, byName: Object.fromEntries(all.map(row => [row.name, row])) },
    phenologyEntries: [phenomenon], pureChassisMode: false, autoMintMemo: true, blacklistNames: [], mutedNames: [] };
}
function fixture(initial = {}) {
  const vars = structuredClone(initial);
  let writes = 0;
  const merge = (target, patch) => {
    for (const [key, value] of Object.entries(patch)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) merge(target[key] ||= {}, value);
      else target[key] = structuredClone(value);
    }
  };
  const vault = createChatVarVault({ getVariables: () => vars, insertOrAssignVariables(patch) { writes++; merge(vars, patch); } });
  const h = vault.host;
  const record = (msgId, extra = {}, snapshot = {}) => vault.run(() => recordCodexFromSnapshot(h, snapshot, { ...options(), msgId, ...extra }));
  const rollback = floor => vault.run(() => vault.rollbackAfterFloor(floor));
  return { h, vault, vars, record, rollback, get writes() { return writes; } };
}

test('numbered weather and phenology use separate stable keys; all page references reproject after a rename', () => {
  const f = fixture();
  const result = f.record(2, { aiTexts: ['『旧天光』『旧海潮』『新海潮』『旧卡片』'] });
  assert.deepEqual(result.newlyUnlocked, [sky.name, event.name, legacy.name]);
  const { astaria_weather_codex: codex } = f.vars;
  assert.deepEqual(Object.keys(codex.unlocked), [sky.stableId, event.stableId, legacy.name]);
  assert.deepEqual(codex.unlocked[event.stableId].storyFloors, [2]);
  saveMemoNote(f.h, sky.name, '我的手记');
  upsertMemoSticker(f.h, { kind: 'text', emoji: '旅途', target: sky.name });
  f.record(3, {}, { currentRegion: { special: sky }, phenology: { picked: event } });
  const raw = f.vars.astaria_weather_memo;
  assert.deepEqual(raw.order, [sky.stableId, event.stableId, legacy.name]);
  assert.equal(raw.entries[sky.stableId].note, '我的手记');
  assert.equal(raw.stickers[0].target, sky.stableId);
  assert.ok(raw.seenInboxKeys.includes('3|phenology:002'));
  const next = options({ ...sky, name: '终天光', aliases: [] }, { ...event, name: '终海潮', aliases: [] });
  assert.deepEqual(f.record(3, { ...next, aiTexts: ['『终天光』『终海潮』'] }).inboxAdded, []);
  const memo = loadMemoBook(f.h);
  assert.deepEqual(memo.order, ['终天光', '终海潮', legacy.name]);
  assert.equal(memo.stickers[0].target, '终天光');
  assert.equal(memo.entries.终天光.note, '我的手记');
  assert.equal(memo.inbox.length, 2);
  assert.equal(claimInboxPaper(f.h, memo.inbox.find(row => row.name === '终海潮').id).pageName, '终海潮 · 拾页2');
  assert.ok(f.vars.astaria_weather_memo.entries['phenology:002 · 拾页2']);
  assert.equal(memoWeatherKey(f.h, '终天光'), sky.stableId);
  assert.equal(memoWeatherName(f.h, sky.stableId), '终天光');
  assert.equal(memoWeatherKey(f.h, event.name), event.name);
});

test('real weather and phenomenon snapshots retain separate 002 identities without requiring IDs in story text', () => {
  const rows = Object.values(require('../worldbooks/世界的世界书.json').entries);
  const loreCatalog = parseLoreEntries(rows);
  const phenologyEntries = parsePhenomenaEntries(rows);
  const weather = loreCatalog.all.find(row => row.code === '002');
  const phenomenon = phenologyEntries.find(row => row.code === '002');
  const f = fixture();
  const snapshot = { currentRegion: { special: { name: weather.name } }, phenology: { picked: phenomenon } };
  f.record(7, { loreCatalog, phenologyEntries, deliveredEntries: [phenomenon] }, snapshot);
  assert.deepEqual(Object.keys(f.vars.astaria_weather_codex.unlocked), ['weather:002', 'phenology:002']);
  assert.deepEqual(f.vars.astaria_weather_memo.order, ['weather:002', 'phenology:002']);
  assert.deepEqual(loadMemoBook(f.h).order, [weather.name, phenomenon.name]);
  assert.equal(memoWeatherKey(f.h, weather.entryId), 'weather:002');
  assert.equal(memoWeatherName(f.h, weather.entryId), weather.name);
});

test('legacy names, aliases and packed source keys fold before cutoff; reading is pure, next write tombstones old keys', () => {
  const old = 'phenology:["旧书","[DLC][现象][旧海潮]"]';
  const f = fixture({ astaria_weather_codex: { unlocked: {
    旧天光: { storyFloors: [1, 2], storyHistory: [{ floor: 1, region: '故乡' }], sources: { story: true, manual: true } },
    [sky.stableId]: { storyFloors: [2, 4], storyHistory: [{ floor: 4, region: '异乡' }] },
    [old]: { storyFloors: [3] }
  } }, astaria_weather_memo: { entries: { 旧天光: { name: '旧天光', note: '手写' }, [old]: { name: '旧海潮', originFloor: 3 } },
    order: ['旧天光', old], seenInboxKeys: ['1|旧天光', `3|${old}`] } });
  const view = memoStorageLoadCodex(f.h, { ...options(), maxFloor: 2 });
  assert.equal(view.unlocked.新天光.region, '故乡');
  assert.deepEqual(view.unlocked.新天光.storyFloors, [1, 2]);
  assert.deepEqual(view.unlocked.新天光.storyHistory.map(row => row.floor), [1]);
  assert.equal(view.unlocked.新海潮, undefined);
  assert.deepEqual(loadMemoBook(f.h).order, [sky.name, event.name]);
  assert.equal(f.writes, 0);
  f.record(5, { aiTexts: ['『旧海潮』『旧天光』'] });
  const { astaria_weather_codex: { unlocked }, astaria_weather_memo: memo } = f.vars;
  for (const oldKey of ['旧天光', old]) {
    assert.equal(unlocked[oldKey], null);
    assert.equal(memo.entries[oldKey], null);
  }
  assert.deepEqual(unlocked[sky.stableId].storyFloors, [1, 2, 4, 5]);
  assert.equal(unlocked[sky.stableId].sources.manual, true);
  assert.equal(memo.entries[sky.stableId].note, '手写');
  f.rollback(2);
  assert.equal(unlocked[event.stableId].revoked, true);
  assert.equal(memo.entries[event.stableId], null);
  assert.deepEqual(memo.seenInboxKeys, ['1|weather:002']);
  assert.equal(memoStorageLoadCodex(f.h).unlocked.新海潮, undefined);
  assert.deepEqual(f.record(3, {}, { phenology: { picked: event } }).newlyGrantedPages, [event.name]);
  assert.equal(f.vars.astaria_weather_codex.unlocked[event.stableId].revoked, false);
  assert.equal(f.vars.astaria_weather_memo.entries[event.stableId].originFloor, 3);
});

test('tears, sync and import never restore obsolete aliases or lose player notes on rollback', () => {
  const f = fixture();
  f.record(4, { aiTexts: ['『旧天光』'] });
  saveMemoNote(f.h, sky.name, '记得那天');
  f.rollback(1);
  const exported = exportMemoDiaryText(loadMemoBook(f.h), '测试');
  assert.match(exported, /━━ 新天光/);
  const other = fixture();
  const next = options({ ...sky, name: '终天光', aliases: [] });
  importMemoDiaryText(other.h, exported, memoStorageLoadCodex(other.h, next), { syncCodex: true });
  const { astaria_weather_codex: { unlocked }, astaria_weather_memo: memo } = other.vars;
  assert.equal(unlocked[sky.stableId].sources.memo, true);
  assert.equal(memo.entries[sky.stableId].note, '记得那天');
  assert.equal(applyMemoCodexSync(other.h, false).codex.unlocked.终天光, null);
  assert.equal(unlocked[sky.stableId], null);
  applyMemoCodexSync(other.h, true);
  tearMemoPage(other.h, '终天光', '5');
  assert.equal(other.vars.astaria_weather_memo.torn[sky.stableId], true);
  assert.equal(other.vars.astaria_weather_memo.entries[sky.stableId], null);
  assert.equal(other.vars.astaria_weather_codex.unlocked[sky.stableId], null);
  assert.deepEqual(loadMemoBook(other.h).order, []);
});

test('manual mode deduplicates old slips and rejects stale alias rows after canonical rollback tombstones', () => {
  const f = fixture({ astaria_weather_codex: { unlocked: {
    旧天光: { storyFloors: [1] }, [sky.stableId]: { revoked: true, storyFloors: [] }
  } }, astaria_weather_memo: { entries: { 新天光: { note: '过期纸页' }, [sky.stableId]: null }, manualMode: true } });
  assert.deepEqual(memoStorageLoadCodex(f.h, options()).unlocked, {});
  assert.deepEqual(loadMemoBook(f.h).order, []);
  const manual = { autoMintMemo: false, aiTexts: ['『旧天光』'] };
  assert.deepEqual(f.record(4, manual).newlyGrantedPages, []);
  f.record(4, manual);
  const memo = loadMemoBook(f.h);
  assert.equal(memo.inbox.length, 1);
  assert.equal(memo.inbox[0].name, sky.name);
  assert.deepEqual(memo.order, []);
  assert.equal(f.vars.astaria_weather_memo.inbox[0].dedupKey, '4|weather:002');
  f.rollback(3);
  assert.deepEqual(loadMemoBook(f.h).inbox, []);
  f.record(4, manual);
  assert.equal(loadMemoBook(f.h).inbox.length, 1);
});

const ambient = { subkind: 'plant', id: 'plant:001', name: '普通野草', aliases: ['路边草'], admission: { channel: 'ambient_base' } };
const dual = { subkind: 'plant', id: 'plant:002', name: '双轨野草', aliases: ['旧野草'], admission: { channel: 'plant_pool' },
  ambientRole: 'dual', distantHook: '在“phenology:002”: 水边有几株轻颤；叶影摇动' };
test('bracket matching accepts exact names and aliases, never ambient-only plants or ID syntax', () => {
  const hits = memoStorageBracketedLoreEntries('『普通野草』【路边草】『旧野草』『002』『plant:002』『weather:002』', [ambient, dual, sky], '【】');
  assert.deepEqual(hits, [dual]);
});

test('manual ledgers migrate without alias resurrection; public plant projection and remote event hooks follow the catalog', () => {
  const f = fixture({ astaria_codex_manual_v1: { weather: { 旧天光: { manual: true } }, phenology: { 旧海潮: { manual: true } } } });
  const catalogs = { weather: options().loreCatalog, phenology: { all: [event] },
    material: { all: [ambient, dual], plants: [ambient, dual], enabled: [ambient, dual], byId: { [ambient.id]: ambient, [dual.id]: dual } } };
  const domains = { getCatalog: id => catalogs[id], getEvaluatedState: () => ({}),
    list: () => [{ codexViews: [{ id: 'plant', domain: 'material', kind: 'plant', subkind: 'plant' }] }] };
  const pools = { readJournal: () => [], replay: () => ({}) };
  const history = [];
  const getApi = () => service.namespaces;
  const service = createCodexPresentationService({ domains, pools, h: f.h, chatVars: f.vault, STATE: { creature: {} }, readers: { getLatestMessageId: () => 3 } }, {
    varsNow: () => f.vault.getSnapshot(), journalFloor: () => 3, getChatRevision: () => 0, effectiveMaxFloor: () => 3,
    invalidateReads() {}, getApi, resync() {}, occultEnabled: () => false,
    runtimeReads: () => ({ codex: memoStorageLoadCodex(f.h), vars: f.vault.getSnapshot(), history })
  });
  const { codex } = service.namespaces;
  for (const [domain, entry] of [['weather', sky], ['phenology', event]]) {
    const ref = { domain, entryId: entry.stableId };
    assert.ok(codex.getDomainCodex(domain).manualUnlocked[entry.name]);
    codex.manualRecord(ref);
    const rows = f.vars.astaria_codex_manual_v1[domain];
    assert.equal(rows[entry.aliases[0]], null);
    assert.equal(rows[entry.stableId].manual, true);
    assert.equal(codex.getEntryPresentation(ref).isRevealed, true);
    codex.revokeManualRecord({ domain, entryId: entry.aliases[0] });
    assert.equal(rows[entry.stableId].manual, false);
    assert.equal(codex.getEntryPresentation(ref).isRevealed, false);
  }
  assert.equal(f.vars.astaria_weather_codex.unlocked[sky.stableId], null);
  history.push({ msgId: 4, phenomenaPicked: [event.legacyW3Id] });
  assert.equal(codex.getDomainCodex('phenology').unlocked[event.name], undefined);
  history.push({ msgId: 3, phenomenaPicked: [event.legacyW3Id] });
  assert.ok(codex.getDomainCodex('phenology').unlocked[event.name]);
  assert.equal(codex.getEntryPresentation({ domain: 'phenology', entryId: event.stableId }).sources.story, true);
  assert.deepEqual(service.publicCatalog('material').plants.map(row => row.name), [dual.name]);
  assert.deepEqual(codex.getDisclosureIndex().rows.map(row => row.name), [dual.name]);
  assert.equal(codex.getEntryPresentation({ domain: 'plant', entryId: ambient.id }), null);
  for (const name of [event.name, ...event.aliases, event.code, event.stableId]) {
    assert.equal(codex.getRemoteAppearance(dual.name, { localEventNames: [name] }).text, '水边有几株轻颤');
  }
  assert.equal(codex.getRemoteAppearance(dual.name, { localEventNames: [] }).text, '叶影摇动');
});
