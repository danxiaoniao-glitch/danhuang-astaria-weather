const { stripWorkshopMeta } = require('./loreScanner');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('./regions');

// The exported book uses expansion labels in both comment and runtime name.
const CREATURE_TITLE = /^(?:\[[^\]]+\])*\[DLC\]\[扩展\]\[(魔兽拓展(?:II|III)?|神兽拓展IV|亚龙拓展V|元素拓展VI|死灵拓展VII|异种拓展VIII)\]\s*(.+)$/;
const EVENT_TITLE = /^(?:\[[^\]]+\])*\[DLC\]\[事件\]\[(潮陆裂天)\]\[<(神兽拓展IV)\](本体)$/;
const CORE_FIELDS = ['生物分类', '核心定义', '生命层级', '栖息地', '生态与习性'];
const LEVELS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
const HABITAT_LANDMARKS = {
  storm_desert: ['风蚀荒原'],
  kemosh: ['灼脊火山带']
};

function placeNames(place) {
  return [...new Set([place.name, place.shortName, ...place.keywords].filter(Boolean))];
}

// A macro name reused as a sub-region lookup hint does not indicate a sub-region habitat.
const PLACES = REGIONS.map(region => {
  const macroNames = new Set([region.name, region.shortName, ...region.adminRegions]);
  return {
    id: region.id,
    names: [...placeNames(region), ...(HABITAT_LANDMARKS[region.id] || [])],
    subRegions: region.subRegions.map(sub => ({
      id: sub.id,
      names: placeNames(sub).filter(name => !macroNames.has(name))
    }))
  };
});

// Split top-level YAML-style headings only. Nested ability names and bullets stay in their fields.
function parseFields(body) {
  const lines = body.split(/\r?\n/);
  const heading = /^([^\s:：][^:：]*)[:：]\s*$/.exec(lines.shift() || '');
  if (!heading) return null;
  const fields = {};
  const indent = lines.find(line => line.trim())?.match(/^[ \t]+/)?.[0];
  if (!indent) return null;
  let key;
  for (const line of lines) {
    if (!line.startsWith(indent)) continue;
    const stripped = line.slice(indent.length);
    const field = /^([^\s:：][^:：]*?)\s*[:：]\s*(.*)$/.exec(stripped);
    if (field && !field[1].startsWith('- ')) {
      key = field[1];
      fields[key] = field[2];
    } else if (key && stripped.trim()) {
      fields[key] += `\n${stripped.trimEnd()}`;
    }
  }
  for (const field of Object.keys(fields)) fields[field] = fields[field].replace(/^\n/, '').trimEnd();
  return { name: heading[1].trim(), fields };
}

function parseLevels(text) {
  const [ordinary, ...exceptions] = text.split(/[；;]/);
  const levels = value => Array.from(
    value.matchAll(/(?:第\s*)?([一二三四五六1-6１-６])(?:\s*层级|(?=\s*[至到~～—-]))/g),
    match => LEVELS[match[1]] ?? Number(match[1].normalize('NFKC'))
  );
  const usual = levels(ordinary);
  if (!usual.length) return { min: null, max: null, exceptionalMax: null, text };
  const max = Math.max(...usual);
  return { min: Math.min(...usual), max, exceptionalMax: Math.max(max, ...levels(exceptions.join('；'))), text };
}

function inferGeography(habitat) {
  const regionIds = [];
  const subRegionIds = [];
  for (const region of PLACES) {
    const subs = region.subRegions.filter(sub => sub.names.some(name => habitat.includes(name)));
    if (subs.length || region.names.some(name => habitat.includes(name))) regionIds.push(region.id);
    subRegionIds.push(...subs.map(sub => sub.id));
  }
  return { regionIds, subRegionIds };
}

const SIZE_ORDER = ['tiny', 'medium', 'large', 'colossal'];
const SIZE_LABELS = { tiny: '微小型', medium: '中小型', large: '大型', colossal: '超巨型' };
// The demo defines these by typical occupied space even when the record crosses a threshold.
const SIZE_EXAMPLES = { 霜鳍企鹅: 'medium', 晨辉光灵: 'medium', 熔岩地龙: 'large' };
const LENGTH = /(\d+(?:\.\d+)?)\s*(厘米|公分|米|cm|m)?\s*(?:[-~～—–至到]\s*(\d+(?:\.\d+)?)\s*)?(厘米|公分|米|cm|m)?/gi;

function parseSizeClass(name, text = '') {
  if (Object.hasOwn(SIZE_EXAMPLES, name)) return SIZE_EXAMPLES[name];
  const ordinary = text.normalize('NFKC').split(/[;；。]/, 1)[0];
  const lengths = ordinary.split(/[，,、]/).flatMap(part => {
    if (/影响范围|领域|覆盖|悬浮高度|离地|体重|重量|群体首领|老年个体|稀有个体|外围风场/.test(part)) return [];
    return Array.from(part.matchAll(LENGTH), ([, start, firstUnit, end, lastUnit]) => {
      const unit = firstUnit || lastUnit;
      if (!unit) return 0;
      const metres = (value, suffix) => Number(value) / (/^(厘米|公分|cm)$/i.test(suffix) ? 100 : 1);
      const first = metres(start, unit);
      return end ? (first + metres(end, lastUnit || unit)) / 2 : first;
    });
  });
  const typical = Math.max(0, ...lengths);
  if (typical >= 12 || /压垮山谷|活着的山脉|大如移动岛/.test(ordinary)) return 'colossal';
  if (typical >= 3.5) return 'large';
  if (typical >= 1.2) return 'medium';
  return typical > 0 ? 'tiny' : 'medium';
}

const RARITY_BASE = { 常见: 1, 少见: 0.45, 稀有: 0.16, 传说: 0.05 };

function inferRarity(group, classification, habitat, level) {
  if (group === '神兽拓展IV' || level.min >= 5 || /传说级/.test(classification)) return '传说';
  if (/稀有|罕见|稀少/.test(classification) || /^(?:极为罕见|极为稀少|罕见|仅见于|仅存于)/.test(habitat)) return '稀有';
  if (/遍布|广布|广泛分布|各地常见/.test(habitat)) return '常见';
  if (level.max >= 4) return '稀有';
  return level.max >= 3 ? '少见' : '常见';
}

const SEASON_NAMES = ['春', '夏', '秋', '冬'];
const PERIOD_LABELS = { morning: '清晨', noon: '白天', dusk: '黄昏', night: '夜间' };
const WATER_TAGS = ['coast', 'ocean', 'coast_east', 'river', 'lake', 'wetland', 'swamp', 'oasis', 'hotspring', 'water', 'maritime'];
const WATER_LOCATION = /黑滩|海岸|海边|海港|港口|海峡|远洋|大洋|海面|甲板|海船|船上|海底|海湾|外海|礁|湖|湿地|沼泽|深潭|河道|河床|暗河|温泉|热泉/;
const LOCALITY_INDOOR = /室内|屋内|房间|酒馆|旅馆|大殿|书房|地窖|密室|石屋|木屋|工坊内|地下城|矿坑深处/;
const LOCALITY_ALLEY = /小巷|窄巷|巷道|街巷/;
const LOCALITY_CHURCH = /教堂|圣殿|神殿|修道院/;
const LOCALITY_CITY = /城区|城内|市区|城镇|广场|集市|学院/;

function inferEcology(fields, category, lifeLevel) {
  const habitat = fields['栖息地'] || '';
  const classification = fields['生物分类'] || '';
  const definition = fields['核心定义'] || '';
  const habits = [fields['生态与习性'], fields['作息'], fields['活动规律'], definition]
    .filter(Boolean).join('。').split(/[\n。；]/)
    .filter(clause => !/并非|不分昼夜|昼夜皆|不受昼夜|昼夜均|非夜行|非昼行/.test(clause)).join('。');
  const nocturnal = /昼伏夜出|夜出昼伏|夜行(?:性|[，、。\s]|都市|掠食|动物|魔物|猎手|$)/.test(habits);
  const diurnal = /昼出夜伏|夜伏昼出|昼行(?:性|[，、。\s]|动物|魔物|猎手|$)/.test(habits);
  const dormantSeasons = SEASON_NAMES.filter(season => new RegExp(
    `${season}(?:季|日|天|末|初)?[^。；，、]{0,12}(?<!不|未|无需)(?:休眠|冬眠|蛰伏)`
  ).test(habits));
  const identity = `${classification}。${definition}`;
  const coldHabitat = /永冻冰原|极寒|冰川|冰窟|冻土|冰湖|高寒|暴雪云层/.test(habitat);
  const warmHabitat = /火山|地热|温泉|热泉|熔炉|热脉/.test(habitat);
  const extremeCold = /纯冰元素|冰核|极寒.{0,12}(?:凝成|形成|魔兽)|寒地(?:魔兽|巨熊|猛禽)/.test(identity) || (coldHabitat && !warmHabitat);
  const extremeHeat = /熔岩|岩浆|地火|高温火元素|纯火元素/.test(identity)
    && /火山|熔岩|热脉|熔炉/.test(habitat) && !/余火|游离火元素/.test(identity);
  const dryHabitat = /沙漠|沙海|荒漠|戈壁|极旱|沙丘/.test(habitat);
  const amphibious = /海空|云海/.test(identity);
  const deepWater = !amphibious && /深海|深水|远洋/.test(identity) && /深海|深水|海底|外海深层|远海深层|远洋|暗流沟/.test(habitat);
  const marine = deepWater || /海马|海牛|乌贼|水母|海豚|跃豚|海龙|鱼型|巨鳗|巨蚌/.test(identity);
  const aquatic = marine || /水栖/.test(identity);
  const magical = ['元素', '不死', '异种', '传说级'].includes(category) || /星界|星辰|暗影/.test(`${identity}。${habits}`);
  const manaDependent = ['元素', '不死'].includes(category) || /吸收|汲取|依赖|以[^。；]{0,10}魔力为食/.test(identity) && /魔力|元素/.test(identity);
  const tier = lifeLevel.max ?? 2;
  const predator = /掠食|捕食|伏击|猎手|猎食/.test(identity) || /以[^。；]{0,12}(?:魔兽|兽类|旅人|动物)为食/.test(habits);
  const safety = tier >= 5 || ['传说级', '不死', '异种'].includes(category) ? [0, 50]
    : category === '亚龙' || predator || tier >= 3 ? [15, 70] : [45, 100];
  const mana = magical ? [45, 100] : category === '亚龙' ? [30, 80] : [10, 60];
  const intensity = extremeCold || extremeHeat || /风暴|雷暴/.test(identity) ? [45, 100]
    : category === '自然' && tier <= 2 && !predator ? [5, 50] : [20, 80];
  return {
    schedule: nocturnal === diurnal ? '' : nocturnal ? 'night' : 'day',
    dormantSeasons, extremeCold, extremeHeat, dryHabitat, deepWater, marine, aquatic, manaDependent,
    preferences: { safety, mana, intensity },
    activePeriods: Object.entries({ morning: /清晨|黎明|破晓|日出/, dusk: /黄昏|傍晚|日落/ })
      .filter(([, pattern]) => habits.split('。').some(clause => pattern.test(clause) && /活跃|出没|活动|猎|觅食|聚集|飞舞/.test(clause)))
      .map(([period]) => period)
  };
}

/** Parse a runtime array, ID map, or exported book. Disabled records remain available to the codex. */
function parseCreatureEntries(entries) {
  const source = entries?.entries && typeof entries.entries !== 'function' ? entries.entries : entries;
  const list = Array.isArray(source) ? source : Object.values(source || {});
  const creatures = new Map();
  for (const raw of list) {
    if (!raw) continue;
    const rawTitle = String(raw.comment || raw.name || '').trim();
    const title = CREATURE_TITLE.exec(rawTitle);
    const event = EVENT_TITLE.exec(rawTitle);
    if (!title && !event) continue;
    const body = stripWorkshopMeta(raw.content);
    const disabled = Boolean(event) || raw.disable === true || raw.enabled === false;
    const name = event ? `${event[1]}·${event[3]}` : title[2].trim();
    const sourceGroup = event ? event[2] : title[1];
    const previous = creatures.get(name);
    if (previous && (!previous.disabled || disabled)) continue;

    // The event wrapper is itself a codex record. Its script is preserved as inert text.
    const parsed = event ? null : parseFields(body);
    if (!event && (!parsed || parsed.name !== name || !CORE_FIELDS.every(field => parsed.fields[field]))) continue;
    const fields = parsed?.fields || {};
    const classification = fields['生物分类'] || '';
    const [kind, subtype = ''] = classification.split('-');
    const category = event ? '事件总纲' : kind === '自然魔物'
      ? (subtype.startsWith('亚龙类') ? '亚龙' : subtype.startsWith('传说级') ? '传说级' : '自然')
      : ({ 元素生物: '元素', 不死生物: '不死', 异种魔物: '异种' })[kind] || kind;
    const habitat = fields['栖息地'] || '';
    const lifeLevel = parseLevels(fields['生命层级'] || '');
    const lifeLevels = lifeLevel.min === null ? [] : Array.from(
      { length: lifeLevel.max - lifeLevel.min + 1 }, (_, index) => lifeLevel.min + index
    );
    const definition = fields['核心定义'] || '潮陆裂天事件条目';
    const sentence = definition.split(/[。！？；\r\n]/, 1)[0];
    const summary = sentence.length > 64 ? `${sentence.slice(0, 63)}…` : sentence;
    const rarityLabel = inferRarity(sourceGroup, classification, habitat, lifeLevel);
    creatures.set(name, {
      name,
      codexId: `creature:${name}`,
      category,
      sourceGroup,
      fields,
      tier: lifeLevel.max,
      body,
      summary,
      subdomain: 'monster',
      disabled,
      classification,
      sourceWorld: raw.world || raw._world || '',
      lifeLevel,
      lifeLevels,
      habitat,
      ecology: fields['生态与习性'] || '',
      geography: inferGeography(habitat),
      sizeClass: parseSizeClass(name, fields['体型']),
      rarityLabel,
      rarityBase: RARITY_BASE[rarityLabel],
      ecologicalProfile: inferEcology(fields, category, lifeLevel)
    });
  }
  return [...creatures.values()];
}

const REGION_SAFETY = {
  exile_frozen: 22, nosgard: 67, frost_ridge: 55, augustium: 80, bernes_fog: 68,
  vania_peaks: 58, beast_steppe: 57, storm_desert: 34, dragon_spine: 47, kemosh: 25,
  elven_court: 78, endless_trees: 43, wailing_swamp: 27, sahra: 51, solentis: 74
};
const LOCAL_SAFETY = { city: 10, church: 8, road: 5, battlefield: -14, exile: -14, swamp: -10 };
const WEATHER_SEVERITY = { clear: 5, partly: 10, cloudy: 18, mist: 27, rain_light: 32, wind: 42, rain: 52, snow: 60, storm: 88 };
const NARROW_TAGS = ['city', 'church', 'indoor', 'alley', 'academy'];
const OPEN_TAGS = ['mountain', 'coast', 'ocean', 'plain', 'exile', 'battlefield', 'swamp', 'desert', 'volcano', 'grassland', 'steppe', 'snowfield', 'high_altitude', 'cliff', 'cloudsea', 'river', 'wetland', 'island'];
const clampCreatureAxis = value => Math.max(0, Math.min(100, value));

function readCreatureSite(context) {
  const { location, currentRegion, currentSubRegion } = context;
  const regionId = context.regionId || context.region?.id || location?.regionId || currentRegion?.id;
  const region = REGION_BY_ID[regionId];
  const subId = context.subRegionId || location?.subRegionId || currentSubRegion?.id || currentRegion?.activeSubRegionId;
  const sub = SUBREGION_BY_ID[subId];
  const localSub = sub?.regionId === regionId ? sub : null;
  const raw = location?.raw || '';
  // The engine uses the first subregion as a weather representative for macro-only locations.
  const subPlace = localSub && PLACES.find(place => place.id === regionId)?.subRegions.find(place => place.id === localSub.id);
  const explicitSub = context.subRegionId || !location || localSub && (
    localSub !== region.subRegions[0] || subPlace?.names.some(name => raw.includes(name))
  );
  const selectedSub = explicitSub ? localSub : null;
  const tags = new Set([
    ...(selectedSub?.tags || []), ...(context.tags || []), ...(location?.tags || []),
    ...Object.entries(location?.microTags || {}).filter(([, enabled]) => enabled).map(([tag]) => tag)
      .filter(tag => !raw || ['indoor', 'alley', 'river', 'lake', 'water'].includes(tag))
  ]);
  if (tags.has('citySquare') || LOCALITY_CITY.test(raw)) tags.add('city');
  if (location?.isOutdoor === false || LOCALITY_INDOOR.test(raw)) tags.add('indoor');
  if (LOCALITY_ALLEY.test(raw)) tags.add('alley');
  if (LOCALITY_CHURCH.test(raw)) tags.add('church');
  if (/官道|驿道|商道/.test(raw)) tags.add('road');
  if (/古战场|战痕|埋骨/.test(raw)) tags.add('battlefield');
  if (/沼泽|湿地/.test(raw)) tags.add('swamp');
  return { regionId, region, localSub, selectedSub, tags, raw };
}

function getCreaturePoolGateMode(snapshot = {}) {
  const location = snapshot.location;
  if (location?.sanctuary) return 'sanctuary';
  const { tags, selectedSub, raw } = readCreatureSite(snapshot);
  const humanSettlement = ['city', 'citySquare', 'academy', 'church', 'indoor'].some(tag => tags.has(tag))
    || (location?.microTags?.citySquare && (selectedSub || !raw || /城|镇|广场|集市|学院/.test(raw)));
  const exposed = ['battlefield', 'swamp', 'exile'].some(tag => tags.has(tag) || location?.microTags?.[tag]);
  return humanSettlement && !exposed ? 'city' : 'wild';
}

function readEnvironment(context) {
  const { location, currentRegion, currentSubRegion, celestial, time } = context;
  const { regionId, region, localSub, selectedSub, tags, raw } = readCreatureSite(context);
  const regionRow = currentRegion?.id === regionId ? currentRegion : null;
  const subRow = currentSubRegion?.id === localSub?.id ? currentSubRegion : regionRow?.subRegions?.find(row => row.id === localSub?.id);
  const readings = context.axes || subRow?.axes || regionRow?.axes || {};
  const base = context.base || subRow?.base || regionRow?.base;
  const disaster = context.hasDisaster || context.special?.kind === 'disaster'
    || base?.kind === 'disaster' || (subRow ? subRow.special?.kind === 'disaster' : regionRow?.hasDisaster || regionRow?.special?.kind === 'disaster');
  const temperature = readings.effectiveTemp ?? readings.temp;
  const moisture = readings.effectiveMoist ?? readings.moist;
  const thermalExtremity = Number.isFinite(temperature) ? 2 * Math.abs(clampCreatureAxis(temperature) - 50) : 0;
  const moistureExtremity = Number.isFinite(moisture) ? 2 * Math.abs(clampCreatureAxis(moisture) - 50) : 0;
  const severity = WEATHER_SEVERITY[base?.kind] ?? 5;
  const safety = clampCreatureAxis((REGION_SAFETY[regionId] ?? 50) + Object.entries(LOCAL_SAFETY)
    .reduce((sum, [tag, delta]) => sum + (tags.has(tag) ? delta : 0), 0) - severity * 0.23 - (disaster ? 32 : 0));
  const intensity = clampCreatureAxis(0.35 * thermalExtremity + 0.20 * moistureExtremity + 0.45 * severity + (disaster ? 40 : 0));
  const mana = readings.effectiveMagic ?? readings.magic ?? 50;
  const eternalNight = context.eternalNight || celestial?.eternalNight;
  const whiteNight = !eternalNight && (base?.whiteNight || celestial?.arcticWhiteNight);
  const period = eternalNight ? 'night' : whiteNight ? 'noon' : context.periodId || time?.periodId;
  const month = context.month ?? time?.month;
  const seasonIndex = context.seasonIndex ?? time?.seasonIndex ?? (month >= 1 && month <= 12 ? Math.floor((month - 1) / 3) : null);
  const season = SEASON_NAMES[seasonIndex] || SEASON_NAMES.find(name => (context.season || time?.season || '').includes(name));
  // Macro coast tags coexist with inland subregions. Use them only when the site is macro-level.
  const hasWater = location?.isMaritime || WATER_LOCATION.test(raw)
    || WATER_TAGS.some(tag => tags.has(tag) || (!selectedSub && region?.tags.includes(tag)));
  const maxSize = NARROW_TAGS.some(tag => tags.has(tag)) ? 'medium'
    : !selectedSub || OPEN_TAGS.some(tag => tags.has(tag)) ? 'colossal' : 'large';
  return { regionId, region, temperature, moisture, safety, mana: clampCreatureAxis(mana), intensity, hasWater, maxSize, period, season, weather: base?.label };
}

function gate(label, ok, passReason, failReason) {
  return { label, ok, reason: ok ? passReason : failReason };
}

function evaluateGates(creature, profile, env) {
  const inRange = creature.geography.regionIds.includes(env.regionId);
  const sizeFits = SIZE_ORDER.indexOf(creature.sizeClass) <= SIZE_ORDER.indexOf(env.maxSize);
  const sleeping = profile.dormantSeasons.includes(env.season);
  // Dawn and dusk can overlap both activity windows.
  const wrongPeriod = (profile.schedule === 'night' && env.period === 'noon') || (profile.schedule === 'day' && env.period === 'night');
  let climateBlock = '';
  if (profile.extremeCold && env.temperature >= 77 && (env.moisture <= 35 || env.temperature >= 88)) climateBlock = '炎热环境与极寒生境冲突';
  else if (profile.extremeHeat && env.temperature <= 16) climateBlock = '极寒环境无法维持高温生境';
  else if (profile.deepWater && !env.hasWater) climateBlock = '当前地点缺少深水或沿海水域';
  else if (profile.marine && !env.hasWater) climateBlock = '当前地点缺少海岸或可栖水域';
  else if (profile.aquatic && !env.hasWater && env.moisture <= 28) climateBlock = '当前地点干旱且缺少水域';
  else if (profile.dryHabitat && !profile.aquatic && env.moisture >= 94 && env.temperature <= 23) climateBlock = '湿冷极值与干热生境冲突';
  return [
    gate('地貌大区', inRange, '世界书记载此大区有分布', '世界书未记载此大区有分布'),
    gate('体型空间', sizeFits, `空间可容纳${SIZE_LABELS[creature.sizeClass]}生物`, `当地空间最多容纳${SIZE_LABELS[env.maxSize]}生物`),
    gate('时段休眠', !sleeping && !wrongPeriod, '当前时段与季节允许活动', sleeping ? `${env.season}季休眠` : profile.schedule === 'night' ? '当前为白昼，夜行生物未活动' : '当前为夜间，昼行生物未活动'),
    gate('冷暖生境', !climateBlock, '气候与水域条件通过底限', climateBlock)
  ];
}

function describeTips(creature, profile, axes, gates) {
  if (creature.disabled) return ['原世界书已停用此条目。'];
  const tips = [];
  const regions = creature.geography.regionIds.map(id => REGION_BY_ID[id]?.name).filter(Boolean);
  if (!gates[0].ok && regions.length) tips.push(`前往有分布记载的地区：${regions.join('、')}。`);
  if (!gates[1].ok) tips.push('移步山野、海岸或其他开阔地，再寻找大型生物。');
  if (profile.schedule) tips.push(`在${profile.schedule === 'night' ? '夜间' : '白天'}探索，避开相反时段。`);
  else if (profile.activePeriods.length) tips.push(`优先在${profile.activePeriods.map(id => PERIOD_LABELS[id]).join('或')}探索。`);
  if (profile.dormantSeasons.length) tips.push(`避开${profile.dormantSeasons.join('、')}季休眠期。`);
  if (!gates[3].ok) {
    if (profile.deepWater || profile.aquatic) tips.push('到沿海或确有水域的地点探索。');
    else if (profile.extremeCold) tips.push('等待寒冷天气，或移步高山冰原。');
    else if (profile.extremeHeat) tips.push('避开寒潮，到火山或地热地带探索。');
    else tips.push('避开极端湿冷天气，前往较温暖干燥的地带。');
  }
  const axisTips = {
    safety: ['优先前往治安更好的城郊或官道。', '移步较少受保护的荒野或遗迹。'],
    mana: ['在当地魔力回升时再探索。', '等当地魔力回落再探索。'],
    intensity: ['等天气转剧，或探索气候更严酷的地貌。', '等天气平稳，或移步气候较温和的地貌。']
  };
  for (const [key, axis] of Object.entries(axes)) {
    if (!axis.ok) tips.push(axisTips[key][Number(axis.current > axis.max)]);
  }
  if (!tips.length) tips.push('当前环境符合生态偏好，可在记载栖息地继续探索。');
  return tips;
}

/** Evaluate before pool policy is applied. Fit is percentage-scale and does not include gates or rarity. */
function evaluateCreature(creature, context = {}) {
  const env = readEnvironment(context);
  const profile = creature.ecologicalProfile;
  const gates = evaluateGates(creature, profile, env);
  const axes = {};
  let fitFactor = 1;
  for (const [key, [min, max]] of Object.entries(profile.preferences)) {
    const current = Math.round(env[key]);
    const distance = Math.max(0, min - current, current - max);
    axes[key] = { current, min, max, ok: distance === 0 };
    const scale = key === 'mana' && profile.manaDependent && current < min ? 17 : 42;
    const halfWidth = Math.max(1, (max - min) / 2);
    const offset = Math.abs(current - (min + max) / 2) / halfWidth;
    const axisFit = distance > 0 ? 0.38 * Math.exp(-distance / scale)
      : min === 0 && max === 100 ? 1 - 0.10 * offset ** 2
        : 0.38 + 0.62 * Math.cos(offset * Math.PI / 2);
    fitFactor *= axisFit;
  }
  return {
    weight: !creature.disabled && gates.every(item => item.ok) ? fitFactor * creature.rarityBase : 0,
    fit: Math.round(fitFactor * 100),
    axes,
    gates,
    environment: { regionName: env.region?.name || '区域未知', weather: env.weather },
    tips: describeTips(creature, profile, axes, gates)
  };
}

module.exports = { parseCreatureEntries, evaluateCreature, getCreaturePoolGateMode };
