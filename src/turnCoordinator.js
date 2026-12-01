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

module.exports = { createTurnCoordinator };
