'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseWorldTime,
  parseCalendarAppearDateExpr,
  parseCalendarWeekdayExpr,
  parseCalendarClockWindow,
  compileCalendarSchedule,
  evaluateCalendarSchedule
} = require('../src/calendar');
const { compileXsmNaturalYaml } = require('../src/xsmYamlCompiler');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('../src/phenologyRuleEngine');
const { createAuthoringRegistry } = require('../src/authoringRegistry');
const { phenologyAuthoringCreateAdapter } = require('../src/ui/studio/phenologyAuthoringAdapter');
const { computeWorldWeather } = require('../src/engine');
const { readSite } = require('../src/phenology');
const { getEffectiveGeo } = require('../src/effectiveGeo');

test('parseWorldTime supports hyphenated, compact, leading-zero, and day-31 clamping without conflating rawDay', () => {
  const hyphen = parseWorldTime('复兴纪元488年-03月-15日-星期一-13:15');
  const compact = parseWorldTime('复兴纪元488年03月15日星期一13:15');
  assert.ok(hyphen && compact);
  for (const t of [hyphen, compact]) {
    assert.equal(t.year, 488);
    assert.equal(t.month, 3);
    assert.equal(t.day, 15);
    assert.equal(t.canonicalDay, 15);
    assert.equal(t.weekdayChar, '一');
    assert.equal(t.hour, 13);
    assert.equal(t.minute, 15);
    assert.equal(t.hasExplicitClock, true);
  }
  assert.equal(hyphen.totalSlots, compact.totalSlots);

  const day31 = parseWorldTime('复兴纪元488年3月31日-星期五-23:45');
  assert.ok(day31);
  assert.equal(day31.day, 31);
  assert.equal(day31.canonicalDay, 30);
  assert.equal(day31.hasExplicitClock, true);

  const periodOnly = parseWorldTime('复兴纪元488年-03月-15日-夜晚');
  assert.ok(periodOnly);
  assert.equal(periodOnly.hasExplicitClock, false);
  assert.equal(periodOnly.periodId, 'night');
});

test('three independent schedule dimensions parse syntax variants, combine by intersection, and protect day-31 fixed dates', () => {
  const dSingle = parseCalendarAppearDateExpr('8月');
  assert.equal(dSingle.valid, true);
  assert.deepEqual(dSingle.months, [8]);

  const dCrossYear = parseCalendarAppearDateExpr('11~1月');
  assert.equal(dCrossYear.valid, true);
  assert.deepEqual(dCrossYear.months, [11, 12, 1]);

  const dList = parseCalendarAppearDateExpr('3月1日、6月1日、9月1日、12月1日');
  assert.equal(dList.valid, true);
  assert.deepEqual(dList.monthDays, [
    { month: 3, day: 1 },
    { month: 6, day: 1 },
    { month: 9, day: 1 },
    { month: 12, day: 1 }
  ]);

  const dHyphen = parseCalendarAppearDateExpr('03月-15日、3月-1日');
  assert.equal(dHyphen.valid, true);
  assert.deepEqual(dHyphen.monthDays, [
    { month: 3, day: 15 },
    { month: 3, day: 1 }
  ]);

  const wList = parseCalendarWeekdayExpr(['星期一', '星期三']);
  assert.equal(wList.valid, true);
  assert.deepEqual(wList.weekdays, ['一', '三']);

  const cOvernight = parseCalendarClockWindow('[23:00, 02:00]');
  assert.equal(cOvernight.valid, true);
  assert.equal(cOvernight.clockWindow.overnight, true);

  // Intersection: date + weekday + clock all required when supplied
  const sched = compileCalendarSchedule({
    dateText: '03月-15日',
    weekdayText: '星期一',
    clockText: '[13:00, 14:00]'
  });
  assert.equal(sched.valid, true);
  assert.equal(evaluateCalendarSchedule(sched, { time: parseWorldTime('复兴纪元488年-03月-15日-星期一-13:15'), timeProvisional: false }), true);
  assert.equal(evaluateCalendarSchedule(sched, { time: parseWorldTime('复兴纪元488年-03月-15日-星期二-13:15'), timeProvisional: false }), false);
  assert.equal(evaluateCalendarSchedule(sched, { time: parseWorldTime('复兴纪元488年-03月-15日-星期一-15:00'), timeProvisional: false }), false);
  assert.equal(evaluateCalendarSchedule(sched, { time: parseWorldTime('复兴纪元488年-03月-15日-星期一-13:15'), timeProvisional: true }), false);

  // Day-31 clamping separation: fixed 3月30日 must NOT re-trigger on 3月31日, whereas month 3月 matches both
  const fixed30 = compileCalendarSchedule({ dateText: '3月30日' });
  const month3 = compileCalendarSchedule({ dateText: '3月' });
  const t30 = { time: parseWorldTime('复兴纪元488年3月30日 12:00'), timeProvisional: false };
  const t31 = { time: parseWorldTime('复兴纪元488年3月31日 12:00'), timeProvisional: false };
  assert.equal(evaluateCalendarSchedule(fixed30, t30), true);
  assert.equal(evaluateCalendarSchedule(fixed30, t31), false);
  assert.equal(evaluateCalendarSchedule(month3, t31), true);

  // Invalid date / mixed syntax / invalid clock fail explicitly
  assert.equal(parseCalendarAppearDateExpr('3月31日').valid, false);
  assert.equal(parseCalendarAppearDateExpr('13月1日').valid, false);
  assert.equal(parseCalendarAppearDateExpr('3月1日[14:00, 16:00]').valid, false);
  assert.equal(parseCalendarClockWindow('[25:00, 26:00]').valid, false);
});

test('natural YAML compiles time-only clock windows without UNKNOWN_ENUM_VALUE and rejects invalid dates with diagnostics', () => {
  const validYaml = [
    '午后钟鸣:',
    '  现象分类: 良性',
    '  现象烈度: 轻度',
    '  适用大区: 全大陆',
    '  景象: 远塔钟声在午后回荡。',
    '  叙事钩子: 街巷行人驻足聆听。',
    '  环境条件:',
    '    出现日期: 3月1日、6月1日、9月1日、12月1日',
    '    星期:',
    '      - 星期一',
    '      - 星期五',
    '    时刻: [14:00, 16:00]',
    '  抽选调度:',
    '    现象组: 季首钟鸣'
  ].join('\n');

  const compiled = compileXsmNaturalYaml(validYaml, 'phenology', getEffectiveGeo());
  assert.equal(compiled.hasErrors, false, JSON.stringify(compiled.diagnostics));
  assert.equal(compiled.patch.appearDateText, '3月1日、6月1日、9月1日、12月1日');
  assert.equal(compiled.patch.appearClockText, '[14:00, 16:00]');
  assert.equal(compiled.patch.phenologyGroup, '季首钟鸣');

  const overnightYaml = [
    '子夜守灯:',
    '  现象分类: 中性',
    '  现象烈度: 轻度',
    '  适用大区: 全大陆',
    '  景象: 街灯在子夜泛青。',
    '  环境条件:',
    '    时刻: [23:00, 02:00]'
  ].join('\n');
  const compiledOvernight = compileXsmNaturalYaml(overnightYaml, 'phenology', getEffectiveGeo());
  assert.equal(compiledOvernight.hasErrors, false, JSON.stringify(compiledOvernight.diagnostics));
  const [entryOvernight] = parsePhenomenaEntries([{ comment: '[DLC][现象][子夜守灯]', content: overnightYaml }]);
  assert.equal(entryOvernight.rule.timeOnly, true);
  assert.equal(entryOvernight.rule.appearTime.valid, true);
  assert.equal(entryOvernight.rule.appearTime.clockWindow.overnight, true);

  // Invalid date blocks save in authoring studio and fails closed in parser
  const badCard = [
    '错误日期测试:',
    '  现象分类: 良性',
    '  现象烈度: 轻度',
    '  适用大区: 全大陆',
    '  出现日期: 3月31日',
    '  景象: 测试。'
  ].join('\n');
  const [badEntry] = parsePhenomenaEntries([{ comment: '[DLC][现象][错误日期测试]', content: badCard }]);
  assert.equal(badEntry.rule.appearTime.valid, false);
  assert.ok(Array.isArray(badEntry.diagnostics) && badEntry.diagnostics.some(d => d.severity === 'error'));
  const authoring = createAuthoringRegistry({}, () => {}, () => computeWorldWeather({ worldTime: '复兴纪元488年3月15日 14:30', worldLocation: '奥古斯提姆帝国·王都' }));
  const preview = authoring.previewEntry('phenology', { name: '错误日期测试', comment: '[DLC][现象][错误日期测试]', content: badCard });
  assert.equal(preview.canSave, false);
  assert.ok(preview.diagnostics.some(d => d.severity === 'error'));
});

test('timeOnly phenology is exempt from implicit good/bad nature/storm/safety gates and sandbox handles timeProvisional', () => {
  const goodTimeCard = [
    '午后祷钟:',
    '  现象分类: 良性',
    '  现象烈度: 轻度',
    '  适用大区: 全大陆',
    '  时刻: [14:00, 16:00]',
    '  景象: 钟声穿透乌云。'
  ].join('\n');
  const badTimeCard = [
    '子夜寒潮警钟:',
    '  现象分类: 恶性',
    '  现象烈度: 轻度',
    '  适用大区: 全大陆',
    '  时刻: [23:00, 02:00]',
    '  景象: 寒风吹响铁铃。'
  ].join('\n');

  const [goodEntry, badEntry] = parsePhenomenaEntries([
    { comment: '[DLC][现象][午后祷钟]', content: goodTimeCard },
    { comment: '[DLC][现象][子夜寒潮警钟]', content: badTimeCard }
  ]);
  assert.equal(goodEntry.rule.timeOnly, true);
  assert.equal(badEntry.rule.timeOnly, true);

  const stormSnap = computeWorldWeather({ worldTime: '复兴纪元488年3月15日 14:30', worldLocation: '奥古斯提姆帝国·荒野' });
  const stormSite = readSite({
    ...stormSnap,
    environment: {
      ...stormSnap.environment,
      weather: { kind: 'storm', icon: 'rain' },
      hasDisaster: true,
      axes: { ...stormSnap.environment.axes, intensity: 92, safety: 15 },
      timeProvisional: false
    }
  });
  const goodEval = evaluatePhenomenaRule(goodEntry, stormSite, { heat: 10, cold: 10, drought: 10, mana: 10, imbalance: 95 });
  assert.equal(goodEval.siteMatches, true);
  assert.equal(goodEval.active, true);

  const calmNightSnap = computeWorldWeather({ worldTime: '复兴纪元488年3月15日 01:00', worldLocation: '奥古斯提姆帝国·王都' });
  const calmNightSite = readSite({
    ...calmNightSnap,
    environment: {
      ...calmNightSnap.environment,
      axes: { ...calmNightSnap.environment.axes, safety: 95 },
      timeProvisional: false
    }
  });
  const badEval = evaluatePhenomenaRule(badEntry, calmNightSite, { heat: 10, cold: 10, drought: 10, mana: 10, imbalance: 5 });
  assert.equal(badEval.siteMatches, true);
  assert.equal(badEval.active, true);

  // Sandbox evaluateDraftLive under timeProvisional: true
  const provisionalSnap = {
    ...computeWorldWeather({ worldTime: '复兴纪元488年3月15日 14:30', worldLocation: '奥古斯提姆帝国·王都' }),
    timeProvisional: true
  };
  provisionalSnap.environment = { ...provisionalSnap.environment, timeProvisional: true };
  const authoring = createAuthoringRegistry({}, () => {}, () => provisionalSnap);
  const liveSandbox = authoring.evaluateDraftLive('phenology', { name: '午后祷钟', comment: '[DLC][现象][午后祷钟]', content: goodTimeCard });
  assert.equal(liveSandbox.sandboxTimeProvisional, true);
  assert.equal(liveSandbox.siteMatches, true);
  assert.equal(liveSandbox.active, true);

  const liveStrict = authoring.evaluateDraftLive('phenology', { name: '午后祷钟', comment: '[DLC][现象][午后祷钟]', content: goodTimeCard }, { respectTimeProvisional: true });
  assert.equal(liveStrict.siteMatches, false);
});

test('phenologyAuthoringAdapter preserves timeOnly flat cards without forcing 显现时机/关联趋势 and syncs three time fields + 现象组', () => {
  const flatTimeOnly = [
    '季首集市:',
    '  现象分类: 良性',
    '  现象烈度: 轻度',
    '  适用大区: 艾瑟兰德',
    '  适用子区: 适用大区全境',
    '  时令倾向: 全年',
    '  出现日期: 3月1日、6月1日、9月1日、12月1日',
    '  星期: 周六、周日',
    '  时刻: [09:00, 18:00]',
    '  现象组: 季首庆典',
    '  景象: 广场铺开各色商棚。',
    '  叙事钩子: 商队带来稀有香料。'
  ].join('\n');

  const authoring = createAuthoringRegistry({}, () => {}, () => computeWorldWeather({ worldTime: '复兴纪元488年3月1日-星期六-10:00', worldLocation: '奥古斯提姆帝国·王都' }));
  const [entry] = parsePhenomenaEntries([{ comment: '[DLC][现象][季首集市]', content: flatTimeOnly }]);
  const UI = {};
  const adapter = phenologyAuthoringCreateAdapter({
    getUI: () => UI,
    getOpts: () => ({
      api: {
        authoring,
        environment: { getEffectiveGeo: () => getEffectiveGeo() }
      }
    }),
    getDraft: () => UI.devPhenologyForm
  });

  const pf = adapter.applyEntryToDraft({ ...entry, comment: '[DLC][现象][季首集市]', content: flatTimeOnly });
  assert.equal(pf.slotLabel, '');
  assert.equal(pf.stage, '');
  assert.equal(pf.appearDateText, '3月1日、6月1日、9月1日、12月1日');
  assert.equal(pf.appearWeekdayText, '周六、周日');
  assert.equal(pf.appearClockText, '[09:00, 18:00]');
  assert.equal(pf.phenologyGroup, '季首庆典');

  const payload = adapter.buildPayload(pf, false);
  assert.equal(payload.fields['显现时机'], undefined);
  assert.equal(payload.fields['关联趋势'], undefined);
  assert.equal(payload.fields['出现日期'], '3月1日、6月1日、9月1日、12月1日');
  assert.equal(payload.fields['星期'], '周六、周日');
  assert.equal(payload.fields['时刻'], '[09:00, 18:00]');
  assert.equal(payload.fields['现象组'], '季首庆典');
});
