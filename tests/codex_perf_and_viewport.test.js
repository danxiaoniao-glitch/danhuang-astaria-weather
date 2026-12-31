const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('codex style modules keep balanced braces after concatenation', () => {
  for (const rel of [
    'src/ui/styles/baseAndCommonStyles.js',
    'src/ui/styles/mapHudStyles.js',
    'src/ui/styles/codexStyles.js',
    'src/ui/styles/studioStyles.js'
  ]) {
    const raw = read(rel);
    let source = '';
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === '/' && raw[i + 1] === '*') { i = raw.indexOf('*/', i + 2); continue; }
      if (raw[i] === '\'' || raw[i] === '"') {
        const quote = raw[i++];
        while (i < raw.length && raw[i] !== quote) { if (raw[i] === '\\') i++; i++; }
        continue;
      }
      source += raw[i];
    }
    let depth = 0;
    for (const ch of source) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      assert.ok(depth >= 0, `${rel} contains an unmatched closing brace`);
    }
    assert.equal(depth, 0, `${rel} must end with balanced braces`);
  }
});

test('build compaction preserves descendant whitespace around CSS template interpolations', () => {
  const buildSource = read('build.js');
  const start = buildSource.indexOf('function compactCssChunk(');
  const end = buildSource.indexOf('function assertNoTopLevelCollisions(', start);
  assert.ok(start >= 0 && end > start, 'compaction helpers are locatable');
  const compactBundleModule = require('node:vm').runInNewContext(
    `${buildSource.slice(start, end)}\ncompactBundleModule;`
  );
  const compacted = compactBundleModule('function css(scope) { return `\n  ${scope} .child { color: red; }\n  ${scope}::before { content: "x"; }\n`; }', 'ui/styles/sample.js');
  assert.match(compacted, /\$\{scope\} \.child/);
  assert.doesNotMatch(compacted, /\$\{scope\}\.child/);
  assert.match(compacted, /\$\{scope\}::before/);
  const bundledCss = read('dist/astaria-weather.bundle.js');
  assert.ok(bundledCss.includes('${S} .aw-book-case { grid-column: 1; grid-row: 2;'), 'built narrow case selector keeps its descendant combinator');
  assert.ok(!bundledCss.includes('${S}.aw-book-case { grid-column: 1; grid-row: 2;'), 'built bundle must not compound the modal and case selectors');
});

test('codex render cache deduplicates domain, presentation, and policy reads', () => {
  const {
    awLoreCreateCodexCache,
    awLoreWithCodexCache,
    awLoreCachedDomainCodex,
    awLoreCachedEvaluatedState,
    awLoreCachedPoolPolicy,
    resolveCodexEntryPresentation
  } = require('../src/ui/units/loreArticleUnit');
  const calls = { codex: 0, evaluated: 0, presentation: 0, policy: 0 };
  const api = {
    codex: {
      getDomainCodex() { calls.codex++; return { unlocked: {} }; },
      getEntryPresentation() { calls.presentation++; return { isRevealed: false }; }
    },
    domains: { getEvaluatedState() { calls.evaluated++; return { rows: [] }; } },
    pool: { getItemPolicy() { calls.policy++; return { mode: 'normal', muted: false }; } }
  };
  const cache = awLoreCreateCodexCache('test');
  awLoreWithCodexCache(cache, () => {
    for (let i = 0; i < 3; i++) {
      awLoreCachedDomainCodex(api, 'creature');
      awLoreCachedEvaluatedState(api, 'creature');
      awLoreCachedPoolPolicy(api, 'creature', 'entry-1');
      resolveCodexEntryPresentation(api, 'creature', { codexId: 'entry-1' }, 'monster');
    }
  });
  assert.deepEqual(calls, { codex: 1, evaluated: 1, presentation: 1, policy: 1 });
});

test('top-level codex host prefers html and clamp uses the real viewport rect', () => {
  const { resolveTopLevelMountHost } = require('../src/ui/host/docBridge');
  const { codexOffsetBounds } = require('../src/ui/units/splitShellUnit');
  const html = { tagName: 'HTML' };
  const body = { tagName: 'BODY' };
  const doc = { documentElement: html, body, fullscreenElement: null };
  assert.equal(resolveTopLevelMountHost(doc), html);
  const fullscreen = { tagName: 'DIV', appendChild() {} };
  doc.fullscreenElement = fullscreen;
  assert.equal(resolveTopLevelMountHost(doc), fullscreen);
  doc.fullscreenElement = null;
  doc.defaultView = { visualViewport: { width: 1000, height: 600, offsetLeft: 0, offsetTop: 0 } };
  const modal = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 300 }) };
  const bounds = codexOffsetBounds(modal, { codexDx: 0, codexDy: 0 }, doc);
  assert.deepEqual(
    { minDx: bounds.minDx, maxDx: bounds.maxDx, minDy: bounds.minDy, maxDy: bounds.maxDy },
    { minDx: -292, maxDx: 292, minDy: -142, maxDy: 142 }
  );
});

test('codex cache buckets survive page switches and selection-only renders', () => {
  const { awLoreCodexCacheSignature, awLoreGetCodexCache } = require('../src/ui/units/loreArticleUnit');
  const UI = { msgId: 7, snapshot: { time: { slot: 1 }, location: 'a' }, _tickRevision: 1 };
  const sig = awLoreCodexCacheSignature(UI);
  const weather = awLoreGetCodexCache(UI, 'weather', sig);
  const phenology = awLoreGetCodexCache(UI, 'phenology', sig);
  assert.notEqual(weather, phenology);
  assert.equal(awLoreGetCodexCache(UI, 'weather', sig), weather);
  UI.snapshot.time.slot = 2;
  UI.snapshot.location = 'b';
  UI._tickRevision = 99;
  assert.equal(awLoreCodexCacheSignature(UI), sig);
  assert.equal(awLoreGetCodexCache(UI, 'weather', sig), weather);
  UI.msgId = 8;
  const nextSig = awLoreCodexCacheSignature(UI);
  assert.notEqual(awLoreGetCodexCache(UI, 'weather', nextSig), weather);
  assert.notEqual(awLoreGetCodexCache(UI, 'phenology', nextSig), phenology);
});

test('codex transform uses integer viewport coordinates without fractional centering', () => {
  const { applyCodexModalTransform } = require('../src/ui/units/splitShellUnit');
  const props = new Map();
  const modal = {
    ownerDocument: { defaultView: { visualViewport: { width: 1000, height: 600, offsetLeft: 0, offsetTop: 0 } } },
    style: { setProperty: (key, value) => props.set(key, value), removeProperty: key => props.delete(key) },
    getBoundingClientRect: () => ({ left: 90, top: 10, width: 821, height: 581 })
  };
  applyCodexModalTransform(modal, { codexDx: 0, codexDy: 0, codexW: 821, codexH: 581 });
  assert.equal(props.get('--aw-codex-left'), '89px');
  assert.equal(props.get('--aw-codex-top'), '10px');
  assert.equal(props.get('--aw-codex-w'), '822px', 'odd desktop width is rounded up so the spread stays even');
  assert.equal(props.get('--aw-codex-h'), '581px');
  assert.equal(props.get('--aw-codex-transform'), 'none');
});

test('codex opens as an integer-aligned grid on odd viewports and odd initial sizes', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const { applyCodexViewportPosition } = require('../src/ui/units/splitShellUnit');
  const css = getAwCodexCss();
  const uiSource = read('src/ui.js');
  assert.doesNotMatch(css, /:not\(\[style\*="none"\]\)/);
  assert.match(css, /#__aw_codex_modal__:not\(\[data-aw-closed="1"\]\):not\(\[style\*="display: none"\]\):not\(\[style\*="display:none"\]\) \{ display: grid !important; \}/);
  assert.doesNotMatch(css, /left: var\(--aw-codex-left, calc\(50%/);
  assert.doesNotMatch(css, /transform: var\(--aw-codex-transform, translate\(-50%, -50%\)\)/);

  const props = new Map();
  const modal = {
    style: {
      display: 'grid',
      setProperty: (key, value) => props.set(key, value),
      removeProperty: key => props.delete(key)
    },
    ownerDocument: { defaultView: { visualViewport: { width: 1281, height: 861, offsetLeft: 0, offsetTop: 0 } } },
    getBoundingClientRect: () => ({ left: 230, top: 140, width: 822, height: 581 })
  };
  applyCodexViewportPosition(modal, { codexDx: 0, codexDy: 0, codexW: 821, codexH: 581 });
  assert.equal(modal.style.display, 'grid');
  assert.equal(props.get('--aw-codex-w'), '822px');
  assert.equal(props.get('--aw-codex-h'), '581px');
  assert.equal(props.get('--aw-codex-left'), '230px');
  assert.equal(props.get('--aw-codex-top'), '140px');
  assert.equal(props.get('--aw-codex-transform'), 'none');
  for (const key of ['--aw-codex-left', '--aw-codex-top', '--aw-codex-w', '--aw-codex-h']) {
    assert.match(props.get(key), /^-?\d+px$/, `${key} must be an integer pixel value`);
  }
  assert.equal((Number.parseInt(props.get('--aw-codex-w'), 10) - 44) % 2, 0, 'spread width must be even after the 28px rail and 16px case chrome');
});

test('floating text overlays settle on integer coordinates without a compositor transform', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const source = read('src/textFloat.js');
  const css = getAwCodexCss();
  assert.match(source, /pop\.style\.left = roundedLeft \+ 'px'; pop\.style\.top = roundedTop \+ 'px'; pop\.style\.transform = 'none'/);
  assert.match(source, /mc\.style\.left = Math\.round\(left\) \+ 'px'; mc\.style\.top = Math\.round\(top\) \+ 'px'; mc\.style\.transform = 'none'/);
  assert.match(css, /data-aw-mobile-drawer="open"[\s\S]*?transform: none; visibility: visible;/);
});

test('creature selection never pins and local reader swap preserves directory nodes', () => {
  const creature = read('src/ui/pages/creatureCodexPage.js');
  assert.doesNotMatch(creature, /pinTop:\s*view\.selected/);
  assert.match(creature, /pinTop:\s*false/);
  const directory = read('src/ui/units/directoryTreeUnit.js');
  assert.match(directory, /function updateCodexReaderSelection/);
  assert.match(directory, /previousPick = String\(readerEl\._awLastEntryKey/);
  assert.match(directory, /setActive\(findPick\(previousPick\), false\)/);
  assert.match(directory, /setActive\(findPick\(nextPick\), true\)/);
});

test('step-5 takeover contracts: 34px centered vertical tabs, integer 12px font, unescaped landmark SVG glyph, non-destructive prewarm, dynamic mini-codex title, and unclipped celsius slider label', () => {
  const codexCss = read('src/ui/styles/codexStyles.js');
  const baseCss = read('src/ui/styles/baseAndCommonStyles.js');
  const mapCss = read('src/ui/styles/mapHudStyles.js');
  const studioCss = read('src/ui/styles/studioStyles.js');
  const landmarksSrc = read('src/ui/map/mapCustomLandmarks.js');
  const registrySrc = read('src/ui/registry/codexPageRegistry.js');
  const textFloatSrc = read('src/textFloat.js');

  assert.match(codexCss, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*28px/);
  assert.match(codexCss, /font:\s*12px\/1\.55/);
  assert.match(codexCss, /#__aw_codex_modal__\s+\.aw-codex-domain-tabs\s*\{[\s\S]*?overflow:\s*visible;/);
  assert.match(codexCss, /#__aw_codex_modal__\s+\.aw-codex-domain-tabs\s+\.aw-chip\s*\{[\s\S]*?display:\s*flex;\s*align-items:\s*center;\s*justify-content:\s*center;/);
  assert.match(codexCss, /\.aw-codex-foot\s*\{[\s\S]*?justify-content:\s*flex-end;/);
  assert.match(codexCss, /\.aw-codex-resize-grip\s*\{[\s\S]*?width:\s*22px;\s*height:\s*22px;[\s\S]*?font-size:\s*12px;/);
  assert.match(baseCss, /backdrop-filter:\s*none;/);
  assert.match(mapCss, /\.aw-custom-pin-head\s+svg\s*\{\s*width:\s*13px;\s*height:\s*13px;/);
  assert.match(studioCss, /\.aw-dev-range-row\s*\{[\s\S]*?minmax\(140px,\s*max-content\)/);
  assert.doesNotMatch(landmarksSrc, /<span class="aw-custom-pin-head">\$\{esc\(glyph\)\}<\/span>/);
  assert.match(landmarksSrc, /<span class="aw-custom-pin-head">\$\{glyph\}<\/span>/);
  assert.doesNotMatch(registrySrc, /replaceChildren\(\.\.\.snapshot/);
  assert.match(textFloatSrc, /<span data-aw-mc-title="1">\$\{esc\(domainLabel\)\}图鉴<\/span>/);
  assert.doesNotMatch(textFloatSrc, /<span data-aw-mc-title="1">\$\{domainLabel\}/);
});

test('syncThemeVariablesTo scans frames in reverse past 30 floors, skips empty [data-page="map"], and updates --aw-host-* and --theme-*', () => {
  const { syncThemeVariablesTo } = require('../src/ui/host/docBridge');
  const makeFrame = (varsObj, hasMap = true) => {
    const mapEl = { tagName: 'DIV' };
    const doc = {
      querySelectorAll: () => (hasMap ? [mapEl] : []),
      querySelector: () => (hasMap ? mapEl : null),
      body: { firstElementChild: mapEl },
      documentElement: {}
    };
    const win = {
      document: doc,
      getComputedStyle: el => ({
        fontFamily: 'serif',
        getPropertyValue: k => (el === mapEl && varsObj && varsObj[k]) ? varsObj[k] : ''
      })
    };
    doc.defaultView = win;
    return win;
  };

  // 34 frames: frame 0 has old parchment theme, frame 32 has dark wine theme, frame 33 has empty [data-page="map"]
  const frames = [];
  frames.push(makeFrame({ '--theme-card-bg': '#faf5ea', '--theme-primary-bg': '#9a7438', '--theme-text-primary': '#2b2117' }));
  for (let i = 1; i < 32; i++) frames.push(makeFrame(null));
  frames.push(makeFrame({ '--theme-card-bg': '#241216', '--theme-primary-bg': '#b91c1c', '--theme-text-primary': '#fde8e8', '--theme-surface-muted': '#33181e' }));
  frames.push(makeFrame({})); // newest frame 33 has [data-page="map"] but empty theme vars -> must be skipped!

  const props = new Map();
  const targetEl = {
    ownerDocument: frames[0].document,
    style: {
      setProperty: (k, v) => props.set(k, v),
      removeProperty: k => props.delete(k)
    }
  };
  const host = { top: { frames, document: frames[0].document } };
  syncThemeVariablesTo(targetEl, frames[0].document, host);

  assert.equal(props.get('--theme-card-bg'), '#241216');
  assert.equal(props.get('--aw-host-card-bg'), '#241216');
  assert.equal(props.get('--theme-primary-bg'), '#b91c1c');
  assert.equal(props.get('--aw-host-brass'), '#b91c1c');
  assert.equal(props.get('--aw-host-ink'), '#fde8e8');
});

test('phenology peek reveals ONLY the single peeked entry in left directory and re-masks on switch', () => {
  const { buildView } = require('../src/ui/pages/phenologyCodexAdapter');
  const UI = {
    phenologyPeekEntryId: 'p1',
    phenologyPeekFields: new Set(['__all__', '__title__'])
  };
  const pageState = { peekFields: UI.phenologyPeekFields };
  const ctx = {
    UI,
    opts: {
      getPhenology: () => ({
        entries: [
          { id: 'p1', name: '霜叶初凝', body: '现象分类：良性\n现象归卷：自然\n景象：霜叶。' },
          { id: 'p2', name: '地脉苦泉', body: '现象分类：恶性\n现象归卷：自然\n景象：苦泉。' }
        ],
        unlocked: {}
      })
    }
  };
  const view = buildView(ctx, pageState, {});
  const row1 = view.filtered.find(r => r.id === 'p1');
  const row2 = view.filtered.find(r => r.id === 'p2');
  assert.equal(row1.peeked, true, 'target entry p1 is peeked');
  assert.equal(row1.revealed, true, 'target entry p1 is revealed');
  assert.equal(row2.peeked, false, 'non-target entry p2 must NOT be peeked');
  assert.equal(row2.revealed, false, 'non-target entry p2 must stay masked as ???');
});




test('narrow viewports drop every stale desktop pixel override and repair a defeated fixed frame', () => {
  const { applyCodexModalTransform, codexIsNarrowViewport, codexEnforceFullscreen } = require('../src/ui/units/splitShellUnit');
  const makeModal = (width, height, rect) => {
    const props = new Map();
    const attrs = new Map();
    return {
      props,
      attrs,
      modal: {
        ownerDocument: { defaultView: { visualViewport: { width, height, offsetLeft: 0, offsetTop: 0, pageLeft: 0, pageTop: 0 }, scrollX: 0, scrollY: 0 } },
        style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) },
        setAttribute: (k, v) => attrs.set(k, v),
        getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
        removeAttribute: k => attrs.delete(k),
        getBoundingClientRect: () => rect
      }
    };
  };

  const wide = makeModal(1280, 800, { left: 216, top: 38, width: 940, height: 660 });
  applyCodexModalTransform(wide.modal, { codexDx: 46, codexDy: -32, codexW: 940, codexH: 660 });
  assert.equal(codexIsNarrowViewport(wide.modal, { codexW: 940, codexH: 660 }), false, '1280x800 with a fitting book is a wide viewport');
  assert.equal(wide.attrs.has('data-aw-narrow'), false, 'wide viewport sets no narrow flag');
  assert.equal(wide.props.get('--aw-codex-w'), '940px', 'wide viewport keeps the cached desktop width');
  assert.match(wide.props.get('--aw-codex-left'), /px$/, 'wide viewport keeps absolute left coordinates');

  const narrow = makeModal(390, 844, { left: 0, top: 0, width: 390, height: 844 });
  applyCodexModalTransform(narrow.modal, { codexDx: 46, codexDy: -32, codexW: 940, codexH: 660 });
  assert.equal(codexIsNarrowViewport(narrow.modal, { codexW: 940, codexH: 660 }), true, '390x844 is a narrow viewport');
  assert.equal(narrow.attrs.get('data-aw-narrow'), '1', 'narrow viewport flags the modal for the narrow stylesheet');
  assert.equal(narrow.attrs.get('data-aw-mobile'), '1', 'narrow viewport flags the modal as mobile');
  for (const key of ['--aw-codex-w', '--aw-codex-h', '--aw-codex-dx', '--aw-codex-dy', '--aw-codex-left', '--aw-codex-top', '--aw-codex-transform']) {
    assert.equal(narrow.props.has(key), false, `narrow viewport clears ${key}`);
  }
  assert.equal(narrow.attrs.has('data-aw-fs-fallback'), false, 'a frame that already covers the viewport needs no repair');

  const pushed = makeModal(390, 844, { left: 0, top: -240, width: 390, height: 844 });
  applyCodexModalTransform(pushed.modal, { codexDx: 0, codexDy: 0, codexW: 940, codexH: 660 });
  assert.equal(pushed.attrs.get('data-aw-fs-fallback'), '1', 'a frame pushed out of the viewport is repaired in page coordinates');
  assert.equal(pushed.props.get('--aw-fs-top'), '0px', 'repair pins the frame to the visual viewport top');
  assert.equal(pushed.props.get('--aw-fs-w'), '390px', 'repair sizes the frame to the visual viewport width');
  assert.equal(pushed.props.get('--aw-fs-h'), '844px', 'repair sizes the frame to the visual viewport height');

  const visualViewport = makeModal(390, 844, { left: 0, top: 0, width: 390, height: 844 });
  visualViewport.modal.ownerDocument.defaultView.visualViewport = { width: 390, height: 820, offsetLeft: 0, offsetTop: 24, pageLeft: 0, pageTop: 24 };
  codexEnforceFullscreen(visualViewport.modal);
  assert.equal(visualViewport.attrs.get('data-aw-fs-fallback'), '1', 'a frame taller than the visual viewport is repaired, not mistaken for an exact cover');
  assert.equal(visualViewport.props.get('--aw-fs-top'), '24px', 'repair respects the visual viewport offset');
  assert.equal(visualViewport.props.get('--aw-fs-h'), '820px', 'repair uses the visible visual viewport height');

  const fit = makeModal(390, 844, { left: 0, top: 0, width: 390, height: 844 });
  codexEnforceFullscreen(fit.modal);
  assert.equal(fit.attrs.has('data-aw-fs-fallback'), false, 'enforce is a no-op when the frame already covers the viewport');

  const sticky = makeModal(390, 844, { left: 0, top: 0, width: 390, height: 844 });
  sticky.attrs.set('data-aw-fs-fallback', '1');
  sticky.props.set('--aw-fs-top', '420px');
  codexEnforceFullscreen(sticky.modal);
  assert.equal(sticky.attrs.get('data-aw-fs-fallback'), '1', 'a repaired frame stays repaired instead of oscillating back to fixed');
  assert.equal(sticky.props.get('--aw-fs-top'), '0px', 'a repaired frame keeps refreshing its page coordinates');

  const oversized = makeModal(1280, 800, { left: 0, top: 0, width: 1280, height: 800 });
  assert.equal(
    codexIsNarrowViewport(oversized.modal, { codexW: 1400, codexH: 900 }),
    true,
    'a cached desktop size that cannot fit the viewport forces the narrow layout'
  );
});

test('narrow codex layout ships for both the media query and the JS narrow flag', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const css = getAwCodexCss();
  const attrStart = css.indexOf('#__aw_codex_modal__[data-aw-narrow="1"] {');
  assert.ok(attrStart > 0, 'attribute-scoped narrow block exists');
  const mediaStart = css.lastIndexOf('@media (max-width: 759px) {', attrStart);
  assert.ok(mediaStart > 0 && mediaStart < attrStart, 'media-query narrow block precedes the attribute block');

  for (const [label, slice] of [['media', css.slice(mediaStart, attrStart)], ['attribute', css.slice(attrStart)]]) {
    assert.match(slice, /position: fixed !important;/, `${label}: narrow modal stays fixed`);
    assert.match(slice, /left: 0 !important; top: 0 !important; right: 0 !important; bottom: 0 !important;/, `${label}: narrow modal pins to the viewport`);
    assert.match(slice, /margin: 0 !important; padding: 4px !important; box-sizing: border-box !important;/, `${label}: narrow modal is a full-viewport frame`);
    assert.match(slice, /transform: none !important/, `${label}: narrow modal never keeps a stale transform`);
    assert.match(slice, /height: 100vh !important; height: 100dvh !important;/, `${label}: narrow modal is full bleed`);
    assert.match(slice, /background: rgba\(14, 10, 7, 0\.84\) !important;/, `${label}: the modal itself carries the dark mask`);
    assert.doesNotMatch(slice, /z-index: -1/, `${label}: no pseudo-element mask that a stacking context could truncate`);
    assert.match(slice, /\[data-aw-fs-fallback="1"\] \{[\s\S]*?position: absolute !important;/, `${label}: runtime repair rule exists`);
    assert.match(slice, /grid-template-rows: 34px minmax\(0, 1fr\)/, `${label}: tabs get their own top row`);
    assert.match(slice, /\.aw-codex-domain-tabs \{[\s\S]*?grid-column: 1; grid-row: 1;/, `${label}: tabs occupy the first row`);
    assert.match(slice, /writing-mode: horizontal-tb/, `${label}: narrow tabs are horizontal`);
    assert.match(slice, /box-sizing: border-box; width: min\(92%, 380px\)/, `${label}: drawer halves share one border-box width`);
    assert.match(slice, /padding: 7px 10px/, `${label}: filter half uses the shared horizontal padding`);
    assert.match(slice, /padding: 8px 10px 16px/, `${label}: list half uses the shared horizontal padding`);
    assert.match(slice, /\.aw-codex-item-main \{ flex: 1 1 100%; min-width: 0; \}/, `${label}: directory titles own a full row`);
    assert.match(slice, /\.aw-codex-head-actions \{[\s\S]*?flex-wrap: nowrap !important;/, `${label}: header actions never wrap into extra rows`);
    assert.match(slice, /\.aw-codex-head \.aw-close-btn \{[\s\S]*?position: absolute; top: 4px; right: 5px;/, `${label}: close button is pinned to the header corner`);
  }
});

test('directory cards expose stable title and badge hooks for the narrow layout', () => {
  const { renderDirectoryTreeHtml } = require('../src/ui/units/directoryTreeUnit');
  const html = renderDirectoryTreeHtml({
    items: [{ id: 'a', title: '极光爆发', badgeHtml: '<span class="aw-tag-pill">本区概率 0%</span>' }]
  });
  assert.match(html, /<span class="aw-codex-item-main"><b>极光爆发<\/b><\/span>/, 'title column carries the stable main hook');
  assert.match(html, /<span class="aw-codex-item-badge"><span class="aw-tag-pill">本区概率 0%<\/span><\/span>/, 'probability badge is wrapped in the stable badge hook');
  assert.doesNotMatch(html, /style="flex:1;min-width:0"/, 'title column no longer hard-codes an inline flex that would beat the narrow rule');
});

test('v2.1.5 tt-tavern fixes: codex font-scale injection, text-rendering: auto, non-destructive image error fallback & Markdown/HTML image URL extraction', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const { getAwBaseAndCommonCss } = require('../src/ui/styles/baseAndCommonStyles');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { renderCodexIllustrationHtml, bindCodexIllustrationEvents } = require('../src/ui/host/overlayManager');
  const { extractImageUrls } = require('../src/loreScanner');

  // 1. Font scale CSS rules & text-rendering: auto
  const codexCss = getAwCodexCss();
  const baseCss = getAwBaseAndCommonCss();
  assert.doesNotMatch(codexCss, /text-rendering:\s*optimizeLegibility/, 'codex modal avoids subpixel kerning blur from optimizeLegibility');
  assert.match(codexCss, /text-rendering:\s*auto;/, 'codex modal uses text-rendering: auto');
  assert.match(codexCss, /#__aw_codex_modal__\s+\.aw-master-input\s*\{[\s\S]*?font-size:\s*calc\(11px\s*\*\s*var\(--aw-font-scale,\s*1\)\)/);
  assert.match(codexCss, /\.aw-cx-cnt\s*\{[\s\S]*?font-size:\s*calc\(10px\s*\*\s*var\(--aw-font-scale,\s*1\)\)/);
  assert.match(codexCss, /\.aw-seg-btn\s*\{[\s\S]*?font-size:\s*calc\(11px\s*\*\s*var\(--aw-font-scale,\s*1\)\)/);
  assert.match(baseCss, /\.aw-chip\s*\{[\s\S]*?font-size:\s*calc\(11px\s*\*\s*var\(--aw-font-scale,\s*1\)\)/);

  // 2. splitShellSync injects --aw-font-scale onto #__aw_codex_modal__
  const modalProps = new Map();
  const modalAttrs = new Map();
  const fakeDoc = {
    defaultView: { innerWidth: 1280, innerHeight: 800 },
    createElement: tag => ({
      tagName: String(tag).toUpperCase(),
      style: { setProperty() {}, removeProperty() {} },
      setAttribute() {},
      removeAttribute() {},
      appendChild() {},
      querySelector: () => null,
      querySelectorAll: () => []
    })
  };
  const fakeModal = {
    ownerDocument: fakeDoc,
    style: {
      display: 'flex',
      setProperty: (k, v) => modalProps.set(k, v),
      removeProperty: k => modalProps.delete(k)
    },
    setAttribute: (k, v) => modalAttrs.set(k, v),
    getAttribute: k => modalAttrs.get(k) || null,
    removeAttribute: k => modalAttrs.delete(k),
    querySelector: () => null,
    querySelectorAll: () => [],
    appendChild() {},
    getBoundingClientRect: () => ({ left: 200, top: 100, width: 880, height: 600 })
  };
  ensureWorkbenchShell(fakeModal, {
    UI: { fontScale: 1.15, codexTheme: 'journal', codexDomain: 'weather' },
    pageRegistry: { listTabs: () => [] }
  });
  assert.equal(modalProps.get('--aw-font-scale'), '1.15', 'codex modal root receives --aw-font-scale from UI.fontScale');

  // 3. Codex illustration onerror keeps .aw-codex-img-box, shows fallback & retry, and never leaks secret URL/name when concealed
  const secretUrl = 'https://i.ibb.co/secret-bucket/099-shadow-beast.webp';
  const secretName = '深渊隐匿真名兽';
  const silHtml = renderCodexIllustrationHtml({
    imageUrl: secretUrl,
    title: secretName,
    concealed: true,
    isPeekedImage: false,
    containMode: true
  });
  assert.match(silHtml, /data-aw-img-box="silhouette"/);
  assert.match(silHtml, /未收录剪影加载失败（宿主网络或图床受限）/);
  assert.doesNotMatch(silHtml, /深渊隐匿真名兽/, 'concealed HTML never includes secret name');

  const makeMockIllustrationContainer = (mode, rawUrl) => {
    const imgAttrs = new Map([['src', rawUrl]]);
    const boxAttrs = new Map([['data-aw-img-box', mode]]);
    const wrapAttrs = new Map(mode === 'silhouette' ? [['data-aw-silhouette-peek', '1']] : [['data-aw-img-zoom', '1']]);
    const imgEl = {
      style: { display: '' },
      getAttribute: k => imgAttrs.get(k) || null,
      setAttribute: (k, v) => { imgAttrs.set(k, v); if (k === 'src') imgEl.src = v; },
      removeAttribute: k => { imgAttrs.delete(k); if (k === 'src') imgEl.src = ''; },
      src: rawUrl
    };
    const retryBtnEl = {
      getAttribute: k => (k === 'data-aw-img-retry' ? '1' : null),
      onclick: null
    };
    const errPanelEl = {
      style: { display: 'none' },
      querySelector: sel => (sel === '[data-aw-img-retry="1"]' ? retryBtnEl : null)
    };
    const zoomBtnEl = { style: { display: '' }, onclick: null };
    const peekBtnEl = { onclick: null };
    const wrapEl = {
      style: { display: '' },
      getAttribute: k => wrapAttrs.get(k) || null,
      setAttribute: (k, v) => wrapAttrs.set(k, v),
      removeAttribute: k => wrapAttrs.delete(k),
      querySelector: sel => {
        if (sel === '.aw-codex-img') return imgEl;
        if (sel === '[data-aw-img-err="1"]') return errPanelEl;
        if (sel === '[data-aw-img-retry="1"]') return retryBtnEl;
        return null;
      },
      remove: () => { throw new Error('wrap.remove() must not be called on image error'); }
    };
    const boxEl = {
      style: { display: '' },
      getAttribute: k => boxAttrs.get(k) || null,
      setAttribute: (k, v) => boxAttrs.set(k, v),
      removeAttribute: k => boxAttrs.delete(k),
      querySelector: sel => {
        if (sel === '.aw-codex-img-wrap' || (sel === '[data-aw-img-zoom="1"]' && mode !== 'silhouette')) return wrapEl;
        if (sel === '.aw-codex-img') return imgEl;
        if (sel === '[data-aw-img-err="1"]') return errPanelEl;
        if (sel === '[data-aw-img-retry="1"]') return retryBtnEl;
        if (sel === '[data-aw-img-zoom-btn="1"]') return zoomBtnEl;
        if (sel === '[data-aw-silhouette-peek-btn="1"]') return peekBtnEl;
        return null;
      },
      remove: () => { throw new Error('box.remove() must not be called on image error'); }
    };
    return {
      container: {
        ownerDocument: {},
        getAttribute: () => null,
        querySelector: sel => (sel === '[data-aw-img-box]' ? boxEl : boxEl.querySelector(sel))
      },
      boxEl,
      wrapEl,
      imgEl,
      errPanelEl,
      retryBtnEl,
      peekBtnEl
    };
  };

  let peekTriggered = 0;
  const silDom = makeMockIllustrationContainer('silhouette', secretUrl);
  bindCodexIllustrationEvents(silDom.container, {
    imageUrl: secretUrl,
    title: secretName,
    concealed: true,
    isPeekedImage: false,
    onToggleImagePeek: val => { if (val) peekTriggered += 1; }
  });
  silDom.imgEl.onerror();
  assert.equal(silDom.boxEl.getAttribute('data-aw-img-error'), '1', 'silhouette box marks error state without removing container');
  assert.equal(silDom.errPanelEl.style.display, 'flex', 'silhouette fallback panel becomes visible');
  assert.equal(silDom.imgEl.src, '', 'concealed failed img clears src attribute so failed URL is not retained in DOM');
  silDom.retryBtnEl.onclick({ target: silDom.retryBtnEl, stopPropagation() {} });
  assert.equal(silDom.boxEl.getAttribute('data-aw-img-error'), null, 'clicking retry clears error state');
  assert.match(silDom.imgEl.src, /_aw_retry=1$/, 'clicking retry reloads image with cache-busting param');
  assert.equal(peekTriggered, 0, 'clicking retry inside silhouette box does not accidentally trigger peek');
  silDom.peekBtnEl.onclick({ target: silDom.peekBtnEl, stopPropagation() {} });
  assert.equal(peekTriggered, 1, 'peek button remains functional after silhouette image error');

  const revHtml = renderCodexIllustrationHtml({
    imageUrl: secretUrl,
    title: '已收录星兽',
    concealed: false,
    isPeekedImage: false
  });
  assert.match(revHtml, /配图加载失败（宿主网络或图床受限）/);
  assert.match(revHtml, /图床：i\.ibb\.co/);

  // 4. extractImageUrls supports plain URL, Markdown ![alt](url) and HTML <img src="url"> only inside image fields
  const mdAndHtmlContent = [
    '测试词条:',
    '  核心定义: 正文里哪怕出现 ![干扰](https://evil.example.com/ignore.png) 或 https://evil.example.com/prose.png 也绝不误抓。',
    '  图鉴配图: ![立绘](https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-weather@main/assets/creatures/001.webp)',
    '    <img src="https://i.ibb.co/demo/002.png" alt="副图">',
    '    https://images.example.test/003.webp'
  ].join('\n');
  assert.deepEqual(extractImageUrls(mdAndHtmlContent), [
    'https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-weather@main/assets/creatures/001.webp',
    'https://i.ibb.co/demo/002.png',
    'https://images.example.test/003.webp'
  ]);
});

test('SillyTavern Dark V 1.0 isolation: syncThemeVariablesTo never leaks --SmartThemeBodyColor onto parchment, enforces atomic bg+ink contrast pairing, and resets host text-shadow', () => {
  const { syncThemeVariablesTo } = require('../src/ui/host/docBridge');
  const { buildCombinedUiStylesheet } = require('../src/ui/styles/uiStyles');

  const makeTarget = ownerDoc => {
    const props = new Map();
    const attrs = new Map();
    return {
      props,
      attrs,
      el: {
        ownerDocument: ownerDoc,
        setAttribute: (k, v) => attrs.set(k, String(v)),
        removeAttribute: k => attrs.delete(k),
        style: {
          setProperty: (k, v) => props.set(k, String(v)),
          removeProperty: k => props.delete(k)
        }
      }
    };
  };

  // 1. Native SillyTavern Dark V 1.0 (only --SmartTheme* vars, body.noShadows, no Astaria status-bar --theme-* frame)
  const stRoot = { tagName: 'HTML' };
  const stBody = { tagName: 'BODY', classList: { contains: cls => cls === 'noShadows' } };
  const stDoc = {
    documentElement: stRoot,
    body: stBody,
    querySelectorAll: () => [],
    querySelector: () => null
  };
  const stWin = {
    document: stDoc,
    getComputedStyle: el => ({
      fontFamily: '"Noto Sans SC", sans-serif',
      getPropertyValue: k => {
        if (el !== stRoot && el !== stBody) return '';
        const stVars = {
          '--SmartThemeBodyColor': '#e2e2e2',
          '--SmartThemeEmColor': '#b8b8b8',
          '--SmartThemeShadowColor': '#000000',
          '--SmartThemeBlurTintColor': 'rgba(23, 23, 23, 0.85)',
          '--SmartThemeBorderColor': 'rgba(255, 255, 255, 0.2)'
        };
        return stVars[k] || '';
      }
    })
  };
  stDoc.defaultView = stWin;

  const target1 = makeTarget(stDoc);
  // Pre-seed stale overrides to ensure fallback atomically clears them
  target1.props.set('--theme-text-primary', '#e2e2e2');
  target1.props.set('--aw-host-ink', '#e2e2e2');
  syncThemeVariablesTo(target1.el, stDoc, { top: { frames: [], document: stDoc }, document: stDoc });

  assert.equal(target1.props.has('--theme-text-primary'), false, 'must not leak --SmartThemeBodyColor into --theme-text-primary');
  assert.equal(target1.props.has('--theme-text-secondary'), false, 'must not leak --SmartThemeBodyColor into --theme-text-secondary');
  assert.equal(target1.props.has('--theme-card-bg'), false, 'must not inject --SmartThemeBlurTintColor into --theme-card-bg');
  assert.equal(target1.props.has('--aw-host-ink'), false, 'stale --aw-host-ink must be cleared on parchment fallback');
  assert.equal(target1.attrs.get('data-aw-no-shadows'), '1', 'mirrors host body.noShadows onto Top-Portal root');

  // 2. Atomic contrast pairing guard: unpaired / translucent / low-contrast status-bar themes must fall back cleanly
  const makeStatusHost = varsObj => {
    const mapEl = { tagName: 'DIV' };
    const doc = {
      documentElement: { tagName: 'HTML' },
      body: { tagName: 'BODY', firstElementChild: mapEl, classList: { contains: () => false } },
      querySelectorAll: () => [mapEl],
      querySelector: () => mapEl
    };
    const win = {
      document: doc,
      getComputedStyle: el => ({
        fontFamily: 'serif',
        getPropertyValue: k => (el === mapEl && varsObj[k]) ? varsObj[k] : ''
      })
    };
    doc.defaultView = win;
    return { doc, host: { top: { frames: [win], document: doc }, document: doc } };
  };

  for (const [label, brokenVars] of [
    ['light ink without card bg', { '--theme-primary-bg': '#9a7438', '--theme-text-primary': '#e2e2e2' }],
    ['light ink on light parchment (contrast < 3.0)', { '--theme-card-bg': '#faf5ea', '--theme-text-primary': '#dcdcdc' }],
    ['dark ink on dark card (contrast < 3.0)', { '--theme-card-bg': '#1e1b18', '--theme-text-primary': '#2b2117' }],
    ['translucent card bg (alpha < 0.55)', { '--theme-card-bg': 'rgba(23, 23, 23, 0.25)', '--theme-text-primary': '#f5efe4' }]
  ]) {
    const { doc, host } = makeStatusHost(brokenVars);
    const t = makeTarget(doc);
    syncThemeVariablesTo(t.el, doc, host);
    assert.equal(t.props.has('--aw-host-card-bg'), false, `${label}: rejects unpaired/low-contrast --aw-host-card-bg`);
    assert.equal(t.props.has('--aw-host-ink'), false, `${label}: rejects unpaired/low-contrast --aw-host-ink`);
    assert.equal(t.props.has('--theme-text-primary'), false, `${label}: never writes orphaned inline --theme-text-primary`);
  }

  // 3. Valid high-contrast dark theme IS accepted atomically with derived secondary ink if raw secondary is unreadable
  {
    const { doc, host } = makeStatusHost({
      '--theme-card-bg': '#1f1714',
      '--theme-text-primary': '#f4ead8',
      '--theme-text-secondary': '#2a201c', // unreadable dark-on-dark secondary -> must be auto-derived
      '--theme-primary-bg': '#c49a52'
    });
    const t = makeTarget(doc);
    syncThemeVariablesTo(t.el, doc, host);
    assert.equal(t.props.get('--aw-host-card-bg'), '#1f1714');
    assert.equal(t.props.get('--aw-host-ink'), '#f4ead8');
    assert.equal(t.props.get('color-scheme'), 'dark');
    assert.match(t.props.get('--aw-host-muted') || '', /^color-mix\(/, 'low-contrast secondary ink is auto-derived from verified primary ink + card bg');
  }

  // 4. Combined CSS isolates host text-shadow across all Top-Portal / HUD / card surfaces and respects body.noShadows
  const css = buildCombinedUiStylesheet();
  assert.match(css, /#__aw_codex_modal__,\s*#__aw_codex_modal__ \*[\s\S]*text-shadow:\s*none;/);
  assert.match(css, /\[data-aw-top-portal="1"\],\s*\[data-aw-top-portal="1"\] \*[\s\S]*text-shadow:\s*none;/);
  assert.match(css, /#__aw_memo_book__,\s*#__aw_memo_book__ \*/);
  assert.match(css, /#__aw_text_popover__,\s*#__aw_text_popover__ \*/);
  assert.match(css, /#__aw_changelog_modal__,\s*#__aw_changelog_modal__ \*/);
  assert.match(css, /\.aw-world-appear-card,\s*\.aw-world-appear-card \*/);
  assert.match(css, /html:has\(body\.noShadows\)\s*#__aw_codex_modal__/);
  assert.match(css, /\[data-aw-no-shadows="1"\],\s*\[data-aw-no-shadows="1"\] \*[\s\S]*text-shadow:\s*none !important;/);
});
