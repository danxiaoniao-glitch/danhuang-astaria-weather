const { esc } = require('../host/domUtils');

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
    { id: 'phenology', label: '物候 (Demo)' }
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
  return Boolean(ctx.UI && ctx.UI.creatureCodex && ctx.UI.creatureCodex.confirmDialog);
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
      const tabsSig = pages.map(p => `${p.id}:${p.label || p.title || p.id}`).join('|');
      if (domainTabs._awTabsSig !== tabsSig) {
        domainTabs._awTabsSig = tabsSig;
        domainTabs.innerHTML = pages.map(p =>
          `<button type="button" class="aw-chip" data-aw-cx-domain="${esc(p.id)}">${esc(p.label || p.title || p.id)}</button>`
        ).join('\n');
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
    if (activePage && Array.isArray(activePage.splitRatio) && activePage.splitRatio.length === 2) {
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
    applyCodexModalTransform(codexModal, liveCtx.UI);
    splitShellSync(codexModal, existing, liveCtx);
    return existing;
  }

  const doc = liveCtx.doc || (liveCtx.UI && liveCtx.UI.doc) || codexModal.ownerDocument;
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

  searchInp.addEventListener('compositionstart', () => {
    composing = true;
    shell.composing = true;
  });
  searchInp.addEventListener('compositionend', () => {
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
    searchInp.addEventListener(evt, ev => {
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
  applyCodexModalTransform(codexModal, liveCtx.UI);
  wireCodexModalDragAndResize(codexModal, shell, doc);
  splitShellSync(codexModal, shell, liveCtx);
  return shell;
}

function updateWorkbenchShellHeader(shell, headerCfg) {
  if (!shell || !shell.headDiv || !headerCfg) return false;
  const headDiv = shell.headDiv;
  if (headerCfg.headKey != null && !headerCfg.force && headDiv._awKey === headerCfg.headKey) {
    return false;
  }
  if (headerCfg.headKey != null) headDiv._awKey = headerCfg.headKey;
  if (typeof headerCfg.html === 'string') {
    headDiv.innerHTML = headerCfg.html;
  } else {
    headDiv.innerHTML = `${headerCfg.titleHtml || ''}${headerCfg.actionsHtml || ''}`;
  }
  if (typeof headerCfg.onClose === 'function') {
    const closeSel = headerCfg.closeSelector || '[data-aw-cx="close"]';
    const closeBtn = headDiv.querySelector ? headDiv.querySelector(closeSel) : null;
    if (closeBtn) {
      closeBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        headerCfg.onClose(ev);
      };
    }
  }
  return true;
}

module.exports = {
  ensureWorkbenchShell,
  updateWorkbenchShellHeader
};
