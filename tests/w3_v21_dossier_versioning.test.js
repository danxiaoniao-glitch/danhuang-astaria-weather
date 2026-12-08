const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchAndRunCdnBundle } = require('../src/cdnUpdater');
const { scanActiveWorldbooks, parseLoreEntries, w3ReadDossier, w3ReadEntity } = require('../src/loreScanner');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION, inspectWorldbookCompatibility } = require('../src/versioning');
const worldbook = Object.values(require('../worldbooks/世界的世界书.json').entries);

const dossierCases = [
  [0, '材料分类', '特性与用途'], // 沙之魔晶
  [59, '植物分类', '特性与用途'], // 亮闪闪幻菌
  [50, '生物分类', '能力'] // 罐装小侍
];

function indentFixture(uid, field) {
  const original = worldbook.find(row => row.uid === uid);
  const pattern = new RegExp(`^  ${field}[:：]`, 'm');
  const content = original.content.replace(pattern, match => `  ${match}`);
  assert.notEqual(content, original.content, original.comment);
  return { original, malformed: { ...original, content } };
}

for (const [uid, field, nestedField] of dossierCases) {
  test(`dossier ${uid} recovers the first over-indented ${field} and preserves its nested fields`, () => {
    const { original, malformed } = indentFixture(uid, field);
    const canonical = w3ReadDossier(original);
    const repaired = w3ReadDossier(malformed);
    assert.equal(canonical.w3, true);
    assert.equal(repaired.w3, true);
    assert.deepEqual(canonical.warnings, []);
    assert.deepEqual(repaired.fields, canonical.fields);
    assert.ok(canonical.records[nestedField].children.length > 0);
    assert.deepEqual(repaired.records[nestedField], canonical.records[nestedField]);
    assert.equal(repaired.records[field].line, canonical.records[field].line);
    assert.equal(repaired.warnings.length, 1);
    assert.deepEqual(repaired.warnings.map(({ code, uid, name, line, firstIndent, adoptedIndent }) =>
      ({ code, uid, name, line, firstIndent, adoptedIndent })), [{
      code: 'W3_DOSSIER_INDENT_RECOVERED', uid, name: canonical.parent, line: canonical.records[field].line,
      firstIndent: 4, adoptedIndent: 2
    }]);
    assert.equal(w3ReadEntity(malformed)?.name, canonical.parent);
  });
}

test('mounted-worldbook scan reports the three recovered entries and ingests them into their production catalogs', async () => {
  const fixtures = dossierCases.map(([uid, field]) => indentFixture(uid, field).malformed);
  const book = '阿斯塔利亚 · 世界';
  const rows = worldbook.map(row => fixtures.find(fixture => row.uid === fixture.uid) || row);
  const before = JSON.stringify(rows);
  const registry = createDomainRegistry();
  for (const spec of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(createPhenologyExtensions()), createMaterialDomain()]) {
    registry.registerDomain(spec);
  }
  const reports = [];
  await scanActiveWorldbooks({ getGlobalWorldbookNames: () => [book], getWorldbook: () => rows },
    report => reports.push(report), all => {
      registry.ingest(all);
      return parseLoreEntries(all);
    });
  assert.equal(JSON.stringify(rows), before);
  const monsters = registry.getCatalog('creature').all;
  const { plants, materials } = registry.getCatalog('material');
  assert.equal(monsters.find(row => row.sourceKey === JSON.stringify([book, 50]))?.admission.channel, 'companion');
  assert.equal(plants.find(row => row.sourceUid === 59)?.name, '亮闪闪幻菌');
  assert.equal(materials.find(row => row.sourceUid === 0)?.name, '沙之魔晶');
  const warnings = reports[0].warnings;
  assert.deepEqual(warnings.map(warning => warning.uid).sort((a, b) => a - b), [0, 50, 59]);
  assert.ok(warnings.every(warning => warning.source === book && warning.message.includes(warning.name)));
});

const v2 = { scriptVersion: '2.0.0', worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0' };
const entry = (comment, content = '', extra) => ({ comment, content, ...extra });

test('unified overview accepts plain and bracketed titles, and content markers take priority over title suffixes', () => {
  assert.deepEqual([SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION], ['2.1.2', '2.0.0', '2.0.0']);
  for (const overview of [
    entry('世界总览 v2.0.0'),
    entry('[DLC][世界][世界总览] v2.0.0'),
    entry('[DLC][世界][世界总览 v2.0.0]'),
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

test('the unified book matches 2.0.0 while a 1.6.0 overview needs an upgrade and newer books remain compatible', () => {
  const overview = worldbook.find(row => row.uid === 125);
  assert.equal(overview.comment, '[DLC][天气][世界天象总览] v2.0.0');
  assert.equal(overview.content.split(/\r?\n/, 1)[0], '// @version v2.0.0');
  const report = inspectWorldbookCompatibility(worldbook);
  assert.equal(report.status, 'matched');
  assert.equal(report.overviewCount, 1);
  assert.equal(report.installedWorldbook, '2.0.0');
  const oldRows = [entry('[DLC][天气][世界天象总览] v1.6.0'), entry('[DLC][天气][流星雨]')];
  assert.equal(inspectWorldbookCompatibility(oldRows).status, 'wb_outdated');
  assert.equal(inspectWorldbookCompatibility(oldRows, {
    scriptVersion: '1.9.9', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0'
  }).status, 'matched');
  for (const version of ['2.1.0', '2.2.0', '3.0.0']) {
    const newer = [entry(`[DLC][天气][世界天象总览] v${version}`, `// @version v${version}\n总览`),
      entry(`[DLC][天气][流星雨] v${version}`), entry('前端天象同步注入', '', { _world: '阿斯塔利亚天象同步' })];
    const report = inspectWorldbookCompatibility(newer, { scriptVersion: '2.1.2', worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0' });
    assert.equal(report.status, 'matched', version);
    assert.equal(report.statusLabel, '与脚本匹配', version);
    assert.equal(report.detailMessage, '', version);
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
