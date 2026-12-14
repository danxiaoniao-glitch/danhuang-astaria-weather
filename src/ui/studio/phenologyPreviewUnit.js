const { esc } = require('../host/domUtils');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  studioClampNum,
  studioRenderImagePreviewHtml,
  studioInspectEntry,
  studioRenderRawAndDiagnosticsHtml,
  studioMountDiagnosticsDom,
  studioFocusRawLine,
  studioBindRawEditorAndDiagnostics,
  renderStudioExportedJsonBlock,
  xsmRuleDtoMerge
} = require('./studioShared');

function phenologyPreviewCreateRenderer({ getUI, getOpts, adapter }) {
  const { slots: PHENOLOGY_AUTHORING_SLOTS, slotMax: PHENOLOGY_AUTHORING_SLOT_MAX } = adapter;
  function renderPreview(previewEl, form, onlyDynamic) {
    const pf = form || adapter.ensureDraft();
    if (!previewEl) return;
    const UI = getUI();
    const opts = getOpts();
    if (!UI.devPhenoSimSlots) {
      UI.devPhenoSimSlots = { heat: 52, cold: 30, drought: 25, mana: 55, imbalance: 20 };
    }
    if (UI.devPhenoSimSafety === undefined) {
      const snapS = adapter.resolveSnapshotDefaultSafety();
      if (snapS !== undefined) UI.devPhenoSimSafety = snapS;
    }
    const slots = UI.devPhenoSimSlots;
    const hasExplicitSimSafety = UI.devPhenoSimSafety !== undefined && UI.devPhenoSimSafety !== null && Number.isFinite(Number(UI.devPhenoSimSafety));
    const evalOpt = hasExplicitSimSafety
      ? { slots, safety: studioClampNum(UI.devPhenoSimSafety, 0, 100, 75) }
      : { slots };
    const payload = adapter.buildPayload(pf, true);
    const preview = opts.api?.authoring?.previewEntry
      ? opts.api.authoring.previewEntry('phenology', payload)
      : { title: payload.comment, content: payload.content || '', diagnostics: pf._sourceDiagnostics || [], canSave: true };

    let live = null;
    if (opts.api?.authoring?.evaluateDraftLive) {
      try { live = opts.api.authoring.evaluateDraftLive('phenology', payload, evalOpt); } catch (e) { live = null; }
    }
    const simSafety = hasExplicitSimSafety
      ? studioClampNum(UI.devPhenoSimSafety, 0, 100, 75)
      : (live && live.safetyGate && live.safetyGate.value != null && Number.isFinite(Number(live.safetyGate.value))
        ? Math.max(0, Math.min(100, Math.round(Number(live.safetyGate.value))))
        : 75);

    const reqSlots = new Set(((live && live.requirements) || []).map(r => r.slot));
    const gaugeDims = PHENOLOGY_AUTHORING_SLOTS.map(([id, label]) => {
      const rawV = studioClampNum(slots[id], 0, PHENOLOGY_AUTHORING_SLOT_MAX, 0);
      return {
        id,
        label,
        value: rawV,
        threshold: 88,
        focused: reqSlots.has(id),
        color: rawV >= 88 ? '#b91c1c' : (rawV >= 45 ? '#d97706' : '#2f6f4e'),
        trend: rawV >= 88 ? '积压爆发' : (rawV >= 45 ? '趋势渐浓' : '低平稳定')
      };
    });

    const gaugesHtml = renderNDimViewHtml({
      renderer: 'vertical-gauges',
      theme: UI.codexTheme || 'journal',
      panelAttrs: 'data-aw-dev-live-radar="phenology"',
      title: '◎ 现象五槽蓄压推演（0~44 低平稳定 · 45~87 趋势渐浓 · 88+ 积压爆发）',
      dimensions: gaugeDims,
      cue: (live && live.cue) || ''
    });

    const isActive = Boolean(live && live.active);
    const reqsHtml = ((live && live.requirements) || []).map(req => {
      const slotName = (PHENOLOGY_AUTHORING_SLOTS.find(x => x[0] === req.slot) || [req.slot, req.slot])[1];
      const maxStr = (req.max === Infinity || req.max >= PHENOLOGY_AUTHORING_SLOT_MAX)
        ? (req.max === PHENOLOGY_AUTHORING_SLOT_MAX ? String(PHENOLOGY_AUTHORING_SLOT_MAX) : `${PHENOLOGY_AUTHORING_SLOT_MAX}+`)
        : String(req.max);
      return `<span class="aw-lore-chip" style="color:${req.met ? '#2f6f4e' : '#b45309'}">${req.met ? '✓' : '✕'} ${esc(slotName)} ${req.value} ∈ [${req.min}..${maxStr})</span>`;
    }).join('');

    const sg = live && live.safetyGate;
    const ruleErr = (live && live.ruleError) || '';
    let safetyGateHtml = '';
    if (sg) {
      const hasBound = sg.min != null || sg.max != null;
      const boundText = (sg.min != null && sg.max != null)
        ? `[${sg.min}..${sg.max}]`
        : (sg.min != null ? `≥ ${sg.min}` : (sg.max != null ? `≤ ${sg.max}` : '不限'));
      const curSVal = Number.isFinite(Number(sg.value)) ? Math.round(Number(sg.value)) : simSafety;
      safetyGateHtml = `<span class="aw-lore-chip" data-aw-dev-pheno-safety-gate="${sg.met ? '1' : '0'}" style="color:${sg.met ? '#2f6f4e' : '#b91c1c'}">${sg.met ? '✓' : '✕'} 安全度 ${curSVal} ${hasBound ? `（要求 ${esc(boundText)}）` : '（不限）'}</span>`;
    }
    const ruleErrorHtml = ruleErr
      ? `<div class="aw-tag-pill aw-tag-pill--warn" data-aw-dev-pheno-rule-error="1" style="margin-bottom:5px;color:#b91c1c">规则校验错误：${esc(ruleErr)}</div>`
      : '';

    const previewDiags = (preview && Array.isArray(preview.diagnostics))
      ? preview.diagnostics
      : ((live && Array.isArray(live.diagnostics) && live.diagnostics.length) ? live.diagnostics : (pf._sourceDiagnostics || []));
    const canSave = preview && typeof preview.canSave === 'boolean'
      ? preview.canSave
      : !previewDiags.some(d => d && d.severity === 'error');
    const rawContent = preview.content != null ? preview.content : (payload.content || '');
    const entryTitle = preview.title || payload.comment;

    const topHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <b style="font-size:12px">现象五槽实时激活沙盘</b>
        <span class="aw-dev-active-badge ${isActive ? 'is-active' : ''}" data-aw-dev-pheno-active="${isActive ? '1' : '0'}">${isActive ? '✓ 当前槽位下已亮起激活' : '○ 当前槽位未达触发门槛'}</span>
      </div>
      ${gaugesHtml}
    `;

    const bottomHtml = `
      ${studioRenderImagePreviewHtml(pf.imageUrl)}
      ${live ? `<div class="aw-lore-sec" style="border-style:solid;padding:7px 9px;font-size:calc(11px * var(--aw-font-scale, 1));margin-bottom:8px">
        ${ruleErrorHtml}
        <div class="aw-chip-row" style="margin-bottom:5px">${reqsHtml}${safetyGateHtml}</div>
        <div class="aw-note-muted">基础权重：<b>${esc(String(live.baseWeight ?? ''))}</b> ｜ 产出标签：<b>${esc((live.worldTags || []).join(', '))}</b> ｜ 环境契合：<b>${live.siteMatches ? '✓ 满足' : '✕ 未满'}</b></div>
        <div style="margin-top:4px;white-space:pre-wrap"><b>提示词预览：</b>${esc(live.cue || '')}</div>
      </div>` : ''}
      ${studioRenderRawAndDiagnosticsHtml(entryTitle, rawContent, 'phenology', getOpts().api)}
      ${renderStudioExportedJsonBlock(UI)}
    `;

    const bindBottomDiagnosticsAndEditor = () => {
      studioBindRawEditorAndDiagnostics({
        previewEl,
        formDiv: previewEl.parentElement,
        form: pf,
        domain: 'phenology',
        diagnostics: previewDiags,
        canSave,
        onRawChange: (nextRaw, rawEditorEl) => {
          const reInspected = studioInspectEntry('phenology', { name: pf.name, comment: entryTitle, content: nextRaw }, opts);
          if (reInspected) {
            pf._baselineExplicitRule = xsmRuleDtoMerge(reInspected.explicitRule || {});
            pf._sourceFormat = reInspected.sourceFormat || 'plain';
            pf._sources = reInspected.sources || {};
            pf._sourceDiagnostics = reInspected.diagnostics || [];
          }
          const rawDiv = previewEl.querySelector('[data-aw-dev-raw="1"]');
          const nextPayload = adapter.buildPayload(pf, true);
          const nextPreview = opts.api?.authoring?.previewEntry
            ? opts.api.authoring.previewEntry('phenology', nextPayload)
            : { content: nextRaw, diagnostics: reInspected?.diagnostics || [], canSave: !(reInspected?.diagnostics || []).some(d => d.severity === 'error') };
          if (rawDiv) rawDiv.textContent = nextPreview.content || nextRaw;
          const diagBox = previewEl.querySelector('[data-aw-dev-diagnostics="1"]');
          if (diagBox) {
            studioMountDiagnosticsDom(diagBox, nextPreview.diagnostics || [], ln => studioFocusRawLine(previewEl, ln));
          }
          pf._lastDiagnostics = nextPreview.diagnostics || [];
          pf._lastCanSave = nextPreview.canSave !== false;
          if (rawEditorEl && typeof rawEditorEl.focus === 'function') rawEditorEl.focus();
        }
      });
    };

    const topZone = onlyDynamic && previewEl.querySelector ? previewEl.querySelector('[data-aw-dev-pheno-top="1"]') : null;
    const bottomZone = onlyDynamic && previewEl.querySelector ? previewEl.querySelector('[data-aw-dev-pheno-bottom="1"]') : null;
    if (topZone && bottomZone) {
      topZone.innerHTML = topHtml;
      bottomZone.innerHTML = bottomHtml;
      bindBottomDiagnosticsAndEditor();
      return;
    }

    const simSlidersHtml = PHENOLOGY_AUTHORING_SLOTS.map(([id, label]) => {
      const v = studioClampNum(slots[id], 0, PHENOLOGY_AUTHORING_SLOT_MAX, 0);
      return `<div class="aw-dev-sim-row">
        <span>${esc(label)}</span>
        <input type="range" class="aw-slider" min="0" max="${PHENOLOGY_AUTHORING_SLOT_MAX}" value="${v}" data-aw-dev-sim-slot="${id}">
        <b class="aw-dev-sim-val" data-aw-dev-sim-val="${id}">${v}</b>
      </div>`;
    }).join('');

    previewEl.innerHTML = `
      <div data-aw-dev-pheno-top="1">${topHtml}</div>
      <div class="aw-dev-sim-box">
        <div class="aw-sec-label" style="margin-bottom:2px">模拟调节五槽蓄压值（0..155）与当地动态安全度（0..100）</div>
        ${simSlidersHtml}
        <div class="aw-dev-sim-row" style="margin-top:4px;padding-top:4px;border-top:1px dashed rgba(139,115,85,0.28)" data-aw-dev-sim-safety-row="1">
          <span>安全度</span>
          <input type="range" class="aw-slider" min="0" max="100" value="${simSafety}" data-aw-dev-sim-safety="1">
          <input type="number" class="aw-dev-range-num" min="0" max="100" step="1" value="${simSafety}" data-aw-dev-sim-safety-num="1" aria-label="模拟安全度">
        </div>
      </div>
      <div data-aw-dev-pheno-bottom="1">${bottomHtml}</div>
    `;

    bindBottomDiagnosticsAndEditor();

    previewEl.querySelectorAll('[data-aw-dev-sim-slot]').forEach(inp => {
      inp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = inp.getAttribute('data-aw-dev-sim-slot');
        if (k) {
          const nextV = studioClampNum(inp.value, 0, PHENOLOGY_AUTHORING_SLOT_MAX, 0);
          UI.devPhenoSimSlots[k] = nextV;
          const valEl = previewEl.querySelector(`[data-aw-dev-sim-val="${k}"]`);
          if (valEl) valEl.textContent = String(nextV);
          renderPreview(previewEl, pf, true);
        }
      };
    });

    const simSafetyRange = previewEl.querySelector('[data-aw-dev-sim-safety="1"]');
    const simSafetyNum = previewEl.querySelector('[data-aw-dev-sim-safety-num="1"]');
    const syncSimSafety = (rawVal, srcCtrl) => {
      const nextS = studioClampNum(rawVal, 0, 100, 75);
      UI.devPhenoSimSafety = nextS;
      if (simSafetyRange && simSafetyRange !== srcCtrl) simSafetyRange.value = String(nextS);
      if (simSafetyNum && simSafetyNum !== srcCtrl) simSafetyNum.value = String(nextS);
      renderPreview(previewEl, pf, true);
    };
    if (simSafetyRange) {
      const onSRange = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); syncSimSafety(simSafetyRange.value, simSafetyRange); };
      simSafetyRange.oninput = onSRange;
      simSafetyRange.onchange = onSRange;
    }
    if (simSafetyNum) {
      const onSNum = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); syncSimSafety(simSafetyNum.value, simSafetyNum); };
      simSafetyNum.oninput = onSNum;
      simSafetyNum.onchange = onSNum;
    }
  }

  return { renderPreview };
}

module.exports = { phenologyPreviewCreateRenderer };
