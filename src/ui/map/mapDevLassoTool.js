// Dev-Edition-Only Continental Marker Attribution Audit & Interactive Polygon Lasso SubRegion Tool.
// Compiled ONLY into ORDER_DEV; zero bytes in Player Edition bundle.

const { esc, num, getUiStorage } = require('../host/domUtils');
const { clientToCanvasPx, canvasPxToNorm } = require('../host/docBridge');
const { bindCornerResizeGrip } = require('../host/gestureKit');

function awLassoCornerGripHtml(target, title, footCls) {
  const cls = footCls || 'aw-pop-foot';
  return `<div class="${cls}"><div class="aw-resize-grip" data-aw-resize="${esc(target)}" title="${esc(title || '自由拖角调整宽高 · 双击还原默认')}">↙</div><span class="aw-pop-foot-hint">拖角缩放 · 双击还原</span></div>`;
}
const {
  AW_GEO_DRAFT_STORAGE_KEY,
  registerAwGeoDevExtension,
  awGeoPointInPolygon,
  awGeoDoesMarkerMatchKeyword,
  awGeoMatchSubRegionMarkers,
  awGeoLoadDraftsMap
} = require('./mapSubRegionHighlight');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../regions');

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

function awLassoCollectAllEffectiveSubRegions(regionsList, draftsMap) {
  const regs = Array.isArray(regionsList) && regionsList.length ? regionsList : REGIONS;
  const drafts = (draftsMap && typeof draftsMap === 'object') ? draftsMap : {};
  const list = [];
  const seenIds = new Set();

  regs.forEach(reg => {
    const rId = reg.id || '';
    const rName = reg.shortName || reg.name || rId;
    (reg.subRegions || []).forEach(sr => {
      const d = drafts[sr.id];
      seenIds.add(sr.id);
      list.push(Object.assign({}, sr, {
        regionId: sr.regionId || rId,
        regionName: rName,
        name: (d && d.name) || sr.name,
        keywords: (d && Array.isArray(d.keywords)) ? d.keywords : (sr.keywords || []),
        polygon: (d && Array.isArray(d.polygon) && d.polygon.length >= 3) ? d.polygon : sr.polygon
      }));
    });
  });

  Object.values(drafts).forEach(d => {
    if (!d || !d.id || seenIds.has(d.id)) return;
    const parentReg = REGION_BY_ID[d.regionId] || regs[0] || {};
    list.push({
      id: d.id,
      name: d.name || d.id,
      regionId: d.regionId || parentReg.id || '',
      regionName: parentReg.shortName || parentReg.name || d.regionId || '',
      axisDelta: d.axisDelta || { temp: 0, moist: 0, magic: 0 },
      tags: Array.isArray(d.tags) ? d.tags : [],
      keywords: Array.isArray(d.keywords) ? d.keywords : [],
      polygon: Array.isArray(d.polygon) ? d.polygon : undefined,
      notes: d.notes || ''
    });
  });

  return list;
}

function awLassoAuditContinentalMarkers(markers, regionsOrSubRegions, draftsMap) {
  const markerList = Array.isArray(markers) ? markers : [];
  let subRegions = [];
  if (Array.isArray(regionsOrSubRegions) && regionsOrSubRegions.length > 0) {
    if (regionsOrSubRegions[0] && Array.isArray(regionsOrSubRegions[0].subRegions)) {
      subRegions = awLassoCollectAllEffectiveSubRegions(regionsOrSubRegions, draftsMap);
    } else {
      subRegions = regionsOrSubRegions.map(sr => {
        const d = draftsMap && draftsMap[sr.id];
        return Object.assign({}, sr, d || {});
      });
    }
  } else {
    subRegions = awLassoCollectAllEffectiveSubRegions(REGIONS, draftsMap);
  }

  const items = [];
  const orphans = [];
  const conflicts = [];
  const okList = [];

  markerList.forEach(m => {
    if (!m || m.nx == null || m.ny == null) return;
    const hitSubs = [];
    for (const sr of subRegions) {
      const hasPoly = Array.isArray(sr.polygon) && sr.polygon.length >= 3;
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
  const hasPoly = poly4.length >= 3;
  const markers = Array.isArray(allMarkers) ? allMarkers : [];
  const otherSubs = (Array.isArray(allSubRegions) && allSubRegions.length
    ? allSubRegions
    : awLassoCollectAllEffectiveSubRegions(REGIONS, null)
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
      if (awGeoPointInPolygon([m.nx, m.ny], poly4, 1.5e-4)) {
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
    // Before polygon is closed, show current keyword-matched markers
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

function awLassoBuildAuditReportMarkdown(audit) {
  const lines = [
    `# 全大陆地图地标归属巡检报告`,
    `- 总地标数：**${audit.total}** ｜ 🟢 唯一正常：**${audit.okCount}** ｜ 🔴 漏网地标：**${audit.orphanCount}** ｜ 🟠 重叠撞车：**${audit.conflictCount}**`,
    ''
  ];
  if (audit.orphans.length) {
    lines.push(`## 🔴 漏网地标（0 子区显式命中 · 共 ${audit.orphans.length} 处）`);
    audit.orphans.forEach(r => {
      lines.push(`- **${r.name}** (${r.group || '无分组'}) · \`(${r.nx.toFixed(4)}, ${r.ny.toFixed(4)})\``);
    });
    lines.push('');
  }
  if (audit.conflicts.length) {
    lines.push(`## 🟠 重叠撞车地标（≥2 子区同时命中 · 共 ${audit.conflicts.length} 处）`);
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

  let draftsMap = awGeoLoadDraftsMap(getUiStorage(getHost()));
  const state = {
    tab: 'lasso', // 'lasso' | 'audit'
    auditOnlyIssues: true,
    selectedAuditMarkerName: '',
    regionId: REGIONS[0] ? REGIONS[0].id : 'nosgard',
    subRegionId: (REGIONS[0] && REGIONS[0].subRegions && REGIONS[0].subRegions[0]) ? REGIONS[0].subRegions[0].id : 'nosgard_whiteport',
    isNewSubDraft: false,
    editId: '',
    editName: '',
    vertices: [],
    closed: false,
    hoverNorm: null,
    dragVtxIdx: -1,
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

  function getActiveBaseSubRegion() {
    const reg = REGION_BY_ID[state.regionId] || REGIONS[0];
    if (state.isNewSubDraft) {
      const draftId = state.editId || `${reg.id}_new_sub`;
      const existingDraft = draftsMap[draftId];
      return Object.assign({
        id: draftId,
        name: state.editName || '新建子区',
        regionId: reg.id,
        axisDelta: { temp: 0, moist: 0, magic: 0 },
        tags: [],
        keywords: [],
        notes: ''
      }, existingDraft || {});
    }
    const base = SUBREGION_BY_ID[state.subRegionId] || (reg.subRegions && reg.subRegions[0]);
    if (!base) return null;
    const saved = draftsMap[base.id];
    return Object.assign({}, base, { regionId: reg.id }, saved || {});
  }

  function loadSubRegionIntoState(regionId, subRegionId, isNew) {
    const reg = REGION_BY_ID[regionId] || REGIONS[0];
    state.regionId = reg.id;
    state.isNewSubDraft = Boolean(isNew);
    if (isNew) {
      const nextIdx = (reg.subRegions ? reg.subRegions.length : 0) + 1;
      state.subRegionId = '__new__';
      state.editId = `${reg.id}_sub_${nextIdx}`;
      state.editName = `${reg.shortName}新子区${nextIdx}`;
      state.vertices = [];
      state.closed = false;
      state.excludedMarkers = [];
      state.excludedTextKeywords = [];
      state.extraTextKeywords = [];
      return;
    }
    const targetSr = (reg.subRegions || []).find(s => s.id === subRegionId) || (reg.subRegions && reg.subRegions[0]);
    if (!targetSr) return;
    state.subRegionId = targetSr.id;
    const saved = draftsMap[targetSr.id];
    state.editId = targetSr.id;
    state.editName = (saved && saved.name) || targetSr.name;
    const poly = (saved && Array.isArray(saved.polygon) && saved.polygon.length >= 3)
      ? saved.polygon
      : (Array.isArray(targetSr.polygon) && targetSr.polygon.length >= 3 ? targetSr.polygon : []);
    state.vertices = poly.map(pt => [Number(pt[0]), Number(pt[1])]);
    state.closed = state.vertices.length >= 3;
    state.excludedMarkers = (saved && Array.isArray(saved.excludedMarkers)) ? saved.excludedMarkers.slice() : [];
    state.excludedTextKeywords = (saved && Array.isArray(saved.excludedTextKeywords)) ? saved.excludedTextKeywords.slice() : [];
    state.extraTextKeywords = (saved && Array.isArray(saved.extraTextKeywords)) ? saved.extraTextKeywords.slice() : [];
  }

  // Initialize default selection
  loadSubRegionIntoState(state.regionId, state.subRegionId, false);

  function computeCurrentDiff() {
    const UI = getUI();
    const baseSr = getActiveBaseSubRegion();
    if (!baseSr) return null;
    const origSr = SUBREGION_BY_ID[baseSr.id] || baseSr;
    const allSubs = awLassoCollectAllEffectiveSubRegions(REGIONS, draftsMap);
    const poly = state.closed && state.vertices.length >= 3 ? state.vertices : [];
    return awLassoComputeSubRegionDiff(origSr, poly, UI.mapMarkers || [], allSubs, {
      excludedMarkers: state.excludedMarkers,
      excludedTextKeywords: state.excludedTextKeywords,
      extraTextKeywords: state.extraTextKeywords
    });
  }

  function persistCurrentDraft() {
    const baseSr = getActiveBaseSubRegion();
    if (!baseSr) return;
    const id = String(state.editId || baseSr.id).trim();
    if (!id) return;
    const diff = computeCurrentDiff();
    draftsMap[id] = {
      id,
      name: String(state.editName || baseSr.name || id).trim(),
      regionId: state.regionId,
      axisDelta: baseSr.axisDelta || { temp: 0, moist: 0, magic: 0 },
      tags: Array.isArray(baseSr.tags) ? baseSr.tags : [],
      keywords: diff ? diff.nextKeywords : (baseSr.keywords || []),
      polygon: (state.closed && state.vertices.length >= 3) ? awLassoFormatPoly4(state.vertices) : undefined,
      excludedMarkers: state.excludedMarkers.slice(),
      excludedTextKeywords: state.excludedTextKeywords.slice(),
      extraTextKeywords: state.extraTextKeywords.slice(),
      notes: baseSr.notes || ''
    };
    saveDraftsToStorage();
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
    if (!UI.lassoOpen || !UI.lassoMode) {
      hit.style.display = 'none';
      hit.style.pointerEvents = 'none';
      return;
    }
    hit.style.display = 'block';
    const isPanning = Boolean(UI.lassoPanMode || UI.lassoSpaceHeld);
    hit.style.pointerEvents = isPanning ? 'none' : 'auto';
    hit.style.cursor = isPanning ? 'grab' : 'crosshair';
  }

  function openTool(modeTab, regionId, subRegionId) {
    const UI = getUI();
    if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels('lasso');
    UI.lassoOpen = true;
    state.tab = modeTab === 'audit' ? 'audit' : 'lasso';
    if (regionId && REGION_BY_ID[regionId]) {
      const targetSub = subRegionId || (REGION_BY_ID[regionId].subRegions[0] && REGION_BY_ID[regionId].subRegions[0].id);
      loadSubRegionIntoState(regionId, targetSub, false);
    }
    syncModeFlags();
    syncHitLayerInteractivity();
    if (typeof c.renderAll === 'function') c.renderAll(true);
  }

  function closeTool() {
    const UI = getUI();
    UI.lassoOpen = false;
    UI.lassoMode = false;
    UI.geoAuditMode = false;
    UI.lassoPanMode = false;
    UI.lassoSpaceHeld = false;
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
      const audit = awLassoAuditContinentalMarkers(markers, REGIONS, draftsMap);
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

  function renderSvgOverlay(svg) {
    const UI = getUI();
    if (!svg) return;
    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];

    if (UI.geoAuditMode) {
      const audit = awLassoAuditContinentalMarkers(markers, REGIONS, draftsMap);
      const parts = [];
      audit.items.forEach(item => {
        if (state.auditOnlyIssues && item.status === 'ok') return;
        const [px, py] = toCanvasPx(item.nx, item.ny);
        const isSel = state.selectedAuditMarkerName && state.selectedAuditMarkerName === item.name;
        if (item.status === 'orphan') {
          parts.push(
            `<circle class="aw-geo-audit-pin aw-geo-audit-pin--orphan" data-aw-audit-pin="${esc(item.name)}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isSel ? 12 : 8}" fill="rgba(239, 68, 68, 0.25)" stroke="#dc2626" stroke-width="2"/>`
          );
        } else if (item.status === 'conflict') {
          parts.push(
            `<circle class="aw-geo-audit-pin aw-geo-audit-pin--conflict" data-aw-audit-pin="${esc(item.name)}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isSel ? 12 : 9}" fill="rgba(249, 115, 22, 0.24)" stroke="#ea580c" stroke-width="2" stroke-dasharray="3,2"/>`
          );
        } else {
          parts.push(
            `<circle class="aw-geo-audit-pin aw-geo-audit-pin--ok" data-aw-audit-pin="${esc(item.name)}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="rgba(22, 163, 74, 0.30)" stroke="#16a34a" stroke-width="1.3"/>`
          );
        }
      });
      svg.innerHTML = parts.join('');
      return;
    }

    // Lasso polygon mode
    const parts = [];
    const vertsPx = state.vertices.map(([nx, ny]) => toCanvasPx(nx, ny));
    const previewPolyNorm = (!state.closed && state.vertices.length >= 2 && state.hoverNorm)
      ? state.vertices.concat([state.hoverNorm])
      : (state.vertices.length >= 3 ? state.vertices : null);

    if (previewPolyNorm && previewPolyNorm.length >= 3) {
      const polyPtsPx = previewPolyNorm.map(([nx, ny]) => toCanvasPx(nx, ny));
      const d = polyPtsPx.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ') + ' Z';
      parts.push(
        `<path class="aw-lasso-poly" data-aw-lasso-poly="${state.closed ? 'closed' : 'preview'}" d="${d}" fill="rgba(245, 158, 11, 0.18)" stroke="#d97706" stroke-width="2" stroke-linejoin="round"${state.closed ? '' : ' stroke-dasharray="6,4"'}/>`
      );
      markers.forEach(m => {
        if (awGeoPointInPolygon([m.nx, m.ny], previewPolyNorm, 1.5e-4)) {
          const [mx, my] = toCanvasPx(m.nx, m.ny);
          parts.push(
            `<circle class="aw-geo-pin-halo" data-aw-lasso-captured="${esc(m.name)}" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="7.5" fill="rgba(34, 197, 94, 0.25)" stroke="#16a34a" stroke-width="1.8"/>`
          );
        }
      });
    } else if (vertsPx.length >= 1) {
      const linePts = state.hoverNorm ? vertsPx.concat([toCanvasPx(state.hoverNorm[0], state.hoverNorm[1])]) : vertsPx;
      if (linePts.length >= 2) {
        const d = linePts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
        parts.push(`<path class="aw-lasso-rubber" d="${d}" fill="none" stroke="#d97706" stroke-width="1.8" stroke-dasharray="5,4"/>`);
      }
    }

    // Midpoint insertion handles when closed or >= 2 vertices
    if (vertsPx.length >= 2) {
      const edgeCount = state.closed ? vertsPx.length : vertsPx.length - 1;
      for (let i = 0; i < edgeCount; i++) {
        const [x1, y1] = vertsPx[i];
        const [x2, y2] = vertsPx[(i + 1) % vertsPx.length];
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        parts.push(
          `<circle class="aw-lasso-mid-handle" data-lasso-mid="${i}" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4" fill="rgba(255, 250, 240, 0.85)" stroke="#b45309" stroke-width="1.2"/>`
        );
      }
    }

    // Vertex handles
    vertsPx.forEach(([vx, vy], idx) => {
      const isFirst = idx === 0 && !state.closed && vertsPx.length >= 3;
      parts.push(
        `<circle class="aw-lasso-vtx-handle${isFirst ? ' aw-lasso-vtx-handle--start' : ''}" data-lasso-vtx="${idx}" cx="${vx.toFixed(1)}" cy="${vy.toFixed(1)}" r="${isFirst ? 7 : 5.2}" fill="#fffaf0" stroke="${isFirst ? '#16a34a' : '#b45309'}" stroke-width="2"/>`
      );
    });

    svg.innerHTML = parts.join('');
  }

  function findNearestVertexOrMidpoint(px, py) {
    const vertsPx = state.vertices.map(([nx, ny]) => toCanvasPx(nx, ny));
    for (let i = 0; i < vertsPx.length; i++) {
      if (Math.hypot(px - vertsPx[i][0], py - vertsPx[i][1]) <= 11) {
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
        if (Math.hypot(px - mx, py - my) <= 9) {
          return { type: 'mid', index: i };
        }
      }
    }
    return null;
  }

  function ensureLayers(canvas, anchor, doc) {
    const UI = getUI();
    if (!canvas || !anchor || !doc) return;

    if (!UI.lassoHitLayer || UI.lassoHitLayer.parentElement !== canvas) {
      const hit = doc.createElement('div');
      hit.id = '__aw_lasso_hit__';
      hit.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:8912;display:none;pointer-events:none;user-select:none';

      const syncTransformFirst = () => {
        if (typeof c.syncNow === 'function') c.syncNow();
      };

      const onPointerDown = ev => {
        if (!UI.lassoOpen || !UI.lassoMode || UI.lassoPanMode || UI.lassoSpaceHeld) return;
        if (ev.stopPropagation) ev.stopPropagation();
        if (ev.button === 2) {
          if (ev.preventDefault) ev.preventDefault();
          if (!state.closed && state.vertices.length >= 3) {
            state.closed = true;
            state.hoverNorm = null;
            persistCurrentDraft();
            refreshOverlayAndFade();
            renderDock(true);
          }
          return;
        }
        syncTransformFirst();
        const pxPy = clientToCanvasPx(UI, ev.clientX, ev.clientY);
        if (!pxPy) return;
        const normPt = canvasPxToNorm(UI, pxPy[0], pxPy[1], MAP_IMG_W, MAP_IMG_H);
        if (!normPt) return;

        const hitTarget = findNearestVertexOrMidpoint(pxPy[0], pxPy[1]);
        if (hitTarget && hitTarget.type === 'vtx') {
          if (hitTarget.index === 0 && !state.closed && state.vertices.length >= 3) {
            state.closed = true;
            state.hoverNorm = null;
            persistCurrentDraft();
            refreshOverlayAndFade();
            renderDock(true);
            return;
          }
          state.dragVtxIdx = hitTarget.index;
          return;
        }
        if (hitTarget && hitTarget.type === 'mid') {
          const insertIdx = hitTarget.index + 1;
          state.vertices.splice(insertIdx, 0, normPt);
          state.dragVtxIdx = insertIdx;
          if (state.closed) persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
          return;
        }

        if (state.closed) return;
        state.vertices.push(normPt);
        refreshOverlayAndFade();
        renderDock(true);
      };

      const onPointerMove = ev => {
        if (!UI.lassoOpen || !UI.lassoMode) return;
        const pxPy = clientToCanvasPx(UI, ev.clientX, ev.clientY);
        if (!pxPy) return;
        const normPt = canvasPxToNorm(UI, pxPy[0], pxPy[1], MAP_IMG_W, MAP_IMG_H);
        if (!normPt) return;

        if (state.dragVtxIdx >= 0 && state.dragVtxIdx < state.vertices.length) {
          if (ev.stopPropagation) ev.stopPropagation();
          state.vertices[state.dragVtxIdx] = normPt;
          refreshOverlayAndFade();
          return;
        }
        if (!state.closed && state.vertices.length >= 1) {
          state.hoverNorm = normPt;
          refreshOverlayAndFade();
        }
      };

      const onPointerUp = ev => {
        if (state.dragVtxIdx >= 0) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          state.dragVtxIdx = -1;
          if (state.closed) persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
        }
      };

      hit.addEventListener('mousedown', onPointerDown, false);
      hit.addEventListener('mousemove', onPointerMove, false);
      hit.addEventListener('mouseup', onPointerUp, false);
      hit.addEventListener('click', ev => { if (UI.lassoMode && !UI.lassoPanMode && !UI.lassoSpaceHeld) ev.stopPropagation(); }, false);
      hit.addEventListener('dblclick', ev => {
        if (!UI.lassoMode || UI.lassoPanMode || UI.lassoSpaceHeld) return;
        ev.stopPropagation();
        if (ev.preventDefault) ev.preventDefault();
        if (!state.closed && state.vertices.length >= 3) {
          state.closed = true;
          state.hoverNorm = null;
          persistCurrentDraft();
          refreshOverlayAndFade();
          renderDock(true);
        }
      }, false);
      hit.addEventListener('contextmenu', ev => {
        if (!UI.lassoMode || UI.lassoPanMode || UI.lassoSpaceHeld) return;
        ev.stopPropagation();
        if (ev.preventDefault) ev.preventDefault();
      }, false);

      canvas.appendChild(hit);
      UI.lassoHitLayer = hit;
    }

    if (!UI.lassoDock || UI.lassoDock.parentElement !== anchor) {
      const dock = doc.createElement('div');
      dock.id = '__aw_lasso_dock__';
      dock.className = 'aw-corner-pop aw-geo-dev-dock';
      dock.style.display = 'none';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        dock.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(dock);
      UI.lassoDock = dock;
    }

    if (!doc._awLassoKeyBound && typeof doc.addEventListener === 'function') {
      doc._awLassoKeyBound = true;
      doc.addEventListener('keydown', ev => {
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
      });
      doc.addEventListener('keyup', ev => {
        if (ev.code === 'Space' && UI.lassoSpaceHeld) {
          UI.lassoSpaceHeld = false;
          syncHitLayerInteractivity();
        }
      });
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
    if (dock.style && typeof dock.style.setProperty === 'function') {
      dock.style.setProperty('--aw-font-scale', String(UI.fontScale || 1));
      dock.style.setProperty('--aw-window-width', `${num(UI.lassoWidth, 376)}px`);
      dock.style.setProperty('--aw-window-height', `${num(UI.lassoHeight, 520)}px`);
    }

    const markers = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const audit = awLassoAuditContinentalMarkers(markers, REGIONS, draftsMap);
    const reg = REGION_BY_ID[state.regionId] || REGIONS[0];
    const baseSr = getActiveBaseSubRegion();
    const diff = computeCurrentDiff();

    let bodyHtml = '';
    if (state.tab === 'audit') {
      const list = state.auditOnlyIssues ? audit.orphans.concat(audit.conflicts) : audit.items;
      const rowsHtml = list.length
        ? list.map(r => {
          const badge = r.status === 'orphan'
            ? '<span class="aw-tag-pill aw-tag-pill--warn">🔴 漏网 (0命中)</span>'
            : (r.status === 'conflict'
              ? `<span class="aw-tag-pill aw-tag-pill--warn">🟠 撞车 (${r.matchedSubIds.length})</span>`
              : `<span class="aw-tag-pill">🟢 ${esc(r.matchedSubNames[0] || '')}</span>`);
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
        : '<div class="aw-note-muted" style="padding:10px">🎉 当前筛选下无漏网或撞车异常地标！</div>';

      bodyHtml = `<div class="aw-subreg-list" style="padding:8px 10px;display:flex;flex-direction:column;gap:6px">
        <div class="aw-lore-meta" style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
          <span>总地标 <b>${audit.total}</b> ｜ 🟢 正常 <b>${audit.okCount}</b> ｜ 🔴 漏网 <b>${audit.orphanCount}</b> ｜ 🟠 撞车 <b>${audit.conflictCount}</b></span>
          <button type="button" class="aw-chip ${state.auditOnlyIssues ? 'aw-chip--on' : ''}" data-aw-lasso-act="toggle-audit-filter">${state.auditOnlyIssues ? '仅看异常 (漏网+撞车)' : '显示全部地标'}</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;max-height:290px;overflow-y:auto">${rowsHtml}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="export-audit">🩺 导出全陆巡检报告</button>
        </div>
        ${state.exportText ? `<textarea class="aw-dev-ta" data-aw-lasso-export-out="1" readonly style="min-height:84px;font-family:Consolas,monospace;font-size:10px">${esc(state.exportText)}</textarea>` : ''}
      </div>`;
    } else {
      const regOpts = REGIONS.map(r => `<option value="${esc(r.id)}" ${r.id === state.regionId ? 'selected' : ''}>${esc(r.shortName)} (${r.subRegions.length}子区)</option>`).join('');
      const subOpts = (reg.subRegions || []).map(s => `<option value="${esc(s.id)}" ${!state.isNewSubDraft && s.id === state.subRegionId ? 'selected' : ''}>${esc(s.name)} (${esc(s.id)})</option>`).join('') +
        `<option value="__new__" ${state.isNewSubDraft ? 'selected' : ''}>＋ 新建/拆分子区草稿</option>`;

      const insideListHtml = (diff && diff.insideMarkers.length)
        ? diff.insideMarkers.map(item => {
          const badge = item.wasInCurrent
            ? '<span class="aw-tag-pill">✓ 原有</span>'
            : (item.previousOwners.length
              ? `<span class="aw-tag-pill aw-tag-pill--warn">⇄ 原属：${esc(item.previousOwners.map(o => o.name).join('/'))}</span>`
              : '<span class="aw-tag-pill">🆕 新增</span>');
          return `<label style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:10.5px;cursor:pointer">
            <span><input type="checkbox" data-aw-lasso-in-chk="${esc(item.key)}" ${item.checked ? 'checked' : ''}> <b>${esc(item.name)}</b> <span class="aw-note-muted">(${item.nx.toFixed(3)},${item.ny.toFixed(3)})</span></span>
            ${badge}
          </label>`;
        }).join('')
        : '<div class="aw-note-muted" style="font-size:10px">在地图左键依次点击落点围出多边形，圈内地标将自动捞入此处</div>';

      const evictedListHtml = (diff && diff.outsideEvictedMarkers.length)
        ? diff.outsideEvictedMarkers.map(item =>
          `<div style="font-size:10.5px;color:#b91c1c">🎯 圈外异地地标：<b>${esc(item.name)}</b> (${item.nx.toFixed(3)},${item.ny.toFixed(3)}) · 导出时自动移出</div>`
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

      bodyHtml = `<div class="aw-subreg-list" style="padding:8px 10px;display:flex;flex-direction:column;gap:6px">
        <div style="display:grid;grid-template-columns:1fr 1.25fr;gap:5px">
          <select class="aw-dev-sel" data-aw-lasso-reg="1">${regOpts}</select>
          <select class="aw-dev-sel" data-aw-lasso-sub="1">${subOpts}</select>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px">
          <input type="text" class="aw-dev-inp" placeholder="子区 ID" value="${esc(state.editId)}" data-aw-lasso-edit-id="1">
          <input type="text" class="aw-dev-inp" placeholder="子区名称" value="${esc(state.editName)}" data-aw-lasso-edit-name="1">
        </div>
        <div class="aw-chip-row" style="justify-content:space-between">
          <div class="aw-chip-row">
            <button type="button" class="aw-chip ${!UI.lassoPanMode ? 'aw-chip--on' : ''}" data-aw-lasso-act="mode-draw" title="在地图上左键点击落点，双击或点起点闭合">✒ 落点(${state.vertices.length})</button>
            <button type="button" class="aw-chip ${UI.lassoPanMode ? 'aw-chip--on' : ''}" data-aw-lasso-act="mode-pan" title="也可在落点模式下长按键盘 Space 空格键随时拖拽平移地图">✋ 漫游移图</button>
            <button type="button" class="aw-chip" data-aw-lasso-act="close-poly" ${state.vertices.length >= 3 && !state.closed ? '' : 'disabled'}>✓ 闭合</button>
            <button type="button" class="aw-chip" data-aw-lasso-act="undo-vtx" ${state.vertices.length > 0 ? '' : 'disabled'}>↩ 退一点</button>
            <button type="button" class="aw-chip" data-aw-lasso-act="clear-poly" ${state.vertices.length > 0 ? '' : 'disabled'}>🗑 清空</button>
          </div>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px">
          <div class="aw-lore-lbl">① 圈内命中地标 (${diff ? diff.insideMarkers.length : 0} 处 · 默认勾选收入)</div>
          <div style="max-height:110px;overflow-y:auto;display:flex;flex-direction:column;gap:3px">${insideListHtml}</div>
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
          <div class="aw-dev-raw" style="max-height:54px;overflow-y:auto;font-size:9.5px">${esc(polyJsonStr)}</div>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-lasso-act="export-single-js">📋 复制当前子区 JS</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="export-all-json">📦 复制全部已改补丁 JSON (${draftCount})</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lasso-act="export-audit">🩺 导出全陆巡检报告</button>
        </div>
        ${state.statusMsg ? `<div class="aw-note-muted" style="font-size:10px">${esc(state.statusMsg)}</div>` : ''}
        ${state.exportText ? `<textarea class="aw-dev-ta" data-aw-lasso-export-out="1" readonly style="min-height:84px;font-family:Consolas,monospace;font-size:10px">${esc(state.exportText)}</textarea>` : ''}
      </div>`;
    }

    const html = `<div class="aw-subreg-head">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${state.tab === 'lasso' ? 'aw-chip--on' : ''}" data-aw-lasso-tab="lasso">📐 拉线圈地</button>
        <button type="button" class="aw-chip ${state.tab === 'audit' ? 'aw-chip--on' : ''}" data-aw-lasso-tab="audit">🩺 全陆巡检 (🔴${audit.orphanCount}/🟠${audit.conflictCount})</button>
      </div>
      <button type="button" class="aw-close-btn" data-aw-lasso-close="1">×</button>
    </div>
    ${bodyHtml}
    ${awLassoCornerGripHtml('lasso', '自由拖角调整宽高 · 双击还原默认', 'aw-pop-foot')}`;

    if (!force && dock._awLastHtml === html) return;
    dock._awLastHtml = html;
    dock.innerHTML = html;

    const grip = dock.querySelector('[data-aw-resize="lasso"]');
    if (grip && typeof c.makeGripCtx === 'function') {
      bindCornerResizeGrip(c.makeGripCtx(), grip, dock, {
        hudKey: 'lasso',
        wKey: 'lassoWidth',
        hKey: 'lassoHeight',
        heightMode: 'px',
        unit: 'px',
        getW: () => num(UI.lassoWidth, 376),
        setW: v => { UI.lassoWidth = v; },
        getH: () => num(UI.lassoHeight, 520),
        setH: v => { UI.lassoHeight = v; },
        minW: 300, maxW: 620, minH: 320, maxH: 760,
        resetW: 376, resetH: 520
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
        const nextRid = regSel.value;
        const nextReg = REGION_BY_ID[nextRid] || REGIONS[0];
        const firstSub = nextReg.subRegions && nextReg.subRegions[0] ? nextReg.subRegions[0].id : '';
        loadSubRegionIntoState(nextReg.id, firstSub, false);
        refreshOverlayAndFade();
        renderDock(true);
      };
    }

    const subSel = dock.querySelector('[data-aw-lasso-sub]');
    if (subSel) {
      subSel.onchange = ev => {
        ev.stopPropagation();
        const v = subSel.value;
        if (v === '__new__') loadSubRegionIntoState(state.regionId, '__new__', true);
        else loadSubRegionIntoState(state.regionId, v, false);
        refreshOverlayAndFade();
        renderDock(true);
      };
    }

    const editIdInp = dock.querySelector('[data-aw-lasso-edit-id]');
    if (editIdInp) {
      editIdInp.oninput = ev => {
        ev.stopPropagation();
        state.editId = editIdInp.value || '';
      };
    }
    const editNameInp = dock.querySelector('[data-aw-lasso-edit-name]');
    if (editNameInp) {
      editNameInp.oninput = ev => {
        ev.stopPropagation();
        state.editName = editNameInp.value || '';
      };
    }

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
        } else if (act === 'clear-poly') {
          state.vertices = [];
          state.closed = false;
          state.hoverNorm = null;
          const curId = state.editId || state.subRegionId;
          if (curId && draftsMap[curId]) {
            delete draftsMap[curId];
            saveDraftsToStorage();
          }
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
    return `<button type="button" class="aw-chip" data-aw-sr-dev="audit" title="全大陆漏网/撞车地标巡检">🔍 巡检</button><button type="button" class="aw-chip" data-aw-sr-dev="lasso" title="拉线套索划定当前子区边界">📐 圈地</button>`;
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
    try {
      canvas?.querySelectorAll('#__aw_lasso_hit__').forEach(el => el.remove());
      canvas?.parentElement?.querySelectorAll('#__aw_lasso_dock__').forEach(el => el.remove());
    } catch (e) { /* ignore */ }
    UI.lassoHitLayer = null;
    UI.lassoDock = null;
  }

  return {
    state,
    getDraftsMap: () => draftsMap,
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

module.exports = {
  awLassoFormatPoly4,
  awLassoSimplifyPolygon,
  auditContinentalMarkers: awLassoAuditContinentalMarkers,
  awLassoAuditContinentalMarkers,
  computeSubRegionLassoDiff: awLassoComputeSubRegionDiff,
  awLassoComputeSubRegionDiff,
  awLassoBuildSingleSubRegionJs,
  awLassoBuildAuditReportMarkdown,
  createMapDevLassoTool
};
