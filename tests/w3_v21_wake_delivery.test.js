const test = require('node:test');
const assert = require('node:assert/strict');
const { W3_CUE_VAR, w3RefKey, w3NarrativeOnly, readNextTurnCues, queueNextTurnCue, prepareNextTurnCues, ackNextTurnCues, buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
const { W3_WAKE_QUOTA_KEY, createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const worldbook = Object.values(require('../worldbooks/世界的世界书.json').entries);

const monster = {
  id: '50', codexId: 'creature:monster:50', w3Id: 'creature:monster:source-50', name: '测试魔物', domain: 'creature', subkind: 'monster',
  fields: { 生物分类: '自然魔物', 外形: '有一双明亮的眼睛。', 生命层级: '低阶' },
  fragments: [{ key: 'appearance', group: 'field', text: '有一双明亮的眼睛。' }],
  summary: '在林缘缓慢活动。', category: '自然魔物', grade: '低阶', enabled: true
};
const catalogs = { creature: { all: [monster] } };

 test('cue lookup accepts selected id while storing canonical w3 ref and supports ack', () => {
  const vars = { [W3_CUE_VAR]: [] };
  const queued = queueNextTurnCue(vars, { domain: 'creature', subkind: 'monster', entryId: '50' }, catalogs);
  assert.equal(queued.ok, true);
  Object.assign(vars, queued.patch);
  assert.equal(vars[W3_CUE_VAR][0].key, w3RefKey(monster));
  assert.equal(vars[W3_CUE_VAR][0].entryId, 'creature:monster:50');
  assert.equal(readNextTurnCues(vars, catalogs)[0].entryId, 'creature:monster:50');
  const prepared = prepareNextTurnCues(vars, catalogs, { generation: 'g1' });
  assert.equal(prepared[0].deliveryId, `g1:${w3RefKey(monster)}`);
  const ack = ackNextTurnCues(vars, [prepared[0].deliveryId], 12);
  assert.equal(ack[W3_CUE_VAR][0].status, 'consumed');
  assert.equal(ackNextTurnCues(ack, [prepared[0].deliveryId], 13)[W3_CUE_VAR][0].consumedAtMsgId, 12);
  const second = queueNextTurnCue(ack, { domain: 'creature', entryId: '50' }, catalogs);
  assert.equal(second.changed, true);
  const next = prepareNextTurnCues(second.patch, catalogs, { generation: 'g2' });
  assert.equal(next.length, 1);
  assert.notEqual(next[0].deliveryId, prepared[0].deliveryId);
  assert.equal(second.patch[W3_CUE_VAR][0].status, 'consumed');
  assert.equal(second.patch[W3_CUE_VAR][0].consumedAtMsgId, 12);
});

test('hidden scripts, styles and nested gametxt cannot wake catalog entries', () => {
  const text = '<script><gametxt>温银天泪</gametxt></script><style>山泉活水</style><gametxt>继续前行</gametxt>';
  assert.equal(w3NarrativeOnly(text), '继续前行');
});

test('wake quota preserves explicit zero/false, revisions, and rejects stale writes', async () => {
  const data = new Map();
  const storage = { getItem:key=>data.get(key)||null, setItem:(key,value)=>{data.set(key,value);return true;}, removeItem:key=>{data.delete(key);return true;} };
  const prefs = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const initial = prefs.getWakeQuotaConfig();
  assert.equal(initial.greenLightAllowAliases, true);
  const changed = await prefs.setWakeQuotaConfig({ companionMaxPerTurn: 0, greenLightAllowAliases: false }, { expectedRevision: initial.revision });
  assert.equal(changed.companionMaxPerTurn, 0);
  assert.equal(changed.greenLightAllowAliases, false);
  const unchanged = await prefs.setWakeQuotaConfig({}, { expectedRevision: changed.revision });
  assert.equal(unchanged.revision, changed.revision);
  await assert.rejects(() => prefs.setWakeQuotaConfig({ capPlant: 3 }, { expectedRevision: initial.revision }), error => error.code === 'WAKE_QUOTA_CONFLICT');
  await assert.rejects(() => prefs.setWakeQuotaConfig({ capPlant: 9 }, { expectedRevision: changed.revision }), /Invalid wake quota/);
});

test('question and directive survive queue/prepare and render as bounded silent cue', () => {
  const vars = { [W3_CUE_VAR]: [] };
  const queued = queueNextTurnCue(vars, {
    domain: 'creature', subkind: 'monster', id: '50', entry: monster,
    question: '它会飞吗？<script>alert(1)</script>', directive: '只回答已经点亮的内容。'
  }, catalogs);
  assert.equal(queued.ok, true);
  Object.assign(vars, queued.patch);
  assert.match(vars[W3_CUE_VAR][0].question, /它会飞吗/);
  assert.doesNotMatch(vars[W3_CUE_VAR][0].question, /<script/i);
  const prepared = prepareNextTurnCues(vars, catalogs, { generation: 'g2' });
  assert.equal(prepared[0].question, vars[W3_CUE_VAR][0].question);
  const index = { getEntry(ref) {
    return ref?.key === w3RefKey(monster) || ref?.entryId === 'creature:monster:50' ? { entry: monster, ref: { domain: 'creature', subkind: 'monster', entryId: 'creature:monster:50' } } : null;
  } };
  const output = buildWorldMaterialsPrompt({
    index, cues: prepared, estimateTokens: text => Math.ceil(String(text).length / 4),
    resolveNarrativeAccess: () => ({ unlocked: false, litKeys: [] }), activeBudget: 1000, passiveBudget: 0
  });
  assert.match(output.text, /玩家本轮询问线索（防剧透边界）/);
  assert.match(output.text, /它会飞吗/);
  assert.match(output.text, /只回答已经点亮的内容/);
  assert.doesNotMatch(output.text, /<script/i);
});

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
}

test('two settings writers serialize fresh disk reads, migrate old leaves and fail closed', async () => {
  const storage = memoryStorage({ [W3_WAKE_QUOTA_KEY]: JSON.stringify({
    scanFloors: 7, scanCharsPerFloor: 0, allowAliases: false, perDomainCap: { plant: 0, companion: 1 }, capPlant: 3
  }) });
  let tail = Promise.resolve();
  const wakeLock = (key, work) => {
    assert.equal(key, W3_WAKE_QUOTA_KEY);
    const next = tail.then(work);
    tail = next.catch(() => {});
    return next;
  };
  const writer = () => createSharedPrefsStore(createUiLayoutVault(storage), {}, { wakeLock, requireWakeLock: true });
  const a = writer(), b = writer();
  assert.deepEqual([a.getWakeQuotaConfig().greenLightScanFloors, a.getWakeQuotaConfig().greenLightScanCharsPerFloor,
    a.getWakeQuotaConfig().greenLightAllowAliases, a.getWakeQuotaConfig().capPlant, a.getWakeQuotaConfig().companionMaxPerTurn], [7, 0, false, 3, 1]);
  const seen = [];
  const unsubscribe = b.subscribeWakeQuota(value => seen.push(value));
  const [, merged] = await Promise.all([a.setWakeQuotaConfig({ capMaterial: 0 }), b.setWakeQuotaConfig({ capMonsterBlue: 0 })]);
  assert.equal(merged.capMaterial, 0);
  assert.equal(merged.capMonsterBlue, 0);
  assert.equal(merged.revision, 2);
  assert.ok(Object.isFrozen(merged));
  await b.setWakeQuotaConfig({ capMonsterBlue: 0 });
  assert.equal(seen.length, 1);
  await assert.rejects(a.setWakeQuotaConfig({ capMaterial: 3 }, { expectedRevision: 0 }), { code: 'WAKE_QUOTA_CONFLICT' });
  unsubscribe();
  assert.equal((await b.resetWakeQuotaConfig()).revision, 3);
  assert.equal(seen.length, 1);
  const old = b.getWakeQuotaConfig();
  storage.setItem(W3_WAKE_QUOTA_KEY, '{"version":9}');
  await assert.rejects(b.setWakeQuotaConfig({ capPlant: 1 }), { code: 'WAKE_QUOTA_VERSION' });
  assert.deepEqual(b.getWakeQuotaConfig(), old);
  const locked = createSharedPrefsStore(createUiLayoutVault(storage), {}, { requireWakeLock: true });
  await assert.rejects(locked.setWakeQuotaConfig({ capPlant: 1 }), { code: 'WAKE_QUOTA_LOCK_UNAVAILABLE' });
  const refused = createSharedPrefsStore(createUiLayoutVault({ getItem: () => null, setItem: () => false }), {});
  await assert.rejects(refused.setWakeQuotaConfig({ capPlant: 1 }), /Could not persist/);
  assert.equal(refused.getWakeQuotaConfig().revision, 0);
});

function wakeRuntimeFixture({ seed = 'v21-wake', location = '迷雾村', rows = worldbook } = {}) {
  const vars = { astaria_weather_seed: seed, stat_data: { 世界: { 地点: location, 时间: '489年5月5日 12:00' }, 主角: { 背包: ['原有物品'] } } }; 
  const messages = [{ role: 'user', message: '出发。' }];
  const commits = [];
  let rejectCommit = false;
  const host = {
    getLastMessageId: () => messages.length - 1,
    getChatMessages: () => messages,
    getVariables: opts => opts.type === 'chat' ? vars : {},
    insertOrAssignVariables(patch) {
      if (rejectCommit) throw new Error('rejected chat commit');
      commits.push(patch);
      Object.assign(vars, patch);
    }
  };
  const chatVars = createChatVarVault(host);
  const domains = createDomainRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  for (const spec of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions), createMaterialDomain()]) domains.registerDomain(spec);
  domains.ingest(rows);
  const storage = memoryStorage();
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry();
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = { creature: { entries: domains.getCatalog('creature').all }, catalog: domains.getCatalog('weather'),
    lastScanAt: Date.now(), lastSnapshot: null, bridgeResult: { ok: false, reason: 'no_api' } };
  const readers = createHostReaders(chatVars.host);
  const runtime = createTurnRuntime({ h: chatVars.host, STATE, chatVars, domains, pools, injection, coordinator, prefsStore, readers,
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions, isActive: () => true });
  return { runtime, readers, vars, messages, commits, reject: value => { rejectCommit = value; } };
}

test('host runtime scans beyond the old tail limit, atomically delivers a cue and requeues it on rollback', async () => {
  const { runtime, vars, messages, commits, reject } = wakeRuntimeFixture();
  const api = runtime.astariaApi;
  const material = api.domains.getCatalog('material').all.find(row => row.name === '温银天泪');
  const plant = api.domains.getCatalog('material').plants.find(row => row.name === '亮闪闪幻菌');
  assert.ok(Object.isFrozen(api.environment.getBiomeLexicon()[0].terms));
  assert.ok(Object.isFrozen(await api.store.setWakeQuotaConfig({ companionMaxPerTurn: 0 })));
  const season = api.codex.getEntryPresentation({ domain: 'creature', subkind: 'plant', entryId: plant.id });
  assert.deepEqual(season.allowedMonths, [4, 5, 6, 7, 8]);
  assert.equal(season.probFrac, null);
  assert.ok(Object.isFrozen(season.allowedMonths));
  messages.push({ role: 'assistant', message: `<gametxt>${'前'.repeat(499)}亮闪闪幻菌${'后'.repeat(1100)}</gametxt>` });
  messages.push({ role: 'assistant', message: '继续前行。' });
  assert.equal(api.injection.queueNextTurnCue({ domain: 'material', entryId: material.id }).ok, true);
  const before = structuredClone(vars);
  reject(true);
  await assert.rejects(runtime.syncLatest(false), /rejected chat commit/);
  assert.deepEqual(vars, before);
  assert.equal(api.store.getSnapshot(), null);
  reject(false);
  await runtime.syncLatest(false);
  const committed = commits.findLast(patch => patch.astaria_weather_history);
  assert.equal(committed[W3_CUE_VAR][0].status, 'consumed');
  assert.equal(committed[W3_CUE_VAR][0].consumedAtMsgId, 2);
  assert.match(committed.astaria_inject_material.text, /温银天泪/);
  assert.match(committed.astaria_inject_material.text, /亮闪闪幻菌.*时令:4–8月/);
  assert.ok(committed.astaria_weather_history.at(-1).domains.material.wake.passiveKeys.includes(w3RefKey(plant)));
  messages.pop();
  runtime.invalidateCreatureFloor(2);
  await runtime.syncLatest(false, { skipCodex: true });
  assert.equal(vars[W3_CUE_VAR][0].status, 'queued');
  assert.equal(vars[W3_CUE_VAR][0].consumedAtMsgId, undefined);
  assert.equal(vars.astaria_weather_history.some(row => row.msgId === 2), false);
});

test('the published 清泉涌现 pick cannot deliver its explicitly codex-only target', async () => {
  const { runtime, messages, commits } = wakeRuntimeFixture({ seed: 'v21-causal-5', location: '白石镇' });
  const api = runtime.astariaApi;
  const target = api.domains.getCatalog('material').all.find(row => row.sourceUid === 2);
  assert.equal(target.admission.reason, 'explicit_codex_only');
  messages.push({ role: 'assistant', message: '沿着石路前行。' });
  await runtime.syncLatest(false);
  assert.equal(api.domains.getEvaluatedState('phenology').picked?.name, '清泉涌现');
  const committed = commits.findLast(patch => patch.astaria_weather_history);
  assert.doesNotMatch(committed.astaria_inject_material.text, /山泉活水/);
  assert.deepEqual(committed.astaria_weather_history.at(-1).domains.material.wake.guaranteedKeys, []);
  assert.ok(!committed.astaria_domain_material_journal?.some(row => row.entryId === target.id));
});

test('a real 清泉涌现 pick stages one bounded causal card and journal entry together when its target is eligible', async () => {
  // Only the fixture target changes; the real phenomenon and competing pool keep their authored rules.
  const rows = worldbook.map(row => row.uid === 2
    ? { ...row, content: row.content.replace(/^\s*刷新模式: 仅图鉴\r?\n/m, '') } : row);
  const { runtime, vars, messages, commits } = wakeRuntimeFixture({ seed: 'v21-causal-5', location: '白石镇', rows });
  const api = runtime.astariaApi;
  const target = api.domains.getCatalog('material').all.find(row => row.sourceUid === 2);
  messages.push({ role: 'assistant', message: '沿着石路前行。' });
  await runtime.syncLatest(false);
  assert.equal(api.domains.getEvaluatedState('phenology').picked?.name, '清泉涌现');
  const committed = commits.findLast(patch => patch.astaria_weather_history);
  const text = committed.astaria_inject_material.text;
  assert.match(text, /^<world_materials>/);
  const lines = text.split('\n').filter(line => line.includes('【材料｜山泉活水】'));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /受「清泉涌现」影响.*未实际采集，不写入背包/);
  assert.ok(estimateTextTokens(lines[0]) >= 55 && estimateTextTokens(lines[0]) <= 75);
  assert.equal(committed.astaria_domain_material_journal[0].entryId, target.id);
  assert.deepEqual(committed.astaria_weather_history.at(-1).domains.material.wake.guaranteedKeys, [w3RefKey(target)]);
  assert.deepEqual(vars.stat_data.主角.背包, ['原有物品']);
  await runtime.syncLatest(false);
  assert.equal(vars.astaria_domain_material_journal.length, 1);
});
