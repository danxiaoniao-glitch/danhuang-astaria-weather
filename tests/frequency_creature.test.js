const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCreatureEntries, WORLD_APPEAR_RULE_TEXT } = require('../src/creatures');
const { computeCreaturePool, evaluateCompanionRail, computeRegionalRumorPool,
  buildWorldAppearPrompt, createCreatureDomain } = require('../src/creaturePool');

const entries = parseCreatureEntries([1, 2, 3, 4].map(uid => ({ uid, comment: `[魔物]测试兽${uid}`,
  content: `真名: 测试兽${uid}\n生物分类: 自然魔物\n生命层级: 第一层级\n外观特征: 身覆浅毛。\n出现大区: 全大陆\n稀有权重: ${uid / 10}` })));
const companions = entries.map((entry, i) => ({ ...entry, name: `伴生兽${i}`, codexId: `pet:${i}`,
  admission: { poolEligible: true, channel: 'companion' } }));
const wild = { seed: 'f0', environment: { location: { regionId: 'augustium', raw: '试验地点', isOutdoor: true },
  ecology: { gateMode: 'wild' }, time: { month: 5, totalDays: 20, periodId: 'noon' } } };
const city = { ...wild, environment: { ...wild.environment, ecology: { gateMode: 'city' },
  location: { ...wild.environment.location, isOutdoor: false } } };
const sanctuary = { ...city, environment: { ...city.environment, location: { ...city.environment.location, sanctuary: true } } };
const defaults = Object.freeze({ creatureFreqMult: 1, creatureMax: 1, rumorFreqMult: 1, rumorMax: 3 });
const approx = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
const ids = items => items.map(entry => entry.codexId);
const guaranteed = entry => ({ domain: 'creature', entryId: entry.codexId, multiplier: 1, guaranteed: true });
const pool = (frequency, options = {}, snapshot = wild, all = entries) => computeCreaturePool(all, snapshot,
  { enabled: true, msgId: 10, audit: true, frequency, ...options });
const rail = (frequency, options = {}) => evaluateCompanionRail({ entries: companions, snapshot: city,
  turnIndex: 10, roll: () => 0, audit: true, frequency, ...options });
const rumor = (frequency, options = {}) => computeRegionalRumorPool({ entries, snapshot: wild, frequency, ...options });
const domain = createCreatureDomain();
function turn(frequency, overrides = {}, context = {}) {
  return domain.evaluate({ snapshot: wild, history: [], catalog: { all: entries }, journalEvents: [],
    poolPolicy: { enabled: true, modes: {}, mutedIds: [], global: {} }, ...overrides,
    turnCtx: { msgId: 10, wakeConfig: {}, auditInjection: true, frequency, ...context } });
}

test('1x preserves legacy rolls, single-entry DTO, audit, prompt and regional order byte for byte', () => {
  const run = frequency => [pool(frequency), pool(frequency, { impacts: [guaranteed(entries[0])] }),
    turn(frequency), turn(frequency, { snapshot: city, catalog: { all: companions } }), rail(frequency),
    rumor(frequency), rumor(frequency, { snapshot: city }), rumor(frequency, { contextText: '公告栏' })];
  const baseline = run();
  assert.equal(JSON.stringify(run(defaults)), JSON.stringify(baseline));
  assert.equal(JSON.stringify(run({ creatureMax: NaN, creatureFreqMult: null, rumorMax: Infinity })), JSON.stringify(baseline));
  const [original, , output] = baseline;
  assert.equal(original.auditDraw.gateRoll, 0.1353392107412219);
  assert.equal(original.auditDraw.roll, 0.18710477091372013);
  assert.equal(original.selected, entries[1]);
  assert.equal(output.worldAppearEntry, entries[1]);
  assert.ok(!('selectedEntries' in original) && !('pickedIds' in output));
  assert.deepEqual(baseline.slice(-3).map(rows => rows.length), [1, 2, 3]);
  assert.deepEqual(baseline.at(-1).map(row => row.entry), [entries[1], entries[2], entries[0]]);
});

test('the multiplier moves the common wild/city gate, not individual weights or seed salts', () => {
  const slow = pool({ creatureFreqMult: .25 });
  assert.equal(slow.selected, null);
  approx(slow.auditDraw.gateProbability, .085);
  const snap = { ...wild, seed: 'f9' };
  const old = pool(defaults, {}, snap);
  const fast = pool({ creatureFreqMult: 2 }, {}, snap);
  assert.equal(old.selected, null);
  assert.ok(fast.selected);
  assert.equal(fast.auditDraw.gateRoll, old.auditDraw.gateRoll);
  assert.equal(fast.poolGatePct, 68);
  assert.equal(pool({ creatureFreqMult: 2 }, {}, city).poolGatePct, 8);
  assert.equal(pool({ creatureFreqMult: 100 }, {}, snap).selected, fast.selected);
  fast.rows.forEach((row, i) => {
    assert.equal(row.weight, old.rows[i].weight);
    approx(row.radarProbability, 2 * old.rows[i].radarProbability);
    assert.equal(fast.auditDraw.candidates[i].probability, row.radarProbability);
  });
});

test('zero, hard exclusions and scene cooldown cannot be bypassed by extra slots or guarantees', () => {
  const impacts = entries.map(guaranteed);
  const dense = { creatureMax: 3, creatureFreqMult: 2 };
  const blocked = entries.map(entry => ({ ...entry, v2GeoScope: { wholeRegionIds: ['elsewhere'] } }));
  for (const result of [pool({ creatureMax: 0 }, { impacts }), pool({ creatureFreqMult: 0, creatureMax: 3 }, { impacts }),
    pool(dense, { impacts }, sanctuary), pool(dense, { impacts, mutedIds: ids(entries) }), pool(dense, { impacts }, wild, blocked)]) {
    assert.equal(result.selected, null);
    assert.deepEqual(result.auditDraw.picked, []);
    assert.deepEqual(result.guaranteedRefs, []);
    assert.ok(result.rows.every(row => !row.probability && !row.radarProbability));
  }
  const forced = pool(dense, { impacts: impacts.slice(1, 3) }, { ...wild, seed: 'f1' });
  assert.deepEqual(new Set(forced.selectedEntries), new Set(entries.slice(1, 3)));
  assert.deepEqual(forced.rows.map(row => row.radarProbability), [0, 1, 1, 0]);
  const history = [{ msgId: 10, creatureScene: forced.scene, creaturePicked: ids(forced.selectedEntries) }];
  const next = pool(dense, { history, msgId: 11, impacts }, { ...wild, seed: 'f1' });
  assert.equal(next.resident, forced.selected);
  assert.deepEqual(next.selectedEntries, []);
  assert.equal(next.auditDraw.outcome, 'cooldown');
  assert.ok(next.rows.every(row => row.radarProbability === 0));
  assert.ok(next.rows.slice(1, 3).every(row => row.historyMultiplier < 1));
});

// Independent enumeration on a small pool checks inclusion probabilities, not just their sum.
function enumerate(rows, remainingSlots, path, odds = new Map()) {
  if (!remainingSlots) return odds;
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  for (const row of rows) {
    const p = path * row.weight / total;
    odds.set(row, (odds.get(row) || 0) + p);
    const rest = rows.filter(other => row !== other && (!row.ecologyFamily || row.ecologyFamily !== other.ecologyFamily));
    enumerate(rest, remainingSlots - 1, p, odds);
  }
  return odds;
}

test('multiple sightings preserve the first pick and publish exact any-draw odds without duplicate families or names', () => {
  const family = entries.map((entry, i) => i < 2 ? { ...entry, ecologyFamily: '一族' } : entry);
  const duplicates = [...family, { ...entries[3], name: '同编号' }, { ...entries[2], codexId: '同名' }];
  for (const all of [entries, duplicates]) for (const creatureMax of [2, 3, 10]) {
    const result = pool({ creatureMax }, {}, wild, all);
    const cap = Math.min(3, creatureMax);
    const picks = result.selectedEntries;
    assert.equal(picks.length, cap);
    assert.equal(picks[0], result.selected);
    if (all === entries) assert.equal(picks[0], pool().selected);
    assert.equal(result.scene.id, picks[0].codexId);
    assert.equal(new Set(picks.map(e => e.ecologyFamily || e.name)).size, cap);
    assert.deepEqual(result.auditDraw.picked, ids(picks));
    const eligible = result.rows.filter(row => row.weight > 0);
    assert.equal(eligible.length, 4);
    const expected = enumerate(eligible, cap, .34);
    for (const [i, row] of eligible.entries()) {
      approx(row.radarProbability, expected.get(row));
      approx(result.auditDraw.candidates[i].probability, expected.get(row));
      assert.equal(result.auditDraw.candidates[i].picked, picks.includes(row.entry));
    }
  }
});

test('turn reserves every sighting for disclosure, signals and rumors; only near lights a card', () => {
  const frequency = { creatureMax: 3 };
  const result = turn(frequency);
  assert.equal(result.worldAppearEntries.length, 3);
  assert.equal(result.worldAppearEntry, result.worldAppearEntries[0]);
  assert.deepEqual(result.distantEntries, result.worldAppearEntries);
  assert.deepEqual(result.pickedIds, ids(result.worldAppearEntries));
  assert.deepEqual(result.pickedIds, domain.signalExports.creaturePickedIds({ output: result }));
  assert.deepEqual(result.pickedIds, result.auditDraws[0].picked);
  assert.deepEqual(result.rumorExcluded, result.pickedIds);
  assert.equal(rumor(frequency, { selected: result.rumorExcluded, contextText: '公告栏' }).length, 1);
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.unlocked, {});
  assert.doesNotMatch(result.promptText, /测试兽|近距遭遇/);
  const block = buildWorldAppearPrompt(result.worldAppearEntries.map(entry => ({ entry })));
  assert.equal(block.split(WORLD_APPEAR_RULE_TEXT).length, 2);
  assert.equal(block.match(/解锁:名未\/貌未/g).length, 3);
  const target = result.pickedIds[1];
  const near = turn(frequency, { journalEvents: [{ op: 'near', id: target, floor: 9 }] });
  assert.deepEqual(near.revealedIds, [target]);
  assert.deepEqual(Object.keys(near.unlocked), [target]);
  assert.deepEqual(near.worldAppearEntries, []);
  assert.deepEqual(near.pickedIds, []);
  assert.match(near.promptText, /近距遭遇/);
  assert.doesNotMatch(near.promptText, /远景掠影/);
  const history = [{ msgId: 10, creatureScene: result.scene, creaturePicked: result.pickedIds, generated: true }];
  const chat = Array.from({ length: 11 }, () => ({ role: 'user', message: '靠近它' }));
  const clicked = turn(frequency, { history, journalEvents: [{ op: 'near', id: target, floor: 10 }] }, { msgId: 11, chat });
  assert.deepEqual(clicked.revealedIds, [target]);
  assert.deepEqual(Object.keys(clicked.unlocked), [target]);
  assert.ok(clicked.view.cooldownActive);
  const appeared = turn(frequency, { history }, { msgId: 11, allowCollect: true,
    chat: [...chat, { role: 'assistant', message: result.worldAppearEntries.map(e => `<world_appear>${e.name}</world_appear>`).join('\n') }] });
  assert.deepEqual(appeared.events.map(e => [e.op, e.id]), result.pickedIds.map(id => ['appear', id]));
  assert.deepEqual(appeared.unlocked, {});
});

test('companion gates scale once per draw; only wakeConfig sets their cap', () => {
  const frequency = { creatureMax: 0, creatureFreqMult: 2, companionMaxPerTurn: 0 };
  const result = rail(frequency);
  assert.equal(result.pickedRefs.length, 2);
  approx(result.auditDraws[0].gateProbability, .32);
  approx(result.auditDraws[1].gateProbability, .144);
  approx(result.rows.reduce((sum, row) => sum + row.probability, 0), .32 * (1 + .144));
  assert.deepEqual(rail({ creatureFreqMult: 0 }).pickedRefs, []);
  assert.deepEqual(rail(frequency, { config: { companionMaxPerTurn: 0 } }).pickedRefs, []);
  assert.equal(rail(frequency, { config: { companionMaxPerTurn: 3 } }).pickedRefs.length, 3);
  assert.deepEqual(rail({ creatureFreqMult: .5 }, { roll: () => .1 }).pickedRefs, []);
  const output = turn(frequency, { snapshot: city, catalog: { all: [...entries, ...companions] } },
    { wakeConfig: { companionMaxPerTurn: 1 } });
  assert.equal(output.pickedId, undefined);
  approx(output.view.companion.rows.reduce((sum, row) => sum + row.probability, 0), .32);
});

test('rumor ceiling is independent of encounter settings and applies after context sizing', () => {
  const options = { contextText: '公告栏' };
  assert.deepEqual(rumor({ creatureFreqMult: 0, creatureMax: 0 }, options), rumor(defaults, options));
  assert.deepEqual(rumor({ rumorMax: 1 }, options), rumor(defaults, options).slice(0, 1));
  assert.deepEqual(rumor({ rumorMax: 0 }, { questAssistant: true }), []);
  assert.deepEqual(rumor({ rumorFreqMult: 0 }, options), []);
  assert.equal(rumor({ rumorFreqMult: 2 }).length, 2);
  assert.equal(rumor({ rumorFreqMult: 2 }, { snapshot: city }).length, 3);
  assert.equal(rumor({ rumorMax: 2, rumorFreqMult: 2 }, { questAssistant: true }).length, 2);
  const lengths = new Set();
  for (let i = 0; i < 32; i++) {
    const opts = { ...options, worldSeed: String(i) };
    const half = rumor({ rumorFreqMult: .5 }, opts);
    lengths.add(half.length);
    if (half.length) assert.deepEqual(half, rumor(defaults, opts));
    const tomorrow = { ...wild, environment: { ...wild.environment, time: { ...wild.environment.time, totalDays: 21 } } };
    assert.deepEqual(half, rumor({ rumorFreqMult: .5 }, { ...opts, snapshot: tomorrow }));
  }
  assert.deepEqual(lengths, new Set([0, 3]));
});
