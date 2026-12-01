// Map HUD drag/scale layout editor supporting built-in blocks and custom registered applets.

const { setClassFlag } = require('../host/domUtils');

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
    } else if (key === 'subreg') {
      UI.subRegWidth = 340;
      UI.subRegHeight = 420;
    } else if (key === 'settings') {
      UI.settingsWidth = 256;
      UI.settingsMaxHeightPct = 62;
    } else if (key === 'modules') {
      UI.modulesWidth = 304;
      UI.modulesMaxHeightPct = 58;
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
    UI.subRegWidth = 340;
    UI.subRegHeight = 420;
    UI.settingsWidth = 256;
    UI.settingsMaxHeightPct = 62;
    UI.modulesWidth = 304;
    UI.modulesMaxHeightPct = 58;
    UI.cardWidth = 350;
    UI.cardMaxHeightPct = 76;
    savePrefs();
    applyCardSizing();
    applyHudLayout();
    updateHudOutline();
    renderAll(true);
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
    void key;
    return Math.max(0, anchor.clientHeight - height);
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
      const preferredScale = key === 'detail' ? 1 : ((pos && pos.scale) || 1);
      let scale = preferredScale;
      if (preferredScale > 1 && el.offsetWidth && el.offsetHeight && anchor.clientWidth && anchor.clientHeight) {
        scale = Math.min(preferredScale, Math.max(1, Math.min(
          anchor.clientWidth / el.offsetWidth,
          anchor.clientHeight / el.offsetHeight
        )));
      }
      el.style.transform = scale === 1 ? '' : `scale(${scale})`;
      el.style.transformOrigin = moved ? 'top left' : key === 'astro' ? 'bottom left' : 'top right';
      el.style.left = el.style.top = el.style.right = el.style.bottom = '';
      if (key === 'toolbar') {
        setClassFlag(el, 'aw-tb--col', UI.toolbarOrientation === 'col' && !UI.toolbarCollapsed);
        setClassFlag(el, 'aw-tb--left', Boolean(moved && pos.x < 0.35));
      }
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
    const isColTb = UI.toolbarOrientation === 'col' && !UI.toolbarCollapsed;
    const customToolbar = Boolean((toolbar && (Number.isFinite(toolbar.x) || (toolbar.scale !== undefined && toolbar.scale !== 1))) || isColTb);
    const rect = customToolbar && UI.toolbar && UI.toolbar.getBoundingClientRect ? localRect(UI.toolbar, anchor) : null;

    for (const [key, spec] of Object.entries(targets)) {
      if (!spec.isCorner) continue;
      const el = resolveTargetEl(targets, key);
      if (!el) continue;
      const width = anchor.clientWidth;
      const height = anchor.clientHeight;
      if (!rect) {
        el.style.left = '';
        el.style.right = '';
        el.style.top = '';
        el.style.bottom = '';
        setClassFlag(el, 'aw-pop--left', false);
        setClassFlag(el, 'aw-pop--bottom', false);
        if (el.style.setProperty) {
          el.style.setProperty('--aw-window-room-x', '');
          el.style.setProperty('--aw-window-room-y', '');
        }
        continue;
      }
      const tbOnLeft = rect.x + rect.w / 2 < width * 0.45;
      const tbNearBottom = rect.y + rect.h > height * 0.65 && rect.y > 140;
      setClassFlag(el, 'aw-pop--left', tbOnLeft);
      setClassFlag(el, 'aw-pop--bottom', tbNearBottom);
      if (isColTb) {
        const gap = 6;
        if (tbOnLeft) {
          const leftPx = Math.max(0, Math.min(width - 210, Math.round(rect.x + rect.w + gap)));
          el.style.left = `${leftPx}px`;
          el.style.right = 'auto';
          if (el.style.setProperty) el.style.setProperty('--aw-window-room-x', `${Math.max(0, width - leftPx)}px`);
        } else {
          const rightAnchor = Math.max(0, Math.round(rect.x - gap));
          el.style.left = 'auto';
          el.style.right = `${Math.max(0, width - rightAnchor)}px`;
          if (el.style.setProperty) el.style.setProperty('--aw-window-room-x', `${Math.max(0, rightAnchor)}px`);
        }
        if (tbNearBottom) {
          el.style.top = 'auto';
          el.style.bottom = `${Math.max(0, height - Math.round(rect.y + rect.h))}px`;
          if (el.style.setProperty) el.style.setProperty('--aw-window-room-y', `${Math.max(120, Math.round(rect.y + rect.h))}px`);
        } else {
          const topPx = Math.max(0, Math.min(Math.max(0, height - 120), Math.round(rect.y)));
          el.style.top = `${topPx}px`;
          el.style.bottom = 'auto';
          if (el.style.setProperty) el.style.setProperty('--aw-window-room-y', `${Math.max(120, height - topPx)}px`);
        }
      } else {
        if (tbOnLeft) {
          const leftEdge = Math.max(0, Math.min(Math.max(0, width - 210), Math.round(rect.x)));
          el.style.left = `${leftEdge}px`;
          el.style.right = 'auto';
          if (el.style.setProperty) el.style.setProperty('--aw-window-room-x', `${Math.max(0, width - leftEdge)}px`);
        } else {
          const rightEdge = Math.max(Math.min(180, width), Math.min(width, Math.round(rect.x + rect.w)));
          el.style.left = 'auto';
          el.style.right = `${Math.max(0, width - rightEdge)}px`;
          if (el.style.setProperty) el.style.setProperty('--aw-window-room-x', `${Math.max(0, rightEdge)}px`);
        }
        if (tbNearBottom) {
          const botPx = Math.max(0, height - Math.round(rect.y) + 4);
          el.style.top = 'auto';
          el.style.bottom = `${botPx}px`;
          if (el.style.setProperty) el.style.setProperty('--aw-window-room-y', `${Math.max(120, Math.round(rect.y - 4))}px`);
        } else {
          const below = Math.max(0, Math.round(rect.y + rect.h + 4));
          el.style.top = `${below}px`;
          el.style.bottom = 'auto';
          if (el.style.setProperty) el.style.setProperty('--aw-window-room-y', `${Math.max(120, height - below)}px`);
        }
      }
    }
  }

  function getHudScaleDirection(targets, target, el, rect, anchor) {
    const UI = getUI();
    const moved = Number.isFinite(UI.hudPos && UI.hudPos[target] && UI.hudPos[target].x);
    if (isCornerTarget(targets, target)) {
      if (el && el.style && el.style.left && el.style.left !== 'auto') return 'se';
      return 'sw';
    }
    if (target === 'astro') {
      if (!moved) return 'ne';
      return rect.x + rect.w / 2 >= anchor.clientWidth / 2 ? 'sw' : 'se';
    }
    if (moved) return rect.x + rect.w / 2 < anchor.clientWidth / 2 ? 'se' : 'sw';
    return 'sw';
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
    const direction = getHudScaleDirection(targets, target, el, rect, anchor);
    const handle = editor.querySelector('[data-aw-layout-scale]');
    if (handle) {
      handle.setAttribute('data-direction', direction);
      handle.textContent = { sw: '↙', se: '↘', ne: '↗' }[direction];
    }
    setClassFlag(outline, 'aw-layout-outline--left', direction === 'se' || direction === 'ne');
    setClassFlag(outline, 'aw-layout-outline--flip-y', direction !== 'ne' && rect.y < 14);
    const nearEdgeX = direction === 'sw' ? rect.x < 12 : (rect.x + rect.w > anchor.clientWidth - 12);
    const nearEdgeY = direction === 'ne' ? rect.y < 12 : (rect.y + rect.h > anchor.clientHeight - 12);
    setClassFlag(outline, 'aw-layout-outline--edge-x', nearEdgeX);
    setClassFlag(outline, 'aw-layout-outline--edge-y', nearEdgeY);
    const bar = editor.querySelector('#__aw_hud_edit_bar__');
    if (bar) {
      const dockBottom = rect.y < (bar.offsetHeight || 60) + 12;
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
    const direction = getHudScaleDirection(targets, target, el, rect, anchor);
    const hudBoxCfgs = {
      subreg: { getW: () => UI.subRegWidth, setW: v => { UI.subRegWidth = v; }, getH: () => UI.subRegHeight, setH: v => { UI.subRegHeight = v; }, unit: 'px', minW: 240, maxW: 560, minH: 220, maxH: 680 },
      settings: { getW: () => UI.settingsWidth, setW: v => { UI.settingsWidth = v; }, getH: () => UI.settingsMaxHeightPct, setH: v => { UI.settingsMaxHeightPct = v; }, minW: 210, maxW: 520, minH: 28, maxH: 94 },
      modules: { getW: () => UI.modulesWidth, setW: v => { UI.modulesWidth = v; }, getH: () => UI.modulesMaxHeightPct, setH: v => { UI.modulesMaxHeightPct = v; }, minW: 240, maxW: 560, minH: 28, maxH: 94 },
      detail: { getW: () => UI.cardWidth, setW: v => { UI.cardWidth = v; }, getH: () => UI.cardMaxHeightPct, setH: v => { UI.cardMaxHeightPct = v; }, minW: 240, maxW: 540, minH: 40, maxH: 92 }
    };
    const boxCfg = hudBoxCfgs[target];
    const startW = boxCfg ? boxCfg.getW() : 0;
    const startH = boxCfg ? boxCfg.getH() : 0;
    const scale = corner && resize && !boxCfg
      ? (Number.isFinite(UI.windowScales[target]) ? UI.windowScales[target] : 1)
      : ((UI.hudPos[key] && Number.isFinite(UI.hudPos[key].scale)) ? UI.hudPos[key].scale : 1);
    const { clientX, clientY, pointerId } = ev;
    let changed = false;

    const onMove = move => {
      if (move.pointerId !== undefined && pointerId !== undefined && move.pointerId !== pointerId) return;
      if (typeof move.stopPropagation === 'function') move.stopPropagation();
      const dx = (move.clientX - clientX) / rect.xScale;
      const dy = (move.clientY - clientY) / rect.yScale;
      if (Math.abs(dx) + Math.abs(dy) < 2 && !changed) return;
      changed = true;
      if (resize) {
        const growX = direction === 'sw' ? -dx : dx;
        const growY = direction === 'ne' ? -dy : dy;
        if (boxCfg) {
          boxCfg.setW(Math.max(boxCfg.minW, Math.min(boxCfg.maxW, Math.round(startW + growX))));
          if (boxCfg.unit === 'px') {
            boxCfg.setH(Math.max(boxCfg.minH, Math.min(boxCfg.maxH, Math.round(startH + growY))));
          } else {
            const deltaPct = (growY / Math.max(240, anchor.clientHeight || 600)) * 100;
            boxCfg.setH(Math.max(boxCfg.minH, Math.min(boxCfg.maxH, Math.round(startH + deltaPct))));
          }
          if (target === 'detail' && UI.hudPos.detail && UI.hudPos.detail.scale) {
            UI.hudPos.detail = Object.assign({}, UI.hudPos.detail, { scale: 1 });
          }
        } else {
          const next = clampWindowScale(scale + (growX + growY) / 440);
          if (corner) UI.windowScales[target] = next;
          else UI.hudPos[key] = Object.assign({}, UI.hudPos[key], { scale: next });
        }
      } else {
        const maxX = Math.max(1, anchor.clientWidth - rect.w);
        const maxY = Math.max(1, layoutTravelY(anchor, key, rect.h));
        let nx = rect.x + dx;
        let ny = rect.y + dy;
        if (nx <= 6) nx = 0;
        else if (maxX - nx <= 6) nx = maxX;
        if (ny <= 6) ny = 0;
        else if (maxY - ny <= 6) ny = maxY;
        UI.hudPos[key] = Object.assign({}, UI.hudPos[key], {
          x: clampUnit(nx / maxX),
          y: clampUnit(ny / maxY)
        });
      }
      applyCardSizing();
      applyHudLayout();
      updateHudOutline();
    };

    const onEnd = end => {
      if (end.pointerId === undefined || pointerId === undefined || end.pointerId === pointerId) cleanup();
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
    const sig = `${target}|${UI.toolbarOrientation || 'row'}|${targetKeys.join(',')}`;

    if (editor._awTarget !== sig) {
      editor._awTarget = sig;
      const resizeLabel = (corner || target === 'detail') ? '拖角自由调宽高' : '拖角缩放';
      editor.innerHTML = `<div id="__aw_hud_edit_bar__">
        ${Object.entries(targets).map(([key, spec]) => `<button type="button" class="aw-chip${key === target ? ' aw-chip--on' : ''}" data-aw-layout-target="${key}" aria-pressed="${key === target}">${spec.label}</button>`).join('')}
        <button type="button" class="aw-chip" data-aw-layout-orient="1" title="切换工具栏展开方向">${UI.toolbarOrientation === 'col' ? '工具栏:竖排' : '工具栏:横排'}</button>
        <span>${corner ? '拖框移锚点' : '拖框移位(贴边吸附)'} · ${resizeLabel}</span>
        <button type="button" class="aw-chip" data-aw-layout-reset="1">重置布局</button>
        <button type="button" class="aw-chip aw-chip--on" data-aw-layout-done="1">完成编辑</button>
      </div><div class="aw-layout-outline${corner ? ' aw-layout-outline--corner' : ''}">
        <button type="button" class="aw-layout-handle" data-aw-layout-move="1" aria-label="拖移">✥</button>
        <button type="button" class="aw-layout-handle" data-aw-layout-scale="1" aria-label="${resizeLabel}">${corner ? '↙' : '↘'}</button>
      </div>`;
      for (const btn of editor.querySelectorAll('[data-aw-layout-target]')) {
        btn.onclick = () => {
          if (UI.dragCleanup) UI.dragCleanup();
          UI.hudEditTarget = btn.getAttribute('data-aw-layout-target');
          renderAll(true);
        };
      }
      const orientBtn = editor.querySelector('[data-aw-layout-orient]');
      if (orientBtn) {
        orientBtn.onclick = () => {
          UI.toolbarOrientation = UI.toolbarOrientation === 'col' ? 'row' : 'col';
          savePrefs();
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

  if (c && typeof c === 'object' && !c.updateHudOutline) {
    c.updateHudOutline = updateHudOutline;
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
