const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { parseLoreEntries, w3ReadDossier, w3ReadEntity, extractImageUrls, scanActiveWorldbooks, expandWorldbookPackRows } = require('../src/loreScanner');
const { createDomainRegistry } = require('../src/domainRegistry');
const { parseCreatureEntries } = require('../src/creatures');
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
const external=process.env.AW_MONSTER_BOOK||`${__dirname}/../docs/命定拓展-魔兽拓展_已配图.json`;
const M=readBook(external);
const weather=parseLoreEntries(W), phenomena=parsePhenomenaEntries(W), resources=parseW3ResourceEntries(W);
const worldMonsters=parseCreatureEntries(W);
const byName=(rows,name)=>{
  const matches=rows.filter(row=>row.name===name);
  assert.equal(matches.length,1,`exactly one catalog entry for ${name}`);
  return matches[0];
};
const world=(where,time='489年5月5日 12:00')=>computeWorldWeather({seed:'v21-real',worldLocation:where,worldTime:time,loreCatalog:weather});
const local=(where,month=5,periodId='noon',kind='clear')=>({...resolveLocation(where),month,periodId,weather:{kind}});

test('the mounted 5-in-1 book ingests all six packs without dossier or phenomenon diagnostics',async()=>{
  assert.equal(W.length,9);
  assert.equal(W.filter(row=>row.enabled!==false&&!row.disable).length,8);
  const volumes=['[天象]第二卷','[天象]第一卷','[现象]','[生物]','[植物]','[材料]'].map(name=>`[DLC][总集]${name}`);
  assert.deepEqual(W.filter(row=>row.comment.startsWith('[DLC][总集]')).map(row=>row.comment),volumes);
  const before=JSON.stringify(W);
  const registry=createDomainRegistry();
  for(const spec of [createWeatherDomain(),createCreatureDomain(),createPhenologyDomain(createPhenologyExtensions()),createMaterialDomain()]) registry.registerDomain(spec);
  const reports=[];
  const book='阿斯塔利亚 · 世界';
  let mounted;
  await scanActiveWorldbooks({getGlobalWorldbookNames:()=>[book],getWorldbook:()=>W},
    report=>reports.push(report),all=>{
      mounted=all;
      registry.ingest(all);
      return registry.getCatalog('weather');
    });
  assert.equal(JSON.stringify(W),before);
  const report=reports.find(row=>row.status==='completed');
  assert.deepEqual(report?.warnings,[]);
  assert.equal(report.rawEntryCount,301);
  assert.deepEqual(report.books,[{name:book,status:'read',entryCount:301,unchanged:false}]);
  assert.equal(mounted.length,301);
  assert.equal(mounted.filter(row=>row.enabled!==false&&!row.disable).length,299);
  assert.deepEqual(mounted.filter(row=>row.enabled===false||row.disable).map(row=>row.comment),
    ['[DLC][天气][交融天象论]','[DLC][神秘学][七曜星辰与群星司职总则] v2.1.4']);
  assert.deepEqual(volumes.map(comment=>mounted.filter(row=>row._packContainerComment===comment).length),
    [2,100,69,43,43,41]);
  assert.ok(mounted.every(row=>row._world===book));
  const entities=mounted.map(row=>w3ReadEntity(row));
  // Authored weather totals include management/overview rows; the catalog does not.
  assert.equal(entities.filter(row=>row?.subkind==='weather').length,82);
  assert.equal(entities.filter(row=>row?.subkind==='disaster').length,22);
  assert.equal(entities.filter(row=>row?.role==='entry').length,297);
  assert.deepEqual(entities.flatMap(row=>row?.diagnostics||[]),[]);
  const catalog=registry.getCatalog('weather');
  assert.equal(catalog.all.length,101);
  assert.equal(catalog.enabled.length,101);
  assert.equal(catalog.worldbookMeta.status,'matched');
  assert.equal(catalog.worldbookMeta.enabledLoreCount,297);
  assert.equal(catalog.all.filter(row=>row.tier==='disaster').length,21);
  const ingestedPhenomena=registry.getCatalog('phenology').all;
  assert.equal(ingestedPhenomena.length,69);
  assert.equal(catalog.byName['史莱姆雨'],undefined);
  assert.ok(byName(ingestedPhenomena,'史莱姆雨'));
  assert.equal(registry.getCatalog('creature').all.length,43);
  const ingestedResources=registry.getCatalog('material');
  assert.equal(ingestedResources.all.length,84);
  assert.equal(ingestedResources.plants.length,43);
  assert.equal(ingestedResources.materials.length,41);
  const dossiers=entities.filter(row=>row?.domain==='phenology');
  for(const name of ['曼德拉草大声唱！','小动物打架','猫咪的午夜会','群星正位之时']){
    const parsed=byName(ingestedPhenomena,name);
    const authored=byName(dossiers,name);
    assert.equal(parsed.sourceKey,authored.sourceKey,name);
    assert.deepEqual(authored.diagnostics,[],name);
  }
});

test('workshop-tagged real worldbook preserves domain routing, management exclusions and version counts',async()=>{
  const tag=title=>`[WS] [工坊] ${title}`;
  const tagged=W.map(row=>({...row,comment:tag(row.comment)}));
  const expanded=expandWorldbookPackRows(W);
  const standalone=expanded.map(row=>({...row,comment:tag(row.comment)}));
  const registry=createDomainRegistry();
  for(const spec of [createWeatherDomain(),createCreatureDomain(),createPhenologyDomain(createPhenologyExtensions()),createMaterialDomain()]) registry.registerDomain(spec);
  for(const input of [tagged,standalone]){
    await scanActiveWorldbooks({getGlobalWorldbookNames:()=>['工坊世界'],getWorldbook:()=>input},null,rows=>{
      assert.equal(rows.length,301);
      const occult=rows.find(row=>row.comment.includes('[DLC][神秘学]'));
      assert.equal(occult.comment,tag('[DLC][神秘学][七曜星辰与群星司职总则] v2.1.4'));
      assert.equal(w3ReadEntity(occult)?.role,'occultMeta');
      const overview=rows.find(row=>row.comment.includes('[世界天象总览]'));
      assert.equal(w3ReadEntity(overview)?.role,'meta');
      registry.ingest(rows);
      const catalog=registry.getCatalog('weather');
      assert.deepEqual(catalog.all.map(row=>row.name),weather.all.map(row=>row.name));
      assert.equal(catalog.worldbookMeta.installedWorldbook,'2.1.4');
      assert.equal(catalog.worldbookMeta.status,'matched');
      assert.equal(catalog.worldbookMeta.enabledLoreCount,297);
      assert.equal(parseLoreEntries(rows).sourceList.length,weather.sourceList.length);
      assert.deepEqual(registry.getCatalog('phenology').all.map(row=>row.name),phenomena.map(row=>row.name));
      assert.deepEqual(registry.getCatalog('creature').all.map(row=>row.name),worldMonsters.map(row=>row.name));
      assert.deepEqual(registry.getCatalog('material').all.map(row=>row.name),resources.all.map(row=>row.name));
      return catalog;
    });
  }
  assert.deepEqual(expandWorldbookPackRows([{comment:tag('[DLC][总集][天象]第一卷'),content:'空总集'}]),[]);
  const example={comment:'[WS][普通说明]',content:'示例：[DLC][总集][天象]'};
  assert.deepEqual(expandWorldbookPackRows([example]),[example]);
  assert.equal(w3ReadEntity(example),null);
  for(const prefix of ['', '[WS] [工坊] ']){
    const [monster]=parseCreatureEntries([{comment:`${prefix}[DLC][魔物][无外壳样本]`,content:'核心定义: 旧式散装档案。'}]);
    assert.equal(monster?.name,'无外壳样本');
  }
});

test('real world and illustration catalogs parse every enabled monster dossier and preserve image ordering',()=>{
  const monsters=parseCreatureEntries(M);
  assert.equal(monsters.filter(e=>!e.disabled).length,111);
  // The illustration export may omit the disabled historical overview; it must never enter the enabled catalog.
  const historicalOverview = '潮陆裂天·本体';
  const hasOverview = M.some(row => row.comment === '[DLC][事件][潮陆裂天]本体'
    || row.content?.includes(`${historicalOverview}:`) || row.content?.includes(`${historicalOverview}：`));
  assert.deepEqual(monsters.filter(e=>e.disabled).map(e=>e.name),hasOverview?[historicalOverview]:[]);
  assert.ok(!monsters.some(entry => entry.name === historicalOverview && !entry.disabled));
  assert.ok(expandWorldbookPackRows(M).every(row=>!/仙子小鼠|黑帽星杖猫/.test(row.content)));
  for(const name of ['仙子小鼠','黑帽星杖猫'])assert.equal(byName(worldMonsters,name).admission.channel,'companion');
  for(const [book,entries] of [[W,worldMonsters],[M,monsters.filter(e=>!e.disabled)]]){
    const authored=expandWorldbookPackRows(book).map(raw=>[raw,w3ReadEntity(raw)])
      .filter(([,dossier])=>dossier?.subkind==='monster'&&!dossier.disabled);
    assert.equal(entries.length,book===W?43:111);
    assert.equal(authored.length,entries.length);
    for(const [raw,dossier] of authored){
      const row=byName(entries,dossier.name);
      const frequency=dossier.fields['生态频率']||dossier.fields['生态频度'];
      if(frequency)assert.equal(row.rarityLabel,frequency,row.name);
      assert.equal(row.occultProperty,dossier.fields['性质与神秘学定性']||null,row.name);
      assert.deepEqual(row.imageUrls,extractImageUrls(raw.content),row.name);
    }
  }
  const moss=byName(monsters,'苔背芽兽');
  assert.equal(moss.disabled,false);
  assert.equal(moss.admission.channel,'wild_encounter');
  assert.equal(creatureSelectRemoteHook(moss,{weatherLabel:'小雨'}).matched,true);
});

test('all real weather cards retain three compiled numeric bounds; static comet cannot be chased',()=>{
  for(const row of weather.all){
    for(const axis of ['temp','moist','magic']){
      const bounds=row.rule.axes[axis];
      assert.ok(bounds?.length===2&&bounds.every(Number.isFinite),`${row.name} ${axis}`);
    }
  }
  const comet=byName(weather.all,'天帷大彗');
  assert.equal(comet.admission.channel,'codex_only');
  assert.deepEqual(extractChasedPhenomena(['追寻天帷大彗和天帷彗星'],weather),[]);
  assert.equal(evaluateEntryRadar(comet,world('白石镇')).probPct,null);
  const swarm=byName(weather.all,'蝗灾');
  assert.deepEqual(swarm.allowedMonths,[3,4,5,6,7,8,9]);
  const loc=resolveLocation('恒风草原');
  const axes={effectiveTemp:65,effectiveMoist:20,effectiveMagic:60};
  for(const id of ['morning','noon','dusk','night']){
    const date={month:5,periodId:id};
    assert.equal(matchEntryCondition(swarm,loc.region,date,{kind:'clear'},axes,{},loc,false),id!=='night');
    assert.equal(matchEntryCondition(swarm,loc.region,date,{kind:'snow'},axes,{},loc,false),false);
  }
});

test('real 罐装小球 and 游荡雨狩 respect companion and wild geographic channels',()=>{
  const pet=byName(worldMonsters,'罐装小球');
  const rain=byName(worldMonsters,'游荡雨狩');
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

// Compact excerpt of the v2.1.0 pack (83c09c2, creature volume UID 3,
// block 027). Preserve its original weight, scope and authored gate fields.
const archivedTapir = {
  uid: 3,
  comment: '[DLC][总集][生物]',
  content: [
    '=== [DLC][魔物][枕边小貘] ===',
    '编号: 027',
    '外号: 食梦貘、貘',
    '枕边小貘:',
    '  生物分类: 魔造使魔-梦境魔宠',
    '  生命层级: 第一层级至第二层级',
    '  稀有权重: 0.08',
    '  出现时段: 夜晚',
    '  出现大区: 无',
    '  出现子区: 天镜湖湿地、卢泰西亚王庭与平原、世界树地区、雾晶港湾与照雾台地',
    '  出现城市/区域: 红叶镇、白石修道院、白石镇、银溪镇、艾瑟嘉德、翠庭城、霜叶之森、林歌城、白曜城、圣都、潮汐王座、风信子城、诺瓦·瓦伦蒂亚城',
    '  出现地貌: 城镇、圣地、森林',
    '  三维偏好:',
    '    生境安全: [50, 100]',
    '    魔力浓度: [30, 95]',
    '    气候剧烈: [0, 35]'
  ].join('\n')
};

test('archived and current 枕边小貘 use the exact named city and night gate in town and its outskirts', () => {
  for(const entry of [byName(parseCreatureEntries([archivedTapir]),'枕边小貘'),byName(worldMonsters,'枕边小貘')]){
    assertTapirGates(entry);
  }
});

function assertTapirGates(entry) {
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
}

test('real 冰川消融 uses inclusive two-slot gates and all four extreme cards preserve aftereffects',()=>{
  const glacier=byName(phenomena,'冰川消融');
  assert.deepEqual(glacier.rule.slotGates.map(({slot,min,max})=>[slot,min,max]),[['heat',112,155],['imbalance',72,110]]);
  assert.equal(glacier.v2GeoScope.subRegionIds.length,7);
  assert.equal(glacier.v2GeoScope.places.length,3);
  const site=readSite(world('风泣雪原'));
  for(const [heat,imbalance,expected] of [[112,72,true],[155,110,true],[111,72,false],[112,71,false],[154,111,false]]){
    assert.equal(evaluatePhenomenaRule(glacier,site,{heat,imbalance}).active,expected,`${heat} ${imbalance}`);
  }
  const expected={
    冰川消融:[['slot.drought',-38,12],['slot.imbalance',24,12]],
    吞噬海岸线:[['slot.drought',-38,12],['slot.heat',-38,12]],
    地区撕裂:[['slot.mana',38,16],['slot.heat',38,16],['slot.drought',24,16]],
    世界树盛放:[['slot.mana',38,20],['slot.imbalance',-38,20]]
  };
  for(const [name,effects] of Object.entries(expected))assert.deepEqual(byName(phenomena,name).crossTickEffects.map(e=>[e.axis,e.offset,e.duration]),effects);
});

test('resource usage sections recover one extra indent without flattening genuine nested fields',()=>{
  for(const [domain,classification,acquisition] of [
    ['植物','植物分类','获取与生长环境'], ['材料','材料分类','获取与保存方式']
  ]){
    for(const [headerIndent,childIndent,summary] of [[2,4,''],[4,4,''],[4,6,'用途提要']]){
      const raw={comment:`[DLC][${domain}][缩进样本]`,content:[
        '缩进样本:', `  ${classification}: 样本`, '  出现大区: 全大陆',
        '  三维偏好:', '    特性与用途: 保持嵌套',
        `  ${acquisition}: 获取正文`, `${' '.repeat(headerIndent)}特性与用途:${summary ? ` ${summary}` : ''}`,
        `${' '.repeat(childIndent)}用途甲: 用途正文`, `${' '.repeat(childIndent)}用途乙: 另一用途`,
        '  外观特征: 样本外观'
      ].join('\n')};
      const {fields,records}=w3ReadDossier(raw);
      assert.equal(fields[acquisition],'获取正文');
      assert.equal(records[acquisition].endLine,6);
      assert.equal(records['特性与用途'].line,7);
      assert.equal(records['特性与用途'].endLine,9);
      assert.equal(records['特性与用途'].value,summary);
      assert.deepEqual(records['特性与用途'].children.map(({key,text})=>[key,text]),
        [['用途甲','用途正文'],['用途乙','另一用途']]);
      assert.deepEqual(records['三维偏好'].children.map(({key,text})=>[key,text]),[['特性与用途','保持嵌套']]);
      const [entry]=parseW3ResourceEntries([raw]).all;
      assert.equal(entry.fragments.find(row=>row.key==='usage').text,fields['特性与用途']);
    }
  }
  for(const label of ['特性','用途']){
    const dossier=w3ReadDossier(`缩进样本:\n  获取与生长环境: 获取正文\n    ${label}:\n  外观特征: 样本外观`);
    assert.equal(dossier.fields['获取与生长环境'],'获取正文');
    assert.equal(dossier.fields[label],'');
    assert.equal(dossier.records[label].line,3);
  }
  const mapping=w3ReadDossier('缩进样本:\n  获取与保存方式:\n    采集: 晴日\n    用途:\n      储存: 防潮');
  assert.equal(mapping.records['用途'],undefined);
  assert.deepEqual(mapping.records['获取与保存方式'].children.map(child=>child.key),['采集','用途']);
});

test('all 84 packed resources spell out usage separately from acquisition and expose usage fragments',()=>{
  for(const [catalog,acquisition,count] of [
    [resources.plants,'获取与生长环境',43], [resources.materials,'获取与保存方式',41]
  ]){
    assert.equal(catalog.length,count);
    for(const entry of catalog){
      const usage=entry.fieldRecords['特性与用途'];
      assert.ok(usage?.text&&usage.children.length,entry.name);
      assert.ok(usage.children.every(child=>child.text.trim()),entry.name);
      assert.equal(usage.indent,2,entry.name);
      assert.equal(entry.fields['特性与用途'],usage.text,entry.name);
      assert.equal(entry.usage,usage.text,entry.name);
      assert.equal(entry.fragments.find(row=>row.key==='usage')?.text,usage.text,entry.name);
      const acquisitionRecord=entry.fieldRecords[acquisition];
      assert.ok(acquisitionRecord?.text,entry.name);
      assert.ok(acquisitionRecord.endLine<usage.line,entry.name);
      assert.doesNotMatch(acquisitionRecord.text,/特性与用途\s*[:：]/,entry.name);
    }
  }
});

test('packed plants preserve authored seasons, time gates and all three geographic branches',()=>{
  const bloom=byName(resources.plants,'大蒲公英'), fungus=byName(resources.plants,'亮闪闪幻菌');
  assert.deepEqual(bloom.allowedMonths,[3,4,5]);
  assert.deepEqual(fungus.allowedMonths,[4,5,6,7,8]);
  assert.equal(resources.plants.filter(row=>row.allowedMonths.length).length,27);
  const periodByLabel={全天:[], '早晨、中午、黄昏':['morning','noon','dusk'], 夜晚:['night'],
    '黄昏、夜晚':['dusk','night'], '早晨、黄昏、夜晚':['morning','dusk','night'], '早晨、夜晚':['morning','night']};
  const authoredPlants=expandWorldbookPackRows(W).map(row=>w3ReadEntity(row)).filter(row=>row?.subkind==='plant');
  assert.equal(authoredPlants.length,43);
  assert.equal(resources.plants.filter(row=>row.allowedPeriods.length).length,22);
  for(const dossier of authoredPlants){
    const label=dossier.fields['出现时段'];
    assert.ok(Object.hasOwn(periodByLabel,label),`${dossier.name}: ${label}`);
    assert.deepEqual(byName(resources.plants,dossier.name).allowedPeriods,periodByLabel[label],dossier.name);
  }
  for(const periodId of ['morning','noon','dusk','night']){
    assert.equal(floraMaterialEntryGate(bloom,local('卢泰西亚王庭与平原',5,periodId)).ok,periodId!=='night',periodId);
    assert.equal(floraMaterialEntryGate(fungus,local('悲鸣沼泽',5,periodId)).ok,periodId==='night',periodId);
  }
  assert.equal(floraMaterialEntryGate(bloom,local('卢泰西亚王庭与平原',10)).ok,false);
  assert.equal(floraMaterialEntryGate(bloom,local('翠庭城')).terrain.affinityMatched,false);
  assert.equal(floraMaterialEntryGate(bloom,local('翠庭城')).terrain.ok,true);
  for(const name of ['悲鸣沼泽','无尽树海北部','帝国西南行省地区·迷雾村']){
    const gate=floraMaterialEntryGate(fungus,local(name,5,'night'));
    assert.equal(gate.geography.scopeOk,true,name);
    assert.equal(gate.ok,true,name);
  }
  assert.equal(floraMaterialEntryGate(fungus,local('帝国西南行省地区·迷雾村',5,'night')).terrain.affinityMatched,false);
  assert.equal(floraMaterialEntryGate(fungus,local('帝国西南行省地区·迷雾村',5,'night')).terrain.ok,true);
  assert.equal(floraMaterialEntryGate(fungus,local('白石镇',5,'night')).ok,false);
  for(const kind of ['rain','snow']){
    assert.equal(floraMaterialEntryGate(bloom,local('卢泰西亚王庭与平原',5,'noon',kind)).ok,false,kind);
    assert.equal(floraMaterialEntryGate(fungus,local('悲鸣沼泽',5,'night',kind)).ok,false,kind);
  }
});

test('all 211 packed impact directives resolve, including the named guaranteed material and plant links',()=>{
  const index=buildImpactIndex({creature:worldMonsters,plants:resources.plants,material:resources.materials});
  const expected=new Map([
    ['天之泪雨·平息','温银天泪'], ['清泉涌现','山泉活水'], ['曼德拉草大声唱！','曼德拉草']
  ]);
  const checked=new Set();
  let lines=0, directives=0, catLinkChecked=false;
  for(const raw of expandWorldbookPackRows(W)){
    const entry=w3ReadEntity(raw);
    if(!entry?.impactText)continue;
    lines++;
    const parsed=parseImpactDirectives(entry.impactText,{sourceId:entry.id,line:entry.impactLine});
    const resolved=resolveImpacts(parsed.directives,index,{siteKey:'any'});
    assert.deepEqual([...parsed.diagnostics,...resolved.diagnostics],[],entry.name);
    assert.equal(resolved.contributions.length,parsed.directives.length,entry.name);
    directives+=parsed.directives.length;
    if(entry.name==='猫咪的午夜会'){
      const cat=resolved.contributions.find(row=>row.targetName==='黑帽星杖猫');
      assert.equal(cat?.multiplier,4.2);
      catLinkChecked=true;
    }
    if(expected.has(entry.name)){
      assert.ok(resolved.contributions.some(row=>row.guaranteed&&row.targetName===expected.get(entry.name)),entry.name);
      checked.add(entry.name);
    }
  }
  assert.deepEqual(checked,new Set(expected.keys()));
  assert.equal(catLinkChecked,true);
  assert.deepEqual([lines,directives],[87,211]);
});
