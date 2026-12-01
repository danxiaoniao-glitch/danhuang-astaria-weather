// Shared stateless DOM/string/storage utilities and constants for UI modules.

const PREFS_KEY = '__astaria_weather_prefs__';
const AW_CHANGELOG_CUR_KEY = '__astaria_weather_changelog_cur__';
const AW_CHANGELOG_PREV_KEY = '__astaria_weather_changelog_prev__';
const AW_CHANGELOG_BUILT_VER_KEY = '__astaria_weather_changelog_built_ver__';
const AW_FEEDBACK_API_URL = 'https://astaria-feedback.danhuang.workers.dev/api/feedback';

function getUiStorage(host) {
  const candidates = [];
  if (host) {
    try { if (host.localStorage) candidates.push(host.localStorage); } catch (e) { /* ignore */ }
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

function createInitialUiState(defaultBracket) {
  return {
    doc: null, canvas: null, overlayHost: null, svg: null, eternalVeil: null, fxCanvas: null,
    badgesHost: null, toolbar: null, settingsPop: null, modulesPop: null, astroBar: null,
    detailCard: null, codexModal: null, subRegPop: null, refEls: [], markerById: {}, markerIdx: {},
    placeNamesById: {}, k: 0, ox: 0, oy: 0, estimated: false, estSize: null, msgId: null,
    snapshot: null, selectedRegionId: null, forecastMode: false, settingsOpen: false, modulesOpen: false,
    subRegOpen: false, subRegRegionId: '', detailSubRegionMap: {}, toolbarCollapsed: true,
    windowScales: { subreg: 1, settings: 1, modules: 1 }, hudPos: {}, hudEditMode: false,
    hudEditTarget: 'toolbar', hudEditor: null, codexOpen: false, codexDomain: 'weather',
    creatureCodex: {
      category: 'all', level: 'all', status: 'all', search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 0, peekEntry: '', peekFields: new Set(), confirmDialog: null, lightbox: null, pending: false
    },
    codexBrowseAll: false, codexFilterStatus: 'all', codexFilterTier: 'all', codexSearch: '',
    codexSelectedName: '', phenologySelectedId: '', codexRadarExpanded: false, codexTheme: 'journal',
    codexStyleMenuOpen: false, codexTierMenuOpen: false, codexPrefMenuOpen: false,
    codexDevOpen: false, codexCovenantOpen: false, _covChecks: [false, false, false, false],
    covenantSigned: false, modMapView: true, modTextFloat: true, modMemoBook: false, memoExplicit: false,
    modMemoAutoCollect: false, textFloatFontSize: 15, realismMode: 'atmosphere',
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
    if (o.iconMode === 'svg' || o.iconMode === 'emoji') UI.iconMode = o.iconMode;
    if (o.fxLevel === 'off' || o.fxLevel === 'veil' || o.fxLevel === 'dynamic') UI.fxLevel = o.fxLevel;
    else if (typeof o.showVeil === 'boolean') UI.fxLevel = o.showVeil ? 'dynamic' : 'off';
    UI.showVeil = UI.fxLevel !== 'off';
    for (const k of ['astroCollapsed', 'candsCollapsed', 'showCornerBadge', 'modMapView', 'modTextFloat', 'modMemoAutoCollect', 'toolbarCollapsed', 'covenantSigned']) {
      if (typeof o[k] === 'boolean') UI[k] = o[k];
    }
    if ((o.prefsVer && String(o.prefsVer) >= '1.5.3') || o.memoExplicit === true) {
      if (typeof o.modMemoBook === 'boolean') UI.modMemoBook = o.modMemoBook;
      UI.memoExplicit = Boolean(o.memoExplicit);
    } else { UI.modMemoBook = false; UI.memoExplicit = false; }
    if (Number.isFinite(o.markerOpacity)) UI.markerOpacity = Math.max(0, Math.min(100, Math.round(o.markerOpacity)));
    if (Number.isFinite(o.cardWidth)) UI.cardWidth = Math.max(240, Math.min(540, Math.round(o.cardWidth)));
    if (Number.isFinite(o.cardMaxHeightPct)) UI.cardMaxHeightPct = Math.max(40, Math.min(92, Math.round(o.cardMaxHeightPct)));
    if (Number.isFinite(o.fontScale)) UI.fontScale = Math.max(0.85, Math.min(1.25, o.fontScale));
    if (Number.isFinite(o.badgeScale)) UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(o.badgeScale.toFixed(2))));
    if (['serif', 'scroll', 'glass', 'clean'].includes(o.badgeTheme)) UI.badgeTheme = o.badgeTheme;
    if (['journal', 'parchment', 'archive', 'minimal'].includes(o.codexTheme)) UI.codexTheme = o.codexTheme;
    if (Number.isFinite(o.textFloatFontSize)) UI.textFloatFontSize = Math.max(12, Math.min(22, Math.round(o.textFloatFontSize)));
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
    st.setItem(PREFS_KEY, JSON.stringify({
      prefsVer: '1.5.5', iconMode: UI.iconMode, fxLevel: UI.fxLevel, showVeil: UI.fxLevel !== 'off',
      astroCollapsed: UI.astroCollapsed, candsCollapsed: UI.candsCollapsed, showCornerBadge: UI.showCornerBadge,
      markerOpacity: UI.markerOpacity, cardWidth: UI.cardWidth, cardMaxHeightPct: UI.cardMaxHeightPct,
      fontScale: UI.fontScale, badgeScale: UI.badgeScale, badgeTheme: UI.badgeTheme, codexTheme: UI.codexTheme,
      modMapView: UI.modMapView, modTextFloat: UI.modTextFloat, modMemoBook: UI.modMemoBook,
      memoExplicit: UI.memoExplicit, modMemoAutoCollect: UI.modMemoAutoCollect, toolbarCollapsed: UI.toolbarCollapsed,
      textFloatFontSize: UI.textFloatFontSize, realismMode: UI.realismMode, weatherBracket: UI.weatherBracket,
      memoWidthPct: UI.memoWidthPct, memoHeightPct: UI.memoHeightPct, covenantSigned: UI.covenantSigned,
      windowScales: UI.windowScales, hudLayout: UI.hudPos
    }));
  } catch (e) { /* ignore */ }
}

module.exports = {
  PREFS_KEY,
  AW_CHANGELOG_CUR_KEY,
  AW_CHANGELOG_PREV_KEY,
  AW_CHANGELOG_BUILT_VER_KEY,
  AW_FEEDBACK_API_URL,
  getUiStorage,
  esc,
  norm,
  stripParen,
  num,
  clampUi,
  createInitialUiState,
  loadUiPrefs,
  saveUiPrefs
};
