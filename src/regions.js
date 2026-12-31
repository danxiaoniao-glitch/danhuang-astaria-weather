// 15 Astaria Meteorological Macro-Regions, Sanctuary Barriers, Micro-Terrain Tags & 11-to-15 Disaster Mapping
// Pure module: works identically in Node tests and TavernHelper browser bundle.

// Formal default geography. Author-reviewed boundaries and microclimates are data, not runtime patches.
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID, LEGACY_GEO_REDIRECTS, LEGACY_REGION_TERMS, LEGACY_SUBREGION_REDIRECTS, LEGACY_SUBREGION_TERMS } = require('./catalog/geoCatalog');
const { SANCTUARIES } = require('./catalog/environmentTextCatalog');

function regionsFreezeBase(value) {
  if (!value || typeof value !== 'object') return value;
  return Object.freeze(Array.isArray(value) ? value.map(regionsFreezeBase) :
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, regionsFreezeBase(item)])));
}
const BASE_REGIONS = regionsFreezeBase(REGIONS);
let regionsGeoHooks = {};
function installGeoRuntimeHooks(hooks) { regionsGeoHooks = { ...regionsGeoHooks, ...hooks }; }

function applySanctuaryText(sanctuary, config) {
  if (!sanctuary || !config) return sanctuary;
  const { desc, ...local } = Object.hasOwn(config.sanctuaries || {}, sanctuary.name) ? config.sanctuaries[sanctuary.name] : {};
  const prompts = { ...config.prompts, ...local };
  return desc || Object.keys(prompts).length ? {
    ...sanctuary, ...(desc && { desc }), ...(Object.keys(prompts).length && { prompts })
  } : sanctuary;
}

function getSubRegionsForRegion(regionId) {
  const reg = REGION_BY_ID[regionId];
  return (reg && Array.isArray(reg.subRegions)) ? reg.subRegions : [];
}

// Explicit mapping from uid=105 11 admin regions + disaster name -> exact meteorological region IDs
const ADMIN_TO_REGIONS = {
  '雾晶港': ['bernes_fog'],
  '索伦蒂斯': ['solentis'],
  '萨赫拉': ['sahra'],
  '精灵王庭': ['elven_court'],
  '无尽树海': ['endless_trees'],
  '悲鸣沼泽': ['wailing_swamp'],
  '兽族联盟': ['beast_steppe', 'dragon_spine'],
  '诺斯加德': ['nosgard', 'exile_frozen'],
  '西北大陆': ['exile_frozen'],
  '梵尼亚': ['vania_peaks'],
  '奥古斯提姆': ['augustium'],
  '克摩什大陆': ['kemosh'],
  '阿斯塔利亚': ['augustium']
};

const DISASTER_REGION_OVERRIDES = {
  '火风暴': ['beast_steppe'],
  '黑沙过境': ['sahra'],
  '三色海雾登陆': ['bernes_fog'],
  '咆哮带南移': ['solentis'],
  '蚀界魔力倒灌': ['elven_court'],
  '腐雨': ['endless_trees'],
  '绿瘴': ['endless_trees'],
  '空层错位': ['vania_peaks'],
  '死霾': ['wailing_swamp'],
  '白霜': ['exile_frozen', 'nosgard'],
  '大雪灾': ['nosgard', 'frost_ridge_bishops'],
  '冻灾': ['beast_steppe', 'augustium']
};

function regionsDisasterSourceIds(disasterName, adminRegion, playerLocation) {
  const name = String(disasterName || '').trim();
  const admin = String(adminRegion || '').trim();
  const loc = String(playerLocation || '').trim();

  if (name === '白霜') return ['exile_frozen', 'nosgard'];
  if (name === '火风暴' && /驰原/.test(admin)) return ['augustium'];
  if (name === '火风暴' && /奥古斯提姆|帝国/.test(admin)) return ['augustium'];

  // If disaster is strictly bound to one meteorological zone, do not spill into unrelated sub-zones (e.g. 火风暴 != 暴风沙漠)
  if (DISASTER_REGION_OVERRIDES[name]) {
    const base = DISASTER_REGION_OVERRIDES[name];
    // For multi-zone disasters (like 冻灾 / 大雪灾), narrow by adminRegion when possible
    if (admin === '兽族联盟' && name === '冻灾') return ['beast_steppe'];
    if (/奥古斯提姆|帝国|碧霜/.test(admin) && name === '冻灾') return ['frost_ridge_bishops'];
    if (admin === '诺斯加德' && name === '大雪灾') return ['nosgard'];
    if (/奥古斯提姆|帝国|碧霜/.test(admin) && name === '大雪灾') return ['frost_ridge_bishops'];
    return base;
  }

  // Generic continental disasters (地震, 海啸, 黑色地狱, 地脉断裂, 陨石坠落, 蝗灾, 大旱, 魔力干涸, 魔力爆鸣)
  if (loc) {
    const resolved = resolveLocation(loc);
    if (resolved && resolved.region) {
      const candidates = ADMIN_TO_REGIONS[admin] || [];
      if (!candidates.length || candidates.includes(resolved.regionId)) {
        return [resolved.regionId];
      }
    }
  }
  const list = ADMIN_TO_REGIONS[admin];
  if (list && list.length) return [list[0]];
  return ['augustium'];
}

function mapDisasterToRegions(disasterName, adminRegion, playerLocation, options = {}) {
  const ids=regionsDisasterSourceIds(disasterName,adminRegion,playerLocation);
  if(options.rawIds)return ids;
  return regionsGeoHooks.disasterRegions?.(ids) ?? [...new Set(ids.map(id=>SUBREGION_BY_ID[id]?.regionId||id))];
}

function detectMaritimeFallback(loc) {
  if (/苍白海|内苍白海|外苍白海|北境内海船|破冰船/.test(loc)) {
    return 'nosgard';
  }
  if (/西部海峡/.test(loc)) return 'elven_court';
  if (/无尽海|东海航线|远洋|大洋|商船|魔导客船|魔导战船/.test(loc)) {
    if (/巴哈尔/.test(loc)) return 'sahra';
    if (/渡鸦/.test(loc)) return 'augustium';
    if (/白焰|星冕|精灵/.test(loc)) return 'elven_court';
    return 'solentis';
  }
  return null;
}

// The base module also resolves formal text locations when imported on its own.
function regionsDefaultTextLocation(text,segments,parent){
  const matches=[];
  function add(words,region,subRegion){
    for(const word of words){
      const part=segments.findLastIndex(s=>s===word||word.length>1&&s.includes(word));
      if(part>=0||word.length>1&&text.includes(word))matches.push({region,subRegion,explicit:Boolean(subRegion),part:part<0?segments.length-1:part,n:word.length});
    }
  }
  for(const r of REGIONS){
    const macroOnly=[r.id,r.name,r.shortName,...r.adminRegions];
    add([...macroOnly,...r.keywords],r,null);
    for(const sr of r.subRegions)add([sr.id,sr.name,...sr.keywords.filter(k=>!macroOnly.includes(k)||(sr.extraTextKeywords||[]).includes(k)||(sr.scopedTextKeywords||[]).includes(k)),...(sr.extraTextKeywords||[]),...(sr.scopedTextKeywords||[])],r,sr);
  }
  for(const [id,terms] of Object.entries(LEGACY_REGION_TERMS)){
    const sr=SUBREGION_BY_ID[LEGACY_GEO_REDIRECTS[id][0]];
    if(sr)add([id,...terms],REGION_BY_ID[sr.regionId],sr);
  }
  for(const [id,target] of Object.entries(LEGACY_SUBREGION_REDIRECTS)){
    const sr=SUBREGION_BY_ID[target];
    if(sr)add([id,...(LEGACY_SUBREGION_TERMS[id]||[])],REGION_BY_ID[sr.regionId],sr);
  }
  return matches.sort((a,b)=>b.part-a.part||b.n-a.n||Number(b.region===parent)-Number(a.region===parent)||Number(b.explicit)-Number(a.explicit))[0];
}

/**
 * Resolve `stat_data.世界.地点` into a meteorological region + sanctuary + micro-environment tags.
 */
function resolveLocation(rawLocation, opts = {}) {
  const loc = String(Array.isArray(rawLocation) ? rawLocation.join('-') : (rawLocation || '')).trim();
  const segments = loc.split(/[-－—>＞/／,，、;；\s]+/).filter(Boolean);

  // Match from most-specific segment (rightmost) to broadest (leftmost)
  let matchedRegion = null;
  for (let i = segments.length - 1; i >= 0 && !matchedRegion; i--) {
    const seg = segments[i];
    for (const r of REGIONS) {
      if (r.keywords.some(kw => seg === kw || (kw.length > 1 && seg.includes(kw)))) {
        matchedRegion = r;
        break;
      }
    }
  }
  if (!matchedRegion && loc) {
    for (const r of REGIONS) {
      if (r.keywords.some(kw => kw.length > 1 && loc.includes(kw))) {
        matchedRegion = r;
        break;
      }
    }
  }
  if (!matchedRegion && loc) {
    const seaId = detectMaritimeFallback(loc);
    if (seaId) matchedRegion = REGION_BY_ID[seaId];
  }

  const located = regionsGeoHooks.locate?.(loc, opts, matchedRegion) ?? regionsDefaultTextLocation(loc,segments,matchedRegion);
  if (opts?.inspection) opts.inspection.regionFallback = !located?.region && !matchedRegion;
  const region = located?.region || matchedRegion || REGION_BY_ID.augustium || REGIONS[0];

  // Resolve fine-grained subRegion within the matched region
  const subList = region.subRegions || [];
  let matchedSub = null;
  if (!located?.ambiguousLocation) {
    for (let i = segments.length - 1; i >= 0 && !matchedSub; i--) {
      const seg = segments[i];
      for (const sr of subList) {
        if (sr.keywords.some(kw => seg === kw || (kw.length > 1 && seg.includes(kw)))) {
          matchedSub = sr;
          break;
        }
      }
    }
    if (!matchedSub && loc) {
      for (const sr of subList) {
        if (sr.keywords.some(kw => kw.length > 1 && loc.includes(kw))) {
          matchedSub = sr;
          break;
        }
      }
    }
  }
  const subRegion = located?.subRegion || matchedSub || subList[0] || null;
  const landmark = located?.landmark;

  // Sanctuary check (bidirectional regionId + subRegionId consistency)
  let sanctuary = null;
  for (const s of SANCTUARIES) {
    if (s.pattern.test(loc)
      && (!s.regionId || s.regionId === region.id)
      && (!s.subRegionId || !(located?.explicit || matchedSub) || s.subRegionId === subRegion?.id)) {
      sanctuary = s;
      break;
    }
  }

  if (regionsGeoHooks.sanctuary) sanctuary = regionsGeoHooks.sanctuary(loc, region, subRegion, sanctuary);
  if (landmark?.sanctuary) sanctuary = { name: landmark.name, desc: landmark.notes || '', regionId: region.id, ...(subRegion ? { subRegionId: subRegion.id } : {}) };
  sanctuary = applySanctuaryText(sanctuary, opts.sanctuaryConfig);

  const isIndoor = /(?:室内|屋内|房间|酒馆内|旅馆内|宫殿内|大殿|教堂内|书房|地窖|密室|工坊内|帐篷内|石屋|木屋|地下城|矿坑深处)/.test(loc);
  const isMaritime = /(?:无尽海|苍白海|海峡|远洋|大洋|海面|甲板|商船|客船|战船|破冰船|海船|船上)/.test(loc);
  const poisonPlain=subRegion?.id==='exile_blood_tundra'&&/毒麦原/.test(loc);
  const ringHidden=poisonPlain || Boolean(subRegion?.ringHiddenOverride);
  const whiteNightPossible=poisonPlain || Boolean(subRegion?.whiteNightOverride);
  const isArcticSpot=ringHidden||whiteNightPossible;
  const isolatedSky=subRegion?.id==='vania_sanctum'&&/艾琉德雷姆[·・．.\s-]?尼尔/.test(loc);

  const subTags = (subRegion && Array.isArray(subRegion.tags)) ? subRegion.tags : [];
  const microTags = {
    forest: /林|树海|森|花丘|果园|溪谷|营地/.test(loc) || subTags.includes('forest') || subTags.includes('rainforest') || region.tags.includes('forest') || region.tags.includes('rainforest'),
    coast: isMaritime || /港|海|湾|岸|岛|礁|峡湾/.test(loc) || subTags.includes('coast') || subTags.includes('ocean') || region.tags.includes('coast'),
    mountain: /山|崖|峰|谷|脊|圣都|梵尼亚|浮岛/.test(loc) || subTags.includes('mountain') || region.tags.includes('mountain'),
    desert: /沙|绿洲|戈壁|旱坡/.test(loc) || subTags.includes('desert') || region.tags.includes('desert'),
    swamp: /沼泽|湿地|坟|墓|泥/.test(loc) || subTags.includes('swamp') || region.tags.includes('swamp'),
    forge: /熔铁|铁炉|工坊|锻造|炉|矮人/.test(loc) || subTags.includes('forge'),
    battlefield: /古战场|战痕|废墟|残垣|埋骨|裂隙|放逐之地/.test(loc) || subTags.includes('battlefield'),
    church: /教堂|修道院|圣殿|神殿|圣都|梵尼亚|圣日镇/.test(loc) || subTags.includes('church') || subTags.includes('holy'),
    road: /官道|驿道|商道|驿站|大道|石桥|荒野|旷野/.test(loc) || subTags.includes('road'),
    citySquare: /城|镇|广场|喷泉|集市|学院/.test(loc) || subTags.includes('city') || subTags.includes('academy'),
    hotspring: /热泉|温泉|火山|地热|冬帷/.test(loc) || subTags.includes('hotspring') || subTags.includes('volcano')
  };

  return {
    raw: loc,
    regionId: region.id,
    region,
    subRegionId: subRegion ? subRegion.id : '',
    subRegion,
    sanctuary,
    isOutdoor: !isIndoor,
    isMaritime,
    isArcticSpot,
    ringHidden,
    whiteNightPossible,
    ...(isolatedSky?{isolatedSky:true}:{}),
    ...(located ? (located.explicit ? { explicitSubRegionId: subRegion.id } : {geoScopeSubRegionId:null}) : matchedSub ? { explicitSubRegionId: matchedSub.id } : {}),
    ...(located?.ambiguousLocation ? { ambiguousLocation: true } : {}),
    ...(landmark ? { landmark, isCustomSettlement: landmark.kind === 'town' } : {}),
    microTags
  };
}

module.exports = {
  REGIONS,
  BASE_REGIONS,
  LEGACY_GEO_REDIRECTS, LEGACY_REGION_TERMS, LEGACY_SUBREGION_REDIRECTS, LEGACY_SUBREGION_TERMS,
  installGeoRuntimeHooks,
  REGION_BY_ID,
  SUBREGION_BY_ID,
  getSubRegionsForRegion,
  SANCTUARIES, applySanctuaryText,
  mapDisasterToRegions,
  resolveLocation
};
