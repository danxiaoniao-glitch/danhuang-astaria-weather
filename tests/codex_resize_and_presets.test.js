const test = require('node:test');
const assert = require('node:assert/strict');

const { createInitialUiState, loadUiPrefs, saveUiPrefs } = require('../src/ui/host/domUtils');
const {
  ensureWorkbenchShell,
  destroyWorkbenchShell,
  updateWorkbenchShellHeader,
  applyCodexModalTransform,
  applyCodexSizePreset,
  toggleCodexMaximize,
  applyCodexFontScale
} = require('../src/ui/units/splitShellUnit');
const { getAwCodexCss } = require('../src/ui/styles/codexStyles');

function createEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = listeners.get(type);
      if (set) set.delete(fn);
    },
    dispatch(type, ev) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) fn(ev);
    },
    listenerCount(type) {
      const set = listeners.get(type);
      return set ? set.size : 0;
    }
  };
}

function createMockEnv(vw = 1280, vh = 800) {
  const winTarget = createEventTarget();
  const docTarget = createEventTarget();
  const storageMap = new Map();
  const localStorage = {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k)
  };
  const win = {
    innerWidth: vw,
    innerHeight: vh,
    visualViewport: Object.assign(createEventTarget(), { width: vw, height: vh, offsetLeft: 0, offsetTop: 0 }),
    localStorage,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 2,
    clearInterval: () => {},
    addEventListener: winTarget.addEventListener,
    removeEventListener: winTarget.removeEventListener,
    listenerCount: winTarget.listenerCount,
    dispatch: winTarget.dispatch
  };
  win.top = win;

  function makeEl(tagName) {
    const attrs = new Map();
    const styleVars = new Map();
    const elTarget = createEventTarget();
    const el = {
      tagName: String(tagName || 'DIV').toUpperCase(),
      children: [],
      parentNode: null,
      parentElement: null,
      ownerDocument: null,
      textContent: '',
      _innerHTML: '',
      style: {
        cssText: '',
        setProperty(k, v) { styleVars.set(k, String(v)); },
        removeProperty(k) { styleVars.delete(k); },
        getPropertyValue(k) { return styleVars.get(k) || ''; }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        child.parentNode = el;
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      addEventListener: elTarget.addEventListener,
      removeEventListener: elTarget.removeEventListener,
      listenerCount: elTarget.listenerCount,
      dispatch: elTarget.dispatch,
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const res = [];
        const match = node => {
          if (!node || !node.getAttribute) return false;
          if (sel.startsWith('[data-aw-cx^="') && sel.endsWith('"]')) {
            const pfx = sel.slice(14, -2);
            const v = node.getAttribute('data-aw-cx') || '';
            return v.startsWith(pfx);
          }
          if (sel.startsWith('[data-aw-cx="') && sel.endsWith('"]')) {
            const val = sel.slice(13, -2);
            return node.getAttribute('data-aw-cx') === val;
          }
          if (sel === '[data-aw-cx="close"], [data-aw-cx-act="close"]') {
            return node.getAttribute('data-aw-cx') === 'close' || node.getAttribute('data-aw-cx-act') === 'close';
          }
          return false;
        };
        const walk = node => {
          for (const ch of node.children || []) {
            if (match(ch)) res.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return res;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return el._innerHTML; },
      set(html) {
        el._innerHTML = String(html || '');
        el.children = [];
        const btnRe = /<button\b([^>]*)>/g;
        let m;
        while ((m = btnRe.exec(el._innerHTML))) {
          const btn = makeEl('button');
          btn.ownerDocument = el.ownerDocument;
          const attrRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
          let am;
          while ((am = attrRe.exec(m[1]))) btn.setAttribute(am[1], am[2]);
          el.appendChild(btn);
        }
      }
    });
    return el;
  }

  const doc = {
    defaultView: win,
    documentElement: { clientWidth: vw, clientHeight: vh },
    createElement(tag) {
      const el = makeEl(tag);
      el.ownerDocument = doc;
      return el;
    },
    getElementById: () => null,
    addEventListener: docTarget.addEventListener,
    removeEventListener: docTarget.removeEventListener,
    listenerCount: docTarget.listenerCount,
    dispatch: docTarget.dispatch
  };
  win.document = doc;

  const modal = doc.createElement('div');
  modal.id = '__aw_codex_modal__';
  modal.getBoundingClientRect = () => {
    const w = parseFloat(modal.style.getPropertyValue('--aw-codex-w')) || 820;
    const h = parseFloat(modal.style.getPropertyValue('--aw-codex-h')) || 580;
    const left = parseFloat(modal.style.getPropertyValue('--aw-codex-left'));
    const top = parseFloat(modal.style.getPropertyValue('--aw-codex-top'));
    const realLeft = Number.isFinite(left) ? left : Math.round((win.innerWidth - w) / 2);
    const realTop = Number.isFinite(top) ? top : Math.round((win.innerHeight - h) / 2);
    return { left: realLeft, top: realTop, right: realLeft + w, bottom: realTop + h, width: w, height: h };
  };
  return { win, doc, modal, localStorage };
}

function dragElement(el, doc, fromX, fromY, toX, toY) {
  el.onmousedown({
    button: 0,
    clientX: fromX,
    clientY: fromY,
    target: el,
    preventDefault() {},
    stopPropagation() {}
  });
  doc.dispatch('mousemove', { clientX: toX, clientY: toY });
  doc.dispatch('mouseup', { clientX: toX, clientY: toY });
}

test('8-way codex resize anchors opposite edge with 0px drift, keeps even width, and saves prefs', () => {
  const { doc, modal } = createMockEnv(1280, 800);
  const UI = createInitialUiState('『』');
  UI.codexHeroSeen = true;
  UI.codexModal = modal;
  let saveCalls = 0;
  const ctx = { UI, doc, savePrefs: () => { saveCalls += 1; }, renderCodexModal: () => {} };
  const shell = ensureWorkbenchShell(modal, ctx);
  assert.ok(shell.resizeEdges && Object.keys(shell.resizeEdges).length === 8, 'all 8 resize edges mounted');
  assert.equal(shell.domainTabs.onmousedown, undefined, 'domainTabs no longer hijacks right edge for window drag');

  // Start at default centered 820x580 -> left=230, right=1050, top=110, bottom=690
  const startRect = modal.getBoundingClientRect();
  assert.equal(startRect.width, 820);
  assert.equal(startRect.height, 580);
  assert.equal(startRect.left, 230);
  assert.equal(startRect.top, 110);

  // Drag West edge left by 80px -> Right edge must stay pinned at 1050!
  dragElement(shell.resizeEdges.w, doc, 230, 300, 150, 300);
  const afterW = modal.getBoundingClientRect();
  assert.equal(afterW.width, 900);
  assert.equal(afterW.width % 2, 0);
  assert.equal(afterW.right, startRect.right, 'west resize keeps right edge anchored with 0px drift');
  assert.equal(afterW.top, startRect.top);
  assert.equal(saveCalls, 1);

  // Drag North edge up by 50px -> Bottom edge must stay pinned at 690!
  dragElement(shell.resizeEdges.n, doc, 500, 110, 500, 60);
  const afterN = modal.getBoundingClientRect();
  assert.equal(afterN.height, 630);
  assert.equal(afterN.bottom, startRect.bottom, 'north resize keeps bottom edge anchored with 0px drift');
  assert.equal(afterN.left, afterW.left);

  // Drag East edge right by 61px (odd delta) -> Left edge pinned, width normalized even
  dragElement(shell.resizeEdges.e, doc, afterN.right, 300, afterN.right + 61, 300);
  const afterE = modal.getBoundingClientRect();
  assert.equal(afterE.left, afterN.left, 'east resize keeps left edge anchored with 0px drift');
  assert.equal(afterE.width % 2, 0, 'outer width stays even for crisp dual-page split');

  // Drag South-West corner (-40, +50) -> Top-Right corner stays pinned!
  dragElement(shell.resizeEdges.sw, doc, afterE.left, afterE.bottom, afterE.left - 40, afterE.bottom + 50);
  const afterSW = modal.getBoundingClientRect();
  assert.equal(afterSW.right, afterE.right, 'sw corner keeps right edge anchored');
  assert.equal(afterSW.top, afterE.top, 'sw corner keeps top edge anchored');
  assert.equal(afterSW.width % 2, 0);
  assert.ok(saveCalls >= 4, 'every drag end persists prefs');

  destroyWorkbenchShell(shell);
  modal._awCleanupViewportClamp?.();
});

test('odd viewport max drag never triggers narrow mobile layout', () => {
  const { doc, modal } = createMockEnv(1281, 801);
  const UI = createInitialUiState('『』');
  UI.codexHeroSeen = true;
  UI.codexModal = modal;
  const ctx = { UI, doc, savePrefs: () => {} };
  const shell = ensureWorkbenchShell(modal, ctx);

  dragElement(shell.resizeEdges.se, doc, 1000, 600, 2400, 1800);
  assert.ok(UI.codexW <= 1256, `codexW (${UI.codexW}) stays <= floorEven(1281 - 24)`);
  assert.equal(UI.codexW % 2, 0, 'codexW remains even on odd viewport');
  assert.ok(UI.codexH <= 777, `codexH (${UI.codexH}) stays <= 801 - 24`);
  assert.equal(modal.getAttribute('data-aw-narrow'), null, 'desktop max drag never collapses into narrow mobile mode');

  destroyWorkbenchShell(shell);
  modal._awCleanupViewportClamp?.();
});

test('maximize toggle, header dblclick, and style popover presets work and round-trip cleanly', () => {
  const { doc, modal } = createMockEnv(1280, 800);
  const UI = createInitialUiState('『』');
  UI.codexHeroSeen = true;
  UI.codexModal = modal;
  UI.codexW = 960;
  UI.codexH = 640;
  UI.codexDx = 36;
  UI.codexDy = -22;
  let saveCalls = 0;
  let renders = 0;
  const ctx = {
    UI,
    doc,
    savePrefs: () => { saveCalls += 1; },
    renderCodexModal: () => {
      renders += 1;
      updateWorkbenchShellHeader(shell, { ctx, sharedActions: true, headKey: 'test', titleHtml: '<div>图鉴</div>' });
    }
  };
  const shell = ensureWorkbenchShell(modal, ctx);
  ctx.renderCodexModal();

  // Click top-bar maximize button
  const maxBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-maximize"]');
  assert.ok(maxBtn, 'header includes maximize button');
  maxBtn.onclick({ stopPropagation() {} });
  assert.equal(UI.codexMaximized, true);
  assert.equal(UI.codexW, 1178);
  assert.equal(UI.codexH, 720);
  assert.equal(UI.codexDx, 0);
  assert.equal(UI.codexDy, 0);

  // Double-click header blank space restores exact previous custom geometry
  shell.headDiv.ondblclick({ target: shell.headDiv, stopPropagation() {} });
  assert.equal(UI.codexMaximized, false);
  assert.equal(UI.codexW, 960);
  assert.equal(UI.codexH, 640);
  assert.equal(UI.codexDx, 36);
  assert.equal(UI.codexDy, -22);

  // Open style popover -> select wide preset & 1.25x font scale
  shell.headDiv.querySelector('[data-aw-cx="toggle-style-menu"]').onclick({ stopPropagation() {} });
  const wideBtn = shell.headDiv.querySelector('[data-aw-cx="size-wide"]');
  const fsBtn = shell.headDiv.querySelector('[data-aw-cx="fscale-1.25"]');
  assert.ok(wideBtn && fsBtn, 'style popover renders window preset and font-scale buttons');
  wideBtn.onclick({ stopPropagation() {} });
  assert.equal(UI.codexW, 1040);
  assert.equal(UI.codexH, 700);
  fsBtn.onclick({ stopPropagation() {} });
  assert.equal(UI.fontScale, 1.25);
  assert.equal(modal.style.getPropertyValue('--aw-font-scale'), '1.25');
  assert.ok(saveCalls >= 4 && renders >= 4);

  // Ribbon bookmark dblclick centers without wiping custom width/height
  UI.codexDx = 55;
  UI.codexDy = -30;
  shell.bookRibbonGrip.ondblclick({ target: shell.bookRibbonGrip, stopPropagation() {} });
  assert.equal(UI.codexDx, 0);
  assert.equal(UI.codexDy, 0);
  assert.equal(UI.codexW, 1040);

  destroyWorkbenchShell(shell);
  modal._awCleanupViewportClamp?.();
});

test('saveUiPrefs / loadUiPrefs persists codex geometry and safely clamps oversized desktop saves on smaller viewports', () => {
  const bigEnv = createMockEnv(1920, 1080);
  const UI1 = createInitialUiState('『』');
  UI1.codexW = 1600;
  UI1.codexH = 960;
  UI1.codexDx = 48;
  UI1.codexDy = -24;
  UI1.fontScale = 1.12;
  saveUiPrefs(bigEnv.win, UI1);

  // Reload on a 1280x800 desktop window -> safely clamped to <= 1256x776
  const smallDesktop = createMockEnv(1280, 800);
  smallDesktop.localStorage.setItem('__astaria_weather_prefs__', bigEnv.localStorage.getItem('__astaria_weather_prefs__'));
  const UI2 = createInitialUiState('『』');
  loadUiPrefs(smallDesktop.win, UI2);
  assert.equal(UI2.codexW, 1256);
  assert.equal(UI2.codexH, 776);
  assert.equal(UI2.codexDx, 48);
  assert.equal(UI2.codexDy, -24);
  assert.equal(UI2.fontScale, 1.12);

  // Maximized save recomputes to 92%x90% of current desktop viewport on reload
  UI1.codexMaximized = true;
  saveUiPrefs(bigEnv.win, UI1);
  smallDesktop.localStorage.setItem('__astaria_weather_prefs__', bigEnv.localStorage.getItem('__astaria_weather_prefs__'));
  const UI3 = createInitialUiState('『』');
  loadUiPrefs(smallDesktop.win, UI3);
  assert.equal(UI3.codexMaximized, true);
  assert.equal(UI3.codexW, 1178);
  assert.equal(UI3.codexH, 720);
  assert.equal(UI3.codexDx, 0);
  assert.equal(UI3.codexDy, 0);
});

test('teardown releases all window, document and modal listeners cleanly and CSS preserves font-scale hooks', () => {
  const { win, doc, modal } = createMockEnv(1280, 800);
  const UI = createInitialUiState('『』');
  UI.codexHeroSeen = true;
  UI.codexModal = modal;
  const shell = ensureWorkbenchShell(modal, { UI, doc });
  assert.equal(win.listenerCount('resize'), 1, 'no extra window resize listener added');
  assert.equal(doc.listenerCount('keydown'), 1);
  assert.equal(modal.listenerCount('pointerdown'), 1);

  destroyWorkbenchShell(shell);
  modal._awCleanupViewportClamp?.();
  assert.equal(win.listenerCount('resize'), 0);
  assert.equal(win.listenerCount('orientationchange'), 0);
  assert.equal(win.listenerCount('scroll'), 0);
  assert.equal(doc.listenerCount('keydown'), 0);
  assert.equal(doc.listenerCount('mousemove'), 0);
  assert.equal(doc.listenerCount('mouseup'), 0);
  assert.equal(modal.listenerCount('pointerdown'), 0);

  const css = getAwCodexCss();
  assert.match(css, /\.aw-codex-resize-edge--w\s*\{/);
  assert.match(css, /\.aw-lore-sec\s*\{[\s\S]*?calc\(12px \* var\(--aw-font-scale, 1\)\)/);
  assert.match(css, /\.aw-codex-domain-tabs\s*\{[\s\S]*?pointer-events:\s*none;/);
});
