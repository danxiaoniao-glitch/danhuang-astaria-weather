const { esc, isCovenantSignedForCurrentVersion, getUiStorage } = require('../host/domUtils');
const { syncThemeVariablesTo, Z_LAYER } = require('../host/docBridge');
const { bindPointerDragSession } = require('../host/gestureKit');
const { openCodexConfirmDialog } = require('../host/overlayManager');
const { renderUiIcon } = require('../../icons');

const {
  CODEX_THEMES,
  CODEX_SIZE_PRESETS,
  CODEX_FONT_SCALE_PRESETS,
  CODEX_RESIZE_EDGES,
  CODEX_HERO_SEEN_KEY,
  CODEX_NARROW_MAX_WIDTH,
  CODEX_NARROW_INLINE_VARS,
  codexViewportMetrics,
  codexNormalizeDesktopSize,
  codexOffsetBounds,
  codexViewportWidthCandidates,
  codexIsNarrowViewport,
  codexSyncNarrowFlags,
  codexViewportSize,
  codexEnforceFullscreen,
  codexComputeMaxSize,
  codexClampDesktopSizeToViewport,
  codexResolveSizePresetId,
  applyCodexSizePreset,
  toggleCodexMaximize,
  isCodexFontScalePresetMatch,
  applyCodexFontScale,
  applyCodexModalTransform,
  applyCodexViewportPosition
} = require('./codexViewportUnit');
function codexHeroSeen(ctx, codexModal) {
  if (ctx?.UI?.codexHeroSeen) return true;
  const stores = [];
  try {
    const uiSt = getUiStorage(ctx?.host);
    if (uiSt) stores.push(uiSt);
  } catch (e) { /* ignore */ }
  try {
    const modalWin = codexModal?.ownerDocument?.defaultView || ctx?.UI?.codexModal?.ownerDocument?.defaultView;
    if (modalWin?.localStorage) stores.push(modalWin.localStorage);
  } catch (e) { /* ignore */ }
  try {
    const docWin = ctx?.UI?.doc?.defaultView;
    if (docWin?.localStorage) stores.push(docWin.localStorage);
  } catch (e) { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined' && localStorage) stores.push(localStorage);
  } catch (e) { /* ignore */ }
  for (const st of stores) {
    try {
      if (st && typeof st.getItem === 'function' && st.getItem(CODEX_HERO_SEEN_KEY) === '1') {
        if (ctx?.UI) ctx.UI.codexHeroSeen = true;
        return true;
      }
    } catch (e) { /* ignore */ }
  }
  return Boolean(ctx?.UI?.codexHeroSeen);
}

function persistCodexHeroSeen(ctx, doc) {
  const UI = ctx?.UI;
  if (UI) {
    UI.codexHeroStage = -1;
    UI.codexHeroSeen = true;
  }
  const stores = [];
  try {
    const uiSt = getUiStorage(ctx?.host);
    if (uiSt) stores.push(uiSt);
  } catch (e) { /* ignore */ }
  try {
    if (doc?.defaultView?.localStorage) stores.push(doc.defaultView.localStorage);
  } catch (e) { /* ignore */ }
  try {
    if (UI?.doc?.defaultView?.localStorage) stores.push(UI.doc.defaultView.localStorage);
  } catch (e) { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined' && localStorage) stores.push(localStorage);
  } catch (e) { /* ignore */ }
  for (const st of stores) {
    try {
      if (st && typeof st.setItem === 'function') st.setItem(CODEX_HERO_SEEN_KEY, '1');
    } catch (e) { /* ignore */ }
  }
  try { ctx?.savePrefs?.(); } catch (e) { /* ignore */ }
}

function renderCodexHero(codexModal, ctx, replay) {
  if (!codexModal || !ctx?.UI) return;
  const UI = ctx.UI;
  if (replay) UI.codexHeroStage = 0;
  if (!Number.isInteger(UI.codexHeroStage)) UI.codexHeroStage = codexHeroSeen(ctx, codexModal) ? -1 : 0;
  const old = codexModal.querySelector('[data-aw-codex-hero]');
  if (UI.codexHeroStage < 0) { old?.remove(); return; }
  const doc = codexModal.ownerDocument || UI.doc;
  if (!doc?.createElement) return;
  const stage = UI.codexHeroStage;
  const title = stage === 0 ? '项目创作者' : '致谢帮助者';
  const detail = stage === 0
    ? '蛋黄鸟派 · 鼠鼠剧终<div class="aw-hero-heart-note">喜欢《阿斯塔利亚 · 世界》的话，记得去帖子和创意工坊点个心哦</div>'
    : '宇宙设定支持：fiona<br>魔兽系统支持：hkg3<br>图鉴立绘提供：大白兔泡芙';
  const hero = old || doc.createElement('div');
  hero.className = 'aw-codex-hero';
  hero.setAttribute('data-aw-codex-hero', String(stage + 1));
  hero.setAttribute('role', 'dialog');
  hero.setAttribute('aria-label', title);
  hero.removeAttribute?.('style');
  const previousStage = hero.querySelector('.aw-hero-stage:not(.aw-hero-stage--out)');
  if (stage === 1 && previousStage) {
    previousStage.classList.add('aw-hero-stage--out');
    previousStage.setAttribute('aria-hidden', 'true');
    const staleNext = previousStage.querySelector('[data-aw-codex-hero-next]');
    staleNext?.removeAttribute?.('data-aw-codex-hero-next');
    if (staleNext) { staleNext.disabled = true; staleNext.setAttribute('tabindex', '-1'); }
    const win = doc.defaultView;
    if (typeof win?.setTimeout === 'function') win.setTimeout(() => previousStage.remove?.(), 220);
  }
  const stageClass = stage === 0 ? 'aw-hero-stage--initial' : 'aw-hero-stage--in';
  const stageHtml = `<div class="aw-hero-stage ${stageClass}">
    <div class="aw-hero-eyebrow">阿斯塔利亚世界</div>
    <div class="aw-hero-title">${title}</div>
    <div class="aw-hero-rule"></div>
    <div class="aw-hero-detail">${detail}</div>
    <div class="aw-hero-footer"><div class="aw-hero-dots"><span class="aw-hero-dot ${stage === 0 ? 'is-active' : ''}"></span><span class="aw-hero-dot ${stage === 1 ? 'is-active' : ''}"></span></div><button type="button" class="aw-hero-btn" data-aw-codex-hero-next="1">${stage === 0 ? '继续' : '步入图鉴'}</button></div>
  </div>`;
  if (stage === 1 && previousStage) {
    const previousHtml = previousStage.outerHTML;
    hero.innerHTML = `<div class="aw-hero-stage-wrap">${previousHtml}${stageHtml}</div>`;
  } else {
    hero.innerHTML = `<div class="aw-hero-stage-wrap">${stageHtml}</div>`;
  }
  if (!old) codexModal.appendChild(hero);
  const next = hero.querySelector('[data-aw-codex-hero-next]');
  if (!next) return;
  next.onclick = ev => {
    ev?.stopPropagation?.();
    if (stage === 0) { UI.codexHeroStage = 1; renderCodexHero(codexModal, ctx); return; }
    persistCodexHeroSeen(ctx, doc);
    const win = doc.defaultView;
    const canAnimate = typeof win?.matchMedia === 'function' && !win.matchMedia('(prefers-reduced-motion: reduce)').matches && typeof win.setTimeout === 'function';
    const exitGhost = canAnimate && typeof hero.cloneNode === 'function' ? hero.cloneNode(true) : null;
    if (exitGhost) {
      exitGhost.removeAttribute?.('data-aw-codex-hero');
      exitGhost.setAttribute('data-aw-codex-hero-exit', '1');
      exitGhost.setAttribute('aria-hidden', 'true');
      exitGhost.classList.add('aw-codex-hero--exit');
    }
    hero.remove();
    ctx.renderCodexModal?.(true);
    if (exitGhost) {
      codexModal.appendChild(exitGhost);
      win.setTimeout(() => exitGhost.remove?.(), 320);
    }
  };
}

function isDevStudioAvailable(ctx) {
  const c = ctx || {};
  if (c.devStudio && typeof c.devStudio.isDevEditionAvailable === 'function') {
    return Boolean(c.devStudio.isDevEditionAvailable());
  }
  return Boolean(c.opts && c.opts.api && c.opts.api.authoring && c.opts.api.authoring.previewEntry);
}

function isPlayerEditionFlag(ctx) {
  const c = ctx || {};
  if (c.devStudio && typeof c.devStudio.isPlayerEdition === 'function') {
    return Boolean(c.devStudio.isPlayerEdition());
  }
  return typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player';
}

function splitShellDefaultPages(ctx) {
  const showCreature = ctx && ctx.showDomainTabs != null
    ? Boolean(ctx.showDomainTabs)
    : Boolean(ctx && ctx.opts && typeof ctx.opts.getCreatureState === 'function');
  if (!showCreature) {
    return [{ id: 'weather', label: '天象' }];
  }
  return [
    { id: 'weather', label: '天象' },
    { id: 'creature', label: '生物' },
    { id: 'phenology', label: '现象' }
  ];
}

function splitShellResolvePages(ctx) {
  if (ctx && ctx.pageRegistry && typeof ctx.pageRegistry.getVisiblePages === 'function') {
    const list = ctx.pageRegistry.getVisiblePages(ctx);
    if (Array.isArray(list) && list.length) return list;
  }
  return splitShellDefaultPages(ctx);
}

function splitShellIsConfirmLocked(ctx) {
  if (!ctx) return false;
  if (typeof ctx.isConfirmLocked === 'function') return Boolean(ctx.isConfirmLocked());
  if (ctx.isConfirmLocked != null) return Boolean(ctx.isConfirmLocked);
  return Boolean(
    (ctx.UI && ctx.UI.codexConfirmDialog)
  );
}

function splitShellSyncMobileFiltersHeight(shell) {
  if (!shell || !shell.filtersDiv || !shell.bookSpread) return;
  const height = Number(shell.filtersDiv.offsetHeight);
  if (height > 0 && typeof shell.bookSpread.style?.setProperty === 'function') {
    shell.bookSpread.style.setProperty('--aw-mobile-filters-h', `${Math.min(220, height)}px`);
  }
}

function splitShellSetMobileDrawer(shell, open, ctx) {
  if (open) splitShellSyncMobileFiltersHeight(shell);
  const c = ctx || (shell && shell._ctx) || {};
  const UI = c.UI;
  if (UI && typeof UI === 'object') UI.codexMobileDrawerOpen = Boolean(open);
  const root = (UI && UI.codexModal) || (shell && shell._codexModal);
  if (root && typeof root.setAttribute === 'function') root.setAttribute('data-aw-mobile-drawer', open ? 'open' : 'closed');
  if (shell && shell.drawerScrim && typeof shell.drawerScrim.setAttribute === 'function') {
    shell.drawerScrim.setAttribute('aria-hidden', open ? 'false' : 'true');
  }
  const toggle = shell && shell.mobileDrawerToggle;
  if (toggle && typeof toggle.setAttribute === 'function') toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function splitShellIsEntryView(domain, UI) {
  if (domain === 'master') return false;
  if (UI && (UI.codexDevOpen || UI.codexCovenantOpen)) return false;
  return true;
}

function splitShellEntryItems(shell) {
  if (!shell || !shell.bodyDiv || typeof shell.bodyDiv.querySelectorAll !== 'function') return [];
  return Array.from(shell.bodyDiv.querySelectorAll('.aw-codex-item')).filter(item => {
    let cur = item.parentElement || item.parentNode;
    while (cur && cur !== shell.bodyDiv) {
      if (cur.classList && (cur.classList.contains('aw-codex-list') || cur.classList.contains('aw-phenology-list'))) return true;
      cur = cur.parentElement || cur.parentNode;
    }
    return false;
  });
}

function splitShellRefreshMobileBar(shell) {
  if (!shell || !shell.mobileBar) return;
  const items = splitShellEntryItems(shell);
  let selectedIndex = items.findIndex(item => item.classList && (item.classList.contains('aw-codex-item--sel') || item.getAttribute('aria-pressed') === 'true'));
  if (selectedIndex < 0) selectedIndex = items.findIndex(item => item.getAttribute('aria-current') === 'true');
  if (shell.mobileCount) shell.mobileCount.textContent = `${items.length} 条`;
  if (shell.mobilePosition) shell.mobilePosition.textContent = items.length ? `${selectedIndex >= 0 ? selectedIndex + 1 : '–'}/${items.length}` : `0/${items.length}`;
  if (shell.mobilePrev) shell.mobilePrev.disabled = items.length === 0;
  if (shell.mobileNext) shell.mobileNext.disabled = items.length === 0;
  shell._awMobileEntryCount = items.length;
  shell._awMobileSelectedIndex = selectedIndex;
}

const SPLIT_SHELL_CLOSABLE_DOMAINS = Object.freeze({
  weather: '天象',
  creature: '生物',
  phenology: '现象',
  material: '材料',
  book: '书籍'
});
const SPLIT_SHELL_TAB_DRAG_SLOP_PX = 10;
const SPLIT_SHELL_TAB_DRAG_CLOSE_THRESHOLD_PX = 28;
const SPLIT_SHELL_TAB_DRAG_MAX_PX = 140;

const SPLIT_SHELL_TEAR_THEME_VARS = Object.freeze([
  '--aw-book-page-bg',
  '--aw-book-page-deep',
  '--aw-book-jacket-solid',
  '--aw-book-brass',
  '--aw-book-brass-light',
  '--aw-book-ink',
  '--aw-book-muted',
  '--aw-book-line',
  '--aw-font-scale'
]);

function splitShellCanQuickCloseDomain(domainId, liveCtx) {
  const id = String(domainId || '');
  if (!SPLIT_SHELL_CLOSABLE_DOMAINS[id]) return false;
  const opts = liveCtx && liveCtx.opts;
  if (typeof opts?.api?.pool?.setDomainEnabled === 'function') return true;
  if (id === 'creature' && typeof opts?.setCreatureEnabled === 'function') return true;
  return false;
}

function splitShellIsDesktopTabGestureAllowed(codexModal, liveCtx, ev) {
  if (ev && ev.pointerType === 'touch') return false;
  if (codexIsNarrowViewport(codexModal, liveCtx)) return false;
  return true;
}

function splitShellReadPoolDomainEnabled(opts, domainId) {
  if (typeof opts?.api?.pool?.isDomainEnabled === 'function') {
    return opts.api.pool.isDomainEnabled(domainId) !== false;
  }
  return true;
}

function splitShellApplyDomainCloseTargets(domainId, targetDomains, liveCtx, shell, hooks) {
  const UI = liveCtx && liveCtx.UI;
  const opts = liveCtx && liveCtx.opts;
  const targets = Array.isArray(targetDomains) && targetDomains.length ? targetDomains : [domainId];
  const calls = targets.map(target => {
    if (typeof opts?.api?.pool?.setDomainEnabled === 'function') {
      return opts.api.pool.setDomainEnabled(target, false);
    }
    if (target === 'creature' && typeof opts?.setCreatureEnabled === 'function') {
      return opts.setCreatureEnabled(false);
    }
    return null;
  });
  return Promise.all(calls.map(p => Promise.resolve(p))).then(() => {
    const stillVisible = domainId === 'creature'
      ? (splitShellReadPoolDomainEnabled(opts, 'creature') || splitShellReadPoolDomainEnabled(opts, 'plant'))
      : false;
    const curDomain = (UI && UI.codexDomain) || 'weather';
    if (!stillVisible && curDomain === domainId && UI) {
      const remaining = splitShellResolvePages(liveCtx).filter(p => p && p.id !== domainId);
      const nextNonMaster = remaining.find(p => p.id !== 'master');
      UI.codexDomain = (nextNonMaster && nextNonMaster.id) || (remaining[0] && remaining[0].id) || 'master';
      if (liveCtx.pageRegistry && typeof liveCtx.pageRegistry.clearSubviews === 'function') {
        liveCtx.pageRegistry.clearSubviews();
      }
    }
    if (hooks && typeof hooks.onConfirmDone === 'function') {
      hooks.onConfirmDone({ closedTab: !stillVisible });
    }
    if (shell && typeof shell.syncTabs === 'function') shell.syncTabs(liveCtx);
    if (typeof liveCtx.renderAll === 'function') liveCtx.renderAll(true);
    else if (typeof liveCtx.renderCodexModal === 'function') liveCtx.renderCodexModal(true);
    else if (typeof liveCtx.requestRender === 'function') liveCtx.requestRender(true);
  }).catch(() => {
    if (hooks && typeof hooks.onCancel === 'function') hooks.onCancel();
  });
}

function splitShellPromptCloseDomain(domainId, liveCtx, shell, hooks = {}) {
  const id = String(domainId || '');
  const label = SPLIT_SHELL_CLOSABLE_DOMAINS[id];
  if (!label || !splitShellCanQuickCloseDomain(id, liveCtx)) return false;
  if (splitShellIsConfirmLocked(liveCtx)) return false;
  const UI = liveCtx && liveCtx.UI;
  const opts = liveCtx && liveCtx.opts;
  if (!UI) return false;
  const onCancel = typeof hooks.onCancel === 'function' ? hooks.onCancel : null;
  const onDismiss = typeof hooks.onDismiss === 'function' ? hooks.onDismiss : onCancel;

  if (id === 'creature') {
    const monsterOn = splitShellReadPoolDomainEnabled(opts, 'creature');
    const plantOn = splitShellReadPoolDomainEnabled(opts, 'plant');
    if (monsterOn && plantOn && typeof opts?.api?.pool?.setDomainEnabled === 'function') {
      openCodexConfirmDialog(UI, {
        title: '关闭生物图鉴',
        message: '「生物」书签同时包含魔物与植物，请选择要关闭的域（可单选或全选，可随时在「总控」中一键恢复）：',
        choices: [
          { value: 'creature', label: '关闭魔物图鉴', desc: '暂停魔物抽样与偶遇注入', checked: true },
          { value: 'plant', label: '关闭植物图鉴', desc: '暂停植物采样、采集与蓝灯注入', checked: true }
        ],
        acceptLabel: '确认关闭',
        cancelLabel: '取消',
        onCancel,
        onDismiss,
        onAccept: selected => {
          const picked = Array.isArray(selected) && selected.length ? selected : ['creature', 'plant'];
          splitShellApplyDomainCloseTargets('creature', picked, liveCtx, shell, hooks);
        }
      });
      return true;
    }
    const soleTarget = plantOn && !monsterOn ? 'plant' : 'creature';
    const soleLabel = soleTarget === 'plant' ? '植物' : '魔物';
    openCodexConfirmDialog(UI, {
      message: `确认关闭「${soleLabel}」图鉴？关闭后将同时隐藏「生物」右侧书签与快捷入口，并暂停该域自动唤醒与注入；可随时在「总控」中一键恢复。`,
      acceptLabel: '确认关闭',
      cancelLabel: '取消',
      onCancel,
      onDismiss,
      onAccept: () => {
        splitShellApplyDomainCloseTargets('creature', [soleTarget], liveCtx, shell, hooks);
      }
    });
    return true;
  }

  const isWeather = id === 'weather';
  const message = isWeather
    ? '确认关闭「天象」图鉴？关闭后将隐藏对应右侧书签与快捷入口。保留基础天气预报，仅关闭特殊天象与偶遇注入；可随时在「总控」中一键恢复。'
    : `确认关闭「${label}」图鉴？关闭后将隐藏对应右侧书签与快捷入口，并暂停该域自动唤醒与注入；可随时在「总控」中一键恢复。`;
  openCodexConfirmDialog(UI, {
    message,
    acceptLabel: '确认关闭',
    cancelLabel: '取消',
    onCancel,
    onDismiss,
    onAccept: () => {
      splitShellApplyDomainCloseTargets(id, [id], liveCtx, shell, hooks);
    }
  });
  return true;
}

function splitShellCreateTearStrip(codexModal, btn, domain, ownerDoc, win) {
  if (!ownerDoc || typeof ownerDoc.createElement !== 'function' || typeof btn.getBoundingClientRect !== 'function') {
    return null;
  }
  const rect = btn.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const strip = ownerDoc.createElement('div');
  const isActive = Boolean(btn.classList && btn.classList.contains('aw-chip--on'));
  strip.className = `aw-book-tab-tear-strip${isActive ? ' aw-book-tab-tear-strip--on' : ''}`;
  strip.setAttribute('data-aw-tab-tear-strip', '1');
  strip.setAttribute('data-aw-tear-domain', String(domain || ''));
  strip.setAttribute('aria-hidden', 'true');
  strip.textContent = (btn.textContent || SPLIT_SHELL_CLOSABLE_DOMAINS[domain] || '').trim();
  const s = strip.style;
  s.position = 'fixed';
  s.left = `${Math.round(rect.left)}px`;
  s.top = `${Math.round(rect.top)}px`;
  s.width = `${Math.round(rect.width)}px`;
  s.height = `${Math.round(rect.height)}px`;
  s.zIndex = String(Z_LAYER.CODEX_TAB_TEAR_STRIP);
  s.pointerEvents = 'none';
  s.transform = 'translate3d(0px, 0px, 0px) rotate(0deg)';
  try {
    const cs = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(codexModal) : null;
    if (cs) {
      SPLIT_SHELL_TEAR_THEME_VARS.forEach(prop => {
        const val = cs.getPropertyValue(prop);
        if (val) s.setProperty(prop, val.trim());
      });
    }
  } catch (e) { /* best-effort theme sync */ }
  const host = ownerDoc.body || ownerDoc.documentElement || (codexModal && codexModal.parentNode);
  if (!host || typeof host.appendChild !== 'function') return null;
  host.appendChild(strip);
  return strip;
}

function splitShellEnsureTabCloseGestures(codexModal, shell) {
  const domainTabs = shell && shell.domainTabs;
  if (!domainTabs || shell._awTabCloseGesturesBound || typeof domainTabs.addEventListener !== 'function') return;
  shell._awTabCloseGesturesBound = true;
  let activeDrag = null;
  let activeFloating = null;
  let suppressClickUntil = 0;

  const findTabButton = target => {
    let node = target;
    while (node && node !== domainTabs) {
      if (typeof node.getAttribute === 'function' && node.getAttribute('data-aw-cx-domain')) return node;
      node = node.parentNode || node.parentElement;
    }
    return null;
  };

  const clearBtnDragVisuals = btn => {
    if (!btn) return;
    if (btn.style) btn.style.transform = '';
    if (btn.classList) {
      btn.classList.remove('aw-tab-dragging');
      btn.classList.remove('aw-tab-drag-close-ready');
      btn.classList.remove('aw-tab-slot-ghost');
    }
    if (typeof btn.removeAttribute === 'function') btn.removeAttribute('data-aw-tab-dragging');
  };

  const destroyFloatingImmediate = () => {
    if (!activeFloating) return;
    const f = activeFloating;
    activeFloating = null;
    if (f.timer) {
      try { clearTimeout(f.timer); } catch (e) { /* ignore */ }
    }
    if (f.strip && typeof f.strip.remove === 'function') {
      try { f.strip.remove(); } catch (e) { /* ignore */ }
    }
    clearBtnDragVisuals(f.btn);
  };

  const settleFloating = (floatingRef, mode) => {
    if (!floatingRef || activeFloating !== floatingRef) return;
    const { strip, btn, moveX, moveY, rot } = floatingRef;
    if (!strip || typeof strip.remove !== 'function') {
      destroyFloatingImmediate();
      return;
    }
    if (floatingRef.timer) {
      try { clearTimeout(floatingRef.timer); } catch (e) { /* ignore */ }
      floatingRef.timer = null;
    }
    if (mode === 'fade') {
      if (strip.classList) {
        strip.classList.remove('is-returning');
        strip.classList.add('is-dismissing');
      }
      if (strip.style) {
        strip.style.transform = `translate3d(${(moveX + 26).toFixed(1)}px, ${(moveY + 8).toFixed(1)}px, 0px) rotate(${(rot + 6).toFixed(2)}deg)`;
        strip.style.opacity = '0';
      }
      floatingRef.timer = setTimeout(() => {
        if (activeFloating === floatingRef) destroyFloatingImmediate();
      }, 190);
      return;
    }
    if (strip.classList) {
      strip.classList.remove('is-ready-close');
      strip.classList.add('is-returning');
    }
    if (strip.style) {
      strip.style.transform = 'translate3d(0px, 0px, 0px) rotate(0deg)';
      strip.style.opacity = '1';
    }
    floatingRef.timer = setTimeout(() => {
      if (activeFloating === floatingRef) destroyFloatingImmediate();
    }, 210);
  };

  const detachDragListeners = state => {
    if (!state) return;
    const { win, onMove, onUp, onCancel } = state;
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('pointermove', onMove, true);
      win.removeEventListener('pointerup', onUp, true);
      win.removeEventListener('pointercancel', onCancel, true);
      win.removeEventListener('blur', onCancel);
    }
  };

  const cleanupActiveDrag = (keepFloating = false) => {
    if (!activeDrag) {
      if (!keepFloating) destroyFloatingImmediate();
      return;
    }
    const state = activeDrag;
    activeDrag = null;
    detachDragListeners(state);
    if (!keepFloating) {
      destroyFloatingImmediate();
      clearBtnDragVisuals(state.btn);
    }
  };

  const onDblClick = ev => {
    const liveCtx = shell._ctx || {};
    if (!splitShellIsDesktopTabGestureAllowed(codexModal, liveCtx, ev)) return;
    const btn = findTabButton(ev && ev.target);
    if (!btn) return;
    const domain = btn.getAttribute('data-aw-cx-domain');
    if (!splitShellCanQuickCloseDomain(domain, liveCtx)) return;
    if (ev && ev.preventDefault) ev.preventDefault();
    if (ev && ev.stopPropagation) ev.stopPropagation();
    destroyFloatingImmediate();
    splitShellPromptCloseDomain(domain, liveCtx, shell);
  };

  const onPointerDown = ev => {
    const liveCtx = shell._ctx || {};
    if (!ev || (ev.button != null && ev.button !== 0)) return;
    if (!splitShellIsDesktopTabGestureAllowed(codexModal, liveCtx, ev)) return;
    if (splitShellIsConfirmLocked(liveCtx)) return;
    const btn = findTabButton(ev.target);
    if (!btn) return;
    const domain = btn.getAttribute('data-aw-cx-domain');
    if (!splitShellCanQuickCloseDomain(domain, liveCtx)) return;
    cleanupActiveDrag(false);
    const ownerDoc = btn.ownerDocument || (codexModal && codexModal.ownerDocument) || null;
    const win = (ownerDoc && ownerDoc.defaultView) || (typeof window !== 'undefined' ? window : null);
    if (!win || typeof win.addEventListener !== 'function') return;
    const startX = Number(ev.clientX) || 0;
    const startY = Number(ev.clientY) || 0;
    const pointerId = ev.pointerId;
    const state = {
      btn,
      domain,
      ownerDoc,
      win,
      startX,
      startY,
      pointerId,
      dragging: false,
      lastDx: 0,
      lastDy: 0,
      moveX: 0,
      moveY: 0,
      rot: 0,
      strip: null,
      onMove: null,
      onUp: null,
      onCancel: null
    };
    state.onMove = moveEv => {
      if (!activeDrag || activeDrag !== state) return;
      if (state.pointerId != null && moveEv.pointerId != null && moveEv.pointerId !== state.pointerId) return;
      const dx = (Number(moveEv.clientX) || 0) - state.startX;
      const dy = (Number(moveEv.clientY) || 0) - state.startY;
      if (!state.dragging) {
        if (dx >= SPLIT_SHELL_TAB_DRAG_SLOP_PX && dx > Math.abs(dy) * 0.85) {
          state.dragging = true;
          if (btn.classList) btn.classList.add('aw-tab-dragging');
          if (typeof btn.setAttribute === 'function') btn.setAttribute('data-aw-tab-dragging', '1');
          const strip = splitShellCreateTearStrip(codexModal, btn, domain, ownerDoc, win);
          if (strip) {
            state.strip = strip;
            if (btn.classList) btn.classList.add('aw-tab-slot-ghost');
            activeFloating = { strip, btn, moveX: 0, moveY: 0, rot: 0, timer: null };
          }
        } else {
          return;
        }
      }
      if (moveEv.preventDefault) moveEv.preventDefault();
      state.lastDx = dx;
      state.lastDy = dy;
      const dampedX = dx <= 80 ? Math.max(-4, dx) : Math.min(SPLIT_SHELL_TAB_DRAG_MAX_PX, 80 + (dx - 80) * 0.45);
      const dampedY = Math.max(-48, Math.min(48, dy * 0.45));
      const rot = Math.max(-7, Math.min(11, dampedX * 0.08 + dampedY * 0.14));
      state.moveX = dampedX;
      state.moveY = dampedY;
      state.rot = rot;
      const ready = dx >= SPLIT_SHELL_TAB_DRAG_CLOSE_THRESHOLD_PX;
      if (state.strip && state.strip.style) {
        state.strip.style.transform = `translate3d(${dampedX.toFixed(1)}px, ${dampedY.toFixed(1)}px, 0px) rotate(${rot.toFixed(2)}deg)`;
        if (state.strip.classList) state.strip.classList.toggle('is-ready-close', ready);
        if (activeFloating && activeFloating.strip === state.strip) {
          activeFloating.moveX = dampedX;
          activeFloating.moveY = dampedY;
          activeFloating.rot = rot;
        }
      } else if (btn.style) {
        btn.style.transform = `translateX(${Math.max(0, Math.min(44, dx))}px)`;
      }
      if (btn.classList) btn.classList.toggle('aw-tab-drag-close-ready', ready);
    };
    state.onUp = upEv => {
      if (!activeDrag || activeDrag !== state) return;
      if (state.pointerId != null && upEv && upEv.pointerId != null && upEv.pointerId !== state.pointerId) return;
      const wasDragging = state.dragging;
      const upDx = (Number(upEv && upEv.clientX) || state.startX) - state.startX;
      const finalDx = Math.max(state.lastDx, upDx);
      const targetDomain = state.domain;
      const floatingRef = state.strip && activeFloating && activeFloating.strip === state.strip ? activeFloating : null;
      cleanupActiveDrag(Boolean(wasDragging && floatingRef));
      if (!wasDragging) return;
      suppressClickUntil = Date.now() + 280;
      if (finalDx >= SPLIT_SHELL_TAB_DRAG_CLOSE_THRESHOLD_PX) {
        const opened = splitShellPromptCloseDomain(targetDomain, shell._ctx || liveCtx, shell, {
          onCancel: () => {
            if (floatingRef) settleFloating(floatingRef, 'return');
            else clearBtnDragVisuals(state.btn);
          },
          onDismiss: () => {
            if (floatingRef && activeFloating === floatingRef) destroyFloatingImmediate();
            else clearBtnDragVisuals(state.btn);
          },
          onConfirmDone: ({ closedTab } = {}) => {
            if (floatingRef) settleFloating(floatingRef, closedTab ? 'fade' : 'return');
            else clearBtnDragVisuals(state.btn);
          }
        });
        if (!opened && floatingRef) settleFloating(floatingRef, 'return');
      } else if (floatingRef) {
        settleFloating(floatingRef, 'return');
      } else {
        clearBtnDragVisuals(state.btn);
      }
    };
    state.onCancel = () => {
      cleanupActiveDrag(false);
    };
    activeDrag = state;
    win.addEventListener('pointermove', state.onMove, true);
    win.addEventListener('pointerup', state.onUp, true);
    win.addEventListener('pointercancel', state.onCancel, true);
    win.addEventListener('blur', state.onCancel);
  };

  domainTabs.addEventListener('dblclick', onDblClick);
  domainTabs.addEventListener('pointerdown', onPointerDown);
  shell._awShouldSuppressTabClick = () => Date.now() < suppressClickUntil;
  shell._awCleanupTabCloseGestures = () => {
    cleanupActiveDrag(false);
    destroyFloatingImmediate();
    try { domainTabs.removeEventListener('dblclick', onDblClick); } catch (e) { /* best-effort */ }
    try { domainTabs.removeEventListener('pointerdown', onPointerDown); } catch (e) { /* best-effort */ }
    shell._awTabCloseGesturesBound = false;
    shell._awShouldSuppressTabClick = null;
  };
}

function splitShellSync(codexModal, shell, ctx) {
  shell._ctx = ctx || shell._ctx || {};
  const activeCtx = shell._ctx;
  if (codexModal) {
    syncThemeVariablesTo(codexModal, activeCtx.UI && activeCtx.UI.doc, activeCtx.host);
    const rawScale = Number(activeCtx.UI && activeCtx.UI.fontScale);
    const fontScale = Number.isFinite(rawScale) && rawScale > 0 ? Math.max(0.85, Math.min(1.25, rawScale)) : 1;
    codexModal.style?.setProperty?.('--aw-font-scale', String(fontScale));
  }
  const pages = splitShellResolvePages(activeCtx);
  const activeDomain = (activeCtx.activeDomain)
    || (activeCtx.UI && activeCtx.UI.codexDomain)
    || (pages[0] && pages[0].id)
    || 'weather';
  const locked = splitShellIsConfirmLocked(activeCtx);

  if (codexModal && typeof codexModal.setAttribute === 'function') {
    codexModal.setAttribute('data-aw-codex-domain', activeDomain);
    const UI = activeCtx.UI || {};
    if (typeof UI.codexMobileDrawerOpen !== 'boolean') UI.codexMobileDrawerOpen = false;
    const bookView = activeDomain === 'master' ? 'master' : (UI.codexDevOpen || UI.codexCovenantOpen ? 'studio' : 'spread');
    codexModal.setAttribute('data-aw-book-theme', UI.codexTheme || 'journal');
    codexModal.setAttribute('data-aw-book-view', bookView);
    if (bookView !== 'spread') splitShellSetMobileDrawer(shell, false, activeCtx);
    else codexModal.setAttribute('data-aw-mobile-drawer', UI.codexMobileDrawerOpen ? 'open' : 'closed');
  }

  const domainTabs = shell.domainTabs;
  if (domainTabs) {
    const showTabs = pages.length > 1 || Boolean(activeCtx.forceShowTabs);
    if (showTabs) {
      domainTabs.style.display = '';
      if (typeof domainTabs.setAttribute === 'function') {
        domainTabs.setAttribute('aria-label', '图鉴主区');
      }
      const tabsSig = pages.map(p => `${p.id}:${p.label || p.title || p.id}:${p.alignEnd ? 1 : 0}:${typeof p.hasRedDot === 'function' && p.hasRedDot(activeCtx) ? 1 : 0}:${splitShellCanQuickCloseDomain(p.id, activeCtx) ? 1 : 0}`).join('|');
      if (domainTabs._awTabsSig !== tabsSig) {
        domainTabs._awTabsSig = tabsSig;
        domainTabs.innerHTML = pages.map(p => {
          const redDot = typeof p.hasRedDot === 'function' && p.hasRedDot(activeCtx)
            ? '<span class="aw-red-dot" data-aw-red-dot="1"></span>' : '';
          const closable = splitShellCanQuickCloseDomain(p.id, activeCtx);
          const tabTitle = closable
            ? `${p.title || p.label || p.id}（桌面端双击或向右拖出可关闭）`
            : (p.title || p.label || p.id);
          return `<button type="button" class="aw-chip ${p.alignEnd ? 'aw-codex-domain-tab--end' : ''}" data-aw-cx-domain="${esc(p.id)}"${closable ? ' data-aw-tab-closable="1"' : ''} title="${esc(tabTitle)}">${esc(p.label || p.title || p.id)}${redDot}</button>`;
        }).join('\n');
        domainTabs.querySelectorAll('[data-aw-cx-domain]').forEach(button => {
          button.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (typeof shell._awShouldSuppressTabClick === 'function' && shell._awShouldSuppressTabClick()) return;
            const liveCtx = shell._ctx || {};
            if (splitShellIsConfirmLocked(liveCtx)) return;
            const domain = button.getAttribute('data-aw-cx-domain');
            const curDomain = liveCtx.activeDomain || (liveCtx.UI && liveCtx.UI.codexDomain) || 'weather';
            if (curDomain === domain) return;
            if (typeof liveCtx.onDomainSwitch === 'function') {
              liveCtx.onDomainSwitch(domain);
            } else if (liveCtx.UI) {
              liveCtx.UI.codexDomain = domain;
            }
          };
        });
      }
      splitShellEnsureTabCloseGestures(codexModal, shell);
      domainTabs.querySelectorAll('[data-aw-cx-domain]').forEach(button => {
        const domain = button.getAttribute('data-aw-cx-domain');
        const isActive = domain === activeDomain;
        if (button.classList && typeof button.classList.toggle === 'function') {
          button.classList.toggle('aw-chip--on', isActive);
        } else if (typeof button.setAttribute === 'function') {
          button.setAttribute('class', isActive ? 'aw-chip aw-chip--on' : 'aw-chip');
        }
        if (typeof button.setAttribute === 'function') {
          button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        }
        button.disabled = locked;
      });
    } else {
      domainTabs.style.display = 'none';
    }
  }

  if (typeof shell.refreshMobileBar === 'function') shell.refreshMobileBar();

  const bodyDiv = shell.bodyDiv;
  if (bodyDiv && bodyDiv.style) {
    const activePage = pages.find(p => p.id === activeDomain);
    if (activePage && (activePage.workbenchCols === '1fr' || activePage.id === 'master')) {
      if (typeof bodyDiv.style.setProperty === 'function') bodyDiv.style.setProperty('--aw-workbench-cols', '1fr');
    } else if (activePage && Array.isArray(activePage.splitRatio) && activePage.splitRatio.length === 2) {
      if (typeof bodyDiv.style.setProperty === 'function') {
        bodyDiv.style.setProperty('--aw-workbench-cols', `${activePage.splitRatio[0]}fr ${activePage.splitRatio[1]}fr`);
      }
    } else if (typeof bodyDiv.style.removeProperty === 'function') {
      bodyDiv.style.removeProperty('--aw-workbench-cols');
    }
  }
}

function wireCodexModalDragAndResize(codexModal, shell, doc) {
  if (!codexModal || !shell || !doc || typeof doc.addEventListener !== 'function') return;

  const isInteractiveTarget = target => {
    let cur = target;
    while (cur && cur !== codexModal && cur !== shell.headDiv && cur !== shell.domainTabs) {
      const tag = String(cur.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'A' || tag === 'LABEL') return true;
      if (cur.getAttribute && (cur.getAttribute('data-aw-cx') || cur.getAttribute('data-aw-cx-domain') || cur.getAttribute('data-aw-cx-style-menu'))) return true;
      cur = cur.parentElement || cur.parentNode;
    }
    return false;
  };

  const dragDisposers = [];
  const refreshHeaderAfterResize = () => {
    const liveCtx = shell._ctx || {};
    if (shell.headDiv) shell.headDiv._awKey = null;
    if (typeof liveCtx.renderCodexModal === 'function') liveCtx.renderCodexModal(true);
    else if (typeof liveCtx.requestRender === 'function') liveCtx.requestRender(true);
  };

  [shell.headDiv, shell.bookRibbonGrip].forEach(bar => {
    if (!bar) return;
    dragDisposers.push(bindPointerDragSession(bar, codexModal, {
      doc,
      enabled: ev => {
        const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
        return !(win && Number(win.innerWidth) > 0 && Number(win.innerWidth) < 760) && !isInteractiveTarget(ev.target);
      },
      onStart: (pt, ev, session) => {
        const UI = (shell._ctx && shell._ctx.UI) || {};
        session.startDx = Number.isFinite(UI.codexDx) ? UI.codexDx : 0;
        session.startDy = Number.isFinite(UI.codexDy) ? UI.codexDy : 0;
        session.bounds = codexOffsetBounds(codexModal, UI, doc);
        session.UI = UI;
      },
      onMove: (pt, dx, dy, ev, session) => {
        session.UI.codexDx = Math.round(Math.max(session.bounds.minDx, Math.min(session.bounds.maxDx, session.startDx + dx)));
        session.UI.codexDy = Math.round(Math.max(session.bounds.minDy, Math.min(session.bounds.maxDy, session.startDy + dy)));
        applyCodexModalTransform(codexModal, session.UI);
      },
      onEnd: () => {
        if (shell._ctx && typeof shell._ctx.savePrefs === 'function') shell._ctx.savePrefs();
      }
    }));
    bar.ondblclick = ev => {
      if (ev && isInteractiveTarget(ev.target)) return;
      const UI = (shell._ctx && shell._ctx.UI) || {};
      if (bar === shell.headDiv) {
        const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
        if (win && Number(win.innerWidth) > 0 && Number(win.innerWidth) < CODEX_NARROW_MAX_WIDTH) return;
        toggleCodexMaximize(codexModal, UI, { doc, ctx: shell._ctx });
        refreshHeaderAfterResize();
      } else {
        UI.codexDx = 0;
        UI.codexDy = 0;
        applyCodexModalTransform(codexModal, UI);
        if (shell._ctx && typeof shell._ctx.savePrefs === 'function') shell._ctx.savePrefs();
      }
    };
  });

  const onBookKeyDown = ev => {
    if (!ev || ev.key !== 'Escape') return false;
    const liveCtx = shell._ctx || {};
    const UI = liveCtx.UI || {};
    const lightbox = doc.getElementById?.('__aw_lightbox__') || doc.getElementById?.('__aw_img_lightbox__');
    if (lightbox && lightbox.style && lightbox.style.display !== 'none') return false;
    if (UI.codexMobileDrawerOpen) {
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      splitShellSetMobileDrawer(shell, false, liveCtx);
      return true;
    }
    if (UI.codexOpen && !splitShellIsConfirmLocked(liveCtx)) {
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      UI.codexOpen = false;
      UI.codexStyleMenuOpen = false;
      if (typeof liveCtx.renderToolbar === 'function') liveCtx.renderToolbar();
      if (typeof liveCtx.renderCodexModal === 'function') liveCtx.renderCodexModal(false);
      else if (typeof liveCtx.requestRender === 'function') liveCtx.requestRender(false);
      return true;
    }
    return false;
  };
  let bookKeydownBound = true;
  const cleanupBookKeydown = () => {
    if (!bookKeydownBound) return;
    bookKeydownBound = false;
    doc.removeEventListener?.('keydown', onBookKeyDown, true);
    if (shell._awCleanupBookKeydown === cleanupBookKeydown) shell._awCleanupBookKeydown = null;
    if (codexModal._awCleanupBookKeydown === cleanupBookKeydown) codexModal._awCleanupBookKeydown = null;
  };
  doc.addEventListener('keydown', onBookKeyDown, true);
  shell._awCleanupBookKeydown = cleanupBookKeydown;
  codexModal._awCleanupBookKeydown = cleanupBookKeydown;

  const bindCodexResizeHandle = (handleEl, direction) => {
    if (!handleEl) return;
    const hasE = direction.includes('e');
    const hasW = direction.includes('w');
    const hasS = direction.includes('s');
    const hasN = direction.includes('n');
    dragDisposers.push(bindPointerDragSession(handleEl, codexModal, {
      doc,
      enabled: () => {
        const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
        return !(win && Number(win.innerWidth) > 0 && Number(win.innerWidth) < CODEX_NARROW_MAX_WIDTH);
      },
      onStart: (pt, ev, session) => {
        const UI = (shell._ctx && shell._ctx.UI) || {};
        const mRect = (typeof codexModal.getBoundingClientRect === 'function') ? codexModal.getBoundingClientRect() : null;
        const viewport = codexViewportMetrics(doc);
        const startW = (mRect && mRect.width > 0) ? Math.round(mRect.width) : (Number(UI.codexW) || 760);
        const startH = (mRect && mRect.height > 0) ? Math.round(mRect.height) : (Number(UI.codexH) || 540);
        const startDx = Number.isFinite(UI.codexDx) ? UI.codexDx : 0;
        const startDy = Number.isFinite(UI.codexDy) ? UI.codexDy : 0;
        const startLeft = (mRect && mRect.width > 0)
          ? Math.round(mRect.left)
          : Math.round(viewport.left + (viewport.width - startW) / 2 + startDx);
        const startTop = (mRect && mRect.height > 0)
          ? Math.round(mRect.top)
          : Math.round(viewport.top + (viewport.height - startH) / 2 + startDy);
        const capW = codexNormalizeDesktopSize(Math.max(480, Math.floor(viewport.width - 24)), 0, Math.max(480, Math.floor(viewport.width - 24))).width;
        const capH = Math.max(340, Math.floor(viewport.height - 24));
        Object.assign(session, {
          UI,
          viewport,
          startW,
          startH,
          startLeft,
          startTop,
          startRight: startLeft + startW,
          startBottom: startTop + startH,
          capW,
          capH,
          minW: 480,
          minH: 340,
          wasMaximized: Boolean(UI.codexMaximized)
        });
      },
      onMove: (pt, dx, dy, ev, session) => {
        const vp = session.viewport;
        let nextW = session.startW;
        let nextLeft = session.startLeft;
        if (hasE) {
          const availW = Math.min(session.capW, Math.max(session.minW, Math.floor(vp.left + vp.width - 8 - session.startLeft)));
          const rawW = Math.max(session.minW, Math.min(availW, session.startW + dx));
          nextW = codexNormalizeDesktopSize(rawW, 0, availW).width;
          nextLeft = session.startLeft;
        } else if (hasW) {
          const availW = Math.min(session.capW, Math.max(session.minW, Math.floor(session.startRight - (vp.left + 8))));
          const rawW = Math.max(session.minW, Math.min(availW, session.startW - dx));
          nextW = codexNormalizeDesktopSize(rawW, 0, availW).width;
          nextLeft = session.startRight - nextW;
        } else {
          nextW = codexNormalizeDesktopSize(session.startW, 0, session.capW).width;
          nextLeft = session.startLeft;
        }

        let nextH = session.startH;
        let nextTop = session.startTop;
        if (hasS) {
          const availH = Math.min(session.capH, Math.max(session.minH, Math.floor(vp.top + vp.height - 8 - session.startTop)));
          nextH = Math.round(Math.max(session.minH, Math.min(availH, session.startH + dy)));
          nextTop = session.startTop;
        } else if (hasN) {
          const availH = Math.min(session.capH, Math.max(session.minH, Math.floor(session.startBottom - (vp.top + 8))));
          nextH = Math.round(Math.max(session.minH, Math.min(availH, session.startH - dy)));
          nextTop = session.startBottom - nextH;
        } else {
          nextH = Math.round(Math.min(session.capH, session.startH));
          nextTop = session.startTop;
        }

        session.UI.codexW = nextW;
        session.UI.codexH = nextH;
        session.UI.codexMaximized = false;
        session.UI.codexRestoreBox = null;
        session.UI.codexDx = nextLeft - Math.round(vp.left + (vp.width - nextW) / 2);
        session.UI.codexDy = nextTop - Math.round(vp.top + (vp.height - nextH) / 2);
        applyCodexModalTransform(codexModal, session.UI, { width: nextW, height: nextH });
      },
      onEnd: (session, ev) => {
        void ev;
        if (shell._ctx && typeof shell._ctx.savePrefs === 'function') shell._ctx.savePrefs();
        if (session && session.wasMaximized) refreshHeaderAfterResize();
      }
    }));
    handleEl.ondblclick = ev => {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      const UI = (shell._ctx && shell._ctx.UI) || {};
      applyCodexSizePreset(codexModal, UI, 'default', { doc, ctx: shell._ctx });
      refreshHeaderAfterResize();
    };
  };

  if (shell.resizeEdges && typeof shell.resizeEdges === 'object') {
    CODEX_RESIZE_EDGES.forEach(dir => bindCodexResizeHandle(shell.resizeEdges[dir], dir));
  }
  if (shell.resizeGrip) bindCodexResizeHandle(shell.resizeGrip, 'se');

  if (typeof codexModal.addEventListener === 'function') {
    const onModalPointerDown = ev => {
      const liveCtx = shell._ctx || {};
      const UI = liveCtx.UI || {};
      if (!UI.codexStyleMenuOpen) return;
      let cur = ev && ev.target;
      while (cur && cur !== codexModal) {
        if (cur.getAttribute && (cur.getAttribute('data-aw-cx') === 'toggle-style-menu' || cur.getAttribute('data-aw-cx-style-menu') === '1')) {
          return;
        }
        cur = cur.parentElement || cur.parentNode;
      }
      UI.codexStyleMenuOpen = false;
      refreshHeaderAfterResize();
    };
    codexModal.addEventListener('pointerdown', onModalPointerDown, true);
    shell._awCleanupStyleDismiss = () => codexModal.removeEventListener?.('pointerdown', onModalPointerDown, true);
  }

  shell._awCleanupDragSessions = () => {
    dragDisposers.splice(0).forEach(dispose => { try { dispose?.(); } catch (e) { /* best-effort gesture cleanup */ } });
  };
}

function destroyWorkbenchShell(shell) {
  if (!shell || typeof shell !== 'object') return;
  try { shell._awBookObserver?.disconnect?.(); } catch (e) { /* best-effort observer cleanup */ }
  shell._awBookObserver = null;
  try { shell._awCleanupBookKeydown?.(); } catch (e) { /* best-effort keydown cleanup */ }
  shell._awCleanupBookKeydown = null;
  try { shell._awCleanupDragSessions?.(); } catch (e) { /* best-effort drag cleanup */ }
  shell._awCleanupDragSessions = null;
  try { shell._awCleanupStyleDismiss?.(); } catch (e) { /* best-effort style popover cleanup */ }
  shell._awCleanupStyleDismiss = null;
  try { shell._awCleanupBodyClick?.(); } catch (e) { /* best-effort delegated click cleanup */ }
  shell._awCleanupBodyClick = null;
  try { shell._awCleanupTabCloseGestures?.(); } catch (e) { /* best-effort tab close gesture cleanup */ }
  shell._awCleanupTabCloseGestures = null;
  shell._awRefreshBookBar = null;
  const codexModal = shell._codexModal;
  shell._codexModal = null;
  if (codexModal && codexModal._awShell === shell) codexModal._awShell = null;
}

function ensureWorkbenchShell(codexModal, ctx) {
  if (!codexModal) return null;
  const liveCtx = ctx || {};
  const existing = codexModal._awShell;
  const hasBodyInDom = Boolean(
    existing && existing.bodyDiv && (
      existing.bodyDiv.parentElement === codexModal ||
      existing.bodyDiv.parentNode === codexModal ||
      (existing.bookSpread && (existing.bodyDiv.parentElement === existing.bookSpread || existing.bodyDiv.parentNode === existing.bookSpread)) ||
      !codexModal.querySelector ||
      codexModal.querySelector('[data-aw-codex-body="1"], .aw-codex-body, .aw-dev-shell, .aw-covenant-wrap')
    )
  );
  if (existing && existing.searchInp && existing.bodyDiv && existing.headDiv && existing.filterBtnsSpan && existing.bookCase && existing.mobileBar && hasBodyInDom) {
    renderCodexHero(codexModal, liveCtx);
    applyCodexModalTransform(codexModal, liveCtx.UI);
    splitShellSync(codexModal, existing, liveCtx);
    return existing;
  }

  const doc = codexModal.ownerDocument || liveCtx.doc || (liveCtx.UI && liveCtx.UI.doc);
  if (!doc || typeof doc.createElement !== 'function') return null;

  if (existing) destroyWorkbenchShell(existing);
  if (typeof codexModal._awCleanupBookKeydown === 'function') codexModal._awCleanupBookKeydown();
  if (typeof codexModal._awCleanupViewportClamp === 'function') codexModal._awCleanupViewportClamp();
  codexModal.innerHTML = '';

  const domainTabs = doc.createElement('div');
  domainTabs.setAttribute('class', 'aw-codex-filters aw-codex-domain-tabs');

  const headDiv = doc.createElement('div');
  headDiv.setAttribute('class', 'aw-codex-head aw-codex-head-slot');

  const tokenBarDiv = doc.createElement('div');
  tokenBarDiv.setAttribute('class', 'aw-codex-token-bar aw-codex-token-slot');
  tokenBarDiv.setAttribute('data-aw-codex-token-bar', '1');

  const filtersDiv = doc.createElement('div');
  filtersDiv.setAttribute('class', 'aw-codex-filters');

  const filterBtnsSpan = doc.createElement('div');
  filterBtnsSpan.setAttribute('class', 'aw-codex-filter-btns');
  filterBtnsSpan.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 6px;flex:0 0 auto;min-width:0;width:100%;align-items:center;';

  const searchInp = doc.createElement('input');
  searchInp.type = 'text';
  searchInp.setAttribute('class', 'aw-codex-search');
  searchInp.setAttribute('placeholder', '搜天象/关键词…');
  searchInp.setAttribute('data-aw-cx-search', '1');

  const bodyDiv = doc.createElement('div');
  bodyDiv.setAttribute('class', 'aw-codex-body');
  bodyDiv.setAttribute('data-aw-codex-body', '1');

  const bookCase = doc.createElement('div');
  bookCase.setAttribute('class', 'aw-book-case');

  const bookSpread = doc.createElement('div');
  bookSpread.setAttribute('class', 'aw-book-spread');

  const spineLine = doc.createElement('div');
  spineLine.setAttribute('class', 'aw-book-spine-line');
  spineLine.setAttribute('aria-hidden', 'true');

  const mobileBar = doc.createElement('div');
  mobileBar.setAttribute('class', 'aw-book-mobile-bar');
  mobileBar.setAttribute('data-aw-book-mobile-bar', '1');
  mobileBar.innerHTML = '<button type="button" class="aw-chip" data-aw-cx="toggle-mobile-drawer" aria-expanded="false"><span>目录</span><span class="aw-cx-cnt" data-aw-mobile-entry-count>0 条</span></button><span class="aw-book-mobile-position" data-aw-mobile-position>0/0</span><span class="aw-book-mobile-nav"><button type="button" class="aw-chip" data-aw-cx="prev-entry" aria-label="上一条">←</button><button type="button" class="aw-chip" data-aw-cx="next-entry" aria-label="下一条">→</button></span>';

  const drawerScrim = doc.createElement('div');
  drawerScrim.setAttribute('class', 'aw-book-drawer-scrim');
  drawerScrim.setAttribute('data-aw-cx', 'close-mobile-drawer');
  drawerScrim.setAttribute('aria-hidden', 'true');

  const bookRibbonGrip = doc.createElement('div');
  bookRibbonGrip.setAttribute('class', 'aw-book-ribbon-grip aw-book-ribbon');
  bookRibbonGrip.setAttribute('data-aw-book-ribbon', '1');
  bookRibbonGrip.setAttribute('title', '按住暗红书签绸带移动典籍位置 · 双击居中复位');
  bookRibbonGrip.setAttribute('aria-hidden', 'true');

  const bookFoot = doc.createElement('div');
  bookFoot.setAttribute('class', 'aw-codex-foot');
  const resizeGrip = doc.createElement('div');
  resizeGrip.setAttribute('class', 'aw-codex-resize-grip');
  resizeGrip.setAttribute('data-aw-codex-resize', '1');
  resizeGrip.setAttribute('title', '按住拖拽调整图鉴/通用制作台窗口大小 · 双击还原默认尺寸');
  resizeGrip.innerHTML = renderUiIcon('resize_se', 12);
  bookFoot.appendChild(resizeGrip);

  const resizeEdges = {};
  CODEX_RESIZE_EDGES.forEach(dir => {
    const edgeEl = doc.createElement('div');
    edgeEl.setAttribute('class', `aw-codex-resize-edge aw-codex-resize-edge--${dir}`);
    edgeEl.setAttribute('data-aw-codex-edge', dir);
    edgeEl.setAttribute('title', '按住拖拽缩放图鉴窗口 · 双击还原默认尺寸');
    edgeEl.setAttribute('aria-hidden', 'true');
    resizeEdges[dir] = edgeEl;
  });

  let composing = false;
  const shell = {
    domainTabs,
    headDiv,
    tokenBarDiv,
    filtersDiv,
    filterBtnsSpan,
    searchInp,
    bodyDiv,
    bookCase,
    bookSpread,
    spineLine,
    mobileBar,
    drawerScrim,
    bookRibbonGrip,
    resizeGrip,
    resizeEdges,
    composing: false,
    isComposing: () => composing,
    syncTabs: nextCtx => splitShellSync(codexModal, shell, nextCtx || shell._ctx),
    refreshMobileBar: () => splitShellRefreshMobileBar(shell),
    _ctx: liveCtx
  };

  function dispatchSearch() {
    const curCtx = shell._ctx || {};
    if (splitShellIsConfirmLocked(curCtx)) return;
    const val = searchInp.value || '';
    if (typeof curCtx.onSearchInput === 'function') {
      curCtx.onSearchInput(val, shell);
      return;
    }
    if (curCtx.UI) {
      if (curCtx.UI.codexDomain === 'creature' && curCtx.UI.creatureCodex) {
        curCtx.UI.creatureCodex.search = val;
      } else {
        curCtx.UI.codexSearch = val;
      }
    }
  }

  searchInp.addEventListener?.('compositionstart', () => {
    composing = true;
    shell.composing = true;
  });
  searchInp.addEventListener?.('compositionend', () => {
    composing = false;
    shell.composing = false;
    dispatchSearch();
  });
  searchInp.oninput = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (composing || (ev && ev.isComposing)) return;
    dispatchSearch();
  };
  ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt => {
    searchInp.addEventListener?.(evt, ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    });
  });

  filtersDiv.appendChild(filterBtnsSpan);
  filtersDiv.appendChild(searchInp);

  bookCase.appendChild(headDiv);
  bookCase.appendChild(tokenBarDiv);
  bookCase.appendChild(mobileBar);
  bookSpread.appendChild(filtersDiv);
  bookSpread.appendChild(bodyDiv);
  bookSpread.appendChild(spineLine);
  bookSpread.appendChild(drawerScrim);
  bookCase.appendChild(bookSpread);
  bookCase.appendChild(bookFoot);
  CODEX_RESIZE_EDGES.forEach(dir => {
    if (resizeEdges[dir]) bookCase.appendChild(resizeEdges[dir]);
  });

  codexModal.appendChild(bookCase);
  codexModal.appendChild(domainTabs);
  codexModal.appendChild(bookRibbonGrip);

  const mobileDrawerToggle = mobileBar.querySelector('[data-aw-cx="toggle-mobile-drawer"]');
  const mobilePrev = mobileBar.querySelector('[data-aw-cx="prev-entry"]');
  const mobileNext = mobileBar.querySelector('[data-aw-cx="next-entry"]');
  shell.mobileDrawerToggle = mobileDrawerToggle;
  shell.mobileCount = mobileBar.querySelector('[data-aw-mobile-entry-count]');
  shell.mobilePosition = mobileBar.querySelector('[data-aw-mobile-position]');
  shell.mobilePrev = mobilePrev;
  shell.mobileNext = mobileNext;

  if (mobileDrawerToggle) mobileDrawerToggle.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const UI = liveCtx.UI || {};
    splitShellSetMobileDrawer(shell, !UI.codexMobileDrawerOpen, liveCtx);
    shell.refreshMobileBar();
  };
  if (drawerScrim) drawerScrim.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    splitShellSetMobileDrawer(shell, false, liveCtx);
  };

  const moveMobileSelection = direction => {
    const items = splitShellEntryItems(shell);
    if (!items.length) return;
    shell.refreshMobileBar();
    const current = Number.isInteger(shell._awMobileSelectedIndex) ? shell._awMobileSelectedIndex : -1;
    const nextIndex = current < 0
      ? (direction > 0 ? 0 : items.length - 1)
      : Math.max(0, Math.min(items.length - 1, current + direction));
    const item = items[nextIndex];
    if (item && typeof item.onclick === 'function') item.onclick({ stopPropagation() {} });
    else if (item && typeof item.click === 'function') item.click();
    splitShellSetMobileDrawer(shell, false, liveCtx);
    shell.refreshMobileBar();
  };
  if (mobilePrev) mobilePrev.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); moveMobileSelection(-1); };
  if (mobileNext) mobileNext.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); moveMobileSelection(1); };

  if (typeof bodyDiv.addEventListener === 'function') {
    const onBodyClick = ev => {
      let cur = ev && ev.target;
      let item = null;
      while (cur && cur !== bodyDiv) {
        if (cur.classList && cur.classList.contains('aw-codex-item')) { item = cur; break; }
        cur = cur.parentElement || cur.parentNode;
      }
      if (!item) return;
      const UI = liveCtx.UI || {};
      if (UI.codexMobileDrawerOpen) splitShellSetMobileDrawer(shell, false, liveCtx);
      const reader = bodyDiv.querySelector('.aw-codex-reader');
      const win = doc.defaultView;
      if (reader && win && typeof win.setTimeout === 'function') win.setTimeout(() => { reader.scrollTop = 0; }, 0);
    };
    bodyDiv.addEventListener('click', onBodyClick, true);
    shell._awCleanupBodyClick = () => bodyDiv.removeEventListener?.('click', onBodyClick, true);
  }

  const refreshAfterPageRender = mutations => {
    if (Array.isArray(mutations) && mutations.length > 0 && mutations.every(mutation => (
      mutation && mutation.type === 'attributes' &&
      mutation.target && mutation.target.classList &&
      mutation.target.classList.contains('aw-codex-item')
    ))) return;
    shell.refreshMobileBar();
    const UI = liveCtx.UI || {};
    const win = doc.defaultView;
    const narrow = typeof win?.matchMedia === 'function' && win.matchMedia('(max-width: 759px)').matches;
    if (narrow && splitShellIsEntryView(UI.codexDomain, UI) && (shell._awMobileEntryCount === 0 || shell._awMobileSelectedIndex < 0)) {
      splitShellSetMobileDrawer(shell, true, liveCtx);
    }
  };
  if (typeof doc.defaultView?.MutationObserver === 'function') {
    shell._awBookObserver = new doc.defaultView.MutationObserver(refreshAfterPageRender);
    shell._awBookObserver.observe(bodyDiv, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed', 'aria-current'] });
  }
  shell._awRefreshBookBar = refreshAfterPageRender;

  shell._codexModal = codexModal;
  codexModal._awShell = shell;
  renderCodexHero(codexModal, liveCtx);
  applyCodexModalTransform(codexModal, liveCtx.UI);
  wireCodexModalDragAndResize(codexModal, shell, doc);
  splitShellSync(codexModal, shell, liveCtx);
  return shell;
}

function updateWorkbenchShellHeader(shell, headerCfg) {
  if (!shell || !shell.headDiv || !headerCfg) return false;
  const headDiv = shell.headDiv;
  const c = headerCfg.ctx || shell._ctx || {};
  const UI = c.UI || {};
  const opts = c.opts || {};
  const api = opts.api;
  const useShared = Boolean(
    headerCfg.sharedActions ||
    headerCfg.pageActionsHtml !== undefined ||
    headerCfg.browseToggle ||
    headerCfg.includeDevToggle ||
    headerCfg.includeStyleMenu
  );
  const isDev = headerCfg.isDev != null ? Boolean(headerCfg.isDev) : isDevStudioAvailable(c);
  const isPlayer = headerCfg.isPlayer != null ? Boolean(headerCfg.isPlayer) : isPlayerEditionFlag(c);
  if (!isDev && UI) {
    UI.codexDevOpen = false;
    UI.codexCovenantOpen = false;
  }
  const inStudio = Boolean(UI.codexDevOpen || UI.codexCovenantOpen);
  const effectiveKey = headerCfg.headKey != null
    ? (useShared
      ? `${headerCfg.headKey}|shared:${UI.codexTheme || 'journal'}|${Boolean(UI.codexStyleMenuOpen)}|${inStudio}|${isDev}|browse:${Boolean(headerCfg.browseToggle && headerCfg.browseToggle.pressed)}|max:${Boolean(UI.codexMaximized)}|sz:${UI.codexW || 0}x${UI.codexH || 0}|fs:${UI.fontScale || 1}`
      : String(headerCfg.headKey))
    : null;

  if (effectiveKey != null && !headerCfg.force && headDiv._awKey === effectiveKey) {
    return false;
  }
  if (effectiveKey != null) headDiv._awKey = effectiveKey;

  const triggerRender = (force = true) => {
    if (typeof headerCfg.onRender === 'function') headerCfg.onRender(force);
    else if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
    else if (typeof c.requestRender === 'function') c.requestRender(force);
  };
  const isLocked = typeof headerCfg.isLocked === 'function'
    ? headerCfg.isLocked
    : () => splitShellIsConfirmLocked(c);

  if (typeof headerCfg.html === 'string' && !inStudio) {
    headDiv.innerHTML = headerCfg.html;
  } else if (useShared) {
    const showDevBtn = headerCfg.includeDevToggle === true || (isDev && headerCfg.includeDevToggle !== false);
    const showStyleMenu = headerCfg.includeStyleMenu !== false;
    const devBtnHtml = showDevBtn
      ? `<button type="button" class="aw-chip ${inStudio ? 'aw-chip--on' : ''}" data-aw-cx="toggle-dev" title="通用制作台：可视化创作天象/魔物/现象/自定义域词条并写入世界书">${inStudio ? '返回图鉴' : '通用制作台'}</button>`
      : '';
    const themeChips = CODEX_THEMES.map(([tid, lbl]) =>
      `<button type="button" class="aw-chip ${(UI.codexTheme || 'journal') === tid ? 'aw-chip--on' : ''}" data-aw-cx="theme-${tid}">${lbl}</button>`
    ).join('');
    const curPresetId = codexResolveSizePresetId(UI);
    const sizeChips = CODEX_SIZE_PRESETS.map(p =>
      `<button type="button" class="aw-chip ${p.id !== 'center' && curPresetId === p.id ? 'aw-chip--on' : ''}" data-aw-cx="size-${p.id}">${p.label}</button>`
    ).join('');
    const curFs = Number.isFinite(UI.fontScale) ? UI.fontScale : 1;
    const fscaleChips = CODEX_FONT_SCALE_PRESETS.map(([sc, lbl]) =>
      `<button type="button" class="aw-chip ${isCodexFontScalePresetMatch(curFs, sc) ? 'aw-chip--on' : ''}" data-aw-cx="fscale-${sc}">${lbl}</button>`
    ).join('');
    const styleMenuBtnHtml = showStyleMenu
      ? `<div class="aw-codex-pop-wrap"><button type="button" class="aw-chip ${UI.codexStyleMenuOpen ? 'aw-chip--on' : ''}" data-aw-cx="toggle-style-menu" title="切换图鉴排版、窗口尺寸与阅读字号">样式 ▾</button></div>`
      : '';
    const styleMenuPopHtml = showStyleMenu && UI.codexStyleMenuOpen
      ? `<div class="aw-codex-pop-menu" data-aw-cx-style-menu="1">
          <div class="aw-codex-pop-row"><span class="aw-codex-pop-lbl">排版</span><span class="aw-codex-pop-btns">${themeChips}</span></div>
          <div class="aw-codex-pop-row aw-codex-pop-row--desktop"><span class="aw-codex-pop-lbl">窗体</span><span class="aw-codex-pop-btns">${sizeChips}</span></div>
          <div class="aw-codex-pop-row"><span class="aw-codex-pop-lbl">字号</span><span class="aw-codex-pop-btns">${fscaleChips}</span></div>
        </div>`
      : '';
    const browseToggle = headerCfg.browseToggle || null;
    const browseToggleHtml = browseToggle
      ? `<button type="button" class="aw-chip ${browseToggle.pressed ? 'aw-chip--on' : ''}" data-aw-cx="toggle-browse-all" ${browseToggle.dataAttribute || ''} aria-pressed="${browseToggle.pressed ? 'true' : 'false'}" title="${esc(browseToggle.title || '开启全览后完整查阅全部资料，不写入聊天变量或故事正文')}">全览</button>`
      : '';
    const pageActionsHtml = headerCfg.pageActionsHtml || '';
    const maxBtnTitle = UI.codexMaximized ? '还原窗口尺寸（亦可双击顶栏空白处）' : '展开大窗铺满视野（亦可双击顶栏空白处）';
    const maxBtnHtml = `<button type="button" class="aw-close-btn aw-codex-max-btn" data-aw-cx="toggle-maximize" aria-pressed="${UI.codexMaximized ? 'true' : 'false'}" aria-label="${UI.codexMaximized ? '还原图鉴窗口' : '展开图鉴大窗'}" title="${maxBtnTitle}">${renderUiIcon(UI.codexMaximized ? 'codex_restore' : 'codex_expand', 13)}</button>`;
    const closeAria = headerCfg.closeAriaLabel || '关闭图鉴';
    const closeBtnHtml = `<button type="button" class="aw-close-btn" data-aw-cx="close" data-aw-cx-act="close" aria-label="${esc(closeAria)}">×</button>`;
    const wrapCls = headerCfg.actionsWrapClass ? ` class="${esc(headerCfg.actionsWrapClass)}"` : ' class="aw-codex-head-actions"';
    headDiv.innerHTML = `${headerCfg.titleHtml || ''}<div${wrapCls} style="display:flex;align-items:center;gap:5px;flex-wrap:wrap"><button type="button" class="aw-chip" data-aw-cx="replay-hero" title="重温 2.0.0 开场扉页">重温扉页</button>${devBtnHtml}${styleMenuBtnHtml}${browseToggleHtml}${pageActionsHtml}${maxBtnHtml}${closeBtnHtml}</div>${styleMenuPopHtml}`;
  } else {
    headDiv.innerHTML = `${headerCfg.titleHtml || ''}${headerCfg.actionsHtml || ''}`;
  }

  const replayHero = headDiv.querySelector('[data-aw-cx="replay-hero"]');
  if (replayHero && UI.codexModal) replayHero.onclick = ev => { ev?.stopPropagation?.(); renderCodexHero(UI.codexModal, c, true); };

  const closeSel = headerCfg.closeSelector || '[data-aw-cx="close"], [data-aw-cx-act="close"]';
  const closeBtn = headDiv.querySelector ? headDiv.querySelector(closeSel) : null;
  if (closeBtn) {
    closeBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (isLocked()) return;
      if (typeof headerCfg.onClose === 'function') {
        headerCfg.onClose(ev);
        return;
      }
      UI.codexOpen = false;
      UI.codexStyleMenuOpen = false;
      UI.codexTierMenuOpen = false;
      UI.codexPrefMenuOpen = false;
      if (typeof c.renderToolbar === 'function') c.renderToolbar();
      triggerRender(false);
    };
  }

  if (useShared && headDiv.querySelector) {
    const togBrowse = headDiv.querySelector('[data-aw-cx="toggle-browse-all"]');
    if (togBrowse && headerCfg.browseToggle) {
      togBrowse.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked()) return;
        if (typeof headerCfg.browseToggle.onToggle === 'function') headerCfg.browseToggle.onToggle(ev, togBrowse);
        else {
          UI.codexBrowseAll = !UI.codexBrowseAll;
          triggerRender(true);
        }
      };
    }
    const togMax = headDiv.querySelector('[data-aw-cx="toggle-maximize"]');
    if (togMax) {
      togMax.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked()) return;
        const modal = shell._codexModal || UI.codexModal;
        toggleCodexMaximize(modal, UI, { ctx: c });
        triggerRender(true);
      };
    }
    const togStyle = headDiv.querySelector('[data-aw-cx="toggle-style-menu"]');
    if (togStyle) {
      togStyle.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked()) return;
        UI.codexStyleMenuOpen = !UI.codexStyleMenuOpen;
        triggerRender(true);
      };
    }
    if (headDiv.querySelectorAll) {
      headDiv.querySelectorAll('[data-aw-cx^="theme-"]').forEach(tb => {
        tb.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (isLocked()) return;
          const tid = tb.getAttribute('data-aw-cx').slice(6);
          if (tid) {
            UI.codexTheme = tid;
            UI.codexStyleMenuOpen = false;
            if (typeof c.savePrefs === 'function') c.savePrefs();
            if (api && api.store && typeof api.store.patchPrefs === 'function') {
              api.store.patchPrefs({ codexTheme: tid });
            }
            triggerRender(true);
          }
        };
      });
      headDiv.querySelectorAll('[data-aw-cx^="size-"]').forEach(sb => {
        sb.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (isLocked()) return;
          const pid = sb.getAttribute('data-aw-cx').slice(5);
          if (pid) {
            const modal = shell._codexModal || UI.codexModal;
            applyCodexSizePreset(modal, UI, pid, { ctx: c });
            triggerRender(true);
          }
        };
      });
      headDiv.querySelectorAll('[data-aw-cx^="fscale-"]').forEach(fb => {
        fb.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (isLocked()) return;
          const sc = Number(fb.getAttribute('data-aw-cx').slice(7));
          if (Number.isFinite(sc)) {
            const modal = shell._codexModal || UI.codexModal;
            applyCodexFontScale(modal, UI, sc, { ctx: c });
            triggerRender(true);
          }
        };
      });
    }
    const togDev = headDiv.querySelector('[data-aw-cx="toggle-dev"]');
    if (togDev) {
      togDev.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isLocked()) return;
        UI.codexStyleMenuOpen = false;
        if (UI.codexDevOpen || UI.codexCovenantOpen) {
          if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
            c.pageRegistry.clearSubviews();
          } else {
            UI.codexDevOpen = false;
            UI.codexCovenantOpen = false;
          }
          if (UI.codexModal) UI.codexModal._awKey = null;
          shell._awCodexSelectionCache = null;
          shell._awCreatureSelectionCache = null;
        } else {
          const activeDomainId = UI.codexDomain || headerCfg.domainId || 'weather';
          const activePage = c.pageRegistry && typeof c.pageRegistry.getPage === 'function'
            ? c.pageRegistry.getPage(activeDomainId)
            : null;
          const activePageState = c.pageRegistry && typeof c.pageRegistry.getPageState === 'function'
            ? c.pageRegistry.getPageState(activeDomainId)
            : null;
          const targetDomain = (typeof headerCfg.resolveStudioDomain === 'function' && headerCfg.resolveStudioDomain(activePageState, c))
            || (activePage && typeof activePage.resolveStudioDomain === 'function' && activePage.resolveStudioDomain(activePageState, c))
            || activeDomainId;
          UI.devActiveDomain = targetDomain;
          const signedForVer = typeof isCovenantSignedForCurrentVersion === 'function'
            ? isCovenantSignedForCurrentVersion(UI)
            : Boolean(UI.covenantSigned);
          if (isPlayer && !signedForVer) {
            UI.covenantSigned = false;
            const covClauses = (c.devStudio && typeof c.devStudio.getCovenantClauses === 'function' ? c.devStudio.getCovenantClauses() : null) || (c.opts && c.opts.api && c.opts.api.authoring && typeof c.opts.api.authoring.getMeta === 'function' ? (c.opts.api.authoring.getMeta() || {}).COVENANT_CLAUSES : null) || [];
            UI._covChecks = Array.isArray(covClauses) ? covClauses.map(() => false) : [];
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
        }
        triggerRender(true);
      };
    }
  }
  return true;
}

function renderStudioSubviewIfActive(shell, ctx, extraOpts) {
  const c = ctx || (shell && shell._ctx) || {};
  const UI = c.UI || {};
  const devStudio = c.devStudio || null;
  const isDev = isDevStudioAvailable(c);
  if (!isDev || !devStudio) return false;
  const inStudio = Boolean(UI.codexDevOpen || UI.codexCovenantOpen);
  if (shell && shell.filtersDiv && shell.filtersDiv.style) {
    shell.filtersDiv.style.display = inStudio ? 'none' : 'flex';
  }
  if (!inStudio) return false;
  if (UI.codexModal) UI.codexModal._awKey = null;
  if (shell) {
    shell._awCodexSelectionCache = null;
    shell._awCreatureSelectionCache = null;
  }
  const cm = UI.codexModal || shell;
  if (UI.codexCovenantOpen && typeof devStudio.renderCovenantSubview === 'function') {
    devStudio.renderCovenantSubview(cm, shell);
    return true;
  }
  if (UI.codexDevOpen && typeof devStudio.renderDevStudioPane === 'function') {
    devStudio.renderDevStudioPane(cm, shell, {
      fromPageRender: true,
      forceRebuild: Boolean(extraOpts && extraOpts.forceRebuild)
    });
    return true;
  }
  return false;
}

function renderEditEntryBtnHtml(ctx, cfg) {
  if (!isDevStudioAvailable(ctx)) return '';
  const spec = cfg || {};
  const domain = spec.domain || (ctx && ctx.UI && ctx.UI.codexDomain) || 'weather';
  const label = spec.label || '编辑此条';
  const title = spec.title || '在通用制作台中打开并编辑此词条';
  return `<button type="button" class="aw-chip" data-aw-cx="edit-entry" data-aw-edit-domain="${esc(domain)}" title="${esc(title)}">${esc(label)}</button>`;
}

function bindDetailEditEntryAction(containerEl, ctx, cfg) {
  if (!containerEl || typeof containerEl.querySelector !== 'function') return;
  const c = ctx || {};
  const spec = cfg || {};
  const btn = containerEl.querySelector('[data-aw-cx="edit-entry"]');
  if (!btn) return;
  btn.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (splitShellIsConfirmLocked(c)) return;
    const domain = spec.domain || btn.getAttribute('data-aw-edit-domain') || (c.UI && c.UI.codexDomain) || 'weather';
    const entryId = spec.entryId != null ? spec.entryId : (btn.getAttribute('data-aw-edit-id') || '');
    const devStudio = c.devStudio || null;
    if (devStudio && typeof devStudio.openAndLoadEntry === 'function') {
      devStudio.openAndLoadEntry(domain, spec.entry || entryId);
      return;
    }
    if (c.UI) {
      c.UI.devActiveDomain = domain;
      c.UI.codexDevOpen = true;
    }
    if (typeof spec.onRender === 'function') spec.onRender(true);
    else if (typeof c.renderCodexModal === 'function') c.renderCodexModal(true);
    else if (typeof c.requestRender === 'function') c.requestRender(true);
  };
}

module.exports = {
  ensureWorkbenchShell,
  destroyWorkbenchShell,
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction,
  renderCodexHero,
  codexOffsetBounds,
  applyCodexModalTransform,
  applyCodexViewportPosition,
  codexIsNarrowViewport,
  codexEnforceFullscreen,
  applyCodexSizePreset,
  toggleCodexMaximize,
  applyCodexFontScale,
  isCodexFontScalePresetMatch,
  CODEX_FONT_SCALE_PRESETS
};
