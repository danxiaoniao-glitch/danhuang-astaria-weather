const { esc } = require('../host/domUtils');
const { extractShortGradeLabel, formatResourceFragmentSections, renderCodexDetailCard } = require('../units/loreArticleUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  studioNormalizeImageUrlInput,
  studioValidateHttpImageUrl,
  studioRenderImagePreviewHtml,
  studioReadEntryFields,
  studioMarkDirtyPath,
  studioResetAuthoringState,
  studioInspectEntry,
  studioPruneUndefinedRuleLeaves,
  studioComposeContentWithSourceRules,
  studioReadSourceWorldbookTitle,
  studioResolveHydratedName,
  studioResolveSourceEntry,
  studioBuildEntryTitle,
  studioRenderFormatBarHtml,
  studioBindFormatBarEvents,
  studioRenderRawAndDiagnosticsHtml,
  studioBindRawEditorAndDiagnostics,
  studioMountDiagnosticsDom,
  studioFocusRawLine,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents,
  runStudioSaveTransaction,
  resolveStudioBiomeOptions,
  resolveStudioRegionOptions,
  resolveStudioSubRegionOptions,
  resolveSubRegionNamesList,
  parseSubRegionTextToIds,
  xsmRuleDtoMerge,
  xsmRuleDtoGet,
  xsmRuleDtoSet,
  xsmRuleDtoEqual
} = require('./studioShared');
const { REGIONS } = require('../../catalog/geoCatalog');
const { CALENDAR_PERIOD_OPTIONS } = require('../../catalog/calendarCatalog');
const { RESOURCE_AUTHORING_REFRESH_OPTIONS, AUTHORING_ALL_REGIONS_LABEL } = require('../../catalog/authoringCatalog');

function resourceStudioStripEntryHeader(text, name) {
  return String(text || '').replace(/^背后的故事\s*[：:].*(?:\r?\n)/, '')
    .replace(new RegExp(`^${String(name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：][^\\r\\n]*(?:\\r?\\n)?`), '');
}

function resourceStudioCreateW3ResourceStudioPlugin(domainId, deps) {
  const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;
  const RESOURCE_STUDIO_IMAGE_ALIASES = ['图鉴配图', '配图', '插图', '图片'];

  function resourceStudioEnsureRuleUi(form) {
    const r = form._ruleUi || (form._ruleUi = {});
    const defaults = { tempMin: 0, tempMax: 100, moistMin: 0, moistMax: 100, manaMin: 0, manaMax: 100 };
    for (const [key, value] of Object.entries(defaults)) if (!Number.isFinite(Number(r[key]))) r[key] = value;
    return r;
  }

  function resourceStudioResolveBiome(value, opts) {
    const fn = opts?.api?.environment?.biomeLexResolve;
    if (typeof fn === 'function' && typeof value === 'string') return fn(value);
    return null;
  }

  function resourceStudioScanBiomes(value, opts) {
    const fn = opts?.api?.environment?.biomeLexScan;
    if (typeof fn === 'function' && typeof value === 'string') return fn(value);
    return [];
  }

  function resourceStudioParsePeriods(value) {
    const raw = String(value || '').trim();
    if (!raw || /(?:全天|全日|不限)/.test(raw)) return null;
    const aliases = { 清晨: 'morning', 早晨: 'morning', 正午: 'noon', 中午: 'noon', 黄昏: 'dusk', 傍晚: 'dusk', 夜晚: 'night', 夜间: 'night' };
    const ids = CALENDAR_PERIOD_OPTIONS.filter(([id, label]) => raw.includes(id) || raw.includes(label)).map(([id]) => id);
    for (const [label, id] of Object.entries(aliases)) if (raw.includes(label)) ids.push(id);
    return ids.length ? [...new Set(ids)] : null;
  }

  function resourceStudioHydrateRuleUi(form, rule) {
    const r = resourceStudioEnsureRuleUi(form);
    const axes = rule && rule.plantAxisGate && rule.plantAxisGate.axes || {};
    const ranges = { tempMin: axes.temperature?.[0], tempMax: axes.temperature?.[1], moistMin: axes.moisture?.[0], moistMax: axes.moisture?.[1], manaMin: axes.mana?.[0], manaMax: axes.mana?.[1] };
    for (const [key, value] of Object.entries(ranges)) if (Number.isFinite(Number(value))) r[key] = Number(value);
    return r;
  }

  function resourceStudioBuildRulePatch(domainId, form, opts) {
    const isPlant = domainId === 'plant';
    const r = resourceStudioEnsureRuleUi(form);
    const rule = {};
    if (String(form.category || '').trim()) rule.category = String(form.category).trim();
    if (String(form.grade || '').trim()) rule.grade = String(form.grade).trim();
    if (!isPlant && String(form.sourceCreature || '').trim()) rule.sourceCreature = String(form.sourceCreature).trim();
    if (String(form.impactText || '').trim()) rule.impactText = String(form.impactText).trim();
    if (isPlant && String(form.rarityLabel || '').trim()) rule.rarityLabel = String(form.rarityLabel).trim();
    if (String(form.baseWeight || '').trim()) rule.baseWeight = Number(form.baseWeight);
    rule.months = opts?.api?.authoring?.parseMonths?.(form.seasonText) || null;
    rule.periods = resourceStudioParsePeriods(form.periodsText);
    if (String(form.skyText || '').trim()) rule.skyText = String(form.skyText).trim();
    rule.regionIds = !form.allRegions && Array.isArray(form.regionIds) && form.regionIds.length ? form.regionIds.slice() : null;
    rule.subRegionIds = Array.isArray(form.subRegionIds) && form.subRegionIds.length ? form.subRegionIds.slice() : null;
    rule.locationInRegion = String(form.citiesText || '').trim() || null;
    rule.terrainTags = Array.isArray(form.terrains) && form.terrains.length ? form.terrains.slice() : null;
    const axes = {};
    for (const [key, path, minKey, maxKey] of [
      ['temperature', 'plantAxisGate.axes.temperature', 'tempMin', 'tempMax'],
      ['moisture', 'plantAxisGate.axes.moisture', 'moistMin', 'moistMax'],
      ['mana', 'plantAxisGate.axes.mana', 'manaMin', 'manaMax']
    ]) {
      const min = Number(r[minKey]), max = Number(r[maxKey]);
      if ((min > 0 || max < 100) || form._sources?.[path]) axes[key] = [min, max];
      else if (form._sources?.[path]) axes[key] = null;
    }
    if (Object.keys(axes).length) rule.plantAxisGate = { axes };
    return rule;
  }

  function resourceStudioBuildTitle(domainId, form, forEval) {
    const isPlant = domainId === 'plant';
    const cleanName = String(form.name || '').trim() || (forEval ? `示例${isPlant ? '植物' : '材料'}` : '');
    const prefix = isPlant ? '[DLC][植物]' : '[DLC][材料]';
    return studioBuildEntryTitle({
      sourceEntry: form.sourceEntry,
      rawEntry: form.rawEntry,
      fallbackTitle: form.comment,
      hydratedName: form._hydratedSnapshot ? form._hydratedSnapshot.name : '',
      entryPrefix: prefix,
      allowUntaggedComment: true,
      name: cleanName,
      placeholder: '未命名'
    });
  }

  function resourceStudioSyncFormRule(domainId, form) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    resourceStudioEnsureRuleUi(form);
    if (typeof form._rawOverrideContent === 'string') {
      const inspected = studioInspectEntry(domainId, {
        name: form.name,
        comment: resourceStudioBuildTitle(domainId, form, false),
        content: form._rawOverrideContent
      }, opts);
      form.rule = inspected && Object.keys(inspected.explicitRule || {}).length ? xsmRuleDtoMerge(inspected.explicitRule) : null;
      return form.rule;
    }
    const snap = form._hydratedSnapshot;
    const candidate = resourceStudioBuildRulePatch(domainId, form, opts);
    if (!snap) {
      const clean = xsmRuleDtoMerge(candidate);
      studioPruneUndefinedRuleLeaves(clean);
      for (const key of Object.keys(clean)) if (clean[key] === null) delete clean[key];
      if (clean.plantAxisGate) {
        for (const key of Object.keys(clean.plantAxisGate.axes || {})) {
          const range = clean.plantAxisGate.axes[key];
          if (Array.isArray(range) && range[0] <= 0 && range[1] >= 100) delete clean.plantAxisGate.axes[key];
        }
        if (!Object.keys(clean.plantAxisGate.axes || {}).length) delete clean.plantAxisGate;
      }
      form.rule = Object.keys(clean).length ? clean : null;
      return form.rule;
    }
    const changed = (a, b) => !xsmRuleDtoEqual(a, b);
    const pairs = [
      ['category', 'category'], ['grade', 'grade'], ['sourceCreature', 'sourceCreature'], ['impactText', 'impactText'],
      ['rarityLabel', 'rarityLabel'], ['baseWeight', 'baseWeight'], ['seasonText', 'months'], ['periodsText', 'periods'],
      ['skyText', 'skyText'], ['citiesText', 'locationInRegion']
    ];
    for (const [key, path] of pairs) if (changed(form[key] || '', snap[key] || '')) studioMarkDirtyPath(form, path);
    if (Boolean(form.allRegions) !== snap.allRegions || changed(form.regionIds || [], snap.regionIds || [])) studioMarkDirtyPath(form, 'regionIds');
    if (changed(form.subRegionIds || [], snap.subRegionIds || [])) studioMarkDirtyPath(form, 'subRegionIds');
    if (changed(form.terrains || [], snap.terrains || [])) studioMarkDirtyPath(form, 'terrainTags');
    const ru = resourceStudioEnsureRuleUi(snap), r = resourceStudioEnsureRuleUi(form);
    for (const [key, path] of [['tempMin', 'plantAxisGate.axes.temperature'], ['tempMax', 'plantAxisGate.axes.temperature'], ['moistMin', 'plantAxisGate.axes.moisture'], ['moistMax', 'plantAxisGate.axes.moisture'], ['manaMin', 'plantAxisGate.axes.mana'], ['manaMax', 'plantAxisGate.axes.mana']]) {
      if (Number(r[key]) !== Number(ru[key])) studioMarkDirtyPath(form, path);
    }
    const merged = xsmRuleDtoMerge(form._baselineExplicitRule || {});
    for (const path of (form.dirtyPaths || []).filter(p => !p.startsWith('fields.'))) {
      xsmRuleDtoSet(merged, path.split('.'), xsmRuleDtoGet(candidate, path.split('.')));
    }
    studioPruneUndefinedRuleLeaves(merged);
    form.rule = Object.keys(merged).length ? merged : null;
    return form.rule;
  }

  function resourceStudioDefaultForm(domainId, baseBook) {
    const isPlant = domainId === 'plant';
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'existing',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: isPlant ? '《阿斯塔利亚植物拓展》' : '《阿斯塔利亚材料拓展》',
      bindGlobal: false, ruleFormat: 'preserve', dirtyPaths: [], name: '', imageUrl: '',
      category: '', grade: '', refreshMode: '', sourceCreature: '', allRegions: true, regionIds: [],
      subRegionIds: [], subRegionsText: '', citiesText: '', terrains: [], seasonText: '全年皆可', periodsText: '',
      baseWeight: '', rarityLabel: '', impactText: '', skyText: '',
      noteLabel: '', note: '', appearance: '', physicalTraits: '', acquisition: '', usage: '', statusMsg: '',
      _ruleUi: {}, _baselineExplicitRule: {}, _sources: {}, _sourceDiagnostics: [],
      _preservedExtraFields: {}, _preservedExtraLines: [], _topStoryHeader: '', _hydratedSnapshot: null
    };
  }

  function resourceStudioSnapshot(form) {
    const clone = value => Array.isArray(value) ? value.slice() : (value && typeof value === 'object' ? xsmRuleDtoMerge(value) : (typeof value === 'boolean' ? value : String(value == null ? '' : value)));
    return Object.fromEntries(['name', 'imageUrl', 'category', 'grade', 'refreshMode', 'sourceCreature', 'allRegions', 'regionIds', 'terrains',
      'subRegionsText', 'subRegionIds', 'citiesText', 'seasonText', 'periodsText', 'baseWeight', 'rarityLabel', 'impactText', 'skyText',
      'noteLabel', 'note', 'appearance', 'physicalTraits', 'acquisition', 'usage', '_ruleUi']
      .map(key => [key, clone(form[key])]));
  }

  function resourceStudioSource(domainId, entry) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    try { const direct = opts?.api?.authoring?.resolveRawEntry?.(domainId, entry); if (direct) return direct; } catch (e) { /* use supplied source */ }
    const fallbackContent = typeof entry?.content === 'string' && !entry?.rule
      ? entry.content
      : (typeof entry?.sourceContent === 'string' ? entry.sourceContent : undefined);
    return studioResolveSourceEntry(entry, fallbackContent) || null;
  }

  function resourceStudioBuildPayload(domainId, form, forEval) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const isPlant = domainId === 'plant';
    resourceStudioSyncFormRule(domainId, form);
    const cleanName = String(form.name || '').trim() || (forEval ? `示例${isPlant ? '植物' : '材料'}` : '');
    const comment = resourceStudioBuildTitle(domainId, form, forEval);
    if (typeof form._rawOverrideContent === 'string') {
      const inspected = studioInspectEntry(domainId, { name: cleanName, comment, content: form._rawOverrideContent }, opts);
      return { ...form, _rawOverrideContent: undefined, name: cleanName, comment, content: form._rawOverrideContent,
        sourceContent: form._rawOverrideContent, fields: {}, sourceEntry: form.sourceEntry,
        rule: inspected && Object.keys(inspected.explicitRule || {}).length ? xsmRuleDtoMerge(inspected.explicitRule) : null,
        ruleFormat: form.ruleFormat || 'preserve', dirtyPaths: (form.dirtyPaths || []).slice() };
    }
    const snap = form._hydratedSnapshot;
    const managed = ['名称', isPlant ? '植物分类' : '材料分类', '品质与层级', '刷新模式', '来源生物', '出现大区',
      '出现子区', '出现城市-区域', '出现城市/区域', '出现地貌', '时令', '出现时段', '触发时段', '活动时段', '天色前提', '影响', '稀有权重', '基础权重', '生态频率', '生态频度', '背后的故事', '旅人手记', form.noteLabel,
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
    const terrainLabelById = Object.fromEntries(resolveStudioBiomeOptions(opts));
    const terrainText = (form.terrains || []).map(t => terrainLabelById[t] || t).join('、');
    if (terrainText) fields['出现地貌'] = terrainText;
    if (String(form.seasonText || '').trim()) fields['时令'] = String(form.seasonText).trim();
    if (String(form.periodsText || '').trim()) fields['出现时段'] = String(form.periodsText).trim();
    if (String(form.skyText || '').trim()) fields['天色前提'] = String(form.skyText).trim();
    if (String(form.impactText || '').trim()) fields['影响'] = String(form.impactText).trim();
    if (String(form.baseWeight || '').trim()) fields['稀有权重'] = String(form.baseWeight).trim();
    if (isPlant && String(form.rarityLabel || '').trim()) fields['生态频率'] = String(form.rarityLabel).trim();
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
      const pairs = { name: '名称', imageUrl: '图鉴配图', refreshMode: '刷新模式', subRegionsText: '出现子区', note: form.noteLabel || '旅人手记', appearance: '外观特征',
        physicalTraits: '物理性状', acquisition: isPlant ? '获取与生长环境' : '获取与保存方式', usage: '特性与用途' };
      Object.entries(pairs).forEach(([key, field]) => { if (!xsmRuleDtoEqual(form[key] || '', snap[key] || '')) studioMarkDirtyPath(form, `fields.${field}`); });
      if (String(form.noteLabel || '') !== snap.noteLabel) studioMarkDirtyPath(form, `fields.${form.noteLabel || '旅人手记'}`);
    }
    const topHeaderLine = hasTopStory ? (cleanNote ? `背后的故事：“${cleanNote}”` : '') : '';
    const lines = [topHeaderLine, `${cleanName || '未命名'}:`, ...Object.entries(fields).map(([key, value]) => `  ${key}: ${value}`)];
    const pureContent = lines.filter(line => line !== '').join('\n');
    const hasNarrativeDirty = (form.dirtyPaths || []).some(path => path.startsWith('fields.'));
    const content = hasNarrativeDirty && typeof form.sourceContent === 'string'
      ? studioComposeContentWithSourceRules(domainId, form.sourceContent, pureContent, true, opts?.api)
      : (form.sourceContent ?? pureContent);
    return { ...form, name: cleanName, comment, content,
      sourceContent: form.sourceContent, sourceEntry: form.sourceEntry, fields, rule: form.rule || null,
      ruleFormat: form.ruleFormat || 'preserve', dirtyPaths: (form.dirtyPaths || []).slice() };
  }

  function resourceStudioApplyEntry(domainId, form, entry) {
    if (!entry) return form;
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const isPlant = domainId === 'plant';
    const prefix = isPlant ? '[DLC][植物]' : '[DLC][材料]';
    const raw = resourceStudioSource(domainId, entry);
    const sourceContent = typeof raw?.content === 'string' ? raw.content : (entry.sourceContent || entry.body || '');
    const inspectComment = studioReadSourceWorldbookTitle(raw || entry, true)
      || String(entry.title || '').trim()
      || `${prefix}[${entry.name || ''}]`;
    const inspected = opts?.api?.authoring?.inspectEntry
      ? studioInspectEntry(domainId, { ...(raw || entry), comment: inspectComment, content: sourceContent }, opts)
      : null;
    const eff = inspected?.entry || entry;
    const resolvedName = studioResolveHydratedName(entry, eff, prefix);
    const parsed = studioReadEntryFields(getOpts()?.api, domainId, sourceContent, resolvedName, { fallbackText: resourceStudioStripEntryHeader(sourceContent, resolvedName) });
    const fd = Object.assign({}, parsed.fields, entry.fields || {}, eff.fields || {});
    const fresh = resourceStudioDefaultForm(domainId, form);
    fresh.targetBook = entry._world || entry.world || entry.book || form.targetBook || '';
    fresh.name = resolvedName;
    fresh.sourceContent = sourceContent;
    fresh.sourceEntry = raw || undefined;
    fresh._domain = domainId;
    fresh.imageUrl = studioNormalizeImageUrlInput(eff.imageUrl || entry.imageUrl || fd['图鉴配图'] || fd['配图'] || fd['插图'] || fd['图片'] || '');
    fresh.category = fd[isPlant ? '植物分类' : '材料分类'] || eff.classification || entry.category || '';
    fresh.grade = fd['品质与层级'] || eff.grade || entry.grade || '';
    fresh.baseWeight = inspected?.explicitRule?.baseWeight ?? fd['稀有权重'] ?? fd['基础权重'] ?? eff.baseWeight ?? '';
    fresh.rarityLabel = inspected?.explicitRule?.rarityLabel || fd['生态频率'] || fd['生态频度'] || eff.rarityLabel || '';
    fresh.impactText = inspected?.explicitRule?.impactText || fd['影响'] || eff.impactText || '';
    fresh.skyText = inspected?.explicitRule?.skyText || fd['天色前提'] || eff.skyText || '';
    fresh.refreshMode = fd['刷新模式'] || '';
    fresh.sourceCreature = fd['来源生物'] || eff.sourceCreature || '';
    const rawRegionField = String(fd['出现大区'] || '').trim();
    fresh.allRegions = !rawRegionField || /^全大陆/.test(rawRegionField);
    fresh.regionIds = fresh.allRegions ? [] : (Array.isArray(eff.regionIds) && eff.regionIds.length ? eff.regionIds.slice() : REGIONS.filter(r => rawRegionField.includes(r.shortName) || rawRegionField.includes(r.name)).map(r => r.id));
    fresh.subRegionIds = Array.isArray(eff.subRegionIds) ? eff.subRegionIds.slice() : parseSubRegionTextToIds(fd['出现子区'], opts);
    fresh.subRegionsText = fd['出现子区'] || '';
    fresh.citiesText = fd['出现城市-区域'] || fd['出现城市/区域'] || ''; 
    fresh.terrains = Array.isArray(eff.biomeIds) && eff.biomeIds.length
      ? eff.biomeIds.map(id => resourceStudioResolveBiome(id, opts) || id)
      : resourceStudioScanBiomes(fd['出现地貌'], opts);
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
      '出现城市-区域', '出现城市/区域', '出现地貌', '时令', '出现时段', '触发时段', '活动时段', '天色前提', '影响', '稀有权重', '基础权重', '生态频率', '生态频度', '背后的故事', '旅人手记', fresh.noteLabel, '外观特征', '物理性状',
      isPlant ? '获取与生长环境' : '获取与保存方式', '特性与用途', ...RESOURCE_STUDIO_IMAGE_ALIASES]);
    fresh._preservedExtraFields = Object.fromEntries(Object.entries(fd).filter(([key, value]) => !managed.has(key) && value != null && String(value).trim()));
    if (inspected) studioResetAuthoringState(fresh, inspected, raw || entry, opts);
    else {
      fresh._baselineExplicitRule = {};
      fresh._sources = {};
      fresh._sourceDiagnostics = [];
      fresh._sourceFormat = 'plain';
    }
    resourceStudioHydrateRuleUi(fresh, inspected?.explicitRule || eff.rule || entry.rule || {});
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
      resourceStudioEnsureRuleUi(UI[draftKey]);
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
        { key: 'baseWeight', type: 'number', min: 0, step: 'any', label: 'XSM 稀有权重', placeholder: '留空保留原规则', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-w3res-weight="1"' },
        ...(isPlant ? [{ key: 'rarityLabel', type: 'text', label: 'XSM 生态频率', placeholder: '如：偶见 / 罕见', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' }] : []),
        { key: 'impactText', type: 'text', label: 'XSM 影响', placeholder: '如：魔力回升', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'imageUrl', type: 'text', label: '图鉴配图外链', placeholder: 'https://…（直链 URL，留空则无配图）', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'refreshMode', type: 'select', label: '刷新模式', options: RESOURCE_AUTHORING_REFRESH_OPTIONS, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel' },
        ...(!isPlant ? [{ key: 'sourceCreature', type: 'text', label: '来源生物', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' }] : []),
        { key: 'regionIds', type: 'region-select', allKey: 'allRegions', allLabel: AUTHORING_ALL_REGIONS_LABEL, label: '出现大区（多选）', options: resolveStudioRegionOptions(opts) },
        { key: 'subRegionIds', type: 'multiselect', label: '出现子区', options: resolveStudioSubRegionOptions(opts), rowClass: 'aw-dev-row' },
        { key: 'subRegionsText', type: 'text', label: '子区文本补充', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'citiesText', type: 'text', label: '出现城市/区域', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'terrains', type: 'multiselect', label: '出现地貌（19 类多选）', options: resolveStudioBiomeOptions(opts), rowClass: 'aw-dev-row' },
        { key: 'seasonText', type: 'text', label: '时令', placeholder: '全年皆可 / -3月、-4月', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'periodsText', type: 'text', label: '触发时段', placeholder: CALENDAR_PERIOD_OPTIONS.map(([,label])=>label).join('、'), rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'skyText', type: 'text', label: 'XSM 天色前提', placeholder: '如：雨后 / 任意', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        {
          type: 'details-group', open: true,
          summary: 'XSM 植物轴门控（与气象/生物/现象共用结构化规则协议）',
          fields: [{
            type: 'gated-range-group', key: 'w3res_ranges', rowClass: '',
            items: [
              { key: 'w3res_temp', label: '寒暑轴', minKey: '_ruleUi.tempMin', maxKey: '_ruleUi.tempMax', min: 0, max: 100, minAttrs: 'data-aw-dev-w3res-rule-min="temperature"', maxAttrs: 'data-aw-dev-w3res-rule-max="temperature"' },
              { key: 'w3res_moist', label: '水汽轴', minKey: '_ruleUi.moistMin', maxKey: '_ruleUi.moistMax', min: 0, max: 100, minAttrs: 'data-aw-dev-w3res-rule-min="moisture"', maxAttrs: 'data-aw-dev-w3res-rule-max="moisture"' },
              { key: 'w3res_mana', label: '魔力轴', minKey: '_ruleUi.manaMin', maxKey: '_ruleUi.manaMax', min: 0, max: 100, minAttrs: 'data-aw-dev-w3res-rule-min="mana"', maxAttrs: 'data-aw-dev-w3res-rule-max="mana"' }
            ]
          }]
        },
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
      const inspectedPreview = opts.api?.authoring?.inspectEntry?.(domainId, { uid: 0, comment: payload.comment, content: preview.content || payload.content || '' });
      const parsedPreviewEntry = inspectedPreview?.entry || {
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
          <span style="font-weight:700;font-size:calc(11.5px * var(--aw-font-scale, 1));color:var(--theme-primary-bg)">实时图鉴预览（手札）</span>
          <span class="aw-tag-pill">${esc(isPlant ? '植物二创' : '材料二创')}</span>
        </div>
        ${cardHtml}
        ${studioRenderRawAndDiagnosticsHtml(preview.title || payload.comment, preview.content || payload.content || '', domainId, opts.api)}
        ${renderStudioExportedJsonBlock(UI)}`;
      if (onlyDynamic && previewEl.querySelector('[data-aw-w3res-preview="1"]')) previewEl.querySelector('[data-aw-w3res-preview="1"]').innerHTML = html;
      else previewEl.innerHTML = `<div data-aw-w3res-preview="1">${html}</div>`;
      studioBindRawEditorAndDiagnostics({ previewEl, formDiv: previewEl.parentElement, form: rf, domain: domainId, diagnostics, canSave,
        onRawChange: raw => {
          rf._rawOverrideContent = raw;
          const reInspected = studioInspectEntry(domainId, { name: rf.name, comment: payload.comment, content: raw }, opts);
          if (reInspected) {
            rf._baselineExplicitRule = xsmRuleDtoMerge(reInspected.explicitRule || {});
            rf._sourceFormat = reInspected.sourceFormat || 'plain';
            rf._sources = reInspected.sources || {};
            rf._sourceDiagnostics = reInspected.diagnostics || [];
          }
          const nextPreview = opts.api?.authoring?.previewEntry
            ? opts.api.authoring.previewEntry(domainId, buildPayload(rf, true))
            : { content: raw, diagnostics: reInspected?.diagnostics || [], canSave: !(reInspected?.diagnostics || []).some(d => d.severity === 'error') };
          const rawDiv = previewEl.querySelector('[data-aw-dev-raw="1"]');
          if (rawDiv) rawDiv.textContent = nextPreview.content || raw;
          const diagBox = previewEl.querySelector('[data-aw-dev-diagnostics="1"]');
          if (diagBox) studioMountDiagnosticsDom(diagBox, nextPreview.diagnostics || [], line => studioFocusRawLine(previewEl, line));
          rf._lastDiagnostics = nextPreview.diagnostics || [];
          rf._lastCanSave = nextPreview.canSave !== false;
        } });
    }
    function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
      const rf = ensureDraft(), opts = getOpts();
      if (!rf.targetBook && books.length) rf.targetBook = books[0];
      const schema = buildSchema();
      formDiv.innerHTML = `${renderStudioWorldbookSection(rf, books)}${studioRenderFormatBarHtml(rf)}${renderSchemaFormHtml(schema, rf)}<div>
        <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-w3res-save="1">保存${label}到所选世界书</button>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-w3res-reset="1">清空表单</button>
        <span class="aw-note-muted" data-aw-dev-status="1">${esc(rf.statusMsg || '')}</span></div>`;
      renderPreview(previewDiv, rf);
      syncBooksAsync(rf);
      bindStudioWorldbookEvents(formDiv, rf, rebuildStudio);
      studioBindFormatBarEvents(formDiv, rf, () => renderPreview(previewDiv, rf));
      bindSchemaFormEvents(formDiv, schema, rf, (_values, changedKey) => {
        rf._rawOverrideContent = null;
        if (changedKey === 'imageUrl') { rf.imageUrl = studioNormalizeImageUrlInput(rf.imageUrl); studioMarkDirtyPath(rf, 'fields.图鉴配图'); }
        if (changedKey === 'subRegionsText') rf.subRegionIds = parseSubRegionTextToIds(rf.subRegionsText, opts);
        resourceStudioSyncFormRule(domainId, rf);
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
          renderPreview: (pDiv, formObj) => renderPreview(pDiv, formObj),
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
