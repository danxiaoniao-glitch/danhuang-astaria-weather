'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createChatVarVault, createUiLayoutVault, createSharedPrefsStore,
  registerDomainStorage, listDomainStorageDescriptors, domainStorageJournalKeys,
  getStorageSchema, W3_WAKE_QUOTA_KEY
} = require('../src/storageAdapter');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');

function hostWithVars(vars = {}) {
  return { vars, getVariables: () => vars, insertOrAssignVariables: patch => Object.assign(vars, patch) };
}

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem(key, value) { values.set(key, String(value)); return true; } };
}

test('registered domain journal descriptors drive pool keys and omitted-key rollback', () => {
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
  const remove = registerDomainStorage({ id: 'registered_test', journalKey: 'registered_test_events' });
  assert.ok(Object.isFrozen(listDomainStorageDescriptors().at(-1)));
  assert.ok(domainStorageJournalKeys().includes('registered_test_events'));
  assert.equal(remove(), true);
  assert.equal(remove(), false);
});
