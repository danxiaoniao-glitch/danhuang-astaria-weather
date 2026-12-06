const { esc, formatEncounterPercent } = require('../host/domUtils');
const {
  closeAwImageLightbox,
  renderCodexIllustrationHtml,
  readPureChassisGuard,
  confirmCodexReset,
  isCodexCueActive,
  toggleCodexCue,
  askCodexInStory,
  revokeCodexManualEntries,
  openCodexConfirmDialog,
  dismissCodexConfirmDialog,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes, updateCodexReaderSelection } = require('../units/directoryTreeUnit');
const { sortCodexDirectoryEntries, resolveCodexDomainSortMode, setCodexDomainSortMode } = require('../units/directorySortUnit');
const {
  creatureResourceEnsureBags,
  creatureResourceClearPeek,
  creatureResourceEntryId,
  creatureResourceRecordState,
  creatureResourcePeekState,
  creatureResourceReadOccultEnabledFlag,
  creatureResourcePublicSearchText,
  creatureResourceExtractPlantLifeLevels,
  creatureResourceCollectPlants,
  creatureResourceBuildSortMeta,
  creatureResourceBuildDirectoryItem,
  creatureResourceRenderDetail,
  creatureResourceBindDetailActions,
  creatureResourceCreateMaterialCodexPage
} = require('./creatureResourceCodexUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  updateWorkbenchFilterBar
} = require('../units/filterToolbarUnit');
const {
  formatCreatureSections,
  formatCodexEntryIdentity,
  resolveCodexEntryPresentation,
  awLoreCachedDomainState,
  awLoreCachedDomainCodex,
  awLoreCachedEvaluatedState,
  awLoreCachedPoolPolicy,
  awLoreWithCodexCache,
  renderCodexDetailCard,
  bindCodexDetailActions
} = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');
const { REGION_BY_ID } = require('../../regions');
const { CREATURE_RARITIES, normalizeCreatureRarity } = require('../../creatures');
function createMaterialCodexPage(ctx) {
  return creatureResourceCreateMaterialCodexPage(ctx, (c, selectedId, selected) =>
    renderEditEntryBtnHtml(c, { domain: 'material', entryId: selectedId, entry: selected })
  );
}
function createCreatureCodexPage(ctx) {
  const baseCtx = ctx || {};
  function creatureProbabilityLabel(row) {
    if (!Number.isFinite(row?.probability)) return '本区概率待演算';
    return `本区概率 ${formatEncounterPercent(row.probability)}`;
  }
  function creaturePoolExplanation(enabled, pool, hasEntries, activeSubkind, plantResourcesCount, plantEntriesCount, guaranteedPlantCount = 0) {
    if (activeSubkind === 'plant') {
      if (!plantEntriesCount) return '未检测到《世界植物拓展》 · 随机池数量: 0';
      return `按需唤醒 · 天象伴生 · 本区适配植物: ${plantResourcesCount}（当前伴生必现: ${guaranteedPlantCount}）`;
    }
    if (hasEntries === false && !plantEntriesCount) return '未检测到《魔物世界书》 · 随机池数量: 0';
    if (!enabled) return '生物生态暂未开启 · 随机池数量: 0';
    if (!pool) return '遭遇总概率待演算';
    const { poolGateMode, poolGatePct, passCount } = pool;
    const plantSuffix = activeSubkind === 'all' && plantEntriesCount > 0 ? ` · 本区适配植物: ${plantResourcesCount}` : '';
    if (poolGateMode === 'sanctuary') return `遭遇总概率 0% · 结界庇护（魔物不刷新）${plantSuffix}`;
    return `遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}${passCount ? '（以下按概率抽取）' : ''}${plantSuffix}`;
  }
  function formatCreatureRadar(row, open, theme) {
    if (!row) return '';
    const { tips, gates, poolGatePct, passCount } = row;
    const { regionName } = row.environment;
    const probPct = formatEncounterPercent(row.probability);
    const blockedGates = gates.filter(gate => !gate.ok).map(gate => gate.label);
    const reason = row.poolBlock || (blockedGates.length ? `${blockedGates.join('、')}未放行` : '当前环境安宁 · 本区静默');
    const formula = row.weight > 0 && row.totalWeight > 0
      ? `P = ${probPct}（遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}）`
      : `P = 0%（${reason}）`;
    const buildDim = (key, label) => {
      const { current, min, max, ok } = row.axes[key];
      return {
        label,
        current,
        min,
        max,
        reference: (min + max) / 2,
        ok,
        status: `${min}–${max} ${ok ? '✓' : '△'}`
      };
    };
    return renderNDimViewHtml({
      renderer: 'polygon-radar',
      theme: theme || 'journal',
      panelAttrs: 'data-aw-creature-radar-panel="1"',
      toggle: {
        attr: 'data-aw-creature-radar-toggle="1"',
        expanded: Boolean(open),
        labelHtml: `<b>◎ 生物雷达</b> · ${esc(regionName)} · 本项 ${esc(probPct)}`,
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
  function clearCreaturePeek(UI) {
    if (!UI) return;
    if (UI.creatureCodex) {
      UI.creatureCodex.peekEntry = '';
      UI.creatureCodex.peekImageId = '';
      if (UI.creatureCodex.peekFields && typeof UI.creatureCodex.peekFields.clear === 'function') {
        UI.creatureCodex.peekFields.clear();
      }
    }
    UI.plantPeekEntryId = '';
    UI.plantPeekImageId = '';
    if (UI.plantPeekFields && typeof UI.plantPeekFields.clear === 'function') {
      UI.plantPeekFields.clear();
    }
  }
  function revalidateCreatureCodexLightbox(UI, state, close = false) {
    const view = UI && UI.creatureCodex;
    const image = view && view.lightbox;
    if (!image) return;
    const canKeep = !close
      && (state?.chatRevision || 0) === image.chatRevision
      && Boolean(
        state?.unlocked?.[image.id]
        || UI?.plantManualUnlocked?.[image.id]
        || view.browseAll
        || view.peekImageId === image.id
        || UI?.plantPeekImageId === image.id
      );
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
  function renderCreatureCodexPage(liveCtx, shell, pageState, extraOpts) {
    const selectionCache = extraOpts && extraOpts.selectionOnly ? shell._awCreatureSelectionCache : null;
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    if (!UI.creatureCodex) {
      UI.creatureCodex = {
        subkind: 'all', category: 'all', level: 'all', status: 'all', rarity: 'all',
        search: '', selected: '', browseAll: false, radarOpen: false,
        chatRevision: 0, peekEntry: '', peekFields: new Set(), lightbox: null, pending: false
      };
    }
    if (!(UI.creatureCodex.peekFields instanceof Set)) UI.creatureCodex.peekFields = new Set();
    creatureResourceEnsureBags(UI, null, 'plant');
    const opts = c.opts || {};
    const api = opts.api;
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
    const { headDiv, filterBtnsSpan, bodyDiv } = shell;
    const view = UI.creatureCodex;
    const sortMode = resolveCodexDomainSortMode(UI, 'creature', pageState);
    const activeSubkind = (view.subkind === 'monster' || view.subkind === 'plant') ? view.subkind : 'all';
    view.subkind = activeSubkind;
    const poolData = selectionCache && selectionCache.poolData ? selectionCache.poolData : collectCreatureUnifiedPool(c, state);
    const { monsters, plants, plantResourceRows, plantResourceMap, monsterCount, plantCount, totalCount } = poolData;
    const unlocked = state.unlocked || {};
    const materialCodex = awLoreCachedDomainCodex(api, 'material', null) || {};
    const materialUnlocked = materialCodex.unlocked || {};
    const materialLights = materialCodex.fragmentLights || {};
    const materialSeenSet = new Set(Array.isArray(materialCodex.seen) ? materialCodex.seen : []);
    const modes = state.poolModes || {};
    const mutedIds = new Set(state.mutedIds || []);
    const lights = state.fragmentLights || {};
    const pureChassis = readPureChassisGuard(opts);
    const occultEnabled = selectionCache && selectionCache.occultEnabled !== undefined
      ? selectionCache.occultEnabled
      : creatureResourceReadOccultEnabledFlag(api);
    const fragmentMode = 'peek';
    const chatRevision = state.chatRevision || 0;
    if (view.chatRevision !== chatRevision) {
      view.chatRevision = chatRevision;
      clearCreaturePeek(UI);
      dismissCodexConfirmDialog(UI);
    }
    const plantUnlocked = Object.assign({}, unlocked, materialUnlocked);
    const plantLights = Object.assign({}, lights, materialLights);
    const plantRecord = entry => creatureResourceRecordState(entry, {
      seen: materialSeenSet,
      unlocked: plantUnlocked,
      lights: plantLights,
      manualUnlocked: UI.plantManualUnlocked,
      manualLights: UI.plantManualLights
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
    const rows = selectionCache && selectionCache.rows
      ? selectionCache.rows
      : new Map((state.rows || []).filter(r => r && r.entry).map(row => [row.entry.codexId, row]));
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
    const badge = entry => ({ 传说级: '传说', 事件总纲: '总纲' })[entry.category] || entry.category;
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
    const needle = String(view.search || '').trim().toLowerCase();
    const terms = needle.split(/\s+/).filter(Boolean);
    let unifiedCandidates = [];
    if (!selectionCache) {
    if (activeSubkind === 'all' || activeSubkind === 'monster') {
      for (const entry of monsters) {
        const idInfo = formatCodexEntryIdentity(entry, 'creature', !hiddenMonster(entry) || view.browseAll);
        const entryCat = entry.category || idInfo.macroCategory;
        if (view.category !== 'all' && entryCat !== view.category && idInfo.macroCategory !== view.category) continue;
        if (view.level !== 'all' && !(entry.lifeLevels || []).includes(Number(view.level))) continue;
        if (view.status !== 'all' && Boolean(unlocked[entry.codexId]) !== (view.status === 'unlocked')) continue;
        if (curRarityFilter !== 'all') {
          const entryRarity = (typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(entry.rarityLabel)) || entry.rarityLabel || '';
          if (entryRarity !== curRarityFilter) continue;
        }
        if (terms.length) {
          const light = lights[entry.codexId];
          const visibleFragments = view.browseAll
            ? (entry.fragments || [])
            : unlocked[entry.codexId]
              ? (entry.fragments || []).filter(fragment =>
                Object.hasOwn(light?.manual || {}, fragment.key) || Object.hasOwn(light?.encounter || {}, fragment.key))
              : [];
          const haystack = (hiddenMonster(entry) && !view.browseAll)
            ? `${entryCat} ${idInfo.macroCategory}`
            : [entry.name, entryCat, ...visibleFragments.map(item => `${item.name || ''} ${item.text || ''}`)].join(' ');
          const lower = haystack.toLowerCase();
          if (!terms.every(t => lower.includes(t))) continue;
        }
        const row = rows.get(entry.codexId);
        unifiedCandidates.push({
          kind: 'monster',
          entry,
          itemId: entry.codexId,
          pickKey: monsterPickKeys.get(entry),
          known: Boolean(unlocked[entry.codexId])
        });
      }
    }
    if (activeSubkind === 'all' || activeSubkind === 'plant') {
      for (const entry of plants) {
        const pid = String(entry.id || entry.codexId || entry.name || '');
        const known = isPlantKnown(entry);
        const idInfo = formatCodexEntryIdentity(entry, 'plant', known || view.browseAll);
        if (view.category !== 'all' && idInfo.macroCategory !== view.category) continue;
        if (view.level !== 'all') {
          const levels = creatureResourceExtractPlantLifeLevels(entry);
          if (!levels.includes(Number(view.level))) continue;
        }
        if (view.status !== 'all' && known !== (view.status === 'unlocked')) continue;
        if (curRarityFilter !== 'all' && activeSubkind !== 'plant') {
          const entryRarity = (typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(entry.rarityLabel)) || entry.rarityLabel || '';
          if (entryRarity !== curRarityFilter) continue;
        }
        if (terms.length) {
          const hay = (known || view.browseAll)
            ? `${entry.name} ${idInfo.fullClassification} ${entry.body || ''} ${entry.summary || ''} ${resourcePublicSearchText(entry, 'plant')}`
            : resourcePublicSearchText(entry, 'plant');
          const lower = hay.toLowerCase();
          if (!terms.every(t => lower.includes(t))) continue;
        }
        const resRow = plantResourceMap.get(entry.name) || plantResourceMap.get(pid);
        unifiedCandidates.push({
          kind: 'plant',
          entry,
          itemId: pid,
          pickKey: pid,
          known
        });
      }
    }

    unifiedCandidates = sortCodexDirectoryEntries(unifiedCandidates, {
      mode: sortMode,
      extractMeta: (candidate, catalogIndex) => {
        const entry = candidate.entry;
        if (candidate.kind === 'monster') {
          const row = rows.get(entry.codexId);
          const probFrac = Number(row?.probability) || 0;
          const peeked = Boolean(view.browseAll || view.peekEntry === entry.codexId || view.peekEntry === candidate.pickKey);
          const revealed = Boolean(candidate.known || peeked);
          return {
            pinTop: false,
            inHerePool: probFrac > 0,
            probFrac,
            isRevealed: revealed,
            isCollected: candidate.known,
            publicTitle: revealed ? String(entry.name || entry.codexId || '') : '',
            macroCategory: entry.category || formatCodexEntryIdentity(entry, 'creature', false).macroCategory,
            subkindRank: 0,
            catalogIndex
          };
        }
        const pid = creatureResourceEntryId(entry);
        const resRow = plantResourceMap.get(entry.name) || plantResourceMap.get(pid);
        return creatureResourceBuildSortMeta(entry, {
          domainHint: 'plant',
          known: candidate.known,
          browseAll: view.browseAll,
          peeked: UI.plantPeekEntryId === pid,
          resource: resRow,
          subkindRank: 1
        }, catalogIndex);
      }
    });
    } else {
      unifiedCandidates = selectionCache.unifiedCandidates || [];
    }
    const filteredMonsters = unifiedCandidates.filter(cItem => cItem.kind === 'monster').map(cItem => cItem.entry);

    if (!selectionCache) {
    const setupKey = JSON.stringify([
      activeSubkind,
      view.category,
      view.level,
      view.status,
      curRarityFilter,
      view.rarityOpen,
      state.enabled,
      headerCollected,
      headerTotal,
      monsterCount,
      plantCount,
      view.browseAll,
      pureChassis,
      chatRevision,
      unifiedCandidates.length,
      sortMode
    ]);
    const pageActionsHtml = `${canReset ? '<button type="button" class="aw-chip" data-aw-creature-fragment-reset="all" title="清除全部字段点亮与临时偷看；保留遭遇建卡，移除仅手动建卡的条目">全部重置</button>' : ''}`;
    const subtitleSuffix = activeSubkind === 'plant' ? ' · 植物' : (activeSubkind === 'monster' ? ' · 魔物' : '');
    const updatedHead = updateWorkbenchShellHeader(shell, {
      ctx: c,
      domainId: 'creature',
      headKey: setupKey,
      force: domainChanged,
      sharedActions: true,
      closeAriaLabel: '关闭生物图鉴',
      actionsWrapClass: 'aw-creature-fragment-controls',
      isLocked: () => Boolean(UI.creatureCodex && UI.codexConfirmDialog),
      titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">生物图鉴${subTitleSuffix(subtitleSuffix)}</span> <span class="aw-tag-pill">已收录 ${headerCollected}/${headerTotal}</span>${state.enabled || activeSubkind === 'plant' ? '' : ' <span class="aw-tag-pill">生态已关闭</span>'}</div>`,
      pageActionsHtml,
      browseToggle: {
        pressed: Boolean(view.browseAll),
        dataAttribute: 'data-aw-creature-explore="1"',
        onToggle: () => {
          clearCreaturePeek(UI);
          view.browseAll = !view.browseAll;
          view.search = '';
          triggerRender(true);
          headDiv.querySelector('[data-aw-creature-explore]')?.focus?.({ preventScroll: true });
        }
      },
      onRender: triggerRender
    });

    function subTitleSuffix(s) { return s || ''; }
    if (updatedHead && headDiv) {
      const resetAll = headDiv.querySelector('[data-aw-creature-fragment-reset="all"]');
      if (resetAll) {
        resetAll.onclick = ev => {
          ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          if (!confirmCodexReset(UI, '重置生物图鉴（含魔物与植物）的手动点亮与临时偷看？自然收录记录会保留。')) return;
          setCodexDomainSortMode(UI, 'creature', 'prob_desc', pageState);
          updateFragments(() => {
            clearCreaturePeek(UI);
            revokeCodexManualEntries(UI, opts, 'plant');
            if (dispatchJournal) return dispatchJournal('creature', { op: 'resetAll' });
            if (typeof opts.resetCreatureFragments === 'function') return opts.resetCreatureFragments();
            return undefined;
          }, '[data-aw-creature-fragment-reset="all"]');
        };
      }

    }
    if (renderStudioSubviewIfActive(shell, c, extraOpts)) {
      return;
    }

    const batchDisabled = !canBatchFeed || !filteredMonsters.length;
    const batchTitle = !filteredMonsters.length
      ? '当前筛选条件下暂无可喂给正文的生物条目'
      : '点击后将把当前筛选出的生物全部点亮（弹窗预报 Token 后确认）';
    const rarityTiers = Array.isArray(CREATURE_RARITIES) && CREATURE_RARITIES.length
      ? CREATURE_RARITIES
      : ['常见', '偶见', '罕见', '奇珍', '传说'];
    const filterControls = [
      { id: 'all', label: `全部 (${totalCount})`, active: activeSubkind === 'all', ariaPressed: activeSubkind === 'all', attrName: 'data-aw-creature-subtab', attrValue: 'all' },
      { id: 'monster', label: `魔物 (${monsterCount})`, active: activeSubkind === 'monster', ariaPressed: activeSubkind === 'monster', attrName: 'data-aw-creature-subtab', attrValue: 'monster' },
      { id: 'plant', label: `植物 (${plantCount})`, active: activeSubkind === 'plant', ariaPressed: activeSubkind === 'plant', attrName: 'data-aw-creature-subtab', attrValue: 'plant' },
      { id: 'normal', label: '普通生态', disabled: true, title: '普通生态子区尚无条目', attrName: 'data-aw-creature-subtab', attrValue: 'normal' },
      { type: 'select', key: 'category', label: '大类', attrName: 'data-aw-creature-filter', value: view.category || 'all', options: [['all', '全部'], ...categories.map(category => [category, category])] },
      { type: 'select', key: 'level', label: '生命层级', attrName: 'data-aw-creature-filter', value: view.level || 'all', options: [['all', '全部'], ...[1, 2, 3, 4, 5, 6].map(level => [String(level), `${level} 级`])] },
      { type: 'select', key: 'status', label: '收录状态', attrName: 'data-aw-creature-filter', value: view.status || 'all', options: [['all', '全部'], ['unlocked', '已收录'], ['locked', '未收录']] }
    ];
    if (activeSubkind !== 'plant') {
      filterControls.push(
        { type: 'drawer-toggle', id: 'rarity', label: curRarityFilter === 'all' ? '生态频度 ▾' : `生态频度:${curRarityFilter} ▾`, active: curRarityFilter !== 'all', title: '展开生态频度筛选' },
        { type: 'drawer', id: 'rarity', open: Boolean(view.rarityOpen), controls: [['all', '全部'], ...rarityTiers.map(tier => [tier, tier])].map(([id, label]) => ({ id, label, active: curRarityFilter === id, attrName: 'data-aw-creature-rarity-filter', attrValue: id })) }
      );
    }
    if (canBatchFeed) {
      filterControls.push({
        id: 'batch-feed',
        label: '按当前筛选喂给正文',
        attrName: 'data-aw-creature-batch-feed',
        attrValue: '1',
        disabled: batchDisabled,
        title: batchTitle
      });
    }
    updateWorkbenchFilterBar(shell, {
      visible: true,
      filterKey: setupKey,
      force: domainChanged,
      searchPlaceholder: activeSubkind === 'plant' ? '搜植物、大区、子区或城名…' : '搜生物/关键词…',
      searchValue: view.search || '',
      sort: {
        domainId: 'creature',
        value: sortMode,
        onChange: nextMode => {
          setCodexDomainSortMode(UI, 'creature', nextMode, pageState);
          triggerRender(true);
        }
      },
      controls: filterControls,
      handlers: {
        selectAttr: 'data-aw-creature-filter',
        chipAttr: 'data-aw-creature-subtab',
        onChipClick: id => {
          const nextSubkind = (id === 'monster' || id === 'plant') ? id : 'all';
          view.subkind = nextSubkind;
          view.category = 'all';
          view.selected = '';
          clearCreaturePeek(UI);
          triggerRender(true);
        },
        onDrawerToggle: id => {
          if (id === 'rarity') {
            view.rarityOpen = !view.rarityOpen;
            triggerRender(true);
          }
        },
        isLocked: () => Boolean(UI.codexConfirmDialog),
        onSelectChange: (key, val) => {
          view[key] = val;
          clearCreaturePeek(UI);
          triggerRender(true);
        }
      }
    });

    const batchFeedBtn = filterBtnsSpan.querySelector('[data-aw-creature-batch-feed]');
    filterBtnsSpan.querySelectorAll('[data-aw-creature-rarity-filter]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        view.rarity = btn.getAttribute('data-aw-creature-rarity-filter');
        view.rarityOpen = false;
        triggerRender(true);
      };
    });
    if (batchFeedBtn) {
      batchFeedBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog || view.pending || !filteredMonsters.length) return;
        const current = readCreatureState();
        const curLights = current.fragmentLights || {};
        const curUnlocked = current.unlocked || {};
        let unlitCount = 0;
        for (const entry of filteredMonsters) {
          const frags = entry.fragments || [];
          const lit = new Set([
            ...Object.keys(curLights[entry.codexId]?.encounter || {}),
            ...Object.keys(curLights[entry.codexId]?.manual || {})
          ]);
          const isFullyLit = Boolean(curUnlocked[entry.codexId]) && frags.every(f => lit.has(f.key));
          if (!isFullyLit) unlitCount += 1;
        }
        const targetIds = filteredMonsters.map(e => e.codexId);
        const totalBatchTokens = api?.codex?.estimateCreatureFeedTokens
          ? Number(api.codex.estimateCreatureFeedTokens(targetIds)) || 0
          : 0;
        const mCount = filteredMonsters.length;
        const avgTokens = mCount > 0 ? Math.round(totalBatchTokens / mCount) : 0;
        openCodexConfirmDialog(UI, {
          message: `将把当前筛选出的 ${mCount} 条生物（${unlitCount} 条未全亮）全部点亮并设为可喂给正文，预计单轮触发全档案时每条约 ${avgTokens} Tokens，整批合计约 ${totalBatchTokens} Tokens，是否继续？`,
          acceptLabel: '确认喂给正文',
          focusSelector: '[data-aw-creature-batch-feed]',
          onAccept: () => updateFragments(() => {
            clearCreaturePeek(UI);
            return dispatchJournal
              ? dispatchJournal('creature', { op: 'batchFeed', ids: targetIds })
              : opts.batchFeedCreatures(targetIds);
          }, '[data-aw-creature-batch-feed]')
        });
      };
    }
    }
    const selectedWrapper = unifiedCandidates.find(cItem =>
      cItem.itemId === view.selected
      || cItem.pickKey === view.selected
      || cItem.entry.name === view.selected
      || cItem.entry.codexId === view.selected
      || cItem.entry.id === view.selected
    ) || unifiedCandidates[0] || null;

    const selected = selectedWrapper ? selectedWrapper.entry : null;
    const selectedKind = selectedWrapper ? selectedWrapper.kind : (activeSubkind === 'plant' ? 'plant' : 'monster');
    const selectedId = selectedWrapper ? selectedWrapper.itemId : '';
    view.selected = selectedId;
    if (pageState) {
      pageState.selectedId = selectedId;
      pageState.search = view.search || '';
    }
    if (view.peekEntry !== selectedId || fragmentMode !== 'peek') {
      view.peekEntry = '';
      if (view.peekFields && typeof view.peekFields.clear === 'function') view.peekFields.clear();
    }
    if (view.peekImageId && view.peekImageId !== selectedId) {
      view.peekImageId = '';
    }
    if (UI.plantPeekEntryId && UI.plantPeekEntryId !== selectedId) {
      UI.plantPeekEntryId = '';
      UI.plantPeekImageId = '';
      if (UI.plantPeekFields && typeof UI.plantPeekFields.clear === 'function') UI.plantPeekFields.clear();
    }
    const tierLabel = entry => {
      const { min, max } = entry.lifeLevel || {};
      return min == null ? '层级未标注' : min === max ? `第${min}层级` : `第${min}–${max}层级`;
    };
    const statusLabel = entry => unlocked[entry.codexId] ? '已收录' : '未收录';

    const dirItems = selectionCache ? selectionCache.dirItems : unifiedCandidates.map(cItem => {
      const entry = cItem.entry;
      if (cItem.kind === 'plant') {
        const pid = cItem.itemId;
        const peek = creatureResourcePeekState(UI, null, 'plant', pid);
        return creatureResourceBuildDirectoryItem({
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
      }
      const concealed = hiddenMonster(entry);
      const isMonsterPeeked = Boolean(
        concealed &&
        cItem === selectedWrapper &&
        view.peekEntry === entry.codexId &&
        (view.peekFields.has('__title__') || view.peekFields.has('__all__'))
      );
      const showDirTitle = !concealed || isMonsterPeeked;
      const idInfo = formatCodexEntryIdentity(entry, 'creature', showDirTitle);
      const catBadge = showDirTitle ? (badge(entry) || idInfo.macroCategory) : idInfo.macroCategory;
      const monsterPres = resolveCodexEntryPresentation(api, 'creature', entry, 'monster');
      const monsterAdm = (monsterPres && monsterPres.admission) || entry.admission || null;
      const isCompanionRow = Boolean(monsterAdm && monsterAdm.channel === 'companion');
      const isCodexOnlyRow = Boolean(monsterAdm && monsterAdm.poolEligible === false);
      const compRow = isCompanionRow && Array.isArray(state?.companion?.rows)
        ? state.companion.rows.find(r => r && r.ref === entry.codexId)
        : null;
      const compProb = compRow ? compRow.probability : (monsterPres && Number.isFinite(monsterPres.probFrac) ? monsterPres.probFrac : 0);
      const monsterBadgeHtml = isCodexOnlyRow
        ? `<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(monsterAdm.badgeText || '仅图鉴 · 不随机刷新')}</span>`
        : (isCompanionRow
          ? `<span class="aw-tag-pill" data-aw-admission-channel="companion">伴生日常轨 · ${esc(formatEncounterPercent(compProb || 0))}</span>`
          : `<span class="aw-tag-pill">${esc(creatureProbabilityLabel(rows.get(entry.codexId)))}</span>`);
      return {
        id: cItem.pickKey,
        pickAttrName: 'data-aw-creature-pick',
        pickAttrValue: cItem.pickKey,
        active: cItem === selectedWrapper,
        locked: !showDirTitle,
        title: showDirTitle ? entry.name : `??? · 未知${idInfo.macroCategory}`,
        subtitle: `[${catBadge}] · ${tierLabel(entry)}`,
        badgeHtml: monsterBadgeHtml
      };
    });
    shell._awCreatureSelectionCache = { unifiedCandidates, dirItems, poolData, rows, occultEnabled };
    let detailHtml = `<div class="aw-note-muted">${activeSubkind === 'plant' ? '当前筛选条件下暂无植物条目。' : '当前筛选条件下暂无生物条目。'}</div>`;
    let creatureCueActive = false;
    let plantDetail = null;

    if (selected && selectedKind === 'plant') {
      const pid = selectedId;
      const record = plantRecord(selected);
      const peek = creatureResourcePeekState(UI, null, 'plant', pid);
      const policy = api?.pool?.getItemPolicy
        ? (awLoreCachedPoolPolicy(api, 'creature', pid, null) || { mode: modes[pid] || 'normal', muted: mutedIds.has(pid) })
        : { mode: modes[pid] || 'normal', muted: mutedIds.has(pid) };
      plantDetail = creatureResourceRenderDetail({
        c,
        UI,
        opts,
        api,
        kind: 'plant',
        entry: selected,
        entryId: pid,
        editBtnHtml: renderEditEntryBtnHtml(c, { domain: 'plant', entryId: pid, entry: selected }),
        resource: plantResourceMap.get(selected.name) || plantResourceMap.get(pid),
        known: record.known,
        natural: record.natural,
        manual: record.manual,
        browseAll: view.browseAll,
        peek,
        pureChassis,
        occultEnabled,
        policy,
        allowPoolMode: Boolean(api?.pool?.setItemMode || typeof opts.setCreaturePoolMode === 'function'),
        allowPoolMute: Boolean(api?.pool?.toggleItemMuted || typeof opts.toggleCreatureMuted === 'function')
      });
      detailHtml = plantDetail.html;
      creatureCueActive = plantDetail.cueActive;
    } else if (selected) {
      const row = rows.get(selected.codexId);
      const mode = modes[selected.codexId] || row?.basePoolMode || 'normal';
      const muted = mutedIds.has(selected.codexId);
      const entryLights = lights[selected.codexId] || {};
      const hasImagePeek = Boolean(!unlocked[selected.codexId] && !view.browseAll && view.peekImageId === selected.codexId);
      const hasEntryPeek = (fragmentMode === 'peek' && view.peekEntry === selected.codexId && view.peekFields.size > 0) || hasImagePeek;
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
      const resetHtml = `<button type="button" class="aw-seg-btn" data-aw-creature-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${esc(resetTitle)}">重置</button>`;
      const allowPoolMode = Boolean(api?.pool?.setItemMode || typeof opts.setCreaturePoolMode === 'function');
      const allowPoolMute = Boolean(api?.pool?.toggleItemMuted || typeof opts.toggleCreatureMuted === 'function');
      const controls = renderSegmentedPolicyHtml({
        mode,
        muted,
        modeAttr: 'data-aw-creature-pool',
        muteAttr: 'data-aw-creature-pool',
        allowDown: allowPoolMode,
        allowNormal: allowPoolMode,
        allowUp: allowPoolMode,
        allowMute: allowPoolMute,
        ariaLabel: '生物随机池与档案',
        extraHtml: resetHtml
      });
      const concealed = !unlocked[selected.codexId] && !view.browseAll;
      const titlePeeked = concealed && !view.browseAll && view.peekEntry === selected.codexId && view.peekFields.has('__title__');
      const showTrueTitle = !concealed || titlePeeked;
      const showTrueVisual = !concealed;
      const isImagePeeked = Boolean(!showTrueVisual && view.peekImageId === selected.codexId);
      const { manual = {}, encounter = {} } = concealed ? {} : entryLights;
      const hasManualRecord = Object.keys(entryLights.manual || {}).length > 0;
      const allFrags = Array.isArray(selected.fragments) ? selected.fragments : [];
      const litKeysSet = new Set([...Object.keys(encounter), ...Object.keys(manual)]);
      const isFullyLit = !concealed && allFrags.every(f => litKeysSet.has(f.key));
      const isFullPeekedNow = Boolean(concealed && view.peekEntry === selected.codexId && allFrags.length > 0 && allFrags.every(f => view.peekFields.has(f.key)));
      const canReveal = !view.browseAll;
      const mScope = selected.v2GeoScope || selected.geoScope || null;
      const mRegIds = (selected.geography?.regionIds && selected.geography.regionIds.length)
        ? selected.geography.regionIds
        : (Array.isArray(mScope && mScope.regionIds) ? mScope.regionIds : []);
      const mPlaceNames = (Array.isArray(mScope && mScope.places) ? mScope.places : [])
        .map(p => String((p && (p.term || p.raw || p.name)) || '').trim())
        .filter(Boolean);
      const regionHints = mRegIds.length >= 13
        ? ['全大陆广域']
        : (mRegIds.slice(0, 4).map(id => REGION_BY_ID[id]?.name).filter(Boolean).length
          ? mRegIds.slice(0, 4).map(id => REGION_BY_ID[id]?.name).filter(Boolean)
          : mPlaceNames.slice(0, 4));
      const exploration = `<div class="aw-lore-sec" data-aw-creature-clue="1">
        <div class="aw-lore-lbl">出没线索</div>
        <div>${regionHints.length ? `可在 ${esc(regionHints.join('、'))} 一带寻找。` : '暂无可确认的出没地貌。'}</div>
        <div class="aw-note-muted">近距遭遇后建卡，首次只点亮可观察到的档案字段。</div>
      </div>`;

      const peekBannerHtml = (!view.browseAll && hasEntryPeek)
        ? renderEntryPeekBannerHtml({ pureChassis })
        : '';
      const needsMaskActions = concealed || (!isFullyLit && !view.browseAll);
      const maskActionsHtml = needsMaskActions ? renderEntryMaskDualActionsHtml({ pureChassis, peekActive: hasEntryPeek }) : '';
      const idInfo = formatCodexEntryIdentity(selected, 'creature', showTrueTitle);

      let titleHtml;
      if (!concealed) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="${view.browseAll && !unlocked[selected.codexId] ? 'browse' : 'unlocked'}">${esc(selected.name)}</div>`;
      } else if (titlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="peek"><button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" aria-label="生物真名：盖回遮罩" title="仅临时偷看 · 点击盖回遮罩">${esc(selected.name)}</button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title"><button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="未知${esc(idInfo.macroCategory)}生物真名：临时偷看真名" title="点击临时翻开真名偷看一眼"><span class="aw-creature-mask" aria-hidden="true"></span></button></div>`;
      }
      const editBtnHtml = renderEditEntryBtnHtml(c, {
        domain: 'creature',
        entryId: selected.codexId || selected.name
      });

      const selectedMonsterPres = resolveCodexEntryPresentation(api, 'creature', selected, 'monster');
      const selectedMonsterAdm = (selectedMonsterPres && selectedMonsterPres.admission) || selected.admission || null;
      const isCompanionSel = Boolean(selectedMonsterAdm && selectedMonsterAdm.channel === 'companion');
      const isCodexOnlySel = Boolean(selectedMonsterAdm && selectedMonsterAdm.poolEligible === false);
      const compRowSel = isCompanionSel && Array.isArray(state?.companion?.rows)
        ? state.companion.rows.find(r => r && r.ref === selected.codexId)
        : null;
      const compProbSel = compRowSel ? compRowSel.probability : (selectedMonsterPres && Number.isFinite(selectedMonsterPres.probFrac) ? selectedMonsterPres.probFrac : 0);
      creatureCueActive = isCodexCueActive(opts, 'creature', selected.codexId, 'monster');
      const cueBtnHtml = `<button type="button" class="aw-chip ${creatureCueActive ? 'aw-chip--on' : ''}" data-aw-creature-cue="1" data-aw-codex-share-story="1"${pureChassis ? ' disabled' : ''}>${creatureCueActive ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;
      const normSelectedRarity = selected.rarityLabel
        ? ((typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(selected.rarityLabel)) || selected.rarityLabel)
        : '';
      const admissionChannelPill = isCodexOnlySel
        ? `<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(selectedMonsterAdm.badgeText || '仅图鉴 · 不随机刷新')}</span>`
        : (isCompanionSel
          ? `<span class="aw-tag-pill" data-aw-admission-channel="companion">伴生日常轨</span>`
          : '');
      const tagPillsHtml = `<span class="aw-tag-pill">${esc((!concealed || isFullPeekedNow) ? (selected.classification || selected.category) : idInfo.macroCategory)}</span>`
        + `<span class="aw-tag-pill">${esc(tierLabel(selected))}</span>`
        + `<span class="aw-tag-pill">${statusLabel(selected)}</span>`
        + (normSelectedRarity ? `<span class="aw-tag-pill" title="生态频度：${esc(normSelectedRarity)}" data-aw-rarity-tier="${esc(normSelectedRarity)}" data-aw-creature-rarity="1">${esc(normSelectedRarity)}</span>` : '')
        + admissionChannelPill;

      const radarExpandedHtml = formatCreatureRadar(row, true, UI.codexTheme);
      const radarHtml = view.radarOpen ? radarExpandedHtml : formatCreatureRadar(row, false, UI.codexTheme);
      shell._awCreatureRadarExpandedHtml = radarExpandedHtml;
      shell._awCreatureRadarExpandedId = selected.codexId;
      const monsterSummaryBodyHtml = isCodexOnlySel
        ? `<div class="aw-creature-pool-summary" data-aw-admission-banner="codex_only">${esc(selectedMonsterAdm.badgeText || '仅图鉴 · 不随机刷新')} · 此生物为静态图鉴或特定剧情档案，不进入日常随机遭遇池。</div>`
        : (isCompanionSel
          ? `<div class="aw-creature-pool-summary" data-aw-companion-summary="1">伴生日常轨 · 本回合入镜边际概率 ${esc(formatEncounterPercent(compProbSel || 0))}（不占用荒野遭遇池、不扣减环境安全度）</div><div data-aw-creature-radar-host="1">${radarHtml}</div>`
          : `<div data-aw-creature-radar-host="1">${radarHtml}</div>`);
      detailHtml = renderCodexDetailCard({
        titleHtml,
        editBtnHtml,
        tagPillsHtml,
        maskActionsHtml,
        cueBtnHtml,
        policyBarHtml: isCodexOnlySel ? `<span class="aw-weight-seg aw-weight-ctrl-bar" data-aw-weight-ctrl="1">${resetHtml}</span>` : controls,
        peekBannerHtml,
        illustrationHtml: renderCodexIllustrationHtml({
          imageUrl: selected.imageUrl || (Array.isArray(selected.imageUrls) && selected.imageUrls[0]),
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
          manual,
          encounter,
          peek: view.peekFields,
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

    const theme = esc(UI.codexTheme || 'journal');
    const canToggleDomainEnabled = Boolean(api?.pool?.setDomainEnabled || typeof opts.setCreatureEnabled === 'function');
    const matEvalState = awLoreCachedEvaluatedState(api, 'material', null);
    const eligiblePlantCount = Number.isFinite(Number(matEvalState?.eligibleCounts?.plant))
      ? Number(matEvalState.eligibleCounts.plant)
      : plantResourceRows.length;
    const guaranteedPlantCount = Array.isArray(matEvalState?.guaranteedRefs)
      ? matEvalState.guaranteedRefs.filter(r => String(r).startsWith('material:plant:') || String(r).startsWith('plant:')).length
      : plantResourceRows.filter(r => r && (r.guaranteedEffective || r.guaranteed)).length;
    const explanation = creaturePoolExplanation(state.enabled, state.poolSummary, monsterCount > 0, activeSubkind, eligiblePlantCount, plantCount, guaranteedPlantCount);
    const enableDemoBtnHtml = (!state.enabled && monsterCount > 0 && canToggleDomainEnabled && activeSubkind !== 'plant')
      ? ' <button type="button" class="aw-chip aw-chip--on" data-aw-creature-enable-demo="1" style="margin-left:6px;padding:1px 7px">开启生物生态</button>'
      : '';
    const poolBanner = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-creature-pool-summary="1">${esc(explanation)}${enableDemoBtnHtml}</div>`;
    const bodySig = `${activeSubkind}|sort:${sortMode}|${poolBanner}|${dirItems.map(i => `${i.id}:${i.active}:${i.title}:${i.subtitle}:${i.badgeHtml}`).join(',')}|${detailHtml}`;
    const filterKey = JSON.stringify([activeSubkind, view.category, view.level, view.status, curRarityFilter, view.search, view.browseAll, chatRevision, sortMode]);
    const existingListEl = bodyDiv.querySelector ? bodyDiv.querySelector('.aw-codex-list') : null;
    const existingReaderEl = bodyDiv.querySelector ? bodyDiv.querySelector('.aw-codex-reader') : null;
    if (!domainChanged && existingListEl && existingReaderEl && shell.creatureBodyHtml === bodySig && shell.creatureFilterKey === filterKey) return;
    const keepList = !domainChanged && shell.creatureFilterKey === filterKey;
    const keepReader = !domainChanged && shell.creatureSelected === view.selected;
    shell.creatureBodyHtml = bodySig;
    shell.creatureFilterKey = filterKey;
    shell.creatureSelected = view.selected;
    const emptyText = activeSubkind === 'plant'
      ? (plantCount === 0 ? '未检测到《世界植物拓展》词条。' : '当前筛选条件下暂无植物条目。')
      : (totalCount === 0 ? '未检测到《魔物世界书》词条。' : '当前筛选条件下暂无生物条目。');

    const creatureDirConfig = {
      items: dirItems,
      headerSlotHtml: poolBanner,
      pickAttrName: 'data-aw-creature-pick',
      emptyText,
      isLocked: () => Boolean(UI.codexConfirmDialog),
      onSelect: key => {
        const hit = unifiedCandidates.find(cItem => cItem.pickKey === key || cItem.itemId === key);
        const nextId = hit ? hit.itemId : '';
        const switched = nextId !== view.selected;
        const hadCreaturePeek = Boolean(
          view.peekEntry ||
          view.peekImageId ||
          (view.peekFields && view.peekFields.size > 0) ||
          UI.plantPeekEntryId ||
          UI.plantPeekImageId ||
          (UI.plantPeekFields && UI.plantPeekFields.size > 0)
        );
        if (switched) {
          clearCreaturePeek(UI);
          creatureResourceClearPeek(UI, null, 'plant');
        }
        view.selected = nextId;
        if (switched && hadCreaturePeek) {
          shell._awCreatureSelectionCache = null;
          shell.creatureBodyHtml = null;
          triggerRender(true);
          return;
        }
        if (shell._awCreatureSelectionCache) {
          const renderSelected = () => renderCreatureCodexPage(c, shell, pageState, {
            selectionOnly: true, creatureState: state, codexCache: extraOpts && extraOpts.codexCache
          });
          if (extraOpts && extraOpts.codexCache) awLoreWithCodexCache(extraOpts.codexCache, renderSelected);
          else renderSelected();
        } else triggerRender(true);
      }
    };
    const selectedPickKey = selectedWrapper ? selectedWrapper.pickKey : selectedId;
    const mounted = selectionCache
      ? updateCodexReaderSelection(shell, creatureDirConfig, selectedPickKey, detailHtml)
      : mountWorkbenchSplitPanes(shell, c, {
        entryKey: selectedPickKey, keepListScroll: keepList, keepReaderScroll: keepReader,
        readerHtml: detailHtml, dirCfg: creatureDirConfig
      });
    const { readerEl: readerDiv } = mounted;
    const enableDemoBtn = bodyDiv.querySelector ? bodyDiv.querySelector('[data-aw-creature-enable-demo="1"]') : null;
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
      const peek = creatureResourcePeekState(UI, null, 'plant', pid);
      bindDetailEditEntryAction(readerDiv, c, {
        domain: 'plant',
        entry: selected,
        entryId: pid,
        onRender: triggerRender
      });
      creatureResourceBindDetailActions(readerDiv, {
        c,
        UI,
        opts,
        api,
        kind: 'plant',
        entry: selected,
        entryId: pid,
        known: record.known,
        natural: record.natural,
        manual: record.manual,
        browseAll: view.browseAll,
        peek,
        idInfo: plantDetail && plantDetail.idInfo,
        cueActive: creatureCueActive,
        bindEdit: false,
        allowPoolMode: Boolean(api?.pool?.setItemMode || typeof opts.setCreaturePoolMode === 'function'),
        allowPoolMute: Boolean(api?.pool?.toggleItemMuted || typeof opts.toggleCreatureMuted === 'function'),
        revokeManualWhenNatural: false,
        onRender: triggerRender,
        onReset: () => {
          if (UI.codexConfirmDialog) return;
          revokeCodexManualEntries(UI, opts, 'plant', pid);
          if (selected.name) revokeCodexManualEntries(UI, opts, 'plant', selected.name);
          clearCreaturePeek(UI);
        },
        onOpenLightbox: element => {
          if (!element) return;
          view.lightbox = { id: pid, chatRevision, element };
          revalidateCreatureCodexLightbox(UI, readCreatureState());
        },
        onCloseLightbox: () => { if (view.lightbox && view.lightbox.id === pid) view.lightbox = null; },
        onImagePeek: () => revalidateCreatureCodexLightbox(UI, readCreatureState())
      });
      return;
    }

    const concealedImg = !Boolean(unlocked[selected.codexId]) && !view.browseAll;
    bindDetailEditEntryAction(readerDiv, c, {
      domain: 'creature',
      entry: selected,
      entryId: selected.codexId || selected.name,
      onRender: triggerRender
    });
    bindCodexDetailActions(bodyDiv, {
      UI,
      opts,
      domain: 'creature',
      domainTitle: selected.category || '生物',
      entryId: selected.codexId || selected.name,
      entry: selected,
      name: selected.name,
      title: selected.name,
      cuePayload: { domain: 'creature', subkind: 'monster', id: selected.codexId, entry: selected, name: selected.name },
      masked: concealedImg,
      onRender: triggerRender,
      fragmentSelector: '[data-aw-creature-fragment]',
      onReset: () => {
        if (UI.codexConfirmDialog) return;
        updateFragments(() => {
          clearCreaturePeek(UI);
          if (!canReset) return undefined;
          return dispatchJournal
            ? dispatchJournal('creature', { op: 'resetEntry', id: selected.codexId })
            : (typeof opts.resetCreatureFragments === 'function' ? opts.resetCreatureFragments(selected.codexId) : undefined);
        }, '[data-aw-creature-fragment-reset="entry"]');
      },
      onTitleMask: () => {
        if (UI.codexConfirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
        view.peekEntry = selected.codexId;
        if (view.peekFields.has('__title__')) view.peekFields.delete('__title__');
        else view.peekFields.add('__title__');
        setTimeout(() => bodyDiv.querySelector('[data-aw-creature-title-mask]')?.focus?.({ preventScroll: true }), 0);
      },
      onFragment: button => {
        if (UI.codexConfirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
        const key = button.getAttribute('data-aw-creature-fragment');
        if (!key) return;
        view.peekEntry = selected.codexId;
        if (view.peekFields.has(key)) view.peekFields.delete(key);
        else view.peekFields.add(key);
        setTimeout(() => Array.from(bodyDiv.querySelectorAll('[data-aw-creature-fragment]'))
          .find(control => String(control.tagName || '').toLowerCase() === 'button' && control.getAttribute('data-aw-creature-fragment') === key)?.focus?.({ preventScroll: true }), 0);
      },
      onShare: () => {
        if (!unlocked[selected.codexId] && !creatureCueActive) {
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
        view.peekEntry = selected.codexId;
        view.peekFields.add('__title__');
        (selected.fragments || []).forEach(f => { if (f && f.key) view.peekFields.add(f.key); });
        if (selected.imageUrl) view.peekImageId = selected.codexId;
      },
      onRehide: () => {
        if (UI.codexConfirmDialog) return;
        clearCreaturePeek(UI);
      },
      illustrationSpec: {
        title: selected.name,
        maskedTitle: `未知${selected.category || ''}生灵 · 临时偷看原图`,
        subtitle: selected.category,
        containMode: true,
        legacyZoomAttr: 'data-aw-creature-image-zoom',
        wrapAttrs: 'data-aw-creature-image="1"',
        onOpenLightbox: element => {
          if (!element) return;
          view.lightbox = { id: selected.codexId, chatRevision, element };
          revalidateCreatureCodexLightbox(UI, readCreatureState());
        },
        onCloseLightbox: () => { if (view.lightbox && view.lightbox.id === selected.codexId) view.lightbox = null; }
      },
      onImagePeek: nextPeek => {
        view.peekImageId = nextPeek ? selected.codexId : '';
        revalidateCreatureCodexLightbox(UI, readCreatureState());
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
                : formatCreatureRadar(radarRow, view.radarOpen, UI.codexTheme);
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
  return {
    id: 'creature',
    label: '生物',
    title: '生物图鉴',
    order: 20,
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      return Boolean(opts.api?.domains?.getEvaluatedState || typeof opts.getCreatureState === 'function');
    },
    initialState: () => ({ search: '', selectedId: '' }),
    onOpenTerm(termName, pageState, liveCtx) {
      const targetUI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const name = String(termName || '');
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
      }
    },
    clearCreaturePeek: targetUI => clearCreaturePeek(targetUI || baseCtx.UI),
    revalidateCreatureCodexLightbox: (stateOrUI, stateOrClose, close) => {
      if (stateOrUI && stateOrUI.creatureCodex) {
        return revalidateCreatureCodexLightbox(stateOrUI, stateOrClose, Boolean(close));
      }
      return revalidateCreatureCodexLightbox(baseCtx.UI, stateOrUI, Boolean(stateOrClose));
    },
    applySelection(derived, pageState, liveCtx, selectedId) {
      const UI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const view = UI && UI.creatureCodex;
      if (!view || !derived) return;
      const rows = [...(derived.monsters || []), ...(derived.plants || []), ...(derived.plantResourceRows || [])];
      const id = String(selectedId || '');
      const next = rows.find(row => row && [row.codexId, row.entryId, row.id, row.name].some(key => key != null && String(key) === id)) || null;
      if (!next) return;
      if (view.selected !== (next.codexId || next.name)) clearCreaturePeek(UI);
      view.selected = next.codexId || next.name;
      UI.codexSelectedName = next.name || view.selected;
      if (pageState) pageState.selectedId = view.selected;
    },
    render: renderCreatureCodexPage
  };
}

module.exports = {
  createCreatureCodexPage,
  createMaterialCodexPage
};
