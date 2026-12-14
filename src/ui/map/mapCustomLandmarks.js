const { createMapCustomLandmarkPopoverRenderer } = require('./mapCustomLandmarkPopover');
const { createMapPrefsBridge } = require('./mapPrefsBridgeUnit');
// Non-Invasive Custom Map Landmarks Layer (#__aw_custom_pins__ at z-index 8815),
// 60fps Matrix Follower, Crosshair <5px Placement, Editor & Landmark Book (#__aw_landmark_pop__).
// Shared across Player and Dev Editions; zero mutation of host chr.map_markers or .openseadragon-overlay-wrapper.

const { esc, num, clampUi, saveUiPrefs } = require('../host/domUtils');
const { clientToCanvasPx, canvasPxToNorm, resolveLiveMapTransform, getCanvasToAnchorTransform } = require('../host/docBridge');
const { bindPointerDragSession, bindUnifiedResizeGrip, renderResizeGripHtml, shieldOverlayEvents } = require('../host/gestureKit');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../catalog/geoCatalog');
const { renderUiIcon } = require('../../icons');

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
  return renderResizeGripHtml(target, title);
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
  const pinDragDisposers = new Set();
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
    try { return getEnvApi()?.getEffectiveGeo?.() || null; } catch (e) { return null; }
  }

  function queryLocatePoint(nx, ny) {
    const fn = getEnvApi()?.locateNormalizedPoint;
    if (!fn) return null;
    try { return fn(nx, ny); } catch (e) { return null; }
  }

  function querySubRegionShape(subId) {
    const fn = getEnvApi()?.getSubRegionShape;
    if (!fn || !subId) return null;
    try { return fn(subId); } catch (e) { return null; }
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
  // atOverride: reuse a canvas->anchor transform already measured by the caller in this
  // synchronous cycle (avoids a duplicate getBoundingClientRect()/offsetLeft read).
  function position(atOverride) {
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

    const at = (atOverride && typeof atOverride === 'object' && Number.isFinite(atOverride.sx)) ? atOverride : getCanvasToAnchorTransform(UI);
    if (!atOverride) UI.anchorTransform = at;
    for (let i = 0; i < cachedItems.length; i++) {
      const lm = cachedItems[i];
      const pinEl = pinElById.get(lm.id);
      if (!pinEl) continue;
      const isDraggingThis = UI.landmarkDraggingId === lm.id && Array.isArray(state.dragPreviewNorm);
      const nx = isDraggingThis ? state.dragPreviewNorm[0] : lm.nx;
      const ny = isDraggingThis ? state.dragPreviewNorm[1] : lm.ny;
      const [cx, cy] = toCanvasPx(nx, ny);
      const px = at.tx + cx * at.sx;
      const py = at.ty + cy * at.sy;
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

    const geo = queryEffectiveGeo() || {};
    const nextIds = new Set(cachedItems.map(x => x.id));

    for (const [oldId, el] of pinElById.entries()) {
      if (!nextIds.has(oldId)) {
        try { if (typeof el._awLmPinDragCleanup === 'function') el._awLmPinDragCleanup(); } catch (e) { /* ignore */ }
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
      const html = `<span class="aw-custom-pin-anchor"><span class="aw-custom-pin-head">${glyph}</span><span class="aw-custom-pin-tip"></span></span><span class="aw-custom-pin-label"><b>${esc(lm.name)}</b><small>${esc(subLabel)}</small></span>`;
      if (pinEl._awLastHtml !== html) {
        pinEl._awLastHtml = html;
        pinEl.innerHTML = html;
      }
    });

    syncLassoPassthrough();
    position();
  }

  function bindPinEvents(pinEl, lmId) {
    let suppressClickUntil = 0;
    const disposeDrag = bindPointerDragSession(pinEl, pinEl, {
      enabled: () => {
        const UI = getUI();
        return !(UI.lassoOpen && (UI.lassoMode || UI.geoAuditMode)) && UI.landmarkDraggingId === lmId;
      },
      onMove: (pt, dx, dy) => {
        const UI = getUI();
        if (UI.landmarkDraggingId !== lmId) return;
        const pxPy = clientToCanvasPx(UI, pt.x, pt.y);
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
      },
      onEnd: session => {
        if (!session.moved) return;
        suppressClickUntil = Date.now() + 320;
        state.dragPreviewNorm = null;
        renderPop(true);
      }
    });
    let trackedDispose = null;
    trackedDispose = () => {
      disposeDrag();
      pinDragDisposers.delete(trackedDispose);
      if (pinEl._awLmPinDragCleanup === trackedDispose) pinEl._awLmPinDragCleanup = null;
    };
    pinEl._awLmPinDragCleanup = trackedDispose;
    pinDragDisposers.add(trackedDispose);
    pinEl.onclick = ev => {
      const UI = getUI();
      if (UI.lassoOpen && (UI.lassoMode || UI.geoAuditMode)) return;
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (Date.now() < suppressClickUntil || UI.landmarkDraggingId === lmId) return;
      openEdit(lmId);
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

  const renderPop = createMapCustomLandmarkPopoverRenderer({
    c, getUI, getOpts, getHost,
    getMountedDoc: () => mountedDoc,
    getCachedItems: () => cachedItems,
    state,
    getEnvApi, queryEffectiveGeo, queryLocatePoint, queryPreviewLandmark,
    buildDraftPayload, reconcilePinDomNodes, refresh, startPlacement,
    openCreateForCurrentSubRegion, openEdit, closePop, focusLandmarkOnMap,
    updatePopPreviewInPlace, buildImportPreviewSummary,
    AW_LM_KINDS, AW_LM_KIND_BY_ID, AW_LM_ICON_GLYPHS, awLmIconKey, awLmEstimateNoteTokens, awLmCornerGripHtml, awLmCreateDefaultDraft
  });
  function isTargetInsideUiControl(target, anchor) {
    let el = target;
    let guard = 0;
    while (el && el !== anchor && guard++ < 14) {
      const id = el.id || (typeof el.getAttribute === 'function' ? el.getAttribute('id') : '');
      if (id === '__aw_landmark_pop__' || id === '__aw_landmark_banner__' || id === '__aw_toolbar__' || id === '__aw_subreg_pop__' || id === '__aw_settings_pop__' || id === '__aw_detail_card__' || id === '__aw_codex_modal__') {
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
    if (mountedAnchor && mountedAnchor !== anchor && typeof mountedAnchor._awLmCleanup === 'function') mountedAnchor._awLmCleanup();
    if (mountedDoc && mountedDoc !== doc && typeof mountedDoc._awLmKeyCleanup === 'function') mountedDoc._awLmKeyCleanup();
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
        shieldOverlayEvents(banner, { events: ['pointerdown', 'mousedown', 'touchstart', 'click'] });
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
        shieldOverlayEvents(pop);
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

      const onAnchorDown = ev => {
        lastDownTs = Date.now();
        onPassiveDown(ev);
      };
      const onAnchorMouseDown = ev => {
        if (Date.now() - lastDownTs > 50) onPassiveDown(ev);
      };
      const onAnchorUp = ev => {
        lastUpTs = Date.now();
        onPassiveUp(ev);
      };
      const onAnchorMouseUp = ev => {
        if (Date.now() - lastUpTs > 50) onPassiveUp(ev);
      };
      const passiveOptions = { capture: true, passive: true };
      anchor.addEventListener('pointerdown', onAnchorDown, passiveOptions);
      anchor.addEventListener('mousedown', onAnchorMouseDown, passiveOptions);
      anchor.addEventListener('pointerup', onAnchorUp, passiveOptions);
      anchor.addEventListener('mouseup', onAnchorMouseUp, passiveOptions);
      anchor.addEventListener('pointercancel', onPassiveCancel, passiveOptions);

      anchor._awLmCleanup = () => {
        if (typeof anchor.removeEventListener === 'function') {
          anchor.removeEventListener('pointerdown', onAnchorDown, passiveOptions);
          anchor.removeEventListener('mousedown', onAnchorMouseDown, passiveOptions);
          anchor.removeEventListener('pointerup', onAnchorUp, passiveOptions);
          anchor.removeEventListener('mouseup', onAnchorMouseUp, passiveOptions);
          anchor.removeEventListener('pointercancel', onPassiveCancel, passiveOptions);
        }
        if (anchor._awLmCleanup) anchor._awLmCleanup = null;
        anchor._awLmAnchorBound = false;
      };
    }

    // 5. Bind Esc key on doc to cancel placement
    if (!doc._awLmKeyBound && typeof doc.addEventListener === 'function') {
      doc._awLmKeyBound = true;
      const onKeydown = ev => {
        if (ev && ev.key === 'Escape' && UI.landmarkPlacementActive) {
          cancelPlacement();
        }
      };
      doc.addEventListener('keydown', onKeydown);
      doc._awLmKeyCleanup = () => {
        if (typeof doc.removeEventListener === 'function') doc.removeEventListener('keydown', onKeydown);
        doc._awLmKeyBound = false;
        doc._awLmKeyCleanup = null;
      };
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
    for (const dispose of pinDragDisposers) { try { dispose(); } catch (e) { /* ignore */ } }
    pinDragDisposers.clear();
    if (mountedAnchor && typeof mountedAnchor._awLmCleanup === 'function') mountedAnchor._awLmCleanup();
    if (mountedDoc && typeof mountedDoc._awLmKeyCleanup === 'function') mountedDoc._awLmKeyCleanup();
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
  createMapCustomLandmarks
};
