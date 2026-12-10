const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('../src/phenologyRuleEngine');
const { compileXsmNaturalYaml } = require('../src/xsmYamlCompiler');

const name = '浮光试验';
const parse = (content, raw = {}) => parsePhenomenaEntries([{ comment: `[DLC][现象][${name}]`, content, ...raw }])[0];
const block = rule => `<%# astaria-phenology-rules:v1\n${JSON.stringify(rule)}\n%>`;
const site = { view: { axes: { safety: 80, intensity: 0 }, time: { month: 8 } }, location: {}, tags: new Set() };
const evaluate = entry => evaluatePhenomenaRule(entry, site, { mana: 50 });
const card = '现象烈度: 极端剧烈\n显现时机: 魔力-低\n稀有权重: 0.2';

function wrapped(shell, fields) {
  return `旅人手记: 夜里曾见浮光。\n${shell}:\n${fields.map(field => `  ${field}`).join('\n')}`;
}

const classification = ['现象分类: 良性', '现象烈度: 极端剧烈', '现象归卷: 生态', '性质与神秘学定性: 微光', '景象: 水面有光。'];

test('W3 classification fills missing dossier values without overriding structured rules', () => {
  // The saved card can keep a different wrapper name than the current display title.
  const content = wrapped('旧名', classification);
  const entry = parse(content);
  assert.equal(entry.w3, true);
  assert.equal(entry.rule.valence, 'good');
  assert.equal(entry.rule.severity, 'extreme');
  assert.equal(entry.rule.volume, '生态');
  assert.deepEqual([entry.category, entry.severityLabel, entry.volume], ['良性', '极端剧烈', '生态']);
  assert.equal(evaluate(entry).baseWeight, 0.08);

  const overridden = parse(`${content}\n${block({ valence: 'bad', severity: 'trace', volume: '自然' })}`);
  assert.equal(overridden.rule.valence, 'bad');
  assert.equal(overridden.rule.volume, '自然');
  assert.equal(overridden.volume, '自然');
  assert.equal(evaluate(overridden).baseWeight, 1.25);
});

test('an unwrapped dossier supplies sibling UI fields and retains the note separately', () => {
  const entry = parse(wrapped(name, [...classification, '安全度: [78, 100]', '跨槽改写: 魔力·大幅抬升（持续5天）', '稀有权重: 0.05']));
  assert.equal(entry.travelerNote, '夜里曾见浮光。');
  assert.equal(entry.summary, '水面有光。');
  assert.match(entry.body, /^跨槽改写: 魔力·大幅抬升（持续5天）\n稀有权重: 0\.05$/m);
  assert.doesNotMatch(entry.body, /旅人手记|浮光试验:/);
  assert.deepEqual(entry.crossTickEffects, [{ axis: 'slot.mana', offset: 38, duration: 20 }]);
  assert.deepEqual(evaluate(entry).safetyGate, { value: 80, min: 78, max: 100, met: true });
  assert.equal(evaluate(entry).baseWeight, 0.05);

  const flat = '旅人手记: 夜里曾见浮光。\n现象烈度: 极轻度\n景象: 水面有光。';
  assert.equal(parse(flat).body, flat);
  assert.equal(evaluate(parse(flat)).baseWeight, 1.25);
});

test('phenology weight precedence is natural, explicit, raw, dossier, then severity', () => {
  const ejs = block({ baseWeight: '0.3' });
  const natural = '抽选调度:\n  稀有权重: 0.05';
  const xsm = compileXsmNaturalYaml(natural, 'phenology');
  assert.deepEqual(xsm.diagnostics, []);
  assert.equal(xsm.patch.weight, 0.05);
  assert.equal(xsm.sourceMap.weight.line, 2);
  const compiled = parse(`${card}\n${ejs}\n${natural}`, { weight: 0.4 });
  assert.equal(compiled.rule.weight, 0.05);
  assert.equal(evaluate(compiled).baseWeight, 0.05);
  assert.equal(evaluate(compiled).active, true);
  assert.doesNotMatch(compiled.body, /抽选调度/);
  assert.equal(evaluate(parse(`${card}\n环境条件: {允许结界内: 否}\n${ejs}`, { weight: 0.4 })).baseWeight, 0.3);
  assert.equal(evaluate(parse(`${card}\n环境条件: {允许结界内: 否}`, { weight: 0.4 })).baseWeight, 0.4);
  assert.equal(evaluate(parse(`${card}\n${block({ weight: 0.6, baseWeight: 0.3 })}`)).baseWeight, 0.6);
  assert.equal(evaluate(parse(`${card}\n${block({ weight: 0, baseWeight: 0.3 })}`)).baseWeight, 0.3);
  assert.equal(evaluate(parse(card)).baseWeight, 0.2);
  const invalid = parse(`现象烈度: 极端剧烈\n${block({ weight: -1, baseWeight: 'Infinity' })}`);
  assert.equal(invalid.rule.weight, undefined);
  assert.equal(invalid.rule.baseWeight, undefined);
  assert.equal(evaluate(invalid).baseWeight, 0.08);
});

test('the scheduling alias still fails closed for duplicate or invalid YAML weights', () => {
  for (const fields of ['稀有权重: -1', '稀有权重: 0.05\n  基础权重: 0.2']) {
    const result = parse(`${card}\n抽选调度:\n  ${fields}`);
    assert.equal(result.xsmRuleError, true);
    assert.equal(evaluate(result).active, false);
  }
});

test('evaluation accepts runtime rule.baseWeight before entry weight and applies seasonal preference once', () => {
  const entry = parse(card);
  const runtime = { ...entry, weight: 0.6, rule: { ...entry.rule, weight: 0, baseWeight: '0.25', preferredMonths: [8] } };
  assert.equal(evaluate(runtime).baseWeight, 0.375);
  assert.equal(evaluate({ ...runtime, rule: { ...runtime.rule, baseWeight: -1 } }).baseWeight, 0.6 * 1.5);
});
