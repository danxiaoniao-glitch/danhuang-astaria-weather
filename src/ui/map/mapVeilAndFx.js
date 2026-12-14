const { createMapPrefsBridge } = require('./mapPrefsBridgeUnit');
// Map SVG climate veil, dynamic weather FX particle canvas, 15-region badges,
// map overlay layer lifecycle, and bottom-left Astaria celestial resonance bar.

const { esc, norm, stripParen } = require('../host/domUtils');
const { shieldOverlayEvents } = require('../host/gestureKit');
const { releaseLiveMapTransformHook, normToAnchorPx, getCanvasToAnchorTransform, awComputeContainFit, isMapViewportVisible } = require('../host/docBridge');
const { ensureUiStyles } = require('../styles/uiStyles');
const { createMapCustomLandmarks } = require('./mapCustomLandmarks');
const { renderWeatherIcon, renderMoonDot } = require('../../icons');

const VEIL_PALETTE = {
  snow: 'rgba(125, 211, 252, 0.20)',
  rain: 'rgba(59, 130, 246, 0.18)',
  thunder: 'rgba(139, 92, 246, 0.22)',
  fog: 'rgba(148, 163, 184, 0.22)',
  sand_heat: 'rgba(245, 158, 11, 0.18)',
  wind: 'rgba(45, 212, 191, 0.15)',
  celestial: 'rgba(192, 132, 252, 0.16)',
  magic: 'rgba(20, 184, 166, 0.16)',
  disaster: 'rgba(220, 38, 38, 0.30)',
  sun: 'rgba(251, 191, 36, 0.08)',
  clear_night: 'rgba(99, 102, 241, 0.12)',
  partly: 'rgba(251, 191, 36, 0.06)',
  cloudy: 'rgba(148, 163, 184, 0.10)'
};

function createMapVeilAndFx(ctx) {
  const c = ctx || {};
  const MAP_IMG_W = Number.isFinite(c.imgW) ? c.imgW : 4864;
  const MAP_IMG_H = Number.isFinite(c.imgH) ? c.imgH : 2774;
  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};
  const getHost = () => (typeof c.getHost === 'function' ? c.getHost() : c.host) || (typeof window !== 'undefined' ? window : null);
  if (!c.customLandmarks) {
    c.customLandmarks = createMapCustomLandmarks(c);
  }

  function toCanvasPx(nx, ny) {
    if (typeof c.toCanvasPx === 'function') return c.toCanvasPx(nx, ny);
    const UI = getUI();
    return [
      (UI.k || 0) * (nx * MAP_IMG_W) + (UI.ox || 0),
      (UI.k || 0) * (ny * MAP_IMG_H) + (UI.oy || 0)
    ];
  }

  function toAnchorPx(nx, ny) {
    if (typeof c.toAnchorPx === 'function') return c.toAnchorPx(nx, ny);
    return normToAnchorPx(getUI(), nx, ny, MAP_IMG_W, MAP_IMG_H);
  }

  function computeBadgeMapScale(UI) {
    const canvas = UI && UI.canvas;
    const anchor = (canvas && canvas.parentElement) || canvas;
    const hostW = (anchor && (anchor.clientWidth || anchor.offsetWidth)) || 1200;
    const isNarrow = hostW > 0 && hostW <= 720;
    const baseK = (Number.isFinite(UI && UI.estK) && UI.estK > 0)
      ? UI.estK
      : awComputeContainFit(canvas, MAP_IMG_W, MAP_IMG_H).k;
    const effK = (Number.isFinite(UI && UI.anchorK) && UI.anchorK > 0)
      ? UI.anchorK
      : (Number.isFinite(UI && UI.k) && UI.k > 0 ? UI.k : baseK);
    const ratio = baseK > 0 ? (effK / baseK) : 1;
    const raw = (isNarrow ? 0.78 : 1) * Math.pow(Math.max(0.25, ratio), 0.55);
    const minS = isNarrow ? 0.64 : 0.72;
    const maxS = isNarrow ? 1.35 : 1.45;
    return Number(Math.max(minS, Math.min(maxS, raw)).toFixed(3));
  }

  function closeOtherPanels(keepKey) {
    if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels(keepKey);
  }

  function renderAll(force) {
    if (typeof c.renderAll === 'function') c.renderAll(force);
  }

  const prefsBridge = createMapPrefsBridge(c);
  function savePrefs() {
    prefsBridge.savePrefs();
  }

  function editingTarget(key) {
    if (typeof c.editingTarget === 'function') return Boolean(c.editingTarget(key));
    const UI = getUI();
    return Boolean(UI.hudEditMode && UI.hudEditTarget === key);
  }

  function applyForecastMarkerFade() {
    const UI = getUI();
    if (c.customLandmarks) {
      if (typeof c.customLandmarks.syncLassoPassthrough === 'function') c.customLandmarks.syncLassoPassthrough();
      if (typeof c.customLandmarks.position === 'function') c.customLandmarks.position();
    }
    const scope = UI.canvas || UI.overlayHost;
    if (!scope) return;
    const geoActive = Boolean(c.subRegionHighlight && typeof c.subRegionHighlight.hasActiveGeoOverlay === 'function' && c.subRegionHighlight.hasActiveGeoOverlay());

    if (geoActive) {
      const hitSet = (c.subRegionHighlight && typeof c.subRegionHighlight.getActiveMarkerHighlightSet === 'function'
        ? c.subRegionHighlight.getActiveMarkerHighlightSet()
        : null) || new Set();
      if (UI.canvas && UI.canvas.classList) {
        UI.canvas.classList.add('aw-markers-locked');
        UI.canvas.classList.remove('aw-markers-hidden');
      }
      if (UI.overlayHost && UI.overlayHost.style) {
        UI.overlayHost.style.pointerEvents = 'none';
      }
      if (UI.badgeMap && typeof UI.badgeMap === 'object') {
        Object.values(UI.badgeMap).forEach(b => {
          if (b && b.style) b.style.pointerEvents = UI.lassoOpen ? 'none' : '';
        });
      }
      let els = [];
      try { els = Array.from(scope.querySelectorAll('.openseadragon-overlay-wrapper')); } catch (e) { return; }
      const hitSig = Array.from(hitSet).sort().join(',');
      const fadeKey = `geo|${hitSig}|${els.length}`;
      if (scope._awLastFadeKey === fadeKey) return;
      scope._awLastFadeKey = fadeKey;
      for (const el of els) {
        if (el.dataset.awPrevOp === undefined) {
          el.dataset.awPrevOp = el.style.opacity || '';
          el.dataset.awPrevPe = el.style.pointerEvents || '';
          el.dataset.awPrevVis = el.style.visibility || '';
        }
        const rawTxt = (el.textContent || '').trim();
        const nk = norm(rawTxt);
        const sk = norm(stripParen(rawTxt));
        const isTarget = Boolean((nk && hitSet.has(nk)) || (sk && hitSet.has(sk)));
        el.style.opacity = isTarget ? '1' : '0.32';
        el.style.visibility = 'visible';
        el.style.pointerEvents = 'none';
      }
      return;
    }

    if (UI.badgeMap && typeof UI.badgeMap === 'object') {
      Object.values(UI.badgeMap).forEach(b => {
        if (b && b.style) b.style.pointerEvents = '';
      });
    }
    const hide = UI.modMapView && UI.forecastMode;
    const targetOp = Math.max(0, Math.min(1, UI.markerOpacity / 100));
    const lockClicks = hide && targetOp <= 0.45;
    const hardHide = hide && targetOp === 0;

    if (UI.canvas && UI.canvas.classList) {
      if (lockClicks) UI.canvas.classList.add('aw-markers-locked');
      else UI.canvas.classList.remove('aw-markers-locked');
      if (hardHide) UI.canvas.classList.add('aw-markers-hidden');
      else UI.canvas.classList.remove('aw-markers-hidden');
    }
    if (UI.overlayHost && UI.overlayHost.style) {
      UI.overlayHost.style.pointerEvents = lockClicks ? 'none' : '';
    }

    let els = [];
    try { els = Array.from(scope.querySelectorAll('.openseadragon-overlay-wrapper')); } catch (e) { return; }
    const fadeKey = `${hide ? '1' : '0'}|${targetOp}|${els.length}`;
    if (scope._awLastFadeKey === fadeKey) return;
    scope._awLastFadeKey = fadeKey;
    for (const el of els) {
      if (hide) {
        if (el.dataset.awPrevOp === undefined) {
          el.dataset.awPrevOp = el.style.opacity || '';
          el.dataset.awPrevPe = el.style.pointerEvents || '';
          el.dataset.awPrevVis = el.style.visibility || '';
        }
        el.style.opacity = String(targetOp);
        el.style.visibility = hardHide ? 'hidden' : (el.dataset.awPrevVis || '');
        el.style.pointerEvents = lockClicks ? 'none' : (el.dataset.awPrevPe || '');
      } else if (el.dataset.awPrevOp !== undefined) {
        el.style.opacity = el.dataset.awPrevOp;
        el.style.pointerEvents = el.dataset.awPrevPe || '';
        el.style.visibility = el.dataset.awPrevVis || '';
        delete el.dataset.awPrevOp;
        delete el.dataset.awPrevPe;
        delete el.dataset.awPrevVis;
      }
    }
  }

  function applyBadgeScale() {
    const UI = getUI();
    const bh = UI.badgesHost;
    if (!bh) return;
    const mapScale = computeBadgeMapScale(UI);
    if (bh.style && typeof bh.style.setProperty === 'function') {
      bh.style.setProperty('--aw-badge-scale', String(UI.badgeScale));
      bh.style.setProperty('--aw-badge-map-scale', String(mapScale));
    }
    const theme = UI.badgeTheme || 'serif';
    if (typeof bh.setAttribute === 'function') {
      bh.setAttribute('class', `aw-badges--${theme}`);
    } else if (bh.className !== undefined) {
      bh.className = `aw-badges--${theme}`;
    }
  }

  function resizeFxCanvas() {
    const UI = getUI();
    const canvas = UI.canvas;
    if (!canvas) return;
    const w = canvas.clientWidth || canvas.offsetWidth || 1;
    const h = canvas.clientHeight || canvas.offsetHeight || 1;
    if (UI._lastCanvasSizeW !== w || UI._lastCanvasSizeH !== h) {
      UI._lastCanvasSizeW = w;
      UI._lastCanvasSizeH = h;
      // Container size moved: let the next resolveLiveMapTransform() refresh the
      // cached contain-fit (estK/estSize) even on the Tier-1 hot path.
      UI._estSizeStale = true;
    }
    if (UI.svg && (+UI.svg.getAttribute('width') !== w || +UI.svg.getAttribute('height') !== h)) {
      UI.svg.setAttribute('width', w);
      UI.svg.setAttribute('height', h);
      UI.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }
    if (UI.fxCanvas && (UI.fxCanvas.width !== w || UI.fxCanvas.height !== h)) {
      UI.fxCanvas.width = w;
      UI.fxCanvas.height = h;
    }
  }

  function ensureLayers() {
    const UI = getUI();
    const doc = UI.doc, canvas = UI.canvas;
    if (!doc || !canvas || !canvas.parentElement) return false;
    const anchor = canvas.parentElement;
    if (typeof c.ensureStyles === 'function') c.ensureStyles(doc);
    else ensureUiStyles(doc, getHost());

    const w = canvas.clientWidth || canvas.offsetWidth || 1;
    const h = canvas.clientHeight || canvas.offsetHeight || 1;

    // 1. SVG Climate Veil inside canvas (underneath markers, matching map-r14's layering)
    if (!UI.svg || UI.svg.parentElement !== canvas) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = '__aw_veil_svg__';
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
      const ov = UI.overlayHost;
      if (ov && ov.parentElement === canvas) canvas.insertBefore(svg, ov);
      else canvas.appendChild(svg);
      UI.svg = svg;
      UI.eternalVeil = null;
      UI.veilMap = {};
      UI.ringMap = {};
      UI.gradMap = {};
    } else if (+UI.svg.getAttribute('width') !== w || +UI.svg.getAttribute('height') !== h) {
      UI.svg.setAttribute('width', w);
      UI.svg.setAttribute('height', h);
      UI.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }

    // 1b. Dynamic animated weather FX canvas inside canvas (above SVG veil, below region badges)
    if (!UI.fxCanvas || UI.fxCanvas.parentElement !== canvas) {
      const fx = doc.createElement('canvas');
      fx.id = '__aw_fx_canvas__';
      fx.width = w;
      fx.height = h;
      fx.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
      const ov = UI.overlayHost;
      if (ov && ov.parentElement === canvas) canvas.insertBefore(fx, ov);
      else canvas.appendChild(fx);
      UI.fxCanvas = fx;
    } else if (UI.fxCanvas.width !== w || UI.fxCanvas.height !== h) {
      UI.fxCanvas.width = w;
      UI.fxCanvas.height = h;
    }

    // 2. Region Badges container inside anchor
    if (!UI.badgesHost || UI.badgesHost.parentElement !== anchor) {
      const bh = doc.createElement('div');
      bh.id = '__aw_badges__';
      anchor.appendChild(bh);
      UI.badgesHost = bh;
      UI.badgeMap = {};
    }
    applyBadgeScale();

    // 3. Top-right minimal toolbar & collapsible Settings/Modules Popovers
    if (!UI.toolbar || UI.toolbar.parentElement !== anchor) {
      const tb = doc.createElement('div');
      tb.id = '__aw_toolbar__';
      shieldOverlayEvents(tb, { events: ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick'] });
      anchor.appendChild(tb);
      UI.toolbar = tb;
    }

    if (!UI.settingsPop || UI.settingsPop.parentElement !== anchor) {
      const sp = doc.createElement('div');
      sp.id = '__aw_settings_pop__';
      sp.className = 'aw-corner-pop';
      sp.style.display = 'none';
      // Stop bubbling to OpenSeadragon WITHOUT capturing, so child range sliders drag smoothly
      shieldOverlayEvents(sp);
      anchor.appendChild(sp);
      UI.settingsPop = sp;
    }

    // 4. Bottom-left Astaria Celestial & Resonance Bar
    if (!UI.astroBar || UI.astroBar.parentElement !== anchor) {
      const ab = doc.createElement('div');
      ab.id = '__aw_astro_bar__';
      shieldOverlayEvents(ab);
      anchor.appendChild(ab);
      UI.astroBar = ab;
    }

    // 5. Region Detail Card
    if (!UI.detailCard || UI.detailCard.parentElement !== anchor) {
      const dc = doc.createElement('div');
      dc.id = '__aw_detail_card__';
      dc.style.display = 'none';
      // Bubble-phase stopPropagation lets child resize grip & scrollable text work normally
      shieldOverlayEvents(dc);
      anchor.appendChild(dc);
      UI.detailCard = dc;
    }

    // 7. Vertical Scrollable Sub-Region Weather Report Drawer
    if (!UI.subRegPop || UI.subRegPop.parentElement !== anchor) {
      const srp = doc.createElement('div');
      srp.id = '__aw_subreg_pop__';
      srp.className = 'aw-corner-pop';
      srp.style.display = 'none';
      shieldOverlayEvents(srp);
      anchor.appendChild(srp);
      UI.subRegPop = srp;
    }

    // 8. Custom HUD applets registered via HudAppletRegistry + Geo SubRegion / Dev layers
    if (c.hudAppletRegistry && typeof c.hudAppletRegistry.ensureCustomLayers === 'function') {
      c.hudAppletRegistry.ensureCustomLayers({ UI, opts: getOpts() }, anchor, doc);
    }
    if (c.subRegionHighlight && typeof c.subRegionHighlight.ensureGeoSvgLayer === 'function') {
      c.subRegionHighlight.ensureGeoSvgLayer();
    }
    if (c.geoDevTool && typeof c.geoDevTool.ensureLayers === 'function') {
      c.geoDevTool.ensureLayers(canvas, anchor, doc);
    }
    if (c.customLandmarks && typeof c.customLandmarks.mount === 'function') {
      c.customLandmarks.mount(canvas, anchor, doc);
    }

    return true;
  }

  function stopFxLoop() {
    const UI = getUI();
    if (UI.rafId) {
      try {
        const Win = (UI.doc && UI.doc.defaultView) || getHost();
        if (Win && typeof Win.cancelAnimationFrame === 'function') Win.cancelAnimationFrame(UI.rafId);
        else clearTimeout(UI.rafId);
      } catch (e) { /* ignore */ }
      UI.rafId = null;
    }
  }

  function ensureFxParticles() {
    const UI = getUI();
    if (UI.fxParticles) return UI.fxParticles;
    const list = [];
    for (let i = 0; i < 12; i++) {
      list.push({
        u: (i * 0.6180339887) % 1,
        v: ((i * 0.381966 + 0.17) % 1),
        s: 0.55 + ((i * 7) % 5) * 0.18,
        ph: i * 1.37
      });
    }
    UI.fxParticles = list;
    return list;
  }

  function stepFx(ts) {
    const UI = getUI();
    UI.rafId = null;
    const cvs = UI.fxCanvas;
    const snap = UI.snapshot;
    if (UI.destroyed || !UI.forecastMode || UI.fxLevel !== 'dynamic' || !cvs || !snap || !snap.regions) return;
    if (typeof cvs.getContext !== 'function') return;
    // Perf: stop burning frames when the tab is hidden or the map scrolled out of view.
    // tick()/positionOverlayElements() call wakeFxLoop() to resume.
    if (!isFxViewportActive(UI)) { UI.fxPaused = true; return; }
    UI.fxPaused = false;

    const Win = (UI.doc && UI.doc.defaultView) || getHost();
    const nowTs = ts || Date.now();
    // Cap FX canvas at ~30fps so map panning/zooming and startup stay snappy and light
    if (UI.fxLastTs && nowTs - UI.fxLastTs < 32) {
      if (Win && typeof Win.requestAnimationFrame === 'function') {
        UI.rafId = Win.requestAnimationFrame(stepFx);
      }
      return;
    }
    UI.fxLastTs = nowTs;

    const ctx2d = cvs.getContext('2d');
    if (!ctx2d) return;

    const w = cvs.width || 0, h = cvs.height || 0;
    if (!w || !h) return;
    const sec = nowTs / 1000;
    ctx2d.clearRect(0, 0, w, h);

    const pts = ensureFxParticles();
    const radiusPx = Math.max(46, Math.min(150, 350 * (UI.k || 0.25)));

    // Normalized [0..1) global drifting starlight dust during Eternal Night (zero modulo jump on resize)
    if (snap.eternalNight) {
      ctx2d.save();
      for (let i = 0; i < 24; i++) {
        const pxNorm = ((i * 0.6180339 + sec * 0.006) % 1 + 1) % 1;
        const pyNorm = ((i * 0.381966 + 0.13) % 1);
        const sx = pxNorm * w;
        const sy = pyNorm * h + Math.sin(sec * 0.5 + i) * 4;
        const tw = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(sec * 1.9 + i * 1.7));
        ctx2d.fillStyle = `rgba(199, 210, 254, ${tw.toFixed(2)})`;
        ctx2d.beginPath();
        ctx2d.arc(sx, sy, (i % 3 === 0) ? 1.6 : 1.0, 0, Math.PI * 2);
        ctx2d.fill();
      }
      ctx2d.restore();
    }

    for (const [, reg] of Object.entries(snap.regions)) {
      const [px, py] = toCanvasPx(reg.nx, reg.ny);
      const R = reg.hasDisaster ? radiusPx * 1.15 : radiusPx;
      if (px < -R || py < -R || px > w + R || py > h + R) continue;
      const iconKey = reg.special ? reg.special.icon : reg.base.icon;

      // Perf: no per-region ctx2d.clip() any more. Every primitive below is either already
      // confined inside R*0.92 or fades out before it reaches the disc edge, so the 13
      // non-rectangular raster clips per frame are gone.
      ctx2d.save();

      if (iconKey === 'sun') {
        const pulse = 0.5 + 0.5 * Math.sin(sec * 1.2 + reg.nx * 10);
        ctx2d.fillStyle = `rgba(251, 191, 36, ${(0.08 + 0.05 * pulse).toFixed(2)})`;
        ctx2d.beginPath();
        ctx2d.arc(px, py, R * (0.34 + 0.06 * pulse), 0, Math.PI * 2);
        ctx2d.fill();
      } else if (iconKey === 'clear_night') {
        for (let i = 0; i < 5; i++) {
          const p = pts[i];
          const tw = 0.24 + 0.52 * (0.5 + 0.5 * Math.sin(sec * 2.2 + p.ph + reg.ny * 8));
          ctx2d.fillStyle = `rgba(224, 231, 255, ${tw.toFixed(2)})`;
          ctx2d.beginPath();
          ctx2d.arc(px + (p.u - 0.5) * R * 1.05, py + (p.v - 0.5) * R * 0.9, 1.3, 0, Math.PI * 2);
          ctx2d.fill();
        }
      }

      if (iconKey === 'cloudy' || iconKey === 'partly' || iconKey === 'fog' || iconKey === 'rain' || iconKey === 'thunder') {
        const darkCloud = iconKey === 'rain' || iconKey === 'thunder';
        const isFog = iconKey === 'fog';
        const cloudRgb = darkCloud ? '51, 65, 85' : (isFog ? '226, 232, 240' : '255, 255, 255');
        const cloudAlpha = darkCloud ? 0.24 : (isFog ? 0.26 : 0.24);
        for (let ci = 0; ci < 3; ci++) {
          const prog = (sec * (0.045 + ci * 0.015) + ci * 0.33 + reg.nx * 0.7) % 1;
          const dx = (prog - 0.5) * R * 1.9;
          const cy = py + (ci - 1) * R * 0.26;
          const rx = R * (isFog ? 0.42 : 0.32 + ci * 0.04);
          // Soft edge fade replaces the hard circular clip (and looks better than a cut).
          const edge = R * 0.92 - (Math.abs(dx) + rx);
          const fade = Math.max(0, Math.min(1, edge / (R * 0.22)));
          if (fade <= 0) continue;
          ctx2d.fillStyle = `rgba(${cloudRgb}, ${(cloudAlpha * fade).toFixed(3)})`;
          ctx2d.beginPath();
          ctx2d.ellipse(px + dx, cy, rx, R * (isFog ? 0.10 : 0.14), 0, 0, Math.PI * 2);
          ctx2d.fill();
        }
      }

      if (iconKey === 'rain' || iconKey === 'thunder') {
        const isThunder = iconKey === 'thunder';
        const emerald = isThunder && reg.special && /翠雷/.test(reg.special.name);
        ctx2d.strokeStyle = emerald ? 'rgba(110, 231, 183, 0.55)' : (isThunder ? 'rgba(196, 181, 253, 0.55)' : 'rgba(147, 197, 253, 0.52)');
        ctx2d.lineWidth = 1.2;
        for (let i = 0; i < 8; i++) {
          const p = pts[i];
          const prog = (sec * (1.15 + p.s * 0.35) + p.v) % 1;
          const rx = px + (p.u - 0.5) * R * 1.3 - prog * R * 0.12;
          const ry = py - R * 0.65 + prog * R * 1.3;
          ctx2d.beginPath();
          ctx2d.moveTo(rx, ry);
          ctx2d.lineTo(rx - 4, ry + 10);
          ctx2d.stroke();
        }
        if (isThunder && Math.sin(sec * 6.3 + reg.nx * 31) > 0.92) {
          ctx2d.fillStyle = emerald ? 'rgba(167, 243, 208, 0.20)' : 'rgba(233, 213, 255, 0.20)';
          // Filled disc instead of a clip()-bounded square: identical result, no clip.
          ctx2d.beginPath();
          ctx2d.arc(px, py, R * 0.92, 0, Math.PI * 2);
          ctx2d.fill();
        }
      } else if (iconKey === 'snow') {
        ctx2d.fillStyle = 'rgba(240, 249, 255, 0.78)';
        for (let i = 0; i < 9; i++) {
          const p = pts[i];
          const prog = (sec * (0.40 + p.s * 0.18) + p.v) % 1;
          const sx = px + (p.u - 0.5) * R * 1.3 + Math.sin(sec * 2.0 + p.ph) * 7;
          const sy = py - R * 0.65 + prog * R * 1.3;
          ctx2d.beginPath();
          ctx2d.arc(sx, sy, 1.3 + (i % 2) * 0.6, 0, Math.PI * 2);
          ctx2d.fill();
        }
      } else if (iconKey === 'wind' || iconKey === 'sand_heat') {
        const isSand = iconKey === 'sand_heat';
        ctx2d.lineWidth = 1.4;
        for (let wi = 0; wi < 3; wi++) {
          const prog = (sec * (0.34 + wi * 0.06) + wi * 0.33 + reg.ny * 0.5) % 1;
          const shift = (prog - 0.5) * R * 1.7;
          const wy = py + (wi - 1) * R * 0.25;
          const edge = R * 0.92 - (Math.abs(shift) + R * 0.28);
          const fade = Math.max(0, Math.min(1, edge / (R * 0.2)));
          if (fade <= 0) continue;
          ctx2d.strokeStyle = isSand ? `rgba(251, 191, 36, ${(0.50 * fade).toFixed(3)})` : `rgba(153, 246, 228, ${(0.50 * fade).toFixed(3)})`;
          ctx2d.beginPath();
          ctx2d.moveTo(px + shift - R * 0.26, wy);
          ctx2d.quadraticCurveTo(px + shift, wy - R * 0.08 * Math.sin(sec * 2.4 + wi), px + shift + R * 0.28, wy);
          ctx2d.stroke();
        }
        if (isSand) {
          ctx2d.fillStyle = 'rgba(245, 158, 11, 0.45)';
          for (let i = 0; i < 6; i++) {
            const p = pts[i];
            const prog = (sec * (0.28 + p.s * 0.08) + p.u) % 1;
            const gx = px + (prog - 0.5) * R * 1.4;
            const gy = py + (p.v - 0.5) * R * 0.85;
            ctx2d.beginPath();
            ctx2d.arc(gx, gy, 1.2, 0, Math.PI * 2);
            ctx2d.fill();
          }
        }
      } else if (iconKey === 'celestial' || iconKey === 'grace' || iconKey === 'sovereign' || iconKey === 'magic') {
        const c1 = iconKey === 'grace' ? 'rgba(253, 224, 71, ' : (iconKey === 'magic' ? 'rgba(45, 212, 191, ' : (iconKey === 'sovereign' ? 'rgba(251, 146, 60, ' : 'rgba(192, 132, 252, '));
        ctx2d.strokeStyle = c1 + '0.35)';
        ctx2d.lineWidth = 3.2;
        ctx2d.beginPath();
        ctx2d.moveTo(px - R * 0.62, py - R * 0.20 + Math.sin(sec * 1.3) * 5);
        ctx2d.quadraticCurveTo(px, py - R * 0.44 + Math.cos(sec * 1.1) * 7, px + R * 0.62, py - R * 0.16 + Math.sin(sec * 1.5 + 1) * 5);
        ctx2d.stroke();
        for (let i = 0; i < 5; i++) {
          const p = pts[i];
          const tw = 0.25 + 0.60 * (0.5 + 0.5 * Math.sin(sec * 2.6 + p.ph));
          ctx2d.fillStyle = c1 + tw.toFixed(2) + ')';
          ctx2d.beginPath();
          ctx2d.arc(px + (p.u - 0.5) * R * 1.1, py + (p.v - 0.5) * R * 0.9, 1.5, 0, Math.PI * 2);
          ctx2d.fill();
        }
      } else if (iconKey === 'disaster') {
        const pulse = 0.5 + 0.5 * Math.sin(sec * 3.6);
        ctx2d.strokeStyle = `rgba(248, 113, 113, ${(0.28 + 0.36 * pulse).toFixed(2)})`;
        ctx2d.lineWidth = 1.8;
        ctx2d.beginPath();
        ctx2d.arc(px, py, R * (0.44 + 0.32 * pulse), 0, Math.PI * 2);
        ctx2d.stroke();
      }
      ctx2d.restore();
    }

    if (Win && typeof Win.requestAnimationFrame === 'function') {
      UI.rafId = Win.requestAnimationFrame(stepFx);
    }
  }

  function startFxLoop() {
    const UI = getUI();
    if (UI.rafId || UI.destroyed || !UI.forecastMode || UI.fxLevel !== 'dynamic' || !UI.fxCanvas) return;
    if (typeof UI.fxCanvas.getContext !== 'function') return;
    const Win = (UI.doc && UI.doc.defaultView) || getHost();
    if (Win && typeof Win.requestAnimationFrame === 'function') {
      UI.rafId = Win.requestAnimationFrame(stepFx);
    }
  }

  function canRunFxLoop(UI) {
    if (!UI || UI.destroyed) return false;
    if (!UI.forecastMode || UI.fxLevel !== 'dynamic') return false;
    const cvs = UI.fxCanvas;
    return Boolean(cvs && typeof cvs.getContext === 'function');
  }

  // Throttled viewport probe. isMapViewportVisible() reads getBoundingClientRect() up the
  // frame chain, which would force a synchronous layout on every FX frame while OpenSeadragon
  // is writing transforms. Probe at most ~2.5x/second and reuse the verdict in between.
  function isFxViewportActive(UI) {
    const doc = UI.doc;
    if (doc && doc.hidden === true) return false;
    const now = Date.now();
    if (typeof UI._fxVisAt === 'number' && now - UI._fxVisAt < 400) return UI._fxVisVisible !== false;
    let visible = true;
    try { visible = isMapViewportVisible(getHost(), UI); } catch (e) { visible = true; }
    UI._fxVisAt = now;
    UI._fxVisVisible = visible;
    return visible;
  }

  // Re-arm the rAF loop after a pause (tab hidden / map scrolled out of view / cold mount).
  function wakeFxLoop() {
    const UI = getUI();
    if (UI.rafId) return;
    if (!canRunFxLoop(UI)) return;
    if (!isFxViewportActive(UI)) return;
    startFxLoop();
  }

  function rgbaWithAlpha(rgbaStr, newAlpha) {
    const m = /rgba?\(([^)]+)\)/.exec(String(rgbaStr || ''));
    if (!m) return `rgba(148, 163, 184, ${newAlpha})`;
    const parts = m[1].split(',').map(x => x.trim());
    return `rgba(${parts[0] || 148}, ${parts[1] || 163}, ${parts[2] || 184}, ${newAlpha})`;
  }

  function ensureVeilGradient(doc, defs, iconKey) {
    const UI = getUI();
    if (UI.gradMap[iconKey]) return UI.gradMap[iconKey];
    const baseCol = VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy;
    const gid = `__aw_rg_${iconKey}__`;
    const rg = doc.createElementNS('http://www.w3.org/2000/svg', 'radialGradient');
    rg.id = gid;
    rg.setAttribute('id', gid);
    const s1 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s1.setAttribute('offset', '0%');
    s1.setAttribute('stop-color', rgbaWithAlpha(baseCol, iconKey === 'disaster' ? 0.50 : 0.46));
    const s2 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s2.setAttribute('offset', '58%');
    s2.setAttribute('stop-color', rgbaWithAlpha(baseCol, iconKey === 'disaster' ? 0.26 : 0.22));
    const s3 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s3.setAttribute('offset', '100%');
    s3.setAttribute('stop-color', rgbaWithAlpha(baseCol, 0));
    rg.appendChild(s1);
    rg.appendChild(s2);
    rg.appendChild(s3);
    defs.appendChild(rg);
    UI.gradMap[iconKey] = `url(#${gid})`;
    return UI.gradMap[iconKey];
  }

  function positionOverlayElements() {
    const UI = getUI();
    if (c.subRegionHighlight && typeof c.subRegionHighlight.renderGeoOverlay === 'function') {
      c.subRegionHighlight.renderGeoOverlay();
    }
    // Read phase: measure canvas->anchor ONCE, here, right after the geo overlay writes.
    // Measured in headless Chrome: this synchronous layout read is NOT removable. Without it
    // the 53 SVG <text> font-size rewrites collapse into one deferred layout and main-thread
    // layout time grows ~16x (49ms -> 830ms per 60 zoom frames). customLandmarks.position(at)
    // still reuses this single measurement instead of taking a second one.
    const at = getCanvasToAnchorTransform(UI);
    UI.anchorTransform = at;
    if (c.customLandmarks && typeof c.customLandmarks.position === 'function') {
      c.customLandmarks.position(at);
    }
    const snap = UI.snapshot;
    if (!UI.forecastMode || !snap || !snap.regions) return;
    const radiusPx = Math.max(46, Math.min(150, 350 * (UI.k || 0.25)));
    const bh = UI.badgesHost;
    const mapScale = computeBadgeMapScale(UI);
    const mapScaleStr = String(mapScale);
    if (bh && bh.style && typeof bh.style.setProperty === 'function' && bh._awLastMapScale !== mapScaleStr) {
      bh._awLastMapScale = mapScaleStr;
      bh.style.setProperty('--aw-badge-map-scale', mapScaleStr);
    }
    const anchor = (UI.canvas && UI.canvas.parentElement) || null;
    const anchorW = anchor ? (anchor.clientWidth || anchor.offsetWidth || 0) : 0;
    const anchorH = anchor ? (anchor.clientHeight || anchor.offsetHeight || 0) : 0;
    const isNarrowAnchor = anchorW > 0 && anchorW <= 720;
    const clipPad = isNarrowAnchor ? 16 : 0;

    // Pure write phase: zero layout reads inside loop
    for (const [rid, reg] of Object.entries(snap.regions)) {
      const [px, py] = toCanvasPx(reg.nx, reg.ny);
      const r = reg.hasDisaster ? radiusPx * 1.15 : radiusPx;
      const pxS = px.toFixed(1), pyS = py.toFixed(1), rS = r.toFixed(1);
      const veil = UI.veilMap[rid];
      if (veil) {
        if (veil._awCx !== pxS) { veil._awCx = pxS; veil.setAttribute('cx', pxS); }
        if (veil._awCy !== pyS) { veil._awCy = pyS; veil.setAttribute('cy', pyS); }
        if (veil._awR !== rS) { veil._awR = rS; veil.setAttribute('r', rS); }
      }
      const ring = UI.ringMap[rid];
      if (ring) {
        const rrS = (r * 0.72).toFixed(1);
        if (ring._awCx !== pxS) { ring._awCx = pxS; ring.setAttribute('cx', pxS); }
        if (ring._awCy !== pyS) { ring._awCy = pyS; ring.setAttribute('cy', pyS); }
        if (ring._awR !== rrS) { ring._awR = rrS; ring.setAttribute('r', rrS); }
      }
      const badge = UI.badgeMap[rid];
      if (badge) {
        const ax = at.tx + px * at.sx;
        const ay = at.ty + py * at.sy;
        const lx = ax.toFixed(1) + 'px';
        const ty = ay.toFixed(1) + 'px';
        // Compositor-only positioning: rewrite CSS custom properties consumed by the
        // .aw-region-badge translate3d() rule. Never touch left/top (layout thrash).
        const bStyle = badge.style;
        if (bStyle && typeof bStyle.setProperty === 'function') {
          if (badge._awL !== lx) { badge._awL = lx; bStyle.setProperty('--aw-bx', lx); }
          if (badge._awT !== ty) { badge._awT = ty; bStyle.setProperty('--aw-by', ty); }
        } else {
          if (badge._awL !== lx) { badge._awL = lx; bStyle.left = lx; }
          if (badge._awT !== ty) { badge._awT = ty; bStyle.top = ty; }
        }
        if (anchorW > 0 && anchorH > 0) {
          const outOfView = ax < clipPad || ax > anchorW - clipPad || ay < clipPad || ay > anchorH - clipPad;
          const nextVis = outOfView ? 'hidden' : '';
          if (badge._awVis !== nextVis) {
            badge._awVis = nextVis;
            badge.style.visibility = nextVis;
            if (outOfView) badge.style.pointerEvents = 'none';
            else if (!UI.lassoOpen) badge.style.pointerEvents = '';
          }
        }
      }
    }
    // Cheap re-arm: resumes the FX rAF loop after a visibility pause.
    wakeFxLoop();
  }

  function syncVeilTransform() {
    resizeFxCanvas();
    positionOverlayElements();
  }

  function renderBadgesContent(defs) {
    const UI = getUI();
    const opts = getOpts();
    const snap = UI.snapshot;
    if (snap?.awaitingWorldTime === true) return;
    if (!snap || !snap.regions) return;
    const hereId = snap.location ? snap.location.regionId : '';
    const svgDefs = defs || (UI.svg && UI.svg.querySelector ? UI.svg.querySelector('defs') : null);
    const poolPolicy = typeof opts.getPoolPolicy === 'function' ? (opts.getPoolPolicy() || {}) : {};
    const hideSeen = Boolean(poolPolicy.hideSeenOnMap);
    const codexData = hideSeen && typeof opts.getCodex === 'function' ? (opts.getCodex() || {}) : {};
    const unlockedMap = codexData.unlocked || {};
    const hereResources = readCurrentSiteResources(snap, opts);

    for (const [rid, reg] of Object.entries(snap.regions)) {
      const el = UI.badgeMap[rid];
      const veil = UI.veilMap[rid];
      const ring = UI.ringMap[rid];
      const iconKey = reg.special ? reg.special.icon : reg.base.icon;

      if (veil) {
        const fill = svgDefs ? ensureVeilGradient(UI.doc, svgDefs, iconKey) : (VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy);
        veil.setAttribute('fill', fill);
        veil.setAttribute('opacity', reg.hasDisaster ? '1' : '0.92');
      }
      if (ring) {
        const showRing = reg.hasDisaster || iconKey === 'rain' || iconKey === 'thunder' || iconKey === 'snow' || iconKey === 'wind' || iconKey === 'sand_heat' || Boolean(reg.special);
        ring.style.display = showRing ? 'block' : 'none';
        if (showRing) {
          const strokeCol = reg.hasDisaster ? 'rgba(239, 68, 68, 0.55)' : rgbaWithAlpha(VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy, 0.36);
          ring.setAttribute('stroke', strokeCol);
        }
      }

      if (el) {
        el.className = 'aw-region-badge' +
          (UI.selectedRegionId === rid ? ' aw-region-badge--selected' : '') +
          (hereId === rid ? ' aw-region-badge--here' : '') +
          (reg.hasDisaster ? ' aw-region-badge--disaster' : '');
        const hideSpec = Boolean(reg.special && (reg.special.isGlobalBanner || (hideSeen && reg.special.kind !== 'disaster' && unlockedMap[reg.special.name])));
        const specTxt = (reg.special && !hideSpec) ? `<span class="aw-badge-spec">· ${esc(reg.special.name)}</span>` : '';
        const hereDot = hereId === rid ? '<span class="aw-here-beacon" title="当前所在大区"><span class="aw-here-pulse"></span><span class="aw-here-dot"></span></span>' : '';
        const resourceText = hereId === rid && hereResources
          ? `<span class="aw-badge-spec">· 植物${hereResources.plants} 材料${hereResources.materials}</span>`
          : (hereId === rid ? '<span class="aw-badge-spec">· 资源未评估</span>' : '');
        const nextHtml = `${renderWeatherIcon(iconKey, UI.iconMode, 15)}<span class="aw-badge-text"><span class="aw-badge-name">${esc(reg.shortName)}${hereDot}</span><span class="aw-badge-weather">${esc(reg.base.label)} ${specTxt}${resourceText}</span></span>`;
        if (el._awLastHtml !== nextHtml) {
          el._awLastHtml = nextHtml;
          el.innerHTML = nextHtml;
        }
      }
    }
  }

  function renderVeilAndBadges() {
    const UI = getUI();
    const snap = UI.snapshot;
    if (!UI.svg || !UI.badgesHost) return;

    const show = UI.modMapView && UI.forecastMode && snap && snap.awaitingWorldTime !== true && snap.regions;
    const showSvg = show && UI.fxLevel !== 'off';
    const showFx = show && UI.fxLevel === 'dynamic';
    UI.svg.style.display = showSvg ? 'block' : 'none';
    if (UI.fxCanvas) UI.fxCanvas.style.display = showFx ? 'block' : 'none';
    UI.badgesHost.style.display = show ? 'block' : 'none';
    if (!show) {
      stopFxLoop();
      return;
    }

    const doc = UI.doc;
    if (!UI.eternalVeil && UI.svg) {
      const ev = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
      ev.id = '__aw_eternal_veil__';
      ev.setAttribute('x', '0');
      ev.setAttribute('y', '0');
      ev.setAttribute('width', '100%');
      ev.setAttribute('height', '100%');
      ev.setAttribute('fill', 'rgba(10, 14, 42, 0.40)');
      ev.setAttribute('pointer-events', 'none');
      ev.style.display = 'none';
      UI.svg.appendChild(ev);
      UI.eternalVeil = ev;
    }
    if (UI.eternalVeil) {
      UI.eternalVeil.style.display = snap.eternalNight ? 'block' : 'none';
    }

    let defs = UI.svg.querySelector ? UI.svg.querySelector('defs') : null;
    if (!defs) {
      defs = doc.createElementNS('http://www.w3.org/2000/svg', 'defs');
      UI.svg.appendChild(defs);
    }

    const activeRegIds = new Set(Object.keys(snap.regions));
    for (const rid of Object.keys(UI.veilMap)) {
      if (!activeRegIds.has(rid)) {
        try { if (UI.veilMap[rid] && typeof UI.veilMap[rid].remove === 'function') UI.veilMap[rid].remove(); } catch (e) { /* ignore */ }
        delete UI.veilMap[rid];
      }
    }
    for (const rid of Object.keys(UI.ringMap)) {
      if (!activeRegIds.has(rid)) {
        try { if (UI.ringMap[rid] && typeof UI.ringMap[rid].remove === 'function') UI.ringMap[rid].remove(); } catch (e) { /* ignore */ }
        delete UI.ringMap[rid];
      }
    }
    for (const rid of Object.keys(UI.badgeMap)) {
      if (!activeRegIds.has(rid)) {
        try { if (UI.badgeMap[rid] && typeof UI.badgeMap[rid].remove === 'function') UI.badgeMap[rid].remove(); } catch (e) { /* ignore */ }
        delete UI.badgeMap[rid];
      }
    }

    for (const rid of activeRegIds) {
      if (!UI.veilMap[rid]) {
        const cEl = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        cEl.setAttribute('pointer-events', 'none');
        UI.svg.appendChild(cEl);
        UI.veilMap[rid] = cEl;
      }
      if (!UI.ringMap[rid]) {
        const ring = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        ring.setAttribute('pointer-events', 'none');
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke-dasharray', '4 5');
        ring.setAttribute('stroke-width', '1.2');
        UI.svg.appendChild(ring);
        UI.ringMap[rid] = ring;
      }
      if (!UI.badgeMap[rid]) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'aw-region-badge';
        btn.dataset.regionId = rid;
        btn.onclick = ev => {
          if (UI.landmarkPlacementActive || UI.lassoOpen || (Date.now() - (UI._landmarkJustPlacedAt || 0) < 200)) return;
          ev.stopPropagation();
          const nextRid = UI.selectedRegionId === rid ? null : rid;
          if (nextRid) closeOtherPanels('detail');
          UI.selectedRegionId = nextRid;
          renderAll(true);
        };
        shieldOverlayEvents(btn, { events: ['pointerdown', 'mousedown', 'touchstart'], capture: true });
        UI.badgesHost.appendChild(btn);
        UI.badgeMap[rid] = btn;
      }
    }

    renderBadgesContent(defs);
    positionOverlayElements();
    if (UI.fxLevel === 'dynamic') wakeFxLoop();
    else stopFxLoop();
  }

  function shortSovText(raw, maxLen) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const first = s.split(/[\r\n。！？；（(]|(?:\s+\d+\.\s)/)[0].trim() || s;
    if (first.length <= maxLen) return first;
    return first.slice(0, Math.max(4, maxLen - 1)) + '…';
  }

  function readPhenology(snap, opts) {
    const fromSnapshot = snap && snap.phenology;
    if (fromSnapshot && typeof fromSnapshot === 'object') return fromSnapshot;
    try {
      return typeof opts.api?.domains?.getEvaluatedState === 'function'
        ? opts.api.domains.getEvaluatedState('phenology')
        : null;
    } catch (e) { return null; }
  }

  function readCurrentSiteResources(snap, opts) {
    // The evaluated material view is site-specific, not a per-region inventory.
    try {
      const state = typeof opts.api?.domains?.getEvaluatedState === 'function'
        ? opts.api.domains.getEvaluatedState('material')
        : null;
      if (!state || !Array.isArray(state.plants) || !Array.isArray(state.materials)) return null;
      if (state.regionId && state.regionId !== snap.location?.regionId) return null;
      return { plants: state.plants.length, materials: state.materials.length };
    } catch (e) { return null; }
  }

  function readCurrentEphemeris(snap, opts) {
    if (snap?.awaitingWorldTime === true) return null;
    if (snap?.ephemeris?.active === true) return snap.ephemeris;
    try {
      const current = opts?.api?.environment?.getCurrentEphemeris?.();
      return current?.active === true ? current : null;
    } catch (e) { return null; }
  }

  function ephemerisDetailLines(item) {
    return [item.detail, ...(Array.isArray(item.subLines) ? item.subLines : [])]
      .map(line => String(line || '').trim()).filter(Boolean);
  }

  function renderAstroBar() {
    const UI = getUI();
    const ab = UI.astroBar;
    const snap = UI.snapshot;
    if (!ab) return;
    const ephemeris = readCurrentEphemeris(snap, getOpts());
    const standby = snap?.awaitingWorldTime === true;
    if ((!editingTarget('astro') && (!UI.modMapView || !UI.forecastMode)) || standby) {
      if (ab._awLastHtml !== '') { ab._awLastHtml = ''; ab.innerHTML = ''; }
      ab.style.display = 'none';
      return;
    }
    const phenology = readPhenology(snap, getOpts());
    const globalList = Array.isArray(snap.globalPhenomena) ? snap.globalPhenomena : [];
    const phenoBanners = Array.isArray(phenology?.bannerItems) ? phenology.bannerItems : [];
    const asc = snap.ascension;
    const showSovereign = Boolean(asc && asc.active);
    const cel = snap?.celestial || null;
    const t = snap?.time || {};

    let html = '';
    if (snap.eternalNight || globalList.length || phenoBanners.length || showSovereign) {
      html += '<div class="aw-global-stack" data-aw-global-stack="1">';
      if (showSovereign) {
        const sovTier = asc.tierLabel || '第六层级';
        const sovTitle = shortSovText(asc.divineTitle, 12);
        const sovLine = `尊位 · ${sovTier}${sovTitle ? ` · ${sovTitle}` : ''}`;
        html += `<button type="button" class="aw-global-banner aw-global-banner--sovereign" data-aw-sovereign-pill="1" title="尊位共鸣生效中（点击查看图鉴尊位层级）"><span>${esc(sovLine)}</span></button>`;
      }
      if (snap.eternalNight) {
        html += `<span class="aw-global-banner aw-global-banner--warn" title="全大陆进入永夜状态；可在右上状态条点击切换">阿斯塔利亚的永夜笼罩中</span>`;
      }
      globalList.forEach(gp => {
        const cls = gp.kind === 'disaster' ? 'aw-global-banner aw-global-banner--warn' : 'aw-global-banner aw-global-banner--mana';
        const durSuffix = gp.durationText ? ` · 持续：${gp.durationText}` : ' · 全域生效';
        html += `<button type="button" class="${cls}" data-aw-global-jump="${esc(gp.name)}" title="${esc(gp.summary || gp.name)}（全大陆共见天象 · 点击查看图鉴）">${renderWeatherIcon(gp.icon || 'celestial', UI.iconMode, 13)}<span>${esc(gp.tagLabel || gp.name)}${esc(durSuffix)}</span></button>`;
      });
      phenoBanners.forEach(pb => {
        if (!pb || !pb.name || globalList.some(g => g.name === pb.name)) return;
        const durText = pb.durationText ? ` · 持续：${pb.durationText}` : (pb.scopeText ? ` · ${pb.scopeText}` : '');
        html += `<button type="button" class="aw-global-banner aw-global-banner--mana" data-aw-pheno-jump="${esc(pb.name)}" title="${esc(pb.summary || pb.name)}（大型现象显现 · 点击查看图鉴）">${renderWeatherIcon(pb.icon || 'magic', UI.iconMode, 13)}<span>${esc(pb.name)}${esc(durText)}</span></button>`;
      });
      html += '</div>';
    }

    if (phenology) {
      const SLOT_ORDER = [['heat', '炽暖蓄压'], ['cold', '严寒蓄压'], ['drought', '旱燥蓄压'], ['mana', '魔力蓄压'], ['imbalance', '生态失衡']];
      const slotMap = phenology.slots || {};
      const slotChips = SLOT_ORDER.map(([id, fallbackLabel]) => {
        const slot = slotMap[id];
        if (!slot || !Number.isFinite(slot.value)) return '';
        return `<span class="aw-pheno-hud-slot">${esc(slot.label || fallbackLabel)} ${Math.round(slot.value)}${slot.released ? '·宣泄' : ''}</span>`;
      }).filter(Boolean);
      const visibleNames = [...globalList, ...phenoBanners].map(item => item && item.name).filter(Boolean);
      const bodyHtml = slotChips.length
        ? slotChips.join('<span class="aw-pheno-hud-sep" aria-hidden="true">｜</span>')
        : esc(phenology.projection?.cue || '暂无蓄压数据');
      html += `<div class="aw-global-stack" data-aw-phenology-strip="1" title="现象蓄压 · 当前地点的实时评估"><span class="aw-global-banner aw-global-banner--mana aw-pheno-strip-banner"><span class="aw-pheno-hud-prefix">现象 ·</span>${bodyHtml}${visibleNames.length ? `<span class="aw-pheno-hud-picked">｜ 显现：${esc([...new Set(visibleNames)].join('、'))}</span>` : ''}</span></div>`;
    }

    if (ephemeris) {
      const items = Array.isArray(ephemeris.items) ? ephemeris.items : [];
      const moons = items.filter(item => /[赤银青]月/.test(item.name || item.raw || ''));
      const bodies = items.filter(item => !/[赤银青]月/.test(item.name || item.raw || ''));
      const benchmark = ephemeris.benchmark || {};
      html += '<div class="aw-astro-card" data-aw-ephemeris="1">';
      html += `<div class="aw-astro-head ${UI.astroCollapsed ? 'aw-astro-head--collapsed' : ''}" data-aw-astro-toggle="1">`;
      html += `<span class="aw-astro-title">${esc(ephemeris.title || '菲佬实时星历')}</span>`;
      html += `<span style="margin-left:auto;font-size:calc(10px * var(--aw-font-scale, 1));opacity:0.75">${UI.astroCollapsed ? '展开 ▴' : '收起 ▾'}</span></div>`;
      if (!UI.astroCollapsed) {
        html += '<div class="aw-astro-body">';
        html += `<div class="aw-astro-meta"><span>${esc(benchmark.timeText || '—')}</span><span>天幕：${esc(benchmark.skyText || '—')}</span><span>观测地：${esc(benchmark.siteText || '—')}</span></div>`;
        if (moons.length) {
          html += '<div class="aw-moons-row">';
          moons.forEach(item => {
            const detail = ephemerisDetailLines(item).join('；');
            const illum = Number(String(detail).match(/(\d+(?:\.\d+)?)\s*%/)?.[1] || 0);
            const tint = /赤月/.test(item.name || item.raw) ? '#f97316' : /银月/.test(item.name || item.raw) ? '#e2e8f0' : '#34d399';
            html += `<span class="aw-moon-chip">${renderMoonDot(illum, tint)} ${esc(item.name || item.raw)}${detail ? `：${esc(detail)}` : ''}</span>`;
          });
          html += '</div>';
        }
        if (ephemeris.nightGlow) html += `<div class="aw-note-muted">${esc(ephemeris.nightGlow)}</div>`;
        html += '<div class="aw-astro-meta" style="display:block;max-height:168px;overflow:auto">';
        bodies.forEach(item => {
          const name = item.name || item.raw || '未命名天体';
          const lines = ephemerisDetailLines(item);
          const colorBadge = item.color ? ` <span style="opacity:0.75;font-weight:400">[${esc(item.color)}]</span>` : '';
          html += `<div class="aw-astro-body-row"><b>${esc(name)}${colorBadge}</b>${lines.map(line => `<div>${esc(line)}</div>`).join('')}</div>`;
        });
        html += '</div>';
        if (ephemeris.meteorForecast) {
          html += `<div class="aw-astro-upcoming" data-aw-meteor-forecast="1"><span class="aw-tag-pill">${esc(ephemeris.meteorForecast)}</span></div>`;
        }
        if (ephemeris.note) html += `<div class="aw-note-muted">${esc(ephemeris.note)}</div>`;
        html += '</div>';
      }
      html += '</div>';
    } else if (cel && t && t.year != null) {
      const rm = cel.redMoon || {};
      const sm = cel.silverMoon || {};
      const bm = cel.blueMoon || {};
      const upcoming = Array.isArray(cel.upcoming) ? cel.upcoming : [];
      const nextTag = upcoming[0] ? `${upcoming[0].label}（${upcoming[0].daysUntil}日后）` : '星轨平稳';
      html += '<div class="aw-astro-card" data-aw-legacy-calendar="1">';
      html += `<div class="aw-astro-head ${UI.astroCollapsed ? 'aw-astro-head--collapsed' : ''}" data-aw-astro-toggle="1">`;
      html += `<span class="aw-astro-title">阿斯塔利亚星象历 · ${esc(t.era || '星环纪元')} ${t.year}年${t.month}月${t.day}日</span>`;
      html += `<span class="aw-tag-pill">${esc(t.seasonLabel || '')} · ${esc(t.periodLabel || '')}</span>`;
      if (UI.astroCollapsed) {
        html += `<span class="aw-moons-row" style="margin-left:2px">
          <span class="aw-moon-chip" title="赤月 · ${esc(rm.phase || '')}">${renderMoonDot(rm.illum, '#f97316')}赤${esc(rm.phase || '')}</span>
          <span class="aw-moon-chip" title="银月 · ${esc(sm.phase || '')}">${renderMoonDot(sm.illum, '#e2e8f0')}银${esc(sm.phase || '')}</span>
          <span class="aw-moon-chip" title="青月 · ${esc(bm.phase || '')}">${renderMoonDot(bm.illum, '#34d399')}青${esc(bm.phase || '')}</span>
        </span>`;
        html += `<span class="aw-tag-pill" title="近期星象">${esc(nextTag)}</span>`;
      }
      html += `<span style="margin-left:auto;font-size:calc(10px * var(--aw-font-scale, 1));opacity:0.75">${UI.astroCollapsed ? '展开 ▴' : '收起 ▾'}</span>`;
      html += '</div>';
      if (!UI.astroCollapsed) {
        html += '<div class="aw-astro-body">';
        html += '<div class="aw-moons-row">';
        html += `<span class="aw-moon-chip" title="${esc(rm.note || '')}">${renderMoonDot(rm.illum, '#f97316')} <b>赤月</b>(火·3.5日)：${esc(rm.phase || '')}${rm.eclipse ? ' · 月食!' : ''}</span>`;
        html += `<span class="aw-moon-chip" title="${esc(sm.note || '')}">${renderMoonDot(sm.illum, '#e2e8f0')} <b>银月</b>(霜·7日)：${esc(sm.phase || '')}${sm.bowWings ? ' · 弓与翼' : ''}</span>`;
        html += `<span class="aw-moon-chip" title="${esc(bm.note || '')}">${renderMoonDot(bm.illum, '#34d399')} <b>青月</b>(风·30日)：${esc(bm.phase || '')}${bm.manaTide ? ' · 魔力涨潮' : bm.manaEbb ? ' · 魔力退潮' : ''}</span>`;
        html += '</div>';
        html += '<div class="aw-astro-meta">';
        html += `<span>星环：<b>${esc(cel.ring?.state || '常显')}</b></span>`;
        html += `<span>时钟双星：<b>${esc(cel.clockStar?.state || '常显')}</b></span>`;
        html += `<span>天帷彗星：<b>${esc(cel.comet?.state || '深空')}</b></span>`;
        if (cel.meteorActive) html += `<span style="color:#fbbf24">★ 流星雨季${cel.meteorPeak ? '（极盛）' : ''}</span>`;
        if (cel.tricolorNight) html += `<span style="color:#c084fc">★ 三月同辉·彩影之夜</span>`;
        html += '</div>';
        if (upcoming.length > 0) {
          html += '<div class="aw-astro-upcoming"><span style="opacity:0.72">近期预报：</span>';
          upcoming.forEach((u, index) => {
            if (index >= 3) return;
            html += `<span class="aw-tag-pill" title="${esc(u.detail || '')}">★ ${esc(u.label)} · ${u.daysUntil}日后(${esc(u.dateLabel)})</span>`;
          });
          html += '</div>';
        }
        html += '</div>';
      }
      html += '</div>';
    }
    if (!html.trim()) {
      if (ab._awLastHtml !== '') { ab._awLastHtml = ''; ab.innerHTML = ''; }
      ab.style.display = 'none';
      return;
    }
    ab.style.display = 'flex';
    // Same-HTML guard: identical markup must not tear down and rebuild the DOM
    // (renderAll runs this on every store/tick refresh). Handlers stay bound.
    if (ab._awLastHtml === html) return;
    ab._awLastHtml = html;
    ab.innerHTML = html;
    const liveOpts = getOpts();
    const isMapDomainOn = id => (typeof liveOpts.api?.pool?.isDomainEnabled === 'function' ? liveOpts.api.pool.isDomainEnabled(id) !== false : true);
    const sovPill = ab.querySelector('[data-aw-sovereign-pill]');
    if (sovPill) {
      if (!isMapDomainOn('weather')) {
        sovPill.style.pointerEvents = 'none';
      } else {
        sovPill.onclick = ev => {
          ev.stopPropagation();
          UI.codexFilterTier = 'sovereign';
          UI.codexDomain = 'weather';
          closeOtherPanels('codex');
          UI.codexOpen = true;
          renderAll(true);
        };
      }
    }
    ab.querySelectorAll('[data-aw-global-jump]').forEach(btn => {
      if (!isMapDomainOn('weather')) {
        btn.disabled = true;
        return;
      }
      btn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('codex');
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-global-jump') || '';
        UI.codexOpen = true;
        renderAll(true);
      };
    });
    ab.querySelectorAll('[data-aw-pheno-jump]').forEach(btn => {
      if (!isMapDomainOn('phenology')) {
        btn.disabled = true;
        return;
      }
      btn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('codex');
        UI.codexDomain = 'phenology';
        UI.codexSelectedName = btn.getAttribute('data-aw-pheno-jump') || '';
        UI.codexOpen = true;
        renderAll(true);
      };
    });
    const head = ab.querySelector('[data-aw-astro-toggle]');
    if (head) {
      head.onclick = ev => {
        ev.stopPropagation();
        UI.astroCollapsed = !UI.astroCollapsed;
        savePrefs();
        // Layout is measured once at the end of renderAll(), so go through it.
        renderAll(false);
      };
    }
  }

  function unmountFrom(canvas) {
    if (typeof c.stopHudEdit === 'function') c.stopHudEdit();
    if (!canvas) return;
    const UI = getUI();
    stopFxLoop();
    releaseLiveMapTransformHook(UI);
    if (UI.dragCleanup) UI.dragCleanup();
    try {
      canvas.querySelectorAll('#__aw_veil_svg__, #__aw_fx_canvas__, #__aw_geo_svg__').forEach(el => el.remove());
      UI.geoSvg = null;
      if (c.geoDevTool && typeof c.geoDevTool.unmount === 'function') {
        c.geoDevTool.unmount(canvas);
      }
      if (c.customLandmarks && typeof c.customLandmarks.unmount === 'function') {
        c.customLandmarks.unmount();
      }
      canvas.parentElement?.querySelectorAll('#__aw_badges__, #__aw_toolbar__, #__aw_settings_pop__, #__aw_astro_bar__, #__aw_detail_card__, #__aw_codex_modal__, #__aw_subreg_pop__').forEach(el => el.remove());
      const registry = c.hudAppletRegistry || c.hudRegistry;
      if (registry && typeof registry.getCustomApplets === 'function') {
        for (const applet of registry.getCustomApplets()) {
          let el = null;
          if (typeof applet.getElement === 'function') {
            try { el = applet.getElement({ UI, opts: getOpts() }); } catch (e) { /* ignore */ }
          }
          if (!el && applet.propName && UI[applet.propName]) el = UI[applet.propName];
          if (!el && applet.elementId && UI.doc && typeof UI.doc.getElementById === 'function') {
            el = UI.doc.getElementById(applet.elementId);
          }
          if (el && typeof el.remove === 'function') el.remove();
          if (applet.propName && Object.prototype.hasOwnProperty.call(UI, applet.propName)) {
            UI[applet.propName] = null;
          }
        }
      }
      canvas.classList?.remove('aw-markers-locked', 'aw-markers-hidden');
      if (UI.overlayHost?.style) UI.overlayHost.style.pointerEvents = '';
      canvas.querySelectorAll('.openseadragon-overlay-wrapper').forEach(el => {
        if (el.dataset.awPrevOp !== undefined) {
          el.style.opacity = el.dataset.awPrevOp;
          el.style.pointerEvents = el.dataset.awPrevPe || '';
          el.style.visibility = el.dataset.awPrevVis || '';
          delete el.dataset.awPrevOp;
          delete el.dataset.awPrevPe;
          delete el.dataset.awPrevVis;
        }
      });
    } catch (e) { /* ignore */ }
  }

  return {
    applyForecastMarkerFade,
    applyBadgeScale,
    ensureLayers,
    resizeFxCanvas,
    startFxLoop,
    wakeFxLoop,
    stopFxLoop,
    stepFx,
    renderVeilAndBadges,
    renderBadgesContent,
    positionOverlayElements,
    syncVeilTransform,
    renderAstroBar,
    unmountFrom
  };
}

module.exports = {
  createMapVeilAndFx
};
