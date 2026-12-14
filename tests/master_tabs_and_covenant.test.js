'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createInitialUiState } = require('../src/ui/host/domUtils');
const { ensureWorkbenchShell, destroyWorkbenchShell } = require('../src/ui/units/splitShellUnit');
const { createCodexPageRegistry } = require('../src/ui/registry/codexPageRegistry');
const { registerBuiltinCodexPages } = require('../src/ui/pages/builtinCodexPages');
const { createDevStudioController } = require('../src/ui/studio/devStudioSubview');
const { COVENANT_CLAUSES, AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP } = require('../src/catalog/authoringCatalog');

function createEventStackDom(innerWidth = 1280, innerHeight = 800) {
  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'path', 'circle', 'line', 'polygon', 'rect', 'ellipse']);

  function decodeEntities(str) {
    return String(str || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function makeEl(tag, doc) {
    const attrs = new Map();
    const classSet = new Set();
    const styleProps = new Map();
    const listeners = {};
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      nodeType: 1,
      ownerDocument: doc,
      parentNode: null,
      parentElement: null,
      children: [],
      value: '',
      placeholder: '',
      disabled: false,
      checked: false,
      open: false,
      scrollTop: 0,
      offsetHeight: 36,
      selectionStart: 0,
      selectionEnd: 0,
      selectionDirection: 'none',
      _rawHtml: '',
      _text: '',
      style: {
        display: '',
        cssText: '',
        transform: '',
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
        removeProperty(k) { styleProps.delete(k); }
      },
      classList: {
        add(...names) { names.forEach(n => n && classSet.add(n)); },
        remove(...names) { names.forEach(n => classSet.delete(n)); },
        toggle(name, force) {
          const on = force !== undefined ? Boolean(force) : !classSet.has(name);
          if (on) classSet.add(name); else classSet.delete(name);
          return on;
        },
        contains(name) { return classSet.has(name); }
      },
      setAttribute(k, v) {
        const str = String(v);
        attrs.set(k, str);
        if (k === 'id') el.id = str;
        if (k === 'class') {
          classSet.clear();
          str.split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
        }
        if (k === 'value') el.value = str;
        if (k === 'placeholder') el.placeholder = str;
        if (k === 'disabled') el.disabled = true;
        if (k === 'checked') el.checked = true;
        if (k === 'open') el.open = true;
      },
      getAttribute(k) {
        if (k === 'class' && classSet.size) return Array.from(classSet).join(' ');
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'disabled') el.disabled = false;
        if (k === 'checked') el.checked = false;
        if (k === 'open') el.open = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode.children) {
          child.parentNode.children = child.parentNode.children.filter(c => c !== child);
        }
        child.parentNode = el;
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      remove() {
        if (el.parentNode && el.parentNode.children) {
          el.parentNode.children = el.parentNode.children.filter(c => c !== el);
        }
        el.parentNode = null;
        el.parentElement = null;
      },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener(type, fn) { if (listeners[type]) listeners[type] = listeners[type].filter(x => x !== fn); },
      dispatchEvent(ev) {
        for (const fn of (listeners[ev.type] || []).slice()) fn(ev);
      },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = null; },
      setSelectionRange(s, e, dir) { el.selectionStart = s; el.selectionEnd = e; if (dir) el.selectionDirection = dir; },
      get textContent() {
        if (el.children.length) return el.children.map(c => c.textContent).join('');
        return el._text;
      },
      set textContent(v) {
        el.children = [];
        el._text = String(v == null ? '' : v);
        el._rawHtml = el._text;
      }
    };

    Object.defineProperty(el, 'className', {
      get() { return Array.from(classSet).join(' '); },
      set(v) { el.setAttribute('class', v || ''); }
    });

    Object.defineProperty(el, 'innerHTML', {
      get() { return el._rawHtml; },
      set(v) {
        const html = String(v == null ? '' : v);
        el._rawHtml = html;
        el.children = [];
        el._text = '';
        const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)([^>]*?)(\/?)>|([^<]+)/g;
        const stack = [el];
        let m;
        while ((m = tokenRe.exec(html)) !== null) {
          if (m[0].startsWith('<!--')) continue;
          if (m[1]) {
            const closeName = m[1].toUpperCase();
            for (let i = stack.length - 1; i > 0; i--) {
              if (stack[i].tagName === closeName) {
                stack.length = i;
                break;
              }
            }
          } else if (m[2]) {
            const tagName = m[2].toLowerCase();
            const attrStr = m[3] || '';
            const selfClose = Boolean(m[4]) || VOID_TAGS.has(tagName);
            const node = makeEl(tagName, doc);
            const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
            let am;
            while ((am = attrRe.exec(attrStr)) !== null) {
              const ak = am[1];
              const av = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
              node.setAttribute(ak, decodeEntities(av));
            }
            stack[stack.length - 1].appendChild(node);
            if (!selfClose) stack.push(node);
          } else if (m[5]) {
            const txt = decodeEntities(m[5]);
            if (txt) {
              const tNode = makeEl('#text', doc);
              tNode.nodeType = 3;
              tNode._text = txt;
              stack[stack.length - 1].appendChild(tNode);
            }
          }
        }
      }
    });

    const matchSingle = (node, part) => {
      if (node.nodeType !== 1) return false;
      let rest = part.trim();
      if (!rest) return false;
      const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
      if (tagMatch) {
        if (node.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
        rest = rest.slice(tagMatch[0].length);
      }
      for (const idM of rest.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
        if (node.id !== idM[1] && node.getAttribute('id') !== idM[1]) return false;
      }
      rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
      for (const clsM of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
        if (!node.classList.contains(clsM[1])) return false;
      }
      rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
      for (const attrM of rest.matchAll(/\[([a-zA-Z0-9_:-]+)(?:(\^=|\$=|\*=|=)"([^"]*)")?\]/g)) {
        const attrName = attrM[1];
        const op = attrM[2];
        const expected = attrM[3];
        if (!node.hasAttribute(attrName)) return false;
        if (op) {
          const actual = String(node.getAttribute(attrName) || '');
          if (op === '=' && actual !== expected) return false;
          if (op === '^=' && !actual.startsWith(expected)) return false;
          if (op === '$=' && !actual.endsWith(expected)) return false;
          if (op === '*=' && !actual.includes(expected)) return false;
        }
      }
      rest = rest.replace(/\[[a-zA-Z0-9_:-]+(?:(?:\^=|\$=|\*=|=)"[^"]*")?\]/g, '');
      if (rest.trim()) return false;
      return true;
    };

    const matchChain = (node, chainStr) => {
      const segments = chainStr.trim().split(/\s+/);
      if (!matchSingle(node, segments[segments.length - 1])) return false;
      let cur = node.parentElement;
      for (let i = segments.length - 2; i >= 0; i--) {
        while (cur && !matchSingle(cur, segments[i])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
      }
      return true;
    };

    el.querySelectorAll = selector => {
      const groups = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
      const out = [];
      const walk = parent => {
        for (const ch of parent.children || []) {
          if (ch.nodeType === 1 && groups.some(g => matchChain(ch, g))) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    };
    el.querySelector = selector => el.querySelectorAll(selector)[0] || null;
    return el;
  }

  const winListeners = {};
  const win = {
    innerWidth,
    innerHeight,
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
    removeEventListener(type, fn) { if (winListeners[type]) winListeners[type] = winListeners[type].filter(x => x !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev.type] || []).slice()) fn(ev); }
  };

  const doc = {
    activeElement: null,
    defaultView: win,
    createElement: tag => makeEl(tag, doc)
  };
  doc.documentElement = makeEl('html', doc);
  doc.documentElement.clientWidth = innerWidth;
  doc.documentElement.clientHeight = innerHeight;
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.getElementById = id => doc.documentElement.querySelector(`#${id}`);
  doc.querySelector = sel => doc.documentElement.querySelector(sel);
  doc.querySelectorAll = sel => doc.documentElement.querySelectorAll(sel);
  return { doc, win };
}

function makeSuiteContext(innerWidth = 1280, innerHeight = 800) {
  const { doc, win } = createEventStackDom(innerWidth, innerHeight);
  const modal = doc.createElement('div');
  modal.id = '__aw_codex_modal__';
  doc.body.appendChild(modal);

  const enabled = {
    weather: true,
    creature: true,
    plant: true,
    phenology: true,
    material: true,
    book: true
  };
  let covenantSignedPayload = null;

  const UI = Object.assign(createInitialUiState('『』'), {
    doc,
    codexModal: modal,
    codexOpen: true,
    codexDomain: 'master',
    scriptVersion: '2.2.0',
    snapshot: {
      location: { regionId: 'emerald_wild', regionName: '翡冷翠原野' },
      time: { year: 1, month: 3, day: 12, period: 'day', season: 'spring' },
      regions: { emerald_wild: { id: 'emerald_wild', name: '翡冷翠原野', candidates: [] } }
    }
  });

  const api = {
    pool: {
      isDomainEnabled: id => enabled[id] !== false,
      setDomainEnabled: async (id, next) => {
        enabled[id] = Boolean(next);
        return enabled[id];
      },
      getPolicy: () => ({ unlockedMode: 'down', hideSeenOnMap: false }),
      getDomainPolicy: () => ({ muted: [], down: [], up: [] }),
      getCues: () => []
    },
    domains: {
      list: () => [],
      getCatalog: domain => {
        if (domain === 'weather') return [{ id: 'w1', name: '青岚微雨', tier: 'local', summary: '轻风微雨' }];
        if (domain === 'book') return [{ id: 'b1', name: '草木手札', category: '实用工具书', secrecy: '公开', binding: '麻布线装' }];
        return [];
      },
      getEvaluatedState: () => ({ rows: [], unlocked: {}, codex: {}, entries: [] })
    },
    codex: {
      getDomainCodex: () => ({ entries: {}, unlocked: {}, naturalUnlocked: {} }),
      getRevealedIds: () => []
    },
    store: {
      getPrefs: () => ({ pureChassis: false, occultSystemEnabled: false }),
      subscribe: () => () => {},
      getWakeQuotaConfig: () => ({
        revision: 1, greenLightMaxTotal: 4, greenLightTokenBudget: 800,
        capPlant: 2, capMaterial: 2, capBook: 2, companionMaxPerTurn: 2, capMonsterBlue: 2, capWeatherPheno: 1
      })
    },
    authoring: {
      getDomainMeta: () => ({ entryPrefix: '[DLC][天气]', capabilities: ['studioEditor'] }),
      getCovenant: () => ({
        clauses: COVENANT_CLAUSES,
        dedication: AUTHOR_DEDICATION,
        tip: COVENANT_AUTHOR_TIP,
        scriptVersion: '2.2.0'
      }),
      createDefaultDevForm: () => ({ name: '' }),
      buildAuthoringGuideText: () => 'guide'
    }
  };

  let shell = null;
  let registry = null;
  const ctx = {
    UI,
    host: win,
    opts: {
      api,
      scriptVersion: '2.2.0',
      onCovenantSigned: payload => { covenantSignedPayload = payload; }
    },
    savePrefs: () => {},
    renderAll: () => ctx.renderCodexModal(true),
    renderCodexModal: () => {
      if (!shell) return;
      const vis = registry.getVisiblePages(ctx);
      if (vis.length && !vis.some(p => p.id === UI.codexDomain)) UI.codexDomain = vis[0].id;
      ensureWorkbenchShell(modal, ctx);
      registry.renderActivePage(shell, { forceRebuild: true, domainChanged: true });
    },
    requestRender: () => ctx.renderCodexModal(true),
    onDomainSwitch: domain => {
      UI.codexDomain = domain;
      ctx.renderCodexModal(true);
    }
  };

  registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  ctx.devStudio = createDevStudioController(ctx);
  registerBuiltinCodexPages(ctx, registry);
  shell = ensureWorkbenchShell(modal, ctx);
  ctx.renderCodexModal(true);

  return {
    doc,
    win,
    modal,
    shell,
    UI,
    ctx,
    registry,
    enabled,
    getSignedPayload: () => covenantSignedPayload
  };
}

test('共创公约数据链修复：通过 authoring.getCovenant() 渲染全部 4 条条款、寄语与提示并可完成签署', () => {
  const fx = makeSuiteContext(1280, 800);
  fx.UI.codexDomain = 'weather';
  fx.UI.codexCovenantOpen = true;
  fx.ctx.devStudio.renderCovenantSubview(fx.shell);

  const checks = fx.shell.bodyDiv.querySelectorAll('[data-aw-cov-chk]');
  assert.equal(checks.length, 4, 'covenant renders all 4 clauses from authoring.getCovenant()');
  assert.ok(fx.shell.bodyDiv.innerHTML.includes(COVENANT_CLAUSES[0].title), 'renders first clause title');
  assert.ok(fx.shell.bodyDiv.innerHTML.includes(COVENANT_CLAUSES[3].title), 'renders fourth clause title');
  assert.ok(fx.shell.bodyDiv.innerHTML.includes(COVENANT_AUTHOR_TIP), 'renders covenant tip');

  const signBtn = fx.shell.bodyDiv.querySelector('[data-aw-cov-act="sign"]');
  assert.ok(signBtn && signBtn.disabled, 'sign button starts disabled until all 4 clauses are checked');

  for (const chk of checks) {
    chk.checked = true;
    chk.onchange({ stopPropagation() {} });
  }
  assert.equal(signBtn.disabled, false, 'sign button becomes enabled after checking all 4 clauses');
  signBtn.onclick({ stopPropagation() {} });
  assert.equal(fx.UI.covenantSigned, true, 'clicking sign marks UI.covenantSigned = true');
  assert.equal(fx.UI.covenantSignedVersion, '2.2.0', 'records signed version');
  const curtain = fx.modal.querySelector('.aw-curtain-stage');
  assert.ok(curtain && curtain.innerHTML.includes(AUTHOR_DEDICATION.line1), 'dedication curtain renders AUTHOR_DEDICATION.line1');
  assert.ok(curtain.innerHTML.includes(AUTHOR_DEDICATION.line2), 'dedication curtain renders AUTHOR_DEDICATION.line2');
  destroyWorkbenchShell(fx.shell);
});

test('总控六域「图鉴启用」按钮组：含独立植物开关，魔物/植物独立联动生物书签，关闭天象提示保留基础天气预报', async () => {
  const fx = makeSuiteContext(1280, 800);
  const group = fx.shell.bodyDiv.querySelector('[data-aw-domain-toggle-group="1"]');
  assert.ok(group, 'master control renders unified 6-domain toggle group');

  const ids = ['weather', 'creature', 'plant', 'phenology', 'material', 'book'];
  for (const id of ids) {
    const btn = fx.shell.bodyDiv.querySelector(`[data-aw-domain-toggle="${id}"]`);
    assert.ok(btn, `renders toggle button for ${id}`);
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
  }
  assert.deepEqual(
    fx.registry.getVisiblePages(fx.ctx).map(p => p.id),
    ['weather', 'creature', 'phenology', 'material', 'book', 'master']
  );

  // Close plant alone: creature tab stays visible because monsters are still enabled
  await fx.shell.bodyDiv.querySelector('[data-aw-domain-toggle="plant"]').onclick({ stopPropagation() {} });
  assert.equal(fx.enabled.plant, false);
  assert.equal(fx.enabled.creature, true);
  assert.ok(fx.shell.domainTabs.querySelector('[data-aw-cx-domain="creature"]'), 'creature tab stays visible when only plant is disabled');

  // Close creature too: now both monster & plant are off -> creature tab hides
  await fx.shell.bodyDiv.querySelector('[data-aw-domain-toggle="creature"]').onclick({ stopPropagation() {} });
  assert.equal(fx.enabled.creature, false);
  assert.equal(fx.shell.domainTabs.querySelector('[data-aw-cx-domain="creature"]'), null, 'creature tab hides once both creature & plant are off');

  // Re-enable plant alone: creature tab immediately reappears (showing plant view)
  await fx.shell.bodyDiv.querySelector('[data-aw-domain-toggle="plant"]').onclick({ stopPropagation() {} });
  assert.equal(fx.enabled.plant, true);
  assert.ok(fx.shell.domainTabs.querySelector('[data-aw-cx-domain="creature"]'), 'creature tab reappears when plant is re-enabled');
  await fx.shell.bodyDiv.querySelector('[data-aw-domain-toggle="creature"]').onclick({ stopPropagation() {} });

  // Close weather in master control
  await fx.shell.bodyDiv.querySelector('[data-aw-domain-toggle="weather"]').onclick({ stopPropagation() {} });
  assert.equal(fx.enabled.weather, false);
  const hint = fx.shell.bodyDiv.querySelector('[data-aw-domain-toggle-hint="1"]').textContent;
  assert.ok(hint.includes('保留基础天气预报，仅关闭特殊天象与偶遇注入'), 'weather disabled hint uses required copy');
  assert.equal(fx.shell.domainTabs.querySelector('[data-aw-cx-domain="weather"]'), null, 'weather right-side tab hidden when closed');

  // Weather page still renders statically without throwing and displays 唤醒已关闭
  const weatherPage = fx.registry.getPage('weather');
  assert.doesNotThrow(() => weatherPage.render(fx.ctx, fx.shell, fx.registry.getPageState('weather'), { forceRebuild: true }));
  assert.ok(fx.shell.headDiv.innerHTML.includes('唤醒已关闭'), 'weather static view shows 唤醒已关闭 badge');

  // Re-enable weather from master control -> tab immediately reappears
  fx.UI.codexDomain = 'master';
  fx.ctx.renderCodexModal(true);
  await fx.shell.bodyDiv.querySelector('[data-aw-domain-toggle="weather"]').onclick({ stopPropagation() {} });
  assert.equal(fx.enabled.weather, true);
  assert.ok(fx.shell.domainTabs.querySelector('[data-aw-cx-domain="weather"]'), 'weather tab reappears upon re-enable');
  destroyWorkbenchShell(fx.shell);
});

test('生物书签关闭双选弹窗 + 纸条抽离克隆层与确认弹窗锚定 .aw-book-case', async () => {
  const fx = makeSuiteContext(1280, 800);
  fx.UI.codexDomain = 'creature';
  fx.ctx.renderCodexModal(true);

  const creatureTab = fx.shell.domainTabs.querySelector('[data-aw-cx-domain="creature"]');
  creatureTab.getBoundingClientRect = () => ({ left: 1080, top: 220, width: 32, height: 64 });

  // Drag creature tab past threshold -> tear strip spawns on body & slot becomes ghost
  fx.shell.domainTabs.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 9, clientX: 1090, clientY: 240, target: creatureTab });
  fx.win.dispatchEvent({ type: 'pointermove', pointerId: 9, clientX: 1132, clientY: 244, preventDefault() {} });
  const strip = fx.doc.body.querySelector('[data-aw-tab-tear-strip="1"]');
  assert.ok(strip, 'dragging desktop bookmark spawns tear-off paper strip');
  assert.ok(creatureTab.classList.contains('aw-tab-slot-ghost'), 'original slot keeps ghost outline');
  assert.ok(strip.classList.contains('is-ready-close'), 'tear strip highlights once past 28px threshold');

  fx.win.dispatchEvent({ type: 'pointerup', pointerId: 9, clientX: 1132, clientY: 244 });
  assert.ok(fx.UI.codexConfirmDialog, 'releasing past threshold immediately opens confirm dialog');
  const bookCase = fx.modal.querySelector('.aw-book-case');
  assert.ok(bookCase && bookCase.querySelector('[data-aw-codex-confirm-overlay="1"]'), 'confirm overlay mounts inside .aw-book-case so grey veil matches rounded book');

  const choiceInputs = fx.modal.querySelectorAll('[data-aw-confirm-choice="1"]');
  assert.equal(choiceInputs.length, 2, 'creature close dialog offers both monster and plant checkboxes');
  assert.deepEqual(choiceInputs.map(el => el.value), ['creature', 'plant']);

  // Uncheck both -> accept button disables
  const acceptBtn = fx.modal.querySelector('[data-aw-creature-fragment-confirm="accept"]');
  choiceInputs.forEach(inp => { inp.checked = false; inp.onchange({ stopPropagation() {} }); });
  assert.equal(acceptBtn.disabled, true, 'confirm disabled when neither creature nor plant is selected');

  // Check only plant -> closes plant, keeps creature & tab visible
  choiceInputs[1].checked = true;
  choiceInputs[1].onchange({ stopPropagation() {} });
  assert.equal(acceptBtn.disabled, false);
  acceptBtn.onclick({ stopPropagation() {} });
  await new Promise(r => setTimeout(r, 240));
  assert.equal(fx.enabled.plant, false, 'plant disabled');
  assert.equal(fx.enabled.creature, true, 'monster stays enabled');
  assert.ok(fx.shell.domainTabs.querySelector('[data-aw-cx-domain="creature"]'), 'creature tab stays visible when only plant was closed');
  assert.equal(fx.doc.body.querySelector('[data-aw-tab-tear-strip="1"]'), null, 'tear strip cleans up cleanly after settling');

  // Drag creature tab again when only monster remains -> single confirm closes remaining monster & hides tab
  const creatureTab2 = fx.shell.domainTabs.querySelector('[data-aw-cx-domain="creature"]');
  fx.shell.domainTabs.dispatchEvent({ type: 'dblclick', target: creatureTab2, preventDefault() {}, stopPropagation() {} });
  assert.equal(fx.modal.querySelectorAll('[data-aw-confirm-choice="1"]').length, 0, 'single remaining sub-domain shows direct confirm');
  assert.ok(fx.modal.querySelector('[data-aw-codex-confirm-overlay="1"]').innerHTML.includes('魔物'));
  fx.modal.querySelector('[data-aw-creature-fragment-confirm="accept"]').onclick({ stopPropagation() {} });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(fx.enabled.creature, false);
  assert.equal(fx.shell.domainTabs.querySelector('[data-aw-cx-domain="creature"]'), null, 'creature tab hides after last remaining sub-domain closes');
  destroyWorkbenchShell(fx.shell);
});

test('桌面端右侧书签双击与外拖关闭手势：超阈值弹轻量确认层、未超阈值不触发、总控标签免疫；移动端禁用手势', async () => {
  // Desktop 1280x800
  const desk = makeSuiteContext(1280, 800);
  desk.UI.codexDomain = 'weather';
  desk.ctx.renderCodexModal(true);

  // Master tab ignores dblclick
  const masterTab = desk.shell.domainTabs.querySelector('[data-aw-cx-domain="master"]');
  desk.shell.domainTabs.dispatchEvent({ type: 'dblclick', target: masterTab, preventDefault() {}, stopPropagation() {} });
  assert.ok(!desk.UI.codexConfirmDialog, 'master tab never triggers quick-close dialog');

  // Double-click weather tab opens lightweight confirm dialog with required weather copy
  const weatherTab = desk.shell.domainTabs.querySelector('[data-aw-cx-domain="weather"]');
  desk.shell.domainTabs.dispatchEvent({ type: 'dblclick', target: weatherTab, preventDefault() {}, stopPropagation() {} });
  assert.ok(desk.UI.codexConfirmDialog, 'desktop dblclick on weather tab opens confirm dialog');
  const dialogEl = desk.modal.querySelector('[data-aw-codex-confirm-overlay="1"]');
  assert.ok(dialogEl && dialogEl.innerHTML.includes('保留基础天气预报，仅关闭特殊天象与偶遇注入'));

  // Confirm closes weather, hides weather tab, and switches active domain away from weather
  const confirmBtn = dialogEl.querySelector('[data-aw-creature-fragment-confirm="accept"]');
  confirmBtn.onclick({ stopPropagation() {} });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(desk.enabled.weather, false);
  assert.equal(desk.shell.domainTabs.querySelector('[data-aw-cx-domain="weather"]'), null);
  assert.notEqual(desk.UI.codexDomain, 'weather', 'auto-switches away from newly closed active domain');

  // Sub-threshold outward drag (16px < 28px) on book tab must NOT open confirm dialog
  const bookTab = desk.shell.domainTabs.querySelector('[data-aw-cx-domain="book"]');
  desk.shell.domainTabs.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 1, clientX: 900, clientY: 300, target: bookTab });
  desk.win.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 916, clientY: 301, preventDefault() {} });
  desk.win.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 916, clientY: 301 });
  assert.ok(!desk.UI.codexConfirmDialog, 'sub-threshold outward drag does not trigger close dialog');

  // Outward drag >= 28px (36px) on book tab triggers confirm dialog
  desk.shell.domainTabs.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 2, clientX: 900, clientY: 300, target: bookTab });
  desk.win.dispatchEvent({ type: 'pointermove', pointerId: 2, clientX: 936, clientY: 302, preventDefault() {} });
  assert.ok(bookTab.classList.contains('aw-tab-drag-close-ready'), 'marks drag-ready visual state past threshold');
  desk.win.dispatchEvent({ type: 'pointerup', pointerId: 2, clientX: 936, clientY: 302 });
  assert.ok(desk.UI.codexConfirmDialog, 'outward drag past threshold opens close confirm dialog');
  const bookDialog = desk.modal.querySelector('[data-aw-codex-confirm-overlay="1"]');
  bookDialog.querySelector('[data-aw-creature-fragment-confirm="accept"]').onclick({ stopPropagation() {} });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(desk.enabled.book, false);
  assert.equal(desk.shell.domainTabs.querySelector('[data-aw-cx-domain="book"]'), null);
  destroyWorkbenchShell(desk.shell);

  // Mobile 390x844: neither dblclick nor outward drag may trigger close dialog
  const mob = makeSuiteContext(390, 844);
  mob.UI.codexDomain = 'weather';
  mob.ctx.renderCodexModal(true);
  const mobWeatherTab = mob.shell.domainTabs.querySelector('[data-aw-cx-domain="weather"]');
  mob.shell.domainTabs.dispatchEvent({ type: 'dblclick', target: mobWeatherTab, preventDefault() {}, stopPropagation() {} });
  assert.ok(!mob.UI.codexConfirmDialog, 'mobile narrow viewport disables dblclick quick-close');
  mob.shell.domainTabs.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 3, clientX: 200, clientY: 300, target: mobWeatherTab });
  mob.win.dispatchEvent({ type: 'pointermove', pointerId: 3, clientX: 260, clientY: 300, preventDefault() {} });
  mob.win.dispatchEvent({ type: 'pointerup', pointerId: 3, clientX: 260, clientY: 300 });
  assert.ok(!mob.UI.codexConfirmDialog, 'mobile narrow viewport disables outward drag quick-close');
  destroyWorkbenchShell(mob.shell);
});
