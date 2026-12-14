const test = require('node:test');
const assert = require('node:assert/strict');
const { biomeLexTable, biomeLexResolve, biomeLexScan, biomeLexAffinity } = require('../src/catalog/geoCatalog');
const { poolAdmResolve, poolAdmParseGeo, poolAdmMatchGeo, poolAdmMonths, poolAdmPeriods, poolAdmParseSky, poolAdmMatchSky } = require('../src/poolAdmission');

const geo = {
  regionById: { alpha: { name: '甲区', shortName: '甲区', keywords: ['甲地'] }, beta: { name: '乙区', shortName: '乙区', keywords: [] } },
  subRegionById: { alpha_leaf: { name: '甲区北部', shortName: '甲北', regionId: 'alpha', keywords: ['北境'] }, beta_leaf: { name: '乙区南部', shortName: '乙南', regionId: 'beta', keywords: [] } },
  macroTerms: { alpha: ['甲区'], beta: ['乙区'] },
  subTerms: { alpha_leaf: ['甲区北部'], beta_leaf: ['乙区南部'] }
};
const entry = (extra={}) => ({ name: '测试条目', body: '档案', domain: 'creature', fields: { 生命层级: '1', ...extra } });

test('biome lexicon is complete, canonical, and soft-affinity based', () => {
  assert.equal(biomeLexTable.length, 19);
  assert.equal(biomeLexTable.reduce((n, row) => n + row.terms.length, 0), 125);
  assert.equal(biomeLexResolve('ruins'), 'ruin');
  assert.deepEqual(biomeLexScan('村镇与废墟'), ['town', 'ruin']);
  assert.equal(biomeLexAffinity(['高山'], ['alpine']), 1.5);
  assert.equal(biomeLexAffinity(['高山'], ['mountain']), 0.75);
  assert.equal(biomeLexAffinity([], ['mountain']), 1);
});

test('pool admission P1-P4 routes without destroying codex eligibility', () => {
  assert.deepEqual(poolAdmResolve(entry({ 刷新模式: '仅图鉴' }), { id: 'creature' }), {
    wikiEligible: true, poolEligible: false, channel: 'codex_only', badgeText: '仅图鉴 · 不随机刷新', reason: 'explicit_codex_only', scheduleKind: 'none'
  });
  assert.equal(poolAdmResolve(entry({ 生物分类: '魔造魔宠' }), { id: 'creature' }).channel, 'companion');
  assert.equal(poolAdmResolve(entry({ 刷新模式: '周期固定' }), { id: 'weather' }).reason, 'unsupported_channel');
  assert.equal(poolAdmResolve({...entry({刷新模式:'周期固定'}),rule:{pool:{channel:'global_fixed'}}},{id:'weather'}).scheduleKind,'fixed_cycle');
  for(const name of ['原名','改名'])assert.equal(poolAdmResolve({...entry(),name,rule:{pool:{randomEligible:false}}},{id:'weather'}).channel,'codex_only');
  assert.equal(poolAdmResolve(entry(), { id: 'material', defaultChannel: 'impact_only' }).channel, 'impact_only');
  assert.equal(poolAdmResolve(entry(), { id: 'phenology', hasPoolPrerequisites: () => false }).reason, 'missing_pool_contract');
  assert.equal(poolAdmResolve(entry({ 生物分类: '植物共生小兽' }), { id: 'creature' }).channel, 'wild_encounter');
});

test('disjoint geography is OR and respects exclusions', () => {
  const scope = poolAdmParseGeo({ 出现大区: '甲区', 出现子区: '乙区南部', '出现城市/区域': '甲区北部' }, geo);
  assert.deepEqual(scope.wholeRegionIds, ['alpha']);
  assert.deepEqual(scope.regionIds, ['alpha','beta']);
  assert.equal(poolAdmMatchGeo(scope, {regionId:'beta'}),false);
  assert.deepEqual(scope.subRegionIds, ['beta_leaf']);
  assert.equal(poolAdmMatchGeo(scope, { regionId: 'alpha', subRegionId: 'alpha_leaf' }), true);
  assert.equal(poolAdmMatchGeo(scope, { regionId: 'beta', subRegionId: 'beta_leaf' }), true);
  assert.equal(poolAdmMatchGeo(scope, { regionId: 'beta', subRegionId: 'beta_leaf', landmarkTerms: ['陌生地'] }), true);
  const all = poolAdmParseGeo({ 出现大区: '全大陆' }, geo);
  assert.equal(all.unrestricted, true);
  assert.equal(all.wholeRegionIds.length, 2);
});

test('months, periods, and sky gates preserve explicit V2 semantics', () => {
  assert.deepEqual(poolAdmMonths('-11月、-12月、-1月'), { declared: true, allowedMonths: [11,12,1], excludedMonths: [], valid: true });
  assert.deepEqual(poolAdmPeriods('清晨、正午、黄昏'), { declared: true, allowedPeriods: ['morning','noon','dusk'], valid: true });
  const sky = poolAdmParseSky('晴朗/小雨 + 仅限夜间');
  assert.equal(poolAdmMatchSky(sky, { base: 'clear', periodId: 'night' }), true);
  assert.equal(poolAdmMatchSky(sky, { base: 'clear', periodId: 'noon' }), false);
});
