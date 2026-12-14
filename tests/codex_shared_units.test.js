'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  codexGeoCleanList,
  codexGeoSummarizeList,
  codexGeoRenderFoldedBlock
} = require('../src/ui/units/codexGeoSummaryUnit');
const {
  codexRunStoryCueWithConfirm,
  codexRunManualRecordWithConfirm
} = require('../src/ui/units/codexActionConfirmUnit');
const {
  studioBuildFormSectionHtml,
  studioBindFormSectionEvents
} = require('../src/ui/studio/studioFormMountUnit');
const { createMapPrefsBridge } = require('../src/ui/map/mapPrefsBridgeUnit');

test('codexGeoSummaryUnit cleans duplicates/placeholders, summarizes lists, and renders folded details', () => {
  assert.deepEqual(codexGeoCleanList(['奥古斯提姆帝国腹地', '无', '', 'none', '奥古斯提姆帝国腹地', '诺斯加德联盟']), [
    '奥古斯提姆帝国腹地',
    '诺斯加德联盟'
  ]);
  assert.equal(codexGeoSummarizeList(['甲', '乙', '丙'], 2), '甲、乙等 3 处');
  assert.equal(codexGeoRenderFoldedBlock({ regions: ['无'], places: [] }), '');

  const html = codexGeoRenderFoldedBlock({
    regions: ['奥古斯提姆帝国腹地', '诺斯加德联盟'],
    places: ['雾晶港'],
    biomes: ['城镇', '圣地'],
    summaryPrefix: '流通范围',
    summaryTitle: '展开流通地域与刊发范围',
    rowAttrPrefix: 'data-aw-book-geo-row'
  });
  assert.ok(html.includes('流通范围：奥古斯提姆帝国腹地、诺斯加德联盟 · 雾晶港 · 地貌：城镇、圣地'));
  assert.ok(html.includes('<details ') && !html.includes(' open'));
  assert.ok(html.includes('data-aw-book-geo-row="regions"'));
  assert.ok(html.includes('data-aw-book-geo-row="places"'));
});

test('codexActionConfirmUnit handles unrevealed cue confirmation vs known direct cue and manual record/revoke', () => {
  const UI = { codexConfirmDialog: null };
  const mockOpenDialog = (u, spec) => { u.codexConfirmDialog = spec; };
  let toggled = 0;
  let beforeCount = 0;
  const pendingRes = codexRunStoryCueWithConfirm({
    UI,
    opts: {},
    domain: 'plant',
    entryId: 'p1',
    label: '植物',
    isKnown: false,
    isCueActive: false,
    onBeforeConfirm: () => { beforeCount += 1; },
    toggleAction: () => { toggled += 1; return true; },
    openConfirmDialog: mockOpenDialog
  });
  assert.equal(pendingRes.pending, true);
  assert.equal(beforeCount, 1);
  assert.equal(toggled, 0);
  assert.ok(UI.codexConfirmDialog && typeof UI.codexConfirmDialog.onAccept === 'function');
  UI.codexConfirmDialog.onAccept();
  assert.equal(toggled, 1);

  UI.codexConfirmDialog = null;
  const directRes = codexRunStoryCueWithConfirm({
    UI,
    opts: {},
    domain: 'plant',
    entryId: 'p1',
    label: '植物',
    isKnown: true,
    isCueActive: false,
    toggleAction: () => { toggled += 1; return true; }
  });
  assert.equal(directRes.confirmed, true);
  assert.equal(toggled, 2);

  // Manual record confirmation
  UI.codexConfirmDialog = null;
  const pageState = { peek: { entryId: 'p1', full: true, image: true, fields: new Set(['a']) }, peekEntryId: 'p1', peekFields: new Set(['a']) };
  const recRes = codexRunManualRecordWithConfirm({
    UI,
    opts: {},
    domain: 'plant',
    entryId: 'p1',
    label: '植物',
    isManual: false,
    isNatural: false,
    pageState,
    openConfirmDialog: mockOpenDialog
  });
  assert.equal(recRes.action, 'confirm_record');
  assert.ok(UI.codexConfirmDialog && UI.codexConfirmDialog.acceptLabel === '确认补录');
});

test('studioFormMountUnit builds wrapped schema form HTML and binds events', () => {
  const html = studioBuildFormSectionHtml({
    fields: [{ key: 'name', label: '名称', type: 'text' }],
    values: { name: '霜花' },
    formatBarHtml: '<div data-fmt="1"></div>',
    worldbookHtml: '<div data-wb="1"></div>'
  });
  assert.ok(html.includes('data-fmt="1"') && html.includes('data-wb="1"') && html.includes('霜花'));
  assert.equal(typeof studioBindFormSectionEvents, 'function');
});

test('mapPrefsBridgeUnit bridges savePrefs, readPrefs, and writePrefKey cleanly', () => {
  let saved = 0;
  const UI = { mapZoom: 1 };
  const bridge = createMapPrefsBridge({
    UI,
    opts: { api: { store: { getPrefs: () => ({ mapZoom: 2 }) } } },
    savePrefs: () => { saved += 1; }
  });
  assert.equal(bridge.readPrefs().mapZoom, 2);
  assert.equal(bridge.writePrefKey('mapZoom', 1.5), true);
  assert.equal(UI.mapZoom, 1.5);
  assert.equal(saved, 1);
});

test('creatureResourceUnit sits in src/ui/units/ with zero reverse imports from pages/ or studio/', () => {
  const unitPath = path.resolve(__dirname, '../src/ui/units/creatureResourceUnit.js');
  const matPagePath = path.resolve(__dirname, '../src/ui/pages/materialCodexPage.js');
  const oldPath = path.resolve(__dirname, '../src/ui/pages/creatureResourceCodexUnit.js');
  assert.ok(fs.existsSync(unitPath), 'src/ui/units/creatureResourceUnit.js exists');
  assert.ok(fs.existsSync(matPagePath), 'src/ui/pages/materialCodexPage.js exists');
  assert.ok(!fs.existsSync(oldPath), 'old src/ui/pages/creatureResourceCodexUnit.js is removed');
  const unitSrc = fs.readFileSync(unitPath, 'utf8');
  assert.ok(!/require\(['"][^'"]*\/pages\//.test(unitSrc), 'creatureResourceUnit must not import from pages/');
  assert.ok(!/require\(['"][^'"]*\/studio\//.test(unitSrc), 'creatureResourceUnit must not import from studio/');
});
