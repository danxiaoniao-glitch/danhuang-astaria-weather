const CODEX_THEMES = [
  ['journal', '手札'],
  ['parchment', '卷轴'],
  ['archive', '星穹'],
  ['minimal', '纯文']
];

const CODEX_SIZE_PRESETS = [
  { id: 'default', label: '标准', width: null, height: null },
  { id: 'wide', label: '宽屏', width: 1040, height: 700 },
  { id: 'large', label: '巨幅', width: 1280, height: 840 },
  { id: 'max', label: '铺满', width: 'max', height: 'max' },
  { id: 'center', label: '居中', width: 'keep', height: 'keep' }
];

const CODEX_FONT_SCALE_PRESETS = [
  [0.9, '小'],
  [1, '标准'],
  [1.12, '大'],
  [1.25, '特大']
];

const CODEX_RESIZE_EDGES = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];

const CODEX_HERO_SEEN_KEY = 'aw_codex_hero_seen_v2_0_0';
const CODEX_NARROW_MAX_WIDTH = 760;
const CODEX_NARROW_INLINE_VARS = [
  '--aw-codex-w', '--aw-codex-h', '--aw-codex-dx', '--aw-codex-dy',
  '--aw-codex-left', '--aw-codex-top', '--aw-codex-transform'
];


function codexViewportMetrics(doc) {
  const win = doc && doc.defaultView;
  const vv = win && win.visualViewport;
  const width = Number(vv && vv.width) > 0 ? Number(vv.width) : (Number(doc?.documentElement?.clientWidth || win?.innerWidth) || 1200);
  const height = Number(vv && vv.height) > 0 ? Number(vv.height) : (Number(doc?.documentElement?.clientHeight || win?.innerHeight) || 800);
  return { width, height, left: Number(vv && vv.offsetLeft) || 0, top: Number(vv && vv.offsetTop) || 0 };
}

function codexNormalizeDesktopSize(width, height, maxWidth) {
  let normalizedWidth = Math.round(width);
  let normalizedHeight = Math.round(height);
  if (Number.isFinite(maxWidth) && maxWidth > 0 && normalizedWidth > maxWidth) normalizedWidth = Math.floor(maxWidth);
  // Desktop shell geometry subtracts an even 44px (28px ribbon rail + 16px case padding/border).
  // Keeping the outer width even therefore keeps the spread and both 1fr pages on integer edges.
  if (normalizedWidth % 2 !== 0) {
    normalizedWidth += (Number.isFinite(maxWidth) && maxWidth > 0 && normalizedWidth + 1 > maxWidth) ? -1 : 1;
  }
  return { width: normalizedWidth, height: normalizedHeight };
}

function codexOffsetBounds(codexModal, UI, doc, sizeOverride) {
  const viewport = codexViewportMetrics(doc);
  const maxAllowedW = viewport.width > 0 ? Math.max(320, Math.floor(viewport.width - 24)) : 0;
  const rect = typeof codexModal?.getBoundingClientRect === 'function' ? codexModal.getBoundingClientRect() : null;
  const width = sizeOverride && sizeOverride.width > 0 ? sizeOverride.width : (Number(UI?.codexW) > 0 ? Number(UI.codexW) : (rect && rect.width > 0 ? rect.width : Math.min(820, maxAllowedW || 820)));
  const height = sizeOverride && sizeOverride.height > 0 ? sizeOverride.height : (Number(UI?.codexH) > 0 ? Number(UI.codexH) : (rect && rect.height > 0 ? rect.height : Math.min(580, Math.max(260, viewport.height - 24))));
  const size = codexNormalizeDesktopSize(width, height, maxAllowedW);
  const baseLeft = viewport.left + (viewport.width - size.width) / 2;
  const baseTop = viewport.top + (viewport.height - size.height) / 2;
  return {
    viewport, width: size.width, height: size.height,
    minDx: viewport.left + 8 - baseLeft,
    maxDx: viewport.left + viewport.width - 8 - baseLeft - size.width,
    minDy: viewport.top + 8 - baseTop,
    maxDy: viewport.top + viewport.height - 8 - baseTop - size.height
  };
}

function codexViewportWidthCandidates(doc, UI) {
  const widths = [];
  const push = value => {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) widths.push(n);
  };
  const win = doc && doc.defaultView;
  const pushWin = w => {
    try { push(w && w.visualViewport && w.visualViewport.width); } catch (e) { /* ignore */ }
    try { push(w && w.innerWidth); } catch (e) { /* ignore */ }
    try { push(w && w.document && w.document.documentElement && w.document.documentElement.clientWidth); } catch (e) { /* ignore */ }
    try { push(w && w.screen && w.screen.width); } catch (e) { /* ignore */ }
  };
  try { push(doc && doc.documentElement && doc.documentElement.clientWidth); } catch (e) { /* ignore */ }
  pushWin(win);
  try {
    const topWin = win && win.top;
    if (topWin && topWin !== win) pushWin(topWin);
  } catch (e) { /* cross-origin */ }
  try {
    const mapWin = UI && UI.doc && UI.doc.defaultView;
    if (mapWin && mapWin !== win) pushWin(mapWin);
  } catch (e) { /* cross-origin */ }
  try {
    const hostWin = UI && UI.host && (UI.host.top || UI.host);
    if (hostWin && hostWin !== win && typeof hostWin === 'object') pushWin(hostWin);
  } catch (e) { /* cross-origin */ }
  return widths;
}

function codexIsNarrowViewport(codexModal, UI) {
  const doc = codexModal && codexModal.ownerDocument;
  const win = doc && doc.defaultView;
  const widths = codexViewportWidthCandidates(doc, UI);
  const minWidth = widths.length ? Math.min.apply(null, widths) : 0;
  if (minWidth > 0 && minWidth < CODEX_NARROW_MAX_WIDTH) return true;
  if (!widths.length) {
    try {
      if (win && typeof win.matchMedia === 'function' && win.matchMedia('(max-width: 759px)').matches === true) return true;
    } catch (e) { /* ignore */ }
    return false;
  }
  // A cached desktop size that cannot fit the current viewport must never be honoured:
  // it is what pushes the book out of the screen when a phone inherits desktop residue.
  try {
    const metrics = codexViewportMetrics(doc);
    const w = Number(UI && UI.codexW) > 0 ? Number(UI.codexW) : Math.min(820, Math.max(320, metrics.width - 24));
    const h = Number(UI && UI.codexH) > 0 ? Number(UI.codexH) : Math.min(580, Math.max(260, metrics.height - 24));
    if (metrics.width > 0 && metrics.height > 0 && (w > metrics.width - 16 || h > metrics.height - 16)) return true;
  } catch (e) { /* ignore */ }
  return false;
}

function codexSyncNarrowFlags(codexModal, UI) {
  if (!codexModal || typeof codexModal.setAttribute !== 'function') return false;
  const narrow = codexIsNarrowViewport(codexModal, UI);
  if (narrow) {
    codexModal.setAttribute('data-aw-narrow', '1');
    codexModal.setAttribute('data-aw-mobile', '1');
  } else {
    if (typeof codexModal.removeAttribute === 'function') {
      codexModal.removeAttribute('data-aw-narrow');
      codexModal.removeAttribute('data-aw-mobile');
    } else {
      codexModal.setAttribute('data-aw-narrow', '0');
      codexModal.setAttribute('data-aw-mobile', '0');
    }
    if (typeof codexModal.removeAttribute === 'function') codexModal.removeAttribute('data-aw-fs-fallback');
    else codexModal.setAttribute('data-aw-fs-fallback', '0');
  }
  return narrow;
}

function codexViewportSize(doc) {
  const win = doc && doc.defaultView;
  const vv = win && win.visualViewport;
  const width = Number(vv && vv.width) > 0 ? Number(vv.width) : (Number(doc?.documentElement?.clientWidth || win?.innerWidth) || 0);
  const height = Number(vv && vv.height) > 0 ? Number(vv.height) : (Number(doc?.documentElement?.clientHeight || win?.innerHeight) || 0);
  return { width, height, win, vv };
}

// Narrow mode asks CSS for a full-viewport frame. If position:fixed is defeated
// (transformed ancestor, scrolled layout viewport, zoomed visual viewport) the frame
// silently lands somewhere else, so measure it and repair it in page coordinates.
function codexEnforceFullscreen(codexModal) {
  if (!codexModal || typeof codexModal.getBoundingClientRect !== 'function') return false;
  const doc = codexModal.ownerDocument;
  const { width, height, win, vv } = codexViewportSize(doc);
  if (!win || !width || !height) return false;
  let rect = null;
  try { rect = codexModal.getBoundingClientRect(); } catch (e) { return false; }
  if (!rect || (rect.width === 0 && rect.height === 0)) return false;
  const right = Number.isFinite(rect.right) ? rect.right : rect.left + rect.width;
  const bottom = Number.isFinite(rect.bottom) ? rect.bottom : rect.top + rect.height;
  const covers = rect.left <= 1 && rect.top <= 1 && right >= width - 1 && right <= width + 1 && bottom >= height - 1 && bottom <= height + 1;
  const style = codexModal.style;
  const setVar = (key, value) => {
    if (style && typeof style.setProperty === 'function') style.setProperty(key, value);
  };
  const clearVar = key => {
    if (style && typeof style.removeProperty === 'function') style.removeProperty(key);
    else if (style && typeof style.setProperty === 'function') style.setProperty(key, '');
  };
  // Once repaired, stay repaired: a repaired frame covers the viewport by construction, so
  // re-testing "does it cover?" would clear the repair and start an oscillation.
  const fallbackActive = typeof codexModal.getAttribute === 'function' && codexModal.getAttribute('data-aw-fs-fallback') === '1';
  if (covers && !fallbackActive) {
    ['--aw-fs-left', '--aw-fs-top', '--aw-fs-w', '--aw-fs-h'].forEach(clearVar);
    return false;
  }
  const scrollX = Number(vv && vv.pageLeft) || Number(win.scrollX) || Number(win.pageXOffset) || 0;
  const scrollY = Number(vv && vv.pageTop) || Number(win.scrollY) || Number(win.pageYOffset) || 0;
  codexModal.setAttribute('data-aw-fs-fallback', '1');
  setVar('--aw-fs-left', `${Math.round(scrollX)}px`);
  setVar('--aw-fs-top', `${Math.round(scrollY)}px`);
  setVar('--aw-fs-w', `${Math.round(width)}px`);
  setVar('--aw-fs-h', `${Math.round(height)}px`);
  return true;
}

function codexComputeMaxSize(viewport) {
  const vw = Number(viewport && viewport.width) || 1200;
  const vh = Number(viewport && viewport.height) || 800;
  const capW = Math.max(480, Math.floor(vw - 24));
  const capH = Math.max(340, Math.floor(vh - 24));
  const targetW = Math.min(capW, Math.max(480, Math.round(vw * 0.92)));
  const targetH = Math.min(capH, Math.max(340, Math.round(vh * 0.90)));
  return codexNormalizeDesktopSize(targetW, targetH, capW);
}

function codexClampDesktopSizeToViewport(doc, UI) {
  if (!UI) return;
  const viewport = codexViewportMetrics(doc);
  if (!(viewport.width >= CODEX_NARROW_MAX_WIDTH && viewport.height >= 400)) return;
  const capW = codexNormalizeDesktopSize(Math.max(480, Math.floor(viewport.width - 24)), 0, Math.max(480, Math.floor(viewport.width - 24))).width;
  const capH = Math.max(340, Math.floor(viewport.height - 24));
  if (UI.codexMaximized) {
    const maxed = codexComputeMaxSize(viewport);
    UI.codexW = maxed.width;
    UI.codexH = maxed.height;
    UI.codexDx = 0;
    UI.codexDy = 0;
    return;
  }
  if (Number.isFinite(UI.codexW) && UI.codexW > capW) UI.codexW = capW;
  if (Number.isFinite(UI.codexH) && UI.codexH > capH) UI.codexH = capH;
}

function codexResolveSizePresetId(UI) {
  if (!UI) return 'default';
  if (UI.codexMaximized) return 'max';
  if (!Number.isFinite(UI.codexW) && !Number.isFinite(UI.codexH)) return 'default';
  if (Math.abs((UI.codexW || 0) - 1040) <= 6 && Math.abs((UI.codexH || 0) - 700) <= 6) return 'wide';
  if (Math.abs((UI.codexW || 0) - 1280) <= 6 && Math.abs((UI.codexH || 0) - 840) <= 6) return 'large';
  return 'custom';
}

function applyCodexSizePreset(codexModal, UI, presetId, opts) {
  if (!UI) return;
  const o = opts || {};
  const doc = o.doc || (codexModal && codexModal.ownerDocument) || UI.hostDoc || UI.doc;
  const viewport = codexViewportMetrics(doc);
  const capW = codexNormalizeDesktopSize(Math.max(480, Math.floor(viewport.width - 24)), 0, Math.max(480, Math.floor(viewport.width - 24))).width;
  const capH = Math.max(340, Math.floor(viewport.height - 24));
  if (presetId === 'center') {
    UI.codexDx = 0;
    UI.codexDy = 0;
  } else if (presetId === 'default') {
    UI.codexW = null;
    UI.codexH = null;
    UI.codexDx = 0;
    UI.codexDy = 0;
    UI.codexMaximized = false;
    UI.codexRestoreBox = null;
  } else if (presetId === 'max') {
    if (!UI.codexMaximized) {
      UI.codexRestoreBox = {
        w: Number.isFinite(UI.codexW) && UI.codexW > 0 ? UI.codexW : null,
        h: Number.isFinite(UI.codexH) && UI.codexH > 0 ? UI.codexH : null,
        dx: Number.isFinite(UI.codexDx) ? UI.codexDx : 0,
        dy: Number.isFinite(UI.codexDy) ? UI.codexDy : 0
      };
    }
    const maxed = codexComputeMaxSize(viewport);
    UI.codexW = maxed.width;
    UI.codexH = maxed.height;
    UI.codexDx = 0;
    UI.codexDy = 0;
    UI.codexMaximized = true;
  } else {
    const preset = CODEX_SIZE_PRESETS.find(p => p.id === presetId && Number.isFinite(p.width) && Number.isFinite(p.height));
    if (preset) {
      const sz = codexNormalizeDesktopSize(
        Math.max(480, Math.min(capW, preset.width)),
        Math.max(340, Math.min(capH, preset.height)),
        capW
      );
      UI.codexW = sz.width;
      UI.codexH = sz.height;
      UI.codexDx = 0;
      UI.codexDy = 0;
      UI.codexMaximized = false;
      UI.codexRestoreBox = null;
    }
  }
  if (codexModal) applyCodexModalTransform(codexModal, UI);
  const saveFn = o.savePrefs || (o.ctx && o.ctx.savePrefs);
  if (typeof saveFn === 'function') saveFn();
}

function toggleCodexMaximize(codexModal, UI, opts) {
  if (!UI) return false;
  const o = opts || {};
  const doc = o.doc || (codexModal && codexModal.ownerDocument) || UI.hostDoc || UI.doc;
  if (UI.codexMaximized) {
    const rb = UI.codexRestoreBox;
    UI.codexMaximized = false;
    UI.codexW = rb && Number.isFinite(rb.w) && rb.w > 0 ? rb.w : null;
    UI.codexH = rb && Number.isFinite(rb.h) && rb.h > 0 ? rb.h : null;
    UI.codexDx = rb && Number.isFinite(rb.dx) ? rb.dx : 0;
    UI.codexDy = rb && Number.isFinite(rb.dy) ? rb.dy : 0;
    UI.codexRestoreBox = null;
    codexClampDesktopSizeToViewport(doc, UI);
    if (codexModal) applyCodexModalTransform(codexModal, UI);
    const saveFn = o.savePrefs || (o.ctx && o.ctx.savePrefs);
    if (typeof saveFn === 'function') saveFn();
    return false;
  }
  applyCodexSizePreset(codexModal, UI, 'max', o);
  return true;
}

function isCodexFontScalePresetMatch(curScale, presetScale) {
  const cur = Number.isFinite(Number(curScale)) ? Number(curScale) : 1;
  const target = Number(presetScale);
  if (Math.abs(target - 0.9) < 0.01) return cur < 0.95;
  if (Math.abs(target - 1) < 0.01) return cur >= 0.95 && cur < 1.06;
  if (Math.abs(target - 1.12) < 0.01) return cur >= 1.06 && cur < 1.19;
  if (Math.abs(target - 1.25) < 0.01) return cur >= 1.19;
  return Math.abs(cur - target) < 0.03;
}

function applyCodexFontScale(codexModal, UI, scale, opts) {
  if (!UI || !Number.isFinite(Number(scale))) return;
  const o = opts || {};
  const rawNum = Number(scale);
  const normalized = Math.abs(rawNum - 1.15) < 0.01 ? 1.12 : rawNum;
  const clamped = Math.max(0.85, Math.min(1.25, Number(normalized.toFixed(2))));
  UI.fontScale = clamped;
  const modalEl = codexModal || UI.codexModal;
  if (modalEl && modalEl.style && typeof modalEl.style.setProperty === 'function') {
    modalEl.style.setProperty('--aw-font-scale', String(clamped));
  }
  if (UI.overlayHost && UI.overlayHost.style && typeof UI.overlayHost.style.setProperty === 'function') {
    UI.overlayHost.style.setProperty('--aw-font-scale', String(clamped));
  }
  if (o.ctx && typeof o.ctx.patchSharedPrefs === 'function') {
    try { o.ctx.patchSharedPrefs({ fontScale: clamped }); } catch (e) { /* ignore */ }
  }
  const saveFn = o.savePrefs || (o.ctx && o.ctx.savePrefs);
  if (typeof saveFn === 'function') saveFn();
}

function applyCodexModalTransform(codexModal, UI, sizeOverride) {
  if (!codexModal || !codexModal.style || typeof codexModal.style.setProperty !== 'function' || !UI) return;
  const doc = codexModal.ownerDocument;
  codexModal._awCodexUi = UI;
  // Exposed so the host tick (which does not re-render the codex while the map is alive)
  // can re-apply the layout every round without importing this module.
  codexModal._awReapply = () => applyCodexModalTransform(codexModal, codexModal._awCodexUi);
  if (!codexModal._awViewportClampBound) {
    const win = doc && doc.defaultView;
    const vv = win && win.visualViewport;
    const onResize = () => {
      codexClampDesktopSizeToViewport(doc, codexModal._awCodexUi);
      applyCodexModalTransform(codexModal, codexModal._awCodexUi);
    };
    const verify = () => {
      if (codexModal._awCodexUi && codexModal.getAttribute('data-aw-narrow') === '1') codexEnforceFullscreen(codexModal);
    };
    // Layout settles after the event that triggered it (address bar, zoom, scroll restoration),
    // so re-verify on a short burst instead of trusting the first frame.
    const scheduleVerify = () => {
      verify();
      const timerWin = codexModal.ownerDocument && codexModal.ownerDocument.defaultView;
      if (!timerWin || typeof timerWin.setTimeout !== 'function') return;
      (codexModal._awFsTimers || []).forEach(t => { try { timerWin.clearTimeout(t); } catch (e) { /* ignore */ } });
      codexModal._awFsTimers = [120, 320, 700].map(ms => timerWin.setTimeout(verify, ms));
    };
    const onScroll = () => scheduleVerify();
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('resize', onResize, { passive: true });
      win.addEventListener('orientationchange', onResize, { passive: true });
      win.addEventListener('scroll', onScroll, { passive: true });
    }
    if (vv && typeof vv.addEventListener === 'function') {
      vv.addEventListener('resize', onResize, { passive: true });
      vv.addEventListener('scroll', onScroll, { passive: true });
    }
    // The host tick does not re-run the transform while the map is alive, and scroll/resize
    // delivery is not guaranteed across documents, so keep a cheap periodic self-check.
    if (win && typeof win.setInterval === 'function') {
      codexModal._awFsInterval = win.setInterval(verify, 250);
    }
    codexModal._awViewportClampBound = true;
    codexModal._awCleanupViewportClamp = () => {
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('resize', onResize);
        win.removeEventListener('orientationchange', onResize);
        win.removeEventListener('scroll', onScroll);
      }
      if (vv && typeof vv.removeEventListener === 'function') {
        vv.removeEventListener('resize', onResize);
        vv.removeEventListener('scroll', onScroll);
      }
      const timerWin = codexModal.ownerDocument && codexModal.ownerDocument.defaultView;
      (codexModal._awFsTimers || []).forEach(t => { try { if (timerWin) timerWin.clearTimeout(t); } catch (e) { /* ignore */ } });
      codexModal._awFsTimers = [];
      if (codexModal._awFsInterval != null && win && typeof win.clearInterval === 'function') {
        try { win.clearInterval(codexModal._awFsInterval); } catch (e) { /* ignore */ }
      }
      codexModal._awFsInterval = null;
      codexModal._awViewportClampBound = false;
    };
  }
  const narrow = codexSyncNarrowFlags(codexModal, UI);
  if (narrow) {
    // Narrow / mobile: the stylesheet owns centering and sizing, so drop every stale desktop pixel override.
    UI.codexDx = 0;
    UI.codexDy = 0;
    if (typeof codexModal.style.removeProperty === 'function') {
      CODEX_NARROW_INLINE_VARS.forEach(key => codexModal.style.removeProperty(key));
    } else {
      CODEX_NARROW_INLINE_VARS.forEach(key => codexModal.style.setProperty(key, ''));
    }
    codexEnforceFullscreen(codexModal);
    const settleWin = doc && doc.defaultView;
    if (settleWin && typeof settleWin.setTimeout === 'function' && typeof settleWin.clearTimeout === 'function') {
      (codexModal._awFsTimers || []).forEach(t => { try { settleWin.clearTimeout(t); } catch (e) { /* ignore */ } });
      codexModal._awFsTimers = [120, 320, 700].map(ms => settleWin.setTimeout(() => {
        if (codexModal._awCodexUi && codexModal.getAttribute('data-aw-narrow') === '1') codexEnforceFullscreen(codexModal);
      }, ms));
    }
    return;
  }
  const viewport = codexViewportMetrics(doc);
  const maxAllowedW = viewport.width > 0 ? Math.max(320, Math.floor(viewport.width - 24)) : 0;
  if (Number.isFinite(UI.codexW) && UI.codexW > 0) UI.codexW = codexNormalizeDesktopSize(UI.codexW, 0, maxAllowedW).width;
  if (Number.isFinite(UI.codexH) && UI.codexH > 0) UI.codexH = codexNormalizeDesktopSize(0, UI.codexH).height;
  if (Number.isFinite(UI.codexW) && UI.codexW > 0) codexModal.style.setProperty('--aw-codex-w', `${UI.codexW}px`);
  else if (maxAllowedW > 0 && maxAllowedW < 820) codexModal.style.setProperty('--aw-codex-w', `${codexNormalizeDesktopSize(maxAllowedW, 0, maxAllowedW).width}px`);
  else if (typeof codexModal.style.removeProperty === 'function') codexModal.style.removeProperty('--aw-codex-w');
  if (Number.isFinite(UI.codexH) && UI.codexH > 0) codexModal.style.setProperty('--aw-codex-h', `${UI.codexH}px`);
  else if (typeof codexModal.style.removeProperty === 'function') codexModal.style.removeProperty('--aw-codex-h');
  if (viewport.width > 0 && viewport.width < 760) {
    UI.codexDx = 0; UI.codexDy = 0;
  }
  const bounds = codexOffsetBounds(codexModal, UI, doc, sizeOverride);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  UI.codexDx = Math.round(Number.isFinite(UI.codexDx) ? clamp(UI.codexDx, bounds.minDx, bounds.maxDx) : 0);
  UI.codexDy = Math.round(Number.isFinite(UI.codexDy) ? clamp(UI.codexDy, bounds.minDy, bounds.maxDy) : 0);
  const width = Math.round(bounds.width);
  const height = Math.round(bounds.height);
  const left = Math.round(viewport.left + (viewport.width - width) / 2 + UI.codexDx);
  const top = Math.round(viewport.top + (viewport.height - height) / 2 + UI.codexDy);
  codexModal.style.setProperty('--aw-codex-dx', `${UI.codexDx}px`);
  codexModal.style.setProperty('--aw-codex-dy', `${UI.codexDy}px`);
  codexModal.style.setProperty('--aw-codex-left', `${left}px`);
  codexModal.style.setProperty('--aw-codex-top', `${top}px`);
  codexModal.style.setProperty('--aw-codex-transform', 'none');
}


function applyCodexViewportPosition(codexModal, UI, sizeOverride) {
  return applyCodexModalTransform(codexModal, UI, sizeOverride);
}


module.exports = {
  CODEX_THEMES,
  CODEX_SIZE_PRESETS,
  CODEX_FONT_SCALE_PRESETS,
  CODEX_RESIZE_EDGES,
  CODEX_HERO_SEEN_KEY,
  CODEX_NARROW_MAX_WIDTH,
  CODEX_NARROW_INLINE_VARS,
  codexViewportMetrics,
  codexNormalizeDesktopSize,
  codexOffsetBounds,
  codexViewportWidthCandidates,
  codexIsNarrowViewport,
  codexSyncNarrowFlags,
  codexViewportSize,
  codexEnforceFullscreen,
  codexComputeMaxSize,
  codexClampDesktopSizeToViewport,
  codexResolveSizePresetId,
  applyCodexSizePreset,
  toggleCodexMaximize,
  isCodexFontScalePresetMatch,
  applyCodexFontScale,
  applyCodexModalTransform,
  applyCodexViewportPosition
};
