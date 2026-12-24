'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  parseBookEntries,
  parseBookPublishSchedule,
  isBookPublishedToday,
  getBookIssueStatus,
  bookCatalogIsPurchasable,
  selectBookBinding
} = require('../src/bookCatalog');
const {
  createBookDomain,
  bookPoolSelectShopCatalog,
  bookPoolRenderShopCatalog,
  bookPoolRenderShopIntent,
  bookPoolRankWake,
  bookPoolRenderWake
} = require('../src/bookPool');
const { parseWorldTime } = require('../src/calendar');
const { resolveLocation } = require('../src/regions');
const { resolveSafetySite, createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createPhenologyExtensions } = require('../src/phenology');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createInjectionRegistry, BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT } = require('../src/injectionRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const {
  BOOK_SHOP_INTENT_KEY,
  createChatVarVault,
  createSharedPrefsStore,
  createUiLayoutVault
} = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { estimateTextTokens } = require('../src/bridge');
const { createWeatherDomain } = require('../src/engine');
const { setMemoShare, loadMemoShare } = require('../src/memoStorage');
const { runVirtualGreenLightTurn } = require('../src/virtualGreenLight');

function makeSite(raw) {
  const loc = resolveLocation(raw);
  const safety = resolveSafetySite(loc);
  return {
    ...loc,
    gateMode: safety.gateMode,
    siteTags: [...safety.tags],
    biomes: safety.biomes,
    landmarkTerms: [loc.landmark?.name, ...(loc.landmark?.aliases || []), loc.city, loc.siteName].filter(Boolean)
  };
}

function makeBookRow(id, name, opts = {}) {
  const {
    category = '文学民俗-小说戏剧',
    infoTier = '公开',
    schedule = '',
    bindings = '坊间纸本（普通）｜精装典藏本（稀有）',
    appearances = '坊间纸本: 灰褐纸面；精装典藏本: 烫金布封',
    region = '全大陆',
    sub = '无',
    city = '无',
    biomes = '城镇',
    weight = 0.55,
    mode = '按需唤醒'
  } = opts;
  return {
    uid: id,
    comment: `[WS][DLC][书籍][${name}]`,
    content: [
      `编号: ${id}`,
      `外号: ${name}别称`,
      '状态: 启用',
      `背后的故事: ${name}的隐秘过往。`,
      `${name}:`,
      `  书籍分类: ${category}`,
      `  信息分级: ${infoTier}`,
      ...(schedule ? [`  更新日: ${schedule}`] : []),
      `  装帧与版本: ${bindings}`,
      '  性质与神秘学定性: 无',
      `  刷新模式: ${mode}`,
      `  稀有权重: ${weight}`,
      '  关联词: 书肆闲谈、旅途见闻',
      `  核心定义: ${name}的公开表面简介；另有不能提前剧透的暗层阴谋。`,
      `  出现大区: ${region}`,
      `  出现子区: ${sub}`,
      `  出现城市/区域: ${city}`,
      `  出现地貌: ${biomes}`,
      `  外观特征: ${appearances}`,
      '  正文章节:',
      '    第一章·起风: 绝不该提前吐出的章节内容。',
      '  阅读收获: 阅读后的隐秘收益。'
    ].join('\n')
  };
}

test('passive book read rule has one footer and only marks books authorized by the existing gate', () => {
  const domain = createBookDomain();
  const catalog = domain.worldbook.parseEntries([
    makeBookRow('A', '青枝纪事', { weight: 0.25 }),
    makeBookRow('B', '庭园花谱', { weight: 0.3 }),
    makeBookRow('R', '远港书讯', { region: '无', city: '雾晶港', weight: 0.95 }),
    makeBookRow('L', '遗火孤卷', { infoTier: '失传' }),
    makeBookRow('C', '静默书档', { mode: '仅图鉴' })
  ]);
  const site = makeSite('奥古斯提姆帝国-艾瑟嘉德-王宫');
  const wake = (userText, opts = {}) => runVirtualGreenLightTurn({
    catalogRows: domain.wakeCatalogRows({ catalog, output: {} }), site, userText, estimateTokens: estimateTextTokens, ...opts
  });
  const check = (result, delivered, readable) => {
    assert.deepEqual(result.receipts.map(row => row.key).sort(), delivered.map(id => `book:${id}`).sort());
    const text = result.slotTexts.book || '';
    const marked = [...text.matchAll(/^【可翻阅】【书籍｜([^】]+)】/gm)].map(m => m[1]);
    assert.deepEqual(marked.sort(), readable.map(id => catalog.byId[id].name).sort());
    assert.equal((text.match(/<world_book_read>/g) || []).length, readable.length ? 1 : 0);
    if (readable.length) {
      assert.match(text, /\n翻阅点亮：仅限标有【可翻阅】的书，实际翻阅后在对应段落后立即输出 <world_book_read>书名<\/world_book_read>（勿拖末尾，仅提及不出）。\n<\/world_books>$/u);
    }
    return text;
  };

  check(wake('青枝纪事、庭园花谱'), ['A', 'B'], ['A', 'B']);
  check(wake('青枝纪事、遗火孤卷'), ['A', 'L'], ['A']);
  const mixed = wake('青枝纪事、远港书讯');
  assert.match(check(mixed, ['A', 'R'], ['A']), /^<world_books>\n仅谈资\/参考，未辨明只写外观，非已获取。\n/u);
  const restricted = check(wake('远港书讯、遗火孤卷、静默书档', { inventoryItems: ['遗火孤卷', '静默书档'] }), ['L', 'R'], []);
  assert.doesNotMatch(restricted, /静默书档|首次阅读收获|已读领悟留存/);
  const owned = { inventoryItems: ['远港书讯'] };
  assert.match(check(wake('远港书讯', owned), ['R'], ['R']), /首次阅读收获：[^\n]+未实际翻阅勿用；严禁越权直写宿主 stat_data/);
  assert.match(check(wake('远港书讯', { ...owned, journalState: { readApplied: { R: { floor: 1 } } } }), ['R'], ['R']),
    /已读领悟留存：[^\n]+未实际翻阅勿用；只作既有认知，勿复演首读或重复结算；严禁越权直写宿主 stat_data 变量/);

  // The first (higher-ranked) reference card is still delivered if the readable card plus footer exceeds the budget.
  assert.deepEqual(mixed.greenLightKeys, ['book:R', 'book:A']);
  const cost = estimateTextTokens(mixed.slotTexts.book);
  check(wake('青枝纪事、远港书讯', { config: { greenLightTokenBudget: cost } }), ['A', 'R'], ['A']);
  check(wake('青枝纪事、远港书讯', { config: { greenLightTokenBudget: cost - 1 } }), ['R'], []);
  const readableCost = estimateTextTokens(wake('青枝纪事').slotTexts.book);
  assert.equal(check(wake('青枝纪事', { config: { greenLightTokenBudget: readableCost - 1 } }), [], []), '');

  const domains = createDomainRegistry();
  domains.registerDomain(domain);
  const injection = createInjectionRegistry(domains);
  const render = () => injection.renderAll({ msgId: 9 }, {}, {}, estimateTextTokens, mixed, () => true);
  const accepted = render();
  assert.equal(accepted.patch[BOOK_INJECTION_SLOT.varKey].text, mixed.slotTexts.book);
  assert.equal(accepted.breakdown.totalTokens, cost);
  assert.deepEqual(accepted.receipts, mixed.receipts);
  injection.registerSlot({ ...BOOK_INJECTION_SLOT, renderPrompt: () => `${mixed.slotTexts.book}\n` });
  assert.deepEqual(render().receipts, [], 'a different slot text cannot acknowledge either book');
});

test('selectBookBinding selects epic binding (协会金章编号本) for 世界的口舌 at elite venues', () => {
  const tongueRow = makeBookRow('015', '世界的口舌', {
    category: '文学民俗-期刊杂志',
    infoTier: '典藏',
    schedule: '1月1日、4月1日、7月1日、10月1日',
    bindings: '季刊绒面典藏册（稀有）｜协会金章编号本（史诗）',
    appearances: '季刊绒面典藏册: 琥珀绒面硬壳；协会金章编号本: 封面压印纯金唇舌与麦穗纹章'
  });
  const [tongue] = parseBookEntries([tongueRow]);
  assert.equal(bookCatalogIsPurchasable(tongue), true);

  const elite = selectBookBinding(tongue, makeSite('奥古斯提姆帝国-艾瑟嘉德-王宫'));
  assert.equal(elite?.name, '协会金章编号本');
  assert.equal(elite?.quality, '史诗');
  assert.match(elite?.appearance || '', /纯金唇舌/);

  const common = selectBookBinding(tongue, makeSite('伯伦斯法环与雾晶港-雾晶港-酒馆'));
  assert.equal(common?.name, '季刊绒面典藏册');
  assert.equal(common?.quality, '稀有');
});

test('parseBookPublishSchedule & isBookPublishedToday support optional HH:MM clocks across all schedule kinds', () => {
  assert.deepEqual(parseBookPublishSchedule('每日0:00'), { kind: 'daily', hour: 0, minute: 0 });
  assert.deepEqual(parseBookPublishSchedule('每日18:00'), { kind: 'daily', hour: 18, minute: 0 });
  assert.deepEqual(parseBookPublishSchedule('每日07:00'), { kind: 'daily', hour: 7, minute: 0 });
  assert.deepEqual(parseBookPublishSchedule('每周五0:00'), { kind: 'weekly', weekdays: ['五'], hour: 0, minute: 0 });
  assert.deepEqual(parseBookPublishSchedule('每周一、周五 18:00'), { kind: 'weekly', weekdays: ['一', '五'], hour: 18, minute: 0 });
  assert.deepEqual(parseBookPublishSchedule('每月1日19:00'), { kind: 'monthly', day: 1, hour: 19, minute: 0 });
  assert.deepEqual(parseBookPublishSchedule('每年4月20日 09:30'), { kind: 'yearly', month: 4, day: 20, hour: 9, minute: 30 });
  assert.deepEqual(parseBookPublishSchedule('1月1日、4月1日 12:00'), {
    kind: 'dates',
    dates: [{ month: 1, day: 1 }, { month: 4, day: 1 }],
    hour: 12,
    minute: 0
  });

  // Invalid clocks rejected strictly
  for (const bad of ['每日24:00', '每日25:00', '每周五 12:60', '每月1日 18:0', '每日清晨 09:00']) {
    assert.equal(parseBookPublishSchedule(bad), null, `should reject invalid schedule: ${bad}`);
  }

  // Exact hour/minute transitions
  assert.equal(isBookPublishedToday('每日18:00', parseWorldTime('489年4月1日 星期五 17:59')), false);
  assert.equal(isBookPublishedToday('每日18:00', parseWorldTime('489年4月1日 星期五 18:00')), true);
  assert.equal(isBookPublishedToday('每日18:00', parseWorldTime('489年4月1日 星期五 23:30')), true);

  assert.equal(isBookPublishedToday('每周五0:00', parseWorldTime('489年4月1日 星期五 00:00')), true);
  assert.equal(isBookPublishedToday('每周五0:00', parseWorldTime('489年4月1日 星期五 22:00')), true);
  assert.equal(isBookPublishedToday('每周五0:00', parseWorldTime('489年3月30日 星期四 23:59')), false);

  const pendingMonthly = getBookIssueStatus('每月1日19:00', parseWorldTime('489年4月1日 星期五 18:59'));
  assert.equal(pendingMonthly.isScheduledDay, true);
  assert.equal(pendingMonthly.isPublishedToday, false);
  assert.equal(pendingMonthly.pendingToday, true);
  assert.equal(pendingMonthly.releaseClock, '19:00');

  const readyMonthly = getBookIssueStatus('每月1日19:00', parseWorldTime('489年4月1日 星期五 19:00'));
  assert.equal(readyMonthly.isPublishedToday, true);
  assert.equal(readyMonthly.pendingToday, false);

  // Period fallback when hour is omitted
  assert.equal(isBookPublishedToday('每周五0:00', { weekdayChar: '五' }), true);
  assert.equal(isBookPublishedToday('每日18:00', { periodId: 'morning' }), false);
  assert.equal(isBookPublishedToday('每日18:00', { periodId: 'dusk' }), true);
});

test('isPublishedTodayHere filters by current region/subregion without hiding fresh issues in wild outskirts', () => {
  const domain = createBookDomain();
  const catalog = domain.worldbook.parseEntries([
    makeBookRow('001', '全陆晨报', { category: '文学民俗-期刊杂志', schedule: '每日0:00', region: '全大陆' }),
    makeBookRow('002', '帝国晚报', { category: '文学民俗-期刊杂志', schedule: '每日18:00', region: '奥古斯提姆帝国腹地' }),
    makeBookRow('003', '海雾周刊', { category: '文学民俗-期刊杂志', schedule: '每周六', region: '无', city: '雾晶港' })
  ]);
  const sat19 = parseWorldTime('489年4月12日 星期六 19:00');

  // Wild outskirts of 伯伦斯法环与雾晶港: 全陆晨报 + 海雾周刊 visible, 帝国晚报 filtered out
  const portWild = makeSite('伯伦斯法环与雾晶港-荒野');
  assert.equal(portWild.gateMode, 'wild');
  const projPortWild = domain.projectCatalog({ catalog, snapshot: { time: sat19, location: portWild } });
  assert.equal(projPortWild.byId['001'].isPublishedTodayHere, true);
  assert.equal(projPortWild.byId['002'].isPublishedToday, true);
  assert.equal(projPortWild.byId['002'].isPublishedTodayHere, false);
  assert.equal(projPortWild.byId['003'].isPublishedTodayHere, true);

  // Wild outskirts of 萨赫拉沙漠: only 全陆晨报 visible
  const desertWild = makeSite('萨赫拉沙漠-荒野');
  assert.equal(desertWild.gateMode, 'wild');
  const projDesertWild = domain.projectCatalog({ catalog, snapshot: { time: sat19, location: desertWild } });
  assert.equal(projDesertWild.byId['001'].isPublishedTodayHere, true);
  assert.equal(projDesertWild.byId['002'].isPublishedTodayHere, false);
  assert.equal(projDesertWild.byId['003'].isPublishedTodayHere, false);

  // Without site context, falls back to pure isPublishedToday
  const projNoSite = domain.projectCatalog({ catalog, snapshot: { time: sat19 } });
  assert.equal(projNoSite.byId['002'].isPublishedTodayHere, true);
  assert.equal(projNoSite.byId['003'].isPublishedTodayHere, true);
});

test('wild filtering separates wild-biome oddities from city-only non-periodicals and periodicals', () => {
  const entries = parseBookEntries([
    makeBookRow('101', '城墙小册', { biomes: '城镇、圣地', region: '全大陆' }),
    makeBookRow('102', '沙海奇谭', { biomes: '沙漠、城镇', region: '全大陆' }),
    makeBookRow('103', '翠林古卷', { biomes: '森林、草原', region: '全大陆' }),
    makeBookRow('104', '风声日报', { category: '文学民俗-期刊杂志', schedule: '每日0:00', biomes: '沙漠、城镇', region: '全大陆' })
  ]);
  const desertWild = makeSite('萨赫拉沙漠-荒野');
  const time = parseWorldTime('489年4月1日 星期五 12:00');
  assert.equal(desertWild.gateMode, 'wild');

  assert.equal(bookPoolRankWake(entries[0], false, { site: desertWild, calendarState: time }), null, 'town-only book blocked in wild');
  assert.ok(bookPoolRankWake(entries[1], false, { site: desertWild, calendarState: time }), 'desert wild book matches desert wild');
  assert.equal(bookPoolRankWake(entries[2], false, { site: desertWild, calendarState: time }), null, 'forest book blocked in desert wild');
  assert.equal(bookPoolRankWake(entries[3], false, { site: desertWild, calendarState: time }), null, 'periodical always blocked from random wake in wild');

  // Direct mention of periodical in wild still injects slim reference with anti-hallucination guard
  const directRes = runVirtualGreenLightTurn({
    catalogRows: entries,
    site: desertWild,
    userText: '风声日报',
    calendarState: time,
    estimateTokens: estimateTextTokens
  });
  assert.deepEqual(directRes.greenLightKeys, ['book:104']);
  assert.match(directRes.slotTexts.book, /不得虚构当地报摊售卖/);
  assert.doesNotMatch(directRes.slotTexts.book, /暗层阴谋|第一章·起风|地方头条/);
});

test('BOOK_SHOP_SLOT draws 3~6 eligible books independently of passive green-light budget, excludes non-periodical 典藏/孤本, and clears on disable/standby', async () => {
  const rows = [
    makeBookRow('001', '旅人笔记', { infoTier: '公开' }),
    makeBookRow('002', '市集歌谣', { infoTier: '流通' }),
    makeBookRow('003', '海风画册', { infoTier: '公开' }),
    makeBookRow('004', '星辰年鉴', { infoTier: '流通' }),
    makeBookRow('005', '铁匠手册', { infoTier: '公开' }),
    makeBookRow('006', '餐桌日报', { category: '文学民俗-期刊杂志', infoTier: '公开', schedule: '每日0:00' }),
    makeBookRow('007', '世界的口舌', { category: '文学民俗-期刊杂志', infoTier: '典藏', schedule: '每月1日19:00', bindings: '季刊绒面典藏册（稀有）｜协会金章编号本（史诗）' }),
    makeBookRow('008', '秘库密典', { infoTier: '典藏' }),
    makeBookRow('009', '失落孤本', { infoTier: '孤本' })
  ];
  const domain = createBookDomain();
  const catalog = domain.worldbook.parseEntries(rows);
  const eliteCity = makeSite('奥古斯提姆帝国-艾瑟嘉德-王宫');
  const desertWild = makeSite('萨赫拉沙漠-荒野');
  const time = parseWorldTime('489年4月1日 星期五 19:00');

  const picked = bookPoolSelectShopCatalog({ catalog, site: eliteCity, calendarState: time, seed: 'slot-test', msgId: 3 });
  assert.ok(picked.length >= 3 && picked.length <= 6, `expected 3..6 books, got ${picked.length}`);
  assert.equal(new Set(picked.map(x => x.entry.id)).size, picked.length, 'draw without replacement');
  assert.ok(picked.every(x => x.entry.id !== '008' && x.entry.id !== '009'), 'non-periodical 典藏/孤本 excluded from shop');
  const shopText = bookPoolRenderShopCatalog({ items: picked, site: eliteCity, calendarState: time });
  assert.match(shopText, /<world_book_shop>/);
  assert.doesNotMatch(shopText, /暗层阴谋|第一章·起风|地方头条/);

  // Wild location draws 0 shop books
  const wildPicked = bookPoolSelectShopCatalog({ catalog, site: desertWild, calendarState: time, seed: 'slot-test', msgId: 3 });
  assert.equal(wildPicked.length, 0);

  // Full runtime integration: queueBookShopIntent, independent slot injection, memo isolation, auto-consume & rollback
  const vars = {
    stat_data: { 世界: { 时间: '489年4月1日 星期五 18:30', 地点: '奥古斯提姆帝国-艾瑟嘉德-王宫' } }
  };
  const bridgeEntries = [];
  const messages = [
    { is_user: true, message: '进入王城逛逛书店。' },
    { is_user: false, message: '王宫附近的书肆灯火通明。' }
  ];
  const storageMap = new Map();
  const storage = {
    getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k)
  };
  const h = {
    getVariables: () => vars,
    insertOrAssignVariables: patch => Object.assign(vars, patch),
    replaceVariables: next => { for (const k of Object.keys(vars)) delete vars[k]; Object.assign(vars, next); },
    getChatMessages: range => {
      if (range === '0-0') return messages.slice(0, 1);
      if (typeof range === 'number') return messages[range] ? [messages[range]] : [];
      return messages.slice();
    },
    getLastMessageId: () => messages.length - 1,
    getWorldbookNames: () => ['TestBooks'],
    getWorldbook: name => name === 'TestBooks' ? rows : bridgeEntries.slice(),
    createOrReplaceWorldbook: (_name, next) => { bridgeEntries.length = 0; bridgeEntries.push(...next); return true; },
    rebindGlobalWorldbooks: () => true,
    getGlobalWorldbookNames: () => ['TestBooks'],
    getLocalStorage: () => storage
  };
  const domains = createDomainRegistry();
  domains.registerDomain(createWeatherDomain());
  domains.registerDomain(createBookDomain());
  domains.ingest(rows);
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry(domains);
  const chatVars = createChatVarVault(h);
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = { creature: { entries: [] }, lastSnapshot: null };
  const runtime = createTurnRuntime({
    h, STATE, domains, injection, pools, coordinator, chatVars,
    environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions: createPhenologyExtensions(),
    prefsStore, readers: createHostReaders(h), isActive: () => true, deferRuntimeAttachment: true
  });

  const autoRes = await injection.ensureBridgeWorldbookSlots(h, id => pools.getPoolPolicy(id).enabled);
  assert.equal(autoRes.reason, 'missing_merged_slots');
  assert.equal(bridgeEntries.length, 0, 'automatic ensureBridgeWorldbookSlots never writes standalone bridge book');
  const bindRes = await injection.bindStandaloneBridgeBook(h, id => pools.getPoolPolicy(id).enabled);
  assert.equal(bindRes.ok, true);
  await runtime.syncLatest(true);
  // Independent shop slot populated, passive green light slot stays untouched
  assert.match(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /<world_book_shop>/);
  assert.equal(vars[BOOK_INJECTION_SLOT.varKey]?.text || '', '');
  assert.equal(bridgeEntries.some(e => e.name === BOOK_SHOP_SLOT.entryName && e.enabled === true), true);

  // Reject non-periodical 典藏 & non-periodical 'latest' mode
  assert.equal(runtime.astariaApi.codex.queueBookShopIntent({ entryId: '008', mode: 'buy' }).ok, false);
  assert.equal(runtime.astariaApi.codex.queueBookShopIntent({ entryId: '001', mode: 'latest' }).ok, false);

  // Set memoShare alongside bookShopIntent to verify strict isolation
  setMemoShare(h, { name: '极光', noteText: '手账观察记录' });
  const queued = runtime.astariaApi.codex.queueBookShopIntent({ entryId: '007', mode: 'latest' });
  assert.equal(queued.ok, true);
  assert.equal(queued.intent.mode, 'latest');
  assert.equal(queued.intent.bindingName, '协会金章编号本');
  assert.equal(queued.intent.bindingQuality, '史诗');
  assert.equal(queued.intent.isPublishPendingToday, true);
  assert.equal(queued.intent.publishReleaseClock, '19:00');
  await runtime.syncLatest(false, { skipCodex: true });
  assert.match(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /<book_shop_prompt>/);
  assert.match(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /世界的口舌/);
  assert.match(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /协会金章编号本（史诗）/);
  assert.match(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /19:00/);

  // Cancelling book shop intent clears ONLY book shop intent, never memoShare
  runtime.astariaApi.codex.clearBookShopIntent();
  await runtime.syncLatest(false, { skipCodex: true });
  assert.equal(runtime.astariaApi.codex.getBookShopIntent(), null);
  assert.equal(Boolean(loadMemoShare(h)?.active), true, 'cancelling book shop intent must not clear memoShare');
  assert.doesNotMatch(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /<book_shop_prompt>/);

  // Re-queue on floor 1, user sends floor 2 (intent persists), AI replies floor 3 (auto-consumed!)
  runtime.astariaApi.codex.queueBookShopIntent({ entryId: '001', mode: 'buy' });
  messages.push({ is_user: true, message: '走进书店问老板有没有《旅人笔记》。' });
  await runtime.syncLatest(false, { skipCodex: true });
  assert.ok(runtime.astariaApi.codex.getBookShopIntent()?.active, 'user message keeps queued buy intent active for generation');
  assert.match(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /<book_shop_prompt>/);

  messages.push({ is_user: false, message: '书店老板微笑着取下一本《旅人笔记》。' });
  await runtime.syncLatest(false);
  assert.equal(runtime.astariaApi.codex.getBookShopIntent(), null, 'completed assistant reply auto-consumes book shop intent');
  assert.doesNotMatch(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /<book_shop_prompt>/);

  // Disabling book domain clears both astaria_book_inject and astaria_book_shop_inject
  await runtime.astariaApi.pool.setDomainEnabled('book', false);
  await injection.bindStandaloneBridgeBook(h, id => pools.getPoolPolicy(id).enabled);
  assert.equal(vars[BOOK_SHOP_SLOT.varKey]?.text || '', '');
  assert.equal(bridgeEntries.find(e => e.name === BOOK_SHOP_SLOT.entryName)?.enabled, false);
  await runtime.astariaApi.pool.setDomainEnabled('book', true);
  await injection.bindStandaloneBridgeBook(h, id => pools.getPoolPolicy(id).enabled);
  assert.equal(bridgeEntries.find(e => e.name === BOOK_SHOP_SLOT.entryName)?.enabled, true);

  // Rollback test: intent queued at floor 3 is cleared when rolling back to cutoff 2
  runtime.astariaApi.codex.queueBookShopIntent({ entryId: '001', mode: 'buy' });
  assert.equal(vars[BOOK_SHOP_INTENT_KEY]?.requestedAtFloor, 3);
  chatVars.run(() => pools.rollbackAfterFloor(chatVars, 2));
  assert.equal(runtime.astariaApi.codex.getBookShopIntent(), null, 'rollback clears future book shop intent');

  // Standby (awaitingWorldTime) clears astaria_book_shop_inject
  delete vars.stat_data;
  await runtime.syncLatest(false);
  assert.equal(vars[BOOK_SHOP_SLOT.varKey]?.text || '', '', 'standby clears independent book shop slot');
});

test('real 22-book worldbook smoke check (when present locally)', t => {
  const wbPath = 'F:/hermescache/hermes-workspace/sideria_bridge_full_pack/received_files/1797230830847_[世界书]v2.1.4 (2).json';
  if (!fs.existsSync(wbPath)) {
    t.skip('real worldbook fixture not present');
    return;
  }
  const raw = JSON.parse(fs.readFileSync(wbPath, 'utf8'));
  const domain = createBookDomain();
  const catalog = domain.worldbook.parseEntries(Object.values(raw.entries || {}));
  assert.equal(catalog.books.length, 22);

  const elite = makeSite('奥古斯提姆帝国-艾瑟嘉德-王宫');
  const tongue = catalog.books.find(b => b.name === '世界的口舌');
  assert.equal(selectBookBinding(tongue, elite)?.name, '协会金章编号本');
  assert.equal(selectBookBinding(tongue, elite)?.quality, '史诗');

  const picked = bookPoolSelectShopCatalog({ catalog, site: elite, calendarState: parseWorldTime('489年4月1日 星期五 19:00'), seed: 'wb-smoke', msgId: 1 });
  assert.ok(picked.length >= 3 && picked.length <= 6);
  assert.ok(picked.every(x => x.entry.name !== '丝特拉纪事'), 'non-periodical 典藏 丝特拉纪事 excluded from bookstore draw');

  const desertWild = makeSite('萨赫拉沙漠-荒野');
  const wildPassed = catalog.books.filter(b => bookPoolRankWake(b, false, { site: desertWild, calendarState: parseWorldTime('489年4月1日 星期五 12:00') }));
  assert.deepEqual(wildPassed.map(b => b.id).sort(), ['008', '011']);
});
