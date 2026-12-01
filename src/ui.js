// OpenSeadragon Map Overlay & Native-Theme Weather Forecast UI (Thin Compatibility Facade)
// Delegates rendering, registries, and interactions to modular src/ui/** units.

const { parseBracketPair, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { createInitialUiState, loadUiPrefs, saveUiPrefs } = require('./ui/host/domUtils');
const { findMapInHost, solveOsdLinear, setupMapRefs, collectMapRefs, estimateMapTransform, detectMapMessageId } = require('./ui/host/docBridge');
const { ensureUiStyles } = require('./ui/styles/uiStyles');
const { ensureWorkbenchShell } = require('./ui/units/splitShellUnit');
const { renderDirectoryTreeHtml, mountOrUpdateDirectoryTree } = require('./ui/units/directoryTreeUnit');
const { computePolygonRadarGeometry, renderNDimViewHtml } = require('./ui/units/ndimViewUnit');
const { renderSegmentedPolicyHtml } = require('./ui/units/filterToolbarUnit');
const { formatCreatureSections, formatLoreSections, formatLoreJournalHtml } = require('./ui/units/loreArticleUnit');
const { createTokenStatsHelper } = require('./ui/units/tokenStatsUnit');
const { createCodexPageRegistry, registerGlobalCodexPage, unregisterGlobalCodexPage } = require('./ui/registry/codexPageRegistry');
const { createHudAppletRegistry, registerGlobalHudApplet, registerGlobalChatPortal } = require('./ui/registry/hudAppletRegistry');
const { createDevStudioController } = require('./ui/pages/devStudioSubview');
const { createWeatherCodexPage } = require('./ui/pages/weatherCodexPage');
const { createCreatureCodexPage } = require('./ui/pages/creatureCodexPage');
const { createPhenologyCodexPage } = require('./ui/pages/phenologyCodexPage');
const { VEIL_PALETTE, createMapVeilAndFx } = require('./ui/map/mapVeilAndFx');
const { createMapHudLayoutEditor } = require('./ui/map/mapHudLayoutEditor');
const { createMapHudPanels } = require('./ui/map/mapHudPanels');

const IMG_W = 4864;
const IMG_H = 2774;

function createMapUiController(host, options) {
  const opts = options || {};
  const UI = createInitialUiState(DEFAULT_WEATHER_BRACKET);
  const savePrefs = () => saveUiPrefs(host, UI);

  const ctx = {
    UI, host, opts, imgW: IMG_W, imgH: IMG_H, savePrefs, ensureStyles: doc => ensureUiStyles(doc, host),
    toCanvasPx: (nx, ny) => [UI.k * (nx * IMG_W) + UI.ox, UI.k * (ny * IMG_H) + UI.oy],
    renderCodexModal: force => renderCodexModal(force), requestRender: force => renderCodexModal(force), renderAll: force => renderAll(force),
    closeOtherPanels: keep => hudRegistry.closeOtherPanels(keep, ctx), applyCardSizing: () => hudRegistry.applyCardSizing(ctx),
    onDomainSwitch: domain => { UI.codexDomain = domain; pageRegistry.clearSubviews(); renderCodexModal(true); },
    onSearchInput: val => pageRegistry.handleSearchInput(val)
  };
  const hudRegistry = createHudAppletRegistry();
  const pageRegistry = createCodexPageRegistry(ctx);
  Object.assign(ctx, { hudAppletRegistry: hudRegistry, pageRegistry, devStudio: createDevStudioController(ctx) });
  const weatherPage = createWeatherCodexPage(ctx), creaturePage = createCreatureCodexPage(ctx), phenologyPage = createPhenologyCodexPage(ctx);
  [weatherPage, creaturePage, phenologyPage].forEach(p => pageRegistry.registerPage(p));
  const tokenHelper = createTokenStatsHelper({ UI, opts, parseBracketPair, pageRegistry });
  const veilAndFx = createMapVeilAndFx(ctx), hudLayout = createMapHudLayoutEditor(ctx);
  Object.assign(ctx, {
    applyBadgeScale: veilAndFx.applyBadgeScale, applyForecastMarkerFade: veilAndFx.applyForecastMarkerFade,
    renderVeilAndBadges: veilAndFx.renderVeilAndBadges, renderBadgesContent: veilAndFx.renderBadgesContent,
    editingTarget: hudLayout.editingTarget, clampWindowScale: hudLayout.clampWindowScale,
    startHudEdit: hudLayout.startHudEdit, stopHudEdit: hudLayout.stopHudEdit, resetHudLayout: hudLayout.resetHudLayout
  });
  const hudPanels = createMapHudPanels(ctx);
  Object.assign(ctx, { renderToolbar: hudPanels.renderToolbar, renderChangelogModal: hudPanels.renderChangelogModal });

  function renderCodexModal(forceRebuild) {
    const cm = UI.codexModal, api = opts.api;
    const creatureState = api?.domains?.getEvaluatedState
      ? Object.assign({}, api.domains.getEvaluatedState('creature') || {}, api.codex?.getDomainCodex?.('creature') || {})
      : opts.getCreatureState?.();
    creaturePage.revalidateCreatureCodexLightbox(creatureState);
    if (!cm) return;
    if (!UI.codexOpen || UI.codexDomain !== 'creature') { creaturePage.clearCreaturePeek(); creaturePage.dismissCreatureFragmentConfirm(); }
    if (!UI.codexOpen) {
      if (cm._awShell?.domain === 'creature') { cm._awShell.bodyDiv.innerHTML = ''; cm._awShell.creatureBodyHtml = null; }
      cm.style.display = 'none';
      return;
    }
    cm.style.display = 'flex';
    const shell = ensureWorkbenchShell(cm, ctx);
    if (shell.tokenBarDiv) {
      const tokenInfo = tokenHelper.computeCurrentTokenStats();
      const tokenSig = JSON.stringify([tokenInfo.tStats, tokenInfo.rMode, tokenInfo.pureChassis, tokenInfo.cBrief, tokenInfo.srBrief, tokenInfo.hasCreature, tokenInfo.creatureEnabled, tokenInfo.extraItems]);
      if (shell.tokenBarDiv._awTokenSig !== tokenSig) {
        shell.tokenBarDiv._awTokenSig = tokenSig;
        const curDet = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
        UI.codexTokenDetailsOpen = curDet ? Boolean(curDet.open) : Boolean(UI.codexTokenDetailsOpen);
        shell.tokenBarDiv.innerHTML = tokenHelper.buildCollapsibleTokenStatsHtml(tokenInfo, UI.codexTokenDetailsOpen, 'data-aw-codex-token-stats="1"');
        const nextDet = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
        if (nextDet) nextDet.ontoggle = () => { UI.codexTokenDetailsOpen = Boolean(nextDet.open); };
      }
    }
    const domainChanged = shell.domain !== UI.codexDomain;
    if (domainChanged) {
      if (shell.domain === 'creature') { shell.bodyDiv.innerHTML = ''; shell.creatureBodyHtml = null; }
      shell.domain = UI.codexDomain; cm._awKey = null; shell.headDiv._awKey = null; shell.filterBtnsSpan._awKey = null; UI._lastCxFilterSig = null;
      shell.syncTabs(ctx);
    }
    const phenologyState = api?.domains?.getEvaluatedState ? api.domains.getEvaluatedState('phenology') : (typeof opts.getPhenology === 'function' ? opts.getPhenology() : null);
    pageRegistry.renderActivePage(shell, { forceRebuild: Boolean(forceRebuild), domainChanged, creatureState: creatureState || {}, phenologyState });
  }

  function renderAll(forceRebuild) {
    const f = Boolean(forceRebuild);
    veilAndFx.applyForecastMarkerFade(); hudPanels.renderToolbar(); hudPanels.renderModulesPop(f);
    hudPanels.renderSettingsPop(f); hudPanels.renderSubRegionPop(f); veilAndFx.renderVeilAndBadges();
    veilAndFx.renderAstroBar(); hudPanels.renderDetailCard(f); renderCodexModal(f);
    hudRegistry.renderCustomApplets(ctx, f); hudRegistry.applyCardSizing(ctx);
    hudLayout.applyHudLayout(); hudLayout.renderHudEditor();
  }

  function solveTransform(refs) {
    const res = solveOsdLinear(refs, { imgW: IMG_W, imgH: IMG_H });
    if (!res) return false;
    UI.k = res.k; UI.ox = res.ox; UI.oy = res.oy; return true;
  }
  function syncNow() {
    if (!UI.doc || !UI.canvas || !UI.forecastMode) return;
    const rs = collectMapRefs(UI);
    if (rs.length >= 2 && solveTransform(rs)) { UI.estimated = false; veilAndFx.positionOverlayElements(); }
    else if (estimateMapTransform(UI, IMG_W, IMG_H)) { UI.estimated = true; veilAndFx.positionOverlayElements(); }
  }
  function attachObserver() {
    if (UI.observer) { try { UI.observer.disconnect(); } catch (e) { /* ignore */ } UI.observer = null; }
    const ov = UI.overlayHost, Win = UI.doc && UI.doc.defaultView;
    if (!ov || !Win || !Win.MutationObserver) return;
    UI.observer = new Win.MutationObserver(() => syncNow());
    for (const r of UI.refEls) { try { UI.observer.observe(r.el, { attributes: true, attributeFilter: ['style'] }); } catch (e) { /* ignore */ } }
    try { UI.observer.observe(ov, { childList: true }); } catch (e) { /* ignore */ }
  }
  function resetMap() {
    veilAndFx.stopFxLoop();
    if (UI.observer) { try { UI.observer.disconnect(); } catch (e) { /* ignore */ } UI.observer = null; }
    veilAndFx.unmountFrom(UI.canvas);
    Object.assign(UI, { doc: null, canvas: null, overlayHost: null, svg: null, eternalVeil: null, fxCanvas: null, badgesHost: null, toolbar: null, settingsPop: null, modulesPop: null, astroBar: null, detailCard: null, codexModal: null, subRegPop: null, refEls: [], badgeMap: {}, veilMap: {}, ringMap: {}, gradMap: {} });
  }
  const findMap = () => findMapInHost(host, UI.canvas), detectMessageId = doc => detectMapMessageId(host, doc);
  const refreshSnapshot = () => {
    UI.msgId = detectMessageId(UI.doc);
    const api = opts.api;
    if (UI.msgId != null && api?.store?.getFloorSnapshot) { UI.snapshot = api.store.getFloorSnapshot(UI.msgId, { computeFallback: true }) || api.store.getSnapshot?.() || null; return; }
    if (api?.store?.getSnapshot) { UI.snapshot = api.store.getSnapshot(); return; }
    UI.snapshot = (UI.msgId != null && typeof opts.computeFallback === 'function' ? opts.computeFallback(UI.msgId) : null) || (typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null) || (typeof opts.computeFallback === 'function' ? opts.computeFallback(UI.msgId) : null);
  };
  function syncSharedPrefsFromApi() {
    const prefs = opts.api?.store?.getPrefs?.();
    if (!prefs || typeof prefs !== 'object') return;
    for (const k of ['modMapView', 'modTextFloat', 'modMemoBook', 'modMemoAutoCollect', 'textFloatFontSize', 'iconMode', 'codexTheme', 'memoWidthPct', 'memoHeightPct', 'realismMode', 'weatherBracket']) if (prefs[k] !== undefined) UI[k] = prefs[k];
  }
  let unsubscribeStore = opts.api?.store?.subscribe ? opts.api.store.subscribe(['prefs', 'snapshot', 'catalog', 'pool', 'codex', 'version'], changed => {
    if (UI.destroyed) return;
    const list = Array.isArray(changed) ? changed : [];
    if (list.includes('prefs')) syncSharedPrefsFromApi();
    if (list.includes('snapshot')) refreshSnapshot();
    if (UI.doc && UI.canvas) renderAll(true);
  }) : null;

  function tick() {
    if (UI.destroyed) return;
    try {
      if ((UI.canvas && !UI.canvas.isConnected) || (UI.overlayHost && !UI.overlayHost.isConnected)) resetMap();
      const m = findMap();
      if (m && (!UI.canvas || !UI.toolbar || m.doc !== UI.doc || m.canvas !== UI.canvas || m.overlayHost !== UI.overlayHost)) {
        if (m.doc !== UI.doc || m.canvas !== UI.canvas) { veilAndFx.unmountFrom(UI.canvas); Object.assign(UI, { svg: null, eternalVeil: null, fxCanvas: null, badgesHost: null, toolbar: null, settingsPop: null, modulesPop: null, astroBar: null, detailCard: null, codexModal: null, badgeMap: {}, veilMap: {}, ringMap: {}, gradMap: {}, refEls: [] }); }
        else if (m.overlayHost !== UI.overlayHost) UI.refEls = [];
        UI.doc = m.doc; UI.canvas = m.canvas; UI.overlayHost = m.overlayHost; refreshSnapshot();
      }
      if (UI.doc && UI.canvas) {
        if (!UI.snapshot) refreshSnapshot();
        if (veilAndFx.ensureLayers()) {
          if (!UI.refEls.length && UI.overlayHost) { setupMapRefs(host, UI); if (UI.refEls.length >= 2) attachObserver(); }
          const rs = collectMapRefs(UI); UI.estimated = !(rs.length >= 2 && solveTransform(rs));
          if (UI.estimated) estimateMapTransform(UI, IMG_W, IMG_H);
          renderAll(false);
        }
      }
    } catch (e) { if (typeof opts.onWarn === 'function') opts.onWarn(e); }
    UI.mountedTimer = setTimeout(tick, UI.forecastMode && !UI.refEls.length ? 300 : 850);
  }

  const globalRoot = host || (typeof window !== 'undefined' ? window : globalThis);
  globalRoot.AstariaWeather = globalRoot.AstariaWeather || {};
  globalRoot.AstariaWeather.ui = {
    registerCodexPage: def => { registerGlobalCodexPage(def); pageRegistry.registerPage(def); if (UI.codexOpen) renderCodexModal(true); },
    unregisterCodexPage: id => { unregisterGlobalCodexPage(id); pageRegistry.unregisterPage(id); if (UI.codexOpen) renderCodexModal(true); },
    registerHudApplet: def => { registerGlobalHudApplet(def); hudRegistry.registerApplet(def); },
    registerChatPortal: def => { registerGlobalChatPortal(def); hudRegistry.registerChatPortal(def); },
    units: { computePolygonRadarGeometry, renderNDimViewHtml, renderDirectoryTreeHtml, mountOrUpdateDirectoryTree, renderSegmentedPolicyHtml, formatCreatureSections, formatLoreSections, formatLoreJournalHtml }
  };

  return {
    UI, start() { loadUiPrefs(host, UI, { parseBracketPair, clampHudBlock: hudLayout.clampHudBlock, clampWindowScale: hudLayout.clampWindowScale }); syncSharedPrefsFromApi(); tick(); },
    notifyUpdated() { if (UI.doc && UI.canvas) { refreshSnapshot(); renderAll(true); } },
    renderModulesPop: hudPanels.renderModulesPop, renderAstroBar: veilAndFx.renderAstroBar, renderAll,
    openCodexForTerm: (termName, domain) => pageRegistry.openCodexForTerm(termName, domain),
    closePanelsForMemo() { hudRegistry.closeOtherPanels('memo', ctx); renderAll(); },
    getDiagSnapshot: () => ({ mounted: Boolean(UI.doc && UI.canvas && UI.canvas.isConnected), doc: UI.doc || null }),
    destroy() { UI.destroyed = true; if (typeof unsubscribeStore === 'function') { try { unsubscribeStore(); } catch (e) { /* ignore */ } unsubscribeStore = null; } creaturePage.clearCreaturePeek(); creaturePage.dismissCreatureFragmentConfirm(); creaturePage.revalidateCreatureCodexLightbox(null, true); veilAndFx.stopFxLoop(); if (UI.mountedTimer) clearTimeout(UI.mountedTimer); UI.changelogModal?.remove?.(); UI.changelogModal = null; pageRegistry.destroy(); resetMap(); },
    findMap, detectMessageId
  };
}

module.exports = { createMapUiController, formatCreatureSections, VEIL_PALETTE };
