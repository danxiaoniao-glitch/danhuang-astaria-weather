'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRegionalResources, parseW3ResourceEntries, floraMaterialEntryGate } = require('../src/floraMaterialPool');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { buildImpactIndex, collectImpactContributions } = require('../src/impactBridge');
const { buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
const { estimateTextTokens } = require('../src/bridge');
const { poolAdmParseGeo, poolAdmMatchGeo, poolAdmMonths, poolAdmPeriods } = require('../src/poolAdmission');
const { getEffectiveGeo } = require('../src/effectiveGeo');

const { worldbook, editPackedDossier, readPack214 } = require('./pack5in1_turn_fixture');
const catalogs = parseW3ResourceEntries(worldbook);
const { plants, materials } = catalogs;

function names(result) { return result.all.map(row => row.entryId); }
function site(overrides = {}) {
  return {
    regionId: 'nosgard', subRegionId: 'nosgard_windcut', siteName: '霜叶之森',
    siteTags: ['forest', 'cliff'], month: 3, periodId: 'night', weather: 'clear', isOutdoor: true,
    ...overrides,
  };
}

function resource(name) {
  return [...plants, ...materials].find(entry => entry.name === name);
}

test('real W3 plant/material catalogs produce stable, non-injecting resource snapshots', () => {
  const catalogs = parseW3ResourceEntries(readPack214());
  const { plants, materials } = catalogs;
  assert.equal(plants.length, 43);
  assert.equal(materials.length, 41);
  assert.equal(catalogs.all.length, 84);
  const args = { catalogs, site: site(), seed: 'w3-resource-stability', totalSlots: 11, policy: { allowExclusive: true } };
  const first = buildRegionalResources(args);
  const second = buildRegionalResources(args);
  assert.deepEqual(names(first), names(second));
  assert.equal(first.tokenCount, 0);
  assert.equal(first.promptText, '');
  assert.equal(first.empty, false);
  assert.equal(first.rows.length, 84);
  for (const { entry } of first.rows) {
    assert.ok(entry.name);
    assert.match(entry.sourceUid, /^\d+::\d+$/);
    const isPlant = entry.subkind === 'plant';
    assert.equal(entry.admission.channel, isPlant ? 'plant_pool' : 'impact_only', entry.name);
    assert.equal(entry.admission.reason, isPlant ? 'admitted' : 'domain_on_demand', entry.name);
    assert.equal(entry.admission.poolEligible, isPlant, entry.name);
  }
  assert.deepEqual(first.guaranteedRefs, []);
  assert.deepEqual(first,second);
  assert.deepEqual(names(buildRegionalResources({...args,seed:'different',totalSlots:12})),names(first));
  assert.deepEqual(first.deliveredRefs,[]);
});

test('plant geography and season stay hard while declared terrain is soft', () => {
  const nightBloom = resource('为夜绽放');
  assert.ok(nightBloom);
  const pass = floraMaterialEntryGate(nightBloom, site());
  assert.equal(pass.ok, true);
  const offSeason = floraMaterialEntryGate(nightBloom, site({ month: 2 }));
  assert.equal(offSeason.month.ok, false);
  assert.equal(offSeason.ok, false);
  const daytime = floraMaterialEntryGate(nightBloom, site({ periodId: 'noon' }));
  assert.equal(daytime.period.ok, false);
  assert.equal(daytime.ok, false);
  const rain = floraMaterialEntryGate(nightBloom, site({ weather: 'rain' }));
  assert.equal(rain.sky.ok, false);
  assert.equal(rain.ok, false);
  // Region alone is not enough for a named place; the two declared subregions also qualify.
  assert.equal(floraMaterialEntryGate(nightBloom, site({ siteName: '风切堡' })).ok, false);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ regionId: 'elven_court', subRegionId: 'elven_capital', siteName: '卢泰西亚王庭与平原' })).ok, true);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ regionId: 'augustium', subRegionId: 'augustium_raven', siteName: '渡鸦港' })).ok, false);
  const mismatch = floraMaterialEntryGate(nightBloom, site({ siteTags: ['desert'] }));
  assert.equal(mismatch.ok, true);
  assert.equal(mismatch.terrain.affinityMatched, false);

  const crystal = resource('沙之魔晶');
  const crystalSite = { siteTags: ['desert'], month: 8, periodId: 'noon', isOutdoor: true };
  assert.equal(floraMaterialEntryGate(crystal, { ...crystalSite,
    regionId: 'beast_steppe', subRegionId: 'beast_frost', siteName: '晶脉荒丘' }).ok, true);
  assert.equal(floraMaterialEntryGate(crystal, { ...crystalSite,
    regionId: 'sahra', subRegionId: 'sahra_dunes', siteName: '沙漠腹地' }).ok, true);
  assert.equal(floraMaterialEntryGate(crystal, site({ siteName: '风蚀荒原' })).ok, false);
});

test('P0-2: V2 include tiers stay a union and exclusions override every branch', () => {
  const fields = { '出现大区': 'nosgard', '出现子区': 'beast_frost', '出现城市/区域': '测试营地',
    '排除子区': 'nosgard_windcut', '排除地点': '封闭营地' };
  const geoScope = poolAdmParseGeo(fields, getEffectiveGeo());
  assert.deepEqual(geoScope.unresolved, []);
  assert.deepEqual(geoScope.places.find(row => row.term === '测试营地').parents, []);
  const cases = [
    [site({ subRegionId: 'nosgard_whiteport', siteName: '白港' }), true],
    [site({ regionId: 'beast_steppe', subRegionId: 'beast_frost', siteName: '别处' }), true],
    [site({ regionId: 'augustium', subRegionId: 'augustium_capital', siteName: '测试营地' }), true],
    [site({ siteName: '测试营地' }), false],
    [site({ subRegionId: 'nosgard_whiteport', siteName: '封闭营地' }), false],
    [site({ regionId: 'augustium', subRegionId: 'augustium_capital', siteName: '测试营地分站' }), false],
    [site({ regionId: 'augustium', subRegionId: 'augustium_capital', siteName: '别处' }), false]
  ];
  for (const domain of ['plant','material']) for (const [localSite, expected] of cases) {
    const entry = { name: domain, domain, fields, geoScope };
    assert.equal(floraMaterialEntryGate(entry, localSite).ok, expected, `${domain}:${localSite.siteName}`);
  }
  const unknown = poolAdmParseGeo({ '出现子区': '尚不存在的子区' }, getEffectiveGeo());
  assert.deepEqual(unknown.unresolved, ['尚不存在的子区']);
  assert.equal(poolAdmMatchGeo(unknown, site()), false);
  const knownPlace = poolAdmParseGeo({ '出现城市/区域': '白港' }, getEffectiveGeo());
  assert.equal(poolAdmMatchGeo(knownPlace, site({ siteName: '白港' })), false, 'a known city retains its parent constraint');
  assert.equal(poolAdmMatchGeo(knownPlace, { regionId:'nosgard', subRegionId:'nosgard_whiteport', raw:'白港' }), true);
});

test('P0-2: place-only dossiers enter the real plant random pool and material candidate pool', () => {
  const catalogs = parseW3ResourceEntries(['植物','材料'].map((kind,i) => ({uid:950+i,
    comment:`[DLC][${kind}][营地${kind}]`,
    content:`营地${kind}:\n  ${kind}分类: ${kind==='植物'?'奇异植物':'超凡矿物'}\n  出现城市/区域: 玩家营地\n  核心定义: 地标资源。`})));
  assert.equal(catalogs.all.length,2);
  assert.equal(catalogs.plants[0].admission.poolEligible,true);
  const at = name => buildRegionalResources({catalogs,site:site({siteName:name,isOutdoor:true,gateMode:'wild'})});
  const matched = at('玩家营地');
  assert.equal(matched.all.length,2);
  assert.equal(matched.plantPoolSummary.randomPoolCount,1);
  assert.equal(matched.plants[0].probability,0.34);
  assert.equal(at('玩家营地分站').all.length,0);
  assert.equal(at('营地').all.length,0);
});

test('P0-2: legacy geography intersects tiers with exact places and keeps material terrain hard', () => {
  const entry = { name:'旧卡', domain:'material', regionIds:['nosgard'], subRegionIds:['nosgard_windcut'],
    fields:{ '出现城市/区域':'临时营地', '出现地貌':'森林' } };
  assert.equal(floraMaterialEntryGate(entry, site({siteName:'临时营地'})).ok, true);
  for (const overrides of [
    {regionId:'beast_steppe'}, {subRegionId:'nosgard_whiteport'}, {siteName:'临时营地分站'},
    {siteName:'营地'}, {siteTags:['desert']}
  ]) assert.equal(floraMaterialEntryGate(entry, site({siteName:'临时营地',...overrides})).ok, false);
  assert.equal(floraMaterialEntryGate({...entry,domain:'plant'},site({siteName:'临时营地',siteTags:['desert']})).ok,true);
  const excluded={...entry,fields:{...entry.fields,'排除地点':'临时营地'}};
  assert.equal(floraMaterialEntryGate(excluded,site({siteName:'临时营地'})).ok,false);
});

test('P0-2: shared time parsers retain strict V2 and explicit legacy compatibility', () => {
  assert.deepEqual(poolAdmMonths('11月至2月、排除12月'),{
    declared:true,allowedMonths:[11,12,1,2],excludedMonths:[12],valid:true
  });
  assert.deepEqual(poolAdmMonths([1,3]),{declared:true,allowedMonths:[1,3],excludedMonths:[],valid:true});
  for (const value of [[0,13], ['oops'], '13月', '5月、未知']) assert.equal(poolAdmMonths(value).valid,false);
  assert.equal(poolAdmMonths('春夏').valid,false);
  assert.deepEqual(poolAdmMonths('春夏',{legacy:true}).allowedMonths,[1,2,3,4,5,6]);
  assert.deepEqual(poolAdmPeriods(['清晨','夜晚']).allowedPeriods,['morning','night']);
  assert.equal(poolAdmPeriods(['night','错误时段']).valid,false);
  assert.deepEqual(poolAdmPeriods('仅在黄昏时段').allowedPeriods,['dusk']);
  assert.deepEqual(poolAdmPeriods('午后开放',{legacy:true}).allowedPeriods,['noon']);
  const legacy={name:'旧时令材料',domain:'material',fields:{'时令':'冬','出现时段':'午后开放'}};
  assert.equal(floraMaterialEntryGate(legacy,site({month:11,periodId:'noon'})).ok,true);
  assert.equal(floraMaterialEntryGate(legacy,site({month:3,periodId:'noon'})).ok,false);
  assert.equal(floraMaterialEntryGate(legacy,site({month:11,periodId:'night'})).ok,false);
  const strict={name:'V2时令',domain:'plant',fields:{'出现大区':'全大陆','时令':'11月至2月、排除12月'},
    geoScope:poolAdmParseGeo({'出现大区':'全大陆'},getEffectiveGeo())};
  assert.equal(floraMaterialEntryGate(strict,site({month:1})).ok,true);
  assert.equal(floraMaterialEntryGate(strict,site({month:12})).ok,false);
  assert.equal(floraMaterialEntryGate({...strict,months:[1,13]},site({month:1})).ok,false);
  assert.equal(floraMaterialEntryGate({...strict,periods:['night','未知']},site({month:1})).ok,false);
});

test('growth prose alone is not a structural period restriction (D9)', () => {
  const rows = editPackedDossier('[DLC][植物][为夜绽放]', body =>
    body.replace(/^  (?:出现时段|天色前提):[^\r\n]*\r?\n/gm, ''));
  const nightBloom = parseW3ResourceEntries(rows).plants.find(entry => entry.name === '为夜绽放');
  assert.ok(nightBloom);
  assert.match(nightBloom.fields['获取与生长环境'], /必须在夜间盛放期采摘/);
  const daytime = floraMaterialEntryGate(nightBloom, site({ periodId: 'noon' }));
  assert.equal(daytime.period.restricted, false);
  assert.equal(daytime.ok, true);
});

test('guaranteed impact retains an eligible resource, while source-creature drops stay excluded', () => {
  const phenomena = parsePhenomenaEntries(worldbook);
  const index = buildImpactIndex({ material: catalogs });
  for (const [sourceName, targetName, localSite] of [
    ['天之泪雨·平息', '温银天泪', site({ weather: 'rain' })],
    ['清泉涌现', '山泉活水', site({ regionId: 'augustium', subRegionId: 'augustium_capital',
      siteName: '白石镇', siteTags: ['city', 'plain'], month: 5, periodId: 'noon' })],
  ]) {
    const entry = phenomena.find(row => row.name === sourceName);
    assert.ok(entry, sourceName);
    assert.match(entry.sourceUid, /^\d+::\d+$/);
    const { contributions } = collectImpactContributions([{ entry, sourceDomain: 'phenology' }], index, { ...localSite, appliesAtSlot: 24 });
    const args = { catalogs, site: localSite, totalSlots: 24, impacts: contributions, policy: { allowExclusive: true } };
    const guaranteed = buildRegionalResources(args);
    assert.deepEqual(buildRegionalResources({ ...args, totalSlots: 25 }).guaranteedRefs, []);
    assert.deepEqual(buildRegionalResources({ ...args, site: { ...localSite, siteName: '别处' } }).guaranteedRefs, []);
    const guaranteedRow = guaranteed.materials.find(row => row.name === targetName);
    assert.ok(guaranteedRow);
    assert.equal(guaranteedRow.guaranteed, true);
    assert.equal(guaranteedRow.guaranteedEffective, true);
    assert.deepEqual(guaranteed.guaranteedRefs, [guaranteedRow.ref]);
    const prompt = buildWorldMaterialsPrompt({ resources: guaranteed.candidates, estimateTokens: estimateTextTokens });
    const line = prompt.text.split('\n').find(row => row.includes(`受「${sourceName}」`));
    assert.ok(line, prompt.text);
    assert.match(line, new RegExp(`${targetName}.*仅环境风物，未采集不入包`));
    assert.ok(estimateTextTokens(line) > 0);
    assert.equal(prompt.guaranteedKeys.length, 1);
    assert.equal(buildWorldMaterialsPrompt({ resources: guaranteed.candidates, estimateTokens: estimateTextTokens, quota: { capMaterial: 0 } }).text, '');

    if (targetName === '山泉活水') {
      const rows = editPackedDossier('[DLC][材料][山泉活水]', body =>
        body.replace(/^(  材料分类:)/m, '  刷新模式: 仅图鉴\n$1'));
      const blockedCatalogs = parseW3ResourceEntries(rows);
      const blockedEntry = blockedCatalogs.materials.find(row => row.name === targetName);
      assert.equal(blockedEntry.id, guaranteedRow.entryId);
      assert.equal(blockedEntry.admission.reason, 'explicit_codex_only');
      const blocked = buildRegionalResources({ ...args, catalogs: blockedCatalogs });
      const blockedRow = blocked.rows.find(row => row.entryId === blockedEntry.id);
      assert.equal(blockedRow.gates.ok, true);
      assert.equal(blockedRow.eligibleHere, false);
      assert.deepEqual(blocked.guaranteedRefs, []);
      assert.equal(buildWorldMaterialsPrompt({ resources: blocked.candidates, estimateTokens: estimateTextTokens }).text, '');
    }
  }

  // v2.1.4 declares this material as a creature drop; v2.2.0 no longer does.
  const drop = parseW3ResourceEntries(readPack214()).materials.find(entry => entry.name === '龙涎香');
  assert.equal(drop.sourceCreature, '深海巨鲸');
  const dropSite = site({ subRegionId: 'nosgard_outer_pale_sea', siteName: '外苍白海', siteTags: ['ocean'] });
  assert.equal(floraMaterialEntryGate(drop, dropSite).ok, true);
  const args = { catalogs: { plants: [], materials: [drop] }, site: dropSite, seed: 'drop', totalSlots: 0 };
  const withoutSource = buildRegionalResources(args);
  assert.equal(withoutSource.all.length, 0);
  const withSource = buildRegionalResources({ ...args, policy: { satisfiedSourceCreatures: ['深海巨鲸'] } });
  assert.deepEqual(withSource.all.map(row => row.name), ['龙涎香']);
});

test('an empty hard-gated pool returns no candidate and no prompt text', () => {
  const nightBloom = resource('为夜绽放');
  const result = buildRegionalResources({ catalogs: { plants: [nightBloom], materials: [] },
    site: site({ month: 12, siteTags: ['desert'] }), seed: 'empty', totalSlots: 0 });
  assert.deepEqual(result.all, []);
  assert.deepEqual(result.plants, []);
  assert.equal(result.tokenCount, 0);
  for(const resourceIntent of [false,true])assert.equal(buildWorldMaterialsPrompt({resources:result.candidates,resourceIntent,estimateTokens:estimateTextTokens}).text,'');
});
