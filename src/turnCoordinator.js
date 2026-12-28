const { isEnvironmentCrossTickAxis, projectSiteSafety, buildBlackboardBase, resolveSafetySite } = require('./envKernel');
const { entryReferenceTokens, resolveEntryReference } = require('./entryIdentity');
const { domainFrozenDto } = require('./domainRegistry');
const { creatureSelectRemoteHook, createCreatureDomain, buildWorldAppearPrompt, appendCreatureDisclosureRule,
  appendCreatureBlueLines, buildCreatureBluePrompt, computeRegionalRumorPool,
  creatureBroadRumorContext, resolveQuestAssistantLastConsumedSig, computeQuestAssistantCommissionState, buildRegionalRumorPrompt } = require('./creaturePool');
const { extractPublicAppearance } = require('./creatures');
const { buildPlantEcologySlice, createMaterialDomain, computeRegionalPlantRumorPool, computeRegionalMaterialCommissionPool } = require('./floraMaterialPool');
const { createWeatherDomain } = require('./engine');
const { createPhenologyDomain } = require('./phenology');
const { collectImpactContributions, createImpactRegistry, buildImpactIndex } = require('./impactBridge');
const { readRecentSignalChat } = require('./dossierParser');
const { vglDescriptorMetadata, readNextTurnCues, createVglRegistry, w3NarrativeOnly, w3EntryRef,
  runVirtualGreenLightTurn } = require('./virtualGreenLight');
const { resolveOccultSystemEnabled, resolveCreatureYieldRule, readWeatherHistory } = require('./bridge');
const { creatureLitKeys, replayCreatureJournal, CREATURE_JOURNAL_KEY } = require('./creatureJournal');
const { COMMISSION_LEDGER_KEY, getAcceptedCommissionMaterialSet } = require('./commissionLedger');
const { COMMISSION_PUBLISHER_ANCHOR, buildCommissionMaterialPool, evaluateCommissionRefreshNeed, buildCommissionPromptBlock } = require('./commissionPool');
const { getEffectiveGeo, getSubRegionShape } = require('./effectiveGeo');
const { BOOK_SHOP_INTENT_KEY, normalizeBookShopIntent } = require('./storageAdapter');
const { createTurnRuntimeOperations } = require('./turnRuntimeOperations');

function turnSplitCreatureAndQuestAssistantWire(creatureEcologyRaw, questAssistantRaw, creatureYieldRule) {
  const baseRaw = String(creatureEcologyRaw || '');
  const qaRaw = String(questAssistantRaw || '');
  const creatureEcologyBody = baseRaw ? (creatureYieldRule ? `${baseRaw}\n${creatureYieldRule}` : baseRaw) : '';
  if (!qaRaw) {
    return { creatureTextRaw: baseRaw, creatureText: creatureEcologyBody, creatureEcologyRaw: baseRaw, creatureEcologyBody, questAssistantRaw: '', questAssistantBody: '' };
  }
  if (!baseRaw) {
    const creatureTextRaw = `<creature_ecology>\n${qaRaw}\n</creature_ecology>`;
    const creatureText = creatureYieldRule ? `${creatureTextRaw}\n${creatureYieldRule}` : creatureTextRaw;
    return { creatureTextRaw, creatureText, creatureEcologyRaw: '', creatureEcologyBody: '', questAssistantRaw: qaRaw, questAssistantBody: creatureText };
  }
  const creatureTextRaw = baseRaw.replace('</creature_ecology>', () => `${qaRaw}\n</creature_ecology>`);
  const creatureText = creatureYieldRule ? `${creatureTextRaw}\n${creatureYieldRule}` : creatureTextRaw;
  const questAssistantBody = `\n${qaRaw}`;
  return { creatureTextRaw, creatureText, creatureEcologyRaw: baseRaw, creatureEcologyBody, questAssistantRaw: qaRaw, questAssistantBody };
}
function turnW3ApplyModifiers(spec, modifiers, envView, blackboard, snapshot, turnCtx) {
  if (!modifiers) return {envView,blackboard,effects:[]};
  const permitted = new Set(spec.modifierAxes || (spec.id === 'creature'
    ? ['axis.temperature','axis.moisture','axis.mana','axis.intensity','axis.safety','ecology.multiplier'] : []));
  const {environmentPatch,ecologyMultiplier,nextEffects} = modifiers;
  const axes = { ...envView.axes };
  let changed = false;
  for (const [key, value] of Object.entries(environmentPatch?.axes || {})) {
    const axis = `axis.${key}`;
    if (Number.isFinite(value) && permitted.has(axis) && isEnvironmentCrossTickAxis(axis)) {
      axes[key] = Math.min(100, Math.max(0, value));
      changed = true;
    }
  }
  if (changed) envView = domainFrozenDto(projectSiteSafety({ ...envView, axes }, axes.safety));
  const ecology = { ...blackboard.ecology, ...envView.ecology };
  if (Number.isFinite(ecologyMultiplier)&&permitted.has('ecology.multiplier')) ecology.multiplier=Math.min(10,Math.max(.05,ecologyMultiplier));
  blackboard=Object.freeze({...blackboard,base:Object.freeze({...blackboard.base,environment:envView}),ecology:Object.freeze(ecology)});
  const effects = [];
  const slot = envView.time?.totalSlots;
  if (Number.isSafeInteger(slot) && Number.isSafeInteger(turnCtx.msgId)) for (const effect of Array.isArray(nextEffects)?nextEffects:[]) {
    if (!permitted.has(effect?.axis) || !Number.isFinite(effect.offset)) continue;
    if (!isEnvironmentCrossTickAxis(effect.axis)) continue;
    if (!Number.isSafeInteger(effect.expiresAt) || effect.expiresAt<slot || effect.expiresAt>slot+1440) continue;
    effects.push({...effect,sourceDomain:spec.id});
  }
  return {envView,blackboard,effects};
}

function turnPlantRemoteHook(entry, context, snapshot, seed) {
  const hook = creatureSelectRemoteHook(entry, context);
  const appearance = extractPublicAppearance(entry, { anonymous: true });
  const hidden = [entry.name, ...(entry.aliases || [])].filter(Boolean);
  const observable = text => {
    const parts = String(text || '').split(/[；;。！？\n]/)[0].split(/[，,]/);
    const clauses = [];
    for (const part of parts) {
      if (!part || /[|｜<>]|剥开|切开|掰开|研磨|服用|烘烤|药|入味|功效|用途|炼制|治疗|解毒|食用|采摘|咀嚼|内服|毒性|配方/.test(part)
          || hidden.some(name => part.includes(name)) || clauses.join('，').length + part.length > 55) break;
      clauses.push(part);
    }
    return clauses.join('，');
  };
  const text = (hook.matched && observable(hook.text)) || observable(appearance) || '远处植被间有一抹难辨的轮廓';
  const slice = buildPlantEcologySlice(entry, snapshot, seed);
  const label = slice.toxicLabel || slice.label;
  return { text: label ? `${text}；切面参考:${label}` : text };
}

function turnPublicMaterialNames(entry, litKeys, materials, impacts, creatures) {
  const names = new Set();
  for (const part of entry.fragments || []) {
    if (part.group === 'drop' && litKeys.includes(part.key) && part.name) names.add(part.name);
  }
  for (const item of materials || []) {
    if (!item.name || item.disabled || item.admission?.wikiEligible === false || item.admission?.reason === 'xsm_rule_error'
      || item.occultExclusive || item.w3?.occultExclusive || item.hidden || item.secret || item.public === false) continue;
    const sources = String(item.sourceCreature || item.fields?.['来源生物'] || '').split(/[、，,；;]/).map(name => name.trim());
    if (sources.some(ref => resolveEntryReference(creatures, ref) === entry) || impacts.some(hit => hit.domain === 'material' && hit.sourceDomain === 'creature'
      && (hit.sourceId && hit.sourceId === entry.stableId && hit.entryId === item.stableId || hit.sourceName === entry.name && hit.targetName === item.name))) names.add(item.name);
  }
  return [...names].filter(name => typeof name === 'string' && !/[<>|\n：:]/.test(name) && name.length <= 16).slice(0, 2);
}

function createTurnCoordinator({ domains, pools, injection, estimateTokens, phenologyExtensions }) {
  // Pre-registry embedders supplied bare built-in evaluators. Borrow only their
  // coordination contract, never sampling, persistence, or lifecycle methods.
  const legacyFactories = new Map([[ 'weather', createWeatherDomain ], [ 'creature', createCreatureDomain ],
    [ 'material', createMaterialDomain ], [ 'phenology', createPhenologyDomain ]]);
  const orderedSpecs = () => domains.ordered().map(spec => {
    if (domains.activeDomains || spec.capabilities != null || !legacyFactories.has(spec.id)) return spec;
    const builtin = legacyFactories.get(spec.id)();
    const keys = ['capabilities','impactSources','impactTargets','applyModifiers','preparePressureReplay','signalExports','signalAliases','signalMappings'];
    return { ...Object.fromEntries(keys.filter(key => key in builtin).map(key => [key, builtin[key]])), ...spec };
  });
  const has = (spec, cap) => (spec.capabilities || []).includes(cap);
  function turnW3CollectCurrentImpacts(snapshot, outputs, active, catalogs, impactIndex) {
    const sourceRows = [];
    const addPickedSource = (entry, sourceDomain) => {
      if (!entry || sourceRows.some(row => row.entry === entry && row.sourceDomain === sourceDomain)) return;
      sourceRows.push({ entry, sourceDomain, appliesAtSlot: snapshot.time?.totalSlots });
    };
    for (const spec of active) {
      const catalog = catalogs[spec.id], output = outputs[spec.id];
      if (!output) continue;
      for (const entry of spec.impactSources?.({catalog, snapshot, output}) || []) addPickedSource(entry, spec.id);
    }
    return collectImpactContributions(sourceRows, impactIndex, { location: snapshot.location, appliesAtSlot: snapshot.time?.totalSlots }).contributions;
  }
  function evaluateDomains(turnCtx, envView, history, vars, snapshot) {
    const pressureWrites = new Map();
    const mergePressure = (pressure, slots, provider) => {
      for (const [slot, reading] of Object.entries(slots)) {
        pressure[slot] = reading?.value ?? reading;
        if (!pressureWrites.has(slot)) pressureWrites.set(slot, new Map());
        pressureWrites.get(slot).set(provider.id, pressure[slot]);
      }
    };
    history = history.filter(row => row.generated !== false);
    const frozenSnapshot = domainFrozenDto(snapshot);
    const outputs = {};
    const journals = {};
    const crossTickEffects = [];
    let activeImpacts = [];
    history = (history || []).filter(row=>row && (!Number.isSafeInteger(turnCtx.msgId) || row.msgId == null || Number(row.msgId)<turnCtx.msgId));
    let blackboard = buildBlackboardBase({snapshot:{...snapshot,msgId:turnCtx.msgId},history});
    let currentEnvView = blackboard.base.environment;
    const preparedPressure = new Map();
    // Pressure is a declared capability, not a singleton phenology role. Keep the
    // legacy `preparedReplay` DTO for each provider while merging their exported
    // slot readings into the shared blackboard without changing existing DTOs.
    const ensurePressureReplay = provider => {
      if (!provider) return null;
      if (preparedPressure.has(provider.id)) return preparedPressure.get(provider.id);
      const phaseSnapshot = Object.freeze({ ...frozenSnapshot, environment: currentEnvView });
      const catalog = catalogs[provider.id];
      const replayHook = provider.preparePressureReplay || provider.prepareReplay;
      const replay = typeof replayHook === 'function'
        ? replayHook({ snapshot: phaseSnapshot, history, catalog, blackboard, turnCtx, extensions: phenologyExtensions }) ?? null
        : null;
      preparedPressure.set(provider.id, replay);
      return replay;
    };
    const ensurePressure = () => {
      const pressure = { ...(blackboard.base.pressure || {}) };
      let found = false;
      for (const provider of pressureProviders) {
        const slots = ensurePressureReplay(provider)?.slots;
        if (!slots) continue;
        found = true;
        mergePressure(pressure, slots, provider);
      }
      if (found) blackboard = Object.freeze({...blackboard,base:Object.freeze({...blackboard.base,pressure:Object.freeze(pressure)})});
    };
    const chat = turnCtx.recentChatText ?? turnCtx.chatHistory ?? turnCtx.chat;
    const recentChatText = readRecentSignalChat(chat ?? [turnCtx.recentAiTexts?.[0], turnCtx.recentUserTexts?.[0]], turnCtx.msgId);
    const specs = orderedSpecs();
    const signalExports = {};
    const policies = new Map(specs.map(spec => [spec.id, pools.getPoolPolicy(spec.id)]));
    const canEvaluate = spec => policies.get(spec.id).enabled && !(turnCtx.pureChassisMode && spec.skipSamplingInPureChassis);
    const active = domains.activeDomains?.(canEvaluate) ?? specs.filter(canEvaluate);
    const pressureProviders = active.filter(spec => spec.preparePressureReplay || spec.prepareReplay || has(spec, 'pressureProvider'));
    const activeSet = new Set(active);
    const catalogs = Object.fromEntries(active.map(spec => [spec.id, domains.getCatalog(spec.id)]));
    const impactRegistry = createImpactRegistry({defaults:false});
    for (const spec of active) {
      impactRegistry.registerDescriptor(spec);
    }
    const impactIndex = buildImpactIndex(catalogs, impactRegistry);
    const occultEnabled = resolveOccultSystemEnabled(vars, turnCtx.occultSystemEnabled);
    const metadata = vglDescriptorMetadata(active);
    const nextTurnCues = domainFrozenDto(turnCtx.preparedCues ?? readNextTurnCues(vars, catalogs, createVglRegistry({ metadata })));
    const acceptedCommissionMaterials = (!turnCtx.pureChassisMode && turnCtx.prefs?.commissionEnabled !== false)
      ? domainFrozenDto([...getAcceptedCommissionMaterialSet(vars?.[COMMISSION_LEDGER_KEY], { maxFloor: turnCtx.msgId })])
      : domainFrozenDto([]);
    const domainTurnCtx = acceptedCommissionMaterials.length
      ? domainFrozenDto({ ...turnCtx, commissionMaterials: acceptedCommissionMaterials })
      : turnCtx;
    for (const spec of specs) {
      const catalog = domains.getCatalog(spec.id);
      const policy = policies.get(spec.id);
      // Impacts are material inputs, not XSM blackboard mutations. Resolve them only
      // after weather/phenology have produced their actual picks and before material evaluates.
      if (has(spec,'impactConsumer') || spec.impactTargets?.length) activeImpacts = turnW3CollectCurrentImpacts(snapshot, outputs, active, catalogs, impactIndex);
      const events = pools.readJournal(spec.id, vars, turnCtx.msgId ?? -1);
      const journalState = pools.replay(spec.id, events);
      const silent = !activeSet.has(spec);
      if (pressureProviders.length && !silent && (has(spec, 'pressureConsumer') || spec.manifest)) ensurePressure();
      const phaseSnapshot=Object.freeze({...frozenSnapshot,environment:currentEnvView});
      const args = { turnCtx: domainTurnCtx, envView:currentEnvView, blackboard, catalog, poolPolicy: policy, journalState, history,
        ...(pressureProviders.includes(spec) ? { preparedReplay: ensurePressureReplay(spec) } : {}),
        upstream: domainFrozenDto(Object.fromEntries([...(spec.consumes || []),...(spec.optionalConsumes || [])].filter(id => outputs[id]).map(id => [id, outputs[id]]))),
        promptEstimateTokens: estimateTokens };
      const signals = {};
      const aliases = {};
      const impacts = domainFrozenDto(activeImpacts);
      const readPath = path => path.split('.').reduce((value, key) => value?.[key], args.upstream);
      for (const [name, path] of Object.entries(spec.signalMappings || {})) {
        if (typeof path === 'string') {
          const value = readPath(path);
          if (value !== undefined) signals[name] = value;
        } else if (typeof path === 'function') {
          const value = path({ upstream:args.upstream, blackboard, impacts });
          if (value !== undefined) signals[name] = value;
        }
      }
      for (const [alias, source] of Object.entries(spec.signalAliases || {})) {
        const value = source === '$impacts' ? impacts : readPath(source);
        if (value !== undefined) aliases[alias] = value;
      }
      const signalCtx = Object.freeze({ envView:currentEnvView, blackboard, snapshot:phaseSnapshot,
        ...Object.assign({}, ...Object.keys(args.upstream).map(id => signalExports[id])), ...aliases,
        signals:domainFrozenDto(signals), impacts, upstreamContext:args.upstream, upstream:args.upstream,
        prevPhenomena:blackboard.prevPhenomena, activeCrossTickEffects:blackboard.activeCrossTickEffects,
        recentChatText:Object.freeze(recentChatText),
        occultSystemEnabled: occultEnabled,
        bookShopIntent: normalizeBookShopIntent(vars?.[BOOK_SHOP_INTENT_KEY]),
        bookHistory: Array.isArray(vars?.astaria_weather_history) ? vars.astaria_weather_history : history,
        nextTurnCues });
      Object.assign(args, { snapshot: phaseSnapshot, signalCtx, journalEvents: domainFrozenDto(events) });
      const blocked = canEvaluate(spec) && silent;
      const result = blocked ? undefined : silent ? spec.evaluateSilent?.(args) : spec.evaluate(args);
      outputs[spec.id] = domainFrozenDto(result ?? {});
      if (pressureProviders.includes(spec) && result?.slots) {
        const pressure = { ...(blackboard.base.pressure || {}) };
        mergePressure(pressure, result.slots, spec);
        blackboard = Object.freeze({ ...blackboard, base: Object.freeze({ ...blackboard.base, pressure: Object.freeze(pressure) }) });
        preparedPressure.set(spec.id, { ...(preparedPressure.get(spec.id) || {}), ...result });
      }
      if (policy.enabled && !silent) {
        signalExports[spec.id] = Object.fromEntries(Object.entries(spec.signalExports || {}).map(([name, select]) => {
          const value = select({ output: outputs[spec.id], catalog });
          return [name, value === catalog || value === outputs[spec.id] ? value : domainFrozenDto(value)];
        }));
        const modifiers = spec.applyModifiers?.(outputs[spec.id],Object.freeze({blackboard,envView:currentEnvView}));
        const applied = turnW3ApplyModifiers(spec,modifiers,currentEnvView,blackboard,snapshot,turnCtx);
        currentEnvView = applied.envView;
        blackboard = applied.blackboard;
        crossTickEffects.push(...applied.effects);
      }
      journals[spec.id] = { state:journalState, policy, silent };
    }
    const delivery = projectTurnDelivery({ turnCtx, history, rawHistory: readWeatherHistory(vars || {}), vars, snapshot, currentEnvView, catalogs, active, policies,
      outputs, journals, activeImpacts, metadata, nextTurnCues, occultEnabled });
    const resolvedSnapshot = Object.freeze({...frozenSnapshot,environment:currentEnvView,
      ...(frozenSnapshot.currentRegion ? {currentRegion:Object.freeze({...frozenSnapshot.currentRegion,environment:currentEnvView})} : {})});
    const pressureSlotConflicts = Array.from(pressureWrites).filter(([, writers]) => writers.size > 1)
      .map(([slot, writers]) => ({ slot, providers: [...writers.keys()], value: blackboard.base.pressure[slot] }));
    return {outputs:Object.freeze(outputs),delivery,journals,resolvedSnapshot,safetyState:blackboard.safetyState,blackboard,crossTickEffects:domainFrozenDto(crossTickEffects),
      diagnostics: domainFrozenDto({ pressureSlotConflicts })};
  }
  function projectTurnDelivery({ turnCtx, history, rawHistory, vars, snapshot, currentEnvView, catalogs, active, policies,
    outputs, journals, activeImpacts, metadata, nextTurnCues, occultEnabled }) {
    const weatherId = active.find(spec => has(spec, 'weatherImpactSource'))?.id;
    const phenomenonId = active.find(spec => has(spec, 'phenologyImpactSource'))?.id;
    const monsterId = active.find(spec => has(spec, 'monsterDisclosure'))?.id;
    const resourceId = active.find(spec => has(spec, 'resourceDisclosure'))?.id;
    const resources = outputs[resourceId] || {};
    const phenomenon = outputs[phenomenonId]?.picked;
    let delivery;
    const local = snapshot.currentSubRegion || snapshot.currentRegion;
    const localEventTokens = [...new Set([local?.special?.name, snapshot.localSurprise?.name,
      ...[phenomenon, ...(outputs[phenomenonId]?.active || [])].flatMap(entryReferenceTokens),
      ...(activeImpacts || []).map(item => item.sourceName)].filter(Boolean))];
    const hookCtx = { weatherLabel: local?.base?.label || local?.base?.name,
      periodId: snapshot.periodId || snapshot.time?.periodId || snapshot.period,
      ecologySeed: `${snapshot.seed || ''}|${snapshot.currentRegion?.id || snapshot.currentRegion?.regionId || ''}|${snapshot.currentSubRegion?.id || snapshot.currentSubRegion?.subRegionId || ''}|${turnCtx.msgId || 0}`,
      localEventNames: localEventTokens, localEventTokens };
    if (outputs[monsterId]?.view) {
      const creature = outputs[monsterId];
      let promptText = creature.promptText || '';
      let auditItems = creature.auditItems;
      if (creature.distantEntry) {
        const hook = creatureSelectRemoteHook(creature.distantEntry, hookCtx);
        const visible = /^- 前台可见：.*$/m;
        const silhouetteShown = visible.exec(promptText)?.[0].includes(hook.text);
        if (hook.matched && !silhouetteShown) {
          const replace = text => text.replace(visible, line => `${line}\n- 远景动静：${hook.text}`);
          promptText = replace(promptText);
          auditItems = auditItems?.map(row => ({ ...row, text: replace(row.text) }));
        }
        if (creature.worldAppearEntry) {
          const hookInScene = Boolean(silhouetteShown || promptText.includes(`- 远景动静：${hook.text}`));
          const sightings = creature.worldAppearEntries || [creature.worldAppearEntry];
          const block = buildWorldAppearPrompt(sightings.map((entry, i) => ({ entry,
            hook: i ? creatureSelectRemoteHook(entry, hookCtx) : hook, hookInScene: !i && hookInScene,
            unlocked: Boolean(creature.unlocked?.[entry.codexId]),
            appearanceUnlocked: creatureLitKeys(creature.view?.fragmentLights?.[entry.codexId]).includes('appearance') })));
          promptText = promptText.replace('</creature_ecology>', () => `${block}\n</creature_ecology>`);
        }
      }
      outputs[monsterId] = domainFrozenDto({ ...creature, promptText, auditItems });
    }
    if (!turnCtx.pureChassisMode) {
      const creature = outputs[monsterId];
      const previousVisible = w3NarrativeOnly(turnCtx.recentAiTexts?.[0] || turnCtx.latestRawAiMessage || '').slice(-800);
      const currentVisible = w3NarrativeOnly(turnCtx.recentUserTexts?.[0] || turnCtx.userText || '', false);
      const catalogRows = active.flatMap(spec => {
        const catalog = catalogs[spec.id];
        if (spec.wakeCatalogRows) return spec.wakeCatalogRows({catalog, output:outputs[spec.id], poolPolicy: policies.get(spec.id)}) || [];
        if (!spec.vglDomain && !has(spec,'wakeCatalog')) return [];
        return (catalog?.all || []).map(entry => ({ entry,
          domain: entry.subkind === 'plant' ? 'creature' : spec.id,
          subkind: entry.subkind || (has(spec,'monsterDisclosure') ? 'monster' : undefined) }));
      });
      const config = turnCtx.wakeConfig || {};
      const localWeather = [local?.special, snapshot.localSurprise].filter(Boolean);
      const companion = creature?.view?.companion;
      const creatures = catalogs[monsterId]?.all || [];
      const bookId = active.find(spec => has(spec, 'bookShop'))?.id;
      const bookOut = bookId ? outputs[bookId] : null;
      const deliveredBookIds = Array.isArray(bookOut?.shopOccupiedIds)
        ? bookOut.shopOccupiedIds.filter(Boolean)
        : [
            ...(Array.isArray(bookOut?.shopPickedIds) ? bookOut.shopPickedIds : []),
            ...(bookOut?.shopIntentText && bookOut?.activeIntent?.entryId ? [bookOut.activeIntent.entryId] : [])
          ].filter(Boolean);
      const explicitCueIds = new Set((nextTurnCues || []).map(cue => cue?.entryId).filter(Boolean));
      const companionOccupiedRefs = (companion?.pickedRefs || []).filter(id => !explicitCueIds.has(id));
      const occupied = [
        ...localWeather.map(hit => w3EntryRef(catalogs[weatherId]?.byName?.[hit.name], 'weather')),
        w3EntryRef(phenomenon, 'phenology'),
        ...[...(creature?.revealedIds || []), ...(creature?.distantEntries || [creature?.distantEntry]).map(entry => entry?.codexId), ...companionOccupiedRefs]
          .filter(Boolean).map(id => w3EntryRef(creatures.find(row => row.codexId === id), 'creature')),
        ...[...(resources.plantNear || []), resources.plantFar].filter(Boolean)
          .map(entry => w3EntryRef(entry, 'creature', 'plant')),
        ...deliveredBookIds.map(entryId => ({ domain: 'book', entryId }))
      ].filter(Boolean);
      const nearPlantRefSet = new Set((resources.plantNear || []).map(item => w3EntryRef(item, 'creature', 'plant')?.entryId).filter(Boolean));
      const access = (entry, ref) => ref?.subkind === 'plant'
        ? { unlocked: Boolean(journals[resourceId]?.state?.seen?.includes(ref.entryId) || nearPlantRefSet.has(ref.entryId)),
          litKeys: Object.keys(resources.sectionFloors?.[ref.entryId] || {}) }
        : { unlocked: Boolean(creature?.unlocked?.[entry.codexId]), litKeys: creatureLitKeys(creature?.view?.fragmentLights?.[entry.codexId]) };
      const publicMaterials = entry => turnPublicMaterialNames(entry, access(entry).litKeys, catalogs[resourceId]?.materials, activeImpacts || [], creatures);
      const plantFar = resources.plantFar;
      const plantFarHook = plantFar ? turnPlantRemoteHook(plantFar, hookCtx, snapshot,
        `${snapshot.seed || turnCtx.seed || 'astaria'}|${turnCtx.msgId || 0}`) : null;
      const plantFarText = plantFar ? buildWorldAppearPrompt([{ entry: plantFar, hook: plantFarHook,
        unlocked: false, nameUnlocked: false, appearanceUnlocked: false }], hookCtx) : '';
      const location = { ...currentEnvView?.location, ...snapshot.location };
      const safetySite = resolveSafetySite(location);
      const siteTags = Array.isArray(location.siteTags) ? location.siteTags : [...(safetySite.tags || [])];
      const siteBiomes = Array.isArray(location.biomes) ? location.biomes : (safetySite.biomes || []);
      const creatureYieldRule = resolveCreatureYieldRule({ ...snapshot, environment: currentEnvView }, turnCtx.pureChassisMode);
      const virtual = runVirtualGreenLightTurn({ frequency: turnCtx.frequency, catalogRows,history,config,metadata,cues:nextTurnCues,occupied,
        calendarState: snapshot.time, site: { ...location, gateMode: currentEnvView?.ecology?.gateMode ?? safetySite.gateMode,
          siteTags, biomes: siteBiomes,
          landmarkTerms: [location.landmark?.name, ...(location.landmark?.aliases || []), location.city, location.siteName].filter(Boolean) },
        plantNear: resources.plantNear, plantFar: plantFarText, ambientText: resources.ambientText,
        renderCreatureSlot: lines => {
          const prompt = appendCreatureDisclosureRule(appendCreatureBlueLines(creature?.promptText || '', lines));
          return prompt ? { text: creatureYieldRule ? `${prompt}\n${creatureYieldRule}` : prompt, raw: prompt } : { text: '', raw: '' };
        },
        resources:resources.candidates||[],resourceIntent:resources.resourceIntent===true,
        occultEnabled:occultEnabled,wakeMessages:turnCtx.wakeMessages,
        bookJournalState: bookId ? journals[bookId]?.state || null : null,
        inventoryItems: Array.isArray(turnCtx.statData?.inventoryItems) ? turnCtx.statData.inventoryItems : [],
        userText: currentVisible,
        previousAssistantText:previousVisible,
        estimateTokens,resolveNarrativeAccess:access,audit:turnCtx.auditInjection,
        renderMonster: entry => {
          if (!creature?.enabled) return '';
          const { unlocked, litKeys } = access(entry);
          return buildCreatureBluePrompt(entry, litKeys, { unlocked, publicMaterials: publicMaterials(entry), occultEnabled });
        } });
      const deliveredResources = virtual.receipts.filter(row=>row.kind==='guaranteed'||row.kind==='resource');
      delivery = virtual;
      // Only accepted receipts reserve a wake slot. Draw background rows last, outside the passive budget.
      let plantRumorRows = [];
      let materialRumorRows = [];
      let baseCreatureRaw = virtual.creatureTextRaw || (creature ? appendCreatureDisclosureRule(creature.promptText || '') : '');
      let questAssistantRaw = '';
      const contextText = `${currentVisible} ${previousVisible}`;
      const broadRumor = creatureBroadRumorContext(contextText);
      const consumedQaSig = turnCtx.lastQuestAssistantSignature !== undefined
        ? String(turnCtx.lastQuestAssistantSignature || '')
        : resolveQuestAssistantLastConsumedSig(rawHistory || history, turnCtx.msgId, { isCompletedAssistant: turnCtx.isCompletedAssistant === true });
      const qaState = computeQuestAssistantCommissionState({
        statData: turnCtx.statData,
        snapshot: { ...snapshot, environment: currentEnvView },
        questAssistantWorldbook: turnCtx.questAssistantWorldbook === true,
        msgId: turnCtx.msgId,
        lastInjectedSignature: consumedQaSig
      });
      const questAssistantActive = qaState.active;
      const hasNearEncounter = Boolean(creature?.revealedId || creature?.revealedIds?.length);
      const resourcePolicy = resourceId ? policies.get(resourceId) : null;
      if (creature?.enabled && creature.rumorContext && (!hasNearEncounter || broadRumor || questAssistantActive)) {
        const excluded = new Set(creature.rumorExcluded);
        const materialExcluded = new Set();
        for (const ref of [...occupied, ...virtual.receipts.map(row => row.ref)]) {
          if (ref.domain === 'material') {
            materialExcluded.add(ref.entryId);
            const matEntry = catalogs[resourceId]?.materials?.find(item => w3EntryRef(item, 'material')?.entryId === ref.entryId);
            if (matEntry) materialExcluded.add(matEntry.name);
            continue;
          }
          if (ref.domain !== 'creature') continue;
          excluded.add(ref.entryId);
          const entry = (ref.subkind === 'plant' ? catalogs[resourceId]?.plants : creatures)
            ?.find(item => w3EntryRef(item, 'creature', ref.subkind)?.entryId === ref.entryId);
          if (entry) excluded.add(entry.name);
        }
        const policy = policies.get(monsterId);
        const monsterRows = computeRegionalRumorPool({ frequency: turnCtx.frequency, entries: creatures, snapshot: { ...snapshot, environment: currentEnvView },
          selected: [...excluded], contextText, publicMaterials, mutedIds: policy.mutedIds, poolModes: policy.modes,
          questAssistant: questAssistantActive });
        if (resourceId && resourcePolicy?.plantEnabled !== false) plantRumorRows = computeRegionalPlantRumorPool(catalogs[resourceId]?.plants, currentEnvView, {
          frequency: turnCtx.frequency, excluded, broad: broadRumor, commission: questAssistantActive, catalogs: { creatures }, policy: resourcePolicy,
          seed: snapshot.seed || turnCtx.seed, occultEnabled: occultEnabled });
        if (questAssistantActive && resourceId && resourcePolicy?.materialEnabled !== false) {
          for (const row of monsterRows) for (const matName of row.publicMaterials || []) materialExcluded.add(matName);
          materialRumorRows = computeRegionalMaterialCommissionPool(catalogs[resourceId]?.materials, currentEnvView, {
            excluded: materialExcluded, catalogs: { creatures }, policy: resourcePolicy,
            seed: snapshot.seed || turnCtx.seed, occultEnabled: occultEnabled,
            guaranteedIds: new Set(resources.pickedIds || [])
          });
        }
        const rumorRows = [...monsterRows, ...plantRumorRows, ...materialRumorRows];
        const tail = buildRegionalRumorPrompt(rumorRows, { ...creature.rumorContext, questAssistant: questAssistantActive });
        if (tail) {
          if (questAssistantActive) {
            questAssistantRaw = tail;
          } else {
            baseCreatureRaw = baseCreatureRaw
              ? baseCreatureRaw.replace('</creature_ecology>', () => `${tail}\n</creature_ecology>`)
              : `<creature_ecology>\n${tail}\n</creature_ecology>`;
          }
          outputs[monsterId] = domainFrozenDto({ ...creature, rumorRows });
        }
      }
      const splitWire = turnSplitCreatureAndQuestAssistantWire(baseCreatureRaw, questAssistantRaw, creatureYieldRule);
      const nextStagedSig = questAssistantActive && questAssistantRaw ? qaState.signature : '';
      const nextConsumedSig = qaState.rawActive ? consumedQaSig : '';
      const commissionEnabledNow = turnCtx.prefs?.commissionEnabled !== false;
      const commissionMaxNow = turnCtx.prefs?.commissionMax ?? 3;
      const nextTargetFloor = turnCtx.isCompletedAssistant
        ? (Number.isSafeInteger(turnCtx.msgId) ? turnCtx.msgId + 2 : 1)
        : (Number.isSafeInteger(turnCtx.msgId) ? turnCtx.msgId + 1 : 1);
      const commissionRefreshDecision = evaluateCommissionRefreshNeed({
        ledger: vars?.[COMMISSION_LEDGER_KEY],
        snapshot: { ...snapshot, environment: currentEnvView },
        commissionEnabled: commissionEnabledNow,
        pureChassisMode: Boolean(turnCtx.pureChassisMode),
        maxCount: commissionMaxNow,
        targetFloor: nextTargetFloor
      });
      const commissionMatPool = commissionRefreshDecision.shouldRefresh
        ? buildCommissionMaterialPool({
            materialCatalog: catalogs[resourceId || 'material'] || domains.getCatalog('material'),
            creatureCatalog: catalogs[monsterId || 'creature'] || domains.getCatalog('creature'),
            snapshot: { ...snapshot, environment: currentEnvView },
            occultEnabled
          })
        : null;
      const commissionPromptText = commissionEnabledNow
        ? buildCommissionPromptBlock({
            ledger: vars?.[COMMISSION_LEDGER_KEY],
            snapshot: { ...snapshot, environment: currentEnvView },
            materialPool: commissionMatPool,
            refreshDecision: commissionRefreshDecision,
            occultEnabled,
            preferredTrades: turnCtx.prefs?.commissionTrades,
            seed: snapshot.seed || turnCtx.seed || ''
          })
        : '';
      // InjectionRegistry accepts receipts only when the final wire matches byte for byte.
      // Commission prompts ride on publisherWindow -> GENERATE_AFTER_DATA so VGL wires stay pure.
      delivery = domainFrozenDto({
        ...virtual,
        ...splitWire,
        commissionMode: commissionEnabledNow,
        commissionTargetFloor: nextTargetFloor,
        commissionRefresh: Boolean(commissionRefreshDecision.shouldRefresh),
        commissionRefreshReason: commissionRefreshDecision.reason || '',
        commissionPromptText,
        commissionPublisherAnchor: COMMISSION_PUBLISHER_ANCHOR,
        questAssistantActive: Boolean(questAssistantActive && questAssistantRaw),
        questAssistantSignature: nextStagedSig,
        questAssistantLedger: { stagedSig: nextStagedSig, consumedSig: nextConsumedSig },
        questAssistantMeta: {
          plantEnabled: Boolean(resourceId && resourcePolicy?.plantEnabled !== false),
          materialEnabled: Boolean(resourceId && resourcePolicy?.materialEnabled !== false)
        }
      });
      if (resourceId) outputs[resourceId] = domainFrozenDto({ ...resources, plantRumorRows, pickedIds:deliveredResources.map(row=>row.ref.entryId),
        deliveredRefs:deliveredResources.map(row=>row.ref),promptText:virtual.text,virtualGreenLight:delivery });
    }
    if(outputs[monsterId]?.view){
      const creature=outputs[monsterId];
      const rendered = delivery?.creatureText;
      const promptText = rendered === undefined ? appendCreatureDisclosureRule(creature.promptText || '')
        : delivery?.creatureTextRaw || '';
      const creatureEcologyRaw = rendered === undefined ? promptText : (delivery?.creatureEcologyRaw ?? '');
      const questAssistantRaw = delivery?.questAssistantRaw || '';
      const questAssistantActive = Boolean(delivery?.questAssistantActive);
      const questAssistantSignature = delivery?.questAssistantSignature || '';
      const questAssistantMeta = delivery?.questAssistantMeta || null;
      outputs[monsterId]=domainFrozenDto({...creature,promptText,creatureEcologyRaw,questAssistantRaw,questAssistantActive,questAssistantSignature,questAssistantMeta,
        view:{...creature.view,promptText,creatureEcologyRaw,questAssistantRaw,questAssistantActive,questAssistantSignature,questAssistantMeta}});
    }
    return delivery;
  }
  function composeQuestAssistantRumor({ snapshot, frequency, creatureState, vars = {}, msgId = -1, contextText = '', plantEnabled, materialEnabled, extraExcluded = [], occultEnabled = false } = {}) {
    const specs = orderedSpecs();
    const monsterId = specs.find(spec => has(spec, 'monsterDisclosure'))?.id || 'creature';
    const resourceId = specs.find(spec => has(spec, 'resourceDisclosure'))?.id || 'material';
    const creatures = domains.getCatalog(monsterId)?.all || creatureState?.entries || [];
    const resCat = resourceId ? domains.getCatalog(resourceId) : null;
    const creaturePol = pools.getPoolPolicy(monsterId);
    const matPol = resourceId ? pools.getPoolPolicy(resourceId) : {};
    const effectivePlantOn = plantEnabled !== undefined ? Boolean(plantEnabled) : matPol.plantEnabled !== false;
    const effectiveMatOn = materialEnabled !== undefined ? Boolean(materialEnabled) : matPol.materialEnabled !== false;
    const envView = snapshot?.environment || snapshot || {};
    const excluded = new Set([...(creatureState?.rumorExcluded || []), ...extraExcluded].filter(Boolean));
    const materialExcluded = new Set();
    const matEval = domains.getEvaluatedState?.(resourceId) || {};
    for (const ref of matEval.deliveredRefs || []) {
      if (ref?.domain === 'material') {
        materialExcluded.add(ref.entryId);
        const mHit = resCat?.materials?.find(item => w3EntryRef(item, 'material')?.entryId === ref.entryId);
        if (mHit) materialExcluded.add(mHit.name);
      } else if (ref?.domain === 'creature') {
        excluded.add(ref.entryId);
        const cHit = (ref.subkind === 'plant' ? resCat?.plants : creatures)
          ?.find(item => w3EntryRef(item, 'creature', ref.subkind)?.entryId === ref.entryId);
        if (cHit) excluded.add(cHit.name);
      }
    }
    const fragLights = creatureState?.fragmentLights || {};
    const publicMaterials = entry => turnPublicMaterialNames(
      entry,
      creatureLitKeys(fragLights[entry.codexId]),
      resCat?.materials,
      []
    );
    const mRows = computeRegionalRumorPool({
      frequency, entries: creatures,
      snapshot,
      selected: [...excluded],
      contextText,
      publicMaterials,
      mutedIds: creaturePol.mutedIds,
      poolModes: creaturePol.modes,
      questAssistant: true
    });
    const pRows = effectivePlantOn
      ? computeRegionalPlantRumorPool(resCat?.plants, envView, {
          frequency, excluded,
          broad: creatureBroadRumorContext(contextText),
          commission: true,
          catalogs: { creatures },
          policy: matPol,
          seed: snapshot?.seed,
          occultEnabled
        })
      : [];
    const matRows = effectiveMatOn
      ? (() => {
          for (const row of mRows) for (const matName of row.publicMaterials || []) materialExcluded.add(matName);
          return computeRegionalMaterialCommissionPool(resCat?.materials, envView, {
            excluded: materialExcluded,
            catalogs: { creatures },
            policy: matPol,
            seed: snapshot?.seed,
            occultEnabled,
            guaranteedIds: new Set(matEval.pickedIds || [])
          });
        })()
      : [];
    const subOrReg = snapshot?.currentSubRegion || snapshot?.currentRegion;
    const rumorCtx = creatureState?.rumorContext || {
      regionId: snapshot?.location?.regionId || '',
      subRegionId: snapshot?.location?.subRegionId || '',
      location: snapshot?.location?.raw || '',
      weather: subOrReg?.base?.label || '',
      period: snapshot?.periodLabel || snapshot?.time?.periodLabel || ''
    };
    return buildRegionalRumorPrompt([...mRows, ...pRows, ...matRows], { ...rumorCtx, questAssistant: true });
  }
  function reduceJournals(turnCtx, evaluated, vars, receipts, { commitDelivery = turnCtx.allowCollect } = {}) {
    const patch = {};
    const views = {};
    const floors = {};
    for (const spec of orderedSpecs()) {
      let result = evaluated.outputs[spec.id];
      const { state, policy, silent } = evaluated.journals[spec.id];
      const catalog = domains.getCatalog(spec.id);
      if (!silent && spec.reduceDelivery) {
        result = domainFrozenDto(spec.reduceDelivery({ result, receipts: domainFrozenDto(receipts || []),
          turnCtx, commitDelivery, catalog, journalState: state }) ?? result);
      } else if (!silent && has(spec, 'resourceDisclosure') && receipts) {
        const delivered=receipts.filter(row=>row.kind==='guaranteed'||row.kind==='resource'
          || row.kind==='cue' && (row.ref?.domain==='material' || row.ref?.subkind==='plant')
          || row.kind==='passive' && row.ref?.subkind==='plant');
        result=domainFrozenDto({...result,pickedIds:delivered.map(row=>row.ref.entryId),deliveredRefs:delivered.map(row=>row.ref)});
      }
      if (!silent && !spec.reduceDelivery && has(spec, 'monsterDisclosure') && result.view) {
        const events = [...(result.events || [])];
        if (result.enabled && commitDelivery && turnCtx.allowCollect && Number.isSafeInteger(turnCtx.msgId) && turnCtx.msgId >= 0) {
          const byRef = new Map((catalog?.all || []).map(entry => [w3EntryRef(entry, 'creature')?.entryId, entry]));
          for (const receipt of receipts || []) {
            if (receipt.kind !== 'passive' || receipt.slotId !== 'creature' || receipt.ref?.subkind !== 'monster') continue;
            const entry = byRef.get(receipt.ref.entryId);
            if (!entry || result.unlocked?.[entry.codexId] || events.some(row => row.op === 'wake' && row.id === entry.codexId)) continue;
            events.push({ op: 'wake', id: entry.codexId, floor: turnCtx.msgId });
          }
        }
        if (events.length > (result.events?.length || 0)) {
          const journal = replayCreatureJournal(events, catalog.all);
          Object.assign(patch, { [CREATURE_JOURNAL_KEY]: events, astaria_creature_codex: journal.unlocked });
          result = { ...result, events, unlocked: journal.unlocked, view: { ...result.view, ...journal } };
        }
        result = domainFrozenDto({ ...result, ...(result.view.companion ? { companion: result.view.companion } : {}) });
      }
      let journalState = state;
      const canCollectSpec = turnCtx.allowCollect
        || (turnCtx.allowInventoryCollect && (has(spec, 'resourceDisclosure') || has(spec, 'bookShop')));
      if (spec.persistence?.storageMode === 'namespaced' && canCollectSpec
          && policy.enabled && !silent && Number.isSafeInteger(turnCtx.msgId)) {
        const additions = spec.collectTurnEvents?.({ turnCtx, evalResult: result, journalState, catalog, commitDelivery, poolPolicy: policy });
        if (additions?.length) {
          const staged = pools.stageEvents(spec.id, vars, additions, turnCtx.msgId);
          journalState = staged.state;
          Object.assign(patch, staged.patch);
        }
      }
      views[spec.id] = spec.projectView?.({ catalog, evalResult: result, journalState, poolPolicy: policy }) ?? result;
      if (result.floorRecord !== undefined) floors[spec.id] = result.floorRecord;
    }
    return { views, floors, patch };
  }
  function projectPrompts(turnCtx, envView, outputs, delivery, prompts) {
    if (prompts) outputs = domainFrozenDto(Object.fromEntries(Object.entries(outputs).map(([id,result]) => {
      const spec = domains.getDescriptor?.(id);
      const prompt = spec?.composePrompt ? spec.composePrompt({ result, prompts, turnCtx, delivery }) : prompts[id] ?? result.prompt;
      return [id, {...result,prompt}];
    })));
    const rendered = injection.renderAll(turnCtx, envView, outputs, estimateTokens, delivery, id => pools.getPoolPolicy(id).enabled);
    return {receipts:[], ...rendered};
  }
  return Object.freeze({ evaluateDomains, reduceJournals, projectPrompts, composeQuestAssistantRumor,
    commitAndPublish(reduced, breakdown) {
      domains.publishViews(reduced.views);
      injection.publishBreakdown(breakdown);
    } });
}

function createAstariaApi({ version, buildToken, namespaces, frozenResultMethods = [] }) {
  const trustedFrozenResults = new Set(frozenResultMethods);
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
  function wrapMethods(methods) {
    return Object.freeze(Object.fromEntries(Object.entries(methods).map(([name, method]) => [name,
      typeof method !== 'function' ? (name==='landmarks'&&method?wrapMethods(method):method) : (...args) => {
        const value = method(...args);
        if (trustedFrozenResults.has(method)) return value;
        if(method===getEffectiveGeo||method===getSubRegionShape||name==='resolveSignalOptions'||name==='createDefaultDevForm')return value;
        return value?.then ? value.then(domainFrozenDto) : domainFrozenDto(value);
      }])));
  }
  const api = { version, buildToken,apiVersion:'1.1.0' };
  for (const [id, methods] of Object.entries({ ...namespaces, store: { ...namespaces.store, subscribe } })) {
    api[id] = wrapMethods(methods);
  }
  return { api: Object.freeze(api), publish };
}

function createTurnRuntime(options) {
  return createTurnRuntimeOperations(options, createAstariaApi);
}

module.exports = { createTurnCoordinator, createAstariaApi, createTurnRuntime };
