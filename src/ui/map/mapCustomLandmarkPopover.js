const {
  createMapPrefsBridge
} = require('./mapPrefsBridgeUnit');
const {
  esc,
  num,
  clampUi
} = require('../host/domUtils');
const {
  bindUnifiedResizeGrip
} = require('../host/gestureKit');
const {
  REGIONS,
  REGION_BY_ID,
  SUBREGION_BY_ID
} = require('../../catalog/geoCatalog');

function createMapCustomLandmarkPopoverRenderer(deps) {
  const {
    c, getUI, getOpts, getHost, getMountedDoc, getCachedItems, state,
    getEnvApi, queryEffectiveGeo, queryLocatePoint, queryPreviewLandmark,
    buildDraftPayload, reconcilePinDomNodes, refresh, startPlacement,
    openCreateForCurrentSubRegion, openEdit, closePop, focusLandmarkOnMap,
    updatePopPreviewInPlace, buildImportPreviewSummary,
    AW_LM_KINDS, AW_LM_KIND_BY_ID, AW_LM_ICON_GLYPHS, awLmIconKey, awLmEstimateNoteTokens, awLmCornerGripHtml, awLmCreateDefaultDraft
  } = deps;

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
      getCachedItems().forEach(lm => {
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
            <div class="aw-note-muted" style="font-size:calc(10px * var(--aw-font-scale, 1))">原绑定子区 ${esc(lm.subRegionId)} · (${Number(lm.nx).toFixed(3)}, ${Number(lm.ny).toFixed(3)})</div>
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
              <span style="display:inline-flex;align-items:center;gap:4px">${glyph}<b>${esc(lm.name)}</b> ${permTag}</span>
              <button type="button" class="aw-chip" data-aw-lm-book-edit="${esc(lm.id)}">编辑</button>
            </div>
            <div class="aw-note-muted" style="font-size:calc(10px * var(--aw-font-scale, 1))">${esc((sr && sr.name) || lm.subRegionId)} · (${Number(lm.nx).toFixed(3)}, ${Number(lm.ny).toFixed(3)})${lm.notes ? ` · ${esc(lm.notes)}` : ''}</div>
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
            ? `<div class="aw-lore-sec" data-aw-lm-import-preview="1" style="padding:5px 8px;font-size:calc(10.5px * var(--aw-font-scale, 1));border-color:rgba(22,163,74,0.45)">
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
          <textarea class="aw-map-field" data-aw-lm-import-ta="1" placeholder="粘贴导出的 astaria.landmarks.v1 JSON…" style="min-height:68px;font-family:Consolas,monospace;font-size:calc(10px * var(--aw-font-scale, 1))">${esc(state.importText)}</textarea>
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
        ${state.statusMsg ? `<div class="aw-note-muted" data-aw-lm-status="1" style="font-size:calc(10px * var(--aw-font-scale, 1))">${esc(state.statusMsg)}</div>` : ''}
        ${importBoxHtml}
        <div style="display:flex;flex-direction:column;gap:5px;max-height:310px;overflow-y:auto" data-aw-lm-book-list="1">${listContent}</div>
        ${state.exportText ? `<textarea class="aw-map-field" data-aw-lm-export-ta="1" readonly style="min-height:74px;font-family:Consolas,monospace;font-size:calc(10px * var(--aw-font-scale, 1))">${esc(state.exportText)}</textarea>` : ''}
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
            <label style="font-size:calc(10px * var(--aw-font-scale, 1));font-weight:700">地标名称 (1..24字)*</label>
            <input type="text" class="aw-map-field" maxlength="24" placeholder="如：灰苇哨所营地" value="${esc(d.name)}" data-aw-lm-inp="name">
          </div>
          <div>
            <label style="font-size:calc(10px * var(--aw-font-scale, 1));font-weight:700">简称/别名 (最多4个，顿号分隔)</label>
            <input type="text" class="aw-map-field" placeholder="如：灰苇营地、芦苇哨所" value="${esc(d.aliasesText)}" data-aw-lm-inp="aliases">
          </div>
        </div>
        <div>
          <label style="font-size:calc(10px * var(--aw-font-scale, 1));font-weight:700">驻点类型 (7选1)</label>
          <div class="aw-chip-row" style="margin-top:2px">${kindChipsHtml}</div>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap">
            <span style="font-size:calc(10.5px * var(--aw-font-scale, 1));font-weight:700" data-aw-lm-coord-text="1">坐标 (${Number(d.nx).toFixed(4)}, ${Number(d.ny).toFixed(4)}) · 归属：${esc((reg && reg.shortName) || d.regionId || '未知')} · ${esc((sr && sr.name) || d.subRegionId || '未定')}</span>
            ${d.id ? `<button type="button" class="aw-chip ${isDraggingPin ? 'aw-chip--on' : ''}" data-aw-lm-act="toggle-drag-pin">${isDraggingPin ? '✓ 拖动图钉中 (点此结束)' : '微调位置'}</button>` : ''}
          </div>
          ${isUnresolved ? `<div class="aw-tag-pill aw-tag-pill--warn" data-aw-lm-unresolved="1">归属失效，需重选（原绑定子区 ${esc(d.subRegionId)} 已移除）</div>` : ''}
          ${isRedirected ? `<div class="aw-tag-pill">↪ 原绑定子区已迁移，已自动跟随至 ${esc((sr && sr.name) || d.subRegionId)}</div>` : ''}
          <div class="aw-chip-row">
            <button type="button" class="aw-chip ${d.geoMode !== 'manual' ? 'aw-chip--on' : ''}" data-aw-lm-geomode="auto">自动坐标归属</button>
            <button type="button" class="aw-chip ${d.geoMode === 'manual' ? 'aw-chip--on' : ''}" data-aw-lm-geomode="manual">手动指定子区</button>
          </div>
          ${d.geoMode === 'manual' ? `<select class="aw-map-field" data-aw-lm-manual-sub="1"><option value="">-- 请选择有效归属子区 --</option>${manualSelectOpts}</select>` : ''}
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
            <input type="number" class="aw-map-field" min="${d.safetyMode === 'delta' ? -30 : 5}" max="${d.safetyMode === 'delta' ? 35 : 95}" step="1" value="${d.safetyValue}" data-aw-lm-safety-val="1" style="width:62px">
          </div>` : ''}
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:calc(10.5px * var(--aw-font-scale, 1));cursor:pointer">
            <input type="checkbox" data-aw-lm-chk="sanctuary" ${d.sanctuary || d.kind === 'sanctuary' ? 'checked' : ''} ${d.kind === 'sanctuary' ? 'disabled' : ''}>
            <span>赋予魔法结界庇护（安全度锁 100 · 魔物池 0%）</span>
          </label>
        </div>
        <div class="aw-lore-sec" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="aw-lore-lbl">一句话驻点环境注记（上限 45 字）</span>
            <span class="aw-note-muted" data-aw-lm-note-count="1" style="font-size:calc(10px * var(--aw-font-scale, 1))">${noteChars}/45 字 · 约 ${estTokens} Tokens</span>
          </div>
          <input type="text" class="aw-map-field" maxlength="45" placeholder="如：高坡木栅与驱虫篝火，夜间可避沼瘴" value="${esc(d.notes)}" data-aw-lm-inp="notes">
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:calc(10.5px * var(--aw-font-scale, 1));cursor:pointer">
            <input type="checkbox" data-aw-lm-chk="pinToPrompt" ${d.pinToPrompt !== false ? 'checked' : ''}>
            <span>身处此地时注入正文背景（不在场时 0 Token）</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:calc(10.5px * var(--aw-font-scale, 1));cursor:pointer">
            <input type="checkbox" data-aw-lm-chk="pinnedPermanent" ${d.pinnedPermanent ? 'checked' : ''}>
            <span>设为跨楼层常驻地标（删楼/回退不消失）</span>
          </label>
        </div>
        ${state.errorMsg ? `<div class="aw-tag-pill aw-tag-pill--warn" data-aw-lm-error="1" style="color:#b91c1c">${esc(state.errorMsg)}</div>` : ''}
        ${state.statusMsg ? `<div class="aw-note-muted" data-aw-lm-status="1" style="font-size:calc(10px * var(--aw-font-scale, 1))">${esc(state.statusMsg)}</div>` : ''}
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-lm-act="save">保存地标</button>
          <button type="button" class="aw-btn aw-btn--mini" data-aw-lm-act="set-here">设为当前所在地</button>
          ${deleteBtnHtml}
          <button type="button" class="aw-chip" style="margin-left:auto" data-aw-lm-act="open-book">地标簿 (${getCachedItems().length})</button>
        </div>
      </div>`;
    }

    const html = `<div class="aw-subreg-head">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${state.mode === 'edit' ? 'aw-chip--on' : ''}" data-aw-lm-tab="edit">${state.draft.id ? `编辑驻点 (${esc(state.draft.name || state.draft.id)})` : '新建地图驻点'}</button>
        <button type="button" class="aw-chip ${state.mode === 'book' ? 'aw-chip--on' : ''}" data-aw-lm-tab="book">地标簿 (${getCachedItems().length})</button>
      </div>
      <button type="button" class="aw-close-btn" data-aw-lm-close="1">×</button>
    </div>
    ${bodyHtml}
    ${awLmCornerGripHtml('landmark', '自由拖角调整宽高 · 双击还原默认')}`;

    const doc = UI.doc || getMountedDoc() || pop.ownerDocument;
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
    if (grip) {
      bindUnifiedResizeGrip(grip, pop, {
        doc: UI.doc, host: getHost(), dragCleanupTarget: UI, anchorPosition: UI.hudPos && UI.hudPos.landmark,
        minW: 280, minH: 300,
        getSize: () => ({ width: num(UI.landmarkWidth, 348), height: num(UI.landmarkHeight, 490) }),
        setSize: size => {
          UI.landmarkWidth = size.width;
          UI.landmarkHeight = size.height;
          pop.style.setProperty('--aw-window-width', `${size.width}px`);
          pop.style.setProperty('--aw-window-height', `${size.height}px`);
        },
        resetW: 348, resetH: 490,
        onCommit: () => createMapPrefsBridge(c).savePrefs()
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
        const lm = getCachedItems().find(x => x.id === id);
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
            state.statusMsg = `✓ 已导出本存档全部 ${getCachedItems().length} 处有效自建地标 JSON`;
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


  return renderPop;
}

module.exports = {
  createMapCustomLandmarkPopoverRenderer
};
