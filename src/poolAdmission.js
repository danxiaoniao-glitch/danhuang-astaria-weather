const { xsmYamlLexicon } = require('./catalog/xsmLexiconCatalog');
const { GEO_SITE_TERRAIN_PATTERNS, biomeLexResolve, biomeLexScan, SUBREGION_BY_ID, REGION_BY_ID } = require('./catalog/geoCatalog');
const { CALENDAR_OPENING_SEASONS } = require('./catalog/calendarCatalog');
const { FLORA_MATERIAL_PERIOD_ALIASES } = require('./catalog/creatureEcologyCatalog');

// W3 V2.1 shared pool admission and declaration parsers. Pure: no IO, random state, or domain imports.
const poolAdmOwn=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const poolAdmText=v=>String(v??'').normalize('NFKC').trim();
const poolAdmList=v=>Array.isArray(v)?v.flatMap(x=>String(x).split(/[、,，/／|｜]/)).map(poolAdmText).filter(Boolean):poolAdmText(v).split(/[、,，/／|｜]/).map(poolAdmText).filter(Boolean);
const poolAdmNone=v=>poolAdmList(v).length===0||poolAdmList(v).every(x=>/^(?:无|没有|不限)$/.test(x));
const poolAdmUnique=a=>[...new Set(a.filter(Boolean))];
const poolAdmGeoIndexCache = new WeakMap();
function poolAdmGetGeoIndex(geo) {
  if (!geo || typeof geo !== 'object') return null;
  const cached = poolAdmGeoIndexCache.get(geo);
  if (cached) return cached;
  const regionByNorm = new Map();
  for (const [id, row] of Object.entries(geo.regionById || {})) {
    for (const raw of [id, row.name, row.shortName, ...(geo.macroTerms?.[id] || []), ...(row.keywords || [])]) {
      const t = poolAdmText(raw);
      if (!t) continue;
      if (!regionByNorm.has(t)) regionByNorm.set(t, id);
      const low = t.toLowerCase();
      if (!regionByNorm.has(low)) regionByNorm.set(low, id);
    }
  }
  const subByNorm = new Map();
  const placeParents = new Map();
  for (const [id, row] of Object.entries(geo.subRegionById || {})) {
    const terms = [id, row.name, row.shortName, ...(geo.subTerms?.[id] || []), ...(row.keywords || [])];
    const seenExact = new Set();
    for (const raw of terms) {
      const t = poolAdmText(raw);
      if (!t) continue;
      if (!subByNorm.has(t)) subByNorm.set(t, id);
      const low = t.toLowerCase();
      if (!subByNorm.has(low)) subByNorm.set(low, id);
      if (!seenExact.has(t)) {
        seenExact.add(t);
        let arr = placeParents.get(t);
        if (!arr) { arr = []; placeParents.set(t, arr); }
        arr.push({ regionId: row.regionId, subRegionId: id });
      }
    }
  }
  const built = { regionByNorm, subByNorm, placeParents, allRegions: Object.keys(geo.regionById || {}) };
  poolAdmGeoIndexCache.set(geo, built);
  return built;
}
function poolAdmResolveToken(token,kind,geo){
  const t=poolAdmText(token); if(!t)return null;
  const idx=poolAdmGetGeoIndex(geo);
  if(idx){
    const map=kind==='region'?idx.regionByNorm:idx.subByNorm;
    return map.get(t)??map.get(t.toLowerCase())??null;
  }
  const n=t.toLowerCase();
  const table=kind==='region'?geo?.regionById:geo?.subRegionById;
  const terms=kind==='region'?geo?.macroTerms:geo?.subTerms;
  for(const [id,row] of Object.entries(table||{})) if([id,row.name,row.shortName,...(terms?.[id]||[]),...(row.keywords||[])].some(x=>poolAdmText(x)===t||poolAdmText(x).toLowerCase()===n)) return id;
  return null;
}
function poolAdmParseGeo(fields={},effectiveGeo={}){
  const regionText=poolAdmOwn(fields,'出现大区')?fields['出现大区']:fields['适用大区'];
  const subText=poolAdmOwn(fields,'出现子区')?fields['出现子区']:fields['适用子区'];
  const placeText=poolAdmOwn(fields,'出现城市/区域')?fields['出现城市/区域']:(poolAdmOwn(fields,'常见地带')?fields['常见地带']:fields['显现地带']);
  const declared=regionText!==undefined||subText!==undefined||placeText!==undefined
    || ['排除大区','排除子区','排除城市/区域','排除地点'].some(key=>poolAdmOwn(fields,key));
  const geoIdx=poolAdmGetGeoIndex(effectiveGeo);
  const allRegions=geoIdx?geoIdx.allRegions:Object.keys(effectiveGeo.regionById||{});
  const parse=(value,kind)=>poolAdmList(value).filter(x=>!poolAdmNone(x)).map(x=>({token:x,id:poolAdmResolveToken(x,kind,effectiveGeo)}));
  const regions=parse(regionText,'region'), subs=parse(subText,'subregion');
  const places=[];
  for(const token of poolAdmList(placeText)) if(!poolAdmNone(token)){
    const parents=geoIdx ? (geoIdx.placeParents.get(token)||[]) : [];
    if(!geoIdx){
      for(const [id,row] of Object.entries(effectiveGeo.subRegionById||{})){
        const terms=[id,row.name,row.shortName,...(effectiveGeo.subTerms?.[id]||[]),...(row.keywords||[])];
        if(terms.some(x=>poolAdmText(x)===token)) parents.push({regionId:row.regionId,subRegionId:id});
      }
    }
    places.push({term:token,parents});
  }
  const unrestricted=(!regions.length&&!subs.length&&!places.length)
    || [...regions,...subs].some(x=>x.token==='全大陆')||places.some(x=>x.term==='全大陆');
  // A player landmark is a free-form place, not a missing region or leaf. Its
  // exact name is checked against the current site, without a cached binding.
  const unresolved=[...regions,...subs].filter(x=>!x.id&&x.token!=='全大陆').map(x=>x.token);
  const wholeRegionIds=unrestricted?allRegions:poolAdmUnique(regions.map(x=>x.id));
  const regionIds=poolAdmUnique([...wholeRegionIds,...subs.map(x=>effectiveGeo.subRegionById?.[x.id]?.regionId),...places.flatMap(p=>p.parents.map(x=>x.regionId))]);
  const subRegionIds=poolAdmUnique(subs.map(x=>x.id).filter(Boolean));
  const excludedRegionIds=poolAdmList(fields['排除大区']).map(x=>poolAdmResolveToken(x,'region',effectiveGeo)).filter(Boolean);
  const excludedSubRegionIds=poolAdmList(fields['排除子区']).map(x=>poolAdmResolveToken(x,'subregion',effectiveGeo)).filter(Boolean);
  // Retain the authored tier and token before resolving aliases or expanding parent IDs.
  const regionTokens=regions.map(x=>x.token), subRegionTokens=subs.map(x=>x.token), placeTokens=places.map(x=>x.term);
  const localLabels=tokens=>Object.freeze(poolAdmUnique(tokens.filter(token=>token!=='全大陆')));
  const authoredGeo=Object.freeze({regions:localLabels(regionTokens),subRegions:localLabels(subRegionTokens),places:localLabels(placeTokens),
    macroScopes:Object.freeze([...regionTokens,...subRegionTokens,...placeTokens].includes('全大陆')?['全大陆']:[])});
  return Object.freeze({declared,unrestricted,wholeRegionIds,regionIds,subRegionIds,places:Object.freeze(places.map(x=>Object.freeze({...x,parents:Object.freeze(x.parents)}))),excludedRegionIds:poolAdmUnique(excludedRegionIds),excludedSubRegionIds:poolAdmUnique(excludedSubRegionIds),excludedPlaces:poolAdmUnique([...poolAdmList(fields['排除城市/区域']),...poolAdmList(fields['排除地点'])]),unresolved:poolAdmUnique(unresolved),authoredGeo});
}
const POOL_ADM_PATH_SEP = /[-－—·>＞/／,，、;；\s]/;
function poolAdmHasExactSpan(text,term){
  if(!term||!text||term.length>text.length)return false;
  let from=0;
  while(from<=text.length-term.length){
    const idx=text.indexOf(term,from);
    if(idx<0)return false;
    const end=idx+term.length;
    if((idx===0||POOL_ADM_PATH_SEP.test(text[idx-1]))&&(end===text.length||POOL_ADM_PATH_SEP.test(text[end])))return true;
    from=idx+1;
  }
  return false;
}
function poolAdmMatchGeo(scope,site={}){
  if(!scope)return true;
  const rid=site.regionId,sid=site.geoScopeSubRegionId===undefined?site.subRegionId:site.geoScopeSubRegionId;
  const raw=site.raw||site.siteName||'';
  const terms=poolAdmList([...(site.landmarkTerms||[]),site.landmark?.name||'',raw]);
  const rawText=poolAdmText(raw);
  const parts=rawText.split(/[-－—·>＞/／,，、;；\s]+/).filter(Boolean);
  const leaf=parts.at(-1)||'';
  const suffix=GEO_SITE_TERRAIN_PATTERNS.outskirtsSuffix;
  const base=suffix.test(leaf) ? leaf.replace(suffix,'') : '';
  const settlementBase=leaf.replace(/(?<=[镇城])(?:内|外)$/,'');
  const adjacentPlace=!base && suffix.test(leaf) ? parts.at(-2) : '';
  const hasUrbanDistrict=term=>Boolean(term)&&parts.some(seg=>seg.length>term.length&&seg.startsWith(term)&&/^(?:城区|市区)$/.test(seg.slice(term.length)));
  const hasTerm=term=>terms.includes(term)||poolAdmHasExactSpan(rawText,term)||leaf===term||base===term||settlementBase===term||adjacentPlace===term||hasUrbanDistrict(term);
  if(scope.excludedRegionIds?.includes(rid)||scope.excludedSubRegionIds?.includes(sid))return false;
  if(scope.excludedPlaces?.some(hasTerm))return false;
  if(scope.unrestricted||scope.wholeRegionIds?.includes(rid)||scope.subRegionIds?.includes(sid))return true;
  return scope.places?.some(p=>hasTerm(p.term)&&(!p.parents.length||(!site.ambiguousLocation&&p.parents.some(x=>x.regionId===rid&&x.subRegionId===sid))))||false;
}
function poolAdmMonths(value,{legacy=false}={}){
  if(Array.isArray(value)){
    const months=value.map(Number), valid=months.every(n=>Number.isInteger(n)&&n>=1&&n<=12);
    return Object.freeze({declared:value.length>0,allowedMonths:poolAdmUnique(months.filter(n=>Number.isInteger(n)&&n>=1&&n<=12)),excludedMonths:[],valid});
  }
  const text=poolAdmText(value); if(!text||/^(?:全年皆可|全年|不限)$/.test(text))return Object.freeze({declared:Boolean(text),allowedMonths:[],excludedMonths:[],valid:true});
  if(legacy){
    if(/^(?:无|全地貌|全大陆|大陆任意|无限制)$/.test(text)||/全年|四季皆|不依四季|无固定季节/.test(text))
      return Object.freeze({declared:true,allowedMonths:[],excludedMonths:[],valid:true});
    const months=[];
    for(const [,rawA,rawB] of text.matchAll(/(?:^|[^\d])(-?\d{1,2})\s*(?:至|到|~|～|-|—)\s*(-?\d{1,2})\s*月/g)){
      const a=Number(rawA),b=Number(rawB);if(a<1||a>12||b<1||b>12)continue;
      for(let n=a;;n=n%12+1){months.push(n);if(n===b)break;}
    }
    for(const [,raw] of text.matchAll(/(?:^|[^\d])(?:-)?(\d{1,2})\s*月/g)){const n=Number(raw);if(n>=1&&n<=12)months.push(n);}
    if(!months.length)CALENDAR_OPENING_SEASONS.forEach(([label],i)=>{if(text.includes(label))months.push(i*3+1,i*3+2,i*3+3);});
    return Object.freeze({declared:true,allowedMonths:poolAdmUnique(months),excludedMonths:[],valid:months.length>0});
  }
  const allowed=[],excluded=[];
  let valid=true, target=allowed;
  for (const raw of text.split(/[、,;；]/)) {
    let token=raw.trim();
    if (/^(?:排除|不含|除)/.test(token)) {
      target=excluded;
      token=token.replace(/^(?:排除|不含|除)\s*[:：]?\s*/, '').replace(/外$/, '');
    }
    if (/^(?:全年皆可|全年|不限)$/.test(token)) continue;
    const match=token.match(/^-?(\d{1,2})\s*(?:月?\s*[至到~～—–-]\s*(\d{1,2})\s*)?月$/);
    if (!match) { valid=false; continue; }
    const first=Number(match[1]), last=Number(match[2]??match[1]);
    if (first<1||first>12||last<1||last>12) { valid=false; continue; }
    for(let n=first;;n=n%12+1) { target.push(n); if(n===last) break; }
  }
  return Object.freeze({declared:true,allowedMonths:poolAdmUnique(allowed),excludedMonths:poolAdmUnique(excluded),valid});
}
function poolAdmPeriods(value,{legacy=false}={}){
  const text=poolAdmText(value);
  const map=xsmYamlLexicon.enums.period.read;
  if(!text||/^(?:无|昼夜皆可|昼夜不息)$/.test(text))return Object.freeze({declared:Boolean(text),allowedPeriods:[],valid:true});
  if(legacy&&!Array.isArray(value)){
    if(/^(?:不限|全地貌|全大陆|大陆任意|全年|全年皆可|无限制)$/.test(text)||/昼夜皆可|昼夜不息|无关何时/.test(text))
      return Object.freeze({declared:true,allowedPeriods:[],valid:true});
    const periods=poolAdmUnique(Object.entries(FLORA_MATERIAL_PERIOD_ALIASES).filter(([label])=>text.includes(label)).map(([,id])=>id));
    return Object.freeze({declared:true,allowedPeriods:periods.includes('all')?[]:periods,valid:periods.length>0});
  }
  const tokens=poolAdmList(text);
  const matches=tokens.map(raw=>{
    const token=raw.replace(/^(?:仅限|仅在|只在|仅|在)/,'').replace(/(?:时段|期间)$/,'');
    if (poolAdmOwn(map,token)) return map[token] ?? ['all'];
    return Object.values(map).flat().includes(token) ? [token] : [];
  });
  const allowed=poolAdmUnique(matches.flat());
  return Object.freeze({declared:true,allowedPeriods:allowed.includes('all')?[]:allowed,valid:matches.length>0&&matches.every(row=>row.length>0)});
}
function poolAdmParseSky(value){
  const text=poolAdmText(value);if(!text||text==='无')return Object.freeze([]);
  return Object.freeze(text.split(/\s*\+\s*/).map(group=>Object.freeze(group.split(/\s*\/\s*/).map(raw=>{let s=poolAdmText(raw),not=false;if(/^(?:排除|不含|无)/.test(s)){not=true;s=s.replace(/^(?:排除|不含|无)/,'').trim();}return Object.freeze({kind:/仅限夜间|夜晚/.test(s)?'period':'weather',value:s.replace(/^仅限夜间$/,'night'),not});}))).filter(g=>g.length));
}
function poolAdmMatchSky(groups,ctx={}){
  const {base,periodId,localNames=[]}=ctx;
  const kind=typeof base==='string'?base:base?.kind;
  const type=kind?.startsWith('storm:')?kind.slice(6):base?.icon;
  const storm=kind==='storm'||Boolean(kind?.startsWith('storm:'));
  const rain=['rain','rain_light'].includes(kind)||storm&&['rain','thunder','typhoon'].includes(type);
  const snow=kind==='snow'||storm&&type==='snow';
  const sand=['sand','sandstorm','sand_heat'].includes(kind)||['sand','sandstorm','sand_heat'].includes(type);
  const predicates={晴朗:kind==='clear',晴:kind==='clear',晴天:kind==='clear',晴空:kind==='clear',晴夜:kind==='clear'&&periodId==='night',多云:kind==='cloudy',云:kind==='cloudy',阴:kind==='cloudy',雨:rain,降雨:rain,降水:rain,雨雪:rain||snow,小雨:kind==='rain_light',雪:snow,降雪:snow,雾:['mist','fog'].includes(kind),浓雾:['mist','fog'].includes(kind),起风:kind==='wind',风:kind==='wind',大风:kind==='wind',强风:kind==='wind'||storm&&type==='wind',风暴:storm,暴风:storm,暴雨:storm&&type==='rain',暴雪:storm&&type==='snow',雷暴:storm&&type==='thunder',沙暴:storm&&sand,沙尘暴:storm&&sand,风沙:sand,扬沙:sand,雨后初晴:Boolean(ctx.justCleared??base?.justCleared)};
  return (groups||[]).every(group=>group.some(({kind:atomKind,value,not})=>{
    if(atomKind==='period') return Boolean(periodId) && (not?periodId!=='night':periodId==='night');
    if(poolAdmOwn(predicates,value)) return not?!predicates[value]:predicates[value];
    return !not&&Boolean(value)&& (localNames.includes(value)||base?.label===value||kind===value);
  }));
}
function poolAdmResourceWeight(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : undefined;
  const text = poolAdmText(value).split(/\s*#/u, 1)[0].trim();
  if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return undefined;
  const weight = Number(text);
  return Number.isFinite(weight) ? weight : undefined;
}
function poolAdmField(entry,key){return entry?.fields?.[key]??entry?.rule?.[key]??entry?.[key];}
function poolAdmGuaranteedMode(value){
  const text=poolAdmText(value);
  if(!text)return null;
  if(/^(?:条件必现|固定显现|达成必现)$/u.test(text))return Object.freeze({guaranteed:true,uniqueWindowFloors:0});
  if(/^(?:条件必现|固定显现|达成必现)\s*[·•_\-－—]\s*百楼唯一$/u.test(text))return Object.freeze({guaranteed:true,uniqueWindowFloors:120});
  return null;
}
// Roads often yield only a civilization tag. A real on-site biome always wins over regional hints.
const poolAdmCivilization = new Set(['town', 'sanctum', 'city']);
function poolAdmSiteBiomeIds(site = {}) {
  const ids = new Set();
  if (!site) return ids;
  for (const list of [site.biomes, site.siteTags, site.tags, site.ecology?.biomes]) {
    if (Array.isArray(list)) for (const item of list) {
      const id = biomeLexResolve(item);
      if (id) ids.add(id);
    }
  }
  for (const text of [site.raw, site.safetyRaw, site.landmark?.name]) {
    if (text) for (const id of biomeLexScan(String(text))) ids.add(id);
  }
  if (![...ids].some(id => !poolAdmCivilization.has(id))) {
    const subTags = SUBREGION_BY_ID[site.subRegionId]?.tags || [];
    const regionTags = REGION_BY_ID[site.regionId]?.tags || [];
    for (const tag of [...subTags, ...regionTags]) {
      const id = biomeLexResolve(tag);
      if (id && !poolAdmCivilization.has(id)) ids.add(id);
    }
  }
  return ids;
}

function poolAdmBadge(channel,reason,scheduleKind,uniqueWindowFloors=0){return reason==='explicit_codex_only'||reason==='missing_pool_contract'||channel==='codex_only'?'仅图鉴 · 不随机刷新':channel==='companion'?'伴生日常轨':channel==='impact_only'?'按需唤醒 · 天象伴生':channel==='plant_pool'?'野外随机显现':scheduleKind==='guaranteed_scene'?(uniqueWindowFloors>0?'条件显现 · 百楼唯一':'条件显现'):channel==='fixed_cycle'?'周期显现':channel==='phenology_pool'?'现象调度':channel==='weather_pool'?'天象调度':'可随机刷新';}
function poolAdmResolve(entry,domainSpec={}){
  const name=poolAdmText(entry?.name), domain=domainSpec.id||entry?.domain;
  const plant=domain==='plant'||entry?.subkind==='plant';
  const hasContent=Boolean(name&&(entry?.body||entry?.summary||entry?.content||entry?.fields));
  if(!hasContent)return Object.freeze({wikiEligible:false,poolEligible:false,channel:'codex_only',badgeText:'非内容档案',reason:'invalid_record',scheduleKind:'none'});
  if(entry?.disabled)return Object.freeze({wikiEligible:true,poolEligible:false,channel:'codex_only',badgeText:'原书已停用',reason:'disabled',scheduleKind:'none'});
  const explicit=[poolAdmField(entry,'刷新模式'),poolAdmField(entry,'入池策略'),poolAdmField(entry,'调度模式'),poolAdmField(entry,'生态定位')].find(v=>poolAdmText(v));
  const ex=poolAdmText(explicit);
  const guaranteedMode=poolAdmGuaranteedMode(ex);
  let channel=null,reason='admitted',scheduleKind='random',uniqueWindowFloors=0;
  if(/^(仅图鉴|不入池|不刷新|静态|剧情唯一)$/.test(ex)){channel='codex_only';reason='explicit_codex_only';scheduleKind='none';}
  else if(/^(按需唤醒|伴生唤醒)$/.test(ex)){channel='impact_only';reason='domain_on_demand';scheduleKind='none';}
  else if(plant && /^(环境底色|基础底色)$/.test(ex)){channel='ambient_base';scheduleKind='ambient';}
  else if(ex&&domain==='creature'&&!plant&&/魔宠|使魔|伴生/.test(ex)){channel='companion';}
  else if(guaranteedMode&&(domain==='weather'||domain==='phenology')){
    if(entry?.geoScope?.declared&&!entry.geoScope.unrestricted&&!entry.geoScope.wholeRegionIds?.length&&!entry.geoScope.subRegionIds?.length&&!entry.geoScope.places?.length){
      channel='codex_only';reason='empty_geo_scope';scheduleKind='none';
    }else {
      channel=domain==='weather'?'weather_pool':'phenology_pool';
      reason='guaranteed_scene';
      scheduleKind='guaranteed_scene';
      uniqueWindowFloors=guaranteedMode.uniqueWindowFloors;
    }
  }
  else if(/^(周期固定|星历固定)$/.test(ex)&&domain==='weather'&&entry.rule?.pool?.channel==='global_fixed'){channel='weather_pool';reason='fixed_cycle';scheduleKind='fixed_cycle';}
  else if(ex){channel='codex_only';reason='unsupported_channel';scheduleKind='none';}
  else if(!plant&&(domain==='material'||domainSpec.defaultChannel==='impact_only')){channel='impact_only';reason='domain_on_demand';scheduleKind='none';}
  else if(entry?.geoScope?.declared&&!entry.geoScope.unrestricted&&!entry.geoScope.wholeRegionIds?.length&&!entry.geoScope.subRegionIds?.length&&!entry.geoScope.places?.length&&entry.rule?.pool?.channel!=='global_fixed'){channel='codex_only';reason='empty_geo_scope';scheduleKind='none';}
  else if(entry?.rule?.pool?.randomEligible===false||typeof domainSpec.hasPoolPrerequisites==='function'&&!domainSpec.hasPoolPrerequisites(entry)){channel='codex_only';reason='missing_pool_contract';scheduleKind='none';}
  else if(domain==='weather'&&entry?.rule?.pool?.channel==='global_fixed'){channel='weather_pool';reason='fixed_cycle';scheduleKind='fixed_cycle';}
  else if(plant)channel='plant_pool';
  else if(domain==='creature'&&/魔宠|使魔|伴生/.test(String(poolAdmField(entry,'生物分类')||entry.classification||''))){channel='companion';}
  else channel=domainSpec.classifyChannel?domainSpec.classifyChannel(entry):domain==='weather'?'weather_pool':domain==='phenology'?'phenology_pool':domain==='creature'?'wild_encounter':domainSpec.defaultChannel||'wild_encounter';
  const poolEligible=!['codex_only','impact_only'].includes(channel);
  return Object.freeze({
    wikiEligible:channel!=='ambient_base',
    poolEligible,
    channel,
    badgeText:channel==='ambient_base'?'环境底色':poolAdmBadge(channel,reason,scheduleKind,uniqueWindowFloors),
    reason,
    scheduleKind,
    ...(uniqueWindowFloors>0?{uniqueWindowFloors}:{})
  });
}
module.exports={poolAdmSiteBiomeIds,poolAdmResourceWeight,poolAdmGuaranteedMode,poolAdmResolve,poolAdmParseGeo,poolAdmMatchGeo,poolAdmMonths,poolAdmPeriods,poolAdmParseSky,poolAdmMatchSky};
