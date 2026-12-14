const { renderUiIcon } = require('../../icons');

// Unified pointer drag, resize, overlay shielding, and dismissal primitives.

const GESTURE_COMPAT_GAP = 60;

function gestureDoc(el, fallback) {
  return (el && el.ownerDocument) || fallback || (typeof document !== 'undefined' ? document : null);
}

function gesturePoint(ev) {
  const touch = (ev && ev.touches && ev.touches[0]) || (ev && ev.changedTouches && ev.changedTouches[0]);
  return {
    x: Number(touch ? touch.clientX : ev && ev.clientX) || 0,
    y: Number(touch ? touch.clientY : ev && ev.clientY) || 0
  };
}

function gestureListen(target, type, fn, capture, remove) {
  if (!target || typeof target[remove ? 'removeEventListener' : 'addEventListener'] !== 'function') return;
  const options = capture ? { capture: true, passive: false } : false;
  target[remove ? 'removeEventListener' : 'addEventListener'](type, fn, options);
}

function bindPointerDragSession(handleEl, targetEl, opts) {
  if (!handleEl || typeof handleEl.addEventListener !== 'function') return () => {};
  const o = opts || {};
  const target = targetEl || handleEl;
  const doc = o.doc || gestureDoc(handleEl);
  const win = o.host || (doc && doc.defaultView) || null;
  const threshold = Number.isFinite(o.threshold) ? o.threshold : (Number.isFinite(o.deadzonePx) ? o.deadzonePx : 0);
  const targets = Array.from(new Set([doc, win, handleEl, target].filter(Boolean)));
  let active = null;
  let disposed = false;
  let lastPointerAt = 0;

  const cleanup = () => {
    if (!active) return;
    const session = active;
    active = null;
    targets.forEach(tgt => {
      gestureListen(tgt, 'pointermove', onMove, true, true);
      gestureListen(tgt, 'mousemove', onMove, true, true);
      gestureListen(tgt, 'touchmove', onMove, true, true);
      gestureListen(tgt, 'pointerup', onEnd, true, true);
      gestureListen(tgt, 'mouseup', onEnd, true, true);
      gestureListen(tgt, 'touchend', onEnd, true, true);
      gestureListen(tgt, 'pointercancel', onCancel, true, true);
      gestureListen(tgt, 'touchcancel', onCancel, true, true);
    });
    try {
      if (session.pointerId != null && typeof target.releasePointerCapture === 'function') target.releasePointerCapture(session.pointerId);
    } catch (e) { /* Capture may already have been released by the browser. */ }
    if (session.draggingClass && target.classList) target.classList.remove(session.draggingClass);
    if (o.dragCleanupTarget) o.dragCleanupTarget.dragCleanup = null;
  };

  const onMove = ev => {
    if (!active || disposed) return;
    if (active.pointerId != null && ev.pointerId != null && ev.pointerId !== active.pointerId) return;
    if (ev.stopPropagation) ev.stopPropagation();
    if (ev.cancelable && ev.preventDefault) ev.preventDefault();
    const pt = gesturePoint(ev);
    const dx = pt.x - active.startX;
    const dy = pt.y - active.startY;
    if (!active.moved && Math.hypot(dx, dy) < threshold) return;
    active.moved = true;
    if (o.onMove) o.onMove(pt, dx, dy, ev, active);
  };

  const finish = (ev, cancelled) => {
    if (!active || disposed) return;
    if (active.pointerId != null && ev && ev.pointerId != null && ev.pointerId !== active.pointerId) return;
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const session = active;
    cleanup();
    if (cancelled && o.onCancel) o.onCancel(session, ev);
    else if (o.onEnd) o.onEnd(session, ev);
  };
  const onEnd = ev => finish(ev, false);
  const onCancel = ev => finish(ev, true);

  const start = ev => {
    if (disposed || active || !ev || ev._awGestureHandled) return;
    if (ev.pointerId == null && Date.now() - lastPointerAt < GESTURE_COMPAT_GAP) return;
    if (ev.isPrimary === false || (ev.button != null && ev.button !== 0)) return;
    if (o.enabled && !o.enabled(ev)) return;
    if (o.dragCleanupTarget && typeof o.dragCleanupTarget.dragCleanup === 'function') o.dragCleanupTarget.dragCleanup();
    if (ev.pointerId != null) lastPointerAt = Date.now();
    ev._awGestureHandled = true;
    if (ev.stopPropagation) ev.stopPropagation();
    if (ev.cancelable && ev.preventDefault) ev.preventDefault();
    const pt = gesturePoint(ev);
    active = {
      pointerId: ev.pointerId,
      startX: pt.x,
      startY: pt.y,
      moved: false,
      startEvent: ev,
      draggingClass: o.draggingClass || ''
    };
    try {
      if (active.pointerId != null && o.capture !== false && typeof target.setPointerCapture === 'function') {
        target.setPointerCapture(active.pointerId);
      }
    } catch (e) { /* Document/window listeners continue tracking without capture. */ }
    if (active.draggingClass && target.classList) target.classList.add(active.draggingClass);
    if (o.dragCleanupTarget) o.dragCleanupTarget.dragCleanup = cleanup;
    if (o.onStart) o.onStart(pt, ev, active);
    targets.forEach(tgt => {
      gestureListen(tgt, 'pointermove', onMove, true);
      gestureListen(tgt, 'mousemove', onMove, true);
      gestureListen(tgt, 'touchmove', onMove, true);
      gestureListen(tgt, 'pointerup', onEnd, true);
      gestureListen(tgt, 'mouseup', onEnd, true);
      gestureListen(tgt, 'touchend', onEnd, true);
      gestureListen(tgt, 'pointercancel', onCancel, true);
      gestureListen(tgt, 'touchcancel', onCancel, true);
    });
  };

  // Keep on* properties for existing extension/test contracts, with listeners as
  // the primary path so synthetic events and delegated handles both work.
  handleEl.onpointerdown = start;
  handleEl.onmousedown = start;
  handleEl.ontouchstart = start;
  gestureListen(handleEl, 'pointerdown', start, false);
  gestureListen(handleEl, 'mousedown', start, false);
  gestureListen(handleEl, 'touchstart', start, false);
  if (o.startEvent) start(o.startEvent);
  return () => {
    disposed = true;
    cleanup();
    gestureListen(handleEl, 'pointerdown', start, false, true);
    gestureListen(handleEl, 'mousedown', start, false, true);
    gestureListen(handleEl, 'touchstart', start, false, true);
  };
}

function renderResizeGripHtml(target, title, footCls) {
  const cfg = target && typeof target === 'object' ? target : { target, title, footCls };
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const foot = escape(cfg.footCls || 'aw-pop-foot');
  const key = cfg.target == null ? '' : ` data-aw-resize="${escape(cfg.target)}"`;
  const label = escape(cfg.title || '自由拖角调整宽高 · 双击还原默认');
  return `<div class="${foot}"><div class="aw-resize-grip"${key} title="${label}">${renderUiIcon('resize_sw', 11)}</div><span class="aw-pop-foot-hint">拖角缩放 · 双击还原</span></div>`;
}

function bindUnifiedResizeGrip(grip, boxEl, cfg) {
  if (!grip || !boxEl) return () => {};
  const o = cfg || {};
  const doc = o.doc || gestureDoc(grip);
  const win = o.host || (doc && doc.defaultView) || null;
  const mode = o.mode || (typeof o.getScale === 'function' ? 'scale' : 'size');
  const anchorPosition = o.anchorPosition || {};
  const resolveSigns = () => {
    const leftAnchored = Boolean((boxEl.style && boxEl.style.left && boxEl.style.left !== 'auto') || (Number.isFinite(anchorPosition.x) && anchorPosition.x < 0.5 && !(boxEl.style && boxEl.style.right && boxEl.style.right !== 'auto')));
    const bottomAnchored = Boolean((boxEl.style && boxEl.style.bottom && boxEl.style.bottom !== 'auto') || (Number.isFinite(anchorPosition.y) && anchorPosition.y > 0.65 && !(boxEl.style && boxEl.style.top && boxEl.style.top !== 'auto')));
    const direction = o.direction || (leftAnchored ? 'se' : 'sw');
    return {
      signX: direction === 'sw' ? -1 : 1,
      signY: o.signY != null ? o.signY : (bottomAnchored ? -1 : 1)
    };
  };
  let activeSigns = resolveSigns();
  const unit = o.unit || o.heightMode || 'px';
  const anchorEl = (o.anchor && o.anchor.clientWidth) ? o.anchor : (boxEl.parentElement || doc.documentElement);
  const hostW = () => (o.hostWidth || (anchorEl && (anchorEl.clientWidth || anchorEl.offsetWidth)) || (win && win.innerWidth) || 1280) - (o.hostWidth ? 0 : 16);
  const hostH = () => (o.hostHeight || (anchorEl && (anchorEl.clientHeight || anchorEl.offsetHeight)) || (win && win.innerHeight) || 800) - (o.hostHeight ? 0 : 16);
  const readSize = () => {
    if (typeof o.getSize === 'function') return Object.assign({}, o.getSize());
    return { width: boxEl.offsetWidth || 240, height: boxEl.offsetHeight || 120 };
  };
  const setSize = size => {
    if (typeof o.setSize === 'function') o.setSize(size);
    else if (typeof o.onResize !== 'function' && boxEl.style) {
      if (typeof boxEl.style.setProperty === 'function') {
        boxEl.style.setProperty('--aw-window-width', `${size.width}px`);
        boxEl.style.setProperty('--aw-window-height', `${size.height}px`);
      } else {
        boxEl.style.width = `${size.width}px`;
        boxEl.style.height = `${size.height}px`;
      }
    }
    if (o.onResize) o.onResize(size);
  };
  const getScale = () => (typeof o.getScale === 'function' ? Number(o.getScale()) : 1);
  const setScale = scale => {
    if (typeof o.setScale === 'function') o.setScale(scale);
    if (o.onResize) o.onResize({ scale });
  };

  const stopDrag = bindPointerDragSession(grip, grip, {
    doc,
    host: win,
    draggingClass: o.resizingClass || 'aw-card--resizing',
    dragCleanupTarget: o.dragCleanupTarget,
    onMove: (pt, dx, dy) => {
      const { signX, signY } = activeSigns;
      const sx = Number(o.xScale) || 1;
      const sy = Number(o.yScale) || 1;
      dx *= sx;
      dy *= sy;
      if (mode === 'scale') {
        const startScale = Number.isFinite(o._startScale) ? o._startScale : getScale();
        const perPx = Number.isFinite(o.scalePerPx) ? o.scalePerPx : 440;
        const scale = Math.max(Number.isFinite(o.minScale) ? o.minScale : 0.7, Math.min(Number.isFinite(o.maxScale) ? o.maxScale : 1.45, startScale + (signX * dx + signY * dy) / perPx));
        setScale(scale);
      } else {
        const start = o._startSize || readSize();
        const minW = Number.isFinite(o.minW) ? o.minW : 210;
        const minH = Number.isFinite(o.minH) ? o.minH : 120;
        const maxW = Number.isFinite(o.maxW) ? o.maxW : Math.max(minW, hostW());
        const maxH = Number.isFinite(o.maxH) ? o.maxH : Math.max(minH, hostH());
        setSize({
          width: Math.round(Math.max(minW, Math.min(maxW, start.width + signX * dx))),
          height: Math.round(Math.max(minH, Math.min(maxH, start.height + signY * dy * (unit === 'pct' ? 100 / Math.max(240, hostH()) : 1))))
        });
      }
    },
    onStart: () => {
      activeSigns = resolveSigns();
      o._startSize = readSize();
      o._startScale = getScale();
      if (typeof o.onStart === 'function') o.onStart();
    },
    onEnd: () => { if (typeof o.onCommit === 'function') o.onCommit(); }
  });
  const onReset = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (typeof o.onReset === 'function') o.onReset();
    else if (mode === 'scale') setScale(Number.isFinite(o.resetScale) ? o.resetScale : 1);
    else {
      const start = readSize();
      setSize({
        width: Number.isFinite(o.resetW) ? o.resetW : start.width,
        height: Number.isFinite(o.resetH) ? o.resetH : start.height
      });
    }
    if (typeof o.onCommit === 'function') o.onCommit();
  };
  grip.ondblclick = onReset;
  return () => { stopDrag(); grip.ondblclick = null; };
}

function shieldOverlayEvents(el, opts) {
  if (!el || typeof el.addEventListener !== 'function') return () => {};
  const o = opts || {};
  if (el._awGestureShieldCleanup) return el._awGestureShieldCleanup;
  const types = o.events || ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'];
  const capture = Boolean(o.capture);
  const handler = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
  types.forEach(type => el.addEventListener(type, handler, capture));
  const cleanup = () => {
    types.forEach(type => el.removeEventListener(type, handler, capture));
    if (el._awGestureShieldCleanup === cleanup) el._awGestureShieldCleanup = null;
  };
  el._awGestureShieldCleanup = cleanup;
  return cleanup;
}

function bindOutsideDismiss(doc, panelEl, ignoreSelectors, onClose) {
  const o = panelEl && typeof panelEl === 'object' && !panelEl.nodeType && !panelEl.addEventListener
    ? Object.assign({}, panelEl, { doc })
    : { doc, panelEl, ignoreSelectors, onClose };
  const panel = o.panelEl;
  const close = o.onClose;
  if (!o.doc || !panel || typeof close !== 'function') return () => {};
  let lastPointerAt = 0;
  const contains = target => {
    if (!target) return false;
    if (panel === target || (typeof panel.contains === 'function' && panel.contains(target))) return true;
    const selectors = Array.isArray(o.ignoreSelectors) ? o.ignoreSelectors : (o.ignoreSelectors ? [o.ignoreSelectors] : []);
    return selectors.some(sel => typeof target.closest === 'function' && target.closest(sel));
  };
  const handler = ev => {
    if (!ev || contains(ev.target)) return;
    if (ev.pointerId == null && Date.now() - lastPointerAt < GESTURE_COMPAT_GAP) return;
    if (ev.pointerId != null) lastPointerAt = Date.now();
    close(ev);
  };
  const types = o.events || ['pointerdown', 'mousedown', 'touchstart'];
  types.forEach(type => gestureListen(o.doc, type, handler, o.capture !== false));
  return () => types.forEach(type => gestureListen(o.doc, type, handler, o.capture !== false, true));
}

// Compatibility wrappers: existing map/textFloat consumers migrate incrementally.
function bindCornerResizeGrip(ctx, grip, cardEl, cfg) {
  const UI = ctx && ctx.UI;
  const o = cfg || {};
  const boxEl = cardEl;
  const doc = (UI && UI.doc) || (boxEl && boxEl.ownerDocument);
  if (!UI || !boxEl || !doc) return () => {};
  const unit = o.unit || o.heightMode || 'pct';
  const wKey = o.wKey || 'cardWidth';
  const hKey = o.hKey || 'cardMaxHeightPct';
  const getW = typeof o.getW === 'function' ? o.getW : () => UI[wKey];
  const setW = typeof o.setW === 'function' ? o.setW : v => { UI[wKey] = v; };
  const getH = typeof o.getH === 'function' ? o.getH : () => UI[hKey];
  const setH = typeof o.setH === 'function' ? o.setH : v => { UI[hKey] = v; };
  const win = doc.defaultView || ctx.host;
  const apply = () => {
    if (typeof ctx.applyCardSizing === 'function') ctx.applyCardSizing();
    if (UI.hudEditMode && typeof ctx.updateHudOutline === 'function') ctx.updateHudOutline();
  };
  const hudPos = o.hudKey && UI.hudPos ? UI.hudPos[o.hudKey] : null;
  return bindUnifiedResizeGrip(grip, boxEl, {
    doc,
    host: win,
    unit,
    anchorPosition: hudPos,
    minW: o.minW == null ? 240 : o.minW,
    maxW: o.maxW,
    minH: o.minH == null ? 40 : o.minH,
    maxH: o.maxH == null ? (unit === 'px' ? Infinity : 96) : o.maxH,
    getSize: () => ({ width: getW(), height: getH() }),
    setSize: size => {
      setW(size.width);
      setH(size.height);
      apply();
    },
    resetW: o.resetW == null && !o ? 350 : o.resetW,
    resetH: o.resetH == null && !o ? 76 : o.resetH,
    onReset: () => {
      if (typeof o.resetW === 'number') setW(o.resetW);
      if (typeof o.resetH === 'number') setH(o.resetH);
      apply();
    },
    onCommit: () => { if (typeof ctx.savePrefs === 'function') ctx.savePrefs(); },
    dragCleanupTarget: UI
  });
}

function wireBoxCornerResize(doc, boxEl, gripEl, opts) {
  const o = opts || {};
  const win = (doc && doc.defaultView) || o.host;
  const vw = (win && win.innerWidth) || 960;
  const vh = (win && win.innerHeight) || 720;
  let lastSize = null;
  return bindUnifiedResizeGrip(gripEl, boxEl, {
    doc,
    host: o.host,
    minW: o.minW == null ? 210 : o.minW,
    maxW: Math.min(o.maxW == null ? 760 : o.maxW, vw - 20),
    minH: o.minH == null ? 120 : o.minH,
    maxH: Math.min(o.maxH == null ? 620 : o.maxH, vh - 24),
    resizingClass: o.resizingClass || 'aw-tf--resizing',
    direction: o.direction || 'se',
    signY: o.signY == null ? 1 : o.signY,
    getSize: o.getSize,
    onStart: o.onStart,
    onResize: size => { lastSize = size; if (typeof o.onResize === 'function') o.onResize(size.width, size.height); },
    onCommit: () => {
      const size = lastSize || { width: boxEl.offsetWidth, height: boxEl.offsetHeight };
      if (typeof o.onEnd === 'function') o.onEnd(size.width, size.height);
    }
  });
}

module.exports = {
  bindPointerDragSession,
  bindUnifiedResizeGrip,
  renderResizeGripHtml,
  shieldOverlayEvents,
  wireBoxCornerResize
};
