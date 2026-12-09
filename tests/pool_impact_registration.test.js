const test = require('node:test');
const assert = require('node:assert/strict');
const { createImpactRegistry, parseImpactDirectives, buildImpactIndex, collectImpactContributions } = require('../src/impactBridge');
const { poolAdmissionAllows, poolModeMultiplier, poolCooldownRemaining, combineImpactWeights } = require('../src/poolKernel');

const site = { siteKey: 'site-A', appliesAtSlot: 13 };
const catalogs = { relic: { all: [{ id: 'one', name: '样本' }] } };
const target = { label: '遗物', domain: 'relic', getEntries: c => c.relic };
const source = { sourceDomain: 'pulse', entry: { id: 'pulse/one', impactText: '遗物：样本↑（2）[必现]' } };

test('custom source and target are independently scoped and removable, even after re-registration', () => {
  const registry = createImpactRegistry({ defaults: false });
  const removeSource = registry.registerSource('pulse');
  const removeTarget = registry.registerTarget(target);
  assert.throws(() => registry.registerSource('pulse'), /duplicate/);
  assert.throws(() => registry.registerTarget(target), /duplicate/);
  const collect = (rows = [source], turn = site) => collectImpactContributions(rows, buildImpactIndex(catalogs, registry), turn);
  const hit = collect().contributions[0];
  assert.deepEqual([hit.entryId, hit.domain, hit.sourceDomain, hit.guaranteedEffective], ['one', 'relic', 'pulse', true]);
  assert.equal(collect([source, source]).contributions.length, 1);
  assert.equal(collect([source, source]).diagnostics[0].code, 'DUPLICATE_IMPACT');
  for (const patch of [{ sourceDomain: 'weather' }, { stage: '平息' }, { siteKey: 'elsewhere' }, { appliesAtSlot: 12 }, { entry: { ...source.entry, disabled: true } }]) {
    assert.equal(collect([{ ...source, ...patch }]).contributions.length, 0);
  }
  assert.equal(collect([source], { ...site, gate: () => false }).contributions[0].guaranteedEffective, false);
  assert.equal(removeTarget(), true);
  assert.equal(collect().diagnostics[0].code, 'IMPACT_DOMAIN_REQUIRED');
  registry.registerTarget(target);
  assert.equal(removeTarget(), false);
  assert.equal(removeSource(), true);
  assert.equal(collect().contributions.length, 0);
  registry.registerSource('pulse');
  assert.equal(removeSource(), false);
  assert.equal(collect().contributions.length, 1);
  assert.equal(parseImpactDirectives(source.entry.impactText).directives.length, 0);
});

test('default catalogs retain built-in grammar, aliases and distinct typed targets with the same local id', () => {
  const entry = { id: 'one', name: '样本' };
  const index = buildImpactIndex({ creature: [entry], material: { plants: [entry], all: [entry] } });
  const entrySource = { id: 'same-id', impactText: '生物：one↑；植物：one↓；材料：样本[必现]' };
  const { contributions, diagnostics } = collectImpactContributions(['weather', 'phenology'].map(sourceDomain => ({ sourceDomain, entry: entrySource })), index, site);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(contributions.map(row => [row.subkind || row.domain, row.multiplier]), Array(2).fill([['monster', 2], ['plant', .5], ['material', 10]]).flat());
});

test('pool arithmetic preserves policy, cooldown boundary, impact caps and hard vetoes', () => {
  assert.equal(poolAdmissionAllows({}), true);
  assert.equal(poolAdmissionAllows({}, true), false);
  assert.equal(poolAdmissionAllows({ disabled: true, admission: { poolEligible: true } }), false);
  assert.equal(poolAdmissionAllows({ admission: { poolEligible: false } }), false);
  assert.deepEqual(['normal', 'down', 'up'].map(poolModeMultiplier), [1, .04, 4]);
  assert.deepEqual([0, 4, 5, 6].map(age => poolCooldownRemaining(5, age)), [5, 1, 0, 0]);
  const row = { sourceId: 'w', entryId: 'm', multiplier: 4, guaranteed: true };
  const modifiers = [row, row, { multiplier: 3 }, { multiplier: .5 }];
  const result = combineImpactWeights(modifiers, { baseWeight: 2 });
  assert.equal(result.weight, 6);
  assert.equal(result.guaranteedEffective, true);
  assert.equal(combineImpactWeights([{ multiplier: 100 }]).multiplier, 10);
  assert.equal(combineImpactWeights([{ multiplier: .001 }]).multiplier, .05);
  for (const blocked of [{ baseWeight: 0 }, { localGatePassed: false }]) {
    const hit = combineImpactWeights(modifiers, blocked);
    assert.equal(hit.weight, 0);
    assert.equal(hit.guaranteedEffective, false);
  }
  const vetoed = combineImpactWeights([{ ...row, localGatePassed: false }]);
  assert.equal(vetoed.multiplier, 1);
  assert.equal(vetoed.guaranteedEffective, false);
});
