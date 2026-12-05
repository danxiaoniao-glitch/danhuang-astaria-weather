const test = require('node:test');
const assert = require('node:assert/strict');

const { matchMonthSet, matchPeriodSet, matchClosedRange } = require('../src/rulePredicates');
const { parseIndentedFields, extractNarrativeBodyForCodex } = require('../src/dossierParser');
const { migrateChatVarsOnce } = require('../src/saveMigration');
const { createChatVarVault } = require('../src/storageAdapter');

test('shared rule predicates preserve inclusive month, eternal-night and range semantics', () => {
  assert.equal(matchMonthSet(4, [4, 8]), true);
  assert.equal(matchMonthSet(5, [4, 8]), false);
  assert.equal(matchPeriodSet('noon', ['night'], { eternalNight: true }), true);
  assert.equal(matchPeriodSet('noon', ['night']), false);
  assert.equal(matchClosedRange(50, [0, 100]), true);
  assert.equal(matchClosedRange(101, [0, 100]), false);
});

test('dossier parser returns structured line provenance and strips hidden blocks', () => {
  const parsed = parseIndentedFields('标题:\n  分类: 天象\n    误缩进: 保留\n');
  assert.equal(parsed.roots[0].key, '标题');
  assert.equal(parsed.lineEntries.some(row => row.key === '分类'), true);
  assert.equal(parsed.lineEntries.some(row => row.key === '误缩进'), true);
  assert.equal(extractNarrativeBodyForCodex('<gametxt>公开</gametxt><thinking>secret</thinking>'), '公开');
});

test('save migration is idempotent and only stages existing legacy logs', () => {
  const old = {
    astaria_weather_history: { '4': { label: 'new' }, '2': { label: 'old' } },
    astaria_creature_journal: [{ floor: 2, creaturePicked: 'x' }]
  };
  const first = migrateChatVarsOnce(old);
  const second = migrateChatVarsOnce(first.vars);
  assert.equal(first.changed, true);
  assert.equal(second.changed, false);
  assert.deepEqual(first.vars.astaria_weather_history.map(row => row.msgId), [2, 4]);
  assert.equal(first.vars.astaria_weather_history[0].creatureScene, undefined);
  assert.equal(first.vars.astaria_creature_journal[0].msgId, 2);
});

test('ChatVarVault applies legacy migration in the same transaction and does not create absent keys', () => {
  const state = { astaria_weather_history: { '3': { label: 'x' } } };
  const writes = [];
  const host = {
    getVariables() { return state; },
    insertOrAssignVariables(patch) { writes.push(patch); Object.assign(state, patch); }
  };
  const vault = createChatVarVault(host);
  vault.run(() => {});
  assert.equal(writes.length, 1);
  assert.deepEqual(state.astaria_weather_history.map(row => row.msgId), [3]);
  assert.equal(Object.hasOwn(state, 'astaria_creature_journal'), false);
});
