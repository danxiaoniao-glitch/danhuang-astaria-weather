const { esc } = require('../host/domUtils');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  studioResetAuthoringState, studioRenderFormatBarHtml, studioBindFormatBarEvents,
  renderStudioWorldbookSection, bindStudioWorldbookEvents,
  resolveStudioRegionOptions, resolveStudioSubRegionOptions
} = require('./studioShared');
const { createWeatherAuthoringAdapter, weatherAuthoringFormatPeriods, weatherAuthoringMicrotags, weatherAuthoringCelGates, weatherAuthoringIconOpts } = require('./weatherAuthoringAdapter');
const WEATHER_STUDIO_MICROTAGS = weatherAuthoringMicrotags;
const WEATHER_STUDIO_CEL_GATES = weatherAuthoringCelGates;
const WEATHER_STUDIO_ICON_OPTS = weatherAuthoringIconOpts;
const { createWeatherPreviewUnit } = require('./weatherPreviewUnit');
const { buildTavernWorldbookEntry, savePhenomenonToWorldbook } = require('../../devEditor');

function createWeatherStudioPlugin(deps) {
  const {
    getUI, getHost, getOpts, getCtx, getAuthoringMeta,
    isDevEditionAvailable, syncSavedEntryToCodex, triggerRender
  } = deps;

  function ensureDraft() {
    const UI = getUI();
    if (!UI.devForm) UI.devForm = getAuthoringMeta().createDefaultDevForm();
    if (!Array.isArray(UI.devForm.subRegionIds)) UI.devForm.subRegionIds = [];
    if (!UI.devForm.ruleFormat) UI.devForm.ruleFormat = 'preserve';
    if (!Array.isArray(UI.devForm.dirtyPaths)) UI.devForm.dirtyPaths = [];
    ensureWeatherRuleUi(UI.devForm);
    return UI.devForm;
  }

  const authoring = createWeatherAuthoringAdapter({ getOpts, getAuthoringMeta, ensureDraft });
  const {
    ensureWeatherRuleUi, takeWeatherFormSnapshot, buildWeatherStudioContent,
    syncWeatherFormRule, hydrateWeatherRuleUi, applyEntryToDraft
  } = authoring;
  const { renderPreview } = createWeatherPreviewUnit({
    getUI, getOpts, getAuthoringMeta, isDevEditionAvailable,
    syncWeatherFormRule, buildWeatherStudioContent
  });

  function buildWeatherSchema(tierMeta, f) {
    const tierOpts = Object.entries(tierMeta || {}).map(([k, v]) => [k, v.label]);
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const periodOpts = [
      ['all', '昼夜皆可'], ['morning', '清晨'], ['noon', '正午'], ['dusk', '黄昏'], ['night', '夜晚'],
      ['morning,dusk', '晨暮（清晨+黄昏）'], ['noon,dusk', '午暮（正午+黄昏）'],
      ['morning,noon,dusk', '白昼（晨+午+暮）']
    ];
    if (f && f.periodId && !periodOpts.some(o => o[0] === f.periodId)) periodOpts.push([f.periodId, weatherAuthoringFormatPeriods(f.periodId, f.periods)]);
    return [
      {
        type: 'grid', columns: '1.2fr 0.9fr 0.9fr',
        fields: [
          { key: 'name', type: 'text', label: '天象名称', placeholder: '如：霜星坠野', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="name" data-aw-dev-field="name"' },
          { key: 'tier', type: 'select', label: '天象层级', options: tierOpts, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-sel="tier" data-aw-dev-field="tier"' },
          { key: 'icon', type: 'select', label: '气象图标', options: WEATHER_STUDIO_ICON_OPTS, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-sel="icon"' }
        ]
      },
      {
        type: 'region-select', key: 'regionIds', allKey: 'allRegions', allLabel: '全大陆',
        allAttrs: 'data-aw-dev="all-regions"', chipAttr: 'data-aw-dev-reg', extraChipAttr: 'data-aw-dev-region',
        label: '显现大区（点选即同步，不影响自由手写）', options: resolveStudioRegionOptions(opts)
      },
      {
        key: 'subRegionIds', type: 'multiselect', enhancedGroupSearch: true,
        label: '精细子区限定（留空默认所选大区全境）', options: resolveStudioSubRegionOptions(opts),
        rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-subreg'
      },
      {
        type: 'grid', columns: '1fr 0.9fr 0.9fr',
        fields: [
          { key: 'monthsText', type: 'text', label: '时令/月份', placeholder: '全年皆可 / 4至6月', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="monthsText"' },
          { key: 'periodId', type: 'select', label: '触发时段', options: periodOpts, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-sel="periodId"' },
          {
            key: 'weatherPremise', type: 'select', label: '天色前提',
            options: [['任意', '不限天色'], ['晴朗', '晴朗天空'], ['小雨', '小雨/微雨'], ['下雨', '降雨期间'], ['暴雨', '雷暴/暴雨'], ['降雪', '寒潮/降雪'], ['极寒晴夜', '极寒晴夜'], ['起雾', '薄雾/阴湿'], ['大风', '大风/扬沙'], ['多云', '多云/阴天'], ['间晴', '间晴']],
            rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-sel="weatherPremise"'
          }
        ]
      },
      {
        type: 'details-group', open: true,
        summary: '显式规则配置（按所选格式同步写入自然 YAML 或 <%# astaria-rules:v1 %>）',
        fields: [
          {
            type: 'gated-range-group', key: 'weather_ranges', rowClass: '',
            items: [
              { key: 'w_temp', showNumberInputs: false, label: '寒暑轴', minKey: '_ruleUi.tempMin', maxKey: '_ruleUi.tempMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="temp"', maxAttrs: 'data-aw-dev-rule-max="temp"' },
              { key: 'w_moist', showNumberInputs: false, label: '水汽轴', minKey: '_ruleUi.moistMin', maxKey: '_ruleUi.moistMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="moist"', maxAttrs: 'data-aw-dev-rule-max="moist"' },
              { key: 'w_magic', showNumberInputs: false, label: '魔力轴', minKey: '_ruleUi.magicMin', maxKey: '_ruleUi.magicMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="magic"', maxAttrs: 'data-aw-dev-rule-max="magic"' },
              { key: 'w_celsius', showNumberInputs: false, label: '摄氏度', unit: '°C', formatLabel: g => `摄氏度 [${g.min}°C–${g.max}°C]`, flagKey: '_ruleUi.celsiusEnabled', autoEnableFlagOnSlide: true, flagAttrs: 'data-aw-dev-rule-flag="celsiusEnabled"', minKey: '_ruleUi.celsiusMin', maxKey: '_ruleUi.celsiusMax', min: -60, max: 60, minAttrs: 'data-aw-dev-rule-min="celsius"', maxAttrs: 'data-aw-dev-rule-max="celsius"' }
            ]
          },
          { key: '_ruleUi.microTags', type: 'multiselect', label: '微地标要求', options: WEATHER_STUDIO_MICROTAGS, rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-microtag' },
          { key: '_ruleUi.celGates', type: 'multiselect', label: '天文窗口与法则开关', options: WEATHER_STUDIO_CEL_GATES, rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-cel-gate' },
          {
            type: 'checkbox-group',
            items: [
              { key: '_ruleUi.forbidEternalNight', label: '永夜封杀', extraAttrs: 'data-aw-dev-rule-flag="forbidEternalNight"' },
              { key: '_ruleUi.forbidWhiteNight', label: '白夜封杀', extraAttrs: 'data-aw-dev-rule-flag="forbidWhiteNight"' },
              { key: '_ruleUi.requireJustCleared', label: '雨后初晴', extraAttrs: 'data-aw-dev-rule-flag="requireJustCleared"' }
            ]
          }
        ]
      },
      {
        type: 'grid', columns: '1fr 1fr',
        fields: [
          { key: 'summary', type: 'text', label: '预报简介（地图与概率条悬停展示，可选）', placeholder: '一句话简述', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="summary"' },
          { key: 'source', type: 'text', label: '形成源头（可选）', placeholder: '如：魔力涌流与霜气交融', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="source"' }
        ]
      },
      { key: 'imageUrl', type: 'text', label: '图鉴配图外链（选填，支持 imgBB 等直链，留空则零占位）', placeholder: 'https://i.ibb.co/...', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="imageUrl"' },
      { key: 'quote', type: 'textarea', label: '旅人手记 / 星象纪要（显示为图鉴引言框）', placeholder: '第一人称旅途见闻…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-ta="quote"' },
      { key: 'scene', type: 'textarea', label: '景象（核心视觉描写，推荐必填）', placeholder: '天空与大地呈现出什么异象…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-ta="scene"' },
      { key: 'hook', type: 'textarea', label: '旅途钩子（角色与玩法互动提示）', placeholder: '旅人、学者或冒险者会有何反应…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-ta="hook"' }
    ];
  }

  function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const host = getHost();
    const opts = getOpts();
    const c = getCtx();
    const { DEV_TIER_META: tierMeta, COVENANT_CLAUSES: covClauses, createDefaultDevForm: createForm } = getAuthoringMeta();
    const f = ensureDraft();
    if (!f.targetBook && books.length) f.targetBook = books[0];
    const schema = buildWeatherSchema(tierMeta, f);
    formDiv.innerHTML = `${renderStudioWorldbookSection(f, books)}${studioRenderFormatBarHtml(f)}${renderSchemaFormHtml(schema, f)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev="save" data-aw-dev-save="1">保存并写入所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reset" data-aw-dev-clear="1">清空表单</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reload-page" title="保存并挂载世界书后，刷新网页即可立即重新读取并搜到新增条目">刷新网页生效</button>
      <button type="button" class="aw-chip" style="margin-left:auto" data-aw-dev="rewatch-covenant" data-aw-dev-covenant="1" title="重温共创公约与蛋黄鸟派序言寄语">重温公约与寄语</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(f.statusMsg || '')}</span>
    </div>`;
    renderPreview(previewDiv, f);
    syncBooksAsync(f);
    bindStudioWorldbookEvents(formDiv, f, rebuildStudio);
    studioBindFormatBarEvents(formDiv, f, () => renderPreview(previewDiv, f));
    bindSchemaFormEvents(formDiv, schema, f, (_vals, _key, meta) => {
      f._rawOverrideContent = null;
      syncWeatherFormRule(f);
      if (meta && meta.structural) rebuildStudio();
      else renderPreview(previewDiv, f);
    });
    const rewatchBtn = formDiv.querySelector('[data-aw-dev="rewatch-covenant"]');
    if (rewatchBtn) rewatchBtn.onclick = ev => {
      ev.stopPropagation();
      if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
        c.pageRegistry.clearSubviews();
        c.pageRegistry.pushSubview('covenant');
      } else {
        UI.codexDevOpen = false;
        UI.codexCovenantOpen = true;
      }
      UI._covChecks = (covClauses || []).map(() => true);
      triggerRender(true);
    };
    const resetBtn = formDiv.querySelector('[data-aw-dev="reset"]');
    if (resetBtn) resetBtn.onclick = ev => {
      ev.stopPropagation();
      UI.devForm = createForm();
      UI.devForm.bookMode = f.bookMode;
      UI.devForm.targetBook = f.targetBook;
      UI.devForm.newBookName = f.newBookName;
      ensureWeatherRuleUi(UI.devForm);
      studioResetAuthoringState(UI.devForm, null, null);
      UI.devForm._hydratedSnapshot = null;
      rebuildStudio();
    };
    const reloadBtn = formDiv.querySelector('[data-aw-dev="reload-page"]');
    if (reloadBtn) reloadBtn.onclick = ev => {
      ev.stopPropagation();
      try {
        const topW = (host && host.top) || host;
        if (topW && topW.location && typeof topW.location.reload === 'function') topW.location.reload();
      } catch (e) { /* host may deny top navigation */ }
    };
    const saveBtn = formDiv.querySelector('[data-aw-dev="save"]');
    if (saveBtn) saveBtn.onclick = ev => {
      ev.stopPropagation();
      syncWeatherFormRule(f);
      const useApiSave = Boolean(opts.api?.authoring?.saveEntry);
      if (!useApiSave && (f.ruleFormat === 'yaml' || f._sourceFormat === 'yaml' || f._sourceFormat === 'mixed')) {
        f.statusMsg = '当前环境缺少 authoring.saveEntry 接口，已阻止降级写回以免丢失自然 YAML 声明';
        const stEl = formDiv.querySelector('[data-aw-dev-status]');
        if (stEl) stEl.textContent = f.statusMsg;
        return;
      }
      if (f._lastCanSave === false) {
        const firstErr = (f._lastDiagnostics || []).find(d => d && d.severity === 'error');
        f.statusMsg = `规则校验未通过（${firstErr ? firstErr.message : '存在错误'}），已阻断保存`;
        const stEl = formDiv.querySelector('[data-aw-dev-status]');
        if (stEl) stEl.textContent = f.statusMsg;
        return;
      }
      const saveP = useApiSave
        ? opts.api.authoring.saveEntry('weather', f)
        : savePhenomenonToWorldbook(host, f, (val, uid) => ({ ...buildTavernWorldbookEntry(val, uid), content: val.content || buildWeatherStudioContent(val) }));
      Promise.resolve(saveP).then(res => {
        if (!res || !res.ok) {
          if (res && Array.isArray(res.diagnostics) && res.diagnostics.length) {
            f._exportErrorDiagnostics = res.diagnostics;
            renderPreview(previewDiv, f);
          }
          const firstDiag = res && Array.isArray(res.diagnostics) && res.diagnostics.find(d => d && d.severity === 'error');
          f.statusMsg = (res && res.error) || (firstDiag && firstDiag.message) || '写入失败：存在未修正的规则错误';
          const stEl = formDiv.querySelector('[data-aw-dev-status]');
          if (stEl) stEl.textContent = f.statusMsg;
          return;
        }
        const bookName = res.bookName || res.book || '';
        syncSavedEntryToCodex('weather', f.name);
        f.statusMsg = `✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${bookName}（共${res.count}条）` +
          (f.bindGlobal
            ? ' · 已挂载全局世界书！请记得刷新网页（或点击上方「刷新网页生效」），只有刷新网页后脚本才会重新读取世界书，从而搜索到新增条目。'
            : ' · 请记得在启用目标世界书后刷新网页，只有刷新网页后脚本才会重新读取，从而搜索到新增条目。');
        const refreshP = useApiSave ? Promise.resolve() : (opts.api?.domains?.refreshCatalogs ? opts.api.domains.refreshCatalogs(true) : (typeof opts.refreshCatalog === 'function' ? opts.refreshCatalog(true) : Promise.resolve()));
        Promise.resolve(refreshP).then(() => {
          const stEl = formDiv.querySelector('[data-aw-dev-status]');
          if (stEl) stEl.textContent = f.statusMsg;
        });
      });
    };
  }

  function buildExportSpec() {
    const f = ensureDraft();
    syncWeatherFormRule(f);
    return { domain: 'weather', entries: [f], manifest: null, fileName: f.name || f.newBookName || 'astaria-weather' };
  }

  return { id: 'weather', ensureDraft, syncWeatherFormRule, applyEntryToDraft, renderPreview, mountPane, buildExportSpec };
}

module.exports = { createWeatherStudioPlugin };
