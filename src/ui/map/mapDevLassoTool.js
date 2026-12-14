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
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../catalog/geoCatalog');

const {
  AW_LASSO_BASE_REGIONS,
  AW_LASSO_BASE_REG_BY_ID,
  AW_LASSO_BASE_SUB_BY_ID,
  awLassoCornerGripHtml,
  awLassoFormatPoly4,
  awLassoClonePoly,
  awLassoSimplifyPolygon,
  awLassoCollectAllEffectiveSubRegions,
  awLassoAuditContinentalMarkers,
  awLassoComputeSubRegionDiff,
  awLassoBuildSingleSubRegionJs,
  awLassoBuildGeoPatchPayload,
  awLassoBuildGeoPatchWorldbookEntry,
  awLassoBuildAuditReportMarkdown
} = require('./mapDevLassoGeometry');
const { createMapDevLassoDockAndSvg } = require('./mapDevLassoDock');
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

  const { persistUiPrefs, applyDockPosition, renderHandlesSvg, renderSvgOverlay, renderDock } = createMapDevLassoDockAndSvg({
    c, getUI, getHost, getDraftsMap: () => draftsMap, state, dockDragDisposers,
    toCanvasPx, getVoronoiById, getEffectiveSubRegionsList, getEffectiveSubRegionsByRegion,
    getDeletedSubRegionsList, getEffectivePolygonForSub, getActiveBaseSubRegion,
    buildDefaultCustomQuad, flushPendingEditsIfDirty, loadSubRegionIntoState,
    computeCurrentDiff, persistCurrentDraft, createCustomSubRegion,
    moveActiveSubRegionToRegion, deleteActiveSubRegion, restoreDeletedSubRegion,
    initAll50VoronoiDrafts, syncHitLayerInteractivity, closeTool,
    refreshOverlayAndFade: (...a) => refreshOverlayAndFade(...a),
    syncDiagBarInPlace: (...a) => syncDiagBarInPlace(...a),
    copyWithFallback: (...a) => copyWithFallback(...a),
    saveDraftsToStorage
  });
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
  auditContinentalMarkers,
  computeSubRegionLassoDiff,
  createMapDevLassoTool
};
