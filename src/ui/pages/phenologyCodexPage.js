const { esc } = require('../host/domUtils');
const { codexRunStoryCueWithConfirm, codexRunManualRecordWithConfirm } = require('../units/codexActionConfirmUnit');
const {
  readPureChassisGuard, confirmCodexReset, isCodexCueActive,
  recordCodexManualEntry, revokeCodexManualEntries, resetCodexManualEntry,
  openCodexConfirmDialog, toggleStoryShareForUnlockedEntry, askCodexInStory
} = require('../host/overlayManager');
const { sortCodexDirectoryEntries, resolveCodexDomainSortMode } = require('../units/directorySortUnit');
const { bindSegmentedPolicyEvents } = require('../units/filterToolbarUnit');
const { extractLoreFragmentList, awLoreCachedPoolPolicy, awLoreCachedDomainCodex } = require('../units/loreArticleUnit');
const { bindDetailEditEntryAction } = require('../units/splitShellUnit');
const {
  ensureCanonicalPageState,
  clearPagePeek,
  peekPageEntryFull,
  togglePageEntryTitlePeek,
  togglePageEntryFragmentPeek,
  setPageEntryImagePeek,
  resolveEntryPeekView,
  bindDeclarativePageRender
} = require('../registry/codexPageRegistry');
const {
  DEFAULT_PHENO_VOLUMES, buildView, clearPeek, ensureState, article, cuePayload,
  directoryRow, gaugeHtml, poolText, regionHint
} = require('./phenologyCodexAdapter');

function phenologyCodexMonitorText(UI) {
  const env = UI && UI.snapshot && UI.snapshot.environment || {};
  const safetyRaw = env.axes && env.axes.safety;
  const baselineRaw = env.ecology && env.ecology.safetyEquilibrium;
  const safety = Number.isFinite(Number(safetyRaw)) ? String(Math.round(Number(safetyRaw))) : '—';
  const baseline = Number.isFinite(Number(baselineRaw)) ? String(Math.round(Number(baselineRaw))) : '—';
  const gateLabels = { city: '聚落', settlement: '聚落', wilderness: '荒野', sanctuary: '结界', wild: '荒野' };
  const gateRaw = env.ecology && env.ecology.gateMode;
  const gate = gateLabels[gateRaw] || gateRaw || '—';
  return safetyRaw == null && baselineRaw == null
    ? `动态安全度 ${safety}`
    : `动态安全度 ${safety} · 基线 ${baseline} · ${gate}`;
}

function phenologyCodexHeaderMeta(UI) {
  const monitorText = phenologyCodexMonitorText(UI);
  return `<span data-aw-pheno-safety-monitor="1" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${esc(monitorText)}</span>`
    + (UI && UI.snapshot && (UI.snapshot.timeProvisional || UI.snapshot.awaitingWorldTime) ? '<span class="aw-tag-pill" data-aw-pheno-time-provisional="1">等待首楼时间同步</span>' : '');
}

function createPhenologyCodexPage(ctx) {
  const baseCtx = ctx || {};

  function phenologyCodexSelectRow(view, pageState) {
    const requested = String(view.UI.phenologySelectedId || (pageState && pageState.selectedId) || '');
    const selected = view.filtered.find(row => row.id === requested || (row.entry && row.entry.name === requested)) || view.filtered[0] || null;
    if (selected) {
      pageState.selectedId = selected.id;
      view.UI.phenologySelectedId = selected.id;
    } else if (view.onlyHere) {
      pageState.selectedId = '';
      view.UI.phenologySelectedId = '';
    }
    view.selected = selected;
    view.pageState = pageState;
    return selected;
  }

  function phenologyCodexResetEphemeral(UI, pageState) {
    clearPeek(UI, pageState);
    if (UI) UI._phenologyLastSelectedId = '';
  }

  function phenologyCodexPeek(view, pageState) {
    const row = view.selected;
    if (!row) return;
    const fragKeys = extractLoreFragmentList(row.entry.body || row.entry.content || '', row.entry.name, row.entry.summary, row.entry)
      .map(fragment => fragment.key);
    fragKeys.push('trigger_reqs');
    peekPageEntryFull(pageState, row.id, fragKeys, Boolean(row.entry.imageUrl));
  }

  function phenologyCodexShare(view, pageState, requestRender) {
    const row = view.selected;
    if (!row || view.UI.codexConfirmDialog || readPureChassisGuard(view.opts)) return;
    const payload = cuePayload(row, view);
    const cueId = row.entry.entryId ?? row.entry.id ?? row.entry.w3Id ?? row.entry.name;
    codexRunStoryCueWithConfirm({
      UI: view.UI,
      opts: view.opts,
      domain: 'phenology',
      entryId: cueId,
      label: '',
      isKnown: row.encountered,
      isCueActive: isCodexCueActive(view.opts, 'phenology', cueId),
      onBeforeConfirm: () => { clearPeek(view.UI, pageState); requestRender(true); },
      toggleAction: () => {
        if (!toggleStoryShareForUnlockedEntry(view.UI, view.opts, payload)) return false;
        clearPeek(view.UI, pageState);
        requestRender(true);
        return true;
      }
    });
  }

  function phenologyCodexManual(view, pageState, requestRender) {
    const row = view.selected;
    if (!row || view.UI.codexConfirmDialog) return;
    const domCodex = awLoreCachedDomainCodex(view.opts && view.opts.api, 'phenology', null) || {};
    const strippedId = String(row.id || '').replace(/^phenology:/, '');
    const manualMap = view.UI.phenologyManualLights && view.UI.phenologyManualLights[row.id] || {};
    const isManual = Boolean(
      (domCodex.manualUnlocked && (domCodex.manualUnlocked[row.id] || domCodex.manualUnlocked[strippedId] || domCodex.manualUnlocked[row.entry.name]))
      || (view.UI.phenologyUnlocked && (view.UI.phenologyUnlocked[row.id] || view.UI.phenologyUnlocked[strippedId] || view.UI.phenologyUnlocked[row.entry.name]))
      || Object.keys(manualMap).length
    );
    const isNatural = Boolean(row.entry.unlocked || row.entry.seen || (!isManual && row.encountered));
    if (isManual && !isNatural) {
      clearPeek(view.UI, pageState);
      revokeCodexManualEntries(view.UI, view.opts, 'phenology', row.id);
      requestRender(true);
      return;
    }
    openCodexConfirmDialog(view.UI, {
      message: '将该条目手动标记为“已收录”？（适合旧档迁移或剧情已目击但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
      acceptLabel: '确认补录', cancelLabel: '取消',
      onAccept: () => {
        clearPeek(view.UI, pageState);
        recordCodexManualEntry(view.UI, view.opts, 'phenology', row.id, {
          firstAt: '手动补录',
          aliases: [row.entry.name, strippedId].filter(Boolean)
        });
        try {
          view.opts.api?.memo?.saveMemoNote?.(row.entry.name, row.entry.summary || row.entry.body || row.entry.content || '',
            { firstAt: '手动补录', region: regionHint(row.entry, view.geo), kind: 'entry', name: row.entry.name });
        } catch (error) { /* Session manual state remains usable. */ }
        requestRender(true);
      }
    });
  }

  function phenologyCodexArticleActions(row, view, pageState, requestRender, policySpec) {
    if (!row) return {};
    const allFragKeys = extractLoreFragmentList(row.entry.body || row.entry.content || '', row.entry.name, row.entry.summary, row.entry)
      .map(f => f.key);
    allFragKeys.push('trigger_reqs');
    return {
      onPeek: () => { if (!view.UI.codexConfirmDialog) phenologyCodexPeek(view, pageState); },
      onRehide: () => { if (!view.UI.codexConfirmDialog) clearPeek(view.UI, pageState); },
      onShare: () => phenologyCodexShare(view, pageState, requestRender),
      onAsk: () => {
        const payload = cuePayload(row, view);
        payload.displayLabel = row.revealed ? row.entry.name : `未知${row.volumeLabel || row.valenceLabel}现象`;
        askCodexInStory(view.UI, view.opts, payload);
      },
      onManualRecord: () => phenologyCodexManual(view, pageState, requestRender),
      onReset: () => {
        if (view.UI.codexConfirmDialog) return;
        clearPeek(view.UI, pageState);
        resetCodexManualEntry(view.UI, view.opts, 'phenology', row.id);
      },
      onTitleMask: () => {
        if (view.UI.codexConfirmDialog) return;
        togglePageEntryTitlePeek(pageState, row.id, allFragKeys);
      },
      onFragment: button => {
        if (view.UI.codexConfirmDialog) return;
        const key = button.getAttribute('data-aw-codex-fragment');
        if (!key) return;
        togglePageEntryFragmentPeek(pageState, row.id, key, allFragKeys);
      },
      onImagePeek: next => {
        setPageEntryImagePeek(pageState, row.id, next);
      },
      bindActions: (reader, detailSpec, state, liveCtx, render) => {
        const bindGaugesToggle = () => {
          const gaugesToggle = reader.querySelector('[data-aw-pheno-gauges-toggle="1"]');
          if (!gaugesToggle) return;
          gaugesToggle.onclick = event => {
            event?.stopPropagation?.();
            if (view.UI.codexConfirmDialog) return;
            view.gaugesExpanded = !view.gaugesExpanded;
            view.UI.phenologyGaugesExpanded = view.gaugesExpanded;
            pageState.gaugesExpanded = view.gaugesExpanded;
            const host = reader.querySelector('[data-aw-pheno-gauge-host="1"]');
            if (host) {
              host.innerHTML = gaugeHtml(view, row);
              bindGaugesToggle();
            } else render(true);
          };
        };
        bindGaugesToggle();
        const clueToggle = reader.querySelector('[data-aw-pheno-clue-toggle="1"]');
        if (clueToggle) clueToggle.onclick = event => {
          event?.stopPropagation?.();
          if (view.UI.codexConfirmDialog) return;
          if (!view.UI.phenologyExpandedClues) view.UI.phenologyExpandedClues = {};
          const key = row.entry.id || row.entry.name;
          view.UI.phenologyExpandedClues[key] = !view.UI.phenologyExpandedClues[key];
          if (!pageState.expandedClues) pageState.expandedClues = {};
          pageState.expandedClues[key] = view.UI.phenologyExpandedClues[key];
          render(true);
        };
        if (policySpec) {
          bindSegmentedPolicyEvents(reader, {
            modeAttr: policySpec.modeAttr,
            muteAttr: policySpec.muteAttr,
            isLocked: () => Boolean(view.UI.codexConfirmDialog),
            onModeChange: mode => Promise.resolve(policySpec.onModeChange(mode)).then(() => render(true)),
            onMuteToggle: () => Promise.resolve(policySpec.onMuteToggle()).then(() => render(true))
          });
        }
        bindDetailEditEntryAction(reader, liveCtx, { domain: 'phenology', entry: row.entry, entryId: row.id, onRender: render });
      }
    };
  }

  function phenologyCodexUnits(rawPageState, liveCtx, extraOpts) {
    const context = liveCtx || baseCtx;
    const pageState = ensureCanonicalPageState(rawPageState, context.UI, 'phenology');
    const requestRender = force => {
      if (typeof context.renderCodexModal === 'function') context.renderCodexModal(force);
      else if (typeof context.requestRender === 'function') context.requestRender(force);
    };
    return {
      resolveContext: (current, rawState, renderExtra) => {
        const UI = current.UI || {};
        const state = ensureState(UI, rawState || pageState);
        const view = buildView(current, state, renderExtra || extraOpts || {});
        view.sortMode = resolveCodexDomainSortMode(UI, 'phenology', state);
        const row = phenologyCodexSelectRow(view, state);
        if (UI._phenologyLastSelectedId && UI._phenologyLastSelectedId !== (row && row.id)) clearPeek(UI, state);
        UI._phenologyLastSelectedId = row ? row.id : '';
        if (state.peek.entryId && state.peek.entryId !== (row && row.id)) clearPeek(UI, state);
        return { view, row };
      },
      units: {
        header: ({ view }) => ({
          title: '阿斯塔利亚 · 世界', subtitle: '现象图鉴', badges: [`已收录 ${view.encounteredCount}/${view.entries.length}`],
          titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">现象图鉴</span> <span class="aw-tag-pill" data-aw-pheno-progress="1">已收录 ${view.encounteredCount}/${view.entries.length}</span>${phenologyCodexHeaderMeta(view.UI)}</div>`,
          pageActionsHtml: '<button type="button" class="aw-chip" data-aw-decl-act="0" data-aw-pheno-fragment-reset="all" data-aw-codex-fragment-reset="all">全部重置</button>',
          headKey: `phenology|${view.browseAll}|${view.onlyHere}|${view.regionInfo && view.regionInfo.regionId}|${view.encounteredCount}|${view.entries.length}|${view.passCount}`,
          includeDevToggle: true, closeAriaLabel: '关闭现象图鉴', actionsWrapClass: 'aw-creature-fragment-controls',
          isLocked: () => Boolean(view.UI.codexConfirmDialog),
          browseToggle: { pressed: view.browseAll, dataAttribute: 'data-aw-pheno-cx="toggle-mask" data-aw-pheno-explore="1"',
            onToggle: () => { clearPeek(view.UI, pageState); view.UI.phenologyBrowseAll = !view.browseAll; pageState.browseAll = !view.browseAll; requestRender(true); } },
          hereToggle: { pressed: view.onlyHere,
            onToggle: () => {
              clearPeek(view.UI, pageState);
              const nextHere = !view.onlyHere;
              view.UI.codexHereOnly = nextHere;
              view.UI.phenologyOnlyHere = nextHere;
              pageState.onlyHere = nextHere;
              if (context.pageRegistry?.clearSubviews) context.pageRegistry.clearSubviews();
              else { view.UI.codexDevOpen = false; view.UI.codexCovenantOpen = false; }
              requestRender(true);
            } },
          actions: [{ label: '全部重置', title: '清除全部手动字段点亮与临时偷看；保留剧情遭遇收录', onClick: () => {
            if (view.UI.codexConfirmDialog || !confirmCodexReset(view.UI, '重置现象图鉴的手动点亮与临时偷看？自然收录记录会保留。')) return;
            revokeCodexManualEntries(view.UI, view.opts, 'phenology');
            clearPeek(view.UI, pageState);
          } }]
        }),
        filters: ({ view }) => {
          const selectRow = {
            type: 'row',
            className: 'aw-filter-row--grid4',
            controls: [
              { type: 'select', key: 'volume', label: '', ariaLabel: '归卷', attrName: 'data-aw-pheno-select', value: view.volume,
                options: [['all', '归卷: 全部'], ...view.volumes.map(volume => [volume, volume])] },
              { type: 'select', key: 'valence', label: '', ariaLabel: '性质', attrName: 'data-aw-pheno-select', value: view.valence,
                options: [['all', '性质: 全部'], ['良性', '良性'], ['中性', '中性'], ['恶性', '恶性']] },
              { type: 'select', key: 'severity', label: '', ariaLabel: '烈度', attrName: 'data-aw-pheno-select', value: view.severity,
                options: [['all', '烈度: 全部'], ['trace', '极轻度'], ['light', '轻度'], ['moderate', '中度'], ['severe', '剧烈'], ['extreme', '极端剧烈']] },
              { type: 'select', key: 'trend', label: '', ariaLabel: '趋势', attrName: 'data-aw-pheno-select', value: view.trend,
                options: [['all', '趋势: 全部'], ['heat', '炽暖'], ['cold', '严寒'], ['drought', '旱燥'], ['mana', '魔力'], ['imbalance', '失衡'], ['stable', '平稳'], ['safety', '含安全度门槛']] }
            ]
          };
          const subRow = {
            type: 'row',
            className: 'aw-filter-row--pheno-sub',
            controls: [
              { type: 'sort', domainId: 'phenology', value: view.sortMode, hideLabel: true, ariaLabel: '排序' },
              { type: 'raw', html: `<span class="aw-note-muted aw-pheno-count-pill" data-aw-pheno-count="1">条目：${view.filtered.length}/${view.entries.length}</span>` }
            ]
          };
          const uiPropMap = {
            volume: 'phenologyVolumeFilter',
            valence: 'phenologyValenceFilter',
            severity: 'phenologySeverityFilter',
            trend: 'phenologyTrendFilter'
          };
          return {
            controls: [selectRow, subRow],
            selectAttr: 'data-aw-pheno-select',
            searchPlaceholder: '搜现象、大区、子区或城名（如挽歌堡/铁炉堡）…',
            sort: { domainId: 'phenology', value: view.sortMode, inline: true },
            onSelectChange: (key, value) => {
              pageState[key] = value;
              if (uiPropMap[key]) view.UI[uiPropMap[key]] = value;
            }
          };
        },
        directory: ({ view }) => {
          const sortedRows = sortCodexDirectoryEntries(view.filtered, { mode: view.sortMode || 'prob_desc', extractMeta: r => r.sortMeta });
          const items = sortedRows.map((row, index) => directoryRow(row, index, pageState.selectedId));
          const byToken = new Map(items.map(item => [item.id, item.entryId]));
          const hereSummary = view.onlyHere
            ? (view.regionInfo && view.regionInfo.hasRegion
              ? ` · 当前地区（${view.regionInfo.regionName}）：共 ${view.filtered.length}/${view.entries.length} 条`
              : ` · 当前地区筛选：暂未获取到当前所在地（0/${view.entries.length} 条）`)
            : '';
          const emptyText = view.onlyHere && view.regionInfo && !view.regionInfo.hasRegion
            ? '暂未获取到当前所在地，待首楼同步地点后即可按当前大区筛选。'
            : (view.onlyHere ? '当前所在大区与筛选条件下暂无现象条目。' : '当前筛选条件下暂无现象条目。');
          const resetActionHtml = view.onlyHere && !items.length
            ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-dir-reset="here-only" data-aw-cx="reset-here-only">查看全部地区</button></div>'
            : '';
          return { items, skipAutoSort: true, listClass: 'aw-phenology-list', listAttrs: 'data-aw-phenology-list="1"', listDataAttr: 'data-aw-phenology-list',
            listSelector: '.aw-phenology-list', readerSelector: '.aw-phenology-reader', readerClass: 'aw-phenology-reader',
            pickAttrName: 'data-aw-phenology-pick', emptyText, resetActionHtml,
            headerSlotHtml: `<div class="aw-creature-pool-summary aw-creature-pool-summary--${esc(view.UI.codexTheme || 'journal')}" data-aw-codex-pool-summary="1" data-aw-pheno-pool-summary="1">${esc(poolText(view))} · ${esc(phenologyCodexMonitorText(view.UI) + hereSummary)}</div>`,
            onSelect: token => {
              const id = byToken.get(token) || token;
              const previous = String(pageState.selectedId || '');
              pageState.selectedId = id;
              view.UI.phenologySelectedId = id;
              if (String(id) !== previous) clearPeek(view.UI, pageState);
              return id;
            } };
        },
        ndimView: () => null,
        poolPolicy: ({ view, row }) => {
          if (!row || !view.opts.api?.pool?.getItemPolicy) return null;
          const policy = awLoreCachedPoolPolicy(view.opts.api, 'phenology', row.id, null) || { mode: 'normal', muted: false };
          const domCodex = awLoreCachedDomainCodex(view.opts.api, 'phenology', null) || {};
          const strippedId = String(row.id || '').replace(/^phenology:/, '');
          const peekView = resolveEntryPeekView(pageState, row.id, row.encountered, view.browseAll);
          const canReset = Boolean(
            (domCodex.manualUnlocked && (domCodex.manualUnlocked[row.id] || domCodex.manualUnlocked[strippedId] || domCodex.manualUnlocked[row.entry.name]))
            || (view.UI.phenologyUnlocked && (view.UI.phenologyUnlocked[row.id] || view.UI.phenologyUnlocked[strippedId] || view.UI.phenologyUnlocked[row.entry.name]))
            || peekView.any
          );
          return { mode: policy.mode, muted: policy.muted, modeAttr: 'data-aw-pheno-policy-mode', muteAttr: 'data-aw-pheno-policy-mute',
            ariaLabel: row.revealed ? `现象词条权重控制：${row.entry.name}` : '未知现象词条权重控制',
            extraHtml: `<button type="button" class="aw-seg-btn" data-aw-codex-reset="entry" data-aw-pheno-fragment-reset="entry" data-aw-codex-fragment-reset="entry"${canReset ? '' : ' disabled'}>重置</button>`,
            onModeChange: mode => view.opts.api.pool.setItemMode('phenology', row.id, mode),
            onMuteToggle: () => view.opts.api.pool.toggleItemMuted('phenology', row.id) };
        },
        article: (derived) => {
          const { view, row } = derived;
          const spec = article(row, view);
          if (!row) return spec;
          const policySpec = page.units.poolPolicy ? page.units.poolPolicy(derived) : null;
          const actions = phenologyCodexArticleActions(row, view, pageState, requestRender, policySpec);
          return { ...spec, ...actions, crossLinks: false, entryCue: { payload: cuePayload(row, view), active: isCodexCueActive(view.opts, 'phenology', row.entry.entryId ?? row.entry.id ?? row.entry.w3Id ?? row.entry.name) } };
        }
      }
    };
  }

  const page = {
    id: 'phenology', label: '现象', tabLabel: '现象', title: '现象图鉴', order: 30, splitRatio: [0.95, 1.35],
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      const available = Boolean(opts.api?.domains?.getEvaluatedState || typeof opts.getCreatureState === 'function' || typeof opts.getPhenology === 'function');
      if (!available) return false;
      return typeof opts.api?.pool?.isDomainEnabled === 'function' ? opts.api.pool.isDomainEnabled('phenology') !== false : true;
    },
    initialState: () => ensureCanonicalPageState({ search: '', selectedId: '', volume: 'all', valence: 'all', onlyHere: false, severity: 'all', trend: 'all', gaugesExpanded: false }),
    onOpenTerm(termName, pageState, liveCtx) {
      const UI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const name = String(termName || '');
      if (UI) {
        UI.phenologySelectedId = name;
        UI.codexHereOnly = false;
        UI.phenologyOnlyHere = false;
      }
      if (pageState) {
        pageState.onlyHere = false;
        pageState.selectedId = name;
        pageState.search = '';
        pageState._lastSyncedSearch = '';
      }
    },
    applySelection(derived, pageState, liveCtx, selectedId) {
      const view = derived && derived.view;
      const id = String(selectedId || '');
      const row = view && Array.isArray(view.filtered) ? view.filtered.find(item => String(item.id) === id) : null;
      const UI = (liveCtx && liveCtx.UI) || baseCtx.UI || {};
      if (!row) return;
      if (UI._phenologyLastSelectedId && UI._phenologyLastSelectedId !== id) clearPeek(UI, pageState);
      view.selected = row;
      derived.row = row;
      UI.phenologySelectedId = id;
      UI._phenologyLastSelectedId = id;
      pageState.selectedId = id;
    }
  };
  page.units = {};
  page.resolveContext = (liveCtx, state, extraOpts) => {
    const declaration = phenologyCodexUnits(state, liveCtx, extraOpts);
    Object.assign(page.units, declaration.units);
    return declaration.resolveContext(liveCtx, state, extraOpts);
  };
  return bindDeclarativePageRender(page, baseCtx);
}

module.exports = { DEFAULT_PHENO_VOLUMES, createPhenologyCodexPage };
