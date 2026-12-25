const { entryCatalogDiagnostics } = require('./entryDiagnostics');
const { getLoreAuthorSource, rememberLoreAuthorSource } = require('./loreScanner');
const { resolveDomainJournalKey, assertDomainJournalKeyOwner } = require('./storageAdapter');

const DOMAIN_FROZEN_DTO_SET = new WeakSet();
function domainFrozenDto(value, seen = new WeakMap()) {
  if (!value || typeof value !== 'object' || DOMAIN_FROZEN_DTO_SET.has(value)) return value;
  if (seen.has(value)) return seen.get(value);
  const array = Array.isArray(value);
  const copy = array ? new Array(value.length) : value instanceof Set ? [] : {};
  seen.set(value, copy);
  if (array) {
    for (let i = 0; i < value.length; i++) if (i in value) copy[i] = domainFrozenDto(value[i], seen);
  }
  else if (value instanceof Set) for (const item of value) copy.push(domainFrozenDto(item, seen));
  else {
    const entries = value instanceof Map ? value : Object.entries(value);
    for (const [rawKey, item] of entries) {
      const key = typeof rawKey === 'symbol' ? rawKey : String(rawKey);
      const child = domainFrozenDto(item, seen);
      if (key === '__proto__') Object.defineProperty(copy, key, { value: child, enumerable: true, configurable: true });
      else copy[key] = child;
    }
  }
  // A catalog DTO preserves its private source association for authoring and alias lookup.
  const source = getLoreAuthorSource(value);
  if (source) rememberLoreAuthorSource(copy, source);
  if (Object.hasOwn(value,'admission') && !Object.prototype.propertyIsEnumerable.call(value,'admission')) {
    Object.defineProperty(copy,'admission',{value:domainFrozenDto(value.admission, seen)});
  }
  Object.freeze(copy);
  DOMAIN_FROZEN_DTO_SET.add(copy);
  return copy;
}

// Persistence is deliberately a descriptor contract, not an arbitrary manifest payload.
// Legacy adapters remain valid; namespaced journals must be replayable so rollback cannot
// silently publish a journal whose state cannot be reconstructed.
function createDescriptorPersistence(persistence, id) {
  if (persistence == null) return undefined;
  if (!persistence || typeof persistence !== 'object' || Array.isArray(persistence)) {
    throw new TypeError('Invalid domain persistence descriptor');
  }
  if (persistence.rollback !== undefined && typeof persistence.rollback !== 'function') {
    throw new TypeError(`Invalid storage rollback hook for ${id}`);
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
  const normalized = { ...persistence, storageMode };
  resolveDomainJournalKey(id, normalized);
  return normalized;
}

function createDomainRegistry() {
  let descriptors = new Map();
  const catalogs = new Map();
  let views = {};
  let disclosureRevision = 0;
  let rawEntries = [];
  let parseOptions;
  const bindings = new Set();
  let transitioning = false;
  function validateJournalOwnership(table) {
    const owners = new Map();
    for (const spec of table.values()) {
      const key = resolveDomainJournalKey(spec.id, spec.persistence);
      if (key !== undefined) assertDomainJournalKeyOwner(owners, key, spec.id);
    }
  }
  function ordered(table = descriptors) {
    const pending = [...table.values()].sort((a, b) => a.order - b.order);
    const result = [], ready = new Set();
    for (const spec of pending) for (const id of spec.consumes) {
      if (!table.has(id)) throw new Error(`Unknown dependency ${id}`);
    }
    while (pending.length) {
      const index = pending.findIndex(spec => spec.consumes.every(id => ready.has(id)) &&
        spec.optionalConsumes.every(id => !table.has(id) || ready.has(id)));
      if (index < 0) throw new Error(`Domain cycle at ${pending.map(spec => spec.id).join(', ')}`);
      const [spec] = pending.splice(index, 1);
      result.push(spec);
      ready.add(spec.id);
    }
    const available = new Set(result.flatMap(spec => spec.capabilities));
    for (const spec of result) for (const capability of spec.requiredCapabilities) {
      if (!available.has(capability)) throw new Error(`Missing capability ${capability} for ${spec.id}`);
    }
    return result;
  }
  // Structural requirements are validated on registration. Turn eligibility can
  // further narrow the graph when a provider is disabled or skipped.
  function activeDomains(isEnabled) {
    const active = ordered().filter(isEnabled);
    const ids = new Set(active.map(spec => spec.id));
    let changed;
    do {
      changed = false;
      const capabilities = new Set(active.filter(spec => ids.has(spec.id)).flatMap(spec => spec.capabilities));
      for (const spec of active) {
        if (ids.has(spec.id) && (spec.consumes.some(id => !ids.has(id)) ||
          spec.requiredCapabilities.some(capability => !capabilities.has(capability)))) {
          ids.delete(spec.id);
          changed = true;
        }
      }
    } while (changed);
    return active.filter(spec => ids.has(spec.id));
  }
  function parse(spec, raw, options) {
    const source = spec.worldbook;
    if (!source?.parseEntries) return null;
    const matching = raw.filter(entry => (source.includeDisabled || (entry.enabled !== false && !entry.disable))
      && (!source.matchEntry || source.matchEntry(entry)));
    const matchingInput = DOMAIN_FROZEN_DTO_SET.has(raw) ? Object.freeze(matching) : domainFrozenDto(matching);
    const output = source.parseEntries(matchingInput, options);
    if (!Array.isArray(output)) return domainFrozenDto(output);
    return domainFrozenDto({ all: output, enabled: output.filter(entry => !entry.disabled),
      byId: Object.fromEntries(output.map(entry => [entry.id ?? entry.codexId ?? entry.name, entry])) });
  }
  function makeDescriptor(spec) {
    if (!/^[a-z][a-z0-9_]*$/.test(spec?.id || '') || typeof spec.evaluate !== 'function') {
      throw new TypeError('Invalid domain descriptor');
    }
    const names = (value, field) => {
      if (value == null) return [];
      if (!Array.isArray(value) || value.some(name => typeof name !== 'string' || !name.trim())) {
        throw new TypeError(`Invalid ${field} for ${spec.id}`);
      }
      return [...new Set(value)];
    };
    for (const hook of ['impactSources','preparePressureReplay','prepareReplay','projectCatalog','projectCodex','wakeCatalogRows']) {
      if (spec[hook] != null && typeof spec[hook] !== 'function') throw new TypeError(`Invalid ${hook} for ${spec.id}`);
    }
    for (const field of ['signalExports','signalMappings','signalAliases']) {
      const map = spec[field];
      if (map == null) continue;
      if (typeof map !== 'object' || Array.isArray(map) || Object.values(map).some(value =>
        !(field !== 'signalAliases' && typeof value === 'function') && !(field !== 'signalExports' && typeof value === 'string' && value.length))) {
        throw new TypeError(`Invalid ${field} for ${spec.id}`);
      }
    }
    if (spec.vglDomain != null && (typeof spec.vglDomain !== 'object' || Array.isArray(spec.vglDomain))) {
      throw new TypeError(`Invalid vglDomain for ${spec.id}`);
    }
    if (spec.order != null && !Number.isFinite(spec.order)) throw new TypeError(`Invalid order for ${spec.id}`);
    return domainFrozenDto({ ...spec, capabilities: names(spec.capabilities, 'capabilities'),
      requiredCapabilities: names(spec.requiredCapabilities, 'requiredCapabilities'),
      optional: spec.optional !== false, defaultEnabled: spec.defaultEnabled !== false,
      order: spec.order ?? 0, optionalConsumes: names(spec.optionalConsumes, 'optionalConsumes'),
      catalogKind: spec.catalogKind || spec.id, vglDomain: spec.vglDomain ?? null,
      subkind: spec.subkind ?? null, promptSlot: spec.promptSlot ?? null,
      journal: spec.journal ?? null, codex: spec.codex ?? null, pool: spec.pool ?? null,
      persistence: createDescriptorPersistence(spec.persistence, spec.id),
      consumes: names(spec.consumes ?? spec.dependsOnDomains, 'consumes') });
  }
  // Bind synchronous derived resources (slots, adapters, modifiers) to descriptor identity.
  // An attach that throws must not leave its own partial installation behind.
  function attach(binding, spec) {
    const dispose = binding.install(spec);
    if (dispose != null && typeof dispose !== 'function') throw TypeError('Lifecycle attach must return a disposer');
    binding.resources.set(spec.id, dispose);
  }
  function detach(binding, spec) {
    binding.resources.get(spec.id)?.();
    binding.resources.delete(spec.id);
  }
  function transaction(run) {
    if (transitioning) throw Error('Nested domain lifecycle transaction');
    transitioning = true;
    const undo = [];
    try { return run(undo); }
    catch (error) {
      const failures = [];
      for (const rollback of undo.reverse()) try { rollback(); } catch (failure) { failures.push(failure); }
      if (failures.length) throw new AggregateError([error, ...failures], 'Domain lifecycle rollback failed');
      throw error;
    } finally { transitioning = false; }
  }
  function bindLifecycle(install) {
    if (typeof install !== 'function') throw TypeError('Invalid lifecycle binding');
    const binding = { install, resources: new Map() };
    transaction(undo => {
      for (const spec of ordered()) { attach(binding, spec); undo.push(() => detach(binding, spec)); }
      bindings.add(binding);
    });
    return () => transaction(undo => {
      if (!bindings.has(binding)) return false;
      for (const spec of ordered().reverse()) { detach(binding, spec); undo.push(() => attach(binding, spec)); }
      return bindings.delete(binding);
    });
  }
  function commit(next, plan) {
    const removed = ordered().filter(spec => next.get(spec.id) !== spec).reverse();
    const added = plan.filter(spec => descriptors.get(spec.id) !== spec);
    transaction(undo => {
      for (const spec of removed) for (const binding of [...bindings].reverse()) {
        detach(binding, spec); undo.push(() => attach(binding, spec));
      }
      for (const spec of added) for (const binding of bindings) {
        attach(binding, spec); undo.push(() => detach(binding, spec));
      }
      descriptors = next;
      if (removed.length) {
        views = { ...views };
        for (const spec of removed) delete views[spec.id];
      }
    });
  }
  function registerDomain(spec) {
    const descriptor = makeDescriptor(spec);
    const next = new Map(descriptors).set(spec.id, descriptor);
    validateJournalOwnership(next);
    const plan = ordered(next);
    const catalog = parse(descriptor, rawEntries, parseOptions);
    commit(next, plan);
    if (catalog) catalogs.set(spec.id, catalog);
    else catalogs.delete(spec.id);
    disclosureRevision++;
  }
  function unregister(id) {
    if (!descriptors.has(id)) return false;
    if (!descriptors.get(id).optional) throw Error(`Required domain ${id} cannot be removed`);
    const next = new Map(descriptors);
    next.delete(id);
    commit(next, ordered(next));
    catalogs.delete(id);
    disclosureRevision++;
    return true;
  }
  function ingest(entries, options, { remove = [], upsert = [] } = {}) {
    const frozenEntries = domainFrozenDto(entries);
    const table = new Map(descriptors);
    for (const id of remove) table.delete(id);
    for (const spec of upsert) table.set(spec.id, makeDescriptor(spec));
    // Validate and parse the new graph before committing any descriptor or catalog.
    for (const id of remove) if (!table.has(id) && descriptors.get(id)?.optional === false) {
      throw Error(`Required domain ${id} cannot be removed`);
    }
    validateJournalOwnership(table);
    const plan = ordered(table);
    const next = plan.map(spec => [spec.id, parse(spec, frozenEntries, options)]);
    commit(table, plan);
    rawEntries = frozenEntries;
    parseOptions = options;
    catalogs.clear();
    for (const [id, catalog] of next) if (catalog) catalogs.set(id, catalog);
    disclosureRevision++;
  }
  let checkedRevision = -1, referenceIssues;
  function getEntryDiagnostics() {
    if (checkedRevision !== disclosureRevision) {
      referenceIssues = domainFrozenDto(entryCatalogDiagnostics(id => catalogs.get(id)));
      checkedRevision = disclosureRevision;
    }
    return referenceIssues;
  }
  return Object.freeze({ registerDomain, unregister, ingest, bindLifecycle, activeDomains, getEntryDiagnostics, ordered: () => ordered(),
    getDisclosureRevision: () => disclosureRevision,
    providersOf: capability => ordered().filter(spec => spec.capabilities.includes(capability)),
    list: () => domainFrozenDto(ordered().map(({ id, label, version, defaultEnabled, capabilities, codexViews, catalogKind, subkind }) => ({
      id, label, version, enabled: defaultEnabled, capabilities: capabilities || [],
      ...(codexViews ? { codexViews } : {}), catalogKind: catalogKind || id, subkind: subkind || null
    }))),
    getDescriptor: id => descriptors.get(id === 'phenomena' ? 'phenology' : id), getCatalog: id => catalogs.get(id === 'phenomena' ? 'phenology' : id) || null,
    getEvaluatedState: id => descriptors.has(id) ? views[id] || null : null,
    publishViews: next => {
      views = domainFrozenDto(Object.fromEntries(Object.entries(next).filter(([id]) => descriptors.has(id))));
      disclosureRevision++;
    }
  });
}

module.exports = { createDomainRegistry, domainFrozenDto, createDescriptorPersistence };
