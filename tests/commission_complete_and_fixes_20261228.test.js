'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { bootAstariaWeather } = require('../src/main');
const { computeWorldWeather } = require('../src/engine');
const { resolveLocation } = require('../src/regions');
const { expandWorldbookPackRows } = require('../src/lorePack');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { evaluatePhenology, PHENOLOGY_COMMISSION_BOOST } = require('../src/phenology');
const { createUiLayoutVault, createSharedPrefsStore } = require('../src/storageAdapter');
const { createInitialUiState, saveUiPrefs, loadUiPrefs, PREFS_KEY } = require('../src/ui/host/domUtils');
const { createCommissionCodexPage } = require('../src/ui/pages/commissionCodexPage');
const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');
const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
const { ensureWorkbenchShell, destroyWorkbenchShell } = require('../src/ui/units/splitShellUnit');
const {
  COMMISSION_LEDGER_KEY,
  normalizeCommissionTrades,
  normalizeCommissionGrade,
  createEmptyCommissionLedger,
  parseCommissionOffersFromText,
  ingestCommissionOffers,
  mutateCommissionItemStatus,
  recordCommissionRefreshFailure,
  vaultRollbackCommissionLedger,
  getAcceptedCommissionMaterialSet
} = require('../src/commissionLedger');
const {
  COMMISSION_OCCULT_PROBABILITY,
  buildCommissionMaterialOriginHint,
  buildCommissionMaterialPool,
  enrichCommissionOffersWithOriginHints,
  rollCommissionOccultGate,
  evaluateCommissionRefreshNeed,
  buildCommissionPromptBlock
} = require('../src/commissionPool');

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); }
  };
}

function createEventedHost({ storage, chatVars, chatMessages, worldbooks }) {
  const listeners = new Map();
  const EV = {
    CHAT_CHANGED: 'chat_changed',
    MESSAGE_SENT: 'message_sent',
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_DELETED: 'message_deleted',
    MESSAGE_EDITED: 'message_edited',
    MESSAGE_UPDATED: 'message_updated',
    MESSAGE_SWIPED: 'message_swiped',
    GENERATION_STARTED: 'generation_started',
    WORLD_INFO_ACTIVATED: 'world_info_activated',
    GENERATE_AFTER_DATA: 'generate_after_data',
    GENERATION_ENDED: 'generation_ended',
    GENERATION_STOPPED: 'generation_stopped'
  };
  const emit = (event, ...args) => {
    for (const fn of [...(listeners.get(event) || [])]) {
      fn(...args);
    }
  };
  const host = {
    localStorage: storage,
    tavern_events: EV,
    eventOn(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
      return () => listeners.get(event)?.delete(cb);
    },
    eventOff(event, cb) {
      listeners.get(event)?.delete(cb);
    },
    getGlobalWorldbookNames: async () => Object.keys(worldbooks),
    getCharWorldbookNames: async () => ({ primary: null, additional: [] }),
    getWorldbook: async name => worldbooks[name] || [],
    getVariables: () => chatVars,
    insertOrAssignVariables(patch) {
      Object.assign(chatVars, patch);
    },
    getLastMessageId: () => chatMessages.length - 1,
    getChatMessages(range) {
      const m = /^(\d+)-(\d+)$/.exec(String(range));
      if (!m) return [];
      const a = Number(m[1]);
      const b = Number(m[2]);
      return chatMessages.slice(a, b + 1);
    },
    SillyTavern: { getContext: () => ({ chat: chatMessages }) },
    emit,
    EV
  };
  host.window = host;
  host.top = host;
  host.parent = host;
  return host;
}

test('A.1 & A.3: MESSAGE_SENT -> GENERATE_AFTER_DATA 0ms race still injects <commission_prompt>, closing switch blocks immediately & clears pendingRefresh, and missing/malformed <commission_offer> records visible failure state', async () => {
  const storage = createMemoryStorage();
  const chatVars = {
    stat_data: {
      世界: {
        时间: '488年-05月-12日-星期二-09:30',
        地点: '无尽树海-瓦伦蒂亚内城'
      },
      关系列表: {
        艾琳: { 在场: false, _隐藏: false }
      }
    }
  };
  const worldbooks = {
    测试世界书: [
      {
        uid: 1,
        comment: '[DLC][材料][露蜜]',
        enabled: true,
        content: [
          '露蜜:',
          '  材料分类: 自然魔力材料',
          '  品质与层级: 优良（第二层级）',
          '  核心定义: 清晨森林叶片尖端凝结的微光甜露，可用作炼金中和剂与料理甜味辅料。',
          '  出现大区: 无尽树海',
          '  出现子区: 瓦伦蒂亚区域、无尽树海北部'
        ].join('\n')
      }
    ]
  };
  const chatMessages = [
    { message_id: 0, is_user: false, role: 'assistant', message: '欢迎来到瓦伦蒂亚。' }
  ];
  const host = createEventedHost({ storage, chatVars, chatMessages, worldbooks });
  host.getWorldbookNames = async () => Object.keys(worldbooks);
  host.getCharWorldbookNames = async () => ({ primary: '测试世界书', additional: [] });
  host.getGlobalWorldbookNames = async () => [];
  bootAstariaWeather(host);
  try {
  await host.AstariaWeather.ready;
  const { api } = host.AstariaWeather;

  // User sends Floor 1 -> MESSAGE_SENT fires async syncLatest, and 0ms later GENERATE_AFTER_DATA runs synchronously!
  chatMessages.push({ message_id: 1, is_user: true, role: 'user', message: '我去工坊看看今日有没有新单。' });
  host.emit(host.EV.MESSAGE_SENT, 1);

  const promptReq = {
    prompt: [
      { role: 'system', content: chatVars.astaria_weather_inject?.text || '<weather_current>\n晴朗\n</weather_current>' },
      { role: 'user', content: '我去工坊看看今日有没有新单。' }
    ]
  };
  host.emit(host.EV.GENERATION_STARTED, 'normal', {}, false);
  host.emit(host.EV.WORLD_INFO_ACTIVATED, [
    { comment: '[DLC][特殊角色] 艾琳', key: ['艾琳'], enabled: true, content: '姓名: 艾琳\n身份: 药剂师' }
  ]);
  host.emit(host.EV.GENERATE_AFTER_DATA, promptReq, false);

  assert.match(promptReq.prompt[0].content, /<commission_prompt>/, '0ms GENERATE_AFTER_DATA must NOT miss <commission_prompt>');
  assert.match(promptReq.prompt[0].content, /艾琳/, 'off-stage activated publisher injected on 0ms path');
  assert.match(promptReq.prompt[0].content, /露蜜/, 'regional material roster included on 0ms path');

  // Wait for pre-send sync to settle, then simulate assistant reply WITHOUT <commission_offer> -> failure state recorded!
  await new Promise(r => setTimeout(r, 40));
  chatMessages.push({ message_id: 2, is_user: false, role: 'assistant', message: '<gametxt>工坊学徒正在擦拭柜台，尚未挂出新木牌。</gametxt>' });
  host.emit(host.EV.MESSAGE_RECEIVED, 2);
  await new Promise(r => setTimeout(r, 40));

  const failedState = api.commission.getState();
  assert.equal(failedState.lastRefreshStatus, 'failed', 'omitted <commission_offer> after delivered prompt records failed status');
  assert.match(failedState.lastRefreshNote, /未返回委托回执/);
  assert.equal(failedState.needsRefresh, true, 'board retains needsRefresh=true so 待刷新 badge remains visible');

  // Simulate manual refresh reservation, then immediately turn OFF commissionEnabled -> 0ms GENERATE_AFTER_DATA must block & pendingRefresh cleared!
  api.commission.requestManualRefresh();
  assert.equal(api.commission.getState().pendingRefresh, true);
  await api.commission.setEnabled(false);
  const disabledState = api.commission.getState();
  assert.equal(disabledState.enabled, false);
  assert.equal(disabledState.pendingRefresh, false, 'closing switch clears pendingRefresh');
  assert.equal(disabledState.lastRefreshStatus, 'idle', 'closing switch clears transient failure state');

  const blockedReq = {
    prompt: [{ role: 'system', content: chatVars.astaria_weather_inject?.text || '<weather_current>\n晴朗\n</weather_current>' }]
  };
  host.emit(host.EV.GENERATION_STARTED, 'normal', {}, false);
  host.emit(host.EV.GENERATE_AFTER_DATA, blockedReq, false);
  assert.doesNotMatch(blockedReq.prompt[0].content, /<commission_prompt>/, 'disabled switch immediately blocks GENERATE_AFTER_DATA injection');

  // Re-enabling does NOT resurrect ghost pendingRefresh
  await api.commission.setEnabled(true);
  assert.equal(api.commission.getState().pendingRefresh, false, 'no ghost pendingRefresh after re-enable');
  } finally {
    host.__astariaWeatherTeardown?.();
  }
});

test('A.2 & A.3: slot_replenish triggers after accepting commissions (distinguished from manual ignore), and unclosed/parse_error failures pause after 2 consecutive failures', () => {
  const snapshot = {
    seed: 'replenish-seed',
    location: { regionId: 'endless_trees', subRegionId: 'trees_valencia_city', regionName: '无尽树海' },
    time: { year: 488, month: 5, day: 12, totalDays: 120, totalSlots: 480 }
  };
  let ledger = createEmptyCommissionLedger(2);
  const offers = parseCommissionOffersFromText(
    '<commission_offer>[{"grade":"D","trade":"alchemy","title":"晨露调配","publisher":"药铺","materials":["露蜜×2"],"reward":"120钱","pickup":"柜台面交"},{"grade":"C","trade":"cooking","title":"蜂蜜果派","publisher":"烘焙坊","materials":["露蜜×1"],"reward":"180钱","pickup":"后厨签收"}]</commission_offer>',
    { floor: 2, regionKey: 'endless_trees', dayKey: '488-5-12' }
  );
  ledger = ingestCommissionOffers(ledger, offers, { floor: 2, regionKey: 'endless_trees', dayKey: '488-5-12', maxCount: 2 }).ledger;

  // Steady when 2 available are untouched
  assert.equal(evaluateCommissionRefreshNeed({ ledger, snapshot, maxCount: 2, targetFloor: 4 }).shouldRefresh, false);

  // Case 1: Player manually IGNORES both offers -> must NOT auto-refresh (no spam!)
  let ignoredLedger = mutateCommissionItemStatus(ledger, 'comm_f2_1', 'abandoned', 2).ledger;
  ignoredLedger = mutateCommissionItemStatus(ignoredLedger, 'comm_f2_2', 'abandoned', 2).ledger;
  const afterIgnore = evaluateCommissionRefreshNeed({ ledger: ignoredLedger, snapshot, maxCount: 2, targetFloor: 4 });
  assert.equal(afterIgnore.shouldRefresh, false, 'manual ignore of all offers must not trigger auto-replenish spam');
  assert.equal(afterIgnore.reason, 'steady');

  // Case 2: Player ACCEPTS all offers -> slot_replenish triggers next turn with max(1, cap - accepted)
  let acceptedLedger = mutateCommissionItemStatus(ledger, 'comm_f2_1', 'accepted', 2).ledger;
  acceptedLedger = mutateCommissionItemStatus(acceptedLedger, 'comm_f2_2', 'accepted', 2).ledger;
  const afterAcceptAll = evaluateCommissionRefreshNeed({ ledger: acceptedLedger, snapshot, maxCount: 2, targetFloor: 4 });
  assert.equal(afterAcceptAll.shouldRefresh, true);
  assert.equal(afterAcceptAll.reason, 'slot_replenish');
  assert.equal(afterAcceptAll.generateCount, 1);

  // Case 3: Consecutive automatic failures -> 1st failure allows 1 retry, 2nd consecutive failure pauses auto-fire (retry_paused)
  let fail1 = recordCommissionRefreshFailure(acceptedLedger, { floor: 4, code: 'unclosed_tag', regionKey: 'endless_trees', dayKey: '488-5-12' }).ledger;
  assert.equal(fail1.lastRefreshStatus, 'failed');
  assert.match(fail1.lastRefreshNote, /标签未闭合/);
  assert.equal(evaluateCommissionRefreshNeed({ ledger: fail1, snapshot, maxCount: 2, targetFloor: 6 }).shouldRefresh, true, '1st failure allows 1 auto retry');

  let fail2 = recordCommissionRefreshFailure(fail1, { floor: 6, code: 'parse_error', regionKey: 'endless_trees', dayKey: '488-5-12' }).ledger;
  const paused = evaluateCommissionRefreshNeed({ ledger: fail2, snapshot, maxCount: 2, targetFloor: 8 });
  assert.equal(paused.shouldRefresh, false, '2nd consecutive failure pauses auto-bombardment');
  assert.equal(paused.reason, 'retry_paused');
  assert.equal(paused.pendingRetry, true);
});

test('C.1, C.2 & C.3: four production trades preference persistence, deterministic occult gate, uid 57 D~S schema + anti-spoiler originHint + floor rollback', () => {
  // 1. Canonical trade normalization & reference stability in SharedPrefsStore + domUtils saveUiPrefs preservation
  const t1 = normalizeCommissionTrades(['cooking', 'alchemy']);
  const t2 = normalizeCommissionTrades(['alchemy', 'cooking']);
  assert.strictEqual(t1, t2, 'identical trade subsets share frozen canonical array reference');
  assert.deepEqual(t1, ['alchemy', 'cooking']);
  assert.deepEqual(normalizeCommissionTrades([]), ['forging', 'alchemy', 'cooking', 'tailoring']);

  const storage = createMemoryStorage();
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  prefsStore.patch({ commissionTrades: ['alchemy'] });
  assert.deepEqual(prefsStore.get('commissionTrades'), ['alchemy']);

  const host = { localStorage: storage };
  const UI = createInitialUiState('《》');
  loadUiPrefs(host, UI);
  assert.deepEqual(UI.commissionTrades, ['alchemy']);
  UI.codexTheme = 'parchment';
  saveUiPrefs(host, UI);
  assert.deepEqual(JSON.parse(storage.getItem(PREFS_KEY)).commissionTrades, ['alchemy'], 'saveUiPrefs preserves commissionTrades across theme switches');

  // 2. Deterministic occult gate (off -> never; on -> deterministic ~18% roll)
  const pool = {
    items: [
      { name: '熔岩火岩', definition: '高热锻造矿石', trades: ['forging'], occultNature: '炽燃 · 恒温与炉心' },
      { name: '露蜜', definition: '清晨凝结的炼金甘露', trades: ['alchemy', 'cooking'], occultNature: '甘甜 · 晨露与馈赠' }
    ]
  };
  const gateOff = rollCommissionOccultGate({ seed: 'test-seed', targetFloor: 2, regionKey: 'nosgard', occultEnabled: false, materialPool: pool });
  assert.equal(gateOff.allowed, false);

  let hitFloor = -1;
  let missFloor = -1;
  for (let f = 1; f <= 60; f++) {
    const g = rollCommissionOccultGate({ seed: 'test-seed', targetFloor: f, regionKey: 'nosgard', occultEnabled: true, materialPool: pool });
    if (g.allowed && hitFloor < 0) hitFloor = f;
    if (!g.allowed && missFloor < 0) missFloor = f;
  }
  assert.ok(hitFloor > 0 && missFloor > 0, `deterministic occult roll hits (${hitFloor}) and misses (${missFloor})`);
  assert.equal(COMMISSION_OCCULT_PROBABILITY, 0.18);

  const refreshDecision = { shouldRefresh: true, generateCount: 2, regionKey: 'nosgard', regionLabel: '诺斯加德', targetFloor: hitFloor };
  const promptHit = buildCommissionPromptBlock({
    ledger: createEmptyCommissionLedger(2),
    materialPool: pool,
    refreshDecision,
    occultEnabled: true,
    preferredTrades: ['alchemy'],
    seed: 'test-seed'
  });
  assert.match(promptHit, /玩家生产倾向（严格限定）：玩家当前仅勾选了 炼金\(alchemy\)/);
  assert.match(promptHit, /\[契合炼金\] 露蜜/);
  assert.match(promptHit, /D级.*C级.*B级.*A级.*S级/);
  assert.match(promptHit, /神秘学定性特殊委托（本轮低概率命中）/);

  const promptMiss = buildCommissionPromptBlock({
    ledger: createEmptyCommissionLedger(2),
    materialPool: pool,
    refreshDecision: { ...refreshDecision, targetFloor: missFloor },
    occultEnabled: true,
    preferredTrades: ['forging', 'tailoring'],
    seed: 'test-seed'
  });
  assert.match(promptMiss, /玩家生产倾向（定向聚焦）：玩家当前偏好 锻造\(forging\)、裁缝\(tailoring\)/);
  assert.match(promptMiss, /本批请勿生成神秘学特殊定制单/);

  // 3. Schema ingestion, anti-spoiler originHint & rollback
  assert.equal(normalizeCommissionGrade('b级'), 'B');
  const rawOffers = parseCommissionOffersFromText(
    '<commission_offer>[{"grade":"B","trade":"alchemy","occult":true,"occultTrait":"需保留金曜破晓定性","title":"破晓安神饮","publisher":"占星学徒","target":"破晓安神饮×2","reason":"连日观星失眠急需调理","materials":["蘑菇眠粉×2","牛奶×1"],"reward":"360钱与星图借阅许可","pickup":"占星塔一层前台交付"}]</commission_offer>',
    { floor: 4, occultEnabled: true }
  );
  assert.equal(rawOffers.length, 1);
  assert.equal(rawOffers[0].grade, 'B');
  assert.equal(rawOffers[0].occult, true);
  assert.equal(rawOffers[0].occultTrait, '需保留金曜破晓定性');
  assert.equal(rawOffers[0].pickup, '占星塔一层前台交付');
  assert.equal(rawOffers[0].target, '破晓安神饮×2');
  assert.equal(rawOffers[0].reason, '连日观星失眠急需调理');

  // Anti-spoiler originHint check: locked monster name MUST NOT leak!
  const matEntry = {
    name: '蘑菇眠粉',
    sourceCreature: '眠粉蘑菇',
    fields: { '出现子区': '无尽树海北部、无尽树海中部', '来源生物': '眠粉蘑菇' }
  };
  const hintLocked = buildCommissionMaterialOriginHint(matEntry, 'material', '无尽树海北部', { unlockedCreatureIds: new Set() });
  assert.doesNotMatch(hintLocked, /眠粉蘑菇/, 'locked source monster true name must never leak in originHint');
  assert.match(hintLocked, /无尽树海北部.*市集采购/);
  const hintUnlocked = buildCommissionMaterialOriginHint(matEntry, 'material', '无尽树海北部', { unlockedCreatureIds: new Set(['眠粉蘑菇']) });
  assert.match(hintUnlocked, /眠粉蘑菇/, 'unlocked source monster name is shown in originHint');

  const enriched = enrichCommissionOffersWithOriginHints(rawOffers, {
    materialCatalog: { materials: [matEntry], plants: [] },
    unlockedCreatureIds: new Set()
  });
  assert.match(enriched[0].materialSpecs[0].originHint, /无尽树海北部/);
  assert.match(enriched[0].materialSpecs[1].originHint, /市集|工坊/);

  // Occult off strips occult & occultTrait on parse
  const strippedOccult = parseCommissionOffersFromText(
    '<commission_offer>[{"grade":"B","trade":"occult","occult":true,"occultTrait":"禁忌秘仪","title":"秘仪药剂","materials":["露蜜×1"]}]</commission_offer>',
    { floor: 5, occultEnabled: false }
  );
  assert.equal(strippedOccult[0].occult, false);
  assert.equal(strippedOccult[0].occultTrait, '');
  assert.equal(strippedOccult[0].trade, 'alchemy');

  // Floor rollback restores prior state cleanly
  const l4 = ingestCommissionOffers(createEmptyCommissionLedger(3), enriched, { floor: 4, regionKey: 'endless_trees', dayKey: '488-5-12' }).ledger;
  const l5Fail = recordCommissionRefreshFailure(l4, { floor: 5, code: 'missing_offer', regionKey: 'endless_trees', dayKey: '488-5-12' }).ledger;
  assert.equal(l5Fail.lastRefreshStatus, 'failed');
  const rolled4 = vaultRollbackCommissionLedger(l5Fail, 4);
  assert.equal(rolled4.lastRefreshStatus, 'ok');
  assert.equal(rolled4.lastRefreshFailure, null);
  assert.equal(rolled4.items[0].grade, 'B');
  assert.equal(rolled4.items[0].pickup, '占星塔一层前台交付');
});

test('C.4: accepted commission materials boost linked phenomena weight (露蜜 -> 回馈予露蜜 / 森林疯长) without affecting available offers or bypassing hard gates', () => {
  const wbPath = path.join(__dirname, '../worldbooks/世界的世界书.json');
  const wb = JSON.parse(fs.readFileSync(wbPath, 'utf8'));
  const expanded = expandWorldbookPackRows(Object.values(wb.entries || wb));
  const phenoCatalog = { all: parsePhenomenaEntries(expanded, { catalogIdentity: true }) };
  const lumiPheno = phenoCatalog.all.find(e => e.name === '回馈予露蜜');
  assert.ok(lumiPheno, 'real worldbook contains 回馈予露蜜');

  // Build a real computeWorldWeather morning forest snapshot in 红丘省-暮林城郊外森林 (month 5, morning, clear sky) + blackboard slot offset so mana is in [28, 50]
  const rawSnap = computeWorldWeather({
    seed: 'lumi-boost-test',
    worldTime: '488年-05月-10日-星期一-07:30',
    worldLocation: '奥古斯提姆帝国-红丘省-暮林城郊外森林'
  });
  const clearBase = { kind: 'clear', label: '碧空', icon: 'sun', whiteNight: false };
  const validSnapshot = {
    ...rawSnap,
    currentRegion: { ...(rawSnap.currentRegion || {}), base: clearBase },
    currentSubRegion: rawSnap.currentSubRegion ? { ...rawSnap.currentSubRegion, base: clearBase } : rawSnap.currentSubRegion,
    environment: {
      ...rawSnap.environment,
      base: clearBase,
      weather: clearBase,
      weatherKind: 'clear',
      weatherIcon: 'sun'
    }
  };
  const preProbe = evaluatePhenology(validSnapshot, [], null, phenoCatalog, { sampled: true, turnCtx: { msgId: 3 } });
  const manaOffset = 38 - preProbe.slots.mana.value;
  const imbOffset = 10 - preProbe.slots.imbalance.value;
  const blackboard = {
    activeCrossTickEffects: [
      { axis: 'slot.mana', offset: manaOffset },
      { axis: 'slot.imbalance', offset: imbOffset }
    ]
  };

  // Ledger with ONLY available offer needing 露蜜 -> getAcceptedCommissionMaterialSet MUST be empty!
  let ledger = ingestCommissionOffers(
    createEmptyCommissionLedger(3),
    parseCommissionOffersFromText('<commission_offer>[{"trade":"alchemy","title":"晨露中和剂","materials":["露蜜×3"]}]</commission_offer>', { floor: 2 }),
    { floor: 2 }
  ).ledger;
  assert.equal(getAcceptedCommissionMaterialSet(ledger).size, 0, 'unaccepted available commission must NOT enter accepted material set');

  const baseEval = evaluatePhenology(validSnapshot, [], null, phenoCatalog, {
    blackboard,
    sampled: true,
    turnCtx: { msgId: 3, auditInjection: true, commissionMaterials: [...getAcceptedCommissionMaterialSet(ledger)] }
  });
  const baseProb = baseEval.probabilities[lumiPheno.id];
  assert.ok(baseProb > 0, `回馈予露蜜 is eligible in 霜叶之森 morning (baseProb=${baseProb})`);
  assert.equal(baseEval.commissionBoosts[lumiPheno.id], undefined);

  // Now ACCEPT the commission -> 露蜜 enters accepted material set -> 回馈予露蜜 weight is boosted by ×2.0!
  ledger = mutateCommissionItemStatus(ledger, 'comm_f2_1', 'accepted', 2).ledger;
  assert.deepEqual([...getAcceptedCommissionMaterialSet(ledger)], ['露蜜']);

  const boostedEval = evaluatePhenology(validSnapshot, [], null, phenoCatalog, {
    blackboard,
    sampled: true,
    turnCtx: { msgId: 3, auditInjection: true, commissionMaterials: [...getAcceptedCommissionMaterialSet(ledger)] }
  });
  const boostedProb = boostedEval.probabilities[lumiPheno.id];
  assert.equal(PHENOLOGY_COMMISSION_BOOST, 2.0);
  assert.ok(boostedProb > baseProb, `accepted 露蜜 commission boosts 回馈予露蜜 probability (${baseProb} -> ${boostedProb})`);
  assert.deepEqual(boostedEval.commissionBoosts[lumiPheno.id], ['露蜜']);
  const auditCand = boostedEval.auditDraw.candidates.find(c => c.id === lumiPheno.id);
  assert.equal(auditCand?.commissionBoosted, true);
  assert.deepEqual(auditCand?.commissionMaterials, ['露蜜']);

  // Hard gate check: in rainy weather (天色前提: 无雨雪 fails!), even accepted 露蜜 MUST NOT bypass hard gate!
  const rainySnapshot = {
    ...validSnapshot,
    currentRegion: { ...(validSnapshot.currentRegion || {}), base: { kind: 'rain', icon: 'rain' } },
    currentSubRegion: { ...(validSnapshot.currentSubRegion || {}), base: { kind: 'rain', icon: 'rain' } },
    environment: { ...validSnapshot.environment, base: { kind: 'rain', icon: 'rain' }, weather: { kind: 'rain', icon: 'rain' } }
  };
  const blockedEval = evaluatePhenology(rainySnapshot, [], null, phenoCatalog, {
    blackboard,
    sampled: true,
    turnCtx: { msgId: 3, commissionMaterials: ['露蜜'] }
  });
  assert.equal(blockedEval.probabilities[lumiPheno.id] || 0, 0, 'commission boost never bypasses weather/geo/time hard gates');
});

test('B & D: Master Control puts 委托 switch in 图鉴启用 group (no legacy 委托辅助 shell), creature probFrac===null renders — instead of 0% with cooldown/near reasons, and 真菌洼地 multi-segment path resolves to endless_trees/trees_outposts', () => {
  // 1. Geography path resolution for 无尽树海-浅层区域-真菌洼地-荧光树洞
  const loc = resolveLocation('阿斯塔利亚大陆南部区域-无尽树海-浅层区域-真菌洼地-荧光树洞');
  assert.equal(loc.regionId, 'endless_trees');
  assert.equal(loc.subRegionId, 'trees_outposts');
  assert.equal(loc.explicitSubRegionId, 'trees_outposts');
  assert.equal(loc.isOutdoor, true);
  assert.equal(loc.sanctuary, null);

  // Legacy composite alias 永寂雷林与真菌洼地 still preserves trees_thunder_rot compatibility
  const legacyLoc = resolveLocation('永寂雷林与真菌洼地');
  assert.equal(legacyLoc.regionId, 'endless_trees');
  assert.equal(legacyLoc.subRegionId, 'trees_thunder_rot');

  // 2. Creature Codex Page: probFrac === null renders 本区概率 — (NOT 本区概率 0%), and locked/nearActive 0% exposes 冷却中 / 近观优先
  const { JSDOM } = (() => {
    try { return require('jsdom'); } catch { return { JSDOM: null }; }
  })();
  if (JSDOM) {
    const dom = new JSDOM('<!doctype html><html><body><div id="modal"></div></body></html>');
    const doc = dom.window.document;
    const modal = doc.getElementById('modal');
    const monsters = [
      { codexId: 'm_blue_shroom', name: '蓝伞活菇', category: '自然魔物', lifeLevel: { min: 1, max: 1 }, admission: { channel: 'wild_encounter', poolEligible: true }, fragments: [] },
      { codexId: 'm_red_shroom', name: '红斑毒菇', category: '自然魔物', lifeLevel: { min: 1, max: 2 }, admission: { channel: 'wild_encounter', poolEligible: true }, fragments: [] },
      { codexId: 'm_brown_shroom', name: '褐伞活菇', category: '自然魔物', lifeLevel: { min: 1, max: 1 }, admission: { channel: 'wild_encounter', poolEligible: true }, fragments: [] }
    ];
    const presById = {
      m_blue_shroom: { poolSource: 'wild', probFrac: null, radarProbabilityReason: null, admission: monsters[0].admission, activeHere: false },
      m_red_shroom: { poolSource: 'wild', probFrac: 0, radarProbabilityReason: '场景冷却，不重抽', admission: monsters[1].admission, activeHere: false },
      m_brown_shroom: { poolSource: 'wild', probFrac: 0, radarProbabilityReason: '本轮近观优先', admission: monsters[2].admission, activeHere: false }
    };
    const UI = createInitialUiState('《》');
    UI.codexHeroSeen = true;
    UI.codexOpen = true;
    UI.codexDomain = 'creature';
    UI.doc = doc;
    let commOn = true;
    const api = {
      domains: {
        getCatalog: d => d === 'creature' ? { all: monsters, entries: monsters } : { all: [], plants: [], materials: [] },
        getEvaluatedState: d => d === 'creature' ? { enabled: true, entries: monsters, rows: [], unlocked: {}, fragmentLights: {} } : {}
      },
      codex: {
        getDomainCodex: () => ({ unlocked: { m_blue_shroom: true, m_red_shroom: true, m_brown_shroom: true }, fragmentLights: {}, imageUnmasked: {} }),
        getEntryPresentation: ref => presById[ref?.entryId] || null,
        getDisclosureIndex: () => ({ rows: [] })
      },
      pool: {
        isDomainEnabled: () => true,
        setDomainEnabled: () => {},
        getItemPolicy: () => ({ mode: 'normal', muted: false }),
        getGlobalPolicy: () => ({ unlockedMode: 'downweight', hideSeenOnMap: false })
      },
      commission: {
        getState: () => ({
          enabled: commOn, pureChassisMode: false, standby: false, occultEnabled: true, maxCount: 3,
          trades: ['forging', 'alchemy', 'cooking', 'tailoring'],
          regionLabel: '无尽树海', lastRefreshStatus: 'failed', lastRefreshNote: '上轮正文未返回委托回执，待下轮重试',
          pendingRefresh: false, needsRefresh: true, counts: { accepted: 0, available: 1, total: 1 },
          availableItems: [{
            id: 'comm_f2_1', status: 'available', grade: 'C', trade: 'alchemy', tradeLabel: '炼金',
            occult: true, occultTrait: '需保留金曜破晓定性', title: '晨露舒缓饮', publisher: '林间草药师',
            target: '晨露舒缓饮×2', reason: '为巡林队调配解乏晨饮', summary: '为巡林队调配解乏晨饮',
            materials: ['露蜜'], materialSpecs: [{ name: '露蜜', qty: '2', originHint: '可前往无尽树海北部采集，或于市集采购' }],
            reward: '180钱', pickup: '草药铺柜台交付'
          }],
          acceptedItems: [], abandonedItems: []
        }),
        setEnabled: next => { commOn = Boolean(next); }
      },
      store: {
        getPrefs: () => ({ commissionEnabled: commOn, commissionMax: 3, commissionTrades: ['forging', 'alchemy', 'cooking', 'tailoring'], disclosureCardsEnabled: true, disclosureCardsMax: 2 }),
        getPureChassisMode: () => false
      }
    };
    const ctx = { UI, opts: { api }, host: { localStorage: createMemoryStorage() }, savePrefs() {}, renderAll() {} };
    const shell = ensureWorkbenchShell(modal, ctx);

    const creaturePage = createCreatureCodexPage(ctx);
    creaturePage.render(ctx, shell, { selectedId: 'm_blue_shroom', subkind: 'monster' }, { domainChanged: true });
    const creatureHtml = shell.bodyDiv.innerHTML;
    assert.ok(creatureHtml.includes('本区概率 —'), 'probFrac === null renders 本区概率 — instead of 0%');
    assert.ok(!creatureHtml.includes('蓝伞活菇</b></div><div class="aw-codex-item-sub">[自然魔物] · 第1层级</div></div><span class="aw-tag-pill" data-aw-admission-channel="wild">本区概率 0%'), 'null probFrac never shows 本区概率 0%');
    assert.ok(creatureHtml.includes('本区概率 0% · 冷却中'), 'locked cooldown 0% exposes 冷却中');
    assert.ok(creatureHtml.includes('本区概率 0% · 近观优先'), 'nearActive 0% exposes 近观优先');

    // 3. Master Control: 委托 chip sits inside [data-aw-domain-toggle-group="1"] and [data-aw-master-card="commission"] is gone
    UI.codexDomain = 'master';
    const masterPage = createMasterControlCodexPage(ctx);
    masterPage.render(ctx, shell, {}, { domainChanged: true });
    const toggleGroup = shell.bodyDiv.querySelector('[data-aw-domain-toggle-group="1"]');
    assert.ok(toggleGroup, 'renders 图鉴启用 toggle group');
    const commChip = toggleGroup.querySelector('[data-aw-domain-toggle="commission"]');
    assert.ok(commChip, '委托 switch is inside 图鉴启用 toggle group alongside the 6 domain switches');
    assert.equal(commChip.textContent, '委托');
    assert.equal(shell.bodyDiv.querySelector('[data-aw-master-card="commission"]'), null, 'legacy misleading 委托辅助 card removed');

    destroyWorkbenchShell(shell);
    dom.window.close();
  }
});
