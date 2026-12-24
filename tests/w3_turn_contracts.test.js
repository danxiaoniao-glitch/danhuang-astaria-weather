'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createInjectionRegistry, BRIDGE_BOOK_NAME } = require('../src/injectionRegistry');
const { createChatVarVault, createUiLayoutVault, createSharedPrefsStore } = require('../src/storageAdapter');
const { createDomainRegistry, domainFrozenDto } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { evaluateEntryRadar, isWeatherGlobalFixedActive } = require('../src/engine');
const { parseLoreEntries } = require('../src/loreScanner');
const { createAstariaApi } = require('../src/turnCoordinator');
const { w3ReadEntity } = require('../src/loreScanner');
const {
  buildVirtualGreenLightIndex,
  buildWorldMaterialsPrompt,
  projectW3Narrative,
  queueNextTurnCue, prepareNextTurnCues, ackNextTurnCues, w3EntryRef,
} = require('../src/virtualGreenLight');
const { syncOccultWorldbooks } = require('../src/bridge');

const BOOK_DIR = process.env.AW_W3_BOOK_DIR || 'F:/hermescache/hermes-workspace/data/received_files';
const BOOK_NAMES = [
  '[DLC][拓展][世界天象拓展] (16).json',
  '[DLC][现象][世界现象拓展] (2).json',
  '[DLC][拓展][世界生物拓展].json',
  '[DLC][拓展][世界植物拓展].json',
  '[DLC][拓展][世界材料拓展].json',
];
const rawBooks = BOOK_NAMES.map(name => ({
  name,
  rows: Object.values(JSON.parse(readFileSync(join(BOOK_DIR, name), 'utf8')).entries)
    .map(row => ({ ...row, _world: name })),
}));
const entities = rawBooks.flatMap(book => book.rows.map(row => w3ReadEntity(row)).filter(Boolean));
const material = entities.find(entry => entry.domain === 'material' && entry.name === '沙之魔晶');
const monster = entities.find(entry => entry.domain === 'creature' && entry.subkind === 'monster');
assert.ok(material, 'real material entry must be available');
assert.ok(monster, 'real monster entry must be available');

function mapStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
}

function statefulHost({ books = [], withReplace = true } = {}) {
  const variables = {};
  const calls = { replace: 0, merge: 0, create: 0, rebind: 0 };
  const host = {
    getVariables() { return variables; },
    insertOrAssignVariables(patch) {
      calls.merge++;
      Object.assign(variables, patch);
      return true;
    },
    getWorldbook() { return books; },
    createOrReplaceWorldbook(_name, entries) {
      calls.create++;
      books.splice(0, books.length, ...entries.map(entry => ({ ...entry })));
      return true;
    },
    getGlobalWorldbookNames() { return []; },
    rebindGlobalWorldbooks() { calls.rebind++; return true; },
    __calls: calls,
    __variables: variables,
  };
  if (withReplace) {
    host.replaceVariables = patch => {
      calls.replace++;
      for (const key of Object.keys(variables)) delete variables[key];
      Object.assign(variables, patch);
      return true;
    };
  }
  return host;
}

function estimate(text) { return String(text || '').length; }

function narrativePrompt({ occultEnabled, cues = [], userText = '' } = {}) {
  const index = buildVirtualGreenLightIndex([
    { domain: 'material', entry: material },
    { domain: 'creature', subkind: 'monster', entry: monster },
  ]);
  return buildWorldMaterialsPrompt({
    index,
    cues,
    occultEnabled,
    userText,
    estimateTokens: estimate,
    resolveNarrativeAccess: entry => entry.subkind === 'monster'
      ? { unlocked: false, litKeys: [] }
      : { unlocked: true, litKeys: [] },
  });
}

test('real five-book bridge slots handle missing/failing hosts without mutating source books', async () => {
  const beforeBooks = rawBooks.map(book => JSON.stringify(book.rows));
  const emptyRegistry = createInjectionRegistry();
  assert.deepEqual(await emptyRegistry.ensureBridgeWorldbookSlots({}), {
    ok: false, bookName: BRIDGE_BOOK_NAME, reason: 'no_api',
  });

  const bridgeHost = statefulHost();
  const autoProbe = await emptyRegistry.ensureBridgeWorldbookSlots(bridgeHost);
  assert.deepEqual(autoProbe, {
    ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending',
  });
  assert.equal(bridgeHost.__calls.create, 0, 'automatic ensureBridgeWorldbookSlots must not create worldbooks on unbound host');
  assert.equal(bridgeHost.__calls.rebind, 0, 'automatic ensureBridgeWorldbookSlots must not rebind global worldbooks on unbound host');

  const first = await emptyRegistry.bindStandaloneBridgeBook(bridgeHost);
  assert.equal(first.ok, true);
  assert.equal(bridgeHost.__calls.create, 1);
  assert.equal(bridgeHost.__calls.rebind, 1);
  assert.equal(bridgeHost.__variables.nonexistent, undefined);
  assert.deepEqual(rawBooks.map(book => JSON.stringify(book.rows)), beforeBooks,
    'bridge synchronization must not write the five source worldbooks');

  // Explicit manual bind is idempotent when bridge slots are already up to date.
  await emptyRegistry.bindStandaloneBridgeBook(bridgeHost);
  const bridgeBytes = JSON.stringify(bridgeHost.getWorldbook());
  const second = await emptyRegistry.bindStandaloneBridgeBook(bridgeHost);
  assert.equal(second.ok, true);
  assert.equal(second.bookName, BRIDGE_BOOK_NAME);
  assert.equal(bridgeHost.__calls.create, 1, 'idempotent bridge sync must not rewrite unchanged slots');
  assert.equal(JSON.stringify(bridgeHost.getWorldbook()), bridgeBytes);

  const failing = statefulHost();
  failing.createOrReplaceWorldbook = () => { throw new Error('write denied'); };
  const failure = await createInjectionRegistry().bindStandaloneBridgeBook(failing);
  assert.equal(failure.ok, false);
  assert.match(failure.reason, /write denied/);
});

test('material bridge slot projects real resource text, and pure chassis suppresses non-weather slots', () => {
  const registry = createInjectionRegistry();
  const output = { promptText: '真实材料摘要', prompt: 'weather', customSummary: '' };
  const normal = registry.renderAll({ msgId: 17, pureChassisMode: false }, {}, {
    weather: { prompt: '天气槽' }, creature: { prompt: '生物槽' }, material: output,
  }, estimate);
  assert.equal(normal.patch.astaria_inject_material.text, '真实材料摘要');
  assert.equal(normal.patch.astaria_weather_inject.text, '天气槽');
  assert.equal(normal.patch.astaria_creature_inject.text, '生物槽');
  assert.equal(normal.breakdown.totalTokens, '天气槽'.length + '生物槽'.length + '真实材料摘要'.length);

  const chassis = registry.renderAll({ msgId: 18, pureChassisMode: true }, {}, {
    weather: { prompt: '天气槽' }, creature: { prompt: '生物槽' }, material: output,
  }, estimate);
  assert.equal(chassis.patch.astaria_weather_inject.text, '天气槽');
  assert.equal(chassis.patch.astaria_creature_inject.text, '');
  assert.equal(chassis.patch.astaria_inject_material.text, '');
});

test('occult ON/OFF projection and hidden-rule sanitization use real book entries', () => {
  const on = narrativePrompt({
    occultEnabled: true,
    cues: [{ domain: 'material', entryId: material.id }],
    userText: '准备调配魔药',
  });
  assert.ok(on.text.includes('<world_materials>'));
  assert.ok(on.text.includes('超凡材料体系准则'));
  assert.equal(on.deliveredCueKeys.length, 1);
  assert.ok(!/参数区|五槽|硬门控|稀有权重|来源生物|掉落材料|作者注/.test(on.text));
  assert.ok(!on.text.includes('<%'));

  const off = narrativePrompt({
    occultEnabled: false,
    cues: [{ domain: 'material', entryId: material.id }],
    userText: '准备调配魔药',
  });
  assert.ok(off.text.includes('<world_materials>'));
  assert.ok(!off.text.includes('超凡材料体系准则'));
  // The real «沙之魔晶» authors this as an ordinary use, not its separate occult classification.
  assert.ok(on.text.includes('调配抗暑火抗药剂'));
  assert.ok(off.text.includes('调配抗暑火抗药剂'));
  assert.equal(off.deliveredCueKeys.length, 1);

  const undiscovered = projectW3Narrative(monster, {
    domain: 'creature', subkind: 'monster', unlocked: false, litKeys: [], occultEnabled: true,
  });
  assert.equal(undiscovered.appearance, '');
  assert.equal(undiscovered.usage, '');
  assert.equal(undiscovered.source, '');
});

test('material persistence stages, deduplicates, replays, and rolls back by floor', () => {
  const domains = createDomainRegistry();
  for (const id of ['weather', 'creature', 'phenology']) {
    domains.registerDomain({ id, evaluate: () => ({}) });
  }
  domains.registerDomain(createMaterialDomain());
  const storage = createUiLayoutVault(mapStorage());
  const pools = createPoolCodexService(domains, storage);
  const vars = {};
  const first = pools.stageEvents('material', vars, [{ domain: 'material', entryId: material.id }], 12);
  assert.deepEqual(first.state.seen, [material.id]);
  assert.equal(first.patch.astaria_domain_material_journal.length, 1);
  const duplicate = pools.stageEvents('material', first.patch, [{ domain: 'material', entryId: material.id }], 12);
  assert.equal(duplicate.patch.astaria_domain_material_journal.length, 1);
  const later = pools.stageEvents('material', duplicate.patch, [{ domain: 'material', entryId: 'material:later' }], 18);
  assert.deepEqual(pools.replay('material', later.patch.astaria_domain_material_journal).seen, [material.id, 'material:later']);
  assert.deepEqual(pools.readJournal('material', later.patch, 12).map(row => row.entryId), [material.id]);
  assert.ok(pools.journalKeys().includes('astaria_domain_material_journal'));
});

test('chat variable vault uses transactional merge/replace semantics and shared preferences persist', () => {
  const host = statefulHost();
  const vault = createChatVarVault(host);
  vault.run(() => {
    vault.host.insertOrAssignVariables({ astaria_domain_material_journal: [{ floor: 4, entryId: material.id }] }, { type: 'chat' });
  });
  assert.deepEqual(host.__variables.astaria_domain_material_journal, [{ floor: 4, entryId: material.id }]);
  vault.run(() => {
    vault.rollbackAfterFloor(0, ['astaria_domain_material_journal']);
  });
  assert.deepEqual(host.__variables.astaria_domain_material_journal, []);

  const prefs = createSharedPrefsStore(createUiLayoutVault(mapStorage()), {});
  assert.equal(prefs.getTriggerFrequencyConfig().weatherFreqMult, 1);
  assert.equal(prefs.setTriggerFrequencyConfig({ preset: 'rich' }).weatherFreqMult, 1.35);
  assert.throws(() => prefs.setTriggerFrequencyConfig({ weatherFreqMult: NaN }), /Invalid frequency/);
});

test('astaria API publishes frozen snapshots and empty namespaces are harmless', () => {
  const received = [];
  const { api, publish } = createAstariaApi({
    version: 'test', buildToken: null,
    namespaces: {
      store: { getSnapshot: () => ({ revision: 1, nested: { ok: true } }) },
      injection: { getNextTurnCues: () => [] },
      domains: { list: () => [] },
    },
  });
  const unsubscribe = api.store.subscribe(['cues', 'catalog'], topics => received.push(topics));
  assert.deepEqual(api.injection.getNextTurnCues(), []);
  assert.ok(Object.isFrozen(api.store.getSnapshot()));
  assert.ok(Object.isFrozen(api.store.getSnapshot().nested));
  publish(['cues', 'prefs']);
  assert.deepEqual(received, [['cues']]);
  unsubscribe();
  publish(['cues']);
  assert.deepEqual(received, [['cues']]);
  assert.deepEqual(api.domains.list(), []);
});

test('empty host and empty prompt paths have zero side effects/tokens', () => {
  const storage = mapStorage();
  const before = [...storage.values ? storage.values() : []];
  const registry = createInjectionRegistry();
  const result = registry.renderAll({ msgId: 0, pureChassisMode: true }, {}, {}, estimate);
  assert.equal(result.breakdown.totalTokens, 0);
  const prompt = narrativePrompt({ occultEnabled: false });
  assert.equal(prompt.text, '');
  assert.equal(prompt.tokens, 0);
  assert.deepEqual(before, []);
});

test('weather entries without id/codexId still receive a stable cue reference', () => {
  const weatherEntry = { domain: 'weather', name: '海天回流', disabled: false };
  const ref = w3EntryRef(weatherEntry);
  assert.deepEqual(ref, { domain: 'weather', entryId: '海天回流' });
  const vars = {};
  const catalog = { weather: { all: [weatherEntry] } };
  const queued = queueNextTurnCue(vars, { domain: 'weather', entry: weatherEntry }, catalog);
  assert.equal(queued.ok, true);
  Object.assign(vars, queued.patch);
  const prepared = prepareNextTurnCues(vars, catalog, { generation: 'weather-g1' });
  assert.equal(prepared[0].entryId, '海天回流');
  const consumed = ackNextTurnCues(vars, [prepared[0].deliveryId], 8);
  assert.equal(consumed.astaria_next_turn_cues_v1[0].status, 'consumed');
});

test('global fixed mana tide radar is visible on November 15 full moon', () => {
  const catalog = parseLoreEntries([{ uid: 1, comment: '[DLC][天气][魔力涨潮]', enabled: true,
    content: '魔力天象-魔力涨潮:\n  景象: 青月满月带来全境魔力潮汐。' }]);
  const entry = catalog.byName['魔力涨潮'];
  const snapshot = {
    time: { month: 11, day: 15, periodId: 'noon' },
    celestial: { blueMoon: { manaTide: true }, arcticWhiteNight: false },
    currentRegion: { id: 'augustium', base: { label: '晴朗' }, axes: { effectiveTemp: 50, effectiveMoist: 50, effectiveMagic: 50 }, candidates: [] },
    globalPhenomena: [{ name: '魔力涨潮', entry }],
    location: { regionId: 'augustium', explicitSubRegionId: 'augustium_capital' },
  };
  assert.equal(isWeatherGlobalFixedActive(entry, snapshot), true);
  assert.equal(isWeatherGlobalFixedActive(entry, { celestial: snapshot.celestial }), true);
  const radar = evaluateEntryRadar(entry, snapshot);
  assert.equal(radar.probPct, 100);
  assert.equal(radar.inCandidatePool, true);
  assert.equal(radar.gates.find(gate => gate.label === '时令').ok, true);
  assert.equal(radar.gates.find(gate => gate.label === '时段').ok, true);
  assert.doesNotMatch(radar.tips.join('\n'), /需等待至 4\/5\/6 月|需等待至 4\/5\/6/);
});

test('next-turn cue queue prepares and consumes only the delivered receipt', () => {
  const vars = {};
  const catalog = { material: { all: [material] } };
  const queued = queueNextTurnCue(vars, { domain: 'material', entryId: material.id }, catalog);
  assert.equal(queued.ok, true);
  assert.equal(queued.changed, true);
  Object.assign(vars, queued.patch);
  const prepared = prepareNextTurnCues(vars, catalog, { generation: 'g1' });
  assert.equal(prepared.length, 1);
  assert.equal(prepared[0].deliveryId, `g1:${queued.key}`);
  const patch = ackNextTurnCues(vars, [prepared[0].deliveryId], 42);
  assert.equal(patch.astaria_next_turn_cues_v1[0].status, 'consumed');
  assert.equal(patch.astaria_next_turn_cues_v1[0].consumedAtMsgId, 42);
});

test('occult host management patches only mounted occult entries and restores original flags', async () => {
  const unrelated = { uid: 1, comment: '[DLC][材料][普通材料]', enabled: false, disable: true, extra: 'keep' };
  const occult = { uid: 2, comment: '[DLC][神秘学][七曜星辰与群星司职总则]', enabled: true, disable: false, extra: 'keep' };
  const books = [unrelated, occult];
  const host = {
    getWorldbookNames: () => ['book'],
    getWorldbook: () => books.map(row => ({ ...row })),
    createOrReplaceWorldbook: (_name, rows) => { books.splice(0, books.length, ...rows.map(row => ({ ...row }))); },
  };
  const off = await syncOccultWorldbooks(host, false);
  assert.equal(off.hostStatus, 'ok');
  assert.equal(books[0].enabled, false);
  assert.equal(books[0].extra, 'keep');
  assert.equal(books[1].enabled, false);
  assert.equal(books[1].disable, true);
  const on = await syncOccultWorldbooks(host, true);
  assert.equal(on.hostStatus, 'ok');
  assert.equal(books[1].enabled, true);
  assert.equal(books[1].disable, false);
  assert.equal(books[1].extra, 'keep');
});

test('occult host management recognizes workshop tags without toggling unrelated titles or body references', async () => {
  const title = '[DLC][神秘学][七曜星辰与群星司职总则] v2.1.4';
  const managed = [
    { uid: 1, comment: `[WS]${title}`, disable: true },
    { uid: 2, comment: title, disable: true },
    { uid: 3, name: `[WS] [拓展] ${title}`, enabled: false },
  ];
  const untouched = [
    { uid: 4, comment: '[WS][DLC][材料][神秘学矿石]', enabled: true, content: title },
    { uid: 5, comment: '[WS][DLC][天气][示例] 引用 ' + title, disable: true },
    { uid: 6, comment: '[WS][神秘学][未托管]', enabled: false },
  ];
  let books = [...managed, ...untouched];
  let writes = 0;
  const host = {
    getWorldbookNames: () => ['workshop-occult'],
    getWorldbook: () => books,
    createOrReplaceWorldbook: (_name, rows) => { writes++; books = rows; },
  };
  for (const enabled of [true, false]) {
    const result = await syncOccultWorldbooks(host, enabled);
    assert.equal(result.hostStatus, 'ok');
    assert.equal(result.entries, managed.length);
    assert.deepEqual(books, [...managed.map(row => ({ ...row, enabled, disable: !enabled })), ...untouched]);
    assert.deepEqual((await syncOccultWorldbooks(host, enabled)).changedBooks, []);
  }
  assert.equal(writes, 2);
});

test('occult host management genuinely enables default-disabled [DLC][神秘学] entries and supports TavernHelper readback', async () => {
  const rawDisabled = { uid: 38, comment: '[DLC][神秘学][七曜星辰与群星司职总则] v2.1.4', disable: true, constant: true, extra: 'keep38' };
  const bothDisabled = { uid: 39, comment: '[DLC][神秘学][扩展总则]', enabled: false, disable: true, extra: 'keep39' };
  const books = [rawDisabled, bothDisabled];
  let writes = 0;
  const host = {
    getWorldbookNames: () => ['book-default-disabled'],
    getWorldbook: () => books.map(row => ({ ...row })),
    createOrReplaceWorldbook: (_name, rows) => {
      writes++;
      books.splice(0, books.length, ...rows.map(row => ({ ...row })));
    },
  };
  const coldOff = await syncOccultWorldbooks(host, false);
  assert.equal(coldOff.hostStatus, 'ok');
  assert.equal(writes, 0);
  assert.equal(coldOff.report[0].status, 'unchanged');

  const on = await syncOccultWorldbooks(host, true);
  assert.equal(on.hostStatus, 'ok');
  assert.equal(writes, 1);
  assert.equal(books[0].enabled, true);
  assert.equal(books[0].disable, false);
  assert.equal(books[0].extra, 'keep38');
  assert.equal(books[1].enabled, true);
  assert.equal(books[1].disable, false);
  assert.equal(books[1].extra, 'keep39');

  const off = await syncOccultWorldbooks(host, false);
  assert.equal(off.hostStatus, 'ok');
  assert.equal(writes, 2);
  assert.equal(books[0].enabled, false);
  assert.equal(books[0].disable, true);
  assert.equal(books[1].enabled, false);
  assert.equal(books[1].disable, true);

  // TavernHelper normalized host returning only `enabled` (omitting `disable` on readback)
  const thBooks = [{ uid: 38, name: '[DLC][神秘学][七曜星辰与群星司职总则] v2.1.4', enabled: false }];
  const thHost = {
    getWorldbookNames: () => ['book-th-normalized'],
    getWorldbook: () => thBooks.map(row => ({ ...row })),
    createOrReplaceWorldbook: (_name, rows) => {
      thBooks.splice(0, thBooks.length, ...rows.map(({ disable: _drop, ...rest }) => ({ ...rest })));
    },
  };
  const thOn = await syncOccultWorldbooks(thHost, true);
  assert.equal(thOn.hostStatus, 'ok');
  assert.equal(thBooks[0].enabled, true);
  const thOff = await syncOccultWorldbooks(thHost, false);
  assert.equal(thOff.hostStatus, 'ok');
  assert.equal(thBooks[0].enabled, false);
});

test('material domain reads real recentUserTexts and records resource events', () => {
  const domain = createMaterialDomain();
  const result = domain.evaluate({
    envView: { seed: 's', location: { regionId: 'sahra_oasis', subRegionId: 'sahra_oasis' }, time: { month: 6, periodId: 'noon', totalSlots: 20 }, ecology: {}, axes: {} },
    catalog: { all: [material], materials: [material], plants: [] }, poolPolicy: {}, signalCtx: {},
    turnCtx: { msgId: 20, recentUserTexts: ['我想寻找材料'] },
  });
  assert.equal(result.resourceIntent, true);
  assert.ok(Array.isArray(domain.collectTurnEvents({ turnCtx: { msgId: 20, slot: 20, siteKey: 'sahra_oasis' }, evalResult: { pickedIds: [material.id] } })));
});

assert.ok(Object.isFrozen(domainFrozenDto({ nested: { value: 1 } })));
