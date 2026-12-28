const { biomeLexAffinity, biomeLexScan } = require('./catalog/geoCatalog');
const { CLIMATE_PROJECTION_MATRIX, COMPOUND_PROJECTION_RULES, CALM_PROJECTION_CUE, PHENOLOGY_SANCTUARY_PROJECTION_CUE, formatEnvironmentText } = require('./catalog/environmentTextCatalog');
const { migrationEntryKey } = require('./saveMigration');
const { entryReferenceToken, entryReferenceTokens } = require('./entryIdentity');
const { parseImpactDirectives, impactLinkerParse } = require('./impactBridge');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('./phenologyRuleEngine');
const { weatherLegacyPresets } = require('./catalog/weatherLoreCatalog');
const { normalizeWeatherEffects } = require('./weatherRuleEngine');
const { rand01, pickPoolRow, drawSingleWithBlank, BLACKLIST_WEIGHT, poolModeMultiplier, poolCooldownRemaining } = require('./poolKernel');
const { environmentOf, environmentSeasonIndex, resolveSafetySite, stepSiteSafety, ENVIRONMENT_WEATHER_SEVERITY, readPhenologySiteTags, readEnvironmentSafety, readEnvironmentIntensity, CLIMATE_FAMILY_BY_TYPE, projectPhysicalTempC, environmentCelsius, dateFromTotalSlots, simulateRegionAxesRange, pickBaseWeather } = require('./envKernel');

const SLOTS_PER_DAY = 4;
const DAYS_PER_SEASON = 90;
const PHENOLOGY_FALLBACK_DAY = 12;
const PHENOLOGY_FRONT_LOOKBACK = 5;
const PRESSURE_CAP = 155;
const SLOT_VALUE_MAX = 155;
const SEVERE_THRESHOLD = 82;
const LEGACY_HIGH_THRESHOLD = 88;
const SUPERCRITICAL_VALVE = 112;
const SUPERCRITICAL_STREAK_LIMIT = 3;
const RELEASE_DAMPING = Object.freeze({ severe: 0.55, extreme: 0.38 });
const PHENO_COOLDOWN_SLOTS = Object.freeze({ trace: 2, light: 4, moderate: 8, severe: 20, extreme: 72 });
const EXTREME_REGION_GUARD_SLOTS = 32;
const PHENOLOGY_EMPTY_WEIGHT = 2.2;
const PHENOLOGY_COMMISSION_BOOST = 2.0;
const MAX_DRIVE = 1.80;

function phenoNormalizeMaterialKey(raw) {
  return String(raw ?? '').normalize('NFKC').replace(/^(?:生物|植物|材料)\s*[:：]\s*/u, '').trim().toLowerCase();
}

function phenoMatchCommissionMaterials(entry, wantedMap) {
  if (!entry || !wantedMap || !wantedMap.size) return [];
  let rawText = entry.impactText || entry.影响 || entry['关联影响']
    || entry.fields?.['影响'] || entry.fields?.['关联影响'] || '';
  if (!rawText) {
    const bodyLines = [entry.body, entry.content].filter(v => typeof v === 'string').join('\n').split(/\r?\n/);
    rawText = bodyLines.filter(line => /^\s*(?:影响|关联影响)\s*[:：]/.test(line)).join('\n');
  }
  if (!rawText) return [];
  const directiveBody = String(rawText)
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:影响|关联影响)\s*[:：]\s*/, '').trim())
    .filter(Boolean)
    .join('\n');
  const hits = [];
  const seen = new Set();
  const parsed = parseImpactDirectives(directiveBody);
  for (const dir of parsed.directives) {
    if (!dir?.targetName) continue;
    if (dir.domain === 'creature' && dir.subkind !== 'plant') continue;
    if (!dir.guaranteed && !(Number.isFinite(dir.multiplier) && dir.multiplier > 1)) continue;
    const norm = phenoNormalizeMaterialKey(dir.targetName);
    if (!norm || !wantedMap.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    hits.push(wantedMap.get(norm));
  }
  if (!parsed.directives.length) {
    for (const seg of directiveBody.split(/[；;\n]+/)) {
      if (/^\s*生物\s*[:：]/u.test(seg)) continue;
      for (const link of impactLinkerParse(`影响：${seg}`)) {
        if (!link?.targetName || /^生物\s*[:：]/u.test(link.targetName)) continue;
        if (String(link.arrows || '').startsWith('↓')) continue;
        if (link.multiplier != null && Number.isFinite(link.multiplier) && link.multiplier < 1 && !link.guaranteed) continue;
        const isPositive = Boolean(link.guaranteed || String(link.arrows || '').startsWith('↑') || (Number.isFinite(link.multiplier) && link.multiplier > 1));
        if (!isPositive) continue;
        const norm = phenoNormalizeMaterialKey(link.targetName);
        if (!norm || !wantedMap.has(norm) || seen.has(norm)) continue;
        seen.add(norm);
        hits.push(wantedMap.get(norm));
      }
    }
  }
  return hits;
}
function phenoDynamics(gain, decay, reliefGain, retroSlots, severe, recedingSlots) {
  return Object.freeze({gain,decay,reliefGain,retroSlots,minRetention:.45,
    releaseDamping:Object.freeze({...RELEASE_DAMPING,severe}),recedingSlots});
}
const SLOT_DYNAMICS = Object.freeze({
  heat:phenoDynamics(11.2,.038,.55,48,.58,8),
  cold:phenoDynamics(13.5,.060,.42,48,.58,8),
  drought:phenoDynamics(4.4,.013,.78,80,.52,12),
  mana:phenoDynamics(19,.085,.40,32,.55,6),
  imbalance:phenoDynamics(10.5,.045,.50,56,.50,12)
});
const PHENOLOGY_MAX_RETRO = Math.max(...Object.values(SLOT_DYNAMICS).map(d=>d.retroSlots));
const SLOT_CONFIG = {
  heat: { label: '炽暖蓄压', threshold: 80 },
  cold: { label: '严寒蓄压', threshold: 78 },
  drought: { label: '旱燥蓄压', threshold: 75 },
  mana: { label: '魔力蓄压', threshold: 80 },
  imbalance: { label: '生态失衡', threshold: 82 }
};
const SLOT_IDS = Object.keys(SLOT_CONFIG);
const CLIMATE_AXES = ['temperature', 'moisture', 'mana'];
const CLIMATE_DELTAS = ['temp', 'moist', 'magic'];
const HIGH_COLD_TAGS = ['arctic', 'arctic_edge', 'snowfield', 'cold', 'high_altitude'];
const MIGRATION_CLIMATES = ['temperate_plain', 'steppe', 'magical_forest_coast', 'mist_coast', 'rainforest', 'subarctic_maritime'];
const ZERO_PULSE = Object.freeze({});
const PHENOLOGY_CALM_FRONT=Object.freeze({shock:0,offSeason:0});
const WEATHER_PRESSURE_TABLE = Object.freeze({
  'clear:sun':         Object.freeze({ heat: +0.12, cold: -0.08, drought: +0.08 }),
  'clear:partly':      Object.freeze({ heat: +0.06, cold: -0.04, drought: +0.04 }),
  'clear:clear_night': Object.freeze({ heat: -0.06, cold: +0.08, drought: +0.03 }),
  'clear:celestial':   Object.freeze({ heat: +0.04, cold: +0.03, mana: +0.06 }),
  'clear:*':           Object.freeze({ heat: +0.05, drought: +0.04 }),
  'partly:*':          Object.freeze({ drought: -0.02 }),
  'cloudy:*':          Object.freeze({ heat: -0.02, drought: -0.03 }),
  'mist:*':            Object.freeze({ heat: -0.04, drought: -0.14, mana: +0.04 }),
  'rain_light:*':      Object.freeze({ heat: -0.06, cold: +0.03, drought: -0.18 }),
  'rain:*':            Object.freeze({ heat: -0.10, cold: +0.05, drought: -0.48 }),
  'wind:sand_heat':    Object.freeze({ heat: +0.12, cold: -0.08, drought: +0.26 }),
  'wind:*':            Object.freeze({ cold: +0.06, drought: +0.14 }),
  'snow:*':            Object.freeze({ heat: -0.18, cold: +0.18, drought: -0.12 }),
  'storm:snow':        Object.freeze({ heat: -0.28, cold: +0.52, drought: -0.10, imbalance: +0.26 }),
  'storm:sand_heat':   Object.freeze({ heat: +0.22, cold: -0.14, drought: +0.36, imbalance: +0.30 }),
  'storm:wind':        Object.freeze({ cold: +0.08, drought: +0.16, imbalance: +0.26 }),
  'storm:thunder':     Object.freeze({ heat: -0.40, drought: -0.50, mana: +0.10, imbalance: +0.24 }),
  'storm:rain':        Object.freeze({ heat: -0.40, cold: +0.06, drought: -0.50, imbalance: +0.20 }),
  'storm:*':           Object.freeze({ heat: -0.08, drought: -0.20, imbalance: +0.22 })
});

const EVENT_PULSE_TABLE = Object.freeze({
  mana_tide:          Object.freeze({ mana: +0.28 }),
  mana_ebb:           Object.freeze({ mana: -0.32 }),
  eternal_night:      Object.freeze({ heat: -0.20, cold: +0.22, mana: +0.12, imbalance: +0.18 }),
  white_night:        Object.freeze({ heat: +0.06, cold: -0.04, mana: +0.06 }),
  disaster:           Object.freeze({ mana: +0.12, imbalance: +0.38 }),
  special_mana:       Object.freeze({ mana: +0.20 }),
  special_celestial:  Object.freeze({ mana: +0.12 }),
  local_sovereign:    Object.freeze({ mana: +0.14 }),
  local_grace:        Object.freeze({ mana: +0.08, imbalance: -0.22 }),
  drought_warn:       Object.freeze({ heat: +0.08, drought: +0.14 })
});

function isColdSite(region, tags) {
  return Boolean(region?.coldBias || CLIMATE_FAMILY_BY_TYPE[region?.climateType] === 'cryo_alpine'
    || HIGH_COLD_TAGS.some(tag => tags.has(tag)));
}

function prototype(id, name, category, summary, requirements, worldTags, matchesSite = () => true) {
  return Object.freeze({
    id, name, category, summary,
    requirements: Object.freeze(requirements.map(Object.freeze)),
    worldTags: Object.freeze(worldTags),
    matchesSite
  });
}

const PHENOLOGY_PROTOTYPES = Object.freeze([
  prototype('glacier_thaw', '冰川消融', '季节流转', '反常暖意浸入冻土，冰缘渗出融水，河床开始涨潮。',
    [{ slot: 'heat', min: 38 }, { slot: 'cold', max: 62 }], ['glacier_thaw'],
    ({ region, tags }) => isColdSite(region, tags)),
  prototype('deep_freeze', '寒渊封冻', '季节流转', '严霜封住水道，兽群向背风处退去，渐入冬眠。',
    [{ slot: 'cold', min: 70 }], ['waterways_frozen', 'wildlife_dormancy']),
  prototype('rainbow_scale_migration', '彩鳞大迁徙', '季节流转', '温润的林缘与草场蓄足暖意，彩鳞蝶群循风迁徙。',
    [{ slot: 'heat', min: 40 }, { slot: 'imbalance', max: 54 }, { slot: 'cold', max: 35 }], ['butterfly_migration', 'butterfly_favorable'],
    ({ region, tags, season }) => season < 2 && MIGRATION_CLIMATES.includes(region?.climateType)
      && ['forest', 'rainforest', 'grassland', 'steppe', 'plain', 'mist'].some(tag => tags.has(tag))),
  prototype('leyline_resentment', '地脉灵怨滞留', '地脉潮汛', '紊乱的地脉留住怨息，微灵与死灵渐趋活跃。',
    [{ slot: 'mana', min: 56 }, { slot: 'imbalance', min: 50 }], ['lesser_spirits_active', 'undead_active'],
    ({ tags, safety }) => !(tags.has('holy') && !tags.has('ruin'))
      && (['battlefield', 'swamp', 'ruin', 'ancient_ruin', 'undead', 'ash'].some(tag => tags.has(tag)) || safety <= 24)),
  prototype('ocean_warm_current_shift', '远洋暖流异动', '地脉潮汛', '魔潮与暖流交汇，群岛间的洋流开始偏离旧航路。',
    [{ slot: 'heat', min: 48 }, { slot: 'mana', min: 38 }], ['warm_current_shift'],
    ({ region, tags, location }) => (location.isMaritime || ['coast', 'coast_east', 'ocean', 'island', 'port'].some(tag => tags.has(tag)))
      && !tags.has('lake') && region?.id !== 'beast_steppe'),
  prototype('wilderness_pestilence', '荒野疫病流窜', '生态失衡', '旱风掠过失序的荒野，疫病在群落间蔓延，兽群避开旧水源。',
    [{ slot: 'imbalance', min: 52 }, { slot: 'drought', min: 56 }, { slot: 'cold', max: 45 }], ['wildlife_pestilence', 'wildlife_avoidance'],
    ({ region, tags, location }) => !location.sanctuary && location.isOutdoor !== false && !tags.has('holy') && !region?.coldBias && !tags.has('arctic'))
]);

const clampAxis100 = value => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Number(value))) : 0;
const clampSlotValue = value => Number.isFinite(Number(value)) ? Math.max(0, Math.min(SLOT_VALUE_MAX, Number(value))) : 0;
const clampPhenology = (value, min = 0, max = 100) => Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Number(value))) : min;
const fraction = value => clampPhenology(value, 0, 1);
const mod = (value, size) => ((value % size) + size) % size;
const slotSeason = slot => Math.floor(mod(Math.floor(slot / SLOTS_PER_DAY), DAYS_PER_SEASON * 4) / DAYS_PER_SEASON);

const { effGeoRegionForSite } = require('./effectiveGeo');
function readSite(snapshot) {
  const view = environmentOf(snapshot);
  const location = view.location || {};
  const { region:parent, subRegion, tags } = readPhenologySiteTags(location);
  const region=effGeoRegionForSite(parent,subRegion);
  const time = view.time || {};
  const season = environmentSeasonIndex(time);
  const dayInSeason = time.month >= 1 && time.month <= 12
    ? mod(time.month - 1, 3) * 30 + clampPhenology(time.day || 1, 1, 30) - 1 : PHENOLOGY_FALLBACK_DAY;
  const totalSlots = Number.isSafeInteger(time.totalSlots) ? time.totalSlots
    : (season * DAYS_PER_SEASON + dayInSeason) * SLOTS_PER_DAY;
  const weatherHits = [(snapshot.currentSubRegion || snapshot.currentRegion)?.special,
    snapshot.localSurprise, ...(snapshot.globalPhenomena || [])].filter(Boolean);
  const references = weatherHits.flatMap(hit => hit.referenceTokens ?? [hit.name, ...entryReferenceTokens(hit.entry || hit)]);
  return { view, location, region, subRegion, tags, season, totalSlots, safetySite:resolveSafetySite(location),
    coldSite: isColdSite(region, tags), climateFamily: CLIMATE_FAMILY_BY_TYPE[region?.climateType] || 'temperate_open',
    seed: view.seed ?? snapshot.seed ?? 'astaria-default',
    signals: Object.freeze({
      base: (snapshot.currentSubRegion || snapshot.currentRegion)?.base,
      weatherNames: Object.freeze(weatherHits.map(hit => hit.name).filter(Boolean)),
      weatherReferences: Object.freeze([...new Set(references.map(entryReferenceToken).filter(Boolean))]),
      calmRegions: Number(snapshot.calmRegions ?? Object.values(snapshot.regions || {}).filter(region =>
        !region?.hasDisaster && region?.special?.kind !== 'disaster' && Number(region?.axes?.intensity ?? 0) < 65).length)
    }) };
}

function normalAxes(site, season) {
  const base = site.region?.seasonal[season] || [50, 50, 50];
  return Object.fromEntries(CLIMATE_AXES.map((axis, index) => [axis,
    clampPhenology(base[index] + (site.subRegion?.axisDelta?.[CLIMATE_DELTAS[index]] || 0))
  ]));
}

function estimateSlotSeries(site, first, last) {
  const baseTime = site.view.time;
  if (!site.region?.id || !Number.isSafeInteger(baseTime?.totalDays) || last < first) return null;
  const modified=site.subRegion?.climateTypeOverride!=null||site.subRegion?.fiveDayRainRule!=null||site.subRegion?.whiteNightOverride!=null;
  const seed=modified?`${site.seed}|${site.subRegion.id}`:site.seed;
  const axes=simulateRegionAxesRange(seed,site.region,baseTime,first,last,{subRegionId:site.subRegion?.id,
    ...(modified?{axisBias:site.subRegion.axisDelta,worldSeed:site.seed}:{})});
  return { seed, first, axes };
}

function estimateSlot(site, slot, normal, dt, series) {
  const axes=series?.axes[slot-series.first];
  if (axes) {
    const weather = pickBaseWeather(series.seed,site.region,dt,axes,{whiteNight:site.subRegion?.whiteNightOverride??Boolean(site.subRegion?.whiteNightPossible)});
    const temperature = clampAxis100(axes.effectiveTemp), moisture = clampAxis100(axes.effectiveMoist), mana = clampAxis100(axes.effectiveMagic);
    const intensity = clampAxis100(0.7 * Math.abs(temperature - 50) + 0.4 * Math.abs(moisture - 50));
    return { temperature, moisture, mana, intensity,
      safety:stepSiteSafety({site:site.safetySite,weather}).core, whiteNight:weather.whiteNight,
      weatherKind: weather.kind, weatherIcon: weather.icon };
  }
  const day = Math.floor(slot / SLOTS_PER_DAY);
  const key = `phenology|${site.seed}|${site.region?.id || ''}|${site.subRegion?.id || ''}|${day}`;
  const jitter = (axis, spread) => (2 * rand01(`${key}|${axis}`) - 1) * spread;
  // The canonical calendar has 30-day months. The blue moon is full on days 15 and 16.
  const dayOfMonth = mod(day, 30) + 1;
  const manaTide = dayOfMonth === 15 || dayOfMonth === 16;
  const manaEbb = dayOfMonth === 30 || dayOfMonth === 1;
  const temperature = clampAxis100(normal.temperature + jitter('temperature', 9) + [0, 5, 1, -5][mod(slot, SLOTS_PER_DAY)]);
  const moisture = clampAxis100(normal.moisture + jitter('moisture', 9));
  const mana = clampAxis100(normal.mana + jitter('mana', 7) + (manaTide ? 12 : 0) - (manaEbb ? 12 : 0));
  const intensity = clampAxis100(0.7 * Math.abs(temperature - 50) + 0.4 * Math.abs(moisture - 50) + jitter('intensity', 5));
  return { temperature, moisture, mana, intensity, safety:site.safetySite.equilibrium, weatherKind:'clear' };
}

function phenoObserved(snapshot) {
  const row = snapshot.snapshot || snapshot;
  const view = row.environment || row.currentRegion?.environment || row;
  const loc=view.location ?? row.location;
  const region=row.currentRegion?.id===loc?.regionId?row.currentRegion:row.regions?.[loc?.regionId] ?? row.currentRegion;
  const local=(row.currentSubRegion?.id===loc?.subRegionId?row.currentSubRegion:null)
    ||region?.subRegions?.find(item=>item.id===loc?.subRegionId)||region;
  const axes = view.axes || local?.axes || view;
  const weather = view.weather || view.base || local?.base;
  return {view, axes, weather, temperature:axes.effectiveTemp ?? axes.temperature ?? axes.temp,
    moisture:axes.effectiveMoist ?? axes.moisture ?? axes.moist, mana:axes.effectiveMagic ?? axes.mana ?? axes.magic,
    kind:(typeof weather==='string'?weather:weather?.kind) ?? view.weatherKind, icon:weather?.icon ?? view.weatherIcon,
    sp:snapshot.sp,ls:snapshot.ls,local,row};
}

function overlayReadings(estimate, observed, encounterBand, dt, location, equilibrium) {
  const {view, axes, weather, local, row, kind, icon}=observed;
  const tempObserved=Number.isFinite(observed.temperature);
  const temperature=tempObserved?clampAxis100(observed.temperature):estimate.temperature;
  const weatherKind=kind ?? estimate.weatherKind;
  const special=view.special ?? local?.special;
  const localHit=view.localSurprise ?? row.localSurprise;
  const sp=observed.sp ?? row.sp ?? special?.name, ls=observed.ls ?? row.ls ?? localHit?.name;
  const specialKind=view.specialKind ?? special?.kind ?? weatherLegacyPresets[sp]?.tier;
  const localKind=view.localSurpriseKind ?? localHit?.kind ?? weatherLegacyPresets[ls]?.tier;
  const disasterStage=view.disasterStage ?? special?.stage;
  const disaster=disasterStage!=='平息' && (view.hasDisaster ?? (local===row.currentRegion?local?.hasDisaster:undefined));
  const weatherEffects=view.weatherEffects || [
    [sp,specialKind,special,disasterStage], [ls,localKind,localHit,undefined]
  ].flatMap(([name,kind,hit,stage])=>{
    if(!name||stage==='平息')return [];
    const effect=normalizeWeatherEffects(hit?.entry?.rule?.effects ?? weatherLegacyPresets[name]?.effects);
    if(!effect?.slotPulses&&!effect?.disasterTier&&kind!=='disaster')return [];
    return [{name,kind,slotPulses:effect?.slotPulses,disasterTier:effect?.disasterTier??(kind==='disaster'?'L2':undefined),replacesCelestialPulse:effect?.replacesCelestialPulse}];
  });
  const celestial=view.celestial ?? row.celestial;
  const celsius=tempObserved&&Number.isFinite(axes.celsius)?axes.celsius:environmentCelsius({temperature},location,dt).celsius;
  return {temperature, celsius,
    moisture:Number.isFinite(observed.moisture)?clampAxis100(observed.moisture):estimate.moisture,
    mana:Number.isFinite(observed.mana)?clampAxis100(observed.mana):estimate.mana,
    intensity:Number.isFinite(axes.intensity)?clampAxis100(axes.intensity):estimate.intensity ?? 0,
    safety:Number.isFinite(axes.safety)?clampAxis100(axes.safety):estimate.safety ?? equilibrium,
    equilibrium:view.ecology?.safetyEquilibrium ?? equilibrium,
    weatherKind, weatherIcon:kind===estimate.weatherKind||!kind?icon ?? estimate.weatherIcon:icon,
    manaTide:celestial?.blueMoon?.manaTide ?? view.manaTide ?? (dt.canonicalDay===15||dt.canonicalDay===16),
    manaEbb:celestial?.blueMoon?.manaEbb ?? view.manaEbb ?? (dt.canonicalDay===30||dt.canonicalDay===1),
    eternalNight:celestial?.eternalNight ?? view.eternalNight ?? row.eternalNight,
    whiteNight:Boolean(weather?.whiteNight || celestial?.arcticWhiteNight || view.whiteNight || (!kind && estimate.whiteNight)),
    celestialPeak:celestial?.cometPeak || celestial?.meteorPeak,
    specialKind, sp, ls, disasterStage, weatherEffects,
    disaster:disasterStage!=='平息'&&Boolean(disaster||weatherKind==='disaster'||specialKind==='disaster'),
    localKind,
    encounterBand:Number.isInteger(encounterBand)&&encounterBand>=0&&encounterBand<=3?encounterBand:0,
    droughtWarn:view.droughtWarn ?? local?.droughtWarn};
}

function resolveWeatherPulse(kind = 'cloudy', icon) {
  const k = kind || 'cloudy';
  return WEATHER_PRESSURE_TABLE[`${k}:${icon || '*'}`] || WEATHER_PRESSURE_TABLE[`${k}:*`] || ZERO_PULSE;
}

function collectEventKeys(readings) {
  const replaces = key => readings.weatherEffects.some(e=>e.replacesCelestialPulse===key&&Number.isFinite(e.slotPulses?.mana));
  return [
    readings.manaTide && !replaces('mana_tide') && 'mana_tide',
    readings.manaEbb && !replaces('mana_ebb') && 'mana_ebb',
    readings.eternalNight && 'eternal_night',
    readings.whiteNight && 'white_night',
    readings.disaster && !readings.sp && !readings.weatherEffects.some(e=>e.kind==='disaster') && 'disaster',
    readings.specialKind === 'mana' && !readings.sp && !readings.weatherEffects.some(e=>e.kind==='mana') && 'special_mana',
    (readings.specialKind === 'celestial'&&!readings.sp || readings.celestialPeak) && 'special_celestial',
    readings.localKind === 'sovereign' && !readings.ls && !readings.weatherEffects.some(e=>e.kind==='sovereign') && 'local_sovereign',
    readings.localKind === 'grace' && !readings.ls && !readings.weatherEffects.some(e=>e.kind==='grace') && 'local_grace',
    readings.droughtWarn && 'drought_warn'
  ].filter(Boolean);
}

function phenoFront(residuals, i, previousShock, arid, period) {
  const now=residuals[i], prev=residuals[i-1], day=residuals[i-4], beforeDay=residuals[i-5];
  const dayT=day?now.t-day.t:0, dayW=day?now.w-day.w:0;
  const stepT=day&&beforeDay?day.t-beforeDay.t:[4,7,-4,-7][period];
  const stepW=day&&beforeDay?day.w-beforeDay.w:0;
  const instant=prev?Math.max(fraction((Math.abs(now.t-prev.t-stepT)-18)/18), fraction((Math.abs(now.w-prev.w-stepW)-24)/24)):0;
  const rawShock=Math.max(instant,fraction((Math.abs(dayT)-20)/16),fraction((Math.abs(dayW)-28)/24),previousShock*.75);
  function persistent(a,b,threshold,scale) {
    return a*b>0&&Math.min(Math.abs(a),Math.abs(b))>threshold?fraction((Math.abs((a+b)/2)-threshold)/scale):0;
  }
  let offSeason=day?Math.max(persistent(now.t,day.t,18,18),persistent(now.w,day.w,25,25)):0;
  if (offSeason && arid && Math.abs(dayT)<1 && Math.abs(dayW)<1 && i>=3) {
    const a=residuals[i-2], b=residuals[i-3];
    if(Math.abs(now.t+prev.t+a.t+b.t)<=32 && Math.abs(now.w+prev.w+a.w+b.w)<=40) offSeason=0;
  }
  return {shock:rawShock<.001?0:rawShock,offSeason};
}

function pressureDrivers(readings, normal, coldSite, front, canonicalDay) {
  const {temperature,moisture,mana,celsius,weatherKind,weatherIcon}=readings;
  const dT=temperature-normal.temperature, dM=mana-normal.mana;
  const dry=fraction((46-moisture)/32), arid=fraction((32-normal.moisture)/12);
  const deficit=fraction((normal.moisture-moisture)/Math.max(6,.55*normal.moisture));
  const manaAbs=.30*fraction((mana-50)/35);
  const manaBase=Math.max(0,Math.min(.25,Math.max(manaAbs,normal.mana>=62 ? .18 : 0))+.70*clampPhenology(dM/24,-1,1));
  const tide=readings.manaTide&&!readings.manaEbb, tideLevel=tide?fraction(dM/12):0;
  const severity=ENVIRONMENT_WEATHER_SEVERITY[weatherKind] ?? 5;
  const injury=.65*fraction((severity-72)/16);
  const drivers={
    heat:celsius<18?(coldSite ? .21*fraction((dT-4)/12) : 0)
      :.55*fraction((temperature-47)/35)+.25*fraction((dT-6)/22)+.36*fraction((celsius-29)/10),
    cold:.45*fraction((36-temperature)/38)+.55*fraction((-dT-3)/20),
    drought:(1-arid)*.91*dry+arid*(.24*dry+.82*deficit),
    mana:manaBase+((canonicalDay===16?1.22:.94)-manaBase)*tideLevel,
    imbalance:Math.max(injury,readings.eternalNight ? .75 : 0)+.70*front.shock+.40*front.offSeason
  };
  const pulse={...resolveWeatherPulse(weatherKind,weatherIcon)};
  if(weatherKind==='clear'&&weatherIcon==='clear_night'&&(celsius<26||dT<0))pulse.heat=-.12;
  pulse.cold=(pulse.cold??0)-.14*fraction((dT-4)/12);
  const wet=['rain','rain_light'].includes(weatherKind)||(weatherKind==='storm'&&['rain','thunder'].includes(weatherIcon));
  for(const key of collectEventKeys(readings)){
    if((key==='drought_warn'&&wet)||(key==='mana_tide'&&!tide))continue;
    for(const [id,value] of Object.entries(EVENT_PULSE_TABLE[key])) {
      const scale=key==='mana_tide'?1-tideLevel:key==='drought_warn'&&id==='drought'?1-arid+arid*deficit:1;
      pulse[id]=(pulse[id]??0)+value*scale;
    }
  }
  const seen=new Set();
  for(const effect of readings.weatherEffects){
    if(!effect?.name||seen.has(effect.name)||readings.disasterStage==='平息'&&effect.kind==='disaster')continue;
    seen.add(effect.name);
    const pushes=effect.slotPulses ?? (effect.kind==='disaster'?{imbalance:effect.disasterTier==='L3' ? .68 : .38}:ZERO_PULSE);
    for(const id of SLOT_IDS)if(Number.isFinite(pushes[id])){
      // Blue moon is already present in the axis; the named tide replaces its
      // residual pulse rather than stacking a second full lunar surge.
      const scale=id==='mana'&&effect.replacesCelestialPulse==='mana_tide'&&tide?1-tideLevel:1;
      pulse[id]=(pulse[id]??0)+pushes[id]*scale;
    }
  }
  if(!tide&&!readings.manaEbb&&canonicalDay>=17&&canonicalDay<=19&&severity<72&&!readings.disaster&&!readings.eternalNight&&readings.specialKind!=='mana')pulse.mana=(pulse.mana??0)-.055;
  if(!readings.disaster&&!readings.eternalNight&&severity<72&&!front.shock&&!front.offSeason)pulse.imbalance=(pulse.imbalance??0)-.06;
  return {drivers,pulse};
}

function phenoIsHighGate(gate) {
  return gate.stage==='high'||(Number.isFinite(gate.min)&&gate.min>=SEVERE_THRESHOLD);
}

function getReleaseDriverSlots(picked) {
  if (!Object.hasOwn(RELEASE_DAMPING,picked?.rule?.severity)) return [];
  const gates=picked.rule.slotGates || [];
  return SLOT_IDS.filter(id=>gates.some(gate=>gate.slot===id&&phenoIsHighGate(gate)));
}

function phenoApplyPickedRelease(state, severity) {
  const dynamics=SLOT_DYNAMICS[state.id];
  state.value=clampSlotValue(state.value*dynamics.releaseDamping[severity]);
  state.justReleased=true;
  state.receding=dynamics.recedingSlots;
  state.releaseSeverity=severity;
  state.highStreak=0;
  state.supercriticalRelease=false;
}

function phenoFinishPressure(state, previous, deferValve=false) {
  if(!deferValve&&!state.justReleased&&state.highStreak>=SUPERCRITICAL_STREAK_LIMIT){
    state.value=clampSlotValue(state.value*.82);
    state.highStreak=0;
    state.supercriticalRelease=true;
  }
  state.released=state.value>=LEGACY_HIGH_THRESHOLD||state.justReleased;
  state.cooldown=state.receding;
  const change=state.value-previous;
  state.trend=change>=.5?'rising':change<=-.5?'falling':'steady';
}

function advancePressure(state, base, pulse, options = {}) {
  const dynamics=SLOT_DYNAMICS[state.id];
  if (!dynamics) throw new RangeError(`Unknown pressure slot: ${state.id}`);
  const previous=clampSlotValue(state.value);
  const signed=Number.isFinite(pulse)?pulse:0;
  const drive=clampPhenology((Number.isFinite(base)?base:0)+signed,0,MAX_DRIVE);
  const retention=Math.max(dynamics.minRetention,1-dynamics.decay-dynamics.reliefGain*Math.max(0,-signed));
  const next={...state};
  next.value=clampSlotValue(previous*retention+dynamics.gain*drive*(1-previous/PRESSURE_CAP)-(state.id==='imbalance'&&options.localGrace?4:0));
  next.justReleased=false;
  next.supercriticalRelease=false;
  next.receding=Math.max(0,(state.receding||0)-(options.currentSlot?0:1));
  if(state.id==='heat'&&Number.isFinite(options.celsius)&&options.celsius<18)next.value=Math.min(48,next.value);
  if(!next.receding)next.releaseSeverity=null;
  next.highStreak=next.value>=SUPERCRITICAL_VALVE?(state.highStreak||0)+1:0;
  const severity=options.pickedSeverity;
  let releaseEvent=null;
  if(options.pickedDriver===state.id&&Object.hasOwn(RELEASE_DAMPING,severity)&&phenoIsHighGate({min:options.pickedMin,stage:options.pickedStage})){
    phenoApplyPickedRelease(next,severity);
    releaseEvent={slot:next.id,severity,value:next.value};
  }
  phenoFinishPressure(next,previous,options.deferValve);
  return {state:next,releaseEvent,highStreak:next.highStreak};
}

// Historical samples can be flat readings, environment views, or floor records with a snapshot.
// Timestamped samples use their actual slot. Undated sequences are ordered oldest to newest.
function historyBySlot(history, site, options = {}) {
  const bySlot = new Map();
  if (!Array.isArray(history)) return bySlot;
  const cutoff = options.msgId == null ? null : Number(options.msgId);
  const undated=[];
  function record(slot,item){
    if(!Number.isSafeInteger(slot)||slot<site.totalSlots-PHENOLOGY_MAX_RETRO+1-PHENOLOGY_FRONT_LOOKBACK||slot>site.totalSlots)return;
    const {row}=item;
    let group=bySlot.get(slot);
    if(!group)bySlot.set(slot,group={last:null,encounterBand:0,pickRows:null,picks:[]});
    // An empty later floor replaces the observation but never undoes a draw.
    if(!group.last || Number(row.msgId??-1)>=Number(group.last.row.msgId??-1))group.last=item;
    if(row.phenomenaPicked?.length)(group.pickRows ||= []).push(item);
    if(Number.isInteger(row.encounterBand)&&row.encounterBand>=0&&row.encounterBand<=3)group.encounterBand=Math.max(group.encounterBand,row.encounterBand);
  }
  history.forEach((row, index) => {
    if (!row || row.generated === false || (cutoff != null && row.msgId != null && Number(row.msgId) >= cutoff)) return;
    const observed=phenoObserved(row), {view,row:snapshot}=observed;
    const location=view.location ?? snapshot.location;
    const regionId=location?.regionId??view.regionId??snapshot.currentRegion?.id;
    const subRegionId=location?.subRegionId??view.subRegionId??snapshot.currentSubRegion?.id;
    if((regionId&&regionId!==site.location.regionId)||(subRegionId&&subRegionId!==site.location.subRegionId))return;
    const slot=view.time?.totalSlots??view.totalSlots??snapshot.time?.totalSlots??row.totalSlots;
    const item={row,index,observed};
    if(slot==null)undated.push(item);
    else record(slot,item);
  });
  // Position synthetic legacy sequences by their own order, not by unrelated timestamped rows.
  undated.forEach((item,index)=>{
    const slot=site.totalSlots-undated.length+index;
    if(!bySlot.has(slot))record(slot,item);
  });
  for(const group of bySlot.values()){
    group.observed=group.last.observed;
    if(!group.pickRows)continue;
    const seen=new Set();
    group.pickRows.sort((a,b)=>(a.row.msgId??-1)-(b.row.msgId??-1)||a.index-b.index);
    for(const {row,index} of group.pickRows)for(const id of row.phenomenaPicked){
      const key=`${row.msgId==null?`row:${index}`:`floor:${row.msgId}`}|${id}`;
      if(!seen.has(key)){seen.add(key);group.picks.push(id);}
    }
  }
  return bySlot;
}

function replayPressure(snapshot, site, history, extensions, options = {}) {
  const bySlot = historyBySlot(history, site, options);
  const releases = [];
  let supercritical = 0;
  const slots = Object.fromEntries(SLOT_IDS.map(id => [id, {
    id, ...SLOT_CONFIG[id], releaseThreshold: LEGACY_HIGH_THRESHOLD, value: 0, trend: 'steady', cooldown: 0, receding: 0, justReleased: false, released: false, highStreak: 0, releaseSeverity: null
  }]));
  const latest=site.totalSlots, oldest=latest-PHENOLOGY_MAX_RETRO+1, first=oldest-PHENOLOGY_FRONT_LOOKBACK;
  const normals=[0,1,2,3].map(season=>normalAxes(site,season));
  const currentObs=phenoObserved(snapshot), unknown=phenoObserved({});
  const equilibrium=site.safetySite.equilibrium;
  const currentStart={}, residuals=[], rows=[];
  const pulseRules=extensions?.pulseRules() || [];
  const pickedEntries=new Map((options.pickedEntries||[]).map(entry=>[entry.id,entry]));
  const releaseAt=Object.create(null);
  const steps=Object.fromEntries(SLOT_IDS.map(id=>[id,latest-SLOT_DYNAMICS[id].retroSlots+1]));
  let firstGap=Infinity,lastGap=-Infinity;
  for(let slot=first;slot<=latest;slot++){
    const sample=bySlot.get(slot), observed=slot===latest?currentObs:sample?.observed||unknown;
    const missing=!Number.isFinite(observed.temperature)||!Number.isFinite(observed.moisture)||!Number.isFinite(observed.mana)||!observed.kind;
    if(missing){firstGap=Math.min(firstGap,slot);lastGap=slot;}
    rows.push({sample,observed,missing});
  }
  const series=estimateSlotSeries(site,firstGap,lastGap);
  let current, previousShock=0;
  for(let i=0;i<rows.length;i++){
    const slot=first+i,isCurrent=slot===latest;
    const {sample,observed,missing}=rows[i];
    const season=isCurrent?site.season:slotSeason(slot),normal=normals[season];
    const period=mod(slot,SLOTS_PER_DAY);
    const dt=missing&&series?dateFromTotalSlots(site.view.time,slot):{
      seasonIndex:season,periodIndex:period,canonicalDay:mod(Math.floor(slot/SLOTS_PER_DAY),30)+1
    };
    if(isCurrent&&Number.isInteger(site.view.time?.canonicalDay))dt.canonicalDay=site.view.time.canonicalDay;
    const estimate=missing?estimateSlot(site,slot,normal,dt,series):ZERO_PULSE;
    const band=isCurrent?Math.max(snapshot.encounterBand??0,sample?.encounterBand??0):sample?.encounterBand;
    const readings=overlayReadings(estimate,observed,band,dt,site.location,equilibrium);
    residuals.push({t:readings.temperature-normal.temperature,w:readings.moisture-normal.moisture});
    if(slot<oldest)continue;
    const front=slot>=steps.imbalance?phenoFront(residuals,i,previousShock,normal.moisture<=20,period):null;
    previousShock=front?.shock??0;
    const {drivers,pulse}=pressureDrivers(readings,normal,site.coldSite,front||PHENOLOGY_CALM_FRONT,dt.canonicalDay);
    for(const rule of pulseRules){
      const extra=rule(Object.freeze({...readings}),slot)||{};
      for(const id of SLOT_IDS)if(Number.isFinite(extra[id]))pulse[id]=(pulse[id]??0)+extra[id];
    }
    if(isCurrent)current=readings;
    const previous={};
    for(const id of SLOT_IDS){
      if(slot<steps[id])continue;
      const state=slots[id];
      previous[id]=state.value;
      const next=advancePressure(state,drivers[id],pulse[id]??0,{currentSlot:true,deferValve:true,
        localGrace:readings.localKind==='grace',celsius:readings.celsius}).state;
      next.receding=releaseAt[id]==null?0:Math.max(0,releaseAt[id]+SLOT_DYNAMICS[id].recedingSlots-slot+1);
      if(!next.receding)next.releaseSeverity=null;
      slots[id]=next;
    }
    for(const pickedId of sample?.picks||[]){
      const entry=pickedEntries.get(migrationEntryKey(pickedId, options.pickedEntries));
      for(const id of getReleaseDriverSlots(entry)){
        if(slot<steps[id])continue;
        const state=slots[id];
        phenoApplyPickedRelease(state,entry.rule.severity);
        releaseAt[id]=slot;
        releases.push({slot:id,severity:entry.rule.severity,value:state.value,pickedId});
      }
    }
    for(const id of SLOT_IDS){
      if(slot<steps[id])continue;
      phenoFinishPressure(slots[id],previous[id],isCurrent&&options.deferCurrentValve);
      if(slots[id].supercriticalRelease)supercritical++;
      if(isCurrent)currentStart[id]=previous[id];
    }
  }
  return { slots, current, releases, supercritical, currentStart };
}

function preparePhenologyReplay(snapshot = {}, history, extensions, options = {}) {
  const site = readSite(snapshot);
  const activeEffects = options.blackboard?.activeCrossTickEffects || [];
  const offsets = Object.create(null);
  for (const effect of activeEffects) if (typeof effect.axis === 'string' && Number.isFinite(effect.offset)) offsets[effect.axis] = (offsets[effect.axis] || 0) + effect.offset;
  const replayed = replayPressure(snapshot, site, history, extensions, { ...options, deferCurrentValve: true });
  const slots = replayed.slots;
  const projectedSlots = Object.fromEntries(SLOT_IDS.filter(id => offsets[`slot.${id}`]).map(id => [id, slots[id].value]));
  for (const id of Object.keys(projectedSlots)) slots[id].value = clampSlotValue(projectedSlots[id] + offsets[`slot.${id}`]);
  return Object.freeze({ replayed, slots, offsets: Object.freeze(offsets), projectedSlots: Object.freeze(projectedSlots), site });
}

// Both public evaluators accept a world snapshot or its environment view and optional prior samples.
function computePressureSlots(snapshot = {}, history, extensions, options) {
  return replayPressure(snapshot, readSite(snapshot), history, extensions, options).slots;
}

function phenoBuildBannerItems(picked) {
  if (!picked?.name || picked.disabled || picked.rule?.severity !== 'extreme') return [];
  const { name, durationText = '', scopeText = '', salienceText = '', summary = '' } = picked;
  return [{ name, durationText, scopeText, salienceText, summary, icon: 'magic' }];
}

function phenoDrawMultiplier(options) {
  const { phenologyFreqMult, phenologyMax } = options.frequency ?? options.turnCtx?.frequency ?? {};
  if (Number.isFinite(phenologyMax) && phenologyMax < 1) return 0;
  return Number.isFinite(phenologyFreqMult) ? clampPhenology(phenologyFreqMult, 0, 2) : 1;
}

function phenoDrawPool(rows, guaranteed, multiplier, site, msgId, options) {
  // After group capping, adjust only the blank: P(hit) = min(1, multiplier * W / (W + blank)).
  const weightSum = rows.reduce((sum, row) => sum + row.weight, 0);
  let effectiveEmptyWeight = guaranteed ? 0 : PHENOLOGY_EMPTY_WEIGHT;
  if (!guaranteed && multiplier > 0 && multiplier !== 1 && weightSum > 0) {
    effectiveEmptyWeight = Math.max(0, (weightSum + PHENOLOGY_EMPTY_WEIGHT) / multiplier - weightSum);
  }
  const totalWeight = weightSum + effectiveEmptyWeight;
  const probabilities = Object.fromEntries(rows.map(row=>[row.entry.id,totalWeight>0?row.weight/totalWeight:0]));
  // Mark a closed pool sampled even in preview so prompt fallback cannot select active[0].
  const sampled = !multiplier || Boolean(options.turnCtx?.pureChassisMode) || options.sampled === true || options.pickRoll != null || msgId != null;
  const canDraw = multiplier > 0 && sampled && !options.turnCtx?.pureChassisMode && options.poolPolicy?.enabled !== false;
  const roll = canDraw ? (Number.isFinite(Number(options.pickRoll)) ? Number(options.pickRoll)
    : rand01(`pheno_pick|${site.seed}|${site.location.regionId || ''}|${site.location.subRegionId || ''}|${site.totalSlots}`)) : null;
  const pickedRow = canDraw ? drawSingleWithBlank(rows, roll, effectiveEmptyWeight).row : null;
  const picked = pickedRow?.entry || null;
  const auditDraw = options.turnCtx?.auditInjection ? {
    domain: 'phenology', channel: 'phenology_pool', roll, emptyProbability: totalWeight > 0 ? effectiveEmptyWeight / totalWeight : 1,
    outcome: !canDraw ? 'blocked' : picked ? 'picked' : rows.length ? 'miss' : 'empty',
    reason: !canDraw ? '当前回合未开放抽选' : picked ? '命中候选权重区间' : rows.length ? '随机抽签未中（空签）' : '无符合条件的候选',
    picked: picked ? [picked.id] : [],
    candidates: canDraw ? rows.map(({ entry, weight, commissionBoosted, commissionBoostMaterials }) => ({ id: entry.id, name: entry.name, weight, probability: probabilities[entry.id],
      picked: entry === picked, ...(commissionBoosted ? { commissionBoosted: true, commissionMaterials: commissionBoostMaterials } : {}),
      reason: entry === picked ? '命中候选权重区间' : picked ? '权重竞争落选' : '随机抽签未中（空签）' })) : []
  } : null;
  return { probabilities, sampled, pickedRow, picked, auditDraw };
}

function evaluatePhenology(snapshot = {}, history, extensions, catalog, options = {}) {
  const site = readSite(snapshot);
  const pickedEntries = catalog?.all?.length ? catalog.all : [];
  const preparedReplay = options.preparedReplay || preparePhenologyReplay(snapshot, history, extensions,
    { ...options, msgId: options.turnCtx?.msgId ?? options.msgId, pickedEntries });
  const { slots, offsets, projectedSlots, replayed } = preparedReplay;
  const { current, releases, currentStart, supercritical: replayValves } = replayed;
  let supercritical=replayValves;
  const projectedIds=Object.keys(projectedSlots);
  for(const id of projectedIds){
    slots[id].value=clampSlotValue(projectedSlots[id]+offsets[`slot.${id}`]);
    slots[id].released=slots[id].value>=LEGACY_HIGH_THRESHOLD||slots[id].justReleased;
  }
  const prototypes=(catalog?.all?.length?[]:PHENOLOGY_PROTOTYPES).concat(extensions?.prototypes()||[]);
  const buildEntries=()=>{
    const entries=prototypes.map(({matchesSite,requirements:bounds,...entry})=>{
      const requirements=bounds.map(bound=>{
        const {value}=slots[bound.slot];
        const met=bound.min!=null?value>=bound.min:value<=bound.max;
        const ratio=met?1:bound.min!=null?value/bound.min:bound.max/value;
        return {...bound,value,ratio,met};
      });
      const siteMatches=Boolean(matchesSite({...site,safety:site.view.axes.safety??current.safety}));
      return {...entry,requirements,siteMatches,active:siteMatches&&requirements.every(requirement=>requirement.met)};
    });
    if(catalog?.all)entries.push(...catalog.all.map(e=>evaluatePhenomenaRule(e,site,slots)));
    return entries;
  };
  let entries=buildEntries();
  let active = entries.filter(entry => entry.active);
  // Opt-in, synchronous observation before the pool/aftermath changes the view.
  // Expose only detached scalars, never mutable engine state or catalog entries.
  if(typeof options.observeCandidates==='function')options.observeCandidates(
    entries.map(({id,siteMatches,active})=>({id,siteMatches,active})),
    Object.fromEntries(SLOT_IDS.map(id=>[id,slots[id].value])));
  const msgId = options.turnCtx?.msgId ?? options.msgId;
  const priorFloors = Array.isArray(history) ? history.filter(row => row?.generated !== false && row?.msgId != null && (msgId == null || Number(row.msgId) < Number(msgId))).sort((a,b) => Number(b.msgId) - Number(a.msgId)) : [];
  const recent120Floors = priorFloors.slice(0, 120);
  const ledgerKey = id => migrationEntryKey(id, pickedEntries);
  const isBlockedByUniqueWindow = entry => {
    const win = Number(entry?.uniqueWindowFloors ?? entry?.rule?.uniqueWindowFloors ?? entry?.admission?.uniqueWindowFloors ?? 0);
    if (!(win > 0)) return false;
    const windowSlice = win === 120 ? recent120Floors : priorFloors.slice(0, win);
    return windowSlice.some(row => Array.isArray(row.phenomenaPicked)
      && row.phenomenaPicked.some(id => ledgerKey(id) === entry.id || id === entry.name));
  };
  const pickedHistory = priorFloors.flatMap(row => (row.phenomenaPicked || []).map(id => ({ id: ledgerKey(id), row })));
  const slotDistance = row => {
    const pastTime = row.snapshot?.time || row.snapshot?.environment?.time || row.time || environmentOf(row.snapshot || row).time;
    return Number.isSafeInteger(site.totalSlots) && Number.isSafeInteger(pastTime?.totalSlots)
      ? Math.max(0, site.totalSlots - pastTime.totalSlots) : Math.max(0, (Number(msgId) - Number(row.msgId)) * SLOTS_PER_DAY);
  };
  const cooldownRemainingSlots = Object.fromEntries(active.map(entry => {
    const cooldown = PHENO_COOLDOWN_SLOTS[entry.rule?.severity] || 0;
    const last = pickedHistory.find(item => item.id === entry.id);
    return [entry.id, last ? poolCooldownRemaining(cooldown, slotDistance(last.row)) : 0];
  }));
  const lastExtreme = pickedHistory.find(item => catalog?.all?.find(entry => entry.id === item.id)?.rule?.severity === 'extreme'
    && item.row.snapshot?.location?.regionId === site.location.regionId);
  const regionGuardRemainingSlots = lastExtreme ? poolCooldownRemaining(EXTREME_REGION_GUARD_SLOTS, slotDistance(lastExtreme.row)) : 0;
  const muted = new Set((options.poolPolicy?.mutedIds || []).map(ledgerKey));
  const multiplier = phenoDrawMultiplier(options);
  const eligible = active.filter(entry => multiplier > 0 && !muted.has(entry.id)
    && !isBlockedByUniqueWindow(entry)
    && !(entry.rule?.slotGates || []).some(g => slots[g.slot]?.receding>0 && (g.stage==='mid'||g.stage==='high'||(Number.isFinite(g.min)&&g.min>=65)))
    && cooldownRemainingSlots[entry.id] <= 0
    && !(regionGuardRemainingSlots > 0 && entry.rule?.severity === 'extreme')
    && !(site.location.sanctuary && entry.rule?.valence !== 'good' && entry.rule?.allowSanctuary !== true && entry.rule?.globalScope !== 'always'));
  const isGuaranteedEntry = e => Boolean(e?.rule?.guaranteedScene || e?.scheduleKind === 'guaranteed_scene' || e?.admission?.scheduleKind === 'guaranteed_scene');
  const guaranteedEligible = eligible.filter(isGuaranteedEntry);
  const unlocked = options.journalState?.unlocked || {};
  const globalMode = options.poolPolicy?.global?.unlockedMode;
  const rows = (guaranteedEligible.length ? guaranteedEligible : eligible).map(entry => {
    if (isGuaranteedEntry(entry)) {
      return { entry, weight: Math.max(0.001, Number(entry.baseWeight ?? entry.rule?.weight ?? 1)) };
    }
    const mode = options.poolPolicy?.modes?.[entry.id];
    const seen = unlocked[entry.id];
    let multiplier = poolModeMultiplier(mode);
    if (seen && globalMode === 'mute') multiplier = 0;
    else if (seen && globalMode === 'downweight') multiplier *= BLACKLIST_WEIGHT;
    return { entry, weight: Math.max(0, Number(entry.baseWeight ?? entry.rule?.weight ?? 1) * multiplier * biomeLexAffinity(entry.biomeIds,site.location.biomes||biomeLexScan(site.location.raw,[...site.tags]))) };
  }).filter(row => row.weight > 0);
  const groupTotals = new Map();
  for (const row of rows) {
    const grp = row.entry.rule?.phenologyGroup || row.entry.phenologyGroup || '';
    if (!grp) continue;
    const stats = groupTotals.get(grp) || { sum: 0, max: 0 };
    stats.sum += row.weight;
    if (row.weight > stats.max) stats.max = row.weight;
    groupTotals.set(grp, stats);
  }
  if (groupTotals.size) {
    for (const row of rows) {
      const grp = row.entry.rule?.phenologyGroup || row.entry.phenologyGroup || '';
      const stats = grp && groupTotals.get(grp);
      if (stats && stats.sum > 0) row.weight = row.weight * stats.max / stats.sum;
    }
  }
  const rawCommissionMats = options.commissionMaterials ?? options.turnCtx?.commissionMaterials ?? null;
  const wantedMatMap = new Map();
  if (rawCommissionMats && (Array.isArray(rawCommissionMats) || rawCommissionMats instanceof Set)) {
    for (const item of rawCommissionMats) {
      const clean = String(item ?? '').trim();
      const norm = phenoNormalizeMaterialKey(clean);
      if (norm && !wantedMatMap.has(norm)) wantedMatMap.set(norm, clean);
    }
  }
  const commissionBoosts = {};
  if (wantedMatMap.size && !guaranteedEligible.length) {
    for (const row of rows) {
      const matched = phenoMatchCommissionMaterials(row.entry, wantedMatMap);
      if (matched.length) {
        row.weight *= PHENOLOGY_COMMISSION_BOOST;
        row.commissionBoosted = true;
        row.commissionBoostMaterials = matched;
        commissionBoosts[row.entry.id] = matched;
      }
    }
  }
  const { probabilities, sampled, pickedRow, picked, auditDraw } = phenoDrawPool(rows, guaranteedEligible.length > 0, multiplier, site, msgId, options);
  const releaseSlots=getReleaseDriverSlots(picked);
  // Author offsets can open a gate, but are not persistent natural pressure.
  // Release the underlying state in both live evaluation and historical replay.
  for(const id of projectedIds)slots[id].value=projectedSlots[id];
  for(const id of releaseSlots){
    const state=slots[id];
    const severity=picked.rule.severity;
    phenoApplyPickedRelease(state,severity);
    releases.push({slot:id,severity,value:state.value,pickedId:picked.id});
  }
  let vented=false;
  for(const id of SLOT_IDS){
    const state=slots[id];
    phenoFinishPressure(state,currentStart[id]);
    if(state.supercriticalRelease){supercritical++;vented=true;}
  }
  for(const id of projectedIds){
    const state=slots[id];
    state.value=clampSlotValue(state.value+offsets[`slot.${id}`]);
    state.released=state.value>=LEGACY_HIGH_THRESHOLD||state.justReleased;
  }
  if(releaseSlots.length||vented){
    entries=buildEntries();
    active=entries.filter(entry=>entry.active);
  }
  const crossTickEffects=(picked?.rule?.crossTickEffects || []).map((effect,index)=>({...effect,id:`${msgId ?? site.totalSlots}:${picked.id}:${index}`,
    sourceFloor:msgId,siteKey:site.safetySite.siteKey,createdAt:site.totalSlots,expiresAt:site.totalSlots+effect.duration,source:picked.id}));
  const aftermathCue=crossTickEffects.length?`余势牵动：${picked.name}过后，附近环境仍有余波。`:'';
  const worldTags = [...new Set(active.flatMap(entry => entry.worldTags || []))];
  const bannerItems = phenoBuildBannerItems(picked);
  return { slots, entries, active, eligible, probabilities, picked, sampled, bannerItems, commissionBoosts,
    ...(auditDraw && { auditDraw, auditPickedWeight: pickedRow?.weight }), releases, supercritical, cooldownRemainingSlots, regionGuardRemainingSlots, worldTags, crossTickEffects, aftermathCue, ecologyMultiplier:Number(options.blackboard?.ecology?.multiplier??1), projection: projectPhenology(site, slots, options.projectionText ?? catalog?.environmentText?.phenology) };
}

function projectPhenology({ climateFamily, location }, slots, text = {}) {
  const dominantSlots = Object.values(slots).filter(slot => slot.value >= 45)
    .sort((a, b) => b.value - a.value).slice(0, 3);
  const [lead, second] = dominantSlots;
  if (!lead) return { climateFamily, tier: 'calm', dominantSlots, cue: text.calm ?? CALM_PROJECTION_CUE };
  const tier = lead.released ? 'releasing' : lead.value >= 75 ? 'critical' : 'elevated';
  const tone = tier === 'elevated' ? 'elevated' : 'critical';
  const mainCue = text.climate?.[climateFamily]?.[lead.id]?.[tone] ?? CLIMATE_PROJECTION_MATRIX[climateFamily][lead.id][tone];
  const pair = second?.value >= 55 ? [lead.id, second.id].sort().join('+') : '';
  const suffix = pair ? text.compound?.[pair] ?? COMPOUND_PROJECTION_RULES[pair] : '';
  const baseCue = mainCue + (suffix ? `；${suffix}` : '');
  const cue = location.sanctuary ? formatEnvironmentText(text.sanctuary ?? PHENOLOGY_SANCTUARY_PROJECTION_CUE, { cue: baseCue }) : baseCue;
  return { climateFamily, tier, dominantSlots, cue };
}

function createPhenologyExtensions() {
  const prototypeMap = new Map();
  const pulseMap = new Map();
  function set(table, id, value) {
    if (!/^[a-z][a-z0-9_]*$/.test(id)) throw new TypeError('Invalid phenology extension ID');
    table.set(id, value);
    return () => table.get(id) === value && table.delete(id);
  }
  return Object.freeze({
    registerPhenologyPrototype(spec) {
      if (!Array.isArray(spec?.requirements) || !spec.requirements.length || spec.requirements.some(rule =>
        !SLOT_IDS.includes(rule.slot) || !Number.isFinite(rule.min ?? rule.max)) || PHENOLOGY_PROTOTYPES.some(entry => entry.id === spec.id)) {
        throw new TypeError('Invalid phenology prototype');
      }
      return set(prototypeMap, spec.id, prototype(spec.id, spec.name, spec.category, spec.summary,
        spec.requirements.map(rule => ({ ...rule })), [...(spec.worldTags || [])], spec.matchesSite));
    },
    registerPhenologyPulseRule(id, rule) {
      if (typeof rule !== 'function') throw new TypeError('Invalid phenology pulse rule');
      return set(pulseMap, id, rule);
    },
    prototypes: () => [...prototypeMap.keys()].sort().map(id => prototypeMap.get(id)),
    pulseRules: () => [...pulseMap.keys()].sort().map(id => pulseMap.get(id))
  });
}

function createPhenologyDomain(extensions, environmentExtensions) {
  return { id: 'phenology', label: '现象', version: 1, worldbook: {parseEntries:rows => parsePhenomenaEntries(rows, { catalogIdentity:true }),includeDisabled:true}, optionalConsumes: ['weather', 'creature'], capabilities: ['wakeCatalog','pressureProvider','phenologyImpactSource'],
    codexViews: [{ id: 'phenology', domain: 'phenology', label: '现象', kind: 'phenology', capabilities: ['codex','search','prewarm'] }],
    preparePressureReplay({ snapshot, history, catalog, blackboard, turnCtx, extensions: fallback }) {
      return preparePhenologyReplay(snapshot, history, extensions ?? fallback, { msgId: turnCtx.msgId, pickedEntries: catalog?.all || [], blackboard });
    },
    impactSources({ output, catalog }) {
      const hit = output.picked;
      const row = hit && catalog?.all?.find(entry => (hit.id != null && entry.id === hit.id) || (hit.codexId != null && entry.id === hit.codexId) || entry.name === hit.name);
      return row ? [row] : [];
    },
    evaluate: args => evaluateDomainPhenology(args, extensions, false, environmentExtensions?.getEnvironmentText().phenology),
    evaluateSilent: args => evaluateDomainPhenology(args, extensions, true, environmentExtensions?.getEnvironmentText().phenology) };
}
function evaluateDomainPhenology({ upstream, history, snapshot, catalog, poolPolicy, journalState, frequency, turnCtx, blackboard, preparedReplay }, extensions, silent, projectionText) {
  return evaluatePhenology({...snapshot,encounterBand:upstream.creature?.encounterBand ?? 0},
    history, extensions, catalog, { poolPolicy, journalState, frequency, turnCtx: silent ? { ...turnCtx, pureChassisMode:true } : turnCtx, sampled:true, blackboard, preparedReplay, projectionText });
}

module.exports = { createPhenologyDomain,
  createPhenologyExtensions, PHENOLOGY_PROTOTYPES, CLIMATE_FAMILY_BY_TYPE,
  CLIMATE_PROJECTION_MATRIX, COMPOUND_PROJECTION_RULES, CALM_PROJECTION_CUE,
  computePressureSlots, replayPressure, advancePressure, evaluatePhenology, projectPhenology, readSite, projectPhysicalTempC, environmentOf,
  readPhenologySiteTags, readEnvironmentSafety, readEnvironmentIntensity, clampAxis100, clampSlotValue,
  PRESSURE_CAP, SLOT_VALUE_MAX, RELEASE_DAMPING, SLOT_DYNAMICS, PHENOLOGY_EMPTY_WEIGHT, PHENOLOGY_COMMISSION_BOOST
};
