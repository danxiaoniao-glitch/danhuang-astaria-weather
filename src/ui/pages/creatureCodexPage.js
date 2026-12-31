const { esc, formatEncounterPercent } = require('../host/domUtils');
const {
  closeAwImageLightbox, renderCodexIllustrationHtml, readPureChassisGuard,
  isCodexCueActive, toggleCodexCue, askCodexInStory, resetCodexManualEntry,
  openCodexConfirmDialog, dismissCodexConfirmDialog, renderEntryMaskDualActionsHtml
} = require('../host/overlayManager');
const {
  sortCodexDirectoryEntries, resolveCodexDomainSortMode, setCodexDomainSortMode,
  codexSearchEntryAliases, codexSearchBuildGeoTokens, codexSearchEvaluate,
  codexResolveCurrentRegionInfo, matchesCurrentRegion
} = require('../units/directorySortUnit');
const {
  creatureResourceEnsureBags, creatureResourceEntryId, creatureResourceRecordState, creatureResourcePeekState,
  creatureResourceReadOccultEnabledFlag, creatureResourceBuildSearchTiers,
  creatureResourceExtractPlantLifeLevels, creatureResourceCollectPlants, creatureResourceBuildSortMeta,
  creatureResourceBuildDirectoryItem, creatureResourceRenderDetail, creatureResourceBindDetailActions
} = require('../units/creatureResourceUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSegmentedPolicyHtml, bindSegmentedPolicyEvents } = require('../units/filterToolbarUnit');
const {
  formatCreatureSections, formatCodexEntryIdentity, resolveCodexEntryPresentation,
  awLoreCachedDomainState, awLoreCachedDomainCodex, awLoreCachedEvaluatedState,
  awLoreCachedPoolPolicy, renderCodexDetailCard, bindCodexDetailActions
} = require('../units/loreArticleUnit');
const {
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');
const {
  ensureCanonicalPageState,
  clearPagePeek,
  peekPageEntryFull,
  setPageEntryImagePeek,
  togglePageEntryTitlePeek,
  togglePageEntryFragmentPeek,
  resolveEntryPeekView,
  bindDeclarativePageRender
} = require('../registry/codexPageRegistry');
const { CREATURE_RARITIES, CREATURE_RARITY_ALIASES } = require('../../catalog/creatureEcologyCatalog');
function creatureCodexNormalizeRarity(value, api) {
  const fn = api?.authoring?.normalizeCreatureRarity;
  if (typeof fn === 'function' && typeof value === 'string') return fn(value) || value;
  const label = String(value || '').trim();
  return CREATURE_RARITIES.includes(label) ? label : (CREATURE_RARITY_ALIASES[label] || value);
}
function createCreatureCodexPage(ctx) {
  const baseCtx = ctx || {};
  function creatureMonsterPresentation(entry, api) {
    return resolveCodexEntryPresentation(api, 'creature', entry, 'monster');
  }
  function creatureMonsterPoolSource(entry, api, presentation) {
    const pres = presentation || creatureMonsterPresentation(entry, api);
    if (pres && pres.poolSource) return pres.poolSource;
    const admission = (pres && pres.admission) || entry.admission || null;
    return creatureMonsterCodexOnly(admission) ? 'codex_only' : admission?.channel === 'companion' ? 'companion' : 'wild';
  }
  function creatureMonsterCodexOnly(admission) {
    return Boolean(admission && (admission.poolEligible === false || admission.channel === 'codex_only'));
  }
  function creatureMonsterCompanionRow(entry, state, admission) {
    if (!admission || admission.channel !== 'companion' || !Array.isArray(state?.companion?.rows)) return null;
    return state.companion.rows.find(row => row && [entry.codexId, entry.w3Id, entry.id, entry.name].includes(row.ref)) || null;
  }
  function creatureMonsterProbability(entry, row, state, api, presentation) {
    const pres = presentation || creatureMonsterPresentation(entry, api);
    if (pres && pres.poolSource && Object.prototype.hasOwnProperty.call(pres, 'probFrac')) {
      return pres.probFrac === null ? null : (Number.isFinite(Number(pres.probFrac)) ? Number(pres.probFrac) : 0);
    }
    const admission = (pres && pres.admission) || entry.admission || null;
    if (creatureMonsterCodexOnly(admission)) return null;
    if (admission && admission.channel === 'companion') {
      const companion = creatureMonsterCompanionRow(entry, state, admission);
      if (!companion || companion.radarProbabilityKnown === false) return null;
      return Number.isFinite(Number(companion.probability)) ? Number(companion.probability) : 0;
    }
    if (!row) return state && Array.isArray(state.rows) && state.rows.length > 0 ? 0 : null;
    if (Object.prototype.hasOwnProperty.call(row, 'radarProbability')) {
      return row.radarProbability === null ? null : (Number.isFinite(Number(row.radarProbability)) ? Number(row.radarProbability) : 0);
    }
    return Number.isFinite(Number(row.probability)) ? Number(row.probability) : null;
  }
  function creatureMonsterZeroReasonShort(presentation, row) {
    const raw = String((presentation && presentation.radarProbabilityReason) || (row && (row.radarProbabilityReason || row.poolBlock)) || '').trim();
    if (!raw) return '';
    if (/场景冷却/.test(raw)) return '冷却中';
    if (/近观优先/.test(raw)) return '近观优先';
    if (/频率或名额为零/.test(raw)) return '池已关闭';
    if (/必现候选/.test(raw)) return '必现占槽';
    if (/场景待确认/.test(raw)) return '场景待确认';
    if (/手动屏蔽|已暂退|暂退/.test(raw)) return '已暂退';
    return '';
  }
  const CREATURE_COMPANION_REASON_CN = {
    muted: '手动屏蔽',
    sanctuary: '结界庇护暂不显现',
    geography: '当前地理未覆盖',
    region: '当前大区未覆盖',
    subRegion: '当前子区未覆盖',
    sub_region: '当前子区未覆盖',
    site: '当前地点未命中',
    place: '当前地点未命中',
    city: '当前城市未命中',
    terrain: '地貌条件未满足',
    biome: '地貌条件未满足',
    season: '时令月份未命中',
    month: '时令月份未命中',
    period: '昼夜时段未命中',
    time: '昼夜时段未命中',
    weather: '缺乏牵引天象',
    phenology: '缺乏牵引现象',
    impact: '缺乏牵引天象或现象',
    cooldown: '伴生冷却休眠中',
    quota: '当轮伴生配额已满',
    cap: '当轮伴生配额已满',
    pool_disabled: '生物生态暂未开启',
    disabled: '生物生态暂未开启',
    codex_only: '仅图鉴收录（不随机刷新）',
    not_in_random_pool: '不进入随机池'
  };
  function creatureMonsterGeoText(presentation) {
    const geo = presentation && presentation.authoredGeo;
    if (!geo) return '';
    const pick = key => Array.isArray(geo[key])
      ? geo[key]
        .map(value => String(value || '').trim())
        .map(v => (/^(?:all|any|every|\*)$/i.test(v) ? '全大陆' : (/^[A-Za-z0-9_:-]+$/.test(v) ? '' : v)))
        .filter(Boolean)
      : [];
    return [...new Set([...pick('places'), ...pick('subRegions'), ...pick('regions'), ...pick('macroScopes')])].slice(0, 6).join('、');
  }
  function creatureMonsterCompanionStatus(presentation, legacyCompanion = null) {
    if (!presentation || presentation.poolSource !== 'companion') {
      if (!legacyCompanion) return '';
      return legacyCompanion.eligible === true ? '伴生轨门控通过' : '伴生轨门控未通过';
    }
    const rawReason = String(presentation.companionReason || '').trim();
    if (rawReason === 'not_evaluated' || presentation.activeHere == null) return '待演算 · 暂无本区伴生评估';
    if (/^(?:eligible|active|matched|pass|passed|ok)$/i.test(rawReason)) return '伴生轨门控通过';
    if (rawReason) {
      const cnReason = CREATURE_COMPANION_REASON_CN[rawReason]
        || CREATURE_COMPANION_REASON_CN[rawReason.toLowerCase()]
        || (/^[A-Za-z0-9_:-]+$/.test(rawReason) ? '当前条件暂未满足' : rawReason);
      return `伴生轨暂缓：${cnReason}`;
    }
    return presentation.activeHere === true ? '伴生轨门控通过' : '伴生轨门控未通过';
  }
  function creaturePoolExplanation(enabled, pool, hasEntries, activeSubkind, plantResourcesCount, plantEntriesCount, guaranteedPlantCount = 0, plantPoolSummary = null) {
    if (activeSubkind === 'plant') {
      if (!plantEntriesCount) return '未检测到《世界植物拓展》 · 随机池数量: 0';
      const randomCount = Number(plantPoolSummary?.randomPoolCount) || 0;
      const wildChance = Number(plantPoolSummary?.wildAppearChance) || 0;
      const eligibleCount = Number(plantPoolSummary?.eligibleCount ?? plantResourcesCount) || 0;
      const guaranteedCount = Number(plantPoolSummary?.guaranteedCount ?? guaranteedPlantCount) || 0;
      return `本区概率 ${formatEncounterPercent(wildChance)} · 随机池植物: ${randomCount} · 本区适配植物: ${eligibleCount} · 伴生必现: ${guaranteedCount}`;
    }
    if (hasEntries === false && !plantEntriesCount) return '未检测到《魔物世界书》 · 随机池数量: 0';
    if (!enabled) return '生物生态暂未开启 · 随机池数量: 0';
    if (!pool) return '遭遇总概率待演算';
    const { poolGateMode, poolGatePct, passCount } = pool;
    const plantSuffix = activeSubkind === 'all' && plantEntriesCount > 0 ? ` · 本区适配植物: ${plantResourcesCount}` : '';
    if (poolGateMode === 'sanctuary') return `遭遇总概率 0% · 结界庇护（魔物不刷新）${plantSuffix}`;
    return `遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}${passCount ? '（以下按概率抽取）' : ''}${plantSuffix}`;
  }
  function formatCreatureRadar(row, open, theme, presentation) {
    const geoText = creatureMonsterGeoText(presentation);
    const radar = presentation && presentation.radarView && typeof presentation.radarView === 'object'
      ? presentation.radarView
      : null;
    const axesSource = (radar && radar.axes) || (row && row.axes) || {};
    const neutralGates = [
      { id: 'geography', label: '地理', ok: null, detail: '本轮尚未取得地理评估' },
      { id: 'site', label: '站点／生境', ok: null, detail: '本轮尚未取得站点与生境评估' },
      { id: 'size', label: '体型空间', ok: null, detail: '本轮尚未取得体型空间评估' },
      { id: 'period', label: '时段休眠', ok: null, detail: '本轮尚未取得时段休眠评估' }
    ];
    const gates = radar && Array.isArray(radar.gates)
      ? radar.gates
      : (row && Array.isArray(row.gates) && row.gates.length ? row.gates : neutralGates);
    const hasDtoProbability = presentation && (presentation.radarView || presentation.poolSource) && Object.prototype.hasOwnProperty.call(presentation, 'probFrac');
    const rawProbability = hasDtoProbability ? presentation.probFrac : (row && (row.radarProbability ?? row.probability));
    const probability = rawProbability === null || rawProbability === undefined ? null : Number(rawProbability);
    const probPct = Number.isFinite(probability) ? formatEncounterPercent(probability) : '—';
    const radarZeroShort = probability === 0 ? creatureMonsterZeroReasonShort(presentation, row) : '';
    let formula = radar && radar.formula;
    if (!formula) {
      if (presentation && presentation.poolSource === 'codex_only') formula = 'P = —（仅图鉴，不随机刷新）';
      else if (!Number.isFinite(probability)) formula = 'P = —（本轮未评估概率）';
      else if (row && Number(row.weight) > 0 && Number(row.totalWeight) > 0) {
        formula = `P = ${probPct}（遭遇总概率 ${row.poolGatePct}% · 随机池数量: ${row.passCount}）`;
      } else {
        const blocked = row && row.poolBlock;
        formula = `P = ${probPct}（${blocked || '遭遇轨'}）`;
      }
    }
    const fallbackTips = row && Array.isArray(row.tips) ? row.tips : [];
    const tips = radar && Array.isArray(radar.tips)
      ? radar.tips
      : (geoText ? [`记载分布：${geoText}。`, ...fallbackTips] : fallbackTips);
    const regionName = (radar && radar.regionName) || geoText || (row && row.environment && row.environment.regionName) || '当前区域';
    const buildDim = (key, label) => {
      const axis = axesSource[key] || {};
      const current = axis.current !== null && axis.current !== undefined && Number.isFinite(Number(axis.current)) ? Number(axis.current) : null;
      const min = axis.min !== null && axis.min !== undefined && Number.isFinite(Number(axis.min)) ? Number(axis.min) : null;
      const max = axis.max !== null && axis.max !== undefined && Number.isFinite(Number(axis.max)) ? Number(axis.max) : null;
      const ok = axis.ok === true ? true : axis.ok === false ? false : null;
      const hasRange = min !== null && max !== null;
      const status = hasRange
        ? `${min}–${max} ${ok === null ? '待定' : ok ? '✓' : '△'}`
        : `不限 ${ok === null ? '待定' : ok ? '✓' : '△'}`;
      return {
        label,
        current: current === null ? 50 : current,
        plotValue: current === null ? 50 : current,
        displayValue: current === null ? '—' : current,
        min,
        max,
        reference: hasRange ? (min + max) / 2 : 50,
        ok,
        status
      };
    };
    return renderNDimViewHtml({
      renderer: 'polygon-radar',
      theme: theme || 'journal',
      panelAttrs: 'data-aw-creature-radar-panel="1"',
      toggle: {
        attr: 'data-aw-creature-radar-toggle="1"',
        expanded: Boolean(open),
        labelHtml: `<b>◎ 生物雷达</b> · ${esc(geoText || regionName)} · 本项 ${esc(probPct)}${radarZeroShort ? `（${esc(radarZeroShort)}）` : ''}`,
        hintText: open ? '收起雷达 ▾' : '展开三维演算 ▸'
      },
      dimensions: [
        buildDim('safety', '环境安全'),
        buildDim('mana', '魔力浓度'),
        buildDim('intensity', '气候烈度')
      ],
      vertexOrder: [0, 2, 1],
      rowOrder: [0, 1, 2],
      labelCoords: [
        { x: 62, y: 13, anchor: 'middle' },
        { x: 123, y: 96, anchor: 'end' },
        { x: 1, y: 96, anchor: 'start' }
      ],
      gates,
      colorGates: true,
      formula,
      tipsTitle: '如何提高遇见概率',
      tips
    });
  }
  function clearCreaturePeek(UI, pageState) {
    if (pageState) clearPagePeek(pageState);
    const regState = baseCtx.pageRegistry?.getPageState?.('creature');
    if (regState && regState !== pageState) clearPagePeek(regState);
    if (!UI) return;
    if (UI.creatureCodex) {
      UI.creatureCodex.peekEntry = '';
      UI.creatureCodex.peekImageId = '';
      if (UI.creatureCodex.peekFields && typeof UI.creatureCodex.peekFields.clear === 'function') {
        UI.creatureCodex.peekFields.clear();
      }
    }
  }
  function revalidateCreatureCodexLightbox(UI, state, close = false, rawPageState) {
    const view = UI && UI.creatureCodex;
    const image = view && view.lightbox;
    if (!image) return;
    const pageState = rawPageState || baseCtx.pageRegistry?.getPageState?.('creature') || null;
    const peekView = resolveEntryPeekView(pageState, image.id, false, false);
    const unlockedCard = state?.unlocked?.[image.id];
    const explicitMaskMap = state?.imageUnmasked || null;
    const explicitUnmasked = explicitMaskMap && Object.prototype.hasOwnProperty.call(explicitMaskMap, image.id)
      ? explicitMaskMap[image.id]
      : (unlockedCard && typeof unlockedCard === 'object' && Object.prototype.hasOwnProperty.call(unlockedCard, 'imageUnmasked')
        ? unlockedCard.imageUnmasked
        : undefined);
    const lights = state?.fragmentLights?.[image.id] || {};
    const monsterBaseVisual = Boolean(unlockedCard) && (explicitUnmasked !== false || Boolean(lights?.manual?.appearance || lights?.encounter?.appearance));
    const isUnlockedMonster = view._selectedKind !== 'plant' && Boolean(
      monsterBaseVisual
      || view.browseAll
      || Boolean(peekView.target && pageState?.peek?.image)
    );
    const livePlantCodex = view._selectedKind === 'plant'
      ? (awLoreCachedDomainCodex(baseCtx.opts?.api, 'plant', null) || awLoreCachedDomainCodex(baseCtx.opts?.api, 'material', null) || {})
      : null;
    const canKeepUnlockedPlant = view._selectedKind === 'plant' && Boolean(
      livePlantCodex?.imageUnmasked?.[image.id]
      || UI?.plantManualUnlocked?.[image.id]
      || view.browseAll
      || peekView.image
    );
    const canKeep = !close
      && (state?.chatRevision || 0) === image.chatRevision
      && Boolean(isUnlockedMonster || canKeepUnlockedPlant);
    if (!canKeep) {
      const lightboxDoc = image.element?.ownerDocument || UI?.codexModal?.ownerDocument || UI?.hostDoc || UI?.doc;
      if (lightboxDoc) {
        closeAwImageLightbox(lightboxDoc);
      } else if (image.element && image.element.getAttribute && image.element.getAttribute('data-aw-creature-lightbox') === image.id) {
        image.element.style.display = 'none';
        image.element.innerHTML = '';
        image.element.removeAttribute?.('data-aw-creature-lightbox');
      }
      view.lightbox = null;
    }
  }
  function collectCreatureUnifiedPool(c, state) {
    const monsters = (state.entries || []).filter(entry => entry && (entry.subdomain === 'monster' || (!entry.subdomain && !entry.subkind && entry.codexId)));
    const plantPool = creatureResourceCollectPlants(c, state);
    return {
      monsters,
      ...plantPool,
      monsterCount: monsters.length,
      totalCount: monsters.length + plantPool.plantCount
    };
  }

  function resolveContext(liveCtx, rawPageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    if (!UI.creatureCodex) {
      UI.creatureCodex = {
        subkind: 'all', category: 'all', level: 'all', status: 'all', rarity: 'all',
        search: '', selected: '', browseAll: false, radarOpen: false,
        chatRevision: 0, lightbox: null, pending: false
      };
    }
    const pageState = creatureResourceEnsureBags(UI, rawPageState, 'plant');
    const view = UI.creatureCodex;
    if (pageState._lastSyncedSearch !== undefined && pageState.search !== pageState._lastSyncedSearch) {
      view.search = String(pageState.search || '');
    } else if (view.search !== undefined && String(view.search || '') !== String(pageState.search || '')) {
      pageState.search = String(view.search || '');
    }
    pageState._lastSyncedSearch = String(pageState.search || '');

    const opts = c.opts || {};
    const api = opts.api;
    const normalizeRarity = value => creatureCodexNormalizeRarity(value, api);
    const readCreatureState = () => awLoreCachedDomainState(api, 'creature',
      (typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null)) || {};
    const state = (extraOpts && extraOpts.creatureState && Object.keys(extraOpts.creatureState).length)
      ? extraOpts.creatureState
      : readCreatureState();
    const domainChanged = Boolean(extraOpts && extraOpts.domainChanged);
    const triggerRender = (force = true) => {
      if (typeof c.savePrefs === 'function') c.savePrefs();
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
      else if (typeof c.requestRender === 'function') c.requestRender(force);
    };
    const sortMode = resolveCodexDomainSortMode(UI, 'creature', pageState);
    const monsterEnabled = typeof api?.pool?.isDomainEnabled === 'function'
      ? api.pool.isDomainEnabled('creature') !== false
      : Boolean(state.enabled !== false);
    const plantEnabled = typeof api?.pool?.isDomainEnabled === 'function'
      ? api.pool.isDomainEnabled('plant') !== false
      : true;
    let activeSubkind = (view.subkind === 'monster' || view.subkind === 'plant') ? view.subkind : 'all';
    if (!monsterEnabled && plantEnabled) activeSubkind = 'plant';
    else if (monsterEnabled && !plantEnabled) activeSubkind = 'monster';
    view.subkind = activeSubkind;
    const poolData = collectCreatureUnifiedPool(c, state);
    const { monsters, plants, plantResourceRows, plantResourceMap, monsterCount, plantCount, totalCount } = poolData;
    const unlocked = state.unlocked || {};
    const materialCodex = awLoreCachedDomainCodex(api, 'material', null) || {};
    const plantCodex = awLoreCachedDomainCodex(api, 'plant', null) || {};
    const materialUnlocked = materialCodex.unlocked || {};
    const materialLights = materialCodex.fragmentLights || {};
    const materialSeenSet = new Set([
      ...(Array.isArray(materialCodex.seen) ? materialCodex.seen : []),
      ...(Array.isArray(plantCodex.seen) ? plantCodex.seen : []),
      ...Object.keys(plantCodex.unlocked || {})
    ]);
    const modes = state.poolModes || {};
    const mutedIds = new Set(state.mutedIds || []);
    const lights = state.fragmentLights || {};
    const pureChassis = readPureChassisGuard(opts);
    const occultEnabled = creatureResourceReadOccultEnabledFlag(api, opts);
    const chatRevision = state.chatRevision || 0;
    if (view.chatRevision !== chatRevision) {
      view.chatRevision = chatRevision;
      clearCreaturePeek(UI, pageState);
      dismissCodexConfirmDialog(UI);
    }
    const plantUnlocked = Object.assign({}, unlocked, materialUnlocked, plantCodex.unlocked || {});
    const plantLights = Object.assign({}, lights, materialLights, plantCodex.fragmentLights || {});
    const plantManualBackend = Object.assign({}, state.manualUnlocked || {}, materialCodex.manualUnlocked || {}, plantCodex.manualUnlocked || {});
    const plantRecord = entry => creatureResourceRecordState(entry, {
      seen: materialSeenSet,
      unlocked: plantUnlocked,
      lights: plantLights,
      codexManualUnlocked: plantManualBackend,
      manualUnlocked: UI.plantManualUnlocked,
      manualLights: UI.plantManualLights,
      revokedManual: UI.plantRevokedManual
    });
    const isPlantKnown = entry => Boolean(entry && plantRecord(entry).known);
    const dispatchJournal = api?.codex?.dispatchJournalAction;
    const canReset = Boolean(dispatchJournal || typeof opts.resetCreatureFragments === 'function' || plantCount > 0);
    const canBatchFeed = Boolean((dispatchJournal || typeof opts.batchFeedCreatures === 'function') && activeSubkind !== 'plant');
    const updateFragments = async (action, focusSelector) => {
      if (view.pending || UI.codexConfirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
      view.pending = true;
      try {
        const res = action();
        if (res && typeof res.then === 'function') await res;
        triggerRender(true);
        if (UI.codexOpen && UI.codexDomain === 'creature' && focusSelector && view.chatRevision === chatRevision) {
          UI.codexModal?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
        }
      } finally {
        view.pending = false;
      }
    };
    const rows = new Map((state.rows || []).filter(r => r && r.entry).map(row => [row.entry.codexId, row]));
    const baseMonsterCategories = ['自然', '元素', '亚龙', '不死', '异种', '魔造', '传说级', '事件总纲'];
    const plantCategories = [...new Set(plants.map(p => formatCodexEntryIdentity(p, 'plant', false).macroCategory).filter(Boolean))];
    const categories = activeSubkind === 'plant'
      ? plantCategories
      : (activeSubkind === 'monster'
        ? baseMonsterCategories
        : [...new Set([...baseMonsterCategories, ...plantCategories])]);
    if (view.category && view.category !== 'all' && !categories.includes(view.category)) {
      view.category = 'all';
    }
    const hiddenMonster = entry => !unlocked[entry.codexId] && !view.browseAll;
    const monsterPickKeys = new Map(monsters.map((entry, index) => [entry, unlocked[entry.codexId] ? entry.codexId : `unknown-${index}`]));
    const collectedMonsters = monsters.filter(entry => Boolean(unlocked[entry.codexId])).length;
    const collectedPlants = plants.filter(entry => isPlantKnown(entry)).length;
    const headerCollected = activeSubkind === 'plant'
      ? collectedPlants
      : (activeSubkind === 'monster' ? collectedMonsters : (collectedMonsters + collectedPlants));
    const headerTotal = activeSubkind === 'plant'
      ? plantCount
      : (activeSubkind === 'monster' ? monsterCount : totalCount);
    const curRarityFilter = view.rarity || 'all';
    const rawSearch = String(view.search || '');
    const hasSearch = Boolean(rawSearch.trim());
    const hereOnly = Boolean(UI.codexHereOnly);
    const regionInfo = codexResolveCurrentRegionInfo(UI, api, opts);
    const matchEntryHere = entry => regionInfo.hasRegion && matchesCurrentRegion(entry, regionInfo.regionId, { api });
    const hereMonsterCount = hereOnly ? monsters.filter(matchEntryHere).length : monsterCount;
    const herePlantCount = hereOnly ? plants.filter(matchEntryHere).length : plantCount;
    const hereTotalCount = hereMonsterCount + herePlantCount;
    const creatureCodexState = awLoreCachedDomainCodex(api, 'creature', null) || {};
    const monsterExplicitMaskMap = creatureCodexState.imageUnmasked || state.imageUnmasked || null;
    let unifiedCandidates = [];
    if (activeSubkind === 'all' || activeSubkind === 'monster') {
      for (const entry of monsters) {
        if (hereOnly && !matchEntryHere(entry)) continue;
        const unlockedCard = unlocked[entry.codexId];
        const explicitUnmasked = monsterExplicitMaskMap && Object.prototype.hasOwnProperty.call(monsterExplicitMaskMap, entry.codexId)
          ? monsterExplicitMaskMap[entry.codexId]
          : (unlockedCard && typeof unlockedCard === 'object' && Object.prototype.hasOwnProperty.call(unlockedCard, 'imageUnmasked')
            ? unlockedCard.imageUnmasked
            : undefined);
        const light = lights[entry.codexId] || {};
        const litKeys = new Set([
          ...Object.keys(light.manual || {}),
          ...Object.keys(light.encounter || {})
        ]);
        const hasMonsterGateOpen = Boolean(unlockedCard) && (explicitUnmasked !== false || litKeys.size > 0);
        const peekView = resolveEntryPeekView(pageState, entry.codexId, hasMonsterGateOpen, Boolean(view.browseAll));
        const nameRevealed = Boolean(view.browseAll || Boolean(unlockedCard) || peekView.isRevealed);
        const geoRevealed = Boolean(view.browseAll || hasMonsterGateOpen || peekView.full || peekView.fields.has('habitat'));
        const idInfo = formatCodexEntryIdentity(entry, 'creature', nameRevealed);
        const entryCat = entry.category || idInfo.macroCategory;
        if (view.category !== 'all' && entryCat !== view.category && idInfo.macroCategory !== view.category) continue;
        if (view.level !== 'all' && !(entry.lifeLevels || []).includes(Number(view.level))) continue;
        if (view.status !== 'all' && Boolean(unlockedCard) !== (view.status === 'unlocked')) continue;
        if (curRarityFilter !== 'all') {
          const entryRarity = normalizeRarity(entry.rarityLabel) || entry.rarityLabel || '';
          if (entryRarity !== curRarityFilter) continue;
        }
        let searchTier = 0;
        let searchRank = 0;
        if (hasSearch) {
          const presentation = creatureMonsterPresentation(entry, api);
          const isFragOpen = key => Boolean(
            view.browseAll
            || peekView.full
            || peekView.fields.has(key)
            || (Boolean(unlockedCard) && litKeys.has(key))
          );
          const visibleFragments = (entry.fragments || []).filter(f =>
            f && isFragOpen(f.key) && (occultEnabled || f.key !== 'occultProperty')
          );
          const habitatFrags = visibleFragments.filter(f =>
            f.key === 'habitat' || /(?:栖息|生境|分布|出没|区域)/.test(String(f.label || f.name || ''))
          );
          const noteOpen = Boolean(view.browseAll || peekView.full || peekView.fields.has('travelerNote') || hasMonsterGateOpen);
          const noteTexts = noteOpen
            ? [
              entry.travelerNote || '',
              ...(entry.fields ? Object.entries(entry.fields).filter(([k]) => /(?:手记|背后的故事|传闻|目击记)$/.test(k)).map(([, v]) => v || '') : [])
            ]
            : [];
          const match = codexSearchEvaluate(rawSearch, {
            primaryNames: nameRevealed ? [entry.name] : [],
            aliases: nameRevealed ? codexSearchEntryAliases(entry) : [],
            titles: nameRevealed
              ? [idInfo.fullClassification, idInfo.macroCategory, entryCat]
              : [idInfo.macroCategory, idInfo.displayTitle],
            geo: geoRevealed
              ? codexSearchBuildGeoTokens(entry, presentation, api, {
                extraGeoTexts: habitatFrags.map(f => f.text || '')
              })
              : [],
            extra: [
              ...visibleFragments.map(item => `${item.label || ''} ${item.name || ''} ${item.text || ''}`),
              ...noteTexts,
              ...(occultEnabled && isFragOpen('occultProperty')
                ? [(presentation && presentation.occultProperty) || entry.occultProperty || '']
                : [])
            ]
          });
          if (!match.matched) continue;
          searchTier = match.tier;
          searchRank = match.rank;
        }
        unifiedCandidates.push({
          kind: 'monster',
          entry,
          itemId: entry.codexId,
          pickKey: monsterPickKeys.get(entry),
          known: Boolean(unlockedCard),
          searchTier,
          searchRank
        });
      }
    }
    if (activeSubkind === 'all' || activeSubkind === 'plant') {
      for (const entry of plants) {
        if (hereOnly && !matchEntryHere(entry)) continue;
        const pid = String(entry.id || entry.codexId || entry.name || '');
        const record = plantRecord(entry);
        const known = Boolean(record.known);
        const idInfo = formatCodexEntryIdentity(entry, 'plant', known || view.browseAll);
        if (view.category !== 'all' && idInfo.macroCategory !== view.category) continue;
        if (view.level !== 'all') {
          const levels = creatureResourceExtractPlantLifeLevels(entry);
          if (!levels.includes(Number(view.level))) continue;
        }
        if (view.status !== 'all' && known !== (view.status === 'unlocked')) continue;
        if (curRarityFilter !== 'all' && activeSubkind !== 'plant') {
          const entryRarity = normalizeRarity(entry.rarityLabel) || entry.rarityLabel || '';
          if (entryRarity !== curRarityFilter) continue;
        }
        let searchTier = 0;
        let searchRank = 0;
        if (hasSearch) {
          const presentation = resolveCodexEntryPresentation(api, 'creature', entry, 'plant');
          const tiers = creatureResourceBuildSearchTiers(entry, {
            kind: 'plant',
            api,
            UI,
            pageState,
            entryId: pid,
            known,
            natural: record.natural,
            manual: record.manual,
            browseAll: Boolean(view.browseAll),
            occultEnabled,
            presentation
          });
          const match = codexSearchEvaluate(rawSearch, tiers);
          if (!match.matched) continue;
          searchTier = match.tier;
          searchRank = match.rank;
        }
        unifiedCandidates.push({
          kind: 'plant',
          entry,
          itemId: pid,
          pickKey: pid,
          known,
          searchTier,
          searchRank
        });
      }
    }

    unifiedCandidates = sortCodexDirectoryEntries(unifiedCandidates, {
      mode: sortMode,
      extractMeta: (candidate, catalogIndex) => {
        const entry = candidate.entry;
        if (candidate.kind === 'monster') {
          const row = rows.get(entry.codexId);
          const presentation = creatureMonsterPresentation(entry, api);
          const admission = (presentation && presentation.admission) || entry.admission || null;
          const poolSource = creatureMonsterPoolSource(entry, api, presentation);
          const codexOnly = poolSource === 'codex_only' || creatureMonsterCodexOnly(admission);
          const companion = poolSource === 'companion';
          const rawProbFrac = creatureMonsterProbability(entry, row, state, api, presentation);
          const probFrac = Number.isFinite(rawProbFrac) ? rawProbFrac : 0;
          const activeHere = presentation && presentation.poolSource && typeof presentation.activeHere === 'boolean' ? presentation.activeHere : Boolean(companion
            ? creatureMonsterCompanionRow(entry, state, admission)?.eligible
            : row && (row.eligibleHere || row.weight > 0));
          const peekView = resolveEntryPeekView(pageState, entry.codexId, candidate.known, view.browseAll);
          const revealed = peekView.isRevealed;
          return {
            pinTop: false,
            codexOnly,
            inHerePool: !codexOnly && (probFrac > 0 || activeHere),
            probFrac,
            isRevealed: revealed,
            isCollected: candidate.known,
            publicTitle: revealed ? String(entry.name || entry.codexId || '') : '',
            macroCategory: formatCodexEntryIdentity(entry, 'creature', false).macroCategory,
            subkindRank: 0,
            searchTier: candidate.searchTier || 0,
            searchRank: candidate.searchRank || 0,
            catalogIndex
          };
        }
        const pid = creatureResourceEntryId(entry);
        const resRow = plantResourceMap.get(entry.name) || plantResourceMap.get(pid);
        const peekView = resolveEntryPeekView(pageState, pid, candidate.known, view.browseAll);
        return creatureResourceBuildSortMeta(entry, {
          api,
          domainHint: 'plant',
          known: candidate.known,
          browseAll: view.browseAll,
          peeked: !candidate.known && peekView.target && (peekView.full || peekView.title),
          resource: resRow,
          presentation: resolveCodexEntryPresentation(api, 'creature', entry, 'plant'),
          subkindRank: 1,
          searchTier: candidate.searchTier || 0,
          searchRank: candidate.searchRank || 0
        }, catalogIndex);
      }
    });

    const filteredMonsters = unifiedCandidates.filter(cItem => cItem.kind === 'monster').map(cItem => cItem.entry);
    const wantedSel = view.selected || pageState.selectedId || '';
    const selectedWrapper = unifiedCandidates.find(cItem =>
      cItem.itemId === wantedSel
      || cItem.pickKey === wantedSel
      || cItem.entry.name === wantedSel
      || cItem.entry.codexId === wantedSel
      || cItem.entry.id === wantedSel
    ) || unifiedCandidates[0] || null;
    const selected = selectedWrapper ? selectedWrapper.entry : null;
    const selectedKind = selectedWrapper ? selectedWrapper.kind : (activeSubkind === 'plant' ? 'plant' : 'monster');
    const selectedId = selectedWrapper ? selectedWrapper.itemId : '';
    view._selectedKind = selectedKind;
    view.selected = selectedId;
    pageState.selectedId = selectedId;
    pageState.search = view.search || '';
    if (pageState.peek.entryId && pageState.peek.entryId !== selectedId) {
      clearPagePeek(pageState);
    }

    const setupKey = JSON.stringify([
      activeSubkind, monsterEnabled, plantEnabled, view.category, view.level, view.status, curRarityFilter, view.rarityOpen, Boolean(view.batchOpen),
      state.enabled, headerCollected, headerTotal, monsterCount, plantCount, hereMonsterCount, herePlantCount, view.browseAll, hereOnly, regionInfo.regionId,
      pureChassis, chatRevision, Boolean(filteredMonsters.length), sortMode
    ]);

    return {
      c, UI, pageState, opts, api, readCreatureState, state, domainChanged, triggerRender, view, sortMode,
      activeSubkind, monsterEnabled, plantEnabled, poolData, monsters, plants, plantResourceRows, plantResourceMap, monsterCount, plantCount, totalCount,
      hereOnly, regionInfo, hereMonsterCount, herePlantCount, hereTotalCount,
      unlocked, modes, mutedIds, lights, pureChassis, occultEnabled, chatRevision, plantRecord, isPlantKnown,
      dispatchJournal, canReset, canBatchFeed, updateFragments, rows, categories, hiddenMonster,
      headerCollected, headerTotal, curRarityFilter, unifiedCandidates, filteredMonsters,
      selectedWrapper, selected, selectedKind, selectedId, setupKey
    };
  }

  function buildCreatureDirectoryItems(d) {
    const { UI, pageState, api, state, view, rows, plantResourceMap, hiddenMonster, unifiedCandidates, selectedWrapper } = d;
    const tierLabel = entry => {
      const { min, max } = entry.lifeLevel || {};
      return min == null ? '层级未标注' : min === max ? `第${min}层级` : `第${min}–${max}层级`;
    };
    return unifiedCandidates.map(cItem => {
      const entry = cItem.entry;
      if (cItem.kind === 'plant') {
        const pid = cItem.itemId;
        const peek = creatureResourcePeekState(UI, pageState, 'plant', pid);
        const item = creatureResourceBuildDirectoryItem({
          kind: 'plant',
          api,
          entry,
          id: cItem.pickKey,
          known: cItem.known,
          browseAll: view.browseAll,
          peeked: !cItem.known && peek.target && (peek.full || peek.title),
          resource: plantResourceMap.get(entry.name) || plantResourceMap.get(pid),
          active: cItem === selectedWrapper
        });
        item.entryId = cItem.itemId;
        return item;
      }
      const concealed = hiddenMonster(entry);
      const peekView = resolveEntryPeekView(pageState, entry.codexId, !concealed, view.browseAll);
      const isMonsterPeeked = Boolean(concealed && cItem === selectedWrapper && (peekView.title || peekView.full));
      const showDirTitle = !concealed || isMonsterPeeked;
      const idInfo = formatCodexEntryIdentity(entry, 'creature', showDirTitle);
      const safeMacro = idInfo.macroCategory && !/^[A-Za-z0-9_:-]+$/.test(idInfo.macroCategory) ? idInfo.macroCategory : '未知生物';
      const catBadge = ({ 传说级: '传说', 事件总纲: '总纲' })[safeMacro] || safeMacro;
      const presentation = creatureMonsterPresentation(entry, api);
      const monsterAdm = (presentation && presentation.admission) || entry.admission || null;
      const poolSource = creatureMonsterPoolSource(entry, api, presentation);
      const isCompanionRow = poolSource === 'companion';
      const isCodexOnlyRow = poolSource === 'codex_only' || creatureMonsterCodexOnly(monsterAdm);
      const monsterRow = rows.get(entry.codexId);
      const monsterProb = creatureMonsterProbability(entry, monsterRow, state, api, presentation);
      const monsterPending = isCompanionRow && presentation?.companionReason === 'not_evaluated';
      const zeroReasonShort = monsterProb === 0 && !isCompanionRow ? creatureMonsterZeroReasonShort(presentation, monsterRow) : '';
      const rawBadgeText = String(monsterAdm?.badgeText || '').trim();
      const safeCodexOnlyBadge = (!rawBadgeText || /^[A-Za-z0-9_:-]+$/.test(rawBadgeText)) ? '仅图鉴 · 不随机刷新' : rawBadgeText;
      const monsterProbText = monsterPending
        ? '本区概率待演算'
        : monsterProb === null
          ? '本区概率 —'
          : zeroReasonShort
            ? `本区概率 0% · ${zeroReasonShort}`
            : `本区概率 ${formatEncounterPercent(monsterProb)}`;
      const monsterBadgeHtml = isCodexOnlyRow
        ? `<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(safeCodexOnlyBadge)}</span>`
        : `<span class="aw-tag-pill" data-aw-admission-channel="${isCompanionRow ? 'companion' : 'wild'}">${esc(monsterProbText)}</span>`;
      return {
        id: cItem.pickKey,
        entryId: cItem.itemId,
        pickAttrName: 'data-aw-creature-pick',
        pickAttrValue: cItem.pickKey,
        active: cItem === selectedWrapper,
        locked: !showDirTitle,
        title: showDirTitle ? entry.name : `??? · 未知${safeMacro}`,
        subtitle: `[${catBadge}] · ${tierLabel(entry)}`,
        badgeHtml: monsterBadgeHtml
      };
    });
  }

  function buildCreatureDetail(d, shell) {
    const {
      c, UI, pageState, opts, api, state, view, activeSubkind, plantResourceMap, unlocked, modes, mutedIds, lights,
      pureChassis, occultEnabled, plantRecord, canReset, rows, selected, selectedKind, selectedId
    } = d;
    const tierLabel = entry => {
      const { min, max } = entry.lifeLevel || {};
      return min == null ? '层级未标注' : min === max ? `第${min}层级` : `第${min}–${max}层级`;
    };
    const statusLabel = entry => unlocked[entry.codexId] ? '已收录' : '未收录';
    const emptyDetailMsg = d.hereOnly && !d.regionInfo.hasRegion
      ? '暂未获取到当前所在地，关闭「当前地区」筛选即可浏览全部生物与植物词条。'
      : (d.hereOnly
        ? `当前所在大区（${esc(d.regionInfo.regionName)}）与筛选条件下暂无${activeSubkind === 'plant' ? '植物' : '生物'}条目。`
        : (activeSubkind === 'plant' ? '当前筛选条件下暂无植物条目。' : '当前筛选条件下暂无生物条目。'));
    const emptyResetBtn = d.hereOnly ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-cx="reset-here-only">查看全部地区</button></div>' : '';
    let detailHtml = `<div class="aw-note-muted">${emptyDetailMsg}${emptyResetBtn}</div>`;
    let creatureCueActive = false;
    let plantDetail = null;

    if (selected && selectedKind === 'plant') {
      const pid = selectedId;
      const record = plantRecord(selected);
      const peek = creatureResourcePeekState(UI, pageState, 'plant', pid);
      const policy = api?.pool?.getItemPolicy
        ? (awLoreCachedPoolPolicy(api, 'creature', pid, null) || { mode: modes[pid] || 'normal', muted: mutedIds.has(pid) })
        : { mode: modes[pid] || 'normal', muted: mutedIds.has(pid) };
      plantDetail = creatureResourceRenderDetail({
        c, UI, opts, api, kind: 'plant', pageState, entry: selected, entryId: pid,
        editBtnHtml: renderEditEntryBtnHtml(c, { domain: 'plant', entryId: pid, entry: selected }),
        resource: plantResourceMap.get(selected.name) || plantResourceMap.get(pid),
        known: record.known, natural: record.natural, manual: record.manual,
        browseAll: view.browseAll, peek, pureChassis, occultEnabled, policy,
        allowPoolMode: Boolean(api?.pool?.setItemMode || typeof opts.setCreaturePoolMode === 'function'),
        allowPoolMute: Boolean(api?.pool?.toggleItemMuted || typeof opts.toggleCreatureMuted === 'function')
      });
      detailHtml = plantDetail.html;
      creatureCueActive = plantDetail.cueActive;
      return { detailHtml, creatureCueActive, plantDetail };
    }

    if (selected) {
      const row = rows.get(selected.codexId);
      const mode = modes[selected.codexId] || row?.basePoolMode || 'normal';
      const muted = mutedIds.has(selected.codexId);
      const entryLights = lights[selected.codexId] || {};
      const unlockedCard = unlocked[selected.codexId];
      const creatureCodex = awLoreCachedDomainCodex(api, 'creature', null) || {};
      const explicitMaskMap = creatureCodex.imageUnmasked || state.imageUnmasked || null;
      const explicitUnmasked = explicitMaskMap && Object.prototype.hasOwnProperty.call(explicitMaskMap, selected.codexId)
        ? explicitMaskMap[selected.codexId]
        : (unlockedCard && typeof unlockedCard === 'object' && Object.prototype.hasOwnProperty.call(unlockedCard, 'imageUnmasked')
          ? unlockedCard.imageUnmasked
          : undefined);
      const baseImageUnlocked = Boolean(unlockedCard) && (explicitUnmasked !== false || Boolean(entryLights?.manual?.appearance || entryLights?.encounter?.appearance));
      const allFrags = Array.isArray(selected.fragments) ? selected.fragments : [];
      const rawLitKeysSet = new Set([...Object.keys(entryLights.encounter || {}), ...Object.keys(entryLights.manual || {})]);
      const baseFullyUnlocked = Boolean(unlockedCard) && baseImageUnlocked && allFrags.every(f => rawLitKeysSet.has(f.key));
      const concealed = !unlocked[selected.codexId] && !view.browseAll;
      const peekView = resolveEntryPeekView(pageState, selected.codexId, baseFullyUnlocked, view.browseAll);
      const hasEntryPeek = peekView.any;
      const hasEntryRecord = Boolean(
        hasEntryPeek ||
        unlocked[selected.codexId] ||
        Object.keys(entryLights.manual || {}).length ||
        Object.keys(entryLights.encounter || {}).length
      );
      const canResetEntry = Boolean((canReset || hasEntryPeek) && hasEntryRecord);
      const resetTitle = canResetEntry
        ? '清除本条目字段点亮与临时偷看；若仅手动建卡则退回未收录'
        : '当前条目尚无收录或点亮记录可重置';
      const resetHtml = `<button type="button" class="aw-seg-btn" data-aw-codex-reset="entry" data-aw-creature-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${esc(resetTitle)}">重置</button>`;
      const allowPoolMode = Boolean(api?.pool?.setItemMode || typeof opts.setCreaturePoolMode === 'function');
      const allowPoolMute = Boolean(api?.pool?.toggleItemMuted || typeof opts.toggleCreatureMuted === 'function');
      const controls = renderSegmentedPolicyHtml({
        mode, muted, modeAttr: 'data-aw-creature-pool', muteAttr: 'data-aw-creature-pool',
        allowDown: allowPoolMode, allowNormal: allowPoolMode, allowUp: allowPoolMode, allowMute: allowPoolMute,
        ariaLabel: '生物随机池与档案', extraHtml: resetHtml
      });
      const titlePeeked = Boolean(concealed && peekView.title);
      const showTrueTitle = !concealed || titlePeeked;
      const showTrueVisual = Boolean(view.browseAll || baseImageUnlocked);
      const isImagePeeked = Boolean(!showTrueVisual && peekView.target && pageState?.peek?.image);
      const { manual = {}, encounter = {} } = concealed ? {} : entryLights;
      const hasManualRecord = Object.keys(entryLights.manual || {}).length > 0;
      const litKeysSet = new Set([...Object.keys(encounter), ...Object.keys(manual)]);
      const isFullyLit = !concealed && baseImageUnlocked && allFrags.every(f => litKeysSet.has(f.key));
      const isFullPeekedNow = Boolean(concealed && peekView.target && (peekView.full || (allFrags.length > 0 && allFrags.every(f => peekView.fields.has(f.key)))));
      const canReveal = !view.browseAll;
      const selectedMonsterPres = resolveCodexEntryPresentation(api, 'creature', selected, 'monster');
      const mGeoText = creatureMonsterGeoText(selectedMonsterPres);
      const regionHints = mGeoText ? [mGeoText] : [];
      const exploration = `<div class="aw-lore-sec" data-aw-creature-clue="1">
        <div class="aw-lore-lbl">出没线索</div>
        <div>${regionHints.length ? `可在 ${esc(regionHints.join('、'))} 一带寻找。` : '暂无可确认的出没地貌。'}</div>
        <div class="aw-note-muted">近距遭遇后建卡，首次只点亮可观察到的档案字段。</div>
      </div>`;

      const peekBannerHtml = '';
      const needsMaskActions = concealed || (!isFullyLit && !view.browseAll);
      const maskActionsHtml = needsMaskActions ? renderEntryMaskDualActionsHtml({ pureChassis, peekActive: hasEntryPeek }) : '';
      const idInfo = formatCodexEntryIdentity(selected, 'creature', showTrueTitle);

      let titleHtml;
      if (!concealed) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="${view.browseAll && !unlocked[selected.codexId] ? 'browse' : 'unlocked'}">${esc(selected.name)}</div>`;
      } else if (titlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="peek"><button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-codex-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" aria-label="生物真名：盖回遮罩" title="点击盖回遮罩"><span>${esc(selected.name)}</span><span class="aw-peek-rehide-note aw-peek-rehide-note--inline">临时偷看 · 点击盖回</span></button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title"><button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-codex-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="未知${esc(idInfo.macroCategory)}生物真名：临时偷看真名" title="点击临时翻开真名"><span class="aw-creature-mask" aria-hidden="true"></span></button></div>`;
      }
      const editBtnHtml = renderEditEntryBtnHtml(c, {
        domain: 'creature',
        entryId: selected.codexId || selected.name
      });

      const selectedMonsterAdm = (selectedMonsterPres && selectedMonsterPres.admission) || selected.admission || null;
      const selectedPoolSource = creatureMonsterPoolSource(selected, api, selectedMonsterPres);
      const isCompanionSel = selectedPoolSource === 'companion';
      const isCodexOnlySel = selectedPoolSource === 'codex_only' || creatureMonsterCodexOnly(selectedMonsterAdm);
      const compProbSel = creatureMonsterProbability(selected, row, state, api, selectedMonsterPres);
      const companionPendingSel = isCompanionSel && selectedMonsterPres?.companionReason === 'not_evaluated';
      const wildZeroShortSel = !isCodexOnlySel && !isCompanionSel && compProbSel === 0
        ? creatureMonsterZeroReasonShort(selectedMonsterPres, row)
        : '';
      creatureCueActive = isCodexCueActive(opts, 'creature', selected.codexId, 'monster');
      const cueBtnHtml = `<button type="button" class="aw-chip ${creatureCueActive ? 'aw-chip--on' : ''}" data-aw-creature-cue="1" data-aw-codex-share-story="1"${pureChassis ? ' disabled' : ''}>${creatureCueActive ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;
      const normSelectedRarity = selected.rarityLabel
        ? (creatureCodexNormalizeRarity(selected.rarityLabel, api) || selected.rarityLabel)
        : '';
      const admissionChannelPill = isCodexOnlySel
        ? `<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(selectedMonsterAdm.badgeText || '仅图鉴 · 不随机刷新')}</span>`
        : (isCompanionSel
          ? `<span class="aw-tag-pill" data-aw-admission-channel="companion">${companionPendingSel ? '本区概率待演算' : compProbSel === null ? '本区概率 —' : `本区概率 ${esc(formatEncounterPercent(compProbSel))}`}</span>`
          : '');
      const tagPillsHtml = `<span class="aw-tag-pill">${esc((!concealed || isFullPeekedNow) ? (selected.classification || selected.category) : idInfo.macroCategory)}</span>`
        + `<span class="aw-tag-pill">${esc(tierLabel(selected))}</span>`
        + `<span class="aw-tag-pill">${statusLabel(selected)}</span>`
        + (normSelectedRarity ? `<span class="aw-tag-pill" title="生态频度：${esc(normSelectedRarity)}" data-aw-rarity-tier="${esc(normSelectedRarity)}" data-aw-creature-rarity="1">${esc(normSelectedRarity)}</span>` : '')
        + admissionChannelPill;

      const radarExpandedHtml = formatCreatureRadar(row, true, UI.codexTheme, selectedMonsterPres);
      const radarHtml = view.radarOpen ? radarExpandedHtml : formatCreatureRadar(row, false, UI.codexTheme, selectedMonsterPres);
      if (shell) {
        shell._awCreatureRadarExpandedHtml = radarExpandedHtml;
        shell._awCreatureRadarExpandedId = selected.codexId;
      }
      const radarHostHtml = `<div data-aw-creature-radar-host="1">${radarHtml}</div>`;
      const monsterSummaryBodyHtml = isCodexOnlySel
        ? `<div class="aw-creature-pool-summary" data-aw-admission-banner="codex_only">${esc(selectedMonsterAdm.badgeText || '仅图鉴 · 不随机刷新')} · 此生物为静态图鉴或特定剧情档案，不进入日常随机遭遇池。</div>${radarHostHtml}`
        : (isCompanionSel
          ? `<div class="aw-creature-pool-summary" data-aw-companion-summary="1">${esc(creatureMonsterCompanionStatus(selectedMonsterPres, creatureMonsterCompanionRow(selected, state, selectedMonsterAdm)))} · ${companionPendingSel ? '本区概率待演算' : compProbSel === null ? '本区概率 —' : `本区概率 ${esc(formatEncounterPercent(compProbSel))}`}</div>${radarHostHtml}`
          : (wildZeroShortSel
            ? `<div class="aw-creature-pool-summary" data-aw-wild-zero-reason="1">本区概率 0%（${esc(wildZeroShortSel)}：${esc((selectedMonsterPres && selectedMonsterPres.radarProbabilityReason) || (row && row.radarProbabilityReason) || wildZeroShortSel)}）</div>${radarHostHtml}`
            : radarHostHtml));
      detailHtml = renderCodexDetailCard({
        titleHtml,
        editBtnHtml,
        tagPillsHtml,
        maskActionsHtml,
        cueBtnHtml,
        policyBarHtml: isCodexOnlySel ? `<span class="aw-weight-seg aw-weight-ctrl-bar" data-aw-weight-ctrl="1">${resetHtml}</span>` : controls,
        peekBannerHtml,
        illustrationHtml: renderCodexIllustrationHtml({
          images: selected.images, imageUrl: selected.imageUrl || (Array.isArray(selected.imageUrls) && selected.imageUrls[0]),
          title: selected.name,
          maskedTitle: idInfo.maskedTitle,
          concealed: !showTrueVisual,
          isPeekedImage: isImagePeeked,
          nameRevealed: Boolean(showTrueVisual || showTrueTitle),
          containMode: true,
          legacyZoomAttr: 'data-aw-creature-image-zoom',
          wrapAttrs: 'data-aw-creature-image="1"'
        }),
        summaryHtml: `${monsterSummaryBodyHtml}${concealed ? exploration : ''}`,
        dossierHtml: formatCreatureSections(selected, UI.codexTheme, {
          mode: 'peek',
          canReveal,
          unlocked: !concealed,
          manual,
          encounter,
          peek: peekView.fields,
          browseAll: concealed ? false : view.browseAll,
          occultEnabled,
          occultProperty: selectedMonsterPres ? selectedMonsterPres.occultProperty : undefined
        }),
        hookSpec: (concealed || hasManualRecord)
          ? {
            mode: hasManualRecord ? 'manual_recorded' : 'explore',
            title: '探索提示',
            text: hasManualRecord
              ? '本条目为手动补录，未向故事正文投递任何内容。'
              : '近距遭遇后建卡会自然点亮基础档案；手动补录只标记收录，不投递正文。',
            manualBtnLabel: hasManualRecord ? '撤回手动补录' : '手动补录图鉴',
            manualBtnAttrs: 'data-aw-creature-manual-record="1"'
          }
          : { mode: 'hidden' }
      });
    }

    return { detailHtml, creatureCueActive, plantDetail };
  }

  function bindCreatureDetail(d, shell, readerDiv, built) {
    const {
      c, UI, pageState, opts, api, readCreatureState, view, unlocked, lights, chatRevision,
      plantRecord, dispatchJournal, canReset, updateFragments, rows, selected, selectedKind, selectedId, triggerRender
    } = d;
    const bodyDiv = shell.bodyDiv;
    const enableDemoBtn = bodyDiv && bodyDiv.querySelector ? bodyDiv.querySelector('[data-aw-creature-enable-demo="1"]') : null;
    if (enableDemoBtn) {
      enableDemoBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (UI.codexConfirmDialog) return;
        const p = api?.pool?.setDomainEnabled
          ? api.pool.setDomainEnabled('creature', true)
          : (typeof opts.setCreatureEnabled === 'function' ? opts.setCreatureEnabled(true) : null);
        Promise.resolve(p).then(() => { triggerRender(true); });
      };
    }

    if (!selected) return;
    if (selectedKind === 'plant') {
      const pid = selectedId;
      const record = plantRecord(selected);
      const peek = creatureResourcePeekState(UI, pageState, 'plant', pid);
      bindDetailEditEntryAction(readerDiv, c, {
        domain: 'plant',
        entry: selected,
        entryId: pid,
        onRender: triggerRender
      });
      creatureResourceBindDetailActions(readerDiv, {
        c, UI, opts, api, kind: 'plant', pageState, entry: selected, entryId: pid,
        known: record.known, natural: record.natural, manual: record.manual,
        browseAll: view.browseAll, peek, idInfo: built.plantDetail && built.plantDetail.idInfo,
        imageUnmasked: built.plantDetail && built.plantDetail.imageUnmasked,
        cueActive: built.creatureCueActive, bindEdit: false,
        allowPoolMode: Boolean(api?.pool?.setItemMode || typeof opts.setCreaturePoolMode === 'function'),
        allowPoolMute: Boolean(api?.pool?.toggleItemMuted || typeof opts.toggleCreatureMuted === 'function'),
        revokeManualWhenNatural: false,
        onRender: triggerRender,
        onReset: () => {
          if (UI.codexConfirmDialog) return;
          clearCreaturePeek(UI, pageState);
          resetCodexManualEntry(UI, opts, 'plant', pid);
          if (selected.name && selected.name !== pid) resetCodexManualEntry(UI, opts, 'plant', selected.name);
        },
        onOpenLightbox: element => {
          if (!element) return;
          view.lightbox = { id: pid, chatRevision, element };
          revalidateCreatureCodexLightbox(UI, readCreatureState(), false, pageState);
        },
        onCloseLightbox: () => { if (view.lightbox && view.lightbox.id === pid) view.lightbox = null; },
        onImagePeek: () => revalidateCreatureCodexLightbox(UI, readCreatureState(), false, pageState)
      });
      return;
    }

    const bindUnlockedCard = unlocked[selected.codexId];
    const bindCodex = awLoreCachedDomainCodex(api, 'creature', null) || {};
    const bindMaskMap = bindCodex.imageUnmasked || readCreatureState()?.imageUnmasked || null;
    const bindExplicitUnmasked = bindMaskMap && Object.prototype.hasOwnProperty.call(bindMaskMap, selected.codexId)
      ? bindMaskMap[selected.codexId]
      : (bindUnlockedCard && typeof bindUnlockedCard === 'object' && Object.prototype.hasOwnProperty.call(bindUnlockedCard, 'imageUnmasked')
        ? bindUnlockedCard.imageUnmasked
        : undefined);
    const bindEntryLights = lights[selected.codexId] || {};
    const bindBaseVisual = Boolean(bindUnlockedCard) && (bindExplicitUnmasked !== false || Boolean(bindEntryLights?.manual?.appearance || bindEntryLights?.encounter?.appearance));
    const concealedImg = !Boolean(view.browseAll || bindBaseVisual);
    const hasMonsterNote = Boolean(selected.travelerNote || (selected.fields && Object.keys(selected.fields).some(k => /(?:手记|背后的故事|传闻|目击记)$/.test(k) && selected.fields[k])));
    const allFragKeys = [...(selected.fragments || []).map(f => f && f.key).filter(Boolean), ...(hasMonsterNote ? ['travelerNote'] : [])];
    bindDetailEditEntryAction(readerDiv, c, {
      domain: 'creature',
      entry: selected,
      entryId: selected.codexId || selected.name,
      onRender: triggerRender
    });
    bindCodexDetailActions(bodyDiv, {
      UI, opts, domain: 'creature', domainTitle: selected.category || '生物', pageState,
      entryId: selected.codexId || selected.name, entry: selected, name: selected.name, title: selected.name,
      cuePayload: { domain: 'creature', subkind: 'monster', id: selected.codexId, entry: selected, name: selected.name },
      masked: concealedImg, onRender: triggerRender, fragmentSelector: '[data-aw-creature-fragment], [data-aw-codex-fragment]',
      onReset: () => {
        if (UI.codexConfirmDialog) return;
        updateFragments(() => {
          clearCreaturePeek(UI, pageState);
          if (!canReset) return undefined;
          return dispatchJournal
            ? dispatchJournal('creature', { op: 'resetEntry', id: selected.codexId })
            : (typeof opts.resetCreatureFragments === 'function' ? opts.resetCreatureFragments(selected.codexId) : undefined);
        }, '[data-aw-creature-fragment-reset="entry"]');
      },
      onTitleMask: () => {
        if (UI.codexConfirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
        togglePageEntryTitlePeek(pageState, selected.codexId, allFragKeys);
        setTimeout(() => bodyDiv.querySelector('[data-aw-creature-title-mask]')?.focus?.({ preventScroll: true }), 0);
      },
      onFragment: button => {
        if (UI.codexConfirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
        const key = button.getAttribute('data-aw-creature-fragment') || button.getAttribute('data-aw-codex-fragment');
        if (!key) return;
        togglePageEntryFragmentPeek(pageState, selected.codexId, key, allFragKeys);
        setTimeout(() => Array.from(bodyDiv.querySelectorAll('[data-aw-creature-fragment], [data-aw-codex-fragment]'))
          .find(control => String(control.tagName || '').toLowerCase() === 'button' && (control.getAttribute('data-aw-creature-fragment') === key || control.getAttribute('data-aw-codex-fragment') === key))?.focus?.({ preventScroll: true }), 0);
      },
      onShare: () => {
        if (!unlocked[selected.codexId] && !built.creatureCueActive) {
          openCodexConfirmDialog(UI, {
            message: '这条生物线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
            acceptLabel: '排入下轮正文',
            cancelLabel: '取消',
            onAccept: () => toggleCodexCue(UI, opts, 'creature', selected.codexId, 'monster', selected)
          });
          return;
        }
        toggleCodexCue(UI, opts, 'creature', selected.codexId, 'monster', selected);
      },
      onAsk: () => askCodexInStory(UI, opts, { domain: 'creature', subkind: 'monster', id: (selected.id || selected.codexId), name: selected.name }),
      onManualRecord: () => {
        if (UI.codexConfirmDialog || view.pending) return;
        const manualKeys = Object.keys(lights[selected.codexId]?.manual || {});
        if (manualKeys.length) {
          updateFragments(async () => {
            if (dispatchJournal) await dispatchJournal('creature', { op: 'setFragmentMode', value: 'story' });
            else if (typeof opts.setCreatureFragmentMode === 'function') await opts.setCreatureFragmentMode('story');
            for (const key of manualKeys) {
              if (dispatchJournal) await dispatchJournal('creature', { op: 'toggleFragment', id: selected.codexId, key });
              else if (typeof opts.toggleCreatureFragment === 'function') await opts.toggleCreatureFragment(selected.codexId, key);
            }
          }, '[data-aw-creature-manual-record="1"]');
          return;
        }
        openCodexConfirmDialog(UI, {
          message: '将该条目手动标记为“已收录”？（适合旧档迁移或剧情已目击但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
          acceptLabel: '确认补录',
          onAccept: () => updateFragments(async () => {
            if (dispatchJournal) {
              await dispatchJournal('creature', { op: 'setFragmentMode', value: 'story' });
              await dispatchJournal('creature', { op: 'batchFeed', ids: [selected.codexId] });
            } else {
              if (typeof opts.setCreatureFragmentMode === 'function') await opts.setCreatureFragmentMode('story');
              if (typeof opts.batchFeedCreatures === 'function') await opts.batchFeedCreatures([selected.codexId]);
            }
          }, '[data-aw-creature-manual-record="1"]')
        });
      },
      onPeek: () => {
        if (UI.codexConfirmDialog) return;
        peekPageEntryFull(pageState, selected.codexId, allFragKeys, false);
      },
      onRehide: () => {
        if (UI.codexConfirmDialog) return;
        clearCreaturePeek(UI, pageState);
      },
      illustrationSpec: {
        title: selected.name,
        maskedTitle: `未知${selected.category || ''}生灵 · 临时偷看原图`,
        subtitle: selected.category,
        containMode: true,
        legacyZoomAttr: 'data-aw-creature-image-zoom',
        wrapAttrs: 'data-aw-creature-image="1"',
        onOpenLightbox: element => {
          const curPeek = resolveEntryPeekView(pageState, selected.codexId, false, view.browseAll);
          if (!element || (concealedImg && !(curPeek.target && pageState?.peek?.image))) return;
          view.lightbox = { id: selected.codexId, chatRevision, element };
          revalidateCreatureCodexLightbox(UI, readCreatureState(), false, pageState);
        },
        onCloseLightbox: () => { if (view.lightbox && view.lightbox.id === selected.codexId) view.lightbox = null; }
      },
      onImagePeek: nextPeek => {
        setPageEntryImagePeek(pageState, selected.codexId, nextPeek);
        revalidateCreatureCodexLightbox(UI, readCreatureState(), false, pageState);
      },
      crossLinks: false,
      extraBindings: reader => {
        const radarRow = rows.get(selected.codexId) || selected;
        const bindRadarToggle = () => {
          const radarToggle = bodyDiv.querySelector('[data-aw-creature-radar-toggle]');
          if (!radarToggle) return;
          radarToggle.onclick = () => {
            if (UI.codexConfirmDialog) return;
            view.radarOpen = !view.radarOpen;
            const host = bodyDiv.querySelector('[data-aw-creature-radar-host="1"]');
            if (host) {
              host.innerHTML = view.radarOpen && shell._awCreatureRadarExpandedId === selected.codexId
                ? shell._awCreatureRadarExpandedHtml
                : formatCreatureRadar(radarRow, view.radarOpen, UI.codexTheme, resolveCodexEntryPresentation(api, 'creature', selected, 'monster'));
              bindRadarToggle();
              bodyDiv.querySelector('[data-aw-creature-radar-toggle]')?.focus?.({ preventScroll: true });
              if (bodyDiv.innerHTML.includes('data-aw-creature-radar-panel') !== view.radarOpen) triggerRender(true);
            } else triggerRender(true);
          };
        };
        bindRadarToggle();
        const poolButtons = reader.querySelectorAll('[data-aw-creature-pool]');
        const runPoolAction = async fn => {
          poolButtons.forEach(control => { control.disabled = true; });
          try { await fn(); triggerRender(true); }
          finally { poolButtons.forEach(control => { control.disabled = false; }); }
        };
        bindSegmentedPolicyEvents(reader, {
          modeAttr: 'data-aw-creature-pool',
          muteAttr: 'data-aw-creature-pool',
          isLocked: () => Boolean(UI.codexConfirmDialog),
          onModeChange: choice => {
            if (api?.pool?.setItemMode) runPoolAction(() => api.pool.setItemMode('creature', selected.codexId, choice));
            else if (typeof opts.setCreaturePoolMode === 'function') runPoolAction(() => opts.setCreaturePoolMode(selected.codexId, choice));
          },
          onMuteToggle: () => {
            if (api?.pool?.toggleItemMuted) runPoolAction(() => api.pool.toggleItemMuted('creature', selected.codexId));
            else if (typeof opts.toggleCreatureMuted === 'function') runPoolAction(() => opts.toggleCreatureMuted(selected.codexId));
          }
        });
      }
    });
  }

  const page = {
    id: 'creature',
    label: '生物',
    title: '生物图鉴',
    order: 20,
    capabilities: ['codex', 'search', 'prewarm', 'creatureLightbox'],
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      const available = Boolean(opts.api?.domains?.getEvaluatedState || typeof opts.getCreatureState === 'function');
      if (!available) return false;
      if (typeof opts.api?.pool?.isDomainEnabled !== 'function') return true;
      return opts.api.pool.isDomainEnabled('creature') !== false || opts.api.pool.isDomainEnabled('plant') !== false;
    },
    resolveStudioDomain: liveCtx => {
      const UI = (liveCtx && liveCtx.UI) || baseCtx.UI || {};
      if (UI.creatureCodex && (UI.creatureCodex.subkind === 'plant' || UI.creatureCodex._selectedKind === 'plant')) {
        return 'plant';
      }
      return 'creature';
    },
    initialState: () => ensureCanonicalPageState({ search: '', selectedId: '' }),
    onOpenTerm(termName, pageState, liveCtx) {
      const targetUI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const name = String(termName || '');
      if (targetUI) {
        targetUI.codexHereOnly = false;
        targetUI.phenologyOnlyHere = false;
      }
      if (targetUI && targetUI.creatureCodex) {
        Object.assign(targetUI.creatureCodex, {
          category: 'all',
          level: 'all',
          status: 'all',
          search: '',
          selected: name
        });
        if (name && targetUI.creatureCodex.subkind && targetUI.creatureCodex.subkind !== 'all') {
          targetUI.creatureCodex.subkind = 'all';
        }
      }
      if (pageState) {
        pageState.selectedId = name;
        pageState.search = '';
        pageState._lastSyncedSearch = '';
      }
    },
    clearCreaturePeek: (targetUI, pageState) => clearCreaturePeek(targetUI || baseCtx.UI, pageState),
    revalidateCreatureCodexLightbox: (stateOrUI, stateOrClose, close) => {
      if (stateOrUI && stateOrUI.creatureCodex) {
        return revalidateCreatureCodexLightbox(stateOrUI, stateOrClose, Boolean(close));
      }
      return revalidateCreatureCodexLightbox(baseCtx.UI, stateOrUI, Boolean(stateOrClose));
    },
    resolveContext,
    applySelection(d, pageState, liveCtx, selectedId) {
      const UI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const view = UI && UI.creatureCodex;
      if (!view || !d) return;
      const id = String(selectedId || '');
      const cand = Array.isArray(d.unifiedCandidates)
        ? d.unifiedCandidates.find(cItem => cItem && [cItem.itemId, cItem.pickKey, cItem.entry?.codexId, cItem.entry?.id, cItem.entry?.name].some(k => k != null && String(k) === id))
        : null;
      if (cand) {
        if (view.selected !== cand.itemId) clearCreaturePeek(UI, pageState);
        view.selected = cand.itemId;
        view._selectedKind = cand.kind;
        d.selectedWrapper = cand;
        d.selected = cand.entry;
        d.selectedKind = cand.kind;
        d.selectedId = cand.itemId;
        UI.codexSelectedName = cand.entry?.name || view.selected;
        if (pageState) pageState.selectedId = view.selected;
        return;
      }
      const rows = [...(d.monsters || []), ...(d.plants || []), ...(d.plantResourceRows || [])];
      const next = rows.find(row => row && [row.codexId, row.entryId, row.id, row.name].some(key => key != null && String(key) === id)) || null;
      if (!next) return;
      if (view.selected !== (next.codexId || next.name)) clearCreaturePeek(UI, pageState);
      view.selected = next.codexId || next.name;
      UI.codexSelectedName = next.name || view.selected;
      if (pageState) pageState.selectedId = view.selected;
    },
    units: {
      header: d => {
        const subtitleSuffix = d.activeSubkind === 'plant' ? ' · 植物' : (d.activeSubkind === 'monster' ? ' · 魔物' : '');
        return {
          headKey: d.setupKey,
          force: d.domainChanged,
          closeAriaLabel: '关闭生物图鉴',
          actionsWrapClass: 'aw-creature-fragment-controls',
          isLocked: () => Boolean(d.UI.creatureCodex && d.UI.codexConfirmDialog),
          titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">生物图鉴${subtitleSuffix}</span> <span class="aw-tag-pill">已收录 ${d.headerCollected}/${d.headerTotal}</span>${d.state.enabled || d.activeSubkind === 'plant' ? '' : ' <span class="aw-tag-pill">生态已关闭</span>'}</div>`,
          browseToggle: {
            pressed: Boolean(d.view.browseAll),
            dataAttribute: 'data-aw-creature-explore="1"',
            onToggle: () => {
              clearCreaturePeek(d.UI, d.pageState);
              d.view.browseAll = !d.view.browseAll;
              d.triggerRender(true);
              d.UI.codexModal?.querySelector('[data-aw-creature-explore]')?.focus?.({ preventScroll: true });
            }
          },
          hereToggle: {
            pressed: Boolean(d.hereOnly),
            onToggle: () => {
              clearCreaturePeek(d.UI, d.pageState);
              const nextHere = !Boolean(d.UI.codexHereOnly);
              d.UI.codexHereOnly = nextHere;
              d.UI.phenologyOnlyHere = nextHere;
              if (d.c.pageRegistry?.clearSubviews) d.c.pageRegistry.clearSubviews();
              else { d.UI.codexDevOpen = false; d.UI.codexCovenantOpen = false; }
              d.triggerRender(true);
            }
          }
        };
      },
      filters: d => {
        const batchDisabled = !d.canBatchFeed || !d.filteredMonsters.length;
        const batchTitle = !d.filteredMonsters.length
          ? '当前筛选条件下暂无可喂给正文的生物条目'
          : '点击后将把当前筛选出的生物全部点亮（弹窗预报 Token 后确认）';
        const rarityTiers = Array.isArray(CREATURE_RARITIES) && CREATURE_RARITIES.length
          ? CREATURE_RARITIES
          : ['常见', '偶见', '罕见', '奇珍', '传说'];
        const topRowControls = [];
        const dispTotal = d.hereOnly ? d.hereTotalCount : d.totalCount;
        const dispMonster = d.hereOnly ? d.hereMonsterCount : d.monsterCount;
        const dispPlant = d.hereOnly ? d.herePlantCount : d.plantCount;
        if (d.monsterEnabled && d.plantEnabled) {
          topRowControls.push({ id: 'all', label: `全部 (${dispTotal})`, active: d.activeSubkind === 'all', ariaPressed: d.activeSubkind === 'all', attrName: 'data-aw-creature-subtab', attrValue: 'all' });
        }
        if (d.monsterEnabled) {
          topRowControls.push({ id: 'monster', label: `魔物 (${dispMonster})`, active: d.activeSubkind === 'monster', ariaPressed: d.activeSubkind === 'monster', attrName: 'data-aw-creature-subtab', attrValue: 'monster' });
        }
        if (d.plantEnabled) {
          topRowControls.push({ id: 'plant', label: `植物 (${dispPlant})`, active: d.activeSubkind === 'plant', ariaPressed: d.activeSubkind === 'plant', attrName: 'data-aw-creature-subtab', attrValue: 'plant' });
        }
        if (!topRowControls.length) {
          topRowControls.push(
            { id: 'all', label: `全部 (${dispTotal})`, active: d.activeSubkind === 'all', ariaPressed: d.activeSubkind === 'all', attrName: 'data-aw-creature-subtab', attrValue: 'all' },
            { id: 'monster', label: `魔物 (${dispMonster})`, active: d.activeSubkind === 'monster', ariaPressed: d.activeSubkind === 'monster', attrName: 'data-aw-creature-subtab', attrValue: 'monster' },
            { id: 'plant', label: `植物 (${dispPlant})`, active: d.activeSubkind === 'plant', ariaPressed: d.activeSubkind === 'plant', attrName: 'data-aw-creature-subtab', attrValue: 'plant' }
          );
        }
        const trailControls = [];
        if (d.activeSubkind !== 'plant') {
          trailControls.push({
            type: 'drawer-toggle',
            id: 'rarity',
            label: d.curRarityFilter === 'all' ? '生态频度 ▾' : `生态频度:${d.curRarityFilter} ▾`,
            active: d.curRarityFilter !== 'all' || Boolean(d.view.rarityOpen),
            title: '展开生态频度筛选'
          });
        }
        if (d.canBatchFeed) {
          trailControls.push({
            type: 'drawer-toggle',
            id: 'batch',
            label: '批量 ▾',
            active: Boolean(d.view.batchOpen),
            title: '展开批量喂给操作'
          });
        }
        if (trailControls.length) {
          topRowControls.push({ type: 'row', className: 'aw-filter-row--trail', controls: trailControls });
        }
        const selectRowControls = [
          { type: 'select', key: 'category', label: '', ariaLabel: '大类', attrName: 'data-aw-creature-filter', value: d.view.category || 'all', options: [['all', '大类: 全部'], ...d.categories.map(category => [category, category])] },
          { type: 'select', key: 'level', label: '', ariaLabel: '生命层级', attrName: 'data-aw-creature-filter', value: d.view.level || 'all', options: [['all', '层级: 全部'], ...[1, 2, 3, 4, 5, 6].map(level => [String(level), `${level} 级`])] },
          { type: 'select', key: 'status', label: '', ariaLabel: '收录状态', attrName: 'data-aw-creature-filter', value: d.view.status || 'all', options: [['all', '收录: 全部'], ['unlocked', '已收录'], ['locked', '未收录']] },
          { type: 'sort', domainId: 'creature', value: d.sortMode, hideLabel: true, ariaLabel: '排序' }
        ];
        const controls = [
          { type: 'row', className: 'aw-filter-row--creature-top', controls: topRowControls },
          { type: 'row', className: 'aw-filter-row--grid4', controls: selectRowControls }
        ];
        if (d.activeSubkind !== 'plant') {
          controls.push({
            type: 'drawer',
            id: 'rarity',
            open: Boolean(d.view.rarityOpen),
            controls: [['all', '全部'], ...rarityTiers.map(tier => [tier, tier])].map(([id, label]) => ({
              id, label, active: d.curRarityFilter === id, attrName: 'data-aw-creature-rarity-filter', attrValue: id
            }))
          });
        }
        if (d.canBatchFeed) {
          controls.push({
            type: 'drawer',
            id: 'batch',
            open: Boolean(d.view.batchOpen),
            controls: [{
              id: 'batch-feed',
              label: '按当前筛选喂给正文',
              attrName: 'data-aw-creature-batch-feed',
              attrValue: '1',
              disabled: batchDisabled,
              title: batchTitle
            }]
          });
        }
        return {
          filterKey: d.setupKey,
          force: d.domainChanged,
          searchPlaceholder: d.activeSubkind === 'plant' ? '搜植物、大区、子区或城名…' : '搜生物/关键词…',
          selectAttr: 'data-aw-creature-filter',
          chipAttr: 'data-aw-creature-subtab',
          sort: {
            domainId: 'creature',
            value: d.sortMode,
            inline: true,
            onChange: nextMode => {
              setCodexDomainSortMode(d.UI, 'creature', nextMode, d.pageState);
              if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
            }
          },
          controls,
          isLocked: () => Boolean(d.UI.codexConfirmDialog),
          onChipClick: id => {
            const nextSubkind = (id === 'monster' || id === 'plant') ? id : 'all';
            d.view.subkind = nextSubkind;
            d.view.category = 'all';
            d.view.selected = '';
            d.pageState.selectedId = '';
            clearCreaturePeek(d.UI, d.pageState);
            if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
          },
          onDrawerToggle: id => {
            if (id === 'rarity') {
              d.view.rarityOpen = !d.view.rarityOpen;
              if (d.view.rarityOpen) d.view.batchOpen = false;
              if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
            } else if (id === 'batch') {
              d.view.batchOpen = !d.view.batchOpen;
              if (d.view.batchOpen) d.view.rarityOpen = false;
            }
          },
          onSelectChange: (key, val) => {
            d.view[key] = val;
            clearCreaturePeek(d.UI, d.pageState);
            if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
          },
          afterUpdate: shell => {
            const filterBtnsSpan = shell && shell.filterBtnsSpan;
            if (!filterBtnsSpan) return;
            filterBtnsSpan.querySelectorAll('[data-aw-creature-rarity-filter]').forEach(btn => {
              btn.onclick = ev => {
                ev.stopPropagation();
                d.view.rarity = btn.getAttribute('data-aw-creature-rarity-filter');
                d.view.rarityOpen = false;
                d.triggerRender(true);
              };
            });
            const batchFeedBtn = filterBtnsSpan.querySelector('[data-aw-creature-batch-feed]');
            if (batchFeedBtn) {
              batchFeedBtn.onclick = ev => {
                ev.stopPropagation();
                if (d.UI.codexConfirmDialog || d.view.pending || !d.filteredMonsters.length) return;
                const current = d.readCreatureState();
                const curLights = current.fragmentLights || {};
                const curUnlocked = current.unlocked || {};
                let unlitCount = 0;
                for (const entry of d.filteredMonsters) {
                  const frags = entry.fragments || [];
                  const lit = new Set([
                    ...Object.keys(curLights[entry.codexId]?.encounter || {}),
                    ...Object.keys(curLights[entry.codexId]?.manual || {})
                  ]);
                  const isFullyLit = Boolean(curUnlocked[entry.codexId]) && frags.every(f => lit.has(f.key));
                  if (!isFullyLit) unlitCount += 1;
                }
                const targetIds = d.filteredMonsters.map(e => e.codexId);
                const totalBatchTokens = d.api?.codex?.estimateCreatureFeedTokens
                  ? Number(d.api.codex.estimateCreatureFeedTokens(targetIds)) || 0
                  : 0;
                const mCount = d.filteredMonsters.length;
                const avgTokens = mCount > 0 ? Math.round(totalBatchTokens / mCount) : 0;
                openCodexConfirmDialog(d.UI, {
                  message: `将把当前筛选出的 ${mCount} 条生物（${unlitCount} 条未全亮）全部点亮并设为可喂给正文，预计单轮触发全档案时每条约 ${avgTokens} Tokens，整批合计约 ${totalBatchTokens} Tokens，是否继续？`,
                  acceptLabel: '确认喂给正文',
                  focusSelector: '[data-aw-creature-batch-feed]',
                  onAccept: () => d.updateFragments(() => {
                    clearCreaturePeek(d.UI, d.pageState);
                    return d.dispatchJournal
                      ? d.dispatchJournal('creature', { op: 'batchFeed', ids: targetIds })
                      : d.opts.batchFeedCreatures(targetIds);
                  }, '[data-aw-creature-batch-feed]')
                });
              };
            }
          }
        };
      },
      directory: d => {
        const theme = esc(d.UI.codexTheme || 'journal');
        const canToggleDomainEnabled = Boolean(d.api?.pool?.setDomainEnabled || typeof d.opts.setCreatureEnabled === 'function');
        const matEvalState = awLoreCachedEvaluatedState(d.api, 'material', null);
        const eligiblePlantCount = Number.isFinite(Number(matEvalState?.eligibleCounts?.plant)) ? Number(matEvalState.eligibleCounts.plant) : d.plantResourceRows.length;
        const guaranteedPlantCount = Array.isArray(matEvalState?.guaranteedRefs)
          ? matEvalState.guaranteedRefs.filter(r => String(r).startsWith('material:plant:') || String(r).startsWith('plant:')).length
          : d.plantResourceRows.filter(r => r && (r.guaranteedEffective || r.guaranteed)).length;
        const explanation = creaturePoolExplanation(d.state.enabled, d.state.poolSummary, d.monsterCount > 0, d.activeSubkind, eligiblePlantCount, d.plantCount, guaranteedPlantCount, matEvalState?.plantPoolSummary);
        const hereSuffix = d.hereOnly ? (d.regionInfo.hasRegion ? ` ｜ 当前地区（${d.regionInfo.regionName}）：共 ${d.unifiedCandidates.length}/${d.headerTotal} 条` : ` ｜ 当前地区筛选：暂未获取到当前所在地（0/${d.headerTotal} 条）`) : '';
        const enableDemoBtnHtml = (!d.state.enabled && d.monsterCount > 0 && canToggleDomainEnabled && d.activeSubkind !== 'plant')
          ? ' <button type="button" class="aw-chip aw-chip--on" data-aw-creature-enable-demo="1" style="margin-left:6px;padding:1px 7px">开启生物生态</button>' : '';
        const poolBanner = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-codex-pool-summary="1" data-aw-creature-pool-summary="1">${esc(explanation + hereSuffix)}${enableDemoBtnHtml}</div>`;
        const emptyText = d.hereOnly && !d.regionInfo.hasRegion
          ? '暂未获取到当前所在地，待首楼同步地点后即可按当前大区筛选。'
          : (d.activeSubkind === 'plant'
            ? (d.plantCount === 0 ? '未检测到《世界植物拓展》词条。' : (d.hereOnly ? '当前所在大区与筛选条件下暂无植物条目。' : '当前筛选条件下暂无植物条目。'))
            : (d.totalCount === 0 ? '未检测到《魔物世界书》词条。' : (d.hereOnly ? '当前所在大区与筛选条件下暂无生物条目。' : '当前筛选条件下暂无生物条目。')));
        const items = buildCreatureDirectoryItems(d);
        const resetActionHtml = d.hereOnly && !items.length ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-dir-reset="here-only" data-aw-cx="reset-here-only">查看全部地区</button></div>' : '';
        return {
          items, skipAutoSort: true, headerSlotHtml: poolBanner, pickAttrName: 'data-aw-creature-pick', emptyText, resetActionHtml,
          isLocked: () => Boolean(d.UI.codexConfirmDialog),
          onSelect: key => {
            const hit = d.unifiedCandidates.find(cItem => cItem.pickKey === key || cItem.itemId === key);
            const nextId = hit ? hit.itemId : String(key || '');
            if (nextId !== d.view.selected) clearCreaturePeek(d.UI, d.pageState);
            d.view.selected = nextId;
            if (hit) d.view._selectedKind = hit.kind;
            d.pageState.selectedId = nextId;
            return nextId;
          }
        };
      },
      article: d => {
        const built = buildCreatureDetail(d, null);
        if (!d.selected) {
          return { emptyHtml: built.detailHtml, skipDefaultDetailBindings: true, hideEditBtn: true, afterMount: (readerDiv, shell, postDerived) => bindCreatureDetail(postDerived || d, shell, readerDiv, built) };
        }
        return {
          cardHtml: built.detailHtml, entry: d.selected, entryId: d.selectedId, skipDefaultDetailBindings: true, hideEditBtn: true,
          afterMount: (readerDiv, shell, postDerived) => {
            if (shell && d.selectedKind === 'monster') {
              const row = d.rows.get(d.selected.codexId);
              shell._awCreatureRadarExpandedHtml = formatCreatureRadar(row, true, d.UI.codexTheme, resolveCodexEntryPresentation(d.api, 'creature', d.selected, 'monster'));
              shell._awCreatureRadarExpandedId = d.selected.codexId;
            }
            bindCreatureDetail(postDerived || d, shell, readerDiv, built);
          }
        };
      }
    }
  };

  return bindDeclarativePageRender(page, baseCtx);
}

module.exports = {
  createCreatureCodexPage
};
