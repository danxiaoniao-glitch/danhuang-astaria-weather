const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DOMAIN_SIGNAL_REGISTRY, DOMAIN_SIGNAL_PRESETS, listDomainSignals, getDomainSignal, registerSignal,
  readSignalValue, normalizeCustomRule, evaluateCustomDomainRule } = require('../src/domainSignals');
const { createAuthoringRegistry, readDomainManifests, createManifestDomain } = require('../src/authoringRegistry');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createTurnCoordinator } = require('../src/turnCoordinator');
const { createWeatherDomain, computeWorldWeather } = require('../src/engine');
const { CREATURE_RARITIES, RARITY_BASE, normalizeCreatureRarity, parseCreatureEntries } = require('../src/creatures');
const { REGIONS } = require('../src/regions');
const manifest = {id:'custom_herbs',label:'药草',entryPrefix:'[DLC][草药]',fields:[{key:'外观',type:'text',injectOnHere:true}]};
const bookRow = (name, rule, protocol='custom-rules') => ({comment:`[DLC][草药][${name}]`,content:`外观：青色\n<%# astaria-${protocol}:v1 ${JSON.stringify(rule)} %>`});
const manifestRow = m => ({uid:0,disable:true,comment:'[DLC][系统定义][药草]',content:`<%# astaria-domain-manifest:v1 ${JSON.stringify(m)} %>`});
const envView = {seed:'test',axes:{temperature:24,moisture:65,mana:78,celsius:-6,safety:45,intensity:27},ecology:{habitatSafety:60,gateMode:'wild'},
  location:{regionId:'nosgard',subRegionId:'nosgard_whiteport',siteTags:['coast','cold'],isOutdoor:false,sanctuary:true},
  time:{seasonIndex:3,month:11,periodId:'night',totalSlots:0},weather:{kind:'mist'},celestial:{blueMoon:{manaEbb:true},ringVisible:true}};
const phenologyState = {slots:{heat:{value:11},cold:{value:22},drought:{value:33},mana:{value:144},imbalance:{value:55}},active:[{name:'符石微鸣',rule:{valence:'neutral'}}]};
const fixtureCreature = {name:'山核巨灵',codexId:'creature:山核巨灵',category:'元素',classification:'元素生物-纯地元素',lifeLevels:[4]};

test('dictionary projects registered signals and excludes retired axes',()=>{
  const ctx={envView,phenologyState,snapshot:{currentSubRegion:{special:{name:'极光',kind:'celestial'}},localSurprise:{name:'绿闪'},globalPhenomena:[{name:'魔力落潮'}]},
    creatureCatalog:{all:[fixtureCreature]},upstream:{creature:{scene:{id:fixtureCreature.codexId}}},recentChatText:['过路','看见','采摘']};
  const expected={'axis.temperature':24,'axis.moisture':65,'axis.mana':78,'axis.celsius':-6,'axis.safety':45,'ecology.habitatSafety':60,'axis.intensity':27,
    'slot.heat':11,'slot.cold':22,'slot.drought':33,'slot.mana':144,'slot.imbalance':55,'geo.regions':'nosgard','geo.subRegions':'nosgard_whiteport',
    'geo.siteTags':['coast','cold','indoor','sanctuary'],'geo.gateMode':'wild','time.seasons':3,'time.months':11,'time.periods':'night','sky.weatherKinds':'fog',
    'celestial.gates':['manaEbb','ringVisible'],'upstream.weatherNames':['极光','celestial','绿闪','魔力落潮'],
    'upstream.creatureTags':['creature:山核巨灵','山核巨灵','元素','元素生物-纯地元素','4','T4'],'upstream.phenomenaValence':['neutral'],
    'upstream.phenomenaNames':['符石微鸣'],'context.chatKeywords':'看见\n采摘'};
  assert.equal(listDomainSignals().length,26);
  for (const id of ['ecology.vitality', 'ecology.humanActivity', 'atmosphere.windSpeed']) {
    assert.equal(Object.hasOwn(DOMAIN_SIGNAL_REGISTRY, id), false);
    assert.equal(getDomainSignal(id), undefined);
  }
  for(const [id,value] of Object.entries(expected)){
    assert.equal(DOMAIN_SIGNAL_REGISTRY[id],getDomainSignal(id),id);
    assert.deepEqual(readSignalValue(id,ctx),value,id);
    assert.equal(getDomainSignal(id).stage,'runtime');
  }
  assert.deepEqual(getDomainSignal('geo.regions').options,REGIONS.map(r=>[r.id,r.shortName]));
  assert.deepEqual(getDomainSignal('geo.subRegions').options,REGIONS.flatMap(r=>r.subRegions.map(s=>[s.id,s.name,r.id])));
  assert.equal(getDomainSignal('time.months').options.length,12);
  for(const preset of Object.values(DOMAIN_SIGNAL_PRESETS))assert.ok(preset.every(getDomainSignal));
  assert.equal(readSignalValue('sky.weatherKinds',{envView:{weather:{kind:'wind'}}}),'gale');
});

test('legacy climate axes, AND groups, OR choices, and missing signal policies use one evaluator',()=>{
  const raw={axes:{temp:[20,26],moist:[60,69],magic:[78,78]},in:{'geo.regions':['nosgard','sahra'],'sky.weatherKinds':['clear','mist']},
    flags:{'celestial.gates':['cometPeak','manaEbb']},upstream:{chatKeywords:['搜寻','采摘']},weight:0.25};
  assert.deepEqual(normalizeCustomRule(raw).ranges,{'axis.temperature':[20,26],'axis.moisture':[60,69],'axis.mana':[78,78]});
  const ctx={envView,recentChatText:'我去采摘。'};
  assert.deepEqual(evaluateCustomDomainRule(raw,ctx).results.map(r=>r.matched),[true,true,true,true,true,true,true]);
  assert.equal(evaluateCustomDomainRule(raw,{...ctx,recentChatText:'我离开。'}).active,false);
  assert.equal(evaluateCustomDomainRule(raw,{...ctx,envView:{...envView,axes:{temp:24,moist:65,magic:77}}}).active,false);
  const missing={ranges:{'future.foo':[1,2],'ecology.vitality':[25,70]}};
  assert.equal(evaluateCustomDomainRule(missing,ctx).active,true);
  assert.deepEqual(evaluateCustomDomainRule(missing,ctx).results.map(r=>r.missing),[true,true]);
  assert.equal(evaluateCustomDomainRule(missing,ctx,{onMissingSignal:'fail'}).active,false);
  const spec={id:'future.foo',label:'未来测试',kind:'range',min:0,max:100,read:()=>9};
  const dispose=registerSignal(spec);
  try{assert.equal(readSignalValue(spec.id,ctx),9);assert.equal(evaluateCustomDomainRule(missing,ctx).active,false);assert.throws(()=>registerSignal(spec),/Duplicate/);}
  finally{assert.equal(dispose(),true);}
  assert.equal(readSignalValue(spec.id),undefined);
});

test('manifest ingestion merges both protocols and uses the SDK signal predicate',()=>{
  const m={...manifest,enabledSignals:['upstream.weatherNames','upstream.creatureTags','slot.mana','context.chatKeywords'],layout:{preset:'dossier-split'}};
  assert.deepEqual(readDomainManifests([manifestRow(manifest)]).get(manifest.id).enabledSignals,['axis.temperature','axis.moisture','axis.mana']);
  const definition = readDomainManifests([manifestRow(m)]).get(m.id);
  assert.deepEqual(definition.layout, m.layout);
  assert.deepEqual(definition.dependsOnDomains, ['weather','creature','phenology']);
  const rule = {axes:{temp:[24,24]},ranges:{'slot.mana':[100,150]},weight:0.4};
  const both = bookRow('双协议', rule, 'rules');
  both.content += `\n<%# astaria-custom-rules:v1 {"weight":0.8} %>`;
  const rows = createManifestDomain(definition).worldbook.parseEntries([
    bookRow('青叶',rule), bookRow('旧版',rule,'rules'), both
  ]);
  assert.deepEqual(rows.map(row => row.rules), [rule,rule,{...rule,weight:0.8}].map(normalizeCustomRule));
  const api = createAuthoringRegistry({ getSnap: () => ({environment:envView}), getSignalContext: () => ({phenologyState}) });
  const live = api.evaluateCustomRule(m.id, rows[0]);
  assert.equal(live.active,true);assert.equal(live.weight,0.4);assert.equal(live.results.length,2);
  const domain=createManifestDomain(manifest);
  const entries=domain.worldbook.parseEntries([bookRow('青叶',{axes:{temp:[20,26],moist:[60,70],magic:[70,80]}},'rules'),bookRow('越界',{axes:{temp:[30,35]}},'rules')]);
  assert.deepEqual(domain.evaluate({envView,catalog:{all:entries}}).pickedIds,['青叶']);
  const weighted=domain.worldbook.parseEntries([bookRow('低权重',{weight:0.000001}),bookRow('高权重',{weight:1000})]);
  assert.deepEqual(domain.evaluate({envView,catalog:{all:weighted}}).pickedIds,['高权重']);
  assert.deepEqual(domain.evaluate({envView,catalog:{all:weighted},poolPolicy:{mutedIds:['高权重']}}).pickedIds,['低权重']);
});

test('workshop tags preserve manifest UID, prefix and worldbook scoping',()=>{
  const source=manifestRow(manifest);
  const tagged={...source,comment:undefined,name:`[WS] [工坊] ${source.comment}`,_world:'工坊书'};
  const definitions=readDomainManifests([tagged,{...tagged,uid:1,_world:'未授权书'}]);
  const definition=definitions.get(manifest.id);
  assert.equal(definition.book,'工坊书');
  const domain=createManifestDomain(definition);
  const raw=bookRow('青叶',{weight:0.4});
  const entry={...raw,comment:`[WS]${raw.comment}`,_world:tagged._world};
  const unknown = {comment:'[WS][DLC][其他][说明]',content:'普通说明',_world:tagged._world};
  assert.deepEqual(domain.worldbook.parseEntries([tagged,entry,unknown,{...entry,_world:'其他书'}]).map(row=>row.name),['青叶']);
});

test('resource and manifest persistence retain distinct record shapes, profiles and floor deduplication', () => {
  const { createW3ResourcePersistence } = require('../src/domainPersistence');
  const domain = createManifestDomain({...manifest,persistence:{profile:'picked'}});
  const { journalReducer, initialState } = domain.persistence;
  const [event] = domain.collectTurnEvents({turnCtx:{msgId:2,slot:3,siteKey:'site'},evalResult:{pickedIds:['a']}});
  const first = journalReducer(initialState,event);
  assert.deepEqual(first.picked,[{entryId:'a',originFloor:2,slot:3,siteKey:'site'}]);
  assert.equal(journalReducer(first,event),first);
  assert.equal(journalReducer(first,{...event,originFloor:3}).picked.length,2);
  assert.equal(createManifestDomain(manifest).persistence,undefined);
  assert.throws(() => createManifestDomain({...manifest,persistenceProfile:'bad'}), /Unsupported persistence profile/);
  for (const id of ['material','plant']) {
    const resource = createW3ResourcePersistence(id);
    const row = {domain:id,entryId:'a',floor:0};
    const state = resource.journalReducer(resource.initialState,row);
    assert.deepEqual(state.seen,['a']);
    assert.deepEqual(state.records,[{entryId:'a',originFloor:0,slot:null,siteKey:null}]);
    assert.equal(resource.journalReducer(state,row),state);
    assert.equal(resource.journalReducer(state,event),state);
    assert.equal(createW3ResourcePersistence(id,'stateless'),undefined);
  }
});

test('coordinator uses same-turn weather, phenology and last two story texts in topological order',()=>{
  const domains=createDomainRegistry();
  const m={...manifest,enabledSignals:['upstream.weatherNames','slot.mana','context.chatKeywords']};
  const { createPhenologyDomain, computePressureSlots }=require('../src/phenology');
  const loreCatalog=require('../src/loreScanner').parseLoreEntries(require('../worldbooks/世界的世界书.json').entries);
  const snapshot=computeWorldWeather({worldTime:'复兴纪元488年-11月-30日-星期三-22:00',worldLocation:'奥古斯提姆帝国',loreCatalog});
  assert.ok(snapshot.globalPhenomena.some(e=>e.name==='魔力落潮'));
  const mana=computePressureSlots(snapshot,[]).mana.value;
  const rule={ranges:{'slot.mana':[mana,mana]},upstream:{weatherNames:['魔力落潮'],chatKeywords:['采摘']}};
  const rows=[bookRow('青叶',rule)];
  domains.ingest(rows,{}, {upsert:[createManifestDomain(m),createPhenologyDomain(),
    {id:'creature',consumes:['weather'],evaluate:()=>({})},createWeatherDomain()]});
  assert.deepEqual(domains.ordered().map(d=>d.id),['weather','creature','phenology',m.id]);
  const coordinator=createTurnCoordinator({domains,pools:{getPoolPolicy:()=>({enabled:true}),readJournal:()=>[],replay:()=>({})}});
  const run=(chatHistory,snap=snapshot)=>coordinator.evaluateDomains({msgId:5,chatHistory},snap.environment,[],{},snap).outputs[m.id].pickedIds;
  assert.deepEqual(run([{role:'user',id:4,mes:'我去采摘'},{role:'assistant',id:5,mes:'山路开阔'}]),['青叶']);
  assert.deepEqual(run([{role:'user',id:3,mes:'采摘'},{role:'assistant',id:4,mes:'过路'},{role:'user',id:5,mes:'歇息'},{role:'user',id:6,mes:'采摘'}]),[]);
  assert.deepEqual(run([{role:'assistant',id:5,mes:'<thinking>采摘</thinking>走过'}]),[]);
  assert.deepEqual(run([{role:'user',id:5,mes:'我没有工具，还是决定采摘。'}]),['青叶']);
  assert.deepEqual(run(['我去采摘'],{...snapshot,globalPhenomena:[]}),[]);
  domains.ingest([bookRow('青叶',{...rule,ranges:{'slot.mana':[mana+1,mana+1]}})]);
  assert.deepEqual(run(['我去采摘']),[]);
  domains.ingest(rows,{}, {upsert:[createManifestDomain({...m,label:'新药草'})]});
  assert.equal(domains.getDescriptor(m.id).label,'新药草');
  assert.throws(()=>domains.ingest(rows,{}, {upsert:[createManifestDomain({...m,dependsOnDomains:['nonexistent']})]}),/Unknown dependency/);
  assert.equal(domains.getDescriptor(m.id).label,'新药草');
  assert.deepEqual(run(['我去采摘']),['青叶']);
});

test('historical creature book populates all five tiers; new labels take precedence over legacy labels',()=>{
  assert.deepEqual(CREATURE_RARITIES,['常见','偶见','罕见','奇珍','传说']);
  assert.deepEqual(Object.values(RARITY_BASE),[1,0.5,0.22,0.08,0.03]);
  for(const [a,b] of Object.entries({少见:'偶见',稀有:'罕见',珍稀:'奇珍',极罕见:'奇珍',神话:'传说'}))assert.equal(normalizeCreatureRarity(a),b);
  const raw=require('./historical-worldbooks').readHistoricalWorldbook('creature');
  assert.equal(Object.values(raw.entries).filter(row=>/^\s*稀有度\s*[:：]/m.test(row.content)).length,0);
  const rows=parseCreatureEntries(raw);
  assert.equal(rows.length,112);
  assert.deepEqual(CREATURE_RARITIES.map(t=>rows.filter(row=>row.rarityLabel===t).length),[33,44,20,4,11]);
  assert.ok(rows.every(row=>row.rarityBase===RARITY_BASE[row.rarityLabel]));
  const apex=rows.find(row=>row.name==='熔岩地龙');
  assert.deepEqual([apex.lifeLevel.max,apex.lifeLevel.exceptionalMax,apex.rarityLabel],[3,4,'奇珍']);
  const [entry]=parseCreatureEntries([{comment:'[魔物]样例',content:'样例:\n  栖息地：某地\n  生态频度：少见\n  罕见度：稀有\n  稀有度：神话'}]);
  assert.equal(entry.rarityLabel,'偶见');assert.equal(entry.habitat,'某地');
});
