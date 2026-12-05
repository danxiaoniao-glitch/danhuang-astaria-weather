'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../src/regions');
const { parseWorldTime } = require('../src/calendar');
const { buildSubRegionLocInfo, simulateRegionAxes, simulateRegionAxesRange, dateFromTotalSlots } = require('../src/envKernel');
const { SLOT_DYNAMICS, advancePressure, computePressureSlots, evaluatePhenology } = require('../src/phenology');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');

// The bounded storm window intentionally recalibrates moisture, not the range/scalar contract.
const stormWindowAxisFingerprint = 'aebcdbb6f0e479940f4209c212697d977dcd717e552e954ee6d6d4064e579629';
test('axis range reproduces all scalar DTO fields across epochs, seasons, and era start', () => {
  const hash = createHash('sha256');
  const opts = { subRegionId:'range_fixture', axisBias:{temp:-4,moist:8,magic:2}, worldSeed:12,
    extension:{ sampleAnomalies(seed,dt,loc) { return {temp:dt.periodIndex,moist:seed-10,mana:loc.subRegionId.length-12,wind:4}; } } };
  function check(seed,r,dt,first,last,options) {
    const range = simulateRegionAxesRange(seed,r,dt,first,last,options);
    assert.equal(range.length,last-first+1);
    for (const [i,axes] of range.entries()) {
      assert.deepEqual(axes,simulateRegionAxes(seed,r,dt,first+i,options));
      hash.update(JSON.stringify(axes));
    }
  }
  for (const seed of [1,2,'epoch']) for (const r of REGIONS) for (const month of [1,4,7,10]) {
    const dt = parseWorldTime(`488年${month}月1日 上午`);
    check(seed,r,dt,dt.totalSlots-40,dt.totalSlots+39,{...opts,eternalNight:month===1});
  }
  const dt = parseWorldTime('1年1月1日 上午');
  check('epoch',REGIONS[0],dt,-3,135);
  assert.equal(hash.digest('hex'),stormWindowAxisFingerprint);
  assert.deepEqual(simulateRegionAxesRange(1,REGIONS[0],dt,64,63),[]);
  assert.throws(()=>simulateRegionAxesRange(1,REGIONS[0],dt,NaN,63),RangeError);
});

const close=(v,w,tolerance=1e-8)=>assert.ok(Math.abs(v-w)<=tolerance,`${v} ≠ ${w}`);
function track(id,value,n,getInput){
  let state={id,value};
  return Array.from({length:n},(_,i)=>{const [base,pulse=0]=getInput(i);state=advancePressure(state,base,pulse).state;return state.value;});
}
const crosses=(seq,...levels)=>levels.map(threshold=>seq.findIndex(v=>v>=threshold)+1);

test('each slot has a distinct bounded curve; relief subtracts inflow and drains accumulated pressure',()=>{
  assert.ok(Object.isFrozen(SLOT_DYNAMICS));
  assert.deepEqual(Object.values(SLOT_DYNAMICS).map(row=>row.retroSlots),[48,48,80,32,56]);
  for (const [id,row] of Object.entries(SLOT_DYNAMICS)) {
    assert.ok(Object.isFrozen(row)&&Object.isFrozen(row.releaseDamping));
    assert.equal(advancePressure({id,value:0},.2,-.3).state.value,0);
    assert.equal(advancePressure({id,value:Infinity},Infinity,-Infinity).state.value,0);
    assert.ok(advancePressure({id,value:70},.2,-.3).state.value<advancePressure({id,value:70},0,0).state.value);
  }
  assert.deepEqual(crosses(track('drought',20,80,()=>[.76]),65,82),[26,47]);
  assert.deepEqual(crosses(track('drought',20,80,()=>[.99]),65,82,98),[18,31,57]);
  const rain=track('drought',85,4,()=>[0,-.48]);close(rain[1],31.9,.1);assert.ok(rain[3]<20);
  assert.deepEqual(crosses(track('heat',25,70,i=>[i<16?.58:i<32?.67:.96]),65,82,98),[15,32,51]);
  const summer=track('heat',48,240,i=>[[.33,.06],[.39,.12],[.31,.05],[.21,-.12]][i%4]);
  close(summer.at(-2)-summer.at(-1),4.5,.1); assert.ok(summer.slice(-4).every(v=>v>=45&&v<=54));
  close(track('heat',85,2,()=>[.30,-.40]).at(-1),46.8,.1);
  assert.deepEqual(crosses(track('cold',40,40,i=>[i<12?.59:.83]),65,82),[13,27]);
  assert.deepEqual(crosses(track('cold',40,20,()=>[1.32]),85,98),[7,15]);
  const tide=track('mana',36,20,i=>i<4?[.94]:i<8?[1.22]:[.23,-.055]);
  close(tide[3],67.43345,1e-5);close(tide[7],88.05047,1e-5);assert.ok(tide[17]>=40&&tide[18]<40);
  assert.ok(track('mana',37,8,()=>[.23,-.32]).at(-1)<15);
  assert.deepEqual(crosses(track('imbalance',0,30,i=>[i<12?.93:1.32]),65,98),[12,26]);
  const healing=track('imbalance',90,20,()=>[0,-.06]);assert.ok(healing[17]>=22&&healing[18]<22);
});

const fixtureDate=parseWorldTime('488年6月8日 上午');
function phenoFrame(subId,offset,axes={},weather={kind:'cloudy'},events={}){
  const sr=SUBREGION_BY_ID[subId],r=REGION_BY_ID[sr.regionId],time=dateFromTotalSlots(fixtureDate,fixtureDate.totalSlots+offset);
  const [t,w,m]=r.seasonal[time.seasonIndex];
  return {seed:'throttle-contract',location:buildSubRegionLocInfo(r,sr),time,axes:{temperature:t+sr.axisDelta.temp,
    moisture:w+sr.axisDelta.moist,mana:m+sr.axisDelta.magic,safety:82,intensity:20,...axes}, weather,
    celestial:{blueMoon:{manaTide:false,manaEbb:false}},...events};
}
function pressureSeries(factory){
  const frames=Array.from({length:85},(_,i)=>factory(i-84));
  return computePressureSlots(frames.at(-1),frames.slice(0,-1));
}

test('physical warmth caps early melt but leaves extreme glacier damage gated separately',()=>{
  const coldSite='nosgard_valleys';
  const thawDate=parseWorldTime('488年2月15日 上午');
  const frames=Array.from({length:85},(_,i)=>{
    const v=phenoFrame(coldSite,i-84,{temperature:46,celsius:13},{kind:'clear',icon:'sun'});
    v.time=dateFromTotalSlots(thawDate,thawDate.totalSlots+i-84);
    return v;
  });
  const [latest,history]=[frames.at(-1),frames.slice(0,-1)];
  const prototype=evaluatePhenology(latest,history);
  assert.ok(prototype.slots.heat.value>=38&&prototype.slots.heat.value<=48);
  assert.ok(prototype.active.some(e=>e.id==='glacier_thaw'));
  // The unified card raises both gates and adds an aftermath. This case
  // distinguishes the original extreme card from the built-in early thaw.
  const all=parsePhenomenaEntries(require('./historical-worldbooks').readHistoricalWorldbook('phenology'));
  const glacier=all.find(e=>e.name==='冰川消融');
  assert.equal(evaluatePhenology(latest,history,null,{all:[glacier]}).active.length,0);
  const extreme=Array.from({length:85},(_,i)=>phenoFrame(coldSite,i-84,{temperature:100,celsius:36,safety:25},{kind:'storm',icon:'sand_heat'},{hasDisaster:true}));
  const event=evaluatePhenology(extreme.at(-1),extreme.slice(0,-1),null,{all:[glacier]},{pickRoll:0});
  assert.equal(event.picked?.id,glacier.id);
  assert.deepEqual(event.releases.map(e=>e.slot),['heat']);
  assert.ok(event.slots.imbalance.value>=55);
  assert.equal(advancePressure({id:'heat',value:100},0,0,{celsius:17.9}).state.value,48);
  assert.equal(advancePressure({id:'heat',value:100},0,0,{celsius:18}).state.value,96.2);
});

test('normal soil, cold and mana use local baselines; sustained anomaly outruns them',()=>{
  const sand=(i,moisture,kind)=>phenoFrame('sahra_dunes',i,{...(moisture==null?{}:{moisture}),celsius:32},kind);
  const usual=pressureSeries(i=>sand(i,null,{kind:'clear',icon:'sun'}));
  const dry=pressureSeries(i=>sand(i,0,{kind:'wind',icon:'sand_heat'}));
  const watered=pressureSeries(i=>i>=-1?sand(i,60,{kind:'storm',icon:'rain'}):sand(i,0,{kind:'wind',icon:'sand_heat'}));
  assert.ok(usual.drought.value<65);assert.ok(dry.drought.value>82);assert.ok(watered.drought.value<dry.drought.value/2);
  for(const id of ['elven_capital','kemosh_well','bernes_port']){
    const base=pressureSeries(i=>phenoFrame(id,i));
    const moon=pressureSeries(i=>phenoFrame(id,i+35,i>=-7?{mana:100}:{},{kind:'cloudy'},
      i>=-7?{celestial:{blueMoon:{manaTide:true,manaEbb:false}}}:{}));
    assert.ok(base.mana.value>=31&&base.mana.value<=42,`${id}: ${base.mana.value}`);
    assert.ok(moon.mana.value>80);assert.equal(moon.imbalance.value,base.imbalance.value);
  }
  const winter=pressureSeries(i=>{
    const v=phenoFrame('nosgard_frostcoast',i,{temperature:14}, {kind:'cloudy'});
    const date=parseWorldTime('488年12月10日 上午');v.time=dateFromTotalSlots(date,date.totalSlots+i);
    return v;
  });
  assert.ok(winter.cold.value>=36&&winter.cold.value<=46);
  assert.ok(pressureSeries(i=>phenoFrame('exile_ice_port',i)).cold.value<65);
});

test('daily sand swings and lunar change do not wound the site; fronts, flooding and eternal night do',()=>{
  const arid=pressureSeries(i=>{
    const v=phenoFrame('sahra_dunes',i);v.axes.temperature=[69,100,99,76][v.time.periodIndex];v.axes.mana=i< -4?90:10;
    return v;
  });
  assert.equal(arid.imbalance.value,0);
  const row=(i,axes,extras)=>phenoFrame('augustium_redhill',i,axes,{kind:'cloudy'},extras);
  const plain=pressureSeries(i=>row(i));
  const plunge=pressureSeries(i=>row(i,i>=-8?{temperature:29}:{}));
  const flood=pressureSeries(i=>row(i,{moisture:i>=-2?95:25}));
  const night=pressureSeries(i=>row(i,{}, {celestial:{eternalNight:true}}));
  assert.equal(plain.imbalance.value,0);
  assert.ok(plunge.imbalance.value>plain.imbalance.value+10);
  assert.ok(flood.imbalance.value>plain.imbalance.value+10);
  assert.ok(night.imbalance.value>=82);
});

function pressureCard(name,severity,slotGates){
  const [card]=parsePhenomenaEntries([{comment:`[现象][${name}]`,content:'现象分类：中性\n景象：可观察'}]);
  return {...card,rule:{...card.rule,weight:1,severity,slotGates}};
}
const powerFixture=(offset)=>phenoFrame('augustium_chiyuan',offset,{temperature:98,celsius:38,moisture:0,mana:100,safety:80},{kind:'storm',icon:'sand_heat'});

test('pick and replay share unique multi-slot discharge with locks, previous floors and rollback',()=>{
  const severe=pressureCard('双槽泄压','severe',[{slot:'cold',stage:'custom',min:0,max:70},{slot:'heat',stage:'high'},
    {slot:'mana',stage:'custom',min:82},{slot:'heat',stage:'high'}]);
  const stable=pressureCard('稳定极端','extreme',[]);
  const another=pressureCard('同拍旧卡','severe',[{slot:'drought',stage:'high'}]);
  const hold=pressureCard('受锁','light',[{slot:'heat',stage:'high'}]);
  const low=pressureCard('不限','trace',[{slot:'cold',stage:'custom',min:0,max:70}]);
  const frames=Array.from({length:85},(_,i)=>powerFixture(i-84));
  const current=frames.at(-1), history=frames.slice(0,-1), at=100;
  const ext={prototypes:()=>[],pulseRules:()=>[()=>({heat:1.8,mana:1.8,drought:1.8})]};
  const draw=(entry,rs=history,options={})=>evaluatePhenology(current,rs,ext,{all:[entry,another]},
    {msgId:at,pickRoll:0,...options});
  const first=draw(severe), reversed=draw({...severe,rule:{...severe.rule,slotGates:[...severe.rule.slotGates].reverse()}});
  assert.equal(first.picked?.id,severe.id);
  assert.deepEqual(first.releases.map(e=>e.slot),['heat','mana']);
  assert.deepEqual(first.slots,reversed.slots);
  assert.equal(first.slots.heat.receding,8);assert.equal(first.slots.mana.receding,6);
  assert.equal(first.slots.heat.supercriticalRelease,false);
  const saved={msgId:at,snapshot:current,phenomenaPicked:[severe.id]};
  assert.deepEqual(draw(severe,[...history,saved]).slots,first.slots,'current floor cannot read itself');
  const old={...saved,msgId:at-2,phenomenaPicked:[another.id]};
  const actual={...saved,msgId:at-1};
  const same=evaluatePhenology(current,[...history,actual,old,{msgId:at-.5,snapshot:current}],ext,{all:[severe,another,hold,low]},{msgId:at,pickRoll:.999});
  assert.deepEqual(same.releases.map(e=>e.slot),['drought','heat','mana']);
  assert.equal(same.slots.heat.value,first.slots.heat.value);
  assert.ok(!same.eligible.some(e=>e.id===hold.id));assert.ok(same.eligible.some(e=>e.id===low.id));
  for (let delta=1;delta<=9;delta++){
    const continuation=Array.from({length:delta-1},(_,i)=>powerFixture(i+1));
    const trial=evaluatePhenology(powerFixture(delta),[...history,saved,...continuation],ext,{all:[severe,hold,low]},{msgId:at+delta,pickRoll:.999});
    assert.equal(trial.slots.heat.receding,Math.max(0,9-delta));
    if(delta<=8)assert.ok(!trial.eligible.some(e=>e.id===hold.id));
  }
  assert.equal(draw(stable).releases.length,0);
  assert.equal(draw(severe,history,{pickRoll:.999}).releases.length,0);
  // An authored projection may open the rule; replay must not preserve that temporary offset.
  const advanced=pressureCard('后效推过门槛','severe',[{slot:'heat',stage:'custom',min:130}]);
  const offset={activeCrossTickEffects:[{axis:'slot.heat',offset:30}]};
  assert.notEqual(draw(advanced).picked?.id,advanced.id);
  const projected=draw(advanced,history,{blackboard:offset});
  assert.equal(projected.picked?.id,advanced.id);
  const replayed=evaluatePhenology(current,[...history,{...saved,msgId:at-1,phenomenaPicked:[advanced.id]}],ext,
    {all:[advanced]},{msgId:at,pickRoll:.999,blackboard:offset});
  assert.deepEqual(projected.slots,replayed.slots);
});

test('a real pick on the third high tick replaces the safety valve rather than double-damping',()=>{
  const severe=pressureCard('越阀实抽','severe',[{slot:'heat',stage:'high'}]);
  const history=Array.from({length:84},(_,i)=>powerFixture(i-84));
  const ext={prototypes:()=>[],pulseRules:()=>[()=>({heat:1.8})]};
  // Shift the warm-up to let the three-pulse boundary land on the current turn.
  let proof=false;
  for(let start=-47;start<=-10&&!proof;start++){
    const pulse={...ext,pulseRules:()=>[(r,slot)=>({heat:slot>=fixtureDate.totalSlots+start?1.8:-1.8})]};
    const valve=evaluatePhenology(powerFixture(0),history,pulse,{all:[severe]},{pickRoll:.999});
    if(!valve.slots.heat.supercriticalRelease)continue;
    const picked=evaluatePhenology(powerFixture(0),history,pulse,{all:[severe]},{pickRoll:0});
    assert.equal(picked.picked.id,severe.id);
    assert.equal(picked.slots.heat.supercriticalRelease,false);
    close(picked.slots.heat.value,valve.slots.heat.value/.82*.58);
    proof=true;
  }
  assert.ok(proof,'fixture must exercise the same-turn valve');
});

test('rarity, clock and geography still gate all nine historical high-mana entries',()=>{
  // Unified cards are authored with custom ranges instead of a stage=high gate.
  const all=parsePhenomenaEntries(require('./historical-worldbooks').readHistoricalWorldbook('phenology'));
  const danger={hasDisaster:true,specialKind:'mana'};
  const ids={魔力病涌现:'bernes_port',三色海雾膨胀:'bernes_port',炼金过载:'bernes_port',城市魔力网断裂:'bernes_port',
    森林疯长:'elven_capital',魔力乱流潮:'solentis_bay',高天坠落:'vania_sanctum',地上魔晶涌现:'frost_ridge_bishops',流沙晶体化:'sahra_dunes'};
  const manaHigh=all.filter(e=>e.rule.slotGates.some(g=>g.slot==='mana'&&g.stage==='high'));
  assert.deepEqual(new Set(manaHigh.map(e=>e.name)),new Set(Object.keys(ids)));
  for(const card of manaHigh){
    const mild=card.name==='森林疯长', hot=card.rule.slotGates.some(g=>g.slot==='heat'&&g.min===55);
    const bad=card.rule.valence==='bad',good=card.rule.valence==='good';
    const instability=card.rule.slotGates.some(g=>g.slot==='imbalance'&&g.min===55);
    const frames=Array.from({length:85},(_,i)=>phenoFrame(ids[card.name],i-84,
      {temperature:hot?100:50,celsius:hot?35:14,moisture:55,mana:100,safety:bad?25:85},
      {kind:instability?'storm':'cloudy',icon:instability?'wind':undefined},instability?danger:{specialKind:'mana'}));
    const current=frames.at(-1), history=frames.slice(0,-1);
    if(mild)assert.equal(current.weather.kind,'cloudy');
    if(good)assert.equal(current.axes.safety,85);
    const out=evaluatePhenology(current,history,null,{all:[card]},{pickRoll:0});
    assert.equal(out.picked?.name,card.name,JSON.stringify(out.entries[0].requirements));
    assert.ok(out.releases.some(e=>e.slot==='mana'));
  }
  const tree=all.find(e=>e.name==='世界树盛放');
  const steady=Array.from({length:85},(_,i)=>phenoFrame('elven_capital',i-84));
  const low=evaluatePhenology(steady.at(-1),steady.slice(0,-1),null,{all:[tree]},{pickRoll:0});
  assert.equal(low.picked?.id,tree.id);assert.equal(low.releases.length,0);
  const high=steady.map(s=>({...s,axes:{...s.axes,mana:100},specialKind:'mana'}));
  assert.equal(evaluatePhenology(high.at(-1),high.slice(0,-1),null,{all:[tree]},{pickRoll:0}).picked,null);
});

test('historical high-pressure cards can still draw when supported continuous weather reaches their real gates',()=>{
  const entries=parsePhenomenaEntries(require('./historical-worldbooks').readHistoricalWorldbook('phenology'));
  const cases=[
    ['地火涌现','augustium_forge',6,100,45,45,53,'clear','sun',false],
    ['板块级撕裂','sahra_dunes',6,100,44,5,62,'storm','sand_heat',true],
    ['大地冻裂之夜','nosgard_windcut',12,0,-22,6,55,'wind','wind',true],
    ['霜华凝晶','nosgard_whiteport',12,0,-22,42,70,'clear','clear_night',false],
    ['林原惊火','augustium_redhill',8,69,23,0,51,'clear','sun',false],
    ['湿地腐瘴','swamp_blackmire',6,100,42,83,55,'wind','sand_heat',false]
  ];
  for(const [name,site,month,temperature,celsius,moisture,mana,kind,icon,hasDisaster] of cases){
    const entry=entries.find(e=>e.name===name), date=parseWorldTime(`488年${month}月28日 上午`);
    const frames=Array.from({length:85},(_,i)=>{
      // For the frost immediately preceding a clear frozen night or a thawing bog,
      // preserve the actual precursor and change only the latest observed weather.
      const weather=name==='大地冻裂之夜'&&i<82?{kind:'storm',icon:i<64?'sand_heat':'snow'}:
        name==='霜华凝晶'&&i<79?{kind:'storm',icon:'snow'}:
        name==='湿地腐瘴'&&i<77?{kind:'storm',icon:'sand_heat'}:{kind,icon};
      const v=phenoFrame(site,i-84,{temperature,celsius,moisture,mana,safety:entry.rule.valence==='good'?90:25},weather,{hasDisaster});
      v.time=dateFromTotalSlots(date,date.totalSlots+i-84);return v;
    });
    const out=evaluatePhenology(frames.at(-1),frames.slice(0,-1),null,{all:[entry]},{pickRoll:0});
    assert.equal(out.picked?.name,name,JSON.stringify(out.entries[0].requirements));
  }
});

test('cold-start holes agree with their seed series; observed zero and same-slot last observations win',()=>{
  const target=phenoFrame('nosgard_frostcoast',0), slots=computePressureSlots(target,[]);
  assert.deepEqual(computePressureSlots(target,[{snapshot:phenoFrame('augustium_redhill',-1,{temperature:99})}]),slots);
  const seen=new Map();
  const inspect={prototypes:()=>[],pulseRules:()=>[(r,s)=>{seen.set(s,r);return {};} ]};
  const dayBefore=target.time.totalSlots-1;
  const missing={msgId:8,time:{totalSlots:dayBefore},weather:{kind:'mist'}};
  const zero={...missing,msgId:9,axes:{mana:0}};
  computePressureSlots(target,[zero,missing],inspect,{msgId:10});
  assert.equal(seen.size,80);
  assert.equal(seen.get(dayBefore).mana,0);
  assert.equal(seen.get(dayBefore).weatherKind,'mist');
  assert.ok(Number.isFinite(seen.get(dayBefore).temperature));
  const history=[];
  computePressureSlots(target,[],{pulseRules:()=>[(r,slot)=>{if(slot<target.time.totalSlots){history.push({time:{totalSlots:slot},
    axes:{temperature:r.temperature,moisture:r.moisture,mana:r.mana,celsius:r.celsius},weather:{kind:r.weatherKind,icon:r.weatherIcon,whiteNight:r.whiteNight},
    manaTide:r.manaTide,manaEbb:r.manaEbb});}return {};} ]});
  assert.deepEqual(computePressureSlots(target,history.slice(-36)),slots);
  const undated=[{axes:{mana:3}},{axes:{mana:5}}];
  assert.deepEqual(computePressureSlots(target,[...undated,{msgId:1,snapshot:phenoFrame('augustium_redhill',-1)}]),
    computePressureSlots(target,undated));
});

