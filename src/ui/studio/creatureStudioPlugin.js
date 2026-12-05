const { esc } = require('../host/domUtils');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  studioResetAuthoringState,
  studioRenderFormatBarHtml,
  studioBindFormatBarEvents,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents,
  resolveStudioRegionOptions,
  resolveStudioSubRegionOptions
} = require('./studioShared');
const {
  CREATURE_STUDIO_CATEGORIES,
  CREATURE_STUDIO_LIFE_LEVELS,
  CREATURE_STUDIO_RARITIES,
  CREATURE_STUDIO_SIZE_CLASSES,
  CREATURE_STUDIO_TERRAINS,
  CREATURE_STUDIO_TEXT_KEYS,
  creatureAuthoringCreateDefaultForm,
  creatureAuthoringBuildPayload,
  creatureAuthoringApplyEntryToDraft
} = require('./creatureAuthoringAdapter');
const { creaturePreviewRender } = require('./creaturePreviewUnit');

function createCreatureStudioPlugin(deps) {
  const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;

  function ensureDraft() {
    const UI = getUI();
    if (!UI.devCreatureForm) UI.devCreatureForm = creatureAuthoringCreateDefaultForm(UI.devForm);
    if (!Array.isArray(UI.devCreatureForm.subRegionIds)) UI.devCreatureForm.subRegionIds = [];
    if (!UI.devCreatureForm.ruleFormat) UI.devCreatureForm.ruleFormat = 'preserve';
    if (!Array.isArray(UI.devCreatureForm.dirtyPaths)) UI.devCreatureForm.dirtyPaths = [];
    if (!UI.devCreatureForm._preservedRuleBase || typeof UI.devCreatureForm._preservedRuleBase !== 'object') {
      UI.devCreatureForm._preservedRuleBase = {};
    }
    return UI.devCreatureForm;
  }

  function resolveOpts() {
    return typeof getOpts === 'function' ? getOpts() : null;
  }

  function buildPayload(cf, forEval) {
    return creatureAuthoringBuildPayload(cf, forEval, resolveOpts());
  }

  function applyEntryToDraft(entry) {
    return creatureAuthoringApplyEntryToDraft(entry, ensureDraft, resolveOpts());
  }

  function renderPreview(previewEl, form) {
    creaturePreviewRender(previewEl, form || ensureDraft(), getUI(), resolveOpts(), buildPayload,
      () => renderPreview(previewEl, form || ensureDraft()));
  }

  function buildCreatureSchema(cf) {
    const opts = resolveOpts();
    return [
      {
        type: 'grid',
        columns: '1.1fr 1fr 0.9fr',
        fields: [
          { key: 'name', type: 'text', label: '魔物真名', placeholder: '如：霜冠林枭', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-c-inp="name"' },
          { key: 'category', type: 'select', label: '生物分类', options: CREATURE_STUDIO_CATEGORIES, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="category"' },
          { key: 'lifeLevel', type: 'select', label: '生命层级', options: CREATURE_STUDIO_LIFE_LEVELS, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="lifeLevel"' }
        ]
      },
      {
        type: 'grid',
        columns: '0.8fr 1.2fr 0.8fr',
        fields: [
          { key: 'rarity', type: 'select', label: '生态频度', options: CREATURE_STUDIO_RARITIES, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="rarity"' },
          { key: 'sizeClass', type: 'select', label: '体型分档', options: CREATURE_STUDIO_SIZE_CLASSES, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="sizeClass"' },
          { key: 'schedule', type: 'select', label: '作息偏好', options: ['全天', '昼行', '夜行'], rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="schedule"' }
        ]
      },
      { key: 'imageUrl', type: 'text', label: '图鉴配图外链（http/https 直链）', placeholder: 'https://i.ibb.co/...', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-c-inp="imageUrl"' },
      { key: 'regionIds', type: 'multiselect', label: '栖息大区（多选）', options: resolveStudioRegionOptions(opts), rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-c-region' },
      {
        key: 'subRegionIds',
        type: 'multiselect',
        enhancedGroupSearch: true,
        label: '精细栖息子区限定（可选硬门控，留空按栖息地自然语言与大区匹配）',
        hint: cf && cf.inferredSubRegionHint ? `原书文本推断亲和地标（未勾选时不作硬门控）：${cf.inferredSubRegionHint}` : '',
        options: resolveStudioSubRegionOptions(opts),
        rowClass: 'aw-dev-row',
        chipAttr: 'data-aw-dev-c-subreg'
      },
      { key: 'terrains', type: 'multiselect', label: '栖息地貌（多选）', options: CREATURE_STUDIO_TERRAINS, rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-c-terrain' },
      {
        type: 'rule-box',
        summary: '生态三轴偏好（按所选格式同步写入自然 YAML 或 <%# astaria-creature-rules:v1 %>）',
        bodyClass: 'aw-dev-range-grid',
        fields: [
          {
            type: 'gated-range-group',
            key: 'creature_preferences',
            rowClass: '',
            items: [
              { key: 'c_safety', showNumberInputs: false, label: '生境安全', minKey: 'safetyMin', maxKey: 'safetyMax', min: 0, max: 100, minAttrs: 'data-aw-dev-c-rule-min="safety"', maxAttrs: 'data-aw-dev-c-rule-max="safety"' },
              { key: 'c_mana', showNumberInputs: false, label: '魔力浓度', minKey: 'manaMin', maxKey: 'manaMax', min: 0, max: 100, minAttrs: 'data-aw-dev-c-rule-min="mana"', maxAttrs: 'data-aw-dev-c-rule-max="mana"' },
              { key: 'c_intensity', showNumberInputs: false, label: '气候剧烈', minKey: 'intensityMin', maxKey: 'intensityMax', min: 0, max: 100, minAttrs: 'data-aw-dev-c-rule-min="intensity"', maxAttrs: 'data-aw-dev-c-rule-max="intensity"' }
            ]
          }
        ]
      },
      ...CREATURE_STUDIO_TEXT_KEYS.map(k => ({
        key: `fields.${k}`,
        type: 'textarea',
        label: k,
        rowClass: 'aw-dev-row',
        controlClass: 'aw-dev-ta',
        controlStyle: 'min-height:38px',
        extraAttrs: `data-aw-dev-c-ta="${esc(k)}"`
      })),
      {
        type: 'kv-lines',
        key: 'abilities',
        label: '能力列表（自动对应 ability_0..N）',
        addLabel: '+ 新增能力',
        addAttrs: 'data-aw-dev-c-add-ability="1"',
        namePlaceholder: '能力名',
        descPlaceholder: '能力效果描写',
        nameAttrPrefix: 'data-aw-dev-c-ab-name',
        descAttrPrefix: 'data-aw-dev-c-ab-desc',
        delAttrPrefix: 'data-aw-dev-c-del-ability'
      },
      {
        type: 'kv-lines',
        key: 'drops',
        label: '材料价值（自动对应 drop_0..N）',
        addLabel: '+ 新增材料',
        addAttrs: 'data-aw-dev-c-add-drop="1"',
        namePlaceholder: '材料名',
        descPlaceholder: '用途/价值描写',
        nameAttrPrefix: 'data-aw-dev-c-dr-name',
        descAttrPrefix: 'data-aw-dev-c-dr-desc',
        delAttrPrefix: 'data-aw-dev-c-del-drop'
      }
    ];
  }

  function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const opts = resolveOpts();
    const cf = ensureDraft();
    if (!cf.targetBook && books.length) cf.targetBook = books[0];
    const schema = buildCreatureSchema(cf);

    formDiv.innerHTML = `${renderStudioWorldbookSection(cf, books)}${studioRenderFormatBarHtml(cf)}${renderSchemaFormHtml(schema, cf)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-c-save="1">保存魔物到所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-c-reset="1">清空表单</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(cf.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, cf);
    syncBooksAsync(cf);
    bindStudioWorldbookEvents(formDiv, cf, rebuildStudio);
    studioBindFormatBarEvents(formDiv, cf, () => renderPreview(previewDiv, cf));
    bindSchemaFormEvents(formDiv, schema, cf, (_vals, _key, meta) => {
      cf._rawOverrideContent = null;
      if (meta && meta.structural) rebuildStudio();
      else renderPreview(previewDiv, cf);
    });

    const resetC = formDiv.querySelector('[data-aw-dev-c-reset="1"]');
    if (resetC) {
      resetC.onclick = ev => {
        ev.stopPropagation();
        UI.devCreatureForm = creatureAuthoringCreateDefaultForm(cf);
        studioResetAuthoringState(UI.devCreatureForm, null, null);
        UI.devCreatureForm._hydratedSnapshot = null;
        rebuildStudio();
      };
    }

    const saveC = formDiv.querySelector('[data-aw-dev-c-save="1"]');
    if (saveC) {
      saveC.onclick = ev => {
        ev.stopPropagation();
        const payload = buildPayload(cf, false);
        if (!payload.name) { setActiveStatus(formDiv, 'creature', '请填写魔物真名'); return; }
        if (!opts.api?.authoring?.saveEntry) { setActiveStatus(formDiv, 'creature', '当前环境缺少 authoring.saveEntry 接口'); return; }
        if (cf._lastCanSave === false) {
          const firstErr = (cf._lastDiagnostics || []).find(d => d && d.severity === 'error');
          setActiveStatus(formDiv, 'creature', `规则校验未通过（${firstErr ? firstErr.message : '存在错误'}），已阻断保存`);
          return;
        }
        Promise.resolve(opts.api.authoring.saveEntry('creature', payload)).then(res => {
          if (!res || !res.ok) {
            if (res && Array.isArray(res.diagnostics) && res.diagnostics.length) {
              cf._exportErrorDiagnostics = res.diagnostics;
              renderPreview(previewDiv, cf);
            }
            const firstDiag = res && Array.isArray(res.diagnostics) && res.diagnostics.find(d => d && d.severity === 'error');
            setActiveStatus(formDiv, 'creature', (res && res.error) || (firstDiag && firstDiag.message) || '写入失败：存在未修正的规则错误');
            return;
          }
          syncSavedEntryToCodex('creature', payload.name);
          setActiveStatus(formDiv, 'creature', `已${res.replaced ? '更新' : '新增'}魔物 ${res.entryName} -> ${res.bookName || res.book || ''}`);
        });
      };
    }
  }

  function buildExportSpec() {
    const cf = ensureDraft();
    return { domain: 'creature', entries: [buildPayload(cf, true)], manifest: null, fileName: cf.name || cf.newBookName || 'astaria-creature' };
  }

  return {
    id: 'creature',
    ensureDraft,
    buildPayload,
    applyEntryToDraft,
    renderPreview,
    mountPane,
    buildExportSpec
  };
}

module.exports = {
  CREATURE_STUDIO_CATEGORIES,
  createCreatureStudioPlugin
};
