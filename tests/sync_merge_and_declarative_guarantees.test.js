'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  BRIDGE_BOOK_NAME,
  LEGACY_BRIDGE_BOOK_NAME,
  BRIDGE_ENTRY_NAME,
  LEGACY_BRIDGE_ENTRY_NAME,
  isBridgeEntry,
  isStandaloneBridgeBookName,
  extractBridgeSlotVarKey
} = require('../src/catalog/worldbookTitleCatalog');
const { createInjectionRegistry, BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT } = require('../src/injectionRegistry');
const { createDomainRegistry } = require('../src/domainRegistry');
const { inspectWorldbookCompatibility, evaluateUpdateState } = require('../src/versioning');
const { listAvailableWorldbooks } = require('../src/devEditor');
const { createAuthoringRegistry } = require('../src/authoringRegistry');
const { poolAdmResolve, poolAdmGuaranteedMode } = require('../src/poolAdmission');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { evaluatePhenology } = require('../src/phenology');
const { parseLoreEntries, readLoreDossier } = require('../src/loreScanner');
const { formatWeatherLoreForPrompt } = require('../src/bridge');
const { computeWorldWeather, createWeatherDomain } = require('../src/engine');
const { resolveLocation } = require('../src/regions');
const { bootAstariaWeather } = require('../src/main');

const ROOT = path.resolve(__dirname, '..');
const WB_PATH = path.join(ROOT, 'worldbooks', '世界的世界书.json');

function loadRealWorldbookRows() {
  const raw = JSON.parse(fs.readFileSync(WB_PATH, 'utf8'));
  return Object.values(raw.entries || {}).map(row => ({ ...structuredClone(row), _world: '世界的世界书' }));
}

function buildTestInjectionRegistry() {
  const domains = createDomainRegistry();
  domains.registerDomain({
    id: 'weather',
    order: 10,
    defaultEnabled: true,
    evaluate: () => ({ prompt: 'w' }),
    injectionSlot: { domainId: 'weather', entryName: BRIDGE_ENTRY_NAME, depth: 0, order: 504, renderPrompt: () => 'w' }
  });
  domains.registerDomain({
    id: 'creature',
    order: 20,
    defaultEnabled: true,
    evaluate: () => ({ prompt: 'c' }),
    injectionSlot: { domainId: 'creature', entryName: '[DLC][生物][前端生物生态注入]', depth: 0, order: 505, renderPrompt: () => 'c' }
  });
  domains.registerDomain({
    id: 'book',
    order: 50,
    defaultEnabled: true,
    evaluate: () => ({}),
    injectionSlot: BOOK_INJECTION_SLOT,
    extraInjectionSlots: [BOOK_SHOP_SLOT]
  });
  const reg = createInjectionRegistry(domains);
  reg.registerSummarySlot();
  return reg;
}

test('Block 1A: merged worldbook mode detects 6 EJS slots in 世界的世界书.json, never calls createOrReplaceWorldbook, and unbinds leftover legacy bridge books', async () => {
  assert.equal(BRIDGE_BOOK_NAME, '阿斯塔利亚同步');
  assert.equal(LEGACY_BRIDGE_BOOK_NAME, '阿斯塔利亚天象同步');
  assert.equal(BRIDGE_ENTRY_NAME, '[DLC][天气][前端同步注入]');
  assert.equal(LEGACY_BRIDGE_ENTRY_NAME, '[DLC][天气][前端天象同步注入]');
  assert.equal(isStandaloneBridgeBookName('阿斯塔利亚同步'), true);
  assert.equal(isStandaloneBridgeBookName('阿斯塔利亚天象同步'), true);
  assert.equal(isStandaloneBridgeBookName('世界的世界书'), false);

  const mainRows = loadRealWorldbookRows();
  const bridgeUids = mainRows.filter(isBridgeEntry).map(r => r.uid).sort((a, b) => a - b);
  assert.deepEqual(bridgeUids, [219, 220, 221, 222, 223, 224], 'all 6 standalone EJS slots exist in 世界的世界书.json');
  for (const uid of bridgeUids) {
    const row = mainRows.find(r => r.uid === uid);
    assert.equal(row.constant, true);
    assert.equal(row.disable, false);
    assert.equal(row.depth, 0);
    assert.equal(row.position, 4);
    assert.equal(row.role, 0);
    assert.ok(extractBridgeSlotVarKey(row));
  }

  let writeCount = 0;
  let globalBooks = ['世界的世界书', LEGACY_BRIDGE_BOOK_NAME];
  const host = {
    getCharWorldbookNames: async () => ({ primary: '世界的世界书', additional: [] }),
    getGlobalWorldbookNames: async () => [...globalBooks],
    rebindGlobalWorldbooks: async next => { globalBooks = [...next]; return true; },
    getWorldbook: async name => (name === '世界的世界书' ? structuredClone(mainRows) : []),
    createOrReplaceWorldbook: async () => { writeCount++; }
  };

  const reg = buildTestInjectionRegistry();
  const res = await reg.ensureBridgeWorldbookSlots(host);
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'merged');
  assert.equal(res.bookName, '世界的世界书');
  assert.deepEqual(res.unboundLegacyBooks, [LEGACY_BRIDGE_BOOK_NAME]);
  assert.equal(writeCount, 0, 'merged mode must NEVER call createOrReplaceWorldbook');
  assert.deepEqual(globalBooks, ['世界的世界书'], 'legacy standalone bridge book unbound to prevent double injection');

  const wbReport = inspectWorldbookCompatibility(mainRows, { bridgeResult: res });
  assert.equal(wbReport.status, 'matched');
  assert.equal(wbReport.bridgeState, 'merged_ready');
  assert.equal(wbReport.bridgeDisabled, false);
  assert.equal(wbReport.duplicateBridgeWarning, undefined);

  // Local try/catch isolation: throwing rebindGlobalWorldbooks in merged mode never crashes ensureBridgeWorldbookSlots
  let throwingGlobals = ['世界的世界书', BRIDGE_BOOK_NAME];
  const throwingUnbindHost = {
    ...host,
    getGlobalWorldbookNames: async () => [...throwingGlobals],
    rebindGlobalWorldbooks: async () => { throw new Error('global_settings_locked'); }
  };
  const unbindFailRes = await reg.ensureBridgeWorldbookSlots(throwingUnbindHost);
  assert.equal(unbindFailRes.ok, true, 'merged slots remain usable even if legacy unbind throws');
  assert.equal(unbindFailRes.mode, 'merged');
  assert.deepEqual(unbindFailRes.lingeringBridgeBooks, [BRIDGE_BOOK_NAME]);
  assert.equal(unbindFailRes.unbindError, 'global_settings_locked');
  const unbindFailReport = inspectWorldbookCompatibility(mainRows, { bridgeResult: unbindFailRes });
  assert.equal(unbindFailReport.status, 'matched');
  assert.equal(unbindFailReport.bridgeState, 'unbind_failed');
  assert.equal(unbindFailReport.bridgeUnbindError, 'global_settings_locked');
  assert.match(unbindFailReport.duplicateBridgeWarning, /自动解绑旧同步书「阿斯塔利亚同步」失败（global_settings_locked）/);

  // Missing rebindGlobalWorldbooks API also marks unbind_failed (no_api) so UI only prompts on real failure
  const noApiUnbindRes = await reg.ensureBridgeWorldbookSlots({
    ...host,
    getGlobalWorldbookNames: async () => ['世界的世界书', LEGACY_BRIDGE_BOOK_NAME],
    rebindGlobalWorldbooks: undefined
  });
  assert.equal(noApiUnbindRes.ok, true);
  assert.equal(noApiUnbindRes.mode, 'merged');
  assert.deepEqual(noApiUnbindRes.lingeringBridgeBooks, [LEGACY_BRIDGE_BOOK_NAME]);
  assert.equal(noApiUnbindRes.unbindError, 'no_api');
  const noApiReport = inspectWorldbookCompatibility(mainRows, { bridgeResult: noApiUnbindRes });
  assert.equal(noApiReport.bridgeState, 'unbind_failed');
  assert.match(noApiReport.duplicateBridgeWarning, /自动解绑旧同步书「阿斯塔利亚天象同步」失败（当前环境不支持自动修改全局世界书）/);

  // Explicit dry-run probe ({ readOnly: true }) never mutates globals and never emits a premature failure warning
  let coldRebindCalls = 0;
  const coldMergedRes = await reg.ensureBridgeWorldbookSlots({
    ...host,
    getGlobalWorldbookNames: async () => ['世界的世界书', LEGACY_BRIDGE_BOOK_NAME],
    rebindGlobalWorldbooks: async () => { coldRebindCalls++; return true; }
  }, undefined, { readOnly: true });
  assert.equal(coldRebindCalls, 0, 'explicit readOnly probe must not mutate global worldbook bindings');
  assert.equal(coldMergedRes.ok, true);
  assert.equal(coldMergedRes.mode, 'merged');
  assert.deepEqual(coldMergedRes.lingeringBridgeBooks, [LEGACY_BRIDGE_BOOK_NAME]);
  const probeReport = inspectWorldbookCompatibility(mainRows, { bridgeResult: coldMergedRes });
  assert.equal(probeReport.duplicateBridgeWarning, undefined, 'dry-run probe without unbindError must not flash warning');

  // Disabling a required merged slot reports merged_slots_disabled and wb_partial_disabled
  const brokenRows = structuredClone(mainRows);
  brokenRows.find(r => r.uid === 220).disable = true;
  const brokenHost = {
    ...host,
    getWorldbook: async name => (name === '世界的世界书' ? brokenRows : [])
  };
  const brokenRes = await reg.ensureBridgeWorldbookSlots(brokenHost);
  assert.equal(brokenRes.ok, false);
  assert.equal(brokenRes.mode, 'merged');
  assert.equal(brokenRes.reason, 'merged_slots_disabled');
  assert.deepEqual(brokenRes.missingSlots, ['astaria_creature_inject']);
  const brokenReport = inspectWorldbookCompatibility(brokenRows, { bridgeResult: brokenRes });
  assert.equal(brokenReport.status, 'wb_partial_disabled');
  assert.equal(brokenReport.bridgeState, 'merged_slots_disabled');
  assert.match(brokenReport.detailMessage, /阿斯塔利亚同步/);

  // If creature domain itself is disabled by user policy, disabled uid=220 is NOT flagged as broken
  const okWhenDomainDisabled = await reg.ensureBridgeWorldbookSlots(brokenHost, id => id !== 'creature');
  assert.equal(okWhenDomainDisabled.ok, true);
  assert.equal(okWhenDomainDisabled.mode, 'merged');

  // DevEditor and AuthoringRegistry exclude merged EJS slots and both bridge book names
  const availBooks = await listAvailableWorldbooks({
    getWorldbookNames: () => ['世界的世界书', BRIDGE_BOOK_NAME, LEGACY_BRIDGE_BOOK_NAME]
  });
  assert.deepEqual(availBooks, ['世界的世界书']);

  const auth = createAuthoringRegistry(host);
  const weatherDom = createWeatherDomain();
  auth.registerAdapter('weather', weatherDom.authoring);
  const importedWeather = await auth.importWorldbook('weather', mainRows);
  assert.ok(Array.isArray(importedWeather.entries) && importedWeather.entries.length >= 80);
  assert.equal(importedWeather.entries.some(item => String(item.name || item.comment || '').includes('前端同步注入') || String(item.name || item.comment || '').includes('随机灾厄调度器')), false);
});

test('Block 1B: standby/legacy paths never auto-create or auto-bind 阿斯塔利亚同步; cold start is strictly read-only; explicit manual bind/unbind & UI prompts distinguish all 5 states', async () => {
  const reg = buildTestInjectionRegistry();

  // 1. Standby when not in card / no active books / empty scannedRows / unrelated non-Astaria card
  let lobbyWrites = 0;
  let lobbyRebinds = 0;
  const lobbyHost = {
    getCharWorldbookNames: async () => ({ primary: null, additional: [] }),
    getChatWorldbookName: async () => null,
    getGlobalWorldbookNames: async () => [],
    getWorldbook: async () => [],
    createOrReplaceWorldbook: async () => { lobbyWrites++; },
    rebindGlobalWorldbooks: async () => { lobbyRebinds++; }
  };
  const pendingNoCard = await reg.ensureBridgeWorldbookSlots(lobbyHost);
  assert.deepEqual(pendingNoCard, { ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending' });
  const pendingEmptyScan = await reg.ensureBridgeWorldbookSlots(lobbyHost, undefined, { scannedRows: [] });
  assert.deepEqual(pendingEmptyScan, { ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending' });
  const unrelatedCardRes = await reg.ensureBridgeWorldbookSlots({
    ...lobbyHost,
    getCharWorldbookNames: async () => ({ primary: '现代校园设定集', additional: [] }),
    getWorldbook: async () => [{ uid: 1, comment: '人物档案', content: '普通角色设定', disable: false }]
  });
  assert.deepEqual(unrelatedCardRes, { ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending' });
  assert.equal(lobbyWrites, 0);
  assert.equal(lobbyRebinds, 0);
  const pendingReport = inspectWorldbookCompatibility([], { bridgeResult: pendingNoCard });
  assert.equal(pendingReport.status, 'wb_missing');
  assert.equal(pendingReport.bridgeState, 'pending');
  assert.equal(pendingReport.statusLabel, '未进卡/待机');

  // 2. Legacy Astaria worldbook without merged slots (and without standalone sync book): no auto write, no auto rebind
  const legacyMainRows = [
    { uid: 1, comment: '[DLC][天气][世界天象总览] v2.2.0', content: '// @version v2.2.0\n总览', disable: false, key: ['脚本托管中，不要念这句话喔'] },
    { uid: 2, comment: '[DLC][天气][流星雨]', content: '自然天象-流星雨:\n  天象层级: 星穹\n  景象: 流星划过夜空。', disable: false, key: ['脚本托管中，不要念这句话喔'] }
  ];
  const books = new Map([
    ['旧版世界书', legacyMainRows]
  ]);
  let globalBooks = ['旧版世界书'];
  const writes = [];
  const rebinds = [];
  const host = {
    getCharWorldbookNames: async () => ({ primary: '旧版世界书', additional: [] }),
    getGlobalWorldbookNames: async () => [...globalBooks],
    rebindGlobalWorldbooks: async next => { rebinds.push([...next]); globalBooks = [...next]; return true; },
    getWorldbook: async name => structuredClone(books.get(name) || []),
    createOrReplaceWorldbook: async (name, entries) => {
      writes.push(name);
      books.set(name, structuredClone(entries));
    }
  };

  const missingMergedRes = await reg.ensureBridgeWorldbookSlots(host);
  assert.deepEqual(missingMergedRes, {
    ok: false,
    mode: 'missing_merged_slots',
    bookName: '旧版世界书',
    reason: 'missing_merged_slots'
  });
  assert.deepEqual(writes, [], 'ensureBridgeWorldbookSlots must NEVER auto-create 阿斯塔利亚同步');
  assert.deepEqual(rebinds, [], 'ensureBridgeWorldbookSlots must NEVER auto-rebind global worldbooks on missing slots');
  const missingMergedReport = inspectWorldbookCompatibility(legacyMainRows, { bridgeResult: missingMergedRes });
  assert.equal(missingMergedReport.status, 'matched', 'v2.2.0 (>= 2.0.0) compatibility judgment preserved');
  assert.equal(missingMergedReport.bridgeState, 'missing_merged_slots');
  assert.match(missingMergedReport.legacyUpgradeHint, /更新至最新世界书 v2\.2\.4 即可消除旧版全局同步书/);
  assert.equal(missingMergedReport.duplicateBridgeWarning, undefined);

  // 3. Legacy Astaria worldbook with already-bound standalone sync book: default untouched, concise single upgrade hint
  books.set(LEGACY_BRIDGE_BOOK_NAME, [
    { uid: 0, name: LEGACY_BRIDGE_ENTRY_NAME, content: "<%- getLocalVar('astaria_weather_inject') %>", enabled: true }
  ]);
  globalBooks = ['旧版世界书', LEGACY_BRIDGE_BOOK_NAME];
  const legacyStandaloneRes = await reg.ensureBridgeWorldbookSlots(host);
  assert.deepEqual(legacyStandaloneRes, {
    ok: true,
    mode: 'legacy_standalone',
    bookName: LEGACY_BRIDGE_BOOK_NAME,
    mainBookName: '旧版世界书'
  });
  assert.deepEqual(writes, [], 'existing legacy standalone bridge book is not rewritten automatically');
  assert.deepEqual(rebinds, [], 'existing legacy standalone bridge book is not rebound automatically');
  const legacyStandaloneReport = inspectWorldbookCompatibility([
    ...legacyMainRows.map(r => ({ ...r, _world: '旧版世界书' })),
    { uid: 0, name: LEGACY_BRIDGE_ENTRY_NAME, content: "<%- getLocalVar('astaria_weather_inject') %>", disable: false, _world: LEGACY_BRIDGE_BOOK_NAME }
  ], { bridgeResult: legacyStandaloneRes });
  assert.equal(legacyStandaloneReport.status, 'matched');
  assert.equal(legacyStandaloneReport.bridgeState, 'legacy_standalone');
  assert.match(legacyStandaloneReport.legacyUpgradeHint, /兼容运行.*更新至最新世界书 v2\.2\.4 即可消除旧版全局同步书/);
  const legacyEval = evaluateUpdateState({ wbReport: legacyStandaloneReport });
  assert.match(legacyEval.worldbookUpdateHint, /兼容运行.*更新至最新世界书 v2\.2\.4 即可消除旧版全局同步书/);

  // 4. Explicit programmatic bindStandaloneBridgeBook creates 阿斯塔利亚同步 ONLY when explicitly called
  const manualBindRes = await reg.bindStandaloneBridgeBook(host);
  assert.equal(manualBindRes.ok, true);
  assert.equal(manualBindRes.mode, 'legacy_standalone');
  assert.equal(manualBindRes.bookName, BRIDGE_BOOK_NAME);
  assert.deepEqual(writes, [BRIDGE_BOOK_NAME]);
  assert.deepEqual(globalBooks, ['旧版世界书', BRIDGE_BOOK_NAME]);

  // Refuses programmatic standalone bind when main worldbook already has merged EJS slots
  const mergedGuardRes = await reg.bindStandaloneBridgeBook({
    ...host,
    getCharWorldbookNames: async () => ({ primary: '世界的世界书', additional: [] }),
    getGlobalWorldbookNames: async () => ['世界的世界书'],
    getWorldbook: async name => (name === '世界的世界书' ? loadRealWorldbookRows() : [])
  });
  assert.equal(mergedGuardRes.ok, false);
  assert.equal(mergedGuardRes.reason, 'already_merged');

  // 5. Cold start bootAstariaWeather(init) in no-card lobby & legacy worldbook never writes worldbooks or rebinds globals
  let bootWbWrites = 0;
  let bootRebinds = 0;
  let bootScriptWrites = 0;
  const coldBootHost = {
    localStorage: { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } },
    getVariables: () => ({}),
    insertOrAssignVariables: () => {},
    getCharWorldbookNames: async () => ({ primary: null, additional: [] }),
    getChatWorldbookName: async () => null,
    getGlobalWorldbookNames: async () => [],
    getWorldbookNames: async () => ['旧版世界书'],
    getWorldbook: async name => (name === '旧版世界书'
      ? [...legacyMainRows, { uid: 38, comment: '[DLC][神秘学][七曜星辰与群星司职总则] v2.2.0', disable: false, enabled: true }]
      : []),
    createOrReplaceWorldbook: async () => { bootWbWrites++; },
    rebindGlobalWorldbooks: async () => { bootRebinds++; },
    updateScriptTreesWith: async () => { bootScriptWrites++; },
    fetch: async () => ({ ok: false, status: 404 })
  };
  bootAstariaWeather(coldBootHost);
  try {
    const { api } = await coldBootHost.AstariaWeather.ready;
    assert.equal(bootWbWrites, 0, 'cold start init() must NEVER call createOrReplaceWorldbook');
    assert.equal(bootRebinds, 0, 'cold start init() in lobby must NEVER call rebindGlobalWorldbooks');
    assert.equal(bootScriptWrites, 0, 'cold start init() must NEVER write host script trees');
    const verSt = api.cdn.getVersionState();
    assert.equal(verSt.wbReport.status, 'wb_missing');
    assert.equal(verSt.wbReport.bridgeState, 'pending');
  } finally {
    coldBootHost.__astariaWeatherTeardown?.();
  }

  // 6. Cold start bootAstariaWeather(init) on NEW merged worldbook silently auto-unbinds leftover global sync book!
  let mergedBootWrites = 0;
  let mergedBootGlobals = ['世界的世界书', BRIDGE_BOOK_NAME, LEGACY_BRIDGE_BOOK_NAME];
  const mergedRealRows = loadRealWorldbookRows();
  const mergedBootHost = {
    localStorage: { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } },
    getVariables: () => ({}),
    insertOrAssignVariables: () => {},
    getCharWorldbookNames: async () => ({ primary: '世界的世界书', additional: [] }),
    getChatWorldbookName: async () => null,
    getGlobalWorldbookNames: async () => [...mergedBootGlobals],
    getWorldbookNames: async () => ['世界的世界书', BRIDGE_BOOK_NAME, LEGACY_BRIDGE_BOOK_NAME],
    getWorldbook: async name => {
      if (name === '世界的世界书') return structuredClone(mergedRealRows);
      if (isStandaloneBridgeBookName(name)) {
        return [{ uid: 0, name: BRIDGE_ENTRY_NAME, content: "<%- getLocalVar('astaria_weather_inject') %>", enabled: true }];
      }
      return [];
    },
    createOrReplaceWorldbook: async () => { mergedBootWrites++; },
    rebindGlobalWorldbooks: async next => { mergedBootGlobals = [...next]; return true; },
    updateScriptTreesWith: async () => {},
    fetch: async () => ({ ok: false, status: 404 })
  };
  bootAstariaWeather(mergedBootHost);
  try {
    const { api } = await mergedBootHost.AstariaWeather.ready;
    assert.equal(mergedBootWrites, 0, 'merged worldbook cold boot never writes any worldbook');
    assert.deepEqual(mergedBootGlobals, ['世界的世界书'], 'merged worldbook cold boot silently unbinds all legacy global sync books immediately');
    const verSt = api.cdn.getVersionState();
    assert.equal(verSt.wbReport.status, 'matched');
    assert.equal(verSt.wbReport.bridgeState, 'merged_ready');
    assert.equal(verSt.wbReport.duplicateBridgeWarning, undefined, 'zero duplicate bridge warning after silent auto-unbind');
    assert.equal(verSt.worldbookUpdateHint, '', 'zero update hint clutter on latest merged worldbook');
  } finally {
    mergedBootHost.__astariaWeatherTeardown?.();
  }

  // 7. Cold start bootAstariaWeather(init) on LEGACY worldbook + global sync book leaves globals untouched
  let legacyBootWrites = 0;
  let legacyBootRebinds = 0;
  let legacyBootGlobals = ['旧版世界书', BRIDGE_BOOK_NAME];
  const legacyBootHost = {
    localStorage: { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } },
    getVariables: () => ({}),
    insertOrAssignVariables: () => {},
    getCharWorldbookNames: async () => ({ primary: '旧版世界书', additional: [] }),
    getChatWorldbookName: async () => null,
    getGlobalWorldbookNames: async () => [...legacyBootGlobals],
    getWorldbookNames: async () => ['旧版世界书', BRIDGE_BOOK_NAME],
    getWorldbook: async name => {
      if (name === '旧版世界书') return structuredClone(legacyMainRows);
      if (name === BRIDGE_BOOK_NAME) {
        return [{ uid: 0, name: BRIDGE_ENTRY_NAME, content: "<%- getLocalVar('astaria_weather_inject') %>", enabled: true }];
      }
      return [];
    },
    createOrReplaceWorldbook: async () => { legacyBootWrites++; },
    rebindGlobalWorldbooks: async next => { legacyBootRebinds++; legacyBootGlobals = [...next]; return true; },
    updateScriptTreesWith: async () => {},
    fetch: async () => ({ ok: false, status: 404 })
  };
  bootAstariaWeather(legacyBootHost);
  try {
    const { api } = await legacyBootHost.AstariaWeather.ready;
    assert.equal(legacyBootWrites, 0, 'legacy worldbook cold boot never writes any worldbook');
    assert.equal(legacyBootRebinds, 0, 'legacy worldbook cold boot leaves existing global sync book untouched');
    assert.deepEqual(legacyBootGlobals, ['旧版世界书', BRIDGE_BOOK_NAME]);
    const verSt = api.cdn.getVersionState();
    assert.equal(verSt.wbReport.status, 'matched');
    assert.equal(verSt.wbReport.bridgeState, 'legacy_standalone');
    assert.equal(verSt.wbReport.duplicateBridgeWarning, undefined);
    assert.match(verSt.worldbookUpdateHint, /兼容运行.*更新至最新世界书 v2\.2\.4 即可消除旧版全局同步书/);
  } finally {
    legacyBootHost.__astariaWeatherTeardown?.();
  }
});

test('Block 2: generic declarative 条件必现·百楼唯一 enforces 120-floor uniqueness window and recovers on floor 121 without hardcoding names', () => {
  // 1. Ordinary 条件必现 preserves exact legacy return shape (zero extra keys)
  const plainAdm = poolAdmResolve({ name: '普通必现', content: '景象: 测试', fields: { 刷新模式: '条件必现' } }, { id: 'phenology' });
  assert.deepEqual(plainAdm, {
    wikiEligible: true,
    poolEligible: true,
    channel: 'phenology_pool',
    badgeText: '条件显现',
    reason: 'guaranteed_scene',
    scheduleKind: 'guaranteed_scene'
  });

  // 2. 条件必现·百楼唯一 (and separator variants) attaches uniqueWindowFloors: 120
  for (const raw of ['条件必现·百楼唯一', '条件必现_百楼唯一', '条件必现-百楼唯一']) {
    const adm = poolAdmResolve({ name: '百楼唯一', content: '景象: 测试', fields: { 刷新模式: raw } }, { id: 'phenology' });
    assert.equal(adm.scheduleKind, 'guaranteed_scene');
    assert.equal(adm.uniqueWindowFloors, 120);
    assert.equal(adm.badgeText, '条件显现 · 百楼唯一');
    assert.equal(poolAdmGuaranteedMode(raw)?.uniqueWindowFloors, 120);
  }

  // 3. Generic synthetic phenomenon (arbitrary name, proving zero hardcoding)
  const phenoRows = [
    {
      uid: 901,
      comment: '[DLC][现象][测试百楼唯一幻景]',
      content: [
        '编号: 901',
        '测试百楼唯一幻景:',
        '  刷新模式: 条件必现·百楼唯一',
        '  现象归卷: 人文社会',
        '  现象分类: 良性',
        '  现象烈度: 显著',
        '  出现时段: 夜晚',
        '  天色前提: 无雨雪 + 无风暴',
        '  出现子区: 王都中部腹地',
        '  时令: 全年皆可',
        '  景象: 测试用百楼唯一幻景。'
      ].join('\n'),
      disable: false,
      key: ['脚本托管中，不要念这句话喔']
    },
    {
      uid: 902,
      comment: '[DLC][现象][测试普通必现幻景]',
      content: [
        '编号: 902',
        '测试普通必现幻景:',
        '  刷新模式: 条件必现',
        '  现象归卷: 人文社会',
        '  现象分类: 良性',
        '  现象烈度: 轻微',
        '  出现时段: 早晨',
        '  天色前提: 无雨雪 + 无风暴',
        '  出现子区: 雾晶港湾与照雾台地',
        '  时令: 全年皆可',
        '  景象: 测试用普通条件必现幻景。'
      ].join('\n'),
      disable: false,
      key: ['脚本托管中，不要念这句话喔']
    }
  ];
  const parsedPheno = parsePhenomenaEntries(phenoRows);
  const uniqueEntry = parsedPheno.find(e => e.name === '测试百楼唯一幻景');
  const plainEntry = parsedPheno.find(e => e.name === '测试普通必现幻景');
  const uniqueCatalog = { all: [uniqueEntry], enabled: [uniqueEntry] };
  const plainCatalog = { all: [plainEntry], enabled: [plainEntry] };
  assert.equal(uniqueEntry.uniqueWindowFloors, 120);
  assert.equal(plainEntry.uniqueWindowFloors, undefined);

  const baseNightSnap = computeWorldWeather({
    seed: 'test-unique-120',
    worldTime: '783年5月10日 夜晚',
    worldLocation: '王都艾瑟嘉德',
    msgId: 200
  });
  const loc = baseNightSnap.location;
  const nightTime = baseNightSnap.time;

  // Initial hit when prior history is empty
  const hit0 = evaluatePhenology(baseNightSnap, [], null, uniqueCatalog, { msgId: 200 });
  assert.equal(hit0.picked?.name, '测试百楼唯一幻景');

  // Blocked when present at 1 floor ago or 120th prior floor
  const makeFloor = (msgId, pickedIds) => ({
    msgId,
    generated: true,
    phenomenaPicked: pickedIds,
    snapshot: {
      time: { ...nightTime, totalSlots: Number(nightTime.totalSlots) - Math.max(0, 200 - Number(msgId)) },
      location: { regionId: loc.regionId, subRegionId: loc.subRegionId }
    }
  });
  const historyAt1 = [makeFloor(199, [uniqueEntry.id])];
  const blocked1 = evaluatePhenology(baseNightSnap, historyAt1, null, uniqueCatalog, { msgId: 200 });
  assert.notEqual(blocked1.picked?.name, '测试百楼唯一幻景', 'must not re-trigger on next floor');

  const historyAt120 = [];
  for (let i = 1; i <= 120; i++) {
    historyAt120.push(makeFloor(200 - i, i === 120 ? [uniqueEntry.id] : []));
  }
  assert.equal(historyAt120.length, 120);
  const blocked120 = evaluatePhenology(baseNightSnap, historyAt120, null, uniqueCatalog, { msgId: 200 });
  assert.notEqual(blocked120.picked?.name, '测试百楼唯一幻景', 'must remain blocked at floor 120 of window');

  // Recovers once pushed to 121st prior floor (outside slice(0, 120))
  const historyAt121 = [makeFloor(200, []), ...historyAt120];
  const recovered121 = evaluatePhenology({ ...baseNightSnap, msgId: 201 }, historyAt121, null, uniqueCatalog, { msgId: 201 });
  assert.equal(recovered121.picked?.name, '测试百楼唯一幻景', 'must recover automatically after 120 floors');

  // Ordinary 条件必现 still triggers even if picked 9 floors ago (past its moderate=8 slot cooldown)
  const morningSnap = computeWorldWeather({
    seed: 'test-unique-120',
    worldTime: '783年5月12日 早晨',
    worldLocation: '伯伦斯·雾晶-雾晶港',
    msgId: 210
  });
  const plainLoc = morningSnap.location;
  const plainTime = morningSnap.time;
  const plainHist = [];
  for (let i = 1; i <= 9; i++) {
    plainHist.push({
      msgId: 210 - i,
      generated: true,
      phenomenaPicked: i === 9 ? [plainEntry.id] : [],
      snapshot: {
        time: { ...plainTime, totalSlots: Number(plainTime.totalSlots) - i },
        location: { regionId: plainLoc.regionId, subRegionId: plainLoc.subRegionId }
      }
    });
  }
  const plainHit = evaluatePhenology(morningSnap, plainHist, null, plainCatalog, { msgId: 210 });
  assert.equal(plainHit.picked?.name, '测试普通必现幻景', 'ordinary 条件必现 unaffected by 120-floor lock');

  // Real worldbook verification: ONLY 不落辉光 has uniqueWindowFloors === 120
  const realRows = loadRealWorldbookRows();
  const realPheno = parsePhenomenaEntries(realRows);
  const uniquePhenoNames = realPheno.filter(e => e.uniqueWindowFloors === 120).map(e => e.name);
  assert.deepEqual(uniquePhenoNames, ['不落辉光']);
});

test('Block 3: generic declarative 转区必现 triggers on enter/leave of declared geoScope, skips internal/disabled/muted/no-prevLoc, and strips private field', () => {
  const rawWeather = [
    {
      uid: 950,
      comment: '[DLC][天气][测试转区送别雨]',
      content: [
        '编号: 950',
        '自然天象-测试转区送别雨:',
        '  天象层级: 大区',
        '  气象图标: 降雨',
        '  出现大区: 无',
        '  出现子区: 雾晶港湾与照雾台地',
        '  转区必现: 进入、离开',
        '  出现时段: 夜晚',
        '  天色前提: 雨/小雨/雾',
        '  三维约束:',
        '    寒暑: [10, 20]',
        '    水汽: [90, 99]',
        '    魔力: [80, 95]',
        '  景象: 测试用跨界送别细雨。',
        '  旅途钩子: 踏入或离开该子区时必定相逢。'
      ].join('\n'),
      disable: false,
      key: ['脚本托管中，不要念这句话喔']
    }
  ];
  const catalog = parseLoreEntries(rawWeather);
  const entry = catalog.byName['测试转区送别雨'];
  assert.ok(entry);
  assert.deepEqual(entry.rule.pool.transitionGuarantee, { enter: true, leave: true });
  assert.equal(readLoreDossier(entry.content, 'weather', entry.name).publicBody.includes('转区必现'), false, 'private field 转区必现 stripped from public dossier body');
  assert.equal(formatWeatherLoreForPrompt(entry).includes('转区必现'), false, 'private field 转区必现 stripped from delivered prompt');

  const locPort = resolveLocation('雾晶港');
  const locTerrace = resolveLocation('照雾台地');
  const locCapital = resolveLocation('王都艾瑟嘉德');
  assert.equal(locPort.subRegionId, 'bernes_port');
  assert.equal(locTerrace.subRegionId, 'bernes_port');
  assert.notEqual(locCapital.subRegionId, 'bernes_port');

  const baseParams = {
    seed: 'test-transition-guarantee',
    worldTime: '783年5月10日 中午',
    loreCatalog: catalog,
    msgId: 5
  };

  // 1. No previousLocation -> safely skipped (noon & axes do not match ordinary gate)
  const noPrev = computeWorldWeather({ ...baseParams, worldLocation: '雾晶港', previousLocation: null });
  assert.notEqual(noPrev.currentRegion.special?.name, '测试转区送别雨');

  // 2. Enter (王都艾瑟嘉德 -> 雾晶港) -> 100% guaranteed trigger
  const onEnter = computeWorldWeather({ ...baseParams, worldLocation: '雾晶港', previousLocation: locCapital });
  assert.equal(onEnter.currentRegion.special?.name, '测试转区送别雨');

  // 3. Same geoScope internal move (雾晶港 -> 照雾台地, both bernes_port) -> does NOT trigger
  const internalMove = computeWorldWeather({ ...baseParams, worldLocation: '照雾台地', previousLocation: locPort });
  assert.notEqual(internalMove.currentRegion.special?.name, '测试转区送别雨');

  // 4. Leave (照雾台地 -> 王都艾瑟嘉德) -> 100% guaranteed trigger on player's active turn
  const onLeave = computeWorldWeather({ ...baseParams, worldLocation: '王都艾瑟嘉德', previousLocation: locTerrace });
  assert.equal(onLeave.currentRegion.special?.name, '测试转区送别雨');

  // 5. Muted -> does NOT trigger
  const onMuted = computeWorldWeather({
    ...baseParams,
    worldLocation: '雾晶港',
    previousLocation: locCapital,
    mutedNames: ['测试转区送别雨']
  });
  assert.notEqual(onMuted.currentRegion.special?.name, '测试转区送别雨');

  // 6. Unlocked with auto-avoidance policyMode='mute' -> still triggers (exempt like guaranteed_scene) unless explicitly in mutedNames
  const onAutoMuteUnlocked = computeWorldWeather({
    ...baseParams,
    worldLocation: '雾晶港',
    previousLocation: locCapital,
    unlockedNames: ['测试转区送别雨'],
    poolPolicy: { unlockedMode: 'mute' }
  });
  assert.equal(onAutoMuteUnlocked.currentRegion.special?.name, '测试转区送别雨');

  // 7. Disabled -> does NOT trigger
  const disabledCatalog = parseLoreEntries([{ ...rawWeather[0], disable: true }]);
  const onDisabled = computeWorldWeather({
    ...baseParams,
    loreCatalog: disabledCatalog,
    worldLocation: '雾晶港',
    previousLocation: locCapital
  });
  assert.notEqual(onDisabled.currentRegion.special?.name, '测试转区送别雨');

  // 8. Real worldbook 雾雨朦胧 verification
  const realCatalog = parseLoreEntries(loadRealWorldbookRows());
  const mistRain = realCatalog.byName['雾雨朦胧'];
  assert.ok(mistRain);
  assert.deepEqual(mistRain.rule.pool.transitionGuarantee, { enter: true, leave: true });
  assert.equal(readLoreDossier(mistRain.content, 'weather', mistRain.name).publicBody.includes('转区必现'), false);
  assert.equal(formatWeatherLoreForPrompt(mistRain).includes('转区必现'), false);

  const realEnter = computeWorldWeather({
    seed: 'real-bernes-enter',
    worldTime: '783年6月15日 中午',
    worldLocation: '伯伦斯·雾晶-雾晶港',
    previousLocation: locCapital,
    loreCatalog: realCatalog,
    msgId: 10
  });
  assert.equal(realEnter.currentRegion.special?.name, '雾雨朦胧');

  const realInternal = computeWorldWeather({
    seed: 'real-bernes-internal',
    worldTime: '783年6月15日 中午',
    worldLocation: '伯伦斯·雾晶-照雾台地',
    previousLocation: resolveLocation('伯伦斯·雾晶-雾晶港'),
    loreCatalog: realCatalog,
    msgId: 11
  });
  // Internal move does not force 100% transition guarantee (candidates probability < 1 if any)
  const internalCand = realInternal.currentRegion.candidates.find(c => c.name === '雾雨朦胧');
  assert.ok(!internalCand || internalCand.probability < 1);

  const realLeave = computeWorldWeather({
    seed: 'real-bernes-leave',
    worldTime: '783年6月15日 中午',
    worldLocation: '王都艾瑟嘉德',
    previousLocation: resolveLocation('伯伦斯·雾晶-照雾台地'),
    loreCatalog: realCatalog,
    msgId: 12
  });
  assert.equal(realLeave.currentRegion.special?.name, '雾雨朦胧');
});

test('Block 4 & Charter Gate: NAI5 prompt archive integrity and zero hardcoded entry names in src/**', () => {
  const indexFile = path.join(ROOT, 'assets', 'prompts', 'index.json');
  const readmeFile = path.join(ROOT, 'assets', 'prompts', 'README.md');
  assert.ok(fs.existsSync(indexFile), 'assets/prompts/index.json exists');
  assert.ok(fs.existsSync(readmeFile), 'assets/prompts/README.md exists');
  const idx = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  assert.equal(idx.files.length, 4);
  for (const f of idx.files) {
    const abs = path.join(ROOT, 'assets', 'prompts', f.path);
    assert.ok(fs.existsSync(abs), `${f.path} exists`);
    if (f.format === 'json') {
      const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
      assert.equal(data.entries.length, f.counts.total);
    }
  }

  // Strictly verify zero hardcoding of 不落辉光 or 雾雨朦胧 anywhere in src/**/*.js
  function walkJs(dir, acc = []) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walkJs(p, acc);
      else if (ent.name.endsWith('.js')) acc.push(p);
    }
    return acc;
  }
  for (const file of walkJs(path.join(ROOT, 'src'))) {
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(src.includes('不落辉光'), false, `Hardcoded 不落辉光 forbidden in ${path.relative(ROOT, file)}`);
    assert.equal(src.includes('雾雨朦胧'), false, `Hardcoded 雾雨朦胧 forbidden in ${path.relative(ROOT, file)}`);
  }
});
