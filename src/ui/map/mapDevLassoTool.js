// Dev-Edition-Only Continental Marker Attribution Audit, Seamless 50-Cell Voronoi Mesh Editor,
// Shared-Edge Linked Vertex Dragging & Interactive Polygon Lasso SubRegion Tool.
// Compiled ONLY into ORDER_DEV; zero bytes in Player Edition bundle.

const { esc, num, clampUi, getUiStorage, saveUiPrefs } = require('../host/domUtils');
const { clientToCanvasPx, canvasPxToNorm } = require('../host/docBridge');
const { bindPointerDragSession, bindUnifiedResizeGrip, renderResizeGripHtml, shieldOverlayEvents } = require('../host/gestureKit');
const {
  AW_GEO_DRAFT_STORAGE_KEY,
  awGeoGetSubRegionColorStyle,
  registerAwGeoDevExtension,
  awGeoPointInPolygon,
  awGeoPolygonArea,
  awGeoPolygonCentroid,
  awGeoComputeVoronoiCells,
  awGeoDoesMarkerMatchKeyword,
  awGeoMatchSubRegionMarkers,
  awGeoLoadDraftsMap
} = require('./mapSubRegionHighlight');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID, BASE_REGIONS } = require('../../regions');

const AW_LASSO_BASE_REGIONS = Array.isArray(BASE_REGIONS) && BASE_REGIONS.length ? BASE_REGIONS : REGIONS;
const AW_LASSO_BASE_REG_BY_ID = Object.fromEntries(AW_LASSO_BASE_REGIONS.map(r => [r.id, r]));
const AW_LASSO_BASE_SUB_BY_ID = Object.fromEntries(
  AW_LASSO_BASE_REGIONS.flatMap(r => (r.subRegions || []).map(s => [s.id, Object.assign({}, s, { regionId: r.id })]))
);

function awLassoCornerGripHtml(target, title, footCls) {
  return renderResizeGripHtml(target, title, footCls);
}

function awLassoFormatPoly4(polygon) {
  if (!Array.isArray(polygon)) return [];
  return polygon
    .map(pt => {
      if (!Array.isArray(pt) || pt.length < 2) return null;
      const nx = Number(pt[0]), ny = Number(pt[1]);
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
      return [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
    })
    .filter(Boolean);
}

function awLassoClonePoly(polygon) {
  if (!Array.isArray(polygon)) return [];
  return polygon
    .map(pt => (Array.isArray(pt) && pt.length >= 2 ? [Number(pt[0]), Number(pt[1])] : null))
    .filter(pt => pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
}

function awLassoSimplifyPolygon(polygon, minDist = 0.0035) {
  const clean = awLassoFormatPoly4(polygon);
  if (clean.length <= 3) return clean;
  const out = [clean[0]];
  for (let i = 1; i < clean.length; i++) {
    const prev = out[out.length - 1];
    const cur = clean[i];
    if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) >= minDist || out.length + (clean.length - i) <= 3) {
      out.push(cur);
    }
  }
  return out.length >= 3 ? out : clean;
}

function awLassoCollectAllEffectiveSubRegions(regionsList, draftsMap, voronoiById) {
  const regs = Array.isArray(regionsList) && regionsList.length ? regionsList : AW_LASSO_BASE_REGIONS;
  const drafts = (draftsMap && typeof draftsMap === 'object') ? draftsMap : {};
  const list = [];
  const seenIds = new Set();

  regs.forEach(reg => {
    const rId = reg.id || '';
    const rName = reg.shortName || reg.name || rId;
    (reg.subRegions || []).forEach((sr, subIdx) => {
      const d = drafts[sr.id];
      seenIds.add(sr.id);
      if (d && d.deleted === true) return;
      const effRegionId = (d && d.regionId && (AW_LASSO_BASE_REG_BY_ID[d.regionId] || REGION_BY_ID[d.regionId])) ? d.regionId : (sr.regionId || rId);
      const effRegObj = AW_LASSO_BASE_REG_BY_ID[effRegionId] || REGION_BY_ID[effRegionId] || reg;
      const effRegionName = effRegObj.shortName || effRegObj.name || effRegionId;
      const poly = (d && Array.isArray(d.polygon) && d.polygon.length >= 3)
        ? d.polygon
        : ((Array.isArray(sr.polygon) && sr.polygon.length >= 3)
          ? sr.polygon
          : (voronoiById && Array.isArray(voronoiById[sr.id]) ? voronoiById[sr.id] : undefined));
      list.push(Object.assign({}, sr, {
        id: (d && d.id) || sr.id,
        origId: sr.id,
        isCustom: false,
        deleted: false,
        regionId: effRegionId,
        origRegionId: rId,
        regionName: effRegionName,
        subIdx,
        name: (d && d.name) || sr.name,
        origName: sr.name,
        keywords: (d && Array.isArray(d.keywords)) ? d.keywords : (sr.keywords || []),
        polygon: poly
      }));
    });
  });

  Object.entries(drafts).forEach(([key, d]) => {
    if (!d || typeof d !== 'object') return;
    if (d.deleted === true) return;
    const origKey = d.origId || key;
    const entryId = d.id || key;
    if (seenIds.has(origKey) || seenIds.has(entryId)) return;
    seenIds.add(entryId);
    const parentReg = AW_LASSO_BASE_REG_BY_ID[d.regionId] || REGION_BY_ID[d.regionId] || regs[0] || {};
    list.push({
      id: entryId,
      origId: d.origId || undefined,
      isCustom: d.isCustom !== undefined ? Boolean(d.isCustom) : !AW_LASSO_BASE_SUB_BY_ID[origKey],
      deleted: false,
      name: d.name || entryId,
      origName: d.origName || undefined,
      regionId: d.regionId || parentReg.id || '',
      origRegionId: d.origRegionId || undefined,
      regionName: parentReg.shortName || parentReg.name || d.regionId || '',
      subIdx: 0,
      axisDelta: d.axisDelta || { temp: 0, moist: 0, magic: 0 },
      tags: Array.isArray(d.tags) ? d.tags : [],
      keywords: Array.isArray(d.keywords) ? d.keywords : [],
      polygon: Array.isArray(d.polygon) ? d.polygon : undefined,
      notes: d.notes || ''
    });
  });

  return list;
}

function awLassoAuditContinentalMarkers(markers, regionsOrSubRegions, draftsMap, auditOpts) {
  const markerList = Array.isArray(markers) ? markers : [];
  const opts = auditOpts || {};
  const voronoiById = opts.useVoronoiMesh
    ? awGeoComputeVoronoiCells(
      (Array.isArray(regionsOrSubRegions) && regionsOrSubRegions[0] && Array.isArray(regionsOrSubRegions[0].subRegions)) ? regionsOrSubRegions : REGIONS,
      markerList
    ).byId
    : null;

  let subRegions = [];
  if (Array.isArray(regionsOrSubRegions) && regionsOrSubRegions.length > 0) {
    if (regionsOrSubRegions[0] && Array.isArray(regionsOrSubRegions[0].subRegions)) {
      subRegions = awLassoCollectAllEffectiveSubRegions(regionsOrSubRegions, draftsMap, voronoiById);
    } else {
      subRegions = regionsOrSubRegions.map(sr => {
        const d = draftsMap && draftsMap[sr.id];
        const vPoly = voronoiById && voronoiById[sr.id];
        return Object.assign({}, sr, d || {}, vPoly && !(d && d.polygon) && !sr.polygon ? { polygon: vPoly } : {});
      });
    }
  } else {
    subRegions = awLassoCollectAllEffectiveSubRegions(REGIONS, draftsMap, voronoiById);
  }

  const items = [];
  const orphans = [];
  const conflicts = [];
  const okList = [];

  markerList.forEach(m => {
    if (!m || m.nx == null || m.ny == null) return;
    const hitSubs = [];
    for (const sr of subRegions) {
      const hasPoly = opts.keywordsOnly !== true && Array.isArray(sr.polygon) && sr.polygon.length >= 3;
      const matched = hasPoly
        ? awGeoPointInPolygon([m.nx, m.ny], sr.polygon, 1.5e-4)
        : (Array.isArray(sr.keywords) && sr.keywords.some(kw => awGeoDoesMarkerMatchKeyword(m, kw)));
      if (matched) {
        hitSubs.push({ id: sr.id, name: sr.name, regionId: sr.regionId || '' });
      }
    }
    const status = hitSubs.length === 0 ? 'orphan' : (hitSubs.length === 1 ? 'ok' : 'conflict');
    const row = {
      marker: m,
      name: m.name,
      group: m.group || '',
      nx: m.nx,
      ny: m.ny,
      status,
      matchedSubIds: hitSubs.map(s => s.id),
      matchedSubNames: hitSubs.map(s => s.name),
      matchedSubs: hitSubs
    };
    items.push(row);
    if (status === 'orphan') orphans.push(row);
    else if (status === 'conflict') conflicts.push(row);
    else okList.push(row);
  });

  return {
    total: items.length,
    okCount: okList.length,
    orphanCount: orphans.length,
    conflictCount: conflicts.length,
    orphans,
    conflicts,
    okList,
    items
  };
}

function awLassoComputeSubRegionDiff(subRegion, polygon, allMarkers, allSubRegions, opts) {
  const sr = subRegion || { id: '', name: '', keywords: [] };
  const poly4 = awLassoFormatPoly4(polygon);
  const rawPoly = Array.isArray(polygon) && polygon.length >= 3 ? polygon : poly4;
  const hasPoly = rawPoly.length >= 3;
  const markers = Array.isArray(allMarkers) ? allMarkers : [];
  const otherSubs = (Array.isArray(allSubRegions) && allSubRegions.length
    ? allSubRegions
    : awLassoCollectAllEffectiveSubRegions(REGIONS, null, null)
  ).filter(s => s && s.id !== sr.id);
  const options = opts || {};
  const excludedMarkerSet = new Set(Array.isArray(options.excludedMarkers) ? options.excludedMarkers : []);
  const excludedTextKwSet = new Set(Array.isArray(options.excludedTextKeywords) ? options.excludedTextKeywords : []);
  const extraTextKws = Array.isArray(options.extraTextKeywords) ? options.extraTextKeywords : [];

  const origKeywords = Array.isArray(sr.keywords) ? sr.keywords.slice() : [];

  // 1. Inside markers captured by polygon
  const insideMarkers = [];
  const insideMarkerSet = new Set();
  if (hasPoly) {
    markers.forEach(m => {
      if (!m || m.nx == null || m.ny == null) return;
      if (awGeoPointInPolygon([m.nx, m.ny], rawPoly, 1.5e-4)) {
        insideMarkerSet.add(m);
        const wasInCurrent = origKeywords.some(kw => awGeoDoesMarkerMatchKeyword(m, kw));
        const prevOwners = otherSubs
          .filter(os => (os.keywords || []).some(kw => awGeoDoesMarkerMatchKeyword(m, kw)))
          .map(os => ({ id: os.id, name: os.name }));
        const key = m.id || `${m.name}@${m.idx ?? 0}`;
        const checked = !excludedMarkerSet.has(key) && !excludedMarkerSet.has(m.name);
        insideMarkers.push({
          key,
          marker: m,
          name: m.name,
          group: m.group || '',
          nx: m.nx,
          ny: m.ny,
          wasInCurrent,
          previousOwners: prevOwners,
          checked
        });
      }
    });
  }

  // 2. Outside evicted markers (matched by original keywords, but outside the drawn polygon)
  const outsideEvictedMarkers = [];
  if (hasPoly) {
    markers.forEach(m => {
      if (!m || insideMarkerSet.has(m)) return;
      if (origKeywords.some(kw => awGeoDoesMarkerMatchKeyword(m, kw))) {
        outsideEvictedMarkers.push({
          key: m.id || `${m.name}@${m.idx ?? 0}`,
          marker: m,
          name: m.name,
          group: m.group || '',
          nx: m.nx,
          ny: m.ny
        });
      }
    });
  } else {
    awGeoMatchSubRegionMarkers(sr, markers, { ignorePolygon: true }).forEach(m => {
      const key = m.id || `${m.name}@${m.idx ?? 0}`;
      insideMarkers.push({
        key,
        marker: m,
        name: m.name,
        group: m.group || '',
        nx: m.nx,
        ny: m.ny,
        wasInCurrent: true,
        previousOwners: [],
        checked: !excludedMarkerSet.has(key) && !excludedMarkerSet.has(m.name)
      });
    });
  }

  // 3. Non-marker pure text keywords (e.g. 内苍白海, 破冰船) — never match any map_marker
  const nonMarkerKeywords = [];
  const seenTextKw = new Set();
  origKeywords.concat(extraTextKws).forEach(kw => {
    const clean = String(kw || '').trim();
    if (!clean || seenTextKw.has(clean)) return;
    const matchesAnyMarker = markers.some(m => awGeoDoesMarkerMatchKeyword(m, clean));
    if (!matchesAnyMarker) {
      seenTextKw.add(clean);
      nonMarkerKeywords.push({
        keyword: clean,
        checked: !excludedTextKwSet.has(clean)
      });
    }
  });

  // 4. Assemble final deduplicated keywords array
  const nextKeywords = [];
  const pushKw = w => {
    const s = String(w || '').trim();
    if (s && !nextKeywords.includes(s)) nextKeywords.push(s);
  };

  insideMarkers.forEach(item => {
    if (item.checked) pushKw(item.name);
  });
  nonMarkerKeywords.forEach(item => {
    if (item.checked) pushKw(item.keyword);
  });

  return {
    subRegionId: sr.id || '',
    subRegionName: sr.name || '',
    insideMarkers,
    outsideEvictedMarkers,
    nonMarkerKeywords,
    formattedPolygon: poly4,
    nextKeywords
  };
}

function awLassoBuildSingleSubRegionJs(srSpec, diff) {
  const id = String(srSpec.id || 'new_subregion').trim();
  const name = String(srSpec.name || '未命名子区').trim();
  const delta = srSpec.axisDelta || { temp: 0, moist: 0, magic: 0 };
  const tags = Array.isArray(srSpec.tags) ? srSpec.tags : [];
  const kws = (diff && Array.isArray(diff.nextKeywords)) ? diff.nextKeywords : (srSpec.keywords || []);
  const poly = (diff && Array.isArray(diff.formattedPolygon) && diff.formattedPolygon.length >= 3)
    ? diff.formattedPolygon
    : awLassoFormatPoly4(srSpec.polygon);
  const notes = String(srSpec.notes || '').trim();

  const lines = [
    '{',
    `  id: ${JSON.stringify(id)},`,
    `  name: ${JSON.stringify(name)},`,
    `  axisDelta: { temp: ${Number(delta.temp) || 0}, moist: ${Number(delta.moist) || 0}, magic: ${Number(delta.magic) || 0} },`,
    `  tags: ${JSON.stringify(tags)},`,
    `  keywords: ${JSON.stringify(kws)},`
  ];
  if (poly.length >= 3) {
    lines.push(`  polygon: ${JSON.stringify(poly)},`);
  }
  lines.push(`  notes: ${JSON.stringify(notes)}`);
  lines.push('}');
  return lines.join('\n');
}

function awLassoBuildGeoPatchPayload(draftsMap, title = '阿斯塔利亚划区校准地理补丁') {
  const subRegionPatches = {};
  for (const [k, row] of Object.entries(draftsMap || {})) {
    if (!row || typeof row !== 'object') continue;
    const copy = Object.assign({}, row);
    if (copy.id && copy.id !== k) copy.id = k;
    subRegionPatches[k] = copy;
  }
  return {
    schema: 'astaria.geo-patch.v1',
    patchId: 'astaria-dev-lasso-patch-v1',
    title: String(title || '阿斯塔利亚划区校准地理补丁'),
    priority: 100,
    subRegionPatches
  };
}

function awLassoBuildGeoPatchWorldbookEntry(draftsMap, title = '阿斯塔利亚划区校准地理补丁') {
  const patch = awLassoBuildGeoPatchPayload(draftsMap, title);
  return {
    uid: 0,
    comment: `[DLC][地理] ${patch.title}`,
    disable: true,
    enabled: false,
    constant: false,
    key: [],
    content: `<%# astaria-geo-patch:v1\n${JSON.stringify(patch, null, 2)}\n%>`
  };
}

function awLassoBuildAuditReportMarkdown(audit) {
  const lines = [
    `# 全大陆地图地标归属巡检报告`,
    `- 总地标数：**${audit.total}** ｜ 唯一正常：**${audit.okCount}** ｜ 漏网地标：**${audit.orphanCount}** ｜ 重叠撞车：**${audit.conflictCount}**`,
    ''
  ];
  if (audit.orphans.length) {
    lines.push(`## 漏网地标（0 子区显式命中 · 共 ${audit.orphans.length} 处）`);
    audit.orphans.forEach(r => {
      lines.push(`- **${r.name}** (${r.group || '无分组'}) · \`(${r.nx.toFixed(4)}, ${r.ny.toFixed(4)})\``);
    });
    lines.push('');
  }
  if (audit.conflicts.length) {
    lines.push(`## 重叠撞车地标（≥2 子区同时命中 · 共 ${audit.conflicts.length} 处）`);
    audit.conflicts.forEach(r => {
      lines.push(`- **${r.name}** (${r.group || '无分组'}) · 命中：\`${r.matchedSubIds.join(', ')}\` (${r.matchedSubNames.join(' / ')})`);
    });
    lines.push('');
  }
  return lines.join('\n');
}

function createMapDevLassoTool(ctx) {
  const c = ctx || {};
  const MAP_IMG_W = Number.isFinite(c.imgW) ? c.imgW : 4864;
  const MAP_IMG_H = Number.isFinite(c.imgH) ? c.imgH : 2774;
  const getUI = () => c.UI || {};
  const getHost = () => c.host || (typeof window !== 'undefined' ? window : null);
  const scheduledFrames = new Set();
  const scheduledTimeouts = new Set();
  const dockDragDisposers = new Set();
  let boundAnchor = null;
  let boundDoc = null;

  let draftsMap = awGeoLoadDraftsMap(getUiStorage(getHost()));
  const state = {
    tab: 'lasso', // 'lasso' | 'audit'
    auditOnlyIssues: true,
    auditUseMesh: false,
    selectedAuditMarkerName: '',
    regionId: REGIONS[0] ? REGIONS[0].id : 'nosgard',
    subRegionId: (REGIONS[0] && REGIONS[0].subRegions && REGIONS[0].subRegions[0]) ? REGIONS[0].subRegions[0].id : 'nosgard_whiteport',
    isNewSubDraft: false,
    editId: '',
    editName: '',
    vertices: [],
    closed: true,
    sharedEdgeLink: true,
    showBackgroundMesh: true,
    hoverNorm: null,
    cursorNorm: null,
    dragVtxIdx: -1,
    dragSharedPeers: [],
    passiveDown: null,
    pendingDeleteConfirm: false,
    excludedMarkers: [],
    excludedTextKeywords: [],
    extraTextKeywords: [],
    newTextKeywordInput: '',
    exportText: '',
    statusMsg: ''
  };

  function saveDraftsToStorage() {
    const st = getUiStorage(getHost());
    if (!st || typeof st.setItem !== 'function') return;
    try {
      st.setItem(AW_GEO_DRAFT_STORAGE_KEY, JSON.stringify(draftsMap));
    } catch (e) { /* ignore */ }
  }

  function toCanvasPx(nx, ny) {
    if (typeof c.toCanvasPx === 'function') return c.toCanvasPx(nx, ny);
    const UI = getUI();
    return [
      (UI.k || 0) * (nx * MAP_IMG_W) + (UI.ox || 0),
      (UI.k || 0) * (ny * MAP_IMG_H) + (UI.oy || 0)
    ];
  }

  function getVoronoiById() {
    const UI = getUI();
    const cells = awGeoComputeVoronoiCells(AW_LASSO_BASE_REGIONS, UI.mapMarkers || []);
    return cells.byId || {};
  }

  function findDraftEntry(subId) {
    if (!subId) return null;
    if (draftsMap[subId] && typeof draftsMap[subId] === 'object') {
      return { key: subId, draft: draftsMap[subId] };
    }
    for (const [k, d] of Object.entries(draftsMap)) {
      if (d && typeof d === 'object' && (d.id === subId || d.origId === subId)) {
        return { key: k, draft: d };
      }
    }
    return null;
  }

  function getEffectiveSubRegionsList(voronoiById) {
    return awLassoCollectAllEffectiveSubRegions(AW_LASSO_BASE_REGIONS, draftsMap, voronoiById);
  }

  function getEffectiveSubRegionsByRegion(regionId, voronoiById) {
    const all = getEffectiveSubRegionsList(voronoiById);
    return all.filter(s => s && s.regionId === regionId);
  }

  function getDeletedSubRegionsList() {
    const deleted = [];
    AW_LASSO_BASE_REGIONS.forEach(reg => {
      (reg.subRegions || []).forEach(sr => {
        const d = draftsMap[sr.id];
        if (d && d.deleted === true) {
          deleted.push({
            id: sr.id,
            name: d.name || sr.name,
            origName: sr.name,
            regionId: d.regionId || reg.id,
            origRegionId: reg.id,
            regionName: reg.shortName || reg.name || reg.id
          });
        }
      });
    });
    return deleted;
  }

  function getEffectivePolygonForSub(subId, voronoiById) {
    const activeId = state.editId || state.subRegionId;
    if ((subId === activeId || subId === state.subRegionId) && state.closed && state.vertices.length >= 3) {
      return state.vertices;
    }
    const found = findDraftEntry(subId);
    const saved = found ? found.draft : null;
    if (saved && saved.deleted === true) return [];
    if (saved && Array.isArray(saved.polygon) && saved.polygon.length >= 3) {
      return saved.polygon;
    }
    const baseKey = (saved && saved.origId) || subId;
    const base = SUBREGION_BY_ID[baseKey];
    if (base && Array.isArray(base.polygon) && base.polygon.length >= 3) {
      return base.polygon;
    }
    const vMap = voronoiById || getVoronoiById();
    return Array.isArray(vMap[baseKey]) ? awLassoClonePoly(vMap[baseKey]) : [];
  }

  function getActiveBaseSubRegion() {
    const reg = REGION_BY_ID[state.regionId] || REGIONS[0];
    if (state.isNewSubDraft) {
      const draftId = state.editId || `${reg.id}_custom_1`;
      const found = findDraftEntry(draftId);
      const existingDraft = found ? found.draft : null;
      return Object.assign({
        id: draftId,
        name: state.editName || '新建子区',
        regionId: reg.id,
        isCustom: true,
        axisDelta: { temp: 0, moist: 0, magic: 0 },
        tags: [],
        keywords: [],
        notes: ''
      }, existingDraft || {});
    }
    const found = findDraftEntry(state.subRegionId) || findDraftEntry(state.editId);
    const saved = found ? found.draft : null;
    const baseKey = (saved && saved.origId) || (found ? found.key : state.subRegionId);
    const base = SUBREGION_BY_ID[baseKey];
    if (base) {
      return Object.assign({}, base, {
        origId: base.id,
        origName: base.name,
        origRegionId: base.regionId || reg.id,
        regionId: (saved && saved.regionId) || base.regionId || reg.id,
        isCustom: false
      }, saved || {});
    }
    if (saved) {
      return Object.assign({
        id: saved.id || found.key,
        name: saved.name || saved.id || found.key,
        regionId: saved.regionId || reg.id,
        isCustom: saved.isCustom !== undefined ? Boolean(saved.isCustom) : true,
        axisDelta: { temp: 0, moist: 0, magic: 0 },
        tags: [],
        keywords: [],
        notes: ''
      }, saved);
    }
    if (state.subRegionId && !SUBREGION_BY_ID[state.subRegionId]) {
      return {
        id: state.editId || state.subRegionId,
        name: state.editName || state.subRegionId,
        regionId: reg.id,
        isCustom: true,
        axisDelta: { temp: 0, moist: 0, magic: 0 },
        tags: [],
        keywords: [],
        notes: ''
      };
    }
    const fallbackSubs = getEffectiveSubRegionsByRegion(reg.id, null);
    return fallbackSubs[0] || (reg.subRegions && reg.subRegions[0]) || null;
  }

  function buildDefaultCustomQuad(regionId, customOrd = 1) {
    const reg = REGION_BY_ID[regionId] || REGIONS[0] || { nx: 0.5, ny: 0.5 };
    const cx = clampUi((Number(reg.nx) || 0.5) + ((customOrd - 1) % 3 - 1) * 0.025, 0.06, 0.94);
    const cy = clampUi((Number(reg.ny) || 0.5) + (Math.floor((customOrd - 1) / 3) % 3 - 1) * 0.025, 0.06, 0.94);
    const hw = 0.032;
    const hh = 0.026;
    return awLassoFormatPoly4([
      [cx - hw, cy - hh],
      [cx + hw, cy - hh],
      [cx + hw, cy + hh],
      [cx - hw, cy + hh]
    ]);
  }

  function flushPendingEditsIfDirty() {
    if (state.isNewSubDraft && !state.editId) return;
    const curBase = getActiveBaseSubRegion();
    if (!curBase) return;
    const nextName = String(state.editName || '').trim();
    const nextId = String(state.editId || '').trim();
    if (!nextName && !nextId) return;
    const found = findDraftEntry(state.subRegionId);
    const saved = found ? found.draft : null;
    const origName = (saved && saved.name) || curBase.name || '';
    const origId = (saved && saved.id) || curBase.id || state.subRegionId;
    if ((nextName && nextName !== origName) || (nextId && nextId !== origId)) {
      persistCurrentDraft();
    }
  }

  function loadSubRegionIntoState(regionId, subRegionId, isNew) {
    state.pendingDeleteConfirm = false;
    state.dragVtxIdx = -1;
    state.dragSharedPeers = [];

    const reg = REGION_BY_ID[regionId] || REGIONS[0];
    state.regionId = reg.id;

    if (isNew) {
      createCustomSubRegion(reg.id, { startDrawing: true });
      return;
    }

    const vMap = getVoronoiById();
    const allSubs = getEffectiveSubRegionsList(vMap);
    let targetSr = allSubs.find(s => s.id === subRegionId || s.origId === subRegionId);
    if (!targetSr) {
      const regSubs = allSubs.filter(s => s.regionId === reg.id);
      targetSr = regSubs[0] || allSubs[0];
    }
    if (!targetSr) return;

    state.isNewSubDraft = false;
    state.regionId = targetSr.regionId || reg.id;
    state.subRegionId = targetSr.id;
    const found = findDraftEntry(targetSr.id) || findDraftEntry(targetSr.origId);
    const saved = found ? found.draft : null;
    state.editId = (saved && saved.id) || targetSr.id;
    state.editName = (saved && saved.name) || targetSr.name;

    const baseKey = targetSr.origId || targetSr.id;
    const baseBuiltIn = SUBREGION_BY_ID[baseKey];
    const poly = (saved && Array.isArray(saved.polygon) && saved.polygon.length >= 3)
      ? saved.polygon
      : ((Array.isArray(targetSr.polygon) && targetSr.polygon.length >= 3)
        ? targetSr.polygon
        : ((baseBuiltIn && Array.isArray(baseBuiltIn.polygon) && baseBuiltIn.polygon.length >= 3)
          ? baseBuiltIn.polygon
          : (Array.isArray(vMap[baseKey]) ? vMap[baseKey] : [])));
    state.vertices = awLassoClonePoly(poly);
    state.closed = state.vertices.length >= 3;
    state.excludedMarkers = (saved && Array.isArray(saved.excludedMarkers)) ? saved.excludedMarkers.slice() : [];
    state.excludedTextKeywords = (saved && Array.isArray(saved.excludedTextKeywords)) ? saved.excludedTextKeywords.slice() : [];
    state.extraTextKeywords = (saved && Array.isArray(saved.extraTextKeywords)) ? saved.extraTextKeywords.slice() : [];
  }

  function computeCurrentDiff() {
    const UI = getUI();
    const baseSr = getActiveBaseSubRegion();
    if (!baseSr) return null;
    const origKey = baseSr.origId || baseSr.id;
    const origSr = SUBREGION_BY_ID[origKey] || baseSr;
    const allSubs = getEffectiveSubRegionsList(null);
    const poly = state.closed && state.vertices.length >= 3 ? state.vertices : [];
    return awLassoComputeSubRegionDiff(origSr, poly, UI.mapMarkers || [], allSubs, {
      excludedMarkers: state.excludedMarkers,
      excludedTextKeywords: state.excludedTextKeywords,
      extraTextKeywords: state.extraTextKeywords
    });
  }

  function persistSubRegionPolygon(subId, polyVertices) {
    const found = findDraftEntry(subId);
    const prevDraft = (found && found.draft) ? found.draft : {};
    const draftKey = (found && found.key) || subId;
    const origKey = prevDraft.origId || draftKey;
    const baseBuiltIn = SUBREGION_BY_ID[origKey];
    const baseSr = baseBuiltIn || prevDraft;
    if (!baseSr) return;
    const UI = getUI();
    const origSr = baseBuiltIn || baseSr;
    const allSubs = getEffectiveSubRegionsList(null);
    const diff = awLassoComputeSubRegionDiff(origSr, polyVertices, UI.mapMarkers || [], allSubs, {
      excludedMarkers: prevDraft.excludedMarkers || [],
      excludedTextKeywords: prevDraft.excludedTextKeywords || [],
      extraTextKeywords: prevDraft.extraTextKeywords || []
    });
    const effId = prevDraft.id || subId;
    const effName = prevDraft.name || baseSr.name || effId;
    const effRegionId = prevDraft.regionId || baseSr.regionId || state.regionId;
    const isCustom = prevDraft.isCustom !== undefined ? Boolean(prevDraft.isCustom) : !baseBuiltIn;
    const entry = {
      id: effId,
      name: effName,
      regionId: effRegionId,
      isCustom,
      axisDelta: baseSr.axisDelta || { temp: 0, moist: 0, magic: 0 },
      tags: Array.isArray(baseSr.tags) ? baseSr.tags : [],
      keywords: diff ? diff.nextKeywords : (baseSr.keywords || []),
      polygon: awLassoClonePoly(polyVertices),
      excludedMarkers: prevDraft.excludedMarkers || [],
      excludedTextKeywords: prevDraft.excludedTextKeywords || [],
      extraTextKeywords: prevDraft.extraTextKeywords || [],
      notes: baseSr.notes || ''
    };
    if (baseBuiltIn) {
      if (effId !== baseBuiltIn.id) entry.origId = baseBuiltIn.id;
      if (effName !== baseBuiltIn.name) entry.origName = baseBuiltIn.name;
      if (effRegionId !== baseBuiltIn.regionId) entry.origRegionId = baseBuiltIn.regionId;
    }
    draftsMap[draftKey] = entry;
  }

  function persistCurrentDraft() {
    const baseSr = getActiveBaseSubRegion();
    if (!baseSr) return;
    const found = findDraftEntry(state.subRegionId) || findDraftEntry(baseSr.origId || baseSr.id);
    const prevKey = found ? found.key : (baseSr.origId || baseSr.id);
    const prevDraft = found ? found.draft : null;
    const origKey = (prevDraft && prevDraft.origId) || (SUBREGION_BY_ID[prevKey] ? prevKey : (baseSr.origId || null));
    const baseBuiltIn = origKey ? SUBREGION_BY_ID[origKey] : null;
    const isCustom = baseBuiltIn ? false : true;

    const nextId = String(state.editId || baseSr.id || prevKey).trim() || prevKey;
    const nextName = String(state.editName || baseSr.name || nextId).trim() || nextId;
    const nextRegionId = state.regionId || baseSr.regionId || (REGIONS[0] && REGIONS[0].id) || 'nosgard';
    const diff = computeCurrentDiff();

    const draftKey = baseBuiltIn ? baseBuiltIn.id : nextId;
    if (!baseBuiltIn && prevKey && prevKey !== draftKey && draftsMap[prevKey]) {
      delete draftsMap[prevKey];
    }

    const entry = {
      id: nextId,
      name: nextName,
      regionId: nextRegionId,
      isCustom,
      axisDelta: baseSr.axisDelta || { temp: 0, moist: 0, magic: 0 },
      tags: Array.isArray(baseSr.tags) ? baseSr.tags : [],
      keywords: diff ? diff.nextKeywords : (baseSr.keywords || []),
      polygon: (state.closed && state.vertices.length >= 3) ? awLassoClonePoly(state.vertices) : (prevDraft && Array.isArray(prevDraft.polygon) ? prevDraft.polygon : undefined),
      excludedMarkers: state.excludedMarkers.slice(),
      excludedTextKeywords: state.excludedTextKeywords.slice(),
      extraTextKeywords: state.extraTextKeywords.slice(),
      notes: baseSr.notes || ''
    };
    if (baseBuiltIn) {
      if (nextId !== baseBuiltIn.id) entry.origId = baseBuiltIn.id;
      if (nextName !== baseBuiltIn.name) entry.origName = baseBuiltIn.name;
      if (nextRegionId !== baseBuiltIn.regionId) entry.origRegionId = baseBuiltIn.regionId;
    }

    draftsMap[draftKey] = entry;
    state.subRegionId = nextId;
    state.editId = nextId;
    state.editName = nextName;
    state.isNewSubDraft = false;
    saveDraftsToStorage();
  }

  function createCustomSubRegion(regionId, opts) {
    flushPendingEditsIfDirty();
    const options = opts || {};
    const reg = REGION_BY_ID[regionId || state.regionId] || REGIONS[0];
    state.regionId = reg.id;
    state.pendingDeleteConfirm = false;

    let ord = 1;
    while (
      SUBREGION_BY_ID[`${reg.id}_custom_${ord}`] ||
      draftsMap[`${reg.id}_custom_${ord}`] ||
      Object.values(draftsMap).some(d => d && d.id === `${reg.id}_custom_${ord}`)
    ) {
      ord++;
    }
    const newId = String(options.id || `${reg.id}_custom_${ord}`).trim();
    const newName = String(options.name || `${reg.shortName}新子区${ord}`).trim();
    const initPoly = Array.isArray(options.polygon) && options.polygon.length >= 3
      ? awLassoClonePoly(options.polygon)
      : (options.withDefaultQuad === false || options.startDrawing === true ? [] : buildDefaultCustomQuad(reg.id, ord));

    state.isNewSubDraft = false;
    state.subRegionId = newId;
    state.editId = newId;
    state.editName = newName;
    state.vertices = initPoly;
    state.closed = initPoly.length >= 3;
    state.hoverNorm = null;
    state.excludedMarkers = [];
    state.excludedTextKeywords = [];
    state.extraTextKeywords = [];

    persistCurrentDraft();
    state.statusMsg = state.closed
      ? `✓ 已在「${reg.shortName}」下新增自定义子区「${newName}」（可拖白芯顶点微调，或点 [清空重绘] 自由落点）`
      : `✓ 已在「${reg.shortName}」下新增自定义子区「${newName}」（请在地图依次左键落点围出边界，或点 [▭ 生成初始框]）`;
    return draftsMap[newId];
  }

  function moveActiveSubRegionToRegion(targetRegionId) {
    if (!targetRegionId || !REGION_BY_ID[targetRegionId]) return false;
    const targetReg = REGION_BY_ID[targetRegionId];
    const oldRegId = state.regionId;
    state.regionId = targetReg.id;
    state.pendingDeleteConfirm = false;
    persistCurrentDraft();
    state.statusMsg = oldRegId !== targetReg.id
      ? `✓ 已将子区「${state.editName}」调整归属至大区「${targetReg.shortName}」`
      : `✓ 已确认子区「${state.editName}」归属大区「${targetReg.shortName}」`;
    return true;
  }

  function deleteActiveSubRegion() {
    const activeId = state.editId || state.subRegionId;
    const found = findDraftEntry(activeId) || findDraftEntry(state.subRegionId);
    const prevKey = found ? found.key : activeId;
    const prevDraft = found ? found.draft : null;
    const origKey = (prevDraft && prevDraft.origId) || (SUBREGION_BY_ID[prevKey] ? prevKey : (SUBREGION_BY_ID[activeId] ? activeId : null));
    const baseBuiltIn = origKey ? SUBREGION_BY_ID[origKey] : null;
    const delName = state.editName || (prevDraft && prevDraft.name) || (baseBuiltIn && baseBuiltIn.name) || activeId;

    if (baseBuiltIn) {
      draftsMap[baseBuiltIn.id] = {
        id: baseBuiltIn.id,
        name: (prevDraft && prevDraft.name) || baseBuiltIn.name,
        origName: baseBuiltIn.name,
        regionId: (prevDraft && prevDraft.regionId) || baseBuiltIn.regionId,
        origRegionId: baseBuiltIn.regionId,
        isCustom: false,
        deleted: true
      };
    } else {
      if (prevKey && draftsMap[prevKey]) delete draftsMap[prevKey];
      if (activeId && draftsMap[activeId]) delete draftsMap[activeId];
    }

    state.pendingDeleteConfirm = false;
    saveDraftsToStorage();

    const sameRegSubs = getEffectiveSubRegionsByRegion(state.regionId, null);
    if (sameRegSubs.length > 0) {
      loadSubRegionIntoState(state.regionId, sameRegSubs[0].id, false);
    } else {
      const allSubs = getEffectiveSubRegionsList(null);
      if (allSubs.length > 0) {
        loadSubRegionIntoState(allSubs[0].regionId, allSubs[0].id, false);
      } else {
        state.vertices = [];
        state.closed = false;
      }
    }
    state.statusMsg = baseBuiltIn
      ? `已删除内置子区「${delName}」（可在下方「已删除子区」列表中一键恢复）`
      : `已彻底移除自定义子区「${delName}」`;
    return true;
  }

  function restoreDeletedSubRegion(subId) {
    const baseBuiltIn = SUBREGION_BY_ID[subId];
    const d = draftsMap[subId];
    if (!baseBuiltIn && (!d || !d.deleted)) return false;
    delete draftsMap[subId];
    saveDraftsToStorage();
    const targetRegId = (baseBuiltIn && baseBuiltIn.regionId) || (d && (d.origRegionId || d.regionId)) || state.regionId;
    loadSubRegionIntoState(targetRegId, subId, false);
    state.statusMsg = `↩ 已恢复内置子区「${(baseBuiltIn && baseBuiltIn.name) || subId}」`;
    return true;
  }

  loadSubRegionIntoState(state.regionId, state.subRegionId, false);

  function collectSharedVertexPeers(origPt, activeSubId) {
    if (!origPt || !state.sharedEdgeLink) return [];
    const peers = [];
    const vMap = getVoronoiById();
    const TOL = 6e-4;
    const allSubs = getEffectiveSubRegionsList(vMap);
    allSubs.forEach(sr => {
      if (sr.id === activeSubId || sr.origId === activeSubId || sr.id === state.subRegionId) return;
      const poly = awLassoClonePoly(getEffectivePolygonForSub(sr.id, vMap));
      for (let vi = 0; vi < poly.length; vi++) {
        if (Math.hypot(poly[vi][0] - origPt[0], poly[vi][1] - origPt[1]) <= TOL) {
          peers.push({ subId: sr.id, vtxIdx: vi, polygon: poly });
        }
      }
    });
    return peers;
  }

  function insertMidpointWithSharedEdge(edgeIdx, midPt) {
    const activeId = state.editId || state.subRegionId;
    const vA = state.vertices[edgeIdx];
    const vB = state.vertices[(edgeIdx + 1) % state.vertices.length];
    const insertIdx = edgeIdx + 1;
    state.vertices.splice(insertIdx, 0, [midPt[0], midPt[1]]);

    const peers = [];
    if (state.sharedEdgeLink && vA && vB) {
      const vMap = getVoronoiById();
      const TOL = 6e-4;
      const allSubs = getEffectiveSubRegionsList(vMap);
      allSubs.forEach(sr => {
        if (sr.id === activeId || sr.origId === activeId || sr.id === state.subRegionId) return;
        const poly = awLassoClonePoly(getEffectivePolygonForSub(sr.id, vMap));
        for (let i = 0; i < poly.length; i++) {
          const p1 = poly[i];
          const p2 = poly[(i + 1) % poly.length];
          const matchFwd = Math.hypot(p1[0] - vA[0], p1[1] - vA[1]) <= TOL && Math.hypot(p2[0] - vB[0], p2[1] - vB[1]) <= TOL;
          const matchRev = Math.hypot(p1[0] - vB[0], p1[1] - vB[1]) <= TOL && Math.hypot(p2[0] - vA[0], p2[1] - vA[1]) <= TOL;
          if (matchFwd || matchRev) {
            const peerInsertIdx = i + 1;
            poly.splice(peerInsertIdx, 0, [midPt[0], midPt[1]]);
            peers.push({ subId: sr.id, vtxIdx: peerInsertIdx, polygon: poly });
            break;
          }
        }
      });
    }
    return { insertIdx, peers };
  }

  function dragVertexWithSharedLink(vtxIdx, targetNorm) {
    if (vtxIdx < 0 || vtxIdx >= state.vertices.length || !Array.isArray(targetNorm)) return [];
    const activeId = state.editId || state.subRegionId;
    const origPt = [state.vertices[vtxIdx][0], state.vertices[vtxIdx][1]];
    const peers = collectSharedVertexPeers(origPt, activeId);
    const nextPt = [Number(targetNorm[0]), Number(targetNorm[1])];
    state.vertices[vtxIdx] = nextPt;
    const affectedSubIds = [activeId];
    peers.forEach(peer => {
      peer.polygon[peer.vtxIdx] = [nextPt[0], nextPt[1]];
      persistSubRegionPolygon(peer.subId, peer.polygon);
      if (!affectedSubIds.includes(peer.subId)) affectedSubIds.push(peer.subId);
    });
    persistCurrentDraft();
    return affectedSubIds;
  }

  function snapToNeighborVertex(px, py, normPt) {
    if (state.sharedEdgeLink) return normPt;
    const activeId = state.editId || state.subRegionId;
    const vMap = getVoronoiById();
    const allSubs = getEffectiveSubRegionsList(vMap);
    let bestPt = normPt;
    let bestDistPx = 8.5;
    allSubs.forEach(sr => {
      if (sr.id === activeId || sr.origId === activeId || sr.id === state.subRegionId) return;
      const poly = getEffectivePolygonForSub(sr.id, vMap);
      for (let i = 0; i < poly.length; i++) {
        const [vx, vy] = toCanvasPx(poly[i][0], poly[i][1]);
        const d = Math.hypot(px - vx, py - vy);
        if (d < bestDistPx) {
          bestDistPx = d;
          bestPt = [poly[i][0], poly[i][1]];
        }
      }
    });
    return bestPt;
  }

  function findSubRegionContainingPoint(normPt) {
    if (!normPt) return null;
    const vMap = getVoronoiById();
    const activeId = state.editId || state.subRegionId;
    const allSubs = getEffectiveSubRegionsList(vMap);
    for (const sr of allSubs) {
      if (sr.id === activeId || sr.origId === activeId || sr.id === state.subRegionId) continue;
      const poly = getEffectivePolygonForSub(sr.id, vMap);
      if (Array.isArray(poly) && poly.length >= 3 && awGeoPointInPolygon(normPt, poly, 1e-4)) {
        return { regionId: sr.regionId, subRegionId: sr.id, sr };
      }
    }
    return null;
  }

  function initAll50VoronoiDrafts() {
    Object.keys(draftsMap).forEach(k => { delete draftsMap[k]; });
    let count = 0;
    let curValid = false;
    REGIONS.forEach(reg => {
      (reg.subRegions || []).forEach(sr => {
        if (sr.id === state.subRegionId) curValid = true;
        const poly = Array.isArray(sr.polygon) && sr.polygon.length >= 3 ? awLassoClonePoly(sr.polygon) : [];
        if (poly.length >= 3) {
          persistSubRegionPolygon(sr.id, poly);
          count++;
        }
      });
    });
    if (!curValid && REGIONS[0] && Array.isArray(REGIONS[0].subRegions) && REGIONS[0].subRegions[0]) {
      state.regionId = REGIONS[0].id;
      state.subRegionId = REGIONS[0].subRegions[0].id;
    }
    saveDraftsToStorage();
    loadSubRegionIntoState(state.regionId, state.subRegionId, false);
    return count;
  }

  function syncModeFlags() {
    const UI = getUI();
    if (!UI.lassoOpen) {
      UI.lassoMode = false;
      UI.geoAuditMode = false;
      return;
    }
    UI.lassoMode = state.tab === 'lasso';
    UI.geoAuditMode = state.tab === 'audit';
  }

  function syncHitLayerInteractivity() {
    const UI = getUI();
    const hit = UI.lassoHitLayer;
    if (!hit) return;
    syncModeFlags();
    if (!UI.lassoOpen || (!UI.lassoMode && !UI.geoAuditMode)) {
      hit.style.display = 'none';
      hit.style.pointerEvents = 'none';
      return;
    }
    hit.style.display = 'block';
    // CRITICAL: Container stays pointer-events: none so non-node map drag & wheel zoom pass 100% natively to .openseadragon-canvas!
    hit.style.pointerEvents = 'none';
    const handlesSvg = hit.querySelector ? hit.querySelector('#__aw_lasso_handles_svg__') : null;
    if (handlesSvg && handlesSvg.style) {
      const isPanning = Boolean(UI.lassoPanMode || UI.lassoSpaceHeld);
      handlesSvg.style.display = isPanning ? 'none' : 'block';
      handlesSvg.style.pointerEvents = 'none';
    }
  }

  function openTool(modeTab, regionId, subRegionId) {
    const UI = getUI();
    if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels('lasso');
    UI.lassoOpen = true;
    state.tab = modeTab === 'audit' ? 'audit' : 'lasso';
    const targetRid = (regionId && REGION_BY_ID[regionId]) ? regionId : state.regionId;
    const regObj = REGION_BY_ID[targetRid] || REGIONS[0];
    const regSubs = getEffectiveSubRegionsByRegion(regObj.id, null);
    const targetSub = (subRegionId && regSubs.some(s => s.id === subRegionId || s.origId === subRegionId))
      ? subRegionId
      : (regSubs[0] ? regSubs[0].id : state.subRegionId);
    loadSubRegionIntoState(regObj.id, targetSub, false);
    syncModeFlags();
    syncHitLayerInteractivity();
    if (typeof c.renderAll === 'function') c.renderAll(true);
  }

  function closeTool() {
    flushPendingEditsIfDirty();
    const UI = getUI();
    UI.lassoOpen = false;
    UI.lassoMode = false;
    UI.geoAuditMode = false;
    UI.lassoPanMode = false;
    UI.lassoSpaceHeld = false;
    state.pendingDeleteConfirm = false;
    syncHitLayerInteractivity();
    if (UI.lassoDock) UI.lassoDock.style.display = 'none';
    if (typeof c.renderAll === 'function') c.renderAll(true);
  }

  function refreshOverlayAndFade() {
    if (typeof c.applyForecastMarkerFade === 'function') c.applyForecastMarkerFade();
    if (c.subRegionHighlight && typeof c.subRegionHighlight.renderGeoOverlay === 'function') {
      c.subRegionHighlight.renderGeoOverlay();
    }
  }

  function getHighlightedMarkerNormSet() {
    const UI = getUI();
    if (!UI.lassoOpen) return null;
    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const set = new Set();
    if (UI.geoAuditMode) {
      const audit = awLassoAuditContinentalMarkers(markers, REGIONS, draftsMap, { useVoronoiMesh: state.auditUseMesh });
      const list = state.auditOnlyIssues ? audit.orphans.concat(audit.conflicts) : audit.items;
      list.forEach(r => {
        if (r.marker.normName) set.add(r.marker.normName);
        if (r.marker.normStem) set.add(r.marker.normStem);
      });
      return set;
    }
    if (UI.lassoMode) {
      const previewPoly = (!state.closed && state.vertices.length >= 2 && state.hoverNorm)
        ? state.vertices.concat([state.hoverNorm])
        : (state.vertices.length >= 3 ? state.vertices : null);
      if (previewPoly) {
        markers.forEach(m => {
          if (awGeoPointInPolygon([m.nx, m.ny], previewPoly, 1.5e-4)) {
            if (m.normName) set.add(m.normName);
            if (m.normStem) set.add(m.normStem);
          }
        });
      } else {
        const baseSr = getActiveBaseSubRegion();
        if (baseSr) {
          awGeoMatchSubRegionMarkers(baseSr, markers).forEach(m => {
            if (m.normName) set.add(m.normName);
            if (m.normStem) set.add(m.normStem);
          });
        }
      }
      return set;
    }
    return null;
  }

  function renderHandlesSvg(handlesParts, w, h) {
    const UI = getUI();
    const hit = UI.lassoHitLayer;
    const doc = UI.doc;
    if (!hit || !doc) return;
    let hSvg = hit.querySelector ? hit.querySelector('#__aw_lasso_handles_svg__') : null;
    if (!hSvg) {
      hSvg = typeof doc.createElementNS === 'function'
        ? doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
        : doc.createElement('svg');
      hSvg.id = '__aw_lasso_handles_svg__';
      hSvg.setAttribute('id', '__aw_lasso_handles_svg__');
      hSvg.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none';
      hit.appendChild(hSvg);
    }
    if (w && h) {
      hSvg.setAttribute('width', w);
      hSvg.setAttribute('height', h);
      hSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }
    hSvg.innerHTML = Array.isArray(handlesParts) ? handlesParts.join('') : '';
    syncHitLayerInteractivity();
  }

  function renderSvgOverlay(svg) {
    const UI = getUI();
    if (!svg) return;
    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const vMap = getVoronoiById();
    const w = +svg.getAttribute('width') || (UI.canvas && (UI.canvas.clientWidth || UI.canvas.offsetWidth)) || 1200;
    const h = +svg.getAttribute('height') || (UI.canvas && (UI.canvas.clientHeight || UI.canvas.offsetHeight)) || 800;

    if (UI.geoAuditMode) {
      const audit = awLassoAuditContinentalMarkers(markers, REGIONS, draftsMap, { useVoronoiMesh: state.auditUseMesh });
      const parts = [];
      const handleParts = [];
      if (state.auditUseMesh) {
        const allEffectiveSubs = getEffectiveSubRegionsList(vMap);
        allEffectiveSubs.forEach((sr, idx) => {
          const poly = getEffectivePolygonForSub(sr.id, vMap);
          if (poly.length >= 3) {
            const col = awGeoGetSubRegionColorStyle(sr.regionId, sr.subIdx != null ? sr.subIdx : idx, false);
            const d = poly.map(([nx, ny], i) => {
              const [px, py] = toCanvasPx(nx, ny);
              return `${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`;
            }).join(' ') + ' Z';
            parts.push(`<path d="${d}" fill="${col.dimFill}" stroke="${col.stroke}" stroke-width="1" stroke-dasharray="3,2"/>`);
          }
        });
      }
      audit.items.forEach(item => {
        if (state.auditOnlyIssues && item.status === 'ok') return;
        const [px, py] = toCanvasPx(item.nx, item.ny);
        const isSel = state.selectedAuditMarkerName && state.selectedAuditMarkerName === item.name;
        if (item.status === 'orphan') {
          const pinHtml = `<circle class="aw-geo-audit-pin aw-geo-audit-pin--orphan" data-aw-audit-pin="${esc(item.name)}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isSel ? 12 : 8}" fill="rgba(239, 68, 68, 0.25)" stroke="#dc2626" stroke-width="2" style="pointer-events:all;cursor:pointer"/>`;
          parts.push(pinHtml);
          handleParts.push(pinHtml);
        } else if (item.status === 'conflict') {
          const pinHtml = `<circle class="aw-geo-audit-pin aw-geo-audit-pin--conflict" data-aw-audit-pin="${esc(item.name)}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isSel ? 12 : 9}" fill="rgba(249, 115, 22, 0.24)" stroke="#ea580c" stroke-width="2" stroke-dasharray="3,2" style="pointer-events:all;cursor:pointer"/>`;
          parts.push(pinHtml);
          handleParts.push(pinHtml);
        } else {
          parts.push(
            `<circle class="aw-geo-audit-pin aw-geo-audit-pin--ok" data-aw-audit-pin="${esc(item.name)}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="rgba(22, 163, 74, 0.30)" stroke="#16a34a" stroke-width="1.3"/>`
          );
        }
      });
      svg.innerHTML = parts.join('');
      renderHandlesSvg(handleParts, w, h);
      return;
    }

    // Lasso polygon mode: render background Voronoi/draft cells (including custom & reassigned, excluding deleted) + active foreground cell
    const parts = [];
    const handleParts = [];
    const activeId = state.editId || state.subRegionId;

    if (state.showBackgroundMesh) {
      const allEffectiveSubs = getEffectiveSubRegionsList(vMap);
      allEffectiveSubs.forEach((sr, idx) => {
        if (sr.id === activeId || sr.origId === activeId || sr.id === state.subRegionId) return;
        const peerDrag = state.dragSharedPeers.find(p => p.subId === sr.id || p.subId === sr.origId);
        const poly = peerDrag ? peerDrag.polygon : getEffectivePolygonForSub(sr.id, vMap);
        if (!Array.isArray(poly) || poly.length < 3) return;
        const col = awGeoGetSubRegionColorStyle(sr.regionId, sr.subIdx != null ? sr.subIdx : idx, false);
        const d = poly.map(([nx, ny], i) => {
          const [px, py] = toCanvasPx(nx, ny);
          return `${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`;
        }).join(' ') + ' Z';
        parts.push(
          `<path class="aw-lasso-bg-cell" data-aw-lasso-bg-sub="${esc(sr.id)}" d="${d}" fill="${col.dimFill}" stroke="${col.stroke}" stroke-width="1.15" stroke-dasharray="3,2" stroke-linejoin="round"/>`
        );
        const [cxNorm, cyNorm] = awGeoPolygonCentroid(poly);
        const [cxPx, cyPx] = toCanvasPx(cxNorm, cyNorm);
        const shortName = String(sr.name || sr.id).split(/[与及·(（]/)[0].slice(0, 6);
        parts.push(
          `<text class="aw-geo-cell-label" data-aw-lasso-bg-label="${esc(sr.id)}" x="${cxPx.toFixed(1)}" y="${cyPx.toFixed(1)}" text-anchor="middle" dominant-baseline="central" fill="${col.stroke}" font-size="9.2" font-weight="600" opacity="0.82" style="paint-order:stroke;stroke:rgba(255,250,240,0.82);stroke-width:2.2px">${esc(shortName)}</text>`
        );
      });
    }

    const activeCol = awGeoGetSubRegionColorStyle(state.regionId, 0, true);
    const vertsPx = state.vertices.map(([nx, ny]) => toCanvasPx(nx, ny));
    const previewPolyNorm = (!state.closed && state.vertices.length >= 2 && state.hoverNorm)
      ? state.vertices.concat([state.hoverNorm])
      : (state.vertices.length >= 3 ? state.vertices : null);

    if (previewPolyNorm && previewPolyNorm.length >= 3) {
      const polyPtsPx = previewPolyNorm.map(([nx, ny]) => toCanvasPx(nx, ny));
      const d = polyPtsPx.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ') + ' Z';
      parts.push(
        `<path class="aw-lasso-poly" data-aw-lasso-poly="${state.closed ? 'closed' : 'preview'}" d="${d}" fill="${activeCol.fill}" stroke="${activeCol.stroke}" stroke-width="2.6" stroke-linejoin="round"${state.closed ? '' : ' stroke-dasharray="6,4"'}/>`
      );
      const [acx, acy] = awGeoPolygonCentroid(previewPolyNorm);
      const [acxPx, acyPx] = toCanvasPx(acx, acy);
      parts.push(
        `<text class="aw-geo-cell-label aw-geo-cell-label--active" x="${acxPx.toFixed(1)}" y="${acyPx.toFixed(1)}" text-anchor="middle" dominant-baseline="central" fill="${activeCol.stroke}" font-size="11.5" font-weight="800" style="paint-order:stroke;stroke:#fffaf0;stroke-width:3px">${esc(state.editName || activeId)}</text>`
      );
      markers.forEach(m => {
        if (awGeoPointInPolygon([m.nx, m.ny], previewPolyNorm, 1.5e-4)) {
          const [mx, my] = toCanvasPx(m.nx, m.ny);
          parts.push(
            `<circle class="aw-geo-pin-halo" data-aw-lasso-captured="${esc(m.name)}" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="7.5" fill="rgba(34, 197, 94, 0.28)" stroke="#16a34a" stroke-width="1.9"/>`
          );
        }
      });
    } else if (vertsPx.length >= 1) {
      const linePts = state.hoverNorm ? vertsPx.concat([toCanvasPx(state.hoverNorm[0], state.hoverNorm[1])]) : vertsPx;
      if (linePts.length >= 2) {
        const d = linePts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
        parts.push(`<path class="aw-lasso-rubber" d="${d}" fill="none" stroke="${activeCol.stroke}" stroke-width="2" stroke-dasharray="5,4"/>`);
      }
    }

    // Midpoint insertion handles (only interactive in #__aw_lasso_handles_svg__)
    if (vertsPx.length >= 2) {
      const edgeCount = state.closed ? vertsPx.length : vertsPx.length - 1;
      for (let i = 0; i < edgeCount; i++) {
        const [x1, y1] = vertsPx[i];
        const [x2, y2] = vertsPx[(i + 1) % vertsPx.length];
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        parts.push(
          `<circle class="aw-lasso-mid-handle" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4.2" fill="rgba(255, 250, 240, 0.92)" stroke="${activeCol.stroke}" stroke-width="1.4"/>`
        );
        handleParts.push(
          `<circle class="aw-lasso-mid-handle" data-lasso-mid="${i}" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="6" fill="rgba(255, 250, 240, 0.94)" stroke="${activeCol.stroke}" stroke-width="1.5" style="pointer-events:all;cursor:copy;touch-action:none"/>`
        );
      }
    }

    // Vertex handles (only interactive in #__aw_lasso_handles_svg__)
    vertsPx.forEach(([vx, vy], idx) => {
      const isFirst = idx === 0 && !state.closed && vertsPx.length >= 3;
      parts.push(
        `<circle class="aw-lasso-vtx-handle${isFirst ? ' aw-lasso-vtx-handle--start' : ''}" cx="${vx.toFixed(1)}" cy="${vy.toFixed(1)}" r="${isFirst ? 7 : 5.4}" fill="#fffaf0" stroke="${isFirst ? '#16a34a' : activeCol.stroke}" stroke-width="2.1"/>`
      );
      handleParts.push(
        `<circle class="aw-lasso-vtx-handle${isFirst ? ' aw-lasso-vtx-handle--start' : ''}" data-lasso-vtx="${idx}" cx="${vx.toFixed(1)}" cy="${vy.toFixed(1)}" r="${isFirst ? 8.5 : 7}" fill="#fffaf0" stroke="${isFirst ? '#16a34a' : activeCol.stroke}" stroke-width="2.2" style="pointer-events:all;cursor:grab;touch-action:none"/>`
      );
    });

    svg.innerHTML = parts.join('');
    renderHandlesSvg(handleParts, w, h);
  }

  function findNearestVertexOrMidpoint(px, py) {
    const vertsPx = state.vertices.map(([nx, ny]) => toCanvasPx(nx, ny));
    for (let i = 0; i < vertsPx.length; i++) {
      if (Math.hypot(px - vertsPx[i][0], py - vertsPx[i][1]) <= 12) {
        return { type: 'vtx', index: i };
      }
    }
    if (vertsPx.length >= 2) {
      const edgeCount = state.closed ? vertsPx.length : vertsPx.length - 1;
      for (let i = 0; i < edgeCount; i++) {
        const [x1, y1] = vertsPx[i];
        const [x2, y2] = vertsPx[(i + 1) % vertsPx.length];
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        if (Math.hypot(px - mx, py - my) <= 9.5) {
          return { type: 'mid', index: i };
        }
      }
    }
    return null;
  }

  function syncDiagBarInPlace() {
    const UI = getUI();
    const dock = UI.lassoDock;
    if (!dock || typeof dock.querySelector !== 'function') return;
    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const kVal = Number(UI.k) || 0;
    const tMode = UI.transformMode || (UI.estimated ? 'estimated-fit' : 'dom-refs');
    const mainEl = dock.querySelector('[data-aw-lasso-diag-main="1"]');
    if (mainEl) {
      const nextMain = `${kVal > 0 ? '地图交互就绪' : '坐标未就绪'} · 地标 ${markers.length} 处 · k=${kVal.toFixed(3)} (${tMode})`;
      if (mainEl.textContent !== nextMain) mainEl.textContent = nextMain;
    }
    const curEl = dock.querySelector('[data-aw-lasso-cursor="1"]');
    if (curEl) {
      const nextCur = state.cursorNorm
        ? `(${state.cursorNorm[0].toFixed(4)}, ${state.cursorNorm[1].toFixed(4)})`
        : '(滑过地图读取)';
      if (curEl.textContent !== nextCur) curEl.textContent = nextCur;
    }
    const warnEl = dock.querySelector('[data-aw-lasso-fitwarn="1"]');
    if (warnEl && warnEl.style) {
      warnEl.style.display = tMode === 'estimated-fit' ? 'block' : 'none';
    }
  }

  function updateCursorDiagnosticInPlace(normPt) {
    state.cursorNorm = normPt;
    syncDiagBarInPlace();
  }

  function resolveHandleFromEventOrCoords(ev, px, py) {
    const tgt = ev && ev.target;
    if (tgt && typeof tgt.getAttribute === 'function') {
      const vAttr = tgt.getAttribute('data-lasso-vtx');
      if (vAttr != null && vAttr !== '') return { type: 'vtx', index: Number(vAttr) };
      const mAttr = tgt.getAttribute('data-lasso-mid');
      if (mAttr != null && mAttr !== '') return { type: 'mid', index: Number(mAttr) };
      const aAttr = tgt.getAttribute('data-aw-audit-pin');
      if (aAttr != null && aAttr !== '') return { type: 'audit', name: aAttr };
    }
    return findNearestVertexOrMidpoint(px, py);
  }

  function isTargetInsideHudPanel(target) {
    let el = target;
    let guard = 0;
    while (el && guard++ < 14) {
      const id = el.id || (typeof el.getAttribute === 'function' ? el.getAttribute('id') : '');
      if (id === '__aw_lasso_dock__' || id === '__aw_toolbar__' || id === '__aw_subreg_pop__' || id === '__aw_settings_pop__' || id === '__aw_detail_card__' || id === '__aw_codex_modal__') {
        return true;
      }
      if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('aw-corner-pop')) {
        return true;
      }
      el = el.parentElement;
    }
    return false;
  }

  function ensureLayers(canvas, anchor, doc) {
    const UI = getUI();
    if (!canvas || !anchor || !doc) return;
    if (boundAnchor !== anchor && typeof boundAnchor?._awLassoCleanup === 'function') boundAnchor._awLassoCleanup();
    if (boundDoc !== doc && typeof boundDoc?._awLassoKeyCleanup === 'function') boundDoc._awLassoKeyCleanup();
    boundAnchor = anchor; boundDoc = doc;

    // Mount #__aw_lasso_hit__ inside anchor with pointer-events: none (only child SVG handle circles have pointer-events: all)
    if (!UI.lassoHitLayer || UI.lassoHitLayer.parentElement !== anchor) {
      if (UI.lassoHitLayer && typeof UI.lassoHitLayer.remove === 'function') {
        try { UI.lassoHitLayer.remove(); } catch (e) { /* ignore */ }
      }
      const hit = doc.createElement('div');
      hit.id = '__aw_lasso_hit__';
      hit.className = 'aw-lasso-hit';
      hit.style.cssText = 'position:absolute;inset:0;left:0;top:0;width:100%;height:100%;z-index:8915;display:none;pointer-events:none;user-select:none';
      anchor.appendChild(hit);
      UI.lassoHitLayer = hit;
    }

    if (!anchor._awLassoEventsBound && typeof anchor.addEventListener === 'function') {
      anchor._awLassoEventsBound = true;
      let lastPointerDownTs = 0;
      let lastPointerMoveTs = 0;
      let lastPointerUpTs = 0;

      const syncTransformFirst = () => {
        if (typeof c.syncNow === 'function') c.syncNow();
      };

      const scheduleSync = () => {
        const Win = (doc && doc.defaultView) || getHost();
        if (Win && typeof Win.requestAnimationFrame === 'function') {
          const id = Win.requestAnimationFrame(() => { scheduledFrames.delete(id); if (typeof c.syncNow === 'function') c.syncNow(); });
          scheduledFrames.add(id);
        } else {
          const id = setTimeout(() => { scheduledTimeouts.delete(id); if (typeof c.syncNow === 'function') c.syncNow(); }, 16);
          scheduledTimeouts.add(id);
        }
      };

      const stopEvent = ev => {
        if (!ev) return;
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
      };

      const handleDown = ev => {
        if (!ev || ev._awLassoHandledDown) return;
        ev._awLassoHandledDown = true;
        if (!UI.lassoOpen || (!UI.lassoMode && !UI.geoAuditMode) || UI.lassoPanMode || UI.lassoSpaceHeld) return;
        if (isTargetInsideHudPanel(ev.target)) return;

        syncTransformFirst();
        const pxPy = clientToCanvasPx(UI, ev.clientX, ev.clientY);
        if (!pxPy) return;
        const rawNorm = canvasPxToNorm(UI, pxPy[0], pxPy[1], MAP_IMG_W, MAP_IMG_H);
        if (!rawNorm) return;
        updateCursorDiagnosticInPlace(rawNorm);

        const hitTarget = resolveHandleFromEventOrCoords(ev, pxPy[0], pxPy[1]);

        if (UI.geoAuditMode) {
          if (hitTarget && hitTarget.type === 'audit') {
            stopEvent(ev);
            state.selectedAuditMarkerName = hitTarget.name || '';
            refreshOverlayAndFade();
            renderDock(true);
            return;
          }
          // Non-handle press in audit mode: do NOT block map dragging
          state.passiveDown = { clientX: Number(ev.clientX) || 0, clientY: Number(ev.clientY) || 0, timeStamp: Date.now() };
          return;
        }

        // 1. Direct node handle hit (vertex or midpoint): intercept so dragging the node does NOT pan the map!
        if (hitTarget && (hitTarget.type === 'vtx' || hitTarget.type === 'mid')) {
          stopEvent(ev);
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          state.passiveDown = null;

          if (ev.button === 2) {
            if (hitTarget.type === 'vtx' && state.vertices.length > 3) {
              state.vertices.splice(hitTarget.index, 1);
              if (state.closed) persistCurrentDraft();
              refreshOverlayAndFade();
              renderDock(true);
            }
            return;
          }

          if (hitTarget.type === 'vtx') {
            if (hitTarget.index === 0 && !state.closed && state.vertices.length >= 3) {
              state.closed = true;
              state.hoverNorm = null;
              persistCurrentDraft();
              refreshOverlayAndFade();
              renderDock(true);
              return;
            }
            state.dragVtxIdx = hitTarget.index;
            const activeId = state.editId || state.subRegionId;
            state.dragSharedPeers = collectSharedVertexPeers(state.vertices[hitTarget.index], activeId);
            const capTarget = (ev.target && typeof ev.target.setPointerCapture === 'function') ? ev.target : UI.lassoHitLayer;
            if (ev.pointerId != null && capTarget && typeof capTarget.setPointerCapture === 'function') {
              try { capTarget.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
            }
            return;
          }

          if (hitTarget.type === 'mid') {
            const { insertIdx, peers } = insertMidpointWithSharedEdge(hitTarget.index, rawNorm);
            state.dragVtxIdx = insertIdx;
            state.dragSharedPeers = peers;
            const capTarget = (ev.target && typeof ev.target.setPointerCapture === 'function') ? ev.target : UI.lassoHitLayer;
            if (ev.pointerId != null && capTarget && typeof capTarget.setPointerCapture === 'function') {
              try { capTarget.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
            }
            if (state.closed) persistCurrentDraft();
            refreshOverlayAndFade();
            renderDock(true);
            return;
          }
        }

        // 2. Right-click while drawing freehand polygon closes it
        if (ev.button === 2) {
          if (!state.closed && state.vertices.length >= 3) {
            stopEvent(ev);
            if (typeof ev.preventDefault === 'function') ev.preventDefault();
            state.closed = true;
            state.hoverNorm = null;
            persistCurrentDraft();
            refreshOverlayAndFade();
            renderDock(true);
          }
          return;
        }

        // 3. Non-handle left-button press on map surface:
        // NEVER call stopPropagation / preventDefault! Let OpenSeadragon receive pointerdown for smooth map panning.
        if (ev.button != null && ev.button !== 0) return;
        state.passiveDown = {
          clientX: Number(ev.clientX) || 0,
          clientY: Number(ev.clientY) || 0,
          timeStamp: Date.now()
        };
      };

      const handleMove = ev => {
        if (!ev || ev._awLassoHandledMove) return;
        ev._awLassoHandledMove = true;
        if (!UI.lassoOpen || (!UI.lassoMode && !UI.geoAuditMode)) return;
        if (state.dragVtxIdx < 0 && isTargetInsideHudPanel(ev.target)) return;
        const pxPy = clientToCanvasPx(UI, ev.clientX, ev.clientY);
        if (!pxPy) return;
        const rawNorm = canvasPxToNorm(UI, pxPy[0], pxPy[1], MAP_IMG_W, MAP_IMG_H);
        if (!rawNorm) return;
        updateCursorDiagnosticInPlace(rawNorm);

        if (state.dragVtxIdx >= 0 && state.dragVtxIdx < state.vertices.length) {
          stopEvent(ev);
          const nextPt = snapToNeighborVertex(pxPy[0], pxPy[1], rawNorm);
          state.vertices[state.dragVtxIdx] = [nextPt[0], nextPt[1]];
          state.dragSharedPeers.forEach(peer => {
            peer.polygon[peer.vtxIdx] = [nextPt[0], nextPt[1]];
          });
          refreshOverlayAndFade();
          return;
        }
        // Not dragging a vertex handle: do NOT stopPropagation so OpenSeadragon pans smoothly!
        if (UI.lassoMode && !state.closed && state.vertices.length >= 1) {
          state.hoverNorm = snapToNeighborVertex(pxPy[0], pxPy[1], rawNorm);
          refreshOverlayAndFade();
        }
      };

      const handleUp = ev => {
        if (!ev || ev._awLassoHandledUp) return;
        ev._awLassoHandledUp = true;
        if (state.dragVtxIdx >= 0) {
          stopEvent(ev);
          const capTarget = (ev.target && typeof ev.target.releasePointerCapture === 'function') ? ev.target : UI.lassoHitLayer;
          if (ev.pointerId != null && capTarget && typeof capTarget.releasePointerCapture === 'function') {
            try { capTarget.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
          }
          state.dragVtxIdx = -1;
          state.dragSharedPeers.forEach(peer => {
            persistSubRegionPolygon(peer.subId, peer.polygon);
          });
          state.dragSharedPeers = [];
          state.passiveDown = null;
          if (state.closed) persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
          return;
        }

        if (!state.passiveDown) return;
        const down = state.passiveDown;
        state.passiveDown = null;
        if (!UI.lassoOpen || (!UI.lassoMode && !UI.geoAuditMode) || UI.lassoPanMode || UI.lassoSpaceHeld) return;
        if (isTargetInsideHudPanel(ev.target)) return;

        const moveDist = Math.hypot((Number(ev.clientX) || 0) - down.clientX, (Number(ev.clientY) || 0) - down.clientY);
        if (moveDist > 5) {
          // User dragged > 5px to pan the map! Do not switch subregion or drop a vertex; just sync transform.
          scheduleSync();
          return;
        }

        // Stationary short click (<= 5px): switch subregion (if closed) or drop new vertex (if drawing)
        syncTransformFirst();
        const pxPy = clientToCanvasPx(UI, ev.clientX, ev.clientY);
        if (!pxPy) return;
        const rawNorm = canvasPxToNorm(UI, pxPy[0], pxPy[1], MAP_IMG_W, MAP_IMG_H);
        if (!rawNorm) return;

        if (UI.geoAuditMode) return;

        if (state.closed) {
          const neighbor = findSubRegionContainingPoint(rawNorm);
          if (neighbor) {
            flushPendingEditsIfDirty();
            loadSubRegionIntoState(neighbor.regionId, neighbor.subRegionId, false);
            state.statusMsg = `✓ 已切换选中子区「${neighbor.sr.name}」`;
            refreshOverlayAndFade();
            renderDock(true);
          }
          return;
        }

        const snappedNorm = snapToNeighborVertex(pxPy[0], pxPy[1], rawNorm);
        state.vertices.push(snappedNorm);
        refreshOverlayAndFade();
        renderDock(true);
      };

      const handleWheel = ev => {
        if (!ev || ev._awForwarded || ev._awLassoHandledWheel) return;
        ev._awLassoHandledWheel = true;
        const cvs = UI.canvas;
        if (cvs && !isTargetInsideHudPanel(ev.target)) {
          const onCanvas = ev.target === cvs || (typeof cvs.contains === 'function' && cvs.contains(ev.target));
          if (!onCanvas && typeof cvs.dispatchEvent === 'function') {
            const Win = (doc && doc.defaultView) || getHost();
            const WheelCtor = (Win && Win.WheelEvent) || (typeof WheelEvent !== 'undefined' ? WheelEvent : null);
            let cloned = null;
            if (WheelCtor) {
              try {
                cloned = new WheelCtor('wheel', {
                  bubbles: true,
                  cancelable: true,
                  clientX: ev.clientX,
                  clientY: ev.clientY,
                  deltaX: ev.deltaX,
                  deltaY: ev.deltaY,
                  deltaZ: ev.deltaZ,
                  deltaMode: ev.deltaMode,
                  ctrlKey: ev.ctrlKey,
                  shiftKey: ev.shiftKey,
                  altKey: ev.altKey,
                  metaKey: ev.metaKey
                });
              } catch (e) { cloned = null; }
            }
            if (!cloned) {
              cloned = Object.assign({}, ev, { type: 'wheel', bubbles: true, cancelable: true, defaultPrevented: false });
            }
            cloned._awForwarded = true;
            try {
              if (cvs.dispatchEvent.length >= 2) cvs.dispatchEvent('wheel', cloned);
              else cvs.dispatchEvent(cloned);
            } catch (e) {
              try { cvs.dispatchEvent('wheel', cloned); } catch (e2) { /* ignore */ }
            }
          }
        }
        scheduleSync();
      };

      const bindTargetEvents = targetEl => {
        if (!targetEl || typeof targetEl.addEventListener !== 'function' || targetEl._awLassoTargetBound) return;
        targetEl._awLassoTargetBound = true;
        const onDown = ev => {
          lastPointerDownTs = Date.now();
          handleDown(ev);
        };
        const onMouseDown = ev => {
          if (Date.now() - lastPointerDownTs > 50) handleDown(ev);
        };
        const onMove = ev => {
          lastPointerMoveTs = Date.now();
          handleMove(ev);
        };
        const onMouseMove = ev => {
          if (Date.now() - lastPointerMoveTs > 50) handleMove(ev);
        };
        const onUp = ev => {
          lastPointerUpTs = Date.now();
          handleUp(ev);
        };
        const onMouseUp = ev => {
          if (Date.now() - lastPointerUpTs > 50) handleUp(ev);
        };
        const onDblClick = ev => {
          if (!UI.lassoOpen || !UI.lassoMode || UI.lassoPanMode || UI.lassoSpaceHeld) return;
          if (isTargetInsideHudPanel(ev.target)) return;
          if (!state.closed && state.vertices.length >= 3) {
            stopEvent(ev);
            if (ev.preventDefault) ev.preventDefault();
            state.closed = true;
            state.hoverNorm = null;
            persistCurrentDraft();
            refreshOverlayAndFade();
            renderDock(true);
          }
        };
        const onContextMenu = ev => {
          if (!UI.lassoOpen || !UI.lassoMode || UI.lassoPanMode || UI.lassoSpaceHeld) return;
          if (isTargetInsideHudPanel(ev.target)) return;
          if (ev.preventDefault) ev.preventDefault();
        };
        const captureOptions = { capture: true };
        targetEl.addEventListener('pointerdown', onDown, captureOptions);
        targetEl.addEventListener('mousedown', onMouseDown, captureOptions);
        targetEl.addEventListener('pointermove', onMove, captureOptions);
        targetEl.addEventListener('mousemove', onMouseMove, captureOptions);
        targetEl.addEventListener('pointerup', onUp, captureOptions);
        targetEl.addEventListener('pointercancel', handleUp, captureOptions);
        targetEl.addEventListener('mouseup', onMouseUp, captureOptions);
        targetEl.addEventListener('wheel', handleWheel, { passive: true, capture: true });
        targetEl.addEventListener('dblclick', onDblClick, captureOptions);
        targetEl.addEventListener('contextmenu', onContextMenu, captureOptions);
        targetEl._awLassoTargetCleanup = () => {
          if (typeof targetEl.removeEventListener === 'function') {
            targetEl.removeEventListener('pointerdown', onDown, captureOptions);
            targetEl.removeEventListener('mousedown', onMouseDown, captureOptions);
            targetEl.removeEventListener('pointermove', onMove, captureOptions);
            targetEl.removeEventListener('mousemove', onMouseMove, captureOptions);
            targetEl.removeEventListener('pointerup', onUp, captureOptions);
            targetEl.removeEventListener('pointercancel', handleUp, captureOptions);
            targetEl.removeEventListener('mouseup', onMouseUp, captureOptions);
            targetEl.removeEventListener('wheel', handleWheel, { capture: true });
            targetEl.removeEventListener('dblclick', onDblClick, captureOptions);
            targetEl.removeEventListener('contextmenu', onContextMenu, captureOptions);
          }
          targetEl._awLassoTargetBound = false;
          targetEl._awLassoTargetCleanup = null;
        };
      };

      anchor._awLassoCleanup = () => {
        for (const targetEl of [anchor, UI.lassoHitLayer]) {
          if (typeof targetEl?._awLassoTargetCleanup === 'function') targetEl._awLassoTargetCleanup();
        }
        anchor._awLassoBindTarget = null;
        anchor._awLassoEventsBound = false;
      };

      bindTargetEvents(anchor);
      bindTargetEvents(UI.lassoHitLayer);
      anchor._awLassoBindTarget = bindTargetEvents;
    } else if (anchor._awLassoBindTarget && UI.lassoHitLayer) {
      anchor._awLassoBindTarget(UI.lassoHitLayer);
    }

    if (!UI.lassoDock || UI.lassoDock.parentElement !== anchor) {
      const dock = doc.createElement('div');
      dock.id = '__aw_lasso_dock__';
      dock.className = 'aw-corner-pop aw-geo-dev-dock';
      dock.style.display = 'none';
      shieldOverlayEvents(dock);
      anchor.appendChild(dock);
      UI.lassoDock = dock;
    }

    if (!doc._awLassoKeyBound && typeof doc.addEventListener === 'function') {
      doc._awLassoKeyBound = true;
      const onKeydown = ev => {
        if (!UI.lassoOpen || !UI.lassoMode) return;
        const tag = String((ev.target && ev.target.tagName) || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (ev.code === 'Space' && !UI.lassoSpaceHeld) {
          UI.lassoSpaceHeld = true;
          syncHitLayerInteractivity();
        } else if (ev.key === 'Enter' && !state.closed && state.vertices.length >= 3) {
          state.closed = true;
          state.hoverNorm = null;
          persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
        } else if ((ev.key === 'Backspace' || ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z')) && state.vertices.length > 0) {
          state.vertices.pop();
          if (state.vertices.length < 3) state.closed = false;
          if (state.closed) persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
        }
      };
      const onKeyup = ev => {
        if (ev.code === 'Space' && UI.lassoSpaceHeld) {
          UI.lassoSpaceHeld = false;
          syncHitLayerInteractivity();
        }
      };
      doc.addEventListener('keydown', onKeydown);
      doc.addEventListener('keyup', onKeyup);
      doc._awLassoKeyCleanup = () => {
        if (typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('keydown', onKeydown);
          doc.removeEventListener('keyup', onKeyup);
        }
        doc._awLassoKeyBound = false;
        doc._awLassoKeyCleanup = null;
      };
    }

    syncHitLayerInteractivity();
  }

  function copyWithFallback(text, msg) {
    state.exportText = text;
    state.statusMsg = msg;
    const host = getHost();
    try {
      const nav = (host && host.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
      if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        nav.clipboard.writeText(text).catch(() => {});
      }
    } catch (e) { /* ignore clipboard permission error in iframe */ }
    renderDock(true);
  }

  function applyDockPosition(dock) {
    const UI = getUI();
    if (!dock || !dock.style) return;
    if (UI.lassoPos && Number.isFinite(Number(UI.lassoPos.left)) && Number.isFinite(Number(UI.lassoPos.top))) {
      dock.style.left = `${Math.round(Number(UI.lassoPos.left))}px`;
      dock.style.top = `${Math.round(Number(UI.lassoPos.top))}px`;
      dock.style.right = 'auto';
      dock.style.bottom = 'auto';
    } else {
      dock.style.left = '';
      dock.style.top = '';
      dock.style.right = '';
      dock.style.bottom = '';
    }
  }

  function persistUiPrefs() {
    const UI = getUI();
    if (typeof c.savePrefs === 'function') c.savePrefs();
    else saveUiPrefs(getHost(), UI);
  }

  function isInteractiveHeadControl(target, stopAt) {
    let el = target;
    let guard = 0;
    while (el && el !== stopAt && guard++ < 10) {
      const tag = String(el.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'A') return true;
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('data-aw-resize') || el.getAttribute('data-aw-lasso-tab') || el.getAttribute('data-aw-lasso-close')) {
          return true;
        }
      }
      el = el.parentElement;
    }
    return false;
  }

  function isInsideDockHeader(target, dock) {
    let el = target;
    let guard = 0;
    while (el && el !== dock && guard++ < 10) {
      if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('aw-subreg-head')) {
        return el;
      }
      if (typeof el.className === 'string' && el.className.split(/\s+/).includes('aw-subreg-head')) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  function bindDockHeaderDrag(dock) {
    const UI = getUI();
    const doc = UI.doc;
    if (!dock || !doc) return;
    const Win = doc.defaultView || getHost();
    const headEl = dock.querySelector ? dock.querySelector('.aw-subreg-head') : null;

    if (typeof dock._awDockDragDisposer === 'function') dock._awDockDragDisposer();
    const disposeDockDrag = bindPointerDragSession(headEl || dock, dock, {
      doc,
      host: Win,
      dragCleanupTarget: UI,
      enabled: ev => {
        const matchedHead = (headEl && (ev.target === headEl || (typeof headEl.contains === 'function' && headEl.contains(ev.target))))
          ? headEl
          : isInsideDockHeader(ev.target, dock);
        return Boolean(matchedHead) && !isInteractiveHeadControl(ev.target, matchedHead);
      },
      onStart: (pt, ev, session) => {
        const { aLeft, aTop, aW, aH } = resolveContainerMetrics();
        const dockW = num(UI.lassoWidth, 376);
        let startLeft = Math.max(8, aW - dockW - 10);
        let startTop = 44;
        if (UI.lassoPos && Number.isFinite(Number(UI.lassoPos.left)) && Number.isFinite(Number(UI.lassoPos.top))) {
          startLeft = Number(UI.lassoPos.left);
          startTop = Number(UI.lassoPos.top);
        } else if (typeof dock.getBoundingClientRect === 'function') {
          try {
            const dRect = dock.getBoundingClientRect();
            if (dRect && (dRect.width > 0 || dRect.left !== 0 || dRect.top !== 0)) {
              startLeft = dRect.left - aLeft;
              startTop = dRect.top - aTop;
            }
          } catch (e) { /* ignore */ }
        }
        Object.assign(session, { startLeft, startTop, dockW, aW, aH });
      },
      onMove: (pt, dx, dy, ev, session) => {
        const nextLeft = Math.round(clampUi(session.startLeft + dx, Math.min(0, -(session.dockW - 60)), Math.max(40, session.aW - 60)));
        const nextTop = Math.round(clampUi(session.startTop + dy, 0, Math.max(40, session.aH - 40)));
        UI.lassoPos = { left: nextLeft, top: nextTop };
        applyDockPosition(dock);
      },
      onEnd: persistUiPrefs,
      onCancel: persistUiPrefs
    });
    let trackedDockDrag = null;
    trackedDockDrag = () => {
      disposeDockDrag();
      dockDragDisposers.delete(trackedDockDrag);
      if (dock._awDockDragDisposer === trackedDockDrag) dock._awDockDragDisposer = null;
    };
    dock._awDockDragDisposer = trackedDockDrag;
    dockDragDisposers.add(trackedDockDrag);

    const resolveContainerMetrics = () => {
      const anchor = dock.parentElement || (UI.canvas && UI.canvas.parentElement) || UI.canvas;
      let aLeft = 0, aTop = 0, aW = 0, aH = 0;
      if (anchor && typeof anchor.getBoundingClientRect === 'function') {
        try {
          const r = anchor.getBoundingClientRect();
          if (r && r.width > 0 && r.height > 0) {
            aLeft = r.left || 0;
            aTop = r.top || 0;
            aW = r.width;
            aH = r.height;
          }
        } catch (e) { /* ignore */ }
      }
      if (!aW || !aH) {
        aW = (UI.canvas && (UI.canvas.clientWidth || UI.canvas.offsetWidth)) || (Win && Win.innerWidth) || 960;
        aH = (UI.canvas && (UI.canvas.clientHeight || UI.canvas.offsetHeight)) || (Win && Win.innerHeight) || 720;
      }
      return { aLeft, aTop, aW, aH };
    };

    const handleDblClick = ev => {
      if (!ev || ev._awDockResetHandled) return;
      const matchedHead = (headEl && (ev.target === headEl || (typeof headEl.contains === 'function' && headEl.contains(ev.target))))
        ? headEl
        : isInsideDockHeader(ev.target, dock);
      if (!matchedHead) return;
      if (isInteractiveHeadControl(ev.target, matchedHead)) return;
      ev._awDockResetHandled = true;
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      if (UI.dragCleanup) UI.dragCleanup();
      UI.lassoPos = null;
      applyDockPosition(dock);
      persistUiPrefs();
    };

    if (!dock._awDockDragDelegated && typeof dock.addEventListener === 'function') {
      dock._awDockDragDelegated = true;
      dock.addEventListener('dblclick', handleDblClick, false);
      dock._awDockDblClickCleanup = () => {
        dock.removeEventListener('dblclick', handleDblClick, false);
        dock._awDockDblClickCleanup = null;
        dock._awDockDragDelegated = false;
      };
    }
    if (headEl && !headEl._awHeadDragBound) {
      headEl._awHeadDragBound = true;
      headEl.ondblclick = handleDblClick;
      headEl._awHeadDragBoundCleanup = () => { headEl.ondblclick = null; headEl._awHeadDragBound = false; headEl._awHeadDragBoundCleanup = null; };
    }
  }

  function renderDock(force) {
    const UI = getUI();
    const dock = UI.lassoDock;
    if (!dock) return;
    syncHitLayerInteractivity();
    if (!UI.lassoOpen) {
      dock.style.display = 'none';
      return;
    }
    dock.style.display = 'flex';
    applyDockPosition(dock);
    if (dock.style && typeof dock.style.setProperty === 'function') {
      dock.style.setProperty('--aw-font-scale', String(UI.fontScale || 1));
      dock.style.setProperty('--aw-window-width', `${num(UI.lassoWidth, 376)}px`);
      dock.style.setProperty('--aw-window-height', `${num(UI.lassoHeight, 520)}px`);
    }

    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const audit = awLassoAuditContinentalMarkers(markers, REGIONS, draftsMap, { useVoronoiMesh: state.auditUseMesh });
    const reg = REGION_BY_ID[state.regionId] || REGIONS[0];
    const baseSr = getActiveBaseSubRegion();
    const diff = computeCurrentDiff();

    // Static placeholder skeleton for diagnostic bar: live cursor (nx, ny) & zoom k update in-place via syncDiagBarInPlace()
    const diagHtml = `<div class="aw-lasso-diag-bar" data-aw-lasso-diag="1" style="padding:4px 10px;font-size:10px;border-bottom:1px dashed rgba(139,115,85,0.32);display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;background:rgba(245,158,11,0.06)">
      <span data-aw-lasso-diag-main="1"></span>
      <span>光标 <b data-aw-lasso-cursor="1">(滑过地图读取)</b></span>
      <span style="width:100%;color:var(--theme-text-muted,#6e5b45)">直接左键拖拽地图平移 / 滚轮缩放；拖白芯顶点调边界（+插点 / 右键删点）；短点其他地块切区；可拖顶栏移动，双击顶栏复位</span>
      <span data-aw-lasso-fitwarn="1" style="width:100%;color:#b45309;display:none">静态拟合坐标（未检测到动态锚点，建议在默认全景缩放下划区）</span>
    </div>`;

    let bodyHtml = '';
    if (state.tab === 'audit') {
      const list = state.auditOnlyIssues ? audit.orphans.concat(audit.conflicts) : audit.items;
      const rowsHtml = list.length
        ? list.map(r => {
          const badge = r.status === 'orphan'
            ? '<span class="aw-tag-pill aw-tag-pill--warn">漏网 (0命中)</span>'
            : (r.status === 'conflict'
              ? `<span class="aw-tag-pill aw-tag-pill--warn">撞车 (${r.matchedSubIds.length})</span>`
              : `<span class="aw-tag-pill">${esc(r.matchedSubNames[0] || '')}</span>`);
          const conflictNote = r.status === 'conflict'
            ? `<div class="aw-note-muted" style="font-size:10px">同时命中：${esc(r.matchedSubIds.join(', '))}（${esc(r.matchedSubNames.join(' / '))}）</div>`
            : '';
          return `<div class="aw-subreg-row" data-aw-audit-item="${esc(r.name)}" style="cursor:pointer">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap">
              <b>${esc(r.name)} <span class="aw-note-muted">(${esc(r.group || '无分组')})</span></b>
              ${badge}
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px">
              <span class="aw-note-muted">坐标: (${r.nx.toFixed(4)}, ${r.ny.toFixed(4)})</span>
              <button type="button" class="aw-chip" data-aw-audit-adopt="${esc(r.name)}">+ 塞入当前子区草稿</button>
            </div>
            ${conflictNote}
          </div>`;
        }).join('')
        : '<div class="aw-note-muted" style="padding:10px">当前筛选下无漏网或撞车异常地标！</div>';

      bodyHtml = `<div class="aw-subreg-list aw-lasso-body" data-aw-lasso-scroll="body" style="padding:8px 10px;display:flex;flex-direction:column;gap:6px">
        <div class="aw-lore-meta" style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
          <span>总地标 <b>${audit.total}</b> ｜ 正常 <b>${audit.okCount}</b> ｜ 漏网 <b>${audit.orphanCount}</b> ｜ 撞车 <b>${audit.conflictCount}</b></span>
          <div class="aw-chip-row">
            <button type="button" class="aw-chip ${!state.auditUseMesh ? 'aw-chip--on' : ''}" data-aw-lasso-act="audit-mode-kw">按现行 keywords 查漏网</button>
            <button type="button" class="aw-chip ${state.auditUseMesh ? 'aw-chip--on' : ''}" data-aw-lasso-act="audit-mode-mesh">按多边形拼图验归属</button>
            <button type="button" class="aw-chip ${state.auditOnlyIssues ? 'aw-chip--on' : ''}" data-aw-lasso-act="toggle-audit-filter">${state.auditOnlyIssues ? '仅看异常' : '显示全部'}</button>
          </div>
        </div>
        <div class="aw-lasso-list" data-aw-lasso-scroll="list" style="display:flex;flex-direction:column;gap:5px;max-height:290px;overflow-y:auto">${rowsHtml}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="export-audit">导出全陆巡检报告</button>
        </div>
        ${state.exportText ? `<textarea class="aw-dev-ta" data-aw-lasso-export-out="1" data-aw-lasso-scroll="export" readonly style="min-height:84px;font-family:Consolas,monospace;font-size:10px">${esc(state.exportText)}</textarea>` : ''}
      </div>`;
    } else {
      const allEffectiveSubs = getEffectiveSubRegionsList(null);
      const regSubs = allEffectiveSubs.filter(s => s.regionId === state.regionId);
      const deletedSubs = getDeletedSubRegionsList();

      const regOpts = REGIONS.map(r => {
        const cnt = allEffectiveSubs.filter(s => s.regionId === r.id).length;
        return `<option value="${esc(r.id)}" ${r.id === state.regionId ? 'selected' : ''}>${esc(r.shortName)} (${cnt}子区)</option>`;
      }).join('');
      const subOpts = regSubs.map(s => {
        const isSel = !state.isNewSubDraft && (s.id === state.subRegionId || s.origId === state.subRegionId || s.id === state.editId);
        const tag = s.isCustom ? ' [自定义]' : (s.origRegionId && s.origRegionId !== s.regionId ? ' [已迁入]' : '');
        return `<option value="${esc(s.id)}" ${isSel ? 'selected' : ''}>${esc(s.name)} (${esc(s.id)})${esc(tag)}</option>`;
      }).join('') + `<option value="__new__" ${state.isNewSubDraft ? 'selected' : ''}>＋ 新建自定义子区</option>`;

      const moveRegOpts = REGIONS.map(r =>
        `<option value="${esc(r.id)}" ${r.id === state.regionId ? 'selected' : ''}>所属大区：${esc(r.shortName)} (${esc(r.id)})</option>`
      ).join('');

      const deletedSectionHtml = deletedSubs.length
        ? `<div class="aw-lore-sec" data-aw-lasso-deleted-box="1" style="padding:5px 8px;display:flex;flex-direction:column;gap:4px;background:rgba(220,38,38,0.06);border:1px dashed rgba(220,38,38,0.35)">
            <div class="aw-lore-lbl" style="color:#b91c1c">已删除内置子区 (${deletedSubs.length} 处 · 点击可恢复)</div>
            <div style="display:flex;flex-wrap:wrap;gap:4px">
              ${deletedSubs.map(ds =>
                `<span class="aw-chip" style="display:inline-flex;align-items:center;gap:4px">
                  <span>${esc(ds.origName)} <span class="aw-note-muted">(${esc(ds.regionName)})</span></span>
                  <button type="button" class="aw-chip aw-chip--on" data-aw-lasso-restore="${esc(ds.id)}" style="padding:1px 5px">↩ 恢复</button>
                </span>`
              ).join('')}
            </div>
          </div>`
        : '';

      const insideListHtml = (diff && diff.insideMarkers.length)
        ? diff.insideMarkers.map(item => {
          const badge = item.wasInCurrent
            ? '<span class="aw-tag-pill">✓ 原有</span>'
            : (item.previousOwners.length
              ? `<span class="aw-tag-pill aw-tag-pill--warn">⇄ 原属：${esc(item.previousOwners.map(o => o.name).join('/'))}</span>`
              : '<span class="aw-tag-pill">新增</span>');
          return `<label style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:10.5px;cursor:pointer">
            <span><input type="checkbox" data-aw-lasso-in-chk="${esc(item.key)}" ${item.checked ? 'checked' : ''}> <b>${esc(item.name)}</b> <span class="aw-note-muted">(${item.nx.toFixed(3)},${item.ny.toFixed(3)})</span></span>
            ${badge}
          </label>`;
        }).join('')
        : '<div class="aw-note-muted" style="font-size:10px">在地图拖动顶点微调边界或点 [清空重绘] 逐点围出多边形</div>';

      const evictedListHtml = (diff && diff.outsideEvictedMarkers.length)
        ? diff.outsideEvictedMarkers.map(item =>
          `<div style="font-size:10.5px;color:#b91c1c">圈外异地地标：<b>${esc(item.name)}</b> (${item.nx.toFixed(3)},${item.ny.toFixed(3)}) · 导出时自动移出</div>`
        ).join('')
        : '<div class="aw-note-muted" style="font-size:10px">无圈外残留异地地标</div>';

      const nonMarkerListHtml = (diff && diff.nonMarkerKeywords.length)
        ? diff.nonMarkerKeywords.map(item =>
          `<label class="aw-chip ${item.checked ? 'aw-chip--on' : ''}" style="cursor:pointer;display:inline-flex;align-items:center;gap:3px">
            <input type="checkbox" data-aw-lasso-kw-chk="${esc(item.keyword)}" ${item.checked ? 'checked' : ''} style="margin:0">
            <span>${esc(item.keyword)}</span>
          </label>`
        ).join('')
        : '<span class="aw-note-muted" style="font-size:10px">无纯文本海域/泛称词</span>';

      const polyJsonStr = JSON.stringify(diff ? diff.formattedPolygon : []);
      const draftCount = Object.keys(draftsMap).length;
      const isCustomCur = Boolean(baseSr && baseSr.isCustom);

      const deleteActionHtml = state.pendingDeleteConfirm
        ? `<button type="button" class="aw-chip aw-chip--on" data-aw-lasso-act="confirm-delete-sub" style="background:#dc2626;color:#fff;border-color:#b91c1c">再次点击确认删除「${esc(state.editName || state.subRegionId)}」</button>
           <button type="button" class="aw-chip" data-aw-lasso-act="cancel-delete-sub">取消</button>`
        : `<button type="button" class="aw-chip" data-aw-lasso-act="request-delete-sub" style="color:#b91c1c;border-color:rgba(185,28,28,0.35)" title="${isCustomCur ? '彻底移除该自定义新建子区' : '软删除该内置子区（可随时在下方恢复）'}">删除本子区</button>`;

      bodyHtml = `<div class="aw-subreg-list aw-lasso-body" data-aw-lasso-scroll="body" style="padding:8px 10px;display:flex;flex-direction:column;gap:6px">
        <div style="display:grid;grid-template-columns:1fr 1.25fr;gap:5px">
          <select class="aw-dev-sel" data-aw-lasso-reg="1">${regOpts}</select>
          <select class="aw-dev-sel" data-aw-lasso-sub="1">${subOpts}</select>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px">
          <input type="text" class="aw-dev-inp" placeholder="子区 ID" value="${esc(state.editId)}" data-aw-lasso-edit-id="1">
          <input type="text" class="aw-dev-inp" placeholder="子区名称" value="${esc(state.editName)}" data-aw-lasso-edit-name="1">
        </div>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          <select class="aw-dev-sel" data-aw-lasso-move-reg="1" style="flex:1;min-width:140px" title="将该子区调整划归到其他大区">${moveRegOpts}</select>
          <button type="button" class="aw-chip aw-chip--on" data-aw-lasso-act="create-custom-sub" title="在当前大区下立即新增一个自定义子区">+ 新建子区</button>
          ${deleteActionHtml}
        </div>
        ${deletedSectionHtml}
        <div class="aw-chip-row">
          <button type="button" class="aw-chip ${!UI.lassoPanMode ? 'aw-chip--on' : ''}" data-aw-lasso-act="mode-draw" title="已闭合时点其他子区直接切换，拖顶点改边界；未闭合时左键依次落点">${state.closed ? `微调(${state.vertices.length}点)` : `落点(${state.vertices.length})`}</button>
          <button type="button" class="aw-chip ${state.sharedEdgeLink ? 'aw-chip--on' : ''}" data-aw-lasso-act="toggle-shared-edge" title="拖动交界顶点或插点时，同步改动相邻子区共享边，严丝合缝不留白隙">共边联动</button>
          <button type="button" class="aw-chip ${UI.lassoPanMode ? 'aw-chip--on' : ''}" data-aw-lasso-act="mode-pan" title="也可长按 Space 空格键随时拖拽平移地图">漫游移图</button>
          <button type="button" class="aw-chip" data-aw-lasso-act="close-poly" ${state.vertices.length >= 3 && !state.closed ? '' : 'disabled'}>✓ 闭合</button>
          <button type="button" class="aw-chip" data-aw-lasso-act="undo-vtx" ${state.vertices.length > 0 ? '' : 'disabled'}>↩ 退一点</button>
          <button type="button" class="aw-chip" data-aw-lasso-act="clear-poly" ${state.vertices.length > 0 ? '' : 'disabled'} title="清空当前多边形，进入手绘逐点拉线模式">清空重绘</button>
          ${!state.closed ? '<button type="button" class="aw-chip" data-aw-lasso-act="spawn-default-quad" title="在大区中心一键生成可微调的初始矩形块">▭ 生成初始框</button>' : ''}
        </div>
        <div class="aw-chip-row">
          <button type="button" class="aw-chip" data-aw-lasso-act="reset-voronoi-one" title="将当前子区恢复为无缝泰森多边形初版">重置本区为初版拼图</button>
          <button type="button" class="aw-chip" data-aw-lasso-act="init-all-voronoi" title="强制清空旧草稿，按 src/regions.js 内置正式子区多边形（全 53 区）重置全陆草稿">一键按代码正式边界重置全陆</button>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px">
          <div class="aw-lore-lbl">① 圈内命中地标 (${diff ? diff.insideMarkers.length : 0} 处 · 默认勾选收入)</div>
          <div class="aw-lasso-list" data-aw-lasso-scroll="list" style="max-height:110px;overflow-y:auto;display:flex;flex-direction:column;gap:3px">${insideListHtml}</div>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:3px">
          <div class="aw-lore-lbl">② 圈外异地残留地标 (${diff ? diff.outsideEvictedMarkers.length : 0} 处 · 自动剔除)</div>
          ${evictedListHtml}
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px">
          <div class="aw-lore-lbl">③ 非地图点位文本关键词保留池（海域/泛称词不误删）</div>
          <div class="aw-chip-row">${nonMarkerListHtml}</div>
          <div style="display:flex;gap:4px;margin-top:2px">
            <input type="text" class="aw-dev-inp" placeholder="补充海域/道路关键词…" value="${esc(state.newTextKeywordInput)}" data-aw-lasso-add-kw-inp="1">
            <button type="button" class="aw-chip" data-aw-lasso-act="add-text-kw">+ 添加</button>
          </div>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:3px">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="aw-lore-lbl">④ 多边形顶点 polygon (${diff ? diff.formattedPolygon.length : 0} 点 · 4位小数)</span>
            <button type="button" class="aw-chip" data-aw-lasso-act="simplify-poly" ${state.vertices.length > 3 ? '' : 'disabled'}>平滑精简顶点</button>
          </div>
          <div class="aw-dev-raw" data-aw-lasso-scroll="poly" style="max-height:54px;overflow-y:auto;font-size:9.5px">${esc(polyJsonStr)}</div>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-lasso-act="export-single-js">复制当前子区 JS</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="export-all-json">复制全部已改补丁 JSON (${draftCount})</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="export-wb-geopatch" title="导出含 <%# astaria-geo-patch:v1 %> 的禁用世界书条目 JSON">导出 &lt;%# astaria-geo-patch:v1 %&gt; 世界书条目</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="export-audit">导出全陆巡检报告</button>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;padding-top:2px;border-top:1px dashed rgba(139,115,85,0.28)">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-lasso-act="apply-local-geo" title="把当前草稿写入本地有效地理叠加层，立即在地图、天象、魔物、工作台中实时预览">应用至本地有效地理预览</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="toggle-local-geo" title="暂停或恢复本地有效地理叠加层（保留手绘草稿）">暂停/恢复本地预览</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="clear-local-geo" title="仅清空已应用的本地有效地理叠加层，不删除当前手绘草稿">清空本地预览层</button>
        </div>
        ${state.statusMsg ? `<div class="aw-note-muted" style="font-size:10px">${esc(state.statusMsg)}</div>` : ''}
        ${state.exportText ? `<textarea class="aw-dev-ta" data-aw-lasso-export-out="1" data-aw-lasso-scroll="export" readonly style="min-height:84px;font-family:Consolas,monospace;font-size:10px">${esc(state.exportText)}</textarea>` : ''}
      </div>`;
    }

    const html = `<div class="aw-subreg-head" title="按住顶栏空白处可自由拖动位置 · 双击顶栏还原默认右上角">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${state.tab === 'lasso' ? 'aw-chip--on' : ''}" data-aw-lasso-tab="lasso">拉线圈地 (正式边界)</button>
        <button type="button" class="aw-chip ${state.tab === 'audit' ? 'aw-chip--on' : ''}" data-aw-lasso-tab="audit">全陆巡检 (漏网${audit.orphanCount}/撞车${audit.conflictCount})</button>
      </div>
      <button type="button" class="aw-close-btn" data-aw-lasso-close="1">×</button>
    </div>
    ${diagHtml}
    ${bodyHtml}
    ${awLassoCornerGripHtml('lasso', '自由拖角调整宽高 · 双击还原默认', 'aw-pop-foot')}`;

    const activeEl = UI.doc && UI.doc.activeElement;
    const isEditingDockInput = Boolean(
      !force &&
      activeEl &&
      typeof dock.contains === 'function' &&
      dock.contains(activeEl) &&
      String(activeEl.tagName || '').toUpperCase() === 'INPUT'
    );
    if (isEditingDockInput || (!force && dock._awLastHtml === html)) {
      syncDiagBarInPlace();
      return;
    }

    // Snapshot scroll positions before innerHTML rebuild
    const prevDockScrollTop = dock.scrollTop || 0;
    const prevBodyEl = dock.querySelector ? dock.querySelector('.aw-lasso-body') : null;
    const prevListEl = dock.querySelector ? dock.querySelector('.aw-lasso-list') : null;
    const prevBodyScrollTop = prevBodyEl ? (prevBodyEl.scrollTop || 0) : 0;
    const prevBodyScrollLeft = prevBodyEl ? (prevBodyEl.scrollLeft || 0) : 0;
    const prevListScrollTop = prevListEl ? (prevListEl.scrollTop || 0) : 0;
    const prevListScrollLeft = prevListEl ? (prevListEl.scrollLeft || 0) : 0;
    const scrollSnapByKey = {};
    if (typeof dock.querySelectorAll === 'function') {
      dock.querySelectorAll('[data-aw-lasso-scroll]').forEach(el => {
        const k = el.getAttribute('data-aw-lasso-scroll');
        if (k) scrollSnapByKey[k] = { top: el.scrollTop || 0, left: el.scrollLeft || 0 };
      });
    }

    dock._awLastHtml = html;
    dock.innerHTML = html;
    syncDiagBarInPlace();
    bindDockHeaderDrag(dock);

    // Restore scroll positions immediately after innerHTML rebuild
    if (prevDockScrollTop > 0) dock.scrollTop = prevDockScrollTop;
    const nextBodyEl = dock.querySelector ? dock.querySelector('.aw-lasso-body') : null;
    if (nextBodyEl) {
      nextBodyEl.scrollTop = prevBodyScrollTop;
      nextBodyEl.scrollLeft = prevBodyScrollLeft;
    }
    const nextListEl = dock.querySelector ? dock.querySelector('.aw-lasso-list') : null;
    if (nextListEl) {
      nextListEl.scrollTop = prevListScrollTop;
      nextListEl.scrollLeft = prevListScrollLeft;
    }
    if (typeof dock.querySelectorAll === 'function') {
      dock.querySelectorAll('[data-aw-lasso-scroll]').forEach(el => {
        const k = el.getAttribute('data-aw-lasso-scroll');
        const snap = k && scrollSnapByKey[k];
        if (snap) {
          el.scrollTop = snap.top;
          el.scrollLeft = snap.left;
        }
      });
    }

    const grip = dock.querySelector('[data-aw-resize="lasso"]');
    if (grip) {
      bindUnifiedResizeGrip(grip, dock, {
        doc: UI.doc, host: getHost(), dragCleanupTarget: UI, anchorPosition: UI.lassoPos,
        minW: 300, maxW: 620, minH: 320, maxH: 760,
        getSize: () => ({ width: num(UI.lassoWidth, 376), height: num(UI.lassoHeight, 520) }),
        setSize: size => {
          UI.lassoWidth = size.width;
          UI.lassoHeight = size.height;
          dock.style.setProperty('--aw-window-width', `${size.width}px`);
          dock.style.setProperty('--aw-window-height', `${size.height}px`);
        },
        resetW: 376, resetH: 520,
        onCommit: persistUiPrefs
      });
    }

    const closeBtn = dock.querySelector('[data-aw-lasso-close]');
    if (closeBtn) closeBtn.onclick = ev => { ev.stopPropagation(); closeTool(); };

    dock.querySelectorAll('[data-aw-lasso-tab]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        state.tab = btn.getAttribute('data-aw-lasso-tab') === 'audit' ? 'audit' : 'lasso';
        syncHitLayerInteractivity();
        refreshOverlayAndFade();
        renderDock(true);
      };
    });

    const regSel = dock.querySelector('[data-aw-lasso-reg]');
    if (regSel) {
      regSel.onchange = ev => {
        ev.stopPropagation();
        flushPendingEditsIfDirty();
        const nextRid = regSel.value;
        const nextReg = REGION_BY_ID[nextRid] || REGIONS[0];
        const nextSubs = getEffectiveSubRegionsByRegion(nextReg.id, null);
        const firstSub = nextSubs[0] ? nextSubs[0].id : '';
        loadSubRegionIntoState(nextReg.id, firstSub, false);
        refreshOverlayAndFade();
        renderDock(true);
      };
    }

    const subSel = dock.querySelector('[data-aw-lasso-sub]');
    if (subSel) {
      subSel.onchange = ev => {
        ev.stopPropagation();
        flushPendingEditsIfDirty();
        const v = subSel.value;
        if (v === '__new__') createCustomSubRegion(state.regionId);
        else loadSubRegionIntoState(state.regionId, v, false);
        refreshOverlayAndFade();
        renderDock(true);
      };
    }

    const moveRegSel = dock.querySelector('[data-aw-lasso-move-reg]');
    if (moveRegSel) {
      moveRegSel.onchange = ev => {
        ev.stopPropagation();
        const targetRid = moveRegSel.value;
        if (moveActiveSubRegionToRegion(targetRid)) {
          refreshOverlayAndFade();
          renderDock(true);
        }
      };
    }

    const commitIdentityChange = () => {
      persistCurrentDraft();
      refreshOverlayAndFade();
      renderDock(true);
    };

    const editIdInp = dock.querySelector('[data-aw-lasso-edit-id]');
    if (editIdInp) {
      editIdInp.oninput = ev => {
        ev.stopPropagation();
        state.editId = editIdInp.value || '';
      };
      editIdInp.onchange = ev => {
        ev.stopPropagation();
        state.editId = editIdInp.value || state.editId;
        commitIdentityChange();
      };
      editIdInp.onblur = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        state.editId = editIdInp.value || state.editId;
        persistCurrentDraft();
        refreshOverlayAndFade();
      };
    }
    const editNameInp = dock.querySelector('[data-aw-lasso-edit-name]');
    if (editNameInp) {
      editNameInp.oninput = ev => {
        ev.stopPropagation();
        state.editName = editNameInp.value || '';
        refreshOverlayAndFade();
      };
      editNameInp.onchange = ev => {
        ev.stopPropagation();
        state.editName = editNameInp.value || state.editName;
        commitIdentityChange();
      };
      editNameInp.onblur = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        state.editName = editNameInp.value || state.editName;
        persistCurrentDraft();
        refreshOverlayAndFade();
      };
    }

    dock.querySelectorAll('[data-aw-lasso-restore]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const sid = btn.getAttribute('data-aw-lasso-restore') || '';
        if (sid && restoreDeletedSubRegion(sid)) {
          refreshOverlayAndFade();
          renderDock(true);
        }
      };
    });

    const kwInp = dock.querySelector('[data-aw-lasso-add-kw-inp]');
    if (kwInp) {
      kwInp.oninput = ev => {
        ev.stopPropagation();
        state.newTextKeywordInput = kwInp.value || '';
      };
    }

    dock.querySelectorAll('[data-aw-lasso-in-chk]').forEach(chk => {
      chk.onchange = ev => {
        ev.stopPropagation();
        const key = chk.getAttribute('data-aw-lasso-in-chk');
        const set = new Set(state.excludedMarkers);
        if (chk.checked) set.delete(key);
        else set.add(key);
        state.excludedMarkers = Array.from(set);
        persistCurrentDraft();
        renderDock(true);
      };
    });

    dock.querySelectorAll('[data-aw-lasso-kw-chk]').forEach(chk => {
      chk.onchange = ev => {
        ev.stopPropagation();
        const kw = chk.getAttribute('data-aw-lasso-kw-chk');
        const set = new Set(state.excludedTextKeywords);
        if (chk.checked) set.delete(kw);
        else set.add(kw);
        state.excludedTextKeywords = Array.from(set);
        persistCurrentDraft();
        renderDock(true);
      };
    });

    dock.querySelectorAll('[data-aw-audit-item]').forEach(row => {
      row.onclick = ev => {
        ev.stopPropagation();
        state.selectedAuditMarkerName = row.getAttribute('data-aw-audit-item') || '';
        refreshOverlayAndFade();
      };
    });

    dock.querySelectorAll('[data-aw-audit-adopt]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const mName = btn.getAttribute('data-aw-audit-adopt') || '';
        const found = markers.find(m => m.name === mName);
        if (found) {
          state.tab = 'lasso';
          if (!state.vertices.some(v => Math.hypot(v[0] - found.nx, v[1] - found.ny) < 1e-4)) {
            state.vertices.push([Number(found.nx.toFixed(4)), Number(found.ny.toFixed(4))]);
          }
          if (state.vertices.length >= 3) {
            state.closed = true;
            persistCurrentDraft();
          }
          syncHitLayerInteractivity();
          refreshOverlayAndFade();
          renderDock(true);
        }
      };
    });

    dock.querySelectorAll('[data-aw-lasso-act]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const act = btn.getAttribute('data-aw-lasso-act');
        if (act === 'toggle-audit-filter') {
          state.auditOnlyIssues = !state.auditOnlyIssues;
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'audit-mode-kw') {
          state.auditUseMesh = false;
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'audit-mode-mesh') {
          state.auditUseMesh = true;
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'toggle-shared-edge') {
          state.sharedEdgeLink = !state.sharedEdgeLink;
          renderDock(true);
        } else if (act === 'mode-draw') {
          UI.lassoPanMode = false;
          syncHitLayerInteractivity();
          renderDock(true);
        } else if (act === 'mode-pan') {
          UI.lassoPanMode = !UI.lassoPanMode;
          syncHitLayerInteractivity();
          renderDock(true);
        } else if (act === 'close-poly') {
          if (state.vertices.length >= 3) {
            state.closed = true;
            state.hoverNorm = null;
            persistCurrentDraft();
            refreshOverlayAndFade();
            renderDock(true);
          }
        } else if (act === 'undo-vtx') {
          state.vertices.pop();
          if (state.vertices.length < 3) state.closed = false;
          if (state.closed) persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'create-custom-sub') {
          createCustomSubRegion(state.regionId);
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'request-delete-sub') {
          state.pendingDeleteConfirm = true;
          renderDock(true);
        } else if (act === 'cancel-delete-sub') {
          state.pendingDeleteConfirm = false;
          renderDock(true);
        } else if (act === 'confirm-delete-sub') {
          deleteActiveSubRegion();
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'spawn-default-quad') {
          state.vertices = buildDefaultCustomQuad(state.regionId, 1);
          state.closed = true;
          state.hoverNorm = null;
          persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'clear-poly') {
          state.vertices = [];
          state.closed = false;
          state.hoverNorm = null;
          state.statusMsg = '已进入自由落点模式：在地图依次左键点击落点，双击或点起点闭合';
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'reset-voronoi-one') {
          const curId = state.editId || state.subRegionId;
          if (curId && draftsMap[curId]) {
            delete draftsMap[curId];
            saveDraftsToStorage();
          }
          const vMap = getVoronoiById();
          state.vertices = awLassoClonePoly(vMap[curId] || []);
          state.closed = state.vertices.length >= 3;
          state.statusMsg = `✓ 已将「${state.editName || curId}」恢复为无缝泰森多边形初版`;
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'init-all-voronoi') {
          const resetCount = initAll50VoronoiDrafts();
          state.statusMsg = `✓ 已强制清空旧草稿并按代码正式边界重置全陆 ${resetCount} 个子区`;
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'simplify-poly') {
          state.vertices = awLassoSimplifyPolygon(state.vertices);
          if (state.closed) persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
        } else if (act === 'add-text-kw') {
          const clean = String(state.newTextKeywordInput || '').trim();
          if (clean) {
            if (!state.extraTextKeywords.includes(clean)) state.extraTextKeywords.push(clean);
            state.newTextKeywordInput = '';
            persistCurrentDraft();
            renderDock(true);
          }
        } else if (act === 'export-single-js') {
          persistCurrentDraft();
          const curSr = Object.assign({}, baseSr, { id: state.editId || baseSr.id, name: state.editName || baseSr.name });
          const jsCode = awLassoBuildSingleSubRegionJs(curSr, computeCurrentDiff());
          copyWithFallback(jsCode, `✓ 已生成「${curSr.name}」单子区 JS 片段（可直接粘入 src/regions.js）`);
        } else if (act === 'export-all-json') {
          persistCurrentDraft();
          const jsonStr = JSON.stringify(draftsMap, null, 2);
          copyWithFallback(jsonStr, `✓ 已导出全部 ${Object.keys(draftsMap).length} 个已修改子区补丁 JSON`);
        } else if (act === 'export-wb-geopatch') {
          persistCurrentDraft();
          const entryObj = awLassoBuildGeoPatchWorldbookEntry(draftsMap);
          const wbJsonStr = JSON.stringify({ entries: { 0: entryObj } }, null, 2);
          copyWithFallback(wbJsonStr, `✓ 已导出标准 <%# astaria-geo-patch:v1 %> 禁用世界书条目 JSON（共 ${Object.keys(draftsMap).length} 项子区补丁）`);
        } else if (act === 'apply-local-geo') {
          persistCurrentDraft();
          const patchPayload = awLassoBuildGeoPatchPayload(draftsMap);
          const envApi = c.opts && c.opts.api && c.opts.api.environment;
          if (envApi && typeof envApi.setLocalGeoPatch === 'function') {
            Promise.resolve(envApi.setLocalGeoPatch({ enabled: true, patch: patchPayload })).then(geo => {
              state.statusMsg = `✓ 已应用至本地有效地理预览（有效大区 ${(geo && geo.regions && geo.regions.length) || REGIONS.length} / 有效子区 ${Object.keys((geo && geo.subRegionById) || SUBREGION_BY_ID).length}）`;
              if (typeof c.renderAll === 'function') c.renderAll(true);
              else renderDock(true);
            }).catch(err => {
              state.statusMsg = `本地有效地理预览应用失败：${(err && err.message) || err}`;
              renderDock(true);
            });
          } else {
            state.statusMsg = '当前环境缺少 environment.setLocalGeoPatch 接口';
            renderDock(true);
          }
        } else if (act === 'toggle-local-geo') {
          const envApi = c.opts && c.opts.api && c.opts.api.environment;
          const curLocal = (envApi && typeof envApi.getLocalGeoPatch === 'function') ? envApi.getLocalGeoPatch() : null;
          const nextEnabled = curLocal ? !curLocal.enabled : true;
          const patchPayload = (curLocal && curLocal.patch) || awLassoBuildGeoPatchPayload(draftsMap);
          if (envApi && typeof envApi.setLocalGeoPatch === 'function') {
            Promise.resolve(envApi.setLocalGeoPatch({ enabled: nextEnabled, patch: patchPayload })).then(() => {
              state.statusMsg = nextEnabled ? '✓ 已恢复本地有效地理叠加预览' : '已暂停本地有效地理叠加预览（草稿仍完整保留）';
              if (typeof c.renderAll === 'function') c.renderAll(true);
              else renderDock(true);
            }).catch(err => {
              state.statusMsg = `切换本地预览状态失败：${(err && err.message) || err}`;
              renderDock(true);
            });
          }
        } else if (act === 'clear-local-geo') {
          const envApi = c.opts && c.opts.api && c.opts.api.environment;
          if (envApi && typeof envApi.setLocalGeoPatch === 'function') {
            Promise.resolve(envApi.setLocalGeoPatch(null)).then(() => {
              state.statusMsg = '已清空本地有效地理预览层（手绘草稿未删除）';
              if (typeof c.renderAll === 'function') c.renderAll(true);
              else renderDock(true);
            }).catch(err => {
              state.statusMsg = `清空本地预览失败：${(err && err.message) || err}`;
              renderDock(true);
            });
          } else {
            state.statusMsg = '当前环境缺少 environment.setLocalGeoPatch 接口';
            renderDock(true);
          }
        } else if (act === 'export-audit') {
          const md = awLassoBuildAuditReportMarkdown(audit);
          copyWithFallback(md, `✓ 已导出全大陆地标归属巡检报告（漏网 ${audit.orphanCount} 处 / 撞车 ${audit.conflictCount} 处）`);
        }
      };
    });
  }

  function renderToolbarBtnHtml() {
    const UI = getUI();
    return `<button type="button" class="aw-btn aw-btn--mini ${UI.lassoOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-dev-lasso" title="开发版：拉线套索划子区捞地标与全陆漏网巡检">划区</button>`;
  }

  function handleToolbarAct(act) {
    const UI = getUI();
    if (act !== 'toggle-dev-lasso') return false;
    if (UI.lassoOpen) closeTool();
    else openTool('lasso', UI.subRegRegionId || UI.selectedRegionId || state.regionId);
    return true;
  }

  function renderSubRegHeadBtnsHtml() {
    return `<button type="button" class="aw-chip" data-aw-sr-dev="audit" title="全大陆漏网/撞车地标巡检">巡检</button><button type="button" class="aw-chip" data-aw-sr-dev="lasso" title="拉线套索划定当前子区边界">圈地</button>`;
  }

  function bindSubRegHeadEvents(pop, targetRid) {
    if (!pop || typeof pop.querySelectorAll !== 'function') return;
    const UI = getUI();
    pop.querySelectorAll('[data-aw-sr-dev]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const mode = btn.getAttribute('data-aw-sr-dev');
        openTool(mode === 'audit' ? 'audit' : 'lasso', targetRid, UI.activeHighlightSubId);
      };
    });
  }

  function unmount(canvas) {
    const UI = getUI();
    const anchor = canvas?.parentElement || UI.lassoDock?.parentElement || UI.lassoHitLayer?.parentElement;
    if (typeof anchor?._awLassoCleanup === 'function') anchor._awLassoCleanup();
    if (typeof boundAnchor?._awLassoCleanup === 'function') boundAnchor._awLassoCleanup();
    if (typeof boundDoc?._awLassoKeyCleanup === 'function') boundDoc._awLassoKeyCleanup();
    boundAnchor = null; boundDoc = null;
    const doc = UI.doc || (typeof document !== 'undefined' ? document : null);
    if (typeof doc?._awLassoKeyCleanup === 'function') doc._awLassoKeyCleanup();
    const dock = UI.lassoDock;
    if (typeof dock?._awDockDblClickCleanup === 'function') dock._awDockDblClickCleanup();
    if (dock) dock.querySelectorAll?.('.aw-subreg-head').forEach(headEl => { if (typeof headEl?._awHeadDragBoundCleanup === 'function') headEl._awHeadDragBoundCleanup(); });
    for (const dispose of dockDragDisposers) { try { dispose(); } catch (e) { /* ignore */ } }
    dockDragDisposers.clear();
    if (UI.dragCleanup) { try { UI.dragCleanup(); } catch (e) { /* ignore */ } UI.dragCleanup = null; }
    const cancelWin = doc?.defaultView || getHost();
    for (const id of scheduledFrames) { try { cancelWin?.cancelAnimationFrame?.(id); } catch (e) { /* ignore */ } }
    scheduledFrames.clear();
    for (const id of scheduledTimeouts) clearTimeout(id);
    scheduledTimeouts.clear();
    state.dragVtxIdx = -1; state.dragSharedPeers = []; state.passiveDown = null; UI.lassoSpaceHeld = false;
    try {
      canvas?.querySelectorAll('#__aw_lasso_hit__').forEach(el => el.remove());
      canvas?.parentElement?.querySelectorAll('#__aw_lasso_hit__, #__aw_lasso_dock__').forEach(el => el.remove());
    } catch (e) { /* ignore */ }
    UI.lassoHitLayer = null;
    UI.lassoDock = null;
  }

  return {
    state,
    getDraftsMap: () => draftsMap,
    getEffectiveSubRegionsList,
    getEffectiveSubRegionsByRegion,
    getDeletedSubRegionsList,
    getEffectivePolygonForSub,
    loadSubRegionIntoState,
    createCustomSubRegion,
    moveActiveSubRegionToRegion,
    deleteActiveSubRegion,
    restoreDeletedSubRegion,
    persistCurrentDraft,
    dragVertexWithSharedLink,
    initAll50VoronoiDrafts,
    openTool,
    closeTool,
    ensureLayers,
    renderDock,
    renderSvgOverlay,
    getHighlightedMarkerNormSet,
    renderToolbarBtnHtml,
    handleToolbarAct,
    renderSubRegHeadBtnsHtml,
    bindSubRegHeadEvents,
    unmount
  };
}

registerAwGeoDevExtension(createMapDevLassoTool);

const auditContinentalMarkers = awLassoAuditContinentalMarkers;
const computeSubRegionLassoDiff = awLassoComputeSubRegionDiff;

module.exports = {
  awLassoFormatPoly4,
  awLassoSimplifyPolygon,
  auditContinentalMarkers,
  awLassoAuditContinentalMarkers,
  computeSubRegionLassoDiff,
  awLassoComputeSubRegionDiff,
  awLassoBuildSingleSubRegionJs,
  awLassoBuildGeoPatchPayload,
  awLassoBuildGeoPatchWorldbookEntry,
  awLassoBuildAuditReportMarkdown,
  createMapDevLassoTool
};
