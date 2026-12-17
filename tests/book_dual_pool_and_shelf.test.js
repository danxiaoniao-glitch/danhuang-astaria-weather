const test = require('node:test');
const assert = require('node:assert/strict');

const { parseBookEntries } = require('../src/bookCatalog');
const {
  createBookDomain,
  bookPoolListShopCandidates,
  bookPoolSelectShopCatalog,
  bookPoolEvaluateShopTurn
} = require('../src/bookPool');
const { parseWorldTime } = require('../src/calendar');
const { readVisibleDossierText } = require('../src/dossierParser');
const {
  bookShelfCardParseTags,
  bookShelfCardResolveItems,
  bookShelfCardBuildHtml,
  bookShelfCardWireEvents,
  createBookShelfCardRenderer
} = require('../src/ui/units/bookShelfCardUnit');

function makeBookRows() {
  return [
    {
      uid: 101,
      comment: '[DLC][书籍][霜叶林古卷]',
      content: [
        '编号: BOOK-101',
        '书籍分类: 历史地理-地方风物',
        '信息分级: 典藏',
        '刷新模式: 按需唤醒',
        '稀有权重: 0.8',
        '出现大区: 诺斯加德联盟',
        '出现子区: 诺斯加德腹地',
        '出现城市/区域: 霜叶之森',
        '出现地貌: 森林、遗迹',
        '装帧与版本: 桦皮手抄本（优良）',
        '核心定义: 记载霜叶之森古老猎径与冬林遗迹方位；树洞深处埋藏着银月教团旧钥。',
        '阅读收获: 辨识霜叶林古代界碑。'
      ].join('\n')
    },
    {
      uid: 102,
      comment: '[DLC][书籍][海雾周刊]',
      content: [
        '编号: BOOK-102',
        '书籍分类: 文学民俗-期刊杂志',
        '信息分级: 公开',
        '刷新模式: 按需唤醒',
        '稀有权重: 1.0',
        '更新日: 每周一、周四 08:00',
        '出现大区: 全大陆',
        '出现地貌: 城镇',
        '装帧与版本: 简装印本（普通）',
        '核心定义: 报道港城海运与贸易行情的定期刊物。'
      ].join('\n')
    },
    {
      uid: 103,
      comment: '[DLC][书籍][王都草药图谱]',
      content: [
        '编号: BOOK-103',
        '书籍分类: 自然百工-生态图鉴',
        '信息分级: 流通',
        '刷新模式: 按需唤醒',
        '稀有权重: 0.9',
        '出现大区: 全大陆',
        '出现地貌: 城镇、森林',
        '装帧与版本: 线装布面（普通）',
        '核心定义: 收录常见林地药草的形态与采收季节。'
      ].join('\n')
    },
    {
      uid: 104,
      comment: '[DLC][书籍][街市货殖录]',
      content: [
        '编号: BOOK-104',
        '书籍分类: 自然百工-商业实务',
        '信息分级: 公开',
        '刷新模式: 按需唤醒',
        '稀有权重: 0.7',
        '出现大区: 全大陆',
        '出现地貌: 城镇',
        '装帧与版本: 纸封册子（普通）',
        '核心定义: 记录各地集市度量衡与行情惯例。'
      ].join('\n')
    },
    {
      uid: 105,
      comment: '[DLC][书籍][圣殿秘典]',
      content: [
        '编号: BOOK-105',
        '书籍分类: 超凡武学-占星历法',
        '信息分级: 典藏',
        '刷新模式: 按需唤醒',
        '稀有权重: 0.8',
        '出现大区: 全大陆',
        '出现地貌: 圣地',
        '装帧与版本: 金箔羊皮卷（稀有）',
        '核心定义: 仅在学院或圣殿书库偶见的星象典藏。'
      ].join('\n')
    },
    {
      uid: 106,
      comment: '[DLC][书籍][失传禁书]',
      content: [
        '编号: BOOK-106',
        '书籍分类: 秘闻禁书-禁忌残卷',
        '信息分级: 失传',
        '刷新模式: 按需唤醒',
        '稀有权重: 0.9',
        '出现大区: 全大陆',
        '出现地貌: 森林、遗迹',
        '装帧与版本: 焦黑残页（稀有）',
        '核心定义: 早已绝迹的禁忌手稿。'
      ].join('\n')
    }
  ];
}

test('bookPool dual-mode city/wild selection, 0-token empty pool & situational shelf prompt', () => {
  const domain = createBookDomain();
  const catalog = domain.worldbook.parseEntries(makeBookRows());
  const time = parseWorldTime('复兴纪元488年-3月-1日-星期一-10:00');

  // 1. Wild site: 霜叶之森 -> excludes periodicals & pure town books & 失传, draws 1~2 books
  const wildSite = {
    regionId: 'nosgard',
    subRegionId: 'nosgard_windcut',
    raw: '诺斯加德联盟-霜叶之森-破旧树洞木屋',
    gateMode: 'wild',
    biomes: ['forest', 'ruins']
  };
  const wildCandidates = bookPoolListShopCandidates(catalog, wildSite);
  const wildNames = wildCandidates.map(e => e.name);
  assert.ok(wildNames.includes('霜叶林古卷'));
  assert.ok(wildNames.includes('王都草药图谱'));
  assert.equal(wildNames.includes('海雾周刊'), false);
  assert.equal(wildNames.includes('街市货殖录'), false);
  assert.equal(wildNames.includes('失传禁书'), false);

  const wildTurn = bookPoolEvaluateShopTurn({ catalog, site: wildSite, calendarState: time, seed: 's1', msgId: 3 });
  assert.ok(wildTurn.shopPickedIds.length >= 1 && wildTurn.shopPickedIds.length <= 2);
  assert.ok(wildTurn.shopCatalogText.includes('<world_book_shop>'));
  assert.ok(wildTurn.shopCatalogText.includes('<world_book_shelf>场景名</world_book_shelf>'));

  // 2. City elite site: allows purchasable + up to 1 典藏
  const eliteSite = {
    regionId: 'augustium',
    subRegionId: 'augustium_capital',
    raw: '奥古斯提姆帝国-艾瑟嘉德-皇家学院大书库',
    gateMode: 'sanctuary',
    biomes: ['sanctum', 'town']
  };
  const cityCandidates = bookPoolListShopCandidates(catalog, eliteSite);
  assert.ok(cityCandidates.some(e => e.name === '圣殿秘典'));
  const cityTurn = bookPoolEvaluateShopTurn({ catalog, site: eliteSite, calendarState: time, seed: 's2', msgId: 4 });
  assert.ok(cityTurn.shopPickedIds.length >= 3 && cityTurn.shopPickedIds.length <= 5);
  assert.ok(cityTurn.shopCatalogText.includes('<world_book_shelf>场景名</world_book_shelf>'));

  // 3. Empty pool -> 0 token
  const emptyTurn = bookPoolEvaluateShopTurn({ catalog: { all: [], books: [], enabled: [], byId: {} }, site: wildSite, calendarState: time });
  assert.equal(emptyTurn.shopPrompt, '');
  assert.equal(emptyTurn.shopPickedIds.length, 0);
});

test('book domain persistence, inventory/intent acquisition & floor rollback', () => {
  const domain = createBookDomain();
  assert.equal(domain.persistence.storageMode, 'namespaced');
  assert.equal(domain.persistence.journalKey, 'astaria_domain_book_journal_v1');

  const catalog = domain.worldbook.parseEntries(makeBookRows());
  const entry = catalog.books.find(b => b.name === '霜叶林古卷');
  const events = domain.collectTurnEvents({
    turnCtx: {
      msgId: 5,
      statData: { inventoryItems: ['霜叶林古卷'] }
    },
    evalResult: {
      activeIntent: { entryId: catalog.books.find(b => b.name === '海雾周刊').id, mode: 'latest', requestedAtFloor: 4 }
    },
    catalog,
    journalState: domain.persistence.initialState(),
    commitDelivery: true
  });
  assert.equal(events.length, 2);

  // Replay and rollback at cutoff = 4
  const logged = events.map(e => ({ ...e, floor: 5 }));
  let state = domain.persistence.initialState();
  for (const ev of logged) state = domain.persistence.journalReducer(state, ev);
  assert.ok(state.seen.includes(entry.id));

  const rolledBackEvents = logged.filter(e => e.floor <= 4);
  let stateAfter = domain.persistence.initialState();
  for (const ev of rolledBackEvents) stateAfter = domain.persistence.journalReducer(stateAfter, ev);
  assert.equal(stateAfter.seen.length, 0);
});

test('dossierParser preserves <world_book_shelf> only when preserveDisclosureTags=true', () => {
  const raw = '她推开旧书摊木门。<world_book_shelf>灰胡子旧书摊</world_book_shelf>';
  const kept = readVisibleDossierText(raw, true, { preserveDisclosureTags: true });
  assert.ok(kept.includes('<world_book_shelf>灰胡子旧书摊</world_book_shelf>'));
  const stripped = readVisibleDossierText(raw, true, { preserveDisclosureTags: false });
  assert.equal(stripped.includes('<world_book_shelf>'), false);
});

test('bookShelfCardUnit: anti-hallucination filtering, anti-spoiler rendering, zero emoji & draft toggle', () => {
  const floorShelf = {
    floor: 3,
    mode: 'wild',
    siteName: '霜叶之森',
    shelfIds: ['book:霜叶林古卷'],
    items: [
      {
        id: 'book:霜叶林古卷',
        codexId: 'book:霜叶林古卷',
        name: '霜叶林古卷',
        category: '历史地理-考察志',
        infoTier: '典藏',
        isPeriodical: false,
        bindingName: '桦皮手抄本',
        bindingQuality: '精良',
        publicSummary: '记载霜叶之森古老猎径与冬林遗迹方位。',
        purchasable: false,
        unlocked: false
      }
    ]
  };

  // Mixed real + fake titles: fake title silently dropped
  const tags = bookShelfCardParseTags('翻开树洞暗格。<world_book_shelf>树洞暗格｜《霜叶林古卷》、《主模型瞎编之书》</world_book_shelf>');
  assert.equal(tags.length, 1);
  const resolved = bookShelfCardResolveItems(tags[0], floorShelf);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].name, '霜叶林古卷');

  // All hallucinated -> empty array (card must not render)
  const fakeTags = bookShelfCardParseTags('<world_book_shelf>神秘地窖｜《完全不存在的书》</world_book_shelf>');
  assert.equal(bookShelfCardResolveItems(fakeTags[0], floorShelf).length, 0);

  // Empty floor pool -> empty array
  assert.equal(bookShelfCardResolveItems(tags[0], { floor: 3, mode: 'wild', shelfIds: [], items: [] }).length, 0);

  // Render HTML: anti-spoiler & zero color emoji & wild pickup button
  const html = bookShelfCardBuildHtml(tags[0], floorShelf, resolved, null);
  assert.ok(html.includes('《霜叶林古卷》'));
  assert.ok(html.includes('桦皮手抄本（精良）'));
  assert.ok(html.includes('拾取翻阅'));
  assert.ok(html.includes('<svg'));
  assert.equal(html.includes('银月教团旧钥'), false);
  assert.equal(html.includes('阅读收获'), false);
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(html), false);
});

test('P0-1/P0-2/P1-3: shop_intent writes book journal, survives U->U+1 parity, freezes same-floor shelf, restores on swipe & deduplicates passive slot', async () => {
  const { createTurnRuntime, createTurnCoordinator } = require('../src/turnCoordinator');
  const { createDomainRegistry } = require('../src/domainRegistry');
  const { createWeatherDomain } = require('../src/engine');
  const { createPoolCodexService } = require('../src/poolCodexService');
  const { createInjectionRegistry, BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT } = require('../src/injectionRegistry');
  const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
  const { createPhenologyExtensions } = require('../src/phenology');
  const { createHostReaders } = require('../src/hostResolver');
  const { estimateTextTokens } = require('../src/bridge');
  const {
    BOOK_SHOP_INTENT_KEY,
    createChatVarVault,
    createUiLayoutVault,
    createSharedPrefsStore
  } = require('../src/storageAdapter');

  const rows = [
    ...makeBookRows(),
    {
      uid: 107,
      comment: '[DLC][书籍][无编号手札]',
      content: [
        '书籍分类: 历史地理-地方风物',
        '信息分级: 公开',
        '刷新模式: 按需唤醒',
        '出现大区: 全大陆',
        '出现地貌: 城镇',
        '装帧与版本: 麻布小册（普通）',
        '核心定义: 没有手写编号字段的城镇旅行手札。'
      ].join('\n')
    },
    {
      uid: 108,
      comment: '[DLC][书籍][古窟石碑拓片]',
      content: [
        '编号: BOOK-108',
        '书籍分类: 历史地理-考察志',
        '信息分级: 公开',
        '刷新模式: 按需唤醒',
        '出现大区: 全大陆',
        '出现地貌: 遗迹、洞窟',
        '装帧与版本: 石拓卷轴（普通）',
        '核心定义: 只在深渊洞窟与废墟遗迹发现的古代拓片。'
      ].join('\n')
    },
    {
      uid: 109,
      comment: '[DLC][书籍][远方秘录]',
      content: [
        '编号: BOOK-109',
        '书籍分类: 秘闻禁书-地方秘史',
        '信息分级: 稀世',
        '刷新模式: 按需唤醒',
        '出现大区: 全大陆',
        '出现地貌: 城镇',
        '装帧与版本: 锁扣黑皮本（稀有）',
        '核心定义: 只会被动按需唤醒的稀世秘录。'
      ].join('\n')
    }
  ];

  // Fallback ID for book without 编号: is deterministic & non-empty
  const bookDomain = createBookDomain();
  const parsed = bookDomain.worldbook.parseEntries(rows);
  const noIdBook = parsed.books.find(b => b.name === '无编号手札');
  assert.ok(noIdBook && /^book_auto_[0-9a-f]{8}$/.test(noIdBook.id), `expected stable book_auto_* id, got ${noIdBook?.id}`);
  assert.equal(parsed.byId[noIdBook.id]?.name, '无编号手札');
  assert.equal(noIdBook.rarityWeight, 0);

  // P2-1: city shop must exclude pure wild 遗迹/洞窟 books even when 信息分级=公开
  const capitalSite = {
    regionId: 'augustium',
    subRegionId: 'augustium_capital',
    raw: '奥古斯提姆帝国-艾瑟嘉德-商业街书店',
    gateMode: 'sanctuary',
    biomes: ['town']
  };
  const cityCandidates = bookPoolListShopCandidates(parsed, capitalSite);
  assert.equal(cityCandidates.some(b => b.name === '古窟石碑拓片'), false, 'pure ruins/cave book must not appear in city shop');

  // P2-2: missing rarityWeight (null) must NOT collapse to 0.05 (should draw comparably to 0.5 weight, far above 0.05)
  const weightPair = bookDomain.worldbook.parseEntries([
    {
      uid: 201,
      comment: '[DLC][书籍][缺省权重书]',
      content: [
        '编号: W-1', '书籍分类: 历史地理-地方风物', '信息分级: 公开', '刷新模式: 按需唤醒',
        '出现大区: 全大陆', '出现地貌: 森林', '装帧与版本: 平装（普通）', '核心定义: 缺省权重对照书。'
      ].join('\n')
    },
    {
      uid: 202,
      comment: '[DLC][书籍][常规半权书]',
      content: [
        '编号: W-2', '书籍分类: 历史地理-地方风物', '信息分级: 公开', '刷新模式: 按需唤醒', '稀有权重: 0.5',
        '出现大区: 全大陆', '出现地貌: 森林', '装帧与版本: 平装（普通）', '核心定义: 显式 0.5 权重对照书。'
      ].join('\n')
    }
  ]);
  const wildForest = { regionId: 'nosgard', subRegionId: 'nosgard_windcut', raw: '诺斯加德联盟-霜叶之森', gateMode: 'wild', biomes: ['forest'] };
  const t0 = parseWorldTime('复兴纪元488年-03月-01日-星期一-10:00');
  let firstNull = 0;
  for (let i = 0; i < 60; i++) {
    const picked = bookPoolSelectShopCatalog({ catalog: weightPair, site: wildForest, calendarState: t0, seed: `w-${i}`, msgId: i + 1 });
    if (picked[0]?.entry?.id === 'W-1') firstNull++;
  }
  assert.ok(firstNull >= 15 && firstNull <= 45, `missing rarityWeight should behave ~0.5 (50/50 vs 0.5), got ${firstNull}/60 first picks`);

  // Inventory matching strips 《》/「」/×N/（注）
  const invEvents = bookDomain.collectTurnEvents({
    turnCtx: {
      msgId: 2,
      statData: { inventoryItems: ['《无编号手札》', '「海雾周刊」×2', '王都草药图谱（精装本）'] }
    },
    evalResult: {},
    catalog: parsed,
    journalState: bookDomain.persistence.initialState(),
    commitDelivery: true
  });
  const invIds = new Set(invEvents.map(e => e.entryId));
  assert.ok(invIds.has(noIdBook.id), '《无编号手札》 should match fallback id');
  assert.ok(invIds.has('BOOK-102'), '「海雾周刊」×2 should match BOOK-102');
  assert.ok(invIds.has('BOOK-103'), '王都草药图谱（精装本） should match BOOK-103');

  // Full runtime closure test: U -> U+1 parity, shop_intent journal write, same-floor freeze, swipe tombstone restore & dual-slot dedup
  const vars = {
    stat_data: {
      世界: { 时间: '复兴纪元488年-03月-01日-星期一-10:00', 地点: '奥古斯提姆帝国-艾瑟嘉德-商业街书店' },
      主角: { 物品栏: [] }
    }
  };
  const bridgeEntries = [];
  const messages = [
    { is_user: true, message: '来到艾瑟嘉德商业街。' },
    { is_user: false, message: '书店木门吱呀作响。' }
  ];
  const storageMap = new Map();
  const storage = {
    getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k)
  };
  const h = {
    getVariables: () => vars,
    insertOrAssignVariables: patch => { Object.assign(vars, patch); },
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
  const txHost = chatVars.host;
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = { creature: { entries: [] }, lastSnapshot: null };
  const runtime = createTurnRuntime({
    h: txHost, STATE, domains, injection, pools, coordinator, chatVars,
    environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions: createPhenologyExtensions(),
    prefsStore, readers: createHostReaders(txHost), isActive: () => true, deferRuntimeAttachment: true
  });
  await injection.ensureBridgeWorldbookSlots(h, id => pools.isDomainEnabled(id));
  await runtime.syncLatest(true);

  // Queue buy intent on floor 1 for 无编号手札 (book without explicit 编号:)
  const liveNoIdBook = domains.getCatalog('book').books.find(b => b.name === '无编号手札');
  assert.ok(liveNoIdBook && /^book_auto_[0-9a-f]{8}$/.test(liveNoIdBook.id));
  const queued = runtime.astariaApi.codex.queueBookShopIntent({ entryId: liveNoIdBook.id, mode: 'buy' });
  assert.equal(queued.ok, true);

  // User sends floor 2 mentioning both queued book (无编号手札) and passive-only rare book (远方秘录)
  messages.push({ is_user: true, message: '老板，我要买《无编号手札》，顺便打听一下《远方秘录》。' });
  await runtime.syncLatest(false, { skipCodex: true });

  const shopTextAtU = vars[BOOK_SHOP_SLOT.varKey]?.text || '';
  const passiveTextAtU = vars[BOOK_INJECTION_SLOT.varKey]?.text || '';
  assert.match(shopTextAtU, /<book_shop_prompt>/);
  assert.match(shopTextAtU, /无编号手札/);
  // P1-3: book already delivered in <book_shop_prompt>/<world_book_shop> must NOT be duplicated in passive <world_books>
  assert.doesNotMatch(passiveTextAtU, /无编号手札/, 'active shop intent book must not duplicate into passive <world_books>');
  assert.match(passiveTextAtU, /远方秘录/, 'non-shop on-demand book must still wake via passive <world_books>');

  // Record exact books injected in <world_book_shop> at sender floor U=2
  const injectedShopTitles = [...shopTextAtU.matchAll(/《([^》]+)》/g)].map(m => m[1]);
  assert.ok(injectedShopTitles.length >= 2);

  // AI replies at floor U+1=3 (simulate real MESSAGE_RECEIVED calling clearBookShopIntentNextSync!)
  messages.push({ is_user: false, message: '老板把书递给你。<world_book_shelf>灰胡子旧书摊</world_book_shelf>' });
  runtime.clearBookShopIntentNextSync();
  await runtime.syncLatest(false);

  // P0-1: journal MUST record shop_intent acquisition at floor 3!
  const journalAt3 = vars.astaria_domain_book_journal_v1 || [];
  assert.ok(
    journalAt3.some(ev => ev.entryId === liveNoIdBook.id && ev.source === 'shop_intent' && ev.floor === 3),
    `expected shop_intent acquisition in astaria_domain_book_journal_v1, got ${JSON.stringify(journalAt3)}`
  );
  // Active intent cleared via tombstone consumedAtFloor = 3
  assert.equal(runtime.astariaApi.codex.getBookShopIntent(), null);
  assert.equal(vars[BOOK_SHOP_INTENT_KEY]?.consumedAtFloor, 3);
  assert.doesNotMatch(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /<book_shop_prompt>/);

  // P0-2a: floor 3 shelf MUST include every book that was injected at floor U=2!
  const shelfAt3 = runtime.astariaApi.codex.getFloorBookShelf(3);
  const shelfNamesAt3 = shelfAt3.items.map(it => it.name);
  for (const title of injectedShopTitles) {
    assert.ok(shelfNamesAt3.includes(title), `floor 3 shelf missing book "${title}" injected at floor 2; shelf=${JSON.stringify(shelfNamesAt3)}`);
  }

  // P0-2b: clicking 购入 on floor 3 triggers same-floor syncLatest -> floor 3 shelfIds MUST remain frozen (no reshuffle!)
  const frozenIdsBefore = shelfAt3.shelfIds.slice();
  const buyAnother = runtime.astariaApi.codex.queueBookShopIntent({ entryId: 'BOOK-104', mode: 'buy' });
  assert.equal(buyAnother.ok, true);
  await runtime.syncLatest(false, { skipCodex: true });
  const frozenIdsAfter = runtime.astariaApi.codex.getFloorBookShelf(3).shelfIds.slice();
  assert.deepEqual(frozenIdsAfter, frozenIdsBefore, 'same-floor syncLatest must not reshuffle frozen floor shelfIds');

  // Swipe / rollback test: queue on floor 3, user floor 4, AI floor 5 -> consume -> delete/swipe floor 5 restores intent!
  runtime.astariaApi.codex.clearBookShopIntent();
  runtime.astariaApi.codex.queueBookShopIntent({ entryId: 'BOOK-104', mode: 'buy' });
  messages.push({ is_user: true, message: '我也想买《街市货殖录》。' });
  await runtime.syncLatest(false, { skipCodex: true });
  messages.push({ is_user: false, message: '老板包好了《街市货殖录》。' });
  runtime.clearBookShopIntentNextSync();
  await runtime.syncLatest(false);
  assert.ok((vars.astaria_domain_book_journal_v1 || []).some(ev => ev.entryId === 'BOOK-104' && ev.floor === 5));
  assert.equal(vars[BOOK_SHOP_INTENT_KEY]?.consumedAtFloor, 5);

  // Swipe / delete floor 5 -> cutoff 4 restores active book shop intent & removes floor 5 journal entry!
  messages.pop();
  runtime.invalidateCreatureFloor(5);
  await runtime.syncLatest(false, { skipCodex: true });
  assert.equal((vars.astaria_domain_book_journal_v1 || []).some(ev => ev.entryId === 'BOOK-104'), false, 'rollback must remove floor 5 acquisition');
  assert.equal(runtime.astariaApi.codex.getBookShopIntent()?.entryId, 'BOOK-104', 'swipe/delete rollback must restore consumed book shop intent');
  assert.match(vars[BOOK_SHOP_SLOT.varKey]?.text || '', /<book_shop_prompt>/, 'restored intent must re-inject <book_shop_prompt>');
});

test('P0-3/P1-2/P2-3/P2-4/P2-5: shelf card onOpenCodex contract, residual cleanup + TH-render isolation, fontScale, toast cancel retract & cleanup list', () => {
  const fs = require('fs');
  const path = require('path');
  const {
    bookShelfCardWireEvents,
    bookShelfCardActionPhrase,
    bookShelfCardRetractDraftForIntent,
    createBookShelfCardRenderer
  } = require('../src/ui/units/bookShelfCardUnit');
  const { bookShopSyncToast } = require('../src/ui/units/bookShopToastUnit');

  // Minimal DOM mock for local DOM manipulation + TH-render identity checks
  function makeNode(type, tagName = '') {
    const attrs = new Map();
    const styles = new Map();
    const node = {
      nodeType: type,
      tagName: tagName.toUpperCase(),
      childNodes: [],
      parentNode: null,
      nodeValue: '',
      value: '',
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach(c => this._set.add(c)); },
        contains(c) { return this._set.has(c); }
      },
      style: {
        setProperty(k, v) { styles.set(k, v); },
        getPropertyValue(k) { return styles.get(k) || ''; },
        display: ''
      },
      get children() { return this.childNodes.filter(c => c.nodeType === 1); },
      get firstElementChild() { return this.children[0] || null; },
      get firstChild() { return this.childNodes[0] || null; },
      get nextSibling() {
        if (!this.parentNode) return null;
        const idx = this.parentNode.childNodes.indexOf(this);
        return idx >= 0 ? (this.parentNode.childNodes[idx + 1] || null) : null;
      },
      get textContent() {
        return this.nodeType === 3 ? String(this.nodeValue || '') : this.childNodes.map(c => c.textContent).join('');
      },
      set textContent(v) { this.childNodes = [makeText(String(v || ''))]; this.childNodes[0].parentNode = this; },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) {
        if (ch.parentNode) ch.parentNode.removeChild(ch);
        ch.parentNode = this;
        this.childNodes.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (ch.parentNode) ch.parentNode.removeChild(ch);
        ch.parentNode = this;
        const idx = ref ? this.childNodes.indexOf(ref) : -1;
        if (idx >= 0) this.childNodes.splice(idx, 0, ch);
        else this.childNodes.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = this.childNodes.indexOf(ch);
        if (idx >= 0) { this.childNodes.splice(idx, 1); ch.parentNode = null; }
        return ch;
      },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (sel === '.mes' && cur.classList.contains('mes')) return cur;
          if (sel === '[mesid]' && cur.getAttribute('mesid') != null) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = n => {
          for (const c of n.childNodes) {
            if (c.nodeType === 1) {
              if (
                (sel === '[data-aw-book-shelf="1"]' && c.getAttribute('data-aw-book-shelf') === '1')
                || (sel === 'world_book_shelf' && c.tagName === 'WORLD_BOOK_SHELF')
                || (sel === '[data-aw-bs-card-codex="1"]' && c.getAttribute('data-aw-bs-card-codex') === '1')
                || (sel === '[data-aw-bs-card-act="1"]' && c.getAttribute('data-aw-bs-card-act') === '1')
              ) out.push(c);
              walk(c);
            }
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return node;
  }
  function makeText(str) {
    const n = makeNode(3, '');
    n.nodeValue = str;
    return n;
  }
  function makeDoc(textarea) {
    const body = makeNode(1, 'body');
    const docEl = makeNode(1, 'html');
    docEl.appendChild(body);
    return {
      documentElement: docEl,
      body,
      createElement(tag) {
        const el = makeNode(1, tag);
        Object.defineProperty(el, 'innerHTML', {
          set(html) {
            el.childNodes = [];
            if (html.includes('data-aw-book-shelf="1"')) {
              const card = makeNode(1, 'div');
              card.setAttribute('data-aw-book-shelf', '1');
              card.setAttribute('data-aw-ignore', '1');
              card._html = html;
              el.appendChild(card);
            }
          },
          get() { return el._html || ''; }
        });
        return el;
      },
      querySelector(sel) {
        if (sel === '#send_textarea') return textarea;
        return null;
      },
      getElementById(id) {
        const walk = n => {
          for (const c of n.childNodes) {
            if (c.nodeType === 1) {
              if (c.id === id) return c;
              const hit = walk(c);
              if (hit) return hit;
            }
          }
          return null;
        };
        return walk(docEl);
      }
    };
  }

  // 1. P0-3: onOpenCodex(termName, 'book') callback contract (matching main.js:485)
  const openedCalls = [];
  const cardEl = makeNode(1, 'div');
  const openBtn = makeNode(1, 'button');
  openBtn.setAttribute('data-aw-bs-card-codex', '1');
  openBtn.setAttribute('data-aw-bs-book-id', 'BOOK-101');
  openBtn.setAttribute('data-aw-bs-book-name', '霜叶林古卷');
  openBtn.setAttribute('data-aw-bs-unlocked', '1');
  cardEl.appendChild(openBtn);
  bookShelfCardWireEvents(cardEl, {
    opts: {
      api: { codex: {} },
      onOpenCodex: (name, domain) => openedCalls.push([name, domain])
    },
    host: {},
    doc: null
  });
  openBtn.onclick({ stopPropagation() {} });
  assert.deepEqual(openedCalls, [['霜叶林古卷', 'book']], 'must invoke opts.onOpenCodex(termName, "book")');

  // 2. P1-2 & P2-3: sentence-tail concatenation + narrative guard + empty/hallucinated residue cleanup + TH-render iframe preservation + fontScale
  const textarea = { value: '', dispatchEvent() {} };
  const doc = makeDoc(textarea);
  const isNodeSkipped = (node, root) => {
    let cur = node;
    while (cur && cur !== root) {
      if (cur.nodeType === 1 && (cur.classList.contains('TH-render') || cur.tagName === 'IFRAME')) return true;
      cur = cur.parentNode;
    }
    return false;
  };
  const floorShelves = {
    1: {
      mode: 'city',
      siteName: '灰胡子旧书摊',
      items: [{ id: 'BOOK-102', name: '海雾周刊', binding: '平装', unlocked: true, purchasable: true, isPeriodical: true }]
    },
    2: { mode: 'city', siteName: '神秘地窖', items: [] }
  };
  const rawMessages = {
    1: { text: '她听说灰胡子旧书摊口碑不错。\n她推开旧书摊木门。<world_book_shelf>灰胡子旧书摊｜《海雾周刊》</world_book_shelf>' },
    2: { text: '翻开树洞。<world_book_shelf>神秘地窖｜《完全不存在的书》</world_book_shelf>' }
  };
  const renderer = createBookShelfCardRenderer({
    TF: { doc, mutating: false },
    opts: {
      api: {
        codex: {
          getFloorBookShelf: f => floorShelves[f] || null,
          getBookShopIntent: () => null
        }
      }
    },
    host: { document: doc },
    readMesTextStreaming: () => ({ active: false }),
    readRawFloorMessage: f => rawMessages[f] || null,
    isNodeSkipped,
    resolveFontScale: () => 1.15
  });

  // Floor 1: sentence-tail concatenation + intact narrative mention + intact .TH-render iframe
  const mes1 = makeNode(1, 'div');
  mes1.classList.add('mes');
  mes1.setAttribute('mesid', '1');
  const mesText1 = makeNode(1, 'div');
  const pIntro = makeNode(1, 'p');
  pIntro.appendChild(makeText('她听说灰胡子旧书摊口碑不错。'));
  const pTail = makeNode(1, 'p');
  pTail.appendChild(makeText('她推开旧书摊木门。灰胡子旧书摊｜《海雾周刊》'));
  const thRender1 = makeNode(1, 'div');
  thRender1.classList.add('TH-render');
  const iframe1 = makeNode(1, 'iframe');
  thRender1.appendChild(iframe1);
  mesText1.appendChild(pIntro);
  mesText1.appendChild(pTail);
  mesText1.appendChild(thRender1);
  mes1.appendChild(mesText1);

  renderer(mesText1, true);
  assert.equal(pIntro.textContent, '她听说灰胡子旧书摊口碑不错。', 'ordinary narrative paragraph must remain untouched');
  assert.equal(pTail.textContent, '她推开旧书摊木门。', 'sentence-tail tag residue must be cleanly trimmed without losing sentence prefix');
  const mountedCards1 = mesText1.querySelectorAll('[data-aw-book-shelf="1"]');
  assert.equal(mountedCards1.length, 1);
  assert.equal(mountedCards1[0].style.getPropertyValue('--aw-font-scale'), '1.15', 'shelf card must receive --aw-font-scale');
  assert.equal(thRender1.children[0], iframe1, '.TH-render iframe object identity must remain intact');

  // Floor 2: 100% hallucinated tag stripped cleanly when resolvedCards.length === 0
  const mes2 = makeNode(1, 'div');
  mes2.classList.add('mes');
  mes2.setAttribute('mesid', '2');
  const mesText2 = makeNode(1, 'div');
  const p2 = makeNode(1, 'p');
  p2.appendChild(makeText('翻开树洞。神秘地窖｜《完全不存在的书》'));
  const thRender2 = makeNode(1, 'div');
  thRender2.classList.add('TH-render');
  const iframe2 = makeNode(1, 'iframe');
  thRender2.appendChild(iframe2);
  mesText2.appendChild(p2);
  mesText2.appendChild(thRender2);
  mes2.appendChild(mesText2);

  renderer(mesText2, true);
  assert.equal(mesText2.querySelectorAll('[data-aw-book-shelf="1"]').length, 0, 'hallucinated shelf must mount zero cards');
  assert.equal(p2.textContent, '翻开树洞。', 'bare stripped hallucinated text must be removed cleanly while preserving prose');
  assert.equal(thRender2.children[0], iframe2, '.TH-render iframe must remain untouched during hallucination cleanup');

  // 3. P2-4: top toast cancel retracts draft phrase from #send_textarea
  const phrase = bookShelfCardActionPhrase({ name: '海雾周刊' }, 'buy');
  textarea.value = `先打个招呼。\n${phrase}`;
  bookShelfCardRetractDraftForIntent(doc, { document: doc }, { name: '海雾周刊', mode: 'buy' });
  assert.equal(textarea.value, '先打个招呼。', 'cancelling book shop toast must retract inserted draft phrase');
  assert.equal(typeof bookShopSyncToast, 'function');

  // 4. P2-5: cleanupTopMountedUiNodes in src/main.js includes __aw_book_shop_toast__
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes("'__aw_book_shop_toast__'"), 'src/main.js rootNodeIds must include __aw_book_shop_toast__');
});

test('lost tomes (信息分级=失传): direct name/alias wake only, strict anti-spoiler & anti-omniscient-NPC limits, zero topical wake, and all shop/pickup/shelf channels locked', async () => {
  const { bookCatalogIsPurchasable } = require('../src/bookCatalog');
  const {
    bookPoolRankWake,
    bookPoolRenderWake,
    bookPoolRenderShopIntent
  } = require('../src/bookPool');
  const {
    buildVirtualGreenLightIndex,
    runVirtualGreenLightTurn
  } = require('../src/virtualGreenLight');
  const { estimateTextTokens } = require('../src/bridge');
  const { createTurnRuntime, createTurnCoordinator } = require('../src/turnCoordinator');
  const { createDomainRegistry } = require('../src/domainRegistry');
  const { createWeatherDomain } = require('../src/engine');
  const { createPoolCodexService } = require('../src/poolCodexService');
  const { createInjectionRegistry, BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT } = require('../src/injectionRegistry');
  const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
  const { createPhenologyExtensions } = require('../src/phenology');
  const { createHostReaders } = require('../src/hostResolver');
  const {
    BOOK_SHOP_INTENT_KEY,
    createChatVarVault,
    createUiLayoutVault,
    createSharedPrefsStore
  } = require('../src/storageAdapter');

  const lostRows = [
    {
      uid: 301,
      comment: '[DLC][书籍][旧纪断章]',
      key: ['旧纪神罚原生词'],
      keysecondary: ['古神残响次词'],
      content: [
        '编号: LOST-301',
        '外号: 灰烬残卷、无名石板录',
        '状态: 启用',
        '背后的故事: 连神殿史官都只听说过名字的禁断残篇。',
        '旧纪断章:',
        '  书籍分类: 秘闻禁书-禁忌残卷',
        '  信息分级: 失传',
        '  装帧与版本: 灰烬石板拓本（唯一）',
        '  外观特征: 边缘焦黑龟裂的灰白石片。',
        '  性质与神秘学定性: 触碰残痕会引发低微星灵耳鸣。',
        '  刷新模式: 按需唤醒',
        '  稀有权重: 0.95',
        '  关联词: 旧纪灾变、灰烬碑文、陨落古神',
        '  出现大区: 全大陆',
        '  出现地貌: 城镇、森林、遗迹',
        '  核心定义: 相传记载第一纪末日余烬与古王盟约的失传古籍；石板背面刻着皇室血脉并非正统的弑神真相。',
        '  正文章节:',
        '    残篇一·焦土: 绝不可注入正文的失传章节原文。',
        '  阅读收获: 洞悉旧纪弑神仪式的真正祭品。'
      ].join('\n')
    },
    {
      uid: 302,
      comment: '[DLC][书籍][沉没海图志]',
      content: [
        '编号: LOST-302',
        '外号: 深渊海图',
        '状态: 启用',
        '沉没海图志:',
        '  书籍分类: 历史地理-地方风物',
        '  信息分级: 失传',
        '  装帧与版本: 鲸皮卷轴（传说）',
        '  刷新模式: 仅图鉴',
        '  稀有权重: 0.9',
        '  关联词: 旧纪灾变',
        '  出现大区: 全大陆',
        '  出现地貌: 城镇、海岸',
        '  核心定义: 仅限图鉴收录的失传海图；海底沉城入口坐标。'
      ].join('\n')
    },
    {
      uid: 303,
      comment: '[DLC][书籍][熄灭星典]',
      content: [
        '编号: LOST-303',
        '外号: 盲星书',
        '状态: 停用',
        '熄灭星典:',
        '  书籍分类: 超凡武学-占星历法',
        '  信息分级: 失传',
        '  装帧与版本: 黑铁星盘册（史诗）',
        '  刷新模式: 按需唤醒',
        '  稀有权重: 0.9',
        '  关联词: 旧纪灾变',
        '  出现大区: 全大陆',
        '  出现地貌: 城镇、圣地',
        '  核心定义: 已停用的失传占星典籍；第七曜坠落的真名。'
      ].join('\n')
    }
  ];

  const domain = createBookDomain();
  const catalog = domain.worldbook.parseEntries(lostRows);
  const activeLost = catalog.byId['LOST-301'];
  const codexOnlyLost = catalog.byId['LOST-302'];
  const disabledLost = catalog.byId['LOST-303'];
  const time = parseWorldTime('复兴纪元488年-3月-1日-星期一-10:00');
  const citySite = {
    regionId: 'augustium',
    subRegionId: 'augustium_capital',
    raw: '奥古斯提姆帝国-艾瑟嘉德-皇家学院大书库',
    gateMode: 'sanctuary',
    biomes: ['sanctum', 'town']
  };
  const wildSite = {
    regionId: 'nosgard',
    subRegionId: 'nosgard_windcut',
    raw: '诺斯加德联盟-霜叶之森-古遗迹残垣',
    gateMode: 'wild',
    biomes: ['forest', 'ruins']
  };

  // Admission flags preserve non-lost onDemandEligible=false while marking directMentionOnly=true & directWakeEligible=true
  assert.equal(activeLost.directMentionOnly, true);
  assert.equal(activeLost.admission.onDemandEligible, false);
  assert.equal(activeLost.admission.directMentionOnly, true);
  assert.equal(activeLost.admission.directWakeEligible, true);
  assert.equal(codexOnlyLost.admission.directWakeEligible, false);
  assert.equal(disabledLost.admission.directWakeEligible, false);

  // wakeCatalogRows includes only enabled + 按需唤醒 lost tome (respecting mutedIds)
  assert.deepEqual(
    domain.wakeCatalogRows({ catalog, output: { mutedIds: [] } }).map(r => r.entry.id),
    ['LOST-301']
  );
  assert.deepEqual(
    domain.wakeCatalogRows({ catalog, output: { mutedIds: ['LOST-301'] } }),
    []
  );

  // VGL index does NOT index relatedTerms or worldbook key/keysecondary for lost tomes
  const vglIndex = buildVirtualGreenLightIndex(domain.wakeCatalogRows({ catalog, output: {} }));
  assert.equal(vglIndex.getRankedTerm('旧纪断章').length, 1);
  assert.equal(vglIndex.getRankedTerm('灰烬残卷').length, 1);
  assert.equal(vglIndex.getRankedTerm('无名石板录').length, 1);
  assert.deepEqual(vglIndex.getRankedTerm('旧纪灾变'), []);
  assert.deepEqual(vglIndex.getRankedTerm('灰烬碑文'), []);
  assert.deepEqual(vglIndex.getRankedTerm('古神残响次词'), []);

  // 1. Direct mention by true name or alias -> wakes with publicSummary + two-layer limits, zero hiddenSummary/binding/chapters
  for (const mention of ['我在古碑上见过《旧纪断章》这个名字', '有人提起过灰烬残卷的传闻', '无名石板录是什么？']) {
    for (const site of [citySite, wildSite]) {
      const res = runVirtualGreenLightTurn({
        catalogRows: domain.wakeCatalogRows({ catalog, output: {} }),
        site,
        userText: mention,
        calendarState: time,
        occultEnabled: false,
        estimateTokens: estimateTextTokens
      });
      assert.deepEqual(res.greenLightKeys, ['book:LOST-301'], `should wake on "${mention}"`);
      const text = res.slotTexts.book;
      assert.match(text, /【书籍｜旧纪断章】秘闻禁书-禁忌残卷｜失传/);
      assert.match(text, /本书已失传，仅限书名、传闻或残迹提及/);
      assert.match(text, /书店\/报摊不可售卖，严禁虚构直接买到整本或原文全文复述/);
      assert.match(text, /玩家提起书名不代表在场 NPC 知道此书/);
      assert.match(text, /旁人\/NPC 默认不识此书，严禁借玩家提及顺口科普或全知接话/);
      assert.match(text, /核心定义：相传记载第一纪末日余烬与古王盟约的失传古籍$/m);
      // Zero spoilers & zero misleading purchase/edition cues
      assert.doesNotMatch(text, /弑神真相|皇室血脉|残篇一|焦土|阅读收获|祭品|装帧：|灰烬石板拓本|边缘焦黑龟裂|更新日：|星灵耳鸣/);
    }
  }

  // Occult toggle still gates occultNote cleanly on lost tomes
  const occultRes = runVirtualGreenLightTurn({
    catalogRows: domain.wakeCatalogRows({ catalog, output: {} }),
    site: citySite,
    userText: '旧纪断章',
    calendarState: time,
    occultEnabled: true,
    estimateTokens: estimateTextTokens
  });
  assert.match(occultRes.slotTexts.book, /性质与神秘学定性：触碰残痕会引发低微星灵耳鸣。/);
  assert.doesNotMatch(occultRes.slotTexts.book, /弑神真相|装帧：/);

  // Quota & cooldown constraints still strictly govern lost tomes
  assert.deepEqual(
    runVirtualGreenLightTurn({
      catalogRows: domain.wakeCatalogRows({ catalog, output: {} }),
      site: citySite,
      userText: '旧纪断章',
      calendarState: time,
      config: { capBook: 0 },
      estimateTokens: estimateTextTokens
    }).greenLightKeys,
    []
  );
  assert.deepEqual(
    runVirtualGreenLightTurn({
      catalogRows: domain.wakeCatalogRows({ catalog, output: {} }),
      site: citySite,
      userText: '旧纪断章',
      calendarState: time,
      history: [{ generated: true, wake: { passiveKeys: ['book:LOST-301'] } }],
      estimateTokens: estimateTextTokens
    }).greenLightKeys,
    [],
    'cooldown must suppress consecutive passive wakes of lost tomes'
  );

  // 2. Topical / relatedTerms mention (non-direct) -> 0 delivery even when Passing full catalogRows & matching site/biome
  assert.equal(bookPoolRankWake(activeLost, false, { site: citySite, calendarState: time }), null);
  assert.equal(bookPoolRankWake(activeLost, false, { site: wildSite, calendarState: time }), null);
  const rankDirect = bookPoolRankWake(activeLost, true, { site: citySite, calendarState: time });
  assert.equal(rankDirect?.lostTome, true);
  assert.equal(rankDirect?.referenceOnly, true);
  assert.ok(bookPoolRenderWake({ entry: activeLost, rank: rankDirect }).includes('限令：本书已失传'));

  for (const topicalText of ['旧纪灾变与灰烬碑文', '陨落古神的残响', '古神残响次词']) {
    const topicalRes = runVirtualGreenLightTurn({
      catalogRows: catalog.books,
      site: wildSite,
      userText: topicalText,
      calendarState: time,
      estimateTokens: estimateTextTokens
    });
    assert.deepEqual(topicalRes.greenLightKeys, [], `related term "${topicalText}" must never wake lost tome`);
    assert.equal(topicalRes.slotTexts?.book || '', '');
  }

  // When greenLightAllowAliases=false, alias does not wake lost tome, only true name does
  assert.deepEqual(
    runVirtualGreenLightTurn({
      catalogRows: domain.wakeCatalogRows({ catalog, output: {} }),
      site: citySite,
      userText: '灰烬残卷',
      calendarState: time,
      config: { greenLightAllowAliases: false },
      estimateTokens: estimateTextTokens
    }).greenLightKeys,
    []
  );
  assert.deepEqual(
    runVirtualGreenLightTurn({
      catalogRows: domain.wakeCatalogRows({ catalog, output: {} }),
      site: citySite,
      userText: '旧纪断章',
      calendarState: time,
      config: { greenLightAllowAliases: false },
      estimateTokens: estimateTextTokens
    }).greenLightKeys,
    ['book:LOST-301']
  );

  // 4. Disabled or 仅图鉴 lost tomes NEVER wake even on direct name/alias mention
  for (const blockedText of ['沉没海图志', '深渊海图', '熄灭星典', '盲星书']) {
    const blockedRes = runVirtualGreenLightTurn({
      catalogRows: catalog.books,
      site: citySite,
      userText: blockedText,
      calendarState: time,
      estimateTokens: estimateTextTokens
    });
    assert.deepEqual(blockedRes.greenLightKeys, [], `"${blockedText}" (codex-only or disabled lost tome) must never wake`);
  }

  // 3. All physical / shop / wild / intent / shelf channels stay 100% locked against lost tomes
  assert.equal(bookCatalogIsPurchasable(activeLost), false);
  assert.deepEqual(bookPoolListShopCandidates(catalog, citySite), []);
  assert.deepEqual(bookPoolListShopCandidates(catalog, wildSite), []);
  for (const mode of ['buy', 'latest', 'pickup']) {
    assert.equal(
      bookPoolRenderShopIntent({
        intent: { entryId: 'LOST-301', mode, requestedAtFloor: 1, active: true },
        catalog,
        site: mode === 'pickup' ? wildSite : citySite,
        calendarState: time
      }),
      ''
    );
  }

  // Full runtime end-to-end check: queueBookShopIntent rejected, forged chat var ignored, shelf excludes lost tome, direct mention injects <world_books>
  const allRows = [...makeBookRows(), ...lostRows];
  const vars = {
    stat_data: {
      世界: { 时间: '复兴纪元488年-03月-01日-星期一-10:00', 地点: '奥古斯提姆帝国-艾瑟嘉德-皇家学院大书库' },
      主角: { 物品栏: [] }
    }
  };
  const bridgeEntries = [];
  const messages = [
    { is_user: true, message: '走进皇家学院大书库，向管理员打听《灰烬残卷》的名字。' }
  ];
  const storageMap = new Map();
  const storage = {
    getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k)
  };
  const h = {
    getVariables: () => vars,
    insertOrAssignVariables: patch => { Object.assign(vars, patch); },
    replaceVariables: next => { for (const k of Object.keys(vars)) delete vars[k]; Object.assign(vars, next); },
    getChatMessages: range => {
      if (range === '0-0') return messages.slice(0, 1);
      if (typeof range === 'number') return messages[range] ? [messages[range]] : [];
      return messages.slice();
    },
    getLastMessageId: () => messages.length - 1,
    getWorldbookNames: () => ['TestLostBooks'],
    getWorldbook: name => name === 'TestLostBooks' ? allRows : bridgeEntries.slice(),
    createOrReplaceWorldbook: (_name, next) => { bridgeEntries.length = 0; bridgeEntries.push(...next); return true; },
    rebindGlobalWorldbooks: () => true,
    getGlobalWorldbookNames: () => ['TestLostBooks'],
    getLocalStorage: () => storage
  };

  const domains = createDomainRegistry();
  domains.registerDomain(createWeatherDomain());
  domains.registerDomain(createBookDomain());
  domains.ingest(allRows);
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry(domains);
  const chatVars = createChatVarVault(h);
  const txHost = chatVars.host;
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = { creature: { entries: [] }, lastSnapshot: null };
  const runtime = createTurnRuntime({
    h: txHost, STATE, domains, injection, pools, coordinator, chatVars,
    environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions: createPhenologyExtensions(),
    prefsStore, readers: createHostReaders(txHost), isActive: () => true, deferRuntimeAttachment: true
  });
  await injection.ensureBridgeWorldbookSlots(h, id => pools.isDomainEnabled(id));
  await runtime.syncLatest(true, { skipCodex: true });

  // Direct alias mention on user turn U=0 injects lost tome into BOOK_INJECTION_SLOT, never into BOOK_SHOP_SLOT
  const bookInjectU0 = vars[BOOK_INJECTION_SLOT.varKey]?.text || '';
  const shopInjectU0 = vars[BOOK_SHOP_SLOT.varKey]?.text || '';
  assert.match(bookInjectU0, /【书籍｜旧纪断章】秘闻禁书-禁忌残卷｜失传/);
  assert.match(bookInjectU0, /旁人\/NPC 默认不识此书/);
  assert.doesNotMatch(bookInjectU0, /弑神真相/);
  assert.doesNotMatch(shopInjectU0, /旧纪断章|失传禁书|沉没海图志|熄灭星典/);

  // queueBookShopIntent rejects buy, latest, and pickup for lost tomes
  assert.equal(runtime.astariaApi.codex.queueBookShopIntent({ entryId: 'LOST-301', mode: 'buy' }).ok, false);
  assert.equal(runtime.astariaApi.codex.queueBookShopIntent({ entryId: 'LOST-301', mode: 'latest' }).ok, false);
  assert.equal(runtime.astariaApi.codex.queueBookShopIntent({ entryId: 'LOST-301', mode: 'pickup' }).ok, false);

  // Even if chat var is manually forged to a lost tome, AI reply floor U+1 must not unlock journal or add it to floor shelf
  vars[BOOK_SHOP_INTENT_KEY] = {
    mode: 'pickup',
    entryId: 'LOST-301',
    id: 'LOST-301',
    name: '旧纪断章',
    requestedAtFloor: 0,
    active: true
  };
  messages.push({
    is_user: false,
    message: '老管理员摇了摇头表示从未听过此名。<world_book_shelf>皇家学院大书库｜《旧纪断章》</world_book_shelf>'
  });
  await runtime.syncLatest(false);
  assert.equal((vars.astaria_domain_book_journal_v1 || []).some(ev => ev.entryId === 'LOST-301'), false);
  const shelf1 = runtime.astariaApi.codex.getFloorBookShelf(1);
  assert.equal(shelf1.items.some(it => it.id === 'LOST-301' || it.infoTier === '失传'), false);
  const parsedTag = bookShelfCardParseTags(messages[1].message)[0];
  assert.deepEqual(bookShelfCardResolveItems(parsedTag, shelf1), []);
});

