const { CREATURE_MODES_KEY, CREATURE_MUTED_KEY } = require('./storageAdapter');
const { loadChasePins, loadBlacklist, loadMutedPool, loadPoolPolicy, savePoolPolicy } = require('./bridge');
const { loadCreatureJournal, replayCreatureJournal } = require('./creatureJournal');
const { domainFrozenDto } = require('./domainRegistry');

function createPoolCodexService(domains, storage, legacy = {}) {
  const journalKey = id => `astaria_domain_${id}_journal`;
  const poolKey = id => `__astaria_domain_${id}_pool__`;
  function getPoolPolicy(id) {
    if (legacy[id]) return domainFrozenDto(legacy[id].read());
    let saved;
    try { saved = JSON.parse(storage.getItem(poolKey(id))); } catch { saved = null; }
    return domainFrozenDto({ enabled: domains.getDescriptor?.(id)?.defaultEnabled !== false, modes: {}, mutedIds: [], global: {}, ...saved });
  }
  function patchPolicy(id, update) {
    const prior = getPoolPolicy(id);
    if (legacy[id]) return legacy[id].write(update, prior);
    if (!domains.getDescriptor(id)) throw new Error(`Unknown domain ${id}`);
    storage.setItem(poolKey(id), JSON.stringify({ ...prior, ...update }));
  }
  function readJournal(id, vars, cutoff = Infinity) {
    if (legacy[id]?.readJournal) return legacy[id].readJournal(vars, cutoff);
    if (id === 'creature') return loadCreatureJournal(vars, cutoff);
    return (Array.isArray(vars[journalKey(id)]) ? vars[journalKey(id)] : []).filter(event => Number.isSafeInteger(event?.floor) && event.floor <= cutoff);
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
    const events = readJournal(id, vars, floor);
    for (const event of additions || []) {
      const next = { ...event, floor };
      if (!events.some(existing => JSON.stringify(existing) === JSON.stringify(next))) events.push(next);
    }
    return { state: replay(id, events), patch: { [journalKey(id)]: events } };
  }
  return Object.freeze({ getPoolPolicy, patchPolicy, readJournal, replay, stageEvents,
    journalKeys: () => ['astaria_creature_journal', ...domains.ordered().filter(spec => spec.persistence?.storageMode === 'namespaced').map(spec => journalKey(spec.id))] });
}

function createLegacyPoolAdapters(host, creature, prefs, writePreference) {
  return {
    weather: {
      read: () => ({ enabled: true, modes: Object.fromEntries([
        ...loadChasePins(host).items.map(({ name }) => [name, 'up']),
        ...loadBlacklist(host).map(name => [name, 'down'])
      ]), mutedIds: loadMutedPool(host), global: loadPoolPolicy(host) }),
      write: patch => { if (patch.global) savePoolPolicy(host, patch.global); }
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
