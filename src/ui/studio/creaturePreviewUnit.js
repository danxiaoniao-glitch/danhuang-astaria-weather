const { esc } = require('../host/domUtils');
const { CREATURE_RARITIES, CREATURE_RARITY_ALIASES } = require('../../catalog/creatureEcologyCatalog');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  studioInspectEntry,
  studioRenderRawAndDiagnosticsHtml,
  studioMountDiagnosticsDom,
  studioFocusRawLine,
  studioBindRawEditorAndDiagnostics,
  renderStudioExportedJsonBlock,
  xsmRuleDtoMerge
} = require('./studioShared');

function creaturePreviewMaskValue(val, placeholder, masked) {
  return masked ? `<span class="aw-dev-masked">${esc(placeholder || '???（首遇未解锁）')}</span>` : esc(val || '（未填）');
}

function creaturePreviewRenderRadar(UI, opts, payload) {
  if (!opts.api?.authoring?.evaluateDraftLive) return { html: '', diagnostics: [] };
  try {
    const live = opts.api.authoring.evaluateDraftLive('creature', payload);
    const liveDiags = live && Array.isArray(live.diagnostics) ? live.diagnostics : [];
    const r = live && live.radar;
    if (!r || !r.axes) return { html: '', diagnostics: liveDiags };
    const dims = [
      { label: '生境安全', current: r.axes.safety?.current ?? 50, min: r.axes.safety?.min ?? 0, max: r.axes.safety?.max ?? 100, ok: r.axes.safety?.ok !== false },
      { label: '魔力浓度', current: r.axes.mana?.current ?? 50, min: r.axes.mana?.min ?? 0, max: r.axes.mana?.max ?? 100, ok: r.axes.mana?.ok !== false },
      { label: '气候剧烈', current: r.axes.intensity?.current ?? 50, min: r.axes.intensity?.min ?? 0, max: r.axes.intensity?.max ?? 100, ok: r.axes.intensity?.ok !== false }
    ];
    return {
      html: renderNDimViewHtml({
        renderer: 'polygon-radar',
        theme: UI.codexTheme || 'journal',
        panelAttrs: 'data-aw-dev-live-radar="creature"',
        vertexOrder: [0, 2, 1],
        formula: `生态契合 ${r.fit}% · 池权重 ${Number(r.weight || 0).toFixed(2)}（${(r.environment && r.environment.regionName) || '当前区域'}）`,
        dimensions: dims,
        gates: r.gates || [],
        colorGates: true,
        tips: r.tips || []
      }),
      diagnostics: liveDiags
    };
  } catch (e) {
    return { html: `<div class="aw-note-muted">生态雷达推演失败：${esc(e && e.message)}</div>`, diagnostics: [] };
  }
}

function creaturePreviewRender(previewEl, form, UI, opts, buildPayload, renderAgain) {
  const cf = form;
  if (!previewEl) return;
  const payload = buildPayload(cf, true, opts);
  const preview = opts.api?.authoring?.previewEntry
    ? opts.api.authoring.previewEntry('creature', payload)
    : { title: payload.comment, content: payload.content, diagnostics: cf._sourceDiagnostics || [], canSave: true };
  const masked = Boolean(UI.devCreatureMaskPreview);
  const radar = creaturePreviewRenderRadar(UI, opts, payload);
  const previewDiags = (preview && Array.isArray(preview.diagnostics))
    ? preview.diagnostics
    : (radar.diagnostics.length ? radar.diagnostics : (cf._sourceDiagnostics || []));
  const canSave = preview && typeof preview.canSave === 'boolean'
    ? preview.canSave
    : !previewDiags.some(d => d && d.severity === 'error');
  const rawContent = preview.content != null ? preview.content : payload.content;
  const entryTitle = preview.title || payload.comment;

  const cleanImg = String(cf.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
  const imgHtml = /^https?:\/\/[^\s"'<>]+$/i.test(cleanImg)
    ? (masked
      ? `<div class="aw-codex-img-wrap aw-codex-img-wrap--creature aw-codex-img-wrap--silhouette" style="margin-top:6px"><img class="aw-codex-img aw-codex-img--contain aw-codex-img--silhouette" src="${esc(cleanImg)}" alt="" aria-hidden="true" loading="lazy"><div class="aw-note-muted" style="text-align:center;padding:3px 6px">首遇遮罩态 · 尚未收录轮廓剪影</div></div>`
      : `<div class="aw-codex-img-wrap aw-codex-img-wrap--creature" style="margin-top:6px"><img class="aw-codex-img aw-codex-img--contain" src="${esc(cleanImg)}" alt="${esc(cf.name || '魔物配图')}" loading="lazy"></div>`)
    : '';
  const abHtml = (cf.abilities || []).filter(a => a && (a.name || a.desc)).map((a, i) =>
    masked
      ? `<li><span class="aw-dev-masked">ability_${i}: ???</span></li>`
      : `<li><b>${esc(a.name || `能力${i + 1}`)}</b>：${esc(a.desc || '')}</li>`
  ).join('');
  const drHtml = (cf.drops || []).filter(d => d && (d.name || d.desc)).map((d, i) =>
    masked
      ? `<li><span class="aw-dev-masked">drop_${i}: ???</span></li>`
      : `<li><b>${esc(d.name || `材料${i + 1}`)}</b>：${esc(d.desc || '')}</li>`
  ).join('');
  const normalizeRarity = opts?.api?.authoring?.normalizeCreatureRarity;
  const rarityLabel = String(cf.rarity || '').trim();
  const fallbackRarity = CREATURE_RARITIES.includes(rarityLabel) ? rarityLabel : (CREATURE_RARITY_ALIASES[rarityLabel] || cf.rarity);
  const rarity = (typeof normalizeRarity === 'function' && typeof cf.rarity === 'string'
    ? normalizeRarity(cf.rarity)
    : fallbackRarity) || cf.rarity || '偶见';

  previewEl.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
      <b style="font-size:12px">魔物生态沙盘与双态图鉴预览</b>
      <button type="button" class="aw-chip ${masked ? 'aw-chip--on' : ''}" data-aw-dev-c-mask-toggle="1">${masked ? '首遇近距遮罩态（点此切全解锁）' : '全解锁态（点此预览首遇遮罩）'}</button>
    </div>
    ${radar.html}
    <div class="aw-lore-sec aw-codex-reader--${esc(UI.codexTheme || 'journal')}" style="border-style:solid">
      <div class="aw-card-title"><span>${esc(cf.name || '未命名魔物')}</span><span class="aw-tag-pill">${esc(cf.category)}</span><span class="aw-tag-pill">${esc(cf.lifeLevel)}</span><span class="aw-tag-pill" data-aw-rarity-tier="${esc(rarity)}">${esc(rarity)}</span></div>
      ${imgHtml}
      <div class="aw-dev-preview-kv">
        <div><b>外形：</b>${esc(cf.fields['外形'] || '（未填）')}</div>
        <div><b>体型：</b>${esc(cf.fields['体型'] || '（未填）')} (${esc(cf.sizeClass)})</div>
        <div><b>栖息地：</b>${esc(cf.fields['栖息地'] || '（按大区与地貌自动拼合）')}</div>
        <div><b>核心定义：</b>${creaturePreviewMaskValue(cf.fields['核心定义'], '', masked)}</div>
        <div><b>生命本质：</b>${creaturePreviewMaskValue(cf.fields['生命本质'], '', masked)}</div>
        <div><b>生态与习性：</b>${creaturePreviewMaskValue(cf.fields['生态与习性'], '', masked)}</div>
        <div><b>驯养与用途：</b>${creaturePreviewMaskValue(cf.fields['驯养与用途'], '', masked)}</div>
        ${abHtml ? `<div><b>能力：</b><ul class="aw-dev-mini-ul">${abHtml}</ul></div>` : ''}
        ${drHtml ? `<div><b>材料价值：</b><ul class="aw-dev-mini-ul">${drHtml}</ul></div>` : ''}
      </div>
    </div>
    ${studioRenderRawAndDiagnosticsHtml(entryTitle, rawContent, 'creature', opts.api)}
    ${renderStudioExportedJsonBlock(UI)}
  `;

  const img = previewEl.querySelector('.aw-codex-img');
  if (img) img.onerror = () => { if (img.parentElement) img.parentElement.style.display = 'none'; };
  const maskBtn = previewEl.querySelector('[data-aw-dev-c-mask-toggle="1"]');
  if (maskBtn) {
    maskBtn.onclick = ev => {
      ev.stopPropagation();
      UI.devCreatureMaskPreview = !UI.devCreatureMaskPreview;
      renderAgain();
    };
  }

  studioBindRawEditorAndDiagnostics({
    previewEl,
    formDiv: previewEl.parentElement,
    form: cf,
    domain: 'creature',
    diagnostics: previewDiags,
    canSave,
    onRawChange: (nextRaw, rawEditorEl) => {
      const reInspected = studioInspectEntry('creature', { name: cf.name, comment: entryTitle, content: nextRaw }, opts);
      if (reInspected) {
        cf._baselineExplicitRule = xsmRuleDtoMerge(reInspected.explicitRule || {});
        cf._sourceFormat = reInspected.sourceFormat || 'plain';
        cf._sources = reInspected.sources || {};
        cf._sourceDiagnostics = reInspected.diagnostics || [];
      }
      const rawDiv = previewEl.querySelector('[data-aw-dev-raw="1"]');
      const nextPayload = buildPayload(cf, true, opts);
      const nextPreview = opts.api?.authoring?.previewEntry
        ? opts.api.authoring.previewEntry('creature', nextPayload)
        : { content: nextRaw, diagnostics: reInspected?.diagnostics || [], canSave: !(reInspected?.diagnostics || []).some(d => d.severity === 'error') };
      if (rawDiv) rawDiv.textContent = nextPreview.content || nextRaw;
      const diagBox = previewEl.querySelector('[data-aw-dev-diagnostics="1"]');
      if (diagBox) studioMountDiagnosticsDom(diagBox, nextPreview.diagnostics || [], ln => studioFocusRawLine(previewEl, ln));
      cf._lastDiagnostics = nextPreview.diagnostics || [];
      cf._lastCanSave = nextPreview.canSave !== false;
      if (rawEditorEl && typeof rawEditorEl.focus === 'function') rawEditorEl.focus();
    }
  });
}

module.exports = { creaturePreviewRender };
