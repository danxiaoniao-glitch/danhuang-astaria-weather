const { esc } = require('../host/domUtils');
const { COVENANT_CLAUSES } = require('../../devEditor');

const CODEX_THEMES = [
  ['journal', '手札'],
  ['parchment', '卷轴'],
  ['archive', '星穹'],
  ['minimal', '纯文']
];

const CODEX_HERO_SEEN_KEY = 'aw_codex_hero_seen_v2_0_0';

function codexHeroSeen(ctx) {
  try {
    const win = ctx?.UI?.doc?.defaultView;
    if (win?.localStorage?.getItem(CODEX_HERO_SEEN_KEY) === '1') return true;
  } catch (e) { /* storage may be unavailable in embedded hosts */ }
  return Boolean(ctx?.UI?.codexHeroSeen);
}

function renderCodexHero(codexModal, ctx, replay) {
  if (!codexModal || !ctx?.UI) return;
  const UI = ctx.UI;
  if (replay) UI.codexHeroStage = 0;
  if (!Number.isInteger(UI.codexHeroStage)) UI.codexHeroStage = codexHeroSeen(ctx) ? -1 : 0;
  const old = codexModal.querySelector('[data-aw-codex-hero]');
  if (UI.codexHeroStage < 0) { old?.remove(); return; }
  const doc = codexModal.ownerDocument || UI.doc;
  if (!doc?.createElement) return;
  const stage = UI.codexHeroStage;
  const title = stage === 0 ? '项目创作者' : '致谢帮助者';
  const detail = stage === 0 ? '蛋黄鸟派 · 鼠鼠剧终' : '宇宙设定支持：fiona<br>魔兽系统支持：hkg3<br>图鉴立绘提供：大白兔泡芙';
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
    UI.codexHeroStage = -1; UI.codexHeroSeen = true;
    try { (doc.defaultView || UI.doc?.defaultView)?.localStorage?.setItem(CODEX_HERO_SEEN_KEY, '1'); } catch (e) { /* session fallback */ }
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
    (ctx.UI && ctx.UI.creatureCodex && ctx.UI.creatureCodex.confirmDialog)
    || (ctx.UI && ctx.UI.codexConfirmDialog)
  );
}

function splitShellSync(codexModal, shell, ctx) {
  shell._ctx = ctx || shell._ctx || {};
  const activeCtx = shell._ctx;
  const pages = splitShellResolvePages(activeCtx);
  const activeDomain = (activeCtx.activeDomain)
    || (activeCtx.UI && activeCtx.UI.codexDomain)
    || (pages[0] && pages[0].id)
    || 'weather';
  const locked = splitShellIsConfirmLocked(activeCtx);

  if (codexModal && typeof codexModal.setAttribute === 'function') {
    codexModal.setAttribute('data-aw-codex-domain', activeDomain);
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

function applyCodexModalTransform(codexModal, UI) {
  if (!codexModal || !codexModal.style || typeof codexModal.style.setProperty !== 'function' || !UI) return;
  if (Number.isFinite(UI.codexDx)) codexModal.style.setProperty('--aw-codex-dx', `${Math.round(UI.codexDx)}px`);
  else if (typeof codexModal.style.removeProperty === 'function') codexModal.style.removeProperty('--aw-codex-dx');
  if (Number.isFinite(UI.codexDy)) codexModal.style.setProperty('--aw-codex-dy', `${Math.round(UI.codexDy)}px`);
  else if (typeof codexModal.style.removeProperty === 'function') codexModal.style.removeProperty('--aw-codex-dy');
  if (Number.isFinite(UI.codexW) && UI.codexW > 0) codexModal.style.setProperty('--aw-codex-w', `${Math.round(UI.codexW)}px`);
  else if (typeof codexModal.style.removeProperty === 'function') codexModal.style.removeProperty('--aw-codex-w');
  if (Number.isFinite(UI.codexH) && UI.codexH > 0) codexModal.style.setProperty('--aw-codex-h', `${Math.round(UI.codexH)}px`);
  else if (typeof codexModal.style.removeProperty === 'function') codexModal.style.removeProperty('--aw-codex-h');
}

function wireCodexModalDragAndResize(codexModal, shell, doc) {
  if (!codexModal || !shell || !doc || typeof doc.addEventListener !== 'function') return;

  const isInteractiveTarget = target => {
    let cur = target;
    while (cur && cur !== codexModal && cur !== shell.headDiv && cur !== shell.domainTabs) {
      const tag = String(cur.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'A' || tag === 'LABEL') return true;
      if (cur.getAttribute && (cur.getAttribute('data-aw-cx') || cur.getAttribute('data-aw-cx-domain'))) return true;
      cur = cur.parentElement || cur.parentNode;
    }
    return false;
  };

  const startDrag = ev => {
    if (ev && ev.button != null && ev.button !== 0) return;
    if (ev && isInteractiveTarget(ev.target)) return;
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    const UI = (shell._ctx && shell._ctx.UI) || {};
    const startX = Number(ev && ev.clientX) || 0;
    const startY = Number(ev && ev.clientY) || 0;
    const startDx = Number.isFinite(UI.codexDx) ? UI.codexDx : 0;
    const startDy = Number.isFinite(UI.codexDy) ? UI.codexDy : 0;
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const parentEl = codexModal.parentElement || doc.documentElement;
    const pRect = (parentEl && typeof parentEl.getBoundingClientRect === 'function') ? parentEl.getBoundingClientRect() : { width: 1200, height: 800 };
    const mRect = (typeof codexModal.getBoundingClientRect === 'function') ? codexModal.getBoundingClientRect() : { width: 760, height: 540 };
    const pW = (win && Number(win.innerWidth) > 0) ? Number(win.innerWidth) : (pRect.width || 1200);
    const pH = (win && Number(win.innerHeight) > 0) ? Number(win.innerHeight) : (pRect.height || 800);
    const mW = mRect.width || Number(UI.codexW) || 760;
    const mH = mRect.height || Number(UI.codexH) || 540;
    const maxDx = Math.max(80, (pW - mW) / 2 + mW * 0.35);
    const minDy = -Math.max(40, (pH - mH) / 2);
    const maxDy = Math.max(80, (pH - mH) / 2 + mH * 0.35);

    const onMove = mv => {
      const cx = Number(mv && mv.clientX) || 0;
      const cy = Number(mv && mv.clientY) || 0;
      UI.codexDx = Math.round(Math.max(-maxDx, Math.min(maxDx, startDx + (cx - startX))));
      UI.codexDy = Math.round(Math.max(minDy, Math.min(maxDy, startDy + (cy - startY))));
      applyCodexModalTransform(codexModal, UI);
    };
    const onUp = () => {
      doc.removeEventListener('mousemove', onMove, true);
      doc.removeEventListener('mouseup', onUp, true);
      doc.removeEventListener('pointermove', onMove, true);
      doc.removeEventListener('pointerup', onUp, true);
    };
    doc.addEventListener('mousemove', onMove, true);
    doc.addEventListener('mouseup', onUp, true);
    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('pointerup', onUp, true);
  };

  [shell.headDiv, shell.domainTabs].forEach(bar => {
    if (!bar) return;
    bar.onmousedown = startDrag;
    bar.ondblclick = ev => {
      if (ev && isInteractiveTarget(ev.target)) return;
      const UI = (shell._ctx && shell._ctx.UI) || {};
      UI.codexDx = 0;
      UI.codexDy = 0;
      applyCodexModalTransform(codexModal, UI);
    };
  });

  if (shell.resizeGrip) {
    shell.resizeGrip.onmousedown = ev => {
      if (ev && ev.button != null && ev.button !== 0) return;
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      const UI = (shell._ctx && shell._ctx.UI) || {};
      const startX = Number(ev && ev.clientX) || 0;
      const startY = Number(ev && ev.clientY) || 0;
      const mRect = (typeof codexModal.getBoundingClientRect === 'function') ? codexModal.getBoundingClientRect() : null;
      const startW = (mRect && mRect.width > 0) ? mRect.width : (Number(UI.codexW) || 760);
      const startH = (mRect && mRect.height > 0) ? mRect.height : (Number(UI.codexH) || 540);
      const startDx = Number.isFinite(UI.codexDx) ? UI.codexDx : 0;
      const startDy = Number.isFinite(UI.codexDy) ? UI.codexDy : 0;
      const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
      const parentEl = codexModal.parentElement || doc.documentElement;
      const pRect = (parentEl && typeof parentEl.getBoundingClientRect === 'function') ? parentEl.getBoundingClientRect() : { width: 1200, height: 800 };
      const vW = (win && Number(win.innerWidth) > 0) ? Number(win.innerWidth) : (pRect.width || 1200);
      const vH = (win && Number(win.innerHeight) > 0) ? Number(win.innerHeight) : (pRect.height || 800);
      const maxW = Math.max(480, vW - 16);
      const maxH = Math.max(340, vH - 16);

      const onMove = mv => {
        const cx = Number(mv && mv.clientX) || 0;
        const cy = Number(mv && mv.clientY) || 0;
        const nextW = Math.round(Math.max(420, Math.min(maxW, startW + (cx - startX))));
        const nextH = Math.round(Math.max(300, Math.min(maxH, startH + (cy - startY))));
        UI.codexW = nextW;
        UI.codexH = nextH;
        UI.codexDx = Math.round(startDx + (nextW - startW) / 2);
        UI.codexDy = Math.round(startDy + (nextH - startH) / 2);
        applyCodexModalTransform(codexModal, UI);
      };
      const onUp = () => {
        doc.removeEventListener('mousemove', onMove, true);
        doc.removeEventListener('mouseup', onUp, true);
        doc.removeEventListener('pointermove', onMove, true);
        doc.removeEventListener('pointerup', onUp, true);
      };
      doc.addEventListener('mousemove', onMove, true);
      doc.addEventListener('mouseup', onUp, true);
      doc.addEventListener('pointermove', onMove, true);
      doc.addEventListener('pointerup', onUp, true);
    };
    shell.resizeGrip.ondblclick = ev => {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      const UI = (shell._ctx && shell._ctx.UI) || {};
      UI.codexW = null;
      UI.codexH = null;
      UI.codexDx = 0;
      UI.codexDy = 0;
      applyCodexModalTransform(codexModal, UI);
    };
  }
}

function ensureWorkbenchShell(codexModal, ctx) {
  if (!codexModal) return null;
  const liveCtx = ctx || {};
  const existing = codexModal._awShell;
  const hasBodyInDom = Boolean(
    existing && existing.bodyDiv && (
      existing.bodyDiv.parentElement === codexModal ||
      existing.bodyDiv.parentNode === codexModal ||
      !codexModal.querySelector ||
      codexModal.querySelector('[data-aw-codex-body="1"], .aw-codex-body, .aw-dev-shell, .aw-covenant-wrap')
    )
  );
  if (existing && existing.searchInp && existing.bodyDiv && existing.headDiv && existing.filterBtnsSpan && hasBodyInDom) {
    renderCodexHero(codexModal, liveCtx);
    applyCodexModalTransform(codexModal, liveCtx.UI);
    splitShellSync(codexModal, existing, liveCtx);
    return existing;
  }

  const doc = codexModal.ownerDocument || liveCtx.doc || (liveCtx.UI && liveCtx.UI.doc);
  if (!doc || typeof doc.createElement !== 'function') return null;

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
  filterBtnsSpan.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 6px;flex:1;min-width:180px;align-items:center;';

  const searchInp = doc.createElement('input');
  searchInp.type = 'text';
  searchInp.setAttribute('class', 'aw-codex-search');
  searchInp.setAttribute('placeholder', '搜天象/关键词…');
  searchInp.setAttribute('data-aw-cx-search', '1');

  const bodyDiv = doc.createElement('div');
  bodyDiv.setAttribute('class', 'aw-codex-body');
  bodyDiv.setAttribute('data-aw-codex-body', '1');

  const resizeGrip = doc.createElement('div');
  resizeGrip.setAttribute('class', 'aw-codex-resize-grip');
  resizeGrip.setAttribute('data-aw-codex-resize', '1');
  resizeGrip.setAttribute('title', '按住拖拽调整图鉴/通用制作台窗口大小 · 双击还原默认尺寸');
  resizeGrip.textContent = '↘';

  let composing = false;
  const shell = {
    domainTabs,
    headDiv,
    tokenBarDiv,
    filtersDiv,
    filterBtnsSpan,
    searchInp,
    bodyDiv,
    resizeGrip,
    composing: false,
    isComposing: () => composing,
    syncTabs: nextCtx => splitShellSync(codexModal, shell, nextCtx || shell._ctx),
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

  codexModal.appendChild(domainTabs);
  codexModal.appendChild(headDiv);
  codexModal.appendChild(tokenBarDiv);
  codexModal.appendChild(filtersDiv);
  codexModal.appendChild(bodyDiv);
  codexModal.appendChild(resizeGrip);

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
      ? `${headerCfg.headKey}|shared:${UI.codexTheme || 'journal'}|${Boolean(UI.codexStyleMenuOpen)}|${inStudio}|${isDev}`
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

  if (typeof headerCfg.html === 'string') {
    headDiv.innerHTML = headerCfg.html;
  } else if (useShared) {
    const showDevBtn = isDev && headerCfg.includeDevToggle !== false;
    const showStyleMenu = headerCfg.includeStyleMenu !== false;
    const devBtnHtml = showDevBtn
      ? `<button type="button" class="aw-chip ${inStudio ? 'aw-chip--on' : ''}" data-aw-cx="toggle-dev" title="通用制作台：可视化创作天象/魔物/现象/自定义域词条并写入世界书">${inStudio ? '返回图鉴' : '通用制作台'}</button>`
      : '';
    const themeChips = CODEX_THEMES.map(([tid, lbl]) =>
      `<button type="button" class="aw-chip ${(UI.codexTheme || 'journal') === tid ? 'aw-chip--on' : ''}" data-aw-cx="theme-${tid}">${lbl}</button>`
    ).join('');
    const styleMenuHtml = showStyleMenu
      ? `<div class="aw-codex-pop-wrap">
          <button type="button" class="aw-chip ${UI.codexStyleMenuOpen ? 'aw-chip--on' : ''}" data-aw-cx="toggle-style-menu" title="切换图鉴排版风格">样式 ▾</button>
          ${UI.codexStyleMenuOpen ? `<div class="aw-codex-pop-menu" data-aw-cx-style-menu="1">${themeChips}</div>` : ''}
        </div>`
      : '';
    const pageActionsHtml = headerCfg.pageActionsHtml || '';
    const closeAria = headerCfg.closeAriaLabel || '关闭图鉴';
    const closeBtnHtml = `<button type="button" class="aw-close-btn" data-aw-cx="close" data-aw-cx-act="close" aria-label="${esc(closeAria)}">×</button>`;
    const wrapCls = headerCfg.actionsWrapClass ? ` class="${esc(headerCfg.actionsWrapClass)}"` : '';
    headDiv.innerHTML = `${headerCfg.titleHtml || ''}<div${wrapCls} style="display:flex;align-items:center;gap:5px;flex-wrap:wrap"><button type="button" class="aw-chip" data-aw-cx="replay-hero" title="重温 2.0.0 开场扉页">重温扉页</button>${devBtnHtml}${styleMenuHtml}${pageActionsHtml}${closeBtnHtml}</div>`;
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
          shell.creatureBodyHtml = null;
          shell.creatureSetupKey = null;
        } else {
          const targetDomain = headerCfg.domainId || UI.codexDomain || 'weather';
          if (
            targetDomain === 'weather' ||
            targetDomain === 'creature' ||
            targetDomain === 'phenology' ||
            String(targetDomain).startsWith('custom_')
          ) {
            UI.devActiveDomain = targetDomain;
          }
          if (isPlayer && !UI.covenantSigned) {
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
    shell.creatureBodyHtml = null;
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
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction,
  isDevStudioAvailable,
  renderCodexHero,
  CODEX_HERO_SEEN_KEY
};
