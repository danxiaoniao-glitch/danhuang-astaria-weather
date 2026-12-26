'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMaterialDomain, parseW3ResourceEntries, computeRegionalPlantRumorPool } = require('../src/floraMaterialPool');
const { createBookDomain, bookPoolEvaluateShopTurn, bookPoolSelectShopCatalog } = require('../src/bookPool');
const { impactSiteKey } = require('../src/impactBridge');
const { rand01, pickPoolRow } = require('../src/poolKernel');

const defaults = Object.freeze({ floraEchoFreqMult: 1, plantMax: 1, plantRumorMax: 2, bookFreqMult: 1, bookMax: 5, bookWildMax: 2 });
const location = { regionId: 'augustium', subRegionId: 'augustium_capital', raw: '试验地点', isOutdoor: true, biomes: ['forest'] };
const envView = { seed: 'test', location, ecology: { gateMode: 'wild' }, time: { month: 5, periodId: 'noon', totalSlots: 20 } };
const material = createMaterialDomain();
const resources = parseW3ResourceEntries([
  ...['稀有权重: 0.1', '稀有权重: 0.3', '稀有权重: 0.5', '时令: 8月', '刷新模式: 仅图鉴'].map((rule, i) => ({
    uid: i, comment: `[DLC][植物][样草${i}]`,
    content: `样草${i}:\n  植物分类: 野草\n  核心定义: 绿叶。\n  出现大区: 全大陆\n  ${rule}`
  })),
  { uid: 10, comment: '[DLC][材料][样矿]', content: '材料分类: 矿物\n核心定义: 碎片。\n出现大区: 全大陆\n稀有权重: 100' }
]);
const [first, second, linked, summer] = resources.plants;
const impact = { domain: 'creature', subkind: 'plant', entryId: linked.id, guaranteed: true, multiplier: 1,
  sourceName: '试验天气', sourceId: 'weather:test', siteKey: impactSiteKey(location), appliesAtSlot: 20 };
function plants(frequency, msgId = 5, overrides = {}) {
  return material.evaluate({ catalog: resources, envView, signalCtx: { activeImpacts: [impact] }, turnCtx: { frequency, msgId }, ...overrides });
}
function rumor(frequency, options = {}, totalDays = 4) {
  return computeRegionalPlantRumorPool(resources.plants, { ...envView, time: { ...envView.time, totalDays } }, { frequency, ...options });
}
const book = createBookDomain();
const books = book.worldbook.parseEntries(Array.from({ length: 12 }, (_, i) => ({
  uid: i + 1, comment: `[DLC][书籍][林地志${i}]`,
  content: `编号: B${i}\n书籍分类: 自然百工-生态图鉴\n信息分级: 公开\n刷新模式: 按需唤醒\n出现大区: 全大陆\n出现地貌: 城镇、森林\n核心定义: 一册地方志。`
})));
const shop = (frequency, gateMode = 'city', msgId = 5) => bookPoolEvaluateShopTurn({
  catalog: books, site: { ...location, gateMode }, seed: 'test', msgId, frequency
});
const evaluateBook = (frequency, ctx = {}, history = []) => book.evaluate({
  catalog: books, poolPolicy: {}, envView: { ...envView, ecology: { gateMode: 'city' } },
  turnCtx: { frequency, msgId: 5, ...ctx }, history
});

test('explicit 1x defaults keep serialized domain outputs, rotation and original shelf draws', () => {
  for (const run of [plants, rumor, f => rumor(f, { commission: true }), evaluateBook, f => shop(f, 'wild')]) {
    assert.equal(JSON.stringify(run(defaults)), JSON.stringify(run(undefined)));
  }
  assert.deepEqual(shop(defaults).shopPickedIds, ['B11', 'B1', 'B3', 'B5', 'B6']);
  assert.deepEqual(shop(defaults, 'wild').shopPickedIds, ['B0']);
});

test('plant probability and draw use the same scaled wild gate, weights and original seed', () => {
  for (const [mult, chance] of [[0, 0], [.5, .17], [1, .34], [2, .68], [9, .68]]) {
    for (let id = 1; id <= 24; id++) {
      const result = plants({ floraEchoFreqMult: mult }, id);
      const pool = result.plants.filter(r => r.randomPoolEligible);
      assert.deepEqual(pool.map(r => r.entry), [second, first]);
      assert.equal(result.plantPoolSummary.wildAppearChance, chance);
      assert.equal(result.plantPoolSummary.totalWeight, .4);
      for (const row of pool) {
        assert.equal(row.wildAppearChance, chance);
        assert.equal(row.probability, chance * (row.weight / .4));
      }
      const key = `test|${impact.siteKey}|20|${id}|plant-far`;
      assert.equal(result.plantFar, rand01(key) < chance ? pickPoolRow(pool, rand01(`${key}|pick`), .4).entry : null);
    }
  }
});

test('plant cap/zero multiplier affect neither guaranteed resources, near observations nor gathering; materials never roll', () => {
  const mineral = resources.materials[0];
  const activeImpacts = [impact, { ...impact, domain: 'material', subkind: undefined, entryId: mineral.id }];
  for (const frequency of [{ plantMax: 0 }, { floraEchoFreqMult: 0 }]) {
    const result = plants(frequency, 5, { signalCtx: { activeImpacts }, journalEvents: [{ op: 'near', floor: 4, entryId: first.id }] });
    assert.equal(result.plantFar, null);
    assert.deepEqual(result.plantNear, [first]);
    assert.ok(result.plants.every(r => r.probability === 0));
    assert.deepEqual(result.pickedIds.sort(), [linked.id, mineral.id].sort());
    assert.equal(result.materials[0].probability, undefined);
    assert.ok(material.wakeCatalogRows({ catalog: resources }).some(row => row.entry === first));
  }
  const boosted = { floraEchoFreqMult: 2 };
  const result = plants(boosted);
  assert.deepEqual(result.materials, []);
  assert.equal(result.rows.find(r => r.entry === summer).probability, 0);
  assert.equal(result.rows.find(r => r.entry === linked).probabilityReason, 'impact_guaranteed');
  for (const env of [{ ...envView, ecology: { gateMode: 'city' } }, { ...envView, location: { ...location, isOutdoor: false } }]) {
    assert.equal(plants(boosted, 5, { envView: env }).plantPoolSummary.wildAppearChance, 0);
  }
  const gather = plants(boosted, 5, { turnCtx: { frequency: boosted, userText: '采集植物' } });
  assert.equal(gather.plantFar, null);
  assert.equal(gather.resourceIntent, true);
  assert.ok(gather.candidates.some(row => row.entry === first));
});

test('boosted plant far does not newly occupy named or queued plants', () => {
  const frequency = { floraEchoFreqMult: 2 };
  const result = plants(frequency, 5, { turnCtx: { frequency, userText: `问问${first.name}` },
    signalCtx: { nextTurnCues: [{ domain: 'creature', subkind: 'plant', entryId: second.id }] } });
  assert.deepEqual(result.plants.filter(r => r.randomPoolEligible).map(r => r.entry), [linked]);
  assert.equal(result.plants.find(r => r.entry === linked).probability, .68);
});

test('rumors keep two-day windows, exclusions and independent cap, including commissions', () => {
  const broad = { broad: true };
  assert.equal(rumor({ plantMax: 0 }).length, 1);
  assert.equal(rumor({ floraEchoFreqMult: 2 }).length, 2);
  assert.equal(rumor({ plantRumorMax: 1 }, broad).length, 1);
  assert.deepEqual(rumor({ plantRumorMax: 0 }, { commission: true }), []);
  assert.deepEqual(rumor({ floraEchoFreqMult: 0 }, broad), []);
  assert.deepEqual(rumor({ floraEchoFreqMult: 2 }, { excluded: new Set(resources.plants.map(e => e.id)) }), []);
  const counts = new Set();
  for (let day = 0; day < 40; day += 2) {
    const half = { floraEchoFreqMult: .5 };
    const rows = rumor(half, broad, day);
    assert.deepEqual(rows, rumor(half, broad, day + 1));
    if (rows.length) assert.deepEqual(rows, rumor(defaults, broad, day));
    counts.add(rows.length);
  }
  assert.deepEqual(counts, new Set([0, 2]));
});

test('book city/sanctuary and wild have independent hard caps and deterministic whole-shelf thinning', () => {
  for (const mode of ['city', 'sanctuary', 'wild']) {
    const wild = mode === 'wild';
    const max = wild ? 'bookWildMax' : 'bookMax';
    const other = wild ? 'bookMax' : 'bookWildMax';
    const cap = wild ? 4 : 8;
    assert.equal(shop({ [max]: 0 }, mode).shopPrompt, '');
    assert.equal(shop({ [max]: 1 }, mode).shopPickedIds.length, 1);
    assert.deepEqual(shop({ [other]: 0 }, mode), shop(defaults, mode));
    const counts = new Set();
    for (let id = 1; id <= 32; id++) {
      const base = shop(defaults, mode, id);
      const half = shop({ bookFreqMult: .5 }, mode, id);
      assert.deepEqual(half, shop({ bookFreqMult: .5 }, mode, id));
      if (half.shopPrompt) assert.deepEqual(half, base);
      counts.add(Boolean(half.shopPrompt));
      const full = shop({ bookFreqMult: 2, [max]: cap }, mode, id).shopPickedIds;
      assert.equal(full.length, Math.min(cap, base.shopPickedIds.length * 2));
      assert.deepEqual(full.slice(0, base.shopPickedIds.length), base.shopPickedIds);
      assert.equal(new Set(full).size, full.length);
    }
    assert.deepEqual(counts, new Set([true, false]));
  }
});

test('explicit selector overrides survive without a frequency cap; the stricter cap wins when present', () => {
  const options = { catalog: books, site: { ...location, gateMode: 'city' }, minCount: 7, maxCount: 7 };
  assert.equal(bookPoolSelectShopCatalog(options).length, 7);
  assert.equal(bookPoolSelectShopCatalog({ ...options, frequency: { bookMax: 3 } }).length, 3);
  assert.equal(bookPoolSelectShopCatalog({ ...options, frequency: { bookFreqMult: 2, bookMax: 8 } }).length, 7);
  assert.equal(shop({ bookFreqMult: 2, bookMax: 99 }).shopPickedIds.length, 8);
  assert.equal(shop({ bookFreqMult: 2, bookMax: -1 }).shopPrompt, '');
  assert.deepEqual(shop({ bookFreqMult: NaN, bookMax: Infinity }), shop(defaults));
});

test('boost never restores blocked books and the elite exception remains limited to one', () => {
  const entries = books.books.map((entry, i) => ({ ...entry, infoTier: i < 4 ? '典藏' : '公开' }));
  entries[4].infoTier = '失传';
  entries[5].refreshMode = '仅图鉴';
  entries[6].biomes = ['森林'];
  const picked = bookPoolSelectShopCatalog({ catalog: { enabled: entries }, site: { ...location, gateMode: 'city', raw: '皇家学院' },
    frequency: { bookFreqMult: 2, bookMax: 8 }, mutedIds: ['B7'], excludeIds: ['B8'] });
  assert.equal(picked.filter(row => row.isEliteRare).length, 1);
  assert.deepEqual(picked.filter(row => !row.isEliteRare).map(row => row.entry.id).sort(), ['B10', 'B11', 'B9']);
});

test('zero random shelves preserve intent, direct wakes, handed and frozen floors but not a fallback redraw', () => {
  const off = { bookFreqMult: 0 };
  const current = evaluateBook(off, { isCompletedAssistant: true });
  assert.equal(current.shopPrompt, '');
  assert.deepEqual(current.nextShopRecord.shelfIds, []);
  assert.deepEqual(current.floorRecord.shelfIds, []);
  const entry = books.books[0];
  const named = evaluateBook({ bookFreqMult: 2, bookMax: 8 }, { userText: '翻阅林地志1' });
  assert.ok(named.shopPickedIds.includes('B1'));
  assert.ok(!named.shopOccupiedIds.includes('B1'));
  assert.ok(book.wakeCatalogRows({ catalog: books, output: current }).some(row => row.entry === entry));
  assert.ok(book.vglDomain.rankWake(entry, true, { site: { ...location, gateMode: 'city' } }));
  const intent = { bookShopIntent: { active: true, entryId: entry.id, mode: 'buy', requestedAtFloor: 4 }, isUserTurn: true };
  const bought = evaluateBook({ ...off, bookMax: 0 }, intent);
  assert.match(bought.shopPrompt, /<book_shop_prompt>/);
  assert.deepEqual(bought, evaluateBook(defaults, intent));
  const sent = evaluateBook(defaults, { isUserTurn: true, msgId: 4 });
  const handed = evaluateBook(off, { isCompletedAssistant: true }, [{ msgId: 4, domains: { book: sent.floorRecord } }]);
  assert.deepEqual(handed.floorRecord.shelfIds, sent.nextShopRecord.shelfIds);
  const frozen = evaluateBook(off, { isCompletedAssistant: true }, [{ msgId: 5, generated: true, domains: { book: handed.floorRecord } }]);
  assert.deepEqual(frozen.floorRecord.shelfIds, handed.floorRecord.shelfIds);
});
