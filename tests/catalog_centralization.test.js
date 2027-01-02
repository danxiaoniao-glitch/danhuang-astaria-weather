const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const build = require('../build');
const root = path.resolve(__dirname, '..');
const catalog = name => require(path.join(root, 'src', 'catalog', name));

test('all catalog modules load and expose central static values', () => {
  const calendar = catalog('calendarCatalog');
  const geo = catalog('geoCatalog');
  const xsm = catalog('xsmLexiconCatalog');
  const lore = catalog('weatherLoreCatalog');
  const ecology = catalog('creatureEcologyCatalog');
  const authoring = catalog('authoringCatalog');
  const signals = catalog('domainSignalCatalog');
  const environment = catalog('environmentTextCatalog');
  const titles = catalog('worldbookTitleCatalog');
  const release = catalog('releaseEndpointCatalog');

  assert.deepEqual(
    [...build.CATALOG_MODULES].sort(),
    fs.readdirSync(path.join(root, 'src', 'catalog')).filter(file => file.endsWith('.js')).map(file => `catalog/${file}`).sort()
  );
  assert.equal(calendar.PERIODS.length, 4);
  assert.equal(calendar.WEEKDAYS.length, 7);
  assert.equal(calendar.FESTIVALS['12-30'], '神恩日');
  assert.ok(geo.REGIONS.length >= 10);
  assert.ok(geo.SUBREGION_BY_ID || geo.REGIONS.some(region => region.subRegions.length));
  assert.ok(geo.biomeLexTable.length >= 15);
  assert.ok(xsm.xsmYamlLexicon.fields.weather);
  assert.ok(xsm.RULE_PREDICATE_OPERATORS.greater);
  assert.ok(lore.weatherLegacyPresets['流星雨']);
  assert.ok(lore.MICRO_NAMES.has('凝露'));
  assert.ok(ecology.LEVELS['六'] === 6);
  assert.ok(ecology.CREATURE_FRAGMENT_FIELDS.some(row => row.includes('生命本质')));
  assert.deepEqual(authoring.listCatalogFieldSlots('celestial'), []);
  assert.equal(signals.PHENO_SLOT_LABELS.heat, '炽暖');
  assert.equal(environment.SANCTUARY_TEXT_DEFAULTS.securityCue, '结界内平静');
  assert.equal(release.DEFAULT_CDN_REPO, 'danxiaoniao-glitch/danhuang-astaria-world-assets');
  assert.equal(release.DEFAULT_PUBLIC_ASSET_REPO, release.DEFAULT_CDN_REPO);
  assert.ok(Object.isFrozen(release.JSDELIVR_HOSTS) && release.JSDELIVR_HOSTS.length >= 2);
  assert.ok(Object.isFrozen(release.LEGACY_OFFICIAL_REPOS) && release.LEGACY_OFFICIAL_REPOS.includes('danxiaoniao-glitch/danhuang-astaria-weather'));
  assert.ok(Object.isFrozen(release.PUBLIC_ASSET_DOMAINS) && release.PUBLIC_ASSET_DOMAINS.includes('materials'));
  assert.equal(release.isValidGithubRepoSlug(release.DEFAULT_CDN_REPO), true);
  assert.equal(release.isValidGithubRepoSlug('http://127.0.0.1:8788'), false);
  assert.equal(release.resolvePublicAssetRepo({ __ASTARIA_PUBLIC_ASSET_REPO__: 'example/public-assets' }), 'example/public-assets');
  assert.equal(release.buildPublicAssetUrl('creatures/001.webp', { repo: 'example/public-assets' }), 'https://cdn.jsdelivr.net/gh/example/public-assets@main/assets/creatures/001.webp');
  assert.deepEqual(Object.keys(titles).sort(), [
    'BRIDGE_BOOK_NAME',
    'BRIDGE_ENTRY_NAME',
    'DEFAULT_GLOBAL_HERO_HASH',
    'DEFAULT_NATIVE_OPENING_HERO',
    'LEGACY_BRIDGE_BOOK_NAME',
    'LEGACY_BRIDGE_ENTRY_NAME',
    'WORLDBOOK_MANAGED_KEYS',
    'extractBridgeSlotVarKey',
    'isBridgeEntry',
    'isStandaloneBridgeBookName',
    'isStructuredWorldbookTitle',
    'parseWorldExpansionTitle',
    'readWorldbookPackFirstLineHeader',
    'readWorldbookRowTitle',
    'worldbookDlcTitle',
    'worldbookHasManagedKey',
    'worldbookHeroHash'
  ]);
  assert.ok(Array.isArray(titles.WORLDBOOK_MANAGED_KEYS) && Object.isFrozen(titles.WORLDBOOK_MANAGED_KEYS));
  assert.ok(titles.DEFAULT_NATIVE_OPENING_HERO && typeof titles.DEFAULT_NATIVE_OPENING_HERO === 'object' && Object.isFrozen(titles.DEFAULT_NATIVE_OPENING_HERO));
  assert.ok(Array.isArray(titles.DEFAULT_NATIVE_OPENING_HERO.stages) && Object.isFrozen(titles.DEFAULT_NATIVE_OPENING_HERO.stages));
  const stringKeys = new Set([
    'BRIDGE_BOOK_NAME',
    'BRIDGE_ENTRY_NAME',
    'DEFAULT_GLOBAL_HERO_HASH',
    'LEGACY_BRIDGE_BOOK_NAME',
    'LEGACY_BRIDGE_ENTRY_NAME'
  ]);
  for (const name of stringKeys) {
    assert.equal(typeof titles[name], 'string', name);
    assert.ok(titles[name].length > 0, name);
  }
  const objectKeys = new Set(['WORLDBOOK_MANAGED_KEYS', 'DEFAULT_NATIVE_OPENING_HERO']);
  for (const name of Object.keys(titles).filter(key => !objectKeys.has(key) && !stringKeys.has(key))) {
    assert.equal(typeof titles[name], 'function', name);
  }
});

test('remaining domain re-exports retain the same catalog object references', () => {
  const calendar = catalog('calendarCatalog');
  const geo = catalog('geoCatalog');
  const lore = catalog('weatherLoreCatalog');
  const ecology = catalog('creatureEcologyCatalog');
  assert.strictEqual(require('../src/calendar').PERIODS, calendar.PERIODS);
  assert.strictEqual(require('../src/calendar').FESTIVALS, calendar.FESTIVALS);
  assert.strictEqual(require('../src/regions').REGIONS, geo.REGIONS);
  assert.strictEqual(require('../src/loreScanner').MICRO_NAMES, lore.MICRO_NAMES);
  assert.strictEqual(require('../src/creatures').CREATURE_RARITIES, ecology.CREATURE_RARITIES);
  const titles = catalog('worldbookTitleCatalog');
  assert.strictEqual(require('../src/lorePack').worldbookDlcTitle, titles.worldbookDlcTitle);
  assert.strictEqual(require('../src/lorePack').readWorldbookRowTitle, titles.readWorldbookRowTitle);
});

test('removed catalog shims stay absent and consumers import their canonical bindings directly', () => {
  const migrations = [
    ['biomeLexicon.js', 'catalog/geoCatalog.js'],
    ['weatherLegacyPresets.js', 'catalog/weatherLoreCatalog.js'],
    ['xsmYamlLexicon.js', 'catalog/xsmLexiconCatalog.js']
  ];
  for (const [shim] of migrations) {
    assert.equal(fs.existsSync(path.join(root, 'src', shim)), false, `${shim} must stay removed`);
    assert.ok(!build.ORDER_PLAYER.includes(shim), `ORDER_PLAYER must not contain ${shim}`);
    assert.ok(!build.ORDER_DEV.includes(shim), `ORDER_DEV must not contain ${shim}`);
  }
  const canonicalBySymbol = new Map(migrations.flatMap(([, target]) =>
    Object.keys(require(path.join(root, 'src', target))).map(symbol => [symbol, target])));
  const importedSymbols = new Set();
  const sourceFiles = fs.readdirSync(path.join(root, 'src'), { recursive: true })
    .filter(file => file.endsWith('.js')).map(file => file.replace(/\\/g, '/'));
  for (const relPath of sourceFiles) {
    const source = fs.readFileSync(path.join(root, 'src', relPath), 'utf8');
    const contract = build.parseLocalModuleContract(source, relPath);
    for (const { request, bindings } of contract.imports) {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(relPath), request));
      const target = path.posix.extname(resolved) ? resolved : `${resolved}.js`;
      assert.ok(!migrations.some(([shim]) => target === shim), `${relPath} still imports removed shim ${target}`);
      for (const { imported } of bindings) {
        if (!canonicalBySymbol.has(imported)) continue;
        // Existing domain re-exports remain valid; removed shims must resolve to the catalog itself.
        if (target.startsWith('catalog/')) {
          assert.equal(target, canonicalBySymbol.get(imported), `${relPath}: ${imported}`);
          importedSymbols.add(imported);
        }
      }
    }
  }
  for (const symbol of ['biomeLexTable', 'weatherLegacyPresets', 'xsmYamlLexicon']) {
    assert.ok(importedSymbols.has(symbol), `${symbol} must still be consumed from its catalog`);
  }
});

for (const [label, order] of [['ORDER_PLAYER', build.ORDER_PLAYER], ['ORDER_DEV', build.ORDER_DEV]]) {
  test(`${label} uses the catalog prefix once and has no top-level declaration collisions`, () => {
    assert.equal(new Set(order).size, order.length, `${label} must not repeat modules`);
    assert.deepEqual(order.slice(0, build.CATALOG_MODULES.length), build.CATALOG_MODULES);
    const entries = order.map(relPath => ({
      relPath,
      strippedCode: build.stripCommonJs(fs.readFileSync(path.join(root, 'src', relPath), 'utf8'), relPath)
    }));
    assert.doesNotThrow(() => build.assertNoTopLevelCollisions(entries));
  });
}

for (const relPath of ['catalog/worldbookTitleCatalog.js', 'catalog/releaseEndpointCatalog.js']) {
  test(`static ${relPath} has no module or host dependencies`, () => {
    const source = fs.readFileSync(path.join(root, 'src', relPath), 'utf8');
    assert.deepEqual(build.parseLocalModuleContract(source, relPath).imports, []);
    assert.doesNotMatch(source, /\brequire\s*\(|\b(?:window|document|SillyTavern|TavernHelper|stat_data)\b/);
    assert.ok(build.CATALOG_MODULES.includes(relPath));
  });
}

test('title lexing strips only consecutive workshop tags before the first exact DLC tag', () => {
  const { worldbookDlcTitle } = catalog('worldbookTitleCatalog');
  const title = '[DLC][植物][测试株]';
  for (const prefix of ['', '[WS]', '[WS] [工坊]\t', '[WS]\u3000[工坊]\u00a0']) {
    const input = `${prefix}${title}`;
    assert.equal(worldbookDlcTitle(`  ${input}  `), title, input);
  }
  for (const prefix of ['[WS]\n', '[WS]\r\n', '[WS]说明 ', '引用 ', '[]', '[WS', '【WS】']) {
    assert.equal(worldbookDlcTitle(prefix + title), prefix + title, JSON.stringify(prefix));
  }
  for (const input of ['[WS][dlc][植物][测试株]', '[WS][ＤＬＣ][植物][测试株]', '[WS][现象][早霜]']) {
    assert.equal(worldbookDlcTitle(input), input);
  }
  assert.equal(worldbookDlcTitle(`[WS]${title}[工坊][DLC][魔物][另一条]`), `${title}[工坊][DLC][魔物][另一条]`);
  assert.equal(worldbookDlcTitle(null), '');
  assert.equal(worldbookDlcTitle(undefined), '');
});

test('title selection prefers structured DLC fields while preserving original workshop labels and rows', () => {
  const { readWorldbookRowTitle } = catalog('worldbookTitleCatalog');
  const commentTitle = '[WS] [DLC][神秘学][总则]';
  const nameTitle = '[工坊]\u3000[DLC][植物][测试株]';
  for (const [row, expected] of [
    [{ comment: ` ${commentTitle} `, name: nameTitle }, commentTitle],
    [{ comment: '备注', name: ` ${nameTitle} ` }, nameTitle],
    [{ comment: commentTitle, name: '短名' }, commentTitle],
    [{ comment: '备注', name: '短名' }, '备注'],
    [{ comment: '  ', name: ' 短名 ' }, '短名'],
    [{ comment: '引用 [DLC][魔物][诱饵]', name: nameTitle }, nameTitle],
    [{ comment: '[WS]\n[DLC][魔物][诱饵]', name: nameTitle }, nameTitle],
    [{ comment: '[WS][dlc][魔物][诱饵]', name: nameTitle }, nameTitle],
    [{}, '']
  ]) {
    const snapshot = { ...row };
    assert.equal(readWorldbookRowTitle(Object.freeze(row)), expected, JSON.stringify(row));
    assert.deepEqual(row, snapshot);
  }
  assert.equal(readWorldbookRowTitle(null), '');
  assert.equal(readWorldbookRowTitle(undefined), '');
});

test('structured title detection accepts anchored DLC and legacy tags without matching quoted or malformed tags', () => {
  const { isStructuredWorldbookTitle } = catalog('worldbookTitleCatalog');
  for (const title of [
    '[DLC][植物][测试株]', '[WS]\u3000[工坊]\u00a0[DLC][天气][雨露]',
    '[WS][DLC][其他][说明]', '[现象][旧霜]', '[WS] [物候][旧霜]', '[工坊]\t[魔物][样本]'
  ]) assert.equal(isStructuredWorldbookTitle(title), true, title);
  for (const title of [
    '', '说明 [DLC][植物][测试株]', '[WS]\n[DLC][植物][测试株]', '[WS]\r\n[现象][旧霜]',
    '[][DLC][植物][测试株]', '[WS[DLC][植物][测试株]', '[WS][dlc][植物][测试株]',
    '[WS][ＤＬＣ][植物][测试株]', '[天气][旧雨]', '[魔物分类][样本]',
    '[DLC其他][说明]', '引用 [现象][旧霜]', '[WS]说明[魔物][样本]'
  ]) assert.equal(isStructuredWorldbookTitle(title), false, JSON.stringify(title));
  assert.equal(isStructuredWorldbookTitle(null), false);
  assert.equal(isStructuredWorldbookTitle(undefined), false);
});

test('astariaApi authoring exposes frozen catalog slot methods', () => {
  const { createAstariaApi } = require('../src/turnCoordinator');
  const authoring = catalog('authoringCatalog');
  authoring.clearCatalogFieldSlots('ecology');
  const { api } = createAstariaApi({ version: 'test', buildToken: null, namespaces: {
    authoring: {
      registerCatalogFieldSlot: authoring.registerCatalogFieldSlot,
      listCatalogFieldSlots: authoring.listCatalogFieldSlots,
      clearCatalogFieldSlots: authoring.clearCatalogFieldSlots
    }
  }});
  const dto = api.authoring.registerCatalogFieldSlot('ecology', { key: '共生菌群', label: '共生菌群', type: 'tags' });
  assert.ok(Object.isFrozen(dto));
  assert.equal(api.authoring.listCatalogFieldSlots('ecology')[0].key, '共生菌群');
  api.authoring.clearCatalogFieldSlots('ecology');
  assert.deepEqual(api.authoring.listCatalogFieldSlots('ecology'), []);
});

test('catalog field slots register, overwrite, freeze, unregister and clear', () => {
  const authoring = catalog('authoringCatalog');
  authoring.clearCatalogFieldSlots('ecology');
  authoring.clearCatalogFieldSlots('celestial');
  const ecology = authoring.registerCatalogFieldSlot('ecology', { key: '共生菌群', label: '共生菌群', type: 'tags' });
  const celestial = authoring.registerCatalogFieldSlot('celestial', { key: '暗星交食', label: '暗星交食', type: 'text' });
  assert.ok(Object.isFrozen(ecology));
  assert.ok(Object.isFrozen(celestial));
  assert.equal(authoring.listCatalogFieldSlots('ecology').length, 1);
  const overwritten = authoring.registerCatalogFieldSlot('ecology', { key: '共生菌群', label: '覆盖', type: 'tags' });
  assert.equal(authoring.listCatalogFieldSlots('ecology')[0].label, '覆盖');
  assert.notStrictEqual(overwritten, ecology);
  assert.deepEqual(authoring.clearCatalogFieldSlots('ecology'), []);
  assert.deepEqual(authoring.listCatalogFieldSlots('ecology'), []);
});
