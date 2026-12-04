'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const pheno=require('../src/phenology');const {parsePhenomenaEntries,evaluatePhenomenaRule}=require('../src/phenologyRuleEngine');
const {computeWorldWeather}=require('../src/engine');const {parseLoreEntries}=require('../src/loreScanner');
const {createPhenologyDomain,createPhenologyExtensions,evaluatePhenology}=pheno;
const {buildPromptResult,saveWeatherToChat,readWeatherHistory}=require('../src/bridge');
const worldbook=require('../worldbooks/[DLC][现象][世界现象].json');
const catalog={all:parsePhenomenaEntries(worldbook)};
const snapshot=computeWorldWeather({seed:'r1-contract',worldTime:'复兴纪元488年-6月-15日-星期三-14:00',worldLocation:'诺斯加德-白港',loreCatalog:parseLoreEntries([])});
const site={location:snapshot.environment.location,season:1,tags:new Set(),view:{...snapshot.environment,axes:{...snapshot.environment.axes,safety:80,intensity:20},weather:{kind:'clear'},time:{...snapshot.environment.time,month:6,periodId:'noon'}}};

test('R1 constants and 0..100 versus 0..155 clamps',()=>{
 assert.equal(pheno.PRESSURE_CAP,155);assert.equal(pheno.SLOT_VALUE_MAX,155);assert.equal(pheno.SLOT_DYNAMICS.heat.gain,11.2);
 assert.deepEqual(pheno.RELEASE_DAMPING,{severe:.55,extreme:.38});
 for(const [v,a,s] of [[-1,0,0],[100,100,100],[155,100,155],[Infinity,0,0],[NaN,0,0]]){assert.equal(pheno.clampAxis100(v),a);assert.equal(pheno.clampSlotValue(v),s);}
});

test('pressure replays deterministically and accepts old or standard snapshots',()=>{
 const history=Array.from({length:12},(_,i)=>({msgId:i,snapshot:{...snapshot,time:{...snapshot.time,totalSlots:snapshot.time.totalSlots-12+i}}}));
 const first=pheno.computePressureSlots(snapshot,history),again=pheno.computePressureSlots(snapshot,history);assert.deepEqual(first,again);
 const old={...snapshot};delete old.environment;assert.deepEqual(Object.keys(first),Object.keys(pheno.computePressureSlots(old,history)));
 assert.ok(Object.values(first).every(x=>x.value>=0&&x.value<=155));
});

test('legacy pressure readings derive blue moon tides from date unless explicit flags are present',()=>{
 for (const [day, manaTide, manaEbb] of [[15,true,false],[16,true,false],[1,false,true],[30,false,true],[17,false,false]]) {
  const actual = computeWorldWeather({seed:'r1-contract',worldTime:`488年6月${day}日 14:00`,worldLocation:'白港'});
  const {celestial, ...environment} = actual.environment;
  const legacy = {...actual, celestial: undefined, environment};
  const legacyReading = pheno.replayPressure(legacy,pheno.readSite(legacy),[]).current;
  assert.deepEqual([legacyReading.manaTide,legacyReading.manaEbb],[manaTide,manaEbb]);
  const explicit = {...legacy,environment:{...environment,celestial:{blueMoon:{manaTide:false,manaEbb:false}}}};
  const explicitReading = pheno.replayPressure(explicit,pheno.readSite(explicit),[]).current;
  assert.deepEqual([explicitReading.manaTide,explicitReading.manaEbb],[false,false]);
 }
});

test('release only follows a picked severe driver; receding and supercritical valve are bounded',()=>{
 const state={id:'heat',value:100,receding:0,highStreak:0};const out=pheno.advancePressure(state,0,0,{pickedSeverity:'severe',pickedDriver:'heat',pickedMin:82});
 assert.ok(Math.abs(out.state.value-55.796)<1e-9);assert.equal(out.state.justReleased,true);assert.equal(out.state.receding,8);assert.equal(out.state.released,true);
 const other={id:'mana',value:100,receding:0,highStreak:0};const otherNext=pheno.advancePressure(other,0,0,{pickedSeverity:'extreme',pickedDriver:'heat',pickedMin:98});assert.equal(otherNext.state.justReleased,false);assert.equal(Object.hasOwn(other,'justReleased'),false);
 const receding={id:'heat',value:70,receding:2,highStreak:0};const recedingNext=pheno.advancePressure(receding,0,0);assert.equal(recedingNext.state.receding,1);assert.ok(recedingNext.state.value<70);
 const valve={id:'heat',value:111.99,receding:0,highStreak:2};const vent=pheno.advancePressure(valve,1.8,0);assert.equal(vent.state.supercriticalRelease,true);assert.equal(vent.state.highStreak,0);assert.ok(vent.state.value<112);
 let reached=false;const steady={id:'heat',value:0,receding:0,highStreak:0};for(let i=0;i<40;i++){const next=pheno.advancePressure(steady,1.8,0).state;Object.assign(steady,next);if(steady.value>=112)reached=true;}assert.equal(reached,true);
});

test('v2 bands, unlimited ranges, weather names, aftermath and v1 fallback',()=>{
 const [entry]=parsePhenomenaEntries([{comment:'[现象][雨夜]',content:'现象分类：中性\n现象烈度：剧烈\n显现时机：雨夜\n关联趋势：主趋势：炽暖（爆发）\n出现条件：仅限夜间雨，排除太阳雨\n现象归卷：天候卷\n跨槽改写：heat × 0.76'}]);
 assert.deepEqual(entry.rule.slotGates[0],{slot:'heat',stage:'high',min:82,max:156});assert.equal(entry.volume,'天候卷');assert.equal(entry.rule.aftermath,'heat × 0.76');assert.deepEqual(entry.rule.excludeWeatherNames,['太阳雨']);
 const slots={heat:{value:100},imbalance:{value:0}};const rainy={...site,view:{...site.view,weather:{kind:'rain'},time:{...site.view.time,periodId:'night'}},signals:{weatherNames:['生之雨'],calmRegions:10}};
 assert.equal(evaluatePhenomenaRule(entry,rainy,slots).active,true);
 assert.equal(evaluatePhenomenaRule(entry,{...rainy,signals:{...rainy.signals,weatherNames:['太阳雨']}},slots).active,false);
 const [low]=parsePhenomenaEntries([{comment:'[现象][低谷]',content:'关联趋势：主趋势：魔力（低谷）'}]);assert.deepEqual(low.rule.slotGates,[{slot:'mana',stage:'custom',min:0,max:35}]);
 const [open]=parsePhenomenaEntries([{comment:'[现象][不限]',content:'关联趋势：主趋势：魔力（不限）'}]);assert.equal(evaluatePhenomenaRule(open,site,{mana:0}).active,true);
 const [legacy]=parsePhenomenaEntries([{comment:'[现象][旧卡]',content:'现象性质：好\n显现时机：魔力-低\n关联趋势：主趋势：魔力（旧说明）'}]);assert.equal(legacy.rule.slotGates[0].stage,'low');assert.equal(legacy.rule.slotGates[0].min,undefined);
});

test('weighted pick, empty outcome, cooldown, policy, pure chassis and same-floor replay',()=>{
 const [entry]=parsePhenomenaEntries([{comment:'[现象][常规]',content:'现象分类：中性\n显现时机：显现\n景象：微光'}]);entry.rule.slotGates=[];entry.rule.severity='moderate';entry.baseWeight=1;
 const env={...site.view,time:{...site.view.time,totalSlots:600}},snap={...snapshot,environment:env};
 const opts={poolPolicy:{enabled:true,modes:{},mutedIds:[]}};
 assert.equal(evaluatePhenology(snap,[],null,{all:[entry]},{...opts,pickRoll:0}).picked.id,entry.id);
 assert.equal(evaluatePhenology(snap,[],null,{all:[entry]},{...opts,pickRoll:.99}).picked,null);
 assert.equal(evaluatePhenology(snap,[],null,{all:[entry]},{...opts,pickRoll:0,turnCtx:{msgId:10,pureChassisMode:true}}).picked,null);
 const down=evaluatePhenology(snap,[],null,{all:[entry]},{poolPolicy:{enabled:true,modes:{[entry.id]:'down'}},pickRoll:0});assert.equal(down.picked.id,entry.id);
 const recent=[{msgId:9,phenomenaPicked:[entry.id],snapshot:{...snap,time:{...snap.time,totalSlots:596}}}];
 const cooled=evaluatePhenology(snap,recent,null,{all:[entry]},{...opts,turnCtx:{msgId:10},pickRoll:0});assert.equal(cooled.picked,null);assert.equal(cooled.cooldownRemainingSlots[entry.id],4);
 const sameFloor=[...recent,{msgId:10,phenomenaPicked:[entry.id],snapshot:snap}];assert.equal(pheno.replayPressure(snap,pheno.readSite(snap),sameFloor,null,{msgId:10,pickedEntries:[entry]}).releases.length,0);
});

test('domain sampling, prompt fallback and floor reroll boundaries',()=>{
 const domain=createPhenologyDomain(createPhenologyExtensions());const result=domain.evaluate({upstream:{creature:{}},history:[],snapshot,catalog:{all:[]},poolPolicy:{enabled:true},turnCtx:{msgId:4}});assert.equal(result.sampled,true);
 const selected=catalog.all[0];assert.ok(buildPromptResult(snapshot,{phenology:{picked:selected,active:[],sampled:true}}).text.includes(selected.name));
 assert.ok(!buildPromptResult(snapshot,{phenology:{picked:null,active:catalog.all,sampled:true}}).text.includes(catalog.all[0].name));
 const vars={},host={getVariables:()=>vars,insertOrAssignVariables:p=>Object.assign(vars,p)};const ph=catalog.all.find(e=>e.name==='麦浪成金');let seen;
 const turn={evaluate:h=>{seen=h.map(x=>x.msgId);return{outputs:{phenology:{active:[ph],picked:ph,sampled:true},creature:{enabled:false}}}},reduce:()=>({floors:{},patch:{}}),project:(_,p)=>({astaria_weather_inject:{text:p.weather.text}})};
 saveWeatherToChat(host,1,snapshot,null,null,null,turn);assert.deepEqual(readWeatherHistory(vars)[0].phenomenaPicked,[ph.id]);
 saveWeatherToChat(host,1,snapshot,null,null,null,{...turn,evaluate:h=>{seen=h.map(x=>x.msgId);return{outputs:{phenology:{active:[],picked:null,sampled:true},creature:{enabled:false}}}}});assert.deepEqual(seen,[]);assert.equal(readWeatherHistory(vars)[0].phenomenaPicked,undefined);
});
