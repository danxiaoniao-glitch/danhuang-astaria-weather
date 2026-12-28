const { normalizeCreatureRarity } = require('./catalog/creatureEcologyCatalog');
const { resolveWeatherBracket } = require('./catalog/weatherLoreCatalog');
const { BRIDGE_BOOK_NAME } = require('./catalog/worldbookTitleCatalog');
const { createCdnVersionChecker } = require('./cdnUpdater');
const { hostHasLiveChatSource, hostIsCompletedChatMessage, hostIsUserMessage, hostIsCompletedAssistant } = require('./hostResolver');
const { memoStorageLoadCodex, loadMemoShare, clearMemoShare, recordCodexFromSnapshot, buildTurnKey,
  loadMemoBook } = require('./memoStorage');
const { readWeatherHistory, resolveOccultSystemEnabled, getRealismTokenStats, resolveCreatureYieldRule,
  syncOccultWorldbooks, saveWeatherToChat, estimateTextTokens } = require('./bridge');
const { createVglRegistry, vglDescriptorMetadata, readNextTurnCues, queueNextTurnCue, prepareNextTurnCuesPatch,
  W3_CUE_VAR, ackNextTurnCues, w3NarrativeOnly, w3EntryRef, buildWorldMaterialsPrompt } = require('./virtualGreenLight');
const { domainFrozenDto } = require('./domainRegistry');
const { createTurnExtensionService } = require('./turnExtensionService');
const { createTurnEnvironmentService } = require('./turnEnvironmentService');
const { createTurnRuntimeActions } = require('./turnRuntimeActions');
const { createCodexPresentationService } = require('./codexPresentationService');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION, evaluateUpdateState, compareSemVer } = require('./versioning');
const { registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots } = require('./catalog/authoringCatalog');
const { PENDING_NEAR_INSPECTIONS_KEY, BOOK_SHOP_INTENT_KEY, normalizeBookShopIntent, loadBookShopIntent,
  saveBookShopIntent, clearBookShopIntent, loadPureChassisMode, loadBlacklist, loadMutedPool } = require('./storageAdapter');
const { CREATURE_BASE_FRAGMENT_KEYS, BOOKS_INFO_RULE_TEXT, hasDisclosureLockedSections } = require('./creatures');
const { buildCreaturePrompt, buildNearCreaturePrompt, appendCreatureDisclosureRule, hasCreatureLockedSections,
  resolveQuestAssistantLastConsumedSig, computeQuestAssistantCommissionState } = require('./creaturePool');
const { bookCatalogContentMode, bookCatalogIsPurchasable, getBookIssueStatus, selectBookBinding } = require('./bookCatalog');
const { bookPoolSiteFromSnapshot, bookPoolNormalizeTitleKey, bookPoolEvaluateShopTurn } = require('./bookPool');
const { hashStr } = require('./poolKernel');
const { loadCreatureJournal, replayCreatureJournal, creatureLitKeys, CREATURE_JOURNAL_KEY } = require('./creatureJournal');
const { matchAcquiredLoreEntries, buildExactCatalogNames } = require('./dossierParser');
const { turnAuditFormatterReport, turnAuditFormatterLog } = require('./turnAuditFormatter');
const {
  COMMISSION_LEDGER_KEY,
  COMMISSION_DEFAULT_MAX,
  commissionLedgerClampMax,
  normalizeCommissionTrades,
  normalizeCommissionLedger,
  inspectCommissionOfferText,
  parseCommissionOffersFromText,
  ingestCommissionOffers,
  recordCommissionRefreshFailure,
  clearCommissionTransientState,
  mutateCommissionItemStatus,
  setCommissionPendingRefresh,
  commissionLedgerHasStaleFloor
} = require('./commissionLedger');
const {
  COMMISSION_PUBLISHER_ANCHOR,
  registerCommissionInspirationHook,
  buildCommissionMaterialPool,
  enrichCommissionOffersWithOriginHints,
  commissionPoolRegionAndDay,
  evaluateCommissionRefreshNeed,
  buildCommissionPromptBlock
} = require('./commissionPool');

const TURN_BUILTIN_SLOT_VAR_KEYS = new Set([
  'astaria_weather_inject', 'astaria_creature_inject', 'astaria_inject_material',
  'astaria_book_inject', 'astaria_book_shop_inject', 'astaria_inject_extensions'
]);

function turnApiNormalizeCreatureRarity(value) {
  if (typeof value !== 'string') throw new TypeError('Invalid creature rarity');
  return normalizeCreatureRarity(value);
}

function createTurnRuntimeOperations(options, createAstariaApi) {
  const { h, STATE, chatVars, domains, pools, injection, coordinator, environmentExtensions, prefsStore,
    readers, isActive, versionFetcher, deferRuntimeAttachment = false } = options;
  const { getLatestMessageId, readStatData,
    readChatSlice, readChatContext = readChatSlice, readWakeWindow, readRecentUserMessages, readRecentAssistantMessages, hasPlayerStartedStory, clearChatCache } = readers;
  let firstInvalidFloor = null;
  let clearShareOnSync = false;
  let clearBookShopOnSync = false;
  let occultHostSynced = false;
  let chatRevision = 0;
  let currentMeteorDays = null;
  let lastTurnDebugReport = null;
  let turnDebugRevision = 0;
  let lastPreSendAudit = null;
  const getLastTurnDebugReport = () => lastTurnDebugReport;
  const getTurnDebugSummary = () => ({ enabled: prefsStore.get('debugInjectionLog') === true,
    lastTurn: lastTurnDebugReport && { revision: lastTurnDebugReport.revision, floor: lastTurnDebugReport.floor,
      timestamp: lastTurnDebugReport.timestamp, totals: lastTurnDebugReport.totals } });
  const { getVersionState, checkVersionUpdates } = createCdnVersionChecker(h, () => STATE.catalog?.worldbookMeta, () => {
    if (!isActive()) return;
    publishApi(['version']);
    STATE.uiCtrl?.notifyUpdated?.();
  }, versionFetcher);
  const resync = () => syncLatest(false, { skipCodex: true });
  let runtimeReadCache = null;
  function effectiveMaxFloor(id = getLatestMessageId()) {
    if (!hostHasLiveChatSource(h)) return undefined;
    if (Number.isSafeInteger(id) && id >= 0) return id;
    if (typeof h.getChatMessages === 'function') {
      try {
        const probe = h.getChatMessages('0-0');
        if (Array.isArray(probe) && probe.length > 0) return 0;
      } catch { /* ignore strict host validation on empty chat */ }
    }
    return -1;
  }
  function runtimeReads(maxFloor = effectiveMaxFloor(), storageRevision = chatVars.getRevision?.() ?? 0) {
    const revision = `${chatRevision}:${storageRevision}:${maxFloor ?? 'na'}`;
    if (runtimeReadCache?.revision === revision) return runtimeReadCache;
    const vars = chatVars.getSnapshot?.() || h.getVariables?.({ type: 'chat' }) || {};
    runtimeReadCache = { revision, vars, codex: memoStorageLoadCodex(h, maxFloor === undefined ? undefined : { maxFloor }), history: readWeatherHistory(vars) };
    return runtimeReadCache;
  }
  const varsNow = () => runtimeReads().vars;
  const occultEnabled = (vars = varsNow()) => resolveOccultSystemEnabled(vars, () => prefsStore.get('occultSystemEnabled'));
  const commissionEnabled = () => prefsStore.get('commissionEnabled') !== false;
  const w3CatalogMap = () => Object.fromEntries(domains.ordered().map(spec => [spec.id, domains.getCatalog(spec.id)]));
  const cueRegistry = () => createVglRegistry({ metadata: vglDescriptorMetadata(domains.ordered()) });
  function getNextTurnCues() { return domainFrozenDto(readNextTurnCues(varsNow(), w3CatalogMap(), cueRegistry())); }
  function queueNextTurnCueRuntime(cue) {
    let result;
    chatVars.run(() => {
      const vars = varsNow();
      result = queueNextTurnCue(vars, cue, w3CatalogMap(), cueRegistry());
      if (result.changed) h.insertOrAssignVariables(result.patch, { type: 'chat' });
    });
    if (result?.changed) publishApi?.(['cues']);
    return domainFrozenDto(result);
  }
  function prepareNextTurnCuesPatchRuntime(identity = {}) {
    return prepareNextTurnCuesPatch(varsNow(), w3CatalogMap(), identity, cueRegistry());
  }
  function prepareNextTurnCuesRuntime(identity = {}) {
    const result = prepareNextTurnCuesPatchRuntime(identity);
    if (result.patch[W3_CUE_VAR]?.length) h.insertOrAssignVariables(result.patch, { type: 'chat' });
    return domainFrozenDto(result.prepared);
  }
  function ackNextTurnCuesRuntime(deliveryIds, msgId = getLatestMessageId()) {
    let result;
    chatVars.run(() => {
      result = ackNextTurnCues(varsNow(), deliveryIds, msgId);
      h.insertOrAssignVariables(result, { type: 'chat' });
    });
    publishApi?.(['cues']);
    return domainFrozenDto(result);
  }
  const policyFor = pools.getPoolPolicy;
  const syncInjectionBridge = (opts = null) => injection.ensureBridgeWorldbookSlots(h, id => policyFor(id).enabled, opts);
  async function bindStandaloneBridgeBookRuntime() {
    const res = await injection.bindStandaloneBridgeBook(h, id => policyFor(id).enabled);
    if (res?.ok) {
      await refreshCatalog(true);
      STATE.bridgeResult = await syncInjectionBridge({ scannedRows: STATE.lastScanAt ? environment.getScannedRows() : undefined });
      environment.refreshWorldbookMeta?.();
      publishApi?.(['version', 'catalog']);
    }
    return domainFrozenDto(res);
  }
  async function unbindLegacyBridgeBooksRuntime() {
    const res = await injection.unbindLegacyBridgeBooks(h);
    if (res?.ok) {
      await refreshCatalog(true);
      STATE.bridgeResult = await syncInjectionBridge({ scannedRows: STATE.lastScanAt ? environment.getScannedRows() : undefined });
      environment.refreshWorldbookMeta?.();
      publishApi?.(['version', 'catalog']);
    }
    return domainFrozenDto(res);
  }
  const pendingNearDomainCleanup = new Set();

  const { authoring, clearCreatureProjection, registerExtension, unregisterExtension, flushExtensions,
    getExtensionStatus, attachRuntime: attachExtensions, releaseExtensions, syncManifests } = createTurnExtensionService(options, { syncLatest, policyFor, scheduleNearDomainCleanup });
  const environment = createTurnEnvironmentService(options, { syncManifests, journalFloor, getChatRevision: () => chatRevision, enqueueTurn,
    hasInvalidFloor: () => firstInvalidFloor != null, runSyncLatest, varsNow,
    publishApi: topics => publishApi(topics), effectiveMaxFloor, getMeteorDays: () => currentMeteorDays,
    isWeatherEnabled: () => policyFor('weather').enabled !== false });
  const { computeForMessage, resolveTurnTiming, refreshCatalog } = environment;
  const { operations, memoApi, store } = createTurnRuntimeActions(options, { varsNow, publishApi: topics => publishApi(topics), computeForMessage, syncLatest, effectiveMaxFloor,
    triggerNearInspection, revokeNearInspection, getPendingNearInspections, isNearInspectionPending,
    changeCreatureJournal, clearCreatureProjection, scheduleNearDomainCleanup, previewTurnTokenStats,
    getApi: () => astariaApi, resolveTurnTiming, getLastTurnDebugReport, resync });
  const presentation = createCodexPresentationService(options, { varsNow, journalFloor, invalidateReads: () => { runtimeReadCache = null; }, getApi: () => astariaApi,
    effectiveMaxFloor, getChatRevision: () => chatRevision, occultEnabled, commissionEnabled, runtimeReads, policyFor,
    operations, scheduleNearDomainCleanup, resync, triggerNearInspection, revokeNearInspection,
    getPendingNearInspections, isNearInspectionPending, publishApi: topics => publishApi(topics),
    getBookShopIntent: getBookShopIntentRuntime,
    queueBookShopIntent: queueBookShopIntentRuntime,
    clearBookShopIntent: clearBookShopIntentRuntime,
    getFloorBookShelf: getFloorBookShelfRuntime,
    resolveFloorBookReadItems: resolveFloorBookReadItemsRuntime,
    changeCreatureJournal, memoApi });
  const { publicCatalog, disclosureIndex, findDisclosureRow } = presentation;
  function attachRuntime() {
    attachExtensions();
    environment.attachLandmarks();
  }
  const { api: astariaApi, publish: publishApi } = createAstariaApi({
    version: SCRIPT_VERSION, buildToken: typeof ASTARIA_BUILD_TOKEN === 'undefined' ? null : ASTARIA_BUILD_TOKEN,
    // Both methods return only the deep-frozen cached DTO (or a row from it).
    frozenResultMethods: [disclosureIndex, findDisclosureRow],
    namespaces: {
      store,
      domains: {
        triggerNearInspection, revokeNearInspection, getPendingNearInspections, isNearInspectionPending,
        register: registerExtension, unregister: unregisterExtension, flushExtensions, getExtensionStatus,
        list: () => domains.list().map(row => ({ ...row, enabled: policyFor(row.id).enabled })),
        getCatalog(id) {
          const catalog = publicCatalog(id);
          return id === 'creature' && catalog ? { ...catalog, entries: catalog.all } : catalog;
        },
        getEvaluatedState(id) {
          const domain = id === 'plant' ? 'material' : id === 'phenomena' ? 'phenology' : id;
          if (domains.getDescriptor && !domains.getDescriptor(domain)) return null;
          return domain === 'creature' ? STATE.creature : domain === 'phenology' ? operations.getPhenology() : domains.getEvaluatedState(domain);
        },
        refreshCatalogs: force => syncLatest(Boolean(force))
      },
      ...presentation.namespaces,
      commission: {
        getState: getCommissionStateRuntime,
        acceptCommission: id => mutateCommissionStatusRuntime(id, 'accepted'),
        abandonCommission: id => mutateCommissionStatusRuntime(id, 'abandoned'),
        requestManualRefresh: () => setCommissionRefreshRuntime(true),
        cancelManualRefresh: () => setCommissionRefreshRuntime(false),
        setEnabled: setCommissionEnabledRuntime,
        setMaxCount: setCommissionMaxCountRuntime,
        setTrades: setCommissionTradesRuntime,
        getEligibleMaterialPool: getCommissionEligiblePoolRuntime,
        registerInspirationHook: registerCommissionInspirationHook
      },
      environment: { ...environment.environmentMethods(operations), ...presentation.views },
      debug: { getLastTurnReport: getLastTurnDebugReport, diag: getTurnDebugSummary, getScanWarnings: environment.getScanWarnings },
      injection: { registerSlot: injection.registerSlot, registerDeliverySlot: injection.registerDeliverySlot, previewTokenStats: previewTurnTokenStats,
        bindStandaloneBridgeBook: bindStandaloneBridgeBookRuntime,
        unbindLegacyBridgeBooks: unbindLegacyBridgeBooksRuntime,
        getTokenBreakdown: opts => opts?.slotsOnly === true
          ? { slots: injection.getTokenBreakdown()?.slots || [] }
          : { ...operations.getTokenStats(), ...injection.getTokenBreakdown() },
        getNextTurnCues: getNextTurnCues, queueNextTurnCue: queueNextTurnCueRuntime,
        prepareNextTurnCues: prepareNextTurnCuesRuntime, ackNextTurnCues: ackNextTurnCuesRuntime },
      authoring: { ...Object.fromEntries(Object.entries(authoring).filter(([k])=>k!=='registerAdapter')),
         normalizeCreatureRarity: turnApiNormalizeCreatureRarity,
         registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots,
         overrideSanctuaryConfig: environmentExtensions.overrideSanctuaryConfig, registerPhenologyProjection: environmentExtensions.registerPhenologyProjection },
      cdn: { getConfig: operations.getCdnConfig, applyUpdate: operations.applyCdnUpdate, disable: operations.disableCdnUpdate,
        getVersionState, checkUpdates: async force => {
          if (force) {
            try { await syncLatest(true); } catch { /* local refresh best-effort */ }
          }
          return checkVersionUpdates(force);
        },
        getVersionInfo: () => domainFrozenDto({ scriptVersion: SCRIPT_VERSION, worldbookVersion: WORLDBOOK_VERSION, minWorldbookVersion: MIN_WORLDBOOK_VERSION }),
        evaluateVersionState: input => domainFrozenDto(evaluateUpdateState(input)),
        compareVersions: (left, right) => compareSemVer(left, right) }
    }
  });
  function buildStructuredSlotTexts(patchSource, breakdownSlots, {
    pureChassisMode = false,
    plantEnabled = true,
    materialEnabled = true,
    commissionEnabled: commissionOn = true,
    bookEnabled = true,
    overrideMaterialText,
    overrideBookWakeText,
    overrideBookShopText
  } = {}) {
    const activeSlots = injection.listSlots ? injection.listSlots() : [];
    const extInstalled = activeSlots.some(s => s && s.domainId === 'extensions');
    const extReading = Array.isArray(breakdownSlots)
      ? breakdownSlots.find(s => s && (s.slotId === 'extensions' || s.id === 'extensions'))
      : null;
    const readVarText = key => String(patchSource?.[key]?.text || '');
    void commissionOn;
    const material = !pureChassisMode && (plantEnabled || materialEnabled)
      ? (overrideMaterialText !== undefined ? overrideMaterialText : readVarText('astaria_inject_material'))
      : '';
    const book = !pureChassisMode && bookEnabled
      ? (overrideBookWakeText !== undefined ? overrideBookWakeText : readVarText('astaria_book_inject'))
      : '';
    const bookShop = !pureChassisMode && bookEnabled
      ? (overrideBookShopText !== undefined ? overrideBookShopText : readVarText('astaria_book_shop_inject'))
      : '';
    const extensions = !pureChassisMode && extInstalled ? readVarText('astaria_inject_extensions') : '';
    const extraSlots = !pureChassisMode
      ? activeSlots
          .filter(s => s && !TURN_BUILTIN_SLOT_VAR_KEYS.has(s.varKey) && policyFor(s.ownerDomainId || s.domainId).enabled !== false)
          .map(s => readVarText(s.varKey))
          .filter(Boolean)
      : [];
    return {
      material,
      book,
      bookShop,
      extensions,
      extraSlots,
      extensionsMounted: extInstalled,
      extensionsTruncated: Boolean(!pureChassisMode && extInstalled && extReading?.truncated)
    };
  }

  function stripConsumedCreatureNearBlocks(rawPrompt) {
    if (!rawPrompt) return '';
    let stripped = rawPrompt.replace(
      /\n?\[生灵：[^\n]+（近距遭遇）\][\s\S]*?(?=\n(?:\[日常伴生风物|\[生灵：|\[生态远景候选\]|\[图鉴渐进披露规则\]|\[仅用已列情报|\[已列外均未知|\[未知项保持|\[未验证项保持|\[规则:|- 被动提及|\[检索小抄|\[命定名录|【区域生态名录|<\/creature_ecology>))/g,
      ''
    );
    if (!hasCreatureLockedSections(stripped)) {
      stripped = stripped.replace(`\n${BOOKS_INFO_RULE_TEXT}`, '');
    }
    const hasContent = /\[生灵：|\[日常伴生风物|\[生态远景候选\]|\[检索小抄|\[命定名录|【区域生态名录/.test(stripped);
    return hasContent ? stripped : '';
  }

  function stripConsumedPlantNearBlocks(rawMaterial) {
    if (!rawMaterial) return '';
    let stripped = rawMaterial.replace(
      /\n?\[植物近距观察 · 已观察外观与生长形态\]\n[\s\S]*?(?=\n(?:- 【|\[生态远景候选\]|\[天象\/现象伴生风物|\[玩家指定(?:本轮)?引入线索\]|引用边界[:：]|\[图鉴渐进披露规则\]|<\/world_materials>))/g,
      ''
    );
    if (!hasDisclosureLockedSections(stripped)) {
      stripped = stripped.replace(`\n${BOOKS_INFO_RULE_TEXT}`, '');
    }
    const hasContent = /- 【|\[生态远景候选\]|\[植物近距观察/.test(stripped);
    return hasContent ? stripped : '';
  }

  function previewTurnTokenStats(overrides = {}) {
    const snap = STATE.lastSnapshot;
    const standby = !snap || snap.awaitingWorldTime === true || snap.timeProvisional === true;
    const pureChassisMode = Boolean(overrides.pureChassisMode ?? prefsStore.get('pureChassisMode'));
    const weatherEnabled = overrides.modWeather !== undefined ? Boolean(overrides.modWeather) : policyFor('weather').enabled !== false;
    const phenologyEnabled = overrides.modPhenology !== undefined ? Boolean(overrides.modPhenology) : policyFor('phenology').enabled !== false;
    const creatureEnabled = Boolean(overrides.modCreature ?? (policyFor('creature').enabled !== false && STATE.creature.enabled !== false));
    const matPolicy = policyFor('material');
    const plantEnabled = overrides.modPlant !== undefined ? Boolean(overrides.modPlant) : matPolicy.plantEnabled !== false;
    const materialEnabled = overrides.modMaterial !== undefined ? Boolean(overrides.modMaterial) : matPolicy.materialEnabled !== false;
    const commissionOn = overrides.commissionEnabled !== undefined ? Boolean(overrides.commissionEnabled) : commissionEnabled();
    const bookEnabled = overrides.modBook !== undefined ? Boolean(overrides.modBook) : policyFor('book').enabled !== false;
    const bracketSpec = overrides.weatherBracket ?? overrides.bracketPair ?? prefsStore.get('weatherBracket');
    const occultSysEnabled = occultEnabled();
    const effectiveSnap = (!weatherEnabled && snap && snap.specialWeatherEnabled !== false)
      ? { ...snap, specialWeatherEnabled: false }
      : snap;

    const vars = varsNow() || {};
    const msgId = journalFloor();
    const latestMsg = !standby && msgId >= 0 ? readChatSlice(msgId)?.at(-1) : null;
    const onCompletedAssistant = Boolean(latestMsg && hostIsCompletedAssistant(latestMsg));
    const history = readWeatherHistory(vars);
    const floorGenerated = onCompletedAssistant && history.some(row => row?.generated === true && Number(row?.msgId) === msgId);
    const pendingNears = !standby && !pureChassisMode ? getPendingNearInspections() : [];
    const questAssistantMounted = Boolean(environment.hasQuestAssistantWorldbook?.());
    const liveStatData = questAssistantMounted && !standby && !pureChassisMode ? readStatData(msgId) : null;
    const consumedQaSig = questAssistantMounted && !standby && !pureChassisMode
      ? resolveQuestAssistantLastConsumedSig(history, msgId, { isCompletedAssistant: onCompletedAssistant })
      : '';
    const qaPreviewState = questAssistantMounted && !standby && !pureChassisMode && creatureEnabled
      ? computeQuestAssistantCommissionState({
          statData: liveStatData,
          snapshot: effectiveSnap,
          questAssistantWorldbook: true,
          msgId,
          lastInjectedSignature: consumedQaSig
        })
      : { active: false, signature: '' };
    const questAssistantActive = Boolean(qaPreviewState.active);

    let creatureText = '';
    let questAssistantText = '';
    if (!standby && !pureChassisMode && creatureEnabled) {
      let rawCreature = String(
        STATE.creature.creatureEcologyRaw !== undefined
          ? STATE.creature.creatureEcologyRaw
          : (STATE.creature.promptText || '')
      );
      const creatureEvents = loadCreatureJournal(vars, msgId);
      const hasConsumedCreatureNear = floorGenerated && creatureEvents.some(ev =>
        ev.op === 'near' && ev.floor < msgId && !history.some(row => row.generated === true && row.msgId > ev.floor && row.msgId < msgId)
      );
      if (hasConsumedCreatureNear) {
        rawCreature = stripConsumedCreatureNearBlocks(rawCreature);
      }
      const pendingCreatureNears = pendingNears.filter(row => row.domain === 'creature');
      let pendingEntries = [];
      if (pendingCreatureNears.length) {
        const creatureEntries = domains.getCatalog('creature')?.all || STATE.creature.entries || [];
        pendingEntries = pendingCreatureNears
          .map(row => creatureEntries.find(e => e && !e.disabled && nearEntryId(e, 'creature') === row.entryId))
          .filter(Boolean);
        if (pendingEntries.length) {
          const replayed = replayCreatureJournal(creatureEvents, creatureEntries);
          const nextLit = entry => [...new Set([
            ...creatureLitKeys(replayed.fragmentLights?.[entry.codexId]),
            ...CREATURE_BASE_FRAGMENT_KEYS
          ])];
          const pair = resolveWeatherBracket(bracketSpec);
          const [firstEntry, ...restEntries] = pendingEntries;
          rawCreature = appendCreatureDisclosureRule(buildCreaturePrompt(firstEntry, bracketSpec, {
            revealed: true,
            litKeys: nextLit(firstEntry),
            occultEnabled: occultSysEnabled,
            nearDisclosure: restEntries.map(e => buildNearCreaturePrompt(e, pair, nextLit(e), { occultEnabled: occultSysEnabled })).join('\n')
          }));
        }
      }
      let qaBlockText = '';
      if (questAssistantActive) {
        const canReuseStagedQa = Boolean(
          STATE.creature.questAssistantActive
          && STATE.creature.questAssistantRaw
          && STATE.creature.questAssistantSignature === qaPreviewState.signature
          && STATE.creature.questAssistantMeta?.plantEnabled === plantEnabled
          && STATE.creature.questAssistantMeta?.materialEnabled === materialEnabled
          && !pendingEntries.length
        );
        if (canReuseStagedQa) {
          qaBlockText = String(STATE.creature.questAssistantRaw);
        } else if (typeof coordinator?.composeQuestAssistantRumor === 'function') {
          const recentUsers = readRecentUserMessages?.(msgId, 1) || [];
          const recentAis = readRecentAssistantMessages?.(msgId, 1) || [];
          const contextText = `${w3NarrativeOnly(recentUsers[0] || '', false)} ${w3NarrativeOnly(recentAis[0] || '').slice(-800)}`;
          qaBlockText = coordinator.composeQuestAssistantRumor({
            snapshot: effectiveSnap,
            frequency: prefsStore.getTriggerFrequencyConfig?.(),
            creatureState: STATE.creature,
            vars,
            msgId,
            contextText,
            plantEnabled,
            materialEnabled,
            extraExcluded: pendingEntries.flatMap(e => [e.codexId, e.name]).filter(Boolean),
            occultEnabled: occultSysEnabled
          });
        }
      }
      const yieldRule = resolveCreatureYieldRule(effectiveSnap, pureChassisMode);
      creatureText = rawCreature ? (yieldRule ? `${rawCreature}\n${yieldRule}` : rawCreature) : '';
      if (qaBlockText) {
        if (!rawCreature) {
          const wrappedQa = `<creature_ecology>\n${qaBlockText}\n</creature_ecology>`;
          questAssistantText = yieldRule ? `${wrappedQa}\n${yieldRule}` : wrappedQa;
        } else {
          questAssistantText = `\n${qaBlockText}`;
        }
      }
    }

    let overrideMaterialText;
    if (!standby && !pureChassisMode && (plantEnabled || materialEnabled)) {
      let matText = String(vars.astaria_inject_material?.text || '');
      const matEvents = pools.readJournal ? pools.readJournal('material', vars, msgId) : [];
      const hasConsumedPlantNear = floorGenerated && matEvents.some(ev =>
        ev.op === 'near' && ev.floor < msgId && !history.some(row => row.generated === true && row.msgId > ev.floor && row.msgId < msgId)
      );
      if (hasConsumedPlantNear && matText) {
        matText = stripConsumedPlantNearBlocks(matText);
      }
      const pendingPlantNears = plantEnabled ? pendingNears.filter(row => row.domain === 'plant') : [];
      if (pendingPlantNears.length) {
        const plantCatalog = domains.getCatalog('material')?.plants || [];
        const pendingPlants = pendingPlantNears
          .map(row => plantCatalog.find(e => e && !e.disabled && nearEntryId(e, 'plant') === row.entryId))
          .filter(Boolean);
        if (pendingPlants.length) {
          const matState = pools.replay ? pools.replay('material', matEvents) : {};
          const pendingPlantPrompt = buildWorldMaterialsPrompt({
            plantNear: pendingPlants,
            estimateTokens: s => String(s || '').length,
            occultEnabled: occultSysEnabled,
            resolveNarrativeAccess: entry => ({
              unlocked: true,
              litKeys: [...new Set([
                ...Object.keys(matState?.sectionFloors?.[nearEntryId(entry, 'plant')] || {}),
                'appearance', 'growth'
              ])]
            })
          }).text;
          matText = pendingPlantPrompt || matText;
        }
      }
      overrideMaterialText = matText;
    }

    let overrideBookShopText;
    let overrideBookWakeText;
    const activeBookIntent = !standby && !pureChassisMode && bookEnabled
      ? normalizeBookShopIntent(vars[BOOK_SHOP_INTENT_KEY])
      : null;
    if (!standby && !pureChassisMode && bookEnabled) {
      const bookCat = domains.getCatalog('book');
      if (bookCat?.books?.length) {
        const site = bookPoolSiteFromSnapshot(effectiveSnap, effectiveSnap?.environment);
        const bookJournal = pools.replay && pools.readJournal
          ? pools.replay('book', pools.readJournal('book', vars, msgId))
          : null;
        const nextFloor = onCompletedAssistant ? msgId + 2 : (msgId >= 0 ? msgId + 1 : 0);
        const shopEval = bookPoolEvaluateShopTurn({
          catalog: bookCat,
          site,
          calendarState: effectiveSnap?.environment?.time || effectiveSnap?.time || null,
          journalState: bookJournal,
          seed: effectiveSnap?.seed || 'astaria-default',
          msgId: nextFloor,
          mutedIds: policyFor('book').mutedIds || [],
          bookShopIntent: activeBookIntent,
          intentConsuming: false
        });
        overrideBookShopText = shopEval.shopPrompt || '';
      }
      let wakeText = String(vars.astaria_book_inject?.text || '');
      if (activeBookIntent?.name && wakeText.includes(`【书籍｜${activeBookIntent.name}】`) && (wakeText.match(/【书籍｜/g) || []).length === 1) {
        wakeText = '';
      }
      overrideBookWakeText = wakeText;
    }

    const breakdownSlots = injection.getTokenBreakdown()?.slots || [];
    const slotTexts = standby
      ? { material: '', book: '', bookShop: '', extensions: '', extraSlots: [],
          extensionsMounted: Boolean(injection.listSlots?.().some(s => s && s.domainId === 'extensions')),
          extensionsTruncated: false }
        : buildStructuredSlotTexts(vars, breakdownSlots, {
          pureChassisMode,
          plantEnabled,
          materialEnabled,
          commissionEnabled: commissionOn,
          bookEnabled,
          overrideMaterialText,
          overrideBookWakeText,
          overrideBookShopText
        });

    const stats = getRealismTokenStats(effectiveSnap, {
      realismMode: overrides.realismMode ?? prefsStore.get('realismMode'),
      bracketPair: bracketSpec,
      continentBrief: overrides.continentBrief ?? prefsStore.get('continentBrief'),
      subRegionBrief: overrides.subRegionBrief ?? prefsStore.get('subRegionBrief'),
      pureChassisMode,
      memoShare: !pureChassisMode && !standby ? loadMemoShare(h) : null,
      phenology: !standby && phenologyEnabled ? operations.getPhenology() : null,
      creatureText,
      questAssistantText,
      slotTexts
    });
    return {
      ...stats,
      questAssistantMounted,
      questAssistantActive: Boolean(questAssistantActive && stats.questAssistantChars > 0),
      bookShopHasIntent: Boolean(activeBookIntent),
      pendingNearCount: pendingNears.length
    };
  }
  function journalFloor() {
    const id = getLatestMessageId();
    return Number.isSafeInteger(id) ? id : -1;
  }

  const nearName = value => String(value ?? '').normalize('NFKC').trim();
  const nearCatalogDomain = domain => domain === 'plant' ? 'material' : 'creature';
  const nearEntryId = (entry, domain) => String((domain === 'plant' ? entry.entryId ?? entry.w3Id ?? entry.id : entry.codexId) ?? '');
  const nearRows = vars => Array.isArray(vars[PENDING_NEAR_INSPECTIONS_KEY]) ? vars[PENDING_NEAR_INSPECTIONS_KEY] : [];
  const nearSameTarget = (a, b) => a.domain === b.domain && a.entryId === b.entryId;
  function nearTargetEntry(domain, matches) {
    if (!['creature', 'plant'].includes(domain)) return null;
    const catalogDomain = nearCatalogDomain(domain);
    const spec = domains.getDescriptor?.(catalogDomain);
    const pureChassis = loadPureChassisMode(h);
    const canEvaluate = provider => policyFor(provider.id).enabled && !(provider.skipSamplingInPureChassis && pureChassis);
    if (domain === 'plant' && policyFor('material').plantEnabled === false) return null;
    if (pendingNearDomainCleanup.has(catalogDomain)
      || (domains.getDescriptor && !spec) || (spec && !spec.capabilities?.includes(domain === 'plant' ? 'resourceDisclosure' : 'monsterDisclosure'))
      || (domains.activeDomains ? !domains.activeDomains(canEvaluate).includes(spec) : !policyFor(catalogDomain).enabled)) return null;
    const allowOccult = occultEnabled();
    return (domains.getCatalog(catalogDomain)?.all || []).find(entry => (domain !== 'plant' || entry.subkind === 'plant')
      && !entry.disabled && entry.admission?.wikiEligible !== false && entry.admission?.reason !== 'invalid_record'
      && (allowOccult || !(entry.occultExclusive || entry.w3?.occultExclusive)) && matches(entry)) || null;
  }
  function resolveNearTarget(name) {
    const key = nearName(name);
    if (!key) return null;
    for (const domain of ['creature', 'plant']) {
      const entry = nearTargetEntry(domain, row => [row.name, ...(row.aliases || [])].some(alias => nearName(alias) === key));
      const entryId = entry && nearEntryId(entry, domain);
      if (entryId) return { domain, entryId, name: entry.name };
    }
    return null;
  }
  function scheduleNearDomainCleanup(catalogDomain, removedSpec) {
    const revision = chatRevision;
    pendingNearDomainCleanup.add(catalogDomain);
    return enqueueTurn(() => {
      if (revision !== chatRevision || !isActive()) return;
      pendingNearDomainCleanup.delete(catalogDomain);
      if (removedSpec && domains.getDescriptor?.(catalogDomain) === removedSpec) return; // domain transaction rolled back
      const rows = nearRows(h.getVariables({ type: 'chat' }));
      const next = rows.filter(row => row?.resolvedAtFloor != null || nearCatalogDomain(row?.domain) !== catalogDomain);
      if (next.length === rows.length) return;
      chatVars.run(() => h.insertOrAssignVariables({ [PENDING_NEAR_INSPECTIONS_KEY]: next }, { type: 'chat' }));
      publishApi(['pendingNear', 'codex']);
    });
  }
  function nearMessageReader() {
    const rows = new Map();
    return floor => {
      if (!rows.has(floor)) {
        const row = readChatSlice(floor)?.at(-1);
        const id = row?.message_id ?? row?.msgId ?? row?.id;
        rows.set(floor, id == null || Number(id) === floor ? row : undefined);
      }
      return rows.get(floor);
    };
  }
  function nearMessageHash(row) {
    return hostIsCompletedChatMessage(row) ? hashStr(JSON.stringify([hostIsUserMessage(row), row.send_date ?? row.timestamp,
      row.swipe_id, row.swipes?.[row.swipe_id] ?? row.message ?? row.mes])) : null;
  }
  function nearSourceValid(row, floor, readMessage) {
    return Number.isSafeInteger(row.originFloor) && Number.isSafeInteger(row.requestedAtFloor)
      && row.originFloor >= 0 && row.originFloor <= row.requestedAtFloor && row.requestedAtFloor <= floor
      && row.originHash != null && nearMessageHash(readMessage(row.originFloor)) === row.originHash
      && (row.requestHash == null || nearMessageHash(readMessage(row.requestedAtFloor)) === row.requestHash);
  }
  function pendingNearDto(row, entry) {
    return { domain: row.domain, entryId: row.entryId, name: entry.name, originFloor: row.originFloor,
      requestedAtFloor: row.requestedAtFloor, status: 'pendingNear' };
  }
  function getPendingNearInspections() {
    if (!isActive()) return domainFrozenDto([]);
    const floor = journalFloor(), readMessage = nearMessageReader();
    const cutoff = Math.min(floor, firstInvalidFloor == null ? floor : firstInvalidFloor - 1);
    return domainFrozenDto(nearRows(varsNow()).flatMap(row => {
      if (!row || (row.resolvedAtFloor != null && row.resolvedAtFloor <= cutoff) || !nearSourceValid(row, cutoff, readMessage)) return [];
      const entry = nearTargetEntry(row.domain, item => nearEntryId(item, row.domain) === row.entryId);
      return entry ? [pendingNearDto(row, entry)] : [];
    }));
  }
  function resolveBookShopEntry(target) {
    const catalog = publicCatalog('book') || domains.getCatalog('book');
    const books = Array.isArray(catalog?.books) ? catalog.books : [];
    const keys = [target?.entryId, target?.id, target?.codexId, target?.name].filter(Boolean).map(String);
    for (const key of keys) {
      if (catalog?.byId?.[key]) return catalog.byId[key];
      if (catalog?.byName?.[key]) return catalog.byName[key];
      const hit = books.find(item => item && (item.id === key || item.codexId === key || item.name === key));
      if (hit) return hit;
    }
    return null;
  }

  function getBookShopIntentRuntime() {
    const intent = normalizeBookShopIntent(varsNow()[BOOK_SHOP_INTENT_KEY]);
    if (!intent) return null;
    const entry = resolveBookShopEntry(intent);
    const snap = STATE.lastSnapshot;
    const site = bookPoolSiteFromSnapshot(snap);
    const binding = entry ? selectBookBinding(entry, site) : null;
    const issueStatus = entry?.publishSchedule && !snap?.awaitingWorldTime
      ? getBookIssueStatus(entry.publishSchedule, snap?.time)
      : null;
    return domainFrozenDto({
      ...intent,
      name: entry?.name || intent.name,
      isPeriodical: Boolean(entry?.isPeriodical),
      publishSchedule: entry?.publishSchedule || '',
      isPublishedToday: Boolean(issueStatus?.isPublishedToday),
      isPublishPendingToday: Boolean(issueStatus?.pendingToday),
      publishReleaseClock: issueStatus?.releaseClock || '',
      bindingName: binding?.name || '',
      bindingQuality: binding?.quality || ''
    });
  }

  function queueBookShopIntentRuntime(payload = {}) {
    if (policyFor('book').enabled === false) {
      return domainFrozenDto({ ok: false, reason: 'book_domain_disabled', intent: null });
    }
    const entry = resolveBookShopEntry(payload);
    if (!entry) return domainFrozenDto({ ok: false, reason: 'book_not_found', intent: null });
    const rawMode = String(payload.mode || 'buy').trim();
    if (rawMode === 'pickup') {
      if (entry.infoTier === '失传' || entry.disabled || entry.enabled === false) {
        return domainFrozenDto({ ok: false, reason: 'book_not_discoverable', intent: null });
      }
    } else if (!bookCatalogIsPurchasable(entry)) {
      return domainFrozenDto({ ok: false, reason: 'book_not_purchasable', intent: null });
    }
    if (rawMode === 'latest' && !entry.isPeriodical) {
      return domainFrozenDto({ ok: false, reason: 'book_not_periodical', intent: null });
    }
    const mode = rawMode === 'latest' ? 'latest' : (rawMode === 'pickup' ? 'pickup' : 'buy');
    const floor = journalFloor();
    let saved = null;
    chatVars.run(() => {
      saved = saveBookShopIntent(h, {
        mode,
        entryId: String(entry.id || entry.codexId || entry.name),
        id: String(entry.id || ''),
        codexId: String(entry.codexId || ''),
        name: String(entry.name || ''),
        requestedAtFloor: Number.isSafeInteger(floor) ? floor : -1,
        at: Date.now()
      });
    });
    clearBookShopOnSync = false;
    runtimeReadCache = null;
    const dto = getBookShopIntentRuntime();
    publishApi(['bookShop', 'codex']);
    if (typeof syncLatest === 'function') syncLatest(false, { skipCodex: true });
    return domainFrozenDto({ ok: Boolean(saved), intent: dto });
  }

  function getFloorBookShelfRuntime(msgId) {
    const floorNum = Number(msgId);
    const vars = varsNow();
    const history = readWeatherHistory(vars);
    const floorRow = Number.isSafeInteger(floorNum)
      ? history.find(row => Number(row?.msgId) === floorNum)
      : history.at(-1);
    const bookRecord = floorRow?.domains?.book
      || (Number.isSafeInteger(floorNum) && floorNum === STATE.lastSnapshotFloor ? domains.getEvaluatedState('book')?.floorRecord : null)
      || null;
    const shelfIds = Array.isArray(bookRecord?.shelfIds) ? bookRecord.shelfIds : [];
    const mode = String(bookRecord?.mode || '');
    const catalog = publicCatalog('book') || domains.getCatalog('book');
    const books = Array.isArray(catalog?.books) ? catalog.books : [];
    const snap = floorRow?.snapshot || STATE.lastSnapshot;
    const site = bookPoolSiteFromSnapshot(snap);
    const time = snap?.awaitingWorldTime ? null : snap?.time;
    const codexView = presentation?.namespaces?.codex?.getDomainCodex?.('book') || null;
    const unlockedMap = codexView?.unlocked || codexView?.seen || {};
    const isEntryUnlocked = entry => Boolean(
      unlockedMap[entry.stableId] || unlockedMap[entry.id]
      || unlockedMap[entry.codexId]
      || unlockedMap[entry.name]
      || (Array.isArray(codexView?.entries) && codexView.entries.some(row => row && (row.id === entry.id || row.codexId === entry.codexId || row.name === entry.name) && (row.unlocked || row.seen)))
    );
    const floorCutoff = Number.isSafeInteger(floorNum) ? floorNum : journalFloor();
    const floorBookJournal = pools?.replay && pools?.readJournal
      ? pools.replay('book', pools.readJournal('book', vars, floorCutoff))
      : null;
    const manualBookRows = vars?.astaria_codex_manual_v1?.book || {};
    const isEntryUnlockedAtFloor = entry => {
      const keys = [entry.stableId, entry.id, entry.codexId, entry.name, ...(entry.aliases || [])].filter(Boolean).map(String);
      if (floorBookJournal) {
        for (const key of keys) {
          if (floorBookJournal.unlocked?.[key] || floorBookJournal.acquired?.[key]) return true;
          if (Array.isArray(floorBookJournal.seen) && floorBookJournal.seen.includes(key)) return true;
        }
      }
      for (const key of keys) {
        const rec = manualBookRows[key];
        if (rec?.manual === true && (!Number.isSafeInteger(rec.floor) || rec.floor <= floorCutoff)) return true;
      }
      return false;
    };
    // The action label follows today's codex; cover disclosure follows the requested floor.
    const coverAtFloor = entry => !entry.disabled && entry.enabled !== false && entry.infoTier !== '失传'
      && isEntryUnlockedAtFloor(entry) ? entry.imageUrl || '' : '';
    const items = [];
    for (const id of shelfIds) {
      const entry = catalog?.byId?.[id] || books.find(b => b && (b.id === id || b.codexId === id || b.name === id));
      if (!entry || entry.disabled || entry.enabled === false || entry.infoTier === '失传') continue;
      const binding = selectBookBinding(entry, site);
      const issueStatus = entry.publishSchedule && time ? getBookIssueStatus(entry.publishSchedule, time) : null;
      const isUnlocked = isEntryUnlocked(entry);
      items.push({
        id: entry.id,
        codexId: entry.codexId || entry.id,
        name: entry.name,
        category: entry.category || '',
        infoTier: entry.infoTier || '',
        isPeriodical: Boolean(entry.isPeriodical),
        publishSchedule: entry.publishSchedule || '',
        isPublishedToday: Boolean(issueStatus?.isPublishedToday),
        isPublishPendingToday: Boolean(issueStatus?.pendingToday),
        publishReleaseClock: issueStatus?.releaseClock || '',
        bindingName: binding?.name || '常规装帧',
        bindingQuality: binding?.quality || '普通',
        publicSummary: String(entry.publicSummary || '').trim(),
        purchasable: bookCatalogIsPurchasable(entry),
        unlocked: isUnlocked,
        imageUrl: coverAtFloor(entry)
      });
    }
    const unlockedEligibleIds = books
      .filter(b => b && ['fixed_canon', 'improvisable'].includes(bookCatalogContentMode(b)) && isEntryUnlockedAtFloor(b))
      .map(b => b.id);
    const rawReadEligibleIds = Array.isArray(bookRecord?.readEligibleIds)
      ? [...new Set([...shelfIds, ...bookRecord.readEligibleIds, ...unlockedEligibleIds])]
      : [...new Set([...shelfIds, ...unlockedEligibleIds])];
    const readItems = [];
    for (const id of rawReadEligibleIds) {
      const entry = catalog?.byId?.[id] || books.find(b => b && (b.id === id || b.codexId === id || b.name === id));
      if (!entry) continue;
      const contentMode = bookCatalogContentMode(entry);
      if (contentMode !== 'fixed_canon' && contentMode !== 'improvisable') continue;
      const chapterCount = Array.isArray(entry.chapters)
        ? entry.chapters.filter(ch => String(ch?.title || '').trim() || String(ch?.text || '').trim()).length
        : 0;
      readItems.push({
        id: entry.id,
        codexId: entry.codexId || entry.id,
        name: entry.name,
        aliases: Array.isArray(entry.aliases) ? entry.aliases.slice() : [],
        category: entry.category || '',
        infoTier: entry.infoTier || '',
        contentMode,
        isPeriodical: Boolean(entry.isPeriodical),
        chapterCount,
        unlocked: isEntryUnlocked(entry),
        imageUrl: coverAtFloor(entry)
      });
    }
    return domainFrozenDto({
      floor: Number.isSafeInteger(floorNum) ? floorNum : (floorRow?.msgId ?? -1),
      mode,
      siteName: String(bookRecord?.siteName || site?.landmark?.name || ''),
      shelfIds: items.map(it => it.id),
      items,
      readEligibleIds: readItems.map(it => it.id),
      readItems
    });
  }

  function resolveFloorBookReadItemsRuntime(msgId, rawTitles) {
    const titles = Array.isArray(rawTitles) ? rawTitles : (rawTitles == null ? [] : [rawTitles]);
    if (!titles.length) return domainFrozenDto([]);
    const floorDto = getFloorBookShelfRuntime(msgId);
    const candidates = Array.isArray(floorDto?.readItems) ? floorDto.readItems : [];
    if (!candidates.length) return domainFrozenDto([]);
    const byNorm = new Map();
    for (const item of candidates) {
      if (!item || item.infoTier === '失传' || item.contentMode === 'codex_only') continue;
      for (const key of [item.name, ...(Array.isArray(item.aliases) ? item.aliases : []), item.id, item.codexId]) {
        const norm = bookPoolNormalizeTitleKey(key);
        if (norm && !byNorm.has(norm)) byNorm.set(norm, item);
      }
    }
    const out = [];
    const seen = new Set();
    for (const raw of titles) {
      const norm = bookPoolNormalizeTitleKey(raw);
      if (!norm) continue;
      const hit = byNorm.get(norm);
      if (hit && !seen.has(hit.id)) {
        seen.add(hit.id);
        out.push(hit);
      }
    }
    return domainFrozenDto(out);
  }

  function clearBookShopIntentRuntime() {
    clearBookShopOnSync = false;
    chatVars.run(() => { clearBookShopIntent(h); });
    runtimeReadCache = null;
    publishApi(['bookShop', 'codex']);
    if (typeof syncLatest === 'function') syncLatest(false, { skipCodex: true });
    return domainFrozenDto({ ok: true, intent: null });
  }

  function getCommissionEligiblePoolRuntime() {
    const snap = STATE.lastSnapshot;
    const standby = !snap || snap.awaitingWorldTime === true || snap.timeProvisional === true;
    if (standby) {
      return domainFrozenDto({ regionId: '', subRegionId: '', occultEnabled: occultEnabled(), items: [], counts: { total: 0, plant: 0, material: 0, monsterMaterial: 0, creatureDrop: 0 } });
    }
    return domainFrozenDto(buildCommissionMaterialPool({
      materialCatalog: domains.getCatalog('material'),
      creatureCatalog: domains.getCatalog('creature'),
      snapshot: snap,
      occultEnabled: occultEnabled(),
      unlockedCreatureIds: new Set(Object.keys(STATE.creature?.unlocked || {}))
    }));
  }

  function getCommissionStateRuntime() {
    const snap = STATE.lastSnapshot;
    const standby = !snap || snap.awaitingWorldTime === true || snap.timeProvisional === true;
    const enabled = commissionEnabled();
    const pureChassis = Boolean(loadPureChassisMode(h));
    const maxCount = commissionLedgerClampMax(prefsStore.get('commissionMax') ?? COMMISSION_DEFAULT_MAX);
    const trades = normalizeCommissionTrades(prefsStore.get('commissionTrades'));
    const floor = journalFloor();
    const cutoff = Math.min(floor, firstInvalidFloor == null ? floor : firstInvalidFloor - 1);
    const allowOccult = occultEnabled();
    const ledger = normalizeCommissionLedger(varsNow()?.[COMMISSION_LEDGER_KEY], { maxCount, occultEnabled: allowOccult });
    const regMeta = standby ? { regionKey: ledger.lastRegionKey || '', regionLabel: '', dayKey: ledger.lastDayKey || '' } : commissionPoolRegionAndDay(snap);
    const currentItems = ledger.items.filter(it => cutoff < 0 || it.floor <= cutoff);
    const visibleItems = currentItems.filter(it => it.status === 'accepted' || it.status === 'available');
    // 历史不占活动名额；忽略与放弃共用 abandoned，以最后一次迁移前的状态区分。
    const abandonedItems = currentItems.filter(it => it.status === 'abandoned' && (cutoff < 0 || it.abandonedAtFloor <= cutoff))
      .map(it => ({ ...it, ignored: it.statusHistory.at(-1)?.prevStatus === 'available' }));
    const acceptedItems = visibleItems.filter(it => it.status === 'accepted');
    const availableItems = visibleItems.filter(it => it.status === 'available');
    const pendingRefresh = Boolean(enabled && ledger.pendingRefresh?.active && (cutoff < 0 || ledger.pendingRefresh.requestedAtFloor <= cutoff));
    const failureValid = Boolean(enabled && ledger.lastRefreshFailure && (cutoff < 0 || ledger.lastRefreshFailure.floor <= cutoff));
    const lastRefreshStatus = failureValid ? 'failed' : (ledger.lastRefreshFloor >= 0 && (cutoff < 0 || ledger.lastRefreshFloor <= cutoff) ? 'ok' : 'idle');
    const lastRefreshNote = failureValid ? ledger.lastRefreshFailure.note : '';
    const refreshDecision = (!standby && enabled && !pureChassis)
      ? evaluateCommissionRefreshNeed({
          ledger: { ...ledger, items: currentItems, pendingRefresh: pendingRefresh ? ledger.pendingRefresh : null, lastRefreshFailure: failureValid ? ledger.lastRefreshFailure : null },
          snapshot: snap,
          commissionEnabled: enabled,
          pureChassisMode: pureChassis,
          maxCount,
          targetFloor: floor >= 0 ? floor + 1 : 1
        })
      : { shouldRefresh: false, reason: standby ? 'standby' : 'inactive', pendingRetry: false };
    const needsRefresh = Boolean(enabled && !pureChassis && !standby && (pendingRefresh || refreshDecision.shouldRefresh || refreshDecision.pendingRetry || failureValid));
    return domainFrozenDto({
      enabled,
      pureChassisMode: pureChassis,
      standby,
      occultEnabled: allowOccult,
      maxCount: commissionLedgerClampMax(maxCount),
      trades,
      floor,
      regionKey: regMeta.regionKey || ledger.lastRegionKey || '',
      regionLabel: regMeta.regionLabel || '',
      dayKey: regMeta.dayKey || ledger.lastDayKey || '',
      lastRefreshFloor: ledger.lastRefreshFloor,
      lastRefreshStatus,
      lastRefreshNote,
      pendingRefresh,
      pendingRefreshFloor: pendingRefresh ? ledger.pendingRefresh.requestedAtFloor : null,
      needsRefresh,
      refreshReason: refreshDecision.reason || '',
      counts: {
        accepted: acceptedItems.length,
        available: availableItems.length,
        total: visibleItems.length
      },
      acceptedItems,
      availableItems,
      abandonedItems,
      items: visibleItems
    });
  }

  function mutateCommissionStatusRuntime(commissionId, nextStatus) {
    const floor = journalFloor();
    const maxCount = commissionLedgerClampMax(prefsStore.get('commissionMax') ?? COMMISSION_DEFAULT_MAX);
    let mutation = null;
    chatVars.run(() => {
      const current = varsNow()?.[COMMISSION_LEDGER_KEY];
      mutation = mutateCommissionItemStatus(current, commissionId, nextStatus, floor >= 0 ? floor : 0);
      if (mutation.ok && mutation.changed) {
        h.insertOrAssignVariables({ [COMMISSION_LEDGER_KEY]: { ...mutation.ledger, maxCount } }, { type: 'chat' });
      }
    });
    if (mutation?.changed) {
      runtimeReadCache = null;
      presentation.invalidateDisclosure?.();
      publishApi(['commission', 'codex', 'tokenBudget']);
      STATE.textFloatCtrl?.scheduleScan?.(30);
      if (typeof syncLatest === 'function') void syncLatest(false, { skipCodex: true });
    }
    return domainFrozenDto({
      ok: Boolean(mutation?.ok),
      changed: Boolean(mutation?.changed),
      reason: mutation?.reason || '',
      item: mutation?.item || null,
      state: getCommissionStateRuntime()
    });
  }

  function setCommissionRefreshRuntime(active) {
    const floor = journalFloor();
    const maxCount = commissionLedgerClampMax(prefsStore.get('commissionMax') ?? COMMISSION_DEFAULT_MAX);
    let updated = null;
    chatVars.run(() => {
      const current = varsNow()?.[COMMISSION_LEDGER_KEY];
      updated = setCommissionPendingRefresh(current, Boolean(active), floor >= 0 ? floor : 0, 'manual');
      if (updated.changed) {
        h.insertOrAssignVariables({ [COMMISSION_LEDGER_KEY]: { ...updated.ledger, maxCount } }, { type: 'chat' });
      }
    });
    if (updated?.changed) {
      runtimeReadCache = null;
      publishApi(['commission', 'tokenBudget']);
      if (typeof syncLatest === 'function') void syncLatest(false, { skipCodex: true });
    }
    return domainFrozenDto({
      ok: true,
      changed: Boolean(updated?.changed),
      state: getCommissionStateRuntime()
    });
  }

  function setCommissionEnabledRuntime(enabled) {
    const next = Boolean(enabled);
    prefsStore.patch({ commissionEnabled: next });
    if (!next) {
      STATE.lastCommissionDelivery = null;
      if (STATE.publisherWindow?.commissionMode) STATE.publisherWindow = null;
      const maxCount = commissionLedgerClampMax(prefsStore.get('commissionMax') ?? COMMISSION_DEFAULT_MAX);
      chatVars.run(() => {
        const current = varsNow()?.[COMMISSION_LEDGER_KEY];
        if (current && typeof current === 'object') {
          const cleared = clearCommissionTransientState(current, { maxCount, occultEnabled: occultEnabled() });
          if (cleared.changed) {
            h.insertOrAssignVariables({ [COMMISSION_LEDGER_KEY]: cleared.ledger }, { type: 'chat' });
          }
        }
      });
    }
    runtimeReadCache = null;
    presentation.invalidateDisclosure?.();
    publishApi(['prefs', 'commission', 'codex', 'tokenBudget']);
    STATE.textFloatCtrl?.refresh?.();
    if (typeof syncLatest === 'function') void syncLatest(false, { skipCodex: true });
    return domainFrozenDto({
      ok: true,
      enabled: commissionEnabled(),
      state: getCommissionStateRuntime()
    });
  }

  function setCommissionTradesRuntime(rawTrades) {
    const trades = normalizeCommissionTrades(rawTrades);
    prefsStore.patch({ commissionTrades: trades });
    runtimeReadCache = null;
    publishApi(['prefs', 'commission', 'tokenBudget']);
    if (typeof syncLatest === 'function') void syncLatest(false, { skipCodex: true });
    return domainFrozenDto({
      ok: true,
      trades,
      state: getCommissionStateRuntime()
    });
  }

  function resolvePublisherWindow() {
    if (!isActive() || prefsStore.get('pureChassisMode') || loadPureChassisMode(h)) return null;
    const liveFloor = journalFloor();
    if (liveFloor < 0) return null;
    const commOn = commissionEnabled();
    const current = STATE.publisherWindow;
    if (!commOn) {
      if (!current || current.commissionMode || current.floor !== liveFloor) return null;
      if (!prefsStore.getTriggerFrequencyConfig?.()?.greenLightFreqMult) return null;
      return current;
    }
    const liveVars = chatVars.getSnapshot?.() || h.getVariables?.({ type: 'chat' }) || {};
    let snap = (STATE.lastSnapshot && !STATE.lastSnapshot.awaitingWorldTime && !STATE.lastSnapshot.timeProvisional && STATE.lastSnapshotFloor === liveFloor)
      ? STATE.lastSnapshot
      : null;
    const statDataNow = (current?.floor === liveFloor && current.statData) ? current.statData : readStatData(liveFloor);
    if (!snap) {
      const timing = resolveTurnTiming(liveFloor, statDataNow);
      if (timing?.timeProvisional === true) return null;
      try {
        const { auditDraws, ...computedSnap } = computeForMessage(liveFloor, { statData: statDataNow });
        void auditDraws;
        snap = computedSnap;
      } catch {
        snap = STATE.lastSnapshot;
      }
    }
    if (!snap || snap.awaitingWorldTime || snap.timeProvisional) return null;
    const latestMsg = readChatSlice(liveFloor)?.at(-1);
    const isCompletedAsst = Boolean(latestMsg && hostIsCompletedAssistant(latestMsg));
    const nextTargetFloor = isCompletedAsst ? liveFloor + 2 : liveFloor + 1;
    const maxCountNow = commissionLedgerClampMax(prefsStore.get('commissionMax') ?? COMMISSION_DEFAULT_MAX);
    const allowOccult = occultEnabled(liveVars);
    const preferredTrades = normalizeCommissionTrades(prefsStore.get('commissionTrades'));
    const refreshDecision = evaluateCommissionRefreshNeed({
      ledger: liveVars[COMMISSION_LEDGER_KEY],
      snapshot: snap,
      commissionEnabled: true,
      pureChassisMode: false,
      maxCount: maxCountNow,
      targetFloor: nextTargetFloor
    });
    const unlockedCreatureIds = new Set(Object.keys(STATE.creature?.unlocked || {}));
    const matPool = refreshDecision.shouldRefresh
      ? buildCommissionMaterialPool({
          materialCatalog: domains.getCatalog('material'),
          creatureCatalog: domains.getCatalog('creature'),
          snapshot: snap,
          occultEnabled: allowOccult,
          unlockedCreatureIds
        })
      : null;
    const promptText = buildCommissionPromptBlock({
      ledger: liveVars[COMMISSION_LEDGER_KEY],
      snapshot: snap,
      materialPool: matPool,
      refreshDecision,
      occultEnabled: allowOccult,
      preferredTrades,
      seed: snap.seed || ''
    });
    const anchors = [
      current?.floor === liveFloor ? current?.anchor : '',
      liveVars.astaria_creature_inject?.text,
      liveVars.astaria_weather_inject?.text,
      liveVars.astaria_inject_material?.text,
      current?.anchor,
      '</creature_ecology>',
      '</weather_current>',
      '</world_materials>'
    ].filter(s => typeof s === 'string' && s.trim());
    if (!anchors.length) return null;
    return {
      floor: liveFloor,
      targetFloor: nextTargetFloor,
      anchor: anchors[0],
      anchors,
      budget: current?.budget || 0,
      commissionMode: true,
      commissionRefresh: Boolean(refreshDecision.shouldRefresh),
      commissionRefreshReason: refreshDecision.reason || '',
      commissionPromptText: promptText,
      commissionAnchor: COMMISSION_PUBLISHER_ANCHOR,
      statData: statDataNow || null,
      onActivatedPublishers: list => { STATE.lastActivatedPublishers = list; },
      onCommissionPromptDelivered: info => {
        if (info?.refresh) {
          const regMeta = commissionPoolRegionAndDay(snap);
          STATE.lastCommissionDelivery = {
            deliveredAtFloor: liveFloor,
            targetFloor: nextTargetFloor,
            reason: info.reason || refreshDecision.reason || '',
            regionKey: regMeta.regionKey,
            dayKey: regMeta.dayKey
          };
        }
      }
    };
  }

  function setCommissionMaxCountRuntime(rawMax) {
    const clamped = commissionLedgerClampMax(rawMax, COMMISSION_DEFAULT_MAX);
    prefsStore.patch({ commissionMax: clamped });
    chatVars.run(() => {
      const current = varsNow()?.[COMMISSION_LEDGER_KEY];
      if (current && typeof current === 'object') {
        const normalized = normalizeCommissionLedger(current, { maxCount: clamped, occultEnabled: occultEnabled() });
        h.insertOrAssignVariables({ [COMMISSION_LEDGER_KEY]: { ...normalized, maxCount: clamped } }, { type: 'chat' });
      }
    });
    runtimeReadCache = null;
    publishApi(['prefs', 'commission', 'tokenBudget']);
    if (typeof syncLatest === 'function') void syncLatest(false, { skipCodex: true });
    return domainFrozenDto({
      ok: true,
      maxCount: clamped,
      state: getCommissionStateRuntime()
    });
  }

  function isNearInspectionPending(name, floor) {
    const target = resolveNearTarget(name);
    if (!target || (floor !== undefined && !validNearCardFloor(Number(floor), journalFloor()))) return false;
    return getPendingNearInspections().some(row => nearSameTarget(row, target));
  }
  function validNearCardFloor(floor, latest) {
    return Number.isSafeInteger(floor) && floor >= 0 && floor <= latest && (firstInvalidFloor == null || floor < firstInvalidFloor);
  }
  function triggerNearInspection(name, floor = getLatestMessageId()) {
    return changePendingNear(name, Number(floor), false);
  }
  function revokeNearInspection(name, floor = getLatestMessageId()) {
    return changePendingNear(name, Number(floor), true);
  }
  function nextNearUserFloor(after, through, readMessage) {
    for (let floor = after + 1; floor <= through; floor++) {
      const row = readMessage(floor);
      if (hostIsUserMessage(row) && hostIsCompletedChatMessage(row)) return floor;
    }
    return null;
  }
  function changePendingNear(name, originFloor, revoke) {
    const requestedAtFloor = journalFloor(), revision = chatRevision;
    if (!isActive() || !validNearCardFloor(originFloor, requestedAtFloor)) return revoke ? false : null;
    clearChatCache?.();
    const readMessage = nearMessageReader();
    const originHash = nearMessageHash(readMessage(originFloor));
    const target = originHash != null && resolveNearTarget(name);
    if (!target) return revoke ? false : null;
    const request = { ...target, originFloor, originHash, requestedAtFloor,
      requestHash: nearMessageHash(readMessage(requestedAtFloor)), status: 'pendingNear' };
    const descriptor = domains.getDescriptor?.(nearCatalogDomain(target.domain));
    return enqueueTurn(() => {
      const latest = journalFloor();
      if (!isActive() || revision !== chatRevision || !validNearCardFloor(requestedAtFloor, latest)
        || descriptor !== domains.getDescriptor?.(nearCatalogDomain(target.domain))) return revoke ? false : null;
      clearChatCache?.();
      const readCurrent = nearMessageReader();
      const entry = nearTargetEntry(target.domain, row => nearEntryId(row, target.domain) === target.entryId);
      if (!entry || !nearSourceValid(request, latest, readCurrent)) return revoke ? false : null;
      let changed = false;
      const result = chatVars.run(() => {
        const rows = nearRows(h.getVariables({ type: 'chat' }));
        const index = rows.findIndex(row => row && row.resolvedAtFloor == null && nearSameTarget(row, target) && nearSourceValid(row, latest, readCurrent));
        if (revoke && (index < 0 || nextNearUserFloor(rows[index].requestedAtFloor, requestedAtFloor, readCurrent) != null)) return false;
        if (!revoke && index >= 0) return pendingNearDto(rows[index], entry);
        const next = [...rows];
        if (revoke) next[index] = { ...rows[index], status: 'revoked', resolvedAtFloor: requestedAtFloor };
        else next.push(request);
        h.insertOrAssignVariables({ [PENDING_NEAR_INSPECTIONS_KEY]: next }, { type: 'chat' });
        changed = true;
        return revoke ? true : pendingNearDto(request, entry);
      });
      if (changed) {
        publishApi(['pendingNear', 'codex']);
        STATE.textFloatCtrl?.scheduleScan?.(0);
      }
      return result;
    });
  }

  function advancePendingNear(floor, message, ready) {
    const vars = h.getVariables({ type: 'chat' });
    const rows = nearRows(vars);
    if (!rows.some(row => row && row.resolvedAtFloor == null)) return;
    const readMessage = nearMessageReader();
    const advance = ready && hostIsUserMessage(message) && hostIsCompletedChatMessage(message);
    const additions = { creature: [], material: [] };
    let changed = false;
    const next = rows.flatMap(row => {
      if (!row || row.resolvedAtFloor != null) return [row];
      const entry = nearSourceValid(row, floor, readMessage)
        && nearTargetEntry(row.domain, item => nearEntryId(item, row.domain) === row.entryId);
      if (!entry) { changed = true; return []; }
      // If the host missed the real next user turn, don't apply this on a later one.
      const missedFloor = nextNearUserFloor(row.requestedAtFloor, floor - 1, readMessage);
      if (missedFloor != null) {
        changed = true;
        return [{ ...row, status: 'expired', resolvedAtFloor: missedFloor }];
      }
      if (!advance || floor <= row.requestedAtFloor) return [row];
      changed = true;
      const domain = nearCatalogDomain(row.domain);
      additions[domain].push(domain === 'creature'
        ? { op: 'near', id: row.entryId, imageUnmasked: true }
        : { op: 'near', domain, entryId: row.entryId, originFloor: floor, imageUnmasked: true });
      return [{ ...row, status: 'consumed', resolvedAtFloor: floor }];
    });
    if (!changed) return;
    const patch = { [PENDING_NEAR_INSPECTIONS_KEY]: next };
    for (const [domain, events] of Object.entries(additions)) {
      if (events.length) Object.assign(patch, pools.stageEvents(domain, vars, events, floor).patch);
    }
    h.insertOrAssignVariables(patch, { type: 'chat' });
  }

  function turnChangeJournal(change) {
    const revision = chatRevision;
    const floor = journalFloor();
    if (floor < 0) return;
    return enqueueTurn(async () => {
      if (!isActive() || revision !== chatRevision || floor !== journalFloor()) return;
      if (firstInvalidFloor != null) await runSyncLatest(false);
      if (!isActive() || revision !== chatRevision || floor !== journalFloor() || firstInvalidFloor != null) return;
      const updated = chatVars.run(() => change(h.getVariables({ type: 'chat' }), floor));
      if (updated) return runSyncLatest(false, { skipCodex: true });
    });
  }

  function changeCreatureJournal(makeEvents) {
    return turnChangeJournal((vars, floor) => {
      const events = loadCreatureJournal(vars, floor, STATE.creature.entries);
      const additions = makeEvents(replayCreatureJournal(events, STATE.creature.entries));
      if (!additions.length) return false;
      events.push(...additions.map(event => ({ ...event, floor })));
      h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: events }, { type: 'chat' });
      return true;
    });
  }

  function floorStamp(id, message) {
    if (!message) return null;
    const hash = hashStr(JSON.stringify([message.swipe_id, message.is_user, message.role,
      hostIsCompletedChatMessage(message), message.message ?? message.mes]));
    return { id, hash };
  }

  function isUnchangedLatestFloor(id) {
    const prior = STATE.creatureFloorStamp;
    if (!prior || id !== prior.id || id !== getLatestMessageId()) return false;
    return floorStamp(id, readChatSlice(id)?.at(-1))?.hash === prior.hash;
  }

  function invalidateCreatureFloor(firstInvalid) {
    if (!Number.isSafeInteger(firstInvalid)) return;
    firstInvalidFloor = firstInvalidFloor == null ? firstInvalid : Math.min(firstInvalid, firstInvalidFloor);
  }

  let turnTail = Promise.resolve();
  function enqueueTurn(task) {
    STATE.queuedSync = null;
    const done = turnTail.then(task);
    turnTail = done.catch(() => {});
    return done;
  }

  function syncLatest(forceCatalog, syncOpts) {
    const queued = STATE.queuedSync;
    if (queued) {
      queued.forceCatalog ||= Boolean(forceCatalog);
      queued.skipCodex &&= Boolean(syncOpts?.skipCodex);
      queued.auditPreSend ||= Boolean(syncOpts?.auditPreSend);
      queued.coldStart &&= Boolean(syncOpts?.coldStart);
      queued.syncOccult ||= Boolean(syncOpts?.syncOccult);
      return queued.done;
    }
    const request = { forceCatalog: Boolean(forceCatalog), skipCodex: Boolean(syncOpts?.skipCodex),
      auditPreSend: Boolean(syncOpts?.auditPreSend), coldStart: Boolean(syncOpts?.coldStart),
      syncOccult: Boolean(syncOpts?.syncOccult) };
    request.done = enqueueTurn(() => {
      if (STATE.queuedSync === request) STATE.queuedSync = null;
      return runSyncLatest(request.forceCatalog, request);
    });
    STATE.queuedSync = request;
    return request.done;
  }

  function prepareTurnFloor() {
    const msgId = getLatestMessageId();
    const message = readChatSlice(msgId)?.at(-1);
    // Some hosts regenerate via MESSAGE_RECEIVED/UPDATED without emitting MESSAGE_SWIPED.
    // Ordinary refreshes on the same floor are not a regeneration.
    const stamp = floorStamp(msgId, message);
    if (stamp && STATE.creatureFloorStamp?.id === msgId && STATE.creatureFloorStamp.hash !== stamp.hash) invalidateCreatureFloor(msgId);
    if (Number.isSafeInteger(msgId)&&Number.isSafeInteger(STATE.creatureFloorStamp?.id)&&msgId<STATE.creatureFloorStamp.id)invalidateCreatureFloor(msgId+1);
    if (hostHasLiveChatSource(h)) {
      const cutoff = Number.isSafeInteger(msgId) ? msgId : -1;
      const vars = h.getVariables({ type: 'chat' }) || {};
      const rawBookIntent = normalizeBookShopIntent(vars[BOOK_SHOP_INTENT_KEY], { includeConsumed: true });
      const staleHistory = (Array.isArray(vars.astaria_weather_history) && vars.astaria_weather_history.some(row => Number(row?.msgId) > cutoff))
        || pools.journalKeys().some(key => Array.isArray(vars[key]) && vars[key].some(row => Number(row?.floor) > cutoff))
        || nearRows(vars).some(row => row?.requestedAtFloor > cutoff || row?.resolvedAtFloor > cutoff)
        || Boolean(rawBookIntent && (rawBookIntent.requestedAtFloor > cutoff || (rawBookIntent.consumedAtFloor != null && rawBookIntent.consumedAtFloor > cutoff)))
        || commissionLedgerHasStaleFloor(vars[COMMISSION_LEDGER_KEY], cutoff)
        || Object.values(vars.astaria_weather_codex?.unlocked || {}).some(row => Array.isArray(row?.storyFloors) && row.storyFloors.some(f => f > cutoff));
      if (staleHistory) invalidateCreatureFloor(cutoff + 1);
    }
    if (firstInvalidFloor != null) {
      const vars = h.getVariables({ type: 'chat' });
      if (!Array.isArray(vars[CREATURE_JOURNAL_KEY])) {
        h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: loadCreatureJournal(vars, firstInvalidFloor - 1, STATE.creature.entries) }, { type: 'chat' });
      }
      pools.rollbackAfterFloor(chatVars, firstInvalidFloor - 1, { creatureEntries: STATE.creature.entries || [], replayCreature: replayCreatureJournal });
    }
    if (clearShareOnSync && loadMemoShare(h)) clearMemoShare(h);
    const statData=readStatData(msgId);
    try { currentMeteorDays = h.getLocalStorage?.()?.getItem?.('asteria-sky:meteorDays') ?? null; } catch { currentMeteorDays = null; }
    const timing = resolveTurnTiming(msgId, statData);
    // Stage both the reservation transition and the near journals before evaluating this turn's prompts.
    advancePendingNear(Number.isSafeInteger(msgId) ? msgId : -1, message, timing.timeProvisional !== true);
    return { msgId, message, stamp, statData, timing };
  }

  function stageTurnMemo({ turnCtx, collect, completedAssistant, message, snap, deliveredEntries, msgId }) {
    let glow;
    if (turnCtx.pureChassisMode) glow = false;
    if (collect && !turnCtx.pureChassisMode) {
      const autoMintMemo = prefsStore.get('modMemoAutoCollect');
      const codexRes = recordCodexFromSnapshot(h, snap, {
        aiTexts: completedAssistant ? [message.message ?? message.mes ?? ''] : [],
        loreCatalog: policyFor('weather').enabled ? STATE.catalog : null,
        phenologyEntries: policyFor('phenology').enabled ? domains.getCatalog('phenology')?.all : [],
        deliveredEntries,
        weatherBracket: turnCtx.prefs.weatherBracket,
        msgId,
        blacklistNames: loadBlacklist(h),
        mutedNames: loadMutedPool(h),
        autoMintMemo
      });
      const curTurnKey = buildTurnKey(snap, msgId);
      const memoNow = loadMemoBook(h);
      const isTurnAcked = Boolean(
        curTurnKey && (
          STATE.ackedPurpleTurnKey === curTurnKey ||
          (memoNow && memoNow.ackedTurnKey === curTurnKey)
        )
      );
      const hasNewGrant = Boolean(
        codexRes && (
          (Array.isArray(codexRes.newlyUnlocked) && codexRes.newlyUnlocked.length) ||
          (Array.isArray(codexRes.inboxAdded) && codexRes.inboxAdded.length)
        )
      );
      const hasActivePhenom = Boolean(
        (codexRes && codexRes.narrativeMatchedCount > 0) ||
        (snap && snap.currentRegion && snap.currentRegion.special) ||
        (snap && snap.localSurprise)
      );
      if (hasNewGrant || (!isTurnAcked && hasActivePhenom)) glow = true;
      else if (isTurnAcked) glow = false;
    }
    return glow;
  }

  function buildTurnExactCatalogNames() {
    const creatures = domains.getCatalog?.('creature')?.all || STATE.creature?.entries || [];
    const materials = domains.getCatalog?.('material')?.all || [];
    const bookCat = domains.getCatalog?.('book');
    const books = bookCat?.books || bookCat?.all || [];
    const drops = creatures.flatMap(entry => (entry?.fragments || [])
      .filter(f => f?.group === 'drop' && f.name).map(f => ({ name: f.name })));
    return buildExactCatalogNames([creatures, materials, books, drops]);
  }

  function collectStandbyInventoryPatch({ msgId, statData, vars, exactCatalogNames }) {
    const patch = {};
    const invItems = Array.isArray(statData?.inventoryItems) ? statData.inventoryItems : [];
    if (!invItems.length || !Number.isSafeInteger(msgId) || msgId < 0) return patch;
    const creatureEntries = domains.getCatalog?.('creature')?.all || STATE.creature?.entries || [];
    if (creatureEntries.length && policyFor('creature').enabled !== false) {
      const priorEvents = loadCreatureJournal(vars, msgId, creatureEntries);
      const events = [...priorEvents];
      const journal = replayCreatureJournal(events, creatureEntries);
      for (const hit of matchAcquiredLoreEntries(invItems, creatureEntries, { domain: 'creature', exactCatalogNames })) {
        const hasAppFrag = !Array.isArray(hit.fragments) || !hit.fragments.length || hit.fragments.some(f => f.key === 'appearance');
        const needsApp = hasAppFrag && !creatureLitKeys(journal.fragmentLights[hit.codexId]).includes('appearance');
        if ((!journal.unlocked[hit.codexId]?.imageUnmasked || needsApp) && !events.some(row => row.op === 'acquire' && row.id === hit.codexId)) {
          events.push({ op: 'acquire', id: hit.codexId, floor: msgId });
        }
      }
      const dropEntries = [];
      for (const entry of creatureEntries) {
        if (entry.disabled) continue;
        const lit = creatureLitKeys(journal.fragmentLights[entry.codexId]);
        for (const fragment of entry.fragments || []) {
          if (fragment.group !== 'drop' || !fragment.name || lit.includes(fragment.key)) continue;
          dropEntries.push({ name: fragment.name, entry, fragment });
        }
      }
      for (const hit of matchAcquiredLoreEntries(invItems, dropEntries, { domain: 'material', exactCatalogNames })) {
        events.push({ op: 'on', id: hit.entry.codexId, key: hit.fragment.key, floor: msgId });
      }
      if (events.length > priorEvents.length) {
        const nextJournal = replayCreatureJournal(events, creatureEntries);
        Object.assign(patch, { [CREATURE_JOURNAL_KEY]: events, astaria_creature_codex: nextJournal.unlocked });
      }
    }
    const standbyCtx = domainFrozenDto({
      msgId, allowCollect: false, allowInventoryCollect: true, statData, exactCatalogNames, chat: []
    });
    for (const domainId of ['material', 'book']) {
      const spec = domains.getDescriptor?.(domainId);
      const policy = policyFor(domainId);
      if (!spec?.collectTurnEvents || spec.persistence?.storageMode !== 'namespaced' || policy.enabled === false) continue;
      const catalog = domains.getCatalog?.(domainId);
      const journalState = pools.replay(domainId, pools.readJournal(domainId, vars, msgId));
      const additions = spec.collectTurnEvents({
        turnCtx: standbyCtx, evalResult: {}, journalState, catalog, commitDelivery: false, poolPolicy: policy
      });
      if (additions?.length) {
        const staged = pools.stageEvents(domainId, vars, additions, msgId);
        Object.assign(patch, staged.patch);
      }
    }
    return patch;
  }

  function stageTurn(syncOpts) {
    let nextPhenology;
    const skipCodex = Boolean(syncOpts?.skipCodex);
    const { msgId, message, stamp, statData, timing } = prepareTurnFloor();
    const completedAssistant = hostIsCompletedAssistant(message);
    const isUserTurn = Boolean(hostIsUserMessage(message) && hostIsCompletedChatMessage(message));
    const invItems = Array.isArray(statData?.inventoryItems) ? statData.inventoryItems : [];
    const allowInventoryCollect = Boolean(!skipCodex && (completedAssistant || isUserTurn) && invItems.length > 0 && Number.isSafeInteger(msgId) && msgId >= 0);
    const exactCatalogNames = invItems.length ? buildTurnExactCatalogNames() : [];
    if (timing.timeProvisional === true) {
      const standbySnap = domainFrozenDto({ version: SCRIPT_VERSION, awaitingWorldTime: true, timeProvisional: true,
        timeSource: timing.timeSource || 'seed-fallback', time: null, location: null, environment: null, currentRegion: null,
        currentSubRegion: null, regions: {}, forecastNext: [], upcomingCelestial: [], celestial: null, ephemeris: null, globalPhenomena: [] });
      const slotKeys = injection.listVarKeys?.() ?? injection.listSlots?.().map(slot => slot.varKey)
        ?? ['astaria_weather_inject', 'astaria_creature_inject', 'astaria_phenology_inject', 'astaria_material_inject', 'astaria_book_inject', 'astaria_book_shop_inject'];
      const vars = varsNow();
      const standbyPatch = allowInventoryCollect
        ? collectStandbyInventoryPatch({ msgId, statData, vars, exactCatalogNames })
        : {};
      if (slotKeys.some(key => vars[key]?.text)) {
        Object.assign(standbyPatch, Object.fromEntries(slotKeys.map(key => [key, { text: '', awaitingWorldTime: true }])));
      }
      const patched = Object.keys(standbyPatch).length > 0;
      if (patched) {
        h.insertOrAssignVariables(standbyPatch, { type: 'chat' });
        runtimeReadCache = null;
      }
      const standbyHasJournal = patched
        || Array.isArray(vars?.[CREATURE_JOURNAL_KEY])
        || Boolean(pools.journalKeys?.().some(k => Array.isArray(vars?.[k]) && vars[k].length));
      return { standbySnap, stamp, floor: msgId, standbyHasJournal };
    }
    const aiTexts = readRecentAssistantMessages(msgId, 1);
    const collect = !skipCodex && completedAssistant && hasPlayerStartedStory(msgId);
    const priorGeneratedFloor = completedAssistant && readWeatherHistory(varsNow())
      .find(row => Number(row.msgId) === msgId && row.generated === true);
    const alreadyGenerated = Boolean(priorGeneratedFloor);
    const commitDelivery = Boolean(collect && completedAssistant && !alreadyGenerated);
    const preSendStamp = stamp && syncOpts?.auditPreSend && (message.is_user === true || message.role === 'user')
      ? `${stamp.id}:${stamp.hash}` : null;
    const auditInjection = prefsStore.get('debugInjectionLog') === true
      && (commitDelivery || (preSendStamp !== null && preSendStamp !== lastPreSendAudit));
    const { auditDraws, ...snapshot } = computeForMessage(msgId, { statData, auditInjection });
    let snap = snapshot;
    if (commissionEnabled() && !loadPureChassisMode(h) && !skipCodex && completedAssistant && message && Number.isSafeInteger(msgId) && msgId >= 0) {
      const rawAiText = String(message.message ?? message.mes ?? '');
      const maxCountNow = commissionLedgerClampMax(prefsStore.get('commissionMax') ?? COMMISSION_DEFAULT_MAX);
      const regMeta = commissionPoolRegionAndDay(snap);
      const allowOccultNow = occultEnabled();
      const tagProbe = inspectCommissionOfferText(rawAiText);
      const delivery = STATE.lastCommissionDelivery;
      const expectedHere = Boolean(delivery && (delivery.targetFloor === msgId
        || (Number.isSafeInteger(delivery.deliveredAtFloor) && msgId > delivery.deliveredAtFloor && msgId <= delivery.deliveredAtFloor + 2)));
      if (expectedHere) STATE.lastCommissionDelivery = null;
      if (!collect) {
        if (tagProbe.hasOpenTag || expectedHere) {
          const failed = recordCommissionRefreshFailure(varsNow()[COMMISSION_LEDGER_KEY], {
            floor: msgId,
            code: 'story_not_started',
            regionKey: regMeta.regionKey,
            dayKey: regMeta.dayKey,
            maxCount: maxCountNow
          });
          if (failed.changed) {
            h.insertOrAssignVariables({ [COMMISSION_LEDGER_KEY]: failed.ledger }, { type: 'chat' });
            runtimeReadCache = null;
          }
        }
      } else {
        const parsedOffers = parseCommissionOffersFromText(rawAiText, {
          floor: msgId,
          ...regMeta,
          occultEnabled: allowOccultNow,
          maxCount: maxCountNow
        });
        if (parsedOffers.length) {
          const enrichedOffers = enrichCommissionOffersWithOriginHints(parsedOffers, {
            materialCatalog: domains.getCatalog('material'),
            creatureCatalog: domains.getCatalog('creature'),
            snapshot: snap,
            occultEnabled: allowOccultNow,
            unlockedCreatureIds: new Set(Object.keys(STATE.creature?.unlocked || {}))
          });
          const ingested = ingestCommissionOffers(varsNow()[COMMISSION_LEDGER_KEY], enrichedOffers, {
            floor: msgId,
            ...regMeta,
            occultEnabled: allowOccultNow,
            maxCount: maxCountNow
          });
          if (ingested.changed) {
            h.insertOrAssignVariables({ [COMMISSION_LEDGER_KEY]: ingested.ledger }, { type: 'chat' });
            runtimeReadCache = null;
            presentation.invalidateDisclosure?.();
          }
        } else if ((tagProbe.hasOpenTag && !tagProbe.hasClosedTag) || tagProbe.hasClosedTag || expectedHere) {
          const failCode = (tagProbe.hasOpenTag && !tagProbe.hasClosedTag)
            ? 'unclosed_tag'
            : (tagProbe.hasClosedTag ? 'parse_error' : 'missing_offer');
          const failed = recordCommissionRefreshFailure(varsNow()[COMMISSION_LEDGER_KEY], {
            floor: msgId,
            code: failCode,
            regionKey: regMeta.regionKey,
            dayKey: regMeta.dayKey,
            maxCount: maxCountNow
          });
          if (failed.changed) {
            h.insertOrAssignVariables({ [COMMISSION_LEDGER_KEY]: failed.ledger }, { type: 'chat' });
            runtimeReadCache = null;
          }
        }
      }
    }
    let auditReport = null;
    let auditProjection = null;
    const wakeConfig = prefsStore.getWakeQuotaConfig?.();
    let wakeMessages = readWakeWindow?.(msgId, wakeConfig);
    if (wakeMessages && hostIsUserMessage(message) && hostIsCompletedChatMessage(message)) {
      const text = w3NarrativeOnly(message.message ?? message.mes ?? '', false);
      const maxChars = wakeConfig?.greenLightScanCharsPerFloor ?? Infinity;
      if (text) wakeMessages = [{ floor: msgId, role: 'user', text: Array.from(text).slice(0, maxChars).join('') }, ...wakeMessages]
        .slice(0, wakeConfig?.greenLightScanFloors ?? 4);
    }
    const cues = prepareNextTurnCuesPatchRuntime({ generation: `${msgId}:${stamp?.hash ?? ''}` });
    const turnCtx = domainFrozenDto({ msgId, messageHash: stamp?.hash, allowCollect: collect,
      allowInventoryCollect, exactCatalogNames, seed: snap.seed, auditInjection,
      isUserTurn, isCompletedAssistant: completedAssistant,
      pureChassisMode: loadPureChassisMode(h), occultSystemEnabled: occultEnabled(),
      questAssistantWorldbook: environment.hasQuestAssistantWorldbook?.() === true,
      statData, prefs: prefsStore.snapshot(), frequency: prefsStore.getTriggerFrequencyConfig?.(), wakeConfig, preparedCues: cues.prepared,
      wakeMessages,
      chat: readChatContext(msgId) || [], recentUserTexts: readRecentUserMessages(msgId, 2), recentAiTexts: aiTexts, latestRawAiMessage: aiTexts[0] || '',
      syncMode: firstInvalidFloor != null ? 'swipe_or_edit' : skipCodex ? 'pre_send' : 'normal' });
    let reduced;
    let renderReceipts = [];
    let deliveredPhenologyBanners = [];
    let deliveredEntries = [];
    let breakdown, publisherWindow;
    let cueDeliveryIds = [];
    const saved = saveWeatherToChat(h, msgId, snap, null, phenology => {
      if (phenology) nextPhenology = { ...phenology, bannerItems: deliveredPhenologyBanners };
    }, null, {
      auditInjection, persistFloor: completedAssistant || hostIsUserMessage(message) && hostIsCompletedChatMessage(message),
      persistStory: collect || alreadyGenerated,
      evaluate: (history, vars) => {
        const evaluated=coordinator.evaluateDomains(turnCtx,snap.environment,domainFrozenDto(history),vars,snap);
        snap=evaluated.resolvedSnapshot;
        return evaluated;
      },
      reduce: (evaluated, vars) => {
        reduced = coordinator.reduceJournals(turnCtx, evaluated, vars, renderReceipts, { commitDelivery });
        return reduced;
      },
      finalizePatch: patch => {
        if (cueDeliveryIds.length) Object.assign(patch, ackNextTurnCues(cues.patch, cueDeliveryIds, msgId));
        const activeBookIntent = normalizeBookShopIntent(varsNow()[BOOK_SHOP_INTENT_KEY]);
        if ((commitDelivery || (clearBookShopOnSync && completedAssistant)) && activeBookIntent && Number.isSafeInteger(msgId) && msgId > activeBookIntent.requestedAtFloor) {
          patch[BOOK_SHOP_INTENT_KEY] = { ...activeBookIntent, active: false, consumedAtFloor: msgId };
        }
        if (auditProjection?.rendered.auditSlots.some(slot => patch[slot.varKey]?.text)) {
          const catalogs = Object.fromEntries(Object.entries(w3CatalogMap()).map(([id, catalog]) => [id, catalog?.all || []]));
          auditReport = turnAuditFormatterReport({ ...auditProjection, turnCtx, snapshot: { ...snap, auditDraws }, patch, catalogs,
            scanWarnings: environment.getScanWarnings(), revision: turnDebugRevision + 1, occultEnabled: occultEnabled() });
        }
        return patch;
      },
      project: (evaluated, prompts) => {
        const computed = coordinator.projectPrompts(turnCtx, snap.environment, evaluated.outputs, evaluated.delivery, prompts);
        publisherWindow = computed.publisherWindow;
        renderReceipts = computed.receipts;
        const catalogs = w3CatalogMap();
        const cuesDelivered = renderReceipts.filter(row => row.kind === 'cue'
          && ['weather', 'phenology'].includes(row.ref?.domain));
        deliveredEntries = cuesDelivered.map(({ ref }) => (catalogs[ref.domain]?.all || [])
          .find(entry => w3EntryRef(entry, ref.domain)?.entryId === ref.entryId)).filter(Boolean);
        if (evaluated.outputs.phenology?.picked && prompts.phenomenonCue && computed.patch.astaria_weather_inject?.text?.includes(prompts.phenomenonCue)) {
          deliveredEntries.push(evaluated.outputs.phenology.picked);
          deliveredPhenologyBanners = evaluated.outputs.phenology.bannerItems || [];
        }
        if (auditInjection) auditProjection = { evaluated, prompts, rendered: computed };
        const floor = prompts.floor;
        if (floor) {
          floor.generated = commitDelivery || alreadyGenerated;
          if (priorGeneratedFloor?.wake) floor.wake = priorGeneratedFloor.wake;
          if (evaluated.delivery?.questAssistantLedger) {
            floor.domains ||= {};
            floor.domains.creature = { ...(floor.domains.creature || {}), questAssistant: evaluated.delivery.questAssistantLedger };
          }
        }
        if (floor && !floor.projectionOnly && commitDelivery) {
          const companion=evaluated.outputs.creature?.view?.companion;
          if(companion?.pickedRefs?.length&&computed.patch.astaria_creature_inject?.text){
            const {turnIndex,sceneKey,pickedRefs:refs}=companion;
            floor.domains.creature={...floor.domains.creature,companion:{turnIndex,sceneKey,refs}};
          }
          floor.wake = {
            passiveKeys:computed.receipts.filter(row=>row.kind==='passive').map(row=>row.key),
            guaranteedKeys:computed.receipts.filter(row=>row.kind==='guaranteed').map(row=>row.key)
          };
          if (evaluated.journals.material?.policy.enabled) floor.domains.material = {...floor.domains.material,wake:floor.wake};
        }
        if (commitDelivery) cueDeliveryIds = computed.receipts.filter(row => row.kind === 'cue').map(row => row.deliveryId).filter(Boolean);
        const matPolicyNow = policyFor('material');
        const wireCreatureText = computed.patch.astaria_creature_inject?.text ?? '';
        const qaMountedNow = turnCtx.questAssistantWorldbook === true;
        const qaActiveNow = Boolean(qaMountedNow && !turnCtx.pureChassisMode && wireCreatureText
          && evaluated.delivery?.questAssistantActive && evaluated.delivery?.questAssistantBody);
        const creatureOnlyWire = qaActiveNow ? String(evaluated.delivery.creatureEcologyBody ?? '') : wireCreatureText;
        const questAssistantWire = qaActiveNow ? String(evaluated.delivery.questAssistantBody ?? '') : '';
        const fields = getRealismTokenStats(snap, {
          weatherText: computed.patch.astaria_weather_inject?.text ?? '',
          creatureText: creatureOnlyWire,
          questAssistantText: questAssistantWire,
          phenology: evaluated.outputs.phenology,
          slotTexts: buildStructuredSlotTexts(computed.patch, computed.breakdown?.slots, {
            pureChassisMode: turnCtx.pureChassisMode,
            plantEnabled: matPolicyNow.plantEnabled !== false,
            materialEnabled: matPolicyNow.materialEnabled !== false,
            commissionEnabled: commissionEnabled(),
            bookEnabled: policyFor('book').enabled !== false
          })
        });
        breakdown = {
          ...computed.breakdown,
          ...fields,
          questAssistantMounted: qaMountedNow,
          questAssistantActive: qaActiveNow
        };
        return computed.patch;
      }
    });
    if (!saved) throw new Error('Could not stage the weather snapshot');
    const glow = stageTurnMemo({ turnCtx, collect, completedAssistant, message, snap, deliveredEntries, msgId });
    // The bridge fills this projection in afterAstariaChatCommit, after stageTurn returns.
    return { snap, stamp, reduced, breakdown, publisherWindow, auditReport, preSendStamp, floor: msgId, glow,
      get nextPhenology() { return nextPhenology; } };
  }

  async function runSyncLatest(forceCatalog, syncOpts) {
    STATE.busy = true;
    clearChatCache?.();
    const revision = chatRevision;
    try {
      if(!syncOpts?.skipGeoScan)await refreshCatalog(Boolean(forceCatalog));
      if (!isActive() || revision !== chatRevision) return STATE.lastSnapshot;
      if (!syncOpts?.coldStart && (!occultHostSynced || syncOpts?.syncOccult)) {
        const hasActiveAstariaWb = syncOpts?.syncOccult || Boolean(STATE.catalog?.worldbookMeta && STATE.catalog.worldbookMeta.status !== 'wb_missing');
        if (hasActiveAstariaWb) {
          await syncOccultWorldbooks(h, occultEnabled());
          occultHostSynced = true;
        }
      }
      const syncBridgeState = async () => {
        const bridgeResult = await syncInjectionBridge({
          scannedRows: STATE.lastScanAt ? environment.getScannedRows() : undefined,
          coldStart: Boolean(syncOpts?.coldStart)
        });
        if (!isActive() || revision !== chatRevision) return null;
        const previousBridge = STATE.bridgeResult;
        STATE.bridgeResult = bridgeResult;
        if (bridgeResult?.unboundLegacyBooks?.length) {
          await refreshCatalog(true);
          if (!isActive() || revision !== chatRevision) return null;
        }
        const changed = previousBridge?.ok !== bridgeResult?.ok
          || previousBridge?.mode !== bridgeResult?.mode
          || previousBridge?.reason !== bridgeResult?.reason
          || (previousBridge?.unbindError || '') !== (bridgeResult?.unbindError || '')
          || (previousBridge?.lingeringBridgeBooks || []).join('|') !== (bridgeResult?.lingeringBridgeBooks || []).join('|')
          || Boolean(bridgeResult?.unboundLegacyBooks?.length);
        if (changed) environment.refreshWorldbookMeta?.();
        return { changed };
      };
      const oldCreature = { ...STATE.creature };
      const oldPhenology = STATE.phenology;
      let turn;
      try {
        turn = chatVars.run(() => stageTurn(syncOpts));
      } catch (e) {
        for (const key of Object.keys(STATE.creature)) {
          if (!Object.hasOwn(oldCreature, key)) delete STATE.creature[key];
        }
        Object.assign(STATE.creature, oldCreature);
        STATE.phenology = oldPhenology;
        throw e;
      }
      const { nextPhenology, glow } = turn;
      STATE.publisherWindow = turn.publisherWindow;
      if (turn.standbySnap) {
        firstInvalidFloor = null;
        clearShareOnSync = false;
        clearBookShopOnSync = false;
        if (turn.standbyHasJournal && turn.stamp) STATE.creatureFloorStamp = turn.stamp;
        STATE.lastSnapshot = turn.standbySnap;
        STATE.lastSnapshotFloor = Number.isSafeInteger(turn.floor) ? turn.floor : null;
        const creatureEntries = STATE.creature.entries || [];
        const standbyFloor = Number.isSafeInteger(turn.floor) ? turn.floor : 0;
        const standbyCreature = creatureEntries.length && policyFor('creature').enabled !== false
          ? replayCreatureJournal(loadCreatureJournal(varsNow(), standbyFloor), creatureEntries)
          : null;
        STATE.creature = { ...STATE.creature, entries: creatureEntries, rows: [], companion: null, candidates: [], pickedId: null,
          encountered: standbyCreature ? new Set(standbyCreature.encountered) : new Set(),
          unlocked: standbyCreature?.unlocked || {}, woken: standbyCreature?.woken || [],
          fragmentLights: standbyCreature?.fragmentLights || {},
          ...(standbyCreature?.fragmentMode ? { fragmentMode: standbyCreature.fragmentMode } : {}),
          promptText: '', creatureEcologyRaw: '', questAssistantRaw: '', questAssistantActive: false, questAssistantSignature: '', questAssistantMeta: null };
        STATE.phenology = null;
        injection.publishBreakdown({ slots: [], totalTokens: 0 });
        const bridgeSync = await syncBridgeState();
        if (!bridgeSync) return STATE.lastSnapshot;
        const standbyTopics = ['snapshot', 'catalog', 'pool', 'codex', 'bookShop', 'commission', 'tokenBudget', 'pendingNear'];
        if (bridgeSync.changed) standbyTopics.push('version');
        publishApi(standbyTopics);
        return turn.standbySnap;
      }
      firstInvalidFloor = null;
      clearShareOnSync = false;
      clearBookShopOnSync = false;
      STATE.creatureFloorStamp = turn.stamp;
      STATE.lastSnapshot = domainFrozenDto(turn.snap);
      STATE.lastSnapshotFloor = Number.isSafeInteger(turn.floor) ? turn.floor : null;
      STATE.phenology = nextPhenology;
      const creatureView = turn.reduced.views.creature?.view;
      if (creatureView && policyFor('creature').enabled) Object.assign(STATE.creature, creatureView, { enabled: true, encountered: new Set(creatureView.encountered) });
      else if (!policyFor('creature').enabled || (domains.getDescriptor && !domains.getDescriptor('creature'))) {
        clearCreatureProjection({ clearCatalog: !domains.getDescriptor?.('creature') });
      }
      coordinator.commitAndPublish(turn.reduced, turn.breakdown);
      if (turn.auditReport) {
        lastTurnDebugReport = turn.auditReport;
        turnDebugRevision = turn.auditReport.revision;
        if (turn.preSendStamp) lastPreSendAudit = turn.preSendStamp;
        try { turnAuditFormatterLog(turn.auditReport); } catch { /* Console diagnostics do not affect a committed turn. */ }
      }
      const bridgeSync = await syncBridgeState();
      if (!bridgeSync) return STATE.lastSnapshot;
      const topics=['snapshot','catalog','pool','codex','memo','bookShop','commission','tokenBudget','pendingNear'];
      if (bridgeSync.changed) topics.push('version');
      if (turn.auditReport) topics.push('debug');
      environment.collectGeoTopics(topics);
      publishApi(topics);
      if (glow !== undefined) {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.setPurpleGlow(glow);
        else STATE.pendingPurpleGlow = glow;
      }
      // `publishApi(topics)` above is the single UI invalidation path. Calling
      // notifyUpdated here would synchronously refresh and render the same floor twice.
      if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(120);
      if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      return turn.snap;
    } finally {
      STATE.busy = false;
    }
  }
  if (!deferRuntimeAttachment) attachRuntime();
  return { astariaApi, publishApi, computeForMessage, journalFloor, resolvePublisherWindow, syncLatest, invalidateCreatureFloor, isUnchangedLatestFloor,
    changeCreatureJournal, attachRuntime,
    operations,
    changeChat() {
      STATE.lastCommissionDelivery = null;
      STATE.publisherWindow = null;
      pendingNearDomainCleanup.clear();
      h.clearChatCache?.();
      clearChatCache?.();
      chatRevision++;
      runtimeReadCache = null;
      presentation.invalidateDisclosure();
      firstInvalidFloor = null;
      clearShareOnSync = false;
      clearBookShopOnSync = false;
      lastTurnDebugReport = null;
      lastPreSendAudit = null;
      STATE.lastScanAt=0;STATE.lastSnapshot=null;STATE.lastSnapshotFloor=null;STATE.phenology=null;STATE.creatureFloorStamp=null;
      STATE.bridgeResult = { ok: false, mode: 'pending', bookName: BRIDGE_BOOK_NAME, reason: 'pending' };
      clearCreatureProjection();
      injection.publishBreakdown({ slots: [], totalTokens: 0 });
      const pendingGeo = environment.resetEnvironment();
      const topics=pendingGeo?['geo','landmarks','snapshot','catalog','version','debug','pendingNear','bookShop','tokenBudget']:['landmarks','snapshot','catalog','version','debug','pendingNear','bookShop','tokenBudget'];
      publishApi(topics);
    },
    releaseGeo() {
      chatRevision++;
      presentation.invalidateDisclosure();
      environment.releaseGeo();
      releaseExtensions();
    },
    flushExtensions,
    clearShareNextSync() { clearShareOnSync = true; },
    clearBookShopIntentNextSync() { clearBookShopOnSync = true; } };
}

module.exports = { createTurnRuntimeOperations };
