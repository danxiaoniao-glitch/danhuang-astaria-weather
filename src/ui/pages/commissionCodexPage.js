const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');
const { renderCommissionLimit, bindCommissionLimit } = require('../units/masterFrequencyUnit');

const COMMISSION_PAGE_ICONS = Object.freeze({
  forging: 'hammer_pick', alchemy: 'material_crystal', cooking: 'stk_campfire', tailoring: 'stk_ribbon', occult: 'occult_sigil'
});
const COMMISSION_PAGE_GROUPS = [['available', '待接取'], ['accepted', '已接取'], ['abandoned', '已放弃 / 忽略']];

function commissionPageContext({ opts }, state) {
  const board = opts.api.commission.getState();
  const query = state.search.trim().toLowerCase();
  const items = [...board.availableItems, ...board.acceptedItems, ...(board.abandonedItems || []).slice().reverse()];
  const rows = items.filter(item => !query || [item.title, item.publisher, item.tradeLabel, ...item.materials]
    .some(value => String(value || '').toLowerCase().includes(query)));
  const selected = rows.find(item => item.id === state.selectedId) || rows[0];
  state.selectedId = selected?.id || '';
  const empty = items.length ? '没有匹配的委托。' : board.standby ? '进入世界并同步时间、地点后再来查看。'
    : board.pendingRefresh ? '已预约刷新，等待下一轮正文。' : '暂无委托，可预约下轮刷新。';
  return { board, rows, selected, empty };
}

function commissionPageDirectory({ rows, empty }) {
  const groups = COMMISSION_PAGE_GROUPS.map(([id, label]) => ({
    id, label,
    items: rows.filter(item => item.status === id).map(item => ({
      id: item.id, title: item.title, subtitle: [item.tradeLabel, item.publisher].filter(Boolean).join(' · '),
      iconHtml: renderUiIcon(COMMISSION_PAGE_ICONS[item.trade] || 'stk_scroll', 16)
    }))
  })).filter(group => group.items.length);
  return { groups, mode: 'grouped-tree', skipAutoSort: true, emptyText: empty, pickAttrName: 'data-aw-comm-pick' };
}

function commissionPageMaterials(item, api) {
  const specs = item.materialSpecs?.length ? item.materialSpecs : item.materials.map(name => ({ name }));
  if (!specs.length) return '';
  // 每次只读当前委托的一份索引；不从未公开的档案字段推导定义。
  const rows = api.codex?.getDisclosureIndex?.()?.rows || [];
  return specs.map(({ name, qty }) => {
    const row = rows.find(r => (r.kind === 'plant' || r.kind === 'material') && (r.name === name || r.entry?.aliases?.includes(name)));
    const definition = (row?.commissionPublic && row.commissionDefinition) || (row?.unlocked && row.brief);
    const jump = definition && !String(row.entryId).startsWith('commission_drop:') && api.pool?.isDomainEnabled?.(row.kind) !== false;
    const link = jump ? `<button type="button" class="aw-chip" data-aw-comm-jump="${esc(row.name)}" data-kind="${row.kind}">查阅图鉴</button>` : '';
    return `<details class="aw-lore-sec" data-aw-comm-mat><summary>${renderUiIcon(row?.kind === 'plant' ? 'plant_sprout' : 'material_crystal', 13)} ${esc(name)}${qty ? ` × ${esc(qty)}` : ''}</summary>`
      + `<div class="aw-lore-para">${esc(definition || '???')}</div>${link}</details>`;
  }).join('');
}

function commissionPageArticle({ selected: item, empty }, state, ctx) {
  const base = { hideEditBtn: true, cueBtnHtml: '', skipDefaultDetailBindings: true };
  if (!item) return { ...base, emptyHtml: `<div class="aw-empty">${esc(empty)}</div>` };
  const api = ctx.opts.api;
  const available = item.status === 'available';
  const active = available || item.status === 'accepted';
  const status = active ? (available ? '待接取' : '已接取') : (item.ignored ? '已忽略' : '已放弃');
  const actions = active ? `${available ? '<button type="button" class="aw-chip aw-chip--on" data-aw-comm-accept>接取委托</button>' : ''}`
    + `<button type="button" class="aw-chip" data-aw-comm-abandon>${available ? '忽略' : '放弃委托'}</button>` : '';
  return {
    ...base, title: item.title, badge: status, extraChipHtml: actions, rootAttrs: `data-aw-comm-status="${item.status}"`,
    summaryHtml: [item.publisher && `委托人：${item.publisher}`, item.reward && `报酬：${item.reward}`].filter(Boolean).map(esc).join(' · '),
    dossierHtml: `<details open class="aw-lore-sec" data-aw-comm-detail><summary>委托详情</summary><div class="aw-lore-para">${esc(item.summary)}</div></details>`
      + (item.materials.length ? `<div class="aw-lore-lbl">需求素材</div>${commissionPageMaterials(item, api)}` : ''),
    afterMount(reader) {
      const accept = reader.querySelector('[data-aw-comm-accept]');
      const abandon = reader.querySelector('[data-aw-comm-abandon]');
      if (accept) accept.onclick = () => api.commission.acceptCommission(item.id);
      if (abandon) abandon.onclick = () => api.commission.abandonCommission(item.id);
      reader.querySelectorAll('[data-aw-comm-jump]').forEach(btn => {
        btn.onclick = () => ctx.pageRegistry.openCodexForTerm(btn.getAttribute('data-aw-comm-jump'), btn.getAttribute('data-kind') === 'plant' ? 'creature' : 'material');
      });
    }
  };
}

function createCommissionCodexPage() {
  return {
    id: 'commission', label: '委托', title: '工坊委托', order: 46, capabilities: ['codex', 'search'],
    isVisible({ opts }) {
      const api = opts?.api;
      if (!api?.commission?.getState) return false;
      const prefs = api.store?.getPrefs?.();
      if (typeof prefs?.commissionEnabled === 'boolean' && api.store?.getPureChassisMode) {
        return prefs.commissionEnabled && !api.store.getPureChassisMode();
      }
      const board = api.commission.getState();
      return board.enabled && !board.pureChassisMode;
    },
    resolveContext: commissionPageContext,
    units: {
      header: ({ board }, state, { opts }) => ({
        titleHtml: `<div class="aw-card-title">${renderUiIcon('stk_scroll', 16)} 工坊委托 <span class="aw-note-muted">${esc(board.regionLabel)}</span> ${renderCommissionLimit(board.maxCount)}</div>`,
        actions: [{ label: board.pendingRefresh ? '取消预约' : '下轮刷新', active: board.pendingRefresh,
          title: board.pendingRefresh ? '已预约下轮刷新，点击取消' : '预约在下一轮正文生成时刷新委托',
          onClick: () => board.pendingRefresh ? opts.api.commission.cancelManualRefresh() : opts.api.commission.requestManualRefresh() }],
        afterUpdate: shell => bindCommissionLimit(shell.headDiv, value => opts.api.commission.setMaxCount(value))
      }),
      filters: { sort: false, filterKey: 'commission', searchPlaceholder: '搜委托、发布人、工种或素材…' },
      directory: commissionPageDirectory,
      article: commissionPageArticle
    }
  };
}

module.exports = { createCommissionCodexPage };
