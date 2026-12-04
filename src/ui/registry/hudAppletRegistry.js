// Registry for map HUD corner applets, mutual-exclusion panel switching,
// unified window sizing, HUD layout targets, and chat #extensionsMenu portals.

const GLOBAL_HUD_APPLETS = new Map();
const GLOBAL_CHAT_PORTALS = new Map();
const CODEX_SHORTCUT_APPLET_ID = '__aw_builtin_codex_ball__';
const CODEX_SHORTCUT_PORTAL_ID = '__aw_builtin_codex_tavern__';
const CODEX_SHORTCUT_INPUT_ID = '__aw_builtin_codex_input__';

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
    if (!spec || !spec.id) return false;
    const id = String(spec.id).trim();
    if (!id) return false;
    localApplets.set(id, Object.assign({ id, isCornerPop: true, hudDraggable: true, order: 100 }, spec));
    hudAppletUnlockToast(spec);
    return true;
  }

  function openBuiltinCodex(c) {
    const UI = c.UI || {};
    UI.codexOpen = true;
    if (typeof c.renderCodexModal === 'function') c.renderCodexModal(true);
  }

  function syncBuiltinCodexShortcuts(ctx) {
    const c = ctx || {};
    const UI = c.UI || {};
    const doc = UI.doc;
    const ballOn = UI.modCodexFloatingBall === true;
    const portalOn = UI.modCodexTavernPortal === true;
    const inputOn = UI.modCodexInputButton === true;
    if (ballOn) {
      const spec = localApplets.get(CODEX_SHORTCUT_APPLET_ID) || {
        id: CODEX_SHORTCUT_APPLET_ID, label: '图鉴浮球', title: '打开阿斯塔利亚图鉴',
        isCornerPop: false, hudDraggable: false, order: -1000, showInToolbar: false,
        elementId: CODEX_SHORTCUT_APPLET_ID,
        ensureElement(actx, anchor, targetDoc) {
          let el = typeof targetDoc.getElementById === 'function' ? targetDoc.getElementById(CODEX_SHORTCUT_APPLET_ID) : null;
          if (!el) {
            el = targetDoc.createElement('button');
            el.type = 'button';
            el.id = CODEX_SHORTCUT_APPLET_ID;
            el.textContent = '图鉴';
            el.setAttribute('aria-label', '打开阿斯塔利亚图鉴');
            el.style.cssText = 'position:fixed;right:18px;bottom:92px;z-index:99985;border:1px solid var(--theme-card-border,#8b7355);border-radius:999px;padding:8px 13px;background:var(--theme-card-bg,#fff8e7);color:var(--theme-text,#4a3728);box-shadow:0 4px 18px rgba(0,0,0,.18);cursor:pointer';
            el.onclick = ev => { ev.stopPropagation(); openBuiltinCodex(actx); };
            (targetDoc.body || targetDoc.documentElement).appendChild(el);
          }
        },
        render(actx) {
          const targetDoc = actx.UI && actx.UI.doc;
          const el = targetDoc && typeof targetDoc.getElementById === 'function' ? targetDoc.getElementById(CODEX_SHORTCUT_APPLET_ID) : null;
          if (el) el.style.display = actx.UI.modCodexFloatingBall === true ? '' : 'none';
        }
      };
      localApplets.set(CODEX_SHORTCUT_APPLET_ID, spec);
    } else {
      localApplets.delete(CODEX_SHORTCUT_APPLET_ID);
      const el = doc && typeof doc.getElementById === 'function' ? doc.getElementById(CODEX_SHORTCUT_APPLET_ID) : null;
      if (el) el.remove();
    }
    if (portalOn && !localPortals.has(CODEX_SHORTCUT_PORTAL_ID)) {
      localPortals.set(CODEX_SHORTCUT_PORTAL_ID, {
        id: CODEX_SHORTCUT_PORTAL_ID, elementId: CODEX_SHORTCUT_PORTAL_ID,
        label: '阿斯塔利亚图鉴', order: -1000,
        html: '<span>阿斯塔利亚图鉴</span>',
        onClick: ev => { ev.stopPropagation(); openBuiltinCodex(c); }
      });
    } else if (!portalOn) {
      localPortals.delete(CODEX_SHORTCUT_PORTAL_ID);
      const el = doc && typeof doc.getElementById === 'function' ? doc.getElementById(CODEX_SHORTCUT_PORTAL_ID) : null;
      if (el) el.remove();
    }
    const inputHost = doc && typeof doc.getElementById === 'function' ? (doc.getElementById('send_form') || doc.getElementById('form_sheld')) : null;
    if (inputOn && inputHost) {
      let btn = typeof doc.getElementById === 'function' ? doc.getElementById(CODEX_SHORTCUT_INPUT_ID) : null;
      if (!btn) {
        btn = doc.createElement('button');
        btn.type = 'button'; btn.id = CODEX_SHORTCUT_INPUT_ID;
        btn.textContent = '图鉴';
        btn.title = '打开阿斯塔利亚图鉴';
        btn.style.cssText = 'flex:0 0 auto;align-self:flex-end;margin:0 4px 4px;cursor:pointer';
        btn.onclick = ev => { ev.stopPropagation(); openBuiltinCodex(c); };
      }
      if (btn.parentElement !== inputHost) inputHost.insertBefore(btn, inputHost.firstChild);
      btn.style.display = '';
    } else if (!inputOn) {
      const btn = doc && typeof doc.getElementById === 'function' ? doc.getElementById(CODEX_SHORTCUT_INPUT_ID) : null;
      if (btn) btn.remove();
    }
  }

  function unregisterApplet(id, doc) {
    const key = String(id || '').trim();
    if (!key) return false;
    const spec = localApplets.get(key) || GLOBAL_HUD_APPLETS.get(key) || null;
    const removedLocal = localApplets.delete(key);
    const removedGlobal = GLOBAL_HUD_APPLETS.delete(key);
    const docs = [doc, lastLayerDoc, typeof document !== 'undefined' ? document : null].filter(Boolean);
    for (const d of docs) {
      try {
        const elIds = [spec && spec.elementId, `__aw_applet_${key}__`].filter(Boolean);
        for (const eid of elIds) {
          const el = typeof d.getElementById === 'function' ? d.getElementById(eid) : null;
          if (el && typeof el.remove === 'function') el.remove();
        }
        if (typeof d.querySelectorAll === 'function') {
          d.querySelectorAll(`[data-aw-act="toggle-applet:${key}"]`).forEach(btn => {
            if (btn && typeof btn.remove === 'function') btn.remove();
          });
        }
      } catch (e) { /* ignore DOM cleanup errors */ }
    }
    return Boolean(removedLocal || removedGlobal);
  }

  function registerChatPortal(spec) {
    if (!spec || !spec.id) return false;
    const id = String(spec.id).trim();
    if (!id) return false;
    localPortals.set(id, Object.assign({ id, order: 100 }, spec));
    return true;
  }

  function unregisterChatPortal(id, doc) {
    const key = String(id || '').trim();
    if (!key) return false;
    const spec = localPortals.get(key) || GLOBAL_CHAT_PORTALS.get(key) || null;
    const removedLocal = localPortals.delete(key);
    const removedGlobal = GLOBAL_CHAT_PORTALS.delete(key);
    const docs = [doc, lastPortalDoc, lastLayerDoc, typeof document !== 'undefined' ? document : null].filter(Boolean);
    for (const d of docs) {
      try {
        if (typeof d.querySelectorAll === 'function') {
          d.querySelectorAll(`#extensionsMenu [data-aw-chat-portal="${key}"], [data-aw-chat-portal="${key}"]`).forEach(el => {
            if (el && typeof el.remove === 'function') el.remove();
          });
        }
        const elIds = [spec && spec.elementId, `__aw_portal_${key}__`].filter(Boolean);
        for (const eid of elIds) {
          const el = typeof d.getElementById === 'function' ? d.getElementById(eid) : null;
          if (el && typeof el.remove === 'function') el.remove();
        }
      } catch (e) { /* ignore DOM cleanup errors */ }
    }
    return Boolean(removedLocal || removedGlobal);
  }

  function mountChatPortals(doc) {
    if (!doc || typeof doc.getElementById !== 'function') return 0;
    lastPortalDoc = doc;
    const menu = doc.getElementById('extensionsMenu');
    if (!menu) return 0;
    let mounted = 0;
    for (const portal of getChatPortals()) {
      if (typeof portal.mount === 'function') {
        try {
          portal.mount(menu, doc);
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
    const c = ctx || {};
    syncBuiltinCodexShortcuts(c);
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
        ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
          el.addEventListener(t, ev => ev.stopPropagation(), false)
        );
        targetAnchor.appendChild(el);
        if (applet.propName) UI[applet.propName] = el;
      }
    }
  }

  function renderCustomApplets(ctx, force) {
    const c = ctx || {};
    syncBuiltinCodexShortcuts(c);
    if (c.UI && c.UI.doc) mountChatPortals(c.UI.doc);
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
    if (except !== 'modules') UI.modulesOpen = false;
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

    const dc = UI.detailCard;
    if (dc && dc.style) {
      if (typeof dc.style.setProperty === 'function') {
        dc.style.setProperty('--aw-card-w', UI.cardWidth + 'px');
        dc.style.setProperty('--aw-card-mh', UI.cardMaxHeightPct + '%');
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
      },
      modules: {
        w: `${Number.isFinite(UI.modulesWidth) ? UI.modulesWidth : 304}px`,
        h: `${Number.isFinite(UI.modulesMaxHeightPct) ? UI.modulesMaxHeightPct : 58}%`
      }
    };
    for (const [key, el] of [['subreg', UI.subRegPop], ['settings', UI.settingsPop], ['modules', UI.modulesPop]]) {
      if (el && el.style && typeof el.style.setProperty === 'function') {
        el.style.setProperty('--aw-font-scale', String(UI.fontScale));
        el.style.setProperty('--aw-window-width', cornerDims[key].w);
        el.style.setProperty('--aw-window-height', cornerDims[key].h);
        if (typeof el.style.removeProperty === 'function') el.style.removeProperty('--aw-window-scale');
        el.style.transform = '';
      }
    }

    if (!UI.windowScales) UI.windowScales = { subreg: 1, settings: 1, modules: 1 };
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
      settings: { key: 'settings', prop: 'settingsPop', label: '调节', isCorner: true, getEl: () => UI.settingsPop || null },
      modules: { key: 'modules', prop: 'modulesPop', label: '总控', isCorner: true, getEl: () => UI.modulesPop || null }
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
    getHudLayoutTargets
  };
}

module.exports = {
  createHudAppletRegistry,
  registerGlobalHudApplet,
  unregisterGlobalHudApplet,
  registerGlobalChatPortal,
  unregisterGlobalChatPortal,
  getGlobalHudApplets,
  getGlobalChatPortals
};
