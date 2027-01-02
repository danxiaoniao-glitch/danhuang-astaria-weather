const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchAndRunCdnBundle } = require('../src/cdnUpdater');
const { scanActiveWorldbooks, parseLoreEntries, w3ReadDossier, w3ReadEntity } = require('../src/loreScanner');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION, inspectWorldbookCompatibility, evaluateUpdateState } = require('../src/versioning');
const worldbook = Object.values(require('../worldbooks/世界的世界书.json').entries);

// Compact excerpts from the v2.0.0 loose-row export (85f25bf3), before 5-in-1
// assigned virtual UIDs and renamed 罐装小侍. Pin these original UIDs and shapes.
const dossierCases = [
  [0, '材料', '沙之魔晶', '材料分类', '特性与用途', [
    '  材料分类: 矿物-天然属性魔晶',
    '  品质与层级: 优良至稀有（对应第二层级至第三层级）',
    '  出现地貌: 沙漠',
    '  特性与用途:',
    '    魔力来源与饰品: 增幅火属性、光属性与土属性塑能法术',
    '    炼金与耐热锻造: 烧制特种耐热陶瓷'
  ]],
  [59, '植物', '亮闪闪幻菌', '植物分类', '特性与用途', [
    '  植物分类: 魔法真菌-致幻发光蕈群',
    '  品质与层级: 优良至稀有（对应第二层级至第三层级）',
    '  出现大区: 悲鸣沼泽',
    '  出现子区: 无尽树海北部、无尽树海中部、冬帷与沉眠之地',
    '  出现城市/区域: 迷雾村',
    '  出现地貌: 森林、沼泽',
    '  时令: -4月、-5月、-6月、-7月、-8月',
    '  特性与用途:',
    '    致幻与麻醉炼金: 炼金主材',
    '    幻象与夜光调墨: 魔纹墨水原料'
  ]],
  [50, '魔物', '罐装小侍', '生物分类', '能力', [
    '  生物分类: 魔造使魔-炼金魔宠',
    '  生命层级: 第一层级至第二层级',
    '  生态频率: 奇珍',
    '  作息偏好: 昼行',
    '  出现城市/区域: 艾瑟嘉德、白石镇、时钟塔城、翠庭城、林歌城、雾晶港',
    '  栖息地貌: 城镇、工坊',
    '  三维偏好:',
    '    生境安全: [72, 100]',
    '    魔力浓度: [42, 94]',
    '    气候剧烈: [0, 24]',
    '  能力:',
    '    罐中魔力制药: 冷萃草药',
    '    草药辨识: 识别药性'
  ]]
].map(([uid, domain, name, field, nestedField, body]) => {
  const preamble = ['背后的故事：“旧版档案。”', `${name}:`];
  const original = { uid, comment: `[DLC][${domain}][${name}]`, content: [...preamble, ...body].join('\n') };
  const malformed = { ...original, content: [...preamble, `  ${body[0]}`, ...body.slice(1)].join('\n') };
  return { uid, name, field, nestedField, original, malformed };
});

for (const { uid, name, field, nestedField, original, malformed } of dossierCases) {
  test(`dossier ${uid} recovers the first over-indented ${field} and preserves its nested fields`, () => {
    const canonical = w3ReadDossier(original);
    const repaired = w3ReadDossier(malformed);
    assert.equal(canonical.w3, true);
    assert.equal(repaired.w3, true);
    assert.deepEqual(canonical.warnings, []);
    assert.deepEqual(repaired.fields, canonical.fields);
    assert.equal(canonical.records[nestedField].children.length, 2);
    assert.deepEqual(repaired.records[nestedField], canonical.records[nestedField]);
    assert.equal(repaired.records[field].line, canonical.records[field].line);
    assert.equal(repaired.warnings.length, 1);
    assert.deepEqual(repaired.warnings.map(({ code, uid, name, line, firstIndent, adoptedIndent }) =>
      ({ code, uid, name, line, firstIndent, adoptedIndent })), [{
      code: 'W3_DOSSIER_INDENT_RECOVERED', uid, name, line: canonical.records[field].line,
      firstIndent: 4, adoptedIndent: 2
    }]);
    assert.equal(w3ReadEntity(malformed)?.name, name);
  });
}

test('mounted-worldbook scan reports the three recovered entries and ingests them into their production catalogs', async () => {
  const rows = dossierCases.map(({ malformed }) => malformed);
  const book = '阿斯塔利亚 · 世界（v2.0.0 散装夹具）';
  // Mount the complete current pack separately: the fixtures must neither
  // replace packed rows nor share source identities with them.
  const packedBook = '阿斯塔利亚 · 世界';
  const before = JSON.stringify([rows, worldbook]);
  const registry = createDomainRegistry();
  for (const spec of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(createPhenologyExtensions()), createMaterialDomain()]) {
    registry.registerDomain(spec);
  }
  const reports = [];
  await scanActiveWorldbooks({ getGlobalWorldbookNames: () => [book, packedBook],
    getWorldbook: name => name === book ? rows : worldbook },
    report => reports.push(report), all => {
      registry.ingest(all);
      return parseLoreEntries(all);
    });
  assert.equal(JSON.stringify([rows, worldbook]), before);
  const monsters = registry.getCatalog('creature').all;
  const { plants, materials } = registry.getCatalog('material');
  assert.equal(monsters.find(row => row.sourceKey === JSON.stringify([book, 50]))?.admission.channel, 'companion');
  assert.equal(plants.find(row => row.sourceUid === 59 && row.sourceWorld === book)?.name, '亮闪闪幻菌');
  assert.equal(materials.find(row => row.sourceUid === 0 && row.sourceWorld === book)?.name, '沙之魔晶');
  const warnings = reports[0].warnings;
  assert.deepEqual(warnings.map(warning => warning.uid).sort((a, b) => a - b), [0, 50, 59]);
  assert.ok(warnings.every(warning => warning.source === book && warning.message.includes(warning.name)));
});

const v2 = { scriptVersion: '2.0.0', worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0' };
const entry = (comment, content = '', extra) => ({ comment, content, ...extra });

test('unified overview accepts plain and bracketed titles, and content markers take priority over title suffixes', () => {
  assert.strictEqual(require('../package.json').version, SCRIPT_VERSION, 'package.json version mirrors the runtime version SSOT');
  assert.deepEqual([WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION], ['2.2.7', '2.0.0']);
  for (const overview of [
    entry('世界总览 v2.0.0'),
    entry('[DLC][世界][世界总览] v2.0.0'),
    entry('[DLC][世界][世界总览 v2.0.0]'),
    entry('[WS] [工坊] [DLC][世界][世界总览] v2.0.0'),
    entry('[DLC][世界][世界总览]', '// @version v2.0.0\n世界总览:'),
    entry('世界总览 v1.6.0', '// @version v2.0.0\n世界总览:')
  ]) {
    const rows = [overview, entry('[DLC][天气][流星雨]')];
    const current = inspectWorldbookCompatibility(rows);
    assert.equal(current.overviewCount, 1, overview.comment);
    assert.equal(current.installedWorldbook, '2.0.0', overview.comment);
    assert.equal(current.status, 'matched', overview.comment);
    const legacy = { scriptVersion: '1.9.9', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' };
    assert.equal(inspectWorldbookCompatibility(rows, legacy).status, 'matched', overview.comment);
  }
});

test('every supported DLC domain contributes title and content versions while disabled and unrelated rows do not', () => {
  const overview = entry('世界总览');
  for (const domain of ['天气', '灾厄', '气象', '现象', '生物', '魔物', '植物', '材料', '世界']) {
    for (const row of [entry(`[DLC][${domain}][测试条目] v2.0.0`), entry(`[DLC][${domain}][测试条目]`, '// @version v2.0.0')]) {
      const report = inspectWorldbookCompatibility([overview, row,
        entry('[DLC][材料][停用] v2.1.0', '', { enabled: false }),
        entry('[DLC][其他][外部条目] v9.0.0')], v2);
      assert.equal(report.installedWorldbook, '2.0.0', row.comment);
      assert.equal(report.status, 'matched', row.comment);
      assert.equal(report.enabledLoreCount, 1, row.comment);
    }
  }
  const conflict = inspectWorldbookCompatibility([overview, entry('[DLC][材料][材料条目 v2.0.0]'),
    entry('[DLC][现象][现象条目]', '// @version v2.1.0')], v2);
  assert.equal(conflict.status, 'wb_conflict');
  assert.equal(conflict.installedWorldbook, '2.1.0');
});

test('the unified 2.1.4 book matches the 2.0.0 baseline while older and newer overviews follow compatibility rules', () => {
  const worldbook = require('./pack5in1_turn_fixture').readPack214();
  const overview = worldbook.find(row => row.comment === '[DLC][天气][世界天象总览] v2.1.4');
  assert.ok(overview, 'the pack keeps its versioned overview as a standalone row');
  assert.equal(overview.content.split('\n', 1)[0].trim(), '// @version v2.1.4');
  const report = inspectWorldbookCompatibility(worldbook);
  assert.equal(report.status, 'matched');
  assert.strictEqual(report.scriptVersion, SCRIPT_VERSION);
  assert.equal(report.expectedWorldbook, '2.2.7');
  assert.equal(report.minWorldbook, '2.0.0');
  assert.equal(report.overviewCount, 1);
  assert.equal(report.enabledOverviewCount, 1);
  assert.equal(report.installedWorldbook, '2.1.4');
  assert.equal(report.enabledLoreCount, 297);
  const oldRows = [entry('[DLC][天气][世界天象总览] v1.6.0'), entry('[DLC][天气][流星雨]')];
  assert.equal(inspectWorldbookCompatibility(oldRows).status, 'wb_outdated');
  assert.equal(inspectWorldbookCompatibility(oldRows, {
    scriptVersion: '1.9.9', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0'
  }).status, 'matched');
  for (const version of ['2.1.0', '2.2.0', '3.0.0']) {
    const newer = [entry(`[DLC][天气][世界天象总览] v${version}`, `// @version v${version}\n总览`),
      entry(`[DLC][天气][流星雨] v${version}`), entry('前端天象同步注入', '', { _world: '阿斯塔利亚天象同步' })];
    const report = inspectWorldbookCompatibility(newer, { scriptVersion: '2.1.4', worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0' });
    assert.equal(report.status, 'matched', version);
    assert.equal(report.statusLabel, '与脚本匹配', version);
    assert.equal(report.detailMessage, '', version);
  }
});

test('2.0.0, 2.1.x, 2.2.4 and 2.2.6 worldbooks stay compatible under the 2.2.7 baseline while surfacing a non-blocking update hint; 2.2.7 aligns cleanly', () => {
  const remoteCurrent = {
    ok: true,
    source: 'github',
    tags: ['v2.2.0', `v${SCRIPT_VERSION}`],
    manifest: { scriptVersion: SCRIPT_VERSION, worldbookVersion: '2.2.7', minWorldbookVersion: '2.0.0' },
    checkedAt: 123456
  };
  for (const oldVer of ['2.0.0', '2.1.4', '2.2.4', '2.2.6']) {
    const rows = [
      entry(`[DLC][天气][世界天象总览] v${oldVer}`, `// @version v${oldVer}\n总览`),
      entry(`[DLC][天气][流星雨] v${oldVer}`),
      entry('前端天象同步注入', '', { _world: '阿斯塔利亚天象同步' })
    ];
    const wbReport = inspectWorldbookCompatibility(rows);
    assert.equal(wbReport.status, 'matched', oldVer);
    assert.equal(wbReport.detailMessage, '', oldVer);
    assert.equal(wbReport.expectedWorldbook, '2.2.7', oldVer);
    assert.equal(wbReport.minWorldbook, '2.0.0', oldVer);
    for (const remoteReport of [null, remoteCurrent]) {
      const state = evaluateUpdateState({ wbReport, remoteReport });
      assert.equal(state.wbAnomaly, false, oldVer);
      assert.equal(state.showRedDot, false, oldVer);
      assert.equal(state.hasWorldbookUpdate, true, oldVer);
      assert.ok(state.reasons.includes('最新世界书 v2.2.7'), oldVer);
      assert.match(state.worldbookUpdateHint, /兼容运行.*v2\.2\.7/, oldVer);
      assert.match(state.wbLine, /v2\.2\.7/, oldVer);
    }
  }
  const latestReport = inspectWorldbookCompatibility(worldbook);
  assert.equal(latestReport.status, 'matched');
  assert.equal(latestReport.installedWorldbook, '2.2.7');
  assert.equal(latestReport.expectedWorldbook, '2.2.7');
  assert.equal(latestReport.minWorldbook, '2.0.0');
  for (const remoteReport of [null, remoteCurrent]) {
    const aligned = evaluateUpdateState({ wbReport: latestReport, remoteReport });
    assert.equal(aligned.wbAnomaly, false);
    assert.equal(aligned.showRedDot, false);
    assert.equal(aligned.hasWorldbookUpdate, false);
    assert.equal(aligned.worldbookUpdateHint, '');
  }
});

test('mutable CDN refs try current and legacy JSON; fixed refs never probe mutable JSON', async () => {
  const newName = '阿斯塔利亚 · 世界.json';
  const legacy = '阿斯塔利亚 · 世界天象预报.json';
  for (const [targetVersion, served, expected] of [
    ['main', newName, [newName]],
    ['main', legacy, [newName, legacy]],
    ['2.0.0', newName, []]
  ]) {
    const attempted = new Set();
    const code = '// mocked JSON script body for the fallback regression\n'.repeat(2);
    const host = { fetch: async url => {
      const name = decodeURIComponent(url.split('/').at(-1));
      if (name.endsWith('.json')) attempted.add(name);
      return name === served ? { ok: true, text: async () => JSON.stringify({ content: code }) } : { ok: false, status: 404 };
    } };
    const delivered = [];
    const result = await fetchAndRunCdnBundle(host, { repo: 'danxiaoniao-glitch/danhuang-astaria-weather', targetVersion },
      { dryRunExecutor: body => delivered.push(body) });
    assert.equal(result.ok, targetVersion === 'main');
    assert.deepEqual([...attempted], expected);
    assert.deepEqual(delivered, targetVersion === 'main' ? [code] : []);
  }
});
