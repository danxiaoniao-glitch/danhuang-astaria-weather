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
