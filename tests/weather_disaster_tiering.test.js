'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {parseLoreEntries}=require('../src/loreScanner');
const {parsePhenomenaEntries}=require('../src/phenologyRuleEngine');
const {parseCreatureEntries}=require('../src/creatures');
const {computeWorldWeather,resolvePhenomenonBaseOverride,buildLocalSurprisePlan}=require('../src/engine');
const {buildThinFloorRecord}=require('../src/bridge');
const {computePressureSlots}=require('../src/phenology');
const {buildStandardEnvironment,buildSubRegionLocInfo,simulateRegionAxes,simulateRegionAxesRange,pickBaseWeather,dateFromTotalSlots,resolveSafetySite,resolveTurnSafety}=require('../src/envKernel');
const {REGION_BY_ID,resolveLocation}=require('../src/regions');
const {parseWorldTime,getCelestialState}=require('../src/calendar');
const weatherBook=require('../worldbooks/世界的世界书.json');
const book=()=>parseLoreEntries(weatherBook.entries);
const time=parseWorldTime('复兴纪元488年-6月-8日-星期三-12:00');
assert.ok(time);
const scene=resolveLocation('奥古斯提姆-红丘省');
const cloudy={kind:'cloudy',icon:'cloudy',label:'阴天'};
const snow={kind:'snow',icon:'snow',label:'雪'};
const define=(name,text,domain='天气')=>({comment:`[DLC][${domain}][${name}]`,content:text});

function timeline(location=scene, options={}){
  const frames=Array.from({length:86},(_,i)=>{
    const date=dateFromTotalSlots(time,time.totalSlots+i-85);
    const axes={temperature:64,moisture:15,mana:90,safety:75,intensity:20,...options.axes};
    return {seed:42,location,time:date,axes,weather:cloudy,celestial:{blueMoon:{manaTide:false,manaEbb:false}}};
  });
  return {env:frames.at(-1),history:frames.slice(0,-1)};
}
function compareWeather(c, name, raw=cloudy, snapshot=timeline()){
  const {env,history}=snapshot, card=c.byName[name];
  const special={name:card.name,kind:card.tier,entry:card};
  const weather=resolvePhenomenonBaseOverride(special,raw,time,{});
  const reference=computePressureSlots({...env,weather:raw},history);
  const withHit=computePressureSlots({...env,weather,special},history);
  return {weather, reference, withHit, effects:card.rule.effects};
}

test('historical design section C enumerates 14, giving 50 effects including 13 L2 and 8 L3',()=>{
  const c=parseLoreEntries(require('./historical-worldbooks').readHistoricalWorldbook('weather').entries), hazards=c.enabled.filter(e=>e.rule.effects?.disasterTier), count=tier=>hazards.filter(e=>e.rule.effects.disasterTier===tier).length;
  assert.equal(c.enabled.length,103);
  assert.deepEqual(['L2','L3'].map(count),[13,8]);
  assert.equal(c.enabled.filter(e=>Object.keys(e.rule.effects?.slotPulses||{}).length).length,50);
  for(const name of ['史莱姆雨','瞬霜','凝露','绿闪','晚霞','云海光环'])if(c.byName[name])assert.equal(Object.values(c.byName[name].rule.effects?.slotPulses||{}).some(x=>x!==0),false,name);
  for(const [name,tier,delta] of [['大旱','L2',-18],['冻灾','L2',-22],['白霜','L3',-40],['蚀界魔力倒灌','L3',-38],['魔力干涸','L3',-34]]){
    assert.equal(c.byName[name].rule.effects.disasterTier,tier);assert.equal(c.byName[name].rule.effects.safetyDelta,delta);
  }
  assert.equal(c.byName.魔力干涸.rule.effects.slotPulses.mana,-.80);
  assert.deepEqual(c.byName.大旱.rule.effects.slotPulses,{drought:.55,heat:.26,imbalance:.32});
});

test('named weather reaches the pressure kernel in the right direction even with unchanged base weather',()=>{
  const c=book(), delta=(x,slot)=>x.withHit[slot].value-x.reference[slot].value;
  const blizzard=compareWeather(c,'暴风雪',snow); assert.equal(blizzard.weather.kind,'storm'); assert.equal(blizzard.weather.icon,'snow');
  assert.ok(delta(blizzard,'cold')>0&&delta(blizzard,'imbalance')>0);
  const hurricane=compareWeather(c,'飓风',{kind:'wind',icon:'wind',label:'起风'});assert.equal(hurricane.weather.icon,'wind');assert.ok(delta(hurricane,'drought')>=0);
  const rain={kind:'rain',icon:'rain',label:'细雨'};
  const sunshower=compareWeather(c,'太阳雨',rain);
  assert.equal(Object.values(sunshower.effects?.slotPulses||{}).some(x=>x!==0),false);
  assert.equal(sunshower.weather,rain);assert.equal(delta(sunshower,'imbalance'),0);
  const storm={kind:'storm',icon:'rain',label:'暴雨'};
  assert.ok(delta(compareWeather(c,'翠雷',storm),'imbalance')<0);
  assert.ok(delta(compareWeather(c,'暖雪',snow),'cold')<0);
  assert.equal(compareWeather(c,'瞬霜',cloudy).weather,cloudy);
  assert.ok(delta(compareWeather(c,'魔力落潮'),'mana')<0);
  const hail=compareWeather(c,'冰雹',storm);assert.ok(delta(hail,'cold')>0&&delta(hail,'imbalance')>0);
  const thunder=compareWeather(c,'雷暴',storm);assert.ok(delta(thunder,'heat')<0&&delta(thunder,'drought')<=0);
  for(const [name,push] of [['干热风',['heat','drought']],['冻雨',['cold','imbalance']],['火山灰雨',['heat','drought','imbalance']]]) {
    const result=compareWeather(c,name);for(const k of push)assert.ok(delta(result,k)>0,`${name}:${k}`);
  }
});

function disaster(c,name,stage, location='萨赫拉-金蚀荒海',district='萨赫拉',seed=2,aiTexts=[]){
  return computeWorldWeather({seed,time,worldLocation:location,loreCatalog:c,aiTexts,statData:{事件:{随机灾厄:{当前灾厄:name,状态:stage,所属地区:district}}}});
}

test('unified host drought locks only the authored Sahra site, and 平息 stops the lock',()=>{
  const c=book();
  // Seed 1 reaches the unified card's authored weather and axis gates here.
  const active=disaster(c,'大旱','爆发','sahra_oasis','萨赫拉',1);
  assert.equal(active.currentSubRegion.special?.name,'大旱');
  assert.equal(active.environment.weather.kind,'clear');
  assert.equal(active.environment.weatherSafetyDelta,-18);
  const outside=disaster(c,'大旱','爆发','sahra_dunes','萨赫拉',1);
  assert.notEqual(outside.currentSubRegion.special?.name,'大旱');
  assert.ok(!outside.environment.weatherEffects?.some(e=>e.name==='大旱'));
  const calmed=disaster(c,'大旱','平息','sahra_oasis','萨赫拉',1);
  assert.equal(calmed.environment.disasterStage,'平息');
  assert.equal(calmed.environment.hasDisaster,false);
  assert.equal(calmed.environment.weatherSafetyDelta,0);
  assert.notEqual(calmed.environment.weather.overrideBy,'大旱');
});

test('historical host outbreaks lock the climate and layer explicit safety; 平息 neither locks nor deals a fresh blow',()=>{
  // The unified cards have explicit geography/season restrictions, which can
  // block the historical outbreak sequence before the lifecycle is exercised.
  const c=parseLoreEntries(require('./historical-worldbooks').readHistoricalWorldbook('weather').entries);
  const drought=disaster(c,'大旱','爆发');
  assert.equal(drought.currentSubRegion.special.name,'大旱');assert.equal(drought.environment.weather.kind,'clear');assert.equal(drought.environment.weather.icon,'sun');
  assert.equal(drought.environment.weatherSafetyDelta,-18);assert.equal(drought.environment.hasDisaster,true);
  const held=resolveTurnSafety(drought.environment,[],22);
  assert.equal(held.state.ambient,-18);
  const narrated=disaster(c,'大旱','爆发','萨赫拉-金蚀荒海','萨赫拉',2,['<tp>\n地点: 萨赫拉-金蚀荒海\n天气: 倾盆暴雨\n</tp>']);
  assert.equal(narrated.environment.weather.kind,'clear');
  const id=drought.location.subRegionId;
  assert.deepEqual(drought.environment.weatherEffects.find(e=>e.name==='大旱').slotPulses,{drought:.55,heat:.26,imbalance:.32});
  const calmed=disaster(c,'大旱','平息');
  assert.equal(calmed.currentSubRegion.id,id);assert.equal(calmed.environment.disasterStage,'平息');assert.equal(calmed.environment.hasDisaster,false);
  assert.equal(calmed.environment.weatherSafetyDelta,0);assert.ok(!calmed.environment.weatherEffects?.some(e=>e.name==='大旱'));
  assert.notEqual(calmed.environment.weather.overrideBy,'大旱');
  const stopped=resolveTurnSafety(calmed.environment,[{msgId:22,safetyState:held.state}],23);
  assert.ok(stopped.state.ambient>=-12);assert.ok(stopped.view.axes.safety>held.view.axes.safety);
  assert.ok(computePressureSlots(drought).imbalance.value>computePressureSlots(calmed).imbalance.value);
  const tap=disaster(c,'蚀界魔力倒灌','爆发','精灵王庭-卢森提亚','精灵王庭');
  assert.equal(tap.environment.weatherSafetyDelta,-38);assert.equal(tap.environment.weather.icon,'wind');
  assert.equal(resolveTurnSafety(tap.environment,[],1).state.ambient,-50); // ambient storm -12 + L3 -38, not also generic -28
  const stoppedTap=disaster(c,'蚀界魔力倒灌','平息','精灵王庭-卢森提亚','精灵王庭');
  const {env:place,history}=timeline(tap.environment.location);
  const sustain=atmosphere=>{
    const state={...atmosphere,time:place.time};
    const past=[...history.slice(0,-12),...history.slice(-12).map(row=>({...state,time:row.time}))];
    return computePressureSlots(state,past).imbalance.value;
  };
  assert.ok(sustain(tap.environment)>88);assert.ok(sustain(stoppedTap.environment)<sustain(tap.environment));
  const dry=disaster(c,'魔力干涸','爆发');
  assert.equal(dry.environment.weatherEffects.find(e=>e.name==='魔力干涸').slotPulses.mana,-.80);
  assert.ok(computePressureSlots(dry).mana.value<computePressureSlots(disaster(c,'魔力干涸','平息')).mana.value);
  for(const [name,loc,district] of [['冻灾','兽族联盟-风语草原','兽族联盟'],['白霜','诺斯加德-白港','诺斯加德']]){
    const x=disaster(c,name,'持续中',loc,district);assert.equal(x.currentSubRegion.special?.name,name);assert.equal(x.environment.weather.icon,'snow');
    assert.ok(x.environment.weatherEffects.find(e=>e.name===name).slotPulses.cold>=.52);
  }
});

test('text rules merge with presets; actual authored winners affect axes and survive thin replay',()=>{
  const sunlight=define('烈日灼空','天象分类：自然天象\n适用大区：奥古斯提姆\n显现条件：任意\n环境推力：炽暖·强升 / 旱燥·微升\n景象：白光。\n<%# astaria-rules:v1 {"effects":{"axisDeltas":{"temp":12,"moist":-10},"slotPulses":{"heat":0.41},"safetyDelta":-6}} %>');
  const future=define('新天灾','灾厄等级：超常灾厄\n环境推力：失衡·中升 / 魔力·强降\n景象：天幕。','灾厄');
  const other=define('未指定等级','景象：旧档使用默认自然天灾。','灾厄');
  const c=parseLoreEntries([sunlight,future,other]);
  assert.equal(c.byName.新天灾.tier,'disaster');assert.equal(c.byName.未指定等级.rule.effects.disasterTier,'L2');
  const e=c.byName.烈日灼空.rule.effects;
  assert.equal(e.slotPulses.heat,.41);assert.ok(e.slotPulses.drought>0);
  assert.equal(c.byName.新天灾.rule.effects.disasterTier,'L3');assert.ok(c.byName.新天灾.rule.effects.slotPulses.mana<0);
  assert.equal(compareWeather(c,'烈日灼空').withHit.heat.value>compareWeather(c,'烈日灼空').reference.heat.value,true);
  let chosen;
  for(let seed=1;seed<=60&&!chosen;seed++){
    const snap=computeWorldWeather({seed,time,location:scene,loreCatalog:c,chasedNames:['烈日灼空']});
    if(snap.currentSubRegion.special?.name==='烈日灼空')chosen=snap;
  }
  assert.ok(chosen,'authored card must actually win the production draw');
  const bare=computeWorldWeather({seed:chosen.seed,time,location:scene});
  assert.equal(chosen.environment.axes.temperature,Math.min(100,bare.environment.axes.temperature+12));
  assert.equal(chosen.environment.axes.moisture,Math.max(0,bare.environment.axes.moisture-10));
  assert.equal(chosen.environment.weatherSafetyDelta,-6);
  const record=JSON.parse(JSON.stringify(buildThinFloorRecord(chosen,{msgId:7})));
  assert.equal(record.sp,'烈日灼空');assert.equal(record.snapshot.environment.weatherEffects[0].slotPulses.heat,.41);
  const next={...bare,environment:{...bare.environment,time:{...bare.environment.time,totalSlots:time.totalSlots+1}}};
  assert.deepEqual(computePressureSlots(next,[record]),computePressureSlots(next,[{msgId:7,snapshot:chosen}]));
  assert.deepEqual(computePressureSlots(next,[record],null,{msgId:7}),computePressureSlots(next,[],null,{msgId:7}));
});

test('local hit and sp/ls-only histories use the named presets, preserving double-source deduplication',()=>{
  const c=book(), {env,history}=timeline();
  const local={name:'祝圣恩典日',kind:'grace',entry:c.byName.祝圣恩典日};
  const base=computePressureSlots(env,history);
  const once=computePressureSlots({...env,localSurprise:local},history);
  assert.ok(once.mana.value>base.mana.value);
  const same=computePressureSlots({...env,special:local,localSurprise:local},history);
  assert.equal(once.mana.value,same.mana.value);
  const old=history.at(-1);
  const thin={msgId:9,ls:local.name,snapshot:{environment:old}};
  assert.deepEqual(computePressureSlots(env,[...history.slice(0,-1),thin]),
    computePressureSlots(env,[...history.slice(0,-1),{...old,localSurprise:local}]));
});

test('storm holds are seeded, make some storms last multiple ticks and end by the third saturated tick',()=>{
  const start=time.totalSlots-2000;
  for(const r of [REGION_BY_ID.augustium,REGION_BY_ID.wailing_swamp,REGION_BY_ID.bernes_fog]){
    let sawTwo=0,sawThree=0;
    for(let seed=1;seed<=12;seed++){
      const axes=simulateRegionAxesRange(seed,r,time,start,start+4000);
      let visible=0,saturated=0;
      for(const [i,a] of axes.entries()){
        const dt=dateFromTotalSlots(time,start+i);
        visible=pickBaseWeather(seed,r,dt,a).kind==='storm'?visible+1:0;
        saturated=a.moistOff>=84?saturated+1:0;
        if(visible===2)sawTwo++;
        if(visible===3)sawThree++;
        assert.ok(visible<=3&&saturated<=3,`${r.id}/${seed}/${i}`);
        if(i%113===0)assert.deepEqual(a,simulateRegionAxes(seed,r,time,start+i));
      }
    }
    assert.ok(sawTwo>0&&sawThree>0,`${r.id}: ${sawTwo}/${sawThree}`);
  }
});

test('micro pool scales a singleton to 40% of the original gate',()=>{
  const loc=buildSubRegionLocInfo(REGION_BY_ID.augustium,REGION_BY_ID.augustium.subRegions[1]);
  const c=parseLoreEntries([define('微景甲','天象分类：局部天象\n景象：微光。')]);
  const item=c.all[0];item.tier='micro';item.rule={...item.rule,tier:'micro',sky:{},geo:{},time:{},pool:{channel:'local_micro'}};
  c.enabledByTier={micro:[item]};
  const plan=buildLocalSurprisePlan(1,loc,time,cloudy,{effectiveTemp:50,effectiveMoist:50,effectiveMagic:50},getCelestialState(time),c);
  assert.equal(plan.candidates.length,1);assert.ok(Math.abs(plan.totalProbability-.152)<1e-10);
});

test('every dossier accepts ordered fallback images and 安全 is a rule field, never a traveller note',()=>{
  const urls=['https://one.test/a.png','https://two.test/b.png','https://three.test/c.png','https://four.test/d.png'];
  const image=`配图：${urls[0]} | ${urls[1]}, ${urls[0]}、${urls[2]}\n  ${urls[3]}\n景象：山间微风。\n无关： https://no.test/x.png`;
  const p=parsePhenomenaEntries([define('安全夹具',`安全：[30,50]\n${image}`,'现象')])[0];
  const w=parseLoreEntries([define('备用图',`天象分类：自然天象\n${image}`)]).all[0];
  const c=parseCreatureEntries([define('造物',`真名：构造体\n生物分类：魔造生物-炼金造物\n生命层级：第二层级\n${image}`,'魔物')])[0];
  assert.deepEqual([p.rule.safetyMin,p.rule.safetyMax],[30,50]);assert.notEqual(p.travelerNote,'[30,50]');
  for(const e of [p,w,c]){assert.deepEqual(e.imageUrls,urls);assert.equal(e.imageUrl,urls[0]);}
  assert.deepEqual(c.ecologicalProfile.preferences.mana,[0,100]);
  assert.equal(c.ecologicalProfile.manaDependent,false);
});
