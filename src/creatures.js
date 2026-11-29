const { stripWorkshopMeta } = require('./loreScanner');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('./regions');

// The exported book uses expansion labels in both comment and runtime name.
const CREATURE_TITLE = /^(?:\[[^\]]+\])*\[DLC\]\[扩展\]\[(魔兽拓展(?:II|III)?|神兽拓展IV|亚龙拓展V|元素拓展VI|死灵拓展VII|异种拓展VIII)\]\s*(.+)$/;
const EVENT_TITLE = /^(?:\[[^\]]+\])*\[DLC\]\[事件\]\[(潮陆裂天)\]\[<(神兽拓展IV)\](本体)$/;
const CORE_FIELDS = ['生物分类', '核心定义', '生命层级', '栖息地', '生态与习性'];
const LEVELS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

// Habitat prose sometimes names a local landmark or terrain rather than the map region.
const SOFT_ALIASES = {
  exile_frozen: /极北|冻土|冰原|冻海|冰川/,
  nosgard: /北境|冰封峡湾|霜雾|雪原|冻土/,
  frost_ridge: /高寒山地|雪岭|雪峰|冰脊|针叶林|雪原/,
  augustium: /帝都|天穹旧庭|人类城镇|农垦|农田|古战场/,
  bernes_fog: /三色海雾|蓝胶浮岛|雾沼猎场|雾港/,
  vania_peaks: /高空浮岛|云巅|云海|高空乱流|悬空群岛/,
  beast_steppe: /草原|草海|牧场|旷野/,
  storm_desert: /风蚀荒原|沙尘暴|沙漠|沙丘|沙地|沙原|沙海|戈壁/,
  dragon_spine: /火山|地热|温泉|热泉|暖雾/,
  kemosh: /火山|熔岩|岩浆|熔流|灰烬荒/,
  elven_court: /世界树|精灵林地|古林|森林|林地/,
  endless_trees: /雨林|密林|魔法森林|地下城|林海|树海/,
  wailing_swamp: /沼泽|坟场|墓地|亡灵废墟|死气/,
  sahra: /绿洲|沙漠|沙丘|沙海|戈壁|古代星宫/,
  solentis: /远洋|深海|岛链|珊瑚礁|外海|海沟|潮间带/
};

const TERRAIN = {
  forest: /森林|林地|密林|林海|树海|雨林/,
  coast: /沿海|海岸|礁|岛链|浅海|海湾|潮间带/,
  mountain: /山地|山脉|山谷|山崖|山峰|高山|山脊/,
  desert: /沙漠|沙海|沙丘|戈壁|绿洲/,
  swamp: /沼泽|湿地|泥潭/,
  forge: /矿坑|炉窑|锻造|矿脉/,
  battlefield: /古战场|废墟|战痕/,
  church: /教堂|圣殿|神殿|修道院/,
  road: /官道|驿道|商道/,
  citySquare: /城市|城镇|聚落|集市|学园/,
  hotspring: /温泉|热泉|地热|火山/
};

function placeNames(place) {
  return [...new Set([place.name, place.shortName, ...place.keywords].filter(Boolean))];
}

// A macro name reused as a sub-region lookup hint does not indicate a sub-region habitat.
const PLACES = REGIONS.map(region => {
  const macroNames = new Set([region.name, region.shortName, ...region.adminRegions]);
  return {
    id: region.id,
    names: placeNames(region),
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
  const tokens = new Set();
  for (const region of PLACES) {
    let hit = false;
    for (const place of [region, ...region.subRegions]) {
      for (const name of place.names) {
        if (!habitat.includes(name)) continue;
        tokens.add(name);
        hit = true;
        if (place !== region && !subRegionIds.includes(place.id)) subRegionIds.push(place.id);
      }
    }
    if (hit) regionIds.push(region.id);
  }
  let generic = habitat;
  for (const token of [...tokens].sort((a, b) => b.length - a.length)) {
    generic = generic.split(token).join(' ');
  }
  return {
    regionIds,
    subRegionIds,
    softRegionIds: Object.keys(SOFT_ALIASES).filter(id => SOFT_ALIASES[id].test(generic)),
    terrain: Object.keys(TERRAIN).filter(tag => TERRAIN[tag].test(generic))
  };
}

const WEATHER_RULES = {
  storm: /(?:随|趁|追逐|偏好)(?:着)?(?:雷暴|雷雨|风暴|暴风)|(?:雷暴|雷雨|风暴|暴风)(?:中|时|后|前夕)(?=[^，。；]*?(?:活跃|出没|出猎|现身|聚集|迁徙|出现|扩张|诞生))|(?:以|依靠|汲取|吸收)(?:风暴|雷电|闪电|雷暴)/,
  rain: /(?:雨后|雨季|降雨时|雨中|暴雨后)(?=[^，。；]*?(?:活跃|出没|出猎|现身|聚集|迁徙|出现|扩张|繁殖|诞生))|(?:随|趁)(?:着)?(?:季雨|降雨)/,
  snow: /(?:雪中|雪后|风雪中|降雪时|暴雪中)(?=[^，。；]*?(?:活跃|出没|出猎|现身|聚集|迁徙|出现|扩张|繁殖|诞生))/,
  mist: /(?:雾中|浓雾时|起雾时|雾季|雾夜|晨雾时)(?=[^，。；]*?(?:活跃|出没|出猎|现身|聚集|迁徙|出现|扩张|繁殖|诞生))|随(?:湿度与海风|浓雾|海雾)迁徙/,
  wind: /(?:随|借助|乘着|追逐)(?:高空|强劲)?(?:风向|强风|气流|季风|风脉)(?=[^，。；]*?(?:迁徙|飞行|活动|出猎|聚集|现身))/,
  clear: /(?:晴夜|晴朗时|晴空下|晴天|晴日)(?=[^，。；]*?(?:活跃|出没|出猎|现身|聚集|迁徙|出现|扩张|繁殖|诞生))/
};
const PERIOD_RULES = {
  morning: /(?:清晨|黎明|破晓|日出|晨间)(?=[^，。；]*?(?:活跃|出没|活动|出猎|现身|觅食|聚集|迁徙|出现|繁殖|鸣叫|飞舞))|(?:清晨|黎明|破晓)最为活跃/,
  noon: /(?:日间|白天|白昼|正午|午后)(?=[^，。；]*?(?:活跃|出没|活动|出猎|现身|觅食|聚集|迁徙|出现|繁殖))/,
  dusk: /(?:黄昏|傍晚|日落|暮色)(?=[^，。；]*?(?:活跃|出没|活动|出猎|现身|觅食|聚集|迁徙|出现|繁殖|飞舞))/,
  night: /夜行|昼伏夜出|(?:夜间|深夜|夜晚|入夜|夜幕|月夜|夜里)(?=[^，。；]*?(?:活跃|出没|活动|出猎|现身|觅食|聚集|迁徙|出现|繁殖))|以夜空散逸的星界魔力为食/
};

function inferActivity(habitat, ecology, category) {
  const habits = ecology.split(/[\n。；，]/).filter(clause => !/不受|无需|皆|昼夜|无论|即使|哪怕|并非/.test(clause)).join('。');
  const temperature = [
    /冰原|冰川|冰隙|冻土|冻海|浮冰|高寒|极寒|寒水|严寒/.test(habitat) ? 'cold' : '',
    /岩浆|熔岩|热泉|温泉|沙漠|火山口|高温地脉|炎热/.test(habitat) ? 'hot' : ''
  ].filter(Boolean);
  const moisture = [
    /干燥草坡|干旱|沙漠|沙丘|荒漠|戈壁/.test(habitat) ? 'dry' : '',
    /沼泽|湿地|雨林|雾区|潮湿|暖雾|真菌洼地|凝露/.test(habitat) ? 'wet' : ''
  ].filter(Boolean);
  return {
    weather: Object.keys(WEATHER_RULES).filter(key => WEATHER_RULES[key].test(habits)),
    periods: Object.keys(PERIOD_RULES).filter(key => PERIOD_RULES[key].test(habits)),
    temperature,
    moisture,
    mana: /元素生物/.test(category) || /魔力乱流|魔力汇聚|魔力涌潮|元素交汇|地脉节点/.test(habitat)
      || /(?:随|依赖|汲取|吸收)(?:强盛的|环境中的)?魔力/.test(habits)
  };
}

const TAMING_SCORES = { 极易: 0, 容易: 25, 低: 25, 中: 50, 中等: 50, 高: 75, 困难: 75, 极高: 100, 极难: 100, 不可驯养: 100, 无法驯养: 100 };

function parseTaming(fields) {
  const text = fields['驯养难度'] || fields['驯服难度'] || fields['驯化难度']
    || /^[ \t]*(?:驯养难度|驯服难度|驯化难度)\s*[:：]\s*([^\n]+)/m.exec(fields['驯养与用途'] || '')?.[1] || '';
  const [ordinary] = text.normalize('NFKC').split(/[;；]/, 1);
  const values = ordinary.trim().split(/\s*[至到~～—-]\s*/).map(value => {
    if (Object.hasOwn(TAMING_SCORES, value)) return TAMING_SCORES[value];
    const number = /^(\d+(?:\.\d+)?)\s*(?:%|\/\s*(\d+(?:\.\d+)?))?$/.exec(value);
    if (!number) return null;
    const denominator = Number(number[2] ?? 100);
    const numerator = Number(number[1]);
    if (denominator <= 0 || numerator > denominator) return null;
    return (numerator / denominator) * 100;
  });
  const score = values.some(value => value === null) ? 50 : values.reduce((sum, value) => sum + value, 0) / values.length;
  return { text, score };
}

function inferRarity(group, classification, habitat, level) {
  if (group === '神兽拓展IV' || level.min >= 5) return 95;
  if (/极稀有|极罕见|极为罕见|极其稀少/.test(classification)) return 90;
  if (/稀有|罕见|稀少/.test(classification)) return 75;
  if (/^(?:极为罕见|极为稀少|罕见|仅见于|仅存于)/.test(habitat)) return 75;
  if (/(?:遍布|广布|广泛分布|各地常见)/.test(habitat)) return 15;
  return [35, 22, 35, 55, 76, 95, 98][level.max ?? 0];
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
    const ecology = fields['生态与习性'] || '';
    const lifeLevel = parseLevels(fields['生命层级'] || '');
    const lifeLevels = lifeLevel.min === null ? [] : Array.from(
      { length: lifeLevel.max - lifeLevel.min + 1 }, (_, index) => lifeLevel.min + index
    );
    const definition = fields['核心定义'] || '潮陆裂天事件条目';
    const sentence = definition.split(/[。！？；\r\n]/, 1)[0];
    const summary = sentence.length > 64 ? `${sentence.slice(0, 63)}…` : sentence;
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
      taming: parseTaming(fields),
      habitat,
      ecology,
      geography: inferGeography(habitat),
      activityProfile: inferActivity(habitat, ecology, classification),
      rarity: inferRarity(sourceGroup, classification, habitat, lifeLevel)
    });
  }
  return [...creatures.values()];
}

const RAIN_KINDS = ['rain_light', 'rain', 'storm'];
const clampScore = n => Math.max(0, Math.min(100, n));

function evaluateGeography(geography, regionId, subRegionId, location) {
  if (!REGION_BY_ID[regionId]) return { score: 0, label: '区域未知' };
  if (SUBREGION_BY_ID[subRegionId]?.regionId === regionId && geography.subRegionIds.includes(subRegionId)) {
    return { score: 100, label: '栖息地明确' };
  }
  if (geography.regionIds.includes(regionId)) return { score: 84, label: '大区有记载' };
  if (geography.softRegionIds.includes(regionId)) return { score: 54, label: '地貌相符' };
  if (geography.terrain.some(tag => location?.microTags?.[tag])) return { score: 35, label: '局部地貌相符' };
  return { score: 0, label: '未见分布记载' };
}

function weatherFit(preferences, kind, icon) {
  if (!preferences.length || !kind) return 50;
  if (preferences.includes(kind) || (preferences.includes('rain') && RAIN_KINDS.includes(kind)) ||
    (preferences.includes('snow') && kind === 'storm' && icon === 'snow') ||
    (preferences.includes('wind') && kind === 'storm' && ['wind', 'sand_heat'].includes(icon))) return 100;
  return 20;
}

function climateFit(preferences, value, low, high) {
  if (!preferences.length || !Number.isFinite(value)) return 50;
  const lowFit = clampScore(50 + (low - value) * 2);
  const highFit = clampScore(50 + (value - high) * 2);
  return Math.max(...preferences.map(pref => /cold|dry/.test(pref) ? lowFit : highFit));
}

/** Score a creature against a flat context or the weather engine's current snapshot. Scores are 0–100. */
function evaluateCreature(creature, context = {}) {
  const { location, currentRegion, time, celestial } = context;
  const regionId = context.regionId || context.region?.id || location?.regionId || currentRegion?.id;
  const subRegionId = context.subRegionId || location?.subRegionId || context.currentSubRegion?.id || currentRegion?.activeSubRegionId;
  const axes = context.axes || context.currentSubRegion?.axes || currentRegion?.axes || {};
  const base = context.base || context.currentSubRegion?.base || currentRegion?.base;
  const period = context.eternalNight || celestial?.eternalNight ? 'night' : context.periodId || time?.periodId;
  const whiteNight = base?.whiteNight || celestial?.arcticWhiteNight;
  const profile = creature.activityProfile;
  const geography = evaluateGeography(creature.geography, regionId, subRegionId, location);
  const temperature = climateFit(profile.temperature, axes.effectiveTemp, 32, 68);
  const moisture = climateFit(profile.moisture, axes.effectiveMoist, 32, 65);
  const activityAxes = {
    temperature,
    moisture,
    mana: profile.mana && Number.isFinite(axes.effectiveMagic) ? clampScore(50 + (axes.effectiveMagic - 50) * 2) : 50,
    time: !profile.periods.length || !period ? 50 : profile.periods.includes(period) && !(whiteNight && period === 'night') ? 100 : 20
  };
  const weatherAdjustment = (weatherFit(profile.weather, base?.kind, base?.icon) - 50) * 0.3;
  const activity = clampScore((temperature + moisture + activityAxes.mana + activityAxes.time) / 4 + weatherAdjustment);
  const baseThreat = [40, 16, 34, 54, 74, 94, 100][creature.tier ?? 0];
  const threat = clampScore(baseThreat + ((creature.taming?.score ?? 50) - 50) * 0.3);
  const rarity = creature.rarity;
  const activityLabel = activity >= 65 ? '活跃' : activity >= 40 ? '常态' : '低活跃';
  const threatLabel = threat >= 90 ? '极高威胁' : threat >= 68 ? '高威胁' : threat >= 45 ? '显著威胁' : threat >= 25 ? '中等威胁' : '低威胁';
  const rarityLabel = rarity >= 90 ? '传说' : rarity >= 70 ? '稀有' : rarity >= 50 ? '少见' : '常见';
  // A geography floor keeps activity, threat and rarity relevant even outside recorded habitats.
  const geographyWeight = 0.02 + 0.98 * geography.score / 100;
  const activityWeight = 0.25 + 0.75 * activity / 100;
  const threatWeight = 1 - 0.5 * threat / 100;
  const rarityWeight = 1 - 0.95 * rarity / 100;
  const weight = creature.disabled ? 0 : geographyWeight * activityWeight * threatWeight * rarityWeight;
  return {
    activity,
    threat,
    rarity,
    weight,
    labels: [geography.label, activityLabel, threatLabel, rarityLabel],
    geography: geography.score,
    activityAxes,
    weatherAdjustment,
    factors: { geographyWeight, activityWeight, threatWeight, rarityWeight },
    environment: {
      regionName: REGION_BY_ID[regionId]?.name || '区域未知',
      subRegionName: SUBREGION_BY_ID[subRegionId]?.name,
      temperature: axes.effectiveTemp,
      moisture: axes.effectiveMoist,
      mana: axes.effectiveMagic,
      period,
      whiteNight,
      weather: base?.label
    }
  };
}

const CREATURE_PERIOD_LABELS = { morning: '清晨', noon: '白天', dusk: '黄昏', night: '夜间' };
const CREATURE_WEATHER_LABELS = { storm: '雷暴或风暴', rain: '降雨', snow: '降雪', mist: '起雾', wind: '强风', clear: '晴朗' };

function describeCreatureRadar(row) {
  const { entry, activityAxes, environment } = row;
  const { activityProfile: profile, geography } = entry;
  const thermal = { cold: '偏冷', hot: '偏热' };
  const humid = { dry: '偏干', wet: '偏湿' };
  const periodNames = profile.periods.map(id => CREATURE_PERIOD_LABELS[id]);
  const temperature = profile.temperature.map(key => thermal[key]);
  const moisture = profile.moisture.map(key => humid[key]);
  const regions = geography.regionIds.map(id => REGION_BY_ID[id]?.name).filter(Boolean);
  const aliases = geography.softRegionIds.filter(id => !geography.regionIds.includes(id)).map(id => REGION_BY_ID[id]?.name).filter(Boolean);
  const subRegions = geography.subRegionIds.map(id => SUBREGION_BY_ID[id]?.name).filter(Boolean);
  const weather = profile.weather.map(id => CREATURE_WEATHER_LABELS[id]);
  const preferred = values => values.join(' / ') || '无明确偏好';
  const reading = value => Number.isFinite(value) ? `${Math.round(value)}/100` : '待演算';
  const axes = [
    { label: '温度', fit: activityAxes.temperature, current: reading(environment.temperature), preference: preferred(temperature) },
    { label: '水汽', fit: activityAxes.moisture, current: reading(environment.moisture), preference: preferred(moisture) },
    { label: '魔力', fit: activityAxes.mana, current: reading(environment.mana), preference: profile.mana ? '高魔力' : '无明确偏好' },
    { label: '昼夜', fit: activityAxes.time, current: `${CREATURE_PERIOD_LABELS[environment.period] || '待演算'}${environment.whiteNight && environment.period === 'night' ? '（白夜）' : ''}`, preference: preferred(periodNames) },
    { label: '地貌', fit: row.geography, current: [environment.regionName, environment.subRegionName].filter(Boolean).join(' · '), preference: preferred(regions.length ? regions : aliases) }
  ];
  const tips = [];
  if (entry.disabled) tips.push('这是停用的事件总纲，不参与生态抽样。');
  else {
    if (regions.length) tips.push(`优先前往有分布记载的地区：${regions.join('、')}。${subRegions.length ? `可在 ${subRegions.join('、')} 一带等候。` : ''}`);
    if (aliases.length) tips.push(`也可在地貌相符的 ${aliases.join('、')} 一带尝试。`);
    if (weather.length) tips.push(`等到${weather.join('、')}时再探索。`);
    if (periodNames.length) tips.push(`把探索安排在${periodNames.join('或')}。`);
    if (temperature.length || moisture.length) tips.push(`挑${[temperature.join('或'), moisture.join('或')].filter(Boolean).join('、')}的环境。`);
    if (profile.mana) tips.push('等当地魔力升高时再探索。');
    if (!tips.length) tips.push('暂无明确生态偏好，可在不同楼层继续探索，等待新一轮抽样。');
  }
  return { axes, tips, fit: Math.round(axes.reduce((sum, axis) => sum + axis.fit, 0) / axes.length) };
}

module.exports = { parseCreatureEntries, evaluateCreature, describeCreatureRadar };
