// Restricted data grammar: JSON, indentation maps/lists, and inline YAML-style collections.
// No code evaluation, references, tags, or object prototype keys.
const { poolAdmMatchSky } = require('./poolAdmission');
const { matchPeriodSet } = require('./rulePredicates');
const { compileCalendarSchedule, evaluateCalendarSchedule } = require('./calendar');

function ruleDataKey(key) {
  if (!key || ['__proto__','constructor','prototype'].includes(key)) throw Error('Invalid data key');
  return key;
}
function ruleDataSplit(text, delimiter) {
  let depth = 0, quote = '', start = 0;
  const out = [];
  for (let i=0;i<text.length;i++) {
    const c=text[i];
    if (quote) { if(c==='\\') i++; else if(c===quote) quote=''; continue; }
    if(c==='"'||c==="'") quote=c;
    else if(c==='['||c==='{') depth++;
    else if(c===']'||c==='}') depth--;
    else if(!depth && c===delimiter) { out.push(text.slice(start,i)); start=i+1; }
  }
  if(depth||quote) throw Error('Unbalanced data');
  return [...out,text.slice(start)];
}
function ruleDataAtom(text, key) {
  const s=text.trim();
  if(s.startsWith('[')&&s.endsWith(']')) return s==='[]'?[]:ruleDataSplit(s.slice(1,-1),',').map(item=>ruleDataAtom(item,key));
  if(s.startsWith('{')&&s.endsWith('}')) return s==='{}'?{}:Object.fromEntries(ruleDataSplit(s.slice(1,-1),',').map(line=>{
    const [k,...v]=ruleDataSplit(line,':'); if(!v.length) throw Error('Missing value');
    const field=ruleDataKey(k.trim().replace(/^["']|["']$/g,''));
    return [field,ruleDataAtom(v.join(':'),field)]; }));
  if(s.startsWith('"')) return JSON.parse(s);
  if(s.startsWith("'")&&s.endsWith("'")) return s.slice(1,-1);
  // Keep bare reference codes lexical; 002 is neither a number nor a valid JSON atom.
  if((key==='requiresEnabled'||key==='excludeWeatherNames'||key==='weatherGroups')&&/^\d+$/.test(s))return s;
  if(/^(true|false|null|-?\d+(\.\d+)?)$/.test(s)) return JSON.parse(s);
  return s;
}
function readAstariaRuleBlock(content, protocol, {strict=false}={}) {
  const body=String(content||'').match(new RegExp('<%#\\s*astaria-'+protocol+':v1\\s+([\\s\\S]*?)%>'))?.[1]?.trim();
  const invalid=()=>{if(strict)throw Error('Invalid legacy rule block');return {};};
  if(!body || body.length>65536) return invalid();
  try {
    if(body.startsWith('{')) return JSON.parse(body,(key,value)=>{if(key)ruleDataKey(key);if(strict&&typeof value==='number'&&!Number.isFinite(value))throw Error('Non-finite legacy value');return value;});
    const lines=body.split(/\r?\n/).filter(l=>l.trim()&&!l.trimStart().startsWith('#')).map(l=>[l.length-l.trimStart().length,l.trim()]);
    let i=0;
    function parse(indent, parentKey) {
      if(indent>48) throw Error('Too deeply nested');
      const list=lines[i][1]==='-'||lines[i][1].startsWith('- '), result=list?[]:{};
      while(i<lines.length&&lines[i][0]===indent) {
        const line=lines[i++][1];
        if(list) {
          if(line==='-') {
            if(i>=lines.length||lines[i][0]<=indent) throw Error('Invalid list');
            result.push(parse(lines[i][0],parentKey));
            continue;
          }
          if(!line.startsWith('- ')) throw Error('Invalid list');
          const restRaw=line.slice(2), rest=restRaw.trim();
          const kv=!rest.startsWith('[')&&!rest.startsWith('{')&&!rest.startsWith('"')&&!rest.startsWith("'")
            ? /^([^:\s]+)\s*:(?:[ \t]+(.*))?$/u.exec(rest) : null;
          if(kv) {
            const k=ruleDataKey(kv[1]), v=(kv[2]??'').trim(), item={}, keyCol=indent+2+(restRaw.length-restRaw.trimStart().length);
            item[k]=v?ruleDataAtom(v,k):i<lines.length&&lines[i][0]>keyCol?parse(lines[i][0],k):{};
            if(i<lines.length&&lines[i][0]>indent) {
              const tail=parse(lines[i][0]);
              if(Array.isArray(tail)) throw Error('Invalid map');
              for(const [tk,tv] of Object.entries(tail)) item[ruleDataKey(tk)]=tv;
            }
            result.push(item);
          } else result.push(ruleDataAtom(rest,parentKey));
        }
        else { const n=line.indexOf(':');if(n<=0)throw Error('Invalid map'); const k=ruleDataKey(line.slice(0,n).trim()),v=line.slice(n+1).trim();result[k]=v?ruleDataAtom(v,k):i<lines.length&&lines[i][0]>indent?parse(lines[i][0],k):{}; }
      }
      return result;
    }
    const out=parse(lines[0][0]); return i===lines.length&&(!strict||!Array.isArray(out))?out:invalid();
  } catch { return invalid(); }
}
function mergeAstariaRules(...layers) {
  const out={};
  for(const layer of layers) for(const [key,value] of Object.entries(layer||{})) {
    ruleDataKey(key); out[key]=value&&typeof value==='object'&&!Array.isArray(value)?mergeAstariaRules(out[key],value):value;
  }
  return out;
}
const WEATHER_EFFECT_SLOTS = Object.freeze(['heat','cold','drought','mana','imbalance']);
const WEATHER_EFFECT_AXES = Object.freeze(['temp','moist','magic']);
const WEATHER_EFFECT_AXIS_ALIASES = Object.freeze({ temperature:'temp', moisture:'moist', mana:'magic' });
const WEATHER_TIER_ALIASES = Object.freeze({
  L1:'L1', L2:'L2', L3:'L3', '剧烈天象':'L1', '自然天灾':'L2', '超常灾厄':'L3'
});
const WEATHER_PULSE_LEVELS = Object.freeze({ '微升':0.08, '中升':0.16, '强升':0.28, '微降':-0.08, '中降':-0.16, '强降':-0.28 });

function weatherFiniteNumber(value) {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
}
function normalizeWeatherEffects(effects={}) {
  if (!effects || typeof effects !== 'object' || Array.isArray(effects)) return {};
  const out = {};
  if (effects.disasterTier !== undefined) {
    const tierKey = String(effects.disasterTier).trim();
    const tier = Object.hasOwn(WEATHER_TIER_ALIASES, tierKey) ? WEATHER_TIER_ALIASES[tierKey] : undefined;
    if (tier) out.disasterTier = tier;
  }
  if (effects.suppressBaseOverride === true) out.suppressBaseOverride = true;
  if (effects.baseOverride && typeof effects.baseOverride === 'object' && !Array.isArray(effects.baseOverride)) out.baseOverride = mergeAstariaRules(effects.baseOverride);
  for (const key of ['globalScope','astroBannerNote','exemptClearOverride','replacesCelestialPulse']) if (effects[key] !== undefined) out[key] = effects[key];
  for (const group of ['axisDeltas','slotPulses']) {
    if (!effects[group] || typeof effects[group] !== 'object' || Array.isArray(effects[group])) continue;
    const allowed = group === 'slotPulses' ? WEATHER_EFFECT_SLOTS : WEATHER_EFFECT_AXES;
    const values = {};
    for (const [rawKey, rawValue] of Object.entries(effects[group])) {
      const key = group === 'axisDeltas' && Object.hasOwn(WEATHER_EFFECT_AXIS_ALIASES, rawKey) ? WEATHER_EFFECT_AXIS_ALIASES[rawKey] : rawKey;
      if (!allowed.includes(key)) continue;
      const value = weatherFiniteNumber(rawValue);
      if (value !== null) values[key] = value;
    }
    if (Object.keys(values).length) out[group] = values;
  }
  if (effects.safetyDelta !== undefined) {
    const value = weatherFiniteNumber(effects.safetyDelta);
    if (value !== null) out.safetyDelta = value;
  }
  return out;
}
function parseWeatherEffectFields(fields={}) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return {};
  const out = {};
  for (const [rawKey, rawValue] of Object.entries(fields)) {
    const key = String(rawKey).replace(/[：:]/g,'').trim();
    const value = String(rawValue ?? '').trim();
    if (key === '灾厄等级') { const tier = Object.hasOwn(WEATHER_TIER_ALIASES, value) ? WEATHER_TIER_ALIASES[value] : undefined; if (tier) out.disasterTier = tier; continue; }
    if (key === '安全度' || key === '安全') { const n = weatherFiniteNumber(value); if (n !== null) out.safetyDelta = n; continue; }
    if (key !== '环境推力') continue;
    const matches = value.match(/(炽暖|严寒|旱燥|魔力|失衡)\s*[·：:]\s*(微升|中升|强升|微降|中降|强降)/g) || [];
    for (const item of matches) {
      const [, label, level] = item.match(/(炽暖|严寒|旱燥|魔力|失衡)\s*[·：:]\s*(微升|中升|强升|微降|中降|强降)/);
      const slot = {炽暖:'heat',严寒:'cold',旱燥:'drought',魔力:'mana',失衡:'imbalance'}[label];
      (out.slotPulses ||= {})[slot] = WEATHER_PULSE_LEVELS[level];
    }
  }
  return normalizeWeatherEffects(out);
}
function normalizeWeatherRule(r={}, {naturalPaths}={}) {
  const paths={regions:['geo','regionIds'],subRegions:['geo','subRegionIds'],microTags:['geo','requiredMicroTags'],months:['time','months'],periods:['time','periods'],allowedBaseKinds:['sky','allowedBaseKinds'],requireJustCleared:['sky','requireJustCleared'],forbidEternalNight:['celestial','forbidEternalNight'],baseOverride:['effects','baseOverride']};
  const out=mergeAstariaRules(r); for(const [key,[group,id]] of Object.entries(paths)) if(Object.hasOwn(out,key)){ (out[group] ||= {})[id]=out[key]; delete out[key]; }
  if(naturalPaths)for(const [group,canonical,alias] of [['geo','regionIds','allowedRegions'],['time','periods','allowedPeriods']]){
    const keys=out[group];if(!keys)continue;
    const primary=naturalPaths.includes(`${group}.${canonical}`),secondary=naturalPaths.includes(`${group}.${alias}`);
    if(primary||secondary){const value=keys[primary?canonical:alias];keys[canonical]=keys[alias]=value?.length?value:null;}
  }
  if (out.time && (out.time.appearDateText || out.time.appearWeekdayText || out.time.appearClockText || out.time.appearTimeText)) {
    const parsedSchedule = compileCalendarSchedule({
      dateText: out.time.appearDateText,
      weekdayText: out.time.appearWeekdayText,
      clockText: out.time.appearClockText,
      legacyText: out.time.appearTimeText
    });
    if (parsedSchedule) out.time.appearTime = parsedSchedule;
  }
  if (out.effects) {
    const keepFalse=naturalPaths&&out.effects.suppressBaseOverride===false;
    out.effects = normalizeWeatherEffects(out.effects);
    if(keepFalse)out.effects.suppressBaseOverride=false;
  }
  return out;
}
// Remove conflicting fallback gates before overlaying the author's rule. Keep
// independently authored gates (e.g. legacy 分大区月份 under a W3 month list).
function weatherPrunePresetConstraints(preset, { geo, months, periods, tier }) {
  const fallback = mergeAstariaRules(preset);
  if (geo) delete fallback.geo;
  if (months) for (const key of ['months','allowedMonths','excludedMonths','monthsValid','regionMonthOverrides']) delete fallback.time?.[key];
  if (periods) for (const key of ['periods','allowedPeriods','periodsValid']) delete fallback.time?.[key];
  if (tier) delete fallback.tier;
  return fallback;
}
function weatherMergeDossierRule(base, dossier) {
  const rule = mergeAstariaRules(base);
  if (!dossier) return rule;
  const {monthSpec,periodSpec,skyGroups,requireJustCleared,axes,time:dossierTime} = dossier;
  if (monthSpec?.declared) delete rule.time?.regionMonthOverrides;
  if (periodSpec?.declared) delete rule.time?.allowedPeriods;
  if (skyGroups) {
    for (const key of ['allowedBaseKinds','forbidBaseKinds','anyOfTriggers']) delete rule.sky?.[key];
  }
  if (axes && rule.axes?.conditionalOverrides) {
    rule.axes.conditionalOverrides = rule.axes.conditionalOverrides.map(override => Object.fromEntries(
      Object.entries(override).filter(([key]) => !Object.hasOwn(axes,key))));
  }
  return mergeAstariaRules(rule, {
    time:{...(monthSpec?.declared?{months:monthSpec.allowedMonths,excludedMonths:monthSpec.excludedMonths,monthsValid:monthSpec.valid}:{}),
      ...(periodSpec?.declared?{periods:periodSpec.allowedPeriods,periodsValid:periodSpec.valid}:{}),
      ...(dossierTime?.appearDateText?{appearDateText:dossierTime.appearDateText}:{}),
      ...(dossierTime?.appearWeekdayText?{appearWeekdayText:dossierTime.appearWeekdayText}:{}),
      ...(dossierTime?.appearClockText?{appearClockText:dossierTime.appearClockText}:{}),
      ...(dossierTime?.appearTimeText?{appearTimeText:dossierTime.appearTimeText}:{})},
    ...(skyGroups||requireJustCleared===true?{sky:{...(skyGroups?{weatherCondition:'any',groups:skyGroups}:{}),
      ...(requireJustCleared===true?{requireJustCleared:true}:{})}}:{}), ...(axes?{axes}:{})
  });
}
function matchWeatherRule(rule, {region,dt,base,axes,cel,locInfo,white,dark,celsius,disjointGeo=false,timeProvisional=false}) {
  const {geo:g={},time:t={},sky:s={},celestial:c={}}=rule||{};
  const tag=x=>!!(locInfo?locInfo.microTags?.[x]:region.tags?.includes(x));
  const site=x=>region.tags?.includes(x)||tag(x);
  const gate=k=>String(k).split('.').reduce((v,p)=>v?.[p],cel);
  if(!disjointGeo&&g.allowedRegions&&!g.allowedRegions.includes(region.id)||!t.periods&&t.allowedPeriods&&!t.allowedPeriods.includes(dt.periodId))return false;
  if(t.monthsValid===false||t.periodsValid===false||t.excludedMonths?.includes(dt.month))return false;
  if(t.appearTime&&!evaluateCalendarSchedule(t.appearTime,{time:dt,timeProvisional}))return false;
  if(s.groups&&!poolAdmMatchSky(s.groups,{base,periodId:dt.periodId,dark}))return false;
  if(g.requiredMicroTags?.some(x=>!tag(x))||g.requiredSiteTags?.some(x=>!site(x))||g.excludeLocationKeywords?.some(x=>locInfo?.raw?.includes(x)))return false;
  if(!disjointGeo&&g.regionOrMicroTags&&!g.regionOrMicroTags.regionIds?.includes(region.id)&&!g.regionOrMicroTags.microTags?.some(tag))return false;
  if(!disjointGeo&&g.locationInRegion?.[region.id]&&!locInfo?.raw?.includes(g.locationInRegion[region.id]))return false;
  if(t.regionMonthOverrides?.[region.id]&&!t.regionMonthOverrides[region.id].includes(dt.month))return false;
  const calendar=[t.weekdays&&t.weekdays.includes(dt.weekdayChar),t.festivals&&t.festivals.includes(dt.festival)].filter(x=>x!==undefined);
  if(calendar.length&&!(t.weekdayOrFestivalMode==='or'?calendar.some(Boolean):calendar.every(Boolean)))return false;
  if(c.forbidEternalNight&&cel.eternalNight||c.forbidWhiteNight&&white||c.requireDarkSky&&!dark||c.requireRingVisible&&(!cel.ringVisible||locInfo?.ringHidden))return false;
  if(c.allOfGates?.some(k=>!gate(k))||c.anyOfGates&&!c.anyOfGates.some(gate)) return false;
  if(s.requireJustCleared===true&&base?.justCleared!==true)return false;
  if(s.allowedBaseKinds&&!s.allowedBaseKinds.includes(base.kind)||s.forbidBaseKinds?.includes(base.kind)||s.allowedClimates&&!s.allowedClimates.includes(region.climateType))return false;
  if(s.anyOfTriggers&&!s.anyOfTriggers.some(x=>({justCleared:base.justCleared,darkSky:dark,baseKinds:x.baseKinds?.includes(base.kind),climates:x.climates?.includes(region.climateType),baseAndTag:x.baseKinds?.includes(base.kind)&&(x.regionTags?x.regionTags.some(v=>region.tags?.includes(v)):x.siteTags?.some(site))})[x.type]))return false;
  const range=rule?.axes?.celsius;return !range||(celsius>=range[0]&&celsius<=range[1]);
}
module.exports={weatherPrunePresetConstraints,weatherMergeDossierRule,readAstariaRuleBlock,mergeAstariaRules,normalizeWeatherRule,normalizeWeatherEffects,parseWeatherEffectFields,matchWeatherRule};
