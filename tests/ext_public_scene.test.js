'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPublicSceneSummary } = require('../src/publicSceneSummary');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createBookDomain } = require('../src/bookPool');
const { createTurnRuntime, createTurnCoordinator } = require('../src/turnCoordinator');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { resolveLocation } = require('../src/regions');
const { parseWorldTime } = require('../src/calendar');

const secret = 'DO_NOT_EXPORT_BACKSTAGE';
const entry = (id, name, extra) => ({ id, stableId: id, name, body: secret, promptText: secret, ...extra });
const creature = (key, name) => entry(`creature:${key}`, name, { codexId: `creature:${key}`, fragments: [{ key: 'appearance', text: secret }] });

function fixture() {
  const floor = 3;
  const [near, far, history, wake, candidate] = [creature('near', '近距兽'), creature('far', '锁名兽'), creature('history', '旧楼兽'), creature('wake', '唤醒兽'), creature('candidate', '落选兽')];
  const [plant, lockedPlant] = [entry('plant:a', '近距植物', { subkind: 'plant' }), entry('plant:b', '远植真名', { subkind: 'plant' })];
  const [ore, cue, trimmed, occultOre] = [entry('material:a', '在场矿'), entry('material:b', '线索矿'), entry('material:c', '裁剪矿'), entry('material:d', '神秘矿', { w3: { occultExclusive: true } })];
  const [book, lockedBook, oldBook] = [entry('book:a', '公开在架书', { infoTier: '公开' }), entry('book:b', '未开典藏书', { infoTier: '典藏' }), entry('book:c', '仅可读旧书', { infoTier: '公开' })];
  const site = resolveLocation('艾瑟嘉德-南城');
  const pheno = entry('phenology:a', '当楼现象');
  const snapshot = { location: site, time: parseWorldTime('488年3月15日 12:00'), currentRegion: { name: site.region.name },
    currentSubRegion: { name: site.subRegion.name, special: { kind: 'disaster', name: '本地灾厄', stage: '持续中', summary: secret } },
    localSurprise: { name: '隐藏天象' }, hiddenLoreNames: ['隐藏天象'], disasters: [{ name: '外地灾厄', summary: secret }],
    environment: { location: { regionId: site.regionId, subRegionId: site.subRegionId, isOutdoor: true, isMaritime: false }, ecology: { gateMode: 'city' }, weather: { label: '晴' } } };
  const STATE = { lastSnapshotFloor: floor, lastSnapshot: snapshot, phenology: { picked: pheno, active: [entry('phenology:b', '候选现象')] } };
  const domains = createDomainRegistry();
  for (const [id, catalog, base] of [['creature', [near, far, history, wake, candidate]],
    ['material', { plants: [plant, lockedPlant], materials: [ore, cue, trimmed, occultOre], all: [plant, lockedPlant, ore, cue, trimmed, occultOre] }, createMaterialDomain()],
    ['book', { books: [book, lockedBook, oldBook], all: [book, lockedBook, oldBook] }, createBookDomain()]]) {
    domains.registerDomain({ ...base, id, optionalConsumes: [], evaluate: () => ({}), worldbook: { parseEntries: () => catalog } });
  }
  domains.ingest([]);
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem() {} });
  const ref = row => ({ domain: 'material', entryId: row.id });
  domains.publishViews({ creature: { revealedIds: [near.id], distantEntry: far, pickedId: candidate.id },
    material: { plantNear: [plant], plantAppearances: [lockedPlant.id], pickedIds: [ore.id, cue.id],
      deliveredRefs: [ref(ore), ref(cue), ref(occultOre)], virtualGreenLight: { receipts: [
        { kind: 'resource', ref: ref(ore) }, { kind: 'cue', ref: ref(cue) },
        { kind: 'resource', ref: ref(trimmed) }, { kind: 'guaranteed', ref: ref(occultOre) }] } } });
  let vars = { astaria_weather_history: [{ msgId: floor, snapshot, generated: true, phenomenaPicked: [pheno.id],
    domains: { book: { shelfIds: [book.id, lockedBook.id], readEligibleIds: [oldBook.id] } } }], astaria_weather_inject: { text: secret },
    astaria_creature_journal: [{ op: 'near', id: near.id, floor }, { op: 'appear', id: far.id, floor },
      { op: 'near', id: far.id, floor: floor + 1 }, { op: 'near', id: history.id, floor: 1 },
      { op: 'wake', id: wake.id, floor }, { op: 'near', id: candidate.id, floor: 1 }] };
  vars = { ...vars, ...pools.stageEvents('material', vars, [plant, lockedPlant, ore, cue, trimmed, occultOre].map(row => ({
    entryId: row.id, domain: 'material', ...(row === plant ? { op: 'near' } : row === lockedPlant ? { op: 'worldAppear' } : {}) })), floor).patch };
  const ctx = { STATE, vars, latest: floor, invalid: null, active: true, occult: false, chassis: false, current: true };
  ctx.get = createPublicSceneSummary({ STATE, domains, pools, isActive: () => ctx.active }, { readVars: () => vars,
    effectiveMaxFloor: () => ctx.latest, getInvalidFloor: () => ctx.invalid, isSnapshotCurrent: () => ctx.current,
    occultEnabled: () => ctx.occult, pureChassis: () => ctx.chassis });
  return ctx;
}

test('B6: actual scene ∩ floor disclosure; current populated DTO is deeply frozen and read-only', () => {
  const f = fixture();
  const before = structuredClone({ STATE: f.STATE, vars: f.vars });
  const dto = f.get();
  assert.equal(dto.ready, true);
  assert.equal(dto.floor, 3);
  assert.equal(dto.location.regionId, f.STATE.lastSnapshot.location.regionId);
  assert.equal(dto.location.gateMode, 'city');
  assert.deepEqual(dto.weather, { baseLabel: '晴', specialName: null, localSurpriseName: null });
  assert.deepEqual(dto.disasters, [{ name: '本地灾厄', stage: '持续中' }]);
  assert.deepEqual(dto.phenology.activeNames, ['当楼现象']);
  assert.deepEqual(dto.publicInScene, { creatures: [{ id: 'creature:near', name: '近距兽', imageUnmasked: true }],
    plants: [{ id: 'plant:a', name: '近距植物', imageUnmasked: true }], materials: [{ id: 'material:a', name: '在场矿' }],
    shelfBooks: [{ id: 'book:a', name: '公开在架书' }] });
  assert.ok(!JSON.stringify(dto).includes(secret));
  function frozen(value) {
    if (value && typeof value === 'object') { assert.ok(Object.isFrozen(value)); Object.values(value).forEach(frozen); }
  }
  frozen(dto);
  assert.throws(() => { dto.publicInScene.plants[0].name = secret; }, TypeError);
  assert.deepEqual({ STATE: f.STATE, vars: f.vars }, before);
  f.occult = true;
  assert.deepEqual(f.get().publicInScene.materials.map(row => row.name), ['在场矿', '神秘矿']);
  f.chassis = true;
  assert.ok(Object.values(f.get().publicInScene).every(rows => rows.length === 0));
});

test('B6: pending invalidation, truncation, same-floor stale stamp, waiting and inactive are safe', () => {
  const f = fixture();
  for (const [key, value] of [['invalid', 3], ['latest', 1], ['current', false], ['active', false]]) {
    const old = f[key]; f[key] = value;
    const dto = f.get();
    assert.equal(dto.ready, false, key);
    assert.equal(dto.location.regionId, null);
    assert.ok(Object.values(dto.publicInScene).every(rows => rows.length === 0));
    f[key] = old;
  }
  assert.equal(f.get().ready, true);
  f.STATE.lastSnapshot.awaitingWorldTime = true;
  assert.equal(f.get().ready, false);
  f.STATE.lastSnapshot = null;
  assert.equal(f.get().weather.baseLabel, null);
});

test('B6: the real runtime mounts the getter, projects its committed environment, and clears stale output on truncation', async () => {
  let vars = { astaria_weather_seed: 'b6-runtime' };
  const chat = [{ role: 'user', message: '开始。' }, { role: 'assistant', message: '到了。' }];
  const h = { getLastMessageId: () => chat.length - 1, getChatMessages: () => chat,
    getVariables: opt => opt?.type === 'chat' ? vars : { stat_data: { 世界: { 时间: '488年3月15日 12:00', 地点: '艾瑟嘉德-南城' } } },
    insertOrAssignVariables: patch => { vars = { ...vars, ...structuredClone(patch) }; } };
  const chatVars = createChatVarVault(h);
  const domains = createDomainRegistry();
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem() {} });
  const injection = { renderAll: () => ({ patch: {}, breakdown: {} }), publishBreakdown() {}, ensureBridgeWorldbookSlots: async () => ({ ok: true }) };
  const STATE = { creature: { entries: [] }, lastSnapshot: null, catalog: null, bridgeResult: { ok: true } };
  const runtime = createTurnRuntime({ h: chatVars.host, STATE, chatVars, domains, pools, injection,
    coordinator: createTurnCoordinator({ domains, pools, injection, estimateTokens: () => 0 }),
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions: {}, isActive: () => true,
    prefsStore: { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({}) }, readers: createHostReaders(chatVars.host) });
  const get = runtime.astariaApi.environment.getPublicSceneSummary;
  assert.equal(get().ready, false);
  await runtime.syncLatest(true);
  const live = get();
  assert.equal(live.ready, true);
  assert.equal(live.floor, 1);
  assert.equal(live.location.regionId, STATE.lastSnapshot.location.regionId);
  assert.equal(live.weather.baseLabel, STATE.lastSnapshot.environment.weather.label);
  chat.pop();
  assert.equal(get().ready, false);
  assert.equal(get().floor, null);
});
