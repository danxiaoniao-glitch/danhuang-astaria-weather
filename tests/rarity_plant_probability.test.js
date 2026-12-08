const test = require('node:test');
const assert = require('node:assert/strict');
const { inferRarityLabelFromWeight, RARITY_WEIGHT_RANGES } = require('../src/catalog/creatureEcologyCatalog');
const { parseCreatureEntries, readEnvironment, evaluateGates } = require('../src/creatures');
const { computeCreaturePool, evaluateCompanionRail } = require('../src/creaturePool');
const { parseW3ResourceEntries, buildRegionalResources, createMaterialDomain } = require('../src/floraMaterialPool');
const { compileXsmNaturalYaml } = require('../src/xsmYamlCompiler');
const { impactSiteKey } = require('../src/impactBridge');
const { rand01, pickPoolRow } = require('../src/poolKernel');
const { createTurnRuntime } = require('../src/turnCoordinator');

const cases = [[1,'常见'], [.5,'偶见'], [.22,'罕见'], [.08,'奇珍'], [.07,'奇珍'], [.03,'传说'], [.01,'传说']];
const monster = (content, uid = 1) => ({ uid, comment: `[魔物]测试兽${uid}`, content: `真名: 测试兽${uid}\n生物分类: 自然魔物\n生命层级: 第一层级\n外观特征: 身覆浅毛。\n${content}` });
const plant = (uid, content = '') => ({ uid, comment: `[DLC][植物][试株${uid}]`, content: `试株${uid}:\n  植物分类: 野草\n  核心定义: 匍匐绿叶。\n  出现大区: 全大陆\n${content}` });
const material = { uid: 90, comment: '[DLC][材料][试矿]', content: '材料分类: 矿物\n核心定义: 暗色碎片。\n出现大区: 全大陆\n稀有权重: 999' };
const envView = { seed: 'probability-test', location: { regionId: 'augustium', subRegionId: 'augustium_capital', raw:'试验地点', isOutdoor: true },
  ecology: { gateMode: 'wild' }, time: { month: 5, periodId: 'noon', totalSlots: 20 } };
const site = { environment: envView };
const approx = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} ≠ ${expected}`);

test('shared rarity intervals use strict lower and inclusive upper boundaries in both catalogs', () => {
  assert.ok(Object.isFrozen(RARITY_WEIGHT_RANGES[0]));
  for (const bad of [null, undefined, 0, -1, NaN, Infinity, '0.08']) assert.equal(inferRarityLabelFromWeight(bad), null);
  for (const [i, [weight, label]] of cases.entries()) {
    assert.equal(inferRarityLabelFromWeight(weight), label);
    const creature = parseCreatureEntries([monster(`稀有权重: ${weight}`, i)])[0];
    const entry = parseW3ResourceEntries([plant(i, `  稀有权重: ${weight}`)]).plants[0];
    for (const row of [creature, entry]) {
      assert.equal(row.rarityLabel, label);
      assert.equal(row.rarityLabelSource, 'weight');
      assert.equal(row.explicitRarityWeight, weight);
    }
  }
  for (const [w, label] of [[.500000001,'常见'], [.220000001,'偶见'], [.080000001,'罕见'], [.030000001,'奇珍']]) {
    assert.equal(inferRarityLabelFromWeight(w), label);
  }
});

test('authored alias wins display while natural/legacy numeric weights retain their exact draw weight', () => {
  const natural = '生态频率: 少见\n抽选调度:\n  基础权重: 0.01';
  assert.equal(compileXsmNaturalYaml(natural, 'creature').patch.baseWeight, .01);
  const authored = parseCreatureEntries([monster(`出现大区: 全大陆\n${natural}`)])[0];
  const legacy = parseCreatureEntries([monster('<%# astaria-creature-rules:v1\n{"baseWeight":0.07}\n%>')])[0];
  assert.deepEqual([authored.rarityLabel, authored.rarityLabelSource, authored.rarityBase], ['偶见','authored',.01]);
  assert.deepEqual([legacy.rarityLabel, legacy.rarityLabelSource, legacy.rarityBase], ['奇珍','weight',.07]);
  const [explicit, grade, plantLegacy, disabled, naturalPlant] = parseW3ResourceEntries([
    plant(1, '  生态频率: 珍稀\n  权重: 0.01'), plant(2, '  品质与层级: 神话'),
    plant(3, '<%# astaria-plant-rules:v1\n{"baseWeight":0.03}\n%>'), plant(4, '  基础权重: 0'),
    plant(5, '  抽选调度:\n    基础权重: 0.01')
  ]).plants;
  assert.deepEqual([explicit.rarityLabel, explicit.rarityLabelSource, explicit.baseWeight], ['奇珍','authored',.01]);
  assert.deepEqual([grade.rarityLabel, grade.rarityLabelSource, grade.baseWeight], ['奇珍','inferred',.07]);
  assert.equal(grade.explicitRarityWeight, undefined);
  assert.deepEqual([plantLegacy.rarityLabel, plantLegacy.rarityLabelSource], ['传说','weight']);
  assert.equal(disabled.baseWeight, 0);
  assert.deepEqual([naturalPlant.rarityLabel, naturalPlant.rarityLabelSource, naturalPlant.baseWeight], ['传说','weight',.01]);
  const companions = [{ ...authored, admission: { channel: 'companion' } },
    { ...authored, codexId: 'companion:other', explicitRarityWeight: .08, admission: { channel:'companion' } }];
  const rail = evaluateCompanionRail({ entries: companions, snapshot: { environment: { ...envView,
    location: { ...envView.location, landmarkName:'试验城镇', biomes:['town'] }, ecology: { gateMode:'city' } } }, roll: () => 0 });
  assert.equal(rail.rows.length, 2);
  const [a,b] = companions.map(entry => rail.rows.find(row => row.entry === entry).weight);
  assert.ok(a > 0);
  approx(b/a, 8);
});

test('single denominator follows actual wild draw and excludes material, guarantees and withheld plants', () => {
  const catalog = parseW3ResourceEntries([plant(1,'  稀有权重: 0.08'), plant(2,'  基础权重: 0.22'),
    plant(3), plant(4), plant(5), plant(6), plant(7,'  刷新模式: 按需唤醒'), plant(8,'  刷新模式: 仅图鉴'),
    plant(9,'  时令: 8月'), material]);
  const [first, second, linked, seen, near, occult, demand, codex, wrongMonth] = catalog.plants;
  occult.occultExclusive = true;
  const impact = { domain:'creature', subkind:'plant', entryId:linked.id, guaranteed:true, multiplier:1,
    sourceName:'天气伴生', sourceId:'weather:fixture', siteKey:impactSiteKey(envView.location), appliesAtSlot:20 };
  const run = (context = {}) => createMaterialDomain().evaluate({ envView, catalog, turnCtx:{msgId:10, ...context},
    journalState:{seen:[seen.id]}, journalEvents:[{op:'near',entryId:near.id,floor:9}], signalCtx:{activeImpacts:[impact]} });
  const result = run();
  const rowFor = entry => result.rows.find(row => row.entryId === entry.id);
  assert.equal(first.admission.channel, 'plant_pool');
  assert.equal(demand.admission.channel, 'impact_only');
  assert.equal(codex.admission.channel, 'codex_only');
  assert.equal(rowFor(catalog.materials[0]).probability, undefined);
  assert.equal(catalog.materials[0].admission.channel, 'impact_only');
  assert.deepEqual(result.materials, []);
  assert.equal(result.plantPoolSummary.randomPoolCount, 2);
  assert.equal(result.plantPoolSummary.guaranteedCount, 1);
  approx(result.plantPoolSummary.totalWeight, .3);
  approx(rowFor(first).poolShare, .08/.3);
  approx(rowFor(second).probability, .34*.22/.3);
  approx(result.plants.reduce((sum, row) => sum + row.poolShare, 0), 1);
  approx(result.plants.reduce((sum, row) => sum + row.probability, 0), .34);
  for (const entry of [linked,seen,near,occult,demand,codex,wrongMonth]) assert.equal(rowFor(entry).probability, 0, entry.name);
  assert.equal(rowFor(linked).guaranteedEffective, true);
  assert.equal(rowFor(linked).probabilityReason, 'impact_guaranteed');
  const rollKey = `${envView.seed}|${impactSiteKey(envView.location)}|20|10|plant-far`;
  const randoms = result.plants.filter(row => row.randomPoolEligible);
  const expected = rand01(rollKey) < .34 ? pickPoolRow(randoms, rand01(`${rollKey}|pick`), result.plantPoolSummary.totalWeight)?.entry : null;
  assert.equal(result.plantFar, expected);
  const gathering = run({userText:'采集植物'});
  assert.equal(gathering.plantPoolSummary.wildAppearChance, 0);
  assert.equal(gathering.plantFar, null);
  assert.ok(gathering.plants.every(row => row.probability === 0));
  const city = buildRegionalResources({ catalogs: catalog, totalSlots:20, site: { environment: { ...envView, ecology: { gateMode:'city' } } } });
  assert.equal(city.plantPoolSummary.wildAppearChance, 0);
  const closed = buildRegionalResources({ catalogs: catalog, site, policy: {enabled:false} });
  assert.deepEqual(closed.plantPoolSummary, {randomPoolCount:0, totalWeight:0, wildAppearChance:0, eligibleCount:0, guaranteedCount:0});
});

function presentationApi(catalogs, creature, materialView, lastSnapshot) {
  return createTurnRuntime({ h: {}, STATE: { creature, lastSnapshot }, chatVars: { getSnapshot: () => ({}) },
    domains: { getCatalog: id => catalogs[id], getEvaluatedState: id => id === 'material' ? materialView : null },
    pools: { readJournal: () => [], replay: () => ({ seen: [] }) }, prefsStore: { get: () => false },
    readers: { getLatestMessageId: () => 0 }, environmentExtensions: {}, phenologyExtensions: {}, injection: {},
    isActive: () => true, deferRuntimeAttachment: true }).astariaApi;
}

test('monster presentation uses only its admitted rail for probability and active status', () => {
  const petFields = '刷新模式: 伴生\n出现城市/区域: 红叶镇';
  const [pet, zero, absent, wild, codexOnly] = parseCreatureEntries([
    monster(petFields, 1), monster(`${petFields}\n稀有权重: 0`, 2), monster(petFields, 3),
    monster('出现子区: 炽岭', 4), monster('刷新模式: 仅图鉴\n出现大区: 全大陆', 5)
  ]);
  const city = raw => ({ ...envView, location: { ...envView.location, raw, subRegionId: 'augustium_forge' }, ecology: { gateMode: 'city' } });
  const encountered = { rows: [pet, zero, absent, wild, codexOnly].map(entry => ({ entry, probability: .17, weight: 1, eligibleHere: true })) };
  const evaluate = raw => evaluateCompanionRail({ entries: [pet, zero], snapshot: city(raw), roll: () => 1 });
  encountered.companion = evaluate('红叶镇');
  const api = presentationApi({ creature: { all: [pet, zero, absent, wild, codexOnly] } }, encountered);
  const get = entry => api.codex.getEntryPresentation({ domain: 'creature', entryId: entry.codexId });
  const expected = encountered.companion.rows.find(row => row.ref === pet.codexId);
  assert.ok(expected.probability > 0);
  const view = get(pet);
  assert.equal(view.poolSource, 'companion');
  assert.equal(view.probFrac, expected.probability);
  assert.equal(view.companionProbability, view.probFrac);
  assert.equal(view.companionWeight, expected.weight);
  assert.equal(view.companionEligible, true);
  assert.equal(view.companionReason, null);
  assert.equal(view.activeHere, true);
  assert.equal(view.displayName, '???');
  assert.deepEqual(view.authoredGeo, { regions: [], subRegions: [], places: ['红叶镇'], macroScopes: [] });
  assert.ok(Object.isFrozen(view.authoredGeo) && Object.isFrozen(view.authoredGeo.places));
  for (const [entry, reason] of [[zero, 'zero_weight'], [absent, 'not_evaluated']]) {
    const blocked = get(entry);
    assert.equal(blocked.companionReason, reason);
    assert.equal(blocked.probFrac, 0);
    assert.equal(blocked.companionWeight, 0);
    assert.equal(blocked.companionEligible, false);
    assert.equal(blocked.activeHere, false);
  }
  encountered.companion = evaluate('其他城镇');
  assert.equal(get(pet).companionReason, 'geography');
  assert.equal(get(pet).probFrac, 0);
  encountered.companion = evaluateCompanionRail({ entries: [pet, zero, absent], snapshot: city('红叶镇'),
    occupied: new Set([absent]), roll: () => 0 });
  assert.ok(!encountered.companion.pickedRefs.includes(absent.codexId));
  assert.equal(get(absent).companionReason, 'occupied');
  assert.equal(get(absent).activeHere, false);
  assert.equal(get(wild).poolSource, 'wild');
  assert.equal(get(wild).probFrac, .17);
  assert.deepEqual(get(wild).authoredGeo.subRegions, ['炽岭']);
  assert.equal(get(codexOnly).poolSource, 'codex_only');
  assert.equal(get(codexOnly).probFrac, null);
  assert.deepEqual(get(codexOnly).authoredGeo, { regions: [], subRegions: [], places: [], macroScopes: ['全大陆'] });
});

const radarGateIds = ['geography', 'site', 'size', 'period'];
function radarSnapshot(raw, period, gateMode) {
  return { environment: { schemaVersion: 1, ...envView,
    location: { ...envView.location, raw, subRegionId: 'augustium_forge', isOutdoor: true },
    time: { ...envView.time, periodId: period, seasonIndex: 1 },
    ecology: { gateMode, habitatSafety: 67, habitatIntensity: 19, maxSize: 'medium', effectivePeriod: period, hasWater: false },
    axes: { safety: 93, intensity: 6, mana: 46, temperature: 50, moisture: 52 }, weather: { kind: 'clear' } } };
}

function radarPresentation(entry, snapshot, state = {}) {
  return presentationApi({ creature: { all: [entry] } }, state, null, snapshot)
    .codex.getEntryPresentation({ domain: 'creature', entryId: entry.codexId });
}

test('companion radar presents the real rail checks and odds, including only named outskirts', () => {
  // Synthetic nocturnal companion; not the historical 枕边小貘 dossier.
  const [pet, roam, excluded] = parseCreatureEntries([
    monster('刷新模式: 伴生\n出现城市/区域: 红叶镇\n作息偏好: 夜行\n性质与神秘学定性: 未揭露密文', 1),
    monster('刷新模式: 伴生\n出现大区: 全大陆\n作息偏好: 夜行', 2),
    monster('刷新模式: 伴生\n出现城市/区域: 红叶镇\n排除地点: 红叶镇郊区\n作息偏好: 夜行', 3)
  ]);
  for (const [raw, gateMode, probability] of [['红叶镇', 'city', .24], ['红叶镇郊区', 'wild', .05], ['帝国西部行省-红叶镇郊外', 'wild', .05]]) {
    for (const period of ['night', 'noon']) {
      const snap = radarSnapshot(raw, period, gateMode);
      const companion = evaluateCompanionRail({ entries: [pet], snapshot: snap, roll: () => 0 });
      const [row] = companion.rows;
      const view = radarPresentation(pet, snap, { companion });
      assert.equal(row.probability, period === 'night' ? probability : 0, `${raw}: ${period}`);
      assert.equal(view.probFrac, row.probability);
      assert.deepEqual(view.radarView.gates.map(gate => gate.id), radarGateIds);
      assert.deepEqual(view.radarView.gates.map(gate => gate.ok), [true, true, true, period === 'night']);
      assert.match(view.radarView.formula, period === 'night' ? new RegExp(`^P = ${probability * 100}%`) : /P = 0%.*当前为白昼/);
      assert.equal(view.radarView.regionName, '红叶镇');
      assert.match(view.radarView.tips.join(' '), /红叶镇.*夜间/);
      assert.deepEqual(Object.values(view.radarView.axes).map(axis => axis.current), [67, 46, 19]);
      for (const [key, axis] of Object.entries(view.radarView.axes)) {
        assert.deepEqual([axis.min, axis.max], pet.ecologicalProfile.preferences[key]);
      }
      assert.ok(Object.isFrozen(view.radarView) && Object.isFrozen(view.radarView.axes.mana)
        && Object.isFrozen(view.radarView.gates) && Object.isFrozen(view.radarView.gates[0]) && Object.isFrozen(view.radarView.tips));
      assert.equal(view.displayName, '???');
      assert.equal(view.occultProperty, null);
      assert.doesNotMatch(JSON.stringify(view.radarView), /未揭露密文|测试兽1|身覆浅毛/);
    }
  }
  for (const [entry, raw] of [[pet, '其他镇郊区'], [pet, '红叶镇旁的其他镇郊区'], [roam, '红叶镇郊区'], [excluded, '红叶镇郊区']]) {
    const snap = radarSnapshot(raw, 'night', 'wild');
    const { rows: [row] } = evaluateCompanionRail({ entries: [entry], snapshot: snap, roll: () => 0 });
    assert.equal(row.reason, 'site', `${entry.codexId}: ${raw}`);
    assert.equal(row.probability, 0);
  }
  const snap = radarSnapshot('红叶镇', 'night', 'city');
  const occupied = evaluateCompanionRail({ entries: [pet], snapshot: snap, occupied: new Set([pet]), roll: () => 0 });
  const radar = radarPresentation(pet, snap, { companion: occupied }).radarView;
  assert.ok(radar.gates.every(gate => gate.ok));
  assert.match(radar.formula, /0%.*占用/);
});

test('all monster rails retain a radar without rows, with unknown readings and no invented odds', () => {
  const entries = parseCreatureEntries([
    monster('刷新模式: 伴生\n出现城市/区域: 红叶镇\n作息偏好: 昼行', 1),
    monster('出现大区: 全大陆\n作息偏好: 昼行', 2),
    monster('刷新模式: 仅图鉴\n出现大区: 全大陆\n作息偏好: 昼行', 3)
  ]);
  const snap = radarSnapshot('红叶镇', 'night', 'city');
  for (const entry of entries) {
    for (const missing of [undefined, {}, { ...snap, awaitingWorldTime: true }]) {
      const { radarView } = radarPresentation(entry, missing);
      assert.deepEqual(radarView.gates.map(gate => gate.id), radarGateIds);
      assert.ok(radarView.gates.every(gate => gate.ok === null && gate.detail === null));
      assert.ok(Object.values(radarView.axes).every(axis => axis.current === null && axis.ok === null && Number.isFinite(axis.min)));
      assert.match(radarView.formula, /^P = —/);
    }
    const { radarView } = radarPresentation(entry, snap);
    assert.ok(Object.values(radarView.axes).every(axis => Number.isFinite(axis.current)));
    assert.equal(radarView.gates[3].ok, false);
    assert.match(radarView.gates[3].detail, /昼行/);
    assert.match(radarView.formula, /^P = —/);
  }
  const partial = radarPresentation(entries[1], { environment: { time: snap.environment.time } }).radarView;
  assert.deepEqual(partial.gates.map(gate => gate.ok), [null, true, null, false]);
  assert.ok(Object.values(partial.axes).every(axis => axis.current === null));
  const bounds = { ...entries[1], ecologicalProfile: { ...entries[1].ecologicalProfile, preferences: { safety: [0, 100], mana: [30, 95] } } };
  const edge = { environment: { ...snap.environment, axes: { ...snap.environment.axes, mana: 95.4 } } };
  assert.deepEqual(radarPresentation(bounds, edge).radarView.axes, {
    safety: { current: 67, min: 0, max: 100, ok: true },
    mana: { current: 95.4, min: 30, max: 95, ok: false },
    intensity: { current: 19, min: null, max: null, ok: null }
  });
  const [authoredNight] = parseCreatureEntries([monster('出现时段: 夜晚\n出现大区: 全大陆')]);
  const whiteNight = { environment: { ...snap.environment, ecology: { ...snap.environment.ecology, effectivePeriod: 'noon' } } };
  assert.equal(radarPresentation(authoredNight, whiteNight).radarView.gates[3].ok, true);
});

test('wild radar mirrors the evaluator and the actual draw, including cooldown and guarantees', () => {
  const [entry, other] = parseCreatureEntries([monster('出现大区: 全大陆', 1), monster('出现大区: 全大陆', 2)]);
  const snap = radarSnapshot('试验地点', 'noon', 'wild');
  const build = (extra = {}) => computeCreaturePool([entry, other], snap, { enabled: true, msgId: 10, ...extra });
  const pool = build();
  const { radarView, probFrac } = radarPresentation(entry, snap, pool);
  const [geo, size, period, climate] = evaluateGates(entry, entry.ecologicalProfile, readEnvironment(snap));
  assert.deepEqual(radarView.gates.map(gate => gate.detail), [geo.reason, climate.reason, size.reason, period.reason]);
  approx(probFrac, .17);
  assert.match(radarView.formula, /^P = 17%/);
  const locked = build({ msgId: 11, history: [{ msgId: 10, creatureScene: { ...pool.scene, id: entry.codexId } }] });
  const cooldownView = radarPresentation(entry, snap, locked);
  assert.equal(cooldownView.probFrac, 0);
  assert.match(cooldownView.radarView.formula, /^P = 0%.*冷却/);
  const forced = build({ impacts: [{ domain: 'creature', entryId: other.codexId, guaranteed: true, multiplier: 1 }] });
  assert.equal(forced.selected, other);
  const winner = radarPresentation(other, snap, forced), bypassed = radarPresentation(entry, snap, forced);
  assert.equal(winner.probFrac, 1);
  assert.match(winner.radarView.formula, /^P = 100%.*必现/);
  assert.equal(bypassed.probFrac, 0);
  assert.match(bypassed.radarView.formula, /^P = 0%.*必现/);
});

test('plant presentation projects frozen terrain affinity and authored geo labels without expanding parents', () => {
  const raw = plant(1, '  出现子区: 炽岭\n  出现城市/区域: 红叶镇\n  出现地貌: 森林');
  raw.content = raw.content.replace('全大陆', '奥古斯提姆');
  const catalog = parseW3ResourceEntries([raw]);
  const [entry] = catalog.plants;
  const materialView = buildRegionalResources({ catalogs: catalog, site });
  const [row] = materialView.plants;
  const ref = { domain: 'creature', subkind: 'plant', entryId: entry.id };
  const view = presentationApi({ material: catalog }, {}, materialView).codex.getEntryPresentation(ref);
  assert.deepEqual(view.authoredGeo, { regions: ['奥古斯提姆'], subRegions: ['炽岭'], places: ['红叶镇'], macroScopes: [] });
  assert.deepEqual(view.terrainAffinity, row.terrainAffinity);
  assert.equal(view.terrainAffinity.matched, false);
  assert.equal(view.terrainAffinity.multiplier, .75);
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.terrainAffinity));
  for (const list of ['requested', 'required', 'unresolved']) assert.ok(Object.isFrozen(view.terrainAffinity[list]));
  assert.equal(view.probFrac, row.probability);
  assert.equal(view.poolShare, row.poolShare);
  assert.equal(view.wildAppearChance, row.wildAppearChance);
  assert.equal(view.randomPoolEligible, row.randomPoolEligible);
  assert.equal(view.probabilityReason, row.probabilityReason);
  assert.ok(view.probFrac > 0);
  const beforeEvaluation = presentationApi({ material: catalog }, {}).codex.getEntryPresentation(ref);
  assert.deepEqual(beforeEvaluation.authoredGeo, view.authoredGeo);
  assert.equal(beforeEvaluation.terrainAffinity, null);
});
