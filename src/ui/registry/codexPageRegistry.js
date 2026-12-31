const { createManifestDomainPageFactory } = require('./codexManifestPageFactory');
const { esc } = require('../host/domUtils');
const { codexPagePresentation, createCodexPageStyles } = require('../host/codexPageTheme');
const { resolveCodexOwnerDoc } = require('../host/docBridge');
const {
  resetAllCodexEphemeralPeeks,
  readPureChassisGuard,
  isCodexCueActive,
  renderCodexIllustrationHtml,
  renderEntryMaskDualActionsHtml,
  recordCodexManualEntry,
  revokeCodexManualEntries
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes, updateCodexReaderSelection } = require('../units/directoryTreeUnit');
const {
  sortCodexDirectoryEntries,
  sortCodexDirectoryGroups,
  resolveCodexDomainSortMode,
  setCodexDomainSortMode,
  codexSearchEntryAliases,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate
} = require('../units/directorySortUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  updateWorkbenchFilterBar
} = require('../units/filterToolbarUnit');
const {
  formatLoreSections,
  formatLoreFragmentSections,
  extractLoreFragmentList,
  resolveCustomManifestLayout,
  renderCustomDomainArticleHtml,
  renderCodexDetailCard,
  bindCodexDetailActions,
  awLoreCodexCacheSignature,
  awLoreCachedDomainCodex,
  awLoreCachedEvaluatedState,
  awLoreCachedDomainState,
  awLoreGetCodexCache,
  awLoreWithCodexCache,
  awLoreCachedPoolPolicy
} = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');

const AW_BUILTIN_PAGE_IDS = new Set(['weather','creature','phenology','material','book','master','books']);
const AW_GLOBAL_CUSTOM_CODEX_PAGES = new Map();
let awActiveCodexRegistryInstance = null;

function registerGlobalCodexPage(pageDef) {
  if (!pageDef || !pageDef.id) return false;
  const id = String(pageDef.id);
  if (AW_BUILTIN_PAGE_IDS.has(id)) return false;
  const normalized = Object.assign({}, pageDef, codexPagePresentation(pageDef), { id, isBuiltin: false, pageSource: 'script' });
  AW_GLOBAL_CUSTOM_CODEX_PAGES.set(id, normalized);
  if (awActiveCodexRegistryInstance && typeof awActiveCodexRegistryInstance.registerPage === 'function') {
    awActiveCodexRegistryInstance.registerPage(normalized);
    if (typeof awActiveCodexRegistryInstance.syncActiveShell === 'function') {
      awActiveCodexRegistryInstance.syncActiveShell(true);
    }
  }
  return true;
}

function unregisterGlobalCodexPage(pageId) {
  const id = String(pageId || '');
  if (!id) return false;
  const existed = AW_GLOBAL_CUSTOM_CODEX_PAGES.delete(id);
  if (!existed) return false;
  if (awActiveCodexRegistryInstance && typeof awActiveCodexRegistryInstance.unregisterPage === 'function') {
    awActiveCodexRegistryInstance.unregisterPage(id);
    if (typeof awActiveCodexRegistryInstance.syncActiveShell === 'function') {
      awActiveCodexRegistryInstance.syncActiveShell(true);
    }
  }
  return existed;
}

function getGlobalCustomCodexPages() {
  return Array.from(AW_GLOBAL_CUSTOM_CODEX_PAGES.values());
}

function ensureCanonicalPageState(pageState, UI, domainId) {
  const st = pageState && typeof pageState === 'object' ? pageState : {};
  const seedEntryId = typeof st.peekEntryId === 'string' ? st.peekEntryId : '';
  const seedImgId = typeof st.peekImageEntryId === 'string' && st.peekImageEntryId
    ? st.peekImageEntryId
    : (typeof st.peekImageId === 'string' ? st.peekImageId : '');
  const seedFields = st.peekFields instanceof Set ? st.peekFields : null;

  if (!st.peek || typeof st.peek !== 'object' || !(st.peek.fields instanceof Set)) {
    const fieldsSet = seedFields || new Set();
    st.peek = {
      entryId: seedEntryId || seedImgId || '',
      full: fieldsSet.has('__all__'),
      image: Boolean(seedImgId),
      fields: fieldsSet
    };
  }
  if (UI && typeof UI === 'object') {
    if (domainId === 'phenology' && UI.phenologyPeekEntryId && !st.peek.entryId) {
      st.peek.entryId = String(UI.phenologyPeekEntryId);
      if (UI.phenologyPeekFields instanceof Set) {
        UI.phenologyPeekFields.forEach(k => st.peek.fields.add(k));
      }
      st.peek.full = st.peek.fields.has('__all__');
      st.peek.image = Boolean(UI.phenologyPeekImageId === UI.phenologyPeekEntryId);
    } else if (domainId === 'weather' && UI.weatherPeekEntryName && !st.peek.entryId) {
      st.peek.entryId = String(UI.weatherPeekEntryName);
      if (UI.weatherPeekFields instanceof Set) {
        UI.weatherPeekFields.forEach(k => st.peek.fields.add(k));
      }
      st.peek.full = st.peek.fields.has('__all__');
      st.peek.image = Boolean(UI.weatherPeekImageName === UI.weatherPeekEntryName);
    }
  }
  if (!Object.getOwnPropertyDescriptor(st, '_awCanonicalPeekBound')) {
    Object.defineProperty(st, '_awCanonicalPeekBound', { value: true, enumerable: false, configurable: true });
    Object.defineProperty(st, 'peekEntryId', {
      enumerable: true,
      configurable: true,
      get() { return st.peek.entryId || ''; },
      set(v) {
        const next = String(v || '');
        st.peek.entryId = next;
        if (!next) {
          st.peek.full = false;
          st.peek.image = false;
        }
      }
    });
    Object.defineProperty(st, 'peekImageEntryId', {
      enumerable: true,
      configurable: true,
      get() { return st.peek.image ? (st.peek.entryId || '') : ''; },
      set(v) {
        const next = String(v || '');
        if (next) {
          if (st.peek.entryId && st.peek.entryId !== next) {
            st.peek.full = false;
            st.peek.fields.clear();
          }
          st.peek.entryId = next;
          st.peek.image = true;
        } else {
          st.peek.image = false;
          if (!st.peek.full && st.peek.fields.size === 0) st.peek.entryId = '';
        }
      }
    });
    Object.defineProperty(st, 'peekImageId', {
      enumerable: false,
      configurable: true,
      get() { return st.peekImageEntryId; },
      set(v) { st.peekImageEntryId = v; }
    });
    Object.defineProperty(st, 'peekFields', {
      enumerable: true,
      configurable: true,
      get() { return st.peek.fields; },
      set(v) {
        st.peek.fields = v instanceof Set ? v : new Set(Array.isArray(v) ? v : []);
        st.peek.full = st.peek.fields.has('__all__');
      }
    });
  }
  const filtersObj = (st.filters && typeof st.filters === 'object' ? st.filters : null)
    || (st.filterValues && typeof st.filterValues === 'object' ? st.filterValues : null)
    || {};
  st.filters = filtersObj;
  st.filterValues = filtersObj;
  if (!Array.isArray(st.collapsedGroups)) st.collapsedGroups = [];
  if (typeof st.search !== 'string') st.search = String(st.search || '');
  if (typeof st.selectedId !== 'string') st.selectedId = String(st.selectedId || '');
  return st;
}

function clearPagePeek(pageState) {
  const st = ensureCanonicalPageState(pageState);
  st.peek.entryId = '';
  st.peek.full = false;
  st.peek.image = false;
  st.peek.fields.clear();
  return st;
}

function peekPageEntryFull(pageState, entryId, fragmentKeys = [], hasImage = false) {
  const st = ensureCanonicalPageState(pageState);
  const idStr = String(entryId == null ? '' : entryId);
  st.peek.entryId = idStr;
  st.peek.full = Boolean(idStr);
  st.peek.image = Boolean(idStr && hasImage);
  st.peek.fields.clear();
  if (idStr) {
    st.peek.fields.add('__all__');
    st.peek.fields.add('__title__');
    (Array.isArray(fragmentKeys) ? fragmentKeys : []).forEach(k => {
      if (k) st.peek.fields.add(String(k));
    });
  }
  return st;
}

function togglePageEntryTitlePeek(pageState, entryId, fragmentKeys = []) {
  const st = ensureCanonicalPageState(pageState);
  const idStr = String(entryId == null ? '' : entryId);
  if (!idStr) return st;
  if (st.peek.entryId !== idStr) {
    clearPagePeek(st);
    st.peek.entryId = idStr;
  }
  if (st.peek.full || st.peek.fields.has('__all__')) {
    st.peek.full = false;
    st.peek.fields.delete('__all__');
    st.peek.fields.delete('__title__');
    (Array.isArray(fragmentKeys) ? fragmentKeys : []).forEach(k => {
      if (k) st.peek.fields.add(String(k));
    });
  } else if (st.peek.fields.has('__title__')) {
    st.peek.fields.delete('__title__');
  } else {
    st.peek.fields.add('__title__');
  }
  if (!st.peek.full && st.peek.fields.size === 0 && !st.peek.image) {
    st.peek.entryId = '';
  }
  return st;
}

function togglePageEntryFragmentPeek(pageState, entryId, key, allFragmentKeys = []) {
  const st = ensureCanonicalPageState(pageState);
  const idStr = String(entryId == null ? '' : entryId);
  const fragKey = String(key == null ? '' : key);
  if (!idStr || !fragKey) return st;
  if (st.peek.entryId !== idStr) {
    clearPagePeek(st);
    st.peek.entryId = idStr;
  }
  if (st.peek.full || st.peek.fields.has('__all__')) {
    st.peek.full = false;
    st.peek.fields.delete('__all__');
    st.peek.fields.add('__title__');
    (Array.isArray(allFragmentKeys) ? allFragmentKeys : []).forEach(fk => {
      const fkStr = String(fk || '');
      if (fkStr && fkStr !== fragKey) st.peek.fields.add(fkStr);
    });
    st.peek.fields.delete(fragKey);
  } else if (st.peek.fields.has(fragKey)) {
    st.peek.fields.delete(fragKey);
  } else {
    st.peek.fields.add(fragKey);
  }
  if (!st.peek.full && st.peek.fields.size === 0 && !st.peek.image) {
    st.peek.entryId = '';
  }
  return st;
}

function setPageEntryImagePeek(pageState, entryId, nextPeek) {
  const st = ensureCanonicalPageState(pageState);
  const idStr = String(entryId == null ? '' : entryId);
  if (nextPeek && idStr) {
    if (st.peek.entryId && st.peek.entryId !== idStr) {
      st.peek.full = false;
      st.peek.fields.clear();
    }
    st.peek.entryId = idStr;
    st.peek.image = true;
  } else {
    st.peek.image = false;
    if (!st.peek.full && st.peek.fields.size === 0) {
      st.peek.entryId = '';
    }
  }
  return st;
}

function resolveEntryPeekView(pageState, entryId, isUnlocked, browseAll) {
  const st = ensureCanonicalPageState(pageState);
  const isLockedBase = !isUnlocked && !browseAll;
  const idStr = String(entryId == null ? '' : entryId);
  const target = Boolean(isLockedBase && idStr && String(st.peek.entryId || '') === idStr);
  const fields = target ? st.peek.fields : new Set();
  const full = Boolean(target && (st.peek.full || fields.has('__all__')));
  const title = Boolean(target && (full || fields.has('__title__')));
  const image = Boolean(target && (full || st.peek.image));
  const partial = Boolean(target && !full && (fields.size > 0 || st.peek.image));
  const any = Boolean(full || partial || title || image);
  const isRevealed = Boolean(!isLockedBase || full || title);
  return { isLockedBase, isRevealed, target, full, partial, title, image, any, fields };
}

function bindDeclarativePageRender(page, baseCtx) {
  if (!page || typeof page !== 'object') return page;
  if (typeof page.resolveStudioDomain !== 'function') {
    page.resolveStudioDomain = () => page.id;
  }
  let fallbackRegistry = null;
  page.render = (liveCtx, shell, pageState, extraOpts) => {
    const renderCtx = liveCtx || baseCtx || {};
    let registry = renderCtx.pageRegistry;
    if (!registry) {
      fallbackRegistry = fallbackRegistry || createCodexPageRegistry(renderCtx);
      registry = fallbackRegistry;
      registry.registerPage(page);
    } else if (typeof registry.getPage === 'function' && !registry.getPage(page.id)) {
      registry.registerPage(page);
    }
    return registry.renderUnitsPage(page.id, shell, pageState, extraOpts);
  };
  return page;
}

function resolveTermCrossLink(opts, name) {
  const term = String(name || '').trim();
  const getCatalog = opts && opts.api && opts.api.domains && opts.api.domains.getCatalog;
  if (!term || typeof getCatalog !== 'function') return null;
  const ids = new Set(['weather', 'phenology', 'creature', 'material', 'book']);
  for (const item of opts.api.domains.list?.() || []) if (item?.id) ids.add(item.id);
  for (const domain of ids) {
    let catalog;
    try { catalog = getCatalog(domain); } catch (e) { continue; }
    const rows = Array.isArray(catalog) ? catalog : (catalog && (catalog.all || catalog.entries || catalog.enabled)) || [];
    const exact = Array.isArray(rows) && rows.find(entry => entry && String(entry.name || '').trim() === term);
    if (!exact) continue;
    if (domain === 'material' && (exact.subkind === 'plant' || exact.domain === 'creature')) return 'creature';
    return domain;
  }
  return null;
}

function createCodexPageRegistry(ctx) {
  const liveCtx = ctx || {};
  const pages = new Map();
  const styles = createCodexPageStyles();
  const pageStates = new Map();
  const subviewStack = [];
  let lastShell = null;

  function requestRender(force = true) {
    if (typeof liveCtx.requestRender === 'function') {
      liveCtx.requestRender(force);
    } else if (typeof liveCtx.renderCodexModal === 'function') {
      liveCtx.renderCodexModal(force);
    }
  }

  function closeModal() {
    if (typeof liveCtx.onClose === 'function') {
      liveCtx.onClose();
      return;
    }
    if (liveCtx.UI) {
      liveCtx.UI.codexOpen = false;
      liveCtx.UI.codexStyleMenuOpen = false;
      liveCtx.UI.codexTierMenuOpen = false;
      liveCtx.UI.codexPrefMenuOpen = false;
    }
    if (typeof liveCtx.renderToolbar === 'function') liveCtx.renderToolbar();
    requestRender(false);
  }

  function syncSubviewFlags() {
    const active = subviewStack.length ? subviewStack[subviewStack.length - 1] : null;
    if (liveCtx.UI) {
      liveCtx.UI.codexDevOpen = active === 'devStudio';
      liveCtx.UI.codexCovenantOpen = active === 'covenant';
    }
  }

  function pushSubview(subviewId) {
    if (!subviewId) return null;
    const id = String(subviewId);
    if (subviewStack[subviewStack.length - 1] !== id) {
      subviewStack.push(id);
    }
    syncSubviewFlags();
    return id;
  }

  function popSubview() {
    const popped = subviewStack.pop() || null;
    syncSubviewFlags();
    return popped;
  }

  function clearSubviews() {
    subviewStack.length = 0;
    syncSubviewFlags();
  }

  function getActiveSubview() {
    if (liveCtx.UI) {
      const top = subviewStack.length ? subviewStack[subviewStack.length - 1] : null;
      if (liveCtx.UI.codexCovenantOpen && top !== 'covenant') {
        subviewStack.length = 0;
        subviewStack.push('covenant');
      } else if (liveCtx.UI.codexDevOpen && top !== 'devStudio') {
        subviewStack.length = 0;
        subviewStack.push('devStudio');
      } else if (!liveCtx.UI.codexDevOpen && !liveCtx.UI.codexCovenantOpen && (top === 'devStudio' || top === 'covenant')) {
        subviewStack.pop();
      }
    }
    return subviewStack.length ? subviewStack[subviewStack.length - 1] : null;
  }

  function isPageVisible(page, checkCtx) {
    if (!page) return false;
    if (!page.isBuiltin && (liveCtx.UI?.disabledCustomPages ?? liveCtx.opts?.api?.store?.getPrefs?.()?.disabledCustomPages)?.includes(page.id)) return false;
    if (typeof page.isVisible === 'function') {
      try {
        return Boolean(page.isVisible(checkCtx || liveCtx));
      } catch (e) {
        return false;
      }
    }
    return page.visible !== false;
  }

  function getAllPages() {
    return Array.from(pages.values()).sort((a, b) => {
      const oa = Number.isFinite(a.order) ? a.order : 50;
      const ob = Number.isFinite(b.order) ? b.order : 50;
      if (oa !== ob) return oa - ob;
      return String(a.id).localeCompare(String(b.id));
    });
  }

  function getVisiblePages(checkCtx) {
    return getAllPages().filter(p => isPageVisible(p, checkCtx || liveCtx));
  }

  function getPage(pageId) {
    const id = String(pageId || '');
    return pages.get(id === 'books' ? 'book' : id) || null;
  }

  function getPageState(pageId) {
    const rawId = String(pageId || '');
    const id = rawId === 'books' ? 'book' : rawId;
    if (!pageStates.has(id)) {
      const page = pages.get(id);
      const initial = page && typeof page.initialState === 'function'
        ? page.initialState(liveCtx)
        : { search: '', selectedId: '', filterValues: {}, collapsedGroups: [] };
      pageStates.set(id, ensureCanonicalPageState(initial || { search: '', selectedId: '' }, liveCtx.UI, id));
    }
    return ensureCanonicalPageState(pageStates.get(id), liveCtx.UI, id);
  }

  function resetPageState(pageId) {
    const id = String(pageId || '');
    pageStates.delete(id);
    const st = getPageState(id);
    st.search = '';
    clearPagePeek(st);
    return st;
  }

  function disposePageDefinition(pageDef) {
    if (!pageDef) return;
    styles.remove(pageDef.id);
    const hook = typeof pageDef.destroy === 'function' ? 'destroy' : (typeof pageDef.dispose === 'function' ? 'dispose' : null);
    if (hook) { try { pageDef[hook](); } catch (e) { /* best-effort page cleanup */ } }
  }

  function registerPage(pageDef) {
    if (!pageDef || !pageDef.id) return false;
    const id = String(pageDef.id);
    const previous = pages.get(id);
    if (previous?.isBuiltin && !pageDef.isBuiltin) return false;
    if (previous && previous !== pageDef) { disposePageDefinition(previous); pageStates.delete(id); }
    const page = Object.assign({ order: 50 }, pageDef, codexPagePresentation(pageDef), { id, isBuiltin: pageDef.isBuiltin === true,
      pageSource: pageDef.isBuiltin ? 'builtin' : pageDef.pageSource === 'manifest' ? 'manifest' : 'script' });
    pages.set(id, page);
    if (page.styleCss) styles.mount(page, resolveCodexOwnerDoc(liveCtx.host, liveCtx.UI));
    return true;
  }

  function unregisterPage(pageId) {
    const id = String(pageId || '');
    const page = pages.get(id);
    if (page?.isBuiltin) return false;
    if (page?.pageSource === 'script' && autoManifestPages.has(id)) {
      registerPage(autoManifestPages.get(id));
      return true;
    }
    disposePageDefinition(page);
    const deleted = pages.delete(id);
    pageStates.delete(id);
    if (liveCtx.UI && liveCtx.UI.codexDomain === id) {
      const visible = getVisiblePages(liveCtx);
      liveCtx.UI.codexDomain = (visible[0] && visible[0].id) || 'weather';
    }
    return deleted;
  }

  function syncActiveShell(forceRender) {
    if (lastShell && typeof lastShell.syncTabs === 'function') {
      lastShell.syncTabs();
    }
    if (forceRender && liveCtx.UI && liveCtx.UI.codexOpen) {
      requestRender(true);
    }
  }

  function handleSearchInput(val) {
    const text = String(val == null ? '' : val);
    const domain = (liveCtx.UI && liveCtx.UI.codexDomain) || 'weather';
    const st = getPageState(domain);
    st.search = text;
    st._lastSyncedSearch = text;
    if (liveCtx.UI) {
      if (domain === 'creature' && liveCtx.UI.creatureCodex) {
        liveCtx.UI.creatureCodex.search = text;
      } else if (domain === 'weather') {
        liveCtx.UI.codexSearch = text;
      }
    }
    const sInp = lastShell && (lastShell.searchInp || lastShell.searchInput);
    const composing = Boolean(lastShell && typeof lastShell.isComposing === 'function' && lastShell.isComposing());
    if (sInp && !composing && sInp.value !== text) {
      sInp.value = text;
    }
    requestRender(true);
  }

  function openCodexForTerm(termName, domain) {
    if (typeof liveCtx.closeOtherPanels === 'function') {
      liveCtx.closeOtherPanels('codex');
    }
    const name = String(termName || '');
    const rawReqDomain = domain ? String(domain) : '';
    const reqDomain = rawReqDomain === 'books' ? 'book' : (rawReqDomain === 'phenomena' ? 'phenology' : rawReqDomain);
    let targetDomain = 'weather';
    if (reqDomain && pages.has(reqDomain) && isPageVisible(pages.get(reqDomain), liveCtx)) {
      targetDomain = reqDomain;
    } else if (!pages.has('weather') || !isPageVisible(pages.get('weather'), liveCtx)) {
      const vis = getVisiblePages(liveCtx);
      if (vis[0]) targetDomain = vis[0].id;
    }

    clearSubviews();
    if (liveCtx.UI) {
      liveCtx.UI._codexHeroDeferred = Boolean(name.trim());
      liveCtx.UI.codexDomain = targetDomain;
      liveCtx.UI.codexOpen = true;
    }

    const page = pages.get(targetDomain);
    const st = getPageState(targetDomain);
    if (page && typeof page.onOpenTerm === 'function') {
      page.onOpenTerm(name, st, liveCtx);
    } else {
      st.selectedId = name;
      st.search = '';
      if (targetDomain === 'creature' && liveCtx.UI && liveCtx.UI.creatureCodex) {
        Object.assign(liveCtx.UI.creatureCodex, {
          category: 'all',
          level: 'all',
          status: 'all',
          search: '',
          selected: name
        });
      } else if (targetDomain === 'weather' && liveCtx.UI) {
        liveCtx.UI.codexSelectedName = name;
      }
    }

    if (typeof liveCtx.renderAstroBar === 'function') liveCtx.renderAstroBar();
    if (typeof liveCtx.renderCodexModal === 'function') {
      liveCtx.renderCodexModal(true);
    } else if (typeof liveCtx.requestRender === 'function') {
      liveCtx.requestRender(true);
    } else if (typeof liveCtx.renderAll === 'function') {
      liveCtx.renderAll(true);
    } else {
      requestRender(true);
    }
    return true;
  }

  function getExtraTokenItems(info) {
    const out = [];
    for (const page of getAllPages()) {
      if (typeof page.getTokenStats === 'function') {
        try {
          const item = page.getTokenStats(info, liveCtx);
          if (Array.isArray(item)) {
            item.forEach(x => { if (x) out.push(x); });
          } else if (item) {
            out.push(item);
          }
        } catch (e) {
          /* ignore broken plugin token stats */
        }
      }
    }
    return out;
  }

  function bindLoreLinkButtons(shell) {
    const root = shell && shell.bodyDiv;
    if (!root || typeof root.querySelectorAll !== 'function') return;
    root.querySelectorAll('[data-aw-lore-link]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const name = String(btn.getAttribute('data-aw-lore-link') || '').trim();
        const domain = resolveTermCrossLink(liveCtx.opts || {}, name);
        if (domain) openCodexForTerm(name, domain);
      };
    });
  }

  function renderErrorBoundary(shell, page, err) {
    const pageName = (page && (page.label || page.title || page.id)) || '未知页面';
    const errMsg = err && err.message ? err.message : String(err || '未知渲染错误');
    if (shell) {
      shell._awCodexSelectionCache = null;
      shell._awCreatureSelectionCache = null;
      if (shell.searchInput) shell.searchInput.value = '';
    }
    if (page && page.id) {
      const crashedState = pageStates.get(String(page.id));
      if (crashedState) {
        crashedState.search = '';
        clearPagePeek(crashedState);
      }
      if (liveCtx.UI) {
        if (page.id === 'weather') liveCtx.UI.codexSearch = '';
        if (page.id === 'creature' && liveCtx.UI.creatureCodex) {
          liveCtx.UI.creatureCodex.search = '';
          clearPagePeek(crashedState || {});
        }
      }
    }

    if (shell.headDiv) {
      shell.headDiv._awKey = null;
      shell.headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">${esc(pageName)}</span> <span class="aw-tag-pill">渲染异常</span></div>
        <button type="button" class="aw-close-btn" data-aw-cx="close" data-aw-cx-act="close" aria-label="关闭图鉴">×</button>`;
      const closeBtn = shell.headDiv.querySelector('[data-aw-cx-act="close"], [data-aw-cx="close"]');
      if (closeBtn) {
        closeBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          closeModal();
        };
      }
    }
    if (shell.filtersDiv) {
      shell.filtersDiv.style.display = 'none';
    }
    if (shell.bodyDiv) {
      shell.bodyDiv.setAttribute('class', 'aw-codex-body');
      shell.bodyDiv.innerHTML = `<div class="aw-codex-error-boundary" data-aw-codex-error-boundary="1" style="padding:20px;grid-column:1 / -1">
        <div class="aw-card-title" style="margin-bottom:8px">图鉴页「${esc(pageName)}」渲染异常</div>
        <div class="aw-note-muted" style="margin-bottom:12px;white-space:pre-wrap">${esc(errMsg)}</div>
        <button type="button" class="aw-chip aw-chip--on" data-aw-error-recover="weather">返回天象图鉴</button>
      </div>`;
      const recoverBtn = shell.bodyDiv.querySelector('[data-aw-error-recover="weather"]');
      if (recoverBtn) {
        recoverBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (liveCtx.UI) {
            liveCtx.UI.codexSearch = '';
            if (liveCtx.UI.creatureCodex && (!page || page.id === 'creature')) {
              liveCtx.UI.creatureCodex.search = '';
            }
          }
          if (page && page.id) {
            const nextSt = resetPageState(page.id);
            if (nextSt) nextSt.search = '';
          }
          if (shell && shell.searchInput) shell.searchInput.value = '';
          clearSubviews();
          if (liveCtx.UI) liveCtx.UI.codexDomain = 'weather';
          requestRender(true);
        };
      }
    }
  }

  function renderDeclarativeUnitsPage(page, shell, rawPageState, extraOpts = {}) {
    const pageState = ensureCanonicalPageState(rawPageState || getPageState(page.id), liveCtx.UI, page.id);
    const selectionCache = extraOpts.selectionOnly ? shell._awCodexSelectionCache : null;
    const units = selectionCache && selectionCache.pageId === page.id ? selectionCache.units : (page.units || {});
    const selectedBeforeResolve = String(pageState.selectedId || '');
    const derived = selectionCache && selectionCache.pageId === page.id
      ? selectionCache.derived
      : (typeof page.resolveContext === 'function' ? (page.resolveContext(liveCtx, pageState, extraOpts) || {}) : {});
    const resolveSpec = spec => (typeof spec === 'function' ? spec(derived, pageState, liveCtx, extraOpts) : spec);
    const theme = (liveCtx.UI && liveCtx.UI.codexTheme) || 'journal';
    const doc = (shell.bodyDiv && shell.bodyDiv.ownerDocument) || resolveCodexOwnerDoc(liveCtx.host, liveCtx.UI);
    const sortMode = resolveCodexDomainSortMode(liveCtx.UI, page.id, pageState);

    let dirConfig = selectionCache && selectionCache.pageId === page.id ? selectionCache.dirConfig : null;
    if (!extraOpts.selectionOnly || !dirConfig) {
    // 1. Header
    const hdr = resolveSpec(units.header) || {};
    const title = hdr.title || page.title || page.label || page.id;
    const subtitle = hdr.subtitle || '';
    const badges = Array.isArray(hdr.badges) ? hdr.badges : [];
    const actions = Array.isArray(hdr.actions) ? hdr.actions : [];
    const badgesHtml = badges.map(b => `<span class="aw-tag-pill">${esc(b)}</span>`).join('');
    const actionsHtml = actions.map((act, idx) =>
      `<button type="button" class="aw-chip${act.active ? ' aw-chip--on' : ''}" data-aw-decl-act="${idx}"${act.disabled ? ' disabled' : ''}${act.title ? ` title="${esc(act.title)}"` : ''}>${esc(act.label || '')}</button>`
    ).join('');

    if (shell.headDiv) {
      const defaultTitleHtml = `<div class="aw-card-title">${esc(title)}${subtitle ? ` <span class="aw-note-muted">${esc(subtitle)}</span>` : ''}${badgesHtml ? ` ${badgesHtml}` : ''}</div>`;
      updateWorkbenchShellHeader(shell, {
        ctx: liveCtx,
        domainId: page.id,
        resolveStudioDomain: typeof hdr.resolveStudioDomain === 'function'
          ? hdr.resolveStudioDomain
          : (typeof page.resolveStudioDomain === 'function' ? page.resolveStudioDomain : undefined),
        force: hdr.force !== false,
        headKey: hdr.headKey,
        sharedActions: true,
        includeDevToggle: hdr.includeDevToggle !== false,
        isDev: hdr.isDev,
        isPlayer: hdr.isPlayer,
        titleHtml: typeof hdr.titleHtml === 'string' ? hdr.titleHtml : defaultTitleHtml,
        pageActionsHtml: typeof hdr.pageActionsHtml === 'string' ? hdr.pageActionsHtml : actionsHtml,
        browseToggle: hdr.browseToggle || undefined,
        hereToggle: hdr.hereToggle !== undefined ? hdr.hereToggle : undefined,
        closeAriaLabel: hdr.closeAriaLabel,
        actionsWrapClass: hdr.actionsWrapClass,
        isLocked: typeof hdr.isLocked === 'function' ? hdr.isLocked : () => Boolean(liveCtx.UI && liveCtx.UI.codexConfirmDialog),
        onClose: typeof hdr.onClose === 'function' ? () => hdr.onClose(derived, pageState, liveCtx, closeModal) : closeModal,
        onRender: requestRender
      });
      shell.headDiv.querySelectorAll('[data-aw-decl-act]').forEach(btn => {
        btn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const idx = Number(btn.getAttribute('data-aw-decl-act'));
          const act = actions[idx];
          if (act && typeof act.onClick === 'function') {
            act.onClick(derived, pageState, liveCtx);
            requestRender(true);
          }
        };
      });
      if (typeof hdr.afterUpdate === 'function') {
        hdr.afterUpdate(shell, derived, pageState, liveCtx, requestRender);
      }
    }

    if (renderStudioSubviewIfActive(shell, liveCtx, extraOpts)) {
      return;
    }

    // 2. Filters
    const fltSpec = resolveSpec(units.filters);
    if (fltSpec === false || fltSpec === null) {
      updateWorkbenchFilterBar(shell, { visible: false });
    } else {
      const controls = Array.isArray(fltSpec)
        ? fltSpec
        : (fltSpec && Array.isArray(fltSpec.controls) ? fltSpec.controls : []);
      updateWorkbenchFilterBar(shell, {
        visible: true,
        domainChanged: Boolean(extraOpts && extraOpts.domainChanged),
        filterKey: fltSpec && fltSpec.filterKey,
        force: fltSpec && fltSpec.force != null
          ? Boolean(fltSpec.force)
          : (fltSpec && fltSpec.filterKey != null ? Boolean(extraOpts && extraOpts.domainChanged) : true),
        searchPlaceholder: (fltSpec && fltSpec.searchPlaceholder) || `搜${page.label || page.title || '条目'}/关键词…`,
        searchValue: String((fltSpec && fltSpec.searchValue != null ? fltSpec.searchValue : pageState.search) || ''),
        sort: (fltSpec && fltSpec.sort === false) ? false : {
          domainId: (fltSpec && fltSpec.sortDomainId) || page.id,
          value: (fltSpec && fltSpec.sortValue) || sortMode,
          onChange: nextMode => {
            if (fltSpec && typeof fltSpec.onSortChange === 'function') {
              fltSpec.onSortChange(nextMode, pageState, liveCtx, requestRender);
              return;
            }
            setCodexDomainSortMode(liveCtx.UI, (fltSpec && fltSpec.sortDomainId) || page.id, nextMode, pageState);
            if (typeof liveCtx.savePrefs === 'function') liveCtx.savePrefs();
            requestRender(true);
          }
        },
        controls,
        handlers: {
          chipAttr: fltSpec && fltSpec.chipAttr,
          selectAttr: fltSpec && fltSpec.selectAttr,
          menuAttr: fltSpec && fltSpec.menuAttr,
          isLocked: typeof (fltSpec && fltSpec.isLocked) === 'function'
            ? fltSpec.isLocked
            : () => Boolean(liveCtx.UI && liveCtx.UI.codexConfirmDialog),
          onChipClick: (id, btn, ev) => {
            if (!pageState.filterValues) pageState.filterValues = {};
            if (fltSpec && typeof fltSpec.onChipClick === 'function') {
              fltSpec.onChipClick(id, pageState, liveCtx, btn, ev);
            } else {
              pageState.filterValues.chip = id;
            }
            requestRender(true);
          },
          onSelectChange: (key, value, sel, ev) => {
            if (!pageState.filterValues) pageState.filterValues = {};
            pageState.filterValues[key] = value;
            if (fltSpec && typeof fltSpec.onSelectChange === 'function') {
              fltSpec.onSelectChange(key, value, pageState, liveCtx, sel, ev);
            }
            requestRender(true);
          },
          onDrawerToggle: (id, btn, ev) => {
            if (fltSpec && typeof fltSpec.onDrawerToggle === 'function') {
              fltSpec.onDrawerToggle(id, pageState, liveCtx, btn, ev);
              requestRender(true);
            }
          }
        }
      });
      if (fltSpec && typeof fltSpec.afterUpdate === 'function') {
        fltSpec.afterUpdate(shell, derived, pageState, liveCtx, requestRender);
      }
    }

    // 3. Body: Directory + Reader
    const dirSpec = resolveSpec(units.directory) || {};
    const extractSortMeta = (item, catalogIndex) => {
      const meta = item && item.sortMeta && typeof item.sortMeta === 'object' ? item.sortMeta : {};
      const isRevealed = meta.isRevealed !== undefined ? Boolean(meta.isRevealed) : !(item && item.locked === true);
      const probFrac = Number(meta.probFrac !== undefined ? meta.probFrac : (item && item.probFrac));
      return {
        pinTop: Boolean(meta.pinTop !== undefined ? meta.pinTop : item && item.pinTop),
        codexOnly: Boolean(meta.codexOnly !== undefined ? meta.codexOnly : item && item.codexOnly),
        inHerePool: meta.inHerePool !== undefined ? Boolean(meta.inHerePool) : Number.isFinite(probFrac) && probFrac > 0,
        probFrac: Number.isFinite(probFrac) ? probFrac : 0,
        isRevealed,
        isCollected: Boolean(meta.isCollected !== undefined ? meta.isCollected : item && item.collected),
        publicTitle: isRevealed ? String(meta.publicTitle !== undefined ? meta.publicTitle : (item && (item.title || item.name)) || '') : '',
        macroCategory: String(meta.macroCategory !== undefined ? meta.macroCategory : (item && (item.groupId || item.macroCategory)) || ''),
        subkindRank: Number(meta.subkindRank !== undefined ? meta.subkindRank : (item && item.subkindRank)) || 0,
        searchTier: Number(meta.searchTier !== undefined ? meta.searchTier : (item && item.searchTier)) || 0,
        searchRank: Number(meta.searchRank !== undefined ? meta.searchRank : (item && item.searchRank)) || 0,
        catalogIndex: Number(meta.catalogIndex !== undefined ? meta.catalogIndex : catalogIndex) || 0
      };
    };
    const rawDirItems = Array.isArray(dirSpec.items) ? dirSpec.items : [];
    const sortedRawItems = dirSpec.skipAutoSort
      ? rawDirItems
      : sortCodexDirectoryEntries(rawDirItems, { mode: sortMode, extractMeta: extractSortMeta });
    const sortedGroups = Array.isArray(dirSpec.groups)
      ? (dirSpec.skipAutoSort ? dirSpec.groups : sortCodexDirectoryGroups(dirSpec.groups, { mode: sortMode, extractMeta: extractSortMeta }))
      : undefined;
    const allGroupItems = [];
    if (sortedGroups) {
      sortedGroups.forEach(g => {
        if (Array.isArray(g.items)) g.items.forEach(it => allGroupItems.push(it));
      });
    }
    const candidateItems = sortedRawItems.length ? sortedRawItems : allGroupItems;
    if (!pageState.selectedId && candidateItems.length) {
      pageState.selectedId = candidateItems[0].id != null ? String(candidateItems[0].id) : '';
    }
    if (!Array.isArray(pageState.collapsedGroups)) pageState.collapsedGroups = [];
    const collapsedSet = new Set(pageState.collapsedGroups);

    const decorateItem = it => {
      if (!it) return it;
      const isSel = String(it.id) === String(pageState.selectedId)
        || (it.entryId != null && String(it.entryId) === String(pageState.selectedId));
      return Object.assign({}, it, { active: isSel });
    };
    dirConfig = Object.assign({}, dirSpec, {
      selectedId: String(pageState.selectedId || ''),
      isLocked: typeof dirSpec.isLocked === 'function'
        ? dirSpec.isLocked
        : () => Boolean(liveCtx.UI && liveCtx.UI.codexConfirmDialog),
      items: sortedRawItems.map(decorateItem),
      groups: sortedGroups
        ? sortedGroups.map(g => Object.assign({}, g, {
          collapsed: g.collapsed != null ? g.collapsed : collapsedSet.has(String(g.id)),
          items: Array.isArray(g.items) ? g.items.map(decorateItem) : undefined
        }))
        : undefined,
      onSelect: (id, btn, ev) => {
        const prevSelId = String(pageState.selectedId || '');
        const nextSelId = String(id || '');
        const hadActivePeek = Boolean(
          (pageState.peek && (pageState.peek.entryId || pageState.peek.full || pageState.peek.image || pageState.peek.fields.size > 0))
          || (typeof dirSpec.hasActivePeek === 'function' && dirSpec.hasActivePeek(pageState, liveCtx))
        );
        if (nextSelId !== prevSelId) {
          clearPagePeek(pageState);
          if (typeof dirSpec.onClearPeek === 'function') dirSpec.onClearPeek(pageState, liveCtx);
        }
        pageState.selectedId = nextSelId;
        if (typeof dirSpec.onSelect === 'function') {
          const canonicalId = dirSpec.onSelect(pageState.selectedId, pageState, liveCtx, btn, ev);
          if (canonicalId != null && String(canonicalId) !== '') pageState.selectedId = String(canonicalId);
        }
        const activeSelectionCache = shell._awCodexSelectionCache;
        if (!extraOpts.selectionOnly && !hadActivePeek && activeSelectionCache && activeSelectionCache.pageId === page.id && typeof page.applySelection === 'function') {
          page.applySelection(activeSelectionCache.derived, pageState, liveCtx, pageState.selectedId);
          awLoreWithCodexCache(activeSelectionCache.codexCache, () => renderDeclarativeUnitsPage(page, shell, pageState, { selectionOnly: true }));
        } else {
          if (activeSelectionCache && activeSelectionCache.pageId === page.id && typeof page.applySelection === 'function') {
            page.applySelection(activeSelectionCache.derived, pageState, liveCtx, pageState.selectedId);
          }
          requestRender(true);
        }
      },
      onToggleGroup: (gid, btn, ev) => {
        const key = String(gid || '');
        if (collapsedSet.has(key)) collapsedSet.delete(key);
        else collapsedSet.add(key);
        pageState.collapsedGroups = Array.from(collapsedSet);
        if (typeof dirSpec.onToggleGroup === 'function') {
          dirSpec.onToggleGroup(key, pageState, liveCtx, btn, ev);
        }
        requestRender(true);
      },
      onReset: ev => {
        if (typeof dirSpec.onReset === 'function') {
          dirSpec.onReset(pageState, liveCtx, ev);
        } else {
          if (liveCtx.UI) {
            liveCtx.UI.codexHereOnly = false;
            liveCtx.UI.phenologyOnlyHere = false;
          }
          if (pageState && typeof pageState === 'object' && 'onlyHere' in pageState) {
            pageState.onlyHere = false;
          }
        }
        requestRender(true);
      }
    });

    }

    // Re-evaluate reader units after auto-selecting default item
    const postDerived = typeof page.resolveContext === 'function' && String(pageState.selectedId || '') !== selectedBeforeResolve
      ? (page.resolveContext(liveCtx, pageState, extraOpts) || {})
      : derived;
    shell._awCodexSelectionCache = { pageId: page.id, derived: postDerived, units, dirConfig, codexCache: shell._awCodexRenderCache };
    const resolvePostSpec = spec => (typeof spec === 'function' ? spec(postDerived, pageState, liveCtx, extraOpts) : spec);
    const ndimSpec = units.ndimView ? resolvePostSpec(units.ndimView) : null;
    const policySpec = units.poolPolicy ? resolvePostSpec(units.poolPolicy) : null;
    const articleSpec = units.article ? resolvePostSpec(units.article) : null;
    const articleEntry = (articleSpec && typeof articleSpec === 'object' && articleSpec.entry) || null;
    const articleEntryId = (articleSpec && typeof articleSpec === 'object' && articleSpec.entryId)
      || (articleEntry && (articleEntry.entryId || articleEntry.id || articleEntry.codexId || articleEntry.name))
      || pageState.selectedId || '';
    const entryCueSpec = (articleSpec && typeof articleSpec === 'object' && articleSpec.entryCue) || {};
    const articleCuePayload = entryCueSpec.payload || (articleSpec && typeof articleSpec === 'object' && articleSpec.cuePayload) || {
      domain: (articleSpec && typeof articleSpec === 'object' && articleSpec.cueDomain) || page.id,
      id: articleEntryId,
      name: (articleSpec && typeof articleSpec === 'object' && (articleSpec.name || articleSpec.title))
        || (articleEntry && articleEntry.name) || articleEntryId,
      subkind: articleEntry && (articleEntry.subkind || articleEntry.subdomain)
    };
    const articleMasked = Boolean(articleSpec && typeof articleSpec === 'object'
      && (articleSpec.masked || articleSpec.locked || String(articleSpec.html || '').includes('data-aw-cd-locked="1"')));
    const peekView = resolveEntryPeekView(pageState, articleEntryId, !articleMasked, false);
    const articlePeeked = Boolean(articleMasked && (articleSpec && typeof articleSpec === 'object' && articleSpec.peekState != null
      ? articleSpec.peekState
      : (peekView.full || peekView.partial)));
    const articleCueActive = entryCueSpec.active != null
      ? Boolean(entryCueSpec.active)
      : articleEntryId && isCodexCueActive(liveCtx.opts || {}, articleCuePayload.domain,
        articleCuePayload.id, articleCuePayload.subkind);
    const pureChassis = readPureChassisGuard(liveCtx.opts || {});
    const cueBtnHtml = articleEntryId
      ? `<button type="button" class="aw-chip ${articleCueActive ? 'aw-chip--on' : ''}" data-aw-codex-share-story="1"${pureChassis || entryCueSpec.disabled ? ' disabled aria-disabled="true"' : ''} title="${esc(entryCueSpec.title || (articleCueActive ? '已排入下一轮故事正文；再次点击撤回' : '排入下一轮故事正文线索队列'))}">${esc(entryCueSpec.label || (articleCueActive ? '已排入下轮正文 · 点击撤回' : '告诉正文'))}</button>`
      : '';
    const maskActionsHtml = (articleEntryId && articleMasked)
      ? renderEntryMaskDualActionsHtml({ pureChassis, peekActive: articlePeeked })
      : '';

    let readerHtml = '';
    const articleMaskedTitle = (articleSpec && typeof articleSpec === 'object' && articleSpec.maskedTitle) || `??? · ${page.title || '未知词条'}`;
    const articleIllustrationHtml = (articleSpec && typeof articleSpec === 'object' && articleSpec.illustrationHtml)
      || (articleSpec && typeof articleSpec === 'object' && articleSpec.illustration
        ? renderCodexIllustrationHtml(Object.assign({ title: articleSpec.title || '', maskedTitle: articleMaskedTitle, subtitle: page.title || page.label || '' }, articleSpec.illustration))
        : '');
    const editEntryTarget = (articleSpec && typeof articleSpec === 'object' && articleSpec.entry) || null;
    const editEntryId = (articleSpec && typeof articleSpec === 'object' && articleSpec.entryId) || pageState.selectedId;
    const editDomainId = (articleSpec && typeof articleSpec === 'object' && articleSpec.editDomain) || page.id;
    const editBtnHtml = (articleSpec && typeof articleSpec === 'object' && articleSpec.hideEditBtn)
      ? ''
      : (editEntryId ? renderEditEntryBtnHtml(liveCtx, { domain: editDomainId, entryId: editEntryId, entry: editEntryTarget }) : '');
    const policyHtmlStr = policySpec ? renderSegmentedPolicyHtml(policySpec) : '';
    const ndimHtmlStr = ndimSpec ? renderNDimViewHtml(Object.assign({ theme }, ndimSpec)) : '';

    let bodyDossierHtml = '';
    if (typeof articleSpec === 'string') {
      bodyDossierHtml = articleSpec;
    } else if (articleSpec && typeof articleSpec === 'object') {
      if (typeof articleSpec.cardHtml === 'string') {
        readerHtml = articleSpec.cardHtml;
      } else if (typeof articleSpec.dossierHtml === 'string') {
        bodyDossierHtml = articleSpec.dossierHtml;
      } else if (typeof articleSpec.html === 'string') {
        bodyDossierHtml = articleSpec.html;
      } else if (articleMasked && !peekView.full) {
        bodyDossierHtml = formatLoreFragmentSections(
          articleSpec.content || '',
          articleSpec.name || articleSpec.title || '',
          articleSpec.summary || '',
          articleSpec.theme || theme,
          { domain: page.id, entry: articleEntry, mode: 'peek', canReveal: true, peek: peekView.fields, browseAll: false }
        );
      } else {
        bodyDossierHtml = formatLoreSections(
          articleSpec.content || '',
          articleSpec.name || articleSpec.title || '',
          articleSpec.summary || '',
          articleSpec.theme || theme
        );
      }
    }

    if (!readerHtml && ((articleSpec && typeof articleSpec === 'object' && articleSpec.title) || bodyDossierHtml || ndimHtmlStr || policyHtmlStr || editBtnHtml || cueBtnHtml)) {
      const displayTitleText = articleSpec && typeof articleSpec === 'object' && articleSpec.title
        ? (articleMasked && !peekView.isRevealed ? articleMaskedTitle : (articleSpec.realTitle || articleSpec.title))
        : (page.title || '词条详情');
      const tagPillsHtml = (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.tagPillsHtml === 'string')
        ? articleSpec.tagPillsHtml
        : ((articleSpec && typeof articleSpec === 'object' && articleSpec.badge)
          ? `<span class="aw-tag-pill">${esc(articleSpec.badge)}</span>`
          : '');
      const titleHtml = (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.titleHtml === 'string')
        ? articleSpec.titleHtml
        : `<div class="aw-card-title">${esc(displayTitleText)}</div>`;
      const hookSpec = (articleSpec && typeof articleSpec === 'object' && articleSpec.hookSpec)
        || (articleMasked && !articlePeeked
          ? Object.assign({
            mode: 'explore',
            title: '探索提示',
            text: '在故事进程中命中或发现本词条后自动揭晓。',
            manualBtnLabel: '手动补录图鉴',
            manualBtnDisabled: true,
            manualBtnTitle: '当前自定义域暂不支持手动补录'
          }, (articleSpec && typeof articleSpec === 'object' && articleSpec.manualRecord) || {})
          : { mode: 'hidden' });
      const defaultPeekBannerHtml = '';
      readerHtml = renderCodexDetailCard({
        titleHtml,
        editBtnHtml: (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.editBtnHtml === 'string') ? articleSpec.editBtnHtml : editBtnHtml,
        tagPillsHtml,
        maskActionsHtml: (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.maskActionsHtml === 'string') ? articleSpec.maskActionsHtml : maskActionsHtml,
        cueBtnHtml: (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.cueBtnHtml === 'string') ? articleSpec.cueBtnHtml : cueBtnHtml,
        extraChipHtml: (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.extraChipHtml === 'string') ? articleSpec.extraChipHtml : '',
        policyBarHtml: (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.policyBarHtml === 'string') ? articleSpec.policyBarHtml : policyHtmlStr,
        peekBannerHtml: (articleSpec && typeof articleSpec === 'object' && articleSpec.peekBannerHtml != null) ? articleSpec.peekBannerHtml : defaultPeekBannerHtml,
        firstAtHtml: (articleSpec && typeof articleSpec === 'object' && articleSpec.firstAtHtml) || '',
        sourceNoticeHtml: (articleSpec && typeof articleSpec === 'object' && articleSpec.sourceNoticeHtml) || '',
        summaryHtml: (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.summaryHtml === 'string') ? articleSpec.summaryHtml : ndimHtmlStr,
        illustrationHtml: articleIllustrationHtml,
        dossierHtml: bodyDossierHtml,
        hookSpec,
        rootAttrs: articleSpec && typeof articleSpec === 'object' ? articleSpec.rootAttrs : '',
        rootClass: articleSpec && typeof articleSpec === 'object' ? articleSpec.rootClass : ''
      });
    } else if (articleSpec && typeof articleSpec === 'object' && typeof articleSpec.emptyHtml === 'string') {
      readerHtml = articleSpec.emptyHtml;
    } else if (!readerHtml) {
      readerHtml = '<div class="aw-note-muted">点击左侧条目查看详情。</div>';
    }

    const findActivePick = (cfg, selId) => {
      if (cfg && typeof cfg.resolveEntryKey === 'function') return String(cfg.resolveEntryKey(selId) || selId || '');
      const matchIn = arr => {
        for (const it of (Array.isArray(arr) ? arr : [])) {
          if (it && (String(it.id) === String(selId) || (it.entryId != null && String(it.entryId) === String(selId)))) {
            return String(it.pickAttrValue != null ? it.pickAttrValue : it.id);
          }
        }
        return '';
      };
      const direct = matchIn(cfg && cfg.items);
      if (direct) return direct;
      for (const g of (Array.isArray(cfg && cfg.groups) ? cfg.groups : [])) {
        const gm = matchIn(g && g.items);
        if (gm) return gm;
      }
      return String(selId || '');
    };
    const activeEntryPickKey = findActivePick(dirConfig, pageState.selectedId);

    const mounted = extraOpts.selectionOnly
      ? updateCodexReaderSelection(shell, dirConfig, activeEntryPickKey, readerHtml)
      : mountWorkbenchSplitPanes(shell, liveCtx, {
        entryKey: activeEntryPickKey,
        keepListScroll: dirConfig.keepListScroll !== false,
        listClass: dirConfig.listClass,
        listAttrs: dirConfig.listAttrs,
        listDataAttr: dirConfig.listDataAttr,
        listSelector: dirConfig.listSelector,
        readerClass: dirConfig.readerClass,
        readerSelector: dirConfig.readerSelector,
        readerHtml,
        dirCfg: dirConfig
      });
    const { readerEl: readerDiv } = mounted;
    if (shell && shell.bodyDiv && typeof shell.bodyDiv.querySelectorAll === 'function') {
      shell.bodyDiv.querySelectorAll('[data-aw-cx="reset-here-only"]').forEach(btn => {
        btn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (liveCtx.UI && liveCtx.UI.codexConfirmDialog) return;
          if (liveCtx.UI) {
            liveCtx.UI.codexHereOnly = false;
            liveCtx.UI.phenologyOnlyHere = false;
          }
          if (pageState && typeof pageState === 'object' && 'onlyHere' in pageState) {
            pageState.onlyHere = false;
          }
          requestRender(true);
        };
      });
    }
    if (editEntryId && !(articleSpec && typeof articleSpec === 'object' && articleSpec.hideEditBtn)) {
      bindDetailEditEntryAction(readerDiv, liveCtx, {
        domain: editDomainId,
        entry: editEntryTarget,
        entryId: editEntryId,
        onRender: requestRender
      });
    }

    const articleObj = articleSpec && typeof articleSpec === 'object' ? articleSpec : {};
    if (typeof articleObj.afterMount === 'function') {
      articleObj.afterMount(readerDiv, shell, postDerived, pageState, liveCtx, requestRender);
    }
    if (articleObj.skipDefaultDetailBindings !== true) {
      const resolvedFragments = Array.isArray(articleObj.fragments)
        ? articleObj.fragments
        : extractLoreFragmentList(articleObj.content || '', articleCuePayload.name, articleObj.summary || '', articleEntry);
      bindCodexDetailActions(readerDiv, Object.assign({
        liveCtx,
    UI: liveCtx.UI,
        opts: liveCtx.opts || {},
        domain: page.id,
        domainTitle: page.title || page.label || page.id,
        pageState,
        entryId: articleEntryId,
        entry: articleEntry,
        name: articleCuePayload.name,
        title: articleObj.title || '',
        maskedTitle: articleMaskedTitle,
        cuePayload: articleCuePayload,
        masked: articleMasked,
        content: articleObj.content || '',
        fragments: resolvedFragments,
        onRender: requestRender,
        onPeek: () => {
          peekPageEntryFull(pageState, articleEntryId, resolvedFragments.map(f => f && f.key), Boolean(articleEntry && articleEntry.imageUrl));
        },
        onRehide: () => {
          clearPagePeek(pageState);
        },
        onImagePeek: nextPeek => {
          setPageEntryImagePeek(pageState, articleEntryId, nextPeek);
        },
        onCrossLink: (btn, ev) => {
          if (typeof dirSpec.onCrossLink === 'function') dirSpec.onCrossLink(btn, ev, pageState, liveCtx);
        },
        extraBindings: (reader, detailSpec) => {
          if (typeof articleObj.bindActions === 'function') {
            articleObj.bindActions(reader, detailSpec, pageState, liveCtx, requestRender);
            const readerRadar = reader.querySelector?.('[data-aw-cx-radartog]') || reader.querySelector?.('[data-aw-radar-toggle]');
            const bodyRadar = shell.bodyDiv.querySelector?.('[data-aw-cx-radartog]') || shell.bodyDiv.querySelector?.('[data-aw-radar-toggle]');
            if (!readerRadar && bodyRadar) {
              articleObj.bindActions(shell.bodyDiv, detailSpec, pageState, liveCtx, requestRender);
            }
          }
        }
      }, {
        illustrationSpec: articleObj.illustrationSpec,
        fragmentSelector: articleObj.fragmentSelector,
        manualSelector: articleObj.manualSelector,
        titleMaskSelector: articleObj.titleMaskSelector,
        resetSelector: articleObj.resetSelector,
        crossLinks: articleObj.crossLinks,
        ...(typeof articleObj.onPeek === 'function' ? { onPeek: articleObj.onPeek } : {}),
        ...(typeof articleObj.onRehide === 'function' ? { onRehide: articleObj.onRehide } : {}),
        ...(typeof articleObj.onImagePeek === 'function' ? { onImagePeek: articleObj.onImagePeek } : {}),
        onTitleMask: articleObj.onTitleMask,
        onFragment: articleObj.onFragment,
        onReset: articleObj.onReset,
        onManualRecord: articleObj.onManualRecord,
        onShare: articleObj.onShare,
        onAsk: articleObj.onAsk
      }));
    }

    const modalRadarToggle = liveCtx.UI && liveCtx.UI.codexModal
      ? (liveCtx.UI.codexModal.querySelector('[data-aw-cx-radartog]') || liveCtx.UI.codexModal.querySelector('[data-aw-radar-toggle]')) : null;
    if (modalRadarToggle && !modalRadarToggle.onclick) {
      modalRadarToggle.onclick = ev => {
        ev?.stopPropagation?.();
        if (liveCtx.UI.codexConfirmDialog) return;
        liveCtx.UI.codexRadarExpanded = !liveCtx.UI.codexRadarExpanded;
        requestRender(true);
      };
    }

    if (policySpec) {
      const policyBindings = {
        modeAttr: policySpec.modeAttr,
        muteAttr: policySpec.muteAttr,
        downAttr: policySpec.downAttr,
        normalAttr: policySpec.normalAttr,
        upAttr: policySpec.upAttr,
        onModeChange: (mode, val, btn, ev) => {
          if (typeof policySpec.onModeChange === 'function') {
            Promise.resolve(policySpec.onModeChange(mode, val, pageState, liveCtx, btn, ev)).then(() => requestRender(true));
          }
        },
        onMuteToggle: (btn, ev) => {
          if (typeof policySpec.onMuteToggle === 'function') {
            Promise.resolve(policySpec.onMuteToggle(pageState, liveCtx, btn, ev)).then(() => requestRender(true));
          }
        }
      };
      bindSegmentedPolicyEvents(readerDiv, policyBindings);
      if (shell.bodyDiv && shell.bodyDiv !== readerDiv) bindSegmentedPolicyEvents(shell.bodyDiv, policyBindings);
    }
  }

  function prewarmDomainPages(shell, ctx, domains, signature) {
    const UI = ctx?.UI;
    if (!UI || !shell || UI._codexPrewarmSignature === signature) return;
    UI._codexPrewarmSignature = signature;
    const originalDomain = UI.codexDomain;
    const api = ctx.opts?.api;
    for (const domain of domains || Array.from(pages.values()).filter(page => page.capabilities?.includes('prewarm')).map(page => page.id)) {
      if (!domain || domain === originalDomain) continue;
      const page = pages.get(String(domain));
      if (!page || !isPageVisible(page, ctx)) continue;
      const codexCache = awLoreGetCodexCache(UI, domain, signature);
      awLoreWithCodexCache(codexCache, () => {
        awLoreCachedDomainCodex(api, domain);
        awLoreCachedDomainState(api, domain, null);
        awLoreCachedEvaluatedState(api, domain);
        if (typeof page.resolveContext === 'function') {
          try { page.resolveContext(ctx, getPageState(domain)); } catch (e) { /* ignore prewarm error */ }
        }
      });
    }
  }
  function renderActivePage(shell, extraOpts) {
    if (!shell) return;
    lastShell = shell;
    const prevInp = shell.searchInp || shell.searchInput;
    const inpDoc = prevInp && prevInp.ownerDocument;
    const hadSearchFocus = Boolean(prevInp && inpDoc && inpDoc.activeElement === prevInp);
    const savedSelStart = hadSearchFocus ? prevInp.selectionStart : null;
    const savedSelEnd = hadSearchFocus ? prevInp.selectionEnd : null;
    const savedSelDir = hadSearchFocus ? prevInp.selectionDirection : null;
    const domain = (liveCtx.UI && liveCtx.UI.codexDomain) || 'weather';
    let page = pages.get(domain);
    if (!page || !isPageVisible(page, liveCtx)) {
      const vis = getVisiblePages(liveCtx);
      page = vis[0] || null;
      if (page && liveCtx.UI) liveCtx.UI.codexDomain = page.id;
    }
    if (!page) {
      if (shell.bodyDiv) {
        shell.bodyDiv.innerHTML = '<div class="aw-note-muted" style="padding:16px">暂无可用图鉴页。</div>';
      }
      return;
    }

    const pageState = getPageState(page.id);
    const cacheSignature = awLoreCodexCacheSignature(liveCtx.UI);
    const codexCache = awLoreGetCodexCache(liveCtx.UI, page.id, cacheSignature);
    shell._awCodexRenderCache = codexCache;
    const renderExtra = Object.assign({}, extraOpts || {}, { codexCache });
    try {
      awLoreWithCodexCache(codexCache, () => {
        if (typeof page.render === 'function') {
          page.render(liveCtx, shell, pageState, renderExtra);
        } else if (page.units && typeof page.units === 'object') {
          renderDeclarativeUnitsPage(page, shell, pageState, renderExtra);
        } else if (shell.bodyDiv) {
          shell.bodyDiv.innerHTML = '<div class="aw-note-muted" style="padding:16px">该图鉴页未配置渲染器或 units。</div>';
        }
        bindLoreLinkButtons(shell);
        if (shell.bodyDiv?.setAttribute) shell.bodyDiv.setAttribute('data-aw-rendered-domain', page.id);
        shell.domain = page.id;
      });
      const UI = liveCtx.UI || {};
      const curInp = shell.searchInp || shell.searchInput;
      if (hadSearchFocus && curInp && !UI.codexDevOpen && !UI.codexCovenantOpen && page.id !== 'master' && shell.filtersDiv && shell.filtersDiv.style?.display !== 'none') {
        const curDoc = curInp.ownerDocument || inpDoc;
        if (curDoc && curDoc.activeElement !== curInp && typeof curInp.focus === 'function') {
          try { curInp.focus({ preventScroll: true }); } catch (e) { curInp.focus(); }
        }
        const composing = typeof shell.isComposing === 'function' ? shell.isComposing() : false;
        if (!composing && savedSelStart != null && savedSelEnd != null && typeof curInp.setSelectionRange === 'function') {
          const maxLen = String(curInp.value || '').length;
          const nextStart = Math.min(savedSelStart, maxLen);
          const nextEnd = Math.min(savedSelEnd, maxLen);
          if (curInp.selectionStart !== nextStart || curInp.selectionEnd !== nextEnd) {
            try { curInp.setSelectionRange(nextStart, nextEnd, savedSelDir || 'none'); } catch (e) { /* mock input */ }
          }
        }
      }
    } catch (err) {
      renderErrorBoundary(shell, page, err);
    }
  }

  const autoManifestPages = new Map();

  const manifestFactory = createManifestDomainPageFactory({
    liveCtx,
    UI: liveCtx.UI,
    opts: liveCtx.opts,
    clearPagePeek,
    resolveEntryPeekView
  });
  const createManifestCustomDomainPage = manifestFactory.createManifestCustomDomainPage;
  let manifestDomainSignature = null;
  function syncManifestPages() {
    const revision = liveCtx.UI?._codexDataRevision || 0;
    if (manifestDomainSignature === revision) return false;
    manifestDomainSignature = revision;
    const opts = liveCtx.opts || {};
    const doms = opts.api?.domains?.list?.() || [];
    const isAuthorable = domain => {
      if (domain?.capabilities?.includes('codex') || domain?.authoring) return true;
      try { return Boolean(opts.api?.authoring?.getDomainMeta?.(domain?.id)); } catch (e) { return false; }
    };
    const activeIds = new Set(doms
      .filter(d => d && typeof d.id === 'string' && isAuthorable(d))
      .map(d => d.id));
    let changed = false;
    for (const d of doms) {
      if (!activeIds.has(d.id) || AW_BUILTIN_PAGE_IDS.has(d.id)) continue;
      const spec = { ...createManifestCustomDomainPage(d), pageSource:'manifest' };
      const previous = autoManifestPages.get(d.id);
      if (previous && JSON.stringify(previous) === JSON.stringify(spec) && pages.has(d.id)) continue;
      autoManifestPages.set(d.id, spec);
      if (pages.get(d.id)?.pageSource === 'script') continue;
      registerPage(spec);
      changed = true;
    }
    for (const oldId of Array.from(autoManifestPages.keys())) {
      if (!activeIds.has(oldId)) {
        if (pages.get(oldId)?.pageSource === 'manifest') unregisterPage(oldId);
        autoManifestPages.delete(oldId);
        changed = true;
      }
    }
    if (changed && liveCtx.UI?.codexModal?._awShell?.syncTabs) {
      liveCtx.UI.codexModal._awShell.syncTabs(liveCtx);
    }
    return changed;
  }

  // Hydrate any globally registered custom pages
  for (const customPage of AW_GLOBAL_CUSTOM_CODEX_PAGES.values()) {
    registerPage(customPage);
  }

  function resetEphemeralPeeks() {
    resetAllCodexEphemeralPeeks(liveCtx.UI, pageStates);
  }

  function runLifecycleHook(hook, ...args) {
    for (const page of pages.values()) {
      if (typeof page[hook] === 'function') {
        try { page[hook](...args); } catch (e) { /* page cleanup is best-effort */ }
      }
    }
  }

  function activePageHasCapability(capability) {
    const page = pages.get(String(liveCtx.UI?.codexDomain || ''));
    return Boolean(page?.capabilities?.includes(capability));
  }

  function isDomainAuthorable(domainId) {
    const api = liveCtx.opts?.api;
    try { if (api?.authoring?.getDomainMeta?.(domainId)) return true; } catch (e) { /* try descriptors */ }
    return Boolean((api?.domains?.list?.() || []).find(domain => domain.id === domainId && domain.capabilities?.includes('studioEditor')));
  }

  const registry = {
    registerPage,
    unregisterPage,
    getPage,
    isDomainAuthorable,
    activePageHasCapability,
    getAllPages,
    syncPageStyles(doc) {
      for (const page of pages.values()) if (page.styleCss) styles.mount(page, doc);
    },
    getVisiblePages,
    getPageState,
    resetPageState,
    resetEphemeralPeeks,
    runLifecycleHook,
    pushSubview,
    popSubview,
    clearSubviews,
    getActiveSubview,
    handleSearchInput,
    openCodexForTerm,
    getExtraTokenItems,
    renderActivePage,
    prewarmDomainPages,
    renderUnitsPage(pageId, shell, pageState, extraOpts) {
      const page = pages.get(String(pageId || ''));
      if (!page || !page.units) return false;
      const state = pageState || getPageState(pageId);
      const cacheSignature = awLoreCodexCacheSignature(liveCtx.UI);
      const codexCache = awLoreGetCodexCache(liveCtx.UI, page.id, cacheSignature);
      shell._awCodexRenderCache = codexCache;
      awLoreWithCodexCache(codexCache, () => renderDeclarativeUnitsPage(page, shell, state,
        Object.assign({}, extraOpts || {}, { codexCache })));
      return true;
    },
    syncActiveShell,
    syncManifestPages,
    destroy() {
      for (const page of pages.values()) disposePageDefinition(page);
      pages.clear();
      pageStates.clear();
      if (awActiveCodexRegistryInstance === registry) {
        awActiveCodexRegistryInstance = null;
      }
      lastShell = null;
    }
  };

  awActiveCodexRegistryInstance = registry;
  return registry;
}

module.exports = {
  createCodexPageRegistry,
  registerGlobalCodexPage,
  unregisterGlobalCodexPage,
  getGlobalCustomCodexPages,
  resolveTermCrossLink,
  ensureCanonicalPageState,
  clearPagePeek,
  peekPageEntryFull,
  togglePageEntryTitlePeek,
  togglePageEntryFragmentPeek,
  setPageEntryImagePeek,
  resolveEntryPeekView,
  bindDeclarativePageRender
};
