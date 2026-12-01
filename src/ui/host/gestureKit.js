// Unified drag/scale/resize gesture primitives for map HUD cards and floating popovers.

function bindWindowScaleGrip(ctx, grip, popEl, winKey) {
  const UI = ctx && ctx.UI;
  const savePrefs = ctx && ctx.savePrefs;
  const applyCardSizing = ctx && ctx.applyCardSizing;
  const clampScale = (ctx && typeof ctx.clampWindowScale === 'function')
    ? ctx.clampWindowScale
    : (s => Math.max(0.7, Math.min(1.45, Math.round(Number(s) * 100) / 100)));

  const targetGrip = grip || (popEl && popEl.querySelector ? popEl.querySelector('[data-aw-resize]') : null);
  const doc = (UI && UI.doc) || (popEl && popEl.ownerDocument);
  if (!targetGrip || !popEl || !doc || !UI) return;

  const setScale = scale => {
    if (!UI.windowScales) UI.windowScales = {};
    UI.windowScales[winKey] = clampScale(scale);
    if (typeof applyCardSizing === 'function') applyCardSizing();
  };

  targetGrip.ondblclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (UI.dragCleanup) UI.dragCleanup();
    setScale(1);
    if (typeof savePrefs === 'function') savePrefs();
  };

  targetGrip.onpointerdown = ev => {
    if (ev.isPrimary === false || (ev.button != null && ev.button !== 0)) return;
    if (ev.stopPropagation) ev.stopPropagation();
    if (ev.preventDefault) ev.preventDefault();
    if (UI.dragCleanup) UI.dragCleanup();

    const { clientX: x, clientY: y, pointerId } = ev;
    const startScale = (UI.windowScales && Number.isFinite(UI.windowScales[winKey])) ? UI.windowScales[winKey] : 1;
    const onMove = mv => {
      if (mv.pointerId !== pointerId) return;
      if (mv.stopPropagation) mv.stopPropagation();
      setScale(startScale + ((x - mv.clientX) + (mv.clientY - y)) / 440);
    };
    const onEnd = end => {
      if (end.pointerId === pointerId) cleanup();
    };
    const cleanup = () => {
      doc.removeEventListener('pointermove', onMove, true);
      doc.removeEventListener('pointerup', onEnd, true);
      doc.removeEventListener('pointercancel', onEnd, true);
      if (popEl.classList) popEl.classList.remove('aw-card--resizing');
      UI.dragCleanup = null;
      if (typeof savePrefs === 'function') savePrefs();
    };
    UI.dragCleanup = cleanup;
    if (popEl.classList) popEl.classList.add('aw-card--resizing');
    try {
      if (pointerId != null && targetGrip.setPointerCapture) targetGrip.setPointerCapture(pointerId);
    } catch (e) { /* Track on the document even without capture. */ }
    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('pointerup', onEnd, true);
    doc.addEventListener('pointercancel', onEnd, true);
  };
}

function bindCornerResizeGrip(ctx, grip, cardEl, cfg) {
  const UI = ctx && ctx.UI;
  const savePrefs = ctx && ctx.savePrefs;
  const applyCardSizing = ctx && ctx.applyCardSizing;
  const host = (ctx && ctx.host) || (typeof window !== 'undefined' ? window : null);

  const boxEl = cardEl;
  const targetGrip = grip || (boxEl && boxEl.querySelector ? boxEl.querySelector('[data-aw-resize]') : null);
  const doc = (UI && UI.doc) || (boxEl && boxEl.ownerDocument);
  if (!targetGrip || !boxEl || !doc || !UI) return;

  const conf = cfg || {
    getW: () => UI.cardWidth,
    setW: v => { UI.cardWidth = v; },
    getH: () => UI.cardMaxHeightPct,
    setH: v => { UI.cardMaxHeightPct = v; },
    minW: 240, maxW: 540, minH: 40, maxH: 92, unit: 'pct'
  };
  const Win = doc.defaultView || host;

  const getPt = ev => {
    if (ev.touches && ev.touches[0]) return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    if (ev.changedTouches && ev.changedTouches[0]) return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
    return { x: ev.clientX || 0, y: ev.clientY || 0 };
  };

  const startDrag = ev => {
    if (ev.stopPropagation) ev.stopPropagation();
    if (ev.preventDefault) ev.preventDefault();
    if (UI.dragCleanup) UI.dragCleanup();

    const p0 = getPt(ev);
    const startW = conf.getW();
    const startPct = conf.getH();
    const hostH = (UI.canvas && (UI.canvas.clientHeight || UI.canvas.offsetHeight)) || 600;
    if (boxEl.classList && typeof boxEl.classList.add === 'function') boxEl.classList.add('aw-card--resizing');
    try {
      if (ev.pointerId != null && typeof targetGrip.setPointerCapture === 'function') {
        targetGrip.setPointerCapture(ev.pointerId);
      }
    } catch (e) { /* ignore */ }

    const onMove = mv => {
      if (mv.stopPropagation) mv.stopPropagation();
      if (mv.preventDefault) mv.preventDefault();
      const p1 = getPt(mv);
      conf.setW(Math.max(conf.minW, Math.min(conf.maxW, Math.round(startW + (p0.x - p1.x)))));
      if (conf.unit === 'px') {
        conf.setH(Math.max(conf.minH, Math.min(conf.maxH, Math.round(startPct + (p1.y - p0.y)))));
      } else {
        const deltaPct = ((p1.y - p0.y) / Math.max(240, hostH)) * 100;
        conf.setH(Math.max(conf.minH, Math.min(conf.maxH, Math.round(startPct + deltaPct))));
      }
      if (typeof applyCardSizing === 'function') applyCardSizing();
    };

    const targets = [doc];
    if (Win && Win !== doc && typeof Win.addEventListener === 'function') targets.push(Win);

    const cleanup = () => {
      targets.forEach(tgt => {
        if (!tgt || typeof tgt.removeEventListener !== 'function') return;
        tgt.removeEventListener('pointermove', onMove, true);
        tgt.removeEventListener('mousemove', onMove, true);
        tgt.removeEventListener('touchmove', onMove, true);
        tgt.removeEventListener('pointerup', cleanup, true);
        tgt.removeEventListener('mouseup', cleanup, true);
        tgt.removeEventListener('touchend', cleanup, true);
        tgt.removeEventListener('touchcancel', cleanup, true);
      });
      if (boxEl.classList && typeof boxEl.classList.remove === 'function') boxEl.classList.remove('aw-card--resizing');
      UI.dragCleanup = null;
      if (typeof savePrefs === 'function') savePrefs();
    };

    UI.dragCleanup = cleanup;
    targets.forEach(tgt => {
      if (!tgt || typeof tgt.addEventListener !== 'function') return;
      tgt.addEventListener('pointermove', onMove, true);
      tgt.addEventListener('mousemove', onMove, true);
      tgt.addEventListener('touchmove', onMove, { capture: true, passive: false });
      tgt.addEventListener('pointerup', cleanup, true);
      tgt.addEventListener('mouseup', cleanup, true);
      tgt.addEventListener('touchend', cleanup, true);
      tgt.addEventListener('touchcancel', cleanup, true);
    });
  };

  targetGrip.onpointerdown = startDrag;
  targetGrip.onmousedown = startDrag;
  targetGrip.ontouchstart = startDrag;
}

function wireBoxCornerResize(doc, boxEl, gripEl, opts) {
  if (!doc || !boxEl || !gripEl) return;
  const o = opts || {};
  const minW = Number.isFinite(o.minW) ? o.minW : 210;
  const maxW = Number.isFinite(o.maxW) ? o.maxW : 760;
  const minH = Number.isFinite(o.minH) ? o.minH : 120;
  const maxH = Number.isFinite(o.maxH) ? o.maxH : 620;
  const resizingClass = o.resizingClass || 'aw-tf--resizing';

  const startDrag = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (ev && ev.preventDefault) ev.preventDefault();
    if (typeof o.onStart === 'function') o.onStart();

    const pt = (ev && ev.touches && ev.touches[0]) || ev || {};
    const startX = Number(pt.clientX) || 0;
    const startY = Number(pt.clientY) || 0;
    const Win = doc.defaultView || o.host || null;
    const vw = (Win && Win.innerWidth) || 960;
    const vh = (Win && Win.innerHeight) || 720;
    const fallback = typeof o.getSize === 'function' ? (o.getSize() || {}) : {};
    const startW = (boxEl.offsetWidth && boxEl.offsetWidth > 60)
      ? boxEl.offsetWidth
      : (Number(fallback.width) || minW);
    const startH = (boxEl.offsetHeight && boxEl.offsetHeight > 60)
      ? boxEl.offsetHeight
      : (Number(fallback.height) || minH);

    let lastW = startW;
    let lastH = startH;

    if (boxEl.classList && typeof boxEl.classList.add === 'function') {
      boxEl.classList.add(resizingClass);
    }

    const onMove = mv => {
      const mp = (mv && mv.touches && mv.touches[0]) || mv || {};
      const dx = (Number(mp.clientX) || startX) - startX;
      const dy = (Number(mp.clientY) || startY) - startY;
      lastW = Math.max(minW, Math.min(Math.min(maxW, vw - 20), Math.round(startW + dx)));
      lastH = Math.max(minH, Math.min(Math.min(maxH, vh - 24), Math.round(startH + dy)));
      if (typeof o.onResize === 'function') o.onResize(lastW, lastH);
    };

    const onUp = () => {
      if (boxEl.classList && typeof boxEl.classList.remove === 'function') {
        boxEl.classList.remove(resizingClass);
      }
      if (typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('mousemove', onMove);
        doc.removeEventListener('mouseup', onUp);
        doc.removeEventListener('touchmove', onMove);
        doc.removeEventListener('touchend', onUp);
      }
      if (typeof o.onEnd === 'function') o.onEnd(lastW, lastH);
    };

    if (typeof doc.addEventListener === 'function') {
      doc.addEventListener('mousemove', onMove);
      doc.addEventListener('mouseup', onUp);
      doc.addEventListener('touchmove', onMove);
      doc.addEventListener('touchend', onUp);
    }
  };

  gripEl.onmousedown = startDrag;
  gripEl.ontouchstart = startDrag;
}

module.exports = {
  bindWindowScaleGrip,
  bindCornerResizeGrip,
  wireBoxCornerResize
};
