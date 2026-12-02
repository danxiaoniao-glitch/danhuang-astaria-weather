// Shared SubRegion Map Range Highlight, Rounded Convex Hull Envelope Geometry,
// Explicit Marker Attribution & #__aw_geo_svg__ Layer Controller (Player + Dev).

const { esc, norm, stripParen, clampUi } = require('../host/domUtils');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../regions');

const AW_GEO_DRAFT_STORAGE_KEY = '__astaria_dev_subregion_lasso_drafts__';

const AW_GEO_PALETTE = [
  { stroke: '#d97706', fill: 'rgba(245, 158, 11, 0.18)', badge: '#b45309' },
  { stroke: '#0284c7', fill: 'rgba(14, 165, 233, 0.17)', badge: '#0369a1' },
  { stroke: '#16a34a', fill: 'rgba(34, 197, 94, 0.16)', badge: '#15803d' },
  { stroke: '#9333ea', fill: 'rgba(168, 85, 247, 0.16)', badge: '#7e22ce' },
  { stroke: '#e11d48', fill: 'rgba(244, 63, 94, 0.16)', badge: '#be123c' },
  { stroke: '#0d9488', fill: 'rgba(20, 184, 166, 0.17)', badge: '#0f766e' }
];

let awGeoOptionalDevExtensionFactory = null;

function registerAwGeoDevExtension(factoryFn) {
  if (typeof factoryFn === 'function') {
    awGeoOptionalDevExtensionFactory = factoryFn;
  }
}

function getAwGeoDevExtensionFactory() {
  return awGeoOptionalDevExtensionFactory;
}

function awGeoExtractXY(pt) {
  if (!pt) return null;
  if (Array.isArray(pt) && pt.length >= 2) {
    const x = Number(pt[0]), y = Number(pt[1]);
    return (Number.isFinite(x) && Number.isFinite(y)) ? [x, y] : null;
  }
  if (typeof pt === 'object') {
    const x = Number(pt.nx != null ? pt.nx : pt.x);
    const y = Number(pt.ny != null ? pt.ny : pt.y);
    return (Number.isFinite(x) && Number.isFinite(y)) ? [x, y] : null;
  }
  return null;
}

function awGeoDistToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-18) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function awGeoPointInPolygon(point, polygon, eps = 1.5e-4) {
  const pt = awGeoExtractXY(point);
  if (!pt || !Array.isArray(polygon) || polygon.length < 3) return false;
  const [px, py] = pt;
  const verts = [];
  for (let i = 0; i < polygon.length; i++) {
    const v = awGeoExtractXY(polygon[i]);
    if (v) verts.push(v);
  }
  if (verts.length < 3) return false;

  const tol = Number.isFinite(eps) && eps >= 0 ? eps : 1.5e-4;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const [x1, y1] = verts[j];
    const [x2, y2] = verts[i];
    if (awGeoDistToSegment(px, py, x1, y1, x2, y2) <= tol) {
      return true;
    }
  }

  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const [xi, yi] = verts[i];
    const [xj, yj] = verts[j];
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function awGeoComputeConvexHull(rawPoints) {
  const pts = [];
  const seen = new Set();
  for (const item of (Array.isArray(rawPoints) ? rawPoints : [])) {
    const xy = awGeoExtractXY(item);
    if (!xy) continue;
    const key = `${xy[0].toFixed(3)},${xy[1].toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pts.push(xy);
  }
  if (pts.length <= 2) return pts;

  pts.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-7) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-7) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  return hull.length >= 3 ? hull : [pts[0], pts[pts.length - 1]];
}

function awGeoCirclePath(cx, cy, r) {
  const x = Number.isFinite(cx) ? cx : 0;
  const y = Number.isFinite(cy) ? cy : 0;
  const rad = Math.max(2, Number.isFinite(r) ? r : 24);
  const xL = (x - rad).toFixed(2);
  const xR = (x + rad).toFixed(2);
  const yS = y.toFixed(2);
  const rS = rad.toFixed(2);
  return `M ${xL} ${yS} A ${rS} ${rS} 0 1 0 ${xR} ${yS} A ${rS} ${rS} 0 1 0 ${xL} ${yS} Z`;
}

function awGeoCapsulePath(pA, pB, r) {
  const [x1, y1] = pA;
  const [x2, y2] = pB;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const rad = Math.max(4, Number.isFinite(r) ? r : 28);
  if (dist < 1e-3) {
    return awGeoCirclePath(x1, y1, rad);
  }
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const a1x = (x1 + rad * nx).toFixed(2);
  const a1y = (y1 + rad * ny).toFixed(2);
  const b1x = (x2 + rad * nx).toFixed(2);
  const b1y = (y2 + rad * ny).toFixed(2);
  const b2x = (x2 - rad * nx).toFixed(2);
  const b2y = (y2 - rad * ny).toFixed(2);
  const a2x = (x1 - rad * nx).toFixed(2);
  const a2y = (y1 - rad * ny).toFixed(2);
  const rS = rad.toFixed(2);
  return `M ${a1x} ${a1y} L ${b1x} ${b1y} A ${rS} ${rS} 0 0 1 ${b2x} ${b2y} L ${a2x} ${a2y} A ${rS} ${rS} 0 0 1 ${a1x} ${a1y} Z`;
}

function awGeoRoundedHullPath(hullPts, r) {
  const m = hullPts.length;
  const rad = Math.max(4, Number.isFinite(r) ? r : 28);
  if (m === 0) return awGeoCirclePath(0, 0, 24);
  if (m === 1) return awGeoCirclePath(hullPts[0][0], hullPts[0][1], rad);
  if (m === 2) return awGeoCapsulePath(hullPts[0], hullPts[1], rad);

  // Ensure clockwise orientation in screen space (+x right, +y down)
  let signedArea2 = 0;
  for (let i = 0; i < m; i++) {
    const [x1, y1] = hullPts[i];
    const [x2, y2] = hullPts[(i + 1) % m];
    signedArea2 += (x1 * y2 - x2 * y1);
  }
  if (Math.abs(signedArea2) < 1e-3) {
    return awGeoCapsulePath(hullPts[0], hullPts[m - 1], rad);
  }
  const ordered = signedArea2 > 0 ? hullPts : hullPts.slice().reverse();

  const normals = [];
  for (let i = 0; i < m; i++) {
    const [x1, y1] = ordered[i];
    const [x2, y2] = ordered[(i + 1) % m];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    normals.push([dy / len, -dx / len]);
  }

  const rS = rad.toFixed(2);
  const cmds = [];
  for (let i = 0; i < m; i++) {
    const [vx, vy] = ordered[i];
    const prevN = normals[(i + m - 1) % m];
    const currN = normals[i];
    const sx = (vx + rad * prevN[0]).toFixed(2);
    const sy = (vy + rad * prevN[1]).toFixed(2);
    const ex = (vx + rad * currN[0]).toFixed(2);
    const ey = (vy + rad * currN[1]).toFixed(2);
    if (i === 0) cmds.push(`M ${sx} ${sy}`);
    else cmds.push(`L ${sx} ${sy}`);
    cmds.push(`A ${rS} ${rS} 0 0 1 ${ex} ${ey}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

function awGeoComputeSubRegionEnvelopePath(pointsOrOpts, radiusPx, extraOpts) {
  let rawPoints = [];
  let radius = 32;
  let explicitPolygonPx = null;
  let anchorPx = [120, 120];

  if (Array.isArray(pointsOrOpts)) {
    rawPoints = pointsOrOpts;
    if (Number.isFinite(Number(radiusPx))) radius = Number(radiusPx);
    if (extraOpts && typeof extraOpts === 'object') {
      if (Array.isArray(extraOpts.polygonPx)) explicitPolygonPx = extraOpts.polygonPx;
      if (Array.isArray(extraOpts.anchorPx)) anchorPx = extraOpts.anchorPx;
    }
  } else if (pointsOrOpts && typeof pointsOrOpts === 'object') {
    rawPoints = Array.isArray(pointsOrOpts.points) ? pointsOrOpts.points : [];
    if (Number.isFinite(Number(pointsOrOpts.radius))) radius = Number(pointsOrOpts.radius);
    else if (Number.isFinite(Number(radiusPx))) radius = Number(radiusPx);
    if (Array.isArray(pointsOrOpts.polygonPx)) explicitPolygonPx = pointsOrOpts.polygonPx;
    if (Array.isArray(pointsOrOpts.anchorPx)) anchorPx = pointsOrOpts.anchorPx;
  }

  const r = clampUi(radius, 8, 96);

  if (Array.isArray(explicitPolygonPx) && explicitPolygonPx.length >= 3) {
    const validPoly = explicitPolygonPx.map(awGeoExtractXY).filter(Boolean);
    if (validPoly.length >= 3) {
      const d = validPoly
        .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
        .join(' ') + ' Z';
      return {
        kind: 'polygon',
        path: d,
        d,
        hull: validPoly,
        pointsCount: validPoly.length,
        toString() { return this.path; }
      };
    }
  }

  const cleanPts = (Array.isArray(rawPoints) ? rawPoints : []).map(awGeoExtractXY).filter(Boolean);
  if (cleanPts.length === 0) {
    const anc = awGeoExtractXY(anchorPx) || [120, 120];
    const d = awGeoCirclePath(anc[0], anc[1], 24);
    return {
      kind: 'empty-warning',
      path: d,
      d,
      center: anc,
      radius: 24,
      hull: [],
      pointsCount: 0,
      toString() { return this.path; }
    };
  }
  if (cleanPts.length === 1) {
    const d = awGeoCirclePath(cleanPts[0][0], cleanPts[0][1], r);
    return {
      kind: 'single-circle',
      path: d,
      d,
      center: cleanPts[0],
      radius: r,
      hull: cleanPts,
      pointsCount: 1,
      toString() { return this.path; }
    };
  }

  const hull = awGeoComputeConvexHull(cleanPts);
  if (hull.length <= 2) {
    const p0 = hull[0] || cleanPts[0];
    const p1 = hull[hull.length - 1] || cleanPts[cleanPts.length - 1];
    const dist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d = dist < 1e-3 ? awGeoCirclePath(p0[0], p0[1], r) : awGeoCapsulePath(p0, p1, r);
    return {
      kind: dist < 1e-3 ? 'single-circle' : 'capsule',
      path: d,
      d,
      hull,
      pointsCount: cleanPts.length,
      toString() { return this.path; }
    };
  }

  const d = awGeoRoundedHullPath(hull, r);
  return {
    kind: 'rounded-hull',
    path: d,
    d,
    hull,
    pointsCount: cleanPts.length,
    toString() { return this.path; }
  };
}

function awGeoDoesMarkerMatchKeyword(marker, kw) {
  if (!marker || !kw) return false;
  const rawName = String(marker.name || '').trim();
  const rawStem = String(marker.stem || stripParen(rawName)).trim();
  const kStr = String(kw || '').trim();
  const kStem = stripParen(kStr);
  if (!rawName || !kStr) return false;

  const nName = marker.normName || norm(rawName);
  const nStem = marker.normStem || norm(rawStem);
  const nKw = norm(kStr);
  const nKwStem = norm(kStem);
  if (!nName || !nKw) return false;

  if (nName === nKw || nStem === nKw || nName === nKwStem || nStem === nKwStem) return true;
  if (rawName.includes(kStr) || (rawStem && rawStem.includes(kStr))) return true;
  if (nStem.length >= 2 && (kStr.includes(rawStem) || nKw.includes(nStem))) return true;
  return false;
}

function awGeoMatchSubRegionMarkers(subRegion, markers, opts) {
  if (!subRegion || !Array.isArray(markers) || !markers.length) return [];
  const options = opts || {};
  const poly = Array.isArray(options.polygon)
    ? options.polygon
    : (Array.isArray(subRegion.polygon) ? subRegion.polygon : null);
  const usePoly = options.ignorePolygon !== true && Array.isArray(poly) && poly.length >= 3;

  if (usePoly && options.keywordsOnly !== true) {
    return markers.filter(m => m && awGeoPointInPolygon([m.nx, m.ny], poly));
  }

  const kwList = Array.isArray(subRegion.keywords) && subRegion.keywords.length
    ? subRegion.keywords
    : (subRegion.name ? [subRegion.name] : []);
  if (!kwList.length) return [];

  return markers.filter(m => m && kwList.some(kw => awGeoDoesMarkerMatchKeyword(m, kw)));
}

function awGeoLoadDraftsMap(storage) {
  if (!storage || typeof storage.getItem !== 'function') return {};
  try {
    const raw = storage.getItem(AW_GEO_DRAFT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function awGeoHasActiveOverlay(UI) {
  if (!UI) return false;
  if (UI.lassoOpen || UI.lassoMode || UI.geoAuditMode) return true;
  if (UI.subRegHighlightOn && (UI.activeHighlightSubId || (UI.activeHighlightRegionAll && (UI.subRegOpen || UI.selectedRegionId)))) {
    return true;
  }
  return false;
}

function createMapSubRegionHighlight(ctx) {
  const c = ctx || {};
  const MAP_IMG_W = Number.isFinite(c.imgW) ? c.imgW : 4864;
  const MAP_IMG_H = Number.isFinite(c.imgH) ? c.imgH : 2774;
  const getUI = () => c.UI || {};

  function toCanvasPx(nx, ny) {
    if (typeof c.toCanvasPx === 'function') return c.toCanvasPx(nx, ny);
    const UI = getUI();
    return [
      (UI.k || 0) * (nx * MAP_IMG_W) + (UI.ox || 0),
      (UI.k || 0) * (ny * MAP_IMG_H) + (UI.oy || 0)
    ];
  }

  function ensureGeoSvgLayer() {
    const UI = getUI();
    const doc = UI.doc, canvas = UI.canvas;
    if (!doc || !canvas) return null;
    const w = canvas.clientWidth || canvas.offsetWidth || 1;
    const h = canvas.clientHeight || canvas.offsetHeight || 1;

    if (!UI.geoSvg || UI.geoSvg.parentElement !== canvas) {
      const svg = typeof doc.createElementNS === 'function'
        ? doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
        : (typeof doc.createElement === 'function' ? doc.createElement('svg') : null);
      if (!svg) return null;
      svg.id = '__aw_geo_svg__';
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none;z-index:8895';
      const ov = UI.overlayHost;
      if (ov && ov.parentElement === canvas) canvas.insertBefore(svg, ov);
      else canvas.appendChild(svg);
      UI.geoSvg = svg;
    } else if (+UI.geoSvg.getAttribute('width') !== w || +UI.geoSvg.getAttribute('height') !== h) {
      UI.geoSvg.setAttribute('width', w);
      UI.geoSvg.setAttribute('height', h);
      UI.geoSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }
    return UI.geoSvg;
  }

  function resolveEffectiveSubRegionSpec(sr, draftsMap) {
    if (!sr) return null;
    const draft = draftsMap && draftsMap[sr.id];
    if (!draft || typeof draft !== 'object') return sr;
    return Object.assign({}, sr, {
      name: draft.name || sr.name,
      keywords: Array.isArray(draft.keywords) ? draft.keywords : sr.keywords,
      polygon: Array.isArray(draft.polygon) && draft.polygon.length >= 3 ? draft.polygon : sr.polygon
    });
  }

  function getActiveMarkerHighlightSet() {
    const UI = getUI();
    if (!awGeoHasActiveOverlay(UI)) return null;
    if (c.geoDevTool && typeof c.geoDevTool.getHighlightedMarkerNormSet === 'function') {
      const devSet = c.geoDevTool.getHighlightedMarkerNormSet();
      if (devSet) return devSet;
    }
    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const draftsMap = c.geoDevTool && typeof c.geoDevTool.getDraftsMap === 'function'
      ? c.geoDevTool.getDraftsMap()
      : {};
    const targetSubIds = [];
    if (UI.activeHighlightSubId) {
      targetSubIds.push(UI.activeHighlightSubId);
    } else if (UI.activeHighlightRegionAll) {
      const rid = UI.subRegRegionId || UI.selectedRegionId || (UI.snapshot && UI.snapshot.currentRegion && UI.snapshot.currentRegion.id) || '';
      const regMeta = REGION_BY_ID[rid];
      if (regMeta && Array.isArray(regMeta.subRegions)) {
        regMeta.subRegions.forEach(s => targetSubIds.push(s.id));
      }
    }
    const hitNames = new Set();
    targetSubIds.forEach(sid => {
      const baseSr = SUBREGION_BY_ID[sid] || (draftsMap[sid] ? draftsMap[sid] : null);
      if (!baseSr) return;
      const sr = resolveEffectiveSubRegionSpec(baseSr, draftsMap);
      const matched = awGeoMatchSubRegionMarkers(sr, markers);
      matched.forEach(m => {
        if (m.normName) hitNames.add(m.normName);
        if (m.normStem) hitNames.add(m.normStem);
      });
    });
    return hitNames;
  }

  function renderGeoOverlay() {
    const UI = getUI();
    const svg = ensureGeoSvgLayer();
    if (!svg) return;

    if (!awGeoHasActiveOverlay(UI)) {
      if (svg.innerHTML) svg.innerHTML = '';
      svg.style.display = 'none';
      return;
    }
    svg.style.display = 'block';

    // Delegate to dev lasso / audit renderer when dev tool mode is active
    if (c.geoDevTool && (UI.lassoMode || UI.geoAuditMode || UI.lassoOpen) && typeof c.geoDevTool.renderSvgOverlay === 'function') {
      c.geoDevTool.renderSvgOverlay(svg);
      return;
    }

    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const draftsMap = c.geoDevTool && typeof c.geoDevTool.getDraftsMap === 'function'
      ? c.geoDevTool.getDraftsMap()
      : {};
    const padR = clampUi(105 * (UI.k || 0.25), 26, 58);

    const specsToDraw = [];
    if (UI.activeHighlightSubId) {
      const baseSr = SUBREGION_BY_ID[UI.activeHighlightSubId] || draftsMap[UI.activeHighlightSubId];
      if (baseSr) {
        specsToDraw.push({ sr: resolveEffectiveSubRegionSpec(baseSr, draftsMap), colorIdx: 0, isPrimary: true });
      }
    } else if (UI.activeHighlightRegionAll) {
      const rid = UI.subRegRegionId || UI.selectedRegionId || (UI.snapshot && UI.snapshot.currentRegion && UI.snapshot.currentRegion.id) || '';
      const regMeta = REGION_BY_ID[rid];
      if (regMeta && Array.isArray(regMeta.subRegions)) {
        regMeta.subRegions.forEach((baseSr, idx) => {
          specsToDraw.push({ sr: resolveEffectiveSubRegionSpec(baseSr, draftsMap), colorIdx: idx % AW_GEO_PALETTE.length, isPrimary: false });
        });
      }
    }

    if (!specsToDraw.length) {
      svg.innerHTML = '';
      return;
    }

    const parts = [];
    specsToDraw.forEach(({ sr, colorIdx, isPrimary }) => {
      const pal = AW_GEO_PALETTE[colorIdx % AW_GEO_PALETTE.length];
      const matched = awGeoMatchSubRegionMarkers(sr, markers);
      const ptsPx = matched.map(m => toCanvasPx(m.nx, m.ny));
      const polyPx = (Array.isArray(sr.polygon) && sr.polygon.length >= 3)
        ? sr.polygon.map(pt => toCanvasPx(pt[0], pt[1]))
        : null;
      const parentReg = REGION_BY_ID[sr.regionId] || REGIONS[0];
      const anchorPx = parentReg ? toCanvasPx(parentReg.nx, parentReg.ny) : [120, 120];
      const env = awGeoComputeSubRegionEnvelopePath(ptsPx, padR, { polygonPx: polyPx, anchorPx });

      const dashAttr = env.kind === 'empty-warning' ? ' stroke-dasharray="5,4"' : '';
      const fillCol = env.kind === 'empty-warning' ? 'rgba(245, 158, 11, 0.06)' : pal.fill;
      const strokeW = isPrimary ? '2' : '1.5';

      parts.push(
        `<path class="aw-geo-envelope aw-geo-envelope--${esc(env.kind)}" data-aw-geo-sub="${esc(sr.id)}" data-aw-geo-kind="${esc(env.kind)}" d="${env.path}" fill="${fillCol}" stroke="${pal.stroke}" stroke-width="${strokeW}" stroke-linejoin="round"${dashAttr}/>`
      );

      matched.forEach(m => {
        const [mx, my] = toCanvasPx(m.nx, m.ny);
        parts.push(
          `<circle class="aw-geo-pin-halo" data-aw-geo-pin="${esc(m.name)}" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="7" fill="rgba(251, 191, 36, 0.22)" stroke="${pal.stroke}" stroke-width="1.6"/>`
        );
      });
    });

    svg.innerHTML = parts.join('');
  }

  return {
    ensureGeoSvgLayer,
    renderGeoOverlay,
    getActiveMarkerHighlightSet,
    hasActiveGeoOverlay: () => awGeoHasActiveOverlay(getUI())
  };
}

module.exports = {
  AW_GEO_DRAFT_STORAGE_KEY,
  AW_GEO_PALETTE,
  registerAwGeoDevExtension,
  getAwGeoDevExtensionFactory,
  pointInPolygon: awGeoPointInPolygon,
  awGeoPointInPolygon,
  computeConvexHull: awGeoComputeConvexHull,
  awGeoComputeConvexHull,
  computeSubRegionEnvelopePath: awGeoComputeSubRegionEnvelopePath,
  awGeoComputeSubRegionEnvelopePath,
  doesMarkerMatchKeyword: awGeoDoesMarkerMatchKeyword,
  awGeoDoesMarkerMatchKeyword,
  matchSubRegionMarkers: awGeoMatchSubRegionMarkers,
  awGeoMatchSubRegionMarkers,
  awGeoLoadDraftsMap,
  awGeoHasActiveOverlay,
  createMapSubRegionHighlight
};
