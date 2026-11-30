const { rand01 } = require('./poolKernel');
const { REGION_BY_ID, SUBREGION_BY_ID } = require('./regions');

const SLOTS_PER_DAY = 4;
const DAYS_PER_SEASON = 90;
const HISTORY_SLOTS = 12;
const MAX_REPLAY_SLOTS = 36;
const COOLDOWN_SLOTS = 2;
const PRESSURE_CAP = 138;
const BASE_DECAY = 0.095;
const DRIVE_GAIN = 23;
const RELIEF_GAIN = 0.22;
const MIN_RETENTION = 0.55;
const MAX_DRIVE = 1.65;
const RELEASE_THRESHOLD = 88;
const COOLDOWN_DECAY = 0.84;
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
const INHERITABLE_REGION_TAGS = new Set([
  'arctic', 'arctic_edge', 'cold', 'high_altitude',
  'plain', 'steppe', 'grassland', 'forest', 'rainforest', 'desert',
  'volcano', 'dragon', 'ash', 'arcane', 'fairy', 'mist', 'wind', 'mineral', 'undead', 'exile'
]);
const SETTLED_SITE_TAGS = ['city', 'church', 'academy', 'port', 'citySquare'];
const HAZARDOUS_SITE_TAGS = ['swamp', 'battlefield', 'ash', 'undead', 'exile'];
const ENVIRONMENT_WEATHER_SEVERITY = Object.freeze({ clear: 5, partly: 10, cloudy: 18, mist: 27, rain_light: 32, wind: 42, rain: 52, snow: 60, storm: 88, disaster: 100 });
const CALM_PROJECTION_CUE = '时序与水土气机平顺，暂无显著蓄压异动倾向';
const CLIMATE_FAMILY_BY_TYPE = Object.freeze({
  arctic: 'cryo_alpine', subarctic_maritime: 'cryo_alpine', alpine_cold: 'cryo_alpine', high_alpine: 'cryo_alpine',
  storm_desert: 'arid_sand', arid_desert: 'arid_sand',
  volcanic_geothermal: 'geothermal_ash', dragon_wild: 'geothermal_ash',
  mist_coast: 'arcane_mist', magical_forest_coast: 'arcane_mist',
  rainforest: 'humid_mire', necrotic_swamp: 'humid_mire',
  tropical_marine: 'marine_archipelago',
  temperate_plain: 'temperate_open', steppe: 'temperate_open'
});
const THERMAL_INERTIA_BY_FAMILY = Object.freeze({
  marine_archipelago: 0.35, humid_mire: 0.40, arcane_mist: 0.48, temperate_open: 0.58,
  geothermal_ash: 0.60, cryo_alpine: 0.65, arid_sand: 0.75
});
const CELSIUS_SPLINE_KNOTS = [[0, -36], [12, -16], [20, -5], [24, 0], [40, 10], [60, 22], [80, 35], [100, 46]];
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
  local_grace:        Object.freeze({ mana: +0.08, imbalance: -0.08 }),
  creature_encounter: Object.freeze({ imbalance: +0.16 }),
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
    imbalance: { elevated: '旷野气压与风向频频骤变，天际云势翻涌不定', critical: '强风与剧烈冷暖锋面在原野拉锯，水土气机紊乱动荡' }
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

const clampPhenology = (value, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const fraction = value => clampPhenology(value, 0, 1);
const mod = (value, size) => ((value % size) + size) % size;
const slotSeason = slot => Math.floor(mod(Math.floor(slot / SLOTS_PER_DAY), DAYS_PER_SEASON * 4) / DAYS_PER_SEASON);

function phenologyShelterBase(location, tags) {
  return location.sanctuary ? 100 : location.isOutdoor === false ? 82
    : SETTLED_SITE_TAGS.some(tag => tags.has(tag)) ? 72
      : HAZARDOUS_SITE_TAGS.some(tag => tags.has(tag)) ? 40 : 48;
}

function readEnvironmentSafety(location, tags, weather, hasDisaster) {
  const severity = ENVIRONMENT_WEATHER_SEVERITY[weather.kind] || 5;
  return clampPhenology(phenologyShelterBase(location, tags) - 0.23 * severity - (hasDisaster ? 28 : 0));
}

function readEnvironmentIntensity(weather, axes) {
  const thermal = 2 * Math.abs((axes.effectiveTemp ?? 50) - 50);
  const moisture = 2 * Math.abs((axes.effectiveMoist ?? 50) - 50);
  const severity = ENVIRONMENT_WEATHER_SEVERITY[weather.kind] || 5;
  return clampPhenology(0.35 * thermal + 0.2 * moisture + 0.45 * severity);
}

function environmentOf(input = {}) {
  const view = input.environment || input.currentRegion?.environment;
  const location = view?.location || input.location || {};
  const region = input.currentRegion || input.regions?.[location.regionId];
  const subRegion = input.currentSubRegion || region?.subRegions?.find(row => row.id === location.subRegionId);
  const local = subRegion || region;
  if (!view && !local) return input;
  const axes = local?.axes || {};
  const weather = view?.weather || local?.base || {};
  const specialKind = view?.specialKind ?? local?.special?.kind ?? input.specialKind;
  const hasDisaster = view?.hasDisaster ?? Boolean(input.hasDisaster || weather.kind === 'disaster' || specialKind === 'disaster'
    || (!subRegion && region?.hasDisaster));
  const resolvedAxes = view?.axes || {};
  const temperature = resolvedAxes.temperature ?? axes.effectiveTemp;
  const moisture = resolvedAxes.moisture ?? axes.effectiveMoist;
  return {
    ...view,
    seed: view?.seed ?? input.seed,
    location,
    time: view?.time || input.time,
    axes: {
      temperature, moisture, mana: resolvedAxes.mana ?? axes.effectiveMagic,
      safety: resolvedAxes.safety ?? readEnvironmentSafety(location, readPhenologySiteTags(location).tags, weather, hasDisaster),
      intensity: resolvedAxes.intensity ?? readEnvironmentIntensity(weather, { effectiveTemp: temperature, effectiveMoist: moisture })
    },
    weather,
    hasDisaster,
    specialKind,
    droughtWarn: view?.droughtWarn ?? region?.droughtWarn ?? input.droughtWarn,
    localSurprise: input.localSurprise || view?.localSurprise,
    celestial: { ...input.celestial, ...view?.celestial },
    forecastNext: view?.forecastNext || input.forecastNext || region?.forecastNext
  };
}

function readPhenologySiteTags(location) {
  const region = REGION_BY_ID[location.regionId];
  const candidate = SUBREGION_BY_ID[location.subRegionId];
  const subRegion = candidate?.regionId === region?.id ? candidate : undefined;
  const regionTags = region?.tags || [];
  const tags = new Set(subRegion ? [...regionTags.filter(tag => INHERITABLE_REGION_TAGS.has(tag)), ...subRegion.tags] : regionTags);
  for (const [tag, present] of Object.entries(location.microTags || {})) {
    if (!present) continue;
    // These flags also inherit macro-region tags. A resolved inland site uses local tags.
    if (subRegion && (tag === 'forest' || tag === 'coast' || tag === 'swamp')) continue;
    tags.add(tag);
  }
  const leafRaw = String(location.raw || '').split(/[-·]/).pop() || '';
  if (/港|海岸|沿海|海湾|群岛|环礁/.test(leafRaw)) tags.add('coast');
  if (/沼泽|湿地/.test(leafRaw)) tags.add('swamp');
  return { region, subRegion, tags };
}

function readSite(snapshot) {
  const view = environmentOf(snapshot);
  const location = view.location || {};
  const { region, subRegion, tags } = readPhenologySiteTags(location);
  const time = view.time || {};
  const season = Number.isInteger(time.seasonIndex) ? clampPhenology(time.seasonIndex, 0, 3)
    : time.month >= 1 && time.month <= 12 ? Math.floor((time.month - 1) / 3)
      : Number.isSafeInteger(time.totalSlots) ? slotSeason(time.totalSlots) : 0;
  const dayInSeason = time.month >= 1 && time.month <= 12
    ? mod(time.month - 1, 3) * 30 + clampPhenology(time.day || 1, 1, 30) - 1 : HISTORY_SLOTS;
  const totalSlots = Number.isSafeInteger(time.totalSlots) ? time.totalSlots
    : (season * DAYS_PER_SEASON + dayInSeason) * SLOTS_PER_DAY;
  return { view, location, region, subRegion, tags, season, totalSlots,
    coldSite: isColdSite(region, tags), climateFamily: CLIMATE_FAMILY_BY_TYPE[region?.climateType] || 'temperate_open',
    seed: view.seed ?? snapshot.seed ?? 'astaria-default' };
}

function normalAxes(site, season) {
  const base = site.region?.seasonal[season] || [50, 50, 50];
  return Object.fromEntries(CLIMATE_AXES.map((axis, index) => [axis,
    clampPhenology(base[index] + (site.subRegion?.axisDelta?.[CLIMATE_DELTAS[index]] || 0))
  ]));
}

function estimateSlot(site, slot, normal) {
  const day = Math.floor(slot / SLOTS_PER_DAY);
  const key = `phenology|${site.seed}|${site.region?.id || ''}|${site.subRegion?.id || ''}|${day}`;
  const jitter = (axis, spread) => (2 * rand01(`${key}|${axis}`) - 1) * spread;
  // The canonical calendar has 30-day months. The blue moon is full on days 15 and 16.
  const dayOfMonth = mod(day, 30) + 1;
  const manaTide = dayOfMonth === 15 || dayOfMonth === 16;
  const temperature = clampPhenology(normal.temperature + jitter('temperature', 9) + [0, 5, 1, -5][mod(slot, SLOTS_PER_DAY)]);
  const moisture = clampPhenology(normal.moisture + jitter('moisture', 9));
  const mana = clampPhenology(normal.mana + jitter('mana', 7) + (manaTide ? 12 : 0));
  const intensity = clampPhenology(0.7 * Math.abs(temperature - 50) + 0.4 * Math.abs(moisture - 50) + jitter('intensity', 5));
  const shelter = phenologyShelterBase(site.location, site.tags);
  return { temperature, moisture, mana, intensity, safety: clampPhenology(shelter - 0.15 * intensity),
    manaTide, manaEbb: dayOfMonth === 30 || dayOfMonth === 1 };
}

function overlayReadings(estimate, view, creaturePicked) {
  const axes = view.axes || view;
  const readings = { ...estimate };
  for (const axis of [...CLIMATE_AXES, 'safety', 'intensity']) {
    if (Number.isFinite(axes[axis])) readings[axis] = clampPhenology(axes[axis]);
  }
  readings.weatherKind = typeof view.weather === 'string' ? view.weather : view.weather?.kind;
  readings.weatherIcon = view.weather?.icon;
  readings.manaTide = view.celestial?.blueMoon?.manaTide ?? view.manaTide ?? estimate.manaTide;
  readings.manaEbb = view.celestial?.blueMoon?.manaEbb ?? view.manaEbb ?? estimate.manaEbb;
  readings.eternalNight = view.celestial?.eternalNight ?? view.eternalNight;
  readings.whiteNight = view.weather?.whiteNight || (view.celestial?.arcticWhiteNight ?? view.whiteNight);
  readings.celestialPeak = view.celestial?.cometPeak || view.celestial?.meteorPeak;
  readings.specialKind = view.specialKind ?? view.special?.kind;
  readings.disaster = Boolean(view.hasDisaster || readings.weatherKind === 'disaster' || readings.specialKind === 'disaster');
  readings.localKind = view.localSurprise?.kind;
  readings.encounter = Boolean((creaturePicked ?? view.creaturePicked)?.length);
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
    readings.encounter && 'creature_encounter',
    readings.droughtWarn && 'drought_warn'
  ].filter(Boolean);
}

function pressureDrivers({ temperature, moisture, mana, intensity, safety }, normal, coldSite) {
  const thermalAnomaly = temperature - normal.temperature;
  const absHeat = fraction((temperature - 44) / 36);
  const anomHeat = fraction((thermalAnomaly - 7) / 20) * fraction((temperature - 24) / 20);
  const coldThaw = Number(coldSite) * 0.52 * fraction((temperature - Math.max(28, normal.temperature + 6)) / 20);
  const cold = fraction((36 - temperature) / 28);
  const drought = fraction((46 - moisture) / 32);
  const extreme = Math.max(0.7 * drought + 0.3 * absHeat, 0.6 * cold);
  return {
    heat: clampPhenology(Math.max(absHeat, anomHeat, coldThaw) + 0.35 * fraction((thermalAnomaly - 16) / 28), 0, 1.25),
    cold,
    drought,
    mana: fraction((mana - 44) / 34),
    imbalance: clampPhenology(0.50 * fraction((intensity - 22) / 50) + 0.42 * fraction((62 - safety) / 40)
      + 0.22 * fraction((extreme - 0.52) / 0.42), 0, 1.15)
  };
}

function advancePressure(state, base, pulse) {
  const previous = state.value;
  if (state.cooldown > 0) {
    state.value *= COOLDOWN_DECAY;
    state.cooldown--;
    state.released = false;
  } else {
    const drive = clampPhenology(base + Math.max(0, pulse), 0, MAX_DRIVE);
    const retention = Math.max(MIN_RETENTION, 1 - BASE_DECAY - RELIEF_GAIN * Math.max(0, -pulse));
    state.value = clampPhenology(previous * retention + DRIVE_GAIN * drive * Math.max(0, 1 - previous / PRESSURE_CAP));
    state.released = state.value >= RELEASE_THRESHOLD;
    if (state.released) state.cooldown = COOLDOWN_SLOTS;
  }
  const change = state.value - previous;
  state.trend = change >= 0.5 ? 'rising' : change <= -0.5 ? 'falling' : 'steady';
}

// Historical samples can be flat readings, environment views, or floor records with a snapshot.
// Timestamped samples use their actual slot. Undated sequences are ordered oldest to newest.
function historyBySlot(history, site) {
  const bySlot = new Map();
  if (!Array.isArray(history)) return bySlot;
  history.forEach((row, index) => {
    if (!row) return;
    const view = environmentOf(row.snapshot || row);
    const location = view.location;
    if (location?.regionId && location.regionId !== site.location.regionId) return;
    if (location?.subRegionId && location.subRegionId !== site.location.subRegionId) return;
    const slot = view.time?.totalSlots ?? view.totalSlots ?? row.totalSlots ?? (site.totalSlots - history.length + index);
    if (!Number.isSafeInteger(slot) || slot < site.totalSlots - MAX_REPLAY_SLOTS || slot > site.totalSlots) return;
    const creaturePicked = row.creaturePicked?.length ? row.creaturePicked : bySlot.get(slot)?.creaturePicked;
    bySlot.set(slot, { view, creaturePicked });
  });
  return bySlot;
}

function replayPressure(snapshot, site, history) {
  const bySlot = historyBySlot(history, site);
  const slots = Object.fromEntries(SLOT_IDS.map(id => [id, {
    id, ...SLOT_CONFIG[id], releaseThreshold: RELEASE_THRESHOLD, value: 0, trend: 'steady', cooldown: 0, released: false
  }]));
  const oldest = [...bySlot.keys()].reduce((start, slot) => Math.min(start, slot), site.totalSlots - HISTORY_SLOTS);
  let current;
  for (let offset = oldest - site.totalSlots; offset <= 0; offset++) {
    const slot = site.totalSlots + offset;
    const isCurrent = offset === 0;
    const normal = normalAxes(site, isCurrent ? site.season : slotSeason(slot));
    const sample = bySlot.get(slot);
    const estimate = estimateSlot(site, slot, normal);
    const view = isCurrent ? site.view : sample?.view || {};
    const creaturePicked = isCurrent ? snapshot.creaturePicked ?? sample?.creaturePicked : sample?.creaturePicked;
    const readings = overlayReadings(estimate, view, creaturePicked);
    const drivers = pressureDrivers(readings, normal, site.coldSite);
    const weatherPulse = resolveWeatherPulse(readings.weatherKind, readings.weatherIcon);
    const eventPulses = collectEventKeys(readings).map(key => EVENT_PULSE_TABLE[key]);
    if (isCurrent) current = readings;
    for (const id of SLOT_IDS) {
      const pulse = eventPulses.reduce((sum, event) => sum + (event[id] ?? 0), weatherPulse[id] ?? 0);
      advancePressure(slots[id], drivers[id], pulse);
    }
  }
  return { slots, current };
}

// Both public evaluators accept a world snapshot or its environment view and optional prior samples.
function computePressureSlots(snapshot = {}, history) {
  return replayPressure(snapshot, readSite(snapshot), history).slots;
}

function evaluatePhenology(snapshot = {}, history) {
  const site = readSite(snapshot);
  const { slots, current } = replayPressure(snapshot, site, history);
  const entries = PHENOLOGY_PROTOTYPES.map(({ matchesSite, requirements: bounds, ...entry }) => {
    const requirements = bounds.map(bound => {
      const { value } = slots[bound.slot];
      const met = bound.min != null ? value >= bound.min : value <= bound.max;
      const ratio = met ? 1 : bound.min != null ? value / bound.min : bound.max / value;
      return { ...bound, value, ratio, met };
    });
    const siteMatches = Boolean(matchesSite({ ...site, safety: current.safety }));
    return { ...entry, requirements, siteMatches, active: siteMatches && requirements.every(requirement => requirement.met) };
  });
  const active = entries.filter(entry => entry.active);
  const worldTags = [...new Set(active.flatMap(entry => entry.worldTags))];
  return { slots, entries, active, worldTags, projection: projectPhenology(site, slots) };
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

function projectPhysicalTempC(snapshot = {}) {
  const site = readSite(snapshot);
  const base = normalAxes(site, site.season).temperature;
  const effective = (site.view.axes || site.view).temperature;
  // The sanctuary reference is 21°C, inside the 40–60 spline segment.
  const calibratedAxis = site.location.sanctuary ? 40 + (21 - 10) * (60 - 40) / (22 - 10)
    : clampPhenology(base + THERMAL_INERTIA_BY_FAMILY[site.climateFamily] * ((Number.isFinite(effective) ? effective : base) - base));
  const upper = CELSIUS_SPLINE_KNOTS.findIndex(([x], index) => index > 0 && calibratedAxis <= x);
  const [x0, y0] = CELSIUS_SPLINE_KNOTS[upper - 1];
  const [x1, y1] = CELSIUS_SPLINE_KNOTS[upper];
  const c = site.location.sanctuary ? 21 : y0 + (y1 - y0) * (calibratedAxis - x0) / (x1 - x0);
  // A positive sub-tenth reading must not round back onto the freezing boundary.
  const celsius = calibratedAxis > 24 ? Math.max(0.1, Math.round(c * 10) / 10) : Math.round(c * 10) / 10 + 0;
  return { celsius, display: `${Math.round(c)}°C`, calibratedAxis };
}

module.exports = {
  PHENOLOGY_PROTOTYPES, WEATHER_PRESSURE_TABLE, EVENT_PULSE_TABLE, CLIMATE_FAMILY_BY_TYPE,
  CLIMATE_PROJECTION_MATRIX, COMPOUND_PROJECTION_RULES, CALM_PROJECTION_CUE,
  computePressureSlots, evaluatePhenology, projectPhysicalTempC, environmentOf,
  readPhenologySiteTags, readEnvironmentSafety, readEnvironmentIntensity
};
