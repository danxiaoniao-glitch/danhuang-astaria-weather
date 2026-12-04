const { domainFrozenDto } = require('./domainRegistry');
const { resolveSafetySite, projectPhysicalTempC, buildBlackboardBase, projectSiteSafety } = require('./envKernel');
const { SCRIPT_VERSION, DEFAULT_CDN_REPO, createCdnVersionChecker, loadCdnConfig, saveCdnConfig, fetchAndRunCdnBundle } = require('./cdnUpdater');
const { evaluatePhenology, computePressureSlots } = require('./phenology');
const { scanActiveWorldbooks, parseBracketPair, extractGeoPatchesFromLorebooks, loreGeoMetadataOnly } = require('./loreScanner');
const { REGION_BY_ID, SUBREGION_BY_ID, resolveLocation } = require('./regions');
const { getEffectiveGeo, getGeoRevision, applyEffectiveGeoPatches, normalizeGeoPatchPayload, locateNormalizedPoint, getSubRegionShape,
  getActiveCustomLandmarks, setGeoLandmarkProvider, effGeoLandmarkBinding, effGeoLandmarkRecord, effGeoCleanLandmark, effGeoCanonical, effGeoName, effGeoError, CUSTOM_LANDMARK_KEY } = require('./effectiveGeo');
const { evaluateCreature } = require('./creatures');
const { CREATURE_POOL_MODES, buildCreatureBluePrompt } = require('./creaturePool');
const { CREATURE_JOURNAL_KEY, loadCreatureJournal, replayCreatureJournal, creatureLitKeys } = require('./creatureJournal');
const { hashStr } = require('./poolKernel');
const { parseWorldTime, resolveOpeningTime } = require('./calendar');
const { computeWorldWeather, computeRegionSubRegions, evaluateEntryRadar, extractChasedPhenomena, resolveDisplayMoistLabel } = require('./engine');
const {
  saveWeatherToChat, readWeatherHistory, loadCodex, recordCodexFromSnapshot,
  loadMemoBook, ackMemoTurn, buildTurnKey, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker,
  tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync, listMemoVaultSnapshots,
  saveMemoVaultSnapshot, setMemoShare, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, importMemoDiaryText, exportMemoDiaryText,
  loadChasePins, toggleChasePin, loadBlacklist, saveBlacklist, toggleBlacklist, clearBlacklist,
  loadMutedPool, saveMutedPool, toggleMutedPool, clearMutedPool, loadPoolPolicy, savePoolPolicy,
  loadMemoShare, clearMemoShare, loadRealismMode, saveRealismMode,
  loadWeatherBracket, saveWeatherBracket, loadContinentBrief, saveContinentBrief,
  loadSubRegionBrief, saveSubRegionBrief, loadPureChassisMode, savePureChassisMode,
  loadOccultSystemEnabled, saveOccultSystemEnabled, syncOccultWorldbooks,
  getRealismTokenStats, estimateTextTokens, STORY_YIELD_RULE,
  formatSnapshotTimestamp, capturePresentCharacters, extractStorySnippetForMemo, readRecentSignalChat,
  OCCULT_CHAT_KEY
} = require('./bridge');
const { createAuthoringRegistry, readDomainManifests, createManifestDomain } = require('./authoringRegistry');
const { buildImpactIndex, collectImpactContributions } = require('./impactBridge');
const { buildVirtualGreenLightIndex, buildWorldMaterialsPrompt, readNextTurnCues, prepareNextTurnCuesPatch,
  queueNextTurnCue, ackNextTurnCues, W3_CUE_VAR } = require('./virtualGreenLight');

// Effects are data returned by a descriptor, not mutations applied by that descriptor.
function turnW3ApplyModifiers(spec, modifiers, envView, blackboard, snapshot, turnCtx) {
  if (!modifiers) return {envView,blackboard,effects:[]};
  const permitted = new Set(spec.modifierAxes || (spec.id === 'creature'
    ? ['axis.temperature','axis.moisture','axis.mana','axis.intensity','axis.safety','ecology.multiplier'] : []));
  const {environmentPatch,ecologyMultiplier,nextEffects} = modifiers;
  const shape = {axes:{...envView.axes},ecology:{...envView.ecology},atmosphere:{...envView.atmosphere}};
  const allowed = {axes:['temperature','moisture','mana','intensity','safety'],ecology:['vitality','humanActivity'],atmosphere:['windSpeed']};
  const bound = (value,max=100)=>Math.min(max,Math.max(0,value));
  const scope = section=>section === 'axes'?'axis':section;
  let changed = false;
  for (const [section,keys] of Object.entries(allowed)) for (const key of keys) {
    const value = environmentPatch?.[section]?.[key];
    if (Number.isFinite(value) && permitted.has(`${scope(section)}.${key}`)) {
      shape[section][key] = bound(value,section==='atmosphere'?10:100);
      changed = true;
    }
  }
  if (changed) envView = domainFrozenDto(projectSiteSafety({...envView,...shape},shape.axes.safety));
  const ecology = {...blackboard.ecology,vitality:envView.ecology.vitality,humanActivity:envView.ecology.humanActivity};
  if (Number.isFinite(ecologyMultiplier)&&permitted.has('ecology.multiplier')) ecology.multiplier=Math.min(10,Math.max(.05,ecologyMultiplier));
  blackboard=Object.freeze({...blackboard,base:Object.freeze({...blackboard.base,environment:envView}),ecology:Object.freeze(ecology),
    atmosphere:Object.freeze({...blackboard.atmosphere,...envView.atmosphere})});
  const effects = [];
  const slot = envView.time?.totalSlots;
  if (Number.isSafeInteger(slot) && Number.isSafeInteger(turnCtx.msgId)) for (const effect of Array.isArray(nextEffects)?nextEffects:[]) {
    if (!permitted.has(effect?.axis) || !Number.isFinite(effect.offset)) continue;
    if (!/^(?:axis\.(?:temperature|moisture|mana|intensity|safety)|ecology\.(?:vitality|humanActivity)|atmosphere\.windSpeed|slot\.(?:heat|cold|drought|mana|imbalance))$/.test(effect.axis)) continue;
    if (!Number.isSafeInteger(effect.expiresAt) || effect.expiresAt<slot || effect.expiresAt>slot+1440) continue;
    effects.push({...effect,sourceDomain:spec.id});
  }
  return {envView,blackboard,effects};
}

function createTurnCoordinator({ domains, pools, injection, estimateTokens }) {
  const turnW3CatalogMap = () => ({ weather: domains.getCatalog('weather'), phenology: domains.getCatalog('phenology'),
    creature: domains.getCatalog('creature'), material: domains.getCatalog('material') });
  function turnW3CollectCurrentImpacts(snapshot, outputs) {
    const sourceRows = [];
    const addPickedSource = (entry, sourceDomain) => {
      if (!entry || sourceRows.some(row => row.entry === entry && row.sourceDomain === sourceDomain)) return;
      sourceRows.push({ entry, sourceDomain, appliesAtSlot: snapshot.time?.totalSlots });
    };
    const weatherNames = [snapshot.currentSubRegion?.special?.name, snapshot.currentRegion?.special?.name,
      snapshot.localSurprise?.name, ...(Array.isArray(snapshot.globalPhenomena) ? snapshot.globalPhenomena.map(row => row?.name || row) : [])].filter(Boolean);
    const weatherCatalog = domains.getCatalog('weather')?.all || [];
    for (const name of weatherNames) addPickedSource(weatherCatalog.find(row => row?.name === name), 'weather');
    const picked = outputs.phenology?.picked;
    const phenologyCatalog = domains.getCatalog('phenology')?.all || [];
    addPickedSource(phenologyCatalog.find(row => row?.id === (picked?.id || picked?.codexId) || row?.name === picked?.name), 'phenology');
    const impactIndex = buildImpactIndex({ creature: domains.getCatalog('creature'), material: domains.getCatalog('material') });
    return collectImpactContributions(sourceRows, impactIndex, { location: snapshot.location, appliesAtSlot: snapshot.time?.totalSlots }).contributions;
  }
  function evaluateDomains(turnCtx, envView, history, vars, snapshot) {
    const frozenSnapshot = domainFrozenDto(snapshot);
    const outputs = {};
    const journals = {};
    const crossTickEffects = [];
    let activeImpacts = [];
    history = (history || []).filter(row=>row && (!Number.isSafeInteger(turnCtx.msgId) || row.msgId == null || Number(row.msgId)<turnCtx.msgId));
    let blackboard = buildBlackboardBase({snapshot:{...snapshot,msgId:turnCtx.msgId},history});
    let currentEnvView = blackboard.base.environment;
    const slots = computePressureSlots({...snapshot,environment:currentEnvView},history,null,{msgId:turnCtx.msgId,
      pickedEntries:domains.getCatalog('phenology')?.all || []});
    const pressure=Object.fromEntries(Object.entries(slots).map(([key,value])=>[key,value.value]));
    const pressureOffsets={};
    for(const effect of blackboard.activeCrossTickEffects)if(effect.axis.startsWith('slot.')) {
      const key=effect.axis.slice(5);
      pressureOffsets[key]=(pressureOffsets[key]||0)+effect.offset;
    }
    for(const [key,delta] of Object.entries(pressureOffsets))if(Object.hasOwn(pressure,key))pressure[key]=Math.max(0,Math.min(155,pressure[key]+delta));
    blackboard=Object.freeze({...blackboard,base:Object.freeze({...blackboard.base,pressure:Object.freeze(pressure)})});
    const chat = turnCtx.recentChatText ?? turnCtx.chatHistory ?? turnCtx.chat;
    const recentChatText = readRecentSignalChat(chat ?? [turnCtx.recentAiTexts?.[0], turnCtx.recentUserTexts?.[0]], turnCtx.msgId);
    for (const spec of domains.ordered()) {
      const catalog = domains.getCatalog(spec.id);
      const policy = pools.getPoolPolicy(spec.id);
      // Impacts are material inputs, not XSM blackboard mutations. Resolve them only
      // after weather/phenology have produced their actual picks and before material evaluates.
      if (spec.id === 'material') activeImpacts = turnW3CollectCurrentImpacts(snapshot, outputs);
      const events = pools.readJournal(spec.id, vars, turnCtx.msgId ?? -1);
      const journalState = pools.replay(spec.id, events);
      const silent = turnCtx.pureChassisMode && spec.skipSamplingInPureChassis;
      const phaseSnapshot=Object.freeze({...frozenSnapshot,environment:currentEnvView});
      const args = { turnCtx, envView:currentEnvView, blackboard, catalog, poolPolicy: policy, journalState, history,
        upstream: domainFrozenDto(Object.fromEntries(spec.consumes.map(id => [id, outputs[id]]))),
        promptEstimateTokens: estimateTokens };
      const signalCtx = Object.freeze({ envView:currentEnvView, blackboard, snapshot:phaseSnapshot, upstream:args.upstream, phenologyState:args.upstream.phenology,
        creatureCatalog:domains.getCatalog('creature'), prevPhenomena:blackboard.prevPhenomena, activeCrossTickEffects:blackboard.activeCrossTickEffects,
        recentChatText:Object.freeze(recentChatText), activeImpacts:Object.freeze(activeImpacts),
        occultSystemEnabled: typeof vars?.astaria_occult_system_enabled === 'boolean' ? vars.astaria_occult_system_enabled
          : turnCtx.occultSystemEnabled !== false,
        nextTurnCues: readNextTurnCues(vars, { weather: domains.getCatalog('weather'), phenology: domains.getCatalog('phenology'), creature: domains.getCatalog('creature'), material: domains.getCatalog('material') }) });
      Object.assign(args, { snapshot: phaseSnapshot, signalCtx, journalEvents: domainFrozenDto(events) });
      const result = !policy.enabled || silent ? spec.evaluateSilent?.(args) : spec.evaluate(args);
      outputs[spec.id] = domainFrozenDto(result ?? {});
      if (spec.id === 'material' && outputs.material) {
        const catalogRows = [
          ...(domains.getCatalog('weather')?.all || []).map(entry => ({ domain: 'weather', entry })),
          ...(domains.getCatalog('phenology')?.all || []).map(entry => ({ domain: 'phenology', entry })),
          ...(domains.getCatalog('creature')?.all || []).map(entry => ({ domain: 'creature', subkind: entry.subkind || 'monster', entry })),
          ...(domains.getCatalog('material')?.all || []).map(entry => ({ domain: entry.subkind === 'plant' ? 'creature' : 'material', subkind: entry.subkind, entry }))
        ];
        const greenIndex = buildVirtualGreenLightIndex(catalogRows, { scanRevision: domains.getCatalog('weather')?.revision });
        const materialCues = readNextTurnCues(vars, turnW3CatalogMap());
        const occupied = [outputs.weather?.pickedId, outputs.creature?.pickedId, outputs.phenology?.picked?.id,
          ...(outputs.material.all || []).map(row => row.entryId)].filter(Boolean);
        const userText = Array.isArray(turnCtx.recentUserTexts) ? turnCtx.recentUserTexts.join('\\n') : '';
        const previousAssistantText = turnCtx.recentAiTexts?.[0] || turnCtx.latestRawAiMessage || '';
        const virtual = buildWorldMaterialsPrompt({ index: greenIndex, cues: materialCues, occupied,
          resources: outputs.material.candidates || [], resourceIntent: outputs.material.resourceIntent === true,
          occultEnabled: signalCtx.occultSystemEnabled !== false, userText, previousAssistantText,
          estimateTokens, resolveNarrativeAccess: entry => ({ unlocked: false, litKeys: [] }) });
        outputs.material = domainFrozenDto({ ...outputs.material, pickedIds: virtual.resourceKeys,
          promptText: virtual.text, virtualGreenLight: virtual });
      }
            if (policy.enabled && !silent && (spec.applyModifiers || spec.id === 'creature')) {
        const modifiers = spec.applyModifiers
          ? spec.applyModifiers(outputs[spec.id],Object.freeze({blackboard,envView:currentEnvView}))
          : (spec.id === 'creature' && (outputs[spec.id].environmentModifier || Number.isFinite(outputs[spec.id].ecologyMultiplier))
            ? { environmentPatch: outputs[spec.id].environmentModifier, ecologyMultiplier: outputs[spec.id].ecologyMultiplier }
            : null);
        const applied=turnW3ApplyModifiers(spec,modifiers,currentEnvView,blackboard,snapshot,turnCtx);
        currentEnvView=applied.envView;
        blackboard=applied.blackboard;
        crossTickEffects.push(...applied.effects);
      }
      journals[spec.id] = { state: journalState, policy, silent };
    }
    const resolvedSnapshot = Object.freeze({...frozenSnapshot,environment:currentEnvView,
      ...(frozenSnapshot.currentRegion ? {currentRegion:Object.freeze({...frozenSnapshot.currentRegion,environment:currentEnvView})} : {})});
    return {outputs:Object.freeze(outputs),journals,resolvedSnapshot,safetyState:blackboard.safetyState,blackboard,crossTickEffects:domainFrozenDto(crossTickEffects)};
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
  function wrapMethods(methods) {
    return Object.freeze(Object.fromEntries(Object.entries(methods).map(([name, method]) => [name,
      typeof method !== 'function' ? (name==='landmarks'&&method?wrapMethods(method):method) : (...args) => {
        const value = method(...args);
        if(method===getEffectiveGeo||method===getSubRegionShape||name==='resolveSignalOptions')return value;
        return value?.then ? value.then(domainFrozenDto) : domainFrozenDto(value);
      }])));
  }
  const api = { version, buildToken,apiVersion:'1.1.0' };
  for (const [id, methods] of Object.entries({ ...namespaces, store: { ...namespaces.store, subscribe } })) {
    api[id] = wrapMethods(methods);
  }
  return { api: Object.freeze(api), publish };
}

function createTurnRuntime({ h, STATE, chatVars, domains, pools, injection, coordinator,
  environmentExtensions, phenologyExtensions, prefsStore, readers, reportWorldbooks, isActive, versionFetcher }) {
  const { getLatestMessageId, readStatData, readOpeningHint, getOrCreateSeed, getEternalOverride, setEternalOverride, getMageBias, setMageBias,
    readChatSlice, readRecentUserMessages, readRecentAssistantMessages, hasPlayerStartedStory } = readers;
  let firstInvalidFloor = null;
  let clearShareOnSync = false;
  let occultHostSynced = false;
  let chatRevision = 0;
  let geoSources=[], geoBooks=new Map(), lastGeoRows=[], geoWarnings=[], pendingGeo=false, lastLandmarkSignature='[]';
  let localGeo;
  function normalizeRuntimeLocal(value) {
    if(value==null)return null;
    if(Object.hasOwn(value,'enabled')){
      if(typeof value.enabled!=='boolean')throw effGeoError('INVALID_PATCH','enabled');
      return {enabled:value.enabled,patch:normalizeGeoPatchPayload(value.patch)};
    }
    return {enabled:true,patch:normalizeGeoPatchPayload(value)};
  }
  try{localGeo=normalizeRuntimeLocal(prefsStore.getLocalGeoPatch?.());}catch{localGeo=null;}
  try{applyEffectiveGeoPatches([],localGeo);}catch{localGeo=null;applyEffectiveGeoPatches([]);}
  const { getVersionState, checkVersionUpdates } = createCdnVersionChecker(h, () => STATE.catalog?.worldbookMeta, () => {
    if (!isActive()) return;
    publishApi(['version']);
    STATE.uiCtrl?.notifyUpdated?.();
  }, versionFetcher);
  const operations = createTurnOperations();
  const resync = () => syncLatest(false, { skipCodex: true });
  const varsNow = () => h.getVariables?.({ type: 'chat' }) || {};
  const w3CatalogMap = () => ({ weather: domains.getCatalog('weather'), phenology: domains.getCatalog('phenology'),
    creature: domains.getCatalog('creature'), material: domains.getCatalog('material') });
  function getNextTurnCues() { return domainFrozenDto(readNextTurnCues(varsNow(), w3CatalogMap())); }
  function queueNextTurnCueRuntime(cue) {
    let result;
    chatVars.run(() => {
      const vars = varsNow();
      result = queueNextTurnCue(vars, cue, w3CatalogMap());
      if (result.changed) h.insertOrAssignVariables(result.patch, { type: 'chat' });
    });
    if (result?.changed) publishApi?.(['cues']);
    return domainFrozenDto(result);
  }
  function prepareNextTurnCuesPatchRuntime(identity = {}) {
    return prepareNextTurnCuesPatch(varsNow(), w3CatalogMap(), identity);
  }
  function prepareNextTurnCuesRuntime(identity = {}) {
    const result = prepareNextTurnCuesPatchRuntime(identity);
    if (result.patch[W3_CUE_VAR]?.length) h.insertOrAssignVariables(result.patch, { type: 'chat' });
    return domainFrozenDto(result.prepared);
  }
  function ackNextTurnCuesRuntime(deliveryIds, msgId = getLatestMessageId()) {
    let result;
    chatVars.run(() => {
      result = ackNextTurnCues(varsNow(), deliveryIds, msgId);
      h.insertOrAssignVariables(result, { type: 'chat' });
    });
    publishApi?.(['cues']);
    return domainFrozenDto(result);
  }
  const policyFor = pools.getPoolPolicy;
  const authoring = createAuthoringRegistry(h,()=>syncLatest(true),()=>STATE.lastSnapshot,domains.getCatalog,()=>({
    upstream: Object.fromEntries(['weather','creature','phenology'].map(id=>[id,domains.getEvaluatedState(id)])),
    creatureCatalog: domains.getCatalog('creature'), recentChatText: readRecentSignalChat(readChatSlice(getLatestMessageId()),getLatestMessageId())
  }));
  const registrations = new Map(), manifestRegistrations = new Map(), manifestIds = new Map();
  let removeSummarySlot;
  let extensionReady = Boolean(h.AstariaWeather?.isReady);
  let extensionReadyUnsubscribe = null;
  const extensionUiKinds = Object.freeze([
    ['codexPage', 'registerCodexPage', 'unregisterCodexPage'],
    ['hudApplet', 'registerHudApplet', 'unregisterHudApplet']
  ]);
  const extensionError = error => error?.message ? String(error.message) : String(error || 'Extension attachment failed');
  function extensionAttachment(record, kind, spec) {
    let attachment = record.attachments.find(item => item.kind === kind);
    if (!attachment) {
      attachment = {domainId:record.domainId,kind,spec,status:'pending',reason:null,dispose:null,token:record.token};
      record.attachments.push(attachment);
    }
    return attachment;
  }
  function disposeExtensionAttachment(attachment) {
    if (typeof attachment.dispose !== 'function') return;
    const dispose=attachment.dispose;
    attachment.dispose=null;
    try { dispose(); } catch (error) { attachment.reason=extensionError(error); }
  }
  function rollbackExtension(record, error) {
    const reason=extensionError(error);
    for (const attachment of [...record.attachments].reverse()) {
      disposeExtensionAttachment(attachment);
      if (attachment.status === 'attached' || attachment.status === 'pending') attachment.status='failed';
      attachment.reason=attachment.reason || `rolled back: ${reason}`;
    }
    for (const cleanup of [...record.cleanups].reverse()) {
      try { cleanup(); } catch (cleanupError) { record.cleanupErrors.push(extensionError(cleanupError)); }
    }
    record.cleanups.length=0;
    if (domains.getDescriptor(record.domainId)) {
      try { domains.unregister(record.domainId); } catch (cleanupError) { record.cleanupErrors.push(extensionError(cleanupError)); }
    }
    record.status='failed';
    record.reason=reason;
  }
  function attachExtensionUi(record) {
    const ui=h.AstariaWeather?.ui;
    for (const [kind,reg,unreg] of extensionUiKinds) {
      const definition=record.spec[kind];
      if (!definition) continue;
      const attachment=extensionAttachment(record,kind,definition);
      if (attachment.status === 'attached' || attachment.status === 'unsupported') continue;
      if (!ui || typeof ui[reg] !== 'function') {
        if (!extensionReady) { attachment.status='pending'; attachment.reason=null; continue; }
        attachment.status='unsupported';
        attachment.reason=`Missing AstariaWeather.ui.${reg}`;
        continue;
      }
      try {
        ui[reg](definition);
        attachment.status='attached';
        attachment.reason=null;
        attachment.dispose=()=>ui[unreg]?.(definition.id);
      } catch (error) {
        attachment.status='failed';
        attachment.reason=extensionError(error);
        throw error;
      }
    }
  }
  function registerExtension(spec) {
    const id=spec?.id;
    if (domains.getDescriptor(id) || registrations.has(id) || ['extensions','phenomena'].includes(id)) throw Error('Reserved or duplicate domain ID');
    if (h.AstariaWeather?.isReady) extensionReady=true;
    const record={domainId:id,spec,token:{},status:'pending',reason:null,attachments:[],cleanups:[],cleanupErrors:[]};
    registrations.set(id,record);
    try {
      domains.registerDomain(spec);
      if(spec.environmentModifier)record.cleanups.push(environmentExtensions.registerEnvironmentModifier({ ...spec.environmentModifier,id }));
      if(spec.authoring)record.cleanups.push(authoring.registerAdapter(id,spec.authoring));
      if(spec.injectionSlot)record.cleanups.push(injection.registerSlot({...spec.injectionSlot,domainId:id}));
      attachExtensionUi(record);
      record.status=record.attachments.some(item=>item.status==='pending')?'pending':'attached';
    } catch (error) {
      rollbackExtension(record,error);
      throw error;
    }
  }
  function flushExtensions() {
    extensionReady=true;
    for (const record of registrations.values()) {
      if (record.status !== 'pending') continue;
      try {
        attachExtensionUi(record);
        record.status=record.attachments.some(item=>item.status==='pending')?'pending':'attached';
      } catch (error) { rollbackExtension(record,error); }
    }
    return domainFrozenDto([...registrations.values()].map(record=>({id:record.domainId,status:record.status,
      reason:record.reason,attachments:record.attachments.map(({domainId,kind,status,reason})=>({domainId,kind,status,reason}))})));
  }
  function getExtensionStatus(id) {
    const record=registrations.get(id);
    if (!record) return null;
    return domainFrozenDto({id:record.domainId,status:record.status,reason:record.reason,
      attachments:record.attachments.map(({domainId,kind,status,reason})=>({domainId,kind,status,reason}))});
  }
  function unregisterExtension(id){
    const record=registrations.get(id);
    if (!record) return false;
    for (const attachment of [...record.attachments].reverse()) disposeExtensionAttachment(attachment);
    for (const cleanup of [...record.cleanups].reverse()) { try { cleanup(); } catch (error) { record.cleanupErrors.push(extensionError(error)); } }
    record.cleanups.length=0;
    if (domains.getDescriptor(id)) domains.unregister(id);
    registrations.delete(id);
    return true;
  }
  if (typeof h.AstariaWeather?.onReady === 'function') {
    extensionReadyUnsubscribe=h.AstariaWeather.onReady(()=>{ if (isActive?.() !== false) flushExtensions(); });
  }
  if (extensionReady) flushExtensions();
  function syncManifests(raw,options){
    const defs=readDomainManifests(raw);
    const remove=[...manifestIds.keys()].filter(id=>!defs.has(id));
    const upsert=[];
    for(const [id,m] of defs) {
      if (!manifestIds.has(id) && domains.getDescriptor(id)) continue;
      if (manifestIds.get(id)!==JSON.stringify(m)) upsert.push(createManifestDomain(m));
    }
    domains.ingest(raw,options,{remove,upsert});
    for(const id of remove){manifestRegistrations.get(id)?.forEach(dispose=>dispose());manifestRegistrations.delete(id);manifestIds.delete(id);}
    for(const {id,manifest} of upsert){
      manifestRegistrations.get(id)?.forEach(dispose=>dispose());
      manifestRegistrations.set(id,[authoring.registerAdapter(id,manifest)]);
      manifestIds.set(id,JSON.stringify(manifest));
    }
    if(manifestIds.size&&!removeSummarySlot)removeSummarySlot=injection.registerSummarySlot();
    else if(!manifestIds.size&&removeSummarySlot){removeSummarySlot();removeSummarySlot=null;}
  }
  const memoOperations = { loadMemoBook, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker,
    tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync, listMemoVaultSnapshots,
    saveMemoVaultSnapshot, loadMemoShare, setMemoShare, clearMemoShare, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, importMemoDiaryText };
  const getTurnKey = (msgId = getLatestMessageId(), snapshot = STATE.lastSnapshot) => buildTurnKey(snapshot, msgId);
  const memoApi = Object.freeze({ exportMemoDiaryText, formatSnapshotTimestamp, extractStorySnippetForMemo,
    capturePresentCharacters: (...args) => domainFrozenDto(capturePresentCharacters(...args)),
    getTurnKey,
    acknowledgeTurn(turnKey = getTurnKey()) {
      if (!turnKey) return;
      STATE.ackedPurpleTurnKey = turnKey;
      STATE.pendingPurpleGlow = false;
      const result = ackMemoTurn(h, turnKey);
      STATE.memoBookCtrl?.setPurpleGlow(false);
      publishApi(['memo']);
      return domainFrozenDto(result);
    }, ...Object.fromEntries(Object.entries(memoOperations).map(([name, fn]) => [name, (...args) => {
    const result = fn(h, ...args);
    if (!/^(load|list)/.test(name)) publishApi(['memo', 'codex']);
    return domainFrozenDto(result);
  }])) });
  const { api: astariaApi, publish: publishApi } = createAstariaApi({
    version: SCRIPT_VERSION, buildToken: typeof ASTARIA_BUILD_TOKEN === 'undefined' ? null : ASTARIA_BUILD_TOKEN,
    namespaces: {
      store: {
        getSnapshot: () => STATE.lastSnapshot,
        getFloorSnapshot(id, { computeFallback = false } = {}) {
          if (id == null || id === '' || !Number.isSafeInteger(Number(id)) || Number(id) < 0) return null;
          const row=readWeatherHistory(varsNow()).find(item=>Number(item.msgId)===Number(id));
          if(row?.thinVersion===2){
            const thin=row.snapshot||{};
            const live=computeForMessage(Number(id),{persistSeed:false,historical:true,saved:thin});
            const sameSite=thin.location?.regionId===live.location.regionId&&thin.location?.subRegionId===live.location.subRegionId;
            const restoredEnvironment=thin.environment?domainFrozenDto({...live.environment,...thin.environment,time:thin.environment.time||live.environment?.time,
              location:sameSite?thin.environment.location||live.environment?.location:live.environment.location,axes:thin.environment.axes||live.environment?.axes,
              ecology:sameSite?thin.environment.ecology||live.environment?.ecology:live.environment.ecology,weather:thin.environment.weather||live.environment?.weather,
              celestial:sameSite?thin.environment.celestial||live.environment?.celestial:live.environment.celestial}):live.environment;
            return domainFrozenDto({...live,time:thin.time||live.time,location:sameSite?{...live.location,...thin.location}:live.location,environment:restoredEnvironment,
              currentRegion:{...live.currentRegion,environment:restoredEnvironment},
              celestial:sameSite?thin.celestial||live.celestial:live.celestial,hasDisaster:thin.hasDisaster??live.hasDisaster,localSurprise:thin.localSurprise??null,seed:thin.seed||live.seed});
          }
          if(row?.snapshot){
            const saved=row.snapshot, old=saved.location;
            if(!old||SUBREGION_BY_ID[old.subRegionId]?.regionId===old.regionId)return domainFrozenDto(saved);
            const live=computeForMessage(Number(id),{persistSeed:false,historical:true,saved});
            return domainFrozenDto({...live,time:saved.time||live.time});
          }
          return computeFallback?domainFrozenDto(computeForMessage(Number(id),{persistSeed:false,historical:true})):null;
        },
        getPrefs: prefsStore.snapshot,
        async patchPrefs(partial) {
          prefsStore.patch(partial);
          STATE.creature.enabled = prefsStore.get('modCreature');
          STATE.textFloatCtrl?.refresh();
          STATE.memoBookCtrl?.refresh();
          await resync();
          return prefsStore.snapshot();
        }
      },
      domains: {
        register: registerExtension, unregister: unregisterExtension, flushExtensions, getExtensionStatus,
        list: () => domains.list().map(row => ({ ...row, enabled: policyFor(row.id).enabled })),
        getCatalog(id) {
          const catalog = domains.getCatalog(id);
          return id === 'creature' && catalog ? { ...catalog, entries: catalog.all } : catalog;
        },
        getEvaluatedState: id => id === 'creature' ? STATE.creature : ['phenology','phenomena'].includes(id) ? operations.getPhenology() : domains.getEvaluatedState(id),
        refreshCatalogs: force => syncLatest(Boolean(force))
      },
      pool: {
        MODES:Object.freeze(['down','normal','up']), WEIGHTS:Object.freeze({down:0.04,normal:1,up:4}),
        scoreDomainCandidates(id,items,opts={}) {const p=policyFor(id);return items.map(e=>{const key=e.id||e.name;const mode=opts.modes?.[key]||p.modes[key];return {...e,weight:p.mutedIds.includes(key)?0:(e.baseWeight??1)*({down:0.04,up:4}[mode]||1)};});},
        isDomainEnabled: id => policyFor(id).enabled,
        async setDomainEnabled(id, enabled) {
          if (id === 'creature') return operations.setCreatureEnabled(enabled);
          if (id === 'weather' || id === 'phenology') throw new Error('Core domain is always enabled');
          pools.patchPolicy(id, { enabled: Boolean(enabled) });
          await resync();
        },
        getItemPolicy(id, itemId) {
          const policy = policyFor(id);
          return { mode: policy.modes[itemId] || 'normal', muted: policy.mutedIds.includes(itemId) };
        },
        async setItemMode(id, itemId, mode, { regionId } = {}) {
          if (!CREATURE_POOL_MODES.has(mode)) throw new TypeError('Invalid pool mode');
          if (id === 'creature') return operations.setCreaturePoolMode(itemId, mode);
          if (id === 'weather') {
            const pins = loadChasePins(h).items.filter(row => row.name === itemId);
            const target = regionId || '__all__';
            if (mode !== 'up') {
              for (const pin of pins) if (!regionId || pin.regionId === target) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
            } else {
              if (!pins.some(pin => pin.regionId === target)) toggleChasePin(h, itemId, target, getLatestMessageId());
              saveMutedPool(h, loadMutedPool(h).filter(name => name !== itemId));
            }
            saveBlacklist(h, [...loadBlacklist(h).filter(name => name !== itemId), ...(mode === 'down' ? [itemId] : [])]);
          } else pools.patchPolicy(id, { modes: { ...policyFor(id).modes, [itemId]: mode } });
          await resync();
        },
        async toggleItemMuted(id, itemId) {
          if (id === 'weather') return (await operations.toggleMutedPool(itemId))?.muted;
          if (id === 'creature') {
            await operations.toggleCreatureMuted(itemId);
            return STATE.creature.mutedIds.includes(itemId);
          }
          const muted = new Set(policyFor(id).mutedIds);
          if (!muted.delete(itemId)) muted.add(itemId);
          pools.patchPolicy(id, { mutedIds: [...muted] });
          await resync();
          return muted.has(itemId);
        },
        getGlobalPolicy: id => policyFor(id).global,
        async setGlobalPolicy(id, patch) {
          if (id === 'weather' || id === 'creature') return operations.setPoolPolicy(patch);
          pools.patchPolicy(id, { global: { ...policyFor(id).global, ...patch } });
          await resync();
        },
        getChasePins: () => loadChasePins(h),
        listDomainPolicies(id) {
          const { modes, mutedIds } = policyFor(id);
          const items = Object.entries(modes);
          return { upIds: items.filter(([, mode]) => mode === 'up').map(([item]) => item),
            downIds: items.filter(([, mode]) => mode === 'down').map(([item]) => item), mutedIds };
        },
        async clearDomainPolicies(id, { up = false, down = false, muted = false } = {}) {
          if (id === 'weather') {
            if (down) clearBlacklist(h);
            if (muted) clearMutedPool(h);
            if (up) for (const pin of loadChasePins(h).items) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
          } else {
            const policy = policyFor(id);
            const modes = Object.fromEntries(Object.entries(policy.modes)
              .filter(([, mode]) => !(up && mode === 'up') && !(down && mode === 'down')));
            pools.patchPolicy(id, { modes, ...(muted ? { mutedIds: [] } : {}) });
          }
          await resync();
        },
        async resetDomainPolicy(id) {
          if (id === 'weather') {
            clearBlacklist(h);
            clearMutedPool(h);
            for (const pin of loadChasePins(h).items) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
          } else if (id === 'creature') {
            pools.patchPolicy('creature', { modes: {}, mutedIds: [] });
          } else pools.patchPolicy(id, { modes: {}, mutedIds: [], global: {} });
          await resync();
        },
        getDomainSummary: id => ({ enabled: policyFor(id).enabled,
          ...(id === 'creature' ? STATE.creature.poolSummary : domains.getEvaluatedState(id)?.summary) })
      },
      codex: {
        getDomainCodex: id => id === 'weather' ? loadCodex(h) : id === 'creature' ? {
          unlocked: STATE.creature.unlocked, fragmentLights: STATE.creature.fragmentLights, fragmentMode: STATE.creature.fragmentMode
        } : pools.replay(id, pools.readJournal(id, varsNow(), journalFloor())),
        async dispatchJournalAction(id, action) {
          if (id === 'creature') {
            const handlers = {
              toggleFragment: () => operations.toggleCreatureFragment(action.id, action.key),
              setFragmentMode: () => operations.setCreatureFragmentMode(action.value),
              batchFeed: () => operations.batchFeedCreatures(action.ids),
              resetEntry: () => operations.resetCreatureFragments(action.id),
              resetAll: () => operations.resetCreatureFragments(),
              setPlayerTier: () => operations.setCreaturePlayerTier(action.value)
            };
            if (Object.hasOwn(handlers, action.op)) return handlers[action.op]();
          } else if (domains.getDescriptor(id)?.persistence?.storageMode === 'namespaced' && journalFloor() >= 0) {
            chatVars.run(() => h.insertOrAssignVariables(pools.stageEvents(id, varsNow(), [action], journalFloor()).patch, { type: 'chat' }));
            return resync();
          }
          throw new TypeError('Unsupported journal action');
        },
        estimateCreatureFeedTokens(ids) {
          const requested = new Set(Array.isArray(ids) ? ids : []);
          return STATE.creature.entries.reduce((total, entry) => {
            if (entry.disabled || !requested.has(entry.codexId)) return total;
            return total + estimateTextTokens(buildCreatureBluePrompt(entry, (entry.fragments || []).map(fragment => fragment.key)));
          }, 0);
        },
        memo: memoApi
      },
      environment: {
        getEffectiveGeo, getGeoRevision, locateNormalizedPoint, getSubRegionShape,
        getLocalGeoPatch:()=>localGeo,
        setLocalGeoPatch(next) {
          const revision=chatRevision;
          return enqueueTurn(async()=>{
            if(revision!==chatRevision||!isActive())throw effGeoError('STALE_CHAT','geo');
            const candidate=normalizeRuntimeLocal(next),before=getGeoRevision();
            if(effGeoCanonical(localGeo)===effGeoCanonical(candidate))return getEffectiveGeo();
            applyEffectiveGeoPatches(geoSources,candidate);
            localGeo=candidate;
            const persisted=prefsStore.setLocalGeoPatch?.(candidate);
            if(getGeoRevision()!==before){
              pendingGeo=true;
              ingestGeoRows(lastGeoRows);
              await runSyncLatest(false,{skipCodex:true,skipGeoScan:true});
            }
            if(revision!==chatRevision||!isActive())throw effGeoError('STALE_CHAT','geo');
            return persisted?getEffectiveGeo():{...getEffectiveGeo(),persistence:'session-only'};
          });
        },
        listLandmarks, getLandmark, previewLandmark, createLandmark, updateLandmark, removeLandmark, exportLandmarks, importLandmarks,
        landmarks: {list:listLandmarks,get:getLandmark,preview:previewLandmark,create:createLandmark,update:updateLandmark,remove:removeLandmark,exportJSON:exportLandmarks,importJSON:importLandmarks},
        getCurrentView: () => STATE.lastSnapshot?.environment || null,
        getRegionDetailView(regionId, subRegionId, snapOverride = STATE.lastSnapshot) {
          const row = snapOverride?.regions?.[regionId];
          if (!row) return null;
          const subRegions = operations.getRegionSubRegions(regionId, snapOverride);
          const subRegion = subRegions.find(sub => sub.id === subRegionId) || null;
          const site = subRegion || row;
          return { ...row, subRegions, subRegion, moistLabel: resolveDisplayMoistLabel(site.base, site.axes),
            schedule: { todayPeriods: row.todayPeriods || [], forecast: row.forecast || [] } };
        },
        evaluateItemNDim(id, itemId, opts = {}) {
          const snapshot = STATE.lastSnapshot;
          if (!snapshot) return null;
          const currentRegion = snapshot.regions[opts.regionId] || snapshot.currentRegion;
          const currentSubRegion = currentRegion.subRegions?.find(row => row.id === opts.subRegionId);
          if (id === 'weather') return evaluateEntryRadar(STATE.catalog.byName[itemId], { ...snapshot, currentRegion }, opts);
          if (id === 'creature') {
            const entry = STATE.creature.entries.find(row => row.codexId === itemId);
            const useOverride = opts.regionId || opts.subRegionId;
            return entry ? evaluateCreature(entry, useOverride ? { ...snapshot, environment: null,
              currentRegion: { ...currentRegion, environment: null }, currentSubRegion,
              location: { regionId: currentRegion.id }, subRegionId: currentSubRegion?.id } : snapshot) : null;
          }
          const entry = domains.getCatalog(id)?.byId?.[itemId];
          return entry ? domains.getDescriptor(id).evaluateItemNDim?.(entry, snapshot.environment, domains.getEvaluatedState(id)) || null : null;
        },
        projectPhysicalTempC: snapshot => projectPhysicalTempC(snapshot || STATE.lastSnapshot || {}),
        getMageBias, adjustMageBias: operations.setMageBias, getEternalOverride, setEternalOverride: operations.setEternalOverride,
        listDimensions: environmentExtensions.listDimensions, registerEnvironmentModifier: environmentExtensions.registerEnvironmentModifier, registerCirculationProvider: environmentExtensions.registerCirculationProvider, registerDimension: environmentExtensions.registerDimension,
        registerPhenologyPrototype: phenologyExtensions.registerPhenologyPrototype, registerPhenologyPulseRule: phenologyExtensions.registerPhenologyPulseRule
      },
      injection: { registerSlot: injection.registerSlot, previewTokenStats: previewTurnTokenStats,
        getTokenBreakdown: () => ({ ...operations.getTokenStats(), ...injection.getTokenBreakdown() }),
        getNextTurnCues: getNextTurnCues, queueNextTurnCue: queueNextTurnCueRuntime,
        prepareNextTurnCues: prepareNextTurnCuesRuntime, ackNextTurnCues: ackNextTurnCuesRuntime },
      authoring: Object.fromEntries(Object.entries(authoring).filter(([k])=>k!=='registerAdapter')),
      cdn: { getConfig: operations.getCdnConfig, applyUpdate: operations.applyCdnUpdate, disable: operations.disableCdnUpdate,
        getVersionState, checkUpdates: checkVersionUpdates }
    }
  });
  function previewTurnTokenStats(overrides = {}) {
    const pureChassisMode = overrides.pureChassisMode ?? prefsStore.get('pureChassisMode');
    const creatureEnabled = overrides.modCreature ?? STATE.creature.enabled;
    const prompt = STATE.creature.promptText;
    return getRealismTokenStats(STATE.lastSnapshot, {
      realismMode: overrides.realismMode ?? prefsStore.get('realismMode'),
      bracketPair: overrides.weatherBracket ?? overrides.bracketPair ?? prefsStore.get('weatherBracket'),
      continentBrief: overrides.continentBrief ?? prefsStore.get('continentBrief'),
      subRegionBrief: overrides.subRegionBrief ?? prefsStore.get('subRegionBrief'),
      pureChassisMode,
      phenology: operations.getPhenology(),
      creatureText: creatureEnabled && !pureChassisMode && prompt ? `${prompt}\n${STORY_YIELD_RULE}` : ''
    });
  }

  function ingestGeoRows(raw) {
    syncManifests(raw.filter(row=>!loreGeoMetadataOnly(row)),{bridgeResult:STATE.bridgeResult});
    STATE.catalog=domains.getCatalog('weather');
    STATE.creature.entries=domains.getCatalog('creature').all;
  }
  let runtimeLandmarkCache;
  function listLandmarks({maxMsgId=journalFloor()}={}) {
    if(!Number.isSafeInteger(maxMsgId)||maxMsgId< -1)throw effGeoError('NO_FLOOR','maxMsgId');
    return getActiveCustomLandmarks(chatVars,maxMsgId);
  }
  // The implicit location resolver should not query variables or rebuild polygons in helper hot paths.
  setGeoLandmarkProvider(()=>isActive()?runtimeLandmarkCache??[]:[]);
  function getLandmark(id,opts){return listLandmarks(opts).find(row=>row.id===id)||null;}
  function cleanBoundLandmark(draft,prior){
    const clean=effGeoCleanLandmark(draft), bound=effGeoLandmarkBinding(clean);
    if(bound.bindingStatus==='unresolved'){
      if(prior?.geoMode==='manual'&&prior.subRegionId===clean.subRegionId&&prior.regionId===clean.regionId)return clean;
      throw effGeoError('INVALID_BINDING','subRegionId');
    }
    if(clean.geoMode==='manual'&&bound.bindingStatus==='valid'&&clean.regionId!=null&&clean.regionId!==bound.regionId)throw effGeoError('INVALID_BINDING','regionId');
    return {...clean,regionId:bound.regionId,subRegionId:bound.subRegionId};
  }
  function previewLandmark(draft){
    const clean=cleanBoundLandmark(draft), point=effGeoLandmarkBinding(clean);
    const region=REGION_BY_ID[point.regionId],subRegion=SUBREGION_BY_ID[point.subRegionId];
    const locationText=`${region.shortName}·${clean.name}`;
    const loc=resolveLocation(locationText,{customLandmarks:[{...point,id:'lm_0'}]});
    const site=resolveSafetySite({...loc,regionId:region.id,subRegionId:subRegion.id,explicitSubRegionId:subRegion.id,landmark:{...point,id:'lm_0'}});
    const {baseEquilibrium,equilibrium,gateMode,maxSize}=site;
    return {regionId:region.id,subRegionId:subRegion.id,bindingStatus:point.bindingStatus,baseEquilibrium,equilibrium,gateMode,maxSize,locationText};
  }
  function validateLandmarkNames(items){
    if(items.length>64)throw effGeoError('LIMIT','64 landmarks');
    const seen=new Set();
    for(const row of items)for(const n of [row.name,...row.aliases].map(effGeoName)){
      if(seen.has(n))throw effGeoError('NAME_CONFLICT',n);seen.add(n);
    }
  }
  function allocateLandmark(record,row,floor){
    if(floor<0&&!row.pinnedPermanent)throw effGeoError('NO_FLOOR','create');
    if(record.seq>=Number.MAX_SAFE_INTEGER)throw effGeoError('LIMIT','landmark sequence');
    return {...row,id:`lm_${++record.seq}`,createdAtMsgId:row.pinnedPermanent?0:floor};
  }
  function mutateLandmarks(change){
    const revision=chatRevision,floor=journalFloor();
    return enqueueTurn(async()=>{
      const check=()=>{if(revision!==chatRevision||floor!==journalFloor()||!isActive())throw effGeoError('STALE_CHAT','landmarks');};
      check();
      if(firstInvalidFloor!=null)await runSyncLatest(false,{skipCodex:true});
      check();
      let changed=false, result;
      try{result=chatVars.run(()=>{
        const record=effGeoLandmarkRecord(varsNow()[CUSTOM_LANDMARK_KEY]), before=effGeoCanonical(record);
        const value=change(record,floor);
        if(before!==effGeoCanonical(record)){
          validateLandmarkNames(record.items);
          h.insertOrAssignVariables({[CUSTOM_LANDMARK_KEY]:record},{type:'chat'});
          changed=true;
        }
        return value;
      });}catch(error){if(error.code)throw error;throw effGeoError('WRITE_FAILED',error.message);}
      if(changed){
        try{await runSyncLatest(false,{skipCodex:true});}
        catch(error){
          // The landmark commit already succeeded. Retain it and report the refresh failure separately.
          if(revision!==chatRevision||!isActive())throw effGeoError('STALE_CHAT','landmarks');
          runtimeLandmarkCache=listLandmarks();lastLandmarkSignature=effGeoCanonical(runtimeLandmarkCache);
          publishApi(['landmarks']);
          console.warn('[AstariaWeather] landmark refresh failed',error);
        }
        check();
      }
      return result;
    });
  }
  function createLandmark(draft){return mutateLandmarks((record,floor)=>{
    const row=allocateLandmark(record,cleanBoundLandmark(draft),floor);record.items.push(row);return effGeoLandmarkBinding(row);
  });}
  function updateLandmark(id,partial){return mutateLandmarks((record,floor)=>{
    const i=record.items.findIndex(r=>r.id===id);if(i<0)throw effGeoError('NOT_FOUND',id);
    const old=record.items[i],clean=cleanBoundLandmark({...old,...partial},old);
    if(old.pinnedPermanent&&!clean.pinnedPermanent&&floor<0)throw effGeoError('NO_FLOOR','update');
    const row={...clean,id:old.id,createdAtMsgId:clean.pinnedPermanent?0:old.pinnedPermanent?floor:old.createdAtMsgId};
    record.items[i]=row;return effGeoLandmarkBinding(row);
  });}
  function removeLandmark(id){return mutateLandmarks(record=>{const i=record.items.findIndex(r=>r.id===id);if(i<0)return false;record.items.splice(i,1);return true;});}
  function exportLandmarks(){const record=effGeoLandmarkRecord(varsNow()[CUSTOM_LANDMARK_KEY]);return JSON.stringify({...record,items:record.items.filter(r=>r.pinnedPermanent||r.createdAtMsgId<=journalFloor())},null,2);}
  function importLandmarks(json,{mode='merge'}={}){
    return mutateLandmarks((record,floor)=>{
      let data;try{data=JSON.parse(json);}catch{throw effGeoError('BAD_LANDMARK','import JSON');}
      if(!['merge','replace'].includes(mode)||data?.schema!=='astaria.landmarks.v1'||!Array.isArray(data.items))throw effGeoError('BAD_LANDMARK','import schema');
      const incoming=data.items.map(r=>cleanBoundLandmark(r));validateLandmarkNames(incoming);
      let added=0,updated=0,skipped=0;
      const original=record.items,replacement=mode==='replace'?[]:[...original];
      for(const item of incoming){
        const old=original.find(r=>effGeoName(r.name)===effGeoName(item.name));
        if(old&&effGeoCanonical(cleanBoundLandmark(old,old))===effGeoCanonical(item)){skipped++;if(mode==='replace')replacement.push(old);continue;}
        if(old&&mode==='merge')throw effGeoError('NAME_CONFLICT',item.name);
        if(old){
          if(old.pinnedPermanent&&!item.pinnedPermanent&&floor<0)throw effGeoError('NO_FLOOR','import');
          replacement.push({...item,id:old.id,createdAtMsgId:item.pinnedPermanent?0:old.pinnedPermanent?floor:old.createdAtMsgId});updated++;
        }else{replacement.push(allocateLandmark(record,item,floor));added++;}
      }
      record.items=replacement;return {added,updated,skipped,total:replacement.length};
    });
  }
  async function refreshCatalog(force) {
    const now = Date.now();
    if (!force && STATE.lastScanAt && now - STATE.lastScanAt < 8000) return STATE.catalog;
    const revision=chatRevision;
    try {
      const catalog=await scanActiveWorldbooks(h,{onScanReport:details=>{
        if(isActive()&&revision===chatRevision)reportWorldbooks?.({...details,geoWarnings});
      },bridgeResult:STATE.bridgeResult},(rawEntries,{books})=>{
        if(!isActive()||revision!==chatRevision)return STATE.catalog;
        const bookRows=new Map(books.map(book=>[book.name,book.status==='read'?[]:(geoBooks.get(book.name)||[])]));
        for(const row of rawEntries)bookRows.get(row._world)?.push(row);
        const rows=[...bookRows.values()].flat();
        const {patches,warnings}=extractGeoPatchesFromLorebooks(rows),before=getGeoRevision();
        try{applyEffectiveGeoPatches(patches,localGeo);geoSources=patches;geoWarnings=[...warnings,...getEffectiveGeo().warnings];}
        catch(error){geoWarnings=[...warnings,{code:error.code,source:'effective',path:error.path}];}
        if(before!==getGeoRevision())pendingGeo=true;
        geoBooks=bookRows;lastGeoRows=rows;
        ingestGeoRows(rows);
        return STATE.catalog;
      });
      if(!isActive()||revision!==chatRevision)return STATE.lastSnapshot;
      STATE.catalog=catalog;
      STATE.lastScanAt=now;
    } catch (e) { /* keep previous */ }
    return STATE.catalog;
  }

  function computeForMessage(msgId, {persistSeed=true,historical=false,saved,statData=readStatData(msgId,{historical})}={}) {
    const world=statData?.世界 || {};
    const worldTime=world.时间 || '';
    const savedLoc=saved?.location;
    const worldLocation=savedLoc?.raw || savedLoc?.subRegionId || savedLoc?.regionId || world.地点 || '';
    const seed=saved?.seed || getOrCreateSeed({persist:persistSeed});
    const confirmedTime=msgId==null?null:readWeatherHistory(varsNow()).filter(row=>Number(row.msgId)<Number(msgId)&&row.snapshot?.time&&
      row.snapshot.timeSource!=='seed-fallback'&&row.snapshot.timeProvisional!==true).sort((a,b)=>Number(b.msgId)-Number(a.msgId))[0]?.snapshot;
    const statTime=saved?.time?null:parseWorldTime(worldTime);
    const timing=saved?.time ? {time:saved.time,timeSource:saved.timeSource,timeProvisional:saved.timeProvisional} :
      resolveOpeningTime({seed,statTime,confirmed:confirmedTime,hint:statTime||confirmedTime?undefined:readOpeningHint?.(msgId)});
    const userTexts = readRecentUserMessages(msgId, 2);
    const chasedNames = extractChasedPhenomena(userTexts, STATE.catalog);
    const pins = loadChasePins(h);
    const blacklistNames = loadBlacklist(h);
    const mutedNames = loadMutedPool(h);
    const poolPolicy = loadPoolPolicy(h);
    const codexData = loadCodex(h);
    const unlockedNames = Object.keys((codexData && codexData.unlocked) || {});
    return computeWorldWeather({
      seed,
      ...timing,
      worldLocation,
      customLandmarks: saved ? (saved.location?.landmark&&SUBREGION_BY_ID[saved.location.subRegionId]?[{...saved.location.landmark,regionId:saved.location.regionId,subRegionId:saved.location.subRegionId,aliases:[worldLocation]}]:[]) :
        listLandmarks({maxMsgId:Number.isSafeInteger(msgId)?msgId:journalFloor()}),
      extension: environmentExtensions,
      statData,
      loreCatalog: STATE.catalog,
      eternalOverride: getEternalOverride(),
      chasedNames,
      blacklistedNames: blacklistNames,
      mutedNames,
      unlockedNames,
      poolPolicy,
      chasePins: pins.items,
      msgId,
      mageBias: getMageBias()
    });
  }

  function journalFloor() {
    const id = getLatestMessageId();
    return Number.isSafeInteger(id) ? id : -1;
  }

  function changeCreatureJournal(makeEvents) {
    const revision = chatRevision;
    const floor = journalFloor();
    if (floor < 0) return;
    return enqueueTurn(async () => {
      if (revision !== chatRevision || floor !== journalFloor()) return;
      if (firstInvalidFloor != null) await runSyncLatest(false);
      if (revision !== chatRevision || floor !== journalFloor() || firstInvalidFloor != null) return;
      const updated = chatVars.run(() => {
        const events = loadCreatureJournal(h.getVariables({ type: 'chat' }), floor);
        const additions = makeEvents(replayCreatureJournal(events, STATE.creature.entries));
        if (!additions.length) return false;
        events.push(...additions.map(event => ({ ...event, floor })));
        h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: events }, { type: 'chat' });
        return true;
      });
      if (updated) return runSyncLatest(false, { skipCodex: true });
    });
  }

  function invalidateCreatureFloor(firstInvalid) {
    if (!Number.isSafeInteger(firstInvalid)) return;
    firstInvalidFloor = firstInvalidFloor == null ? firstInvalid : Math.min(firstInvalid, firstInvalidFloor);
  }

  let turnTail = Promise.resolve();
  function enqueueTurn(task) {
    STATE.queuedSync = null;
    const done = turnTail.then(task);
    turnTail = done.catch(() => {});
    return done;
  }

  function syncLatest(forceCatalog, syncOpts) {
    const queued = STATE.queuedSync;
    if (queued) {
      queued.forceCatalog ||= Boolean(forceCatalog);
      queued.skipCodex &&= Boolean(syncOpts?.skipCodex);
      return queued.done;
    }
    const request = { forceCatalog: Boolean(forceCatalog), skipCodex: Boolean(syncOpts?.skipCodex) };
    request.done = enqueueTurn(() => {
      if (STATE.queuedSync === request) STATE.queuedSync = null;
      return runSyncLatest(request.forceCatalog, request);
    });
    STATE.queuedSync = request;
    return request.done;
  }

  async function runSyncLatest(forceCatalog, syncOpts) {
    STATE.busy = true;
    const skipCodex = Boolean(syncOpts?.skipCodex);
    const revision = chatRevision;
    try {
      if (!occultHostSynced || syncOpts?.syncOccult) {
        const setting = typeof varsNow()[OCCULT_CHAT_KEY] === 'boolean' ? varsNow()[OCCULT_CHAT_KEY] : prefsStore.get('occultSystemEnabled');
        await syncOccultWorldbooks(h, setting !== false);
        occultHostSynced = true;
      }
      if(!syncOpts?.skipGeoScan)await refreshCatalog(Boolean(forceCatalog));
      if (!isActive() || revision !== chatRevision) return STATE.lastSnapshot;
      let nextPhenology;
      let glow;
      const oldCreature = { ...STATE.creature };
      const oldPhenology = STATE.phenology;
      let turn;
      try {
        turn = chatVars.run(() => {
          const msgId = getLatestMessageId();
          const message = readChatSlice(msgId)?.at(-1);
          // Some hosts regenerate via MESSAGE_RECEIVED/UPDATED without emitting MESSAGE_SWIPED.
          // Ordinary refreshes on the same floor are not a regeneration.
          const stamp = message && { id: msgId, hash: hashStr(JSON.stringify([message.swipe_id, message.is_user, message.role, message.message ?? message.mes])) };
          if (stamp && STATE.creatureFloorStamp?.id === msgId && STATE.creatureFloorStamp.hash !== stamp.hash) invalidateCreatureFloor(msgId);
          if (Number.isSafeInteger(msgId)&&Number.isSafeInteger(STATE.creatureFloorStamp?.id)&&msgId<STATE.creatureFloorStamp.id)invalidateCreatureFloor(msgId+1);
          if (firstInvalidFloor != null) {
            const vars = h.getVariables({ type: 'chat' });
            if (!Array.isArray(vars[CREATURE_JOURNAL_KEY])) {
              h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: loadCreatureJournal(vars, firstInvalidFloor - 1) }, { type: 'chat' });
            }
            chatVars.rollbackAfterFloor(firstInvalidFloor - 1, pools.journalKeys(),{creatureEntries:STATE.creature.entries||[],replayCreature:replayCreatureJournal});
          }
          if (clearShareOnSync && loadMemoShare(h)) clearMemoShare(h);
          const statData=readStatData(msgId);
          let snap = computeForMessage(msgId,{statData});
          const aiTexts = readRecentAssistantMessages(msgId, 1);
          const collect = !skipCodex && hasPlayerStartedStory(msgId);
          const turnCtx = domainFrozenDto({ msgId, messageHash: stamp?.hash, allowCollect: collect, seed: snap.seed,
            pureChassisMode: loadPureChassisMode(h), occultSystemEnabled: prefsStore.get('occultSystemEnabled') !== false,
            statData, prefs: prefsStore.snapshot(),
            chat: readChatSlice(msgId) || [], recentUserTexts: readRecentUserMessages(msgId, 2), recentAiTexts: aiTexts, latestRawAiMessage: aiTexts[0] || '',
            syncMode: firstInvalidFloor != null ? 'swipe_or_edit' : skipCodex ? 'pre_send' : 'normal' });
          let reduced;
          let breakdown;
          let cuePrepared = [];
          let cuePatch = {};
          let cueDeliveryIds = [];
          const saved = saveWeatherToChat(h, msgId, snap, null, phenology => { nextPhenology = phenology; }, null, {
            evaluate: (history, vars) => {
              const evaluated=coordinator.evaluateDomains(turnCtx,snap.environment,domainFrozenDto(history),vars,snap);
              snap=evaluated.resolvedSnapshot;
              return evaluated;
            },
            reduce: (evaluated, vars) => { reduced = coordinator.reduceJournals(turnCtx, evaluated, vars); return reduced; },
            finalizePatch: patch => {
              if (cueDeliveryIds.length) Object.assign(patch, ackNextTurnCues(cuePatch, cueDeliveryIds, msgId));
              return patch;
            },
            project: (evaluated, prompts) => {
              const cueResult = prepareNextTurnCuesPatchRuntime({ generation: turnCtx.messageHash || `floor:${turnCtx.msgId}` });
              cuePrepared = cueResult.prepared;
              cuePatch = cueResult.patch;
              const computed = coordinator.projectPrompts(turnCtx, snap.environment, domainFrozenDto({ ...evaluated.outputs,
                weather: { ...evaluated.outputs.weather, prompt: prompts.weather },
                creature: { ...evaluated.outputs.creature, prompt: prompts.creature },
                material: { ...evaluated.outputs.material, prompt: evaluated.outputs.material?.promptText || prompts.material || '' }
              }));
              const deliveredCueKeys = new Set(evaluated.outputs.material?.virtualGreenLight?.deliveredCueKeys || []);
              cueDeliveryIds = cuePrepared.filter(row => deliveredCueKeys.has(row.key)).map(row => row.deliveryId).filter(Boolean);
              const fields = getRealismTokenStats(snap, { weatherText: prompts.weather.text, creatureText: prompts.creature,
                phenology: evaluated.outputs.phenology, customTexts: Object.entries(computed.patch)
                  .filter(([key]) => !['astaria_weather_inject', 'astaria_creature_inject'].includes(key)).map(([, slot]) => slot.text) });
              breakdown = { ...computed.breakdown, ...fields };
              return { ...computed.patch, ...cuePatch };
            }
          });
          if (!saved) throw new Error('Could not stage the weather snapshot');
          if (turnCtx.pureChassisMode) glow = false;
          if (collect && !turnCtx.pureChassisMode) {
            const autoMintMemo = prefsStore.get('modMemoAutoCollect');
            const codexRes = recordCodexFromSnapshot(h, snap, {
              aiTexts,
              loreCatalog: STATE.catalog,
              msgId,
              blacklistNames: loadBlacklist(h),
              mutedNames: loadMutedPool(h),
              autoMintMemo
            });
            const curTurnKey = buildTurnKey(snap, msgId);
            const memoNow = loadMemoBook(h);
            const isTurnAcked = Boolean(
              curTurnKey && (
                STATE.ackedPurpleTurnKey === curTurnKey ||
                (memoNow && memoNow.ackedTurnKey === curTurnKey)
              )
            );
            const hasNewGrant = Boolean(
              codexRes && (
                (Array.isArray(codexRes.newlyUnlocked) && codexRes.newlyUnlocked.length) ||
                (Array.isArray(codexRes.inboxAdded) && codexRes.inboxAdded.length)
              )
            );
            const hasActivePhenom = Boolean(
              (codexRes && codexRes.narrativeMatchedCount > 0) ||
              (snap && snap.currentRegion && snap.currentRegion.special) ||
              (snap && snap.localSurprise)
            );
            if (hasNewGrant || (!isTurnAcked && hasActivePhenom)) glow = true;
            else if (isTurnAcked) glow = false;
          }
          return { snap, stamp, reduced, breakdown };
        });
      } catch (e) {
        for (const key of Object.keys(STATE.creature)) {
          if (!Object.hasOwn(oldCreature, key)) delete STATE.creature[key];
        }
        Object.assign(STATE.creature, oldCreature);
        STATE.phenology = oldPhenology;
        throw e;
      }
      firstInvalidFloor = null;
      clearShareOnSync = false;
      STATE.creatureFloorStamp = turn.stamp;
      STATE.lastSnapshot = turn.snap;
      STATE.phenology = nextPhenology;
      const creatureView = turn.reduced.views.creature?.view;
      if (creatureView) Object.assign(STATE.creature, creatureView, { encountered: new Set(creatureView.encountered) });
      coordinator.commitAndPublish(turn.reduced, turn.breakdown);
      const bridgeResult = await injection.ensureBridgeWorldbookSlots(h);
      if (!isActive() || revision !== chatRevision) return STATE.lastSnapshot;
      const previousBridge = STATE.bridgeResult;
      STATE.bridgeResult = bridgeResult;
      if (previousBridge?.ok !== bridgeResult.ok || previousBridge?.reason !== bridgeResult.reason) {
        await refreshCatalog(true);
        if (!isActive() || revision !== chatRevision) return STATE.lastSnapshot;
      }
      runtimeLandmarkCache=listLandmarks();
      const lmSignature=effGeoCanonical(runtimeLandmarkCache);
      const topics=['snapshot','catalog','pool','codex','memo','tokenBudget'];
      if(pendingGeo){topics.push('geo');pendingGeo=false;}
      if(lastLandmarkSignature!==lmSignature){topics.push('landmarks');lastLandmarkSignature=lmSignature;}
      publishApi(topics);
      if (glow !== undefined) {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.setPurpleGlow(glow);
        else STATE.pendingPurpleGlow = glow;
      }
      if (STATE.uiCtrl) STATE.uiCtrl.notifyUpdated();
      if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(120);
      if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      return turn.snap;
    } finally {
      STATE.busy = false;
    }
  }

  function createTurnOperations() {
    return {
      computeFallback: (msgId) => computeForMessage(msgId,{persistSeed:false,historical:true}),
      getEternalOverride,
      setEternalOverride: async (mode) => {
        setEternalOverride(mode);
        await syncLatest(false);
      },
      getMageBias,
      setMageBias: async (bias) => {
        setMageBias(bias);
        await syncLatest(false);
      },
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getCreatureState: () => STATE.creature,
      getCreatureEnabled: () => STATE.creature.enabled,
      setCreatureFragmentMode: mode => changeCreatureJournal(state => {
        if (!['story', 'peek'].includes(mode) || mode === state.fragmentMode) return [];
        return [...(mode === 'peek' ? [{ op: 'manualReset' }] : []), { op: 'mode', value: mode }];
      }),
      toggleCreatureFragment: (id, key) => changeCreatureJournal(state => {
        const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
        if (state.fragmentMode !== 'story' || !entry || (key !== '__title__' && !entry.fragments.some(f => f.key === key))) return [];
        const lights = state.fragmentLights[id];
        if (key === '__title__') {
          if (state.encountered?.has(id)) return [];
          const manualKeys = Object.keys(lights?.manual || {});
          if (manualKeys.length) return manualKeys.map(k => ({ op: 'off', id, key: k }));
          return [{ op: 'on', id, key: '__title__' }];
        }
        if (Object.hasOwn(lights?.encounter || {}, key)) return [];
        return [{ op: Object.hasOwn(lights?.manual || {}, key) ? 'off' : 'on', id, key }];
      }),
      batchFeedCreatures: ids => changeCreatureJournal(state => {
        const targetIds = Array.isArray(ids) ? ids : [];
        const additions = [];
        if (state.fragmentMode !== 'story') {
          additions.push({ op: 'mode', value: 'story' });
        }
        for (const id of targetIds) {
          const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
          if (!entry) continue;
          const lights = state.fragmentLights[id];
          const encounter = lights?.encounter || {};
          const manual = lights?.manual || {};
          const fragments = entry.fragments || [];
          if (!fragments.length) {
            if (!state.unlocked?.[id]) additions.push({ op: 'on', id, key: '__title__' });
            continue;
          }
          for (const frag of fragments) {
            if (!Object.hasOwn(encounter, frag.key) && !Object.hasOwn(manual, frag.key)) {
              additions.push({ op: 'on', id, key: frag.key });
            }
          }
        }
        return additions;
      }),
      resetCreatureFragments: id => changeCreatureJournal(state => {
        if (id) {
          const entryLights = state.fragmentLights?.[id];
          const hasLights = Boolean(Object.keys(entryLights?.manual || {}).length || Object.keys(entryLights?.encounter || {}).length);
          const hasManualCard = Boolean(state.unlocked?.[id] && !state.encountered?.has(id));
          return (hasLights || hasManualCard) ? [{ op: 'reset', id }] : [];
        }
        const hasAny = Object.entries(state.fragmentLights || {}).some(([card, l]) =>
          Object.keys(l?.manual || {}).length || Object.keys(l?.encounter || {}).length || (state.unlocked?.[card] && !state.encountered?.has(card))
        );
        return hasAny ? [{ op: 'reset', id }] : [];
      }),
      setCreaturePlayerTier: value => changeCreatureJournal(() => value == null || (Number.isInteger(Number(value)) && value >= 1 && value <= 6)
        ? [{ op: 'tier', value: value == null ? null : Number(value) }] : []),
      setCreatureEnabled: async (enabled) => {
        pools.patchPolicy('creature', { enabled: enabled === true });
        STATE.textFloatCtrl?.refresh();
        await syncLatest(false, { skipCodex: true });
        return STATE.creature.enabled;
      },
      setCreaturePoolMode: async (id, mode) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id) || !CREATURE_POOL_MODES.has(mode)) return;
        pools.patchPolicy('creature', { modes: { ...STATE.creature.poolModes, [id]: mode } });
        await syncLatest(false, { skipCodex: true });
      },
      toggleCreatureMuted: async (id) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id)) return;
        const muted = new Set(STATE.creature.mutedIds);
        if (!muted.delete(id)) muted.add(id);
        pools.patchPolicy('creature', { mutedIds: [...muted] });
        await syncLatest(false, { skipCodex: true });
      },
      getChasePins: () => loadChasePins(h),
      toggleChasePin: async (name, regionId) => {
        const curMsgId = getLatestMessageId();
        const res = toggleChasePin(h, name, regionId || '__all__', curMsgId);
        if (res && res.pinned && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
        }
        await syncLatest(false);
        return res;
      },
      getBlacklist: () => loadBlacklist(h),
      toggleBlacklist: async (name) => {
        const res = toggleBlacklist(h, name);
        if (res && res.blacklisted && name) {
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearBlacklist: async () => {
        const res = clearBlacklist(h);
        await syncLatest(false);
        return res;
      },
      getMutedPool: () => loadMutedPool(h),
      toggleMutedPool: async (name) => {
        const res = toggleMutedPool(h, name);
        if (res && res.muted && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearMutedPool: async () => {
        const res = clearMutedPool(h);
        await syncLatest(false);
        return res;
      },
      getPoolPolicy: () => loadPoolPolicy(h),
      setPoolPolicy: async (patch) => {
        const res = savePoolPolicy(h, patch);
        await syncLatest(false);
        return res;
      },
      getRealismMode: () => prefsStore.get('realismMode'),
      setRealismMode: async (mode) => {
        prefsStore.patch({ realismMode: mode });
        await syncLatest(false);
      },
      getWeatherBracket: () => prefsStore.get('weatherBracket'),
      setWeatherBracket: async (spec) => {
        prefsStore.patch({ weatherBracket: spec });
        const next = prefsStore.get('weatherBracket');
        await syncLatest(false);
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        return next;
      },
      getContinentBrief: () => prefsStore.get('continentBrief'),
      setContinentBrief: async (on) => {
        prefsStore.patch({ continentBrief: on });
        const next = prefsStore.get('continentBrief');
        await syncLatest(false);
        return next;
      },
      getSubRegionBrief: () => prefsStore.get('subRegionBrief'),
      getOccultSystemEnabled: () => prefsStore.get('occultSystemEnabled'),
      setOccultSystemEnabled: async (on, { chatOverride = false } = {}) => {
        const next = on !== false;
        if (chatOverride) saveOccultSystemEnabled(h, next, { chatOverride: true });
        else prefsStore.patch({ occultSystemEnabled: next });
        const hostResult = await syncOccultWorldbooks(h, next);
        await syncLatest(false);
        return domainFrozenDto({ enabled: next, host: hostResult });
      },
      getPureChassisMode: () => prefsStore.get('pureChassisMode'),
      getPhenology: () => {
        if (STATE.phenology) return STATE.phenology;
        let history = [];
        try { history = readWeatherHistory(h.getVariables?.({ type: 'chat' })); } catch (e) { /* Host not ready. */ }
        return evaluatePhenology(STATE.lastSnapshot || history.at(-1)?.snapshot || {}, history, phenologyExtensions,domains.getCatalog('phenology'));
      },
      setPureChassisMode: async (on) => {
        prefsStore.patch({ pureChassisMode: on });
        const next = prefsStore.get('pureChassisMode');
        await syncLatest(false);
        return next;
      },
      setSubRegionBrief: async (on) => {
        prefsStore.patch({ subRegionBrief: on });
        const next = prefsStore.get('subRegionBrief');
        await syncLatest(false);
        return next;
      },
      getRegionSubRegions: (rid, snapRef) => {
        const s = snapRef || STATE.lastSnapshot;
        if (!s) return [];
        const pins = loadChasePins(h);
        const chasedSet = new Set(s.chasedNames || []);
        (pins.items || []).forEach(p => {
          if (p && p.name && (p.regionId === '__all__' || p.regionId === rid)) chasedSet.add(p.name);
        });
        return computeRegionSubRegions(rid, {
          extension: environmentExtensions,
          seed: s.seed || getOrCreateSeed({persist:false}),
          time: s.time,
          eternalNight: s.eternalNight,
          disasters: s.disasters,
          loreCatalog: STATE.catalog,
          chasedSet,
          blacklistSet: new Set(loadBlacklist(h)),
          mutedSet: new Set(loadMutedPool(h)),
          locInfo: s.location,
          regBias: s.location && s.location.regionId === rid ? s.effectiveMageBias : null,
          globalNames: (s.globalPhenomena || []).map(g => g.name)
        });
      },
      getTokenStats: (realismMode, bracketPair, continentBrief, subRegionBrief) =>
        previewTurnTokenStats({ realismMode, bracketPair, continentBrief, subRegionBrief }),
      onModulePrefsChanged: partial => {
        prefsStore.patch(partial || {});
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onMemoSizeChanged: () => {
        prefsStore.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onTextFloatFontSizeChanged: (fs) => {
        prefsStore.patch({ textFloatFontSize: fs });
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.setFontSize === 'function') {
          STATE.textFloatCtrl.setFontSize(fs);
        } else if (STATE.textFloatCtrl) {
          STATE.textFloatCtrl.refresh();
        }
      },
      onOpenMemoBook: (termName) => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(termName);
      },
      onCloseMemoBook: () => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.closeBook();
      },
      scriptVersion: SCRIPT_VERSION,
      getVersionState: () => astariaApi.cdn.getVersionState(),
      checkVersionUpdates: force => astariaApi.cdn.checkUpdates(force),
      defaultCdnRepo: DEFAULT_CDN_REPO,
      getCdnConfig: () => loadCdnConfig(h),
      applyCdnUpdate: async (patch) => {
        const nextCfg = saveCdnConfig(h, patch);
        return fetchAndRunCdnBundle(h, nextCfg);
      },
      disableCdnUpdate: () => saveCdnConfig(h, { enabled: false }),
      refreshCatalog: () => syncLatest(true),
      onWarn: error => console.warn('[AstariaWeather]', error?.message)
    };
  }

  return { astariaApi, publishApi, computeForMessage, journalFloor, syncLatest, invalidateCreatureFloor, changeCreatureJournal,
    operations,
    changeChat() {
      chatRevision++;firstInvalidFloor=null;clearShareOnSync=false;
      geoSources=[];geoBooks.clear();lastGeoRows=[];geoWarnings=[];lastLandmarkSignature='[]';runtimeLandmarkCache=undefined;
      const before=getGeoRevision();applyEffectiveGeoPatches([],localGeo);pendingGeo=before!==getGeoRevision();
      STATE.lastScanAt=0;STATE.lastSnapshot=null;STATE.creatureFloorStamp=null;ingestGeoRows([]);
      const topics=pendingGeo?['geo','landmarks','snapshot','catalog']:['landmarks','snapshot','catalog'];
      pendingGeo=false;publishApi(topics);
    },
    releaseGeo(){chatRevision++;geoBooks.clear();geoSources=[];lastGeoRows=[];setGeoLandmarkProvider(null);applyEffectiveGeoPatches([]);if(extensionReadyUnsubscribe){extensionReadyUnsubscribe();extensionReadyUnsubscribe=null;}},
    flushExtensions,
    clearShareNextSync() { clearShareOnSync = true; } };
}

module.exports = { createTurnCoordinator, createAstariaApi, createTurnRuntime };
