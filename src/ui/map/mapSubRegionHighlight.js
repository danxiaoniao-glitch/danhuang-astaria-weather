// Shared SubRegion Map Range Highlight, Seamless 50-SubRegion Voronoi Tiling,
// Rounded Convex Hull Envelope Geometry, Explicit Marker Attribution & #__aw_geo_svg__ Controller.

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

const AW_REGION_COLOR_FAMILIES = {
  augustium: { stroke: '#d97706', h: 42, s: 92, l: 52 },
  nosgard: { stroke: '#dc2626', h: 0, s: 78, l: 56 },
  bernes_fog: { stroke: '#2563eb', h: 217, s: 85, l: 56 },
  exile_frozen: { stroke: '#0891b2', h: 190, s: 82, l: 46 },
  frost_ridge: { stroke: '#4f46e5', h: 238, s: 68, l: 58 },
  vania_peaks: { stroke: '#9333ea', h: 272, s: 76, l: 58 },
  beast_steppe: { stroke: '#65a30d', h: 84, s: 72, l: 44 },
  storm_desert: { stroke: '#ea580c', h: 22, s: 88, l: 52 },
  dragon_spine: { stroke: '#be123c', h: 345, s: 76, l: 48 },
  kemosh: { stroke: '#9a3412', h: 16, s: 75, l: 38 },
  elven_court: { stroke: '#059669', h: 158, s: 82, l: 40 },
  endless_trees: { stroke: '#0d9488', h: 173, s: 76, l: 38 },
  wailing_swamp: { stroke: '#6d28d9', h: 262, s: 62, l: 48 },
  sahra: { stroke: '#ca8a04', h: 48, s: 90, l: 46 },
  solentis: { stroke: '#0284c7', h: 200, s: 88, l: 48 }
};

function awGeoGetSubRegionColorStyle(regionId, subIdx = 0, isPrimary = false) {
  const fam = AW_REGION_COLOR_FAMILIES[regionId] || AW_REGION_COLOR_FAMILIES.augustium;
  const alphaBase = isPrimary ? 0.28 : (0.18 + (subIdx % 4) * 0.025);
  const lightShift = ((subIdx % 3) - 1) * 4;
  const l = Math.max(24, Math.min(72, fam.l + lightShift));
  return {
    stroke: fam.stroke,
    fill: `hsla(${fam.h}, ${fam.s}%, ${l}%, ${alphaBase.toFixed(3)})`,
    dimFill: `hsla(${fam.h}, ${fam.s}%, ${l}%, 0.15)`
  };
}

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

function awGeoPolygonArea(polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return 0;
  let sum = 0;
  for (let i = 0, n = polygon.length; i < n; i++) {
    const p1 = awGeoExtractXY(polygon[i]);
    const p2 = awGeoExtractXY(polygon[(i + 1) % n]);
    if (!p1 || !p2) continue;
    sum += (p1[0] * p2[1] - p2[0] * p1[1]);
  }
  return Math.abs(sum) * 0.5;
}

function awGeoPolygonCentroid(polygon) {
  if (!Array.isArray(polygon) || !polygon.length) return [0.5, 0.5];
  const pts = polygon.map(awGeoExtractXY).filter(Boolean);
  if (!pts.length) return [0.5, 0.5];
  if (pts.length < 3) {
    const sx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const sy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return [sx, sy];
  }
  let area2 = 0, cx = 0, cy = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % n];
    const cross = x1 * y2 - x2 * y1;
    area2 += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(area2) < 1e-9) {
    const sx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const sy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return [sx, sy];
  }
  return [cx / (3 * area2), cy / (3 * area2)];
}

// Sutherland-Hodgman half-plane clip: keep { (x, y) | a*x + b*y <= c }
function awGeoClipPolygonHalfPlane(polygon, a, b, c) {
  if (!Array.isArray(polygon) || polygon.length < 3) return [];
  const out = [];
  const n = polygon.length;
  const EPS = 1e-11;

  for (let i = 0; i < n; i++) {
    const P = polygon[i];
    const Q = polygon[(i + 1) % n];
    const dP = a * P[0] + b * P[1] - c;
    const dQ = a * Q[0] + b * Q[1] - c;
    const inP = dP <= EPS;
    const inQ = dQ <= EPS;

    if (inP && inQ) {
      out.push(Q);
    } else if (inP && !inQ) {
      const denom = dP - dQ;
      const t = Math.abs(denom) > 1e-15 ? (dP / denom) : 0.5;
      out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]);
    } else if (!inP && inQ) {
      const denom = dP - dQ;
      const t = Math.abs(denom) > 1e-15 ? (dP / denom) : 0.5;
      out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]);
      out.push(Q);
    }
  }

  if (out.length < 3) return [];
  const dedup = [];
  for (let i = 0; i < out.length; i++) {
    const cur = out[i];
    const prev = dedup.length ? dedup[dedup.length - 1] : out[out.length - 1];
    if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) > 1e-9) {
      dedup.push(cur);
    }
  }
  return dedup.length >= 3 ? dedup : [];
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

function awGeoComputeSubRegionSeeds(regionsList, markersList) {
  const regs = Array.isArray(regionsList) && regionsList.length ? regionsList : REGIONS;
  const markers = Array.isArray(markersList) ? markersList : [];
  const seeds = [];

  regs.forEach(reg => {
    const rx = Number.isFinite(Number(reg.nx)) ? Number(reg.nx) : 0.5;
    const ry = Number.isFinite(Number(reg.ny)) ? Number(reg.ny) : 0.5;
    const subs = Array.isArray(reg.subRegions) ? reg.subRegions : [];
    const K = Math.max(1, subs.length);

    subs.forEach((sr, m) => {
      const kws = Array.isArray(sr.keywords) && sr.keywords.length ? sr.keywords : [sr.name];
      const trusted = markers.filter(mk => {
        if (!mk || mk.nx == null || mk.ny == null) return false;
        if (!kws.some(kw => awGeoDoesMarkerMatchKeyword(mk, kw))) return false;
        return Math.hypot(Number(mk.nx) - rx, Number(mk.ny) - ry) <= 0.18;
      });

      let sx, sy;
      if (trusted.length >= 1) {
        const xs = trusted.map(t => Number(t.nx)).sort((a, b) => a - b);
        const ys = trusted.map(t => Number(t.ny)).sort((a, b) => a - b);
        const mid = Math.floor(trusted.length / 2);
        const medX = trusted.length % 2 === 1 ? xs[mid] : 0.5 * (xs[mid - 1] + xs[mid]);
        const medY = trusted.length % 2 === 1 ? ys[mid] : 0.5 * (ys[mid - 1] + ys[mid]);
        sx = 0.88 * medX + 0.12 * rx;
        sy = 0.88 * medY + 0.12 * ry;
      } else {
        const theta = -Math.PI / 2 + (2 * Math.PI * m) / K;
        sx = rx + 0.032 * Math.cos(theta);
        sy = ry + 0.032 * Math.sin(theta);
      }

      seeds.push({
        id: sr.id,
        name: sr.name,
        regionId: reg.id,
        subIdx: m,
        sx: clampUi(sx, 0.02, 0.98),
        sy: clampUi(sy, 0.02, 0.98)
      });
    });
  });

  // Step 3: Minimum distance repulsion (< 0.012 -> push apart to 0.014)
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (let i = 0; i < seeds.length; i++) {
      for (let j = i + 1; j < seeds.length; j++) {
        const a = seeds[i], b = seeds[j];
        let dx = b.sx - a.sx;
        let dy = b.sy - a.sy;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.012) {
          moved = true;
          if (dist < 1e-7) {
            const ang = (i * 1.6180339 + j * 0.754877) * Math.PI * 2;
            dx = Math.cos(ang);
            dy = Math.sin(ang);
            dist = 1;
          }
          const ux = dx / dist;
          const uy = dy / dist;
          const halfPush = 0.5 * (0.014 - (dist === 1 && b.sx === a.sx ? 0 : dist));
          a.sx = clampUi(a.sx - ux * halfPush, 0.015, 0.985);
          a.sy = clampUi(a.sy - uy * halfPush, 0.015, 0.985);
          b.sx = clampUi(b.sx + ux * halfPush, 0.015, 0.985);
          b.sy = clampUi(b.sy + uy * halfPush, 0.015, 0.985);
        }
      }
    }
    if (!moved) break;
  }

  return seeds;
}

let awGeoCachedVoronoiSig = '';
let awGeoCachedVoronoiResult = null;

function awGeoComputeVoronoiCells(regionsList, markersList, geoRevision = 0) {
  const regs = Array.isArray(regionsList) && regionsList.length ? regionsList : REGIONS;
  const markers = Array.isArray(markersList) ? markersList : [];
  const isDefaultRegs = regs === REGIONS;
  const rev = geoRevision;
  const sig = isDefaultRegs
    ? `${rev}:${regs.length}:${markers.length}:${markers.slice(0, 12).map(m => `${m.name}@${m.nx},${m.ny}`).join('|')}`
    : '';
  if (isDefaultRegs && sig && awGeoCachedVoronoiSig === sig && awGeoCachedVoronoiResult) {
    return awGeoCachedVoronoiResult;
  }

  const seeds = awGeoComputeSubRegionSeeds(regs, markers);
  const cells = [];
  const byId = {};
  let totalArea = 0;

  for (let i = 0; i < seeds.length; i++) {
    const si = seeds[i];
    const xi = si.sx, yi = si.sy;
    const ri2 = xi * xi + yi * yi;
    let poly = [[0, 0], [1, 0], [1, 1], [0, 1]];

    for (let j = 0; j < seeds.length; j++) {
      if (i === j) continue;
      const sj = seeds[j];
      const xj = sj.sx, yj = sj.sy;
      const a = 2 * (xj - xi);
      const b = 2 * (yj - yi);
      const c = (xj * xj + yj * yj) - ri2;
      poly = awGeoClipPolygonHalfPlane(poly, a, b, c);
      if (poly.length < 3) break;
    }

    const area = awGeoPolygonArea(poly);
    const centroid = awGeoPolygonCentroid(poly);
    totalArea += area;
    byId[si.id] = poly;
    cells.push({
      id: si.id,
      name: si.name,
      regionId: si.regionId,
      subIdx: si.subIdx,
      seed: [xi, yi],
      polygon: poly,
      vertices: poly,
      area,
      centroid
    });
  }

  cells.byId = byId;
  cells.totalArea = totalArea;
  if (isDefaultRegs && sig) {
    awGeoCachedVoronoiSig = sig;
    awGeoCachedVoronoiResult = cells;
  }
  return cells;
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

function awGeoHasHighlightOverlay(UI) {
  if (!UI) return false;
  if (UI.lassoOpen || UI.lassoMode || UI.geoAuditMode || UI.continentalMeshOn) return true;
  if (UI.subRegHighlightOn && (UI.activeHighlightSubId || (UI.activeHighlightRegionAll && (UI.subRegOpen || UI.selectedRegionId)))) {
    return true;
  }
  return false;
}

function awGeoHasActiveOverlay(UI) {
  if (!UI) return false;
  if (awGeoHasHighlightOverlay(UI)) return true;
  if (UI.landmarkPlacementActive || UI.landmarkPopOpen || UI.landmarkDraggingId) return true;
  if (UI.landmarkDisplayMode !== 'hidden' && Number(UI.activeLandmarksCount) > 0) return true;
  return false;
}

function createMapSubRegionHighlight(ctx) {
  const c = ctx || {};
  const MAP_IMG_W = Number.isFinite(c.imgW) ? c.imgW : 4864;
  const MAP_IMG_H = Number.isFinite(c.imgH) ? c.imgH : 2774;
  const getUI = () => c.UI || {};
  let lastSeenGeoRev = -1;

  function reconcileGeoRevisionIfNeeded() {
    const UI = getUI();
    const curRev = c.opts?.api?.environment?.getGeoRevision?.() || 0;
    if (curRev === lastSeenGeoRev) return;
    lastSeenGeoRev = curRev;
    awGeoCachedVoronoiSig = '';
    awGeoCachedVoronoiResult = null;
    let geo = null;
    try { geo = c.opts?.api?.environment?.getEffectiveGeo?.() || null; } catch (e) { geo = null; }
    if (!geo) return;

    if (UI.activeHighlightSubId && !geo.subRegionById[UI.activeHighlightSubId]) {
      const targetSub = geo.subRegionRedirects && geo.subRegionRedirects[UI.activeHighlightSubId];
      if (targetSub && geo.subRegionById[targetSub]) {
        UI.activeHighlightSubId = targetSub;
        UI.subRegRegionId = geo.subRegionById[targetSub].regionId;
      } else {
        UI.activeHighlightSubId = '';
      }
    }
    for (const rKey of ['selectedRegionId', 'subRegRegionId']) {
      const rid = UI[rKey];
      if (rid && !geo.regionById[rid]) {
        const legSubs = geo.legacyGeoRedirects && geo.legacyGeoRedirects[rid];
        const firstSub = Array.isArray(legSubs) && legSubs[0] ? geo.subRegionById[legSubs[0]] : null;
        UI[rKey] = (firstSub && firstSub.regionId) || (geo.regions[0] && geo.regions[0].id) || '';
      }
    }
  }

  function getActiveDevDraftsIfEditing() {
    const UI = getUI();
    if (c.geoDevTool && (UI.lassoOpen || UI.lassoMode || UI.geoAuditMode) && typeof c.geoDevTool.getDraftsMap === 'function') {
      return c.geoDevTool.getDraftsMap() || {};
    }
    return {};
  }

  function queryShapePolygon(subId) {
    if (!subId) return null;
    const fn = c.opts?.api?.environment?.getSubRegionShape;
    if (!fn) return null;
    try {
      const sh = fn(subId);
      return (sh && Array.isArray(sh.polygon) && sh.polygon.length >= 3) ? sh.polygon : null;
    } catch (e) {
      return null;
    }
  }

  function toCanvasPx(nx, ny) {
    if (typeof c.toCanvasPx === 'function') return c.toCanvasPx(nx, ny);
    const UI = getUI();
    return [
      (UI.k || 0) * (nx * MAP_IMG_W) + (UI.ox || 0),
      (UI.k || 0) * (ny * MAP_IMG_H) + (UI.oy || 0)
    ];
  }

  function toImagePx(nx, ny) {
    return [nx * MAP_IMG_W, ny * MAP_IMG_H];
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

  function resolveEffectiveSubRegionSpec(sr, draftsMap, voronoiById) {
    if (!sr) return null;
    const draft = draftsMap && draftsMap[sr.id];
    const vPoly = voronoiById && voronoiById[sr.id];
    let effectivePolygon;
    if (draft && Array.isArray(draft.polygon) && draft.polygon.length >= 3) {
      effectivePolygon = draft.polygon;
    } else if (Array.isArray(sr.polygon) && sr.polygon.length >= 3) {
      effectivePolygon = sr.polygon;
    } else if (Array.isArray(vPoly) && vPoly.length >= 3) {
      effectivePolygon = vPoly;
    } else {
      const shPoly = queryShapePolygon(sr.id);
      if (shPoly) effectivePolygon = shPoly;
    }
    return Object.assign({}, sr, {
      name: (draft && draft.name) || sr.name,
      keywords: (draft && Array.isArray(draft.keywords)) ? draft.keywords : sr.keywords,
      polygon: effectivePolygon
    });
  }

  function getActiveMarkerHighlightSet() {
    const UI = getUI();
    reconcileGeoRevisionIfNeeded();
    if (!awGeoHasHighlightOverlay(UI)) return null;
    if (c.geoDevTool && (UI.lassoOpen || UI.lassoMode || UI.geoAuditMode) && typeof c.geoDevTool.getHighlightedMarkerNormSet === 'function') {
      const devSet = c.geoDevTool.getHighlightedMarkerNormSet();
      if (devSet) return devSet;
    }
    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const draftsMap = getActiveDevDraftsIfEditing();
    const voronoi = awGeoComputeVoronoiCells(REGIONS, markers, c.opts?.api?.environment?.getGeoRevision?.() || 0);
    const targetSubIds = [];
    if (UI.activeHighlightSubId) {
      targetSubIds.push(UI.activeHighlightSubId);
    } else if (UI.continentalMeshOn) {
      REGIONS.forEach(r => (r.subRegions || []).forEach(s => targetSubIds.push(s.id)));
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
      const sr = resolveEffectiveSubRegionSpec(baseSr, draftsMap, voronoi.byId);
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
    reconcileGeoRevisionIfNeeded();
    const svg = ensureGeoSvgLayer();
    if (!svg) return;

    if (!awGeoHasHighlightOverlay(UI)) {
      if (svg.innerHTML) svg.innerHTML = '';
      svg._awGeoStructKey = '';
      svg.style.display = 'none';
      return;
    }
    svg.style.display = 'block';

    if (c.geoDevTool && (UI.lassoMode || UI.geoAuditMode || UI.lassoOpen) && typeof c.geoDevTool.renderSvgOverlay === 'function') {
      svg._awGeoStructKey = '';
      c.geoDevTool.renderSvgOverlay(svg);
      return;
    }

    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const geoRev = c.opts?.api?.environment?.getGeoRevision?.() || 0;
    const effK = Math.max(1e-4, Number(UI.k) || 0.25);
    const ox = Number.isFinite(Number(UI.ox)) ? Number(UI.ox) : 0;
    const oy = Number.isFinite(Number(UI.oy)) ? Number(UI.oy) : 0;
    const screenK = Math.max(1e-4, Number(UI.anchorK) || effK);
    const invK = 1 / screenK;
    const activeRid = UI.subRegRegionId || UI.selectedRegionId || (UI.snapshot && UI.snapshot.currentRegion && UI.snapshot.currentRegion.id) || '';
    const structKey = `${geoRev}|${UI.continentalMeshOn ? 1 : 0}|${UI.activeHighlightSubId || ''}|${UI.activeHighlightRegionAll ? activeRid : ''}|${markers.length}`;
    const existingG = typeof svg.querySelector === 'function' ? svg.querySelector('g[data-aw-geo-transform="1"]') : null;

    // Fast 60fps in-place transform path (real DOM): zero innerHTML teardown during pan/zoom!
    if (existingG && svg._awGeoStructKey === structKey) {
      const nextTf = `translate(${ox.toFixed(2)}, ${oy.toFixed(2)}) scale(${effK.toFixed(6)})`;
      if (existingG._awLastTf !== nextTf) {
        existingG._awLastTf = nextTf;
        existingG.setAttribute('transform', nextTf);
      }
      const prevInvK = Number(svg._awGeoInvK) || 0;
      const relDelta = prevInvK > 0 ? Math.abs(invK - prevInvK) / prevInvK : 1;
      // Perf: envelope <path> strokes use vector-effect="non-scaling-stroke", so their
      // stroke-width/dasharray are constant screen pixels and never need rewriting during
      // pan/zoom (that used to re-rasterize all 53 polygons every frame).
      // Labels keep exact per-frame font-size compensation (measured faster than a
      // per-label counter-scale transform); pin halos use an 8% threshold plus a settle
      // pass so a long zoom gesture does not rewrite them on every frame.
      const needsExact = prevInvK <= 0 || relDelta > 1e-3;
      if (needsExact) {
        svg._awGeoInvK = invK;
        if (typeof existingG.querySelectorAll === 'function') {
          existingG.querySelectorAll('text.aw-geo-cell-label').forEach(el => {
            const baseFont = Number(el.getAttribute('data-aw-base-font')) || 9.5;
            el.setAttribute('font-size', (baseFont * invK).toFixed(2));
            if (el.style) el.style.strokeWidth = `${(2.6 * invK).toFixed(2)}px`;
          });
        }
      }
      const applyHaloExact = () => {
        svg._awGeoHaloInvK = invK;
        if (typeof existingG.querySelectorAll !== 'function') return;
        existingG.querySelectorAll('circle.aw-geo-pin-halo').forEach(el => {
          el.setAttribute('r', (7 * invK).toFixed(2));
          el.setAttribute('stroke-width', '1.6');
        });
      };
      const prevHaloInvK = Number(svg._awGeoHaloInvK) || 0;
      if (prevHaloInvK <= 0 || relDelta > 0.08) applyHaloExact();
      else if (prevHaloInvK !== invK) {
        if (svg._awGeoHaloTimer) clearTimeout(svg._awGeoHaloTimer);
        svg._awGeoHaloTimer = setTimeout(() => {
          svg._awGeoHaloTimer = null;
          try { applyHaloExact(); } catch (e) { /* overlay gone */ }
        }, 140);
      }
      return;
    }

    const draftsMap = getActiveDevDraftsIfEditing();
    const voronoi = awGeoComputeVoronoiCells(REGIONS, markers, geoRev);
    const padR = clampUi(105 * effK, 26, 58) / effK;

    const specsToDraw = [];
    if (UI.continentalMeshOn) {
      REGIONS.forEach(reg => {
        (reg.subRegions || []).forEach((baseSr, idx) => {
          const isPrimary = UI.activeHighlightSubId === baseSr.id;
          specsToDraw.push({
            sr: resolveEffectiveSubRegionSpec(baseSr, draftsMap, voronoi.byId),
            subIdx: idx,
            isPrimary,
            showLabel: true,
            showPins: isPrimary
          });
        });
      });
    } else if (UI.activeHighlightSubId) {
      const baseSr = SUBREGION_BY_ID[UI.activeHighlightSubId] || draftsMap[UI.activeHighlightSubId];
      if (baseSr) {
        specsToDraw.push({
          sr: resolveEffectiveSubRegionSpec(baseSr, draftsMap, voronoi.byId),
          subIdx: 0,
          isPrimary: true,
          showLabel: true,
          showPins: true
        });
      }
    } else if (UI.activeHighlightRegionAll) {
      const rid = UI.subRegRegionId || UI.selectedRegionId || (UI.snapshot && UI.snapshot.currentRegion && UI.snapshot.currentRegion.id) || '';
      const regMeta = REGION_BY_ID[rid];
      if (regMeta && Array.isArray(regMeta.subRegions)) {
        regMeta.subRegions.forEach((baseSr, idx) => {
          specsToDraw.push({
            sr: resolveEffectiveSubRegionSpec(baseSr, draftsMap, voronoi.byId),
            subIdx: idx,
            isPrimary: false,
            showLabel: true,
            showPins: true
          });
        });
      }
    }

    if (!specsToDraw.length) {
      svg.innerHTML = '';
      return;
    }

    const parts = [];
    specsToDraw.forEach(({ sr, subIdx, isPrimary, showLabel, showPins }) => {
      const col = awGeoGetSubRegionColorStyle(sr.regionId, subIdx, isPrimary);
      const matched = awGeoMatchSubRegionMarkers(sr, markers);
      const ptsImg = matched.map(m => toImagePx(m.nx, m.ny));
      const polyImg = (Array.isArray(sr.polygon) && sr.polygon.length >= 3)
        ? sr.polygon.map(pt => toImagePx(pt[0], pt[1]))
        : null;
      const parentReg = REGION_BY_ID[sr.regionId] || REGIONS[0];
      const anchorImg = parentReg ? toImagePx(parentReg.nx, parentReg.ny) : [120 * invK, 120 * invK];
      const env = awGeoComputeSubRegionEnvelopePath(ptsImg, padR, { polygonPx: polyImg, anchorPx: anchorImg });

      const ptsPx = matched.map(m => toCanvasPx(m.nx, m.ny));
      const polyPx = (Array.isArray(sr.polygon) && sr.polygon.length >= 3)
        ? sr.polygon.map(pt => toCanvasPx(pt[0], pt[1]))
        : null;
      const anchorPx = parentReg ? toCanvasPx(parentReg.nx, parentReg.ny) : [120, 120];
      const envScreen = awGeoComputeSubRegionEnvelopePath(ptsPx, clampUi(105 * effK, 26, 58), { polygonPx: polyPx, anchorPx });

      const dashAttr = env.kind === 'empty-warning'
        ? ' stroke-dasharray="5,4"'
        : (isPrimary ? '' : ' stroke-dasharray="4,2"');
      const fillCol = env.kind === 'empty-warning' ? 'rgba(245, 158, 11, 0.06)' : col.fill;
      // vector-effect="non-scaling-stroke" => stroke-width / dasharray stay in screen pixels,
      // so they never have to be re-written while the <g> scale changes during pan/zoom.
      const strokeW = isPrimary ? '2.4' : '1.3';

      parts.push(
        `<path class="aw-geo-envelope aw-geo-envelope--${esc(env.kind)}" data-aw-geo-sub="${esc(sr.id)}" data-aw-geo-kind="${esc(env.kind)}" data-aw-geo-primary="${isPrimary ? '1' : '0'}" d="${env.path}" data-aw-screen-d="${envScreen.path}" fill="${fillCol}" stroke="${col.stroke}" stroke-width="${strokeW}" vector-effect="non-scaling-stroke" stroke-linejoin="round"${dashAttr}/>`
      );

      if (showLabel && Array.isArray(sr.polygon) && sr.polygon.length >= 3) {
        const [cxNorm, cyNorm] = awGeoPolygonCentroid(sr.polygon);
        const [cxImg, cyImg] = toImagePx(cxNorm, cyNorm);
        const shortName = String(sr.name || sr.id).split(/[与及·(（]/)[0].slice(0, 7);
        const baseFont = isPrimary ? 11.5 : 9.5;
        const fontSize = (baseFont * invK).toFixed(2);
        const haloW = (2.6 * invK).toFixed(2);
        parts.push(
          `<text class="aw-geo-cell-label" data-aw-geo-label="${esc(sr.id)}" data-aw-base-font="${baseFont}" x="${cxImg.toFixed(1)}" y="${cyImg.toFixed(1)}" text-anchor="middle" dominant-baseline="central" fill="${col.stroke}" font-size="${fontSize}" font-weight="${isPrimary ? '800' : '600'}" style="paint-order:stroke;stroke:rgba(255,250,240,0.88);stroke-width:${haloW}px">${esc(shortName)}</text>`
        );
      }

      if (showPins) {
        matched.forEach(m => {
          const [mxImg, myImg] = toImagePx(m.nx, m.ny);
          parts.push(
            `<circle class="aw-geo-pin-halo" data-aw-geo-pin="${esc(m.name)}" cx="${mxImg.toFixed(1)}" cy="${myImg.toFixed(1)}" r="${(7 * invK).toFixed(2)}" fill="rgba(251, 191, 36, 0.22)" stroke="${col.stroke}" stroke-width="1.6" vector-effect="non-scaling-stroke"/>`
          );
        });
      }
    });

    const tfStr = `translate(${ox.toFixed(2)}, ${oy.toFixed(2)}) scale(${effK.toFixed(6)})`;
    svg.innerHTML = `<g class="aw-geo-transform-group" data-aw-geo-transform="1" transform="${tfStr}">${parts.join('')}</g>`;
    svg._awGeoStructKey = structKey;
    svg._awGeoInvK = invK;
    svg._awGeoHaloInvK = invK;
  }

  return {
    ensureGeoSvgLayer,
    renderGeoOverlay,
    getActiveMarkerHighlightSet,
    hasActiveGeoOverlay: () => awGeoHasHighlightOverlay(getUI())
  };
}

const pointInPolygon = awGeoPointInPolygon;
const computeConvexHull = awGeoComputeConvexHull;
const computeSubRegionEnvelopePath = awGeoComputeSubRegionEnvelopePath;
const doesMarkerMatchKeyword = awGeoDoesMarkerMatchKeyword;
const matchSubRegionMarkers = awGeoMatchSubRegionMarkers;

module.exports = {
  AW_GEO_DRAFT_STORAGE_KEY,
  AW_GEO_PALETTE,
  AW_REGION_COLOR_FAMILIES,
  awGeoGetSubRegionColorStyle,
  registerAwGeoDevExtension,
  getAwGeoDevExtensionFactory,
  pointInPolygon,
  awGeoPointInPolygon,
  awGeoPolygonArea,
  awGeoPolygonCentroid,
  awGeoClipPolygonHalfPlane,
  awGeoComputeSubRegionSeeds,
  awGeoComputeVoronoiCells,
  computeConvexHull,
  awGeoComputeConvexHull,
  computeSubRegionEnvelopePath,
  awGeoComputeSubRegionEnvelopePath,
  doesMarkerMatchKeyword,
  awGeoDoesMarkerMatchKeyword,
  matchSubRegionMarkers,
  awGeoMatchSubRegionMarkers,
  awGeoLoadDraftsMap,
  awGeoHasHighlightOverlay,
  awGeoHasActiveOverlay,
  createMapSubRegionHighlight
};
