'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeWorldWeather, evaluateEntryRadar, buildRegionSpecialPlan, buildLocalSurprisePlan,
  evaluateRegionCandidates, evaluateRegionSpecial, executeWeatherPlan } = require('../src/engine');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { evaluatePhenology, createPhenologyDomain, PHENOLOGY_EMPTY_WEIGHT } = require('../src/phenology');

const normal = Object.freeze({ weatherFreqMult: 1, weatherMax: 2, phenologyFreqMult: 1, phenologyMax: 1 });
const macro = { name: '试验云', tier: 'region' };
const micro = { name: '试验露', tier: 'micro' };
function weatherCatalog(...enabled) {
  const enabledByTier = {};
  for (const e of enabled) (enabledByTier[e.tier] ??= []).push(e);
  return { enabled, enabledByTier, byName: Object.fromEntries(enabled.map(e => [e.name, e])) };
}
const fixture = { worldTime: '488年3月1日 04:30', worldLocation: '奥古斯提姆-红丘省', seed: 'freq-5',
  auditInjection: true, loreCatalog: weatherCatalog(macro, micro) };
const base = computeWorldWeather(fixture);
const catalog = { all: parsePhenomenaEntries(['晨钟甲', '晨钟乙'].map((name, uid) => ({
  comment: `[DLC][现象][${name}]`, uid: uid + 1,
  content: '现象分类: 中性\n现象烈度: 轻度\n适用大区: 奥古斯提姆帝国\n出现时间: 3月1日[3:00, 6:00]\n现象组: 晨钟\n稀有权重: 2\n景象: 钟响。'
}))) };
const turnCtx = { msgId: 8, auditInjection: true };
const pheno = (frequency, pickRoll, options = {}) => evaluatePhenology(base, [], null, catalog, { turnCtx, frequency, pickRoll, ...options });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

test('omitted and explicit 1x defaults serialize identically, including audit, pressure and forecasts', () => {
  for (const options of [{ frequency: normal }, { turnCtx: { frequency: normal } }]) {
    assert.equal(JSON.stringify(computeWorldWeather({ ...fixture, ...options })), JSON.stringify(base));
  }
  const expected = JSON.stringify(pheno(undefined));
  assert.equal(JSON.stringify(pheno(normal)), expected);
  assert.equal(JSON.stringify(pheno(undefined, undefined, { turnCtx: { ...turnCtx, frequency: normal } })), expected);
});

test('weather: macro and local use published intervals and unchanged deterministic rolls', () => {
  for (const mult of [0.5, 1, 2]) {
    const frequency = { weatherFreqMult: mult };
    const snap = computeWorldWeather({ ...fixture, turnCtx: { frequency } });
    const { currentRegion: region, location, time, celestial } = snap;
    const draws = snap.auditDraws.filter(row => row.subRegionId === location.subRegionId);
    assert.equal(draws.length, 2);
    for (const draw of draws) {
      const local = draw.channel === 'local';
      const card = local ? micro : macro;
      const hit = local ? snap.localSurprise : region.special;
      const row = region.candidates.find(c => c.name === card.name);
      near(row.probability, (local ? 0.152 : 0.34) * mult);
      assert.equal(evaluateEntryRadar(card, snap).probPct, row.probPct);
      assert.equal(draw.candidates[0].probability, row.probability);
      assert.equal(draw.roll, base.auditDraws.find(d => d.channel === draw.channel && d.subRegionId === location.subRegionId).roll);
      assert.equal(hit?.name, draw.roll < row.probability ? card.name : undefined);
      near(draw.emptyProbability, 1 - row.probability);
    }
    const args = [location.region, time, region.base, region.axes, celestial, fixture.loreCatalog, []];
    const special = evaluateRegionSpecial(snap.seed, ...args, null, null, null, location, { frequency });
    assert.equal(special?.name, region.special?.name);
    const projected = evaluateRegionCandidates(...args, location, null, null, null, special?.name, { frequency });
    assert.deepEqual(projected.map(c => c.probability), region.candidates.map(c => c.probability));
  }
});

test('weatherMax counts hits, not attempts; forecast and live slots apply the same cap', () => {
  const frequency = { weatherFreqMult: 2, weatherMax: 1 };
  const both = computeWorldWeather({ ...fixture, frequency: { ...frequency, weatherMax: 2 } });
  assert.equal(both.currentRegion.special.name, macro.name);
  assert.equal(both.localSurprise.name, micro.name);
  const one = computeWorldWeather({ ...fixture, frequency });
  assert.equal(one.currentRegion.special.name, macro.name);
  assert.equal(one.localSurprise, null);
  assert.deepEqual(one.currentRegion.candidates.map(c => c.name), [macro.name]);
  assert.deepEqual(one.auditDraws.find(d => d.channel === 'local').candidates, []);
  const fallback = computeWorldWeather({ ...fixture, seed: 'freq-26', frequency });
  assert.equal(fallback.currentRegion.special, null);
  assert.equal(fallback.localSurprise.name, micro.name);
  for (const weatherMax of [0, 1, 2]) {
    const params = { ...fixture, seed: 'freq-8', frequency: { ...frequency, weatherMax } };
    const { forecastNext } = computeWorldWeather(params);
    assert.ok(forecastNext.length);
    for (const row of forecastNext) {
      const live = computeWorldWeather({ ...params, time: row.time });
      assert.equal(row.special?.name, live.currentRegion.special?.name);
      assert.equal(row.localSurprise?.name, live.localSurprise?.name);
      assert.equal([row.special, row.localSurprise].filter(Boolean).length, weatherMax);
    }
  }
});

test('weather: saturation preserves shares, hard gates and host disasters remain authoritative', () => {
  const priority = { name: '优先云', tier: 'region', rule: { pool: { priorityStep: { order: 1, baseOdds: 0.6 } } } };
  const { location, time, currentRegion, celestial } = base;
  const args = [time, currentRegion.base, currentRegion.axes, celestial, weatherCatalog(priority, macro, micro)];
  const options = { frequency: { weatherFreqMult: 2 } };
  const plan = buildRegionSpecialPlan('test', location.region, ...args, [], null, null, null, location, null, options);
  assert.equal(plan.totalProbability, 1);
  near(plan.candidates[0].probability, 0.6 / (0.6 + 0.4 * 0.34));
  assert.equal(executeWeatherPlan(plan, plan.candidates[0].end).name, macro.name);
  for (const site of [{ ...location, sanctuary: {} }, { ...location, isOutdoor: false }, { ...location, isolatedSky: true }]) {
    assert.deepEqual(buildLocalSurprisePlan('test', site, ...args, null, null, null, null, false, options).candidates, []);
  }
  for (const extra of [{ frequency: { weatherMax: 0 } }, { frequency: { weatherFreqMult: 0 } },
    { ...options, specialWeatherEnabled: false }, { turnCtx: { ...options, pureChassisMode: true } }]) {
    const snap = computeWorldWeather({ ...fixture, ...extra });
    assert.equal(snap.localSurprise, null);
    assert.ok(snap.environment.weather.kind);
    assert.ok(Object.values(snap.regions).every(r => !r.special && !r.candidates.length && r.subRegions.every(s => !s.special)));
  }
  const disaster = computeWorldWeather({ ...fixture, frequency: { weatherMax: 0 },
    statData: { 事件: { 随机灾厄: { 当前灾厄: '大旱', 状态: '爆发', 所属地区: '奥古斯提姆' } } } });
  assert.equal(disaster.environment.hasDisaster, true);
  assert.equal(disaster.currentRegion.candidates[0].probability, 1);
  assert.equal(disaster.localSurprise, null);
});

test('weather: low positive rates keep authored guarantees; zero and the unique window block them', () => {
  const fixed = { ...macro, uniqueWindowFloors: 120, scheduleKind: 'guaranteed_scene',
    rule: { pool: { guaranteedScene: true, priorityStep: { order: 0, baseOdds: 1 } } } };
  const local = { ...micro, scheduleKind: 'guaranteed_scene' };
  const params = { ...fixture, loreCatalog: weatherCatalog(fixed, local), frequency: { weatherFreqMult: 0.1 } };
  const snap = computeWorldWeather(params);
  assert.equal(snap.currentRegion.special.name, macro.name);
  assert.equal(snap.localSurprise.name, micro.name);
  assert.deepEqual(snap.currentRegion.candidates.map(c => c.probability), [1, 1]);
  const recent = computeWorldWeather({ ...params, recentWeatherFloors: [{ sp: macro.name }] });
  assert.equal(recent.currentRegion.special, null);
  assert.equal(recent.localSurprise.name, micro.name);
  const off = computeWorldWeather({ ...params, frequency: { weatherFreqMult: 0 } });
  assert.deepEqual(off.currentRegion.candidates, []);
});

test('phenology: scale hit chance after group cap; public probabilities, blank and picks agree', () => {
  const [a, b] = catalog.all;
  for (const mult of [0.5, 1, 1.35, 2]) {
    const frequency = { phenologyFreqMult: mult };
    const p = mult / (2 + PHENOLOGY_EMPTY_WEIGHT);
    const first = pheno(frequency, p / 2);
    assert.equal(first.picked.id, a.id);
    assert.equal(pheno(frequency, 1.5 * p).picked.id, b.id);
    assert.equal(pheno(frequency, 2 * p + 0.001).picked, null);
    near(first.auditDraw.emptyProbability, 1 - 2 * p);
    for (const row of first.auditDraw.candidates) {
      near(row.probability, p);
      assert.equal(first.probabilities[row.id], row.probability);
    }
  }
  const heavy = { all: [{ ...a, rule: { ...a.rule, weight: 8 } }] };
  const saturated = evaluatePhenology(base, [], null, heavy, { pickRoll: 0.999, frequency: { phenologyFreqMult: 2 } });
  assert.equal(saturated.probabilities[a.id], 1);
  assert.equal(saturated.picked.id, a.id);
});

test('phenology: domain wiring, zero, guaranteed, pure chassis, mute and cooldown', () => {
  const domain = createPhenologyDomain();
  const args = { upstream: {}, snapshot: base, catalog, history: [], turnCtx: { ...turnCtx, frequency: { phenologyFreqMult: 2 } } };
  const active = domain.evaluate(args);
  assert.deepEqual(active, pheno({ phenologyFreqMult: 2 }));
  assert.equal(domain.evaluateSilent(args).picked, null);
  const [a, b] = catalog.all;
  const guaranteed = { all: [{ ...a, scheduleKind: 'guaranteed_scene' }] };
  assert.equal(evaluatePhenology(base, [], null, guaranteed, { frequency: { phenologyFreqMult: 0.1 }, pickRoll: 0.999 }).picked.id, a.id);
  for (const frequency of [{ phenologyMax: 0 }, { phenologyFreqMult: 0 }]) {
    const off = domain.evaluate({ ...args, catalog: guaranteed, turnCtx: { ...turnCtx, frequency } });
    assert.equal(off.picked, null);
    assert.equal(off.sampled, true);
    assert.deepEqual(off.probabilities, {});
    assert.equal(off.auditDraw.emptyProbability, 1);
    assert.deepEqual(off.crossTickEffects, []);
    assert.deepEqual(off.slots, domain.evaluateSilent(args).slots);
  }
  const cooled = domain.evaluate({ ...args, history: [{ msgId: 7, phenomenaPicked: [a.id], snapshot: base }], poolPolicy: { mutedIds: [b.id] } });
  assert.ok(cooled.cooldownRemainingSlots[a.id] > 0);
  assert.equal(cooled.picked, null);
  assert.deepEqual(cooled.probabilities, {});
});
