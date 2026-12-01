// Read-only shared environment. A weather representative is not necessarily a creature habitat.
const { REGION_BY_ID, SUBREGION_BY_ID } = require('./regions');

const REGION_SAFETY = {
  exile_frozen: 22, nosgard: 67, frost_ridge: 55, augustium: 80, bernes_fog: 68,
  vania_peaks: 58, beast_steppe: 57, storm_desert: 34, dragon_spine: 47, kemosh: 25,
  elven_court: 78, endless_trees: 43, wailing_swamp: 27, sahra: 51, solentis: 74
};
const LOCAL_SAFETY = { city: 10, church: 8, road: 5, battlefield: -14, exile: -14, swamp: -10 };
const ENVIRONMENT_WEATHER_SEVERITY = Object.freeze({ clear: 5, partly: 10, cloudy: 18, mist: 27, rain_light: 32, wind: 42, rain: 52, snow: 60, storm: 88, disaster: 100 });
const INHERITABLE_REGION_TAGS = new Set([
  'arctic', 'arctic_edge', 'cold', 'high_altitude', 'plain', 'steppe', 'grassland', 'forest', 'rainforest', 'desert',
  'volcano', 'dragon', 'ash', 'arcane', 'fairy', 'mist', 'wind', 'mineral', 'undead', 'exile'
]);
const SETTLED_SITE_TAGS = ['city', 'church', 'academy', 'port', 'citySquare'];
const HAZARDOUS_SITE_TAGS = ['swamp', 'battlefield', 'ash', 'undead', 'exile'];
const NARROW_TAGS = ['city', 'church', 'indoor', 'alley', 'academy'];
const OPEN_TAGS = ['mountain', 'coast', 'ocean', 'plain', 'exile', 'battlefield', 'swamp', 'desert', 'volcano', 'grassland', 'steppe', 'snowfield', 'high_altitude', 'cliff', 'cloudsea', 'river', 'wetland', 'island'];
const WATER_TAGS = ['coast', 'ocean', 'coast_east', 'river', 'lake', 'wetland', 'swamp', 'oasis', 'hotspring', 'water', 'maritime'];
const WATER_LOCATION = /黑滩|海岸|海边|海港|港口|海峡|远洋|大洋|海面|甲板|海船|船上|海底|海湾|外海|礁|湖|湿地|沼泽|深潭|河道|河床|暗河|温泉|热泉/;
const LOCALITY_INDOOR = /室内|屋内|房间|酒馆|旅馆|大殿|书房|地窖|密室|石屋|木屋|工坊内|地下城|矿坑深处/;
const LOCALITY_ALLEY = /小巷|窄巷|巷道|街巷/;
const LOCALITY_CHURCH = /教堂|圣殿|神殿|修道院/;
const LOCALITY_CITY = /城区|城内|市区|城镇|广场|集市|学院/;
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
  if (/港|海岸|沿海|海湾|群岛|环礁/.test(leafRaw)) tags.add('coast');
  if (/沼泽|湿地/.test(leafRaw)) tags.add('swamp');
  return { region, subRegion, tags };
}

function phenologyShelterBase(location, tags) {
  return location.sanctuary ? 100 : location.isOutdoor === false ? 82
    : SETTLED_SITE_TAGS.some(tag => tags.has(tag)) ? 72
      : HAZARDOUS_SITE_TAGS.some(tag => tags.has(tag)) ? 40 : 48;
}

function readEnvironmentSafety(location, tags, weather, hasDisaster) {
  return clampEnvAxis(phenologyShelterBase(location, tags) - 0.23 * (ENVIRONMENT_WEATHER_SEVERITY[weather?.kind] ?? 5) - (hasDisaster ? 28 : 0));
}

function readEnvironmentIntensity(weather, axes) {
  const thermal = 2 * Math.abs((axes.effectiveTemp ?? axes.temperature ?? 50) - 50);
  const moisture = 2 * Math.abs((axes.effectiveMoist ?? axes.moisture ?? 50) - 50);
  return clampEnvAxis(0.35 * thermal + 0.2 * moisture + 0.45 * (ENVIRONMENT_WEATHER_SEVERITY[weather?.kind] ?? 5));
}

function readEnvironmentTime(time = {}) {
  const { year, month, day, totalDays, totalSlots, periodId, seasonIndex, season } = time;
  return Object.freeze({ year, month, day, totalDays, totalSlots, periodId, seasonIndex, season });
}

function readEnvironmentAxes(axes = {}) {
  return Object.freeze({ temperature: axes.effectiveTemp ?? axes.temperature ?? axes.temp,
    moisture: axes.effectiveMoist ?? axes.moisture ?? axes.moist, mana: axes.effectiveMagic ?? axes.mana ?? axes.magic });
}

function readEnvironmentWeather(base = {}) {
  const { kind, label, icon, whiteNight } = typeof base === 'string' ? { kind: base } : base;
  return Object.freeze({ kind, label, icon, whiteNight: Boolean(whiteNight) });
}

function habitatReadings(location, region, sub, weather, intensity, hasDisaster, effectivePeriod) {
  const { raw, microTags } = location;
  // A macro-only location gets the first subregion's weather, but not its streets, water or size constraints.
  const macroNames = [region?.name, region?.shortName, ...(region?.adminRegions || [])];
  const selectedSub = sub && (location.explicitSubRegionId || sub !== region.subRegions[0]
    || [sub.name, sub.shortName, ...sub.keywords].some(name => name && !macroNames.includes(name) && raw.includes(name))) ? sub : null;
  const tags = new Set([...(selectedSub?.tags || []), ...(location.tags || [])]);
  for (const [tag, on] of Object.entries(microTags)) {
    if (on && (!raw || ['indoor', 'alley', 'river', 'lake', 'water'].includes(tag))) tags.add(tag);
  }
  if (tags.has('citySquare') || LOCALITY_CITY.test(raw)) tags.add('city');
  if (location.isOutdoor === false || LOCALITY_INDOOR.test(raw)) tags.add('indoor');
  if (LOCALITY_ALLEY.test(raw)) tags.add('alley');
  if (LOCALITY_CHURCH.test(raw)) tags.add('church');
  if (/官道|驿道|商道/.test(raw)) tags.add('road');
  if (/古战场|战痕|埋骨/.test(raw)) tags.add('battlefield');
  if (/沼泽|湿地/.test(raw)) tags.add('swamp');
  const settled = ['city', 'citySquare', 'academy', 'church', 'indoor'].some(tag => tags.has(tag))
    || (microTags.citySquare && (selectedSub || !raw || /城|镇|广场|集市|学院/.test(raw)));
  const exposed = ['battlefield', 'swamp', 'exile'].some(tag => tags.has(tag) || microTags[tag]);
  const localDelta = Object.entries(LOCAL_SAFETY).reduce((sum, [tag, delta]) => sum + (tags.has(tag) ? delta : 0), 0);
  return Object.freeze({
    habitatSafety: clampEnvAxis((REGION_SAFETY[location.regionId] ?? 50) + localDelta - 0.23 * (ENVIRONMENT_WEATHER_SEVERITY[weather.kind] ?? 5) - (hasDisaster ? 32 : 0)),
    habitatIntensity: clampEnvAxis(intensity + (hasDisaster ? 40 : 0)),
    gateMode: location.sanctuary ? 'sanctuary' : settled && !exposed ? 'city' : 'wild',
    hasWater: Boolean(location.isMaritime || WATER_LOCATION.test(raw) || WATER_TAGS.some(tag => tags.has(tag) || (!selectedSub && region?.tags.includes(tag)))),
    maxSize: NARROW_TAGS.some(tag => tags.has(tag)) ? 'medium' : !selectedSub || OPEN_TAGS.some(tag => tags.has(tag)) ? 'colossal' : 'large',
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
  const regionId = overrides.regionId || overrides.location?.regionId || old.regionId || old.region?.id || loc.regionId || snap.currentRegion?.id;
  const row = snap.currentRegion?.id === regionId ? snap.currentRegion : snap.regions?.[regionId];
  const explicitSub = overrides.subRegionId || old.subRegionId || loc.explicitSubRegionId || (!old.location && !snap.location && (snap.currentSubRegion?.id || row?.activeSubRegionId));
  const subRegionId = explicitSub || loc.subRegionId || snap.currentSubRegion?.id || row?.activeSubRegionId;
  const subRow = snap.currentSubRegion?.id === subRegionId ? snap.currentSubRegion : row?.subRegions?.find(s => s.id === subRegionId);
  const local = subRow || row || {};
  const location = { raw: loc.raw || '', regionId, subRegionId, isOutdoor: loc.isOutdoor !== false,
    isMaritime: Boolean(loc.isMaritime), sanctuary: Boolean(loc.sanctuary), microTags: frozenEnvironmentCopy(loc.microTags || {}) };
  if (explicitSub) location.explicitSubRegionId = explicitSub;
  if (loc.tags || old.tags || overrides.tags) location.tags = Object.freeze([...new Set([...(loc.tags || []), ...(old.tags || []), ...(overrides.tags || [])])]);
  const { region, subRegion, tags } = readPhenologySiteTags(location);
  location.siteTags = Object.freeze([...tags]);
  const dt = { ...snap.time, ...old.time, ...overrides.time };
  for (const key of ['periodId', 'month', 'seasonIndex', 'season', 'totalSlots']) dt[key] = overrides[key] ?? overrides.time?.[key] ?? old[key] ?? dt[key];
  if (dt.seasonIndex == null && dt.month >= 1 && dt.month <= 12) dt.seasonIndex = Math.floor((dt.month - 1) / 3);
  const time = readEnvironmentTime(dt);
  const climate = readEnvironmentAxes(old.axes || local.axes || old);
  const changedAxes = readEnvironmentAxes(overrides.axes || {});
  const axes = { temperature: clampEnvAxis(changedAxes.temperature ?? climate.temperature ?? 50),
    moisture: clampEnvAxis(changedAxes.moisture ?? climate.moisture ?? 50), mana: clampEnvAxis(changedAxes.mana ?? climate.mana ?? 50) };
  const weather = readEnvironmentWeather(overrides.base || overrides.weather || old.base || old.weather || local.base || {});
  const specialKind = overrides.special?.kind ?? overrides.specialKind ?? old.specialKind ?? old.special?.kind ?? local.special?.kind ?? null;
  const hasDisaster = Boolean(weather.kind === 'disaster' || specialKind === 'disaster' || (overrides.hasDisaster ?? old.hasDisaster ?? (!subRow && row?.hasDisaster)));
  const intensity = readEnvironmentIntensity(weather, axes);
  const recalculating = Object.keys(overrides).length > 0;
  axes.safety = overrides.axes?.safety ?? (!recalculating ? old.axes?.safety ?? old.safety : null) ?? readEnvironmentSafety(location, tags, weather, hasDisaster);
  axes.intensity = overrides.axes?.intensity ?? (!recalculating ? old.axes?.intensity ?? old.intensity : null) ?? intensity;
  const sky = { ...snap.celestial, ...old.celestial, ...overrides.celestial };
  const celestial = Object.freeze({ eternalNight: Boolean(overrides.eternalNight ?? sky.eternalNight ?? old.eternalNight ?? snap.eternalNight),
    arcticWhiteNight: Boolean(sky.arcticWhiteNight ?? old.whiteNight), cometPeak: Boolean(sky.cometPeak), meteorPeak: Boolean(sky.meteorPeak),
    blueMoon: Object.freeze({ manaTide: sky.blueMoon?.manaTide ?? old.manaTide, manaEbb: sky.blueMoon?.manaEbb ?? old.manaEbb }) });
  const period = celestial.eternalNight ? 'night' : weather.whiteNight || celestial.arcticWhiteNight ? 'noon' : time.periodId;
  const ecology = habitatReadings(location, region, subRegion, weather, intensity, hasDisaster, period);
  const subWeathers = overrides.subRegionWeather || old.subRegionWeather || Object.fromEntries((row?.subRegions || []).filter(s => s.base).map(s => [s.id, s.base]));
  const subRegionWeather = Object.freeze(Object.fromEntries(Object.entries(subWeathers).map(([id, base]) => [id, readEnvironmentWeather(base)])));
  const anomalies = overrides.anomalies || old.anomalies;
  return Object.freeze({ schemaVersion: 1, seed: old.seed ?? snap.seed ?? 'astaria-default', location: Object.freeze(location), time, axes: Object.freeze(axes),
    weather, ecology, subRegionWeather, celestial, hasDisaster, specialKind,
    anomalies: anomalies ? frozenEnvironmentCopy({ ...NO_ENV_ANOMALIES, ...anomalies }) : NO_ENV_ANOMALIES,
    localSurpriseKind: overrides.localSurprise?.kind ?? overrides.localSurpriseKind ?? old.localSurprise?.kind ?? old.localSurpriseKind ?? snap.localSurprise?.kind ?? null,
    droughtWarn: Boolean(old.droughtWarn ?? row?.droughtWarn),
    forecastNextKind: (old.forecastNext || snap.forecastNext || row?.forecastNext)?.[0]?.weather?.kind || old.forecastNextKind || '' });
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

function environmentSeasonIndex(time) {
  return Number.isInteger(time.seasonIndex) ? Math.max(0, Math.min(3, time.seasonIndex))
    : time.month >= 1 && time.month <= 12 ? Math.floor((time.month - 1) / 3)
      : Number.isSafeInteger(time.totalSlots) ? Math.floor(((Math.floor(time.totalSlots / 4) % 360 + 360) % 360) / 90) : 0;
}

function projectPhysicalTempC(snapshot = {}) {
  const { axes, location, time } = normalizeEnvironmentView(snapshot);
  const { region, subRegion } = readPhenologySiteTags(location);
  const base = clampEnvAxis((region?.seasonal[environmentSeasonIndex(time)]?.[0] ?? 50) + (subRegion?.axisDelta?.temp || 0));
  const family = CLIMATE_FAMILY_BY_TYPE[region?.climateType] || 'temperate_open';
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
  return Object.freeze({ sampleAnomalies,
    registerCirculationProvider: spec => register(providers, spec, 'sampleAnomalies'),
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
      return Object.freeze({ ...view, extraAxes: Object.freeze(extraAxes) });
    }
  });
}

module.exports = { createEnvironmentExtensionRegistry, buildStandardEnvironment, normalizeEnvironmentView, environmentOf, environmentSeasonIndex,
  readEnvironmentTime, readEnvironmentWeather, readEnvironmentAxes, phenologyShelterBase, readPhenologySiteTags,
  readEnvironmentSafety, readEnvironmentIntensity, CLIMATE_FAMILY_BY_TYPE, projectPhysicalTempC };
