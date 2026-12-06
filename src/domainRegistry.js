const { getLoreAuthorSource, rememberLoreAuthorSource } = require('./loreScanner');

function domainFrozenDto(value) {
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Set) return domainFrozenDto([...value]);
  if (value instanceof Map) return domainFrozenDto(Object.fromEntries(value));
  const copy = Array.isArray(value) ? value.map(domainFrozenDto)
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, domainFrozenDto(item)]));
  // A catalog DTO preserves its private source association for authoring and alias lookup.
  const source = getLoreAuthorSource(value);
  if (source) rememberLoreAuthorSource(copy, source);
  if (Object.hasOwn(value,'admission') && !Object.prototype.propertyIsEnumerable.call(value,'admission')) {
    Object.defineProperty(copy,'admission',{value:domainFrozenDto(value.admission)});
  }
  return Object.freeze(copy);
}

// Persistence is deliberately a descriptor contract, not an arbitrary manifest payload.
// Legacy adapters remain valid; namespaced journals must be replayable so rollback cannot
// silently publish a journal whose state cannot be reconstructed.
function createDescriptorPersistence(persistence) {
  if (persistence == null) return undefined;
  if (!persistence || typeof persistence !== 'object' || Array.isArray(persistence)) {
    throw new TypeError('Invalid domain persistence descriptor');
  }
  const storageMode = persistence.storageMode;
  if (storageMode !== 'namespaced' && storageMode !== 'legacy-adapter') {
    throw new TypeError('Unsupported domain persistence storage mode');
  }
  if (storageMode === 'namespaced') {
    if (typeof persistence.journalReducer !== 'function') {
      throw new TypeError('Namespaced domain persistence requires journalReducer');
    }
    if (persistence.initialState !== undefined && typeof persistence.initialState !== 'function' &&
        (!persistence.initialState || typeof persistence.initialState !== 'object' || Array.isArray(persistence.initialState))) {
      throw new TypeError('Invalid domain persistence initialState');
    }
  }
  return { ...persistence, storageMode };
}

function createDomainRegistry() {
  let descriptors = new Map();
  const catalogs = new Map();
  let views = {};
  let rawEntries = [];
  function ordered(table = descriptors) {
    const visiting = new Set();
    const finished = new Set();
    const result = [];
    function visit(id) {
      if (visiting.has(id)) throw new Error(`Domain cycle at ${id}`);
      if (finished.has(id)) return;
      const spec = table.get(id);
      if (!spec) throw new Error(`Unknown dependency ${id}`);
      visiting.add(id);
      for (const dependency of spec.consumes) visit(dependency);
      visiting.delete(id);
      finished.add(id);
      result.push(spec);
    }
    for (const id of table.keys()) visit(id);
    return result;
  }
  function parse(spec, raw, options) {
    const source = spec.worldbook;
    if (!source?.parseEntries) return null;
    const matching = raw.filter(entry => (source.includeDisabled || (entry.enabled !== false && !entry.disable))
      && (!source.matchEntry || source.matchEntry(entry)));
    const output = source.parseEntries(domainFrozenDto(matching), options);
    if (!Array.isArray(output)) return domainFrozenDto(output);
    return domainFrozenDto({ all: output, enabled: output.filter(entry => !entry.disabled),
      byId: Object.fromEntries(output.map(entry => [entry.id ?? entry.codexId ?? entry.name, entry])) });
  }
  function makeDescriptor(spec) {
    if (!/^[a-z][a-z0-9_]*$/.test(spec?.id || '') || typeof spec.evaluate !== 'function') {
      throw new TypeError('Invalid domain descriptor');
    }
    const capabilities = [...new Set(spec.capabilities || [])];
    return domainFrozenDto({ ...spec, capabilities, catalogKind: spec.catalogKind || spec.id,
      subkind: spec.subkind ?? null, promptSlot: spec.promptSlot ?? null,
      journal: spec.journal ?? null, codex: spec.codex ?? null, pool: spec.pool ?? null,
      persistence: createDescriptorPersistence(spec.persistence),
      consumes: [...new Set(spec.consumes ?? spec.dependsOnDomains ?? [])] });
  }
  function registerDomain(spec) {
    const descriptor = makeDescriptor(spec);
    const next = new Map(descriptors).set(spec.id, descriptor);
    ordered(next);
    const catalog = parse(descriptor, rawEntries);
    descriptors = next;
    if (catalog) catalogs.set(spec.id, catalog);
    else catalogs.delete(spec.id);
  }
  function unregister(id) {
    if (!descriptors.has(id)) return false;
    const next = new Map(descriptors);
    next.delete(id);
    ordered(next);
    descriptors = next;
    catalogs.delete(id);
    return true;
  }
  function ingest(entries, options, { remove = [], upsert = [] } = {}) {
    const table = new Map(descriptors);
    for (const id of remove) table.delete(id);
    for (const spec of upsert) table.set(spec.id, makeDescriptor(spec));
    // Validate and parse the new graph before committing any descriptor or catalog.
    const next = ordered(table).map(spec => [spec.id, parse(spec, entries, options)]);
    descriptors = table;
    rawEntries = entries;
    catalogs.clear();
    for (const [id, catalog] of next) if (catalog) catalogs.set(id, catalog);
  }
  return Object.freeze({ registerDomain, unregister, ingest, ordered: () => ordered(),
    list: () => domainFrozenDto(ordered().map(({ id, label, version }) => ({ id, label, version, enabled: true }))),
    getDescriptor: id => descriptors.get(id === 'phenomena' ? 'phenology' : id), getCatalog: id => catalogs.get(id === 'phenomena' ? 'phenology' : id) || null,
    getEvaluatedState: id => descriptors.has(id) ? views[id] || null : null,
    publishViews: next => { views = domainFrozenDto(next); }
  });
}

module.exports = { createDomainRegistry, domainFrozenDto, createDescriptorPersistence };
