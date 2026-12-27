const { getHostTop, readHostProp, logTextFloatDebug, createResolvedHost, createHostReaders } = require('./hostResolver');
const { SCRIPT_VERSION, readLocalCdnUrl, normalizeCdnRef, scheduleInitialAutoReload, loadCdnConfig, saveCdnConfig, buildJsdelivrUrls, fetchAndRunCdnBundle, cleanStaleOverrideOnBoot } = require('./cdnUpdater');
const { createEnvironmentExtensionRegistry } = require('./envKernel');
const { createDomainRegistry } = require('./domainRegistry');
const { createPoolCodexService, createLegacyPoolAdapters } = require('./poolCodexService');
const { createInjectionRegistry, injectionBindPublisher, BRIDGE_BOOK_NAME } = require('./injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('./turnCoordinator');
// Main TavernHelper Orchestrator for Astaria World Weather & Celestial Forecast

const { parseLoreEntries } = require('./loreScanner');
const { createCreatureDomain } = require('./creaturePool');
const { createMaterialDomain } = require('./floraMaterialPool');
const { createBookDomain } = require('./bookPool');
const { createChatVarVault, createUiLayoutVault, createSharedPrefsStore, createJsonPreferences, resolveAstariaStorage, W3_WAKE_QUOTA_KEY,
  loadRealismMode, saveRealismMode, loadWeatherBracket, saveWeatherBracket, loadContinentBrief, saveContinentBrief,
  loadSubRegionBrief, saveSubRegionBrief, loadPureChassisMode, savePureChassisMode, loadCommissionEnabled, saveCommissionEnabled } = require('./storageAdapter');
const { createWeatherDomain } = require('./engine');
const { loadOccultSystemEnabled, saveOccultSystemEnabled, estimateTextTokens } = require('./bridge');
const { createTextFloatController } = require('./textFloat');
const { createMemoBookController } = require('./memoBook');
const { createMapUiController } = require('./ui');
const { createPhenologyDomain, createPhenologyExtensions } = require('./phenology');

const { CREATURE_ENABLED_KEY, CREATURE_MODES_KEY, CREATURE_MUTED_KEY } = require('./storageAdapter');
function bootAstariaWeather(host, { deferActivation = false } = {}) {
  const rawHost = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const TOP = getHostTop(rawHost);
  const sdk = TOP.AstariaWeather || {};
  function prepareReady() {
    if (sdk.ready && !sdk.isReady) return;
    let resolve;
    sdk.ready = new Promise(done => {resolve=done;});
    sdk.isReady=false; sdk.apiVersion='1.1.0';
    sdk.onReady=cb=>{let live=true;sdk.ready.then(value=>{if(live)cb(value);}).catch(console.error);return ()=>{live=false;};};
    sdk._finishReady=()=>{if(!sdk.isReady){sdk.isReady=true;resolve({api:sdk.api,ui:sdk.ui});}};
    for (const cb of sdk._earlyQueue ||= []) if(typeof cb==='function')sdk.onReady(cb);
    sdk._earlyQueue.length=0;
  }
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
  const executionWindow = typeof window === 'undefined' ? rawHost : window;
  const executionTop = readHostProp(executionWindow, 'top');
  logTextFloatDebug('bootAstariaWeather', {
    href: readHostProp(readHostProp(executionWindow, 'location'), 'href') ?? null,
    isTopWindow: executionWindow === executionTop,
    scriptVersion: SCRIPT_VERSION,
    buildToken: typeof ASTARIA_BUILD_TOKEN === 'undefined' ? null : ASTARIA_BUILD_TOKEN,
    apiSources: getApiSources()
  });
  const instanceToken = {};

  const { read: readCreaturePreference, write: writeCreaturePreference } = createJsonPreferences(backendStorage);

  const wakeLocks = TOP.navigator?.locks;
  const prefsStore = createSharedPrefsStore(layout, {
    modCreature: {
      read: () => readCreaturePreference(CREATURE_ENABLED_KEY, true) !== false,
      write: value => writeCreaturePreference(CREATURE_ENABLED_KEY, value === true)
    },
    pureChassisMode: { read: () => loadPureChassisMode(h), write: value => savePureChassisMode(h, value) },
    realismMode: { read: () => loadRealismMode(h), write: value => saveRealismMode(h, value) },
    weatherBracket: { read: () => loadWeatherBracket(h), write: value => saveWeatherBracket(h, value) },
    continentBrief: { read: () => loadContinentBrief(h), write: value => saveContinentBrief(h, value) },
    subRegionBrief: { read: () => loadSubRegionBrief(h), write: value => saveSubRegionBrief(h, value) },
    occultSystemEnabled: { read: () => loadOccultSystemEnabled(h), write: value => saveOccultSystemEnabled(h, value) },
    commissionEnabled: { read: () => loadCommissionEnabled(h), write: value => saveCommissionEnabled(h, value) }
  }, {wakeLock: wakeLocks?.request?.bind(wakeLocks), requireWakeLock: Boolean(TOP.document)});
  const getThemeDoc = () => STATE.uiCtrl?.getDiagSnapshot?.()?.doc || null;
  const textFloatDocFound = () => Boolean(STATE.textFloatCtrl?.getDiagSnapshot?.()?.docFound);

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
    bridgeResult: { ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending' },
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
  domains.ingest([], undefined, { upsert: [createWeatherDomain(), createCreatureDomain(),
    createPhenologyDomain(phenologyExtensions, environmentExtensions), createMaterialDomain(), createBookDomain()] });
  const pools = createPoolCodexService(domains, backendStorage, createLegacyPoolAdapters(h, STATE.creature, prefsStore, writeCreaturePreference));
  const injection = createInjectionRegistry(domains, id => pools.getPoolPolicy(id).enabled);
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens, phenologyExtensions });
  const backend = createTurnRuntime({ h, STATE, chatVars, domains, pools, injection, coordinator, environmentExtensions, phenologyExtensions,
    prefsStore, readers, reportWorldbooks, deferRuntimeAttachment: true, isActive: () => TOP.__astariaActiveToken === instanceToken,
    versionFetcher: typeof rawHost.fetch === 'function' ? rawHost.fetch.bind(rawHost)
      : typeof TOP.fetch === 'function' ? TOP.fetch.bind(TOP) : undefined });
  const { astariaApi, publishApi, computeForMessage, journalFloor, syncLatest, invalidateCreatureFloor, changeChat, clearShareNextSync, clearBookShopIntentNextSync, operations } = backend;
  STATE.api = astariaApi;
  const bridgeDiagnostics = Object.freeze({ diag: astariaApi.debug.diag });
  let unsubscribePrefs, unsubscribeWakeQuota;
  const onWakeQuotaStorage = event => {
    if(event.key===W3_WAKE_QUOTA_KEY) prefsStore.refreshWakeQuota();
  };
  let worldbookReport = null;
  let lastWorldbookLog = '';
  let cdnReport = null;
  let textFloatStartStatus = 'pending';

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

  let teardownDone = false;
  let frameWatchTimer = null;
  let startupVersionCheckTimer = null;
  const hostEventDisposers = [];
  const hadInitialFrameEl = Boolean(executionWindow && executionWindow !== TOP && readHostProp(executionWindow, 'frameElement'));
  const unloadTargets = [executionWindow, rawHost !== TOP && rawHost !== executionWindow ? rawHost : null].filter(Boolean);

  function cleanupTopMountedUiNodes() {
    const candidateDocs = [
      readHostProp(TOP, 'document'),
      readHostProp(rawHost, 'document'),
      readHostProp(executionWindow, 'document'),
      STATE.uiCtrl?.UI?.hostDoc,
      STATE.uiCtrl?.UI?.doc,
      STATE.memoBookCtrl?.MB?.doc,
      STATE.textFloatCtrl?.TF?.doc
    ].filter(Boolean);
    const seenDocs = new Set();
    const rootNodeIds = [
      '__aw_codex_floating_book__',
      '__aw_builtin_codex_ball__',
      '__aw_builtin_codex_tavern__',
      '__aw_builtin_codex_input__',
      '__aw_codex_floating_book_css__',
      '__aw_codex_modal__',
      '__aw_commission_popover__',
      '__aw_changelog_modal__',
      '__aw_lightbox__',
      '__aw_img_lightbox__',
      '__aw_memo_book__',
      '__aw_memo_toast__',
      '__aw_book_shop_toast__',
      '__aw_chat_memo_btn__',
      '__aw_ext_memo_btn__',
      '__astaria_memo_book_css__',
      '__aw_text_popover__',
      '__aw_mini_codex__',
      '__aw_tf_lightbox__',
      '__astaria_text_float_css__',
      '__astaria_weather_css__',
      '__aw_reload_notice__',
      '__aw_initial_reload_toast__',
      '__aw_hud_unlock_toast__',
      '__aw_mb_drag_proxy__',
      '__aw_badges__',
      '__aw_toolbar__',
      '__aw_settings_pop__',
      '__aw_astro_bar__',
      '__aw_detail_card__',
      '__aw_subreg_pop__',
      '__aw_landmark_pop__',
      '__aw_landmark_banner__',
      '__aw_custom_pins__',
      '__aw_veil_svg__',
      '__aw_fx_canvas__',
      '__aw_geo_svg__'
    ];
    for (const d of candidateDocs) {
      if (seenDocs.has(d)) continue;
      seenDocs.add(d);
      for (const id of rootNodeIds) {
        try {
          const el = typeof d.getElementById === 'function' ? d.getElementById(id) : null;
          if (el) {
            if (typeof el._awDispose === 'function') {
              try { el._awDispose(); } catch (e) { /* ignore */ }
            }
            if (typeof el.remove === 'function') el.remove();
          }
        } catch (e) { /* ignore */ }
      }
      try {
        if (typeof d.querySelectorAll === 'function') {
          d.querySelectorAll('[data-aw-chat-portal]').forEach(el => {
            if (el && typeof el.remove === 'function') el.remove();
          });
        }
      } catch (e) { /* ignore */ }
    }
  }

  const instanceTeardown = () => {
    if (teardownDone) return;
    teardownDone = true;
    if (startupVersionCheckTimer !== null) {
      clearTimeout(startupVersionCheckTimer);
      startupVersionCheckTimer = null;
    }
    if (frameWatchTimer) {
      clearInterval(frameWatchTimer);
      frameWatchTimer = null;
    }
    for (const dispose of hostEventDisposers.splice(0)) {
      try { dispose(); } catch (e) { /* ignore */ }
    }
    for (const tgt of unloadTargets) {
      try {
        tgt.removeEventListener?.('pagehide', onSelfContextUnload);
      } catch (e) { /* ignore */ }
    }
    unsubscribePrefs?.();
    unsubscribeWakeQuota?.();
    TOP.removeEventListener?.('storage', onWakeQuotaStorage);
    const isStillActive = TOP.__astariaActiveToken === instanceToken;
    if (isStillActive) {
      backend.releaseGeo();
      Object.assign(STATE.creature, { rows: [], companion: null, candidates: [], pickedId: null, revealedId: null,
        revealedIds: [], encountered: new Set(), unlocked: {}, woken: [], fragmentLights: {}, promptText: '', poolSummary: null });
    }
    if (TOP.AstariaWeather?.api === astariaApi) delete TOP.AstariaWeather.api;
    if (sdk.bridge === bridgeDiagnostics) delete sdk.bridge;
    if (isStillActive) TOP.__astariaActiveToken = null;
    if (TOP.__astariaWeatherTeardown === instanceTeardown) {
      TOP.__astariaWeatherTeardown = null;
    }
    try {
      if (STATE.uiCtrl && typeof STATE.uiCtrl.destroy === 'function') STATE.uiCtrl.destroy();
    } catch (e) { /* ignore */ }
    try {
      if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.destroy === 'function') STATE.textFloatCtrl.destroy();
    } catch (e) { /* ignore */ }
    try {
      if (STATE.memoBookCtrl && typeof STATE.memoBookCtrl.destroy === 'function') STATE.memoBookCtrl.destroy();
    } catch (e) { /* ignore */ }
    if (isStillActive) {
      cleanupTopMountedUiNodes();
    }
  };

  function onSelfContextUnload() {
    if (TOP.__astariaActiveToken !== instanceToken) return;
    instanceTeardown();
  }

  function hookLifecycle() {
  for (const tgt of unloadTargets) {
    try {
      tgt.addEventListener?.('pagehide', onSelfContextUnload);
    } catch (e) { /* ignore */ }
  }

  if (hadInitialFrameEl) {
    frameWatchTimer = setInterval(() => {
      if (TOP.__astariaActiveToken !== instanceToken) {
        clearInterval(frameWatchTimer);
        frameWatchTimer = null;
        return;
      }
      try {
        const fe = readHostProp(executionWindow, 'frameElement');
        const closed = readHostProp(executionWindow, 'closed') === true;
        if (closed || !fe || fe.isConnected === false) {
          onSelfContextUnload();
        }
      } catch (e) {
        onSelfContextUnload();
      }
    }, 1200);
  }

  }

  function log(...a) {
    try { console.log('%c[AstariaWeather]', 'color:#d97706;font-weight:bold', ...a); } catch (e) { /* ignore */ }
  }

  function wireEvents() {
    let eventSyncRevision = 0;
    const scheduleSync = (delay, forceCatalog = false, options) => {
      const revision = eventSyncRevision;
      setTimeout(() => {
        if (revision !== eventSyncRevision || TOP.__astariaActiveToken !== instanceToken) return;
        syncLatest(forceCatalog, options);
      }, delay);
    };
    const invalidateChatReads = () => {
      chatVars.invalidate?.();
      readers.clearChatCache?.();
    };
    const subscribeHostEvent = (event, callback) => {
      const returned = h.eventOn(event, callback);
      if (typeof returned === 'function') hostEventDisposers.push(returned);
      else if (typeof returned?.stop === 'function') hostEventDisposers.push(() => returned.stop());
      else if (typeof h.eventOff === 'function') hostEventDisposers.push(() => h.eventOff(event, callback));
      else if (typeof h.eventRemoveListener === 'function') hostEventDisposers.push(() => h.eventRemoveListener(event, callback));
    };
    if (typeof h.eventOn === 'function' && typeof h.tavern_events !== 'undefined') {
      const EV = h.tavern_events;
      try {
        injectionBindPublisher(EV, subscribeHostEvent, () => {
          const current = STATE.publisherWindow;
          if (!current || TOP.__astariaActiveToken !== instanceToken || current.floor !== journalFloor()
            || prefsStore.get('pureChassisMode')) return null;
          if (!current.commissionMode && !prefsStore.getTriggerFrequencyConfig().greenLightFreqMult) return null;
          return current.commissionMode
            ? { ...current, onActivatedPublishers: list => { STATE.lastActivatedPublishers = list; } }
            : current;
        }, estimateTextTokens);
      } catch { /* Optional host events are not available on every client. */ }
      if (EV.CHAT_CHANGED) {
        try {
          subscribeHostEvent(EV.CHAT_CHANGED, () => {
            invalidateChatReads();
            if (TOP.__astariaActiveToken !== instanceToken) return;
            if (hadInitialFrameEl) {
              try {
                const fe = readHostProp(executionWindow, 'frameElement');
                if (readHostProp(executionWindow, 'closed') === true || !fe || fe.isConnected === false) {
                  onSelfContextUnload();
                  return;
                }
              } catch (e) {
                onSelfContextUnload();
                return;
              }
            }
            changeChat();
            eventSyncRevision++;
            STATE.ackedPurpleTurnKey = '';
            STATE.creatureFloorStamp = null;
            STATE.creature.chatRevision = (STATE.creature.chatRevision || 0) + 1;
            scheduleSync(80, true);
            if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(300);
          });
        } catch (e) { /* ignore */ }
      }
      ['MESSAGE_RECEIVED', 'MESSAGE_DELETED'].forEach(k => {
        if (EV[k]) {
          try {
            subscribeHostEvent(EV[k], () => {
              invalidateChatReads();
              if (TOP.__astariaActiveToken !== instanceToken) return;
              if (k === 'MESSAGE_DELETED') invalidateCreatureFloor(journalFloor() + 1);
              if (k === 'MESSAGE_RECEIVED') {
                STATE.ackedPurpleTurnKey = '';
                clearShareNextSync();
                clearBookShopIntentNextSync();
              }
              syncLatest(false);
              if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(260);
              if (k === 'MESSAGE_RECEIVED') scheduleSync(350);
            });
          } catch (e) { /* ignore */ }
        }
      });
      ['MESSAGE_EDITED', 'MESSAGE_UPDATED', 'MESSAGE_SWIPED'].forEach(k => {
        if (EV[k]) {
          try {
            subscribeHostEvent(EV[k], id => {
              invalidateChatReads();
              if (TOP.__astariaActiveToken !== instanceToken) return;
              if (k === 'MESSAGE_SWIPED' || k === 'MESSAGE_EDITED') {
                const floor = Number.isInteger(id) && id >= 0 ? id : journalFloor();
                // Hosts may echo EDITED after UPDATED with no actual message change.
                // Still resync below; only a real edit or swipe rewinds the current turn.
                if (k === 'MESSAGE_SWIPED' || !backend.isUnchangedLatestFloor(floor)) {
                  invalidateCreatureFloor(floor);
                  STATE.ackedPurpleTurnKey = '';
                }
              }
              scheduleSync(60);
              if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(240);
            });
          } catch (e) { /* ignore */ }
        }
      });
      const evSent = EV.MESSAGE_SENT || EV.GENERATION_AFTER_COMMANDS;
      if (evSent) {
        try {
          subscribeHostEvent(evSent, () => {
            invalidateChatReads();
            if (TOP.__astariaActiveToken !== instanceToken) return;
            // Pre-send must see the current floor, but does not need to bypass
            // the worldbook cache; explicit catalog refresh remains available
            // through the domains API.
            syncLatest(false, { skipCodex: true, auditPreSend: true });
          });
        } catch (e) { /* ignore */ }
      }
    }
  }

  async function init() {
    if (TOP.__astariaActiveToken !== instanceToken) return;
    try { await syncLatest(true, { coldStart: true }); } catch (e) { log('初始化 syncLatest 失败：', e); }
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
    // Check version metadata only; downloading and activating a bundle requires a user action.
    startupVersionCheckTimer = setTimeout(() => {
      startupVersionCheckTimer = null;
      if (TOP.__astariaActiveToken !== instanceToken) return;
      void astariaApi.cdn.checkUpdates(false).catch(() => {});
    }, 1200);
    sdk._finishReady();

    const editionLabel = (typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev') ? ' [开发版]' : '';
    log(`阿斯塔利亚世界${editionLabel} v${SCRIPT_VERSION}（作者：蛋黄鸟派）已启动，已扫描启用天象条目：` + STATE.catalog.enabled.length);
  }

  function startMap() {
    STATE.uiCtrl = createMapUiController(h, {
      ...operations,
      api: astariaApi,
      onOpenMemo: () => { if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(); }
    });
    STATE.uiCtrl.start();
  }

  function startMemo() {
    STATE.memoBookCtrl = createMemoBookController(h, {
      api: astariaApi,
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
      onOpen: () => { if (STATE.uiCtrl) STATE.uiCtrl.closePanelsForMemo(); },
      getThemeDoc,
      onCodexChanged: () => {
        if (STATE.uiCtrl && typeof STATE.uiCtrl.notifyUpdated === 'function') STATE.uiCtrl.notifyUpdated();
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.scheduleScan === 'function') STATE.textFloatCtrl.scheduleScan(60);
      },
      onMemoShareChanged: () => {
        syncLatest(false);
      }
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
      triggerNearInspection: operations.triggerNearInspection,
      onOpenCodex: (termName, domain) => STATE.uiCtrl?.openCodexForTerm(termName, domain),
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
        injectionDebug: bridgeDiagnostics.diag(),
        cdn: cdnReport,
        textFloatStartStatus,
        textFloatDebug: STATE.textFloatCtrl?.getDiagSnapshot?.()?.debug ?? STATE.textFloatCtrl?.getDebugReport?.() ?? null,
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
        uiMounted: Boolean(STATE.uiCtrl?.getDiagSnapshot?.()?.mounted)
      });
    } catch (e) { /* ignore */ }
  }

  // Wait until TavernHelper APIs are ready; startup never initiates a switch.
  function waitEnv(retries) {
    if (TOP.__astariaActiveToken !== instanceToken) return;
    if (typeof h.getVariables !== 'function') {
      if (retries > 0) return setTimeout(() => waitEnv(retries - 1), 400);
      logTextFloatDebug('waitEnv', { status: 'missing_getVariables', apiSources: getApiSources() });
      log('getVariables 不可用：请在酒馆助手环境中启用本脚本');
      return;
    }
    cleanStaleOverrideOnBoot(h);
    const cdnCfg = loadCdnConfig(h);
    const wantRef = normalizeCdnRef(cdnCfg.targetVersion);
    const curRef = normalizeCdnRef(SCRIPT_VERSION);
    const guard = TOP.__ASTARIA_CDN_BOOT_GUARD__ || '';
    const decision = !cdnCfg.enabled ? 'disabled' : !cdnCfg.repo ? 'missing_repo'
      : wantRef === curRef && !readLocalCdnUrl(cdnCfg.repo) ? 'same_version' : guard === wantRef ? 'already_loading_target' : 'attempt_remote_takeover';
    const check = { enabled: cdnCfg.enabled, repo: cdnCfg.repo, targetRef: wantRef, localRef: curRef, guard, decision };
    reportCdn({ ...check, status: 'checked' });
    // Startup only reports local state; remote takeover is available exclusively by explicit user action.
    init();
  }

  function activate() {
    if (deferActivation && typeof h.getVariables !== 'function') throw new Error('Replacement host APIs are not ready');
    try { TOP.__astariaWeatherTeardown?.(); } catch { /* old instance cleanup is best effort */ }
    TOP.__astariaActiveToken = instanceToken;
    TOP.__astariaWeatherTeardown = instanceTeardown;
    TOP.__astariaBootWithHost = bootAstariaWeather;
    TOP.AstariaWeather = sdk;
    rawHost.AstariaWeather = sdk;
    prepareReady();
    sdk.api = astariaApi;
    sdk.bridge = bridgeDiagnostics;
    backend.attachRuntime();
    unsubscribePrefs = prefsStore.subscribe(() => publishApi(['prefs']));
    unsubscribeWakeQuota = prefsStore.subscribeWakeQuota(() => publishApi(['prefs','wakeQuota']));
    try { TOP.addEventListener?.('storage',onWakeQuotaStorage); } catch { /* optional */ }
    hookLifecycle();
    publishDiagnostics();
    waitEnv(25);
    return STATE;
  }
  return deferActivation ? activate : activate();
}

if (typeof window !== 'undefined' && typeof globalThis !== 'undefined' && !globalThis.__ASTARIA_WEATHER_TEST__) {
  const stage = getHostTop(globalThis).__astariaCdnStage;
  if (stage) stage.register(SCRIPT_VERSION, bootAstariaWeather(globalThis, { deferActivation: true }));
  else bootAstariaWeather(globalThis);
}

module.exports = {
  bootAstariaWeather,
  scheduleInitialAutoReload,
  loadCdnConfig,
  saveCdnConfig,
  buildJsdelivrUrls,
  fetchAndRunCdnBundle
};
