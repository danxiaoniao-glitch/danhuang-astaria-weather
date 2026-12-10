const test = require('node:test');
const assert = require('node:assert/strict');
const { expandWorldbookPackRows, readLoreDossier, parseLoreEntries } = require('../src/loreScanner');
const { parseCreatureEntries } = require('../src/creatures');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('../src/phenologyRuleEngine');

const card = (label, header, fields) => `${label}: “目击记录。”\n${header}:\n${fields.map(f => `  ${f}`).join('\n')}`;
const pack = (domain, entries) => ({ comment: `[DLC][总集][${domain}]`, content: entries.map(([tag, name, body]) => `=== [DLC][${tag}][${name}] ===\n${body}`).join('\n') });
const tree = ['现象归卷: 生态', '现象分类: 良性', '现象烈度: 极端剧烈', '出现大区: 全大陆', '安全度: [78, 100]', '跨槽改写: 魔力·大幅抬升 + 生态失衡·大幅回落（持续5天）', '稀有权重: 0.05', '出现时段: 全天', '景象: 枝叶绽放'];
const fixtures = [
  ['天象', '天气', 'weather', '试验晨光', '自然天象-试验晨光', '学期汇报', ['天象层级: 自然', '出现大区: 全大陆', '景象: 远山泛白'], '景象', '远山泛白'],
  ['现象', '现象', 'phenology', '世界树盛放', '世界树盛放', '旅人手记', tree, '现象归卷', '生态'],
  ['生物', '魔物', 'creature', '试验水团', '试验水团', '舵手手记', ['生物分类: 元素生物-水元素', '出现大区: 全大陆', '生命层级: 第一层级', '外形: 浅蓝圆团', '能力:', '  净水: 吸附泥沙'], '外形', '浅蓝圆团'],
  ['植物', '植物', 'plant', '试验苔', '试验苔', '制药桌旁的日记', ['植物分类: 苔藓', '出现大区: 全大陆', '外观特征: 浅绿叶片'], '植物分类', '苔藓'],
  ['材料', '材料', 'material', '试验岩', '试验岩', '背后的故事', ['材料分类: 岩矿', '出现大区: 全大陆', '外观特征: 深褐色'], '材料分类', '岩矿'],
];

test('pack expansion preserves authored text; the shared dossier reader exposes all five domains', () => {
  const packs = fixtures.map(([volume, tag, , name, header, label, fields]) => pack(volume, [[tag, name, card(label, header, fields)]]));
  const virtual = expandWorldbookPackRows(packs);
  assert.equal(virtual.length, fixtures.length);
  fixtures.forEach(([, , domain, name, header, label, fields, key, value], i) => {
    assert.equal(virtual[i].content, card(label, header, fields));
    const d = readLoreDossier(virtual[i].content, domain, name);
    assert.equal(d.travelerNoteLabel, label); assert.equal(d.travelerNote, '“目击记录。”');
    assert.equal(d.fields[key], value); assert.equal(d.fields[header], undefined);
    assert.ok(d.recordList.some(record => record.key === key));
    if (domain === 'creature') assert.match(d.publicBody, /^能力:\n  净水: 吸附泥沙/m);
  });
  assert.equal(parseLoreEntries(packs).all[0].summary, '远山泛白');
  assert.equal(parseCreatureEntries(packs)[0].fields.外形, '浅蓝圆团');
  const resources = parseW3ResourceEntries(packs);
  assert.equal(resources.plants[0].fields.植物分类, '苔藓'); assert.equal(resources.materials[0].fields.材料分类, '岩矿');
  assert.equal(parsePhenomenaEntries(packs)[0].volume, '生态');
});

test('pack phenomena restore safety, separate detail fields, and authored/default roll weights', () => {
  const rows = parsePhenomenaEntries([pack('现象', [
    ['现象', '世界树盛放', card('旅人手记', '世界树盛放', tree)],
    ['现象', '小动物打架', card('客观记录', '小动物打架', ['现象分类: 中性', '现象烈度: 极轻度'])],
    ['现象', '冰川消融', card('向导手记', '冰川消融', ['现象分类: 恶性', '现象烈度: 极端剧烈', '稀有权重: 0.2'])],
  ])]);
  const site = { location: {}, view: { axes: { safety: 85 }, time: { month: 1 } } };
  assert.deepEqual(rows.map(e => [e.categoryLabel, e.severityLabel, evaluatePhenomenaRule(e, site, {}).baseWeight]), [
    ['良性', '极端剧烈', 0.05], ['中性', '极轻度', 1.25], ['恶性', '极端剧烈', 0.2],
  ]);
  assert.deepEqual([rows[0].rule.safetyMin, rows[0].rule.safetyMax], [78, 100]);
  assert.equal(rows[0].crossTickEffects.length, 2);
  assert.match(rows[0].body, /^跨槽改写: [^\n]+\n稀有权重: 0\.05$/m);
});

test('regular fields, sole shell, and stripped natural rule blocks do not turn into a preface shell', () => {
  const flat = readLoreDossier('能力:\n  净水: 清除杂质\n外形: 水团', 'creature', '试验水团');
  assert.equal(flat.fields.能力, '净水: 清除杂质');
  assert.equal(readLoreDossier('试验水团:\n  外形: 水团', 'creature', '试验水团').fields.外形, '水团');
  const natural = readLoreDossier('旅人手记: 一句手记\n抽选调度:\n  稀有权重: 0.05\n景象: 七色虹光', 'phenology', '试验现象');
  assert.equal(natural.fields.景象, '七色虹光'); assert.doesNotMatch(natural.publicBody, /抽选调度|稀有权重/);
});
