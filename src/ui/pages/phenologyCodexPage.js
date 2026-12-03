const { esc } = require('../host/domUtils');
const { mountWorkbenchSplitPanes } = require('../units/directoryTreeUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSegmentedPolicyHtml, bindSegmentedPolicyEvents, updateWorkbenchFilterBar } = require('../units/filterToolbarUnit');
const { formatLoreSections } = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');

const CANONICAL_PHENO_VOLUMES = ['天地异变', '万物生灵', '人间烟火'];

function createPhenologyCodexPage(ctx) {
  const baseCtx = ctx || {};
  const VALENCE_LABELS = { good: '良性', neutral: '中性', bad: '恶性', '好': '良性', '中': '中性', '坏': '恶性' };
  const STAGE_LABELS = {
    low: '低[45..64]',
    mid: '中[65..87]',
    high: '高[>=88]',
    stable: '平稳[低位]',
    trough: '低谷[0..35)',
    low_calm: '低平[0..45)',
    receding_low: '消退[0..55)',
    unguarded: '未盛[0..65)',
    gentle: '温和[25..65)',
    secondary: '副势[>=45]',
    gradual: '渐浓[45..88)',
    severe_high: '爆发[>=82]',
    extreme_high: '爆发[>=98]',
    custom: '精确区间'
  };
  const SEVERITY_LABELS = {
    trace: '极轻度',
    light: '轻度',
    moderate: '中度',
    severe: '剧烈',
    extreme: '极端剧烈'
  };
  const GATE_MODE_LABELS = {
    sanctuary: '结界',
    city: '聚落',
    wild: '荒野'
  };
  const EFFECT_AXIS_LABELS = {
    'axis.safety': '安全度',
    'slot.heat': '炽暖',
    'slot.cold': '严寒',
    'slot.drought': '旱燥',
    'slot.mana': '魔力',
    'slot.imbalance': '生态失衡'
  };

  function resolveSnapshotAndView(UI, opts, result) {
    const snap = UI.snapshot
      || (opts.api?.environment?.getCurrentSnapshot ? opts.api.environment.getCurrentSnapshot() : null)
      || (typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null)
      || (result && result.snapshot)
      || null;
    const view = (snap && snap.environment)
      || (result && result.environment)
      || (result && result.site && result.site.view)
      || null;
    return { snap, view };
  }

  function formatSafetyMonitorPillHtml(view, snap) {
    const rawS = view && view.axes ? view.axes.safety : undefined;
    const rawE = view && view.ecology ? view.ecology.safetyEquilibrium : undefined;
    const rawMode = (view && view.ecology && view.ecology.gateMode) || '';
    const hasS = rawS != null && rawS !== '' && Number.isFinite(Number(rawS));
    const hasE = rawE != null && rawE !== '' && Number.isFinite(Number(rawE));
    const modeLabel = GATE_MODE_LABELS[rawMode] || '';

    const parts = [];
    parts.push(`🛡 动态安全度 ${hasS ? Math.round(Number(rawS)) : '—'}`);
    if (hasE) parts.push(`基线 ${Math.round(Number(rawE))}`);
    if (modeLabel) parts.push(modeLabel);
    const provisional = Boolean((snap && snap.timeProvisional === true) || (view && view.timeProvisional === true));
    const provisionalHtml = provisional
      ? ' <span class="aw-tag-pill" data-aw-pheno-time-provisional="1" title="开局参考时间（待正文或变量锚定后转为确定时间）">⏳ 参考时间</span>'
      : '';
    return `<span class="aw-tag-pill" data-aw-pheno-safety-monitor="1">${esc(parts.join(' · '))}</span>${provisionalHtml}`;
  }

  function resolveEntrySafetyBounds(entry) {
    if (!entry) return null;
    const sg = entry.safetyGate;
    const r = entry.rule || {};
    const exp = entry.explicitRule || {};
    const rawMin = (sg && sg.min != null) ? sg.min : (r.safetyMin != null ? r.safetyMin : (exp.safetyMin != null ? exp.safetyMin : null));
    const rawMax = (sg && sg.max != null) ? sg.max : (r.safetyMax != null ? r.safetyMax : (exp.safetyMax != null ? exp.safetyMax : null));
    const hasMin = rawMin != null && rawMin !== '' && Number.isFinite(Number(rawMin));
    const hasMax = rawMax != null && rawMax !== '' && Number.isFinite(Number(rawMax));
    if (!hasMin && !hasMax) return null;
    const min = hasMin ? Number(rawMin) : null;
    const max = hasMax ? Number(rawMax) : null;
    const label = (hasMin && hasMax)
      ? `安全度 ${min}–${max}`
      : (hasMin ? `安全度 ≥ ${min}` : `安全度 ≤ ${max}`);
    const met = sg && typeof sg.met === 'boolean' ? sg.met : null;
    const curVal = (sg && sg.value != null && Number.isFinite(Number(sg.value))) ? Math.round(Number(sg.value)) : null;
    return { min, max, label, met, curVal };
  }

  function formatCrossTickEffectList(effects) {
    if (!Array.isArray(effects) || !effects.length) return [];
    return effects
      .map(ef => {
        if (!ef || !ef.axis || !Number.isFinite(Number(ef.offset))) return '';
        const axisName = EFFECT_AXIS_LABELS[ef.axis] || String(ef.axis).replace(/^(?:axis|slot)\./, '');
        const off = Number(ef.offset);
        const sign = off > 0 ? `+${off}` : String(off);
        const dur = Number.isFinite(Number(ef.duration)) && Number(ef.duration) > 0 ? ` (${Number(ef.duration)}时段)` : '';
        return `${axisName} ${sign}${dur}`;
      })
      .filter(Boolean);
  }

  function resolveEntryVolume(entry) {
    if (!entry) return '';
    return String(entry.volume || (entry.rule && entry.rule.volume) || '').trim();
  }

  function resolveEntryCooldown(entry, result) {
    if (!entry) return 0;
    if (Number.isFinite(Number(entry.cooldownRemainingSlots)) && Number(entry.cooldownRemainingSlots) > 0) {
      return Number(entry.cooldownRemainingSlots);
    }
    const map = result && result.cooldownRemainingSlots;
    if (map && typeof map === 'object') {
      const v = map[entry.id] ?? map[entry.name];
      if (Number.isFinite(Number(v)) && Number(v) > 0) return Number(v);
    }
    return 0;
  }

  function renderPhenologyCodexPage(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const opts = c.opts || {};
    const result = (extraOpts && extraOpts.phenologyState)
      || (opts.api?.domains?.getEvaluatedState ? opts.api.domains.getEvaluatedState('phenology') : null)
      || (typeof opts.getPhenology === 'function' ? opts.getPhenology() : null)
      || {};

    const triggerRender = (force = true) => {
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
      else if (typeof c.requestRender === 'function') c.requestRender(force);
    };

    const gauges = result.slots || {};
    const allEntries = Array.isArray(result.entries) ? result.entries : [];
    const active = Array.isArray(result.active) ? result.active : [];
    const pickedEntry = result.picked || null;
    const slotIds = ['heat', 'cold', 'drought', 'mana', 'imbalance'];
    const labels = { heat: '炽暖', cold: '严寒', drought: '旱燥', mana: '魔力', imbalance: '失衡' };

    const hasAnyVolume = allEntries.some(e => Boolean(resolveEntryVolume(e)));
    const volumeSet = new Set(hasAnyVolume ? CANONICAL_PHENO_VOLUMES : []);
    allEntries.forEach(e => {
      const v = resolveEntryVolume(e);
      if (v) volumeSet.add(v);
    });
    const volumeOptions = Array.from(volumeSet);
    const activeVolume = (pageState && pageState.volume) || UI.phenologyVolumeFilter || 'all';

    const searchQuery = String((pageState && pageState.search) || '').trim().toLowerCase();
    const entries = allEntries.filter(entry => {
      if (hasAnyVolume && activeVolume && activeVolume !== 'all') {
        if (resolveEntryVolume(entry) !== activeVolume) return false;
      }
      if (!searchQuery) return true;
      const slotNames = (entry.rule?.slotGates || entry.requirements || [])
        .map(g => labels[g.slot] || g.slot || '')
        .join(' ');
      const haystack = [
        entry.name,
        entry.category,
        entry.categoryLabel,
        resolveEntryVolume(entry),
        entry.summary,
        entry.body || entry.content || '',
        slotNames,
        (entry.rule?.regions || []).join(' '),
        (entry.worldTags || []).join(' ')
      ].join(' ').toLowerCase();
      return haystack.includes(searchQuery);
    });

    const selected = entries.find(entry => entry.id === UI.phenologySelectedId || entry.name === UI.phenologySelectedId) || entries[0];
    if (selected && pageState) pageState.selectedId = selected.id;
    const activeIds = new Set(selected?.requirements?.map(requirement => requirement.slot) || []);

    const { snap, view } = resolveSnapshotAndView(UI, opts, result);
    const safetyMonitorHtml = formatSafetyMonitorPillHtml(view, snap);

    if (shell.headDiv) {
      updateWorkbenchShellHeader(shell, {
        ctx: c,
        domainId: 'phenology',
        sharedActions: true,
        titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">现象</span> <span class="aw-tag-pill">${active.length ? `当前激活现象 ${active.length}` : '现象蓄压五槽'}</span> ${safetyMonitorHtml}</div>`,
        onRender: triggerRender
      });
    }

    if (renderStudioSubviewIfActive(shell, c, extraOpts)) {
      return;
    }

    const filterControls = [];
    if (hasAnyVolume && volumeOptions.length > 0) {
      ['all', ...volumeOptions].forEach(vol => {
        filterControls.push({
          id: `vol-${vol}`,
          label: vol === 'all' ? '全部' : vol,
          active: activeVolume === vol,
          ariaPressed: activeVolume === vol,
          attrName: 'data-aw-pheno-volume-filter',
          attrValue: vol,
          onClick: () => {
            const nextV = (vol === 'all' || activeVolume === vol) ? 'all' : vol;
            if (pageState) pageState.volume = nextV;
            UI.phenologyVolumeFilter = nextV;
            triggerRender(true);
          }
        });
      });
    }
    filterControls.push({ type: 'raw', html: `<span class="aw-note-muted">全部现象条目：${entries.length}/${allEntries.length}</span>` });

    updateWorkbenchFilterBar(shell, {
      visible: true,
      filterKey: `${activeVolume}|${entries.length}|${allEntries.length}|${hasAnyVolume}`,
      searchPlaceholder: '搜索现象、地域、五槽或标签...',
      searchValue: (pageState && pageState.search) || '',
      controls: filterControls
    });

    const dirItems = entries.map(entry => {
      const reqs = Array.isArray(entry.requirements) && entry.requirements.length ? entry.requirements : [];
      const progress = reqs.length
        ? Math.round(Math.min(1, ...reqs.map(requirement => Number(requirement.ratio) || 0)) * 100)
        : 0;
      const catLabel = entry.category || entry.categoryLabel || VALENCE_LABELS[entry.rule?.valence] || '现象';
      const isPicked = Boolean(pickedEntry && (pickedEntry.id === entry.id || pickedEntry.name === entry.name));
      const cdSlots = resolveEntryCooldown(entry, result);
      let badgeText;
      let badgeState;
      if (isPicked) {
        badgeText = '本轮命中';
        badgeState = 'picked';
      } else if (cdSlots > 0) {
        badgeText = '冷却中';
        badgeState = 'cooldown';
      } else if (entry.active) {
        badgeText = '达标待抽';
        badgeState = 'active';
      } else {
        badgeText = `蓄压 ${progress}%`;
        badgeState = 'charging';
      }
      return {
        id: entry.id,
        pickAttrName: 'data-aw-phenology-pick',
        pickAttrValue: entry.id,
        active: entry === selected,
        title: entry.name,
        subtitle: `[${catLabel}]`,
        badgeHtml: `<span class="aw-tag-pill" data-aw-pheno-badge="${badgeState}">${esc(badgeText)}</span>`
      };
    });

    const gaugeDims = slotIds.map(id => {
      const slot = gauges[id] || {};
      const value = Number(slot.value || 0);
      const requirement = selected?.requirements?.find(bound => bound.slot === id);
      const threshold = requirement?.min ?? requirement?.max ?? slot.threshold ?? 75;
      return {
        id,
        label: labels[id],
        value,
        threshold,
        focused: activeIds.has(id),
        trend: slot.trend || 'steady'
      };
    });

    const gaugesPanelHtml = renderNDimViewHtml({
      renderer: 'vertical-gauges',
      theme: UI.codexTheme || 'journal',
      panelAttrs: 'data-aw-phenology-panel="1"',
      title: '◎ 五槽蓄压与现象投射',
      dimensions: gaugeDims,
      cue: result.projection?.cue || ''
    });

    const requirementsParts = (selected?.requirements || []).map(requirement => {
      const hasMin = requirement.min != null;
      const hasMax = requirement.max != null && Number.isFinite(requirement.max);
      const threshold = hasMin && hasMax
        ? `${requirement.min}%..${requirement.max}%`
        : (hasMin ? `≥${requirement.min}%` : `≤${requirement.max}%`);
      return `<div>${esc(labels[requirement.slot] || requirement.slot)} ${esc(threshold)} · ${requirement.met ? '已达成' : '未达成'}</div>`;
    });
    const selectedSafetyBounds = resolveEntrySafetyBounds(selected);
    if (selectedSafetyBounds) {
      const statusSuffix = selectedSafetyBounds.met === true
        ? ' · 已达成'
        : (selectedSafetyBounds.met === false ? ' · 未达成' : '');
      const curSuffix = selectedSafetyBounds.curVal != null ? `（当前 ${selectedSafetyBounds.curVal}）` : '';
      requirementsParts.push(`<div data-aw-pheno-req-safety="1">🛡 ${esc(selectedSafetyBounds.label)}${esc(curSuffix)}${esc(statusSuffix)}</div>`);
    }
    const requirements = requirementsParts.join('');

    let detailHtml = '';
    const hasPoolApi = Boolean(opts.api?.pool?.setItemMode);
    const selectedItemKey = selected ? (selected.id || selected.name) : '';
    if (selected) {
      const isWorldbookEntry = Boolean(selected.rule || selected.body || selected.baseWeight != null);
      const pills = [];
      const selectedVol = resolveEntryVolume(selected);
      if (selectedVol) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-volume="1">📜 ${esc(selectedVol)}</span>`);
      }
      const valenceText = selected.category || selected.categoryLabel || VALENCE_LABELS[selected.rule?.valence] || '';
      if (valenceText) pills.push(`<span class="aw-tag-pill">性质：${esc(valenceText)}</span>`);
      if (Array.isArray(selected.rule?.slotGates) && selected.rule.slotGates.length) {
        const timingText = selected.rule.slotGates
          .map(g => `${labels[g.slot] || g.slot}·${STAGE_LABELS[g.stage] || g.stage || ''}`)
          .join(' / ');
        pills.push(`<span class="aw-tag-pill">显现时机：${esc(timingText)}</span>`);
      }
      if (selected.rule?.severity) {
        pills.push(`<span class="aw-tag-pill">烈度：${esc(SEVERITY_LABELS[selected.rule.severity] || selected.rule.severity)}</span>`);
      }
      if (selectedSafetyBounds) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-safety-gate="1">🛡 ${esc(selectedSafetyBounds.label)}</span>`);
      }
      const effectLabels = formatCrossTickEffectList(selected.crossTickEffects || (selected.rule && selected.rule.crossTickEffects));
      if (effectLabels.length > 0) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-aftermath-effects="1">余波：${esc(effectLabels.join(' / '))}</span>`);
      }
      if (selected.baseWeight != null && Number.isFinite(Number(selected.baseWeight))) {
        pills.push(`<span class="aw-tag-pill">基础权重：${esc(String(selected.baseWeight))}</span>`);
      }
      const selectedCooldown = resolveEntryCooldown(selected, result);
      if (selectedCooldown > 0) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-cooldown="1">⏳ 冷却余韵 · 剩 ${esc(String(selectedCooldown))} 时段</span>`);
      }

      let policyHtml = '';
      if (hasPoolApi && selectedItemKey) {
        const pol = opts.api.pool.getItemPolicy
          ? opts.api.pool.getItemPolicy('phenology', selectedItemKey)
          : { mode: 'normal', muted: false };
        policyHtml = renderSegmentedPolicyHtml({
          mode: pol.mode,
          muted: pol.muted,
          modeAttr: 'data-aw-pheno-policy-mode',
          muteAttr: 'data-aw-pheno-policy-mute',
          ariaLabel: `现象词条权重控制：${selected.name}`
        });
      }

      const rawText = selected.body || selected.content || '';
      const loreHtml = rawText
        ? formatLoreSections(rawText, selected.name, selected.summary, UI.codexTheme, selected)
        : `<div class="aw-lore-quote"><div class="aw-lore-lbl">景象</div><div>${esc(selected.summary || '暂无景象描述。')}</div></div>`;

      const sourceNote = isWorldbookEntry
        ? ''
        : '<div class="aw-note-muted">当前为内置现象条目，挂载 [现象] 世界书后将自动切换为世界书词条池。</div>';
      const editBtnHtml = renderEditEntryBtnHtml(c, {
        domain: 'phenology',
        entryId: selected.id || selected.name
      });

      detailHtml = `<section class="aw-lore-sec aw-phenology-detail" data-aw-phenology-detail="1">
        <div class="aw-card-head" style="margin-bottom:6px;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
          <div class="aw-card-title">${esc(selected.name)}</div>
          <div style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">${editBtnHtml}${policyHtml}</div>
        </div>
        <div class="aw-chip-row">${pills.join('')}</div>
        ${sourceNote}
        <div class="aw-lore-meta"><div class="aw-lore-lbl">现象规则与触发门槛</div>${requirements || '<div class="aw-note-muted">无固定五槽门槛</div>'}</div>
        ${loreHtml}
      </section>`;
    }

    const bindDetailPolicy = readerEl => {
      if (!readerEl) return;
      if (selected) {
        bindDetailEditEntryAction(readerEl, c, {
          domain: 'phenology',
          entry: selected,
          entryId: selected.id || selected.name,
          onRender: triggerRender
        });
      }
      if (!hasPoolApi || !selectedItemKey) return;
      bindSegmentedPolicyEvents(readerEl, {
        modeAttr: 'data-aw-pheno-policy-mode',
        muteAttr: 'data-aw-pheno-policy-mute',
        onModeChange: mode => {
          Promise.resolve(opts.api.pool.setItemMode('phenology', selectedItemKey, mode)).then(() => triggerRender(true));
        },
        onMuteToggle: () => {
          if (typeof opts.api.pool.toggleItemMuted === 'function') {
            Promise.resolve(opts.api.pool.toggleItemMuted('phenology', selectedItemKey)).then(() => triggerRender(true));
          }
        }
      });
    };

    const { readerEl } = mountWorkbenchSplitPanes(shell, c, {
      listSelector: '.aw-phenology-list',
      readerSelector: '.aw-phenology-reader',
      readerClass: 'aw-phenology-reader',
      listDataAttr: 'data-aw-phenology-list',
      keepListScroll: true,
      readerHtml: `${gaugesPanelHtml}${detailHtml}`,
      dirCfg: {
        items: dirItems,
        listClass: 'aw-phenology-list',
        listAttrs: 'data-aw-phenology-list="1"',
        pickAttrName: 'data-aw-phenology-pick',
        emptyText: '暂无现象监测条目。',
        onSelect: id => {
          UI.phenologySelectedId = id || '';
          triggerRender(true);
        }
      }
    });
    bindDetailPolicy(readerEl);
  }

  return {
    id: 'phenology',
    label: '🌾 现象',
    tabLabel: '🌾 现象',
    title: '现象监测',
    order: 30,
    splitRatio: [0.95, 1.35],
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      return Boolean(opts.api?.domains?.getEvaluatedState || typeof opts.getCreatureState === 'function' || typeof opts.getPhenology === 'function');
    },
    initialState: () => ({ search: '', selectedId: '', volume: 'all' }),
    onOpenTerm(termName, pageState, liveCtx) {
      const targetUI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const name = String(termName || '');
      if (targetUI) targetUI.phenologySelectedId = name;
      if (pageState) pageState.selectedId = name;
    },
    render: renderPhenologyCodexPage
  };
}

module.exports = {
  createPhenologyCodexPage
};
