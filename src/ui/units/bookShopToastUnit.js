const { esc } = require('../host/domUtils');
const { resolveTavernHostDoc, mountOverlayPortal, Z_LAYER } = require('../host/docBridge');
const { bindPointerDragSession } = require('../host/gestureKit');
const { renderUiIcon } = require('../../icons');
const { bookShelfCardRetractDraftForIntent } = require('./bookShelfCardUnit');

const BOOK_SHOP_TOAST_ID = '__aw_book_shop_toast__';
const BOOK_SHOP_TOAST_POS_KEY = 'aw_book_shop_toast_pos_v1';

function bookShopToastGetStorage(doc, host) {
  try {
    if (host && typeof host.getLocalStorage === 'function') {
      const st = host.getLocalStorage();
      if (st && typeof st.getItem === 'function') return st;
    }
  } catch (e) { /* ignore */ }
  try {
    const win = (doc && doc.defaultView) || host || (typeof window !== 'undefined' ? window : null);
    if (win && win.localStorage && typeof win.localStorage.getItem === 'function') return win.localStorage;
  } catch (e) { /* ignore */ }
  return null;
}

function bookShopToastViewport(doc, host) {
  const win = (doc && doc.defaultView) || host || (typeof window !== 'undefined' ? window : null);
  const vw = Math.max(320, Number((win && win.innerWidth) || (doc && doc.documentElement && doc.documentElement.clientWidth) || 1024));
  const vh = Math.max(320, Number((win && win.innerHeight) || (doc && doc.documentElement && doc.documentElement.clientHeight) || 768));
  return { vw, vh };
}

function bookShopToastMeasureBox(toast, vw) {
  let width = 0;
  let height = 0;
  try {
    const rect = toast && typeof toast.getBoundingClientRect === 'function' ? toast.getBoundingClientRect() : null;
    if (rect) {
      width = Number(rect.width) || 0;
      height = Number(rect.height) || 0;
    }
  } catch (e) { /* ignore */ }
  if (width <= 0) width = Number(toast && toast.offsetWidth) || Math.min(372, Math.max(200, vw - 36));
  if (height <= 0) height = Number(toast && toast.offsetHeight) || 116;
  return { width, height };
}

function bookShopToastClampPosition(left, top, toast, doc, host) {
  const { vw, vh } = bookShopToastViewport(doc, host);
  const { width, height } = bookShopToastMeasureBox(toast, vw);
  const maxLeft = Math.max(8, vw - width - 8);
  const maxTop = Math.max(8, vh - height - 8);
  return {
    left: Math.round(Math.max(8, Math.min(maxLeft, Number(left) || 8))),
    top: Math.round(Math.max(8, Math.min(maxTop, Number(top) || 8)))
  };
}

function bookShopToastReadSavedPos(doc, host) {
  const st = bookShopToastGetStorage(doc, host);
  if (!st) return null;
  try {
    const raw = st.getItem(BOOK_SHOP_TOAST_POS_KEY);
    if (!raw) return null;
    const pos = JSON.parse(raw);
    if (pos && Number.isFinite(Number(pos.left)) && Number.isFinite(Number(pos.top))) {
      return { left: Number(pos.left), top: Number(pos.top) };
    }
  } catch (e) { /* ignore */ }
  return null;
}

function bookShopToastSavePos(doc, host, pos) {
  const st = bookShopToastGetStorage(doc, host);
  if (!st || !pos) return;
  try {
    st.setItem(BOOK_SHOP_TOAST_POS_KEY, JSON.stringify({
      left: Math.round(Number(pos.left) || 8),
      top: Math.round(Number(pos.top) || 8)
    }));
  } catch (e) { /* ignore */ }
}

function bookShopToastApplySavedPos(toast, doc, host) {
  if (!toast || !toast.style) return;
  const saved = bookShopToastReadSavedPos(doc, host);
  if (!saved) {
    toast.style.left = '';
    toast.style.top = '';
    toast.style.right = '';
    toast.style.bottom = '';
    return;
  }
  const clamped = bookShopToastClampPosition(saved.left, saved.top, toast, doc, host);
  toast.style.left = `${clamped.left}px`;
  toast.style.top = `${clamped.top}px`;
  toast.style.right = 'auto';
  toast.style.bottom = 'auto';
}

function bookShopToastStateFor(ctx) {
  if (ctx && ctx.UI && typeof ctx.UI === 'object') {
    if (!ctx.UI._bookShopToastState) {
      ctx.UI._bookShopToastState = {
        dismissedSig: '',
        el: null,
        doc: null,
        dragCleanup: null
      };
    }
    return ctx.UI._bookShopToastState;
  }
  return {
    dismissedSig: '',
    el: null,
    doc: null,
    dragCleanup: null
  };
}

function bookShopToastIntentSig(intent) {
  if (!intent || typeof intent !== 'object') return '';
  const ts = intent.at != null ? intent.at : intent.createdAt;
  return [
    intent.entryId || '',
    intent.mode || 'buy',
    intent.requestedAtFloor == null ? '' : String(intent.requestedAtFloor),
    ts == null ? '' : String(ts),
    intent.bindingName || '',
    intent.isPublishPendingToday ? '1' : '0'
  ].join('|');
}

function bookShopToastFormatSummary(intent) {
  const name = String((intent && intent.name) || '指定典籍').trim();
  const mode = intent && intent.mode === 'latest' ? 'latest' : (intent && intent.mode === 'pickup' ? 'pickup' : 'buy');
  if (mode === 'pickup') {
    return `下轮拾取翻阅《${name}》`;
  }
  if (mode === 'latest') {
    const schedule = String(intent.publishSchedule || '').trim();
    let suffix = '';
    if (intent.isPublishPendingToday && intent.publishReleaseClock) {
      suffix = schedule
        ? `（更新日：${schedule} · 今日 ${intent.publishReleaseClock} 发售，尚未到点）`
        : `（今日 ${intent.publishReleaseClock} 发售，尚未到点）`;
    } else if (intent.isPublishedToday) {
      suffix = schedule ? `（更新日：${schedule} · 今日已出最新一期）` : '（今日已出最新一期）';
    } else if (schedule) {
      suffix = `（更新日：${schedule}）`;
    }
    return `已安排下轮询问《${name}》最新一期${suffix}`;
  }
  const binding = String(intent.bindingName || '').trim();
  const quality = String(intent.bindingQuality || '').trim();
  const bindSuffix = binding ? `（当场所装帧：${binding}${quality ? `·${quality}` : ''}）` : '';
  return `已安排下轮向书店购入《${name}》${bindSuffix}`;
}

function bookShopToastWireDrag(toast, handle, doc, host, state) {
  if (typeof state.dragCleanup === 'function') {
    try { state.dragCleanup(); } catch (e) { /* ignore */ }
    state.dragCleanup = null;
  }
  if (!toast || !handle || !doc) return;
  let dragStart = null;
  let lastPos = null;
  state.dragCleanup = bindPointerDragSession(handle, toast, {
    doc,
    host: (doc && doc.defaultView) || host,
    threshold: 3,
    draggingClass: 'aw-bs-toast--dragging',
    enabled: ev => !(ev && ev.target && typeof ev.target.closest === 'function' && ev.target.closest('button')),
    onStart: () => {
      const { vw, vh } = bookShopToastViewport(doc, host);
      const { width, height } = bookShopToastMeasureBox(toast, vw);
      let curLeft = 0;
      let curTop = 0;
      try {
        const rect = typeof toast.getBoundingClientRect === 'function' ? toast.getBoundingClientRect() : null;
        if (rect && (rect.width > 0 || rect.height > 0 || rect.left !== 0 || rect.top !== 0)) {
          curLeft = Number(rect.left) || 0;
          curTop = Number(rect.top) || 0;
        } else {
          curLeft = Math.max(8, vw - width - 18);
          curTop = Math.max(8, vh - height - 186);
        }
      } catch (e) {
        curLeft = Math.max(8, vw - width - 18);
        curTop = Math.max(8, vh - height - 186);
      }
      dragStart = {
        left: curLeft,
        top: curTop,
        maxLeft: Math.max(8, vw - width - 8),
        maxTop: Math.max(8, vh - height - 8)
      };
      lastPos = { left: curLeft, top: curTop };
    },
    onMove: (_pt, dx, dy) => {
      if (!dragStart || !toast.style) return;
      const left = Math.round(Math.max(8, Math.min(dragStart.maxLeft, dragStart.left + dx)));
      const top = Math.round(Math.max(8, Math.min(dragStart.maxTop, dragStart.top + dy)));
      toast.style.left = `${left}px`;
      toast.style.top = `${top}px`;
      toast.style.right = 'auto';
      toast.style.bottom = 'auto';
      lastPos = { left, top };
    },
    onEnd: session => {
      if (session && session.moved && lastPos) {
        bookShopToastSavePos(doc, host, lastPos);
      }
      dragStart = null;
    },
    onCancel: () => {
      dragStart = null;
    }
  });
}

function bookShopSyncToast(ctx, options = {}) {
  if (!ctx || (ctx.UI && ctx.UI.destroyed)) return null;
  const host = ctx.host || null;
  const api = (ctx.opts && ctx.opts.api) || null;
  const doc = options.doc
    || resolveTavernHostDoc(host, (ctx.UI && (ctx.UI.hostDoc || ctx.UI.doc)) || null)
    || (ctx.UI && (ctx.UI.hostDoc || ctx.UI.doc))
    || (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof doc.createElement !== 'function') return null;

  const state = bookShopToastStateFor(ctx);
  state.doc = doc;
  const existing = (state.el && state.el.isConnected)
    ? state.el
    : (typeof doc.getElementById === 'function' ? doc.getElementById(BOOK_SHOP_TOAST_ID) : null);

  const intent = typeof api?.codex?.getBookShopIntent === 'function'
    ? api.codex.getBookShopIntent()
    : null;

  if (!intent || !intent.active || !intent.entryId) {
    state.dismissedSig = '';
    if (typeof state.dragCleanup === 'function') {
      try { state.dragCleanup(); } catch (e) { /* ignore */ }
      state.dragCleanup = null;
    }
    if (existing && existing.style) existing.style.display = 'none';
    return null;
  }

  const sig = bookShopToastIntentSig(intent);
  if (options.forceShow === true) {
    state.dismissedSig = '';
  }
  if (state.dismissedSig && state.dismissedSig === sig) {
    if (existing && existing.style) existing.style.display = 'none';
    return existing;
  }

  const mode = intent.mode === 'latest' ? 'latest' : (intent.mode === 'pickup' ? 'pickup' : 'buy');
  const toast = mountOverlayPortal(doc, host, {
    id: BOOK_SHOP_TOAST_ID,
    element: existing,
    className: 'aw-top-portal-root aw-book-shop-toast',
    zLayer: 'BOOK_SHOP_TOAST',
    zIndex: Z_LAYER.BOOK_SHOP_TOAST,
    preferTopRoot: true,
    ensureStyles: typeof ctx.ensureStyles === 'function' ? ctx.ensureStyles : undefined,
    attrs: {
      'data-aw-ignore': '1',
      'data-aw-top-portal': '1',
      'data-aw-book-shop-toast': '1',
      'data-aw-book-shop-mode': mode
    }
  });
  if (!toast) return null;
  state.el = toast;

  const rawScale = Number(ctx.UI && ctx.UI.fontScale);
  const clampedScale = Number.isFinite(rawScale) && rawScale > 0 ? Math.max(0.85, Math.min(1.25, rawScale)) : 1;
  toast.style?.setProperty?.('--aw-font-scale', String(clampedScale));

  const summaryText = bookShopToastFormatSummary(intent);
  const modeIcon = renderUiIcon(mode === 'latest' ? 'periodical_issue' : (mode === 'pickup' ? 'stk_scroll' : 'book_bag'), 14);
  const gripIcon = renderUiIcon('grip_dots', 12);
  const dragTitle = mode === 'latest' ? '拖动位置 · 下轮追刊提醒' : (mode === 'pickup' ? '拖动位置 · 下轮拾取提醒' : '拖动位置 · 下轮购书提醒');

  toast.innerHTML = `<div class="aw-bs-toast-drag" data-aw-bs-drag="1" title="按住此处自由拖动悬浮窗，避免遮挡输入栏">
      <span class="aw-bs-toast-drag-label">${gripIcon}${modeIcon}<span>${esc(dragTitle)}</span></span>
      <button type="button" class="aw-bs-toast-close" data-aw-bs-close="1" aria-label="收起购书提醒条" title="仅收起此提示窗（仍保持已安排，可从书籍图鉴随时查看）">&times;</button>
    </div>
    <div class="aw-bs-toast-body" data-aw-bs-body="1">
      <span class="aw-bs-toast-msg">${esc(summaryText)}</span>
      <span class="aw-bs-toast-hint">记得在下一轮对话里顺带去书店、报摊或问问店员；AI 回复完成后自动清空</span>
    </div>
    <div class="aw-bs-toast-actions" data-aw-bs-actions="1">
      <button type="button" class="aw-bs-toast-btn" data-aw-bs-reopen="1">回书籍图鉴</button>
      <button type="button" class="aw-bs-toast-btn aw-bs-toast-btn--cancel" data-aw-bs-cancel="1" title="仅取消本次购书/追刊/拾取提醒，不影响手账递送">${mode === 'pickup' ? '取消本次拾取' : '取消本次购书'}</button>
    </div>`;

  toast.style.display = 'flex';
  bookShopToastApplySavedPos(toast, doc, host);

  const dragHandle = toast.querySelector ? toast.querySelector('[data-aw-bs-drag]') : null;
  bookShopToastWireDrag(toast, dragHandle, doc, host, state);

  const closeBtn = toast.querySelector ? toast.querySelector('[data-aw-bs-close]') : null;
  if (closeBtn) {
    closeBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      state.dismissedSig = sig;
      toast.style.display = 'none';
    };
  }

  const reopenBtn = toast.querySelector ? toast.querySelector('[data-aw-bs-reopen]') : null;
  if (reopenBtn) {
    reopenBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ctx.pageRegistry && typeof ctx.pageRegistry.openCodexForTerm === 'function') {
        ctx.pageRegistry.openCodexForTerm(intent.entryId, 'book');
      } else if (ctx.UI) {
        ctx.UI.codexDomain = 'book';
        ctx.UI.codexOpen = true;
        if (typeof ctx.renderCodexModal === 'function') ctx.renderCodexModal(true);
      }
    };
  }

  const cancelBtn = toast.querySelector ? toast.querySelector('[data-aw-bs-cancel]') : null;
  if (cancelBtn) {
    cancelBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      bookShelfCardRetractDraftForIntent(doc, host, intent);
      if (typeof api?.codex?.clearBookShopIntent === 'function') {
        api.codex.clearBookShopIntent();
      }
      state.dismissedSig = '';
      if (typeof state.dragCleanup === 'function') {
        try { state.dragCleanup(); } catch (e) { /* ignore */ }
        state.dragCleanup = null;
      }
      toast.style.display = 'none';
      if (ctx.UI && ctx.UI.codexOpen && typeof ctx.renderCodexModal === 'function') {
        ctx.renderCodexModal(true);
      }
    };
  }

  return toast;
}

function bookShopDestroyToast(ctx) {
  if (!ctx) return;
  const state = bookShopToastStateFor(ctx);
  if (typeof state.dragCleanup === 'function') {
    try { state.dragCleanup(); } catch (e) { /* ignore */ }
    state.dragCleanup = null;
  }
  const el = state.el || (state.doc && typeof state.doc.getElementById === 'function' ? state.doc.getElementById(BOOK_SHOP_TOAST_ID) : null);
  try { el?.remove?.(); } catch (e) { /* ignore */ }
  state.el = null;
  state.dismissedSig = '';
  state.doc = null;
}

module.exports = {
  BOOK_SHOP_TOAST_ID,
  BOOK_SHOP_TOAST_POS_KEY,
  bookShopToastClampPosition,
  bookShopToastFormatSummary,
  bookShopSyncToast,
  bookShopDestroyToast
};
