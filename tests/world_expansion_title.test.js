const test = require('node:test');
const assert = require('node:assert/strict');
const { parseWorldExpansionTitle, worldbookDlcTitle, readWorldbookRowTitle } = require('../src/catalog/worldbookTitleCatalog');
const { classifyWorldbookEntry, expandWorldbookPackRows, parseLoreEntries } = require('../src/loreScanner');
const { parseCreatureEntries } = require('../src/creatures');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { createManifestDomain } = require('../src/authoringRegistry');
const shell = '[DLC][内容扩展/种族生态][秋集][<前置包]';
const row = (kind, content = '真名: 月灯') => ({ comment: `${shell}[世界拓展-${kind}][!关系][占位](作者)`, content });

test('原生分类与管理槽优先，跨协议不吞作者分组，不按未知域正文误捞', () => {
  for (const [kinds, domain] of [['天气 天象 灾厄 气象','weather'],['现象 物候','phenology'],['魔物 生物 生灵 伴生 植物','creature'],['神秘学 材料','material'],['书籍','book']]) {
    for (const k of kinds.split(' ')) {
      const raw = row(k);
      assert.equal(worldbookDlcTitle(raw.comment), raw.comment);
      assert.equal(readWorldbookRowTitle({ comment:'普通', name:raw.comment }), raw.comment);
      assert.equal(classifyWorldbookEntry(raw).domain, domain);
      assert.equal(classifyWorldbookEntry(raw).name, '月灯');
    }
  }
  assert.equal(parseWorldExpansionTitle('[世界扩展：生灵]灯蛾 v2.0.0(作者)').name, '灯蛾');
  assert.equal(classifyWorldbookEntry(row('未知','植物分类: 花')), null);
  assert.equal(classifyWorldbookEntry({comment:'[DLC][材料][石][世界拓展-生物]'}).domain, 'material');
  assert.equal(classifyWorldbookEntry({comment:'[世界拓展-天气][前端同步注入]'}),null);
});

test('总集、天象清单、现象和伴生实体以及显式自定义目录走真实解析器', () => {
  const pack = { comment:'[世界拓展-总集]',content:'=== [世界扩展-伴生][甲] ===\n巡夜队:\n  生物分类: 人文集群\n  生命层级: 第二层级\n=== [世界拓展-天气][乙] ===\n夜雾:\n  天象层级: 基础天象\n  景象: 茫茫' };
  assert.equal(expandWorldbookPackRows([pack]).length, 2);
  const [c] = parseCreatureEntries([pack]);
  assert.equal(c.name,'巡夜队');
  assert.equal(c.admission.channel,'companion');
  assert.equal(parseLoreEntries([pack]).sourceList.length,1);
  assert.equal(parsePhenomenaEntries([row('物候','萤火:\n  现象分类: 自然')])[0].name,'萤火');
  const d = createManifestDomain({id:'custom_mist',label:'异闻',entryPrefix:'[世界拓展-异闻]',fields:[]});
  assert.equal(d.worldbook.parseEntries([row('异闻')])[0].name,'月灯');
});
