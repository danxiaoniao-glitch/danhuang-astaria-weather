const { esc } = require('../host/domUtils');

function dirTreeDefaultItemHtml(item, idx, config) {
  const pickAttr = (item && item.pickAttrName) || (config && config.pickAttrName) || 'data-aw-dir-pick';
  const pickVal = item && item.pickAttrValue != null ? item.pickAttrValue : (item && item.id != null ? item.id : String(idx));
  const active = Boolean(item && item.active);
  const locked = Boolean(item && item.locked);
  const muted = Boolean(item && item.muted);
  const extraClass = item && item.extraClass ? ` ${item.extraClass}` : '';
  const cls = `aw-codex-item${active ? ' aw-codex-item--sel' : ''}${locked ? ' aw-codex-item--locked' : ''}${extraClass}`;
  const iconHtml = item && item.iconHtml ? item.iconHtml : '';
  const titleText = item && item.title != null ? item.title : '';
  const subtitleHtml = item && item.subtitle ? ` <span class="aw-note-muted">${esc(item.subtitle)}</span>` : '';
  const badgeHtml = item && item.badgeHtml ? `<span class="aw-codex-item-badge">${item.badgeHtml}</span>` : '';
  const mutedAttr = muted ? ' data-aw-dir-muted="1"' : '';
  const extraAttrs = item && item.extraAttrs ? ` ${String(item.extraAttrs).trim()}` : '';
  return `<button type="button" class="${cls}" ${pickAttr}="${esc(pickVal)}"${extraAttrs} aria-pressed="${active ? 'true' : 'false'}"${active ? ' aria-current="true"' : ''}${mutedAttr}>${iconHtml}<span class="aw-codex-item-main"><b>${esc(titleText)}</b>${subtitleHtml}</span>${badgeHtml}</button>`;
}

function dirTreeFindClosest(node, stopRoot, predicate) {
  let cur = node;
  while (cur && cur !== stopRoot) {
    if (predicate(cur)) return cur;
    cur = cur.parentNode || cur.parentElement || null;
  }
  return null;
}

function renderDirectoryTreeInnerHtml(config) {
  const cfg = config || {};
  const mode = cfg.mode === 'grouped-tree' ? 'grouped-tree' : 'flat';
  const items = Array.isArray(cfg.items) ? cfg.items : [];
  const headerSlotHtml = cfg.headerSlotHtml || '';
  const emptyText = cfg.emptyText != null ? cfg.emptyText : '当前筛选条件下暂无条目。';
  const resetActionHtml = cfg.resetActionHtml || '';
  const renderItem = typeof cfg.renderItemHtml === 'function'
    ? (item, idx) => cfg.renderItemHtml(item, idx)
    : (item, idx) => dirTreeDefaultItemHtml(item, idx, cfg);

  let bodyHtml = '';
  if (mode === 'grouped-tree' && Array.isArray(cfg.groups) && cfg.groups.length > 0) {
    let totalRendered = 0;
    const parts = [];
    cfg.groups.forEach(group => {
      const groupItems = Array.isArray(group.items)
        ? group.items
        : items.filter(it => it && it.groupId === group.id);
      const count = group.count != null ? group.count : groupItems.length;
      const collapsed = Boolean(group.collapsed);
      parts.push(
        `<button type="button" class="aw-dir-group-hdr" data-aw-dir-group="${esc(group.id)}" aria-expanded="${collapsed ? 'false' : 'true'}"><span>${collapsed ? '▸' : '▾'} ${esc(group.label)}</span><span class="aw-pill">${esc(count)}</span></button>`
      );
      if (!collapsed && groupItems.length > 0) {
        groupItems.forEach((it, idx) => {
          parts.push(renderItem(it, idx));
          totalRendered += 1;
        });
      }
    });
    if (totalRendered === 0 && items.length === 0 && cfg.groups.every(g => (g.count != null ? g.count : (Array.isArray(g.items) ? g.items.length : 0)) === 0)) {
      bodyHtml = `<div class="aw-empty" style="padding:22px 10px">${esc(emptyText)}${resetActionHtml}</div>`;
    } else {
      bodyHtml = parts.join('');
    }
  } else if (items.length === 0) {
    bodyHtml = `<div class="aw-empty" style="padding:22px 10px">${esc(emptyText)}${resetActionHtml}</div>`;
  } else {
    bodyHtml = items.map((item, idx) => renderItem(item, idx)).join('');
  }

  return `${headerSlotHtml}${bodyHtml}`;
}

function renderDirectoryTreeHtml(config) {
  const cfg = config || {};
  const listClass = cfg.listClass ? `aw-codex-list ${cfg.listClass}` : 'aw-codex-list';
  const listAttrs = cfg.listAttrs ? ` ${cfg.listAttrs}` : '';
  return `<div class="${listClass}"${listAttrs}>${renderDirectoryTreeInnerHtml(cfg)}</div>`;
}

function dirTreeDispatchSelection(listEl, cfg, btn, ev, pickAttr) {
  const id = btn.getAttribute(pickAttr);
  const pendingPick = String(id);
  listEl._awDirPendingPick = pendingPick;
  try {
    if (typeof cfg.onSelect === 'function') cfg.onSelect(id, btn, ev);
  } finally {
    if (listEl._awDirPendingPick === pendingPick) delete listEl._awDirPendingPick;
  }
}

function bindDirectoryTreeEvents(listEl, config) {
  if (!listEl) return null;
  const cfg = config || {};
  const pickAttr = cfg.pickAttrName || 'data-aw-dir-pick';
  const liveCfg = () => listEl._awDirCfg || cfg;
  listEl._awDirCfg = cfg;

  if (cfg.savedScrollTop != null && Number.isFinite(Number(cfg.savedScrollTop))) {
    const nextScrollTop = Math.max(0, Number(cfg.savedScrollTop));
    if (nextScrollTop > 0 && Number(listEl.scrollTop) !== nextScrollTop) listEl.scrollTop = nextScrollTop;
    else if (nextScrollTop === 0 && listEl._awHadNonzeroScroll) { listEl.scrollTop = 0; listEl._awHadNonzeroScroll = false; }
  }

  listEl.onclick = ev => {
    const target = ev && ev.target;
    if (!target) return;
    const activeCfg = liveCfg();
    if (typeof activeCfg.isLocked === 'function' && activeCfg.isLocked()) return;

    const groupBtn = dirTreeFindClosest(target, listEl, el => el.getAttribute && el.getAttribute('data-aw-dir-group') != null);
    if (groupBtn) {
      if (ev.stopPropagation) ev.stopPropagation();
      const gid = groupBtn.getAttribute('data-aw-dir-group');
      if (typeof activeCfg.onToggleGroup === 'function') activeCfg.onToggleGroup(gid, groupBtn, ev);
      return;
    }

    const resetBtn = dirTreeFindClosest(target, listEl, el => el.getAttribute && el.getAttribute('data-aw-dir-reset') != null);
    if (resetBtn) {
      if (ev.stopPropagation) ev.stopPropagation();
      if (typeof activeCfg.onReset === 'function') activeCfg.onReset(ev);
      return;
    }

    const itemBtn = dirTreeFindClosest(target, listEl, el => el.getAttribute && el.getAttribute(pickAttr) != null);
    if (itemBtn) {
      if (ev.stopPropagation) ev.stopPropagation();
      dirTreeDispatchSelection(listEl, activeCfg, itemBtn, ev, pickAttr);
    }
  };

  listEl.onkeydown = ev => {
    if (!ev || (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp')) return;
    const activeCfg = liveCfg();
    if (typeof activeCfg.isLocked === 'function' && activeCfg.isLocked()) return;
    const buttons = listEl.querySelectorAll ? Array.from(listEl.querySelectorAll(`[${pickAttr}]`)) : [];
    if (!buttons.length) return;
    let curIdx = buttons.findIndex(b => (b.classList && b.classList.contains('aw-codex-item--sel')) || (b.getAttribute && b.getAttribute('aria-pressed') === 'true'));
    if (curIdx < 0 && ev.target) {
      const hit = dirTreeFindClosest(ev.target, listEl, el => el.getAttribute && el.getAttribute(pickAttr) != null);
      curIdx = buttons.indexOf(hit);
    }
    const delta = ev.key === 'ArrowDown' ? 1 : -1;
    const nextIdx = curIdx < 0 ? 0 : Math.max(0, Math.min(buttons.length - 1, curIdx + delta));
    const nextBtn = buttons[nextIdx];
    if (!nextBtn) return;
    if (ev.preventDefault) ev.preventDefault();
    if (ev.stopPropagation) ev.stopPropagation();
    if (typeof nextBtn.focus === 'function') nextBtn.focus();
    dirTreeDispatchSelection(listEl, activeCfg, nextBtn, ev, pickAttr);
  };

  // Fallback for lightweight mock DOMs that dispatch directly on button.onclick without bubbling
  if (typeof listEl.querySelectorAll === 'function') {
    listEl.querySelectorAll(`[${pickAttr}]`).forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const activeCfg = liveCfg();
        if (typeof activeCfg.isLocked === 'function' && activeCfg.isLocked()) return;
        dirTreeDispatchSelection(listEl, activeCfg, btn, ev, pickAttr);
      };
    });
    listEl.querySelectorAll('[data-aw-dir-reset]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const activeCfg = liveCfg();
        if (typeof activeCfg.isLocked === 'function' && activeCfg.isLocked()) return;
        if (typeof activeCfg.onReset === 'function') activeCfg.onReset(ev);
      };
    });
  }

  return listEl;
}

function dirTreeShapePart(value) {
  if (value == null) return '0:';
  const text = String(value);
  return `${text.length}:${text}`;
}

function dirTreeItemShape(item) {
  if (!item) return '0:';
  return [
    item.id, item.pickAttrValue, item.title, item.subtitle, item.badgeHtml,
    item.iconHtml, item.extraClass, item.extraAttrs, item.locked, item.muted, item.groupId
  ].map(dirTreeShapePart).join('|');
}

function dirTreeConfigShape(cfg) {
  const parts = [
    cfg.mode, cfg.headerSlotHtml, cfg.emptyText, cfg.resetActionHtml,
    cfg.listClass, cfg.listAttrs, cfg.pickAttrName
  ].map(dirTreeShapePart);
  (Array.isArray(cfg.items) ? cfg.items : []).forEach(item => parts.push(dirTreeItemShape(item)));
  (Array.isArray(cfg.groups) ? cfg.groups : []).forEach(group => {
    parts.push(dirTreeShapePart(group.id), dirTreeShapePart(group.label), dirTreeShapePart(group.count), dirTreeShapePart(group.collapsed));
    (Array.isArray(group.items) ? group.items : []).forEach(item => parts.push(dirTreeItemShape(item)));
  });
  return parts.join('|');
}

function dirTreeSelectedPick(cfg) {
  const items = Array.isArray(cfg.items) ? cfg.items : [];
  for (const item of items) {
    if (item && item.active) return String(item.pickAttrValue != null ? item.pickAttrValue : (item.id != null ? item.id : ''));
  }
  for (const group of (Array.isArray(cfg.groups) ? cfg.groups : [])) {
    for (const item of (Array.isArray(group.items) ? group.items : [])) {
      if (item && item.active) return String(item.pickAttrValue != null ? item.pickAttrValue : (item.id != null ? item.id : ''));
    }
  }
  return '';
}

function dirTreePickSelector(pickAttr, pickValue) {
  const escaped = String(pickValue).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `[${pickAttr}="${escaped}"]`;
}

function dirTreePatchSelectionOnly(listEl, cfg) {
  const pickAttr = cfg.pickAttrName || 'data-aw-dir-pick';
  const previousPick = listEl._awDirSelectedPick || '';
  const nextPick = listEl._awDirPendingPick != null
    ? String(listEl._awDirPendingPick)
    : dirTreeSelectedPick(cfg);
  delete listEl._awDirPendingPick;
  if (previousPick === nextPick) return;

  const previousBtn = previousPick && typeof listEl.querySelector === 'function'
    ? listEl.querySelector(dirTreePickSelector(pickAttr, previousPick))
    : null;
  const nextBtn = nextPick && typeof listEl.querySelector === 'function'
    ? listEl.querySelector(dirTreePickSelector(pickAttr, nextPick))
    : null;
  const setActive = (btn, active) => {
    if (!btn) return;
    if (btn.classList && typeof btn.classList.toggle === 'function') btn.classList.toggle('aw-codex-item--sel', active);
    else if (active && btn.classList && typeof btn.classList.add === 'function') btn.classList.add('aw-codex-item--sel');
    else if (!active && btn.classList && typeof btn.classList.remove === 'function') btn.classList.remove('aw-codex-item--sel');
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (active) btn.setAttribute('aria-current', 'true');
    else if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-current');
  };
  setActive(previousBtn, false);
  setActive(nextBtn, true);
  listEl._awDirSelectedPick = nextPick;
}

function mountOrUpdateDirectoryTree(containerEl, config) {
  if (!containerEl) return null;
  const cfg = config || {};
  const clsStr = String(containerEl.className || (containerEl.getAttribute && containerEl.getAttribute('class')) || '');
  const isSelfList = Boolean((containerEl.classList && containerEl.classList.contains('aw-codex-list')) || /\baw-codex-list\b/.test(clsStr));
  const oldListEl = isSelfList
    ? containerEl
    : (containerEl.querySelector ? containerEl.querySelector('.aw-codex-list') : null);

  const hasExplicitScroll = cfg.savedScrollTop != null && Number.isFinite(Number(cfg.savedScrollTop));
  const liveScroll = oldListEl && Number(oldListEl.scrollTop) > 0 ? Number(oldListEl.scrollTop) : 0;
  const cachedScroll = Number(containerEl._awLastListScrollTop) > 0 ? Number(containerEl._awLastListScrollTop) : 0;
  const targetScroll = hasExplicitScroll
    ? Math.max(0, Number(cfg.savedScrollTop))
    : (cfg.preserveScroll !== false ? (liveScroll || cachedScroll) : 0);

  const nextShape = dirTreeConfigShape(cfg);
  const canPatchSelectionOnly = Boolean(
    isSelfList &&
    oldListEl &&
    !cfg.renderItemHtml &&
    oldListEl._awLastDirDefaultRenderer === true &&
    oldListEl._awLastDirShape === nextShape &&
    typeof oldListEl.querySelectorAll === 'function'
  );

  let newListEl;
  if (canPatchSelectionOnly) {
    oldListEl._awDirPatchCount = (Number(oldListEl._awDirPatchCount) || 0) + 1;
    oldListEl._awDirCfg = Object.assign({}, cfg, { savedScrollTop: targetScroll });
    dirTreePatchSelectionOnly(oldListEl, cfg);
    newListEl = oldListEl;
  } else if (isSelfList) {
    containerEl.innerHTML = renderDirectoryTreeInnerHtml(cfg);
    newListEl = containerEl;
  } else {
    containerEl.innerHTML = renderDirectoryTreeHtml(cfg);
    newListEl = (containerEl.querySelector ? containerEl.querySelector('.aw-codex-list') : null) || containerEl;
  }

  newListEl._awLastDirShape = nextShape;
  newListEl._awLastDirDefaultRenderer = !cfg.renderItemHtml;
  if (!canPatchSelectionOnly) newListEl._awDirSelectedPick = dirTreeSelectedPick(cfg);
  containerEl._awLastListScrollTop = targetScroll;
  const bound = canPatchSelectionOnly
    ? newListEl
    : bindDirectoryTreeEvents(newListEl, Object.assign({}, cfg, { savedScrollTop: targetScroll }));
  if (targetScroll > 0 && Number(newListEl.scrollTop) !== targetScroll) newListEl.scrollTop = targetScroll;
  else if (targetScroll === 0 && newListEl._awHadNonzeroScroll) { newListEl.scrollTop = 0; newListEl._awHadNonzeroScroll = false; }

  if (typeof newListEl.addEventListener === 'function' && !newListEl._awScrollTracked) {
    newListEl._awScrollTracked = true;
    newListEl.addEventListener('scroll', () => {
      containerEl._awLastListScrollTop = newListEl.scrollTop;
      newListEl._awHadNonzeroScroll = newListEl.scrollTop > 0;
    }, { passive: true });
  }

  return bound;
}

function createDirectoryTreeUnit(defaultConfig) {
  const collapsedSet = new Set();
  const baseCfg = defaultConfig || {};

  function mergeGroups(cfg) {
    if (!Array.isArray(cfg.groups)) return cfg;
    return Object.assign({}, cfg, {
      groups: cfg.groups.map(g => (
        g.collapsed != null ? g : Object.assign({}, g, { collapsed: collapsedSet.has(g.id) })
      ))
    });
  }

  return {
    collapsedGroups: collapsedSet,
    toggleGroup(groupId) {
      if (collapsedSet.has(groupId)) collapsedSet.delete(groupId);
      else collapsedSet.add(groupId);
      return collapsedSet.has(groupId);
    },
    renderHtml(cfg) {
      return renderDirectoryTreeHtml(mergeGroups(Object.assign({}, baseCfg, cfg || {})));
    },
    mount(containerEl, cfg) {
      const merged = mergeGroups(Object.assign({}, baseCfg, cfg || {}));
      const userToggle = merged.onToggleGroup;
      merged.onToggleGroup = (gid, btn, ev) => {
        if (collapsedSet.has(gid)) collapsedSet.delete(gid);
        else collapsedSet.add(gid);
        if (typeof userToggle === 'function') userToggle(gid, btn, ev);
      };
      return mountOrUpdateDirectoryTree(containerEl, merged);
    }
  };
}

function updateCodexReaderSelection(shell, dirCfg, entryKey, readerHtml) {
  const bodyDiv = shell && shell.bodyDiv;
  if (!bodyDiv) return { listEl: null, readerEl: null };
  const listEl = bodyDiv.querySelector ? bodyDiv.querySelector('.aw-codex-list') : null;
  const readerEl = bodyDiv.querySelector ? bodyDiv.querySelector('.aw-codex-reader') : null;
  if (!readerEl) return { listEl, readerEl };
  const previousPick = String(readerEl._awLastEntryKey || '');
  const nextPick = String(entryKey || '');
  const nextHtml = readerHtml || '';
  if (readerEl._awLastReaderHtml !== nextHtml) readerEl.innerHTML = nextHtml;
  readerEl._awLastReaderHtml = nextHtml;
  readerEl._awLastEntryKey = nextPick;
  readerEl.scrollTop = 0;
  const pickAttr = dirCfg && dirCfg.pickAttrName || 'data-aw-dir-pick';
  if (listEl && typeof listEl.querySelectorAll === 'function' && previousPick !== nextPick) {
    const findPick = value => {
      if (!value) return null;
      const escaped = String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      return listEl.querySelector(`[${pickAttr}="${escaped}"]`);
    };
    const setActive = (btn, active) => {
      if (!btn) return;
      if (btn.classList && typeof btn.classList.toggle === 'function') btn.classList.toggle('aw-codex-item--sel', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) btn.setAttribute('aria-current', 'true');
      else if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-current');
    };
    setActive(findPick(previousPick), false);
    setActive(findPick(nextPick), true);
  }
  return { listEl, readerEl };
}

function mountWorkbenchSplitPanes(shell, ctx, spec) {
  const bodyDiv = shell && shell.bodyDiv;
  if (!bodyDiv) return { listEl: null, readerEl: null };
  const s = spec || {};
  const UI = (ctx && ctx.UI) || {};
  const doc = bodyDiv.ownerDocument || UI.doc;
  const theme = String(s.theme || UI.codexTheme || 'journal');
  const dirCfg = Object.assign({}, s.dirCfg || {});
  const listClassSelector = s.listSelector || '.aw-codex-list';
  const readerClassSelector = s.readerSelector || '.aw-codex-reader';
  const readerExtra = s.readerClass ? ` ${s.readerClass}` : '';
  const readerFullClass = `aw-codex-reader${readerExtra} aw-codex-reader--${theme}`;
  const canReuseSplitPanes = typeof bodyDiv.cloneNode === 'function';
  const existingListEl = bodyDiv.querySelector ? (bodyDiv.querySelector('.aw-codex-list') || bodyDiv.querySelector(listClassSelector)) : null;
  const existingReaderEl = bodyDiv.querySelector ? (bodyDiv.querySelector('.aw-codex-reader') || bodyDiv.querySelector(readerClassSelector)) : null;

  const prevListScroll = existingListEl
    ? (Number(existingListEl.scrollTop) || Number(existingListEl._awLastListScrollTop) || 0)
    : 0;
  const prevReaderScroll = existingReaderEl ? (Number(existingReaderEl.scrollTop) || 0) : 0;
  if (dirCfg.savedScrollTop == null) {
    dirCfg.savedScrollTop = s.keepListScroll !== false ? prevListScroll : 0;
  }

  const entryKey = String(s.entryKey || dirCfg.selectedId || dirCfg.activeId || (dirCfg.items || []).find(it => it && it.active)?.id || '');
  const keepReaderScroll = s.keepReaderScroll != null ? s.keepReaderScroll : !entryKey || existingReaderEl?._awLastEntryKey === entryKey;
  bodyDiv.setAttribute('class', 'aw-codex-body');
  if (
    canReuseSplitPanes &&
    existingListEl &&
    existingReaderEl &&
    existingListEl.parentElement === bodyDiv &&
    existingReaderEl.parentElement === bodyDiv
  ) {
    existingListEl.setAttribute('class', dirCfg.listClass ? `aw-codex-list ${dirCfg.listClass}` : 'aw-codex-list');
    mountOrUpdateDirectoryTree(existingListEl, dirCfg);
    existingReaderEl.setAttribute('class', readerFullClass);
    const nextHtml = s.readerHtml || '';
    if (existingReaderEl._awLastReaderHtml !== nextHtml) existingReaderEl.innerHTML = nextHtml;
    existingReaderEl._awLastReaderHtml = nextHtml;
    if (existingReaderEl._awLastEntryKey !== entryKey || keepReaderScroll) existingReaderEl.scrollTop = keepReaderScroll ? prevReaderScroll : 0;
    existingReaderEl._awLastEntryKey = entryKey;
    return { listEl: existingListEl, readerEl: existingReaderEl };
  }
  if (canReuseSplitPanes && doc && typeof doc.createElement === 'function') {
    bodyDiv.innerHTML = '';
    const listNode = doc.createElement('div');
    listNode.setAttribute('class', dirCfg.listClass ? `aw-codex-list ${dirCfg.listClass}` : 'aw-codex-list');
    if (Array.isArray(s.listAttrs)) {
      s.listAttrs.forEach(([k, v]) => listNode.setAttribute(k, v));
    } else if (s.listDataAttr) {
      listNode.setAttribute(s.listDataAttr, '1');
    }
    const readerNode = doc.createElement('div');
    readerNode.setAttribute('class', readerFullClass);
    readerNode.innerHTML = s.readerHtml || '';
    readerNode._awLastReaderHtml = s.readerHtml || '';
    readerNode._awLastEntryKey = entryKey;
    bodyDiv.appendChild(listNode);
    bodyDiv.appendChild(readerNode);
    mountOrUpdateDirectoryTree(listNode, dirCfg);
    if (keepReaderScroll && prevReaderScroll) readerNode.scrollTop = prevReaderScroll;
    return { listEl: listNode, readerEl: readerNode };
  }
  bodyDiv.innerHTML = `${renderDirectoryTreeHtml(dirCfg)}<div class="${esc(readerFullClass)}">${s.readerHtml || ''}</div>`;
  const fallbackList = (bodyDiv.querySelector && bodyDiv.querySelector(listClassSelector)) || bodyDiv;
  bindDirectoryTreeEvents(fallbackList, dirCfg);
  const fallbackReader = (bodyDiv.querySelector && bodyDiv.querySelector(readerClassSelector)) || bodyDiv;
  fallbackReader._awLastReaderHtml = s.readerHtml || '';
  fallbackReader._awLastEntryKey = entryKey;
  if (keepReaderScroll && prevReaderScroll && fallbackReader) fallbackReader.scrollTop = prevReaderScroll;
  return { listEl: fallbackList, readerEl: fallbackReader };
}

module.exports = {
  renderDirectoryTreeHtml,
  updateCodexReaderSelection,
  mountOrUpdateDirectoryTree,
  mountWorkbenchSplitPanes,
  createDirectoryTreeUnit
};
