'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateDomainJournalKey, registerDomainStorage, listDomainStorageDescriptors } = require('../src/storageAdapter');
const { createDomainRegistry, createDescriptorPersistence } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');

const journal = journalKey => ({ storageMode: 'namespaced', journalKey, journalReducer: state => state });
const domain = (id, key) => ({ id, evaluate: () => ({}), persistence: journal(key) });

test('journal validators reject reserved keys and require flat literal names', () => {
  for (const key of ['stat_data', 'STAT_DATA', 'display_data', 'astaria_weather_history',
    'astaria_next_turn_cues_v1', 'astaria_inject_archive', 'astaria_creature_journal', '__proto__', 'constructor']) {
    assert.throws(() => validateDomainJournalKey(key, 'archive'), /Reserved journal key/);
  }
  for (const key of [' stat_data ', 'stat_data.world', 'stat_data[world]', '', null, 42]) {
    assert.throws(() => validateDomainJournalKey(key, 'archive'), /Invalid journal key/);
  }
  assert.throws(() => createDescriptorPersistence(journal('stat_data'), 'archive'), /Reserved journal key/);
  assert.throws(() => registerDomainStorage({ id: 'archive', journal: { key: 'stat_data' } }), /Reserved journal key/);
  assert.equal(validateDomainJournalKey('archive-events', 'archive'), 'archive-events');
  assert.equal(validateDomainJournalKey('astaria_creature_journal', 'creature'), 'astaria_creature_journal');
});

test('domain registration and batch ingestion reject ownership conflicts before parsing', () => {
  const domains = createDomainRegistry();
  domains.registerDomain(domain('atlas'));
  domains.registerDomain(domain('archive', 'archive_events'));
  const prior = domains.getDescriptor('archive');
  const conflictingReplacement = { ...domain('archive', 'astaria_domain_atlas_journal'), worldbook: {
    parseEntries() { assert.fail('journal ownership must be checked before parsing'); }
  } };
  assert.throws(() => domains.registerDomain(conflictingReplacement), /Duplicate journal key .*owned by atlas/);
  assert.equal(domains.getDescriptor('archive'), prior);
  assert.throws(() => domains.ingest([], undefined, { upsert: [
    domain('notes', 'notes_events'), domain('index', 'NOTES_EVENTS')
  ] }), /Duplicate journal key/);
  assert.equal(domains.getDescriptor('notes'), undefined);
  domains.registerDomain(domain('archive', 'archive_events'));
  assert.equal(domains.getDescriptor('archive').persistence.journalKey, 'archive_events');
});

test('independent storage scopes may reuse keys but still reject local duplicate ownership', () => {
  const left = createDomainRegistry(), right = createDomainRegistry();
  const first = createPoolCodexService(left, {}), second = createPoolCodexService(right, {});
  left.registerDomain(domain('shared_left', 'shared_events'));
  right.registerDomain(domain('shared_right', 'shared_events'));
  right.registerDomain(domain('private_right', 'private_events'));
  assert.throws(() => left.registerDomain(domain('local_conflict', 'SHARED_EVENTS')), /Duplicate journal key/);
  assert.ok(!first.journalKeys().includes('private_events'));
  left.unregister('shared_left');
  assert.ok(!first.journalKeys().includes('shared_events'));
  assert.ok(second.journalKeys().includes('shared_events'));
});

test('storage rejects conflicting claims, including a prior claim that can be restored', t => {
  const removePrior = registerDomainStorage({ id: 'store_atlas', journalKey: 'atlas_events' });
  t.after(removePrior);
  const removeCurrent = registerDomainStorage({ id: 'store_atlas', journalKey: 'atlas_current_events' });
  t.after(removeCurrent);
  assert.throws(() => registerDomainStorage({ id: 'store_archive', journalKey: 'atlas_events' }), /Duplicate journal key/);
  assert.throws(() => registerDomainStorage({ id: 'store_archive', journalKey: 'atlas_current_events' }), /Duplicate journal key/);
  assert.equal(removeCurrent(), true);
  assert.equal(listDomainStorageDescriptors().find(spec => spec.id === 'store_atlas').journalKey, 'atlas_events');
  assert.equal(removePrior(), true);
  t.after(registerDomainStorage({ id: 'store_archive', journalKey: 'atlas_events' }));
});

test('pool storage scopes ownership to its coordinator and preserves the installed journal', t => {
  const removeExternal = registerDomainStorage({ id: 'external_archive', journalKey: 'external_events' });
  t.after(removeExternal);
  const domains = createDomainRegistry();
  domains.registerDomain(domain('pool_atlas', 'pool_atlas_events'));
  const pools = createPoolCodexService(domains, {});
  t.after(() => domains.unregister('pool_atlas'));
  const prior = domains.getDescriptor('pool_atlas');
  assert.throws(() => domains.registerDomain(domain('pool_atlas', 'external_events')), /Duplicate journal key/);
  assert.throws(() => pools.registerDomainStorage('pool_archive', domain('pool_archive', 'external_events')), /Duplicate journal key/);
  assert.equal(domains.getDescriptor('pool_atlas'), prior);
  assert.deepEqual(pools.stageEvents('pool_atlas', {}, [{ entryId: 'map' }], 2).patch,
    { pool_atlas_events: [{ entryId: 'map', floor: 2 }] });
  assert.equal(domains.unregister('pool_atlas'), true);
  assert.ok(!pools.journalKeys().includes('pool_atlas_events'));
});
