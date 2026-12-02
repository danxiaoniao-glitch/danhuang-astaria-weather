const { readAstariaRuleBlock, mergeAstariaRules } = require('./weatherRuleEngine');
const { stripWorkshopMeta, readLoreDossier, parseRegionIds, parseSubRegionIds, parseMonths } = require('./loreScanner');
const { REGIONS, SUBREGION_BY_ID } = require('./regions');
const { phenologyShelterBase } = require('./envKernel');
const PHENO_SEVERITIES = [ ['极轻度','trace',1.25],['轻度','light',1],['中度','moderate',0.75],['剧烈','severe',0.45],['极端剧烈','extreme',0.08] ];
const PHENO_DRIVERS = { 炽暖:'heat',严寒:'cold',旱燥:'drought',魔力:'mana',失衡:'imbalance',生态失衡:'imbalance' };
const PHENO_SLOT_IDS = ['heat','cold','drought','mana','imbalance'];
const PHENO_VALENCE_LABELS = { good:'良性', neutral:'中性', bad:'恶性' };

function phenoPositiveWeight(raw) {
  const value = typeof raw === 'string' ? Number(raw) : raw;
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function phenoGeography(macro, subs, legacy) {
  const exclusions = [];
  const positive = s => s.replace(/除([^，,；;）)]+?)(?:以外|之外|外)/g, (_,clause) => {exclusions.push(clause); return '';});
  const normalize=text=>String(text||'').replace(/[峽灣風島濱嶺鎮島嶼臺]/g,ch=>({'峽':'峡','灣':'湾','風':'风','島':'岛','濱':'滨','嶺':'岭','鎮':'镇','嶼':'屿','臺':'台'}[ch]||ch));
  const area = normalize(positive(macro || legacy)), local = normalize(positive(subs));
  const regionIds = text => [...new Set(text.split(/[、，,；;]/).flatMap(part => {
    const exact = REGIONS.find(r => [r.name,r.shortName,r.id].includes(part.trim()));
    return exact ? [exact.id] : parseRegionIds(part,false,false);
  }))];
  const subIds = text => Object.values(SUBREGION_BY_ID).filter(s=>[s.name,...(s.keywords||[])].some(name=>normalize(text).includes(normalize(name)))||text.includes(s.id)).map(s=>s.id);
  const excludedRegions = [], excludedSubRegions = [];
  for (const clause of exclusions) {
    // Remove exact subregion names before matching macros: excluding one port does not exclude its country.
    let rest = clause;
    for (const id of subIds(clause)) { excludedSubRegions.push(id); rest = rest.replaceAll(SUBREGION_BY_ID[id].name,'').replaceAll(id,''); }
    if (rest.includes('高空浮岛')) { excludedRegions.push('vania_peaks'); rest = rest.replaceAll('高空浮岛',''); }
    if (rest.includes('远洋')) { excludedSubRegions.push('solentis_roaring','solentis_shattered'); rest = rest.replaceAll('远洋',''); }
    excludedRegions.push(...regionIds(rest));
  }
  if (!macro && !subs) {
    const regions = parseRegionIds(area,false,false);
    const siteTags = Object.entries({海岸:'coast',森林:'forest',高寒:'cold',荒漠:'desert',沼泽:'swamp',火山:'volcanic',城镇:'citySquare'})
      .filter(([k])=>area.includes(k)).map(([,t])=>t);
    return {regions,subRegions:parseSubRegionIds('',area,regions)||[],siteTags,excludedRegions,excludedSubRegions};
  }
  const regions=/^无/.test(area)?[]:regionIds(area);
  const subRegions=subIds(local);
  const broadRegions=regions.filter(regionId=>!Object.values(SUBREGION_BY_ID).some(sub=>sub.regionId===regionId&&subRegions.includes(sub.id)));
  return { geoMode:'union', wholeRegion:!subs || local.includes('适用大区全境'), wholeRegionIds:[...new Set([...broadRegions,...(local.includes('适用大区全境')?regions:[])])],
    regions, subRegions, excludedRegions, excludedSubRegions };
}

function phenoTime(text) {
  const annual = /^全年/.test(text);
  const clauses = text.split(/[，,；;（）()]/);
  const excludedMonths = clauses.filter(c=>/除外|不发|禁发/.test(c)).flatMap(c=>parseMonths(c.replace(/全年/g,''))||[]);
  const preferredMonths = annual ? clauses.filter(c=>/尤以/.test(c)).flatMap(c=>parseMonths(c)||[]) : [];
  const months = !annual && /\d/.test(text) ? parseMonths(text)||[] : [];
  const seasons = annual || months.length ? [] : ['春','夏','秋','冬'].flatMap((s,i)=>text.includes(s)?[i]:[]);
  return {months,seasons,excludedMonths,preferredMonths,nightOnly:/之夜(?!后)|夜晚/.test(text),
    excludeWeatherKinds:/无雨雪/.test(text)?['rain_light','rain','storm','snow']:/无雪/.test(text)?['snow']:[]};
}

const PHENO_V2_STAGE_RANGES = Object.freeze({ 低谷:[0,35], 低平:[0,45], 消退:[0,55], 未盛:[0,65], 初显:[45,65], 渐盛:[65,88], 渐浓:[45,88] });
function phenoExplicitRange(note, severity) {
  const text = String(note || '');
  if (/不限/.test(text)) return { stage:'custom', min:null, max:null };
  const exact = /(?:区间|范围)?\s*[（(]?\s*(\d+(?:\.\d+)?)\s*(?:至|到|[-~～])\s*(\d+(?:\.\d+)?)\s*[）)]?/.exec(text);
  if (exact) return { stage:'custom', min:Number(exact[1]), max:Number(exact[2]) };
  for (const [label, range] of Object.entries(PHENO_V2_STAGE_RANGES)) if (text.includes(label))
    return { stage:label === '渐浓' ? 'mid' : label === '渐盛' ? 'high' : 'custom', min:range[0], max:range[1] };
  if (/爆发/.test(text)) return { stage:'high', min:severity === 'extreme' ? 98 : 82, max:156 };
  return null;
}
function phenoSlotGates(timing = '', trend, fallback, severity = 'moderate') {
  const stage = /高|积压爆发/.test(timing)?'high':/中|趋势渐浓/.test(timing)?'mid':'low';
  if (!trend) {
    const drivers = Object.entries(PHENO_DRIVERS).filter(([label])=>timing.includes(label)).map(([,slot])=>slot);
    return [...new Set(drivers.length?drivers:[fallback])].map(slot=>({slot,stage}));
  }
  const parts = trend.split(/\s*[/／]\s*(?=副趋势)/).map(part=>{
    const match = /^(?:(?:主|副)趋势\s*[:：]\s*)?([^（(]+?)(?:\s*[（(]([^）)]*)[）)])?$/.exec(part.trim());
    const head = match?.[1].trim();
    return {slot:head==='平稳'?'stable':PHENO_DRIVERS[head], note:match?.[2]||''};
  });
  return parts.flatMap(({slot,note},i)=>{
    if (slot==='stable') return PHENO_SLOT_IDS.filter(k=>!parts.some(p=>p.slot===k)).map(k=>({slot:k,stage:'stable',min:0,max:k==='imbalance'?38:55}));
    if (!slot) return [{slot:'unknown',stage:'unknown'}];
    const explicitRange = phenoExplicitRange(note, severity);
    if (explicitRange) return [{slot, ...explicitRange}];
    if (i && /温和/.test(note)) return [{slot,stage:'gentle',min:25,max:65}];
    if (i) return [{slot,stage:'secondary',min:stage==='high'?55:45}];
    return [{slot,stage,...(timing.includes('低平稳定')?{min:0,max:45}:{})}];
  });
}

// mergeAstariaRules keeps array references; keep the authored rule independent of runtime edits.
function phenoCopyExplicitRule(value) {
  if (Array.isArray(value)) return value.map(phenoCopyExplicitRule);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, phenoCopyExplicitRule(item)]));
}

function phenoConditions(text, time) {
  const source = String(text || '').trim();
  const clauses = source.split(/[，,；;]/).map(value=>value.trim()).filter(Boolean);
  const excluded = clauses.filter(clause=>/排除|不含|除外/.test(clause));
  const excludeWeatherNames=excluded.flatMap(clause=>clause.replace(/排除|不含|除外/g,'').split(/[、/]/).map(value=>value.trim())).filter(value=>/雨|雪|雾|风/.test(value));
  const excludeWeatherKinds=[...(time.excludeWeatherKinds||[])];
  if(excludeWeatherNames.includes('太阳雨')) for(const kind of ['rain_light']) if(!excludeWeatherKinds.includes(kind)) excludeWeatherKinds.push(kind);
  const nightOnly=/仅限夜|夜间|夜晚/.test(source);
  const minCalmRegions=Number((source.match(/(?:至少|不少于)\s*(\d+)\s*个?大区/)||[])[1])||undefined;
  return { conditions:{requireRainOrSunshower:/雨|太阳雨|降水/.test(source),excludeWeatherNames,excludeWeatherKinds,nightOnly,minCalmRegions},
    requireRainOrSunshower:/雨|太阳雨|降水/.test(source),excludeWeatherKinds,excludeWeatherNames,nightOnly,minCalmRegions };
}
function phenoParseCrossTickEffects(text) {
  const source=String(text||'');const rules=[
    [/大幅(?:回落|消减|下降|消退|平息|缓解)/,-35], [/(?:小幅|温和|略微)?(?:回落|消减|下降|消退|缓和)/,-18],
    [/大幅(?:抬升|回升|攀升|激增|加剧|高涨)/,28], [/(?:小幅|温和|略微)?(?:抬升|回升|攀升|上浮)/,14]
  ];const match=rules.find(([regex])=>regex.test(source));if(!match)return [];
  const axisMatch=/(炽暖|严寒|旱燥|魔力|失衡|生态失衡|热|寒|干旱|水汽|温度|魔力)/.exec(source);
  const axis=({炽暖:'heat',热:'heat',严寒:'cold',寒:'cold',旱燥:'drought',干旱:'drought',水汽:'moisture',温度:'temperature',魔力:'mana',失衡:'imbalance',生态失衡:'imbalance'})[axisMatch?.[1]]||'imbalance';
  return [{axis:`slot.${axis}`,offset:match[1],duration:8}];
}
function parsePhenomenaEntries(source) {
  const rows = source?.entries && typeof source.entries !== 'function' ? source.entries : source;
  return Object.values(rows || {}).flatMap(raw=>{
    const name = /(?:\[DLC\])?\[现象\]\[([^\]]+)\]/.exec(raw?.comment || raw?.name)?.[1];
    if (!name || raw.constant === true || raw.strategy?.type === 'constant' || /总览|参数说明/.test(name)) return [];
    const body = stripWorkshopMeta(raw.content);
    const dossier = readLoreDossier(body, 'phenology', name);
    const field = (...keys) => keys.map(k => dossier.fields[k]).find(Boolean) || '';
    const nature = field('现象分类','现象性质'), severity = field('现象烈度').replace('极度剧烈','极端剧烈');
    const time = phenoTime(field('时令倾向','时令','季节'));
    const conditions = phenoConditions(field('出现条件'), time);
    const volume = field('现象归卷') || undefined;
    const aftermath = field('跨槽改写') || undefined;
    const crossTickEffects=phenoParseCrossTickEffects(aftermath);
    const valence = ({良性:'good',好:'good',恶性:'bad',坏:'bad'})[nature] || 'neutral';
    const explicitRule = readAstariaRuleBlock(raw.content,'phenology-rules') || {};
    const rule = mergeAstariaRules({ ...phenoGeography(field('适用大区'),field('适用子区'),field('常见地带','显现地带')), ...time, valence,
      slotGates:phenoSlotGates(field('显现时机'),field('关联趋势'),valence==='bad'?'imbalance':['heat','heat','drought','cold'][time.seasons[0]]||'mana', PHENO_SEVERITIES.find(s=>s[0]===severity)?.[1]||'moderate'),
      ...conditions, volume, aftermath, crossTickEffects,
      allowSanctuary:explicitRule.allowSanctuary===true || explicitRule.effects?.globalScope==='always',
      severity:PHENO_SEVERITIES.find(s=>s[0]===severity)?.[1] || 'moderate' }, phenoCopyExplicitRule(explicitRule));
    const weight = phenoPositiveWeight(rule.weight) ?? phenoPositiveWeight(raw.weight) ?? phenoPositiveWeight(field('稀有权重'));
    if (weight !== undefined) rule.weight = weight;
    else delete rule.weight;
    return [{ id:'phenology:'+name,name,category:nature,categoryLabel:PHENO_VALENCE_LABELS[rule.valence] || '中性',
      severityLabel:(PHENO_SEVERITIES.find(s=>s[1]===rule.severity)||PHENO_SEVERITIES[2])[0],summary:field('景象'),
      hook:field('叙事钩子','旅途钩子'),conditions,volume,aftermath,crossTickEffects,travelerNote:dossier.travelerNote || field('旅人手记'),travelerNoteLabel:dossier.travelerNoteLabel || (field('旅人手记') ? '旅人手记' : ''),body,rule,explicitRule,disabled:raw.disable===true||raw.enabled===false }];
  });
}

function formatPhenomenonCue(entry) {
  return [`【现象】${entry.name}（${entry.categoryLabel}·${entry.severityLabel}）`,
    entry.summary && `景象: ${entry.summary}`, entry.hook && `叙事钩子: ${entry.hook}`].filter(Boolean).join('\n');
}

function phenoGoodSite(site, imbalance) {
  const { view, location, tags } = site;
  const weather = typeof view.weather === 'string' ? view.weather : view.weather?.kind;
  if (view.hasDisaster || weather === 'disaster' || weather === 'storm' || view.axes.intensity >= 65 || !(imbalance <= 72)) return false;
  // Low shelter is normal outdoors. Allow modest weather loss, not a generally unsafe site.
  const shelter = location.isOutdoor === true ? phenologyShelterBase(location, tags) : null;
  const minSafety = shelter === 40 || shelter === 48 ? shelter - 10 : 58;
  return view.axes.safety >= minSafety;
}

function evaluatePhenomenaRule(entry,site,slots) {
  const r=entry.rule, sev=PHENO_SEVERITIES.find(x=>x[1]===r.severity)||PHENO_SEVERITIES[2];
  const value=k=>Number(slots[k]?.value??slots[k]??0), safety=site.view.axes.safety;
  const compatible=(items,v)=>!items?.length||items.includes(v);
  const {regionId,subRegionId} = site.location;
  const place = r.geoMode==='union' ? (r.wholeRegion && r.regions.includes(regionId) || r.wholeRegionIds?.includes(regionId) || r.subRegions.includes(subRegionId))
    : compatible(r.regions,regionId)&&compatible(r.subRegions,subRegionId);
  const geography = place && !r.excludedRegions?.includes(regionId) && !r.excludedSubRegions?.includes(subRegionId)
    && (!r.siteTags?.length||r.siteTags.some(t=>site.tags.has(t)));
  const month = site.view.time.month;
  const weatherKind = typeof site.view.weather === 'string' ? site.view.weather : site.view.weather?.kind;
  const signals = site.signals || {};
  const weatherNames = Array.isArray(signals.weatherNames) ? signals.weatherNames : [];
  const calmRegions = Number(signals.calmRegions ?? 0);
  const conditions=r.conditions||r;
  const temporal=compatible(r.seasons,site.season)&&compatible(r.months,month)&&!r.excludedMonths?.includes(month)
    && (!(conditions.nightOnly||r.nightOnly) || site.view.time.periodId==='night') && !conditions.excludeWeatherKinds?.includes(weatherKind)
    && (!(conditions.requireRainOrSunshower||r.requireRainOrSunshower) || ['rain','rain_light'].includes(weatherKind))
    && (!conditions.excludeWeatherNames?.length || Array.isArray(signals.weatherNames) && !conditions.excludeWeatherNames.some(name=>weatherNames.includes(name)))
    && (!conditions.minCalmRegions || (signals.calmRegions != null && calmRegions >= conditions.minCalmRegions));
  const nature=r.valence==='good'?phenoGoodSite(site,value('imbalance')):r.valence==='bad'?safety<=62||value('imbalance')>=55:true;
  const requirements=r.slotGates.map(g=>{
    // Legacy studio 初显/低 stays [45,65); the world's explicit 低平稳定 supplies its own low band.
    const stage=g.stage;
    const range={low:[45,65],mid:[65,88],high:[88,Infinity]}[stage];
    const unbounded=stage==='custom'&&g.min==null&&g.max==null;
    const min=g.min??range?.[0]??(unbounded?0:Infinity),max=g.max??range?.[1]??Infinity,v=value(g.slot);
    const legacyHigh=stage==='high'&&g.min==null&&g.max==null&&!!slots[g.slot]?.released;
    const met=unbounded||v>=min&&v<max||legacyHigh;
    return {slot:g.slot,min,max,value:v,met,ratio:met?1:v>=max?(v?max/v:0):min?Math.min(1,v/min):0}; });
  const siteMatches=geography&&temporal&&nature;
  return {...entry, requirements,siteMatches,active:!entry.disabled&&siteMatches&&requirements.every(x=>x.met),baseWeight:(phenoPositiveWeight(r.weight) ?? phenoPositiveWeight(entry.weight) ?? sev[2])*(r.preferredMonths?.includes(month)?1.5:1),cue:formatPhenomenonCue(entry),worldTags:['phenomena:'+r.valence]};
}
module.exports={parsePhenomenaEntries,evaluatePhenomenaRule,formatPhenomenonCue,phenoParseCrossTickEffects,PHENO_SEVERITIES,PHENO_V2_STAGE_RANGES};
