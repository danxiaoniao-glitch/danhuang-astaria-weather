'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createChatVarVault, createUiLayoutVault, createSharedPrefsStore,
  createDomainStorageRegistry, registerDomainStorage, listDomainStorageDescriptors, domainStorageJournalKeys,
  getStorageSchema, W3_WAKE_QUOTA_KEY
} = require('../src/storageAdapter');

function hostWithVars(vars = {}) {
  return { vars, getVariables: () => vars, insertOrAssignVariables: patch => Object.assign(vars, patch) };
}

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem(key, value) { values.set(key, String(value)); return true; } };
}

test('registered domain journal descriptors drive pool keys and explicit-key rollback', () => {
  const { createDomainRegistry } = require('../src/domainRegistry');
  const { createPoolCodexService } = require('../src/poolCodexService');
  const domains = createDomainRegistry();
  domains.registerDomain({ id: 'archive', evaluate: () => ({}), persistence: {
    storageMode: 'namespaced', journalKey: 'custom_archive_events', initialState: { seen: [] },
    journalReducer: (state, event) => ({ seen: [...state.seen, event.entryId] })
  } });
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem() {} });
  assert.ok(pools.journalKeys().includes('custom_archive_events'));
  const staged = pools.stageEvents('archive', {}, [{ entryId: 'entry-1' }], 3);
  assert.deepEqual(staged.patch.custom_archive_events, [{ entryId: 'entry-1', floor: 3 }]);

  const vars = { stat_data: { 世界: { 时间: 'unchanged' } }, custom_archive_events: [
    { floor: 2, entryId: 'kept' }, { floor: 3, entryId: 'boundary' }, { floor: 4, entryId: 'future' }
  ] };
  const vault = createChatVarVault(hostWithVars(vars));
  vault.run(() => vault.rollbackAfterFloor(3, pools.journalKeys()));
  assert.deepEqual(vars.custom_archive_events.map(row => row.entryId), ['kept', 'boundary']);
  assert.deepEqual(vars.stat_data, { 世界: { 时间: 'unchanged' } }, 'host stat_data remains read-only');
});

test('rollback explicit journal key signatures and default creature key remain compatible', () => {
  const vars = {
    astaria_creature_journal: [{ floor: 2 }, { floor: 5 }],
    explicit_events: [{ floor: 1 }, { floor: 4 }],
    ignored_events: [{ floor: 1 }]
  };
  const vault = createChatVarVault(hostWithVars(vars));
  vault.run(() => vault.rollbackAfterFloor(2, ['explicit_events']));
  assert.deepEqual(vars.astaria_creature_journal.map(row => row.floor), [2, 5], 'explicit journal key list remains authoritative');
  assert.deepEqual(vars.explicit_events, [{ floor: 1 }]);
  assert.deepEqual(vars.ignored_events, [{ floor: 1 }]);
  const vars2 = { astaria_creature_journal: [{ floor: 2 }], explicit_events: [{ floor: 1 }] };
  const vault2 = createChatVarVault(hostWithVars(vars2));
  vault2.run(() => vault2.rollbackAfterFloor(2, { creatureEntries: [] }));
  assert.deepEqual(vars2.astaria_creature_journal.map(row => row.floor), [2]);
  assert.deepEqual(vars2.explicit_events, [{ floor: 1 }]);
  const vars3 = { astaria_creature_journal: [{ floor: 2 }], explicit_events: [{ floor: 1 }] };
  const vault3 = createChatVarVault(hostWithVars(vars3));
  vault3.run(() => vault3.rollbackAfterFloor(2, []));
  assert.deepEqual(vars3.astaria_creature_journal.map(row => row.floor), [2]);
  assert.deepEqual(vars3.explicit_events, [{ floor: 1 }]);
});

test('omitted-key rollback uses active scoped hooks; an explicit key list remains authoritative', t => {
  const scope = createDomainStorageRegistry();
  const disposeGlobal = registerDomainStorage({ id: 'archive', journalKey: 'archive_log', rollback: () => ({ global: true }) });
  t.after(disposeGlobal);
  const disposeLocal = registerDomainStorage({ id: 'archive', journalKey: 'archive_log', rollback: (raw, cutoff) => {
    raw.events = raw.events.filter(row => row.at <= cutoff);
    return raw;
  } }, scope);
  t.after(disposeLocal);
  t.after(registerDomainStorage({ id: 'uncustomized', journalKey: 'simple_log' }, scope));

  const original = { events: [{ at: 2 }, { at: 3 }, { at: 4 }], metadata: 'keep' };
  const vars = { archive_log: original, simple_log: [{ floor: 3 }, { floor: 4 }], stat_data: { keep: true } };
  const vault = createChatVarVault(hostWithVars(vars));
  vault.run(() => vault.rollbackAfterFloor(3, [], { storageRegistry: scope }));
  assert.equal(vars.archive_log, original);
  assert.equal(vars.simple_log.length, 2);
  vault.run(() => vault.rollbackAfterFloor(3, { storageRegistry: scope }));
  assert.deepEqual(vars.archive_log, { events: [{ at: 2 }, { at: 3 }], metadata: 'keep' });
  assert.deepEqual(vars.simple_log, [{ floor: 3 }]);
  assert.equal(original.events.length, 3, 'hook cannot mutate the host-owned input by reference');
  assert.deepEqual(vars.stat_data, { keep: true });

  const globalVars = { archive_log: original };
  const globalVault = createChatVarVault(hostWithVars(globalVars));
  globalVault.run(() => globalVault.rollbackAfterFloor(3));
  assert.deepEqual(globalVars.archive_log, { global: true });
  assert.equal(disposeLocal(), true);
  vault.run(() => vault.rollbackAfterFloor(2, { storageRegistry: scope }));
  assert.deepEqual(vars.archive_log.events, [{ at: 2 }, { at: 3 }], 'disposing a runtime hook stops using it');
});

test('custom rollback stages one atomic patch and rejects asynchronous hooks', t => {
  const storageRegistry = createDomainStorageRegistry();
  t.after(registerDomainStorage({ id: 'first', journalKey: 'first_log', rollback: raw => {
    raw.events.splice(0, 1);
    return raw;
  } }, storageRegistry));
  const undo = registerDomainStorage({ id: 'second', journalKey: 'second_log', rollback: async () => [] }, storageRegistry);
  t.after(undo);
  const vars = { first_log: { events: [{ floor: 3 }] }, second_log: [{ floor: 1 }, { floor: 3 }] };
  let writes = 0;
  const vault = createChatVarVault({ getVariables: () => vars, insertOrAssignVariables: patch => {
    writes++;
    Object.assign(vars, patch);
  } });
  assert.throws(() => vault.run(() => vault.rollbackAfterFloor(2, { storageRegistry })), /must be synchronous/);
  assert.deepEqual(vars.first_log.events, [{ floor: 3 }]);
  assert.equal(writes, 0);
  undo();
  vault.run(() => vault.rollbackAfterFloor(2, ['first_log', 'second_log'], { storageRegistry }));
  assert.deepEqual(vars.first_log.events, []);
  assert.deepEqual(vars.second_log, [{ floor: 1 }]);
  assert.equal(writes, 1);
});

test('built-in near, cue, chase and landmark hooks rewind without custom journal keys', () => {
  const vars = {
    astaria_pending_near_v1: [
      { entryId: 'restore', requestedAtFloor: 3, resolvedAtFloor: 4, status: 'resolved' },
      { entryId: 'drop', requestedAtFloor: 4, status: 'pendingNear' }
    ],
    astaria_next_turn_cues_v1: [
      { entryId: 'keep', status: 'consumed', consumedAtMsgId: 3, deliveryId: 'prior' },
      { entryId: 'restore', status: 'consumed', consumedAtMsgId: 4, deliveryId: 'future' }
    ],
    astaria_weather_chase_pins: { items: [{ activeFromMsgId: 3 }, { activeFromMsgId: 4 }] },
    astaria_custom_landmarks: { items: [{ createdAtMsgId: 3 }, { createdAtMsgId: 4 }, { createdAtMsgId: 4, pinnedPermanent: true }] }
  };
  const vault = createChatVarVault(hostWithVars(vars));
  vault.run(() => vault.rollbackAfterFloor(3, []));
  assert.deepEqual(vars.astaria_pending_near_v1, [{ entryId: 'restore', requestedAtFloor: 3, status: 'pendingNear' }]);
  assert.deepEqual(vars.astaria_next_turn_cues_v1, [
    { entryId: 'keep', status: 'consumed', consumedAtMsgId: 3, deliveryId: 'prior' },
    { entryId: 'restore', status: 'queued' }
  ]);
  assert.deepEqual(vars.astaria_weather_chase_pins.items, [{ activeFromMsgId: 3 }]);
  assert.deepEqual(vars.astaria_custom_landmarks.items, [{ createdAtMsgId: 3 }, { createdAtMsgId: 4, pinnedPermanent: true }]);
});

test('storage schema registration centralizes existing quota and frequency contracts', async () => {
  const quota = getStorageSchema('wakeQuota');
  const frequency = getStorageSchema('frequency');
  assert.equal(quota.key, W3_WAKE_QUOTA_KEY);
  assert.equal(quota.defaults.greenLightScanFloors, 4);
  assert.equal(quota.defaults.greenLightAllowAliases, true);
  assert.deepEqual(frequency.fields, ['weatherFreqMult', 'phenologyFreqMult', 'creatureFreqMult', 'floraEchoFreqMult']);
  const prefs = createSharedPrefsStore(createUiLayoutVault(memoryStorage()), {});
  const current = prefs.getWakeQuotaConfig();
  const updated = await prefs.setWakeQuotaConfig({ companionMaxPerTurn: 0, greenLightAllowAliases: false }, { expectedRevision: current.revision });
  assert.equal(updated.companionMaxPerTurn, 0);
  assert.equal(updated.greenLightAllowAliases, false);
  assert.equal(prefs.setTriggerFrequencyConfig({ preset: 'rich' }).weatherFreqMult, 1.35);
  assert.throws(() => prefs.setTriggerFrequencyConfig({ weatherFreqMult: 2.1 }), /Invalid frequency/);
});

test('domain storage registration is validated, immutable, and removable', () => {
  assert.throws(() => registerDomainStorage({ id: 'bad id', journalKey: 'bad' }), /Invalid domain storage id/);
  assert.throws(() => registerDomainStorage({ id: 'registered_test', rollback: 1 }), /Invalid storage rollback hook/);
  assert.throws(() => registerDomainStorage({ id: 'registered_test', journalKey: 'astaria_weather_codex', rollback: () => null }), /Reserved journal key/);
  const remove = registerDomainStorage({ id: 'registered_test', journalKey: 'registered_test_events' });
  assert.ok(Object.isFrozen(listDomainStorageDescriptors().at(-1)));
  assert.ok(domainStorageJournalKeys().includes('registered_test_events'));
  assert.equal(remove(), true);
  assert.equal(remove(), false);
});
