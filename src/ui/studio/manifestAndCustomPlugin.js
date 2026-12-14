const { esc } = require('../host/domUtils');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const { renderDirectoryTreeHtml } = require('../units/directoryTreeUnit');
const {
  CUSTOM_DOMAIN_FIELD_SLOTS,
  CUSTOM_DOMAIN_LAYOUT_PRESETS,
  inferCustomFieldSlot,
  resolveCustomManifestLayout,
  renderCustomDomainArticleHtml
} = require('../units/loreArticleUnit');
const {
  studioClampNum,
  studioNormalizeImageUrlInput,
  studioReadEntryFields,
  studioReadSourceWorldbookTitle,
  studioResolveHydratedName,
  studioResolveSourceEntry,
  studioBuildEntryTitle,
  triggerStudioJsonDownload,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents,
  runStudioSaveTransaction,
  resolveStudioSubRegionOptions,
  normalizeStudioSubRegionIds
} = require('./studioShared');

const DEFAULT_CUSTOM_ENABLED_SIGNALS = ['axis.temperature', 'axis.moisture', 'axis.mana'];

function deriveDependsOnDomains(enabledSignals, api) {
  const deps = new Set();
  (Array.isArray(enabledSignals) ? enabledSignals : []).forEach(id => {
    if (typeof id !== 'string') return;
    if (id.startsWith('slot.') || id.startsWith('upstream.phenomena')) deps.add('phenology');
    else if (id.startsWith('upstream.weather')) deps.add('weather');
    else if (id.startsWith('upstream.creature')) deps.add('creature');
    else {
      const spec = api?.authoring?.getDomainSignal?.(id);
      if (spec && Array.isArray(spec.dependsOnDomains)) {
        spec.dependsOnDomains.forEach(d => deps.add(d === 'phenomena' ? 'phenology' : d));
      }
    }
  });
  return Array.from(deps);
}

function createManifestAndCustomPlugin(deps) {
  const { getUI, getHost, getOpts, syncSavedEntryToCodex, setActiveStatus, triggerRender } = deps;
  const authoringApi = () => getOpts()?.api?.authoring;
  const getDomainSignal = id => authoringApi()?.getDomainSignal?.(id) || null;
  const listDomainSignals = () => authoringApi()?.listDomainSignals?.() || [];
  const resolveSignalOptions = id => authoringApi()?.resolveSignalOptions?.(id) || [];
  const normalizeCustomRule = raw => authoringApi()?.normalizeCustomRuleValue?.(raw) || {};
  const readAstariaRuleBlock = (content, protocol = 'rules', options = {}) => authoringApi()?.readRuleBlock?.(content, protocol, options) || {};

  function createDefaultManifestForm(baseBook) {
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'new',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: (baseBook && baseBook.newBookName) || '《阿斯塔利亚植物风物拓展》',
      bindGlobal: true,
      id: 'custom_flora',
      label: '植物',
      tabIcon: '',
      entryPrefix: '[DLC][植物]',
      maxItemsPerTurn: 1,
      promptHeader: '当地可见植物风物',
      enabledSignals: [...DEFAULT_CUSTOM_ENABLED_SIGNALS],
      dependsOnDomains: [],
      layout: {
        preset: 'parchment-journal',
        groupByField: '分类',
        subtitleField: '分布地带',
        showNDimRadar: 'auto',
        hideWhenLocked: false
      },
      fields: [
        { key: '分类', label: '分类', type: 'select', options: ['草本', '木本', '菌菇', '水生'], injectOnHere: false, slot: 'pill' },
        { key: '分布地带', label: '分布地带', type: 'text', options: [], injectOnHere: false, slot: 'meta-grid' },
        { key: '外观特征', label: '外观特征', type: 'textarea', options: [], injectOnHere: true, slot: 'section' },
        { key: '采摘与用途', label: '采摘与用途', type: 'textarea', options: [], injectOnHere: true, slot: 'hook' }
      ],
      statusMsg: ''
    };
  }

  function ensureManifestDraft() {
    const UI = getUI();
    if (!UI.devManifestForm) UI.devManifestForm = createDefaultManifestForm(UI.devForm);
    const mf = UI.devManifestForm;
    if (!Array.isArray(mf.enabledSignals)) {
      mf.enabledSignals = [...DEFAULT_CUSTOM_ENABLED_SIGNALS];
    }
    if (!mf.layout || typeof mf.layout !== 'object' || Array.isArray(mf.layout)) {
      const inferred = resolveCustomManifestLayout(mf);
      mf.layout = {
        preset: inferred.preset,
        groupByField: inferred.groupByField,
        subtitleField: inferred.subtitleField,
        showNDimRadar: inferred.showNDimRadar,
        hideWhenLocked: inferred.hideWhenLocked
      };
    }
    if (Array.isArray(mf.fields)) {
      mf.fields.forEach((fd, idx) => {
        if (fd && !fd.slot) fd.slot = inferCustomFieldSlot(fd, idx, mf.fields);
      });
    }
    mf.dependsOnDomains = deriveDependsOnDomains(mf.enabledSignals, getOpts()?.api);
    return mf;
  }

  function buildCleanManifest(mf) {
    const id = String(mf.id || '').trim();
    const label = String(mf.label || '').trim() || '自定义域';
    const tabIcon = String(mf.tabIcon || '').trim();
    const entryPrefix = String(mf.entryPrefix || `[DLC][${label}]`).trim();
    const maxItemsPerTurn = Math.min(2, Math.max(1, Number(mf.maxItemsPerTurn) || 1));
    const promptHeader = String(mf.promptHeader || `当地可见${label}`).trim();
    const rawFields = (Array.isArray(mf.fields) ? mf.fields : []).filter(fd => fd && String(fd.key || '').trim());
    const fields = rawFields.map((fd, idx) => {
      const type = ['text', 'textarea', 'select', 'number'].includes(fd.type) ? fd.type : 'text';
      const slot = inferCustomFieldSlot(fd, idx, rawFields);
      const out = {
        key: String(fd.key).trim(),
        label: String(fd.label || fd.key).trim(),
        type,
        injectOnHere: Boolean(fd.injectOnHere),
        slot
      };
      if (type === 'select') {
        out.options = Array.isArray(fd.options)
          ? fd.options.map(s => String(s).trim()).filter(Boolean)
          : String(fd.options || '').split(/[,，/\n]/).map(s => s.trim()).filter(Boolean);
      }
      return out;
    });
    const enabledSignals = Array.isArray(mf.enabledSignals) && mf.enabledSignals.length
      ? [...new Set(mf.enabledSignals.filter(s => typeof s === 'string' && s.trim()))]
      : [...DEFAULT_CUSTOM_ENABLED_SIGNALS];
    const dependsOnDomains = deriveDependsOnDomains(enabledSignals, getOpts()?.api);
    const resolvedLayout = resolveCustomManifestLayout({ fields, layout: mf.layout });
    const validFieldKeys = new Set(fields.map(f => f.key));
    const layout = {
      preset: resolvedLayout.preset,
      groupByField: validFieldKeys.has(resolvedLayout.groupByField) ? resolvedLayout.groupByField : '',
      subtitleField: validFieldKeys.has(resolvedLayout.subtitleField) ? resolvedLayout.subtitleField : '',
      showNDimRadar: resolvedLayout.showNDimRadar,
      hideWhenLocked: Boolean(resolvedLayout.hideWhenLocked)
    };
    return {
      id,
      label,
      tabIcon,
      entryPrefix,
      maxItemsPerTurn,
      promptHeader,
      enabledSignals,
      dependsOnDomains,
      layout,
      fields
    };
  }

  function createEmptySignalUi() {
    return {
      ranges: {},
      in: {},
      flags: {},
      upstream: {},
      weight: ''
    };
  }

  function ensureCustomSignalUi(xf, meta) {
    if (!xf._signalUi || typeof xf._signalUi !== 'object') {
      xf._signalUi = createEmptySignalUi();
    }
    const s = xf._signalUi;
    if (!s.ranges || typeof s.ranges !== 'object') s.ranges = {};
    if (!s.in || typeof s.in !== 'object') s.in = {};
    if (!s.flags || typeof s.flags !== 'object') s.flags = {};
    if (!s.upstream || typeof s.upstream !== 'object') s.upstream = {};
    if (s.weight == null) s.weight = '';

    const sigIds = Array.isArray(meta && meta.enabledSignals) && meta.enabledSignals.length
      ? meta.enabledSignals
      : DEFAULT_CUSTOM_ENABLED_SIGNALS;
    sigIds.forEach(sigId => {
      const spec = getDomainSignal(sigId);
      if (!spec) return;
      if (spec.kind === 'range') {
        const sMin = Number.isFinite(spec.min) ? spec.min : 0;
        const sMax = Number.isFinite(spec.max) ? spec.max : 100;
        if (!s.ranges[sigId] || typeof s.ranges[sigId] !== 'object') {
          s.ranges[sigId] = { enabled: false, min: sMin, max: sMax };
        }
      } else if (spec.kind === 'enum-multi') {
        if (!Array.isArray(s.in[sigId])) s.in[sigId] = [];
      } else if (spec.kind === 'flags') {
        if (!Array.isArray(s.flags[sigId])) s.flags[sigId] = [];
      } else if (spec.kind === 'tag-match' || spec.kind === 'keyword-any') {
        if (typeof s.upstream[sigId] !== 'string') {
          s.upstream[sigId] = Array.isArray(s.upstream[sigId]) ? s.upstream[sigId].join(', ') : '';
        }
      }
    });
    return s;
  }

  function ensureCustomDomainDraft(domainId, meta) {
    const UI = getUI();
    if (!UI.devCustomForms) UI.devCustomForms = {};
    if (!UI.devCustomForms[domainId]) {
      const baseBook = UI.devForm || {};
      const fieldMap = {};
      ((meta && meta.fields) || []).forEach(fd => {
        fieldMap[fd.key] = fd.type === 'select' && Array.isArray(fd.options) && fd.options.length ? fd.options[0] : '';
      });
      UI.devCustomForms[domainId] = {
        bookMode: baseBook.bookMode || 'existing',
        targetBook: baseBook.targetBook || (meta && meta.book) || '',
        newBookName: `《阿斯塔利亚${(meta && meta.label) || domainId}拓展》`,
        bindGlobal: Boolean(baseBook.bindGlobal),
        name: '',
        fields: fieldMap,
        tempMin: 0,
        tempMax: 100,
        moistMin: 0,
        moistMax: 100,
        magicMin: 0,
        magicMax: 100,
        _signalUi: createEmptySignalUi(),
        statusMsg: ''
      };
    }
    const xf = UI.devCustomForms[domainId];
    ((meta && meta.fields) || []).forEach(fd => {
      if (xf.fields[fd.key] == null) {
        xf.fields[fd.key] = fd.type === 'select' && Array.isArray(fd.options) && fd.options.length ? fd.options[0] : '';
      }
    });
    ensureCustomSignalUi(xf, meta);
    return xf;
  }

  function applyEntryToManifestDraft(entry) {
    const mf = ensureManifestDraft();
    if (!entry || typeof entry !== 'object') return mf;
    const src = (entry._manifest && typeof entry._manifest === 'object') ? entry._manifest : entry;
    mf.sourceEntry = src.sourceEntry || src.rawEntry || undefined;
    mf.rawEntry = src.rawEntry || undefined;
    mf.comment = src.comment || '';
    Object.assign(mf, src);
    mf._hydratedLabel = String(src._hydratedLabel != null ? src._hydratedLabel : (src.label || '')).trim();
    return mf;
  }

  function buildManifestExportEntry(mf, cleanOverride) {
    const clean = cleanOverride || buildCleanManifest(mf);
    const manifestTitle = studioBuildEntryTitle({
      sourceEntry: mf && mf.sourceEntry,
      rawEntry: mf && mf.rawEntry,
      fallbackTitle: (mf && mf.comment) || '',
      hydratedName: (mf && mf._hydratedLabel) || '',
      entryPrefix: '[DLC][系统定义]',
      name: clean.label,
      placeholder: '自定义域'
    });
    const hasSrc = Boolean(mf && mf.sourceEntry && typeof mf.sourceEntry === 'object');
    const normalizedSource = hasSrc ? {
      ...mf.sourceEntry,
      disable: typeof mf.sourceEntry.disable === 'boolean' ? mf.sourceEntry.disable : true,
      enabled: typeof mf.sourceEntry.enabled === 'boolean' ? mf.sourceEntry.enabled : false,
      constant: typeof mf.sourceEntry.constant === 'boolean' ? mf.sourceEntry.constant : false,
      key: Array.isArray(mf.sourceEntry.key) ? mf.sourceEntry.key : []
    } : undefined;
    return {
      uid: 0,
      name: manifestTitle,
      comment: manifestTitle,
      disable: normalizedSource ? normalizedSource.disable : true,
      enabled: normalizedSource ? normalizedSource.enabled : false,
      constant: normalizedSource ? normalizedSource.constant : false,
      key: normalizedSource ? normalizedSource.key : [],
      content: `<%# astaria-domain-manifest:v1\n${JSON.stringify(clean, null, 2)}\n%>`,
      ...(normalizedSource ? { sourceEntry: normalizedSource } : {})
    };
  }

  function applyEntryToCustomDraft(domainId, entry, meta) {
    const effectiveMeta = Object.assign(
      {},
      meta || {},
      (entry && entry._manifest && typeof entry._manifest === 'object') ? entry._manifest : {}
    );
    const xf = ensureCustomDomainDraft(domainId, effectiveMeta);
    if (!entry) return xf;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) xf.targetBook = srcBook;
    const prefix = (effectiveMeta && effectiveMeta.entryPrefix) || `[DLC][${(effectiveMeta && effectiveMeta.label) || domainId}]`;
    xf.name = studioResolveHydratedName(entry, null, prefix);
    const rawBody = entry.body || entry.content || (entry.rawEntry && entry.rawEntry.content) || (entry.sourceEntry && entry.sourceEntry.content) || entry.sourceContent || '';
    const parsed = studioReadEntryFields(getOpts()?.api, domainId, rawBody, xf.name || '');
    const srcFields = Object.assign({}, parsed.fields, entry.fields || {});
    xf._manifest = effectiveMeta;
    xf.rawEntry = entry.rawEntry || undefined;
    xf.sourceContent = rawBody;
    xf.sourceEntry = studioResolveSourceEntry(entry, rawBody);
    xf.comment = studioReadSourceWorldbookTitle(xf.sourceEntry || entry, false) || '';
    xf._hydratedName = xf.name;
    const declaredKeys = new Set(((effectiveMeta && effectiveMeta.fields) || []).map(fd => fd.key));
    xf._preservedExtraFields = Object.fromEntries(Object.entries(srcFields).filter(([key, value]) => !declaredKeys.has(key) && value != null && String(value).trim()));
    ((effectiveMeta && effectiveMeta.fields) || []).forEach(fd => {
      if (srcFields[fd.key] != null) xf.fields[fd.key] = String(srcFields[fd.key]);
      else xf.fields[fd.key] = fd.type === 'select' && Array.isArray(fd.options) && fd.options.length ? fd.options[0] : '';
      if (/图鉴配图|配图|插图|图片|image|img|icon/i.test(fd.key) || fd.slot === 'illustration') {
        xf.fields[fd.key] = studioNormalizeImageUrlInput(xf.fields[fd.key]);
      }
    });

    xf.tempMin = 0;
    xf.tempMax = 100;
    xf.moistMin = 0;
    xf.moistMax = 100;
    xf.magicMin = 0;
    xf.magicMax = 100;
    xf._signalUi = createEmptySignalUi();
    const s = ensureCustomSignalUi(xf, effectiveMeta);

    const rawRuleBlock = (entry.rule && typeof entry.rule === 'object')
      ? entry.rule
      : ((entry.rules && typeof entry.rules === 'object')
        ? entry.rules
        : (readAstariaRuleBlock(rawBody, 'custom-rules') || readAstariaRuleBlock(rawBody, 'rules') || {}));
    const norm = normalizeCustomRule(rawRuleBlock);

    Object.entries(norm.ranges || {}).forEach(([sigId, pair]) => {
      if (!Array.isArray(pair) || pair.length < 2) return;
      const spec = getDomainSignal(sigId);
      const sMin = spec && Number.isFinite(spec.min) ? spec.min : 0;
      const sMax = spec && Number.isFinite(spec.max) ? spec.max : 100;
      const lo = studioClampNum(pair[0], sMin, sMax, sMin);
      const hi = studioClampNum(pair[1], lo, sMax, sMax);
      s.ranges[sigId] = { enabled: true, min: lo, max: hi };
      if (sigId === 'axis.temperature') { xf.tempMin = lo; xf.tempMax = hi; }
      else if (sigId === 'axis.moisture') { xf.moistMin = lo; xf.moistMax = hi; }
      else if (sigId === 'axis.mana') { xf.magicMin = lo; xf.magicMax = hi; }
    });

    Object.entries(norm.in || {}).forEach(([sigId, vals]) => {
      if (Array.isArray(vals)) s.in[sigId] = vals.slice();
    });
    Object.entries(norm.flags || {}).forEach(([sigId, vals]) => {
      if (Array.isArray(vals)) s.flags[sigId] = vals.slice();
    });
    Object.entries(norm.upstream || {}).forEach(([sigId, vals]) => {
      if (Array.isArray(vals)) s.upstream[sigId] = vals.join(', ');
      else if (typeof vals === 'string') s.upstream[sigId] = vals;
    });

    if (rawRuleBlock && rawRuleBlock.weight != null && Number.isFinite(Number(rawRuleBlock.weight)) && Number(rawRuleBlock.weight) > 0) {
      s.weight = String(Number(rawRuleBlock.weight));
    }

    return xf;
  }

  function buildCustomDomainRule(xf, meta) {
    const s = ensureCustomSignalUi(xf, meta);
    const ranges = {};
    const inMap = {};
    const flags = {};
    const upstream = {};

    // Legacy compatibility if caller modified xf.tempMin / moistMin / magicMin directly
    const legacyAxes = [
      ['axis.temperature', xf.tempMin, xf.tempMax],
      ['axis.moisture', xf.moistMin, xf.moistMax],
      ['axis.mana', xf.magicMin, xf.magicMax]
    ];
    legacyAxes.forEach(([sigId, lo, hi]) => {
      const cur = s.ranges[sigId];
      if ((!cur || !cur.enabled) && ((Number.isFinite(lo) && lo > 0) || (Number.isFinite(hi) && hi < 100))) {
        ranges[sigId] = [studioClampNum(lo, 0, 100, 0), studioClampNum(hi, 0, 100, 100)];
      }
    });

    Object.entries(s.ranges || {}).forEach(([sigId, g]) => {
      if (!g || !g.enabled) return;
      const spec = getDomainSignal(sigId);
      const sMin = spec && Number.isFinite(spec.min) ? spec.min : 0;
      const sMax = spec && Number.isFinite(spec.max) ? spec.max : 100;
      const lo = studioClampNum(g.min, sMin, sMax, sMin);
      const hi = studioClampNum(g.max, lo, sMax, sMax);
      ranges[sigId] = [lo, hi];
    });

    Object.entries(s.in || {}).forEach(([sigId, list]) => {
      if (Array.isArray(list) && list.length > 0) {
        if (sigId === 'geo.subRegions') {
          const normSubs = normalizeStudioSubRegionIds(list, typeof getOpts === 'function' ? getOpts() : null);
          if (normSubs.length > 0) inMap[sigId] = normSubs;
        } else {
          inMap[sigId] = list.slice();
        }
      }
    });

    Object.entries(s.flags || {}).forEach(([sigId, list]) => {
      if (Array.isArray(list) && list.length > 0) {
        flags[sigId] = list.slice();
      }
    });

    Object.entries(s.upstream || {}).forEach(([sigId, rawStr]) => {
      const tokens = Array.isArray(rawStr)
        ? rawStr.map(x => String(x).trim()).filter(Boolean)
        : String(rawStr || '').split(/[,，;；\n]+/).map(x => x.trim()).filter(Boolean);
      if (tokens.length > 0) {
        upstream[sigId] = tokens;
      }
    });

    const rule = {};
    const numW = String(s.weight != null ? s.weight : '').trim() === '' ? NaN : Number(s.weight);
    if (Number.isFinite(numW) && numW > 0) {
      rule.weight = numW;
    }
    if (Object.keys(ranges).length > 0) rule.ranges = ranges;
    if (Object.keys(inMap).length > 0) rule.in = inMap;
    if (Object.keys(flags).length > 0) rule.flags = flags;
    if (Object.keys(upstream).length > 0) rule.upstream = upstream;

    return Object.keys(rule).length > 0 ? rule : null;
  }

  function buildCustomDomainPayload(domainId, xf, meta, forEval) {
    const cleanName = String(xf.name || '').trim() || (forEval ? `示例${(meta && meta.label) || '词条'}` : '');
    const prefix = (meta && meta.entryPrefix) || `[DLC][${(meta && meta.label) || domainId}]`;
    const rule = buildCustomDomainRule(xf, meta);
    const declared = Object.assign({}, xf.fields || {});
    ((meta && meta.fields) || []).forEach(fd => {
      if (/图鉴配图|配图|插图|图片|image|img|icon/i.test(fd.key) || fd.slot === 'illustration') {
        declared[fd.key] = studioNormalizeImageUrlInput(declared[fd.key]);
      }
    });
    const extra = Object.assign({}, xf._preservedExtraFields || {});
    Object.keys(extra).forEach(key => { if (Object.hasOwn(declared, key)) delete extra[key]; });
    const contentLines = Object.entries({ ...declared, ...extra }).filter(([, value]) => value != null && String(value).trim()).map(([key, value]) => `  ${key}: ${value}`);
    const content = contentLines.length ? [`${cleanName || '未命名词条'}:`, ...contentLines].join('\n') : undefined;
    const comment = studioBuildEntryTitle({
      sourceEntry: xf.sourceEntry,
      rawEntry: xf.rawEntry,
      fallbackTitle: xf.comment,
      hydratedName: xf._hydratedName || '',
      entryPrefix: prefix,
      name: cleanName,
      placeholder: '未命名词条'
    });
    return {
      bookMode: xf.bookMode,
      targetBook: xf.targetBook,
      newBookName: xf.newBookName,
      bindGlobal: xf.bindGlobal,
      name: cleanName,
      comment,
      content,
      sourceContent: xf.sourceContent,
      sourceEntry: xf.sourceEntry,
      fields: declared,
      rule
    };
  }

  function renderJournalSimBlock(cleanManifest, sampleEntry) {
    const layout = resolveCustomManifestLayout(cleanManifest);
    const grpVal = (layout.groupByField && sampleEntry.fields)
      ? (String(sampleEntry.fields[layout.groupByField] || '').trim() || '默认分组')
      : '';
    const subVal = (layout.subtitleField && sampleEntry.fields)
      ? String(sampleEntry.fields[layout.subtitleField] || '').trim()
      : '';
    const dirItem = {
      id: sampleEntry.name || 'sample_1',
      groupId: grpVal || undefined,
      active: true,
      title: sampleEntry.name || `示例${cleanManifest.label || '词条'}`,
      subtitle: subVal,
      badgeHtml: '<span class="aw-tag-pill">已选中</span>'
    };
    const dirHtml = layout.groupByField
      ? renderDirectoryTreeHtml({
        mode: 'grouped-tree',
        groups: [{ id: grpVal || '默认分组', label: grpVal || '默认分组', count: 1, items: [dirItem] }],
        items: []
      })
      : renderDirectoryTreeHtml({
        mode: 'flat',
        items: [dirItem]
      });
    const articleHtml = renderCustomDomainArticleHtml(cleanManifest, sampleEntry, {
      preset: layout.preset,
      isLocked: false
    });
    return `<div class="aw-dev-journal-sim" data-aw-dev-journal-sim="1">
      <div style="pointer-events:none">${dirHtml}</div>
      <div class="aw-lore-sec" style="border-style:solid;padding:8px 10px">
        <div class="aw-card-title"><span>${esc(sampleEntry.name || `示例${cleanManifest.label || '词条'}`)}</span><span class="aw-tag-pill">手账实景</span></div>
        ${articleHtml}
      </div>
    </div>`;
  }

  function renderPreviewModeTabsHtml(mode) {
    const cur = mode === 'form' ? 'form' : 'journal';
    return `<div class="aw-chip-row" data-aw-dev-preview-tabs="1">
      <button type="button" class="aw-chip ${cur === 'form' ? 'aw-chip--on' : ''}" data-aw-dev-preview-mode="form" aria-pressed="${cur === 'form' ? 'true' : 'false'}">表单结构预览</button>
      <button type="button" class="aw-chip ${cur === 'journal' ? 'aw-chip--on' : ''}" data-aw-dev-preview-mode="journal" aria-pressed="${cur === 'journal' ? 'true' : 'false'}">手账图鉴实景预览</button>
    </div>`;
  }

  function bindPreviewModeTabs(previewEl, UI, onSwitch) {
    if (!previewEl || typeof previewEl.querySelectorAll !== 'function') return;
    previewEl.querySelectorAll('[data-aw-dev-preview-mode]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nextMode = btn.getAttribute('data-aw-dev-preview-mode');
        if (nextMode) {
          UI.devCustomPreviewMode = nextMode;
          onSwitch();
        }
      };
    });
  }

  function renderManifestPreview(previewEl, mf) {
    if (!previewEl) return;
    const UI = getUI();
    const clean = buildCleanManifest(mf);
    const idOk = /^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id);
    const entryTitle = studioBuildEntryTitle({
      sourceEntry: mf.sourceEntry,
      rawEntry: mf.rawEntry,
      fallbackTitle: mf.comment,
      hydratedName: mf._hydratedLabel || '',
      entryPrefix: '[DLC][系统定义]',
      name: clean.label,
      placeholder: '自定义域'
    });
    const rawContent = `<%# astaria-domain-manifest:v1\n${JSON.stringify(clean, null, 2)}\n%>`;
    const sampleVals = Object.fromEntries(clean.fields.map(fd => [
      fd.key,
      fd.type === 'select'
        ? ((fd.options || [])[0] || '示例分类')
        : (fd.slot === 'illustration'
          ? ''
          : `示例${fd.label || fd.key}内容描写`)
    ]));
    const previewMode = UI.devCustomPreviewMode === 'form' ? 'form' : 'journal';

    const modeBodyHtml = previewMode === 'form'
      ? `<div class="aw-lore-sec" style="border-style:solid;padding:8px 10px" data-aw-dev-preview-pane="form">
          <div class="aw-sec-label">生成的词条表单预览（${esc(clean.tabIcon)} ${esc(clean.label)}二创）</div>
          <div style="pointer-events:none;opacity:0.88">${renderSchemaFormHtml(clean.fields, sampleVals)}</div>
        </div>`
      : `<div data-aw-dev-preview-pane="journal">
          <div class="aw-sec-label" style="margin-bottom:4px">手账图鉴左树右卷实景预览（布局: ${esc(clean.layout.preset)} · 分组: ${esc(clean.layout.groupByField || '平铺')}）</div>
          ${renderJournalSimBlock(clean, { name: `示例${clean.label}`, fields: sampleVals })}
        </div>`;

    previewEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <b style="font-size:12px">第 0 号元词条与手账编排实时预览</b>
        <span class="aw-tag-pill ${idOk ? '' : 'aw-tag-pill--warn'}">${idOk ? `✓ 域ID合法: ${esc(clean.id)}` : '✕ 域ID须以 custom_ 开头'}</span>
      </div>
      ${renderPreviewModeTabsHtml(previewMode)}
      ${modeBodyHtml}
      <div class="aw-dev-guard-card">
        <div style="font-weight:700;margin-bottom:3px">有边界开放 · 四道 Prompt 硬护栏说明</div>
        <ul class="aw-dev-mini-ul">
          <li><b>共享唯一扩展汇总槽</b>：所有自建域仅汇入 <code>[DLC][扩展][前端自定义域汇总注入]</code>，不污染主天象/魔物/现象槽位。</li>
          <li><b>单域硬上限 &lt;= 200 Tokens</b>：超出部分在引擎汇编层自动截断，防止单域刷屏。</li>
          <li><b>全部自建域汇总 &lt;= 450 Tokens 熔断</b>：全局总预算硬熔断，守护上下文窗口。</li>
          <li><b>纯底盘留白总闸统管</b>：所有自建域默认 <code>skipSamplingInPureChassis: true</code>，纯底盘模式下自动静默。</li>
        </ul>
      </div>
      <div><div class="aw-sec-label">即将写入世界书的 uid: 0 元词条（标题: ${esc(entryTitle)}）</div><div class="aw-dev-raw">${esc(rawContent)}</div></div>
      ${renderStudioExportedJsonBlock(UI)}
    `;

    bindPreviewModeTabs(previewEl, UI, () => renderManifestPreview(previewEl, mf));
  }

  function renderCustomDomainPreview(previewEl, domainId, xf, meta) {
    if (!previewEl) return;
    const UI = getUI();
    const opts = getOpts();
    const payload = buildCustomDomainPayload(domainId, xf, meta, true);
    const preview = opts.api?.authoring?.previewEntry
      ? opts.api.authoring.previewEntry(domainId, payload)
      : { title: payload.comment, content: '' };

    let live = null;
    if (opts.api?.authoring?.evaluateDraftLive) {
      try {
        live = opts.api.authoring.evaluateDraftLive(domainId, payload);
      } catch (e) {
        live = null;
      }
    }

    const isActive = live ? Boolean(live.active) : true;
    const liveWeight = live && Number.isFinite(Number(live.weight)) ? Number(live.weight) : (payload.rule?.weight || 1);
    const liveResultsHtml = (live && Array.isArray(live.results) && live.results.length)
      ? `<div class="aw-chip-row" style="margin-top:4px">${live.results.map(r => {
        const spec = getDomainSignal(r.id);
        const lbl = (spec && spec.label) || r.id;
        return `<span class="aw-lore-chip" style="color:${r.matched ? '#2f6f4e' : '#b45309'}" data-aw-dev-x-res="${esc(r.id)}">${r.matched ? '✓' : '✕'} ${esc(lbl)}</span>`;
      }).join('')}</div>`
      : '<div class="aw-note-muted" style="margin-top:3px">当前未设置显式门控条件（默认全环境放行）。</div>';

    const previewMode = UI.devCustomPreviewMode === 'form' ? 'form' : 'journal';
    const fieldsHtml = ((meta && meta.fields) || []).map(fd =>
      `<div><b>${esc(fd.label || fd.key)} <span class="aw-note-muted">[${esc(fd.slot || inferCustomFieldSlot(fd, 0, meta.fields))}]</span>：</b>${esc(xf.fields[fd.key] || '（未填）')}</div>`
    ).join('');

    const modeBodyHtml = previewMode === 'form'
      ? `<div class="aw-lore-sec aw-codex-reader--${esc(UI.codexTheme || 'journal')}" style="border-style:solid" data-aw-dev-preview-pane="form">
          <div class="aw-card-title"><span>${esc(xf.name || '未命名词条')}</span></div>
          <div class="aw-dev-preview-kv">${fieldsHtml}</div>
        </div>`
      : `<div data-aw-dev-preview-pane="journal">
          ${renderJournalSimBlock(meta, { name: xf.name || '未命名词条', fields: xf.fields })}
        </div>`;

    previewEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <b style="font-size:12px">${esc((meta && meta.label) || domainId)} 词条实时预览</b>
        <span class="aw-dev-active-badge ${isActive ? 'is-active' : ''}" data-aw-dev-x-active="${isActive ? '1' : '0'}">${isActive ? '✓ 当前环境下条件满足' : '○ 当前环境下未达门控'} · 权重 ×${esc(Number(liveWeight).toFixed(2))}</span>
      </div>
      <div class="aw-lore-sec" style="border-style:solid;padding:6px 8px;font-size:calc(10.5px * var(--aw-font-scale, 1))" data-aw-dev-x-live="1">
        <b>信号门控实时验算</b>
        ${liveResultsHtml}
      </div>
      ${renderPreviewModeTabsHtml(previewMode)}
      ${modeBodyHtml}
      <div><div class="aw-sec-label">即将写入世界书的标准原文（标题: ${esc(preview.title || payload.comment)}）</div><div class="aw-dev-raw">${esc(preview.content || '')}</div></div>
      ${renderStudioExportedJsonBlock(UI)}
    `;

    bindPreviewModeTabs(previewEl, UI, () => renderCustomDomainPreview(previewEl, domainId, xf, meta));
  }

  const MANIFEST_HEADER_SCHEMA = [
    {
      type: 'grid',
      columns: '1.1fr 0.9fr 0.6fr',
      fields: [
        { key: 'id', type: 'text', label: '域 ID（须 custom_ 开头）', placeholder: 'custom_flora', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="id"' },
        { key: 'label', type: 'text', label: '展示名称', placeholder: '植物', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="label"' },
        { key: 'tabIcon', type: 'text', label: 'Tab 标记', placeholder: '选填', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="tabIcon"' }
      ]
    },
    {
      type: 'grid',
      columns: '1fr 0.6fr 1.2fr',
      fields: [
        { key: 'entryPrefix', type: 'text', label: '词条标题前缀', placeholder: '[DLC][植物]', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="entryPrefix"' },
        { key: 'maxItemsPerTurn', type: 'select', label: '每楼最多抽几条', options: [['1', '1 条'], ['2', '2 条']], rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-m-sel="maxItemsPerTurn"' },
        { key: 'promptHeader', type: 'text', label: 'Prompt 汇总小标题', placeholder: '当地可见植物风物', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="promptHeader"' }
      ]
    }
  ];

  function renderManifestSignalSelectorHtml(mf, opts) {
    const allSignals = (opts.api?.authoring?.listDomainSignals ? opts.api.authoring.listDomainSignals() : listDomainSignals()) || [];
    const presets = authoringApi()?.getDomainSignalPresets?.() || {};
    const enabledSet = new Set(Array.isArray(mf.enabledSignals) ? mf.enabledSignals : DEFAULT_CUSTOM_ENABLED_SIGNALS);

    const groups = [
      { key: 'x1', title: 'A. 连续状态量（环境轴与现象五槽）', items: allSignals.filter(s => s.kind === 'range' && s.stage !== 'v2.1') },
      { key: 'mn', title: 'B. 时空、地域、天色与天文元条件', items: allSignals.filter(s => (s.kind === 'enum-multi' || s.kind === 'flags') && !s.id.startsWith('upstream.')) },
      { key: 'xn', title: 'C. 跨系统上游联动与对话关键词', items: allSignals.filter(s => s.id.startsWith('upstream.') || s.id.startsWith('context.')) },
      { key: 'v21', title: 'D. 生态预留动态槽', items: allSignals.filter(s => s.stage === 'v2.1') }
    ];

    const presetBtnsHtml = Object.keys(presets).map(pName =>
      `<button type="button" class="aw-chip" data-aw-dev-m-preset="${esc(pName)}">${esc(pName)}</button>`
    ).join('');

    const groupsHtml = groups.filter(g => g.items.length > 0).map(g => {
      const checksHtml = g.items.map(spec => {
        const checked = enabledSet.has(spec.id);
        const v21Badge = spec.stage === 'v2.1' ? ' <span class="aw-tag-pill" style="font-size:calc(9px * var(--aw-font-scale, 1));padding:0 4px">v2.1</span>' : '';
        return `<label class="aw-chip ${checked ? 'aw-chip--on' : ''}" style="cursor:pointer;display:inline-flex;align-items:center;gap:4px">
          <input type="checkbox" data-aw-dev-m-signal="${esc(spec.id)}" ${checked ? 'checked' : ''} style="margin:0">
          <span>${esc(spec.label)}${v21Badge}</span>
        </label>`;
      }).join('');
      return `<div class="aw-dev-sig-group">
        <div class="aw-dev-sig-group-title">${esc(g.title)}</div>
        <div class="aw-chip-row">${checksHtml}</div>
      </div>`;
    }).join('');

    const depsList = deriveDependsOnDomains(Array.from(enabledSet), getOpts()?.api);
    return `<details class="aw-dev-rule-box" data-aw-dev-m-signals-box="1" open>
      <summary>本域启用的触发条件维度（已选 ${enabledSet.size} 项 · 写词条时自动生成控件）</summary>
      <div class="aw-dev-rule-body">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
          <span class="aw-note-muted">一键模板预设：</span>
          <div class="aw-chip-row">${presetBtnsHtml}</div>
        </div>
        ${groupsHtml}
        <div class="aw-note-muted" data-aw-dev-m-deps="1">自动推导上游域依赖：<b>${esc(depsList.length ? depsList.join(', ') : '无（独立环境域）')}</b></div>
      </div>
    </details>`;
  }

  function renderManifestLayoutConfigHtml(mf) {
    const layout = resolveCustomManifestLayout(mf);
    const fieldOpts = (Array.isArray(mf.fields) ? mf.fields : []).filter(f => f && String(f.key || '').trim());
    const presetOptsHtml = CUSTOM_DOMAIN_LAYOUT_PRESETS.map(([val, lbl]) =>
      `<option value="${esc(val)}" ${layout.preset === val ? 'selected' : ''}>${esc(lbl)}</option>`
    ).join('');
    const groupOptsHtml = `<option value="" ${!layout.groupByField ? 'selected' : ''}>（不分组 · 平铺列表）</option>` +
      fieldOpts.map(f => `<option value="${esc(f.key)}" ${layout.groupByField === f.key ? 'selected' : ''}>${esc(f.label || f.key)}</option>`).join('');
    const subOptsHtml = `<option value="" ${!layout.subtitleField ? 'selected' : ''}>（无副标题）</option>` +
      fieldOpts.map(f => `<option value="${esc(f.key)}" ${layout.subtitleField === f.key ? 'selected' : ''}>${esc(f.label || f.key)}</option>`).join('');
    const radarOptsHtml = [
      ['auto', '自动（有门限即显示）'],
      ['always', '始终显示'],
      ['none', '隐藏状态仪']
    ].map(([val, lbl]) => `<option value="${esc(val)}" ${layout.showNDimRadar === val ? 'selected' : ''}>${esc(lbl)}</option>`).join('');

    return `<details class="aw-dev-rule-box" data-aw-dev-m-layout-box="1" open>
      <summary>图鉴手账布局编排（驱动左树分组与右卷排版）</summary>
      <div class="aw-dev-rule-body">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:end">
          <div class="aw-dev-row">
            <label style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">手账版式预设</label>
            <select class="aw-dev-sel" data-aw-dev-m-layout="preset">${presetOptsHtml}</select>
          </div>
          <div class="aw-dev-row">
            <label style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">左栏折叠分组与快筛字段</label>
            <select class="aw-dev-sel" data-aw-dev-m-layout="groupByField">${groupOptsHtml}</select>
          </div>
          <div class="aw-dev-row">
            <label style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">左栏副标题字段</label>
            <select class="aw-dev-sel" data-aw-dev-m-layout="subtitleField">${subOptsHtml}</select>
          </div>
          <div class="aw-dev-row">
            <label style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">多维状态仪</label>
            <select class="aw-dev-sel" data-aw-dev-m-layout="showNDimRadar">${radarOptsHtml}</select>
          </div>
        </div>
        <label style="display:inline-flex;align-items:center;gap:5px;font-size:calc(10.5px * var(--aw-font-scale, 1));cursor:pointer;margin-top:2px">
          <input type="checkbox" data-aw-dev-m-layout="hideWhenLocked" ${layout.hideWhenLocked ? 'checked' : ''}>
          <span>未命中/未解锁词条启用剪影遮罩</span>
        </label>
      </div>
    </details>`;
  }

  function mountManifestPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const host = getHost();
    const opts = getOpts();
    const mf = ensureManifestDraft();
    if (!mf.targetBook && books.length) mf.targetBook = books[0];

    const fieldsRowsHtml = (mf.fields || []).map((fd, idx) => {
      const curSlot = inferCustomFieldSlot(fd, idx, mf.fields);
      const slotOptsHtml = CUSTOM_DOMAIN_FIELD_SLOTS.map(([sId, sLbl]) =>
        `<option value="${esc(sId)}" ${curSlot === sId ? 'selected' : ''}>${esc(sLbl)}</option>`
      ).join('');
      return `<div class="aw-dev-mfield-row">
        <input type="text" class="aw-dev-inp" placeholder="字段键名" value="${esc(fd.key)}" data-aw-dev-m-fkey="${idx}">
        <select class="aw-dev-sel" data-aw-dev-m-ftype="${idx}">
          <option value="text" ${fd.type === 'text' ? 'selected' : ''}>单行文本</option>
          <option value="textarea" ${fd.type === 'textarea' ? 'selected' : ''}>多行描写</option>
          <option value="select" ${fd.type === 'select' ? 'selected' : ''}>下拉单选</option>
          <option value="number" ${fd.type === 'number' ? 'selected' : ''}>数值</option>
        </select>
        <input type="text" class="aw-dev-inp" placeholder="${fd.type === 'select' ? '选项(逗号分隔)' : '展示标签(可选)'}" value="${esc(fd.type === 'select' ? (Array.isArray(fd.options) ? fd.options.join(',') : (fd.options || '')) : (fd.label || fd.key || ''))}" data-aw-dev-m-fopt="${idx}">
        <select class="aw-dev-sel" title="图鉴手账展示插槽" data-aw-dev-m-fslot="${idx}">${slotOptsHtml}</select>
        <label style="display:inline-flex;align-items:center;gap:3px;font-size:calc(10px * var(--aw-font-scale, 1));white-space:nowrap;cursor:pointer"><input type="checkbox" ${fd.injectOnHere ? 'checked' : ''} data-aw-dev-m-finj="${idx}">注入</label>
        <button type="button" class="aw-chip" data-aw-dev-m-del-field="${idx}">✕</button>
      </div>`;
    }).join('');

    formDiv.innerHTML = `${renderStudioWorldbookSection(mf, books)}${renderSchemaFormHtml(MANIFEST_HEADER_SCHEMA, mf)}<div class="aw-dev-row">
      <label style="display:flex;justify-content:space-between;align-items:center"><span>自定义词条字段表（含“图鉴配图/图片”自动作为插画渲染并支持灯箱）</span><button type="button" class="aw-chip" data-aw-dev-m-add-field="1">+ 新增字段</button></label>
      ${fieldsRowsHtml}
    </div>${renderManifestLayoutConfigHtml(mf)}${renderManifestSignalSelectorHtml(mf, opts)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-manifest-save="1">创建/更新该图鉴域到酒馆世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-manifest-export="1">导出该新域标准世界书 JSON</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(mf.statusMsg || '')}</span>
    </div>`;

    renderManifestPreview(previewDiv, mf);
    syncBooksAsync(mf);

    bindStudioWorldbookEvents(formDiv, mf, rebuildStudio);
    bindSchemaFormEvents(formDiv, MANIFEST_HEADER_SCHEMA, mf, () => {
      mf.maxItemsPerTurn = Number(mf.maxItemsPerTurn) || 1;
      renderManifestPreview(previewDiv, mf);
    });

    formDiv.querySelectorAll('[data-aw-dev-m-fkey]').forEach(inp => {
      inp.oninput = ev => {
        ev.stopPropagation();
        const idx = Number(inp.getAttribute('data-aw-dev-m-fkey'));
        if (mf.fields[idx]) {
          const oldKey = mf.fields[idx].key;
          mf.fields[idx].key = inp.value || '';
          mf.fields[idx].label = inp.value || '';
          if (mf.layout && mf.layout.groupByField === oldKey) mf.layout.groupByField = mf.fields[idx].key;
          if (mf.layout && mf.layout.subtitleField === oldKey) mf.layout.subtitleField = mf.fields[idx].key;
        }
        renderManifestPreview(previewDiv, mf);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-m-ftype]').forEach(sel => {
      sel.onchange = ev => {
        ev.stopPropagation();
        const idx = Number(sel.getAttribute('data-aw-dev-m-ftype'));
        if (mf.fields[idx]) {
          mf.fields[idx].type = sel.value || 'text';
          mf.fields[idx].slot = inferCustomFieldSlot(Object.assign({}, mf.fields[idx], { slot: undefined }), idx, mf.fields);
        }
        rebuildStudio();
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-m-fopt]').forEach(inp => {
      inp.oninput = ev => {
        ev.stopPropagation();
        const idx = Number(inp.getAttribute('data-aw-dev-m-fopt'));
        if (mf.fields[idx]) {
          if (mf.fields[idx].type === 'select') {
            mf.fields[idx].options = String(inp.value || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
          } else {
            mf.fields[idx].label = inp.value || mf.fields[idx].key;
          }
        }
        renderManifestPreview(previewDiv, mf);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-m-fslot]').forEach(sel => {
      sel.onchange = ev => {
        ev.stopPropagation();
        const idx = Number(sel.getAttribute('data-aw-dev-m-fslot'));
        if (mf.fields[idx]) {
          mf.fields[idx].slot = sel.value || 'section';
        }
        renderManifestPreview(previewDiv, mf);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-m-finj]').forEach(chk => {
      chk.onchange = ev => {
        ev.stopPropagation();
        const idx = Number(chk.getAttribute('data-aw-dev-m-finj'));
        if (mf.fields[idx]) mf.fields[idx].injectOnHere = Boolean(chk.checked);
        renderManifestPreview(previewDiv, mf);
      };
    });
    const addFld = formDiv.querySelector('[data-aw-dev-m-add-field="1"]');
    if (addFld) {
      addFld.onclick = ev => {
        ev.stopPropagation();
        mf.fields.push({ key: `字段${mf.fields.length + 1}`, label: `字段${mf.fields.length + 1}`, type: 'text', options: [], injectOnHere: false, slot: 'meta-grid' });
        rebuildStudio();
      };
    }
    formDiv.querySelectorAll('[data-aw-dev-m-del-field]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        mf.fields.splice(Number(btn.getAttribute('data-aw-dev-m-del-field')), 1);
        rebuildStudio();
      };
    });

    formDiv.querySelectorAll('[data-aw-dev-m-layout]').forEach(ctrl => {
      const k = ctrl.getAttribute('data-aw-dev-m-layout');
      ctrl.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (!mf.layout || typeof mf.layout !== 'object') mf.layout = {};
        if (k === 'hideWhenLocked') mf.layout.hideWhenLocked = Boolean(ctrl.checked);
        else mf.layout[k] = ctrl.value || '';
        renderManifestPreview(previewDiv, mf);
      };
    });

    const presets = authoringApi()?.getDomainSignalPresets?.() || {};
    formDiv.querySelectorAll('[data-aw-dev-m-preset]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const pName = btn.getAttribute('data-aw-dev-m-preset');
        if (pName && Array.isArray(presets[pName])) {
          mf.enabledSignals = [...presets[pName]];
          mf.dependsOnDomains = deriveDependsOnDomains(mf.enabledSignals, getOpts()?.api);
          rebuildStudio();
        }
      };
    });

    formDiv.querySelectorAll('[data-aw-dev-m-signal]').forEach(chk => {
      chk.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const sigId = chk.getAttribute('data-aw-dev-m-signal');
        if (!sigId) return;
        const set = new Set(Array.isArray(mf.enabledSignals) ? mf.enabledSignals : []);
        if (chk.checked) set.add(sigId);
        else set.delete(sigId);
        mf.enabledSignals = Array.from(set);
        mf.dependsOnDomains = deriveDependsOnDomains(mf.enabledSignals, getOpts()?.api);
        const lbl = chk.parentElement;
        if (lbl && lbl.classList) {
          if (chk.checked) lbl.classList.add('aw-chip--on');
          else lbl.classList.remove('aw-chip--on');
        }
        const depsEl = formDiv.querySelector('[data-aw-dev-m-deps="1"]');
        if (depsEl) {
          depsEl.innerHTML = `自动推导上游域依赖 dependsOnDomains：<b>${esc(mf.dependsOnDomains.length ? mf.dependsOnDomains.join(', ') : '无（独立环境域）')}</b>`;
        }
        renderManifestPreview(previewDiv, mf);
      };
    });

    const mExportBtn = formDiv.querySelector('[data-aw-dev-manifest-export="1"]');
    if (mExportBtn) {
      mExportBtn.onclick = ev => {
        ev.stopPropagation();
        const clean = buildCleanManifest(mf);
        if (!/^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id)) {
          setActiveStatus(formDiv, '__manifest__', '域 ID 须满足 /^custom_[a-z][a-z0-9_]{0,48}$/');
          return;
        }
        if (!/^\[DLC\](?:\[[^\[\]\r\n]+\])+$/u.test(clean.entryPrefix)) {
          setActiveStatus(formDiv, '__manifest__', '词条标题前缀必须以 [DLC][ 开头并以 ] 闭合');
          return;
        }
        if (!opts.api?.authoring?.exportWorldbook) {
          setActiveStatus(formDiv, '__manifest__', '当前环境缺少 exportWorldbook 接口');
          return;
        }
        const hasWsSource = Boolean(mf && (mf.sourceEntry || mf.rawEntry || mf.comment));
        const wbObj = hasWsSource
          ? opts.api.authoring.exportWorldbook('weather', [buildManifestExportEntry(mf, clean)], null)
          : opts.api.authoring.exportWorldbook('weather', [], clean);
        const jsonStr = JSON.stringify(wbObj, null, 2);
        UI.devLastExportedJson = jsonStr;
        triggerStudioJsonDownload(UI, host, clean.id, jsonStr);
        setActiveStatus(formDiv, '__manifest__', '✓ 已导出标准世界书 JSON（含 uid: 0 域定义元词条）');
        renderManifestPreview(previewDiv, mf);
      };
    }

    const mSaveBtn = formDiv.querySelector('[data-aw-dev-manifest-save="1"]');
    if (mSaveBtn) {
      mSaveBtn.onclick = ev => {
        ev.stopPropagation();
        const clean = buildCleanManifest(mf);
        if (!/^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id)) {
          setActiveStatus(formDiv, '__manifest__', '域 ID 须满足 /^custom_[a-z][a-z0-9_]{0,48}$/');
          return;
        }
        if (!/^\[DLC\](?:\[[^\[\]\r\n]+\])+$/u.test(clean.entryPrefix)) {
          setActiveStatus(formDiv, '__manifest__', '词条标题前缀必须以 [DLC][ 开头并以 ] 闭合');
          return;
        }
        const manifestSaveForm = Object.assign(buildManifestExportEntry(mf, clean), {
          bookMode: mf.bookMode,
          targetBook: mf.targetBook,
          newBookName: mf.newBookName,
          bindGlobal: mf.bindGlobal
        });
        runStudioSaveTransaction({
          opts,
          domainId: 'weather',
          statusDomainId: '__manifest__',
          form: mf,
          payload: manifestSaveForm,
          formDiv,
          setActiveStatus,
          defaultErrorMsg: '创建图鉴域失败',
          formatSuccessMsg: res => `✓ 已${res.replaced ? '更新' : '创建'}图鉴域「${clean.label}」(${clean.id}) -> ${res.bookName || res.book || ''}`,
          onAfterSuccess: (_res, successMsg) => {
            mf.statusMsg = successMsg;
            triggerRender(true);
          }
        });
      };
    }
  }

  function renderCustomDomainSignalsBoxHtml(xf, customMeta) {
    const s = ensureCustomSignalUi(xf, customMeta);
    const enabledIds = Array.isArray(customMeta && customMeta.enabledSignals) && customMeta.enabledSignals.length
      ? customMeta.enabledSignals
      : DEFAULT_CUSTOM_ENABLED_SIGNALS;
    const specs = enabledIds.map(id => getDomainSignal(id)).filter(Boolean);

    const rangeSpecs = specs.filter(sp => sp.kind === 'range');
    const discreteSpecs = specs.filter(sp => sp.kind === 'enum-multi' || sp.kind === 'flags');
    const textSpecs = specs.filter(sp => sp.kind === 'tag-match' || sp.kind === 'keyword-any');

    const legacyRuleKey = {
      'axis.temperature': 'temp',
      'axis.moisture': 'moist',
      'axis.mana': 'magic'
    };

    const rangeRowsHtml = rangeSpecs.map(sp => {
      const sMin = Number.isFinite(sp.min) ? sp.min : 0;
      const sMax = Number.isFinite(sp.max) ? sp.max : 100;
      const g = s.ranges[sp.id] || { enabled: false, min: sMin, max: sMax };
      const lblTxt = g.enabled ? `${sp.label} [${g.min}..${g.max}]` : `${sp.label} [不限]`;
      const legacyKey = legacyRuleKey[sp.id];
      const legacyMinAttr = legacyKey ? ` data-aw-dev-x-rule-min="${legacyKey}"` : '';
      const legacyMaxAttr = legacyKey ? ` data-aw-dev-x-rule-max="${legacyKey}"` : '';
      return `<div class="aw-dev-range-row aw-dev-range-row--pheno ${g.enabled ? '' : 'is-disabled'}" data-aw-dev-x-sig-row="${esc(sp.id)}">
        <label class="aw-dev-gate-chk">
          <input type="checkbox" data-aw-dev-x-sig-flag="${esc(sp.id)}" ${g.enabled ? 'checked' : ''}>
          <span data-aw-dev-x-sig-lbl="${esc(sp.id)}">${esc(lblTxt)}</span>
        </label>
        <input type="number" class="aw-dev-range-num" min="${sMin}" max="${sMax}" step="1" value="${g.min}" data-aw-dev-x-sig-num-min="${esc(sp.id)}">
        <input type="range" class="aw-slider" min="${sMin}" max="${sMax}" value="${g.min}" data-aw-dev-x-sig-min="${esc(sp.id)}"${legacyMinAttr}>
        <input type="range" class="aw-slider" min="${sMin}" max="${sMax}" value="${g.max}" data-aw-dev-x-sig-max="${esc(sp.id)}"${legacyMaxAttr}>
        <input type="number" class="aw-dev-range-num" min="${sMin}" max="${sMax}" step="1" value="${g.max}" data-aw-dev-x-sig-num-max="${esc(sp.id)}">
      </div>`;
    }).join('');

    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const resolveTypedSignalOpts = sigId => {
      if (opts && opts.api && opts.api.authoring && typeof opts.api.authoring.resolveSignalOptions === 'function') {
        try {
          const res = opts.api.authoring.resolveSignalOptions(sigId);
          if (Array.isArray(res) && res.length) return res;
        } catch (e) { /* fallback */ }
      }
      if (typeof resolveSignalOptions === 'function') {
        try {
          const res = resolveSignalOptions(sigId);
          if (Array.isArray(res) && res.length) return res;
        } catch (e) { /* fallback */ }
      }
      if (sigId === 'geo.subRegions') return resolveStudioSubRegionOptions(opts);
      const sp = getDomainSignal(sigId);
      return ((sp && sp.options) || []).map(o => ({ value: String(o[0]), label: String(o[1] != null ? o[1] : o[0]), regionId: o[2] ? String(o[2]) : undefined }));
    };

    const selectedRegIds = new Set((s.in['geo.regions'] || []).map(String));
    const discreteRowsHtml = discreteSpecs.map(sp => {
      const bucket = sp.kind === 'flags' ? (s.flags[sp.id] || []) : (s.in[sp.id] || []);
      const selSet = new Set(bucket.map(String));
      let typedOpts = resolveTypedSignalOpts(sp.id);
      if (sp.id === 'geo.subRegions' && selectedRegIds.size > 0) {
        typedOpts = typedOpts.filter(o => !o.regionId || selectedRegIds.has(String(o.regionId)) || selSet.has(String(o.value)));
      }
      const isGroupedSub = sp.id === 'geo.subRegions' || typedOpts.some(o => Boolean(o.group)) || typedOpts.length > 16;
      if (isGroupedSub) {
        const sfHtml = renderSchemaFormHtml([{
          key: sp.id,
          type: 'enum-multi',
          enhancedGroupSearch: true,
          label: `${sp.label}（多选 OR，未选表示不限）`,
          options: typedOpts,
          rowClass: 'aw-dev-row',
          chipAttr: 'data-aw-dev-x-subreg'
        }], { [sp.id]: Array.from(selSet) });
        return `<div data-aw-dev-x-sig-discrete="${esc(sp.id)}" data-aw-dev-x-sig-sf="1">${sfHtml}</div>`;
      }
      const chipsHtml = typedOpts.map(opt => {
        const valStr = String(opt.value);
        const lblStr = String(opt.label != null ? opt.label : opt.value);
        const on = selSet.has(valStr);
        return `<button type="button" class="aw-chip ${on ? 'aw-chip--on' : ''}" data-aw-dev-x-sig-chip="${esc(sp.id)}" data-aw-dev-x-sig-val="${esc(valStr)}" aria-pressed="${on ? 'true' : 'false'}">${esc(lblStr)}</button>`;
      }).join('');
      return `<div class="aw-dev-row" data-aw-dev-x-sig-discrete="${esc(sp.id)}">
        <label>${esc(sp.label)}（多选 OR，未选表示不限）</label>
        <div class="aw-sf-chips">${chipsHtml}</div>
      </div>`;
    }).join('');

    const textRowsHtml = textSpecs.map(sp => {
      const curStr = String(s.upstream[sp.id] || '');
      const ph = sp.kind === 'keyword-any'
        ? '多个对话动作关键词用逗号分隔（如：采摘, 搜寻, 挖掘）'
        : '多个上游词条名或标签用逗号分隔（命中任一即放行）';
      return `<div class="aw-dev-row" data-aw-dev-x-sig-text="${esc(sp.id)}">
        <label>${esc(sp.label)} (${esc(sp.id)})</label>
        <input type="text" class="aw-dev-inp" placeholder="${esc(ph)}" value="${esc(curStr)}" data-aw-dev-x-sig-tags="${esc(sp.id)}">
      </div>`;
    }).join('');

    return `<details class="aw-dev-rule-box" data-aw-dev-x-rulebox="1" open>
      <summary>本域触发条件与权重（按域定义暴露 ${specs.length} 项 · 写入 &lt;%# astaria-custom-rules:v1 %&gt;）</summary>
      <div class="aw-dev-rule-body">
        ${rangeRowsHtml ? `<div class="aw-dev-range-grid">${rangeRowsHtml}</div>` : ''}
        ${discreteRowsHtml}
        ${textRowsHtml}
        <div class="aw-dev-row">
          <label>单卡基础权重 weight（默认 1.0）</label>
          <input type="number" class="aw-dev-inp" min="0.01" max="20" step="0.05" placeholder="留空默认 1.0" value="${esc(String(s.weight || ''))}" data-aw-dev-x-weight="1" style="max-width:160px">
        </div>
      </div>
    </details>`;
  }

  function bindCustomDomainSignalsEvents(formDiv, previewDiv, domainId, xf, customMeta, rebuildStudio) {
    if (!formDiv || typeof formDiv.querySelector !== 'function') return;
    const s = ensureCustomSignalUi(xf, customMeta);
    const enabledIds = Array.isArray(customMeta && customMeta.enabledSignals) && customMeta.enabledSignals.length
      ? customMeta.enabledSignals
      : DEFAULT_CUSTOM_ENABLED_SIGNALS;

    const syncRangeRowDom = (sigId, activeCtrl) => {
      const spec = getDomainSignal(sigId);
      if (!spec) return;
      const g = s.ranges[sigId];
      if (!g) return;
      const rowEl = formDiv.querySelector(`[data-aw-dev-x-sig-row="${sigId}"]`);
      if (rowEl && rowEl.classList) {
        if (g.enabled) rowEl.classList.remove('is-disabled');
        else rowEl.classList.add('is-disabled');
      }
      const flagEl = formDiv.querySelector(`[data-aw-dev-x-sig-flag="${sigId}"]`);
      if (flagEl) flagEl.checked = Boolean(g.enabled);
      const lblEl = formDiv.querySelector(`[data-aw-dev-x-sig-lbl="${sigId}"]`);
      if (lblEl) lblEl.textContent = g.enabled ? `${spec.label} [${g.min}..${g.max}]` : `${spec.label} [不限]`;

      const nMin = formDiv.querySelector(`[data-aw-dev-x-sig-num-min="${sigId}"]`);
      if (nMin && (nMin !== activeCtrl || Number(nMin.value) !== g.min)) nMin.value = String(g.min);
      const sMin = formDiv.querySelector(`[data-aw-dev-x-sig-min="${sigId}"]`);
      if (sMin && (sMin !== activeCtrl || Number(sMin.value) !== g.min)) sMin.value = String(g.min);
      const sMax = formDiv.querySelector(`[data-aw-dev-x-sig-max="${sigId}"]`);
      if (sMax && (sMax !== activeCtrl || Number(sMax.value) !== g.max)) sMax.value = String(g.max);
      const nMax = formDiv.querySelector(`[data-aw-dev-x-sig-num-max="${sigId}"]`);
      if (nMax && (nMax !== activeCtrl || Number(nMax.value) !== g.max)) nMax.value = String(g.max);
    };

    enabledIds.forEach(sigId => {
      const spec = getDomainSignal(sigId);
      if (!spec) return;
      if (spec.kind === 'range') {
        const sMinVal = Number.isFinite(spec.min) ? spec.min : 0;
        const sMaxVal = Number.isFinite(spec.max) ? spec.max : 100;
        const g = s.ranges[sigId];

        const flagEl = formDiv.querySelector(`[data-aw-dev-x-sig-flag="${sigId}"]`);
        if (flagEl) {
          flagEl.onchange = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            g.enabled = Boolean(flagEl.checked);
            syncRangeRowDom(sigId, flagEl);
            renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
          };
        }

        const updateMin = (ctrl, rawVal) => {
          g.enabled = true;
          g.min = studioClampNum(rawVal, sMinVal, sMaxVal, sMinVal);
          if (g.max < g.min) g.max = g.min;
          if (sigId === 'axis.temperature') { xf.tempMin = g.min; xf.tempMax = g.max; }
          else if (sigId === 'axis.moisture') { xf.moistMin = g.min; xf.moistMax = g.max; }
          else if (sigId === 'axis.mana') { xf.magicMin = g.min; xf.magicMax = g.max; }
          syncRangeRowDom(sigId, ctrl);
          renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
        };

        const updateMax = (ctrl, rawVal) => {
          g.enabled = true;
          g.max = studioClampNum(rawVal, sMinVal, sMaxVal, sMaxVal);
          if (g.min > g.max) g.min = g.max;
          if (sigId === 'axis.temperature') { xf.tempMin = g.min; xf.tempMax = g.max; }
          else if (sigId === 'axis.moisture') { xf.moistMin = g.min; xf.moistMax = g.max; }
          else if (sigId === 'axis.mana') { xf.magicMin = g.min; xf.magicMax = g.max; }
          syncRangeRowDom(sigId, ctrl);
          renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
        };

        const slMin = formDiv.querySelector(`[data-aw-dev-x-sig-min="${sigId}"]`);
        if (slMin) {
          const fn = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); updateMin(slMin, slMin.value); };
          slMin.oninput = fn;
          slMin.onchange = fn;
        }
        const nmMin = formDiv.querySelector(`[data-aw-dev-x-sig-num-min="${sigId}"]`);
        if (nmMin) {
          const fn = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); updateMin(nmMin, nmMin.value); };
          nmMin.oninput = fn;
          nmMin.onchange = fn;
        }
        const slMax = formDiv.querySelector(`[data-aw-dev-x-sig-max="${sigId}"]`);
        if (slMax) {
          const fn = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); updateMax(slMax, slMax.value); };
          slMax.oninput = fn;
          slMax.onchange = fn;
        }
        const nmMax = formDiv.querySelector(`[data-aw-dev-x-sig-num-max="${sigId}"]`);
        if (nmMax) {
          const fn = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); updateMax(nmMax, nmMax.value); };
          nmMax.oninput = fn;
          nmMax.onchange = fn;
        }
      } else if (spec.kind === 'tag-match' || spec.kind === 'keyword-any') {
        const tagInp = formDiv.querySelector(`[data-aw-dev-x-sig-tags="${sigId}"]`);
        if (tagInp) {
          const fn = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            s.upstream[sigId] = tagInp.value || '';
            renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
          };
          tagInp.oninput = fn;
          tagInp.onchange = fn;
        }
      }
    });

    // Bind SchemaForm-backed grouped discrete signals (e.g. geo.subRegions)
    formDiv.querySelectorAll('[data-aw-dev-x-sig-sf="1"]').forEach(wrapEl => {
      const sigId = wrapEl.getAttribute('data-aw-dev-x-sig-discrete') || '';
      const spec = getDomainSignal(sigId);
      if (!spec) return;
      const targetMap = spec.kind === 'flags' ? s.flags : s.in;
      const sfTarget = { [sigId]: Array.isArray(targetMap[sigId]) ? targetMap[sigId].slice() : [] };
      bindSchemaFormEvents(wrapEl, [{ key: sigId, type: 'enum-multi' }], sfTarget, vals => {
        const picked = vals[sigId] !== undefined ? vals[sigId] : (vals.geo && vals.geo.subRegions);
        targetMap[sigId] = Array.isArray(picked) ? picked.slice() : [];
        renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
      });
    });

    formDiv.querySelectorAll('[data-aw-dev-x-sig-chip]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const sigId = btn.getAttribute('data-aw-dev-x-sig-chip');
        const rawVal = btn.getAttribute('data-aw-dev-x-sig-val');
        const spec = getDomainSignal(sigId);
        if (!spec || rawVal == null) return;
        const matchedOpt = (spec.options || []).find(o => String(o[0]) === rawVal);
        const typedVal = matchedOpt ? matchedOpt[0] : rawVal;
        const targetMap = spec.kind === 'flags' ? s.flags : s.in;
        const curList = Array.isArray(targetMap[sigId]) ? targetMap[sigId].slice() : [];
        const existingIdx = curList.findIndex(v => String(v) === rawVal);
        if (existingIdx >= 0) curList.splice(existingIdx, 1);
        else curList.push(typedVal);
        targetMap[sigId] = curList;
        const isNowOn = existingIdx < 0;
        if (btn.classList) {
          if (isNowOn) btn.classList.add('aw-chip--on');
          else btn.classList.remove('aw-chip--on');
        }
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', isNowOn ? 'true' : 'false');
        }
        if (sigId === 'geo.regions' && enabledIds.includes('geo.subRegions')) {
          rebuildStudio();
        } else {
          renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
        }
      };
    });

    const wInp = formDiv.querySelector('[data-aw-dev-x-weight="1"]');
    if (wInp) {
      const fn = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        s.weight = String(wInp.value != null ? wInp.value : '').trim();
        renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
      };
      wInp.oninput = fn;
      wInp.onchange = fn;
    }
  }

  function mountCustomDomainPane(domainId, { formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const opts = getOpts();
    let customMeta = {
      id: domainId,
      label: domainId,
      tabIcon: '',
      entryPrefix: `[DLC][${domainId}]`,
      enabledSignals: [...DEFAULT_CUSTOM_ENABLED_SIGNALS],
      fields: []
    };
    try {
      const m = opts.api?.authoring?.getDomainMeta?.(domainId);
      if (m) customMeta = Object.assign(customMeta, m);
    } catch (e) { /* ignore */ }
    const xf = ensureCustomDomainDraft(domainId, customMeta);
    if (!xf.targetBook && books.length) xf.targetBook = books[0];

    const fullCustomSchema = [
      { key: 'name', type: 'text', label: `${customMeta.label || domainId} 词条名称`, placeholder: '输入词条名称…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-x-inp="name"' },
      ...((customMeta.fields || []).map(fd => Object.assign({}, fd, { key: `fields.${fd.key}` })))
    ];

    formDiv.innerHTML = `${renderStudioWorldbookSection(xf, books)}${renderSchemaFormHtml(fullCustomSchema, xf)}${renderCustomDomainSignalsBoxHtml(xf, customMeta)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-x-save="1">保存词条到所选世界书</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(xf.statusMsg || '')}</span>
    </div>`;

    renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
    syncBooksAsync(xf);

    bindStudioWorldbookEvents(formDiv, xf, rebuildStudio);
    bindCustomDomainSignalsEvents(formDiv, previewDiv, domainId, xf, customMeta, rebuildStudio);
    bindSchemaFormEvents(formDiv, fullCustomSchema, xf, () => {
      renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
    });

    const saveX = formDiv.querySelector('[data-aw-dev-x-save="1"]');
    if (saveX) {
      saveX.onclick = ev => {
        ev.stopPropagation();
        const payload = buildCustomDomainPayload(domainId, xf, customMeta, false);
        runStudioSaveTransaction({
          opts,
          domainId,
          form: xf,
          payload,
          formDiv,
          setActiveStatus,
          syncSavedEntryToCodex,
          missingNameMsg: '请填写词条名称',
          defaultErrorMsg: '写入失败'
        });
      };
    }
  }

  return {
    ensureManifestDraft,
    applyEntryToManifestDraft,
    buildCleanManifest,
    buildManifestExportEntry,
    ensureCustomDomainDraft,
    applyEntryToCustomDraft,
    buildCustomDomainPayload,
    mountManifestPane,
    mountCustomDomainPane
  };
}

module.exports = {
  createManifestAndCustomPlugin
};
