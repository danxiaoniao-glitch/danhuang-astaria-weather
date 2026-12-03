const { readAstariaRuleBlock, mergeAstariaRules } = require('./weatherRuleEngine');
const { listDomainSignals, getDomainSignal, registerSignal, resolveSignalOptions, DOMAIN_SIGNAL_PRESETS, normalizeCustomRule, evaluateCustomDomainRule } = require('./domainSignals');
const { parseLoreEntries, stripWorkshopMeta, extractField } = require('./loreScanner');
const { parseCreatureEntries, evaluateCreature } = require('./creatures');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('./phenologyRuleEngine');
const { computeRawSubRegion, projectSiteSafety, normalizeEnvironmentView } = require('./envKernel');
const { readSite } = require('./phenology');
const { parseWorldTime, FESTIVALS } = require('./calendar');
const { REGIONS } = require('./regions');
const { getGeoRevision, effGeoMatchesScope } = require('./effectiveGeo');
const { computeWorldWeather, evaluateEntryRadar, matchEntryCondition, buildRegionSpecialPlan, buildLocalSurprisePlan,
  executeWeatherPlan, resolvePhenomenonBaseOverride, weatherFixedGlobalVisible } = require('./engine');
const { createWeatherAuthoringFacade, devWorldbookDefaults, savePhenomenonToWorldbook } = require('./devEditor');
const { rand01 } = require('./poolKernel');
const authoringDefaultSignals = ['axis.temperature','axis.moisture','axis.mana'];
function authoringManifestSpec(m) {
  const enabledSignals = Array.isArray(m.enabledSignals) ? [...new Set(m.enabledSignals.filter(id=>typeof id==='string'))] : [...authoringDefaultSignals];
  const dependencies = id => id.startsWith('slot.') || id.startsWith('upstream.phenomena') ? ['phenology']
    : id.startsWith('upstream.weather') ? ['weather'] : id.startsWith('upstream.creature') ? ['creature'] : getDomainSignal(id)?.dependsOnDomains || [];
  const dependsOnDomains = [...new Set(Array.isArray(m.dependsOnDomains) ? m.dependsOnDomains.filter(id=>typeof id==='string').map(id=>id==='phenomena'?'phenology':id)
    : enabledSignals.flatMap(dependencies))];
  const { layout, ...rest } = m;
  return { ...rest, enabledSignals, dependsOnDomains, ...(layout && typeof layout==='object' && !Array.isArray(layout) ? {layout} : {}) };
}
function authoringReadCustomRule(content) {
  return mergeAstariaRules(readAstariaRuleBlock(content,'rules'),readAstariaRuleBlock(content,'custom-rules'));
}
function readDomainManifests(rows) {
  const defs=new Map();
  for(const row of rows){if(!/^\[DLC\]\[系统定义\]\[/.test(row.comment||row.name||'')||Number(row.uid)!==0) continue;
    const m=readAstariaRuleBlock(row.content,'domain-manifest');
    if(!/^custom_[a-z][a-z0-9_]{0,48}$/.test(m.id)||!m.label||typeof m.entryPrefix!=='string'||!m.entryPrefix.startsWith('[DLC][')||!Array.isArray(m.fields))continue;
    if(m.fields.some(f=>!f||typeof f.key!=='string'||!['text','textarea','select','number'].includes(f.type)))continue;
    defs.set(m.id,authoringManifestSpec({...m,book:row._world||row.world||''}));
  }
  return defs;
}
function createManifestDomain(manifest) {
  const m=authoringManifestSpec(manifest);
  const parseEntries=rows=>rows.filter(r=>(r._world||r.world||'')===(m.book||'') && (r.comment||r.name||'').startsWith(m.entryPrefix)).map(r=>{
    const body=stripWorkshopMeta(r.content); const name=(r.comment||r.name).slice(m.entryPrefix.length).replace(/^\[|\]$/g,'');
    return {id:name,name, fields:Object.fromEntries(m.fields.map(f=>[f.key,extractField(body,[f.key])])),rules:normalizeCustomRule(authoringReadCustomRule(r.content))}; });
  return {id:m.id,label:m.label,version:1,manifest:m,consumes:m.dependsOnDomains,skipSamplingInPureChassis:true,worldbook:{parseEntries},
    evaluate({envView,catalog,poolPolicy={},signalCtx}) {
    const score=({id},weight)=>-Math.log(Math.max(1e-9,rand01(`${envView.seed}|${envView.time.totalSlots}|${m.id}|${id}`))) / (weight*({up:4,down:0.04}[poolPolicy.modes?.[id]]||1));
    const items=[];
    for (const entry of catalog?.enabled ?? catalog?.all ?? []) {
      if (entry.disabled || poolPolicy.mutedIds?.includes(entry.id)) continue;
      const {active,weight}=evaluateCustomDomainRule(entry.rules,signalCtx??{envView});
      if (active) items.push({entry,score:score(entry,weight)});
    }
    const picked=items.sort((a,b)=>a.score-b.score).slice(0,Math.min(2,Math.max(1,Number(m.maxItemsPerTurn)||1))).map(item=>item.entry);
    const text=picked.map(e=>[e.name,...m.fields.filter(f=>f.injectOnHere).map(f=>e.fields[f.key])].filter(Boolean).join('：')).join('；');
    return {pickedIds:picked.map(e=>e.id),customSummary:text?`${m.promptHeader||m.label}：${text}`:''};
  }};
}
// Project one draft through the production pools. Forecasts, other regions' live draws and UI DTOs
// are not needed for each probe. Only catalog-independent raw readings survive between drafts.
function createAuthoringWeatherSampler() {
  const hours = { morning:'08:00', noon:'12:00', dusk:'18:00', night:'22:00' };
  const rawSites = new Map();
  let scope;
  return function sample(entry, catalog, snap) {
    const year = snap.environment.time.year || 488, seed = snap.seed || 'astaria-default';
    const key = JSON.stringify([getGeoRevision(),seed,year]);
    if (scope !== key) { rawSites.clear(); scope = key; }
    const periods = entry.periods?.length ? entry.periods : Object.keys(hours);
    const dates = new Map();
    const fixed = entry.rule.effects?.globalScope === 'always';
    const sitesOf = r => {
      const named = r.subRegions.filter(sr => entry.subRegionIds?.includes(sr.id));
      if (!named.length) return r.subRegions;
      const defaultSub = r.subRegions[0];
      return defaultSub && !named.includes(defaultSub) ? [defaultSub, ...named] : named;
    };
    return REGIONS.map(r => ({regionId:r.id, seasons:[2,5,8,11].map(mid => {
      if (entry.regionIds?.length && !entry.regionIds.includes(r.id)) return 0;
      // Disasters are host events, not an unconditional random sky.
      if (entry.tier === 'disaster' && !snap.disasters?.some(d=>d.name===entry.name && d.regions.includes(r.id))) return 0;
      const allowed = entry.rule.time?.regionMonthOverrides?.[r.id] ?? entry.months;
      const months = !allowed?.length || allowed.includes(mid) ? [mid] : allowed.filter(m=>Math.abs(m-mid)<=1);
      const daysByMonth = new Map(months.map(m=>[m,new Set([1,15,24])]));
      for (const [date,festival] of Object.entries(FESTIVALS)) {
        const [m,d] = date.split('-').map(Number);
        if (Math.abs(m-mid)<=1 && (!allowed?.length || allowed.includes(m)) && entry.rule.time?.festivals?.includes(festival)) {
          if (!daysByMonth.has(m)) daysByMonth.set(m,new Set());
          daysByMonth.get(m).add(d);
        }
      }
      let peak = 0;
      for (const [m,days] of daysByMonth) for (const day of days) for (const period of periods) {
        if (!hours[period]) continue;
        const dateKey = `${m}-${day}-${period}`;
        if (!dates.has(dateKey)) {
          const weekday = '一二三四五六日'[((m-1)*30+day-1)%7];
          dates.set(dateKey,parseWorldTime(`复兴纪元${year}年-${m}月-${day}日-星期${weekday}-${hours[period]}`));
        }
        const dt = dates.get(dateKey);
        for (const sr of sitesOf(r)) {
          const cacheKey = `${sr.id}:${dt.totalSlots}`;
          if (!rawSites.has(cacheKey)) rawSites.set(cacheKey,computeRawSubRegion(seed,r,sr,dt,false));
          const {srLoc, srCel, axes, rawBase} = rawSites.get(cacheKey);
          if (entry.geoScope && !effGeoMatchesScope(entry.geoScope,r.id,sr.id)) continue;
          if (fixed && weatherFixedGlobalVisible(entry,srCel)) return 100;
          const local = ['local_micro','local_rare'].includes(entry.rule.pool?.channel) ||
            ((!entry.rule.pool?.channel || entry.rule.pool.channel==='auto') && ['micro','grace','sovereign'].includes(entry.tier));
          if (!local && entry.tier !== 'disaster' && !matchEntryCondition(entry,r,dt,rawBase,axes,srCel,srLoc,false)) continue;
          const macro = buildRegionSpecialPlan(seed,r,dt,rawBase,axes,srCel,catalog,snap.disasters,null,null,null,srLoc);
          if (macro.disaster) { if (macro.disaster.name===entry.name) return 100; continue; }
          let plan = macro;
          if (local) {
            const special = executeWeatherPlan(macro,rand01(`${seed}|${r.id}|${sr.id}|${dt.totalSlots}|spec`));
            const base = resolvePhenomenonBaseOverride(special,rawBase,dt,srCel);
            if (!matchEntryCondition(entry,r,dt,base,axes,srCel,srLoc,false)) continue;
            plan = buildLocalSurprisePlan(seed,srLoc,dt,base,axes,srCel,catalog,null,special?.name);
          }
          const hit = plan.candidates.find(c=>c.entry.name===entry.name);
          if (hit) peak = Math.max(peak,hit.probability);
        }
      }
      return Math.round(peak*10000)/100;
    })}));
  };
}

function createAuthoringRegistry(host,refresh,getSnap,getCatalog,getSignalContext) {
  const weatherMatrix = createAuthoringWeatherSampler();
  const weather=createWeatherAuthoringFacade(host,refresh), adapters=new Map(), canonical=id=>id==='phenomena'?'phenology':id;
  const protocols={weather:'rules',creature:'creature-rules',phenology:'phenology-rules'};
  const specs={weather:{entryPrefix:'[DLC][天气]'},creature:{entryPrefix:'[DLC][魔物]'},phenology:{entryPrefix:'[DLC][现象]'}};
  function meta(id){id=canonical(id);const value=adapters.get(id)||specs[id];if(!value)throw Error('Unknown authoring domain: '+id);return id==='weather'?{...weather.getDomainMeta(id),...value}:value;}
  function preview(id,form){id=canonical(id);const a=meta(id);if(a.previewEntry)return a.previewEntry(form);
    const native=id==='weather'?weather.previewEntry(id,form).entry:devWorldbookDefaults(form);
    const title=form.comment||native.comment||`${a.entryPrefix}[${form.name}]`;
    const body=form.content??native.content??[`${form.name}:`,...Object.entries(form.fields||{}).map(([k,v])=>`  ${k}: ${v}`)].join('\n');
    const content=form.rule?`${stripWorkshopMeta(body)}\n<%# astaria-${protocols[id]||'custom-rules'}:v1\n${JSON.stringify(form.rule,null,2)}\n%>`:body;
    return {title,content,entry:{...native,uid:form.uid??0,comment:title,name:title,content}};
  }
  function exportBook(id,forms,manifest){const rows=forms.map(f=>f.rawEntry?{...f.rawEntry}:preview(id,f).entry);if(manifest)rows.unshift({uid:0,comment:`[DLC][系统定义][${manifest.label}]`,constant:false,disable:true,key:[],content:`<%# astaria-domain-manifest:v1\n${JSON.stringify(manifest,null,2)}\n%>`});return {entries:Object.fromEntries(rows.map((r,i)=>[i,{...r,uid:i}]))};}
  function importBook(id,input){const rows=Object.values((typeof input==='string'?JSON.parse(input):input).entries);return {manifest:[...readDomainManifests(rows).values()][0]||null,entries:rows.filter(r=>!r.comment?.startsWith('[DLC][系统定义]')).map(r=>({name:(r.comment||r.name||'').match(/\[([^\]]+)\]$/)?.[1],comment:r.comment,content:stripWorkshopMeta(r.content),rule:protocols[canonical(id)]?readAstariaRuleBlock(r.content,protocols[canonical(id)]):authoringReadCustomRule(r.content),rawEntry:r}))};}
  function evaluateDraftLive(id,form,opt={}) {id=canonical(id);const a=meta(id);if(a.evaluateDraftLive)return a.evaluateDraftLive(form,opt);
    const draft=preview(id,form).entry,snap=opt.snapshot||getSnap()||computeWorldWeather(),view=snap.environment;
    if(id==='creature'){const entry=parseCreatureEntries([draft])[0];return {entry,radar:entry?evaluateCreature(entry,snap):null};}
    if(id==='phenology'){
      const entry=parsePhenomenaEntries([draft])[0];
      const slots=Object.fromEntries(['heat','cold','drought','mana','imbalance'].map(k=>[k,{value:Math.max(0,Math.min(155,Number(opt.slots?.[k])||0))}]));
      const base=normalizeEnvironmentView(snap);
      const environment=Number.isFinite(opt.safety)?projectSiteSafety(base,opt.safety):base;
      return entry ? {...evaluatePhenomenaRule(entry,readSite({...snap,environment}),slots),slots} : {active:false,siteMatches:false,requirements:[],slots};
    }
    if(id!=='weather'){
      const defaults = !opt.snapshot ? getSignalContext?.() : undefined;
      const signalCtx={...defaults,snapshot:snap,envView:view,...opt,...opt.signalCtx};
      if (opt.signalCtx?.chatHistory != null || opt.chatHistory != null) {
        signalCtx.recentChatText = opt.signalCtx?.recentChatText ?? opt.recentChatText;
      }
      return {entry:draft,...evaluateCustomDomainRule(authoringReadCustomRule(draft.content),signalCtx,opt)};
    }
    const entry=parseLoreEntries([draft]).all[0],all=[...(getCatalog('weather')?.all||[]).filter(e=>e.name!==entry.name),entry], enabled=all.filter(e=>!e.disabled);
    const catalog={all,enabled,byName:Object.fromEntries(all.map(e=>[e.name,e])),enabledByTier:Object.fromEntries(['micro','region','mana','celestial','grace','sovereign','disaster'].map(t=>[t,enabled.filter(e=>e.tier===t)]))};
    const loc=snap.location;
    const customLandmarks=loc?.landmark?[{...loc.landmark,regionId:loc.regionId,subRegionId:loc.subRegionId,aliases:[loc.raw]}]:undefined;
    const run=(where,time)=>computeWorldWeather({seed:snap.seed,worldLocation:where,worldTime:time,loreCatalog:catalog,customLandmarks});
    const time=(month,day=15)=>`复兴纪元${view.time.year||488}年-${month}月-${day}日-星期三-12:00`;
    const live=run(snap.location?.raw,snap.worldTime||time(view.time.month,view.time.day)); const radar=evaluateEntryRadar(entry,live);
    return {...radar,heatmap:weatherMatrix(entry,catalog,snap)};
  }
  return {getDomainMeta:meta,previewEntry:preview,listWritableBooks:weather.listWritableBooks,evaluateDraftLive,exportWorldbook:exportBook,importWorldbook:importBook,
    listDomainSignals,getDomainSignal,registerSignal,resolveSignalOptions,getDomainSignalPresets:()=>DOMAIN_SIGNAL_PRESETS,
    registerAdapter(id,adapter){adapters.set(id,adapter);return ()=>adapters.get(id)===adapter && adapters.delete(id);},
    async saveEntry(id, form) {
      const result = await savePhenomenonToWorldbook(host, form, (value, uid) => preview(id, { ...value, uid }).entry);
      if (result.ok) await refresh();
      return { ...result, bookName: result.book };
    }
  };
}
module.exports={createAuthoringRegistry,readDomainManifests,createManifestDomain};
