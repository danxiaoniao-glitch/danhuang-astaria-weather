const test = require('node:test');
const assert = require('node:assert/strict');

const { parseWorldTime, addDays } = require('../src/calendar');
const { readEnvironmentTime, dateFromTotalSlots, buildStandardEnvironment } = require('../src/envKernel');
const {
  parsePhenomenaEntries,
  evaluatePhenomenaRule,
  parsePhenologyAppearTime,
  evaluatePhenologyAppearTime
} = require('../src/phenologyRuleEngine');
const { evaluatePhenology, PHENOLOGY_EMPTY_WEIGHT } = require('../src/phenology');

test('calendar & envKernel: hasExplicitClock and full time field passthrough', () => {
  const withClock = parseWorldTime('复兴纪元488年-3月-1日-星期六-11:30');
  assert.equal(withClock.hasExplicitClock, true);
  assert.equal(withClock.hour, 11);
  assert.equal(withClock.minute, 30);
  assert.equal(withClock.weekdayChar, '六');
  assert.equal(withClock.canonicalDay, 1);

  const withoutClock = parseWorldTime('复兴纪元488年-3月-1日-正午');
  assert.equal(withoutClock.hasExplicitClock, false);
  assert.equal(withoutClock.periodId, 'noon');

  const nextDayWith = addDays(withClock, 1);
  assert.equal(nextDayWith.hasExplicitClock, true);
  const nextDayWithout = addDays(withoutClock, 1);
  assert.equal(nextDayWithout.hasExplicitClock, false);

  const slotDate = dateFromTotalSlots(withClock, withClock.totalSlots + 2);
  assert.equal(slotDate.hasExplicitClock, false);

  const envTime = readEnvironmentTime(withClock);
  assert.equal(envTime.weekdayChar, '六');
  assert.equal(envTime.canonicalDay, 1);
  assert.equal(envTime.hour, 11);
  assert.equal(envTime.minute, 30);
  assert.equal(envTime.hasExplicitClock, true);

  const env = buildStandardEnvironment({
    time: withClock,
    location: { regionId: 'augustium', subRegionId: 'augustium_capital', raw: '奥古斯提姆帝国-艾瑟嘉德' }
  });
  assert.equal(env.time.weekdayChar, '六');
  assert.equal(env.time.hasExplicitClock, true);
  assert.equal(env.time.hour, 11);
  assert.equal(env.time.minute, 30);
});

test('parsePhenologyAppearTime: supports full funnel syntax and rejects invalid inputs fail-closed', () => {
  const mList = parsePhenologyAppearTime('1月、2月、3月、4月');
  assert.equal(mList.valid, true);
  assert.deepEqual(mList.months, [1, 2, 3, 4]);

  const mRange = parsePhenologyAppearTime('1~4月');
  assert.equal(mRange.valid, true);
  assert.deepEqual(mRange.months, [1, 2, 3, 4]);

  const md = parsePhenologyAppearTime('3月1日、6月1日、9月1日、12月1日');
  assert.equal(md.valid, true);
  assert.equal(md.monthDays.length, 4);
  assert.deepEqual(md.monthDays[0], { month: 3, day: 1 });

  const monthly = parsePhenologyAppearTime('每月1日、每月15日');
  assert.equal(monthly.valid, true);
  assert.deepEqual(monthly.daysOfMonth, [1, 15]);

  const mdClock = parsePhenologyAppearTime('3月1日、6月1日、9月1日、12月1日[3:00, 6:00]');
  assert.equal(mdClock.valid, true);
  assert.equal(mdClock.monthDays.length, 4);
  assert.deepEqual(mdClock.clockWindow, { startMin: 180, endMin: 360, overnight: false });

  const wk = parsePhenologyAppearTime('周六、周日');
  assert.equal(wk.valid, true);
  assert.deepEqual(wk.weekdays, ['六', '日']);

  const wkClock = parsePhenologyAppearTime('周六[11:00, 14:00]');
  assert.equal(wkClock.valid, true);
  assert.deepEqual(wkClock.weekdays, ['六']);
  assert.deepEqual(wkClock.clockWindow, { startMin: 660, endMin: 840, overnight: false });

  const clockOnly = parsePhenologyAppearTime('[14:00, 16:00]');
  assert.equal(clockOnly.valid, true);
  assert.deepEqual(clockOnly.clockWindow, { startMin: 840, endMin: 960, overnight: false });

  const overnight = parsePhenologyAppearTime('[23:00, 2:00]');
  assert.equal(overnight.valid, true);
  assert.deepEqual(overnight.clockWindow, { startMin: 1380, endMin: 120, overnight: true });

  // Fail-closed cases
  assert.equal(parsePhenologyAppearTime('3月31日').valid, false);
  assert.equal(parsePhenologyAppearTime('每月31日').valid, false);
  assert.equal(parsePhenologyAppearTime('13月').valid, false);
  assert.equal(parsePhenologyAppearTime('3月1日、周六').valid, false);
  assert.equal(parsePhenologyAppearTime('每月1日、周日').valid, false);
  assert.equal(parsePhenologyAppearTime('[25:00, 2:00]').valid, false);
});

test('evaluatePhenologyAppearTime: respects timeProvisional, exact clock, overnight wrap, and 4-period fallback', () => {
  const mdClock = parsePhenologyAppearTime('3月1日[3:00, 6:00]');
  assert.equal(evaluatePhenologyAppearTime(mdClock, {
    timeProvisional: true,
    time: parseWorldTime('复兴纪元488年-3月-1日-04:00')
  }), false);
  assert.equal(evaluatePhenologyAppearTime(mdClock, {
    timeProvisional: false,
    time: parseWorldTime('复兴纪元488年-3月-1日-04:00')
  }), true);
  assert.equal(evaluatePhenologyAppearTime(mdClock, {
    timeProvisional: false,
    time: parseWorldTime('复兴纪元488年-3月-1日-07:00')
  }), false);

  // Without explicit clock (e.g. period-only save or dateFromTotalSlots), fallback to 4-period intersection
  const noClockMorning = parseWorldTime('复兴纪元488年-3月-1日-清晨');
  assert.equal(noClockMorning.hasExplicitClock, false);
  assert.equal(evaluatePhenologyAppearTime(mdClock, { time: noClockMorning }), true);
  const noClockNoon = parseWorldTime('复兴纪元488年-3月-1日-正午');
  assert.equal(evaluatePhenologyAppearTime(mdClock, { time: noClockNoon }), false);

  // Overnight [23:00, 2:00]
  const overnight = parsePhenologyAppearTime('[23:00, 2:00]');
  assert.equal(evaluatePhenologyAppearTime(overnight, { time: parseWorldTime('复兴纪元488年-5月-10日-23:30') }), true);
  assert.equal(evaluatePhenologyAppearTime(overnight, { time: parseWorldTime('复兴纪元488年-5月-10日-01:30') }), true);
  assert.equal(evaluatePhenologyAppearTime(overnight, { time: parseWorldTime('复兴纪元488年-5月-10日-05:00') }), false);
  assert.equal(evaluatePhenologyAppearTime(overnight, { time: parseWorldTime('复兴纪元488年-5月-10日-夜晚') }), true);
  assert.equal(evaluatePhenologyAppearTime(overnight, { time: parseWorldTime('复兴纪元488年-5月-10日-清晨') }), false);
});

test('phenology group weight capping & legacy zero-extra-key guarantee', () => {
  const entries = parsePhenomenaEntries([
    {
      uid: 1,
      comment: '[DLC][现象][旧卡零污染]',
      content: '现象分类: 中性\n现象烈度: 轻度\n适用大区: 奥古斯提姆帝国\n时令倾向: 全年\n显现时机: 魔力初显\n景象: 空气泛起微光。'
    },
    {
      uid: 2,
      comment: '[DLC][现象][季首晨钟甲]',
      content: '现象分类: 中性\n现象烈度: 轻度\n适用大区: 奥古斯提姆帝国\n出现时间: 3月1日[3:00, 6:00]\n现象组: 季首钟鸣\n稀有权重: 2\n景象: 远方钟塔响起第一声。'
    },
    {
      uid: 3,
      comment: '[DLC][现象][季首晨钟乙]',
      content: '现象分类: 中性\n现象烈度: 轻度\n适用大区: 奥古斯提姆帝国\n出现时间: 3月1日[3:00, 6:00]\n现象组: 季首钟鸣\n稀有权重: 2\n景象: 远方钟塔响起第二声。'
    },
    {
      uid: 4,
      comment: '[DLC][现象][越界报错卡]',
      content: '现象分类: 中性\n现象烈度: 轻度\n适用大区: 奥古斯提姆帝国\n出现时间: 3月31日\n景象: 不应触发。'
    }
  ]);

  const legacy = entries.find(e => e.name === '旧卡零污染');
  assert.equal(Object.hasOwn(legacy, 'phenologyGroup'), false);
  assert.equal(Object.hasOwn(legacy.rule, 'appearTime'), false);
  assert.equal(Object.hasOwn(legacy.rule, 'phenologyGroup'), false);

  const badCard = entries.find(e => e.name === '越界报错卡');
  assert.ok(badCard.rule.ruleError);

  const parsedTime = parseWorldTime('复兴纪元488年-3月-1日-04:30');
  const snapshot = {
    seed: 'group-cap-test',
    time: parsedTime,
    location: { regionId: 'augustium', subRegionId: 'augustium_capital', raw: '奥古斯提姆帝国-艾瑟嘉德', isOutdoor: true },
    currentRegion: { id: 'augustium', base: { kind: 'clear', label: '晴朗', icon: 'sun' }, axes: { effectiveTemp: 50, effectiveMoist: 50, effectiveMagic: 50 } },
    environment: buildStandardEnvironment({
      time: parsedTime,
      location: { regionId: 'augustium', subRegionId: 'augustium_capital', raw: '奥古斯提姆帝国-艾瑟嘉德', isOutdoor: true },
      base: { kind: 'clear', label: '晴朗', icon: 'sun' }
    })
  };

  const res = evaluatePhenology(
    snapshot,
    [],
    null,
    { all: entries.filter(e => e.name !== '旧卡零污染') },
    { pickRoll: 0.1 }
  );

  const pA = res.probabilities['phenology:季首晨钟甲'];
  const pB = res.probabilities['phenology:季首晨钟乙'];
  assert.equal(res.probabilities['phenology:越界报错卡'], undefined);
  assert.ok(pA > 0 && pB > 0);
  // Both have weight 2 in same group => groupMax = 2, groupSum = 4 => capped each to 1, sum = 2
  // Total weight = 2 + PHENOLOGY_EMPTY_WEIGHT (2.2) = 4.2 => each probability = 1 / 4.2
  assert.ok(Math.abs((pA + pB) - (2 / (2 + PHENOLOGY_EMPTY_WEIGHT))) < 1e-9);
});
