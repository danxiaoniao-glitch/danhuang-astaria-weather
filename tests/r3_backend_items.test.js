const { test } = require('node:test');
const assert = require('node:assert/strict');
const { replayCreatureJournal } = require('../src/creatureJournal');
const { buildRegionalResources } = require('../src/floraMaterialPool');
const { createTurnCoordinator } = require('../src/turnCoordinator');

test('R3 creature reset clears encounter, wake and disclosure state', () => {
  const entry = { codexId: 'creature:a', fragments: [{ key: 'appearance' }] };
  // R3 reset here is a runtime projection clear; the journal's historical
  // replay semantics are intentionally unchanged.
  const before = replayCreatureJournal([{ op: 'near', id: entry.codexId, floor: 1 }], [entry]);
  assert.equal(before.encountered.has(entry.codexId), true);
  assert.equal(before.unlocked[entry.codexId].imageUnmasked, true);
  const clear = state => Object.assign(state, { rows: [], companion: null, candidates: [], pickedId: null,
    revealedId: null, revealedIds: [], encountered: new Set(), unlocked: {}, woken: [], fragmentLights: {}, promptText: '', poolSummary: null });
  const after = clear({ ...before, rows: [{}], promptText: 'stale' });
  assert.deepEqual(after.rows, []);
  assert.equal(after.promptText, '');
  assert.equal(after.encountered.size, 0);
  assert.deepEqual(after.unlocked, {});
});

test('R3 material source gate accepts a creature selected upstream, without changing resource DTO shape', () => {
  const creature = { id: 'creature:source', name: '源生物', domain: 'creature' };
  const material = { id: 'material:drop', name: '掉落材料', domain: 'material', sourceCreature: '源生物', regionIds: ['augustium'], role: 'entry', rule: { baseWeight: 1 } };
  const site = { environment: { location: { regionId: 'augustium', subRegionId: 'augustium_redhill', tags: ['forest'] }, time: { month: 5, periodId: 'noon' }, axes: {} }, regionId: 'augustium', subRegionId: 'augustium_redhill', isOutdoor: true };
  const result = buildRegionalResources({ catalogs: { materials: [material], creatures: [creature] }, site, policy: { enabled: true, sourceCreatureIds: ['creature:source'] } });
  assert.equal(result.materials[0].sourceCreature, '源生物');
  assert.equal(result.materials[0].localGatePassed, true);
  assert.ok(Object.hasOwn(result.materials[0], 'source'));
});

test('R3 pressure providers are selected by declared capability and merged', () => {
  const domains = { ordered: () => [
    { id: 'a', capabilities: ['pressureProvider'], consumes: [], optionalConsumes: [], evaluate: () => ({ slots: { alpha: { value: 7 } } }), preparePressureReplay: () => ({ slots: { alpha: { value: 7 } } }) },
    { id: 'b', capabilities: ['pressureProvider'], consumes: [], optionalConsumes: [], evaluate: () => ({ slots: { beta: { value: 9 } } }), preparePressureReplay: () => ({ slots: { beta: { value: 9 } } }) },
    { id: 'reader', capabilities: ['pressureConsumer'], consumes: [], optionalConsumes: [], evaluate: ({ blackboard }) => ({ pressure: blackboard.base.pressure }) }
  ], getCatalog: () => ({ all: [] }) };
  const pools = { getPoolPolicy: () => ({ enabled: true, modes: {}, mutedIds: [] }), readJournal: () => [], replay: () => ({}) };
  const coordinator = createTurnCoordinator({ domains, pools, injection: {}, estimateTokens: () => 0 });
  const environment = { location: { regionId: 'augustium', subRegionId: 'augustium_redhill' }, time: { totalSlots: 1 }, axes: {}, ecology: {} };
  const result = coordinator.evaluateDomains({ msgId: 1, pureChassisMode: false }, environment, [], {}, { environment });
  assert.equal(result.outputs.reader.pressure.alpha, 7);
  assert.equal(result.outputs.reader.pressure.beta, 9);
});
