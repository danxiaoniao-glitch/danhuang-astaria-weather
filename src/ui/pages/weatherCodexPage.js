const { esc, escStamp } = require('../host/domUtils');
const { resolveCodexOwnerDoc } = require('../host/docBridge');
const {
  openAwImageLightbox,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  readPureChassisGuard,
  confirmCodexReset,
  isCodexCueActive,
  unlockAndShareCodexEntry,
  revokeCodexManualEntries,
  openCodexConfirmDialog,
  dismissCodexConfirmDialog,
  toggleStoryShareForUnlockedEntry,
  askCodexInStory,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes } = require('../units/directoryTreeUnit');
const { sortCodexDirectoryEntries, resolveCodexDomainSortMode, setCodexDomainSortMode } = require('../units/directorySortUnit');
const { isWeatherGlobalFixedActive } = require('../../engine');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  updateWorkbenchFilterBar
} = require('../units/filterToolbarUnit');
const {
  formatLoreSections,
  extractLoreFragmentList,
  formatLoreFragmentSections,
  formatCodexEntryIdentity,
  resolveCodexEntryPresentation,
  formatCodexMonthsDisplay,
  formatCodexPeriodsDisplay,
  formatCodexBiomesDisplay,
  renderCodexDetailCard
} = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');
const { renderWeatherIcon } = require('../../icons');
const { evaluateEntryRadar } = require('../../engine');
const { REGION_BY_ID } = require('../../regions');

function createWeatherCodexPage(ctx) {
  const baseCtx = ctx || {};

  const TIER_NAMES = {
    region: '大区奇观',
    celestial: '星穹',
    micro: '微观瞬间',
    mana: '魔力',
    grace: '神恩',
    sovereign: '尊位余波',
    disaster: '灾厄'
  };

  const TIER_SHORT = {
    region: '大区',
    celestial: '星穹',
    micro: '微观',
    mana: '魔力',
    grace: '神恩',
    sovereign: '尊位',
    disaster: '灾厄'
  };

  function formatEncounterPercent(fraction) {
    const f = Number.isFinite(Number(fraction)) ? Math.max(0, Number(fraction)) : 0;
    const pct = f * 100;
    return `${pct > 0 && pct < 0.01 ? '<0.01' : Number(pct.toFixed(2))}%`;
  }

  function candidateProbabilityFraction(cand, isMuted) {
    if (isMuted || !cand) return 0;
    if (Number.isFinite(Number(cand.probability))) return Math.max(0, Number(cand.probability));
    if (Number.isFinite(Number(cand.probPct))) return Math.max(0, Number(cand.probPct) / 100);
    return 0;
  }

  function resolveWeatherEntryGeoInfo(entry, api) {
    const scope = (entry && (entry.v2GeoScope || entry.geoScope || (entry.rule && entry.rule.geoScope))) || null;
    const effGeo = api?.environment && typeof api.environment.getEffectiveGeo === 'function'
      ? api.environment.getEffectiveGeo()
      : null;
    const subById = (effGeo && effGeo.subRegionById) || {};
    const wholeIds = Array.isArray(scope && scope.wholeRegionIds) ? scope.wholeRegionIds : [];
    const regIds = (Array.isArray(entry && entry.regionIds) && entry.regionIds.length)
      ? entry.regionIds
      : (Array.isArray(scope && scope.regionIds) ? scope.regionIds : []);
    const subIds = (Array.isArray(entry && entry.subRegionIds) && entry.subRegionIds.length)
      ? entry.subRegionIds
      : (Array.isArray(scope && scope.subRegionIds) ? scope.subRegionIds : []);
    const placeNames = (Array.isArray(scope && scope.places) ? scope.places : [])
      .map(p => String((p && (p.term || p.raw || p.name)) || '').trim())
      .filter(Boolean);
    const subNames = subIds
      .filter(sid => {
        const sr = subById[sid];
        return sr && !wholeIds.includes(sr.regionId);
      })
      .map(sid => (subById[sid] && subById[sid].name) || '')
      .filter(Boolean);
    const regNames = regIds
      .map(id => (REGION_BY_ID[id] && (REGION_BY_ID[id].shortName || REGION_BY_ID[id].name)) || id)
      .filter(Boolean);
    const fineNames = [...new Set([...subNames, ...placeNames])];
    const isUnrestricted = Boolean(scope && scope.unrestricted) || regIds.length >= 13;
    let regionHint = '待探索';
    if (isUnrestricted && (!scope || (!scope.excludedRegionIds?.length && !scope.excludedSubRegionIds?.length))) {
      regionHint = '全大陆广域';
    } else if (wholeIds.length > 0 && fineNames.length === 0) {
      const wNames = wholeIds.map(id => (REGION_BY_ID[id] && (REGION_BY_ID[id].shortName || REGION_BY_ID[id].name)) || id).filter(Boolean);
      regionHint = wNames.slice(0, 5).join('、') + (wNames.length > 5 ? ' 等地' : '');
    } else if (wholeIds.length === 0 && fineNames.length > 0) {
      const fineLbl = fineNames.slice(0, 4).join('、') + (fineNames.length > 4 ? ' 等地' : '');
      regionHint = (regNames.length > 0 && regNames.length <= 4)
        ? `${regNames.join('、')}（${fineLbl}）`
        : fineLbl;
    } else if (regNames.length > 0) {
      const regLbl = regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '');
      regionHint = fineNames.length > 0
        ? `${regLbl}（含${fineNames.slice(0, 3).join('、')}${fineNames.length > 3 ? '等' : ''}）`
        : regLbl;
    } else if (fineNames.length > 0) {
      regionHint = fineNames.slice(0, 5).join('、') + (fineNames.length > 5 ? ' 等地' : '');
    }
    const subKeywords = subIds.flatMap(sid => (subById[sid] && Array.isArray(subById[sid].keywords)) ? subById[sid].keywords : []);
    const searchTokens = [...regNames, ...regIds, ...subNames, ...subKeywords, ...placeNames].filter(Boolean).join(' ');
    return { regIds, regNames, regionHint, searchTokens };
  }

  function resolveWeatherRowPoolStatus(entry, snap, candMap, mutedSet, pureChassis, api) {
    const isMuted = Boolean(entry && mutedSet.has(entry.name));
    if (!entry) {
      return { isGlobalActive: false, isFixedCycle: false, isCodexOnly: false, inHerePool: false, probFrac: 0, badgeText: '本区概率 0%' };
    }
    const pres = resolveCodexEntryPresentation(api, 'weather', entry);
    const adm = (pres && pres.admission) || entry.admission || null;
    const schedKind = (pres && pres.scheduleKind) || entry.scheduleKind || (adm && adm.scheduleKind) || 'random';
    if (adm && adm.poolEligible === false) {
      return {
        isGlobalActive: false,
        isFixedCycle: false,
        isCodexOnly: true,
        inHerePool: false,
        probFrac: 0,
        rawProbFrac: null,
        badgeText: adm.badgeText || '仅图鉴 · 不随机刷新'
      };
    }
    if (isWeatherGlobalFixedActive(entry, snap) || schedKind === 'fixed_cycle') {
      const activeNow = !pureChassis && !isMuted && (isWeatherGlobalFixedActive(entry, snap) || Boolean(pres && pres.activeHere));
      return {
        isGlobalActive: activeNow,
        isFixedCycle: true,
        isCodexOnly: false,
        inHerePool: activeNow,
        probFrac: activeNow ? 1 : 0,
        rawProbFrac: activeNow ? 1 : 0,
        badgeText: activeNow ? '周期显现 · 全域生效 100%' : '周期显现'
      };
    }
    if (pureChassis || isMuted) {
      return { isGlobalActive: false, isFixedCycle: false, isCodexOnly: false, inHerePool: false, probFrac: 0, badgeText: '本区概率 0%' };
    }
    const probFrac = candidateProbabilityFraction(candMap[entry.name], false);
    return {
      isGlobalActive: false,
      isFixedCycle: false,
      isCodexOnly: false,
      inHerePool: Boolean(candMap[entry.name] && probFrac > 0),
      probFrac,
      rawProbFrac: probFrac,
      badgeText: `本区概率 ${formatEncounterPercent(probFrac)}`
    };
  }

  function weatherPoolExplanation(entries, snap, curReg, mutedSet, pureChassis) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return '本区触发概率 0% · 随机池数量：0（未启用天象世界书）';
    }
    if (pureChassis) {
      return '本区触发概率 0% · 随机池数量：0（纯底盘留白模式）';
    }
    const rawCands = (curReg && Array.isArray(curReg.candidates)) ? curReg.candidates : [];
    const activeCands = rawCands.filter(c => c && !mutedSet.has(c.name) && candidateProbabilityFraction(c, false) > 0);
    const activeGlobals = entries.filter(e => !mutedSet.has(e.name) && isWeatherGlobalFixedActive(e, snap));
    if (activeGlobals.length && activeCands.length === 0) {
      return `全域固定生效 100%（${activeGlobals.map(e => e.name).join('、')}） · 随机池数量：0`;
    }
    if (snap && snap.location && snap.location.sanctuary && activeCands.length === 0) {
      return '本区触发概率 0% · 结界庇护（特殊天象不刷新）';
    }
    if (activeCands.length === 0) {
      return '本区触发概率 0% · 随机池数量：0（当前时令与气象无候选放行）';
    }
    const macroSum = Math.min(1, activeCands
      .filter(c => !c.isLocalOnly)
      .reduce((sum, c) => sum + candidateProbabilityFraction(c, false), 0));
    const localSum = Math.min(1, activeCands
      .filter(c => c.isLocalOnly)
      .reduce((sum, c) => sum + candidateProbabilityFraction(c, false), 0));
    const totalFraction = Math.min(1, 1 - (1 - macroSum) * (1 - localSum));
    const base = `本区触发概率 ${formatEncounterPercent(totalFraction)} · 随机池数量：${activeCands.length}（以下按概率抽取）`;
    return activeGlobals.length ? `${base} ｜ 全域固定生效：${activeGlobals.map(e => `${e.name} (100%)`).join('、')}` : base;
  }

  function hasAnyWeatherManualRecord(UI) {
    if (!UI) return false;
    if (UI.weatherManualUnlocked && Object.keys(UI.weatherManualUnlocked).length > 0) return true;
    if (UI.weatherManualLights) {
      return Object.values(UI.weatherManualLights).some(m => m && Object.keys(m).length > 0);
    }
    return false;
  }

  function clearWeatherPeekState(UI) {
    if (!UI) return;
    UI.weatherPeekEntryName = '';
    UI.weatherPeekImageName = '';
    if (UI.weatherPeekFields && typeof UI.weatherPeekFields.clear === 'function') {
      UI.weatherPeekFields.clear();
    }
  }

  function openCodexVeilPreview(doc, entry) {
    if (!doc || !entry || !entry.imageUrl) return null;
    return openAwImageLightbox(doc, entry.imageUrl, entry.name, TIER_NAMES[entry.tier] || entry.tier);
  }

  function renderWeatherCodexPage(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const sortMode = resolveCodexDomainSortMode(UI, 'weather', pageState);
    const opts = c.opts || {};
    const snap = UI.snapshot;
    const cm = UI.codexModal;
    const forceRebuild = Boolean(extraOpts && extraOpts.forceRebuild);
    const domainChanged = Boolean(extraOpts && extraOpts.domainChanged);
    const devStudio = c.devStudio || baseCtx.devStudio || null;

    const triggerRender = (force = true) => {
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
      else if (typeof c.requestRender === 'function') c.requestRender(force);
    };

    const api = opts.api;
    const readPoolPolicy = () => {
      if (typeof c.readUiPoolPolicy === 'function') return c.readUiPoolPolicy();
      const raw = api?.pool?.getGlobalPolicy
        ? api.pool.getGlobalPolicy('weather')
        : (typeof opts.getPoolPolicy === 'function' ? opts.getPoolPolicy() : null);
      return {
        unlockedMode: (raw && raw.unlockedMode) || 'normal',
        hideSeenOnMap: Boolean(raw && raw.hideSeenOnMap)
      };
    };
    const canSetGlobalPolicy = Boolean(api?.pool?.setGlobalPolicy || typeof opts.setPoolPolicy === 'function');
    const writeGlobalPolicy = patch => (
      api?.pool?.setGlobalPolicy
        ? Promise.resolve(api.pool.setGlobalPolicy('weather', patch))
        : (typeof opts.setPoolPolicy === 'function' ? Promise.resolve(opts.setPoolPolicy(patch)) : Promise.resolve())
    );

    if (shell.searchInp) {
      shell.searchInp.setAttribute('placeholder', '搜天象、大区、子区或城名…');
    }

    const isDev = devStudio && typeof devStudio.isDevEditionAvailable === 'function'
      ? devStudio.isDevEditionAvailable()
      : (typeof buildTavernWorldbookEntry === 'function');
    const isPlayer = devStudio && typeof devStudio.isPlayerEdition === 'function'
      ? devStudio.isPlayerEdition()
      : (typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player');

    if (!isDev) {
      UI.codexDevOpen = false;
      UI.codexCovenantOpen = false;
    }

    const cat = api?.domains?.getCatalog
      ? api.domains.getCatalog('weather')
      : (typeof opts.getCatalog === 'function' ? opts.getCatalog() : null);
    const entries = (cat && Array.isArray(cat.enabled)) ? cat.enabled : [];
    const codex = (api?.codex?.getDomainCodex
      ? api.codex.getDomainCodex('weather')
      : (typeof opts.getCodex === 'function' ? opts.getCodex() : null)) || { unlocked: {} };
    const chatRev = String((snap && (snap.chatId || snap.sessionKey || snap.msgId)) || '');
    if (UI._weatherManualChatRev !== undefined && UI._weatherManualChatRev !== chatRev) {
      if (Object.keys(codex.unlocked || {}).length > 0) {
        UI.weatherManualUnlocked = {};
        UI.weatherManualLights = {};
        UI.weatherRevokedManual = {};
      }
      clearWeatherPeekState(UI);
      dismissCodexConfirmDialog(UI);
    }
    UI._weatherManualChatRev = chatRev;

    if (!UI.weatherPeekFields || typeof UI.weatherPeekFields.has !== 'function') {
      UI.weatherPeekFields = new Set();
    }
    if (!UI.weatherManualLights || typeof UI.weatherManualLights !== 'object') {
      UI.weatherManualLights = {};
    }
    if (!UI.weatherRevokedManual || typeof UI.weatherRevokedManual !== 'object') {
      UI.weatherRevokedManual = {};
    }

    const revokedManual = UI.weatherRevokedManual;
    const naturalUnlocked = {};
    Object.entries((codex && codex.unlocked) || {}).forEach(([k, v]) => {
      if (v && !revokedManual[k]) naturalUnlocked[k] = v;
    });
    const unlocked = Object.assign({}, UI.weatherManualUnlocked || {}, naturalUnlocked);

    const pureChassis = readPureChassisGuard(opts);
    const fragmentMode = 'peek';
    let nextTurnCueSig = '';
    try {
      nextTurnCueSig = (api?.injection?.getNextTurnCues?.() || []).map(row =>
        `${row.domain}:${row.subkind || ''}:${row.entryId}`).join('|');
    } catch (e) { /* render inactive; mutations report their own API errors */ }
    const domainPol = api?.pool?.listDomainPolicies ? api.pool.listDomainPolicies('weather') : null;
    const blacklistArr = domainPol ? (domainPol.downIds || []) : (typeof opts.getBlacklist === 'function' ? (opts.getBlacklist() || []) : []);
    const blacklistSet = new Set(blacklistArr);
    const mutedArr = domainPol ? (domainPol.mutedIds || []) : (typeof opts.getMutedPool === 'function' ? (opts.getMutedPool() || []) : []);
    const mutedSet = new Set(mutedArr);
    const pinsAll = (api?.pool?.getChasePins
      ? api.pool.getChasePins()
      : (typeof opts.getChasePins === 'function' ? opts.getChasePins() : null)) || { items: [] };
    const chasedArr = Array.from(new Set((pinsAll.items || []).map(it => it && it.name).filter(Boolean)));
    const chasedSet = new Set(chasedArr);
    const poolPolicy = readPoolPolicy();
    const curReg = snap && snap.currentRegion;
    const candMap = {};
    ((curReg && curReg.candidates) || []).forEach(cand => { candMap[cand.name] = cand; });

    const peekFieldsSig = Array.from(UI.weatherPeekFields).sort().join(',');
    const manualLightsSig = JSON.stringify(UI.weatherManualLights);
    const stateKey = `${entries.length}|${Object.keys(unlocked).sort().join(',')}|${blacklistArr.join(',')}|${mutedArr.join(',')}|${chasedArr.join(',')}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${curReg ? curReg.id : ''}|${((curReg && curReg.candidates) || []).length}|${((snap && snap.globalPhenomena) || []).map(g => g && g.name).join(',')}|${snap && snap.time ? snap.time.day : ''}|${UI.codexBrowseAll}|${fragmentMode}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}|${UI.codexSelectedName}|${UI.weatherPeekEntryName || ''}|${UI.weatherPeekImageName || ''}|${peekFieldsSig}|${manualLightsSig}|${pureChassis}|${nextTurnCueSig}|${UI.codexRadarExpanded}|${UI.codexTheme}|${UI.codexStyleMenuOpen}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${UI.codexDevOpen}|${UI.codexCovenantOpen}|${UI.iconMode}|${sortMode}`;
    if (!forceRebuild && !domainChanged && cm && cm._awKey === stateKey) return;
    if (cm) cm._awKey = stateKey;

    if (shell.searchInp && (!shell.isComposing || !shell.isComposing()) && shell.searchInp.value !== (UI.codexSearch || '')) {
      shell.searchInp.value = UI.codexSearch || '';
    }
    shell.filtersDiv.style.display = (UI.codexDevOpen || UI.codexCovenantOpen) ? 'none' : 'flex';

    const searchTerms = String(UI.codexSearch || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const totalCount = entries.length;
    const unlockedCount = entries.filter(e => Boolean(unlocked[e.name])).length;

    const filteredSource = entries.filter(e => {
      if (UI.codexFilterTier !== 'all' && e.tier !== UI.codexFilterTier) return false;
      const isUnl = Boolean(unlocked[e.name]);
      const rowStatus = resolveWeatherRowPoolStatus(e, snap, candMap, mutedSet, pureChassis, api);
      if (UI.codexFilterStatus === 'unlocked' && !isUnl) return false;
      if (UI.codexFilterStatus === 'here' && !rowStatus.inHerePool) return false;
      if (UI.codexFilterStatus === 'chased' && !chasedSet.has(e.name)) return false;
      if (UI.codexFilterStatus === 'blacklisted' && !blacklistSet.has(e.name)) return false;
      if (UI.codexFilterStatus === 'muted' && !mutedSet.has(e.name)) return false;
      if (searchTerms.length) {
        // Strict mask protection: cand alone NEVER unmasks entry name or prose in search!
        const revealedForSearch = isUnl;
        const geoInfo = resolveWeatherEntryGeoInfo(e, api);
        const hay = revealedForSearch
          ? `${e.name} ${e.summary} ${e.content} ${geoInfo.searchTokens}`.toLowerCase()
          : `${TIER_NAMES[e.tier] || ''} ${geoInfo.searchTokens}`.toLowerCase();
        if (!searchTerms.every(term => hay.includes(term))) return false;
      }
      return true;
    });

    const filtered = sortCodexDirectoryEntries(filteredSource, {
      mode: sortMode,
      extractMeta: (entry, catalogIndex) => {
        const rowStatus = resolveWeatherRowPoolStatus(entry, snap, candMap, mutedSet, pureChassis, api);
        const isCollected = Boolean(unlocked[entry.name]);
        const isPeeked = UI.weatherPeekEntryName === entry.name || UI.weatherPeekFields.has('__all__');
        const isRevealed = Boolean(isCollected || UI.codexBrowseAll || isPeeked);
        return {
          pinTop: Boolean(rowStatus.isGlobalActive),
          inHerePool: Boolean(rowStatus.inHerePool),
          probFrac: rowStatus.probFrac,
          isRevealed,
          isCollected,
          publicTitle: isRevealed ? entry.name : '',
          macroCategory: TIER_NAMES[entry.tier] || entry.tier || '',
          catalogIndex
        };
      }
    });

    const selected = filtered.find(e => e.name === UI.codexSelectedName) || entries.find(e => e.name === UI.codexSelectedName) || filtered[0] || null;
    if (selected && !UI.codexSelectedName) UI.codexSelectedName = selected.name;
    if (UI._weatherLastSelectedName && (!selected || UI._weatherLastSelectedName !== selected.name)) {
      clearWeatherPeekState(UI);
    }
    UI._weatherLastSelectedName = selected ? selected.name : '';
    if (UI.weatherPeekEntryName && (!selected || UI.weatherPeekEntryName !== selected.name)) {
      UI.weatherPeekEntryName = '';
    }
    if (UI.weatherPeekImageName && (!selected || UI.weatherPeekImageName !== selected.name)) {
      UI.weatherPeekImageName = '';
    }
    if (pageState) {
      pageState.selectedId = UI.codexSelectedName || '';
      pageState.search = UI.codexSearch || '';
      pageState.peekEntryId = UI.weatherPeekEntryName || '';
      pageState.peekImageEntryId = UI.weatherPeekImageName || '';
      pageState.peekFields = UI.weatherPeekFields;
    }

    // 1. Header (aligned with Creature Codex: 已收录 x/总数 + 全部重置 + 全览)
    const headKey = `${unlockedCount}|${totalCount}|${UI.codexBrowseAll}|${pureChassis}`;
    const pageActionsHtml = `<button type="button" class="aw-chip" data-aw-weather-fragment-reset="all" data-aw-codex-fragment-reset="all" title="清除全部手动字段点亮与临时偷看；保留剧情遭遇收录，移除仅手动点亮的条目">全部重置</button>`;

    const updatedHead = updateWorkbenchShellHeader(shell, {
      ctx: c,
      domainId: 'weather',
      headKey,
      force: domainChanged,
      sharedActions: true,
      isDev,
      isPlayer,
      closeAriaLabel: '关闭天象图鉴',
      actionsWrapClass: 'aw-creature-fragment-controls',
      isLocked: () => Boolean(UI.codexConfirmDialog),
      titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">天象图鉴</span> <span class="aw-tag-pill">已收录 ${unlockedCount}/${totalCount}</span></div>`,
      pageActionsHtml,
      browseToggle: {
        pressed: Boolean(UI.codexBrowseAll),
        dataAttribute: 'data-aw-weather-explore="1"',
        onToggle: () => {
          clearWeatherPeekState(UI);
          UI.codexBrowseAll = !UI.codexBrowseAll;
          if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') c.pageRegistry.clearSubviews();
          else {
            UI.codexDevOpen = false;
            UI.codexCovenantOpen = false;
          }
          triggerRender(true);
        }
      },
      onRender: triggerRender
    });

    if (updatedHead && shell.headDiv) {
      const resetAllBtn = shell.headDiv.querySelector('[data-aw-weather-fragment-reset="all"]');
      if (resetAllBtn) {
        resetAllBtn.onclick = ev => {
          ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          if (!confirmCodexReset(UI, '重置天象图鉴的手动点亮与临时偷看？自然收录记录会保留。')) return;
          revokeCodexManualEntries(UI, opts, 'weather');
          setCodexDomainSortMode(UI, 'weather', 'prob_desc', pageState);
          triggerRender(true);
          shell.headDiv.querySelector('[data-aw-weather-fragment-reset="all"]')?.focus?.({ preventScroll: true });
        };
      }

    }

    if (renderStudioSubviewIfActive(shell, c, extraOpts)) {
      return;
    }

    shell.bodyDiv.setAttribute('class', 'aw-codex-body');

    // 2. Filter Chips + Tier & Pref Sub-drawers
    const filterKey = `${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${blacklistArr.length}|${mutedArr.length}|${chasedArr.length}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|sort:${sortMode}`;
    const activeTierShort = UI.codexFilterTier !== 'all' ? (TIER_SHORT[UI.codexFilterTier] || '') : '';
    const tierBtnLbl = activeTierShort ? `层级:${activeTierShort} ▾` : '层级 ▾';
    const um = poolPolicy.unlockedMode;
    const hasPrefActive = um !== 'normal' || Boolean(poolPolicy.hideSeenOnMap);

    const prefDrawerControls = [];
    if (canSetGlobalPolicy) {
      const nextUm = um === 'normal' ? 'downweight' : (um === 'downweight' ? 'mute' : 'normal');
      const umLabel = um === 'mute' ? '已录池:暂退' : (um === 'downweight' ? '已录池:降权4%' : '已录池:常态');
      prefDrawerControls.push({
        id: 'unlmode',
        label: umLabel,
        attrName: 'data-aw-cx-unlmode',
        attrValue: nextUm,
        active: um !== 'normal',
        title: '点击切换已收录天象的随机池策略（常态 → 降权4% → 暂退）',
        onClick: (_ev, btn) => {
          const nextMode = btn.getAttribute('data-aw-cx-unlmode') || 'normal';
          writeGlobalPolicy({ unlockedMode: nextMode }).then(() => { triggerRender(true); });
        }
      });
      prefDrawerControls.push({
        id: 'hideseen',
        label: poolPolicy.hideSeenOnMap ? '预报隐已录:开' : '预报隐已录:关',
        attrName: 'data-aw-cx-hideseen',
        attrValue: '1',
        active: Boolean(poolPolicy.hideSeenOnMap),
        title: '开启后地图大区气泡不再显示已收录的非灾厄天象',
        onClick: () => {
          writeGlobalPolicy({ hideSeenOnMap: !poolPolicy.hideSeenOnMap }).then(() => { triggerRender(true); });
        }
      });
    }
    if ((blacklistArr.length > 0 || mutedArr.length > 0) && (Boolean(api?.pool?.clearDomainPolicies) || typeof opts.clearBlacklist === 'function' || typeof opts.clearMutedPool === 'function')) {
      prefDrawerControls.push({
        id: 'unblockall',
        label: '恢复权重',
        attrName: 'data-aw-cx-unblockall',
        attrValue: '1',
        title: '恢复所有降权/暂退天象的正常随机权重',
        onClick: () => {
          if (api?.pool?.clearDomainPolicies) {
            Promise.resolve(api.pool.clearDomainPolicies('weather', { down: true, muted: true })).then(() => { triggerRender(true); });
          } else {
            Promise.all([
              typeof opts.clearBlacklist === 'function' ? Promise.resolve(opts.clearBlacklist()) : Promise.resolve(),
              typeof opts.clearMutedPool === 'function' ? Promise.resolve(opts.clearMutedPool()) : Promise.resolve()
            ]).then(() => { triggerRender(true); });
          }
        }
      });
    }

    updateWorkbenchFilterBar(shell, {
      visible: true,
      filterKey,
      searchPlaceholder: '搜天象、大区、子区或城名…',
      searchValue: UI.codexSearch || '',
      sort: {
        domainId: 'weather',
        value: sortMode,
        onChange: nextMode => {
          setCodexDomainSortMode(UI, 'weather', nextMode, pageState);
          if (typeof c.savePrefs === 'function') c.savePrefs();
          triggerRender(true);
        }
      },
      controls: [
        ...[
          ['all', '全部', 0],
          ['here', '本区', 0],
          ['unlocked', '已录', 0],
          ['chased', '增权', chasedArr.length],
          ['blacklisted', '降权', blacklistArr.length],
          ['muted', '暂退', mutedArr.length]
        ].map(([id, label, count]) => ({
          id,
          label,
          count,
          attrName: 'data-aw-cx-st',
          attrValue: id,
          active: UI.codexFilterStatus === id
        })),
        {
          type: 'drawer-toggle',
          id: 'tier',
          label: tierBtnLbl,
          active: UI.codexFilterTier !== 'all' || UI.codexTierMenuOpen,
          title: '按天象层级筛选'
        },
        {
          type: 'drawer-toggle',
          id: 'pref',
          label: '偏好 ▾',
          active: hasPrefActive || UI.codexPrefMenuOpen,
          title: '展开随机池避让与预报显隐偏好'
        },
        {
          type: 'drawer',
          id: 'tier',
          open: Boolean(UI.codexTierMenuOpen),
          controls: [
            ['all', '全部'], ['region', '大区'], ['celestial', '星穹'], ['micro', '微观'],
            ['mana', '魔力'], ['grace', '神恩'], ['sovereign', '尊位'], ['disaster', '灾厄']
          ].map(([id, label]) => ({
            id,
            label,
            attrName: 'data-aw-cx-tr',
            attrValue: id,
            active: UI.codexFilterTier === id,
            onClick: (_ev, btn) => {
              UI.codexFilterTier = btn.getAttribute('data-aw-cx-tr') || 'all';
              UI.codexTierMenuOpen = false;
              triggerRender(true);
            }
          }))
        },
        {
          type: 'drawer',
          id: 'pref',
          open: Boolean(UI.codexPrefMenuOpen),
          controls: prefDrawerControls
        }
      ],
      handlers: {
        chipAttr: 'data-aw-cx-st',
        menuAttr: 'data-aw-cx-menu',
        isLocked: () => Boolean(UI.codexConfirmDialog),
        onChipClick: st => {
          UI.codexFilterStatus = st || 'all';
          triggerRender(true);
        },
        onDrawerToggle: m => {
          if (m === 'tier') {
            UI.codexTierMenuOpen = !UI.codexTierMenuOpen;
            if (UI.codexTierMenuOpen) UI.codexPrefMenuOpen = false;
          } else if (m === 'pref') {
            UI.codexPrefMenuOpen = !UI.codexPrefMenuOpen;
            if (UI.codexPrefMenuOpen) UI.codexTierMenuOpen = false;
          }
          triggerRender(true);
        }
      }
    });

    // 3. Body: Pool Summary Banner + DirectoryTreeUnit + Reader
    const curFilterSig = `${UI.codexBrowseAll}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}|sort:${sortMode}`;
    const shouldKeepListScroll = UI._lastCxFilterSig === curFilterSig;
    UI._lastCxFilterSig = curFilterSig;

    const theme = esc(UI.codexTheme || 'journal');
    const poolExplanation = weatherPoolExplanation(entries, snap, curReg, mutedSet, pureChassis);
    const poolBannerHtml = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-weather-pool-summary="1" data-aw-codex-pool-summary="1">${esc(poolExplanation)}</div>`;

    const dirItems = filtered.map(e => {
      const unl = Boolean(unlocked[e.name]);
      const cand = candMap[e.name];
      const isMuted = mutedSet.has(e.name);
      const isSel = selected && selected.name === e.name;
      // Strict mask fix: cand && !unl NEVER unmasks directory title or adds green highlight!
      const isPeekedRow = Boolean(
        isSel && !unl && !UI.codexBrowseAll && (
          UI.weatherPeekEntryName === e.name
          || UI.weatherPeekFields.has('__all__')
          || UI.weatherPeekFields.has('__title__')
        )
      );
      const revealed = Boolean(unl || UI.codexBrowseAll || isPeekedRow);
      const rowStatus = resolveWeatherRowPoolStatus(e, snap, candMap, mutedSet, pureChassis, api);
      const probBadge = `<span class="aw-tag-pill"${rowStatus.isCodexOnly ? ' data-aw-admission-badge="codex_only"' : (rowStatus.isFixedCycle ? ' data-aw-schedule-kind="fixed_cycle"' : '')}>${esc(rowStatus.badgeText)}</span>`;
      const tierCleanLabel = TIER_NAMES[e.tier] || formatCodexEntryIdentity(e, 'weather', false).macroCategory || '天象';

      return {
        id: e.name,
        pickAttrName: 'data-aw-cx-pick',
        pickAttrValue: e.name,
        active: isSel,
        locked: !revealed,
        muted: isMuted,
        iconHtml: renderWeatherIcon(revealed ? e.iconKey : 'cloudy', UI.iconMode, 15),
        title: revealed ? e.name : `??? · 未知${tierCleanLabel}`,
        subtitle: `[${tierCleanLabel}]`,
        badgeHtml: probBadge
      };
    });

    let readerHtml = '';
    if (!selected) {
      readerHtml = '<div class="aw-note-muted">点击左侧条目查看风物纪要与触发线索。</div>';
    } else {
      const unl = unlocked[selected.name];
      const isUnl = Boolean(unl);
      const isNaturalEnc = Boolean(naturalUnlocked[selected.name] && !unl?.syncedFromMemo && !(UI.weatherManualUnlocked && UI.weatherManualUnlocked[selected.name]));
      const manualMap = (UI.weatherManualLights && UI.weatherManualLights[selected.name]) || {};
      const hasManualFields = Object.keys(manualMap).length > 0;
      const isManualEntry = Boolean((UI.weatherManualUnlocked && UI.weatherManualUnlocked[selected.name]) || hasManualFields || unl?.syncedFromMemo);
      const isBlkSel = blacklistSet.has(selected.name);
      const isMutedSel = mutedSet.has(selected.name);
      const isChasedSel = chasedSet.has(selected.name);

      const isFullPeeked = Boolean(!isUnl && !UI.codexBrowseAll && (UI.weatherPeekEntryName === selected.name || UI.weatherPeekFields.has('__all__')));
      const hasPartialPeek = Boolean(!isUnl && !UI.codexBrowseAll && UI.weatherPeekFields.size > 0);
      const isTitlePeeked = Boolean(!isUnl && !UI.codexBrowseAll && (isFullPeeked || UI.weatherPeekFields.has('__title__')));
      const isImagePeekedSel = Boolean(!isUnl && !UI.codexBrowseAll && !isFullPeeked && UI.weatherPeekImageName === selected.name);
      const showTrueTitle = Boolean(isUnl || UI.codexBrowseAll || isTitlePeeked);
      const showTrueVisual = Boolean(isUnl || UI.codexBrowseAll || isFullPeeked);

      const selectedPres = resolveCodexEntryPresentation(api, 'weather', selected);
      const selectedRowStatus = resolveWeatherRowPoolStatus(selected, snap, candMap, mutedSet, pureChassis, api);
      const selectedGeoInfo = resolveWeatherEntryGeoInfo(selected, api);
      const regionHint = selectedRowStatus.isCodexOnly && !selectedGeoInfo.regNames.length && selectedGeoInfo.regionHint === '待探索'
        ? '仅图鉴档案'
        : selectedGeoInfo.regionHint;
      const monthHint = formatCodexMonthsDisplay(
        selectedPres?.allowedMonths || selected.allowedMonths || selected.months,
        selectedPres?.excludedMonths || selected.excludedMonths
      );
      const periodHint = formatCodexPeriodsDisplay(selectedPres?.allowedPeriods || selected.allowedPeriods || selected.periods);
      const biomeHint = formatCodexBiomesDisplay(selectedPres?.biomeIds || selected.biomeIds, api);

      const canResetEntry = Boolean(isManualEntry || isFullPeeked || hasPartialPeek || isImagePeekedSel);
      const resetTitle = canResetEntry
        ? '清除本条目字段点亮与临时偷看；若仅手动点亮则退回未收录'
        : '当前条目尚无手动点亮或临时偷看记录可重置';
      const resetBtnHtml = `<button type="button" class="aw-seg-btn" data-aw-weather-fragment-reset="entry" data-aw-codex-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${esc(resetTitle)}">重置</button>`;

      const isDisasterEntry = selected.tier === 'disaster';
      const canApiMode = Boolean(api?.pool?.setItemMode);
      const canApiMute = Boolean(api?.pool?.toggleItemMuted);
      const canWeightCtrl = !isDisasterEntry && !selectedRowStatus.isCodexOnly && !selectedRowStatus.isFixedCycle && (
        canApiMode || canApiMute ||
        typeof opts.toggleChasePin === 'function' ||
        typeof opts.toggleBlacklist === 'function' ||
        typeof opts.toggleMutedPool === 'function'
      );
      const weightGroupHtml = canWeightCtrl
        ? renderSegmentedPolicyHtml({
          mode: isBlkSel ? 'down' : (isChasedSel ? 'up' : 'normal'),
          muted: isMutedSel,
          exclusiveWithMute: true,
          entryValue: selected.name,
          allowDown: canApiMode || typeof opts.toggleBlacklist === 'function',
          allowNormal: true,
          allowUp: canApiMode || typeof opts.toggleChasePin === 'function',
          allowMute: canApiMute || typeof opts.toggleMutedPool === 'function',
          downAttr: 'data-aw-cx-blk',
          normalAttr: 'data-aw-cx-norm',
          upAttr: 'data-aw-cx-chase',
          muteAttr: 'data-aw-cx-mute',
          downTitle: '压低随机权重至极低频（约 4%）',
          normalTitle: '恢复默认随机权重与随机池状态',
          upTitle: '提高此天象随机权重（4倍权重）',
          muteTitle: '暂时退出随机池（图鉴仍完整保留）',
          extraHtml: resetBtnHtml
        })
        : `<span class="aw-weight-seg aw-weight-ctrl-bar" data-aw-weight-ctrl="1">${resetBtnHtml}</span>`;

      let radar = null;
      if (!selectedRowStatus.isCodexOnly && api?.environment?.evaluateItemNDim) {
        const evalRadar = api.environment.evaluateItemNDim('weather', selected.name, {
          regionId: UI.selectedRegionId || (snap && snap.location && snap.location.regionId) || undefined
        });
        if (evalRadar) {
          radar = Object.assign({}, evalRadar, { isBlacklisted: isBlkSel, isBlocked: isBlkSel });
        }
      }
      if (!selectedRowStatus.isCodexOnly && !radar) {
        radar = evaluateEntryRadar(selected, snap, { isBlacklisted: isBlkSel });
      }
      let radarHtml = '';
      if (selectedRowStatus.isCodexOnly) {
        radarHtml = `<div class="aw-creature-pool-summary" data-aw-admission-banner="codex_only">${esc(selectedRowStatus.badgeText)} · 此词条为静态图鉴或特定星历/剧情档案，不参与日常随机刷新池；对话提及关键词将按需唤醒，或点击上方「告诉正文」本轮引入。</div>`;
      } else if (radar) {
        const compactProb = selectedRowStatus.isFixedCycle
          ? (selectedRowStatus.isGlobalActive ? '周期显现 · 当前客观在场 (100%)' : '周期显现 · 当前不在周期窗口')
          : (radar.probPct > 0 ? `概率 ${radar.probPct}%` : '暂未就绪 (0%)');
        const formulaTxt = radar.inCandidatePool
          ? `P ≈ 池门控 × (权重 ${radar.weight} / 池总权 ${radar.totalWeight}) = ${radar.probPct}%（并发 ${radar.poolCount} 项）`
          : `P = 0%（实时天象：${radar.baseLabel} · 需先满足下方绿灯门槛与三维区间）`;
        const sanitizeTip = tip => (!showTrueTitle && selected.name)
          ? String(tip || '').split(selected.name).join('该天象')
          : String(tip || '');
        radarHtml = renderNDimViewHtml({
          renderer: 'polygon-radar',
          theme: UI.codexTheme || 'journal',
          panelAttrs: 'data-aw-cx-radarpanel="1"',
          toggle: {
            attr: 'data-aw-cx-radartog="1" data-aw-radar-toggle="1"',
            expanded: Boolean(UI.codexRadarExpanded),
            title: '点击展开/收起实时三维天气运算与概率提升建议',
            labelHtml: `<b>◎ 雷达=寻踪条件</b> · ${esc(radar.regionName)} · ${esc(compactProb)} · 三维契合 ${radar.syncPct}%`,
            hintText: UI.codexRadarExpanded ? '收起雷达 ▾' : '展开三维演算 ▸'
          },
          dimensions: [
            {
              label: radar.axes.temp.label,
              current: radar.axes.temp.current,
              min: radar.axes.temp.min,
              max: radar.axes.temp.max,
              ok: radar.axes.temp.ok,
              targetText: radar.axes.temp.targetText
            },
            {
              label: radar.axes.moist.label,
              current: radar.axes.moist.current,
              min: radar.axes.moist.min,
              max: radar.axes.moist.max,
              ok: radar.axes.moist.ok,
              targetText: radar.axes.moist.targetText
            },
            {
              label: radar.axes.magic.label,
              current: radar.axes.magic.current,
              min: radar.axes.magic.min,
              max: radar.axes.magic.max,
              ok: radar.axes.magic.ok,
              targetText: radar.axes.magic.targetText
            }
          ],
          gates: radar.gates,
          formula: formulaTxt,
          tipsTitle: '如何提高触发概率',
          tips: (radar.tips || []).map(sanitizeTip),
          classicTriLabels: true
        });
      }

      const editBtnHtml = renderEditEntryBtnHtml(c, {
        domain: 'weather',
        entryId: selected.name
      });

      const isSharedNow = isCodexCueActive(opts, 'weather', selected.entryId ?? selected.id ?? selected.name);
      const shareBtnHtml = `<button type="button" class="aw-chip ${isSharedNow ? 'aw-chip--on' : ''}" data-aw-codex-share-story="1"${pureChassis ? ' disabled aria-disabled="true"' : ''} title="${pureChassis ? '纯底盘模式开启中：不可写入故事正文' : (isSharedNow ? '点击撤回本回合对故事正文的同步' : '把本条天象已知信息排入下一轮故事正文')}">${isSharedNow ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;

      let titleHtml;
      if (isUnl || UI.codexBrowseAll) {
        const canRetractTitle = isManualEntry && !isNaturalEnc && !UI.codexBrowseAll && fragmentMode === 'story';
        titleHtml = canRetractTitle
          ? `<div class="aw-card-title" data-aw-weather-title="unlocked">${renderWeatherIcon(selected.iconKey, UI.iconMode, 18)}<button type="button" class="aw-creature-fragment aw-creature-fragment--manual aw-creature-title-btn" data-aw-weather-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="manual" aria-pressed="true" title="已手动点亮收录 · 点击撤回并盖回遮罩">${esc(selected.name)}</button></div>`
          : `<div class="aw-card-title" data-aw-weather-title="${UI.codexBrowseAll && !isUnl ? 'browse' : 'unlocked'}">${renderWeatherIcon(selected.iconKey, UI.iconMode, 18)}<span>${esc(selected.name)}</span></div>`;
      } else if (isTitlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-weather-title="peek">${renderWeatherIcon(selected.iconKey, UI.iconMode, 18)}<button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-weather-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" title="仅临时偷看 · 点击盖回遮罩">${esc(selected.name)}</button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title">${renderWeatherIcon('cloudy', UI.iconMode, 18)}<button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-weather-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="未知${esc(TIER_NAMES[selected.tier] || '天象')}真名：${fragmentMode === 'story' ? '点亮并记入图鉴' : '临时偷看真名'}" title="${fragmentMode === 'story' ? '点击点亮真名并记入图鉴（告诉故事正文）' : '点击临时翻开真名偷看一眼'}"><span class="aw-creature-mask" aria-hidden="true"></span></button><span class="aw-note-muted" style="font-size:12px">??? · 未知${esc(TIER_NAMES[selected.tier] || '天象')}</span></div>`;
      }

      const selTierClean = TIER_NAMES[selected.tier] || formatCodexEntryIdentity(selected, 'weather', false).macroCategory || '天象';
      const maskActionsHtml = !isUnl && !UI.codexBrowseAll ? renderEntryMaskDualActionsHtml({ pureChassis, peekActive: isFullPeeked || hasPartialPeek }) : '';
      const admissionPillHtml = selectedRowStatus.isCodexOnly
        ? `<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(selectedRowStatus.badgeText)}</span>`
        : (selectedRowStatus.isFixedCycle
          ? `<span class="aw-tag-pill" data-aw-schedule-kind="fixed_cycle">周期显现 · ${selectedRowStatus.isGlobalActive ? '当前客观在场' : '未到窗口'}</span>`
          : '');
      const tagPillsHtml = `<span class="aw-tag-pill">${esc(selTierClean)}</span><span class="aw-tag-pill">${isUnl ? '已收录' : '未收录'}</span>${admissionPillHtml}`;
      const periodBiomeSuffix = `${periodHint && periodHint !== '昼夜皆可' ? ` ｜ 时段：${periodHint}` : ''}${biomeHint ? ` ｜ 亲和地貌：${biomeHint}` : ''}`;

      const imgHtml = selected.imageUrl
        ? renderCodexIllustrationHtml({
          imageUrl: selected.imageUrl,
          title: selected.name,
          maskedTitle: `未知${TIER_NAMES[selected.tier] || '天象'} · 临时偷看原图`,
          concealed: !showTrueVisual,
          isPeekedImage: isImagePeekedSel,
          nameRevealed: showTrueTitle,
          wrapAttrs: 'data-aw-cx-img-wrap="1"',
          imgAttrs: 'data-aw-cx-img="1"'
        })
        : '';

      if (isNaturalEnc || UI.codexBrowseAll || isFullPeeked || (isUnl && !hasManualFields)) {
        readerHtml += renderCodexDetailCard({
          titleHtml,
          editBtnHtml,
          tagPillsHtml,
          maskActionsHtml,
          cueBtnHtml: shareBtnHtml,
          policyBarHtml: weightGroupHtml,
          peekBannerHtml: isFullPeeked ? renderEntryPeekBannerHtml({ pureChassis }) : '',
          firstAtHtml: (!isFullPeeked && isUnl)
            ? `<div class="aw-note-muted" style="margin-top:4px">首次收录：${escStamp(unl.firstAt || '本存档')} · ${esc(unl.region || '阿斯塔利亚')}</div>`
            : '',
          illustrationHtml: imgHtml,
          summaryHtml: `${radarHtml}<div class="aw-note-muted" style="margin-top:6px">收录范围：${esc(regionHint)} ｜ 时令窗口：${esc(monthHint)}${esc(periodBiomeSuffix)}</div>`,
          dossierHtml: formatLoreSections(selected.content, selected.name, selected.summary, UI.codexTheme, Object.assign({}, selected, { browseAll: Boolean(UI.codexBrowseAll) })),
          hookSpec: (isManualEntry && !unl.syncedFromMemo)
            ? {
              mode: 'manual_recorded',
              title: '收录提示',
              text: '本条目为手动补录，未向故事正文投递任何内容。',
              manualBtnLabel: '撤回手动补录',
              manualBtnAttrs: 'data-aw-weather-manual-record="1"'
            }
            : { mode: 'hidden' }
        });
      } else {
        readerHtml += renderCodexDetailCard({
          titleHtml,
          editBtnHtml,
          tagPillsHtml,
          maskActionsHtml,
          cueBtnHtml: shareBtnHtml,
          policyBarHtml: weightGroupHtml,
          peekBannerHtml: hasPartialPeek ? renderEntryPeekBannerHtml({ pureChassis }) : '',
          illustrationHtml: imgHtml,
          summaryHtml: `${radarHtml}<div class="aw-lore-meta">
          <div><span class="aw-lore-chip">出没大区</span><span>${esc(regionHint)}</span></div>
          <div><span class="aw-lore-chip">时令窗口</span><span>${esc(monthHint)}${esc(periodBiomeSuffix)}</span></div>
        </div>`,
          dossierHtml: formatLoreFragmentSections(selected.content, selected.name, selected.summary, UI.codexTheme, {
            domain: 'weather',
            entry: selected,
            mode: fragmentMode,
            canReveal: !pureChassis || fragmentMode === 'peek',
            manual: manualMap,
            encounter: false,
            peek: UI.weatherPeekFields,
            browseAll: false
          }),
          hookSpec: {
            mode: 'explore',
            title: '探索提示',
            text: '在对应地带满足气象与时令条件、或身处高概率感应区即可自然点亮并收录本条目。顶部「告诉正文」只投递下一轮线索，可随时撤回；下方补录只改变本条目收录状态。',
            manualBtnLabel: isManualEntry ? '撤回手动补录' : '手动补录图鉴',
            manualBtnAttrs: 'data-aw-weather-manual-record="1"'
          }
        });
      }
    }

    const { readerEl: readerDiv } = mountWorkbenchSplitPanes(shell, c, {
      entryKey: selected?.name || '',
      keepListScroll: shouldKeepListScroll,
      readerHtml,
      dirCfg: {
        items: dirItems,
        headerSlotHtml: poolBannerHtml,
        pickAttrName: 'data-aw-cx-pick',
        emptyText: '当前筛选条件下暂无天象条目（未启用/灰灯条目会自动隐去）。',
        isLocked: () => Boolean(UI.codexConfirmDialog),
        onSelect: name => {
          const nextName = name || '';
          if (nextName !== UI.codexSelectedName) {
            clearWeatherPeekState(UI);
          }
          UI.codexSelectedName = nextName;
          triggerRender(true);
        }
      }
    });

    const selectedCuePayload = () => {
      if (!selected) return null;
      const regNames = (selected.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
      const regText = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') || '阿斯塔利亚');
      return {
        domain: 'weather',
        id: selected.entryId ?? selected.id ?? selected.name,
        name: selected.name,
        region: regText,
        tier: selected.tier || '',
        groupName: `世界天象 · ${TIER_NAMES[selected.tier] || '天象'}`,
        noteText: selected.summary || selected.content || ''
      };
    };

    const queueSelectedToStory = () => {
      const payload = selectedCuePayload();
      if (!payload || !unlockAndShareCodexEntry(UI, opts, payload)) return false;
      clearWeatherPeekState(UI);
      triggerRender(true);
      return true;
    };

    const peekSelectedEntry = () => {
      if (!selected) return;
      UI.weatherPeekEntryName = selected.name;
      UI.weatherPeekFields.add('__all__');
      UI.weatherPeekFields.add('__title__');
      extractLoreFragmentList(selected.content, selected.name, selected.summary, selected)
        .forEach(f => UI.weatherPeekFields.add(f.key));
      triggerRender(true);
    };

    const confirmSelectedToStory = () => {
      if (!selected) return;
      if (Boolean(unlocked[selected.name])) {
        queueSelectedToStory();
        return;
      }
      clearWeatherPeekState(UI);
      triggerRender(true);
      openCodexConfirmDialog(UI, {
        message: '这条线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
        acceptLabel: '排入下轮正文',
        cancelLabel: '取消',
        onAccept: queueSelectedToStory
      });
    };

    if (selected) {
      bindDetailEditEntryAction(readerDiv, c, {
        domain: 'weather',
        entry: selected,
        entryId: selected.name,
        onRender: triggerRender
      });
      bindSegmentedPolicyEvents(shell.bodyDiv, {
        downAttr: 'data-aw-cx-blk',
        normalAttr: 'data-aw-cx-norm',
        upAttr: 'data-aw-cx-chase',
        muteAttr: 'data-aw-cx-mute',
        isLocked: () => Boolean(UI.codexConfirmDialog),
        onModeChange: (mode, nm) => {
          if (!nm) return;
          if (api?.pool?.setItemMode) {
            if (mode === 'up') {
              const targetMode = chasedSet.has(nm) ? 'normal' : 'up';
              Promise.resolve(api.pool.setItemMode('weather', nm, targetMode)).then(() => { triggerRender(true); });
            } else if (mode === 'down') {
              const targetMode = blacklistSet.has(nm) ? 'normal' : 'down';
              Promise.resolve(api.pool.setItemMode('weather', nm, targetMode)).then(() => { triggerRender(true); });
            } else if (mode === 'normal') {
              const tasks = [Promise.resolve(api.pool.setItemMode('weather', nm, 'normal'))];
              if (mutedSet.has(nm) && api?.pool?.toggleItemMuted) tasks.push(Promise.resolve(api.pool.toggleItemMuted('weather', nm)));
              Promise.all(tasks).then(() => { triggerRender(true); });
            }
            return;
          }
          if (mode === 'up' && typeof opts.toggleChasePin === 'function') {
            Promise.resolve(opts.toggleChasePin(nm, '__all__')).then(() => { triggerRender(true); });
          } else if (mode === 'down' && typeof opts.toggleBlacklist === 'function') {
            const tasks = [Promise.resolve(opts.toggleBlacklist(nm))];
            if (chasedSet.has(nm) && !blacklistSet.has(nm) && typeof opts.toggleChasePin === 'function') {
              tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
            }
            Promise.all(tasks).then(() => { triggerRender(true); });
          } else if (mode === 'normal') {
            const tasks = [];
            if (chasedSet.has(nm) && typeof opts.toggleChasePin === 'function') tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
            if (blacklistSet.has(nm) && typeof opts.toggleBlacklist === 'function') tasks.push(Promise.resolve(opts.toggleBlacklist(nm)));
            if (mutedSet.has(nm) && typeof opts.toggleMutedPool === 'function') tasks.push(Promise.resolve(opts.toggleMutedPool(nm)));
            if (tasks.length) Promise.all(tasks).then(() => { triggerRender(true); });
          }
        },
        onMuteToggle: btn => {
          const nm = btn && btn.getAttribute ? btn.getAttribute('data-aw-cx-mute') : selected.name;
          if (!nm) return;
          if (api?.pool?.toggleItemMuted) {
            const tasks = [Promise.resolve(api.pool.toggleItemMuted('weather', nm))];
            if (chasedSet.has(nm) && !mutedSet.has(nm) && api?.pool?.setItemMode) {
              tasks.push(Promise.resolve(api.pool.setItemMode('weather', nm, 'normal')));
            }
            Promise.all(tasks).then(() => { triggerRender(true); });
            return;
          }
          if (typeof opts.toggleMutedPool !== 'function') return;
          const tasks = [Promise.resolve(opts.toggleMutedPool(nm))];
          if (chasedSet.has(nm) && !mutedSet.has(nm) && typeof opts.toggleChasePin === 'function') {
            tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
          }
          Promise.all(tasks).then(() => { triggerRender(true); });
        }
      });
    }

    const resetEntryBtn = shell.bodyDiv.querySelector('[data-aw-weather-fragment-reset="entry"]');
    if (resetEntryBtn && selected) {
      resetEntryBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog || resetEntryBtn.disabled || resetEntryBtn.hasAttribute?.('disabled')) return;
        revokeCodexManualEntries(UI, opts, 'weather', selected.name);
        triggerRender(true);
      };
    }

    const manualRecordBtn = shell.bodyDiv.querySelector('[data-aw-weather-manual-record="1"]');
    if (manualRecordBtn && selected) {
      manualRecordBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog) return;
        const manualActive = Boolean(UI.weatherManualUnlocked?.[selected.name] || Object.keys(UI.weatherManualLights?.[selected.name] || {}).length || unlocked[selected.name]?.syncedFromMemo);
        const manualRegionHint = (selected.regionIds || []).map(id => displayRegion(id)).filter(Boolean).join(' / ') || '未知区域';
        if (manualActive) { revokeCodexManualEntries(UI, opts, 'weather', selected.name); triggerRender(true); return; }
        openCodexConfirmDialog(UI, {
          message: '将该条目手动标记为“已收录”？（适合旧档迁移或剧情已目击但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
          acceptLabel: '确认补录',
          cancelLabel: '取消',
          onAccept: () => {
            if (!UI.weatherManualUnlocked) UI.weatherManualUnlocked = {};
            UI.weatherManualUnlocked[selected.name] = { firstAt: '手动补录', region: manualRegionHint, count: 1 };
            try {
              opts.api?.memo?.saveMemoNote?.(selected.name, selected.summary || selected.content || '', { firstAt: '手动补录', region: manualRegionHint, kind: 'entry', name: selected.name });
              opts.api?.memo?.applyMemoCodexSync?.(true);
            } catch (error) { /* manual UI state remains usable when memo storage is unavailable */ }
            triggerRender(true);
          }
        });
      };
    }

    const titleMaskBtn = shell.bodyDiv.querySelector('[data-aw-weather-title-mask]');
    if (titleMaskBtn && selected) {
      titleMaskBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog) return;
        if (fragmentMode === 'story') {
          if (readPureChassisGuard(opts)) return;
          const isCurrentlyManual = Boolean(UI.weatherManualUnlocked && UI.weatherManualUnlocked[selected.name]);
          if (isCurrentlyManual) {
            revokeCodexManualEntries(UI, opts, 'weather', selected.name);
          } else {
            queueSelectedToStory();
          }
          triggerRender(true);
        } else {
          if (UI.weatherPeekFields.has('__title__')) {
            UI.weatherPeekFields.delete('__title__');
          } else {
            UI.weatherPeekFields.add('__title__');
          }
          triggerRender(true);
        }
      };
    }

    shell.bodyDiv.querySelectorAll('[data-aw-codex-fragment]').forEach(btn => {
      if (String(btn.tagName || '').toLowerCase() !== 'button') return;
      btn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog || !selected) return;
        const key = btn.getAttribute('data-aw-codex-fragment');
        if (!key) return;
        if (fragmentMode === 'story') {
          if (readPureChassisGuard(opts)) return;
          if (!UI.weatherManualLights[selected.name]) UI.weatherManualLights[selected.name] = {};
          const curMap = UI.weatherManualLights[selected.name];
          if (curMap[key]) {
            delete curMap[key];
            if (Object.keys(curMap).length === 0) {
              revokeCodexManualEntries(UI, opts, 'weather', selected.name);
            }
          } else {
            curMap[key] = true;
            queueSelectedToStory();
          }
          triggerRender(true);
        } else {
          if (UI.weatherPeekFields.has(key)) {
            UI.weatherPeekFields.delete(key);
          } else {
            UI.weatherPeekFields.add(key);
          }
          triggerRender(true);
        }
      };
    });

    const radarTogBtn = shell.bodyDiv.querySelector('[data-aw-cx-radartog]') || shell.bodyDiv.querySelector('[data-aw-radar-toggle]');
    if (radarTogBtn) {
      radarTogBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog) return;
        UI.codexRadarExpanded = !UI.codexRadarExpanded;
        triggerRender(true);
      };
    }

    const peekBtn = shell.bodyDiv.querySelector('[data-aw-codex-peek-entry="1"]');
    if (peekBtn && selected) {
      peekBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog) return;
        UI.weatherPeekEntryName = selected.name;
        UI.weatherPeekFields.add('__all__');
        UI.weatherPeekFields.add('__title__');
        extractLoreFragmentList(selected.content, selected.name, selected.summary, selected)
          .forEach(f => UI.weatherPeekFields.add(f.key));
        triggerRender(true);
      };
    }
    const rehideBtn = shell.bodyDiv.querySelector('[data-aw-codex-rehide-entry="1"]');
    if (rehideBtn && selected) {
      rehideBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog) return;
        clearWeatherPeekState(UI);
        triggerRender(true);
      };
    }
    const askStoryBtn = shell.bodyDiv.querySelector('[data-aw-codex-ask-story="1"]');
    if (askStoryBtn && selected) {
      askStoryBtn.onclick = ev => {
        ev.stopPropagation();
        const unlNow = Boolean(unlocked[selected.name]);
        const dispLbl = (unlNow || UI.codexBrowseAll || UI.weatherPeekEntryName === selected.name || UI.weatherPeekFields.has('__title__'))
          ? selected.name
          : `未知${TIER_NAMES[selected.tier] || '天象'}`;
        askCodexInStory(UI, opts, {
          domain: 'weather',
          id: selected.entryId ?? selected.id ?? selected.name,
          name: selected.name,
          displayLabel: dispLbl,
          onUpdated: () => triggerRender(true)
        });
        triggerRender(true);
      };
    }

    const shareStoryBtn = shell.bodyDiv.querySelector('[data-aw-codex-share-story="1"]');
    if (shareStoryBtn && selected) {
      shareStoryBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog || readPureChassisGuard(opts)) return;
        const payload = selectedCuePayload();
        if (!payload) return;
        if (!Boolean(unlocked[selected.name]) && !isCodexCueActive(opts, 'weather', selected.entryId ?? selected.id ?? selected.name)) {
          confirmSelectedToStory();
          return;
        }
        toggleStoryShareForUnlockedEntry(UI, opts, payload);
        triggerRender(true);
      };
    }

    if (selected && selected.imageUrl) {
      const unlSel = Boolean(unlocked[selected.name]);
      const isPeekedSelNow = Boolean(!unlSel && !UI.codexBrowseAll && (UI.weatherPeekEntryName === selected.name || UI.weatherPeekFields.has('__all__')));
      const titlePeekedNow = Boolean(!unlSel && !UI.codexBrowseAll && (isPeekedSelNow || UI.weatherPeekFields.has('__title__')));
      const revealedNow = Boolean(unlSel || UI.codexBrowseAll || isPeekedSelNow);
      bindCodexIllustrationEvents(readerDiv, {
        doc: resolveCodexOwnerDoc(c.host, UI) || readerDiv.ownerDocument,
        imageUrl: selected.imageUrl,
        title: selected.name,
        maskedTitle: `未知${TIER_NAMES[selected.tier] || '天象'} · 临时偷看原图`,
        subtitle: TIER_NAMES[selected.tier] || selected.tier,
        concealed: !revealedNow,
        nameRevealed: revealedNow || titlePeekedNow,
        themeSourceEl: UI.codexModal,
        onToggleImagePeek: nextPeek => {
          UI.weatherPeekImageName = nextPeek ? selected.name : '';
          triggerRender(true);
        }
      });
    }
  }

  return {
    id: 'weather',
    label: '天象',
    title: '天象图鉴',
    order: 10,
    isVisible: () => true,
    initialState: () => ({ search: '', selectedId: '' }),
    onOpenTerm(termName, pageState, liveCtx) {
      const targetUI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const name = String(termName || '');
      if (targetUI) targetUI.codexSelectedName = name;
      if (pageState) pageState.selectedId = name;
    },
    openCodexVeilPreview,
    render: renderWeatherCodexPage
  };
}

module.exports = {
  createWeatherCodexPage
};
