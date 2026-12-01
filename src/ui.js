// OpenSeadragon Map Overlay & Native-Theme Weather Forecast UI (Thin Compatibility Facade)
// Delegates rendering, registries, and interactions to modular src/ui/** units.
const { parseBracketPair, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { esc, createInitialUiState, loadUiPrefs, saveUiPrefs } = require('./ui/host/domUtils');
const { findMapInHost, solveOsdLinear, setupMapRefs, collectMapRefs, estimateMapTransform, detectMapMessageId } = require('./ui/host/docBridge');
const { ensureUiStyles } = require('./ui/styles/uiStyles');
const { ensureWorkbenchShell, updateWorkbenchShellHeader, renderStudioSubviewIfActive, renderEditEntryBtnHtml, bindDetailEditEntryAction } = require('./ui/units/splitShellUnit');
const { renderDirectoryTreeHtml, mountOrUpdateDirectoryTree } = require('./ui/units/directoryTreeUnit');
const { computePolygonRadarGeometry, renderNDimViewHtml } = require('./ui/units/ndimViewUnit');
const { renderSegmentedPolicyHtml, bindSegmentedPolicyEvents } = require('./ui/units/filterToolbarUnit');
const { formatCreatureSections, formatLoreSections, formatLoreJournalHtml } = require('./ui/units/loreArticleUnit');
const { createTokenStatsHelper } = require('./ui/units/tokenStatsUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents, SchemaFormUnit } = require('./ui/units/schemaFormUnit');
const { createCodexPageRegistry, registerGlobalCodexPage, unregisterGlobalCodexPage } = require('./ui/registry/codexPageRegistry');
const { createHudAppletRegistry, registerGlobalHudApplet, unregisterGlobalHudApplet, registerGlobalChatPortal, unregisterGlobalChatPortal } = require('./ui/registry/hudAppletRegistry');
const { createDevStudioController } = require('./ui/pages/devStudioSubview');
const { createWeatherCodexPage } = require('./ui/pages/weatherCodexPage');
const { createCreatureCodexPage } = require('./ui/pages/creatureCodexPage');
const { createPhenologyCodexPage } = require('./ui/pages/phenologyCodexPage');
const { VEIL_PALETTE, createMapVeilAndFx } = require('./ui/map/mapVeilAndFx');
const { createMapHudLayoutEditor } = require('./ui/map/mapHudLayoutEditor');
const { createMapHudPanels } = require('./ui/map/mapHudPanels');

const IMG_W = 4864, IMG_H = 2774;

function createMapUiController(host, options) {
  const opts = options || {};
  const UI = createInitialUiState(DEFAULT_WEATHER_BRACKET);
  const savePrefs = () => saveUiPrefs(host, UI);
  const normalizeTab = id => (id === 'phenomena' ? 'phenology' : id);
  const setActiveTab = tabId => { UI.codexDomain = normalizeTab(tabId); pageRegistry.clearSubviews(); if (UI.codexOpen) renderCodexModal(true); return UI.codexDomain; };

  const ctx = {
    UI, host, opts, imgW: IMG_W, imgH: IMG_H, savePrefs, ensureStyles: doc => ensureUiStyles(doc, host),
    toCanvasPx: (nx, ny) => [UI.k * (nx * IMG_W) + UI.ox, UI.k * (ny * IMG_H) + UI.oy],
    renderCodexModal: force => renderCodexModal(force), requestRender: force => renderCodexModal(force), renderAll: force => renderAll(force),
    closeOtherPanels: keep => hudRegistry.closeOtherPanels(keep, ctx), applyCardSizing: () => hudRegistry.applyCardSizing(ctx),
    onDomainSwitch: domain => { UI.codexDomain = normalizeTab(domain); pageRegistry.clearSubviews(); renderCodexModal(true); },
    onSearchInput: val => pageRegistry.handleSearchInput(val)
  };
  const hudRegistry = createHudAppletRegistry(), pageRegistry = createCodexPageRegistry(ctx), autoManifestPages = new Set();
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

  function syncManifestCodexPages() {
    const doms = opts.api?.domains?.list?.() || [];
    const activeIds = new Set(doms.filter(d => d && typeof d.id === 'string' && d.id.startsWith('custom_')).map(d => d.id));
    let changed = false;
    for (const d of doms) {
      if (!activeIds.has(d.id) || pageRegistry.getPage(d.id)) continue;
      let meta = { id: d.id, label: d.label };
      try { meta = Object.assign(meta, opts.api?.authoring?.getDomainMeta?.(d.id) || {}); } catch (e) { /* ignore */ }
      const title = meta.label || d.label || d.id;
      pageRegistry.registerPage({
        id: d.id, label: `${meta.tabIcon || '📘'} ${title}`, title, order: 70, initialState: () => ({ search: '', selectedId: '' }),
        render(_, shell, st, extraOpts) {
          const all = Array.isArray(opts.api?.domains?.getCatalog?.(d.id)?.all) ? opts.api.domains.getCatalog(d.id).all : [];
          const q = String(st?.search || '').trim().toLowerCase();
          const list = q ? all.filter(it => `${it.name || ''} ${Object.values(it.fields || {}).join(' ')}`.toLowerCase().includes(q)) : all;
          const picked = new Set(Array.isArray(opts.api?.domains?.getEvaluatedState?.(d.id)?.pickedIds) ? opts.api.domains.getEvaluatedState(d.id).pickedIds : []);
          const sel = list.find(it => it.id === st.selectedId || it.name === st.selectedId) || list[0] || null;
          if (sel && st) st.selectedId = sel.id;
          updateWorkbenchShellHeader(shell, { ctx, domainId: d.id, force: true, sharedActions: true, titleHtml: `<div class="aw-card-title">${esc(title)} <span class="aw-tag-pill">本轮选中 ${picked.size}</span></div>` });
          if (renderStudioSubviewIfActive(shell, ctx, extraOpts)) return;
          const sInp = shell.searchInp || shell.searchInput;
          if (shell.filtersDiv) { shell.filtersDiv.style.display = 'flex'; if (sInp) { sInp.placeholder = `搜索 ${title}...`; if (sInp.value !== (st?.search || '')) sInp.value = st?.search || ''; } if (shell.filterBtnsSpan) shell.filterBtnsSpan.innerHTML = `<span class="aw-note-muted">${list.length}/${all.length} 条</span>`; }
          const pol = sel && opts.api?.pool?.getItemPolicy ? opts.api.pool.getItemPolicy(d.id, sel.id) : { mode: 'normal', muted: false };
          const fieldsHtml = sel ? Object.entries(sel.fields || {}).map(([k, v]) => `<div class="aw-lore-meta"><div class="aw-lore-lbl">${esc(k)}</div><div>${esc(v || '—')}</div></div>`).join('') : '<div class="aw-note-muted">暂无条目</div>';
          const editBtn = sel ? renderEditEntryBtnHtml(ctx, { domain: d.id, entryId: sel.id || sel.name }) : '';
          const polHtml = sel && opts.api?.pool?.setItemMode ? renderSegmentedPolicyHtml({ mode: pol.mode, muted: pol.muted, modeAttr: 'data-aw-cd-mode', muteAttr: 'data-aw-cd-mute' }) : '';
          shell.bodyDiv.setAttribute('class', 'aw-codex-body');
          shell.bodyDiv.innerHTML = `<div class="aw-codex-list" data-aw-cd-list="1"></div><div class="aw-codex-reader aw-codex-reader--${esc(UI.codexTheme || 'journal')}">${sel ? `<div class="aw-card-head" style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap"><div class="aw-card-title">${esc(sel.name)} <span class="aw-tag-pill">${picked.has(sel.id) ? '本轮已选中' : '待命中'}</span></div><div style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">${editBtn}${polHtml}</div></div>` : ''}${fieldsHtml}</div>`;
          const listEl = shell.bodyDiv.querySelector('[data-aw-cd-list]');
          if (listEl) mountOrUpdateDirectoryTree(listEl, { items: list.map(it => ({ id: it.id, pickAttrName: 'data-aw-cd-pick', pickAttrValue: it.id, active: it === sel, title: it.name, badgeHtml: picked.has(it.id) ? '<span class="aw-tag-pill">已选中</span>' : '' })), pickAttrName: 'data-aw-cd-pick', emptyText: '暂无词条', onSelect: id => { st.selectedId = id; renderCodexModal(true); } });
          if (sel) bindDetailEditEntryAction(shell.bodyDiv, ctx, { domain: d.id, entry: sel, entryId: sel.id || sel.name });
          if (sel && opts.api?.pool?.setItemMode) bindSegmentedPolicyEvents(shell.bodyDiv, { modeAttr: 'data-aw-cd-mode', muteAttr: 'data-aw-cd-mute', onModeChange: m => Promise.resolve(opts.api.pool.setItemMode(d.id, sel.id, m)).then(() => renderCodexModal(true)), onMuteToggle: () => Promise.resolve(opts.api.pool.toggleItemMuted(d.id, sel.id)).then(() => renderCodexModal(true)) });
        }
      });
      autoManifestPages.add(d.id);
      changed = true;
    }
    for (const oldId of Array.from(autoManifestPages)) {
      if (!activeIds.has(oldId)) {
        pageRegistry.unregisterPage(oldId);
        autoManifestPages.delete(oldId);
        if (UI.codexDomain === oldId) UI.codexDomain = 'weather';
        changed = true;
      }
    }
    if (changed && UI.codexModal?._awShell?.syncTabs) UI.codexModal._awShell.syncTabs(ctx);
  }

  function renderCodexModal(forceRebuild) {
    syncManifestCodexPages();
    const cm = UI.codexModal, api = opts.api;
    const creatureState = api?.domains?.getEvaluatedState ? Object.assign({}, api.domains.getEvaluatedState('creature') || {}, api.codex?.getDomainCodex?.('creature') || {}) : opts.getCreatureState?.();
    creaturePage.revalidateCreatureCodexLightbox(creatureState);
    if (!cm) return;
    if (!UI.codexOpen || UI.codexDomain !== 'creature') { creaturePage.clearCreaturePeek(); creaturePage.dismissCreatureFragmentConfirm(); }
    if (!UI.codexOpen) { if (cm._awShell?.domain === 'creature') { cm._awShell.bodyDiv.innerHTML = ''; cm._awShell.creatureBodyHtml = null; } cm.style.display = 'none'; return; }
    cm.style.display = 'flex';
    const shell = ensureWorkbenchShell(cm, ctx);
    if (shell.tokenBarDiv) {
      const ti = tokenHelper.computeCurrentTokenStats();
      const sig = JSON.stringify([ti.tStats, ti.rMode, ti.pureChassis, ti.cBrief, ti.srBrief, ti.hasCreature, ti.creatureEnabled, ti.memoShareChars, ti.customDomainsChars, ti.extraItems]);
      if (shell.tokenBarDiv._awTokenSig !== sig) {
        shell.tokenBarDiv._awTokenSig = sig;
        const cur = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
        UI.codexTokenDetailsOpen = cur ? Boolean(cur.open) : Boolean(UI.codexTokenDetailsOpen);
        shell.tokenBarDiv.innerHTML = tokenHelper.buildCollapsibleTokenStatsHtml(ti, UI.codexTokenDetailsOpen, 'data-aw-codex-token-stats="1"');
        const nxt = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
        if (nxt) nxt.ontoggle = () => { UI.codexTokenDetailsOpen = Boolean(nxt.open); };
      }
    }
    const domainChanged = shell.domain !== UI.codexDomain;
    if (domainChanged) {
      if (shell.domain === 'creature') { shell.bodyDiv.innerHTML = ''; shell.creatureBodyHtml = null; }
      shell.domain = UI.codexDomain; cm._awKey = null; shell.headDiv._awKey = null; shell.filterBtnsSpan._awKey = null; UI._lastCxFilterSig = null; shell.syncTabs(ctx);
    }
    const phenologyState = api?.domains?.getEvaluatedState ? api.domains.getEvaluatedState('phenology') : (typeof opts.getPhenology === 'function' ? opts.getPhenology() : null);
    pageRegistry.renderActivePage(shell, { forceRebuild: Boolean(forceRebuild), domainChanged, creatureState: creatureState || {}, phenologyState });
  }
  function renderAll(forceRebuild) {
    const f = Boolean(forceRebuild);
    veilAndFx.applyForecastMarkerFade(); hudPanels.renderToolbar(); hudPanels.renderModulesPop(f); hudPanels.renderSettingsPop(f); hudPanels.renderSubRegionPop(f);
    veilAndFx.renderVeilAndBadges(); veilAndFx.renderAstroBar(); hudPanels.renderDetailCard(f); renderCodexModal(f);
    hudRegistry.renderCustomApplets(ctx, f); hudRegistry.applyCardSizing(ctx); hudLayout.applyHudLayout(); hudLayout.renderHudEditor();
  }
  function solveTransform(refs) { const res = solveOsdLinear(refs, { imgW: IMG_W, imgH: IMG_H }); if (!res) return false; UI.k = res.k; UI.ox = res.ox; UI.oy = res.oy; return true; }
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
    veilAndFx.stopFxLoop(); if (UI.observer) { try { UI.observer.disconnect(); } catch (e) { /* ignore */ } UI.observer = null; }
    veilAndFx.unmountFrom(UI.canvas);
    Object.assign(UI, { doc: null, canvas: null, overlayHost: null, svg: null, eternalVeil: null, fxCanvas: null, badgesHost: null, toolbar: null, settingsPop: null, modulesPop: null, astroBar: null, detailCard: null, codexModal: null, subRegPop: null, refEls: [], badgeMap: {}, veilMap: {}, ringMap: {}, gradMap: {} });
  }
  const findMap = () => findMapInHost(host, UI.canvas), detectMessageId = doc => detectMapMessageId(host, doc);
  const refreshSnapshot = () => {
    syncManifestCodexPages(); UI.msgId = detectMessageId(UI.doc); const api = opts.api;
    if (UI.msgId != null && api?.store?.getFloorSnapshot) { UI.snapshot = api.store.getFloorSnapshot(UI.msgId, { computeFallback: true }) || api.store.getSnapshot?.() || null; return; }
    if (api?.store?.getSnapshot) { UI.snapshot = api.store.getSnapshot(); return; }
    UI.snapshot = (UI.msgId != null && typeof opts.computeFallback === 'function' ? opts.computeFallback(UI.msgId) : null) || (typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null) || (typeof opts.computeFallback === 'function' ? opts.computeFallback(UI.msgId) : null);
  };
  function syncSharedPrefsFromApi() {
    const prefs = opts.api?.store?.getPrefs?.(); if (!prefs || typeof prefs !== 'object') return;
    for (const k of ['modMapView', 'modTextFloat', 'modMemoBook', 'modMemoAutoCollect', 'textFloatFontSize', 'iconMode', 'codexTheme', 'memoWidthPct', 'memoHeightPct', 'realismMode', 'weatherBracket']) if (prefs[k] !== undefined) UI[k] = prefs[k];
  }
  let unsubscribeStore = opts.api?.store?.subscribe ? opts.api.store.subscribe(['prefs', 'snapshot', 'catalog', 'pool', 'codex', 'version'], changed => {
    if (UI.destroyed) return; const list = Array.isArray(changed) ? changed : [];
    if (list.includes('prefs')) syncSharedPrefsFromApi();
    if (list.includes('catalog')) syncManifestCodexPages();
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
    unregisterHudApplet: id => { unregisterGlobalHudApplet(id); const ok = hudRegistry.unregisterApplet(id, UI.doc); if (UI.doc) hudPanels.renderToolbar(true); return ok; },
    registerChatPortal: def => { registerGlobalChatPortal(def); hudRegistry.registerChatPortal(def); },
    unregisterChatPortal: id => { unregisterGlobalChatPortal(id); return hudRegistry.unregisterChatPortal(id, UI.doc); },
    units: { computePolygonRadarGeometry, renderNDimViewHtml, renderDirectoryTreeHtml, mountOrUpdateDirectoryTree, renderSegmentedPolicyHtml, formatCreatureSections, formatLoreSections, formatLoreJournalHtml, SchemaFormUnit, renderSchemaFormHtml, bindSchemaFormEvents }
  };

  return {
    UI, setActiveTab, start() { loadUiPrefs(host, UI, { parseBracketPair, clampHudBlock: hudLayout.clampHudBlock, clampWindowScale: hudLayout.clampWindowScale }); syncSharedPrefsFromApi(); syncManifestCodexPages(); tick(); },
    notifyUpdated() { if (UI.doc && UI.canvas) { refreshSnapshot(); renderAll(true); } },
    renderModulesPop: hudPanels.renderModulesPop, renderAstroBar: veilAndFx.renderAstroBar, renderAll,
    openCodexForTerm: (termName, domain) => pageRegistry.openCodexForTerm(termName, normalizeTab(domain)),
    closePanelsForMemo() { hudRegistry.closeOtherPanels('memo', ctx); renderAll(); },
    getDiagSnapshot: () => ({ mounted: Boolean(UI.doc && UI.canvas && UI.canvas.isConnected), doc: UI.doc || null }),
    destroy() { UI.destroyed = true; if (typeof unsubscribeStore === 'function') { try { unsubscribeStore(); } catch (e) { /* ignore */ } unsubscribeStore = null; } creaturePage.clearCreaturePeek(); creaturePage.dismissCreatureFragmentConfirm(); creaturePage.revalidateCreatureCodexLightbox(null, true); veilAndFx.stopFxLoop(); if (UI.mountedTimer) clearTimeout(UI.mountedTimer); UI.changelogModal?.remove?.(); UI.changelogModal = null; pageRegistry.destroy(); resetMap(); },
    findMap, detectMessageId
  };
}

module.exports = { createMapUiController, formatCreatureSections, VEIL_PALETTE };
