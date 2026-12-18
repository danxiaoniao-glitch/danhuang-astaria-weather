const test = require('node:test');
const assert = require('node:assert/strict');
const { computeWorldWeather, createWeatherDomain } = require('../src/engine');
const { buildPromptText } = require('../src/bridge');
const { createPhenologyDomain, createPhenologyExtensions, evaluatePhenology } = require('../src/phenology');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { expandWorldbookPackRows, parseLoreEntries } = require('../src/loreScanner');
const { compileXsmNaturalYaml } = require('../src/xsmYamlCompiler');
const { getEffectiveGeo } = require('../src/effectiveGeo');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createCreatureDomain } = require('../src/creaturePool');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const book = Object.values(require('../worldbooks/世界的世界书.json').entries);
const time = '489年5月5日 12:00';
const where = '风信子城';
const seed = 'banner-sync-gold-19';
const localName = '旅者的金风';
const treeName = '世界树盛放';
const treeTitle = `[DLC][现象][${treeName}]`;

function fixture(entries, text = '出发', { suppressWeather = false } = {}) {
  const vars = { astaria_weather_seed: seed };
  const statData = Object.freeze({ 世界: Object.freeze({ 时间: time, 地点: where }) });
  const chat = [{ role: 'user', message: text }, { role: 'assistant', message: '<gametxt>继续前行。</gametxt>' }];
  const host = { getLastMessageId: () => chat.length - 1, getChatMessages: () => chat,
    getVariables: opt => opt.type === 'message' ? { stat_data: statData } : vars,
    insertOrAssignVariables(patch) { assert.ok(!Object.hasOwn(patch, 'stat_data')); Object.assign(vars, patch); },
    getGlobalWorldbookNames: () => ['测试世界书'], getWorldbook: () => entries };
  const chatVars = createChatVarVault(host), domains = createDomainRegistry(), phenologyExtensions = createPhenologyExtensions();
  for (const domain of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions), createMaterialDomain()]) domains.registerDomain(domain);
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem() {} });
  const injection = createInjectionRegistry();
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: text => String(text || '').length });
  const delivery = suppressWeather ? { ...coordinator, projectPrompts(...args) {
    const rendered = coordinator.projectPrompts(...args);
    return { ...rendered, patch: { ...rendered.patch, astaria_weather_inject: { text: '' } } };
  } } : coordinator;
  const runtime = createTurnRuntime({ h: chatVars.host, STATE: { creature: { entries: [] }, bridgeResult: { ok: false } }, chatVars,
    domains, pools, injection, coordinator: delivery, readers: createHostReaders(chatVars.host), isActive: () => true,
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions,
    prefsStore: { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({}) } });
  return { vars, runtime, api: runtime.astariaApi };
}

function assertWeatherAlignment(snapshot, api, prompt) {
  const { currentRegion: region, currentSubRegion: sub, localSurprise } = snapshot;
  const detail = api.environment.getRegionDetailView(region.id, sub.id, snapshot);
  assert.deepEqual(snapshot.regions[region.id].base, region.base);
  assert.deepEqual(sub.base, region.base);
  assert.deepEqual(detail.base, region.base);
  assert.deepEqual(detail.subRegion.base, region.base);
  assert.deepEqual(detail.localSurprise, localSurprise);
  assert.deepEqual(detail.schedule.todayPeriods, sub.todayPeriods);
  assert.ok(Object.isFrozen(detail.subRegion.base));
  const current = detail.schedule.todayPeriods.find(x => x.isCurrent);
  assert.deepEqual([current.type, current.label, current.icon], [region.base.kind, region.base.label, region.base.icon]);
  for (const key of ['localSurpriseName', 'localSurpriseTier', 'overrideBy', 'overriddenFrom']) assert.equal(current[key], region.base[key]);
  assert.equal(prompt.split('</weather_current>')[0].split('\n').find(x => x.startsWith('天色:'))?.slice(3).split(/\(| \|/)[0], region.base.label);
  return detail;
}

test('B1/B2: only a drawn extreme phenomenon gets a banner, not an active continent-wide or high-salience row', () => {
  const phenomena = parsePhenomenaEntries(book);
  const tree = phenomena.find(row => row.name === treeName);
  const animal = phenomena.find(row => row.name === '小动物打架');
  assert.ok(tree && animal, 'the real phenomena pack contains both sampling controls');
  assert.equal(animal.rule.severity, 'trace');
  assert.equal(animal.scopeText, '全大陆');
  assert.equal(tree.rule.severity, 'extreme');
  const snapshot = computeWorldWeather({ worldTime: time, worldLocation: where });
  // Make both real cards eligible in the same controlled sampling frame; retain their authored severity and banner fields.
  const candidates = [animal, tree].map(row => ({ ...row, rule: { severity: row.rule.severity, weight: 1 }, v2GeoScope: null }));
  const evaluated = evaluatePhenology(snapshot, [], null, { all: candidates }, { pickRoll: 0 });
  assert.ok(evaluated.active.some(x => x.id === tree.id));
  assert.equal(evaluated.picked.id, animal.id);
  assert.deepEqual(evaluated.bannerItems, []);
  assert.ok(!buildPromptText(snapshot, { phenology: evaluated }).includes(tree.name));
  for (const severity of ['trace','light','moderate','severe',undefined,'extreme']) {
    const entry = { ...candidates[1], rule: { severity, weight: 1 }, salienceText: '极端', scopeText: severity === 'extreme' ? '街巷' : '全大陆' };
    const output = evaluatePhenology(snapshot, [], null, { all: [entry] }, { pickRoll: 0 });
    assert.equal(output.picked.id, entry.id);
    assert.equal(output.bannerItems.length, severity === 'extreme' ? 1 : 0);
    if (output.bannerItems.length) assert.ok(buildPromptText(snapshot, { phenology: output }).split('</weather_current>')[0].includes(entry.name));
  }
  assert.equal(snapshot.globalPhenomena.some(x => x.name === tree.name), false);
});

test('B2: only committed weather cue text authorizes a phenology banner; weather globals stay independent', async () => {
  // Keep this a controlled draw: use one packed card without the live tree's restrictive gates.
  const tree = { uid: 2, comment: '[DLC][总集][现象]', content: [
    `=== ${treeTitle} ===`, `${treeName}:`, '  现象分类: 良性', '  现象烈度: 极端剧烈',
    '  出现大区: 全大陆', '  稀有权重: 999999', '  安全度: [0, 100]', '  景象: 花尘入风。',
  ].join('\n') };
  const global = { uid: -1, comment: '[DLC][天气][测试全球天象]', content: '景象: 全天有光。\n<%# astaria-rules:v1\n{"tier":"mana","pool":{"channel":"global_fixed"},"effects":{"globalScope":"always"}}\n%>' };
  for (const suppressWeather of [false,true]) {
    const { api, runtime, vars } = fixture([tree, global], '出发', { suppressWeather });
    await runtime.syncLatest(true);
    const snapshot = api.store.getSnapshot();
    const state = api.domains.getEvaluatedState('phenology');
    assert.equal(state.picked?.name, treeName);
    assert.ok(snapshot.globalPhenomena.some(x => x.name === '测试全球天象'));
    assert.ok(!snapshot.globalPhenomena.some(x => x.name === state.picked.name));
    assert.equal(state.bannerItems.length, suppressWeather ? 0 : 1);
    const prompt = vars.astaria_weather_inject.text.split('</weather_current>')[0];
    assert.equal(prompt.includes(`【现象】『${treeName}』`), !suppressWeather);
    assert.equal(prompt.includes('全大陆共鸣: 测试全球天象'), !suppressWeather);
  }
});

test('B3/B4: a real local hit without an override is visible in the committed DTO and historical floor', async () => {
  const { vars, runtime, api } = fixture(book, `追寻${localName}`);
  await runtime.syncLatest(true);
  const snapshot = api.store.getSnapshot();
  const hit = snapshot.localSurprise;
  assert.equal(hit?.name, localName);
  assert.equal(hit.tier, 'grace');
  assert.equal(hit.overridesBase, false);
  assert.ok(hit.effects.slotPulses);
  assert.equal(snapshot.currentRegion.base.overrideBy, undefined);
  const prompt = vars.astaria_weather_inject.text;
  const detail = assertWeatherAlignment(snapshot, api, prompt);
  assert.ok(prompt.split('</weather_current>')[0].includes(`局部天象: ${localName}`));
  const candidate = detail.candidates.find(x => x.channel === 'local' && x.name === localName);
  assert.equal(candidate.picked, true);
  assert.equal(candidate.probPct, snapshot.currentRegion.candidates.find(x => x.name === localName).probPct);
  assert.equal(candidate.overridesBase, false);
  const other = snapshot.currentRegion.subRegions.find(x => x.id !== snapshot.currentSubRegion.id);
  const otherDetail = api.environment.getRegionDetailView(snapshot.currentRegion.id, other.id);
  assert.equal(otherDetail.localSurprise, null);
  assert.deepEqual(otherDetail.subRegion.base, other.base);
  assert.ok(!otherDetail.candidates.some(x => x.picked));
  const past = api.store.getFloorSnapshot(1);
  assert.deepEqual(past.localSurprise.effects, hit.effects);
  assert.deepEqual(assertWeatherAlignment(past, api, prompt).candidates.find(x => x.picked), candidate);
});

test('B3/B4: an overriding local hit updates only the current site and period; a miss stays aligned', async () => {
  const { api } = fixture([]);
  const raw = computeWorldWeather({ seed, worldTime: time, worldLocation: where });
  assertWeatherAlignment(raw, api, buildPromptText(raw));
  const entry = { name: '测试局部覆写', tier: 'grace', summary: '金光微动。', iconKey: 'grace', rule: {
    pool: { channel: 'local_rare' }, effects: { baseOverride: { kind: 'wind', label: '金风覆写', icon: 'wind' } }
  } };
  const catalog = { enabled: [entry], byName: { [entry.name]: entry }, enabledByTier: { grace: [entry] } };
  const hit = computeWorldWeather({ seed, worldTime: time, worldLocation: where, loreCatalog: catalog, chasedNames: [entry.name] });
  assert.equal(hit.localSurprise?.overridesBase, true);
  assert.equal(hit.currentRegion.base.overrideBy, entry.name);
  assert.equal(hit.currentRegion.base.overriddenFrom, raw.currentRegion.base.label);
  assertWeatherAlignment(hit, api, buildPromptText(hit));
  assert.deepEqual(hit.currentRegion.todayPeriods.filter(x => !x.isCurrent), raw.currentRegion.todayPeriods.filter(x => !x.isCurrent));
  assert.deepEqual(hit.currentRegion.subRegions.filter(x => !x.isHere).map(x => x.base), raw.currentRegion.subRegions.filter(x => !x.isHere).map(x => x.base));
  for (const [id, row] of Object.entries(hit.regions)) if (id !== hit.currentRegion.id) assert.deepEqual(row.base, raw.regions[id].base);
});

test('B5: historical UID 182 and the current packed card compile through IR with a three-level geo union', () => {
  const comment = `[DLC][天气][${localName}]`;
  // Minimal extract of the former loose UID 182; retain the wrapper, old field names and values.
  const old = { uid: 182, comment, content: [
    '旅人手记: “腿脚正发沉，身后却忽然托起一阵温暖轻快的风。”',
    `神恩天象-${localName}:`, '  天象层级: 神恩', '  气象图标: 神恩',
    '  出现大区: 奥古斯提姆帝国、索伦蒂斯',
    '  出现子区: 鎏金沃土地带、诺斯加德腹地、雾晶港湾与照雾台地、瓦伦蒂亚区域',
    `  出现城市/区域: ${where}`, '  出现地貌: 草原、农田、城镇、海岸', '  时令: 全年皆可',
    '  触发时段: 清晨、正午、黄昏', '  天色前提: 无雨雪 + 无风暴',
    '  三维约束:', '    寒暑: [36, 74]', '    水汽: [16, 58]', '    魔力: [42, 90]',
    '  景象: 晴朗或微阴的道路上无端吹起一阵柔和明亮的暖金色顺风。',
  ].join('\n') };
  const packed = expandWorldbookPackRows(book).find(row => row.comment === comment);
  assert.ok(packed?._isPackedBlock);
  const geo = getEffectiveGeo();
  for (const [row, source] of [[old, [old]], [packed, book]]) {
    const compiled = compileXsmNaturalYaml(row.content, 'weather', geo);
    assert.equal(compiled.split.hasNatural, true);
    assert.deepEqual(compiled.diagnostics, []);
    assert.deepEqual(compiled.patch.axes, { temp: [36,74], moist: [16,58], magic: [42,90] });
    assert.deepEqual(compiled.patch.time.periods, ['morning','noon','dusk']);
    assert.deepEqual(compiled.patch.sky.groups.map(group => group.map(x => [x.value, x.not])), [[['雨雪',true]],[['风暴',true]]]);
    assert.ok(compiled.patch.geo.dossierScope.wholeRegionIds.includes('augustium'));
    assert.ok(compiled.patch.geo.dossierScope.wholeRegionIds.includes('solentis'));
    assert.equal(compiled.patch.geo.dossierScope.subRegionIds.length, 4);
    assert.equal(compiled.patch.geo.dossierScope.places[0].term, where);
    assert.ok(compiled.ir.items.some(x => x.fieldPath === '三维约束.寒暑' && x.status === 'valid'));
    assert.doesNotMatch(compiled.split.narrativeBody, /三维约束|天色前提|出现大区/);
    assert.match(compiled.split.narrativeBody, /旅人手记[：:]|景象[：:]/);
    const runtime = parseLoreEntries(source).byName[localName];
    assert.deepEqual(runtime.v2GeoScope, compiled.patch.geo.dossierScope);
    assert.deepEqual(runtime.rule.axes, compiled.patch.axes);
    assert.deepEqual(runtime.rule.sky.groups, compiled.patch.sky.groups);
  }
  for (const prefix of ['自然','元素','星穹','魔力','神恩','尊位','灾厄','微观']) {
    for (const note of ['', '盐工手记：“海风。”\r\n']) {
      assert.equal(compileXsmNaturalYaml(`${note}${prefix}天象－测试：\r\n  三维约束：\r\n    寒暑: [1, 2]`, 'weather', geo).split.hasNatural, true);
    }
  }
});
