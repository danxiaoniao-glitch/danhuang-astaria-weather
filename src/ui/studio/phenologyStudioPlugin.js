const { esc } = require('../host/domUtils');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  studioResetAuthoringState,
  studioNormalizeImageUrlInput,
  studioMarkDirtyPath,
  studioRenderFormatBarHtml,
  studioBindFormatBarEvents,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents,
  resolveStudioEffectiveGeo,
  resolveSubRegionNamesList,
  parseSubRegionTextToIds
} = require('./studioShared');
const { phenologyAuthoringCreateAdapter } = require('./phenologyAuthoringAdapter');
const { phenologyPreviewCreateRenderer } = require('./phenologyPreviewUnit');
const { createW3ResourceStudioPlugin } = require('./resourceStudioPlugin');

function createPhenologyStudioPlugin(deps) {
  const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;
  let preview = null;
  const authoring = phenologyAuthoringCreateAdapter({
    ...deps,
    renderPreview: (previewDiv, form, onlyDynamic) => preview.renderPreview(previewDiv, form, onlyDynamic)
  });
  preview = phenologyPreviewCreateRenderer({ getUI, getOpts, adapter: authoring });

  function ensureDraft() {
    return authoring.ensureDraft();
  }

  function buildPayload(form, forEval) {
    return authoring.buildPayload(form || ensureDraft(), forEval);
  }

  function applyEntryToDraft(entry) {
    return authoring.applyEntryToDraft(entry);
  }

  function renderPreview(previewEl, form, onlyDynamic) {
    return preview.renderPreview(previewEl, form || ensureDraft(), onlyDynamic);
  }

  function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const opts = getOpts();
    const pf = ensureDraft();
    if (!pf.note && pf.quote) pf.note = pf.quote;
    if (!pf.targetBook && books.length) pf.targetBook = books[0];

    const upperSchema = authoring.buildPhenologyUpperSchema();
    const gateSchema = authoring.buildPhenologyGateSchema();
    const safetyWeightSchema = authoring.buildPhenologySafetyWeightSchema(pf);
    const lowerSchema = authoring.lowerSchema;
    const fullSchema = [...upperSchema, gateSchema, ...safetyWeightSchema, ...lowerSchema];

    formDiv.innerHTML = `${renderStudioWorldbookSection(pf, books)}${studioRenderFormatBarHtml(pf)}${renderSchemaFormHtml(upperSchema, pf)}${authoring.renderPhenologyRuleBoxHtml(pf, UI)}${renderSchemaFormHtml(lowerSchema, pf)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-p-save="1">保存现象到所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-p-reset="1">清空表单</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(pf.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, pf);
    syncBooksAsync(pf);

    bindStudioWorldbookEvents(formDiv, pf, rebuildStudio);
    studioBindFormatBarEvents(formDiv, pf, () => renderPreview(previewDiv, pf, true));
    authoring.bindPhenologyRuleBoxEvents(formDiv, previewDiv, pf);
    bindSchemaFormEvents(formDiv, fullSchema, pf, (_values, changedKey, meta) => {
      pf._rawOverrideContent = null;
      if (authoring.slots.some(([slotId]) => changedKey === slotId)) {
        studioMarkDirtyPath(pf, 'slotGates');
      }
      if (changedKey === '_ruleUi.safetyMin') studioMarkDirtyPath(pf, 'safetyMin');
      if (changedKey === '_ruleUi.safetyMax') studioMarkDirtyPath(pf, 'safetyMax');
      if (changedKey === '_ruleUi.weight') studioMarkDirtyPath(pf, 'weight');
      if (changedKey === 'imageUrl') {
        pf.imageUrl = studioNormalizeImageUrlInput(pf.imageUrl);
        studioMarkDirtyPath(pf, 'fields.图鉴配图');
      }
      pf.quote = pf.note || '';
      if (changedKey === 'subRegionIds') {
        pf.subRegionIdsEdited = true;
        studioMarkDirtyPath(pf, 'subRegions');
        const exclMatch = /([（(]?(?:除|不含|不包括)[^）)]+[）)]?)/.exec(String(pf.subRegionsText || ''));
        const exclClause = exclMatch ? exclMatch[1] : '';
        const names = resolveSubRegionNamesList(pf.subRegionIds || [], opts);
        const geo = resolveStudioEffectiveGeo(opts);
        const subParents = new Set((pf.subRegionIds || []).map(sid => subById[sid] && subById[sid].regionId).filter(Boolean));
        const hasWholeMacro = !pf.allRegions && Array.isArray(pf.regionIds) && pf.regionIds.some(rid => !subParents.has(rid));
        let nextTxt = '';
        if (names.length > 0) {
          nextTxt = (hasWholeMacro ? `适用大区全境、${names.join('、')}` : names.join('、')) + (exclClause ? `（${exclClause.replace(/^[（(]|[）)]$/g, '')}）` : '');
        } else if (exclClause) {
          nextTxt = `适用大区全境（${exclClause.replace(/^[（(]|[）)]$/g, '')}）`;
        }
        pf.subRegionsText = nextTxt;
        const srTxtInp = formDiv.querySelector('[data-aw-dev-p-inp="subRegionsText"]');
        if (srTxtInp) srTxtInp.value = nextTxt;
      } else if (changedKey === 'subRegionsText') {
        pf.subRegionIds = parseSubRegionTextToIds(pf.subRegionsText, opts);
      } else if (changedKey === 'season') {
        pf.seasonCustomText = '';
        const scInp = formDiv.querySelector('[data-aw-dev-p-inp="seasonCustomText"]');
        if (scInp) scInp.value = '';
      }
      if ((changedKey === 'slotLabel' || changedKey === 'stage' || changedKey === 'secondaryTrend') && authoring.countEnabledRuleSlots(pf) === 0) {
        authoring.seedPhenoRuleSlotsFromQuickChips(pf, false);
        authoring.syncPhenoRuleBoxDom(formDiv, pf, null);
      } else if (changedKey === 'severity' || changedKey.startsWith('_ruleUi.')) {
        authoring.syncPhenoRuleBoxDom(formDiv, pf, null);
      }
      if (meta && meta.structural) rebuildStudio();
      else renderPreview(previewDiv, pf, true);
    });

    const resetP = formDiv.querySelector('[data-aw-dev-p-reset="1"]');
    if (resetP) {
      resetP.onclick = ev => {
        ev.stopPropagation();
        UI.devPhenologyForm = authoring.createDefaultPhenologyForm(pf);
        studioResetAuthoringState(UI.devPhenologyForm, null, null);
        UI.devPhenologyForm._hydratedSnapshot = null;
        rebuildStudio();
      };
    }

    const saveP = formDiv.querySelector('[data-aw-dev-p-save="1"]');
    if (saveP) {
      saveP.onclick = ev => {
        ev.stopPropagation();
        const payload = buildPayload(pf, false);
        if (!payload.name) { setActiveStatus(formDiv, 'phenology', '请填写现象名称'); return; }
        if (!opts.api?.authoring?.saveEntry) { setActiveStatus(formDiv, 'phenology', '当前环境缺少 authoring.saveEntry 接口'); return; }
        if (pf._lastCanSave === false) {
          const firstErr = (pf._lastDiagnostics || []).find(d => d && d.severity === 'error');
          setActiveStatus(formDiv, 'phenology', `规则校验未通过（${firstErr ? firstErr.message : '存在错误'}），已阻断保存`);
          return;
        }
        Promise.resolve(opts.api.authoring.saveEntry('phenology', payload)).then(res => {
          if (!res || !res.ok) {
            if (res && Array.isArray(res.diagnostics) && res.diagnostics.length) {
              pf._exportErrorDiagnostics = res.diagnostics;
              renderPreview(previewDiv, pf, true);
            }
            const firstDiag = res && Array.isArray(res.diagnostics) && res.diagnostics.find(d => d && d.severity === 'error');
            setActiveStatus(formDiv, 'phenology', (res && res.error) || (firstDiag && firstDiag.message) || '写入失败：存在未修正的规则错误');
            return;
          }
          syncSavedEntryToCodex('phenology', payload.name);
          setActiveStatus(formDiv, 'phenology', `✓ 已${res.replaced ? '更新' : '新增'}现象 ${res.entryName} -> ${res.bookName || res.book || ''}`);
        });
      };
    }
  }

  function buildExportSpec() {
    const pf = ensureDraft();
    return { domain: 'phenology', entries: [buildPayload(pf, true)], manifest: null, fileName: pf.name || pf.newBookName || 'astaria-phenology' };
  }

  return {
    id: 'phenology',
    ensureDraft,
    buildPayload,
    applyEntryToDraft,
    renderPreview,
    mountPane,
    buildExportSpec
  };
}

module.exports = {
  createPhenologyStudioPlugin,
  createW3ResourceStudioPlugin
};
