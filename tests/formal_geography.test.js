'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const R=require('../src/regions');
const G=require('../src/effectiveGeo');
const E=require('../src/engine');
const N=require('../src/envKernel');
const C=require('../src/creatures');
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
