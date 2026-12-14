const { renderResizeGripHtml } = require('../host/gestureKit');
const { awGeoPointInPolygon, awGeoComputeVoronoiCells, awGeoDoesMarkerMatchKeyword, awGeoMatchSubRegionMarkers } = require('./mapSubRegionHighlight');
const { REGIONS, REGION_BY_ID } = require('../../catalog/geoCatalog');

const AW_LASSO_BASE_REGIONS = REGIONS;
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


module.exports = {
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
};
