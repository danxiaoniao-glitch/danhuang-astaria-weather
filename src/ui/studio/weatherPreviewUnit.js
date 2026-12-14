const { esc } = require('../host/domUtils');
const { formatLoreSections } = require('../units/loreArticleUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  STUDIO_CODEX_THEMES, studioInspectEntry, studioRenderRawAndDiagnosticsHtml,
  studioMountDiagnosticsDom, studioFocusRawLine, studioBindRawEditorAndDiagnostics,
  studioBuildEntryTitle,
  renderStudioExportedJsonBlock, resolveStudioGeoRevision, xsmRuleDtoMerge
} = require('./studioShared');
const { renderWeatherIcon } = require('../../icons');
const { REGIONS } = require('../../catalog/geoCatalog');

function weatherPreviewRenderLive(UI, f, opts, buildWeatherStudioContent) {
  let liveHtml = '';
  let liveDiags = [];
  if (!opts.api?.authoring?.evaluateDraftLive) return { liveHtml, liveDiags };
  try {
    const cleanName = String(f.name || '').trim();
    const cat = opts.api?.domains?.getCatalog?.('weather');
    const effectiveEvalName = (cleanName && cat?.byName?.[cleanName]) ? cleanName : '__aw_draft_eval__';
    const catTag = f.tier === 'disaster' ? '灾厄' : '天气';
    const evalComment = studioBuildEntryTitle({
      sourceEntry: f.sourceEntry,
      rawEntry: f.rawEntry,
      fallbackTitle: f.comment,
      hydratedName: f._hydratedSnapshot ? f._hydratedSnapshot.name : '',
      entryPrefix: `[DLC][${catTag}]`,
      allowedPrefixes: catTag === '灾厄' ? ['[DLC][灾厄]'] : ['[DLC][天气]', '[DLC][气象]'],
      strictCategory: true,
      name: effectiveEvalName,
      placeholder: effectiveEvalName
    });
    const evalForm = Object.assign({}, f, { name: effectiveEvalName, comment: evalComment });
    if (!f.sourceContent && typeof f._rawOverrideContent !== 'string') evalForm.content = buildWeatherStudioContent(evalForm);
    const evalSig = JSON.stringify([
      effectiveEvalName, f.tier, f.allRegions, f.regionIds, f.subRegionIds, f.monthsText, f.periodId, f.weatherPremise, f.rule,
      f.ruleFormat, f.dirtyPaths, f.sourceContent, f.content,
      UI.snapshot?.seed, UI.snapshot?.location?.raw, UI.snapshot?.time?.totalSlots, cat?.all?.length, resolveStudioGeoRevision(opts)
    ]);
    if (!UI._devWeatherLiveCache || UI._devWeatherLiveCache.sig !== evalSig) {
      UI._devWeatherLiveCache = { sig: evalSig, res: opts.api.authoring.evaluateDraftLive('weather', evalForm) };
    }
    const live = UI._devWeatherLiveCache.res;
    if (live && Array.isArray(live.diagnostics)) liveDiags = live.diagnostics;
    if (live && live.axes) {
      const ax = live.axes;
      const formulaTxt = live.inCandidatePool
        ? `当前触发率 ${live.probPct}% · 三维契合 ${live.syncPct}%（${live.regionName} · 并发 ${live.poolCount} 项）`
        : `当前触发率 0%（${live.regionName} · ${live.baseLabel || '实时天象'} · 契合 ${live.syncPct}%）`;
      const radarHtml = renderNDimViewHtml({
        renderer: 'polygon-radar', theme: UI.codexTheme || 'journal',
        panelAttrs: 'data-aw-dev-live-radar="weather"', formula: formulaTxt,
        dimensions: [ax.temp, ax.moist, ax.magic].filter(Boolean), gates: live.gates || [], colorGates: true, tips: live.tips || []
      });
      const hmRows = Array.isArray(live.heatmap) ? live.heatmap : [];
      let hmHtml = '';
      if (hmRows.length) {
        const cellsHtml = hmRows.map(row => {
          const regObj = REGIONS.find(r => r.id === row.regionId);
          const regName = (regObj && regObj.shortName) || row.regionId;
          const cols = (row.seasons || [0, 0, 0, 0]).map((pct, sIdx) => {
            const n = Number(pct) || 0;
            const alpha = n > 0 ? Math.min(0.85, 0.16 + n / 55) : 0.04;
            const cls = n >= 20 ? 'aw-hm-cell aw-hm-cell--hi' : (n > 0 ? 'aw-hm-cell aw-hm-cell--mid' : 'aw-hm-cell');
            return `<span class="${cls}" style="--aw-hm-a:${alpha.toFixed(2)}" title="${esc(regName)} ${['春', '夏', '秋', '冬'][sIdx]}: ${n}%">${n > 0 ? `${n}%` : '·'}</span>`;
          }).join('');
          return `<div class="aw-hm-row"><span class="aw-hm-reg">${esc(regName)}</span>${cols}</div>`;
        }).join('');
        hmHtml = `<div class="aw-dev-heatmap" data-aw-dev-heatmap="15x4">
          <div class="aw-sec-label">全大陆 13 大区 × 四季出率热力矩阵</div>
          <div class="aw-hm-head"><span>大区</span><span>春</span><span>夏</span><span>秋</span><span>冬</span></div>
          <div class="aw-hm-grid">${cellsHtml}</div>
        </div>`;
      }
      liveHtml = `${radarHtml}${hmHtml}`;
    }
  } catch (e) {
    liveHtml = `<div class="aw-note-muted">实时雷达推演暂不可用：${esc(e && e.message)}</div>`;
  }
  return { liveHtml, liveDiags };
}

function createWeatherPreviewUnit(deps) {
  const { getUI, getOpts, getAuthoringMeta, isDevEditionAvailable, syncWeatherFormRule, buildWeatherStudioContent } = deps;

  function renderPreview(previewEl, form) {
    const f = form || getUI().devForm;
    if (!previewEl || !isDevEditionAvailable()) return;
    const UI = getUI();
    const opts = getOpts();
    const { DEV_TIER_META: tierMeta, buildAuthoringGuideText: getGuideText } = getAuthoringMeta();
    syncWeatherFormRule(f);
    const preview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry('weather', f) : null;
    const rawContent = preview ? preview.content : buildWeatherStudioContent(f);
    const meta = tierMeta[f.tier] || tierMeta.region;
    const entryTitle = (preview && preview.title) || f.comment || `[DLC][${meta.cat}][${f.name || '未命名天象'}]`;
    const themeCls = `aw-codex-reader--${UI.codexTheme || 'journal'}`;
    const { liveHtml, liveDiags } = weatherPreviewRenderLive(UI, f, opts, buildWeatherStudioContent);
    const previewDiags = preview && Array.isArray(preview.diagnostics) ? preview.diagnostics : (liveDiags.length ? liveDiags : (f._sourceDiagnostics || []));
    const canSave = preview && typeof preview.canSave === 'boolean' ? preview.canSave : !previewDiags.some(d => d && d.severity === 'error');
    let html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
      <b style="font-size:12px">实时图鉴预览（${esc(STUDIO_CODEX_THEMES.find(x => x[0] === UI.codexTheme)?.[1] || '手札')}）</b>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-dev="copy-raw">复制条目文本</button>
        <button type="button" class="aw-chip" data-aw-dev="copy-guide">复制二创格式规范</button>
      </div>
    </div>`;
    html += liveHtml;
    const cleanPreviewImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    const previewImgHtml = /^https?:\/\/[^\s"'<>]+$/i.test(cleanPreviewImg)
      ? `<div class="aw-codex-img-wrap" style="margin-top:6px"><img class="aw-codex-img" src="${esc(cleanPreviewImg)}" alt="${esc(f.name || '配图预览')}" loading="lazy"></div>` : '';
    html += `<div class="aw-lore-sec ${themeCls}" style="border-style:solid">
      <div class="aw-card-title">${renderWeatherIcon(f.icon === 'auto' ? 'celestial' : f.icon, UI.iconMode, 16)}<span>${esc(f.name || '未命名天象')}</span><span class="aw-tag-pill">${esc(meta.label)}</span></div>
      ${previewImgHtml}
      ${formatLoreSections(rawContent, f.name, f.summary, UI.codexTheme, 'weather')}
    </div>`;
    html += studioRenderRawAndDiagnosticsHtml(entryTitle, rawContent, 'weather', getOpts().api);
    html += renderStudioExportedJsonBlock(UI);
    previewEl.innerHTML = html;
    const prevImg = previewEl.querySelector('.aw-codex-img');
    if (prevImg) prevImg.onerror = () => { if (prevImg.parentElement) prevImg.parentElement.style.display = 'none'; };
    const updateStatusEl = msg => {
      f.statusMsg = msg;
      const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
      if (stEl) stEl.textContent = msg;
    };
    studioBindRawEditorAndDiagnostics({
      previewEl, formDiv: previewEl.parentElement, form: f, domain: 'weather', diagnostics: previewDiags, canSave,
      onRawChange: (nextRaw, rawEditorEl) => {
        const reInspected = studioInspectEntry('weather', { name: f.name, comment: entryTitle, content: nextRaw }, opts);
        if (reInspected) {
          f._baselineExplicitRule = xsmRuleDtoMerge(reInspected.explicitRule || {});
          f._sourceFormat = reInspected.sourceFormat || 'plain';
          f._sources = reInspected.sources || {};
          f._sourceDiagnostics = reInspected.diagnostics || [];
        }
        const rawDiv = previewEl.querySelector('[data-aw-dev-raw="1"]');
        const nextPreview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry('weather', f) : { content: nextRaw, diagnostics: reInspected?.diagnostics || [], canSave: !(reInspected?.diagnostics || []).some(d => d.severity === 'error') };
        if (rawDiv) rawDiv.textContent = nextPreview.content || nextRaw;
        const diagBox = previewEl.querySelector('[data-aw-dev-diagnostics="1"]');
        if (diagBox) studioMountDiagnosticsDom(diagBox, nextPreview.diagnostics || [], ln => studioFocusRawLine(previewEl, ln));
        f._lastDiagnostics = nextPreview.diagnostics || [];
        f._lastCanSave = nextPreview.canSave !== false;
        if (rawEditorEl && typeof rawEditorEl.focus === 'function') rawEditorEl.focus();
      }
    });
    const weatherPreviewCopy = (selector, text, success, failure) => {
      const button = previewEl.querySelector(selector);
      if (button) button.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(text);
          updateStatusEl(success);
        } catch (e) { updateStatusEl(failure); }
      };
    };
    weatherPreviewCopy('[data-aw-dev="copy-raw"]', rawContent, '已复制标准条目原文到剪贴板', '请手动选中下方原文复制');
    weatherPreviewCopy('[data-aw-dev="copy-guide"]', getGuideText(), '已复制《二创天象兼容格式规范》到剪贴板', '已生成二创规范');
  }
  return { renderPreview };
}

module.exports = { createWeatherPreviewUnit };
