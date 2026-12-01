const { esc } = require('../host/domUtils');
const { openAwImageLightbox } = require('../host/overlayManager');
const { renderDirectoryTreeHtml, bindDirectoryTreeEvents, mountOrUpdateDirectoryTree } = require('../units/directoryTreeUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  renderDeclarativeFiltersHtml,
  bindDeclarativeFiltersEvents
} = require('../units/filterToolbarUnit');
const { formatLoreSections } = require('../units/loreArticleUnit');
const { renderWeatherIcon } = require('../../icons');
const { evaluateEntryRadar } = require('../../engine');
const { REGION_BY_ID } = require('../../regions');
const { COVENANT_CLAUSES } = require('../../devEditor');

function createWeatherCodexPage(ctx) {
  const baseCtx = ctx || {};

  const CODEX_THEMES = [
    ['journal', '手札'],
    ['parchment', '卷轴'],
    ['archive', '星穹'],
    ['minimal', '纯文']
  ];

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
    const unlocked = codex.unlocked || {};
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

    const stateKey = `${entries.length}|${Object.keys(unlocked).length}|${blacklistArr.join(',')}|${mutedArr.join(',')}|${chasedArr.join(',')}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${curReg ? curReg.id : ''}|${((curReg && curReg.candidates) || []).length}|${UI.codexBrowseAll}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}|${UI.codexSelectedName}|${UI.codexRadarExpanded}|${UI.codexTheme}|${UI.codexStyleMenuOpen}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${UI.codexDevOpen}|${UI.codexCovenantOpen}|${UI.iconMode}`;
    if (!forceRebuild && cm && cm._awKey === stateKey) return;
    if (cm) cm._awKey = stateKey;

    if (shell.searchInp && (!shell.isComposing || !shell.isComposing()) && shell.searchInp.value !== (UI.codexSearch || '')) {
      shell.searchInp.value = UI.codexSearch || '';
    }
    shell.filtersDiv.style.display = (UI.codexDevOpen || UI.codexCovenantOpen) ? 'none' : 'flex';

    const searchLow = String(UI.codexSearch || '').trim().toLowerCase();
    const totalCount = entries.length;
    const unlockedCount = entries.filter(e => Boolean(unlocked[e.name])).length;
    const senseCount = entries.filter(e => Boolean(candMap[e.name])).length;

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
        const revealed = isUnl || Boolean(cand) || UI.codexBrowseAll;
        const hay = revealed
          ? `${e.name} ${e.summary} ${e.content}`.toLowerCase()
          : `${TIER_NAMES[e.tier] || ''} ${(e.regionIds || []).join(' ')}`.toLowerCase();
        if (!hay.includes(searchLow)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const ca = candMap[a.name] ? candMap[a.name].probPct : -1;
      const cb = candMap[b.name] ? candMap[b.name].probPct : -1;
      if (cb !== ca) return cb - ca;
      const ua = unlocked[a.name] ? 1 : 0;
      const ub = unlocked[b.name] ? 1 : 0;
      if (ub !== ua) return ub - ua;
      return a.name.localeCompare(b.name, 'zh');
    });

    const selected = filtered.find(e => e.name === UI.codexSelectedName) || entries.find(e => e.name === UI.codexSelectedName) || filtered[0] || null;
    if (selected && !UI.codexSelectedName) UI.codexSelectedName = selected.name;
    if (pageState) {
      pageState.selectedId = UI.codexSelectedName || '';
      pageState.search = UI.codexSearch || '';
    }

    // 1. Header
    const inStudio = UI.codexDevOpen || UI.codexCovenantOpen;
    const headKey = `${unlockedCount}|${totalCount}|${senseCount}|${UI.codexBrowseAll}|${UI.codexTheme}|${UI.codexStyleMenuOpen}|${inStudio}|${isDev}`;
    if (shell.headDiv._awKey !== headKey) {
      shell.headDiv._awKey = headKey;
      const themeChips = CODEX_THEMES.map(([tid, lbl]) =>
        `<button type="button" class="aw-chip ${UI.codexTheme === tid ? 'aw-chip--on' : ''}" data-aw-cx="theme-${tid}">${lbl}</button>`
      ).join('');
      const styleMenuHtml = `<div class="aw-codex-pop-wrap">
          <button type="button" class="aw-chip ${UI.codexStyleMenuOpen ? 'aw-chip--on' : ''}" data-aw-cx="toggle-style-menu" title="切换图鉴排版风格">样式 ▾</button>
          ${UI.codexStyleMenuOpen ? `<div class="aw-codex-pop-menu" data-aw-cx-style-menu="1">${themeChips}</div>` : ''}
        </div>`;
      const devBtn = isDev
        ? `<button type="button" class="aw-chip ${inStudio ? 'aw-chip--on' : ''}" data-aw-cx="toggle-dev" title="通用制作台：可视化创作天象/魔物/现象/自定义域词条并写入世界书">${inStudio ? '返回图鉴' : '通用制作台'}</button>`
        : '';

      shell.headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">天象图鉴</span> <span class="aw-note-muted" style="font-size:10px;font-weight:500">原案·蛋黄鸟派</span> <span class="aw-tag-pill">已收录 ${unlockedCount}/${totalCount}</span>${senseCount ? `<span class="aw-tag-pill">本区 ${senseCount}</span>` : ''}</div>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          ${devBtn}
          ${styleMenuHtml}
          <button type="button" class="aw-chip ${UI.codexBrowseAll ? 'aw-chip--on' : ''}" data-aw-cx="toggle-all" title="隐藏：保留未遇见天象剪影；全览：直接查阅全部已启用天象">${UI.codexBrowseAll ? '全览' : '隐藏'}</button>
          <button type="button" class="aw-close-btn" data-aw-cx="close">×</button>
        </div>`;

      const closeCx = shell.headDiv.querySelector('[data-aw-cx="close"]');
      if (closeCx) {
        closeCx.onclick = ev => {
          ev.stopPropagation();
          UI.codexOpen = false;
          UI.codexStyleMenuOpen = false;
          UI.codexTierMenuOpen = false;
          UI.codexPrefMenuOpen = false;
          if (typeof c.renderToolbar === 'function') c.renderToolbar();
          triggerRender(false);
        };
      }
      const togStyle = shell.headDiv.querySelector('[data-aw-cx="toggle-style-menu"]');
      if (togStyle) {
        togStyle.onclick = ev => {
          ev.stopPropagation();
          UI.codexStyleMenuOpen = !UI.codexStyleMenuOpen;
          triggerRender(true);
        };
      }
      const togAll = shell.headDiv.querySelector('[data-aw-cx="toggle-all"]');
      if (togAll) {
        togAll.onclick = ev => {
          ev.stopPropagation();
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
      const togDev = shell.headDiv.querySelector('[data-aw-cx="toggle-dev"]');
      if (togDev) {
        togDev.onclick = ev => {
          ev.stopPropagation();
          UI.codexStyleMenuOpen = false;
          if (UI.codexDevOpen || UI.codexCovenantOpen) {
            if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
              c.pageRegistry.clearSubviews();
            } else {
              UI.codexDevOpen = false;
              UI.codexCovenantOpen = false;
            }
          } else if (isPlayer && !UI.covenantSigned) {
            UI._covChecks = (COVENANT_CLAUSES || []).map(() => false);
            if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
              c.pageRegistry.pushSubview('covenant');
            } else {
              UI.codexCovenantOpen = true;
            }
          } else if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
            c.pageRegistry.pushSubview('devStudio');
          } else {
            UI.codexDevOpen = true;
          }
          triggerRender(true);
        };
      }
      shell.headDiv.querySelectorAll('[data-aw-cx^="theme-"]').forEach(tb => {
        tb.onclick = ev => {
          ev.stopPropagation();
          const tid = tb.getAttribute('data-aw-cx').slice(6);
          if (tid) {
            UI.codexTheme = tid;
            UI.codexStyleMenuOpen = false;
            if (typeof c.savePrefs === 'function') c.savePrefs();
            if (api?.store?.patchPrefs) api.store.patchPrefs({ codexTheme: tid });
            triggerRender(true);
          }
        };
      });
    }

    if (UI.codexCovenantOpen && isDev && devStudio && typeof devStudio.renderCovenantSubview === 'function') {
      devStudio.renderCovenantSubview(cm, shell);
      return;
    }

    if (UI.codexDevOpen && isDev && devStudio && typeof devStudio.renderDevStudioPane === 'function') {
      devStudio.renderDevStudioPane(cm, shell, { fromPageRender: true, forceRebuild });
      return;
    }

    shell.bodyDiv.setAttribute('class', 'aw-codex-body');

    // 2. Filter Chips + Tier & Pref Sub-drawers (via FilterToolbarUnit)
    const filterKey = `${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${blacklistArr.length}|${mutedArr.length}|${chasedArr.length}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}`;
    if (shell.filterBtnsSpan._awKey !== filterKey) {
      shell.filterBtnsSpan._awKey = filterKey;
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
          title: '点击切换已收录天象的随机池策略（常态 → 降权4% → 暂退）'
        });
        prefDrawerControls.push({
          id: 'hideseen',
          label: poolPolicy.hideSeenOnMap ? '预报隐已录:开' : '预报隐已录:关',
          attrName: 'data-aw-cx-hideseen',
          attrValue: '1',
          active: Boolean(poolPolicy.hideSeenOnMap),
          title: '开启后地图大区气泡不再显示已收录的非灾厄天象'
        });
      }
      if ((blacklistArr.length > 0 || mutedArr.length > 0) && (Boolean(api?.pool?.clearDomainPolicies) || typeof opts.clearBlacklist === 'function' || typeof opts.clearMutedPool === 'function')) {
        prefDrawerControls.push({
          id: 'unblockall',
          label: '恢复权重',
          attrName: 'data-aw-cx-unblockall',
          attrValue: '1',
          title: '恢复所有降权/暂退天象的正常随机权重'
        });
      }

      const filterControls = [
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
            active: UI.codexFilterTier === id
          }))
        },
        {
          type: 'drawer',
          id: 'pref',
          open: Boolean(UI.codexPrefMenuOpen),
          controls: prefDrawerControls
        }
      ];

      shell.filterBtnsSpan.innerHTML = renderDeclarativeFiltersHtml(filterControls);
      bindDeclarativeFiltersEvents(shell.filterBtnsSpan, {
        chipAttr: 'data-aw-cx-st',
        menuAttr: 'data-aw-cx-menu',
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
      });

      const unblockAllBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-unblockall]');
      if (unblockAllBtn) {
        unblockAllBtn.onclick = ev => {
          ev.stopPropagation();
          if (api?.pool?.clearDomainPolicies) {
            Promise.resolve(api.pool.clearDomainPolicies('weather', { down: true, muted: true })).then(() => { triggerRender(true); });
          } else {
            Promise.all([
              typeof opts.clearBlacklist === 'function' ? Promise.resolve(opts.clearBlacklist()) : Promise.resolve(),
              typeof opts.clearMutedPool === 'function' ? Promise.resolve(opts.clearMutedPool()) : Promise.resolve()
            ]).then(() => { triggerRender(true); });
          }
        };
      }
      const cxUnlBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-unlmode]');
      if (cxUnlBtn && canSetGlobalPolicy) {
        cxUnlBtn.onclick = ev => {
          ev.stopPropagation();
          const nextMode = cxUnlBtn.getAttribute('data-aw-cx-unlmode') || 'normal';
          writeGlobalPolicy({ unlockedMode: nextMode }).then(() => { triggerRender(true); });
        };
      }
      const cxHideBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-hideseen]');
      if (cxHideBtn && canSetGlobalPolicy) {
        cxHideBtn.onclick = ev => {
          ev.stopPropagation();
          writeGlobalPolicy({ hideSeenOnMap: !poolPolicy.hideSeenOnMap }).then(() => { triggerRender(true); });
        };
      }
      shell.filterBtnsSpan.querySelectorAll('[data-aw-cx-tr]').forEach(b => {
        b.onclick = ev => {
          ev.stopPropagation();
          UI.codexFilterTier = b.getAttribute('data-aw-cx-tr') || 'all';
          UI.codexTierMenuOpen = false;
          triggerRender(true);
        };
      });
    }

    // 3. Body: DirectoryTreeUnit + Reader (NDimViewUnit + SegmentedPolicyUnit + LoreArticleUnit)
    const canReuseSplitPanes = typeof shell.bodyDiv.cloneNode === 'function';
    const existingListEl = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-codex-list') : null;
    const existingReaderEl = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-codex-reader') : null;
    const prevListScroll = existingListEl
      ? (Number(existingListEl.scrollTop) || Number(existingListEl._awLastListScrollTop) || 0)
      : 0;
    const curFilterSig = `${UI.codexBrowseAll}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}`;
    const shouldKeepListScroll = UI._lastCxFilterSig === curFilterSig;
    UI._lastCxFilterSig = curFilterSig;

    const dirItems = filtered.map(e => {
      const unl = unlocked[e.name];
      const cand = candMap[e.name];
      const isBlk = blacklistSet.has(e.name);
      const isMuted = mutedSet.has(e.name);
      const isChased = chasedSet.has(e.name);
      const revealed = Boolean(unl || cand || UI.codexBrowseAll);
      const isSel = selected && selected.name === e.name;
      const extraClass = cand ? (cand.isHighProb ? 'aw-codex-item--high' : 'aw-codex-item--ok') : '';
      const statusBadge = isMuted
        ? '<span class="aw-tag-pill" style="opacity:0.78">暂退池</span>'
        : (isBlk
          ? '<span class="aw-tag-pill" style="opacity:0.78">降权</span>'
          : (isChased
            ? '<span class="aw-tag-pill" style="border-color:rgba(217,119,6,0.55)">增权</span>'
            : (unl
              ? '<span class="aw-tag-pill">已收录</span>'
              : (cand ? `<span class="${cand.isHighProb ? 'aw-cand-pill aw-cand-pill--high' : 'aw-cand-pill'}">${cand.isHighProb ? '高概率' : '可遇'} ${cand.probPct}%</span>` : '<span class="aw-note-muted">未遇见</span>'))));
      return {
        id: e.name,
        pickAttrName: 'data-aw-cx-pick',
        pickAttrValue: e.name,
        active: isSel,
        locked: !revealed,
        muted: isMuted,
        extraClass,
        iconHtml: renderWeatherIcon(revealed ? e.iconKey : 'cloudy', UI.iconMode, 15),
        title: revealed ? e.name : `??? · 未知${TIER_NAMES[e.tier] || '天象'}`,
        subtitle: `[${TIER_NAMES[e.tier] || e.tier}]`,
        badgeHtml: statusBadge
      };
    });

    let readerHtml = '';
    if (!selected) {
      readerHtml = '<div class="aw-note-muted">点击左侧条目查看风物纪要与触发线索。</div>';
    } else {
      const unl = unlocked[selected.name];
      const cand = candMap[selected.name];
      const isBlkSel = blacklistSet.has(selected.name);
      const isMutedSel = mutedSet.has(selected.name);
      const isChasedSel = chasedSet.has(selected.name);
      const revealed = Boolean(unl || cand || UI.codexBrowseAll);
      const regNames = (selected.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
      const regionHint = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '') || '待探索');
      const monthHint = selected.months && selected.months.length ? `${selected.months.join('/')}月` : '全年皆可';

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
          muteTitle: '暂时退出随机池（图鉴仍完整保留）'
        })
        : '';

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
          tips: radar.tips,
          classicTriLabels: true
        });
      }

      if (!revealed) {
        readerHtml += `<div class="aw-card-title">${renderWeatherIcon('cloudy', UI.iconMode, 18)}<span>??? · 未知${esc(TIER_NAMES[selected.tier] || '天象')}</span><span style="margin-left:auto">${weightGroupHtml}</span></div>`;
        readerHtml += radarHtml;
        readerHtml += `<div class="aw-lore-meta">
          <div><span class="aw-lore-chip">出没大区</span><span>${esc(regionHint)}</span></div>
          <div><span class="aw-lore-chip">时令窗口</span><span>${esc(monthHint)}</span></div>
        </div>`;
        readerHtml += '<div class="aw-lore-hook"><div class="aw-lore-lbl">探索提示</div><div class="aw-lore-txt">在对应地带满足气象与时令条件、或身处高概率感应区即可自然点亮并收录本条目；也可点右上「隐藏」切至「全览」直接查阅。</div></div>';
      } else {
        readerHtml += `<div class="aw-card-title">${renderWeatherIcon(selected.iconKey, UI.iconMode, 18)}<span>${esc(selected.name)}</span><span class="aw-tag-pill">${esc(TIER_NAMES[selected.tier] || selected.tier)}</span><span style="margin-left:auto;display:inline-flex;gap:5px;flex-wrap:wrap">${weightGroupHtml}</span></div>`;
        if (unl) {
          readerHtml += `<div class="aw-note-muted" style="margin-top:4px">★ 首次收录：${esc(unl.firstAt || '本存档')} · ${esc(unl.region || '阿斯塔利亚')}</div>`;
        } else if (cand) {
          readerHtml += `<div class="aw-special-box" style="margin-top:6px"><b>${cand.isHighProb ? '◎ 高概率感应就绪' : '◌ 当前地区可触发'}</b>：此刻在「${esc(curReg.shortName)}」的数学触发概率约为 <b>${cand.probPct}%</b>${cand.isChased ? '（✦ 含你的主动寻象共鸣加成）' : ''}。</div>`;
        }
        readerHtml += radarHtml;
        readerHtml += `<div class="aw-note-muted" style="margin-top:6px">收录范围：${esc(regionHint)} ｜ 时令窗口：${esc(monthHint)}</div>`;
        if (selected.imageUrl) {
          readerHtml += `<div class="aw-codex-img-wrap" data-aw-cx-img-wrap="1" title="点击查看大图"><img class="aw-codex-img" src="${esc(selected.imageUrl)}" alt="${esc(selected.name)}" loading="lazy" data-aw-cx-img="1"></div>`;
        }
        readerHtml += formatLoreSections(selected.content, selected.name, selected.summary, UI.codexTheme);
      }
    }

    const dirCfg = {
      items: dirItems,
      pickAttrName: 'data-aw-cx-pick',
      savedScrollTop: shouldKeepListScroll ? prevListScroll : 0,
      emptyText: '当前筛选条件下暂无天象条目（未启用/灰灯条目会自动隐去）。',
      onSelect: name => {
        UI.codexSelectedName = name || '';
        triggerRender(true);
      }
    };
    const readerClass = `aw-codex-reader aw-codex-reader--${UI.codexTheme || 'journal'}`;
    let readerDiv;
    if (
      canReuseSplitPanes &&
      existingListEl &&
      existingReaderEl &&
      existingListEl.parentElement === shell.bodyDiv &&
      existingReaderEl.parentElement === shell.bodyDiv
    ) {
      mountOrUpdateDirectoryTree(existingListEl, dirCfg);
      existingReaderEl.className = readerClass;
      existingReaderEl.innerHTML = readerHtml;
      readerDiv = existingReaderEl;
    } else if (canReuseSplitPanes && UI.doc && typeof UI.doc.createElement === 'function') {
      shell.bodyDiv.innerHTML = '';
      const listNode = UI.doc.createElement('div');
      listNode.className = 'aw-codex-list';
      const readerNode = UI.doc.createElement('div');
      readerNode.className = readerClass;
      readerNode.innerHTML = readerHtml;
      shell.bodyDiv.appendChild(listNode);
      shell.bodyDiv.appendChild(readerNode);
      mountOrUpdateDirectoryTree(listNode, dirCfg);
      readerDiv = readerNode;
    } else {
      shell.bodyDiv.innerHTML = `${renderDirectoryTreeHtml(dirCfg)}<div class="${esc(readerClass)}">${readerHtml}</div>`;
      bindDirectoryTreeEvents(shell.bodyDiv.querySelector('.aw-codex-list') || shell.bodyDiv, dirCfg);
      readerDiv = shell.bodyDiv;
    }

    if (selected) {
      bindSegmentedPolicyEvents(readerDiv, {
        downAttr: 'data-aw-cx-blk',
        normalAttr: 'data-aw-cx-norm',
        upAttr: 'data-aw-cx-chase',
        muteAttr: 'data-aw-cx-mute',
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

    const radarTogBtn = readerDiv.querySelector('[data-aw-cx-radartog]') || readerDiv.querySelector('[data-aw-radar-toggle]');
    if (radarTogBtn) {
      radarTogBtn.onclick = ev => {
        ev.stopPropagation();
        UI.codexRadarExpanded = !UI.codexRadarExpanded;
        triggerRender(true);
      };
    }

    const cxImg = readerDiv.querySelector('[data-aw-cx-img]');
    const cxImgWrap = readerDiv.querySelector('[data-aw-cx-img-wrap]');
    if (cxImg) {
      cxImg.onerror = () => {
        if (cxImgWrap && typeof cxImgWrap.remove === 'function') cxImgWrap.remove();
        else if (cxImgWrap && cxImgWrap.style) cxImgWrap.style.display = 'none';
      };
    }
    if (cxImgWrap && selected && selected.imageUrl) {
      cxImgWrap.onclick = ev => {
        ev.stopPropagation();
        openCodexVeilPreview(UI.doc, selected);
      };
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
