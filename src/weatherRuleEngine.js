// Restricted data grammar: JSON, indentation maps/lists, and inline YAML-style collections.
// No code evaluation, references, tags, or object prototype keys.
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
function ruleDataAtom(text) {
  const s=text.trim();
  if(s.startsWith('[')&&s.endsWith(']')) return s==='[]'?[]:ruleDataSplit(s.slice(1,-1),',').map(ruleDataAtom);
  if(s.startsWith('{')&&s.endsWith('}')) return s==='{}'?{}:Object.fromEntries(ruleDataSplit(s.slice(1,-1),',').map(line=>{
    const [k,...v]=ruleDataSplit(line,':'); if(!v.length) throw Error('Missing value');
    return [ruleDataKey(k.trim().replace(/^["']|["']$/g,'')),ruleDataAtom(v.join(':'))]; }));
  if(s.startsWith('"')) return JSON.parse(s);
  if(s.startsWith("'")&&s.endsWith("'")) return s.slice(1,-1);
  if(/^(true|false|null|-?\d+(\.\d+)?)$/.test(s)) return JSON.parse(s);
  return s;
}
function readAstariaRuleBlock(content, protocol) {
  const body=String(content||'').match(new RegExp('<%#\\s*astaria-'+protocol+':v1\\s+([\\s\\S]*?)%>'))?.[1]?.trim();
  if(!body || body.length>65536) return {};
  try {
    if(body.startsWith('{')) return JSON.parse(body,(key,value)=>{if(key)ruleDataKey(key);return value;});
    const lines=body.split(/\r?\n/).filter(l=>l.trim()&&!l.trimStart().startsWith('#')).map(l=>[l.length-l.trimStart().length,l.trim()]);
    let i=0;
    function parse(indent) {
      if(indent>48) throw Error('Too deeply nested');
      const list=lines[i][1].startsWith('- '), result=list?[]:{};
      while(i<lines.length&&lines[i][0]===indent) {
        const line=lines[i++][1];
        if(list) { if(!line.startsWith('- '))throw Error('Invalid list');result.push(ruleDataAtom(line.slice(2))); }
        else { const n=line.indexOf(':');if(n<=0)throw Error('Invalid map'); const k=ruleDataKey(line.slice(0,n).trim()),v=line.slice(n+1).trim();result[k]=v?ruleDataAtom(v):i<lines.length&&lines[i][0]>indent?parse(lines[i][0]):{}; }
      }
      return result;
    }
    const out=parse(lines[0][0]); return i===lines.length?out:{};
  } catch { return {}; }
}
function mergeAstariaRules(...layers) {
  const out={};
  for(const layer of layers) for(const [key,value] of Object.entries(layer||{})) {
    ruleDataKey(key); out[key]=value&&typeof value==='object'&&!Array.isArray(value)?mergeAstariaRules(out[key],value):value;
  }
  return out;
}
function normalizeWeatherRule(r={}) {
  const paths={regions:['geo','regionIds'],subRegions:['geo','subRegionIds'],microTags:['geo','requiredMicroTags'],months:['time','months'],periods:['time','periods'],allowedBaseKinds:['sky','allowedBaseKinds'],forbidEternalNight:['celestial','forbidEternalNight'],baseOverride:['effects','baseOverride']};
  const out=mergeAstariaRules(r); for(const [key,[group,id]] of Object.entries(paths)) if(Object.hasOwn(out,key)){ (out[group] ||= {})[id]=out[key]; delete out[key]; } return out;
}
function matchWeatherRule(rule, {region,dt,base,axes,cel,locInfo,white,dark,celsius}) {
  const {geo:g={},time:t={},sky:s={},celestial:c={}}=rule||{};
  const tag=x=>!!(locInfo?locInfo.microTags?.[x]:region.tags?.includes(x));
  const site=x=>region.tags?.includes(x)||tag(x);
  const gate=k=>String(k).split('.').reduce((v,p)=>v?.[p],cel);
  if(g.allowedRegions&&!g.allowedRegions.includes(region.id)||t.allowedPeriods&&!t.allowedPeriods.includes(dt.periodId))return false;
  if(g.requiredMicroTags?.some(x=>!tag(x))||g.requiredSiteTags?.some(x=>!site(x))||g.excludeLocationKeywords?.some(x=>locInfo?.raw?.includes(x)))return false;
  if(g.regionOrMicroTags&&!g.regionOrMicroTags.regionIds?.includes(region.id)&&!g.regionOrMicroTags.microTags?.some(tag))return false;
  if(g.locationInRegion?.[region.id]&&!locInfo?.raw?.includes(g.locationInRegion[region.id]))return false;
  if(t.regionMonthOverrides?.[region.id]&&!t.regionMonthOverrides[region.id].includes(dt.month))return false;
  const calendar=[t.weekdays&&t.weekdays.includes(dt.weekdayChar),t.festivals&&t.festivals.includes(dt.festival)].filter(x=>x!==undefined);
  if(calendar.length&&!(t.weekdayOrFestivalMode==='or'?calendar.some(Boolean):calendar.every(Boolean)))return false;
  if(c.forbidEternalNight&&cel.eternalNight||c.forbidWhiteNight&&white||c.requireDarkSky&&!dark||c.requireRingVisible&&(!cel.ringVisible||locInfo?.ringHidden))return false;
  if(c.allOfGates?.some(k=>!gate(k))||c.anyOfGates&&!c.anyOfGates.some(gate)) return false;
  if(s.allowedBaseKinds&&!s.allowedBaseKinds.includes(base.kind)||s.forbidBaseKinds?.includes(base.kind)||s.allowedClimates&&!s.allowedClimates.includes(region.climateType)||s.requireJustCleared&&!base.justCleared)return false;
  if(s.anyOfTriggers&&!s.anyOfTriggers.some(x=>({justCleared:base.justCleared,darkSky:dark,baseKinds:x.baseKinds?.includes(base.kind),climates:x.climates?.includes(region.climateType),baseAndTag:x.baseKinds?.includes(base.kind)&&(x.regionTags?x.regionTags.some(v=>region.tags?.includes(v)):x.siteTags?.some(site))})[x.type]))return false;
  const range=rule?.axes?.celsius;return !range||(celsius>=range[0]&&celsius<=range[1]);
}
module.exports={readAstariaRuleBlock,mergeAstariaRules,normalizeWeatherRule,matchWeatherRule};
