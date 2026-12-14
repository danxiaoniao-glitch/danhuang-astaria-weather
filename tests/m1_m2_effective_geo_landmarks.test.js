const {test,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {BASE_REGIONS,REGIONS,REGION_BY_ID,SUBREGION_BY_ID,resolveLocation,SANCTUARIES}=require('../src/regions');
const {normalizeGeoPatchPayload,applyEffectiveGeoPatches,getEffectiveGeo,locateNormalizedPoint,getSubRegionShape,effGeoMatchesScope,effGeoResolveScope,CUSTOM_LANDMARK_KEY}=require('../src/effectiveGeo');
const {extractGeoPatchesFromLorebooks,parseLoreEntries}=require('../src/loreScanner');
const {computeWorldWeather,matchEntryCondition,evaluateEntryRadar,createWeatherDomain}=require('../src/engine');
const {parseWorldTime}=require('../src/calendar');
const {resolveSafetySite,stepSiteSafety,computeRawContinentalEnvironment,createEnvironmentExtensionRegistry}=require('../src/envKernel');
const {parseCreatureEntries,evaluateCreature}=require('../src/creatures');
const {createCreatureDomain,computeCreaturePool}=require('../src/creaturePool');
const {parsePhenomenaEntries,evaluatePhenomenaRule}=require('../src/phenologyRuleEngine');
const {readSite,createPhenologyDomain,createPhenologyExtensions}=require('../src/phenology');
const {getDomainSignal,resolveSignalOptions,evaluateCustomDomainRule}=require('../src/domainSignals');
const {buildPromptText,formatCurrentLandmarkNote,buildCompactSnapshot,getRealismTokenStats}=require('../src/bridge');
const {createDomainRegistry}=require('../src/domainRegistry');
const {createPoolCodexService}=require('../src/poolCodexService');
const {parseW3ResourceEntries,buildRegionalResources,floraMaterialEntryGate}=require('../src/floraMaterialPool');
const {createTurnCoordinator,createTurnRuntime}=require('../src/turnCoordinator');
const {createChatVarVault,createSharedPrefsStore,createUiLayoutVault}=require('../src/storageAdapter');
const {createHostReaders}=require('../src/hostResolver');
const coast='nosgard_whiteport', desert='storm_desert_behemoth', grass='beast_steppe', swamp='wailing_swamp';
const mkPatch=(subs={},more={})=>({schema:'astaria.geo-patch.v1',subRegionPatches:subs,...more});
const fixtureSlab=[[.1,.1],[.3,.1],[.3,.3],[.1,.3]];
const scopePatch=mkPatch({[desert]:{regionId:grass,keywords:['巡天巨兽/巡天王庭'],extraTextKeywords:['风蚀荒原','暴风沙漠']}},
  {legacyGeoRedirects:{storm_desert:[desert]}});
const time='489年5月5日 12:00';
const promptLine='[当前驻点] 灰苇哨所营地（临时营地｜高坡木栅与驱虫篝火，夜间可避沼瘴）';
const landmark={name:'灰苇哨所营地',aliases:['灰苇哨'],kind:'camp',nx:.2,ny:.2,safetyMode:'delta',safetyValue:18,notes:'高坡木栅与驱虫篝火，夜间可避沼瘴'};
const snapshot=(worldLocation,opts={})=>computeWorldWeather({seed:'m1m2-fixed',worldLocation,worldTime:time,...opts});
const entries=book=>Array.isArray(book)?book:Object.values(book.entries);
function withSwamp(){const sub=REGION_BY_ID[swamp].subRegions[0];applyEffectiveGeoPatches([mkPatch({[sub.id]:{polygon:fixtureSlab,safetyBaseOverride:35}})]);return sub.id;}
afterEach(()=>applyEffectiveGeoPatches([]));

function makeRuntime({books={},bindings={},replaceOnly=false}={}){
  const storage=new Map(),chats=[{astaria_weather_seed:'m1m2'},{astaria_weather_seed:'m1m2-b'}];
  let current=0,floor=20,where='白港',fail=false,writes=0,stamp='本文';
  const host={getLastMessageId:()=>floor,getChatMessages:()=>floor<0?[]:[{message_id:floor,role:'assistant',message:stamp}],
    getVariables:o=>o.type==='chat'?chats[current]:{stat_data:{世界:{时间:time,地点:where}}},
    getCharWorldbookNames:async()=>({primary:bindings.primary,additional:bindings.additional}),getChatWorldbookName:async()=>bindings.chat,
    getGlobalWorldbookNames:async()=>bindings.global||[], getWorldbook:async name=>typeof books[name]==='function'?books[name]():books[name],
    [replaceOnly?'replaceVariables':'insertOrAssignVariables'](patch){if(fail)throw new Error('host failed');writes++;if(replaceOnly)chats[current]=patch;else Object.assign(chats[current],patch);}};
  const vault=createChatVarVault(host),domains=createDomainRegistry(),phenologyExtensions=createPhenologyExtensions();
  for(const d of [createWeatherDomain(),createCreatureDomain(),createPhenologyDomain(phenologyExtensions)])domains.registerDomain(d);
  domains.ingest([]);
  const pools=createPoolCodexService(domains,vault.host),injection={renderAll(_turn,_env,output){return {patch:{astaria_weather_inject:output.weather.prompt},breakdown:{}};},publishBreakdown(){},ensureBridgeWorldbookSlots:async()=>({ok:true})};
  const coordinator=createTurnCoordinator({domains,pools,injection,estimateTokens:()=>0}),state={creature:{entries:[]},catalog:domains.getCatalog('weather'),lastScanAt:0,bridgeResult:{ok:true}};
  const prefsStore=createSharedPrefsStore(createUiLayoutVault({getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}),{
    modCreature:{read:()=>false,write(){}},pureChassisMode:{read:()=>false,write(){}},weatherBracket:{read:()=>['『','』'],write(){}}});
  const runtime=createTurnRuntime({h:vault.host,STATE:state,chatVars:vault,domains,pools,injection,coordinator,environmentExtensions:createEnvironmentExtensionRegistry(),phenologyExtensions,
    prefsStore,readers:createHostReaders(vault.host),isActive:()=>true});
  const api=runtime.astariaApi, events=[];
  api.store.subscribe(['geo','landmarks','catalog','snapshot'],keys=>{assert.ok(Object.isFrozen(keys));events.push(keys);});
  return {vault,runtime,api,events,storage,where:v=>{where=v;},floor:v=>{floor=v;},fail:v=>{fail=v;},vars:()=>chats[current],writes:()=>writes,stamp:v=>{stamp=v;},
    swap:v=>{current=v;runtime.changeChat();},tick:force=>runtime.syncLatest(Boolean(force),{skipCodex:true})};
}

test('A01: three overlay shapes resolve over a formal 13/53 default without a mounted export',()=>{
  const bare={[coast]:{name:'试验港',polygon:fixtureSlab}};
  for(const p of [bare,{version:1,patches:bare},mkPatch(bare)])assert.equal(applyEffectiveGeoPatches([p]).subRegionById[coast].name,'试验港');
  const base=applyEffectiveGeoPatches([]);assert.equal(BASE_REGIONS.length,13);assert.equal(base.regions.length,13);
  assert.equal(Object.keys(base.subRegionById).length,53);assert.equal(base.subRegionById[coast].name,'极北苍白海与白夜圈层');
  assert.equal(resolveLocation('外苍白海破冰航线').subRegionId,'nosgard_outer_pale_sea');
  assert.equal(resolveLocation('内苍白海').subRegionId,'nosgard_inner_pale_sea');
  assert.equal(resolveLocation('巡天巨兽/巡天王庭').subRegionId,desert);
});

test('A02: deterministic merge, live identity, validation, resurrection and cached revisions',()=>{
  const identity=[REGIONS,REGION_BY_ID,SUBREGION_BY_ID];
  const a={book:'a',uid:1,patch:mkPatch({[coast]:{name:'a',tags:['city'],notes:'keep',axisDelta:{temp:16,moist:-20},whiteNightOverride:true}})};
  const b={book:'b',uid:0,patch:mkPatch({[coast]:{name:'b',axisDelta:{magic:8}}})};
  const local={enabled:true,patch:mkPatch({[coast]:{polygon:fixtureSlab,whiteNightOverride:false,tags:[]}})};
  const g=applyEffectiveGeoPatches([b,a],local), row=g.subRegionById[coast];
  assert.equal(row.name,'b');assert.equal(row.notes,'keep');assert.deepEqual(row.tags,[]);assert.deepEqual(row.axisDelta,{temp:16,moist:-20,magic:8});assert.equal(row.whiteNightOverride,false);
  assert.equal(applyEffectiveGeoPatches([a,b],local),g);assert.ok(Object.isFrozen(row.polygon[0]));assert.equal(REGIONS,identity[0]);assert.equal(REGION_BY_ID,identity[1]);assert.equal(SUBREGION_BY_ID,identity[2]);
  assert.ok(SANCTUARIES.every(s=>s.pattern instanceof RegExp));
  applyEffectiveGeoPatches([mkPatch({}, {sanctuaryPatches:{'时钟塔内城':{regionId:'nosgard',subRegionId:coast}}})]);
  assert.equal(resolveLocation('时钟塔内城').subRegionId,coast);
  assert.ok(resolveLocation('时钟塔内城').sanctuary.pattern instanceof RegExp);
  const baseline=applyEffectiveGeoPatches([]);assert.equal(applyEffectiveGeoPatches([{}]),baseline);
  assert.equal(applyEffectiveGeoPatches([a,b],{...local,enabled:false}).subRegionById[coast].whiteNightOverride,true);
  assert.equal(applyEffectiveGeoPatches([mkPatch({[coast]:{deleted:true}})]).subRegionById[coast],undefined);
  assert.ok(applyEffectiveGeoPatches([mkPatch({[coast]:{deleted:true}}),mkPatch({[coast]:{deleted:false}})]).subRegionById[coast]);
  const before=getEffectiveGeo();assert.throws(()=>applyEffectiveGeoPatches([mkPatch({}, {macroPatches:Object.fromEntries(BASE_REGIONS.map(r=>[r.id,{disabled:true}]))})]),{code:'INVALID_PATCH'});assert.equal(getEffectiveGeo(),before);
  for(const bad of [{version:8,patches:{}},JSON.parse('{"__proto__":{"name":"bad"}}'),mkPatch({[coast]:{axisDelta:{temp:NaN}}})])assert.throws(()=>normalizeGeoPatchPayload(bad),{code:'INVALID_PATCH'});
  const card=(o)=>`<%# astaria-geo-patch:v1 ${JSON.stringify(o)} %>`;
  const out=extractGeoPatchesFromLorebooks([{uid:0,disable:true,_world:'z',content:card(a.patch)+'<%# astaria-geo-patch:v1 INVALID %>'+card(b.patch)}]);
  assert.deepEqual(out.patches.map(x=>x.uid),[0,0]);assert.equal(out.warnings.length,1);assert.ok(out.patches[0].ordinal<out.patches[1].ordinal);
});

test('A03: actual scan reads disabled metadata from mounted books, retains failed reads, and drops stale chats',async()=>{
  const unified=entries(require('../worldbooks/世界的世界书.json'));
  const volume=domain=>{
    const rows=unified.filter(row=>row.comment.startsWith(`[DLC][总集][${domain}]`));
    assert.ok(rows.length,`missing ${domain} pack`);return rows;
  };
  const realWeather=volume('天象'),realMonsters=volume('生物'),realPhenomena=volume('现象');
  const bindings={primary:'weather',additional:['creature'],chat:'phenomena',global:['geo']};
  const books={weather:realWeather,creature:realMonsters,phenomena:realPhenomena,geo:[{uid:0,disable:true,comment:'[DLC][地理] test',content:`<%# astaria-geo-patch:v1 ${JSON.stringify({...scopePatch,patchId:'only-geo-marker'})} %>`}]};
  const before=JSON.stringify([realWeather,realMonsters,realPhenomena]);const f=makeRuntime({bindings,books});
  f.where('巡天王庭');const snap=await f.tick(true);assert.equal(snap.location.regionId,grass);assert.equal(snap.location.subRegionId,desert);
  assert.ok(f.api.domains.getCatalog('weather').enabled.length);assert.ok(f.api.domains.getCatalog('creature').all.length);assert.ok(f.api.domains.getCatalog('phenology').all.length);
  assert.ok(!JSON.stringify(f.api.domains.getCatalog('weather')).includes('only-geo-marker'));assert.ok(!buildPromptText(snap).includes('only-geo-marker'));
  assert.deepEqual([realWeather,realMonsters,realPhenomena],JSON.parse(before));
  books.geo=()=>{throw Error('retry');};await f.tick(true);assert.equal(f.api.environment.getEffectiveGeo().regionById.storm_desert,undefined);
  let release,started;const read=new Promise(r=>{started=r;});books.geo=()=>{started();return new Promise(r=>{release=r;});};
  const late=f.tick(true);await read;f.swap(1);release([{content:`<%# astaria-geo-patch:v1 ${JSON.stringify(scopePatch)} %>`}]);await late;assert.equal(f.api.environment.getEffectiveGeo().regions.length,13);
  bindings.global=[];await f.tick(true);assert.equal(f.api.environment.getEffectiveGeo().regions.length,13);
  const g=await f.api.environment.setLocalGeoPatch(scopePatch);assert.equal(g.regions.length,13);assert.ok(f.storage.has('__aw_geo_overlay_local_v1__'));
  await f.api.environment.setLocalGeoPatch(null);assert.equal(f.api.environment.getEffectiveGeo().regions.length,13);
});

test('A04: migrated desert rain, thermals and explicit false north observability persist into forecast',()=>{
  const sr=SUBREGION_BY_ID.exile_hidden_wind;
  applyEffectiveGeoPatches([scopePatch,mkPatch({[sr.id]:{axisDelta:{temp:14},climateTypeOverride:'temperate',whiteNightOverride:false,ringHiddenOverride:false}})]);
  const date=parseWorldTime(time);assert.equal(date.totalDays%5,4);
  const raw=computeRawContinentalEnvironment({worldLocation:'巡天王庭',time:date});
  assert.equal(raw.regions[grass].subRegions.find(s=>s.id===desert).rawBase.kind,'rain');
  assert.ok(raw.regions[grass].schedule.todayPeriods.filter(p=>['noon','dusk'].includes(p.periodId)).every(p=>/雨/.test(p.label)));
  assert.equal(snapshot('巡天王庭').currentSubRegion.base.kind,'rain');assert.equal(readSite(snapshot('巡天王庭')).climateFamily,'arid_sand');
  const night=snapshot(sr.id,{worldTime:'489年5月5日 22:00'});assert.equal(night.celestial.arcticWhiteNight,false);assert.equal(night.celestial.ringVisible,true);
  assert.equal(snapshot(sr.id,{worldTime:'489年3月15日 22:00'}).celestial.ringVisible,false);
  assert.equal(snapshot(coast,{worldTime:'489年5月5日 22:00'}).celestial.arcticWhiteNight,true);
});

test('A05: migrated geography is narrow across weather, creature, phenomena and custom rules',()=>{
  applyEffectiveGeoPatches([scopePatch]);
  const catalog=parseLoreEntries([{comment:'[DLC][天气][范围验收]',content:'天象层级：大区\n适用区域：暴风沙漠\n景象：试验。'}]);
  const weather=catalog.byName.范围验收;
  const aye=snapshot('巡天王庭'),others=REGION_BY_ID[grass].subRegions.filter(s=>s.id!==desert).map(s=>snapshot(s.id));
  assert.deepEqual(weather.geoScope.subRegionIds,[desert]);
  assert.equal(resolveLocation(REGION_BY_ID[grass].name).explicitSubRegionId,undefined);
  const check=s=>matchEntryCondition(weather,REGION_BY_ID[grass],s.time,s.currentSubRegion.base,s.currentSubRegion.axes,s.celestial,s.location,true);
  assert.equal(check(aye),true);
  const scoped=effGeoResolveScope({regionIds:['augustium','storm_desert'],excludedSubRegionIds:[desert]});
  assert.equal(effGeoMatchesScope(scoped,'augustium','any'),true);assert.equal(effGeoMatchesScope(scoped,grass,desert),false);
  const [creature]=parseCreatureEntries([{comment:'[DLC][魔物][验收兽]',content:'真名：验收兽\n体型：中型\n栖息地：暴风沙漠\n生命层级：第二层级'}]);
  const [explicit]=parseCreatureEntries([{comment:'[DLC][魔物][显式兽]',content:`真名：显式兽\n体型：中型\n栖息地：全大陆\n<%# astaria-creature-rules:v1 {"subRegionIds":["${desert}"]} %>`}]);
  const [pheno]=parsePhenomenaEntries([{comment:'[DLC][现象][地理验收]',content:'现象分类：中性\n适用大区：暴风沙漠\n景象：试验。'}]);
  assert.equal(evaluateCreature(creature,aye).gates[0].ok,true);assert.equal(evaluateCreature(explicit,aye).gates[0].ok,true);
  assert.equal(evaluatePhenomenaRule(pheno,readSite(aye),{}).siteMatches,true);
  for(const s of others){
    assert.equal(check(s),false);assert.equal(evaluateEntryRadar(weather,s).probPct,0);
    assert.equal(evaluateCreature(creature,s).gates[0].ok,false);assert.equal(evaluateCreature(explicit,s).gates[0].ok,false);
    assert.equal(evaluateCustomDomainRule({in:{'geo.regions':['storm_desert']}},{envView:s.environment}).active,false);
    assert.equal(evaluatePhenomenaRule(pheno,readSite(s),{}).siteMatches,false);
  }
  assert.equal(evaluateCustomDomainRule({in:{'geo.regions':['storm_desert']}},{envView:aye.environment}).active,true);
});

test('P0-2: live resource gates follow added, renamed, moved and removed geography after module load',()=>{
  const leaf='resource_live_leaf', alias='资源试验别名';
  const legacy={name:'旧资源',domain:'material',fields:{'出现子区':alias}};
  const at=(regionId,subRegionId)=>({regionId,subRegionId,siteTags:['forest'],month:5,periodId:'noon'});
  assert.equal(floraMaterialEntryGate(legacy,at('nosgard',leaf)).ok,false);
  const patch=regionId=>mkPatch({[leaf]:{regionId,name:'新增资源林',keywords:[alias],tags:['forest']}});
  applyEffectiveGeoPatches([patch('nosgard')]);
  const parsed=parseW3ResourceEntries(['植物','材料'].map((kind,i)=>({uid:900+i,comment:`[DLC][${kind}][动态${kind}]`,
    content:`动态${kind}:\n  ${kind}分类: ${kind==='植物'?'奇异植物':'超凡矿物'}\n  出现子区: ${alias}\n  核心定义: 动态地理验收。`})));
  assert.equal(parsed.all.length,2);
  const check=(rid,sid,expected)=>{
    assert.equal(floraMaterialEntryGate(legacy,at(rid,sid)).ok,expected);
    const result=buildRegionalResources({catalogs:parsed,site:at(rid,sid)});
    assert.equal(result.all.length,expected?2:0);
    assert.equal(result.tokenCount,0);assert.equal(result.promptText,'');
  };
  check('nosgard',leaf,true);check('nosgard',coast,false);
  applyEffectiveGeoPatches([patch('beast_steppe')]);
  check('beast_steppe',leaf,true);
  applyEffectiveGeoPatches([mkPatch({[leaf]:{regionId:'beast_steppe',name:'改名后的资源林',keywords:['替代别名']}})]);
  check('beast_steppe',leaf,false);
  applyEffectiveGeoPatches([]);
  check('nosgard',leaf,false);
});

test('P0-2: actual weather location resolver supplies live custom landmark names and aliases to resources',()=>{
  const catalogs=parseW3ResourceEntries(['植物','材料'].map((kind,i)=>({uid:920+i,comment:`[DLC][${kind}][地标${kind}]`,
    content:`地标${kind}:\n  ${kind}分类: ${kind==='植物'?'奇异植物':'超凡矿物'}\n  出现城市/区域: ${landmark.name}\n  核心定义: 真实位置验收。`})));
  const pin={...landmark,id:'lm_resource',regionId:'nosgard',subRegionId:coast,geoMode:'manual'};
  const resources=(raw,pins)=>buildRegionalResources({catalogs,site:{environment:snapshot(raw,{customLandmarks:pins}).environment}});
  assert.equal(resources(landmark.name,[pin]).all.length,2);
  assert.equal(resources(landmark.aliases[0],[pin]).all.length,2,'resolved aliases carry the canonical landmark name');
  const moved={...pin,regionId:'beast_steppe',subRegionId:'beast_frost'};
  assert.equal(resources(landmark.name,[moved]).all.length,2);
  assert.equal(resources(landmark.name,[moved]).regionId,'beast_steppe');
  const renamed={...moved,name:`${landmark.name}分站`,aliases:[]};
  assert.equal(resources(renamed.name,[renamed]).all.length,0);
  assert.equal(resources('白港',[]).all.length,0);
});

test('P0-2: real landmark CRUD and floor rollback drive exact plant/material place admission',async()=>{
  const f=makeRuntime(),env=f.api.environment;
  const catalogs=parseW3ResourceEntries(['植物','材料'].map((kind,i)=>({uid:910+i,comment:`[DLC][${kind}][驻点${kind}]`,
    content:`驻点${kind}:\n  ${kind}分类: ${kind==='植物'?'奇异植物':'超凡矿物'}\n  出现城市/区域: ${landmark.name}\n  核心定义: 驻点验收。`})));
  assert.equal(catalogs.all.length,2);
  assert.ok(catalogs.all.every(row=>!row.geoDenied&&row.admission.reason!=='xsm_rule_error'));
  const point=await env.createLandmark({...landmark,geoMode:'manual',subRegionId:coast});
  // Query the live location after a rename; the old literal is still a valid free-form place.
  const resources=()=>buildRegionalResources({catalogs,site:{environment:snapshot(env.getLandmark(point.id).name).environment}});
  assert.deepEqual(resources().all.map(row=>row.name).sort(),['驻点材料','驻点植物']);
  await assert.rejects(env.updateLandmark(point.id,{regionId:'nosgard',subRegionId:'beast_frost'}),{code:'INVALID_BINDING'});
  await env.updateLandmark(point.id,{subRegionId:'beast_frost'});
  assert.equal(resources().regionId,'beast_steppe');
  assert.equal(resources().all.length,2);
  await env.updateLandmark(point.id,{name:`${landmark.name}分站`,aliases:[]});
  assert.equal(env.getLandmark(point.id).name,`${landmark.name}分站`);
  assert.equal(resources().all.length,0,'a longer location name must not satisfy the old landmark');
  await env.updateLandmark(point.id,{name:landmark.name});
  assert.equal(resources().all.length,2);
  f.floor(18);await f.tick();
  assert.equal(env.getLandmark(point.id),null);
  // A scope is a name declaration, not a registry of live pins. Once the floor
  // removes the pin, an unrelated current site cannot retain its cached identity.
  assert.equal(buildRegionalResources({catalogs,site:{environment:snapshot('白港').environment}}).all.length,0);
});

test('A06: polygon priority, deterministic overlaps/boundaries, edge snapping and 10k warm lookups',()=>{
  const other=REGION_BY_ID.nosgard.subRegions.find(s=>s.id!==coast).id;
  const g=applyEffectiveGeoPatches([mkPatch({[coast]:{polygon:[[.0059,.006],[.3,.006],[.3,.3],[.2,.2],[.1,.3],[.0059,.006]]},[other]:{polygon:[[.7,.7],[1,.7],[1,1],[.7,1]]}})]);
  assert.deepEqual(g.subRegionById[coast].polygon[0],[0,.006]);assert.equal(g.subRegionById[coast].polygon.length,5);
  assert.deepEqual(locateNormalizedPoint(0,.006),{regionId:'nosgard',subRegionId:coast,source:'polygon'});
  assert.equal(locateNormalizedPoint(.75,.75).subRegionId,other);assert.throws(()=>locateNormalizedPoint('',0),{code:'INVALID_POINT'});
  const row=getSubRegionShape(coast);assert.equal(getSubRegionShape(coast),row);
  const elapsed=[];for(let i=0;i<10000;i++){const start=performance.now();const point=locateNormalizedPoint((i%100)/99,Math.floor(i/100)/99);elapsed.push(performance.now()-start);assert.ok(g.subRegionById[point.subRegionId]);}
  console.log('geo warm p95 ms',elapsed.sort((a,b)=>a-b)[9499].toFixed(4));
  const equal=applyEffectiveGeoPatches([mkPatch({[coast]:{polygon:fixtureSlab},[other]:{polygon:fixtureSlab}})]);
  assert.equal(locateNormalizedPoint(.2,.2).subRegionId,[coast,other].sort()[0]);
  assert.ok(equal.subRegionById[coast]);
  const invalid=applyEffectiveGeoPatches([mkPatch({[coast]:{polygon:[[1,1],[1,1],[1,1]]}})]);assert.ok(invalid.warnings.some(w=>w.code==='INVALID_POLYGON'));assert.equal(getSubRegionShape(coast).source,'voronoi');
});

test('A07: signal getter identity, DTO group labels, live revision and legacy enum authoring',async()=>{
  const f=makeRuntime(),api=f.api, spec=getDomainSignal('geo.subRegions');assert.equal(spec.options.length,53);
  const patch1=mkPatch({new_m1:{regionId:'nosgard',name:'新增地理',keywords:['新增别名'],tags:[]}});
  await api.environment.setLocalGeoPatch(patch1);assert.equal(spec.options.length,54);
  assert.deepEqual(api.authoring.resolveSignalOptions(spec).find(o=>o.value==='new_m1'),resolveSignalOptions('geo.subRegions').find(o=>o.value==='new_m1'));
  assert.ok(Object.isFrozen(api.authoring.resolveSignalOptions(spec)));assert.ok(api.authoring.resolveSignalOptions(spec).some(o=>o.searchText?.includes('新增别名')));
  assert.equal(evaluateCustomDomainRule({signals:{'geo.subRegions':['new_m1']}},{envView:snapshot('新增别名').environment}).active,true);
  const rev=api.environment.getGeoRevision(),publications=f.events.length;
  await api.environment.setLocalGeoPatch(patch1);assert.equal(api.environment.getGeoRevision(),rev);assert.equal(f.events.length,publications);
  await api.environment.setLocalGeoPatch(null);assert.equal(spec.options.length,53);
});

test('historic thin and legacy full floors rebind deleted geography without rewriting the save',()=>{
  const f=makeRuntime(),oldLoc={regionId:'storm_desert',subRegionId:'storm_desert_sands',raw:'风蚀荒原'};
  const old={...snapshot('风蚀荒原'),location:oldLoc};
  old.environment={...old.environment,location:oldLoc};
  f.vars().astaria_weather_history=[{msgId:2,thinVersion:2,snapshot:old},{msgId:3,snapshot:old}];
  for(const id of [2,3]){
    const result=f.api.store.getFloorSnapshot(id);
    assert.equal(result.location.subRegionId,'beast_frost');
    assert.equal(result.environment.location.regionId,'beast_steppe');
    assert.equal(result.currentSubRegion.id,'beast_frost');
    assert.equal(result.time.totalSlots,old.time.totalSlots);
  }
  assert.equal(f.vars().astaria_weather_history[0].snapshot.location.subRegionId,'storm_desert_sands');
  assert.equal(f.writes(),0);
});

test('A08: merge/replace host CRUD, import idempotence, failed writes, real rewind and chat isolation',async()=>{
  for(const replaceOnly of [false,true]){
    const f=makeRuntime({replaceOnly}),env=f.api.environment;
    await env.setLocalGeoPatch(mkPatch({[REGION_BY_ID[swamp].subRegions[0].id]:{polygon:fixtureSlab}}));
    f.vars().unrelated={stable:true};
    const temp=await env.landmarks.create({...landmark,id:'lm_999',createdAtMsgId:0,customTags:['  tag','tag'],extraProps:{count:3},unknown:'drop'});
    const perm=await env.createLandmark({...landmark,name:'常驻站',aliases:[],pinnedPermanent:true});
    assert.equal(temp.id,'lm_1');assert.equal(temp.createdAtMsgId,20);assert.equal(perm.createdAtMsgId,0);assert.deepEqual(temp.customTags,['tag']);assert.equal(temp.unknown,undefined);
    assert.ok(Object.isFrozen(env.listLandmarks()));assert.ok(Object.isFrozen(env.landmarks));
    const w=f.writes();assert.deepEqual(env.listLandmarks({maxMsgId:18}).map(l=>l.id),[perm.id]);assert.equal(f.writes(),w);
    assert.deepEqual(await env.importLandmarks(env.exportLandmarks()),{added:0,updated:0,skipped:2,total:2});
    await assert.rejects(env.createLandmark({...landmark,name:'另一个地标',aliases:['灰苇哨']}),{code:'NAME_CONFLICT'});
    f.fail(true);const events=f.events.length;await assert.rejects(env.removeLandmark(temp.id),{code:'WRITE_FAILED'});assert.equal(f.events.length,events);f.fail(false);
    assert.equal(resolveLocation('灰苇哨').landmark.id,temp.id);
    assert.equal(resolveLocation('灰苇哨',{customLandmarks:[]}).landmark,undefined);
    f.where('灰苇哨');assert.equal((await f.tick()).location.landmark.id,temp.id);assert.equal((await f.tick()).location.landmark.id,temp.id);
    f.floor(18);assert.equal((await f.tick()).location.landmark,undefined);assert.deepEqual(env.listLandmarks().map(l=>l.id),[perm.id]);
    f.floor(20);assert.equal((await f.tick()).location.landmark,undefined);assert.deepEqual(f.vars().unrelated,{stable:true});
    const recreated=await env.createLandmark(landmark);assert.equal(recreated.id,'lm_3');f.stamp('重骰');await f.tick();assert.equal(env.getLandmark(recreated.id),null);
    const stale=env.updateLandmark(perm.id,{name:'不跨档'});f.swap(1);await assert.rejects(stale,{code:'STALE_CHAT'});assert.deepEqual(env.listLandmarks(),[]);
    f.swap(0);assert.equal(env.getLandmark(perm.id).name,'常驻站');
    f.floor(-1);await assert.rejects(env.createLandmark(landmark),{code:'NO_FLOOR'});
  }
});

test('A05b: old exclusions subtract only the redirected leaves, and an unresolved explicit target fails closed',()=>{
  applyEffectiveGeoPatches([scopePatch]);
  const row=(name,area)=>({comment:`[DLC][天气][${name}]`,content:`天象层级：大区\n适用区域：${area}\n景象：试验。`});
  const {byName}=parseLoreEntries([row('排除','全大陆（暴风沙漠除外）'),row('未知','不存在的指定大区')]);
  assert.equal(effGeoMatchesScope(byName.排除.geoScope,grass,desert),false);
  assert.equal(effGeoMatchesScope(byName.排除.geoScope,grass,'beast_lakes'),true);
  assert.equal(effGeoMatchesScope(byName.未知.geoScope,grass,'beast_lakes'),false);
});

test('A08b: manual binding survives redirection; invalid batches and the 65th landmark never commit',async()=>{
  const f=makeRuntime(),env=f.api.environment, floor=20;
  const batch=Array.from({length:64},(_,i)=>({...landmark,name:`标点${i}`,aliases:[],pinnedPermanent:i===0,geoMode:i===0?'manual':'auto',subRegionId:i===0?coast:undefined}));
  assert.deepEqual(await env.importLandmarks(JSON.stringify({schema:'astaria.landmarks.v1',items:batch})),{added:64,updated:0,skipped:0,total:64});
  assert.equal(env.getLandmark('lm_2').createdAtMsgId,floor);
  const w=f.writes();
  await assert.rejects(env.createLandmark({...landmark,name:'第65项'}),{code:'LIMIT'});
  await assert.rejects(env.importLandmarks(JSON.stringify({schema:'astaria.landmarks.v1',items:[{...batch[0],nx:-1}]}),{mode:'replace'}),{code:'BAD_LANDMARK'});
  assert.equal(f.writes(),w);assert.equal(env.listLandmarks().length,64);
  const dest=REGION_BY_ID.nosgard.subRegions[1].id;
  await env.setLocalGeoPatch(mkPatch({[coast]:{deleted:true,redirectToSubRegion:dest}}));
  assert.equal(env.getLandmark('lm_1').bindingStatus,'redirected');assert.equal(env.getLandmark('lm_1').subRegionId,dest);
  assert.equal(f.vars()[CUSTOM_LANDMARK_KEY].items[0].subRegionId,coast,'readable redirect must not rewrite the saved origin');
  await env.setLocalGeoPatch(mkPatch({[coast]:{deleted:true}}));
  assert.equal(env.getLandmark('lm_1').bindingStatus,'unresolved');
  assert.equal(resolveLocation('标点0').landmark,undefined);
});

test('A09/A10: safety, physical gates, compact record and the verbatim present-location prompt',()=>{
  const id=withSwamp();const raw={...landmark,id:'lm_1',regionId:swamp,subRegionId:id,geoMode:'auto'};
  assert.equal(locateNormalizedPoint(.2,.2).subRegionId,id);
  const out=snapshot('灰苇哨',{customLandmarks:[raw]});const site=resolveSafetySite(out.location);
  assert.equal(site.equilibrium,53);assert.equal(site.gateMode,'wild');assert.equal(out.environment.ecology.safetyEquilibrium,53);
  assert.equal(stepSiteSafety({site,weather:{kind:'storm'}}).core,41);
  assert.equal(buildCompactSnapshot(out).location.landmark.id,'lm_1');
  assert.equal(formatCurrentLandmarkNote(out.location),promptLine);
  for(const pureChassisMode of [false,true]){
    const opts={pureChassisMode};const prompt=buildPromptText(out,opts);assert.ok(prompt.split('\n').includes(promptLine));assert.equal(prompt.split('[当前驻点]').length,2);
    const off=snapshot('白港',{customLandmarks:[raw]});assert.equal(buildPromptText(off,opts),buildPromptText(snapshot('白港'),opts));
    const hidden=snapshot('灰苇哨',{customLandmarks:[{...raw,pinToPrompt:false}]});assert.ok(!buildPromptText(hidden,opts).includes('[当前驻点]'));
  }
  assert.equal(formatCurrentLandmarkNote({...out.location,landmark:{...out.location.landmark,notes:''}}),'');
  assert.equal(getRealismTokenStats(null,{weatherText:promptLine}).slices.atmosBase.tokens,39);
  const monsters=parseCreatureEntries(['中型','超巨型'].map((size,i)=>({comment:`[DLC][魔物][试验兽${i}]`,content:`真名：试验兽${i}\n体型：${size}\n栖息地：悲鸣沼泽\n生命层级：第二层级\n<%# astaria-creature-rules:v1 {"sizeClass":"${i?'colossal':'medium'}"} %>`})));
  for(const [kind,value,eq,mode] of [['camp',5,5,'wild'],['ruins',96,96,'wild'],['town',68,68,'city'],['sanctuary',88,100,'sanctuary']]){
    const s=snapshot('灰苇哨',{customLandmarks:[{...raw,kind,safetyMode:'override',safetyValue:value,sanctuary:kind==='sanctuary'}]});
    assert.equal(s.environment.ecology.safetyEquilibrium,eq);assert.equal(s.environment.ecology.gateMode,mode);
    const pool=computeCreaturePool(monsters,s,{enabled:true,msgId:20});
    assert.equal(pool.poolGatePct,mode==='city'?4:mode==='sanctuary'?0:34);
    if(kind==='town'){assert.equal(s.environment.ecology.maxSize,'medium');assert.ok(s.environment.ecology.habitatSafety>=eq-18);assert.equal(pool.rows[1].weight,0);}
    if(kind==='sanctuary'){assert.equal(s.environment.axes.safety,100);assert.equal(pool.selected,null);}
  }
});
