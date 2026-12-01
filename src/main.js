const { getHostTop, readHostProp, logTextFloatDebug, createResolvedHost, createHostReaders } = require('./hostResolver');
const { SCRIPT_VERSION, readLocalCdnUrl, normalizeCdnRef, scheduleInitialAutoReload, loadCdnConfig, saveCdnConfig, buildJsdelivrUrls, fetchAndRunCdnBundle } = require('./cdnUpdater');
const { createEnvironmentExtensionRegistry } = require('./envKernel');
const { createDomainRegistry } = require('./domainRegistry');
const { createPoolCodexService, createLegacyPoolAdapters } = require('./poolCodexService');
const { createInjectionRegistry } = require('./injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('./turnCoordinator');
// Main TavernHelper Orchestrator for Astaria World Weather & Celestial Forecast

const { parseLoreEntries } = require('./loreScanner');
const { createCreatureDomain } = require('./creaturePool');
const { createChatVarVault, createUiLayoutVault, createSharedPrefsStore, createJsonPreferences, resolveAstariaStorage } = require('./storageAdapter');
const { findMapInHost } = require('./ui/host/docBridge');
const { createWeatherDomain } = require('./engine');
const { loadCodex, clearMemoShare, loadRealismMode, saveRealismMode,
  loadWeatherBracket, saveWeatherBracket, loadContinentBrief, saveContinentBrief, loadSubRegionBrief, saveSubRegionBrief,
  loadPureChassisMode, savePureChassisMode, estimateTextTokens, loadMemoShare } = require('./bridge');
const { createTextFloatController } = require('./textFloat');
const { createMemoBookController } = require('./memoBook');
const { createMapUiController } = require('./ui');
const { createPhenologyDomain, createPhenologyExtensions } = require('./phenology');

const { CREATURE_ENABLED_KEY, CREATURE_MODES_KEY, CREATURE_MUTED_KEY } = require('./storageAdapter');
function bootAstariaWeather(host) {
  const rawHost = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const TOP = getHostTop(rawHost);
  const { apiHost, getApiSources } = createResolvedHost(rawHost, TOP);
  const layout = createUiLayoutVault(resolveAstariaStorage(apiHost, true));
  const backendStorage = createUiLayoutVault(resolveAstariaStorage(apiHost));
  const storageHost = new Proxy(apiHost, {
    get(target, key) {
      if (key === 'localStorage') return layout;
      if (key === 'getAstariaBackendStorage') return () => backendStorage;
      return target[key];
    }
  });
  const chatVars = createChatVarVault(storageHost);
  const h = chatVars.host;
  const readers = createHostReaders(h);
  const { getLatestMessageId, readStatData, readRecentAssistantMessages } = readers;
  const environmentExtensions = createEnvironmentExtensionRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  const domains = createDomainRegistry();
  const injection = createInjectionRegistry();
  const executionWindow = typeof window === 'undefined' ? rawHost : window;
  const executionTop = readHostProp(executionWindow, 'top');
  logTextFloatDebug('bootAstariaWeather', {
    href: readHostProp(readHostProp(executionWindow, 'location'), 'href') ?? null,
    isTopWindow: executionWindow === executionTop,
    scriptVersion: SCRIPT_VERSION,
    buildToken: typeof ASTARIA_BUILD_TOKEN === 'undefined' ? null : ASTARIA_BUILD_TOKEN,
    apiSources: getApiSources()
  });
  TOP.__astariaBootWithHost = bootAstariaWeather;
  const instanceToken = {};

  if (typeof TOP.__astariaWeatherTeardown === 'function') {
    try { TOP.__astariaWeatherTeardown(); } catch (e) { /* ignore */ }
  }
  TOP.__astariaActiveToken = instanceToken;

  const { read: readCreaturePreference, write: writeCreaturePreference } = createJsonPreferences(backendStorage);

  const prefsStore = createSharedPrefsStore(layout, {
    modCreature: {
      read: () => readCreaturePreference(CREATURE_ENABLED_KEY, false) === true,
      write: value => writeCreaturePreference(CREATURE_ENABLED_KEY, value === true)
    },
    pureChassisMode: { read: () => loadPureChassisMode(h), write: value => savePureChassisMode(h, value) },
    realismMode: { read: () => loadRealismMode(h), write: value => saveRealismMode(h, value) },
    weatherBracket: { read: () => loadWeatherBracket(h), write: value => saveWeatherBracket(h, value) },
    continentBrief: { read: () => loadContinentBrief(h), write: value => saveContinentBrief(h, value) },
    subRegionBrief: { read: () => loadSubRegionBrief(h), write: value => saveSubRegionBrief(h, value) }
  });
  const getThemeDoc = () => findMapInHost(h)?.doc || null;
  const textFloatDocFound = () => Boolean(STATE.textFloatCtrl?.getDebugReport?.()?.style);

  const STATE = {
    catalog: parseLoreEntries([]),
    creature: {
      enabled: prefsStore.get('modCreature'),
      poolModes: readCreaturePreference(CREATURE_MODES_KEY, {}),
      mutedIds: readCreaturePreference(CREATURE_MUTED_KEY, []),
      entries: [], rows: [], unlocked: {}, fragmentLights: {}, fragmentMode: 'peek', playerTierOverride: null, promptText: ''
    },
    lastScanAt: 0,
    lastSnapshot: null,
    phenology: null,
    uiCtrl: null,
    textFloatCtrl: null,
    memoBookCtrl: null,
    booted: false,
    lastSlotKey: '',
    creatureFloorStamp: null,
    ackedPurpleTurnKey: '',
    pendingPurpleGlow: false,
    busy: false,
    queuedSync: null
  };
  domains.registerDomain(createWeatherDomain());
  domains.registerDomain(createCreatureDomain());
  domains.registerDomain(createPhenologyDomain(phenologyExtensions));
  const pools = createPoolCodexService(domains, backendStorage, createLegacyPoolAdapters(h, STATE.creature, prefsStore, writeCreaturePreference));
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const backend = createTurnRuntime({ h, STATE, chatVars, domains, pools, injection, coordinator, environmentExtensions, phenologyExtensions,
    prefsStore, readers, reportWorldbooks, isActive: () => TOP.__astariaActiveToken === instanceToken,
    versionFetcher: typeof rawHost.fetch === 'function' ? rawHost.fetch.bind(rawHost)
      : typeof TOP.fetch === 'function' ? TOP.fetch.bind(TOP) : undefined });
  const { astariaApi, publishApi, computeForMessage, journalFloor, syncLatest, invalidateCreatureFloor, changeChat, clearShareNextSync, operations } = backend;
  STATE.api = astariaApi;
  TOP.AstariaWeather = { ...TOP.AstariaWeather, api: astariaApi };
  rawHost.AstariaWeather = TOP.AstariaWeather;
  const unsubscribePrefs = prefsStore.subscribe(() => publishApi(['prefs']));
  let worldbookReport = null;
  let lastWorldbookLog = '';
  let cdnReport = null;
  let textFloatStartStatus = 'pending';
  publishDiagnostics();

  function reportWorldbooks(report) {
    worldbookReport = report;
    const signature = JSON.stringify(report);
    if (signature === lastWorldbookLog) return;
    lastWorldbookLog = signature;
    logTextFloatDebug('scanActiveWorldbooks', report);
  }

  function reportCdn(report) {
    cdnReport = report;
    logTextFloatDebug('CDN', report);
  }

  TOP.__astariaWeatherTeardown = () => {
    unsubscribePrefs();
    if (TOP.AstariaWeather?.api === astariaApi) delete TOP.AstariaWeather.api;
    if (TOP.__astariaActiveToken === instanceToken) TOP.__astariaActiveToken = null;
    try {
      if (STATE.uiCtrl && typeof STATE.uiCtrl.destroy === 'function') STATE.uiCtrl.destroy();
      if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.destroy === 'function') STATE.textFloatCtrl.destroy();
      if (STATE.memoBookCtrl && typeof STATE.memoBookCtrl.destroy === 'function') STATE.memoBookCtrl.destroy();
    } catch (e) { /* ignore */ }
  };

  function log(...a) {
    try { console.log('%c[AstariaWeather]', 'color:#d97706;font-weight:bold', ...a); } catch (e) { /* ignore */ }
  }

  function wireEvents() {
    if (typeof h.eventOn === 'function' && typeof h.tavern_events !== 'undefined') {
      const EV = h.tavern_events;
      if (EV.CHAT_CHANGED) {
        try {
          h.eventOn(EV.CHAT_CHANGED, () => {
            if (TOP.__astariaActiveToken !== instanceToken) return;
            changeChat();
            STATE.ackedPurpleTurnKey = '';
            STATE.creatureFloorStamp = null;
            STATE.creature.chatRevision = (STATE.creature.chatRevision || 0) + 1;
            setTimeout(() => { syncLatest(true); }, 80);
            if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(300);
          });
        } catch (e) { /* ignore */ }
      }
      ['MESSAGE_RECEIVED', 'MESSAGE_DELETED'].forEach(k => {
        if (EV[k]) {
          try {
            h.eventOn(EV[k], () => {
              if (TOP.__astariaActiveToken !== instanceToken) return;
              if (k === 'MESSAGE_DELETED') invalidateCreatureFloor(journalFloor() + 1);
              if (k === 'MESSAGE_RECEIVED') {
                STATE.ackedPurpleTurnKey = '';
                clearShareNextSync();
              }
              syncLatest(false);
              if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(260);
              if (k === 'MESSAGE_RECEIVED') {
                setTimeout(() => { syncLatest(false); }, 350);
              }
            });
          } catch (e) { /* ignore */ }
        }
      });
      ['MESSAGE_EDITED', 'MESSAGE_UPDATED', 'MESSAGE_SWIPED'].forEach(k => {
        if (EV[k]) {
          try {
            h.eventOn(EV[k], id => {
              if (TOP.__astariaActiveToken !== instanceToken) return;
              if (k === 'MESSAGE_SWIPED' || k === 'MESSAGE_EDITED') {
                const floor = Number.isInteger(id) && id >= 0 ? id : journalFloor();
                invalidateCreatureFloor(floor);
                STATE.ackedPurpleTurnKey = '';
              }
              setTimeout(() => { syncLatest(false); }, 60);
              if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(240);
            });
          } catch (e) { /* ignore */ }
        }
      });
      const evSent = EV.MESSAGE_SENT || EV.GENERATION_AFTER_COMMANDS;
      if (evSent) {
        try {
          h.eventOn(evSent, () => {
            if (TOP.__astariaActiveToken !== instanceToken) return;
            syncLatest(true, { skipCodex: true });
          });
        } catch (e) { /* ignore */ }
      }
    }
  }

  async function init() {
    try { STATE.bridgeResult = await injection.ensureBridgeWorldbookSlots(h); } catch (e) { log('初始化 ensureWeatherBridgeWorldbook 失败：', e); }
    if (TOP.__astariaActiveToken !== instanceToken) return;
    try { await syncLatest(true); } catch (e) { log('初始化 syncLatest 失败：', e); }
    if (TOP.__astariaActiveToken !== instanceToken) return;
    try { wireEvents(); } catch (e) { log('初始化 wireEvents 失败：', e); }

    try { startMap(); } catch (e) { log('初始化 uiCtrl.start 失败：', e); }
    try { startMemo(); } catch (e) { log('初始化 memoBookCtrl.start 失败：', e); }
    textFloatStartStatus = 'starting';
    logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus });
    try {
      startTextFloat();
      textFloatStartStatus = textFloatDocFound() ? 'started_with_document' : 'started_waiting_for_document';
      logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus });
    } catch (e) {
      textFloatStartStatus = 'failed';
      logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus, error: e?.message });
      log('初始化 textFloatCtrl.start 失败：', e);
    }
    STATE.booted = true;

    const editionLabel = (typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev') ? ' [开发版]' : '';
    log(`阿斯塔利亚 · 世界天象预报${editionLabel} v${SCRIPT_VERSION}（作者：蛋黄鸟派）已启动，已扫描启用天象条目：` + STATE.catalog.enabled.length);
    scheduleInitialAutoReload(h);
  }

  function makeLegacyMapOptions() {
    return { ...operations, api: astariaApi,
      setCreatureEnabled: enabled => astariaApi.pool.setDomainEnabled('creature', enabled),
      setCreaturePoolMode: (id, mode) => astariaApi.pool.setItemMode('creature', id, mode),
      setCreatureFragmentMode: value => astariaApi.codex.dispatchJournalAction('creature', { op: 'setFragmentMode', value }),
      toggleCreatureFragment: (id, key) => astariaApi.codex.dispatchJournalAction('creature', { op: 'toggleFragment', id, key }),
      batchFeedCreatures: ids => astariaApi.codex.dispatchJournalAction('creature', { op: 'batchFeed', ids }),
      resetCreatureFragments: id => astariaApi.codex.dispatchJournalAction('creature', { op: id ? 'resetEntry' : 'resetAll', id }),
      setCreaturePlayerTier: value => astariaApi.codex.dispatchJournalAction('creature', { op: 'setPlayerTier', value })
    };
  }

  function startMap() {
    STATE.uiCtrl = createMapUiController(h, { ...makeLegacyMapOptions(), api: astariaApi,
      getMageBias: astariaApi.environment.getMageBias,
      getEternalOverride: astariaApi.environment.getEternalOverride,
      setEternalOverride: astariaApi.environment.setEternalOverride,
      setMageBias: astariaApi.environment.adjustMageBias,
      refreshCatalog: astariaApi.domains.refreshCatalogs });
    STATE.uiCtrl.start();
  }

  function startMemo() {
    STATE.memoBookCtrl = createMemoBookController(h, {
      api: astariaApi,
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getSnapshot: () => STATE.lastSnapshot,
      getStatData: () => readStatData(getLatestMessageId()),
      getAiTexts: () => readRecentAssistantMessages(getLatestMessageId(), 1),
      getSaveLabel: () => {
        try {
          const ctx = h.SillyTavern && typeof h.SillyTavern.getContext === 'function' ? h.SillyTavern.getContext() : null;
          if (ctx && ctx.name2) return String(ctx.name2);
          const sd = readStatData(getLatestMessageId());
          if (sd && sd.主角 && (sd.主角.姓名 || sd.主角.名字)) return String(sd.主角.姓名 || sd.主角.名字);
        } catch (e) { /* ignore */ }
        return '阿斯塔利亚存档';
      },
      getEnabled: () => prefsStore.get('modMemoBook'),
      onOpen: () => { if (STATE.uiCtrl) STATE.uiCtrl.closePanelsForMemo(); },
      getBookSize: () => ({ widthPct: prefsStore.get('memoWidthPct'), heightPct: prefsStore.get('memoHeightPct') }),
      getIconMode: () => prefsStore.get('iconMode'),
      getThemeDoc,
      onCodexChanged: () => {
        if (STATE.uiCtrl && typeof STATE.uiCtrl.notifyUpdated === 'function') STATE.uiCtrl.notifyUpdated();
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.scheduleScan === 'function') STATE.textFloatCtrl.scheduleScan(60);
      },
      onMemoShareChanged: () => {
        syncLatest(false);
      },
      getCurrentTurnKey: astariaApi.codex.memo.getTurnKey,
      onAcknowledgeTurn: astariaApi.codex.memo.acknowledgeTurn
    });
    STATE.memoBookCtrl.start();
    if (STATE.pendingPurpleGlow) {
      STATE.memoBookCtrl.setPurpleGlow(true);
      STATE.pendingPurpleGlow = false;
    }
  }

  function startTextFloat() {
    STATE.textFloatCtrl = createTextFloatController(h, {
      api: astariaApi,
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getCreatureState: () => STATE.creature,
      onOpenCodex: (termName, domain) => STATE.uiCtrl?.openCodexForTerm(termName, domain),
      getEnabled: () => prefsStore.get('modTextFloat'),
      getCodexEnabled: () => prefsStore.get('modCodexEntry'),
      getMemoEnabled: () => prefsStore.get('modMemoBook'),
      getFontSize: () => prefsStore.get('textFloatFontSize'),
      getIconMode: () => prefsStore.get('iconMode'),
      getCodexTheme: () => prefsStore.get('codexTheme'),
      getWeatherBracket: () => prefsStore.get('weatherBracket'),
      getThemeDoc,
      onOpenMemo: (termName) => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(termName);
      },
      onWarn: (e) => log('TextFloat warning:', e && e.message)
    });
    STATE.textFloatCtrl.start();
  }

  function publishDiagnostics() {
    try {
      TOP.__astariaWeatherDiag = () => ({
        version: SCRIPT_VERSION,
        versionState: astariaApi.cdn.getVersionState(),
        buildToken: typeof ASTARIA_BUILD_TOKEN === 'string' ? ASTARIA_BUILD_TOKEN : null,
        apiSources: getApiSources(),
        worldbookScan: worldbookReport,
        cdn: cdnReport,
        textFloatStartStatus,
        textFloatDebug: STATE.textFloatCtrl?.getDebugReport?.() ?? null,
        loreEntriesTotal: STATE.catalog.all.length,
        loreEntriesEnabled: STATE.catalog.enabled.length,
        creatureCooldownActive: Boolean(STATE.creature.cooldownActive),
        creatureEntriesTotal: STATE.creature.entries.length,
        creatureEntriesEnabled: STATE.creature.entries.filter(entry => !entry.disabled).length,
        modCreature: STATE.creature.enabled,
        modTextFloat: prefsStore.get('modTextFloat'),
        weatherBracket: loadWeatherBracket(h),
        textFloatDocFound: textFloatDocFound(),
        hasGetWorldbook: typeof h.getWorldbook === 'function',
        latestMsgId: getLatestMessageId(),
        currentRegion: STATE.lastSnapshot && STATE.lastSnapshot.location,
        time: STATE.lastSnapshot && STATE.lastSnapshot.time,
        disasters: STATE.lastSnapshot && STATE.lastSnapshot.disasters,
        ascension: STATE.lastSnapshot && STATE.lastSnapshot.ascension,
        uiMounted: Boolean(STATE.uiCtrl && findMapInHost(h)?.canvas?.isConnected)
      });
    } catch (e) { /* ignore */ }
  }

  // Wait until TavernHelper APIs are ready, then honor remote jsDelivr version override if configured
  (function waitEnv(retries) {
    if (TOP.__astariaActiveToken !== instanceToken) return;
    if (typeof h.getVariables !== 'function') {
      if (retries > 0) return setTimeout(() => waitEnv(retries - 1), 400);
      logTextFloatDebug('waitEnv', { status: 'missing_getVariables', apiSources: getApiSources() });
      log('getVariables 不可用：请在酒馆助手环境中启用本脚本');
      return;
    }
    const cdnCfg = loadCdnConfig(h);
    const wantRef = normalizeCdnRef(cdnCfg.targetVersion);
    const curRef = normalizeCdnRef(SCRIPT_VERSION);
    const guard = TOP.__ASTARIA_CDN_BOOT_GUARD__ || '';
    const decision = !cdnCfg.enabled ? 'disabled' : !cdnCfg.repo ? 'missing_repo'
      : wantRef === curRef && !readLocalCdnUrl(cdnCfg.repo) ? 'same_version' : guard === wantRef ? 'already_loading_target' : 'attempt_remote_takeover';
    const check = { enabled: cdnCfg.enabled, repo: cdnCfg.repo, targetRef: wantRef, localRef: curRef, guard, decision };
    reportCdn({ ...check, status: 'checked' });
    if (decision === 'attempt_remote_takeover') {
      fetchAndRunCdnBundle(h, cdnCfg).then(res => {
        if (res?.ok) {
          reportCdn({ ...check, status: 'remote_script_executed', url: res.url });
        } else {
          reportCdn({ ...check, status: 'fallback_to_local', reason: res?.reason, message: res?.message });
          log('云端版本热更回退内置版：', res && res.message);
          init();
        }
      }).catch(e => {
        reportCdn({ ...check, status: 'fallback_to_local', message: e?.message });
        init();
      });
      return;
    }
    init();
  })(25);

  return STATE;
}

if (typeof window !== 'undefined' && typeof globalThis !== 'undefined' && !globalThis.__ASTARIA_WEATHER_TEST__) {
  getHostTop(globalThis).__astariaBootWithHost = bootAstariaWeather;
  bootAstariaWeather(globalThis);
}

module.exports = {
  bootAstariaWeather,
  scheduleInitialAutoReload,
  loadCdnConfig,
  saveCdnConfig,
  buildJsdelivrUrls,
  fetchAndRunCdnBundle
};
