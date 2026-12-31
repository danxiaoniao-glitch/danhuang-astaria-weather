const test = require('node:test');
const assert = require('node:assert/strict');
const calendar = require('../src/catalog/calendarCatalog');
const geo = require('../src/catalog/geoCatalog');
const signals = require('../src/catalog/domainSignalCatalog');
const ecology = require('../src/catalog/creatureEcologyCatalog');
const authoring = require('../src/catalog/authoringCatalog');

test('static domain options agree with their runtime ids, labels and weights', () => {
  assert.deepEqual(calendar.CALENDAR_SEASON_LABELS, [...new Set(calendar.SEASONS)]);
  assert.deepEqual(Object.fromEntries(calendar.CALENDAR_PERIOD_OPTIONS), calendar.CALENDAR_PERIOD_LABELS);
  for (const { id, label } of calendar.PERIODS) {
    assert.equal(calendar.CALENDAR_PERIOD_LABELS[id], label);
    assert.ok(calendar.CALENDAR_PERIOD_DETAIL_LABELS[id].startsWith(label));
  }
  assert.deepEqual(Object.fromEntries(geo.GEO_BIOME_OPTIONS), geo.GEO_BIOME_LABELS);
  assert.deepEqual(Object.fromEntries(signals.PHENO_SLOT_OPTIONS), signals.PHENO_SLOT_LABELS);
  assert.deepEqual(signals.PHENO_VALENCE_OPTIONS.map(([label]) => label), Object.values(signals.PHENO_VALENCE_LABELS));
  for (const [label, id, weight] of signals.PHENO_SEVERITIES) {
    assert.equal(signals.PHENO_SEVERITY_LABELS[id], label);
    assert.equal(signals.PHENO_SEVERITY_WEIGHTS[label], weight);
  }
  for (const [label, id] of Object.entries(signals.SKY_AUTHORING_CODES)) {
    assert.equal(signals.SKY_AUTHORING_LABELS[id], label);
  }
  assert.deepEqual(ecology.CREATURE_AUTHORING_SIZE_OPTIONS.map(([id]) => id), ecology.SIZE_ORDER);
  assert.deepEqual(ecology.CREATURE_AUTHORING_LIFE_LEVELS, Object.keys(ecology.LEVELS).map(n => `第${n}层级`));
  assert.ok(ecology.CREATURE_AUTHORING_CATEGORIES.includes('自然魔物'));
});

test('extension option tables are immutable with unique keys and retain attribution metadata', () => {
  for (const rows of [authoring.WEATHER_AUTHORING_MICROTAGS, authoring.WEATHER_AUTHORING_CELESTIAL_OPTIONS,
    authoring.WEATHER_AUTHORING_ICON_OPTIONS, authoring.RESOURCE_AUTHORING_REFRESH_OPTIONS]) {
    assert.ok(Object.isFrozen(rows) && rows.length > 0);
    assert.ok(rows.every(row => Object.isFrozen(row) && typeof row[0] === 'string' && row[1]));
    assert.equal(new Set(rows.map(([key]) => key)).size, rows.length);
  }
  assert.equal(authoring.AUTHORING_ALL_REGIONS_LABEL, '全大陆');
  assert.ok(Object.isFrozen(authoring.AUTHOR_DEDICATION) && authoring.AUTHOR_DEDICATION.author);
  assert.ok(authoring.COVENANT_CLAUSES.every(row => Object.isFrozen(row) && row.title && row.desc));
  assert.match(authoring.COVENANT_AUTHOR_TIP, /授权/);
});
