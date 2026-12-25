'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compileXsmNaturalYaml, serializeXsmNaturalYaml } = require('../src/xsmYamlCompiler');
const { readAstariaRuleBlock } = require('../src/weatherRuleEngine');
const { parseLoreEntries } = require('../src/loreScanner');
const { computeWorldWeather } = require('../src/engine');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('../src/phenologyRuleEngine');
const { readSite, evaluatePhenology, createPhenologyDomain } = require('../src/phenology');
const { domainFrozenDto } = require('../src/domainRegistry');

const card = (kind, name, content) => ({ comment: `[DLC][${kind}][${name}]`, content });
const pheno = rule => parsePhenomenaEntries([card('现象', '镜中潮', `刷新模式: 条件必现\n景象: 泛起涟漪。\n${rule}`)])[0];
const matches = (site, rule) => evaluatePhenomenaRule(pheno(rule), site, {}).active;
const weather = rows => computeWorldWeather({
  seed: 'stable-sky', worldTime: '复兴纪元489年-6月-8日-星期三-18:00', worldLocation: '风语草原',
  loreCatalog: domainFrozenDto(parseLoreEntries(rows))
});
const prerequisite = card('天气', '新光', '编号: 002\n外号: 旧光\n天象层级: 大区\n刷新模式: 仅图鉴\n景象: 天光。');
const priority = ref => card('天气', '折光', `编号: W01
外号: 旧折光、002
天象层级: 大区
景象: 天色泛白。
抽选调度:
  优先检定:
    顺序: 1
    基础概率: 1
    要求启用条目: ${ref}`);

test('natural sky gates preserve lexical IDs in scalars, flow and block lists, and round-trip the old name: IR', () => {
  const content = `环境条件:
  前置天气: 晴朗
  前置天象:
    - 002
    - weather:003#旧名
    - "weather:004#备忘"
  互斥天象: [005#过期, weather:006, 旧光]`;
  const compiled = compileXsmNaturalYaml(content, 'phenology');
  assert.deepEqual(compiled.diagnostics, []);
  assert.deepEqual(compiled.patch.conditions, {
    weatherGroups: [['clear'], ['name:002', 'name:weather:003', 'name:weather:004']],
    excludeWeatherNames: ['005', 'weather:006', '旧光']
  });
  assert.equal(compiled.sourceMap['conditions.weatherGroups'].line, 3);
  const saved = serializeXsmNaturalYaml('phenology', { content, rule: compiled.patch });
  assert.deepEqual(saved.diagnostics, []);
  assert.deepEqual(compileXsmNaturalYaml(saved.content, 'phenology').patch, compiled.patch);
  const conflict = compileXsmNaturalYaml('环境条件: {前置天象: 002#旧, 互斥天象: weather:002#新}', 'phenology');
  assert.ok(conflict.diagnostics.some(d => d.code === 'CONTRADICTORY_GATES'));
  const step = compileXsmNaturalYaml(priority('002').content, 'weather').patch.pool.priorityStep;
  assert.deepEqual(step, { order: 1, baseOdds: 1, requiresEnabled: '002' });
});

test('priority uses the whole catalog and never re-admits an unmet dependency by regular draw', () => {
  for (const ref of ['002', 'weather:002#早已改名', '新光', '旧光#备注']) {
    const snap = weather([priority(ref), prerequisite]);
    assert.equal(snap.currentRegion.special?.name, '折光', ref);
    assert.equal(snap.currentRegion.candidates.find(c => c.name === '折光').probability, 1);
  }
  for (const rows of [[priority('002'), { ...prerequisite, disable: true }], [priority('2#新光'), prerequisite], [priority('weather:909#新光'), prerequisite]]) {
    const snap = weather(rows);
    assert.equal(snap.currentRegion.special, null);
    assert.ok(!snap.currentRegion.candidates.some(c => c.name === '折光'));
  }
});

test('only the actual local sky can satisfy a phenomenon, including ID/alias collisions with inactive cards', () => {
  const snap = weather([priority('002#备忘'), prerequisite]);
  const site = readSite(snap);
  assert.deepEqual(site.signals.weatherNames, ['折光']);
  for (const ref of ['折光', '旧折光', 'W01#不匹配', 'weather:W01']) {
    assert.equal(matches(site, `环境条件: {前置天象: ${ref}}`), true, ref);
    assert.equal(matches(site, `环境条件: {互斥天象: ${ref}}`), false, ref);
  }
  assert.equal(matches(site, '前置天象: 002#折光'), false);
  assert.equal(matches(site, '互斥天象: 002#折光'), true);
  const entry = pheno('环境条件: {前置天象: [002, weather:W01#过期], 互斥天象: 099}');
  const result = evaluatePhenology(snap, [], null, { all: [entry] }, { pickRoll: 0 });
  assert.equal(result.picked?.name, '镜中潮');
  assert.doesNotMatch(result.picked.cue, /weather:|过期|前置天象/);
});

test('legacy rule blocks retain bare 002; local and global hits and name-only snapshots work', () => {
  const block = '<%# astaria-rules:v1\npool:\n  priorityStep: {order: 1, requiresEnabled: 002}\n%>';
  assert.deepEqual(readAstariaRuleBlock(block, 'rules', { strict: true }).pool.priorityStep, { order: 1, requiresEnabled: '002' });
  const hit = { name: '新光', entry: parseLoreEntries([prerequisite]).all[0] };
  const snapshot = weather([]);
  const site = readSite({ ...snapshot, localSurprise: hit, globalPhenomena: [{ name: '远光', code: '003', stableId: 'weather:003' }] });
  assert.equal(matches(site, '前置天象: 002'), true);
  assert.equal(matches(site, '前置天象: weather:003#无关'), true);
  assert.equal(matches(site, '互斥天象: 旧光'), false);
  const legacy = '<%# astaria-phenology-rules:v1\nconditions:\n  weatherGroups: [[name:002#备忘]]\n  excludeWeatherNames:\n    - 003\n%>';
  assert.equal(matches(site, legacy), false);
  const local = readSite({ ...snapshot, localSurprise: hit });
  assert.equal(matches(local, legacy), true);
  assert.equal(matches(local, '<%# astaria-phenology-rules:v1\nweatherGroups: [[002]]\nexcludeWeatherNames: [003]\n%>'), true);
  assert.equal(matches(local, '前置天象:\n  - 002#备忘：旧光'), true);
  assert.equal(matches(readSite({ ...snapshot, localSurprise: { name: '新光' } }), '前置天象: 新光'), true);
  assert.equal(matches({ ...site, signals: { weatherNames: ['新光'] } }, '互斥天象: 新光'), false);
});

test('loose, packed and pre-ID phenology cards keep identity independent of their old runtime id', () => {
  const body = `编号: 002
外号: 昔潮
旅人手记: 见闻。
镜中潮:
  现象分类: 中性
  关联趋势: 魔力·[0, 90]
  出现大区: 全大陆
  前置天象: weather:002#错名
  景象: 涟漪。`;
  const loose = card('现象', '镜中潮', body);
  const packed = card('总集', '现象', `=== ${loose.comment} ===\n${body}`);
  for (const row of [loose, packed]) {
    const [entry] = parsePhenomenaEntries([row]);
    assert.equal(entry.code, '002');
    assert.equal(entry.stableId, 'phenology:002');
    assert.equal(entry.legacyW3Id, entry.w3Id);
    assert.equal(entry.id, 'phenology:002');
    assert.notEqual(entry.id, entry.legacyW3Id);
    assert.deepEqual(entry.aliases, ['昔潮']);
    assert.deepEqual(entry.rule.conditions.weatherGroups, [['name:weather:002']]);
    assert.doesNotMatch(entry.body, /前置天象|错名/);
  }
  const raw = card('现象', '孤潮', '现象分类: 中性\n景象: 旧卡。');
  const [legacy] = parsePhenomenaEntries([raw]);
  assert.equal(legacy.stableId, 'phenology:name:孤潮');
  assert.equal(legacy.id, 'phenology:孤潮');
  assert.equal(domainFrozenDto(createPhenologyDomain().worldbook.parseEntries([raw]))[0].stableId, legacy.stableId);
});

test('real sky packs retain author numbering and load without rule errors', () => {
  const book = require('../worldbooks/世界的世界书.json');
  for (const [domain, rows] of [['weather', parseLoreEntries(book.entries).all], ['phenology', parsePhenomenaEntries(book)]]) {
    assert.ok(rows.some(e => e.code === '002'));
    for (const entry of rows) {
      assert.ok(entry.code, entry.name);
      assert.equal(entry.stableId, `${domain}:${entry.code}`);
      assert.ok(!entry.xsmRuleError && !entry.diagnostics?.some(d => d.severity === 'error'), entry.name);
    }
  }
});
