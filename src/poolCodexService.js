const { domainFrozenDto } = require('./domainRegistry');

function createPoolCodexService(domains, storage, legacy = {}) {
  const journalKey = id => `astaria_domain_${id}_journal`;
  const poolKey = id => `__astaria_domain_${id}_pool__`;
  function getPoolPolicy(id) {
    if (legacy[id]) return domainFrozenDto(legacy[id].read());
    let saved;
    try { saved = JSON.parse(storage.getItem(poolKey(id))); } catch { saved = null; }
    return domainFrozenDto({ enabled: true, modes: {}, mutedIds: [], global: {}, ...saved });
  }
  function patchPolicy(id, update) {
    const prior = getPoolPolicy(id);
    if (legacy[id]) return legacy[id].write(update, prior);
    if (!domains.getDescriptor(id)) throw new Error(`Unknown domain ${id}`);
    storage.setItem(poolKey(id), JSON.stringify({ ...prior, ...update }));
  }
  function readJournal(id, vars, cutoff = Infinity) {
    return (Array.isArray(vars[journalKey(id)]) ? vars[journalKey(id)] : []).filter(event => Number.isSafeInteger(event?.floor) && event.floor <= cutoff);
  }
  function replay(id, events) {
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

module.exports = { createPoolCodexService };
