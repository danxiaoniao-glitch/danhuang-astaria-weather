const { entryIdentity } = require('./entryIdentity');
const { readAstariaRuleBlock, mergeAstariaRules } = require('./weatherRuleEngine');
const { compileXsmNaturalYaml, mergeThreeLayerRules, xsmFailClosedAdmission } = require('./xsmYamlCompiler');
const { stripWorkshopMeta, readLoreImages, rememberLoreAuthorSource, rememberLoreCompilation, classifyWorldbookEntry, isAstariaExtensionSubpackTitle, w3ReadEntity,
  expandWorldbookPackRows, loreScannerAliases, loreCreatureMacroCategory, loreCreatureTitle } = require('./loreScanner');
const { parseWorldExpansionTitle, worldbookDlcTitle, readWorldbookRowTitle, worldbookHasManagedKey } = require('./catalog/worldbookTitleCatalog');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('./regions');
const { LORE_IMAGE_BLOCK_RE, CREATURE_IDENTITY_FIELDS, CREATURE_IMAGE_FIELDS, CREATURE_BASE_FRAGMENT_KEYS, CREATURE_FRAGMENT_FIELDS, CREATURE_FRAGMENT_GROUPS, DOSSIER_FIELDS, LEVELS, HABITAT_LANDMARKS, SIZE_ORDER, SIZE_LABELS, CREATURE_RARITIES, RARITY_BASE, GRADE_BASE, averageGradeWeight, ECOLOGY_FREQUENCY_BASE, inferRarityLabelFromWeight, normalizeCreatureRarity, resolveEcologyRarityWeight, SEASON_NAMES, PERIOD_LABELS, SITE_LANDMARKS, CLEAR_TWILIGHT_SPECIES, GENERIC_LOOKUP_HINTS, ECOLOGY_TERRAIN_PATTERNS, WEATHER_AFFINITY_PATTERNS, PERIOD_AFFINITY_PATTERNS, TERRAIN_ALIASES, MACRO_MICRO_TAGS, CREATURE_PHYSIOLOGICAL_BODIES } = require('./catalog/creatureEcologyCatalog');
const { normalizeEnvironmentView } = require('./envKernel');
const { hashStr } = require('./poolKernel');
const PERIOD_TIP_LABELS = Object.freeze({ morning: '清晨', noon: '白昼', dusk: '黄昏', night: '夜晚' });
const { poolAdmResolve, poolAdmMatchGeo, poolAdmResourceWeight } = require('./poolAdmission');
const { matchClosedRange } = require('./rulePredicates');

const EVENT_TITLE = /^\[DLC\]\[事件\]\[(潮陆裂天)\](?:\[<(神兽拓展IV)\])?(本体)$/;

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
  // Loose dossiers can carry the same metadata preamble that a packed row has already shed.
  const first = lines.findIndex(line => line.trim() && !/^\s*(?:#|(?:编号|状态|外号|俗称|别名|触发词)\s*[:：])/.test(line));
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
    value.matchAll(/(?:第\s*)?([一二三四五六七1-7１-７])(?:\s*层级|(?=\s*[至到~～—-]))/g),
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



function classifyCreature(classification, sourceGroup, definition) {
  const category = loreCreatureMacroCategory(classification);
  if (category) return category;
  const [kind] = classification.split(/\s*[-－—]\s*/);
  if (/普通动物|家养|野兽|生态/.test(kind)) return '自然';
  if (kind) return kind;
  const expansionKind = /^(元素|死灵|异种|亚龙|神兽)拓展/.exec(sourceGroup)?.[1];
  if (expansionKind) return ({ 死灵: '不死', 神兽: '传说级' })[expansionKind] || expansionKind;
  const inferredKind = /元素生物|不死生物|异种魔物|魔造生物|魔造使魔|人造造物/.exec(definition)?.[0];
  return loreCreatureMacroCategory(inferredKind) || '自然';
}

const ALIAS_SEPARATOR = /[、，,；;／/|\n]+/;
const APPEARANCE_CUE = /身|体|翼|翅|羽|鳞|毛|皮|尾|角|眼|瞳|牙|喙|爪|肢|壳|甲|蹄|须|颈|背|胸|骨|轮廓|质地|透明|光球|光晕|球形|雾团|火团|晶核|颜色/;
const NONVISUAL_CUE = /别称|别名|又名|俗称|栖息|分布|觅食|捕食|为食|狩猎|闻名|传说|用于|能够|具有.{0,8}能力|擅长|影响|干扰|性格|温顺|危险|领地|寿命|层级/;

function extractPublicAppearance(entryOrFields, { anonymous = false } = {}) {
  const fields = entryOrFields?.fields || entryOrFields || {};
  const raw = entryOrFields?.raw || entryOrFields || {};
  const source = String(fields['外观特征'] || fields['外形'] || '').normalize('NFKC').trim();
  const size = String(fields['体型'] || '').normalize('NFKC').split(/[；;。\n]/)[0].trim();
  const aliases = [entryOrFields?.name, ...(entryOrFields?.aliases || []), ...(entryOrFields?.publicAliases || []), raw.key, raw.keysecondary]
    .filter(Boolean).map(value => String(value).normalize('NFKC')).filter(value => value.length > 1);
  const safe = text => {
    let value = String(text || '').replace(/\s+/g, ' ').trim();
    if (!anonymous) return value;
    for (const alias of [...new Set(aliases)].sort((a, b) => b.length - a.length)) {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundary = alias.length <= 2
        ? `(?<![\\u3400-\\u9fff])${escaped}(?![\\u3400-\\u9fff])`
        : escaped;
      value = value.replace(new RegExp(boundary, 'giu'), '该类生灵');
    }
    return value;
  };
  return [safe(source), safe(size)].filter(Boolean).join('；').slice(0, 220);
}

// The wire identifier is not a search/wake alias and cannot grant a books_info light.
function plantRemoteKey(entry) {
  return `远植-${hashStr(String(entry.w3Id || entry.id || entry.name)).toString(36)}`;
}

function creaturePublicHabitat(fields) {
  const clean = value => String(value || '').split(/[、,，;；\n]/).map(part => part.trim())
    .filter(part => part && !/^(无|不限|全大陆|无要求|暂无|未指定|[-—]+)$/.test(part));
  const authored = clean(fields['栖息地']);
  return [...new Set(authored.length ? authored : [...clean(fields['出现子区']), ...clean(fields['出现城市/区域'])])].join('、');
}

// Only the designated public fields, never the dossier body, hidden fragments or usage prose.
function ecologyPublicFeature(entry, options = {}) {
  const fields = entry.fields || {};
  const plant = entry.subkind === 'plant';
  const compact = options?.compact === true;
  const definition = fields['核心定义'] || entry.definition;
  const appearance = extractPublicAppearance(entry, { anonymous: false }) || fields['景象'];
  const limit = compact ? 30 : (plant ? 64 : 80);
  const candidates = compact ? [definition, appearance] : (plant ? [appearance, definition] : [definition, appearance]);
  for (const field of candidates) {
    const text = String(field || '').trim();
    if (!text || /^(?:无|未知|暂无|[-—]+)$/.test(text)) continue;
    const clauses = text.split(/[；;。\n]/).filter(clause => clause && !/(?:材料价值|弱点|掉落物|特殊能力|特性与用途|药用|剥开|切开|研磨|服用|入药|烘烤|[<>])/.test(clause));
    const clean = clauses.join('；').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    if (compact) {
      const firstClause = clean.split(/[，,；]/)[0]?.trim() || '';
      if (firstClause.length >= 10 && firstClause.length <= limit) return firstClause;
    }
    if (clean.length <= limit) return clean;
    const parts = clean.split(/(?<=[，,；])/);
    const nature = !compact && !plant && parts.find(part => /庇护|共生|守序|亲人|温顺|护佑/.test(part));
    let brief = '';
    for (const part of parts) {
      if ((brief + part + (nature && !brief.includes(nature) && part !== nature ? nature : '')).length > limit) break;
      brief += part;
    }
    if (nature && !brief.includes(nature)) brief += nature;
    return brief && brief.length <= limit ? brief.replace(/[，,；]$/, '') : `${clean.slice(0, limit - 1)}…`;
  }
  return plant ? '公开外观未详' : '公开特征未详';
}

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
  const appearance = parts(fields['外观特征'] || fields['外形'], false);
  const definition = parts(fields['核心定义'], true);
  const clauses = [...new Set(appearance.length ? appearance : definition)];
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
  return extractPublicAppearance({ fields: { ...fields, '体型': '' }, raw, aliases: names }, { anonymous: true })
    || glyphs(stripNames(silhouette)).slice(0, 220).join('').replace(/[，、：\s]+$/, '');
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

// Some habitat landmarks are below the resolution of the weather map.
// Section 3 also treats the butterfly's low-angle light as a clear-weather cue.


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
  const habitat = fields['出现地貌'] || fields['栖息地'] || '';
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

// Physiology describes the creature itself, not elements or other creatures it interacts with.
function resolveCreaturePhysiologyBody(entry) {
  const fields = entry?.fields || {};
  const category = String(entry?.category || '').trim();
  const classification = String(entry?.classification || fields['生物分类'] || '').trim();
  const bodyForKind = text => {
    if (CREATURE_PHYSIOLOGICAL_BODIES.includes(text)) return text;
    if (/^(?:元素|elemental\b)/i.test(text)) return 'elemental';
    if (/^(?:不死|死灵|亡灵|undead\b)/i.test(text)) return 'undead';
    if (/^(?:魔造|人造|构装|construct\b)/i.test(text)) return 'construct';
    if (/^(?:植物|菌类|软泥|黏液|史莱姆|plant_ooze\b)/i.test(text)) return 'plant_ooze';
    return '';
  };
  const explicitBody = bodyForKind(category) || bodyForKind(classification);
  if (explicitBody || !entry) return explicitBody || 'predator_beast';

  const definition = fields['核心定义'] || entry.definition || '';
  const identity = `${classification}。${definition}`;
  if (/史莱姆|软泥(?:怪|魔物)|(?:菌类|植生)(?:魔物|妖精|巨怪)|植物妖灵|活体[树藤]妖|植物藤蔓异形|凝胶魔物/.test(identity)) return 'plant_ooze';
  if (/^(?:纯)?[风火水土冰雷光暗]元素(?:生物|魔物)|(?:是|属于)[^。；，、]{0,6}元素生物/.test(definition)) return 'elemental';
  if (/^(?:亡灵|不死|死灵)(?:生物|魔物|造物)|(?:是|属于)[^。；，、]{0,6}(?:亡灵|不死生物)/.test(definition)) return 'undead';
  if (/魔造(?:使魔|生物)|人造造物|^(?:由|经)(?:炼金|魔导|人工).{0,12}(?:制造|造出|铸成|组装)/.test(definition)) return 'construct';

  const role = String(entry.trophicRole || entry.rule?.trophicRole || fields['食性角色'] || fields['食性'] || '').trim().toLowerCase();
  if (/^(?:herbivore|gentle|non_aggressive|草食|食草|植食)$/.test(role)) return 'gentle_fauna';
  if (/^(?:predator|carnivore|掠食|肉食)$/.test(role)) return 'predator_beast';
  const habits = fields['生态与习性'] || entry.ecology || '';
  const temperament = [fields['性情'], entry.rule?.temperament, identity, habits].filter(Boolean).join('。');
  const gentle = /(?<!非|不)(?:性情|天性|性格)\s*(?:较为|十分|极为)?(?:温顺|温和)|(?:^|[\s，。、；])温顺(?:[的，。、；]|$)|无主动攻击性|不主动(?:攻击|伤人)|(?<!非|并非)(?:草食|食草|植食)(?:性|鹿类|兽类|魔物|魔兽|动物)|以[^。；\n]{0,32}(?:草木|嫩叶|草叶|花蜜|花膜蜜)为食/;
  if (gentle.test(temperament)) return 'gentle_fauna';
  if (entry.encounterBand > 0 || /猎兽|猎手|猛禽|猎鹰|猎隼|掠食者|伏击型|主动(?:捕食|猎杀|袭击)/.test(identity)) return 'predator_beast';
  if (/家养|伴生|魔宠|温顺|温和/.test(classification) || entry.admission?.channel === 'companion') return 'gentle_fauna';
  return 'predator_beast';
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
  const list = expandWorldbookPackRows(Object.values(source || {}));
  const creatures = new Map();
  for (const raw of list) {
    if (!raw) continue;
    const normalizedTitle = worldbookDlcTitle(readWorldbookRowTitle(raw));
    const expansion = parseWorldExpansionTitle(normalizedTitle);
    const title = !expansion && loreCreatureTitle(normalizedTitle);
    const event = EVENT_TITLE.exec(normalizedTitle);
    const hasManagedKey = !event && !title ? (expansion?.kind === '魔物' || worldbookHasManagedKey(raw) || isAstariaExtensionSubpackTitle(normalizedTitle)) : false;
    if (!event && !title && !hasManagedKey) continue;
    const classificationInfo = classifyWorldbookEntry(raw);
    const managedMonster = !event && !title && hasManagedKey && classificationInfo?.domain === 'creature' && classificationInfo.subkind === 'monster';
    if (!event && !title && !managedMonster) continue;
    const w3Entity = classificationInfo?.domain === 'creature' ? w3ReadEntity(raw, classificationInfo) : null;
    const legacy=readAstariaRuleBlock(raw.content,'creature-rules');
    const natural=event?null:compileXsmNaturalYaml(raw.content,'creature',getEffectiveGeo(),{authorityTier:legacy.authorityTier});
    const hasNatural = natural?.split.hasNatural;
    const narrative = String((hasNatural ? natural.split.narrativeBody : raw.content) ?? '');
    const body = stripWorkshopMeta(narrative.replace(LORE_IMAGE_BLOCK_RE, ''));
    const disabled = Boolean(event) || raw.disable === true || raw.enabled === false;

    // The event wrapper is itself a codex record. Its script is preserved as inert text.
    const parsed = event ? null : parseFields(body);
    const fields = {...(w3Entity?.fields || {}), ...(parsed?.fields || {})};
    if (expansion?.label === '伴生' && !['刷新模式','调度模式','生态定位','入池策略'].some(k => fields[k])) fields['刷新模式'] = '伴生';
    const bareName = value => String(value || '').trim().replace(/^(?:\[[^\]]+\]\s*)+/, '').trim();
    const taggedName = /^\[DLC\]\[魔物\]\[([^\]]+)\]/.exec(normalizedTitle)?.[1] || bareName(normalizedTitle);
    const name = event ? `${event[1]}·${event[3]}` : (expansion && classificationInfo?.name) || parsed?.name || fields['真名'] || fields['名称'] || w3Entity?.name || taggedName;
    if (!name) continue;
    const sourceGroup = event ? event[2] || '事件' : title?.[2] || title?.[1] || w3Entity?.subkind || '';
    const previous = creatures.get(name);
    if (previous && (!previous.disabled || disabled)) continue;
    const classification = fields['生物分类'] || '';
    const category = event ? '事件总纲' : classifyCreature(classification, sourceGroup, fields['核心定义'] || '');
    // Keep terrain tags for legacy geography inference only, never as public prose.
    const habitat = fields['出现地貌'] || fields['栖息地'] || [fields['出现子区'], fields['出现城市/区域'], fields['栖息地貌']].filter(Boolean).join('、');
    const lifeLevel = parseLevels(fields['生命层级'] || '');
    const lifeLevels = lifeLevel.min === null ? [] : Array.from(
      { length: lifeLevel.max - lifeLevel.min + 1 }, (_, index) => lifeLevel.min + index
    );
    const definition = fields['核心定义'] || fields['外观特征'] || fields['外形'] || (event ? '潮陆裂天事件条目'
      : classification || body);
    const sentence = definition.split(/[。！？；\r\n]/, 1)[0];
    const summary = sentence.length > 64 ? `${sentence.slice(0, 63)}…` : sentence;
    const rarity = fields['生态频率'] ?? fields['生态频度'] ?? fields['罕见度'] ?? fields['稀有度'];
    const authoredRarity = [natural?.patch?.rarityLabel, legacy.rarityLabel, rarity].map(normalizeCreatureRarity).find(Boolean);
    const explicitRarityWeight = [natural?.patch?.baseWeight, legacy.baseWeight, legacy['稀有权重'], fields['稀有权重']]
      .map(poolAdmResourceWeight).find(weight => weight !== undefined);
    const weightRarity = inferRarityLabelFromWeight(explicitRarityWeight);
    const rarityLabel = authoredRarity ?? weightRarity ?? inferRarity(sourceGroup, classification, habitat, lifeLevel);
    const rarityLabelSource = authoredRarity ? 'authored' : weightRarity ? 'weight' : 'inferred';
    const gradeWeight = averageGradeWeight(fields['品质与层级']);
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
    let admission=poolAdmResolve({name,body,summary,disabled,fields,classification,rule,geoScope:v2GeoScope},{id:'creature',
      hasPoolPrerequisites:()=>!w3Entity||lifeLevel.min!==null||Object.keys(rule.ecologicalProfile?.preferences||{}).length>0});
    if(natural?.hasErrors||w3Entity?.xsm?.hasErrors||w3Entity?.geoDenied)admission=xsmFailClosedAdmission(admission);
    const aliases = loreScannerAliases(raw, name, fields);
    const identity = entryIdentity('creature', raw, name, w3Entity?.legacyW3Id || w3Entity?.w3Id);
    const record={
      name, aliases, ...identity,
      ...(w3Entity ? { id: w3Entity.w3Id } : {}),
      codexId: identity.code ? identity.stableId : `creature:${name}`,
      category,
      sourceGroup,
      fields,
      fragments: parseCreatureFragments(fields),
      tier: lifeLevel.max,
      body,
      summary,
      ...readLoreImages(narrative),
      silhouette: event ? '' : buildSilhouette(fields, raw, [name, parsed.name || '', bareName(raw.comment), bareName(raw.name), ...aliases]),
      subdomain: 'monster',
      disabled,
      classification,
      trophicRole,
      sociality,
      sourceWorld: raw.world || raw._world || '',
      lifeLevel,
      lifeLevels,
      encounterBand: classifyCreatureEncounter(fields,lifeLevel,rule),
      habitat: creaturePublicHabitat(fields),
      ecologyFamily: (() => { const value = String(fields['生态族'] || '').trim(); return value && !['无', '暂无'].includes(value) ? value : null; })(),
      ecology: fields['生态与习性'] || '',
      ...(v2GeoScope?{v2GeoScope}:{}),
      geography: v2GeoScope ? {regionIds:v2GeoScope.regionIds,subRegionIds:v2GeoScope.subRegionIds} : geoScope ? {regionIds:geoScope.restricted?effGeoScopeParents(geoScope):inferredGeo.regionIds,subRegionIds:geoScope.subRegionIds} : inferredGeo,
      ...(geoScope?{geoScope}:{}),
      habitatLandmarks: REGIONS.flatMap(region => findSiteLandmarks(habitat, region.id)
        .map(({ id, name }) => ({ regionId: region.id, subRegionId: id, name }))),
      sizeClass,
      rarityLabel,
      rarityLabelSource,
      explicitRarityWeight,
      rarityBase: explicitRarityWeight ?? ECOLOGY_FREQUENCY_BASE[rarityLabel] ?? gradeWeight ?? 1,
      remoteHook: fields['远景钩子'] || '',
      distantHook: fields['远景钩子'] || '',
      ...(w3Entity?{biomeIds:rule.biomeIds||rule.ecologicalProfile?.biomeIds||[],admission,scheduleKind:admission.scheduleKind}:{}),
      ...(authored?{diagnostics:authored.diagnostics}:{}),
      ...(w3Entity?{w3:true,w3Id:w3Entity.w3Id,sourceKey:w3Entity.sourceKey,travelerNote:w3Entity.travelerNote,travelerNoteLabel:w3Entity.travelerNoteLabel,impactText:w3Entity.impactText,occultProperty:fields['性质与神秘学定性']||null}:{}),
      rule, ...(w3Entity?.geoDenied?{geoDenied:true}:{}), ecologicalProfile: mergeAstariaRules(inferEcology(fields, category, lifeLevel, sizeClass), creatureSafeEcology(rule.ecologicalProfile))
    };
    if(!w3Entity)Object.defineProperty(record,'admission',{value:admission});
    if (!event) rememberLoreCompilation(raw, 'creature', w3Entity?.xsm, legacy, natural, authored?.diagnostics);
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
    regionId, region, timePeriod: time.periodId, temperature: axes.temperature, moisture: axes.moisture, mana: axes.mana,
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
  const periods = creature.rule?.periodSpec;
  const currentPeriod = env.timePeriod ?? env.period;
  const periodLimit = periods?.allowedPeriods || [];
  const explicitPeriod = periods?.declared && (periods.valid === false || periodLimit.length > 0);
  // Only inferred activity windows overlap at dawn/dusk; an authored whitelist is exact.
  const wrongPeriod = explicitPeriod ? periods.valid === false || !periodLimit.includes(currentPeriod)
    : (profile.schedule === 'night' && env.period === 'noon') || (profile.schedule === 'day' && env.period === 'night');
  const periodReason = periods?.valid === false ? '世界书出现时段无法解析'
    : explicitPeriod ? `仅在${periodLimit.map(id => PERIOD_TIP_LABELS[id] || id).join('、')}出现，当前为${PERIOD_TIP_LABELS[currentPeriod] || '未明时段'}`
      : profile.schedule === 'night' ? '当前为白昼，夜行生物未活动' : '当前为夜间，昼行生物未活动';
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
    gate('时段休眠', !sleeping && !wrongPeriod, '当前时段与季节允许活动', sleeping ? `${env.season}季休眠` : periodReason),
    gate('冷暖生境', !climateBlock, '气候与水域条件通过底限', climateBlock)
  ];
}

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
  const periodAliases = { dawn: 'morning', day: 'noon', morning: 'morning', noon: 'noon', dusk: 'dusk', night: 'night' };
  const periodMatch = periods.some(period => periodAliases[period] === periodAliases[env.period]) ? env.period : null;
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
  else if (profile.activePeriods.length) tips.push(`优先在${profile.activePeriods.map(id => PERIOD_TIP_LABELS[id] || PERIOD_LABELS[id]).join('或')}探索。`);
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
      ? fitFactor * resolveEcologyRarityWeight(creature) * ecology.habitatMultiplier * ecology.activityMultiplier : 0,
    fit: Math.round(fitFactor * 100),
    ecology,
    axes,
    gates,
    environment: { regionName: env.region?.name || '区域未知', weather: env.weather },
    tips: describeTips(creature, profile, axes, gates)
  };
}

const WORLD_APPEAR_RULE_TEXT = [
  '[生态远景候选]',
  '分类|名字|[钩子|]状态|解锁:名/貌。识别名非角色已知真名。仅场景契合且未解锁时随文写 <world_appear>名字</world_appear>；勿强提，未近观勿细写未知特征。'
].join('\n');
const BOOKS_INFO_RULE_TEXT = [
  '[图鉴渐进披露规则]',
  '本轮角色亲眼见到/当场验证某未解锁小标题表现时，应随文声明解锁（口头提及/耳闻不算；勿编造未知或重复已亮）：',
  '<books_info>',
  '条目名|准确小标题',
  '</books_info>'
].join('\n');

const BOOKS_INFO_LOCKED_SECTION_TEXT = '尚未解锁（???）';
const BOOKS_INFO_LOCKED_TITLES_MARKER = '未解锁小标题';
const DISCLOSURE_FALLBACK_LABELS = Object.freeze({
  definition: '核心定义',
  nature: '生命本质',
  appearance: '外观特征',
  size: '体型',
  habitat: '栖息地',
  growth: '获取与生长环境',
  ecology: '生态与习性',
  taming: '驯养与用途',
  usage: '特性与用途',
  occultProperty: '性质与神秘学定性',
  ability: '能力',
  drop: '材料价值'
});

function disclosureFragmentTitle(fragment) {
  if (!fragment) return '';
  const index = /^(?:ability|drop)_(\d+)$/.exec(fragment.key);
  const groupKey = index ? (fragment.key.startsWith('ability_') ? 'ability' : 'drop') : fragment.key;
  const label = fragment.label || DISCLOSURE_FALLBACK_LABELS[groupKey] || fragment.key;
  // Stable, distinct headings that do not give away a hidden ability or drop's name.
  return index ? `${label}（第${Number(index[1]) + 1}项）` : label;
}

function hasDisclosureLockedSections(prompt = '') {
  const text = String(prompt || '');
  return text.includes(BOOKS_INFO_LOCKED_SECTION_TEXT) || text.split('\n').some(line => {
    const trimmed = line.trimStart();
    return trimmed.startsWith(`- ${BOOKS_INFO_LOCKED_TITLES_MARKER}（`)
      || trimmed.startsWith(`- 尚${BOOKS_INFO_LOCKED_TITLES_MARKER}（`)
      || trimmed.startsWith(`${BOOKS_INFO_LOCKED_TITLES_MARKER}（`);
  });
}

function formatDisclosureFragmentLines(fragments, litKeys, readText) {
  const lit = new Set(litKeys);
  return fragments.map(fragment => `${disclosureFragmentTitle(fragment)}：${lit.has(fragment.key)
    ? readText(fragment) : BOOKS_INFO_LOCKED_SECTION_TEXT}`);
}

// Story tags are names, not business IDs. A shared alias is not proof of either identity.
function creatureDisclosureEntry(entries, name) {
  const normalize = value => String(value || '').normalize('NFKC').trim();
  const key = normalize(name);
  if (!key) return null;
  const direct = entries.find(entry => normalize(entry?.name) === key);
  if (direct) return direct;
  const matches = entries.filter(entry => entry?.aliases?.some(alias => normalize(alias) === key));
  return matches.length === 1 ? matches[0] : null;
}

function parseWorldAppearAndBooksInfoTags(text, catalog = []) {
  const source = String(text || '');
  const entries = Array.isArray(catalog) ? catalog : Object.values(catalog || {});
  const resolve = name => creatureDisclosureEntry(entries, name);
  const disclosureLines = block => block.replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z][\w-]*\b[^>]*>/gi, '').replace(/&nbsp;|&#160;|&#x0*a0;/gi, ' ')
    .replace(/[ \t]*\r?\n[ \t]*(?=[|｜])|(?<=[|｜])[ \t]*\r?\n[ \t]*/g, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const worldAppear = [];
  const worldRe = /<world_appear\b[^>]*>([\s\S]*?)(?:<\/world_appear\s*>|(?=<\/?(?:world_appear|books_info)\b|$))/gi;
  for (const block of source.matchAll(worldRe)) for (const line of disclosureLines(block[1])) {
    const target = (line.split(/[|｜]/)[1] || line).trim();
    const entry = resolve(line) || resolve(target) || (target.startsWith('远植-') &&
      entries.find(item => item.subkind === 'plant' && plantRemoteKey(item) === target));
    if (entry) worldAppear.push(entry);
  }
  const booksInfo = [];
  const booksRe = /<books_info\b[^>]*>([\s\S]*?)(?:<\/books_info\s*>|(?=<\/?(?:world_appear|books_info)\b|$))/gi;
  for (const block of source.matchAll(booksRe)) for (const line of disclosureLines(block[1])) {
    const parts = line.split(/[|｜]/).map(part => part.trim());
    if (parts.length < 2) continue;
    const direct = resolve(parts[0]);
    const entry = direct || (parts.length >= 3 ? resolve(parts[1]) : null);
    if (!entry) continue;
    const aliases = { '外观': ['外观特征', '外形', '景象'], '外观特征': ['外观', '外形', '景象'], '外形': ['外观', '外观特征', '景象'], '景象': ['外观', '外观特征', '外形'] };
    for (const title of parts.slice(direct ? 1 : 2)) {
      const normalizedTitle = title.normalize('NFKC');
      const fragments = entry.fragments || [];
      const fragment = fragments.find(item => disclosureFragmentTitle(item)?.normalize('NFKC') === normalizedTitle || item.key === title)
        || fragments.find(item => item.key === 'appearance' && Object.hasOwn(aliases, title) && aliases[title].includes(item.label));
      if (fragment) booksInfo.push({ entry, key: fragment.key, title: fragment.label });
    }
  }
  return { worldAppear, booksInfo };
}
module.exports = { readEnvironment, evaluateGates, extractPublicAppearance, ecologyPublicFeature, creaturePublicHabitat, plantRemoteKey, resolveCreaturePhysiologyBody, CREATURE_IMAGE_FIELDS, CREATURE_BASE_FRAGMENT_KEYS, parseCreatureEntries, evaluateCreature, getCreaturePoolGateMode, CREATURE_RARITIES, RARITY_BASE, normalizeCreatureRarity,
  WORLD_APPEAR_RULE_TEXT, BOOKS_INFO_RULE_TEXT, BOOKS_INFO_LOCKED_SECTION_TEXT, BOOKS_INFO_LOCKED_TITLES_MARKER,
  disclosureFragmentTitle, hasDisclosureLockedSections, formatDisclosureFragmentLines,
  creatureDisclosureEntry, parseWorldAppearAndBooksInfoTags };
