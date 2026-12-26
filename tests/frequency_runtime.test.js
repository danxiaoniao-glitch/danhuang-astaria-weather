const test = require('node:test');
const assert = require('node:assert/strict');
const { createSharedPrefsStore, getStorageSchema } = require('../src/storageAdapter');
const { runVirtualGreenLightTurn } = require('../src/virtualGreenLight');
const { estimateTextTokens } = require('../src/bridge');
const { ecologyWire } = require('./eco_wire_fixture');

test('frequency v1: read-only migration, independent caps, custom preset persistence and atomic validation', () => {
  const schema = getStorageSchema('frequency');
  const old = { version: 1, preset: 'rich', ...Object.fromEntries(schema.fields.map(key => [key, 1.35])) };
  let raw = JSON.stringify(old);
  const open = () => createSharedPrefsStore({ getItem: key => key === schema.key ? raw : null,
    setItem(key, value) { assert.equal(key, schema.key); raw = value; return true; } }, {});
  const prefs = open();
  assert.equal(raw, JSON.stringify(old));
  assert.equal(prefs.getTriggerFrequencyConfig().bookFreqMult, 1.35);
  prefs.setTriggerFrequencyConfig({ creatureMax: 3, plantMax: 0, rumorMax: 1 });
  assert.equal(prefs.setTriggerFrequencyConfig({ preset: 'balanced' }).creatureMax, 3);
  prefs.setTriggerFrequencyConfig({ preset: 'rich' });
  const custom = prefs.setTriggerFrequencyConfig({ greenLightFreqMult: 0, bookFreqMult: 0.7 });
  assert.equal(custom.preset, 'custom');
  assert.equal(custom.weatherFreqMult, 1.35);
  assert.deepEqual(open().getTriggerFrequencyConfig(), custom);
  for (const patch of [{ bookMax: 9 }, { plantMax: -1 }, { creatureMax: 2.3 }, { greenLightFreqMult: NaN }]) {
    assert.throws(() => prefs.setTriggerFrequencyConfig(patch), RangeError);
    assert.deepEqual(open().getTriggerFrequencyConfig(), custom);
  }
  const reset = prefs.resetTriggerFrequencyConfig();
  assert.ok([...schema.fields, ...schema.extraFields].every(key => reset[key] === 1));
  assert.ok(Object.entries(schema.caps).every(([key, [value]]) => reset[key] === value));
});

test('passive frequency changes recurrence, not active cues, total/domain limits or token budgets', async () => {
  const { domains } = await ecologyWire();
  const plants = domains.getCatalog('material').plants.slice(0, 3);
  const args = { catalogRows: plants.map(entry => ({ entry, domain: 'creature', subkind: 'plant' })),
    userText: plants.map(item => item.name).join('，'), estimateTokens: estimateTextTokens,
    config: { greenLightMaxTotal: 1, capPlant: 3, greenLightTokenBudget: 4000 } };
  const draw = (greenLightFreqMult, extra) => runVirtualGreenLightTurn({ ...args, frequency: { greenLightFreqMult }, ...extra });
  const one = draw(1);
  assert.equal(JSON.stringify(one), JSON.stringify(runVirtualGreenLightTurn(args)));
  assert.equal(one.greenLightKeys.length, 1);
  const history = [{ wake: { passiveKeys: one.greenLightKeys } }, {}];
  assert.notDeepEqual(draw(1, { history }).greenLightKeys, one.greenLightKeys);
  assert.deepEqual(draw(2, { history }).greenLightKeys, one.greenLightKeys);
  assert.notDeepEqual(draw(.5, { history: [...history, {}] }).greenLightKeys, one.greenLightKeys);
  assert.deepEqual(draw(0).greenLightKeys, []);
  assert.deepEqual(draw(2, { config: { ...args.config, capPlant: 0 } }).receipts, []);
  assert.deepEqual(draw(2, { config: { ...args.config, greenLightTokenBudget: 1 } }).receipts, []);
  const cue = { ...one.receipts[0].ref, key: one.greenLightKeys[0] };
  assert.deepEqual(draw(0, { cues: [cue] }).deliveredCueKeys, [cue.key]);
});

test('multiple remote hooks share one rule, persist all picks for recent weighting and reserve every ID', async () => {
  const { api, vars, messages, runtime, domains } = await ecologyWire({ location: '兽族大草原-风语草原-大平原' });
  const updated = new Promise(resolve => { const off = api.store.subscribe(['snapshot'], () => { off(); resolve(); }); });
  api.store.setTriggerFrequencyConfig({ creatureMax: 3, creatureFreqMult: 2 });
  await updated;
  for (let i = 0; i < 4; i++) {
    messages.push({ role: 'user', message: '出发。' }, { role: 'assistant', message: '走。' });
    await runtime.syncLatest(false);
  }
  const floor = vars.astaria_weather_history.at(-1);
  assert.equal(new Set(floor.creaturePicked).size, 3);
  const [scene, hooks, duplicate] = vars.astaria_creature_inject.text.split('[生态远景候选]');
  assert.ok(scene && hooks && !duplicate);
  for (const id of floor.creaturePicked) {
    const entry = domains.getCatalog('creature').all.find(item => item.codexId === id);
    assert.ok(hooks.includes(`|${entry.name}|`));
    assert.ok(api.domains.getEvaluatedState('creature').rumorExcluded.includes(id));
    assert.ok(!api.domains.getEvaluatedState('creature').unlocked[id]);
  }
});

test('display preferences do not run a turn, truncate disclosures or mutate the floor ledger', async () => {
  const { vars, api, messages, runtime, domains } = await ecologyWire();
  const plants = domains.getCatalog('material').plants.slice(0, 3);
  const content = plants.map(entry => `<world_appear>${entry.name}</world_appear><books_info>${entry.name}|外观特征</books_info>`).join('\n');
  const original = structuredClone(vars);
  await api.store.patchPrefs({ disclosureCardsEnabled: false, disclosureCardsMax: 1 });
  assert.deepEqual(vars, original);
  assert.equal(api.store.getPrefs().disclosureCardsEnabled, false);
  messages.push({ role: 'user', message: '观察' }, { role: 'assistant', message: content });
  await runtime.syncLatest(false);
  const evaluated = api.domains.getEvaluatedState('material');
  for (const p of plants) assert.equal(evaluated.sectionFloors[p.id]?.appearance, 3);
  const before = structuredClone(vars);
  await api.store.patchPrefs({ disclosureCardsEnabled: true, disclosureCardsMax: 2 });
  assert.deepEqual(vars, before);
  assert.equal(api.store.getPrefs().disclosureCardsMax, 2);
  const summary = api.store.getTriggerFrequencySummary();
  assert.ok(Object.isFrozen(summary.config));
  assert.equal(summary.passiveCooldownTurns, 2);
  assert.equal(summary.lastEvaluation.monsterGatePct, api.domains.getEvaluatedState('creature').poolSummary.poolGatePct);
  const changed = new Promise(resolve => { const off = api.store.subscribe(['snapshot'], () => { off(); resolve(); }); });
  api.store.setTriggerFrequencyConfig({ creatureFreqMult: 0, greenLightFreqMult: 2 });
  await changed;
  assert.equal(api.store.getTriggerFrequencySummary().passiveCooldownTurns, 1);
  assert.equal(api.domains.getEvaluatedState('creature').poolSummary.poolGatePct, 0);
});
