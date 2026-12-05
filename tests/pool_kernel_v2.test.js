'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  evaluateCandidatePolicy, drawSingleWithBlank, drawWithoutReplacement,
  buildPoolDrawAudit, pickWeighted, scanPriorWindow
} = require('../src/poolKernel');

test('pool kernel candidate policy applies admission, mute and weight once', () => {
  assert.deepEqual(evaluateCandidatePolicy({ id: 'x', admission: { poolEligible: false } }, {}), {
    eligible: false, reason: 'pool_ineligible', weight: 0
  });
  assert.deepEqual(evaluateCandidatePolicy({ id: 'x' }, { mutedIds: ['x'] }), {
    eligible: false, reason: 'muted', weight: 0
  });
  assert.equal(evaluateCandidatePolicy({ id: 'x' }, { modes: { x: 'upweight' } }).weight, 4);
  assert.equal(evaluateCandidatePolicy({ id: 'x', admission: { channel: 'wild_encounter' } }, {}, 'companion').reason, 'channel_mismatch');
});

test('pool kernel single draw exposes a true blank outcome without changing weighted selection', () => {
  const rows = [{ id: 'a', entry: { name: 'A' }, weight: 1 }, { id: 'b', entry: { name: 'B' }, weight: 1 }];
  const hit = drawSingleWithBlank(rows, 0.1, 0.5);
  assert.equal(hit.row.id, 'a');
  const blank = drawSingleWithBlank(rows, 0.99, 10);
  assert.equal(blank.row, null);
  assert.equal(blank.blank, true);
  assert.equal(pickWeighted([{ name: 'a' }, { name: 'b' }], 0.01, new Set(), new Set()).name, 'a');
});

test('pool kernel multi-draw is deterministic and without replacement', () => {
  const rows = [
    { id: 'a', entry: { name: 'A' }, weight: 1 },
    { id: 'b', entry: { name: 'B' }, weight: 2 },
    { id: 'c', entry: { name: 'C' }, weight: 3 }
  ];
  const result = drawWithoutReplacement(rows, 3, index => [0, 0.99, 0.5][index]);
  assert.deepEqual(result.draws.map(row => row.id), ['a', 'c', 'b']);
  assert.deepEqual(result.remaining, []);
});

test('pool kernel prior-window cursor excludes the current floor and returns newest-first', () => {
  const history = [{ msgId: 2 }, { msgId: 5 }, { msgId: 4 }, { msgId: 8 }];
  assert.deepEqual(scanPriorWindow(history, 5, 2).map(row => row.msgId), [4, 2]);
  assert.deepEqual(scanPriorWindow(history, 2, 3), []);
});

test('pool kernel audit preserves standard candidate fields and reasons', () => {
  const audit = buildPoolDrawAudit({
    domain: 'creature', channel: 'wild_encounter', roll: 0.25,
    candidates: [{ id: 'a', name: 'A', weight: 2 }, { id: 'b', name: 'B', weight: 1 }],
    picked: ['a'], outcome: 'picked', reason: '命中候选权重区间'
  });
  assert.deepEqual(audit.picked, ['a']);
  assert.equal(audit.candidates[0].picked, true);
  assert.equal(audit.candidates[1].reason, '权重竞争落选');
});
