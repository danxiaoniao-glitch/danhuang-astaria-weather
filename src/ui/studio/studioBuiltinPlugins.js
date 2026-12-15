const { createWeatherStudioPlugin } = require('./weatherStudioPlugin');
const { createCreatureStudioPlugin } = require('./creatureStudioPlugin');
const { createPhenologyStudioPlugin, createW3ResourceStudioPlugin } = require('./phenologyStudioPlugin');
const { createManifestAndCustomPlugin } = require('./manifestAndCustomPlugin');
const { studioInspectEntry } = require('./studioShared');

function studioBuiltinSafeDomainMeta(api, domainId) {
  const id = String(domainId || '').trim();
  if (!id || id === '__manifest__' || typeof api?.authoring?.getDomainMeta !== 'function') return null;
  try {
    return api.authoring.getDomainMeta(id) || null;
  } catch (e) {
    return null;
  }
}

function studioAuthoringDomainList(opts) {
  const api = opts && opts.api;
  const rows = new Map();
  if (typeof api?.authoring?.listDomains === 'function') {
    try {
      for (const row of api.authoring.listDomains() || []) {
        if (row && typeof row.id === 'string') rows.set(row.id, row);
      }
    } catch (e) { /* descriptor discovery below remains authoritative */ }
  }
  const domains = typeof api?.domains?.list === 'function' ? api.domains.list() : [];
  for (const domain of Array.isArray(domains) ? domains : []) {
    if (!domain?.id || typeof api?.authoring?.getDomainMeta !== 'function') continue;
    try {
      if (api.authoring.getDomainMeta(domain.id)) rows.set(domain.id, { ...rows.get(domain.id), ...domain });
    } catch (e) { /* domain is not authorable */ }
  }
  return Array.from(rows.values());
}

function studioNormalizeAuthoringRows(domainId, rows, opts) {
  if (!Array.isArray(rows)) return rows;
  return rows.map(entry => {
    if (!entry || typeof entry !== 'object') return entry;
    try {
      const inspected = studioInspectEntry(domainId, entry, opts);
      return inspected ? { ...(inspected.entry || {}), ...entry } : (inspected || entry);
    } catch (e) { return entry; }
  });
}

function studioCatalogRows(opts, domainId, subkind) {
  const api = opts && opts.api;
  let catalog = null;
  try { catalog = api?.domains?.getCatalog?.(domainId) || null; } catch (e) { catalog = null; }
  let rows = Array.isArray(catalog) ? catalog : (catalog && (catalog.all || catalog.entries || catalog.enabled)) || [];
  rows = studioNormalizeAuthoringRows(domainId, rows, opts);
  if (subkind) rows = rows.filter(entry => entry && entry.subkind === subkind);
  return rows;
}

function studioBuiltinListEntries(domainId, opts) {
  if (domainId === 'weather') {
    const catalog = opts?.api?.domains?.getCatalog?.('weather');
    return (catalog && (catalog.enabled || catalog.all)) || [];
  }
  if (domainId === 'creature' || domainId === 'phenology') {
    const evaluated = opts?.api?.domains?.getEvaluatedState?.(domainId);
    if (evaluated && Array.isArray(evaluated.entries) && evaluated.entries.length) return studioNormalizeAuthoringRows(domainId, evaluated.entries, opts);
    return studioCatalogRows(opts, domainId);
  }
  if (domainId === 'plant') return studioCatalogRows(opts, 'material', 'plant');
  if (domainId === 'material') return studioCatalogRows(opts, 'material').filter(entry => entry && entry.subkind !== 'plant');
  return studioCatalogRows(opts, domainId);
}

function registerBuiltinStudioPlugins(registry, deps) {
  const disposers = [];
  const register = definition => disposers.push(registry.registerPlugin(definition));
  const weather = createWeatherStudioPlugin(deps);
  const creature = createCreatureStudioPlugin(deps);
  const phenology = createPhenologyStudioPlugin(deps);
  const plant = createW3ResourceStudioPlugin('plant', deps);
  const material = createW3ResourceStudioPlugin('material', deps);
  const custom = createManifestAndCustomPlugin(deps);

  const common = {
    capabilities: ['authoring', 'xsm'],
    getDraft: domainId => null,
    hydrate: (domainId, entry) => null,
    buildExportSpec: domainId => null,
    mount: (domainId, paneCtx) => null
  };

  register({
    ...common, id: 'weather', label: '天象', tabLabel: '天象二创', order: 10,
    plugin: weather, searchPlaceholder: '筛天象/大区/层级…',
    listEntries: (_domainId, opts) => studioBuiltinListEntries('weather', opts),
    getDraft: () => weather.ensureDraft(),
    hydrate: (_domainId, entry) => weather.applyEntryToDraft(entry),
    buildExportSpec: () => weather.buildExportSpec(),
    mount: (_domainId, paneCtx) => weather.mountPane(paneCtx),
    onEntryLoaded: (_domainId, name, ui) => { ui.codexSelectedName = name; }
  });
  register({
    ...common, id: 'creature', label: '魔物', tabLabel: '魔物二创', order: 20,
    plugin: creature, searchPlaceholder: '筛魔物/分类/栖息地…',
    listEntries: (_domainId, opts) => studioBuiltinListEntries('creature', opts),
    getDraft: () => creature.ensureDraft(),
    hydrate: (_domainId, entry) => creature.applyEntryToDraft(entry),
    buildExportSpec: () => creature.buildExportSpec(),
    mount: (_domainId, paneCtx) => creature.mountPane(paneCtx),
    onEntryLoaded: (_domainId, name, ui) => { if (ui.creatureCodex) ui.creatureCodex.selected = name; }
  });
  register({
    ...common, id: 'phenology', label: '现象', tabLabel: '现象二创', order: 30,
    plugin: phenology, searchPlaceholder: '筛现象/趋势/地域…',
    listEntries: (_domainId, opts) => studioBuiltinListEntries('phenology', opts),
    getDraft: () => phenology.ensureDraft(),
    hydrate: (_domainId, entry) => phenology.applyEntryToDraft(entry),
    buildExportSpec: () => phenology.buildExportSpec(),
    mount: (_domainId, paneCtx) => phenology.mountPane(paneCtx),
    onEntryLoaded: (_domainId, name, ui) => { ui.phenologySelectedId = name; }
  });
  register({
    ...common, id: 'plant', label: '植物', tabLabel: '植物二创', order: 40,
    plugin: plant, searchPlaceholder: '筛植物/分类/地貌…',
    listEntries: (_domainId, opts) => studioBuiltinListEntries('plant', opts),
    getDraft: () => plant.ensureDraft(),
    hydrate: (_domainId, entry) => plant.applyEntryToDraft(entry),
    buildExportSpec: () => plant.buildExportSpec(),
    mount: (_domainId, paneCtx) => plant.mountPane(paneCtx),
    onEntryLoaded: (_domainId, name, ui) => { if (ui.creatureCodex) Object.assign(ui.creatureCodex, { subkind: 'plant', selected: name }); }
  });
  register({
    ...common, id: 'material', label: '材料', tabLabel: '材料二创', order: 50,
    plugin: material, searchPlaceholder: '筛材料/分类/品质…',
    listEntries: (_domainId, opts) => studioBuiltinListEntries('material', opts),
    getDraft: () => material.ensureDraft(),
    hydrate: (_domainId, entry) => material.applyEntryToDraft(entry),
    buildExportSpec: () => material.buildExportSpec(),
    mount: (_domainId, paneCtx) => material.mountPane(paneCtx),
    onEntryLoaded: (_domainId, name, ui) => { if (ui.materialCodex) ui.materialCodex.selected = name; }
  });

  const manifestAdapter = {
    mountPane: paneCtx => custom.mountManifestPane(paneCtx),
    ensureDraft: () => custom.ensureManifestDraft(),
    applyEntryToDraft: entry => custom.applyEntryToManifestDraft(entry),
    buildExportSpec: () => {
      const mf = custom.ensureManifestDraft();
      const clean = custom.buildCleanManifest(mf);
      if (mf && (mf.sourceEntry || mf.rawEntry || mf.comment)) {
        return { domain: 'weather', entries: [custom.buildManifestExportEntry(mf, clean)], manifest: null, fileName: clean.id || 'astaria-domain-manifest' };
      }
      return { domain: 'weather', entries: [], manifest: clean, fileName: clean.id || 'astaria-domain-manifest' };
    },
    renderPreview: () => {}
  };
  register({
    ...common, id: '__manifest__', label: '图鉴域', tabLabel: '＋ 新建/管理图鉴域', order: 90,
    plugin: manifestAdapter, searchPlaceholder: '筛域定义…',
    listEntries: () => studioAuthoringDomainList(deps.getOpts?.() || {}).map(domain => {
      const meta = studioBuiltinSafeDomainMeta(deps.getOpts?.()?.api, domain.id) || {};
      return { name: `${meta.label || domain.label || domain.id} (${domain.id})`, _manifest: meta };
    }),
    getDraft: () => custom.ensureManifestDraft(),
    hydrate: (_domainId, entry) => custom.applyEntryToManifestDraft(entry),
    buildExportSpec: () => manifestAdapter.buildExportSpec(),
    mount: (_domainId, paneCtx) => custom.mountManifestPane(paneCtx)
  });

  const customAdapter = {
    mountPane: paneCtx => custom.mountCustomDomainPane(paneCtx.domainId, paneCtx),
    ensureDraft: domainId => custom.ensureCustomDomainDraft(domainId, studioBuiltinSafeDomainMeta(deps.getOpts?.()?.api, domainId) || {}),
    applyEntryToDraft: (domainId, entry) => custom.applyEntryToCustomDraft(domainId, entry, studioBuiltinSafeDomainMeta(deps.getOpts?.()?.api, domainId) || {}),
    buildExportSpec: domainId => {
      const apiMeta = studioBuiltinSafeDomainMeta(deps.getOpts?.()?.api, domainId) || {};
      const draft = custom.ensureCustomDomainDraft(domainId, apiMeta);
      const meta = Object.keys(apiMeta).length ? apiMeta : ((draft && draft._manifest) || {});
      const mf = custom.ensureManifestDraft();
      const hasWsManifest = Boolean(mf && mf.id === domainId && (mf.sourceEntry || mf.rawEntry || mf.comment));
      if (hasWsManifest) {
        const cleanManifest = custom.buildCleanManifest(mf);
        return {
          domain: domainId,
          entries: [custom.buildManifestExportEntry(mf, cleanManifest), custom.buildCustomDomainPayload(domainId, draft, meta, true)],
          manifest: null,
          fileName: draft.name || domainId
        };
      }
      return { domain: domainId, entries: [custom.buildCustomDomainPayload(domainId, draft, meta, true)], manifest: meta, fileName: draft.name || domainId };
    },
    renderPreview: () => {}
  };
  register({
    ...common, id: '__custom__', label: '自定义域', tabVisible: false, order: 100,
    plugin: customAdapter, searchPlaceholder: '筛词条/关键词…',
    matchesDomain: domainId => Boolean(studioBuiltinSafeDomainMeta(deps.getOpts?.()?.api, domainId)),
    listEntries: domainId => studioCatalogRows(deps.getOpts?.() || {}, domainId),
    getDraft: domainId => customAdapter.ensureDraft(domainId),
    hydrate: (domainId, entry) => customAdapter.applyEntryToDraft(domainId, entry),
    buildExportSpec: domainId => customAdapter.buildExportSpec(domainId),
    mount: (domainId, paneCtx) => custom.mountCustomDomainPane(domainId, paneCtx)
  });

  return function unregisterBuiltinStudioPlugins() {
    for (const dispose of disposers.reverse()) dispose();
  };
}

module.exports = { registerBuiltinStudioPlugins, studioAuthoringDomainList };
