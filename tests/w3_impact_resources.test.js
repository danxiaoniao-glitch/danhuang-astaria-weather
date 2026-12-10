'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRegionalResources, parseW3ResourceEntries, floraMaterialEntryGate } = require('../src/floraMaterialPool');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { buildImpactIndex, collectImpactContributions } = require('../src/impactBridge');
const { buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
const { estimateTextTokens } = require('../src/bridge');

const { worldbook, editPackedDossier } = require('./pack5in1_turn_fixture');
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
  assert.equal(plants.length, 42);
  assert.equal(materials.length, 38);
  assert.equal(catalogs.all.length, 80);
  const args = { catalogs, site: site(), seed: 'w3-resource-stability', totalSlots: 11, policy: { allowExclusive: true } };
  const first = buildRegionalResources(args);
  const second = buildRegionalResources(args);
  assert.deepEqual(names(first), names(second));
  assert.equal(first.tokenCount, 0);
  assert.equal(first.promptText, '');
  assert.equal(first.empty, false);
  assert.equal(first.rows.length, 80);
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
    assert.match(line, new RegExp(`${targetName}.*未实际采集，不写入背包`));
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

  const drop = resource('龙涎香');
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
