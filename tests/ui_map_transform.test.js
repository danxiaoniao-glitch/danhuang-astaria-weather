'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  estimateMapTransform,
  resolveLiveMapTransform,
  normToCanvasLocalPx,
  normToAnchorPx,
  getCanvasToAnchorTransform
} = require('../src/ui/host/docBridge');
const { createMapSubRegionHighlight } = require('../src/ui/map/mapSubRegionHighlight');
const { createMapVeilAndFx } = require('../src/ui/map/mapVeilAndFx');
const { createMapCustomLandmarks } = require('../src/ui/map/mapCustomLandmarks');
const { createHudAppletRegistry } = require('../src/ui/registry/hudAppletRegistry');
const { getAwMapHudCss } = require('../src/ui/styles/mapHudStyles');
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
  assert.strictEqual(badgeEl.style.getPropertyValue('--aw-bx'), `${(0.60 * 0.5 * 4864 - 180).toFixed(1)}px`, 'region badge compositor offset updates synchronously');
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

test('Map transform CSS canvas-style (#1): resolveLiveMapTransform tracks .openseadragon-canvas style.transform without double-transforming canvas-local UI.k', () => {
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
  assert.ok(Math.abs(UI.k - baseK) < 1e-5, 'canvas-local UI.k stays un-multiplied to prevent double transform on canvas children');
  assert.ok(Math.abs(UI.anchorK - baseK * 1.8) < 1e-5, 'anchor-space UI.anchorK multiplies baseK by CSS scale(1.8)');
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

test('Map dual coordinate spaces (#1 & #2): canvas.offsetTop != 0 and canvas CSS transform keep all 4 overlay layers aligned with zero double-transform', () => {
  const doc = createSimpleMockDoc();
  const anchor = doc.createElement('div');
  anchor.clientWidth = 1280;
  anchor.clientHeight = 800;
  anchor.offsetWidth = 1280;
  anchor.offsetHeight = 800;

  const canvas = doc.createElement('div');
  canvas.clientWidth = 1280;
  canvas.clientHeight = 680;
  canvas.offsetWidth = 1280;
  canvas.offsetHeight = 680;
  canvas.offsetLeft = 0;
  canvas.offsetTop = 120;
  anchor.appendChild(canvas);

  const overlayHost = doc.createElement('div');
  canvas.appendChild(overlayHost);

  const UI = {
    doc,
    canvas,
    overlayHost,
    refEls: [],
    k: 0,
    ox: 0,
    oy: 0,
    estK: 0,
    forecastMode: true,
    continentalMeshOn: true,
    activeHighlightSubId: 'nosgard_whiteport',
    landmarkDisplayMode: 'always',
    mapMarkers: [{ id: 'm1', name: '白港', normName: '白港', normStem: '白港', nx: 0.52, ny: 0.14 }],
    veilMap: {},
    ringMap: {},
    badgeMap: {},
    gradMap: {},
    badgesHost: doc.createElement('div'),
    snapshot: {
      regions: {
        nosgard: { id: 'nosgard', name: '诺斯加德', nx: 0.5, ny: 0.25, hasDisaster: false }
      }
    }
  };
  anchor.appendChild(UI.badgesHost);
  const veilEl = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const ringEl = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const badgeEl = doc.createElement('div');
  UI.veilMap.nosgard = veilEl;
  UI.ringMap.nosgard = ringEl;
  UI.badgeMap.nosgard = badgeEl;

  const host = {
    viewer: {
      viewport: {
        imageToViewerElementCoordinates: pt => ({ x: pt.x * 0.24 + 56, y: pt.y * 0.24 + 12 })
      }
    }
  };

  assert.strictEqual(resolveLiveMapTransform(host, UI, 4864, 2774), true);

  const ctx = {
    UI,
    getUI: () => UI,
    toCanvasPx: (nx, ny) => normToCanvasLocalPx(UI, nx, ny, 4864, 2774),
    toAnchorPx: (nx, ny) => normToAnchorPx(UI, nx, ny, 4864, 2774),
    opts: {
      api: {
        environment: {
          getGeoRevision: () => 1,
          listCustomLandmarks: () => [{ id: 'lm_1', name: '白港灯塔', nx: 0.5, ny: 0.25, pinnedPermanent: true }]
        }
      }
    }
  };
  const subRegionHighlight = createMapSubRegionHighlight(ctx);
  ctx.subRegionHighlight = subRegionHighlight;
  const veilAndFx = createMapVeilAndFx(ctx);
  const customLandmarks = createMapCustomLandmarks(ctx);
  customLandmarks.mount(canvas);

  // Case A: canvas.offsetTop = 120, no CSS transform
  veilAndFx.positionOverlayElements();
  customLandmarks.position();

  const expectedLocalX = 0.24 * 0.5 * 4864 + 56;
  const expectedLocalY = 0.24 * 0.25 * 2774 + 12;
  assert.ok(Math.abs(Number(veilEl.getAttribute('cx')) - expectedLocalX) < 0.2, 'climate veil stays in canvas-local space');
  assert.ok(Math.abs(Number(veilEl.getAttribute('cy')) - expectedLocalY) < 0.2, 'climate veil y stays in canvas-local space');
  assert.ok(Math.abs(parseFloat(badgeEl.style.getPropertyValue('--aw-bx')) - expectedLocalX) < 0.2, 'badge --aw-bx matches anchor x');
  assert.ok(Math.abs(parseFloat(badgeEl.style.getPropertyValue('--aw-by')) - (expectedLocalY + 120)) < 0.2, 'badge --aw-by includes canvas.offsetTop=120');

  // Case B: canvas.style.transform = translate(-30px, -20px) scale(1.2) with transformOrigin = '0 0'
  canvas.style.transformOrigin = '0 0';
  canvas.style.transform = 'translate(-30px, -20px) scale(1.2)';
  resolveLiveMapTransform(host, UI, 4864, 2774);
  veilAndFx.positionOverlayElements();
  customLandmarks.position();

  // Canvas children (geoSvg, veilEl) MUST stay canvas-local (no double transform!)
  assert.match(
    UI.geoSvg.innerHTML,
    /<g class="aw-geo-transform-group" data-aw-geo-transform="1" transform="translate\(56\.00, 12\.00\) scale\(0\.240000\)">/,
    'geoSvg <g> does NOT double-multiply canvas CSS transform'
  );
  assert.ok(Math.abs(Number(veilEl.getAttribute('cx')) - expectedLocalX) < 0.2, 'veilEl cx does NOT double-multiply canvas CSS transform');

  // Anchor children (badgeEl, custom pin) MUST apply canvas offset + canvas CSS transform exactly once
  const expectedAnchorX = expectedLocalX * 1.2 - 30;
  const expectedAnchorY = 120 + expectedLocalY * 1.2 - 20;
  assert.ok(Math.abs(parseFloat(badgeEl.style.getPropertyValue('--aw-bx')) - expectedAnchorX) < 0.25, 'badge --aw-bx matches canvas-to-anchor CSS transform');
  assert.ok(Math.abs(parseFloat(badgeEl.style.getPropertyValue('--aw-by')) - expectedAnchorY) < 0.25, 'badge --aw-by matches canvas.offsetTop + CSS transform');

  const at = getCanvasToAnchorTransform(UI);
  assert.ok(Math.abs(at.sx - 1.2) < 1e-4 && Math.abs(at.tx - (-30)) < 0.1 && Math.abs(at.ty - 100) < 0.1);
});

test('Map viewer-less sync (#3): collectMapRefs resolves both marker style.left/top and marker style.transform', () => {
  const doc = createSimpleMockDoc();
  const canvas = doc.createElement('div');
  canvas.clientWidth = 1280;
  canvas.clientHeight = 800;

  const mk1 = doc.createElement('div');
  const mk2 = doc.createElement('div');
  const mk3 = doc.createElement('div');

  const kTrue = 0.42, oxTrue = -140, oyTrue = -75;
  const pts = [
    { el: mk1, nx: 0.2, ny: 0.2, hw: 9, hh: 9 },
    { el: mk2, nx: 0.8, ny: 0.25, hw: 9, hh: 9 },
    { el: mk3, nx: 0.5, ny: 0.78, hw: 9, hh: 9 }
  ];

  // Subcase 1: style.left / style.top only
  for (const p of pts) {
    p.el.style.left = `${(kTrue * p.nx * 4864 + oxTrue - p.hw).toFixed(2)}px`;
    p.el.style.top = `${(kTrue * p.ny * 2774 + oyTrue - p.hh).toFixed(2)}px`;
    p.el.style.transform = '';
  }
  const UI = { doc, canvas, overlayHost: null, refEls: pts, k: 0, ox: 0, oy: 0, transformMode: 'none' };
  assert.strictEqual(resolveLiveMapTransform({}, UI, 4864, 2774), true);
  assert.strictEqual(UI.transformMode, 'dom-refs');
  assert.ok(Math.abs(UI.k - kTrue) < 1e-3, 'left/top mode solves exact k');
  assert.ok(Math.abs(UI.ox - oxTrue) < 0.5, 'left/top mode solves exact ox');
  assert.ok(Math.abs(UI.oy - oyTrue) < 0.5, 'left/top mode solves exact oy');

  // Subcase 2: style.transform translate(...) only (left/top = 0px)
  const kTrue2 = 0.65, oxTrue2 = -310, oyTrue2 = -190;
  for (const p of pts) {
    p.el.style.left = '0px';
    p.el.style.top = '0px';
    const tx = kTrue2 * p.nx * 4864 + oxTrue2 - p.hw;
    const ty = kTrue2 * p.ny * 2774 + oyTrue2 - p.hh;
    p.el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0px)`;
  }
  assert.strictEqual(resolveLiveMapTransform({}, UI, 4864, 2774), true);
  assert.strictEqual(UI.transformMode, 'dom-refs');
  assert.ok(Math.abs(UI.k - kTrue2) < 1e-3, 'transform-only mode solves exact k');
  assert.ok(Math.abs(UI.ox - oxTrue2) < 0.5, 'transform-only mode solves exact ox');
  assert.ok(Math.abs(UI.oy - oyTrue2) < 0.5, 'transform-only mode solves exact oy');
});

test('Weather badge dynamic zoom scale & mobile 390x844 bottom-bar clearance (#4)', () => {
  const doc = createSimpleMockDoc();
  const anchor = doc.createElement('div');
  anchor.clientWidth = 1280;
  anchor.clientHeight = 800;
  const canvas = doc.createElement('div');
  canvas.clientWidth = 1280;
  canvas.clientHeight = 800;
  anchor.appendChild(canvas);

  const badgesHost = doc.createElement('div');
  anchor.appendChild(badgesHost);
  const badgeEl = doc.createElement('div');
  const UI = {
    doc,
    canvas,
    badgesHost,
    forecastMode: true,
    badgeScale: 1,
    k: 0.2632,
    estK: 0.2632,
    anchorK: 0.2632,
    ox: 0,
    oy: 35,
    veilMap: {},
    ringMap: {},
    badgeMap: { nosgard: badgeEl },
    gradMap: {},
    snapshot: { regions: { nosgard: { id: 'nosgard', name: '诺斯加德', nx: 0.5, ny: 0.25 } } }
  };

  const veilAndFx = createMapVeilAndFx({
    UI,
    getUI: () => UI,
    toCanvasPx: (nx, ny) => normToCanvasLocalPx(UI, nx, ny, 4864, 2774),
    toAnchorPx: (nx, ny) => normToAnchorPx(UI, nx, ny, 4864, 2774)
  });

  veilAndFx.positionOverlayElements();
  const scale1 = Number(badgesHost.style.getPropertyValue('--aw-badge-map-scale'));
  assert.ok(Math.abs(scale1 - 1) < 0.02, `initial desktop map scale should be ~1.0, got ${scale1}`);

  // Zoom in 1.8x -> badge map scale grows smoothly and stays bounded <= 1.45
  UI.k = 0.2632 * 1.8;
  UI.anchorK = UI.k;
  veilAndFx.positionOverlayElements();
  const scaleZoomIn = Number(badgesHost.style.getPropertyValue('--aw-badge-map-scale'));
  assert.ok(scaleZoomIn > scale1 + 0.2 && scaleZoomIn <= 1.45, `zoomed-in badge scale should grow within (1.2, 1.45], got ${scaleZoomIn}`);

  // Mobile 390x844: detailCard dynamically reserves astroBar height so overlap area === 0
  const mAnchor = doc.createElement('div');
  mAnchor.clientWidth = 390;
  mAnchor.clientHeight = 844;
  mAnchor.offsetWidth = 390;
  mAnchor.offsetHeight = 844;
  const detailCard = doc.createElement('div');
  const astroBar = doc.createElement('div');
  astroBar.style.display = 'flex';
  astroBar.offsetHeight = 186;
  astroBar.getBoundingClientRect = () => ({ left: 10, top: 648, width: 370, height: 186, right: 380, bottom: 834 });
  mAnchor.appendChild(detailCard);
  mAnchor.appendChild(astroBar);

  const hudReg = createHudAppletRegistry();
  hudReg.applyCardSizing({
    UI: { detailCard, astroBar, cardWidth: 350, cardMaxHeightPct: 76, fontScale: 1 }
  });
  const bottomClear = parseInt(detailCard.style.getPropertyValue('--aw-detail-bottom-clear'), 10);
  const maxDetailBottom = 46 + (844 - bottomClear);
  const astroTop = 844 - 10 - 186;
  assert.ok(maxDetailBottom <= astroTop, `mobile detail card bottom (${maxDetailBottom}) must stay above astroBar top (${astroTop})`);

  const mapCss = getAwMapHudCss();
  assert.match(mapCss, /--aw-badge-map-scale/, 'mapHudStyles multiplies --aw-badge-scale by --aw-badge-map-scale');
  assert.match(mapCss, /--aw-detail-bottom-clear/, 'mapHudStyles uses --aw-detail-bottom-clear for detail card max-height');
  const badgeRuleMatch = mapCss.match(/\.aw-region-badge\s*\{[^}]*\}/);
  assert.ok(badgeRuleMatch, 'mapHudStyles defines .aw-region-badge rule');
  assert.doesNotMatch(badgeRuleMatch[0], /transition:[^;]*transform/i, '.aw-region-badge must NOT transition transform during map zoom/pan (prevents rubber-band jitter)');
});

test('map pan/zoom anti-jitter: in-place SVG <g> transform update avoids innerHTML teardown and synchronous syncNow avoids +1 frame rAF lag', () => {
  const doc = createSimpleMockDoc();
  const canvas = doc.createElement('div');
  canvas.clientWidth = 1280;
  canvas.clientHeight = 800;
  canvas.offsetWidth = 1280;
  canvas.offsetHeight = 800;

  const UI = {
    doc,
    canvas,
    overlayHost: null,
    k: 0.24,
    anchorK: 0.24,
    ox: 20,
    oy: 15,
    continentalMeshOn: true,
    activeHighlightSubId: 'nosgard_whiteport',
    mapMarkers: [
      { name: '白港', normName: '白港', normStem: '白港', nx: 0.20, ny: 0.25 }
    ],
    snapshot: { currentRegion: { id: 'nw' } }
  };

  const subRegionHighlight = createMapSubRegionHighlight({
    UI,
    getUI: () => UI,
    toCanvasPx: (nx, ny) => [UI.k * nx * 4864 + UI.ox, UI.k * ny * 2774 + UI.oy],
    opts: { api: { environment: { getGeoRevision: () => 1 } } }
  });

  // First render builds SVG DOM
  subRegionHighlight.renderGeoOverlay();
  const svg = UI.geoSvg;
  assert.ok(svg && svg.innerHTML.includes('aw-geo-transform-group'), 'initial render creates transform group');

  // Simulate real browser DOM where svg.querySelector('g[data-aw-geo-transform="1"]') returns a live <g>
  let innerHtmlWrites = 0;
  const originalHtml = svg.innerHTML;
  const liveG = doc.createElement('g');
  liveG.setAttribute('transform', 'translate(20.00, 15.00) scale(0.240000)');
  const liveLabel = doc.createElement('text');
  liveLabel.setAttribute('data-aw-base-font', '11.5');
  liveG.querySelectorAll = sel => (sel.includes('label') ? [liveLabel] : []);
  svg.querySelector = sel => (sel === 'g[data-aw-geo-transform="1"]' ? liveG : null);
  Object.defineProperty(svg, 'innerHTML', {
    get: () => originalHtml,
    set: () => { innerHtmlWrites += 1; },
    configurable: true
  });

  // 10 continuous pan + zoom frames must update <g transform> in-place with ZERO innerHTML teardowns
  for (let i = 1; i <= 10; i++) {
    UI.k = 0.24 + i * 0.03;
    UI.anchorK = UI.k;
    UI.ox = 20 - i * 18;
    UI.oy = 15 - i * 11;
    subRegionHighlight.renderGeoOverlay();
  }
  assert.strictEqual(innerHtmlWrites, 0, 'continuous pan/zoom frames must NOT rebuild svg.innerHTML');
  assert.strictEqual(liveG.getAttribute('transform'), 'translate(-160.00, -95.00) scale(0.540000)', 'live <g> transform tracks latest frame in-place');
  assert.strictEqual(liveLabel.getAttribute('font-size'), (11.5 / 0.54).toFixed(2), 'label font-size updates in-place on zoom');

  // Verify src/ui.js syncNow positions overlays synchronously (no +1 frame rAF deferral behind OSD animation)
  const fs = require('fs');
  const path = require('path');
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui.js'), 'utf8');
  assert.match(uiSrc, /function syncNow\(\)[^}]*veilAndFx\.positionOverlayElements\(\)/, 'syncNow calls veilAndFx.positionOverlayElements() synchronously in the same VSync frame');
  assert.doesNotMatch(uiSrc, /scheduleOverlayPosition/, 'syncNow does not defer overlay positioning to a next-frame requestAnimationFrame');
});

