const { esc } = require('../host/domUtils');
const { mountOrUpdateDirectoryTree } = require('../units/directoryTreeUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  renderDeclarativeFiltersHtml,
  bindDeclarativeFiltersEvents
} = require('../units/filterToolbarUnit');
const { formatLoreSections } = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');

const AW_GLOBAL_CUSTOM_CODEX_PAGES = new Map();
let awActiveCodexRegistryInstance = null;

function registerGlobalCodexPage(pageDef) {
  if (!pageDef || !pageDef.id) return false;
  const id = String(pageDef.id);
  const normalized = Object.assign({}, pageDef, { id });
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

function createCodexPageRegistry(ctx) {
  const liveCtx = ctx || {};
  const pages = new Map();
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
    return pages.get(String(pageId || '')) || null;
  }

  function getPageState(pageId) {
    const id = String(pageId || '');
    if (!pageStates.has(id)) {
      const page = pages.get(id);
      const initial = page && typeof page.initialState === 'function'
        ? page.initialState(liveCtx)
        : { search: '', selectedId: '', filterValues: {}, collapsedGroups: [] };
      pageStates.set(id, initial || { search: '', selectedId: '' });
    }
    return pageStates.get(id);
  }

  function resetPageState(pageId) {
    pageStates.delete(String(pageId || ''));
  }

  function registerPage(pageDef) {
    if (!pageDef || !pageDef.id) return false;
    const id = String(pageDef.id);
    pages.set(id, Object.assign({ order: 50 }, pageDef, { id }));
    return true;
  }

  function unregisterPage(pageId) {
    const id = String(pageId || '');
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
    if (liveCtx.UI) {
      if (domain === 'creature' && liveCtx.UI.creatureCodex) {
        liveCtx.UI.creatureCodex.search = text;
      } else if (domain === 'weather') {
        liveCtx.UI.codexSearch = text;
      }
    }
    requestRender(true);
  }

  function openCodexForTerm(termName, domain) {
    if (typeof liveCtx.closeOtherPanels === 'function') {
      liveCtx.closeOtherPanels('codex');
    }
    const name = String(termName || '');
    const reqDomain = domain ? String(domain) : '';
    let targetDomain = 'weather';
    if (reqDomain && pages.has(reqDomain) && isPageVisible(pages.get(reqDomain), liveCtx)) {
      targetDomain = reqDomain;
    } else if (!pages.has('weather')) {
      const vis = getVisiblePages(liveCtx);
      if (vis[0]) targetDomain = vis[0].id;
    }

    clearSubviews();
    if (liveCtx.UI) {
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

    if (typeof liveCtx.renderAll === 'function') {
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

  function renderErrorBoundary(shell, page, err) {
    const pageName = (page && (page.label || page.title || page.id)) || '未知页面';
    const errMsg = err && err.message ? err.message : String(err || '未知渲染错误');

    if (shell.headDiv) {
      shell.headDiv._awKey = null;
      shell.headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">${esc(pageName)}</span> <span class="aw-tag-pill">渲染异常</span></div>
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
          clearSubviews();
          if (liveCtx.UI) liveCtx.UI.codexDomain = 'weather';
          requestRender(true);
        };
      }
    }
  }

  function renderDeclarativeUnitsPage(page, shell, pageState) {
    const units = page.units || {};
    const derived = typeof page.resolveContext === 'function'
      ? (page.resolveContext(liveCtx, pageState) || {})
      : {};
    const resolveSpec = spec => (typeof spec === 'function' ? spec(derived, pageState, liveCtx) : spec);
    const theme = (liveCtx.UI && liveCtx.UI.codexTheme) || 'journal';
    const doc = (liveCtx.UI && liveCtx.UI.doc) || (shell.bodyDiv && shell.bodyDiv.ownerDocument);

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
      updateWorkbenchShellHeader(shell, {
        ctx: liveCtx,
        domainId: page.id,
        force: true,
        sharedActions: true,
        titleHtml: `<div class="aw-card-title">${esc(title)}${subtitle ? ` <span class="aw-note-muted">${esc(subtitle)}</span>` : ''}${badgesHtml ? ` ${badgesHtml}` : ''}</div>`,
        pageActionsHtml: actionsHtml,
        onClose: closeModal,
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
    }

    if (renderStudioSubviewIfActive(shell, liveCtx)) {
      return;
    }

    // 2. Filters
    const fltSpec = resolveSpec(units.filters);
    if (fltSpec === false || fltSpec === null) {
      if (shell.filtersDiv) shell.filtersDiv.style.display = 'none';
    } else {
      if (shell.filtersDiv) shell.filtersDiv.style.display = 'flex';
      const controls = Array.isArray(fltSpec)
        ? fltSpec
        : (fltSpec && Array.isArray(fltSpec.controls) ? fltSpec.controls : []);
      if (shell.filterBtnsSpan) {
        shell.filterBtnsSpan._awKey = null;
        shell.filterBtnsSpan.innerHTML = renderDeclarativeFiltersHtml(controls);
        bindDeclarativeFiltersEvents(shell.filterBtnsSpan, {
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
        });
      }
      if (shell.searchInp) {
        const ph = (fltSpec && fltSpec.searchPlaceholder) || `搜${page.label || page.title || '条目'}/关键词…`;
        shell.searchInp.setAttribute('placeholder', ph);
        const composing = typeof shell.isComposing === 'function' ? shell.isComposing() : false;
        const curSearch = String(pageState.search || '');
        if (!composing && shell.searchInp.value !== curSearch) {
          shell.searchInp.value = curSearch;
        }
      }
    }

    // 3. Body: Directory + Reader
    shell.bodyDiv.setAttribute('class', 'aw-codex-body');
    const prevListEl = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-codex-list') : null;
    const prevScroll = prevListEl ? (prevListEl.scrollTop || 0) : 0;

    const dirSpec = resolveSpec(units.directory) || {};
    const rawItems = Array.isArray(dirSpec.items) ? dirSpec.items : [];
    const allGroupItems = [];
    if (Array.isArray(dirSpec.groups)) {
      dirSpec.groups.forEach(g => {
        if (Array.isArray(g.items)) g.items.forEach(it => allGroupItems.push(it));
      });
    }
    const candidateItems = rawItems.length ? rawItems : allGroupItems;
    if (!pageState.selectedId && candidateItems.length) {
      pageState.selectedId = candidateItems[0].id != null ? String(candidateItems[0].id) : '';
    }
    if (!Array.isArray(pageState.collapsedGroups)) pageState.collapsedGroups = [];
    const collapsedSet = new Set(pageState.collapsedGroups);

    const decorateItem = it => (
      it && it.active != null
        ? it
        : Object.assign({}, it, { active: String(it && it.id) === String(pageState.selectedId) })
    );
    const dirConfig = Object.assign({}, dirSpec, {
      savedScrollTop: prevScroll,
      items: rawItems.map(decorateItem),
      groups: Array.isArray(dirSpec.groups)
        ? dirSpec.groups.map(g => Object.assign({}, g, {
          collapsed: g.collapsed != null ? g.collapsed : collapsedSet.has(String(g.id)),
          items: Array.isArray(g.items) ? g.items.map(decorateItem) : undefined
        }))
        : undefined,
      onSelect: (id, btn, ev) => {
        pageState.selectedId = String(id || '');
        if (typeof dirSpec.onSelect === 'function') {
          dirSpec.onSelect(pageState.selectedId, pageState, liveCtx, btn, ev);
        }
        requestRender(true);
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
      }
    });

    // Re-evaluate reader units after auto-selecting default item
    const ndimSpec = units.ndimView ? resolveSpec(units.ndimView) : null;
    const policySpec = units.poolPolicy ? resolveSpec(units.poolPolicy) : null;
    const articleSpec = units.article ? resolveSpec(units.article) : null;

    let readerHtml = '';
    const editBtnHtml = pageState.selectedId
      ? renderEditEntryBtnHtml(liveCtx, { domain: page.id, entryId: pageState.selectedId })
      : '';
    if (articleSpec && typeof articleSpec === 'object' && articleSpec.title) {
      readerHtml += `<div class="aw-card-head" style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap"><div class="aw-card-title">${esc(articleSpec.title)}${articleSpec.badge ? ` <span class="aw-tag-pill">${esc(articleSpec.badge)}</span>` : ''}</div>${editBtnHtml}</div>`;
    } else if (editBtnHtml) {
      readerHtml += `<div style="display:flex;justify-content:flex-end;margin-bottom:4px">${editBtnHtml}</div>`;
    }
    if (policySpec) {
      readerHtml += `<div class="aw-chip-row" style="margin:6px 0">${renderSegmentedPolicyHtml(policySpec)}</div>`;
    }
    if (ndimSpec) {
      readerHtml += renderNDimViewHtml(Object.assign({ theme }, ndimSpec));
    }
    if (typeof articleSpec === 'string') {
      readerHtml += articleSpec;
    } else if (articleSpec && typeof articleSpec === 'object') {
      if (typeof articleSpec.html === 'string') {
        readerHtml += articleSpec.html;
      } else {
        readerHtml += formatLoreSections(
          articleSpec.content || '',
          articleSpec.name || articleSpec.title || '',
          articleSpec.summary || '',
          articleSpec.theme || theme
        );
      }
    }
    if (!readerHtml) {
      readerHtml = '<div class="aw-note-muted">点击左侧条目查看详情。</div>';
    }

    shell.bodyDiv.innerHTML = '';
    const listSlot = doc.createElement('div');
    listSlot.style.display = 'contents';
    const readerDiv = doc.createElement('div');
    readerDiv.setAttribute('class', `aw-codex-reader aw-codex-reader--${esc(theme)}`);
    readerDiv.innerHTML = readerHtml;
    shell.bodyDiv.appendChild(listSlot);
    shell.bodyDiv.appendChild(readerDiv);

    mountOrUpdateDirectoryTree(listSlot, dirConfig);
    if (pageState.selectedId) {
      bindDetailEditEntryAction(readerDiv, liveCtx, {
        domain: page.id,
        entryId: pageState.selectedId,
        onRender: requestRender
      });
    }

    if (policySpec) {
      bindSegmentedPolicyEvents(readerDiv, {
        modeAttr: policySpec.modeAttr,
        muteAttr: policySpec.muteAttr,
        downAttr: policySpec.downAttr,
        normalAttr: policySpec.normalAttr,
        upAttr: policySpec.upAttr,
        onModeChange: (mode, val, btn, ev) => {
          if (typeof policySpec.onModeChange === 'function') {
            policySpec.onModeChange(mode, val, pageState, liveCtx, btn, ev);
            requestRender(true);
          }
        },
        onMuteToggle: (btn, ev) => {
          if (typeof policySpec.onMuteToggle === 'function') {
            policySpec.onMuteToggle(pageState, liveCtx, btn, ev);
            requestRender(true);
          }
        }
      });
    }
  }

  function renderActivePage(shell, extraOpts) {
    if (!shell) return;
    lastShell = shell;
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
    try {
      if (typeof page.render === 'function') {
        page.render(liveCtx, shell, pageState, extraOpts || {});
      } else if (page.units && typeof page.units === 'object') {
        renderDeclarativeUnitsPage(page, shell, pageState);
      } else if (shell.bodyDiv) {
        shell.bodyDiv.innerHTML = '<div class="aw-note-muted" style="padding:16px">该图鉴页未配置渲染器或 units。</div>';
      }
    } catch (err) {
      renderErrorBoundary(shell, page, err);
    }
  }

  // Hydrate any globally registered custom pages
  for (const customPage of AW_GLOBAL_CUSTOM_CODEX_PAGES.values()) {
    registerPage(customPage);
  }

  const registry = {
    registerPage,
    unregisterPage,
    getPage,
    getAllPages,
    getVisiblePages,
    getPageState,
    resetPageState,
    pushSubview,
    popSubview,
    clearSubviews,
    getActiveSubview,
    handleSearchInput,
    openCodexForTerm,
    getExtraTokenItems,
    renderActivePage,
    syncActiveShell,
    destroy() {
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
  getGlobalCustomCodexPages
};
