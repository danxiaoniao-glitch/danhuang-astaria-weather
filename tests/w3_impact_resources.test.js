'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRegionalResources, parseW3ResourceEntries, floraMaterialEntryGate } = require('../src/floraMaterialPool');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { buildImpactIndex, collectImpactContributions } = require('../src/impactBridge');
const { buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
const { estimateTextTokens } = require('../src/bridge');

const raw=Object.values(require('../worldbooks/世界的世界书.json').entries);
const catalogs=parseW3ResourceEntries(raw);
const {plants,materials}=catalogs;

function names(result) { return result.all.map(row => row.entryId); }
function site(overrides = {}) {
  return {
    regionId: 'elven_court', subRegionId: 'elven_root_cliff', siteName: '霜叶之森',
    siteTags: ['forest', 'cliff'], month: 3, periodId: 'night', isOutdoor: true,
    ...overrides,
  };
}

function resource(name) {
  return [...plants, ...materials].find(entry => entry.name === name);
}

test('real W3 plant/material catalogs produce stable, non-injecting resource snapshots', () => {
  assert.equal(plants.length, 22);
  assert.equal(materials.length, 51);
  assert.equal(catalogs.all.length, 73);
  const args = { catalogs, site: site(), seed: 'w3-resource-stability', totalSlots: 11, policy: { allowExclusive: true } };
  const first = buildRegionalResources(args);
  const second = buildRegionalResources(args);
  assert.deepEqual(names(first), names(second));
  assert.equal(first.tokenCount, 0);
  assert.equal(first.promptText, '');
  assert.equal(first.empty, false);
  assert.equal(first.rows.length, 73);
  for (const { entry } of first.rows) {
    assert.ok(entry.name);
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
  assert.equal(floraMaterialEntryGate(nightBloom, site({ month: 2 })).ok, false);
  // D9: long prose in 获取与生长环境 is not a structural period restriction.
  assert.equal(floraMaterialEntryGate(nightBloom, site({ periodId: 'noon' })).ok, true);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ subRegionId: 'elven_capital', siteName: '霜叶之森' })).ok, true);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ subRegionId: 'augustium_raven', regionId: 'augustium' })).ok, false);
  const mismatch = floraMaterialEntryGate(nightBloom, site({ siteTags: ['desert'] }));
  assert.equal(mismatch.ok, true);
  assert.equal(mismatch.terrain.affinityMatched, false);

  const crystal = resource('沙之魔晶');
  const crystalSite = { regionId: 'sahra', subRegionId: 'sahra_dunes', siteName: '晶脉荒丘', siteTags: ['desert'], month: 8, periodId: 'noon', isOutdoor: true };
  assert.equal(floraMaterialEntryGate(crystal, crystalSite).ok, true);
  assert.equal(floraMaterialEntryGate(crystal, { ...crystalSite, siteName: '风蚀荒原' }).ok, true);
  assert.equal(floraMaterialEntryGate(crystal,site({siteName:'风蚀荒原'})).ok,false);
});

test('guaranteed impact retains an eligible resource, while source-creature drops stay excluded', () => {
  const phenomena = parsePhenomenaEntries(raw);
  const index = buildImpactIndex({ material: catalogs });
  for (const [uid, sourceName, targetName, localSite] of [
    [64, '天之泪雨·平息', '温银天泪', site()],
    [86, '清泉涌现', '山泉活水', site({ regionId: 'augustium', subRegionId: 'augustium_capital',
      siteName: '白石镇', siteTags: ['city', 'plain'], month: 5, periodId: 'noon' })],
  ]) {
    const entry = phenomena.find(row => row.sourceUid === uid);
    assert.equal(entry.name, sourceName);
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

    if (uid === 86) {
      const original = raw.find(row => row.uid === 2);
      const blockedCatalogs = parseW3ResourceEntries([{ ...original,
        content: original.content.replace(/^(  材料分类:)/m, '  刷新模式: 仅图鉴\n$1') }]);
      const blockedEntry = blockedCatalogs.materials[0];
      assert.equal(blockedEntry.id, guaranteedRow.entryId);
      assert.equal(blockedEntry.admission.reason, 'explicit_codex_only');
      const blocked = buildRegionalResources({ ...args, catalogs: blockedCatalogs });
      assert.equal(blocked.rows[0].gates.ok, true);
      assert.equal(blocked.rows[0].eligibleHere, false);
      assert.deepEqual(blocked.guaranteedRefs, []);
      assert.equal(buildWorldMaterialsPrompt({ resources: blocked.candidates, estimateTokens: estimateTextTokens }).text, '');
    }
  }

  const drop = resource('雨狩水核');
  assert.equal(drop.sourceCreature, '游荡雨狩');
  const withoutSource = buildRegionalResources({ catalogs: { plants: [], materials: [drop] }, site: site(), seed: 'drop', totalSlots: 0 });
  assert.equal(withoutSource.all.length, 0);
  const withSource = buildRegionalResources({ catalogs: { plants: [], materials: [drop] }, site: site(), seed: 'drop', totalSlots: 0,
    policy: { satisfiedSourceCreatures: ['游荡雨狩'] } });
  assert.deepEqual(withSource.all.map(row => row.name), ['雨狩水核']);
});

test('an empty hard-gated pool returns no candidate and no prompt text', () => {
  const nightBloom = resource('为夜绽放');
  const result = buildRegionalResources({ catalogs: { plants: [nightBloom], materials: [] },
    site: site({ month: 12, periodId: 'noon', siteTags: ['desert'] }), seed: 'empty', totalSlots: 0 });
  assert.deepEqual(result.all, []);
  assert.deepEqual(result.plants, []);
  assert.equal(result.tokenCount, 0);
  for(const resourceIntent of [false,true])assert.equal(buildWorldMaterialsPrompt({resources:result.candidates,resourceIntent,estimateTokens:estimateTextTokens}).text,'');
});
