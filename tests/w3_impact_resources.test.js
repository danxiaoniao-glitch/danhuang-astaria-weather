'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { w3ReadEntity } = require('../src/loreScanner');
const {
  buildRegionalResources,
  buildResourcePrompt,
  floraMaterialEntryGate,
} = require('../src/floraMaterialPool');

const BOOK_DIR = process.env.AW_W3_BOOK_DIR || 'F:/hermescache/hermes-workspace/data/received_files';
const BOOKS = ['[DLC][拓展][世界植物拓展].json', '[DLC][拓展][世界材料拓展].json'];
const entities = BOOKS.flatMap(book => Object.values(JSON.parse(readFileSync(join(BOOK_DIR, book))).entries)
  .map(row => w3ReadEntity({ ...row, _world: book })).filter(Boolean));
const plants = entities.filter(entry => entry.subkind === 'plant');
const materials = entities.filter(entry => entry.domain === 'material' && entry.role === 'entry');
const catalogs = { plants, materials };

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
  assert.equal(plants.length, 8);
  assert.equal(materials.length, 39);
  const args = { catalogs, site: site(), seed: 'w3-resource-stability', totalSlots: 11, policy: { allowExclusive: true } };
  const first = buildRegionalResources(args);
  const second = buildRegionalResources(args);
  assert.deepEqual(names(first), names(second));
  assert.equal(first.tokenCount, 0);
  assert.equal(first.promptText, '');
  assert.equal(first.empty, false);
  assert.equal(first.rows.every(row => row.entry && row.entry.name), true);
  assert.equal(first.cacheKey, second.cacheKey);
  assert.notEqual(buildRegionalResources({ ...args, totalSlots: 12 }).cacheKey, first.cacheKey);
});

test('geography, terrain, month, and period are independent hard gates', () => {
  const nightBloom = resource('为夜绽放');
  assert.ok(nightBloom);
  const pass = floraMaterialEntryGate(nightBloom, site());
  assert.equal(pass.ok, true);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ month: 2 })).ok, false);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ periodId: 'noon' })).ok, false);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ subRegionId: 'elven_capital', siteName: '霜叶之森' })).ok, true);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ subRegionId: 'augustium_raven', regionId: 'augustium' })).ok, false);
  assert.equal(floraMaterialEntryGate(nightBloom, site({ siteTags: ['desert'] })).ok, false);

  const crystal = resource('沙之魔晶');
  const crystalSite = { regionId: 'sahra', subRegionId: 'sahra_dunes', siteName: '晶脉荒丘', siteTags: ['desert'], month: 8, periodId: 'noon', isOutdoor: true };
  assert.equal(floraMaterialEntryGate(crystal, crystalSite).ok, true);
  assert.equal(floraMaterialEntryGate(crystal, { ...crystalSite, siteName: '风蚀荒原' }).ok, false);
});

test('guaranteed impact retains an eligible resource, while source-creature drops stay excluded', () => {
  const guaranteed = buildRegionalResources({
    catalogs, site: site(), seed: 'w3-guaranteed', totalSlots: 24,
    impacts: [{ domain: 'material', targetName: '温银天泪', entryId: 'material:温银天泪', multiplier: 3, guaranteed: true }],
    policy: { allowExclusive: true, maxCandidates: 1 },
  });
  const guaranteedRow = guaranteed.materials.find(row => row.name === '温银天泪');
  assert.ok(guaranteedRow);
  assert.equal(guaranteedRow.guaranteed, true);
  assert.equal(guaranteedRow.guaranteedEffective, true);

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
  assert.equal(buildResourcePrompt(result, { intent: false }), '');
  assert.equal(buildResourcePrompt(result, { intent: true }), '');
});
