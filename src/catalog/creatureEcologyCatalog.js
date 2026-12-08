// Central creature ecology vocabulary.
const { GEO_ECOLOGY_TERRAIN_PATTERNS, GEO_ECOLOGY_TERRAIN_ALIASES } = require('./geoCatalog');
const ECOLOGY_TERRAIN_PATTERNS = GEO_ECOLOGY_TERRAIN_PATTERNS;
const TERRAIN_ALIASES = GEO_ECOLOGY_TERRAIN_ALIASES;
const { CALENDAR_PERIOD_TERMS, PERIODS, CALENDAR_OPENING_SEASONS, normalizePeriodId, normalizePeriodIds, PERIOD_CANONICAL_LABELS } = require('./calendarCatalog');
const CREATURE_IDENTITY_FIELDS = ['真名', '名称', '生物分类', '生命层级', '外观特征', '出现地貌', '触发时段', '稀有权重'];
const CREATURE_IMAGE_FIELDS = ['图鉴配图', '配图', '插图', '图片'];
const CREATURE_BASE_FRAGMENT_KEYS = ['appearance', 'size', 'habitat'];
const CREATURE_FRAGMENT_FIELDS = [
  ['definition', '核心定义'], ['nature', '生命本质'], ['appearance', '外观特征', '外形'], ['size', '体型'], ['habitat', '出现地貌', '栖息地'], ['period', '触发时段'], ['weight', '稀有权重'],
  ['ecology', '生态与习性'], ['taming', '驯养与用途', '互动与用途'], ['occultProperty', '性质与神秘学定性']
];
const CREATURE_FRAGMENT_GROUPS = [
  ['ability', '能力'], ['drop', '材料价值', '材料与信物']
];
const DOSSIER_FIELDS = new Set([
  ...CREATURE_IDENTITY_FIELDS, ...CREATURE_IMAGE_FIELDS,
  ...[...CREATURE_FRAGMENT_FIELDS, ...CREATURE_FRAGMENT_GROUPS].flatMap(([, ...labels]) => labels),
  '生态频率', '生态频度', '生态族', '罕见度', '稀有度', '别名', '别称', '俗称', '又名'
]);
const LEVELS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7 };
const HABITAT_LANDMARKS = {
  kemosh: ['灼脊火山带']
};
const SIZE_ORDER = ['tiny', 'medium', 'large', 'colossal'];
const SIZE_LABELS = { tiny: '微小型', medium: '中小型', large: '大型', colossal: '超巨型' };
const CREATURE_AUTHORING_CATEGORIES = Object.freeze(['自然魔物','自然魔物-亚龙类','元素生物','不死生物','异种魔物','魔造生物','自然魔物-传说级']);
const CREATURE_AUTHORING_LIFE_LEVELS = Object.freeze(Object.keys(LEVELS).map(level=>`第${level}层级`));
const CREATURE_AUTHORING_SIZE_OPTIONS = Object.freeze(SIZE_ORDER.map((id,i)=>Object.freeze([id,`${SIZE_LABELS[id]} (${['<1.2m','1.2-3.5m','3.5-12m · 禁入城镇','>=12m · 仅限开阔荒野'][i]})`])));
const CREATURE_RARITIES = Object.freeze(['常见', '偶见', '罕见', '奇珍', '传说']);
const RARITY_BASE = Object.freeze({ 常见: 1, 偶见: 0.5, 罕见: 0.22, 奇珍: 0.08, 传说: 0.03 });
const GRADE_BASE = Object.freeze({ 普通: 1, 优良: 0.8, 稀有: 0.55, 史诗: 0.3, 传说: 0.15, 神话: 0.07, 唯一: 0.02 });
const LEVEL_GRADE_BASE = Object.freeze({ 一: 1, 二: 0.8, 三: 0.55, 四: 0.3, 五: 0.15, 六: 0.07, 七: 0.02 });
function averageGradeWeight(value) {
  const text = String(value ?? '').normalize('NFKC');
  const matches = [];
  const gradePattern = /普通|优良|稀有|史诗|传说|神话|唯一/g;
  for (const match of text.matchAll(gradePattern)) matches.push(GRADE_BASE[match[0]]);
  const levelPattern = /第\s*([一二三四五六七])\s*层级|([一二三四五六七])\s*阶/g;
  for (const match of text.matchAll(levelPattern)) matches.push(LEVEL_GRADE_BASE[match[1] || match[2]]);
  return matches.length ? Number((matches.reduce((sum, weight) => sum + weight, 0) / matches.length).toFixed(12)) : undefined;
}
const ECOLOGY_FREQUENCY_BASE = RARITY_BASE;
const CREATURE_RARITY_ALIASES = Object.freeze({ 少见: '偶见', 稀有: '罕见', 珍稀: '奇珍', 极罕见: '奇珍', 神话: '传说' });
const RARITY_WEIGHT_RANGES = Object.freeze(CREATURE_RARITIES.map((label, i) => Object.freeze({
  label, minExclusive: RARITY_BASE[CREATURE_RARITIES[i + 1]] ?? 0,
  maxInclusive: i === 0 ? Infinity : RARITY_BASE[label]
})));
function inferRarityLabelFromWeight(weight) {
  if (!Number.isFinite(weight)) return null;
  return RARITY_WEIGHT_RANGES.find(({ minExclusive, maxInclusive }) => weight > minExclusive && weight <= maxInclusive)?.label ?? null;
}
function normalizeCreatureRarity(raw) {
  const label = typeof raw === 'string' ? raw.trim() : '';
  return Object.hasOwn(RARITY_BASE, label) ? label
    : Object.hasOwn(CREATURE_RARITY_ALIASES, label) ? CREATURE_RARITY_ALIASES[label] : undefined;
}
function resolveEcologyRarityWeight(entry) {
  return entry.explicitRarityWeight ?? entry.rarityBase ?? ECOLOGY_FREQUENCY_BASE[entry.rarityLabel] ?? 1;
}
const GRADE_LABELS = Object.freeze(['普通','优良','稀有','史诗','传说','神话','唯一']);
const SEASON_NAMES = CALENDAR_OPENING_SEASONS.map(([short])=>short);
const PERIOD_LABELS = Object.freeze(Object.fromEntries(CALENDAR_PERIOD_TERMS.map(({id,label,ecology})=>[id,ecology||label])));
const SITE_LANDMARKS = { sahra: ['古代星宫'] };
const CLEAR_TWILIGHT_SPECIES = new Set(['霞翼蝶']);
const GENERIC_LOOKUP_HINTS = /^(?:商船|破冰船|魔导客船|魔导战船|北境内海船|圣都|赤金沙海|苍白海|龙脊山脉|神迹群山)$/;
const WEATHER_AFFINITY_PATTERNS = {
  thunder: /雷暴|雷雨|落雷|闪电|雷云|天雷/,
  storm: /风暴(?!雪)|暴风(?!雨|雪)|台风|飓风/,
  snowstorm: /暴风雪|暴雪/,
  mist: /浓雾|大雾|雾气|雾区|雾带|海雾|云雾|菌雾|薄雾|晨雾/,
  rain: /(?<!雷|风)雨后|雨天|阴雨|降雨|暴雨|雨中/,
  clear: /晴朗|晴天|晴空|晴日|无云/,
  wind: /大风(?!暴)|强风|烈风|海风|高空(?:急流|气流)|顺风/,
  tide: /满月|月相|涨落潮|涨潮|魔力潮汐|潮汐/
};
const PERIOD_AFFINITY_PATTERNS = Object.freeze(Object.fromEntries(CALENDAR_PERIOD_TERMS.map(({id,label,ecology,qualifier,affinity})=>
  [id,new RegExp([label,ecology,qualifier,...affinity].filter(Boolean).join('|'))])));
const MACRO_MICRO_TAGS = new Set(['forest', 'coast', 'mountain', 'desert', 'swamp']);

const FLORA_MATERIAL_TERRAIN_ALIASES = Object.freeze({
  '高山': ['high_altitude'], '山地': ['mountain', 'canyon'], '草原': ['grassland', 'steppe'],
  '海洋': ['ocean', 'deep_sea'], '海岸': ['coast', 'port'], '沙漠': ['desert', 'arid'],
  '森林': ['forest', 'rainforest'], '城镇': ['city', 'citySquare', 'town', 'port'],
  '农田': ['farmland'], '遗迹': ['ruin', 'ruins'], '雪原': ['snowfield', 'arctic'],
  '河湖': ['river', 'lake'], '沼泽': ['swamp', 'wetland'], '空域': ['cloudsea'],
  '火山': ['volcano', 'lava', 'volcanic'], '圣地': ['holy', 'church', 'sanctuary'],
  '工坊': ['forge'], '战场': ['battlefield'], '洞窟': ['cave', 'mine', 'underground'],
});
const FLORA_MATERIAL_TERRAIN_CANONICAL = Object.freeze({
  rainforest: 'forest', port: 'coast', citySquare: 'city', town: 'city', steppe: 'grassland',
  wetland: 'swamp', lava: 'volcano', volcanic: 'volcano', arctic: 'snowfield',
  ruins: 'ruin', deep_sea: 'ocean', sanctuary: 'holy', church: 'holy',
});
const FLORA_MATERIAL_PERIOD_ALIASES = Object.freeze(Object.fromEntries(Object.entries(PERIOD_CANONICAL_LABELS).flatMap(([id,label]) => [[label,id],[id,id]]).concat(CALENDAR_PERIOD_TERMS.flatMap(({id,label,ecology,qualifier,affinity,extra},i)=>
  [label,ecology,qualifier,...extra,...(id==='morning'?affinity.slice(0,3):id==='dusk'?affinity.slice(0,1):[]),...(i>=2?[PERIODS[i].label]:[])]
    .filter(Boolean).map(term=>[term,id])))));

module.exports = { CREATURE_IDENTITY_FIELDS, CREATURE_IMAGE_FIELDS, CREATURE_BASE_FRAGMENT_KEYS, CREATURE_FRAGMENT_FIELDS, CREATURE_FRAGMENT_GROUPS, DOSSIER_FIELDS, LEVELS, HABITAT_LANDMARKS, SIZE_ORDER, SIZE_LABELS, CREATURE_AUTHORING_CATEGORIES, CREATURE_AUTHORING_LIFE_LEVELS, CREATURE_AUTHORING_SIZE_OPTIONS, CREATURE_RARITIES, RARITY_BASE, GRADE_BASE, LEVEL_GRADE_BASE, averageGradeWeight, ECOLOGY_FREQUENCY_BASE, CREATURE_RARITY_ALIASES, RARITY_WEIGHT_RANGES, inferRarityLabelFromWeight, normalizeCreatureRarity, resolveEcologyRarityWeight, SEASON_NAMES, PERIOD_LABELS, SITE_LANDMARKS, CLEAR_TWILIGHT_SPECIES, GENERIC_LOOKUP_HINTS, ECOLOGY_TERRAIN_PATTERNS, WEATHER_AFFINITY_PATTERNS, PERIOD_AFFINITY_PATTERNS, TERRAIN_ALIASES, MACRO_MICRO_TAGS, FLORA_MATERIAL_TERRAIN_ALIASES, FLORA_MATERIAL_TERRAIN_CANONICAL, FLORA_MATERIAL_PERIOD_ALIASES };
