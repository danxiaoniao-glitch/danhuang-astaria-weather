const { readAstariaRuleBlock } = require('./weatherRuleEngine');
const { parseLoreEntries, stripWorkshopMeta, extractField } = require('./loreScanner');
const { parseCreatureEntries, evaluateCreature } = require('./creatures');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('./phenologyRuleEngine');
const { readPhenologySiteTags } = require('./envKernel');
const { REGIONS } = require('./regions');
const { computeWorldWeather, evaluateEntryRadar } = require('./engine');
const { createWeatherAuthoringFacade, savePhenomenonToWorldbook } = require('./devEditor');
const { rand01 } = require('./poolKernel');
function readDomainManifests(rows) {
  const defs=new Map();
  for(const row of rows){if(!/^\[DLC\]\[系统定义\]\[/.test(row.comment||row.name||'')||Number(row.uid)!==0) continue;
    const m=readAstariaRuleBlock(row.content,'domain-manifest');
    if(!/^custom_[a-z][a-z0-9_]{0,48}$/.test(m.id)||!m.label||typeof m.entryPrefix!=='string'||!m.entryPrefix.startsWith('[DLC][')||!Array.isArray(m.fields))continue;
    if(m.fields.some(f=>!f||typeof f.key!=='string'||!['text','textarea','select','number'].includes(f.type)))continue;
    defs.set(m.id,{...m,book:row._world||row.world||''});
  }
  return defs;
}
function createManifestDomain(m) {
  const parseEntries=rows=>rows.filter(r=>(r._world||r.world||'')===m.book && (r.comment||r.name||'').startsWith(m.entryPrefix)).map(r=>{
    const body=stripWorkshopMeta(r.content); const name=(r.comment||r.name).slice(m.entryPrefix.length).replace(/^\[|\]$/g,'');
    return {id:name,name, fields:Object.fromEntries(m.fields.map(f=>[f.key,extractField(body,[f.key])])),rules:readAstariaRuleBlock(r.content,'rules')}; });
  return {id:m.id,label:m.label,version:1,manifest:m,skipSamplingInPureChassis:true,worldbook:{parseEntries},evaluate({envView,catalog,poolPolicy,turnCtx}) {
    const items=catalog.all.filter(e=>!poolPolicy.mutedIds?.includes(e.id)&&Object.entries(e.rules.axes||{}).every(([k,r])=>Array.isArray(r)&&envView.axes[k]>=r[0]&&envView.axes[k]<=r[1]));
    const score=e=>-Math.log(Math.max(1e-9,rand01(`${envView.seed}|${envView.time.totalSlots}|${m.id}|${e.id}`)))/({up:4,down:0.04}[poolPolicy.modes?.[e.id]]||1);
    const picked=items.sort((a,b)=>score(a)-score(b)).slice(0,Math.min(2,Math.max(1,Number(m.maxItemsPerTurn)||1)));
    const text=picked.map(e=>[e.name,...m.fields.filter(f=>f.injectOnHere).map(f=>e.fields[f.key])].filter(Boolean).join('：')).join('；');
    return {pickedIds:picked.map(e=>e.id),customSummary:text?`${m.promptHeader||m.label}：${text}`:''};
  }};
}
function createAuthoringRegistry(host,refresh,getSnap,getCatalog) {
  const weather=createWeatherAuthoringFacade(host,refresh), adapters=new Map(), canonical=id=>id==='phenomena'?'phenology':id;
  const protocols={weather:'rules',creature:'creature-rules',phenology:'phenology-rules'};
  const specs={weather:{entryPrefix:'[DLC][天气]'},creature:{entryPrefix:'[DLC][魔物]'},phenology:{entryPrefix:'[DLC][现象]'}};
  function meta(id){id=canonical(id);const value=adapters.get(id)||specs[id];if(!value)throw Error('Unknown authoring domain: '+id);return id==='weather'?{...weather.getDomainMeta(id),...value}:value;}
  function preview(id,form){id=canonical(id);const a=meta(id);if(a.previewEntry)return a.previewEntry(form);
    const native=id==='weather'?weather.previewEntry(id,form).entry:{};
    const title=form.comment||native.comment||`${a.entryPrefix}[${form.name}]`;
    const body=form.content??native.content??[`${form.name}:`,...Object.entries(form.fields||{}).map(([k,v])=>`  ${k}: ${v}`)].join('\n');
    const content=form.rule?`${stripWorkshopMeta(body)}\n<%# astaria-${protocols[id]||'rules'}:v1\n${JSON.stringify(form.rule,null,2)}\n%>`:body;
    return {title,content,entry:{...native,uid:form.uid??0,comment:title,name:title,key:form.key||[form.name],constant:false,disable:false,content}};
  }
  function exportBook(id,forms,manifest){const rows=forms.map(f=>f.rawEntry?{...f.rawEntry}:preview(id,f).entry);if(manifest)rows.unshift({uid:0,comment:`[DLC][系统定义][${manifest.label}]`,constant:false,disable:true,key:[],content:`<%# astaria-domain-manifest:v1\n${JSON.stringify(manifest,null,2)}\n%>`});return {entries:Object.fromEntries(rows.map((r,i)=>[i,{...r,uid:i}]))};}
  function importBook(id,input){const rows=Object.values((typeof input==='string'?JSON.parse(input):input).entries);return {manifest:[...readDomainManifests(rows).values()][0]||null,entries:rows.filter(r=>!r.comment?.startsWith('[DLC][系统定义]')).map(r=>({name:(r.comment||r.name||'').match(/\[([^\]]+)\]$/)?.[1],comment:r.comment,content:stripWorkshopMeta(r.content),rule:readAstariaRuleBlock(r.content,protocols[canonical(id)]||'rules'),rawEntry:r}))};}
  function evaluateDraftLive(id,form,opt={}) {id=canonical(id);const a=meta(id);if(a.evaluateDraftLive)return a.evaluateDraftLive(form,opt);
    const draft=preview(id,form).entry,snap=opt.snapshot||getSnap()||computeWorldWeather(),view=snap.environment;
    if(id==='creature'){const entry=parseCreatureEntries([draft])[0];return {entry,radar:entry?evaluateCreature(entry,snap):null};}
    if(id==='phenology'){const entry=parsePhenomenaEntries([draft])[0],slots=Object.fromEntries(['heat','cold','drought','mana','imbalance'].map(k=>[k,{value:Math.max(0,Math.min(120,Number(opt.slots?.[k])||0))}]));return {...evaluatePhenomenaRule(entry,{view,location:view.location,season:view.time.seasonIndex,tags:readPhenologySiteTags(view.location).tags},slots),slots};}
    if(id!=='weather')return {entry:draft};
    const entry=parseLoreEntries([draft]).all[0],all=[...(getCatalog('weather')?.all||[]).filter(e=>e.name!==entry.name),entry], enabled=all.filter(e=>!e.disabled);
    const catalog={all,enabled,byName:Object.fromEntries(all.map(e=>[e.name,e])),enabledByTier:Object.fromEntries(['micro','region','mana','celestial','grace','sovereign','disaster'].map(t=>[t,enabled.filter(e=>e.tier===t)]))};
    const run=(loc,time)=>computeWorldWeather({seed:snap.seed,worldLocation:loc,worldTime:time,loreCatalog:catalog});
    const time=(month,day=15)=>`复兴纪元${view.time.year||488}年-${month}月-${day}日-星期三-12:00`;
    const live=run(snap.location?.raw,snap.worldTime||time(view.time.month,view.time.day)); const radar=evaluateEntryRadar(entry,live);
    const matrix=[2,5,8,11].map(month=>run(snap.location?.raw,time(month)));
    return {...radar,heatmap:REGIONS.map(r=>({regionId:r.id,seasons:matrix.map(s=>s.regions[r.id].candidates.find(c=>c.name===entry.name)?.probPct||0)}))};
  }
  return {getDomainMeta:meta,previewEntry:preview,listWritableBooks:weather.listWritableBooks,evaluateDraftLive,exportWorldbook:exportBook,importWorldbook:importBook,
    registerAdapter(id,adapter){adapters.set(id,adapter);return ()=>adapters.delete(id);},
    async saveEntry(id, form) {
      const result = await savePhenomenonToWorldbook(host, form, (value, uid) => preview(id, { ...value, uid }).entry);
      if (result.ok) await refresh();
      return { ...result, bookName: result.book };
    }
  };
}
module.exports={createAuthoringRegistry,readDomainManifests,createManifestDomain};
