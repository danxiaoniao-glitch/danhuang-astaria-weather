// Non-Invasive Custom Map Landmarks Layer (#__aw_custom_pins__ at z-index 8815),
// 60fps Matrix Follower, Crosshair <5px Placement, Editor & Landmark Book (#__aw_landmark_pop__).
// Shared across Player and Dev Editions; zero mutation of host chr.map_markers or .openseadragon-overlay-wrapper.

const { esc, num, clampUi, saveUiPrefs } = require('../host/domUtils');
const { clientToCanvasPx, canvasPxToNorm, resolveLiveMapTransform } = require('../host/docBridge');
const { bindCornerResizeGrip } = require('../host/gestureKit');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../regions');
const { renderUiIcon } = require('../../icons');
const {
  getEffectiveGeo,
  locateNormalizedPoint,
  getSubRegionShape
} = require('../../effectiveGeo');

const AW_LM_KINDS = Object.freeze([
  { id: 'camp', label: '临时营地', icon: 'campfire', badge: '营', mode: 'delta', val: 15, sanctuary: false },
  { id: 'outpost', label: '据点/哨所', icon: 'outpost', badge: '哨', mode: 'delta', val: 25, sanctuary: false },
  { id: 'town', label: '村镇/聚落', icon: 'town', badge: '镇', mode: 'override', val: 68, sanctuary: false },
  { id: 'sanctuary', label: '庇护结界点', icon: 'sanctuary', badge: '结', mode: 'override', val: 88, sanctuary: true },
  { id: 'ruins', label: '遗迹/险地', icon: 'ruins', badge: '迹', mode: 'delta', val: -12, sanctuary: false },
  { id: 'dungeon', label: '秘境/巢穴', icon: 'dungeon', badge: '巢', mode: 'delta', val: -22, sanctuary: false },
  { id: 'marker', label: '纯地理标记', icon: 'marker', badge: '标', mode: 'inherit', val: 0, sanctuary: false }
]);

const AW_LM_KIND_BY_ID = Object.freeze(Object.fromEntries(AW_LM_KINDS.map(k => [k.id, k])));

const AW_LM_ICON_KEYS = Object.freeze(['pin', 'castle', 'anchor', 'forest', 'peak', 'arcane_orb', 'crossed_swords', 'camp']);
const AW_LM_ICON_GLYPHS = Object.freeze(Object.fromEntries(AW_LM_ICON_KEYS.map(key => [key, renderUiIcon(key, 15)])));
const LEGACY_LANDMARK_EMOJI_TO_ICON = Object.freeze({
  '\u{1F4CC}': 'pin', '\u{1F3F0}': 'castle', '\u{2693}': 'anchor', '\u{1F332}': 'forest',
  '\u{26F0}': 'peak', '\u{1F52E}': 'arcane_orb', '\u{2694}': 'crossed_swords', '\u{26FA}': 'camp'
});
const AW_LM_KIND_ICONS = Object.freeze({
  camp: 'camp', outpost: 'crossed_swords', town: 'castle', sanctuary: 'arcane_orb',
  ruins: 'peak', dungeon: 'arcane_orb', marker: 'pin'
});

function awLmIconKey(icon, kind) {
  return LEGACY_LANDMARK_EMOJI_TO_ICON[icon] || (AW_LM_ICON_GLYPHS[icon] ? icon : AW_LM_KIND_ICONS[kind]) || 'pin';
}

function awLmEstimateNoteTokens(name, kindLabel, notes) {
  const cleanNotes = String(notes || '').trim().slice(0, 45);
  if (!cleanNotes) return 0;
  const line = `[当前驻点] ${String(name || '未命名地标').trim()}（${kindLabel || '标记'}｜${cleanNotes}）`;
  let cjk = 0, other = 0;
  for (const ch of line) {
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch)) cjk++;
    else other++;
  }
  return Math.max(1, Math.round(cjk * 1.15 + other * 0.35));
}

function awLmCornerGripHtml(target, title) {
  return `<div class="aw-pop-foot"><div class="aw-resize-grip" data-aw-resize="${esc(target)}" title="${esc(title || '自由拖角调整宽高 · 双击还原默认')}">↙</div><span class="aw-pop-foot-hint">拖角缩放 · 双击还原</span></div>`;
}

function awLmCreateDefaultDraft(point) {
  const pt = point && typeof point === 'object' ? point : {};
  const nx = Number.isFinite(Number(pt.nx)) ? Math.round(clampUi(Number(pt.nx), 0, 1) * 1e4) / 1e4 : 0.5;
  const ny = Number.isFinite(Number(pt.ny)) ? Math.round(clampUi(Number(pt.ny), 0, 1) * 1e4) / 1e4 : 0.5;
  return {
    id: '',
    name: '',
    aliasesText: '',
    nx,
    ny,
    geoMode: pt.geoMode === 'manual' ? 'manual' : 'auto',
    regionId: pt.regionId || '',
    subRegionId: pt.subRegionId || '',
    kind: 'camp',
    icon: 'camp',
    safetyMode: 'delta',
    safetyValue: 15,
    sanctuary: false,
    pinToPrompt: true,
    notes: '',
    pinnedPermanent: false,
    customTags: [],
    extraProps: {},
    _safetyTouched: false
  };
}

function createMapCustomLandmarks(ctx) {
  const c = ctx || {};
  const MAP_IMG_W = Number.isFinite(c.imgW) ? c.imgW : 4864;
  const MAP_IMG_H = Number.isFinite(c.imgH) ? c.imgH : 2774;
  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};
  const getHost = () => (typeof c.getHost === 'function' ? c.getHost() : c.host) || (typeof window !== 'undefined' ? window : null);

  let mountedAnchor = null;
  let mountedCanvas = null;
  let mountedDoc = null;
  let storeUnsub = null;
  let rafId = null;
  let lastKnownFloor = undefined;
  let lastKnownChatSig = '';
  let cachedItems = [];
  const pinElById = new Map();

  const state = {
    mode: 'book', // 'edit' | 'book'
    draft: awLmCreateDefaultDraft(),
    pendingDeleteId: '',
    errorMsg: '',
    statusMsg: '',
    exportText: '',
    importOpen: false,
    importText: '',
    importMode: 'merge',
    importPreview: null,
    flashPinId: '',
    dragPreviewNorm: null,
    placementDown: null
  };

  function getEnvApi() {
    const opts = getOpts();
    return (opts && opts.api && opts.api.environment) || null;
  }

  function queryEffectiveGeo() {
    const env = getEnvApi();
    if (env && typeof env.getEffectiveGeo === 'function') {
      try { return env.getEffectiveGeo(); } catch (e) { /* fallback */ }
    }
    if (typeof getEffectiveGeo === 'function') {
      try { return getEffectiveGeo(); } catch (e) { /* fallback */ }
    }
    return {
      regions: REGIONS,
      regionById: REGION_BY_ID,
      subRegionById: SUBREGION_BY_ID,
      subRegionRedirects: {}
    };
  }

  function queryLocatePoint(nx, ny) {
    const env = getEnvApi();
    const fn = (env && typeof env.locateNormalizedPoint === 'function')
      ? env.locateNormalizedPoint
      : (typeof locateNormalizedPoint === 'function' ? locateNormalizedPoint : null);
    if (fn) {
      try { return fn(nx, ny); } catch (e) { /* fallback */ }
    }
    const r0 = REGIONS[0] || { id: 'augustium', subRegions: [{ id: 'augustium_capital' }] };
    return { regionId: r0.id, subRegionId: (r0.subRegions[0] && r0.subRegions[0].id) || '', source: 'anchor' };
  }

  function querySubRegionShape(subId) {
    const env = getEnvApi();
    const fn = (env && typeof env.getSubRegionShape === 'function')
      ? env.getSubRegionShape
      : (typeof getSubRegionShape === 'function' ? getSubRegionShape : null);
    if (fn && subId) {
      try { return fn(subId); } catch (e) { /* fallback */ }
    }
    return null;
  }

  function resolveInteriorPointForSubRegion(subId) {
    const shape = querySubRegionShape(subId);
    if (!shape) {
      const sr = SUBREGION_BY_ID[subId];
      const reg = (sr && REGION_BY_ID[sr.regionId]) || REGIONS[0] || { nx: 0.5, ny: 0.5 };
      return [Number(reg.nx) || 0.5, Number(reg.ny) || 0.5];
    }
    const [cx, cy] = Array.isArray(shape.centroid) ? shape.centroid : [0.5, 0.5];
    const check = queryLocatePoint(cx, cy);
    if (check && check.subRegionId === subId) {
      return [Math.round(cx * 1e4) / 1e4, Math.round(cy * 1e4) / 1e4];
    }
    const poly = Array.isArray(shape.polygon) ? shape.polygon : [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const cPt = poly[(i + 2) % poly.length];
      const candidates = [
        [0.75 * cx + 0.25 * a[0], 0.75 * cy + 0.25 * a[1]],
        [(a[0] + b[0] + cx) / 3, (a[1] + b[1] + cy) / 3],
        [(a[0] + b[0] + cPt[0]) / 3, (a[1] + b[1] + cPt[1]) / 3],
        [0.5 * a[0] + 0.5 * cx, 0.5 * a[1] + 0.5 * cy]
      ];
      for (const [tx, ty] of candidates) {
        const x = clampUi(tx, 0, 1);
        const y = clampUi(ty, 0, 1);
        const loc = queryLocatePoint(x, y);
        if (loc && loc.subRegionId === subId) {
          return [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4];
        }
      }
    }
    return [Math.round(clampUi(cx, 0, 1) * 1e4) / 1e4, Math.round(clampUi(cy, 0, 1) * 1e4) / 1e4];
  }

  function toCanvasPx(nx, ny) {
    if (typeof c.toCanvasPx === 'function') return c.toCanvasPx(nx, ny);
    const UI = getUI();
    return [
      (UI.k || 0) * (nx * MAP_IMG_W) + (UI.ox || 0),
      (UI.k || 0) * (ny * MAP_IMG_H) + (UI.oy || 0)
    ];
  }

  function queryActiveLandmarksList() {
    const UI = getUI();
    const env = getEnvApi();
    if (!env) return [];
    const listFn = (env.landmarks && typeof env.landmarks.list === 'function')
      ? env.landmarks.list
      : (typeof env.listLandmarks === 'function' ? env.listLandmarks : null);
    if (!listFn) return [];
    try {
      const arg = (UI.msgId != null && Number.isSafeInteger(Number(UI.msgId)) && Number(UI.msgId) >= 0)
        ? { maxMsgId: Number(UI.msgId) }
        : {};
      const res = listFn(arg);
      return Array.isArray(res) ? res : [];
    } catch (e) {
      return [];
    }
  }

  function queryPreviewLandmark(draftObj) {
    const env = getEnvApi();
    const previewFn = (env && env.landmarks && typeof env.landmarks.preview === 'function')
      ? env.landmarks.preview
      : (env && typeof env.previewLandmark === 'function' ? env.previewLandmark : null);
    const payload = buildDraftPayload(draftObj, true);
    if (previewFn) {
      try {
        return { ok: true, data: previewFn(payload) };
      } catch (err) {
        return { ok: false, error: (err && err.message) || String(err) };
      }
    }
    const loc = payload.geoMode === 'manual' && payload.subRegionId
      ? { regionId: payload.regionId, subRegionId: payload.subRegionId }
      : queryLocatePoint(payload.nx, payload.ny);
    const geo = queryEffectiveGeo();
    const reg = (geo.regionById && geo.regionById[loc.regionId]) || REGION_BY_ID[loc.regionId] || REGIONS[0] || {};
    const baseEq = 55;
    const eq = payload.sanctuary
      ? 100
      : (payload.safetyMode === 'inherit'
        ? baseEq
        : (payload.safetyMode === 'delta'
          ? clampUi(baseEq + Number(payload.safetyValue || 0), 5, 96)
          : clampUi(Number(payload.safetyValue || 68), 5, 96)));
    return {
      ok: true,
      data: {
        regionId: loc.regionId,
        subRegionId: loc.subRegionId,
        bindingStatus: 'valid',
        baseEquilibrium: baseEq,
        equilibrium: eq,
        gateMode: payload.sanctuary ? 'sanctuary' : (payload.kind === 'town' ? 'city' : 'wild'),
        maxSize: payload.kind === 'town' ? 'medium' : 'colossal',
        locationText: `${reg.shortName || reg.id || '阿斯塔利亚'}·${payload.name || '未命名地标'}`
      }
    };
  }

  function buildDraftPayload(d, forPreview) {
    const src = d || state.draft;
    const rawName = String(src.name || '').trim() || (forPreview ? '新驻点' : '');
    const aliases = String(src.aliasesText || '')
      .split(/[,，、/｜|\n]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    const nx = Number.isFinite(Number(src.nx)) ? Math.round(clampUi(Number(src.nx), 0, 1) * 1e4) / 1e4 : 0.5;
    const ny = Number.isFinite(Number(src.ny)) ? Math.round(clampUi(Number(src.ny), 0, 1) * 1e4) / 1e4 : 0.5;
    const geoMode = src.geoMode === 'manual' ? 'manual' : 'auto';
    let regionId = src.regionId || '';
    let subRegionId = src.subRegionId || '';
    if (geoMode === 'auto' || !subRegionId) {
      const loc = queryLocatePoint(nx, ny);
      regionId = loc.regionId;
      subRegionId = loc.subRegionId;
    } else {
      const geo = queryEffectiveGeo();
      const sr = geo.subRegionById && geo.subRegionById[subRegionId];
      if (sr) regionId = sr.regionId;
    }
    const kindMeta = AW_LM_KIND_BY_ID[src.kind] || AW_LM_KINDS[0];
    const safetyMode = ['inherit', 'delta', 'override'].includes(src.safetyMode) ? src.safetyMode : kindMeta.mode;
    let safetyValue = Number(src.safetyValue);
    if (!Number.isFinite(safetyValue)) safetyValue = kindMeta.val;
    if (safetyMode === 'inherit') safetyValue = 0;
    else if (safetyMode === 'delta') safetyValue = clampUi(Math.round(safetyValue), -30, 35);
    else if (safetyMode === 'override') safetyValue = clampUi(Math.round(safetyValue), 5, 95);

    const out = {
      name: rawName,
      aliases,
      nx,
      ny,
      geoMode,
      regionId,
      subRegionId,
      kind: kindMeta.id,
      icon: src.icon || kindMeta.icon,
      safetyMode,
      safetyValue,
      sanctuary: kindMeta.id === 'sanctuary' || Boolean(src.sanctuary),
      pinToPrompt: src.pinToPrompt !== false,
      notes: String(src.notes || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 45),
      pinnedPermanent: Boolean(src.pinnedPermanent)
    };
    if (Array.isArray(src.customTags) && src.customTags.length) {
      out.customTags = src.customTags.slice();
    }
    if (src.extraProps && typeof src.extraProps === 'object' && Object.keys(src.extraProps).length) {
      out.extraProps = Object.assign({}, src.extraProps);
    }
    return out;
  }

  function syncLassoPassthrough() {
    const UI = getUI();
    const hostEl = UI.customPinsHost;
    if (!hostEl) return;
    const lassoActive = Boolean(UI.lassoOpen && (UI.lassoMode || UI.geoAuditMode));
    if (hostEl.classList && typeof hostEl.classList.toggle === 'function') {
      hostEl.classList.toggle('is-lasso-passthrough', lassoActive);
    } else {
      const base = 'aw-custom-pins-layer';
      hostEl.className = lassoActive ? `${base} is-lasso-passthrough` : base;
    }
    if (hostEl.style) {
      hostEl.style.opacity = lassoActive ? '0.45' : '';
    }
    pinElById.forEach(pinEl => {
      if (pinEl && pinEl.style) {
        pinEl.style.pointerEvents = lassoActive ? 'none' : 'auto';
      }
    });
  }

  function isPinsLayerVisible() {
    const UI = getUI();
    const mode = UI.landmarkDisplayMode || 'always';
    if (mode === 'hidden') return false;
    if (mode === 'near') {
      const canvas = UI.canvas || mountedCanvas;
      const cw = (canvas && (canvas.clientWidth || canvas.offsetWidth)) || 1200;
      const baseK = cw / MAP_IMG_W;
      const ratio = baseK > 0 ? ((UI.k || 0) / baseK) : 1;
      return ratio >= 1.5;
    }
    return true;
  }

  // 60fps hot path: ONLY updates transform / visibility from cached items & UI.k / UI.ox / UI.oy
  function position() {
    const UI = getUI();
    const hostEl = UI.customPinsHost;
    if (!hostEl) return;

    if (!cachedItems.length || !isPinsLayerVisible()) {
      if (hostEl.style && hostEl.style.display !== 'none') {
        hostEl.style.display = 'none';
      }
      return;
    }
    if (hostEl.style && hostEl.style.display !== 'block') {
      hostEl.style.display = 'block';
    }

    const canvas = UI.canvas || mountedCanvas;
    const offX = (canvas && Number.isFinite(canvas.offsetLeft)) ? canvas.offsetLeft : 0;
    const offY = (canvas && Number.isFinite(canvas.offsetTop)) ? canvas.offsetTop : 0;

    for (let i = 0; i < cachedItems.length; i++) {
      const lm = cachedItems[i];
      const pinEl = pinElById.get(lm.id);
      if (!pinEl) continue;
      const isDraggingThis = UI.landmarkDraggingId === lm.id && Array.isArray(state.dragPreviewNorm);
      const nx = isDraggingThis ? state.dragPreviewNorm[0] : lm.nx;
      const ny = isDraggingThis ? state.dragPreviewNorm[1] : lm.ny;
      const [cx, cy] = toCanvasPx(nx, ny);
      const px = cx + offX;
      const py = cy + offY;
      const tf = `translate3d(${px.toFixed(2)}px, ${py.toFixed(2)}px, 0)`;
      if (pinEl._awLastTf !== tf) {
        pinEl._awLastTf = tf;
        if (pinEl.style) pinEl.style.transform = tf;
      }
    }
  }

  function reconcilePinDomNodes() {
    const UI = getUI();
    const hostEl = UI.customPinsHost;
    const doc = UI.doc || mountedDoc;
    if (!hostEl || !doc) return;

    const geo = queryEffectiveGeo();
    const nextIds = new Set(cachedItems.map(x => x.id));

    for (const [oldId, el] of pinElById.entries()) {
      if (!nextIds.has(oldId)) {
        try { if (typeof el.remove === 'function') el.remove(); } catch (e) { /* ignore */ }
        pinElById.delete(oldId);
      }
    }

    const lassoActive = Boolean(UI.lassoOpen && (UI.lassoMode || UI.geoAuditMode));
    const hereLmId = UI.snapshot && UI.snapshot.location && UI.snapshot.location.landmark && UI.snapshot.location.landmark.id;

    cachedItems.forEach(lm => {
      let pinEl = pinElById.get(lm.id);
      const isNew = !pinEl;
      if (isNew) {
        pinEl = doc.createElement('button');
        pinEl.type = 'button';
        pinEl.setAttribute('data-aw-lm-pin', lm.id);
        pinEl.setAttribute('data-aw-lm-id', lm.id);
        pinElById.set(lm.id, pinEl);
        bindPinEvents(pinEl, lm.id);
        hostEl.appendChild(pinEl);
      }

      const sr = geo.subRegionById && geo.subRegionById[lm.subRegionId];
      const reg = geo.regionById && geo.regionById[lm.regionId];
      const subLabel = lm.bindingStatus === 'unresolved'
        ? '归属失效'
        : `${(reg && reg.shortName) || lm.regionId || ''} · ${(sr && sr.name) || lm.subRegionId || ''}`;
      const glyph = AW_LM_ICON_GLYPHS[awLmIconKey(lm.icon, lm.kind)];
      const isActive = UI.landmarkPopOpen && !state.mode.startsWith('book') && state.draft.id === lm.id;
      const isDragging = UI.landmarkDraggingId === lm.id;
      const isFlash = state.flashPinId === lm.id;
      const isHere = hereLmId === lm.id;

      const cls = [
        'aw-custom-pin',
        `aw-custom-pin--${lm.kind || 'marker'}`,
        isActive ? 'is-active' : '',
        isDragging ? 'is-dragging' : '',
        isFlash ? 'is-flash' : '',
        isHere ? 'is-here' : '',
        lm.bindingStatus === 'unresolved' ? 'is-unresolved' : ''
      ].filter(Boolean).join(' ');

      if (pinEl.className !== cls) {
        pinEl.className = cls;
        if (typeof pinEl.setAttribute === 'function') pinEl.setAttribute('class', cls);
      }
      if (pinEl.style) {
        pinEl.style.pointerEvents = lassoActive ? 'none' : 'auto';
      }
      pinEl.title = `${lm.name}（${subLabel}）`;
      const html = `<span class="aw-custom-pin-anchor"><span class="aw-custom-pin-head">${esc(glyph)}</span><span class="aw-custom-pin-tip"></span></span><span class="aw-custom-pin-label"><b>${esc(lm.name)}</b><small>${esc(subLabel)}</small></span>`;
      if (pinEl._awLastHtml !== html) {
        pinEl._awLastHtml = html;
        pinEl.innerHTML = html;
      }
    });

    syncLassoPassthrough();
    position();
  }

  function bindPinEvents(pinEl, lmId) {
    let downPt = null;
    let dragging = false;

    const onDown = ev => {
      const UI = getUI();
      if (UI.lassoOpen && (UI.lassoMode || UI.geoAuditMode)) return;
      if (ev.button != null && ev.button !== 0) return;
      if (ev.stopPropagation) ev.stopPropagation();

      if (UI.landmarkDraggingId === lmId) {
        if (ev.preventDefault) ev.preventDefault();
        dragging = true;
        downPt = { x: ev.clientX, y: ev.clientY };
        if (ev.pointerId != null && typeof pinEl.setPointerCapture === 'function') {
          try { pinEl.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
        }
        return;
      }
      downPt = { x: ev.clientX, y: ev.clientY };
    };

    const onMove = ev => {
      const UI = getUI();
      if (!dragging || UI.landmarkDraggingId !== lmId) return;
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.preventDefault) ev.preventDefault();
      const pxPy = clientToCanvasPx(UI, ev.clientX, ev.clientY);
      if (!pxPy) return;
      const norm = canvasPxToNorm(UI, pxPy[0], pxPy[1], MAP_IMG_W, MAP_IMG_H);
      if (!norm) return;
      state.dragPreviewNorm = norm;
      state.draft.nx = norm[0];
      state.draft.ny = norm[1];
      if (state.draft.geoMode !== 'manual') {
        const loc = queryLocatePoint(norm[0], norm[1]);
        state.draft.regionId = loc.regionId;
        state.draft.subRegionId = loc.subRegionId;
      }
      position();
      updatePopPreviewInPlace();
    };

    const onUp = ev => {
      const UI = getUI();
      if (dragging && UI.landmarkDraggingId === lmId) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.pointerId != null && typeof pinEl.releasePointerCapture === 'function') {
          try { pinEl.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
        }
        dragging = false;
        state.dragPreviewNorm = null;
        renderPop(true);
        return;
      }
      if (downPt) {
        const dist = Math.hypot((ev.clientX || 0) - downPt.x, (ev.clientY || 0) - downPt.y);
        downPt = null;
        if (dist <= 6) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          openEdit(lmId);
        }
      }
    };

    pinEl.onpointerdown = onDown;
    pinEl.onpointermove = onMove;
    pinEl.onpointerup = onUp;
    pinEl.onclick = ev => {
      const UI = getUI();
      if (UI.lassoOpen && (UI.lassoMode || UI.geoAuditMode)) return;
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (!dragging) openEdit(lmId);
    };
  }

  function refresh() {
    const UI = getUI();
    const curChatSig = `${UI.snapshot && UI.snapshot.seed ? UI.snapshot.seed : ''}`;
    if (lastKnownChatSig && curChatSig && curChatSig !== lastKnownChatSig) {
      // Chat switch: clear active placement, dragging, stale editor & status
      cancelPlacement();
      UI.landmarkDraggingId = '';
      state.dragPreviewNorm = null;
      state.errorMsg = '';
      state.statusMsg = '';
      state.importPreview = null;
      if (UI.landmarkPopOpen && state.mode === 'edit' && state.draft.id) {
        UI.landmarkPopOpen = false;
      }
    }
    lastKnownChatSig = curChatSig;
    lastKnownFloor = UI.msgId;

    cachedItems = queryActiveLandmarksList();
    UI.activeLandmarksCount = cachedItems.length;

    if (UI.landmarkPopOpen && state.mode === 'edit' && state.draft.id) {
      const stillExists = cachedItems.find(x => x.id === state.draft.id);
      if (!stillExists) {
        state.mode = 'book';
        state.draft = awLmCreateDefaultDraft();
        UI.landmarkDraggingId = '';
      }
    }

    reconcilePinDomNodes();
    if (UI.landmarkPopOpen) renderPop(false);
  }

  function scheduleRefresh() {
    const UI = getUI();
    const doc = UI.doc || mountedDoc;
    const Win = (doc && doc.defaultView) || getHost();
    if (rafId != null) return;
    if (Win && typeof Win.requestAnimationFrame === 'function') {
      rafId = Win.requestAnimationFrame(() => {
        rafId = null;
        refresh();
      });
    } else {
      refresh();
    }
  }

  function syncPlacementBanner() {
    const UI = getUI();
    const banner = UI.landmarkBanner;
    if (!banner) return;
    if (!UI.landmarkPlacementActive) {
      banner.style.display = 'none';
      return;
    }
    banner.style.display = 'flex';
    const html = `<span>点击地图任意位置安放地标 · 按 Esc 取消</span><button type="button" class="aw-chip" data-aw-lm-cancel-place="1">取消</button>`;
    if (banner._awLastHtml !== html) {
      banner._awLastHtml = html;
      banner.innerHTML = html;
      const btn = banner.querySelector('[data-aw-lm-cancel-place="1"]');
      if (btn) {
        btn.onclick = ev => {
          ev.stopPropagation();
          cancelPlacement();
        };
      }
    }
  }

  function startPlacement() {
    const UI = getUI();
    if (UI.lassoOpen) return false;
    UI.landmarkPlacementActive = true;
    UI.landmarkDraggingId = '';
    state.placementDown = null;
    if (UI.canvas && UI.canvas.style) UI.canvas.style.cursor = 'crosshair';
    if (UI.badgesHost && UI.badgesHost.style) UI.badgesHost.style.pointerEvents = 'none';
    syncPlacementBanner();
    if (typeof c.renderToolbar === 'function') c.renderToolbar(true);
    return true;
  }

  function cancelPlacement() {
    const UI = getUI();
    if (!UI.landmarkPlacementActive && !state.placementDown) return;
    UI.landmarkPlacementActive = false;
    state.placementDown = null;
    if (UI.canvas && UI.canvas.style && UI.canvas.style.cursor === 'crosshair') {
      UI.canvas.style.cursor = '';
    }
    if (UI.badgesHost && UI.badgesHost.style) UI.badgesHost.style.pointerEvents = '';
    syncPlacementBanner();
    if (typeof c.renderToolbar === 'function') c.renderToolbar(true);
  }

  function openCreate(point) {
    const UI = getUI();
    cancelPlacement();
    if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels('landmark');
    UI.landmarkPopOpen = true;
    UI.landmarkBookMode = false;
    UI.landmarkDraggingId = '';
    state.mode = 'edit';
    state.pendingDeleteId = '';
    state.errorMsg = '';
    state.statusMsg = '';
    state.draft = awLmCreateDefaultDraft(point);
    const loc = (state.draft.geoMode === 'manual' && state.draft.subRegionId)
      ? { regionId: state.draft.regionId, subRegionId: state.draft.subRegionId }
      : queryLocatePoint(state.draft.nx, state.draft.ny);
    state.draft.regionId = loc.regionId;
    state.draft.subRegionId = loc.subRegionId;
    renderPop(true);
    if (typeof c.renderAll === 'function') c.renderAll(true);
  }

  function openCreateForCurrentSubRegion(preferredSubId, preferredRegionId) {
    const UI = getUI();
    const geo = queryEffectiveGeo();
    let targetSubId = preferredSubId || UI.activeHighlightSubId || '';
    if (!targetSubId || !(geo.subRegionById && geo.subRegionById[targetSubId])) {
      const rid = preferredRegionId || UI.subRegRegionId || UI.selectedRegionId || (UI.snapshot && UI.snapshot.location && UI.snapshot.location.regionId) || (geo.regions[0] && geo.regions[0].id) || '';
      const reg = (geo.regionById && geo.regionById[rid]) || geo.regions[0];
      const snapSubId = UI.snapshot && UI.snapshot.location && UI.snapshot.location.subRegionId;
      if (snapSubId && reg && (reg.subRegions || []).some(s => s.id === snapSubId)) {
        targetSubId = snapSubId;
      } else if (reg && Array.isArray(reg.subRegions) && reg.subRegions[0]) {
        targetSubId = reg.subRegions[0].id;
      }
    }
    const [nx, ny] = resolveInteriorPointForSubRegion(targetSubId);
    const sr = geo.subRegionById && geo.subRegionById[targetSubId];
    openCreate({
      nx,
      ny,
      regionId: (sr && sr.regionId) || preferredRegionId || '',
      subRegionId: targetSubId
    });
  }

  function openEdit(id) {
    const UI = getUI();
    cancelPlacement();
    const env = getEnvApi();
    const getFn = (env && env.landmarks && typeof env.landmarks.get === 'function')
      ? env.landmarks.get
      : (env && typeof env.getLandmark === 'function' ? env.getLandmark : null);
    const arg = (UI.msgId != null && Number.isSafeInteger(Number(UI.msgId)) && Number(UI.msgId) >= 0)
      ? { maxMsgId: Number(UI.msgId) }
      : {};
    const lm = (getFn ? getFn(id, arg) : null) || cachedItems.find(x => x.id === id);
    if (!lm) return false;

    if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels('landmark');
    UI.landmarkPopOpen = true;
    UI.landmarkBookMode = false;
    UI.landmarkEditingId = lm.id;
    UI.landmarkDraggingId = '';
    state.mode = 'edit';
    state.pendingDeleteId = '';
    state.errorMsg = '';
    state.statusMsg = '';
    state.draft = {
      id: lm.id,
      name: lm.name || '',
      aliasesText: Array.isArray(lm.aliases) ? lm.aliases.join('、') : '',
      nx: Number(lm.nx) || 0.5,
      ny: Number(lm.ny) || 0.5,
      geoMode: lm.geoMode === 'manual' ? 'manual' : 'auto',
      regionId: lm.regionId || '',
      subRegionId: lm.subRegionId || '',
      bindingStatus: lm.bindingStatus || 'valid',
      kind: lm.kind || 'camp',
      icon: lm.icon || 'camp',
      safetyMode: lm.safetyMode || 'delta',
      safetyValue: Number.isFinite(Number(lm.safetyValue)) ? Number(lm.safetyValue) : 0,
      sanctuary: Boolean(lm.sanctuary),
      pinToPrompt: lm.pinToPrompt !== false,
      notes: lm.notes || '',
      pinnedPermanent: Boolean(lm.pinnedPermanent),
      createdAtMsgId: lm.createdAtMsgId,
      customTags: Array.isArray(lm.customTags) ? lm.customTags.slice() : [],
      extraProps: (lm.extraProps && typeof lm.extraProps === 'object') ? Object.assign({}, lm.extraProps) : {},
      _safetyTouched: true
    };
    reconcilePinDomNodes();
    renderPop(true);
    return true;
  }

  function openBook() {
    const UI = getUI();
    cancelPlacement();
    if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels('landmark');
    UI.landmarkPopOpen = true;
    UI.landmarkBookMode = true;
    UI.landmarkDraggingId = '';
    state.mode = 'book';
    state.pendingDeleteId = '';
    state.errorMsg = '';
    state.statusMsg = '';
    refresh();
    renderPop(true);
  }

  function closePop() {
    const UI = getUI();
    UI.landmarkPopOpen = false;
    UI.landmarkDraggingId = '';
    state.dragPreviewNorm = null;
    if (UI.landmarkPop && UI.landmarkPop.style) UI.landmarkPop.style.display = 'none';
    reconcilePinDomNodes();
    if (typeof c.renderAll === 'function') c.renderAll(true);
  }

  function focusLandmarkOnMap(lm) {
    if (!lm) return;
    const UI = getUI();
    state.flashPinId = lm.id;
    if (lm.subRegionId && lm.bindingStatus !== 'unresolved') {
      UI.subRegHighlightOn = true;
      UI.activeHighlightSubId = lm.subRegionId;
      UI.activeHighlightRegionAll = false;
      if (lm.regionId) UI.subRegRegionId = lm.regionId;
    }
    let panned = false;
    const viewer = UI._hookedOsdViewer || UI.osdViewer || (UI.canvas && (UI.canvas._osdViewer || UI.canvas.viewer));
    if (viewer && viewer.viewport && typeof viewer.viewport.panTo === 'function') {
      try {
        if (typeof viewer.viewport.imageToViewportCoordinates === 'function') {
          const vpPt = viewer.viewport.imageToViewportCoordinates(lm.nx * MAP_IMG_W, lm.ny * MAP_IMG_H);
          viewer.viewport.panTo(vpPt, false);
          panned = true;
        } else {
          viewer.viewport.panTo({ x: lm.nx, y: lm.ny * (MAP_IMG_H / MAP_IMG_W) }, false);
          panned = true;
        }
      } catch (e) { panned = false; }
    }
    state.statusMsg = panned
      ? `✓ 已平滑聚焦并高亮「${lm.name}」`
      : `✓ 已在当前地图高亮闪烁「${lm.name}」`;
    reconcilePinDomNodes();
    if (c.subRegionHighlight && typeof c.subRegionHighlight.renderGeoOverlay === 'function') {
      c.subRegionHighlight.renderGeoOverlay();
    }
    renderPop(true);
  }

  function updatePopPreviewInPlace() {
    const UI = getUI();
    const pop = UI.landmarkPop;
    if (!pop || typeof pop.querySelector !== 'function') return;
    const d = state.draft;
    const coordEl = pop.querySelector('[data-aw-lm-coord-text="1"]');
    const geo = queryEffectiveGeo();
    const reg = (geo.regionById && geo.regionById[d.regionId]) || REGION_BY_ID[d.regionId];
    const sr = (geo.subRegionById && geo.subRegionById[d.subRegionId]) || SUBREGION_BY_ID[d.subRegionId];
    if (coordEl) {
      coordEl.textContent = `坐标 (${Number(d.nx).toFixed(4)}, ${Number(d.ny).toFixed(4)}) · 归属：${(reg && reg.shortName) || d.regionId || '未知'} · ${(sr && sr.name) || d.subRegionId || '未定'}`;
    }
    const prevRes = queryPreviewLandmark(d);
    const seqEl = pop.querySelector('[data-aw-lm-seq-preview="1"]');
    if (seqEl && prevRes.ok && prevRes.data) {
      const pv = prevRes.data;
      const gateLbl = pv.gateMode === 'sanctuary'
        ? '结界庇护 0%'
        : (pv.gateMode === 'city' ? `聚落 4% · 限体型 ${pv.maxSize}` : '野外 34%');
      seqEl.textContent = `Seq: ${Math.round(pv.baseEquilibrium)} → ${Math.round(pv.equilibrium)}（${gateLbl}）`;
    }
  }

  function buildImportPreviewSummary(rawJson, mode) {
    let parsed;
    try {
      parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    } catch (e) {
      return { ok: false, error: 'JSON 格式不合法，无法解析' };
    }
    const items = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.items) ? parsed.items : null);
    if (!items) return { ok: false, error: '未找到 items 数组' };
    const curNames = new Map(cachedItems.map(x => [String(x.name || '').trim().toLowerCase(), x]));
    let added = 0, sameOrUpdate = 0, conflicts = 0;
    const seenInBatch = new Set();
    for (const it of items) {
      const nm = String((it && it.name) || '').trim();
      const key = nm.toLowerCase();
      if (!nm || seenInBatch.has(key)) {
        conflicts++;
        continue;
      }
      seenInBatch.add(key);
      if (curNames.has(key)) {
        const existing = curNames.get(key);
        const isIdentical = Math.abs(Number(existing.nx) - Number(it.nx)) < 1e-4 &&
          Math.abs(Number(existing.ny) - Number(it.ny)) < 1e-4 &&
          existing.kind === (it.kind || 'marker');
        if (mode === 'replace' || isIdentical) sameOrUpdate++;
        else conflicts++;
      } else {
        added++;
      }
    }
    return {
      ok: true,
      total: items.length,
      added,
      sameOrUpdate,
      conflicts,
      replacingCount: mode === 'replace' ? cachedItems.length : 0
    };
  }

  function renderPop(force) {
    const UI = getUI();
    const pop = UI.landmarkPop;
    if (!pop) return;
    if (!UI.landmarkPopOpen) {
      pop.style.display = 'none';
      return;
    }
    pop.style.display = 'flex';
    if (pop.style && typeof pop.style.setProperty === 'function') {
      pop.style.setProperty('--aw-font-scale', String(UI.fontScale || 1));
      pop.style.setProperty('--aw-window-width', `${num(UI.landmarkWidth, 348)}px`);
      pop.style.setProperty('--aw-window-height', `${num(UI.landmarkHeight, 490)}px`);
    }

    const geo = queryEffectiveGeo();
    let bodyHtml = '';

    if (state.mode === 'book') {
      const byRegion = new Map();
      const unresolvedList = [];
      (geo.regions || REGIONS).forEach(r => byRegion.set(r.id, { reg: r, list: [] }));
      cachedItems.forEach(lm => {
        if (lm.bindingStatus === 'unresolved' || !byRegion.has(lm.regionId)) {
          unresolvedList.push(lm);
        } else {
          byRegion.get(lm.regionId).list.push(lm);
        }
      });

      const sections = [];
      if (unresolvedList.length > 0) {
        const rows = unresolvedList.map(lm =>
          `<div class="aw-subreg-row" data-aw-lm-book-row="${esc(lm.id)}" style="cursor:pointer;border-color:rgba(217,119,6,0.55)">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <b>${esc(lm.name)} <span class="aw-tag-pill aw-tag-pill--warn">归属失效，需重选</span></b>
              <button type="button" class="aw-chip" data-aw-lm-book-edit="${esc(lm.id)}">修复归属</button>
            </div>
            <div class="aw-note-muted" style="font-size:10px">原绑定子区 ${esc(lm.subRegionId)} · (${Number(lm.nx).toFixed(3)}, ${Number(lm.ny).toFixed(3)})</div>
          </div>`
        ).join('');
        sections.push(`<div class="aw-lore-sec" style="padding:6px 8px"><div class="aw-lore-lbl" style="color:#b45309">归属失效（需重选子区 · ${unresolvedList.length}）</div><div style="display:flex;flex-direction:column;gap:4px">${rows}</div></div>`);
      }

      byRegion.forEach(({ reg, list }) => {
        if (!list.length) return;
        const rows = list.map(lm => {
          const sr = geo.subRegionById && geo.subRegionById[lm.subRegionId];
          const glyph = AW_LM_ICON_GLYPHS[awLmIconKey(lm.icon, lm.kind)];
          const permTag = lm.pinnedPermanent ? '<span class="aw-tag-pill">常驻</span>' : `<span class="aw-tag-pill">#${lm.createdAtMsgId}楼</span>`;
          return `<div class="aw-subreg-row" data-aw-lm-book-row="${esc(lm.id)}" style="cursor:pointer">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <span><b>[${esc(glyph)}] ${esc(lm.name)}</b> ${permTag}</span>
              <button type="button" class="aw-chip" data-aw-lm-book-edit="${esc(lm.id)}">编辑</button>
            </div>
            <div class="aw-note-muted" style="font-size:10px">${esc((sr && sr.name) || lm.subRegionId)} · (${Number(lm.nx).toFixed(3)}, ${Number(lm.ny).toFixed(3)})${lm.notes ? ` · ${esc(lm.notes)}` : ''}</div>
          </div>`;
        }).join('');
        sections.push(`<div class="aw-lore-sec" style="padding:6px 8px"><div class="aw-lore-lbl">${esc(reg.shortName)} (${list.length})</div><div style="display:flex;flex-direction:column;gap:4px">${rows}</div></div>`);
      });

      const listContent = sections.length
        ? sections.join('')
        : '<div class="aw-note-muted" style="padding:12px;text-align:center">当前聊天存档尚未安放自建地标。<br>可点下方「+ 地图选点新建」或在子区抽屉点「+ 在此设驻点」。</div>';

      let importBoxHtml = '';
      if (state.importOpen) {
        const pv = state.importPreview;
        const pvHtml = pv
          ? (pv.ok
            ? `<div class="aw-lore-sec" data-aw-lm-import-preview="1" style="padding:5px 8px;font-size:10.5px;border-color:rgba(22,163,74,0.45)">
                <div><b>本存档导入预览</b>：共 <b>${pv.total}</b> 条 ｜ 将新增 <b>${pv.added}</b> 条 ｜ 同名跳过/更新 <b>${pv.sameOrUpdate}</b> 条 ｜ 冲突 <b>${pv.conflicts}</b> 条${pv.replacingCount ? ` ｜ 替换现有 <b>${pv.replacingCount}</b> 条` : ''}</div>
                <button type="button" class="aw-btn aw-btn--active aw-btn--mini" style="margin-top:4px" data-aw-lm-act="confirm-import">✓ 确认导入到本聊天存档</button>
              </div>`
            : `<div class="aw-tag-pill aw-tag-pill--warn" data-aw-lm-import-preview="error">${esc(pv.error)}</div>`)
          : '';
        importBoxHtml = `<div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:5px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:5px">
            <span class="aw-lore-lbl">导入地标 JSON 到当前聊天存档</span>
            <div class="aw-chip-row">
              <button type="button" class="aw-chip ${state.importMode === 'merge' ? 'aw-chip--on' : ''}" data-aw-lm-import-mode="merge">合并</button>
              <button type="button" class="aw-chip ${state.importMode === 'replace' ? 'aw-chip--on' : ''}" data-aw-lm-import-mode="replace">替换</button>
            </div>
          </div>
          <textarea class="aw-dev-ta" data-aw-lm-import-ta="1" placeholder="粘贴导出的 astaria.landmarks.v1 JSON…" style="min-height:68px;font-family:Consolas,monospace;font-size:10px">${esc(state.importText)}</textarea>
          <div style="display:flex;gap:5px">
            <button type="button" class="aw-chip aw-chip--on" data-aw-lm-act="preview-import">预览导入影响</button>
            <button type="button" class="aw-chip" data-aw-lm-act="toggle-import">收起</button>
          </div>
          ${pvHtml}
        </div>`;
      }

      bodyHtml = `<div class="aw-subreg-list" style="padding:8px 10px;display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-lm-act="start-placement">+ 地图选点新建</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lm-act="create-here">+ 当前子区设驻点</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lm-act="export-json">导出 JSON</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lm-act="toggle-import">导入 JSON</button>
        </div>
        ${state.errorMsg ? `<div class="aw-tag-pill aw-tag-pill--warn" data-aw-lm-error="1">${esc(state.errorMsg)}</div>` : ''}
        ${state.statusMsg ? `<div class="aw-note-muted" data-aw-lm-status="1" style="font-size:10px">${esc(state.statusMsg)}</div>` : ''}
        ${importBoxHtml}
        <div style="display:flex;flex-direction:column;gap:5px;max-height:310px;overflow-y:auto" data-aw-lm-book-list="1">${listContent}</div>
        ${state.exportText ? `<textarea class="aw-dev-ta" data-aw-lm-export-ta="1" readonly style="min-height:74px;font-family:Consolas,monospace;font-size:10px">${esc(state.exportText)}</textarea>` : ''}
      </div>`;
    } else {
      const d = state.draft;
      const kindChipsHtml = AW_LM_KINDS.map(k => {
        const on = d.kind === k.id;
        return `<button type="button" class="aw-chip ${on ? 'aw-chip--on' : ''}" data-aw-lm-kind="${esc(k.id)}" aria-pressed="${on ? 'true' : 'false'}">${esc(k.badge)} ${esc(k.label)}</button>`;
      }).join('');

      const reg = (geo.regionById && geo.regionById[d.regionId]) || REGION_BY_ID[d.regionId];
      const sr = (geo.subRegionById && geo.subRegionById[d.subRegionId]) || SUBREGION_BY_ID[d.subRegionId];
      const isUnresolved = d.geoMode === 'manual' && (!sr || d.bindingStatus === 'unresolved');
      const isRedirected = d.bindingStatus === 'redirected';

      const manualSelectOpts = (geo.regions || REGIONS).map(r => {
        const subOpts = (r.subRegions || []).map(s =>
          `<option value="${esc(s.id)}" ${s.id === d.subRegionId ? 'selected' : ''}>${esc(r.shortName)} · ${esc(s.name)}</option>`
        ).join('');
        return `<optgroup label="${esc(r.shortName)}">${subOpts}</optgroup>`;
      }).join('');

      const prevRes = queryPreviewLandmark(d);
      const pv = prevRes.ok ? prevRes.data : null;
      const gateLbl = pv
        ? (pv.gateMode === 'sanctuary'
          ? '结界庇护 0%'
          : (pv.gateMode === 'city' ? `聚落 4% · 限体型 ${pv.maxSize}` : '野外 34%'))
        : '推演中';
      const seqText = pv
        ? `Seq: ${Math.round(pv.baseEquilibrium)} → ${Math.round(pv.equilibrium)}（${gateLbl}）`
        : (prevRes.error || '预览不可用');

      const kindMeta = AW_LM_KIND_BY_ID[d.kind] || AW_LM_KINDS[0];
      const noteChars = [...String(d.notes || '')].length;
      const estTokens = awLmEstimateNoteTokens(d.name, kindMeta.label, d.notes);
      const isDraggingPin = UI.landmarkDraggingId && UI.landmarkDraggingId === d.id;

      const deleteBtnHtml = d.id
        ? (state.pendingDeleteId === d.id
          ? `<button type="button" class="aw-chip aw-chip--on" data-aw-lm-act="confirm-delete" style="color:#b91c1c;border-color:#dc2626">确认删除</button><button type="button" class="aw-chip" data-aw-lm-act="cancel-delete">取消</button>`
          : `<button type="button" class="aw-btn aw-btn--mini" data-aw-lm-act="request-delete" style="color:#b91c1c">删除</button>`)
        : '';

      bodyHtml = `<div class="aw-subreg-list" style="padding:8px 10px;display:flex;flex-direction:column;gap:6px">
        <div style="display:grid;grid-template-columns:1.1fr 1fr;gap:5px">
          <div>
            <label style="font-size:10px;font-weight:700">地标名称 (1..24字)*</label>
            <input type="text" class="aw-dev-inp" maxlength="24" placeholder="如：灰苇哨所营地" value="${esc(d.name)}" data-aw-lm-inp="name">
          </div>
          <div>
            <label style="font-size:10px;font-weight:700">简称/别名 (最多4个，顿号分隔)</label>
            <input type="text" class="aw-dev-inp" placeholder="如：灰苇营地、芦苇哨所" value="${esc(d.aliasesText)}" data-aw-lm-inp="aliases">
          </div>
        </div>
        <div>
          <label style="font-size:10px;font-weight:700">驻点类型 (7选1)</label>
          <div class="aw-chip-row" style="margin-top:2px">${kindChipsHtml}</div>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap">
            <span style="font-size:10.5px;font-weight:700" data-aw-lm-coord-text="1">坐标 (${Number(d.nx).toFixed(4)}, ${Number(d.ny).toFixed(4)}) · 归属：${esc((reg && reg.shortName) || d.regionId || '未知')} · ${esc((sr && sr.name) || d.subRegionId || '未定')}</span>
            ${d.id ? `<button type="button" class="aw-chip ${isDraggingPin ? 'aw-chip--on' : ''}" data-aw-lm-act="toggle-drag-pin">${isDraggingPin ? '✓ 拖动图钉中 (点此结束)' : '微调位置'}</button>` : ''}
          </div>
          ${isUnresolved ? `<div class="aw-tag-pill aw-tag-pill--warn" data-aw-lm-unresolved="1">归属失效，需重选（原绑定子区 ${esc(d.subRegionId)} 已移除）</div>` : ''}
          ${isRedirected ? `<div class="aw-tag-pill">↪ 原绑定子区已迁移，已自动跟随至 ${esc((sr && sr.name) || d.subRegionId)}</div>` : ''}
          <div class="aw-chip-row">
            <button type="button" class="aw-chip ${d.geoMode !== 'manual' ? 'aw-chip--on' : ''}" data-aw-lm-geomode="auto">自动坐标归属</button>
            <button type="button" class="aw-chip ${d.geoMode === 'manual' ? 'aw-chip--on' : ''}" data-aw-lm-geomode="manual">手动指定子区</button>
          </div>
          ${d.geoMode === 'manual' ? `<select class="aw-dev-sel" data-aw-lm-manual-sub="1"><option value="">-- 请选择有效归属子区 --</option>${manualSelectOpts}</select>` : ''}
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap">
            <span class="aw-lore-lbl">动态安全度均衡修正</span>
            <span class="aw-tag-pill" data-aw-lm-seq-preview="1">${esc(seqText)}</span>
          </div>
          <div class="aw-chip-row">
            <button type="button" class="aw-chip ${d.safetyMode === 'inherit' ? 'aw-chip--on' : ''}" data-aw-lm-smode="inherit">继承子区</button>
            <button type="button" class="aw-chip ${d.safetyMode === 'delta' ? 'aw-chip--on' : ''}" data-aw-lm-smode="delta">偏移修正 (-30..+35)</button>
            <button type="button" class="aw-chip ${d.safetyMode === 'override' ? 'aw-chip--on' : ''}" data-aw-lm-smode="override">固定基准 (5..95)</button>
          </div>
          ${d.safetyMode !== 'inherit' ? `<div style="display:flex;align-items:center;gap:6px">
            <input type="range" class="aw-slider" min="${d.safetyMode === 'delta' ? -30 : 5}" max="${d.safetyMode === 'delta' ? 35 : 95}" step="1" value="${d.safetyValue}" data-aw-lm-safety-slider="1" style="flex:1">
            <input type="number" class="aw-dev-inp" min="${d.safetyMode === 'delta' ? -30 : 5}" max="${d.safetyMode === 'delta' ? 35 : 95}" step="1" value="${d.safetyValue}" data-aw-lm-safety-val="1" style="width:62px">
          </div>` : ''}
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:10.5px;cursor:pointer">
            <input type="checkbox" data-aw-lm-chk="sanctuary" ${d.sanctuary || d.kind === 'sanctuary' ? 'checked' : ''} ${d.kind === 'sanctuary' ? 'disabled' : ''}>
            <span>赋予魔法结界庇护（安全度锁 100 · 魔物池 0%）</span>
          </label>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="aw-lore-lbl">一句话驻点环境注记（上限 45 字）</span>
            <span class="aw-note-muted" data-aw-lm-note-count="1" style="font-size:10px">${noteChars}/45 字 · 约 ${estTokens} Tokens</span>
          </div>
          <input type="text" class="aw-dev-inp" maxlength="45" placeholder="如：高坡木栅与驱虫篝火，夜间可避沼瘴" value="${esc(d.notes)}" data-aw-lm-inp="notes">
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:10.5px;cursor:pointer">
            <input type="checkbox" data-aw-lm-chk="pinToPrompt" ${d.pinToPrompt !== false ? 'checked' : ''}>
            <span>身处此地时注入正文背景（不在场时 0 Token）</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:10.5px;cursor:pointer">
            <input type="checkbox" data-aw-lm-chk="pinnedPermanent" ${d.pinnedPermanent ? 'checked' : ''}>
            <span>设为跨楼层常驻地标（删楼/回退不消失）</span>
          </label>
        </div>
        ${state.errorMsg ? `<div class="aw-tag-pill aw-tag-pill--warn" data-aw-lm-error="1" style="color:#b91c1c">${esc(state.errorMsg)}</div>` : ''}
        ${state.statusMsg ? `<div class="aw-note-muted" data-aw-lm-status="1" style="font-size:10px">${esc(state.statusMsg)}</div>` : ''}
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-lm-act="save">保存地标</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lm-act="set-here">设为当前所在地</button>
          ${deleteBtnHtml}
          <button type="button" class="aw-chip" style="margin-left:auto" data-aw-lm-act="open-book">地标簿 (${cachedItems.length})</button>
        </div>
      </div>`;
    }

    const html = `<div class="aw-subreg-head">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${state.mode === 'edit' ? 'aw-chip--on' : ''}" data-aw-lm-tab="edit">${state.draft.id ? `编辑驻点 (${esc(state.draft.name || state.draft.id)})` : '新建地图驻点'}</button>
        <button type="button" class="aw-chip ${state.mode === 'book' ? 'aw-chip--on' : ''}" data-aw-lm-tab="book">地标簿 (${cachedItems.length})</button>
      </div>
      <button type="button" class="aw-close-btn" data-aw-lm-close="1">×</button>
    </div>
    ${bodyHtml}
    ${awLmCornerGripHtml('landmark', '自由拖角调整宽高 · 双击还原默认')}`;

    const doc = UI.doc || mountedDoc || pop.ownerDocument;
    const activeEl = doc && doc.activeElement;
    const activeTag = activeEl && activeEl.tagName ? String(activeEl.tagName).toUpperCase() : '';
    const isEditingInside = Boolean(
      activeEl
      && typeof pop.contains === 'function'
      && pop.contains(activeEl)
      && (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT')
    );

    if (!force && (pop._awLastHtml === html || isEditingInside)) return;

    const prevListEl = pop.querySelector ? pop.querySelector('.aw-subreg-list') : null;
    const prevBookEl = pop.querySelector ? pop.querySelector('[data-aw-lm-book-list="1"]') : null;
    const savedListScroll = prevListEl ? (prevListEl.scrollTop || 0) : 0;
    const savedBookScroll = prevBookEl ? (prevBookEl.scrollTop || 0) : 0;

    pop._awLastHtml = html;
    pop.innerHTML = html;

    const nextListEl = pop.querySelector ? pop.querySelector('.aw-subreg-list') : null;
    const nextBookEl = pop.querySelector ? pop.querySelector('[data-aw-lm-book-list="1"]') : null;
    if (nextListEl && savedListScroll > 0) nextListEl.scrollTop = savedListScroll;
    if (nextBookEl && savedBookScroll > 0) nextBookEl.scrollTop = savedBookScroll;

    const grip = pop.querySelector('[data-aw-resize="landmark"]');
    if (grip && typeof c.makeGripCtx === 'function') {
      bindCornerResizeGrip(c.makeGripCtx(), grip, pop, {
        hudKey: 'landmark',
        wKey: 'landmarkWidth',
        hKey: 'landmarkHeight',
        heightMode: 'px',
        unit: 'px',
        getW: () => num(UI.landmarkWidth, 348),
        setW: v => {
          UI.landmarkWidth = v;
          if (pop.style && typeof pop.style.setProperty === 'function') pop.style.setProperty('--aw-window-width', `${v}px`);
        },
        getH: () => num(UI.landmarkHeight, 490),
        setH: v => {
          UI.landmarkHeight = v;
          if (pop.style && typeof pop.style.setProperty === 'function') pop.style.setProperty('--aw-window-height', `${v}px`);
        },
        minW: 280, maxW: 560, minH: 300, maxH: 720,
        resetW: 348, resetH: 490
      });
    }

    const closeBtn = pop.querySelector('[data-aw-lm-close="1"]');
    if (closeBtn) closeBtn.onclick = ev => { ev.stopPropagation(); closePop(); };

    pop.querySelectorAll('[data-aw-lm-tab]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        state.mode = btn.getAttribute('data-aw-lm-tab') === 'book' ? 'book' : 'edit';
        UI.landmarkBookMode = state.mode === 'book';
        renderPop(true);
      };
    });

    const nameInp = pop.querySelector('[data-aw-lm-inp="name"]');
    if (nameInp) {
      nameInp.oninput = ev => {
        ev.stopPropagation();
        state.draft.name = nameInp.value || '';
        updatePopPreviewInPlace();
      };
    }

    const aliasInp = pop.querySelector('[data-aw-lm-inp="aliases"]');
    if (aliasInp) {
      aliasInp.oninput = ev => {
        ev.stopPropagation();
        state.draft.aliasesText = aliasInp.value || '';
      };
    }

    const notesInp = pop.querySelector('[data-aw-lm-inp="notes"]');
    if (notesInp) {
      notesInp.oninput = ev => {
        ev.stopPropagation();
        state.draft.notes = notesInp.value || '';
        const cntEl = pop.querySelector('[data-aw-lm-note-count="1"]');
        if (cntEl) {
          const kindMeta = AW_LM_KIND_BY_ID[state.draft.kind] || AW_LM_KINDS[0];
          const chars = [...String(state.draft.notes || '')].length;
          const toks = awLmEstimateNoteTokens(state.draft.name, kindMeta.label, state.draft.notes);
          cntEl.textContent = `${chars}/45 字 · 约 ${toks} Tokens`;
        }
      };
    }

    pop.querySelectorAll('[data-aw-lm-kind]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const kId = btn.getAttribute('data-aw-lm-kind') || 'camp';
        const kMeta = AW_LM_KIND_BY_ID[kId] || AW_LM_KINDS[0];
        state.draft.kind = kMeta.id;
        state.draft.icon = awLmIconKey(kMeta.icon, kMeta.id);
        if (!state.draft.id && !state.draft._safetyTouched) {
          state.draft.safetyMode = kMeta.mode;
          state.draft.safetyValue = kMeta.val;
          state.draft.sanctuary = kMeta.sanctuary;
        } else if (kMeta.id === 'sanctuary') {
          state.draft.sanctuary = true;
        }
        renderPop(true);
      };
    });

    pop.querySelectorAll('[data-aw-lm-geomode]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const gm = btn.getAttribute('data-aw-lm-geomode') === 'manual' ? 'manual' : 'auto';
        state.draft.geoMode = gm;
        if (gm === 'auto') {
          const loc = queryLocatePoint(state.draft.nx, state.draft.ny);
          state.draft.regionId = loc.regionId;
          state.draft.subRegionId = loc.subRegionId;
          state.draft.bindingStatus = 'valid';
        }
        renderPop(true);
      };
    });

    const manualSubSel = pop.querySelector('[data-aw-lm-manual-sub="1"]');
    if (manualSubSel) {
      manualSubSel.onchange = ev => {
        ev.stopPropagation();
        const sid = manualSubSel.value || '';
        state.draft.subRegionId = sid;
        const sr = geo.subRegionById && geo.subRegionById[sid];
        if (sr) {
          state.draft.regionId = sr.regionId;
          state.draft.bindingStatus = 'valid';
        }
        renderPop(true);
      };
    }

    pop.querySelectorAll('[data-aw-lm-smode]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const sm = btn.getAttribute('data-aw-lm-smode') || 'inherit';
        state.draft.safetyMode = sm;
        state.draft._safetyTouched = true;
        if (sm === 'inherit') state.draft.safetyValue = 0;
        else if (sm === 'delta') state.draft.safetyValue = clampUi(Number(state.draft.safetyValue) || 15, -30, 35);
        else if (sm === 'override') state.draft.safetyValue = clampUi(Number(state.draft.safetyValue) || 68, 5, 95);
        renderPop(true);
      };
    });

    const sSlider = pop.querySelector('[data-aw-lm-safety-slider="1"]');
    const sValInp = pop.querySelector('[data-aw-lm-safety-val="1"]');
    const syncSafetyVal = (rawVal, srcEl) => {
      const lo = state.draft.safetyMode === 'delta' ? -30 : 5;
      const hi = state.draft.safetyMode === 'delta' ? 35 : 95;
      const v = clampUi(Math.round(Number(rawVal) || 0), lo, hi);
      state.draft.safetyValue = v;
      state.draft._safetyTouched = true;
      if (sSlider && sSlider !== srcEl) sSlider.value = String(v);
      if (sValInp && sValInp !== srcEl) sValInp.value = String(v);
      updatePopPreviewInPlace();
    };
    if (sSlider) {
      sSlider.oninput = ev => { ev.stopPropagation(); syncSafetyVal(sSlider.value, sSlider); };
      sSlider.onchange = ev => { ev.stopPropagation(); syncSafetyVal(sSlider.value, sSlider); };
    }
    if (sValInp) {
      sValInp.oninput = ev => { ev.stopPropagation(); syncSafetyVal(sValInp.value, sValInp); };
      sValInp.onchange = ev => { ev.stopPropagation(); syncSafetyVal(sValInp.value, sValInp); };
    }

    pop.querySelectorAll('[data-aw-lm-chk]').forEach(chk => {
      chk.onchange = ev => {
        ev.stopPropagation();
        const k = chk.getAttribute('data-aw-lm-chk');
        if (k === 'sanctuary') {
          state.draft.sanctuary = Boolean(chk.checked);
          state.draft._safetyTouched = true;
          updatePopPreviewInPlace();
        } else if (k === 'pinToPrompt') {
          state.draft.pinToPrompt = Boolean(chk.checked);
        } else if (k === 'pinnedPermanent') {
          state.draft.pinnedPermanent = Boolean(chk.checked);
        }
      };
    });

    pop.querySelectorAll('[data-aw-lm-book-edit]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        openEdit(btn.getAttribute('data-aw-lm-book-edit') || '');
      };
    });

    pop.querySelectorAll('[data-aw-lm-book-row]').forEach(row => {
      row.onclick = ev => {
        if (ev.target && ev.target.closest && ev.target.closest('[data-aw-lm-book-edit]')) return;
        ev.stopPropagation();
        const id = row.getAttribute('data-aw-lm-book-row') || '';
        const lm = cachedItems.find(x => x.id === id);
        if (lm) focusLandmarkOnMap(lm);
      };
    });

    pop.querySelectorAll('[data-aw-lm-import-mode]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        state.importMode = btn.getAttribute('data-aw-lm-import-mode') === 'replace' ? 'replace' : 'merge';
        if (state.importText) {
          state.importPreview = buildImportPreviewSummary(state.importText, state.importMode);
        }
        renderPop(true);
      };
    });

    const impTa = pop.querySelector('[data-aw-lm-import-ta="1"]');
    if (impTa) {
      impTa.oninput = ev => {
        ev.stopPropagation();
        state.importText = impTa.value || '';
        state.importPreview = null;
      };
    }

    pop.querySelectorAll('[data-aw-lm-act]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const act = btn.getAttribute('data-aw-lm-act');
        const env = getEnvApi();

        if (act === 'open-book') {
          state.mode = 'book';
          UI.landmarkBookMode = true;
          UI.landmarkDraggingId = '';
          renderPop(true);
        } else if (act === 'start-placement') {
          UI.landmarkPopOpen = false;
          if (pop.style) pop.style.display = 'none';
          startPlacement();
        } else if (act === 'create-here') {
          openCreateForCurrentSubRegion();
        } else if (act === 'toggle-drag-pin') {
          if (UI.landmarkDraggingId === state.draft.id) {
            UI.landmarkDraggingId = '';
          } else {
            UI.landmarkDraggingId = state.draft.id;
          }
          reconcilePinDomNodes();
          renderPop(true);
        } else if (act === 'save') {
          state.errorMsg = '';
          state.statusMsg = '';
          const payload = buildDraftPayload(state.draft, false);
          if (!payload.name) {
            state.errorMsg = '请填写地标名称（1..24 字）';
            renderPop(true);
            return;
          }
          if (!env) {
            state.errorMsg = '当前环境未挂载 environment.landmarks 接口';
            renderPop(true);
            return;
          }
          const isUpdate = Boolean(state.draft.id);
          const fn = isUpdate
            ? ((env.landmarks && env.landmarks.update) || env.updateLandmark)
            : ((env.landmarks && env.landmarks.create) || env.createLandmark);
          if (typeof fn !== 'function') {
            state.errorMsg = '缺少地标写入接口';
            renderPop(true);
            return;
          }
          const p = isUpdate ? fn(state.draft.id, payload) : fn(payload);
          Promise.resolve(p).then(saved => {
            UI.landmarkDraggingId = '';
            state.dragPreviewNorm = null;
            if (saved && saved.id) {
              state.draft.id = saved.id;
              state.draft.regionId = saved.regionId || state.draft.regionId;
              state.draft.subRegionId = saved.subRegionId || state.draft.subRegionId;
              state.draft.bindingStatus = saved.bindingStatus || 'valid';
            }
            state.statusMsg = `✓ 已保存地标「${(saved && saved.name) || payload.name}」`;
            refresh();
            renderPop(true);
          }).catch(err => {
            state.errorMsg = `${(err && err.code) ? `[${err.code}] ` : ''}${(err && err.message) || String(err)}`;
            renderPop(true);
          });
        } else if (act === 'set-here') {
          const prev = queryPreviewLandmark(state.draft);
          const locText = (prev.ok && prev.data && prev.data.locationText) || `${state.draft.regionId}·${state.draft.name || '未命名地标'}`;
          const opts = getOpts();
          const hostSetLoc = opts.onSetLocation || opts.setLocation;
          if (typeof hostSetLoc === 'function') {
            hostSetLoc(locText, state.draft);
            state.statusMsg = `✓ 已通过宿主回调切换所在地至「${locText}」`;
            renderPop(true);
            return;
          }
          try {
            const host = getHost();
            const nav = (host && host.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
            if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
              nav.clipboard.writeText(locText).catch(() => {});
            }
          } catch (e) { /* ignore */ }
          state.statusMsg = `已复制标准地点串「${locText}」（尚未改变当前所在地，可在行动或状态栏中引用）`;
          renderPop(true);
        } else if (act === 'request-delete') {
          state.pendingDeleteId = state.draft.id;
          renderPop(true);
        } else if (act === 'cancel-delete') {
          state.pendingDeleteId = '';
          renderPop(true);
        } else if (act === 'confirm-delete') {
          const delId = state.draft.id;
          if (!delId || !env) return;
          const delFn = (env.landmarks && env.landmarks.remove) || env.removeLandmark;
          if (typeof delFn !== 'function') return;
          Promise.resolve(delFn(delId)).then(() => {
            state.pendingDeleteId = '';
            UI.landmarkDraggingId = '';
            state.mode = 'book';
            state.draft = awLmCreateDefaultDraft();
            state.statusMsg = '已从本聊天存档移除该地标';
            refresh();
            renderPop(true);
          }).catch(err => {
            state.errorMsg = (err && err.message) || String(err);
            renderPop(true);
          });
        } else if (act === 'export-json') {
          const expFn = (env && env.landmarks && env.landmarks.exportJSON) || (env && env.exportLandmarks);
          if (typeof expFn !== 'function') return;
          try {
            const jsonStr = expFn();
            state.exportText = jsonStr;
            state.statusMsg = `✓ 已导出本存档全部 ${cachedItems.length} 处有效自建地标 JSON`;
            const host = getHost();
            const nav = (host && host.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
            if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
              nav.clipboard.writeText(jsonStr).catch(() => {});
            }
            renderPop(true);
          } catch (err) {
            state.errorMsg = (err && err.message) || String(err);
            renderPop(true);
          }
        } else if (act === 'toggle-import') {
          state.importOpen = !state.importOpen;
          state.importPreview = null;
          renderPop(true);
        } else if (act === 'preview-import') {
          state.errorMsg = '';
          state.importPreview = buildImportPreviewSummary(state.importText, state.importMode);
          renderPop(true);
        } else if (act === 'confirm-import') {
          const impFn = (env && env.landmarks && env.landmarks.importJSON) || (env && env.importLandmarks);
          if (typeof impFn !== 'function') return;
          Promise.resolve(impFn(state.importText, { mode: state.importMode })).then(res => {
            state.importOpen = false;
            state.importPreview = null;
            state.statusMsg = `✓ 导入完成：新增 ${res.added} 项、更新 ${res.updated} 项、跳过 ${res.skipped} 项（当前共 ${res.total} 项）`;
            refresh();
            renderPop(true);
          }).catch(err => {
            state.errorMsg = `${(err && err.code) ? `[${err.code}] ` : ''}${(err && err.message) || String(err)}`;
            renderPop(true);
          });
        }
      };
    });
  }

  function isTargetInsideUiControl(target, anchor) {
    let el = target;
    let guard = 0;
    while (el && el !== anchor && guard++ < 14) {
      const id = el.id || (typeof el.getAttribute === 'function' ? el.getAttribute('id') : '');
      if (id === '__aw_landmark_pop__' || id === '__aw_landmark_banner__' || id === '__aw_toolbar__' || id === '__aw_subreg_pop__' || id === '__aw_settings_pop__' || id === '__aw_modules_pop__' || id === '__aw_detail_card__' || id === '__aw_codex_modal__') {
        return true;
      }
      if (el.classList && typeof el.classList.contains === 'function' && (el.classList.contains('aw-corner-pop') || el.classList.contains('aw-custom-pin'))) {
        return true;
      }
      el = el.parentElement;
    }
    return false;
  }

  function mount(canvas, anchor, doc) {
    const UI = getUI();
    if (!canvas || !anchor || !doc) return;
    mountedCanvas = canvas;
    mountedAnchor = anchor;
    mountedDoc = doc;

    // 1. Mount #__aw_custom_pins__ inside anchor (sibling of #__aw_badges__, NEVER inside .openseadragon-overlay-wrapper)
    let pinsHost = UI.customPinsHost;
    if (!pinsHost || pinsHost.parentElement !== anchor) {
      const existing = anchor.querySelector ? anchor.querySelector('#__aw_custom_pins__') : null;
      if (existing && existing.parentElement === anchor) {
        pinsHost = existing;
      } else {
        pinsHost = doc.createElement('div');
        pinsHost.id = '__aw_custom_pins__';
        pinsHost.className = 'aw-custom-pins-layer';
        pinsHost.style.cssText = 'position:absolute;inset:0;left:0;top:0;width:100%;height:100%;z-index:8815;pointer-events:none;overflow:visible';
        anchor.appendChild(pinsHost);
      }
      UI.customPinsHost = pinsHost;
      pinElById.clear();
    }

    // 2. Mount placement banner #__aw_landmark_banner__
    if (!UI.landmarkBanner || UI.landmarkBanner.parentElement !== anchor) {
      const existingBanner = anchor.querySelector ? anchor.querySelector('#__aw_landmark_banner__') : null;
      if (existingBanner && existingBanner.parentElement === anchor) {
        UI.landmarkBanner = existingBanner;
      } else {
        const banner = doc.createElement('div');
        banner.id = '__aw_landmark_banner__';
        banner.className = 'aw-landmark-banner';
        banner.style.cssText = 'position:absolute;top:12px;left:50%;transform:translateX(-50%);z-index:8936;display:none;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;font-size:12px;font-weight:700;pointer-events:auto';
        ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(t =>
          banner.addEventListener(t, ev => ev.stopPropagation(), false)
        );
        anchor.appendChild(banner);
        UI.landmarkBanner = banner;
      }
    }

    // 3. Mount editor / book popover #__aw_landmark_pop__
    if (!UI.landmarkPop || UI.landmarkPop.parentElement !== anchor) {
      const existingPop = anchor.querySelector ? anchor.querySelector('#__aw_landmark_pop__') : null;
      if (existingPop && existingPop.parentElement === anchor) {
        UI.landmarkPop = existingPop;
      } else {
        const pop = doc.createElement('div');
        pop.id = '__aw_landmark_pop__';
        pop.className = 'aw-corner-pop aw-landmark-pop';
        pop.style.display = 'none';
        ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
          pop.addEventListener(t, ev => ev.stopPropagation(), false)
        );
        anchor.appendChild(pop);
        UI.landmarkPop = pop;
      }
    }

    // 4. Bind non-blocking passive placement listeners on anchor (once per anchor)
    if (!anchor._awLmAnchorBound && typeof anchor.addEventListener === 'function') {
      anchor._awLmAnchorBound = true;
      let lastDownTs = 0;
      let lastUpTs = 0;

      const onPassiveDown = ev => {
        if (!UI.landmarkPlacementActive || UI.lassoOpen) return;
        if (ev.button != null && ev.button !== 0) return;
        if (ev.isPrimary === false) {
          state.placementDown = null;
          return;
        }
        if (isTargetInsideUiControl(ev.target, anchor)) {
          state.placementDown = null;
          return;
        }
        // NEVER stopPropagation or preventDefault so map drag & pan work 100% natively!
        state.placementDown = {
          pointerId: ev.pointerId,
          x: Number(ev.clientX) || 0,
          y: Number(ev.clientY) || 0
        };
      };

      const onPassiveUp = ev => {
        if (!UI.landmarkPlacementActive || !state.placementDown) return;
        const down = state.placementDown;
        if (down.pointerId != null && ev.pointerId != null && down.pointerId !== ev.pointerId) return;
        state.placementDown = null;
        if (isTargetInsideUiControl(ev.target, anchor)) return;

        const dist = Math.hypot((Number(ev.clientX) || 0) - down.x, (Number(ev.clientY) || 0) - down.y);
        // Strictly < 5 CSS px for placement; >= 5px was a drag pan!
        if (!(dist < 5)) return;

        resolveLiveMapTransform(getHost(), UI, MAP_IMG_W, MAP_IMG_H, c.syncNow);
        if (!(UI.k > 0)) return;
        const pxPy = clientToCanvasPx(UI, ev.clientX, ev.clientY);
        if (!pxPy) return;
        const norm = canvasPxToNorm(UI, pxPy[0], pxPy[1], MAP_IMG_W, MAP_IMG_H);
        if (!norm) return;

        UI._landmarkJustPlacedAt = Date.now();
        cancelPlacement();
        openCreate({ nx: norm[0], ny: norm[1] });
      };

      const onPassiveCancel = () => {
        state.placementDown = null;
      };

      anchor.addEventListener('pointerdown', ev => {
        lastDownTs = Date.now();
        onPassiveDown(ev);
      }, { capture: true, passive: true });
      anchor.addEventListener('mousedown', ev => {
        if (Date.now() - lastDownTs > 50) onPassiveDown(ev);
      }, { capture: true, passive: true });
      anchor.addEventListener('pointerup', ev => {
        lastUpTs = Date.now();
        onPassiveUp(ev);
      }, { capture: true, passive: true });
      anchor.addEventListener('mouseup', ev => {
        if (Date.now() - lastUpTs > 50) onPassiveUp(ev);
      }, { capture: true, passive: true });
      anchor.addEventListener('pointercancel', onPassiveCancel, { capture: true, passive: true });

      anchor._awLmCleanup = () => {
        anchor._awLmAnchorBound = false;
      };
    }

    // 5. Bind Esc key on doc to cancel placement
    if (!doc._awLmKeyBound && typeof doc.addEventListener === 'function') {
      doc._awLmKeyBound = true;
      doc.addEventListener('keydown', ev => {
        if (ev && ev.key === 'Escape' && UI.landmarkPlacementActive) {
          cancelPlacement();
        }
      });
    }

    // 6. Subscribe to store ['geo', 'landmarks', 'snapshot'] at most once
    const opts = getOpts();
    if (!storeUnsub && opts.api && opts.api.store && typeof opts.api.store.subscribe === 'function') {
      try {
        storeUnsub = opts.api.store.subscribe(['geo', 'landmarks', 'snapshot'], () => {
          scheduleRefresh();
        });
      } catch (e) { storeUnsub = null; }
    }

    syncPlacementBanner();
    refresh();
  }

  function unmount() {
    const UI = getUI();
    cancelPlacement();
    UI.landmarkDraggingId = '';
    UI.landmarkPopOpen = false;
    state.dragPreviewNorm = null;

    if (storeUnsub) {
      try { storeUnsub(); } catch (e) { /* ignore */ }
      storeUnsub = null;
    }
    if (rafId != null) {
      const Win = (mountedDoc && mountedDoc.defaultView) || getHost();
      if (Win && typeof Win.cancelAnimationFrame === 'function') {
        try { Win.cancelAnimationFrame(rafId); } catch (e) { /* ignore */ }
      }
      rafId = null;
    }
    try {
      if (mountedAnchor && typeof mountedAnchor.querySelectorAll === 'function') {
        mountedAnchor.querySelectorAll('#__aw_custom_pins__, #__aw_landmark_pop__, #__aw_landmark_banner__').forEach(el => el.remove());
      }
    } catch (e) { /* ignore */ }
    pinElById.clear();
    cachedItems = [];
    UI.customPinsHost = null;
    UI.landmarkPop = null;
    UI.landmarkBanner = null;
    UI.activeLandmarksCount = 0;
    mountedAnchor = null;
    mountedCanvas = null;
    mountedDoc = null;
  }

  return {
    state,
    mount,
    refresh,
    position,
    openCreate,
    openCreateForCurrentSubRegion,
    openEdit,
    openBook,
    closePop,
    startPlacement,
    cancelPlacement,
    syncLassoPassthrough,
    renderPop,
    unmount
  };
}

module.exports = {
  AW_LM_KINDS,
  AW_LM_KIND_BY_ID,
  AW_LM_ICON_GLYPHS,
  awLmEstimateNoteTokens,
  createMapCustomLandmarks
};
