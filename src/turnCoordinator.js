const { domainFrozenDto } = require('./domainRegistry');

function createTurnCoordinator({ domains, pools, injection, estimateTokens }) {
  function evaluateDomains(turnCtx, envView, history, vars, snapshot) {
    const outputs = {};
    const journals = {};
    for (const spec of domains.ordered()) {
      const catalog = domains.getCatalog(spec.id);
      const policy = pools.getPoolPolicy(spec.id);
      const events = pools.readJournal(spec.id, vars, turnCtx.msgId ?? -1);
      const journalState = pools.replay(spec.id, events);
      const silent = turnCtx.pureChassisMode && spec.skipSamplingInPureChassis;
      const args = { turnCtx, envView, catalog, poolPolicy: policy, journalState, history,
        upstream: domainFrozenDto(Object.fromEntries(spec.consumes.map(id => [id, outputs[id]]))) };
      if (['weather', 'creature', 'phenology'].includes(spec.id)) args.internal = { snapshot, vars };
      const result = !policy.enabled || silent ? spec.evaluateSilent?.(args) : spec.evaluate(args);
      outputs[spec.id] = domainFrozenDto(result ?? {});
      journals[spec.id] = { state: journalState, policy, silent };
    }
    return { outputs: Object.freeze(outputs), journals };
  }
  function reduceJournals(turnCtx, evaluated, vars) {
    const patch = {};
    const views = {};
    const floors = {};
    for (const spec of domains.ordered()) {
      const result = evaluated.outputs[spec.id];
      const { state, policy, silent } = evaluated.journals[spec.id];
      let journalState = state;
      if (spec.persistence?.storageMode === 'namespaced' && turnCtx.allowCollect && policy.enabled && !silent && Number.isSafeInteger(turnCtx.msgId)) {
        const additions = spec.collectTurnEvents?.({ turnCtx, evalResult: result, journalState });
        if (additions?.length) {
          const staged = pools.stageEvents(spec.id, vars, additions, turnCtx.msgId);
          journalState = staged.state;
          Object.assign(patch, staged.patch);
        }
      }
      const catalog = domains.getCatalog(spec.id);
      views[spec.id] = spec.projectView?.({ catalog, evalResult: result, journalState, poolPolicy: policy }) ?? result;
      if (result.floorRecord !== undefined) floors[spec.id] = result.floorRecord;
    }
    return { views, floors, patch };
  }
  function projectPrompts(turnCtx, envView, outputs) {
    return injection.renderAll(turnCtx, envView, outputs, estimateTokens);
  }
  return Object.freeze({ evaluateDomains, reduceJournals, projectPrompts,
    commitAndPublish(reduced, breakdown) {
      domains.publishViews(reduced.views);
      injection.publishBreakdown(breakdown);
    } });
}

function createAstariaApi({ version, buildToken, namespaces }) {
  const subscriptions = new Set();
  function subscribe(topics, listener) {
    if (!Array.isArray(topics) || typeof listener !== 'function') throw new TypeError('Invalid store subscription');
    const subscription = { topics: new Set(topics), listener };
    subscriptions.add(subscription);
    return () => subscriptions.delete(subscription);
  }
  function publish(topics) {
    for (const { topics: selected, listener } of [...subscriptions]) {
      const changed = topics.filter(topic => selected.has(topic));
      if (changed.length) {
        try { listener(Object.freeze(changed)); } catch (error) { console.warn('[AstariaWeather] store subscriber failed', error); }
      }
    }
  }
  const api = { version, buildToken };
  for (const [id, methods] of Object.entries({ ...namespaces, store: { ...namespaces.store, subscribe } })) {
    api[id] = Object.freeze(Object.fromEntries(Object.entries(methods).map(([name, method]) => [name,
      typeof method !== 'function' ? method : (...args) => {
        const value = method(...args);
        return value?.then ? value.then(domainFrozenDto) : domainFrozenDto(value);
      }])));
  }
  return { api: Object.freeze(api), publish };
}

module.exports = { createTurnCoordinator, createAstariaApi };
