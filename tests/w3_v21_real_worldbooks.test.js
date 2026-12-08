const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
const { parseLoreEntries, w3ReadEntity, extractImageUrls, scanActiveWorldbooks } = require('../src/loreScanner');
const { createDomainRegistry } = require('../src/domainRegistry');
const { parseCreatureEntries, evaluateCreature } = require('../src/creatures');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('../src/phenologyRuleEngine');
const { parseW3ResourceEntries, floraMaterialEntryGate, createMaterialDomain } = require('../src/floraMaterialPool');
const { buildImpactIndex, resolveImpacts, parseImpactDirectives } = require('../src/impactBridge');
const { readSite, createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { resolveLocation } = require('../src/regions');
const { computeWorldWeather, evaluateEntryRadar, extractChasedPhenomena, matchEntryCondition, createWeatherDomain } = require('../src/engine');
const { creatureSelectRemoteHook, evaluateCompanionRail, createCreatureDomain, buildCreatureRadarView } = require('../src/creaturePool');

function readBook(file) {
  const bytes=fs.readFileSync(file);
  const entries=Object.values(JSON.parse(bytes).entries);
  console.log(`${file} raw=${entries.length} enabled=${entries.filter(row=>row.enabled!==false&&!row.disable).length} sha256=${createHash('sha256').update(bytes).digest('hex')}`);
  return entries;
}
const W=readBook(`${__dirname}/../worldbooks/世界的世界书.json`);
const external=process.env.AW_MONSTER_BOOK||'D:/download/命定拓展-魔兽拓展_已配图.json';
const M=fs.existsSync(external)?readBook(external):null;
const weather=parseLoreEntries(W), phenomena=parsePhenomenaEntries(W), resources=parseW3ResourceEntries(W);
const worldMonsters=parseCreatureEntries(W);
const byUid=(rows,id)=>rows.find(row=>row.sourceUid===id);
const world=(where,time='489年5月5日 12:00')=>computeWorldWeather({seed:'v21-real',worldLocation:where,worldTime:time});
const local=(where,month=5,periodId='noon')=>({...resolveLocation(where),month,periodId});

test('the unified book has 249 rows and all new phenomena parse without diagnostics',async()=>{
  assert.equal(W.length,249);
  assert.equal(W.filter(row=>row.enabled!==false&&!row.disable).length,248);
  const entities=W.map(row=>w3ReadEntity(row));
  // The authored totals include overview rows; the runtime weather catalog does not.
  assert.equal(entities.filter(row=>row?.subkind==='weather').length,73);
  assert.equal(entities.filter(row=>row?.subkind==='disaster').length,22);
  const registry=createDomainRegistry();
  for(const spec of [createWeatherDomain(),createCreatureDomain(),createPhenologyDomain(createPhenologyExtensions()),createMaterialDomain()]) registry.registerDomain(spec);
  const reports=[];
  await scanActiveWorldbooks({getGlobalWorldbookNames:()=>['阿斯塔利亚 · 世界'],getWorldbook:()=>W},
    report=>reports.push(report),all=>{
      registry.ingest(all);
      return registry.getCatalog('weather');
    });
  const report=reports.find(row=>row.status==='completed');
  assert.deepEqual(report?.warnings,[]);
  const catalog=registry.getCatalog('weather');
  assert.equal(catalog.all.length,92);
  assert.equal(catalog.all.filter(row=>row.tier==='disaster').length,21);
  const ingestedPhenomena=registry.getCatalog('phenology').all;
  assert.equal(ingestedPhenomena.length,64);
  assert.equal(registry.getCatalog('creature').all.length,16);
  const ingestedResources=registry.getCatalog('material');
  assert.equal(ingestedResources.all.length,73);
  assert.equal(ingestedResources.plants.length,22);
  assert.equal(ingestedResources.materials.length,51);
  for(const [uid,name] of [[220,'曼德拉草大声唱！'],[246,'小动物打架'],[247,'猫咪的午夜会'],[248,'群星正位之时']]){
    assert.equal(byUid(ingestedPhenomena,uid)?.name,name);
    assert.deepEqual(w3ReadEntity(W.find(row=>row.uid===uid)).diagnostics,[],name);
  }
});

test('real W and M catalogs parse every enabled dossier and preserve image ordering', {skip:!M&&`missing ${external}`},()=>{
  const monsters=parseCreatureEntries(M);
  assert.equal(monsters.filter(e=>!e.disabled).length,111);
  // The illustration export may omit the disabled historical overview; it must never enter the enabled catalog.
  const historicalOverview = '潮陆裂天·本体';
  const hasOverview = M.some(row => row.content?.includes(`${historicalOverview}:`) || row.content?.includes(`${historicalOverview}：`));
  assert.deepEqual(monsters.filter(e=>e.disabled).map(e=>e.name),hasOverview?[historicalOverview]:[]);
  assert.ok(!monsters.some(entry => entry.name === historicalOverview && !entry.disabled));
  assert.ok([W,M].every(book=>book.every(row=>!/仙子小鼠|黑帽星杖猫/.test(row.content))));
  for(const [book,entries] of [[W,worldMonsters],[M,monsters.filter(e=>!e.disabled)]]){
    for(const raw of book){
      const dossier=w3ReadEntity(raw);
      if(dossier?.subkind!=='monster'||dossier.disabled)continue;
      const row=entries.find(entry=>entry.name===dossier.name);
      assert.ok(row,dossier.name);
      const frequency=dossier.fields['生态频率']||dossier.fields['生态频度'];
      if(frequency)assert.equal(row.rarityLabel,frequency,row.name);
      assert.equal(row.occultProperty,dossier.fields['性质与神秘学定性']||null,row.name);
      if(book===M)assert.deepEqual(row.imageUrls,extractImageUrls(raw.content),row.name);
    }
  }
  const moss=monsters.find(e=>e.name==='苔背芽兽');
  assert.ok(M.some(row=>w3ReadEntity(row)?.name===moss.name), 'export UIDs are not stable across editions');
  assert.equal(moss.admission.channel,'wild_encounter');
  assert.equal(creatureSelectRemoteHook(moss,{weatherLabel:'小雨'}).matched,true);
});

test('all real weather cards retain three compiled numeric bounds; static comet cannot be chased',()=>{
  for(const row of weather.all){
    for(const axis of ['temp','moist','magic'])assert.ok(row.rule.axes[axis]?.length===2,`${row.name} ${axis}`);
  }
  const comet=byUid(weather.all,185);
  assert.equal(comet.admission.channel,'codex_only');
  assert.deepEqual(extractChasedPhenomena(['追寻天帷大彗和天帷彗星'],weather),[]);
  assert.equal(evaluateEntryRadar(comet,world('白石镇')).probPct,null);
  const swarm=byUid(weather.all,215);
  assert.deepEqual(swarm.allowedMonths,[3,4,5,6,7,8,9]);
  const loc=resolveLocation('恒风草原');
  const axes={effectiveTemp:65,effectiveMoist:20,effectiveMagic:60};
  for(const id of ['morning','noon','dusk','night']){
    const date={month:5,periodId:id};
    assert.equal(matchEntryCondition(swarm,loc.region,date,{kind:'clear'},axes,{},loc,false),id!=='night');
    assert.equal(matchEntryCondition(swarm,loc.region,date,{kind:'snow'},axes,{},loc,false),false);
  }
});

test('real W/50 and W/54 respect companion and wild geographic channels',()=>{
  const pet=worldMonsters.find(row=>row.name==='罐装小侍');
  const rain=worldMonsters.find(row=>row.name==='游荡雨狩');
  assert.equal(pet.rarityLabel,'奇珍');
  assert.equal(pet.admission.channel,'companion');
  assert.equal(rain.v2GeoScope.regionIds.length,13);
  assert.equal(rain.admission.channel,'wild_encounter');
  const rail=place=>evaluateCompanionRail({entries:[pet],snapshot:world(place),roll:()=>0}).rows[0];
  assert.equal(rail('白石镇').named,true);
  assert.equal(rail('迷雾村').named,false);
  assert.ok(rail('白石镇').weight>0);
  assert.deepEqual([rail('迷雾村').reason, rail('迷雾村').weight, rail('迷雾村').probability], ['geography', 0, 0]);
});

test('archived 枕边小貘 uses its exact named city and night gate in town and its outskirts', () => {
  // Original unmodified 2.1.0 pack: 83c09c2:worldbooks/世界的世界书.json, creature pack UID 3.
  const raw = execFileSync('git', ['cat-file', 'blob', 'c1babd85dbdea1e90042d2e07305c14b76181543'], { cwd: resolve(__dirname, '..') });
  const entry = parseCreatureEntries(Object.values(JSON.parse(raw).entries)).find(row => row.name === '枕边小貘');
  assert.equal(entry.classification, '魔造使魔-梦境魔宠');
  assert.equal(entry.category, '魔造');
  assert.equal(entry.admission.channel, 'companion');
  assert.deepEqual(entry.rule.periodSpec.allowedPeriods, ['night']);
  for (const [location, gateMode, nightChance] of [['红叶镇', 'city', .24], ['红叶镇郊区', 'wild', .05]]) {
    for (const [time, probability] of [['12:00', 0], ['22:00', nightChance]]) {
      const snapshot = world(location, `489年5月5日 ${time}`);
      const { rows: [row], pickedRefs } = evaluateCompanionRail({ entries: [entry], snapshot, roll: () => 0 });
      assert.equal(snapshot.environment.ecology.gateMode, gateMode);
      assert.equal(row.named, true);
      assert.equal(row.probability, probability, `${location} ${time}`);
      assert.equal(row.eligible, probability > 0);
      assert.equal(pickedRefs.includes(entry.codexId), probability > 0);
      const radar = buildCreatureRadarView(entry, { snapshot, poolSource: 'companion', row, authoredGeo: entry.v2GeoScope.authoredGeo });
      assert.deepEqual(radar.gates.map(({ ok }) => ok), [true, true, true, probability > 0]);
      if (!probability) assert.match(radar.formula, /仅在夜晚出现，当前为白昼/);
      assert.deepEqual([radar.axes.safety.min, radar.axes.mana.min, radar.axes.intensity.max], [50, 30, 35]);
    }
  }
});

test('real W/65 uses inclusive two-slot gates and all four extreme cards preserve aftereffects',()=>{
  const glacier=byUid(phenomena,65);
  assert.deepEqual(glacier.rule.slotGates.map(({slot,min,max})=>[slot,min,max]),[['heat',112,155],['imbalance',72,110]]);
  assert.equal(glacier.v2GeoScope.subRegionIds.length,7);
  assert.equal(glacier.v2GeoScope.places.length,3);
  const site=readSite(world('风泣雪原'));
  for(const [heat,imbalance,expected] of [[112,72,true],[155,110,true],[111,72,false],[112,71,false],[154,111,false]]){
    assert.equal(evaluatePhenomenaRule(glacier,site,{heat,imbalance}).active,expected,`${heat} ${imbalance}`);
  }
  const expected={65:[['slot.drought',-38,12],['slot.imbalance',24,12]],78:[['slot.drought',-38,12],['slot.heat',-38,12]],79:[['slot.mana',38,16],['slot.heat',38,16],['slot.drought',24,16]],80:[['slot.mana',38,20],['slot.imbalance',-38,20]]};
  for(const [id,effects] of Object.entries(expected))assert.deepEqual(byUid(phenomena,+id).crossTickEffects.map(e=>[e.axis,e.offset,e.duration]),effects);
});

test('W/61 and W/59 preserve the authored season and three geographic branches',()=>{
  const bloom=byUid(resources.plants,61), fungus=byUid(resources.plants,59);
  assert.deepEqual(bloom.allowedMonths,[3,4,5]);
  assert.deepEqual(fungus.allowedMonths,[4,5,6,7,8]);
  assert.equal(resources.plants.filter(row=>row.allowedMonths.length).length,16);
  for(const plant of resources.plants)assert.deepEqual(plant.allowedPeriods,[],plant.name);
  for(const periodId of ['morning','noon','dusk','night'])assert.equal(floraMaterialEntryGate(bloom,local('卢泰西亚王庭与平原',5,periodId)).ok,true);
  assert.equal(floraMaterialEntryGate(bloom,local('卢泰西亚王庭与平原',10)).ok,false);
  assert.equal(floraMaterialEntryGate(bloom,local('翠庭城')).terrain.affinityMatched,false);
  assert.equal(floraMaterialEntryGate(bloom,local('翠庭城')).terrain.ok,true);
  for(const name of ['悲鸣沼泽','无尽树海北部','帝国西南行省地区·迷雾村'])assert.equal(floraMaterialEntryGate(fungus,local(name)).geography.scopeOk,true,name);
  assert.equal(floraMaterialEntryGate(fungus,local('帝国西南行省地区·迷雾村')).terrain.affinityMatched,false);
  assert.equal(floraMaterialEntryGate(fungus,local('帝国西南行省地区·迷雾村')).terrain.ok,true);
  assert.equal(floraMaterialEntryGate(fungus,local('白石镇')).ok,false);
});

test('W impact directives resolve completely including W/64→31 and W/86→2',()=>{
  const index=buildImpactIndex({creature:{all:worldMonsters},material:resources});
  let lines=0, directives=0;
  for(const raw of W){
    const entry=w3ReadEntity(raw);
    if(!entry?.impactText)continue;
    lines++;
    const parsed=parseImpactDirectives(entry.impactText,{sourceId:entry.id,line:entry.impactLine});
    const resolved=resolveImpacts(parsed.directives,index,{siteKey:'any'});
    assert.deepEqual([...parsed.diagnostics,...resolved.diagnostics],[],entry.name);
    assert.equal(resolved.contributions.length,parsed.directives.length,entry.name);
    directives+=parsed.directives.length;
    if(raw.uid===64||raw.uid===86)assert.ok(resolved.contributions.some(row=>row.guaranteed&&row.targetName===byUid(resources.all,raw.uid===64?31:2).name));
  }
  assert.deepEqual([lines,directives],[74,170]);
});
