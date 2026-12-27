// Bookmark hang-tag production commission UI (desktop spine midline & mobile pre-close header anchor + Top-Portal popover + local DOM <commission_offer> isolation).

const { esc, clampUi, uiResolveCommissionEnabled } = require('../host/domUtils');
const { mountOverlayPortal, syncThemeVariablesTo } = require('../host/docBridge');
const { renderUiIcon } = require('../../icons');

const COMMISSION_POPOVER_ID = '__aw_commission_popover__';

const COMMISSION_TRADE_ICON_KEYS = Object.freeze({
  forging: 'hammer_pick',
  alchemy: 'material_crystal',
  cooking: 'stk_campfire',
  tailoring: 'stk_ribbon',
  occult: 'occult_sigil'
});

const COMMISSION_TRADE_FALLBACK_LABELS = Object.freeze({
  forging: '锻造',
  alchemy: '炼金',
  cooking: '烹饪',
  tailoring: '裁缝',
  occult: '神秘学'
});

const COMMISSION_SVG_REFRESH = '<svg class="aw-icon-svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>';
const COMMISSION_SVG_CHEVRON = '<svg class="aw-icon-svg aw-comm-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
const COMMISSION_SVG_CLOSE = '<svg class="aw-icon-svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';

function commissionResolveState(ctx) {
  const api = ctx?.opts?.api;
  const UI = ctx?.UI || {};
  const enabled = uiResolveCommissionEnabled(api, ctx?.opts, UI);
  let state = null;
  try {
    state = api?.commission?.getState?.() || null;
  } catch {
    state = null;
  }
  const maxCount = Number.isFinite(Number(state?.maxCount ?? UI.commissionMax))
    ? Math.max(1, Math.min(6, Math.round(Number(state?.maxCount ?? UI.commissionMax))))
    : 3;
  const pureChassis = Boolean(state?.pureChassisMode ?? api?.store?.getPureChassisMode?.());
  return {
    enabled: Boolean(enabled && (state ? state.enabled !== false : true)),
    pureChassisMode: pureChassis,
    standby: Boolean(state?.standby),
    maxCount,
    regionLabel: String(state?.regionLabel || state?.regionKey || ''),
    dayKey: String(state?.dayKey || ''),
    pendingRefresh: Boolean(state?.pendingRefresh),
    acceptedItems: Array.isArray(state?.acceptedItems) ? state.acceptedItems : [],
    availableItems: Array.isArray(state?.availableItems) ? state.availableItems : [],
    counts: state?.counts || { accepted: 0, available: 0, total: 0 }
  };
}

function commissionResolveFontScale(UI) {
  const raw = Number(UI?.fontScale);
  return Number.isFinite(raw) && raw > 0 ? Math.max(0.85, Math.min(1.25, raw)) : 1;
}

function commissionLookupMaterialDisclosure(api, matName) {
  const clean = String(matName || '').trim();
  if (!clean || typeof api?.codex?.getDisclosureIndex !== 'function') return null;
  try {
    const idx = api.codex.getDisclosureIndex();
    const rows = Array.isArray(idx?.rows) ? idx.rows : [];
    return rows.find(row => (row.kind === 'material' || row.kind === 'plant')
      && (row.name === clean || (Array.isArray(row.entry?.aliases) && row.entry.aliases.includes(clean)))) || null;
  } catch {
    return null;
  }
}

function commissionFormatBadgeHtml(state) {
  const accepted = Number(state?.counts?.accepted || 0);
  const available = Number(state?.counts?.available || 0);
  const total = accepted + available;
  const pendingDot = state?.pendingRefresh ? '<span class="aw-comm-anchor-dot" aria-hidden="true"></span>' : '';
  return `${renderUiIcon('stk_scroll', 13)}<span class="aw-comm-anchor-lbl">委托</span><span class="aw-comm-anchor-cnt">${total}</span>${pendingDot}`;
}

function commissionSelectActiveAnchor(ctx) {
  const UI = ctx?.UI || {};
  const cm = UI.codexModal;
  if (!cm) return null;
  const doc = cm.ownerDocument || UI.doc;
  const win = doc?.defaultView;
  const isNarrow = cm.getAttribute?.('data-aw-narrow') === '1'
    || (Number(win?.innerWidth) > 0 && Number(win.innerWidth) < 760);
  const spineBtn = cm.querySelector?.('[data-aw-commission-anchor="spine"]');
  const headBtn = cm.querySelector?.('[data-aw-commission-anchor="header"]');
  return isNarrow ? (headBtn || spineBtn) : (spineBtn || headBtn);
}

function commissionPositionPopover(pop, anchorEl, doc) {
  if (!pop || !doc) return;
  const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  const vw = Math.max(320, Number(win?.innerWidth) || 1280);
  const vh = Math.max(360, Number(win?.innerHeight) || 800);
  const isNarrow = vw < 760;
  const width = isNarrow ? Math.min(374, vw - 16) : Math.min(384, vw - 24);
  pop.style.width = `${width}px`;
  pop.style.maxWidth = 'calc(100vw - 16px)';

  const rect = typeof anchorEl?.getBoundingClientRect === 'function'
    ? anchorEl.getBoundingClientRect()
    : { left: Math.round((vw - width) / 2), right: Math.round((vw + width) / 2), top: 56, bottom: 82, width: 72, height: 26 };

  const anchorCx = rect.width > 0 ? (rect.left + rect.width / 2) : (vw / 2);
  const left = Math.round(clampUi(anchorCx - width / 2, 8, Math.max(8, vw - width - 8)));
  const anchorBottom = rect.height > 0 ? rect.bottom : 74;
  const maxH = Math.max(220, Math.min(520, vh - Math.max(48, Math.round(anchorBottom)) - 14));
  const top = Math.round(clampUi(anchorBottom + 6, 8, Math.max(8, vh - 220)));

  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  pop.style.maxHeight = `${maxH}px`;
}

function commissionRenderItemHtml(item, UI, api, isAccepted) {
  const expandedMap = (UI.commissionExpandedIds && typeof UI.commissionExpandedIds === 'object')
    ? UI.commissionExpandedIds
    : {};
  const isExpanded = expandedMap[item.id] === true || (isAccepted && expandedMap[item.id] !== false);
  const iconKey = COMMISSION_TRADE_ICON_KEYS[item.trade] || 'material_crystal';
  const tradeLbl = item.tradeLabel || COMMISSION_TRADE_FALLBACK_LABELS[item.trade] || '工坊';
  const specs = Array.isArray(item.materialSpecs) && item.materialSpecs.length
    ? item.materialSpecs
    : (Array.isArray(item.materials) ? item.materials.map(name => ({ name })) : []);

  const selectedMatKey = UI.commissionInspectMat && UI.commissionInspectMat.commId === item.id
    ? UI.commissionInspectMat.name
    : '';
  let inspectedDefHtml = '';
  const matChipsHtml = specs.map(spec => {
    const matName = String(spec?.name || '').trim();
    if (!matName) return '';
    const qtyText = spec?.qty ? ` ×${spec.qty}` : '';
    const row = commissionLookupMaterialDisclosure(api, matName);
    const active = selectedMatKey === matName;
    if (active) {
      const defText = row?.commissionDefinition || row?.brief || '当地工坊认可的生产素材，可在市场购置或野外采集。';
      const canOpenCodex = Boolean(row && !String(row.entryId || '').startsWith('commission_drop:'));
      inspectedDefHtml = `<div class="aw-comm-mat-preview" data-aw-comm-mat-box="1">
        <div class="aw-comm-mat-preview-head">
          <b>${esc(matName)}</b>
          <span class="aw-comm-pill">${row?.unlocked ? '已收录' : '委托公开定义'}</span>
          ${canOpenCodex ? `<button type="button" class="aw-comm-link-btn" data-aw-comm-jump-mat="${esc(matName)}" data-aw-comm-jump-domain="${esc(row.kind === 'plant' ? 'plant' : 'material')}">查阅图鉴</button>` : ''}
        </div>
        <div class="aw-comm-mat-preview-body">${esc(defText)}</div>
      </div>`;
    }
    return `<button type="button" class="aw-comm-mat-chip ${active ? 'is-active' : ''}" data-aw-comm-mat="${esc(matName)}" data-aw-comm-id="${esc(item.id)}" title="点击查看素材核心定义">${renderUiIcon(row?.kind === 'plant' ? 'plant_sprout' : 'material_crystal', 11)}<span>${esc(matName + qtyText)}</span></button>`;
  }).filter(Boolean).join('');

  return `<article class="aw-comm-card ${isAccepted ? 'aw-comm-card--accepted' : ''} ${isExpanded ? 'is-expanded' : ''}" data-aw-comm-card="${esc(item.id)}" data-aw-comm-status="${isAccepted ? 'accepted' : 'available'}">
    <button type="button" class="aw-comm-card-head" data-aw-comm-toggle="${esc(item.id)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
      <span class="aw-comm-trade-icon">${renderUiIcon(iconKey, 14)}</span>
      <span class="aw-comm-card-main">
        <span class="aw-comm-card-title-row">
          <span class="aw-comm-pill aw-comm-pill--trade">${esc(tradeLbl)}</span>
          <b class="aw-comm-card-title">${esc(item.title)}</b>
        </span>
        <span class="aw-comm-card-sub">委托人：${esc(item.publisher)}${item.reward ? ` · 报酬：${esc(item.reward)}` : ''}</span>
      </span>
      <span class="aw-comm-card-chev">${COMMISSION_SVG_CHEVRON}</span>
    </button>
    ${isExpanded ? `<div class="aw-comm-card-body">
      <div class="aw-comm-summary">${esc(item.summary)}</div>
      ${matChipsHtml ? `<div class="aw-comm-mats-wrap"><span class="aw-comm-mats-lbl">需求素材</span><div class="aw-comm-mats-list">${matChipsHtml}</div>${inspectedDefHtml}</div>` : ''}
      <div class="aw-comm-actions">
        ${isAccepted
          ? `<button type="button" class="aw-comm-btn aw-comm-btn--ghost" data-aw-comm-abandon="${esc(item.id)}">放弃委托</button>`
          : `<button type="button" class="aw-comm-btn aw-comm-btn--primary" data-aw-comm-accept="${esc(item.id)}">接取委托</button><button type="button" class="aw-comm-btn aw-comm-btn--ghost" data-aw-comm-abandon="${esc(item.id)}">忽略</button>`}
      </div>
    </div>` : ''}
  </article>`;
}

function commissionBindOutsideDismiss(pop, ctx, doc) {
  if (!pop || !doc || pop._awOutsideBound) return;
  const onPointerDown = ev => {
    const UI = ctx?.UI;
    if (!UI?.commissionOpen) return;
    const t = ev?.target;
    if (!t) return;
    if (pop.contains?.(t)) return;
    if (t.closest?.('[data-aw-commission-anchor]')) return;
    if (t.closest?.('#__aw_text_popover__, #__aw_mini_codex__, #__aw_lightbox__')) return;
    UI.commissionOpen = false;
    pop.style.display = 'none';
    syncCommissionAnchorsState(ctx);
  };
  doc.addEventListener?.('pointerdown', onPointerDown, true);
  pop._awOutsideBound = true;
  const prevDispose = pop._awDispose;
  pop._awDispose = () => {
    doc.removeEventListener?.('pointerdown', onPointerDown, true);
    pop._awOutsideBound = false;
    if (typeof prevDispose === 'function') prevDispose();
  };
}

function syncCommissionAnchorsState(ctx) {
  const UI = ctx?.UI || {};
  const cm = UI.codexModal;
  if (!cm || typeof cm.querySelectorAll !== 'function') return;
  const state = commissionResolveState(ctx);
  const show = Boolean(state.enabled && !state.pureChassisMode);
  const badgeHtml = commissionFormatBadgeHtml(state);
  cm.querySelectorAll('[data-aw-commission-anchor]').forEach(btn => {
    if (!show) {
      btn.setAttribute?.('hidden', '');
      btn.hidden = true;
      btn.setAttribute?.('aria-expanded', 'false');
      return;
    }
    btn.removeAttribute?.('hidden');
    btn.hidden = false;
    btn.setAttribute?.('aria-expanded', UI.commissionOpen ? 'true' : 'false');
    btn.classList?.toggle?.('is-open', Boolean(UI.commissionOpen));
    btn.classList?.toggle?.('has-accepted', state.counts.accepted > 0);
    if (btn._awLastBadgeHtml !== badgeHtml) {
      btn._awLastBadgeHtml = badgeHtml;
      btn.innerHTML = badgeHtml;
    }
  });
}

function renderCommissionPopover(ctx) {
  const UI = ctx?.UI;
  if (!UI) return null;
  const state = commissionResolveState(ctx);
  const cm = UI.codexModal;
  const doc = cm?.ownerDocument || UI.doc;
  if (!UI.codexOpen || !UI.commissionOpen || !state.enabled || state.pureChassisMode || !doc) {
    if (UI.commissionPopover) UI.commissionPopover.style.display = 'none';
    syncCommissionAnchorsState(ctx);
    return null;
  }

  const pop = mountOverlayPortal(doc, ctx.host, {
    id: COMMISSION_POPOVER_ID,
    zLayer: 'COMMISSION_POPOVER',
    className: 'aw-commission-popover',
    attrs: {
      'data-aw-book-theme': UI.codexTheme || 'journal',
      'role': 'dialog',
      'aria-label': '工坊生产委托挂页'
    },
    ensureStyles: targetDoc => ctx.ensureStyles?.(targetDoc),
    sourceDoc: doc
  });
  if (!pop) return null;
  UI.commissionPopover = pop;
  pop.setAttribute?.('data-aw-book-theme', UI.codexTheme || 'journal');
  pop.style?.setProperty?.('--aw-font-scale', String(commissionResolveFontScale(UI)));
  syncThemeVariablesTo(pop, doc, ctx.host);
  commissionBindOutsideDismiss(pop, ctx, pop.ownerDocument || doc);

  const api = ctx?.opts?.api;
  const subParts = [
    state.regionLabel || (state.standby ? '待进入世界时间' : '当前大区'),
    state.dayKey ? `历法 ${state.dayKey}` : ''
  ].filter(Boolean);

  const acceptedHtml = state.acceptedItems.length
    ? `<section class="aw-comm-sec" data-aw-comm-sec="accepted">
        <div class="aw-comm-sec-head"><span>已接取委托</span><span class="aw-comm-sec-cnt">${state.acceptedItems.length}</span></div>
        <div class="aw-comm-list">${state.acceptedItems.map(it => commissionRenderItemHtml(it, UI, api, true)).join('')}</div>
      </section>`
    : '';

  const availableHtml = state.availableItems.length
    ? `<section class="aw-comm-sec" data-aw-comm-sec="available">
        <div class="aw-comm-sec-head"><span>可接取委托</span><span class="aw-comm-sec-cnt">${state.availableItems.length} / ${state.maxCount}</span></div>
        <div class="aw-comm-list">${state.availableItems.map(it => commissionRenderItemHtml(it, UI, api, false)).join('')}</div>
      </section>`
    : '';

  const emptyHtml = (!state.acceptedItems.length && !state.availableItems.length)
    ? `<div class="aw-comm-empty" data-aw-comm-empty="1">
        <div class="aw-comm-empty-icon">${renderUiIcon('compass', 20)}</div>
        <div class="aw-comm-empty-title">${state.pendingRefresh ? '已登记下轮委托刷新' : '当前书签夹暂无工坊委托'}</div>
        <div class="aw-comm-empty-desc">${state.standby
          ? '进入正式世界时间与地点后，系统将按所在大区自动采样本地生产素材并生成工坊委托。'
          : (state.pendingRefresh
            ? '下一轮推进故事回复时，将自动结合当前大区全量素材池刷新委托挂页。'
            : '推进下一轮剧情或点击上方「下轮刷新」按钮，即可按当前大区风物生成新委托。')}</div>
      </div>`
    : '';

  pop.innerHTML = `<div class="aw-comm-head">
      <div class="aw-comm-head-title">
        <span class="aw-comm-head-icon">${renderUiIcon('stk_scroll', 15)}</span>
        <div>
          <div class="aw-comm-title-text">工坊生产委托</div>
          <div class="aw-comm-subtitle-text">${esc(subParts.join(' · '))}</div>
        </div>
      </div>
      <div class="aw-comm-head-ctrl">
        <button type="button" class="aw-comm-refresh-btn ${state.pendingRefresh ? 'is-pending' : ''}" data-aw-comm-act="refresh" aria-pressed="${state.pendingRefresh ? 'true' : 'false'}" title="${state.pendingRefresh ? '已预约下轮刷新（点击取消预约）' : '预约在下一轮剧情生成时刷新本区委托（每轮最多一次）'}">${COMMISSION_SVG_REFRESH}<span>${state.pendingRefresh ? '待刷新' : '下轮刷新'}</span></button>
        <button type="button" class="aw-comm-close-btn" data-aw-comm-act="close" aria-label="收起委托挂页" title="收起委托挂页">${COMMISSION_SVG_CLOSE}</button>
      </div>
    </div>
    <div class="aw-comm-toolbar">
      <span class="aw-comm-toolbar-lbl">每轮委托上限</span>
      <span class="aw-comm-stepper" role="group" aria-label="每轮委托数量上限">
        <button type="button" class="aw-comm-step-btn" data-aw-comm-max="${Math.max(1, state.maxCount - 1)}" ${state.maxCount <= 1 ? 'disabled' : ''} aria-label="减少委托上限">-</button>
        <span class="aw-comm-step-val" data-aw-comm-max-val="1">${state.maxCount}</span>
        <button type="button" class="aw-comm-step-btn" data-aw-comm-max="${Math.min(6, state.maxCount + 1)}" ${state.maxCount >= 6 ? 'disabled' : ''} aria-label="增加委托上限">+</button>
      </span>
      <span class="aw-comm-toolbar-hint">可展开查看需求素材定义</span>
    </div>
    <div class="aw-comm-body">${acceptedHtml}${availableHtml}${emptyHtml}</div>`;

  pop.style.display = 'flex';
  const anchor = commissionSelectActiveAnchor(ctx);
  commissionPositionPopover(pop, anchor, pop.ownerDocument || doc);
  syncCommissionAnchorsState(ctx);

  pop.onclick = ev => {
    ev?.stopPropagation?.();
    const target = ev?.target;
    if (!target || typeof target.closest !== 'function') return;

    const closeBtn = target.closest('[data-aw-comm-act="close"]');
    if (closeBtn) {
      UI.commissionOpen = false;
      pop.style.display = 'none';
      syncCommissionAnchorsState(ctx);
      return;
    }

    const refreshBtn = target.closest('[data-aw-comm-act="refresh"]');
    if (refreshBtn) {
      if (state.pendingRefresh) api?.commission?.cancelManualRefresh?.();
      else api?.commission?.requestManualRefresh?.();
      renderCommissionPopover(ctx);
      return;
    }

    const maxBtn = target.closest('[data-aw-comm-max]');
    if (maxBtn && !maxBtn.disabled) {
      const nextMax = Number(maxBtn.getAttribute('data-aw-comm-max'));
      if (Number.isFinite(nextMax)) {
        UI.commissionMax = Math.max(1, Math.min(6, Math.round(nextMax)));
        api?.commission?.setMaxCount?.(UI.commissionMax);
        renderCommissionPopover(ctx);
      }
      return;
    }

    const toggleCard = target.closest('[data-aw-comm-toggle]');
    if (toggleCard) {
      const id = toggleCard.getAttribute('data-aw-comm-toggle');
      if (!id) return;
      UI.commissionExpandedIds = (UI.commissionExpandedIds && typeof UI.commissionExpandedIds === 'object')
        ? { ...UI.commissionExpandedIds }
        : {};
      const wasOpen = toggleCard.getAttribute('aria-expanded') === 'true';
      UI.commissionExpandedIds[id] = !wasOpen;
      renderCommissionPopover(ctx);
      return;
    }

    const matBtn = target.closest('[data-aw-comm-mat]');
    if (matBtn) {
      const matName = matBtn.getAttribute('data-aw-comm-mat') || '';
      const commId = matBtn.getAttribute('data-aw-comm-id') || '';
      if (UI.commissionInspectMat && UI.commissionInspectMat.commId === commId && UI.commissionInspectMat.name === matName) {
        UI.commissionInspectMat = null;
      } else {
        UI.commissionInspectMat = { commId, name: matName };
      }
      renderCommissionPopover(ctx);
      return;
    }

    const jumpBtn = target.closest('[data-aw-comm-jump-mat]');
    if (jumpBtn) {
      const matName = jumpBtn.getAttribute('data-aw-comm-jump-mat') || '';
      const jumpDom = jumpBtn.getAttribute('data-aw-comm-jump-domain') || 'material';
      UI.commissionOpen = false;
      pop.style.display = 'none';
      syncCommissionAnchorsState(ctx);
      if (matName && ctx?.pageRegistry?.openCodexForTerm) {
        ctx.pageRegistry.openCodexForTerm(matName, jumpDom === 'plant' ? 'creature' : 'material');
      }
      return;
    }

    const acceptBtn = target.closest('[data-aw-comm-accept]');
    if (acceptBtn) {
      const id = acceptBtn.getAttribute('data-aw-comm-accept');
      if (id) {
        UI.commissionExpandedIds = { ...(UI.commissionExpandedIds || {}), [id]: true };
        api?.commission?.acceptCommission?.(id);
        renderCommissionPopover(ctx);
      }
      return;
    }

    const abandonBtn = target.closest('[data-aw-comm-abandon]');
    if (abandonBtn) {
      const id = abandonBtn.getAttribute('data-aw-comm-abandon');
      if (id) {
        api?.commission?.abandonCommission?.(id);
        renderCommissionPopover(ctx);
      }
    }
  };

  return pop;
}

function toggleCommissionPopoverFromAnchor(ev, ctx) {
  ev?.preventDefault?.();
  ev?.stopPropagation?.();
  const UI = ctx?.UI;
  if (!UI) return;
  UI.commissionOpen = !UI.commissionOpen;
  if (UI.commissionOpen) {
    UI.codexStyleMenuOpen = false;
    renderCommissionPopover(ctx);
  } else {
    if (UI.commissionPopover) UI.commissionPopover.style.display = 'none';
    syncCommissionAnchorsState(ctx);
  }
}

function ensureCommissionSpineBookmark(shell, ctx) {
  if (!shell || !shell.bookSpread) return null;
  const doc = shell.bookSpread.ownerDocument || ctx?.UI?.doc;
  if (!doc || typeof doc.createElement !== 'function') return null;
  let btn = shell.commissionSpineBtn;
  if (!btn || btn.parentNode !== shell.bookSpread) {
    btn = doc.createElement('button');
    btn.type = 'button';
    btn.setAttribute('class', 'aw-commission-spine-tag');
    btn.setAttribute('data-aw-commission-anchor', 'spine');
    btn.setAttribute('data-aw-cx', 'toggle-commission');
    btn.setAttribute('aria-label', '工坊生产委托书签');
    btn.setAttribute('title', '展开或收起当前大区工坊生产委托挂页');
    shell.bookSpread.appendChild(btn);
    shell.commissionSpineBtn = btn;
  }
  btn.onclick = ev => toggleCommissionPopoverFromAnchor(ev, shell._ctx || ctx);
  syncCommissionAnchorsState(shell._ctx || ctx);
  return btn;
}

function syncCommissionHeaderBookmark(shell, headDiv, closeBtn, ctx) {
  if (!headDiv) return null;
  const doc = headDiv.ownerDocument || ctx?.UI?.doc;
  if (!doc || typeof doc.createElement !== 'function') return null;
  const actionsWrap = (closeBtn && closeBtn.parentNode) || headDiv.querySelector?.('.aw-codex-head-actions') || null;
  if (!actionsWrap) return null;

  let btn = actionsWrap.querySelector?.('[data-aw-commission-anchor="header"]') || null;
  if (!btn) {
    btn = doc.createElement('button');
    btn.type = 'button';
    btn.setAttribute('class', 'aw-chip aw-commission-head-btn');
    btn.setAttribute('data-aw-commission-anchor', 'header');
    btn.setAttribute('data-aw-cx', 'toggle-commission');
    btn.setAttribute('aria-label', '工坊生产委托');
    btn.setAttribute('title', '展开或收起工坊生产委托挂页');
    if (closeBtn && closeBtn.parentNode === actionsWrap && typeof actionsWrap.insertBefore === 'function') {
      actionsWrap.insertBefore(btn, closeBtn);
    } else {
      actionsWrap.appendChild(btn);
    }
  }
  if (shell) shell.commissionHeaderBtn = btn;
  btn.onclick = ev => toggleCommissionPopoverFromAnchor(ev, (shell && shell._ctx) || ctx);
  syncCommissionAnchorsState((shell && shell._ctx) || ctx);
  return btn;
}

function commissionSyncPopover(ctx) {
  if (!ctx?.UI) return;
  syncCommissionAnchorsState(ctx);
  if (ctx.UI.commissionOpen) renderCommissionPopover(ctx);
  else if (ctx.UI.commissionPopover) ctx.UI.commissionPopover.style.display = 'none';
}

function commissionClosePopover(UI) {
  if (!UI) return;
  UI.commissionOpen = false;
  if (UI.commissionPopover) UI.commissionPopover.style.display = 'none';
}

function commissionDestroyBookmark(UI) {
  if (!UI) return;
  UI.commissionOpen = false;
  const pop = UI.commissionPopover;
  UI.commissionPopover = null;
  if (pop) {
    try { pop._awDispose?.(); } catch { /* ignore */ }
    try { pop.remove?.(); } catch { /* ignore */ }
  }
}

const COMMISSION_DOM_STRIP_TEXT_RE = /<commission_(?:offer|prompt)\b[^>]*>[\s\S]*?<\/commission_(?:offer|prompt)\s*>|&lt;commission_(?:offer|prompt)\b[^&]*&gt;[\s\S]*?&lt;\/commission_(?:offer|prompt)\s*&gt;/gi;
const COMMISSION_DOM_OPEN_TEST_RE = /(?:<|&lt;)commission_(?:offer|prompt)\b/i;
const COMMISSION_DOM_CLOSE_TEST_RE = /(?:<\/|&lt;\/)commission_(?:offer|prompt)\s*(?:>|&gt;)/i;

function stripCommissionOfferDomResiduals(mesText, { isNodeSkipped } = {}) {
  if (!mesText) return false;
  let mutated = false;
  const skip = typeof isNodeSkipped === 'function'
    ? node => isNodeSkipped(node, mesText)
    : node => Boolean(node?.classList?.contains?.('TH-render'));

  const removeIfEmptyBlock = el => {
    if (!el || el === mesText || el.nodeType !== 1 || skip(el)) return;
    const tag = String(el.tagName || '').toUpperCase();
    if (!['P', 'DIV', 'SPAN', 'PRE', 'CODE', 'LI'].includes(tag)) return;
    if (el.querySelector?.('img, iframe, svg, video, audio, canvas, .TH-render')) return;
    if (!String(el.textContent || '').trim()) {
      const parent = el.parentNode || el.parentElement;
      if (parent && typeof parent.removeChild === 'function') parent.removeChild(el);
      else el.remove?.();
    }
  };

  if (typeof mesText.querySelectorAll === 'function') {
    const literalEls = Array.from(mesText.querySelectorAll('commission_offer, commission_prompt'));
    for (const el of literalEls) {
      if (skip(el.parentNode || el.parentElement)) continue;
      const parent = el.parentNode || el.parentElement;
      if (parent && typeof parent.removeChild === 'function') parent.removeChild(el);
      else el.remove?.();
      removeIfEmptyBlock(parent);
      mutated = true;
    }
  }

  const textNodes = [];
  const collect = node => {
    if (!node) return;
    if (node !== mesText && node.nodeType === 1 && skip(node)) return;
    if (node.nodeType === 3) {
      textNodes.push(node);
      return;
    }
    const kids = node.childNodes ? Array.from(node.childNodes) : [];
    for (const child of kids) collect(child);
  };
  collect(mesText);

  let inSpanningBlock = false;
  for (const tn of textNodes) {
    const val = String(tn.nodeValue || '');
    if (!val) continue;
    if (!inSpanningBlock && COMMISSION_DOM_STRIP_TEXT_RE.test(val)) {
      COMMISSION_DOM_STRIP_TEXT_RE.lastIndex = 0;
      const nextVal = val.replace(COMMISSION_DOM_STRIP_TEXT_RE, '');
      const parent = tn.parentNode || tn.parentElement;
      if (!nextVal.trim()) {
        if (parent && typeof parent.removeChild === 'function') parent.removeChild(tn);
        else tn.nodeValue = '';
        removeIfEmptyBlock(parent);
      } else {
        tn.nodeValue = nextVal;
      }
      mutated = true;
      continue;
    }
    COMMISSION_DOM_STRIP_TEXT_RE.lastIndex = 0;
    if (!inSpanningBlock && COMMISSION_DOM_OPEN_TEST_RE.test(val)) {
      const openIdx = val.search(COMMISSION_DOM_OPEN_TEST_RE);
      const before = openIdx > 0 ? val.slice(0, openIdx) : '';
      if (COMMISSION_DOM_CLOSE_TEST_RE.test(val.slice(Math.max(0, openIdx)))) {
        const after = val.slice(openIdx).replace(/^[\s\S]*?(?:<\/|&lt;\/)commission_(?:offer|prompt)\s*(?:>|&gt;)/i, '');
        tn.nodeValue = before + after;
      } else {
        inSpanningBlock = true;
        const parent = tn.parentNode || tn.parentElement;
        if (!before.trim()) {
          if (parent && typeof parent.removeChild === 'function') parent.removeChild(tn);
          else tn.nodeValue = '';
          removeIfEmptyBlock(parent);
        } else {
          tn.nodeValue = before;
        }
      }
      mutated = true;
      continue;
    }
    if (inSpanningBlock) {
      const parent = tn.parentNode || tn.parentElement;
      if (COMMISSION_DOM_CLOSE_TEST_RE.test(val)) {
        const after = val.replace(/^[\s\S]*?(?:<\/|&lt;\/)commission_(?:offer|prompt)\s*(?:>|&gt;)/i, '');
        inSpanningBlock = false;
        if (!after.trim()) {
          if (parent && typeof parent.removeChild === 'function') parent.removeChild(tn);
          else tn.nodeValue = '';
          removeIfEmptyBlock(parent);
        } else {
          tn.nodeValue = after;
        }
      } else {
        if (parent && typeof parent.removeChild === 'function') parent.removeChild(tn);
        else tn.nodeValue = '';
        removeIfEmptyBlock(parent);
      }
      mutated = true;
    }
  }
  return mutated;
}

module.exports = {
  COMMISSION_POPOVER_ID,
  ensureCommissionSpineBookmark,
  syncCommissionHeaderBookmark,
  commissionSyncPopover,
  commissionClosePopover,
  commissionDestroyBookmark,
  stripCommissionOfferDomResiduals
};
