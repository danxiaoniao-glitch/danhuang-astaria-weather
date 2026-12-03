const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('./phenologyRuleEngine');
const { rand01, pickPoolRow, BLACKLIST_WEIGHT, POOL_BOOST_WEIGHT } = require('./poolKernel');
const { environmentOf, environmentSeasonIndex, resolveSafetySite, stepSiteSafety, ENVIRONMENT_WEATHER_SEVERITY, readPhenologySiteTags, readEnvironmentSafety, readEnvironmentIntensity, CLIMATE_FAMILY_BY_TYPE, projectPhysicalTempC, dateFromTotalSlots, simulateRegionAxes, pickBaseWeather } = require('./envKernel');

const SLOTS_PER_DAY = 4;
const DAYS_PER_SEASON = 90;
const HISTORY_SLOTS = 12;
const MAX_REPLAY_SLOTS = 36;
const PRESSURE_CAP = 155;
const SLOT_VALUE_MAX = 155;
const SEVERE_THRESHOLD = 82;
const LEGACY_HIGH_THRESHOLD = 88;
const EXTREME_THRESHOLD = 98;
const SUPERCRITICAL_VALVE = 112;
const SUPERCRITICAL_STREAK_LIMIT = 3;
const RELEASE_DAMPING = Object.freeze({ severe: 0.76, extreme: 0.55 });
const RECEDING_SLOTS_BY_SEVERITY = Object.freeze({ severe: 2, extreme: 3 });
const PHENO_COOLDOWN_SLOTS = Object.freeze({ trace: 2, light: 4, moderate: 8, severe: 20, extreme: 72 });
const EXTREME_REGION_GUARD_SLOTS = 32;
const PHENOLOGY_EMPTY_WEIGHT = 2.2;
const BASE_DECAY = 0.095;
const DRIVE_GAIN = 23;
const RELIEF_GAIN = 0.22;
const MIN_RETENTION = 0.55;
const MAX_DRIVE = 1.80;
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
const CALM_PROJECTION_CUE = '当地自然节律平稳，暂未出现明显变化';
const COMPOUND_PROJECTION_RULES = Object.freeze({
  'drought+heat': '燥热彼此叠压，水汽消散尤快',
  'cold+imbalance': '寒潮伴随乱流，风雪侵袭更显凛冽',
  'heat+mana': '暖意牵引魔力活跃上浮',
  'cold+mana': '低温令游离魔力趋于凝练沉降',
  'imbalance+mana': '充沛魔力受乱流扰动而起伏不稳',
  'drought+imbalance': '久燥水土在乱风下愈发脆弱易扬'
});

const ZERO_PULSE = Object.freeze({});
const WEATHER_PRESSURE_TABLE = Object.freeze({
  'clear:sun':         Object.freeze({ heat: +0.12, cold: -0.08, drought: +0.08 }),
  'clear:partly':      Object.freeze({ heat: +0.06, cold: -0.04, drought: +0.04 }),
  'clear:clear_night': Object.freeze({ heat: -0.06, cold: +0.08, drought: +0.03 }),
  'clear:celestial':   Object.freeze({ heat: +0.04, cold: +0.03, mana: +0.06 }),
  'clear:*':           Object.freeze({ heat: +0.05, drought: +0.04 }),
  'partly:*':          Object.freeze({ drought: -0.02 }),
  'cloudy:*':          Object.freeze({ heat: -0.02, drought: -0.03 }),
  'mist:*':            Object.freeze({ heat: -0.04, drought: -0.14, mana: +0.04, imbalance: +0.04 }),
  'rain_light:*':      Object.freeze({ heat: -0.06, cold: +0.03, drought: -0.18 }),
  'rain:*':            Object.freeze({ heat: -0.10, cold: +0.05, drought: -0.30, imbalance: +0.05 }),
  'wind:sand_heat':    Object.freeze({ heat: +0.12, cold: -0.08, drought: +0.26, imbalance: +0.16 }),
  'wind:*':            Object.freeze({ cold: +0.06, drought: +0.14, imbalance: +0.06 }),
  'snow:*':            Object.freeze({ heat: -0.18, cold: +0.24, drought: -0.12, imbalance: +0.08 }),
  'storm:snow':        Object.freeze({ heat: -0.28, cold: +0.38, drought: -0.10, imbalance: +0.26 }),
  'storm:sand_heat':   Object.freeze({ heat: +0.22, cold: -0.14, drought: +0.36, imbalance: +0.30 }),
  'storm:wind':        Object.freeze({ cold: +0.08, drought: +0.16, imbalance: +0.26 }),
  'storm:thunder':     Object.freeze({ heat: -0.12, drought: -0.36, mana: +0.10, imbalance: +0.24 }),
  'storm:rain':        Object.freeze({ heat: -0.12, cold: +0.06, drought: -0.34, imbalance: +0.20 }),
  'storm:*':           Object.freeze({ heat: -0.08, drought: -0.20, imbalance: +0.22 })
});

const EVENT_PULSE_TABLE = Object.freeze({
  mana_tide:          Object.freeze({ mana: +0.28, imbalance: +0.06 }),
  mana_ebb:           Object.freeze({ mana: -0.18 }),
  eternal_night:      Object.freeze({ heat: -0.20, cold: +0.22, mana: +0.12, imbalance: +0.18 }),
  white_night:        Object.freeze({ heat: +0.06, cold: -0.04, mana: +0.06 }),
  disaster:           Object.freeze({ mana: +0.12, imbalance: +0.38 }),
  special_mana:       Object.freeze({ mana: +0.20, imbalance: +0.12 }),
  special_celestial:  Object.freeze({ mana: +0.12 }),
  local_sovereign:    Object.freeze({ mana: +0.14, imbalance: +0.10 }),
  local_grace:        Object.freeze({ mana: +0.08, imbalance: -0.22 }),
  drought_warn:       Object.freeze({ heat: +0.08, drought: +0.14, imbalance: +0.10 })
});

const CLIMATE_PROJECTION_MATRIX = Object.freeze({
  cryo_alpine: Object.freeze({
    heat:      { elevated: '高寒积雪表层微融，冻土边缘渗出细碎冰水', critical: '积冰成片松动消融，山涧融水骤涨，雪坡暗藏滑塌' },
    cold:      { elevated: '霜气凝重贴地不散，露水与浅滩渐次结冰', critical: '酷寒彻骨封冻水脉，风雪所经处岩木覆满硬霜' },
    drought:   { elevated: '寒风干冽少雪，冻原表层浮冰风化起屑', critical: '空气干冷刺喉，背风坡积雪消瘦，冰裂声频传' },
    mana:      { elevated: '冰晶与高空云层折射微弱奥术辉光，气感清冽', critical: '寒地魔力高度凝滞回荡，金属与冰棱边缘隐现微芒' },
    imbalance: { elevated: '山地风向与气压起伏不定，林雪间静谧反常', critical: '高寒气流剧烈冲撞，冰谷回声紊乱，野外久留易耗体神' }
  }),
  arid_sand: Object.freeze({
    heat:      { elevated: '沙海蓄热不散，午后地气蒸腾使远景微晃', critical: '酷暑炙烤岩沙，日照下热浪灼喉，昼间露天难久留' },
    cold:      { elevated: '荒漠昼夜热量骤散，背阴岩隙透出干冷寒意', critical: '戈壁寒流贴地疾掠，浮沙凝霜，夜间寒气逼人' },
    drought:   { elevated: '地表水汽久匮，浮沙松散易扬，浅滩水线微敛', critical: '赤地燥烈生烟，风过处砂砾割面，浅层湿气近乎涸绝' },
    mana:      { elevated: '晶矿与沙丘表层游离魔力微振，干燥空气偶生静电', critical: '地脉魔力在矿砂间躁动汇聚，风沙摩擦隐带奥术微光' },
    imbalance: { elevated: '沙脊风向频变，流沙与乱流令旧路痕迹难辨', critical: '狂沙与乱压席卷荒原，地貌移易不定，野外行止险急' }
  }),
  geothermal_ash: Object.freeze({
    heat:      { elevated: '地脉余温上涌，岩缝与林间蒸起温热白气', critical: '地热炽盛烘烤地表，焦岩烫手，低洼处热气郁结' },
    cold:      { elevated: '高坡寒流压抑地热，温泉与裂隙白雾低垂凝霜', critical: '严寒封压外围山林，冷风与地脉余热交界处冰雾弥漫' },
    drought:   { elevated: '温燥山风加速水汽蒸发，灰壤干结起尘', critical: '焦土久旱龟裂，浮灰随热风翻卷，地表溪涧显著瘦减' },
    mana:      { elevated: '火山地脉与游离魔力共振，温热气流中灵气活跃', critical: '深层魔力随地热奔涌翻腾，岩脉裂隙间奥术波动剧烈' },
    imbalance: { elevated: '地气起伏不匀，温差与山风交错令周遭气场紧绷', critical: '地热、灰尘与乱流剧烈冲撞，山野震颤感与压迫感倍增' }
  }),
  arcane_mist: Object.freeze({
    heat:      { elevated: '海雾与林冠拢住暖意，潮湿空气略显温闷', critical: '暖湿热气滞留海湾与林间，雾气蒸腾久聚不散' },
    cold:      { elevated: '寒意渗入沿海浓雾，石阶与枝叶凝出冷露薄霜', critical: '冻雾锁住港湾与密林，湿冷寒气直透衣甲' },
    drought:   { elevated: '海风偏干吹散常雾，林表落叶与石岸渐趋干爽', critical: '常年水雾罕见消退，空气干涩，苔痕与浅溪明显萎缩' },
    mana:      { elevated: '雾晶与林间魔力充盈流转，潮声与叶影间气感敏锐', critical: '高浓魔力浸润海雾与树冠，空气凝重如带微弱共鸣' },
    imbalance: { elevated: '潮汐、雾流与魔力节律偶有错拍，视野深浅不定', critical: '乱流搅动浓雾与魔潮，方向感易失，周遭气机紊乱' }
  }),
  humid_mire: Object.freeze({
    heat:      { elevated: '密林与泽地湿热郁蒸，腐殖层散出温热潮气', critical: '暑湿闷热笼罩低地，水汽滚烫滞重，呼吸略感窒闷' },
    cold:      { elevated: '阴冷湿气贴附水面与树根，晨昏白雾寒凉', critical: '寒潮侵入沼泽与密林，泥水半凝，阴寒蚀骨' },
    drought:   { elevated: '雨势暂歇使表层泥沼收干，林间落叶微脆', critical: '湿地水位大幅回落，干裂泥滩裸露，林间水汽反常稀薄' },
    mana:      { elevated: '丰沛水汽吸纳游离魔力，古木与潭水间灵韵微漾', critical: '浓郁魔力淤积于林海深潭，湿雾中隐现微光与低鸣' },
    imbalance: { elevated: '林泽气压低沉，水文涨落与风声透出躁动不安', critical: '浊气、乱风与暴涨水脉交织翻涌，密林泽国步步暗藏险阻' }
  }),
  marine_archipelago: Object.freeze({
    heat:      { elevated: '洋面暖意蒸腾，海风温热湿润，礁石蓄温不退', critical: '烈日炙烤群岛浅海，热浪随潮风扑面，甲板与沙岸滚烫' },
    cold:      { elevated: '偏北冷流掠过海面，浪沫与夜风透出清寒', critical: '罕见寒潮南下压低海温，冷风急浪拍岸，水汽凄冷' },
    drought:   { elevated: '信风干爽少雨，岛礁表土风干，空气盐粒感明显', critical: '群岛久晴少云，淡水溪涧缩减，干热海风吹裂木石' },
    mana:      { elevated: '洋流与潮汐牵引水下魔力，夜海浪花偶泛微光', critical: '远洋魔潮随大浪翻涌汇聚，海天交界处奥术气感浩荡' },
    imbalance: { elevated: '近海风浪节律紊乱，潮位涨落失常，暗流渐急', critical: '狂浪、乱风与旋流在岛链间激烈冲撞，航道与海岸水文险急' }
  }),
  temperate_open: Object.freeze({
    heat:      { elevated: '旷野日照蓄足暖意，午后暖风拂过原野与城郭', critical: '盛暑热浪笼罩平原草场，地面热气升腾，旅途易生困乏' },
    cold:      { elevated: '原野北风转峭，晨昏草叶与屋瓦覆上白霜', critical: '凛冽寒潮横扫旷野，土脉冻硬，浅水河湾结起厚冰' },
    drought:   { elevated: '晴风连日带走表土湿气，官道起尘，草尖微黄', critical: '旷野久旱少雨，田畴与草场干裂扬尘，浅井溪流显著见底' },
    mana:      { elevated: '开阔天穹下地脉魔力平顺渐涨，风中气感清朗活跃', critical: '原野上空魔力潮汐奔涌充沛，旷野远眺可见微弱灵光流转' },
    imbalance: { elevated: '旷野气压与风向频频骤变，天际云势翻涌不定', critical: '强风与剧烈冷暖锋面在原野拉锯，地表和空气的变化加剧' }
  })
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
    ? mod(time.month - 1, 3) * 30 + clampPhenology(time.day || 1, 1, 30) - 1 : HISTORY_SLOTS;
  const totalSlots = Number.isSafeInteger(time.totalSlots) ? time.totalSlots
    : (season * DAYS_PER_SEASON + dayInSeason) * SLOTS_PER_DAY;
  return { view, location, region, subRegion, tags, season, totalSlots, safetySite:resolveSafetySite(location),
    coldSite: isColdSite(region, tags), climateFamily: CLIMATE_FAMILY_BY_TYPE[region?.climateType] || 'temperate_open',
    seed: view.seed ?? snapshot.seed ?? 'astaria-default',
    signals: Object.freeze({
      weatherNames: Object.freeze([snapshot.currentSubRegion?.special?.name, snapshot.currentRegion?.special?.name,
        snapshot.localSurprise?.name, ...(snapshot.globalPhenomena || []).map(item => item?.name)].filter(Boolean)),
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

function estimateSlot(site, slot, normal) {
  const baseTime = site.view.time || {};
  if (site.region?.id && Number.isSafeInteger(baseTime.totalDays)) {
    const dt = dateFromTotalSlots(baseTime, slot);
    const modified=site.subRegion?.climateTypeOverride!=null||site.subRegion?.fiveDayRainRule!=null||site.subRegion?.whiteNightOverride!=null;
    const seed=modified?`${site.seed}|${site.subRegion.id}`:site.seed;
    const axes = simulateRegionAxes(seed,site.region,baseTime,slot,{subRegionId:site.subRegion?.id,...(modified?{axisBias:site.subRegion.axisDelta,worldSeed:site.seed}:{})});
    const weather = pickBaseWeather(seed,site.region,dt,axes,{whiteNight:site.subRegion?.whiteNightOverride??Boolean(site.subRegion?.whiteNightPossible)});
    const temperature = clampAxis100(axes.effectiveTemp), moisture = clampAxis100(axes.effectiveMoist), mana = clampAxis100(axes.effectiveMagic);
    const intensity = clampAxis100(0.7 * Math.abs(temperature - 50) + 0.4 * Math.abs(moisture - 50));
    const dayOfMonth = dt.canonicalDay || (mod(Math.floor(slot / SLOTS_PER_DAY), 30) + 1);
    return { temperature, moisture, mana, intensity, equilibrium:site.safetySite.equilibrium,
      safety:stepSiteSafety({site:site.safetySite,weather}).core,
      weatherKind: weather.kind, weatherIcon: weather.icon, manaTide: dayOfMonth === 15 || dayOfMonth === 16, manaEbb: dayOfMonth === 30 || dayOfMonth === 1 };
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
  return { temperature, moisture, mana, intensity, safety:site.safetySite.equilibrium, equilibrium:site.safetySite.equilibrium,
    weatherKind:'clear',manaTide,manaEbb };
}

function overlayReadings(estimate, view, encounterBand) {
  const axes = view.axes || view;
  const readings = { ...estimate };
  for (const axis of [...CLIMATE_AXES, 'safety', 'intensity']) {
    if (Number.isFinite(axes[axis])) readings[axis] = clampAxis100(axes[axis]);
  }
  const kind = typeof view.weather === 'string' ? view.weather : view.weather?.kind;
  readings.weatherKind = kind ?? estimate.weatherKind;
  readings.weatherIcon = kind ? view.weather?.icon : estimate.weatherIcon;
  readings.equilibrium = view.ecology?.safetyEquilibrium ?? estimate.equilibrium;
  readings.manaTide = view.celestial?.blueMoon?.manaTide ?? view.manaTide ?? estimate.manaTide;
  readings.manaEbb = view.celestial?.blueMoon?.manaEbb ?? view.manaEbb ?? estimate.manaEbb;
  readings.eternalNight = view.celestial?.eternalNight ?? view.eternalNight;
  readings.whiteNight = view.weather?.whiteNight || (view.celestial?.arcticWhiteNight ?? view.whiteNight);
  readings.celestialPeak = view.celestial?.cometPeak || view.celestial?.meteorPeak;
  readings.specialKind = view.specialKind ?? view.special?.kind;
  readings.disaster = Boolean(view.hasDisaster || readings.weatherKind === 'disaster' || readings.specialKind === 'disaster');
  readings.localKind = view.localSurpriseKind ?? view.localSurprise?.kind;
  readings.encounterBand = Number.isInteger(encounterBand) && encounterBand >= 0 && encounterBand <= 3 ? encounterBand : 0;
  readings.droughtWarn = view.droughtWarn;
  return readings;
}

function resolveWeatherPulse(kind = 'cloudy', icon) {
  const k = kind || 'cloudy';
  return WEATHER_PRESSURE_TABLE[`${k}:${icon || '*'}`] || WEATHER_PRESSURE_TABLE[`${k}:*`] || ZERO_PULSE;
}

function collectEventKeys(readings) {
  return [
    readings.manaTide && 'mana_tide',
    readings.manaEbb && 'mana_ebb',
    readings.eternalNight && 'eternal_night',
    readings.whiteNight && 'white_night',
    readings.disaster && 'disaster',
    readings.specialKind === 'mana' && 'special_mana',
    (readings.specialKind === 'celestial' || readings.celestialPeak) && 'special_celestial',
    readings.localKind === 'sovereign' && 'local_sovereign',
    readings.localKind === 'grace' && 'local_grace',
    readings.droughtWarn && 'drought_warn'
  ].filter(Boolean);
}

function pressureDrivers({ temperature, moisture, mana, weatherKind, equilibrium, safety }, normal, coldSite) {
  const thermalAnomaly = temperature - normal.temperature;
  const absHeat = fraction((temperature - 44) / 36);
  const anomHeat = fraction((thermalAnomaly - 7) / 20) * fraction((temperature - 24) / 20);
  const coldThaw = Number(coldSite) * 0.52 * fraction((temperature - Math.max(28, normal.temperature + 6)) / 20);
  const cold = fraction((36 - temperature) / 28);
  const drought = fraction((46 - moisture) / 32);
  const severity=ENVIRONMENT_WEATHER_SEVERITY[weatherKind] ?? 5;
  return {
    heat: clampPhenology(Math.max(absHeat, anomHeat, coldThaw) + 0.35 * fraction((thermalAnomaly - 16) / 28), 0, 1.25),
    cold,
    drought,
    mana: fraction((mana - 44) / 34),
    imbalance: 0.60 * fraction((severity-25)/63) + 0.10 * fraction((equilibrium-safety)/40)
  };
}

function advancePressure(state, base, pulse, options = {}) {
  const next = { ...state };
  const previous = next.value;
  const releaseSeverity = ['severe','extreme'].includes(options.pickedSeverity) ? options.pickedSeverity : null;
  const releaseDriver = options.pickedDriver && Number(options.pickedMin) >= SEVERE_THRESHOLD ? options.pickedDriver : null;
  const imbalance = state.id==='imbalance';
  const drive = Math.max(0, Math.min(MAX_DRIVE, Number(base) + (imbalance ? pulse : Math.max(0, pulse))));
  const retention = Math.max(MIN_RETENTION, 1 - BASE_DECAY - RELIEF_GAIN * Math.max(0, -pulse));
  next.value = clampSlotValue(previous * retention + DRIVE_GAIN * drive * Math.max(0, 1 - previous / PRESSURE_CAP) - (imbalance&&options.localGrace?4:0));
  let releaseEvent = null;
  if (releaseSeverity && releaseDriver === state.id) {
    next.value = clampSlotValue(next.value * RELEASE_DAMPING[releaseSeverity]);
    next.justReleased = true;
    next.receding = RECEDING_SLOTS_BY_SEVERITY[releaseSeverity];
    next.releaseSeverity = releaseSeverity;
    releaseEvent = { slot: next.id, severity: releaseSeverity, value: next.value };
  } else {
    next.justReleased = false;
    if (!options.currentSlot && next.receding > 0) next.receding--;
    if (!next.receding) next.releaseSeverity = null;
  }
  next.released = Boolean(next.value >= LEGACY_HIGH_THRESHOLD || next.justReleased);
  next.highStreak = next.value >= SUPERCRITICAL_VALVE && !releaseEvent ? (next.highStreak || 0) + 1 : 0;
  if (next.highStreak >= SUPERCRITICAL_STREAK_LIMIT) {
    next.value = clampSlotValue(next.value * 0.82);
    next.highStreak = 0;
    next.supercriticalRelease = true;
  } else next.supercriticalRelease = false;
  next.cooldown = next.receding;
  const change = next.value - previous;
  next.trend = change >= 0.5 ? 'rising' : change <= -0.5 ? 'falling' : 'steady';
  return { state:next, releaseEvent, highStreak:next.highStreak };
}

// Historical samples can be flat readings, environment views, or floor records with a snapshot.
// Timestamped samples use their actual slot. Undated sequences are ordered oldest to newest.
function historyBySlot(history, site, options = {}) {
  const bySlot = new Map();
  if (!Array.isArray(history)) return bySlot;
  const cutoff = options.msgId == null ? null : Number(options.msgId);
  history.forEach((row, index) => {
    if (!row || (cutoff != null && row.msgId != null && Number(row.msgId) >= cutoff)) return;
    const view = environmentOf(row.snapshot || row);
    const location = view.location;
    if (location?.regionId && location.regionId !== site.location.regionId) return;
    if (location?.subRegionId && location.subRegionId !== site.location.subRegionId) return;
    const slot = view.time?.totalSlots ?? view.totalSlots ?? row.totalSlots ?? (site.totalSlots - history.length + index);
    if (!Number.isSafeInteger(slot) || slot < site.totalSlots - MAX_REPLAY_SLOTS || slot > site.totalSlots) return;
    const older = bySlot.get(slot);
    const encounterBand = Math.max(older?.encounterBand ?? 0, Number.isInteger(row.encounterBand) && row.encounterBand >= 0 && row.encounterBand <= 3 ? row.encounterBand : 0);
    const useRow = !older || row.msgId == null || older.msgId == null || Number(row.msgId) >= Number(older.msgId);
    bySlot.set(slot, useRow ? {view,msgId:row.msgId,encounterBand,phenomenaPicked:row.phenomenaPicked || []} : {...older,encounterBand});
  });
  return bySlot;
}

function replayPressure(snapshot, site, history, extensions, options = {}) {
  const bySlot = historyBySlot(history, site, options);
  const releases = [];
  let supercritical = 0;
  const slots = Object.fromEntries(SLOT_IDS.map(id => [id, {
    id, ...SLOT_CONFIG[id], releaseThreshold: LEGACY_HIGH_THRESHOLD, value: 0, trend: 'steady', cooldown: 0, receding: 0, justReleased: false, released: false, highStreak: 0, releaseSeverity: null
  }]));
  const oldest = [...bySlot.keys()].reduce((start, slot) => Math.min(start, slot), site.totalSlots - HISTORY_SLOTS);
  let current;
  for (let offset = oldest - site.totalSlots; offset <= 0; offset++) {
    const slot = site.totalSlots + offset;
    const isCurrent = offset === 0;
    const normal = normalAxes(site, isCurrent ? site.season : slotSeason(slot));
    const sample = bySlot.get(slot);
    const view = isCurrent ? site.view : sample?.view || {};
    const hasHistoricalAxes = !isCurrent && view.axes && CLIMATE_AXES.every(axis => Number.isFinite(view.axes[axis]));
    const estimate = hasHistoricalAxes && view.weather?.kind ? {temperature:view.axes.temperature,moisture:view.axes.moisture,mana:view.axes.mana,
      intensity:view.axes.intensity ?? 0,safety:view.axes.safety ?? site.safetySite.equilibrium,equilibrium:site.safetySite.equilibrium,
      manaTide:view.celestial?.blueMoon?.manaTide ?? view.manaTide,manaEbb:view.celestial?.blueMoon?.manaEbb ?? view.manaEbb} : estimateSlot(site,slot,normal);
    const encounterBand=isCurrent?Math.max(snapshot.encounterBand ?? 0,sample?.encounterBand ?? 0):sample?.encounterBand;
    const readings = overlayReadings(estimate, view, encounterBand);
    const drivers = pressureDrivers(readings, normal, site.coldSite);
    const weatherPulse = resolveWeatherPulse(readings.weatherKind, readings.weatherIcon);
    const eventPulses = collectEventKeys(readings).map(key => EVENT_PULSE_TABLE[key]);
    for (const rule of extensions?.pulseRules() || []) {
      const pulse = rule(Object.freeze({ ...readings }), slot) || {};
      eventPulses.push(Object.fromEntries(SLOT_IDS.filter(id => Number.isFinite(pulse[id])).map(id => [id, pulse[id]])));
    }
    if (isCurrent) current = readings;
    for (const id of SLOT_IDS) {
      const pulse = eventPulses.reduce((sum, event) => sum + (event[id] ?? 0), weatherPulse[id] ?? 0) +
        (id==='imbalance'?[0,.12,.24,.38][readings.encounterBand]:0);
      const picked = !isCurrent && (sample?.phenomenaPicked || []).map(id => options.pickedEntries?.find(entry => entry.id === id)).find(Boolean);
      const driver = picked?.rule?.slotGates?.[0];
      const driverMin = driver?.min ?? (driver?.stage === 'high' ? LEGACY_HIGH_THRESHOLD : null);
      const advanced = advancePressure(slots[id], drivers[id], pulse, { currentSlot:isCurrent, localGrace:readings.localKind==='grace', pickedSeverity:picked?.rule?.severity, pickedDriver:driver?.slot, pickedMin:driverMin });
      slots[id] = advanced.state;
      if (advanced.releaseEvent) releases.push(advanced.releaseEvent);
      if (slots[id].supercriticalRelease) supercritical++;
    }
  }
  return { slots, current, releases, supercritical };
}

// Both public evaluators accept a world snapshot or its environment view and optional prior samples.
function computePressureSlots(snapshot = {}, history, extensions, options) {
  return replayPressure(snapshot, readSite(snapshot), history, extensions, options).slots;
}

function evaluatePhenology(snapshot = {}, history, extensions, catalog, options = {}) {
  const site = readSite(snapshot);
  const activeEffects=options.blackboard?.activeCrossTickEffects||[];
  const offsets=Object.create(null);
  for(const effect of activeEffects)if(typeof effect.axis==='string'&&Number.isFinite(effect.offset))offsets[effect.axis]=(offsets[effect.axis]||0)+effect.offset;
  const pickedEntries = catalog?.all?.length ? catalog.all : [];
  const { slots, current, releases, supercritical } = replayPressure(snapshot, site, history, extensions, { ...options, msgId: options.turnCtx?.msgId ?? options.msgId, pickedEntries });
  for(const [axis,value] of Object.entries(offsets))if(axis.startsWith('slot.')&&slots[axis.slice(5)])slots[axis.slice(5)].value=Math.max(0,Math.min(SLOT_VALUE_MAX,slots[axis.slice(5)].value+value));
  const entries = (catalog?.all?.length ? [] : PHENOLOGY_PROTOTYPES).concat(extensions?.prototypes() || []).map(({ matchesSite, requirements: bounds, ...entry }) => {
    const requirements = bounds.map(bound => {
      const { value } = slots[bound.slot];
      const met = bound.min != null ? value >= bound.min : value <= bound.max;
      const ratio = met ? 1 : bound.min != null ? value / bound.min : bound.max / value;
      return { ...bound, value, ratio, met };
    });
    const siteMatches = Boolean(matchesSite({ ...site, safety: current.safety }));
    return { ...entry, requirements, siteMatches, active: siteMatches && requirements.every(requirement => requirement.met) };
  });
  if (catalog?.all) entries.push(...catalog.all.map(e => evaluatePhenomenaRule(e,site,slots)));
  let active = entries.filter(entry => entry.active);
  const msgId = options.turnCtx?.msgId ?? options.msgId;
  const priorFloors = Array.isArray(history) ? history.filter(row => row?.msgId != null && (msgId == null || Number(row.msgId) < Number(msgId))).sort((a,b) => Number(b.msgId) - Number(a.msgId)) : [];
  const pickedHistory = priorFloors.flatMap(row => (row.phenomenaPicked || []).map(id => ({ id, row })));
  const slotDistance = row => {
    const pastTime = row.snapshot?.time || row.snapshot?.environment?.time || row.time || environmentOf(row.snapshot || row).time;
    return Number.isSafeInteger(site.totalSlots) && Number.isSafeInteger(pastTime?.totalSlots)
      ? Math.max(0, site.totalSlots - pastTime.totalSlots) : Math.max(0, (Number(msgId) - Number(row.msgId)) * SLOTS_PER_DAY);
  };
  const cooldownRemainingSlots = Object.fromEntries(active.map(entry => {
    const cooldown = PHENO_COOLDOWN_SLOTS[entry.rule?.severity] || 0;
    const last = pickedHistory.find(item => item.id === entry.id);
    return [entry.id, last ? Math.max(0, cooldown - slotDistance(last.row)) : 0];
  }));
  const lastExtreme = pickedHistory.find(item => catalog?.all?.find(entry => entry.id === item.id)?.rule?.severity === 'extreme'
    && item.row.snapshot?.location?.regionId === site.location.regionId);
  const regionGuardRemainingSlots = lastExtreme ? Math.max(0, EXTREME_REGION_GUARD_SLOTS - slotDistance(lastExtreme.row)) : 0;
  const eligible = active.filter(entry => !options.poolPolicy?.mutedIds?.includes(entry.id)
    && !(entry.rule?.slotGates || []).some(g => g.stage === 'mid' && slots[g.slot]?.receding > 0)
    && cooldownRemainingSlots[entry.id] <= 0
    && !(regionGuardRemainingSlots > 0 && entry.rule?.severity === 'extreme')
    && !(site.location.sanctuary && entry.rule?.valence !== 'good' && entry.rule?.allowSanctuary !== true && entry.rule?.globalScope !== 'always'));
  const unlocked = options.journalState?.unlocked || {};
  const globalMode = options.poolPolicy?.global?.unlockedMode;
  const rows = eligible.map(entry => {
    const mode = options.poolPolicy?.modes?.[entry.id];
    let multiplier = mode === 'down' || mode === 'downweight' ? BLACKLIST_WEIGHT : mode === 'up' || mode === 'upweight' ? POOL_BOOST_WEIGHT : 1;
    if (unlocked[entry.id] && globalMode === 'mute') multiplier = 0;
    else if (unlocked[entry.id] && globalMode === 'downweight') multiplier *= BLACKLIST_WEIGHT;
    return { entry, weight: Math.max(0, Number(entry.baseWeight ?? entry.rule?.weight ?? 1) * multiplier) };
  }).filter(row => row.weight > 0);
  const sampled = Boolean(options.turnCtx?.pureChassisMode) || options.sampled === true || options.pickRoll != null || msgId != null;
  const pickedRow = sampled && !options.turnCtx?.pureChassisMode && options.poolPolicy?.enabled !== false
    ? pickPoolRow([...rows, { entry:null, id:'__empty__', weight:PHENOLOGY_EMPTY_WEIGHT }],
      Number.isFinite(Number(options.pickRoll)) ? Number(options.pickRoll) : rand01(`pheno_pick|${site.seed}|${site.location.regionId || ''}|${site.location.subRegionId || ''}|${site.totalSlots}`),
      rows.reduce((sum,row) => sum + row.weight, 0) + PHENOLOGY_EMPTY_WEIGHT) : null;
  const picked = pickedRow?.entry || null;
  const driver = picked?.rule?.slotGates?.[0];
  const driverMin = driver?.min;
  if (picked && ['severe','extreme'].includes(picked.rule?.severity) && driver && Number(driverMin) >= SEVERE_THRESHOLD && slots[driver.slot]) {
    const state = slots[driver.slot];
    state.value = clampSlotValue(state.value * RELEASE_DAMPING[picked.rule.severity]);
    state.justReleased = true; state.released = true;
    state.receding = RECEDING_SLOTS_BY_SEVERITY[picked.rule.severity]; state.cooldown = state.receding;
    state.releaseSeverity = picked.rule.severity;
    state.highStreak = 0;
    releases.push({ slot:driver.slot, severity:picked.rule.severity, value:state.value, pickedId:picked.id });
    for (const entry of entries) {
      const gate = entry.rule?.slotGates?.find(item => item.slot === driver.slot);
      if (gate) {
        const min = gate.min ?? ({low:45,mid:65,high:88}[gate.stage] ?? 0);
        const max = gate.max ?? ({low:65,mid:88,high:Infinity}[gate.stage] ?? Infinity);
        const value = slots[driver.slot].value;
        const met = gate.stage === 'custom' && gate.min == null && gate.max == null || value >= min && value < max || gate.stage === 'high' && state.released;
        const requirement = entry.requirements?.find(item=>item.slot===driver.slot);
        if (requirement) Object.assign(requirement,{value,min,max,met,ratio:met?1:min?Math.min(1,value/min):0});
        entry.active = entry.siteMatches && entry.requirements.every(item=>item.met);
      }
    }
    active = entries.filter(entry=>entry.active);
  }
  const crossTickEffects=(picked?.rule?.crossTickEffects || []).map((effect,index)=>({...effect,id:`${msgId ?? site.totalSlots}:${picked.id}:${index}`,
    sourceFloor:msgId,siteKey:site.safetySite.siteKey,createdAt:site.totalSlots,expiresAt:site.totalSlots+effect.duration,source:picked.id}));
  const aftermathCue=crossTickEffects.length?`余势牵动：${picked.name}过后，附近环境仍有余波。`:'';
  const worldTags = [...new Set(active.flatMap(entry => entry.worldTags || []))];
  return { slots, entries, active, eligible, picked, sampled, releases, supercritical, cooldownRemainingSlots, regionGuardRemainingSlots, worldTags, crossTickEffects, aftermathCue, ecologyMultiplier:Number(options.blackboard?.ecology?.multiplier??1), projection: projectPhenology(site, slots) };
}

function projectPhenology({ climateFamily, location }, slots) {
  const dominantSlots = Object.values(slots).filter(slot => slot.value >= 45)
    .sort((a, b) => b.value - a.value).slice(0, 3);
  const [lead, second] = dominantSlots;
  if (!lead) return { climateFamily, tier: 'calm', dominantSlots, cue: CALM_PROJECTION_CUE };
  const tier = lead.released ? 'releasing' : lead.value >= 75 ? 'critical' : 'elevated';
  const cell = CLIMATE_PROJECTION_MATRIX[climateFamily][lead.id];
  const suffix = second?.value >= 55 ? COMPOUND_PROJECTION_RULES[[lead.id, second.id].sort().join('+')] : '';
  const baseCue = (tier === 'elevated' ? cell.elevated : cell.critical) + (suffix ? `；${suffix}` : '');
  const cue = location.sanctuary ? `结界外${baseCue}，帷幕内仍维持恒温静谧` : baseCue;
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

function createPhenologyDomain(extensions) {
  return { id: 'phenology', label: '现象', version: 1, worldbook: {parseEntries:parsePhenomenaEntries,includeDisabled:true}, consumes: ['weather', 'creature'],
    evaluate: args => evaluateDomainPhenology(args, extensions, false),
    evaluateSilent: args => evaluateDomainPhenology(args, extensions, true) };
}
function evaluateDomainPhenology({ upstream, history, snapshot, catalog, poolPolicy, journalState, turnCtx, blackboard }, extensions, silent) {
  return evaluatePhenology({...snapshot,encounterBand:upstream.creature?.encounterBand ?? 0},
    history, extensions, catalog, { poolPolicy, journalState, turnCtx: silent ? { ...turnCtx, pureChassisMode:true } : turnCtx, sampled:true, blackboard });
}

module.exports = { createPhenologyDomain,
  createPhenologyExtensions, PHENOLOGY_PROTOTYPES, WEATHER_PRESSURE_TABLE, EVENT_PULSE_TABLE, CLIMATE_FAMILY_BY_TYPE,
  CLIMATE_PROJECTION_MATRIX, COMPOUND_PROJECTION_RULES, CALM_PROJECTION_CUE,
  computePressureSlots, replayPressure, advancePressure, evaluatePhenology, readSite, projectPhysicalTempC, environmentOf,
  readPhenologySiteTags, readEnvironmentSafety, readEnvironmentIntensity, clampAxis100, clampSlotValue,
  PRESSURE_CAP, SLOT_VALUE_MAX, SEVERE_THRESHOLD, LEGACY_HIGH_THRESHOLD, EXTREME_THRESHOLD, SUPERCRITICAL_VALVE,
  SUPERCRITICAL_STREAK_LIMIT, RELEASE_DAMPING, RECEDING_SLOTS_BY_SEVERITY, PHENO_COOLDOWN_SLOTS,
  EXTREME_REGION_GUARD_SLOTS, PHENOLOGY_EMPTY_WEIGHT, DRIVE_GAIN, MAX_DRIVE
};
