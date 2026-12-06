const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const catalog = name => require(path.join(root, 'src', 'catalog', name));

test('all six catalog modules load and expose central static values', () => {
  const calendar = catalog('calendarCatalog');
  const geo = catalog('geoCatalog');
  const xsm = catalog('xsmLexiconCatalog');
  const lore = catalog('weatherLoreCatalog');
  const ecology = catalog('creatureEcologyCatalog');
  const authoring = catalog('authoringCatalog');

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
});

test('legacy modules re-export the same catalog object references', () => {
  const calendar = catalog('calendarCatalog');
  const geo = catalog('geoCatalog');
  const lore = catalog('weatherLoreCatalog');
  const ecology = catalog('creatureEcologyCatalog');
  assert.strictEqual(require('../src/calendar').PERIODS, calendar.PERIODS);
  assert.strictEqual(require('../src/calendar').FESTIVALS, calendar.FESTIVALS);
  assert.strictEqual(require('../src/regions').REGIONS, geo.REGIONS);
  assert.strictEqual(require('../src/biomeLexicon').biomeLexTable, geo.biomeLexTable);
  assert.strictEqual(require('../src/weatherLegacyPresets').weatherLegacyPresets, lore.weatherLegacyPresets);
  assert.strictEqual(require('../src/loreScanner').MICRO_NAMES, lore.MICRO_NAMES);
  assert.strictEqual(require('../src/creatures').CREATURE_RARITIES, ecology.CREATURE_RARITIES);
});

test('build order has no top-level declaration collisions', () => {
  const build = require('../build');
  const order = [
    'catalog/calendarCatalog.js', 'catalog/geoCatalog.js', 'catalog/xsmLexiconCatalog.js',
    'catalog/weatherLoreCatalog.js', 'catalog/creatureEcologyCatalog.js', 'catalog/authoringCatalog.js',
    ...buildOrderWithoutCatalog()
  ];
  const entries = order.map(relPath => ({
    relPath,
    strippedCode: build.stripCommonJs(fs.readFileSync(path.join(root, 'src', relPath), 'utf8'), relPath)
  }));
  assert.doesNotThrow(() => build.assertNoTopLevelCollisions(entries));
});

function buildOrderWithoutCatalog() {
  const build = require('../build');
  return build.ORDER_PLAYER || [
    'poolKernel.js', 'rulePredicates.js', 'impactBridge.js', 'saveMigration.js', 'storageAdapter.js',
    'calendar.js', 'regions.js', 'effectiveGeo.js', 'biomeLexicon.js', 'poolAdmission.js',
    'xsmYamlLexicon.js', 'xsmYamlCompiler.js', 'versioning.js', 'envKernel.js', 'domainSignals.js',
    'weatherLegacyPresets.js', 'weatherRuleEngine.js', 'dossierParser.js', 'loreScanner.js',
    'domainRegistry.js', 'creatures.js', 'creatureJournal.js', 'phenologyRuleEngine.js', 'phenology.js',
    'engine.js', 'injectionRegistry.js', 'icons.js', 'memoStorage.js', 'bridge.js', 'poolCodexService.js',
    'creaturePool.js', 'devEditor.js', 'authoringRegistry.js', 'floraMaterialPool.js', 'virtualGreenLight.js',
    'hostResolver.js', 'cdnUpdater.js', 'turnCoordinator.js', ...build.UI_MODULES, 'memoBook.js', 'textFloat.js', 'ui.js', 'main.js'
  ].filter(file => !file.startsWith('catalog/'));
}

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
