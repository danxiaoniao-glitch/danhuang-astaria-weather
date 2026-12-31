'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { worldbook } = require('./pack5in1_turn_fixture');
const { expandWorldbookPackRows } = require('../src/loreScanner');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { parseCreatureEntries } = require('../src/creatures');
const { loadCreatureJournal, replayCreatureJournal } = require('../src/creatureJournal');
const { createBookDomain } = require('../src/bookPool');
const { parseWorldTime } = require('../src/calendar');
const { resolveLocation } = require('../src/regions');
const { createRegionalResourceDigest } = require('../src/regionalResourceDigest');

const rows = expandWorldbookPackRows(worldbook);
const real = { material: parseW3ResourceEntries(rows), creature: { all: parseCreatureEntries(rows) },
  book: createBookDomain().worldbook.parseEntries(rows) };
const find = (entries, name) => entries.find(e => e.name === name);
const sheep = find(real.creature.all, '哆咩');
const water = find(real.material.materials, '矿泉水');
const flower = find(real.material.plants, '风信铃');
const keys = ['materials', 'plants', 'creatures', 'books'];
function fixture() {
  const STATE = { lastSnapshotFloor: 1, lastSnapshot: { location: resolveLocation('艾瑟嘉德-南城'), time: parseWorldTime('488年3月15日 12:00') } };
  const catalogs = { ...real }, policies = { material: {}, creature: {}, book: {} };
  const ctx = { STATE, policies, catalogs, floor: 5, vars: {}, occult: true };
  ctx.get = createRegionalResourceDigest({ STATE, prefsStore: { get: () => ctx.pure },
    domains: { getCatalog: id => catalogs[id], getEvaluatedState: () => ctx.impacts },
    pools: { getPoolPolicy: id => policies[id], readJournal: (_, vars, floor) => loadCreatureJournal(vars, floor, catalogs.creature.all),
      replay: (_, events) => replayCreatureJournal(events, catalogs.creature.all) } },
  { varsNow: () => ctx.vars, journalFloor: () => ctx.floor, occultEnabled: () => ctx.occult });
  return ctx;
}

test('regional digest: real four pools, recursively frozen, bounded, local and cross-city stateless', () => {
  const { get, STATE } = fixture();
  const before = structuredClone(STATE);
  const dto = get();
  assert.equal(dto.ready, true);
  assert.equal(dto.schemaVersion, 1);
  assert.deepEqual(keys.map(key => dto[key].length), [5, 4, 3, 2]);
  assert.equal(dto.context.settlementName, '艾瑟嘉德');
  assert.equal(dto.context.gateMode, 'city');
  const frozen = value => { if (value && typeof value === 'object') { assert.ok(Object.isFrozen(value)); Object.values(value).forEach(frozen); } };
  frozen(dto);
  assert.throws(() => dto.creatures[0].publicDrops.push('伪造'), TypeError);
  assert.equal(get({ locationRaw: '雾晶港-北城' }).context.settlementName, '雾晶港');
  assert.equal(get({ locationRaw: '瓦伦蒂亚公国-诺瓦·瓦伦蒂亚城-中城区-灰羽炼金工坊' }).context.settlementName, '诺瓦·瓦伦蒂亚城');
  const other = get({ locationRaw: '风语大草原', month: 12 });
  assert.notEqual(other.context.regionId, dto.context.regionId);
  assert.equal(other.context.gateMode, 'wild');
  assert.equal(other.context.month, 12);
  assert.deepEqual(get(), dto);
  assert.deepEqual(STATE, before);
  const limited = get({ limits: Object.fromEntries(keys.map(k => [k, 10000])), maxPlayerTier: 1 });
  assert.ok(limited.creatures.every(item => item.tier <= 1));
  assert.ok(keys.every((k, i) => limited[k].length <= [8, 6, 3, 4][i]));
  const empty = get({ limits: Object.fromEntries(keys.map(k => [k, 0])) });
  assert.ok(empty.ready && keys.every(k => !empty[k].length));
});

test('regional digest: subregion keywords for districts, facilities and plateaus cannot replace their city', () => {
  const { get } = fixture();
  for (const [city, leaves] of [['雾晶港', ['学院区', '照雾台地', '汐潮学园区', '雾晶学院']], ['艾瑟嘉德', ['南城', '辉光台地', '皇宫内院']]]) {
    for (const leaf of leaves) {
      const dto = get({ locationRaw: `${city}-${leaf}` });
      assert.equal(dto.ready, true, leaf);
      assert.equal(dto.context.settlementName, city, leaf);
    }
  }
});

test('regional digest: exact drop names only via floor-scoped lights or public independent W3 association', () => {
  const { get, catalogs, vars, policies } = fixture();
  catalogs.creature = { all: [sheep] };
  const linked = (name, extra = {}) => ({ ...water, name, sourceCreature: sheep.stableId, ...extra });
  catalogs.material = { materials: [linked('隐藏毛', { hidden: true }), linked('私有毛', { public: false }),
    linked('静音毛', { id: 'muted' }), linked('暗毛', { occultExclusive: true }), linked('仅图鉴毛', { admission: { channel: 'codex_only' } }),
    linked('伪毛', { w3: false }), linked('不精确', { sourceCreature: `${sheep.name}族` })] };
  policies.material.mutedIds = ['muted'];
  const drops = () => get().creatures[0].publicDrops;
  assert.deepEqual(drops(), []);
  vars.astaria_creature_journal = [{ op: 'near', floor: 2, id: sheep.codexId }, { op: 'books_info', key: 'drop_1', floor: 6, id: sheep.codexId }];
  assert.deepEqual(drops(), []);
  vars.astaria_creature_journal[1].floor = 5;
  assert.deepEqual(drops(), ['温润羊乳']);
  catalogs.material.materials.push(linked('公开毛'));
  assert.deepEqual(drops(), ['温润羊乳', '公开毛']);
  vars.astaria_creature_journal = [];
  assert.deepEqual(drops(), ['公开毛']);
  policies.material.materialEnabled = false;
  assert.deepEqual(drops(), []);
});

test('regional digest: forbidden channels, season, muted aliases, exclusive rows, domain disable and travel impact isolation', () => {
  const f = fixture();
  const { get, catalogs, policies } = f;
  const exclusive = { ...water, name: '专属', occultExclusive: true };
  const conditional = { ...water, name: '限定', fields: { ...water.fields, 获取与保存方式: '仅在异象发生期间取得' } };
  catalogs.material = { materials: [exclusive, conditional, { ...water, infoTier: '失传' }, { ...water, grade: '唯一' },
    { ...water, admission: { channel: 'codex_only' } }, { ...water, rule: { ...water.rule, skyGroups: [[{ value: '无此天象' }]] } }],
    plants: [flower, { ...flower, admission: { channel: 'ambient_base' }, name: '纯底色' }, { ...flower, admission: { channel: 'codex_only' }, name: '图鉴' }] };
  assert.deepEqual(get().plants.map(e => e.name), ['风信铃']);
  assert.deepEqual(get({ month: 12 }).plants, []);
  assert.deepEqual(get().materials.map(e => e.name), ['专属']);
  assert.ok(get().materials[0].occultTag);
  assert.deepEqual(get({ occultMode: false }).materials, []);
  f.occult = false;
  assert.deepEqual(get({ occultMode: true }).materials, []);
  assert.ok(!JSON.stringify(get({ occultMode: true })).includes('occultTag'));
  f.impacts = { guaranteedRefs: [{ entryId: water.stableId }] };
  assert.deepEqual(get().materials.map(e => e.name), ['限定']);
  assert.deepEqual(get({ locationRaw: '金谷城' }).materials, []);
  policies.material.mutedIds = [flower.stableId, '山泉水'];
  assert.deepEqual(get().plants, []);
  assert.deepEqual(get().materials, []);
  for (const policy of Object.values(policies)) policy.enabled = false;
  assert.ok(keys.every(k => !get()[k].length));
});

test('regional digest: both rain collection phrasings require a current receipt', () => {
  const f = fixture();
  for (const word of ['皆', '都']) {
    f.catalogs.material = { materials: [{ ...water, fields: { ...water.fields,
      获取与保存方式: `在当地降下微光冷雨时${word}可收集` } }] };
    f.impacts = null;
    assert.deepEqual(f.get().materials, [], word);
    f.impacts = { guaranteedRefs: [{ entryId: water.stableId }] };
    assert.deepEqual(f.get().materials.map(e => e.name), [water.name], word);
  }
});

test('regional digest: real atmospheric-only harvest windows need a current receipt, ordinary weather boosts do not', () => {
  const f = fixture();
  const restricted = ['温银天泪', '灰蓝苦泪', '祝圣金尘', '滚烫流砂', '倒转日月耀石', '白金色雾球', '青蓝色雾球', '金橙色雾球'];
  for (const name of [...restricted, '沙之魔晶', '冰元素结晶', '熔岩火岩']) {
    const original = find(real.material.materials, name);
    assert.ok(original, name);
    // Hold geography/grade constant to isolate the actual acquisition and definition texts.
    f.catalogs.material = { materials: [{ ...water, name, fields: { ...water.fields,
      获取与保存方式: original.fields.获取与保存方式, 核心定义: original.fields.核心定义 } }] };
    f.impacts = null;
    assert.deepEqual(f.get().materials.map(e => e.name), restricted.includes(name) ? [] : [name], name);
    f.impacts = { guaranteedRefs: [{ entryId: water.stableId }] };
    assert.deepEqual(f.get().materials.map(e => e.name), [name]);
    if (restricted.includes(name)) assert.deepEqual(f.get({month:5}).materials, []);
  }
});

test('regional digest: local shop surface only, no hidden summary, chapters, rewards or incompatible stock', () => {
  const { get, catalogs, policies } = fixture();
  const book = find(real.book.enabled, get().books[0].name);
  const base = { ...book, hiddenSummary: '暗层', chapters: ['正文'], readingGain: '奖励', publicSummary: '公开'.repeat(20) };
  catalogs.book = { enabled: [base, { ...base, name: '禁', infoTier: '失传' }, { ...base, name: '藏', refreshMode: '仅图鉴' },
    { ...base, name: '野', biomes: ['沙漠'] }, { ...base, name: '噤' }] };
  policies.book.mutedIds = ['噤'];
  const books = get({ limits: { books: 4 } }).books;
  assert.deepEqual(books.map(e => e.name), [book.name]);
  assert.equal(books[0].publicHint.length, 24);
  assert.doesNotMatch(JSON.stringify(books), /hiddenSummary|chapters|readingGain|secret|暗层|正文|奖励/);
});

test('regional digest: seeded rotation suppresses recent names without emptying a scarce pool', () => {
  const { get, catalogs } = fixture();
  catalogs.creature = catalogs.book = null;
  catalogs.material = { materials: real.material.materials };
  const draw = (seed, excludeNames) => get({ seed, excludeNames, limits: { materials: 1 } }).materials[0].name;
  const sampled = Array.from({ length: 96 }, (_, i) => draw(i));
  assert.ok(new Set(sampled).size > 4);
  assert.ok(sampled.filter((name, i) => name === draw(i, [name])).length < 20);
  catalogs.material = { materials: [water] };
  assert.equal(draw(1, [water.name]), water.name);
});

test('regional digest: standby, pure chassis, disconnected host fail closed', () => {
  const f = fixture();
  f.pure = true;
  const empty = f.get();
  assert.equal(empty.ready, false);
  assert.equal(empty.schemaVersion, 1);
  f.pure = false;
  f.STATE.lastSnapshot.timeProvisional = true;
  assert.deepEqual(f.get(), empty);
  Object.defineProperty(f.STATE, 'lastSnapshot', { get() { throw Error('host detached'); } });
  assert.deepEqual(f.get(), empty);
});
