const test = require('node:test');
const assert = require('node:assert/strict');
const { W3_CUE_VAR, w3EntryRef, w3RefKey, w3NarrativeOnly, readNextTurnCues, queueNextTurnCue, prepareNextTurnCues, ackNextTurnCues, buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
const { W3_WAKE_QUOTA_KEY, createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain, computeCreaturePool } = require('../src/creaturePool');
const { BOOKS_INFO_RULE_TEXT, BOOKS_INFO_LOCKED_SECTION_TEXT, formatDisclosureFragmentLines, parseWorldAppearAndBooksInfoTags, plantRemoteKey } = require('../src/creatures');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { worldbook, worldbookHost, scanFixtureCatalog, editPackedDossier } = require('./pack5in1_turn_fixture');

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
  assert.match(output.text, /【玩家询问线索】仅依据上方条目回答，勿扩写未解锁内容。/);
  assert.match(output.text, /\[玩家指定引入线索\] 顺剧情自然引入，勿生硬罗列。/);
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

async function wakeRuntimeFixture({ seed = 'v21-wake', location = '迷雾村', rows = worldbook, native = false } = {}) {
  const vars = { astaria_weather_seed: seed, stat_data: { 世界: { 地点: location, 时间: '489年5月5日 12:00' }, 主角: { 背包: ['原有物品'] } } }; 
  const messages = [native ? { mes: '出发。', is_user: true, is_system: false } : { role: 'user', message: '出发。' }];
  const commits = [];
  let rejectCommit = false;
  const host = {
    ...worldbookHost(rows),
    ...(native ? { SillyTavern: { getContext: () => ({ chat: messages }) } } : {
      getLastMessageId: () => messages.length - 1,
      getChatMessages: () => messages
    }),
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
  await scanFixtureCatalog(host, domains);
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
  const { runtime, vars, messages, commits, reject } = await wakeRuntimeFixture();
  const api = runtime.astariaApi;
  const material = api.domains.getCatalog('material').all.find(row => row.name === '温银天泪');
  const plant = api.domains.getCatalog('material').plants.find(row => row.name === '亮闪闪幻菌');
  assert.ok(Object.isFrozen(api.environment.getBiomeLexicon()[0].terms));
  assert.ok(Object.isFrozen(await api.store.setWakeQuotaConfig({ companionMaxPerTurn: 0 })));
  const season = api.codex.getEntryPresentation({ domain: 'creature', subkind: 'plant', entryId: plant.id });
  assert.deepEqual(season.allowedMonths, [4, 5, 6, 7, 8]);
  assert.equal(season.admission.channel, 'plant_pool');
  assert.equal(season.probFrac, 0); // No evaluated wild pool before the first sync.
  assert.equal(api.codex.getEntryPresentation({ domain: 'material', entryId: material.id }).probFrac, null);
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

test('all real monster notes and companion channels survive the frozen disclosure DTO', async () => {
  const worldbook = require('./pack5in1_turn_fixture').readPack214();
  const { runtime } = await wakeRuntimeFixture({ rows: worldbook });
  const api = runtime.astariaApi;
  const { expandWorldbookPackRows } = require('../src/loreScanner');
  const authored = new Map(expandWorldbookPackRows(worldbook).flatMap(raw => {
    const name = /^\[DLC\]\[魔物\]\[([^\]]+)\]$/.exec(raw.comment)?.[1];
    if (!name) return [];
    const lines = raw.content.split(/\r?\n/);
    const shell = lines.findIndex(line => line === `${name}:` || line === `${name}：`);
    const noteStart = lines.findIndex(line => /^(?:[^\s:：]*手记|背后的故事)\s*[:：]/.test(line));
    assert.ok(noteStart >= 0 && shell > noteStart, name);
    const [, label, firstLine] = /^([^:：]+?)\s*[:：]\s*(.*)$/.exec(lines[noteStart]);
    const text = [firstLine, lines.slice(noteStart + 1, shell).join('\n').trimEnd()].filter(Boolean).join('\n').trim();
    assert.ok(text, name);
    return [[name, { label, text }]];
  }));
  assert.equal(authored.size, 43);
  const catalog = api.domains.getCatalog('creature');
  const rows = api.codex.getDisclosureIndex().rows.filter(row => row.kind === 'creature');
  assert.ok(Object.isFrozen(catalog.all));
  assert.equal(catalog.all.length, 43);
  assert.equal(rows.length, 43);
  assert.equal(new Set(rows.map(row => row.entry.name)).size, 43);
  const companions = new Set(['罐装小球','黑帽星杖猫','仙子小鼠','枕边小貘','吃字鱼','酒桶绒绒',
    '钟楼石像鬼','炼金坩锅·雾晶的模样','咬手手稿','书签蛾','雾羽角鸮']);
  for (const row of rows) {
    const { entry, presentation } = row;
    const expected = authored.get(entry.name);
    assert.ok(expected, entry.name);
    const companion = companions.has(entry.name);
    const fromCatalog = catalog.all.find(item => item.name === entry.name);
    for (const record of [entry, fromCatalog]) {
      assert.ok(Object.isFrozen(record) && Object.isFrozen(record.admission), entry.name);
      assert.equal(record.travelerNoteLabel, expected.label, entry.name);
      assert.equal(record.travelerNote, expected.text, entry.name);
      assert.equal(record.admission.channel, companion ? 'companion' : 'wild_encounter', entry.name);
    }
    assert.ok(Object.isFrozen(presentation));
    assert.equal(presentation.poolSource, companion ? 'companion' : 'wild', entry.name);
  }
});

test('a real monster nickname wakes its canonical dossier without a full-name mention', async () => {
  const { runtime, vars, messages } = await wakeRuntimeFixture();
  await runtime.astariaApi.store.setWakeQuotaConfig({ companionMaxPerTurn: 0, greenLightTokenBudget: 2000 });
  const creature = runtime.astariaApi.domains.getCatalog('creature').all.find(entry => entry.name === '滚沙馋甲兽');
  assert.ok(creature?.aliases.includes('馋甲兽'));
  messages.push({ role: 'user', message: '听说过馋甲兽吗？' });
  await runtime.syncLatest(false, { skipCodex: true });
  assert.match(vars.astaria_creature_inject.text, /滚沙馋甲兽（传闻局部认知/);
});

test('real monster and plant blue lights commit base knowledge, then replay precise books_info and floor rollback', async () => {
  const { runtime, vars, messages } = await wakeRuntimeFixture();
  const api = runtime.astariaApi;
  await api.store.setWakeQuotaConfig({ companionMaxPerTurn: 0, greenLightTokenBudget: 2000 });
  const creature = api.domains.getCatalog('creature').all.find(entry => entry.name === '深水河鳄');
  const plant = api.domains.getCatalog('material').plants.find(entry => entry.name === '亮闪闪幻菌');
  const id = creature.codexId;
  const creatureWakeKey = w3RefKey(w3EntryRef(creature, 'creature'));
  const creatureText = () => vars.astaria_creature_inject.text;
  const plantText = () => vars.astaria_inject_material.text;
  const latestWake = () => vars.astaria_weather_history.at(-1).domains.material.wake?.passiveKeys || [];
  const card = () => vars.astaria_creature_codex[id];
  const say = (role, message) => messages.push({ role, message });
  const sync = () => runtime.syncLatest(false);
  const parsePromptLockedTitles = prompt => {
    const colonRows = prompt.split('\n').filter(line => line.endsWith(`：${BOOKS_INFO_LOCKED_SECTION_TEXT}`)).map(line => line.split('：')[0]);
    const inlineRow = prompt.split('\n').map(line => line.trim()).find(line => line.startsWith('- 未解锁小标题（'));
    const inlineTitles = inlineRow ? inlineRow.slice(inlineRow.indexOf('）：') + 2).split(' / ').map(part => part.trim()).filter(Boolean) : [];
    return [...colonRows, ...inlineTitles];
  };
  const titles = entry => parsePromptLockedTitles(formatDisclosureFragmentLines(entry.fragments, [], item => item.text).join('\n'));

  say('assistant', '<analysis><gametxt>苍白寻狩虎</gametxt></analysis><gametxt>他提起亮闪闪幻菌。</gametxt>');
  assert.ok(!creature.aliases.includes('河鳄'), 'v2.1.2 no longer declares this nickname');
  say('user', '听说过深水河鳄吗？');
  await runtime.syncLatest(false, { skipCodex: true });
  assert.match(creatureText(), /深水河鳄（传闻局部认知/);
  assert.match(creatureText(), /解锁:名未\/貌未/);
  assert.doesNotMatch(creatureText(), /苍白寻狩虎|不出<books_info>/);
  assert.doesNotMatch(plantText(), /禁报<books_info>/);
  assert.equal(card(), undefined, 'pre-send does not commit discovery');
  const creatureOpenFragments = creature.fragments.filter(fragment => fragment.key !== 'occultProperty');
  const creatureTitles = parsePromptLockedTitles(creatureText());
  const plantTitles = parsePromptLockedTitles(plantText());
  assert.deepEqual(creatureTitles, titles({ fragments: creatureOpenFragments }));
  assert.deepEqual(plantTitles, titles(plant));
  assert.equal(creatureTitles.length, creatureOpenFragments.length);
  assert.equal(plantTitles.length, plant.fragments.length);
  assert.ok(creatureTitles.includes('外观特征'));
  assert.ok(plantTitles.includes('外观特征'));
  assert.match(plantText(), /解锁:名未\/貌未/);
  assert.match(plantText(), /公开传闻/);
  const disclosure = (entry, titles) => `<books_info>${entry.name}|${titles.join('|')}</books_info>`;
  assert.deepEqual(parseWorldAppearAndBooksInfoTags(disclosure(creature, creatureTitles), [creature]).booksInfo.map(row => row.key),
    creatureOpenFragments.map(fragment => fragment.key));
  assert.equal(`${creatureText()}\n${plantText()}`.split(BOOKS_INFO_RULE_TEXT).length - 1, 1);

  say('assistant', '先看看四周。');
  await sync();
  assert.deepEqual(card(), { msgId: 3, imageUnmasked: false });
  assert.ok(api.codex.getDomainCodex('creature').unlocked[id]);
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[id], false);
  assert.ok(!Object.hasOwn(api.codex.getDomainCodex('creature').fragmentLights[id].encounter, 'appearance'));
  assert.ok(api.codex.getDomainCodex('plant').unlocked[plant.id]);
  assert.ok(latestWake().includes(creatureWakeKey));
  assert.ok(latestWake().includes(w3RefKey(plant)));

  const some = ['外观特征', '能力（第2项）', '生态与习性'];
  say('assistant', `<analysis>${disclosure(creature, ['核心定义'])}</analysis><gametxt>${disclosure(creature, some)}${disclosure(plant, plantTitles)}</gametxt>`);
  await sync();
  assert.ok(!latestWake().includes(creatureWakeKey) && !latestWake().includes(w3RefKey(plant)), 'same cooldown for both domains');
  assert.equal(card().imageUnmasked, true);
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[id], true);
  assert.equal(api.codex.getDomainCodex('plant').sectionFloors[plant.id].appearance, 4);
  assert.deepEqual(api.codex.getDomainCodex('creature').fragmentLights[id].encounter, { appearance: 4, ability_1: 4, ecology: 4 });

  say('assistant', disclosure(creature, creatureTitles.filter(title => !some.includes(title))));
  await sync();
  const all = api.codex.getDomainCodex('creature').fragmentLights[id].encounter;
  assert.equal(Object.keys(all).length, creatureOpenFragments.length);
  assert.equal(all.appearance, 4);
  say('user', '复述深水河鳄和亮闪闪幻菌。');
  say('assistant', '继续。');
  await sync();
  assert.match(creatureText(), /深水河鳄（全量解析100%）/);
  assert.match(plantText(), /亮闪闪幻菌/);
  assert.ok(!creatureText().includes(BOOKS_INFO_RULE_TEXT) && !plantText().includes(BOOKS_INFO_RULE_TEXT));

  messages.splice(4);
  await runtime.syncLatest(false, { skipCodex: true });
  assert.deepEqual(card(), { msgId: 3, imageUnmasked: false });
  assert.deepEqual(api.codex.getDomainCodex('creature').fragmentLights[id].encounter, {});
  assert.ok(vars.astaria_domain_material_journal.every(row => row.op !== 'booksInfo'));
  messages.splice(3);
  await runtime.syncLatest(false, { skipCodex: true });
  assert.equal(card(), undefined);
  assert.equal(api.codex.getDomainCodex('creature').unlocked[id], undefined);
  assert.equal(api.codex.getDomainCodex('plant').unlocked[plant.id], undefined);
});

test('native context-only chat collects multiline disclosures and blue lights only from completed messages', async () => {
  const { runtime, readers, vars, messages } = await wakeRuntimeFixture({ native: true });
  const api = runtime.astariaApi;
  await api.store.setWakeQuotaConfig({ companionMaxPerTurn: 0, greenLightTokenBudget: 2000 });
  const creature = api.domains.getCatalog('creature').all.find(entry => entry.name === '深水河鳄');
  const plant = api.domains.getCatalog('material').plants.find(entry => entry.name === '暗影颠茄');
  const passivePlant = api.domains.getCatalog('material').plants.find(entry => entry.name === '亮闪闪幻菌');
  assert.ok(creature && plant && passivePlant);
  const disclosure = '<world_appear>\n深水河鳄\n</world_appear><world_appear>植物|颠茄</world_appear>' +
    '<books_info>\n魔物|深水河鳄|外观特征\n</books_info><books_info>\n植物|暗影颠茄|外观特征\n</books_info>' +
    '<books_info><b>怪物</b>|深水<b>河鳄</b>|生态与习性<br>颠茄|外观特征</books_info>';
  const role = { is_user: false, is_system: false };
  messages.push(Object.freeze({ ...role, mes: `${disclosure}<gametxt>『颠茄』亮闪闪幻菌。</gametxt>`, complete: false }));
  await runtime.syncLatest(false);
  assert.equal(readers.getLatestMessageId(), 1);
  assert.ok(!vars.astaria_weather_history.some(row => row.msgId === 1), 'an incomplete floor never enters formal history');
  assert.equal(api.codex.getDomainCodex('creature').unlocked[creature.codexId], undefined);
  assert.equal(api.codex.getDomainCodex('plant').unlocked[plant.id], undefined);
  assert.ok(!readers.readWakeWindow(2).some(row => row.floor === 1));

  messages.push(Object.freeze({ ...role, mes: disclosure, extra: Object.freeze({ is_streaming: true }) }));
  await runtime.syncLatest(false);
  assert.equal(api.codex.getDomainCodex('creature').unlocked[creature.codexId], undefined);
  assert.equal(api.codex.getDomainCodex('plant').unlocked[plant.id], undefined);
  assert.ok(readers.readWakeWindow(3).every(row => row.floor === 0));
  assert.ok(!vars.astaria_weather_history.some(row => row.msgId === 2), 'a streaming floor never enters formal history');

  const completed = Object.freeze({ ...role, mes: `${disclosure}<gametxt>亮闪闪幻菌。</gametxt>` });
  messages[2] = completed;
  await runtime.syncLatest(false);
  assert.deepEqual(Object.keys(completed).sort(), ['is_system', 'is_user', 'mes']);
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[creature.codexId], true);
  assert.deepEqual(api.codex.getDomainCodex('creature').fragmentLights[creature.codexId].encounter, { appearance: 2, ecology: 2 });
  assert.ok(vars.astaria_creature_journal.some(row => row.op === 'appear' && row.id === creature.codexId && row.floor === 2));
  assert.equal(api.codex.getDomainCodex('plant').sectionFloors[plant.id].appearance, 2);
  assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[plant.id], true);
  assert.ok(vars.astaria_domain_material_journal.some(row => row.op === 'worldAppear' && row.entryId === plant.id && row.floor === 2));

  messages.push(Object.freeze({ ...role, mes: '继续。' }));
  await runtime.syncLatest(false);
  assert.ok(vars.astaria_weather_history.at(-1).domains.material.wake.passiveKeys.includes(w3RefKey(passivePlant)));
  messages.splice(2);
  await runtime.syncLatest(false, { skipCodex: true });
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[creature.codexId], undefined);
  assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[plant.id], false);
});

test('runtime domains near inspection persists both journals and rolls back on swipe and truncation', async () => {
  const { runtime, vars, messages } = await wakeRuntimeFixture();
  const api = runtime.astariaApi;
  const creature = api.domains.getCatalog('creature').all.find(row => row.name === '深水河鳄');
  const plant = api.domains.getCatalog('material').plants.find(row => row.name === '暗影颠茄');
  assert.ok(creature && plant);
  assert.ok(plant.aliases.includes('颠茄'));
  assert.equal(typeof api.codex.triggerNearInspection, 'function');
  assert.equal(typeof runtime.operations.triggerNearInspection, 'function');
  messages.push({ role: 'assistant', message: '远处依稀有痕迹。' });
  await runtime.syncLatest(false);
  assert.equal(api.domains.triggerNearInspection(plant.name, 2), null);
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[creature.codexId], undefined);
  assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[plant.id], false);

  const inspectBoth = async () => {
    await api.domains.triggerNearInspection(creature.name, 1);
    await api.domains.triggerNearInspection('颠茄', 1);
    assert.equal(api.domains.getPendingNearInspections().length, 2);
    assert.ok(!(vars.astaria_creature_journal || []).some(event => event.op === 'near'));
    assert.ok(!(vars.astaria_domain_material_journal || []).some(event => event.op === 'near'));
  };
  const assertRollback = () => {
    assert.equal(api.codex.getDomainCodex('creature').unlocked[creature.codexId], undefined);
    assert.equal(api.codex.getDomainCodex('plant').unlocked[plant.id], undefined);
    assert.equal(api.codex.getDomainCodex('plant').sectionFloors[plant.id], undefined);
    assert.ok(!(vars.astaria_creature_journal || []).some(event => event.op === 'near'));
    assert.ok(!(vars.astaria_domain_material_journal || []).some(event => event.op === 'near'));
    assert.deepEqual(api.domains.getPendingNearInspections(), []);
  };
  await inspectBoth();
  await api.store.setWakeQuotaConfig({ capPlant: 0, greenLightTokenBudget: 200 });
  messages.push({ role: 'user', message: '继续。' });
  await runtime.syncLatest(false);
  assert.match(vars.astaria_inject_material.text, /植物近距观察[\s\S]*暗影颠茄/);
  assert.doesNotMatch(vars.astaria_inject_material.text, /外观特征：尚未解锁/);
  const creatures = api.codex.getDomainCodex('creature');
  const plants = api.codex.getDomainCodex('plant');
  assert.equal(creatures.imageUnmasked[creature.codexId], true);
  assert.equal(creatures.fragmentLights[creature.codexId].encounter.appearance, 2);
  assert.ok(plants.unlocked[plant.id]);
  assert.equal(plants.imageUnmasked[plant.id], true);
  assert.deepEqual(plants.sectionFloors[plant.id], { appearance: 2, growth: 2 });
  assert.deepEqual(api.domains.getPendingNearInspections(), []);
  assert.ok(vars.astaria_creature_journal.some(event => event.op === 'near' && event.floor === 2 && event.id === creature.codexId && event.imageUnmasked));
  assert.ok(vars.astaria_domain_material_journal.some(event => event.op === 'near' && event.floor === 2 && event.originFloor === 2 && event.entryId === plant.id && event.imageUnmasked));

  messages.splice(2);
  messages[1].message = '远处什么也没有。';
  runtime.invalidateCreatureFloor(1);
  await runtime.syncLatest(false, { skipCodex: true });
  assertRollback();
  await inspectBoth();
  messages.splice(1);
  await runtime.syncLatest(false, { skipCodex: true });
  assertRollback();
});

test('a real ordinary plant gets a dedicated far slot without a name mention, cannot double-deliver, and records only appearance', async () => {
  const { runtime, messages, vars } = await wakeRuntimeFixture({ seed: 'p1-land-5', location: '世界树地区' });
  const api = runtime.astariaApi;
  await api.store.setWakeQuotaConfig({ companionMaxPerTurn: 0, greenLightTokenBudget: 4000 });
  messages.push({ role: 'assistant', message: '只听见风声。' });
  await runtime.syncLatest(false);
  const farText = vars.astaria_inject_material.text;
  const name = farText.match(/^.*?\|([^|\n]+)\|[^|\n]+\|尚未解锁(?:\|解锁:[^\n]*)?$/m)?.[1];
  assert.ok(name, farText);
  assert.match(farText, /生态远景候选/);
  assert.match(farText, /解锁:名未\/貌未/);
  assert.match(name, /^远植-[a-z0-9]+$/);
  const plant = api.domains.getCatalog('material').plants.find(row => plantRemoteKey(row) === name);
  assert.ok(plant && !farText.includes(plant.name));
  assert.ok(api.codex.getDisclosureIndex().rows.find(row => row.entryId === plant.id).entry.aliases.includes(name));
  assert.equal(api.codex.getDomainCodex('plant').unlocked[plant.id], undefined);
  const resourceState = api.domains.getEvaluatedState('material');
  const poolRow = resourceState.plants.find(row => row.entryId === plant.id);
  const presentation = api.codex.getEntryPresentation({ domain: 'plant', entryId: plant.id });
  assert.ok(Object.isFrozen(resourceState.plantPoolSummary) && Object.isFrozen(poolRow) && Object.isFrozen(presentation));
  assert.equal(resourceState.plantPoolSummary.wildAppearChance, .34);
  assert.ok(poolRow.probability > 0);
  assert.equal(presentation.probFrac, poolRow.probability);
  assert.equal(presentation.poolShare, poolRow.poolShare);
  assert.equal(presentation.rarityLabelSource, plant.rarityLabelSource);
  assert.equal(presentation.displayName, '???');
  messages[0].message = `听说过${plant.name}吗？`;
  await runtime.syncLatest(false);
  assert.match(vars.astaria_inject_material.text, /生态远景候选/);
  assert.match(vars.astaria_inject_material.text, /解锁:名未\/貌未/);
  assert.ok(!vars.astaria_weather_history.at(-1).domains.material.wake.passiveKeys.includes(w3RefKey(w3EntryRef(plant, 'creature', 'plant'))));
  messages.push({ role: 'assistant', message: `<world_appear>${name}</world_appear>` });
  await runtime.syncLatest(false);
  assert.ok(vars.astaria_domain_material_journal.some(row => row.op === 'worldAppear' && row.entryId === plant.id));
  assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[plant.id], false);
});

test('disclosure lookup prefers exact entries and accepts multiple rows per tag', () => {
  const other = { name: '另一个条目', fragments: [{ key: 'appearance', label: '外观特征' }] };
  const prefixed = { ...other, name: '魔物|测试魔物' };
  const direct = { ...other, name: '魔物' };
  const parsed = parseWorldAppearAndBooksInfoTags(
    '<world_appear>魔物|测试魔物<br> 另一个条目 </world_appear>' +
    '<books_info>魔物|另一个条目|外观特征<br>异类 |\n 另一个条目 |\n 外观特征</books_info>',
    [other, prefixed, direct]);
  assert.deepEqual(parsed.worldAppear, [prefixed, other]);
  assert.deepEqual(parsed.booksInfo.map(row => row.entry), [direct, other]);
});

test('native top-context history keeps absolute floors without annotating source rows', () => {
  const chat = Object.freeze(Array.from({ length: 30 }, (_, index) => Object.freeze({ mes: `正文${index}`, is_user: false, is_system: false })));
  const readers = createHostReaders({ SillyTavern: { getContext() { throw new Error('local context unavailable'); } },
    top: { SillyTavern: { getContext: () => ({ chat }) } } });
  assert.equal(readers.getLatestMessageId(), 29);
  assert.deepEqual(readers.readWakeWindow(29, { greenLightScanFloors: 2 }).map(row => row.floor), [28, 27]);
  assert.equal(readers.readChatSlice(29)[0].message_id, 6);
  assert.equal(Object.hasOwn(chat[6], 'message_id'), false);
});

test('codex_only creature remains out of the random encounter pool', async () => {
  const rows = editPackedDossier('[DLC][魔物][深水河鳄]', body =>
    body.replace(/^(  生物分类:)/m, '  刷新模式: 仅图鉴\n$1'));
  const { runtime } = await wakeRuntimeFixture({ rows });
  const api = runtime.astariaApi;
  const creatures = api.domains.getCatalog('creature').all;
  const blocked = creatures.find(entry => entry.name === '深水河鳄');
  assert.equal(blocked.admission.reason, 'explicit_codex_only');
  assert.equal(blocked.admission.poolEligible, false);
  const poolSnapshot = { seed: 'codex-only-pool', poolGateMode: 'wild', location: { regionId: 'kemosh', siteName: '灼脊火山带' }, time: { totalSlots: 10 }, environment: { location: { regionId: 'kemosh', siteName: '灼脊火山带' }, ecology: { gateMode: 'wild' } } };
  const poolRows = computeCreaturePool([blocked], poolSnapshot, { enabled: true, msgId: 10, turnIndex: 10, history: [], unlocked: {}, poolModes: {}, mutedIds: [], unlockedMode: 'all' }).rows;
  assert.equal(poolRows[0].weight, 0);
  assert.match(poolRows[0].poolBlock, /仅图鉴/);

});

test('a 清泉涌现 pick cannot deliver an explicitly codex-only target', async () => {
  const rows = editPackedDossier('[DLC][材料][山泉活水]', body =>
    body.replace(/^(  材料分类:)/m, '  刷新模式: 仅图鉴\n$1'));
  const { runtime, messages, commits } = await wakeRuntimeFixture({ seed: 'v21-causal-5', location: '白石镇', rows });
  const api = runtime.astariaApi;
  const target = api.domains.getCatalog('material').all.find(row => row.name === '山泉活水');
  assert.ok(target);
  assert.equal(target.admission.reason, 'explicit_codex_only');
  messages.push({ role: 'assistant', message: '沿着石路前行。' });
  await runtime.syncLatest(false);
  assert.equal(api.domains.getEvaluatedState('phenology').picked?.name, '清泉涌现');
  const committed = commits.findLast(patch => patch.astaria_weather_history);
  assert.doesNotMatch(committed.astaria_inject_material.text, /山泉活水/);
  assert.deepEqual(committed.astaria_weather_history.at(-1).domains.material.wake.guaranteedKeys, []);
  assert.ok(!committed.astaria_domain_material_journal?.some(row => row.entryId === target.id));
});

test('a real 清泉涌现 pick stages one bounded causal card and journal entry together', async () => {
  const { runtime, vars, messages, commits } = await wakeRuntimeFixture({ seed: 'v21-causal-5', location: '白石镇' });
  const api = runtime.astariaApi;
  const target = api.domains.getCatalog('material').all.find(row => row.name === '山泉活水');
  assert.ok(target);
  assert.equal(target.admission.channel, 'impact_only');
  assert.equal(target.admission.reason, 'domain_on_demand');
  messages.push({ role: 'assistant', message: '沿着石路前行。' });
  await runtime.syncLatest(false);
  assert.equal(api.domains.getEvaluatedState('phenology').picked?.name, '清泉涌现');
  const committed = commits.findLast(patch => patch.astaria_weather_history);
  const text = committed.astaria_inject_material.text;
  assert.match(text, /^<world_materials>/);
  const lines = text.split('\n').filter(line => line.includes('【材料｜山泉活水】'));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /受「清泉涌现」影响.*仅环境风物，未采集不入包/);
  assert.ok(estimateTextTokens(lines[0]) > 0);
  assert.equal(committed.astaria_domain_material_journal[0].entryId, target.id);
  assert.deepEqual(committed.astaria_weather_history.at(-1).domains.material.wake.guaranteedKeys, [w3RefKey(target)]);
  assert.deepEqual(vars.stat_data.主角.背包, ['原有物品']);
  await runtime.syncLatest(false);
  assert.equal(vars.astaria_domain_material_journal.length, 1);
});

test('passive zero-lit wake plus manual_cue (告诉正文) and silent_ask (问正文) break the books_info deadlock without leaking secrets and roll back cleanly', async () => {
  const { runtime, vars, messages } = await wakeRuntimeFixture();
  const api = runtime.astariaApi;
  await api.store.setWakeQuotaConfig({ companionMaxPerTurn: 0, greenLightCooldownTurns: 0, greenLightTokenBudget: 2400 });
  const smallMonster = api.domains.getCatalog('creature').all.find(entry => entry.admission?.channel === 'companion' && entry.fragments?.length >= 4)
    || api.domains.getCatalog('creature').all.find(entry => entry.name === '深水河鳄');
  const targetPlant = api.domains.getCatalog('material').plants.find(entry => entry.name === '暗影颠茄');
  assert.ok(smallMonster && targetPlant);
  const monsterId = smallMonster.codexId;
  const hiddenDrop = smallMonster.fragments.find(f => f.group === 'drop');
  const hiddenAbility = smallMonster.fragments.find(f => f.group === 'ability');
  const hiddenPlantUsage = targetPlant.fragments.find(f => f.key === 'usage');

  // 1. Pure full-name mention -> zero-lit passive blue light has locked titles + BOOKS_INFO_RULE_TEXT, zero "不出<books_info>" and zero secret leakage
  messages.push({ role: 'assistant', message: '旅店外风声微凉。' });
  await runtime.syncLatest(false);
  messages.push({ role: 'user', message: `我听说附近有${smallMonster.name}，还打听了${targetPlant.name}。` });
  await runtime.syncLatest(false, { skipCodex: true });
  const passiveCreatureWire = vars.astaria_creature_inject.text;
  const passiveMaterialWire = vars.astaria_inject_material.text;
  assert.match(passiveCreatureWire, new RegExp(`\\[生灵：${smallMonster.name}（传闻局部认知）\\] 解锁:名未/貌未`));
  assert.match(passiveCreatureWire, /- 未解锁小标题（.*）：.*外观特征/);
  assert.match(passiveCreatureWire, /【图鉴解锁态】勿在正文\/<gametxt>\/面板预泄未验证项/);
  assert.doesNotMatch(passiveCreatureWire, /不出<books_info>/);
  assert.match(passiveMaterialWire, new RegExp(`【植物｜${targetPlant.name}】`));
  assert.match(passiveMaterialWire, /- 未解锁小标题（.*）：.*外观特征/);
  assert.doesNotMatch(passiveMaterialWire, /禁报<books_info>/);
  assert.equal((passiveCreatureWire + '\n' + passiveMaterialWire).split(BOOKS_INFO_RULE_TEXT).length - 1, 1, 'shared BOOKS_INFO_RULE_TEXT injected once across slots');
  if (hiddenDrop?.text) assert.ok(!passiveCreatureWire.includes(hiddenDrop.text), 'never leaks hidden drop prose');
  if (hiddenAbility?.text) assert.ok(!passiveCreatureWire.includes(hiddenAbility.text), 'never leaks hidden ability prose');
  if (hiddenPlantUsage?.text) {
    const firstUsageClause = hiddenPlantUsage.text.split(/[\n；。]/).map(s => s.trim()).find(s => s.length >= 6 && !s.includes(':'));
    if (firstUsageClause) assert.ok(!passiveMaterialWire.includes(firstUsageClause), 'never leaks hidden plant usage');
  }

  // Assistant replies with pure hearsay (no <books_info>) -> wake recorded (unlocked: true, imageUnmasked: false, 0 lit fragments)
  messages.push({ role: 'assistant', message: '酒保只是笑着摆手说自己也只听过名字。' });
  await runtime.syncLatest(false);
  assert.deepEqual(vars.astaria_creature_codex[monsterId], { msgId: 3, imageUnmasked: false });
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[monsterId], false);
  assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[targetPlant.id], false);

  // 2. Player clicks 「告诉正文」 (manual_cue, no question) on BOTH woken zero-lit monster and plant -> delivered (NOT dropped as 无有效正文描述!) with BOOKS_INFO_RULE_TEXT
  assert.equal(api.injection.queueNextTurnCue({ domain: 'creature', subkind: 'monster', entryId: monsterId }).ok, true);
  assert.equal(api.injection.queueNextTurnCue({ domain: 'creature', subkind: 'plant', entryId: targetPlant.id }).ok, true);
  messages.push({ role: 'user', message: '我蹲下来把草丛里探头的小家伙抱起来仔细看。' });
  await runtime.syncLatest(false, { skipCodex: true });
  const manualCueWire = vars.astaria_inject_material.text;
  assert.match(manualCueWire, new RegExp(`【魔物｜${smallMonster.name}】`));
  assert.match(manualCueWire, new RegExp(`【植物｜${targetPlant.name}】`));
  assert.match(manualCueWire, /- 未解锁小标题（.*）：.*外观特征/);
  assert.ok(manualCueWire.includes(BOOKS_INFO_RULE_TEXT), 'manual_cue injects BOOKS_INFO_RULE_TEXT when locked headings exist');
  assert.match(manualCueWire, /\[玩家指定引入线索\] 顺剧情自然引入，勿生硬罗列。/);
  assert.doesNotMatch(manualCueWire, /品级:未明｜分类:未明/);

  // Assistant witnesses appearance in-scene and emits <books_info> -> lights appearance and unmasks silhouette!
  const appTitle = smallMonster.fragments.find(f => f.key === 'appearance')?.label || '外观特征';
  messages.push({ role: 'assistant', message: `<gametxt>你抱起它看清了模样。<books_info>${smallMonster.name}|${appTitle}\n${targetPlant.name}|外观特征</books_info></gametxt>` });
  await runtime.syncLatest(false);
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[monsterId], true);
  assert.equal(api.codex.getDomainCodex('creature').fragmentLights[monsterId].encounter.appearance, 5);
  assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[targetPlant.id], true);
  assert.equal(api.codex.getDomainCodex('plant').sectionFloors[targetPlant.id].appearance, 5);

  // 3. Player clicks 「问正文」 (silent_ask) on partially-lit monster -> preserves public grade/category, emits lit appearance + remaining locked titles + unlock clause
  assert.equal(api.injection.queueNextTurnCue({
    domain: 'creature', subkind: 'monster', entryId: monsterId,
    question: `我轻轻挠了挠${smallMonster.name}，观察它的习性反应。`,
    directive: '仅当当前场景条件允许时自然披露。'
  }).ok, true);
  messages.push({ role: 'user', message: '继续观察怀里的小家伙。' });
  await runtime.syncLatest(false, { skipCodex: true });
  const silentAskWire = vars.astaria_inject_material.text;
  assert.match(silentAskWire, new RegExp(`【魔物｜${smallMonster.name}】.*解锁:名已/貌已`));
  assert.doesNotMatch(silentAskWire, /品级:未明｜分类:未明/);
  assert.match(silentAskWire, /【玩家询问线索】仅依据上方条目回答，勿扩写未解锁内容。若本轮在场亲眼验证了某未解锁小标题表现，应随文声明<books_info>解锁。/);
  assert.ok(silentAskWire.includes(BOOKS_INFO_RULE_TEXT));

  messages.push({ role: 'assistant', message: `<gametxt>它抖了抖身子展现出独特习性。<books_info>${smallMonster.name}|生态与习性</books_info></gametxt>` });
  await runtime.syncLatest(false);
  assert.equal(api.codex.getDomainCodex('creature').fragmentLights[monsterId].encounter.ecology, 7);

  // 4. Floor rollback (floor <= cutoff) cleanly reverts ecology, then appearance/unmask, then wake!
  messages.splice(6);
  await runtime.syncLatest(false, { skipCodex: true });
  assert.equal(api.codex.getDomainCodex('creature').fragmentLights[monsterId].encounter.ecology, undefined);
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[monsterId], true);

  messages.splice(4);
  await runtime.syncLatest(false, { skipCodex: true });
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[monsterId], false);
  assert.deepEqual(api.codex.getDomainCodex('creature').fragmentLights[monsterId].encounter, {});
  assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[targetPlant.id], false);
});

