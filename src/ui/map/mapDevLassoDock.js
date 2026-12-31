const { esc, num, clampUi, saveUiPrefs } = require('../host/domUtils');
const { bindUnifiedResizeGrip, bindPointerDragSession } = require('../host/gestureKit');
const { awGeoGetSubRegionColorStyle, awGeoPointInPolygon, awGeoPolygonCentroid } = require('./mapSubRegionHighlight');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../catalog/geoCatalog');
const { awLassoCornerGripHtml, awLassoClonePoly, awLassoSimplifyPolygon, awLassoAuditContinentalMarkers, awLassoBuildSingleSubRegionJs, awLassoBuildGeoPatchPayload, awLassoBuildGeoPatchWorldbookEntry, awLassoBuildAuditReportMarkdown } = require('./mapDevLassoGeometry');

function createMapDevLassoDockAndSvg(deps) {
  const {
    c, getUI, getHost, getDraftsMap, state, dockDragDisposers,
    toCanvasPx, getVoronoiById, getEffectiveSubRegionsList, getEffectiveSubRegionsByRegion,
    getDeletedSubRegionsList, getEffectivePolygonForSub, getActiveBaseSubRegion,
    buildDefaultCustomQuad, flushPendingEditsIfDirty, loadSubRegionIntoState,
    computeCurrentDiff, persistCurrentDraft, createCustomSubRegion,
    moveActiveSubRegionToRegion, deleteActiveSubRegion, restoreDeletedSubRegion,
    initAll50VoronoiDrafts, syncHitLayerInteractivity, closeTool,
    refreshOverlayAndFade, syncDiagBarInPlace, copyWithFallback,
    saveDraftsToStorage
  } = deps;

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
      const audit = awLassoAuditContinentalMarkers(markers, REGIONS, getDraftsMap(), { useVoronoiMesh: state.auditUseMesh });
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
    const audit = awLassoAuditContinentalMarkers(markers, REGIONS, getDraftsMap(), { useVoronoiMesh: state.auditUseMesh });
    const reg = REGION_BY_ID[state.regionId] || REGIONS[0];
    const baseSr = getActiveBaseSubRegion();
    const diff = computeCurrentDiff();

    // Static placeholder skeleton for diagnostic bar: live cursor (nx, ny) & zoom k update in-place via syncDiagBarInPlace()
    const diagHtml = `<div class="aw-lasso-diag-bar" data-aw-lasso-diag="1" style="padding:4px 10px;font-size:calc(10px * var(--aw-font-scale, 1));border-bottom:1px dashed rgba(139,115,85,0.32);display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;background:rgba(245,158,11,0.06)">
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
            ? `<div class="aw-note-muted" style="font-size:calc(10px * var(--aw-font-scale, 1))">同时命中：${esc(r.matchedSubIds.join(', '))}（${esc(r.matchedSubNames.join(' / '))}）</div>`
            : '';
          return `<div class="aw-subreg-row" data-aw-audit-item="${esc(r.name)}" style="cursor:pointer">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap">
              <b>${esc(r.name)} <span class="aw-note-muted">(${esc(r.group || '无分组')})</span></b>
              ${badge}
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:calc(10px * var(--aw-font-scale, 1))">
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
        ${state.exportText ? `<textarea class="aw-map-field" data-aw-lasso-export-out="1" data-aw-lasso-scroll="export" readonly style="min-height:84px;font-family:Consolas,monospace;font-size:calc(10px * var(--aw-font-scale, 1))">${esc(state.exportText)}</textarea>` : ''}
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
          return `<label style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:calc(10.5px * var(--aw-font-scale, 1));cursor:pointer">
            <span><input type="checkbox" data-aw-lasso-in-chk="${esc(item.key)}" ${item.checked ? 'checked' : ''}> <b>${esc(item.name)}</b> <span class="aw-note-muted">(${item.nx.toFixed(3)},${item.ny.toFixed(3)})</span></span>
            ${badge}
          </label>`;
        }).join('')
        : '<div class="aw-note-muted" style="font-size:calc(10px * var(--aw-font-scale, 1))">在地图拖动顶点微调边界或点 [清空重绘] 逐点围出多边形</div>';

      const evictedListHtml = (diff && diff.outsideEvictedMarkers.length)
        ? diff.outsideEvictedMarkers.map(item =>
          `<div style="font-size:calc(10.5px * var(--aw-font-scale, 1));color:#b91c1c">圈外异地地标：<b>${esc(item.name)}</b> (${item.nx.toFixed(3)},${item.ny.toFixed(3)}) · 导出时自动移出</div>`
        ).join('')
        : '<div class="aw-note-muted" style="font-size:calc(10px * var(--aw-font-scale, 1))">无圈外残留异地地标</div>';

      const nonMarkerListHtml = (diff && diff.nonMarkerKeywords.length)
        ? diff.nonMarkerKeywords.map(item =>
          `<label class="aw-chip ${item.checked ? 'aw-chip--on' : ''}" style="cursor:pointer;display:inline-flex;align-items:center;gap:3px">
            <input type="checkbox" data-aw-lasso-kw-chk="${esc(item.keyword)}" ${item.checked ? 'checked' : ''} style="margin:0">
            <span>${esc(item.keyword)}</span>
          </label>`
        ).join('')
        : '<span class="aw-note-muted" style="font-size:calc(10px * var(--aw-font-scale, 1))">无纯文本海域/泛称词</span>';

      const polyJsonStr = JSON.stringify(diff ? diff.formattedPolygon : []);
      const draftCount = Object.keys(getDraftsMap()).length;
      const isCustomCur = Boolean(baseSr && baseSr.isCustom);

      const deleteActionHtml = state.pendingDeleteConfirm
        ? `<button type="button" class="aw-chip aw-chip--on" data-aw-lasso-act="confirm-delete-sub" style="background:#dc2626;color:#fff;border-color:#b91c1c">再次点击确认删除「${esc(state.editName || state.subRegionId)}」</button>
           <button type="button" class="aw-chip" data-aw-lasso-act="cancel-delete-sub">取消</button>`
        : `<button type="button" class="aw-chip" data-aw-lasso-act="request-delete-sub" style="color:#b91c1c;border-color:rgba(185,28,28,0.35)" title="${isCustomCur ? '彻底移除该自定义新建子区' : '软删除该内置子区（可随时在下方恢复）'}">删除本子区</button>`;

      bodyHtml = `<div class="aw-subreg-list aw-lasso-body" data-aw-lasso-scroll="body" style="padding:8px 10px;display:flex;flex-direction:column;gap:6px">
        <div style="display:grid;grid-template-columns:1fr 1.25fr;gap:5px">
          <select class="aw-map-field" data-aw-lasso-reg="1">${regOpts}</select>
          <select class="aw-map-field" data-aw-lasso-sub="1">${subOpts}</select>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px">
          <input type="text" class="aw-map-field" placeholder="子区 ID" value="${esc(state.editId)}" data-aw-lasso-edit-id="1">
          <input type="text" class="aw-map-field" placeholder="子区名称" value="${esc(state.editName)}" data-aw-lasso-edit-name="1">
        </div>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          <select class="aw-map-field" data-aw-lasso-move-reg="1" style="flex:1;min-width:140px" title="将该子区调整划归到其他大区">${moveRegOpts}</select>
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
            <input type="text" class="aw-map-field" placeholder="补充海域/道路关键词…" value="${esc(state.newTextKeywordInput)}" data-aw-lasso-add-kw-inp="1">
            <button type="button" class="aw-chip" data-aw-lasso-act="add-text-kw">+ 添加</button>
          </div>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:3px">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="aw-lore-lbl">④ 多边形顶点 polygon (${diff ? diff.formattedPolygon.length : 0} 点 · 4位小数)</span>
            <button type="button" class="aw-chip" data-aw-lasso-act="simplify-poly" ${state.vertices.length > 3 ? '' : 'disabled'}>平滑精简顶点</button>
          </div>
          <div class="aw-map-raw" data-aw-lasso-scroll="poly" style="max-height:54px;overflow-y:auto;font-size:calc(9.5px * var(--aw-font-scale, 1))">${esc(polyJsonStr)}</div>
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
        ${state.statusMsg ? `<div class="aw-note-muted" style="font-size:calc(10px * var(--aw-font-scale, 1))">${esc(state.statusMsg)}</div>` : ''}
        ${state.exportText ? `<textarea class="aw-map-field" data-aw-lasso-export-out="1" data-aw-lasso-scroll="export" readonly style="min-height:84px;font-family:Consolas,monospace;font-size:calc(10px * var(--aw-font-scale, 1))">${esc(state.exportText)}</textarea>` : ''}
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
          if (curId && getDraftsMap()[curId]) {
            delete getDraftsMap()[curId];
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
          const jsonStr = JSON.stringify(getDraftsMap(), null, 2);
          copyWithFallback(jsonStr, `✓ 已导出全部 ${Object.keys(getDraftsMap()).length} 个已修改子区补丁 JSON`);
        } else if (act === 'export-wb-geopatch') {
          persistCurrentDraft();
          const entryObj = awLassoBuildGeoPatchWorldbookEntry(getDraftsMap());
          const wbJsonStr = JSON.stringify({ entries: { 0: entryObj } }, null, 2);
          copyWithFallback(wbJsonStr, `✓ 已导出标准 <%# astaria-geo-patch:v1 %> 禁用世界书条目 JSON（共 ${Object.keys(getDraftsMap()).length} 项子区补丁）`);
        } else if (act === 'apply-local-geo') {
          persistCurrentDraft();
          const patchPayload = awLassoBuildGeoPatchPayload(getDraftsMap());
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
          const patchPayload = (curLocal && curLocal.patch) || awLassoBuildGeoPatchPayload(getDraftsMap());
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


  return {
    persistUiPrefs,
    applyDockPosition,
    renderHandlesSvg,
    renderSvgOverlay,
    renderDock
  };
}

module.exports = {
  createMapDevLassoDockAndSvg
};
