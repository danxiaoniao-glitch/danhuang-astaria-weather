const { biomeLexResolve, biomeLexScan, biomeLexTable } = require('./catalog/geoCatalog');
const { effGeoError, normalizeGeoPatchPayload, applyEffectiveGeoPatches, getActiveCustomLandmarks,
  effGeoCleanLandmark, effGeoLandmarkBinding, effGeoName, effGeoLandmarkRecord, CUSTOM_LANDMARK_KEY,
  effGeoCanonical, getGeoRevision, getEffectiveGeo, locateNormalizedPoint, getSubRegionShape,
  setGeoLandmarkProvider } = require('./effectiveGeo');
const { loreGeoMetadataOnly, scanActiveWorldbooks, extractGeoPatchesFromLorebooks,
  loreScannerEvaluateEphemeris } = require('./loreScanner');
const { isEnvironmentTextConfigRow, readWorldbookEnvironmentText } = require('./environmentTextConfig');
const { isQuestAssistantProtocolEntry } = require('./creaturePool');
const { REGION_BY_ID, SUBREGION_BY_ID, resolveLocation, REGIONS, BASE_REGIONS } = require('./regions');
const { resolveSafetySite, projectPhysicalTempC } = require('./envKernel');
const { readWeatherHistory, loadChasePins } = require('./bridge');
const { parseWorldTime, resolveOpeningTime } = require('./calendar');
const { extractChasedPhenomena, computeWorldWeather } = require('./engine');
const { loadBlacklist, loadMutedPool, loadPoolPolicy } = require('./storageAdapter');
const { memoStorageLoadCodex } = require('./memoStorage');
const { domainFrozenDto } = require('./domainRegistry');
const { inspectWorldbookCompatibility } = require('./versioning');

function turnApiBiomeLexResolve(value) {
  if (typeof value !== 'string') throw new TypeError('Invalid biome');
  return biomeLexResolve(value);
}
function turnApiBiomeLexScan(raw, tags = []) {
  if (typeof raw !== 'string' || (typeof tags !== 'string' && !Array.isArray(tags))
    || (Array.isArray(tags) && tags.some(tag => typeof tag !== 'string'))) throw new TypeError('Invalid biome scan arguments');
  return biomeLexScan(raw, tags);
}
function createTurnEnvironmentService(options, { syncManifests, journalFloor, getChatRevision, enqueueTurn, hasInvalidFloor, runSyncLatest, varsNow,
  publishApi, effectiveMaxFloor, getMeteorDays, isWeatherEnabled = () => true }) {
  const { prefsStore, STATE, domains, chatVars, isActive, h, reportWorldbooks, environmentExtensions,
  phenologyExtensions } = options;
  const { readStatData, getOrCreateSeed, readOpeningHint, readRecentUserMessages, getEternalOverride,
  getMageBias } = options.readers;
  let scanWarnings = [], manifestWarnings = [];
  let catalogScanCache = {};
  let ephemerisRows = [];
  let questAssistantWorldbook = false;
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
  function ingestGeoRows(raw) {
    manifestWarnings = [];
    syncManifests(raw.filter(row => !loreGeoMetadataOnly(row) && !isEnvironmentTextConfigRow(row)), {bridgeResult:STATE.bridgeResult, manifestWarnings});
    STATE.catalog=domains.getCatalog('weather');
    STATE.creature.entries=domains.getCatalog('creature')?.all || [];
  }
  let runtimeLandmarkCache;
  function listLandmarks({maxMsgId=journalFloor()}={}) {
    if(!Number.isSafeInteger(maxMsgId)||maxMsgId< -1)throw effGeoError('NO_FLOOR','maxMsgId');
    return getActiveCustomLandmarks(chatVars,maxMsgId);
  }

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
    const revision=getChatRevision(),floor=journalFloor();
    return enqueueTurn(async()=>{
      const check=()=>{if(revision!==getChatRevision()||floor!==journalFloor()||!isActive())throw effGeoError('STALE_CHAT','landmarks');};
      check();
      if(hasInvalidFloor())await runSyncLatest(false,{skipCodex:true});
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
          if(revision!==getChatRevision()||!isActive())throw effGeoError('STALE_CHAT','landmarks');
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
    const old = record.items[i], draft = { ...old, ...partial };
    // A subregion-only move derives its new parent. Explicit pairs must still agree.
    if (draft.subRegionId !== old.subRegionId && !Object.hasOwn(partial, 'regionId')) delete draft.regionId;
    const clean = cleanBoundLandmark(draft, old);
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
    const revision=getChatRevision();
    try {
      const catalog=await scanActiveWorldbooks(h,{force: Boolean(force), cache:catalogScanCache,reuseRawProjection:true,onScanReport:details=>{
        if (isActive() && revision === getChatRevision()) {
          if (details.status === 'completed') scanWarnings = [...(details.warnings || []), ...geoWarnings];
          reportWorldbooks?.({ ...details, geoWarnings });
        }
      },bridgeResult:STATE.bridgeResult},(rawEntries,{books, environmentText})=>{
        if(!isActive()||revision!==getChatRevision())return STATE.catalog;
        const bookRows=new Map(books.map(book=>[book.name,book.status==='read'?[]:(geoBooks.get(book.name)||[])]));
        for(const row of rawEntries)bookRows.get(row._world)?.push(row);
        const rows=[...bookRows.values()].flat();
        const {patches,warnings}=extractGeoPatchesFromLorebooks(rows),before=getGeoRevision();
        try{applyEffectiveGeoPatches(patches,localGeo);geoSources=patches;geoWarnings=[...warnings,...getEffectiveGeo().warnings];}
        catch(error){geoWarnings=[...warnings,{code:error.code,source:'effective',path:error.path}];}
        if(before!==getGeoRevision())pendingGeo=true;
        geoBooks=bookRows;lastGeoRows=rows;
        ephemerisRows = rows;
        questAssistantWorldbook = rows.some(isQuestAssistantProtocolEntry);
        const bookText = books.every(book => book.status === 'read') ? environmentText : null;
        environmentExtensions.setWorldbookEnvironmentText?.(bookText ?? readWorldbookEnvironmentText(rows));
        ingestGeoRows(rows);
        return STATE.catalog;
      });
      if(!isActive()||revision!==getChatRevision())return STATE.lastSnapshot;
      STATE.catalog=catalog;
      STATE.lastScanAt=now;
    } catch (e) { /* keep previous */ }
    return STATE.catalog;
  }

  function computeForMessage(msgId, {persistSeed=true,historical=false,saved,auditInjection=false,inspection,statData=readStatData(msgId,{historical})}={}) {
    const world=statData?.世界 || {};
    const worldTime=world.时间 || '';
    const savedLoc=saved?.location;
    const worldLocation=savedLoc?.raw || savedLoc?.subRegionId || savedLoc?.regionId || world.地点 || '';
    const seed=saved?.seed || getOrCreateSeed({persist:persistSeed});
    const historyRows = msgId == null ? [] : readWeatherHistory(varsNow());
    const priorRowsDesc = msgId == null ? [] : historyRows
      .filter(row => Number.isFinite(Number(row?.msgId)) && Number(row.msgId) < Number(msgId))
      .sort((a, b) => Number(b.msgId) - Number(a.msgId));
    const confirmedTime = priorRowsDesc.find(row => row.snapshot?.time
      && row.snapshot.timeSource !== 'seed-fallback'
      && row.snapshot.timeProvisional !== true)?.snapshot || null;
    const priorGeneratedFloors = priorRowsDesc.filter(row => row.generated !== false && row.projectionOnly !== true);
    const prevFloorForLoc = priorGeneratedFloors.find(row => row.snapshot?.awaitingWorldTime !== true && row.snapshot?.timeProvisional !== true && row.snapshot?.location)
      || (Number(msgId) > 0 ? priorRowsDesc.find(row => Number(row.msgId) === 0 && row.snapshot?.awaitingWorldTime !== true && row.snapshot?.timeProvisional !== true && row.snapshot?.location) : null);
    const prevLocSnap = prevFloorForLoc?.snapshot?.location;
    const previousLocation = prevLocSnap && (prevLocSnap.regionId || prevLocSnap.subRegionId || prevLocSnap.raw) ? {
      regionId: prevLocSnap.regionId || '',
      subRegionId: prevLocSnap.subRegionId || '',
      explicitSubRegionId: prevLocSnap.explicitSubRegionId || null,
      geoScopeSubRegionId: prevLocSnap.geoScopeSubRegionId !== undefined ? prevLocSnap.geoScopeSubRegionId : (prevLocSnap.explicitSubRegionId || null),
      ...(prevLocSnap.ambiguousLocation ? { ambiguousLocation: true } : {}),
      ...(prevLocSnap.landmark ? { landmark: prevLocSnap.landmark } : {}),
      raw: prevLocSnap.raw || ''
    } : null;
    const recentWeatherFloors = priorGeneratedFloors.slice(0, 120);
    const statTime=saved?.time?null:parseWorldTime(worldTime);
    const timing=saved?.time ? {time:saved.time,timeSource:saved.timeSource,timeProvisional:saved.timeProvisional} :
      resolveOpeningTime({seed,statTime,confirmed:confirmedTime,hint:statTime||confirmedTime?undefined:readOpeningHint?.(msgId)});
    if (inspection) inspection.timeSource = !statTime && confirmedTime ? 'history' : timing.timeSource;
    const userTexts = readRecentUserMessages(msgId, 2);
    const chasedNames = extractChasedPhenomena(userTexts, STATE.catalog);
    const pins = loadChasePins(h);
    const blacklistNames = loadBlacklist(h);
    const mutedNames = loadMutedPool(h);
    const poolPolicy = loadPoolPolicy(h);
    const codexData = memoStorageLoadCodex(h, effectiveMaxFloor() === undefined ? undefined : { maxFloor: effectiveMaxFloor() });
    const unlockedNames = Object.keys((codexData && codexData.unlocked) || {});
    const weatherSnapshot = computeWorldWeather({
      frequency: prefsStore.getTriggerFrequencyConfig?.(),
      seed,
      ...timing,
      worldLocation,
      previousLocation,
      recentWeatherFloors,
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
      mageBias: getMageBias(),
      specialWeatherEnabled: isWeatherEnabled() !== false,
      auditInjection, inspection
    });
    return { ...weatherSnapshot, ephemeris: loreScannerEvaluateEphemeris(ephemerisRows, statData, getMeteorDays()) };
  }

  function resolveTurnTiming(msgId, statData) {
    const worldTime = statData?.世界?.时间 || '';
    const confirmedTime = msgId == null ? null : readWeatherHistory(varsNow()).filter(row => Number(row.msgId) < Number(msgId) && row.snapshot?.time &&
      row.snapshot.timeSource !== 'seed-fallback' && row.snapshot.timeProvisional !== true).sort((a, b) => Number(b.msgId) - Number(a.msgId))[0]?.snapshot;
    const statTime = parseWorldTime(worldTime);
    const seed = getOrCreateSeed({ persist: false });
    return resolveOpeningTime({ seed, statTime, confirmed: confirmedTime, hint: statTime || confirmedTime ? undefined : readOpeningHint?.(msgId) });
  }
  function environmentMethods(operations) {
    return {
      getCurrentEphemeris: () => STATE.lastSnapshot?.ephemeris || null,
      getBiomeLexicon: () => biomeLexTable.map(row => ({id:row.id,label:row.label,terms:[row.label,...row.terms],legacyTags:row.legacyTags})),
      getGeoCatalog: () => domainFrozenDto({
        regions: REGIONS,
        baseRegions: BASE_REGIONS,
        regionById: REGION_BY_ID,
        subRegionById: SUBREGION_BY_ID
      }),
      getEffectiveGeo, getGeoRevision, locateNormalizedPoint, getSubRegionShape,
      getLocalGeoPatch:()=>localGeo,
      setLocalGeoPatch(next) {
        const revision=getChatRevision();
        return enqueueTurn(async()=>{
          if(revision!==getChatRevision()||!isActive())throw effGeoError('STALE_CHAT','geo');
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
          if(revision!==getChatRevision()||!isActive())throw effGeoError('STALE_CHAT','geo');
          return persisted?getEffectiveGeo():{...getEffectiveGeo(),persistence:'session-only'};
        });
      },
      listLandmarks, getLandmark, previewLandmark, createLandmark, updateLandmark, removeLandmark, exportLandmarks, importLandmarks,
      landmarks: {list:listLandmarks,get:getLandmark,preview:previewLandmark,create:createLandmark,update:updateLandmark,remove:removeLandmark,exportJSON:exportLandmarks,importJSON:importLandmarks},
      getCurrentView: () => STATE.lastSnapshot?.environment || null,
      biomeLexResolve: turnApiBiomeLexResolve,
      biomeLexScan: turnApiBiomeLexScan,
      projectPhysicalTempC: snapshot => projectPhysicalTempC(snapshot || STATE.lastSnapshot || {}),
      getMageBias, adjustMageBias: operations.setMageBias, getEternalOverride, setEternalOverride: operations.setEternalOverride,
      listDimensions: environmentExtensions.listDimensions, registerEnvironmentModifier: environmentExtensions.registerEnvironmentModifier, registerCirculationProvider: environmentExtensions.registerCirculationProvider, registerDimension: environmentExtensions.registerDimension,
      registerPhenologyPrototype: phenologyExtensions.registerPhenologyPrototype, registerPhenologyPulseRule: phenologyExtensions.registerPhenologyPulseRule,
       getEnvironmentText: environmentExtensions.getEnvironmentText, registerPhenologyProjection: environmentExtensions.registerPhenologyProjection,
       overrideSanctuaryConfig: environmentExtensions.overrideSanctuaryConfig
    };
  }
  function attachLandmarks() {
    // The implicit location resolver should not query variables or rebuild polygons in helper hot paths.
    setGeoLandmarkProvider(()=>isActive()?runtimeLandmarkCache??[]:[]);
  }
  function collectGeoTopics(topics) {
    runtimeLandmarkCache=listLandmarks();
    const lmSignature=effGeoCanonical(runtimeLandmarkCache);
    if(pendingGeo){topics.push('geo');pendingGeo=false;}
    if(lastLandmarkSignature!==lmSignature){topics.push('landmarks');lastLandmarkSignature=lmSignature;}
  }
  function resetEnvironment() {
    scanWarnings = [];
    geoSources=[];geoBooks.clear();lastGeoRows=[];geoWarnings=[];lastLandmarkSignature='[]';runtimeLandmarkCache=undefined;
    const before=getGeoRevision();applyEffectiveGeoPatches([],localGeo);pendingGeo=before!==getGeoRevision();
    environmentExtensions.setWorldbookEnvironmentText?.();
    catalogScanCache = {};
    ephemerisRows = [];
    questAssistantWorldbook = false;
    ingestGeoRows([]);
    const changed = pendingGeo;
    pendingGeo = false;
    return changed;
  }
  function releaseGeo() {
    geoBooks.clear();
    geoSources = [];
    lastGeoRows = [];
    setGeoLandmarkProvider(null);
    applyEffectiveGeoPatches([]);
  }
  function refreshWorldbookMeta() {
    if (!STATE.catalog) return null;
    const nextMeta = inspectWorldbookCompatibility(lastGeoRows, { bridgeResult: STATE.bridgeResult });
    const clone = { ...STATE.catalog, worldbookMeta: nextMeta };
    for (const key of ['environmentText', 'sourceList', 'scanWarnings']) {
      const desc = Object.getOwnPropertyDescriptor(STATE.catalog, key);
      if (desc) Object.defineProperty(clone, key, desc);
    }
    STATE.catalog = Object.isFrozen(STATE.catalog) ? Object.freeze(clone) : clone;
    return nextMeta;
  }
  return { computeForMessage, resolveTurnTiming, refreshCatalog, refreshWorldbookMeta, environmentMethods, attachLandmarks,
    collectGeoTopics, resetEnvironment, releaseGeo, getScanWarnings: () => [...scanWarnings, ...manifestWarnings, ...(domains.getEntryDiagnostics?.() || [])],
    getScannedRows: () => lastGeoRows,
    hasQuestAssistantWorldbook: () => questAssistantWorldbook };
}

module.exports = { createTurnEnvironmentService };
