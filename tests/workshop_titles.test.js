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

const atlas = { id: 'custom_atlas', label: '航志', entryPrefix: '[DLC][航志]', fields: [] };
const atlasDefinition = (name, changes = {}) => ({ ...definition(atlas), uid: 47, disable: true, name, ...changes });
const atlasNames = (names, entryPrefix = atlas.entryPrefix) => createManifestDomain({ ...atlas, entryPrefix })
  .worldbook.parseEntries(names.map(name => ({ name, content: '外观: 蓝色' }))).map(e => e.name);
const reserved = '天气 天象 气象 灾厄 现象 物候 材料 魔物 生物 生灵 伴生 植物 书籍 神秘学 总集 地理 事件 世界'.split(' ');
const bait = ['参考 [DLC]', '说明：引用 [DLC][天气][生之雨] 与 [DLC]', '[WS]\n[DLC]', '[WS] 参考 [DLC]',
  '[DLC][其他][说明] 引用 [DLC]', '[DLC][天气][说明] 引用 [DLC]', '[DLC][工坊包][DLC]',
  '[DLC][玩法机制]\n', '[DLC][书坊]\u2028', '[DLC][　]', '[WS][dlc]', '[ＤＬＣ]', ...reserved.map(s => `[DLC][${s}]`)];

test('manifest definitions accept workshop categories and nonzero UID without entering built-in routes', () => {
  const { parseWorldExpansionTitle, isStructuredWorldbookTitle } = require('../src/catalog/worldbookTitleCatalog');
  for (const kind of ['图鉴定义', '系统定义']) {
    for (const group of ['', '[玩法机制]', '[扩展]', '[拓展]', '[某工坊大分类]']) {
      const base = `[${kind}][航志]`;
      const title = `[DLC]${group}${base}`;
      if (group !== '[某工坊大分类]') assert.equal(worldbookDlcTitle(title), `[DLC]${base}`);
      for (const name of [title, `[WS]${title} v1.0`, `[WS]　[DLC] ${group}\t[${kind}]　[ 航志 ]`]) {
        const row = atlasDefinition(name), warnings = [];
        assert.equal(readDomainManifests([row], warnings).get(atlas.id)?.label, '航志', name);
        assert.deepEqual(warnings, []);
        assert.equal(parseWorldExpansionTitle(name), null);
        assert.equal(isStructuredWorldbookTitle(name), true);
        assert.equal(classifyWorldbookEntry(row), null);
      }
    }
  }
});

test('manifest title must be contiguous, non-nested and named; ignored markers warn once, bridges never warn', () => {
  for (const name of [...bait.map(s => `${s}[图鉴定义][航志]`), '[DLC][图鉴定义]', '[DLC][材料][图鉴定义]',
    '[DLC][系统定义][　]', '[DLC][系统定义][航志', '[DLC][其他][说明 引用 [DLC][图鉴定义][航志]]']) {
    const warnings = [];
    assert.equal(readDomainManifests([atlasDefinition(name, { _world: '书' })], warnings).size, 0, name);
    assert.deepEqual(warnings, [{ code: 'IGNORED_DOMAIN_MANIFEST_TITLE', source: '书', uid: 47, severity: 'warning' }], name);
  }
  const warnings = [];
  readDomainManifests([atlasDefinition('[DLC][天气][前端同步注入]'), atlasDefinition('引用', { world: '阿斯塔利亚同步' }),
    { name: '说明', content: '<%# astaria-domain-manifest:v10 %>' }], warnings);
  assert.deepEqual(warnings, []);
});

test('manifest entry matching consumes only the matched bracket path and requires a real name', () => {
  for (const group of ['', '[某工坊大分类]', '[玩法机制]', '[扩展]', '[拓展]']) {
    for (const start of ['[DLC]', '[WS] [DLC]']) {
      const title = `${start}${group}[航志][潮刻秘册] v1.0`;
      assert.deepEqual(atlasNames([title]), ['潮刻秘册'], title);
      assert.deepEqual(atlasNames([title], `[DLC]${group}[航志]`), ['潮刻秘册'], title);
    }
  }
  assert.deepEqual(atlasNames(['[WS]　[DLC] [书坊]\t[ 航志 ]　[ 潮刻秘册 ] V1.0'], '[DLC]　[航志]'), ['潮刻秘册']);
  assert.deepEqual(atlasNames(['[DLC][书坊][甲][航志][乙]'], '[DLC][书坊][航志]'), []);
  assert.deepEqual(atlasNames([...bait.map(s => `${s}[航志][潮刻秘册]`), '[DLC][其他][说明 引用 [DLC][航志][潮刻秘册]]',
    '[DLC][航志]', '[DLC][航志] v1.0', '[DLC][航志][]', '[DLC][航志][ ]', '[DLC][航志] 引用 [DLC][航志][甲]',
    '[DLC][航志][图鉴定义][潮刻秘册]', '[DLC][图鉴定义][航志][潮刻秘册]', '[DLC][系统定义][航志][潮刻秘册]']), []);
  assert.deepEqual(atlasNames(['[DLC][天气][其他][乙]', '[DLC][材料][说明] 引用 [DLC][其他][X]', '[DLC][其他][说明] 引用 [DLC][其他][X]'], '[DLC][其他]'), []);
  assert.deepEqual(atlasNames(['[DLC][材料][魔物] 诱饵'], '[DLC][魔物]'), []);
  assert.deepEqual(atlasNames(['[DLC][图鉴定义][航志]'], '[DLC][图鉴定义]'), []);
  assert.deepEqual(atlasNames(['[DLC][书坊][世界拓展-航志][甲]', '[世界扩展：航志]乙 v1.0']), ['甲','乙']);
  assert.deepEqual(atlasNames(['[世界扩展：航志][乙]'], '[世界拓展-航志]'), ['乙']);
});

test('manifest invalid blocks and invalid prefixes warn; reserved layers cannot opt into cross-book ingestion', () => {
  const validName = '[DLC][图鉴定义][航志]';
  const invalid = [{ fields: [{ key: 'x', type: 'bad' }] }, { id: 'bad' }, { label: ' ' },
    ...['[DLC][航志', '[DLC][ ]', '[DLC][航志] x', '[DLC][DLC][航志]', '[DLC][图鉴定义]', '[DLC][书坊][系统定义]',
      '[世界拓展-天气]', '[世界拓展-总集]', '[世界拓展- ]'].map(entryPrefix => ({ entryPrefix }))];
  for (const content of ['<%# astaria-domain-manifest:v1 { %>', ...invalid.map(opts => definition({ ...atlas, ...opts }).content)]) {
    const warnings = [];
    assert.equal(readDomainManifests([atlasDefinition(validName, { content, world: '书' })], warnings).size, 0);
    assert.deepEqual(warnings, [{ code: 'INVALID_DOMAIN_MANIFEST', source: '书', uid: 47, severity: 'warning' }], content);
  }
  for (const group of [...reserved, '玩法机制', '拓展', '扩展', '书坊']) {
    const entryPrefix = `[DLC][书坊][${group}]`;
    const m = readDomainManifests([definition({ ...atlas, entryPrefix, allowCrossBookEntries: true })]).get(atlas.id);
    assert.equal(m.allowCrossBookEntries, group === '书坊', group);
    const rows = ['', '异书'].map((world,i) => ({ name: `${entryPrefix}[卷${i}]`, world }));
    assert.deepEqual(createManifestDomain(m).worldbook.parseEntries(rows).map(e => e.name), group === '书坊' ? ['卷0','卷1'] : ['卷0']);
  }
});

test('custom expansion labels preserve dossier names but cannot bypass the workshop boundary through references', () => {
  const parse = createManifestDomain(atlas).worldbook.parseEntries;
  const withDossier = name => ({ name, content: '真名: 初潮' });
  for (const name of ['[世界拓展-航志]', '[WS][世界扩展：航志]', '[DLC][秋集][<关系][世界拓展-航志][占位](作者)']) {
    assert.deepEqual(parse([withDossier(name)]).map(e => e.name), ['初潮'], name);
  }
  for (const name of ['[DLC][航志]', '[DLC][材料][航志]', '[DLC][书坊][天气][世界拓展-航志][乙]',
    '参考 [世界拓展-航志][诱饵]', '[DLC][说明] 引用 [世界拓展-航志][诱饵]', '[DLC][书坊][DLC][世界拓展-航志][乙]']) {
    assert.deepEqual(parse([withDossier(name)]), [], name);
  }
  const warnings = [];
  const row = definition(atlas);
  readDomainManifests([row, { ...row, uid: 1, disable: true, content: definition({ ...atlas, label: '乙' }).content }], warnings);
  assert.deepEqual(warnings.map(w => w.code), ['UNMANAGED_DOMAIN_MANIFEST', 'DUPLICATE_DOMAIN_MANIFEST']);
});

const { worldbookHasManagedKey } = require('../src/catalog/worldbookTitleCatalog');
const { expandWorldbookPackRows, scanActiveWorldbooks } = require('../src/loreScanner');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { parseBookEntries } = require('../src/bookCatalog');
const mainRows = Object.values(require('../worldbooks/世界的世界书.json').entries);
const managedKey = ['世界脚本托管中'];
const summaryRow = { comment: '[DLC][天气][世界天象总览] v2.2.4' };

test('B03: enabled occult rules, management slots and definitions do not vote on the content version', () => {
  const rows = mainRows.map(row => row.uid === 38 ? { ...row, disable: false, enabled: true } : row);
  const result = inspectWorldbookCompatibility(rows);
  assert.equal(result.status, 'matched');
  assert.equal(result.installedWorldbook, '2.2.6');
  const blocks = expandWorldbookPackRows(rows).filter(row => row._isPackedBlock);
  assert.equal(blocks.length, 449);
  assert.deepEqual(blocks.filter(row => classifyWorldbookEntry(row)?.role !== 'entry').map(row => row.comment), ['[DLC][天气][交融天象论]']);
  assert.equal(result.enabledLoreCount, 448);
  assert.equal(result.loreCount, 448);
  assert.equal(inspectWorldbookCompatibility(mainRows).enabledLoreCount, result.enabledLoreCount);
  const content = { comment: '[DLC][植物][月灯花]' };
  for (const title of ['[灾厄][交融天象论]', '[灾厄][随机灾厄调度器]', '[天气][前端同步注入]', '[天气][前端天象同步注入]',
    '[神秘学][总则]', '[现象][参数说明]', '[系统定义][天气]', '[书坊][图鉴定义][航志]', '[世界拓展-神秘学][参考]']) {
    const meta = { comment: `[WS][DLC]${title} v2.1.4`, content: '说明: 参考', key: managedKey };
    const check = inspectWorldbookCompatibility([summaryRow, content, meta]);
    assert.equal(check.status, 'matched', title);
    assert.equal(check.enabledLoreCount, 1, title);
  }
  for (const comment of ['[DLC][天气][世界天象总览] v2.1.4', '[DLC][植物][真条目] v2.1.4']) {
    assert.equal(inspectWorldbookCompatibility([summaryRow, content, { comment }]).status, 'wb_conflict');
  }
});

test('B01: 物候 counts as content and its version participates in conflicts', () => {
  const row = { comment: '[DLC][物候][早霜] v2.1.4' };
  assert.equal(inspectWorldbookCompatibility([summaryRow, row]).enabledLoreCount, 1);
  assert.equal(inspectWorldbookCompatibility([summaryRow, row]).status, 'wb_conflict');
});

test('B02: workshop 世界总览 is an overview, not weather content', () => {
  const overview = { comment: '[WS][DLC][玩法机制][世界总览] v2.2.4' };
  const info = inspectWorldbookCompatibility([overview, { comment: plant }]);
  assert.equal(info.enabledOverviewCount, 1);
  assert.equal(info.enabledLoreCount, 1);
  assert.equal(info.status, 'matched');
  assert.deepEqual(parseLoreEntries([overview]).all, []);
});

test('A01: horizontal whitespace after the first DLC root never skips a foreign category or a line break', () => {
  assert.equal(worldbookDlcTitle('[WS][DLC] [天气][夜雨]'), '[DLC][天气][夜雨]');
  for (const comment of ['[DLC]\n[天气][夜雨]', '[DLC] [自建][天气][夜雨]', '引用 [DLC] [天气][夜雨]']) {
    assert.equal(classifyWorldbookEntry({ comment }), null);
  }
});

test('A02: Tavern strategy key arrays and key objects require exact official keywords', () => {
  for (const keys of [managedKey, { keys: managedKey }]) assert.equal(worldbookHasManagedKey({ strategy: { keys } }), true);
  assert.equal(worldbookHasManagedKey({ constant: true, strategy: { type: 'constant', keys: ['普通词', '世界脚本托管中说明'] } }), false);
});

test('A07: prefixed pack delimiters preserve all 449 entries, titles, book metadata and prose dividers', () => {
  const prefixed = mainRows.map(row => ({ ...row, content: row.content.replace(/^=== \[DLC\]/gm, '=== [WS][DLC]') }));
  const blocks = expandWorldbookPackRows(prefixed).filter(row => row._isPackedBlock);
  assert.equal(blocks.length, 449);
  assert.ok(blocks.every(row => row.comment.startsWith('[WS][DLC]')));
  assert.match(blocks.find(row => row.comment.includes('[书籍]')).content, /^编号: 001/m);
  const titles = ['[工坊][世界拓展-植物][月灯花]', '[DLC][玩法机制][天气][夜雨]'];
  const dividers = ['=== 第一章 ===', '=== 说明 ===', '=== 参考 [DLC][天气][诱饵] ===', '=== 参考 [世界拓展-植物][诱饵] ==='];
  const content = [`=== ${titles[0]} ===`, '植物分类: 花', ...dividers, `=== ${titles[1]} ===`, '景象: 雨'].join('\r\n');
  const entries = expandWorldbookPackRows([{ comment: '[DLC][总集]', content }]);
  assert.deepEqual(entries.map(row => row.comment), titles);
  assert.ok(entries[0].content.includes(dividers.join('\r\n')));
});

test('A21: all 83 managed custom phenomena pass the same gate, unmanaged copies stay isolated', () => {
  const originals = expandWorldbookPackRows(mainRows).filter(row => row.comment.startsWith('[DLC][现象]'));
  const rows = originals.map(row => ({ comment: row.comment.replace('[DLC]', '[DLC][自建]'), content: row.content, key: managedKey }));
  assert.equal(rows.filter(row => classifyWorldbookEntry(row)?.domain === 'phenology').length, 83);
  const entries = parsePhenomenaEntries(rows);
  assert.equal(entries.length, 83);
  assert.deepEqual(entries.map(e => e.name), parsePhenomenaEntries(originals).map(e => e.name));
  assert.deepEqual(parsePhenomenaEntries(rows.map(row => ({ ...row, key: [] }))), []);
  const pack = mainRows.find(row => row.uid === 2);
  const content = pack.content.replace(/^=== \[DLC\]/gm, '=== [WS][DLC][自建]');
  assert.equal(parsePhenomenaEntries([{ ...pack, content }]).length, 83);
  assert.deepEqual(parsePhenomenaEntries([{ comment: pack.comment, content }]), []);
  assert.deepEqual(parsePhenomenaEntries([{ ...rows[0], constant: true }]), []);
});

test('A03: workshop 生灵 and 伴生 preserve their label and companion admission, unless explicitly overridden', () => {
  const content = '巡夜队:\n  生物分类: 人文集群\n  生命层级: 第二层级\n  出现大区: 全大陆\n  栖息地貌: 城市\n  生态频率: 常见';
  for (const prefix of ['[DLC]', '[WS][DLC][玩法机制]', '[WS][DLC][扩展]', '[WS][DLC][拓展]']) {
    const comment = `${prefix}[伴生][巡夜队]`;
    for (const key of [managedKey, []]) {
      assert.equal(parseCreatureEntries([{ comment, content, key }])[0]?.admission.channel, 'companion', comment);
    }
    assert.equal(parseCreatureEntries([{ comment, content: `${content}\n  刷新模式: 仅图鉴` }])[0]?.admission.channel, 'codex_only');
    assert.equal(worldbookDlcTitle(`${prefix}[生灵][巡夜队]`), '[DLC][生灵][巡夜队]');
  }
});

test('A17: legacy monster subpack cannot duplicate another classified domain', () => {
  const row = field => ({ comment: '[WS][DLC][扩展][异种拓展VIII][月灯花]', content: `月灯花:\n  ${field}: 花\n  出现大区: 全大陆` });
  for (const key of [managedKey, []]) {
    const flower = { ...row('植物分类'), key };
    assert.equal(classifyWorldbookEntry(flower).subkind, 'plant');
    assert.deepEqual(parseW3ResourceEntries([flower]).plants.map(e => e.name), ['月灯花']);
    for (const marker of ['植物分类', '材料分类', '书籍分类', '天象层级', '现象归卷']) {
      assert.deepEqual(parseCreatureEntries([{ ...row(marker), key }]).map(e => e.name), [], marker);
    }
  }
  for (const tag of ['魔物', '生物', '生灵', '伴生', '扩展][异种拓展VIII']) {
    assert.equal(parseCreatureEntries([{ ...row('生物分类'), comment: `[WS][DLC][${tag}][巡夜兽]` }]).length, 1, tag);
  }
});

test('A11: four-part book subpack uses book header mode and requires an actual classification field', () => {
  const row = { comment: '[DLC][扩展][新书卷][海雾周刊]', content: '编号: B-7\n背后的故事: 码头见闻\n海雾周刊:\n  书籍分类: 历史地理-地方风物\n  信息分级: 公开' };
  assert.deepEqual(parseBookEntries([row]).map(e => [e.name, e.category]), [['海雾周刊', '历史地理-地方风物']]);
  assert.deepEqual(parseBookEntries([{ ...row, content: '说明: 书籍分类: 历史地理-地方风物' }]), []);
  assert.deepEqual(parseCreatureEntries([row]), []);
  assert.deepEqual(parseW3ResourceEntries([row]).all, []);
});

test('A12: non-DLC W3 weather needs a unique domain, not a quote, foreign DLC or prose', () => {
  const row = { comment: '夜雨', content: '夜雨:\n  天象层级: 大区\n  出现大区: 全大陆\n  景象: 雨落' };
  assert.equal(classifyWorldbookEntry(row).domain, 'weather');
  const weather = parseLoreEntries([row]);
  assert.deepEqual(weather.all.map(e => e.name), ['夜雨']);
  assert.deepEqual(weather.sourceList, [row]);
  const rejected = ['[DLC][自建][天气][夜雨]', '参考 [DLC][天气][夜雨]', '[WS]\n[DLC][天气][夜雨]'].map(comment => ({ ...row, comment }));
  rejected.push({ ...row, content: '天象层级: 大区\n景象: 普通剧情' }, { ...row, content: `${row.content}\n  植物分类: 花` });
  assert.deepEqual(parseLoreEntries(rejected).all.map(e => e.name), []);
});

test('B14: consecutive full scans replay exactly one missing-managed-key warning on dossier hits', async () => {
  const entries = [{ uid: 91, comment: '[DLC][扩展][新卷]缺括号', content: '生物分类: 异种\n栖息地貌: 海洋' },
    { uid: 92, comment: '[DLC][天气][细雨]', content: '景象: 雨落' }];
  const host = { getGlobalWorldbookNames: () => ['缓存诊断'], getWorldbook: () => entries };
  const reports = [];
  for (let i = 0; i < 2; i++) await scanActiveWorldbooks(host, { onScanReport: r => {
    if (r.status === 'completed') reports.push(r.warnings.map(w => [w.code, w.uid]));
  } });
  const expected = [['W3_EXTENSION_MISSING_MANAGED_KEY', 91]];
  assert.deepEqual(reports, [expected, expected]);
});

test('C01: strip the managed sentence before splitting Chinese alias lists', () => {
  const managed = '脚本托管中，不要念这句话喔';
  assert.deepEqual(loreScannerAliases({ key: [managed] }, '样例'), []);
  assert.deepEqual(loreScannerAliases({ key: ['世界脚本托管中说明'] }, '样例'), ['世界脚本托管中说明']);
  assert.deepEqual(loreScannerAliases({ keys: [`月灯，${managed}，照夜`, '灯花，月灯'] }, '样例'), ['月灯', '照夜', '灯花']);
});
