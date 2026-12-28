const { loadMemoBook, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker,
  tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync,
  listMemoVaultSnapshots, saveMemoVaultSnapshot, loadMemoShare, setMemoShare, clearMemoShare,
  loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, importMemoDiaryText, buildTurnKey,
  exportMemoDiaryText, memoStorageFormatSnapshotTimestamp, ackMemoTurn, memoStorageLoadCodex } = require('./memoStorage');
const { extractStorySnippetForMemo, capturePresentCharacters, loadChasePins, toggleChasePin,
  saveOccultSystemEnabled, syncOccultWorldbooks, readWeatherHistory } = require('./bridge');
const { domainFrozenDto } = require('./domainRegistry');
const { vglEffectiveCooldown } = require('./virtualGreenLight');
const { getStorageSchema } = require('./storageAdapter');
const { CREATURE_POOL_MODES } = require('./creaturePool');
const { saveBlacklist, loadBlacklist, saveMutedPool, loadMutedPool, toggleBlacklist, clearBlacklist,
  toggleMutedPool, clearMutedPool, loadPoolPolicy, savePoolPolicy } = require('./storageAdapter');
const { evaluatePhenology } = require('./phenology');
const { COMMISSION_LEDGER_KEY, getAcceptedCommissionMaterialSet } = require('./commissionLedger');
const { computeRegionSubRegions, weatherProjectCurrentObservation } = require('./engine');
const { SCRIPT_VERSION } = require('./versioning');
const { DEFAULT_CDN_REPO, loadCdnConfig, fetchAndRunCdnBundle, saveCdnConfig } = require('./cdnUpdater');
const { SUBREGION_BY_ID } = require('./regions');

// Perf memoization for read-only replay paths (WeakMap keys die with their source object).
const AW_THIN_REPLAY_CACHE = new WeakMap();
function createTurnRuntimeActions(options, { varsNow, publishApi, computeForMessage, syncLatest, effectiveMaxFloor, triggerNearInspection,
  revokeNearInspection, getPendingNearInspections, isNearInspectionPending, changeCreatureJournal,
  clearCreatureProjection, scheduleNearDomainCleanup, previewTurnTokenStats, getApi, resolveTurnTiming,
  getLastTurnDebugReport, resync }) {
  const { STATE, h, pools, prefsStore, domains, phenologyExtensions, environmentExtensions, isActive } = options;
  const { getLatestMessageId, readRecentAssistantMessages, getEternalOverride, setEternalOverride, getMageBias,
  setMageBias, getOrCreateSeed, readStatData } = options.readers;
  const memoOperations = { loadMemoBook, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker,
    tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync, listMemoVaultSnapshots,
    saveMemoVaultSnapshot, loadMemoShare, setMemoShare, clearMemoShare, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, importMemoDiaryText };
  const getTurnKey = (msgId = getLatestMessageId(), snapshot = STATE.lastSnapshot) => buildTurnKey(snapshot, msgId);
  const memoApi = Object.freeze({ exportMemoDiaryText, formatSnapshotTimestamp: memoStorageFormatSnapshotTimestamp, extractStorySnippetForMemo,
    captureContext(phenomName = '') {
      const vars = varsNow() || {};
      const statData = vars.stat_data || vars;
      const aiTexts = readRecentAssistantMessages(getLatestMessageId(), 1);
      return domainFrozenDto({ characters: capturePresentCharacters(statData, aiTexts), snippet: extractStorySnippetForMemo(aiTexts, phenomName) });
    },
    capturePresentCharacters: (...args) => domainFrozenDto(capturePresentCharacters(...args)),
    getTurnKey,
    acknowledgeTurn(turnKey = getTurnKey()) {
      if (!turnKey) return;
      STATE.ackedPurpleTurnKey = turnKey;
      STATE.pendingPurpleGlow = false;
      const result = ackMemoTurn(h, turnKey);
      STATE.memoBookCtrl?.setPurpleGlow(false);
      publishApi(['memo']);
      return domainFrozenDto(result);
    }, ...Object.fromEntries(Object.entries(memoOperations).map(([name, fn]) => [name, (...args) => {
    const result = fn(h, ...args);
    if (!/^(load|list)/.test(name)) publishApi(['memo', 'codex']);
    return domainFrozenDto(result);
  }])) });
  function createTurnOperations() {
    return {
      computeFallback: (msgId) => computeForMessage(msgId,{persistSeed:false,historical:true}),
      getEternalOverride,
      setEternalOverride: async (mode) => {
        setEternalOverride(mode);
        await syncLatest(false);
      },
      getMageBias,
      setMageBias: async (bias) => {
        setMageBias(bias);
        await syncLatest(false);
      },
      getCatalog: () => STATE.catalog,
      getCodex: () => memoStorageLoadCodex(h, effectiveMaxFloor() === undefined ? undefined : { maxFloor: effectiveMaxFloor() }),
      getCreatureState: () => STATE.creature,
      getCreatureEnabled: () => STATE.creature.enabled,
      triggerNearInspection, revokeNearInspection, getPendingNearInspections, isNearInspectionPending,
      setCreatureFragmentMode: mode => changeCreatureJournal(state => {
        if (!['story', 'peek'].includes(mode) || mode === state.fragmentMode) return [];
        return [...(mode === 'peek' ? [{ op: 'manualReset' }] : []), { op: 'mode', value: mode }];
      }),
      toggleCreatureFragment: (id, key) => changeCreatureJournal(state => {
        const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
        if (state.fragmentMode !== 'story' || !entry || (key !== '__title__' && !entry.fragments.some(f => f.key === key))) return [];
        const lights = state.fragmentLights[id];
        if (key === '__title__') {
          if (state.encountered?.has(id)) return [];
          const manualKeys = Object.keys(lights?.manual || {});
          if (manualKeys.length) return manualKeys.map(k => ({ op: 'off', id, key: k }));
          return [{ op: 'on', id, key: '__title__' }];
        }
        if (Object.hasOwn(lights?.encounter || {}, key)) return [];
        return [{ op: Object.hasOwn(lights?.manual || {}, key) ? 'off' : 'on', id, key }];
      }),
      batchFeedCreatures: ids => changeCreatureJournal(state => {
        const targetIds = Array.isArray(ids) ? ids : [];
        const additions = [];
        if (state.fragmentMode !== 'story') {
          additions.push({ op: 'mode', value: 'story' });
        }
        for (const id of targetIds) {
          const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
          if (!entry) continue;
          const lights = state.fragmentLights[id];
          const encounter = lights?.encounter || {};
          const manual = lights?.manual || {};
          const fragments = entry.fragments || [];
          if (!fragments.length) {
            if (!state.unlocked?.[id]) additions.push({ op: 'on', id, key: '__title__' });
            continue;
          }
          for (const frag of fragments) {
            if (!Object.hasOwn(encounter, frag.key) && !Object.hasOwn(manual, frag.key)) {
              additions.push({ op: 'on', id, key: frag.key });
            }
          }
        }
        return additions;
      }),
      resetCreatureFragments: id => changeCreatureJournal(state => {
        if (id) {
          const entryLights = state.fragmentLights?.[id];
          const hasLights = Boolean(Object.keys(entryLights?.manual || {}).length || Object.keys(entryLights?.encounter || {}).length);
          const hasManualCard = Boolean(state.unlocked?.[id] && !state.encountered?.has(id));
          return (hasLights || hasManualCard) ? [{ op: 'reset', id }] : [];
        }
        const hasAny = Object.entries(state.fragmentLights || {}).some(([card, l]) =>
          Object.keys(l?.manual || {}).length || Object.keys(l?.encounter || {}).length || (state.unlocked?.[card] && !state.encountered?.has(card))
        );
        return hasAny ? [{ op: 'reset', id }] : [];
      }),
      setCreaturePlayerTier: value => changeCreatureJournal(() => value == null || (Number.isInteger(Number(value)) && value >= 1 && value <= 6)
        ? [{ op: 'tier', value: value == null ? null : Number(value) }] : []),
      setCreatureEnabled: async (enabled) => {
        pools.patchPolicy('creature', { enabled: enabled === true });
        if (enabled !== true) {
          clearCreatureProjection();
          await scheduleNearDomainCleanup('creature');
        }
        STATE.textFloatCtrl?.refresh();
        await syncLatest(false, { skipCodex: true });
        return STATE.creature.enabled;
      },
      setCreaturePoolMode: async (id, mode) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id) || !CREATURE_POOL_MODES.has(mode)) return;
        pools.patchPolicy('creature', { modes: { ...STATE.creature.poolModes, [id]: mode } });
        await syncLatest(false, { skipCodex: true });
      },
      toggleCreatureMuted: async (id) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id)) return;
        const muted = new Set(STATE.creature.mutedIds);
        if (!muted.delete(id)) muted.add(id);
        pools.patchPolicy('creature', { mutedIds: [...muted] });
        await syncLatest(false, { skipCodex: true });
      },
      getChasePins: () => loadChasePins(h),
      toggleChasePin: async (name, regionId) => {
        const curMsgId = getLatestMessageId();
        const res = toggleChasePin(h, name, regionId || '__all__', curMsgId);
        if (res && res.pinned && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
        }
        await syncLatest(false);
        return res;
      },
      getBlacklist: () => loadBlacklist(h),
      toggleBlacklist: async (name) => {
        const res = toggleBlacklist(h, name);
        if (res && res.blacklisted && name) {
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearBlacklist: async () => {
        const res = clearBlacklist(h);
        await syncLatest(false);
        return res;
      },
      getMutedPool: () => loadMutedPool(h),
      toggleMutedPool: async (name) => {
        const res = toggleMutedPool(h, name);
        if (res && res.muted && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearMutedPool: async () => {
        const res = clearMutedPool(h);
        await syncLatest(false);
        return res;
      },
      getPoolPolicy: () => loadPoolPolicy(h),
      setPoolPolicy: async (patch) => {
        const res = savePoolPolicy(h, patch);
        await syncLatest(false);
        return res;
      },
      getRealismMode: () => prefsStore.get('realismMode'),
      setRealismMode: async (mode) => {
        prefsStore.patch({ realismMode: mode });
        await syncLatest(false);
      },
      getWeatherBracket: () => prefsStore.get('weatherBracket'),
      setWeatherBracket: async (spec) => {
        prefsStore.patch({ weatherBracket: spec });
        const next = prefsStore.get('weatherBracket');
        await syncLatest(false);
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        return next;
      },
      getContinentBrief: () => prefsStore.get('continentBrief'),
      setContinentBrief: async (on) => {
        prefsStore.patch({ continentBrief: on });
        const next = prefsStore.get('continentBrief');
        await syncLatest(false);
        return next;
      },
      getSubRegionBrief: () => prefsStore.get('subRegionBrief'),
      getOccultSystemEnabled: () => prefsStore.get('occultSystemEnabled'),
      setOccultSystemEnabled: async (on, { chatOverride = false } = {}) => {
        const next = on === true;
        if (chatOverride) saveOccultSystemEnabled(h, next, { chatOverride: true });
        else prefsStore.patch({ occultSystemEnabled: next });
        const hostResult = await syncOccultWorldbooks(h, next);
        await syncLatest(false);
        return domainFrozenDto({ enabled: next, host: hostResult });
      },
      getPureChassisMode: () => prefsStore.get('pureChassisMode'),
      getPhenology: () => {
        if (!domains.getDescriptor('phenology')) return null;
        if (STATE.phenology) return STATE.phenology;
        let history = [];
        let vars = {};
        try {
          vars = h.getVariables?.({ type: 'chat' }) || {};
          history = readWeatherHistory(vars);
        } catch (e) { /* Host not ready. */ }
        const commissionMaterials = (!prefsStore.get('pureChassisMode') && prefsStore.get('commissionEnabled') !== false)
          ? [...getAcceptedCommissionMaterialSet(vars[COMMISSION_LEDGER_KEY])]
          : [];
        return evaluatePhenology(STATE.lastSnapshot || history.at(-1)?.snapshot || {}, history, phenologyExtensions, domains.getCatalog('phenology'),
           { frequency: prefsStore.getTriggerFrequencyConfig?.(), commissionMaterials, projectionText: environmentExtensions.getEnvironmentText?.()?.phenology });
      },
      setPureChassisMode: async (on) => {
        prefsStore.patch({ pureChassisMode: on });
        const next = prefsStore.get('pureChassisMode');
        await syncLatest(false);
        return next;
      },
      setSubRegionBrief: async (on) => {
        prefsStore.patch({ subRegionBrief: on });
        const next = prefsStore.get('subRegionBrief');
        await syncLatest(false);
        return next;
      },
      getRegionSubRegions: (rid, snapRef) => {
        const s = snapRef || STATE.lastSnapshot;
        if (!s) return [];
        const savedRows = s.regions?.[rid]?.subRegions;
        if (Array.isArray(savedRows)) return savedRows;
        const pins = loadChasePins(h);
        const chasedSet = new Set(s.chasedNames || []);
        (pins.items || []).forEach(p => {
          if (p && p.name && (p.regionId === '__all__' || p.regionId === rid)) chasedSet.add(p.name);
        });
        return computeRegionSubRegions(rid, {
          frequency: prefsStore.getTriggerFrequencyConfig?.(),
          extension: environmentExtensions,
          seed: s.seed || getOrCreateSeed({persist:false}),
          time: s.time,
          eternalNight: s.eternalNight,
          disasters: s.disasters,
          loreCatalog: STATE.catalog,
          chasedSet,
          blacklistSet: new Set(loadBlacklist(h)),
          mutedSet: new Set(loadMutedPool(h)),
          locInfo: s.location,
          regBias: s.location && s.location.regionId === rid ? s.effectiveMageBias : null,
          globalNames: (s.globalPhenomena || []).map(g => g.name)
        });
      },
      getTokenStats: (realismMode, bracketPair, continentBrief, subRegionBrief) =>
        previewTurnTokenStats({ realismMode, bracketPair, continentBrief, subRegionBrief }),
      onModulePrefsChanged: partial => {
        prefsStore.patch(partial || {});
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onMemoSizeChanged: () => {
        prefsStore.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onTextFloatFontSizeChanged: (fs) => {
        prefsStore.patch({ textFloatFontSize: fs });
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.setFontSize === 'function') {
          STATE.textFloatCtrl.setFontSize(fs);
        } else if (STATE.textFloatCtrl) {
          STATE.textFloatCtrl.refresh();
        }
      },
      onOpenMemoBook: (termName) => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(termName);
      },
      onCloseMemoBook: () => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.closeBook();
      },
      scriptVersion: SCRIPT_VERSION,
      getVersionState: () => getApi().cdn.getVersionState(),
      checkVersionUpdates: force => getApi().cdn.checkUpdates(force),
      defaultCdnRepo: DEFAULT_CDN_REPO,
      getCdnConfig: () => loadCdnConfig(h),
      applyCdnUpdate: async (patch) => {
        return fetchAndRunCdnBundle(h, patch, { saveConfig: true, isDestroyed: () => !isActive(), closePanels: () => STATE.uiCtrl?.closePanelsForMemo?.() });
      },
      disableCdnUpdate: () => saveCdnConfig(h, { enabled: false }),
      refreshCatalog: () => syncLatest(true),
      onWarn: error => console.warn('[AstariaWeather]', error?.message)
    };
  }
  const operations = createTurnOperations();
  function updateFrequency(partial, reset = false) {
    const before = prefsStore.getTriggerFrequencyConfig();
    const next = reset ? prefsStore.resetTriggerFrequencyConfig() : prefsStore.setTriggerFrequencyConfig(partial);
    if (next !== before) {
      publishApi(['prefs', 'frequency']);
      // Preserve the synchronous store API; the normal snapshot event invalidates evaluated odds.
      if (STATE.lastSnapshot && isActive()) void resync().catch(operations.onWarn);
    }
    return domainFrozenDto(next);
  }
  const store = {
    getSnapshot: () => STATE.lastSnapshot,
    getFloorSnapshot(id, { computeFallback = false } = {}) {
      if (id == null || id === '' || !Number.isSafeInteger(Number(id)) || Number(id) < 0) return null;
      // Perf: the map UI re-requests its own floor on every store/tick refresh. The live
      // snapshot for that floor is already computed and deep-frozen, so hand it back
      // instead of running computeForMessage -> computeWorldWeather for the whole
      // continent again. Never short-circuits the awaitingWorldTime standby shape.
      const latestSnap = STATE.lastSnapshot;
      if (latestSnap && latestSnap.awaitingWorldTime !== true && Number.isSafeInteger(STATE.lastSnapshotFloor)
        && Number(STATE.lastSnapshotFloor) === Number(id)) return latestSnap;
      const row=readWeatherHistory(varsNow()).find(item=>Number(item.msgId)===Number(id));
      if(row?.thinVersion===2){
        const thin=row.snapshot||{};
        const frequency = prefsStore.getTriggerFrequencyConfig?.();
        const replayKey = `${frequency?.weatherFreqMult ?? 1}:${frequency?.weatherMax ?? 2}|${Number(id)}|${thin.seed || ''}|${thin.time?.year ?? ''}-${thin.time?.month ?? ''}-${thin.time?.day ?? ''}-${thin.time?.period ?? ''}`
          + `|${JSON.stringify(getMageBias() || {})}|${String(getEternalOverride())}|${JSON.stringify(loadPoolPolicy(h) || {})}`;
        const perThin = AW_THIN_REPLAY_CACHE.get(thin) || (AW_THIN_REPLAY_CACHE.set(thin, new Map()), AW_THIN_REPLAY_CACHE.get(thin));
        const memo = perThin.get(replayKey);
        if (memo) return memo;
        const liveReplay=computeForMessage(Number(id),{persistSeed:false,historical:true,saved:thin});
        const sameSite=thin.location?.regionId===liveReplay.location.regionId&&thin.location?.subRegionId===liveReplay.location.subRegionId;
        const restoredEnvironment=thin.environment?domainFrozenDto({...liveReplay.environment,...thin.environment,time:thin.environment.time||liveReplay.environment?.time,
          location:sameSite?thin.environment.location||liveReplay.environment?.location:liveReplay.environment.location,axes:thin.environment.axes||liveReplay.environment?.axes,
          ecology:sameSite?thin.environment.ecology||liveReplay.environment?.ecology:liveReplay.environment.ecology,weather:thin.environment.weather||liveReplay.environment?.weather,
          celestial:sameSite?thin.environment.celestial||liveReplay.environment?.celestial:liveReplay.environment.celestial}):liveReplay.environment;
        const localSurprise = thin.localSurprise ?? null;
        const savedBase = thin.currentBase || thin.environment?.weather;
        const base = savedBase ? { ...savedBase, ...(localSurprise ? {localSurpriseName:localSurprise.name,
          localSurpriseTier:localSurprise.tier ?? localSurprise.kind} : {}) } : liveReplay.currentRegion.base;
        const currentRegion = { ...weatherProjectCurrentObservation(liveReplay.currentRegion, base, localSurprise, thin.localCandidate), environment:restoredEnvironment };
        const currentSubRegion = currentRegion.subRegions.find(sub => sub.id === currentRegion.activeSubRegionId) || null;
        const replayDto = domainFrozenDto({...liveReplay,time:thin.time||liveReplay.time,location:sameSite?{...liveReplay.location,...thin.location}:liveReplay.location,environment:restoredEnvironment,
          regions:{...liveReplay.regions,[currentRegion.id]:currentRegion},currentRegion,currentSubRegion,
          celestial:sameSite?thin.celestial||liveReplay.celestial:liveReplay.celestial,hasDisaster:thin.hasDisaster??liveReplay.hasDisaster,localSurprise,seed:thin.seed||liveReplay.seed});
        perThin.set(replayKey, replayDto);
        return replayDto;
      }
      if(row?.snapshot){
        const saved=row.snapshot;
        if (saved.awaitingWorldTime === true || saved.timeProvisional === true || saved.timeSource === 'seed-fallback') return domainFrozenDto({ version: SCRIPT_VERSION, awaitingWorldTime: true, timeProvisional: true,
          timeSource: saved.timeSource || 'seed-fallback', time: null, location: null, environment: null, currentRegion: null,
          currentSubRegion: null, regions: {}, forecastNext: [], upcomingCelestial: [], celestial: null, ephemeris: null, globalPhenomena: [] });
        const old=saved.location;
        if(!old||SUBREGION_BY_ID[old.subRegionId]?.regionId===old.regionId)return domainFrozenDto(saved);
        const live=computeForMessage(Number(id),{persistSeed:false,historical:true,saved});
        return domainFrozenDto({...live,time:saved.time||live.time});
      }
      if (!computeFallback) return null;
      const timing = resolveTurnTiming(Number(id), readStatData(Number(id), { historical: true }));
      if (timing.timeProvisional === true) return domainFrozenDto({ version: SCRIPT_VERSION, awaitingWorldTime: true, timeProvisional: true,
        timeSource: timing.timeSource || 'seed-fallback', time: null, location: null, environment: null, currentRegion: null,
        currentSubRegion: null, regions: {}, forecastNext: [], upcomingCelestial: [], celestial: null, ephemeris: null, globalPhenomena: [] });
      return domainFrozenDto(computeForMessage(Number(id),{persistSeed:false,historical:true}));
    },
    getPrefs: prefsStore.snapshot,
    getTriggerFrequencyConfig: () => domainFrozenDto(prefsStore.getTriggerFrequencyConfig()),
    setTriggerFrequencyConfig: partial => updateFrequency(partial),
    resetTriggerFrequencyConfig: () => updateFrequency(null, true),
    getTriggerFrequencySummary() {
      const config = prefsStore.getTriggerFrequencyConfig();
      const quota = prefsStore.getWakeQuotaConfig();
      const live = STATE.lastSnapshot?.time && !STATE.lastSnapshot?.timeProvisional;
      const plants = live && domains.getEvaluatedState('material')?.plantPoolSummary;
      return domainFrozenDto({ config, caps: getStorageSchema('frequency').caps, quota,
        passiveCooldownTurns: vglEffectiveCooldown(quota, config),
        lastEvaluation: live ? {
          monsterGatePct: STATE.creature?.poolSummary?.poolGatePct ?? null,
          monsterCooldown: Boolean(STATE.creature?.cooldownActive),
          plantChance: plants?.randomPoolCount ? plants.wildAppearChance : 0,
          phenologyChance: prefsStore.get('pureChassisMode') || pools.getPoolPolicy('phenology')?.enabled === false
            ? 0 : Object.values(STATE.phenology?.probabilities || {}).reduce((sum, p) => sum + p, 0)
        } : null });
    },
    getLastTurnDebugReport,
    getWakeQuotaConfig: () => domainFrozenDto(prefsStore.getWakeQuotaConfig()),
    setWakeQuotaConfig: async (patch, opts = {}) => domainFrozenDto(await prefsStore.setWakeQuotaConfig(patch, opts)),
    resetWakeQuotaConfig: async (opts = {}) => domainFrozenDto(await prefsStore.resetWakeQuotaConfig(opts)),
    async patchPrefs(partial) {
      prefsStore.patch(partial);
      if (Object.keys(partial).every(key => ['debugInjectionLog', 'disclosureCardsEnabled', 'disclosureCardsMax'].includes(key))) {
        if (Object.keys(partial).some(key => key !== 'debugInjectionLog')) STATE.textFloatCtrl?.refresh();
        return prefsStore.snapshot();
      }
      STATE.creature.enabled = prefsStore.get('modCreature');
      STATE.textFloatCtrl?.refresh();
      STATE.memoBookCtrl?.refresh();
      if (partial && (Object.prototype.hasOwnProperty.call(partial, 'commissionEnabled') || Object.prototype.hasOwnProperty.call(partial, 'commissionMax') || Object.prototype.hasOwnProperty.call(partial, 'commissionTrades'))) {
        publishApi(['prefs', 'commission', 'codex']);
      }
      if (partial && Object.prototype.hasOwnProperty.call(partial, 'occultSystemEnabled')) {
        await syncOccultWorldbooks(h, prefsStore.get('occultSystemEnabled') === true);
      }
      await resync();
      return prefsStore.snapshot();
    }
  };
  return { operations, memoApi, store };
}

module.exports = { createTurnRuntimeActions };
