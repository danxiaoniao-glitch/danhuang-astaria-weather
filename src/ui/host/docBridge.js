// Host document discovery, OpenSeadragon coordinate math, message ID detection & theme CSS var sync.

const { norm, stripParen, num, Z_LAYER } = require('./domUtils');

const { syncCodexPageTheme } = require('./codexPageTheme');

const AW_THEME_CACHE_KEY = '__astaria_weather_theme_cache__';

function collectAccessibleDocs(host, extraDoc, options = {}) {
  const wins = [], docs = [];
  const seenW = new Set(), seenD = new Set();
  const pushW = w => { try { if (w && !seenW.has(w)) { seenW.add(w); wins.push(w); } } catch (e) { /* cross-origin */ } };
  if (options.includeParent !== false) {
    try { if (host && host.top) pushW(host.top); } catch (e) { /* ignore */ }
    try { if (host && host.parent) pushW(host.parent); } catch (e) { /* ignore */ }
  }
  pushW(host);
  for (let i = 0; i < wins.length && i < 30; i++) {
    try {
      const fr = wins[i].frames;
      if (!fr) continue;
      for (let k = 0; k < fr.length && k < 30; k++) pushW(fr[k]);
    } catch (e) { /* ignore */ }
  }
  for (const w of wins) {
    try {
      const d = w.document;
      if (d && !seenD.has(d)) { seenD.add(d); docs.push(d); }
    } catch (e) { /* ignore */ }
  }
  if (extraDoc && !seenD.has(extraDoc)) docs.push(extraDoc);
  return docs;
}

function hasTavernShellMarkers(doc) {
  try {
    return Boolean(doc?.querySelector?.('#chat, #send_textarea, #send_form, #extensionsMenu, #leftSendForm, #rightSendForm'));
  } catch (e) { return false; }
}

function resolveTavernHostDoc(host, fallbackDoc, options = {}) {
  const docs = collectAccessibleDocs(host, fallbackDoc, options);
  const hasMarkers = d => {
    try { return Boolean(d.querySelector('#chat, #send_textarea, #send_form, #extensionsMenu, #leftSendForm, #rightSendForm')); } catch (e) { return false; }
  };
  const isTopLevel = d => {
    try { return !(d.defaultView && d.defaultView.frameElement); } catch (e) { return false; }
  };
  // Prefer an outermost (frame-free) document: mounting the codex inside a message iframe
  // is what makes the mask cover only the upper half of a phone screen.
  for (const d of docs) { if (isTopLevel(d) && hasMarkers(d)) return d; }
  for (const d of docs) { if (hasMarkers(d)) return d; }
  for (const d of docs) { try { if (d.body && isTopLevel(d)) return d; } catch (e) { /* ignore */ } }
  for (const d of docs) {
    try { if (d.body) return d; } catch (e) { /* ignore */ }
  }
  return fallbackDoc || null;
}

function findTavernChatInput(host, fallbackDoc) {
  const docs = collectAccessibleDocs(host, fallbackDoc);
  const exact = ['#send_textarea', '#send_form textarea', '#form_sheld textarea', '#leftSendForm textarea', '#rightSendForm textarea'];
  for (const d of docs) {
    try {
      for (const selector of exact) {
        const input = d.querySelector(selector);
        if (input) return { doc: d, input };
      }
    } catch (e) { /* ignore */ }
  }
  for (const d of docs) {
    try {
      if (!d.querySelector('#chat, .mes_text')) continue;
      const nodes = d.querySelectorAll('textarea:not([disabled]):not([readonly]), [contenteditable="true"]') || [];
      for (const input of Array.from(nodes)) {
        if (input.closest && input.closest('[id^="__aw_"]')) continue;
        return { doc: d, input };
      }
    } catch (e) { /* ignore */ }
  }
  return null;
}

function writeTavernChatInput(input, text) {
  if (!input) return false;
  const doc = input.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const win = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
  if ('value' in input) {
    const proto = win && (input.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement?.prototype : win.HTMLInputElement?.prototype);
    const nativeSetter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (nativeSetter) nativeSetter.call(input, text);
    else input.value = text;
    if (typeof input.setSelectionRange === 'function') {
      try { input.setSelectionRange(text.length, text.length); } catch (e) { /* ignore */ }
    }
  } else {
    input.textContent = text;
  }
  for (const type of ['input', 'change']) {
    let ev;
    try {
      const Ctor = (type === 'input' && win?.InputEvent) ? win.InputEvent : win?.Event;
      ev = Ctor ? new Ctor(type, { bubbles: true, composed: true }) : doc.createEvent('Event');
      if (!Ctor) ev.initEvent(type, true, true);
      input.dispatchEvent(ev);
    } catch (e) { return false; }
  }
  if (typeof input.focus === 'function') {
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  }
  return true;
}

function isMapViewportVisible(host, UI) {
  if (!UI || !UI.doc || !UI.canvas || !UI.canvas.isConnected || !UI.modMapView) return false;
  if (typeof UI.canvas.getBoundingClientRect !== 'function') return true;
  let rect = null;
  try { rect = UI.canvas.getBoundingClientRect(); } catch (e) { return false; }
  const mapWin = UI.doc.defaultView || host;
  const mapVw = Number(mapWin?.innerWidth) || 1440;
  const mapVh = Number(mapWin?.innerHeight) || 900;
  if (!rect || rect.width < 140 || rect.height < 120) return false;
  if (rect.bottom <= 0 || rect.top >= mapVh || rect.right <= 0 || rect.left >= mapVw) return false;
  let w = mapWin;
  let guard = 0;
  while (w && guard++ < 12) {
    let fe = null;
    try { fe = w.frameElement; } catch (e) { return false; }
    if (!fe) break;
    let fr = null, style = null;
    try {
      fr = fe.getBoundingClientRect();
      style = fe.ownerDocument?.defaultView?.getComputedStyle?.(fe);
    } catch (e) { return false; }
    const parentWin = fe.ownerDocument?.defaultView || w;
    const vw = Number(parentWin?.innerWidth) || 1440;
    const vh = Number(parentWin?.innerHeight) || 900;
    if (!fr || fr.width < 140 || fr.height < 120) return false;
    if (fr.bottom <= 0 || fr.top >= vh || fr.right <= 0 || fr.left >= vw) return false;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    try { w = parentWin; } catch (e) { break; }
  }
  return true;
}

function classifyMapPage(winOrCanvas, doc) {
  // Support both classifyMapPage(canvasEl) and classifyMapPage(win, doc)
  if (winOrCanvas && typeof winOrCanvas === 'object' && typeof winOrCanvas.getAttribute === 'function' && !doc) {
    let el = winOrCanvas, depth = 0, isStatus = false, isOther = false;
    while (el && depth++ < 16) {
      try {
        const page = el.getAttribute && el.getAttribute('data-page');
        if (page) {
          if (page === 'map') isStatus = true;
          else isOther = true;
        }
        const cls = el.classList;
        if (cls && (cls.contains('creator-app') || cls.contains('location-map'))) isOther = true;
      } catch (e) { /* ignore */ }
      el = el.parentElement;
    }
    return { isStatus, isOther };
  }

  const targetDoc = doc || (winOrCanvas && winOrCanvas.document) || null;
  let isStatus = false, isOther = false;
  if (!targetDoc) return { isStatus, isOther };
  try {
    if (targetDoc.querySelector) {
      if (targetDoc.querySelector('[data-page="map"]')) isStatus = true;
      const otherPage = targetDoc.querySelector('[data-page]:not([data-page="map"]), .creator-app, .location-map');
      if (otherPage) isOther = true;
    }
  } catch (e) { /* ignore */ }
  return { isStatus, isOther };
}

function findMapInHost(host, currentDoc) {
  if (!host) return null;

  const rectInTop = (win, rect) => {
    let x = rect.left, y = rect.top, w = win, guard = 0;
    const topW = host.top || host;
    while (w && w !== topW && guard++ < 12) {
      let fe = null;
      try { fe = w.frameElement; } catch (e) { break; }
      if (!fe) break;
      let r = null;
      try { r = fe.getBoundingClientRect(); } catch (e) { break; }
      x += r.left;
      y += r.top;
      let pd = null;
      try { pd = fe.ownerDocument; } catch (e) { break; }
      w = pd && pd.defaultView;
    }
    return { x, y, w: rect.width, h: rect.height };
  };

  const visibleAreaInTop = (win, rect) => {
    let r = null;
    try { r = rectInTop(win, rect); } catch (e) { return 0; }
    let vw = 0, vh = 0;
    try {
      const t = host.top || host;
      vw = t.innerWidth || 0;
      vh = t.innerHeight || 0;
    } catch (e) {
      vw = host.innerWidth || 0;
      vh = host.innerHeight || 0;
    }
    if (!vw || !vh) return r.w * r.h;
    const ix = Math.max(0, Math.min(r.x + r.w, vw) - Math.max(r.x, 0));
    const iy = Math.max(0, Math.min(r.y + r.h, vh) - Math.max(r.y, 0));
    return ix * iy;
  };

  const wins = [], docs = [];
  const seenW = new Set(), seenD = new Set();
  const pushW = (w) => { try { if (w && !seenW.has(w)) { seenW.add(w); wins.push(w); } } catch (e) { /* ignore */ } };
  let topW = host;
  try { if (host.top) topW = host.top; } catch (e) { /* ignore */ }
  pushW(topW);
  pushW(host);
  for (let i = 0; i < wins.length && i < 40; i++) {
    let fr = null;
    try { fr = wins[i].frames; } catch (e) { continue; }
    if (!fr) continue;
    for (let k = 0; k < fr.length && k < 40; k++) pushW(fr[k]);
  }
  wins.forEach(w => {
    let d = null;
    try { d = w.document; } catch (e) { /* ignore */ }
    if (d && !seenD.has(d)) { seenD.add(d); docs.push(d); }
  });

  const cands = [];
  const seenCanvas = new Set();
  docs.forEach((d, di) => {
    let list = [];
    try { list = Array.from(d.querySelectorAll('.openseadragon-canvas')); } catch (e) { return; }
    for (const canvas of list) {
      if (seenCanvas.has(canvas) || !canvas.isConnected) continue;
      seenCanvas.add(canvas);
      let anc = canvas.parentElement, isNav = false, g = 0;
      while (anc && g++ < 6) {
        if (anc.classList && anc.classList.contains('openseadragon-navigator')) { isNav = true; break; }
        anc = anc.parentElement;
      }
      if (isNav) continue;
      const page = classifyMapPage(canvas);
      if (!page.isStatus && page.isOther) continue;
      if (!canvas.parentElement) continue;
      let r = null;
      try { r = canvas.getBoundingClientRect(); } catch (e) { /* ignore */ }
      if (!r || r.width * r.height <= 0) continue;
      let overlayHost = null;
      try {
        const wrap = canvas.querySelector('.openseadragon-overlay-wrapper, [data-marker-id], .map-marker, .geo-marker');
        if (wrap && wrap.parentElement) overlayHost = wrap.parentElement;
      } catch (e) { /* ignore */ }
      let Win = null;
      try { Win = d.defaultView; } catch (e) { /* ignore */ }
      cands.push({
        doc: d,
        canvas,
        overlayHost,
        area: r.width * r.height,
        vis: visibleAreaInTop(Win, r),
        docIndex: di
      });
    }
  });
  if (!cands.length) return null;
  cands.sort((a, b) => (b.vis - a.vis) || (b.docIndex - a.docIndex) || (b.area - a.area));
  let best = cands[0];

  const curCanvas = currentDoc && currentDoc.canvas ? currentDoc.canvas : null;
  const cur = curCanvas
    ? cands.find(c => c.canvas === curCanvas)
    : (currentDoc ? cands.find(c => c.doc === currentDoc) : null);
  if (cur && cur.canvas && cur.canvas.isConnected && best.canvas !== cur.canvas) {
    if (cur.vis === 0 && best.vis === 0) best = cur;
    else if (cur.vis > 0 && best.vis < cur.vis * 1.4) best = cur;
  }
  return best;
}

function solveOsdLinear(A, B) {
  if (!Array.isArray(A) || A.length < 2) return null;
  let pts = null;

  if (Array.isArray(B)) {
    if (B.length < 2 || A.length !== B.length) return null;
    pts = [];
    for (let i = 0; i < A.length; i++) {
      const a = A[i], b = B[i];
      const u = Array.isArray(a) ? Number(a[0]) : Number(a && (a.u != null ? a.u : a.x));
      const v = Array.isArray(a) ? Number(a[1]) : Number(a && (a.v != null ? a.v : a.y));
      const X = Array.isArray(b) ? Number(b[0]) : Number(b && (b.X != null ? b.X : b.x));
      const Y = Array.isArray(b) ? Number(b[1]) : Number(b && (b.Y != null ? b.Y : b.y));
      if (!isFinite(u) || !isFinite(v) || !isFinite(X) || !isFinite(Y)) return null;
      pts.push({ u, v, X, Y });
    }
  } else {
    const imgW = (B && Number(B.imgW)) || 4864;
    const imgH = (B && Number(B.imgH)) || 2774;
    pts = A.map(r => {
      if (r && r.u != null && r.v != null && r.X != null && r.Y != null) {
        return { u: Number(r.u), v: Number(r.v), X: Number(r.X), Y: Number(r.Y) };
      }
      return {
        u: Number(r.nx) * imgW,
        v: Number(r.ny) * imgH,
        X: Number(r.left) + Number(r.hw || 0),
        Y: Number(r.top) + Number(r.hh || 0)
      };
    });
  }

  const n = pts.length;
  if (n < 2) return null;
  const mu = pts.reduce((s, p) => s + p.u, 0) / n;
  const mv = pts.reduce((s, p) => s + p.v, 0) / n;
  const mX = pts.reduce((s, p) => s + p.X, 0) / n;
  const mY = pts.reduce((s, p) => s + p.Y, 0) / n;
  let nu = 0, de = 0;
  for (const p of pts) {
    nu += (p.u - mu) * (p.X - mX) + (p.v - mv) * (p.Y - mY);
    de += (p.u - mu) * (p.u - mu) + (p.v - mv) * (p.v - mv);
  }
  if (!de) return null;
  const k = nu / de;
  if (!isFinite(k) || Math.abs(k) < 1e-9) return null;
  return { k, ox: mX - k * mu, oy: mY - k * mv };
}

function detectMapMessageId(host, doc) {
  const targetDoc = doc || (host && typeof host.querySelector === 'function' ? host : null);
  if (!targetDoc) return null;
  const win = targetDoc.defaultView || (doc ? host : null);
  try {
    if (win && typeof win.getCurrentMessageId === 'function') {
      const id = win.getCurrentMessageId();
      if (typeof id === 'number' && id >= 0) return id;
    }
  } catch (e) { /* ignore */ }
  try {
    let el = win && win.frameElement;
    for (let i = 0; el && i < 14; i++) {
      const v = el.getAttribute && el.getAttribute('mesid');
      if (v != null && v !== '' && isFinite(Number(v))) return Number(v);
      el = el.parentElement;
    }
  } catch (e) { /* ignore */ }
  return null;
}

function resolveCodexOwnerDoc(host, UI) {
  if (UI?.codexModal?.ownerDocument) return UI.codexModal.ownerDocument;
  const topDoc = resolveTavernHostDoc(host, UI?.doc);
  if (topDoc && (hasTavernShellMarkers(topDoc) || (UI?.doc && topDoc !== UI.doc))) return topDoc;
  return UI?.doc || topDoc || null;
}

function resolveTopLevelMountHost(doc) {
  if (!doc) return null;
  const fullscreen = doc.fullscreenElement || doc.webkitFullscreenElement || null;
  if (fullscreen && fullscreen !== doc.documentElement && typeof fullscreen.appendChild === 'function') return fullscreen;
  return doc.documentElement || doc.body || null;
}

function mountOverlayPortal(doc, host, spec = {}) {
  const targetDoc = doc || resolveTavernHostDoc(host, null);
  if (!targetDoc || typeof targetDoc.createElement !== 'function') return null;
  if (typeof spec.ensureStyles === 'function') {
    try { spec.ensureStyles(targetDoc, host); } catch (e) { /* ignore */ }
  }
  const id = spec.id ? String(spec.id) : '';
  let el = (spec.element && spec.element.isConnected ? spec.element : null)
    || (id && typeof targetDoc.getElementById === 'function' ? targetDoc.getElementById(id) : null);
  if (!el) {
    el = targetDoc.createElement(spec.tagName || 'div');
    if (id) el.id = id;
    if (typeof spec.onCreate === 'function') spec.onCreate(el, targetDoc);
  }
  if (spec.className) el.className = spec.className;
  if (spec.attrs && typeof spec.attrs === 'object') {
    for (const [k, v] of Object.entries(spec.attrs)) {
      if (v == null) {
        if (typeof el.removeAttribute === 'function') el.removeAttribute(k);
      } else if (typeof el.setAttribute === 'function') {
        el.setAttribute(k, String(v));
      }
    }
  }
  const zVal = spec.zIndex != null
    ? Number(spec.zIndex)
    : (spec.zLayer && Z_LAYER[spec.zLayer] != null ? Z_LAYER[spec.zLayer] : null);
  if (zVal != null && Number.isFinite(zVal) && el.style) {
    el.style.zIndex = String(zVal);
  }
  const mountParent = spec.mountParent
    || (spec.preferTopRoot ? resolveTopLevelMountHost(targetDoc) : (targetDoc.body || targetDoc.documentElement || resolveTopLevelMountHost(targetDoc)));
  if (mountParent && el.parentElement !== mountParent && typeof mountParent.appendChild === 'function') {
    mountParent.appendChild(el);
  }
  if (spec.syncTheme !== false) {
    syncThemeVariablesTo(el, spec.sourceDoc || targetDoc, host);
  } else {
    docBridgeSyncNoShadowsAttr(el, targetDoc);
  }
  return el;
}

function ensureCodexModalHost(host, UI, helpers) {
  const ensureStyles = helpers && helpers.ensureStyles;
  const refreshSnapshot = helpers && helpers.refreshSnapshot;
  const oldCm = UI.codexModal;
  const topDoc = resolveTavernHostDoc(host, UI.doc) || UI.hostDoc;
  const tavernHost = Boolean(topDoc?.body && (hasTavernShellMarkers(topDoc) || (UI.doc && topDoc !== UI.doc)));
  if (tavernHost) {
    if (ensureStyles) ensureStyles(topDoc, host);
    if (!UI.snapshot && typeof refreshSnapshot === 'function') refreshSnapshot();
    if (oldCm && oldCm.ownerDocument && oldCm.ownerDocument !== topDoc) {
      disposeCodexModalHost(oldCm);
      try { oldCm.remove?.(); } catch (e) { /* ignore */ }
      UI.codexModal = null;
    }
    if (!UI.codexModal) {
      const cm = topDoc.createElement('div');
      cm.id = '__aw_codex_modal__'; cm.style.display = 'none';
      cm.setAttribute('data-aw-top-portal', '1');
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t => cm.addEventListener(t, ev => ev.stopPropagation(), false));
      UI.codexModal = cm;
    }
    const mountHost = resolveTopLevelMountHost(topDoc);
    let remountedTop = false;
    if (mountHost && UI.codexModal.parentElement !== mountHost) {
      mountHost.appendChild(UI.codexModal);
      remountedTop = true;
    }
    UI.codexModal.setAttribute?.('data-aw-top-portal', '1');
    const topFontScale = Number.isFinite(Number(UI?.fontScale)) && Number(UI.fontScale) > 0 ? Math.max(0.85, Math.min(1.25, Number(UI.fontScale))) : 1;
    UI.codexModal.style?.setProperty?.('--aw-font-scale', String(topFontScale));
    if (remountedTop || !UI.codexModal._awHostSyncedOnce) {
      UI.codexModal._awHostSyncedOnce = true;
      UI.codexModal._awHostSyncEpoch = (UI.codexModal._awHostSyncEpoch || 0) + 1;
      UI.codexModal._awAppliedSkinSig = '';
      syncThemeVariablesTo(UI.codexModal, UI.doc, host);
    }
    if (UI.codexOpen && !UI.codexModal._awThemeSyncBound) {
      // Perf: the theme resync used to be bound unconditionally (and used to include an
      // unfiltered top-window 'message' listener plus a pointerdown rescan). That swept
      // every floor iframe with getComputedStyle on every postMessage even while the codex
      // was closed. It is now bound only while the codex is open, and throttled to 1s.
      const topWin = topDoc.defaultView || (host && (host.top || host)) || null;
      let lastSyncAt = 0;
      const resync = () => {
        const now = Date.now();
        if (now - lastSyncAt < 1000) return;
        lastSyncAt = now;
        if (UI.codexModal) {
          UI.codexModal._awHostSyncEpoch = (UI.codexModal._awHostSyncEpoch || 0) + 1;
          UI.codexModal._awAppliedSkinSig = '';
          syncThemeVariablesTo(UI.codexModal, UI.doc, host);
        }
      };
      if (topWin && typeof topWin.addEventListener === 'function') {
        topWin.addEventListener('storage', resync);
        topWin.addEventListener('focus', resync);
      }
      const boundModal = UI.codexModal;
      boundModal._awThemeSyncBound = true;
      boundModal._awThemeSyncCleanup = () => {
        if (topWin && typeof topWin.removeEventListener === 'function') {
          topWin.removeEventListener('storage', resync);
          topWin.removeEventListener('focus', resync);
        }
        boundModal._awThemeSyncBound = false;
        boundModal._awThemeSyncCleanup = null;
      };
    }
    try { UI.codexModal._awReapply?.(); } catch (e) { /* ignore */ }
    return UI.codexModal;
  }
  if (UI.doc && UI.canvas?.parentElement) {
    const anchor = UI.canvas.parentElement;
    if (oldCm && oldCm.ownerDocument && oldCm.ownerDocument !== UI.doc) {
      disposeCodexModalHost(oldCm);
      try { oldCm.remove?.(); } catch (e) { /* ignore */ }
      UI.codexModal = null;
    }
    if (!UI.codexModal) {
      const cm = UI.doc.createElement('div');
      cm.id = '__aw_codex_modal__'; cm.style.display = 'none';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t => cm.addEventListener(t, ev => ev.stopPropagation(), false));
      UI.codexModal = cm;
    }
    let remountedLocal = false;
    if (UI.codexModal.parentElement !== anchor) {
      if (UI.codexModal.parentElement && Array.isArray(UI.codexModal.parentElement.children)) {
        const sibs = UI.codexModal.parentElement.children;
        const idx = sibs.indexOf(UI.codexModal);
        if (idx !== -1) sibs.splice(idx, 1);
      }
      anchor.appendChild(UI.codexModal);
      remountedLocal = true;
    }
    UI.codexModal.removeAttribute?.('data-aw-top-portal');
    const localFontScale = Number.isFinite(Number(UI?.fontScale)) && Number(UI.fontScale) > 0 ? Math.max(0.85, Math.min(1.25, Number(UI.fontScale))) : 1;
    UI.codexModal.style?.setProperty?.('--aw-font-scale', String(localFontScale));
    if (remountedLocal || !UI.codexModal._awHostSyncedOnce) {
      UI.codexModal._awHostSyncedOnce = true;
      UI.codexModal._awHostSyncEpoch = (UI.codexModal._awHostSyncEpoch || 0) + 1;
      UI.codexModal._awAppliedSkinSig = '';
      syncThemeVariablesTo(UI.codexModal, UI.doc, host);
    }
    try { UI.codexModal._awReapply?.(); } catch (e) { /* ignore */ }
    return UI.codexModal;
  }
  return oldCm || null;
}

function disposeCodexModalHost(codexModal) {
  if (!codexModal || typeof codexModal !== 'object') return;
  try { codexModal._awThemeSyncCleanup?.(); } catch (e) { /* best-effort theme cleanup */ }
  codexModal._awThemeSyncCleanup = null;
  codexModal._awThemeSyncBound = false;
  try { codexModal._awCleanupViewportClamp?.(); } catch (e) { /* best-effort viewport cleanup */ }
  codexModal._awCleanupViewportClamp = null;
  try { codexModal._awCleanupBookKeydown?.(); } catch (e) { /* best-effort keydown cleanup */ }
  codexModal._awCleanupBookKeydown = null;
}


function docBridgeParseCssColor(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  const hex = s.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1
      };
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    };
  }
  const rgb = s.match(/^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/);
  if (rgb) {
    let a = 1;
    if (rgb[4] != null) {
      a = rgb[4].endsWith('%') ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
    }
    return {
      r: Math.max(0, Math.min(255, Number(rgb[1]))),
      g: Math.max(0, Math.min(255, Number(rgb[2]))),
      b: Math.max(0, Math.min(255, Number(rgb[3]))),
      a: Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1
    };
  }
  return null;
}

function docBridgeRelativeLuminance(rgba) {
  if (!rgba) return null;
  const ch = v => {
    const n = Math.max(0, Math.min(255, Number(v) || 0)) / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(rgba.r) + 0.7152 * ch(rgba.g) + 0.0722 * ch(rgba.b);
}

function docBridgeContrastRatio(rgbaA, rgbaB) {
  const lA = docBridgeRelativeLuminance(rgbaA);
  const lB = docBridgeRelativeLuminance(rgbaB);
  if (lA == null || lB == null) return null;
  const hi = Math.max(lA, lB);
  const lo = Math.min(lA, lB);
  return (hi + 0.05) / (lo + 0.05);
}

function docBridgeValidateHostThemePair(cardBg, textPri) {
  const bgStr = String(cardBg || '').trim();
  const fgStr = String(textPri || '').trim();
  if (!bgStr || !fgStr) return { ok: false, reason: 'unpaired' };
  const bg = docBridgeParseCssColor(bgStr);
  const fg = docBridgeParseCssColor(fgStr);
  if (bg && bg.a < 0.55) return { ok: false, reason: 'translucent-bg' };
  if (fg && fg.a < 0.45) return { ok: false, reason: 'translucent-fg' };
  if (bg && fg) {
    const ratio = docBridgeContrastRatio(bg, fg);
    if (ratio != null && ratio < 3.0) return { ok: false, reason: 'low-contrast', ratio };
    return { ok: true, bg, fg, ratio, isDarkBg: docBridgeRelativeLuminance(bg) < 0.35 };
  }
  return { ok: true, bg, fg, ratio: null, isDarkBg: false };
}

function docBridgeSyncNoShadowsAttr(targetEl, ownerDoc) {
  if (!targetEl || typeof targetEl.setAttribute !== 'function') return;
  const noShadows = Boolean(ownerDoc && ownerDoc.body && ownerDoc.body.classList && ownerDoc.body.classList.contains('noShadows'));
  if (noShadows) targetEl.setAttribute('data-aw-no-shadows', '1');
  else if (typeof targetEl.removeAttribute === 'function') targetEl.removeAttribute('data-aw-no-shadows');
}

function syncThemeVariablesTo(targetEl, sourceDoc, host, page, skinSig) {
  if (!targetEl || !targetEl.style || typeof targetEl.style.setProperty !== 'function') return;
  syncCodexPageTheme(targetEl, page, () => docBridgeSyncHostVariables(targetEl, sourceDoc, host), skinSig);
}

function docBridgeSyncHostVariables(targetEl, sourceDoc, host) {
  const vars = [
    '--theme-card-bg', '--theme-card-border', '--theme-text-primary',
    '--theme-text-secondary', '--theme-text-muted', '--theme-primary-bg',
    '--theme-primary-text', '--theme-surface-muted', '--theme-window-bg'
  ];
  const hostVars = [
    '--aw-host-card-bg', '--aw-host-page-deep', '--aw-host-jacket-hi',
    '--aw-host-jacket-lo', '--aw-host-brass', '--aw-host-brass-light',
    '--aw-host-ink', '--aw-host-muted', '--aw-host-line', '--aw-host-primary-text'
  ];

  const getStorageSafe = () => {
    try { if (host && host.localStorage) return host.localStorage; } catch (e) { /* ignore */ }
    try { if (host && host.top && host.top.localStorage) return host.top.localStorage; } catch (e) { /* ignore */ }
    try { if (typeof localStorage !== 'undefined') return localStorage; } catch (e) { /* ignore */ }
    return null;
  };

  const extractThemeFromEl = (win, el) => {
    if (!win || !el || typeof win.getComputedStyle !== 'function') return null;
    const cs = win.getComputedStyle(el);
    if (!cs) return null;
    const pri = cs.getPropertyValue('--theme-primary-bg').trim();
    const bg = cs.getPropertyValue('--theme-card-bg').trim();
    if (!pri && !bg) return null;
    const captured = {};
    for (const v of vars) {
      const val = cs.getPropertyValue(v).trim();
      if (val) captured[v] = val;
    }
    if (!docBridgeValidateHostThemePair(captured['--theme-card-bg'], captured['--theme-text-primary']).ok) return null;
    return Object.keys(captured).length ? { win, el, captured } : null;
  };

  const tryDoc = d => {
    try {
      if (!d || !d.defaultView || typeof d.defaultView.getComputedStyle !== 'function') return null;
      const win = d.defaultView;
      const candidates = [];
      if (typeof d.querySelectorAll === 'function') {
        const matched = d.querySelectorAll('[data-page="map"], [data-theme], [data-status-theme], [data-page], .status-bar, .astaria-status, #app');
        for (let i = matched.length - 1; i >= 0; i--) candidates.push(matched[i]);
      } else if (typeof d.querySelector === 'function') {
        const m = d.querySelector('[data-page="map"]');
        if (m) candidates.push(m);
      }
      if (d.body && d.body.firstElementChild) candidates.push(d.body.firstElementChild);
      if (d.body) candidates.push(d.body);
      if (d.documentElement) candidates.push(d.documentElement);
      const seen = new Set();
      for (const el of candidates) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        const hit = extractThemeFromEl(win, el);
        if (hit) return hit;
      }
    } catch (e) { /* ignore */ }
    return null;
  };

  const clearHostBookVars = () => {
    for (const hv of hostVars) {
      if (typeof targetEl.style.removeProperty === 'function') targetEl.style.removeProperty(hv);
    }
    for (const v of vars) {
      if (typeof targetEl.style.removeProperty === 'function') targetEl.style.removeProperty(v);
    }
    if (typeof targetEl.style.removeProperty === 'function') targetEl.style.removeProperty('color-scheme');
  };

  try {
    const ownerDoc = targetEl.ownerDocument || sourceDoc || (host && host.document) || null;
    docBridgeSyncNoShadowsAttr(targetEl, ownerDoc);
    const ownerWin = ownerDoc && ownerDoc.defaultView;
    if (ownerWin && typeof ownerWin.getComputedStyle === 'function') {
      const fontSrc = ownerDoc.body || ownerDoc.documentElement;
      if (fontSrc) {
        const cf = ownerWin.getComputedStyle(fontSrc).fontFamily;
        if (cf && String(cf).trim()) {
          targetEl.style.setProperty('--aw-chat-font', String(cf).trim());
        }
      }
    }

    const applyHostBookVars = mapObj => {
      if (!mapObj || typeof mapObj !== 'object') {
        clearHostBookVars();
        return false;
      }
      const cardBg = mapObj['--theme-card-bg'];
      const textPri = mapObj['--theme-text-primary'];
      const check = docBridgeValidateHostThemePair(cardBg, textPri);
      if (!check.ok) {
        clearHostBookVars();
        return false;
      }
      clearHostBookVars();
      for (const v of vars) {
        if (mapObj[v]) targetEl.style.setProperty(v, String(mapObj[v]));
      }
      const surfMuted = mapObj['--theme-surface-muted'];
      const borderCol = mapObj['--theme-card-border'];
      const rawTextSec = mapObj['--theme-text-secondary'];
      const priBg = mapObj['--theme-primary-bg'];
      const priText = mapObj['--theme-primary-text'];
      const winBg = mapObj['--theme-window-bg'];
      let safeTextSec = rawTextSec || textPri;
      if (rawTextSec && check.bg) {
        const secRgba = docBridgeParseCssColor(rawTextSec);
        const secRatio = secRgba ? docBridgeContrastRatio(check.bg, secRgba) : null;
        if (secRatio != null && secRatio < 2.6) {
          safeTextSec = `color-mix(in srgb, ${textPri} 74%, ${cardBg})`;
          targetEl.style.setProperty('--theme-text-secondary', safeTextSec);
        }
      }
      targetEl.style.setProperty('--aw-host-card-bg', cardBg);
      targetEl.style.setProperty(
        '--aw-host-page-deep',
        surfMuted ? `color-mix(in srgb, ${surfMuted} 74%, ${cardBg})` : `color-mix(in srgb, ${cardBg} 88%, #000)`
      );
      targetEl.style.setProperty('--aw-host-jacket-hi', `color-mix(in srgb, ${winBg || cardBg} 74%, #1a1410)`);
      targetEl.style.setProperty('--aw-host-jacket-lo', `color-mix(in srgb, ${winBg || cardBg} 58%, #0d0a08)`);
      if (priBg) {
        targetEl.style.setProperty('--aw-host-brass', priBg);
        targetEl.style.setProperty('--aw-host-brass-light', `color-mix(in srgb, ${priBg} 72%, ${textPri})`);
      }
      targetEl.style.setProperty('--aw-host-ink', textPri);
      targetEl.style.setProperty('--aw-host-muted', safeTextSec);
      if (borderCol || priBg) targetEl.style.setProperty('--aw-host-line', borderCol || `color-mix(in srgb, ${priBg} 38%, transparent)`);
      if (priText) targetEl.style.setProperty('--aw-host-primary-text', priText);
      targetEl.style.setProperty('color-scheme', check.isDarkBg ? 'dark' : 'light');
      return true;
    };

    const st = getStorageSafe();

    // 1. Scan live frames from NEWEST floor to oldest (reverse order, no 30-frame truncation)
    let src = null;
    if (host) {
      try {
        const topW = host.top || host;
        if (topW && topW.frames && topW.frames.length) {
          for (let i = topW.frames.length - 1; i >= 0; i--) {
            let fWin = null;
            try { fWin = topW.frames[i]; } catch (e) { fWin = null; }
            if (!fWin) continue;
            try {
              if (fWin.frames && fWin.frames.length) {
                for (let j = fWin.frames.length - 1; j >= 0; j--) {
                  src = tryDoc(fWin.frames[j] && fWin.frames[j].document);
                  if (src) break;
                }
              }
            } catch (e) { /* ignore */ }
            if (src) break;
            try { src = tryDoc(fWin.document); } catch (e) { src = null; }
            if (src) break;
          }
        }
        if (!src) src = tryDoc(sourceDoc);
        if (!src) src = tryDoc(topW && topW.document);
      } catch (e) { /* ignore */ }
    }
    if (!src) src = tryDoc(sourceDoc);

    if (src && src.captured && applyHostBookVars(src.captured)) {
      if (st && Object.keys(src.captured).length) {
        try { st.setItem(AW_THEME_CACHE_KEY, JSON.stringify(src.captured)); } catch (e) { /* ignore */ }
      }
      return;
    }

    // 2. Fallback to cached Astaria status-bar theme when no live status-bar iframe is currently mounted
    if (st) {
      try {
        const rawC = st.getItem(AW_THEME_CACHE_KEY);
        if (rawC) {
          const cached = JSON.parse(rawC);
          if (cached && typeof cached === 'object' && applyHostBookVars(cached)) {
            return;
          }
        }
      } catch (e) { /* ignore */ }
    }

    // 3. No valid paired status-bar theme: atomically clear inline overrides so built-in
    // parchment paper and dark ink stay strictly paired (never mix SillyTavern's dark-theme
    // --SmartThemeBodyColor light grey ink onto light parchment pages).
    clearHostBookVars();
  } catch (e) { /* ignore */ }
}

function setupMapRefs(host, UI, api) {
  if (!UI) return [];
  const hostEl = UI.overlayHost;
  const doc = UI.doc;
  let markers = [];
  const seenMarkerIds = new Set();
  const seenMarkerKeys = new Set();
  const pushMarkerRows = rows => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const rid = row.id ? String(row.id) : '';
      const pos = row.position && typeof row.position === 'object' ? row.position : row;
      const rnx = num(pos.nx), rny = num(pos.ny);
      const rKey = `${String(row.name || '').trim()}|${rnx != null ? rnx.toFixed(5) : ''}|${rny != null ? rny.toFixed(5) : ''}`;
      if (rid && seenMarkerIds.has(rid)) continue;
      if (!rid && rKey && seenMarkerKeys.has(rKey)) continue;
      if (rid) seenMarkerIds.add(rid);
      if (rKey) seenMarkerKeys.add(rKey);
      markers.push(row);
    }
  };
  try { pushMarkerRows(api?.environment?.listMapMarkers?.()); } catch (e) { /* ignore */ }
  try {
    const win = (doc && doc.defaultView) || null;
    const getVarsFn = (host && typeof host.getVariables === 'function' && host.getVariables)
      || (host && host.TavernHelper && typeof host.TavernHelper.getVariables === 'function' && host.TavernHelper.getVariables)
      || (win && typeof win.getVariables === 'function' && win.getVariables)
      || (win && win.TavernHelper && typeof win.TavernHelper.getVariables === 'function' && win.TavernHelper.getVariables)
      || null;
    if (getVarsFn) {
      const charVars = getVarsFn({ type: 'character' });
      if (charVars && Array.isArray(charVars.map_markers)) pushMarkerRows(charVars.map_markers);
    }
  } catch (e) { /* ignore */ }
  try { pushMarkerRows(api?.environment?.listLandmarks?.()); } catch (e) { /* ignore */ }

  const wraps = (hostEl && typeof hostEl.querySelectorAll === 'function')
    ? Array.from(hostEl.querySelectorAll('.openseadragon-overlay-wrapper'))
    : [];
  const wrapById = new Map();
  const wrapsByNormName = new Map();
  for (const el of wraps) {
    const wName = (el.textContent || '').trim();
    let mid = '';
    try {
      if (el.dataset && el.dataset.markerId) mid = String(el.dataset.markerId);
      else {
        const inner = el.querySelector ? el.querySelector('[data-marker-id]') : null;
        if (inner && inner.dataset && inner.dataset.markerId) mid = String(inner.dataset.markerId);
      }
    } catch (e) { /* ignore */ }
    if (mid && !wrapById.has(mid)) wrapById.set(mid, el);
    const nk = norm(wName);
    if (nk) {
      if (!wrapsByNormName.has(nk)) wrapsByNormName.set(nk, []);
      wrapsByNormName.get(nk).push(el);
    }
    const sk = norm(stripParen(wName));
    if (sk && sk !== nk) {
      if (!wrapsByNormName.has(sk)) wrapsByNormName.set(sk, []);
      wrapsByNormName.get(sk).push(el);
    }
  }

  const byName = {}, byId = {};
  const fullMarkers = [];
  const usedDomEls = new Set();
  for (let idx = 0; idx < markers.length; idx++) {
    const m = markers[idx];
    if (!m || !m.name) continue;
    const pos = m.position && typeof m.position === 'object' ? m.position : m;
    const nx = num(pos.nx), ny = num(pos.ny);
    if (nx == null || ny == null) continue;
    const rawName = String(m.name);
    const rawStem = stripParen(rawName);
    const normName = norm(rawName);
    const normStem = norm(rawStem);
    const idStr = m.id ? String(m.id) : '';
    let domEl = (idStr && wrapById.get(idStr)) || null;
    if (!domEl && normName && wrapsByNormName.has(normName)) {
      const cands = wrapsByNormName.get(normName);
      domEl = cands.find(el => !usedDomEls.has(el)) || cands[0] || null;
    }
    if (!domEl && normStem && wrapsByNormName.has(normStem)) {
      const cands = wrapsByNormName.get(normStem);
      domEl = cands.find(el => !usedDomEls.has(el)) || cands[0] || null;
    }
    if (domEl) usedDomEls.add(domEl);

    const item = {
      idx,
      id: idStr,
      name: rawName,
      stem: rawStem,
      normName,
      normStem,
      group: String(m.group || ''),
      nx,
      ny,
      domEl
    };
    fullMarkers.push(item);

    const rec = { nx, ny, id: idStr, name: rawName, group: item.group };
    if (normName && !byName[normName]) byName[normName] = rec;
    if (normStem && !byName[normStem]) byName[normStem] = rec;
    if (idStr) byId[idStr] = rec;
  }
  UI.mapMarkers = fullMarkers;
  UI.mapMarkersLoaded = true;
  UI.markerIdx = byName;
  UI.markerById = byId;

  if (!hostEl || !doc) {
    UI.refEls = [];
    return [];
  }

  const all = [];
  for (const el of wraps) {
    const name = (el.textContent || '').trim();
    let mid = '';
    try {
      if (el.dataset && el.dataset.markerId) mid = String(el.dataset.markerId);
      else {
        const inner = el.querySelector ? el.querySelector('[data-marker-id]') : null;
        if (inner && inner.dataset && inner.dataset.markerId) mid = String(inner.dataset.markerId);
      }
    } catch (e) { /* ignore */ }
    const m = (mid && byId[mid]) || byName[norm(name)] || byName[norm(stripParen(name))];
    if (!m) continue;
    all.push({ el, name: m.name, nx: m.nx, ny: m.ny, hw: (el.offsetWidth || 18) / 2, hh: (el.offsetHeight || 18) / 2 });
  }
  if (all.length < 2) {
    UI.refEls = all;
    return all;
  }
  const pick = new Set();
  const byNx = all.slice().sort((a, b) => a.nx - b.nx);
  const byNy = all.slice().sort((a, b) => a.ny - b.ny);
  pick.add(byNx[0]);
  pick.add(byNx[byNx.length - 1]);
  pick.add(byNy[0]);
  pick.add(byNy[byNy.length - 1]);
  UI.refEls = Array.from(pick);
  return UI.refEls;
}

function collectMapRefs(UI) {
  if (!UI || !Array.isArray(UI.refEls) || UI.refEls.some(r => !r.el.isConnected)) {
    if (UI) UI.refEls = [];
    return [];
  }
  const canvas = UI.canvas;
  let cRect = null, cw = 0, ch = 0, rectReady = false;
  const ensureCanvasRect = () => {
    if (rectReady) return Boolean(cRect);
    rectReady = true;
    if (canvas && typeof canvas.getBoundingClientRect === 'function') {
      try {
        const r = canvas.getBoundingClientRect();
        cw = canvas.clientWidth || canvas.offsetWidth || (r ? r.width : 0);
        ch = canvas.clientHeight || canvas.offsetHeight || (r ? r.height : 0);
        if (r && r.width > 0 && r.height > 0 && cw > 0 && ch > 0) cRect = r;
      } catch (e) { /* ignore */ }
    }
    return Boolean(cRect);
  };
  return UI.refEls.map(r => {
    const el = r.el;
    const rawLeft = el && el.style ? num(el.style.left) : null;
    const rawTop = el && el.style ? num(el.style.top) : null;
    const tf = el && el.style ? awParseCssTransform2d(el.style.transform) : null;
    // Fast zero-reflow path: pure inline left/top and/or translate transform
    if (rawLeft != null || rawTop != null || tf) {
      r.left = (rawLeft != null ? rawLeft : 0) + (tf ? tf.tx : 0);
      r.top = (rawTop != null ? rawTop : 0) + (tf ? tf.ty : 0);
      return r;
    }
    // Fallback when markers are positioned via CSS classes without inline left/top/transform
    if (ensureCanvasRect() && el && typeof el.getBoundingClientRect === 'function') {
      try {
        const rr = el.getBoundingClientRect();
        const looksReal = rr && rr.width > 0 && rr.height > 0 && rr.width < cRect.width * 0.5 && rr.height < cRect.height * 0.5;
        if (looksReal) {
          const cx = (rr.left + rr.width / 2 - cRect.left) * (cw / cRect.width);
          const cy = (rr.top + rr.height / 2 - cRect.top) * (ch / cRect.height);
          r.left = cx - (r.hw || 0);
          r.top = cy - (r.hh || 0);
          return r;
        }
      } catch (e) { /* ignore */ }
    }
    r.left = null;
    r.top = null;
    return r;
  }).filter(r => r.left != null && r.top != null && Number.isFinite(r.left) && Number.isFinite(r.top));
}

function awParseCssTransform2d(rawTransform) {
  const s = String(rawTransform || '').trim();
  if (!s || s === 'none') return null;
  let scale = 1, tx = 0, ty = 0, matched = false;
  const mat3d = s.match(/matrix3d\(\s*([^)]+)\)/i);
  if (mat3d) {
    const vals = mat3d[1].split(',').map(v => Number(v.trim()));
    if (vals.length === 16 && vals.every(Number.isFinite)) {
      const sc = Math.hypot(vals[0], vals[1]);
      if (sc > 0) {
        scale = sc; tx = vals[12]; ty = vals[13]; matched = true;
      }
    }
  }
  const mat = !matched && s.match(/matrix\(\s*([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*,\s*([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*,\s*([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*,\s*([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*,\s*([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*,\s*([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*\)/i);
  if (mat) {
    const a = Number(mat[1]), b = Number(mat[2]), e = Number(mat[5]), f = Number(mat[6]);
    const sc = Math.hypot(a, b);
    if (Number.isFinite(sc) && sc > 0 && Number.isFinite(e) && Number.isFinite(f)) {
      scale = sc; tx = e; ty = f; matched = true;
    }
  }
  if (!matched) {
    const tr = s.match(/translate(?:3d)?\(\s*([+-]?\d*\.?\d+)px(?:\s*,\s*([+-]?\d*\.?\d+)px)?/i);
    const scMatch = s.match(/scale\(\s*([+-]?\d*\.?\d+)/i);
    if (scMatch) {
      const sc = Number(scMatch[1]);
      if (Number.isFinite(sc) && sc > 0) { scale = sc; matched = true; }
    }
    if (tr) {
      const x = Number(tr[1]), y = tr[2] != null ? Number(tr[2]) : 0;
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const scaleBeforeTranslate = Boolean(scMatch && scMatch.index < tr.index);
        tx = scaleBeforeTranslate ? x * scale : x;
        ty = scaleBeforeTranslate ? y * scale : y;
        matched = true;
      }
    }
  }
  if (!matched) return null;
  return { scale, tx, ty, isIdentity: Math.abs(scale - 1) < 1e-4 && Math.abs(tx) < 0.05 && Math.abs(ty) < 0.05 };
}

function awParseTransformOriginAxis(token, size) {
  const t = String(token || '').trim().toLowerCase();
  if (!t || t === 'center') return size / 2;
  if (t === 'left' || t === 'top') return 0;
  if (t === 'right' || t === 'bottom') return size;
  if (t.endsWith('%')) {
    const p = parseFloat(t);
    return Number.isFinite(p) ? (size * p) / 100 : size / 2;
  }
  const px = parseFloat(t);
  return Number.isFinite(px) ? px : size / 2;
}

function awParseTransformOrigin(rawOrigin, w, h) {
  const s = String(rawOrigin || '').trim();
  if (!s) return [w / 2, h / 2];
  const parts = s.split(/\s+/);
  return [
    awParseTransformOriginAxis(parts[0], w),
    awParseTransformOriginAxis(parts.length > 1 ? parts[1] : parts[0], h)
  ];
}

function getCanvasToAnchorTransform(UI) {
  const canvas = UI && UI.canvas;
  if (!canvas) return { sx: 1, sy: 1, tx: 0, ty: 0, offX: 0, offY: 0, cssScale: 1 };
  const anchor = canvas.parentElement;
  const rawOffX = Number.isFinite(canvas.offsetLeft) ? canvas.offsetLeft : 0;
  const rawOffY = Number.isFinite(canvas.offsetTop) ? canvas.offsetTop : 0;
  const cw = canvas.clientWidth || canvas.offsetWidth || 0;
  const ch = canvas.clientHeight || canvas.offsetHeight || 0;
  const rawCss = (canvas.style && canvas.style.transform) || '';
  const cssTf = awParseCssTransform2d(rawCss);

  // Fast zero-reflow path: standard OSD canvas with no CSS transform and anchor as offsetParent
  if ((!cssTf || cssTf.isIdentity) && (!anchor || canvas.offsetParent === anchor || !canvas.offsetParent)) {
    return { sx: 1, sy: 1, tx: rawOffX, ty: rawOffY, offX: rawOffX, offY: rawOffY, cssScale: 1 };
  }

  if (anchor && typeof canvas.getBoundingClientRect === 'function' && typeof anchor.getBoundingClientRect === 'function') {
    try {
      const cRect = canvas.getBoundingClientRect();
      const aRect = anchor.getBoundingClientRect();
      if (cRect && aRect && cRect.width > 0 && cRect.height > 0 && aRect.width > 0 && aRect.height > 0) {
        const effCw = cw || cRect.width;
        const effCh = ch || cRect.height;
        const aw = anchor.clientWidth || anchor.offsetWidth || aRect.width;
        const ah = anchor.clientHeight || anchor.offsetHeight || aRect.height;
        const aInvX = aw / aRect.width;
        const aInvY = ah / aRect.height;
        const rectSx = (cRect.width / effCw) * aInvX;
        const rectSy = (cRect.height / effCh) * aInvY;
        const rectTx = (cRect.left - aRect.left) * aInvX;
        const rectTy = (cRect.top - aRect.top) * aInvY;
        const mockIgnoredCss = Boolean(cssTf && !cssTf.isIdentity && Math.abs(rectSx - 1) < 1e-4 && Math.abs(rectSy - 1) < 1e-4 && Math.abs(rectTx) < 0.05 && Math.abs(rectTy) < 0.05);
        const mockIgnoredOff = Boolean((rawOffX !== 0 || rawOffY !== 0) && (!cssTf || cssTf.isIdentity) && Math.abs(rectTx) < 0.05 && Math.abs(rectTy) < 0.05);
        if (!mockIgnoredCss && !mockIgnoredOff && Number.isFinite(rectSx) && Number.isFinite(rectSy) && rectSx > 0 && rectSy > 0) {
          return { sx: rectSx, sy: rectSy, tx: rectTx, ty: rectTy, offX: rawOffX, offY: rawOffY, cssScale: (rectSx + rectSy) / 2 };
        }
      }
    } catch (e) { /* fall through to analytic transform */ }
  }

  if (cssTf && !cssTf.isIdentity) {
    const [origX, origY] = awParseTransformOrigin(canvas.style && canvas.style.transformOrigin, cw, ch);
    const s = cssTf.scale;
    const tx = rawOffX + origX * (1 - s) + cssTf.tx;
    const ty = rawOffY + origY * (1 - s) + cssTf.ty;
    return { sx: s, sy: s, tx, ty, offX: rawOffX, offY: rawOffY, cssScale: s };
  }
  return { sx: 1, sy: 1, tx: rawOffX, ty: rawOffY, offX: rawOffX, offY: rawOffY, cssScale: 1 };
}

function awSyncAnchorTransform(UI) {
  if (!UI) return null;
  const at = getCanvasToAnchorTransform(UI);
  UI.anchorTransform = at;
  const k = Number(UI.k) || 0;
  const ox = Number(UI.ox) || 0;
  const oy = Number(UI.oy) || 0;
  UI.anchorK = k * ((at.sx + at.sy) / 2);
  UI.anchorOx = at.tx + ox * at.sx;
  UI.anchorOy = at.ty + oy * at.sy;
  return at;
}

function getMapTransformSignature(UI) {
  if (!UI) return '';
  const at = UI.anchorTransform || getCanvasToAnchorTransform(UI);
  return [
    (Number(UI.k) || 0).toFixed(5),
    (Number(UI.ox) || 0).toFixed(2),
    (Number(UI.oy) || 0).toFixed(2),
    (Number(at.sx) || 1).toFixed(4),
    (Number(at.sy) || 1).toFixed(4),
    (Number(at.tx) || 0).toFixed(2),
    (Number(at.ty) || 0).toFixed(2)
  ].join('|');
}

function awQueryMapStageImage(canvas) {
  if (!canvas || typeof canvas.querySelector !== 'function') return null;
  try {
    return canvas.querySelector('img[data-aw-map-img], .osd-world-image, .host-world-image, .map-stage-img');
  } catch (e) {
    return null;
  }
}

function awIsOwnOverlayNode(node) {
  let el = node;
  let guard = 0;
  while (el && guard++ < 8) {
    const id = el.id || (typeof el.getAttribute === 'function' ? el.getAttribute('id') : '');
    if (typeof id === 'string' && id.startsWith('__aw_')) return true;
    el = el.parentElement;
  }
  return false;
}

function observeMapTransformTargets(UI, onSync) {
  if (!UI || typeof onSync !== 'function') return null;
  const cv = UI.canvas, ov = UI.overlayHost, Win = UI.doc && UI.doc.defaultView;
  if ((!cv && !ov) || !Win || typeof Win.MutationObserver !== 'function') return null;
  const observer = new Win.MutationObserver(mutations => {
    if (Array.isArray(mutations) && mutations.length > 0 && mutations.every(m => awIsOwnOverlayNode(m.target))) return;
    onSync();
  });
  const observed = new Set();
  const watch = (el, opts) => {
    if (!el || observed.has(el)) return;
    observed.add(el);
    try { observer.observe(el, opts); } catch (e) { /* ignore */ }
  };
  watch(cv, { attributes: true, attributeFilter: ['style', 'class'] });
  const hasRefEls = Array.isArray(UI.refEls) && UI.refEls.length >= 2;
  if (hasRefEls) {
    for (const r of UI.refEls) {
      if (r && r.el) watch(r.el, { attributes: true, attributeFilter: ['style'] });
    }
    if (ov) watch(ov, { childList: true, attributes: true, attributeFilter: ['style'] });
  } else if (ov) {
    watch(ov, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  }
  const stageImg = awQueryMapStageImage(cv);
  if (stageImg) {
    watch(stageImg, { attributes: true, attributeFilter: ['style', 'class'] });
    if (stageImg.parentElement && stageImg.parentElement !== cv && stageImg.parentElement !== ov) {
      watch(stageImg.parentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    }
  }
  return observer;
}

function awComputeContainFit(canvas, imgW = 4864, imgH = 2774) {
  let W = (canvas && (canvas.clientWidth || canvas.offsetWidth)) || 0;
  let H = (canvas && (canvas.clientHeight || canvas.offsetHeight)) || 0;
  if ((!W || !H) && canvas && typeof canvas.getBoundingClientRect === 'function') {
    try {
      const r = canvas.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) { W = r.width; H = r.height; }
    } catch (e) { /* ignore */ }
  }
  if (!W || !H) { W = 1200; H = 800; }
  const aspect = imgW / imgH;
  const fitW = Math.min(W, H * aspect);
  const fitH = fitW / aspect;
  const k = fitW / imgW;
  return { W, H, k, ox: (W - fitW) / 2, oy: (H - fitH) / 2 };
}

function estimateMapTransform(UI, imgW = 4864, imgH = 2774) {
  if (!UI) return false;
  const fit = awComputeContainFit(UI.canvas, imgW, imgH);
  if (!isFinite(fit.k) || fit.k <= 0) return false;
  UI.estK = fit.k;
  UI.estOx = fit.ox;
  UI.estOy = fit.oy;
  UI.estSize = { w: fit.W, h: fit.H };
  const hasRecentLive = Boolean(
    !UI.estimated &&
    (UI.transformMode === 'osd-viewport' || UI.transformMode === 'dom-refs' || UI.transformMode === 'img-rect' || UI.transformMode === 'canvas-style') &&
    Number.isFinite(UI.k) && UI.k > 0 &&
    Number.isFinite(UI.ox) && Number.isFinite(UI.oy) &&
    (!UI._lastLiveTransformAt || (Date.now() - UI._lastLiveTransformAt) <= 1500)
  );
  if (hasRecentLive) {
    awSyncAnchorTransform(UI);
    return false;
  }
  UI.k = fit.k;
  UI.ox = fit.ox;
  UI.oy = fit.oy;
  awSyncAnchorTransform(UI);
  return true;
}

function resolveLiveMapTransform(host, UI, imgW = 4864, imgH = 2774, onViewportSync) {
  if (!UI) return false;
  const canvas = UI.canvas;
  const anchor = canvas && canvas.parentElement;
  const win = (UI.doc && UI.doc.defaultView) || host || null;
  const canvasCssTf = canvas && canvas.style ? awParseCssTransform2d(canvas.style.transform) : null;
  // Perf: awComputeContainFit() reads canvas.clientWidth/clientHeight, i.e. a synchronous
  // layout read. It used to run on EVERY call, including the Tier-1 (OSD viewer) hot path
  // that fires once per animation frame while panning/zooming. Compute it lazily instead:
  // the hot path never needs it, and resizeFxCanvas() flags staleness when the size moves.
  let fitCache = null;
  const getFit = () => {
    if (fitCache) return fitCache;
    fitCache = awComputeContainFit(canvas, imgW, imgH);
    if (Number.isFinite(fitCache.k) && fitCache.k > 0) {
      UI.estK = fitCache.k;
      UI.estOx = fitCache.ox;
      UI.estOy = fitCache.oy;
      UI.estSize = { w: fitCache.W, h: fitCache.H };
      UI._estSizeStale = false;
    }
    return fitCache;
  };
  if (UI.estSize == null || UI._estSizeStale === true) getFit();

  // Tier 1: OpenSeadragon Viewer instance direct read (canvas-local coordinates)
  const viewerCandidates = [
    UI.osdViewer,
    canvas && canvas._osdViewer,
    canvas && canvas.viewer,
    anchor && anchor._osdViewer,
    anchor && anchor.viewer,
    win && win.viewer,
    win && win.osdViewer,
    win && win.mapViewer,
    host && host.viewer,
    host && host.osdViewer,
    host && host.mapViewer
  ];
  for (const v of viewerCandidates) {
    if (!v || !v.viewport) continue;
    try {
      if (typeof onViewportSync === 'function' && typeof v.addHandler === 'function') {
        if (v._awViewportHandler !== onViewportSync) {
          if (v._awViewportHandler && typeof v.removeHandler === 'function') {
            try {
              v.removeHandler('animation', v._awViewportHandler);
              v.removeHandler('update-viewport', v._awViewportHandler);
            } catch (e) { /* ignore */ }
          }
          v._awViewportHandler = onViewportSync;
          v._awViewportHooked = true;
          v.addHandler('update-viewport', onViewportSync);
        }
        UI._hookedOsdViewer = v;
        UI._hookedOsdHandler = onViewportSync;
      }
      let p0 = null, p1 = null;
      if (typeof v.viewport.imageToViewerElementCoordinates === 'function') {
        p0 = v.viewport.imageToViewerElementCoordinates({ x: 0, y: 0 });
        p1 = v.viewport.imageToViewerElementCoordinates({ x: imgW, y: imgH });
      } else if (typeof v.viewport.viewportToViewerElementCoordinates === 'function') {
        p0 = v.viewport.viewportToViewerElementCoordinates({ x: 0, y: 0 });
        p1 = v.viewport.viewportToViewerElementCoordinates({ x: 1, y: imgH / imgW });
      }
      if (p0 && p1 && Number.isFinite(p0.x) && Number.isFinite(p1.x) && Math.abs(p1.x - p0.x) > 1e-3) {
        UI.k = (p1.x - p0.x) / imgW;
        UI.ox = p0.x;
        UI.oy = p0.y;
        UI.estimated = false;
        UI.transformMode = 'osd-viewport';
        UI._lastLiveTransformAt = Date.now();
        awSyncAnchorTransform(UI);
        return true;
      }
    } catch (e) { /* try next tier */ }
  }

  // Tier 2: DOM landmark references least-squares fit (canvas-local space; never pre-multiply canvasCssTf)
  const rs = collectMapRefs(UI);
  if (rs.length >= 2) {
    const solved = solveOsdLinear(rs, { imgW, imgH });
    if (solved && Number.isFinite(solved.k) && solved.k > 0) {
      // Cross-check against stage image when available (guards against hosts setting both left/top & transform on markers)
      let usedStageImg = false;
      const stageImg = awQueryMapStageImage(canvas);
      if (stageImg && typeof stageImg.getBoundingClientRect === 'function' && typeof canvas.getBoundingClientRect === 'function') {
        try {
          const cRect = canvas.getBoundingClientRect();
          const iRect = stageImg.getBoundingClientRect();
          if (cRect && iRect && cRect.width > 0 && cRect.height > 0 && iRect.width > 20) {
            const cw = canvas.clientWidth || canvas.offsetWidth || cRect.width;
            const ch = canvas.clientHeight || canvas.offsetHeight || cRect.height;
            const sx = cw / cRect.width;
            const sy = ch / cRect.height;
            const imgK = (iRect.width * sx) / imgW;
            const imgOx = (iRect.left - cRect.left) * sx;
            const imgOy = (iRect.top - cRect.top) * sy;
            if (Number.isFinite(imgK) && imgK > 0 && (Math.abs(imgK - solved.k) / Math.max(imgK, 1e-4) > 0.02 || Math.hypot(imgOx - solved.ox, imgOy - solved.oy) > 4)) {
              UI.k = imgK;
              UI.ox = imgOx;
              UI.oy = imgOy;
              UI.transformMode = 'img-rect';
              usedStageImg = true;
            }
          }
        } catch (e) { /* keep solved */ }
      }
      if (!usedStageImg) {
        UI.k = solved.k;
        UI.ox = solved.ox;
        UI.oy = solved.oy;
        UI.transformMode = 'dom-refs';
      }
      UI.estimated = false;
      UI._lastLiveTransformAt = Date.now();
      awSyncAnchorTransform(UI);
      return true;
    }
  }

  // Tier 3: Map stage image bounding rect direct measurement (canvas-local coordinates)
  if (canvas && typeof canvas.getBoundingClientRect === 'function') {
    try {
      const stageImg = awQueryMapStageImage(canvas);
      if (stageImg && typeof stageImg.getBoundingClientRect === 'function') {
        const cRect = canvas.getBoundingClientRect();
        const iRect = stageImg.getBoundingClientRect();
        if (cRect && iRect && cRect.width > 0 && cRect.height > 0 && iRect.width > 20) {
          const cw = canvas.clientWidth || canvas.offsetWidth || cRect.width;
          const ch = canvas.clientHeight || canvas.offsetHeight || cRect.height;
          const sx = cw / cRect.width;
          const sy = ch / cRect.height;
          UI.k = (iRect.width * sx) / imgW;
          UI.ox = (iRect.left - cRect.left) * sx;
          UI.oy = (iRect.top - cRect.top) * sy;
          UI.estimated = false;
          UI.transformMode = 'img-rect';
          UI._lastLiveTransformAt = Date.now();
          awSyncAnchorTransform(UI);
          return true;
        }
      }
    } catch (e) { /* try next tier */ }
  }

  // Tier 2.5: Explicit CSS transform on .openseadragon-canvas (canvas-local stays contain-fit; anchorTransform carries CSS transform)
  if (canvasCssTf && !canvasCssTf.isIdentity) {
    const fit = getFit();
    if (Number.isFinite(fit.k) && fit.k > 0) {
      UI.k = fit.k;
      UI.ox = fit.ox;
      UI.oy = fit.oy;
      UI.estimated = false;
      UI.transformMode = 'canvas-style';
      UI._lastLiveTransformAt = Date.now();
      awSyncAnchorTransform(UI);
      return true;
    }
  }

  // Tier 4: Real-time container contain-fit fallback (never overwrites recent live transform)
  if (estimateMapTransform(UI, imgW, imgH)) {
    UI.estimated = true;
    UI.transformMode = 'estimated-fit';
    return true;
  }
  if (!UI.estimated && Number.isFinite(UI.k) && UI.k > 0) {
    awSyncAnchorTransform(UI);
    return true;
  }
  return false;
}

function releaseLiveMapTransformHook(UI) {
  if (!UI) return;
  const v = UI._hookedOsdViewer || UI.osdViewer || (UI.canvas && (UI.canvas._osdViewer || UI.canvas.viewer));
  const fn = UI._hookedOsdHandler || (v && v._awViewportHandler);
  if (v && fn) {
    if (typeof v.removeHandler === 'function') {
      try {
        v.removeHandler('animation', fn);
        v.removeHandler('update-viewport', fn);
      } catch (e) { /* ignore */ }
    }
    if (v._awViewportHandler === fn) {
      v._awViewportHandler = null;
      v._awViewportHooked = false;
    }
  }
  UI._hookedOsdViewer = null;
  UI._hookedOsdHandler = null;
}

function normToCanvasPx(UI, nx, ny, imgW = 4864, imgH = 2774) {
  const k = Number(UI && UI.k) || 0;
  const ox = Number(UI && UI.ox) || 0;
  const oy = Number(UI && UI.oy) || 0;
  return [k * (Number(nx) * imgW) + ox, k * (Number(ny) * imgH) + oy];
}

function normToCanvasLocalPx(UI, nx, ny, imgW = 4864, imgH = 2774) {
  return normToCanvasPx(UI, nx, ny, imgW, imgH);
}

function canvasLocalToAnchorPx(UI, cx, cy) {
  const at = getCanvasToAnchorTransform(UI);
  return [at.tx + cx * at.sx, at.ty + cy * at.sy];
}

function normToAnchorPx(UI, nx, ny, imgW = 4864, imgH = 2774) {
  const [cx, cy] = normToCanvasLocalPx(UI, nx, ny, imgW, imgH);
  return canvasLocalToAnchorPx(UI, cx, cy);
}

function clientToCanvasPx(UI, clientX, clientY) {
  const canvas = UI && UI.canvas;
  if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const cw = canvas.clientWidth || canvas.offsetWidth || rect.width;
  const ch = canvas.clientHeight || canvas.offsetHeight || rect.height;
  const px = (clientX - rect.left) * (cw / rect.width);
  const py = (clientY - rect.top) * (ch / rect.height);
  return [px, py];
}

function canvasPxToNorm(UI, px, py, imgW = 4864, imgH = 2774) {
  const k = Number(UI && UI.k);
  if (!Number.isFinite(k) || Math.abs(k) < 1e-9) return null;
  const nx = (px - (Number(UI.ox) || 0)) / (k * imgW);
  const ny = (py - (Number(UI.oy) || 0)) / (k * imgH);
  return [
    Math.max(0, Math.min(1, Number(nx.toFixed(6)))),
    Math.max(0, Math.min(1, Number(ny.toFixed(6))))
  ];
}

module.exports = {
  collectAccessibleDocs,
  resolveTavernHostDoc,
  hasTavernShellMarkers,
  resolveCodexOwnerDoc,
  resolveTopLevelMountHost,
  findTavernChatInput,
  writeTavernChatInput,
  isMapViewportVisible,
  ensureCodexModalHost,
  disposeCodexModalHost,
  findMapInHost,
  solveOsdLinear,
  setupMapRefs,
  estimateMapTransform,
  resolveLiveMapTransform,
  releaseLiveMapTransformHook,
  detectMapMessageId,
  Z_LAYER,
  mountOverlayPortal,
  syncThemeVariablesTo,
  normToCanvasPx,
  normToCanvasLocalPx,
  normToAnchorPx,
  getCanvasToAnchorTransform,
  getMapTransformSignature,
  observeMapTransformTargets,
  awComputeContainFit,
  clientToCanvasPx,
  canvasPxToNorm
};
