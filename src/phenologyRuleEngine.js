const { readAstariaRuleBlock, mergeAstariaRules } = require('./weatherRuleEngine');
const { stripWorkshopMeta, extractField, parseRegionIds, parseSubRegionIds, parseMonths } = require('./loreScanner');
const PHENO_SEVERITIES = [ ['极轻度','trace',0,32,1.25,'极轻·背景细节'],['轻度','light',12,50,1,'轻度·感官可察'],['中度','moderate',28,72,0.75,'中度·环境显象'],['剧烈','severe',52,92,0.45,'剧烈·干预计程'],['极度剧烈','extreme',75,100,0.22,'极度剧烈·水土异变'] ];
const PHENO_DRIVERS = { 炽暖:'heat',严寒:'cold',旱燥:'drought',魔力:'mana',失衡:'imbalance' };
function parsePhenomenaEntries(source) {
  return Object.values(source || {}).flatMap(raw=>{
    const name = /(?:\[DLC\])?\[现象\]\[([^\]]+)\]/.exec(raw.comment || raw.name)?.[1];
    if (!name) return [];
    const body=stripWorkshopMeta(raw.content), field=(...names)=>extractField(body,names);
    const area=field('常见地带','显现地带'),season=field('时令','季节'),timing=field('显现时机'),nature=field('现象性质');
    const seasons=['春','夏','秋','冬'].flatMap((s,i)=>season.includes(s)?[i]:[]);
    const drivers=Object.entries(PHENO_DRIVERS).filter(([k])=>timing.includes(k)).map(([,id])=>id);
    const stage=timing.includes('高')?'high':timing.includes('中')?'mid':'low';
    const regions=area?parseRegionIds(area,false,false):[];
    const rule=mergeAstariaRules({ regions, subRegions:parseSubRegionIds('',area,regions)||[],seasons, months:/\d/.test(season)?parseMonths(season):[],
      siteTags:Object.entries({海岸:'coast',森林:'forest',高寒:'cold',荒漠:'desert',沼泽:'swamp',火山:'volcanic',城镇:'citySquare'}).filter(([k])=>area.includes(k)).map(([,t])=>t),
      valence: nature==='好'?'good':nature==='坏'?'bad':'neutral',slotGates:(drivers.length?drivers:[nature==='坏'?'imbalance':['heat','heat','drought','cold'][seasons[0]]||'mana']).map(slot=>({slot,stage})),
      severity: PHENO_SEVERITIES.find(x=>x[0]===field('现象烈度'))?.[1] || 'moderate' },readAstariaRuleBlock(raw.content,'phenology-rules'));
    return [{ id:'phenology:'+name,name,category:nature,summary:field('景象'),body,rule,disabled:raw.disable===true||raw.enabled===false }];
  });
}
function evaluatePhenomenaRule(entry,site,slots) {
  const r=entry.rule, sev=PHENO_SEVERITIES.find(x=>x[1]===r.severity)||PHENO_SEVERITIES[2];
  const value=k=>Number(slots[k]?.value??slots[k]??0), safety=site.view.axes.safety, intensity=site.view.axes.intensity;
  const compatible=(items,v)=>!items?.length||items.includes(v);
  const geography=compatible(r.regions,site.location.regionId)&&compatible(r.subRegions,site.location.subRegionId)&&(!r.siteTags?.length||r.siteTags.some(t=>site.tags.has(t)));
  const temporal=compatible(r.seasons,site.season)&&compatible(r.months,site.view.time.month);
  const nature=r.valence==='good'?safety>=58&&value('imbalance')<=72&&!site.view.hasDisaster:r.valence==='bad'?safety<=62||value('imbalance')>=55:true;
  const requirements=r.slotGates.map(({slot,stage})=>{
    if(sev[1]==='extreme'&&stage==='low')stage='mid';const v=value(slot),[min,max]={low:[45,65],mid:[65,88],high:[88,Infinity]}[stage]||[Infinity,Infinity];
    return {slot,min,max,value:v,met:v>=min&&v<max||stage==='high'&&!!slots[slot]?.released,ratio:min?Math.min(1,v/min):0}; });
  const siteMatches=geography&&temporal&&nature&&intensity>=sev[2]&&intensity<=sev[3];
  return {...entry, requirements,siteMatches,active:!entry.disabled&&siteMatches&&requirements.every(x=>x.met),baseWeight:sev[4],cue:`[${sev[5]}]${entry.summary}`,worldTags:['phenomena:'+r.valence]};
}
module.exports={parsePhenomenaEntries,evaluatePhenomenaRule};
