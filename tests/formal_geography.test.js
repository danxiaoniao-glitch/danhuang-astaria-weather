'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const R=require('../src/regions');
const G=require('../src/effectiveGeo');
const E=require('../src/engine');
const N=require('../src/envKernel');
const C=require('../src/creatures');
const {buildCompactSnapshot}=require('../src/bridge');
const {parseLoreEntries}=require('../src/loreScanner');
const {parsePhenomenaEntries,evaluatePhenomenaRule}=require('../src/phenologyRuleEngine');
const {readSite}=require('../src/phenology');
const wb=parseLoreEntries(require('../worldbooks/世界的世界书.json').entries);
const raw='复兴纪元489年-5月-5日-星期一-22:00';
const compute=(where,opt={})=>E.computeWorldWeather({seed:'formal-geo',worldTime:raw,worldLocation:where,...opt});

test('13/53 is the frozen default, with official markers and no deleted rows or author draft IDs',()=>{
  assert.equal(G.effGeoHasOverlay(),false);
  assert.equal(R.BASE_REGIONS.length,13);assert.equal(R.REGIONS.length,13);
  const subs=R.BASE_REGIONS.flatMap(r=>r.subRegions);
  assert.equal(subs.length,53);assert.equal(new Set(subs.map(s=>s.id)).size,53);
  assert.deepEqual(R.REGIONS.map(r=>r.subRegions.length),[3,7,7,2,1,6,3,2,5,4,3,4,6]);
  assert.equal(Object.keys(R.SUBREGION_BY_ID).length,53);
  assert.ok(!R.REGION_BY_ID.frost_ridge&&!R.REGION_BY_ID.storm_desert);
  for(const id of Object.keys(R.LEGACY_SUBREGION_REDIRECTS))assert.equal(R.SUBREGION_BY_ID[id],undefined,id);
  for(const r of R.BASE_REGIONS)for(const s of r.subRegions){
    assert.ok(Object.isFrozen(s.polygon)&&s.polygon.length>=3,s.id);
    assert.equal(s.regionId,r.id);assert.equal(G.getSubRegionShape(s.id).source,'polygon');
    assert.ok(!s.deleted&&!s.isCustom&&!s.id.includes('_custom_'),s.id);
    assert.equal(G.locateNormalizedPoint(r.nx,r.ny).regionId,r.id);
    for(const k of ['axisDelta','tags','keywords','extraTextKeywords','excludedMarkers','excludedTextKeywords','notes'])assert.ok(Object.hasOwn(s,k),`${s.id}:${k}`);
  }
});

test('official names, rewritten markers and removed IDs resolve only to their canonical locations',()=>{
  const cases={
    北部冻海:'exile_hidden_wind',永冻冰港:'exile_hidden_wind','北部冻海-破冰船':'exile_hidden_wind',深海大漩涡:'exile_ice_port',
    隐风关:'exile_blood_tundra',永冻冰原南部:'frost_ridge_spine',诸王陵寝:'frost_ridge_spine',风切堡:'nosgard_frostcoast',白曜城:'nosgard_windcut',
    内苍白海:'nosgard_inner_pale_sea','外苍白海破冰航线':'nosgard_outer_pale_sea',雾晶学院:'bernes_port',学院:'bernes_port',学院区:'bernes_port',汐潮学园区:'bernes_port',
    泣歌云海:'vania_sanctum',圣日镇:'vania_sanctum',栖羽城:'vania_sanctum','艾琉德雷姆·尼尔':'vania_sanctum',
    辰钟省:'trees_valencia',瓦伦蒂亚:'trees_valencia_city',白色据点:'swamp_blackmire',诺克瓦罗斯:'swamp_resonance',
    赛瑞利亚:'solentis_south_ocean',珍珠湾:'solentis_pearl_isles',风蚀荒原:'beast_frost',啸风沙原:'beast_frost',沉沙砾谷:'beast_frost',晶脉荒丘:'beast_frost',匿泉:'beast_frost',
    '巡天巨兽/巡天王庭':'storm_desert_behemoth','索伦蒂斯-商船':'solentis_throne',东海航线区:'augustium_raven'
  };
  for(const [term,id] of Object.entries({...R.LEGACY_SUBREGION_REDIRECTS,...cases}))assert.equal(R.resolveLocation(term).subRegionId,id,term);
  assert.equal(R.REGION_BY_ID.exile_frozen.name,'西北大陆');
  assert.equal(R.SUBREGION_BY_ID.frost_ridge_spine.regionId,'nosgard');
  assert.equal(R.SUBREGION_BY_ID.nosgard_frostcoast.name,'无尽海北海与风切半岛');
  assert.equal(R.SUBREGION_BY_ID.trees_south_coast.name,'无尽树海南部与沿海');
});

test('site weather and safety use the adopted microclimates, not the parent climate or an old city core',()=>{
  const locs=['暴风沙漠','巡天王庭','巡天巨兽背上'].map(x=>R.resolveLocation(x));
  assert.deepEqual(locs.map(x=>{const s=N.resolveSafetySite(x);return [s.equilibrium,s.gateMode,s.maxSize];}),[[64,'wild','colossal'],[74,'wild','colossal'],[88,'city','medium']]);
  const court=compute('巡天王庭',{worldTime:'复兴纪元489年-5月-5日-星期一-12:00'});
  assert.equal(court.currentSubRegion.base.kind,'rain');
  assert.equal(readSite(court).climateFamily,'arid_sand');
  assert.ok(court.currentRegion.todayPeriods.filter(p=>['noon','dusk'].includes(p.periodId)).every(p=>/雨/.test(p.label)));
  assert.ok(R.SUBREGION_BY_ID.beast_frost.axisDelta.temp>-14);
  assert.ok(R.SUBREGION_BY_ID.beast_rift_valley.axisDelta.temp<R.SUBREGION_BY_ID.beast_frost.axisDelta.temp);
  assert.equal(R.SUBREGION_BY_ID.frost_ridge_bishops.axisDelta.temp,-16);
  assert.ok(!R.SUBREGION_BY_ID.trees_valencia.tags.includes('rainforest'));
  for(const place of ['时钟塔内城','瓦伦蒂亚内城','汐潮学园区'])assert.equal(compute(place).environment.axes.safety,100,place);
  assert.equal(N.resolveSafetySite(R.resolveLocation('深海大漩涡')).equilibrium,10);
  const isle=compute('艾琉德雷姆·尼尔',{loreCatalog:wb});
  assert.equal(isle.environment.weather.kind,'special');assert.equal(isle.currentRegion.candidates.length,0);
  assert.ok(isle.currentRegion.todayPeriods.every(p=>p.label==='空岛·独立天候'));
  assert.deepEqual(isle.globalPhenomena,[]);assert.equal(isle.localSurprise,null);
});

test('star ring and white-night markers distinguish northern leaves and the poisonous plain',()=>{
  for(const place of ['毒麦原','永冻冰原北部','白港']){
    const s=compute(place);assert.equal(s.celestial.ringVisible,false,place);assert.equal(s.celestial.arcticWhiteNight,true,place);
  }
  for(const place of ['血苔原','深海大漩涡','永冻冰原南部','内苍白海','外苍白海','风切半岛']){
    const s=compute(place);assert.equal(s.celestial.ringVisible,true,place);assert.equal(s.celestial.arcticWhiteNight,false,place);
  }
});

test('old worldbook scopes stay narrow, and all twenty historical wasteland monster habitats still reach the northern steppe',()=>{
  const legacy=G.effGeoResolveScope({regionIds:['frost_ridge']});
  assert.deepEqual(legacy.subRegionIds,['frost_ridge_spine','frost_ridge_bishops']);assert.equal(legacy.wholeRegionIds.length,0);
  const author=label=>parseLoreEntries([{comment:'[DLC][天气][旧大区验证]',content:`适用大区：${label}\n景象：天光。`}]).all[0];
  for(const [term,allowed,blocked] of [['暴风沙漠','storm_desert_behemoth','beast_windwhisper'],['碎冕冰脊与碧霜寒地','frost_ridge_bishops','augustium_capital']]){
    const e=author(term);
    assert.ok(e.geoScope?.restricted,term);
    assert.equal(G.effGeoMatchesScope(e.geoScope,R.SUBREGION_BY_ID[allowed].regionId,allowed),true,term);
    assert.equal(G.effGeoMatchesScope(e.geoScope,R.SUBREGION_BY_ID[blocked].regionId,blocked),false,term);
    const [p]=parsePhenomenaEntries([{comment:'[DLC][现象][旧地理]',content:`现象分类：中性\n适用大区：${term}\n景象：天光。`}]);
    assert.equal(evaluatePhenomenaRule(p,readSite(compute(allowed)),{}).siteMatches,true);
    assert.equal(evaluatePhenomenaRule(p,readSite(compute(blocked)),{}).siteMatches,false);
  }
  const beasts=C.parseCreatureEntries(require('./historical-worldbooks').readHistoricalWorldbook('creature')).filter(e=>e.habitat.includes('风蚀荒原'));
  const north=compute('风蚀荒原'),court=compute('巡天王庭'),plain=compute('恒风草原南部');
  assert.equal(beasts.length,20);assert.ok(beasts.every(e=>C.evaluateCreature(e,north).gates[0].ok));
  assert.ok(beasts.some(e=>C.evaluateCreature(e,north).weight>0));
  for(const e of beasts){assert.equal(C.evaluateCreature(e,plain).gates[0].ok,false,e.name);assert.equal(C.evaluateCreature(e,court).gates[0].ok,false,e.name);}
  const cold=E.readActiveDisasters({事件:{随机灾厄:{状态:'爆发',当前灾厄:'冻灾',所属地区:'奥古斯提姆'}}},'碧霜省').disasters[0];
  assert.deepEqual(cold.regions,['augustium']);assert.deepEqual(cold.geoScope.subRegionIds,['frost_ridge_bishops']);
});

test.describe('MVU multi-segment location disambiguation & sanctuary consistency',()=>{
  test('1. reproduction case and foreign generic urban terms never hijack anchored cities',()=>{
    const cases=[
      ['中东部-奥古斯提姆帝国-辰钟省-甘蜜高地-时钟塔城-学院区-墨水与星轮书局','augustium','trees_valencia','trees_valencia','时钟塔内城'],
      ['中东部-奥古斯提姆帝国-辰钟省-甘蜜高地-时钟塔城外-荒野','augustium','trees_valencia','trees_valencia',null],
      ['奥古斯提姆帝国-艾瑟嘉德-皇家学院区-礼堂','augustium','augustium_capital','augustium_capital',null],
      ['无尽树海-瓦伦蒂亚-诺瓦·瓦伦蒂亚城-学院区','endless_trees','trees_valencia_city','trees_valencia_city','瓦伦蒂亚内城'],
      ['精灵王庭-卢泰西亚-古树学院','elven_court','elven_capital','elven_capital',null],
      ['精灵王庭-卢泰西亚-皇宫内院','elven_court','elven_capital','elven_capital',null],
      ['龙脊山脉-龙渊京-热泉坊','dragon_spine','dragon_mirror_lake','dragon_mirror_lake',null]
    ];
    for(const [input,regionId,subRegionId,explicitSubRegionId,sanctuaryName] of cases){
      const loc=R.resolveLocation(input);
      assert.equal(loc.regionId,regionId,input);
      assert.equal(loc.subRegionId,subRegionId,input);
      assert.equal(loc.explicitSubRegionId,explicitSubRegionId,input);
      assert.equal(loc.sanctuary?.name ?? null,sanctuaryName,input);
      assert.equal(Boolean(loc.ambiguousLocation),false,input);
    }
    const reproSnap=compute('中东部-奥古斯提姆帝国-辰钟省-甘蜜高地-时钟塔城-学院区-墨水与星轮书局');
    assert.equal(reproSnap.location.region.climateType,'temperate_plain');
    assert.equal(reproSnap.location.microTags.coast,false);
    const reproEnv=N.buildStandardEnvironment({location:reproSnap.location,base:{kind:'clear'},time:{totalSlots:100}});
    assert.equal(reproEnv.ecology.gateMode,'sanctuary');
    assert.equal(reproEnv.axes.safety,100);
    const compactRepro=buildCompactSnapshot(reproSnap);
    assert.equal(compactRepro.location.regionId,'augustium');
    assert.equal(compactRepro.location.explicitSubRegionId,'trees_valencia');
    assert.equal(compactRepro.location.sanctuary.name,'时钟塔内城');
    assert.equal(compactRepro.location.sanctuary.regionId,'augustium');
    assert.equal(compactRepro.location.sanctuary.subRegionId,'trees_valencia');
  });

  test('2. scoped generic terms still resolve within their own region or when passed standalone',()=>{
    const cases=[
      ['伯伦斯法环与雾晶港-学院区','bernes_fog','bernes_port','bernes_port','雾晶学院结界'],
      ['雾晶港-学院区','bernes_fog','bernes_port','bernes_port','雾晶学院结界'],
      ['伯伦斯·雾晶-雾晶学院-图书馆','bernes_fog','bernes_port','bernes_port','雾晶学院结界'],
      ['学院区','bernes_fog','bernes_port','bernes_port','雾晶学院结界'],
      ['学院区-炼金书屋','bernes_fog','bernes_port','bernes_port','雾晶学院结界'],
      ['奥古斯提姆帝国-艾瑟嘉德-皇宫内院','augustium','augustium_capital','augustium_capital','皇宫内院结界'],
      ['西北大陆-永冻冰原','exile_frozen','exile_hidden_wind','exile_hidden_wind',null],
      ['诺斯加德-永冻冰原','nosgard','frost_ridge_spine','frost_ridge_spine',null]
    ];
    for(const [input,regionId,subRegionId,explicitSubRegionId,sanctuaryName] of cases){
      const loc=R.resolveLocation(input);
      assert.equal(loc.regionId,regionId,input);
      assert.equal(loc.subRegionId,subRegionId,input);
      assert.equal(loc.explicitSubRegionId,explicitSubRegionId,input);
      assert.equal(loc.sanctuary?.name ?? null,sanctuaryName,input);
      assert.equal(Boolean(loc.ambiguousLocation),false,input);
    }
    // Same macro region but wrong subregion must not activate another subregion's sanctuary
    const wrongSubSanctuary=R.resolveLocation('奥古斯提姆帝国-红丘省-皇宫内院');
    assert.equal(wrongSubSanctuary.regionId,'augustium');
    assert.equal(wrongSubSanctuary.subRegionId,'augustium_redhill');
    assert.equal(wrongSubSanctuary.sanctuary,null);
  });

  test('3. generic terrain terms, single-char paren splits and macro echoes never hijack',()=>{
    const cases=[
      ['西北大陆-血苔原-古战场-残垣','exile_frozen','exile_blood_tundra','exile_blood_tundra',null],
      ['无尽树海-真菌洼地-深沼','endless_trees','trees_outposts','trees_outposts',null],
      ['诺斯加德-鎏金沃土-灰岩镇-金麦田','nosgard','nosgard_valleys','nosgard_valleys',null],
      ['诺斯加德-风切堡-无尽海近岸','nosgard','nosgard_frostcoast','nosgard_frostcoast',null],
      ['悲鸣沼泽-诺克瓦罗斯-旧帝国废墟','wailing_swamp','swamp_resonance','swamp_resonance',null],
      ['萨赫拉-阿兹哈尔-集市-北','sahra','sahra_oasis','sahra_oasis',null],
      ['艾瑟嘉德-外城-南','augustium','augustium_capital','augustium_capital',null],
      ['诺斯加德-白港-诺斯加德海事局','nosgard','nosgard_whiteport','nosgard_whiteport',null],
      ['伯伦斯法环与高空枢纽-伯伦斯观星台','bernes_fog','bernes_nexus','bernes_nexus','伯伦斯枢纽'],
      ['中东部-精灵王庭 · 卢森提亚-世界树地区-高地-眠根谷-中央平原区-墨水与星轮书局','elven_court','elven_root_cliff','elven_root_cliff',null]
    ];
    for(const [input,regionId,subRegionId,explicitSubRegionId,sanctuaryName] of cases){
      const loc=R.resolveLocation(input);
      assert.equal(loc.regionId,regionId,input);
      assert.equal(loc.subRegionId,subRegionId,input);
      assert.equal(loc.explicitSubRegionId,explicitSubRegionId,input);
      assert.equal(loc.sanctuary?.name ?? null,sanctuaryName,input);
      assert.equal(Boolean(loc.ambiguousLocation),false,input);
    }
    const geo=G.getEffectiveGeo();
    assert.ok(!geo.subRegionById.exile_hidden_wind.keywords.includes('北'));
    assert.ok(!geo.subRegionById.frost_ridge_spine.keywords.includes('南'));
    assert.ok(!geo.subRegionById.frost_ridge_bishops.keywords.some(k=>/[（）()]/.test(k)&&(!k.includes('（')||!k.includes('）'))));
  });

  test('4. legitimate cross-region entry vs foreign shop-name substring isolation',()=>{
    const cases=[
      ['兽族联盟-龙脊山脉-龙渊京','dragon_spine','dragon_mirror_lake','dragon_mirror_lake',null],
      ['诺斯加德-永冻冰港','exile_frozen','exile_hidden_wind','exile_hidden_wind',null],
      ['奥古斯提姆-照雾台地','bernes_fog','bernes_port','bernes_port',null],
      ['奥古斯提姆帝国-艾瑟嘉德-商业区-白港海产商行','augustium','augustium_capital','augustium_capital',null],
      ['奥古斯提姆-时钟塔城-瓦伦蒂亚旧书屋','augustium','trees_valencia','trees_valencia','时钟塔内城'],
      ['伯伦斯法环-照雾台地-时钟塔钟表行','bernes_fog','bernes_port','bernes_port',null],
      ['奥古斯提姆帝国-红丘省-暮林城-时钟塔钟表行','augustium','augustium_redhill','augustium_redhill',null],
      ['奥古斯提姆帝国-艾瑟嘉德-渡鸦港海鲜酒馆','augustium','augustium_capital','augustium_capital',null],
      ['无尽树海-真菌洼地-瓦伦蒂亚商行','endless_trees','trees_outposts','trees_outposts',null]
    ];
    for(const [input,regionId,subRegionId,explicitSubRegionId,sanctuaryName] of cases){
      const loc=R.resolveLocation(input);
      assert.equal(loc.regionId,regionId,input);
      assert.equal(loc.subRegionId,subRegionId,input);
      assert.equal(loc.explicitSubRegionId,explicitSubRegionId,input);
      assert.equal(loc.sanctuary?.name ?? null,sanctuaryName,input);
      assert.equal(Boolean(loc.ambiguousLocation),false,input);
    }
    assert.ok(R.SANCTUARIES.every(s=>typeof s.subRegionId==='string'&&s.subRegionId.length>0));
  });

  test('5. multi-segment homonym disambiguation with unknown trailing segments and geo-patch scoped keywords',()=>{
    const anchored=R.resolveLocation('西部-兽族联盟-龙脊·冬帷-炽岭-火山口营地');
    assert.equal(anchored.regionId,'dragon_spine');
    assert.equal(anchored.subRegionId,'dragon_ember_ridge');
    assert.equal(anchored.explicitSubRegionId,'dragon_ember_ridge');
    assert.equal(anchored.ambiguousLocation,undefined);

    const hyphenChain=R.resolveLocation('龙脊·冬帷-烬骨谷与炽岭火山带-炽岭');
    assert.equal(hyphenChain.regionId,'dragon_spine');
    assert.equal(hyphenChain.explicitSubRegionId,'dragon_ember_ridge');
    assert.equal(hyphenChain.ambiguousLocation,undefined);

    const ambiguous=R.resolveLocation('炽岭-临时营地');
    assert.equal(ambiguous.ambiguousLocation,true);
    assert.equal(ambiguous.explicitSubRegionId,undefined);
    assert.equal(ambiguous.geoScopeSubRegionId,null);
    assert.equal(ambiguous.subRegionId,R.REGION_BY_ID[ambiguous.regionId].subRegions[0].id);
    const ambigSnap=compute('炽岭-临时营地');
    assert.equal(ambigSnap.environment.location.ambiguousLocation,true);
    assert.equal(ambigSnap.environment.location.geoScopeSubRegionId,null);
    const compactAmbig=buildCompactSnapshot(ambigSnap);
    assert.equal(compactAmbig.location.ambiguousLocation,true);
    assert.equal(compactAmbig.location.geoScopeSubRegionId,null);

    // Geo-patch whitelist accepts scopedMacroKeywords and scopedTextKeywords
    try{
      G.applyEffectiveGeoPatches([{
        schema:'astaria.geo-patch.v1',
        macroPatches:{sahra:{scopedMacroKeywords:['沙盟']}},
        subRegionPatches:{bernes_port:{scopedTextKeywords:['实验街区']}}
      }]);
      assert.equal(R.resolveLocation('实验街区').explicitSubRegionId,'bernes_port');
      assert.equal(R.resolveLocation('奥古斯提姆帝国-艾瑟嘉德-实验街区').explicitSubRegionId,'augustium_capital');
      assert.equal(R.resolveLocation('奥古斯提姆帝国-艾瑟嘉德-沙盟商馆').regionId,'augustium');
    }finally{
      G.applyEffectiveGeoPatches([]);
    }
  });
});
