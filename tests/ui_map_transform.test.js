'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { estimateMapTransform, resolveLiveMapTransform } = require('../src/ui/host/docBridge');
const { createMapSubRegionHighlight } = require('../src/ui/map/mapSubRegionHighlight');
const { createMapVeilAndFx } = require('../src/ui/map/mapVeilAndFx');
const { createMapCustomLandmarks } = require('../src/ui/map/mapCustomLandmarks');
const {
  formatCreatureSections,
  formatCodexEntryIdentity,
  formatCodexMonthsDisplay,
  formatCodexPeriodsDisplay,
  formatCodexBiomesDisplay
} = require('../src/ui/units/loreArticleUnit');
const { creatureResourceBuildPublicSummaryHtml } = require('../src/ui/pages/creatureResourceCodexUnit');
const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
const { getAwBaseAndCommonCss } = require('../src/ui/styles/baseAndCommonStyles');
const {
  CODEX_FONT_SCALE_PRESETS,
  applyCodexFontScale,
  isCodexFontScalePresetMatch
} = require('../src/ui/units/splitShellUnit');

function createSimpleMockDoc() {
  const makeEl = tag => {
    const attrs = new Map();
    const styleProps = new Map();
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      className: '',
      innerHTML: '',
      textContent: '',
      clientWidth: 1200,
      clientHeight: 800,
      offsetWidth: 1200,
      offsetHeight: 800,
      offsetLeft: 0,
      offsetTop: 0,
      parentElement: null,
      children: [],
      isConnected: true,
      style: {
        cssText: '',
        transform: '',
        left: '',
        top: '',
        display: '',
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
        removeProperty(k) { styleProps.delete(k); }
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) {
        if (k === 'id' && el.id) return el.id;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      appendChild(child) {
        if (child.parentElement && child.parentElement !== el) {
          const idx = child.parentElement.children.indexOf(child);
          if (idx >= 0) child.parentElement.children.splice(idx, 1);
        }
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentElement = el;
        const idx = el.children.indexOf(ref);
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
        return child;
      },
      remove() {
        if (el.parentElement) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
        }
      },
      querySelector(sel) {
        if (sel === 'defs') return el.children.find(c => c.tagName === 'DEFS') || null;
        return null;
      },
      querySelectorAll() { return []; },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: el.clientWidth, height: el.clientHeight, right: el.clientWidth, bottom: el.clientHeight };
      }
    };
    return el;
  };
  return {
    createElement: makeEl,
    createElementNS: (_, tag) => makeEl(tag),
    body: makeEl('body'),
    documentElement: makeEl('html')
  };
}

test('Map transform sync (#1): multi-step OSD zoom & pan updates #__aw_geo_svg__ <g transform>, label 1/k compensation, climate veils, and custom pins', () => {
  const doc = createSimpleMockDoc();
  const canvas = doc.createElement('div');
  const overlayHost = doc.createElement('div');
  canvas.appendChild(overlayHost);

  const UI = {
    doc,
    canvas,
    overlayHost,
    k: 0.25,
    ox: 10,
    oy: 20,
    forecastMode: true,
    continentalMeshOn: true,
    activeHighlightSubId: 'nosgard_whiteport',
    landmarkDisplayMode: 'always',
    mapMarkers: [
      { id: 'm1', name: '白港', normName: '白港', normStem: '白港', nx: 0.52, ny: 0.14 },
      { id: 'm2', name: '凛冬城', normName: '凛冬城', normStem: '凛冬城', nx: 0.46, ny: 0.12 }
    ],
    veilMap: {},
    ringMap: {},
    badgeMap: {},
    gradMap: {},
    snapshot: {
      regions: {
        nosgard: { id: 'nosgard', name: '诺斯加德', nx: 0.5, ny: 0.15, hasDisaster: false }
      }
    }
  };

  const veilEl = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const ringEl = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const badgeEl = doc.createElement('div');
  UI.veilMap.nosgard = veilEl;
  UI.ringMap.nosgard = ringEl;
  UI.badgeMap.nosgard = badgeEl;

  const toCanvasPx = (nx, ny) => [
    (UI.k || 0) * (nx * 4864) + (UI.ox || 0),
    (UI.k || 0) * (ny * 2774) + (UI.oy || 0)
  ];

  const ctx = {
    UI,
    getUI: () => UI,
    toCanvasPx,
    opts: {
      api: {
        environment: {
          getGeoRevision: () => 1,
          listCustomLandmarks: () => [{ id: 'lm_test', name: '哨所', nx: 0.4, ny: 0.3, pinnedPermanent: true }]
        }
      }
    }
  };

  const subRegionHighlight = createMapSubRegionHighlight(ctx);
  ctx.subRegionHighlight = subRegionHighlight;
  const veilAndFx = createMapVeilAndFx(ctx);

  // Step 1: initial zoom k=0.25, ox=10, oy=20
  veilAndFx.positionOverlayElements();
  assert.ok(UI.geoSvg, '#__aw_geo_svg__ is mounted');
  assert.match(
    UI.geoSvg.innerHTML,
    /<g class="aw-geo-transform-group" data-aw-geo-transform="1" transform="translate\(10\.00, 20\.00\) scale\(0\.250000\)">/,
    'initial <g> transform matches translate(10, 20) scale(0.25)'
  );
  // Primary label font-size is 11.5 / 0.25 = 46.00 in image units (renders as 11.5px on screen)
  assert.match(UI.geoSvg.innerHTML, /font-size="46\.00"/, 'primary label font-size is 1/k compensated at k=0.25');
  const veilCx1 = Number(veilEl.getAttribute('cx'));
  const veilR1 = Number(veilEl.getAttribute('r'));
  assert.ok(Math.abs(veilCx1 - (0.25 * 0.5 * 4864 + 10)) < 0.2, 'climate veil cx matches k=0.25');

  // Step 2: zoom in to k=0.60 and pan to ox=-180, oy=-95
  UI.k = 0.60;
  UI.ox = -180;
  UI.oy = -95;
  veilAndFx.positionOverlayElements();
  assert.match(
    UI.geoSvg.innerHTML,
    /<g class="aw-geo-transform-group" data-aw-geo-transform="1" transform="translate\(-180\.00, -95\.00\) scale\(0\.600000\)">/,
    'zoomed <g> transform updates to translate(-180, -95) scale(0.60)'
  );
  // Primary label font-size at k=0.60 is 11.5 / 0.60 = 19.17
  assert.match(UI.geoSvg.innerHTML, /font-size="19\.17"/, 'primary label font-size updates 1/k compensation at k=0.60');
  const veilCx2 = Number(veilEl.getAttribute('cx'));
  const veilR2 = Number(veilEl.getAttribute('r'));
  assert.ok(Math.abs(veilCx2 - (0.60 * 0.5 * 4864 - 180)) < 0.2, 'climate veil cx updates synchronously on zoom/pan');
  assert.ok(veilR2 > veilR1, 'climate veil radius scales up on zoom-in');
  assert.strictEqual(badgeEl.style.left, `${(0.60 * 0.5 * 4864 - 180).toFixed(1)}px`, 'region badge left updates synchronously');
});

test('Map transform Tier 4 guard (#1): estimateMapTransform never overwrites recent live osd-viewport / dom-refs transform', () => {
  const doc = createSimpleMockDoc();
  const canvas = doc.createElement('div');
  const UI = {
    doc,
    canvas,
    overlayHost: null,
    refEls: [],
    k: 0,
    ox: 0,
    oy: 0,
    transformMode: 'none',
    estimated: false
  };

  const host = {
    viewer: {
      viewport: {
        imageToViewerElementCoordinates: pt => ({ x: pt.x * 0.55 - 140, y: pt.y * 0.55 - 85 })
      }
    }
  };

  assert.strictEqual(resolveLiveMapTransform(host, UI, 4864, 2774), true);
  assert.strictEqual(UI.transformMode, 'osd-viewport');
  assert.ok(Math.abs(UI.k - 0.55) < 1e-6);
  assert.strictEqual(UI.ox, -140);
  assert.strictEqual(UI.oy, -85);

  // Simulate transient loss of viewer (< 1500ms): Tier 4 must NOT clobber UI.k/ox/oy, only write UI.estK
  host.viewer = null;
  const fallbackResult = estimateMapTransform(UI, 4864, 2774);
  assert.strictEqual(fallbackResult, false, 'estimateMapTransform refuses to overwrite recent live transform');
  assert.ok(Math.abs(UI.k - 0.55) < 1e-6, 'UI.k remains 0.55');
  assert.strictEqual(UI.ox, -140, 'UI.ox remains -140');
  assert.strictEqual(UI.oy, -85, 'UI.oy remains -85');
  assert.ok(Number.isFinite(UI.estK) && UI.estK > 0, 'bypass UI.estK is still populated');

  // After >1500ms without live refresh, Tier 4 fallback is allowed
  UI._lastLiveTransformAt = Date.now() - 2000;
  assert.strictEqual(estimateMapTransform(UI, 4864, 2774), true, 'stale (>1500ms) transform falls back to contain-fit');
  assert.strictEqual(UI.k, UI.estK);
});

test('Map transform CSS canvas-style (#1): resolveLiveMapTransform tracks .openseadragon-canvas style.transform zoom and pan', () => {
  const doc = createSimpleMockDoc();
  const canvas = doc.createElement('div');
  canvas.clientWidth = 1200;
  canvas.clientHeight = 800;
  const UI = { doc, canvas, overlayHost: null, refEls: [], k: 0, ox: 0, oy: 0, transformMode: 'none' };

  resolveLiveMapTransform({}, UI, 4864, 2774);
  const baseK = UI.k;
  assert.ok(baseK > 0);

  canvas.style.transform = 'translate(-120px, -60px) scale(1.8)';
  assert.strictEqual(resolveLiveMapTransform({}, UI, 4864, 2774), true);
  assert.strictEqual(UI.transformMode, 'canvas-style');
  assert.ok(Math.abs(UI.k - baseK * 1.8) < 1e-5, 'canvas CSS scale(1.8) multiplies k by 1.8');
});

test('Zero English enum leaks (#2) & Monster first-person traveler notes under spoiler gate (#3)', () => {
  assert.strictEqual(formatCodexMonthsDisplay([], [], 'all'), '全年皆可');
  assert.strictEqual(formatCodexMonthsDisplay([], [], 'any'), '全年皆可');
  assert.strictEqual(formatCodexMonthsDisplay([], [], 'every'), '全年皆可');
  assert.strictEqual(formatCodexPeriodsDisplay(['all'], ''), '昼夜皆可');
  assert.strictEqual(formatCodexPeriodsDisplay([], 'all'), '昼夜皆可');
  assert.strictEqual(formatCodexBiomesDisplay(['forest', 'mountain', 'unknown_biome_key'], null, ''), '森林、山地');
  assert.strictEqual(formatCodexBiomesDisplay([], null, 'all'), '全地貌');

  const idInfo = formatCodexEntryIdentity({ name: '迷途兽', category: 'macroCategory' }, 'creature', false);
  assert.strictEqual(idInfo.macroCategory, '未知生物', 'raw English macroCategory fallback is sanitized to Chinese');

  const monster = {
    codexId: 'creature:siren',
    name: '雾海塞壬',
    travelerNoteLabel: '水手手记',
    travelerNote: '第三夜浓雾里，甲板下传来抓挠船板的歌声，切勿应答。',
    fragments: [
      { key: 'definition', label: '核心定义', group: 'field', name: '', text: '栖息于迷雾航道的歌声魔物。' }
    ]
  };

  // Unrevealed: heading "水手手记" is shown with mask, note text MUST NOT leak
  const hiddenHtml = formatCreatureSections(monster, 'journal', {
    mode: 'peek',
    canReveal: true,
    unlocked: false,
    encounter: {},
    manual: {},
    peek: new Set(),
    browseAll: false
  });
  assert.ok(hiddenHtml.includes('data-aw-creature-section="水手手记"'), 'renders 水手手记 section heading');
  assert.ok(hiddenHtml.includes('data-aw-codex-fragment="travelerNote" data-aw-codex-fragment-state="hidden"'), 'travelerNote is masked when unrevealed');
  assert.ok(!hiddenHtml.includes('甲板下传来抓挠船板的歌声'), 'unrevealed monster MUST NOT leak travelerNote prose');

  // Peeked: reveals first-person travelerNote prose
  const peekedHtml = formatCreatureSections(monster, 'journal', {
    mode: 'peek',
    canReveal: true,
    unlocked: false,
    peek: new Set(['travelerNote']),
    browseAll: false
  });
  assert.ok(peekedHtml.includes('甲板下传来抓挠船板的歌声'), 'peeked travelerNote reveals prose');

  // Unlocked (已收录): reveals first-person travelerNote prose
  const unlockedHtml = formatCreatureSections(monster, 'journal', {
    mode: 'peek',
    canReveal: true,
    unlocked: true,
    encounter: { definition: 1 },
    browseAll: false
  });
  assert.ok(unlockedHtml.includes('甲板下传来抓挠船板的歌声'), 'unlocked monster reveals first-person travelerNote prose');
});

test('Left-column directory font scale (#4) & Plant/material compact summary + collapsible details (#5)', () => {
  const codexCss = getAwCodexCss();
  const baseCss = getAwBaseAndCommonCss();
  assert.match(codexCss, /\.aw-dir-group-hdr \{[^}]*padding: 5px 10px;[^}]*margin-top: 4px;[^}]*font-size: calc\(12\.5px \* var\(--aw-font-scale, 1\)\)/);
  assert.match(codexCss, /\.aw-codex-item \{[^}]*contain-intrinsic-size: auto 56px;[^}]*gap: 8px;[^}]*padding: 8px 10px;/);
  assert.match(codexCss, /\.aw-codex-item > \.aw-codex-item-main \{[^}]*font-size: calc\(14px \* var\(--aw-font-scale, 1\)\);[^}]*line-height: 1\.48;/);
  assert.match(codexCss, /\.aw-codex-item > \.aw-codex-item-main > \.aw-note-muted \{[^}]*display: block;[^}]*font-size: calc\(12px \* var\(--aw-font-scale, 1\)\);[^}]*line-height: 1\.45;[^}]*margin-top: 3px;/);
  assert.match(baseCss, /\.aw-tag-pill \{[^}]*font-size: calc\(11px \* var\(--aw-font-scale, 1\)\)/);

  // Font scale presets unified across splitShellUnit, masterControlCodexPage, and mapModulesAndSettings
  assert.deepStrictEqual(CODEX_FONT_SCALE_PRESETS, [
    [0.9, '小'],
    [1, '标准'],
    [1.12, '大'],
    [1.25, '特大']
  ]);
  assert.strictEqual(isCodexFontScalePresetMatch(1.15, 1.12), true, 'legacy 1.15 matches 1.12 大 preset');
  const doc = createSimpleMockDoc();
  const modal = doc.createElement('div');
  const UI = { codexModal: modal, fontScale: 1 };
  applyCodexFontScale(modal, UI, 1.25);
  assert.strictEqual(UI.fontScale, 1.25);
  assert.strictEqual(modal.style.getPropertyValue('--aw-font-scale'), '1.25');

  // Plant/material compact summary + default-collapsed <details>
  const plantEntry = {
    id: 'plant:frost-herb',
    name: '凛霜雪绒草',
    subkind: 'plant',
    fields: { '出现大区': '诺斯加德', '出现子区': '白港', '出现地貌': 'all', '时令': 'all' }
  };
  const pres = {
    probFrac: 0.18,
    guaranteedHere: false,
    activeHere: true,
    randomPoolEligible: true,
    wildAppearChance: 0.34,
    poolShare: 0.5294,
    probabilityReason: 'geography',
    rarityLabel: '偶见',
    rarityLabelSource: 'authored',
    admission: { channel: 'plant_pool', badgeText: 'plant_pool' },
    authoredGeo: { regions: ['诺斯加德'], subRegions: ['白港'], places: [], macroScopes: [] },
    biomeIds: ['snow', 'mountain'],
    allowedMonths: [],
    excludedMonths: []
  };
  const summaryHtml = creatureResourceBuildPublicSummaryHtml(plantEntry, { name: plantEntry.name }, true, true, null, pres, null);
  assert.ok(summaryHtml.includes('data-aw-resource-compact-summary="1"'), 'renders compact summary bar');
  assert.ok(summaryHtml.includes('出没范围：诺斯加德、白港 · 地貌：雪原、山地 · 时令：全年皆可 · 频度：偶见'), 'compact summary merges geo, biome, season, and rarity');
  assert.ok(summaryHtml.includes('<details class="aw-lore-details aw-resource-geo-details" data-aw-resource-geo-details="1">'), 'detailed breakdown is inside default-collapsed <details>');
  assert.ok(summaryHtml.includes('展开产地与演算详情'), 'collapsible summary label is pure Chinese');
  const visibleText = summaryHtml.replace(/<[^>]+>/g, ' ');
  assert.ok(!/[A-Za-z]/.test(visibleText), `visible text must have zero English leaks, got: ${visibleText}`);
});
