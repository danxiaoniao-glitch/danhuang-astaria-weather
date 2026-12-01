// Map HUD drag/scale layout editor supporting built-in blocks and custom registered applets.

const DEFAULT_HUD_POS = Object.freeze({
  toolbar: Object.freeze({}),
  astro: Object.freeze({}),
  detail: Object.freeze({})
});

function createMapHudLayoutEditor(ctx) {
  const c = ctx || {};
  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const savePrefs = () => { if (typeof c.savePrefs === 'function') c.savePrefs(); };
  const applyCardSizing = () => { if (typeof c.applyCardSizing === 'function') c.applyCardSizing(); };
  const closeOtherPanels = keep => { if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels(keep); };
  const renderAll = force => { if (typeof c.renderAll === 'function') c.renderAll(force); };

  function clampUnit(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1, n));
  }

  function clampWindowScale(scale) {
    const n = Number(scale);
    if (!Number.isFinite(n)) return 1;
    return Math.max(0.7, Math.min(1.45, n));
  }

  function getTargetsMap() {
    const UI = getUI();
    if (c.hudAppletRegistry && typeof c.hudAppletRegistry.getHudLayoutTargets === 'function') {
      return c.hudAppletRegistry.getHudLayoutTargets({ UI, opts: c.opts });
    }
    return {
      toolbar: { key: 'toolbar', prop: 'toolbar', label: '工具栏', isCorner: false, getEl: () => UI.toolbar || null },
      astro: { key: 'astro', prop: 'astroBar', label: '星穹 / 共鸣', isCorner: false, getEl: () => UI.astroBar || null },
      detail: { key: 'detail', prop: 'detailCard', label: '地区详情', isCorner: false, getEl: () => UI.detailCard || null },
      subreg: { key: 'subreg', prop: 'subRegPop', label: '子区', isCorner: true, getEl: () => UI.subRegPop || null },
      settings: { key: 'settings', prop: 'settingsPop', label: '调节', isCorner: true, getEl: () => UI.settingsPop || null },
      modules: { key: 'modules', prop: 'modulesPop', label: '总控', isCorner: true, getEl: () => UI.modulesPop || null }
    };
  }

  function resolveTargetEl(targets, key) {
    const UI = getUI();
    const spec = targets[key];
    if (!spec) return null;
    if (typeof spec.getEl === 'function') return spec.getEl();
    if (spec.prop && UI[spec.prop]) return UI[spec.prop];
    return null;
  }

  function isCornerTarget(targets, key) {
    const UI = getUI();
    const spec = targets[key];
    if (spec) return Boolean(spec.isCorner);
    return Boolean(UI.windowScales && key in UI.windowScales);
  }

  function editingTarget(key) {
    const UI = getUI();
    return Boolean(UI.hudEditMode && UI.hudEditTarget === key);
  }

  function clampHudBlock(key, raw) {
    if (!raw || typeof raw !== 'object') return {};
    const clean = {};
    if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
      clean.x = clampUnit(raw.x);
      clean.y = clampUnit(raw.y);
    }
    if (Number.isFinite(raw.scale)) {
      clean.scale = clampWindowScale(raw.scale);
    }
    return clean;
  }

  function getHudBlockPos(key) {
    const UI = getUI();
    const pos = UI.hudPos && UI.hudPos[key];
    if (!pos || typeof pos !== 'object') return Object.assign({}, DEFAULT_HUD_POS[key] || {});
    return clampHudBlock(key, pos);
  }

  function resetHudBlockPos(key) {
    const UI = getUI();
    if (!key) return;
    if (UI.hudPos && Object.prototype.hasOwnProperty.call(UI.hudPos, key)) {
      delete UI.hudPos[key];
    }
    if (UI.windowScales && Object.prototype.hasOwnProperty.call(UI.windowScales, key)) {
      UI.windowScales[key] = 1;
    }
    if (key === 'detail') {
      UI.cardWidth = 350;
      UI.cardMaxHeightPct = 76;
    }
    savePrefs();
    applyCardSizing();
    applyHudLayout();
    updateHudOutline();
  }

  function resetAllHudPos(ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    const UI = getUI();
    if (UI.dragCleanup) UI.dragCleanup();
    UI.hudPos = {};
    if (UI.windowScales) {
      for (const key of Object.keys(UI.windowScales)) UI.windowScales[key] = 1;
    }
    UI.cardWidth = 350;
    UI.cardMaxHeightPct = 76;
    savePrefs();
    applyCardSizing();
    applyHudLayout();
    updateHudOutline();
  }

  function localRect(el, anchor) {
    const rect = el.getBoundingClientRect();
    const parent = anchor.getBoundingClientRect();
    const xScale = parent.width / anchor.offsetWidth || 1;
    const yScale = parent.height / anchor.offsetHeight || 1;
    return {
      x: (rect.left - parent.left) / xScale - (anchor.clientLeft || 0),
      y: (rect.top - parent.top) / yScale - (anchor.clientTop || 0),
      w: rect.width / xScale,
      h: rect.height / yScale,
      xScale,
      yScale
    };
  }

  function layoutTravelY(anchor, key, height) {
    const reserve = key === 'toolbar' ? Math.min(165, anchor.clientHeight * 0.48) : 0;
    return Math.max(0, anchor.clientHeight - height - reserve);
  }

  function applyHudLayout() {
    const UI = getUI();
    const anchor = UI.toolbar && UI.toolbar.parentElement;
    if (!anchor || !anchor.getBoundingClientRect) return;
    const targets = getTargetsMap();

    for (const [key, spec] of Object.entries(targets)) {
      if (spec.isCorner) continue;
      const el = resolveTargetEl(targets, key);
      if (!el) continue;
      const pos = UI.hudPos && UI.hudPos[key];
      const moved = pos && Number.isFinite(pos.x);
      const preferredScale = (pos && pos.scale) || 1;
      let scale = preferredScale;
      if (preferredScale > 1 && el.offsetWidth && el.offsetHeight && anchor.clientWidth && anchor.clientHeight) {
        scale = Math.min(preferredScale, Math.max(1, Math.min(
          (anchor.clientWidth - 20) / el.offsetWidth,
          (anchor.clientHeight - 20) / el.offsetHeight
        )));
      }
      el.style.transform = scale === 1 ? '' : `scale(${scale})`;
      el.style.transformOrigin = moved ? 'top left' : key === 'astro' ? 'bottom left' : 'top right';
      el.style.left = el.style.top = el.style.right = el.style.bottom = '';
      if (key !== 'detail') el.style.width = moved ? 'max-content' : '';
      if (moved && el.getBoundingClientRect) {
        el.style.right = el.style.bottom = 'auto';
        el.style.left = el.style.top = '0px';
        const rect = localRect(el, anchor);
        el.style.left = `${pos.x * Math.max(0, anchor.clientWidth - rect.w)}px`;
        el.style.top = `${pos.y * layoutTravelY(anchor, key, rect.h)}px`;
      }
    }

    const toolbar = UI.hudPos && UI.hudPos.toolbar;
    const customToolbar = toolbar && (Number.isFinite(toolbar.x) || (toolbar.scale !== undefined && toolbar.scale !== 1));
    const rect = customToolbar ? localRect(UI.toolbar, anchor) : null;

    for (const [key, spec] of Object.entries(targets)) {
      if (!spec.isCorner) continue;
      const el = resolveTargetEl(targets, key);
      if (!el) continue;
      const width = anchor.clientWidth;
      const height = anchor.clientHeight;
      const below = rect && rect.y + rect.h + 5;
      const rightEdge = rect && Math.max(Math.min(160, width - 8), Math.min(width - 8, rect.x + rect.w));
      el.style.right = rect ? `${width - rightEdge}px` : '';
      el.style.top = rect ? `${below}px` : '';
      if (el.style.setProperty) {
        el.style.setProperty('--aw-window-room-x', rect ? `${Math.max(0, rightEdge - 5)}px` : '');
        el.style.setProperty('--aw-window-room-y', rect ? `${Math.max(0, height - below - 5)}px` : '');
      }
    }
  }

  function updateHudOutline() {
    const UI = getUI();
    const editor = UI.hudEditor;
    if (!editor) return;
    const targets = getTargetsMap();
    const target = UI.hudEditTarget && targets[UI.hudEditTarget] ? UI.hudEditTarget : 'toolbar';
    const outline = editor.querySelector('.aw-layout-outline');
    const el = resolveTargetEl(targets, target);
    const anchor = editor.parentElement;
    if (!outline || !el || !anchor || !el.getBoundingClientRect) return;
    const rect = localRect(el, anchor);
    const corner = isCornerTarget(targets, target);
    const moved = Number.isFinite(UI.hudPos && UI.hudPos[target] && UI.hudPos[target].x);
    const direction = corner || (!moved && target !== 'astro') ? 'sw' : moved ? 'se' : 'ne';
    const handle = editor.querySelector('[data-aw-layout-scale]');
    if (handle) {
      handle.setAttribute('data-direction', direction);
      handle.textContent = { sw: '↙', se: '↘', ne: '↗' }[direction];
    }
    const bar = editor.querySelector('#__aw_hud_edit_bar__');
    if (bar) {
      const dockBottom = rect.y < (bar.offsetHeight || 60) + 10;
      bar.style.top = dockBottom ? 'auto' : '';
      bar.style.bottom = dockBottom ? '6px' : '';
    }
    outline.style.left = `${rect.w ? rect.x : 12}px`;
    outline.style.top = `${rect.h ? rect.y : 70}px`;
    outline.style.width = `${rect.w || 130}px`;
    outline.style.height = `${rect.h || 38}px`;
  }

  function beginHudGesture(arg1, arg2, arg3) {
    const UI = getUI();
    let targetOverride = null;
    let resize = false;
    let ev = null;

    if (typeof arg1 === 'string') {
      targetOverride = arg1;
      resize = arg2 === 'scale' || arg2 === 'resize' || arg2 === true;
      ev = arg3;
    } else {
      ev = arg1;
      resize = Boolean(arg2);
    }

    if (!ev || ev.isPrimary === false || (ev.button != null && ev.button !== 0)) return;
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (UI.dragCleanup) UI.dragCleanup();

    const doc = UI.doc;
    const targets = getTargetsMap();
    const target = targetOverride || UI.hudEditTarget || 'toolbar';
    const corner = isCornerTarget(targets, target);
    const key = corner && !resize ? 'toolbar' : target;
    const el = resolveTargetEl(targets, key);
    const anchor = (UI.hudEditor && UI.hudEditor.parentElement) || (UI.toolbar && UI.toolbar.parentElement);
    if (!doc || !el || !anchor || !el.getBoundingClientRect) return;

    let rect = localRect(el, anchor);
    if ((!rect.w || !rect.h) && UI.hudEditor) {
      const outline = UI.hudEditor.querySelector('.aw-layout-outline');
      if (outline && outline.getBoundingClientRect) rect = localRect(outline, anchor);
    }
    if (!UI.windowScales) UI.windowScales = {};
    if (!UI.hudPos) UI.hudPos = {};
    const scale = corner && resize
      ? (Number.isFinite(UI.windowScales[target]) ? UI.windowScales[target] : 1)
      : ((UI.hudPos[key] && Number.isFinite(UI.hudPos[key].scale)) ? UI.hudPos[key].scale : 1);
    const { clientX, clientY, pointerId } = ev;
    let changed = false;

    const onMove = move => {
      if (move.pointerId !== pointerId) return;
      if (typeof move.stopPropagation === 'function') move.stopPropagation();
      const dx = (move.clientX - clientX) / rect.xScale;
      const dy = (move.clientY - clientY) / rect.yScale;
      if (Math.abs(dx) + Math.abs(dy) < 2 && !changed) return;
      changed = true;
      if (resize) {
        const positioned = Number.isFinite(UI.hudPos[key] && UI.hudPos[key].x);
        const growX = corner || (!positioned && key !== 'astro') ? -dx : dx;
        const growY = !positioned && key === 'astro' ? -dy : dy;
        const next = clampWindowScale(scale + (growX + growY) / 440);
        if (corner) UI.windowScales[target] = next;
        else UI.hudPos[key] = Object.assign({}, UI.hudPos[key], { scale: next });
      } else {
        UI.hudPos[key] = Object.assign({}, UI.hudPos[key], {
          x: clampUnit((rect.x + dx) / Math.max(1, anchor.clientWidth - rect.w)),
          y: clampUnit((rect.y + dy) / Math.max(1, layoutTravelY(anchor, key, rect.h)))
        });
      }
      applyCardSizing();
      applyHudLayout();
      updateHudOutline();
    };

    const onEnd = end => {
      if (end.pointerId === pointerId) cleanup();
    };

    const cleanup = () => {
      doc.removeEventListener('pointermove', onMove, true);
      doc.removeEventListener('pointerup', onEnd, true);
      doc.removeEventListener('pointercancel', onEnd, true);
      UI.dragCleanup = null;
      if (changed) savePrefs();
    };

    UI.dragCleanup = cleanup;
    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('pointerup', onEnd, true);
    doc.addEventListener('pointercancel', onEnd, true);
    try {
      if (ev.target && typeof ev.target.setPointerCapture === 'function') {
        ev.target.setPointerCapture(pointerId);
      }
    } catch (e) { /* Document listeners track the drag. */ }
  }

  function renderLayoutEditorChrome() {
    const UI = getUI();
    if (!UI.hudEditMode) return;
    const anchor = UI.toolbar && UI.toolbar.parentElement;
    if (!anchor || !UI.doc) return;
    if (!UI.hudEditor) {
      const editor = UI.doc.createElement('div');
      editor.id = '__aw_hud_editor__';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'click', 'dblclick'].forEach(type =>
        editor.addEventListener(type, ev => ev.stopPropagation())
      );
      anchor.appendChild(editor);
      UI.hudEditor = editor;
    }
    const targets = getTargetsMap();
    const targetKeys = Object.keys(targets);
    if (!UI.hudEditTarget || !targets[UI.hudEditTarget]) UI.hudEditTarget = 'toolbar';
    const editor = UI.hudEditor;
    const target = UI.hudEditTarget;
    const corner = isCornerTarget(targets, target);
    const sig = `${target}|${targetKeys.join(',')}`;

    if (editor._awTarget !== sig) {
      editor._awTarget = sig;
      editor.innerHTML = `<div id="__aw_hud_edit_bar__">
        ${Object.entries(targets).map(([key, spec]) => `<button type="button" class="aw-chip${key === target ? ' aw-chip--on' : ''}" data-aw-layout-target="${key}" aria-pressed="${key === target}">${spec.label}</button>`).join('')}
        <span>${corner ? '拖移三窗共用锚点' : '拖框移位'} · 拖角缩放</span>
        <button type="button" class="aw-chip" data-aw-layout-reset="1">重置布局</button>
        <button type="button" class="aw-chip aw-chip--on" data-aw-layout-done="1">完成编辑</button>
      </div><div class="aw-layout-outline${corner ? ' aw-layout-outline--corner' : ''}">
        <button type="button" class="aw-layout-handle" data-aw-layout-move="1" aria-label="拖移">✥</button>
        <button type="button" class="aw-layout-handle" data-aw-layout-scale="1" aria-label="拖角缩放">${corner ? '↙' : '↘'}</button>
      </div>`;
      for (const btn of editor.querySelectorAll('[data-aw-layout-target]')) {
        btn.onclick = () => {
          if (UI.dragCleanup) UI.dragCleanup();
          UI.hudEditTarget = btn.getAttribute('data-aw-layout-target');
          renderAll(true);
        };
      }
      const resetBtn = editor.querySelector('[data-aw-layout-reset]');
      if (resetBtn) resetBtn.onclick = resetAllHudPos;
      const doneBtn = editor.querySelector('[data-aw-layout-done]');
      if (doneBtn) {
        doneBtn.onclick = () => {
          stopHudEdit();
          renderAll(true);
        };
      }
      const outlineEl = editor.querySelector('.aw-layout-outline');
      if (outlineEl) outlineEl.onpointerdown = ev => beginHudGesture(ev, false);
      const scaleBtn = editor.querySelector('[data-aw-layout-scale]');
      if (scaleBtn) scaleBtn.onpointerdown = ev => beginHudGesture(ev, true);
    }
    updateHudOutline();
  }

  function startHudEdit(ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    const UI = getUI();
    if (!UI.toolbar || !UI.toolbar.parentElement || !UI.doc) return;
    closeOtherPanels('none');
    UI.hudEditMode = true;
    UI.hudEditTarget = 'toolbar';
    renderAll(true);
  }

  function stopHudEdit() {
    const UI = getUI();
    if (!UI.hudEditMode) return;
    if (UI.dragCleanup) UI.dragCleanup();
    UI.hudEditMode = false;
    if (UI.hudEditor) UI.hudEditor.remove();
    UI.hudEditor = null;
  }

  return {
    clampUnit,
    clampWindowScale,
    editingTarget,
    getHudBlockPos,
    clampHudBlock,
    resetHudBlockPos,
    resetAllHudPos,
    resetHudLayout: resetAllHudPos,
    applyHudLayout,
    updateHudOutline,
    renderLayoutEditorChrome,
    renderHudEditor: renderLayoutEditorChrome,
    beginHudGesture,
    startHudEdit,
    stopHudEdit
  };
}

module.exports = {
  DEFAULT_HUD_POS,
  createMapHudLayoutEditor
};
