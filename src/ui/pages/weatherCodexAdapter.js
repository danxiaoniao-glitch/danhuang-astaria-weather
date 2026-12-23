const { esc, escStamp, formatEncounterPercent } = require('../host/domUtils');
const {
  readPureChassisGuard,
  confirmCodexReset,
  isCodexCueActive,
  unlockAndShareCodexEntry,
  recordCodexManualEntry,
  revokeCodexManualEntries,
  resetCodexManualEntry,
  openCodexConfirmDialog,
  dismissCodexConfirmDialog,
  toggleStoryShareForUnlockedEntry,
  askCodexInStory,
  renderEntryMaskDualActionsHtml,
  renderCodexIllustrationHtml
} = require('../host/overlayManager');
const {
  ensureCanonicalPageState,
  clearPagePeek,
  peekPageEntryFull,
  togglePageEntryTitlePeek,
  togglePageEntryFragmentPeek,
  setPageEntryImagePeek,
  resolveEntryPeekView
} = require('../registry/codexPageRegistry');
const {
  resolveCodexDomainSortMode,
  setCodexDomainSortMode,
  sortCodexDirectoryEntries,
  codexSearchEntryAliases,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate,
  codexResolveCurrentRegionInfo,
  matchesCurrentRegion
} = require('../units/directorySortUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSegmentedPolicyHtml } = require('../units/filterToolbarUnit');
const {
  extractLoreFragmentList,
  formatLoreFragmentSections,
  formatCodexEntryIdentity,
  resolveCodexEntryPresentation,
  awLoreCachedDomainCodex,
  formatCodexMonthsDisplay,
  formatCodexPeriodsDisplay,
  formatCodexBiomesDisplay,
  formatLoreSections
} = require('../units/loreArticleUnit');
const { renderEditEntryBtnHtml } = require('../units/splitShellUnit');
const { renderWeatherIcon } = require('../../icons');
const { REGION_BY_ID } = require('../../catalog/geoCatalog');

const { WEATHER_TIER_TITLES, WEATHER_TIER_LABELS } = require('../../catalog/domainSignalCatalog');
const weatherCodexAdapterTierNames = WEATHER_TIER_TITLES;
const weatherCodexAdapterTierShort = WEATHER_TIER_LABELS;

function weatherCodexAdapterProbability(cand) {
  if (!cand) return 0;
  if (Number.isFinite(Number(cand.probability))) return Math.max(0, Number(cand.probability));
  if (Number.isFinite(Number(cand.probPct))) return Math.max(0, Number(cand.probPct) / 100);
  return 0;
}

function weatherCodexAdapterRegionName(id) {
  const row = REGION_BY_ID[id];
  return row ? (row.shortName || row.name) || id : id;
}

function weatherCodexAdapterGeoInfo(entry, api) {
  const scope = entry && (entry.v2GeoScope || entry.geoScope || (entry.rule && entry.rule.geoScope)) || null;
  const effGeo = api?.environment?.getEffectiveGeo?.() || null;
  const subById = effGeo?.subRegionById || {};
  const wholeIds = Array.isArray(scope?.wholeRegionIds) ? scope.wholeRegionIds : [];
  const regIds = entry?.regionIds?.length ? entry.regionIds : (scope?.regionIds || []);
  const subIds = entry?.subRegionIds?.length ? entry.subRegionIds : (scope?.subRegionIds || []);
  const placeNames = (scope?.places || []).map(p => String(p?.term || p?.raw || p?.name || '').trim()).filter(Boolean);
  const subNames = subIds.filter(sid => subById[sid] && !wholeIds.includes(subById[sid].regionId))
    .map(sid => subById[sid].name || '').filter(Boolean);
  const regNames = regIds.map(weatherCodexAdapterRegionName).filter(Boolean);
  const fineNames = [...new Set([...subNames, ...placeNames])];
  const isUnrestricted = Boolean(scope?.unrestricted) || regIds.length >= 13;
  let regionHint = '待探索';
  if (isUnrestricted && (!scope || (!scope.excludedRegionIds?.length && !scope.excludedSubRegionIds?.length))) {
    regionHint = '全大陆广域';
  } else if (wholeIds.length && !fineNames.length) {
    const names = wholeIds.map(weatherCodexAdapterRegionName).filter(Boolean);
    regionHint = names.slice(0, 5).join('、') + (names.length > 5 ? ' 等地' : '');
  } else if (!wholeIds.length && fineNames.length) {
    const fineLbl = fineNames.slice(0, 4).join('、') + (fineNames.length > 4 ? ' 等地' : '');
    regionHint = regNames.length && regNames.length <= 4 ? `${regNames.join('、')}（${fineLbl}）` : fineLbl;
  } else if (regNames.length) {
    const regLbl = regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '');
    regionHint = fineNames.length
      ? `${regLbl}（含${fineNames.slice(0, 3).join('、')}${fineNames.length > 3 ? '等' : ''}）`
      : regLbl;
  } else if (fineNames.length) {
    regionHint = fineNames.slice(0, 5).join('、') + (fineNames.length > 5 ? ' 等地' : '');
  }
  const searchGeoList = codexSearchBuildGeoTokens(entry, null, api);
  return {
    regIds, regNames, regionHint,
    searchGeoList,
    searchTokens: searchGeoList.join(' ')
  };
}

function weatherCodexAdapterPageDefinition(ctx) {
  const baseCtx = ctx || {};
  const request = c => {
    if (typeof c.renderCodexModal === 'function') c.renderCodexModal(true);
    else c.requestRender?.(true);
  };
  const edition = c => {
    const studio = c.devStudio || baseCtx.devStudio;
    return {
      isDev: studio?.isDevEditionAvailable?.() ?? Boolean(c?.opts?.api?.authoring?.buildWorldbookEntry || c?.opts?.api?.authoring?.saveEntry || baseCtx?.opts?.api?.authoring?.buildWorldbookEntry),
      isPlayer: studio?.isPlayerEdition?.() ?? (typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player')
    };
  };
  const poolPolicy = (c, api) => {
    if (typeof c.readUiPoolPolicy === 'function') return c.readUiPoolPolicy();
    const raw = api?.pool?.getGlobalPolicy?.('weather') || c.opts?.getPoolPolicy?.() || {};
    return { unlockedMode: raw.unlockedMode || 'normal', hideSeenOnMap: Boolean(raw.hideSeenOnMap) };
  };
  const rowStatus = (entry, d) => {
    if (!entry) return { isGlobalActive: false, isFixedCycle: false, isCodexOnly: false, inHerePool: false, probFrac: 0, badgeText: '本区概率 0%' };
    const pres = resolveCodexEntryPresentation(d.api, 'weather', entry);
    const adm = pres?.admission || entry.admission || null;
    const schedKind = pres?.scheduleKind || entry.scheduleKind || adm?.scheduleKind || 'random';
    if (adm?.poolEligible === false) {
      return { isGlobalActive: false, isFixedCycle: false, isCodexOnly: true, inHerePool: false, probFrac: 0, badgeText: adm.badgeText || '仅图鉴 · 不随机刷新' };
    }
    if (schedKind === 'fixed_cycle') {
      const active = !d.pureChassis && d.domainEnabled !== false && !d.mutedSet.has(entry.name) && Boolean(pres?.activeHere);
      return {
        isGlobalActive: active, isFixedCycle: true, isCodexOnly: false, inHerePool: active,
        probFrac: active ? 1 : 0, badgeText: active ? '周期显现 · 全域生效 100%' : '周期显现'
      };
    }
    if (schedKind === 'guaranteed_scene') {
      const probFrac = (d.pureChassis || d.domainEnabled === false || d.mutedSet.has(entry.name))
        ? 0 : weatherCodexAdapterProbability(d.candMap[entry.name]);
      const active = probFrac > 0;
      return {
        isGlobalActive: active, isFixedCycle: false, isGuaranteedScene: true, isCodexOnly: false,
        inHerePool: active, probFrac,
        badgeText: `本区概率 ${formatEncounterPercent(probFrac)}`
      };
    }
    if (d.pureChassis || d.domainEnabled === false || d.mutedSet.has(entry.name)) {
      return { isGlobalActive: false, isFixedCycle: false, isCodexOnly: false, inHerePool: false, probFrac: 0, badgeText: '本区概率 0%' };
    }
    const probFrac = weatherCodexAdapterProbability(d.candMap[entry.name]);
    return {
      isGlobalActive: false, isFixedCycle: false, isCodexOnly: false,
      inHerePool: Boolean(d.candMap[entry.name] && probFrac > 0), probFrac,
      badgeText: `本区概率 ${formatEncounterPercent(probFrac)}`
    };
  };
  const poolExplanation = d => {
    if (!d.entries.length) return '本区触发概率 0% · 随机池数量：0（未启用天象世界书）';
    if (d.pureChassis) return '本区触发概率 0% · 随机池数量：0（纯底盘留白模式）';
    if (d.domainEnabled === false) return '本区触发概率 0% · 随机池数量：0（天象唤醒已关闭 · 基础天气预报照常运行）';
    const activeCands = (d.curReg?.candidates || []).filter(c => c && !d.mutedSet.has(c.name) && weatherCodexAdapterProbability(c) > 0);
    const activeGlobals = d.entries.filter(e => {
      if (d.mutedSet.has(e.name)) return false;
      const pres = resolveCodexEntryPresentation(d.api, 'weather', e);
      return Boolean(pres?.activeHere) && (pres?.scheduleKind || e.scheduleKind || e.admission?.scheduleKind) === 'fixed_cycle';
    });
    if (activeGlobals.length && !activeCands.length) {
      return `全域固定生效 100%（${activeGlobals.map(e => e.name).join('、')}） · 随机池数量：0`;
    }
    if (d.snap?.location?.sanctuary && !activeCands.length) return '本区触发概率 0% · 结界庇护（特殊天象不刷新）';
    if (!activeCands.length) return '本区触发概率 0% · 随机池数量：0（当前时令与气象无候选放行）';
    const macroSum = Math.min(1, activeCands.filter(c => !c.isLocalOnly).reduce((s, c) => s + weatherCodexAdapterProbability(c), 0));
    const localSum = Math.min(1, activeCands.filter(c => c.isLocalOnly).reduce((s, c) => s + weatherCodexAdapterProbability(c), 0));
    const total = Math.min(1, 1 - (1 - macroSum) * (1 - localSum));
    const base = `本区触发概率 ${formatEncounterPercent(total)} · 随机池数量：${activeCands.length}（以下按概率抽取）`;
    return activeGlobals.length ? `${base} ｜ 全域固定生效：${activeGlobals.map(e => `${e.name} (100%)`).join('、')}` : base;
  };

  function resolveContext(liveCtx, rawPageState) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const pageState = ensureCanonicalPageState(rawPageState, UI, 'weather');
    const opts = c.opts || {};
    const api = opts.api;
    const ed = edition(c);
    if (!ed.isDev) { UI.codexDevOpen = false; UI.codexCovenantOpen = false; }
    const snap = UI.snapshot;
    const cat = api?.domains?.getCatalog?.('weather') || opts.getCatalog?.() || null;
    const entries = Array.isArray(cat?.enabled) ? cat.enabled : [];
    const codex = awLoreCachedDomainCodex(api, 'weather', opts.getCodex?.()) || { unlocked: {} };
    const chatRev = String(snap?.chatId || snap?.sessionKey || snap?.msgId || '');
    if (UI._weatherManualChatRev !== undefined && UI._weatherManualChatRev !== chatRev) {
      if (Object.keys(codex.unlocked || {}).length) {
        UI.weatherManualUnlocked = {}; UI.weatherManualLights = {}; UI.weatherRevokedManual = {};
      }
      clearPagePeek(pageState);
      dismissCodexConfirmDialog(UI);
    }
    UI._weatherManualChatRev = chatRev;
    if (!UI.weatherManualLights || typeof UI.weatherManualLights !== 'object') UI.weatherManualLights = {};
    if (!UI.weatherRevokedManual || typeof UI.weatherRevokedManual !== 'object') UI.weatherRevokedManual = {};
    const naturalUnlocked = {};
    Object.entries(codex?.unlocked || {}).forEach(([key, value]) => {
      if (value && !UI.weatherRevokedManual[key]) naturalUnlocked[key] = value;
    });
    const unlocked = Object.assign({}, UI.weatherManualUnlocked || {}, naturalUnlocked);
    const pureChassis = readPureChassisGuard(opts);
    const domainEnabled = isWeatherDomainEnabled(c);
    let nextTurnCueSig = '';
    try {
      nextTurnCueSig = (api?.injection?.getNextTurnCues?.() || []).map(r => `${r.domain}:${r.subkind || ''}:${r.entryId}`).join('|');
    } catch (error) { /* mutations report their own API errors */ }
    const domainPol = api?.pool?.listDomainPolicies?.('weather') || null;
    const blacklistArr = domainPol ? domainPol.downIds || [] : opts.getBlacklist?.() || [];
    const mutedArr = domainPol ? domainPol.mutedIds || [] : opts.getMutedPool?.() || [];
    const pinsAll = api?.pool?.getChasePins?.() || opts.getChasePins?.() || { items: [] };
    const chasedArr = [...new Set((pinsAll.items || []).map(it => it?.name).filter(Boolean))];
    const blacklistSet = new Set(blacklistArr);
    const mutedSet = new Set(mutedArr);
    const chasedSet = new Set(chasedArr);
    const curReg = snap?.currentRegion;
    const candMap = {};
    (curReg?.candidates || []).forEach(cand => { candMap[cand.name] = cand; });
    let activeSearch = '';
    if (pageState._lastSyncedSearch !== undefined && String(pageState.search || '') !== pageState._lastSyncedSearch) {
      activeSearch = String(pageState.search || '');
    } else if (UI.codexSearch !== undefined && String(UI.codexSearch || '') !== String(pageState.search || '')) {
      activeSearch = pageState._lastSyncedSearch === undefined && pageState.search
        ? String(pageState.search || '')
        : String(UI.codexSearch || '');
    } else {
      activeSearch = String(UI.codexSearch !== undefined ? (UI.codexSearch || '') : (pageState.search || ''));
    }
    pageState.search = activeSearch;
    pageState._lastSyncedSearch = activeSearch;
    UI.codexSearch = activeSearch;
    const hasActiveSearch = Boolean(activeSearch.trim());
    const hereOnly = Boolean(UI.codexHereOnly);
    const regionInfo = codexResolveCurrentRegionInfo(UI, api, opts);
    const searchScores = new Map();
    const d = {
      c, UI, pageState, opts, api, snap, entries, codex, unlocked, naturalUnlocked, pureChassis, domainEnabled,
      blacklistArr, mutedArr, chasedArr, blacklistSet, mutedSet, chasedSet, curReg, candMap,
      poolPolicy: poolPolicy(c, api), nextTurnCueSig, searchScores, hereOnly, regionInfo, ...ed,
      sortMode: resolveCodexDomainSortMode(UI, 'weather', pageState)
    };
    const filteredRaw = entries.filter(entry => {
      if (hereOnly && (!regionInfo.hasRegion || !matchesCurrentRegion(entry, regionInfo.regionId, { api }))) return false;
      if (UI.codexFilterTier !== 'all' && entry.tier !== UI.codexFilterTier) return false;
      const isUnl = Boolean(unlocked[entry.name]);
      const status = rowStatus(entry, d);
      if (UI.codexFilterStatus === 'unlocked' && !isUnl) return false;
      if (UI.codexFilterStatus === 'here' && !status.inHerePool) return false;
      if (UI.codexFilterStatus === 'chased' && !chasedSet.has(entry.name)) return false;
      if (UI.codexFilterStatus === 'blacklisted' && !blacklistSet.has(entry.name)) return false;
      if (UI.codexFilterStatus === 'muted' && !mutedSet.has(entry.name)) return false;
      if (hasActiveSearch) {
        const peekView = resolveEntryPeekView(pageState, entry.name, isUnl, Boolean(UI.codexBrowseAll));
        const revealed = Boolean(peekView.isRevealed);
        const manualMap = UI.weatherManualLights?.[entry.name] || {};
        const hasManualFields = Object.keys(manualMap).length > 0;
        const isNaturalEnc = Boolean(naturalUnlocked[entry.name] && !unlocked[entry.name]?.syncedFromMemo && !unlocked[entry.name]?.manualUnlocked && !UI.weatherManualUnlocked?.[entry.name]);
        const fullBody = Boolean(isNaturalEnc || UI.codexBrowseAll || peekView.full || (isUnl && !hasManualFields));
        const tierLabel = weatherCodexAdapterTierNames[entry.tier] || formatCodexEntryIdentity(entry, 'weather', false).macroCategory || '天象';
        const pres = resolveCodexEntryPresentation(api, 'weather', entry);
        const geoTokens = codexSearchBuildGeoTokens(entry, pres, api);
        const monthHint = formatCodexMonthsDisplay(pres?.allowedMonths || entry.allowedMonths || entry.months, pres?.excludedMonths || entry.excludedMonths);
        const periodHint = formatCodexPeriodsDisplay(pres?.allowedPeriods || entry.allowedPeriods || entry.periods);
        const extraTexts = [monthHint, periodHint];
        if (fullBody) {
          extraTexts.push(entry.summary || '', entry.content || '');
        } else if (hasManualFields || peekView.fields.size > 0) {
          extractLoreFragmentList(entry.content, entry.name, entry.summary, entry).forEach(frag => {
            if (frag && (manualMap[frag.key] || peekView.fields.has(frag.key))) extraTexts.push(frag.label || '', frag.text || '');
          });
        }
        const match = codexSearchEvaluate(activeSearch, {
          primaryNames: revealed ? [entry.name] : [],
          aliases: revealed ? codexSearchEntryAliases(entry) : [],
          titles: revealed ? [tierLabel, entry.tierLabel] : [tierLabel, `未知${tierLabel}`],
          geo: geoTokens,
          extra: extraTexts
        });
        if (!match.matched) return false;
        searchScores.set(entry, match);
      }
      return true;
    });
    const filtered = sortCodexDirectoryEntries(filteredRaw, {
      mode: d.sortMode,
      extractMeta: entry => {
        const isUnl = Boolean(unlocked[entry.name]);
        const peekView = resolveEntryPeekView(pageState, entry.name, isUnl, Boolean(UI.codexBrowseAll));
        const revealed = peekView.isRevealed;
        const status = rowStatus(entry, d);
        const score = searchScores.get(entry);
        return {
          pinTop: status.isGlobalActive, codexOnly: status.isCodexOnly, inHerePool: status.inHerePool, probFrac: status.probFrac,
          isRevealed: revealed, isCollected: isUnl, publicTitle: revealed ? entry.name : '',
          macroCategory: weatherCodexAdapterTierNames[entry.tier] || entry.tier || '',
          searchTier: score ? score.tier : 0,
          searchRank: score ? score.rank : 0,
          catalogIndex: entries.indexOf(entry)
        };
      }
    });
    d.totalCount = entries.length;
    d.unlockedCount = entries.filter(e => unlocked[e.name]).length;
    d.filtered = filtered;
    const wantedName = UI.codexSelectedName || pageState.selectedId || '';
    d.selected = filtered.find(e => e.name === wantedName)
      || (!hasActiveSearch && !hereOnly ? entries.find(e => e.name === wantedName) : null)
      || filtered[0] || null;
    if (d.selected && (!wantedName || !hasActiveSearch || hereOnly)) UI.codexSelectedName = d.selected.name;
    else if (!d.selected && hereOnly) UI.codexSelectedName = '';
    if (UI._weatherLastSelectedName && UI._weatherLastSelectedName !== d.selected?.name) clearPagePeek(pageState);
    UI._weatherLastSelectedName = d.selected?.name || '';
    if (pageState.peek.entryId && pageState.peek.entryId !== d.selected?.name) clearPagePeek(pageState);
    pageState.selectedId = d.selected ? d.selected.name : ((hasActiveSearch || hereOnly) ? '' : (UI.codexSelectedName || ''));
    const hereSummarySuffix = hereOnly
      ? (regionInfo.hasRegion
        ? ` ｜ 当前地区（${regionInfo.regionName}）：共 ${filtered.length}/${entries.length} 条`
        : ` ｜ 当前地区筛选：暂未获取到当前所在地（0/${entries.length} 条）`)
      : '';
    d.poolBannerHtml = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${esc(UI.codexTheme || 'journal')}" data-aw-codex-pool-summary="1" data-aw-weather-pool-summary="1">${esc(poolExplanation(d) + hereSummarySuffix)}</div>`;
    return d;
  }

  const cuePayload = (d, selected = d.selected) => {
    if (!selected) return null;
    const names = (selected.regionIds || []).map(weatherCodexAdapterRegionName);
    return {
      domain: 'weather', id: selected.entryId ?? selected.id ?? selected.name, name: selected.name,
      region: names.length >= 13 ? '全大陆广域' : names.slice(0, 5).join('、') || '阿斯塔利亚',
      tier: selected.tier || '', groupName: `世界天象 · ${weatherCodexAdapterTierNames[selected.tier] || '天象'}`,
      noteText: selected.summary || selected.content || ''
    };
  };
  const queueCue = (d, selected) => {
    const payload = cuePayload(d, selected);
    if (!payload || !unlockAndShareCodexEntry(d.UI, d.opts, payload)) return false;
    clearPagePeek(d.pageState);
    request(d.c);
    return true;
  };
  const peekEntry = (d, selected) => {
    if (!selected) return;
    const fragKeys = extractLoreFragmentList(selected.content, selected.name, selected.summary, selected).map(f => f.key);
    peekPageEntryFull(d.pageState, selected.name, fragKeys, Boolean(selected.imageUrl));
  };
  const confirmCue = (d, selected, unlocked) => {
    if (!selected) return;
    if (unlocked[selected.name]) { queueCue(d, selected); return; }
    clearPagePeek(d.pageState);
    request(d.c);
    openCodexConfirmDialog(d.UI, {
      message: '这条线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
      acceptLabel: '排入下轮正文', cancelLabel: '取消', onAccept: () => queueCue(d, selected)
    });
  };
  const manualRegion = selected => (selected.regionIds || []).map(weatherCodexAdapterRegionName).filter(Boolean).join(' / ') || '未知区域';

  function filterSpec(d, pageState, liveCtx) {
    const UI = d.UI;
    const c = d.c;
    const canSetPolicy = Boolean(d.api?.pool?.setGlobalPolicy || d.opts.setPoolPolicy);
    const writePolicy = patch => d.api?.pool?.setGlobalPolicy
      ? d.api.pool.setGlobalPolicy('weather', patch)
      : d.opts.setPoolPolicy?.(patch);
    const prefControls = [];
    const um = d.poolPolicy.unlockedMode;
    if (canSetPolicy) {
      prefControls.push({
        id: 'unlmode', label: um === 'mute' ? '已录池:暂退' : um === 'downweight' ? '已录池:降权4%' : '已录池:常态',
        attrName: 'data-aw-cx-unlmode', attrValue: um === 'normal' ? 'downweight' : um === 'downweight' ? 'mute' : 'normal',
        active: um !== 'normal', title: '点击切换已收录天象的随机池策略（常态 → 降权4% → 暂退）',
        onClick: (_ev, btn) => Promise.resolve(writePolicy({ unlockedMode: btn.getAttribute('data-aw-cx-unlmode') || 'normal' })).then(() => request(c))
      });
      prefControls.push({
        id: 'hideseen', label: d.poolPolicy.hideSeenOnMap ? '预报隐已录:开' : '预报隐已录:关',
        attrName: 'data-aw-cx-hideseen', attrValue: '1', active: Boolean(d.poolPolicy.hideSeenOnMap),
        title: '开启后地图大区气泡不再显示已收录的非灾厄天象',
        onClick: () => Promise.resolve(writePolicy({ hideSeenOnMap: !d.poolPolicy.hideSeenOnMap })).then(() => request(c))
      });
    }
    if ((d.blacklistArr.length || d.mutedArr.length) && (d.api?.pool?.clearDomainPolicies || d.opts.clearBlacklist || d.opts.clearMutedPool)) {
      prefControls.push({
        id: 'unblockall', label: '恢复权重', attrName: 'data-aw-cx-unblockall', attrValue: '1',
        title: '恢复所有降权/暂退天象的正常随机权重',
        onClick: () => Promise.resolve(d.api?.pool?.clearDomainPolicies
          ? d.api.pool.clearDomainPolicies('weather', { down: true, muted: true })
          : Promise.all([d.opts.clearBlacklist?.(), d.opts.clearMutedPool?.()])).then(() => request(c))
      });
    }
    const tierShort = UI.codexFilterTier !== 'all' ? weatherCodexAdapterTierShort[UI.codexFilterTier] || '' : '';
    return {
      searchPlaceholder: '搜天象、大区、子区或城名…',
      sort: { domainId: 'weather', value: d.sortMode, onChange: next => {
        setCodexDomainSortMode(UI, 'weather', next, pageState);
        if (typeof c.savePrefs === 'function') c.savePrefs();
        request(c);
      } },
      chipAttr: 'data-aw-cx-st', menuAttr: 'data-aw-cx-menu',
      controls: [
        ...[['all', '全部', 0], ['here', '本区', 0], ['unlocked', '已录', 0], ['chased', '增权', d.chasedArr.length], ['blacklisted', '降权', d.blacklistArr.length], ['muted', '暂退', d.mutedArr.length]]
          .map(([id, label, count]) => ({ id, label, count, attrName: 'data-aw-cx-st', attrValue: id, active: UI.codexFilterStatus === id })),
        { type: 'drawer-toggle', id: 'tier', label: tierShort ? `层级:${tierShort} ▾` : '层级 ▾', active: UI.codexFilterTier !== 'all' || UI.codexTierMenuOpen, title: '按天象层级筛选' },
        { type: 'drawer-toggle', id: 'pref', label: '偏好 ▾', active: um !== 'normal' || d.poolPolicy.hideSeenOnMap || UI.codexPrefMenuOpen, title: '展开随机池避让与预报显隐偏好' },
        { type: 'drawer', id: 'tier', open: Boolean(UI.codexTierMenuOpen), controls: [['all', '全部'], ['region', '大区'], ['celestial', '星穹'], ['micro', '微观'], ['mana', '魔力'], ['grace', '神恩'], ['sovereign', '尊位'], ['disaster', '灾厄']].map(([id, label]) => ({
          id, label, attrName: 'data-aw-cx-tr', attrValue: id, active: UI.codexFilterTier === id,
          onClick: (_ev, btn) => { UI.codexFilterTier = btn.getAttribute('data-aw-cx-tr') || 'all'; UI.codexTierMenuOpen = false; request(c); }
        })) },
        { type: 'drawer', id: 'pref', open: Boolean(UI.codexPrefMenuOpen), controls: prefControls }
      ],
      onChipClick: id => { UI.codexFilterStatus = id || 'all'; },
      onDrawerToggle: id => {
        if (id === 'tier') { UI.codexTierMenuOpen = !UI.codexTierMenuOpen; if (UI.codexTierMenuOpen) UI.codexPrefMenuOpen = false; }
        else if (id === 'pref') { UI.codexPrefMenuOpen = !UI.codexPrefMenuOpen; if (UI.codexPrefMenuOpen) UI.codexTierMenuOpen = false; }
      }
    };
  }

  function directorySpec(d) {
    const { UI, selected, pageState } = d;
    const items = d.filtered.map(entry => {
        const isUnl = Boolean(d.unlocked[entry.name]);
        const isSel = selected?.name === entry.name;
        const peekView = resolveEntryPeekView(pageState, entry.name, isUnl, Boolean(UI.codexBrowseAll));
        const revealed = peekView.isRevealed;
        const status = rowStatus(entry, d);
        const tier = weatherCodexAdapterTierNames[entry.tier] || formatCodexEntryIdentity(entry, 'weather', false).macroCategory || '天象';
        const isGuaranteedMasked = !revealed && Boolean(status.isGuaranteedScene || entry.scheduleKind === 'guaranteed_scene' || entry.admission?.scheduleKind === 'guaranteed_scene');
        return {
          id: entry.name, pickAttrName: 'data-aw-cx-pick', pickAttrValue: entry.name, active: isSel,
          locked: !revealed, muted: d.mutedSet.has(entry.name),
          ...(isGuaranteedMasked ? { extraClass: 'aw-codex-item--guaranteed-masked', extraAttrs: 'data-aw-guaranteed-masked="1"' } : {}),
          iconHtml: renderWeatherIcon(revealed ? entry.iconKey : 'cloudy', UI.iconMode, 15),
          title: revealed ? entry.name : `??? · 未知${tier}`, subtitle: `[${tier}]`,
          badgeHtml: `<span class="aw-tag-pill"${status.isCodexOnly ? ' data-aw-admission-badge="codex_only"' : status.isFixedCycle ? ' data-aw-schedule-kind="fixed_cycle"' : ''}>${esc(status.badgeText)}</span>`,
          sortMeta: {
            pinTop: status.isGlobalActive, codexOnly: status.isCodexOnly, inHerePool: status.inHerePool, probFrac: status.probFrac,
            isRevealed: revealed, isCollected: isUnl, publicTitle: revealed ? entry.name : '',
            macroCategory: weatherCodexAdapterTierNames[entry.tier] || entry.tier || '',
            searchTier: d.searchScores && d.searchScores.get(entry) ? d.searchScores.get(entry).tier : 0,
            searchRank: d.searchScores && d.searchScores.get(entry) ? d.searchScores.get(entry).rank : 0,
            catalogIndex: d.entries.indexOf(entry)
          }
        };
      });
    const sortedItems = sortCodexDirectoryEntries(items, { mode: d.sortMode, extractMeta: item => item.sortMeta });
    const emptyText = d.hereOnly && !d.regionInfo.hasRegion
      ? '暂未获取到当前所在地，待首楼同步地点后即可按当前大区筛选。'
      : (d.hereOnly
        ? '当前所在大区与筛选条件下暂无匹配的天象条目。'
        : '当前筛选条件下暂无天象条目（未启用/灰灯条目会自动隐去）。');
    const resetActionHtml = d.hereOnly && !sortedItems.length
      ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-dir-reset="here-only" data-aw-cx="reset-here-only">查看全部地区</button></div>'
      : '';
    return {
      headerSlotHtml: d.poolBannerHtml, pickAttrName: 'data-aw-cx-pick',
      emptyText,
      resetActionHtml,
      items: sortedItems,
      skipAutoSort: true,
      onSelect: name => {
        if (name !== d.UI.codexSelectedName) clearPagePeek(d.pageState);
        d.UI.codexSelectedName = name || '';
      }
    };
  }

  function radarHtml(d, selected, status, showTrueTitle) {
    if (status.isCodexOnly) {
      return `<div class="aw-creature-pool-summary" data-aw-admission-banner="codex_only">${esc(status.badgeText)} · 此词条为静态图鉴或特定星历/剧情档案，不参与日常随机刷新池；对话提及关键词将按需唤醒，或点击上方「告诉正文」本轮引入。</div>`;
    }
    let radar = null;
    if (d.api?.environment?.evaluateItemNDim) {
      radar = d.api.environment.evaluateItemNDim('weather', selected.name, {
        regionId: d.UI.selectedRegionId || d.snap?.location?.regionId || undefined
      });
    }
    radar = radar || resolveCodexEntryPresentation(d.api, 'weather', selected)?.radarView || null;
    if (radar) radar = Object.assign({}, radar, { isBlacklisted: d.blacklistSet.has(selected.name), isBlocked: d.blacklistSet.has(selected.name) });
    if (!radar) return '';
    const compact = status.isFixedCycle
      ? status.isGlobalActive ? '周期显现 · 当前客观在场 (100%)' : '周期显现 · 当前不在周期窗口'
      : radar.probPct > 0 ? `概率 ${radar.probPct}%` : '暂未就绪 (0%)';
    const formula = radar.inCandidatePool
      ? `P ≈ 池门控 × (权重 ${radar.weight} / 池总权 ${radar.totalWeight}) = ${radar.probPct}%（并发 ${radar.poolCount} 项）`
      : `P = 0%（实时天象：${radar.baseLabel} · 需先满足下方绿灯门槛与三维区间）`;
    const sanitize = tip => !showTrueTitle && selected.name ? String(tip || '').split(selected.name).join('该天象') : String(tip || '');
    return renderNDimViewHtml({
      renderer: 'polygon-radar', theme: d.UI.codexTheme || 'journal', panelAttrs: 'data-aw-cx-radarpanel="1"',
      toggle: {
        attr: 'data-aw-cx-radartog="1" data-aw-radar-toggle="1"', expanded: Boolean(d.UI.codexRadarExpanded),
        title: '点击展开/收起实时三维天气运算与概率提升建议',
        labelHtml: `<b title="雷达=寻踪条件">◎ 雷达 · 寻踪条件</b> · ${esc(radar.regionName)} · ${esc(compact)} · 三维契合 ${radar.syncPct}%`,
        hintText: d.UI.codexRadarExpanded ? '收起雷达 ▾' : '展开三维演算 ▸'
      },
      dimensions: ['temp', 'moist', 'magic'].map(key => ({
        label: radar.axes[key].label, current: radar.axes[key].current, min: radar.axes[key].min,
        max: radar.axes[key].max, ok: radar.axes[key].ok, targetText: radar.axes[key].targetText
      })),
      gates: radar.gates, formula, tipsTitle: '如何提高触发概率', tips: (radar.tips || []).map(sanitize), classicTriLabels: true
    });
  }

  function policyHtml(d, selected, status) {
    const canMode = Boolean(d.api?.pool?.setItemMode);
    const canMute = Boolean(d.api?.pool?.toggleItemMuted);
    const canWeight = selected.tier !== 'disaster' && !status.isCodexOnly && !status.isFixedCycle
      && (canMode || canMute || d.opts.toggleChasePin || d.opts.toggleBlacklist || d.opts.toggleMutedPool);
    const isManual = Boolean(d.UI.weatherManualUnlocked?.[selected.name]
      || Object.keys(d.UI.weatherManualLights?.[selected.name] || {}).length
      || d.unlocked[selected.name]?.manualUnlocked
      || d.unlocked[selected.name]?.sources?.manual
      || d.unlocked[selected.name]?.syncedFromMemo);
    const peekView = resolveEntryPeekView(d.pageState, selected.name, Boolean(d.unlocked[selected.name]), Boolean(d.UI.codexBrowseAll));
    const isPeeked = peekView.any;
    const canReset = Boolean(isManual || isPeeked);
    const reset = `<button type="button" class="aw-seg-btn" data-aw-codex-reset="entry" data-aw-weather-fragment-reset="entry" data-aw-codex-fragment-reset="entry"${canReset ? '' : ' disabled'} title="${esc(canReset ? '清除本条目字段点亮与临时偷看；若仅手动点亮则退回未收录' : '当前条目尚无手动点亮或临时偷看记录可重置')}">重置</button>`;
    if (!canWeight) return `<span class="aw-weight-seg aw-weight-ctrl-bar" data-aw-weight-ctrl="1">${reset}</span>`;
    return renderSegmentedPolicyHtml({
      mode: d.blacklistSet.has(selected.name) ? 'down' : d.chasedSet.has(selected.name) ? 'up' : 'normal',
      muted: d.mutedSet.has(selected.name), exclusiveWithMute: true, entryValue: selected.name,
      allowDown: canMode || d.opts.toggleBlacklist, allowNormal: true,
      allowUp: canMode || d.opts.toggleChasePin, allowMute: canMute || d.opts.toggleMutedPool,
      downAttr: 'data-aw-cx-blk', normalAttr: 'data-aw-cx-norm', upAttr: 'data-aw-cx-chase', muteAttr: 'data-aw-cx-mute',
      downTitle: '压低随机权重至极低频（约 4%）', normalTitle: '恢复默认随机权重与随机池状态',
      upTitle: '提高此天象随机权重（4倍权重）', muteTitle: '暂时退出随机池（图鉴仍完整保留）', extraHtml: reset
    });
  }

  function policySpec(d, selected) {
    const { c, UI, opts, api } = d;
    return {
      inlineInHead: true, downAttr: 'data-aw-cx-blk', normalAttr: 'data-aw-cx-norm', upAttr: 'data-aw-cx-chase', muteAttr: 'data-aw-cx-mute',
      onModeChange: (mode, name) => {
        if (!name) return;
        if (api?.pool?.setItemMode) {
          if (mode === 'up') return Promise.resolve(api.pool.setItemMode('weather', name, d.chasedSet.has(name) ? 'normal' : 'up'));
          if (mode === 'down') return Promise.resolve(api.pool.setItemMode('weather', name, d.blacklistSet.has(name) ? 'normal' : 'down'));
          const tasks = [Promise.resolve(api.pool.setItemMode('weather', name, 'normal'))];
          if (d.mutedSet.has(name) && api.pool.toggleItemMuted) tasks.push(Promise.resolve(api.pool.toggleItemMuted('weather', name)));
          return Promise.all(tasks);
        }
        if (mode === 'up' && opts.toggleChasePin) return Promise.resolve(opts.toggleChasePin(name, '__all__'));
        if (mode === 'down' && opts.toggleBlacklist) {
          const tasks = [Promise.resolve(opts.toggleBlacklist(name))];
          if (d.chasedSet.has(name) && !d.blacklistSet.has(name) && opts.toggleChasePin) tasks.push(Promise.resolve(opts.toggleChasePin(name, '__all__')));
          return Promise.all(tasks);
        }
        if (mode === 'normal') {
          const tasks = [];
          if (d.chasedSet.has(name) && opts.toggleChasePin) tasks.push(Promise.resolve(opts.toggleChasePin(name, '__all__')));
          if (d.blacklistSet.has(name) && opts.toggleBlacklist) tasks.push(Promise.resolve(opts.toggleBlacklist(name)));
          if (d.mutedSet.has(name) && opts.toggleMutedPool) tasks.push(Promise.resolve(opts.toggleMutedPool(name)));
          return Promise.all(tasks);
        }
      },
      onMuteToggle: (_pageState, _liveCtx, btn) => {
        const name = btn?.getAttribute?.('data-aw-cx-mute');
        if (!name) return;
        if (api?.pool?.toggleItemMuted) {
          const tasks = [Promise.resolve(api.pool.toggleItemMuted('weather', name))];
          if (d.chasedSet.has(name) && !d.mutedSet.has(name) && api.pool.setItemMode) tasks.push(Promise.resolve(api.pool.setItemMode('weather', name, 'normal')));
          return Promise.all(tasks);
        }
        if (!opts.toggleMutedPool) return;
        const tasks = [Promise.resolve(opts.toggleMutedPool(name))];
        if (d.chasedSet.has(name) && !d.mutedSet.has(name) && opts.toggleChasePin) tasks.push(Promise.resolve(opts.toggleChasePin(name, '__all__')));
        return Promise.all(tasks);
      }
    };
  }

  function articleSpec(d) {
    const { UI, selected, pageState } = d;
    if (!selected) {
      const emptyMsg = d.hereOnly && !d.regionInfo.hasRegion
        ? '暂未获取到当前所在地，关闭「当前地区」筛选即可浏览全部天象词条。'
        : (d.hereOnly ? `当前所在大区（${esc(d.regionInfo.regionName)}）与筛选条件下暂无匹配的天象词条。` : '当前筛选条件下暂无匹配的天象词条。');
      const resetBtn = d.hereOnly ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-cx="reset-here-only">查看全部地区</button></div>' : '';
      return { emptyHtml: `<div class="aw-note-muted">${emptyMsg}${resetBtn}</div>`, entry: null };
    }
    const unlEntry = d.unlocked[selected.name];
    const isUnl = Boolean(unlEntry);
    const isManualEntry = Boolean(UI.weatherManualUnlocked?.[selected.name]
      || Object.keys(UI.weatherManualLights?.[selected.name] || {}).length
      || unlEntry?.manualUnlocked
      || unlEntry?.sources?.manual
      || unlEntry?.syncedFromMemo);
    const manualMap = UI.weatherManualLights?.[selected.name] || {};
    const hasManualFields = Object.keys(manualMap).length > 0;
    const isNaturalEnc = Boolean(d.naturalUnlocked[selected.name] && !unlEntry?.syncedFromMemo && !unlEntry?.manualUnlocked && !UI.weatherManualUnlocked?.[selected.name]);
    const peekView = resolveEntryPeekView(pageState, selected.name, isUnl, Boolean(UI.codexBrowseAll));
    const isFullPeeked = peekView.full;
    const hasPartialPeek = peekView.partial;
    const isTitlePeeked = peekView.title;
    const isImagePeeked = Boolean(!isFullPeeked && peekView.image);
    const showTrueTitle = peekView.isRevealed;
    const showTrueVisual = Boolean(isUnl || UI.codexBrowseAll || isFullPeeked);
    const masked = peekView.isLockedBase;
    const status = rowStatus(selected, d);
    const tier = weatherCodexAdapterTierNames[selected.tier] || formatCodexEntryIdentity(selected, 'weather', false).macroCategory || '天象';
    const pres = resolveCodexEntryPresentation(d.api, 'weather', selected);
    const geo = weatherCodexAdapterGeoInfo(selected, d.api);
    const regionHint = status.isCodexOnly && !geo.regNames.length && geo.regionHint === '待探索' ? '仅图鉴档案' : geo.regionHint;
    const monthHint = formatCodexMonthsDisplay(pres?.allowedMonths || selected.allowedMonths || selected.months, pres?.excludedMonths || selected.excludedMonths);
    const periodHint = formatCodexPeriodsDisplay(pres?.allowedPeriods || selected.allowedPeriods || selected.periods);
    const biomeHint = formatCodexBiomesDisplay(pres?.biomeIds || selected.biomeIds, d.api);
    const suffix = `${periodHint && periodHint !== '昼夜皆可' ? ` ｜ 时段：${periodHint}` : ''}${biomeHint ? ` ｜ 亲和地貌：${biomeHint}` : ''}`;
    const fragments = extractLoreFragmentList(selected.content, selected.name, selected.summary, selected);
    const fragmentKeys = fragments.map(f => f.key);
    let titleHtml;
    if (showTrueTitle) {
      titleHtml = `<div class="aw-card-title" data-aw-weather-title="${UI.codexBrowseAll && !isUnl ? 'browse' : isTitlePeeked && !isUnl ? 'peek' : 'unlocked'}">${renderWeatherIcon(selected.iconKey, UI.iconMode, 18)}${isTitlePeeked && !isUnl
        ? `<button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-codex-title-mask="1" data-aw-weather-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" title="点击盖回遮罩"><span>${esc(selected.name)}</span><span class="aw-peek-rehide-note aw-peek-rehide-note--inline">临时偷看 · 点击盖回</span></button>`
        : `<span>${esc(selected.name)}</span>`}</div>`;
    } else {
      titleHtml = `<div class="aw-card-title">${renderWeatherIcon('cloudy', UI.iconMode, 18)}<button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-codex-title-mask="1" data-aw-weather-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="未知${esc(tier)}真名：临时偷看真名" title="点击临时翻开真名"><span class="aw-creature-mask" aria-hidden="true"></span></button><span class="aw-note-muted" style="font-size:12px">??? · 未知${esc(tier)}</span></div>`;
    }
    const admission = status.isCodexOnly
      ? `<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(status.badgeText)}</span>`
      : status.isFixedCycle ? `<span class="aw-tag-pill" data-aw-schedule-kind="fixed_cycle">周期显现 · ${status.isGlobalActive ? '当前客观在场' : '未到窗口'}</span>` : '';
    const radar = radarHtml(d, selected, status, showTrueTitle);
    const fullBody = isNaturalEnc || UI.codexBrowseAll || isFullPeeked || (isUnl && !hasManualFields);
    const cueId = selected.entryId ?? selected.id ?? selected.name;
    const cueActive = isCodexCueActive(d.opts, 'weather', cueId);
    const cueBtnHtml = `<button type="button" class="aw-chip ${cueActive ? 'aw-chip--on' : ''}" data-aw-codex-share-story="1"${d.pureChassis ? ' disabled aria-disabled="true"' : ''} title="${d.pureChassis ? '纯底盘模式开启中：不可写入故事正文' : cueActive ? '点击撤回本回合对故事正文的同步' : '把本条天象已知信息排入下一轮故事正文'}">${cueActive ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;
    const maskActionsHtml = masked ? renderEntryMaskDualActionsHtml({ pureChassis: d.pureChassis, peekActive: isFullPeeked || hasPartialPeek }) : '';
    const editBtnHtml = renderEditEntryBtnHtml(d.c, { domain: 'weather', entryId: selected.name });
    return {
      title: selected.name, entry: selected, entryId: selected.entryId ?? selected.id ?? selected.name,
      masked, peekState: isFullPeeked || hasPartialPeek, titleHtml, editBtnHtml, maskActionsHtml, cueBtnHtml,
      tagPillsHtml: `<span class="aw-tag-pill">${esc(tier)}</span><span class="aw-tag-pill">${isUnl ? '已收录' : '未收录'}</span>${admission}`,
      policyBarHtml: policyHtml(d, selected, status),
      peekBannerHtml: '',
      firstAtHtml: !isFullPeeked && isUnl ? `<div class="aw-note-muted" style="margin-top:4px">首次收录：${escStamp(unlEntry.firstAt || '本存档')} · ${esc(unlEntry.region || '阿斯塔利亚')}</div>` : '',
      summaryHtml: `<div data-aw-weather-radar-host="1">${radar}</div>${fullBody
        ? `<div class="aw-note-muted" style="margin-top:6px">收录范围：${esc(regionHint)} ｜ 时令窗口：${esc(monthHint)}${esc(suffix)}</div>`
        : `<div class="aw-lore-meta"><div><span class="aw-lore-chip">出没大区</span><span>${esc(regionHint)}</span></div><div><span class="aw-lore-chip">时令窗口</span><span>${esc(monthHint)}${esc(suffix)}</span></div></div>`}`,
      dossierHtml: fullBody
        ? formatLoreSections(selected.content, selected.name, selected.summary, UI.codexTheme, Object.assign({}, selected, { browseAll: Boolean(UI.codexBrowseAll) }))
        : formatLoreFragmentSections(selected.content, selected.name, selected.summary, UI.codexTheme, {
          domain: 'weather', entry: selected, mode: 'peek', canReveal: !d.pureChassis, manual: manualMap,
          encounter: false, peek: peekView.fields, browseAll: false
        }),
      hookSpec: isManualEntry && !unlEntry?.syncedFromMemo
        ? { mode: 'manual_recorded', title: '收录提示', text: '本条目为手动补录，未向故事正文投递任何内容。', manualBtnLabel: '撤回手动补录', manualBtnAttrs: 'data-aw-weather-manual-record="1"' }
        : masked ? {
          mode: 'explore', title: '探索提示',
          text: '在对应地带满足气象与时令条件、或身处高概率感应区即可自然点亮并收录本条目。顶部「告诉正文」只投递下一轮线索，可随时撤回；下方补录只改变本条目收录状态。',
          manualBtnLabel: isManualEntry ? '撤回手动补录' : '手动补录图鉴', manualBtnAttrs: 'data-aw-weather-manual-record="1"'
        } : { mode: 'hidden' },
      entryCue: { active: cueActive },
      illustrationHtml: selected.imageUrl ? renderCodexIllustrationHtml({
        imageUrl: selected.imageUrl, title: selected.name, maskedTitle: `未知${tier} · 临时偷看原图`,
        concealed: !showTrueVisual, isPeekedImage: isImagePeeked, nameRevealed: showTrueTitle,
        wrapAttrs: 'data-aw-cx-img-wrap="1"', imgAttrs: 'data-aw-cx-img="1"'
      }) : '',
      illustrationSpec: { title: selected.name, maskedTitle: `未知${tier} · 临时偷看原图`, subtitle: tier },
      fragments,
      crossLinks: false,
      onPeek: () => peekEntry(d, selected),
      onRehide: () => clearPagePeek(pageState),
      onImagePeek: nextPeek => setPageEntryImagePeek(pageState, selected.name, nextPeek),
      onTitleMask: () => {
        if (UI.codexConfirmDialog) return;
        togglePageEntryTitlePeek(pageState, selected.name, fragmentKeys);
      },
      onFragment: btn => {
        if (UI.codexConfirmDialog) return;
        const key = btn.getAttribute('data-aw-codex-fragment');
        if (!key) return;
        togglePageEntryFragmentPeek(pageState, selected.name, key, fragmentKeys);
      },
      onReset: () => {
        if (UI.codexConfirmDialog) return;
        clearPagePeek(pageState);
        resetCodexManualEntry(UI, d.opts, 'weather', selected.name);
      },
      onManualRecord: () => {
        if (UI.codexConfirmDialog) return;
        const manualActive = Boolean(UI.weatherManualUnlocked?.[selected.name]
          || Object.keys(UI.weatherManualLights?.[selected.name] || {}).length
          || unlEntry?.manualUnlocked
          || unlEntry?.sources?.manual
          || unlEntry?.syncedFromMemo);
        if (manualActive) {
          clearPagePeek(pageState);
          revokeCodexManualEntries(UI, d.opts, 'weather', selected.name);
          return;
        }
        const region = manualRegion(selected);
        openCodexConfirmDialog(UI, {
          message: '将该条目手动标记为“已收录”？（适合旧档迁移或剧情已目击但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
          acceptLabel: '确认补录', cancelLabel: '取消',
          onAccept: () => {
            clearPagePeek(pageState);
            recordCodexManualEntry(UI, d.opts, 'weather', selected.name, {
              firstAt: '手动补录',
              region,
              count: 1,
              aliases: [selected.entryId, selected.id].filter(Boolean)
            });
            try {
              d.opts.api?.memo?.saveMemoNote?.(selected.name, selected.summary || selected.content || '', { firstAt: '手动补录', region, kind: 'entry', name: selected.name });
              d.opts.api?.memo?.applyMemoCodexSync?.(true);
            } catch (error) { /* manual UI state remains usable */ }
          }
        });
      },
      onAsk: () => {
        const revealed = isUnl || UI.codexBrowseAll || isTitlePeeked;
        askCodexInStory(UI, d.opts, {
          domain: 'weather', id: selected.entryId ?? selected.id ?? selected.name, name: selected.name,
          displayLabel: revealed ? selected.name : `未知${tier}`, onUpdated: () => request(d.c)
        });
      },
      onShare: () => {
        if (UI.codexConfirmDialog || d.pureChassis) return;
        if (!isUnl && !isCodexCueActive(d.opts, 'weather', selected.entryId ?? selected.id ?? selected.name)) {
          confirmCue(d, selected, d.unlocked); return;
        }
        toggleStoryShareForUnlockedEntry(UI, d.opts, cuePayload(d, selected));
      },
      bindActions: reader => {
        const bindRadarToggle = () => {
          const toggle = reader.querySelector('[data-aw-cx-radartog]') || reader.querySelector('[data-aw-radar-toggle]');
          if (!toggle) return;
          toggle.onclick = ev => {
            ev?.stopPropagation?.();
            if (UI.codexConfirmDialog) return;
            UI.codexRadarExpanded = !UI.codexRadarExpanded;
            const host = reader.querySelector('[data-aw-weather-radar-host="1"]');
            if (host) {
              host.innerHTML = radarHtml(d, selected, status, showTrueTitle);
              bindRadarToggle();
              if (UI.codexRadarExpanded && typeof reader.innerHTML === 'string'
                  && !reader.innerHTML.includes('data-aw-cx-radarpanel')) request(d.c);
            } else request(d.c);
          };
        };
        bindRadarToggle();
      }
    };
  }

  function isWeatherDomainEnabled(liveCtx) {
    const o = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
    return typeof o.api?.pool?.isDomainEnabled === 'function' ? o.api.pool.isDomainEnabled('weather') !== false : true;
  }

  return {
    id: 'weather', label: '天象', title: '天象图鉴', order: 10, isVisible: liveCtx => isWeatherDomainEnabled(liveCtx),
    initialState: () => ({ search: '', selectedId: '', filterValues: {} }),
    onOpenTerm(termName, pageState, liveCtx) {
      const UI = liveCtx?.UI || baseCtx.UI;
      const name = String(termName || '');
      if (UI) {
        UI.codexSelectedName = name;
        UI.codexFilterTier = 'all';
        UI.codexFilterStatus = 'all';
        UI.codexSearch = '';
        UI.codexHereOnly = false;
        UI.phenologyOnlyHere = false;
      }
      if (pageState) {
        pageState.selectedId = name;
        pageState.search = '';
        pageState._lastSyncedSearch = '';
      }
    },
    resolveContext,
    applySelection(d, pageState, liveCtx, name) {
      const UI = d.UI || (liveCtx && liveCtx.UI) || {};
      const st = ensureCanonicalPageState(pageState || d.pageState, UI, 'weather');
      const nextName = String(name || '');
      const next = d.filtered.find(entry => entry.name === nextName)
        || (!d.hereOnly ? d.entries.find(entry => entry.name === nextName) : null) || d.filtered[0] || null;
      if (UI._weatherLastSelectedName && UI._weatherLastSelectedName !== (next && next.name)) clearPagePeek(st);
      d.selected = next;
      UI.codexSelectedName = next ? next.name : nextName;
      UI._weatherLastSelectedName = next ? next.name : '';
      if (st.peek.entryId && st.peek.entryId !== UI.codexSelectedName) clearPagePeek(st);
      st.selectedId = UI.codexSelectedName;
    },
    units: {
      header: d => ({
        headKey: `${d.unlockedCount}|${d.totalCount}|${d.UI.codexBrowseAll}|${d.hereOnly}|${d.regionInfo.regionId}|${d.pureChassis}|${d.nextTurnCueSig}|${d.domainEnabled}`,
        titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">天象图鉴</span> <span class="aw-tag-pill">已收录 ${d.unlockedCount}/${d.totalCount}</span>${d.domainEnabled === false ? ' <span class="aw-tag-pill">唤醒已关闭</span>' : ''}</div>`,
        actionsWrapClass: 'aw-creature-fragment-controls', includeDevToggle: true,
        pageActionsHtml: '<button type="button" class="aw-chip" data-aw-decl-act="0" data-aw-weather-fragment-reset="all" data-aw-codex-fragment-reset="all" title="清除全部手动字段点亮与临时偷看；保留剧情遭遇收录，移除仅手动点亮的条目">全部重置</button>',
        isDev: d.isDev, isPlayer: d.isPlayer, closeAriaLabel: '关闭天象图鉴',
        isLocked: () => Boolean(d.UI.codexConfirmDialog),
        browseToggle: {
          pressed: Boolean(d.UI.codexBrowseAll), dataAttribute: 'data-aw-weather-explore="1"',
          onToggle: () => {
            clearPagePeek(d.pageState);
            d.UI.codexBrowseAll = !d.UI.codexBrowseAll;
            if (d.c.pageRegistry?.clearSubviews) d.c.pageRegistry.clearSubviews();
            else { d.UI.codexDevOpen = false; d.UI.codexCovenantOpen = false; }
            request(d.c);
          }
        },
        hereToggle: {
          pressed: Boolean(d.hereOnly),
          onToggle: () => {
            clearPagePeek(d.pageState);
            const nextHere = !Boolean(d.UI.codexHereOnly);
            d.UI.codexHereOnly = nextHere;
            d.UI.phenologyOnlyHere = nextHere;
            if (d.c.pageRegistry?.clearSubviews) d.c.pageRegistry.clearSubviews();
            else { d.UI.codexDevOpen = false; d.UI.codexCovenantOpen = false; }
            request(d.c);
          }
        },
        actions: [{
          label: '全部重置', title: '清除全部手动字段点亮与临时偷看；保留剧情遭遇收录，移除仅手动点亮的条目',
          onClick: () => {
            if (d.UI.codexConfirmDialog) return;
            if (!confirmCodexReset(d.UI, '重置天象图鉴的手动点亮与临时偷看？自然收录记录会保留。')) return;
            clearPagePeek(d.pageState);
            revokeCodexManualEntries(d.UI, d.opts, 'weather');
            setCodexDomainSortMode(d.UI, 'weather', 'prob_desc');
          }
        }]
      }),
      filters: (d, pageState, liveCtx) => filterSpec(d, pageState, liveCtx),
      directory: d => directorySpec(d),
      poolPolicy: d => d.selected ? policySpec(d, d.selected) : null,
      article: d => articleSpec(d)
    }
  };
}

const createWeatherCodexPageDefinition = weatherCodexAdapterPageDefinition;

module.exports = { createWeatherCodexPageDefinition };
