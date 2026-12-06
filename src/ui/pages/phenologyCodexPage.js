const { esc } = require('../host/domUtils');
const {
  readPureChassisGuard, confirmCodexReset, isCodexCueActive, revokeCodexManualEntries,
  openCodexConfirmDialog, toggleStoryShareForUnlockedEntry, askCodexInStory,
  renderEntryMaskDualActionsHtml, renderEntryPeekBannerHtml
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes, updateCodexReaderSelection } = require('../units/directoryTreeUnit');
const { sortCodexDirectoryEntries, resolveCodexDomainSortMode, setCodexDomainSortMode } = require('../units/directorySortUnit');
const { bindSegmentedPolicyEvents, updateWorkbenchFilterBar, renderSegmentedPolicyHtml } = require('../units/filterToolbarUnit');
const { extractLoreFragmentList, bindCodexDetailActions, renderCodexDetailCard, awLoreWithCodexCache, awLoreCachedPoolPolicy } = require('../units/loreArticleUnit');
const { updateWorkbenchShellHeader, renderStudioSubviewIfActive, renderEditEntryBtnHtml, bindDetailEditEntryAction } = require('../units/splitShellUnit');
const {
  DEFAULT_PHENO_VOLUMES, buildView, clearPeek, ensureState, identity, article, cuePayload,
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
    + (UI && UI.snapshot && UI.snapshot.timeProvisional ? '<span class="aw-tag-pill" data-aw-pheno-time-provisional="1">时间 provisional</span>' : '');
}

function createPhenologyCodexPage(ctx) {
  const baseCtx = ctx || {};

  function phenologyCodexSelectRow(view, pageState) {
    const requested = String(view.UI.phenologySelectedId || (pageState && pageState.selectedId) || '');
    const selected = view.filtered.find(row => row.id === requested) || view.filtered[0] || null;
    if (selected) {
      pageState.selectedId = selected.id;
      view.UI.phenologySelectedId = selected.id;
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
    ensureState(view.UI, pageState);
    view.UI.phenologyPeekEntryId = row.id;
    view.UI.phenologyPeekFields.add('__all__');
    view.UI.phenologyPeekFields.add('__title__');
    extractLoreFragmentList(row.entry.body || row.entry.content || '', row.entry.name, row.entry.summary, row.entry)
      .forEach(fragment => view.UI.phenologyPeekFields.add(fragment.key));
    view.UI.phenologyPeekFields.add('trigger_reqs');
    pageState.peekEntryId = row.id;
  }

  function phenologyCodexShare(view, pageState, requestRender) {
    const row = view.selected;
    if (!row || view.UI.codexConfirmDialog || readPureChassisGuard(view.opts)) return;
    const payload = cuePayload(row, view);
    const cueId = row.entry.entryId ?? row.entry.id ?? row.entry.w3Id ?? row.entry.name;
    if (!row.encountered && !isCodexCueActive(view.opts, 'phenology', cueId)) {
      clearPeek(view.UI, pageState);
      requestRender(true);
      openCodexConfirmDialog(view.UI, {
        message: '这条线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
        acceptLabel: '排入下轮正文', cancelLabel: '取消',
        onAccept: () => {
          if (!toggleStoryShareForUnlockedEntry(view.UI, view.opts, payload)) return false;
          clearPeek(view.UI, pageState);
          requestRender(true);
          return true;
        }
      });
      return;
    }
    toggleStoryShareForUnlockedEntry(view.UI, view.opts, payload);
  }

  function phenologyCodexManual(view, pageState, requestRender) {
    const row = view.selected;
    if (!row || view.UI.codexConfirmDialog) return;
    const manualMap = view.UI.phenologyManualLights && view.UI.phenologyManualLights[row.id] || {};
    const isManual = Boolean(view.UI.phenologyUnlocked && (view.UI.phenologyUnlocked[row.id] || view.UI.phenologyUnlocked[row.entry.name]) || Object.keys(manualMap).length);
    const isNatural = Boolean(row.entry.unlocked || row.entry.seen || !isManual && row.encountered);
    if (isManual && !isNatural) {
      revokeCodexManualEntries(view.UI, view.opts, 'phenology', row.id);
      requestRender(true);
      return;
    }
    openCodexConfirmDialog(view.UI, {
      message: '将该条目手动标记为“已收录”？（适合旧档迁移或剧情已目击但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
      acceptLabel: '确认补录', cancelLabel: '取消',
      onAccept: () => {
        if (!view.UI.phenologyUnlocked) view.UI.phenologyUnlocked = {};
        view.UI.phenologyUnlocked[row.id] = true;
        view.UI.phenologyUnlocked[row.entry.name] = true;
        try {
          view.opts.api?.memo?.saveMemoNote?.(row.entry.name, row.entry.summary || row.entry.body || row.entry.content || '',
            { firstAt: '手动补录', region: regionHint(row.entry, view.geo), kind: 'entry', name: row.entry.name });
        } catch (error) { /* Session manual state remains usable. */ }
        requestRender(true);
      }
    });
  }

  function phenologyCodexArticleActions(row, view, pageState, requestRender) {
    if (!row) return {};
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
        revokeCodexManualEntries(view.UI, view.opts, 'phenology', row.id);
        clearPeek(view.UI, pageState);
      },
      onTitleMask: () => {
        if (view.UI.codexConfirmDialog) return;
        view.UI.phenologyPeekEntryId = row.id;
        pageState.peekEntryId = row.id;
        if (view.UI.phenologyPeekFields.has('__title__')) view.UI.phenologyPeekFields.delete('__title__');
        else view.UI.phenologyPeekFields.add('__title__');
      },
      onFragment: button => {
        if (view.UI.codexConfirmDialog) return;
        const key = button.getAttribute('data-aw-codex-fragment');
        if (!key) return;
        view.UI.phenologyPeekEntryId = row.id;
        pageState.peekEntryId = row.id;
        if (view.UI.phenologyPeekFields.has(key)) view.UI.phenologyPeekFields.delete(key);
        else view.UI.phenologyPeekFields.add(key);
      },
      onImagePeek: next => {
        view.UI.phenologyPeekImageId = next ? row.id : '';
        pageState.peekImageEntryId = view.UI.phenologyPeekImageId;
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
        bindDetailEditEntryAction(reader, liveCtx, { domain: 'phenology', entry: row.entry, entryId: row.id, onRender: render });
      }
    };
  }

  function phenologyCodexUnits(pageState, liveCtx) {
    const context = liveCtx || baseCtx;
    const requestRender = force => {
      if (typeof context.renderCodexModal === 'function') context.renderCodexModal(force);
      else if (typeof context.requestRender === 'function') context.requestRender(force);
    };
    return {
      resolveContext: (current, state) => {
        const UI = current.UI || {};
        ensureState(UI, state);
        const view = buildView(current, state, {});
        const row = view.filtered.find(item => item.id === state.selectedId || item.id === UI.phenologySelectedId) || view.filtered[0] || null;
        if (row) { state.selectedId = row.id; UI.phenologySelectedId = row.id; }
        view.selected = row;
        view.pageState = state;
        return { view, row };
      },
      units: {
        header: ({ view }) => ({
          title: '阿斯塔利亚 · 世界', subtitle: '现象图鉴', badges: [`已收录 ${view.encounteredCount}/${view.entries.length}`],
          headKey: `phenology|${view.browseAll}|${view.encounteredCount}|${view.entries.length}|${view.passCount}`,
          includeDevToggle: true, closeAriaLabel: '关闭现象图鉴', actionsWrapClass: 'aw-creature-fragment-controls',
          isLocked: () => Boolean(view.UI.codexConfirmDialog),
          browseToggle: { pressed: view.browseAll, dataAttribute: 'data-aw-pheno-cx="toggle-mask" data-aw-pheno-explore="1"',
            onToggle: () => { clearPeek(view.UI, pageState); view.UI.phenologyBrowseAll = !view.browseAll; pageState.browseAll = !view.browseAll; requestRender(true); } },
          actions: [{ label: '全部重置', title: '清除全部手动字段点亮与临时偷看；保留剧情遭遇收录', onClick: () => {
            if (!confirmCodexReset(view.UI, '重置现象图鉴的手动点亮与临时偷看？自然收录记录会保留。')) return;
            revokeCodexManualEntries(view.UI, view.opts, 'phenology');
            clearPeek(view.UI, pageState);
          } }]
        }),
        filters: ({ view }) => {
          const controls = [];
          const chip = (attrName, attrValue, label, active, apply) => ({ attrName, attrValue, label, active, ariaPressed: active,
            onClick: () => { if (!view.UI.codexConfirmDialog) apply(); } });
          controls.push(chip('data-aw-pheno-volume-filter', 'all', '全部', view.volume === 'all', () => { pageState.volume = 'all'; view.UI.phenologyVolumeFilter = 'all'; requestRender(true); }));
          view.volumes.forEach(volume => controls.push(chip('data-aw-pheno-volume-filter', volume, volume, view.volume === volume,
            () => { const next = view.volume === volume ? 'all' : volume; pageState.volume = next; view.UI.phenologyVolumeFilter = next; requestRender(true); })));
          controls.push({ type: 'raw', html: '<span class="aw-pheno-filter-sep" aria-hidden="true"></span>' });
          controls.push(chip('data-aw-pheno-valence-filter', 'all', '全性质', view.valence === 'all', () => { pageState.valence = 'all'; view.UI.phenologyValenceFilter = 'all'; requestRender(true); }));
          ['良性', '中性', '恶性'].forEach(value => controls.push(chip('data-aw-pheno-valence-filter', value, value, view.valence === value,
            () => { const next = view.valence === value ? 'all' : value; pageState.valence = next; view.UI.phenologyValenceFilter = next; requestRender(true); })));
          controls.push(chip('data-aw-pheno-here-filter', '1', '仅看当前地点', view.onlyHere,
            () => { pageState.onlyHere = !view.onlyHere; view.UI.phenologyOnlyHere = !view.onlyHere; requestRender(true); }));
          controls.push({ type: 'select', key: 'severity', label: '', attrName: 'data-aw-pheno-select', value: view.severity,
            options: [['all', '烈度: 全部'], ['trace', '烈度: 极轻度'], ['light', '烈度: 轻度'], ['moderate', '烈度: 中度'], ['severe', '烈度: 剧烈'], ['extreme', '烈度: 极端剧烈']] });
          controls.push({ type: 'select', key: 'trend', label: '', attrName: 'data-aw-pheno-select', value: view.trend,
            options: [['all', '趋势: 全部'], ['heat', '趋势: 炽暖'], ['cold', '趋势: 严寒'], ['drought', '趋势: 旱燥'], ['mana', '趋势: 魔力'], ['imbalance', '趋势: 失衡'], ['stable', '趋势: 平稳'], ['safety', '趋势: 含安全度门槛']] });
          controls.push({ type: 'raw', html: `<span class="aw-note-muted" data-aw-pheno-count="1">条目：${view.filtered.length}/${view.entries.length}</span>` });
          return { controls, searchPlaceholder: '搜现象、大区、子区或城名（如挽歌堡/铁炉堡）…',
            onSelectChange: (key, value) => { pageState[key] = value; view.UI[key === 'severity' ? 'phenologySeverityFilter' : 'phenologyTrendFilter'] = value; requestRender(true); } };
        },
        directory: ({ view }) => {
          const items = view.filtered.map((row, index) => directoryRow(row, index, pageState.selectedId));
          const byToken = new Map(items.map(item => [item.id, item.entryId]));
          return { items, listClass: 'aw-phenology-list', listAttrs: 'data-aw-phenology-list="1"', listDataAttr: 'data-aw-phenology-list',
            pickAttrName: 'data-aw-phenology-pick', emptyText: '当前筛选条件下暂无现象条目。',
            headerSlotHtml: `<div class="aw-creature-pool-summary aw-creature-pool-summary--${esc(view.UI.codexTheme || 'journal')}" data-aw-pheno-pool-summary="1" data-aw-codex-pool-summary="1">${esc(poolText(view))} · ${esc(phenologyCodexMonitorText(view.UI))}</div>`,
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
          const canReset = Boolean(view.UI.phenologyUnlocked && (view.UI.phenologyUnlocked[row.id] || view.UI.phenologyUnlocked[row.entry.name]) || view.UI.phenologyPeekFields.size);
          return { mode: policy.mode, muted: policy.muted, modeAttr: 'data-aw-pheno-policy-mode', muteAttr: 'data-aw-pheno-policy-mute',
            ariaLabel: row.revealed ? `现象词条权重控制：${row.entry.name}` : '未知现象词条权重控制',
            extraHtml: `<button type="button" class="aw-seg-btn" data-aw-pheno-fragment-reset="entry" data-aw-codex-fragment-reset="entry"${canReset ? '' : ' disabled'}>重置</button>`,
            onModeChange: mode => view.opts.api.pool.setItemMode('phenology', row.id, mode),
            onMuteToggle: () => view.opts.api.pool.toggleItemMuted('phenology', row.id) };
        },
        article: ({ view, row }) => {
          const spec = article(row, view);
          if (!row) return spec;
          const actions = phenologyCodexArticleActions(row, view, pageState, requestRender);
          return { ...spec, ...actions, entryCue: { payload: cuePayload(row, view), active: isCodexCueActive(view.opts, 'phenology', row.entry.entryId ?? row.entry.id ?? row.entry.w3Id ?? row.entry.name) } };
        }
      }
    };
  }

  // Compatibility entry point for direct page consumers. The registered page also exposes the
  // canonical declarative units above; registry hosts can dispatch those units without this shim.
  function renderPhenologyCodexPage(liveCtx, shell, pageState, extraOpts) {
    const context = liveCtx || baseCtx;
    const UI = context.UI || {};
    const opts = context.opts || {};
    ensureState(UI, pageState);
    const requestRender = force => {
      if (typeof context.renderCodexModal === 'function') context.renderCodexModal(force);
      else if (typeof context.requestRender === 'function') context.requestRender(force);
    };
    const view = buildView(context, pageState, extraOpts);
    view.sortMode = resolveCodexDomainSortMode(UI, 'phenology', pageState);
    const selected = phenologyCodexSelectRow(view, pageState);
    const declaration = phenologyCodexUnits(pageState, context);
    const derived = declaration.resolveContext(context, pageState);
    if (UI._phenologyLastSelectedId && UI._phenologyLastSelectedId !== (selected && selected.id)) clearPeek(UI, pageState);
    UI._phenologyLastSelectedId = selected ? selected.id : '';
    if (shell.headDiv) {
      const header = declaration.units.header(derived);
      updateWorkbenchShellHeader(shell, { ctx: context, domainId: 'phenology', headKey: header.headKey, force: true,
        sharedActions: true, includeDevToggle: true, titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">现象图鉴</span> <span class="aw-tag-pill" data-aw-pheno-progress="1">已收录 ${view.encounteredCount}/${view.entries.length}</span>${phenologyCodexHeaderMeta(UI)}</div>`,
        pageActionsHtml: '<button type="button" class="aw-chip" data-aw-pheno-fragment-reset="all" data-aw-codex-fragment-reset="all">全部重置</button>',
        browseToggle: header.browseToggle, closeAriaLabel: '关闭现象图鉴', actionsWrapClass: 'aw-creature-fragment-controls',
        isLocked: header.isLocked, onRender: requestRender });
      const reset = shell.headDiv.querySelector('[data-aw-pheno-fragment-reset="all"]');
      if (reset) reset.onclick = event => {
        event?.stopPropagation?.();
        if (UI.codexConfirmDialog || !confirmCodexReset(UI, '重置现象图鉴的手动点亮与临时偷看？自然收录记录会保留。')) return;
        revokeCodexManualEntries(UI, opts, 'phenology'); clearPeek(UI, pageState); requestRender(true);
      };
    }
    if (renderStudioSubviewIfActive(shell, context, extraOpts)) return;
    const filterSpec = declaration.units.filters(derived);
    const filterControls = [];
    filterSpec.controls.forEach(control => {
      if (control.type === 'raw') { filterControls.push(control); return; }
      if (control.type === 'select') { filterControls.push(control); return; }
      filterControls.push({ ...control, onClick: control.onClick });
    });
    updateWorkbenchFilterBar(shell, { visible: true, force: true, searchPlaceholder: filterSpec.searchPlaceholder, searchValue: pageState.search || '',
      controls: filterControls, sort: { domainId: 'phenology', value: view.sortMode || 'prob_desc', onChange: next => {
        setCodexDomainSortMode(UI, 'phenology', next, pageState);
        if (typeof context.savePrefs === 'function') context.savePrefs();
        requestRender(true);
      } },
      handlers: { selectAttr: 'data-aw-pheno-select', isLocked: () => Boolean(UI.codexConfirmDialog), onSelectChange: filterSpec.onSelectChange } });
    const rows = sortCodexDirectoryEntries(view.filtered, { mode: view.sortMode || 'prob_desc', extractMeta: (row, index) => row.sortMeta });
    const items = rows.map((row, index) => directoryRow(row, index, pageState.selectedId));
    const tokenMap = new Map(items.map(item => [item.id, item.entryId]));
    const theme = esc(UI.codexTheme || 'journal');
    const poolBanner = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-pheno-pool-summary="1" data-aw-codex-pool-summary="1">${esc(poolText(view))} · ${esc(phenologyCodexMonitorText(UI))}</div>`;
    const buildArticle = row => {
      const spec = declaration.units.article({ view: derived.view, row });
      const policy = row ? declaration.units.poolPolicy(derived) : null;
      spec.editBtnHtml = row ? renderEditEntryBtnHtml(context, { domain: 'phenology', entryId: row.id, entry: row.entry }) : '';
      spec.policyBarHtml = policy ? renderSegmentedPolicyHtml(policy) : '';
      spec.maskActionsHtml = spec.masked
        ? renderEntryMaskDualActionsHtml({ pureChassis: readPureChassisGuard(opts), peekActive: Boolean(row && row.peeked) }) : '';
      spec.peekBannerHtml = row && row.peeked ? renderEntryPeekBannerHtml({ pureChassis: readPureChassisGuard(opts) }) : '';
      const emptyHtml = `${gaugeHtml(derived.view, row)}<div class="aw-note-muted" style="margin-top:8px">当前筛选条件下暂无匹配的现象词条。</div>`;
      return { spec, policy, html: phenologyCodexRenderDirectArticle(spec, view, row, requestRender) || emptyHtml };
    };
    const bindReader = (readerEl, row, built) => {
      if (!row) return;
      bindCodexDetailActions(readerEl, { UI, opts, domain: 'phenology', domainTitle: '现象图鉴', pageState,
        entryId: row.id, entry: row.entry, name: row.entry.name, title: row.entry.name, maskedTitle: built.spec.maskedTitle,
        cuePayload: built.spec.cuePayload, masked: built.spec.masked, content: built.spec.content, fragments: built.spec.fragments,
        onRender: requestRender, ...phenologyCodexArticleActions(row, derived.view, pageState, requestRender),
        crossLinks: false, illustrationSpec: built.spec.illustrationSpec,
        extraBindings: reader => {
          bindDetailEditEntryAction(reader, context, { domain: 'phenology', entryId: row.id, entry: row.entry, onRender: requestRender });
          built.spec.bindActions(reader, built.spec, pageState, context, requestRender);
          if (built.policy) bindSegmentedPolicyEvents(reader, { modeAttr: built.policy.modeAttr, muteAttr: built.policy.muteAttr,
            isLocked: () => Boolean(UI.codexConfirmDialog),
            onModeChange: mode => Promise.resolve(built.policy.onModeChange(mode)).then(() => requestRender(true)),
            onMuteToggle: () => Promise.resolve(built.policy.onMuteToggle()).then(() => requestRender(true)) });
        } });
    };
    const dirConfig = { items, headerSlotHtml: poolBanner, listClass: 'aw-phenology-list', listAttrs: 'data-aw-phenology-list="1"',
      pickAttrName: 'data-aw-phenology-pick', emptyText: '当前筛选条件下暂无现象条目。', isLocked: () => Boolean(UI.codexConfirmDialog),
      onSelect: token => {
        const id = tokenMap.get(token) || token || '';
        const next = view.filtered.find(row => row.id === id) || null;
        if (!next) return;
        const switched = id !== UI.phenologySelectedId;
        const hadPhenoPeek = Boolean(
          UI.phenologyPeekEntryId ||
          UI.phenologyPeekImageId ||
          (UI.phenologyPeekFields && UI.phenologyPeekFields.size > 0) ||
          pageState.peekEntryId ||
          pageState.peekImageEntryId ||
          (pageState.peekFields && pageState.peekFields.size > 0) ||
          view.filtered.some(r => r && (r.peeked || r.titlePeeked || r.imagePeeked))
        );
        if (switched) {
          clearPeek(UI, pageState);
          view.filtered.forEach(r => {
            if (!r) return;
            r.peeked = false;
            r.titlePeeked = false;
            r.imagePeeked = false;
            r.revealed = Boolean(r.unlocked || view.browseAll);
          });
        }
        UI.phenologySelectedId = id; pageState.selectedId = id; UI._phenologyLastSelectedId = id;
        view.selected = next; derived.view.selected = next;
        if (switched && hadPhenoPeek) {
          requestRender(true);
          return;
        }
        const renderSelected = () => {
          const built = buildArticle(next);
          const mounted = updateCodexReaderSelection(shell, dirConfig, token || next.id, built.html);
          bindReader(mounted.readerEl, next, built);
        };
        if (extraOpts && extraOpts.codexCache) awLoreWithCodexCache(extraOpts.codexCache, renderSelected);
        else renderSelected();
      } };
    const initialArticle = buildArticle(selected);
    const initialToken = (selected && ((items.find(it => it.entryId === selected.id) || {}).id || selected.id)) || '';
    const { readerEl } = mountWorkbenchSplitPanes(shell, context, { entryKey: initialToken,
      listSelector: '.aw-phenology-list', readerSelector: '.aw-phenology-reader', readerClass: 'aw-phenology-reader',
      listDataAttr: 'data-aw-phenology-list', keepListScroll: true, readerHtml: initialArticle.html, dirCfg: dirConfig });
    bindReader(readerEl, selected, initialArticle);
  }

  const page = {
    id: 'phenology', label: '现象', tabLabel: '现象', title: '现象图鉴', order: 30, splitRatio: [0.95, 1.35],
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      return Boolean(opts.api?.domains?.getEvaluatedState || typeof opts.getCreatureState === 'function' || typeof opts.getPhenology === 'function');
    },
    initialState: () => ({ search: '', selectedId: '', volume: 'all', valence: 'all', onlyHere: false, severity: 'all', trend: 'all', gaugesExpanded: false, peekEntryId: '', peekImageEntryId: '' }),
    onOpenTerm(termName, pageState, liveCtx) {
      const UI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const name = String(termName || '');
      if (UI) UI.phenologySelectedId = name;
      if (pageState) pageState.selectedId = name;
    },
    render: renderPhenologyCodexPage,
    applySelection(derived, pageState, liveCtx, selectedId) {
      const view = derived && derived.view;
      const id = String(selectedId || '');
      const row = view && Array.isArray(view.filtered) ? view.filtered.find(item => String(item.id) === id) : null;
      const UI = (liveCtx && liveCtx.UI) || baseCtx.UI || {};
      if (!row) return;
      if (UI._phenologyLastSelectedId && UI._phenologyLastSelectedId !== id) clearPeek(UI, pageState);
      view.selected = row;
      UI.phenologySelectedId = id;
      UI._phenologyLastSelectedId = id;
      pageState.selectedId = id;
    }
  };
  page.units = {};
  // The registry captures this object before resolving context; mutate it in place so every
  // unit closes over the active page state and live host rather than the registration snapshot.
  page.resolveContext = (liveCtx, state) => {
    const declaration = phenologyCodexUnits(state, liveCtx);
    Object.assign(page.units, declaration.units);
    return declaration.resolveContext(liveCtx, state);
  };
  return page;
}

function phenologyCodexRenderDirectArticle(spec, view, row, requestRender) {
  if (!row) return '';
  return renderCodexDetailCard({ titleHtml: spec.titleHtml, tagPillsHtml: spec.tagPillsHtml, editBtnHtml: spec.editBtnHtml, maskActionsHtml: spec.maskActionsHtml,
    cueBtnHtml: `<button type="button" class="aw-chip${spec.entryCue.active ? ' aw-chip--on' : ''}" data-aw-codex-share-story="1">${spec.entryCue.active ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`,
    policyBarHtml: spec.policyBarHtml, peekBannerHtml: spec.peekBannerHtml, illustrationHtml: spec.illustrationHtml,
    summaryHtml: spec.summaryHtml, dossierHtml: spec.dossierHtml, hookSpec: spec.hookSpec,
    rootAttrs: spec.rootAttrs, rootClass: spec.rootClass });
}

module.exports = { DEFAULT_PHENO_VOLUMES, createPhenologyCodexPage };
