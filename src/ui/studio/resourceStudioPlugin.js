const { esc } = require('../host/domUtils');
const { extractShortGradeLabel, formatResourceFragmentSections, renderCodexDetailCard } = require('../units/loreArticleUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  studioNormalizeImageUrlInput,
  studioValidateHttpImageUrl,
  studioRenderImagePreviewHtml,
  parseStudioYamlFields,
  studioMarkDirtyPath,
  studioRenderRawAndDiagnosticsHtml,
  studioBindRawEditorAndDiagnostics,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents,
  runStudioSaveTransaction,
  resolveStudioRegionOptions,
  resolveStudioSubRegionOptions,
  resolveSubRegionNamesList,
  parseSubRegionTextToIds,
  xsmYamlEqual
} = require('./studioShared');
const { REGIONS } = require('../../regions');
const { getLoreAuthorSource } = require('../../loreScanner');
const { GEO_BIOME_LABELS, GEO_BIOME_OPTIONS, biomeLexResolve, biomeLexScan } = require('../../catalog/geoCatalog');
const { CALENDAR_PERIOD_OPTIONS } = require('../../catalog/calendarCatalog');
const { RESOURCE_AUTHORING_REFRESH_OPTIONS, AUTHORING_ALL_REGIONS_LABEL } = require('../../catalog/authoringCatalog');
const { parseW3ResourceEntries } = require('../../floraMaterialPool');
const resourceStudioParseW3ResourceEntries = parseW3ResourceEntries;

function resourceStudioStripEntryHeader(text, name) {
  return String(text || '').replace(/^背后的故事\s*[：:].*(?:\r?\n)/, '')
    .replace(new RegExp(`^${String(name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：][^\\r\\n]*(?:\\r?\\n)?`), '');
}

function resourceStudioCreateW3ResourceStudioPlugin(domainId, deps) {
  const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;
  const RESOURCE_STUDIO_IMAGE_ALIASES = ['图鉴配图', '配图', '插图', '图片'];

  function resourceStudioDefaultForm(domainId, baseBook) {
    const isPlant = domainId === 'plant';
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'existing',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: isPlant ? '《阿斯塔利亚植物拓展》' : '《阿斯塔利亚材料拓展》',
      bindGlobal: false, ruleFormat: 'preserve', dirtyPaths: [], name: '', imageUrl: '',
      category: '', grade: '', refreshMode: '', sourceCreature: '', allRegions: true, regionIds: [],
      subRegionIds: [], subRegionsText: '', citiesText: '', terrains: [], seasonText: '全年皆可', periodsText: '',
      noteLabel: '', note: '', appearance: '', physicalTraits: '', acquisition: '', usage: '', statusMsg: '',
      _preservedExtraFields: {}, _preservedExtraLines: [], _topStoryHeader: '', _hydratedSnapshot: null
    };
  }

  function resourceStudioSnapshot(form) {
    return Object.fromEntries(['name', 'imageUrl', 'category', 'grade', 'refreshMode', 'sourceCreature', 'allRegions', 'regionIds', 'terrains',
      'subRegionsText', 'citiesText', 'seasonText', 'periodsText', 'noteLabel', 'note', 'appearance', 'physicalTraits', 'acquisition', 'usage']
      .map(key => [key, Array.isArray(form[key]) ? form[key].slice() : (typeof form[key] === 'boolean' ? form[key] : String(form[key] == null ? '' : form[key]))]));
  }

  function resourceStudioSource(domainId, entry) {
    const direct = getLoreAuthorSource && getLoreAuthorSource(entry);
    return direct || entry?.rawEntry || entry?.sourceEntry || (typeof entry?.content === 'string' && !entry?.rule ? entry : null)
      || (typeof entry?.sourceContent === 'string' ? { content: entry.sourceContent, comment: entry.comment || entry.title } : null);
  }

  function resourceStudioBuildPayload(domainId, form, forEval) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const isPlant = domainId === 'plant';
    const cleanName = String(form.name || '').trim() || (forEval ? `示例${isPlant ? '植物' : '材料'}` : '');
    const prefix = isPlant ? '[DLC][植物]' : '[DLC][材料]';
    const comment = form.sourceEntry?.comment && (!cleanName || form.sourceEntry.comment.includes(cleanName))
      ? form.sourceEntry.comment : `${prefix}[${cleanName || '未命名'}]`;
    if (typeof form._rawOverrideContent === 'string') {
      return { ...form, _rawOverrideContent: undefined, name: cleanName, comment, content: form._rawOverrideContent,
        sourceContent: form._rawOverrideContent, fields: {}, sourceEntry: form.sourceEntry };
    }
    const snap = form._hydratedSnapshot;
    const managed = ['名称', isPlant ? '植物分类' : '材料分类', '品质与层级', '刷新模式', '来源生物', '出现大区',
      '出现子区', '出现城市-区域', '出现城市/区域', '出现地貌', '时令', '出现时段', '背后的故事', '旅人手记', form.noteLabel,
      '外观特征', '物理性状', isPlant ? '获取与生长环境' : '获取与保存方式', '特性与用途', ...RESOURCE_STUDIO_IMAGE_ALIASES];
    const fields = Object.assign({}, form._preservedExtraFields || {});
    const regionNames = (!form.allRegions && Array.isArray(form.regionIds) && form.regionIds.length
      ? form.regionIds.map(id => (REGIONS.find(r => r.id === id) || {}).shortName).filter(Boolean) : []);
    const subNames = String(form.subRegionsText || '').trim() || resolveSubRegionNamesList(form.subRegionIds || [], opts).join('、');
    fields[isPlant ? '植物分类' : '材料分类'] = String(form.category || '').trim();
    fields['品质与层级'] = String(form.grade || '').trim();
    if (String(form.refreshMode || '').trim()) fields['刷新模式'] = String(form.refreshMode).trim();
    if (!isPlant && String(form.sourceCreature || '').trim()) fields['来源生物'] = String(form.sourceCreature).trim();
    fields['出现大区'] = form.allRegions ? '全大陆' : (regionNames.length ? regionNames.join('、') : '无');
    if (subNames) fields['出现子区'] = subNames;
    if (String(form.citiesText || '').trim()) fields['出现城市-区域'] = String(form.citiesText).trim();
    const terrainText = (form.terrains || []).map(t => GEO_BIOME_LABELS[t] || t).join('、');
    if (terrainText) fields['出现地貌'] = terrainText;
    if (String(form.seasonText || '').trim()) fields['时令'] = String(form.seasonText).trim();
    if (String(form.periodsText || '').trim()) fields['出现时段'] = String(form.periodsText).trim();
    const hasTopStory = Boolean(form._topStoryHeader);
    const cleanNote = String(form.note || '').trim().replace(/^["“]|["”]$/g, '');
    if (cleanNote && !hasTopStory) fields[String(form.noteLabel || '旅人手记')] = cleanNote;
    ['appearance', 'physicalTraits', 'acquisition', 'usage'].forEach(key => {
      if (String(form[key] || '').trim()) fields[key === 'physicalTraits' ? '物理性状' : key === 'acquisition' ? (isPlant ? '获取与生长环境' : '获取与保存方式') : key === 'usage' ? '特性与用途' : '外观特征'] = String(form[key]).trim();
    });
    const checked = studioValidateHttpImageUrl(form.imageUrl);
    if (checked.ok && !checked.empty) fields['图鉴配图'] = checked.url;
    else delete fields['图鉴配图'];
    Object.keys(fields).forEach(key => { if (fields[key] == null || !String(fields[key]).trim()) delete fields[key]; });
    if (snap) {
      const pairs = { name: '名称', imageUrl: '图鉴配图', category: isPlant ? '植物分类' : '材料分类', grade: '品质与层级',
        refreshMode: '刷新模式', sourceCreature: '来源生物', subRegionsText: '出现子区', citiesText: '出现城市/区域',
        seasonText: '时令', periodsText: '触发时段', note: form.noteLabel || '旅人手记', appearance: '外观特征',
        physicalTraits: '物理性状', acquisition: isPlant ? '获取与生长环境' : '获取与保存方式', usage: '特性与用途' };
      Object.entries(pairs).forEach(([key, field]) => { if (!xsmYamlEqual(form[key] || '', snap[key] || '')) studioMarkDirtyPath(form, `fields.${field}`); });
      if (Boolean(form.allRegions) !== snap.allRegions || !xsmYamlEqual(form.regionIds || [], snap.regionIds || [])) studioMarkDirtyPath(form, 'fields.出现大区');
      if (!xsmYamlEqual(form.terrains || [], snap.terrains || [])) studioMarkDirtyPath(form, 'fields.出现地貌');
      if (String(form.noteLabel || '') !== snap.noteLabel) studioMarkDirtyPath(form, `fields.${form.noteLabel || '旅人手记'}`);
    }
    const topHeaderLine = hasTopStory ? (cleanNote ? `背后的故事：“${cleanNote}”` : '') : '';
    const lines = [topHeaderLine, `${cleanName || '未命名'}:`, ...Object.entries(fields).map(([key, value]) => `  ${key}: ${value}`)];
    const content = lines.filter(line => line !== '').join('\n');
    const hasDirty = Boolean((form.dirtyPaths || []).length);
    return { ...form, name: cleanName, comment, content: hasDirty ? content : (form.sourceContent ?? content),
      sourceContent: form.sourceContent, sourceEntry: form.sourceEntry, fields, dirtyPaths: (form.dirtyPaths || []).slice() };
  }

  function resourceStudioApplyEntry(domainId, form, entry) {
    if (!entry) return form;
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const raw = resourceStudioSource(domainId, entry);
    const sourceContent = typeof raw?.content === 'string' ? raw.content : (entry.sourceContent || entry.body || '');
    const parsedRow = resourceStudioParseW3ResourceEntries([{ ...(raw || entry), comment: raw?.comment || entry.comment || entry.title || entry.name,
      content: sourceContent }]).all[0];
    const eff = parsedRow || entry;
    const parsed = parseStudioYamlFields(resourceStudioStripEntryHeader(sourceContent, entry.name || eff.name || ''));
    const fd = Object.assign({}, parsed.fields, entry.fields || {}, eff.fields || {});
    const isPlant = domainId === 'plant';
    const fresh = resourceStudioDefaultForm(domainId, form);
    fresh.targetBook = entry._world || entry.world || entry.book || form.targetBook || '';
    fresh.name = entry.name || eff.name || '';
    fresh.sourceContent = sourceContent;
    fresh.sourceEntry = raw || undefined;
    fresh._domain = domainId;
    fresh.imageUrl = studioNormalizeImageUrlInput(eff.imageUrl || entry.imageUrl || fd['图鉴配图'] || fd['配图'] || fd['插图'] || fd['图片'] || '');
    fresh.category = fd[isPlant ? '植物分类' : '材料分类'] || eff.classification || entry.category || '';
    fresh.grade = fd['品质与层级'] || eff.grade || entry.grade || '';
    fresh.refreshMode = fd['刷新模式'] || '';
    fresh.sourceCreature = fd['来源生物'] || eff.sourceCreature || '';
    const rawRegionField = String(fd['出现大区'] || '').trim();
    fresh.allRegions = !rawRegionField || /^全大陆/.test(rawRegionField);
    fresh.regionIds = fresh.allRegions ? [] : (Array.isArray(eff.regionIds) && eff.regionIds.length ? eff.regionIds.slice() : REGIONS.filter(r => rawRegionField.includes(r.shortName) || rawRegionField.includes(r.name)).map(r => r.id));
    fresh.subRegionIds = Array.isArray(eff.subRegionIds) ? eff.subRegionIds.slice() : parseSubRegionTextToIds(fd['出现子区'], opts);
    fresh.subRegionsText = fd['出现子区'] || '';
    fresh.citiesText = fd['出现城市-区域'] || fd['出现城市/区域'] || ''; 
    fresh.terrains = Array.isArray(eff.biomeIds) && eff.biomeIds.length ? eff.biomeIds.map(id => biomeLexResolve(id) || id) : biomeLexScan(fd['出现地貌']);
    fresh.seasonText = fd['时令'] || '全年皆可';
    fresh.periodsText = fd['出现时段'] || fd['触发时段'] || fd['活动时段'] || '';
    fresh.note = fd['旅人手记'] || fd['背后的故事'] || eff.travelerNote || entry.travelerNote || '';
    fresh.noteLabel = eff.travelerNoteLabel || entry.travelerNoteLabel || (fd['旅人手记'] != null ? '旅人手记' : (fd['背后的故事'] != null ? '背后的故事' : ''));
    fresh.appearance = fd['外观特征'] || eff.summary || entry.summary || '';
    fresh.physicalTraits = fd['物理性状'] || '';
    fresh.acquisition = fd[isPlant ? '获取与生长环境' : '获取与保存方式'] || '';
    fresh.usage = fd['特性与用途'] || '';
    fresh._topStoryHeader = (/^背后的故事\s*[：:].*$/m.exec(sourceContent) || [''])[0];
    const managed = new Set(['名称', isPlant ? '植物分类' : '材料分类', '品质与层级', '刷新模式', '来源生物', '出现大区', '出现子区',
      '出现城市-区域', '出现城市/区域', '出现地貌', '时令', '出现时段', '触发时段', '活动时段', '背后的故事', '旅人手记', fresh.noteLabel, '外观特征', '物理性状',
      isPlant ? '获取与生长环境' : '获取与保存方式', '特性与用途', ...RESOURCE_STUDIO_IMAGE_ALIASES]);
    fresh._preservedExtraFields = Object.fromEntries(Object.entries(fd).filter(([key, value]) => !managed.has(key) && value != null && String(value).trim()));
    fresh._hydratedSnapshot = resourceStudioSnapshot(fresh);
    Object.assign(form, fresh);
    return form;
  }

  function resourceStudioDiagnostics(domainId, form, preview) {
    const diagnostics = (preview && Array.isArray(preview.diagnostics) ? preview.diagnostics : []).slice();
    if (!String(form.name || '').trim()) diagnostics.push({ code: 'EMPTY_NAME', severity: 'error', line: 1, fieldPath: '名称', message: '请填写条目名称' });
    const image = studioValidateHttpImageUrl(form.imageUrl);
    if (!image.ok) diagnostics.push({ code: 'INVALID_IMAGE_URL', severity: 'error', line: 1, fieldPath: '图鉴配图', message: image.reason });
    return diagnostics;
  }

  function resourceStudioBuildPlugin(domainId, deps) {
    if (!['plant', 'material'].includes(domainId)) throw new TypeError('Resource studio domain must be plant or material');
    const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;
    const isPlant = domainId === 'plant';
    const label = isPlant ? '植物' : '材料';
    const draftKey = isPlant ? 'devPlantStudioForm' : 'devMaterialStudioForm';
    function ensureDraft() {
      const UI = getUI();
      if (!UI[draftKey]) UI[draftKey] = resourceStudioDefaultForm(domainId, UI.devForm);
      return UI[draftKey];
    }
    function buildPayload(form, forEval) { return resourceStudioBuildPayload(domainId, form || ensureDraft(), forEval); }
    function applyEntryToDraft(entry) { return resourceStudioApplyEntry(domainId, ensureDraft(), entry); }
    function buildSchema() {
      const opts = typeof getOpts === 'function' ? getOpts() : null;
      return [
        { key: 'name', type: 'text', label: `${label}名称`, rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: `data-aw-dev-${isPlant ? 'pl' : 'mat'}-inp="name"` },
        { key: 'category', type: 'text', label: isPlant ? '植物分类' : '材料分类', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'grade', type: 'text', label: '品质与层级', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'imageUrl', type: 'text', label: '图鉴配图外链', placeholder: 'https://…（直链 URL，留空则无配图）', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'refreshMode', type: 'select', label: '刷新模式', options: RESOURCE_AUTHORING_REFRESH_OPTIONS, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel' },
        ...(!isPlant ? [{ key: 'sourceCreature', type: 'text', label: '来源生物', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' }] : []),
        { key: 'regionIds', type: 'region-select', allKey: 'allRegions', allLabel: AUTHORING_ALL_REGIONS_LABEL, label: '出现大区（多选）', options: resolveStudioRegionOptions(opts) },
        { key: 'subRegionIds', type: 'multiselect', label: '出现子区', options: resolveStudioSubRegionOptions(opts), rowClass: 'aw-dev-row' },
        { key: 'subRegionsText', type: 'text', label: '子区文本补充', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'citiesText', type: 'text', label: '出现城市/区域', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'terrains', type: 'multiselect', label: '出现地貌（19 类多选）', options: GEO_BIOME_OPTIONS, rowClass: 'aw-dev-row' },
        { key: 'seasonText', type: 'text', label: '时令', placeholder: '全年皆可 / -3月、-4月', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'periodsText', type: 'text', label: '触发时段', placeholder: CALENDAR_PERIOD_OPTIONS.map(([,label])=>label).join('、'), rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'note', type: 'textarea', label: '背后的故事 / 旅人手记', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' },
        { key: 'appearance', type: 'textarea', label: '外观特征', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' },
        ...(!isPlant ? [{ key: 'physicalTraits', type: 'textarea', label: '物理性状', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' }] : []),
        { key: 'acquisition', type: 'textarea', label: isPlant ? '获取与生长环境' : '获取与保存方式', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' },
        { key: 'usage', type: 'textarea', label: '特性与用途', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' }
      ];
    }
    function renderPreview(previewEl, form, onlyDynamic) {
      const rf = form || ensureDraft();
      if (!previewEl) return;
      const UI = getUI(), opts = getOpts();
      const payload = buildPayload(rf, true);
      const preview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry(domainId, payload) : { content: payload.content, diagnostics: [], canSave: true };
      const diagnostics = resourceStudioDiagnostics(domainId, rf, preview);
      const canSave = !diagnostics.some(d => d.severity === 'error');
      const shortGrade = extractShortGradeLabel({ grade: rf.grade }, domainId) || rf.grade || '未定品级';
      const displaySeason = String(rf.seasonText || '全年皆可').replace(/(^|[、,，\s])-(\d{1,2}月)/g, '$1$2');
      const parsedPreviewEntry = (resourceStudioParseW3ResourceEntries([
        { uid: 0, comment: payload.comment, content: preview.content || payload.content || '' }
      ], domainId)[0]) || {
        name: rf.name || `未命名${label}`,
        domain: domainId,
        category: rf.category || '',
        grade: rf.grade || '',
        travelerNote: rf.note || '',
        appearance: rf.appearance || '',
        physicalTraits: rf.physicalTraits || '',
        acquisition: rf.acquisition || '',
        usageText: rf.usage || ''
      };
      const sectionsHtml = formatResourceFragmentSections(parsedPreviewEntry, UI.codexTheme || 'journal', {
        domain: domainId,
        revealed: true,
        canReveal: false,
        occultEnabled: true
      });
      const cardHtml = renderCodexDetailCard({
        theme: UI.codexTheme || 'journal',
        titleHtml: `<div class="aw-codex-title"><strong>${esc(rf.name || `未命名${label}`)}</strong></div>`,
        chipsHtml: `<div class="aw-chip-row">
          <span class="aw-tag-pill">${esc(rf.category || (isPlant ? '未分类植物' : '未分类材料'))}</span>
          <span class="aw-tag-pill">${esc(shortGrade)}</span>
          <span class="aw-tag-pill">${esc(rf.refreshMode === '仅图鉴' ? '仅图鉴' : '按需唤醒')}</span>
          <span class="aw-tag-pill">${esc(displaySeason)}</span>
        </div>`,
        illustrationHtml: studioRenderImagePreviewHtml(rf.imageUrl),
        bodyHtml: `<div class="aw-creature-dossier">${sectionsHtml}</div>`
      });
      const html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:5px">
          <span style="font-weight:700;font-size:11.5px;color:var(--theme-primary-bg)">实时图鉴预览（手札）</span>
          <span class="aw-tag-pill">${esc(isPlant ? '植物二创' : '材料二创')}</span>
        </div>
        ${cardHtml}
        ${studioRenderRawAndDiagnosticsHtml(preview.title || payload.comment, preview.content || payload.content || '', domainId)}
        ${renderStudioExportedJsonBlock(UI)}`;
      if (onlyDynamic && previewEl.querySelector('[data-aw-w3res-preview="1"]')) previewEl.querySelector('[data-aw-w3res-preview="1"]').innerHTML = html;
      else previewEl.innerHTML = `<div data-aw-w3res-preview="1">${html}</div>`;
      studioBindRawEditorAndDiagnostics({ previewEl, formDiv: previewEl.parentElement, form: rf, domain: domainId, diagnostics, canSave,
        onRawChange: raw => { rf._rawOverrideContent = raw; } });
    }
    function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
      const rf = ensureDraft(), opts = getOpts();
      if (!rf.targetBook && books.length) rf.targetBook = books[0];
      const schema = buildSchema();
      formDiv.innerHTML = `${renderStudioWorldbookSection(rf, books)}${renderSchemaFormHtml(schema, rf)}<div>
        <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-w3res-save="1">保存${label}到所选世界书</button>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-w3res-reset="1">清空表单</button>
        <span class="aw-note-muted" data-aw-dev-status="1">${esc(rf.statusMsg || '')}</span></div>`;
      renderPreview(previewDiv, rf);
      syncBooksAsync(rf);
      bindStudioWorldbookEvents(formDiv, rf, rebuildStudio);
      bindSchemaFormEvents(formDiv, schema, rf, (_values, changedKey) => {
        if (changedKey === 'imageUrl') { rf.imageUrl = studioNormalizeImageUrlInput(rf.imageUrl); studioMarkDirtyPath(rf, 'fields.图鉴配图'); }
        if (changedKey === 'subRegionsText') rf.subRegionIds = parseSubRegionTextToIds(rf.subRegionsText, opts);
        renderPreview(previewDiv, rf, true);
      });
      const reset = formDiv.querySelector('[data-aw-dev-w3res-reset="1"]');
      if (reset) reset.onclick = ev => { ev.stopPropagation(); getUI()[draftKey] = resourceStudioDefaultForm(domainId, rf); rebuildStudio(); };
      const save = formDiv.querySelector('[data-aw-dev-w3res-save="1"]');
      if (save) save.onclick = ev => {
        ev.stopPropagation();
        const payload = buildPayload(rf, false), diagnostics = resourceStudioDiagnostics(domainId, rf, null);
        runStudioSaveTransaction({
          opts,
          domainId,
          form: rf,
          payload,
          formDiv,
          previewDiv,
          setActiveStatus,
          syncSavedEntryToCodex,
          diagnostics,
          formatDiagError: firstErr => firstErr ? firstErr.message : '规则校验未通过',
          defaultErrorMsg: '保存失败',
          formatSuccessMsg: res => `✓ 已${res.replaced ? '更新' : '新增'}${label} ${res.entryName} -> ${res.bookName || res.book || ''}`
        });
      };
    }
    return { id: domainId, ensureDraft, buildPayload, applyEntryToDraft, renderPreview, mountPane,
      buildExportSpec() { const rf = ensureDraft(); return { domain: domainId, entries: [buildPayload(rf, true)], manifest: null, fileName: rf.name || rf.newBookName }; } };
  }
  return resourceStudioBuildPlugin(domainId, deps);
}

const createW3ResourceStudioPlugin = resourceStudioCreateW3ResourceStudioPlugin;

module.exports = { createW3ResourceStudioPlugin };
