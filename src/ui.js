// OpenSeadragon Map Overlay & Native-Theme Weather Forecast UI (Thin Compatibility Facade)
const UI_DEFAULT_BRACKET = Object.freeze({ open: '《', close: '》', raw: '《》' });
function parseUiBracket(raw) {
  const value = String(raw || UI_DEFAULT_BRACKET.raw);
  const match = value.match(/^(.+?)(?:\s*\|\s*|\s*)(.+)$/);
  return match ? { open: match[1], close: match[2], raw: value } : UI_DEFAULT_BRACKET;
}
const { createInitialUiState, loadUiPrefs, saveUiPrefs } = require('./ui/host/domUtils');
const { findMapInHost, solveOsdLinear, setupMapRefs, resolveLiveMapTransform, detectMapMessageId, resolveTavernHostDoc, ensureCodexModalHost, disposeCodexModalHost, normToAnchorPx, getMapTransformSignature, observeMapTransformTargets } = require('./ui/host/docBridge');
const { ensureUiStyles } = require('./ui/styles/uiStyles');
const { ensureWorkbenchShell, destroyWorkbenchShell } = require('./ui/units/splitShellUnit');
const { renderDirectoryTreeHtml, mountOrUpdateDirectoryTree } = require('./ui/units/directoryTreeUnit');
const { sortCodexDirectoryEntries, codexSearchNormalize, codexSearchBuildGeoTokens, codexSearchEvaluate } = require('./ui/units/directorySortUnit');
const { computePolygonRadarGeometry, renderNDimViewHtml } = require('./ui/units/ndimViewUnit');
const { renderSegmentedPolicyHtml } = require('./ui/units/filterToolbarUnit');
const { formatCreatureSections, formatLoreSections, formatLoreJournalHtml, awLoreCodexCacheSignature, awLoreGetCodexCache, awLoreScheduleCodexCacheWarm, awLoreCancelCodexCacheWarm, awLoreWithCodexCache, awLoreCachedDomainState, awLoreCachedEvaluatedState } = require('./ui/units/loreArticleUnit');
const { createTokenStatsHelper } = require('./ui/units/tokenStatsUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents, SchemaFormUnit } = require('./ui/units/schemaFormUnit');
const { bookShopSyncToast, bookShopDestroyToast } = require('./ui/units/bookShopToastUnit');
const { createCodexPageRegistry, registerGlobalCodexPage, unregisterGlobalCodexPage } = require('./ui/registry/codexPageRegistry');
const { createHudAppletRegistry, registerGlobalHudApplet, unregisterGlobalHudApplet, registerGlobalChatPortal, unregisterGlobalChatPortal } = require('./ui/registry/hudAppletRegistry');
const { createDevStudioController } = require('./ui/studio/devStudioSubview');
const { registerBuiltinCodexPages } = require('./ui/pages/builtinCodexPages');
const { createMapVeilAndFx } = require('./ui/map/mapVeilAndFx');
const { createMapHudLayoutEditor } = require('./ui/map/mapHudLayoutEditor');
const { createMapHudPanels } = require('./ui/map/mapHudPanels');
const { getAwGeoDevExtensionFactory, awGeoHasActiveOverlay, createMapSubRegionHighlight } = require('./ui/map/mapSubRegionHighlight');
const IMG_W = 4864, IMG_H = 2774; function createMapUiController(host, options) {
  const opts = options || {};
  const bracket = opts.api?.codex?.getDisclosureBracket?.();
  const UI = createInitialUiState(bracket?.raw || (typeof bracket === 'string' ? bracket : UI_DEFAULT_BRACKET.raw)); UI.scriptVersion = String(opts.scriptVersion || opts.api?.cdn?.getVersionInfo?.().scriptVersion || '');
  const savePrefs = () => saveUiPrefs(host, UI);
  const normalizeTab = id => (id === 'phenomena' ? 'phenology' : (id === 'books' ? 'book' : id));
  const setActiveTab = tabId => { UI.codexDomain = normalizeTab(tabId); pageRegistry.clearSubviews(); if (UI.codexOpen) renderCodexModal(true); return UI.codexDomain; };
  const ctx = { UI, host, opts, imgW: IMG_W, imgH: IMG_H, savePrefs, ensureStyles: doc => ensureUiStyles(doc, host), toCanvasPx: (nx, ny) => [UI.k * (nx * IMG_W) + UI.ox, UI.k * (ny * IMG_H) + UI.oy], toAnchorPx: (nx, ny) => normToAnchorPx(UI, nx, ny, IMG_W, IMG_H), renderCodexModal: force => renderCodexModal(force), requestRender: force => renderCodexModal(force), syncBookShopToast: toastOpts => bookShopSyncToast(ctx, toastOpts), renderAstroBar: () => veilAndFx.renderAstroBar(), renderAll: force => renderAll(force), closeOtherPanels: keep => { if (keep !== 'lasso' && UI.lassoOpen) Object.assign(UI, { lassoOpen: false, lassoMode: false, geoAuditMode: false }); hudRegistry.closeOtherPanels(keep, ctx); }, applyCardSizing: () => hudRegistry.applyCardSizing(ctx), onDomainSwitch: domain => { UI.codexDomain = normalizeTab(domain); pageRegistry.clearSubviews(); renderCodexModal(true); }, onSearchInput: val => pageRegistry.handleSearchInput(val) };
  const hudRegistry = createHudAppletRegistry(), pageRegistry = createCodexPageRegistry(ctx);
  Object.assign(ctx, { hudAppletRegistry: hudRegistry, pageRegistry, devStudio: createDevStudioController(ctx) });
  registerBuiltinCodexPages(ctx, pageRegistry);
  const tokenHelper = createTokenStatsHelper({ UI, opts, parseBracketPair: parseUiBracket, pageRegistry });
  const subRegionHighlight = createMapSubRegionHighlight(ctx), devExtFactory = getAwGeoDevExtensionFactory();
  const geoDevTool = typeof devExtFactory === 'function' ? devExtFactory(ctx) : null;
  const veilAndFx = createMapVeilAndFx(ctx), hudLayout = createMapHudLayoutEditor(ctx);
  Object.assign(ctx, { subRegionHighlight, geoDevTool, syncNow: () => syncNow(), applyBadgeScale: veilAndFx.applyBadgeScale, applyForecastMarkerFade: veilAndFx.applyForecastMarkerFade, renderVeilAndBadges: veilAndFx.renderVeilAndBadges, renderBadgesContent: veilAndFx.renderBadgesContent, editingTarget: hudLayout.editingTarget, clampWindowScale: hudLayout.clampWindowScale, startHudEdit: hudLayout.startHudEdit, stopHudEdit: hudLayout.stopHudEdit, resetHudLayout: hudLayout.resetHudLayout });
  const hudPanels = createMapHudPanels(ctx);
  Object.assign(ctx, { makeGripCtx: hudPanels.makeGripCtx, renderToolbar: hudPanels.renderToolbar, renderChangelogModal: hudPanels.renderChangelogModal });
  const syncManifestCodexPages = () => pageRegistry.syncManifestPages();
  function renderCodexModal(forceRebuild) {
    if (!UI.codexOpen) {
      UI._codexHeroDeferred = false; const cm = UI.codexModal; if (!cm) return;
      pageRegistry.resetEphemeralPeeks(); pageRegistry.runLifecycleHook('clearCreaturePeek');
      if (pageRegistry.getPage(cm._awShell?.domain)?.capabilities?.includes('creatureLightbox')) { cm._awShell.bodyDiv.innerHTML = ''; cm._awShell._awCodexSelectionCache = null; cm._awShell._awCreatureSelectionCache = null; }
      cm.style.display = 'none'; return;
    }
    syncManifestCodexPages(); const vis = pageRegistry.getVisiblePages(ctx); if (vis.length && !vis.some(p => p.id === UI.codexDomain)) UI.codexDomain = vis[0].id;
    ensureCodexModalHost(host, UI, { ensureStyles: doc => ensureUiStyles(doc, host), refreshSnapshot });
    const cm = UI.codexModal, api = opts.api; if (!cm) return; cm.style.display = 'flex';
    cm.style?.setProperty?.('--aw-font-scale', String(Number.isFinite(Number(UI.fontScale)) && Number(UI.fontScale) > 0 ? Math.max(0.85, Math.min(1.25, Number(UI.fontScale))) : 1));
    const shell = ensureWorkbenchShell(cm, ctx);
    const cacheSignature = awLoreCodexCacheSignature(UI);
    const codexCache = awLoreGetCodexCache(UI, UI.codexDomain, cacheSignature);
    shell._awCodexRenderCache = codexCache;
    const needsCreatureState = UI.codexDomain === 'creature' || Boolean(UI.creatureCodex?.lightbox);
    const creatureState = needsCreatureState ? awLoreWithCodexCache(codexCache, () => awLoreCachedDomainState(api, 'creature', opts.getCreatureState?.())) : {};
    if (needsCreatureState) pageRegistry.runLifecycleHook('revalidateCreatureCodexLightbox', creatureState);
    if (!pageRegistry.activePageHasCapability('creatureLightbox')) pageRegistry.runLifecycleHook('clearCreaturePeek');
    if (shell.tokenBarDiv) {
      const prefsNow = api?.store?.getPrefs ? (api.store.getPrefs() || {}) : null;
      const tokenCacheSig = `${cacheSignature}|${Boolean(UI.codexTokenDetailsOpen)}|${prefsNow?.realismMode ?? UI.realismMode}|${prefsNow?.pureChassisMode ?? ''}|${prefsNow?.continentBrief ?? ''}|${prefsNow?.subRegionBrief ?? ''}|${prefsNow?.weatherBracket ?? UI.weatherBracket}|${UI._tickRevision || 0}`;
      if (shell._awTokenCacheSig !== tokenCacheSig) {
        shell._awTokenCacheSig = tokenCacheSig;
        const ti = tokenHelper.computeCurrentTokenStats();
        const sig = JSON.stringify([ti.tStats, ti.rMode, ti.pureChassis, ti.cBrief, ti.srBrief, ti.weatherEnabled, ti.phenologyEnabled, ti.plantEnabled, ti.materialEnabled, ti.bookEnabled, ti.hasCreature, ti.creatureEnabled, ti.memoShareChars, ti.materialChars, ti.bookWakeChars, ti.bookShopChars, ti.customDomainsChars, ti.customBudgetWarn, ti.extraItems]);
        if (shell.tokenBarDiv._awTokenSig !== sig) {
          shell.tokenBarDiv._awTokenSig = sig; UI.codexTokenDetailsOpen = Boolean(shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]')?.open ?? UI.codexTokenDetailsOpen);
          shell.tokenBarDiv.innerHTML = tokenHelper.buildCollapsibleTokenStatsHtml(ti, UI.codexTokenDetailsOpen, 'data-aw-codex-token-stats="1"');
          const nxt = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]'); if (nxt) nxt.ontoggle = () => { UI.codexTokenDetailsOpen = Boolean(nxt.open); };
        }
      }
    }
    const domainChanged = shell.domain !== UI.codexDomain;
    if (domainChanged) {
      pageRegistry.resetEphemeralPeeks();
      if (shell.domain === 'creature') { shell.bodyDiv.innerHTML = ''; shell._awCodexSelectionCache = null; shell._awCreatureSelectionCache = null; }
      Object.assign(shell, { domain: UI.codexDomain }); cm._awKey = shell.headDiv._awKey = shell.filterBtnsSpan._awKey = UI._lastCxFilterSig = null; shell.syncTabs(ctx);
    }
    const phenologyState = UI.codexDomain === 'phenology' ? awLoreWithCodexCache(codexCache, () => awLoreCachedEvaluatedState(api, 'phenology', opts.getPhenology?.())) : null;
    pageRegistry.renderActivePage(shell, { forceRebuild: Boolean(forceRebuild), domainChanged, creatureState: creatureState || {}, phenologyState, codexCache });
    if (!UI._codexPrewarmTimer) UI._codexPrewarmTimer = setTimeout(() => { UI._codexPrewarmTimer = null; if (!UI.destroyed && UI.codexOpen) pageRegistry.prewarmDomainPages(shell, ctx, undefined, awLoreCodexCacheSignature(UI)); }, 0);
    awLoreScheduleCodexCacheWarm(UI, api, cacheSignature, { creature: opts.getCreatureState });
  }
  function renderAll(forceRebuild) {
    const f = Boolean(forceRebuild);
    veilAndFx.applyForecastMarkerFade(); hudPanels.renderToolbar(); hudPanels.renderSettingsPop(f); hudPanels.renderSubRegionPop(f); veilAndFx.renderVeilAndBadges(); subRegionHighlight.renderGeoOverlay(); geoDevTool?.renderDock?.(f); veilAndFx.renderAstroBar(); hudPanels.renderDetailCard(f);
    if (UI.codexOpen || (UI.codexModal && UI.codexModal.style.display !== 'none')) renderCodexModal(f); hudRegistry.renderCustomApplets(ctx, f); hudRegistry.applyCardSizing(ctx); hudLayout.applyHudLayout(); hudLayout.renderHudEditor();
  }
  function syncNow() { if (UI.destroyed || !UI.doc || !UI.canvas || (!UI.forecastMode && !awGeoHasActiveOverlay(UI))) return; const pSig = UI._lastTransformSig || ''; if (resolveLiveMapTransform(host, UI, IMG_W, IMG_H, syncNow)) { const nSig = getMapTransformSignature(UI); if (nSig !== pSig || !UI._hasPositionedOnce) { UI._lastTransformSig = nSig; UI._hasPositionedOnce = true; veilAndFx.positionOverlayElements(); } } }
  function disconnectMapObserver() { if (UI.observer) { try { UI.observer.disconnect(); } catch (e) { /* ignore */ } UI.observer = null; } }
  function attachObserver() { disconnectMapObserver(); UI.observer = observeMapTransformTargets(UI, syncNow); } function resetMap() {
    veilAndFx.stopFxLoop(); disconnectMapObserver(); veilAndFx.unmountFrom(UI.canvas);
    const keepTopCodex = UI.codexModal?.getAttribute?.('data-aw-top-portal') === '1'; if (!keepTopCodex && UI.codexModal) { destroyWorkbenchShell(UI.codexModal._awShell); disposeCodexModalHost(UI.codexModal); UI.codexModal.remove?.(); } Object.assign(UI, { doc: null, canvas: null, overlayHost: null, svg: null, eternalVeil: null, fxCanvas: null, badgesHost: null, toolbar: null, settingsPop: null, astroBar: null, detailCard: null, codexModal: keepTopCodex ? UI.codexModal : null, subRegPop: null, refEls: [], mapMarkersLoaded: false, transformMode: 'none', badgeMap: {}, veilMap: {}, ringMap: {}, gradMap: {} });
  } const findMap = () => findMapInHost(host, UI.canvas), detectMessageId = doc => detectMapMessageId(host, doc);
  const refreshSnapshot = () => {
    UI.msgId = detectMessageId(UI.doc) ?? UI.snapshot?.msgId ?? host.getLastMessageId?.() ?? null; const api = opts.api;
    if (UI.msgId != null && api?.store?.getFloorSnapshot) { UI.snapshot = api.store.getFloorSnapshot(UI.msgId, { computeFallback: true }) || api.store.getSnapshot?.() || null; return; } if (api?.store?.getSnapshot) { UI.snapshot = api.store.getSnapshot(); UI.msgId = UI.msgId ?? UI.snapshot?.msgId ?? null; return; }
    UI.snapshot = (UI.msgId != null ? opts.computeFallback?.(UI.msgId) : null) || opts.getSnapshot?.() || opts.computeFallback?.(UI.msgId) || null;
  }; function syncSharedPrefsFromApi() {
    const prefs = opts.api?.store?.getPrefs?.(); if (!prefs || typeof prefs !== 'object') return; for (const k of ['modMapView', 'modTextFloat', 'modMemoBook', 'modMemoAutoCollect', 'textFloatFontSize', 'fontScale', 'iconMode', 'codexTheme', 'memoWidthPct', 'memoHeightPct', 'realismMode', 'weatherBracket']) if (prefs[k] !== undefined) UI[k] = prefs[k];
  }
  const themeSig = () => ['iconMode', 'codexTheme', 'fontScale'].map(k => String(UI[k])).join('|');
  let unsubscribeStore = opts.api?.store?.subscribe ? opts.api.store.subscribe(['prefs', 'snapshot', 'catalog', 'pool', 'codex', 'cues', 'memo', 'bookShop', 'tokenBudget', 'pendingNear', 'version'], changed => {
    if (UI.destroyed) return; const list = Array.isArray(changed) ? changed : [];
    UI._tickRevision = (UI._tickRevision || 0) + 1;
    if (list.some(key => ['catalog', 'snapshot', 'pool', 'codex', 'cues', 'memo', 'bookShop', 'tokenBudget', 'pendingNear'].includes(key))) UI._codexDataRevision = (UI._codexDataRevision || 0) + 1;
    const before = themeSig(); if (list.includes('prefs')) syncSharedPrefsFromApi();
    const force = list.includes('catalog') || themeSig() !== before; // Perf: only catalog/theme/icon swaps may bypass the _awKey/_awLastHtml caches
    if (list.includes('catalog')) syncManifestCodexPages(); if (list.includes('snapshot')) refreshSnapshot(); if (list.includes('version')) hudRegistry.syncHostCodexShortcuts(ctx);
    UI._storeRenderedJustNow = true; UI._skipNextTickRender = true; bookShopSyncToast(ctx);
    if (UI.doc && UI.canvas) renderAll(force); else if (UI.codexOpen) renderCodexModal(force);
  }) : null;
  function tick() {
    if (UI.destroyed) return;
    // Perf: cap the 300ms "waiting for landmark refs" fast retry at 6 rounds so a world book without named-city landmarks cannot lock the UI into a permanent high-frequency sweep.
    const wantFast = UI.forecastMode && !UI.refEls.length && (UI._fastRetryCount = (UI._fastRetryCount || 0) + 1) <= 6; if (!wantFast) UI._fastRetryCount = 0;
    const schedule = () => { UI.mountedTimer = setTimeout(tick, wantFast ? 300 : 850); };
    // Perf: findMapInHost() walks every tavern iframe + getBoundingClientRect. While our own canvas/toolbar are still connected only probe every 6th tick as a safety net.
    const mapAlive = Boolean(UI.canvas && UI.canvas.isConnected && UI.toolbar && UI.toolbar.isConnected);
    const probeMap = !mapAlive || ((UI._mapProbeTick = (UI._mapProbeTick || 0) + 1) % 6 === 1);
    const m = probeMap ? findMap() : null, mapChanged = Boolean(m && (!UI.canvas || !UI.toolbar || m.doc !== UI.doc || m.canvas !== UI.canvas || m.overlayHost !== UI.overlayHost));
    const mapLost = Boolean((UI.canvas && !UI.canvas.isConnected) || (UI.overlayHost && !UI.overlayHost.isConnected));
    const tickDigest = JSON.stringify([UI.codexOpen, UI.msgId, UI.codexOpen ? UI.codexDomain : 'closed', UI.snapshot?.awaitingWorldTime, UI.snapshot?.time, UI.snapshot?.ephemeris?.benchmark?.timeText, UI.snapshot?.location, UI.snapshot?.currentRegion?.candidates?.length, UI._tickRevision || 0]);
    UI._storeRenderedJustNow = false;
    if (UI._skipNextTickRender && !mapChanged && !mapLost) { UI._skipNextTickRender = false; UI._lastTickDigest = tickDigest; if (UI.doc && UI.canvas) syncNow(); schedule(); return; }
    if (!mapChanged && !mapLost && tickDigest === UI._lastTickDigest) { if (UI.doc && UI.canvas) syncNow(); schedule(); return; }
    UI._lastTickDigest = tickDigest; hudRegistry.syncHostCodexShortcuts(ctx);
    try {
      if (mapLost) resetMap();
      const cur = m;
      if (cur && (!UI.canvas || !UI.toolbar || cur.doc !== UI.doc || cur.canvas !== UI.canvas || cur.overlayHost !== UI.overlayHost)) {
        disconnectMapObserver();
        if (cur.doc !== UI.doc || cur.canvas !== UI.canvas) { const keepTopCodex = Boolean(UI.codexModal && (UI.codexModal.getAttribute?.('data-aw-top-portal') === '1' || cur.doc === UI.doc)); veilAndFx.unmountFrom(UI.canvas); Object.assign(UI, { svg: null, eternalVeil: null, fxCanvas: null, badgesHost: null, toolbar: null, settingsPop: null, astroBar: null, detailCard: null, codexModal: keepTopCodex ? UI.codexModal : null, badgeMap: {}, veilMap: {}, ringMap: {}, gradMap: {}, refEls: [] }); }
        else if (cur.overlayHost !== UI.overlayHost) UI.refEls = [];
        UI.doc = cur.doc; UI.canvas = cur.canvas; UI.overlayHost = cur.overlayHost; refreshSnapshot();
      }
      if (UI.doc && UI.canvas) {
        if (UI.codexOpen || !UI.codexModal || mapChanged) ensureCodexModalHost(host, UI, { ensureStyles: doc => ensureUiStyles(doc, host), refreshSnapshot });
        if (!UI.snapshot) refreshSnapshot();
        if (veilAndFx.ensureLayers()) {
          if (!UI.mapMarkersLoaded || (!UI.refEls.length && UI.overlayHost)) { setupMapRefs(host, UI, opts.api); attachObserver(); } else if (!UI.observer) attachObserver();
          resolveLiveMapTransform(host, UI, IMG_W, IMG_H, syncNow); renderAll(false);
        }
      } else if (UI.codexOpen) renderCodexModal(false);
    } catch (e) { opts.onWarn?.(e); }
    schedule();
  } const globalRoot = host || (typeof window !== 'undefined' ? window : globalThis);
  const hadAstariaWeather = globalRoot.AstariaWeather !== undefined; globalRoot.AstariaWeather = globalRoot.AstariaWeather || {};
  const previousAstariaWeather = globalRoot.AstariaWeather; const previousUiSdk = previousAstariaWeather.ui;
  const uiSdk = {
    registerCodexPage: def => { if (UI.destroyed) return false; const registered = registerGlobalCodexPage(def); if (registered && UI.codexOpen) renderCodexModal(true); return registered; },
    unregisterCodexPage: id => { if (UI.destroyed) return false; const removed = unregisterGlobalCodexPage(id); if (removed && UI.codexOpen) renderCodexModal(true); return removed; },
    registerHudApplet: def => { if (UI.destroyed) return false; registerGlobalHudApplet(def); return hudRegistry.registerApplet(def); },
    unregisterHudApplet: id => { if (UI.destroyed) return false; const ok = hudRegistry.unregisterApplet(id, UI.doc); unregisterGlobalHudApplet(id); if (UI.doc) hudPanels.renderToolbar(true); return ok; },
    registerChatPortal: def => { if (UI.destroyed) return false; registerGlobalChatPortal(def); return hudRegistry.registerChatPortal(def); },
    unregisterChatPortal: id => { if (UI.destroyed) return false; unregisterGlobalChatPortal(id); return hudRegistry.unregisterChatPortal(id, UI.hostDoc || resolveTavernHostDoc(host, UI.doc)); }, registerStudioPlugin: def => { if (UI.destroyed) return false; return ctx.devStudio.getStudioRegistry().registerPlugin(def); }, unregisterStudioPlugin: id => { if (UI.destroyed) return false; return ctx.devStudio.getStudioRegistry().unregisterPlugin(id); },
    units: { computePolygonRadarGeometry, renderNDimViewHtml, renderDirectoryTreeHtml, mountOrUpdateDirectoryTree, sortCodexDirectoryEntries, codexSearchNormalize, codexSearchBuildGeoTokens, codexSearchEvaluate, renderSegmentedPolicyHtml, formatCreatureSections, formatLoreSections, formatLoreJournalHtml, SchemaFormUnit, renderSchemaFormHtml, bindSchemaFormEvents }
  };
  globalRoot.AstariaWeather.ui = uiSdk;
  return {
    UI, setActiveTab, start() { if (UI.destroyed) return; loadUiPrefs(host, UI, { parseBracketPair: parseUiBracket, scriptVersion: UI.scriptVersion, compareVersions: (left, right) => opts.api?.cdn?.compareVersions?.(left, right) || 0, clampHudBlock: hudLayout.clampHudBlock, clampWindowScale: hudLayout.clampWindowScale }); syncSharedPrefsFromApi(); refreshSnapshot(); hudRegistry.syncHostCodexShortcuts(ctx); bookShopSyncToast(ctx); tick(); },
    notifyUpdated() { if (UI.destroyed) return; if (UI._storeRenderedJustNow === true) { UI._storeRenderedJustNow = false; return; } refreshSnapshot(); bookShopSyncToast(ctx); if (UI.doc && UI.canvas) renderAll(true); else { hudRegistry.syncHostCodexShortcuts(ctx); if (UI.codexOpen) renderCodexModal(true); } },
    renderAstroBar: veilAndFx.renderAstroBar, renderAll, openCodexForTerm: (termName, domain) => { if (UI.destroyed) return null; return pageRegistry.openCodexForTerm(termName, normalizeTab(domain)); }, closePanelsForMemo() { if (UI.destroyed) return; hudRegistry.closeOtherPanels('memo', ctx); renderAll(); }, getDiagSnapshot: () => ({ mounted: Boolean(UI.doc && UI.canvas && UI.canvas.isConnected), doc: UI.doc || null }),
    destroy() { UI.destroyed = true; UI.codexOpen = false; if (UI._codexPrewarmTimer) clearTimeout(UI._codexPrewarmTimer); awLoreCancelCodexCacheWarm(UI); if (typeof unsubscribeStore === 'function') { try { unsubscribeStore(); } catch (e) { /* ignore */ } unsubscribeStore = null; } bookShopDestroyToast(ctx); ctx.devStudio?.destroy?.(); pageRegistry.runLifecycleHook('clearCreaturePeek'); pageRegistry.runLifecycleHook('revalidateCreatureCodexLightbox', null, true); const oldCodexModal = UI.codexModal; if (oldCodexModal) { destroyWorkbenchShell(oldCodexModal._awShell); disposeCodexModalHost(oldCodexModal); } veilAndFx.stopFxLoop(); if (UI.mountedTimer) clearTimeout(UI.mountedTimer); UI.changelogModal?.remove?.(); UI.changelogModal = null; hudRegistry.destroyShortcuts(ctx); oldCodexModal?.remove?.(); UI.codexModal = null; pageRegistry.destroy(); resetMap(); if (globalRoot.AstariaWeather?.ui === uiSdk) { if (previousUiSdk === undefined) delete globalRoot.AstariaWeather.ui; else globalRoot.AstariaWeather.ui = previousUiSdk; if (!hadAstariaWeather && globalRoot.AstariaWeather && Object.keys(globalRoot.AstariaWeather).length === 0) delete globalRoot.AstariaWeather; } },
    findMap, detectMessageId };
}
module.exports = { createMapUiController, formatCreatureSections };
