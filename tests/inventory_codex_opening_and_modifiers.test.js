'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { extractStatInventoryItems, createHostReaders } = require('../src/hostResolver');
const {
  normalizeAcquiredItemKey,
  extractAcquiredItemsFromMessage,
  buildExactCatalogNames,
  matchAcquiredLoreEntries
} = require('../src/dossierParser');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createWeatherDomain } = require('../src/engine');
const { createPhenologyDomain } = require('../src/phenology');
const { createCreatureDomain } = require('../src/creaturePool');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createBookDomain, bookPoolListShopCandidates } = require('../src/bookPool');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createChatVarVault, createUiLayoutVault, createSharedPrefsStore } = require('../src/storageAdapter');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { creatureLitKeys, replayCreatureJournal, creatureDisclosureState } = require('../src/creatureJournal');
const { createBookCodexPage } = require('../src/ui/pages/bookCodexPage');

const ROOT = path.resolve(__dirname, '..');
const WB_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'worldbooks', '世界的世界书.json'), 'utf8'));
const MONSTER_WB_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', '命定拓展-魔兽拓展_已配图.json'), 'utf8'));

function makeExtraMonsterRows() {
  return [
    {
      uid: 9901,
      name: '[DLC][魔物][史莱姆]',
      comment: '[DLC][魔物][史莱姆]',
      content: [
        '编号: 901',
        '状态: 启用',
        '史莱姆:',
        '  生物分类: 元素生物-凝胶种',
        '  生命层级: 第一层级',
        '  核心定义: 最基础的魔力凝胶团。',
        '  外观特征: 半透明弹软的果冻状圆团。',
        '  体型: 小型',
        '  出现地貌: 森林、草原',
        '  出现大区: 全大陆',
        '  材料与信物:',
        '    史莱姆凝胶: 普通｜粘稠的炼金基础胶质。'
      ].join('\n'),
      enabled: true
    },
    {
      uid: 9902,
      name: '[DLC][魔物][烈焰魔狼]',
      comment: '[DLC][魔物][烈焰魔狼]',
      content: [
        '编号: 902',
        '状态: 启用',
        '烈焰魔狼:',
        '  生物分类: 自然魔物-野兽',
        '  生命层级: 第三层级',
        '  核心定义: 鬃毛燃着赤焰的荒原掠食狼。',
        '  外观特征: 赤红皮毛与火星四溅的狼吻。',
        '  体型: 中型',
        '  出现地貌: 草原、火山',
        '  出现大区: 全大陆',
        '  材料与信物:',
        '    烈焰魔狼牙: 优良｜滚烫的弯钩狼牙。'
      ].join('\n'),
      enabled: true
    },
    {
      uid: 9904,
      name: '[DLC][材料][虹冠羽]',
      comment: '[DLC][材料][虹冠羽]',
      content: [
        '编号: 904',
        '背后的故事: “折射七彩微光的华丽冠羽。”',
        '虹冠羽:',
        '  材料分类: 炼金素材-羽翎',
        '  品质与层级: 优良',
        '  性质与神秘学定性: 轻灵 · 虹彩（对应金曜·潜日星）',
        '  核心定义: 高山彩禽褪落的七彩尾羽，轻盈坚韧',
        '  外观特征: 羽轴轻盈如银丝，羽瓣流转虹彩',
        '  出现大区: 全大陆',
        '  出现子区: 无',
        '  出现城市/区域: 无',
        '  出现地貌: 山地、森林',
        '  获取与保存方式: 高山林地拾取后干燥封存',
        '  特性与用途:',
        '    轻身附魔: 制箭与轻灵饰品'
      ].join('\n'),
      enabled: true
    }
  ];
}

function loadAllTestWorldbookRows() {
  const wbEntries = Object.values(WB_JSON.entries || {}).map(e => ({
    ...e,
    name: e.name || e.comment || '',
    enabled: e.disable !== true && e.enabled !== false
  }));
  const monsterEntries = Object.values(MONSTER_WB_JSON.entries || {}).map(e => ({
    ...e,
    name: e.name || e.comment || '',
    enabled: e.disable !== true && e.enabled !== false
  }));
  return { wbEntries, monsterEntries: [...monsterEntries, ...makeExtraMonsterRows()] };
}

function createFullTestHarness({ initialStatData = {}, initialChatVars = {}, initialMessages = [] } = {}) {
  const { wbEntries, monsterEntries } = loadAllTestWorldbookRows();
  const allRows = [...wbEntries, ...monsterEntries];
  const statData = structuredClone(initialStatData);
  const chatVarBag = structuredClone(initialChatVars);
  const messages = initialMessages.map((m, idx) => ({ message_id: idx, is_system: false, ...m }));
  const storageMap = new Map();
  const storage = {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k)
  };
  let writeCalls = 0;
  const rawHost = {
    getVariables(opts) {
      if (opts && opts.type === 'message') return { stat_data: statData };
      return { ...chatVarBag, stat_data: statData };
    },
    insertOrAssignVariables(patch) {
      assert.ok(!Object.prototype.hasOwnProperty.call(patch || {}, 'stat_data'), 'stat_data must remain strictly read-only');
      writeCalls++;
      Object.assign(chatVarBag, patch);
      return chatVarBag;
    },
    replaceVariables(next) {
      if (next && Object.prototype.hasOwnProperty.call(next, 'stat_data')) {
        assert.deepEqual(next.stat_data, statData, 'stat_data must never be mutated via replaceVariables');
      }
      writeCalls++;
      for (const k of Object.keys(chatVarBag)) delete chatVarBag[k];
      for (const [k, v] of Object.entries(next || {})) {
        if (k !== 'stat_data') chatVarBag[k] = v;
      }
      return chatVarBag;
    },
    getChatMessages(range) {
      if (range === '0-0') return messages.slice(0, 1);
      if (typeof range === 'number') return messages[range] ? [messages[range]] : [];
      if (typeof range === 'string' && /^\d+-\d+$/.test(range)) {
        const [a, b] = range.split('-').map(Number);
        return messages.slice(a, b + 1);
      }
      return messages.slice();
    },
    getLastMessageId: () => messages.length - 1,
    getWorldbookNames: () => ['世界的世界书', '命定拓展-魔兽拓展_已配图'],
    getGlobalWorldbookNames: () => ['世界的世界书', '命定拓展-魔兽拓展_已配图'],
    getCharWorldbookNames: () => ({ primary: null, additional: [] }),
    getChatWorldbookName: () => null,
    getWorldbook: name => (
      name === '世界的世界书' ? wbEntries
        : name === '命定拓展-魔兽拓展_已配图' ? monsterEntries
          : []
    ),
    rebindGlobalWorldbooks: () => true,
    getLocalStorage: () => storage,
    SillyTavern: { chat: messages, getContext: () => ({ chat: messages, chatId: 'inv-codex-test' }) }
  };

  const domains = createDomainRegistry();
  domains.registerDomain(createWeatherDomain());
  domains.registerDomain(createCreatureDomain());
  domains.registerDomain(createPhenologyDomain());
  domains.registerDomain(createMaterialDomain());
  domains.registerDomain(createBookDomain());
  domains.ingest(allRows);

  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry(domains);
  const chatVars = createChatVarVault(rawHost);
  const txHost = chatVars.host;
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = {
    creature: {
      enabled: true,
      entries: domains.getCatalog('creature')?.all || [],
      poolModes: {},
      mutedIds: [],
      unlocked: {},
      fragmentLights: {},
      woken: [],
      encountered: new Set()
    },
    lastSnapshot: null
  };
  const readers = createHostReaders(txHost);
  const runtime = createTurnRuntime({
    h: txHost,
    STATE,
    domains,
    injection,
    pools,
    coordinator,
    chatVars,
    environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions: {},
    prefsStore,
    readers,
    isActive: () => true,
    deferRuntimeAttachment: true
  });

  return {
    statData,
    vars: chatVarBag,
    messages,
    domains,
    pools,
    chatVars,
    readers,
    STATE,
    runtime,
    getWriteCalls: () => writeCalls
  };
}

test('modifier-prefixed full-name matcher matrix, variant isolation & cross-domain exact avoidance', () => {
  const { wbEntries, monsterEntries } = loadAllTestWorldbookRows();
  const domains = createDomainRegistry();
  domains.registerDomain(createCreatureDomain());
  domains.registerDomain(createMaterialDomain());
  domains.registerDomain(createBookDomain());
  domains.ingest([...wbEntries, ...monsterEntries]);

  const books = domains.getCatalog('book').books;
  const creatures = domains.getCatalog('creature').all;
  const materials = domains.getCatalog('material').all;

  const historyTome = books.find(b => b.name === '岁月史书');
  assert.ok(historyTome, 'real worldbook must contain 岁月史书');
  assert.equal(historyTome.infoTier, '失传');
  assert.ok(historyTome.hiddenSummary, '岁月史书 must split semicolon hiddenSummary');

  const exactCatalogNames = buildExactCatalogNames([
    creatures,
    materials,
    books,
    [{ name: '魔晶史莱姆' }]
  ]);

  // 1. Positive book hits
  for (const bagItem of [
    '岁月史书',
    '《岁月史书》',
    '残破的岁月史书',
    '残破的《岁月史书》×1',
    '岁月史书（残破）'
  ]) {
    const hits = matchAcquiredLoreEntries([bagItem], books, { domain: 'book', exactCatalogNames });
    assert.deepEqual(hits.map(e => e.name), ['岁月史书'], `expected book hit for "${bagItem}"`);
  }

  // 2. Positive creature hits (2-char 林鹿 with explicit 的, 3-char 史莱姆)
  for (const [bagItem, expected] of [
    ['一只受伤的林鹿', '林鹿'],
    ['被封印的史莱姆', '史莱姆']
  ]) {
    const hits = matchAcquiredLoreEntries([bagItem], creatures, { domain: 'creature', exactCatalogNames });
    assert.deepEqual(hits.map(e => e.name), [expected], `expected creature hit for "${bagItem}"`);
  }

  // 3. Negative book rejections (pages, imitations, blacklisted parens, fake prefixes)
  const badBookItems = [
    '岁月史书的残页',
    '《岁月史书》仿本',
    '岁月史书（残页）',
    '岁月史书（仿本）',
    '仿制岁月史书'
  ];
  assert.deepEqual(
    matchAcquiredLoreEntries(badBookItems, books, { domain: 'book', exactCatalogNames }).map(e => e.name),
    []
  );

  // 4. Negative creature rejections (drops/parts, woodcarving, cooked food, plush/doll parens, book guillemets)
  const badCreatureItems = [
    '史莱姆凝胶',
    '烈焰魔狼牙',
    '木雕林鹿',
    '烤林鹿',
    '史莱姆（玩偶）',
    '《如何饲养海雾豚》'
  ];
  assert.deepEqual(
    matchAcquiredLoreEntries(badCreatureItems, creatures, { domain: 'creature', exactCatalogNames }).map(e => e.name),
    []
  );

  // 5. Variant isolation: 金海雾豚 & 受伤的金海雾豚 must ONLY match 金海雾豚, never 海雾豚
  assert.ok(creatures.some(c => c.name === '海雾豚') && creatures.some(c => c.name === '金海雾豚'));
  assert.deepEqual(
    matchAcquiredLoreEntries(['金海雾豚'], creatures, { domain: 'creature', exactCatalogNames }).map(e => e.name),
    ['金海雾豚']
  );
  assert.deepEqual(
    matchAcquiredLoreEntries(['受伤的金海雾豚'], creatures, { domain: 'creature', exactCatalogNames }).map(e => e.name),
    ['金海雾豚']
  );

  // 6. Cross-domain exact name avoidance
  assert.deepEqual(
    matchAcquiredLoreEntries(['魔晶史莱姆'], creatures, { domain: 'creature', exactCatalogNames }).map(e => e.name),
    []
  );
});

test('Floor 0 opening with valid 世界.时间 unlocks 4 inventory domains while keeping hiddenSummary masked & weather/memo untouched', async () => {
  const harness = createFullTestHarness({
    initialStatData: {
      世界: {
        时间: '复兴纪元489年-08月-24日-星期二-09:30',
        地点: '伯伦斯·雾晶-雾晶港湾与照雾台地-雾晶港'
      },
      主角: {
        背包: {
          '《岁月史书》': 1,
          '抓来的小海雾豚': 1,
          '新鲜的颠茄': 1,
          '虹冠羽': 1
        }
      }
    },
    initialMessages: [
      {
        is_user: false,
        message: '海风吹拂着雾晶港码头，【林鹿】与【海雾豚】出现在背景故事里。'
      }
    ]
  });

  assert.equal(harness.readers.hasPlayerStartedStory(0), false, 'Floor 0 must have hasPlayerStartedStory(0) === false');
  await harness.runtime.syncLatest(true, { coldStart: true });
  const api = harness.runtime.astariaApi;

  // 1. Book: 《岁月史书》 surface unlocked, readApplied empty, hiddenSummary still masked in bookCodexPage, excluded from readEligibleIds/shop
  const books = harness.domains.getCatalog('book').books;
  const tome = books.find(b => b.name === '岁月史书');
  const bookCodex = api.codex.getDomainCodex('book');
  assert.ok(bookCodex.unlocked[tome.id], '岁月史书 must unlock on Floor 0');
  const bookJournal = harness.pools.replay('book', harness.pools.readJournal('book', harness.vars, 0));
  assert.deepEqual(bookJournal.readApplied, {}, 'readApplied must stay empty');

  const bookPage = createBookCodexPage({});
  const article = bookPage.units.article({
    selectedEntry: tome,
    curKey: tome.id,
    codex: bookCodex,
    occultEnabled: true,
    canUseBookShop: true,
    activeBookShopIntent: null
  }, {});
  assert.equal(article.title, '岁月史书');
  assert.ok(article.dossierHtml.includes(tome.publicSummary.slice(0, 12)), 'publicSummary must be visible');
  assert.equal(article.dossierHtml.includes(tome.hiddenSummary.slice(0, 12)), false, 'hiddenSummary plaintext must stay masked');
  assert.match(article.dossierHtml, /data-aw-book-mask="hiddenSummary"/, 'hiddenSummary mask button must remain active');
  const shelf0 = api.codex.getFloorBookShelf(0);
  assert.equal(shelf0.readEligibleIds.includes(tome.id), false, 'lost_tome must not enter readEligibleIds');
  assert.equal(bookPoolListShopCandidates(harness.domains.getCatalog('book'), { gateMode: 'city', biomes: ['town'] }).some(b => b.id === tome.id), false);

  // 2. Creature: 海雾豚 unlocked name + imageUnmasked + appearance ONLY; prose-only 【林鹿】 on Floor 0 stays locked!
  const creatures = harness.domains.getCatalog('creature').all;
  const dolphin = creatures.find(c => c.name === '海雾豚');
  const deer = creatures.find(c => c.name === '林鹿');
  const creatureCodex = api.codex.getDomainCodex('creature');
  assert.ok(creatureCodex.unlocked[dolphin.codexId], '海雾豚 name must unlock on Floor 0');
  assert.equal(creatureCodex.unlocked[deer.codexId], undefined, 'Floor 0 greeting prose 【林鹿】 must NOT unlock');
  assert.equal(creatureCodex.imageUnmasked[dolphin.codexId], true, '海雾豚 illustration must unmask');
  assert.equal(creatureCodex.manualUnlocked[dolphin.codexId], undefined, 'must not pollute manualUnlocked');
  assert.equal(harness.STATE.creature.encountered.has(dolphin.codexId), false, 'must not report wild encountered on Floor 0');
  const litKeys = creatureLitKeys(creatureCodex.fragmentLights[dolphin.codexId]);
  assert.deepEqual(litKeys, ['appearance'], 'only appearance fragment should light from inventory capture');

  // 3. Plant: 颠茄 (alias of 暗影颠茄 in real worldbook) unlocked name + imageUnmasked + appearance & growth ONLY
  const plants = harness.domains.getCatalog('material').plants;
  const belladonna = plants.find(p => p.name === '颠茄' || p.aliases?.includes('颠茄'));
  assert.ok(belladonna, '颠茄 exists in catalog');
  const belladonnaKey = belladonna.entryId || belladonna.id;
  const plantCodex = api.codex.getDomainCodex('plant');
  assert.ok(plantCodex.unlocked[belladonnaKey], '颠茄 must unlock on Floor 0');
  assert.equal(plantCodex.imageUnmasked[belladonnaKey], true, '颠茄 illustration must unmask');
  assert.deepEqual(Object.keys(plantCodex.sectionFloors[belladonnaKey] || {}).sort(), ['appearance', 'growth']);

  // 4. Material: 虹冠羽 static full unlock
  const materials = harness.domains.getCatalog('material').materials;
  const feather = materials.find(m => m.name === '虹冠羽');
  assert.ok(feather, '虹冠羽 exists in catalog');
  const featherKey = feather.entryId || feather.id;
  const matCodex = api.codex.getDomainCodex('material');
  assert.ok(matCodex.unlocked[featherKey], '虹冠羽 must unlock on Floor 0');

  // 5. Floor 0 weather/phenology codex & memo must stay 0 writes
  assert.equal(harness.vars.astaria_weather_codex, undefined, 'Floor 0 must not write weather/phenology codex');
  assert.equal(harness.vars.astaria_weather_memo, undefined, 'Floor 0 must not auto-mint memo');

  // 6. Advancing to Floor 4 where items are consumed/removed from bag keeps codex unlocked
  harness.messages.push(
    { message_id: 1, is_user: true, is_system: false, message: '继续出发。' },
    { message_id: 2, is_user: false, is_system: false, message: '走了几步。' },
    { message_id: 3, is_user: true, is_system: false, message: '把东西都收好或用掉。' },
    { message_id: 4, is_user: false, is_system: false, message: '一切平静。' }
  );
  harness.statData.主角.背包 = {
    '《岁月史书》': 0,
    '抓来的小海雾豚': { 数量: 0 }
  };
  await harness.runtime.syncLatest(false);
  assert.ok(api.codex.getDomainCodex('book').unlocked[tome.id], 'consumed/stored book remains unlocked in codex');
  assert.ok(api.codex.getDomainCodex('creature').unlocked[dolphin.codexId], 'released creature remains unlocked in codex');
  assert.ok(api.codex.getDomainCodex('plant').unlocked[belladonnaKey], 'consumed plant remains unlocked in codex');
  assert.ok(api.codex.getDomainCodex('material').unlocked[featherKey], 'consumed material remains unlocked in codex');
});

test('Floor 0 timeProvisional=true: zero writes when unmatched, full 4-domain unlock when matched, plus 主角.物品栏 fallback', async () => {
  // Part A: Unmatched bag in timeProvisional=true -> strictly 0 host variable writes (even across Floor 0 swipe)
  const unmatchedHarness = createFullTestHarness({
    initialStatData: {
      主角: {
        背包: { 铁剑: 1, 干粮: 3, 金币: 50 }
      }
    },
    initialMessages: [
      { is_user: false, swipe_id: 0, message: '你在一间陌生的旅店醒来。' }
    ]
  });
  await unmatchedHarness.runtime.syncLatest(true, { coldStart: true });
  assert.equal(unmatchedHarness.STATE.lastSnapshot?.timeProvisional, true);
  assert.equal(unmatchedHarness.getWriteCalls(), 0, 'unmatched provisional Floor 0 must perform 0 variable writes');

  unmatchedHarness.messages[0] = { message_id: 0, is_system: false, is_user: false, swipe_id: 1, message: '另一段没有日期的开场白。' };
  await unmatchedHarness.runtime.syncLatest(false);
  assert.equal(unmatchedHarness.getWriteCalls(), 0, 'swiping unmatched provisional Floor 0 must still perform 0 writes');

  // Part B: Matched bag via 主角.物品栏 fallback in timeProvisional=true -> unlocks immediately & hydrates STATE.creature
  const matchedHarness = createFullTestHarness({
    initialStatData: {
      主角: {
        物品栏: ['《岁月史书》', '抓来的小海雾豚', '新鲜的颠茄', '虹冠羽']
      }
    },
    initialMessages: [
      { is_user: false, swipe_id: 0, message: '你背着行囊站在港口，尚未确认今日历法。' }
    ]
  });

  assert.deepEqual(
    extractStatInventoryItems(matchedHarness.statData),
    ['《岁月史书》', '抓来的小海雾豚', '新鲜的颠茄', '虹冠羽']
  );
  assert.deepEqual(
    extractAcquiredItemsFromMessage('<UpdateVariable><JSONPatch>[{"op":"add","path":"/主角/物品栏/虹冠羽","value":{"数量":1}}]</JSONPatch></UpdateVariable>'),
    ['虹冠羽']
  );

  await matchedHarness.runtime.syncLatest(true, { coldStart: true });
  assert.equal(matchedHarness.STATE.lastSnapshot?.timeProvisional, true);
  assert.ok(matchedHarness.getWriteCalls() > 0);

  const api = matchedHarness.runtime.astariaApi;
  const tome = matchedHarness.domains.getCatalog('book').books.find(b => b.name === '岁月史书');
  const dolphin = matchedHarness.domains.getCatalog('creature').all.find(c => c.name === '海雾豚');
  const belladonna = matchedHarness.domains.getCatalog('material').plants.find(p => p.name === '颠茄' || p.aliases?.includes('颠茄'));
  const feather = matchedHarness.domains.getCatalog('material').materials.find(m => m.name === '虹冠羽');
  const belladonnaKey = belladonna.entryId || belladonna.id;
  const featherKey = feather.entryId || feather.id;

  assert.ok(api.codex.getDomainCodex('book').unlocked[tome.id]);
  assert.ok(api.codex.getDomainCodex('creature').unlocked[dolphin.codexId], 'STATE.creature must stay hydrated in standby');
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[dolphin.codexId], true);
  assert.deepEqual(creatureLitKeys(api.codex.getDomainCodex('creature').fragmentLights[dolphin.codexId]), ['appearance']);
  assert.ok(api.codex.getDomainCodex('plant').unlocked[belladonnaKey]);
  assert.ok(api.codex.getDomainCodex('material').unlocked[featherKey]);
});

test('Floor 3 capture rollbackAfterFloor(2) & same-floor Swipe reroll revoke inventory unlocks cleanly', async () => {
  const harness = createFullTestHarness({
    initialStatData: {
      世界: {
        时间: '复兴纪元489年-05月-10日-星期一-10:00',
        地点: '精灵王庭-世界树地区-霜叶之森'
      },
      主角: {
        背包: {}
      }
    },
    initialMessages: [
      { is_user: false, swipe_id: 0, message: '踏入霜叶之森。' },
      { is_user: true, message: '四处探索。' },
      { is_user: false, swipe_id: 0, message: '林间风声沙沙。' }
    ]
  });

  await harness.runtime.syncLatest(true);
  const api = harness.runtime.astariaApi;
  const deer = harness.domains.getCatalog('creature').all.find(c => c.name === '林鹿');
  const slime = harness.domains.getCatalog('creature').all.find(c => c.name === '史莱姆');
  const tome = harness.domains.getCatalog('book').books.find(b => b.name === '岁月史书');
  assert.equal(api.codex.getDomainCodex('creature').unlocked[deer.codexId], undefined);

  // Floor 3 (user) -> wait: let's make capture happen on Floor 3 (if Floor 0=ai, Floor 1=user, Floor 2=ai -> Floor 3=user or Floor 2=user/Floor 3=ai; let's test capture right on Floor 3!)
  harness.messages[1] = { message_id: 1, is_system: false, is_user: true, message: '往林子深处走。' };
  harness.messages[2] = { message_id: 2, is_system: false, is_user: true, message: '救助那只小鹿并查看古卷。' };
  await harness.runtime.syncLatest(false, { skipCodex: true });

  harness.messages.push({
    message_id: 3,
    is_system: false,
    is_user: false,
    swipe_id: 0,
    message: '你将受伤的小鹿抱进怀里。'
  });
  harness.statData.主角.背包 = {
    '一只受伤的林鹿': 1,
    '被封印的史莱姆': 1,
    '残破的岁月史书': 1
  };
  await harness.runtime.syncLatest(false);

  assert.ok(api.codex.getDomainCodex('creature').unlocked[deer.codexId], '林鹿 unlocked at floor 3');
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[deer.codexId], true);
  assert.ok(api.codex.getDomainCodex('creature').unlocked[slime.codexId], '史莱姆 unlocked at floor 3');
  assert.ok(api.codex.getDomainCodex('book').unlocked[tome.id], '岁月史书 unlocked at floor 3');

  // Verify creatureDisclosureState cutoff replay directly at floor 3 vs cutoff 2
  const journalEvents = harness.vars.astaria_creature_journal;
  const discAt3 = creatureDisclosureState(journalEvents, [deer], 3);
  assert.equal(discAt3[deer.codexId]?.unlockedFloor, 3);
  assert.equal(discAt3[deer.codexId]?.imageUnmaskedFloor, 3);
  assert.equal(discAt3[deer.codexId]?.sectionFloors?.appearance, 3);
  const discAt2 = creatureDisclosureState(journalEvents, [deer], 2);
  assert.equal(discAt2[deer.codexId], undefined);

  // 1. Same-floor Swipe reroll on Floor 3: new swipe only has 林鹿 (no 史莱姆, no 岁月史书)
  harness.messages[3] = {
    message_id: 3,
    is_system: false,
    is_user: false,
    swipe_id: 1,
    message: '你只抱起了那只受伤的小鹿，周围并没有古卷或凝胶。'
  };
  harness.statData.主角.背包 = {
    '一只受伤的林鹿': 1
  };
  await harness.runtime.syncLatest(false);

  assert.ok(api.codex.getDomainCodex('creature').unlocked[deer.codexId], '林鹿 kept in new swipe');
  assert.equal(api.codex.getDomainCodex('creature').unlocked[slime.codexId], undefined, '史莱姆 revoked on swipe reroll');
  assert.equal(api.codex.getDomainCodex('book').unlocked[tome.id], undefined, '岁月史书 revoked on swipe reroll');

  // 2. Floor deletion / rollbackAfterFloor(2): rewind chat to floor 2 (before Floor 3 capture)
  harness.messages.splice(3);
  harness.statData.主角.背包 = {};
  harness.chatVars.run(() => {
    harness.pools.rollbackAfterFloor(harness.chatVars, 2, {
      creatureEntries: harness.domains.getCatalog('creature').all,
      replayCreature: replayCreatureJournal
    });
  });
  await harness.runtime.syncLatest(false);

  assert.equal(api.codex.getDomainCodex('creature').unlocked[deer.codexId], undefined, '林鹿 unlocked state fully rolled back');
  assert.equal(api.codex.getDomainCodex('creature').imageUnmasked[deer.codexId], undefined, '林鹿 imageUnmasked fully rolled back');
  assert.equal(api.codex.getDomainCodex('creature').fragmentLights[deer.codexId], undefined, '林鹿 fragmentLights fully rolled back');
  assert.equal(normalizeAcquiredItemKey('岁月史书（仿本）'), '岁月史书(仿本)');
});
