const { extractNarrativeBodyForCodex, readVisibleDossierText, extractAcquiredItemsFromMessage, matchAcquiredLoreEntries } = require('./dossierParser');
const { hostIsUserMessage, hostIsCompletedChatMessage, hostIsCompletedAssistant } = require('./chatMessageState');
const { poolAdmMatchGeo, poolAdmParseGeo, poolAdmResolve } = require('./poolAdmission');
const { biomeLexAffinity, GEO_COMMISSION_RANGES } = require('./catalog/geoCatalog');
const { resolveEcologyRarityWeight, PERIOD_LABELS, CREATURE_WILD_SIGHTING_SLICES, SEASON_NAMES } = require('./catalog/creatureEcologyCatalog');
const { GEO_SITE_TERRAIN_PATTERNS } = require('./catalog/geoCatalog');
const { creatureDisclosureEntry, parseCreatureEntries, readEnvironment, evaluateGates, ecologyPublicFeature, plantRemoteKey, resolveCreaturePhysiologyBody, parseWorldAppearAndBooksInfoTags, WORLD_APPEAR_RULE_TEXT,
  BOOKS_INFO_RULE_TEXT, BOOKS_INFO_LOCKED_TITLES_MARKER, disclosureFragmentTitle, hasDisclosureLockedSections } = require('./creatures');
const { creatureJournalIndex, normalizeCreatureJournalEvents, replayCreatureJournal, creatureLitKeys, applyDisclosureTagEvents } = require('./creatureJournal');
const { entryLegacyKeys, entryReferenceToken, entryHookBranch } = require('./entryIdentity');
const { DEFAULT_WEATHER_BRACKET, resolveWeatherBracket, WEATHER_DIRECTORY_BRACKETS } = require('./catalog/weatherLoreCatalog');
const { memoStorageBracketedLoreEntries } = require('./memoStorage');
const { CREATURE_BASE_FRAGMENT_KEYS, evaluateCreature, getCreaturePoolGateMode } = require('./creatures');
const { rand01, BLACKLIST_WEIGHT, getCandidateWeight, resolvePoolPolicy, pickPoolRow, drawWithoutReplacement, scanPriorWindow, combineImpactWeights, poolModeMultiplier, poolCooldownRemaining } = require('./poolKernel');
const { impactSiteKey } = require('./impactBridge');
const { getEffectiveGeo } = require('./effectiveGeo');
const { resolveLocation } = require('./regions');
const { readWorldbookRowTitle } = require('./catalog/worldbookTitleCatalog');

const CREATURE_POOL_GATES = {
  sanctuary: { limit: 0, label: '结界庇护' },
  city: { limit: 0.04, label: '城镇压制' },
  wild: { limit: 0.34, label: '荒野常率' }
};
const CREATURE_RECENT_WEIGHT = 0.15;
const CREATURE_POOL_MODES = new Set(['up', 'normal', 'down']);

const COOLDOWN_TURNS = 5;
function computeEcologyMultiplier(entry, blackboard) {
  const pull=entry?.rule?.companion_pull;
  if(!pull||typeof pull!=='object'||!entry.trophicRole&&!entry.sociality)return 1;
  const targets=Array.isArray(pull.targets)?pull.targets:[];
  const known=new Set(['predator','prey','scavenger','herbivore','carnivore','omnivore','pack','solitary','flock','herd']);
  const target=entry.trophicRole||entry.sociality;
  if(!known.has(target)||!targets.includes(target))return 1;
  const value=Number(pull.multiplier);
  if(!Number.isFinite(value))return 1;
  const multiplier=Math.max(0.5,Math.min(1.5,value));
  const context=blackboard?.ecology||{};
  const axis=pull.signal;
  if (!['habitatSafety', 'habitatIntensity', 'safetyEquilibrium'].includes(axis)) return 1;
  const score=Number(context[axis]);
  if(!Number.isFinite(score))return 1;
  const bounds=Array.isArray(pull.range)?pull.range:[0,100];
  return score>=Number(bounds[0])&&score<=Number(bounds[1])?multiplier:1;
}
function computeCompanionEnvironmentModifier(entry, blackboard) {
  const pull=entry?.rule?.companion_pull;
  if(entry?.rule?.authorityTier!=='apex_sovereign'||!pull||typeof pull!=='object')return null;
  const axis=pull.axis;
  if(!['temperature','moisture','mana','safety','intensity'].includes(axis))return null;
  const offset=Number(pull.offset);
  if(!Number.isFinite(offset))return null;
  const current=Number(blackboard?.base?.environment?.axes?.[axis]??0);
  const value=Math.max(0,Math.min(100,current+Math.max(-20,Math.min(20,offset))));
  return {axes:{[axis]:value}};
}

function creatureSceneKey(snapshot) {
  const view = snapshot?.environment || snapshot;
  const { location, time } = view || {};
  const seed = snapshot?.seed ?? view?.seed;
  if (!location?.regionId || !time?.periodId) return null;
  const day = time.totalDays ?? [time.year, time.month, time.day].join('-');
  return JSON.stringify([seed, location.regionId, location.subRegionId || '', day, time.periodId]);
}

function creatureResidence(history, msgId, turn, sceneKey) {
  const floors = (Array.isArray(history) ? history : []).filter(floor => floor?.msgId != null && Number(floor.msgId) <= Number(msgId));
  const latest = floors.reduce((last, floor) => !last || Number(floor.msgId) > Number(last.msgId) ? floor : last, null);
  if (!sceneKey || !latest) return null;
  const scene = latest.creatureScene;
  if (scene && typeof scene === 'object' && !Array.isArray(scene) && scene.key) return scene.key === sceneKey ? scene : null;
  // Histories from the previous release did not persist a scene record.
  const legacy = floors.filter(floor => floor.creaturePicked?.length && creatureSceneKey(floor.snapshot) === sceneKey)
    .sort((a, b) => Number(b.msgId) - Number(a.msgId))[0];
  if (!legacy || creatureSceneKey(latest.snapshot) !== sceneKey) return null;
  return { key: sceneKey, turn: turn - (Number(msgId) - Number(legacy.msgId)), msgId: Number(legacy.msgId), id: legacy.creaturePicked[0] };
}

function creatureFrequencyMultiplier(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(2, value)) : 1;
}

function creatureFrequencyCap(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, Math.min(3, Math.floor(value))) : fallback;
}

function creatureWildWeights(rows, multi) {
  const ids = new Set(), names = new Set(), families = new Map();
  for (const row of rows) {
    if (!(row.preFamilyWeight > 0)) continue;
    if (multi) {
      const { codexId, name } = row.entry;
      if (ids.has(codexId) || names.has(name)) {
        row.weight = row.preFamilyWeight = 0;
        row.guaranteedEffective = false;
        row.poolBlock = '重复条目';
        continue;
      }
      ids.add(codexId);
      names.add(name);
    }
    if (!row.ecologyFamily) continue;
    const group = families.get(row.ecologyFamily) || [];
    group.push(row);
    families.set(row.ecologyFamily, group);
  }
  for (const group of families.values()) {
    const familyTotalWeight = group.reduce((sum, row) => sum + row.preFamilyWeight, 0);
    const familyMaxWeight = Math.max(...group.map(row => row.preFamilyWeight));
    for (const row of group) {
      row.familyTotalWeight = familyTotalWeight; row.familyMaxWeight = familyMaxWeight;
      row.weight = row.preFamilyWeight * familyMaxWeight / familyTotalWeight;
    }
  }
}

// One scene gate, then up to three weighted sightings without replacement. Only the
// first owns the scene. Family members share a slot, including in the published odds.
function creatureWildBatch(source, cap, chance, firstRoll, rollKey) {
  const groups = new Map();
  const groupOf = row => row.ecologyFamily || row;
  let total = 0;
  for (const row of source) {
    const key = groupOf(row);
    if (!groups.has(key)) groups.set(key, { weight: 0, excluded: 0 });
    groups.get(key).weight += row.weight;
    total += row.weight;
  }
  // After a prefix of picks, every remaining row gets P(prefix) * weight / remainingWeight.
  // Sum the common factors once, subtracting prefixes containing its group: O(n²), not O(n³).
  const takeAll = groups.size <= cap;
  let factor = 1 / total;
  if (!takeAll) for (const first of groups.values()) {
    const second = (first.weight / total) / (total - first.weight);
    factor += second;
    first.excluded += second;
    if (cap < 3) continue;
    for (const next of groups.values()) {
      if (next === first) continue;
      const third = second * next.weight / (total - first.weight - next.weight);
      factor += third;
      first.excluded += third;
      next.excluded += third;
    }
  }
  for (const row of source) {
    const group = groups.get(groupOf(row));
    const share = takeAll ? row.weight / group.weight : row.weight * (factor - group.excluded);
    row.probability = chance * Math.max(0, Math.min(1, share));
  }
  const picked = [];
  let remaining = source;
  while (firstRoll != null && remaining.length && picked.length < cap) {
    const roll = picked.length ? rand01(`${rollKey}:extra:${picked.length}`) : firstRoll;
    const hit = pickPoolRow(remaining, roll, remaining.reduce((sum, row) => sum + row.weight, 0));
    if (!hit) break;
    picked.push(hit.entry);
    remaining = remaining.filter(row => groupOf(row) !== groupOf(hit));
  }
  return picked;
}

function computeCreaturePool(entries, snapshot, { enabled, msgId, turnIndex, history, unlocked, poolModes, mutedIds, unlockedMode, blackboard, impacts = [], audit = false, frequency, nearActive = false } = {}) {
  const cap = creatureFrequencyCap(frequency?.creatureMax, 1);
  const multiplier = creatureFrequencyMultiplier(frequency?.creatureFreqMult);
  const multi = cap > 1;
  const adjusted = cap !== 1 || multiplier !== 1;
  const open = cap > 0 && multiplier > 0 && !(multi && nearActive);
  const normalizedBlackboard=blackboard||{};
  const impactView = snapshot?.environment || snapshot;
  const currentImpactSiteKey = impactSiteKey(impactView?.location || snapshot?.location || snapshot);
  const currentSlot = impactView?.time?.totalSlots ?? snapshot?.time?.totalSlots;
  const index = creatureJournalIndex(entries);
  const canonical = id => index.get(id)?.codexId || id;
  const modes = Object.entries(poolModes || {}).flatMap(([key, mode]) => {
    const id = canonical(key);
    return key !== id && Object.hasOwn(poolModes, id) ? [] : [[id, mode]];
  });
  const boosted = new Set(modes.filter(([, mode]) => mode === 'up').map(([id]) => id));
  const explicit = new Set(modes.filter(([, mode]) => CREATURE_POOL_MODES.has(mode)).map(([id]) => id));
  const { mutedSet, blacklistSet } = resolvePoolPolicy({
    mode: unlockedMode,
    muted: Array.from(mutedIds || [], canonical),
    downweighted: modes.filter(([, mode]) => mode === 'down').map(([id]) => id),
    unlocked: Object.keys(unlocked || {}).map(canonical),
    pinned: explicit
  });
  const recent = new Set(scanPriorWindow(history, msgId, 3).flatMap(item => Array.isArray(item.creaturePicked) ? item.creaturePicked.filter(Boolean).map(canonical) : []));
  const poolGateMode = getCreaturePoolGateMode(snapshot || {});
  const { limit, label } = CREATURE_POOL_GATES[poolGateMode];
  const radarContext = creatureRadarContext(snapshot);
  const rows = entries.map(entry => {
    const assessment = evaluateCreature(entry, snapshot || {});
    const radarReadings = creatureRadarReadings(entry, radarContext, assessment.gates);
    const ecologyMultiplier=computeEcologyMultiplier(entry,normalizedBlackboard);
    const { codexId } = entry;
    const admission = entry.admission || (entry.fields?.['刷新模式'] === '仅图鉴'
      ? poolAdmResolve(entry, { id: 'creature' }) : { poolEligible: true, channel: 'wild_encounter' });
    const isMuted = mutedSet.has(codexId);
    const isRecent = recent.has(codexId);
    const basePoolMode = blacklistSet.has(codexId) ? 'down' : boosted.has(codexId) ? 'up' : 'normal';
    const poolMode = isMuted ? 'mute' : basePoolMode;
    const poolBlock = !enabled ? '生物 Demo 已关闭'
      : !snapshot ? '环境待演算'
        : poolGateMode === 'sanctuary' ? '结界庇护总率 0%'
          : entry.disabled ? '原世界书已停用'
            : isMuted ? '已暂退随机池'
              : ['codex_only', 'companion'].includes(admission.channel) ? '仅图鉴/伴生条目不可进入遭遇池' : '';
    const policyMultiplier = getCandidateWeight(codexId, boosted, blacklistSet);
    const historyMultiplier = isRecent ? CREATURE_RECENT_WEIGHT : 1;
    const poolMultiplier = poolBlock || !admission.poolEligible ? 0 : policyMultiplier * historyMultiplier;
    const matchedImpacts = impacts.filter(row => row?.domain === 'creature' && (row.subkind || 'monster') === 'monster'
      && canonical(row.entryId ?? row.targetName) === codexId
      && (row.siteKey == null || !currentImpactSiteKey || row.siteKey === currentImpactSiteKey)
      && (row.appliesAtSlot == null || currentSlot == null || row.appliesAtSlot === currentSlot));
    const impact = combineImpactWeights(matchedImpacts, { baseWeight: assessment.weight * poolMultiplier, localGatePassed: !poolBlock && assessment.weight > 0 });
    const weight = impact.weight;
    return { ...assessment, radarReadings, entry, weight, preFamilyWeight: weight, ecologyFamily: entry.ecologyFamily || null,
      impactMultiplier: impact.multiplier, guaranteed: impact.guaranteed, guaranteedEffective: open && impact.guaranteedEffective,
      guaranteedSources: matchedImpacts.filter(row => row.guaranteed).map(row => row.sourceId).filter(Boolean),
      ecologyMultiplier, poolBlock, poolMode, basePoolMode, poolMultiplier, policyMultiplier, historyMultiplier };
  });
  creatureWildWeights(rows, multi);
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  const candidates = rows.filter(row => row.weight > 0);
  const guaranteedRows = candidates.filter(row => row.guaranteedEffective && poolGateMode !== 'sanctuary');
  const guaranteedRefs = guaranteedRows.map(row => row.entry.codexId);
  const passCount = candidates.length;
  const allDownweighted = passCount > 0 && candidates.every(row => row.poolMode === 'down');
  const baseChance = allDownweighted ? Math.min(limit, BLACKLIST_WEIGHT) : limit;
  const chance = open && passCount ? Math.min(1, baseChance * multiplier) : 0;
  const guaranteedWeight = guaranteedRows.reduce((sum, row) => sum + row.weight, 0);
  const forced = guaranteedWeight > 0;
  const gateProbability = adjusted && forced ? 1 : chance;
  const poolSummary = { poolGateMode, poolGatePct: Math.round(gateProbability * 100), poolGateLabel: poolGateMode === 'wild' && allDownweighted ? '全池降权' : label, passCount };
  for (const row of rows) {
    Object.assign(row, poolSummary, { totalWeight: total });
    row.poolShare = total > 0 ? row.weight / total : 0;
    // Legacy single-draw DTO keeps the base chance here; its radar already accounts for guarantees.
    row.probability = adjusted && forced ? (row.guaranteedEffective ? row.weight / guaranteedWeight : 0) : chance * row.poolShare;
  }
  const key = creatureSceneKey(snapshot);
  const turn = Number.isFinite(turnIndex) ? turnIndex : Number(msgId) || 0;
  const prior = creatureResidence(history, msgId, turn, key);
  const residence = prior?.id ? { ...prior, id: canonical(prior.id) } : prior;
  const cycle = Math.floor(turn / COOLDOWN_TURNS);
  const locked = residence?.turn != null && turn >= residence.turn && (residence.id
    ? turn - residence.turn <= COOLDOWN_TURNS
    : Math.floor(residence.turn / COOLDOWN_TURNS) === cycle);
  const cooldownActive = Boolean(enabled && locked && residence.id);
  const resident = cooldownActive ? candidates.find(row => row.entry.codexId === residence.id)?.entry || null : null;
  const rollKey = `creature:${key}:${cycle}`;
  const canRoll = chance > 0 && key && !locked;
  const gateRoll = canRoll ? rand01(`${rollKey}:gate`) : null;
  const gatePassed = canRoll && gateRoll < chance;
  const guaranteedRoll = !locked && forced ? rand01(`${rollKey}:guaranteed`) : null;
  const roll = gatePassed ? rand01(`${rollKey}:pick`) : null;
  const drawPool = forced ? guaranteedRows : candidates;
  const firstRoll = forced ? guaranteedRoll : roll;
  const canDraw = adjusted && forced ? !locked : canRoll;
  const selectedEntries = multi && open && drawPool.length
    ? creatureWildBatch(drawPool, cap, gateProbability, firstRoll, rollKey)
    : firstRoll == null ? [] : [pickPoolRow(drawPool, firstRoll, forced ? guaranteedWeight : total).entry];
  const selected = selectedEntries[0] || null;
  for (const row of rows) {
    row.radarProbability = !radarContext ? null : locked ? 0 : forced && !adjusted
      ? (row.guaranteedEffective ? row.weight / guaranteedWeight : 0) : canDraw ? row.probability : 0;
    row.radarProbabilityReason = row.poolBlock || (locked ? '场景冷却，不重抽' : multi && nearActive ? '本轮近观优先' : !open ? '野生遭遇频率或名额为零'
      : forced ? '本轮从必现候选中抽选' : !key ? '场景待确认' : row.weight <= 0 ? '未进入本轮随机池' : null);
  }
  let auditDraw;
  if (audit) {
    const outcome = locked ? 'cooldown' : !canDraw ? 'empty' : selected ? 'picked' : 'miss';
    const reason = locked ? '场景冷却，沿用既有抽签结果（防重抽）' : !canDraw ? '当前场景无可抽候选或池未开放'
      : selected && guaranteedRows.length ? '命中来源[必现]候选' : selected ? '命中候选权重区间' : '随机抽签未中（遭遇门槛）';
    const cooldownRemaining = !locked ? 0 : residence.id ? COOLDOWN_TURNS + 1 - (turn - residence.turn) : (cycle + 1) * COOLDOWN_TURNS - turn;
    auditDraw = { domain: 'creature', channel: 'wild_encounter', outcome, reason, cooldownRemaining,
      gateProbability, gateRoll, roll: adjusted ? firstRoll : roll, picked: selectedEntries.map(entry => entry.codexId),
      candidates: candidates.map(row => ({ id: row.entry.codexId, name: row.entry.name, weight: row.weight,
        probability: canDraw ? row.probability : 0, ...(!canDraw && { probabilityIfUnlocked: row.probability }), picked: selectedEntries.includes(row.entry),
        reason: selectedEntries.includes(row.entry) ? reason : selected ? '权重竞争落选' : reason })) };
  }
  const scene = key && (locked ? residence : canRoll ? { key, turn, msgId: Number(msgId), id: selected?.codexId || null } : { key });
  const selectedEntry=selected;
  const ecologyMultiplier=selectedEntry ? computeEcologyMultiplier(selectedEntry,normalizedBlackboard) : 1;
  const sceneEntry=selectedEntry || resident;
  const environmentModifier=sceneEntry?.rule?.authorityTier==='apex_sovereign' ? computeCompanionEnvironmentModifier(sceneEntry,normalizedBlackboard) : null;
  return { rows, selected, resident, scene, cooldownActive, guaranteedRefs, encounterBand:selected?.encounterBand ?? 0, ecologyMultiplier, environmentModifier, ...poolSummary,
    ...(multi && { selectedEntries }), ...(auditDraw && { auditDraw }) };
}

function creatureCompanionSceneKey(snapshot={}) {
  const view=snapshot?.environment||snapshot, location=view.location||{};
  const landmark=location.landmarkId||location.landmarkName||location.siteName||location.raw||'';
  return [location.regionId||'unknown',location.subRegionId||'',String(landmark).normalize('NFKC').trim().toLowerCase()].join('/');
}
function creatureCompanionCooldown(history,sceneKey,turnIndex,entryKeys){
  const rows=Array.isArray(history)?history:[], turn=Number(turnIndex);
  let remaining = 0;
  for (const floor of rows) {
    const companion = floor?.domains?.creature?.companion;
    if (!companion) continue;
    const age = turn - Number(companion.turnIndex);
    if (!Number.isFinite(age) || age < 0) continue;
    if (companion.sceneKey === sceneKey) remaining = Math.max(remaining, poolCooldownRemaining(5, age));
    if (entryKeys.some(key => (companion.refs || companion.pickedRefs || []).includes(key))) remaining = Math.max(remaining, poolCooldownRemaining(9, age));
  }
  return remaining;
}
function creatureCompanionSite(snapshot) {
  const view = snapshot?.environment || snapshot || {};
  const location = view.location || {}, biomes = location.biomes || [];
  const human = ['city','sanctuary'].includes(view.ecology?.gateMode) || location.isOutdoor === false
    || biomes.some(tag => ['workshop','sanctum','farmland'].includes(tag));
  const raw = location.raw || location.siteName || '';
  const road = /道路|林缘|山道/.test(location.raw || '') || location.siteTags?.includes('road');
  const extreme = !human && (/深海|海沟|熔岩带/.test(location.raw || '') || view.axes?.temperature <= 8);
  const outskirts = GEO_SITE_TERRAIN_PATTERNS.outskirtsSuffix.test(raw.normalize('NFKC').trim());
  return { location, biomes, human, road, extreme, outskirts };
}

function creatureCompanionGates(entry, site, env) {
  const { location, human, road, extreme, outskirts } = site;
  const scope = entry.v2GeoScope;
  const named = Boolean(scope?.places?.length && poolAdmMatchGeo({ ...scope, unrestricted: false, wholeRegionIds: [], subRegionIds: [] }, location));
  const gates = entry.ecologicalProfile && env ? evaluateGates(entry, entry.ecologicalProfile, env) : [];
  const geoMatched = scope ? poolAdmMatchGeo(scope, location) : gates[0]?.ok ?? true;
  const siteFits = !extreme && Boolean(human || road || (outskirts && named));
  const siteDetail = extreme ? '当前是极端环境，不开放伴生轨' : human ? '聚落或庇护场所开放伴生轨'
    : road ? '道路或林缘开放伴生轨' : outskirts && named ? '命中明确记载地点的郊区，按野外伴生率抽选'
      : '此处不属于伴生轨的聚落、道路或记载地点的郊区';
  return { named, geoMatched, siteFits, siteDetail, gates };
}

function creatureRadarContext(snapshot) {
  if (!snapshot || snapshot.awaitingWorldTime) return null;
  const view = snapshot.environment || snapshot.currentRegion?.environment || snapshot;
  const location = view.location || snapshot.location;
  const time = view.time || snapshot.time;
  const local = snapshot.currentSubRegion || snapshot.currentRegion;
  const axes = view.axes || local?.axes || view;
  const ecology = view.ecology || {};
  const hasLocation = Boolean(location?.regionId || location?.raw || location?.siteName);
  const weather = view.base || view.weather || local?.base;
  const hasWeather = Boolean(typeof weather === 'string' ? weather : weather?.kind);
  const hasTemperature = Number.isFinite(axes.effectiveTemp ?? axes.temperature ?? axes.temp);
  const hasMoisture = Number.isFinite(axes.effectiveMoist ?? axes.moisture ?? axes.moist);
  const hasMana = Number.isFinite(axes.effectiveMagic ?? axes.mana ?? axes.magic);
  const hasSite = hasLocation || Boolean(ecology.gateMode);
  if (!hasSite && !time?.periodId && !ecology.effectivePeriod && !hasWeather && !hasTemperature && !hasMoisture && !hasMana
    && !Number.isFinite(ecology.habitatSafety) && !Number.isFinite(ecology.habitatIntensity)) return null;
  // readEnvironment also supplies simulation defaults. Don't present those as observations.
  const env = readEnvironment(snapshot);
  return { env, location, hasLocation, hasSite, hasTemperature, hasMoisture,
    hasWater: typeof ecology.hasWater === 'boolean' || hasLocation,
    hasSize: Boolean(ecology.maxSize) || hasLocation,
    readings: { safety: Number.isFinite(ecology.habitatSafety) || hasLocation && hasWeather,
      mana: hasMana, intensity: Number.isFinite(ecology.habitatIntensity) || hasWeather && hasTemperature && hasMoisture } };
}

function creatureRadarReadings(entry, context, gates, companion) {
  const profile = entry.ecologicalProfile;
  const env = context?.env;
  const axes = Object.fromEntries(['safety', 'mana', 'intensity'].map(key => {
    const range = profile?.preferences?.[key];
    const [min, max] = Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) ? range : [null, null];
    // No preference is different from an explicit unrestricted [0, 100] interval.
    const current = context?.readings[key] && Number.isFinite(env[key]) ? env[key] : null;
    return [key, { current, min, max, ok: current == null || min == null ? null : current >= min && current <= max }];
  }));
  const [geography, size, period, climate] = gates;
  const geographyKnown = context?.hasLocation && (companion || geography);
  const climateKnown = profile && context
    && (!(profile.extremeCold || profile.extremeHeat || !entry.w3 && profile.dryHabitat) || context.hasTemperature)
    && (!(profile.extremeCold || !entry.w3 && (profile.aquatic || profile.dryHabitat)) || context.hasMoisture)
    && (!(profile.deepWater || !entry.w3 && (profile.marine || profile.aquatic)) || context.hasWater);
  const siteOk = companion && context?.hasSite ? companion.siteFits : null;
  const climateOk = climateKnown && climate ? climate.ok : null;
  const siteClimateOk = siteOk === false || climateOk === false ? false
    : climateOk === true && (!companion || siteOk === true) ? true : null;
  const sizeOk = context?.hasSize && size ? size.ok : null;
  const periodKnown = Object.hasOwn(PERIOD_LABELS, env?.timePeriod ?? env?.period);
  const periodOk = periodKnown && period && (env.season || !profile.dormantSeasons.length || period.ok === false) ? period.ok : null;
  const gateViews = [
    { id: 'geography', label: '地理', ok: geographyKnown ? companion?.geoMatched ?? geography.ok : null,
      detail: !geographyKnown ? null : !companion ? geography.reason : companion.geoMatched
        ? (companion.named ? '命中世界书明确记载的地点' : '当前地点在世界书记载的分布范围内') : '当前地点不在世界书记载的分布范围内' },
    { id: 'site', label: '站点／生境', ok: siteClimateOk,
      detail: [siteOk !== null && companion.siteDetail, climateOk !== null && climate.reason].filter(Boolean).join('；') || null },
    { id: 'size', label: '体型空间', ok: sizeOk, detail: sizeOk === null ? null : size.reason },
    { id: 'period', label: '时段休眠', ok: periodOk, detail: periodOk === null ? null : period.reason }
  ];
  const location = context?.location;
  const regionName = location?.raw || location?.siteName || location?.landmark?.name || env?.region?.name || null;
  return { axes, gates: gateViews, regionName };
}

const CREATURE_COMPANION_RADAR_REASONS = {
  disabled: '伴生轨关闭、无名额或条目停用', occupied: '本轮已由其他披露轨占用',
  site: '站点未放行', geography: '地理未匹配', physical: '生态门控未放行', muted: '已暂退伴生轨',
  cooldown: '伴生冷却', zero_weight: '权重为零'
};

function buildCreatureRadarView(entry, { snapshot, authoredGeo, poolSource, row } = {}) {
  const companion = poolSource === 'companion';
  const context = row?.radarReadings ? null : creatureRadarContext(snapshot);
  const env = context?.env;
  const profile = entry.ecologicalProfile;
  const assessment = companion && context ? creatureCompanionGates(entry, creatureCompanionSite(snapshot), env) : null;
  const gates = assessment?.gates ?? (env && profile ? evaluateGates(entry, profile, env) : []);
  const readings = row?.radarReadings ?? creatureRadarReadings(entry, context, gates, assessment);
  const places = [...new Set(['places', 'subRegions', 'regions', 'macroScopes'].flatMap(key => authoredGeo?.[key] || []))];
  const tips = places.length ? [`记载分布：${places.join('、')}。`] : [];
  const authoredPeriods = entry.rule?.periodSpec?.allowedPeriods?.map(period => PERIOD_LABELS[period]).filter(Boolean);
  if (authoredPeriods?.length) tips.push(`在记载时段寻找：${authoredPeriods.join('、')}。`);
  else if (profile?.schedule === 'night' || profile?.schedule === 'day') tips.push(profile.schedule === 'night'
    ? '优先在夜间寻找，避开白昼。' : '优先在白天寻找，避开夜间。');
  else {
    const periods = (profile?.activePeriods || []).map(period => PERIOD_LABELS[period]).filter(Boolean);
    if (periods.length) tips.push(`优先在${periods.join('或')}寻找。`);
  }
  if (profile?.dormantSeasons?.length) tips.push(`避开${profile.dormantSeasons.join('、')}季休眠期。`);
  if (companion) tips.push(places.length ? '可在记载范围内的聚落或道路寻找；郊区须命中明确记载的地点。' : '优先在聚落、庇护场所或道路寻找。');
  if (readings.gates.find(gate => gate.id === 'size')?.ok === false) tips.push('尝试空间更开阔的地点。');
  if (!companion && readings.gates.find(gate => gate.id === 'site')?.ok === false) tips.push('寻找满足当前气候及水域门控的地点。');
  if (poolSource === 'codex_only') tips.push('此档案不参与随机刷新。');
  const probability = poolSource === 'codex_only' ? null : companion ? row?.radarProbabilityKnown === false ? null : row?.probability
    : row && (Object.hasOwn(row, 'radarProbability') ? row.radarProbability : row.probability);
  const reason = companion ? CREATURE_COMPANION_RADAR_REASONS[row?.reason] : row?.radarProbabilityReason;
  const failedGates = readings.gates.filter(gate => gate.ok === false).map(gate => gate.detail).filter(Boolean);
  const trackLabel = companion ? '伴生轨' : '遭遇轨';
  const formatPct = value => Number((value * 100).toFixed(2)) || (value > 0 ? (value * 100).toPrecision(2) : 0);
  const formula = poolSource === 'codex_only' ? 'P = —（仅图鉴，不随机刷新）'
    : !Number.isFinite(probability) ? `P = —（${trackLabel} · 本轮未评估概率）`
      : `P = ${formatPct(probability)}%（${[trackLabel, ...(probability === 0 ? failedGates : []), reason].filter(Boolean).join(' · ')}）`;
  return { ...readings, regionName: places[0] || readings.regionName, tips, formula };
}

function evaluateCompanionRail({entries=[],snapshot={},history=[],msgId,turnIndex,config={},frequency,policy={},enabled=true,occupied,roll=key=>rand01(key),audit=false}={}){
  const multiplier = creatureFrequencyMultiplier(frequency?.creatureFreqMult);
  const view=snapshot?.environment||snapshot;
  const sceneKey=creatureCompanionSceneKey(snapshot), turnValue=Number.isFinite(turnIndex)?turnIndex:Number(msgId)||0;
  const cap=Math.max(0,Math.min(3,Number.isInteger(config.companionMaxPerTurn)?config.companionMaxPerTurn:2));
  const site = creatureCompanionSite(snapshot);
  const { human, road, outskirts, biomes } = site;
  const radarContext = creatureRadarContext(snapshot);
  const env = radarContext?.env ?? readEnvironment(snapshot || {});
  const rows=entries.filter(e=>e&&e.admission?.channel==='companion').map(entry=>{
    const ref=entry.codexId||entry.w3Id||entry.id||entry.name;
    const keys = [ref, ...entryLegacyKeys(entry)];
    const mode = keys.map(key => policy.modes?.[key]).find(Boolean);
    const assessment = creatureCompanionGates(entry, site, env);
    const { named, geoMatched, siteFits, gates } = assessment;
    const locationFactor=geoMatched?(named?2.5:1):0;
    const blocked = entry.disabled || !enabled || !cap || !multiplier ? 'disabled'
      : entry.xsmRuleError || entry.admission.reason === 'xsm_rule_error' ? 'xsm_rule_error'
      : entry.admission.poolEligible === false ? (entry.admission.reason || 'admission') : occupied?.has(entry) ? 'occupied'
      : !siteFits ? 'site' : !geoMatched ? 'geography'
      : gates.slice(1).some(gate => !gate.ok) ? 'physical' : keys.some(key => policy.mutedIds?.includes(key)) || mode === 'mute' ? 'muted' : null;
    const cooldownRemaining = blocked ? 0 : creatureCompanionCooldown(history, sceneKey, turnValue, keys);
    const rarity=resolveEcologyRarityWeight(entry);
    const reason = blocked || (cooldownRemaining > 0 ? 'cooldown' : rarity <= 0 ? 'zero_weight' : null);
    const policyFactor = poolModeMultiplier(mode);
    return {ref,entry,named,eligible:!reason,reason,probability:0,
      radarReadings: creatureRadarReadings(entry, radarContext, gates, assessment), radarProbabilityKnown: Boolean(radarContext?.hasSite),
      ...(audit && cooldownRemaining > 0 && { cooldownRemaining }),
      weight:reason?0:rarity*(human?2:1)*locationFactor*biomeLexAffinity(entry.biomeIds,biomes)*policyFactor};
  });
  const eligible=rows.filter(row=>row.eligible);
  const onSite=eligible.some(row=>row.named);
  const p1 = human ? (onSite ? .24 : .16) : (road || outskirts && onSite) ? .05 : 0;
  const p2=p1*(human?(onSite?.60:.45):0);
  const chances = [p1, p2, p2 * .30].slice(0, cap).map(rate => Math.min(1, rate * multiplier));
  const marginal=(remaining,depth,pathChance)=>{
    const total=remaining.reduce((sum,row)=>sum+row.weight,0);
    const gate=chances[depth];
    if(!gate||!total)return;
    remaining.forEach((row,index)=>{
      const chance=pathChance*gate*row.weight/total;
      row.probability+=chance;
      if(chances[depth+1])marginal(remaining.filter((_,i)=>i!==index),depth+1,chance);
    });
  };
  marginal(eligible,0,1);
  const picked = [];
  const remaining = [...eligible];
  const draws = audit ? [] : null;
  const recordDraw = (draw, chance, gateRoll, pickRoll, hit, total, outcome, reason) => {
    draws?.push({ domain: 'companion', channel: 'companion_rail', draw, outcome, reason, gateProbability: chance,
      gateRoll, roll: pickRoll, picked: hit ? [hit.ref] : [],
      candidates: remaining.map(row => ({ id: row.ref, name: row.entry.name, weight: row.weight,
        probability: total > 0 ? chance * row.weight / total : 0, picked: row === hit,
        reason: hit && row !== hit ? '权重竞争落选' : reason })) });
  };
  for (const [draw, chance] of chances.entries()) {
    const salt = `${view.seed || snapshot.seed || 'astaria-default'}|companion|${sceneKey}|${turnValue}|${draw}`;
    if (!remaining.length) { if (draws) recordDraw(draw + 1, chance, null, null, null, 0, 'empty', '候选已抽尽（不放回）'); break; }
    const gateRoll = roll(`${salt}|gate`);
    const passed = gateRoll < chance;
    const pickRoll = passed ? roll(`${salt}|pick`) : null;
    const total = passed || draws ? remaining.reduce((sum, item) => sum + item.weight, 0) : 0;
    const drawResult = passed ? drawWithoutReplacement(remaining, 1, () => pickRoll) : { draws: [] };
    const row = drawResult.draws[0] || null;
    if (draws) recordDraw(draw + 1, chance, gateRoll, pickRoll, row, total, row ? 'picked' : 'miss',
      row ? '命中候选权重区间，后续不放回' : '随机抽签未中（伴生门槛）');
    if (!row) break;
    picked.push(row);
    remaining.splice(remaining.indexOf(row), 1);
  }
  if (draws && picked.length === cap && (remaining.length || cap === 0)) {
    recordDraw(cap + 1, 0, null, null, null, 0, 'cap', '达到同轮伴生抽选名额上限');
  }
  const poolCandidates = audit ? eligible.map(row => {
    const outcome = [...draws].reverse().find(draw => draw.candidates.some(candidate => candidate.id === row.ref));
    const candidate = outcome?.candidates.find(candidate => candidate.id === row.ref);
    return { domain: 'companion', channel: 'companion_rail', id: row.ref, name: row.entry.name, weight: row.weight,
      probability: row.probability, probabilityBasis: 'any_draw', picked: picked.includes(row), reason: candidate?.reason || '本轮未开放抽选' };
  }) : null;
  return { rows, pickedRefs: picked.map(row => row.ref), sceneKey, turnIndex: turnValue, template: picked.map(row => row.entry),
    ...(audit && { auditDraws: draws, auditCandidates: poolCandidates }) };
}

const CREATURE_ECOLOGY_DYNAMIC_SLICES = CREATURE_WILD_SIGHTING_SLICES.map((slice, index) => ({
  ...slice,
  cues: [
    /进食|汲能|食物|吞噬|取食/, /饮水|沐浴|调温|水源/, /休憩|浅眠|休息|伪装|蛰伏/,
    /潜猎|警觉|放哨|捕食|伏击/, /受伤|带伤|裂|躁动|疼痛/, /饱食|猎物|拖|归巢/,
    /独处|嬉戏|磨爪|藏宝|玩耍/, /呼应|争斗|对峙|领地/, /跨物种|互动|惊扰/,
    /筑巢|护崽|求偶|幼体/, /蜕皮|换羽|析晶|遗蜕/, /天象|避险|风暴|雨|雪|雷/,
    /巡领|标记|遗痕|足迹/, /窥伺|人迹|文明|村落|道路/
  ][index]
}));
function creatureRumorLocation(snapshot, regionId, subRegionId) {
  const source = snapshot.environment?.location || snapshot.location || {};
  const region = snapshot.currentRegion;
  const sub = snapshot.currentSubRegion;
  const location = typeof source === 'string' ? { raw: source } : source;
  return { ...location, regionId: regionId ?? (location.regionId || sub?.regionId || region?.regionId || region?.id || ''),
    subRegionId: subRegionId ?? (location.subRegionId || sub?.subRegionId || sub?.id || ''),
    raw: location.raw || location.siteName || location.landmark?.name || location.name || location.label || snapshot.place || '' };
}

function creatureRumorGeography(entry, site, geo, commission) {
  const { regionId, subRegionId, raw } = site;
  if (!regionId && !subRegionId) return { local: true, tag: '本地' };
  const geoEntry = entry.geography || {};
  let scope = entry.v2GeoScope || entry.geoScope;
  const authored = entry.authoredGeo || scope?.authoredGeo;
  const authoredSubs = authored?.subRegionIds?.length ? authored.subRegionIds : authored?.subRegions;
  if (commission && !scope?.subRegionIds?.length && !scope?.places?.length && authoredSubs?.length) {
    const parsed = poolAdmParseGeo({ 出现子区: authoredSubs, '出现城市/区域': authored.places }, geo);
    scope = { ...scope, subRegionIds: parsed.subRegionIds, places: parsed.places };
  }
  const authoredPlaces = entry.authoredGeo?.places || scope?.authoredGeo?.places || [];
  const landmarks = entry.habitatLandmarks || [];
  const regionName = geo.regionById?.[regionId]?.name || geo.regions?.find?.(item => item.id === regionId)?.name;
  const subRegionName = geo.subRegionById?.[subRegionId]?.name;
  const legalPlace = name => name && ![raw, site.siteName, site.landmark?.name, site.name, site.label, regionName, subRegionName]
    .some(label => label && (label === name || label.includes(name) || name.includes(label)));
  const localPlaces = (scope?.places || []).filter(place => place.parents?.some(parent => parent.regionId === regionId && parent.subRegionId === subRegionId));
  const localName = [...localPlaces.map(place => place.term),
    ...landmarks.filter(place => place.regionId === regionId && place.subRegionId === subRegionId).map(place => place.name),
    ...(!scope?.places?.length ? authoredPlaces : [])].find(legalPlace);
  const legacyLocal = scope ? scope.restricted === false && geoEntry.regionIds?.includes(regionId) :
    geoEntry.subRegionIds?.includes(subRegionId) || (!geoEntry.subRegionIds?.length && geoEntry.regionIds?.includes(regionId))
    || landmarks.some(place => place.regionId === regionId && place.subRegionId === subRegionId);
  if (scope?.excludedRegionIds?.includes(regionId) || scope?.excludedSubRegionIds?.includes(subRegionId)
      || scope?.excludedPlaces?.some(place => place && (raw === place || site.landmarkTerms?.includes(place)))) return null;
  const atPlace = place => ({ ...site, raw: place.term, siteName: place.term, landmark: undefined, landmarkTerms: [] });
  if ((scope && poolAdmMatchGeo(scope, site)) || legacyLocal
      || localPlaces.some(place => poolAdmMatchGeo(scope, atPlace(place)))) return { local: true, tag: localName ? `${localName}附近` : '本地' };
  // Keep dual-scope residents local. A commission never falls back to a landmark or ordinary neighbor.
  if (commission) {
    if (scope?.places?.length || scope?.authoredGeo?.places?.length || entry.authoredGeo?.places?.length) return null;
    const ids = scope?.subRegionIds || geoEntry.subRegionIds || [];
    const id = ids.find(sub => commission.wildSubRegionIds.includes(sub) && geo.subRegionById[sub]?.regionId === regionId
      && geo.subRegionById[sub].name && poolAdmMatchGeo(scope, { regionId, subRegionId: sub }));
    return id ? { local: false, tag: `城外·${geo.subRegionById[id].name}` } : null;
  }
  const neighbors = [...new Set([...(scope?.subRegionIds || geoEntry.subRegionIds || []),
    ...(scope?.places || []).flatMap(place => (place.parents || []).filter(parent => parent.regionId === regionId).map(parent => parent.subRegionId)),
    ...landmarks.filter(place => place.regionId === regionId).map(place => place.subRegionId)])];
  const nearby = neighbors.find(id => {
    if (!regionId || !id || id === subRegionId || scope?.excludedSubRegionIds?.includes(id)) return false;
    const parent = geo.subRegionById[id]?.regionId;
    if (parent ? parent !== regionId : !(scope?.regionIds || geoEntry.regionIds || []).includes(regionId)) return false;
    const neighbor = { regionId, subRegionId: id };
    return !scope || poolAdmMatchGeo(scope, neighbor) || (scope.places || []).some(place => poolAdmMatchGeo(scope, { ...neighbor, raw: place.term }));
  });
  if (nearby) return { local: false, tag: `邻近·${geo.subRegionById[nearby]?.name || nearby}` };
  return null;
}


function computeRegionalRumorPool({ entries = [], selected = [], monsterEntries = [], snapshot = {}, worldSeed, regionId, subRegionId, contextText = '', poolModes = {}, mutedIds = [], publicMaterials = () => [], questAssistant = false, frequency, adjustWeight } = {}) {
  const cap = creatureFrequencyCap(frequency?.rumorMax, 3);
  const multiplier = creatureFrequencyMultiplier(frequency?.rumorFreqMult);
  if (!cap || !multiplier) return [];
  const view = snapshot.environment || snapshot;
  const location = creatureRumorLocation(snapshot, regionId, subRegionId);
  const time = view.time || snapshot.time || {};
  const commission = (questAssistant || CREATURE_COMMISSION_CONTEXT.test(contextText)) && GEO_COMMISSION_RANGES.find(range =>
    range.regionId === location.regionId && range.subRegionId === location.subRegionId);
  const rotation = Math.floor((Number(time.totalDays ?? snapshot.totalDays) || 0) / 2);
  const seed = String(worldSeed ?? snapshot.seed ?? view.seed ?? '') + '|regional-ecology|' + location.regionId + '|' + location.subRegionId + '|' + rotation;
  const settled = ['city', 'sanctuary'].includes(getCreaturePoolGateMode({ ...snapshot, environment: { ...view, location } })) || creatureCompanionSite(snapshot).human;
  // Thin whole lists below 1x. Above 1x expand within the cap, on the same two-day rotation.
  if (multiplier < 1 && rand01(`${seed}|frequency`) >= multiplier) return [];
  const base = questAssistant || creatureBroadRumorContext(contextText) ? 3 : settled ? 2 : 1;
  const target = Math.min(cap, multiplier > 1 ? Math.floor(base * multiplier + rand01(`${seed}|extra`)) : base);
  const aliases = entry => entry ? [entry.codexId, ...entryLegacyKeys(entry)].filter(Boolean) : [];
  const blocked = new Set([...selected, ...monsterEntries].flatMap(item => typeof item === 'object' ? aliases(item?.entry || item) : [String(item)]));
  const muted = new Set(mutedIds.map(String));
  const geo = getEffectiveGeo();
  const season = SEASON_NAMES[time.seasonIndex] || '';
  const rows = [];
  const families = new Set();
  const creatures = entries.flatMap(entry => {
    const ids = aliases(entry);
    if (!entry?.name || entry.disabled || entry.geoDenied || entry.xsmRuleError || entry.admission?.reason === 'xsm_rule_error' || ['事件总纲', '传说级'].includes(entry.category) || Number(entry.tier) >= 6 || ids.some(id => blocked.has(id) || muted.has(id) || poolModes[id] === 'mute') || (season && entry.ecologicalProfile?.dormantSeasons?.some(value => String(value).includes(season)))) return [];
    const body = entry.admission?.channel === 'companion' ? 'companion' : resolveCreaturePhysiologyBody(entry);
    if (body === 'elemental' && (entry.v2GeoScope?.unrestricted || /无害|全大陆|大陆各地/.test(entry.habitat || '')) && Number(entry.tier || 1) <= 2) return [];
    if ((commission || questAssistant) && body === 'companion') return [];
    const place = creatureRumorGeography(entry, location, geo, commission);
    if (!place || (body === 'companion' && (!settled || !place.local))) return [];
    return [{ entry, kind: body === 'companion' ? 'companion' : 'monster', key: ids[0], body, weight: resolveEcologyRarityWeight(entry) * poolModeMultiplier(ids.map(id => poolModes[id]).find(Boolean)), local: place.local, locationTag: body === 'companion' ? '当地伴生' : place.tag }];
  });
  const draw = (items, limit, salt) => {
    while (rows.length < limit) {
      const eligible = items.filter(row => !rows.some(hit => hit.key === row.key || hit.entry.name === row.entry.name)
        && (!row.entry.ecologyFamily || !families.has(row.entry.ecologyFamily)));
      const weighted = adjustWeight ? eligible.map(row => ({ ...row, weight: adjustWeight(row) })) : eligible;
      const [hit] = drawWithoutReplacement(weighted, 1, () => rand01(`${seed}|${salt}|${rows.length}`)).draws;
      if (!hit) break;
      rows.push(hit);
      if (hit.entry.ecologyFamily) families.add(hit.entry.ecologyFamily);
    }
  };
  if (commission) draw(creatures, target, 'creatures');
  else {
    draw(creatures.filter(row => row.local && row.kind === 'monster'), target, 'creatures');
    if (settled && rows.length < target) draw(creatures.filter(row => row.kind === 'companion'), rows.length + 1, 'companion');
    draw(creatures.filter(row => !row.local), target, 'nearby');
  }
  return rows.map(row => ({ ...row, appearance: ecologyPublicFeature(row.entry, { compact: questAssistant }), publicMaterials: publicMaterials(row.entry) }));
}

const CREATURE_COMMISSION_CONTEXT = /委托|悬赏|公告栏|布告栏|公会|行会|告示板|任务/;
const CREATURE_PRIVATE_QUIET_LOC_RE = /(?:^|[-·/\s>＞])(?:卧室|主卧|次卧|客房|套房|浴室|书房|寝室|私室|闺房|自宅|私宅|向日葵之居|图书馆之梦|虚空回廊|纯白庭院|黄金摇篮|荒废神国|神国)$/u;
const CREATURE_SETTLEMENT_LEAF_RE = /(?:城|都|京|镇|村|港|堡|关|渡|寨|前哨站|哨站|据点|城区|街区|商业街|步行街|街道|广场|集市|市集|商会|公会|行会|冒险者协会|市政厅|教堂|圣堂|修道院|神殿|学院|书院|酒馆|旅馆|客栈|驿站)$/u;
const CREATURE_SETTLEMENT_ENTITY_RE = /(?:城|都|京|镇|村|港|堡|关|渡|寨|前哨站|哨站|据点)$/u;
const CREATURE_GENERIC_FACILITY_RE = /^(?:[东西南北]城(?:区)?|外城|内城|老城|新城|上城|下城|城内|镇内|城区|街区|商业街|步行街|街道|广场|中央广场|钟楼广场|喷泉广场|集市|市集|商会|公会|行会|冒险者公会|冒险者协会|市政厅|教堂|圣堂|修道院|神殿|学院|书院|酒馆|旅馆|客栈|驿站)$/u;
const CREATURE_WILD_ROAD_OR_FARM_RE = /(?:官道|大道|商道|驿道|军道|山道|林道|古道|荒道|野道|农庄|牧场|猎场|林场|矿坑|荒野|旷野|深沼|古战场|海面|甲板|商船|破冰船|战船|海船|船上)$/u;

function creatureBroadRumorContext(text) {
  return CREATURE_COMMISSION_CONTEXT.test(text) || /新闻|酒馆|酒桌|闲谈|采集|采药|药草|风闻/.test(text);
}

function isQuestAssistantProtocolEntry(item) {
  if (!item || typeof item !== 'object' || item.disable === true || item.disabled === true || item.enabled === false) return false;
  const content = String(item.content || '');
  if (content.includes('任务情报板变量更新协议')) return true;
  const title = readWorldbookRowTitle(item);
  return /^(?:\[[^\[\]\r\n]+\][^\S\r\n]*)*?\[mvu_plot\]\s*任务助手/iu.test(title) && /任务情报板/.test(content);
}

function resolveQuestAssistantLastConsumedSig(history, msgId, { isCompletedAssistant = false } = {}) {
  const rows = Array.isArray(history) ? history : [];
  if (!rows.length) return '';
  const floor = Number.isSafeInteger(msgId) ? msgId : Infinity;
  if (isCompletedAssistant && Number.isSafeInteger(msgId)) {
    const sameGenerated = rows.find(row => row && Number(row.msgId) === msgId && row.generated === true);
    if (sameGenerated?.domains?.creature?.questAssistant !== undefined) {
      return String(sameGenerated.domains.creature.questAssistant.consumedSig || '');
    }
    const prior = rows
      .filter(row => row && Number.isSafeInteger(Number(row.msgId)) && Number(row.msgId) < floor)
      .sort((a, b) => Number(a.msgId) - Number(b.msgId))
      .at(-1);
    const prevQa = prior?.domains?.creature?.questAssistant;
    return String(prevQa?.stagedSig || prevQa?.consumedSig || '');
  }
  const prevGen = rows
    .filter(row => row && row.generated === true && Number.isSafeInteger(Number(row.msgId)) && Number(row.msgId) < floor)
    .sort((a, b) => Number(a.msgId) - Number(b.msgId))
    .at(-1);
  return String(prevGen?.domains?.creature?.questAssistant?.consumedSig || '');
}

function extractSettlementEntityFromPath(rawPath, macroNamesSet, localNames = []) {
  const segs = String(rawPath || '').split(/[-－—·>＞/／,，、;；\s]+/).map(s => s.trim()).filter(Boolean);
  for (let i = segs.length - 1; i >= 0; i--) {
    const seg = segs[i];
    if (macroNamesSet.has(seg) || CREATURE_GENERIC_FACILITY_RE.test(seg) || GEO_SITE_TERRAIN_PATTERNS.outdoorsSuffix.test(seg)) continue;
    if (CREATURE_SETTLEMENT_ENTITY_RE.test(seg) || localNames.includes(seg)) return seg;
  }
  return '';
}

function computeQuestAssistantCommissionState({ statData, snapshot, questAssistantWorldbook = false, msgId = null, lastInjectedSignature = null } = {}) {
  const idle = { active: false, rawActive: false, throttled: false, mode: 'none', signature: '', openCount: 0, placeKey: '' };
  try {
    if (!statData || typeof statData !== 'object') return idle;
    const loc = creatureRumorLocation(snapshot || {});
    const rawLoc = String(loc.raw || statData?.['世界']?.['地点'] || '').trim();
    if (!rawLoc && !loc.regionId && !loc.subRegionId) return idle;
    if (rawLoc && CREATURE_PRIVATE_QUIET_LOC_RE.test(rawLoc)) return idle;

    const geo = getEffectiveGeo();
    const reg = geo.regionById?.[loc.regionId];
    const sub = geo.subRegionById?.[loc.subRegionId];
    const macroNames = new Set([reg?.name, reg?.shortName, ...(reg?.adminRegions || [])].map(v => String(v || '').trim()).filter(Boolean));
    const curSettlement = extractSettlementEntityFromPath(rawLoc, macroNames);
    const placeKey = [loc.subRegionId || loc.regionId || '', curSettlement || sub?.name || rawLoc].filter(Boolean).join(':');
    const prevSig = typeof lastInjectedSignature === 'string' ? lastInjectedSignature : '';

    const ev = statData['事件'];
    const hasEv = Boolean(ev && typeof ev === 'object' && !Array.isArray(ev));
    const qb = hasEv && ev['任务情报板'] && typeof ev['任务情报板'] === 'object' && !Array.isArray(ev['任务情报板'])
      ? ev['任务情报板']
      : null;
    const rescan = qb && qb['待重扫'] && typeof qb['待重扫'] === 'object' && !Array.isArray(qb['待重扫'])
      ? qb['待重扫']
      : null;
    if (rescan && Object.keys(rescan).length > 0) {
      const signature = `rescan|${placeKey}|${JSON.stringify(rescan)}`;
      const throttled = Boolean(prevSig && prevSig === signature);
      return { active: !throttled, rawActive: true, throttled, mode: 'rescan', signature, openCount: 0, placeKey };
    }
    if (hasEv && ev['开启'] === true && ev['结束'] !== true) return idle;
    if (loc.isolatedSky === true) return idle;

    const view = snapshot?.environment || snapshot || {};
    const leafSeg = rawLoc.split(/[-－—·>＞/／,，、;；\s]+/).filter(Boolean).at(-1) || '';
    if (leafSeg && (GEO_SITE_TERRAIN_PATTERNS.outdoorsSuffix.test(leafSeg) || CREATURE_WILD_ROAD_OR_FARM_RE.test(leafSeg))) {
      return idle;
    }
    const gateMode = getCreaturePoolGateMode({ ...(snapshot || {}), environment: { ...view, location: loc } });
    const settled = ['city', 'sanctuary'].includes(gateMode) || CREATURE_SETTLEMENT_LEAF_RE.test(leafSeg);
    if (!settled) return idle;

    if (!qb) {
      if (!questAssistantWorldbook) return idle;
      const signature = `init|${placeKey}|no_qb`;
      const throttled = Boolean(prevSig && prevSig === signature);
      return { active: !throttled, rawActive: true, throttled, mode: 'init', signature, openCount: 0, placeKey };
    }

    const rawListProp = qb['列表'];
    const rawItems = Array.isArray(rawListProp)
      ? rawListProp
      : (rawListProp && typeof rawListProp === 'object' ? Object.values(rawListProp) : []);
    const validItems = rawItems.filter(it => it && typeof it === 'object' && !Array.isArray(it) && String(it['标题'] ?? '').trim());
    if (validItems.length === 0) {
      const signature = `init|${placeKey}|empty`;
      const throttled = Boolean(prevSig && prevSig === signature);
      return { active: !throttled, rawActive: true, throttled, mode: 'init', signature, openCount: 0, placeKey };
    }

    const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
    const boardRegion = String(qb['区域'] || qb['区域键'] || '').trim();
    if (boardRegion) {
      const boardLoc = resolveLocation(boardRegion);
      const boardReg = geo.regionById?.[boardLoc?.regionId];
      const boardMacroNames = new Set([...macroNames, boardReg?.name, boardReg?.shortName, ...(boardReg?.adminRegions || [])]
        .map(v => String(v || '').trim()).filter(Boolean));
      const boardSettlement = extractSettlementEntityFromPath(boardRegion, boardMacroNames);
      const curExplicitSub = loc.explicitSubRegionId || loc.subRegionId || '';
      const boardExplicitSub = boardLoc?.explicitSubRegionId || '';
      let samePlace;
      if (curExplicitSub && boardExplicitSub && curExplicitSub !== boardExplicitSub) {
        samePlace = false;
      } else if (curSettlement && boardSettlement) {
        const nc = norm(curSettlement), nbSettle = norm(boardSettlement);
        samePlace = nc === nbSettle || nc.includes(nbSettle) || nbSettle.includes(nc);
      } else if (curExplicitSub && boardExplicitSub && curExplicitSub === boardExplicitSub) {
        samePlace = true;
      } else {
        const hasSubPrecision = Boolean(loc.subRegionId || sub?.name || curSettlement);
        const stripSegs = text => String(text || '').split(/[-－—·>＞/／,，、;；\s]+/)
          .map(s => s.trim())
          .filter(s => s && !boardMacroNames.has(s) && !CREATURE_GENERIC_FACILITY_RE.test(s));
        const boardCore = hasSubPrecision ? (stripSegs(boardRegion).join('·') || boardRegion) : boardRegion;
        const nb = norm(boardCore);
        const specificLeaf = leafSeg && !macroNames.has(leafSeg) && !CREATURE_GENERIC_FACILITY_RE.test(leafSeg) ? leafSeg : '';
        const placeTokens = (hasSubPrecision
          ? [sub?.name, sub?.shortName, loc.subRegionId, curSettlement, specificLeaf]
          : [rawLoc, reg?.name, reg?.shortName, loc.regionId]
        ).map(v => String(v || '').trim()).filter(Boolean);
        samePlace = !placeTokens.length || placeTokens.some(tok => {
          const nt = norm(tok);
          return Boolean(nt && nb && (nt === nb || nt.includes(nb) || nb.includes(nt)));
        });
      }
      if (!samePlace) {
        const signature = `relocate|${placeKey}|from:${norm(boardRegion)}`;
        const throttled = Boolean(prevSig && prevSig === signature);
        return { active: !throttled, rawActive: true, throttled, mode: 'relocate', signature, openCount: 0, placeKey };
      }
    }

    const director = qb['导演状态'] && typeof qb['导演状态'] === 'object' && !Array.isArray(qb['导演状态']) ? qb['导演状态'] : null;
    const interludeUntil = director ? Number(director['间章至消息数']) : NaN;
    const interludeActive = Boolean(
      (director && director['间章'] === true)
      || (director && Number(director['间章剩余']) > 0)
      || (Number.isFinite(interludeUntil) && interludeUntil > 0 && Number.isSafeInteger(msgId) && msgId >= 0 && msgId < Math.floor(interludeUntil))
    );
    if (interludeActive) return idle;

    const formalRoot = statData['任务列表'];
    const formalKeys = formalRoot && typeof formalRoot === 'object' && !Array.isArray(formalRoot)
      ? new Set(Object.keys(formalRoot).map(k => String(k || '').trim()).filter(Boolean))
      : new Set();
    const allTitles = validItems.map(it => String(it['标题'] ?? '').trim()).filter(Boolean);
    const openTitles = allTitles.filter(t => !formalKeys.has(t));
    const openCount = openTitles.length;
    if (openCount >= 3) return { ...idle, openCount, placeKey };

    const signature = `refill|${placeKey}|open:${openCount}|${openTitles.join(',')}|all:${allTitles.join(',')}`;
    const throttled = Boolean(prevSig && prevSig === signature);
    return { active: !throttled, rawActive: true, throttled, mode: 'refill', signature, openCount, placeKey };
  } catch {
    return idle;
  }
}

function detectQuestAssistantCommissionTurn(opts = {}) {
  return computeQuestAssistantCommissionState(opts).active;
}

function creaturePublicSummary(entry, feature, materials = []) {
  const tier = entry.subkind === 'plant' ? entry.grade || entry.fields?.['品质与层级'] || '品质未明' : `Tier ${entry.tier ?? '未明'}`;
  return `${tier}；${feature || ecologyPublicFeature(entry)}${materials.length ? `；关联材料：${materials.join('、')}` : ''}`;
}

function buildRegionalRumorPrompt(rows = [], { regionId = '', subRegionId = '', location = '', weather = '', period = '', questAssistant = false } = {}) {
  if (!rows.length) return '';
  const place = location || subRegionId || regionId || '当地周边';
  const context = [weather && '天气=' + weather, period && '时段=' + period].filter(Boolean).join('，');
  const lines = rows.map(row => {
    const entry = row.entry || {};
    const tier = entry.domain === 'material'
      ? `材料·${entry.grade || entry.fields?.['品质与层级'] || '品质未明'}`
      : entry.subkind === 'plant'
        ? (entry.grade || entry.fields?.['品质与层级'] || '品质未明')
        : `Tier ${entry.tier ?? '未明'}`;
    const feature = row.appearance || ecologyPublicFeature(entry);
    const mats = Array.isArray(row.publicMaterials) && row.publicMaterials.length
      ? `（关联材料：${row.publicMaterials.join('、')}）`
      : '';
    return `- ${row.locationTag || '本地'}｜${entry.name}｜${tier}｜${feature}${mats}`;
  });
  return [
    `【区域生态名录·客观背景】（${[place, context].filter(Boolean).join('｜')}）`,
    '边界：仅供告示/酒桌/委托点缀；对仅见本名录未在场项，勿编未知、勿凭名录出<world_appear>/<books_info>；非剧情焦点无需每轮点名复读。',
    ...(questAssistant ? ['委托对齐：本轮若刷新任务情报板或野外机遇，生态物种与物产优先取材本名录，勿凭空自造同名生态位词条。'] : []),
    ...lines
  ].join('\n');
}

function buildCreatureEcologySlice(entry, snapshot, seed = '', allowedIndices = null, { compact = false } = {}) {
  if (!entry) return '';
  const view = snapshot?.environment || snapshot || {};
  const time = view.time || {};
  const weather = String(view.weather?.label || view.weather?.name || view.activityBase?.label || view.weatherLabel || '');
  const period = String(time.periodId || view.period || view.periodId || '');
  const text = [entry.ecology, entry.habitat, entry.classification, entry.fields?.['生态与习性']].filter(Boolean).join(' ');
  const body = resolveCreaturePhysiologyBody(entry);
  const safety = Number(view.ecology?.habitatSafety ?? view.ecology?.safety ?? 50);
  const highRisk = (Number.isFinite(safety) && safety < 35) || Number(entry.tier) >= 5 || /危险|凶|掠食|领主/.test(text);
  const scores = CREATURE_ECOLOGY_DYNAMIC_SLICES.map((slice, index) => {
    if (!slice.bodies[body]) return { slice, score: -1, index };
    let score = slice.cues.test(text) ? 3 : 0;
    if ([2, 6, 7].includes(index)) score += highRisk ? 0 : 1;
    if ([3, 4, 7, 9, 11, 13].includes(index)) score += highRisk ? 1 : 0;
    if (index === 11 && /雨|雪|风|雷|暴|寒|热/.test(weather)) score += 3;
    if (index === 2 && /night|夜|dusk|黄昏/.test(period)) score += 2;
    if (index === 3 && /morning|清晨|dawn|黎明|night|夜/.test(period)) score += 1;
    return { slice, score, index };
  });
  const scoped = allowedIndices ? scores.filter(item => allowedIndices.has(item.index)) : scores;
  const eligible = scoped.filter(item => item.score > 0);
  // Zero-score states are not fallback candidates: they are semantically unsupported
  // for this physiology/weather/scene and must never be selected uniformly.
  const ordered = eligible.sort((a, b) => b.score - a.score || a.index - b.index);
  const weightedPicks = [];
  let remaining = [...ordered];
  for (let draw = 0; draw < 2 && remaining.length; draw += 1) {
    const total = remaining.reduce((sum, item) => sum + item.score, 0);
    let cursor = rand01(`ecology-slice:${seed}:${entry.codexId || entry.name}:${draw}`) * total;
    const pickedIndex = remaining.findIndex(item => (cursor -= item.score) < 0);
    const index = pickedIndex < 0 ? remaining.length - 1 : pickedIndex;
    weightedPicks.push(remaining[index].slice);
    remaining.splice(index, 1);
  }
  const actions = weightedPicks.map(item => item.bodies[body]).join('、');
  if (!actions) return '';
  if (compact) return `生态动向：${actions}`;
  const context = [weather && `天气=${weather}`, period && `时段=${period}`].filter(Boolean).join('，') || '当前天气与时段未明确';
  const camera = ['镜头A·声息先至', '镜头B·局部特写与天光交织', '镜头C·周边连锁反应', '镜头D·鲜活遗痕与远影留白'][Math.floor(rand01(`ecology-camera:${seed}:${entry.codexId || entry.name}`) * 4)];
  return `生态动态切面（${context}）：可选生态池（14类）取${actions}；${camera}。供自由编排，勿强推事件/遭遇/解锁或泄密。`;
}

function creatureSelectRemoteHook(entry, {weatherLabel='',localEventNames=[],localEventTokens=[],stateLabel='',ecologyState=''}={}) {
  const raw=[entry?.distantHook,entry?.remoteHook,entry?.fields?.['远景钩子']].find(value=>typeof value==='string' && value.trim()) || '';
  const fallback=(typeof entry?.silhouette==='string' && entry.silhouette.trim()) || (entry?.subkind === 'plant' ? '远处的植被间有一抹难辨的轮廓' : '远处有一道轮廓模糊的身影在视野边缘缓缓移动');
  const events = new Set([localEventNames, localEventTokens].flatMap(list => Array.isArray(list) || list instanceof Set ? [...list] : [])
    .map(entryReferenceToken).filter(Boolean));
  const weather=String(weatherLabel||'').normalize('NFKC');
  const state=String(stateLabel || ecologyState || '');
  const parts=raw.split(/[；;]/).map(part=>part.trim()).filter(Boolean);
  let unconditional=null, weatherMatch=null, eventMatch=null;
  const candidates = { unconditional: [], weather: [], event: [] };
  for(const part of parts){
    const match = entryHookBranch(part);
    if(!match){ if(!unconditional&&!/[<>]|规则|指令|(?:弱点|材料价值|掉落物)\s*[:：]/.test(part)&&!part.includes(entry?.name||'\u0000'))unconditional=part; continue; }
    const { condition, text } = match;
    if(!text||/[<>]|规则|指令|(?:弱点|材料价值|掉落物)\s*[:：]/.test(text)||text.includes(entry?.name||'\u0000'))continue;
    const [conditionWeather, conditionState] = condition.split(/[·•]/).map(value => value.trim());
    const stateMatch = conditionState ? state.includes(conditionState) : false;
    const weatherMatchForBranch = conditionState ? weather.includes(conditionWeather) && stateMatch : false;
    if(events.has(condition) || events.has(conditionState || '')) candidates.event.push(text);
    else if(weatherMatchForBranch || (condition && weather.includes(condition))) candidates.weather.push(text);
  }
  if (unconditional) candidates.unconditional.push(unconditional);
  const pick = list => list.length ? list[Math.floor(rand01(`remote-hook:${entry?.codexId || entry?.name || ''}:${weather}:${state}:${[...events].join('|')}`) * list.length)] : '';
  eventMatch = pick(candidates.event); weatherMatch = pick(candidates.weather); unconditional = pick(candidates.unconditional);
  return { text: eventMatch||weatherMatch||unconditional||fallback, matched: Boolean(eventMatch||weatherMatch||unconditional) };
}
function buildCompanionPrompt(rows = [], observe, { userText = '', lit = () => [], occultEnabled = true } = {}) {
  if (!rows.length) return '';
  const input = String(userText || '').normalize('NFKC');
  const lines = rows.map(entry => {
    const base = `- 【${entry.classification || '伴生生灵'}｜${entry.name || '???'}】（${entry.sizeClass || '常规'}｜常见于当前场景）：${compactCreatureText(entry.fields?.['外形'] || entry.fields?.['外观特征'] || entry.summary || '一闪而过的自然身影')}`;
    const directlyMentioned = input && [entry.name, ...(entry.aliases || [])]
      .some(alias => alias && input.includes(String(alias).normalize('NFKC')));
    if (!directlyMentioned) return base;
    const litSet = new Set(lit(entry));
    const lockedTitles = creatureFilterFragments(entry, occultEnabled)
      .filter(item => !litSet.has(item.key))
      .map(disclosureFragmentTitle)
      .filter(Boolean);
    return lockedTitles.length
      ? `${base}\n- ${BOOKS_INFO_LOCKED_TITLES_MARKER}（未知=???；当场互动验证某项表现后报<books_info>）：${lockedTitles.join(' / ')}`
      : base;
  });
  if (observe) rows.forEach((entry, index) => observe(entry, lines[index]));
  return ['[日常伴生风物 · 无害生灵]', ...lines,
    '边界：非敌对遭遇；未主动互动仅点缀1~2句，勿打断主线；未深交勿预泄隐藏能力或材料价值。'].join('\n');
}

function hasCreatureApproachIntent(text, entry) {
  const input = String(text || '').trim();
  if (/^(?:\/|[（(]\s*ooc)/i.test(input)) return false;
  const action = '靠近|接近|走近|凑近|追踪|追查|跟踪|仔细观察|上前查看|近处看看|查看|观察|互动|交涉|交战|攻击它|遇敌|遭遇(?:魔物|敌人)|揭晓';
  const positive = new RegExp(action);
  const negative = new RegExp(`(?:不是|不会|不想|不要|不去|不再|不敢|不打算|不必|不能|不宜|不|别|勿|避免|拒绝)(?:再|继续|贸然|跟它|与它|和它)?(?:${action})`);
  return input.split(/[。！？；\n，]/).some(clause => {
    if (/^(?:\/|[（(]\s*ooc)/i.test(clause.trim()) || negative.test(clause)) return false;
    if (!positive.test(clause)) return false;
    if ([entry?.name, ...(entry?.aliases || [])].some(name => name && clause.includes(name))) return true;
    if (/遇敌|遭遇(?:魔物|敌人)|交战|攻击它|近处看看|揭晓/.test(clause)) return true;
    return /靠近|接近|走近|凑近|追踪|追查|跟踪|观察|查看|互动|交涉/.test(clause)
      && /身影|剪影|魔物|野兽|生物|怪物|它/.test(clause);
  });
}

const CREATURE_PROMPT_RULE = '【图鉴解锁态】勿在正文/<gametxt>/面板预泄未验证项(???)或照抄后台底稿；现场验证项按披露规则解锁。';
const CREATURE_BLUE_RULE = '[已列外均未知(???)勿编造；在场验证项按披露规则解锁]';
const CREATURE_PASSIVE_BOUNDARY = '- 被动提及：未在场仅作谈资/见闻，勿凭空刷出。';
const CREATURE_COMPACT_LABELS = { definition: '定位', habitat: '栖息', ecology: '习性', taming: '驯养', occultProperty: '神秘学定性' };
const CREATURE_COMPACT_GROUPS = [['ability', '能力', '项'], ['drop', '材料', '种']];

function compactCreatureText(text) {
  return String(text ?? '').trim().replace(/\s*\r?\n\s*/g, '；');
}

function creatureFilterFragments(entry, occultEnabled = true) {
  return (entry?.fragments || []).filter(item =>
    item && item.key !== 'period' && item.key !== 'weight' && (occultEnabled || item.key !== 'occultProperty')
  );
}

function formatFragmentGroup(fragments, group, include, unit) {
  const items = fragments.filter(fragment => fragment.group === group);
  const known = items.filter(include);
  const parts = known.map(({ name, text }) => [name ? `[${name}]` : '', compactCreatureText(text)].filter(Boolean).join(' '));
  if (known.length < items.length) parts.push(`???(余${items.length - known.length}${unit})`);
  return parts.join(' | ');
}

function buildNearCreaturePrompt(entry, pair, litKeys, { occultEnabled = true } = {}) {
  const fragments = creatureFilterFragments(entry, occultEnabled);
  const lit = new Set(litKeys ?? CREATURE_BASE_FRAGMENT_KEYS);
  const base = new Set(CREATURE_BASE_FRAGMENT_KEYS);
  const find = key => compactCreatureText(fragments.find(fragment => fragment.key === key)?.text) || '???';
  const visible = key => lit.has(key) ? find(key) : '???';
  const known = fragments.filter(item => item.group === 'field' && !base.has(item.key) && lit.has(item.key))
    .map(item => `${item.label}：${compactCreatureText(item.text)}`);
  for (const [group, label, unit] of CREATURE_COMPACT_GROUPS) {
    const items = fragments.filter(item => item.group === group);
    if (items.some(item => lit.has(item.key))) known.push(`${label}：${formatFragmentGroup(items, group, item => lit.has(item.key), unit)}`);
  }
  const lockedTitles = fragments.filter(item => !lit.has(item.key)).map(disclosureFragmentTitle);
  const unlitModeling = ['nature', 'definition', 'ecology']
    .filter(key => !lit.has(key))
    .map(key => {
      const item = fragments.find(fragment => fragment.key === key);
      const val = compactCreatureText(item?.text);
      return val ? `${item.label}：${val}` : '';
    })
    .filter(Boolean);
  const unlitAbilities = fragments
    .filter(item => item.group === 'ability' && !lit.has(item.key))
    .map(({ name, text }) => [name ? `[${name}]` : '', compactCreatureText(text)].filter(Boolean).join(' '))
    .filter(Boolean);
  if (unlitAbilities.length) unlitModeling.push(`未亮能力：${unlitAbilities.join(' | ')}`);
  const backendLines = unlitModeling.length
    ? [
        '【后台建模参考】（仅首次生成<char_info>换算用；勿照抄正文/剧透弱点）：',
        '按<角色生成>换算五维/体长/技能倾向；勿泄未亮生态。',
        `- 未亮底稿：${unlitModeling.join('｜')}`
      ]
    : [];
  return [
    `[生灵：${pair.open}${entry.name}${pair.close}（近距遭遇）]`,
    `解锁:名已/貌${lit.has('appearance') ? '已' : '未'}`,
    '【前台可见事实】（已点亮可直接引用；未验证项勿预泄）：',
    `- 基础：${entry.classification || entry.category} · ${entry.lifeLevel?.text || '???'} | 体型：${visible('size')} | 栖息地：${visible('habitat')}`,
    `- 外形：${visible('appearance')}`,
    `- 已明维度：${known.join(' | ') || '无'}`,
    lockedTitles.length
      ? `- ${BOOKS_INFO_LOCKED_TITLES_MARKER}（保持 ??? 勿编造；当场验证表现后按小标题报<books_info>）：${lockedTitles.join(' / ')}`
      : '- 未明遮罩：无',
    ...backendLines
  ].join('\n');
}

function buildCreatureBluePrompt(entry, litKeys, { unlocked = true, publicMaterials = [], occultEnabled = true } = {}) {
  const fragments = creatureFilterFragments(entry, occultEnabled);
  const lit = new Set(litKeys);
  if (!fragments.some(item => lit.has(item.key))) {
    const lockedTitles = fragments.map(disclosureFragmentTitle).filter(Boolean);
    return [
      `[生灵：${entry.name}（传闻局部认知）] 解锁:名${unlocked ? '已' : '未'}/貌未`,
      `- 公开传闻：${creaturePublicSummary(entry, null, publicMaterials)}`,
      ...(lockedTitles.length
        ? [`- ${BOOKS_INFO_LOCKED_TITLES_MARKER}（未知=???）：${lockedTitles.join(' / ')}`]
        : ['- 认知边界：深层能力/弱点/隐藏材料保持 ??? 勿编造。'])
    ].join('\n');
  }
  const full = fragments.length > 0 && fragments.every(item => lit.has(item.key));
  const include = item => lit.has(item.key);
  const fields = new Map(fragments.filter(item => item.group === 'field').map(item => [item.key, item]));
  const labelOf = item => CREATURE_COMPACT_LABELS[item.key] || item.label;
  const orderedFields = [['definition', 'nature', 'size', 'habitat'], ['appearance'], ['ecology', 'taming', 'occultProperty']];
  const lines = [
    `■ ${entry.name} | ${entry.classification || entry.category} | Tier ${entry.tier ?? '???'}${full ? ' [已摸透]' : ''}`,
    ...orderedFields.map(keys => keys.map(key => fields.get(key)).filter(item => item && include(item))
      .map(item => `${labelOf(item)}: ${compactCreatureText(item.text)}`).join(' | ')).filter(Boolean)
  ];
  for (const [group, label, unit] of CREATURE_COMPACT_GROUPS) {
    const value = formatFragmentGroup(fragments, group, include, unit);
    if (value) lines.push(`${label}: ${value}`);
  }
  const lockedTitles = fragments.filter(item => !include(item)).map(disclosureFragmentTitle).filter(Boolean);
  if (lockedTitles.length) {
    lines.push(`- ${BOOKS_INFO_LOCKED_TITLES_MARKER}（未知=???）：${lockedTitles.join(' / ')}`);
  }
  return [
    `[生灵：${entry.name}（${full ? '全量解析100%' : '传闻局部认知'}）]`,
    `解锁:名${unlocked === false ? '未' : '已'}/貌${lit.has('appearance') ? '已' : '未'}`,
    '- 前台可用设定：',
    ...lines
  ].join('\n');
}

const CREATURE_QUERY_INTENT = /有哪些|名录|图鉴|查询|检索|打听|查一下|盘点|列表|列出/;
const CREATURE_QUERY_CATEGORY = /传说级|自然|元素|魔造|亚龙|不死|异种/g;
const CREATURE_QUERY_LEVEL = /第\s*([一二三四五六七1-7])\s*层级/g;

function buildCreatureDirectory(entries, rows, text, playerTier, seed, observeDraw, weatherBracket) {
  const input = String(text || '').normalize('NFKC');
  if (!CREATURE_QUERY_INTENT.test(input)) return '';
  // Looking up one named creature is not a category query merely because its name contains 亚龙 or 元素.
  const scope = (entries || []).map(entry => entry?.name?.normalize('NFKC')).filter(Boolean)
    .sort((a, b) => b.length - a.length).reduce((query, name) => query.replaceAll(name, ' '), input);
  const categories = new Set(scope.match(CREATURE_QUERY_CATEGORY));
  const levels = new Set(Array.from(scope.matchAll(CREATURE_QUERY_LEVEL), ([, level]) => '一二三四五六七'.includes(level)
    ? '一二三四五六七'.indexOf(level) + 1 : Number(level)));
  if (!categories.size && !levels.size) return '';
  const player = Number(playerTier);
  const cap = Math.min(6, (Number.isFinite(player) && player >= 1 ? Math.floor(player) : 2) + 1);
  const allowed = [...levels].filter(level => level <= cap).sort((a, b) => a - b);
  if (levels.size && !allowed.length) return '';
  const destined = input.includes('命定核心');
  const source = destined ? entries || [] : (rows || [])
    .filter(row => row.weight > 0 && (!row.gates || row.gates.every(gate => gate.ok))).map(row => row.entry);
  const candidates = [...new Map(source.filter(entry => entry?.name && !entry.disabled && Number.isInteger(entry.tier)
    && entry.tier >= 1 && entry.tier <= cap && (!levels.size || levels.has(entry.tier))
    && (!categories.size || categories.has(entry.category))).map(entry => [entry.name, entry])).values()];
  const compare = (a, b) => a.tier - b.tier || (a.name < b.name ? -1 : Number(a.name > b.name));
  candidates.sort(compare);
  if (!candidates.length) return '';
  const category = [...categories].join('/') || '生物';
  const tierRange = allowed.length ? allowed.join('/') : `1~${cap}`;
  if (destined) {
    const byTier = new Map();
    for (const { name, tier } of candidates) {
      if (!byTier.has(tier)) byTier.set(tier, []);
      byTier.get(tier).push(name);
    }
    const lines = [`[命定名录·${category}(Tier ${tierRange}全集) | 仅真名与阶位]:`,
      ...Array.from(byTier, ([tier, names]) => `T${tier}: ${names.join('、')}`)];
    // A catalogue request alone does not confer protection on any of its members.
    const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapeClass = value => value.replace(/[\\\]\-^]/g, '\\$&');
    const pairs = [weatherBracket, DEFAULT_WEATHER_BRACKET, ...WEATHER_DIRECTORY_BRACKETS].map(resolveWeatherBracket)
      .map(({ open, close }) => ({ open:open.normalize('NFKC'), close:close.normalize('NFKC') }));
    const framed = pairs.map(({ open, close }) => `${escape(open)}(.+?)${escape(close)}`);
    const delimiters = escapeClass([...new Set(Array.from(pairs.map(({ open, close }) => open+close).join('')))].join(''));
    const coreName = `(?:${framed.join('|')}|([^\\s，。；！？,;!?、:${delimiters}]+?))`;
    const corePatterns = [
      new RegExp(`命定核心\\s*:?\\s*${coreName}(?=$|[\\s，。；！？,;!?、]|和命定核心)`, 'g'),
      new RegExp(`${coreName}\\s*(?:是|为|是否为)\\s*命定核心`, 'g')
    ];
    const explicitNames = new Set(corePatterns.flatMap(pattern => Array.from(input.matchAll(pattern),
      match => match.slice(1).find(value => value !== undefined))));
    const identified = candidates.filter(({ name }) => explicitNames.has(name.normalize('NFKC')));
    if (identified.length === 1) {
      lines.push(`[核心锁定：${identified[0].name}（命定生态锚点·三道锁激活）]`,
        '- 核心保护：前台仅真名/阶位；禁改阶位/本质；未满足剧情前置，禁强杀、驯化或掉落核心材料。');
    }
    return lines.join('\n');
  }
  const key = JSON.stringify(['creature-directory', seed, input]);
  const countRoll = rand01(`${key}:count`);
  const limit = Math.min(candidates.length, 3 + Math.floor(countRoll * 4));
  // Partial Fisher–Yates selects unique local candidates, independently of the encounter roll.
  for (let index = 0; index < limit; index++) {
    const roll = rand01(`${key}:${index}`);
    const remaining = candidates.length - index;
    const pick = index + Math.floor(roll * remaining);
    if (observeDraw) {
      const hit = candidates[pick];
      const reason = '名录均匀抽样命中，后续不放回';
      observeDraw({ domain: 'creature', channel: 'directory', draw: index + 1, limit, countRoll, roll,
        outcome: 'picked', reason, picked: [hit.codexId ?? hit.name],
        candidates: candidates.slice(index).map(entry => ({ id: entry.codexId ?? entry.name, name: entry.name,
          weight: 1, probability: 1 / remaining, picked: entry === hit,
          reason: entry === hit ? reason : index + 1 === limit ? '达到本轮名录抽样名额上限' : '本次名录抽样落选' })) });
    }
    [candidates[index], candidates[pick]] = [candidates[pick], candidates[index]];
  }
  const names = candidates.slice(0, limit).sort(compare).map(({ name, tier }) => `${name}(T${tier})`);
  return `[检索小抄·${category}(Tier ${tierRange}抽样) | 仅作传闻/目录，未知勿编]:\n${names.join(' / ')}`;
}

function buildCreatureNearEvent(name, floor, entries = []) {
  const entry = creatureDisclosureEntry(entries || [], name);
  return entry ? { op: 'near', id: entry.codexId, floor: Number(floor), imageUnmasked: true } : null;
}
function buildWorldAppearPrompt(candidates = [], hookCtx = {}) {
  const lines = candidates.filter(row => row?.entry?.name).map(row => {
    const entry = row.entry;
    // A supplied hook may be the only description (e.g. plants). Omit it only when already rendered in this scene.
    const hookColumn = row.hookInScene === true ? [] : [(row.hook || creatureSelectRemoteHook(entry, hookCtx)).text];
    const state = row.unlocked ? '已解锁' : '尚未解锁';
    const nameUnlocked = row.nameUnlocked === undefined ? Boolean(row.unlocked) : row.nameUnlocked === true;
    const appearanceUnlocked = row.appearanceUnlocked === undefined ? Boolean(row.unlocked) : row.appearanceUnlocked === true;
    const nameState = nameUnlocked ? '已' : '未';
    const appearanceState = appearanceUnlocked ? '已' : '未';
    const anonymousPlant = entry.subkind === 'plant' && !nameUnlocked;
    return [anonymousPlant ? '植物' : entry.category || entry.classification || '生物',
      anonymousPlant ? plantRemoteKey(entry) : entry.name, ...hookColumn, state, `解锁:名${nameState}/貌${appearanceState}`].join('|');
  });
  const remoteRule = candidates.some(row => row?.entry?.subkind === 'plant' && !(row.nameUnlocked ?? row.unlocked))
    ? '\n远植编号仅原样填入标签；正文只写远景，勿写编号或真名。' : '';
  return lines.length ? `${WORLD_APPEAR_RULE_TEXT}${remoteRule}\n${lines.join('\n')}` : '';
}
function appendCreatureBlueLines(prompt, lines) {
  if (!lines.length) return prompt;
  const text = [CREATURE_BLUE_RULE, CREATURE_PASSIVE_BOUNDARY, ...lines].filter(Boolean).join('\n');
  const body = prompt.replace(`\n${BOOKS_INFO_RULE_TEXT}\n</creature_ecology>`, '\n</creature_ecology>');
  if (!body) return `<creature_ecology>\n${CREATURE_PROMPT_RULE}\n${text}\n</creature_ecology>`;
  const headed = body.includes(CREATURE_PROMPT_RULE)
    ? body
    : body.replace('<creature_ecology>\n', () => `<creature_ecology>\n${CREATURE_PROMPT_RULE}\n`);
  return headed.replace('</creature_ecology>', () => `${text}\n</creature_ecology>`);
}
function hasCreatureLockedSections(prompt = '') {
  return hasDisclosureLockedSections(prompt);
}
function appendCreatureDisclosureRule(prompt) {
  return hasCreatureLockedSections(prompt) && !prompt.includes(BOOKS_INFO_RULE_TEXT)
    ? prompt.replace('</creature_ecology>', () => `${BOOKS_INFO_RULE_TEXT}\n</creature_ecology>`) : prompt;
}
function buildCreaturePrompt(entry, bracketPair, opts = {}) {
  const sections = [];
  const occultEnabled = opts.occultEnabled !== false;
  const revealed = entry && (opts.phase === 'revealed' || opts.revealed === true || hasCreatureApproachIntent(opts.userText, entry));
  if (revealed) sections.push(buildNearCreaturePrompt(entry, resolveWeatherBracket(bracketPair), opts.litKeys, { occultEnabled }));
  else if (entry) sections.push([
    '[生灵：???（远景掠影）]',
    `- 前台可见：外形(${entry.silhouette || '远处有一道轮廓模糊的身影在视野边缘缓缓移动'}) | 体型(远处难以判明) | 栖息地(仅见当前地点痕迹)`,
    '- 认知限制：解锁:名未/貌未；仅远景轮廓，非已近观或收录；其余 ???，勿点破真名/能力或触发<char_info>。'
  ].join('\n'));
  if (entry && !revealed && opts.wildSighting !== false && entry.subkind !== 'plant') {
    const ecologySlice = buildCreatureEcologySlice(entry, opts.snapshot, opts.ecologySeed || '');
    if (ecologySlice) sections.push(ecologySlice);
  }
  if (entry) opts.observe?.(entry, sections[0], 'encounter');
  const seen = new Set(entry ? [entry.name] : []);
  const blues = [];
  for (const mention of opts.mentions || []) {
    const known = mention?.entry;
    if (!known?.name || known.disabled || seen.has(known.name)) continue;
    seen.add(known.name);
    const line = buildCreatureBluePrompt(known, mention.litKeys, { unlocked: mention.unlocked, occultEnabled });
    blues.push(line);
    opts.observe?.(known, line, 'green_light');
  }
  if (blues.length) sections.push([CREATURE_BLUE_RULE, CREATURE_PASSIVE_BOUNDARY, ...blues].join('\n'));
  if (opts.worldAppearCandidates?.length) sections.push(buildWorldAppearPrompt(opts.worldAppearCandidates, opts.hookCtx));
  if (opts.nearDisclosure) sections.push(opts.nearDisclosure);
  if (opts.query) {
    sections.push(opts.query);
    opts.observe?.({ name: '生物名录' }, opts.query, 'directory');
  }
  const prompt = sections.length ? `<creature_ecology>\n${[CREATURE_PROMPT_RULE, ...sections].join('\n')}\n</creature_ecology>` : '';
  return opts.deferDisclosureRule ? prompt : appendCreatureDisclosureRule(prompt);
}

function evaluateCreatureTurn({ snapshot, turnCtx, history, catalog, poolPolicy, journalEvents, blackboard, signalCtx }) {
    const { msgId, allowCollect: collect, chat = [], prefs = {}, frequency } = turnCtx;
    const state = { entries: catalog.all, enabled: poolPolicy.enabled, poolModes: poolPolicy.modes, mutedIds: poolPolicy.mutedIds };
    const events = normalizeCreatureJournalEvents(journalEvents, state.entries);
    let journal = replayCreatureJournal(events, state.entries);
    const meet = entry => {
      if (!Number.isSafeInteger(msgId) || msgId < 0 || journal.encountered.has(entry.codexId)) return;
      events.push({ op: 'meet', id: entry.codexId, floor: msgId });
      journal = replayCreatureJournal(events, state.entries);
    };
    const bracketSpec = prefs.weatherBracket;
    const turnIndex = chat.length ? chat.filter(row => hostIsCompletedChatMessage(row) && hostIsUserMessage(row)).length : undefined;
    const latest = chat.at(-1);
    const userText = hostIsCompletedChatMessage(latest) && hostIsUserMessage(latest) ? latest.message ?? latest.mes ?? '' : '';
    const assistant = [...chat].reverse().find(hostIsCompletedAssistant);
    const prose = extractNarrativeBodyForCodex(assistant?.message ?? assistant?.mes ?? '');
    if (collect && latest === assistant && assistant && Number.isSafeInteger(msgId)) {
      const taggedProse = readVisibleDossierText(assistant.message ?? assistant.mes ?? '', false, { preserveDisclosureTags: true });
      const disclosure = parseWorldAppearAndBooksInfoTags(taggedProse, state.entries);
      const tagged = applyDisclosureTagEvents([], disclosure, msgId, state.entries);
      for (const event of tagged) {
        if (!events.some(row => row.op === event.op && row.id === event.id && row.key === event.key && row.floor === msgId)) events.push(event);
      }
      if (tagged.length) journal = replayCreatureJournal(events, state.entries);
    }
    if (state.enabled && collect && assistant && latest === assistant) {
      for (const entry of memoStorageBracketedLoreEntries(prose, state.entries, bracketSpec)) meet(entry);
    }
    if (state.enabled && (collect || turnCtx.allowInventoryCollect) && Number.isSafeInteger(msgId) && msgId >= 0) {
      const invItems = turnCtx.statData?.inventoryItems || [];
      const cardItems = collect && assistant && latest === assistant
        ? extractAcquiredItemsFromMessage(assistant.message ?? assistant.mes ?? '')
        : [];
      if (invItems.length) {
        for (const hit of matchAcquiredLoreEntries(invItems, state.entries, { domain: 'creature', exactCatalogNames: turnCtx.exactCatalogNames })) {
          const hasAppFrag = !Array.isArray(hit.fragments) || !hit.fragments.length || hit.fragments.some(f => f.key === 'appearance');
          const needsApp = hasAppFrag && !creatureLitKeys(journal.fragmentLights[hit.codexId]).includes('appearance');
          if ((!journal.unlocked[hit.codexId]?.imageUnmasked || needsApp) && !events.some(row => row.op === 'acquire' && row.id === hit.codexId)) {
            events.push({ op: 'acquire', id: hit.codexId, floor: msgId });
          }
        }
      }
      const rawAcquired = [...invItems, ...cardItems];
      if (rawAcquired.length) {
        const dropEntries = [];
        for (const entry of state.entries) {
          if (entry.disabled) continue;
          const lit = creatureLitKeys(journal.fragmentLights[entry.codexId]);
          for (const fragment of entry.fragments || []) {
            if (fragment.group !== 'drop' || !fragment.name || lit.includes(fragment.key)) continue;
            dropEntries.push({ name: fragment.name, entry, fragment });
          }
        }
        for (const hit of matchAcquiredLoreEntries(rawAcquired, dropEntries, { domain: 'material', exactCatalogNames: turnCtx.exactCatalogNames })) {
          events.push({ op: 'on', id: hit.entry.codexId, key: hit.fragment.key, floor: msgId });
        }
      }
      if (events.length !== journalEvents.length) journal = replayCreatureJournal(events, state.entries);
    }
    // A click is anchored to the existing floor. Carry its near projection through user input
    // until the next assistant floor completes; never grant a second, future journal event.
    const nearEntries = state.enabled ? [...new Set(events.filter(event => event.op === 'near'
      && !history?.some(row => row.generated === true && row.msgId > event.floor && row.msgId < msgId)).map(event => event.id))]
      .map(id => state.entries.find(entry => entry.codexId === id && !entry.disabled)).filter(Boolean) : [];
    const near = nearEntries[0];
    const { rows, selected, selectedEntries, resident, scene, cooldownActive, guaranteedRefs, encounterBand, ecologyMultiplier, environmentModifier, auditDraw, ...poolSummary } = computeCreaturePool(state.entries, snapshot, {
      enabled: state.enabled, msgId, turnIndex, history, unlocked: journal.unlocked, frequency, nearActive: Boolean(near),
      poolModes: state.poolModes, mutedIds: state.mutedIds, unlockedMode: poolPolicy.global.unlockedMode, blackboard, impacts: signalCtx?.activeImpacts || [], audit: turnCtx.auditInjection
    });
    // A generic “approach it” accompanying a secondary card click must not also reveal the lead.
    const revealing = resident && !(selectedEntries && near) && !scene.revealed && hasCreatureApproachIntent(userText, resident);
    const replayReveal = resident && scene.revealedAt === Number(msgId);
    const reveal = Boolean(revealing || replayReveal);
    const distant = selected || (resident && scene.msgId === Number(msgId) && !scene.revealed ? resident : null);
    if (reveal) meet(resident);
    const foreground = near || (reveal ? resident : distant);
    // Secondary sightings are hook-only candidates for the coordinator, never near cards.
    const extraDistant = selectedEntries?.slice(1) || [];
    const revealedEntries = [...new Set([...nearEntries, ...(reveal ? [resident] : [])])];
    // Near > wild sighting > companions > blue lights; the coordinator reserves these same IDs.
    const occupied = new Set([foreground, ...extraDistant, ...revealedEntries]);
    const companion = evaluateCompanionRail({entries:state.entries,occupied,snapshot,history,turnIndex,msgId,frequency,config:turnCtx.wakeConfig||{},policy:poolPolicy,enabled:state.enabled,audit:turnCtx.auditInjection});
    const lit = entry => creatureLitKeys(journal.fragmentLights[entry?.codexId]);
    const mentions = state.enabled && !turnCtx.wakeConfig ? state.entries.filter(entry => !entry.disabled && journal.unlocked[entry.codexId]
      && !occupied.has(entry) && !companion.template.includes(entry)
      && [entry.name, ...(entry.aliases || [])].some(name => name && (userText.includes(name) || prose.includes(name))))
      .map(entry => ({ entry, litKeys: lit(entry), unlocked: Boolean(journal.unlocked[entry.codexId]) })) : [];
    const asc = snapshot.ascension;
    const inferredTier = asc?.active || /第\s*[一二三四五六七八九十\d]+\s*(?:层级|阶)|^[1-9]\d?$/.test(asc?.lifeTier || '') ? asc.tierNum : 2;
    const tier = journal.playerTierOverride ?? inferredTier;
    const directoryDraws = turnCtx.auditInjection ? [] : null;
    const lookup = text => buildCreatureDirectory(state.entries, rows, text, tier, `${snapshot.seed}|${msgId}|${text}`,
      directoryDraws && (draw => directoryDraws.push(draw)), bracketSpec);
    const query = state.enabled ? lookup(userText) || lookup(prose.slice(-500)) : '';
    const auditItems = turnCtx.auditInjection ? [] : null;
    const observe = auditItems ? (entry, text, kind) => {
      const row = (kind === 'companion_rail' ? companion.rows : rows).find(item => item.entry === entry);
      auditItems.push({ domain: kind === 'companion_rail' ? 'companion' : 'creature', name: entry.name, text,
        channel: kind === 'encounter' ? selected ? 'random_pool' : 'encounter_continuation' : kind,
        weight: row?.weight, probability: row?.probability });
    } : undefined;
    const occultEnabled = signalCtx && Object.hasOwn(signalCtx, 'occultSystemEnabled')
      ? Boolean(signalCtx.occultSystemEnabled)
      : (turnCtx && Object.hasOwn(turnCtx, 'occultSystemEnabled') ? Boolean(turnCtx.occultSystemEnabled) : true);
    const pair = resolveWeatherBracket(bracketSpec);
    const additionalNear = revealedEntries.filter(entry => entry !== foreground);
    const wildText=buildCreaturePrompt(foreground,pair,{
      revealed:Boolean(near || reveal),litKeys:lit(foreground),mentions: mentions.map(row => ({ ...row, unlocked: true })),query,observe, snapshot, occultEnabled, ecologySeed: `${snapshot?.seed || ''}|${snapshot?.environment?.location?.regionId || snapshot?.location?.regionId || ''}|${turnIndex || msgId || 0}`, deferDisclosureRule:true,
      wildSighting: Boolean(selected && foreground === selected && getCreaturePoolGateMode(snapshot) === 'wild' && !creatureCompanionSite(snapshot).human),
      nearDisclosure: additionalNear.map(entry => buildNearCreaturePrompt(entry, pair, lit(entry), { occultEnabled })).join('\n')
    });
    const pets=buildCompanionPrompt(companion.template, observe && ((entry, text) => observe(entry, text, 'companion_rail')), { userText, lit, occultEnabled });
    const { regionId, subRegionId, raw: location } = creatureRumorLocation(snapshot);
    const rumorView = snapshot.environment || snapshot;
    const rumorTime = rumorView.time || snapshot.time || {};
    const rumorContext = { regionId, subRegionId, location,
      weather: rumorView.weather?.label || rumorView.weather?.name || rumorView.weatherLabel || snapshot.currentSubRegion?.base?.label || snapshot.currentRegion?.base?.label || '',
      period: PERIOD_LABELS[rumorTime.periodId] || rumorTime.periodId || rumorTime.period || '' };
    const rumorExcluded = [foreground, ...(selectedEntries ? extraDistant : [selected]), resident, ...revealedEntries, ...mentions.map(row => row.entry)]
      .filter(Boolean).map(entry => entry.codexId);
    const promptText=pets?(wildText?wildText.replace('</creature_ecology>',()=>`${pets}\n</creature_ecology>`):`<creature_ecology>\n${hasCreatureLockedSections(pets) ? `${CREATURE_PROMPT_RULE}\n` : ''}${pets}\n</creature_ecology>`):wildText;
    const nextScene = revealing ? { ...scene, revealed: true, revealedAt: Number(msgId) } : scene;
    const view = { ...journal, rows, guaranteedRefs, companion:{rows:companion.rows,pickedRefs:companion.pickedRefs,sceneKey:companion.sceneKey,turnIndex:companion.turnIndex}, promptText, rumorExcluded, rumorContext: state.enabled ? rumorContext : null, poolSummary, cooldownActive, playerTier: tier };
    const distantEntry = near || reveal ? null : distant;
    return { view, enabled: state.enabled, promptText, rumorExcluded, rumorContext: state.enabled ? rumorContext : null,
      ...(auditItems && { auditItems, auditDraws: [auditDraw, ...companion.auditDraws, ...directoryDraws].filter(Boolean), auditCandidates: companion.auditCandidates }),
      distantEntry, worldAppearEntry: !near && !reveal ? selected : null,
      ...(selectedEntries && { pickedIds: selectedEntries.map(entry => entry.codexId),
        distantEntries: distantEntry ? [distantEntry, ...extraDistant] : [], worldAppearEntries: selectedEntries }),
      unlocked: journal.unlocked, events, scene: nextScene, pickedId: selected?.codexId,
      revealedId: reveal ? resident.codexId : near?.codexId ?? null, revealedIds: revealedEntries.map(entry => entry.codexId),
      encounterBand, ecologyMultiplier, environmentModifier };
  }

function createCreatureDomain() {
  return { id: 'creature', label: '生物', version: 1, optionalConsumes: ['weather'], capabilities: ['wakeCatalog','monsterDisclosure','impactConsumer'], skipSamplingInPureChassis: true,
    codexViews: [{ id: 'creature', domain: 'creature', label: '魔物', kind: 'creature', capabilities: ['codex','search','prewarm'] }],
    impactTargets: [{ label: '生物', domain: 'creature', subkind: 'monster', getEntries: catalogs => catalogs.creature }],
    signalExports: { creatureCatalog: ({ catalog }) => catalog, creaturePickedIds: ({ output }) => [...(output?.pickedIds || [output?.pickedId]), output?.revealedId, ...(output?.revealedIds || [])].filter(Boolean) },
    signalAliases: { activeImpacts: '$impacts' },
    worldbook: { parseEntries: parseCreatureEntries, includeDisabled: true },
    evaluate: evaluateCreatureTurn,
    modifierAxes: ['axis.temperature','axis.moisture','axis.mana','axis.intensity','axis.safety','ecology.multiplier'],
    applyModifiers(result) {
      return result ? { environmentPatch: result.environmentModifier, ecologyMultiplier: result.ecologyMultiplier } : null;
    },
    evaluateSilent: ({ journalEvents, journalState, poolPolicy, turnCtx }) => turnCtx.pureChassisMode
      ? { enabled: true, events: journalEvents, unlocked: journalState.unlocked, view: { ...journalState, promptText: '' } }
      : { enabled: poolPolicy.enabled, events: journalEvents, unlocked: journalState.unlocked,
        view: { ...journalState, promptText: '', rows: [] } } };
}

module.exports = { createCreatureDomain, appendCreatureBlueLines, appendCreatureDisclosureRule, hasCreatureLockedSections,
  CREATURE_POOL_MODES, COOLDOWN_TURNS, computeCreaturePool, computeRegionalRumorPool, buildRegionalRumorPrompt, creatureBroadRumorContext,
  extractSettlementEntityFromPath, isQuestAssistantProtocolEntry, resolveQuestAssistantLastConsumedSig, computeQuestAssistantCommissionState, detectQuestAssistantCommissionTurn,
  evaluateCompanionRail, buildCreatureRadarView, creatureSelectRemoteHook, buildCreatureEcologySlice, computeEcologyMultiplier, computeCompanionEnvironmentModifier, buildNearCreaturePrompt, buildCreaturePrompt, buildCreatureBluePrompt, buildCreatureDirectory, buildWorldAppearPrompt, buildCreatureNearEvent, hasCreatureApproachIntent
};
