'use strict';

// Regression coverage for the map/weather performance round (P0 + P1 + P2).
// Every assertion pins a concrete hot-path cost that used to be paid on every
// animation frame or every store/tick refresh.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { resolveLiveMapTransform } = require('../src/ui/host/docBridge');
const { createMapVeilAndFx } = require('../src/ui/map/mapVeilAndFx');
const { createMapSubRegionHighlight } = require('../src/ui/map/mapSubRegionHighlight');
const { getAwMapHudCss } = require('../src/ui/styles/mapHudStyles');
const { getAwBaseAndCommonCss } = require('../src/ui/styles/baseAndCommonStyles');

const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createCreatureDomain } = require('../src/creaturePool');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createWeatherDomain } = require('../src/engine');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');

/* ------------------------------------------------------------------ helpers */

function makeEl(tag = 'div') {
  const attrs = new Map();
  const props = new Map();
  const el = {
    tagName: String(tag).toUpperCase(),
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
    offsetParent: null,
    parentElement: null,
    children: [],
    isConnected: true,
    style: {
      cssText: '',
      transform: '',
      transformOrigin: '',
      left: '',
      top: '',
      display: '',
      visibility: '',
      pointerEvents: '',
      setProperty(k, v) { props.set(k, String(v)); },
      getPropertyValue(k) { return props.get(k) || ''; },
      removeProperty(k) { props.delete(k); }
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'id') el.id = String(v);
      if (k === 'class') el.className = String(v);
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) { child.parentElement = el; el.children.push(child); return child; },
    insertBefore(child) { child.parentElement = el; el.children.push(child); return child; },
    remove() { if (el.parentElement) { const i = el.parentElement.children.indexOf(el); if (i >= 0) el.parentElement.children.splice(i, 1); el.parentElement = null; } },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: el.clientWidth, height: el.clientHeight, right: el.clientWidth, bottom: el.clientHeight }; }
  };
  return el;
}

function makeDoc() {
  return {
    hidden: false,
    createElement: makeEl,
    createElementNS: (_ns, tag) => makeEl(tag),
    body: makeEl('body'),
    documentElement: makeEl('html'),
    defaultView: null
  };
}

function makeCounting2d() {
  const calls = { clip: 0, clearRect: 0, fill: 0, stroke: 0 };
  const ctx2d = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save() {}, restore() {},
    clearRect() { calls.clearRect += 1; },
    beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, ellipse() {}, rect() {},
    fillRect() {},
    arc() {},
    fill() { calls.fill += 1; },
    stroke() { calls.stroke += 1; },
    clip() { calls.clip += 1; }
  };
  return { ctx2d, calls };
}

function makeFxCanvas(ctx2d, w = 1280, h = 800) {
  return { width: w, height: h, style: {}, getContext: () => ctx2d };
}

function makeRafWindow() {
  let nextId = 1;
  const pending = new Map();
  return {
    innerWidth: 1280,
    innerHeight: 800,
    requestAnimationFrame(fn) { const id = nextId++; pending.set(id, fn); return id; },
    cancelAnimationFrame(id) { pending.delete(id); },
    pending,
    frameElement: null
  };
}

function buildFxUi(overrides = {}) {
  const doc = makeDoc();
  const win = makeRafWindow();
  doc.defaultView = win;
  const { ctx2d, calls } = makeCounting2d();
  const UI = Object.assign({
    doc,
    canvas: makeEl('div'),
    forecastMode: true,
    fxLevel: 'dynamic',
    modMapView: true,
    k: 0.25,
    ox: 0,
    oy: 0,
    anchorK: 0.25,
    estK: 0.25,
    veilMap: {}, ringMap: {}, badgeMap: {}, gradMap: {},
    fxCanvas: makeFxCanvas(ctx2d),
    fxParticles: null,
    snapshot: { regions: {} }
  }, overrides);
  UI.canvas.parentElement = makeEl('div');
  UI.canvas.parentElement.appendChild(UI.canvas);
  const ctx = { UI, getUI: () => UI, host: win, toCanvasPx: (nx, ny) => [UI.k * nx * 4864 + UI.ox, UI.k * ny * 2774 + UI.oy] };
  return { UI, doc, win, ctx2d, calls, veilAndFx: createMapVeilAndFx(ctx) };
}

/* --------------------------------------------------------------- P0-1 styles */

test('P0-1: hot-moving map pills and banners no longer force a per-frame backdrop blur composite', () => {
  const css = getAwMapHudCss();
  const badgeRule = css.match(/\.aw-region-badge\s*\{[^}]*\}/)[0];
  assert.doesNotMatch(badgeRule, /backdrop-filter/, '.aw-region-badge must not composite a blur layer every pan/zoom frame');
  const bannerRule = css.match(/\.aw-global-banner\s*\{[^}]*\}/)[0];
  assert.doesNotMatch(bannerRule, /backdrop-filter/, '.aw-global-banner must not composite a blur layer over the live FX canvas');
  // GPU-composited positioning contract
  assert.match(badgeRule, /left:\s*0;\s*top:\s*0/);
  assert.match(badgeRule, /translate3d\(var\(--aw-bx[^)]*\)/);
  assert.match(badgeRule, /will-change:\s*transform/);
});

test('P0-1: disaster pulse animates compositor-only properties and honours prefers-reduced-motion', () => {
  const base = getAwBaseAndCommonCss();
  const hud = getAwMapHudCss();
  assert.doesNotMatch(base, /box-shadow:[^;]*\}/, 'awPulseDisaster must not animate box-shadow (non-composited paint every frame)');
  assert.match(base, /@keyframes awPulseDisasterRing[\s\S]*?opacity[\s\S]*?transform/);
  // the old keyframe dropped --aw-badge-map-scale entirely
  assert.doesNotMatch(base, /scale\(var\(--aw-badge-scale, 1\)\)/);
  assert.match(base, /scale\(calc\(var\(--aw-badge-scale, 1\) \* var\(--aw-badge-map-scale, 1\)\)\)/);
  const reduced = hud.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n      \}/);
  assert.ok(reduced, 'a prefers-reduced-motion block must exist');
  assert.match(reduced[0], /\.aw-region-badge\.aw-region-badge--disaster::after/);
  assert.match(reduced[0], /animation:\s*none\s*!important/);
  assert.match(hud, /\.aw-region-badge\.aw-region-badge--disaster::after/);
});

/* ------------------------------------------------------------- P0-1 FX loop */

test('P0-1: stepFx draws with zero ctx.clip() calls (13 non-rectangular raster clips removed)', () => {
  const icons = ['sun', 'clear_night', 'cloudy', 'partly', 'fog', 'rain', 'thunder', 'snow', 'wind', 'sand_heat', 'celestial', 'grace', 'sovereign', 'magic', 'disaster'];
  const regions = {};
  icons.forEach((icon, i) => {
    regions[`r${i}`] = { nx: 0.05 + i * 0.06, ny: 0.1 + (i % 5) * 0.18, hasDisaster: icon === 'disaster', base: { icon }, special: null };
  });
  const { veilAndFx, calls, UI } = buildFxUi({ snapshot: { regions, eternalNight: true } });
  veilAndFx.stepFx(1000);
  assert.equal(calls.clip, 0, 'no per-region circular clip may remain');
  assert.ok(calls.fill > 0 && calls.stroke > 0, 'weather primitives are still drawn');
  assert.ok(UI.fxParticles && UI.fxParticles.length === 12);
});

test('P0-1: stepFx stops the rAF loop when the tab is hidden and wakeFxLoop resumes it', () => {
  const { veilAndFx, UI, doc, win } = buildFxUi({
    snapshot: { regions: { a: { nx: 0.5, ny: 0.5, base: { icon: 'rain' }, special: null } } }
  });
  veilAndFx.stepFx(1000);
  assert.equal(win.pending.size, 1, 'a visible map keeps the loop alive');

  win.pending.clear();
  doc.hidden = true;
  veilAndFx.stepFx(2000);
  assert.equal(win.pending.size, 0, 'hidden tab must not reschedule');
  assert.equal(UI.fxPaused, true);

  doc.hidden = false;
  UI.rafId = null;
  veilAndFx.wakeFxLoop();
  assert.equal(win.pending.size, 1, 'wakeFxLoop resumes the loop');
});

test('P0-1: stepFx pauses when the map is scrolled out of the viewport', () => {
  const { veilAndFx, UI, win } = buildFxUi({
    snapshot: { regions: { a: { nx: 0.5, ny: 0.5, base: { icon: 'rain' }, special: null } } }
  });
  win.pending.clear();
  UI.canvas.getBoundingClientRect = () => ({ left: 0, top: 5000, width: 1200, height: 800, right: 1200, bottom: 5800 });
  veilAndFx.stepFx(1000);
  assert.equal(win.pending.size, 0, 'off-screen map must not burn FX frames');
  assert.equal(UI.fxPaused, true);
});

/* --------------------------------------------------- P0-2 layout thrashing */

test('P0-2: awComputeContainFit is lazy — the Tier-1 hot path does not re-run it while estSize is warm', () => {
  const doc = makeDoc();
  const canvas = makeEl('div');
  canvas.parentElement = makeEl('div');
  let clientWidthReads = 0;
  Object.defineProperty(canvas, 'clientWidth', { get() { clientWidthReads += 1; return 1200; } });
  Object.defineProperty(canvas, 'clientHeight', { get() { clientWidthReads += 1; return 800; } });

  const UI = { doc, canvas, overlayHost: null, refEls: [], k: 0, ox: 0, oy: 0, transformMode: 'none', estSize: null };
  const host = { viewer: { viewport: { imageToViewerElementCoordinates: pt => ({ x: pt.x * 0.5, y: pt.y * 0.5 }) } } };

  assert.equal(resolveLiveMapTransform(host, UI, 4864, 2774), true);
  assert.equal(UI.transformMode, 'osd-viewport');
  assert.ok(UI.estSize, 'first call seeds the cached contain-fit');
  const seeded = clientWidthReads;

  for (let i = 0; i < 20; i++) assert.equal(resolveLiveMapTransform(host, UI, 4864, 2774), true);
  const warm = clientWidthReads - seeded;

  // Force staleness (what resizeFxCanvas() does when the container size changes) and
  // confirm the fit is only recomputed then.
  UI._estSizeStale = true;
  assert.equal(resolveLiveMapTransform(host, UI, 4864, 2774), true);
  const afterStale = clientWidthReads - seeded - warm;
  assert.ok(afterStale > warm / 20, `a stale size must re-run the contain fit (warm/frame=${warm / 20}, stale=${afterStale})`);
  assert.equal(UI._estSizeStale, false);
});

test('P0-2: OSD viewport hook listens to update-viewport only (no double fire per frame)', () => {
  const doc = makeDoc();
  const canvas = makeEl('div');
  canvas.parentElement = makeEl('div');
  const UI = { doc, canvas, overlayHost: null, refEls: [], k: 0, ox: 0, oy: 0, transformMode: 'none', estSize: { w: 1200, h: 800 } };
  const added = [];
  const viewer = {
    viewport: { imageToViewerElementCoordinates: pt => ({ x: pt.x * 0.5, y: pt.y * 0.5 }) },
    addHandler: (name, fn) => added.push(name),
    removeHandler() {}
  };
  resolveLiveMapTransform({ viewer }, UI, 4864, 2774, () => {});
  assert.deepEqual(added, ['update-viewport']);
});

test('P0-2: positionOverlayElements keeps exactly one canvas->anchor measurement after the geo writes', () => {
  const doc = makeDoc();
  const anchor = makeEl('div');
  const canvas = makeEl('div');
  anchor.appendChild(canvas);
  let canvasOffsetReads = 0;
  Object.defineProperty(canvas, 'offsetLeft', { get() { canvasOffsetReads += 1; return 0; } });
  Object.defineProperty(canvas, 'offsetTop', { get() { canvasOffsetReads += 1; return 0; } });

  const UI = {
    doc, canvas, overlayHost: null, refEls: [], k: 0, ox: 0, oy: 0, transformMode: 'none',
    forecastMode: true, estK: 0.25, anchorK: 0.25, badgesHost: makeEl('div'),
    veilMap: {}, ringMap: {}, badgeMap: {}, gradMap: {},
    snapshot: { regions: { a: { nx: 0.5, ny: 0.5, base: { icon: 'rain' }, special: null } } }
  };
  anchor.appendChild(UI.badgesHost);
  let pinReads = 0;
  const veilAndFx = createMapVeilAndFx({
    UI, getUI: () => UI,
    toCanvasPx: (nx, ny) => [UI.k * nx * 4864 + UI.ox, UI.k * ny * 2774 + UI.oy],
    customLandmarks: { position: () => { pinReads += 1; } }
  });

  const before = canvasOffsetReads;
  veilAndFx.positionOverlayElements();
  const reads = canvasOffsetReads - before;
  assert.ok(reads >= 2 && reads <= 4, `one getCanvasToAnchorTransform() measurement only (got ${reads} box reads)`);
  assert.equal(pinReads, 1, 'customLandmarks.position() runs once and receives the shared transform');
});

test('P0-2: sub-region envelope paths use non-scaling-stroke so zoom never rewrites 53 stroke widths', () => {
  const doc = makeDoc();
  const canvas = makeEl('div');
  const overlayHost = makeEl('div');
  canvas.appendChild(overlayHost);
  const UI = {
    doc, canvas, overlayHost, k: 0.24, ox: 20, oy: 15, anchorK: 0.24,
    continentalMeshOn: true, activeHighlightSubId: '', mapMarkers: [], snapshot: { currentRegion: { id: 'nw' } }
  };
  const sub = createMapSubRegionHighlight({
    UI, getUI: () => UI,
    toCanvasPx: (nx, ny) => [UI.k * nx * 4864 + UI.ox, UI.k * ny * 2774 + UI.oy],
    opts: { api: { environment: { getGeoRevision: () => 1 } } }
  });
  sub.renderGeoOverlay();
  const html = UI.geoSvg.innerHTML;
  assert.match(html, /vector-effect="non-scaling-stroke"/);
  assert.match(html, /class="aw-geo-envelope[^"]*"[^>]*stroke-width="(2\.4|1\.3)"/);
  assert.doesNotMatch(html, /stroke-width="\d+\.\d\d"[^>]*stroke-linejoin/, 'stroke widths must stay constant screen pixels');
});

/* --------------------------------------------------------- P1-1 / P2 caches */

test('P2: renderAstroBar skips the DOM rewrite when the markup is unchanged', () => {
  const doc = makeDoc();
  const astroBar = makeEl('div');
  let writes = 0;
  let stored = '';
  Object.defineProperty(astroBar, 'innerHTML', {
    get() { return stored; },
    set(v) { writes += 1; stored = String(v); },
    configurable: true
  });
  astroBar.querySelector = () => null;
  astroBar.querySelectorAll = () => [];
  const UI = {
    doc, astroBar, modMapView: true, forecastMode: true, astroCollapsed: false, iconMode: 'svg',
    snapshot: {
      awaitingWorldTime: false,
      time: { era: '星环纪元', year: 488, month: 4, day: 7, seasonLabel: '春', periodLabel: '夜' },
      celestial: { redMoon: {}, silverMoon: {}, blueMoon: {}, upcoming: [] },
      eternalNight: false,
      globalPhenomena: [{ name: '测试天象', kind: 'mana', icon: 'celestial', summary: 's' }]
    }
  };
  const veilAndFx = createMapVeilAndFx({ UI, getUI: () => UI, opts: {} });
  veilAndFx.renderAstroBar();
  assert.equal(writes, 1);
  veilAndFx.renderAstroBar();
  veilAndFx.renderAstroBar();
  assert.equal(writes, 1, 'identical markup must not tear down and rebuild the bar');
});

test('P2: store.subscribe no longer force-rebuilds every panel on every topic', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui.js'), 'utf8');
  const handler = src.slice(src.indexOf('store.subscribe('), src.indexOf('}) : null;', src.indexOf('store.subscribe(')));
  assert.doesNotMatch(handler, /renderAll\(true\)/, 'subscribe must dispatch force by topic, not unconditionally');
  assert.match(handler, /const force = list\.includes\('catalog'\)/);
  assert.match(handler, /themeSig\(\) !== before/);
  assert.match(handler, /UI\._skipNextTickRender = true/, 'the following tick must not re-run renderAll for the same revision');
});

/* --------------------------------------------------- P1-1 backend snapshot */

function runtimeFixture() {
  const vars = { astaria_weather_seed: 'perf-opt-seed' };
  const statData = Object.freeze({ 世界: Object.freeze({ 时间: '489年5月5日 12:00', 地点: '风信子城' }) });
  const chat = [{ role: 'user', message: '出发' }, { role: 'assistant', message: '<gametxt>继续前行。</gametxt>' }];
  const host = {
    getLastMessageId: () => chat.length - 1,
    getChatMessages: () => chat,
    getVariables: opt => (opt && opt.type === 'message' ? { stat_data: statData } : vars),
    insertOrAssignVariables(patch) { Object.assign(vars, patch); },
    getGlobalWorldbookNames: () => ['测试世界书'],
    getWorldbook: () => []
  };
  const chatVars = createChatVarVault(host);
  const domains = createDomainRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  for (const domain of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions), createMaterialDomain()]) domains.registerDomain(domain);
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem() {} });
  const injection = createInjectionRegistry();
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: t => String(t || '').length });
  const runtime = createTurnRuntime({
    h: chatVars.host, STATE: { creature: { entries: [] }, bridgeResult: { ok: false } }, chatVars,
    domains, pools, injection, coordinator, readers: createHostReaders(chatVars.host), isActive: () => true,
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions,
    prefsStore: { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({}) }
  });
  return { vars, runtime, api: runtime.astariaApi, floor: chat.length - 1 };
}

test('P1-1: getFloorSnapshot returns the already-computed live snapshot for the current floor', async () => {
  const { runtime, api, floor } = runtimeFixture();
  await runtime.syncLatest(true);
  const live = api.store.getSnapshot();
  assert.equal(api.store.getFloorSnapshot(floor), live, 'no continent-wide recompute for the floor the UI is showing');
  assert.equal(api.store.getFloorSnapshot(floor, { computeFallback: true }), live);
  assert.equal(api.store.getFloorSnapshot(floor + 5), null, 'unknown floors still behave as before');
});

test('P1-1: getRegionDetailView is memoized per (snapshot, region, subRegion) and deep-frozen', async () => {
  const { runtime, api } = runtimeFixture();
  await runtime.syncLatest(true);
  const snap = api.store.getSnapshot();
  const rid = snap.currentRegion.id;
  const sid = snap.currentSubRegion.id;
  const first = api.environment.getRegionDetailView(rid, sid, snap);
  const second = api.environment.getRegionDetailView(rid, sid, snap);
  assert.equal(first, second, 'repeat reads must hit the WeakMap fast path');
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.subRegions));
  const other = api.environment.getRegionDetailView(rid, '', snap);
  assert.notEqual(other, first, 'a different subRegion key is a different view');
});
