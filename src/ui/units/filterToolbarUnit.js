const { esc } = require('../host/domUtils');
const { buildCodexSortControlSpec, normalizeCodexSortMode } = require('./directorySortUnit');

function renderSegmentedPolicyHtml(cfg) {
  const c = cfg || {};
  const mode = c.mode === 'down' || c.mode === 'up' ? c.mode : 'normal';
  const muted = Boolean(c.muted);
  const modeAttr = c.modeAttr || 'data-aw-policy-mode';
  const muteAttr = c.muteAttr || 'data-aw-policy-mute';
  const allowDown = c.allowDown !== false;
  const allowNormal = c.allowNormal !== false;
  const allowUp = c.allowUp !== false;
  const allowMute = c.allowMute !== false;
  const ariaAttr = c.ariaLabel ? ` aria-label="${esc(c.ariaLabel)}"` : '';

  const entryVal = c.entryValue != null ? esc(c.entryValue) : null;
  const downAttrStr = (c.downAttr ? `${c.downAttr}="${entryVal != null ? entryVal : 'down'}"` : `${modeAttr}="down"`) + ' data-aw-pool-mode="down"';
  const normAttrStr = (c.normalAttr ? `${c.normalAttr}="${entryVal != null ? entryVal : 'normal'}"` : `${modeAttr}="normal"`) + ' data-aw-pool-mode="normal"';
  const upAttrStr = (c.upAttr ? `${c.upAttr}="${entryVal != null ? entryVal : 'up'}"` : `${modeAttr}="up"`) + ' data-aw-pool-mode="up"';
  const muteAttrStr = (c.muteAttr ? `${muteAttr}="${entryVal != null ? entryVal : 'mute'}"` : `${modeAttr}="mute"`) + ` data-aw-pool-mute="${entryVal != null ? entryVal : '1'}"`;

  const isDownOn = mode === 'down' && (!c.exclusiveWithMute || !muted);
  const isNormOn = mode === 'normal' && (!c.exclusiveWithMute || !muted);
  const isUpOn = mode === 'up' && (!c.exclusiveWithMute || !muted);

  const downTitle = c.downTitle ? ` title="${esc(c.downTitle)}"` : '';
  const normTitle = c.normalTitle ? ` title="${esc(c.normalTitle)}"` : '';
  const upTitle = c.upTitle ? ` title="${esc(c.upTitle)}"` : '';
  const muteTitle = c.muteTitle ? ` title="${esc(c.muteTitle)}"` : '';

  let segs = '';
  if (allowDown) {
    segs += `<button type="button" class="aw-seg-btn${isDownOn ? ' aw-seg-btn--on' : ''}" ${downAttrStr} aria-pressed="${isDownOn ? 'true' : 'false'}"${downTitle}>降权</button>`;
  }
  if (allowNormal) {
    segs += `<button type="button" class="aw-seg-btn${isNormOn ? ' aw-seg-btn--on' : ''}" ${normAttrStr} aria-pressed="${isNormOn ? 'true' : 'false'}"${normTitle}>常态</button>`;
  }
  if (allowUp) {
    segs += `<button type="button" class="aw-seg-btn${isUpOn ? ' aw-seg-btn--on' : ''}" ${upAttrStr} aria-pressed="${isUpOn ? 'true' : 'false'}"${upTitle}>增权</button>`;
  }

  let muteHtml = '';
  if (allowMute) {
    muteHtml = `<button type="button" class="aw-seg-btn aw-weight-mute-btn${muted ? ' aw-seg-btn--mute-on' : ''}" ${muteAttrStr} aria-pressed="${muted ? 'true' : 'false'}"${muteTitle}>${muted ? '已退' : '暂退'}</button>`;
  }

  const extraHtml = c.extraHtml || '';
  const div1 = segs && muteHtml ? '<span class="aw-seg-div"></span>' : '';
  const div2 = (segs || muteHtml) && extraHtml ? '<span class="aw-seg-div"></span>' : '';

  return `<span class="aw-weight-seg aw-weight-ctrl-bar" data-aw-weight-ctrl="1"${ariaAttr}>${segs}${div1}${muteHtml}${div2}${extraHtml}</span>`;
}

function bindSegmentedPolicyEvents(rootEl, cfg) {
  if (!rootEl || !rootEl.querySelectorAll) return;
  const c = cfg || {};
  const modeAttr = c.modeAttr || 'data-aw-policy-mode';
  const muteAttr = c.muteAttr || 'data-aw-policy-mute';
  const isLocked = typeof c.isLocked === 'function' ? c.isLocked : () => false;

  if (c.downAttr || c.normalAttr || c.upAttr) {
    const wireSingle = (attrName, modeId) => {
      if (!attrName) return;
      const btn = rootEl.querySelector(`[${attrName}]`);
      if (!btn) return;
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked()) return;
        if (typeof c.onModeChange === 'function') c.onModeChange(modeId, btn.getAttribute(attrName), btn, ev);
      };
    };
    wireSingle(c.downAttr, 'down');
    wireSingle(c.normalAttr, 'normal');
    wireSingle(c.upAttr, 'up');
  } else {
    const seenBtns = new Set();
    for (const sel of [`[${modeAttr}]`, '[data-aw-pool-mode]']) {
      for (const btn of rootEl.querySelectorAll(sel) || []) {
        if (!btn || seenBtns.has(btn)) continue;
        seenBtns.add(btn);
        btn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (isLocked()) return;
          const val = btn.getAttribute(modeAttr) || btn.getAttribute('data-aw-pool-mode');
          if (val === 'mute') {
            if (typeof c.onMuteToggle === 'function') c.onMuteToggle(btn, ev);
          } else if (typeof c.onModeChange === 'function') {
            c.onModeChange(val, val, btn, ev);
          }
        };
      }
    }
  }

  if (muteAttr && muteAttr !== modeAttr) {
    const muteBtn = rootEl.querySelector(`[${muteAttr}]`) || rootEl.querySelector('[data-aw-pool-mute]');
    if (muteBtn) {
      muteBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked()) return;
        if (typeof c.onMuteToggle === 'function') c.onMuteToggle(muteBtn, ev);
      };
    }
  }
}

function renderDeclarativeFiltersInner(controls, actionBucket) {
  if (!Array.isArray(controls) || !controls.length) return '';
  return controls.map(ctrl => {
    if (!ctrl) return '';
    if (ctrl.type === 'raw') return ctrl.html || '';
    if (ctrl.type === 'row') {
      const cls = ctrl.className ? ` ${ctrl.className}` : '';
      const attrs = ctrl.attrs ? ` ${ctrl.attrs}` : '';
      return `<div class="aw-filter-row${cls}"${attrs}>${renderDeclarativeFiltersInner(ctrl.controls || [], actionBucket)}</div>`;
    }
    if (ctrl.type === 'sort') {
      const sortCtrl = buildCodexSortControlSpec(ctrl);
      const sortHtml = renderDeclarativeFiltersInner([Object.assign({}, sortCtrl, { label: ctrl.hideLabel ? '' : sortCtrl.label, ariaLabel: ctrl.ariaLabel || sortCtrl.label || '排序' })], actionBucket);
      return sortHtml;
    }
    if (ctrl.type === 'select') {
      const attrName = ctrl.attrName || 'data-aw-filter-select';
      const optsHtml = (Array.isArray(ctrl.options) ? ctrl.options : []).map(([val, text]) =>
        `<option value="${esc(val)}"${String(ctrl.value) === String(val) ? ' selected' : ''}>${esc(text)}</option>`
      ).join('');
      const aria = ctrl.ariaLabel || ctrl.label || '';
      const selectHtml = `<select class="aw-chip" ${attrName}="${esc(ctrl.key || ctrl.id || '')}" aria-label="${esc(aria)}">${optsHtml}</select>`;
      return ctrl.label && !ctrl.hideLabel ? `<label class="aw-filter-select-lbl">${esc(ctrl.label)} ${selectHtml}</label>` : selectHtml;
    }
    if (ctrl.type === 'drawer') {
      if (!ctrl.open) return '';
      const attrName = ctrl.attrName || 'data-aw-cx-drawer';
      return `<div class="aw-codex-subdrawer" ${attrName}="${esc(ctrl.id || '')}">${renderDeclarativeFiltersInner(ctrl.controls || [], actionBucket)}</div>`;
    }
    const attrName = ctrl.attrName || (ctrl.type === 'drawer-toggle' ? 'data-aw-cx-menu' : 'data-aw-filter-chip');
    const attrVal = ctrl.attrValue != null ? ctrl.attrValue : (ctrl.id != null ? ctrl.id : '1');
    const activeCls = ctrl.active ? ' aw-chip--on' : '';
    const disabledAttr = ctrl.disabled ? ' disabled' : '';
    const titleAttr = ctrl.title ? ` title="${esc(ctrl.title)}"` : '';
    const pressedAttr = ctrl.ariaPressed != null ? ` aria-pressed="${ctrl.ariaPressed ? 'true' : 'false'}"` : '';
    const cntHtml = Number(ctrl.count) > 0 ? `<sup class="aw-cx-cnt">${Number(ctrl.count)}</sup>` : '';
    let actIdxAttr = '';
    if (actionBucket && typeof ctrl.onClick === 'function') {
      const idx = actionBucket.length;
      actionBucket.push(ctrl);
      actIdxAttr = ` data-aw-ft-act="${idx}"`;
    }
    return `<button type="button" class="aw-chip${activeCls}" ${attrName}="${esc(attrVal)}"${actIdxAttr}${pressedAttr}${disabledAttr}${titleAttr}>${esc(ctrl.label || '')}${cntHtml}</button>`;
  }).join('');
}

function renderDeclarativeFiltersHtml(controls) {
  return renderDeclarativeFiltersInner(controls, null);
}

function collectDeclarativeFilterActions(controls, out) {
  if (!Array.isArray(controls)) return out;
  controls.forEach(ctrl => {
    if (!ctrl) return;
    if (ctrl.type === 'row') {
      collectDeclarativeFilterActions(ctrl.controls || [], out);
      return;
    }
    if (ctrl.type === 'drawer') {
      if (ctrl.open) collectDeclarativeFilterActions(ctrl.controls, out);
      return;
    }
    if (typeof ctrl.onClick === 'function') out.push(ctrl);
  });
  return out;
}

function bindDeclarativeFiltersEvents(rootEl, handlers) {
  if (!rootEl || !rootEl.querySelectorAll || !handlers) return;
  const isLocked = typeof handlers.isLocked === 'function' ? handlers.isLocked : () => false;

  const chipAttr = handlers.chipAttr || 'data-aw-filter-chip';
  if (typeof handlers.onChipClick === 'function') {
    rootEl.querySelectorAll(`[${chipAttr}]`).forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked()) return;
        handlers.onChipClick(btn.getAttribute(chipAttr), btn, ev);
      };
    });
  }

  const selectAttr = handlers.selectAttr || 'data-aw-filter-select';
  if (typeof handlers.onSelectChange === 'function') {
    rootEl.querySelectorAll(`[${selectAttr}]`).forEach(sel => {
      sel.onchange = ev => {
        if (isLocked()) return;
        handlers.onSelectChange(sel.getAttribute(selectAttr), sel.value, sel, ev);
      };
    });
  }

  const sortAttr = 'data-aw-codex-sort';
  if (typeof handlers.onSortChange === 'function') {
    rootEl.querySelectorAll(`[${sortAttr}]`).forEach(sel => {
      sel.onchange = ev => {
        if (isLocked()) return;
        handlers.onSortChange(normalizeCodexSortMode(sel.value), sel, ev);
      };
    });
  }

  const menuAttr = handlers.menuAttr || 'data-aw-cx-menu';
  if (typeof handlers.onDrawerToggle === 'function') {
    rootEl.querySelectorAll(`[${menuAttr}]`).forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked()) return;
        handlers.onDrawerToggle(btn.getAttribute(menuAttr), btn, ev);
      };
    });
  }

  if (Array.isArray(handlers._actionControls) && handlers._actionControls.length) {
    rootEl.querySelectorAll('[data-aw-ft-act]').forEach(btn => {
      const idx = Number(btn.getAttribute('data-aw-ft-act'));
      const ctrl = handlers._actionControls[idx];
      if (!ctrl || typeof ctrl.onClick !== 'function') return;
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked() || btn.disabled || (btn.hasAttribute && btn.hasAttribute('disabled'))) return;
        ctrl.onClick(ev, btn);
      };
    });
  }
}

function hasInlineSortControl(controls) {
  if (!Array.isArray(controls)) return false;
  return controls.some(ctrl => {
    if (!ctrl) return false;
    if (ctrl.type === 'sort') return true;
    if (ctrl.type === 'select' && ctrl.attrName === 'data-aw-codex-sort') return true;
    if ((ctrl.type === 'row' || ctrl.type === 'drawer') && Array.isArray(ctrl.controls)) {
      return hasInlineSortControl(ctrl.controls);
    }
    return false;
  });
}

function updateWorkbenchFilterBar(shell, spec) {
  if (!shell) return false;
  const s = spec || {};
  const visible = s.visible !== false;
  const syncMobileFiltersHeight = () => {
    const height = Number(shell.filtersDiv && shell.filtersDiv.offsetHeight);
    if (height > 0 && typeof shell.bookSpread?.style?.setProperty === 'function') {
      shell.bookSpread.style.setProperty('--aw-mobile-filters-h', `${Math.min(220, height)}px`);
    }
  };
  if (shell.filtersDiv && shell.filtersDiv.style) {
    shell.filtersDiv.style.display = visible ? 'flex' : 'none';
  }
  if (!visible) return false;
  syncMobileFiltersHeight();

  const sInp = shell.searchInp || shell.searchInput;
  if (sInp) {
    if (s.searchPlaceholder) {
      const prevPh = typeof sInp.getAttribute === 'function' ? sInp.getAttribute('placeholder') : sInp.placeholder;
      if (prevPh !== s.searchPlaceholder) {
        if (typeof sInp.setAttribute === 'function') sInp.setAttribute('placeholder', s.searchPlaceholder);
        sInp.placeholder = s.searchPlaceholder;
      }
    }
    if (s.searchValue !== undefined) {
      const composing = typeof shell.isComposing === 'function' ? shell.isComposing() : false;
      const ownerDoc = sInp.ownerDocument;
      const isFocused = Boolean(ownerDoc && ownerDoc.activeElement === sInp);
      const curVal = String(s.searchValue || '');
      if (!composing && sInp.value !== curVal && (!isFocused || s.domainChanged)) {
        sInp.value = curVal;
      }
    }
  }

  const span = shell.filterBtnsSpan;
  if (!span) return false;
  const sortMode = s.sort ? normalizeCodexSortMode(s.sort.value) : '';
  const filterKey = s.filterKey != null ? `${s.filterKey}${sortMode ? `|sort:${sortMode}` : ''}` : null;
  if (filterKey != null && !s.force && span._awKey === filterKey) {
    syncMobileFiltersHeight();
    return false;
  }
  span._awKey = filterKey;

  const controls = Array.isArray(s.controls) ? s.controls.slice() : [];
  if (s.sort && !s.sort.inline && !hasInlineSortControl(controls)) {
    controls.push(buildCodexSortControlSpec(Object.assign({}, s.sort, { value: sortMode })));
  }
  const actionControls = [];
  span.innerHTML = renderDeclarativeFiltersInner(controls, actionControls);
  bindDeclarativeFiltersEvents(span, Object.assign({}, s.handlers || {}, {
    _actionControls: actionControls,
    onSortChange: s.sort && typeof s.sort.onChange === 'function' ? s.sort.onChange : undefined
  }));
  syncMobileFiltersHeight();
  return true;
}

module.exports = {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  renderDeclarativeFiltersHtml,
  bindDeclarativeFiltersEvents,
  updateWorkbenchFilterBar
};
