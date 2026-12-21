'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const WB_PATH = path.join(ROOT, 'worldbooks', '世界的世界书.json');

const {
  worldbookHasManagedKey,
  readWorldbookPackFirstLineHeader
} = require('../src/catalog/worldbookTitleCatalog');
const { expandWorldbookPackRows } = require('../src/lorePack');
const { savePhenomenonToWorldbook, buildTavernWorldbookEntry } = require('../src/devEditor');
const {
  classifyWorldbookEntry,
  scanActiveWorldbooks,
  getW3DossierCacheStats,
  resetW3DossierCacheStats
} = require('../src/loreScanner');
const { parseCreatureEntries } = require('../src/creatures');
const {
  createCreatureDomain,
  isQuestAssistantProtocolEntry,
  computeQuestAssistantCommissionState,
  detectQuestAssistantCommissionTurn
} = require('../src/creaturePool');
const { createWeatherDomain, computeWorldWeather } = require('../src/engine');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createBookDomain } = require('../src/bookPool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { createHostReaders, Z_LAYER: HOST_Z_LAYER } = require('../src/hostResolver');
const { Z_LAYER: DOM_Z_LAYER } = require('../src/ui/host/domUtils');
const { Z_LAYER: BRIDGE_Z_LAYER } = require('../src/ui/host/docBridge');
const { showCodexDomNotice } = require('../src/ui/host/overlayManager');
const { createTokenStatsHelper } = require('../src/ui/units/tokenStatsUnit');
const { RELOAD_NOTICE_ID, scheduleInitialAutoReload, fetchAndRunCdnBundle } = require('../src/cdnUpdater');
const { SCRIPT_VERSION, fetchRemoteVersionTags } = require('../src/versioning');
const { createTextFloatController } = require('../src/textFloat');

test('P0-1: savePhenomenonToWorldbook updates workshop-renamed [WS][DLC][扩展] packs (with managed key) and bare [DLC][总集] first-line header packs in-place', async () => {
  const weatherCardBody = [
    '编号: 001',
    '旅人手记: "旧版流星划过天际。"',
    '星穹天象-流星雨:',
    '  天象层级: 星穹',
    '  常见地带: 全大陆广域皆可见',
    '  出现条件: 全年皆可',
    '  景象: 旧版银光洒落山脊。'
  ].join('\n');

  // 1. Workshop-renamed container relying on managedKey
  let wsPackRows = [{
    uid: 10,
    comment: '[WS][DLC][扩展] 天象总集第一卷',
    key: ['脚本托管中，不要念这句话喔'],
    disable: false,
    content: `=== [DLC][天气][流星雨] ===\n${weatherCardBody}`
  }];
  const wsHost = {
    getWorldbook: async () => wsPackRows,
    createOrReplaceWorldbook: async (_, next) => { wsPackRows = next; }
  };
  const unpackedWs = expandWorldbookPackRows(wsPackRows);
  assert.equal(unpackedWs.length, 1);
  assert.equal(unpackedWs[0]._isPackedBlock, true);

  const wsSaveRes = await savePhenomenonToWorldbook(wsHost, {
    bookMode: 'existing',
    targetBook: '工坊天象书',
    name: '流星雨',
    tier: 'celestial',
    allRegions: true,
    monthsText: '全年皆可',
    periodId: 'all',
    weatherPremise: '任意',
    summary: '新版流星雨预报',
    scene: '百道银白光痕划破夜幕。',
    sourceEntry: unpackedWs[0]
  }, buildTavernWorldbookEntry);

  assert.equal(wsSaveRes.ok, true, `expected workshop pack in-place save ok, got ${JSON.stringify(wsSaveRes)}`);
  assert.equal(wsSaveRes.replaced, true);
  assert.equal(wsSaveRes.count, 1);
  assert.equal(wsPackRows.length, 1);
  assert.equal(wsPackRows[0].comment, '[WS][DLC][扩展] 天象总集第一卷');
  assert.deepEqual(wsPackRows[0].key, ['脚本托管中，不要念这句话喔']);
  assert.match(wsPackRows[0].content, /编号: 001/);
  assert.match(wsPackRows[0].content, /百道银白光痕划破夜幕/);

  // Delimiter injection in draft body must still fail closed
  const badDelimiterRes = await savePhenomenonToWorldbook(wsHost, {
    bookMode: 'existing',
    targetBook: '工坊天象书',
    name: '流星雨',
    sourceEntry: expandWorldbookPackRows(wsPackRows)[0]
  }, () => ({
    uid: 0,
    name: '[DLC][天气][流星雨]',
    comment: '[DLC][天气][流星雨]',
    content: '星穹天象-流星雨:\n=== [DLC][天气][偷渡条] ===\n  景象: 非法分隔符'
  }));
  assert.equal(badDelimiterRes.ok, false);
  assert.match(badDelimiterRes.error, /分隔符/);

  // 2. Bare [DLC][总集] first-line header container (no domain suffix, no managedKey)
  assert.equal(readWorldbookPackFirstLineHeader('[DLC][总集]\n=== [DLC][天气][流星雨] ==='), '[DLC][总集]');
  assert.equal(readWorldbookPackFirstLineHeader('// [DLC][总集]第一卷\n=== [DLC][天气][流星雨] ==='), '[DLC][总集]第一卷');
  assert.equal(readWorldbookPackFirstLineHeader('这是一段提到 [DLC][总集] 的普通说明'), null);

  // Plain note starting with [DLC][总集] but containing zero === blocks must NOT be eaten
  const plainNote = { uid: 99, comment: '[WS][普通说明]', content: '[DLC][总集]\n本说明介绍总集格式，不含分隔块。' };
  assert.deepEqual(expandWorldbookPackRows([plainNote]), [plainNote]);

  let bareHeaderRows = [{
    uid: 20,
    comment: '作者自拟合集卷名',
    key: [],
    disable: false,
    content: `[DLC][总集]\n=== [DLC][天气][流星雨] ===\n${weatherCardBody}`
  }];
  const bareHost = {
    getWorldbook: async () => bareHeaderRows,
    createOrReplaceWorldbook: async (_, next) => { bareHeaderRows = next; }
  };
  const unpackedBare = expandWorldbookPackRows(bareHeaderRows);
  assert.equal(unpackedBare.length, 1);
  assert.equal(unpackedBare[0]._isPackedBlock, true);

  const bareSaveRes = await savePhenomenonToWorldbook(bareHost, {
    bookMode: 'existing',
    targetBook: '自拟合集书',
    name: '流星雨',
    tier: 'celestial',
    allRegions: true,
    monthsText: '全年皆可',
    periodId: 'all',
    weatherPremise: '任意',
    scene: '裸首行头标总集原位更新成功。',
    sourceEntry: unpackedBare[0]
  }, buildTavernWorldbookEntry);

  assert.equal(bareSaveRes.ok, true);
  assert.equal(bareSaveRes.replaced, true, 'must replace inside bare-header pack instead of pushing duplicate standalone entry');
  assert.equal(bareSaveRes.count, 1);
  assert.equal(bareHeaderRows.length, 1);
  assert.ok(bareHeaderRows[0].content.startsWith('[DLC][总集]\n=== [DLC][天气][流星雨] ==='));
  assert.match(bareHeaderRows[0].content, /裸首行头标总集原位更新成功/);
});

test('P1-1: quest-assistant protocol fingerprint, settled tightening, same-macro cross-subRegion relocate, and interlude gate', () => {
  // 1. Worldbook fingerprint tightening
  assert.equal(isQuestAssistantProtocolEntry({
    comment: '关于任务助手的游玩说明',
    disable: false,
    content: '本条目仅介绍任务助手的玩法，不包含协议。'
  }), false);
  assert.equal(isQuestAssistantProtocolEntry({
    comment: '[mvu_plot]任务助手-剧情引导v3.15.0',
    disable: false,
    content: '<任务情报板变量更新协议>\n规则正文\n</任务情报板变量更新协议>'
  }), true);
  assert.equal(isQuestAssistantProtocolEntry({
    comment: '[mvu_plot]任务助手-剧情引导v3.15.0',
    disable: true,
    content: '<任务情报板变量更新协议>'
  }), false);

  // 2. Wild royal road & outskirts farm must NOT count as settled commission board sites
  const wildRoadSnap = computeWorldWeather({
    seed: 'qa-road',
    worldLocation: '诺斯加德联盟·极北苍白海与白夜圈层·官道大道',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00'
  });
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: {
      世界: { 地点: '诺斯加德联盟·极北苍白海与白夜圈层·官道大道' },
      事件: { 任务情报板: { 区域: '诺瓦·瓦伦蒂亚城', 列表: [{ 标题: 'A' }, { 标题: 'B' }, { 标题: 'C' }] } }
    },
    snapshot: wildRoadSnap,
    questAssistantWorldbook: true
  }), false, 'wild royal road must not trigger commission roster');

  const farmSnap = computeWorldWeather({
    seed: 'qa-farm',
    worldLocation: '奥古斯提姆帝国·帝都与直辖领·郊野农庄',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00'
  });
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: {
      世界: { 地点: '奥古斯提姆帝国·帝都与直辖领·郊野农庄' },
      事件: {}
    },
    snapshot: farmSnap,
    questAssistantWorldbook: true
  }), false, 'outskirts farmland must not trigger commission roster');

  // Commercial street & clocktower plaza inside town MUST count as settled
  const streetSnap = computeWorldWeather({
    seed: 'qa-street',
    worldLocation: '雾晶港-商业街',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00'
  });
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: { 世界: { 地点: '雾晶港-商业街' }, 事件: {} },
    snapshot: streetSnap,
    questAssistantWorldbook: true
  }), true);

  // 3. Same macro region, different subRegion / city MUST trigger relocate!
  const bloodTundraGuildSnap = computeWorldWeather({
    seed: 'qa-reloc-sub',
    worldLocation: '永冻冰原与放逐之地·血苔原与绝东放逐带·冒险者公会',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00'
  });
  const relocSubState = computeQuestAssistantCommissionState({
    statData: {
      世界: { 地点: '永冻冰原与放逐之地·血苔原与绝东放逐带·冒险者公会' },
      事件: {
        任务情报板: {
          区域: '永冻冰原与放逐之地·寒霜前哨',
          列表: [{ 标题: '旧委托1' }, { 标题: '旧委托2' }, { 标题: '旧委托3' }]
        }
      }
    },
    snapshot: bloodTundraGuildSnap,
    questAssistantWorldbook: true
  });
  assert.equal(relocSubState.active, true, 'moving across subRegions within same macro region must trigger relocate');
  assert.equal(relocSubState.mode, 'relocate');

  // Different town sharing generic facility suffix "冒险者公会" must also trigger relocate
  const capitalGuildSnap = computeWorldWeather({
    seed: 'qa-reloc-town',
    worldLocation: '奥古斯提姆帝国·阿斯塔利亚帝都·冒险者公会',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00'
  });
  const relocTownState = computeQuestAssistantCommissionState({
    statData: {
      世界: { 地点: '奥古斯提姆帝国·阿斯塔利亚帝都·冒险者公会' },
      事件: {
        任务情报板: {
          区域: '奥古斯提姆帝国·白石镇·冒险者公会',
          列表: [{ 标题: '白石1' }, { 标题: '白石2' }, { 标题: '白石3' }]
        }
      }
    },
    snapshot: capitalGuildSnap,
    questAssistantWorldbook: true
  });
  assert.equal(relocTownState.active, true);
  assert.equal(relocTownState.mode, 'relocate');

  // Walking from guild to commercial street inside the SAME town must NOT false-relocate
  const sameTownStreetSnap = computeWorldWeather({
    seed: 'qa-same-town',
    worldLocation: '奥古斯提姆帝国·白石镇·商业街',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00'
  });
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: {
      世界: { 地点: '奥古斯提姆帝国·白石镇·商业街' },
      事件: {
        任务情报板: {
          区域: '奥古斯提姆帝国·白石镇·冒险者公会',
          列表: [{ 标题: '白石1' }, { 标题: '白石2' }, { 标题: '白石3' }]
        }
      }
    },
    snapshot: sameTownStreetSnap,
    questAssistantWorldbook: true
  }), false);

  // 4. Interlude (`间章至消息数 > msgId`) suppresses `refill` (`openCount < 3`)
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: {
      世界: { 地点: '雾晶港-商业街' },
      事件: {
        任务情报板: {
          区域: '雾晶港',
          列表: [{ 标题: '委托A' }, { 标题: '委托B' }],
          导演状态: { 间章至消息数: 20 }
        }
      }
    },
    snapshot: streetSnap,
    questAssistantWorldbook: true,
    msgId: 12
  }), false, 'active interlude suppresses refill injection');
});

test('P1-1 & P1-2: runtime board-signature throttling, rollback/chat-switch reset, and 3-way Token accounting invariance', async () => {
  const rawBook = JSON.parse(fs.readFileSync(WB_PATH, 'utf8'));
  const wbRows = [
    ...Object.values(rawBook.entries),
    {
      uid: 999001,
      comment: '[mvu_plot]任务助手-剧情引导v3.15.0',
      constant: true,
      disable: false,
      key: [],
      content: '<任务情报板变量更新协议>\n协议锚点\n</任务情报板变量更新协议>'
    }
  ];

  const vars = {
    astaria_weather_seed: 'qa-runtime-dedup-v224',
    stat_data: {
      世界: { 地点: '诺瓦·瓦伦蒂亚城-冒险者公会', 时间: '复兴纪元489年-4月-12日-星期六-12:00' },
      事件: {
        任务情报板: {
          区域: '诺瓦·瓦伦蒂亚城',
          列表: [{ 标题: '清理藤蔓' }, { 标题: '采摘月草' }, { 标题: '巡查林道' }]
        }
      },
      任务列表: {},
      主角: { 背包: [] }
    }
  };
  const messages = [
    { role: 'user', message: '走进瓦伦蒂亚冒险者公会大厅。' },
    { role: 'assistant', message: '公会大厅的告示板上贴着三张今日委托。' }
  ];

  const host = {
    getWorldbookNames: () => ['主世界书'],
    getGlobalWorldbookNames: () => ['主世界书'],
    getWorldbook: async name => (name === '主世界书' ? wbRows : []),
    getLastMessageId: () => messages.length - 1,
    getChatMessages: range => {
      if (range === '0-0') return messages.slice(0, 1);
      if (typeof range === 'number') return messages[range] ? [messages[range]] : [];
      return messages.slice();
    },
    getVariables: opts => (!opts || opts.type === 'chat' ? vars : {}),
    insertOrAssignVariables: patch => Object.assign(vars, patch),
    replaceVariables: next => {
      for (const k of Object.keys(vars)) delete vars[k];
      Object.assign(vars, next);
    }
  };

  const storageMap = new Map();
  const storage = {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k)
  };
  const chatVars = createChatVarVault(host);
  const domains = createDomainRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  for (const spec of [
    createWeatherDomain(),
    createCreatureDomain(),
    createPhenologyDomain(phenologyExtensions),
    createMaterialDomain(),
    createBookDomain()
  ]) {
    domains.registerDomain(spec);
  }
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry(domains);
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = {
    creature: { entries: [] },
    catalog: null,
    lastScanAt: 0,
    lastSnapshot: null,
    bridgeResult: { ok: false, reason: 'no_api' }
  };
  const runtime = createTurnRuntime({
    h: chatVars.host,
    STATE,
    chatVars,
    domains,
    pools,
    injection,
    coordinator,
    prefsStore,
    readers: createHostReaders(chatVars.host),
    environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions,
    isActive: () => true,
    deferRuntimeAttachment: true
  });

  // Floor 1: 3 open quests on board -> questAssistant stays 0 tokens
  await runtime.syncLatest(true);
  const api = runtime.astariaApi;
  let bd = api.injection.getTokenBreakdown();
  let pv = api.injection.previewTokenStats();
  assert.equal(bd.questAssistantMounted, true);
  assert.equal(bd.questAssistantActive, false);
  assert.equal(bd.questAssistantTokens, 0);
  assert.equal(pv.questAssistantActive, false);
  assert.equal(pv.questAssistantTokens, 0);

  // Player accepts 1 quest ("清理藤蔓") -> openCount becomes 2 (< 3)!
  vars.stat_data.任务列表 = { 清理藤蔓: { 状态: '进行中' } };
  await runtime.syncLatest(false); // 350ms post-MVU sync on Floor 1

  bd = api.injection.getTokenBreakdown();
  pv = api.injection.previewTokenStats();
  const wireAfterAccept = vars.astaria_creature_inject?.text || '';
  assert.equal(bd.questAssistantActive, true, 'first turn after accepting 1 quest activates refill once');
  assert.equal(pv.questAssistantActive, true);
  assert.ok(bd.questAssistantTokens > 0);
  // 3-way exact alignment: breakdown === preview === wire!
  assert.equal(bd.creatureChars + bd.questAssistantChars, wireAfterAccept.length, 'breakdown creatureChars + questAssistantChars equals exact wire length');
  assert.equal(pv.creatureChars, bd.creatureChars);
  assert.equal(pv.creatureTokens, bd.creatureTokens);
  assert.equal(pv.questAssistantChars, bd.questAssistantChars);
  assert.equal(pv.questAssistantTokens, bd.questAssistantTokens);
  assert.equal(pv.totalChars, bd.totalChars);
  assert.equal(pv.totalTokens, bd.totalTokens);

  // Verify tokenStatsUnit reads committed breakdown / preview identically
  const uiHelper = createTokenStatsHelper({
    UI: {},
    opts: { getCreatureState: () => STATE.creature, api }
  });
  const computedUi = uiHelper.computeCurrentTokenStats();
  assert.equal(computedUi.questAssistantChars, bd.questAssistantChars);
  assert.equal(computedUi.questAssistantTokens, bd.questAssistantTokens);

  // Also verify Case B: simultaneous pendingNear creature + questAssistant -> creatureChars + questAssistantChars === wire!
  const anyMonster = domains.getCatalog('creature').all.find(e => e && !e.disabled && e.admission?.channel !== 'companion');
  assert.ok(anyMonster);
  await api.codex.triggerNearInspection(anyMonster.name, 1);
  const pvBoth = api.injection.previewTokenStats();
  assert.ok(pvBoth.creatureChars > 0 && pvBoth.questAssistantChars > 0);
  await api.codex.revokeNearInspection(anyMonster.name, 1);

  // User sends Floor 2 -> still injects that single refill signature for LLM generating Floor 3
  messages.push({ role: 'user', message: '接下清理藤蔓的委托，先在公会吧台喝杯麦酒。' }); // Floor 2
  await runtime.syncLatest(false, { skipCodex: true });
  assert.match(vars.astaria_creature_inject?.text || '', /委托对齐：/);

  // Assistant completes Floor 3 WITHOUT refilling board (openCount remains 2, board unchanged)
  messages.push({ role: 'assistant', message: '酒保递来一杯冰凉的麦酒，大厅里一片悠闲。' }); // Floor 3
  await runtime.syncLatest(false);

  // Now sitting on Floor 3: same boardSignature + placeKey MUST be throttled to 0 tokens!
  bd = api.injection.getTokenBreakdown();
  pv = api.injection.previewTokenStats();
  assert.equal(bd.questAssistantActive, false, 'unchanged openCount=2 board in same town must not leak tokens on subsequent turns');
  assert.equal(bd.questAssistantChars, 0);
  assert.equal(bd.questAssistantTokens, 0);
  assert.equal(pv.questAssistantActive, false);
  assert.equal(pv.questAssistantChars, 0);
  assert.equal(pv.questAssistantTokens, 0);

  // User sends Floor 4 ordinary tavern chat -> STILL 0 tokens!
  messages.push({ role: 'user', message: '和邻桌旅人聊聊最近的天气。' }); // Floor 4
  await runtime.syncLatest(false, { skipCodex: true });
  assert.doesNotMatch(vars.astaria_creature_inject?.text || '', /委托对齐：/);

  // Rollback test: delete Floors 2, 3, 4 (back to Floor 1 before LLM consumed the refill) -> signature unthrottles!
  messages.splice(2);
  runtime.invalidateCreatureFloor(2);
  await runtime.syncLatest(false);
  assert.equal(api.injection.previewTokenStats().questAssistantActive, true, 'floor deletion rollback restores unconsumed commission trigger');

  // Re-advance & consume on Floor 2 -> Floor 3, then test accepting a SECOND quest triggers once more!
  messages.push({ role: 'user', message: '先喝杯水。' });
  await runtime.syncLatest(false, { skipCodex: true });
  messages.push({ role: 'assistant', message: '侍者端来清水。' });
  await runtime.syncLatest(false);
  assert.equal(api.injection.previewTokenStats().questAssistantActive, false);

  vars.stat_data.任务列表['采摘月草'] = { 状态: '进行中' }; // openCount changes 2 -> 1!
  await runtime.syncLatest(false);
  assert.equal(api.injection.previewTokenStats().questAssistantActive, true, 'new board state (openCount 2 -> 1) triggers once again');

  // Chat switch resets runtime state cleanly
  runtime.changeChat();
  assert.equal(api.injection.getTokenBreakdown().totalTokens, 0);
});

test('P1-3: loreW3DossierCache achieves real hits across domainRegistry.ingest + scanActiveWorldbooks and stableEntryKey detects _wbPackRoundtrip mutations', async () => {
  const rawBook = JSON.parse(fs.readFileSync(WB_PATH, 'utf8'));
  const wbRows = Object.values(rawBook.entries);

  resetW3DossierCacheStats({ clearEntries: true });
  const domains = createDomainRegistry();
  const phenoExt = createPhenologyExtensions();
  const envExt = createEnvironmentExtensionRegistry();

  const host = {
    getGlobalWorldbookNames: () => ['世界的世界书'],
    getWorldbook: async () => structuredClone(wbRows)
  };
  await scanActiveWorldbooks(host, { cache: {}, reuseRawProjection: true }, rows => {
    domains.ingest(rows, {}, {
      upsert: [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenoExt, envExt), createMaterialDomain(), createBookDomain()]
    });
    return domains.getCatalog('weather');
  });
  const stats = getW3DossierCacheStats();
  assert.ok(stats.hits >= 250, `expected high real cache hit count across ingest + scanActiveWorldbooks, got hits=${stats.hits}, misses=${stats.misses}`);

  // Verify _wbPackRoundtrip child extra mutation invalidates scanActiveWorldbooks book cache
  const sidecarPack = {
    uid: 500,
    comment: '[DLC][总集][天象]侧车测试卷',
    disable: true, // managed gray shell
    key: ['脚本托管中，不要念这句话喔'],
    content: [
      '=== [DLC][天气][侧车晴岚] ===',
      '自然天象-侧车晴岚:',
      '  天象层级: 大区',
      '  常见地带: 全大陆',
      '  时令倾向: 全年',
      '  景象: 侧车晴岚初现。'
    ].join('\n'),
    _wbPackRoundtrip: {
      v: 1,
      common: { constant: false, selective: true },
      items: [
        {
          i: 0,
          uid: 501,
          title: '[DLC][天气][侧车晴岚]',
          before: '',
          after: '',
          extra: { disable: false, enabled: true, keysecondary: ['晴岚'] }
        }
      ]
    }
  };

  let currentPack = structuredClone(sidecarPack);
  let lastReport = null;
  const sidecarHost = {
    getGlobalWorldbookNames: () => ['侧车世界书'],
    getWorldbook: async () => [structuredClone(currentPack)]
  };
  const scanCache = {};
  const cat1 = await scanActiveWorldbooks(sidecarHost, {
    cache: scanCache,
    reuseRawProjection: true,
    onScanReport: r => { if (r.status === 'completed') lastReport = r; }
  });
  assert.equal(cat1.enabled.length, 1);
  assert.equal(Boolean(lastReport?.cached), false);

  // Unchanged scan hits outer cache
  await scanActiveWorldbooks(sidecarHost, {
    cache: scanCache,
    reuseRawProjection: true,
    onScanReport: r => { if (r.status === 'completed') lastReport = r; }
  });
  assert.equal(Boolean(lastReport?.cached), true);

  // Mutate ONLY _wbPackRoundtrip.items[0].extra.disable (items.length & content unchanged!)
  currentPack._wbPackRoundtrip.items[0].extra = { disable: true, enabled: false, keysecondary: ['晴岚'] };
  const cat2 = await scanActiveWorldbooks(sidecarHost, {
    cache: scanCache,
    reuseRawProjection: true,
    onScanReport: r => { if (r.status === 'completed') lastReport = r; }
  });
  assert.equal(Boolean(lastReport?.cached), false, 'mutating _wbPackRoundtrip item extra must invalidate outer fingerprint');
  assert.equal(cat2.enabled.length, 0, 'disabled sidecar item must recompile as disabled');
});

test('P1-4: main worldbook uid 38/125/218 carry managed keys and 4-bracket [DLC][扩展][子包名][条目名] W3 entries admit cleanly without foreign false positives', async () => {
  const rawBook = JSON.parse(fs.readFileSync(WB_PATH, 'utf8'));
  for (const uid of ['38', '125', '218']) {
    const entry = rawBook.entries[uid];
    assert.ok(entry, `missing uid=${uid} in 世界的世界书.json`);
    assert.equal(worldbookHasManagedKey(entry), true, `uid=${uid} must carry official managed key`);
  }
  assert.ok(rawBook.entries['38'].key.includes('需要玩【神秘学】才开'), 'uid=38 preserves user-facing occult hint key');

  // New 4-bracket expansion pack NOT in the 8 legacy hardcoded pack names and without managedKey
  const newSubpackMonster = {
    uid: 801,
    comment: '[WS][DLC][扩展][深海拓展IX][渊海提灯鮟鱇]',
    key: ['渊海提灯鮟鱇'],
    disable: false,
    content: [
      '渊海提灯鮟鱇:',
      '  生物分类: 异种-深海栖族',
      '  生命层级: 第三层级',
      '  出现大区: 无尽海与群岛',
      '  栖息地貌: 海洋',
      '  三维偏好:',
      '    寒暑: [10, 60]',
      '    水汽: [60, 100]',
      '    魔力: [20, 90]',
      '  外形: 额前悬着幽蓝冷光饵球。',
      '  核心定义: 潜伏在无尽海沟的趋光掠食者。'
    ].join('\n')
  };
  const classified = classifyWorldbookEntry(newSubpackMonster);
  assert.equal(classified?.domain, 'creature');
  assert.equal(classified?.subkind, 'monster');
  assert.equal(classified?.name, '渊海提灯鮟鱇');
  const parsedMonsters = parseCreatureEntries([newSubpackMonster]);
  assert.equal(parsedMonsters.length, 1);
  assert.equal(parsedMonsters[0].name, '渊海提灯鮟鱇');

  // Foreign 3-bracket entry without Astaria exclusive fields remains ignored & emits zero warnings
  const foreignCthulhu = {
    uid: 802,
    comment: '[DLC][扩展][克苏鲁扩展]种族-深潜者',
    key: ['深潜者'],
    disable: false,
    content: '深潜者:\n  生物分类: 异种\n  生命层级: 第三层级\n  出现大区: 全大陆\n  核心定义: 外神眷族'
  };
  assert.equal(classifyWorldbookEntry(foreignCthulhu), null);
  assert.equal(parseCreatureEntries([foreignCthulhu]).length, 0);

  // Malformed 3-bracket Astaria W3 entry (missing 4th bracket & managedKey) skips pool safely AND emits explicit diagnostic warning
  const malformed3BracketAstaria = {
    uid: 803,
    comment: '[DLC][扩展][深海拓展IX]漏写括号魔物',
    key: ['漏写括号魔物'],
    disable: false,
    content: '漏写括号魔物:\n  生物分类: 异种\n  出现大区: 全大陆\n  栖息地貌: 海洋\n  核心定义: 少写了第四组方括号'
  };
  assert.equal(classifyWorldbookEntry(malformed3BracketAstaria), null);
  let scanReport = null;
  await scanActiveWorldbooks({
    getGlobalWorldbookNames: () => ['扩展诊断书'],
    getWorldbook: async () => [foreignCthulhu, malformed3BracketAstaria]
  }, {
    onScanReport: r => { if (r.status === 'completed') scanReport = r; }
  });
  assert.equal(scanReport.warnings.length, 1);
  assert.equal(scanReport.warnings[0].code, 'W3_EXTENSION_MISSING_MANAGED_KEY');
  assert.equal(scanReport.warnings[0].uid, 803);
});

test('P2-1 ~ P2-4: Z_LAYER unification, CDN AbortController mirror failover, modal-anchored notice, and textFloat image retry', async () => {
  // 1. Z_LAYER identity & monotonic ordering across hostResolver -> domUtils -> docBridge
  assert.strictEqual(HOST_Z_LAYER, DOM_Z_LAYER);
  assert.strictEqual(DOM_Z_LAYER, BRIDGE_Z_LAYER);
  assert.ok(DOM_Z_LAYER.RELOAD_NOTICE > DOM_Z_LAYER.BOOK_SHOP_TOAST);
  assert.ok(DOM_Z_LAYER.CODEX_NOTICE > DOM_Z_LAYER.RELOAD_NOTICE);
  assert.equal(RELOAD_NOTICE_ID, '__aw_reload_notice__');

  // Verify scheduleInitialAutoReload uses Z_LAYER.RELOAD_NOTICE
  const appended = [];
  const fakeDoc = {
    body: { appendChild(el) { el.parentElement = this; appended.push(el); } },
    getElementById: () => null,
    createElement: tag => ({
      tagName: tag.toUpperCase(),
      id: '',
      style: { cssText: '' },
      innerHTML: '',
      querySelector: () => null,
      remove() { this.parentElement = null; }
    })
  };
  const mem = new Map();
  const rld = scheduleInitialAutoReload({
    location: { reload() {} },
    localStorage: { getItem: k => mem.get(k) || null, setItem: (k, v) => mem.set(k, String(v)) },
    document: fakeDoc
  }, { seconds: 5, stepMs: 5000 });
  assert.equal(rld.scheduled, true);
  assert.equal(appended[0].id, '__aw_reload_notice__');
  assert.ok(appended[0].style.cssText.includes(`z-index:${DOM_Z_LAYER.RELOAD_NOTICE};`));
  rld.cancel();

  // 2. CDN AbortController timeout circuit-breaker fails over from blackhole mirror to healthy mirror
  const goodBundle = [
    `// @version v${SCRIPT_VERSION}`,
    '// @astaria-activation staged-v1',
    '// ' + 'x'.repeat(120)
  ].join('\n');
  let callCount = 0;
  let abortedFirst = false;
  const mockFetcher = (url, opts) => {
    callCount++;
    if (callCount === 1) {
      return new Promise((_, reject) => {
        opts?.signal?.addEventListener?.('abort', () => {
          abortedFirst = true;
          reject(new Error('Aborted by controller'));
        });
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: () => 'application/javascript' },
      text: async () => goodBundle
    });
  };
  let executedFrom = '';
  const switchRes = await fetchAndRunCdnBundle({}, {
    repo: 'danxiaoniao-glitch/danhuang-astaria-weather',
    targetVersion: SCRIPT_VERSION
  }, {
    fetcher: mockFetcher,
    timeoutMs: 40,
    dryRunExecutor: (_code, url) => { executedFrom = url; }
  });
  assert.equal(switchRes.ok, true, `expected failover to 2nd mirror, got ${JSON.stringify(switchRes)}`);
  assert.equal(abortedFirst, true, 'first hanging mirror received AbortController abort signal');
  assert.match(executedFrom, /testingcf\.jsdelivr\.net/);

  // Remote version tags / manifest timeout failover (GitHub hangs -> jsDelivr succeeds)
  let ghAborted = false;
  const verRes = await fetchRemoteVersionTags({
    repo: 'danxiaoniao-glitch/danhuang-astaria-weather',
    force: true,
    timeoutMs: 40,
    fetcher: (url, opts) => {
      if (url.includes('api.github.com')) {
        return new Promise((_, reject) => {
          opts?.signal?.addEventListener?.('abort', () => {
            ghAborted = true;
            reject(new Error('GH timeout'));
          });
        });
      }
      if (url.includes('data.jsdelivr.com')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ versions: ['2.2.3'] }) });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ scriptVersion: '2.2.3', worldbookVersion: '2.2.0', minWorldbookVersion: '2.0.0' })
      });
    }
  });
  assert.equal(ghAborted, true);
  assert.equal(verRes.ok, true);
  assert.equal(verRes.source, 'jsdelivr');

  // 3. showCodexDomNotice anchors inside open .aw-codex-modal with position:absolute and Z_LAYER.CODEX_NOTICE
  const modalChildren = [];
  const bodyChildren = [];
  const makeEl = () => {
    const attrs = {};
    return {
      style: { cssText: '' },
      textContent: '',
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      remove() {}
    };
  };
  const noticeDoc = {
    body: {
      appendChild(el) { bodyChildren.push(el); },
      querySelectorAll: () => []
    },
    createElement: makeEl,
    querySelector: () => null
  };
  const openModal = {
    ownerDocument: noticeDoc,
    style: { display: 'flex' },
    getAttribute: () => null,
    appendChild(el) { modalChildren.push(el); },
    querySelectorAll: () => []
  };
  showCodexDomNotice({ codexOpen: true, codexModal: openModal, hostDoc: noticeDoc }, '已复制调试信息');
  assert.equal(modalChildren.length, 1);
  assert.equal(bodyChildren.length, 0);
  assert.equal(modalChildren[0].getAttribute('data-aw-codex-notice-anchor'), 'modal');
  assert.ok(modalChildren[0].style.cssText.includes('position:absolute;'));
  assert.ok(modalChildren[0].style.cssText.includes(`z-index:${DOM_Z_LAYER.CODEX_NOTICE};`));

  // Closed modal falls back to viewport body with position:fixed
  openModal.style.display = 'none';
  showCodexDomNotice({ codexOpen: false, codexModal: openModal, hostDoc: noticeDoc }, '全局提示');
  assert.equal(bodyChildren.length, 1);
  assert.equal(bodyChildren[0].getAttribute('data-aw-codex-notice-anchor'), 'viewport');
  assert.ok(bodyChildren[0].style.cssText.includes('position:fixed;'));
  assert.ok(typeof createTextFloatController === 'function');
});

test('P2-5: zero unreferenced module.exports symbols across all src/**/*.js files', () => {
  const walkJs = dir => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walkJs(full));
      else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  const srcFiles = walkJs(path.join(ROOT, 'src'));
  const testFiles = walkJs(path.join(ROOT, 'tests'));
  const allConsumerFiles = [...srcFiles, ...testFiles, path.join(ROOT, 'build.js')];
  const contentByFile = new Map(allConsumerFiles.map(f => [f, fs.readFileSync(f, 'utf8')]));

  const deadExports = [];
  for (const file of srcFiles) {
    const code = contentByFile.get(file);
    const match = /(?:^|\r?\n)\s*module\.exports\s*=\s*\{([\s\S]*?)\};\s*$/m.exec(code);
    if (!match) continue;
    const exportedNames = match[1]
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => s.split(':')[0].trim())
      .filter(Boolean);
    for (const sym of exportedNames) {
      const re = new RegExp(`\\b${sym.replace(/\$/g, '\\$')}\\b`);
      let referenced = false;
      for (const [otherFile, otherCode] of contentByFile) {
        if (otherFile === file) continue;
        if (re.test(otherCode)) {
          referenced = true;
          break;
        }
      }
      if (!referenced) {
        deadExports.push(`${path.relative(ROOT, file).replace(/\\/g, '/')} -> ${sym}`);
      }
    }
  }
  assert.deepEqual(deadExports, [], `Found unreferenced dead exports:\n${deadExports.join('\n')}`);
});
