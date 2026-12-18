const { esc, isCovenantSignedForCurrentVersion } = require('../host/domUtils');
const { openAwImageLightbox } = require('../host/overlayManager');
const { COVENANT_CLAUSES, AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP } = require('../../catalog/authoringCatalog');
const { worldbookDlcTitle, readWorldbookRowTitle } = require('../../catalog/worldbookTitleCatalog');
const { triggerStudioJsonDownload, resolveStudioGeoRevision, studioClearRawSourceCache } = require('./studioShared');
const { createStudioCovenantHelper } = require('./covenantSubview');
const { createStudioPluginRegistry } = require('../registry/studioPluginRegistry');
const { registerBuiltinStudioPlugins, studioAuthoringDomainList } = require('./studioBuiltinPlugins');

function ensureStudioLoadSearchMap(UI) {
  if (!UI.devLoadSearchByDomain || typeof UI.devLoadSearchByDomain !== 'object') {
    UI.devLoadSearchByDomain = {};
  }
  return UI.devLoadSearchByDomain;
}

function buildStudioLoadHaystack(domainId, entry, origIdx) {
  if (!entry || typeof entry !== 'object') return '';
  const parts = [
    entry.name, entry.id, entry.codexId, `#${origIdx}`, entry.category, entry.categoryLabel,
    entry.classification, entry.lineage, entry.levelLabel, entry.tier, entry.rarityLabel,
    entry.habitat, entry.severityLabel, entry.grade, entry.summary, entry.weatherCondition,
    entry.title, entry.comment, entry.body, entry.content, entry.sourceContent,
    ...(Array.isArray(entry.regionIds) ? entry.regionIds : []),
    ...(Array.isArray(entry.subRegionIds) ? entry.subRegionIds : []),
    ...(Array.isArray(entry.tags) ? entry.tags : []),
    ...(entry.fields && typeof entry.fields === 'object' ? Object.values(entry.fields) : []),
    ...(entry._manifest ? [entry._manifest.id, entry._manifest.label] : [])
  ];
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

  function safeReadDomainMeta(authoring, domainId) {
    const id = String(domainId || '').trim();
    if (!id || id === '__manifest__' || typeof authoring?.getDomainMeta !== 'function') return null;
    try {
      return authoring.getDomainMeta(id) || null;
    } catch (e) {
      return null;
    }
  }

  function isValidStudioDomain(domainId) {
    const raw = String(domainId || '').trim();
    if (!raw) return false;
    const id = raw === 'phenomena' ? 'phenology' : raw;
    if (id === '__manifest__') return Boolean(studioRegistry && studioRegistry.getPlugin('__manifest__'));
    if (studioRegistry) {
      const direct = studioRegistry.getPlugin(id);
      if (direct && direct.id !== '__custom__') return true;
    }
    const opts = getOpts();
    if (safeReadDomainMeta(opts.api?.authoring, id)) return true;
    return studioAuthoringDomainList(opts).some(d => d && d.id === id);
  }

  function resolveStudioTargetDomain(domainId) {
    const UI = getUI();
    const raw = String(domainId || '').trim();
    const candidate = raw === 'phenomena' ? 'phenology' : raw;
    if (candidate && isValidStudioDomain(candidate)) return candidate;
    const lastValid = String(UI._devLastValidDomain || '').trim();
    if (lastValid && isValidStudioDomain(lastValid)) return lastValid;
    const builtinTabs = studioRegistry ? studioRegistry.list({ tabVisible: true }) : [];
    const firstNonManifest = builtinTabs.find(t => t && t.id && t.id !== '__manifest__');
    if (firstNonManifest) return firstNonManifest.id;
    const firstCustom = studioAuthoringDomainList(getOpts())[0];
    if (firstCustom && firstCustom.id) return firstCustom.id;
    return builtinTabs[0]?.id || 'weather';
  }

  function getAuthoringMeta(domainId) {
    const authoring = getOpts().api?.authoring;
    const preferred = resolveStudioTargetDomain(domainId || getUI().devActiveDomain || 'weather');
    const apiMeta = safeReadDomainMeta(authoring, preferred) || safeReadDomainMeta(authoring, 'weather') || {};
    const covenant = typeof authoring?.getCovenant === 'function' ? authoring.getCovenant() : null;
    const defaults = typeof authoring?.createDefaultDevForm === 'function'
      ? { createDefaultDevForm: authoring.createDefaultDevForm.bind(authoring) }
      : {};
    if (typeof authoring?.buildAuthoringGuideText === 'function') defaults.buildAuthoringGuideText = authoring.buildAuthoringGuideText.bind(authoring);
    const clauses = Array.isArray(covenant?.clauses) && covenant.clauses.length
      ? covenant.clauses
      : (Array.isArray(apiMeta?.COVENANT_CLAUSES) && apiMeta.COVENANT_CLAUSES.length ? apiMeta.COVENANT_CLAUSES : COVENANT_CLAUSES);
    const dedication = covenant?.dedication || apiMeta?.AUTHOR_DEDICATION || AUTHOR_DEDICATION;
    const tip = covenant?.tip || apiMeta?.COVENANT_AUTHOR_TIP || COVENANT_AUTHOR_TIP;
    return {
      ...(apiMeta || {}),
      ...defaults,
      COVENANT_CLAUSES: clauses,
      AUTHOR_DEDICATION: dedication,
      COVENANT_AUTHOR_TIP: tip
    };
  }

  function isDevEditionAvailable() {
    return Boolean(getOpts().api?.authoring?.previewEntry);
  }

  function isPlayerEdition() {
    return typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player';
  }

  function getActiveDomain() {
    const UI = getUI();
    const resolved = resolveStudioTargetDomain(UI.devActiveDomain);
    UI.devActiveDomain = resolved;
    if (resolved && resolved !== '__manifest__') UI._devLastValidDomain = resolved;
    return resolved;
  }

  const studioRegistry = createStudioPluginRegistry();

  function resolveStudioPlugin(domainId) {
    return studioRegistry.resolve(domainId, getOpts());
  }

  function syncSavedEntryToCodex(domainId, entryName) {
    const UI = getUI();
    const clean = String(entryName || '').trim();
    if (!clean) return;
    const definition = resolveStudioPlugin(domainId);
    if (definition && typeof definition.onEntryLoaded === 'function') definition.onEntryLoaded(domainId, clean, UI);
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

  function setActiveStatus(formDiv, domainId, msg) {
    const definition = resolveStudioPlugin(domainId);
    const draft = definition && typeof definition.getDraft === 'function' ? definition.getDraft(domainId) : null;
    if (draft) draft.statusMsg = msg;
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
  const unregisterBuiltins = registerBuiltinStudioPlugins(studioRegistry, sharedDeps);

  function listCatalogEntriesForDomain(domainId) {
    const definition = resolveStudioPlugin(domainId);
    if (definition && typeof definition.listEntries === 'function') return definition.listEntries(domainId, getOpts()) || [];
    return [];
  }

  function hydrateEntryIntoDomain(domainId, entry) {
    const UI = getUI();
    const definition = resolveStudioPlugin(domainId);
    if (!definition) return;
    UI.devLastExportedJson = '';
    if (typeof definition.hydrate === 'function') definition.hydrate(domainId, entry);
    const draft = typeof definition.getDraft === 'function' ? definition.getDraft(domainId) : null;
    if (draft) draft.statusMsg = `✓ 已载入${definition.label || '词条'}「${draft.name || entry.name || ''}」`;
  }


  function openAndLoadEntry(domainId, entryOrId) {
    if (!isDevEditionAvailable()) return false;
    const UI = getUI();
    const rawDomain = domainId === 'phenomena' ? 'phenology' : String(domainId || UI.codexDomain || 'weather');
    const targetDomain = resolveStudioTargetDomain(rawDomain);
    UI.devActiveDomain = targetDomain;
    if (targetDomain && targetDomain !== '__manifest__') UI._devLastValidDomain = targetDomain;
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

    const rawBooks = Array.isArray(UI._devBooksCache) ? UI._devBooksCache : [];
    const books = rawBooks.filter(b => typeof b === 'string' && b && !b.includes('[object Promise]'));

    const customDomains = studioAuthoringDomainList(opts).filter(domain => !studioRegistry.getPlugin(domain.id));
    const builtinTabs = studioRegistry.list({ tabVisible: true });
    const activeDefinition = resolveStudioPlugin(getActiveDomain());
    let activeDomain = getActiveDomain();
    if (!activeDefinition && !customDomains.some(d => d.id === activeDomain)) {
      activeDomain = builtinTabs[0]?.id || '__manifest__';
      UI.devActiveDomain = activeDomain;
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
        const activePlugin = resolveStudioPlugin(activeDomain);
        if (activePlugin && typeof activePlugin.plugin.renderPreview === 'function') activePlugin.plugin.renderPreview(existingPreviewEl);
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
    const activeStudioDefinition = resolveStudioPlugin(activeDomain);
    const searchPlaceholder = activeStudioDefinition?.searchPlaceholder || '筛词条/关键词…';

    const buildLoadEntryOptionsHtml = queryStr => {
      const cleanQ = String(queryStr || '').trim();
      const activeDraft = activeStudioDefinition && typeof activeStudioDefinition.getDraft === 'function'
        ? activeStudioDefinition.getDraft(activeDomain)
        : null;
      const activeDraftName = activeDraft?.name || '';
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

    const builtinTabsHtml = builtinTabs.map(definition =>
      `<button type="button" class="aw-chip ${activeDomain === definition.id ? 'aw-chip--on' : ''}" data-aw-dev-domain="${esc(definition.id)}">${esc(definition.tabLabel || definition.label || definition.id)}</button>`
    ).join('');

    const customTabsHtml = customDomains.map(d => {
      let meta = {};
      try { meta = opts.api?.authoring?.getDomainMeta?.(d.id) || {}; } catch (e) { meta = {}; }
      const cleanIcon = String(meta.tabIcon || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{FE0F}]/gu, '').trim();
      const iconPrefix = cleanIcon ? `${esc(cleanIcon)} ` : '';
      return `<button type="button" class="aw-chip ${activeDomain === d.id ? 'aw-chip--on' : ''}" data-aw-dev-domain="${esc(d.id)}">${iconPrefix}${esc(meta.label || d.label || d.id)}二创</button>`;
    }).join('');

    topbarDiv.innerHTML = `
      <div class="aw-dev-domain-tabs">
        ${builtinTabsHtml}
        ${customTabsHtml}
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
          <input type="file" accept=".json" data-aw-dev-import-file="1" style="font-size:calc(10.5px * var(--aw-font-scale, 1))">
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
          const safeNext = resolveStudioTargetDomain(nextDomain);
          UI.devActiveDomain = safeNext;
          if (safeNext && safeNext !== '__manifest__') UI._devLastValidDomain = safeNext;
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
          const definition = resolveStudioPlugin(activeDomain);
          const spec = definition && typeof definition.buildExportSpec === 'function'
            ? definition.buildExportSpec(activeDomain)
            : null;
          if (!spec) throw new Error('当前制作台插件未提供导出规格');
          const draft = definition && typeof definition.getDraft === 'function' ? definition.getDraft(activeDomain) : null;
          const hasActiveErr = draft?._lastCanSave === false || (Array.isArray(draft?._lastDiagnostics) && draft._lastDiagnostics.some(d => d && d.severity === 'error'));
          const exportSpec = hasActiveErr && Array.isArray(spec.entries) ? {
            ...spec,
            entries: spec.entries.map(en => ({ ...en, rawEntry: undefined, sourceEntry: undefined }))
          } : spec;
          const wbObj = opts.api.authoring.exportWorldbook(exportSpec.domain, exportSpec.entries, exportSpec.manifest);
          const jsonStr = JSON.stringify(wbObj, null, 2);
          UI.devLastExportedJson = jsonStr;
          triggerStudioJsonDownload(UI, host, String(exportSpec.fileName).replace(/[\\/:*?"<>|]/g, '_'), jsonStr);
          setActiveStatus(formDiv, activeDomain, '✓ 已导出标准世界书 JSON');
          rebuildStudio();
        } catch (e) {
          const diags = e && Array.isArray(e.diagnostics) ? e.diagnostics : [];
          const definition = resolveStudioPlugin(activeDomain);
          if (definition && diags.length) {
            const draft = typeof definition.getDraft === 'function' ? definition.getDraft(activeDomain) : null;
            if (draft) draft._exportErrorDiagnostics = diags;
            if (typeof definition.plugin.renderPreview === 'function') definition.plugin.renderPreview(previewDiv, draft, true);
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
          const definition = resolveStudioPlugin(activeDomain);
          const importDomain = definition?.importDomain || activeDomain;
          const imported = opts.api.authoring.importWorldbook(importDomain, rawJson);
          let manifestSourceEntry;
          try {
            const parsedBook = JSON.parse(rawJson.replace(/^\uFEFF/u, ''));
            const rawRows = Array.isArray(parsedBook) ? parsedBook : Object.values((parsedBook && parsedBook.entries) || {});
            const manifestRows = rawRows.filter(r =>
              r && Number(r.uid) === 0 && worldbookDlcTitle(readWorldbookRowTitle(r)).startsWith('[DLC][系统定义][')
            );
            manifestSourceEntry = (imported?.manifest?.id && manifestRows.find(r => String(r.content || '').includes(`"${imported.manifest.id}"`)))
              || (imported?.manifest?.label && manifestRows.find(r => worldbookDlcTitle(readWorldbookRowTitle(r)).startsWith(`[DLC][系统定义][${imported.manifest.label}]`)))
              || manifestRows[0];
          } catch (e) { /* non-JSON or mock payload */ }
          const statusParts = [];
          if (imported && imported.manifest) {
            hydrateEntryIntoDomain('__manifest__', {
              _manifest: Object.assign({}, imported.manifest, {
                sourceEntry: manifestSourceEntry,
                _hydratedLabel: imported.manifest.label || ''
              })
            });
            statusParts.push(`域定义「${imported.manifest.label || imported.manifest.id}」`);
          }
          let importedEntries = (imported && Array.isArray(imported.entries)) ? imported.entries : [];
          let entryHydrateDomain = activeDomain;
          if (!importedEntries.length && activeDomain === '__manifest__' && imported?.manifest?.id) {
            const customImported = opts.api.authoring.importWorldbook(imported.manifest.id, rawJson);
            if (customImported && Array.isArray(customImported.entries) && customImported.entries.length > 0) {
              importedEntries = customImported.entries;
              entryHydrateDomain = imported.manifest.id;
            }
          }
          if (importedEntries.length > 0) {
            const first = importedEntries[0];
            const hydratePayload = imported?.manifest && entryHydrateDomain === imported.manifest.id
              ? Object.assign({}, first, { _manifest: imported.manifest })
              : first;
            hydrateEntryIntoDomain(entryHydrateDomain, hydratePayload);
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

    const paneCtx = { formDiv, previewDiv, books, syncBooksAsync, rebuildStudio, domainId: activeDomain };
    const activePaneDefinition = resolveStudioPlugin(activeDomain);
    if (activePaneDefinition && typeof activePaneDefinition.mount === 'function') activePaneDefinition.mount(activeDomain, paneCtx);
    else if (activePaneDefinition && typeof activePaneDefinition.plugin.mountPane === 'function') activePaneDefinition.plugin.mountPane(paneCtx);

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

  const weatherDefinition = studioRegistry.getPlugin('weather');
  const creatureDefinition = studioRegistry.getPlugin('creature');
  const phenologyDefinition = studioRegistry.getPlugin('phenology');
  const customDefinition = studioRegistry.getPlugin('__custom__');

  return {
    isDevEditionAvailable,
    isPlayerEdition,
    resolveStudioTargetDomain,
    getCovenantClauses: () => getAuthoringMeta().COVENANT_CLAUSES,
    ensureDevDraft: () => weatherDefinition.getDraft('weather'),
    applyEntryToDevDraft: entry => weatherDefinition.hydrate('weather', entry),
    applyEntryToCreatureDraft: entry => creatureDefinition.hydrate('creature', entry),
    applyEntryToPhenologyDraft: entry => phenologyDefinition.hydrate('phenology', entry),
    applyEntryToCustomDraft: (domainId, entry, meta) => customDefinition.hydrate(domainId, entry, meta),
    openAndLoadEntry,
    renderDevPreviewOnly: (...args) => weatherDefinition.plugin.renderPreview(...args),
    getStudioRegistry: () => studioRegistry,
    destroy: () => {
      if (typeof ctx.UI._devGeoUnsub === 'function') { try { ctx.UI._devGeoUnsub(); } catch (e) { /* ignore */ } }
      ctx.UI._devGeoUnsub = null;
      ctx.UI._devGeoSubHooked = false;
      studioClearRawSourceCache();
      unregisterBuiltins();
    },
    playCurtainReveal: covenantHelper.playCurtainReveal,
    renderDevStudioPane,
    renderCovenantSubview: covenantHelper.renderCovenantSubview
  };
}

module.exports = {
  createDevStudioController
};
