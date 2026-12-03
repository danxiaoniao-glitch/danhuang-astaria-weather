const { esc } = require('../host/domUtils');
const {
  openAwImageLightbox,
  closeAwImageLightbox,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  readPureChassisGuard,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml,
  renderScopedConfirmHtml,
  bindScopedConfirmEvents
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes } = require('../units/directoryTreeUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  updateWorkbenchFilterBar
} = require('../units/filterToolbarUnit');
const { formatCreatureSections } = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');
const { REGION_BY_ID } = require('../../regions');
const { CREATURE_RARITIES, normalizeCreatureRarity } = require('../../creatures');

function createCreatureCodexPage(ctx) {
  const baseCtx = ctx || {};

  function formatEncounterPercent(fraction) {
    const pct = fraction * 100;
    return `${pct > 0 && pct < 0.01 ? '<0.01' : Number(pct.toFixed(2))}%`;
  }

  function creatureProbabilityLabel(row) {
    if (!Number.isFinite(row?.probability)) return '本区概率待演算';
    return `本区概率 ${formatEncounterPercent(row.probability)}`;
  }

  function creaturePoolExplanation(enabled, pool, hasEntries) {
    if (hasEntries === false) return '未检测到《魔物世界书》 · 随机池数量: 0';
    if (!enabled) return '生物 Demo 暂未开启 · 随机池数量: 0';
    if (!pool) return '遭遇总概率待演算';
    const { poolGateMode, poolGatePct, passCount } = pool;
    if (poolGateMode === 'sanctuary') return '遭遇总概率 0% · 结界庇护（魔物不刷新）';
    return `遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}${passCount ? '（以下按概率抽取）' : ''}`;
  }

  function renderCreatureImageHtml(entry, concealed, isPeekedImage, nameRevealed) {
    if (!entry || !entry.imageUrl) return '';
    return renderCodexIllustrationHtml({
      imageUrl: entry.imageUrl,
      title: entry.name,
      maskedTitle: `未知${entry.category || ''}生灵 · 临时偷看原图`,
      concealed,
      isPeekedImage,
      nameRevealed: Boolean(!concealed || nameRevealed),
      containMode: true,
      legacyZoomAttr: 'data-aw-creature-image-zoom',
      wrapAttrs: 'data-aw-creature-image="1"'
    });
  }

  function bindCreatureImageEl(container, entry, doc, subtitle, optsSpec) {
    if (!container || !entry || !entry.imageUrl) return;
    const o = (typeof optsSpec === 'function') ? { onLightbox: optsSpec } : (optsSpec || {});
    bindCodexIllustrationEvents(container, {
      doc,
      imageUrl: entry.imageUrl,
      title: entry.name,
      maskedTitle: `未知${entry.category || ''}生灵 · 临时偷看原图`,
      subtitle,
      concealed: Boolean(o.concealed),
      nameRevealed: Boolean(o.nameRevealed),
      themeSourceEl: o.themeSourceEl || null,
      onToggleImagePeek: o.onToggleImagePeek,
      onOpenLightbox: lb => {
        lb?.setAttribute?.('data-aw-creature-lightbox', entry.codexId);
        if (typeof o.onLightbox === 'function') o.onLightbox(lb);
      },
      onCloseLightbox: o.onCloseLightbox
    });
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

    // Dimensions in row order: safety, mana, intensity.
    // Vertex order [0, 2, 1]: top=safety(环境安全), bottom-right=intensity(气候烈度), bottom-left=mana(魔力浓度).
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
    if (!UI || !UI.creatureCodex) return;
    UI.creatureCodex.peekEntry = '';
    UI.creatureCodex.peekImageId = '';
    if (UI.creatureCodex.peekFields && typeof UI.creatureCodex.peekFields.clear === 'function') {
      UI.creatureCodex.peekFields.clear();
    }
  }

  function dismissCreatureFragmentConfirm(UI) {
    if (!UI || !UI.creatureCodex) return;
    UI.creatureCodex.confirmDialog?.remove?.();
    UI.creatureCodex.confirmDialog = null;
  }

  function revalidateCreatureCodexLightbox(UI, state, close = false) {
    const view = UI && UI.creatureCodex;
    const image = view && view.lightbox;
    if (!image) return;
    const canKeep = !close
      && (state?.chatRevision || 0) === image.chatRevision
      && Boolean(
        state?.unlocked?.[image.id]
        || view.browseAll
        || view.peekImageId === image.id
      );
    if (!canKeep) {
      if (UI && UI.doc) {
        closeAwImageLightbox(UI.doc);
      } else if (image.element && image.element.getAttribute && image.element.getAttribute('data-aw-creature-lightbox') === image.id) {
        image.element.style.display = 'none';
        image.element.innerHTML = '';
        image.element.removeAttribute?.('data-aw-creature-lightbox');
      }
      view.lightbox = null;
    }
  }

  function openCreatureConfirmDialog(UI, { message, acceptLabel, onAccept, focusSelector }) {
    if (!UI || !UI.creatureCodex || UI.creatureCodex.confirmDialog || !UI.codexModal) return;
    const hostDiv = UI.doc.createElement('div');
    hostDiv.style.display = 'contents';
    hostDiv.innerHTML = renderScopedConfirmHtml(
      { message, acceptLabel, cancelLabel: '取消' },
      {
        id: '__aw_creature_confirm__',
        messageId: '__aw_creature_confirm_message__',
        overlayAttr: 'data-aw-creature-confirm-overlay',
        actionAttr: 'data-aw-creature-fragment-confirm',
        cancelValue: 'cancel',
        okValue: 'accept'
      }
    );
    const overlay = hostDiv.firstElementChild || hostDiv;
    const cancel = () => {
      dismissCreatureFragmentConfirm(UI);
      if (focusSelector) UI.codexModal?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
    };
    bindScopedConfirmEvents(overlay, { onAccept }, {
      actionAttr: 'data-aw-creature-fragment-confirm',
      cancelValue: 'cancel',
      okValue: 'accept',
      onCancel: cancel,
      onAccept: () => {
        dismissCreatureFragmentConfirm(UI);
        if (typeof onAccept === 'function') onAccept();
      }
    });
    UI.creatureCodex.confirmDialog = overlay;
    UI.codexModal.appendChild(overlay);
    overlay.querySelector('[data-aw-creature-fragment-confirm="cancel"]')?.focus?.({ preventScroll: true });
  }

  function renderCreatureCodexPage(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const opts = c.opts || {};
    const api = opts.api;
    const readCreatureState = () => {
      const evalState = api?.domains?.getEvaluatedState ? api.domains.getEvaluatedState('creature') : null;
      const codexState = api?.codex?.getDomainCodex ? api.codex.getDomainCodex('creature') : null;
      if (evalState || codexState) return Object.assign({}, evalState || {}, codexState || {});
      return (typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null) || {};
    };
    const state = (extraOpts && extraOpts.creatureState && Object.keys(extraOpts.creatureState).length)
      ? extraOpts.creatureState
      : readCreatureState();
    const domainChanged = Boolean(extraOpts && extraOpts.domainChanged);

    const triggerRender = (force = true) => {
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
      else if (typeof c.requestRender === 'function') c.requestRender(force);
    };

    const { headDiv, filtersDiv, filterBtnsSpan, searchInp, bodyDiv } = shell;
    const view = UI.creatureCodex;
    const entries = (state.entries || []).filter(entry => entry.subdomain === 'monster');
    const unlocked = state.unlocked || {};
    const modes = state.poolModes || {};
    const mutedIds = new Set(state.mutedIds || []);
    const encounteredIds = state.encountered instanceof Set
      ? state.encountered
      : new Set(Array.isArray(state.encountered) ? state.encountered : []);
    const lights = state.fragmentLights || {};
    const pureChassis = readPureChassisGuard(opts);
    const fragmentMode = 'peek';
    const chatRevision = state.chatRevision || 0;
    if (view.chatRevision !== chatRevision) {
      view.chatRevision = chatRevision;
      clearCreaturePeek(UI);
      dismissCreatureFragmentConfirm(UI);
    }

    const dispatchJournal = api?.codex?.dispatchJournalAction;
    const canReset = Boolean(dispatchJournal || typeof opts.resetCreatureFragments === 'function');
    const canBatchFeed = Boolean(dispatchJournal || typeof opts.batchFeedCreatures === 'function');
    const canToggleFrag = Boolean(dispatchJournal || typeof opts.toggleCreatureFragment === 'function');
    const updateFragments = async (action, focusSelector) => {
      if (view.pending || UI.creatureCodex.confirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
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

    const rows = new Map((state.rows || []).map(row => [row.entry.codexId, row]));
    const categories = ['自然', '元素', '亚龙', '不死', '异种', '魔造', '传说级', '事件总纲'];
    const badge = entry => ({ 传说级: '传说', 事件总纲: '总纲' })[entry.category] || entry.category;
    const hidden = entry => !view.browseAll && !unlocked[entry.codexId];
    const pickKeys = new Map(entries.map((entry, index) => [entry, unlocked[entry.codexId] ? entry.codexId : `unknown-${index}`]));
    const collected = entries.filter(entry => Boolean(unlocked[entry.codexId])).length;
    const curRarityFilter = view.rarity || 'all';
    const needle = String(view.search || '').trim().toLowerCase();
    const filtered = entries.filter(entry => {
      if (view.category !== 'all' && entry.category !== view.category) return false;
      if (view.level !== 'all' && !entry.lifeLevels.includes(Number(view.level))) return false;
      if (view.status !== 'all' && Boolean(unlocked[entry.codexId]) !== (view.status === 'unlocked')) return false;
      if (curRarityFilter !== 'all') {
        const entryRarity = (typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(entry.rarityLabel)) || entry.rarityLabel || '';
        if (entryRarity !== curRarityFilter) return false;
      }
      if (!needle) return true;
      const light = lights[entry.codexId];
      const visibleFragments = view.browseAll
        ? (entry.fragments || [])
        : unlocked[entry.codexId]
          ? (entry.fragments || []).filter(fragment =>
            Object.hasOwn(light?.manual || {}, fragment.key) || Object.hasOwn(light?.encounter || {}, fragment.key))
          : [];
      const haystack = hidden(entry)
        ? entry.category
        : [entry.name, entry.category, ...visibleFragments.map(item => `${item.name || ''} ${item.text || ''}`)].join(' ');
      return haystack.toLowerCase().includes(needle);
    });
    filtered.sort((a, b) => (rows.get(b.codexId)?.probability || 0) - (rows.get(a.codexId)?.probability || 0)
      || (hidden(a) || hidden(b) ? 0 : a.name.localeCompare(b.name, 'zh')));

    const setupKey = JSON.stringify([view.category, view.level, view.status, curRarityFilter, state.enabled, collected, entries.length, view.browseAll, pureChassis, chatRevision, filtered.length]);
    const pageActionsHtml = `${canReset ? '<button type="button" class="aw-chip" data-aw-creature-fragment-reset="all" title="清除全部字段点亮与临时偷看；保留遭遇建卡，移除仅手动建卡的条目">全部重置</button>' : ''}
      <button type="button" class="aw-chip${view.browseAll ? ' aw-chip--on' : ''}" data-aw-creature-explore="1" aria-pressed="${view.browseAll}" title="默认以手账遮罩探索；开启全览后拉开全部遮罩完整查阅资料，不写入聊天变量或故事正文">全览</button>`;

    const updatedHead = updateWorkbenchShellHeader(shell, {
      ctx: c,
      domainId: 'creature',
      headKey: setupKey,
      force: domainChanged,
      sharedActions: true,
      closeAriaLabel: '关闭生物图鉴',
      actionsWrapClass: 'aw-creature-fragment-controls',
      isLocked: () => Boolean(UI.creatureCodex && UI.creatureCodex.confirmDialog),
      titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">生物图鉴</span> <span class="aw-tag-pill">已收录 ${collected}/${entries.length}</span>${state.enabled ? '' : ' <span class="aw-tag-pill">Demo 已关闭</span>'}</div>`,
      pageActionsHtml,
      onRender: triggerRender
    });

    if (updatedHead && headDiv) {
      const resetAll = headDiv.querySelector('[data-aw-creature-fragment-reset="all"]');
      if (resetAll) {
        resetAll.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog) return;
          updateFragments(() => {
            clearCreaturePeek(UI);
            return dispatchJournal
              ? dispatchJournal('creature', { op: 'resetAll' })
              : opts.resetCreatureFragments();
          }, '[data-aw-creature-fragment-reset="all"]');
        };
      }

      const exploreBtn = headDiv.querySelector('[data-aw-creature-explore]');
      if (exploreBtn) {
        exploreBtn.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog) return;
          clearCreaturePeek(UI);
          view.browseAll = !view.browseAll;
          view.search = '';
          triggerRender(true);
          headDiv.querySelector('[data-aw-creature-explore]')?.focus?.({ preventScroll: true });
        };
      }
    }

    if (renderStudioSubviewIfActive(shell, c, extraOpts)) {
      return;
    }

    const batchDisabled = !canBatchFeed || !filtered.length;
    const batchTitle = !filtered.length
      ? '当前筛选条件下暂无可喂给正文的生物条目'
      : fragmentMode === 'story'
        ? '将当前筛选出的生物条目全部点亮并授权喂给故事正文（弹窗预报 Token 后确认）'
        : '点击后将切至「告诉正文」并把当前筛选出的生物全部点亮（弹窗预报 Token 后确认）';
    const rarityTiers = Array.isArray(CREATURE_RARITIES) && CREATURE_RARITIES.length
      ? CREATURE_RARITIES
      : ['常见', '偶见', '罕见', '奇珍', '传说'];
    const filterControls = [
      { id: 'monster', label: '魔物', active: true, ariaPressed: true, attrName: 'data-aw-creature-subtab', attrValue: 'monster' },
      { id: 'normal', label: '普通生态', disabled: true, title: '普通生态子区尚无条目', attrName: 'data-aw-creature-subtab', attrValue: 'normal' },
      { type: 'select', key: 'category', label: '大类', attrName: 'data-aw-creature-filter', value: view.category, options: [['all', '全部'], ...categories.map(category => [category, category])] },
      { type: 'select', key: 'level', label: '生命层级', attrName: 'data-aw-creature-filter', value: view.level, options: [['all', '全部'], ...[1, 2, 3, 4, 5, 6].map(level => [String(level), `${level} 级`])] },
      { type: 'select', key: 'status', label: '收录状态', attrName: 'data-aw-creature-filter', value: view.status, options: [['all', '全部'], ['unlocked', '已收录'], ['locked', '未收录']] },
      { type: 'select', key: 'rarity', label: '生态频度', attrName: 'data-aw-creature-filter', value: curRarityFilter, options: [['all', '全部'], ...rarityTiers.map(tier => [tier, tier])] }
    ];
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
      searchPlaceholder: '搜生物/关键词…',
      searchValue: view.search,
      controls: filterControls,
      handlers: {
        selectAttr: 'data-aw-creature-filter',
        isLocked: () => Boolean(UI.creatureCodex.confirmDialog),
        onSelectChange: (key, val) => {
          view[key] = val;
          triggerRender(true);
        }
      }
    });

    const batchFeedBtn = filterBtnsSpan.querySelector('[data-aw-creature-batch-feed]');
    if (batchFeedBtn) {
      batchFeedBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || view.pending || !filtered.length) return;
        const current = readCreatureState();
        const curLights = current.fragmentLights || {};
        const curUnlocked = current.unlocked || {};
        let unlitCount = 0;
        for (const entry of filtered) {
          const frags = entry.fragments || [];
          const lit = new Set([
            ...Object.keys(curLights[entry.codexId]?.encounter || {}),
            ...Object.keys(curLights[entry.codexId]?.manual || {})
          ]);
          const isFullyLit = Boolean(curUnlocked[entry.codexId]) && frags.every(f => lit.has(f.key));
          if (!isFullyLit) unlitCount += 1;
        }
        const targetIds = filtered.map(e => e.codexId);
        const totalBatchTokens = api?.codex?.estimateCreatureFeedTokens
          ? Number(api.codex.estimateCreatureFeedTokens(targetIds)) || 0
          : 0;
        const totalCount = filtered.length;
        const avgTokens = totalCount > 0 ? Math.round(totalBatchTokens / totalCount) : 0;
        openCreatureConfirmDialog(UI, {
          message: `将把当前筛选出的 ${totalCount} 条生物（${unlitCount} 条未全亮）全部点亮并设为可喂给正文，预计单轮触发全档案时每条约 ${avgTokens} Tokens，整批合计约 ${totalBatchTokens} Tokens，是否继续？`,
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

    const selected = filtered.find(entry => entry.codexId === view.selected || entry.name === view.selected) || filtered[0];
    view.selected = selected?.codexId || '';
    if (pageState) {
      pageState.selectedId = view.selected;
      pageState.search = view.search || '';
    }
    if (view.peekEntry !== view.selected || fragmentMode !== 'peek') {
      view.peekEntry = '';
      if (view.peekFields && typeof view.peekFields.clear === 'function') view.peekFields.clear();
    }
    if (view.peekImageId && view.peekImageId !== view.selected) {
      view.peekImageId = '';
    }

    const tierLabel = entry => {
      const { min, max } = entry.lifeLevel;
      return min == null ? '层级未标注' : min === max ? `第${min}层级` : `第${min}–${max}层级`;
    };
    const statusLabel = entry => unlocked[entry.codexId] ? '已收录' : '未收录';

    const dirItems = filtered.map(entry => ({
      id: pickKeys.get(entry),
      pickAttrName: 'data-aw-creature-pick',
      pickAttrValue: pickKeys.get(entry),
      active: entry === selected,
      title: hidden(entry) ? `??? · 未知${entry.category}` : entry.name,
      subtitle: `[${badge(entry)}] · ${tierLabel(entry)}`,
      badgeHtml: `<span class="aw-tag-pill">${esc(creatureProbabilityLabel(rows.get(entry.codexId)))}</span>`
    }));

    let detailHtml = '<div class="aw-note-muted">当前筛选条件下暂无魔物条目。</div>';
    if (selected) {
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

      const concealed = !unlocked[selected.codexId];
      const titlePeeked = concealed && !view.browseAll && view.peekEntry === selected.codexId && view.peekFields.has('__title__');
      const showTrueTitle = !concealed || view.browseAll || titlePeeked;
      const showTrueVisual = !concealed || view.browseAll;
      const isImagePeeked = Boolean(!showTrueVisual && view.peekImageId === selected.codexId);
      const { manual = {}, encounter = {} } = concealed ? {} : entryLights;
      const allFrags = Array.isArray(selected.fragments) ? selected.fragments : [];
      const litKeysSet = new Set([...Object.keys(encounter), ...Object.keys(manual)]);
      const isFullyLit = !concealed && allFrags.every(f => litKeysSet.has(f.key));
      const canReveal = !view.browseAll;
      const regionHints = (selected.geography?.regionIds || []).slice(0, 3).map(id => REGION_BY_ID[id]?.name).filter(Boolean);
      const exploration = `<div class="aw-lore-sec" data-aw-creature-clue="1">
        <div class="aw-lore-lbl">出没线索</div>
        <div>${regionHints.length ? `可在 ${esc(regionHints.join('、'))} 一带寻找。` : '暂无可确认的出没地貌。'}</div>
        <div class="aw-note-muted">近距遭遇后建卡，首次只点亮可观察到的档案字段。</div>
        ${renderEntryMaskDualActionsHtml({ pureChassis })}
      </div>`;

      const peekBannerHtml = (!view.browseAll && hasEntryPeek)
        ? renderEntryPeekBannerHtml({ pureChassis })
        : '';

      const partialFeedBarHtml = (!concealed && !isFullyLit && !view.browseAll && !hasEntryPeek)
        ? `<div class="aw-codex-mask-actions" data-aw-codex-mask-actions="1">
            <button type="button" class="aw-chip" data-aw-codex-peek-entry="1" title="仅在当前窗口临时揭开本条目其余遮罩字段查看，不写入存档">偷偷看（仅本次查看）</button>
            <button type="button" class="aw-chip aw-chip--story-unlock" data-aw-codex-story-unlock="1"${pureChassis ? ' disabled aria-disabled="true"' : ''} title="${pureChassis ? '纯底盘模式开启中：不可写入图鉴或告诉故事正文' : '点亮本条目全部档案字段并同步给当前回合故事正文'}">记入图鉴 / 告诉正文</button>
          </div>`
        : '';

      let titleHtml;
      if (!concealed || view.browseAll) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="${view.browseAll && concealed ? 'browse' : 'unlocked'}">${esc(selected.name)}</div>`;
      } else if (titlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="peek"><button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" aria-label="生物真名：盖回遮罩" title="仅临时偷看 · 点击盖回遮罩">${esc(selected.name)}</button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title"><button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="未知${esc(selected.category)}生物真名：临时偷看真名" title="点击临时翻开真名偷看一眼"><span class="aw-creature-mask" aria-hidden="true"></span></button></div>`;
      }

      const editBtnHtml = renderEditEntryBtnHtml(c, {
        domain: 'creature',
        entryId: selected.codexId || selected.name
      });

      const normSelectedRarity = selected.rarityLabel
        ? ((typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(selected.rarityLabel)) || selected.rarityLabel)
        : '';
      detailHtml = `${titleHtml}
        <div class="aw-chip-row"><span class="aw-tag-pill">${esc(showTrueTitle ? (selected.classification || selected.category) : selected.category)}</span><span class="aw-tag-pill">${esc(tierLabel(selected))}</span><span class="aw-tag-pill">${statusLabel(selected)}</span>${normSelectedRarity ? `<span class="aw-tag-pill" title="生态频度：${esc(normSelectedRarity)}" data-aw-rarity-tier="${esc(normSelectedRarity)}" data-aw-creature-rarity="1">${esc(normSelectedRarity)}</span>` : ''}${editBtnHtml}${controls}</div>
        ${peekBannerHtml}
        ${renderCreatureImageHtml(selected, !showTrueVisual, isImagePeeked, showTrueTitle)}
        ${formatCreatureRadar(row, view.radarOpen, UI.codexTheme)}
        ${concealed && !view.browseAll ? exploration : partialFeedBarHtml}
        ${formatCreatureSections(selected, UI.codexTheme, { mode: 'peek', canReveal, manual, encounter, peek: view.peekFields, browseAll: view.browseAll })}`;
    }

    const theme = esc(UI.codexTheme || 'journal');
    const canToggleDomainEnabled = Boolean(api?.pool?.setDomainEnabled || typeof opts.setCreatureEnabled === 'function');
    const explanation = creaturePoolExplanation(state.enabled, state.poolSummary, entries.length > 0);
    const enableDemoBtnHtml = (!state.enabled && entries.length > 0 && canToggleDomainEnabled)
      ? ' <button type="button" class="aw-chip aw-chip--on" data-aw-creature-enable-demo="1" style="margin-left:6px;padding:1px 7px">开启生物生态 Demo</button>'
      : '';
    const poolBanner = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-creature-pool-summary="1">${esc(explanation)}${enableDemoBtnHtml}</div>`;
    const bodySig = `${poolBanner}|${dirItems.map(i => `${i.id}:${i.active}:${i.title}:${i.badgeHtml}`).join(',')}|${detailHtml}`;
    const filterKey = JSON.stringify([view.category, view.level, view.status, curRarityFilter, view.search, view.browseAll, chatRevision]);
    const existingListEl = bodyDiv.querySelector ? bodyDiv.querySelector('.aw-codex-list') : null;
    const existingReaderEl = bodyDiv.querySelector ? bodyDiv.querySelector('.aw-codex-reader') : null;
    if (!domainChanged && existingListEl && existingReaderEl && shell.creatureBodyHtml === bodySig && shell.creatureFilterKey === filterKey) return;
    const keepList = !domainChanged && shell.creatureFilterKey === filterKey;
    const keepReader = !domainChanged && shell.creatureSelected === view.selected;
    shell.creatureBodyHtml = bodySig;
    shell.creatureFilterKey = filterKey;
    shell.creatureSelected = view.selected;

    const { readerEl: readerDiv } = mountWorkbenchSplitPanes(shell, c, {
      keepListScroll: keepList,
      keepReaderScroll: keepReader,
      readerHtml: detailHtml,
      dirCfg: {
        items: dirItems,
        headerSlotHtml: poolBanner,
        pickAttrName: 'data-aw-creature-pick',
        emptyText: entries.length === 0 ? '未检测到《魔物世界书》词条。' : '当前筛选条件下暂无魔物条目。',
        isLocked: () => Boolean(UI.creatureCodex.confirmDialog),
        onSelect: key => {
          const nextId = filtered.find(entry => pickKeys.get(entry) === key)?.codexId || '';
          if (nextId !== view.selected) {
            view.peekImageId = '';
          }
          view.selected = nextId;
          triggerRender(true);
        }
      }
    });

    const enableDemoBtn = bodyDiv.querySelector ? bodyDiv.querySelector('[data-aw-creature-enable-demo="1"]') : null;
    if (enableDemoBtn) {
      enableDemoBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        const p = api?.pool?.setDomainEnabled
          ? api.pool.setDomainEnabled('creature', true)
          : (typeof opts.setCreatureEnabled === 'function' ? opts.setCreatureEnabled(true) : null);
        Promise.resolve(p).then(() => { triggerRender(true); });
      };
    }

    if (selected) {
      const concealedImg = !(Boolean(unlocked[selected.codexId]) || view.browseAll);
      const titlePeekedNow = concealedImg && fragmentMode === 'peek' && view.peekEntry === selected.codexId && view.peekFields.has('__title__');
      bindDetailEditEntryAction(readerDiv, c, {
        domain: 'creature',
        entry: selected,
        entryId: selected.codexId || selected.name,
        onRender: triggerRender
      });
      bindCreatureImageEl(readerDiv, selected, UI.doc, selected.category, {
        concealed: concealedImg,
        nameRevealed: !concealedImg || titlePeekedNow,
        themeSourceEl: UI.codexModal,
        onToggleImagePeek: nextPeek => {
          view.peekImageId = nextPeek ? selected.codexId : '';
          revalidateCreatureCodexLightbox(UI, readCreatureState());
          triggerRender(true);
        },
        onLightbox: element => {
          if (!element) return;
          view.lightbox = { id: selected.codexId, chatRevision, element };
          revalidateCreatureCodexLightbox(UI, readCreatureState());
        },
        onCloseLightbox: () => {
          if (view.lightbox && view.lightbox.id === selected.codexId) {
            view.lightbox = null;
          }
        }
      });
    }

    const resetEntry = readerDiv.querySelector('[data-aw-creature-fragment-reset="entry"]');
    if (resetEntry && selected) {
      resetEntry.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || resetEntry.disabled || resetEntry.hasAttribute?.('disabled')) return;
        updateFragments(() => {
          clearCreaturePeek(UI);
          if (!canReset) return undefined;
          return dispatchJournal
            ? dispatchJournal('creature', { op: 'resetEntry', id: selected.codexId })
            : opts.resetCreatureFragments(selected.codexId);
        }, '[data-aw-creature-fragment-reset="entry"]');
      };
    }

    const titleMaskBtn = readerDiv.querySelector('[data-aw-creature-title-mask]');
    if (titleMaskBtn && selected) {
      titleMaskBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
        const focusTitle = () => bodyDiv.querySelector('[data-aw-creature-title-mask]')?.focus?.({ preventScroll: true });
        view.peekEntry = selected.codexId;
        if (view.peekFields.has('__title__')) view.peekFields.delete('__title__');
        else view.peekFields.add('__title__');
        triggerRender(true);
        focusTitle();
      };
    }

    readerDiv.querySelectorAll('[data-aw-creature-fragment]').forEach(button => {
      if (String(button.tagName || '').toLowerCase() !== 'button') return;
      button.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
        const key = button.getAttribute('data-aw-creature-fragment');
        const focus = () => Array.from(bodyDiv.querySelectorAll('[data-aw-creature-fragment]'))
          .find(control => String(control.tagName || '').toLowerCase() === 'button' && control.getAttribute('data-aw-creature-fragment') === key)?.focus?.({ preventScroll: true });
        view.peekEntry = selected.codexId;
        if (view.peekFields.has(key)) view.peekFields.delete(key);
        else view.peekFields.add(key);
        triggerRender(true);
        focus();
      };
    });

    const peekEntryBtn = readerDiv.querySelector('[data-aw-codex-peek-entry="1"]');
    if (peekEntryBtn && selected) {
      peekEntryBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        view.peekEntry = selected.codexId;
        view.peekFields.add('__title__');
        (selected.fragments || []).forEach(f => {
          if (f && f.key) view.peekFields.add(f.key);
        });
        if (selected.imageUrl) view.peekImageId = selected.codexId;
        triggerRender(true);
      };
    }

    const rehideEntryBtn = readerDiv.querySelector('[data-aw-codex-rehide-entry="1"]');
    if (rehideEntryBtn && selected) {
      rehideEntryBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        clearCreaturePeek(UI);
        triggerRender(true);
      };
    }

    const storyUnlockBtns = readerDiv.querySelectorAll('[data-aw-codex-story-unlock="1"]');
    if (storyUnlockBtns && storyUnlockBtns.length && selected) {
      storyUnlockBtns.forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog || readPureChassisGuard(opts)) return;
          updateFragments(() => {
            clearCreaturePeek(UI);
            if (dispatchJournal && canBatchFeed) {
              return dispatchJournal('creature', { op: 'batchFeed', ids: [selected.codexId] });
            }
            if (typeof opts.batchFeedCreatures === 'function') {
              return opts.batchFeedCreatures([selected.codexId]);
            }
            if (dispatchJournal && canToggleFrag) {
              return dispatchJournal('creature', { op: 'toggleFragment', id: selected.codexId, key: '__title__' });
            }
            if (typeof opts.toggleCreatureFragment === 'function') {
              return opts.toggleCreatureFragment(selected.codexId, '__title__');
            }
            return undefined;
          });
        };
      });
    }

    const radarToggle = readerDiv.querySelector('[data-aw-creature-radar-toggle]');
    if (radarToggle) {
      radarToggle.onclick = () => {
        if (UI.creatureCodex.confirmDialog) return;
        view.radarOpen = !view.radarOpen;
        triggerRender(true);
        bodyDiv.querySelector('[data-aw-creature-radar-toggle]')?.focus?.({ preventScroll: true });
      };
    }

    if (selected) {
      const poolButtons = readerDiv.querySelectorAll('[data-aw-creature-pool]');
      const runPoolAction = async fn => {
        poolButtons.forEach(control => { control.disabled = true; });
        try {
          await fn();
          triggerRender(true);
        } finally {
          poolButtons.forEach(control => { control.disabled = false; });
        }
      };
      bindSegmentedPolicyEvents(readerDiv, {
        modeAttr: 'data-aw-creature-pool',
        muteAttr: 'data-aw-creature-pool',
        isLocked: () => Boolean(UI.creatureCodex.confirmDialog),
        onModeChange: choice => {
          if (api?.pool?.setItemMode) {
            runPoolAction(() => api.pool.setItemMode('creature', selected.codexId, choice));
          } else if (typeof opts.setCreaturePoolMode === 'function') {
            runPoolAction(() => opts.setCreaturePoolMode(selected.codexId, choice));
          }
        },
        onMuteToggle: () => {
          if (api?.pool?.toggleItemMuted) {
            runPoolAction(() => api.pool.toggleItemMuted('creature', selected.codexId));
          } else if (typeof opts.toggleCreatureMuted === 'function') {
            runPoolAction(() => opts.toggleCreatureMuted(selected.codexId));
          }
        }
      });
    }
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
      }
      if (pageState) {
        pageState.selectedId = name;
        pageState.search = '';
      }
    },
    clearCreaturePeek: targetUI => clearCreaturePeek(targetUI || baseCtx.UI),
    dismissCreatureFragmentConfirm: targetUI => dismissCreatureFragmentConfirm(targetUI || baseCtx.UI),
    revalidateCreatureCodexLightbox: (stateOrUI, stateOrClose, close) => {
      if (stateOrUI && stateOrUI.creatureCodex) {
        return revalidateCreatureCodexLightbox(stateOrUI, stateOrClose, Boolean(close));
      }
      return revalidateCreatureCodexLightbox(baseCtx.UI, stateOrUI, Boolean(stateOrClose));
    },
    render: renderCreatureCodexPage
  };
}

module.exports = {
  createCreatureCodexPage
};
