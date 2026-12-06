const { readAstariaRuleBlock, mergeAstariaRules } = require('./weatherRuleEngine');
const { compileXsmNaturalYaml, mergeThreeLayerRules } = require('./xsmYamlCompiler');
const { stripWorkshopMeta, extractImageUrls, rememberLoreAuthorSource, classifyWorldbookEntry, w3ReadEntity } = require('./loreScanner');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('./regions');
const { normalizeEnvironmentView } = require('./envKernel');
const { poolAdmResolve, poolAdmMatchGeo } = require('./poolAdmission');
const { matchClosedRange } = require('./rulePredicates');

function ruleRarityFromDossier(natural, legacy, rarity) {
  return natural?.patch?.rarityLabel ?? legacy?.rarityLabel ?? rarity;
}

const CREATURE_TITLE = /^(?:\[[^\]]+\]\s*)*?(?:\[(魔物)\]|\[DLC\]\[扩展\]\[(魔兽拓展(?:II|III)?|神兽拓展IV|亚龙拓展(?:III|V)|元素拓展VI|死灵拓展VII|异种拓展VIII)\])/;
const EVENT_TITLE = /^(?:\[[^\]]+\])*\[DLC\]\[事件\]\[(潮陆裂天)\]\[<(神兽拓展IV)\](本体)$/;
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

function placeNames(place) {
  return [...new Set([place.name, place.shortName, ...place.keywords].filter(Boolean))];
}

// A macro name reused as a sub-region lookup hint does not indicate a sub-region habitat.
const { getEffectiveGeo, getGeoRevision, effGeoLegacyIds, effGeoLegacySubIds, effGeoResolveScope, effGeoMatchesScope, effGeoScopeParents } = require('./effectiveGeo');
let creatureGeoRevision=-1, creatureGeoIndexes;
function getCreatureGeoIndexes() {
  const revision=getGeoRevision();
  if(creatureGeoRevision===revision)return creatureGeoIndexes;
  const places = REGIONS.map(region => {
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
  const macros=new Set(REGIONS.flatMap(region=>[region.name,region.shortName,...region.adminRegions]));
  const habitats=new Map(REGIONS.map(region=>[region.id,region.subRegions.map(sub=>({id:sub.id,names:placeNames(sub).filter(name=>!macros.has(name)&&!GENERIC_LOOKUP_HINTS.test(name))}))]));
  creatureGeoRevision=revision;
  return creatureGeoIndexes={places,habitats};
}

function unquote(value) {
  return value.trim().replace(/^(["'])((?:.|\n)*)\1$/, '$2');
}

// Read the dossier's field level, leaving nested abilities and lists in their parent fields.
function parseFields(body) {
  const lines = body.replace(/^```(?:ya?ml)?[ \t]*\r?\n|\r?\n```$/gi, '').split(/\r?\n/)
    .filter(line => !/^(?:---|\.\.\.)\s*$/.test(line));
  const first = lines.findIndex(line => line.trim() && !line.trimStart().startsWith('#'));
  const heading = /^([^\s:：][^:：]*)[:：]\s*$/.exec(lines[first] || '');
  const headingName = heading ? unquote(heading[1]) : '';
  const childIndent = headingName && !DOSSIER_FIELDS.has(headingName)
    && lines.slice(first + 1).find(line => line.trim() && !line.trimStart().startsWith('#'))?.match(/^[ \t]+/)?.[0];
  const fields = {};
  const indent = childIndent || '';
  let key;
  for (const line of lines.slice(first + (childIndent ? 1 : 0))) {
    if (!line.startsWith(indent)) continue;
    const stripped = line.slice(indent.length);
    if (stripped.trimStart().startsWith('#')) continue;
    const field = /^([^\s:：][^:：]*?)\s*[:：]\s*(.*)$/.exec(stripped);
    if (field && !field[1].startsWith('- ')) {
      key = unquote(field[1]);
      if (Object.hasOwn(Object.prototype, key)) {
        key = undefined;
        continue;
      }
      fields[key] = /^[|>][+-]?$/.test(field[2]) ? '' : unquote(field[2]);
    } else if (key && stripped.trim()) {
      fields[key] += `\n${stripped.trimEnd()}`;
    }
  }
  for (const field of Object.keys(fields)) fields[field] = fields[field].replace(/^\n/, '').trimEnd();
  return { name: childIndent ? headingName : '', fields };
}

function parseCreatureFragments(fields) {
  const readText = labels => labels.map(label => fields[label]?.trim()).filter(Boolean).join('\n');
  return [
    ...CREATURE_FRAGMENT_FIELDS.flatMap(([key, label, ...aliases]) => {
      const text = readText([label, ...aliases]);
      return text ? [{ key, label, group: 'field', name: '', text }] : [];
    }),
    ...CREATURE_FRAGMENT_GROUPS.flatMap(([group, label, ...aliases]) =>
      readText([label, ...aliases]).split(/\r?\n/)
        .map(line => line.trim().replace(/^(?:[-*•]|\d+[.)、])\s+/, ''))
        .filter(Boolean)
        .map((line, index) => {
          const item = /^([^:：]+?)\s*[:：]\s*(.*)$/.exec(line);
          const name = item ? unquote(item[1]) : '';
          const text = item ? unquote(item[2]) : unquote(line);
          return { key: `${group}_${index}`, label, group, name, text };
        }))
  ];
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
  for (const region of getCreatureGeoIndexes().places) {
    const subs = region.subRegions.filter(sub => sub.names.some(name => habitat.includes(name)));
    if (subs.length || region.names.some(name => habitat.includes(name))) regionIds.push(region.id);
    subRegionIds.push(...subs.map(sub => sub.id));
  }
  return { regionIds, subRegionIds };
}

const SIZE_ORDER = ['tiny', 'medium', 'large', 'colossal'];
const SIZE_LABELS = { tiny: '微小型', medium: '中小型', large: '大型', colossal: '超巨型' };
// The demo defines these by typical occupied space even when the record crosses a threshold.
const LENGTH = /(\d+(?:\.\d+)?)\s*(厘米|公分|米|cm|m)?\s*(?:[-~～—–至到]\s*(\d+(?:\.\d+)?)\s*)?(厘米|公分|米|cm|m)?/gi;

function parseSizeClass(name, text = '') {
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
  if (/光阵展开|站立高/.test(ordinary) && typical < 4) return 'medium';
  if (typical >= 3.5) return 'large';
  if (typical >= 1.2) return 'medium';
  return typical > 0 ? 'tiny' : 'medium';
}

const CREATURE_RARITIES = Object.freeze(['常见', '偶见', '罕见', '奇珍', '传说']);
const RARITY_BASE = Object.freeze({ 常见: 1, 偶见: 0.5, 罕见: 0.22, 奇珍: 0.08, 传说: 0.03 });
const CREATURE_RARITY_ALIASES = Object.freeze({ 少见: '偶见', 稀有: '罕见', 珍稀: '奇珍', 极罕见: '奇珍', 神话: '传说' });

function normalizeCreatureRarity(raw) {
  const label = typeof raw === 'string' ? raw.trim() : '';
  return Object.hasOwn(RARITY_BASE, label) ? label
    : Object.hasOwn(CREATURE_RARITY_ALIASES, label) ? CREATURE_RARITY_ALIASES[label] : undefined;
}

function classifyCreature(classification, sourceGroup, definition) {
  const [kind, subtype = ''] = classification.split(/\s*[-－—]\s*/);
  if (kind === '自然魔物') {
    if (subtype.startsWith('亚龙类')) return '亚龙';
    if (subtype.startsWith('传说级')) return '传说级';
    return '自然';
  }
  const known = { 元素生物: '元素', 不死生物: '不死', 异种魔物: '异种' };
  if (Object.hasOwn(known, kind)) return known[kind];
  if (/普通动物|家养|野兽|生态/.test(kind)) return '自然';
  if (kind) return kind;
  const expansionKind = /^(元素|死灵|异种|亚龙|神兽)拓展/.exec(sourceGroup)?.[1];
  if (expansionKind) return ({ 死灵: '不死', 神兽: '传说级' })[expansionKind] || expansionKind;
  const inferredKind = /元素生物|不死生物|异种魔物/.exec(definition)?.[0];
  return known[inferredKind] || '自然';
}

const ALIAS_SEPARATOR = /[、，,；;／/|\n]+/;
const APPEARANCE_CUE = /身|体|翼|翅|羽|鳞|毛|皮|尾|角|眼|瞳|牙|喙|爪|肢|壳|甲|蹄|须|颈|背|胸|骨|轮廓|质地|透明|光球|光晕|球形|雾团|火团|晶核|颜色/;
const NONVISUAL_CUE = /别称|别名|又名|俗称|栖息|分布|觅食|捕食|为食|狩猎|闻名|传说|用于|能够|具有.{0,8}能力|擅长|影响|干扰|性格|温顺|危险|领地|寿命|层级/;

function buildSilhouette(fields, raw, names) {
  // Literal trigger keys also include alternate names in exported books.
  const aliases = [raw.aliases, raw.key, raw.keysecondary, fields['别名'], fields['别称'], fields['俗称'], fields['又名']];
  const hidden = [...new Set([...names, ...aliases.flatMap(value => Array.isArray(value) ? value : [value])
    .flatMap(value => typeof value === 'string' ? value.split(ALIAS_SEPARATOR) : [])]
    .map(value => unquote(value.trim().replace(/^[\[【「『“、\s-]+|[\]】」』”\s]+$/g, '')).normalize('NFKC'))
    .filter(Boolean))].sort((a, b) => b.length - a.length);
  const stripNames = text => {
    for (const alias of hidden) text = text.replace(new RegExp(alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), '');
    return text;
  };
  const parts = (value, definition) => stripNames((value || '').normalize('NFKC'))
    .split(/[。！？；;，,\n]+/).map(clause => clause.trim().replace(/^\s*(?:[-*]\s+|["“「『])|["”」』]+$/g, ''))
    .filter(clause => clause && !NONVISUAL_CUE.test(clause) && (!definition || APPEARANCE_CUE.test(clause)));
  const appearance = parts(fields['外形'], false);
  const definition = parts(fields['核心定义'], true);
  const clauses = [...new Set([...appearance, ...definition])];
  const glyphs = text => Array.from(text);
  let silhouette = '';
  for (const clause of clauses) {
    const next = silhouette ? `${silhouette}，${clause}` : clause;
    if (glyphs(next).length > 35 && glyphs(silhouette).length >= 20) break;
    silhouette = next;
    if (glyphs(silhouette).length >= 20) break;
  }
  if (glyphs(silhouette).length < 20) {
    const distant = silhouette ? '远看轮廓朦胧' : '远处只隐约显出一团朦胧的轮廓，细部仍难以辨清';
    silhouette = silhouette ? `${silhouette}，${distant}` : distant;
    if (glyphs(silhouette).length < 20) silhouette += '，细部仍难以辨清';
  }
  return glyphs(stripNames(silhouette)).slice(0, 35).join('').replace(/[，、：\s]+$/, '');
}

function inferRarity(group, classification, habitat, level) {
  if (group === '神兽拓展IV' || level.min >= 6 || /传说级|神话/.test(classification)) return '传说';
  // The actual 亚龙拓展V dossiers can name a level-four alpha outside the typical band.
  const apexDragon = /^亚龙拓展(?:III|V)$/.test(group) && Math.max(level.max, level.exceptionalMax ?? 0) >= 4;
  if (level.min >= 5 || (level.max >= 4 && /^(?:极为罕见|极为稀少|仅见于|仅存于|独居于)/.test(habitat)) || apexDragon) return '奇珍';
  if (/稀有|罕见|稀少/.test(classification) || /^(?:极为罕见|极为稀少|罕见|仅见于|仅存于)/.test(habitat) || level.max >= 4) return '罕见';
  if (/遍布|广布|广泛分布|各地常见/.test(habitat)) return '常见';
  return level.max >= 3 || level.min >= 2 ? '偶见' : '常见';
}

const SEASON_NAMES = ['春', '夏', '秋', '冬'];
const PERIOD_LABELS = { morning: '清晨', noon: '白天', dusk: '黄昏', night: '夜间' };
// Some habitat landmarks are below the resolution of the weather map.
const SITE_LANDMARKS = { sahra: ['古代星宫'] };
// Section 3 also treats the butterfly's low-angle light as a clear-weather cue.
const CLEAR_TWILIGHT_SPECIES = new Set(['霞翼蝶']);
const GENERIC_LOOKUP_HINTS = /^(?:商船|破冰船|魔导客船|魔导战船|北境内海船|圣都|赤金沙海|苍白海|龙脊山脉|神迹群山)$/;


function findSiteLandmarks(text, regionId) {
  const matches = [];
  const places = getCreatureGeoIndexes().habitats.get(regionId) || [];
  for (const { id, names } of [...places, { id: null, names: SITE_LANDMARKS[regionId] || [] }]) {
    for (const name of names) {
      for (let start = text.indexOf(name); start !== -1; start = text.indexOf(name, start + name.length)) {
        matches.push({ id, name, start, end: start + name.length });
      }
    }
  }
  return matches.filter(hit=>!matches.some(other=>other!==hit&&(
    // Reassignment can put both a provincial qualifier and its settlement in one leaf.
    (hit.name.endsWith('省')&&other.start===hit.end)||
    (other.start<=hit.start&&other.end>=hit.end&&other.name.length>hit.name.length)
  )));
}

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

const AFFINITY_ACTION = /偏好|喜[欢爱食在随乘]|喜借|活跃|最频繁|出没|活动|觅食|捕食|追逐|栖息|迁徙|迁移|迁游|移动|飞舞|漂浮|滑翔|集群|成群|浮现|游猎|巡游|进食|吞饮|才能|后(?:残留|凝聚)|随[^。；]{0,16}(?:移|游)|雷云团内部|巢穴周围常年/;
const AFFINITY_CONTRARY = /不喜欢|不受|无视|并非|不分|休眠|冬眠|蛰伏|低活性|避暑|畏惧|畏光|讨厌|伪装|躲避|驱散|警惕|拖入|卷起|收集到|投射|现身时必然|自身就是/;

function inferAffinities(habitat, definition, habits, schedule) {
  const clauses = `${definition}。${habits}`.split(/[。；，、\n]/)
    .filter(clause => AFFINITY_ACTION.test(clause) && !AFFINITY_CONTRARY.test(clause));
  const habitatWeather = { thunder: /雷暴云|积雨雷云/, mist: WEATHER_AFFINITY_PATTERNS.mist, snowstorm: /暴雪云层/ };
  const weather = Object.entries(WEATHER_AFFINITY_PATTERNS).filter(([kind, pattern]) =>
    habitatWeather[kind]?.test(habitat) || clauses.some(clause => pattern.test(clause))).map(([kind]) => kind);
  const periods = Object.entries(PERIOD_AFFINITY_PATTERNS).filter(([period, pattern]) =>
    (period === 'night' && schedule === 'night') || (period === 'noon' && schedule === 'day')
    || clauses.some(clause => pattern.test(clause))).map(([period]) => period);
  return { weather, periods };
}

function refinePreferences(preferences, lifeLevel, sizeClass, identity, habits, predator, manaDependent) {
  const max = lifeLevel.max ?? 2;
  const mid = ((lifeLevel.min ?? max) + max) / 2;
  const bulk = { tiny: -1, medium: 0, large: 1, colossal: 2 }[sizeClass];
  const gentle = /温顺|温和|草食|食草|采蜜|吸食花蜜/.test(`${identity}。${habits}`);
  const mineral = /矿脉|矿苔|矿盐|矿物|岩缝渗出|导电矿|矿晶|矿渣/.test(`${identity}。${habits}`);
  const safetyShift = (2 - mid) * 4 - bulk * 3 + (gentle ? 5 : 0) - (predator ? 5 : 0);
  const manaShift = (mid - 2) * 4 + (manaDependent ? 5 : 0) + (mineral ? 4 : 0);
  const intensityShift = (mid - 2) * 3 + bulk * 4 + (predator ? 3 : 0) + (mineral ? 5 : 0) - (gentle ? 4 : 0);
  const shifts = { safety: safetyShift, mana: manaShift, intensity: intensityShift };
  const spread = max - mid;
  return Object.fromEntries(Object.entries(preferences).map(([axis, [min, max]]) => [axis, [
    clampCreatureAxis(Math.round(min + shifts[axis] - spread * 2)),
    clampCreatureAxis(Math.round(max + shifts[axis] + spread * 2))
  ]]));
}

function inferEcology(fields, category, lifeLevel, sizeClass) {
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
  const construct=/魔造生物|人造造物/.test(classification)
    || /(?:炼金|魔导|科技|人工|人造)(?:术|技术|工艺)?(?:的)?(?:生物|造物|构装|构造体|人偶|傀儡|机器)/.test(identity)
    || /(?:由|经)(?:炼金|魔导|科技|人工).{0,12}(?:制造|造出|铸成|组装)/.test(definition);
  const magical = !construct && (['元素', '不死', '异种', '传说级'].includes(category) || /星界|星辰|暗影/.test(`${identity}。${habits}`));
  const manaDependent = !construct && (['元素','不死'].includes(category) || /吸收|汲取|依赖|以[^。；]{0,10}魔力为食/.test(identity) && /魔力|元素/.test(identity));
  const tier = lifeLevel.max ?? 2;
  const predator = /掠食|捕食|伏击|猎手|猎食/.test(identity) || /以[^。；]{0,12}(?:魔兽|兽类|旅人|动物)为食/.test(habits);
  const safety = tier >= 5 || ['传说级', '不死', '异种'].includes(category) ? [0, 50]
    : category === '亚龙' || predator || tier >= 3 ? [15, 70] : [45, 100];
  const mana = magical ? [45, 100] : category === '亚龙' ? [30, 80] : [10, 60];
  const intensity = extremeCold || extremeHeat || /风暴|雷暴/.test(identity) ? [45, 100]
    : category === '自然' && tier <= 2 && !predator ? [5, 50] : [20, 80];
  const habitatTerrain = Object.entries(ECOLOGY_TERRAIN_PATTERNS)
    .filter(([, pattern]) => pattern.test(habitat)).map(([terrain]) => terrain);
  const schedule = nocturnal === diurnal ? '' : nocturnal ? 'night' : 'day';
  const affinities = inferAffinities(habitat, definition, habits, schedule);
  const preferences=refinePreferences({safety,mana,intensity},lifeLevel,sizeClass,identity,habits,predator,manaDependent);
  if(construct)preferences.mana=[0,100];
  return {
    schedule, dormantSeasons, extremeCold, extremeHeat, dryHabitat, deepWater, marine, aquatic, manaDependent,
    habitatTerrain, affinities,
    preferences,
    activePeriods: Object.entries({ morning: /清晨|黎明|破晓|日出/, dusk: /黄昏|傍晚|日落/ })
      .filter(([, pattern]) => habits.split('。').some(clause => pattern.test(clause) && /活跃|出没|活动|猎|觅食|聚集|飞舞/.test(clause)))
      .map(([period]) => period)
  };
}

function classifyCreatureEncounter(fields, lifeLevel, rule) {
  const tier = lifeLevel.max;
  if (!Number.isInteger(tier) || tier < 2) return 0;
  const role = String(rule.trophicRole || '').toLowerCase();
  const temperament = String(rule.temperament || fields['性情'] || '');
  const text = [fields['生物分类'],fields['核心定义'],fields['生态与习性']].filter(Boolean).join('。');
  const clauses = text.split(/[。；，、\n]/);
  if (/^(herbivore|gentle|non_aggressive)$/.test(role) || /温顺|食草|草食|非攻击|不主动攻击/.test(temperament) ||
    clauses.some(clause=>/(?:^|性情|天性|通常|相当|十分|极为)温顺|(?<!非)(?:食草|草食)(?:性|魔物|魔兽|动物|者)|不主动(?:攻击|食肉)/.test(clause))) return 0;
  const predator = /^(predator|carnivore)$/.test(role) || clauses.some(clause=>
    !/(?:不|非|被|遭|免遭|躲避|逃避|防止|不会|并非)(?:主动)?(?:掠食|捕食|伏击|猎食)|被.*猎手|(?:击杀|驱逐|躲避|避免|警惕|提防).{0,12}(?:掠食者|猎食者|捕食者|猎手)/.test(clause) &&
    /掠食|捕食|伏击|猎手|猎食|以[^。；]{0,12}(?:魔兽|兽类|旅人|动物)为食|凶兽/.test(clause));
  if(tier>=6)return predator || rule.authorityTier==='apex_sovereign' ? 3 : 0;
  return predator ? (tier>=4?2:1) : 0;
}

/** Parse a runtime array, ID map, or exported book. Disabled records remain available to the codex. */
function creatureSafeEcology(profile){
  if(!profile||typeof profile!=='object'||Array.isArray(profile))return {};
  if(!Object.hasOwn(profile,'preferences'))return profile;
  const values=profile.preferences;
  return {...profile,preferences:Object.fromEntries(Object.entries(values&&typeof values==='object'&&!Array.isArray(values)?values:{}).filter(([axis,v])=>
    ['safety','mana','intensity','temperature','moisture'].includes(axis)&&Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]<=v[1]))};
}

function parseCreatureEntries(entries) {
  const source = entries?.entries && typeof entries.entries !== 'function' ? entries.entries : entries;
  const list = Array.isArray(source) ? source : Object.values(source || {});
  const creatures = new Map();
  for (const raw of list) {
    if (!raw) continue;
    const titles = [raw.comment, raw.name].map(value => String(value || '').trim()).filter(Boolean);
    const w3Entity = classifyWorldbookEntry(raw)?.domain === 'creature' ? w3ReadEntity(raw) : null;
    const title = titles.map(value => CREATURE_TITLE.exec(value)).find(Boolean)
      || titles.map(value => /^\[DLC\]\[魔物\]\[([^\]]+)\]/.exec(value)).find(Boolean);
    const event = titles.map(value => EVENT_TITLE.exec(value)).find(Boolean);
    const w3Creature = Boolean(w3Entity && w3Entity.subkind === 'monster');
    if (!event && !title && !w3Creature) continue;
    const legacy=readAstariaRuleBlock(raw.content,'creature-rules');
    const natural=event?null:compileXsmNaturalYaml(raw.content,'creature',getEffectiveGeo(),{authorityTier:legacy.authorityTier});
    const hasNatural=natural?.split.hasNatural, body=stripWorkshopMeta(hasNatural?natural.split.narrativeBody:raw.content);
    const disabled = Boolean(event) || raw.disable === true || raw.enabled === false;

    // The event wrapper is itself a codex record. Its script is preserved as inert text.
    const parsed = event ? null : parseFields(body);
    const fields = {...(w3Entity?.fields || {}), ...(parsed?.fields || {})};
    const imageUrls = extractImageUrls(hasNatural?body:raw.content, CREATURE_IMAGE_FIELDS);
    const imageUrl = imageUrls[0] || '';
    const bareTitles = titles.map(value => value.replace(/^(?:\[[^\]]+\]\s*)+/, '').trim()).filter(Boolean);
    const taggedName = title?.[3] || (title?.[0]?.startsWith('[DLC][魔物]') ? title?.[1] : '') ||
      (title?.input ? title.input.replace(/^(?:\[[^\]]+\]\s*)+/, '').trim() : '');
    const name = event ? `${event[1]}·${event[3]}` : w3Entity?.name || fields['真名'] || parsed?.name || fields['名称'] || taggedName || bareTitles[0];
    if (!name) continue;
    const sourceGroup = event ? event[2] : title?.[2] || title?.[1] || w3Entity?.subkind || '';
    const previous = creatures.get(name);
    if (previous && (!previous.disabled || disabled)) continue;
    const classification = fields['生物分类'] || '';
    const category = event ? '事件总纲' : classifyCreature(classification, sourceGroup, fields['核心定义'] || '');
    const habitat = fields['栖息地'] || [fields['出现子区'],fields['出现城市/区域'],fields['栖息地貌']].filter(Boolean).join('、');
    const lifeLevel = parseLevels(fields['生命层级'] || '');
    const lifeLevels = lifeLevel.min === null ? [] : Array.from(
      { length: lifeLevel.max - lifeLevel.min + 1 }, (_, index) => lifeLevel.min + index
    );
    const definition = fields['核心定义'] || fields['外形'] || (event ? '潮陆裂天事件条目'
      : classification || (!CREATURE_IMAGE_FIELDS.some(key => Object.hasOwn(fields, key)) ? body : ''));
    const sentence = definition.split(/[。！？；\r\n]/, 1)[0];
    const summary = sentence.length > 64 ? `${sentence.slice(0, 63)}…` : sentence;
    const rarity = fields['生态频率'] ?? fields['生态频度'] ?? fields['罕见度'] ?? fields['稀有度'];
    const authoredRarity = normalizeCreatureRarity(ruleRarityFromDossier(natural, legacy, rarity));
    const rarityLabel = authoredRarity ?? inferRarity(sourceGroup, classification, habitat, lifeLevel);
    const authored=hasNatural?mergeThreeLayerRules({},legacy,natural):null,rule=authored?.rule||mergeAstariaRules(w3Entity?.rule||{},legacy);
    const inferredGeo=inferGeography(habitat), legacyIds=effGeoLegacyIds(habitat);
    const inheritedLeaves=effGeoLegacySubIds(habitat);
    if(/风蚀荒原|啸风沙原|沉沙(?:砾)?谷|晶脉荒丘|匿泉/.test(habitat))inheritedLeaves.push('beast_frost');
    const selected=Array.isArray(rule.subRegionIds)?rule.subRegionIds:[...new Set(inheritedLeaves)];
    const hasMacro=Array.isArray(rule.regionIds);
    // A parent inferred solely from a migrated leaf does not grant the whole parent.
    const legacyScope=effGeoResolveScope({regionIds:legacyIds});
    const migratedParents=effGeoScopeParents(legacyScope);
    const selectedParents=effGeoScopeParents(effGeoResolveScope({subRegionIds:selected}));
    const regionIds=hasMacro?rule.regionIds:Array.isArray(rule.subRegionIds)?[]:[...inferredGeo.regionIds.filter(id=>!migratedParents.includes(id)&&!selectedParents.includes(id)),...legacyIds];
    const geoScope=hasMacro||selected.length||legacyIds.length||rule.excludedRegionIds?.length||rule.excludedSubRegionIds?.length||natural?.geoDenied?
      effGeoResolveScope({regionIds,subRegionIds:selected,excludedRegionIds:rule.excludedRegionIds,excludedSubRegionIds:rule.excludedSubRegionIds}):null;
    if(natural?.geoDenied)Object.assign(geoScope,{restricted:true,wholeRegionIds:[],subRegionIds:[]});
    const trophicRole=typeof rule.trophicRole==='string'?rule.trophicRole:null;
    const sociality=typeof rule.sociality==='string'?rule.sociality:null;
    const sizeClass = ['tiny','medium','large','colossal'].includes(rule.sizeClass) ? rule.sizeClass : parseSizeClass(name, fields['体型']);
    const v2GeoScope=!hasMacro&&!natural?.geoDenied&&w3Entity?.geoScope?.declared?w3Entity.geoScope:null;
    const admission=poolAdmResolve({name,body,summary,disabled,fields,classification,rule,geoScope:v2GeoScope},{id:'creature',
      hasPoolPrerequisites:()=>!w3Entity||lifeLevel.min!==null||Object.keys(rule.ecologicalProfile?.preferences||{}).length>0});
    const record={
      name,
      ...(w3Entity ? { id: w3Entity.w3Id } : {}),
      codexId: `creature:${name}`,
      category,
      sourceGroup,
      fields,
      fragments: parseCreatureFragments(fields),
      tier: lifeLevel.max,
      body,
      summary,
      imageUrls,
      imageUrl,
      silhouette: event ? '' : buildSilhouette(fields, raw, [name, parsed.name || '', ...bareTitles]),
      subdomain: 'monster',
      disabled,
      classification,
      trophicRole,
      sociality,
      sourceWorld: raw.world || raw._world || '',
      lifeLevel,
      lifeLevels,
      encounterBand: classifyCreatureEncounter(fields,lifeLevel,rule),
      habitat,
      ecologyFamily: (() => { const value = String(fields['生态族'] || '').trim(); return value && !['无', '暂无'].includes(value) ? value : null; })(),
      ecology: fields['生态与习性'] || '',
      ...(v2GeoScope?{v2GeoScope}:{}),
      geography: v2GeoScope ? {regionIds:v2GeoScope.regionIds,subRegionIds:v2GeoScope.subRegionIds} : geoScope ? {regionIds:geoScope.restricted?effGeoScopeParents(geoScope):inferredGeo.regionIds,subRegionIds:geoScope.subRegionIds} : inferredGeo,
      ...(geoScope?{geoScope}:{}),
      habitatLandmarks: REGIONS.flatMap(region => findSiteLandmarks(habitat, region.id)
        .map(({ id, name }) => ({ regionId: region.id, subRegionId: id, name }))),
      sizeClass,
      rarityLabel,
      rarityBase: RARITY_BASE[rarityLabel],
      ...(w3Entity?{biomeIds:rule.biomeIds||rule.ecologicalProfile?.biomeIds||[],admission,scheduleKind:admission.scheduleKind}:{}),
      ...(authored?{diagnostics:authored.diagnostics}:{}),
      ...(w3Entity?{w3:true,w3Id:w3Entity.w3Id,sourceKey:w3Entity.sourceKey,travelerNote:w3Entity.travelerNote,travelerNoteLabel:w3Entity.travelerNoteLabel,impactText:w3Entity.impactText,remoteHook:fields['远景钩子']||'',occultProperty:fields['性质与神秘学定性']||null}:{}),
      rule, ecologicalProfile: mergeAstariaRules(inferEcology(fields, category, lifeLevel, sizeClass), creatureSafeEcology(rule.ecologicalProfile))
    };
    if(!w3Entity)Object.defineProperty(record,'admission',{value:admission});
    creatures.set(name,rememberLoreAuthorSource(record,raw));
  }
  return [...creatures.values()];
}

const clampCreatureAxis = value => Math.max(0, Math.min(100, value));

function getCreaturePoolGateMode(snapshot = {}) {
  return normalizeEnvironmentView(snapshot).ecology.gateMode;
}

function readEnvironment(context) {
  const view = normalizeEnvironmentView(context, context.environment && context.axes ? { axes: context.axes } : undefined);
  const { location, celestial, time, ecology, axes, weather } = view;
  const regionId = location.regionId;
  const region = REGION_BY_ID[regionId];
  const season = SEASON_NAMES[time.seasonIndex] || SEASON_NAMES.find(name => String(time.season || '').includes(name));
  const site = readEcologySite({ location, subRegionId: location.explicitSubRegionId }, region, location.raw);
  return {
    regionId, region, temperature: axes.temperature, moisture: axes.moisture, mana: axes.mana,
    safety: ecology.habitatSafety, intensity: ecology.habitatIntensity,
    hasWater: ecology.hasWater, maxSize: ecology.maxSize, period: ecology.effectivePeriod, season,
    weather: weather.label, activityBase: context.base || view.subRegionWeather?.[site.subRegionId] || weather,
    site, location, celestial
  };
}

function gate(label, ok, passReason, failReason) {
  return { label, ok, reason: ok ? passReason : failReason };
}

function evaluateGates(creature, profile, env) {
  const inRange = creature.v2GeoScope ? poolAdmMatchGeo(creature.v2GeoScope,env.location) : creature.geography.regionIds.includes(env.regionId) && effGeoMatchesScope(creature.geoScope,env.regionId,env.site?.subRegionId);
  const sizeFits = SIZE_ORDER.indexOf(creature.sizeClass) <= SIZE_ORDER.indexOf(env.maxSize);
  const sleeping = profile.dormantSeasons.includes(env.season);
  // Dawn and dusk can overlap both activity windows.
  const wrongPeriod = (profile.schedule === 'night' && env.period === 'noon') || (profile.schedule === 'day' && env.period === 'night');
  let climateBlock = '';
  if (profile.extremeCold && env.temperature >= 77 && (env.moisture <= 35 || env.temperature >= 88)) climateBlock = '炎热环境与极寒生境冲突';
  else if (profile.extremeHeat && env.temperature <= 16) climateBlock = '极寒环境无法维持高温生境';
  else if (profile.deepWater && !env.hasWater) climateBlock = '当前地点缺少深水或沿海水域';
  else if (!creature.w3 && profile.marine && !env.hasWater) climateBlock = '当前地点缺少海岸或可栖水域';
  else if (!creature.w3 && profile.aquatic && !env.hasWater && env.moisture <= 28) climateBlock = '当前地点干旱且缺少水域';
  else if (!creature.w3 && profile.dryHabitat && !profile.aquatic && env.moisture >= 94 && env.temperature <= 23) climateBlock = '湿冷极值与干热生境冲突';
  return [
    gate('地貌大区', inRange, '世界书记载此大区有分布', '世界书未记载此大区有分布'),
    gate('体型空间', sizeFits, `空间可容纳${SIZE_LABELS[creature.sizeClass]}生物`, `当地空间最多容纳${SIZE_LABELS[env.maxSize]}生物`),
    gate('时段休眠', !sleeping && !wrongPeriod, '当前时段与季节允许活动', sleeping ? `${env.season}季休眠` : profile.schedule === 'night' ? '当前为白昼，夜行生物未活动' : '当前为夜间，昼行生物未活动'),
    gate('冷暖生境', !climateBlock, '气候与水域条件通过底限', climateBlock)
  ];
}

const TERRAIN_ALIASES = { rainforest: 'forest', port: 'coast', city: 'citySquare', academy: 'citySquare', holy: 'church', steppe: 'grassland', wetland: 'swamp' };
const MACRO_MICRO_TAGS = new Set(['forest', 'coast', 'mountain', 'desert', 'swamp']);
const canonicalTerrain = tag => TERRAIN_ALIASES[tag] || tag;

function readEcologySite(context, region, raw) {
  const { location, currentRegion, currentSubRegion } = context;
  // Rightmost exact match is the most specific component of the location path.
  const landmarks = findSiteLandmarks(raw, region?.id).sort((a, b) => b.end - a.end || b.name.length - a.name.length);
  const namedSub = landmarks.find(hit => hit.id)?.id;
  const requestedId = context.subRegionId || (!location && (currentSubRegion?.id || currentRegion?.activeSubRegionId));
  const sub = SUBREGION_BY_ID[requestedId || namedSub || (!raw && location?.subRegionId)];
  const subRegionId = sub?.regionId === region?.id ? sub?.id : undefined;
  const sameLocation = !requestedId || !location || requestedId === location.subRegionId || requestedId === namedSub;
  const terrain = new Set([
    ...(subRegionId ? sub.tags : []), ...(context.tags || []), ...(sameLocation ? location?.tags || [] : [])
  ].map(canonicalTerrain));
  if (sameLocation) {
    const localityText = [region?.name, region?.shortName, ...(region?.adminRegions || [])]
      .filter(Boolean).reduce((text, name) => text.replaceAll(name, ''), raw);
    const macroTags = new Set((region?.tags || []).map(canonicalTerrain));
    const weatherProxyTags = new Set((SUBREGION_BY_ID[location?.subRegionId]?.tags || []).map(canonicalTerrain));
    for (const [tag, enabled] of Object.entries(location?.microTags || {})) {
      if (!enabled) continue;
      const canonical = canonicalTerrain(tag);
      // resolveLocation mixes explicit tags with macro and weather-proxy defaults.
      const inherited = (MACRO_MICRO_TAGS.has(canonical) && macroTags.has(canonical)) || weatherProxyTags.has(canonical)
        || (canonical === 'coast' && weatherProxyTags.has('ocean'))
        || (canonical === 'hotspring' && weatherProxyTags.has('volcano'));
      if (!inherited || ECOLOGY_TERRAIN_PATTERNS[canonical]?.test(localityText)) terrain.add(canonical);
    }
    if (location?.isMaritime) terrain.add('coast');
    for (const [tag, pattern] of Object.entries(ECOLOGY_TERRAIN_PATTERNS)) {
      if (pattern.test(localityText)) terrain.add(canonicalTerrain(tag));
    }
  }
  return {
    subRegionId,
    landmarks: sameLocation ? landmarks.filter(hit => !hit.id).map(hit => hit.name) : [],
    terrain: [...terrain].filter(tag => Object.hasOwn(ECOLOGY_TERRAIN_PATTERNS, tag))
  };
}

function readWeatherCues(base) {
  const { kind, label = '', icon } = base || {};
  if (/雷暴|雷雨|闪电|紫电/.test(label) || (!label && icon === 'thunder')) return ['thunder', 'rain', 'storm'];
  if (kind === 'storm') {
    if (/雪/.test(label) || icon === 'snow') return ['snowstorm'];
    if (/雨/.test(label) || icon === 'rain') return ['rain', 'storm'];
    if (/沙/.test(label) || icon === 'sand_heat') return ['wind'];
    if (/风/.test(label) || icon === 'wind') return ['wind', 'storm'];
    return label ? ['storm'] : ['thunder', 'storm'];
  }
  if (kind === 'rain_light') return ['rain'];
  return kind ? [kind] : [];
}

function evaluateEcologicalFit(creature, profile, env) {
  const { site } = env;
  const landmark = (creature.habitatLandmarks || []).find(hit => hit.regionId === env.regionId
    && (hit.subRegionId ? hit.subRegionId === site.subRegionId : site.landmarks.includes(hit.name)))?.name || null;
  const terrainMatches = site.terrain.filter(tag => profile.habitatTerrain?.includes(tag));
  // Keep even three terrain matches below a named habitat (1.28^3 < 2.2).
  const habitatMultiplier = landmark ? 2.2 : terrainMatches.length ? 1.28 ** Math.min(terrainMatches.length, 3)
    : site.terrain.length ? 0.78 : 1;

  const { weather = [], periods = [] } = profile.affinities || {};
  const twilightLight = CLEAR_TWILIGHT_SPECIES.has(creature.name) && (env.period === 'morning' || env.period === 'dusk');
  const weatherMatches = readWeatherCues(env.activityBase).filter(kind => weather.includes(kind) || (kind === 'clear' && twilightLight));
  const tideMatch = weather.includes('tide') && Boolean(env.celestial?.blueMoon?.manaTide);
  const periodMatch = periods.includes(env.period) ? env.period : null;
  const activityMultiplier = weatherMatches.length || tideMatch || periodMatch ? 1.55 : 1;
  return {
    subRegionId: site.subRegionId || null, landmark, siteTerrain: site.terrain, terrainMatches,
    weatherKind: env.activityBase?.kind || null, weatherLabel: env.activityBase?.label || null,
    weatherMatches, tideMatch, periodMatch, habitatMultiplier, activityMultiplier
  };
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
    if (!axis.ok&&Object.hasOwn(axisTips,key)) tips.push(axisTips[key][Number(axis.current > axis.max)]);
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
  for (const [key, range] of Object.entries(profile.preferences||{})) {
    if(!Number.isFinite(env[key])||!Array.isArray(range)||range.length!==2||!range.every(Number.isFinite))continue;
    const [min,max]=range;
    const current = Math.round(env[key]);
    const distance = Math.max(0, min - current, current - max);
    axes[key] = { current, min, max, ok: matchClosedRange(current, range, false) };
    const scale = key === 'mana' && profile.manaDependent && current < min ? 17 : 42;
    const halfWidth = Math.max(1, (max - min) / 2);
    const offset = Math.abs(current - (min + max) / 2) / halfWidth;
    const axisFit = distance > 0 ? 0.38 * Math.exp(-distance / scale)
      : min === 0 && max === 100 ? 1 - 0.10 * offset ** 2
        : 0.38 + 0.62 * Math.cos(offset * Math.PI / 2);
    fitFactor *= axisFit;
  }
  const ecology = evaluateEcologicalFit(creature, profile, env);
  return {
    weight: !creature.disabled && gates.every(item => item.ok)
      ? fitFactor * creature.rarityBase * ecology.habitatMultiplier * ecology.activityMultiplier : 0,
    fit: Math.round(fitFactor * 100),
    ecology,
    axes,
    gates,
    environment: { regionName: env.region?.name || '区域未知', weather: env.weather },
    tips: describeTips(creature, profile, axes, gates)
  };
}

module.exports = { readEnvironment, evaluateGates, CREATURE_IMAGE_FIELDS, CREATURE_BASE_FRAGMENT_KEYS, parseCreatureEntries, evaluateCreature, getCreaturePoolGateMode, CREATURE_RARITIES, RARITY_BASE, normalizeCreatureRarity };
