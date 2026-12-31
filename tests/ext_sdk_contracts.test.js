'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { bootAstariaWeather } = require('../src/main');
const { createMapUiController } = require('../src/ui');
const { createSharedPrefsStore } = require('../src/storageAdapter');
const { createInitialUiState, saveUiPrefs, esc } = require('../src/ui/host/domUtils');
const { syncThemeVariablesTo } = require('../src/ui/host/docBridge');
const { showCodexDomNotice, openCodexConfirmDialog } = require('../src/ui/host/overlayManager');
const { renderUiIcon } = require('../src/icons');
const { renderCodexDetailCard } = require('../src/ui/units/loreArticleUnit');
const { updateWorkbenchShellHeader } = require('../src/ui/units/splitShellUnit');
const { worldbookHost } = require('./pack5in1_turn_fixture');

function sdkHost() {
  const saved = new Map([['aw_codex_hero_seen_v2_0_0', '1']]);
  const localStorage = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k) };
  const win = { localStorage, innerWidth: 1280, innerHeight: 800 };
  const doc = { defaultView: win, querySelector: s => s.includes('#chat') ? doc.body : null, querySelectorAll: () => [], getElementById: () => null };
  doc.createElement = tagName => {
    const attrs = new Map(), values = new Map();
    return {
      ownerDocument: doc, tagName, children: [], innerHTML: '',
      style: { setProperty: (k, v) => values.set(k, v), getPropertyValue: k => values.get(k) || '', removeProperty: k => values.delete(k) },
      setAttribute: (k, v) => attrs.set(k, v), getAttribute: k => attrs.get(k), removeAttribute: k => attrs.delete(k),
      addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
      appendChild(child) { this.children.push(child); child.parentNode = child.parentElement = this; return child; },
      remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); }
    };
  };
  doc.head = doc.createElement('head'); doc.body = doc.createElement('body'); doc.documentElement = doc.createElement('html');
  win.top = win; win.document = doc;
  localStorage.setItem('__astaria_weather_theme_cache__', JSON.stringify({ '--theme-card-bg': '#ffffff', '--theme-text-primary': '#222222' }));
  return win;
}

function controller(t) {
  const host = sdkHost(), prefs = createSharedPrefsStore(host.localStorage, {});
  const store = { getPrefs: prefs.snapshot, patchPrefs: prefs.patch, subscribe: (_, cb) => prefs.subscribe(() => cb(['prefs'])) };
  const ctrl = createMapUiController(host, { api: { store } });
  const sdk = host.AstariaWeather.ui;
  t.after(() => { sdk.unregisterCodexPage('night'); ctrl.destroy(); });
  ctrl.UI.doc = host.document;
  ctrl.UI.codexOpen = true;
  return { host, ctrl, sdk, store, UI: ctrl.UI };
}

test('B1/B3/B4/B7: managed page, paired host restoration, post-render dots and original units', t => {
  const { host, ctrl, sdk, UI } = controller(t);
  for (const [k, fn] of Object.entries({ esc, renderUiIcon, renderCodexDetailCard, openCodexConfirmDialog, showCodexDomNotice })) {
    assert.equal(typeof fn, 'function'); assert.equal(sdk.units[k], fn);
  }
  assert.equal(sdk.units.esc('<'), '&lt;');
  assert.match(sdk.units.renderUiIcon('book', 16), /svg/);
  assert.match(sdk.units.renderCodexDetailCard({}), /aw-codex-detail-card/);
  let dot = false, next = false, ctx;
  const def = { id: 'night', colorScheme: 'dark', styleCss: '.night{color:white}',
    themeTokens: { '--aw-book-ink': '#fff', '--theme-card-bg': '#111', '--aw-sdk': 'var(--aw-book-ink)',
      '--bad-key': '1', 'display': 'block', '--aw-url': 'URL (evil)', '--aw-brace': 'a}', '--theme-semi': 'red; color:blue', '--aw-escape': 'u\\72l(evil)' },
    hasRedDot: () => dot, render(c) { ctx = c; dot = next; } };
  const styles = () => host.document.head.children.filter(n => n.getAttribute('data-aw-codex-page-style'));
  UI.codexDomain = 'night';
  sdk.registerCodexPage(def);
  assert.equal(styles().length, 1);
  const cm = UI.codexModal, tabs = cm._awShell.domainTabs, value = cm.style.getPropertyValue;
  assert.deepEqual(Object.keys(ctx.pageRegistry.getPage('night').themeTokens), ['--aw-book-ink', '--theme-card-bg', '--aw-sdk']);
  syncThemeVariablesTo(cm, host.document, host);
  assert.equal(value('color-scheme'), 'dark'); assert.equal(value('--theme-card-bg'), '#111');
  assert.equal(value('--aw-book-ink'), '#fff');
  for (next of [true, false]) {
    ctx.requestRender(true);
    // The SDK fixture stores serialized markup; inspect only this button, not its neighbours on the rail.
    const night = [...tabs.innerHTML.matchAll(/<button\b([^>]*\bdata-aw-cx-domain="night"[^>]*)>([\s\S]*?)<\/button>/g)];
    assert.equal(night.length, 1);
    assert.match(night[0][1], /\stitle="night"/);
    assert.equal(night[0][2], next ? 'night<span class="aw-red-dot" data-aw-red-dot="1"></span>' : 'night');
  }
  const original = styles()[0];
  sdk.registerCodexPage({ ...def, styleCss: '.night{color:gray}' });
  assert.equal(styles().length, 1); assert.equal(styles()[0].id, original.id);
  assert.equal(styles()[0].textContent, '.night{color:gray}');
  ctrl.setActiveTab('master');
  assert.equal(value('color-scheme'), 'light'); assert.equal(value('--theme-card-bg'), '#ffffff');
  assert.equal(value('--aw-book-ink'), ''); assert.equal(value('--aw-sdk'), '');
  sdk.unregisterCodexPage('night'); assert.equal(styles().length, 0);
  sdk.registerCodexPage(def); ctrl.destroy(); assert.equal(styles().length, 0);
});

test('B2: implicit browse is temporary per-page; explicit toggles and weather retain control', t => {
  const { UI, sdk, ctrl } = controller(t);
  let ctx, state, explicit = 0;
  UI.codexDomain = 'night';
  sdk.registerCodexPage({ id: 'night', render(c, shell, st) { ctx = c; state = st; } });
  const button = {};
  const headDiv = { querySelector: s => s.includes('toggle-browse-all') ? button : null, querySelectorAll: () => [] };
  const click = onToggle => {
    updateWorkbenchShellHeader({ headDiv }, { ctx, browseToggle: { onToggle }, onRender() {} });
    button.onclick({});
  };
  click(); assert.equal(state.browseAll, true); assert.equal(state._ephemeralBrowseAll, true); assert.equal(UI.codexBrowseAll, false);
  ctrl.setActiveTab('master'); assert.equal(state.browseAll, false);
  ctrl.setActiveTab('night'); click(() => explicit++); assert.equal(explicit, 1); assert.equal(state.browseAll, false);
  click(); UI.codexOpen = false; ctx.requestRender(true); assert.equal(state.browseAll, false);
  UI.codexDomain = 'weather'; click(); assert.equal(UI.codexBrowseAll, true);
});

test('B5: only custom pages receive switches; layout saves preserve visibility and disabling forces fallback', t => {
  const { host, ctrl, UI, sdk, store } = controller(t);
  ctrl.setActiveTab('master');
  const body = UI.codexModal._awShell.bodyDiv;
  assert.match(body.innerHTML, /图鉴启用/); assert.doesNotMatch(body.innerHTML, /附属扩展页签/);
  sdk.registerCodexPage({ id: 'night', label: '夜航', render() {} });
  assert.match(body.innerHTML, /附属扩展页签/); assert.match(body.innerHTML, /data-aw-custom-page="night" aria-pressed="true"/);
  ctrl.setActiveTab('night');
  store.patchPrefs({ disabledCustomPages: ['night', 'night', 'master'] });
  assert.ok(['master', 'weather'].includes(UI.codexDomain));
  assert.doesNotMatch(UI.codexModal._awShell.domainTabs.innerHTML, /data-aw-cx-domain="night"/);
  ctrl.setActiveTab('master'); assert.match(body.innerHTML, /data-aw-custom-page="night" aria-pressed="false"/);
  saveUiPrefs(host, createInitialUiState());
  assert.deepEqual(store.getPrefs().disabledCustomPages, ['night', 'master']);
  sdk.unregisterCodexPage('night'); assert.doesNotMatch(body.innerHTML, /附属扩展页签/);
});

test('B7/B8: ready and committed delete rollback are observable once on TOP without changing existing subscriptions', { timeout: 15000 }, async t => {
  const events = new Map(), calls = [], vars = { astaria_weather_seed: 'sdk' };
  const chat = ['出发', '去书店', '站在门口'].map((message, message_id) => ({ message, message_id, is_user: message_id === 1, complete: true }));
  const host = { ...worldbookHost(), CustomEvent,
    dispatchEvent(e) { calls.push(e); },
    tavern_events: { MESSAGE_DELETED: 'delete', CHAT_CHANGED: 'change' },
    eventOn(k, fn) { events.set(k, fn); return () => events.delete(k); },
    getLastMessageId: () => chat.length - 1,
    getChatMessages(range) { const [a, b = a] = String(range).split('-').map(Number); return chat.slice(a, b + 1); },
    getVariables: opt => opt.type === 'message' ? { stat_data: { 世界: { 地点: '索伦蒂斯王城', 时间: '489年5月5日 12:00' } } } : vars,
    insertOrAssignVariables: patch => Object.assign(vars, patch)
  };
  bootAstariaWeather(host); t.after(() => host.__astariaWeatherTeardown?.());
  const sdk = host.AstariaWeather;
  let callback; sdk.onReady(v => { callback = v; });
  const { api, ui } = await sdk.ready;
  sdk._finishReady();
  assert.equal(sdk.isReady, true); assert.equal(callback.ui, ui); assert.ok(ui);
  assert.equal(calls.length, 1); assert.equal(calls[0].type, 'astaria:ready');
  assert.equal(calls[0].detail.api, api); assert.equal(calls[0].detail.ui, ui);
  assert.equal(api.store.getLastRollbackCutoff(), null);
  const rollbacks = [], unrelated = [];
  const off = api.store.subscribe(['rollback'], topics => rollbacks.push([topics, api.store.getLastRollbackCutoff()]));
  api.store.subscribe(['prefs'], topics => unrelated.push(topics));
  chat.pop(); events.get('delete')();
  for (let n = 0; n < 100 && !rollbacks.length; n++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(rollbacks, [[['rollback'], 1]]); assert.ok(Object.isFrozen(rollbacks[0][0]));
  assert.deepEqual(unrelated, []); assert.equal(calls.length, 2); assert.equal(calls[1].type, 'astaria:floor-rollback');
  assert.deepEqual(calls[1].detail, { cutoffFloor: 1 });
  off(); events.get('change')(); assert.equal(api.store.getLastRollbackCutoff(), null);
});
