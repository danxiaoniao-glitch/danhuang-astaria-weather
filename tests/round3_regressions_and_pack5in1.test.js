const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseLoreEntries, getLoreAuthorSource, expandWorldbookPackRows, loreScannerEvaluateEphemeris, scanActiveWorldbooks } = require('../src/loreScanner');
const { buildRegionSpecialPlan, buildLocalSurprisePlan, evaluateRegionCandidates, evaluateEntryRadar, extractChasedPhenomena, computeWorldWeather, matchEntryCondition } = require('../src/engine');
const { resolveLocation, REGIONS } = require('../src/regions');
const { buildPromptText, buildCompactSnapshot } = require('../src/bridge');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { evaluatePhenology, projectPhenology, createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createWeatherDomain } = require('../src/engine');
const { createTurnRuntime, createTurnCoordinator } = require('../src/turnCoordinator');
const { createChatVarVault } = require('../src/storageAdapter');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { extractStatInventoryItems, createHostReaders } = require('../src/hostResolver');
const { parseCreatureEntries } = require('../src/creatures');
const { createCreatureDomain } = require('../src/creaturePool');
const { replayCreatureJournal } = require('../src/creatureJournal');
const { parseW3ResourceEntries, createMaterialDomain } = require('../src/floraMaterialPool');
const { recordCodexFromSnapshot } = require('../src/memoStorage');
const { distillBrief } = require('../src/textFloat');
const { BUILT_IN_CHANGELOG_V155 } = require('../src/ui/map/mapChangelogModal');
const { createMapVeilAndFx } = require('../src/ui/map/mapVeilAndFx');
const { SCRIPT_VERSION, inspectWorldbookCompatibility } = require('../src/versioning');
const book = require('../worldbooks/世界的世界书.json');
const rows = Object.values(book.entries);
const time = '复兴纪元488年-4月-7日-星期一-17:30';
const axes = { effectiveTemp: 50, effectiveMoist: 50, effectiveMagic: 70 };
const clear = { kind: 'clear', icon: 'sun', label: '晴朗' };
const blocked = new Set('彩影之夜 火龙吐息之夜 弓与翼的霜辉 星环连闪 金丝垂星 夜之眼 天帷大彗 星钟归中 掩映双星之摆'.split(' '));

const makeWeather = (name, extra) => ({ comment: `[DLC][天气][${name}]`, content: `${name}:\n  天象层级: 大区\n  适用大区: 全大陆\n  ${extra}\n  景象: 测试天象。` });

class StageCFakeElement {
  constructor() { this.innerHTML = ''; this.style = {}; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

test('data-driven codex admission blocks every weather draw, projection, radar and chase', () => {
  const source = [...rows, ...['刷新模式', '入池策略', '调度模式'].map((field, i) => makeWeather(`标记条目${i}`, `${field}: 仅图鉴`))];
  const catalog = parseLoreEntries(source);
  const names = new Set([...blocked, '标记条目0', '标记条目1', '标记条目2']);
  for (const name of names) {
    const entry = catalog.byName[name];
    assert.equal(entry.admission.channel, 'codex_only', name);
    assert.equal(entry.admission.poolEligible, false, name);
    assert.equal(entry.rule.pool.randomEligible, false, name);
    assert.equal(entry.rule.pool.priorityStep, undefined, name);
    assert.doesNotMatch(entry.content, /(?:刷新模式|入池策略|调度模式)\s*[:：]/u);
    const radar = evaluateEntryRadar(entry, { currentRegion: { candidates: [{ name, probPct: 34 }] } });
    assert.equal(radar.probPct, null);
    assert.equal(radar.inCandidatePool, false);
  }
  assert.equal(catalog.byName.流星雨.admission.poolEligible, true);
  const original = expandWorldbookPackRows(rows).find(row => row.comment === '[DLC][天气][彩影之夜]');
  assert.ok(parseLoreEntries([{ ...original, content: original.content.replace(/^\s*刷新模式: 仅图鉴\n/mu, '') }]).all[0].rule.pool.priorityStep);
  assert.ok(extractChasedPhenomena([...names].map(name => `我想追逐${name}`), catalog).every(name => !names.has(name)));
  for (const region of REGIONS) for (const site of [null, ...region.subRegions]) {
    const location = { ...resolveLocation(site?.name ?? region.name), isOutdoor: true, sanctuary: false, region, regionId: region.id, subRegionId: site?.id };
    const dt = { totalSlots: 1, month: 7, periodId: 'night' }, cel = { meteorPeak: true };
    const macro = buildRegionSpecialPlan('round3', region, dt, clear, axes, cel, catalog, [], names, null, null, location);
    const local = buildLocalSurprisePlan('round3', location, dt, clear, axes, cel, catalog, names);
    const projected = evaluateRegionCandidates(region, dt, clear, axes, cel, catalog, [], location, names);
    assert.ok([...macro.candidates, ...local.candidates].every(candidate => !names.has(candidate.entry.name)));
    assert.ok(projected.every(candidate => !names.has(candidate.name)));
  }
});

test('Stage C: full text float, plain changelog, and astro fallback/banner render', () => {
  const catalog = parseLoreEntries(rows);
  for (const name of ['夜之眼', '霞光']) {
    const entry = catalog.byName[name];
    const brief = distillBrief(entry);
    assert.ok(brief.length > 56, `${name} brief must remain full length`);
    assert.doesNotMatch(brief, /…$/u, `${name} brief must not be ellipsis-truncated`);
    const longField = String(entry.fields.景象 || entry.fields.外观特征 || '').trim();
    assert.ok(brief.startsWith(longField.slice(0, 20)), `${name} brief must preserve the complete field start`);
    assert.ok(brief.length >= longField.length - 2, `${name} brief must not materially shorten the field`);
  }
  assert.ok(BUILT_IN_CHANGELOG_V155.includes(`## v${SCRIPT_VERSION} `), 'built-in changelog contains the current runtime version');
  assert.match(BUILT_IN_CHANGELOG_V155, /## v2\.1\.4 性能大跃迁、远景交互完善与全链路解耦加固/u);
  assert.match(BUILT_IN_CHANGELOG_V155, /\[object Object\]/u);
  assert.match(BUILT_IN_CHANGELOG_V155, /下轮近观预约/u);
  assert.match(BUILT_IN_CHANGELOG_V155, /## v2\.1\.3 体验与引擎修复/u);
  assert.match(BUILT_IN_CHANGELOG_V155, /2\.1\.0/u);
  assert.doesNotMatch(BUILT_IN_CHANGELOG_V155, /## v2\.0\.[23]/u);
  assert.doesNotMatch(BUILT_IN_CHANGELOG_V155, /^- /mu);
  assert.doesNotMatch(BUILT_IN_CHANGELOG_V155, /^•/mu);
  assert.doesNotMatch(BUILT_IN_CHANGELOG_V155, /\*\*/u);
  assert.doesNotMatch(BUILT_IN_CHANGELOG_V155, /`/u);

  const astroBar = new StageCFakeElement();
  const UI = {
    astroBar, snapshot: {
      awaitingWorldTime: false, globalPhenomena: [],
      celestial: { redMoon: {}, silverMoon: {}, blueMoon: {}, upcoming: [] },
      time: { era: '复兴纪元', year: 488, month: 4, day: 7, seasonLabel: '春', periodLabel: '夜晚' },
      phenology: { bannerItems: [] }
    }, modMapView: true, forecastMode: true, astroCollapsed: false, iconMode: 'text'
  };
  const map = createMapVeilAndFx({ UI, opts: {}, editingTarget: () => true });
  map.renderAstroBar();
  assert.match(astroBar.innerHTML, /data-aw-legacy-calendar="1"/u);
  assert.match(astroBar.innerHTML, /阿斯塔利亚星象历/u);

  UI.snapshot.phenology.bannerItems = [{ name: '世界树盛放', durationText: '5天', summary: '全境枝叶盛放。', icon: 'magic' }];
  map.renderAstroBar();
  assert.match(astroBar.innerHTML, /data-aw-pheno-jump="世界树盛放"/u);
  assert.match(astroBar.innerHTML, /持续：5天/u);
});

test('Fiona display names and large phenomenon banners retain their structured fields', () => {
  const row = { comment: '[俗名][阿斯塔利亚实时星历]', content: `<% /* 阿斯塔利亚全天体实时星历 */ %><阿斯塔利亚实时星历>\n【基准时刻】测试 | 观测地：白港 | 天幕：夜幕\n· 【银月】[银色]：可见\n· 【【赤月】】[红色]：可见\n</阿斯塔利亚实时星历>` };
  const eph = loreScannerEvaluateEphemeris([row], { 世界: { 时间: time } });
  assert.deepEqual(eph.items.map(item => item.name), ['银月', '赤月']);
  const [entry] = parsePhenomenaEntries([{ comment: '[DLC][现象][广度测试]', content: '现象分类: 良性\n现象烈度: 极端剧烈\n影响广度: 全大陆\n显著度: 极端\n持续时间: 3~7日\n安全度: [0, 100]\n景象: 全境有光。' }]);
  assert.equal(entry.durationText, '3~7日');
  assert.equal(entry.scopeText, '全大陆');
  assert.equal(entry.salienceText, '极端');
  const snapshot = computeWorldWeather({ worldLocation: '白港', worldTime: time });
  const phenology = evaluatePhenology(snapshot, [], null, { all: [entry] }, { pickRoll: 0 });
  assert.equal(phenology.picked.name, '广度测试');
  assert.deepEqual(phenology.bannerItems, [{ name: '广度测试', durationText: '3~7日', scopeText: '全大陆', salienceText: '极端', summary: '全境有光。', icon: 'magic' }]);
  const tree = parsePhenomenaEntries(rows).find(item => item.name === '世界树盛放');
  assert.equal(tree.durationText, '5天');
});

test('future special weather forecast matches the same deterministic slot after advancing', () => {
  const name = '未来同步测试天象', label = '未来覆写晴空';
  const entry = { name, tier: 'region', rule: { sky: { weatherCondition: 'any' }, pool: { channel: 'macro', priorityStep: { order: 1, baseOdds: 1 } }, effects: { baseOverride: { kind: 'clear', label, icon: 'sun' } } } };
  const loreCatalog = { enabled: [entry], byName: { [name]: entry }, enabledByTier: { region: [entry] } };
  const seed = 'future-special-alignment';
  const first = computeWorldWeather({ seed, worldLocation: '白港', worldTime: time, loreCatalog });
  const expected = first.currentSubRegion.forecastNext[0];
  assert.equal(expected.special?.name, name);
  assert.equal(expected.forecastMode, 'deterministic-known-inputs');
  assert.equal(expected.weather.label, label);
  const hourByPeriod = { morning: '08:00', noon: '13:00', dusk: '18:00', night: '22:00' };
  const futureTime = `${expected.time.year}年-${expected.time.month}月-${expected.time.day}日 ${hourByPeriod[expected.time.periodId]}`;
  const advanced = computeWorldWeather({ seed, worldLocation: '白港', worldTime: futureTime, loreCatalog });
  assert.equal(advanced.currentRegion.base.label, expected.weather.label);
  assert.equal(advanced.currentRegion.special?.name, expected.special?.name);
  assert.equal(advanced.environment.forecastNext?.[0]?.weather?.label, advanced.forecastNext?.[0]?.weather?.label);
  assert.equal(buildCompactSnapshot(first).environment.forecastNext[0].special.name, name);
});

test('ordinary macro and subregion override synchronize today forecast and weather_current', () => {
  const name = '同步测试天象', label = '同步晴微风';
  const entry = { name, tier: 'region', rule: { sky: { weatherCondition: 'any' }, pool: { channel: 'macro', priorityStep: { order: 1, baseOdds: 1 } }, effects: { baseOverride: { kind: 'clear', label, icon: 'sun' } } } };
  const loreCatalog = { enabled: [entry], byName: { [name]: entry }, enabledByTier: { region: [entry] } };
  const snapshot = computeWorldWeather({ seed: 'override-regression', worldLocation: '白港', worldTime: time, loreCatalog });
  for (const region of [snapshot.currentRegion, snapshot.currentSubRegion]) {
    assert.equal(region.special.name, name);
    const check = ({ type, label, icon }) => assert.deepEqual([type, label, icon], [region.base.kind, region.base.label, region.base.icon]);
    check(region.forecast[0]);
    assert.equal(region.forecast[0].dayLabel, label);
    check(region.todayPeriods.find(period => period.isCurrent));
    assert.ok(region.todayPeriods.some(period => !period.isCurrent && period.label !== label));
  }
  assert.match(buildPromptText(snapshot).match(/<weather_current>[\s\S]*?<\/weather_current>/u)[0], /天色:同步晴微风/u);
});

test('unabridged weather dossier and authored rain-to-clear hard gate', () => {
  const catalog = parseLoreEntries(rows);
  const eye = catalog.byName.夜之眼;
  assert.ok(eye.summary.length > 56);
  assert.doesNotMatch(eye.summary, /…$/u);
  assert.ok(eye.fields.景象.startsWith(eye.summary));
  const glow = catalog.byName.霞光;
  assert.equal(glow.rule.sky.requireJustCleared, true);
  const location = resolveLocation('白港');
  const dt = { month: 7, periodId: 'dusk', totalSlots: 1 };
  assert.equal(matchEntryCondition(glow, location.region, dt, { ...clear, justCleared: false }, axes, {}, location, false), false);
  assert.equal(matchEntryCondition(glow, location.region, dt, { ...clear, justCleared: true }, axes, {}, location, false), true);
});

test('read-only bag, exact aliases and custom brackets record discoveries without prose false positives', () => {
  const bag = { 虹冠羽: { 数量: 1 }, 颠茄: 2, 空: true, 无效药: { 数量: 0 }, '$__META_EXTENSIBLE__$': true };
  const stat = Object.freeze({ 主角: Object.freeze({ 背包: Object.freeze(bag) }) });
  assert.deepEqual(extractStatInventoryItems(stat), ['虹冠羽', '颠茄']);
  const readers = createHostReaders({ getLastMessageId: () => 9, getVariables: opt => opt.type === 'message' ? { stat_data: stat } : {}, insertOrAssignVariables() { assert.fail('inventory lookup must be read-only'); } });
  assert.deepEqual(readers.readStatData(9).inventoryItems, ['虹冠羽', '颠茄']);
  assert.deepEqual(extractStatInventoryItems({ 主角: { 物品: ['虹冠羽', { name: '颠茄', count: 1 }, { name: '坏道具', count: false }] } }), ['虹冠羽', '颠茄']);
  assert.deepEqual(extractStatInventoryItems({ 背包: '虹冠羽、颠茄, none' }), ['虹冠羽', '颠茄']);
  const resources = parseW3ResourceEntries([
    { uid: 1, comment: '[DLC][植物][暗影颠茄]', keysecondary: ['颠茄'], content: '植物分类: 魔法植物\n出现大区: 全大陆\n外观特征: 紫色植株。' },
    { uid: 2, comment: '[DLC][材料][虹冠羽]', content: '材料分类: 生物材料\n出现大区: 全大陆\n外观特征: 七色尾羽。' },
    { uid: 3, comment: '[DLC][植物][夜光蕈]', content: '植物分类: 菌类\n出现大区: 全大陆\n俗称: 发光蕈\n外观特征: 夜间发光。' },
    { uid: 4, comment: '[DLC][材料][泛说材料]', content: '材料分类: 藏品\n出现大区: 全大陆\n外观特征: 未获取。' }
  ]);
  const turnCtx = { msgId: 9, slot: 123, siteKey: 'test', statData: { inventoryItems: extractStatInventoryItems(stat) }, prefs: { weatherBracket: '【】' }, chat: [{ role: 'assistant', message: '泛说材料不能点亮。捡到【发光蕈】。' }] };
  const material = createMaterialDomain();
  const events = material.collectTurnEvents({ catalog: resources, result: {}, turnCtx, journalState: {}, commitDelivery: false });
  const names = events.map(event => resources.all.find(item => [item.id, item.entryId, item.w3Id].includes(event.entryId))?.name).sort();
  assert.deepEqual(names, ['夜光蕈', '暗影颠茄', '虹冠羽'].sort());
  assert.ok(events.every(event => event.originFloor === 9));
  const monsters = parseCreatureEntries([{ uid: 5, comment: '[DLC][魔物][虹冠圣鸟]', content: '虹冠圣鸟:\n  生物分类: 自然魔物-鸟\n  别名: 七彩巨鸟\n  核心定义: 神鸟。\n  生命层级: 第三层级\n  材料价值:\n    虹冠羽: 七彩尾羽。\n  外形: 七彩。' }]);
  const creatureTurn = createCreatureDomain().evaluate({ snapshot: computeWorldWeather({ worldLocation: '白港', worldTime: time }), catalog: { all: monsters }, history: [], poolPolicy: { enabled: true, modes: {}, mutedIds: [], global: {} }, journalEvents: [], turnCtx: { ...turnCtx, allowCollect: true, chat: [{ role: 'assistant', message: '<gametxt>看见【七彩巨鸟】。</gametxt>' }] } });
  assert.deepEqual(creatureTurn.events.filter(event => event.op === 'meet' || event.key === 'drop_0').map(({ op, key, floor }) => [op, key, floor]), [['meet', undefined, 9], ['on', 'drop_0', 9]]);
  assert.equal(replayCreatureJournal(creatureTurn.events.filter(event => event.floor < 9), monsters).unlocked[monsters[0].codexId], undefined);
  let vars = {};
  const host = { getVariables: () => vars, insertOrAssignVariables: patch => { vars = { ...vars, ...patch }; } };
  const weather = parseLoreEntries([makeWeather('正名天象', '别名: 天气别称'), makeWeather('默认打框', '调度模式: 仅图鉴')]);
  const cats = parsePhenomenaEntries(rows).find(item => item.name === '猫咪的午夜会');
  recordCodexFromSnapshot(host, { time: { year: 488, month: 4, day: 7, totalSlots: 123 }, currentRegion: { shortName: '白港' } }, { msgId: 9, weatherBracket: '【】', loreCatalog: weather, deliveredEntries: [cats], pureChassisMode: false, autoMintMemo: false, aiTexts: ['【天气别称】与『默认打框』。'] });
  for (const name of ['正名天象', '默认打框', cats.name]) assert.deepEqual(vars.astaria_weather_codex.unlocked[name].storyFloors, [9]);
});

test('runtime commits picked phenomenon, banner and held material and rewinds on deletion', async () => {
  const entries = [
    { uid: 1, comment: '[DLC][现象][广度测试]', content: '现象分类: 良性\n现象烈度: 极端剧烈\n影响广度: 全大陆\n显著度: 极端\n持续时间: 3~7日\n安全度: [0, 100]\n稀有权重: 999999\n景象: 全境有光。' },
    { uid: 2, comment: '[DLC][材料][虹冠羽]', content: '材料分类: 生物材料\n出现大区: 全大陆\n外观特征: 七色尾羽。' }
  ];
  const chat = [{ role: 'user', message: '出发' }, { role: 'assistant', message: '<gametxt>继续前行。</gametxt>' }];
  const vars = { astaria_weather_seed: 'round3-runtime-verification' };
  const host = { getLastMessageId: () => chat.length - 1, getChatMessages: () => chat,
    getVariables: opts => opts.type === 'message' ? { stat_data: { 世界: { 时间: time, 地点: '白港' }, ...(chat.length === 2 ? { 主角: { 背包: { 虹冠羽: { 数量: 1 } } } } : {}) } } : vars,
    insertOrAssignVariables(patch) { assert.ok(!Object.hasOwn(patch, 'stat_data')); Object.assign(vars, patch); },
    getGlobalWorldbookNames: () => ['测试世界书'], getWorldbook: () => entries };
  const chatVars = createChatVarVault(host), domains = createDomainRegistry(), phenologyExtensions = createPhenologyExtensions();
  for (const domain of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions), createMaterialDomain()]) domains.registerDomain(domain);
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem() {} });
  const injection = createInjectionRegistry();
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: text => String(text || '').length });
  const runtime = createTurnRuntime({ h: chatVars.host, STATE: { creature: { entries: [] }, bridgeResult: { ok: false } }, chatVars,
    domains, pools, injection, coordinator, readers: createHostReaders(chatVars.host), isActive: () => true,
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions,
    prefsStore: { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({}) } });
  const snapshot = await runtime.syncLatest(true);
  assert.match(vars.astaria_weather_inject.text, /广度测试/u);
  assert.equal(runtime.astariaApi.domains.getEvaluatedState('phenology').bannerItems.find(item => item.name === '广度测试').durationText, '3~7日');
  assert.ok(!snapshot.globalPhenomena.some(item => item.name === '广度测试'));
  assert.match(vars.astaria_weather_inject.text.split('</weather_current>')[0], /【现象】『广度测试』/u);
  assert.deepEqual(vars.astaria_weather_codex.unlocked.广度测试.storyFloors, [1]);
  const material = domains.getCatalog('material').all[0];
  const presentation = () => runtime.astariaApi.codex.getEntryPresentation({ domain: 'material', entryId: material.id });
  assert.equal(presentation().isRevealed, true);
  chat.pop();
  runtime.invalidateCreatureFloor(1);
  await runtime.syncLatest(true, { skipCodex: true });
  assert.equal(presentation().isRevealed, false);
});

test('hand-written volumes support CRLF, local metadata, disable, and cache invalidation on same-length edits', async () => {
  const contents = [
    '# 编者注', '=== [DLC][天气][手写风物] ===', '编号: 041', '俗称: 两字／别称', '手写风物:', '  天象层级: 大区', '  调度模式: 仅图鉴', '  景象: 雨雾。',
    '=== [DLC][天气][停用风物] ===', '编号: 042', '状态: 关闭', '停用风物:', '  天象层级: 大区', '  景象: 暂停。'
  ].join('\r\n');
  let row = { uid: 23, comment: '[DLC][总集]天象·第2卷', content: contents };
  const originals = expandWorldbookPackRows([row]);
  assert.deepEqual(originals.map(x => [x.uid, x._packOriginalUid, x.disable]), [['23::0', 41, false], ['23::1', 42, true]]);
  assert.deepEqual(originals[0].keysecondary, ['两字', '别称']);
  assert.equal(contents.slice(originals[0]._packBlockStart, originals[0]._packBlockEnd).split('\r\n')[0], '=== [DLC][天气][手写风物] ===');
  assert.equal(contents.slice(originals[0]._packHeaderEnd, originals[0]._packBodyEnd).startsWith('编号: 041\r\n'), true);
  assert.deepEqual(expandWorldbookPackRows([{ ...row, disable: true }]), []);
  const host = { getChatWorldbookName: () => '手写卷', getWorldbook: () => [row] }, cache = {};
  const first = await scanActiveWorldbooks(host, { cache });
  assert.strictEqual(await scanActiveWorldbooks(host, { cache }), first);
  row = { ...row, content: row.content.replace('雨雾', '霜雪') };
  const changed = await scanActiveWorldbooks(host, { cache });
  assert.notStrictEqual(changed, first);
  assert.equal(changed.byName.手写风物.summary, '霜雪');
  assert.equal(changed.byName.停用风物.disabled, true);
});

test('workshop namesakes retain separate plant and material identities, source titles and images', () => {
  const rows = ['植物', '材料'].map((kind, i) => ({
    uid: 23 + i, comment: `[WS] [工坊] [DLC][${kind}][测试株] v1.0`,
    content: `背后的故事: ${kind}手记\n测试株:\n  ${kind}分类: 测试\n  出现大区: 悲鸣沼泽\n  图鉴配图: https://example.org/${i}.webp\n  特性与用途: ${kind}用途`
  }));
  const before = structuredClone(rows);
  const { plants, materials } = parseW3ResourceEntries(rows);
  assert.equal(plants.length, 1);
  assert.equal(materials.length, 1);
  assert.notEqual(plants[0].sourceKey, materials[0].sourceKey);
  for (const [i, entry] of [plants[0], materials[0]].entries()) {
    const source = getLoreAuthorSource(entry);
    assert.equal(entry.name, '测试株');
    assert.equal(entry.imageUrl, `https://example.org/${i}.webp`);
    assert.equal(source.uid, before[i].uid);
    assert.equal(source.comment, before[i].comment);
    assert.equal(source.content, before[i].content);
  }
  assert.deepEqual(rows, before);
});

const stageBPackPath = process.env.AW_REAL_PACK || 'F:/hermescache/hermes-workspace/data/received_files/[DLC][拓展][世界] v2.0.0 -总集.json';
test('Stage B: latest real pack preserves all 247 child blocks and passes compatibility', { skip: !fs.existsSync(stageBPackPath) && 'real pack unavailable' }, async () => {
  const pack = JSON.parse(fs.readFileSync(stageBPackPath, 'utf8'));
  const input = Object.values(pack.entries);
  const expanded = expandWorldbookPackRows(input);
  const expected = { 天象: 93, 现象: 64, 生物: 16, 植物: 23, 材料: 51 };
  const containers = input.filter(row => /\[DLC\]\[总集\]/u.test(row.comment));
  assert.equal(containers.length, 5);
  for (const container of containers) {
    const kind = container.comment.match(/\[([^\]]+)\]$/u)[1];
    const headers = [...container.content.matchAll(/^=== (\[DLC\][^\r\n]+?) ===\s*$/gmu)].map(match => match[1]);
    const children = expanded.filter(row => row._isPackedBlock && row._packContainerUid === container.uid);
    assert.equal(headers.length, expected[kind], kind);
    assert.deepEqual(children.map(child => child.comment), headers, kind);
    assert.equal(new Set(children.map(child => child.uid)).size, headers.length, kind);
    assert.ok(children.every(child => child.content.trim()), kind);
  }
  assert.equal(expanded.length, 250);
  const weather = await scanActiveWorldbooks({ getGlobalWorldbookNames: () => ['真实总集'], getWorldbook: () => input });
  assert.equal(weather.all.length, 92); // the weather volume includes one explanatory meta article
  assert.equal(parsePhenomenaEntries(expanded).length, 64);
  assert.equal(parseCreatureEntries(expanded).length, 16);
  const resources = parseW3ResourceEntries(expanded);
  assert.deepEqual([resources.plants.length, resources.materials.length], [23, 51]);
  for (const report of [inspectWorldbookCompatibility(input), inspectWorldbookCompatibility(expanded), weather.worldbookMeta]) {
    assert.equal(report.status, 'matched');
    assert.deepEqual(report.anomalies, []);
  }
});

test('Stage B: flat dossiers and W3 sections supersede legacy weather scope, periods, tier and month overrides', () => {
  const parse = (name, content) => parseLoreEntries([{ comment: `[DLC][天气][${name}]`, content }]).all[0];
  const plain = parse('蚀日', '蚀日:\n  天象层级: 大区\n  适用大区: 诺斯加德\n  适用月份: 6月\n  触发时段: 白昼\n  刷新模式: 仅图鉴\n  景象: 测试。');
  assert.equal(plain.tier, 'region');
  assert.equal(plain.rule.geo.allowedRegions, undefined);
  assert.deepEqual(plain.regionIds, ['nosgard']);
  assert.deepEqual(plain.months, [6]);
  assert.deepEqual(plain.periods, ['morning', 'noon', 'dusk']);
  assert.equal(plain.admission.poolEligible, false);
  const sun = parse('幻日与日晕', '幻日与日晕:\n  触发时段: 全天\n  景象: 测试。');
  assert.equal(sun.rule.time.allowedPeriods, undefined);
  assert.ok(!sun.periods?.length);
  const aurora = parse('极光爆发', '天象层级: 大区\n环境条件:\n  适用大区: 伯伦斯法环与雾晶港\n  适用月份: 7月\n  触发时段: 夜晚\n景象: 测试。');
  assert.deepEqual(aurora.months, [7]);
  assert.equal(aurora.rule.time.regionMonthOverrides, undefined);
  assert.deepEqual(aurora.periods, ['night']);
  const berth = REGIONS.find(r => r.id === 'bernes_fog');
  const site = { ...resolveLocation(berth.name), isOutdoor: true };
  const cold = { ...axes, effectiveTemp: 20 };
  assert.equal(matchEntryCondition(aurora, berth, { month:7, periodId:'night' }, clear, cold, {}, site, false), true);
  assert.equal(matchEntryCondition(aurora, berth, { month:10, periodId:'night' }, clear, cold, {}, site, false), false);
});

test('Stage B: ephemeris flags alone never unlock codex; actual occurrence and exact narrative still do', () => {
  const vars = {};
  const host = { getVariables: () => vars, insertOrAssignVariables: patch => Object.assign(vars, patch) };
  const watched = ['天帷大彗', '星钟归中', '魔力涨潮', '魔力落潮', '流星雨'];
  const loreCatalog = parseLoreEntries(watched.map(name => makeWeather(name, '观察手记: 测试。')));
  const snapshot = { time: { year:488, month:4, day:7, periodId:'night' }, currentRegion:{ shortName:'白港', base:clear },
    celestial: { comet:{ visible:true }, clockStar:{ conjunction:true }, cometPeak:true, cometDaylight:true, skyClockWindow:true,
      meteorPeak:true, blueMoon:{ manaTide:true, manaEbb:true } } };
  const opts = { msgId:5, loreCatalog, pureChassisMode:false, autoMintMemo:false, weatherBracket:'<< >>' };
  recordCodexFromSnapshot(host, snapshot, opts);
  for (const name of watched) assert.equal(vars.astaria_weather_codex?.unlocked[name], undefined, name);
  recordCodexFromSnapshot(host, { ...snapshot, localSpecial:{ name:'星钟归中' }, phenology:{ picked:{ name:'独立现象' } },
    globalPhenomena:[{ name:'魔力涨潮' }] }, { ...opts, msgId:6, aiTexts:['<gametxt><<天帷大彗>></gametxt>'] });
  for (const name of ['星钟归中', '独立现象', '魔力涨潮', '天帷大彗']) assert.deepEqual(vars.astaria_weather_codex.unlocked[name].storyFloors, [6], name);
  assert.equal(vars.astaria_weather_codex.unlocked.流星雨, undefined);
});

test('Stage B: active book text overrides sanctuary and climate/compound prompts without changing the shelter gate', async () => {
  const configs = [
    { comment:'[DLC][配置][结界与庇护]', content:'话术:\n  天气提示: 城内实测：{desc}\n结界:\n  雾晶学院结界:\n    结界说明: 世界书庇护说明' },
    { comment:'[DLC][配置][物候景象词典]', content:'气候族:\n  temperate_open:\n    heat:\n      蓄势: 世界书热兆\n      盈极: 世界书烈兆\n复合:\n  heat+drought: 世界书复合兆\n平稳: 世界书平缓兆' },
  ];
  const host = { getGlobalWorldbookNames: () => ['配置'], getWorldbook: () => [...configs, makeWeather('测试', '景象: 测试。')] };
  const catalog = await scanActiveWorldbooks(host);
  const location = resolveLocation('雾晶学院', { sanctuaryConfig:catalog.environmentText.sanctuary });
  assert.equal(location.sanctuary.desc, '世界书庇护说明');
  const snapshot = computeWorldWeather({ worldTime:time, worldLocation:'雾晶学院', location, loreCatalog:catalog });
  assert.match(buildPromptText(snapshot), /城内实测：世界书庇护说明/u);
  const site = { climateFamily:'temperate_open', location:{} };
  const text = catalog.environmentText.phenology;
  const slots = { heat:{ id:'heat',value:68 }, drought:{ id:'drought',value:60 } };
  assert.equal(projectPhenology(site, slots, text).cue, '世界书热兆；世界书复合兆');
  assert.equal(projectPhenology(site, { heat:{ id:'heat', value:85 } }, text).cue, '世界书烈兆');
  assert.equal(projectPhenology(site, {}, text).cue, '世界书平缓兆');
  configs[0].disable = true;
  const next = await scanActiveWorldbooks(host);
  assert.notEqual(resolveLocation('雾晶学院', { sanctuaryConfig:next.environmentText.sanctuary }).sanctuary.desc, '世界书庇护说明');
});

const converterPath = process.env.AW_PACK_CONVERTER || path.resolve(__dirname, '..', '..', 'sideria_bridge_full_pack', 'received_files', '1796604394547_阿斯塔利亚 · 世界书5合1互转工具.html');
test('official HTML converter: five domain DTOs, compatibility and byte-bounded block expansion', { skip: !fs.existsSync(converterPath) && 'HTML converter unavailable; set AW_PACK_CONVERTER' }, async () => {
  const html = fs.readFileSync(converterPath, 'utf8');
  const core = html.match(/<script id="worldbook-core">([\s\S]*?)<\/script>/u)[1];
  const tool = vm.runInNewContext(`${core}\ncreateWorldbookTools()`);
  const unpacked = tool.unpack(book).book;
  const flatRows = Object.values(unpacked.entries);
  const packed = JSON.parse(JSON.stringify(tool.pack(unpacked).book));
  const packedRows = Object.values(packed.entries);
  const virtual = expandWorldbookPackRows(packedRows);
  assert.deepEqual(virtual.map(item => [item.comment, item.content]), flatRows.map(item => [item.comment, item.content]));
  const select = ({ name, sourceKey, aliases, rule, summary, admission }) => ({ name, sourceKey, aliases, rule, summary, admission });
  const nativePacked = expandWorldbookPackRows(rows);
  for (const parse of [r => parseLoreEntries(r).all, parseCreatureEntries, parsePhenomenaEntries, r => parseW3ResourceEntries(r).plants, r => parseW3ResourceEntries(r).materials]) {
    const original = parse(flatRows);
    assert.ok(original.length > 0);
    const converted = parse(packedRows).map(select);
    const native = parse(rows).map(select);
    assert.equal(new Set(converted.map(entry => entry.sourceKey)).size, original.length);
    assert.deepEqual(converted, native);
    // The official converter deliberately reallocates UID on unpack; absent a preserved
    // source UID both packed forms key by title. Compare flat DTOs on the packed identity.
    const titleByUid = new Map(flatRows.map(row => [row.uid, row.comment]));
    const packedTitles = new Set(nativePacked.filter(row => row._isPackedBlock).map(row => row.comment));
    assert.deepEqual(converted, original.map(select).map(entry => {
      const [world, uid] = JSON.parse(entry.sourceKey);
      const title = titleByUid.get(uid);
      return packedTitles.has(title) ? { ...entry, sourceKey: JSON.stringify([world, title]) } : entry;
    }));
  }
  assert.deepEqual(inspectWorldbookCompatibility(packedRows), inspectWorldbookCompatibility(flatRows));
  assert.strictEqual(require('../package.json').version, SCRIPT_VERSION);
  const candidate = virtual.find(r => r._isPackedBlock && r.comment === '[DLC][天气][夜之眼]');
  const source = packedRows.find(r => r.uid === candidate._packContainerUid);
  const { _packHeaderEnd: start, _packBodyEnd: end } = candidate;
  const body = source.content.slice(start, end);
  const changed = body.replace(/景象: [^\n]+/u, '景象: 分块边界回归标记。');
  assert.notEqual(changed, body);
  const updated = { ...source, content: source.content.slice(0, start) + changed + source.content.slice(end) };
  const next = expandWorldbookPackRows(packedRows.map(row => row === source ? updated : row));
  const nextBlock = next.find(r => r.uid === candidate.uid);
  assert.equal(updated.content.slice(0, nextBlock._packHeaderEnd), source.content.slice(0, start));
  assert.equal(updated.content.slice(nextBlock._packBodyEnd), source.content.slice(end));
  assert.deepEqual(nextBlock._packMetadata.map(x => x.line), candidate._packMetadata.map(x => x.line));
  assert.deepEqual(next.map(r => [r.comment, r.content]), virtual.map(r => [r.comment,
    r === candidate ? r.content.replace(/景象: [^\n]+/u, '景象: 分块边界回归标记。') : r.content]));
  assert.deepEqual(expandWorldbookPackRows([{ comment: '[DLC][总集][天气]', disable: true, content: source.content }]), []);
});

test('DeepSeek reasoning compatibility: prefilled orphan </think>, unclosed inner tags inside <think>, raw <think> DOM skip, and streaming unclosed-tag resilience', () => {
  const { readVisibleDossierText, extractNarrativeBodyForCodex, extractAcquiredItemsFromMessage } = require('../src/dossierParser');
  const { isNodeSkipped } = require('../src/textFloat');
  const { bookTagStripHiddenBlocks } = require('../src/ui/units/bookTagDomUnit');
  const { textFloatUnclosedDisclosureTag } = require('../src/ui/units/textFloatStreamUnit');

  // 1. DeepSeek prefilled reasoning (orphan closing </think> without opening <think>) never leaks CoT terms/tags/items
  const prefilled = [
    '先思考场景：不要写『流星雨』，不要输出 <world_appear>雪绒蛾</world_appear> 或 <item_info>铁蜜 × 1</item_info>。',
    '</think>',
    '<gametxt>雪夜提灯走过山谷，天际浮现『霞光』。<item_info>纯水 × 1</item_info></gametxt>',
    '<world_appear>暖袋蝠</world_appear>'
  ].join('\n');
  assert.equal(extractNarrativeBodyForCodex(prefilled), '雪夜提灯走过山谷，天际浮现『霞光』。 纯水 × 1');
  const prefilledVisible = readVisibleDossierText(prefilled, false, { preserveDisclosureTags: true }).replace(/\s+/g, ' ');
  assert.equal(prefilledVisible, '雪夜提灯走过山谷，天际浮现『霞光』。 纯水 × 1 <world_appear>暖袋蝠</world_appear>');
  assert.deepEqual(extractAcquiredItemsFromMessage(prefilled), ['纯水']);
  assert.equal(bookTagStripHiddenBlocks(prefilled).includes('雪绒蛾'), false);
  assert.equal(bookTagStripHiddenBlocks(prefilled).includes('暖袋蝠'), true);

  // 2. Unclosed system/hidden tags rehearsed inside <think>...</think> (e.g. <tp>, <weather_current>, <UpdateVariable>) never swallow post-</think> narrative or JSONPatch
  const unclosedInner = [
    '<think>检查 <weather_current> 与 <tp> 和 <UpdateVariable> 标签，不要输出半截 <world_appear> 标签，也不要写『流星雨』。</think>',
    '<gametxt>晨风拂过松林，『凝露』挂满枝头。</gametxt>',
    '<world_appear>铁木蜂</world_appear>',
    '<UpdateVariable><JSONPatch>[{"op":"add","path":"/主角/背包/铁蜜","value":1}]</JSONPatch></UpdateVariable>'
  ].join('\n');
  assert.equal(extractNarrativeBodyForCodex(unclosedInner), '晨风拂过松林，『凝露』挂满枝头。');
  assert.ok(readVisibleDossierText(unclosedInner, false, { preserveDisclosureTags: true }).includes('<world_appear>铁木蜂</world_appear>'));
  assert.deepEqual(extractAcquiredItemsFromMessage(unclosedInner), ['铁蜜']);
  assert.equal(textFloatUnclosedDisclosureTag(unclosedInner), false, 'unclosed <world_appear> mention inside <think> must not permanently freeze floor streaming state');

  // 3. Truncated unclosed <think> at end of message never leaks spoiler tags or triggers false unclosed disclosure tag freeze
  const truncatedThink = '<think>正在构思是否让 <world_appear>雪原盲虫';
  assert.equal(extractNarrativeBodyForCodex(truncatedThink), '');
  assert.equal(textFloatUnclosedDisclosureTag(truncatedThink), false);

  // 4. Raw <think> / <thinking> / <reasoning> custom HTML elements in .mes_text DOM are skipped by textFloat scanner
  const root = { nodeType: 1, tagName: 'DIV' };
  for (const tag of ['THINK', 'THINKING', 'THOUGHT', 'REASONING', 'COT', 'RECORDER_THINKING']) {
    const thinkEl = { nodeType: 1, tagName: tag, parentNode: root, parentElement: root };
    const textNode = { nodeType: 3, nodeValue: '『流星雨』', parentNode: thinkEl, parentElement: thinkEl };
    assert.equal(isNodeSkipped(textNode, root), true, `raw <${tag.toLowerCase()}> DOM element must be skipped`);
  }
});
