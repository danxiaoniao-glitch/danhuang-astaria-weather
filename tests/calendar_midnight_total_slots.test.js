'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { parseWorldTime, addDays } = require('../src/calendar');
const { dateFromTotalSlots, buildBlackboardBase, resolveTurnSafety } = require('../src/envKernel');
const { computeWorldWeather } = require('../src/engine');
const { evaluatePhenology, readSite } = require('../src/phenology');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { REGIONS } = require('../src/regions');

test('midnight 00:00–04:59 totalSlots continuity: real case 488-03-15 -> 488-03-16 and full 48h sweep', () => {
  const expectedSequence = [
    ['复兴纪元488年-3月-15日-星期四-18:45', 'dusk', 175394, 701578],
    ['复兴纪元488年-3月-15日-星期四-20:00', 'night', 175394, 701579],
    ['复兴纪元488年-3月-15日-星期四-21:00', 'night', 175394, 701579],
    ['复兴纪元488年-3月-15日-星期四-23:55', 'night', 175394, 701579],
    ['复兴纪元488年-3月-16日-星期五-00:00', 'night', 175395, 701579],
    ['复兴纪元488年-3月-16日-星期五-00:05', 'night', 175395, 701579],
    ['复兴纪元488年-3月-16日-星期五-04:59', 'night', 175395, 701579],
    ['复兴纪元488年-3月-16日-星期五-05:00', 'morning', 175395, 701580],
    ['复兴纪元488年-3月-16日-星期五-05:15', 'morning', 175395, 701580]
  ];

  let prevSlot = -Infinity;
  for (const [raw, periodId, totalDays, totalSlots] of expectedSequence) {
    const parsed = parseWorldTime(raw);
    assert.ok(parsed, raw);
    assert.equal(parsed.periodId, periodId, `${raw} periodId`);
    assert.equal(parsed.totalDays, totalDays, `${raw} totalDays`);
    assert.equal(parsed.totalSlots, totalSlots, `${raw} totalSlots`);
    assert.ok(parsed.totalSlots >= prevSlot, `${raw} monotonic (${prevSlot} -> ${parsed.totalSlots})`);
    if (Number.isFinite(prevSlot)) {
      assert.ok(parsed.totalSlots - prevSlot <= 1, `${raw} step <= 1 (${prevSlot} -> ${parsed.totalSlots})`);
    }
    prevSlot = parsed.totalSlots;
  }

  // Named clockless token 子夜 (hour=0) belongs to the continuous night started on the prior day,
  // while keeping calendar date/weekday/totalDays on the new day.
  const midnightNamed = parseWorldTime('复兴纪元488年-3月-16日-星期五-子夜');
  const prevEveningNamed = parseWorldTime('复兴纪元488年-3月-15日-星期四-深夜');
  const nextEveningNamed = parseWorldTime('复兴纪元488年-3月-16日-星期五-夜晚');
  assert.equal(midnightNamed.day, 16);
  assert.equal(midnightNamed.weekdayChar, '五');
  assert.equal(midnightNamed.totalDays, 175395);
  assert.equal(midnightNamed.totalSlots, prevEveningNamed.totalSlots);
  assert.equal(nextEveningNamed.totalSlots, midnightNamed.totalSlots + 4);

  // Minute-granularity boundary sweep across 48 hours (488-03-15 00:00 -> 488-03-16 23:59)
  let last = parseWorldTime('复兴纪元488年-3月-15日-00:00').totalSlots;
  assert.equal(last, 701575);
  for (const day of [15, 16]) {
    for (let h = 0; h < 24; h++) {
      for (const m of [0, 1, 29, 30, 59]) {
        const hh = String(h).padStart(2, '0');
        const mm = String(m).padStart(2, '0');
        const cur = parseWorldTime(`复兴纪元488年-3月-${day}日-${hh}:${mm}`).totalSlots;
        const diff = cur - last;
        assert.ok(diff === 0 || diff === 1, `day=${day} ${hh}:${mm} diff=${diff}`);
        last = cur;
      }
    }
  }
  assert.equal(last, 701583);
});

test('cross-midnight zero-reroll & schedule alignment: real save seed, cross-month/season, cross-year, day=31, and 1-01-01 00:05', () => {
  const realSeed = 'ast-mxzojl0t-pyonni';
  const realLoc = '奥古斯提姆帝国-霜临城';

  const dusk15 = computeWorldWeather({ seed: realSeed, worldLocation: realLoc, worldTime: '复兴纪元488年-3月-15日-星期四-18:45' });
  const night15 = computeWorldWeather({ seed: realSeed, worldLocation: realLoc, worldTime: '复兴纪元488年-3月-15日-星期四-23:55' });
  const night16 = computeWorldWeather({ seed: realSeed, worldLocation: realLoc, worldTime: '复兴纪元488年-3月-16日-星期五-00:05' });
  const preDawn16 = computeWorldWeather({ seed: realSeed, worldLocation: realLoc, worldTime: '复兴纪元488年-3月-16日-星期五-04:59' });
  const morning16 = computeWorldWeather({ seed: realSeed, worldLocation: realLoc, worldTime: '复兴纪元488年-3月-16日-星期五-05:15' });

  assert.equal(dusk15.time.totalSlots, 701578);
  assert.equal(night15.time.totalSlots, 701579);
  assert.equal(night16.time.totalSlots, 701579);
  assert.equal(preDawn16.time.totalSlots, 701579);
  assert.equal(morning16.time.totalSlots, 701580);

  // Across 23:55 -> 00:05 -> 04:59: base weather, 3D axes + daily deltas, todayPeriods, and forecastNext never reroll
  for (const snap of [night16, preDawn16]) {
    assert.deepEqual(snap.currentRegion.base, night15.currentRegion.base);
    assert.deepEqual(snap.currentSubRegion.axes, night15.currentSubRegion.axes);
    assert.deepEqual(snap.currentRegion.todayPeriods, night15.currentRegion.todayPeriods);
    assert.deepEqual(snap.forecastNext, night15.forecastNext);
  }
  // Forecast from dusk15[0] matches night15 & night16; forecast from night16[0] matches morning16 ("毛毛雨")
  assert.equal(dusk15.forecastNext[0].time.totalSlots, 701579);
  assert.equal(dusk15.forecastNext[0].weather.label, night16.currentRegion.base.label);
  assert.equal(night16.forecastNext[0].time.totalSlots, 701580);
  assert.equal(night16.forecastNext[0].time.periodId, 'morning');
  assert.equal(night16.forecastNext[0].weather.label, morning16.currentRegion.base.label);
  assert.equal(morning16.currentRegion.base.label, '毛毛雨');

  // Every region and subregion has todayPeriods[isCurrent] aligned with its own base weather at 00:05
  for (const reg of Object.values(night16.regions)) {
    const curCell = reg.todayPeriods.find(p => p.isCurrent);
    assert.ok(curCell, reg.id);
    assert.equal(curCell.periodId, 'night');
    assert.equal(curCell.label, reg.base.label, `${reg.id} current period matches base`);
  }

  // Cross-month/season/year & Gregorian day-31 midnight boundaries never reroll base weather or break monotonicity
  const boundaryPairs = [
    // April 30 -> May 1 (Arctic white-night month boundary)
    ['复兴纪元488年-4月-30日-23:55', '复兴纪元488年-5月-1日-00:05', '复兴纪元488年-5月-1日-05:00', '永冻荒原-隐风关'],
    // June 30 -> July 1 (Summer seasonIndex=1 thunder -> Autumn seasonIndex=2 boundary)
    ['复兴纪元488年-6月-30日-23:55', '复兴纪元488年-7月-1日-00:05', '复兴纪元488年-7月-1日-05:00', '伯伦斯法环与雾晶港-雾晶港'],
    // Gregorian day 31 -> next month day 1
    ['复兴纪元488年-3月-31日-23:45', '复兴纪元488年-4月-1日-00:05', '复兴纪元488年-4月-1日-05:00', '奥古斯提姆帝国-艾瑟嘉德'],
    // Cross-year Dec 30 -> Jan 1
    ['复兴纪元488年-12月-30日-星期六-23:55', '复兴纪元489年-1月-1日-星期日-00:05', '复兴纪元489年-1月-1日-星期日-05:00', '诺斯加德联盟-白港']
  ];

  for (const [beforeMidnight, afterMidnight, nextMorning, loc] of boundaryPairs) {
    const sBefore = computeWorldWeather({ seed: 'midnight-boundary-seed', worldLocation: loc, worldTime: beforeMidnight });
    const sAfter = computeWorldWeather({ seed: 'midnight-boundary-seed', worldLocation: loc, worldTime: afterMidnight });
    const sMorning = computeWorldWeather({ seed: 'midnight-boundary-seed', worldLocation: loc, worldTime: nextMorning });

    assert.equal(sAfter.time.totalSlots, sBefore.time.totalSlots, `${beforeMidnight} -> ${afterMidnight}`);
    assert.equal(sMorning.time.totalSlots, sAfter.time.totalSlots + 1, `${afterMidnight} -> ${nextMorning}`);
    for (const r of REGIONS) {
      assert.deepEqual(sAfter.regions[r.id].base, sBefore.regions[r.id].base, `${r.id} base invariant across ${afterMidnight}`);
      assert.deepEqual(sAfter.regions[r.id].axes, sBefore.regions[r.id].axes, `${r.id} axes invariant across ${afterMidnight}`);
    }
  }

  // Era origin boundary: 1年1月1日 00:05 (totalSlots = -1) -> 1年1月1日 05:00 (totalSlots = 0)
  const originNight = computeWorldWeather({ seed: 'origin-seed', worldLocation: realLoc, worldTime: '复兴纪元1年-1月-1日-00:05' });
  const originMorning = computeWorldWeather({ seed: 'origin-seed', worldLocation: realLoc, worldTime: '复兴纪元1年-1月-1日-05:00' });
  assert.equal(originNight.time.totalDays, 0);
  assert.equal(originNight.time.totalSlots, -1);
  assert.equal(originMorning.time.totalSlots, 0);
  assert.equal(originNight.forecastNext[0].time.totalSlots, 0);
  assert.equal(originNight.forecastNext[0].weather.label, originMorning.currentRegion.base.label);

  // Downstream totalSlots consumers (safety impulse decay, crossTickEffects, phenology cooldown & replay) across 00:05 -> 05:15
  const [phenoEntry] = parsePhenomenaEntries([{
    comment: '[DLC][现象][夜潮余响]',
    content: '现象分类: 中性\n现象烈度: 轻度\n景象: 微光浮动。'
  }]);
  phenoEntry.rule.slotGates = [];
  phenoEntry.rule.crossTickEffects = [{ axis: 'axis.mana', offset: 8, duration: 2 }];
  const evalAtMidnight = evaluatePhenology(night16, [], null, { all: [phenoEntry] }, { turnCtx: { msgId: 22 }, pickRoll: 0 });
  assert.equal(evalAtMidnight.picked?.id, phenoEntry.id);
  assert.equal(evalAtMidnight.crossTickEffects[0].createdAt, 701579);
  assert.equal(evalAtMidnight.crossTickEffects[0].expiresAt, 701581);

  const safety22 = resolveTurnSafety(night16.environment, [], 22);
  const floor22 = {
    msgId: 22,
    phenomenaPicked: [phenoEntry.id],
    snapshot: night16,
    safetyState: safety22.state,
    encounterBand: 2,
    crossTickEffects: evalAtMidnight.crossTickEffects
  };
  const bb24 = buildBlackboardBase({ snapshot: { ...morning16, msgId: 24 }, history: [floor22] });
  assert.equal(bb24.safetyState.slot, 701580);
  // Active cross-tick mana effect (+8) survives into 05:15 (701580 <= 701581) instead of breaking on backward slot flow
  assert.equal(bb24.activeCrossTickEffects.length, 1);
  const evalAtMorning = evaluatePhenology(morning16, [floor22], null, { all: [phenoEntry] }, { turnCtx: { msgId: 24 }, pickRoll: 0 });
  assert.ok(evalAtMorning.cooldownRemainingSlots[phenoEntry.id] > 0);
  assert.equal(readSite(originNight).totalSlots, -1);
  assert.ok(evaluatePhenology(originNight, [], null, { all: [] }));
});

test('dateFromTotalSlots and addDays roundtrip cleanly across midnight, month, year, and negative origin slots', () => {
  const anchors = [
    parseWorldTime('复兴纪元488年-3月-15日-星期四-14:00'),
    parseWorldTime('复兴纪元488年-3月-15日-星期四-23:55'),
    parseWorldTime('复兴纪元488年-3月-16日-星期五-00:05'),
    parseWorldTime('复兴纪元488年-3月-16日-星期五-04:59'),
    parseWorldTime('复兴纪元489年-1月-1日-星期日-00:05'),
    parseWorldTime('复兴纪元1年-1月-1日-星期一-00:05')
  ];

  // Pairwise anchor invariance: dateFromTotalSlots(anchor, targetSlot) depends only on targetSlot (up to weekday anchor consistency)
  const consistentAnchors = [
    parseWorldTime('复兴纪元488年-3月-15日-星期四-23:55'),
    parseWorldTime('复兴纪元488年-3月-16日-星期五-00:05'),
    parseWorldTime('复兴纪元488年-3月-16日-星期五-05:15')
  ];
  for (const offset of [-8, -4, -1, 0, 1, 2, 3, 4, 17, 120]) {
    const targetSlot = 701579 + offset;
    const baseline = dateFromTotalSlots(consistentAnchors[0], targetSlot);
    for (const anchor of consistentAnchors.slice(1)) {
      assert.deepEqual(dateFromTotalSlots(anchor, targetSlot), baseline, `offset=${offset} from ${anchor.raw}`);
    }
  }

  // Full roundtrip: targetSlot -> dateFromTotalSlots -> formatted string -> parseWorldTime -> totalSlots === targetSlot
  for (const anchor of anchors) {
    for (let delta = -6; delta <= 12; delta++) {
      const targetSlot = anchor.totalSlots + delta;
      const dt = dateFromTotalSlots(anchor, targetSlot);
      assert.equal(dt.totalSlots, targetSlot);
      assert.equal(dt.periodIndex, ((targetSlot % 4) + 4) % 4);
      assert.equal(dt.hasExplicitClock, false);
      assert.equal(dt.totalDays, Math.floor(targetSlot / 4));
      if (dt.year >= 1) {
        const formatted = `${dt.era}纪元${dt.year}年-${dt.month}月-${dt.day}日-${dt.weekday}-${String(dt.hour).padStart(2, '0')}:00`;
        const reparsed = parseWorldTime(formatted);
        assert.ok(reparsed, formatted);
        assert.equal(reparsed.totalSlots, targetSlot, formatted);
        assert.equal(reparsed.totalDays, dt.totalDays, formatted);
        assert.equal(reparsed.periodId, dt.periodId, formatted);
        assert.equal(reparsed.weekdayChar, dt.weekdayChar, formatted);
      }
    }

    // addDays preserves early-morning totalSlots step of exactly 4 * deltaDays and matches parseWorldTime
    for (const deltaDays of [-1, 0, 1, 15, 360]) {
      const shifted = addDays(anchor, deltaDays);
      assert.equal(shifted.totalSlots, anchor.totalSlots + deltaDays * 4);
      if (shifted.year >= 1) {
        const clockStr = `${String(shifted.hour).padStart(2, '0')}:${String(shifted.minute).padStart(2, '0')}`;
        const reparsed = parseWorldTime(`${shifted.era}纪元${shifted.year}年-${shifted.month}月-${shifted.day}日-${shifted.weekday}-${clockStr}`);
        assert.equal(shifted.totalSlots, reparsed.totalSlots);
      }
    }
  }
});
