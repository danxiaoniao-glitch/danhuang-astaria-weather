// Shared stateless DOM/string/storage utilities and constants for UI modules.

const { Z_LAYER } = require('../../hostResolver');


const PREFS_KEY = '__astaria_weather_prefs__';
const AW_CHANGELOG_CUR_KEY = '__astaria_weather_changelog_cur__';
const AW_CHANGELOG_PREV_KEY = '__astaria_weather_changelog_prev__';
const AW_CHANGELOG_BUILT_VER_KEY = '__astaria_weather_changelog_built_ver__';
const AW_FEEDBACK_API_URL = 'https://astaria-feedback.danhuang.workers.dev/api/feedback';

function getUiStorage(host, fallbackWin) {
  const candidates = [];
  if (host) {
    try { if (host.localStorage) candidates.push(host.localStorage); } catch (e) { /* ignore */ }
  }
  if (fallbackWin) {
    try { if (fallbackWin.localStorage) candidates.push(fallbackWin.localStorage); } catch (e) { /* ignore */ }
  }
  if (host) {
    try { if (host.top && host.top.localStorage) candidates.push(host.top.localStorage); } catch (e) { /* ignore */ }
  }
  try {
    if (typeof localStorage !== 'undefined' && localStorage) candidates.push(localStorage);
  } catch (e) { /* ignore */ }
  for (const st of candidates) {
    if (st && typeof st.getItem === 'function' && typeof st.setItem === 'function') return st;
  }
  return null;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function formatEncounterPercent(fraction) {
  const f = Number.isFinite(Number(fraction)) ? Math.max(0, Number(fraction)) : 0;
  const pct = f * 100;
  return `${pct > 0 && pct < 0.01 ? '<0.01' : Number(pct.toFixed(2))}%`;
}

function triggerDownloadFile(doc, win, filename, content, mimeType) {
  if (!doc) return false;
  const BlobCtor = win && win.Blob || (typeof Blob !== 'undefined' ? Blob : null);
  const UrlCtor = win && win.URL || (typeof URL !== 'undefined' ? URL : null);
  if (!BlobCtor || !UrlCtor || typeof UrlCtor.createObjectURL !== 'function') return false;
  try {
    const blob = content instanceof BlobCtor ? content : new BlobCtor([content], { type: mimeType || 'text/plain;charset=utf-8' });
    const url = UrlCtor.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = filename || '阿斯塔利亚导出.txt';
    a.style.display = 'none';
    (doc.body || doc.documentElement).appendChild(a);
    if (typeof a.click === 'function') a.click();
    setTimeout(() => {
      try { if (a.remove) a.remove(); UrlCtor.revokeObjectURL(url); } catch (e) { /* ignore */ }
    }, 400);
    return true;
  } catch (e) {
    return false;
  }
}

function ensureVersionedStyle(doc, config) {
  if (!doc) return null;
  const cfg = config || {};
  const id = cfg.id;
  if (!id) return null;
  let style = doc.getElementById ? doc.getElementById(id) : null;
  if (!style && cfg.appendTo && cfg.appendTo.querySelector) style = cfg.appendTo.querySelector(`#${id}`);
  if (!style && doc.querySelector) style = doc.querySelector(`#${id}`);
  if (!style && doc.createElement) {
    style = doc.createElement('style');
    style.id = id;
    (cfg.appendTo || doc.head || doc.documentElement).appendChild(style);
  }
  if (!style) return null;
  if (cfg.verAttr) style.setAttribute(cfg.verAttr, String(cfg.ver == null ? '' : cfg.ver));
  if (style.textContent !== String(cfg.css || '')) style.textContent = String(cfg.css || '');
  return style;
}

function decodeStamp(raw) {
  return String(raw == null ? '' : raw)
    .replace(/&(?:amp;)?#91;|&#x5b;/gi, '[')
    .replace(/&(?:amp;)?#93;|&#x5d;/gi, ']');
}

function escStamp(raw) {
  return esc(decodeStamp(raw));
}

function norm(s) {
  return String(s == null ? '' : s).trim().toLowerCase()
    .replace(/（/g, '(').replace(/）/g, ')')
    .replace(/[\s\u3000]+/g, '');
}

function stripParen(s) {
  return String(s == null ? '' : s).replace(/[（(][^）)]*[）)]/g, '').trim();
}

function num(v, d) {
  const n = parseFloat(v);
  if (isFinite(n)) return n;
  return d !== undefined ? d : null;
}

function clampUi(v, lo, hi) {
  const n = Number(v);
  if (!isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function setClassFlag(el, cls, on) {
  if (!el || !el.classList) return;
  const names = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean) : [];
  const has = names.includes(cls) || (typeof el.classList.contains === 'function' && el.classList.contains(cls));
  if (Boolean(on) === has) return;
  if (on) {
    if (typeof el.classList.add === 'function') el.classList.add(cls);
    if (typeof el.className === 'string' && !el.className.split(/\s+/).includes(cls)) {
      el.className = [...names, cls].join(' ');
    }
  } else {
    if (typeof el.classList.remove === 'function') el.classList.remove(cls);
    if (typeof el.className === 'string') {
      const nextNames = names.filter(n => n !== cls);
      if (nextNames.length && !el.className.split(/\s+/).includes(nextNames[0])) {
        el.className = nextNames.join(' ');
      }
    }
  }
}

function isCovenantSignedForCurrentVersion(UI) {
  if (!UI || !UI.covenantSigned) return false;
  if (typeof UI.covenantSignedVersion === 'string' && UI.covenantSignedVersion) {
    return UI.covenantSignedVersion === (UI.scriptVersion || '');
  }
  return Boolean(UI.covenantSigned);
}

function createInitialUiState(defaultBracket) {
  return {
    doc: null, hostDoc: null, topWin: null, canvas: null, overlayHost: null, svg: null, eternalVeil: null, fxCanvas: null,
    badgesHost: null, toolbar: null, settingsPop: null, astroBar: null,
    detailCard: null, codexModal: null, subRegPop: null, geoSvg: null, refEls: [], mapMarkers: [], mapMarkersLoaded: false, transformMode: 'none', markerById: {}, markerIdx: {},
    subRegHighlightOn: false, activeHighlightSubId: '', activeHighlightRegionAll: false, continentalMeshOn: false,
    lassoOpen: false, lassoMode: false, lassoPanMode: false, lassoSpaceHeld: false, geoAuditMode: false,
    lassoHitLayer: null, lassoDock: null, lassoWidth: 376, lassoHeight: 520, lassoPos: null,
    landmarkDisplayMode: 'always', landmarkPlacementActive: false, landmarkPopOpen: false, landmarkBookMode: false,
    landmarkEditingId: '', landmarkDraggingId: '', activeLandmarksCount: 0,
    customPinsHost: null, landmarkPop: null, landmarkBanner: null, landmarkWidth: 348, landmarkHeight: 490, landmarkPos: null,
    placeNamesById: {}, k: 0, ox: 0, oy: 0, estimated: false, estSize: null, msgId: null,
    snapshot: null, selectedRegionId: null, forecastMode: false, settingsOpen: false,
    subRegOpen: false, subRegRegionId: '', detailSubRegionMap: {}, toolbarCollapsed: true,
    toolbarOrientation: 'row', tokenStatsOpen: false,
    subRegWidth: 340, subRegHeight: 420,
    settingsWidth: 256, settingsMaxHeightPct: 62,
    windowScales: { subreg: 1, settings: 1 }, hudPos: {}, hudEditMode: false,
    hudEditTarget: 'toolbar', hudEditor: null, codexOpen: false, codexDomain: 'weather',
    codexW: null, codexH: null, codexDx: 0, codexDy: 0, codexMaximized: false, codexRestoreBox: null,
    creatureCodex: {
      category: 'all', level: 'all', status: 'all', search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 0, peekEntry: '', peekFields: new Set(), lightbox: null, pending: false
    },
    codexBrowseAll: false, codexHereOnly: false, codexFilterStatus: 'all', codexFilterTier: 'all', codexSearch: '',
    codexSelectedName: '', phenologySelectedId: '', phenologyBrowseAll: false, codexRadarExpanded: false, codexTheme: 'journal',
    codexSortByDomain: { weather: 'prob_desc', creature: 'prob_desc', phenology: 'prob_desc', material: 'prob_desc' },
    plantPeekFields: new Set(), plantManualUnlocked: {}, plantManualLights: {}, plantRevokedManual: {},
    materialPeekFields: new Set(), materialManualUnlocked: {}, materialManualLights: {}, materialRevokedManual: {},
    codexBookPos: { xRatio: null, yRatio: 0.72, side: 'right', docked: false },
    codexStyleMenuOpen: false, codexTierMenuOpen: false, codexPrefMenuOpen: false,
    commissionEnabled: true, commissionMax: 3, commissionTrades: ['forging', 'alchemy', 'cooking', 'tailoring'],
    codexDevOpen: false, codexCovenantOpen: false, _covChecks: [false, false, false, false],
    covenantSigned: false, covenantSignedVersion: '', wakeQuotaStatusMsg: '', wakeQuotaStatusErr: false,
    modMapView: true, modTextFloat: true, modMemoBook: false, memoExplicit: false,
    modMemoAutoCollect: false, modCodexFloatingBall: true, codexFloatingExplicit: false, modCodexTavernPortal: false, modCodexInputButton: true,
    textFloatFontSize: 15, realismMode: 'atmosphere',
    weatherBracket: defaultBracket, bracketDraft: defaultBracket,
    memoWidthPct: 0, memoHeightPct: 0, cdnStatusMsg: '', changelogOpen: false, changelogModal: null,
    changelogEditMode: false, changelogDraft: '', changelogStatusMsg: '', feedbackOpen: false,
    feedbackCategory: 'bug', feedbackBody: '', feedbackExpect: '', feedbackContact: '', feedbackStatusMsg: '',
    _lastCxFilterSig: '', devForm: null, showMageTuner: false, iconMode: 'svg', fxLevel: 'dynamic',
    showVeil: true, markerOpacity: 0, cardWidth: 350, cardMaxHeightPct: 76, fontScale: 1, badgeScale: 1,
    badgeTheme: 'serif', candsCollapsed: true, astroCollapsed: false, showCornerBadge: true,
    observer: null, badgeMap: {}, veilMap: {}, ringMap: {}, gradMap: {}, rafId: null, fxLastTs: 0,
    fxParticles: null, dragCleanup: null, mountedTimer: null, destroyed: false
  };
}

function loadUiPrefs(host, UI, helpers) {
  try {
    const st = getUiStorage(host);
    const raw = st && st.getItem(PREFS_KEY);
    if (!raw) return;
    const o = JSON.parse(raw);
    if (o.iconMode === 'svg' || o.iconMode === 'mono' || o.iconMode === 'emoji') UI.iconMode = o.iconMode;
    if (o.fbookStyle === 'tome' || o.fbookStyle === 'minimal') UI.fbookStyle = o.fbookStyle;
    if (o.fxLevel === 'off' || o.fxLevel === 'veil' || o.fxLevel === 'dynamic') UI.fxLevel = o.fxLevel;
    else if (typeof o.showVeil === 'boolean') UI.fxLevel = o.showVeil ? 'dynamic' : 'off';
    UI.showVeil = UI.fxLevel !== 'off';
    for (const k of ['astroCollapsed', 'candsCollapsed', 'showCornerBadge', 'modMapView', 'modTextFloat', 'modMemoAutoCollect', 'modCodexTavernPortal', 'modCodexInputButton', 'toolbarCollapsed', 'covenantSigned', 'codexHeroSeen', 'commissionEnabled']) {
      if (typeof o[k] === 'boolean') UI[k] = o[k];
    }
    try {
      if (st && st.getItem('aw_codex_hero_seen_v2_0_0') === '1') UI.codexHeroSeen = true;
    } catch (e) { /* ignore */ }
    if (typeof o.covenantSignedVersion === 'string') {
      UI.covenantSignedVersion = o.covenantSignedVersion;
    } else if (o.covenantSigned === true) {
      UI.covenantSignedVersion = String(o.prefsVer || '0.0.0');
    }
    const currentVersion = helpers?.scriptVersion || UI.scriptVersion || '';
    const compareVersions = typeof helpers?.compareVersions === 'function' ? helpers.compareVersions : () => 0;
    if (UI.covenantSigned && UI.covenantSignedVersion !== currentVersion) {
      UI.covenantSigned = false;
    }
    UI.codexFloatingExplicit = Boolean(o.codexFloatingExplicit);
    if (UI.codexFloatingExplicit || compareVersions(String(o.prefsVer || '0.0.0'), '1.6.3') >= 0) {
      if (typeof o.modCodexFloatingBall === 'boolean') UI.modCodexFloatingBall = o.modCodexFloatingBall;
    } else {
      UI.modCodexFloatingBall = true;
    }
    if ((o.prefsVer && compareVersions(String(o.prefsVer || '0.0.0'), '1.5.3') >= 0) || o.memoExplicit === true) {
      if (typeof o.modMemoBook === 'boolean') UI.modMemoBook = o.modMemoBook;
      UI.memoExplicit = Boolean(o.memoExplicit);
    } else { UI.modMemoBook = false; UI.memoExplicit = false; }
    if (o.toolbarOrientation === 'row' || o.toolbarOrientation === 'col') UI.toolbarOrientation = o.toolbarOrientation;
    if (Number.isFinite(o.markerOpacity)) UI.markerOpacity = Math.max(0, Math.min(100, Math.round(o.markerOpacity)));
    if (Number.isFinite(o.cardWidth)) UI.cardWidth = Math.max(240, Math.min(4096, Math.round(o.cardWidth)));
    if (Number.isFinite(o.cardMaxHeightPct)) UI.cardMaxHeightPct = Math.max(40, Math.min(96, Math.round(o.cardMaxHeightPct)));
    if (Number.isFinite(o.subRegWidth)) UI.subRegWidth = Math.max(240, Math.min(4096, Math.round(o.subRegWidth)));
    if (Number.isFinite(o.subRegHeight)) UI.subRegHeight = Math.max(220, Math.min(4096, Math.round(o.subRegHeight)));
    if (Number.isFinite(o.settingsWidth)) UI.settingsWidth = Math.max(210, Math.min(4096, Math.round(o.settingsWidth)));
    if (Number.isFinite(o.settingsMaxHeightPct)) UI.settingsMaxHeightPct = Math.max(28, Math.min(96, Math.round(o.settingsMaxHeightPct)));
    if (Number.isFinite(o.lassoWidth)) UI.lassoWidth = Math.max(300, Math.min(4096, Math.round(o.lassoWidth)));
    if (Number.isFinite(o.lassoHeight)) UI.lassoHeight = Math.max(320, Math.min(4096, Math.round(o.lassoHeight)));
    if (o.lassoPos && typeof o.lassoPos === 'object' && Number.isFinite(Number(o.lassoPos.left)) && Number.isFinite(Number(o.lassoPos.top))) {
      UI.lassoPos = { left: Math.round(Number(o.lassoPos.left)), top: Math.round(Number(o.lassoPos.top)) };
    }
    if (o.landmarkDisplayMode === 'always' || o.landmarkDisplayMode === 'near' || o.landmarkDisplayMode === 'hidden') {
      UI.landmarkDisplayMode = o.landmarkDisplayMode;
    }
    if (Number.isFinite(o.landmarkWidth)) UI.landmarkWidth = Math.max(280, Math.min(4096, Math.round(o.landmarkWidth)));
    if (Number.isFinite(o.landmarkHeight)) UI.landmarkHeight = Math.max(300, Math.min(4096, Math.round(o.landmarkHeight)));
    if (o.landmarkPos && typeof o.landmarkPos === 'object' && Number.isFinite(Number(o.landmarkPos.left)) && Number.isFinite(Number(o.landmarkPos.top))) {
      UI.landmarkPos = { left: Math.round(Number(o.landmarkPos.left)), top: Math.round(Number(o.landmarkPos.top)) };
    }
    if (Number.isFinite(o.fontScale)) UI.fontScale = Math.max(0.85, Math.min(1.25, o.fontScale));
    if (Number.isFinite(o.codexW) && o.codexW > 0) {
      let cw = Math.max(480, Math.min(4096, Math.round(o.codexW)));
      if (cw % 2 !== 0) cw -= 1;
      UI.codexW = cw;
    } else if (o.codexW === null) {
      UI.codexW = null;
    }
    if (Number.isFinite(o.codexH) && o.codexH > 0) {
      UI.codexH = Math.max(340, Math.min(4096, Math.round(o.codexH)));
    } else if (o.codexH === null) {
      UI.codexH = null;
    }
    if (Number.isFinite(o.codexDx)) UI.codexDx = Math.max(-4096, Math.min(4096, Math.round(o.codexDx)));
    if (Number.isFinite(o.codexDy)) UI.codexDy = Math.max(-4096, Math.min(4096, Math.round(o.codexDy)));
    if (typeof o.codexMaximized === 'boolean') UI.codexMaximized = o.codexMaximized;
    if (o.codexRestoreBox && typeof o.codexRestoreBox === 'object') {
      const rb = o.codexRestoreBox;
      const rw = Number.isFinite(Number(rb.w)) && Number(rb.w) > 0 ? Math.max(480, Math.min(4096, Math.round(Number(rb.w)))) : null;
      const rh = Number.isFinite(Number(rb.h)) && Number(rb.h) > 0 ? Math.max(340, Math.min(4096, Math.round(Number(rb.h)))) : null;
      UI.codexRestoreBox = {
        w: rw && rw % 2 !== 0 ? rw - 1 : rw,
        h: rh,
        dx: Number.isFinite(Number(rb.dx)) ? Math.max(-4096, Math.min(4096, Math.round(Number(rb.dx)))) : 0,
        dy: Number.isFinite(Number(rb.dy)) ? Math.max(-4096, Math.min(4096, Math.round(Number(rb.dy)))) : 0
      };
    } else if (o.codexRestoreBox === null) {
      UI.codexRestoreBox = null;
    }
    try {
      const vpWin = (host && host.visualViewport ? host : null)
        || (UI && UI.topWin)
        || (UI && UI.hostDoc && UI.hostDoc.defaultView)
        || (host && host.defaultView)
        || (host && Number(host.innerWidth) > 0 ? host : null)
        || (typeof window !== 'undefined' ? window : null);
      const vw = Number(vpWin && vpWin.visualViewport && vpWin.visualViewport.width)
        || Number(vpWin && vpWin.document && vpWin.document.documentElement && vpWin.document.documentElement.clientWidth)
        || Number(vpWin && vpWin.innerWidth) || 0;
      const vh = Number(vpWin && vpWin.visualViewport && vpWin.visualViewport.height)
        || Number(vpWin && vpWin.document && vpWin.document.documentElement && vpWin.document.documentElement.clientHeight)
        || Number(vpWin && vpWin.innerHeight) || 0;
      if (vw >= 760 && vh >= 400) {
        let maxW = Math.max(480, Math.floor(vw - 24));
        if (maxW % 2 !== 0) maxW -= 1;
        const maxH = Math.max(340, Math.floor(vh - 24));
        if (UI.codexMaximized) {
          let mw = Math.min(maxW, Math.max(480, Math.round(vw * 0.92)));
          if (mw % 2 !== 0) mw = mw + 1 <= maxW ? mw + 1 : mw - 1;
          UI.codexW = mw;
          UI.codexH = Math.min(maxH, Math.max(340, Math.round(vh * 0.90)));
          UI.codexDx = 0;
          UI.codexDy = 0;
        } else {
          if (Number.isFinite(UI.codexW) && UI.codexW > maxW) UI.codexW = maxW;
          if (Number.isFinite(UI.codexH) && UI.codexH > maxH) UI.codexH = maxH;
        }
      }
    } catch (e) { /* ignore viewport clamp errors */ }
    if (Number.isFinite(o.badgeScale)) UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(o.badgeScale.toFixed(2))));
    if (['serif', 'scroll', 'glass', 'clean'].includes(o.badgeTheme)) UI.badgeTheme = o.badgeTheme;
    if (['journal', 'parchment', 'archive', 'minimal'].includes(o.codexTheme)) UI.codexTheme = o.codexTheme;
    if (o.codexSortByDomain && typeof o.codexSortByDomain === 'object') {
      const validSortModes = new Set(['prob_desc', 'name_asc', 'name_desc', 'collected_first', 'source_order']);
      if (!UI.codexSortByDomain || typeof UI.codexSortByDomain !== 'object') UI.codexSortByDomain = {};
      for (const [domainId, sortMode] of Object.entries(o.codexSortByDomain)) {
        if (domainId && validSortModes.has(sortMode)) UI.codexSortByDomain[domainId] = sortMode;
      }
    }
    if (typeof o.phenologyBrowseAll === 'boolean') UI.phenologyBrowseAll = o.phenologyBrowseAll;
    if (o.plantManualUnlocked && typeof o.plantManualUnlocked === 'object') UI.plantManualUnlocked = Object.assign({}, o.plantManualUnlocked);
    if (o.materialManualUnlocked && typeof o.materialManualUnlocked === 'object') UI.materialManualUnlocked = Object.assign({}, o.materialManualUnlocked);
    if (o.codexBookPos && typeof o.codexBookPos === 'object') {
      const p = o.codexBookPos;
      UI.codexBookPos = {
        xRatio: p.xRatio === null || Number.isFinite(Number(p.xRatio)) ? (p.xRatio === null ? null : Math.max(0, Math.min(1, Number(p.xRatio)))) : null,
        yRatio: Number.isFinite(Number(p.yRatio)) ? Math.max(0, Math.min(1, Number(p.yRatio))) : 0.72,
        side: p.side === 'left' ? 'left' : 'right',
        docked: Boolean(p.docked)
      };
    }
    if (Number.isFinite(o.textFloatFontSize)) UI.textFloatFontSize = Math.max(12, Math.min(22, Math.round(o.textFloatFontSize)));
    if (Number.isFinite(o.commissionMax)) UI.commissionMax = Math.max(1, Math.min(6, Math.round(o.commissionMax)));
    if (Array.isArray(o.commissionTrades)) {
      const validTrades = ['forging', 'alchemy', 'cooking', 'tailoring'].filter(t => o.commissionTrades.includes(t));
      if (validTrades.length) UI.commissionTrades = validTrades;
    }
    if (o.realismMode === 'realism' || o.realismMode === 'atmosphere') UI.realismMode = o.realismMode;
    if (typeof o.weatherBracket === 'string' && o.weatherBracket.trim() && helpers && typeof helpers.parseBracketPair === 'function') {
      UI.weatherBracket = helpers.parseBracketPair(o.weatherBracket).raw;
      UI.bracketDraft = UI.weatherBracket;
    }
    if (Number.isFinite(o.memoWidthPct)) UI.memoWidthPct = o.memoWidthPct <= 0 ? 0 : Math.max(55, Math.min(98, Math.round(o.memoWidthPct)));
    if (Number.isFinite(o.memoHeightPct)) UI.memoHeightPct = o.memoHeightPct <= 0 ? 0 : Math.max(40, Math.min(94, Math.round(o.memoHeightPct)));
    for (const key of ['toolbar', 'astro', 'detail']) {
      const pos = o.hudLayout && o.hudLayout[key];
      if (pos && typeof pos === 'object' && helpers && typeof helpers.clampHudBlock === 'function') {
        UI.hudPos[key] = helpers.clampHudBlock(key, pos);
      }
    }
    for (const key of Object.keys(UI.windowScales)) {
      const sc = o.windowScales && o.windowScales[key];
      if (Number.isFinite(sc) && helpers && typeof helpers.clampWindowScale === 'function') {
        UI.windowScales[key] = helpers.clampWindowScale(sc);
      }
    }
  } catch (e) { /* ignore */ }
}

function saveUiPrefs(host, UI) {
  try {
    const st = getUiStorage(host);
    if (!st) return;
    // SharedPrefsStore 与布局共用此键；拖窗、换肤时保留由 store 独立管理的正文偏好。
    let disclosure = {};
    try {
      const { disclosureCardsEnabled, disclosureCardsMax, commissionEnabled, commissionMax, commissionTrades } = JSON.parse(st.getItem(PREFS_KEY) || '{}');
      disclosure = { disclosureCardsEnabled, disclosureCardsMax, commissionEnabled, commissionMax, commissionTrades };
    } catch { /* 损坏的旧布局不阻止写入 */ }
    st.setItem(PREFS_KEY, JSON.stringify({
      ...disclosure,
      prefsVer: '1.6.3', iconMode: UI.iconMode, fbookStyle: UI.fbookStyle || 'tome', fxLevel: UI.fxLevel, showVeil: UI.fxLevel !== 'off',
      astroCollapsed: UI.astroCollapsed, candsCollapsed: UI.candsCollapsed, showCornerBadge: UI.showCornerBadge,
      markerOpacity: UI.markerOpacity, cardWidth: UI.cardWidth, cardMaxHeightPct: UI.cardMaxHeightPct,
      subRegWidth: UI.subRegWidth, subRegHeight: UI.subRegHeight,
      settingsWidth: UI.settingsWidth, settingsMaxHeightPct: UI.settingsMaxHeightPct,
      fontScale: UI.fontScale, badgeScale: UI.badgeScale, badgeTheme: UI.badgeTheme, codexTheme: UI.codexTheme,
      codexW: Number.isFinite(UI.codexW) && UI.codexW > 0 ? Math.round(UI.codexW) : null,
      codexH: Number.isFinite(UI.codexH) && UI.codexH > 0 ? Math.round(UI.codexH) : null,
      codexDx: Number.isFinite(UI.codexDx) ? Math.round(UI.codexDx) : 0,
      codexDy: Number.isFinite(UI.codexDy) ? Math.round(UI.codexDy) : 0,
      codexMaximized: Boolean(UI.codexMaximized),
      codexRestoreBox: UI.codexRestoreBox && typeof UI.codexRestoreBox === 'object' ? UI.codexRestoreBox : null,
      codexSortByDomain: UI.codexSortByDomain,
      modMapView: UI.modMapView, modTextFloat: UI.modTextFloat, modMemoBook: UI.modMemoBook,
      memoExplicit: UI.memoExplicit, modMemoAutoCollect: UI.modMemoAutoCollect, toolbarCollapsed: UI.toolbarCollapsed,
      modCodexFloatingBall: UI.modCodexFloatingBall, codexFloatingExplicit: Boolean(UI.codexFloatingExplicit), modCodexTavernPortal: UI.modCodexTavernPortal, modCodexInputButton: UI.modCodexInputButton,
      toolbarOrientation: UI.toolbarOrientation,
      textFloatFontSize: UI.textFloatFontSize, realismMode: UI.realismMode, weatherBracket: UI.weatherBracket,
      memoWidthPct: UI.memoWidthPct, memoHeightPct: UI.memoHeightPct,
      covenantSigned: Boolean(UI.covenantSigned),
      covenantSignedVersion: UI.covenantSigned ? (UI.covenantSignedVersion || UI.scriptVersion || '') : (UI.covenantSignedVersion || ''),
      codexHeroSeen: Boolean(UI.codexHeroSeen),
      phenologyBrowseAll: UI.phenologyBrowseAll,
      plantManualUnlocked: UI.plantManualUnlocked || {},
      materialManualUnlocked: UI.materialManualUnlocked || {},
      codexBookPos: UI.codexBookPos,
      lassoWidth: UI.lassoWidth, lassoHeight: UI.lassoHeight, lassoPos: UI.lassoPos || null,
      landmarkDisplayMode: UI.landmarkDisplayMode || 'always', landmarkWidth: UI.landmarkWidth, landmarkHeight: UI.landmarkHeight, landmarkPos: UI.landmarkPos || null,
      windowScales: UI.windowScales, hudLayout: UI.hudPos
    }));
  } catch (e) { /* ignore */ }
}


function uiResolveCommissionEnabled(api, opts, UI) {
  try {
    if (typeof api?.commission?.getState === 'function') {
      const st = api.commission.getState();
      if (st && typeof st.enabled === 'boolean') return st.enabled;
    }
    const store = api && api.store;
    if (store && typeof store.getPrefs === 'function') {
      const p = store.getPrefs();
      if (p && typeof p.commissionEnabled === 'boolean') return p.commissionEnabled;
    }
    if (opts && typeof opts.getCommissionEnabled === 'function') return opts.getCommissionEnabled() !== false;
    if (UI && typeof UI.commissionEnabled === 'boolean') return UI.commissionEnabled;
  } catch (e) { /* ignore */ }
  return true;
}

function uiResolveOccultSystemEnabled(codex, api, opts) {
  if (codex && typeof codex.occultEnabled === 'boolean') return codex.occultEnabled;
  try {
    const store = api && api.store;
    if (store && typeof store.getOccultSystemEnabled === 'function') return store.getOccultSystemEnabled() === true;
    if (opts && typeof opts.getOccultSystemEnabled === 'function') return opts.getOccultSystemEnabled() === true;
    if (store && typeof store.getPrefs === 'function') return store.getPrefs()?.occultSystemEnabled === true;
  } catch (e) { /* ignore */ }
  return false;
}

module.exports = {
  Z_LAYER,
  uiResolveCommissionEnabled,
  uiResolveOccultSystemEnabled,
  PREFS_KEY,
  AW_CHANGELOG_CUR_KEY,
  AW_CHANGELOG_PREV_KEY,
  AW_CHANGELOG_BUILT_VER_KEY,
  getUiStorage,
  esc,
  formatEncounterPercent,
  triggerDownloadFile,
  ensureVersionedStyle,
  decodeStamp,
  escStamp,
  norm,
  stripParen,
  num,
  clampUi,
  setClassFlag,
  isCovenantSignedForCurrentVersion,
  createInitialUiState,
  loadUiPrefs,
  saveUiPrefs
};
