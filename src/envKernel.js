// Read-only shared environment. A weather representative is not necessarily a creature habitat.
const { rand01 } = require('./poolKernel');
const { PERIODS, resolveOpeningTime, addDays, getCelestialState } = require('./calendar');
const { biomeLexScan, GEO_SITE_TERRAIN_PATTERNS } = require('./catalog/geoCatalog');
const { REGIONS, resolveLocation, REGION_BY_ID, SUBREGION_BY_ID } = require('./regions');
const { getEffectiveGeo, effGeoRegionForSite } = require('./effectiveGeo');
const { normalizeSanctuaryTextPatch, normalizePhenologyTextPatch, mergeEnvironmentTextPatches } = require('./environmentTextConfig');
function envSiteCelestialOpts(location, eternalNight) {
  return {isArctic:Boolean(location?.isArcticSpot),eternalNight,
    ...(location?.whiteNightPossible!=null?{whiteNightPossible:location.whiteNightPossible}:{}),
    ...(location?.ringHidden!=null?{ringHidden:location.ringHidden}:{})};
}

const REGION_SAFETY = {
  exile_frozen: 22, nosgard: 67, augustium: 80, bernes_fog: 68,
  vania_peaks: 58, beast_steppe: 57, dragon_spine: 47, kemosh: 25,
  elven_court: 78, endless_trees: 43, wailing_swamp: 27, sahra: 51, solentis: 74
};
const LOCAL_SAFETY = { city: 10, church: 8, road: 5, battlefield: -14, exile: -14, swamp: -10 };
const ENVIRONMENT_WEATHER_SEVERITY = Object.freeze({ clear: 5, partly: 10, cloudy: 18, mist: 27, rain_light: 32, wind: 42, rain: 52, snow: 60, storm: 88, disaster: 100 });
const INHERITABLE_REGION_TAGS = new Set([
  'arctic', 'arctic_edge', 'cold', 'high_altitude', 'plain', 'steppe', 'grassland', 'forest', 'rainforest', 'desert',
  'volcano', 'dragon', 'ash', 'arcane', 'fairy', 'mist', 'wind', 'mineral', 'undead', 'exile'
]);
const EQUILIBRIUM_RETENTION = 0.82;
const SAFETY_ENCOUNTER_SHOCK = [0, -3, -7, -12];
const SAFETY_SETTLEMENTS = {
  exile_hidden_wind: /永冻冰港/, exile_blood_tundra: /绝东关关内|隐风关关内/,
  nosgard_frostcoast: /霜镜港|风切堡|龙吼堡垒/, nosgard_valleys: /灰岩镇|琥珀加德/, nosgard_windcut: /白曜城|林歌城|凛冬大学|挽歌堡/,
  frost_ridge_bishops: /冰峨镇|霜临城|银溪镇/, augustium_capital: /白石镇|金谷城|院内/,
  augustium_redhill: /暮林城|风车镇/, augustium_chiyuan: /翠庭城|索莱尔镇/, augustium_forge: /铁炉堡|熔铁城|红叶镇/,
  vania_sanctum: /栖羽城|山脚聚集地|圣日镇/,
  beast_kalash: /风信子城/, beast_lakes: /石蒜城/, beast_frost: /巨熊城/, storm_desert_behemoth:/巨兽背庭|(?:登上|位于|站在)?巡天巨兽(?:背|之背|背上)/,
  elven_ports: /白焰港|星冕港/, elven_dark_isles: /沉月城/,
  trees_outposts: /黑色据点|文明哨站|迷雾村/,
  swamp_blackmire: /黑沼镇|白色据点|第一前哨站/, solentis_south_ocean:/赛瑞利亚|苍籁剧场/, solentis_bay: /银帆城|香氛港|琉璃镇/, solentis_roaring: /风暴堡/, solentis_shattered: /龙角港/
};
const SAFETY_CITY_CORES = new Set(['elven_capital','vania_sanctum','trees_valencia_city','solentis_throne']);
const { naturalLeaf: SAFETY_NATURAL_LEAF, water: WATER_LOCATION, indoor: LOCALITY_INDOOR,
  alley: LOCALITY_ALLEY, church: LOCALITY_CHURCH, city: LOCALITY_CITY } = GEO_SITE_TERRAIN_PATTERNS;
const NARROW_TAGS = ['city', 'church', 'indoor', 'alley', 'academy'];
const OPEN_TAGS = ['mountain', 'coast', 'ocean', 'plain', 'exile', 'battlefield', 'swamp', 'desert', 'volcano', 'grassland', 'steppe', 'snowfield', 'high_altitude', 'cliff', 'cloudsea', 'river', 'wetland', 'island'];
const WATER_TAGS = ['coast', 'ocean', 'coast_east', 'river', 'lake', 'wetland', 'swamp', 'oasis', 'hotspring', 'water', 'maritime'];
const CLIMATE_FAMILY_BY_TYPE = Object.freeze({
  arctic: 'cryo_alpine', subarctic_maritime: 'cryo_alpine', alpine_cold: 'cryo_alpine', high_alpine: 'cryo_alpine',
  storm_desert: 'arid_sand', arid_desert: 'arid_sand', volcanic_geothermal: 'geothermal_ash', dragon_wild: 'geothermal_ash',
  mist_coast: 'arcane_mist', magical_forest_coast: 'arcane_mist', rainforest: 'humid_mire', necrotic_swamp: 'humid_mire',
  tropical_marine: 'marine_archipelago', temperate_plain: 'temperate_open', steppe: 'temperate_open'
});
const THERMAL_INERTIA_BY_FAMILY = Object.freeze({
  marine_archipelago: 0.35, humid_mire: 0.40, arcane_mist: 0.48, temperate_open: 0.58,
  geothermal_ash: 0.60, cryo_alpine: 0.65, arid_sand: 0.75
});
const CELSIUS_SPLINE_KNOTS = [[0, -36], [12, -16], [20, -5], [24, 0], [40, 10], [60, 22], [80, 35], [100, 46]];
const clampEnvAxis = value => Math.max(0, Math.min(100, value));
const NO_ENV_ANOMALIES = Object.freeze({ temp: 0, moist: 0, mana: 0, wind: 0, current: 0, tags: Object.freeze([]) });

function readPhenologySiteTags(location = {}) {
  const region = REGION_BY_ID[location.regionId];
  const candidate = SUBREGION_BY_ID[location.subRegionId];
  const subRegion = candidate?.regionId === region?.id ? candidate : undefined;
  if (Array.isArray(location.siteTags)) return { region, subRegion, tags: new Set(location.siteTags) };
  const regionTags = region?.tags || [];
  const tags = new Set(subRegion ? [...regionTags.filter(tag => INHERITABLE_REGION_TAGS.has(tag)), ...subRegion.tags] : regionTags);
  for (const [tag, present] of Object.entries(location.microTags || {})) {
    if (!present || (subRegion && ['forest', 'coast', 'swamp'].includes(tag))) continue;
    tags.add(tag);
  }
  const leafRaw = String(location.raw || '').split(/[-·]/).pop() || '';
  if (GEO_SITE_TERRAIN_PATTERNS.coast.test(leafRaw)) tags.add('coast');
  if (GEO_SITE_TERRAIN_PATTERNS.swamp.test(leafRaw)) tags.add('swamp');
  return { region, subRegion, tags };
}

function resolveSafetySite(location = {}) {
  const region = REGION_BY_ID[location.regionId];
  const sub = SUBREGION_BY_ID[location.explicitSubRegionId || location.subRegionId];
  const landmark=location.landmark;
  const siteRaw=String(location.safetyRaw ?? location.raw ?? '');
  const raw=landmark&&landmark.kind!=='marker' ? (sub?.name||'') : siteRaw;
  // Display/forecast proxies receive a canonical location distinct from the player's raw leaf.
  const parts = raw.split(/[-－·—>＞/／,，、;；\s]+/).filter(Boolean);
  const macroNames = [region?.name, region?.shortName, ...(region?.adminRegions || [])];
  const royalAlias = region?.id === 'elven_court' && /^(卢森提亚|卢泰西亚)$/.test(raw);
  const isMacro = !royalAlias && parts.length>0 && parts.every(part=>macroNames.includes(part));
  const selectedSub = sub && sub.regionId === region?.id && (location.explicitSubRegionId || (!isMacro &&
    (royalAlias || [sub.name, sub.shortName, sub.id, ...sub.keywords].some(name=>name && !macroNames.includes(name) && raw.includes(name)) || sub !== region.subRegions[0]))) ? sub : null;
  const localParts = parts.filter(part=>!macroNames.includes(part) || royalAlias);
  const leaf = localParts.at(-1) || '';
  const finalTerrain = LOCALITY_INDOOR.test(leaf) && !SAFETY_NATURAL_LEAF.test(leaf) ? localParts.at(-2) || leaf : leaf;
  const explicitOutdoors = GEO_SITE_TERRAIN_PATTERNS.outdoorsSuffix.test(leaf)
    && location.isOutdoor !== false && !LOCALITY_INDOOR.test(leaf);
  const natural = explicitOutdoors || SAFETY_NATURAL_LEAF.test(finalTerrain) || (/湖(?:畔|面)?$/.test(finalTerrain) && !/城|京|镇/.test(finalTerrain));
  const tags = new Set([...(selectedSub?.tags || []), ...(location.tags || [])]);
  const biomes = [...new Set([
    ...biomeLexScan(raw, [...tags]),
    ...[...tags].flatMap(tag => biomeLexScan(tag))
  ])];
  const microTags = location.microTags || {};
  for (const tag of ['indoor','alley','river','lake','water']) if (microTags[tag]) tags.add(tag);
  if (location.isOutdoor === false || LOCALITY_INDOOR.test(raw)) tags.add('indoor');
  if (LOCALITY_ALLEY.test(leaf)) tags.add('alley');
  if (LOCALITY_CHURCH.test(leaf)) tags.add('church');
  if (GEO_SITE_TERRAIN_PATTERNS.road.test(leaf)) tags.add('road');
  if (GEO_SITE_TERRAIN_PATTERNS.battlefield.test(finalTerrain)) tags.add('battlefield');
  if (GEO_SITE_TERRAIN_PATTERNS.deepSwamp.test(finalTerrain)) tags.add('swamp');
  const core = SAFETY_CITY_CORES.has(selectedSub?.id) && !(/漂流环礁|烁露林/.test(leaf));
  const named = SAFETY_SETTLEMENTS[selectedSub?.id]?.test(localParts.join('-'));
  const settlement = landmark&&landmark.kind!=='marker' ? landmark.kind==='town' : !natural && (royalAlias || core || named || LOCALITY_CITY.test(leaf) || LOCALITY_ALLEY.test(leaf) ||
    LOCALITY_CHURCH.test(leaf) || ['city','port','academy','church'].some(tag=>tags.has(tag)) && Boolean(selectedSub || location.tags));
  if (settlement) tags.add('city');
  else if (natural || landmark&&landmark.kind!=='marker') { tags.delete('city'); tags.delete('church'); tags.delete('academy'); }
  const exposed = natural || ['battlefield','swamp','exile','undead','ash'].some(tag=>tags.has(tag));
  const gateMode = location.sanctuary || landmark?.sanctuary || /结界圣域/.test(siteRaw) ? 'sanctuary' : settlement || ((!landmark||landmark.kind==='marker')&&tags.has('indoor')&&!exposed) ? 'city' : 'wild';
  const maxSize = gateMode === 'city' || NARROW_TAGS.some(tag=>tags.has(tag)) ? 'medium' : !selectedSub || OPEN_TAGS.some(tag=>tags.has(tag)) ? 'colossal' : 'large';
  const locals = Object.keys(LOCAL_SAFETY).filter(tag=>tags.has(tag));
  const legacyEq=Math.max(10, clampEnvAxis((REGION_SAFETY[location.regionId] ?? 50) + locals.reduce((sum,tag)=>sum+LOCAL_SAFETY[tag],0) + (tags.has('indoor')?8:0)));
  const matched=Object.entries(getEffectiveGeo().settlementSafetyPatches).filter(([name,p])=>p.subRegionId===selectedSub?.id&&siteRaw.includes(name)).sort((a,b)=>b[0].length-a[0].length)[0]?.[1];
  const court=selectedSub?.id==='storm_desert_behemoth';
  const courtSafety=court?(named&&!natural?88:/巡天王庭|巡天巨兽/.test(siteRaw)?74:64):undefined;
  const baseEquilibrium=matched?.safety ?? (court&&selectedSub.safetyBaseOverride===64?courtSafety:selectedSub?.safetyBaseOverride) ?? legacyEq;
  const equilibrium=gateMode==='sanctuary'?100:landmark?.safetyMode==='delta'?Math.max(5,Math.min(96,baseEquilibrium+landmark.safetyValue)):
    landmark?.safetyMode==='override'?Math.max(5,Math.min(96,landmark.safetyValue)):baseEquilibrium;
  const siteKey = [location.regionId || 'unknown',selectedSub?.id || 'macro',gateMode,tags.has('indoor')?'in':'out',locals.join(','),
    ...(landmark?[landmark.id,landmark.kind,landmark.safetyMode,landmark.safetyValue,baseEquilibrium]:[])].join('/');
  return { siteKey, baseEquilibrium, equilibrium, gateMode, maxSize, selectedSub, tags, biomes };
}

function stepSiteSafety({ site, slot, prior, weather, hasDisaster, localKind, weatherSafetyDelta, eligibleImpulses = [] }) {
  const eq = site.equilibrium;
  const key = site.siteKey;
  const ambient = site.gateMode === 'sanctuary' ? 0 : (weather?.kind === 'storm' ? -12 : weather?.kind === 'rain' ? -4 : weather?.kind === 'snow' ||
    (weather?.kind === 'wind' && weather.icon === 'sand_heat') ? -5 : 0) + (Number.isFinite(weatherSafetyDelta) ? weatherSafetyDelta :
      (hasDisaster || weather?.kind === 'disaster' ? -28 : 0) + (localKind === 'grace' ? 8 : 0));
  const valid = prior?.v === 1 && key === prior.key && Number.isSafeInteger(slot) && Number.isSafeInteger(prior.slot) && slot >= prior.slot &&
    [prior.core,prior.eq,prior.ambient,prior.slotBase].every(Number.isFinite) && prior.core >= 0 && prior.core <= 100 && prior.eq >= 0 && prior.eq <= 100 &&
    clampEnvAxis(prior.slotBase + prior.ambient) === prior.core;
  const gap = valid ? slot - prior.slot : 0;
  const slotBase = site.gateMode === 'sanctuary' ? 100 : (valid ? (gap ? eq + (prior.core-prior.eq)*EQUILIBRIUM_RETENTION**gap : prior.slotBase) : eq) +
    (valid ? eligibleImpulses.reduce((sum,value)=>Number.isFinite(value)?sum+value:sum,0) : 0);
  return Object.freeze({v:1,key,slot,eq,core:clampEnvAxis(slotBase+ambient),ambient,slotBase});
}

function projectSiteSafety(view, value) {
  const eq = view.ecology.safetyEquilibrium;
  const gate = view.ecology.gateMode;
  const equilibrium=Number.isFinite(eq)?eq:resolveSafetySite(view.location).equilibrium;
  const safety = gate === 'sanctuary' ? 100 : clampEnvAxis(Number.isFinite(value) ? value : equilibrium);
  const habitatSafety = clampEnvAxis(gate === 'city' ? Math.max(equilibrium-18,safety) : safety);
  return Object.freeze({...view,axes:Object.freeze({...view.axes,safety}),ecology:Object.freeze({...view.ecology,safetyEquilibrium:equilibrium,habitatSafety})});
}

function resolveTurnSafety(view, history, msgId, inspection) {
  const slot = view.time?.totalSlots;
  const site = resolveSafetySite(view.location);
  if (inspection) {
    inspection.biomes = site.biomes;
    inspection.siteBase = site.baseEquilibrium;
  }
  const previous = Number.isSafeInteger(msgId) && Array.isArray(history) ? history.reduce((latest,row)=>{
    const floor=row?.msgId==null||row.generated===false?NaN:Number(row.msgId);
    return Number.isSafeInteger(floor)&&floor>=0&&floor<msgId&&(latest==null||floor>Number(latest.msgId))?row:latest;
  },null) : null;
  const prior = previous?.safetyState;
  const eligibleImpulses = [];
  const seen = new Set();
  const previousSlot = previous?.snapshot?.time?.totalSlots;
  if (prior?.key === site.siteKey && (previousSlot == null || previousSlot === prior.slot) && slot >= prior.slot) {
    if (slot <= prior.slot+8) eligibleImpulses.push((SAFETY_ENCOUNTER_SHOCK[previous.encounterBand] || 0)*EQUILIBRIUM_RETENTION**Math.max(0,slot-prior.slot-1));
    for (const effect of Array.isArray(previous.crossTickEffects)?previous.crossTickEffects:[]) {
      if (effect?.axis !== 'axis.safety' || effect.siteKey !== site.siteKey || effect.sourceFloor !== Number(previous.msgId) || !effect.id || seen.has(effect.id) ||
        !Number.isFinite(effect.offset) || !Number.isSafeInteger(effect.createdAt) || effect.createdAt !== prior.slot || !Number.isSafeInteger(effect.expiresAt) ||
        slot < effect.createdAt || slot > effect.expiresAt) continue;
      seen.add(effect.id);
      eligibleImpulses.push(effect.offset*EQUILIBRIUM_RETENTION**Math.max(0,slot-effect.createdAt-1));
    }
  }
  const state = stepSiteSafety({site,slot,prior:previousSlot != null && previousSlot !== prior?.slot ? null : prior,
    weather:view.weather,hasDisaster:view.hasDisaster,localKind:view.localSurpriseKind,weatherSafetyDelta:view.weatherSafetyDelta,eligibleImpulses});
  const delta = Number.isFinite(view.safetyViewDelta) ? view.safetyViewDelta : 0;
  return {state:Number.isSafeInteger(slot)?state:undefined,view:projectSiteSafety({...view,ecology:{...view.ecology,safetyEquilibrium:site.equilibrium,
    gateMode:site.gateMode,maxSize:site.maxSize}}, state.core+delta)};
}

function readEnvironmentSafety(location, tags, weather, hasDisaster) {
  return stepSiteSafety({site:resolveSafetySite(location),weather,hasDisaster}).core;
}

function readEnvironmentIntensity(weather, axes) {
  const thermal = 2 * Math.abs((axes.effectiveTemp ?? axes.temperature ?? 50) - 50);
  const moisture = 2 * Math.abs((axes.effectiveMoist ?? axes.moisture ?? 50) - 50);
  return clampEnvAxis(0.35 * thermal + 0.2 * moisture + 0.45 * (ENVIRONMENT_WEATHER_SEVERITY[weather?.kind] ?? 5));
}

function readEnvironmentTime(time = {}) {
  const { year, month, day, canonicalDay, weekdayChar, festival, hour, minute, hasExplicitClock, totalDays, totalSlots, periodId, seasonIndex, season } = time;
  return Object.freeze({
    year, month, day, totalDays, totalSlots, periodId, seasonIndex, season,
    ...(canonicalDay !== undefined ? { canonicalDay } : {}),
    ...(weekdayChar !== undefined ? { weekdayChar } : {}),
    ...(festival !== undefined ? { festival } : {}),
    ...(hour !== undefined ? { hour } : {}),
    ...(minute !== undefined ? { minute } : {}),
    ...(hasExplicitClock !== undefined ? { hasExplicitClock } : {})
  });
}

function readEnvironmentAxes(axes = {}) {
  return Object.freeze({ temperature: axes.effectiveTemp ?? axes.temperature ?? axes.temp,
    moisture: axes.effectiveMoist ?? axes.moisture ?? axes.moist, mana: axes.effectiveMagic ?? axes.mana ?? axes.magic });
}

function readEnvironmentWeather(base = {}) {
  const { kind, label, icon, whiteNight, justCleared, overrideBy, overriddenFrom } = typeof base === 'string' ? { kind: base } : base;
  return Object.freeze({ kind, label, icon, whiteNight: Boolean(whiteNight), ...(justCleared ? { justCleared } : {}), ...(overrideBy ? { overrideBy, overriddenFrom } : {}) });
}

function habitatReadings(location, region, intensity, hasDisaster, effectivePeriod, site) {
  const {selectedSub,tags}=site;
  const raw=location.safetyRaw ?? location.raw;
  return Object.freeze({
    safetyEquilibrium: site.equilibrium,
    habitatIntensity: clampEnvAxis(intensity + (hasDisaster ? 40 : 0)),
    gateMode: site.gateMode,
    hasWater: Boolean(location.isMaritime || WATER_LOCATION.test(raw) || WATER_TAGS.some(tag => tags.has(tag) || (!selectedSub && region?.tags.includes(tag)))),
    maxSize: site.maxSize,
    effectivePeriod
  });
}

// Copy before freezing: callers own their floor records and may reuse or edit them after projection.
function frozenEnvironmentCopy(value) {
  if (!value || typeof value !== 'object') return value;
  return Object.freeze(Array.isArray(value) ? value.map(frozenEnvironmentCopy)
    : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, frozenEnvironmentCopy(v)])));
}

function buildStandardEnvironment(input = {}, overrides = {}) {
  const snap = input.snapshot || input;
  const old = snap.environment || snap.currentRegion?.environment || snap;
  const loc = { ...(old.location || snap.location), ...overrides.location };
  const regionId = overrides.regionId || overrides.location?.regionId || loc.regionId || old.regionId || old.region?.id || snap.currentRegion?.id;
  const row = snap.currentRegion?.id === regionId ? snap.currentRegion : snap.regions?.[regionId];
  const explicitSub = overrides.subRegionId || old.subRegionId || loc.explicitSubRegionId || (!old.location && !snap.location && (snap.currentSubRegion?.id || row?.activeSubRegionId));
  const subRegionId = explicitSub || loc.subRegionId || snap.currentSubRegion?.id || row?.activeSubRegionId;
  const subRow = snap.currentSubRegion?.id === subRegionId ? snap.currentSubRegion : row?.subRegions?.find(s => s.id === subRegionId);
  const local = subRow || row || {};
  const location = { raw: loc.raw || '', regionId, subRegionId, isOutdoor: loc.isOutdoor !== false,
    isMaritime: Boolean(loc.isMaritime), sanctuary: Boolean(loc.sanctuary), microTags: frozenEnvironmentCopy(loc.microTags || {}) };
  if (explicitSub) location.explicitSubRegionId = explicitSub;
  else if(loc.geoScopeSubRegionId===null)location.geoScopeSubRegionId=null;
  if(loc.ambiguousLocation&&!explicitSub)location.ambiguousLocation=true;
  if(loc.isolatedSky&&subRegionId===loc.subRegionId)location.isolatedSky=true;
  if(loc.landmark&&subRegionId===loc.subRegionId){location.landmark=frozenEnvironmentCopy(loc.landmark);location.isCustomSettlement=loc.isCustomSettlement===true;}
  if (overrides.subRegionId && overrides.subRegionId!==loc.subRegionId && overrides.location?.raw==null) {
    location.safetyRaw=SUBREGION_BY_ID[overrides.subRegionId]?.name;
  } else if (loc.safetyRaw && overrides.location?.raw==null) location.safetyRaw = loc.safetyRaw;
  if (loc.tags || old.tags || overrides.tags) location.tags = Object.freeze([...new Set([...(loc.tags || []), ...(old.tags || []), ...(overrides.tags || [])])]);
  const { region, tags } = readPhenologySiteTags(location);
  const dt = { ...snap.time, ...old.time, ...overrides.time };
  for (const key of ['periodId', 'month', 'day', 'canonicalDay', 'weekdayChar', 'festival', 'hour', 'minute', 'hasExplicitClock', 'seasonIndex', 'season', 'totalSlots']) {
    const nextVal = overrides[key] ?? overrides.time?.[key] ?? old[key] ?? dt[key];
    if (nextVal !== undefined) dt[key] = nextVal;
  }
  if (dt.seasonIndex == null && dt.month >= 1 && dt.month <= 12) dt.seasonIndex = Math.floor((dt.month - 1) / 3);
  const time = readEnvironmentTime(dt);
  const simulationVersion = overrides.simulationVersion ?? old.simulationVersion ?? snap.simulationVersion;
  const climate = readEnvironmentAxes(old.axes || local.axes || old);
  const changedAxes = readEnvironmentAxes(overrides.axes || {});
  const axes = { temperature: clampEnvAxis(changedAxes.temperature ?? climate.temperature ?? 50),
    moisture: clampEnvAxis(changedAxes.moisture ?? climate.moisture ?? 50), mana: clampEnvAxis(changedAxes.mana ?? climate.mana ?? 50) };
  const physical = environmentCelsius(axes, location, time, simulationVersion);
  Object.assign(axes, { celsius: physical.celsius, celsiusDisplay: physical.display });
  const weather = readEnvironmentWeather(overrides.base || overrides.weather || old.base || old.weather || local.base || {});
  const specialKind = overrides.special?.kind ?? overrides.specialKind ?? old.specialKind ?? old.special?.kind ?? local.special?.kind ?? null;
  const disasterStage=overrides.disasterStage ?? old.disasterStage ?? local.special?.stage;
  const weatherSafetyDelta=overrides.weatherSafetyDelta ?? old.weatherSafetyDelta;
  const weatherEffects=overrides.weatherEffects ?? old.weatherEffects;
  const hasDisaster = disasterStage !== '平息' && Boolean(weather.kind === 'disaster' || specialKind === 'disaster' || (overrides.hasDisaster ?? old.hasDisaster ?? (!subRow && row?.hasDisaster)));
  const intensity = readEnvironmentIntensity(weather, axes);
  const recalculating = Object.keys(overrides).length > 0;
  const site = resolveSafetySite(location);
  location.isOutdoor=!site.tags.has('indoor');
  if(site.tags.has('city')) tags.add('city');
  else {tags.delete('city');tags.delete('citySquare');}
  location.siteTags = Object.freeze([...tags]);
  const localSurpriseKind = overrides.localSurprise?.kind ?? overrides.localSurpriseKind ?? old.localSurprise?.kind ?? old.localSurpriseKind ?? snap.localSurprise?.kind ?? null;
  const naturalSafety = stepSiteSafety({site,weather,hasDisaster,localKind:localSurpriseKind,weatherSafetyDelta}).core;
  const explicitSafety = overrides.axes?.safety ?? (!recalculating ? old.axes?.safety ?? old.safety : undefined);
  const safetyViewDelta = Number.isFinite(explicitSafety) ? clampEnvAxis(explicitSafety)-naturalSafety : (old.safetyViewDelta ?? 0);
  const explicitIntensity = overrides.axes?.intensity ?? (!recalculating ? old.axes?.intensity ?? old.intensity : null);
  axes.intensity = Number.isFinite(explicitIntensity) ? clampEnvAxis(explicitIntensity) : intensity;
  const sky = { ...snap.celestial, ...old.celestial, ...overrides.celestial };
  const celestial = frozenEnvironmentCopy({ ...sky, eternalNight: Boolean(overrides.eternalNight ?? sky.eternalNight ?? old.eternalNight ?? snap.eternalNight),
    arcticWhiteNight: Boolean(sky.arcticWhiteNight ?? old.whiteNight), cometPeak: Boolean(sky.cometPeak), meteorPeak: Boolean(sky.meteorPeak),
    blueMoon: Object.freeze({ ...sky.blueMoon, manaTide: sky.blueMoon?.manaTide ?? old.manaTide, manaEbb: sky.blueMoon?.manaEbb ?? old.manaEbb }) });
  const period = celestial.eternalNight ? 'night' : weather.whiteNight || celestial.arcticWhiteNight ? 'noon' : time.periodId;
  const ecology = habitatReadings(location, region, intensity, hasDisaster, period, site);
  const subWeathers = overrides.subRegionWeather || old.subRegionWeather || Object.fromEntries((row?.subRegions || []).filter(s => s.base).map(s => [s.id, s.base]));
  const subRegionWeather = Object.freeze(Object.fromEntries(Object.entries(subWeathers).map(([id, base]) => [id, readEnvironmentWeather(base)])));
  const anomalies = overrides.anomalies || old.anomalies;
  return projectSiteSafety({ schemaVersion: 1, ...(simulationVersion === 3 ? {simulationVersion} : {}), seed: old.seed ?? snap.seed ?? 'astaria-default', location: Object.freeze(location), time, axes: Object.freeze(axes), safetyViewDelta, timeSource:overrides.timeSource ?? old.timeSource ?? snap.timeSource,
    timeProvisional:overrides.timeProvisional ?? old.timeProvisional ?? snap.timeProvisional,
    weather, ecology, subRegionWeather, celestial, hasDisaster, specialKind,
    ...(disasterStage ? {disasterStage} : {}),
    ...(Number.isFinite(weatherSafetyDelta) ? {weatherSafetyDelta} : {}),
    ...(Array.isArray(weatherEffects) && weatherEffects.length ? {weatherEffects:frozenEnvironmentCopy(weatherEffects)} : {}),
    anomalies: anomalies ? frozenEnvironmentCopy({ ...NO_ENV_ANOMALIES, ...anomalies }) : NO_ENV_ANOMALIES,
    localSurpriseKind,
    droughtWarn: Boolean(old.droughtWarn ?? row?.droughtWarn),
    forecastNext: old.forecastNext || snap.forecastNext || row?.forecastNext,
    forecastNextKind: (old.forecastNext || snap.forecastNext || row?.forecastNext)?.[0]?.weather?.kind || old.forecastNextKind || '' }, Number.isFinite(explicitSafety) ? explicitSafety : naturalSafety+safetyViewDelta);
}

// Earlier live snapshots used the v1 marker before ecology existed. Complete live/compact views
// take the identity path; an explicit what-if evaluation always allocates a new detached view.
function normalizeEnvironmentView(input = {}, overrides) {
  const snap = input.snapshot || input;
  const view = snap.environment || snap.currentRegion?.environment || snap;
  if ((!overrides || !Object.keys(overrides).length) && view.schemaVersion === 1 && view.axes && view.ecology && view.location && view.time) return view;
  return buildStandardEnvironment(snap, overrides || {});
}

function environmentOf(input) { return normalizeEnvironmentView(input); }

const ENVIRONMENT_EFFECT_AXES = Object.freeze(['temperature', 'moisture', 'mana', 'intensity']);
const ENVIRONMENT_EFFECT_SLOTS = Object.freeze(['heat', 'cold', 'drought', 'mana', 'imbalance']);
function isEnvironmentCrossTickAxis(axis) {
  return typeof axis === 'string' && (axis === 'axis.safety' ||
    (axis.startsWith('axis.') && ENVIRONMENT_EFFECT_AXES.includes(axis.slice(5))) ||
    (axis.startsWith('slot.') && ENVIRONMENT_EFFECT_SLOTS.includes(axis.slice(5))));
}
function buildBlackboardBase({ snapshot = {}, history = [], extensions = null, inspection } = {}) {
  const raw = normalizeEnvironmentView(snapshot);
  const safety = Number.isSafeInteger(snapshot.msgId) ? resolveTurnSafety(raw,history,snapshot.msgId,inspection) : {view:raw};
  const environment = safety.view;
  const totalSlots = Number(environment.time?.totalSlots ?? snapshot.time?.totalSlots ?? 0);
  const effects = [];
  for (const floor of Array.isArray(history) ? history : []) {
    if (floor?.generated === false) continue;
    if (Number.isSafeInteger(snapshot.msgId) && !(floor?.msgId != null && Number(floor.msgId) < snapshot.msgId)) continue;
    for (const effect of Array.isArray(floor?.crossTickEffects) ? floor.crossTickEffects : []) {
      const expiresAt = Number(effect?.expiresAt);
      if (Number.isFinite(expiresAt) && expiresAt >= totalSlots && isEnvironmentCrossTickAxis(effect.axis) && effect.axis !== 'axis.safety' && Number.isFinite(effect.offset)) effects.push(effect);
    }
  }
  const activeCrossTickEffects = effects.sort((a,b)=>Number(a.createdAt||0)-Number(b.createdAt||0)||String(a.id||'').localeCompare(String(b.id||'')));
  const offsets = Object.create(null);
  for (const effect of activeCrossTickEffects) offsets[effect.axis] = (offsets[effect.axis] || 0) + Number(effect.offset);
  const axes = { ...environment.axes };
  for (const axis of ENVIRONMENT_EFFECT_AXES) if (Number.isFinite(offsets[`axis.${axis}`])) axes[axis] = clampEnvAxis(axes[axis] + offsets[`axis.${axis}`]);
  const ecology = { ...environment.ecology };
  const projected = frozenEnvironmentCopy({ ...environment, axes, ecology });
  const sourcePressure = snapshot.phenologyState?.slots || snapshot.pressure || {};
  const slotValues=Object.fromEntries(ENVIRONMENT_EFFECT_SLOTS.map(key=>[key,Number(sourcePressure[key]?.value??sourcePressure[key]??0)]));
  for(const [axis,value] of Object.entries(offsets))if(axis.startsWith('slot.')&&Object.hasOwn(slotValues,axis.slice(5)))slotValues[axis.slice(5)]=Math.max(0,Math.min(155,slotValues[axis.slice(5)]+value));
  const pressure = Object.freeze(slotValues);
  const projectedEcology = projected.ecology;
  const projectedAtmosphere = projected.atmosphere;
  const prevPhenomena = [...new Set((Array.isArray(history)?history:[]).filter(row=>row?.generated!==false&&Number(row?.msgId)<Number(snapshot.msgId??Infinity)).slice(-3).flatMap(row=>row.phenomenaPicked||[]))];
  return Object.freeze({ safetyState:safety.state, base:Object.freeze({environment:projected,pressure}), ecology:projectedEcology, atmosphere:projectedAtmosphere,
    activeCrossTickEffects:Object.freeze(activeCrossTickEffects.map(effect=>Object.freeze({ ...effect }))), prevPhenomena:Object.freeze(prevPhenomena) });
}
function projectLegacyEnvView(blackboard) {
  const source=blackboard?.base?.environment || {};
  return frozenEnvironmentCopy(Object.fromEntries(['axes','ecology','weather','location','time','timeSource','timeProvisional','celestial','hasDisaster','extraAxes'].filter(key=>source[key]!==undefined).map(key=>[key,source[key]])));
}

function environmentSeasonIndex(time) {
  return Number.isInteger(time.seasonIndex) ? Math.max(0, Math.min(3, time.seasonIndex))
    : time.month >= 1 && time.month <= 12 ? Math.floor((time.month - 1) / 3)
      : Number.isSafeInteger(time.totalSlots) ? Math.floor(((Math.floor(time.totalSlots / 4) % 360 + 360) % 360) / 90) : 0;
}

// Calendar labels stay discrete; the physical normal is continuous around the four mid-season anchors.
function envSeasonalNormal(region, time, opts = {}) {
  const seasonal = region?.seasonal;
  if (!seasonal || opts.simulationVersion !== 3) return seasonal?.[environmentSeasonIndex(time)] || [50, 50, 50];
  const day = time.month >= 1 && time.month <= 12 ? (time.month - 1) * 30 + Math.min(30,time.canonicalDay ?? time.day ?? 15) - .5
    : Number.isSafeInteger(time.totalSlots) ? ((Math.floor(time.totalSlots / 4) % 360 + 360) % 360) + .5 : environmentSeasonIndex(time) * 90 + 45;
  const blend = (d, axis) => {
    const u = ((d - 45) % 360 + 360) % 360 / 90;
    const i = Math.floor(u), h = (1 - Math.cos(Math.PI * (u - i))) / 2;
    return (1-h)*seasonal[i][axis] + h*seasonal[(i+1)%4][axis];
  };
  const sub=SUBREGION_BY_ID[opts.subRegionId];
  const maritime = (sub?.tags ?? region.tags)?.some(tag=>tag==='coast'||tag==='ocean');
  const temperate = ['temperate_plain','steppe','mist_coast','magical_forest_coast'].includes(region.climateType)
    && !(sub?.tags ?? region.tags)?.some(tag=>['arctic','arctic_edge','cold','snowfield'].includes(tag));
  const avg = maritime && temperate ? (seasonal[0][0]+seasonal[1][0]+seasonal[2][0]+seasonal[3][0])/4 : null;
  return [avg===null?blend(day,0):avg+.85*(blend(day-12,0)-avg),blend(day,1),blend(day,2)];
}

function envSiteAxisBias(subRegion, simulationVersion) {
  const delta=subRegion?.axisDelta;
  return simulationVersion===3&&subRegion?.id==='augustium_raven' ? {temp:5,moist:8,magic:2} : delta || {};
}

function projectPhysicalTempC(snapshot = {}) {
  const { axes, location, time, simulationVersion } = normalizeEnvironmentView(snapshot);
  return environmentCelsius(axes, location, time, simulationVersion);
}

function environmentCelsius(axes, location, time, simulationVersion) {
  const { region, subRegion } = readPhenologySiteTags(location);
  const siteRegion=effGeoRegionForSite(region,subRegion);
  const base = clampEnvAxis(envSeasonalNormal(siteRegion,time,{simulationVersion,subRegionId:subRegion?.id})[0] + (envSiteAxisBias(subRegion,simulationVersion).temp || 0));
  const family = CLIMATE_FAMILY_BY_TYPE[effGeoRegionForSite(region,subRegion)?.climateType] || 'temperate_open';
  const effective = axes.temperature;
  const calibratedAxis = location.sanctuary ? 40 + (21 - 10) * (60 - 40) / (22 - 10)
    : clampEnvAxis(base + THERMAL_INERTIA_BY_FAMILY[family] * ((Number.isFinite(effective) ? effective : base) - base));
  const upper = CELSIUS_SPLINE_KNOTS.findIndex(([x], index) => index > 0 && calibratedAxis <= x);
  const [x0, y0] = CELSIUS_SPLINE_KNOTS[upper - 1];
  const [x1, y1] = CELSIUS_SPLINE_KNOTS[upper];
  const c = location.sanctuary ? 21 : y0 + (y1 - y0) * (calibratedAxis - x0) / (x1 - x0);
  const celsius = calibratedAxis > 24 ? Math.max(0.1, Math.round(c * 10) / 10) : Math.round(c * 10) / 10 + 0;
  return { celsius, display: `${Math.round(c)}°C`, calibratedAxis };
}

function createEnvironmentExtensionRegistry() {
  const providers = new Map();
  const dimensions = new Map();
  const modifiers = new Map();
  const sanctuaryTextPatches = new Map(), phenologyTextPatches = new Map();
  let worldbookText = {}, resolvedText;
  function registerText(table, normalize, id, spec) {
    if (!/^[a-z][a-z0-9_]*$/.test(id || '') || !spec || typeof spec !== 'object' || Array.isArray(spec)) {
      throw new TypeError('Invalid environment text extension');
    }
    const patch = normalize(spec);
    table.set(id, patch);
    resolvedText = null;
    return () => {
      if (table.get(id) !== patch) return false;
      resolvedText = null;
      return table.delete(id);
    };
  }
  function resolveText(table, patch, bookPatch) {
    let output = patch;
    for (const id of [...table.keys()].sort()) output = mergeEnvironmentTextPatches(output, table.get(id));
    // Worldbooks describe the active world; extension registrations supply defaults.
    return mergeEnvironmentTextPatches(output, bookPatch || {});
  }
  function getEnvironmentText() {
    return resolvedText ||= frozenEnvironmentCopy({
      sanctuary: resolveText(sanctuaryTextPatches, {}, worldbookText.sanctuary),
      phenology: resolveText(phenologyTextPatches, {}, worldbookText.phenology)
    });
  }
  function register(table, spec, method) {
    if (!/^[a-z][a-z0-9_]*$/.test(spec?.id || '') || typeof spec[method] !== 'function') throw new TypeError('Invalid environment extension');
    const descriptor = Object.freeze({ ...spec });
    table.set(spec.id, descriptor);
    return () => table.get(spec.id) === descriptor && table.delete(spec.id);
  }
  function sampleAnomalies(seed, time, location) {
    if (!providers.size) return null;
    const totals = { ...NO_ENV_ANOMALIES, tags: [] };
    const number = value => Number.isFinite(value) ? value : 0;
    for (const id of [...providers.keys()].sort()) {
      const sample = providers.get(id).sampleAnomalies(seed, frozenEnvironmentCopy(time), frozenEnvironmentCopy(location)) || {};
      totals.temp += number(sample.tempDelta);
      totals.moist += number(sample.moistDelta);
      totals.mana += number(sample.manaDelta);
      totals.wind += number(sample.windVector?.x ?? sample.windVector);
      totals.current += number(sample.currentDelta);
      if (typeof sample.oceanCurrentTag === 'string' && !totals.tags.includes(sample.oceanCurrentTag)) totals.tags.push(sample.oceanCurrentTag);
    }
    return frozenEnvironmentCopy(totals);
  }
  return Object.freeze({ sampleAnomalies, getEnvironmentText,
    setWorldbookEnvironmentText(config) {
      worldbookText = { sanctuary: normalizeSanctuaryTextPatch(config?.sanctuary), phenology: normalizePhenologyTextPatch(config?.phenology) };
      resolvedText = null;
    },
    overrideSanctuaryConfig: (id, spec) => registerText(sanctuaryTextPatches, normalizeSanctuaryTextPatch, id, spec),
    registerPhenologyProjection: (id, spec) => registerText(phenologyTextPatches, normalizePhenologyTextPatch, id, spec),
    registerCirculationProvider: spec => register(providers, spec, 'sampleAnomalies'),
    registerEnvironmentModifier: spec => register(modifiers, spec, 'modify'),
    applyModifiers(raw, builtin, inspection) {
      return sealStandardEnvironmentView(raw, [builtin, ...[...modifiers.keys()].sort().map(id => modifiers.get(id).modify(raw))], inspection);
    },
    listDimensions: () => frozenEnvironmentCopy([...dimensions.values()].map(({ compute, ...meta }) => meta)),
    registerDimension(spec) {
      if (!Number.isFinite(spec?.min) || !Number.isFinite(spec?.max) || spec.min > spec.max) throw new TypeError('Invalid dimension bounds');
      return register(dimensions, spec, 'compute');
    },
    projectDimensions(view) {
      if (!dimensions.size) return view;
      const extraAxes = Object.fromEntries([...dimensions.keys()].sort().map(id => {
        const spec = dimensions.get(id);
        const value = spec.compute(view);
        return [id, Number.isFinite(value) ? Math.max(spec.min, Math.min(spec.max, value)) : null];
      }));
      return Object.freeze({ ...view, extraAxes: Object.freeze(extraAxes), extraAxisMeta: this.listDimensions() });
    }
  });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function axisTier(val) {
  if (val < 20) return -2;
  if (val < 40) return -1;
  if (val < 60) return 0;
  if (val < 80) return 1;
  return 2;
}


function dateFromTotalSlots(baseParsed, targetSlot) {
  const targetTotalDays = Math.floor(targetSlot / 4);
  const pIdx = ((targetSlot % 4) + 4) % 4;
  const deltaDays = targetTotalDays - baseParsed.totalDays;
  const d = addDays(baseParsed, deltaDays);
  const p = PERIODS[pIdx] || PERIODS[1];
  return Object.assign({}, d, {
    periodId: p.id,
    periodLabel: p.label,
    periodIndex: pIdx,
    hour: p.startHour + 1,
    minute: 0,
    hasExplicitClock: false,
    totalSlots: targetSlot
  });
}

/**
 * Compute continuous 0-100 3-axis state for a region up to `targetSlot` deterministically.
 */
function simulateRegionAxes(seed, region, baseParsed, targetSlot, opts) {
  return simulateRegionAxesRange(seed, region, baseParsed, targetSlot, targetSlot, opts)[0];
}

function simulateRegionAxesRange(seed, region, baseParsed, first, last, opts) {
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) throw new RangeError('Invalid climate slot range');
  const out = [];
  const eternalNight = Boolean(opts?.eternalNight);
  const w3=opts?.simulationVersion===3;
  for (let slot = first; slot <= last && slot < 0; slot++) {
    out.push(envProjectOffsets(seed, region, dateFromTotalSlots(baseParsed, slot), 50, 50, 50, 50, 50, opts));
  }
  // Replay each legacy epoch separately; the previous offset at a boundary
  // belongs to the NEW epoch's warm-up, not to the last emitted sample.
  for (let start = Math.max(0, first); start <= last;) {
    const epoch = Math.floor(start / 64) * 64;
    const end = Math.min(last, epoch + 63);
    let tempOff = 50, moistOff = 50, magicOff = 50;
    let stormHold=0, saturated=false;
    let dayRH=0, dayRT=0, dailyNormal, front=false;
    for (let slot = Math.max(0, epoch - 32); slot <= end; slot++) {
      const dt = dateFromTotalSlots(baseParsed, slot);
      const prevTempOff = tempOff, prevMoistOff = moistOff;
      const keyBase = `${seed}|${region.id}|${slot}`;
      if(w3 && (!dailyNormal||dt.periodIndex===0)){
        const dayKey=`${seed}|${region.id}|${dt.totalDays}|air-mass`;
        dayRT=rand01(`${dayKey}|T`)-.5;
        dayRH=rand01(`${dayKey}|W`)-.5;
        // Mark fronts before any within-day disturbance is drawn.
        const prevRT=rand01(`${seed}|${region.id}|${dt.totalDays-1}|air-mass|T`)-.5;
        front=Math.abs(dayRT-prevRT)>.82;
        dailyNormal=envSeasonalNormal(region,dt,opts);
      }
      const rT = rand01(keyBase + '|T');
      const rW = rand01(keyBase + '|W');
      const rM = rand01(keyBase + '|M');

      // A new saturated episode may hold for 1–2 more slots (2–3 in all).
      // The independent key never advances or changes the original T/W/M draws.
      const epochBoundary=slot>0&&slot%64===0;
      const held=saturated&&stormHold>0&&!epochBoundary;
      if(held)stormHold--;
      else if(saturated)moistOff-=22+Math.round(rW*12);
      if (tempOff <= 16) tempOff += 6;
      else if (tempOff >= 86) tempOff -= 6;

      const diurnal = dt.periodId === 'noon' ? 5 : (dt.periodId === 'night' ? -6 : (dt.periodId === 'morning' ? -2 : 0));
      const nightPenalty = eternalNight ? -8 : 0;
      const tDelta = (50 - tempOff) * 0.16 + diurnal + nightPenalty + (rT - 0.5) * 24;
      if(!w3)tempOff = clamp(tempOff + tDelta, 0, 100);
      else if(dt.periodIndex===0)tempOff=clamp(50+(tempOff-50)*.56+dayRT*46, 0, 100);
      // A bounded view-only perturbation: noon's minimum exceeds the maxima at dawn/night on stable days.
      // Neither the curve nor the front timing is ever added to the air-mass accumulator.
      const w3Temp= w3 ? tempOff + [-3,3,1,-3.5][dt.periodIndex] + (rT-.5)*[5,5,6,4][dt.periodIndex]
        + (front ? (dt.periodIndex-1.5)*dayRT*4 : 0) : tempOff;

      let wBias = 0;
      if (region.id === 'bernes_fog' && dt.month === 12) wBias = -10; // 雾晶港12月散雾
      if (eternalNight) wBias -= 3;
      const wDelta = (50 - moistOff) * 0.11 + wBias + (w3 ? dayRH*23+(rW-.5)*9 : (rW - 0.5) * 34);
      // A wet coast can reach storm weather below an offset of 84, while
      // saturated air over a desert need not produce a storm. Consider both
      // the offset flood line and the unmodified site's visible storm line.
      const [tempNormal,moistNormal]=dailyNormal||region.seasonal[dt.seasonIndex]||[50,50,50];
      const projectedTemp=clamp(tempNormal+(w3Temp-50)*.78+(eternalNight?-14:0)+(Number(opts?.axisBias?.temp)||0),0,100);
      const cold=projectedTemp<=24&&!['arid_desert','storm_desert'].includes(region.climateType);
      const stormLine=50+Math.ceil(((cold?82:84)-.5-moistNormal-(Number(opts?.axisBias?.moist)||0))/1.1);
      const bank=Math.max(1,Math.min(84,stormLine));
      const nextMoist=clamp(moistOff+wDelta,0,100);
      // Do not join independent warm-up histories across the epoch seam.
      moistOff=held?Math.max(nextMoist,bank):epochBoundary||saturated?Math.min(nextMoist,bank-1):nextMoist;
      if(!held)stormHold=0;
      if(!saturated&&moistOff>=bank&&rand01(`${keyBase}|storm-hold`)<.45){
        stormHold=rand01(`${keyBase}|storm-span`)<.5?1:2;
      }
      saturated=moistOff>=bank;

      let mTarget = 50;
      if (dt.canonicalDay === 15 || dt.canonicalDay === 16) mTarget = 90;
      else if (dt.canonicalDay === 30 || dt.canonicalDay === 1) mTarget = 12;
      const mDelta = (mTarget - magicOff) * (mTarget !== 50 ? 0.65 : 0.20) + (rM - 0.5) * 16;
      magicOff = clamp(magicOff + mDelta, 0, 100);

      if (slot >= start) {
        out.push(envProjectOffsets(seed, region, dt, w3Temp, moistOff, magicOff,
          slot === 0 ? tempOff : prevTempOff, slot === 0 ? moistOff : prevMoistOff, opts, dailyNormal, front));
      }
    }
    start = end + 1;
  }
  return out;
}

function envProjectOffsets(seed, region, targetDt, tempOff, moistOff, magicOff, prevTempOff, prevMoistOff, opts, dailyNormal, front = false) {
  const eternalNight = Boolean(opts?.eternalNight);
  const bias = opts?.axisBias;
  const anomalies = opts?.extension?.sampleAnomalies(opts.worldSeed ?? seed, targetDt, { regionId: region.id, subRegionId: opts.subRegionId });
  const seasonVec = dailyNormal || envSeasonalNormal(region,targetDt,opts);
  const biasT = bias ? (Number(bias.temp) || 0) : 0;
  const biasW = bias ? (Number(bias.moist) || 0) : 0;
  const biasM = bias ? (Number(bias.magic) || 0) : 0;
  const nightDelta = eternalNight ? -14 : 0;
  const tempDrift = (tempOff - 50) * 0.78;
  const moistDrift = (moistOff - 50) * 1.10;
  const magicDrift = (magicOff - 50) * 0.85;
  if (opts?.inspection) opts.inspection.climate = { normal: seasonVec, drift: [tempDrift, moistDrift, magicDrift],
    nightDelta, bias: [biasT, biasW, biasM], anomalies };
  const effectiveTemp = clamp(seasonVec[0] + tempDrift + nightDelta + biasT + (anomalies?.temp ?? 0), 0, 100);
  const effectiveMoist = clamp(seasonVec[1] + moistDrift + biasW + (anomalies?.moist ?? 0), 0, 100);
  const effectiveMagic = clamp(seasonVec[2] + magicDrift + biasM + (anomalies?.mana ?? 0), 0, 100);

  return {
    tempOff,
    moistOff,
    magicOff,
    tempTier: axisTier(effectiveTemp),
    moistTier: axisTier(effectiveMoist),
    magicTier: axisTier(effectiveMagic),
    effectiveTemp,
    effectiveMoist,
    effectiveMagic,
    prevMoistOff,
    prevTempOff,
    ...(opts?.simulationVersion===3 ? {front} : {}),
    ...(anomalies ? { anomalies } : {})
  };
}


function pickBaseWeather(seed, region, dt, axes, opts) {
  const slotDt = Number.isFinite(dt?.hour) && dt.hour < 5 && Number.isSafeInteger(dt.totalDays) && Number.isSafeInteger(dt.totalSlots)
    ? dateFromTotalSlots(dt, dt.totalSlots) : dt;
  const eternalNight = Boolean(opts && opts.eternalNight);
  const r = rand01(`${seed}|${region.id}|${slotDt.totalSlots}|base`);
  const whiteNight = !eternalNight && (slotDt.month === 5 || slotDt.month === 6) && slotDt.periodId === 'night' &&
    Boolean((opts && opts.whiteNight) || region.whiteNightRegion);
  const isNight = !whiteNight && (slotDt.periodId === 'night' || eternalNight);

  const wrapEternal = (res) => {
    if (Math.abs(axes.anomalies?.wind || 0) >= 15 && ['cloudy', 'clear'].includes(res.kind) && r < 0.5) res = { ...res, label: '起风', kind: 'wind', icon: 'wind' };
    if (whiteNight) {
      if (res.kind === 'clear') {
        return {
          label: axes.effectiveMoist < 40 ? '白夜清辉' : '极昼浅暮',
          kind: 'clear',
          icon: 'celestial',
          justCleared: Boolean(res.justCleared),
          ruleNote: '极北盛夏白夜浅暮'
        };
      }
      const cleanLbl = String(res.label || '')
        .replace(/晦暗星穹|暗夜星穹|晴朗星夜|清冽星夜|清朗夜空/g, '极昼浅暮')
        .replace(/微风晦夜/g, '浅暮微风')
        .replace(/暗云微风/g, '浅暮微云')
        .replace(/暗云/g, '浅暮薄云');
      return Object.assign({}, res, {
        label: cleanLbl,
        icon: res.icon === 'clear_night' ? 'celestial' : res.icon
      });
    }
    if (!eternalNight) return res;
    const prefix = '永夜·';
    const lbl = res.label.startsWith(prefix) ? res.label : (prefix + res.label);
    const icon = (res.icon === 'sun' || res.icon === 'partly') ? 'clear_night' : res.icon;
    return Object.assign({}, res, { label: lbl, icon });
  };

  // Hard law 1: Storm Desert 5-day guaranteed rain
  if (region.fiveDayRainRule && slotDt.totalDays % 5 === 4 && (slotDt.periodId === 'noon' || slotDt.periodId === 'dusk')) {
    return wrapEternal({
      label: r < 0.5 ? '阵雨' : '细雨',
      kind: 'rain',
      icon: 'rain',
      justCleared: false,
      ruleNote: '暴风沙漠五日一雨律'
    });
  }

  // Hard law 2: Arctic White Night (5-6月)
  if (whiteNight && axes.effectiveMoist < 72) {
    return wrapEternal({
      label: axes.effectiveMoist < 40 ? '白夜清辉' : '极昼浅暮',
      kind: 'clear',
      icon: 'celestial',
      justCleared: false,
      ruleNote: '极北盛夏白夜浅暮'
    });
  }

  const justCleared = axes.prevMoistOff >= 72 && axes.moistOff < 62;
  const coldMode = axes.effectiveTemp <= 24;
  const aridMode = region.climateType === 'arid_desert' || region.climateType === 'storm_desert';
  const m = axes.effectiveMoist;

  if (aridMode) {
    if (m < 24) return wrapEternal({ label: isNight ? (eternalNight ? '晦暗星穹' : '晴朗星夜') : (axes.effectiveTemp >= 78 ? '暴晒' : '碧空'), kind: 'clear', icon: isNight ? 'clear_night' : 'sun', justCleared });
    if (m < 40) return wrapEternal({ label: eternalNight ? '微风暗穹' : (r < 0.5 ? '晴微风' : '少云'), kind: 'clear', icon: isNight ? 'clear_night' : 'partly', justCleared });
    if (m < 56) return wrapEternal({ label: eternalNight ? '冷燥沉云' : '阴燥', kind: 'cloudy', icon: 'cloudy', justCleared });
    if (m < 72) return wrapEternal({ label: eternalNight ? '暗风' : '闷热风', kind: 'wind', icon: 'wind', justCleared });
    if (m < 84) return wrapEternal({ label: '扬沙', kind: 'wind', icon: 'sand_heat', justCleared });
    return wrapEternal({ label: '沙尘暴', kind: 'storm', icon: 'sand_heat', justCleared });
  }

  if (coldMode) {
    if (m < 28) return wrapEternal({ label: isNight ? (eternalNight ? '寒星死寂' : '清冽星夜') : (axes.effectiveTemp <= 12 ? '冷晴' : '晴朗'), kind: 'clear', icon: isNight ? 'clear_night' : 'sun', justCleared });
    if (m < 44) return wrapEternal({ label: eternalNight ? '暗云' : (r < 0.5 ? '少云' : '多云'), kind: 'cloudy', icon: isNight ? 'cloudy' : 'partly', justCleared });
    if (m < 58) return wrapEternal({ label: r < 0.5 ? '阴沉' : '冻雾', kind: 'mist', icon: 'fog', justCleared });
    if (m < 70) return wrapEternal({ label: '凛风', kind: 'wind', icon: 'wind', justCleared });
    if (m < 82) return wrapEternal({ label: r < 0.5 ? '飘雪' : '大雪', kind: 'snow', icon: 'snow', justCleared });
    return wrapEternal({ label: '暴风雪', kind: 'storm', icon: 'snow', justCleared });
  }

  // Temperate / Rainforest / Marine
  if (m < 28) return wrapEternal({ label: isNight ? (eternalNight ? '暗夜星穹' : '清朗夜空') : (r < 0.4 ? '碧空' : '晴朗'), kind: 'clear', icon: isNight ? 'clear_night' : 'sun', justCleared });
  if (m < 42) return wrapEternal({ label: isNight ? (eternalNight ? '微风晦夜' : '晴微风') : (axes.effectiveTemp >= 76 ? '晴暖' : '晴微风'), kind: 'clear', icon: isNight ? 'clear_night' : 'partly', justCleared });
  if (m < 54) return wrapEternal({ label: eternalNight ? '暗云微风' : (r < 0.5 ? '晴间多云' : '多云微风'), kind: 'cloudy', icon: isNight ? 'cloudy' : 'partly', justCleared });
  if (m < 64) return wrapEternal({ label: justCleared ? '阴晴不定' : (r < 0.5 ? '阴天' : '薄雾'), kind: m >= 60 ? 'mist' : 'cloudy', icon: m >= 60 ? 'fog' : 'cloudy', justCleared });
  if (m < 74) return wrapEternal({ label: r < 0.5 ? '起风' : '毛毛雨', kind: r < 0.5 ? 'wind' : 'rain_light', icon: r < 0.5 ? 'wind' : 'rain', justCleared });
  if (m < 84) return wrapEternal({ label: r < 0.5 ? '细雨' : '阵雨', kind: 'rain', icon: 'rain', justCleared });
  if (m < 92) return wrapEternal({ label: '大雨', kind: 'storm', icon: 'rain', justCleared });
  return wrapEternal({ label: r < 0.45 && slotDt.seasonIndex === 1 ? '雷暴' : '暴雨', kind: 'storm', icon: slotDt.seasonIndex === 1 ? 'thunder' : 'rain', justCleared });
}


function detectEternalNight(statData, eternalOverride) {
  if (eternalOverride === 'on' || eternalOverride === true) return true;
  if (eternalOverride === 'off' || eternalOverride === false) return false;

  const ev = (statData && statData.事件) || {};
  const signals = Array.isArray(ev.信号) ? ev.信号.map(String) : [];
  const doneEvents = Array.isArray(ev.已完成事件) ? ev.已完成事件.map(String) : [];

  const hasEndSig = signals.includes('阿斯塔利亚的永夜_ended')
    || signals.includes('ETERNAL_NIGHT_ended')
    || signals.includes('阿斯塔利亚的永夜结束')
    || doneEvents.some(x => x.includes('阿斯塔利亚的永夜'));
  if (hasEndSig) return false;

  const hasStartSig = signals.includes('阿斯塔利亚的永夜_active')
    || signals.includes('ETERNAL_NIGHT_active')
    || signals.includes('ETERNAL_NIGHT')
    || signals.includes('阿斯塔利亚的永夜');
  if (hasStartSig) return true;

  if (ev.开启 === true && !ev.结束 && /阿斯塔利亚的永夜/.test(String(ev.标题 || '')) && !/结束|消散|解除|终结/.test(String(ev.阶段 || ''))) {
    return true;
  }

  // Fallback: check MVU news / custom world weather text when <event> didn't emit a signal patch
  const express = (statData && statData.新闻 && statData.新闻.阿斯塔利亚快讯) || {};
  const world = (statData && statData.世界) || {};
  const probeRaw = [
    express.尊位行迹,
    express.灾害预警,
    express.势力要闻,
    world.特殊天象,
    world.天象
  ].filter(Boolean).join('\n');

  if (!probeRaw) return false;
  const cleaned = probeRaw.replace(/永夜盟约|永夜长垣|永夜元老院|永夜深海|永夜穹顶|长夜之境/g, '');
  if (/阿斯塔利亚的永夜(?:已|终于)?(?:结束|消散|解除|终结|退散|平息|破除)|永夜(?:已|终于)?(?:结束|消散|解除|终结|退散|平息|破除)|重归(?:白昼|光明|日光)/.test(cleaned)) {
    return false;
  }
  return /阿斯塔利亚的永夜|永夜(?:降临|笼罩|遮天|天幕|降世|吞噬|覆盖|席卷|降下)|(?:发动|降下|开启|召唤|引动|施展)(?:了)?(?:阿斯塔利亚的)?永夜|陷入永夜|化作永夜|白昼(?:消失|终结|坠落)/.test(cleaned);
}


function buildSubRegionLocInfo(reg, sr, baseLocInfo) {
  const srTags = Array.isArray(sr.tags) ? sr.tags : [];
  const baseRaw = baseLocInfo && baseLocInfo.regionId === reg.id ? baseLocInfo.raw : `${reg.name}-${sr.name}`;
  const isHere = Boolean(baseLocInfo && baseLocInfo.regionId === reg.id && baseLocInfo.subRegionId === sr.id);
  const ringHidden=isHere?baseLocInfo.ringHidden??sr.ringHiddenOverride:Boolean(sr.ringHiddenOverride);
  const whiteNightPossible=isHere?baseLocInfo.whiteNightPossible??sr.whiteNightOverride:Boolean(sr.whiteNightOverride);
  const isArcticSpot=Boolean(ringHidden||whiteNightPossible);
  return {
    raw: baseRaw,
    safetyRaw: isHere ? baseRaw : `${reg.name}-${sr.name}`,
    regionId: reg.id,
    region: reg,
    subRegionId: sr.id,
    subRegion: sr,
    sanctuary: isHere && baseLocInfo ? baseLocInfo.sanctuary : null,
    ...(isHere&&baseLocInfo?.landmark?{landmark:baseLocInfo.landmark,isCustomSettlement:baseLocInfo.isCustomSettlement}:{}),
    ...(isHere&&baseLocInfo?.explicitSubRegionId?{explicitSubRegionId:sr.id}:{}),
    isOutdoor: isHere && baseLocInfo ? baseLocInfo.isOutdoor : true,
    isMaritime: isHere && baseLocInfo ? baseLocInfo.isMaritime : srTags.includes('ocean'),
    isArcticSpot,
    ringHidden,
    whiteNightPossible,
    ...(isHere&&baseLocInfo?.isolatedSky?{isolatedSky:true}:{}),
    microTags: {
      forest: srTags.includes('forest') || srTags.includes('rainforest'),
      coast: srTags.includes('coast') || srTags.includes('ocean'),
      mountain: srTags.includes('mountain') || srTags.includes('cliff'),
      desert: srTags.includes('desert'),
      swamp: srTags.includes('swamp'),
      forge: srTags.includes('forge'),
      battlefield: srTags.includes('battlefield'),
      church: srTags.includes('church') || srTags.includes('holy'),
      road: srTags.includes('road'),
      citySquare: srTags.includes('city') || srTags.includes('academy'),
      hotspring: srTags.includes('hotspring') || srTags.includes('volcano')
    }
  };
}

function envIsolatedSkyWeather(){return {kind:'special',icon:'celestial',label:'空岛·独立天候',ruleNote:'艾琉德雷姆·尼尔不沿用地面天气'};}

function buildRegionSchedule(opts) {
  const { seedScope, region, parsed, eternalNight, axisBias, extension, worldSeed, subRegionId, regSync, curBase, curCel, subWhiteNight, siteCelestial, isolatedSky, simulationVersion } = opts;
  const forecastCelestial = {isArctic:Boolean(subWhiteNight||region.id==='exile_frozen'),eternalNight,...siteCelestial};
  const dayStartSlot = Number.isSafeInteger(parsed.totalSlots) ? Math.floor(parsed.totalSlots / 4) * 4 : parsed.totalDays * 4;
  const lastScheduleSlot = (parsed.totalDays + 2) * 4 + 1;
  const axesOpts = { eternalNight, axisBias, extension, worldSeed, subRegionId, simulationVersion };
  const daily = simulationVersion===3 ? simulateRegionAxesRange(seedScope,region,parsed,dayStartSlot,lastScheduleSlot,axesOpts) : null;
  const readSlot = totalSlots => {
    const time = dateFromTotalSlots(parsed, totalSlots);
    const axes = daily?.[totalSlots-dayStartSlot] ?? simulateRegionAxes(seedScope, region, parsed, totalSlots, axesOpts);
    const weather = isolatedSky?envIsolatedSkyWeather():pickBaseWeather(seedScope, region, time, axes, { eternalNight, whiteNight: subWhiteNight });
    return { time, axes, weather: { ...weather, justCleared: Boolean(axes.prevMoistOff >= 72 && axes.moistOff < 62) } };
  };
  const todaySlots = PERIODS.map((_, idx) => readSlot(dayStartSlot + idx));
  const todayPeriods = todaySlots.map(({ time, axes: ax, weather: bw }) => {
    const p = PERIODS[time.periodIndex];
    const isCur = parsed.periodIndex != null ? time.periodIndex === parsed.periodIndex : time.periodId === parsed.periodId;
    return {
      periodId: p.id,
      periodLabel: p.label,
      label: isCur && regSync && regSync.baseOverride ? regSync.baseOverride.label : bw.label,
      icon: isCur && regSync && regSync.baseOverride ? regSync.baseOverride.icon : bw.icon,
      tempTier: ax.tempTier,
      moistTier: ax.moistTier,
      isCurrent: isCur
    };
  });

  const day1Date = addDays(parsed, 1);
  const day1NoonSlot = day1Date.totalDays * 4 + 1;
  const day1NightSlot = day1Date.totalDays * 4 + 3;
  const ax1Day = daily?.[day1NoonSlot-dayStartSlot] ?? simulateRegionAxes(seedScope, region, parsed, day1NoonSlot, axesOpts);
  const ax1Night = daily?.[day1NightSlot-dayStartSlot] ?? simulateRegionAxes(seedScope, region, parsed, day1NightSlot, axesOpts);
  const bw1Day = pickBaseWeather(seedScope, region, dateFromTotalSlots(parsed, day1NoonSlot), ax1Day, { eternalNight, whiteNight: subWhiteNight });
  const bw1Night = pickBaseWeather(seedScope, region, dateFromTotalSlots(parsed, day1NightSlot), ax1Night, { eternalNight, whiteNight: subWhiteNight });
  const cel1 = getCelestialState(day1Date, forecastCelestial);

  const day2Date = addDays(parsed, 2);
  const day2NoonSlot = day2Date.totalDays * 4 + 1;
  const ax2 = daily?.[day2NoonSlot-dayStartSlot] ?? simulateRegionAxes(seedScope, region, parsed, day2NoonSlot, axesOpts);
  const bw2 = pickBaseWeather(seedScope, region, dateFromTotalSlots(parsed, day2NoonSlot), ax2, { eternalNight, whiteNight: subWhiteNight });
  const cel2 = getCelestialState(day2Date, forecastCelestial);

  const day2Outlook = eternalNight ? '永夜笼罩·暗空未知' : (
    bw2.kind === 'storm' ? '水汽偏盛·谨防风雨' :
    bw2.kind === 'rain' || bw2.kind === 'rain_light' ? '湿润多云·间有降水' :
    bw2.kind === 'snow' ? '寒意加深·易见降雪' :
    bw2.kind === 'mist' ? '水汽积聚·多雾偏阴' :
    bw2.kind === 'wind' ? '风势渐强·宜防风沙' :
    '晴朗偏多·天宇清阔'
  );

  const day1Hint = cel1.blueMoon.manaTide ? '满月魔力涨潮' : (cel1.blueMoon.manaEbb ? '新月魔力落潮' : (cel1.meteorPeak ? '流星雨高峰' : ''));
  const day2Hint = cel2.blueMoon.manaTide ? '满月魔力涨潮' : (cel2.blueMoon.manaEbb ? '新月魔力落潮' : (cel2.meteorPeak ? '流星雨高峰' : ''));

  const forecastNext = [1, 2].map(slotOffset => {
    const totalSlots = parsed.totalSlots + slotOffset;
    const { time, axes, weather } = todaySlots[totalSlots - dayStartSlot] || readSlot(totalSlots);
    return Object.freeze({ slotOffset, time: readEnvironmentTime(time), axes: readEnvironmentAxes(axes), weather: readEnvironmentWeather(weather) });
  });
  return {
    todayPeriods,
    forecastNext: Object.freeze(forecastNext),
    forecast: [
      {
        dayOffset: 0,
        dateLabel: `${parsed.month}月${parsed.day}日(今日)`,
        confidence: '实况',
        dayLabel: curBase.label,
        icon: curBase.icon,
        celestialHint: curCel.blueMoon.manaTide ? '满月涨潮' : (curCel.blueMoon.manaEbb ? '新月落潮' : (curCel.meteorStatus ? '流星雨' : ''))
      },
      {
        dayOffset: 1,
        dateLabel: `${day1Date.month}月${day1Date.day}日(明日)`,
        confidence: '高准度趋势',
        dayLabel: bw1Day.label === bw1Night.label ? bw1Day.label : `${bw1Day.label}转${bw1Night.label}`,
        icon: bw1Day.icon,
        celestialHint: day1Hint
      },
      {
        dayOffset: 2,
        dateLabel: `${day2Date.month}月${day2Date.day}日(后日)`,
        confidence: '大势展望',
        dayLabel: day2Outlook,
        icon: bw2.icon,
        celestialHint: day2Hint
      }
    ]
  };
}


function computeRawSubRegion(seed, reg, sr, parsed, eternalNight, regBias, locInfo, extension, simulationVersion, inspection) {
  const delta = envSiteAxisBias(sr,simulationVersion);
  const combinedBias = {
    temp: (regBias ? (Number(regBias.temp) || 0) : 0) + (Number(delta.temp) || 0),
    moist: (regBias ? (Number(regBias.moist) || 0) : 0) + (Number(delta.moist) || 0),
    magic: (regBias ? (Number(regBias.magic) || 0) : 0) + (Number(delta.magic) || 0)
  };
  const subSeed = `${seed}|${sr.id}`, siteRegion=effGeoRegionForSite(reg,sr);
  const axisOpts = { eternalNight, axisBias: combinedBias, extension, worldSeed: seed, subRegionId: sr.id, simulationVersion };
  const axes = simulateRegionAxes(subSeed, siteRegion, parsed, parsed.totalSlots, inspection ? { ...axisOpts, inspection } : axisOpts);
  const prevSlot = parsed.totalSlots < 0 ? parsed.totalSlots - 4 : Math.max(0, parsed.totalSlots - 4);
  const prevDayAxes = simulateRegionAxes(subSeed, siteRegion, parsed, prevSlot, axisOpts);
  axes.dTemp = axes.effectiveTemp - prevDayAxes.effectiveTemp;
  axes.dMoist = axes.effectiveMoist - prevDayAxes.effectiveMoist;
  axes.dMagic = axes.effectiveMagic - prevDayAxes.effectiveMagic;

  const srLoc = buildSubRegionLocInfo(reg, sr, locInfo);
  const srCel = getCelestialState(parsed, envSiteCelestialOpts(srLoc,eternalNight));
  const rawBase = srLoc.isolatedSky?envIsolatedSkyWeather():pickBaseWeather(subSeed, siteRegion, parsed, axes, { eternalNight, whiteNight: Boolean(srLoc.whiteNightPossible) });
  return { id: sr.id, axes, srLoc, srCel, rawBase, physicalTemp: environmentCelsius({ temperature: axes.effectiveTemp }, srLoc, parsed, simulationVersion), combinedBias };
}

function computeRawContinentalEnvironment({ seed = 'astaria-default', worldTime, worldLocation, time, timeSource, timeProvisional, location, customLandmarks, statData, eternalOverride, mageBias, extension, simulationVersion, inspection } = {}) {
  const timing=time?{time,timeSource,timeProvisional}:resolveOpeningTime({seed,worldTime:worldTime ?? statData?.世界?.时间});
  const parsed=timing.time;
  const loc = location || resolveLocation(worldLocation,{customLandmarks});
  const eternalNight = detectEternalNight(statData, eternalOverride);
  const regions = {};
  for (const region of REGIONS) {
    const here = loc.regionId === region.id;
    const subs = region.subRegions.map(sr => computeRawSubRegion(seed, region, sr, parsed, eternalNight, here ? mageBias : null, here ? loc : null, extension, simulationVersion,
      here && sr.id === loc.subRegionId ? inspection : undefined));
    const row = subs.find(sub => here && sub.id === loc.subRegionId) || subs[0];
    const schedule = buildRegionSchedule({ seedScope: `${seed}|${row.id}`, region:effGeoRegionForSite(region,row.srLoc.subRegion), parsed, eternalNight, axisBias: row.combinedBias,
      extension, worldSeed: seed, subRegionId: row.id, simulationVersion, curBase: row.rawBase, curCel: row.srCel, subWhiteNight: row.srLoc.whiteNightPossible, isolatedSky:row.srLoc.isolatedSky,
      siteCelestial: envSiteCelestialOpts(row.srLoc,eternalNight) });
    const droughtWarn = !eternalNight && ['beast_steppe','augustium','sahra'].includes(region.id) && parsed.month >= 4 && parsed.month <= 9 && row.axes.effectiveTemp >= 72 && row.axes.effectiveMoist <= 22;
    regions[region.id] = { id: region.id, axes: row.axes, physicalTemp: row.physicalTemp, base: row.rawBase, subRegions: subs, schedule, droughtWarn };
  }
  return frozenEnvironmentCopy({ seed, ...timing, location: loc, celestial: getCelestialState(parsed, envSiteCelestialOpts(loc,eternalNight)), regions });
}

function sealStandardEnvironmentView(raw, patches = [], inspection) {
  let view = raw;
  for (const patch of patches) {
    if (!patch || typeof patch !== 'object') continue;
    const before = view;
    const overrides = {};
    if (patch.weatherOverride) overrides.weather = readEnvironmentWeather(patch.weatherOverride);
    if (patch.subRegionWeatherOverrides) overrides.subRegionWeather = { ...view.subRegionWeather, ...patch.subRegionWeatherOverrides };
    for (const key of ['hasDisaster','specialKind','localSurpriseKind','disasterStage','weatherEffects','weatherSafetyDelta']) {
      if (Object.hasOwn(patch,key)) overrides[key]=patch[key];
    }
    if(patch.axisDeltas){
      overrides.axes={};
      for(const axis of ['temperature','moisture','mana']) {
        if(Number.isFinite(patch.axisDeltas[axis]))overrides.axes[axis]=view.axes[axis]+patch.axisDeltas[axis];
      }
    }
    if (Object.keys(overrides).length) view = buildStandardEnvironment(view, overrides);
    if (Number.isFinite(patch.safetyDelta)) {
      const safetyViewDelta = Math.max(-100,Math.min(100,(view.safetyViewDelta ?? 0) + patch.safetyDelta));
      const core=stepSiteSafety({site:resolveSafetySite(view.location),weather:view.weather,hasDisaster:view.hasDisaster,localKind:view.localSurpriseKind,weatherSafetyDelta:view.weatherSafetyDelta}).core;
      view = projectSiteSafety({...view,safetyViewDelta},core+safetyViewDelta);
    }
    if (inspection) inspection.layers.push({ builtin: patch === patches[0], delta: patch.axisDeltas,
      safety: patch.safetyDelta, before: before.weather?.kind, after: view.weather?.kind, axes: view.axes });
  }
  return view;
}

module.exports = { envSiteCelestialOpts, environmentCelsius, computeRawContinentalEnvironment, sealStandardEnvironmentView, clamp, axisTier, dateFromTotalSlots, simulateRegionAxes, simulateRegionAxesRange, pickBaseWeather, detectEternalNight, buildSubRegionLocInfo, buildRegionSchedule, computeRawSubRegion, createEnvironmentExtensionRegistry, buildStandardEnvironment, normalizeEnvironmentView, environmentOf, environmentSeasonIndex, buildBlackboardBase, projectLegacyEnvView,
  readEnvironmentTime, readEnvironmentWeather, readEnvironmentAxes, readPhenologySiteTags, isEnvironmentCrossTickAxis,
  readEnvironmentSafety, resolveSafetySite, stepSiteSafety, projectSiteSafety, resolveTurnSafety, readEnvironmentIntensity, ENVIRONMENT_WEATHER_SEVERITY, CLIMATE_FAMILY_BY_TYPE, projectPhysicalTempC };
