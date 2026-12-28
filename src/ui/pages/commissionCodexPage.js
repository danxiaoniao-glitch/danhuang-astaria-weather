const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');
const { renderCommissionLimit, bindCommissionLimit } = require('../units/masterFrequencyUnit');

const COMMISSION_PAGE_ICONS = Object.freeze({
  forging: 'hammer_pick', alchemy: 'material_crystal', cooking: 'stk_campfire', tailoring: 'stk_ribbon', occult: 'occult_sigil'
});
const COMMISSION_PAGE_TRADES = Object.freeze([
  ['forging', '锻造'],
  ['alchemy', '炼金'],
  ['cooking', '烹饪'],
  ['tailoring', '裁缝']
]);
const COMMISSION_PAGE_GROUPS = [['available', '待接取'], ['accepted', '已接取'], ['abandoned', '已放弃 / 忽略']];

function commissionPageActiveTrades(board, ctx) {
  const raw = Array.isArray(board?.trades) && board.trades.length
    ? board.trades
    : (Array.isArray(ctx?.UI?.commissionTrades) ? ctx.UI.commissionTrades : []);
  const valid = COMMISSION_PAGE_TRADES.map(([id]) => id).filter(id => raw.includes(id));
  return valid.length ? valid : COMMISSION_PAGE_TRADES.map(([id]) => id);
}

function commissionPageContext(liveCtx, state) {
  const { opts } = liveCtx;
  const board = opts.api.commission.getState();
  const activeTrades = commissionPageActiveTrades(board, liveCtx);
  const query = String(state.search || '').trim().toLowerCase();
  const viewTrade = String(state.filterValues?.viewTrade || 'all');
  const items = [...(board.availableItems || []), ...(board.acceptedItems || []), ...(board.abandonedItems || []).slice().reverse()];
  const rows = items.filter(item => {
    if (viewTrade !== 'all') {
      if (viewTrade === 'occult') {
        if (!item.occult && item.trade !== 'occult') return false;
      } else if (item.trade !== viewTrade) {
        return false;
      }
    }
    if (!query) return true;
    return [item.title, item.publisher, item.tradeLabel, item.grade && `${item.grade}级`, item.target, item.pickup, ...(item.materials || [])]
      .some(value => String(value || '').toLowerCase().includes(query));
  });
  const selected = rows.find(item => item.id === state.selectedId) || rows[0];
  state.selectedId = selected?.id || '';
  const empty = items.length ? '没有匹配的委托。' : board.standby ? '进入世界并同步时间、地点后再来查看。'
    : board.lastRefreshStatus === 'failed' && board.lastRefreshNote ? `${board.lastRefreshNote}（可点击右上角「下轮刷新」重新预约）`
      : (board.pendingRefresh || board.needsRefresh) ? '待刷新：将在下一轮正文生成时顺带刷新委托。' : '暂无委托，可预约下轮刷新。';
  return { board, activeTrades, viewTrade, rows, selected, empty };
}

function commissionPageRenderFilterBar({ board, activeTrades, viewTrade }) {
  const allOn = activeTrades.length === COMMISSION_PAGE_TRADES.length;
  const chips = COMMISSION_PAGE_TRADES.map(([id, label]) => {
    const on = activeTrades.includes(id);
    const tip = allOn
      ? `出单倾向：已开启「${label}」（当前四工种均衡；点击可切换倾向）`
      : (on ? `出单倾向：已勾选「${label}」` : `出单倾向：点击纳入「${label}」`);
    return `<button type="button" class="aw-chip aw-comm-tendency-btn${on ? ' aw-chip--on' : ''}" data-aw-comm-tendency="${id}" aria-pressed="${on ? 'true' : 'false'}" title="${esc(tip)}">${renderUiIcon(COMMISSION_PAGE_ICONS[id], 12)}<span>${esc(label)}</span></button>`;
  }).join('');
  const viewOpts = [
    ['all', '全部'],
    ...COMMISSION_PAGE_TRADES,
    ...(board?.occultEnabled ? [['occult', '神秘学']] : [])
  ].map(([val, lbl]) => `<option value="${esc(val)}"${viewTrade === val ? ' selected' : ''}>${esc(lbl)}</option>`).join('');
  return `<div class="aw-comm-tendency-bar" data-aw-comm-tendency-bar="1">${chips}<select class="aw-chip aw-comm-view-select" data-aw-comm-view-trade="1" aria-label="按工种筛选委托列表" title="按工种筛选当前委托列表">${viewOpts}</select></div>`;
}

function commissionPageDirectory({ board, rows, empty }) {
  const groups = COMMISSION_PAGE_GROUPS.map(([id, label]) => ({
    id, label,
    items: rows.filter(item => item.status === id).map(item => ({
      id: item.id,
      title: item.title,
      subtitle: [
        item.grade ? `${item.grade}级` : '',
        item.tradeLabel,
        (item.occult && board?.occultEnabled && item.trade !== 'occult') ? '神秘学' : '',
        item.publisher
      ].filter(Boolean).join(' · '),
      iconHtml: renderUiIcon(COMMISSION_PAGE_ICONS[item.occult && board?.occultEnabled ? 'occult' : item.trade] || 'stk_scroll', 16)
    }))
  })).filter(group => group.items.length);
  return { groups, mode: 'grouped-tree', skipAutoSort: true, emptyText: empty, pickAttrName: 'data-aw-comm-pick' };
}

function commissionPageMaterials(item, api) {
  const specs = item.materialSpecs?.length ? item.materialSpecs : (item.materials || []).map(name => ({ name }));
  if (!specs.length) return '';
  // 每次只读当前委托的一份索引；不从未公开的档案字段推导定义。
  const rows = api.codex?.getDisclosureIndex?.()?.rows || [];
  return specs.map(({ name, qty, originHint }) => {
    const row = rows.find(r => (r.kind === 'plant' || r.kind === 'material') && (r.name === name || r.entry?.aliases?.includes(name)));
    const definition = (row?.commissionPublic && row.commissionDefinition) || (row?.unlocked && row.brief);
    const jump = definition && !String(row.entryId).startsWith('commission_drop:') && api.pool?.isDomainEnabled?.(row.kind) !== false;
    const link = jump ? `<div class="aw-comm-mat-actions"><button type="button" class="aw-chip" data-aw-comm-jump="${esc(row.name)}" data-kind="${row.kind}">查阅图鉴</button></div>` : '';
    const originLine = originHint ? `<div class="aw-comm-mat-origin" data-aw-comm-mat-origin="1">渠道提示：${esc(originHint)}</div>` : '';
    const fallbackText = row ? '???' : '常规生活辅料，可于当地工坊或市集筹措。';
    const safeOriginLine = (!row || definition) ? originLine : '';
    return `<details open class="aw-comm-mat-item" data-aw-comm-mat><summary class="aw-comm-mat-sum">${renderUiIcon(row?.kind === 'plant' ? 'plant_sprout' : 'material_crystal', 13)}<span class="aw-comm-mat-name">${esc(name)}${qty ? ` × ${esc(qty)}` : ''}</span></summary>`
      + `<div class="aw-comm-mat-body"><div class="aw-lore-txt">${esc(definition || fallbackText)}</div>${safeOriginLine}${link}</div></details>`;
  }).join('');
}

function commissionPageRefreshAlert(board) {
  if (board?.lastRefreshStatus !== 'failed' || !board?.lastRefreshNote) return '';
  return `<div class="aw-comm-refresh-alert" data-aw-comm-refresh-note="1">${renderUiIcon('stk_scroll', 13)}<span>${esc(board.lastRefreshNote)}</span></div>`;
}

function commissionPageArticle({ board, selected: item, empty }, _state, ctx) {
  const base = { hideEditBtn: true, cueBtnHtml: '', skipDefaultDetailBindings: true };
  const alertHtml = commissionPageRefreshAlert(board);
  if (!item) return { ...base, emptyHtml: `${alertHtml}<div class="aw-empty">${esc(empty)}</div>` };
  const api = ctx.opts.api;
  const available = item.status === 'available';
  const active = available || item.status === 'accepted';
  const status = active ? (available ? '待接取' : '已接取') : (item.ignored ? '已忽略' : '已放弃');
  const actions = active ? `${available ? '<button type="button" class="aw-chip aw-chip--on" data-aw-comm-accept>接取委托</button>' : ''}`
    + `<button type="button" class="aw-chip" data-aw-comm-abandon>${available ? '忽略' : '放弃委托'}</button>` : '';

  // 克制胶囊 <= 4 枚（状态 / 等级 / 工种 / 可选神秘学）
  const pills = [
    `<span class="aw-tag-pill">${esc(status)}</span>`,
    item.grade ? `<span class="aw-tag-pill" data-aw-comm-grade="${esc(item.grade)}">${esc(item.grade)}级委托</span>` : '',
    item.tradeLabel ? `<span class="aw-tag-pill">${esc(item.tradeLabel)}</span>` : '',
    (item.occult && board?.occultEnabled && item.trade !== 'occult') ? '<span class="aw-tag-pill" data-aw-comm-occult="1">神秘学定性</span>' : ''
  ].filter(Boolean).slice(0, 4).join('');

  const metaLines = [
    item.publisher ? `<div><b>委托人：</b>${esc(item.publisher)}</div>` : '',
    (item.target && item.target !== item.title) ? `<div><b>交付目标：</b>${esc(item.target)}</div>` : '',
    item.reward ? `<div><b>约定报酬：</b>${esc(item.reward)}</div>` : '',
    item.pickup ? `<div data-aw-comm-pickup="1"><b>领取方式：</b>${esc(item.pickup)}</div>` : ''
  ].filter(Boolean).join('');

  const reasonText = String(item.reason || item.summary || '').trim();
  const extraReqText = (item.summary && item.reason && item.summary.trim() !== item.reason.trim())
    ? `<div class="aw-lore-txt aw-comm-extra-req">${esc(item.summary)}</div>`
    : '';
  const occultHtml = (item.occult && board?.occultEnabled && item.occultTrait)
    ? `<div class="aw-comm-occult-note" data-aw-comm-occult-trait="1"><b>神秘学定性约束：</b>${esc(item.occultTrait)}</div>`
    : '';
  const hasPerSpecOrigin = Array.isArray(item.materialSpecs) && item.materialSpecs.some(s => s?.originHint);
  const overallOriginHtml = (!hasPerSpecOrigin && item.originHint)
    ? `<div class="aw-comm-occult-note" data-aw-comm-origin-hint="1"><b>产地与获取渠道：</b>${esc(item.originHint)}</div>`
    : '';

  return {
    ...base,
    title: item.title,
    badge: status,
    tagPillsHtml: pills,
    extraChipHtml: actions,
    rootAttrs: `data-aw-comm-status="${esc(item.status)}"`,
    summaryHtml: `${alertHtml}${metaLines ? `<div class="aw-lore-meta aw-comm-paper-meta">${metaLines}</div>` : ''}`,
    dossierHtml: `<details open class="aw-lore-sec aw-comm-fold" data-aw-comm-detail><summary class="aw-comm-fold-sum"><span>委托缘由与要求</span></summary><div class="aw-comm-fold-body"><div class="aw-lore-txt">${esc(reasonText)}</div>${extraReqText}${occultHtml}${overallOriginHtml}</div></details>`
      + ((item.materials && item.materials.length) ? `<section class="aw-lore-sec aw-comm-mats-sec"><div class="aw-comm-sec-h">需求素材与渠道</div><div class="aw-comm-mats-list">${commissionPageMaterials(item, api)}</div></section>` : ''),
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
      header: ({ board }, _state, { opts }) => {
        const failed = board.lastRefreshStatus === 'failed';
        const showPending = Boolean(board.pendingRefresh || board.needsRefresh || failed);
        const pendingTitle = failed && board.lastRefreshNote
          ? board.lastRefreshNote
          : (board.pendingRefresh ? '已手动预约下一轮正文生成时刷新委托' : '存在待刷新或补位委托，将在下一轮正文生成时刷新');
        const pendingBadge = showPending
          ? ` <span class="aw-tag-pill aw-comm-pending-pill${failed ? ' aw-comm-pending-pill--warn' : ''}" data-aw-comm-pending-badge="1" title="${esc(pendingTitle)}">待刷新</span>`
          : '';
        return {
          titleHtml: `<div class="aw-card-title">${renderUiIcon('stk_scroll', 16)} 工坊委托 <span class="aw-note-muted">${esc(board.regionLabel)}</span>${pendingBadge} ${renderCommissionLimit(board.maxCount)}</div>`,
          actions: [{ label: board.pendingRefresh ? '取消预约' : '下轮刷新', active: board.pendingRefresh,
            title: board.pendingRefresh ? '已预约下轮刷新，点击取消' : '预约在下一轮正文生成时刷新委托',
            onClick: () => board.pendingRefresh ? opts.api.commission.cancelManualRefresh() : opts.api.commission.requestManualRefresh() }],
          afterUpdate: shell => bindCommissionLimit(shell.headDiv, value => opts.api.commission.setMaxCount(value))
        };
      },
      filters: (derived, pageState, liveCtx) => ({
        sort: false,
        filterKey: `commission|${derived.activeTrades.join(',')}|${derived.viewTrade}|${Boolean(derived.board?.occultEnabled)}`,
        searchPlaceholder: '搜委托、发布人、等级、工种或素材…',
        controls: [{ type: 'raw', html: commissionPageRenderFilterBar(derived) }],
        afterUpdate(shell, curDerived, curState, curCtx, requestRender) {
          const span = shell.filterBtnsSpan;
          if (!span) return;
          span.querySelectorAll('[data-aw-comm-tendency]').forEach(btn => {
            btn.onclick = async ev => {
              if (ev?.stopPropagation) ev.stopPropagation();
              const id = btn.getAttribute('data-aw-comm-tendency');
              const current = curDerived.activeTrades;
              const next = current.includes(id)
                ? (current.length === 1 ? COMMISSION_PAGE_TRADES.map(([k]) => k) : current.filter(t => t !== id))
                : COMMISSION_PAGE_TRADES.map(([k]) => k).filter(k => k === id || current.includes(k));
              if (curCtx.UI) curCtx.UI.commissionTrades = next;
              curCtx.savePrefs?.();
              if (typeof curCtx.opts?.api?.commission?.setTrades === 'function') {
                await curCtx.opts.api.commission.setTrades(next);
              } else if (typeof curCtx.opts?.api?.store?.patchPrefs === 'function') {
                await curCtx.opts.api.store.patchPrefs({ commissionTrades: next });
              }
              requestRender(true);
            };
          });
          const sel = span.querySelector('[data-aw-comm-view-trade]');
          if (sel) {
            sel.onchange = () => {
              if (!curState.filterValues) curState.filterValues = {};
              curState.filterValues.viewTrade = sel.value;
              requestRender(true);
            };
          }
        }
      }),
      directory: commissionPageDirectory,
      article: commissionPageArticle
    }
  };
}

module.exports = { createCommissionCodexPage };
