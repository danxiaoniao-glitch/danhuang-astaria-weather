const { esc } = require('../host/domUtils');
const { renderDirectoryTreeHtml, bindDirectoryTreeEvents } = require('../units/directoryTreeUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { formatLoreSections } = require('../units/loreArticleUnit');

function createPhenologyCodexPage(ctx) {
  const baseCtx = ctx || {};

  function renderPhenologyCodexPage(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const opts = c.opts || {};
    const result = (extraOpts && extraOpts.phenologyState)
      || (typeof opts.getPhenology === 'function' ? opts.getPhenology() : null)
      || {};

    const triggerRender = (force = true) => {
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
      else if (typeof c.requestRender === 'function') c.requestRender(force);
    };

    const gauges = result.slots || {};
    const entries = result.entries || [];
    const active = result.active || [];
    const slotIds = ['heat', 'cold', 'drought', 'mana', 'imbalance'];
    const labels = { heat: '炽暖', cold: '严寒', drought: '旱燥', mana: '魔力', imbalance: '失衡' };
    const selected = entries.find(entry => entry.id === UI.phenologySelectedId) || entries[0];
    if (selected && pageState) pageState.selectedId = selected.id;
    const activeIds = new Set(selected?.requirements?.map(requirement => requirement.slot) || []);

    if (shell.filtersDiv) shell.filtersDiv.style.display = 'none';
    if (shell.headDiv) {
      shell.headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">物候原型</span> <span class="aw-tag-pill">${active.length ? `已激活 ${active.length}` : '压力监测'}</span></div><button type="button" class="aw-close-btn" data-aw-cx="close">×</button>`;
      const closeBtn = shell.headDiv.querySelector('[data-aw-cx="close"]');
      if (closeBtn) {
        closeBtn.onclick = ev => {
          ev.stopPropagation();
          UI.codexOpen = false;
          if (typeof c.renderToolbar === 'function') c.renderToolbar();
          triggerRender(false);
        };
      }
    }

    const dirItems = entries.map(entry => {
      const progress = Math.round(Math.min(1, ...(entry.requirements || []).map(requirement => requirement.ratio)) * 100);
      return {
        id: entry.id,
        pickAttrName: 'data-aw-phenology-pick',
        pickAttrValue: entry.id,
        active: entry === selected,
        title: entry.name,
        subtitle: `[${entry.category}]`,
        badgeHtml: `<span class="aw-tag-pill">${entry.active ? '已激活' : `蓄压 ${progress}%`}</span>`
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

    const theme = esc(UI.codexTheme || 'journal');
    const gaugesPanelHtml = renderNDimViewHtml({
      renderer: 'vertical-gauges',
      theme: UI.codexTheme || 'journal',
      panelAttrs: 'data-aw-phenology-panel="1"',
      title: '◎ 物候蓄压监测台',
      dimensions: gaugeDims,
      cue: result.projection?.cue || ''
    });

    const requirements = (selected?.requirements || []).map(requirement => {
      const threshold = requirement.min != null ? `≥${requirement.min}%` : `≤${requirement.max}%`;
      return `<div>${esc(labels[requirement.slot])} ${esc(threshold)} · ${requirement.met ? '已达成' : '未达成'}</div>`;
    }).join('');

    let detailHtml = '';
    if (selected) {
      const loreHtml = selected.content
        ? formatLoreSections(selected.content, selected.name, selected.summary, UI.codexTheme)
        : `<div class="aw-lore-quote"><div class="aw-lore-lbl">感官表现</div><div>${esc(selected.summary)}</div></div>`;
      detailHtml = `<section class="aw-lore-sec aw-phenology-detail" data-aw-phenology-detail="1">
        <div class="aw-card-title">${esc(selected.name)}</div>
        <div class="aw-chip-row"><span class="aw-tag-pill">${esc(selected.category)}</span></div>
        <div class="aw-note-muted">原型占位，待接入实际 [物候] 世界书条目。</div>
        <div class="aw-lore-meta"><div class="aw-lore-lbl">蓄压达成条件</div>${requirements}</div>
        ${loreHtml}
      </section>`;
    }

    const dirCfg = {
      items: dirItems,
      listClass: 'aw-phenology-list',
      listAttrs: 'data-aw-phenology-list="1"',
      pickAttrName: 'data-aw-phenology-pick',
      emptyText: '暂无物候监测条目。',
      onSelect: id => {
        UI.phenologySelectedId = id || '';
        triggerRender(true);
      }
    };
    shell.bodyDiv.setAttribute('class', 'aw-codex-body');
    shell.bodyDiv.innerHTML = `<div class="aw-phenology-layout aw-phenology-layout--${theme}">${renderDirectoryTreeHtml(dirCfg)}<div class="aw-codex-reader aw-phenology-reader aw-codex-reader--${theme}">${gaugesPanelHtml}${detailHtml}</div></div>`;
    bindDirectoryTreeEvents(shell.bodyDiv.querySelector('.aw-phenology-list') || shell.bodyDiv, dirCfg);
  }

  return {
    id: 'phenology',
    label: '物候 (Demo)',
    title: '物候原型',
    order: 30,
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      return typeof opts.getCreatureState === 'function' || typeof opts.getPhenology === 'function';
    },
    initialState: () => ({ search: '', selectedId: '' }),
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
