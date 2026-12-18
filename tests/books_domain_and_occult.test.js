'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBookDomain, parseBookEntries } = require('../src/bookPool');
const { parseWorldTime } = require('../src/calendar');
const { resolveLocation } = require('../src/regions');
const { resolveSafetySite, createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createPhenologyExtensions } = require('../src/phenology');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createTurnRuntime } = require('../src/turnCoordinator');
const { createChatVarVault, createSharedPrefsStore, createUiLayoutVault, W3_WAKE_QUOTA_KEY } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { estimateTextTokens } = require('../src/bridge');
const { runVirtualGreenLightTurn, buildVirtualGreenLightIndex, queueNextTurnCue, w3NarrativeOnly } = require('../src/virtualGreenLight');

function row(id, name, options = {}) {
  const { city = '无', region = '无', sub = '无', schedule = '', weight = 0.55, mode = '按需唤醒', status = '启用',
    category = '文学民俗-小说戏剧', biomes = '城镇' } = options;
  return { uid: id, comment: `[WS][DLC][书籍][${name}]`, keysecondary: ['容器关键词', '市井消息'], content: `编号: ${id}
外号: ${name}别称
状态: ${status}
背后的故事: 曾有一位旅人。
${name}:
  书籍分类: ${category}
  信息分级: 流通
${schedule ? `  更新日: ${schedule}\n` : ''}  装帧与版本: 旧纸本（普通）｜烫金本（稀有）
  性质与神秘学定性: 专用定性信息
  刷新模式: ${mode}
  稀有权重: ${weight}
  关联词: 市井消息、冬日传说
  核心定义: 魔法与星曜贯穿全书；另有炼金与超凡内幕。
  出现大区: ${region}
  出现子区: ${sub}
  出现城市/区域: ${city}
  出现地貌: ${biomes}
  外观特征: 旧纸本: 破旧灰皮；烫金本: 金箔书封
  正文章节:
    首篇·故人: 绝不能泄漏第一章全文。
    尾篇·梦回: 绝不能泄漏第二章全文。
  阅读收获: 绝不能泄漏收获。` };
}
const entries = [row('001', '纸鸢纪事', { city: '雾晶港', schedule: '每周六' }),
  row('002', '青山纪事', { region: '全大陆', category: '文学民俗-期刊杂志', schedule: '每周日' }),
  row('003', '长夜纪事', { region: '奥古斯提姆帝国腹地', weight: 0.68, biomes: '城镇、草原' }),
  row('004', '旧城纪事', { sub: '帝国东南沿海地带', biomes: '城镇、海岸' }),
  row('005', '春江纪事', { mode: '仅图鉴', region: '全大陆' }),
  row('006', '空城纪事', { status: '停用', region: '全大陆' }),
  row('007', '巷陌杂记', { region: '奥古斯提姆帝国腹地', weight: 0.62, biomes: '城镇' })];
const books = parseBookEntries(entries);
const location = text => {
  const loc = resolveLocation(text);
  const safety = resolveSafetySite(loc);
  return { ...loc, gateMode: safety.gateMode, siteTags: [...safety.tags], biomes: safety.biomes };
};
const port = location('伯伦斯法环与雾晶港-雾晶港-咖啡厅');
const capital = location('奥古斯提姆帝国-艾瑟嘉德-王宫');
const wild = location('奥古斯提姆帝国-驰原省-荒野');
const saturday = parseWorldTime('489年4月12日 星期六 12:00');
function wake(userText, options = {}) {
  return runVirtualGreenLightTurn({ catalogRows: books, site: port, userText, calendarState: saturday,
    estimateTokens: estimateTextTokens, audit: true, ...options });
}

test('book tier 1: proper names bypass geography, never disabled, codex-only or raw secondary terms', () => {
  assert.equal(wild.gateMode, 'wild');
  assert.equal(books.length, 7);
  for (const text of ['纸鸢纪事', '纸鸢纪事别称']) {
    const result = wake(text, { site: wild });
    assert.deepEqual(result.greenLightKeys, ['book:001']);
    assert.match(result.slotTexts.book, /限令：.*不得虚构当地报摊售卖/);
  }
  assert.deepEqual(wake('春江纪事、空城纪事、容器关键词').receipts, []);
  assert.deepEqual(buildVirtualGreenLightIndex(books).getTerm('市井消息'), []);
  assert.deepEqual(wake('市井消息', { config: { greenLightAllowAliases: false } }).receipts, []);
  assert.deepEqual(wake('纸鸢纪事', { config: { greenLightAllowAliases: false } }).greenLightKeys, ['book:001']);
  assert.ok(!queueNextTurnCue({}, { domain: 'book', entryId: '001' }, { book: books }).ok);
  assert.deepEqual(wake('', { cues: [{ domain: 'book', entryId: '001' }] }).receipts, []);
});

test('book tier 2: city components, subregion, macro and periodical civilization gates are independent', () => {
  assert.equal(port.gateMode, 'city');
  const keys = site => wake('市井消息', { site }).greenLightKeys;
  assert.deepEqual(keys(port), ['book:001', 'book:002']);
  assert.deepEqual(keys({ ...port, raw: '伯伦斯法环与雾晶港-其他港-咖啡厅' }), ['book:002']);
  assert.deepEqual(keys({ ...port, gateMode: 'wild' }), []);
  assert.deepEqual(keys({ ...port, gateMode: null }), []);
  // Wild site passes wild-biome book (003 草原) and blocks town-only book (007 城镇)
  assert.deepEqual(keys(wild), ['book:003']);
  assert.deepEqual(keys(capital), ['book:003', 'book:007']);
  const sub = books[3].geoScope.subRegionIds[0];
  assert.ok(sub);
  assert.deepEqual([...keys({ ...wild, subRegionId: sub, geoScopeSubRegionId: sub, biomes: ['grassland', 'coast'] })].sort(), ['book:003', 'book:004']);
  assert.deepEqual(keys({ ...wild, subRegionId: sub, geoScopeSubRegionId: null, biomes: ['grassland'] }), ['book:003']);
  assert.deepEqual(wake('随便看看', { site: port }).greenLightKeys, []);
});

test('coincident terms compete across floors: direct > topical, freshness changes winner, no duplicate charge', () => {
  assert.deepEqual(wake('市井消息', { config: { capBook: 1 } }).greenLightKeys, ['book:001']);
  assert.deepEqual(wake('市井消息', { config: { capBook: 1 }, calendarState: { weekdayChar: '日' } }).greenLightKeys, ['book:002']);
  const result = wake('', { wakeMessages: [{ role: 'user', text: '市井消息', floor: 9 },
    { role: 'assistant', text: '青山纪事别称、长夜纪事、青山纪事', floor: 8 }], config: { capBook: 8 } });
  assert.deepEqual([...result.greenLightKeys].sort(), ['book:002', 'book:003']);
  assert.deepEqual(wake('长夜纪事、青山纪事、纸鸢纪事', { config: { greenLightMaxTotal: 1 } }).greenLightKeys, ['book:001']);
});

test('book slot: concise template drops hidden summary, chapters and headline boilerplate while keeping binding, occult gate and update schedule', () => {
  for (const occultEnabled of [false, true]) {
    const result = wake('纸鸢纪事', { occultEnabled, site: capital });
    const text = result.slotTexts.book;
    assert.equal(result.text, '');
    assert.match(text, /文学民俗-小说戏剧｜流通｜更新日：每周六｜今日已出最新一期/);
    assert.match(text, /核心定义：魔法与星曜贯穿全书/);
    assert.match(text, /烫金本（稀有）｜金箔书封/);
    assert.doesNotMatch(text, /暗线|炼金与超凡内幕|首篇·故人|尾篇·梦回|地方头条|破旧灰皮|绝不能泄漏|超凡材料体系准则/);
    assert.equal(text.includes('专用定性信息'), occultEnabled);
    assert.equal(text.includes('性质与神秘学定性'), occultEnabled);
    assert.equal(w3NarrativeOnly(text), '');
  }
  // Non-today periodical still carries 更新日, while non-periodical book omits 更新日
  const nonTodayRes = wake('纸鸢纪事', { site: capital, calendarState: { weekdayChar: '二' } });
  assert.match(nonTodayRes.slotTexts.book, /文学民俗-小说戏剧｜流通｜更新日：每周六/);
  assert.doesNotMatch(nonTodayRes.slotTexts.book, /今日已出最新一期/);
  const noScheduleRes = wake('长夜纪事', { site: capital });
  assert.doesNotMatch(noScheduleRes.slotTexts.book, /更新日：/);
});

test('book wire: combined budget, cooldown replay, rendered-only receipts and retirement', () => {
  const phrase = '纸鸢纪事、青山纪事';
  const result = wake(phrase);
  const tokens = estimateTextTokens(result.slotTexts.book);
  assert.equal(wake(phrase, { config: { greenLightTokenBudget: tokens } }).receipts.length, 2);
  assert.equal(wake(phrase, { config: { greenLightTokenBudget: tokens - 1 } }).receipts.length, 1);
  assert.deepEqual(wake(phrase, { config: { capBook: 0 } }).receipts, []);
  const floor = { generated: true, wake: { passiveKeys: ['book:001'] } };
  assert.deepEqual(wake(phrase, { history: [floor, {}, { generated: false }] }).greenLightKeys, ['book:002']);
  assert.deepEqual(wake(phrase, { history: [floor, {}, {}] }).greenLightKeys, ['book:001', 'book:002']);
  const material = { domain: 'material', id: 'm', name: '宝石试样', summary: '有星曜魔法。' };
  const together = wake(`${phrase}、宝石试样`, { catalogRows: [...books, material], config: { greenLightMaxTotal: 2 } });
  assert.equal(together.greenLightKeys.length, 2);
  const domains = createDomainRegistry();
  domains.registerDomain(createBookDomain());
  const injection = createInjectionRegistry(domains);
  const render = (enabled, pureChassisMode = false) => injection.renderAll({ msgId: 9, pureChassisMode }, {}, {}, estimateTextTokens, result, () => enabled);
  assert.deepEqual(render(true).receipts, result.receipts);
  assert.equal(render(true).breakdown.totalTokens, tokens);
  assert.equal(render(true).patch.astaria_book_inject.text, result.slotTexts.book);
  assert.deepEqual(render(false).receipts, []);
  assert.deepEqual(render(true, true).receipts, []);
  domains.unregister('book');
  assert.equal(render(true).patch.astaria_book_inject.text, '');
});

test('old quota config migrates in memory; frozen public book DTOs follow the current snapshot', () => {
  const prior = JSON.stringify({ version: 1, revision: 18, capPlant: 0 });
  const storage = { getItem: key => key === W3_WAKE_QUOTA_KEY ? prior : null };
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  assert.equal(prefsStore.getWakeQuotaConfig().capBook, 2);
  assert.equal(prefsStore.getWakeQuotaConfig().capPlant, 0);
  const domains = createDomainRegistry();
  domains.ingest(entries, {}, { upsert: [createBookDomain()] });
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry(domains);
  const chatVars = createChatVarVault({ getVariables: () => ({}) });
  const STATE = { creature: { entries: [] }, lastSnapshot: { time: saturday } };
  const { astariaApi: api } = createTurnRuntime({ h: chatVars.host, STATE, domains, injection, pools, coordinator: {}, chatVars,
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions: createPhenologyExtensions(),
    prefsStore, readers: createHostReaders(chatVars.host), isActive: () => true, deferRuntimeAttachment: true });
  const catalog = api.domains.getCatalog('book');
  const dto = api.codex.getDomainCodex('book');
  assert.equal(dto.books.length, entries.length);
  assert.equal(dto.occultEnabled, false);
  assert.deepEqual(catalog.books, dto.books);
  assert.ok(catalog.byId['001'].isPublishedToday);
  for (const value of [dto, dto.books, dto.books[0], dto.books[0].chapters[0], dto.books[0].diagnostics]) assert.ok(Object.isFrozen(value));
  STATE.lastSnapshot = { time: { weekdayChar: '日' } };
  assert.equal(api.codex.getDomainCodex('book').books[0].isPublishedToday, false);
  assert.equal(dto.books[0].isPublishedToday, true);
});
