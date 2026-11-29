const { rand01 } = require('./poolKernel');
const { REGION_BY_ID, SUBREGION_BY_ID } = require('./regions');

const SLOTS_PER_DAY = 4;
const DAYS_PER_SEASON = 90;
const HISTORY_SLOTS = 12;
const MAX_REPLAY_SLOTS = 36;
const COOLDOWN_SLOTS = 2;
// Warnings precede release, so crossing a prototype threshold does not immediately vent its pressure.
const RELEASE_THRESHOLD = 95;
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
const TEMPERATE_CLIMATES = ['temperate_plain', 'steppe', 'magical_forest_coast', 'mist_coast', 'subarctic_maritime'];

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
    [{ slot: 'heat', min: 68 }], ['glacier_thaw'],
    ({ region, tags }) => region?.coldBias || ['subarctic_maritime', 'alpine_cold', 'high_alpine'].includes(region?.climateType)
      || HIGH_COLD_TAGS.some(tag => tags.has(tag))),
  prototype('deep_freeze', '寒渊封冻', '季节流转', '严霜封住水道，兽群向背风处退去，渐入冬眠。',
    [{ slot: 'cold', min: 72 }], ['waterways_frozen', 'wildlife_dormancy']),
  prototype('rainbow_scale_migration', '彩鳞大迁徙', '季节流转', '温润的林缘与草场蓄足暖意，彩鳞蝶群循风迁徙。',
    [{ slot: 'heat', min: 45 }, { slot: 'imbalance', max: 55 }], ['butterfly_migration', 'butterfly_favorable'],
    ({ region, tags, season }) => season < 2 && TEMPERATE_CLIMATES.includes(region?.climateType)
      && ['forest', 'grassland', 'steppe', 'plain'].some(tag => tags.has(tag))),
  prototype('leyline_resentment', '地脉灵怨滞留', '地脉潮汛', '紊乱的地脉留住怨息，微灵与死灵渐趋活跃。',
    [{ slot: 'mana', min: 65 }, { slot: 'imbalance', min: 60 }], ['lesser_spirits_active', 'undead_active'],
    ({ tags, safety }) => tags.has('battlefield') || tags.has('swamp') || safety <= 35),
  prototype('ocean_warm_current_shift', '远洋暖流异动', '地脉潮汛', '魔潮与暖流交汇，群岛间的洋流开始偏离旧航路。',
    [{ slot: 'heat', min: 58 }, { slot: 'mana', min: 55 }], ['warm_current_shift'],
    ({ tags, location }) => location.isMaritime || ['coast', 'ocean', 'island'].some(tag => tags.has(tag))),
  prototype('wilderness_pestilence', '荒野疫病流窜', '生态失衡', '旱风掠过失序的荒野，疫病在群落间蔓延，兽群避开旧水源。',
    [{ slot: 'imbalance', min: 75 }, { slot: 'drought', min: 50 }], ['wildlife_pestilence', 'wildlife_avoidance'])
]);

const clampPhenology = (value, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const fraction = value => clampPhenology(value, 0, 1);
const mod = (value, size) => ((value % size) + size) % size;
const slotSeason = slot => Math.floor(mod(Math.floor(slot / SLOTS_PER_DAY), DAYS_PER_SEASON * 4) / DAYS_PER_SEASON);

function environmentOf(input = {}) {
  const view = input.environment || input.currentRegion?.environment;
  if (view) return view;
  // Persisted floor snapshots store resolved regional weather without an environment view.
  const region = input.regions?.[input.location?.regionId];
  if (!region) return input;
  const local = region.subRegions?.find(row => row.id === input.location?.subRegionId) || region;
  const { effectiveTemp, effectiveMoist, effectiveMagic } = local.axes || {};
  return {
    ...input,
    axes: { temperature: effectiveTemp, moisture: effectiveMoist, mana: effectiveMagic },
    weather: local.base,
    hasDisaster: local.special?.kind === 'disaster' || (local === region && region.hasDisaster)
  };
}

function readSite(snapshot) {
  const view = environmentOf(snapshot);
  const location = view.location || {};
  const region = REGION_BY_ID[location.regionId];
  const candidate = SUBREGION_BY_ID[location.subRegionId];
  const subRegion = candidate?.regionId === region?.id ? candidate : undefined;
  const tags = new Set(subRegion?.tags || region?.tags);
  for (const [tag, present] of Object.entries(location.microTags || {})) {
    if (!present) continue;
    // These flags also inherit macro-region tags. A resolved inland site uses local tags.
    if (subRegion && (tag === 'forest' || tag === 'coast' || tag === 'swamp')) continue;
    tags.add(tag);
  }
  if (/港|海岸|沿海|海湾|群岛|环礁/.test(location.raw || '')) tags.add('coast');
  if (/沼泽|湿地/.test(location.raw || '')) tags.add('swamp');
  const time = view.time || {};
  const season = Number.isInteger(time.seasonIndex) ? clampPhenology(time.seasonIndex, 0, 3)
    : time.month >= 1 && time.month <= 12 ? Math.floor((time.month - 1) / 3)
      : Number.isSafeInteger(time.totalSlots) ? slotSeason(time.totalSlots) : 0;
  const dayInSeason = time.month >= 1 && time.month <= 12
    ? mod(time.month - 1, 3) * 30 + clampPhenology(time.day || 1, 1, 30) - 1 : HISTORY_SLOTS;
  const totalSlots = Number.isSafeInteger(time.totalSlots) ? time.totalSlots
    : (season * DAYS_PER_SEASON + dayInSeason) * SLOTS_PER_DAY;
  return { view, location, region, subRegion, tags, season, totalSlots, seed: view.seed ?? snapshot.seed ?? 'astaria-default' };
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
  const settled = ['city', 'church', 'academy', 'citySquare'].some(tag => site.tags.has(tag));
  const shelter = site.location.sanctuary ? 100 : site.location.isOutdoor === false ? 82 : settled ? 72 : 48;
  return { temperature, moisture, mana, intensity, safety: clampPhenology(shelter - 0.15 * intensity), manaTide };
}

function overlayReadings(estimate, view, creaturePicked) {
  const axes = view.axes || view;
  const readings = { ...estimate };
  for (const axis of [...CLIMATE_AXES, 'safety', 'intensity']) {
    if (Number.isFinite(axes[axis])) readings[axis] = clampPhenology(axes[axis]);
  }
  readings.weatherKind = typeof view.weather === 'string' ? view.weather : view.weather?.kind;
  readings.manaTide = view.celestial?.blueMoon?.manaTide ?? view.manaTide ?? estimate.manaTide;
  readings.disaster = Boolean(view.hasDisaster || readings.weatherKind === 'disaster');
  readings.encounter = Boolean(creaturePicked?.length);
  return readings;
}

function pressureDrivers({ temperature, moisture, mana, intensity, safety, weatherKind, manaTide, disaster, encounter }, normal) {
  const dry = fraction((45 - moisture) / 32);
  const thermalAnomaly = temperature - normal.temperature;
  const clearWarmth = weatherKind === 'clear' ? 0.12 * fraction((temperature - 48) / 22) : 0;
  return {
    heat: fraction(Math.max((temperature - 48) / 36, Math.min((thermalAnomaly - 6) / 24, (temperature - 26) / 25)) + clearWarmth),
    cold: fraction((34 - temperature) / 28 + (weatherKind === 'snow' ? 0.2 : 0)),
    drought: fraction(dry * (weatherKind === 'wind' ? 1.22 : 1)),
    mana: fraction((mana - 48) / 34 + (manaTide ? 0.28 : 0)),
    imbalance: fraction(0.7 * fraction((intensity - 30) / 50) + 0.45 * fraction((48 - safety) / 38)
      + (disaster ? 0.4 : 0) + (encounter ? 0.16 : 0))
  };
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
    const drivers = pressureDrivers(readings, normal);
    if (isCurrent) current = readings;
    for (const id of SLOT_IDS) {
      const state = slots[id];
      const previous = state.value;
      if (state.cooldown > 0) {
        state.value *= 0.88;
        state.cooldown--;
        state.released = false;
      } else {
        state.value = clampPhenology(previous * 0.9 + drivers[id] * 18);
        state.released = state.value >= state.releaseThreshold;
        // The peak is observable for one slot before pressure is vented on subsequent slots.
        if (state.released) state.cooldown = COOLDOWN_SLOTS;
      }
      const change = state.value - previous;
      state.trend = change >= 0.5 ? 'rising' : change <= -0.5 ? 'falling' : 'steady';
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
  return { slots, entries, active, worldTags };
}

module.exports = { PHENOLOGY_PROTOTYPES, computePressureSlots, evaluatePhenology };
