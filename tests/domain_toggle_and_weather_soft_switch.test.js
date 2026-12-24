const test = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createInjectionRegistry, BRIDGE_BOOK_NAME } = require('../src/injectionRegistry');
const { createPoolCodexService, createLegacyPoolAdapters } = require('../src/poolCodexService');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createChatVarVault, createSharedPrefsStore, createJsonPreferences, CREATURE_ENABLED_KEY, WEATHER_ENABLED_KEY,
  loadWeatherEnabled, saveWeatherEnabled } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createWeatherDomain, computeWorldWeather } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createBookDomain } = require('../src/bookPool');
const { buildPromptResult } = require('../src/bridge');
const { parseLoreEntries } = require('../src/loreScanner');
const { estimateTextTokens } = require('../src/bridge');
const { memoStorageLoadCodex } = require('../src/memoStorage');

function createFiveDomainFixture({ worldbookRows = [], messages = null, storageInit = {} } = {}) {
  const vars = { astaria_weather_seed: 'wave3-domain-toggle-seed' };
  const store = new Map(Object.entries(storageInit));
  const localStorage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
    removeItem: key => store.delete(key)
  };
  let bridgeBook = [];
  const chatMessages = messages || [
    { is_user: true, message: '观察天气与周围动静。' },
    { is_user: false, message: '晴风拂面，远方似乎有『白银极光』的传闻。' }
  ];
  const rawHost = {
    localStorage,
    getAstariaBackendStorage: () => localStorage,
    getLastMessageId: () => chatMessages.length - 1,
    getChatMessages: range => {
      if (range == null) return chatMessages;
      const m = /^(\d+)-(\d+)$/.exec(String(range));
      if (m) return chatMessages.slice(Number(m[1]), Number(m[2]) + 1);
      const n = Number(range);
      return Number.isInteger(n) && chatMessages[n] ? [chatMessages[n]] : [];
    },
    getVariables: opt => (opt?.type === 'message'
      ? { stat_data: { 世界: { 时间: '复兴纪元489年-1月-15日-星期一-21:00', 地点: '风信子城-市集' } } }
      : vars),
    insertOrAssignVariables: patch => Object.assign(vars, patch),
    getGlobalWorldbookNames: () => (bridgeBook.length > 0 ? ['测试世界书', BRIDGE_BOOK_NAME] : ['测试世界书']),
    getWorldbook: name => (name === BRIDGE_BOOK_NAME ? bridgeBook : worldbookRows),
    createOrReplaceWorldbook: (name, entries) => { if (name === BRIDGE_BOOK_NAME) bridgeBook = entries; }
  };

  const chatVars = createChatVarVault(rawHost);
  const h = chatVars.host;
  const { read: readPref, write: writePref } = createJsonPreferences(localStorage);
  const prefsStore = createSharedPrefsStore(localStorage, {
    modCreature: {
      read: () => readPref(CREATURE_ENABLED_KEY, true) !== false,
      write: value => writePref(CREATURE_ENABLED_KEY, value === true)
    },
    pureChassisMode: { read: () => false, write: () => {} },
    realismMode: { read: () => 'atmosphere', write: () => {} },
    weatherBracket: { read: () => '『』', write: () => {} },
    continentBrief: { read: () => false, write: () => {} },
    subRegionBrief: { read: () => true, write: () => {} },
    occultSystemEnabled: { read: () => true, write: () => {} }
  });

  const environmentExtensions = createEnvironmentExtensionRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  const domains = createDomainRegistry();
  const STATE = {
    catalog: parseLoreEntries([]),
    creature: {
      enabled: prefsStore.get('modCreature'),
      poolModes: {}, mutedIds: [], entries: [], rows: [], unlocked: {},
      fragmentLights: {}, fragmentMode: 'peek', playerTierOverride: null, promptText: ''
    },
    phenology: null,
    lastSnapshot: null
  };

  domains.ingest([], undefined, {
    upsert: [
      createWeatherDomain(),
      createCreatureDomain(),
      createPhenologyDomain(phenologyExtensions, environmentExtensions),
      createMaterialDomain(),
      createBookDomain()
    ]
  });
  const pools = createPoolCodexService(
    domains,
    localStorage,
    createLegacyPoolAdapters(h, STATE.creature, prefsStore, writePref)
  );
  const injection = createInjectionRegistry(domains, id => pools.getPoolPolicy(id).enabled);
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens, phenologyExtensions });
  const runtime = createTurnRuntime({
    h, STATE, chatVars, domains, pools, injection, coordinator,
    environmentExtensions, phenologyExtensions, prefsStore,
    readers: createHostReaders(h), isActive: () => true, deferRuntimeAttachment: true
  });

  return {
    h, vars, store, STATE, domains, pools, injection, runtime, api: runtime.astariaApi,
    getBridgeEntry: varKey => bridgeBook.find(row => row.content.includes(`'${varKey}'`))
  };
}

const SAMPLE_WORLDBOOK = [
  {
    uid: 101,
    comment: '[DLC][天气][白银极光]',
    content: [
      '白银极光:',
      '  大区: 全大陆',
      '  层级: 奇观',
      '  刷新模式: 随机池',
      '  出现时段: 夜晚',
      '  稀有权重: 10',
      '  景象: 夜空垂落银色幕布。',
      '  旅途钩子: 远方地平线泛起淡淡银辉。'
    ].join('\n')
  },
  {
    uid: 102,
    comment: '[DLC][天气][双月微鸣]',
    content: [
      '双月微鸣:',
      '  大区: 全大陆',
      '  层级: 微观',
      '  刷新模式: 随机池',
      '  稀有权重: 10',
      '  景象: 夜风里浮起微弱的银铃余震。'
    ].join('\n')
  },
  {
    uid: 201,
    comment: '[DLC][现象][霜岚回潮]',
    content: [
      '霜岚回潮:',
      '  现象分类: 气候现象',
      '  现象性质: 中性',
      '  显现时机: 寒意·偏高',
      '  现象烈度: 剧烈',
      '  适用大区: 全大陆',
      '  景象: 晚风里浮起一层细密的冰晶雾岚。'
    ].join('\n')
  },
  {
    uid: 301,
    comment: '[DLC][魔物][雾夜灵狐]',
    content: [
      '真名: 雾夜灵狐',
      '生物分类: 野生魔兽',
      '刷新模式: 随机池',
      '体型: 小型',
      '外形: 银白尾尖隐没在雾气里的灵巧狐兽。',
      '栖息地: 全大陆'
    ].join('\n')
  },
  {
    uid: 401,
    comment: '[DLC][材料][霜银苔]',
    content: [
      '霜银苔:',
      '  材料分类: 矿物金属',
      '  品质与层级: 优良',
      '  刷新模式: 按需唤醒',
      '  出现大区: 全大陆',
      '  核心定义: 寒夜凝结于城垣石缝的微光银苔。'
    ].join('\n')
  },
  {
    uid: 501,
    comment: '[DLC][书籍][霜夜观星录]',
    content: [
      '编号: 001',
      '外号: 寒夜星册',
      '状态: 启用',
      '背后的故事: 观星学徒抄录的冬夜手记。',
      '霜夜观星录:',
      '  书籍分类: 文学民俗-歌谣诗集',
      '  信息分级: 公开',
      '  刷新模式: 按需唤醒',
      '  稀有权重: 0.8',
      '  图鉴配图: https://i.ibb.co/demo/frost-book.png',
      '  装帧与版本: 精装本（优良）｜平装本（普通）',
      '  外观特征: 精装本: 蓝布硬封压银线；平装本: 麻纸折装',
      '  出现大区: 全大陆',
      '  核心定义: 记录冬夜星象歌谣的通俗抄本；暗线藏有古观星台坐标。',
      '  正文章节:',
      '    卷一: 霜夜起风时，银弧横过北天。',
      '  阅读收获: 熟悉冬夜观星谚语。'
    ].join('\n')
  }
];

test('天象软开关（方案A）：关闭 weather 保留基础天气预报底盘并清零特殊天象/偶遇/注入与新解锁', async () => {
  const f = createFiveDomainFixture({ worldbookRows: SAMPLE_WORLDBOOK });
  assert.equal(f.api.pool.isDomainEnabled('weather'), true);
  assert.equal(f.api.pool.isDomainEnabled('creature'), true);
  assert.equal(f.api.pool.isDomainEnabled('phenology'), true);
  assert.equal(f.api.pool.isDomainEnabled('material'), true);
  assert.equal(f.api.pool.isDomainEnabled('book'), true);

  await f.api.injection.bindStandaloneBridgeBook();
  // 关闭天象开关不应抛 Weather chassis is always enabled
  await assert.doesNotReject(() => f.api.pool.setDomainEnabled('weather', false));
  assert.equal(f.api.pool.isDomainEnabled('weather'), false);
  assert.equal(f.store.get(WEATHER_ENABLED_KEY), 'false');
  assert.equal(loadWeatherEnabled(f.h), false);

  // 快照仍完整保留基础天气预报底盘（晴阴雨雪、体感、湿风、三日预报）
  const snap = f.STATE.lastSnapshot;
  assert.ok(snap && snap.currentRegion, 'snapshot remains computed');
  assert.equal(snap.specialWeatherEnabled, false);
  assert.ok(snap.currentRegion.base && snap.currentRegion.base.label, 'base weather label remains present');
  assert.ok(Array.isArray(snap.currentRegion.forecast) && snap.currentRegion.forecast.length >= 3, '3-day forecast remains present');
  assert.ok(Array.isArray(snap.forecastNext) && snap.forecastNext.length > 0, 'forecastNext remains present');

  // 特殊天象、局部偶遇、全大陆共鸣、候选池全部清零
  assert.equal(snap.currentRegion.special, null);
  assert.equal(snap.currentSubRegion?.special ?? null, null);
  assert.equal(snap.localSurprise, null);
  assert.deepEqual(snap.globalPhenomena, []);
  assert.deepEqual(snap.currentRegion.candidates, []);
  assert.deepEqual(snap.chasedNames, []);
  for (const row of snap.forecastNext) {
    assert.equal(row.special, undefined, 'forecastNext does not inject special weather when disabled');
    assert.equal(row.localSurprise, undefined, 'forecastNext does not inject local surprise when disabled');
  }

  // 桥接注入槽保持启用，基础天气预报照常输出，但不含特殊天象或 <weather_lore>
  const weatherInject = f.vars.astaria_weather_inject?.text || '';
  assert.ok(weatherInject.includes('<weather_current>'), 'base weather prompt still injected');
  assert.ok(weatherInject.includes(`天色:${snap.currentRegion.base.label}`), 'base weather label in prompt');
  assert.equal(weatherInject.includes('<weather_lore>'), false, 'no <weather_lore> injected');
  assert.equal(weatherInject.includes('大区天象:'), false, 'no macro special weather line');
  assert.equal(weatherInject.includes('局部天象:'), false, 'no local surprise line');
  assert.equal(weatherInject.includes('全大陆共鸣:'), false, 'no global phenomena line');
  assert.equal(f.getBridgeEntry('astaria_weather_inject')?.enabled, true, 'weather chassis bridge entry stays enabled');

  // 关闭期间正文提到『白银极光』不得新增点亮天象图鉴
  const codex = memoStorageLoadCodex(f.h);
  assert.equal(Boolean(codex.unlocked && codex.unlocked['白银极光']), false, 'weather disabled does not unlock bracketed weather in narrative');

  // 图鉴静态目录仍可读
  assert.ok(f.api.domains.getCatalog('weather').all.length >= 2, 'weather static catalog remains browsable');

  // 重新开启天象开关
  await f.api.pool.setDomainEnabled('weather', true);
  assert.equal(f.api.pool.isDomainEnabled('weather'), true);
  assert.equal(f.STATE.lastSnapshot.specialWeatherEnabled, true);
  assert.equal(loadWeatherEnabled(f.h), true);
  saveWeatherEnabled(f.h, false);
  assert.equal(loadWeatherEnabled(f.h), false);
});

test('computeWorldWeather + buildPromptResult 直调也遵守 specialWeatherEnabled=false 契约', () => {
  const catalog = parseLoreEntries(SAMPLE_WORLDBOOK);
  const snapOff = computeWorldWeather({
    seed: 'direct-soft-switch',
    worldTime: '复兴纪元489年-1月-15日-星期一-21:00',
    worldLocation: '风信子城',
    loreCatalog: catalog,
    specialWeatherEnabled: false
  });
  assert.equal(snapOff.specialWeatherEnabled, false);
  assert.ok(snapOff.currentRegion.base.label);
  assert.ok(snapOff.currentRegion.forecast.length >= 3);
  assert.equal(snapOff.currentRegion.special, null);
  assert.equal(snapOff.localSurprise, null);
  assert.deepEqual(snapOff.globalPhenomena, []);
  const res = buildPromptResult(snapOff, { loreCatalog: catalog });
  assert.ok(res.text.includes('<weather_current>'));
  assert.ok(res.text.includes(`天色:${snapOff.currentRegion.base.label}`));
  assert.equal(res.text.includes('<weather_lore>'), false);
  assert.deepEqual(res.fullDeliveredNames, []);
});

test('五域自由开关（weather / creature / phenology / material / book）均可安全关开且清理注入与目录可见', async () => {
  const f = createFiveDomainFixture({
    worldbookRows: SAMPLE_WORLDBOOK,
    messages: [
      { is_user: true, message: '翻找《霜夜观星录》并打听霜银苔和雾夜灵狐。' },
      { is_user: false, message: '夜色里有人提起《霜夜观星录》，城垣边还能见到霜银苔。' }
    ]
  });
  await f.runtime.syncLatest(true);
  assert.equal(f.getBridgeEntry('astaria_weather_inject'), undefined, 'legacy worldbook without merged slots never auto-creates standalone bridge book');
  await f.api.injection.bindStandaloneBridgeBook();

  // 确认书籍冻结 DTO 透传 imageUrl
  const bookCat = f.api.domains.getCatalog('book');
  assert.equal(bookCat.books.length, 1);
  assert.equal(bookCat.books[0].imageUrl, 'https://i.ibb.co/demo/frost-book.png');
  assert.equal(Object.isFrozen(bookCat), true);

  for (const domainId of ['weather', 'creature', 'phenology', 'material', 'book']) {
    await f.api.pool.setDomainEnabled(domainId, false);
    assert.equal(f.api.pool.isDomainEnabled(domainId), false, `${domainId} should be disabled`);
  }

  // 所有子域关闭后：基础天气仍在，其余注入槽清空
  assert.ok((f.vars.astaria_weather_inject?.text || '').includes('<weather_current>'));
  assert.equal(f.vars.astaria_weather_inject?.text.includes('<weather_lore>'), false);
  assert.equal(f.vars.astaria_weather_inject?.text.includes('【现象】'), false);
  assert.equal(f.vars.astaria_creature_inject?.text || '', '');
  assert.equal(f.vars.astaria_book_inject?.text || '', '');
  assert.equal(f.vars.astaria_inject_material?.text || '', '');
  assert.equal(f.STATE.creature.enabled, false);
  assert.equal(f.STATE.phenology?.picked ?? null, null);
  assert.deepEqual(f.STATE.phenology?.bannerItems ?? [], []);
  assert.equal(f.getBridgeEntry('astaria_weather_inject')?.enabled, true);
  assert.equal(f.getBridgeEntry('astaria_creature_inject')?.enabled, false);
  assert.equal(f.getBridgeEntry('astaria_book_inject')?.enabled, false);

  // 全部静态图鉴目录依然可浏览
  for (const domainId of ['weather', 'creature', 'phenology', 'material', 'book']) {
    const cat = f.api.domains.getCatalog(domainId);
    assert.ok(cat && (cat.all?.length || cat.books?.length), `${domainId} static catalog stays readable while disabled`);
  }

  // 逐一重新开启恢复
  for (const domainId of ['weather', 'creature', 'phenology', 'material', 'book']) {
    await f.api.pool.setDomainEnabled(domainId, true);
    assert.equal(f.api.pool.isDomainEnabled(domainId), true, `${domainId} should re-enable`);
  }
  assert.equal(f.STATE.creature.enabled, true);
  assert.equal(f.getBridgeEntry('astaria_creature_inject')?.enabled, true);
  assert.equal(f.getBridgeEntry('astaria_book_inject')?.enabled, true);
});

test('independent plant vs material toggles isolate sampling, green-light, near inspection and legacy saves', async () => {
  const dualRows = [
    ...SAMPLE_WORLDBOOK,
    {
      uid: 402,
      comment: '[DLC][植物][星露蕨]',
      content: [
        '星露蕨:',
        '  植物分类: 奇异植物',
        '  生态频率: 常见',
        '  出现大区: 全大陆',
        '  外观特征: 叶缘凝结淡蓝荧光露珠的林下蕨类。',
        '  核心定义: 夜间散发微弱魔力露光的冷湿蕨类。'
      ].join('\n')
    }
  ];
  const f = createFiveDomainFixture({
    worldbookRows: dualRows,
    messages: [
      { is_user: true, message: '沿城垣石缝寻觅霜银苔，顺路辨认林边星露蕨。' },
      { is_user: false, message: '潮湿的墙根长着『霜银苔』，阴影里摇曳着几株『星露蕨』。' }
    ]
  });
  await f.runtime.syncLatest(true);

  assert.equal(f.api.pool.isDomainEnabled('plant'), true);
  assert.equal(f.api.pool.isDomainEnabled('material'), true);
  assert.equal(f.pools.getPoolPolicy('material').enabled, true);

  // 1) 仅关闭植物：植物采样/蓝灯/近距检定全部关闭，材料蓝灯与胶囊照常运行
  await f.api.pool.setDomainEnabled('plant', false);
  assert.equal(f.api.pool.isDomainEnabled('plant'), false);
  assert.equal(f.api.pool.isDomainEnabled('material'), true);
  assert.equal(f.pools.getPoolPolicy('material').enabled, true, 'material container stays active while materialEnabled is true');
  const matStateNoPlant = f.api.domains.getEvaluatedState('material');
  assert.equal((matStateNoPlant?.plants || []).length, 0, 'plants excluded from sampling when plant is disabled');
  assert.equal(matStateNoPlant?.plantFar ?? null, null, 'plantFar suppressed when plant is disabled');
  assert.ok((matStateNoPlant?.regionalMaterialCapsule?.items || []).length > 0, 'material capsule stays alive');
  const matTextNoPlant = f.vars.astaria_inject_material?.text || '';
  assert.equal(matTextNoPlant.includes('星露蕨'), false, 'disabled plant must not enter virtual green light');
  assert.equal(matTextNoPlant.includes('霜银苔'), true, 'enabled material still enters virtual green light');

  // 2) 重新开启植物并仅关闭材料：材料停发且胶囊清空，植物采样与蓝灯照常运行
  await f.api.pool.setDomainEnabled('plant', true);
  await f.api.pool.setDomainEnabled('material', false);
  assert.equal(f.api.pool.isDomainEnabled('plant'), true);
  assert.equal(f.api.pool.isDomainEnabled('material'), false);
  assert.equal(f.pools.getPoolPolicy('material').enabled, true, 'material container stays active while plantEnabled is true');
  const matStateNoMat = f.api.domains.getEvaluatedState('material');
  assert.ok((matStateNoMat?.plants || []).length > 0, 'plants still sampled when only material is disabled');
  assert.equal((matStateNoMat?.regionalMaterialCapsule?.items || []).length, 0, 'material capsule cleared when material disabled');
  const matTextNoMat = f.vars.astaria_inject_material?.text || '';
  assert.equal(matTextNoMat.includes('霜银苔'), false, 'disabled material must not enter virtual green light');
  assert.equal(matTextNoMat.includes('星露蕨'), true, 'enabled plant still enters virtual green light');

  // 3) 植物与材料双双关闭：整体 material 容器域静默，两者均为 0
  await f.api.pool.setDomainEnabled('plant', false);
  assert.equal(f.api.pool.isDomainEnabled('plant'), false);
  assert.equal(f.api.pool.isDomainEnabled('material'), false);
  assert.equal(f.pools.getPoolPolicy('material').enabled, false, 'material container disables once both plant and material are off');
  const matTextBothOff = f.vars.astaria_inject_material?.text || '';
  assert.equal(matTextBothOff.includes('星露蕨'), false);
  assert.equal(matTextBothOff.includes('霜银苔'), false);

  // 4) 兼容旧存档：仅含 { enabled: false } 无 plantEnabled/materialEnabled 字段时两者同时关闭
  const legacyF = createFiveDomainFixture({
    worldbookRows: dualRows,
    storageInit: { __astaria_domain_material_pool__: JSON.stringify({ enabled: false, modes: {}, mutedIds: [], global: {} }) }
  });
  assert.equal(legacyF.api.pool.isDomainEnabled('plant'), false);
  assert.equal(legacyF.api.pool.isDomainEnabled('material'), false);
  assert.equal(legacyF.pools.getPoolPolicy('material').enabled, false);
});
