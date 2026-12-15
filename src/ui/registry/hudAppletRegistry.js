// Registry for map HUD corner applets, mutual-exclusion panel switching,
// unified window sizing, HUD layout targets, and chat #extensionsMenu portals.

const GLOBAL_HUD_APPLETS = new Map();
const GLOBAL_CHAT_PORTALS = new Map();
const CODEX_SHORTCUT_APPLET_ID = '__aw_codex_floating_book__';
const LEGACY_CODEX_SHORTCUT_APPLET_ID = '__aw_builtin_codex_ball__';
const CODEX_SHORTCUT_PORTAL_ID = '__aw_builtin_codex_tavern__';
const CODEX_SHORTCUT_INPUT_ID = '__aw_builtin_codex_input__';
const CODEX_FBOOK_CSS_ID = '__aw_codex_floating_book_css__';
const { bindPointerDragSession, shieldOverlayEvents } = require('../host/gestureKit');
const { collectAccessibleDocs, resolveTavernHostDoc, hasTavernShellMarkers, resolveTopLevelMountHost } = require('../host/docBridge');
const { destroyAwImageLightboxes } = require('../host/overlayManager');

const CODEX_FBOOK_CSS = `
#__aw_codex_floating_book__.aw-fbook,#__aw_codex_floating_book__.aw-fbook *{text-shadow:none}
#__aw_codex_floating_book__.aw-fbook{--aw-fb-leather-hi:#352b22;--aw-fb-leather-lo:#1f1914;--aw-fb-spine:#17120e;--aw-fb-brass:#d4b478;--aw-fb-brass-soft:rgba(212,180,120,.38);--aw-fb-paper:#efe4cc;--aw-fb-paper-line:#cbb996;--aw-fb-ribbon:#8c1d1d;--aw-fb-plaque-bg:rgba(26,21,17,.94);--aw-fb-plaque-fg:#f3ead8;--aw-fb-plaque-sub:#b3a389;position:fixed;right:16px;bottom:max(108px,calc(env(safe-area-inset-bottom,0px) + 92px));z-index:2147482900;width:46px;height:54px;padding:0;border:none;background:transparent;cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:none;outline:none;font-family:"Noto Serif SC","PingFang SC","Microsoft YaHei",serif;transition:opacity 180ms ease}
html[data-theme-mode="light"] #__aw_codex_floating_book__.aw-fbook,body.light-mode #__aw_codex_floating_book__.aw-fbook{--aw-fb-leather-hi:#f5ecd8;--aw-fb-leather-lo:#e4d4b7;--aw-fb-spine:#cbb592;--aw-fb-brass:#6e532b;--aw-fb-brass-soft:rgba(110,83,43,.36);--aw-fb-paper:#fffdf7;--aw-fb-paper-line:#d6c7ab;--aw-fb-ribbon:#8c1d1d;--aw-fb-plaque-bg:rgba(248,241,226,.96);--aw-fb-plaque-fg:#2f2519;--aw-fb-plaque-sub:#75634b}
#__aw_codex_floating_book__.aw-fbook[data-aw-fbook-style="minimal"]{width:38px;height:38px}
.aw-fbook-tome{position:relative;display:block;width:100%;height:100%;filter:drop-shadow(0 5px 14px rgba(0,0,0,.32))}
#__aw_codex_floating_book__.aw-fbook[data-aw-fbook-style="minimal"] .aw-fbook-tome{display:none}
.aw-fbook-minimal{display:none;width:100%;height:100%;box-sizing:border-box;align-items:center;justify-content:center;border-radius:11px;border:1px solid var(--aw-fb-brass-soft);background:linear-gradient(145deg,var(--aw-fb-leather-hi) 0%,var(--aw-fb-leather-lo) 100%);color:var(--aw-fb-brass);box-shadow:0 4px 12px rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.08)}
#__aw_codex_floating_book__.aw-fbook[data-aw-fbook-style="minimal"] .aw-fbook-minimal{display:flex}
.aw-fbook-pages{position:absolute;top:3px;bottom:3px;right:0;width:6px;border-radius:0 4px 4px 0;background:repeating-linear-gradient(180deg,var(--aw-fb-paper) 0,var(--aw-fb-paper) 2px,var(--aw-fb-paper-line) 2px,var(--aw-fb-paper-line) 3px);border:1px solid var(--aw-fb-brass-soft);border-left:none}
.aw-fbook-cover{position:absolute;inset:0 3px 0 0;display:flex;align-items:stretch;border-radius:3px 6px 6px 3px;background:linear-gradient(145deg,var(--aw-fb-leather-hi) 0%,var(--aw-fb-leather-lo) 100%);border:1px solid var(--aw-fb-brass-soft);box-shadow:inset 0 1px 0 rgba(255,255,255,.10),inset 0 -1px 0 rgba(0,0,0,.28);overflow:hidden}
.aw-fbook-spine{width:7px;flex-shrink:0;background:linear-gradient(180deg,transparent 16%,var(--aw-fb-brass-soft) 16%,var(--aw-fb-brass-soft) 19%,transparent 19%,transparent 81%,var(--aw-fb-brass-soft) 81%,var(--aw-fb-brass-soft) 84%,transparent 84%),var(--aw-fb-spine);border-right:1px solid var(--aw-fb-brass-soft)}
.aw-fbook-frame{flex:1;margin:4px;border-radius:2px 3px 3px 2px;border:1px solid color-mix(in srgb,var(--aw-fb-brass) 28%,transparent);display:flex;align-items:center;justify-content:center;color:var(--aw-fb-brass)}
.aw-fbook-svg{display:block}
.aw-fbook-ribbon{position:absolute;right:9px;bottom:-5px;width:7px;height:8px;background:var(--aw-fb-ribbon);clip-path:polygon(0 0,100% 0,100% 100%,50% 68%,0 100%)}
.aw-fbook:hover:not(.is-dragging) .aw-fbook-cover,.aw-fbook:hover:not(.is-dragging) .aw-fbook-minimal{border-color:var(--aw-fb-brass)}
.aw-fbook:focus-visible .aw-fbook-cover,.aw-fbook:focus-visible .aw-fbook-minimal{box-shadow:0 0 0 2px var(--aw-fb-brass)}
#__aw_codex_floating_book__.aw-fbook.is-dragging,#__aw_codex_floating_book__.aw-fbook.is-dragging .aw-fbook-tome,#__aw_codex_floating_book__.aw-fbook.is-dragging .aw-fbook-cover{transition:none!important;transform:none!important}
#__aw_codex_floating_book__.aw-fbook[aria-expanded="true"]{opacity:0!important;pointer-events:none!important}
.aw-fbook-plaque{position:absolute;top:50%;right:calc(100% + 10px);transform:translateY(-50%);opacity:0;pointer-events:none;white-space:nowrap;display:flex;flex-direction:column;align-items:flex-end;gap:1px;padding:5px 10px;border-radius:7px;border:1px solid var(--aw-fb-brass-soft);background:var(--aw-fb-plaque-bg);color:var(--aw-fb-plaque-fg);box-shadow:0 6px 18px rgba(0,0,0,.34);backdrop-filter:blur(6px);transition:opacity 160ms ease}
.aw-fbook[data-aw-side="left"] .aw-fbook-plaque{right:auto;left:calc(100% + 10px);align-items:flex-start;transform:translateY(-50%)}
.aw-fbook:hover:not(.is-dragging) .aw-fbook-plaque,.aw-fbook:focus-visible .aw-fbook-plaque{opacity:1}
.aw-fbook-plaque-title{font-size:calc(11.5px * var(--aw-font-scale, 1));font-weight:700;letter-spacing:.06em;line-height:1.3}.aw-fbook-plaque-sub{font-size:calc(9.5px * var(--aw-font-scale, 1));color:var(--aw-fb-plaque-sub);font-family:"Noto Sans SC",sans-serif;line-height:1.25}
@media(max-width:640px){#__aw_codex_floating_book__.aw-fbook{width:40px;height:48px}#__aw_codex_floating_book__.aw-fbook[data-aw-fbook-style="minimal"]{width:36px;height:36px}.aw-fbook-svg{width:19px;height:22px}.aw-fbook-plaque{display:none}}
@media(prefers-reduced-motion:reduce){#__aw_codex_floating_book__.aw-fbook,.aw-fbook-tome,.aw-fbook-cover,.aw-fbook-ribbon,.aw-fbook-plaque,.aw-fbook-svg{animation:none!important;transition-duration:.01ms!important}}
`;

function hudAppletDisposeDefinition(def, disposed) {
  if (!def || typeof def !== 'object' || !disposed || disposed.has(def)) return;
  disposed.add(def);
  for (const hook of ['dispose', 'destroy']) {
    if (typeof def[hook] !== 'function') continue;
    try { def[hook](); } catch (e) { /* isolate extension cleanup errors */ }
    break;
  }
}

function hudAppletUnlockToast(spec) {
  const emit = root => {
    if (!root) return;
    try {
      const Ctor = root.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
      if (Ctor) root.dispatchEvent(new Ctor('astaria:hud-applet-unlocked', { detail: { id: spec.id, label: spec.label || spec.title || spec.id } }));
    } catch (e) { /* optional host notification */ }
  };
  emit(typeof document !== 'undefined' ? document : null);
  emit(typeof window !== 'undefined' ? window : null);
}

function registerGlobalHudApplet(spec) {
  if (!spec || !spec.id) return false;
  const id = String(spec.id).trim();
  if (!id) return false;
  GLOBAL_HUD_APPLETS.set(id, Object.assign({ id, isCornerPop: true, hudDraggable: true, order: 100 }, spec));
  hudAppletUnlockToast(spec);
  return true;
}

function unregisterGlobalHudApplet(id) {
  const key = String(id || '').trim();
  if (!key) return false;
  return GLOBAL_HUD_APPLETS.delete(key);
}

function registerGlobalChatPortal(spec) {
  if (!spec || !spec.id) return false;
  const id = String(spec.id).trim();
  if (!id) return false;
  GLOBAL_CHAT_PORTALS.set(id, Object.assign({ id, order: 100 }, spec));
  return true;
}

function unregisterGlobalChatPortal(id) {
  const key = String(id || '').trim();
  if (!key) return false;
  return GLOBAL_CHAT_PORTALS.delete(key);
}

function getGlobalHudApplets() {
  return Array.from(GLOBAL_HUD_APPLETS.values()).sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));
}

function getGlobalChatPortals() {
  return Array.from(GLOBAL_CHAT_PORTALS.values()).sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));
}

function createHudAppletRegistry(initialOpts) {
  const localApplets = new Map();
  const localPortals = new Map();
  let lastLayerDoc = null;
  let lastPortalDoc = null;
  const init = initialOpts || {};
  const instanceToken = Symbol('awHudShortcut');
  const nativeCodexBindings = new Map();
  const disposedDefinitions = new WeakSet();
  const portalMountDisposers = [];
  let destroyed = false;
  let lastHostDoc = null;

  if (Array.isArray(init.applets)) {
    init.applets.forEach(spec => {
      if (spec && spec.id) localApplets.set(String(spec.id), Object.assign({ isCornerPop: true, hudDraggable: true, order: 100 }, spec));
    });
  }
  if (Array.isArray(init.chatPortals)) {
    init.chatPortals.forEach(spec => {
      if (spec && spec.id) localPortals.set(String(spec.id), Object.assign({ order: 100 }, spec));
    });
  }

  function registerApplet(spec) {
    if (destroyed || !spec || !spec.id) return false;
    const id = String(spec.id).trim();
    if (!id) return false;
    const previous = localApplets.get(id);
    if (previous) {
      hudAppletDisposeDefinition(previous, disposedDefinitions);
      removeAppletNodes(previous, [lastLayerDoc, typeof document !== 'undefined' ? document : null]);
    }
    localApplets.set(id, Object.assign({ id, isCornerPop: true, hudDraggable: true, order: 100 }, spec));
    hudAppletUnlockToast(spec);
    return true;
  }

  function unbindNativeCodex(scope, record) {
    if (!scope || !record) return;
    try {
      if (typeof record.dispose === 'function') record.dispose();
      else if (typeof scope.eventOff === 'function') scope.eventOff(record.eventName, record.callback);
      else if (typeof scope.eventRemoveListener === 'function') scope.eventRemoveListener(record.eventName, record.callback);
    } catch (e) { /* isolate host event cleanup errors */ }
    try { scope._awNativeCodexBtnBound = false; } catch (e) { /* ignore */ }
  }

  function disposePortalMounts(id) {
    for (let index = portalMountDisposers.length - 1; index >= 0; index--) {
      const record = portalMountDisposers[index];
      if (id != null && record.id !== id) continue;
      portalMountDisposers.splice(index, 1);
      try { record.dispose?.(); } catch (e) { /* isolate portal cleanup errors */ }
    }
  }

  function removeAppletNodes(spec, docs) {
    if (!spec) return;
    const key = String(spec.id || '').trim();
    const elIds = [spec.elementId, key ? `__aw_applet_${key}__` : null].filter(Boolean);
    for (const d of (docs || []).filter(Boolean)) {
      try {
        for (const eid of elIds) {
          const escaped = String(eid).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          const el = (typeof d.getElementById === 'function' && d.getElementById(eid))
            || (typeof d.querySelector === 'function' && d.querySelector(`[id="${escaped}"]`));
          el?.remove?.();
        }
        if (key && typeof d.querySelectorAll === 'function') {
          d.querySelectorAll(`[data-aw-act="toggle-applet:${key}"]`).forEach(btn => btn?.remove?.());
        }
      } catch (e) { /* isolate DOM cleanup errors */ }
    }
  }

  function removePortalNodes(spec, docs) {
    if (!spec) return;
    const key = String(spec.id || '').trim();
    const elIds = [spec.elementId, key ? `__aw_portal_${key}__` : null].filter(Boolean);
    for (const d of (docs || []).filter(Boolean)) {
      try {
        if (key && typeof d.querySelectorAll === 'function') {
          d.querySelectorAll(`[data-aw-chat-portal="${key}"]`).forEach(el => el?.remove?.());
        }
        for (const eid of elIds) {
          const escaped = String(eid).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          const el = (typeof d.getElementById === 'function' && d.getElementById(eid))
            || (typeof d.querySelector === 'function' && d.querySelector(`[id="${escaped}"]`));
          el?.remove?.();
        }
      } catch (e) { /* isolate portal DOM cleanup errors */ }
    }
  }

  function disposeCustomExtensions(docs) {
    const applets = getCustomApplets();
    const portals = getChatPortals();
    const cleanupDocs = (docs || [lastLayerDoc, lastPortalDoc, lastHostDoc, typeof document !== 'undefined' ? document : null]).filter(Boolean);
    for (const spec of applets) hudAppletDisposeDefinition(spec, disposedDefinitions);
    for (const spec of applets) removeAppletNodes(spec, cleanupDocs);
    for (const spec of portals) hudAppletDisposeDefinition(spec, disposedDefinitions);
    for (const spec of portals) removePortalNodes(spec, cleanupDocs);
    disposePortalMounts();
    localApplets.clear();
    localPortals.clear();
  }

  function openBuiltinCodex(c) {
    if (destroyed) return;
    const UI = c.UI || {};
    UI.codexOpen = true;
    if (typeof c.renderCodexModal === 'function') c.renderCodexModal(true);
  }

  function disposeBookNode(el) {
    if (!el) return;
    try { if (typeof el._awDispose === 'function') el._awDispose(); } catch (e) { /* ignore */ }
    try { el.remove?.(); } catch (e) { /* ignore */ }
  }

  function removeShortcutNodes(docs, includeCss = false) {
    for (const d of docs) {
      try {
        disposeBookNode(d.getElementById?.(CODEX_SHORTCUT_APPLET_ID));
        disposeBookNode(d.getElementById?.(LEGACY_CODEX_SHORTCUT_APPLET_ID));
        d.getElementById?.(CODEX_SHORTCUT_PORTAL_ID)?.remove?.();
        d.getElementById?.(CODEX_SHORTCUT_INPUT_ID)?.remove?.();
        d.querySelectorAll?.('[data-aw-chat-portal="__aw_builtin_codex_tavern__"]').forEach?.(el => el.remove?.());
        if (includeCss) d.getElementById?.(CODEX_FBOOK_CSS_ID)?.remove?.();
      } catch (e) { /* ignore cross-document cleanup */ }
    }
  }

  function ensureFbookStyles(doc) {
    if (!doc) return;
    const existing = doc.getElementById?.(CODEX_FBOOK_CSS_ID);
    if (existing) {
      if (existing.textContent !== CODEX_FBOOK_CSS) existing.textContent = CODEX_FBOOK_CSS;
      return;
    }
    const style = doc.createElement('style');
    style.id = CODEX_FBOOK_CSS_ID;
    style.textContent = CODEX_FBOOK_CSS;
    (doc.head || doc.documentElement || doc.body)?.appendChild?.(style);
  }

  function applyBookPosition(el, UI, win) {
    if (!el?.style || UI._fbookDragging) return;
    const isMinimal = UI.fbookStyle === 'minimal';
    el.setAttribute?.('data-aw-fbook-style', isMinimal ? 'minimal' : 'tome');
    const vw = Number(win?.innerWidth) || 1440;
    const vh = Number(win?.innerHeight) || 900;
    const fallbackW = isMinimal ? (vw <= 640 ? 36 : 38) : (vw <= 640 ? 40 : 46);
    const fallbackH = isMinimal ? (vw <= 640 ? 36 : 38) : (vw <= 640 ? 48 : 54);
    const width = Number(el.offsetWidth) || fallbackW;
    const height = Number(el.offsetHeight) || fallbackH;
    const pos = UI.codexBookPos || { xRatio: null, yRatio: 0.72, side: 'right', docked: false };
    const top = Math.max(8, Math.min(Math.max(8, vh - height - 8), Number(pos.yRatio) * vh));
    el.style.top = `${Math.round(top)}px`;
    el.style.bottom = 'auto';
    el.classList.toggle?.('is-docked', Boolean(pos.docked));
    el.setAttribute?.('data-aw-side', pos.side === 'left' ? 'left' : 'right');
    if (pos.docked) {
      el.style.left = pos.side === 'left' ? '8px' : 'auto';
      el.style.right = pos.side === 'left' ? 'auto' : '8px';
    } else if (pos.xRatio !== null && Number.isFinite(Number(pos.xRatio))) {
      el.style.left = `${Math.round(Math.max(8, Math.min(Math.max(8, vw - width - 8), Number(pos.xRatio) * vw)))}px`;
      el.style.right = 'auto';
    } else {
      el.style.left = 'auto';
      el.style.right = '16px';
    }
  }

  function createFbook(ctx, hostDoc) {
    const c = ctx || {}, UI = c.UI || {};
    const win = hostDoc.defaultView || c.host || (typeof window !== 'undefined' ? window : null);
    const el = hostDoc.createElement('button');
    el.type = 'button';
    el.id = CODEX_SHORTCUT_APPLET_ID;
    el.className = 'aw-fbook';
    el.setAttribute('data-aw-side', 'right');
    el.setAttribute('data-aw-fbook-style', UI.fbookStyle === 'minimal' ? 'minimal' : 'tome');
    el.setAttribute('aria-label', '打开阿斯塔利亚世界图鉴');
    el.setAttribute('aria-expanded', UI.codexOpen ? 'true' : 'false');
    el.innerHTML = `<span class="aw-fbook-plaque" aria-hidden="true"><span class="aw-fbook-plaque-title">阿斯塔利亚 · 图鉴</span><span class="aw-fbook-plaque-sub">点击翻阅 · 按住移位</span></span><span class="aw-fbook-tome" aria-hidden="true"><span class="aw-fbook-pages"></span><span class="aw-fbook-cover"><span class="aw-fbook-spine"></span><span class="aw-fbook-frame"><svg class="aw-fbook-svg" viewBox="0 0 28 32" width="22" height="25" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 5.5V3H5.5M22.5 3H25V5.5M3 26.5V29H5.5M22.5 29H25V26.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity="0.62"/><circle cx="14" cy="15" r="8.2" stroke="currentColor" stroke-width="1.05" stroke-dasharray="2.1 1.6" opacity="0.72"/><path d="M16.8 9.2A6.2 6.2 0 1 0 19.6 19.4A5.1 5.1 0 1 1 16.8 9.2Z" stroke="currentColor" stroke-width="1.05" opacity="0.55"/><path d="M14 8.6L15.45 13.55L20.4 15L15.45 16.45L14 21.4L12.55 16.45L7.6 15L12.55 13.55Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.15" stroke-linejoin="round"/><circle cx="14" cy="15" r="1.25" fill="currentColor"/><line x1="8.5" y1="26" x2="19.5" y2="26" stroke="currentColor" stroke-width="1" stroke-linecap="round" opacity="0.5"/></svg></span></span><span class="aw-fbook-ribbon"></span></span><span class="aw-fbook-minimal" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="8.2" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2.2 1.6" opacity="0.75"/><path d="M12 5.2L13.65 10.35L18.8 12L13.65 13.65L12 18.8L10.35 13.65L5.2 12L10.35 10.35Z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/></svg></span>`;
    let suppressClickUntil = 0, lastToggleAt = 0;
    const geometry = () => {
      const vw = Number(win?.innerWidth) || 1440, vh = Number(win?.innerHeight) || 900;
      const isMin = UI.fbookStyle === 'minimal';
      const width = Number(el.offsetWidth) || (isMin ? 38 : (vw <= 640 ? 40 : 46));
      const height = Number(el.offsetHeight) || (isMin ? 38 : (vw <= 640 ? 48 : 54));
      return { vw, vh, width, height };
    };
    const toggleCodexOpen = () => {
      const now = Date.now();
      if (now - lastToggleAt < 280) return;
      lastToggleAt = now;
      UI.codexOpen = !UI.codexOpen;
      el.setAttribute('aria-expanded', UI.codexOpen ? 'true' : 'false');
      c.renderCodexModal?.(true);
    };
    const finish = session => {
      const wasMoved = session.moved;
      const finalLeft = session.liveLeft;
      const finalTop = session.liveTop;
      const dragHeight = session.height;
      UI._fbookDragging = false;
      el.classList.remove?.('is-dragging');
      el.removeAttribute?.('data-aw-dragging');
      if (session.moved) {
        suppressClickUntil = Date.now() + 320;
        const { vw, vh, width } = geometry();
        const left = Math.max(8, Math.min(Math.max(8, vw - width - 8), finalLeft));
        const top = Math.max(8, Math.min(Math.max(8, vh - dragHeight - 8), finalTop));
        const side = left + width / 2 < vw / 2 ? 'left' : 'right';
        const docked = left <= 12 || left + width >= vw - 12;
        UI.codexBookPos = { xRatio: docked ? null : left / vw, yRatio: top / vh, side, docked };
        try { c.savePrefs?.(); } catch (e) { /* ignore */ }
      }
      applyBookPosition(el, UI, win);
    };
    const stopDrag = bindPointerDragSession(el, el, {
      doc: hostDoc,
      host: win,
      threshold: 5,
      draggingClass: 'is-dragging',
      dragCleanupTarget: UI,
      onStart: (pt, ev, session) => {
        const { vw, vh, width, height } = geometry();
        const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
        let baseLeft;
        let baseTop;
        if (rect && rect.width > 0 && rect.height > 0) {
          baseLeft = Math.max(8, Math.min(Math.max(8, vw - width - 8), rect.left));
          baseTop = Math.max(8, Math.min(Math.max(8, vh - height - 8), rect.top));
        } else {
          if (el.classList.contains?.('is-docked') && el.getAttribute('data-aw-side') !== 'left') baseLeft = vw - width - 8;
          else if (el.classList.contains?.('is-docked')) baseLeft = 8;
          else if (el.style.left && el.style.left !== 'auto') baseLeft = parseFloat(el.style.left) || 8;
          else baseLeft = vw - width - 16;
          baseTop = el.style.top && el.style.top !== 'auto' ? parseFloat(el.style.top) || 8 : Math.round(0.72 * vh);
        }
        Object.assign(session, { baseLeft, baseTop, liveLeft: baseLeft, liveTop: baseTop, height });
        UI._fbookDragging = true;
        el.setAttribute?.('data-aw-dragging', '1');
      },
      onMove: (pt, dx, dy, ev, session) => {
        const { vw, vh, width } = geometry();
        session.liveLeft = Math.max(8, Math.min(Math.max(8, vw - width - 8), session.baseLeft + dx));
        session.liveTop = Math.max(8, Math.min(Math.max(8, vh - session.height - 8), session.baseTop + dy));
        el.style.left = `${Math.round(session.liveLeft)}px`;
        el.style.top = `${Math.round(session.liveTop)}px`;
        el.style.right = 'auto'; el.style.bottom = 'auto';
      },
      onEnd: finish,
      onCancel: finish
    });
    const onResize = () => applyBookPosition(el, UI, win);
    const onClick = ev => {
      ev?.stopPropagation?.();
      if (Date.now() < suppressClickUntil || UI._fbookDragging) return;
      toggleCodexOpen();
    };
    el.addEventListener?.('click', onClick);
    win?.addEventListener?.('resize', onResize);
    el._awToken = instanceToken;
    el._awDispose = () => {
      stopDrag();
      el.removeEventListener?.('click', onClick);
      win?.removeEventListener?.('resize', onResize);
      UI._fbookDragging = false;
    };
    resolveTopLevelMountHost(hostDoc)?.appendChild?.(el);
    applyBookPosition(el, UI, win);
    return el;
  }

  function syncHostCodexShortcuts(ctx) {
    if (destroyed) return;
    const c = ctx || {}, UI = c.UI || {};
    // The host tick runs this every round; re-apply the codex frame so a narrow layout that
    // was defeated by a scrolled or transformed viewport repairs itself without user input.
    if (UI.codexOpen && UI.codexModal && typeof UI.codexModal._awReapply === 'function') {
      try { UI.codexModal._awReapply(); } catch (e) { /* ignore */ }
    }
    const docs = collectAccessibleDocs(c.host, UI.doc);
    const hostDoc = resolveTavernHostDoc(c.host, UI.doc);
    UI.hostDoc = hostDoc;
    UI.topWin = hostDoc?.defaultView || c.host || null;
    if (lastHostDoc && lastHostDoc !== hostDoc) removeShortcutNodes([lastHostDoc]);
    lastHostDoc = hostDoc;
    for (const d of docs) {
      try { d.getElementById?.(LEGACY_CODEX_SHORTCUT_APPLET_ID)?.remove?.(); } catch (e) { /* ignore */ }
    }
    const ballOn = UI.modCodexFloatingBall === true;
    const autoHost = hasTavernShellMarkers(hostDoc) || Boolean(init.hostDoc && init.hostDoc === hostDoc);
    if (!ballOn || !autoHost) removeShortcutNodes(docs, true);
    else if (hostDoc?.body) {
      ensureFbookStyles(hostDoc);
      for (const d of docs) {
        if (d === hostDoc) continue;
        try { disposeBookNode(d.getElementById?.(CODEX_SHORTCUT_APPLET_ID)); } catch (e) { /* ignore */ }
      }
      let book = hostDoc.getElementById?.(CODEX_SHORTCUT_APPLET_ID);
      const draggingBook = book?.getAttribute?.('data-aw-dragging') === '1';
      if (!draggingBook && book && book._awToken !== instanceToken) { disposeBookNode(book); book = null; }
      if (!book && !draggingBook) book = createFbook(c, hostDoc);
      if (!draggingBook && book) {
        book.setAttribute?.('aria-expanded', UI.codexOpen ? 'true' : 'false');
        book.setAttribute?.('data-aw-fbook-style', UI.fbookStyle === 'minimal' ? 'minimal' : 'tome');
      }
    }

    const portalOn = UI.modCodexTavernPortal === true;
    if (portalOn && !localPortals.has(CODEX_SHORTCUT_PORTAL_ID)) {
      localPortals.set(CODEX_SHORTCUT_PORTAL_ID, {
        id: CODEX_SHORTCUT_PORTAL_ID, elementId: CODEX_SHORTCUT_PORTAL_ID,
        label: '阿斯塔利亚世界图鉴', order: -1000,
        html: '<span>阿斯塔利亚世界图鉴</span>',
        onClick: ev => { ev.stopPropagation(); openBuiltinCodex(c); }
      });
    } else if (!portalOn) {
      localPortals.delete(CODEX_SHORTCUT_PORTAL_ID);
      for (const d of docs) {
        try { d.getElementById?.(CODEX_SHORTCUT_PORTAL_ID)?.remove?.(); d.querySelectorAll?.('[data-aw-chat-portal="__aw_builtin_codex_tavern__"]').forEach?.(el => el.remove?.()); } catch (e) { /* ignore */ }
      }
    }
    if (portalOn && hostDoc) {
      for (const d of docs) {
        if (d === hostDoc) continue;
        try { d.getElementById?.(CODEX_SHORTCUT_PORTAL_ID)?.remove?.(); d.querySelectorAll?.('[data-aw-chat-portal="__aw_builtin_codex_tavern__"]').forEach?.(el => el.remove?.()); } catch (e) { /* ignore */ }
      }
      mountChatPortals(hostDoc);
    }

    const inputOn = UI.modCodexInputButton !== false;
    for (const d of docs) {
      try { d.getElementById?.(CODEX_SHORTCUT_INPUT_ID)?.remove?.(); } catch (e) { /* remove legacy wild button */ }
    }
    const NATIVE_BTN_NAME = '阿斯塔利亚图鉴';
    const helperScopes = [...new Set([
      c.host?.TavernHelper,
      c.host,
      UI.topWin?.TavernHelper,
      UI.topWin,
      typeof window !== 'undefined' ? window.TavernHelper : null,
      typeof window !== 'undefined' ? window : null
    ].filter(Boolean))];
    const liveScopes = new Set(helperScopes);
    for (const [scope, record] of nativeCodexBindings) {
      if (liveScopes.has(scope)) continue;
      unbindNativeCodex(scope, record);
      nativeCodexBindings.delete(scope);
    }
    for (const scope of helperScopes) {
      try {
        if (typeof scope.eventOn === 'function' && typeof scope.getButtonEvent === 'function' && !nativeCodexBindings.has(scope)) {
          const evtName = scope.getButtonEvent(NATIVE_BTN_NAME);
          if (evtName) {
            const callback = () => openBuiltinCodex(c);
            const dispose = scope.eventOn(evtName, callback);
            nativeCodexBindings.set(scope, { eventName: evtName, callback, dispose });
            scope._awNativeCodexBtnBound = true;
          }
        }
        if (typeof scope.getScriptButtons === 'function' && typeof scope.replaceScriptButtons === 'function') {
          if (UI._lastSyncedNativeBtnVis !== inputOn) {
            const curBtns = scope.getScriptButtons();
            const list = Array.isArray(curBtns) ? curBtns.map(b => Object.assign({}, b)) : [];
            const hit = list.find(b => b && b.name === NATIVE_BTN_NAME);
            if (hit) {
              if (Boolean(hit.visible) !== inputOn) {
                hit.visible = inputOn;
                scope.replaceScriptButtons(list);
              }
            } else {
              list.push({ name: NATIVE_BTN_NAME, visible: inputOn });
              scope.replaceScriptButtons(list);
            }
            UI._lastSyncedNativeBtnVis = inputOn;
          }
          break;
        }
      } catch (e) { /* host without script button runtime */ }
    }
  }

  function destroyShortcuts(ctx) {
    if (destroyed) return;
    destroyed = true;
    const c = ctx || {}, UI = c.UI || {};
    const docs = collectAccessibleDocs(c.host, UI.doc);
    removeShortcutNodes(docs, true);
    for (const d of docs) {
      try { destroyAwImageLightboxes(d); } catch (e) { /* ignore lightbox cleanup errors */ }
      try {
        d.getElementById?.('__aw_codex_modal__')?.remove?.();
        d.getElementById?.('__aw_changelog_modal__')?.remove?.();
      } catch (e) { /* ignore */ }
    }
    const helperScopes = [
      c.host?.TavernHelper,
      c.host,
      UI.topWin?.TavernHelper,
      UI.topWin,
      typeof window !== 'undefined' ? window.TavernHelper : null,
      typeof window !== 'undefined' ? window : null
    ].filter(Boolean);
    for (const scope of helperScopes) {
      try {
        scope._awNativeCodexBtnBound = false;
        if (typeof scope.getScriptButtons === 'function' && typeof scope.replaceScriptButtons === 'function') {
          const curBtns = scope.getScriptButtons();
          if (Array.isArray(curBtns) && curBtns.some(b => b && b.name === '阿斯塔利亚图鉴')) {
            scope.replaceScriptButtons(curBtns.filter(b => !b || b.name !== '阿斯塔利亚图鉴'));
          }
          break;
        }
      } catch (e) { /* ignore */ }
    }
    for (const [scope, record] of nativeCodexBindings) unbindNativeCodex(scope, record);
    nativeCodexBindings.clear();
    disposeCustomExtensions(docs);
    localPortals.delete(CODEX_SHORTCUT_PORTAL_ID);
    lastHostDoc = null;
  }

  function unregisterApplet(id, doc) {
    const key = String(id || '').trim();
    if (!key) return false;
    const spec = localApplets.get(key) || GLOBAL_HUD_APPLETS.get(key) || null;
    const removedLocal = localApplets.delete(key);
    const removedGlobal = GLOBAL_HUD_APPLETS.delete(key);
    if (spec) hudAppletDisposeDefinition(spec, disposedDefinitions);
    const docs = [doc, lastLayerDoc, typeof document !== 'undefined' ? document : null].filter(Boolean);
    removeAppletNodes(spec, docs);
    return Boolean(removedLocal || removedGlobal);
  }

  function registerChatPortal(spec) {
    if (destroyed || !spec || !spec.id) return false;
    const id = String(spec.id).trim();
    if (!id) return false;
    const previous = localPortals.get(id);
    if (previous) {
      hudAppletDisposeDefinition(previous, disposedDefinitions);
      removePortalNodes(previous, [lastPortalDoc, lastLayerDoc, typeof document !== 'undefined' ? document : null]);
    }
    disposePortalMounts(id);
    localPortals.set(id, Object.assign({ id, order: 100 }, spec));
    return true;
  }

  function unregisterChatPortal(id, doc) {
    const key = String(id || '').trim();
    if (!key) return false;
    const spec = localPortals.get(key) || GLOBAL_CHAT_PORTALS.get(key) || null;
    const removedLocal = localPortals.delete(key);
    const removedGlobal = GLOBAL_CHAT_PORTALS.delete(key);
    if (spec) hudAppletDisposeDefinition(spec, disposedDefinitions);
    disposePortalMounts(key);
    const docs = [doc, lastPortalDoc, lastLayerDoc, typeof document !== 'undefined' ? document : null].filter(Boolean);
    removePortalNodes(spec, docs);
    return Boolean(removedLocal || removedGlobal);
  }

  function mountChatPortals(doc) {
    if (!doc || typeof doc.getElementById !== 'function') return 0;
    for (let index = portalMountDisposers.length - 1; index >= 0; index--) {
      if (portalMountDisposers[index].doc === doc) continue;
      const [record] = portalMountDisposers.splice(index, 1);
      try { record.dispose?.(); } catch (e) { /* isolate portal cleanup errors */ }
    }
    lastPortalDoc = doc;
    const menu = doc.getElementById('extensionsMenu');
    if (!menu) return 0;
    let mounted = 0;
    for (const portal of getChatPortals()) {
      if (typeof portal.mount === 'function') {
        try {
          for (let index = portalMountDisposers.length - 1; index >= 0; index--) {
            const record = portalMountDisposers[index];
            if (record.id !== portal.id || record.doc !== doc) continue;
            portalMountDisposers.splice(index, 1);
            try { record.dispose?.(); } catch (e) { /* isolate portal cleanup errors */ }
          }
          const dispose = portal.mount(menu, doc);
          if (typeof dispose === 'function') portalMountDisposers.push({ id: portal.id, doc, dispose });
          mounted++;
        } catch (e) { /* isolate custom portal errors */ }
        continue;
      }
      const itemId = String(portal.elementId || `__aw_portal_${portal.id}__`);
      let el = doc.getElementById(itemId);
      if (!el) {
        el = doc.createElement('div');
        el.id = itemId;
        el.className = portal.className || 'list-group-item flex-container flexGap5 interactable';
        if (typeof el.setAttribute === 'function') el.setAttribute('data-aw-chat-portal', portal.id);
        el.innerHTML = portal.html || `<span>${String(portal.label || portal.id)}</span>`;
        if (typeof portal.onClick === 'function' && typeof el.addEventListener === 'function') {
          el.addEventListener('click', ev => {
            try { portal.onClick(ev, doc); } catch (e) { /* ignore */ }
          });
        }
        menu.appendChild(el);
      } else if (el.parentElement !== menu) {
        menu.appendChild(el);
      }
      mounted++;
    }
    return mounted;
  }

  function getCustomApplets() {
    const merged = new Map();
    for (const [k, v] of GLOBAL_HUD_APPLETS.entries()) merged.set(k, v);
    for (const [k, v] of localApplets.entries()) merged.set(k, v);
    return Array.from(merged.values()).sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));
  }

  function getApplet(id) {
    const key = String(id || '');
    return localApplets.get(key) || GLOBAL_HUD_APPLETS.get(key) || null;
  }

  function getChatPortals() {
    const merged = new Map();
    for (const [k, v] of GLOBAL_CHAT_PORTALS.entries()) merged.set(k, v);
    for (const [k, v] of localPortals.entries()) merged.set(k, v);
    return Array.from(merged.values()).sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));
  }

  function resolveAppletElement(applet, ctx) {
    const c = ctx || {};
    const UI = c.UI || {};
    if (typeof applet.getElement === 'function') {
      return applet.getElement(c) || null;
    }
    if (applet.propName && UI[applet.propName]) return UI[applet.propName];
    if (applet.elementId && UI.doc && typeof UI.doc.getElementById === 'function') {
      return UI.doc.getElementById(applet.elementId);
    }
    return null;
  }

  function ensureCustomLayers(ctx, anchor, doc) {
    if (destroyed) return;
    const c = ctx || {};
    syncHostCodexShortcuts(c);
    const UI = c.UI || {};
    const targetDoc = doc || UI.doc;
    const targetAnchor = anchor || (UI.canvas && UI.canvas.parentElement);
    if (!targetDoc || !targetAnchor) return;
    lastLayerDoc = targetDoc;

    for (const applet of getCustomApplets()) {
      if (typeof applet.ensureElement === 'function') {
        applet.ensureElement(c, targetAnchor, targetDoc);
        continue;
      }
      if (!applet.elementId) continue;
      let el = resolveAppletElement(applet, c);
      if (!el || el.parentElement !== targetAnchor) {
        el = targetDoc.createElement('div');
        el.id = applet.elementId;
        if (applet.isCornerPop !== false) el.className = 'aw-corner-pop';
        el.style.display = 'none';
        shieldOverlayEvents(el);
        targetAnchor.appendChild(el);
        if (applet.propName) UI[applet.propName] = el;
      }
    }
  }

  function renderCustomApplets(ctx, force) {
    if (destroyed) return;
    const c = ctx || {};
    syncHostCodexShortcuts(c);
    if (c.UI?.hostDoc) mountChatPortals(c.UI.hostDoc);
    for (const applet of getCustomApplets()) {
      if (typeof applet.render === 'function') {
        try { applet.render(c, Boolean(force)); } catch (e) { /* isolate custom applet errors */ }
      }
    }
  }

  function closeOtherPanels(except, ctx) {
    const c = ctx || {};
    const UI = c.UI || {};
    const opts = c.opts || {};

    if (typeof c.stopHudEdit === 'function') c.stopHudEdit();
    if (UI.dragCleanup) UI.dragCleanup();

    if (except !== 'changelog' && UI.changelogOpen) {
      UI.changelogOpen = false;
      UI.changelogEditMode = false;
      if (typeof c.renderChangelogModal === 'function') c.renderChangelogModal();
    }
    if (except !== 'detail') UI.selectedRegionId = null;
    if (except !== 'subreg') UI.subRegOpen = false;
    if (except !== 'settings') UI.settingsOpen = false;
    if (except !== 'lasso' && UI.lassoOpen) {
      UI.lassoOpen = false;
      UI.lassoMode = false;
      UI.geoAuditMode = false;
      if (UI.lassoDock && UI.lassoDock.style) UI.lassoDock.style.display = 'none';
    }
    if (except !== 'landmark') {
      UI.landmarkPopOpen = false;
      UI.landmarkPlacementActive = false;
      UI.landmarkDraggingId = '';
      if (UI.landmarkPop && UI.landmarkPop.style) UI.landmarkPop.style.display = 'none';
      if (UI.landmarkBanner && UI.landmarkBanner.style) UI.landmarkBanner.style.display = 'none';
    }
    if (except !== 'codex') {
      UI.codexOpen = false;
      UI.codexDevOpen = false;
      UI.codexCovenantOpen = false;
    }
    if (except !== 'memo' && typeof opts.onCloseMemoBook === 'function') {
      opts.onCloseMemoBook();
    }

    for (const applet of getCustomApplets()) {
      if (applet.id === except) continue;
      if (typeof applet.close === 'function') {
        try { applet.close(c); } catch (e) { /* ignore */ }
      } else {
        if (UI.customApplets && Object.prototype.hasOwnProperty.call(UI.customApplets, applet.id)) {
          UI.customApplets[applet.id] = false;
        }
        const el = resolveAppletElement(applet, c);
        if (el && el.style) el.style.display = 'none';
      }
    }
  }

  function applyCardSizing(ctx) {
    const c = ctx || {};
    const UI = c.UI || {};
    if (typeof c.applyBadgeScale === 'function') c.applyBadgeScale();

    const cm = UI.codexModal;
    if (cm && cm.style && typeof cm.style.setProperty === 'function') {
      const fontScale = Number.isFinite(Number(UI.fontScale)) && Number(UI.fontScale) > 0 ? Math.max(0.85, Math.min(1.25, Number(UI.fontScale))) : 1;
      cm.style.setProperty('--aw-font-scale', String(fontScale));
    }

    const dc = UI.detailCard;
    if (dc && dc.style) {
      let bottomClear = 62;
      const anchor = dc.parentElement || (UI.canvas && UI.canvas.parentElement) || null;
      const hostW = (anchor && (anchor.clientWidth || anchor.offsetWidth)) || 0;
      if (hostW > 0 && hostW <= 720) {
        const ab = UI.astroBar;
        const hostH = (anchor && (anchor.clientHeight || anchor.offsetHeight)) || 0;
        const dcTop = 46;
        let astroH = 0;
        let astroTopRel = null;
        if (ab && ab.style && ab.style.display !== 'none') {
          try {
            const abRect = typeof ab.getBoundingClientRect === 'function' ? ab.getBoundingClientRect() : null;
            const aRect = (anchor && typeof anchor.getBoundingClientRect === 'function') ? anchor.getBoundingClientRect() : null;
            if (abRect && Number.isFinite(abRect.height) && abRect.height > 0) {
              astroH = Math.ceil(abRect.height);
              if (aRect && Number.isFinite(aRect.top) && Number.isFinite(abRect.top) && abRect.top > aRect.top) {
                astroTopRel = abRect.top - aRect.top;
              }
            }
          } catch (e) { /* ignore */ }
          if (!astroH) astroH = Math.ceil(ab.offsetHeight || 0);
        }
        if (astroTopRel != null && hostH > 0) {
          const maxDetailH = Math.max(140, Math.floor(astroTopRel - dcTop - 10));
          bottomClear = Math.max(dcTop + 16, Math.ceil(hostH - maxDetailH));
        } else {
          bottomClear = dcTop + (astroH > 0 ? astroH + 22 : 16);
        }
      }
      if (typeof dc.style.setProperty === 'function') {
        dc.style.setProperty('--aw-card-w', UI.cardWidth + 'px');
        dc.style.setProperty('--aw-card-mh', UI.cardMaxHeightPct + '%');
        dc.style.setProperty('--aw-detail-bottom-clear', `${bottomClear}px`);
        dc.style.setProperty('--aw-font-scale', String(UI.fontScale));
      } else {
        dc.style.width = UI.cardWidth + 'px';
        dc.style.maxHeight = UI.cardMaxHeightPct + '%';
      }
    }

    const cornerDims = {
      subreg: {
        w: `${Number.isFinite(UI.subRegWidth) ? UI.subRegWidth : 340}px`,
        h: `${Number.isFinite(UI.subRegHeight) ? UI.subRegHeight : 420}px`
      },
      settings: {
        w: `${Number.isFinite(UI.settingsWidth) ? UI.settingsWidth : 256}px`,
        h: `${Number.isFinite(UI.settingsMaxHeightPct) ? UI.settingsMaxHeightPct : 62}%`
      }
    };
    for (const [key, el] of [['subreg', UI.subRegPop], ['settings', UI.settingsPop]]) {
      if (el && el.style && typeof el.style.setProperty === 'function') {
        el.style.setProperty('--aw-font-scale', String(UI.fontScale));
        el.style.setProperty('--aw-window-width', cornerDims[key].w);
        el.style.setProperty('--aw-window-height', cornerDims[key].h);
        if (typeof el.style.removeProperty === 'function') el.style.removeProperty('--aw-window-scale');
        el.style.transform = '';
      }
    }

    if (!UI.windowScales) UI.windowScales = { subreg: 1, settings: 1 };
    for (const applet of getCustomApplets()) {
      if (applet.isCornerPop === false) continue;
      const el = resolveAppletElement(applet, c);
      if (el && el.style && typeof el.style.setProperty === 'function') {
        if (!Number.isFinite(UI.windowScales[applet.id])) UI.windowScales[applet.id] = 1;
        el.style.setProperty('--aw-font-scale', String(UI.fontScale));
        el.style.setProperty('--aw-window-scale', String(UI.windowScales[applet.id]));
      }
    }
  }

  function getHudLayoutTargets(ctx) {
    const c = ctx || {};
    const UI = c.UI || {};
    const targets = {
      toolbar: { key: 'toolbar', prop: 'toolbar', label: '工具栏', isCorner: false, getEl: () => UI.toolbar || null },
      astro: { key: 'astro', prop: 'astroBar', label: '星穹 / 共鸣', isCorner: false, getEl: () => UI.astroBar || null },
      detail: { key: 'detail', prop: 'detailCard', label: '地区详情', isCorner: false, getEl: () => UI.detailCard || null },
      subreg: { key: 'subreg', prop: 'subRegPop', label: '子区', isCorner: true, getEl: () => UI.subRegPop || null },
      settings: { key: 'settings', prop: 'settingsPop', label: '调节', isCorner: true, getEl: () => UI.settingsPop || null }
    };

    for (const applet of getCustomApplets()) {
      if (!applet.hudDraggable && applet.isCornerPop === false) continue;
      if (Object.prototype.hasOwnProperty.call(targets, applet.id)) continue;
      const isCorner = applet.isCornerPop !== false;
      targets[applet.id] = {
        key: applet.id,
        prop: applet.propName || '',
        label: String(applet.label || applet.id),
        isCorner,
        getEl: () => resolveAppletElement(applet, c)
      };
    }
    return targets;
  }

  function resetBookPosition(ctx) {
    const c = ctx || {}, UI = c.UI || {};
    UI.codexBookPos = { xRatio: null, yRatio: 0.72, side: 'right', docked: false };
    const doc = resolveTavernHostDoc(c.host, UI.doc) || UI.hostDoc;
    applyBookPosition(doc?.getElementById?.(CODEX_SHORTCUT_APPLET_ID), UI, doc?.defaultView || c.host);
    try { c.savePrefs?.(); } catch (e) { /* ignore */ }
  }

  return {
    registerApplet,
    unregisterApplet,
    registerChatPortal,
    unregisterChatPortal,
    mountChatPortals,
    getCustomApplets,
    getApplet,
    getChatPortals,
    ensureCustomLayers,
    renderCustomApplets,
    closeOtherPanels,
    applyCardSizing,
    getHudLayoutTargets,
    syncHostCodexShortcuts,
    resetBookPosition,
    destroyShortcuts,
    disposeCustomExtensions
  };
}

module.exports = {
  createHudAppletRegistry,
  registerGlobalHudApplet,
  unregisterGlobalHudApplet,
  registerGlobalChatPortal,
  unregisterGlobalChatPortal
};
