const { CREATURE_MODES_KEY, CREATURE_MUTED_KEY, createDomainStorageRegistry, registerDomainStorage, domainStorageJournalKeys,
  resolveDomainJournalKey, loadBlacklist, loadMutedPool, loadPoolPolicy, savePoolPolicy, loadWeatherEnabled, saveWeatherEnabled } = require('./storageAdapter');
const { loadChasePins } = require('./bridge');
const { migrateEntryEvents, migrationEntryKey } = require('./saveMigration');
const { loadCreatureJournal, replayCreatureJournal } = require('./creatureJournal');
const { domainFrozenDto } = require('./domainRegistry');

function createPoolCodexService(domains, storage, legacy = {}) {
  const poolKey = id => `__astaria_domain_${id}_pool__`;
  const registeredStorage = new Map();
  const storageRegistry = createDomainStorageRegistry();
  const claimStorage = (id, key, storageMode, rollback) => {
    const prior = registeredStorage.get(id);
    if (key === undefined) { prior?.dispose(); return; }
    if (prior?.key === key && prior.storageMode === storageMode && prior.rollback === rollback) return prior.dispose;
    const remove = registerDomainStorage({ id, journalKey: key, storageMode, rollback, descriptorId: id }, storageRegistry);
    registeredStorage.get(id)?.dispose();
    const entry = { key, storageMode, rollback, dispose() {
      remove();
      if (registeredStorage.get(id) === entry) registeredStorage.delete(id);
    } };
    registeredStorage.set(id, entry);
    return entry.dispose;
  };
  const registerStorageFor = (id, descriptor = domains.getDescriptor?.(id)) => {
    const persistence = descriptor?.persistence;
    return claimStorage(id, resolveDomainJournalKey(id, persistence), persistence?.storageMode || 'legacy-adapter', persistence?.rollback);
  };
  if (domains.bindLifecycle) {
    domains.bindLifecycle(spec => {
      registerStorageFor(spec.id, spec);
      return () => registeredStorage.get(spec.id)?.dispose();
    });
  } else {
    const undo = [];
    try {
      for (const spec of domains.ordered?.() || []) undo.push(registerStorageFor(spec.id, spec));
    } catch (error) {
      for (const dispose of undo.reverse()) dispose?.();
      throw error;
    }
  }
  function journalKeyFor(id) {
    const descriptor = domains.getDescriptor?.(id);
    const owner = descriptor?.id ?? id;
    const persistence = descriptor?.persistence;
    const key = resolveDomainJournalKey(owner, persistence);
    claimStorage(owner, key, persistence?.storageMode || 'legacy-adapter', persistence?.rollback);
    return key;
  }
  function resolveMaterialPoolPolicy(saved, defaultOn) {
    const legacyEnabled = saved && saved.enabled !== undefined ? Boolean(saved.enabled) : defaultOn;
    const plantEnabled = saved && saved.plantEnabled !== undefined ? Boolean(saved.plantEnabled) : legacyEnabled;
    const materialEnabled = saved && saved.materialEnabled !== undefined ? Boolean(saved.materialEnabled) : legacyEnabled;
    return {
      modes: {},
      mutedIds: [],
      global: {},
      ...(saved || {}),
      plantEnabled,
      materialEnabled,
      enabled: Boolean(plantEnabled || materialEnabled)
    };
  }
  function policyKeys(id, saved) {
    if (!saved?.mutedIds?.length && !Object.keys(saved?.modes || {}).length) return saved;
    const entries = domains.getCatalog?.(id)?.all;
    const key = value => migrationEntryKey(value, entries);
    const modes = Object.entries(saved.modes || {});
    return { ...saved, mutedIds: [...new Set((saved.mutedIds || []).map(key))],
      modes: Object.fromEntries(modes.map(([name, mode]) => [key(name), saved.modes[key(name)] ?? mode])) };
  }
  function getPoolPolicy(id) {
    if (legacy[id]) return domainFrozenDto(id === 'creature' ? policyKeys(id, legacy[id].read()) : legacy[id].read());
    if (id === 'material' || id === 'plant') {
      let saved;
      try { saved = JSON.parse(storage.getItem(poolKey('material'))); } catch { saved = null; }
      const defaultOn = domains.getDescriptor?.('material')?.defaultEnabled !== false;
      const resolved = resolveMaterialPoolPolicy(policyKeys('material', saved), defaultOn);
      return domainFrozenDto(id === 'plant' ? { ...resolved, enabled: resolved.plantEnabled } : resolved);
    }
    let saved;
    try { saved = JSON.parse(storage.getItem(poolKey(id))); } catch { saved = null; }
    return domainFrozenDto({ enabled: domains.getDescriptor?.(id)?.defaultEnabled !== false, modes: {}, mutedIds: [], global: {}, ...policyKeys(id, saved) });
  }
  function patchPolicy(id, update) {
    const prior = getPoolPolicy(id);
    if (legacy[id]) return legacy[id].write(update, prior);
    if (id === 'plant' || id === 'material') {
      if (!domains.getDescriptor('material')) throw new Error(`Unknown domain ${id}`);
      const base = getPoolPolicy('material');
      const patch = update || {};
      let nextPlant = base.plantEnabled;
      let nextMaterial = base.materialEnabled;
      if (id === 'plant') {
        if (patch.enabled !== undefined) nextPlant = Boolean(patch.enabled);
        if (patch.plantEnabled !== undefined) nextPlant = Boolean(patch.plantEnabled);
        if (patch.materialEnabled !== undefined) nextMaterial = Boolean(patch.materialEnabled);
      } else {
        if (patch.plantEnabled !== undefined || patch.materialEnabled !== undefined) {
          if (patch.plantEnabled !== undefined) nextPlant = Boolean(patch.plantEnabled);
          if (patch.materialEnabled !== undefined) nextMaterial = Boolean(patch.materialEnabled);
        } else if (patch.enabled !== undefined) {
          nextPlant = Boolean(patch.enabled);
          nextMaterial = Boolean(patch.enabled);
        }
      }
      const next = {
        ...base,
        ...patch,
        plantEnabled: nextPlant,
        materialEnabled: nextMaterial,
        enabled: Boolean(nextPlant || nextMaterial)
      };
      storage.setItem(poolKey('material'), JSON.stringify(next));
      return;
    }
    if (!domains.getDescriptor(id)) throw new Error(`Unknown domain ${id}`);
    storage.setItem(poolKey(id), JSON.stringify({ ...prior, ...update }));
  }
  function readJournalAtKey(id, key, vars, cutoff) {
    if (legacy[id]?.readJournal) return legacy[id].readJournal(vars, cutoff, domains.getCatalog(id)?.all);
    if (id === 'creature') return loadCreatureJournal(vars, cutoff, domains.getCatalog(id)?.all);
    const events = (key !== undefined && Array.isArray(vars[key]) ? vars[key] : [])
      .filter(event => Number.isSafeInteger(event?.floor) && event.floor <= cutoff);
    return migrateEntryEvents(events, domains.getCatalog(id)?.all);
  }
  function readJournal(id, vars, cutoff = Infinity) {
    return readJournalAtKey(id, journalKeyFor(id), vars, cutoff);
  }
  function replay(id, events) {
    if (legacy[id]?.replay) return legacy[id].replay(events);
    if (id === 'creature') return replayCreatureJournal(events, domains.getCatalog(id)?.all || []);
    const spec = domains.getDescriptor(id)?.persistence;
    const init = typeof spec?.initialState === 'function' ? spec.initialState() : spec?.initialState;
    let state = domainFrozenDto(init || {});
    for (const event of events) {
      if (spec?.journalReducer) state = domainFrozenDto(spec.journalReducer(state, domainFrozenDto(event), domains.getCatalog(id)));
    }
    return state;
  }
  function stageEvents(id, vars, additions, floor) {
    const key = journalKeyFor(id);
    if (key === undefined) throw new TypeError(`Domain ${id} has no journal key`);
    const events = readJournalAtKey(id, key, vars, floor);
    for (const event of migrateEntryEvents(additions || [], domains.getCatalog(id)?.all)) {
      const next = { ...event, floor };
      if (!events.some(existing => JSON.stringify(existing) === JSON.stringify(next))) events.push(next);
    }
    const serialize = domains.getDescriptor(id)?.persistence?.serializeEvents;
    const persisted = serialize ? serialize(events, domains.getCatalog(id)) : events;
    return { state: replay(id, events), patch: { [key]: persisted } };
  }
  function journalKeys() {
    return [...new Set([resolveDomainJournalKey('creature'), ...domainStorageJournalKeys(storageRegistry),
      ...Array.from(registeredStorage.values(), entry => entry.key)])];
  }
  function rollbackAfterFloor(chatVars, cutoff, options = {}) {
    return chatVars.rollbackAfterFloor(cutoff, journalKeys(), { ...options, storageRegistry });
  }
  return Object.freeze({ getPoolPolicy, patchPolicy, readJournal, replay, stageEvents, journalKeys, rollbackAfterFloor,
    registerDomainStorage: registerStorageFor });
}

function createLegacyPoolAdapters(host, creature, prefs, writePreference) {
  return {
    weather: {
      read: () => ({ enabled: loadWeatherEnabled(host), modes: Object.fromEntries([
        ...loadChasePins(host).items.map(({ name }) => [name, 'up']),
        ...loadBlacklist(host).map(name => [name, 'down'])
      ]), mutedIds: loadMutedPool(host), global: loadPoolPolicy(host) }),
      write: patch => {
        if (patch.enabled !== undefined) saveWeatherEnabled(host, patch.enabled !== false);
        if (patch.global) savePoolPolicy(host, patch.global);
      }
    },
    creature: {
      read: () => ({ enabled: creature.enabled, modes: creature.poolModes, mutedIds: creature.mutedIds, global: loadPoolPolicy(host) }),
      write(patch) {
        if (patch.enabled !== undefined) { creature.enabled = patch.enabled; prefs.patch({ modCreature: patch.enabled }); }
        if (patch.modes) { creature.poolModes = patch.modes; writePreference(CREATURE_MODES_KEY, patch.modes); }
        if (patch.mutedIds) { creature.mutedIds = patch.mutedIds; writePreference(CREATURE_MUTED_KEY, patch.mutedIds); }
        if (patch.global) savePoolPolicy(host, patch.global);
      },
      readJournal: loadCreatureJournal,
      replay: events => replayCreatureJournal(events, creature.entries)
    }
  };
}

module.exports = { createPoolCodexService, createLegacyPoolAdapters };
