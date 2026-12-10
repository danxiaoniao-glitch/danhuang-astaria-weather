// OpenSeadragon Map Overlay & Native-Theme Weather Forecast UI (Thin Compatibility Facade)
// Delegates rendering, registries, and interactions to modular src/ui/** units.
const UI_DEFAULT_BRACKET = Object.freeze({ open: '《', close: '》', raw: '《》' });
function parseUiBracket(raw) {
  const value = String(raw || UI_DEFAULT_BRACKET.raw);
  const match = value.match(/^(.+?)(?:\s*\|\s*|\s*)(.+)$/);
  return match ? { open: match[1], close: match[2], raw: value } : UI_DEFAULT_BRACKET;
}
const { createInitialUiState, loadUiPrefs, saveUiPrefs } = require('./ui/host/domUtils');
const { findMapInHost, solveOsdLinear, setupMapRefs, resolveLiveMapTransform, detectMapMessageId, resolveTavernHostDoc, ensureCodexModalHost, disposeCodexModalHost } = require('./ui/host/docBridge');
const { ensureUiStyles } = require('./ui/styles/uiStyles');
const { ensureWorkbenchShell, destroyWorkbenchShell } = require('./ui/units/splitShellUnit');
const { renderDirectoryTreeHtml, mountOrUpdateDirectoryTree } = require('./ui/units/directoryTreeUnit');
const { sortCodexDirectoryEntries } = require('./ui/units/directorySortUnit');
const { computePolygonRadarGeometry, renderNDimViewHtml } = require('./ui/units/ndimViewUnit');
const { renderSegmentedPolicyHtml } = require('./ui/units/filterToolbarUnit');
const { formatCreatureSections, formatLoreSections, formatLoreJournalHtml, awLoreCodexCacheSignature, awLoreGetCodexCache, awLoreScheduleCodexCacheWarm, awLoreCancelCodexCacheWarm, awLoreWithCodexCache, awLoreCachedDomainState, awLoreCachedEvaluatedState } = require('./ui/units/loreArticleUnit');
const { createTokenStatsHelper } = require('./ui/units/tokenStatsUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents, SchemaFormUnit } = require('./ui/units/schemaFormUnit');
const { createCodexPageRegistry, registerGlobalCodexPage, unregisterGlobalCodexPage } = require('./ui/registry/codexPageRegistry');
const { createHudAppletRegistry, registerGlobalHudApplet, unregisterGlobalHudApplet, registerGlobalChatPortal, unregisterGlobalChatPortal } = require('./ui/registry/hudAppletRegistry');
const { createDevStudioController } = require('./ui/pages/devStudioSubview');
const { registerBuiltinCodexPages } = require('./ui/pages/builtinCodexPages');
const { createMapVeilAndFx } = require('./ui/map/mapVeilAndFx');
const { createMapHudLayoutEditor } = require('./ui/map/mapHudLayoutEditor');
const { createMapHudPanels } = require('./ui/map/mapHudPanels');
const { getAwGeoDevExtensionFactory, awGeoHasActiveOverlay, createMapSubRegionHighlight } = require('./ui/map/mapSubRegionHighlight');
const IMG_W = 4864, IMG_H = 2774; function createMapUiController(host, options) {
  const opts = options || {};
  const UI = createInitialUiState(opts.api?.codex?.getDisclosureBracket?.() || UI_DEFAULT_BRACKET); UI.scriptVersion = String(opts.scriptVersion || opts.api?.cdn?.getVersionInfo?.().scriptVersion || '');
  const savePrefs = () => saveUiPrefs(host, UI);
  const normalizeTab = id => (id === 'phenomena' ? 'phenology' : id);
  const setActiveTab = tabId => { UI.codexDomain = normalizeTab(tabId); pageRegistry.clearSubviews(); if (UI.codexOpen) renderCodexModal(true); return UI.codexDomain; };
  const ctx = { UI, host, opts, imgW: IMG_W, imgH: IMG_H, savePrefs, ensureStyles: doc => ensureUiStyles(doc, host), toCanvasPx: (nx, ny) => [UI.k * (nx * IMG_W) + UI.ox, UI.k * (ny * IMG_H) + UI.oy], renderCodexModal: force => renderCodexModal(force), requestRender: force => renderCodexModal(force), renderAstroBar: () => veilAndFx.renderAstroBar(), renderAll: force => renderAll(force), closeOtherPanels: keep => { if (keep !== 'lasso' && UI.lassoOpen) Object.assign(UI, { lassoOpen: false, lassoMode: false, geoAuditMode: false }); hudRegistry.closeOtherPanels(keep, ctx); }, applyCardSizing: () => hudRegistry.applyCardSizing(ctx), onDomainSwitch: domain => { UI.codexDomain = normalizeTab(domain); pageRegistry.clearSubviews(); renderCodexModal(true); }, onSearchInput: val => pageRegistry.handleSearchInput(val) };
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
      const cm = UI.codexModal; if (!cm) return;
      pageRegistry.resetEphemeralPeeks(); pageRegistry.runLifecycleHook('clearCreaturePeek');
      if (pageRegistry.getPage(cm._awShell?.domain)?.capabilities?.includes('creatureLightbox')) { cm._awShell.bodyDiv.innerHTML = ''; cm._awShell._awCodexSelectionCache = null; cm._awShell._awCreatureSelectionCache = null; }
      cm.style.display = 'none'; return;
    }
    syncManifestCodexPages();
    ensureCodexModalHost(host, UI, { ensureStyles: doc => ensureUiStyles(doc, host), refreshSnapshot });
    const cm = UI.codexModal, api = opts.api; if (!cm) return; cm.style.display = 'flex';
    cm.style?.setProperty?.('--aw-font-scale', String(Number.isFinite(Number(UI.fontScale)) && Number(UI.fontScale) > 0 ? Math.max(0.85, Math.min(1.25, Number(UI.fontScale))) : 1));
    const shell = ensureWorkbenchShell(cm, ctx);
    const cacheSignature = awLoreCodexCacheSignature(UI);
    const codexCache = awLoreGetCodexCache(UI, UI.codexDomain, cacheSignature);
    shell._awCodexRenderCache = codexCache;
    const needsCreatureState = UI.codexDomain === 'creature' || Boolean(UI.creatureCodex?.lightbox);
    const creatureState = needsCreatureState
      ? awLoreWithCodexCache(codexCache, () => awLoreCachedDomainState(api, 'creature', opts.getCreatureState?.()))
      : {};
    if (needsCreatureState) pageRegistry.runLifecycleHook('revalidateCreatureCodexLightbox', creatureState);
    if (!pageRegistry.activePageHasCapability('creatureLightbox')) pageRegistry.runLifecycleHook('clearCreaturePeek');
    if (shell.tokenBarDiv) {
      const tokenCacheSig = `${cacheSignature}|${Boolean(UI.codexTokenDetailsOpen)}`;
      if (shell._awTokenCacheSig !== tokenCacheSig) {
        shell._awTokenCacheSig = tokenCacheSig;
        const ti = tokenHelper.computeCurrentTokenStats();
        const sig = JSON.stringify([ti.tStats, ti.rMode, ti.pureChassis, ti.cBrief, ti.srBrief, ti.hasCreature, ti.creatureEnabled, ti.memoShareChars, ti.customDomainsChars, ti.extraItems]);
        if (shell.tokenBarDiv._awTokenSig !== sig) {
          shell.tokenBarDiv._awTokenSig = sig;
          UI.codexTokenDetailsOpen = Boolean(shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]')?.open ?? UI.codexTokenDetailsOpen);
          shell.tokenBarDiv.innerHTML = tokenHelper.buildCollapsibleTokenStatsHtml(ti, UI.codexTokenDetailsOpen, 'data-aw-codex-token-stats="1"');
          const nxt = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
          if (nxt) nxt.ontoggle = () => { UI.codexTokenDetailsOpen = Boolean(nxt.open); };
        }
      }
    }
    const domainChanged = shell.domain !== UI.codexDomain;
    if (domainChanged) {
      pageRegistry.resetEphemeralPeeks();
      if (shell.domain === 'creature') { shell.bodyDiv.innerHTML = ''; shell._awCodexSelectionCache = null; shell._awCreatureSelectionCache = null; }
      Object.assign(shell, { domain: UI.codexDomain }); cm._awKey = shell.headDiv._awKey = shell.filterBtnsSpan._awKey = UI._lastCxFilterSig = null; shell.syncTabs(ctx);
    }
    const phenologyState = UI.codexDomain === 'phenology'
      ? awLoreWithCodexCache(codexCache, () => awLoreCachedEvaluatedState(api, 'phenology', opts.getPhenology?.()))
      : null;
    pageRegistry.renderActivePage(shell, { forceRebuild: Boolean(forceRebuild), domainChanged, creatureState: creatureState || {}, phenologyState, codexCache });
    if (!UI._codexPrewarmTimer) UI._codexPrewarmTimer = setTimeout(() => { UI._codexPrewarmTimer = null; if (!UI.destroyed && UI.codexOpen) pageRegistry.prewarmDomainPages(shell, ctx, undefined, awLoreCodexCacheSignature(UI)); }, 0);
    awLoreScheduleCodexCacheWarm(UI, api, cacheSignature, { creature: opts.getCreatureState });
  }
  function renderAll(forceRebuild) {
    const f = Boolean(forceRebuild);
    veilAndFx.applyForecastMarkerFade(); hudPanels.renderToolbar(); hudPanels.renderSettingsPop(f); hudPanels.renderSubRegionPop(f); veilAndFx.renderVeilAndBadges(); subRegionHighlight.renderGeoOverlay(); geoDevTool?.renderDock?.(f); veilAndFx.renderAstroBar(); hudPanels.renderDetailCard(f);
    if (UI.codexOpen || (UI.codexModal && UI.codexModal.style.display !== 'none')) renderCodexModal(f); hudRegistry.renderCustomApplets(ctx, f); hudRegistry.applyCardSizing(ctx); hudLayout.applyHudLayout(); hudLayout.renderHudEditor();
  }
  function scheduleOverlayPosition() { if (UI.destroyed || !UI.doc || !UI.canvas) return; const raf = UI.doc?.defaultView?.requestAnimationFrame || host?.requestAnimationFrame; if (typeof raf === 'function') { if (UI._rafSyncId == null) UI._rafSyncId = raf(() => { UI._rafSyncId = null; if (!UI.destroyed && UI.doc && UI.canvas) veilAndFx.positionOverlayElements(); }); } else veilAndFx.positionOverlayElements(); }
  function syncNow() { if (UI.destroyed || !UI.doc || !UI.canvas || (!UI.forecastMode && !awGeoHasActiveOverlay(UI))) return; const pK = UI.k, pX = UI.ox, pY = UI.oy; if (resolveLiveMapTransform(host, UI, IMG_W, IMG_H, syncNow) && (pK !== UI.k || pX !== UI.ox || pY !== UI.oy || !UI._hasPositionedOnce)) { UI._hasPositionedOnce = true; scheduleOverlayPosition(); } }
  function disconnectMapObserver() { if (UI._rafSyncId != null) { const caf = UI.doc?.defaultView?.cancelAnimationFrame || host?.cancelAnimationFrame; if (typeof caf === 'function') { try { caf(UI._rafSyncId); } catch (e) { /* ignore */ } } UI._rafSyncId = null; } if (UI.observer) { try { UI.observer.disconnect(); } catch (e) { /* ignore */ } UI.observer = null; } }
  function attachObserver() {
    disconnectMapObserver(); const cv = UI.canvas, ov = UI.overlayHost, Win = UI.doc?.defaultView; if ((!cv && !ov) || !Win?.MutationObserver) return;
    UI.observer = new Win.MutationObserver(() => syncNow()); if (cv) { try { UI.observer.observe(cv, { attributes: true, attributeFilter: ['style', 'class'] }); } catch (e) { /* ignore */ } }
    for (const r of UI.refEls) { try { UI.observer.observe(r.el, { attributes: true, attributeFilter: ['style'] }); } catch (e) { /* ignore */ } } if (ov) { try { UI.observer.observe(ov, { childList: true, attributes: true, attributeFilter: ['style'] }); } catch (e) { /* ignore */ } }
  } function resetMap() {
    veilAndFx.stopFxLoop(); disconnectMapObserver(); veilAndFx.unmountFrom(UI.canvas);
    const keepTopCodex = UI.codexModal?.getAttribute?.('data-aw-top-portal') === '1'; if (!keepTopCodex && UI.codexModal) { destroyWorkbenchShell(UI.codexModal._awShell); disposeCodexModalHost(UI.codexModal); UI.codexModal.remove?.(); } Object.assign(UI, { doc: null, canvas: null, overlayHost: null, svg: null, eternalVeil: null, fxCanvas: null, badgesHost: null, toolbar: null, settingsPop: null, astroBar: null, detailCard: null, codexModal: keepTopCodex ? UI.codexModal : null, subRegPop: null, refEls: [], mapMarkersLoaded: false, transformMode: 'none', badgeMap: {}, veilMap: {}, ringMap: {}, gradMap: {} });
  } const findMap = () => findMapInHost(host, UI.canvas), detectMessageId = doc => detectMapMessageId(host, doc);
  const refreshSnapshot = () => {
    UI.msgId = detectMessageId(UI.doc) ?? UI.snapshot?.msgId ?? host.getLastMessageId?.() ?? null; const api = opts.api;
    if (UI.msgId != null && api?.store?.getFloorSnapshot) { UI.snapshot = api.store.getFloorSnapshot(UI.msgId, { computeFallback: true }) || api.store.getSnapshot?.() || null; return; } if (api?.store?.getSnapshot) { UI.snapshot = api.store.getSnapshot(); UI.msgId = UI.msgId ?? UI.snapshot?.msgId ?? null; return; }
    UI.snapshot = (UI.msgId != null ? opts.computeFallback?.(UI.msgId) : null) || opts.getSnapshot?.() || opts.computeFallback?.(UI.msgId) || null;
  }; function syncSharedPrefsFromApi() {
    const prefs = opts.api?.store?.getPrefs?.(); if (!prefs || typeof prefs !== 'object') return; for (const k of ['modMapView', 'modTextFloat', 'modMemoBook', 'modMemoAutoCollect', 'textFloatFontSize', 'fontScale', 'iconMode', 'codexTheme', 'memoWidthPct', 'memoHeightPct', 'realismMode', 'weatherBracket']) if (prefs[k] !== undefined) UI[k] = prefs[k];
  } let unsubscribeStore = opts.api?.store?.subscribe ? opts.api.store.subscribe(['prefs', 'snapshot', 'catalog', 'pool', 'codex', 'cues', 'version'], changed => {
    if (UI.destroyed) return; const list = Array.isArray(changed) ? changed : [];
    UI._tickRevision = (UI._tickRevision || 0) + 1;
    if (list.some(key => ['catalog', 'snapshot', 'pool', 'codex', 'cues'].includes(key))) UI._codexDataRevision = (UI._codexDataRevision || 0) + 1;
    if (list.includes('prefs')) syncSharedPrefsFromApi();
    if (list.includes('catalog')) syncManifestCodexPages();
    if (list.includes('snapshot')) refreshSnapshot();
    if (UI.doc && UI.canvas) renderAll(true); else if (UI.codexOpen) renderCodexModal(true);
  }) : null;
  function tick() {
    if (UI.destroyed) return;
    const schedule = () => { UI.mountedTimer = setTimeout(tick, UI.forecastMode && !UI.refEls.length ? 300 : 850); };
    const m = findMap(), mapChanged = Boolean(m && (!UI.canvas || !UI.toolbar || m.doc !== UI.doc || m.canvas !== UI.canvas || m.overlayHost !== UI.overlayHost));
    const mapLost = Boolean((UI.canvas && !UI.canvas.isConnected) || (UI.overlayHost && !UI.overlayHost.isConnected));
    const tickDigest = JSON.stringify([UI.codexOpen, UI.msgId, UI.codexOpen ? UI.codexDomain : 'closed', UI.snapshot?.awaitingWorldTime, UI.snapshot?.time, UI.snapshot?.ephemeris?.benchmark?.timeText, UI.snapshot?.location, UI.snapshot?.currentRegion?.candidates?.length, UI._tickRevision || 0]);
    if (!mapChanged && !mapLost && tickDigest === UI._lastTickDigest) { if (UI.doc && UI.canvas) syncNow(); schedule(); return; }
    UI._lastTickDigest = tickDigest; hudRegistry.syncHostCodexShortcuts(ctx);
    try {
      if (mapLost) resetMap();
      const cur = findMap();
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
    units: { computePolygonRadarGeometry, renderNDimViewHtml, renderDirectoryTreeHtml, mountOrUpdateDirectoryTree, sortCodexDirectoryEntries, renderSegmentedPolicyHtml, formatCreatureSections, formatLoreSections, formatLoreJournalHtml, SchemaFormUnit, renderSchemaFormHtml, bindSchemaFormEvents }
  };
  globalRoot.AstariaWeather.ui = uiSdk;
  return {
    UI, setActiveTab, start() { if (UI.destroyed) return; loadUiPrefs(host, UI, { parseBracketPair: parseUiBracket, scriptVersion: UI.scriptVersion, compareVersions: (left, right) => opts.api?.cdn?.compareVersions?.(left, right) || 0, clampHudBlock: hudLayout.clampHudBlock, clampWindowScale: hudLayout.clampWindowScale }); syncSharedPrefsFromApi(); refreshSnapshot(); hudRegistry.syncHostCodexShortcuts(ctx); tick(); },
    notifyUpdated() { if (UI.destroyed) return; refreshSnapshot(); if (UI.doc && UI.canvas) renderAll(true); else { hudRegistry.syncHostCodexShortcuts(ctx); if (UI.codexOpen) renderCodexModal(true); } },
    renderAstroBar: veilAndFx.renderAstroBar, renderAll, openCodexForTerm: (termName, domain) => { if (UI.destroyed) return null; return pageRegistry.openCodexForTerm(termName, normalizeTab(domain)); }, closePanelsForMemo() { if (UI.destroyed) return; hudRegistry.closeOtherPanels('memo', ctx); renderAll(); }, getDiagSnapshot: () => ({ mounted: Boolean(UI.doc && UI.canvas && UI.canvas.isConnected), doc: UI.doc || null }),
    destroy() { UI.destroyed = true; UI.codexOpen = false; if (UI._codexPrewarmTimer) clearTimeout(UI._codexPrewarmTimer); awLoreCancelCodexCacheWarm(UI); if (typeof unsubscribeStore === 'function') { try { unsubscribeStore(); } catch (e) { /* ignore */ } unsubscribeStore = null; } ctx.devStudio?.destroy?.(); pageRegistry.runLifecycleHook('clearCreaturePeek'); pageRegistry.runLifecycleHook('revalidateCreatureCodexLightbox', null, true); const oldCodexModal = UI.codexModal; if (oldCodexModal) { destroyWorkbenchShell(oldCodexModal._awShell); disposeCodexModalHost(oldCodexModal); } veilAndFx.stopFxLoop(); if (UI.mountedTimer) clearTimeout(UI.mountedTimer); UI.changelogModal?.remove?.(); UI.changelogModal = null; hudRegistry.destroyShortcuts(ctx); oldCodexModal?.remove?.(); UI.codexModal = null; pageRegistry.destroy(); resetMap(); if (globalRoot.AstariaWeather?.ui === uiSdk) { if (previousUiSdk === undefined) delete globalRoot.AstariaWeather.ui; else globalRoot.AstariaWeather.ui = previousUiSdk; if (!hadAstariaWeather && globalRoot.AstariaWeather && Object.keys(globalRoot.AstariaWeather).length === 0) delete globalRoot.AstariaWeather; } },
    findMap, detectMessageId };
}
module.exports = { createMapUiController, formatCreatureSections };
