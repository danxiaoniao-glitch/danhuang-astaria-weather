// Central creature ecology vocabulary.
const CREATURE_IDENTITY_FIELDS = ['真名', '名称', '生物分类', '生命层级'];
const CREATURE_IMAGE_FIELDS = ['图鉴配图', '配图', '插图', '图片'];
const CREATURE_BASE_FRAGMENT_KEYS = ['appearance', 'size', 'habitat'];
const CREATURE_FRAGMENT_FIELDS = [
  ['definition', '核心定义'], ['nature', '生命本质'], ['appearance', '外形'], ['size', '体型'], ['habitat', '栖息地'],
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
const LEVELS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
const HABITAT_LANDMARKS = {
  kemosh: ['灼脊火山带']
};
const SIZE_ORDER = ['tiny', 'medium', 'large', 'colossal'];
const SIZE_LABELS = { tiny: '微小型', medium: '中小型', large: '大型', colossal: '超巨型' };
const CREATURE_RARITIES = Object.freeze(['常见', '偶见', '罕见', '奇珍', '传说']);
const RARITY_BASE = Object.freeze({ 常见: 1, 偶见: 0.5, 罕见: 0.22, 奇珍: 0.08, 传说: 0.03 });
const CREATURE_RARITY_ALIASES = Object.freeze({ 少见: '偶见', 稀有: '罕见', 珍稀: '奇珍', 极罕见: '奇珍', 神话: '传说' });
const SEASON_NAMES = ['春', '夏', '秋', '冬'];
const PERIOD_LABELS = { morning: '清晨', noon: '白天', dusk: '黄昏', night: '夜间' };
const SITE_LANDMARKS = { sahra: ['古代星宫'] };
const CLEAR_TWILIGHT_SPECIES = new Set(['霞翼蝶']);
const GENERIC_LOOKUP_HINTS = /^(?:商船|破冰船|魔导客船|魔导战船|北境内海船|圣都|赤金沙海|苍白海|龙脊山脉|神迹群山)$/;
const ECOLOGY_TERRAIN_PATTERNS = {
  forest: /森林|树林|林地|密林|树海|果林|花海|花园|果园|林隙|针叶林|暮林|山林/,
  mountain: /山脉|山地|山道|山路|山坡|山谷|高山|山脚|山麓|高脊|峰|峭壁|风口|岩岭|峡谷|岩柱/,
  coast: /海岸|海边|海港|港口|海峡|远洋|大洋|海面|海湾|外海|沿海|礁|岛|航线/,
  desert: /沙漠|沙海|荒漠|戈壁|沙地|流沙|旱坡|绿洲|匿泉/,
  swamp: /沼泽|湿地|深沼|泥地|菌洼/,
  forge: /铁炉堡|熔铁|锻造|熔炉|矿场|矿区|采石场|矿坑|矿道|矿洞|晶窟|工坊/,
  battlefield: /古战场|战场|战痕|埋骨/,
  church: /教堂|修道院|圣殿|神殿|圣域/,
  road: /官道|军道|商道|驿道|驿站|道路|山路/,
  citySquare: /城区|城内|市区|城镇|广场|集市|学院|王城|王庭|宫殿|古城屋檐/,
  hotspring: /温泉|热泉|地热|暖泉|泉眼|热池/,
  plain: /平原|台地|旷野/,
  grassland: /草原|草地|草甸|草场|牧场|牧区|草坡|草带/,
  farmland: /农田|麦田|田野|农垦|耕地/,
  snowfield: /雪原|冰原|雪地|冻土|冰川|冰脊|积雪/,
  river: /河谷|河道|河床|河滩|河流|暗河/,
  lake: /湖|深潭/,
  ocean: /深海|远洋|远海|大洋|外海深层/,
  oasis: /绿洲|匿泉/,
  volcano: /火山|熔岩|岩浆/,
  ruin: /遗迹|废墟|旧庭|残垣|遗址/,
  cliff: /悬崖|峭壁|高崖/,
  cloudsea: /云海|云层|云巅/,
  mineral: /矿脉|矿道|矿坑|矿洞|矿区|矿场|采石场|晶窟/
};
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
const PERIOD_AFFINITY_PATTERNS = {
  morning: /清晨|黎明|破晓|日出|早晨/,
  noon: /白天|白昼|正午|白日/,
  dusk: /黄昏|傍晚|日落|暮色/,
  night: /夜晚|夜间|夜行|月夜|夜空|深夜/
};
const TERRAIN_ALIASES = { rainforest: 'forest', port: 'coast', city: 'citySquare', academy: 'citySquare', holy: 'church', steppe: 'grassland', wetland: 'swamp' };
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
const FLORA_MATERIAL_PERIOD_ALIASES = Object.freeze({
  清晨: 'morning', 破晓: 'morning', 黎明: 'morning', 日出: 'morning', 上午: 'morning',
  正午: 'noon', 午后: 'noon', 白昼: 'noon', 白天: 'noon',
  黄昏: 'dusk', 傍晚: 'dusk', 日落: 'dusk', 暮: 'dusk',
  夜晚: 'night', 深夜: 'night', 入夜: 'night', 夜幕: 'night', 夜间: 'night', 夜: 'night',
});

module.exports = { CREATURE_IDENTITY_FIELDS, CREATURE_IMAGE_FIELDS, CREATURE_BASE_FRAGMENT_KEYS, CREATURE_FRAGMENT_FIELDS, CREATURE_FRAGMENT_GROUPS, DOSSIER_FIELDS, LEVELS, HABITAT_LANDMARKS, SIZE_ORDER, SIZE_LABELS, CREATURE_RARITIES, RARITY_BASE, CREATURE_RARITY_ALIASES, SEASON_NAMES, PERIOD_LABELS, SITE_LANDMARKS, CLEAR_TWILIGHT_SPECIES, GENERIC_LOOKUP_HINTS, ECOLOGY_TERRAIN_PATTERNS, WEATHER_AFFINITY_PATTERNS, PERIOD_AFFINITY_PATTERNS, TERRAIN_ALIASES, MACRO_MICRO_TAGS, FLORA_MATERIAL_TERRAIN_ALIASES, FLORA_MATERIAL_TERRAIN_CANONICAL, FLORA_MATERIAL_PERIOD_ALIASES };
