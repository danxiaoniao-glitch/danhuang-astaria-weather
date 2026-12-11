const { esc, isCovenantSignedForCurrentVersion, getUiStorage } = require('../host/domUtils');
const { syncThemeVariablesTo } = require('../host/docBridge');
const { bindPointerDragSession } = require('../host/gestureKit');
const { COVENANT_CLAUSES } = require('../../catalog/authoringCatalog');
const { renderUiIcon } = require('../../icons');

const CODEX_THEMES = [
  ['journal', '手札'],
  ['parchment', '卷轴'],
  ['archive', '星穹'],
  ['minimal', '纯文']
];

const CODEX_SIZE_PRESETS = [
  { id: 'default', label: '标准', width: null, height: null },
  { id: 'wide', label: '宽屏', width: 1040, height: 700 },
  { id: 'large', label: '巨幅', width: 1280, height: 840 },
  { id: 'max', label: '铺满', width: 'max', height: 'max' },
  { id: 'center', label: '居中', width: 'keep', height: 'keep' }
];

const CODEX_FONT_SCALE_PRESETS = [
  [0.9, '小'],
  [1, '标准'],
  [1.12, '大'],
  [1.25, '特大']
];

const CODEX_RESIZE_EDGES = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];

const CODEX_HERO_SEEN_KEY = 'aw_codex_hero_seen_v2_0_0';
const CODEX_NARROW_MAX_WIDTH = 760;
const CODEX_NARROW_INLINE_VARS = [
  '--aw-codex-w', '--aw-codex-h', '--aw-codex-dx', '--aw-codex-dy',
  '--aw-codex-left', '--aw-codex-top', '--aw-codex-transform'
];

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
      const tabsSig = pages.map(p => `${p.id}:${p.label || p.title || p.id}:${p.alignEnd ? 1 : 0}:${typeof p.hasRedDot === 'function' && p.hasRedDot(activeCtx) ? 1 : 0}`).join('|');
      if (domainTabs._awTabsSig !== tabsSig) {
        domainTabs._awTabsSig = tabsSig;
        domainTabs.innerHTML = pages.map(p => {
          const redDot = typeof p.hasRedDot === 'function' && p.hasRedDot(activeCtx)
            ? '<span class="aw-red-dot" data-aw-red-dot="1"></span>' : '';
          return `<button type="button" class="aw-chip ${p.alignEnd ? 'aw-codex-domain-tab--end' : ''}" data-aw-cx-domain="${esc(p.id)}">${esc(p.label || p.title || p.id)}${redDot}</button>`;
        }).join('\n');
        domainTabs.querySelectorAll('[data-aw-cx-domain]').forEach(button => {
          button.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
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

function codexViewportMetrics(doc) {
  const win = doc && doc.defaultView;
  const vv = win && win.visualViewport;
  const width = Number(vv && vv.width) > 0 ? Number(vv.width) : (Number(doc?.documentElement?.clientWidth || win?.innerWidth) || 1200);
  const height = Number(vv && vv.height) > 0 ? Number(vv.height) : (Number(doc?.documentElement?.clientHeight || win?.innerHeight) || 800);
  return { width, height, left: Number(vv && vv.offsetLeft) || 0, top: Number(vv && vv.offsetTop) || 0 };
}

function codexNormalizeDesktopSize(width, height, maxWidth) {
  let normalizedWidth = Math.round(width);
  let normalizedHeight = Math.round(height);
  if (Number.isFinite(maxWidth) && maxWidth > 0 && normalizedWidth > maxWidth) normalizedWidth = Math.floor(maxWidth);
  // Desktop shell geometry subtracts an even 44px (28px ribbon rail + 16px case padding/border).
  // Keeping the outer width even therefore keeps the spread and both 1fr pages on integer edges.
  if (normalizedWidth % 2 !== 0) {
    normalizedWidth += (Number.isFinite(maxWidth) && maxWidth > 0 && normalizedWidth + 1 > maxWidth) ? -1 : 1;
  }
  return { width: normalizedWidth, height: normalizedHeight };
}

function codexOffsetBounds(codexModal, UI, doc, sizeOverride) {
  const viewport = codexViewportMetrics(doc);
  const maxAllowedW = viewport.width > 0 ? Math.max(320, Math.floor(viewport.width - 24)) : 0;
  const rect = typeof codexModal?.getBoundingClientRect === 'function' ? codexModal.getBoundingClientRect() : null;
  const width = sizeOverride && sizeOverride.width > 0 ? sizeOverride.width : (Number(UI?.codexW) > 0 ? Number(UI.codexW) : (rect && rect.width > 0 ? rect.width : Math.min(820, maxAllowedW || 820)));
  const height = sizeOverride && sizeOverride.height > 0 ? sizeOverride.height : (Number(UI?.codexH) > 0 ? Number(UI.codexH) : (rect && rect.height > 0 ? rect.height : Math.min(580, Math.max(260, viewport.height - 24))));
  const size = codexNormalizeDesktopSize(width, height, maxAllowedW);
  const baseLeft = viewport.left + (viewport.width - size.width) / 2;
  const baseTop = viewport.top + (viewport.height - size.height) / 2;
  return {
    viewport, width: size.width, height: size.height,
    minDx: viewport.left + 8 - baseLeft,
    maxDx: viewport.left + viewport.width - 8 - baseLeft - size.width,
    minDy: viewport.top + 8 - baseTop,
    maxDy: viewport.top + viewport.height - 8 - baseTop - size.height
  };
}

function codexViewportWidthCandidates(doc, UI) {
  const widths = [];
  const push = value => {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) widths.push(n);
  };
  const win = doc && doc.defaultView;
  const pushWin = w => {
    try { push(w && w.visualViewport && w.visualViewport.width); } catch (e) { /* ignore */ }
    try { push(w && w.innerWidth); } catch (e) { /* ignore */ }
    try { push(w && w.document && w.document.documentElement && w.document.documentElement.clientWidth); } catch (e) { /* ignore */ }
    try { push(w && w.screen && w.screen.width); } catch (e) { /* ignore */ }
  };
  try { push(doc && doc.documentElement && doc.documentElement.clientWidth); } catch (e) { /* ignore */ }
  pushWin(win);
  try {
    const topWin = win && win.top;
    if (topWin && topWin !== win) pushWin(topWin);
  } catch (e) { /* cross-origin */ }
  try {
    const mapWin = UI && UI.doc && UI.doc.defaultView;
    if (mapWin && mapWin !== win) pushWin(mapWin);
  } catch (e) { /* cross-origin */ }
  try {
    const hostWin = UI && UI.host && (UI.host.top || UI.host);
    if (hostWin && hostWin !== win && typeof hostWin === 'object') pushWin(hostWin);
  } catch (e) { /* cross-origin */ }
  return widths;
}

function codexIsNarrowViewport(codexModal, UI) {
  const doc = codexModal && codexModal.ownerDocument;
  const win = doc && doc.defaultView;
  const widths = codexViewportWidthCandidates(doc, UI);
  const minWidth = widths.length ? Math.min.apply(null, widths) : 0;
  if (minWidth > 0 && minWidth < CODEX_NARROW_MAX_WIDTH) return true;
  if (!widths.length) {
    try {
      if (win && typeof win.matchMedia === 'function' && win.matchMedia('(max-width: 759px)').matches === true) return true;
    } catch (e) { /* ignore */ }
    return false;
  }
  // A cached desktop size that cannot fit the current viewport must never be honoured:
  // it is what pushes the book out of the screen when a phone inherits desktop residue.
  try {
    const metrics = codexViewportMetrics(doc);
    const w = Number(UI && UI.codexW) > 0 ? Number(UI.codexW) : Math.min(820, Math.max(320, metrics.width - 24));
    const h = Number(UI && UI.codexH) > 0 ? Number(UI.codexH) : Math.min(580, Math.max(260, metrics.height - 24));
    if (metrics.width > 0 && metrics.height > 0 && (w > metrics.width - 16 || h > metrics.height - 16)) return true;
  } catch (e) { /* ignore */ }
  return false;
}

function codexSyncNarrowFlags(codexModal, UI) {
  if (!codexModal || typeof codexModal.setAttribute !== 'function') return false;
  const narrow = codexIsNarrowViewport(codexModal, UI);
  if (narrow) {
    codexModal.setAttribute('data-aw-narrow', '1');
    codexModal.setAttribute('data-aw-mobile', '1');
  } else {
    if (typeof codexModal.removeAttribute === 'function') {
      codexModal.removeAttribute('data-aw-narrow');
      codexModal.removeAttribute('data-aw-mobile');
    } else {
      codexModal.setAttribute('data-aw-narrow', '0');
      codexModal.setAttribute('data-aw-mobile', '0');
    }
    if (typeof codexModal.removeAttribute === 'function') codexModal.removeAttribute('data-aw-fs-fallback');
    else codexModal.setAttribute('data-aw-fs-fallback', '0');
  }
  return narrow;
}

function codexViewportSize(doc) {
  const win = doc && doc.defaultView;
  const vv = win && win.visualViewport;
  const width = Number(vv && vv.width) > 0 ? Number(vv.width) : (Number(doc?.documentElement?.clientWidth || win?.innerWidth) || 0);
  const height = Number(vv && vv.height) > 0 ? Number(vv.height) : (Number(doc?.documentElement?.clientHeight || win?.innerHeight) || 0);
  return { width, height, win, vv };
}

// Narrow mode asks CSS for a full-viewport frame. If position:fixed is defeated
// (transformed ancestor, scrolled layout viewport, zoomed visual viewport) the frame
// silently lands somewhere else, so measure it and repair it in page coordinates.
function codexEnforceFullscreen(codexModal) {
  if (!codexModal || typeof codexModal.getBoundingClientRect !== 'function') return false;
  const doc = codexModal.ownerDocument;
  const { width, height, win, vv } = codexViewportSize(doc);
  if (!win || !width || !height) return false;
  let rect = null;
  try { rect = codexModal.getBoundingClientRect(); } catch (e) { return false; }
  if (!rect || (rect.width === 0 && rect.height === 0)) return false;
  const right = Number.isFinite(rect.right) ? rect.right : rect.left + rect.width;
  const bottom = Number.isFinite(rect.bottom) ? rect.bottom : rect.top + rect.height;
  const covers = rect.left <= 1 && rect.top <= 1 && right >= width - 1 && right <= width + 1 && bottom >= height - 1 && bottom <= height + 1;
  const style = codexModal.style;
  const setVar = (key, value) => {
    if (style && typeof style.setProperty === 'function') style.setProperty(key, value);
  };
  const clearVar = key => {
    if (style && typeof style.removeProperty === 'function') style.removeProperty(key);
    else if (style && typeof style.setProperty === 'function') style.setProperty(key, '');
  };
  // Once repaired, stay repaired: a repaired frame covers the viewport by construction, so
  // re-testing "does it cover?" would clear the repair and start an oscillation.
  const fallbackActive = typeof codexModal.getAttribute === 'function' && codexModal.getAttribute('data-aw-fs-fallback') === '1';
  if (covers && !fallbackActive) {
    ['--aw-fs-left', '--aw-fs-top', '--aw-fs-w', '--aw-fs-h'].forEach(clearVar);
    return false;
  }
  const scrollX = Number(vv && vv.pageLeft) || Number(win.scrollX) || Number(win.pageXOffset) || 0;
  const scrollY = Number(vv && vv.pageTop) || Number(win.scrollY) || Number(win.pageYOffset) || 0;
  codexModal.setAttribute('data-aw-fs-fallback', '1');
  setVar('--aw-fs-left', `${Math.round(scrollX)}px`);
  setVar('--aw-fs-top', `${Math.round(scrollY)}px`);
  setVar('--aw-fs-w', `${Math.round(width)}px`);
  setVar('--aw-fs-h', `${Math.round(height)}px`);
  return true;
}

function codexComputeMaxSize(viewport) {
  const vw = Number(viewport && viewport.width) || 1200;
  const vh = Number(viewport && viewport.height) || 800;
  const capW = Math.max(480, Math.floor(vw - 24));
  const capH = Math.max(340, Math.floor(vh - 24));
  const targetW = Math.min(capW, Math.max(480, Math.round(vw * 0.92)));
  const targetH = Math.min(capH, Math.max(340, Math.round(vh * 0.90)));
  return codexNormalizeDesktopSize(targetW, targetH, capW);
}

function codexClampDesktopSizeToViewport(doc, UI) {
  if (!UI) return;
  const viewport = codexViewportMetrics(doc);
  if (!(viewport.width >= CODEX_NARROW_MAX_WIDTH && viewport.height >= 400)) return;
  const capW = codexNormalizeDesktopSize(Math.max(480, Math.floor(viewport.width - 24)), 0, Math.max(480, Math.floor(viewport.width - 24))).width;
  const capH = Math.max(340, Math.floor(viewport.height - 24));
  if (UI.codexMaximized) {
    const maxed = codexComputeMaxSize(viewport);
    UI.codexW = maxed.width;
    UI.codexH = maxed.height;
    UI.codexDx = 0;
    UI.codexDy = 0;
    return;
  }
  if (Number.isFinite(UI.codexW) && UI.codexW > capW) UI.codexW = capW;
  if (Number.isFinite(UI.codexH) && UI.codexH > capH) UI.codexH = capH;
}

function codexResolveSizePresetId(UI) {
  if (!UI) return 'default';
  if (UI.codexMaximized) return 'max';
  if (!Number.isFinite(UI.codexW) && !Number.isFinite(UI.codexH)) return 'default';
  if (Math.abs((UI.codexW || 0) - 1040) <= 6 && Math.abs((UI.codexH || 0) - 700) <= 6) return 'wide';
  if (Math.abs((UI.codexW || 0) - 1280) <= 6 && Math.abs((UI.codexH || 0) - 840) <= 6) return 'large';
  return 'custom';
}

function applyCodexSizePreset(codexModal, UI, presetId, opts) {
  if (!UI) return;
  const o = opts || {};
  const doc = o.doc || (codexModal && codexModal.ownerDocument) || UI.hostDoc || UI.doc;
  const viewport = codexViewportMetrics(doc);
  const capW = codexNormalizeDesktopSize(Math.max(480, Math.floor(viewport.width - 24)), 0, Math.max(480, Math.floor(viewport.width - 24))).width;
  const capH = Math.max(340, Math.floor(viewport.height - 24));
  if (presetId === 'center') {
    UI.codexDx = 0;
    UI.codexDy = 0;
  } else if (presetId === 'default') {
    UI.codexW = null;
    UI.codexH = null;
    UI.codexDx = 0;
    UI.codexDy = 0;
    UI.codexMaximized = false;
    UI.codexRestoreBox = null;
  } else if (presetId === 'max') {
    if (!UI.codexMaximized) {
      UI.codexRestoreBox = {
        w: Number.isFinite(UI.codexW) && UI.codexW > 0 ? UI.codexW : null,
        h: Number.isFinite(UI.codexH) && UI.codexH > 0 ? UI.codexH : null,
        dx: Number.isFinite(UI.codexDx) ? UI.codexDx : 0,
        dy: Number.isFinite(UI.codexDy) ? UI.codexDy : 0
      };
    }
    const maxed = codexComputeMaxSize(viewport);
    UI.codexW = maxed.width;
    UI.codexH = maxed.height;
    UI.codexDx = 0;
    UI.codexDy = 0;
    UI.codexMaximized = true;
  } else {
    const preset = CODEX_SIZE_PRESETS.find(p => p.id === presetId && Number.isFinite(p.width) && Number.isFinite(p.height));
    if (preset) {
      const sz = codexNormalizeDesktopSize(
        Math.max(480, Math.min(capW, preset.width)),
        Math.max(340, Math.min(capH, preset.height)),
        capW
      );
      UI.codexW = sz.width;
      UI.codexH = sz.height;
      UI.codexDx = 0;
      UI.codexDy = 0;
      UI.codexMaximized = false;
      UI.codexRestoreBox = null;
    }
  }
  if (codexModal) applyCodexModalTransform(codexModal, UI);
  const saveFn = o.savePrefs || (o.ctx && o.ctx.savePrefs);
  if (typeof saveFn === 'function') saveFn();
}

function toggleCodexMaximize(codexModal, UI, opts) {
  if (!UI) return false;
  const o = opts || {};
  const doc = o.doc || (codexModal && codexModal.ownerDocument) || UI.hostDoc || UI.doc;
  if (UI.codexMaximized) {
    const rb = UI.codexRestoreBox;
    UI.codexMaximized = false;
    UI.codexW = rb && Number.isFinite(rb.w) && rb.w > 0 ? rb.w : null;
    UI.codexH = rb && Number.isFinite(rb.h) && rb.h > 0 ? rb.h : null;
    UI.codexDx = rb && Number.isFinite(rb.dx) ? rb.dx : 0;
    UI.codexDy = rb && Number.isFinite(rb.dy) ? rb.dy : 0;
    UI.codexRestoreBox = null;
    codexClampDesktopSizeToViewport(doc, UI);
    if (codexModal) applyCodexModalTransform(codexModal, UI);
    const saveFn = o.savePrefs || (o.ctx && o.ctx.savePrefs);
    if (typeof saveFn === 'function') saveFn();
    return false;
  }
  applyCodexSizePreset(codexModal, UI, 'max', o);
  return true;
}

function isCodexFontScalePresetMatch(curScale, presetScale) {
  const cur = Number.isFinite(Number(curScale)) ? Number(curScale) : 1;
  const target = Number(presetScale);
  if (Math.abs(target - 0.9) < 0.01) return cur < 0.95;
  if (Math.abs(target - 1) < 0.01) return cur >= 0.95 && cur < 1.06;
  if (Math.abs(target - 1.12) < 0.01) return cur >= 1.06 && cur < 1.19;
  if (Math.abs(target - 1.25) < 0.01) return cur >= 1.19;
  return Math.abs(cur - target) < 0.03;
}

function applyCodexFontScale(codexModal, UI, scale, opts) {
  if (!UI || !Number.isFinite(Number(scale))) return;
  const o = opts || {};
  const rawNum = Number(scale);
  const normalized = Math.abs(rawNum - 1.15) < 0.01 ? 1.12 : rawNum;
  const clamped = Math.max(0.85, Math.min(1.25, Number(normalized.toFixed(2))));
  UI.fontScale = clamped;
  const modalEl = codexModal || UI.codexModal;
  if (modalEl && modalEl.style && typeof modalEl.style.setProperty === 'function') {
    modalEl.style.setProperty('--aw-font-scale', String(clamped));
  }
  if (UI.overlayHost && UI.overlayHost.style && typeof UI.overlayHost.style.setProperty === 'function') {
    UI.overlayHost.style.setProperty('--aw-font-scale', String(clamped));
  }
  if (o.ctx && typeof o.ctx.patchSharedPrefs === 'function') {
    try { o.ctx.patchSharedPrefs({ fontScale: clamped }); } catch (e) { /* ignore */ }
  }
  const saveFn = o.savePrefs || (o.ctx && o.ctx.savePrefs);
  if (typeof saveFn === 'function') saveFn();
}

function applyCodexModalTransform(codexModal, UI, sizeOverride) {
  if (!codexModal || !codexModal.style || typeof codexModal.style.setProperty !== 'function' || !UI) return;
  const doc = codexModal.ownerDocument;
  codexModal._awCodexUi = UI;
  // Exposed so the host tick (which does not re-render the codex while the map is alive)
  // can re-apply the layout every round without importing this module.
  codexModal._awReapply = () => applyCodexModalTransform(codexModal, codexModal._awCodexUi);
  if (!codexModal._awViewportClampBound) {
    const win = doc && doc.defaultView;
    const vv = win && win.visualViewport;
    const onResize = () => {
      codexClampDesktopSizeToViewport(doc, codexModal._awCodexUi);
      applyCodexModalTransform(codexModal, codexModal._awCodexUi);
    };
    const verify = () => {
      if (codexModal._awCodexUi && codexModal.getAttribute('data-aw-narrow') === '1') codexEnforceFullscreen(codexModal);
    };
    // Layout settles after the event that triggered it (address bar, zoom, scroll restoration),
    // so re-verify on a short burst instead of trusting the first frame.
    const scheduleVerify = () => {
      verify();
      const timerWin = codexModal.ownerDocument && codexModal.ownerDocument.defaultView;
      if (!timerWin || typeof timerWin.setTimeout !== 'function') return;
      (codexModal._awFsTimers || []).forEach(t => { try { timerWin.clearTimeout(t); } catch (e) { /* ignore */ } });
      codexModal._awFsTimers = [120, 320, 700].map(ms => timerWin.setTimeout(verify, ms));
    };
    const onScroll = () => scheduleVerify();
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('resize', onResize, { passive: true });
      win.addEventListener('orientationchange', onResize, { passive: true });
      win.addEventListener('scroll', onScroll, { passive: true });
    }
    if (vv && typeof vv.addEventListener === 'function') {
      vv.addEventListener('resize', onResize, { passive: true });
      vv.addEventListener('scroll', onScroll, { passive: true });
    }
    // The host tick does not re-run the transform while the map is alive, and scroll/resize
    // delivery is not guaranteed across documents, so keep a cheap periodic self-check.
    if (win && typeof win.setInterval === 'function') {
      codexModal._awFsInterval = win.setInterval(verify, 250);
    }
    codexModal._awViewportClampBound = true;
    codexModal._awCleanupViewportClamp = () => {
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('resize', onResize);
        win.removeEventListener('orientationchange', onResize);
        win.removeEventListener('scroll', onScroll);
      }
      if (vv && typeof vv.removeEventListener === 'function') {
        vv.removeEventListener('resize', onResize);
        vv.removeEventListener('scroll', onScroll);
      }
      const timerWin = codexModal.ownerDocument && codexModal.ownerDocument.defaultView;
      (codexModal._awFsTimers || []).forEach(t => { try { if (timerWin) timerWin.clearTimeout(t); } catch (e) { /* ignore */ } });
      codexModal._awFsTimers = [];
      if (codexModal._awFsInterval != null && win && typeof win.clearInterval === 'function') {
        try { win.clearInterval(codexModal._awFsInterval); } catch (e) { /* ignore */ }
      }
      codexModal._awFsInterval = null;
      codexModal._awViewportClampBound = false;
    };
  }
  const narrow = codexSyncNarrowFlags(codexModal, UI);
  if (narrow) {
    // Narrow / mobile: the stylesheet owns centering and sizing, so drop every stale desktop pixel override.
    UI.codexDx = 0;
    UI.codexDy = 0;
    if (typeof codexModal.style.removeProperty === 'function') {
      CODEX_NARROW_INLINE_VARS.forEach(key => codexModal.style.removeProperty(key));
    } else {
      CODEX_NARROW_INLINE_VARS.forEach(key => codexModal.style.setProperty(key, ''));
    }
    codexEnforceFullscreen(codexModal);
    const settleWin = doc && doc.defaultView;
    if (settleWin && typeof settleWin.setTimeout === 'function' && typeof settleWin.clearTimeout === 'function') {
      (codexModal._awFsTimers || []).forEach(t => { try { settleWin.clearTimeout(t); } catch (e) { /* ignore */ } });
      codexModal._awFsTimers = [120, 320, 700].map(ms => settleWin.setTimeout(() => {
        if (codexModal._awCodexUi && codexModal.getAttribute('data-aw-narrow') === '1') codexEnforceFullscreen(codexModal);
      }, ms));
    }
    return;
  }
  const viewport = codexViewportMetrics(doc);
  const maxAllowedW = viewport.width > 0 ? Math.max(320, Math.floor(viewport.width - 24)) : 0;
  if (Number.isFinite(UI.codexW) && UI.codexW > 0) UI.codexW = codexNormalizeDesktopSize(UI.codexW, 0, maxAllowedW).width;
  if (Number.isFinite(UI.codexH) && UI.codexH > 0) UI.codexH = codexNormalizeDesktopSize(0, UI.codexH).height;
  if (Number.isFinite(UI.codexW) && UI.codexW > 0) codexModal.style.setProperty('--aw-codex-w', `${UI.codexW}px`);
  else if (maxAllowedW > 0 && maxAllowedW < 820) codexModal.style.setProperty('--aw-codex-w', `${codexNormalizeDesktopSize(maxAllowedW, 0, maxAllowedW).width}px`);
  else if (typeof codexModal.style.removeProperty === 'function') codexModal.style.removeProperty('--aw-codex-w');
  if (Number.isFinite(UI.codexH) && UI.codexH > 0) codexModal.style.setProperty('--aw-codex-h', `${UI.codexH}px`);
  else if (typeof codexModal.style.removeProperty === 'function') codexModal.style.removeProperty('--aw-codex-h');
  if (viewport.width > 0 && viewport.width < 760) {
    UI.codexDx = 0; UI.codexDy = 0;
  }
  const bounds = codexOffsetBounds(codexModal, UI, doc, sizeOverride);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  UI.codexDx = Math.round(Number.isFinite(UI.codexDx) ? clamp(UI.codexDx, bounds.minDx, bounds.maxDx) : 0);
  UI.codexDy = Math.round(Number.isFinite(UI.codexDy) ? clamp(UI.codexDy, bounds.minDy, bounds.maxDy) : 0);
  const width = Math.round(bounds.width);
  const height = Math.round(bounds.height);
  const left = Math.round(viewport.left + (viewport.width - width) / 2 + UI.codexDx);
  const top = Math.round(viewport.top + (viewport.height - height) / 2 + UI.codexDy);
  codexModal.style.setProperty('--aw-codex-dx', `${UI.codexDx}px`);
  codexModal.style.setProperty('--aw-codex-dy', `${UI.codexDy}px`);
  codexModal.style.setProperty('--aw-codex-left', `${left}px`);
  codexModal.style.setProperty('--aw-codex-top', `${top}px`);
  codexModal.style.setProperty('--aw-codex-transform', 'none');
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
  resizeGrip.textContent = '↘';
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
            UI._covChecks = (COVENANT_CLAUSES || []).map(() => false);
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
  isDevStudioAvailable,
  renderCodexHero,
  codexOffsetBounds,
  applyCodexModalTransform,
  applyCodexViewportPosition: applyCodexModalTransform,
  codexIsNarrowViewport,
  codexSyncNarrowFlags,
  codexEnforceFullscreen,
  applyCodexSizePreset,
  toggleCodexMaximize,
  applyCodexFontScale,
  isCodexFontScalePresetMatch,
  CODEX_SIZE_PRESETS,
  CODEX_FONT_SCALE_PRESETS,
  CODEX_HERO_SEEN_KEY
};
