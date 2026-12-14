'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { Z_LAYER, mountOverlayPortal } = require('../src/ui/host/docBridge');
const {
  createCodexPageRegistry,
  createCanonicalPeekState,
  ensureCanonicalPageState,
  clearPagePeek,
  peekPageEntryFull,
  togglePageEntryTitlePeek,
  togglePageEntryFragmentPeek,
  setPageEntryImagePeek,
  resolveEntryPeekView
} = require('../src/ui/registry/codexPageRegistry');
const {
  recordCodexManualEntry,
  revokeCodexManualEntries,
  resetCodexManualEntry
} = require('../src/ui/host/overlayManager');
const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
const { getAwStudioCss } = require('../src/ui/styles/studioStyles');
const { runStudioSaveTransaction } = require('../src/ui/studio/studioShared');
const { createStudioCovenantHelper } = require('../src/ui/studio/covenantSubview');
const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
const { creatureResourceCreateMaterialCodexPage } = require('../src/ui/pages/materialCodexPage');
const { createPhenologyCodexPage } = require('../src/ui/pages/phenologyCodexPage');
const { createWeatherCodexPage } = require('../src/ui/pages/weatherCodexPage');

test('Frontend Unification Step 1: canonical pageState.peek & resolveEntryPeekView single-section revert after full peek', () => {
  const pageState = ensureCanonicalPageState({ search: '', selectedId: 'entry_1' });
  assert.ok(pageState.peek && pageState.peek.fields instanceof Set);

  let view = resolveEntryPeekView(pageState, 'entry_1', false, false);
  assert.equal(view.any, false);
  assert.equal(view.isLockedBase, true);
  assert.equal(view.isRevealed, false);

  const allKeys = ['appearance', 'habitat', 'usage'];
  peekPageEntryFull(pageState, 'entry_1', allKeys, true);
  view = resolveEntryPeekView(pageState, 'entry_1', false, false);
  assert.equal(view.any, true);
  assert.equal(view.full, true);
  assert.equal(view.title, true);
  assert.equal(view.image, true);
  assert.equal(view.isLockedBase, true, 'isLockedBase remains true during peek so rehide button renders');
  assert.equal(view.isRevealed, true, 'isRevealed becomes true during full peek');

  // Single-section revert after full peek: clicking 'habitat' closes only 'habitat', keeping others open
  togglePageEntryFragmentPeek(pageState, 'entry_1', 'habitat', allKeys);
  view = resolveEntryPeekView(pageState, 'entry_1', false, false);
  assert.equal(view.full, false);
  assert.equal(view.partial, true);
  assert.equal(view.title, true);
  assert.equal(view.fields.has('appearance'), true);
  assert.equal(view.fields.has('habitat'), false);
  assert.equal(view.fields.has('usage'), true);

  // Title toggle after full peek
  togglePageEntryTitlePeek(pageState, 'entry_1', allKeys);
  view = resolveEntryPeekView(pageState, 'entry_1', false, false);
  assert.equal(view.title, false);
  assert.equal(view.any, true);

  // Image peek toggle
  setPageEntryImagePeek(pageState, 'entry_1', false);
  view = resolveEntryPeekView(pageState, 'entry_1', false, false);
  assert.equal(view.image, false);

  // Different entry does not inherit peek state
  const otherView = resolveEntryPeekView(pageState, 'entry_2', false, false);
  assert.equal(otherView.any, false);
  assert.equal(otherView.image, false);

  clearPagePeek(pageState);
  view = resolveEntryPeekView(pageState, 'entry_1', false, false);
  assert.equal(view.any, false);
});

test('Frontend Unification Step 1 & Bug 5: resolveStudioDomain routes creature/plant/material/phenology/weather accurately', () => {
  const UI = { creatureCodex: { subkind: 'all' } };
  const ctx = { UI, opts: {} };
  const weatherPage = createWeatherCodexPage(ctx);
  const creaturePage = createCreatureCodexPage(ctx);
  const materialPage = creatureResourceCreateMaterialCodexPage(ctx);
  const phenologyPage = createPhenologyCodexPage(ctx);

  assert.equal(creaturePage.resolveStudioDomain(ctx), 'creature');
  UI.creatureCodex.subkind = 'plant';
  assert.equal(creaturePage.resolveStudioDomain(ctx), 'plant', 'Plant subview under creature page routes [制作台] to plant tab');
  UI.creatureCodex.subkind = 'all';
  UI.creatureCodex._selectedKind = 'plant';
  assert.equal(creaturePage.resolveStudioDomain(ctx), 'plant', 'Selected plant entry routes [制作台] to plant tab');
  assert.equal(materialPage.resolveStudioDomain(ctx), 'material', 'Material page routes [制作台] to material tab');
  assert.equal(phenologyPage.resolveStudioDomain(ctx), 'phenology');
  assert.ok(weatherPage);
});

test('Frontend Unification Step 1: Error Boundary reset clears crashing search terms across pageState and UI mirrors', () => {
  const UI = {
    codexDomain: 'creature',
    codexSearch: '崩溃词',
    creatureCodex: { search: '崩溃词', subkind: 'plant' }
  };
  let rerendered = false;
  const registry = createCodexPageRegistry({
    UI,
    requestRender: () => { rerendered = true; }
  });
  registry.registerPage({
    id: 'creature',
    label: '生物',
    initialState: () => ensureCanonicalPageState({ search: '崩溃词', selectedId: 'bad_id' }),
    render() {
      throw new Error('simulated search crash');
    }
  });

  let resetBtn = { onclick: null };
  const shell = {
    filterDiv: { style: {} },
    bodyDiv: {
      innerHTML: '',
      setAttribute() {},
      getAttribute() { return ''; },
      querySelector(sel) {
        if (sel === '[data-aw-error-recover="weather"]') return resetBtn;
        return null;
      }
    }
  };

  registry.renderActivePage(shell);

  assert.ok(shell.bodyDiv.innerHTML.includes('渲染异常'));
  assert.equal(typeof resetBtn.onclick, 'function');

  // Clicking the Error Boundary reset button must clear search terms so re-render cannot loop
  resetBtn.onclick({ stopPropagation() {} });
  const st = registry.getPageState('creature');
  assert.equal(st.search, '');
  assert.equal(UI.codexSearch, '');
  assert.equal(UI.creatureCodex.search, '');
  assert.equal(rerendered, true);
});

test('Frontend Unification Step 2: unified manualRecord / revokeManualEntries / resetManualEntry facade calls api.codex + UI mirrors', () => {
  const calls = [];
  const UI = {};
  const opts = {
    api: {
      codex: {
        manualRecord(ref, meta) { calls.push(['record', ref, meta]); return { ok: true }; },
        revokeManualRecord(ref) { calls.push(['revoke', ref]); return { ok: true }; },
        resetEntry(ref) { calls.push(['reset', ref]); return { ok: true }; }
      }
    }
  };

  recordCodexManualEntry(UI, opts, 'plant', 'plant_moon_herb', { firstAt: '手动补录', aliases: ['月光草'] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'record');
  assert.equal(calls[0][1].domain, 'plant');
  assert.equal(calls[0][1].entryId, 'plant_moon_herb');
  assert.ok(UI.plantManualUnlocked.plant_moon_herb);

  revokeCodexManualEntries(UI, opts, 'plant', 'plant_moon_herb');
  assert.equal(calls.at(-1)[0], 'revoke');
  assert.equal(UI.plantManualUnlocked.plant_moon_herb, undefined);
  assert.equal(UI.plantRevokedManual.plant_moon_herb, true);

  recordCodexManualEntry(UI, opts, 'custom_alchemy', 'potion_1', { firstAt: '手动补录' });
  assert.ok(UI.customManualUnlocked.custom_alchemy.potion_1);
  resetCodexManualEntry(UI, opts, 'custom_alchemy', 'potion_1');
  assert.equal(calls.at(-1)[0], 'reset');
  assert.equal(UI.customManualUnlocked.custom_alchemy.potion_1, undefined);
});

test('Frontend Unification Step 3: Z_LAYER monotonic hierarchy and mountOverlayPortal', () => {
  const order = [
    Z_LAYER.MAP_CANVAS,
    Z_LAYER.MAP_HUD,
    Z_LAYER.FLOATING_BOOK,
    Z_LAYER.FLOATING_BOOK_DRAG,
    Z_LAYER.MINI_CODEX,
    Z_LAYER.CODEX_MODAL,
    Z_LAYER.MEMO_BOOK,
    Z_LAYER.CHANGELOG_MODAL,
    Z_LAYER.TEXT_POPOVER,
    Z_LAYER.LIGHTBOX,
    Z_LAYER.TOAST
  ];
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i] > order[i - 1], `Z_LAYER index ${i} (${order[i]}) must be > index ${i - 1} (${order[i - 1]})`);
  }

  const codexCss = getAwCodexCss();
  assert.ok(!codexCss.includes('2147483000'), 'codexStyles.js must not override #__aw_codex_modal__ to 2147483000 above lightbox/changelog');
  assert.ok(codexCss.includes(String(Z_LAYER.CODEX_MODAL)));

  const nodes = new Map();
  const bodyChildren = [];
  const fakeDoc = {
    body: {
      appendChild(el) {
        el.parentElement = this;
        el.isConnected = true;
        bodyChildren.push(el);
        if (el.id) nodes.set(el.id, el);
      }
    },
    getElementById(id) { return nodes.get(id) || null; },
    createElement(tag) {
      const attrs = {};
      return {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        style: { setProperty() {} },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k]; },
        removeAttribute(k) { delete attrs[k]; }
      };
    }
  };

  const portal = mountOverlayPortal(fakeDoc, null, {
    id: '__aw_test_portal__',
    zLayer: 'LIGHTBOX',
    attrs: { 'data-aw-ignore': '1' },
    syncTheme: false
  });
  assert.ok(portal);
  assert.equal(portal.style.zIndex, String(Z_LAYER.LIGHTBOX));
  assert.equal(portal.getAttribute('data-aw-ignore'), '1');
});

test('Frontend Unification Step 4: runStudioSaveTransaction unifies validation, saveEntry, and diagnostics', async () => {
  let statusText = '';
  let synced = null;
  let previewRendered = false;
  const form = { name: '霜晶矿', _lastCanSave: true };

  const resOk = await runStudioSaveTransaction({
    opts: {
      api: {
        authoring: {
          saveEntry(domain, payload) {
            return { ok: true, replaced: false, entryName: payload.name, bookName: '测试世界书' };
          }
        }
      }
    },
    domainId: 'material',
    form,
    payload: { name: '霜晶矿' },
    setActiveStatus: (_div, _dom, msg) => { statusText = msg; },
    syncSavedEntryToCodex: (dom, name) => { synced = [dom, name]; }
  });
  assert.equal(resOk.ok, true);
  assert.deepEqual(synced, ['material', '霜晶矿']);
  assert.ok(statusText.includes('霜晶矿'));

  const resFail = await runStudioSaveTransaction({
    opts: {
      api: {
        authoring: {
          saveEntry() {
            return { ok: false, diagnostics: [{ severity: 'error', message: 'YAML 缩进错误' }] };
          }
        }
      }
    },
    domainId: 'material',
    form,
    payload: { name: '霜晶矿' },
    setActiveStatus: (_div, _dom, msg) => { statusText = msg; },
    renderPreview: () => { previewRendered = true; }
  });
  assert.equal(resFail.ok, false);
  assert.equal(previewRendered, true);
  assert.equal(statusText, 'YAML 缩进错误');
});

test('UX Fix 1 & 2 (§200§): covenantSubview updates checkboxes and sign button in-place without innerHTML replacement', () => {
  const clauses = [
    { title: '条款一', desc: '说明一' },
    { title: '条款二', desc: '说明二' }
  ];
  const UI = { codexCovenantOpen: true };

  const chkEls = [0, 1].map(idx => ({
    checked: false,
    attrs: { 'data-aw-cov-chk': String(idx) },
    getAttribute(k) { return this.attrs[k]; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    onchange: null
  }));
  const lblEls = [0, 1].map(idx => ({
    attrs: { class: 'aw-cov-clause', 'data-aw-cov-clause': String(idx) },
    getAttribute(k) { return this.attrs[k]; },
    setAttribute(k, v) { this.attrs[k] = String(v); }
  }));
  const signBtn = {
    disabled: true,
    attrs: { class: 'aw-btn aw-btn--active aw-btn--disabled', disabled: 'disabled' },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    onclick: null
  };

  let innerHtmlWriteCount = 0;
  let storedHtml = '';
  const bodyDiv = {
    setAttribute() {},
    getAttribute() { return 'covenant'; },
    get innerHTML() { return storedHtml; },
    set innerHTML(v) { innerHtmlWriteCount++; storedHtml = v; },
    querySelector(sel) {
      if (sel === '.aw-covenant-scroll') return {};
      if (sel === '[data-aw-cov-act="sign"]') return signBtn;
      const m = sel.match(/^\[data-aw-cov-clause="(\d+)"\]$/);
      if (m) return lblEls[Number(m[1])];
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-aw-cov-chk]') return chkEls;
      return [];
    }
  };

  const ctx = {
    UI,
    opts: {},
    getAuthoringMeta: () => ({ COVENANT_VERSION: '1.0', COVENANT_CLAUSES: clauses, COVENANT_INTRO: '', COVENANT_AUTHOR_TIP: '' })
  };
  const covHelper = createStudioCovenantHelper({
    getUI: () => UI,
    getHost: () => ({}),
    getCtx: () => ctx,
    getAuthoringMeta: ctx.getAuthoringMeta,
    SCRIPT_VERSION: '1.0',
    triggerRender: () => {}
  });
  covHelper.renderCovenantSubview({ bodyDiv }, { bodyDiv });
  assert.equal(innerHtmlWriteCount, 1, 'initial render writes innerHTML once');

  // Toggle first clause: must update in-place without writing bodyDiv.innerHTML again!
  chkEls[0].checked = true;
  chkEls[0].onchange({ stopPropagation() {} });
  assert.equal(innerHtmlWriteCount, 1, 'checkbox toggle must NOT rewrite bodyDiv.innerHTML');
  assert.equal(UI._covChecks[0], true);
  assert.ok(lblEls[0].getAttribute('class').includes('aw-cov-clause--on'));
  assert.equal(signBtn.disabled, true);

  // Toggle second clause: signBtn becomes enabled in-place, still zero innerHTML rewrites
  chkEls[1].checked = true;
  chkEls[1].onchange({ stopPropagation() {} });
  assert.equal(innerHtmlWriteCount, 1, 'second checkbox toggle also updates in-place with zero innerHTML rewrites');
  assert.equal(signBtn.disabled, false);
  assert.equal(signBtn.attrs.disabled, undefined);
  assert.ok(!signBtn.attrs.class.includes('aw-btn--disabled'));

  const studioCss = getAwStudioCss();
  const codexCss = getAwCodexCss();
  assert.ok(studioCss.includes('.aw-cov-clause--on'), 'studioStyles includes active clause class');
  assert.ok(studioCss.includes('.aw-cov-clause input[type="checkbox"]::after'), 'studioStyles defines custom brass/parchment book checkbox');
  assert.ok(codexCss.includes('.aw-book-spread:has(.aw-covenant-wrap) .aw-book-spine-line { opacity: 0; pointer-events: none;'), 'codexStyles hides book spine line on covenant wrap');
});

test('UX Fix 3 (§247§): material/plant「特性与用途」stacks sub-heading chip above body text with comfortable spacing', () => {
  const codexCss = getAwCodexCss();
  assert.ok(
    codexCss.includes('.aw-creature-child { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }'),
    'aw-creature-child stacks sub-heading chip above text vertically'
  );
  assert.ok(
    codexCss.includes('.aw-creature-items { display: grid; gap: 9px; }'),
    'aw-creature-items provides comfortable 9px spacing between items'
  );
});

test('Frontend P0-2: Z_LAYER MEMO_DRAG_PROXY > MEMO_BOOK > CODEX_MODAL & zero #8b3a2b residue', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  assert.ok(Z_LAYER.MEMO_DRAG_PROXY > Z_LAYER.MEMO_BOOK, 'MEMO_DRAG_PROXY must stay above MEMO_BOOK');
  assert.ok(Z_LAYER.MEMO_BOOK > Z_LAYER.CODEX_MODAL, 'MEMO_BOOK must stay above CODEX_MODAL');
  assert.ok(Z_LAYER.MEMO_TOAST > Z_LAYER.TOAST, 'MEMO_TOAST must stay above TOAST');
  const rootDir = path.resolve(__dirname, '..');
  const walkJs = dir => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walkJs(full));
      else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  const feFiles = [
    path.join(rootDir, 'src/ui.js'),
    path.join(rootDir, 'src/icons.js'),
    path.join(rootDir, 'src/textFloat.js'),
    path.join(rootDir, 'src/memoBook.js'),
    ...walkJs(path.join(rootDir, 'src/ui'))
  ];
  const hits = [];
  for (const f of feFiles) {
    const src = fs.readFileSync(f, 'utf8');
    if (/#8b3a2b/i.test(src)) hits.push(path.relative(rootDir, f));
  }
  assert.deepEqual(hits, [], 'Frontend files must not contain #8b3a2b dark red-brown fallback: ' + hits.join(', '));
});
