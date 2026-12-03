const { esc } = require('../host/domUtils');
const {
  openAwImageLightbox,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  readPureChassisGuard,
  readActiveMemoShareName,
  unlockAndShareCodexEntry,
  revokeCodexManualEntries,
  openCodexConfirmDialog,
  dismissCodexConfirmDialog,
  toggleStoryShareForUnlockedEntry,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes } = require('../units/directoryTreeUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  updateWorkbenchFilterBar
} = require('../units/filterToolbarUnit');
const {
  formatLoreSections,
  extractLoreFragmentList,
  formatLoreFragmentSections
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

  function weatherPoolExplanation(entries, snap, curReg, mutedSet, pureChassis) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return '本区触发概率 0% · 随机池数量：0（未启用天象世界书）';
    }
    if (pureChassis) {
      return '本区触发概率 0% · 随机池数量：0（纯底盘留白模式）';
    }
    const rawCands = (curReg && Array.isArray(curReg.candidates)) ? curReg.candidates : [];
    const activeCands = rawCands.filter(c => c && !mutedSet.has(c.name) && candidateProbabilityFraction(c, false) > 0);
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
    return `本区触发概率 ${formatEncounterPercent(totalFraction)} · 随机池数量：${activeCands.length}（以下按概率抽取）`;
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
      shell.searchInp.setAttribute('placeholder', '搜天象/关键词…');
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
    const fragmentMode = (!pureChassis && UI.weatherFragmentMode === 'story') ? 'story' : 'peek';
    const activeShareName = readActiveMemoShareName(opts);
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
    const stateKey = `${entries.length}|${Object.keys(unlocked).sort().join(',')}|${blacklistArr.join(',')}|${mutedArr.join(',')}|${chasedArr.join(',')}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${curReg ? curReg.id : ''}|${((curReg && curReg.candidates) || []).length}|${UI.codexBrowseAll}|${fragmentMode}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}|${UI.codexSelectedName}|${UI.weatherPeekEntryName || ''}|${UI.weatherPeekImageName || ''}|${peekFieldsSig}|${manualLightsSig}|${pureChassis}|${activeShareName}|${UI.codexRadarExpanded}|${UI.codexTheme}|${UI.codexStyleMenuOpen}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${UI.codexDevOpen}|${UI.codexCovenantOpen}|${UI.iconMode}`;
    if (!forceRebuild && !domainChanged && cm && cm._awKey === stateKey) return;
    if (cm) cm._awKey = stateKey;

    if (shell.searchInp && (!shell.isComposing || !shell.isComposing()) && shell.searchInp.value !== (UI.codexSearch || '')) {
      shell.searchInp.value = UI.codexSearch || '';
    }
    shell.filtersDiv.style.display = (UI.codexDevOpen || UI.codexCovenantOpen) ? 'none' : 'flex';

    const searchLow = String(UI.codexSearch || '').trim().toLowerCase();
    const totalCount = entries.length;
    const unlockedCount = entries.filter(e => Boolean(unlocked[e.name])).length;

    const filtered = entries.filter(e => {
      if (UI.codexFilterTier !== 'all' && e.tier !== UI.codexFilterTier) return false;
      const isUnl = Boolean(unlocked[e.name]);
      const cand = candMap[e.name];
      if (UI.codexFilterStatus === 'unlocked' && !isUnl) return false;
      if (UI.codexFilterStatus === 'here' && !cand) return false;
      if (UI.codexFilterStatus === 'chased' && !chasedSet.has(e.name)) return false;
      if (UI.codexFilterStatus === 'blacklisted' && !blacklistSet.has(e.name)) return false;
      if (UI.codexFilterStatus === 'muted' && !mutedSet.has(e.name)) return false;
      if (searchLow) {
        // Strict mask protection: cand alone NEVER unmasks entry name or prose in search!
        const revealedForSearch = isUnl || Boolean(UI.codexBrowseAll);
        const regNames = (e.regionIds || []).map(id => (REGION_BY_ID[id] && (REGION_BY_ID[id].shortName || REGION_BY_ID[id].name)) || id).join(' ');
        const hay = revealedForSearch
          ? `${e.name} ${e.summary} ${e.content} ${regNames}`.toLowerCase()
          : `${TIER_NAMES[e.tier] || ''} ${regNames} ${(e.regionIds || []).join(' ')}`.toLowerCase();
        if (!hay.includes(searchLow)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const pa = candidateProbabilityFraction(candMap[a.name], mutedSet.has(a.name));
      const pb = candidateProbabilityFraction(candMap[b.name], mutedSet.has(b.name));
      if (pb !== pa) return pb - pa;
      const ua = unlocked[a.name] ? 1 : 0;
      const ub = unlocked[b.name] ? 1 : 0;
      if (ub !== ua) return ub - ua;
      return a.name.localeCompare(b.name, 'zh');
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

    // 1. Header (aligned with Creature Codex: 已收录 x/总数 + 告诉正文 / 偷偷看 / 全部重置 / 全览)
    const headKey = `${unlockedCount}|${totalCount}|${UI.codexBrowseAll}|${fragmentMode}|${pureChassis}`;
    const pageActionsHtml = `<span class="aw-creature-fragment-controls" role="group" aria-label="图鉴遮罩模式">
        <button type="button" class="aw-chip${fragmentMode === 'story' ? ' aw-chip--on' : ''}" data-aw-weather-fragment-mode="story" data-aw-codex-fragment-mode="story" aria-pressed="${fragmentMode === 'story'}"${pureChassis ? ' disabled aria-disabled="true"' : ''} title="${pureChassis ? '纯底盘模式开启中：不可写入图鉴或故事正文' : '将手动翻开的条目与字段写入记录并喂给故事正文'}">告诉正文</button>
        <button type="button" class="aw-chip${fragmentMode === 'peek' ? ' aw-chip--on' : ''}" data-aw-weather-fragment-mode="peek" data-aw-codex-fragment-mode="peek" aria-pressed="${fragmentMode === 'peek'}" title="仅在本地临时翻开遮罩查看，不写入聊天变量或故事正文">偷偷看</button>
      </span>
      <button type="button" class="aw-chip" data-aw-weather-fragment-reset="all" data-aw-codex-fragment-reset="all" title="清除全部手动字段点亮与临时偷看；保留剧情遭遇收录，移除仅手动点亮的条目">全部重置</button>
      <button type="button" class="aw-chip ${UI.codexBrowseAll ? 'aw-chip--on' : ''}" data-aw-cx="toggle-all" data-aw-weather-explore="1" aria-pressed="${Boolean(UI.codexBrowseAll)}" title="默认以手账遮罩探索；开启全览后拉开全部遮罩完整查阅资料，不写入聊天变量或故事正文">全览</button><span style="display:none" aria-hidden="true">${UI.codexBrowseAll ? '全览' : '隐藏'}</span>`;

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
      titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">天象图鉴</span> <span class="aw-tag-pill">已收录 ${unlockedCount}/${totalCount}</span></div>`,
      pageActionsHtml,
      onRender: triggerRender
    });

    if (updatedHead && shell.headDiv) {
      shell.headDiv.querySelectorAll('[data-aw-weather-fragment-mode]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          const next = btn.getAttribute('data-aw-weather-fragment-mode');
          if (next === 'story' && pureChassis) return;
          const curMode = (!pureChassis && UI.weatherFragmentMode === 'story') ? 'story' : 'peek';
          if (next === curMode) return;
          const applySwitch = () => {
            clearWeatherPeekState(UI);
            if (next === 'peek') {
              revokeCodexManualEntries(UI, opts, 'weather');
            }
            UI.weatherFragmentMode = next;
            triggerRender(true);
            shell.headDiv.querySelector(`[data-aw-weather-fragment-mode="${next}"]`)?.focus?.({ preventScroll: true });
          };
          if (next === 'peek' && hasAnyWeatherManualRecord(UI)) {
            openCodexConfirmDialog(UI, {
              message: '切回偷看模式将重置本次手动喂给故事正文的遮罩进度，是否继续？',
              acceptLabel: '清除手动点亮并切换',
              onAccept: applySwitch,
              focusSelector: '[data-aw-weather-fragment-mode="peek"]'
            });
          } else {
            applySwitch();
          }
        };
      });

      const resetAllBtn = shell.headDiv.querySelector('[data-aw-weather-fragment-reset="all"]');
      if (resetAllBtn) {
        resetAllBtn.onclick = ev => {
          ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          revokeCodexManualEntries(UI, opts, 'weather');
          triggerRender(true);
          shell.headDiv.querySelector('[data-aw-weather-fragment-reset="all"]')?.focus?.({ preventScroll: true });
        };
      }

      const togAll = shell.headDiv.querySelector('[data-aw-cx="toggle-all"]');
      if (togAll) {
        togAll.onclick = ev => {
          ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          clearWeatherPeekState(UI);
          UI.codexBrowseAll = !UI.codexBrowseAll;
          if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
            c.pageRegistry.clearSubviews();
          } else {
            UI.codexDevOpen = false;
            UI.codexCovenantOpen = false;
          }
          triggerRender(true);
        };
      }
    }

    if (renderStudioSubviewIfActive(shell, c, extraOpts)) {
      return;
    }

    shell.bodyDiv.setAttribute('class', 'aw-codex-body');

    // 2. Filter Chips + Tier & Pref Sub-drawers
    const filterKey = `${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${blacklistArr.length}|${mutedArr.length}|${chasedArr.length}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}`;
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
      searchPlaceholder: '搜天象/关键词…',
      searchValue: UI.codexSearch || '',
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
    const curFilterSig = `${UI.codexBrowseAll}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}`;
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
      const probFrac = candidateProbabilityFraction(cand, isMuted);
      const probBadge = `<span class="aw-tag-pill">本区概率 ${esc(formatEncounterPercent(probFrac))}</span>`;

      return {
        id: e.name,
        pickAttrName: 'data-aw-cx-pick',
        pickAttrValue: e.name,
        active: isSel,
        locked: !revealed,
        muted: isMuted,
        iconHtml: renderWeatherIcon(revealed ? e.iconKey : 'cloudy', UI.iconMode, 15),
        title: revealed ? e.name : `??? · 未知${TIER_NAMES[e.tier] || '天象'}`,
        subtitle: `[${TIER_NAMES[e.tier] || e.tier}]`,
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

      const regNames = (selected.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
      const regionHint = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '') || '待探索');
      const monthHint = selected.months && selected.months.length ? `${selected.months.join('/')}月` : '全年皆可';

      const canResetEntry = Boolean(isManualEntry || isFullPeeked || hasPartialPeek || isImagePeekedSel);
      const resetTitle = canResetEntry
        ? '清除本条目字段点亮与临时偷看；若仅手动点亮则退回未收录'
        : '当前条目尚无手动点亮或临时偷看记录可重置';
      const resetBtnHtml = `<button type="button" class="aw-seg-btn" data-aw-weather-fragment-reset="entry" data-aw-codex-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${esc(resetTitle)}">重置</button>`;

      const isDisasterEntry = selected.tier === 'disaster';
      const canApiMode = Boolean(api?.pool?.setItemMode);
      const canApiMute = Boolean(api?.pool?.toggleItemMuted);
      const canWeightCtrl = !isDisasterEntry && (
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
      if (api?.environment?.evaluateItemNDim) {
        const evalRadar = api.environment.evaluateItemNDim('weather', selected.name, {
          regionId: UI.selectedRegionId || (snap && snap.location && snap.location.regionId) || undefined
        });
        if (evalRadar) {
          radar = Object.assign({}, evalRadar, { isBlacklisted: isBlkSel, isBlocked: isBlkSel });
        }
      }
      if (!radar) {
        radar = evaluateEntryRadar(selected, snap, { isBlacklisted: isBlkSel });
      }
      let radarHtml = '';
      if (radar) {
        const compactProb = radar.probPct > 0 ? `概率 ${radar.probPct}%` : '暂未就绪 (0%)';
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
            labelHtml: `<b>◎ 天象雷达</b> · ${esc(radar.regionName)} · ${esc(compactProb)} · 三维契合 ${radar.syncPct}%`,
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

      const isSharedNow = activeShareName === selected.name;
      const shareBtnHtml = isUnl
        ? `<button type="button" class="aw-chip ${isSharedNow ? 'aw-chip--on' : ''}" data-aw-codex-share-story="1"${pureChassis ? ' disabled aria-disabled="true"' : ''} title="${pureChassis ? '纯底盘模式开启中：不可写入故事正文' : (isSharedNow ? '点击撤回本回合对故事正文的同步' : '把本条天象已知信息同步给当前回合故事正文')}">${isSharedNow ? '已同步正文' : '告诉正文'}</button>`
        : '';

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

      const chipRowHtml = `<div class="aw-chip-row"><span class="aw-tag-pill">${esc(TIER_NAMES[selected.tier] || selected.tier)}</span><span class="aw-tag-pill">${isUnl ? '已收录' : '未收录'}</span>${shareBtnHtml}${editBtnHtml}${weightGroupHtml}</div>`;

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
        readerHtml += titleHtml;
        readerHtml += chipRowHtml;
        if (isFullPeeked) {
          readerHtml += renderEntryPeekBannerHtml({ pureChassis });
        } else if (isUnl) {
          readerHtml += `<div class="aw-note-muted" style="margin-top:4px">首次收录：${esc(unl.firstAt || '本存档')} · ${esc(unl.region || '阿斯塔利亚')}</div>`;
        }
        readerHtml += imgHtml;
        readerHtml += radarHtml;
        readerHtml += `<div class="aw-note-muted" style="margin-top:6px">收录范围：${esc(regionHint)} ｜ 时令窗口：${esc(monthHint)}</div>`;
        readerHtml += formatLoreSections(selected.content, selected.name, selected.summary, UI.codexTheme, selected);
      } else {
        readerHtml += titleHtml;
        readerHtml += chipRowHtml;
        if (hasPartialPeek) {
          readerHtml += renderEntryPeekBannerHtml({ pureChassis });
        }
        readerHtml += imgHtml;
        readerHtml += radarHtml;
        readerHtml += `<div class="aw-lore-meta">
          <div><span class="aw-lore-chip">出没大区</span><span>${esc(regionHint)}</span></div>
          <div><span class="aw-lore-chip">时令窗口</span><span>${esc(monthHint)}</span></div>
        </div>`;
        readerHtml += formatLoreFragmentSections(selected.content, selected.name, selected.summary, UI.codexTheme, {
          domain: 'weather',
          entry: selected,
          mode: fragmentMode,
          canReveal: !pureChassis || fragmentMode === 'peek',
          manual: manualMap,
          encounter: false,
          peek: UI.weatherPeekFields,
          browseAll: false
        });
        readerHtml += `<div class="aw-lore-hook"><div class="aw-lore-lbl">探索提示</div><div class="aw-lore-txt">在对应地带满足气象与时令条件、或身处高概率感应区即可自然点亮并收录本条目；可点击上方各分节按需翻开，或在下方选择「偷偷看」临时查阅、「记入图鉴 / 告诉正文」永久录入，也可点右上「隐藏」切至「全览」直接查阅。</div>${renderEntryMaskDualActionsHtml({ pureChassis })}</div>`;
      }
    }

    const { readerEl: readerDiv } = mountWorkbenchSplitPanes(shell, c, {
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

    const recordSelectedToStory = () => {
      if (!selected || readPureChassisGuard(opts)) return;
      const regNames = (selected.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
      const regText = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') || '阿斯塔利亚');
      unlockAndShareCodexEntry(UI, opts, {
        domain: 'weather',
        id: selected.name,
        name: selected.name,
        region: regText,
        tier: selected.tier || '',
        groupName: `世界天象 · ${TIER_NAMES[selected.tier] || '天象'}`,
        noteText: selected.summary || selected.content || ''
      });
    };

    if (selected) {
      bindDetailEditEntryAction(readerDiv, c, {
        domain: 'weather',
        entry: selected,
        entryId: selected.name,
        onRender: triggerRender
      });
      bindSegmentedPolicyEvents(readerDiv, {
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

    const resetEntryBtn = readerDiv.querySelector('[data-aw-weather-fragment-reset="entry"]');
    if (resetEntryBtn && selected) {
      resetEntryBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog || resetEntryBtn.disabled || resetEntryBtn.hasAttribute?.('disabled')) return;
        revokeCodexManualEntries(UI, opts, 'weather', selected.name);
        triggerRender(true);
      };
    }

    const titleMaskBtn = readerDiv.querySelector('[data-aw-weather-title-mask]');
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
            recordSelectedToStory();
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

    readerDiv.querySelectorAll('[data-aw-codex-fragment]').forEach(btn => {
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
            recordSelectedToStory();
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

    const radarTogBtn = readerDiv.querySelector('[data-aw-cx-radartog]') || readerDiv.querySelector('[data-aw-radar-toggle]');
    if (radarTogBtn) {
      radarTogBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog) return;
        UI.codexRadarExpanded = !UI.codexRadarExpanded;
        triggerRender(true);
      };
    }

    const peekBtn = readerDiv.querySelector('[data-aw-codex-peek-entry="1"]');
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
    const rehideBtn = readerDiv.querySelector('[data-aw-codex-rehide-entry="1"]');
    if (rehideBtn && selected) {
      rehideBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog) return;
        clearWeatherPeekState(UI);
        triggerRender(true);
      };
    }
    const storyUnlockBtns = readerDiv.querySelectorAll('[data-aw-codex-story-unlock="1"]');
    if (storyUnlockBtns && storyUnlockBtns.length && selected) {
      storyUnlockBtns.forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          if (UI.codexConfirmDialog || readPureChassisGuard(opts)) return;
          recordSelectedToStory();
          triggerRender(true);
        };
      });
    }
    const shareStoryBtn = readerDiv.querySelector('[data-aw-codex-share-story="1"]');
    if (shareStoryBtn && selected) {
      shareStoryBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.codexConfirmDialog || readPureChassisGuard(opts)) return;
        const regNames = (selected.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
        const regText = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') || '阿斯塔利亚');
        toggleStoryShareForUnlockedEntry(opts, {
          name: selected.name,
          firstAt: (unlocked[selected.name] && unlocked[selected.name].firstAt) || '图鉴收录',
          region: regText,
          groupName: `世界天象 · ${TIER_NAMES[selected.tier] || '天象'}`,
          noteText: selected.summary || selected.content || ''
        });
        triggerRender(true);
      };
    }

    if (selected && selected.imageUrl) {
      const unlSel = Boolean(unlocked[selected.name]);
      const isPeekedSelNow = Boolean(!unlSel && !UI.codexBrowseAll && (UI.weatherPeekEntryName === selected.name || UI.weatherPeekFields.has('__all__')));
      const titlePeekedNow = Boolean(!unlSel && !UI.codexBrowseAll && (isPeekedSelNow || UI.weatherPeekFields.has('__title__')));
      const revealedNow = Boolean(unlSel || UI.codexBrowseAll || isPeekedSelNow);
      bindCodexIllustrationEvents(readerDiv, {
        doc: UI.doc,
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
