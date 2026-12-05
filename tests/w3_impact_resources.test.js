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
  assert.equal(first.empty, true);
  assert.equal(first.rows.length, 73);
  assert.ok(first.rows.every(row => row.entry.name && row.entry.admission.channel === 'codex_only' && !row.eligibleHere));
  assert.deepEqual(first.all, []);
  assert.deepEqual(first,second);
  assert.deepEqual(names(buildRegionalResources({...args,seed:'different',totalSlots:12})),names(first));
  assert.deepEqual(first.deliveredRefs,[]);
});

test('geography and season are hard gates while terrain affinity alone cannot lock a resource out', () => {
  const nightBloom = resource('为夜绽放');
  assert.ok(nightBloom);
  const pass = floraMaterialEntryGate(nightBloom, site());
  assert.equal(pass.ok, true);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ month: 2 })).ok, false);
  // D9: long prose in 获取与生长环境 is not a structural period restriction.
  assert.equal(floraMaterialEntryGate(nightBloom, site({ periodId: 'noon' })).ok, true);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ subRegionId: 'elven_capital', siteName: '霜叶之森' })).ok, true);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ subRegionId: 'augustium_raven', regionId: 'augustium' })).ok, false);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ siteTags: ['desert'] })).ok, true);

  const crystal = resource('沙之魔晶');
  const crystalSite = { regionId: 'sahra', subRegionId: 'sahra_dunes', siteName: '晶脉荒丘', siteTags: ['desert'], month: 8, periodId: 'noon', isOutdoor: true };
  assert.equal(floraMaterialEntryGate(crystal, crystalSite).ok, true);
  assert.equal(floraMaterialEntryGate(crystal, { ...crystalSite, siteName: '风蚀荒原' }).ok, true);
  assert.equal(floraMaterialEntryGate(crystal,site({siteName:'风蚀荒原'})).ok,false);
});

test('guaranteed impact retains an eligible resource, while source-creature drops stay excluded', () => {
  const picked=parsePhenomenaEntries(raw).find(row=>row.sourceUid===64);
  const {contributions}=collectImpactContributions([{entry:picked,sourceDomain:'phenology'}],buildImpactIndex({material:catalogs}),{...site(),appliesAtSlot:24});
  const args={catalogs,site:site(),totalSlots:24,impacts:contributions,policy:{allowExclusive:true}};
  assert.equal(resource('温银天泪').admission.reason, 'explicit_codex_only');
  assert.equal(resource('雨狩水核').admission.reason, 'explicit_codex_only');
  assert.deepEqual(buildRegionalResources(args).guaranteedRefs, []);

  // This positive fixture opts the two dossiers into resource matching. The
  // real 249-entry book explicitly marks both as codex-only.
  const fixtureCatalogs = parseW3ResourceEntries(raw.map(row => [31, 36].includes(row.uid)
    ? { ...row, content: row.content.replace(/^\s*刷新模式: 仅图鉴\r?\n/m, '') } : row));
  const guaranteed=buildRegionalResources({...args,catalogs:fixtureCatalogs});
  assert.equal(buildRegionalResources({...args,catalogs:fixtureCatalogs,totalSlots:25}).guaranteedRefs.length,0);
  assert.equal(buildRegionalResources({...args,catalogs:fixtureCatalogs,site:site({siteName:'白石镇'})}).guaranteedRefs.length,0);
  const prompt=buildWorldMaterialsPrompt({resources:guaranteed.candidates,estimateTokens:estimateTextTokens});
  const line=prompt.text.split('\n').find(row=>row.includes('受「天之泪雨·平息」'));
  assert.ok(line,prompt.text);
  assert.match(line,/温银天泪.*未实际采集，不写入背包/);
  assert.ok(estimateTextTokens(line)>=55&&estimateTextTokens(line)<=75);
  assert.equal(prompt.guaranteedKeys.length,1);
  assert.equal(buildWorldMaterialsPrompt({resources:guaranteed.candidates,estimateTokens:estimateTextTokens,quota:{capMaterial:0}}).text,'');
  const guaranteedRow = guaranteed.materials.find(row => row.name === '温银天泪');
  assert.ok(guaranteedRow);
  assert.equal(guaranteedRow.guaranteed, true);
  assert.equal(guaranteedRow.guaranteedEffective, true);

  const drop = fixtureCatalogs.materials.find(row => row.sourceUid === 36);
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
