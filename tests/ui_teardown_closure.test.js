'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

function createEventTarget(extra = {}) {
  const listeners = new Map();
  const target = {
    ...extra,
    addEventListener(type, callback) {
      const set = listeners.get(type) || new Set();
      set.add(callback);
      listeners.set(type, set);
    },
    removeEventListener(type, callback) {
      listeners.get(type)?.delete(callback);
    },
    dispatch(type, event) {
      for (const callback of [...(listeners.get(type) || [])]) callback(event);
    },
    listenerCount(type) { return listeners.get(type)?.size || 0; },
    listenerTypes() { return [...listeners.keys()]; }
  };
  return target;
}

function createStyle() {
  const values = new Map();
  return {
    setProperty(key, value) { values.set(key, String(value)); },
    getPropertyValue(key) { return values.get(key) || ''; },
    removeProperty(key) { values.delete(key); }
  };
}

function createModal(doc, win) {
  const attrs = new Map();
  return createEventTarget({
    ownerDocument: doc,
    style: createStyle(),
    parentElement: null,
    setAttribute(key, value) { attrs.set(key, String(value)); },
    getAttribute(key) { return attrs.has(key) ? attrs.get(key) : null; },
    removeAttribute(key) { attrs.delete(key); },
    getBoundingClientRect() { return { left: 190, top: 110, width: 820, height: 580, right: 1010, bottom: 690 }; },
    remove() { this.parentElement = null; }
  });
}

function createFakeDocument() {
  const nodes = new Map();
  const documentElement = createEventTarget({
    clientWidth: 1200,
    clientHeight: 800,
    appendChild(child) { if (child.id) nodes.set(child.id, child); child.parentElement = this; return child; }
  });
  const body = createEventTarget({ appendChild(child) { documentElement.appendChild(child); return child; } });
  const doc = createEventTarget({
    documentElement,
    body,
    head: body,
    createElement(tagName) {
      const el = createEventTarget({
        tagName: String(tagName).toUpperCase(),
        ownerDocument: doc,
        style: createStyle(),
        children: [],
        parentElement: null,
        innerHTML: '',
        setAttribute(key, value) { if (key === 'id') this.id = String(value); },
        getAttribute(key) { return key === 'id' ? this.id || null : null; },
        removeAttribute() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        appendChild(child) { this.children.push(child); child.parentElement = this; if (child.id) nodes.set(child.id, child); return child; },
        remove() { nodes.delete(this.id); this.parentElement = null; }
      });
      return el;
    },
    getElementById(id) { return nodes.get(id) || null; },
    querySelector(selector) { return selector === '#chat, #send_textarea, #send_form, #extensionsMenu, #leftSendForm, #rightSendForm' ? body : null; },
    querySelectorAll() { return []; }
  });
  return doc;
}

function createFakeWindow(doc) {
  const intervals = new Map();
  let nextInterval = 1;
  const visualViewport = createEventTarget({ width: 1200, height: 800, offsetLeft: 0, offsetTop: 0, pageLeft: 0, pageTop: 0 });
  const win = createEventTarget({
    document: doc,
    innerWidth: 1200,
    innerHeight: 800,
    visualViewport,
    getComputedStyle() { return { getPropertyValue() { return ''; } }; },
    setInterval(callback, ms) { const id = nextInterval++; intervals.set(id, { callback, ms }); return id; },
    clearInterval(id) { intervals.delete(id); }
  });
  win.top = win;
  doc.defaultView = win;
  return { win, intervals };
}

test('R3 P1 viewport clamp releases its interval and exact window listeners', () => {
  const { applyCodexModalTransform } = require('../src/ui/units/splitShellUnit');
  const { disposeCodexModalHost } = require('../src/ui/host/docBridge');
  const doc = createFakeDocument();
  const { win, intervals } = createFakeWindow(doc);
  const modal = createModal(doc, win);
  applyCodexModalTransform(modal, { doc });
  assert.equal(intervals.size, 1, 'one 250ms viewport interval is active');
  assert.equal(win.listenerCount('resize'), 1);
  assert.equal(win.listenerCount('orientationchange'), 1);
  assert.equal(win.listenerCount('scroll'), 1);
  assert.equal(win.visualViewport.listenerCount('resize'), 1);
  disposeCodexModalHost(modal);
  assert.equal(intervals.size, 0, 'destroy clears the viewport interval');
  assert.equal(modal._awFsInterval, null);
  assert.equal(win.listenerCount('resize'), 0);
  assert.equal(win.listenerCount('orientationchange'), 0);
  assert.equal(win.listenerCount('scroll'), 0);
  assert.equal(win.visualViewport.listenerCount('resize'), 0);
  assert.equal(win.visualViewport.listenerCount('scroll'), 0);
});

test('R3 P1 docBridge theme listeners are removed by identity', () => {
  const { ensureCodexModalHost, disposeCodexModalHost } = require('../src/ui/host/docBridge');
  const doc = createFakeDocument();
  const { win } = createFakeWindow(doc);
  const host = { document: doc, top: win };
  const UI = { doc: null, codexModal: null, codexOpen: false };
  const modal = ensureCodexModalHost(host, UI, { ensureStyles() {}, refreshSnapshot() {} });
  assert.ok(modal);
  // Perf: no global theme listeners (and never a top-window 'message' listener) while the
  // codex is closed — that used to sweep every floor iframe on every postMessage.
  for (const type of ['storage', 'focus', 'message']) assert.equal(win.listenerCount(type), 0, `${type} must stay unbound while the codex is closed`);
  assert.equal(modal.listenerCount('pointerdown'), 1, 'only the persistent modal shield is bound');

  UI.codexOpen = true;
  ensureCodexModalHost(host, UI, { ensureStyles() {}, refreshSnapshot() {} });
  for (const type of ['storage', 'focus']) assert.equal(win.listenerCount(type), 1, `${type} is bound once while the codex is open`);
  assert.equal(win.listenerCount('message'), 0, 'top-window message listener is never registered');
  assert.equal(modal.listenerCount('pointerdown'), 1, 'theme resync no longer rides on pointerdown');

  disposeCodexModalHost(modal);
  for (const type of ['storage', 'focus', 'message']) assert.equal(win.listenerCount(type), 0, `${type} is removed`);
  assert.equal(modal.listenerCount('pointerdown'), 1, 'only the persistent modal shield remains');
  assert.equal(modal._awThemeSyncBound, false);
});

test('R3 P1 shell destroy disconnects observer and clears delegated cleanup handles', () => {
  const { destroyWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  let observerDisconnects = 0;
  let keydownRemoves = 0;
  let dragDisposes = 0;
  let bodyClickRemoves = 0;
  const shell = {
    _awBookObserver: { disconnect() { observerDisconnects += 1; } },
    _awCleanupBookKeydown() { keydownRemoves += 1; },
    _awCleanupDragSessions() { dragDisposes += 1; },
    _awCleanupBodyClick() { bodyClickRemoves += 1; },
    _awRefreshBookBar() {},
    _codexModal: {}
  };
  destroyWorkbenchShell(shell);
  destroyWorkbenchShell(shell);
  assert.equal(observerDisconnects, 1);
  assert.equal(keydownRemoves, 1);
  assert.equal(dragDisposes, 1);
  assert.equal(bodyClickRemoves, 1);
  assert.equal(shell._awBookObserver, null);
  assert.equal(shell._awCleanupBookKeydown, null);
  assert.equal(shell._awCleanupDragSessions, null);
  assert.equal(shell._awCleanupBodyClick, null);
  assert.equal(shell._awRefreshBookBar, null);
  assert.equal(shell._codexModal, null);
});

test('R3 P1 lightbox destroy removes document and window keydown listeners', () => {
  const { openAwImageLightbox, destroyAwImageLightboxes } = require('../src/ui/host/overlayManager');
  const doc = createFakeDocument();
  const { win } = createFakeWindow(doc);
  const baselineDoc = doc.listenerCount('keydown');
  const baselineWin = win.listenerCount('keydown');
  const lb = openAwImageLightbox(doc, 'https://example.com/image.png', '探针');
  assert.ok(lb);
  assert.equal(doc.listenerCount('keydown'), baselineDoc + 1);
  assert.equal(win.listenerCount('keydown'), baselineWin + 1);
  destroyAwImageLightboxes(doc);
  destroyAwImageLightboxes(doc);
  assert.equal(doc.getElementById('__aw_lightbox__'), null);
  assert.equal(doc.listenerCount('keydown'), baselineDoc);
  assert.equal(win.listenerCount('keydown'), baselineWin);
});

test('R4 P1-B destroyShortcuts removes third-party applet containers without dispose hooks', () => {
  const { createHudAppletRegistry } = require('../src/ui/registry/hudAppletRegistry');
  const doc = createFakeDocument();
  const { win } = createFakeWindow(doc);
  const host = { document: doc, top: win };
  const registry = createHudAppletRegistry();
  const ctx = { host, UI: { doc, modCodexFloatingBall: false, modCodexTavernPortal: false, modCodexInputButton: false } };
  registry.registerApplet({ id: 'r4_probe', elementId: 'r4_element', label: 'R4 探针' });
  const fallback = doc.createElement('div');
  fallback.id = '__aw_applet_r4_probe__';
  doc.body.appendChild(fallback);
  registry.ensureCustomLayers(ctx, doc.body, doc);
  assert.ok(doc.getElementById('r4_element'), 'registry-created applet element exists before destroy');
  assert.ok(doc.getElementById('__aw_applet_r4_probe__'), 'fallback applet element exists before destroy');
  registry.registerApplet({ id: 'r4_probe', elementId: 'r4_element_new', label: 'R4 探针替换' });
  registry.ensureCustomLayers(ctx, doc.body, doc);
  assert.equal(doc.getElementById('r4_element'), null, 'replacement removes the previous elementId container');
  assert.equal(doc.getElementById('__aw_applet_r4_probe__'), null, 'replacement removes the previous fallback container');
  assert.ok(doc.getElementById('r4_element_new'), 'replacement creates the new elementId container');
  const fallbackAfterReplace = doc.createElement('div');
  fallbackAfterReplace.id = '__aw_applet_r4_probe__';
  doc.body.appendChild(fallbackAfterReplace);
  registry.destroyShortcuts(ctx);
  assert.equal(doc.getElementById('r4_element_new'), null, 'elementId container is removed');
  assert.equal(doc.getElementById('__aw_applet_r4_probe__'), null, 'fallback container is removed');
});

test('R4 P1-B destroyShortcuts removes static third-party portal DOM', () => {
  const { createHudAppletRegistry } = require('../src/ui/registry/hudAppletRegistry');
  const doc = createFakeDocument();
  const { win } = createFakeWindow(doc);
  const host = { document: doc, top: win };
  const registry = createHudAppletRegistry();
  const ctx = { host, UI: { doc, modCodexFloatingBall: false, modCodexTavernPortal: false, modCodexInputButton: false } };
  const menu = doc.createElement('div');
  menu.id = 'extensionsMenu';
  doc.body.appendChild(menu);
  let oldClicks = 0;
  let newClicks = 0;
  registry.registerChatPortal({ id: 'r4_static_portal', elementId: 'r4_static_portal_el', label: '静态探针', onClick() { oldClicks += 1; } });
  registry.mountChatPortals(doc);
  assert.ok(doc.getElementById('r4_static_portal_el'), 'static portal node exists before destroy');
  doc.getElementById('r4_static_portal_el').dispatch('click', {});
  assert.equal(oldClicks, 1, 'original static portal callback is active');
  registry.registerChatPortal({ id: 'r4_static_portal', elementId: 'r4_static_portal_el_new', label: '静态探针替换', onClick() { newClicks += 1; } });
  registry.mountChatPortals(doc);
  assert.equal(doc.getElementById('r4_static_portal_el'), null, 'portal replacement removes the previous elementId node');
  const replacement = doc.getElementById('r4_static_portal_el_new');
  assert.ok(replacement, 'portal replacement creates the new node');
  replacement.dispatch('click', {});
  assert.equal(oldClicks, 1, 'portal replacement cannot invoke the old callback');
  assert.equal(newClicks, 1, 'portal replacement binds the new callback');
  registry.destroyShortcuts(ctx);
  assert.equal(doc.getElementById('r4_static_portal_el_new'), null, 'static portal node is removed on destroy');
});

test('R3 P1 HUD native eventOn is symmetric and third-party definitions dispose once', () => {
  const { createHudAppletRegistry } = require('../src/ui/registry/hudAppletRegistry');
  const doc = createFakeDocument();
  const { win } = createFakeWindow(doc);
  const bindings = [];
  const unbindings = [];
  const helper = {
    getButtonEvent() { return 'aw-codex-probe'; },
    eventOn(name, callback) { bindings.push({ name, callback }); return () => unbindings.push({ name, callback, via: 'disposer' }); },
    eventOff(name, callback) { unbindings.push({ name, callback, via: 'eventOff' }); }
  };
  const host = { document: doc, top: win, TavernHelper: helper };
  const registry = createHudAppletRegistry();
  const ctx = { host, UI: { doc, modCodexFloatingBall: false, modCodexTavernPortal: false, modCodexInputButton: false } };
  registry.syncHostCodexShortcuts(ctx);
  registry.syncHostCodexShortcuts(ctx);
  assert.equal(bindings.length, 1, 'aliased repeated sync does not double-bind');
  let disposeCalls = 0;
  let destroyCalls = 0;
  registry.registerApplet({ id: 'r3_probe', dispose() { disposeCalls += 1; }, destroy() { destroyCalls += 1; } });
  assert.equal(registry.unregisterApplet('r3_probe', doc), true);
  assert.equal(registry.unregisterApplet('r3_probe', doc), false);
  assert.equal(disposeCalls, 1, 'preferred dispose hook runs once');
  assert.equal(destroyCalls, 0, 'secondary destroy hook is not double-invoked');
  let portalDisposes = 0;
  registry.registerChatPortal({ id: 'r3_portal', mount() { return () => { portalDisposes += 1; }; } });
  const menu = doc.createElement('div');
  menu.id = 'extensionsMenu';
  doc.body.appendChild(menu);
  registry.mountChatPortals(doc);
  assert.equal(registry.unregisterChatPortal('r3_portal', doc), true);
  assert.equal(portalDisposes, 1, 'portal mount disposer runs on unregister');
  registry.destroyShortcuts(ctx);
  registry.destroyShortcuts(ctx);
  assert.equal(unbindings.length, 1, 'native host event is removed exactly once');
  assert.equal(unbindings[0].callback, bindings[0].callback, 'eventOff/disposer receives the original callback');
});
