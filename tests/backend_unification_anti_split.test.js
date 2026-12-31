'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readNarrativeStoryBody, extractNarrativeBodyForCodex } = require('../src/dossierParser');
const { createTurnRuntime } = require('../src/turnCoordinator');
const { createChatVarVault } = require('../src/storageAdapter');
const { compileCandidatePolicy } = require('../src/poolKernel');
const { floraMaterialEntryGate, buildRegionalResources } = require('../src/floraMaterialPool');
const { createDomainRegistry } = require('../src/domainRegistry');
const { getVersionState } = require('../src/versioning');
const { applyMemoCodexSync, recordCodexFromSnapshot } = require('../src/memoStorage');
const { normalizeCreatureRarity } = require('../src/catalog/creatureEcologyCatalog');
const { biomeLexResolve, biomeLexScan } = require('../src/catalog/geoCatalog');

test('visible narrative parser removes hidden gametxt before extracting visible gametxt', () => {
  const hiddenOnly = '<analysis><gametxt>天帷大彗</gametxt></analysis><gametxt>可见正文</gametxt>';
  assert.equal(readNarrativeStoryBody(hiddenOnly), '可见正文');
  assert.equal(extractNarrativeBodyForCodex('<analysis><gametxt>天帷大彗</gametxt></analysis>'), '');
  assert.equal(readNarrativeStoryBody('可见正文'), '可见正文');
});

test('ChatVarVault exposes staged snapshot and invalidates revision after source mutation', () => {
  let vars = { astaria_state: { value: 1 } };
  const host = {
    getVariables: () => vars,
    insertOrAssignVariables: patch => { vars = { ...vars, ...patch }; }
  };
  const vault = createChatVarVault(host);
  assert.equal(vault.getSnapshot().astaria_state.value, 1);
  const before = vault.getRevision();
  vars.astaria_state = { value: 2 };
  assert.equal(vault.getSnapshot().astaria_state.value, 2);
  assert.ok(vault.getRevision() > before);
  vault.run(() => {
    vault.host.insertOrAssignVariables({ astaria_staged: true }, { type: 'chat' });
    assert.equal(vault.getStagedView().astaria_staged, true);
  });
  assert.equal(vault.getSnapshot().astaria_staged, true);
  vault.invalidate();
  assert.ok(vault.getRevision() > before);
});

test('CandidatePolicy blocks disabled entries while retaining impact-only channel', () => {
  const disabled = compileCandidatePolicy({ id: 'x', disabled: true });
  assert.equal(disabled.eligible, false);
  assert.equal(disabled.reason, 'disabled');
  const impact = compileCandidatePolicy({ id: 'dust', admission: { channel: 'impact_only' } }, {}, { channelExpectation: 'impact' });
  assert.equal(impact.eligible, true);
  assert.equal(impact.channel, 'impact_only');
  const random = compileCandidatePolicy({ id: 'dust', admission: { channel: 'impact_only' } }, {}, { channelExpectation: 'random' });
  assert.equal(random.eligible, false);
});

test('resource terrain is affinity only for declared W3 scope and a hard gate for legacy cards', () => {
  const site = { regionId: 'north', subRegionId: '', siteName: '', siteTags: ['forest'], month: 1, periodId: 'day' };
  const declared = floraMaterialEntryGate({
    geoScope: { declared: true, unrestricted: true, wholeRegionIds: [], subRegionIds: [], places: [] }, terrainTags: ['ocean']
  }, site);
  assert.equal(declared.geography.scopeOk, true);
  assert.equal(declared.terrain.affinityMatched, false);
  assert.equal(declared.terrain.hardGate, false);
  assert.equal(declared.terrain.ok, true);
  assert.equal(declared.terrain.ok, declared.ok);
  const legacy = floraMaterialEntryGate({ terrainTags: ['ocean'] }, site);
  assert.equal(legacy.terrain.hardGate, true);
  assert.equal(legacy.terrain.ok, false);
  assert.equal(legacy.ok, false);
});

test('merge-only memo revoke retains story and manual sources and writes explicit memo false', () => {
  let vars = { astaria_weather_memo: { entries: { Story: { name: 'Story' }, Memo: { name: 'Memo' } }, order: ['Story', 'Memo'], syncCodex: true },
    astaria_weather_codex: { unlocked: { Story: { sources: { story: true, memo: true, manual: false }, syncedFromMemo: false },
      Memo: { sources: { story: false, memo: true, manual: false }, syncedFromMemo: true } } } };
  const host = { getVariables: () => vars, insertOrAssignVariables: patch => {
    for (const [key, value] of Object.entries(patch)) vars[key] = { ...(vars[key] || {}), ...value,
      ...(key === 'astaria_weather_codex' ? { unlocked: { ...(vars[key]?.unlocked || {}), ...value.unlocked } } : {}) };
  } };
  const result = applyMemoCodexSync(host, false);
  assert.deepEqual(result.codex.unlocked.Story.sources, { story: true, memo: false, manual: false });
  assert.equal(result.codex.unlocked.Story.syncedFromMemo, false);
  assert.equal(result.codex.unlocked.Memo, null);
  assert.equal(vars.astaria_weather_codex.unlocked.Memo, null);
});

test('phenology manual codex aliases survive getDomainCodex and revoke by unprefixed id', () => {
  const entry = { id: 'phenology:p1', entryId: 'phenology:p1', codexId: 'phenology:p1', name: '现象一' };
  let vars = {};
  const host = { getVariables: () => vars, insertOrAssignVariables: patch => { vars = { ...vars, ...patch }; } };
  const chatVars = { getSnapshot: () => vars, getRevision: () => 0, invalidate() {}, run: fn => fn() };
  const catalog = { all: [entry] };
  const domains = { getCatalog: id => id === 'phenology' ? catalog : null, getEvaluatedState: () => ({}) };
  const journal = { readJournal: () => [], replay: () => ({ seen: [], unlocked: {} }) };
  const pools = { ...journal, getPoolPolicy: () => ({ enabled: true, modes: {}, mutedIds: [], global: {} }) };
  const prefsStore = { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({}) };
  const readers = { getLatestMessageId: () => 0, readStatData: () => ({}), readOpeningHint: () => '', getOrCreateSeed: () => 'seed',
    getEternalOverride: () => null, setEternalOverride() {}, getMageBias: () => null, setMageBias() {}, readChatSlice: () => [],
    readWakeWindow: () => [], readRecentUserMessages: () => [], readRecentAssistantMessages: () => [], hasPlayerStartedStory: () => false };
  const runtime = createTurnRuntime({ h: host, STATE: { creature: { entries: [] }, lastSnapshot: null }, chatVars, domains, pools,
    injection: {}, coordinator: {}, environmentExtensions: {}, phenologyExtensions: {}, prefsStore, readers, isActive: () => true });

  const api = runtime.astariaApi;
  assert.equal(typeof api.authoring.normalizeCreatureRarity, 'function');
  assert.equal(typeof api.environment.biomeLexResolve, 'function');
  assert.equal(typeof api.environment.biomeLexScan, 'function');
  assert.ok(Object.isFrozen(api));
  assert.ok(Object.isFrozen(api.authoring));
  const meta = api.authoring.getDomainMeta('weather');
  assert.deepEqual(meta.capabilities, ['codexPage']);
  assert.ok(Object.isFrozen(meta.capabilities));
  for (const name of ['createDefaultDevForm','buildAuthoringGuideText','getCovenant','previewEntry','inspectEntry',
    'resolveRawEntry','evaluateDraftLive','importWorldbook','exportWorldbook','listWritableBooks','saveEntry',
    'buildEntry','buildEntryContent','preserveSourceRuleSections']) {
    assert.equal(Object.hasOwn(api.authoring, name), false, name);
    assert.equal(Object.hasOwn(meta, name), false, name);
  }
  const prose = '景象: 晴。\n环境条件:\n  寒暑: 30~70\n<%# astaria-rules:v1 {} %>';
  assert.equal(api.authoring.stripRuleSections('weather', prose).trim(), '景象: 晴。');
  const dossier = api.authoring.getEntryDossier('weather', { content: prose });
  assert.equal(dossier.fields['景象'], '晴。');
  assert.ok(Object.isFrozen(dossier.fields));
  assert.ok(Object.isFrozen(api.environment));
  assert.equal(api.authoring.normalizeCreatureRarity(' 少见 '), normalizeCreatureRarity(' 少见 '));
  assert.equal(api.environment.biomeLexResolve(' 荒原 '), biomeLexResolve(' 荒原 '));
  const scanned = api.environment.biomeLexScan('村镇与废墟', ['森林']);
  assert.deepEqual(scanned, biomeLexScan('村镇与废墟', ['森林']));
  assert.deepEqual(api.environment.biomeLexScan('村镇与废墟', '森林'), biomeLexScan('村镇与废墟', '森林'));
  assert.ok(Object.isFrozen(scanned));
  assert.throws(() => api.authoring.normalizeCreatureRarity(null), /Invalid creature rarity/);
  assert.throws(() => api.environment.biomeLexResolve(null), /Invalid biome/);
  assert.throws(() => api.environment.biomeLexScan('森林', ['森林', 1]), /Invalid biome scan arguments/);

  runtime.astariaApi.codex.manualRecord({ domain: 'phenology', entryId: 'phenology:p1' });
  assert.deepEqual(runtime.astariaApi.codex.getDomainCodex('phenology').manualUnlocked.p1, entry);
  runtime.astariaApi.codex.revokeManualRecord({ domain: 'phenology', entryId: 'p1' });
  assert.equal(runtime.astariaApi.codex.getDomainCodex('phenology').manualUnlocked.p1, undefined);
});

test('descriptor defaults are frozen and version state exposes stable compatibility fields', () => {
  const registry = createDomainRegistry();
  registry.registerDomain({ id: 'x', evaluate: () => ({}) });
  const descriptor = registry.getDescriptor('x');
  assert.ok(Object.isFrozen(descriptor));
  assert.deepEqual(descriptor.capabilities, []);
  assert.equal(descriptor.catalogKind, 'x');
  assert.ok(Object.hasOwn(descriptor, 'promptSlot'));
  const state = getVersionState();
  for (const key of ['scriptVersion', 'worldbookVersion', 'minRequiredVersion', 'remoteVersion', 'status', 'compatible', 'unversionedFallback']) {
    assert.ok(Object.hasOwn(state, key), key);
  }
  assert.ok(Object.isFrozen(state));
});
