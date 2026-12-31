const { test } = require('node:test');
const assert = require('node:assert/strict');
const { worldbookDlcTitle, readWorldbookRowTitle, loreScannerAliases } = require('../src/lorePack');
const { extractEntryVersion, inspectWorldbookCompatibility } = require('../src/versioning');
const { parseLoreEntries, classifyWorldbookEntry } = require('../src/loreScanner');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { parseCreatureEntries } = require('../src/creatures');
const { syncOccultWorldbooks } = require('../src/bridge');
const { readWorldbookEnvironmentText } = require('../src/environmentTextConfig');
const { createManifestDomain, readDomainManifests } = require('../src/authoringRegistry');

const plant = '[DLC][植物][测试株]';
const occult = '[WS][DLC][神秘学][总则]';

test('workshop version tags do not mask overview versions or participate in conflict checks', () => {
  const overview = { comment: '[WS][1.0.0][DLC][世界][世界总览] v2.0.0' };
  const herb = { comment: '工坊备注', name: '[WS][1.0.0][DLC][植物][月光草]' };
  assert.equal(extractEntryVersion(overview).raw, '2.0.0');
  assert.equal(extractEntryVersion(herb), null);
  const rows = [overview, herb, { comment: '参考 [DLC][天气][生之雨] v1.6.0' },
    { comment: '说明 [DLC][天气][世界天象总览] v1.5.0' }];
  const info = inspectWorldbookCompatibility(rows);
  assert.equal(info.status, 'matched');
  assert.equal(info.enabledLoreCount, 1);
  assert.equal(info.installedWorldbook, '2.0.0');
  assert.equal(inspectWorldbookCompatibility([...rows, { ...herb, content: '// @version v1.0.0' }]).status, 'wb_conflict');
});

test('first DLC field wins; horizontal spaces work, malformed prefixes and cross-line references stay inert', () => {
  const name = `[WS]　[工坊]\u00a0${plant}`;
  assert.equal(worldbookDlcTitle(name), plant);
  assert.equal(readWorldbookRowTitle({ comment: '备注', name }), name);
  assert.equal(readWorldbookRowTitle({ comment: occult, name }), occult);
  assert.equal(readWorldbookRowTitle({ comment: '  ', name: ' 短名 ' }), '短名');
  assert.equal(worldbookDlcTitle(`${name}${occult}`), plant + occult);
  for (const prefix of ['[WS]\n', '[WS] 参考 ', '[]', '[WS', '【WS】']) {
    assert.equal(worldbookDlcTitle(prefix + plant), prefix + plant);
  }
  assert.deepEqual(loreScannerAliases({ key: ['[ws][dlc][天气][生之雨]', '[WS]　[ＤＬＣ][材料][石]', '可用别名'] }, '测试株'), ['可用别名']);
});

test('weather, phenology and classification reject quoted titles without losing name-only or legacy rows', () => {
  const quote = '引用 [DLC][天气][生之雨] 与 [DLC][现象][霜叶初凝]';
  const rows = [occult, '[WS][DLC][其他][说明]', '说明：'].map(prefix => ({ comment: prefix + quote, content: '说明' }));
  assert.deepEqual(parseLoreEntries(rows).all, []);
  assert.deepEqual(parsePhenomenaEntries(rows), []);
  assert.equal(classifyWorldbookEntry(rows[2]), null);
  const row = { comment: '备注', name: '[WS]　[DLC][天气][雨露]', content: '景象: 雨露' };
  const weather = parseLoreEntries([row]);
  assert.deepEqual(weather.all.map(e => e.name), ['雨露']);
  assert.deepEqual(weather.sourceList, [row]);
  assert.deepEqual(parsePhenomenaEntries(['[WS][DLC][物候][早霜]', '[现象][旧霜]'].map(name => ({ name, content: '景象: 霜' }))).map(e => e.name), ['早霜', '旧霜']);
});

test('workshop illustration book retains 111 enabled monsters and the disabled event; no foreign DLC bait', () => {
  const rows = Object.values(require('../docs/命定拓展-魔兽拓展_已配图.json').entries);
  const book = rows.map(r => ({ ...r, comment: `[WS] [工坊] ${r.comment}` }));
  const entries = parseCreatureEntries([...book, { comment: '[WS][DLC][材料][魔物] 诱饵', content: '核心定义: 不属于魔物' }]);
  assert.deepEqual(entries.filter(e => e.disabled).map(e => e.name), ['潮陆裂天·本体']);
  assert.equal(entries.filter(e => !e.disabled).length, 111);
  assert.deepEqual(entries.map(e => e.name), parseCreatureEntries(rows).map(e => e.name));
  assert.ok(!entries.some(e => e.name === '诱饵'));
});

test('legacy event and both expansion spellings allow workshop spaces but stop at the first DLC tag', () => {
  const entries = parseCreatureEntries(['[事件][潮陆裂天][<神兽拓展IV]本体', '[扩展][魔兽拓展]甲兽', '[拓展][魔兽拓展II]乙兽',
    '[材料][魔物] 诱饵', '[其他][DLC][魔物][伪装]'].map(s => ({ name: `[WS] [DLC]${s}`, content: '核心定义: 样例' })));
  assert.deepEqual(entries.map(e => e.name).sort(), ['潮陆裂天·本体', '甲兽', '乙兽'].sort());
  assert.equal(entries.find(e => e.name === '潮陆裂天·本体').disabled, true);
});

test('occult management honors name behind blank or note comment, but never a conflicting DLC field', async () => {
  let rows = ['  ', '工坊备注', plant].map((comment, uid) => ({ uid, comment, name: occult, disable: true }));
  const host = { getWorldbookNames: () => ['书'], getWorldbook: () => rows, createOrReplaceWorldbook: (_, data) => { rows = data; } };
  assert.equal((await syncOccultWorldbooks(host, true)).entries, 2);
  assert.deepEqual(rows.map(r => r.disable), [false, false, true]);
  assert.deepEqual((await syncOccultWorldbooks(host, true)).changedBooks, []);
  assert.equal((await syncOccultWorldbooks(host, false)).entries, 2);
  assert.deepEqual(rows.map(r => r.disable), [true, true, true]);
});

test('single sanctuary name excludes workshop tags and separating whitespace', () => {
  const { sanctuary } = readWorldbookEnvironmentText([{ comment: '[WS] [白石修道院]', content: '庇护规则: 风雨不侵' }]);
  assert.equal(sanctuary.sanctuaries['白石修道院']?.weatherPrompt, '风雨不侵');
});

const manifest = { id: 'custom_herbs', label: '药草', entryPrefix: '[DLC][草药]', fields: [] };
const definition = m => ({ uid: 0, name: `[WS][DLC][系统定义][${m.label}]`, content: `<%# astaria-domain-manifest:v1\n${JSON.stringify(m)}\n%>` });
const herb = { uid: 1, name: '[WS][DLC][草药][青叶] v1.0', content: '外观: 绿色' };

test('manifest selection respects the domain prefix and trims workshop tags and versions from custom names', () => {
  const other = definition({ ...manifest, id: 'custom_other', label: '其他', entryPrefix: '[DLC][其他]' });
  const entries = [other, definition(manifest), herb, { comment: '[WS][DLC][其他][说明]' }, { comment: '[WS][DLC][天气][云瀑]' }];
  const definitions = readDomainManifests(entries);
  assert.equal(definitions.has('custom_unknown'), false);
  const domain = createManifestDomain(definitions.get(manifest.id));
  assert.deepEqual(domain.worldbook.parseEntries(entries).map(row => row.name), ['青叶']);
  assert.equal(readDomainManifests([definition({ ...manifest, entryPrefix: '[DLC][草' })]).size, 0);
});
