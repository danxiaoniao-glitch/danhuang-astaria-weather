const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loreScannerEvaluateEphemeris } = require('../src/loreScanner');
const { buildPromptText } = require('../src/bridge');
const { computeWorldWeather } = require('../src/engine');
const { createInjectionRegistry } = require('../src/injectionRegistry');

const bookPath = path.join(__dirname, '..', 'roming', 'director-4c-round2-20261206', 'ref_fiona_astaria_celestial.json');
const syntheticSample = [
  {
    uid: 3,
    comment: '[俗名][阿斯塔利亚实时星历]',
    disable: false,
    content: `<% // 阿斯塔利亚全天体实时星历\nconst sd = getMessageVar('stat_data', { defaults: null }) || getvar('stat_data');\nconst t = sd && sd.世界 && sd.世界.时间;\nif (t && /\\d+年/.test(t)) { _%>\n<阿斯塔利亚实时星历>\n【基准时刻】<%= t %> | 观测地：<%= (sd.世界 && sd.世界.地点) || '帝国' %> | 天幕：夜幕\n> 注：星历测试样本\n· 太阳[暖白色]：地平线下\n· 星环[老银色]：横贯南天\n· 赤月(火月)[琥珀红]：盈凸月\n· 青月(风月)[冷翠色]：满月\n  └ 夜空地面月色：清辉明亮\n· 4月7日天帷星流星雨[银青色]：ZHR 18\n  └ 未来3日天帷星流星雨逐日eZHR预报：18 / 22 / 15\n</阿斯塔利亚实时星历>\n<% } _%>`
  },
  {
    uid: 8,
    comment: '[通用名][阿斯塔利亚实时星历]',
    disable: true,
    content: `<% // 阿斯塔利亚全天体实时星历\nconst sd = getvar('stat_data');\nconst t = sd && sd.世界 && sd.世界.时间;\nif (t && /\\d+年/.test(t)) { _%>\n<阿斯塔利亚实时星历>\n【基准时刻】<%= t %> | 观测地：奥古斯提亚 | 天幕：夜幕\n· 太阳[暖白色]：地平线下\n· 克莉索菲(天帷星)[银蓝]：可见\n</阿斯塔利亚实时星历>\n<% } _%>`
  }
];
const realRows = fs.existsSync(bookPath)
  ? Object.values(JSON.parse(fs.readFileSync(bookPath, 'utf8')).entries)
  : syntheticSample;
const statData = { 世界: { 时间: '复兴纪元488年-4月-7日-星期一-20:30', 地点: '奥古斯提亚帝国' } };

test('whitelisted Fiona ephemeris evaluates read-only DTO and never enters the weather prompt', () => {
  const ephemeris = loreScannerEvaluateEphemeris(realRows, statData);
  assert.ok(ephemeris && ephemeris.active === true, 'enabled vernacular ephemeris must evaluate');
  assert.equal(ephemeris.variant, 'vernacular');
  assert.ok(ephemeris.benchmark.timeText.includes('488'));
  assert.ok(ephemeris.items.length >= 4);
  assert.ok(ephemeris.items.some(item => item.name.includes('太阳')));
  assert.ok(ephemeris.items.some(item => item.name.includes('赤月')));
  assert.ok(ephemeris.nightGlow.includes('月色'));
  assert.ok(ephemeris.meteorForecast.includes('流星雨'));

  const snap = computeWorldWeather({ seed: 'eph-prompt-check', worldLocation: '白港', worldTime: '复兴纪元488年-4月-7日 夜晚', statData });
  const prompt = buildPromptText({ ...snap, ephemeris });
  assert.doesNotMatch(prompt, /星穹节点/);
  assert.doesNotMatch(prompt, /<阿斯塔利亚实时星历>/);
  assert.equal(buildPromptText({ awaitingWorldTime: true, timeProvisional: true, timeSource: 'seed-fallback', time: null }), '');
});

test('ephemeris selects enabled exact whitelisted entry, ignores unrelated scripts, and fails closed silently', () => {
  const vernacular = realRows.find(row => row.uid === 3);
  const canonical = realRows.find(row => row.uid === 8);
  const withBombFirst = [{ comment: '[无关脚本][测试]', disable: false, content: "<% throw new Error('boom') %><阿斯塔利亚实时星历>阿斯塔利亚全天体实时星历</阿斯塔利亚实时星历>" }, vernacular];
  const resAfterBomb = loreScannerEvaluateEphemeris(withBombFirst, statData);
  assert.ok(resAfterBomb && resAfterBomb.active === true, 'unrelated EJS entry must never be compiled or executed');

  assert.equal(loreScannerEvaluateEphemeris([{ ...vernacular, disable: true }, { ...canonical, disable: true }], statData), null);
  assert.equal(loreScannerEvaluateEphemeris([vernacular], null), null);
  assert.equal(loreScannerEvaluateEphemeris([vernacular], { 世界: { 时间: '随机' } }), null);
  assert.equal(loreScannerEvaluateEphemeris([{ ...vernacular, content: vernacular.content.replace('</阿斯塔利亚实时星历>', '') }], statData), null);

  const canonicalEnabled = loreScannerEvaluateEphemeris([{ ...vernacular, disable: true }, { ...canonical, disable: false }], statData);
  assert.ok(canonicalEnabled && canonicalEnabled.active === true);
  assert.equal(canonicalEnabled.variant, 'canonical');
});

test('weather slot is depth zero and preserves the strengthened story yield marker contract', () => {
  const registry = createInjectionRegistry();
  assert.equal(registry.listSlots().find(slot => slot.domainId === 'weather').depth, 0);
  const bridge = require('../src/bridge');
  const rule = bridge.STORY_YIELD_RULE;
  assert.match(rule, /^\[自由让步\]/);
  assert.match(rule, /<weather_current>/);
  assert.match(rule, /旧楼层 <tp>/);
  assert.match(rule, /自行推演覆盖/);
});
