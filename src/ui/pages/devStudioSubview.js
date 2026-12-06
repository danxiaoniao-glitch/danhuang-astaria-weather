const { esc, isCovenantSignedForCurrentVersion } = require('../host/domUtils');
const { openAwImageLightbox } = require('../host/overlayManager');
const { triggerStudioJsonDownload, resolveStudioGeoRevision, studioInspectEntry, studioWarmupAuthorSources, studioResolveRawAuthorEntry } = require('../studio/studioShared');
const { createStudioCovenantHelper } = require('../studio/covenantSubview');
const { createWeatherStudioPlugin } = require('../studio/weatherStudioPlugin');
const { createCreatureStudioPlugin } = require('../studio/creatureStudioPlugin');
const { createPhenologyStudioPlugin, createW3ResourceStudioPlugin } = require('../studio/phenologyStudioPlugin');
const { createManifestAndCustomPlugin } = require('../studio/manifestAndCustomPlugin');
const { REGIONS } = require('../../regions');
const {
  DEV_TIER_META,
  COVENANT_CLAUSES,
  createDefaultDevForm,
  buildTavernWorldbookEntry,
  listAvailableWorldbooks,
  buildAuthoringGuideText
} = require('../../devEditor');

const STUDIO_WEATHER_TIER_TEXT = {
  region: '大区 自然 奇观 地域',
  celestial: '星穹 星象',
  micro: '微观 奇幻 瞬间',
  mana: '魔力 元素',
  grace: '神恩 恩典',
  sovereign: '尊位 主权 余波',
  disaster: '灾厄'
};

function ensureStudioLoadSearchMap(UI) {
  if (!UI.devLoadSearchByDomain || typeof UI.devLoadSearchByDomain !== 'object') {
    UI.devLoadSearchByDomain = {};
  }
  return UI.devLoadSearchByDomain;
}

function buildStudioLoadHaystack(domainId, entry, origIdx) {
  if (!entry || typeof entry !== 'object') return '';
  const parts = [
    entry.name,
    entry.id,
    entry.codexId,
    `#${origIdx}`,
    entry.category,
    entry.categoryLabel,
    entry.summary
  ];
  if (domainId === 'weather') {
    parts.push(entry.tier, STUDIO_WEATHER_TIER_TEXT[entry.tier] || '', entry.weatherCondition);
    if (Array.isArray(entry.regionIds)) {
      entry.regionIds.forEach(rid => {
        parts.push(rid);
        const r = REGIONS.find(x => x.id === rid);
        if (r) parts.push(r.name, r.shortName);
      });
    }
    if (Array.isArray(entry.subRegionIds)) parts.push(entry.subRegionIds.join(' '));
  } else if (domainId === 'creature') {
    parts.push(entry.classification, entry.lineage, entry.levelLabel, entry.tier, entry.rarityLabel, entry.habitat);
    const cRegs = (entry.geography && entry.geography.regionIds) || entry.regionIds;
    if (Array.isArray(cRegs)) {
      cRegs.forEach(rid => {
        parts.push(rid);
        const r = REGIONS.find(x => x.id === rid);
        if (r) parts.push(r.name, r.shortName);
      });
    }
    const rawC = String(entry.body || entry.content || '');
    const cMeta = rawC.match(/^\s*(?:生物分类|生命层级|生态频度|罕见度|稀有度|栖息地)\s*[:：]\s*(.+)$/gm);
    if (cMeta) parts.push(cMeta.join(' '));
  } else if (domainId === 'phenology') {
    parts.push(entry.severityLabel, entry.categoryLabel);
    const rawP = String(entry.body || entry.content || '');
    const pMeta = rawP.match(/^\s*(?:现象分类|现象性质|显现时机|现象烈度|关联趋势|适用大区|适用子区|常见地带|显现地带|时令倾向|时令)\s*[:：]\s*(.+)$/gm);
    if (pMeta) parts.push(pMeta.join(' '));
  } else {
    parts.push(entry.category, entry.classification, entry.grade);
    if (entry._manifest) parts.push(entry._manifest.id, entry._manifest.label);
    if (Array.isArray(entry.tags)) parts.push(entry.tags.join(' '));
    if (entry.fields && typeof entry.fields === 'object') parts.push(Object.values(entry.fields).join(' '));
  }
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function matchesStudioLoadQuery(haystack, query) {
  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  return tokens.every(tk => haystack.includes(tk));
}

function createDevStudioController(ctx) {
  const c = ctx || {};
  const getUI = () => c.UI || {};
  const getHost = () => c.host;
  const getOpts = () => c.opts || {};
  const getCtx = () => c;

  function triggerRender(force = true) {
    if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
    else if (typeof c.requestRender === 'function') c.requestRender(force);
  }

  function getAuthoringMeta() {
    const apiMeta = getOpts().api?.authoring?.getDomainMeta?.('weather');
    return {
      DEV_TIER_META: (apiMeta && apiMeta.DEV_TIER_META) || DEV_TIER_META,
      COVENANT_CLAUSES: (apiMeta && apiMeta.COVENANT_CLAUSES) || COVENANT_CLAUSES,
      createDefaultDevForm: (apiMeta && apiMeta.createDefaultDevForm) || createDefaultDevForm,
      buildAuthoringGuideText: (apiMeta && apiMeta.buildAuthoringGuideText) || buildAuthoringGuideText
    };
  }

  function isDevEditionAvailable() {
    return Boolean(getOpts().api?.authoring?.previewEntry) || typeof buildTavernWorldbookEntry === 'function';
  }

  function isPlayerEdition() {
    return typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player';
  }

  function getActiveDomain() {
    const UI = getUI();
    if (!UI.devActiveDomain) UI.devActiveDomain = 'weather';
    return UI.devActiveDomain;
  }

  function syncSavedEntryToCodex(domainId, entryName) {
    const UI = getUI();
    const clean = String(entryName || '').trim();
    if (!clean) return;
    if (domainId === 'weather') UI.codexSelectedName = clean;
    else if (domainId === 'creature' && UI.creatureCodex) UI.creatureCodex.selected = clean;
    else if (domainId === 'plant' && UI.creatureCodex) {
      UI.creatureCodex.subkind = 'plant';
      UI.creatureCodex.selected = clean;
    } else if (domainId === 'material' && UI.materialCodex) {
      UI.materialCodex.selected = clean;
    } else if (domainId === 'phenology') UI.phenologySelectedId = clean;
    if (c.pageRegistry && typeof c.pageRegistry.getPageState === 'function') {
      const st = c.pageRegistry.getPageState(domainId);
      if (st) st.selectedId = clean;
    }
    if (UI.codexModal) {
      UI.codexModal._awKey = null;
      if (UI.codexModal._awShell) {
        UI.codexModal._awShell._awCodexSelectionCache = null;
        UI.codexModal._awShell._awCreatureSelectionCache = null;
      }
    }
  }

  let weatherPlugin;
  let creaturePlugin;
  let phenologyPlugin;
  let plantPlugin;
  let materialPlugin;
  let customPlugin;

  function setActiveStatus(formDiv, domainId, msg) {
    const opts = getOpts();
    if (domainId === 'weather') weatherPlugin.ensureDraft().statusMsg = msg;
    else if (domainId === 'creature') creaturePlugin.ensureDraft().statusMsg = msg;
    else if (domainId === 'phenology') phenologyPlugin.ensureDraft().statusMsg = msg;
    else if (domainId === 'plant') plantPlugin.ensureDraft().statusMsg = msg;
    else if (domainId === 'material') materialPlugin.ensureDraft().statusMsg = msg;
    else if (domainId === '__manifest__') customPlugin.ensureManifestDraft().statusMsg = msg;
    else if (String(domainId).startsWith('custom_')) {
      let m = {};
      try { m = opts.api?.authoring?.getDomainMeta?.(domainId) || {}; } catch (e) { m = {}; }
      customPlugin.ensureCustomDomainDraft(domainId, m).statusMsg = msg;
    }
    const stEl = formDiv && formDiv.querySelector ? formDiv.querySelector('[data-aw-dev-status]') : null;
    if (stEl) stEl.textContent = msg;
  }

  const sharedDeps = {
    getUI,
    getHost,
    getOpts,
    getCtx,
    getAuthoringMeta,
    isDevEditionAvailable,
    syncSavedEntryToCodex,
    setActiveStatus,
    triggerRender
  };

  const covenantHelper = createStudioCovenantHelper(sharedDeps);
  weatherPlugin = createWeatherStudioPlugin(sharedDeps);
  creaturePlugin = createCreatureStudioPlugin(sharedDeps);
  phenologyPlugin = createPhenologyStudioPlugin(sharedDeps);
  plantPlugin = createW3ResourceStudioPlugin('plant', sharedDeps);
  materialPlugin = createW3ResourceStudioPlugin('material', sharedDeps);
  customPlugin = createManifestAndCustomPlugin(sharedDeps);

  const builtinPlugins = {
    weather: weatherPlugin,
    creature: creaturePlugin,
    phenology: phenologyPlugin,
    plant: plantPlugin,
    material: materialPlugin
  };

  studioWarmupAuthorSources(getHost(), getOpts());
  if (ctx.opts && ctx.opts.api && ctx.opts.api.store && typeof ctx.opts.api.store.subscribe === 'function') {
    try {
      ctx.opts.api.store.subscribe(['catalog', 'snapshot'], () => {
        studioWarmupAuthorSources(getHost(), getOpts());
      });
    } catch (e) { /* ignore */ }
  }

  function listCatalogEntriesForDomain(domainId) {
    const opts = getOpts();
    const domains = opts.api && opts.api.domains;
    if (domainId === 'weather') {
      const cat = (domains && domains.getCatalog && domains.getCatalog('weather'))
        || (typeof opts.getCatalog === 'function' ? opts.getCatalog() : null);
      return (cat && (cat.enabled || cat.all)) || [];
    }
    if (domainId === 'creature') {
      const ev = domains && domains.getEvaluatedState && domains.getEvaluatedState('creature');
      if (ev && Array.isArray(ev.entries) && ev.entries.length) return ev.entries;
      const cat = domains && domains.getCatalog && domains.getCatalog('creature');
      if (cat && (cat.entries || cat.all)) return cat.entries || cat.all;
      const st = typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null;
      return (st && st.entries) || [];
    }
    if (domainId === 'phenology') {
      const ev = (domains && domains.getEvaluatedState && domains.getEvaluatedState('phenology'))
        || (typeof opts.getPhenology === 'function' ? opts.getPhenology() : null);
      if (ev && Array.isArray(ev.entries) && ev.entries.length) return ev.entries;
      const cat = domains && domains.getCatalog && domains.getCatalog('phenology');
      return (cat && cat.all) || [];
    }
    if (domainId === 'plant' || domainId === 'material') {
      const cat = domains && domains.getCatalog && domains.getCatalog('material');
      const rows = (cat && (cat.all || cat.entries)) || [];
      return rows.filter(entry => domainId === 'plant' ? entry.subkind === 'plant' : entry.subkind !== 'plant');
    }
    if (domainId === '__manifest__') {
      const list = (domains && domains.list && domains.list()) || [];
      return list.filter(d => d && typeof d.id === 'string' && d.id.startsWith('custom_')).map(d => {
        const m = opts.api?.authoring?.getDomainMeta?.(d.id) || {};
        return { name: `${m.label || d.label || d.id} (${d.id})`, _manifest: m };
      });
    }
    if (typeof domainId === 'string' && domainId.startsWith('custom_')) {
      const cat = domains && domains.getCatalog && domains.getCatalog(domainId);
      return (cat && cat.all) || [];
    }
    return [];
  }

  function hydrateEntryIntoDomain(domainId, entry) {
    const opts = getOpts();
    const UI = getUI();
    UI.devLastExportedJson = '';
    if (builtinPlugins[domainId]) {
      const labels = { weather: '天象', creature: '魔物', phenology: '现象', plant: '植物', material: '材料' };
      const rawAuthor = studioResolveRawAuthorEntry(domainId, entry, opts);
      builtinPlugins[domainId].applyEntryToDraft(entry);
      const draft = builtinPlugins[domainId].ensureDraft();
      draft.statusMsg = `✓ 已载入${labels[domainId]}「${draft.name || entry.name || ''}」`;
      if (!rawAuthor && entry && typeof entry === 'object' && (entry.rule || entry.ecologicalProfile || entry.fragments)) {
        studioWarmupAuthorSources(getHost(), opts, () => {
          const recovered = studioResolveRawAuthorEntry(domainId, entry, opts);
          if (recovered) {
            builtinPlugins[domainId].applyEntryToDraft(entry);
            builtinPlugins[domainId].ensureDraft().statusMsg = `✓ 已载入${labels[domainId]}「${entry.name || ''}」`;
            triggerRender(true);
          }
        });
      }
    } else if (domainId === '__manifest__' && entry._manifest) {
      const mf = customPlugin.ensureManifestDraft();
      Object.assign(mf, entry._manifest, { statusMsg: `✓ 已载入域定义「${entry._manifest.label || entry._manifest.id}」` });
    } else if (String(domainId).startsWith('custom_')) {
      let meta = {};
      try { meta = opts.api?.authoring?.getDomainMeta?.(domainId) || {}; } catch (e) { meta = {}; }
      customPlugin.applyEntryToCustomDraft(domainId, entry, meta);
      customPlugin.ensureCustomDomainDraft(domainId, meta).statusMsg = `✓ 已载入词条「${entry.name}」`;
    }
  }

  function openAndLoadEntry(domainId, entryOrId) {
    if (!isDevEditionAvailable()) return false;
    const UI = getUI();
    const targetDomain = domainId === 'phenomena' ? 'phenology' : String(domainId || UI.codexDomain || 'weather');
    UI.devActiveDomain = targetDomain;
    UI.codexStyleMenuOpen = false;

    const list = listCatalogEntriesForDomain(targetDomain);
    let targetEntry = null;
    if (entryOrId && typeof entryOrId === 'object') {
      const key = String(entryOrId.id || entryOrId.codexId || entryOrId.name || '');
      const matched = list.find(en =>
        en && (en === entryOrId || en.id === key || en.codexId === key || en.name === entryOrId.name)
      );
      targetEntry = matched || entryOrId;
    } else if (entryOrId != null && String(entryOrId)) {
      const key = String(entryOrId);
      targetEntry = list.find(en =>
        en && (en.id === key || en.codexId === key || en.name === key || `phenology:${en.name}` === key)
      ) || null;
    }

    if (targetEntry) {
      const searchMap = ensureStudioLoadSearchMap(UI);
      const curQ = String(searchMap[targetDomain] || '').trim();
      if (curQ && !matchesStudioLoadQuery(buildStudioLoadHaystack(targetDomain, targetEntry, 0), curQ)) {
        searchMap[targetDomain] = '';
      }
      UI._devLoadedEntryKey = String(targetEntry.id || targetEntry.codexId || targetEntry.name || '');
      hydrateEntryIntoDomain(targetDomain, targetEntry);
    }

    UI._devForceRebuildNext = true;
    const { COVENANT_CLAUSES: covClauses } = getAuthoringMeta();
    const signedForVer = typeof isCovenantSignedForCurrentVersion === 'function'
      ? isCovenantSignedForCurrentVersion(UI)
      : Boolean(UI.covenantSigned);
    if (isPlayerEdition() && !signedForVer) {
      UI.covenantSigned = false;
      UI._covChecks = (covClauses || []).map(() => false);
      if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') c.pageRegistry.pushSubview('covenant');
      else UI.codexCovenantOpen = true;
    } else if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
      c.pageRegistry.pushSubview('devStudio');
    } else {
      UI.codexDevOpen = true;
    }
    triggerRender(true);
    return true;
  }

  function renderDevStudioPane(modalOrShell, maybeShell, renderOpts) {
    const shell = maybeShell || modalOrShell;
    if (!shell || !isDevEditionAvailable()) return;
    const UI = getUI();
    const host = getHost();
    const opts = getOpts();

    const rawBooks = Array.isArray(UI._devBooksCache) && UI._devBooksCache.length
      ? UI._devBooksCache
      : listAvailableWorldbooks(host);
    const books = (Array.isArray(rawBooks) ? rawBooks : []).filter(b => typeof b === 'string' && b && !b.includes('[object Promise]'));

    const customDomains = ((opts.api && opts.api.domains && opts.api.domains.list && opts.api.domains.list()) || [])
      .filter(d => d && typeof d.id === 'string' && d.id.startsWith('custom_'));

    const builtinDomains = new Set(['weather', 'creature', 'phenology', 'plant', 'material', '__manifest__']);
    let activeDomain = getActiveDomain();
    if (!builtinDomains.has(activeDomain) && !customDomains.some(d => d.id === activeDomain)) {
      activeDomain = 'weather';
      UI.devActiveDomain = 'weather';
    }

    const geoRev = resolveStudioGeoRevision(opts);
    if (!UI._devGeoSubHooked && opts.api && opts.api.store && typeof opts.api.store.subscribe === 'function') {
      UI._devGeoSubHooked = true;
      try {
        UI._devGeoUnsub = opts.api.store.subscribe(['geo', 'catalog'], topics => {
          if (Array.isArray(topics) && topics.includes('geo')) {
            UI._devForceRebuildNext = true;
            if (UI.codexOpen && (UI.codexDevOpen || (c.pageRegistry && typeof c.pageRegistry.getTopSubview === 'function' && c.pageRegistry.getTopSubview() === 'devStudio'))) {
              triggerRender(true);
            }
          }
        });
      } catch (e) { /* ignore */ }
    }

    const studioShellSig = `${activeDomain}|${Boolean(UI.devImportOpen)}|${customDomains.map(d => `${d.id}:${d.label || ''}`).join(',')}|${UI.codexTheme || 'journal'}|geo:${geoRev}`;
    const existingFormEl = shell.bodyDiv && shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-dev-form') : null;
    const existingPreviewEl = shell.bodyDiv && shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-dev-preview') : null;
    const forceStudioRebuild = Boolean(UI._devForceRebuildNext);
    if (forceStudioRebuild) UI._devForceRebuildNext = false;
    if (!forceStudioRebuild && renderOpts && renderOpts.fromPageRender && existingFormEl && existingPreviewEl && shell.bodyDiv._awStudioShellSig === studioShellSig) {
      const envSig = `${UI.snapshot?.seed || ''}|${UI.snapshot?.location?.raw || ''}|${UI.snapshot?.time?.totalSlots || ''}|geo:${geoRev}`;
      if (shell.bodyDiv._awStudioEnvSig !== envSig) {
        shell.bodyDiv._awStudioEnvSig = envSig;
        if (builtinPlugins[activeDomain]) builtinPlugins[activeDomain].renderPreview(existingPreviewEl);
      }
      return;
    }

    const savedFormScroll = existingFormEl ? (Number(existingFormEl.scrollTop) || 0) : (Number(UI._devFormScrollTop) || 0);
    const savedPreviewScroll = existingPreviewEl ? (Number(existingPreviewEl.scrollTop) || 0) : (Number(UI._devPreviewScrollTop) || 0);
    const savedBodyScroll = shell.bodyDiv ? (Number(shell.bodyDiv.scrollTop) || 0) : 0;

    // Preserve active input focus and grouped subregion search filter query across geoRevision / domain rebuilds
    const doc = (shell.bodyDiv && shell.bodyDiv.ownerDocument) || UI.doc;
    const savedSfSearchByKey = {};
    if (existingFormEl && typeof existingFormEl.querySelectorAll === 'function') {
      existingFormEl.querySelectorAll('[data-aw-sf-search-inp]').forEach(inp => {
        const k = inp.getAttribute('data-aw-sf-search-inp');
        if (k && inp.value) savedSfSearchByKey[k] = String(inp.value);
      });
    }
    let savedFocusSelector = '';
    const prevActiveEl = doc && doc.activeElement;
    if (prevActiveEl && shell.bodyDiv && typeof shell.bodyDiv.contains === 'function' && shell.bodyDiv.contains(prevActiveEl) && typeof prevActiveEl.getAttribute === 'function') {
      const focusAttrs = ['data-aw-dev-load-search', 'data-aw-sf-search-inp', 'data-aw-sf-field', 'data-aw-dev-inp', 'data-aw-dev-c-inp', 'data-aw-dev-p-inp', 'data-aw-dev-x-inp'];
      for (const attr of focusAttrs) {
        const v = prevActiveEl.getAttribute(attr);
        if (v) {
          savedFocusSelector = `[${attr}="${v}"]`;
          break;
        }
      }
    }

    shell.bodyDiv._awStudioShellSig = studioShellSig;
    shell.bodyDiv._awStudioEnvSig = `${UI.snapshot?.seed || ''}|${UI.snapshot?.location?.raw || ''}|${UI.snapshot?.time?.totalSlots || ''}|geo:${geoRev}`;
    shell.bodyDiv.setAttribute('class', 'aw-dev-shell');
    shell.bodyDiv.setAttribute('data-aw-codex-body', '1');
    shell.bodyDiv.innerHTML = '';
    const topbarDiv = doc.createElement('div');
    topbarDiv.setAttribute('class', 'aw-dev-topbar');

    const loadEntries = listCatalogEntriesForDomain(activeDomain);
    const loadHaystacks = loadEntries.map((en, idx) => buildStudioLoadHaystack(activeDomain, en, idx));
    const searchMap = ensureStudioLoadSearchMap(UI);
    const curSearch = String(searchMap[activeDomain] || '');
    const searchPlaceholder = activeDomain === 'weather'
      ? '筛天象/大区/层级…'
      : (activeDomain === 'creature'
        ? '筛魔物/分类/栖息地…'
        : (activeDomain === 'phenology'
          ? '筛现象/趋势/地域…'
          : (activeDomain === 'plant'
            ? '筛植物/分类/地貌…'
            : (activeDomain === 'material' ? '筛材料/分类/品质…' : '筛词条/关键词…'))));

    const buildLoadEntryOptionsHtml = queryStr => {
      const cleanQ = String(queryStr || '').trim();
      const activeDraftName = builtinPlugins[activeDomain]
        ? (builtinPlugins[activeDomain].ensureDraft().name || '')
        : (UI.devCustomForms && UI.devCustomForms[activeDomain] && UI.devCustomForms[activeDomain].name) || '';
      const matched = [];
      loadEntries.forEach((en, origIdx) => {
        if (!cleanQ || matchesStudioLoadQuery(loadHaystacks[origIdx], cleanQ)) {
          matched.push({ en, origIdx });
        }
      });
      const total = loadEntries.length;
      if (cleanQ && matched.length === 0) {
        return `<option value="" disabled selected>无匹配词条（0 / ${total}，点左侧 × 清空）</option>`;
      }
      const headText = cleanQ
        ? `匹配 ${matched.length} / ${total} 条 · 点此选择回填 ▾`
        : `载入已有词条（共 ${total} 条）▾`;
      const optsList = matched.map(({ en, origIdx }) => {
        const isSel = Boolean(
          (activeDraftName && en.name === activeDraftName) ||
          (UI._devLoadedEntryKey && (en.id === UI._devLoadedEntryKey || en.codexId === UI._devLoadedEntryKey || en.name === UI._devLoadedEntryKey))
        );
        return `<option value="${origIdx}"${isSel ? ' selected' : ''}>${esc(en.name || en.id || `#${origIdx}`)}</option>`;
      });
      return `<option value="">${esc(headText)}</option>${optsList.join('')}`;
    };

    const loadOptsHtml = buildLoadEntryOptionsHtml(curSearch);

    const customTabsHtml = customDomains.map(d => {
      let meta = {};
      try { meta = opts.api?.authoring?.getDomainMeta?.(d.id) || {}; } catch (e) { meta = {}; }
      const cleanIcon = String(meta.tabIcon || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{FE0F}]/gu, '').trim();
      const iconPrefix = cleanIcon ? `${esc(cleanIcon)} ` : '';
      return `<button type="button" class="aw-chip ${activeDomain === d.id ? 'aw-chip--on' : ''}" data-aw-dev-domain="${esc(d.id)}">${iconPrefix}${esc(meta.label || d.label || d.id)}二创</button>`;
    }).join('');

    topbarDiv.innerHTML = `
      <div class="aw-dev-domain-tabs">
        <button type="button" class="aw-chip ${activeDomain === 'weather' ? 'aw-chip--on' : ''}" data-aw-dev-domain="weather">天象二创</button>
        <button type="button" class="aw-chip ${activeDomain === 'creature' ? 'aw-chip--on' : ''}" data-aw-dev-domain="creature">魔物二创</button>
        <button type="button" class="aw-chip ${activeDomain === 'phenology' ? 'aw-chip--on' : ''}" data-aw-dev-domain="phenology">现象二创</button>
        <button type="button" class="aw-chip ${activeDomain === 'plant' ? 'aw-chip--on' : ''}" data-aw-dev-domain="plant">植物二创</button>
        <button type="button" class="aw-chip ${activeDomain === 'material' ? 'aw-chip--on' : ''}" data-aw-dev-domain="material">材料二创</button>
        ${customTabsHtml}
        <button type="button" class="aw-chip ${activeDomain === '__manifest__' ? 'aw-chip--on' : ''}" data-aw-dev-domain="__manifest__">＋ 新建/管理图鉴域</button>
      </div>
      <div class="aw-dev-json-bar">
        <div class="aw-dev-load-group" data-aw-dev-load-group="1">
          <div class="aw-dev-load-search-wrap">
            <input
              type="text"
              class="aw-codex-search aw-dev-load-search"
              data-aw-dev-load-search="1"
              value="${esc(curSearch)}"
              placeholder="${esc(searchPlaceholder)}"
              aria-label="筛选当前域可载入词条"
              autocomplete="off"
            >
            <button
              type="button"
              class="aw-dev-load-clear"
              data-aw-dev-load-clear="1"
              title="清空筛选"
              aria-label="清空词条筛选"
              style="${curSearch ? '' : 'display:none'}"
            >×</button>
          </div>
          <select class="aw-dev-sel aw-dev-load-sel" data-aw-dev-load-entry="1">${loadOptsHtml}</select>
        </div>
        <div class="aw-dev-json-actions">
          <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-review-covenant="1" data-aw-dev-act="review-covenant" title="重温《阿斯塔利亚 · 世界共创公约》条款并可再次拉动舞台帷幕">✦ 重温公约帷幕</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-export-json="1">一键导出标准世界书 .json</button>
          <button type="button" class="aw-btn aw-btn--mini ${UI.devImportOpen ? 'aw-btn--active' : ''}" data-aw-dev-import-toggle="1">导入世界书 JSON 回填</button>
        </div>
      </div>
      ${UI.devImportOpen ? `<div class="aw-dev-import-panel">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <input type="file" accept=".json" data-aw-dev-import-file="1" style="font-size:10.5px">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-import-apply="1">解析并回填表单</button>
        </div>
        <textarea class="aw-dev-ta" data-aw-dev-import-text="1" placeholder="粘贴标准 SillyTavern 世界书 JSON 或单条内容...">${esc(UI.devImportText || '')}</textarea>
      </div>` : ''}
    `;

    const wrapDiv = doc.createElement('div');
    wrapDiv.setAttribute('class', 'aw-dev-wrap');
    const formDiv = doc.createElement('div');
    formDiv.setAttribute('class', 'aw-dev-form');
    const previewDiv = doc.createElement('div');
    previewDiv.setAttribute('class', 'aw-dev-preview');

    wrapDiv.appendChild(formDiv);
    wrapDiv.appendChild(previewDiv);
    shell.bodyDiv.appendChild(topbarDiv);
    shell.bodyDiv.appendChild(wrapDiv);

    const restoreStudioScroll = () => {
      if (savedFormScroll > 0) formDiv.scrollTop = savedFormScroll;
      if (savedPreviewScroll > 0) previewDiv.scrollTop = savedPreviewScroll;
      if (savedBodyScroll > 0) shell.bodyDiv.scrollTop = savedBodyScroll;
    };
    formDiv.addEventListener('scroll', () => { UI._devFormScrollTop = formDiv.scrollTop; }, { passive: true });
    previewDiv.addEventListener('scroll', () => { UI._devPreviewScrollTop = previewDiv.scrollTop; }, { passive: true });
    if (typeof previewDiv.addEventListener === 'function') {
      previewDiv.addEventListener('click', ev => {
        const tgt = ev && ev.target;
        const wrap = tgt && typeof tgt.closest === 'function' ? tgt.closest('.aw-codex-img-wrap:not(.aw-codex-img-wrap--silhouette)') : null;
        if (!wrap || !doc) return;
        const imgEl = wrap.querySelector ? wrap.querySelector('.aw-codex-img') : null;
        const src = imgEl && imgEl.getAttribute ? imgEl.getAttribute('src') : '';
        if (!src) return;
        if (ev.stopPropagation) ev.stopPropagation();
        openAwImageLightbox(doc, src, (imgEl.getAttribute && imgEl.getAttribute('alt')) || '预览配图', '二创工作台预览', {
          themeSourceEl: UI.codexModal
        });
      });
    }

    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt => {
      topbarDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
      formDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    });

    const rebuildStudio = () => renderDevStudioPane(modalOrShell, maybeShell);

    topbarDiv.querySelectorAll('[data-aw-dev-domain]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const nextDomain = btn.getAttribute('data-aw-dev-domain');
        if (nextDomain) {
          UI.devActiveDomain = nextDomain;
          rebuildStudio();
        }
      };
    });

    const loadSel = topbarDiv.querySelector('[data-aw-dev-load-entry="1"]');
    const loadSearchInp = topbarDiv.querySelector('[data-aw-dev-load-search="1"]');
    const loadClearBtn = topbarDiv.querySelector('[data-aw-dev-load-clear="1"]');

    const refreshLoadEntrySelect = nextQuery => {
      const qStr = String(nextQuery != null ? nextQuery : '');
      ensureStudioLoadSearchMap(UI)[activeDomain] = qStr;
      if (loadSel) {
        loadSel.innerHTML = buildLoadEntryOptionsHtml(qStr);
      }
      if (loadClearBtn && loadClearBtn.style) {
        loadClearBtn.style.display = qStr ? '' : 'none';
      }
    };

    if (loadSearchInp) {
      let loadSearchComposing = false;
      loadSearchInp.addEventListener('compositionstart', () => {
        loadSearchComposing = true;
      });
      loadSearchInp.addEventListener('compositionend', () => {
        loadSearchComposing = false;
        refreshLoadEntrySelect(loadSearchInp.value || '');
      });
      const handleLoadSearch = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (loadSearchComposing || (ev && ev.isComposing)) return;
        refreshLoadEntrySelect(loadSearchInp.value || '');
      };
      loadSearchInp.oninput = handleLoadSearch;
      loadSearchInp.addEventListener('keydown', ev => {
        if (ev && ev.key === 'Escape' && loadSearchInp.value) {
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          loadSearchInp.value = '';
          refreshLoadEntrySelect('');
        }
      });
    }

    if (loadClearBtn) {
      loadClearBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (loadSearchInp) loadSearchInp.value = '';
        refreshLoadEntrySelect('');
        if (loadSearchInp && typeof loadSearchInp.focus === 'function') loadSearchInp.focus();
      };
    }

    if (loadSel) {
      loadSel.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const rawVal = String(loadSel.value != null ? loadSel.value : '').trim();
        if (!rawVal) return;
        const idx = Number(rawVal);
        if (!Number.isInteger(idx) || idx < 0 || idx >= loadEntries.length) return;
        const picked = loadEntries[idx];
        if (!picked) return;
        UI._devLoadedEntryKey = String(picked.id || picked.codexId || picked.name || '');
        hydrateEntryIntoDomain(activeDomain, picked);
        rebuildStudio();
      };
    }

    const reviewCovBtn = topbarDiv.querySelector('[data-aw-dev-review-covenant="1"]');
    if (reviewCovBtn) {
      reviewCovBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const covClauses = Array.isArray(getAuthoringMeta().COVENANT_CLAUSES) ? getAuthoringMeta().COVENANT_CLAUSES : [];
        UI._covChecks = covClauses.map(() => true);
        if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
          c.pageRegistry.clearSubviews();
          if (typeof c.pageRegistry.pushSubview === 'function') c.pageRegistry.pushSubview('covenant');
        } else {
          UI.codexDevOpen = false;
          UI.codexCovenantOpen = true;
        }
        triggerRender(true);
      };
    }

    const exportBtn = topbarDiv.querySelector('[data-aw-dev-export-json="1"]');
    if (exportBtn) {
      exportBtn.onclick = ev => {
        ev.stopPropagation();
        if (!opts.api?.authoring?.exportWorldbook) {
          setActiveStatus(formDiv, activeDomain, '当前环境缺少 exportWorldbook 接口');
          return;
        }
        try {
          let spec;
          if (builtinPlugins[activeDomain]) {
            spec = builtinPlugins[activeDomain].buildExportSpec();
            const draft = builtinPlugins[activeDomain].ensureDraft();
            const hasActiveErr = draft._lastCanSave === false || (Array.isArray(draft._lastDiagnostics) && draft._lastDiagnostics.some(d => d && d.severity === 'error'));
            if (hasActiveErr && Array.isArray(spec.entries)) {
              spec = {
                ...spec,
                entries: spec.entries.map(en => ({ ...en, rawEntry: undefined, sourceEntry: undefined }))
              };
            }
          } else if (activeDomain === '__manifest__') {
            const clean = customPlugin.buildCleanManifest(customPlugin.ensureManifestDraft());
            spec = { domain: 'weather', entries: [], manifest: clean, fileName: clean.id || 'astaria-domain-manifest' };
          } else {
            let meta = null;
            try { meta = opts.api.authoring.getDomainMeta(activeDomain); } catch (e) { meta = null; }
            const xf = customPlugin.ensureCustomDomainDraft(activeDomain, meta);
            spec = { domain: activeDomain, entries: [customPlugin.buildCustomDomainPayload(activeDomain, xf, meta, true)], manifest: meta, fileName: xf.name || activeDomain };
          }
          const wbObj = opts.api.authoring.exportWorldbook(spec.domain, spec.entries, spec.manifest);
          const jsonStr = JSON.stringify(wbObj, null, 2);
          UI.devLastExportedJson = jsonStr;
          triggerStudioJsonDownload(UI, host, String(spec.fileName).replace(/[\\/:*?"<>|]/g, '_'), jsonStr);
          setActiveStatus(formDiv, activeDomain, '✓ 已导出标准世界书 JSON');
          rebuildStudio();
        } catch (e) {
          const diags = e && Array.isArray(e.diagnostics) ? e.diagnostics : [];
          if (builtinPlugins[activeDomain] && diags.length) {
            const draft = builtinPlugins[activeDomain].ensureDraft();
            draft._exportErrorDiagnostics = diags;
            builtinPlugins[activeDomain].renderPreview(previewDiv, draft, true);
          }
          const firstErr = diags.find(d => d && d.severity === 'error');
          const detailMsg = firstErr ? `${(e && e.message) || '规则错误'}（${firstErr.message}）` : ((e && e.message) || String(e));
          setActiveStatus(formDiv, activeDomain, `导出失败：${detailMsg}`);
        }
      };
    }

    const importToggle = topbarDiv.querySelector('[data-aw-dev-import-toggle="1"]');
    if (importToggle) {
      importToggle.onclick = ev => {
        ev.stopPropagation();
        UI.devImportOpen = !UI.devImportOpen;
        rebuildStudio();
      };
    }

    const importTa = topbarDiv.querySelector('[data-aw-dev-import-text="1"]');
    if (importTa) {
      importTa.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.devImportText = importTa.value || '';
      };
    }

    const importFile = topbarDiv.querySelector('[data-aw-dev-import-file="1"]');
    if (importFile) {
      importFile.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const file = importFile.files && importFile.files[0];
        if (!file || typeof FileReader === 'undefined') return;
        const reader = new FileReader();
        reader.onload = () => {
          UI.devImportText = String(reader.result || '');
          if (importTa) importTa.value = UI.devImportText;
        };
        reader.readAsText(file);
      };
    }

    const importApply = topbarDiv.querySelector('[data-aw-dev-import-apply="1"]');
    if (importApply) {
      importApply.onclick = ev => {
        ev.stopPropagation();
        const rawJson = String((importTa && importTa.value) || UI.devImportText || '').trim();
        if (!rawJson) {
          setActiveStatus(formDiv, activeDomain, '请先粘贴或选择标准世界书 JSON');
          return;
        }
        if (!opts.api?.authoring?.importWorldbook) {
          setActiveStatus(formDiv, activeDomain, '当前环境缺少 importWorldbook 接口');
          return;
        }
        try {
          const importDomain = activeDomain === '__manifest__' ? 'weather' : activeDomain;
          const imported = opts.api.authoring.importWorldbook(importDomain, rawJson);
          const statusParts = [];
          if (imported && imported.manifest) {
            Object.assign(customPlugin.ensureManifestDraft(), imported.manifest);
            statusParts.push(`域定义「${imported.manifest.label || imported.manifest.id}」`);
          }
          if (imported && Array.isArray(imported.entries) && imported.entries.length > 0) {
            const first = imported.entries[0];
            hydrateEntryIntoDomain(activeDomain, first);
            statusParts.push(`词条「${first.name || first.comment || '未命名'}」`);
          }
          setActiveStatus(
            formDiv,
            activeDomain,
            statusParts.length ? `✓ 已反向导入并回填${statusParts.join('与')}` : '未在 JSON 中找到可导入的条目或域定义'
          );
          rebuildStudio();
        } catch (e) {
          setActiveStatus(formDiv, activeDomain, `JSON 解析失败：${(e && e.message) || e}`);
        }
      };
    }

    const syncBooksAsync = targetForm => {
      restoreStudioScroll();
      if (!opts.api?.authoring?.listWritableBooks) return;
      Promise.resolve(opts.api.authoring.listWritableBooks()).then(rawNextBooks => {
        if (!Array.isArray(rawNextBooks)) return;
        const nextBooks = rawNextBooks.filter(b => typeof b === 'string' && b && !b.includes('[object Promise]'));
        if (books.join('\n') === nextBooks.join('\n')) return;
        UI._devBooksCache = nextBooks.slice();
        if (targetForm && !targetForm.targetBook && nextBooks.length) targetForm.targetBook = nextBooks[0];
        const sel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
        if (sel && (!doc || doc.activeElement !== sel)) {
          const curVal = sel.value || (targetForm && targetForm.targetBook) || '';
          sel.innerHTML = nextBooks.length
            ? nextBooks.map(b => `<option value="${esc(b)}" ${curVal === b ? 'selected' : ''}>${esc(b)}</option>`).join('')
            : '<option value="">(暂未发现已有世界书，可切到新建)</option>';
        }
      }).catch(() => {});
    };

    const paneCtx = { formDiv, previewDiv, books, syncBooksAsync, rebuildStudio };
    if (builtinPlugins[activeDomain]) {
      builtinPlugins[activeDomain].mountPane(paneCtx);
    } else if (activeDomain === '__manifest__') {
      customPlugin.mountManifestPane(paneCtx);
    } else {
      customPlugin.mountCustomDomainPane(activeDomain, paneCtx);
    }

    // Restore grouped subregion search filter query & input focus after geoRevision / domain rebuild
    Object.entries(savedSfSearchByKey).forEach(([sfKey, qVal]) => {
      if (!qVal || !formDiv || typeof formDiv.querySelector !== 'function') return;
      const inp = formDiv.querySelector(`[data-aw-sf-search-inp="${sfKey}"]`);
      if (inp) {
        inp.value = qVal;
        if (typeof inp.oninput === 'function') inp.oninput({ stopPropagation() {} });
      }
    });
    if (savedFocusSelector && shell.bodyDiv && typeof shell.bodyDiv.querySelector === 'function') {
      const nextFocusEl = shell.bodyDiv.querySelector(savedFocusSelector);
      if (nextFocusEl && typeof nextFocusEl.focus === 'function') {
        nextFocusEl.focus();
      }
    }
  }

  return {
    isDevEditionAvailable,
    isPlayerEdition,
    ensureDevDraft: weatherPlugin.ensureDraft,
    applyEntryToDevDraft: weatherPlugin.applyEntryToDraft,
    applyEntryToCreatureDraft: creaturePlugin.applyEntryToDraft,
    applyEntryToPhenologyDraft: phenologyPlugin.applyEntryToDraft,
    applyEntryToCustomDraft: customPlugin.applyEntryToCustomDraft,
    openAndLoadEntry,
    renderDevPreviewOnly: weatherPlugin.renderPreview,
    playCurtainReveal: covenantHelper.playCurtainReveal,
    renderDevStudioPane,
    renderCovenantSubview: covenantHelper.renderCovenantSubview
  };
}

module.exports = {
  createDevStudioController
};
