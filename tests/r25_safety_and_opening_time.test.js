const { test } = require('node:test');
const assert = require('node:assert/strict');
const { REGIONS, resolveLocation } = require('../src/regions');
const { buildStandardEnvironment, buildSubRegionLocInfo, stepSiteSafety, resolveSafetySite, buildBlackboardBase, sealStandardEnvironmentView } = require('../src/envKernel');

const siteView = (raw, overrides) => buildStandardEnvironment({ location: resolveLocation(raw), base:{kind:'clear'}, time:{totalSlots:100} }, overrides);
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-8, `${a} ≠ ${b}`);

test('53 subregions and named settlements share an equilibrium without turning the wild into a city', () => {
  assert.equal(REGIONS.flatMap(r=>r.subRegions.map(s=>buildStandardEnvironment({location:buildSubRegionLocInfo(r,s)}))).filter(v=>Number.isFinite(v.ecology.safetyEquilibrium)).length,53);
  for (const [raw, eq, mode] of [
    ['奥古斯提姆帝国-艾瑟嘉德',98,'city'], ['渡鸦港',90,'city'], ['奥古斯提姆帝国-红丘省-农垦旷野',80,'wild'],
    ['奥古斯提姆帝国-驰原省-索莱尔古战场',71,'wild'], ['奥古斯提姆帝国-驰原省-古战场-房间',79,'wild'],
    ['悲鸣沼泽-骸响之都',27,'city'], ['悲鸣沼泽-黑沼镇',27,'city'], ['悲鸣沼泽-黑沼镇-深沼',17,'wild'],
    ['龙骨丘陵',17,'wild'], ['放逐之地',10,'wild'], ['永冻冰原',22,'wild'], ['卢森提亚',88,'city'],
    ['圣都主峰圣域',68,'city'], ['巡天王庭',74,'wild'], ['巡天巨兽背上',88,'city'], ['潮汐王座外环城区',84,'city'],
    ['潮汐王座',100,'sanctuary'], ['潮汐王座-漂流环礁海面',74,'wild']
  ]) {
    const v=siteView(raw);
    assert.deepEqual([v.ecology.safetyEquilibrium,v.axes.safety,v.ecology.gateMode],[eq,eq,mode],raw);
    const low=siteView(raw,{axes:{safety:0}});
    assert.equal(low.ecology.habitatSafety,mode==='sanctuary'?100:mode==='city'?eq-18:0,raw);
    assert.equal(low.ecology.maxSize,v.ecology.maxSize,raw);
    assert.equal(low.ecology.gateMode,mode,raw);
  }
});

test('site safety recovers by world slot, replaces weather within a slot and never carries damage across sites', () => {
  const site=resolveSafetySite(resolveLocation('奥古斯提姆帝国-艾瑟嘉德'));
  const step=(slot,prior,opts={})=>stepSiteSafety({site,slot,prior,weather:{kind:'clear'},...opts});
  const disaster=step(100,null,{hasDisaster:true});
  assert.equal(disaster.core,70);
  assert.deepEqual(step(100,disaster,{hasDisaster:true}),disaster);
  assert.equal(step(100,disaster).core,98);
  const first=step(101,disaster);
  close(first.core,75.04);close(step(102,first).core,79.1728);close(step(104,disaster).core,98-28*.82**4);
  assert.equal(step(99,disaster).core,98);
  assert.equal(step(101,{...disaster,core:NaN}).core,98);
  assert.equal(step(101,{...disaster,key:'other'}).core,98);
  const v=siteView('奥古斯提姆帝国-艾瑟嘉德');
  const patched=sealStandardEnvironmentView(v,[{safetyDelta:-68,habitatSafetyDelta:-100,gateModeOverride:'wild'}]);
  assert.deepEqual([patched.axes.safety,patched.ecology.habitatSafety,patched.ecology.gateMode],[30,80,'city']);
  const board=msgId=>buildBlackboardBase({snapshot:{environment:v,msgId},history:[{msgId:1,safetyState:disaster},{msgId:2,safetyState:{...disaster,core:0,slotBase:28}}]});
  assert.equal(board(2).base.environment.axes.safety,98);
  const fragile=resolveSafetySite(resolveLocation('放逐之地'));
  const capped=stepSiteSafety({site:fragile,slot:100,hasDisaster:true});
  assert.equal(capped.core,0);
  assert.equal(stepSiteSafety({site:fragile,slot:100,prior:capped}).core,10);
  close(stepSiteSafety({site:fragile,slot:101,prior:capped}).core,1.8);
});

const { advancePressure, computePressureSlots, evaluatePhenology } = require('../src/phenology');
const { parsePhenomenaEntries, evaluatePhenomenaRule, phenoParseCrossTickEffects } = require('../src/phenologyRuleEngine');
const { parseCreatureEntries } = require('../src/creatures');
const card = content => parsePhenomenaEntries([{comment:'[现象][验收]',content}])[0];

test('imbalance responds to severe weather but not physical danger or ordinary weather', () => {
  const location=resolveLocation('龙骨丘陵'), region=REGIONS.find(r=>r.id===location.regionId);
  const delta=region.subRegions.find(s=>s.id===location.subRegionId)?.axisDelta||{};
  const [t,w,m]=region.seasonal[0];
  const base={temperature:t+(delta.temp||0),moisture:w+(delta.moist||0),mana:m+(delta.magic||0),intensity:100};
  const view=(slot,kind,hasDisaster,safety)=>buildStandardEnvironment({location,time:{totalSlots:slot},axes:{...base,safety},base:{kind},hasDisaster});
  const run=(kind,disaster=false,encounterBand=0,safety=17)=>computePressureSlots({environment:view(200,kind,disaster,safety),encounterBand},
    Array.from({length:84},(_,i)=>({snapshot:{environment:view(116+i,kind,disaster,safety)},encounterBand}))).imbalance.value;
  for(const kind of ['clear','mist','rain_light','rain','wind','snow'])for(const band of [0,1,2,3]){
    assert.equal(run(kind,false,band),0);
    assert.equal(run(kind,false,band,100),0);
  }
  assert.ok(run('storm')>65);
  assert.ok(run('storm',true)>82);
  assert.equal(run('storm',true,3),run('storm',true));
  const stagnant={id:'imbalance',value:0};
  let gap=stagnant, calm=stagnant;
  for(let i=0;i<120;i++) {
    gap=advancePressure(gap,.10,0).state;
    calm=advancePressure(calm,0,0).state;
  }
  const q=1-.045-1.05/155;
  assert.equal(calm.value,0);close(gap.value,1.05*(1-q**120)/(1-q));
  const weathered={id:'imbalance',value:60};
  assert.ok(advancePressure(weathered,.6,.28-.22,{localGrace:true}).state.value<advancePressure(weathered,.6,.28).state.value);
  close(advancePressure({id:'imbalance',value:50},0,-.22,{localGrace:true}).state.value,38.25);
  close(advancePressure({id:'imbalance',value:50},0,0).state.value,47.75);
  for (const [tier,role,habits,band] of [[1,'predator','捕食',0],[2,'predator','捕食',1],[4,'predator','捕食',2],[6,'predator','凶兽',3],
    [6,'herbivore','温顺',0],[6,'','不捕食其他生物，常被捕食',0]]) {
    const [entry]=parseCreatureEntries([{comment:'[魔物][验收]',content:`真名：验收\n生命层级：第${tier}层级\n生态与习性：${habits}\n<%# astaria-creature-rules:v1 ${JSON.stringify({trophicRole:role})} %>`}]);
    assert.equal(entry?.encounterBand,band,`${tier}/${role}/${habits}`);
  }
  const exceptional=parseCreatureEntries([{comment:'[魔物][验收]',content:'真名：验收\n生命层级：第二层级；首领第六层级\n生态与习性：掠食猎手'}])[0];
  assert.equal(exceptional.encounterBand,1);
  assert.equal(exceptional.lifeLevel.exceptionalMax,6);
});

test('author safety gates are inclusive, independent of pressure and distinguish defaults from explicit prerequisites', () => {
  const check=(entry,safety,kind='clear',slots={})=>{
    const view=siteView('奥古斯提姆帝国-艾瑟嘉德',{base:{kind,icon:'sand_heat'},axes:{safety,intensity:kind==='storm'?100:0}});
    return evaluatePhenomenaRule(entry,{view,location:view.location,tags:new Set(view.location.siteTags),signals:{weatherNames:[]}},slots);
  };
  for(const [line,lo,hi] of [['安稳(>=65)',65,100],['尚可（≥50）',50,100],['动荡(<=55)',0,55],['高危(<=40)',0,40],['[2.5,75]',2.5,75],['>=0',0,100],['<=100',0,100]]) {
    const entry=card(`安全度：${line}\n现象分类：良性\n景象：晴`);
    assert.deepEqual(entry.rule.slotGates,[]);
    for(const value of [lo,hi,lo-.01,hi+.01].filter(v=>v>=0&&v<=100)) {
      const actual=check(entry,value);
      assert.equal(actual.active,value>=lo&&value<=hi,line);
      assert.equal(actual.safetyGate.value,value);
      assert.doesNotMatch(actual.cue,/应排除/);
    }
  }
  const privateCard=card('不具名手记：应排除\n安全度：>=50\n景象：晴');
  assert.equal(privateCard.travelerNote,'应排除');
  assert.doesNotMatch(check(privateCard,60).cue,/应排除/);
  const authored=card('安全度：[20,60]\n<%# astaria-phenology-rules:v1 {"safetyMin":null,"safetyMax":40} %>');
  assert.equal(check(authored,0).active,true);
  assert.equal(check(authored,40.01).active,false);
  const structural=card('<%# astaria-phenology-rules:v1 {"safetyMin":65} %>');
  assert.equal(check(structural,65).active,true);assert.equal(check(structural,64.99).active,false);
  const cond=card('出现条件：安全度：[22,32]，风沙/暴雪');
  assert.equal(check(cond,25,'storm').active,true);assert.equal(check(cond,33,'storm').active,false);
  const {createAuthoringRegistry}=require('../src/authoringRegistry');
  const snap=computeWorldWeather({worldLocation:'艾瑟嘉德',worldTime:'488年4月10日'});
  const studio=createAuthoringRegistry({},()=>{},()=>snap,()=>null);
  const draft=studio.evaluateDraftLive('phenology',{name:'验收',content:'景象：雨后林木',rule:{safetyMax:0}},{safety:0});
  assert.equal(draft.safetyGate.value,0);assert.equal(draft.active,true);assert.ok(snap.environment.axes.safety>0);
  for(const invalid of ['[-1,30]','[80,20]','安稳(>=60)','NaN']) {
    const actual=check(card(`安全度：${invalid}`),70);
    assert.equal(actual.active,false);assert.equal(typeof actual.ruleError,'string');
  }
  assert.equal(check(card('现象分类：良性\n安全度：高危'),20,'storm').active,true);
  assert.equal(check(card('现象分类：良性\n关联趋势：失衡·渐浓'),20,'storm',{imbalance:75}).active,true);
  const sand=card('现象分类：良性\n安全度：不限\n出现条件：沙暴\n关联趋势：魔力·不限');
  assert.equal(check(sand,20,'storm').active,true);assert.equal(check(sand,20,'clear').active,false);
  const inferred=card('现象分类：良性\n关联趋势：平稳（说明含 炽暖/失衡）\n出现条件：排除太阳雨');
  assert.equal(check(inferred,20).active,false);assert.equal(check(inferred,80).active,true);
  assert.deepEqual(card('关联趋势：炽暖 / 严寒·未盛').rule.slotGates.map(g=>[g.slot,g.max]),[['heat',65],['cold',65]]);
  assert.deepEqual(phenoParseCrossTickEffects('安全度·回落／失衡·大幅抬升 / 不存在·上浮').map(e=>[e.axis,e.offset]),[['axis.safety',-8],['slot.imbalance',28]]);
});

test('only a real pick creates a once-only safety aftermath that rewinds with its floor', () => {
  const view=siteView('奥古斯提姆帝国-艾瑟嘉德');
  const snapshot={environment:view};
  const entry=card('安全度：>=0\n现象烈度：剧烈\n跨槽改写：安全度·大幅回落 / 魔力·抬升');
  const pick=(msgId,opts={})=>evaluatePhenology(snapshot,[],null,{all:[entry]},{turnCtx:{msgId},pickRoll:0,...opts});
  const effects=pick(1).crossTickEffects;
  assert.equal(effects[0]?.offset,-22);
  assert.notEqual(effects[0]?.id,pick(2).crossTickEffects[0]?.id);
  for(const silent of [{pickRoll:.999},{turnCtx:{msgId:1,pureChassisMode:true}}])assert.deepEqual(pick(1,silent).crossTickEffects,[]);
  const floor={msgId:1,snapshot,safetyState:buildBlackboardBase({snapshot:{...snapshot,msgId:1}}).safetyState,crossTickEffects:effects};
  const board=(msgId,history,environment=view)=>buildBlackboardBase({snapshot:{environment,msgId},history});
  assert.equal(board(1,[floor]).base.environment.axes.safety,98);
  const hit=board(2,[floor]);
  assert.equal(hit.base.environment.axes.safety,76);
  assert.equal(hit.base.pressure.mana,14);
  assert.equal(readSignalValue('axis.safety',{blackboard:hit}),76);
  assert.equal(readSignalValue('ecology.habitatSafety',{blackboard:hit}),80);
  assert.equal(readSignalValue('slot.mana',{blackboard:hit}),14);
  const hitFloor={msgId:2,snapshot,safetyState:hit.safetyState};
  assert.equal(board(3,[floor,hitFloor]).base.environment.axes.safety,76);
  close(board(3,[floor,hitFloor],{...view,time:{...view.time,totalSlots:101}}).base.environment.axes.safety,79.96);
  assert.equal(board(2,[]).base.environment.axes.safety,98);
  assert.equal(board(2,[floor],siteView('渡鸦港')).base.environment.axes.safety,90);
  assert.equal(board(2,[floor],{...view,time:{...view.time,totalSlots:109}}).base.environment.axes.safety,98);
  assert.equal(board(2,[{...floor,encounterBand:2,crossTickEffects:[]}]).base.environment.axes.safety,91);
  assert.equal(evaluatePhenology(snapshot,[],null,{all:[{...entry,disabled:true}]},{turnCtx:{msgId:1},pickRoll:0}).crossTickEffects.length,0);
  assert.equal(evaluatePhenology(snapshot,[],null,{all:[entry]}).crossTickEffects.length,0);
});

const { parseWorldTime, deriveSeededOpeningTime, resolveOpeningTime, addDays, getCelestialState } = require('../src/calendar');
const { createHostReaders } = require('../src/hostResolver');
const { computeWorldWeather, computeRegionSubRegions } = require('../src/engine');
const { computeRawContinentalEnvironment } = require('../src/envKernel');
const { buildPromptText, saveWeatherToChat, getRealismTokenStats } = require('../src/bridge');

test('the permissive calendar parses whole values and keeps the world slot and weekday rules',()=>{
  const valid=[['复兴纪元488年-3月-15日-星期一-14:00',488,3,15,14,0,'一'],['488年7月8日 清晨',488,7,8,7,0],
    ['旧纪元489年/1月/20日/周天/09：05',489,1,20,9,5,'日'],['489年1月20日',489,1,20,13,0],
    ['1年1月1日子夜',1,1,1,0,0,'一'],['1年1月2日上午',1,1,2,9,0,'二'],['488.11.02 周五 18:30（海上）',488,11,2,18,30,'五'],
    ['488/4/3·正午',488,4,3,12,0],['488 4 3 午间',488,4,3,13,0],['复兴纪元488年·5月·31日 星期天 深夜',488,5,31,23,0,'日'],
    ['12月31日 傍晚(注)',488,12,31,18,0],['488年8月2日黄昏',488,8,2,18,0],['488年8月2日下午',488,8,2,15,0],['488年8月2日夜晚',488,8,2,21,0]];
  for(const [text,y,m,d,h,min,w] of valid) {
    const t=parseWorldTime(text);
    assert.deepEqual([t?.year,t?.month,t?.day,t?.hour,t?.minute],[y,m,d,h,min],text);
    assert.equal(t.canonicalDay,Math.min(d,30));
    if(w)assert.equal(t.weekdayChar,w);
  }
  for(const text of ['', '未知','随机','深秋','12月','0年1月1日','488年0月1日','488年13月1日','488年1月0日','488年1月32日',
    '488年1月1日24:00','488年1月1日12:60','488年1月1日周八12:00','488年1月1日（未闭合','488年1月1日附近',
    '我梦见488年1月1日12:00','复兴纪元-1年1月1日','99999999999999999年1月1日','4881231'])assert.equal(parseWorldTime(text),null,text);
  const last=parseWorldTime('488年12月31日周六夜晚');
  assert.equal(last.festival,'神恩日');
  const next=addDays(last,1);
  assert.deepEqual([next.year,next.month,next.day,next.weekdayChar,next.totalSlots-last.totalSlots],[489,1,1,'日',4]);
  assert.equal(getCelestialState(parseWorldTime('488年4月3日11:29')).skyClockWindow,false);
  assert.equal(getCelestialState(parseWorldTime('488年4月3日11:30')).skyClockWindow,true);
});

test('seeded openings are stable, cover the full year and drive every forecast from the same date',()=>{
  const months=Array(12).fill(0),days=Array(30).fill(0),grid=Array(360).fill(0),periods={morning:0,noon:0,dusk:0,night:0};
  for(let i=0;i<36000;i++){
    const t=deriveSeededOpeningTime(`r25-${i}`);
    months[t.month-1]++;days[t.day-1]++;grid[(t.month-1)*30+t.day-1]++;periods[t.periodId]++;
  }
  assert.ok(months.every(n=>Math.abs(n/3000-1)<=.12));assert.ok(days.every(n=>Math.abs(n/1200-1)<=.12));
  assert.ok(grid.every(n=>n>0));
  Object.values(periods).forEach((n,i)=>assert.ok(Math.abs(n/36000-[.35,.30,.20,.15][i])<=.02));
  const t=deriveSeededOpeningTime('astaria-default');
  assert.deepEqual([t.month,t.day,t.hour],[9,19,8]);
  assert.deepEqual(t,deriveSeededOpeningTime('astaria-default'));
  for(let i=0;i<300;i++)for(const [index,hint] of ['初春','盛夏','深秋','隆冬'].entries())assert.equal(deriveSeededOpeningTime(`s${i}`,hint).seasonIndex,index);
  assert.equal(deriveSeededOpeningTime('seed',12).month,12);
  const snap=computeWorldWeather();const raw=computeRawContinentalEnvironment();
  assert.deepEqual(snap.time,t);assert.deepEqual(raw.time,t);
  assert.equal(snap.timeSource,'seed-fallback');assert.equal(snap.environment.timeSource,'seed-fallback');
  assert.equal(buildBlackboardBase({snapshot:snap}).base.environment.timeSource,'seed-fallback');
  assert.deepEqual(computeRegionSubRegions('augustium'),computeRegionSubRegions('augustium',{time:t}));
  assert.deepEqual(snap.currentRegion.forecast,computeWorldWeather({worldTime:t.raw}).currentRegion.forecast);
});

test('host opening reads trust valid message then chat, never future or hidden prose, and never write MVU',()=>{
  let state={stat_data:{世界:{时间:'488年4月3日'},事件:{信号:['chat']}}};
  let msg={世界:{时间:'未知',地点:'渡鸦港'},事件:{信号:[]}};
  let list=[{role:'system',message:'日期：488年11月30日'},{role:'assistant',message:'日期：488年3月10日'},{role:'user',message:'日期：488年5月11日'}];
  const h={getLastMessageId:()=>2,getVariables:opt=>opt.type==='chat'?state:{variables:{stat_data:msg}},getChatMessages:()=>list};
  const readers=createHostReaders(h);
  assert.equal(readers.readStatData(2).世界.时间,'488年4月3日');
  assert.deepEqual(readers.readStatData(2).事件,{信号:[]});
  assert.equal(readers.readStatData(2).世界.地点,'渡鸦港');
  msg={世界:{时间:'489年1月3日'}};
  assert.equal(readers.readStatData(2).世界.时间,'489年1月3日');
  assert.equal(readers.readStatData(0,{historical:true}).世界.时间,'489年1月3日');
  msg={};
  assert.equal(readers.readStatData(0,{historical:true}).世界?.时间,undefined);
  assert.equal(readers.getOrCreateSeed(),'astaria-default');assert.equal(readers.getOrCreateSeed(),'astaria-default');
  assert.equal(readers.readOpeningHint(1).time.month,3);assert.equal(readers.readOpeningHint(2).time.month,5);
  list=[{role:'assistant',message:'<thinking>开局日期：488年4月20日</thinking> 我梦见488年3月2日。经过春风城。'},
    {role:'user',message:'/ooc 日期：488年9月2日'},{role:'user',message:'季节：隆冬'},{role:'assistant',message:'日期：488年8月8日'}];
  assert.equal(readers.readOpeningHint(1),null);
  const winter=resolveOpeningTime({seed:'r25',hint:readers.readOpeningHint(3)});
  assert.deepEqual([winter.time.seasonIndex,winter.timeSource,winter.timeProvisional],[3,'chat-hint',true]);
  list=[{role:'assistant',message:'日期：488年3月1日'},{role:'user',message:'不是这个日期。月份：12月'}];
  assert.deepEqual(readers.readOpeningHint(1),{month:12});
  list=[{role:'assistant',message:'<UpdateVariable>时间：488年1月1日'},{role:'assistant',message:'日期：488年1月2日'},{role:'user',message:'前进。'}];
  assert.equal(readers.readOpeningHint(2),null);
  const failed=createHostReaders({...h,getVariables:opt=>{if(opt.type==='message')throw Error('missing MVU');return state;},insertOrAssignVariables:()=>{throw Error('write failed');}});
  assert.equal(failed.readStatData(2).世界.时间,'488年4月3日');assert.equal(failed.getOrCreateSeed(),'astaria-default');
  state={astaria_weather_seed:'saved'};assert.equal(readers.getOrCreateSeed(),'saved');
});

test('provisional dates are nonbinding in both saved prompt modes and a later stat-data date wins',()=>{
  const a=computeWorldWeather({seed:'prompt-r25',worldLocation:'渡鸦港'});
  const vars={}; const host={getVariables:()=>vars,insertOrAssignVariables:patch=>Object.assign(vars,patch)};
  for(const pureChassisMode of [false,true]) {
    const txt=buildPromptText(a,{pureChassisMode});
    assert.match(txt,/初始参考时间/);assert.match(txt,/以开局设定为准/);
    assert.doesNotMatch(txt,/系统接管声明|严禁推翻重抽|安全度|\d+\/100/);
    assert.ok(getRealismTokenStats(a,{pureChassisMode}));
  }
  assert.equal(saveWeatherToChat(host,0,a),true);
  assert.match(vars.astaria_weather_inject.text,/初始参考时间/);
  const b=computeWorldWeather({seed:a.seed,worldLocation:'渡鸦港',worldTime:'489年8月24日 上午'});
  assert.equal(saveWeatherToChat(host,1,b),true);
  assert.match(vars.astaria_weather_inject.text,/系统接管声明/);
  assert.equal(vars.astaria_weather_history[0].snapshot.timeSource,'seed-fallback');
  assert.equal(vars.astaria_weather_state.timeSource,'stat-data');
  assert.equal(vars.astaria_weather_history[1].snapshot.environment.timeProvisional,false);
  assert.notEqual(vars.astaria_weather_history[0].snapshot.time.totalSlots,b.time.totalSlots);
});

const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createChatVarVault } = require('../src/storageAdapter');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createWeatherDomain } = require('../src/engine');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createCreatureDomain, computeCreaturePool } = require('../src/creaturePool');
const { readSignalValue } = require('../src/domainSignals');

function runtimeFixture() {
  const vars={astaria_weather_seed:'prompt-r25'};
  const messages=[{role:'assistant',message:'站在渡鸦港。'}];
  const mvu=[{世界:{地点:'渡鸦港',时间:'随机'}}];
  let writes=0,fail=false;
  const h={getLastMessageId:()=>messages.length-1,getChatMessages:()=>messages,
    getVariables:opt=>opt.type==='chat'?vars:{stat_data:mvu[opt.message_id]},
    insertOrAssignVariables(patch){ if(fail)throw Error('r25 transaction failed');writes++;Object.assign(vars,patch); }};
  const vault=createChatVarVault(h);
  const domains=createDomainRegistry();
  const phenologyExtensions=createPhenologyExtensions();
  for(const spec of [createWeatherDomain(),createCreatureDomain(),createPhenologyDomain(phenologyExtensions)])domains.registerDomain(spec);
  domains.ingest([]);
  const pools=createPoolCodexService(domains,vault.host);
  const injection={renderAll(_turn,_env,outputs){return {patch:{astaria_weather_inject:outputs.weather.prompt.meta?{
    ...outputs.weather.prompt.meta,text:outputs.weather.prompt.text}:outputs.weather.prompt},breakdown:{}};},publishBreakdown(){},
    ensureBridgeWorldbookSlots:async()=>({ok:true})};
  const coordinator=createTurnCoordinator({domains,pools,injection,estimateTokens:()=>0});
  const state={creature:{entries:[]},catalog:domains.getCatalog('weather'),lastScanAt:Date.now(),bridgeResult:{ok:true}};
  const readerHost=vault.host;
  const runtime=createTurnRuntime({h:readerHost,STATE:state,chatVars:vault,domains,pools,injection,coordinator,
    environmentExtensions:createEnvironmentExtensionRegistry(),phenologyExtensions,prefsStore:{snapshot:()=>({}),get:()=>false},
    readers:createHostReaders(readerHost),isActive:()=>true});
  return {h,state,vars,messages,mvu,runtime,domains,writes:()=>writes,fail:value=>{fail=value;}};
}

test('runtime commits one resolved view, rewinds history and reconstructs the saved opening forecast without writes',async()=>{
  const f=runtimeFixture();
  const tick=()=>f.runtime.syncLatest(false,{skipCodex:true});
  const a=await tick();
  assert.equal(a.timeSource,'seed-fallback');
  assert.match(f.vars.astaria_weather_inject.text,/初始参考时间/);
  const safety=a.environment.axes.safety;
  assert.equal(f.vars.astaria_weather_state.environment.axes.safety,safety);
  assert.equal(f.vars.astaria_weather_history[0].snapshot.environment.axes.safety,safety);
  assert.equal(f.domains.getEvaluatedState('weather').environment.axes.safety,safety);
  assert.equal(readSignalValue('axis.safety',{envView:a.environment}),safety);
  f.messages.push({role:'user',message:'前进。'});f.mvu.push({世界:{地点:'白港',时间:'489年8月24日 上午'}});
  const b=await tick();assert.equal(b.timeSource,'stat-data');assert.notEqual(a.time.totalSlots,b.time.totalSlots);
  assert.match(f.vars.astaria_weather_inject.text,/系统接管声明/);
  const before=f.writes();const old=f.runtime.astariaApi.store.getFloorSnapshot(0);
  assert.equal(f.writes(),before);
  assert.deepEqual([old.time,old.seed,old.timeSource,old.timeProvisional],[a.time,a.seed,a.timeSource,a.timeProvisional]);
  assert.deepEqual(old.currentRegion.forecast,a.currentRegion.forecast);
  assert.deepEqual(old.forecastNext,a.forecastNext);assert.deepEqual(old.upcomingCelestial,a.upcomingCelestial);
  assert.equal(old.environment.axes.safety,safety);
  assert.deepEqual(await tick(),b,'same-floor refresh should be deterministic');
  f.fail(true);f.mvu[1].世界.时间='489年8月25日';
  await assert.rejects(tick,/r25 transaction failed/);
  assert.equal(f.runtime.astariaApi.store.getSnapshot().time.day,24);
  assert.equal(f.vars.astaria_weather_history.at(-1).snapshot.time.day,24);
  f.fail(false);f.runtime.invalidateCreatureFloor(1);f.messages.pop();f.mvu.pop();
  assert.deepEqual(await tick(),a);
  assert.deepEqual(f.vars.astaria_weather_history.map(row=>row.msgId),[0]);
  assert.equal(f.vars.stat_data,undefined);
  f.vars.astaria_weather_history=Array.from({length:120},(_,i)=>({...f.vars.astaria_weather_history[0],msgId:i}));
  f.messages.push(...Array.from({length:120},()=>({role:'user',message:'前进。'})));
  f.mvu[120]={世界:{地点:'渡鸦港',时间:'随机'}};
  await tick();assert.equal(f.vars.astaria_weather_history.length,120);assert.equal(f.vars.astaria_weather_history[0].msgId,1);
});

test('physical creature caps ignore safety shocks; encounter IDs and bands never drive imbalance',()=>{
  const entries=parseCreatureEntries(require('../worldbooks/世界的世界书.json'));
  const historical=parseCreatureEntries(require('./historical-worldbooks').readHistoricalWorldbook('creature'));
  assert.equal(historical.find(e=>e.name==='森冕巨鹿').encounterBand,0,'defending itself from predators does not make a herbivore a predator');
  assert.equal(historical.find(e=>e.name==='骨翼亡兽').encounterBand,2);
  for(const [loc,mode,rate] of [['悲鸣沼泽-黑沼镇','city',4],['悲鸣沼泽-黑沼镇-深沼','wild',34],['潮汐王座','sanctuary',0]]) {
    const s=computeWorldWeather({worldTime:'复兴纪元488年-4月-15日-星期一-22:00',worldLocation:loc});
    for(const safety of [0,100]) {
      const v=require('../src/envKernel').projectSiteSafety(s.environment,safety);
      const result=computeCreaturePool(entries,{...s,environment:v},{enabled:true,msgId:8});
      assert.equal(result.poolGateMode,mode);
      assert.equal(result.poolGatePct,rate);
      if(mode==='city') {
        const large=result.rows.filter(row=>['large','colossal'].includes(row.entry.sizeClass));
        assert.ok(large.length>0,'the real catalog must exercise the physical size cap');
        assert.ok(large.every(row=>row.weight===0));
      }
    }
  }
  const v=siteView('龙骨丘陵');
  const snapshot={environment:v};const sample={msgId:2,snapshot,encounterBand:2};
  const a=computePressureSlots(snapshot,[sample],null,{msgId:4}).imbalance.value;
  const b=computePressureSlots(snapshot,[sample,{msgId:3,snapshot,encounterBand:0}],null,{msgId:4}).imbalance.value;
  const c=computePressureSlots(snapshot,[{msgId:3,snapshot,creaturePicked:['old-id']}],null,{msgId:4}).imbalance.value;
  assert.equal(a,b);assert.equal(b,c);
});
