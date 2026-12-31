// Central creature ecology vocabulary.
const { GEO_ECOLOGY_TERRAIN_PATTERNS, GEO_ECOLOGY_TERRAIN_ALIASES } = require('./geoCatalog');
const ECOLOGY_TERRAIN_PATTERNS = GEO_ECOLOGY_TERRAIN_PATTERNS;
const TERRAIN_ALIASES = GEO_ECOLOGY_TERRAIN_ALIASES;
const { CALENDAR_PERIOD_TERMS, PERIODS, CALENDAR_OPENING_SEASONS, normalizePeriodId, normalizePeriodIds, PERIOD_CANONICAL_LABELS } = require('./calendarCatalog');
const CREATURE_IDENTITY_FIELDS = ['真名', '名称', '生物分类', '生命层级', '外观特征', '出现地貌', '触发时段', '稀有权重'];
const CREATURE_IMAGE_FIELDS = ['图鉴配图', '配图', '插图', '图片'];
// Shared field boundary: consume the header and only its indented descendants.
// Keep blank lines within a block; never treat a sibling field as another image.
function loreImageBlockPattern(labels) {
  const keys = labels.map(key => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(String.raw`^([ \t]*)(?:${keys})[ \t]*[:：]([^\r\n]*(?:(?:\r\n?|\n)(?:\1[ \t][^\r\n]*|[ \t]*(?=[\r\n]|$)))*)` + String.raw`(?:\r\n?|\n|$)`, 'gm');
}
const LORE_IMAGE_BLOCK_RE = loreImageBlockPattern(CREATURE_IMAGE_FIELDS);
const CREATURE_BASE_FRAGMENT_KEYS = ['appearance', 'size', 'habitat'];
const CREATURE_ECOLOGY_DYNAMIC_MATRIX = Object.freeze([
  '进食/汲能', '饮水/沐浴调温', '休憩/浅眠伪装', '潜猎/警觉放哨',
  '带伤/核裂躁动', '饱食携猎/拖物归巢', '独处自娱/磨爪藏宝', '同类呼应/领地对峙',
  '跨物种互动/生态惊扰', '筑巢护崽/求偶炫耀', '蜕皮换羽/析晶遗蜕', '天象借势/狼狈避险',
  '巡领标记/仅见鲜活遗痕', '窥伺人迹/文明边缘擦肩'
]);
const CREATURE_PHYSIOLOGICAL_BODIES = Object.freeze(['predator_beast', 'gentle_fauna', 'plant_ooze', 'elemental', 'undead', 'construct']);
const CREATURE_WILD_SIGHTING_SLICES = Object.freeze([
  { id: 'feeding', label: '进食汲能', bodies: { predator_beast: '顺势取食', gentle_fauna: '低头觅食', plant_ooze: '根须汲养', elemental: '聚拢元素', undead: '残息游荡', construct: '汲取魔力' } },
  { id: 'water', label: '饮水调温', bodies: { predator_beast: '俯身饮水', gentle_fauna: '临水饮啜', plant_ooze: '露水凝叶', elemental: '水汽聚流', undead: '阴湿停驻', construct: '冷却机括' } },
  { id: 'rest', label: '休憩伪装', bodies: { predator_beast: '伏地潜藏', gentle_fauna: '蜷身歇息', plant_ooze: '叶影收拢', elemental: '散形悬滞', undead: '墓影蛰伏', construct: '机括停摆' } },
  { id: 'hunt', label: '追猎警戒', bodies: { predator_beast: '顺风潜猎', gentle_fauna: '竖耳放哨', plant_ooze: '藤蔓试探', elemental: '流光锁定', undead: '阴影窥伺', construct: '魔眼巡检' } },
  { id: 'injury', label: '带伤躁动', bodies: { predator_beast: '负伤踉跄', gentle_fauna: '带伤躲避', plant_ooze: '裂茎渗液', elemental: '元素紊乱', undead: '残躯抽动', construct: '外壳崩裂' } },
  { id: 'return', label: '携猎归巢', bodies: { predator_beast: '拖猎归巢', gentle_fauna: '衔枝回返', plant_ooze: '根系回缩', elemental: '余辉回流', undead: '骨影回窟', construct: '部件归位' } },
  { id: 'solitary', label: '独处自娱', bodies: { predator_beast: '磨爪戏弄', gentle_fauna: '轻跃自嬉', plant_ooze: '叶片舒展', elemental: '微光游移', undead: '独影徘徊', construct: '齿轮空转' } },
  { id: 'territory', label: '同类对峙', bodies: { predator_beast: '低吼争界', gentle_fauna: '彼此呼应', plant_ooze: '藤蔓缠绕', elemental: '光团碰撞', undead: '幽影相持', construct: '构件对鸣' } },
  { id: 'disturbance', label: '生态惊扰', bodies: { predator_beast: '惊起追逐', gentle_fauna: '受惊轻跃', plant_ooze: '枝叶乱颤', elemental: '气流骤散', undead: '群影惊移', construct: '警铃骤响' } },
  { id: 'nesting', label: '筑巢护幼', bodies: { predator_beast: '绕巢护崽', gentle_fauna: '衔草筑巢', plant_ooze: '孢囊护生', elemental: '微焰护核', undead: '阴魂护冢', construct: '守护幼体' } },
  { id: 'shedding', label: '蜕换遗痕', bodies: { predator_beast: '林间蜕皮', gentle_fauna: '落羽遗痕', plant_ooze: '孢粉飘落', elemental: '析晶遗闪', undead: '骨屑遗落', construct: '旧壳脱落' } },
  { id: 'weather', label: '天象避险', bodies: { predator_beast: '逆风伏低', gentle_fauna: '受寒缩颈', plant_ooze: '枝叶避雪', elemental: '借势聚雷', undead: '寒雾凝滞', construct: '风雪失灵' } },
  { id: 'trace', label: '巡领遗痕', bodies: { predator_beast: '沿界巡猎', gentle_fauna: '踩出新痕', plant_ooze: '根痕盘地', elemental: '余光留迹', undead: '阴痕拖行', construct: '履带压痕' } },
  { id: 'fringe', label: '窥伺人迹', bodies: { predator_beast: '贴林窥路', gentle_fauna: '远处探望', plant_ooze: '藤影越墙', elemental: '微光擦肩', undead: '墙角窥伺', construct: '远端监视' } }
]);
const PLANT_WILD_SIGHTING_SLICES = Object.freeze({
  wind_aroma: { label: '风拂摇曳与气味漫溢' },
  dew_rain_frost: { label: '垂露雨痕与凝霜拒水', avoid: 'xerophytic_volcanic' },
  light_bloom: { label: '天光映色与昼夜开合' },
  resin_spore: { label: '渗脂结实与孢粉微雾' },
  fauna_reaction: { label: '虫鸟停驻或百兽绕行', toxicLabel: '百兽忌惮绕开' },
  substrate_frame: { label: '残垣盘根与岩缝共生' },
  fallen_trace: { label: '零星落瓣与风吹遗痕' }
});
const CREATURE_FRAGMENT_FIELDS = [
  ['definition', '核心定义'], ['nature', '生命本质'], ['appearance', '外观特征', '外形'], ['size', '体型'], ['habitat', '出现地貌', '栖息地'],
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

module.exports = { CREATURE_ECOLOGY_DYNAMIC_MATRIX, CREATURE_PHYSIOLOGICAL_BODIES,
  CREATURE_WILD_SIGHTING_SLICES, PLANT_WILD_SIGHTING_SLICES,
  LORE_IMAGE_BLOCK_RE, loreImageBlockPattern,
  CREATURE_IDENTITY_FIELDS, CREATURE_IMAGE_FIELDS, CREATURE_BASE_FRAGMENT_KEYS, CREATURE_FRAGMENT_FIELDS, CREATURE_FRAGMENT_GROUPS, DOSSIER_FIELDS, LEVELS, HABITAT_LANDMARKS, SIZE_ORDER, SIZE_LABELS, CREATURE_AUTHORING_CATEGORIES, CREATURE_AUTHORING_LIFE_LEVELS, CREATURE_AUTHORING_SIZE_OPTIONS, CREATURE_RARITIES, RARITY_BASE, GRADE_BASE, averageGradeWeight, ECOLOGY_FREQUENCY_BASE, CREATURE_RARITY_ALIASES, RARITY_WEIGHT_RANGES, inferRarityLabelFromWeight, normalizeCreatureRarity, resolveEcologyRarityWeight, SEASON_NAMES, PERIOD_LABELS, SITE_LANDMARKS, CLEAR_TWILIGHT_SPECIES, GENERIC_LOOKUP_HINTS, ECOLOGY_TERRAIN_PATTERNS, WEATHER_AFFINITY_PATTERNS, PERIOD_AFFINITY_PATTERNS, TERRAIN_ALIASES, MACRO_MICRO_TAGS, FLORA_MATERIAL_TERRAIN_ALIASES, FLORA_MATERIAL_TERRAIN_CANONICAL, FLORA_MATERIAL_PERIOD_ALIASES };
