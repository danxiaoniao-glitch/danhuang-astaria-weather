const test = require('node:test');
const assert = require('node:assert/strict');
const { createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { computeWorldWeather, createWeatherDomain } = require('../src/engine');
const { createCreatureDomain, evaluateCompanionRail } = require('../src/creaturePool');
const { parseLoreEntries } = require('../src/loreScanner');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { buildVirtualGreenLightIndex, buildWorldMaterialsPrompt, w3RefKey } = require('../src/virtualGreenLight');
const { worldbook, worldbookHost, editPackedDossier } = require('./pack5in1_turn_fixture');

function fixture({ seed = 'v21-causal-5', rows = worldbook } = {}) {
  const vars = { astaria_weather_seed: seed, stat_data: { 世界: { 地点: '白石镇', 时间: '489年5月5日 12:00' } } };
  const messages = [{ role: 'user', message: '沿石路出发。' }];
  const commits = [];
  let reject = false;
  const host = {
    getLastMessageId: () => messages.length - 1,
    getChatMessages: () => messages,
    getVariables: opts => opts.type === 'chat' ? vars : {},
    ...worldbookHost(rows),
    insertOrAssignVariables(patch) {
      if (reject) throw new Error('host rejected commit');
      commits.push(patch);
      Object.assign(vars, patch);
    }
  };
  const values = new Map([['aw_prefs_v1', JSON.stringify({ other: 'preserved' })]]);
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {
    modCreature: { read: () => true, write() {} }
  });
  const chatVars = createChatVarVault(host);
  const domains = createDomainRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  for (const spec of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions), createMaterialDomain()]) domains.registerDomain(spec);
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry();
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = { creature: { entries: [] }, lastSnapshot: null, bridgeResult: { ok: false, reason: 'no_api' } };
  const runtime = createTurnRuntime({ h: chatVars.host, STATE, chatVars, domains, pools, injection, coordinator, prefsStore,
    readers: createHostReaders(chatVars.host), environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions, isActive: () => true });
  prefsStore.subscribe(() => runtime.publishApi(['prefs']));
  return { runtime, vars, messages, commits, storage, prefsStore, reject: value => { reject = value; } };
}

function capture(t, fallback = false) {
  const calls = [];
  t.mock.method(console, 'groupCollapsed', (...args) => calls.push(['group', ...args]));
  t.mock.method(console, 'groupEnd', () => calls.push(['end']));
  t.mock.method(console, 'info', (...args) => calls.push(['info', ...args]));
  if (fallback) {
    Object.defineProperty(console, 'groupCollapsed', { value: undefined, configurable: true, writable: true });
  }
  return calls;
}

function assertFrozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('default-off preference is normalized, persists with shared keys, and never logs a completed turn', async t => {
  const calls = capture(t);
  const { runtime, storage, messages } = fixture();
  const api = runtime.astariaApi;
  assert.equal(api.store.getPrefs().debugInjectionLog, false);
  messages.push({ role: 'assistant', message: '走到泉边。' });
  await runtime.syncLatest();
  assert.deepEqual(calls, []);
  assert.equal(api.debug.getLastTurnReport(), null);
  const topics = [];
  api.store.subscribe(['prefs'], change => topics.push(change));
  assert.equal((await api.store.patchPrefs({ debugInjectionLog: true })).debugInjectionLog, true);
  assert.deepEqual(JSON.parse(storage.getItem('aw_prefs_v1')), { other: 'preserved', debugInjectionLog: true });
  assert.equal(createSharedPrefsStore(createUiLayoutVault(storage), {}).get('debugInjectionLog'), true);
  assert.equal((await api.store.patchPrefs({ debugInjectionLog: 'true' })).debugInjectionLog, false);
  assert.deepEqual(topics, [['prefs'], ['prefs']]);
  assert.deepEqual(calls, []);
});

test('a committed turn audits actual phenomenon, companion, causal, wake and explicit deliveries', async t => {
  const calls = capture(t);
  // Keep the historical indent recovery case explicit: the published pack is clean.
  const rows = editPackedDossier('[DLC][材料][熔岩火岩]', body =>
    body.replace(/^  材料分类:/m, '    材料分类:'));
  const { runtime, vars, messages, commits } = fixture({ rows });
  const api = runtime.astariaApi;
  await runtime.syncLatest(false);
  await api.store.patchPrefs({ debugInjectionLog: true });
  const catalog = api.domains.getCatalog('material');
  const tell = catalog.all.find(row => row.name === '温银天泪');
  const ask = catalog.all.find(row => row.name === '日曜石');
  assert.equal(api.injection.queueNextTurnCue({ domain: 'material', entryId: tell.id }).ok, true);
  assert.equal(api.injection.queueNextTurnCue({ domain: 'material', entryId: ask.id, question: '有什么外观特征？' }).ok, true);
  messages[0].message = '路旁有沙之魔晶，还有温银天泪。';
  messages.push({ role: 'assistant', message: '沿着石路前行。 private-text-for-audit-test' });
  await runtime.syncLatest(true);
  const report = api.debug.getLastTurnReport();
  assert.deepEqual(report, api.store.getLastTurnDebugReport());
  assertFrozen(report);
  assert.equal(report.revision, 1);
  assert.equal(report.floor, 1);
  assert.ok(Number.isFinite(Date.parse(report.timestamp)));
  assert.equal(report.coord.place, '白石镇');
  assert.equal(report.coord.month, 5);
  assert.equal(report.coord.period, 'noon');
  assert.equal(typeof report.coord.season, 'string');
  assert.ok(report.coord.regionId && Array.isArray(report.coord.biomes));
  assert.equal(report.coord.occultEnabled, false);
  assert.equal(report.coord.wakeQuota.greenLightMaxTotal, 4);
  const row = (channel, name) => {
    const item = report.delivered.find(item => item.channel === channel && (!name || item.name === name));
    assert.ok(item, JSON.stringify({ delivered: report.delivered, pheno: report.poolDraws.find(draw => draw.domain === 'phenology') }));
    assert.ok(item.estimatedChars > 0 && item.estimatedTokens > 0);
    return item;
  };
  const pheno = row('random_pool', '清泉涌现');
  assert.match(pheno.reason, /随机池加权抽中.*weight=.*prob=/);
  assert.match(row('impact_guaranteed', '山泉活水').reason, /清泉涌现.*必现/);
  assert.match(row('manual_cue', '温银天泪').reason, /告诉正文/);
  assert.match(row('silent_ask', '日曜石').reason, /问正文/);
  assert.match(row('green_light', '沙之魔晶').reason, /第0楼命中「沙之魔晶」/);
  const companion = row('companion_rail');
  assert.match(companion.reason, /伴生/);
  row('climate_base');
  assert.ok(report.skipped.some(item => /codex_only/.test(item.reason)));
  assert.ok(report.skipped.some(item => /地区或时令/.test(item.reason)));
  assert.ok(report.greenLightHits.some(item => item.term === '沙之魔晶' && item.floor === 0 && item.status === 'delivered'));
  const lava = catalog.all.find(item => item.name === '熔岩火岩');
  assert.ok(lava);
  assert.match(lava.sourceUid, /::\d+$/);
  assert.ok(report.scanWarnings.some(item => item.code === 'W3_DOSSIER_INDENT_RECOVERED' &&
    item.name === lava.name && item.uid === lava.sourceUid && item.source === lava.sourceWorld &&
    item.firstIndent === 4 && item.adoptedIndent === 2));
  const patch = commits.findLast(patch => patch.astaria_weather_history);
  const texts = [patch.astaria_weather_inject.text, patch.astaria_creature_inject.text, patch.astaria_inject_material.text];
  assert.equal(report.totals.estimatedChars, texts.reduce((sum, text) => sum + text.length, 0));
  assert.equal(report.totals.estimatedTokens, texts.reduce((sum, text) => sum + estimateTextTokens(text), 0));
  assert.equal(report.totals.delivered, report.delivered.length);
  assert.equal(report.totals.poolCandidates, report.poolCandidates.length);
  assert.equal(report.totals.poolDraws, report.poolDraws.length);
  assert.ok(report.poolDraws.some(draw => draw.domain === 'weather' && draw.channel === 'local'));
  assert.ok(report.poolDraws.some(draw => draw.domain === 'weather' && draw.channel === 'macro' && draw.subRegionId));
  const phenoDraw = report.poolDraws.find(draw => draw.domain === 'phenology');
  const phenoCandidate = phenoDraw.candidates.find(item => item.name === '清泉涌现');
  assert.ok(phenoCandidate.picked && phenoDraw.roll < phenoCandidate.probability);
  assert.equal(phenoCandidate.weight, pheno.weight);
  assert.equal(phenoCandidate.probability, pheno.probability);
  assert.ok(report.poolCandidates.some(item => item.domain === 'companion' && item.name === companion.name && item.picked && item.weight > 0));
  assert.match(vars.astaria_inject_material.text, /山泉活水/);
  assert.deepEqual(api.debug.diag(), { enabled: true, lastTurn: { revision: 1, floor: 1, timestamp: report.timestamp, totals: report.totals } });
  assert.ok(!JSON.stringify(report).includes('private-text-for-audit-test'));
  assert.equal(report.totals.injectedPayloads, 3);
  for (const slot of report.injectedPayloads) {
    assert.equal(slot.text, patch[slot.varKey].text);
    assert.equal(slot.blocks.map(block => block.text).join(''), slot.text);
    assert.equal(slot.estimatedChars, slot.text.length);
    assert.equal(slot.estimatedTokens, estimateTextTokens(slot.text));
  }
  const blocks = report.injectedPayloads.flatMap(slot => slot.blocks);
  for (const [channel, name, pattern] of [
    ['random_pool', '清泉涌现', /清泉涌现/],
    ['companion_rail', companion.name, companion.name],
    ['impact_guaranteed', '山泉活水', /山泉活水/],
    ['green_light', '沙之魔晶', /沙之魔晶/],
    ['manual_cue', '温银天泪', /温银天泪/],
    ['silent_ask', '日曜石', /【玩家询问线索】仅依据上方条目回答，勿扩写未解锁内容。问题：有什么外观特征？/]
  ]) {
    const block = blocks.find(item => item.channel === channel && item.name === name);
    assert.ok(block, `${channel}: ${name}`);
    if (typeof pattern === 'string') assert.ok(block.text.includes(pattern), block.text);
    else assert.match(block.text, pattern);
  }
  assert.deepEqual(calls.filter(call => call[0] === 'info' && call[1] === '%s').map(call => call[2]), blocks.map(block => block.text));
  assert.match(calls[0][1], /^\[Astaria Debug\] 本轮注入审计 \| 白石镇·5月·(?:午|中午) \| 注入 \d+ 条/);
  assert.deepEqual(calls.filter(call => call[0] === 'info' && Array.isArray(call[2])).map(call => call[1]),
    ['[实际注入及触发原因]', '[虚拟蓝灯命中线索]', '[被拦截/跳过及原因]', '[随机池/伴生微池候选及结果]', '[逐次抽签与落选原因]', '[世界书解析告警]']);
  assert.equal(calls.at(-1)[0], 'end');
  await runtime.syncLatest();
  assert.equal(api.debug.getLastTurnReport().revision, 1);
  assert.equal(calls.filter(call => call[0] === 'group').length, 1);
  runtime.changeChat();
  assert.equal(api.debug.getLastTurnReport(), null);
});

test('pre-send publishes only after a real write, with console.info fallback and no polling duplicates', async t => {
  const calls = capture(t, true);
  const { runtime, reject } = fixture();
  const api = runtime.astariaApi;
  await api.store.patchPrefs({ debugInjectionLog: true });
  reject(true);
  await assert.rejects(runtime.syncLatest(false, { skipCodex: true, auditPreSend: true }), /host rejected commit/);
  assert.equal(api.debug.getLastTurnReport(), null);
  assert.deepEqual(calls, []);
  reject(false);
  const send = () => runtime.syncLatest(false, { skipCodex: true, auditPreSend: true });
  await send();
  assert.equal(api.debug.getLastTurnReport().floor, 0);
  await send();
  assert.equal(calls.filter(call => call[1]?.startsWith('[Astaria Debug]')).length, 1);
  assert.ok(calls.every(call => call[0] === 'info'));
});

test('weather audits real probability intervals without changing the snapshot', () => {
  const options = { seed: 'v21-causal-5', worldTime: '489年5月5日 12:00', worldLocation: '白石镇',
    loreCatalog: parseLoreEntries(worldbook) };
  const { auditDraws, ...snapshot } = computeWorldWeather({ ...options, auditInjection: true });
  assert.deepEqual(snapshot, computeWorldWeather(options));
  const populated = auditDraws.filter(draw => draw.candidates.length);
  assert.ok(populated.some(draw => draw.outcome === 'miss'));
  assert.ok(populated.some(draw => draw.outcome === 'picked'));
  assert.ok(populated.some(draw => draw.candidates.some(row => row.reason === '权重竞争落选')));
  for (const draw of populated) {
    assert.deepEqual(draw.picked, draw.candidates.filter(row => draw.roll >= row.start && draw.roll < row.end).map(row => row.id));
    for (const row of draw.candidates) assert.ok(Math.abs(row.probability - (row.end - row.start)) < 1e-12);
  }
});

test('companion draw separates gate miss, competition, no replacement and cap', () => {
  const entries = ['甲', '乙', '丙'].map(name => ({ codexId: name, name, admission: { channel: 'companion' }, rarityLabel: '常见' }));
  const snapshot = { seed: 'test', environment: { location: { regionId: 'augustium', subRegionId: 'trees_valencia' }, ecology: { gateMode: 'city' } } };
  const options = { entries, snapshot, turnIndex: 10, config: { companionMaxPerTurn: 2 }, roll: () => 0 };
  const { auditDraws, auditCandidates, ...result } = evaluateCompanionRail({ ...options, audit: true });
  assert.deepEqual(result, evaluateCompanionRail(options));
  const [first, second, cap] = auditDraws;
  assert.deepEqual(first.picked, ['甲']);
  assert.equal(first.candidates.find(row => row.name === '乙').reason, '权重竞争落选');
  assert.deepEqual(second.candidates.map(row => row.name), ['乙', '丙']);
  assert.deepEqual(second.picked, ['乙']);
  assert.equal(cap.outcome, 'cap');
  assert.match(auditCandidates.find(row => row.name === '丙').reason, /同轮.*名额上限/);
  const miss = evaluateCompanionRail({ ...options, roll: () => 1, audit: true });
  assert.equal(miss.auditDraws.length, 1);
  assert.ok(miss.auditCandidates.every(row => /随机抽签未中/.test(row.reason)));
});

test('wake audit records the exact cap, cooldown, occult and token gates with identical rendered output', () => {
  const entries = ['银花', '晨花', '夜花', '星花'].map((name, index) => ({ name, subkind: 'plant', domain: 'creature', id: String(index),
    category: '草本', appearance: '叶子带有晶莹露珠。', occultExclusive: name === '星花' }));
  const options = { index: buildVirtualGreenLightIndex(entries), estimateTokens: estimateTextTokens,
    wakeMessages: [{ role: 'user', floor: 3, text: '银花、晨花、夜花、星花' }], occultEnabled: false,
    cooldownKeys: [w3RefKey(entries[0])], cooldownRemaining: { [w3RefKey(entries[0])]: 1 } };
  const run = extra => {
    const normal = buildWorldMaterialsPrompt({ ...options, ...extra });
    const { audit, ...rendered } = buildWorldMaterialsPrompt({ ...options, ...extra, audit: true });
    assert.deepEqual(rendered, normal);
    return audit;
  };
  const capped = run({ quota: { capPlant: 1 } });
  assert.deepEqual(capped.delivered.map(row => row.name), ['晨花']);
  assert.ok(capped.skipped.some(row => row.name === '银花' && /剩余1轮/.test(row.reason)));
  assert.ok(capped.skipped.some(row => row.name === '夜花' && row.reason === '达到分域上限'));
  assert.ok(capped.skipped.some(row => row.name === '星花' && row.reason === '神秘学开关关闭'));
  assert.ok(run({ quota: { greenLightMaxTotal: 1 } }).skipped.some(row => row.reason === '达到总上限'));
  assert.ok(run({ passiveBudget: 0 }).skipped.some(row => row.reason === 'Token预算截断'));
});
