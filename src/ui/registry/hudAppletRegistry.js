// Registry for map HUD corner applets, mutual-exclusion panel switching,
// unified window sizing, HUD layout targets, and chat #extensionsMenu portals.

const GLOBAL_HUD_APPLETS = new Map();
const GLOBAL_CHAT_PORTALS = new Map();

function registerGlobalHudApplet(spec) {
  if (!spec || !spec.id) return false;
  const id = String(spec.id).trim();
  if (!id) return false;
  GLOBAL_HUD_APPLETS.set(id, Object.assign({ id, isCornerPop: true, hudDraggable: true, order: 100 }, spec));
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
    return true;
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
