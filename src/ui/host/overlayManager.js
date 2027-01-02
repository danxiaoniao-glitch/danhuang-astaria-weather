// Standalone HD image lightbox, codex illustration peek/zoom primitive & scoped modal confirm overlay primitives.

const { esc, Z_LAYER } = require('./domUtils');
const { findTavernChatInput, writeTavernChatInput, resolveTopLevelMountHost, mountOverlayPortal } = require('./docBridge');

let awOverlayActiveCodexCache = null;

function awOverlayWithCodexCache(cache, fn) {
  const previous = awOverlayActiveCodexCache;
  awOverlayActiveCodexCache = cache || null;
  try { return fn(); } finally { awOverlayActiveCodexCache = previous; }
}

function awOverlayCachedNextTurnCues(opts) {
  const cache = awOverlayActiveCodexCache;
  if (cache?.nextTurnCues) return cache.nextTurnCues;
  const rows = opts?.api?.injection?.getNextTurnCues?.() || [];
  if (cache) cache.nextTurnCues = rows;
  return rows;
}

function awOverlayCueIndex(opts) {
  const cache = awOverlayActiveCodexCache;
  if (cache?.cueIndex) return cache.cueIndex;
  const index = new Map();
  const rows = awOverlayCachedNextTurnCues(opts);
  rows.forEach(row => {
    if (!row || !row.domain || row.entryId == null) return;
    const key = `${row.domain}|${String(row.subkind || '')}|${String(row.entryId)}`;
    index.set(key, row);
  });
  if (cache) cache.cueIndex = index;
  return index;
}

const LIGHTBOX_SYNC_VARS = [
  '--aw-font-scale',
  '--aw-chat-font'
];

const LIGHTBOX_STYLE_VER = 'frameless-gallery-v4';

const ZOOM_ICON_SVG = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="10 2 14 2 14 6"></polyline><polyline points="6 14 2 14 2 10"></polyline><line x1="14" y1="2" x2="9.5" y2="6.5"></line><line x1="2" y1="14" x2="6.5" y2="9.5"></line></svg>';
const GALLERY_PREV_SVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="10.2 3.2 5.4 8 10.2 12.8"></polyline></svg>';
const GALLERY_NEXT_SVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5.8 3.2 10.6 8 5.8 12.8"></polyline></svg>';
const LIGHTBOX_GRID_SVG = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.2" y="2.2" width="4.6" height="4.6" rx="1"></rect><rect x="9.2" y="2.2" width="4.6" height="4.6" rx="1"></rect><rect x="2.2" y="9.2" width="4.6" height="4.6" rx="1"></rect><rect x="9.2" y="9.2" width="4.6" height="4.6" rx="1"></rect></svg>';

function preferCodexOwnerDoc(doc) {
  try {
    const local = doc && doc.getElementById ? doc.getElementById('__aw_codex_modal__') : null;
    if (local && local.ownerDocument) return local.ownerDocument;
    const topDoc = doc && doc.defaultView && doc.defaultView.top && doc.defaultView.top.document;
    const topModal = topDoc && topDoc.getElementById ? topDoc.getElementById('__aw_codex_modal__') : null;
    if (topModal && topModal.ownerDocument) return topModal.ownerDocument;
  } catch (e) { /* cross-origin */ }
  return doc || null;
}

function ensureLightboxStyles(doc) {
  if (!doc || typeof doc.createElement !== 'function') return;
  const existing = doc.getElementById ? doc.getElementById('__aw_lightbox_css__') : null;
  if (existing && existing.getAttribute && existing.getAttribute('data-aw-lb-style-ver') === LIGHTBOX_STYLE_VER) return;
  const st = existing || doc.createElement('style');
  st.id = '__aw_lightbox_css__';
  st.setAttribute?.('data-aw-lb-style-ver', LIGHTBOX_STYLE_VER);
  st.textContent = `
    #__aw_lightbox__, #__aw_lightbox__ * {
      text-shadow: none;
      box-sizing: border-box;
    }
    #__aw_lightbox__ {
      position: fixed; inset: 0; z-index: ${Z_LAYER.LIGHTBOX};
      display: none; flex-direction: column; align-items: stretch; justify-content: space-between;
      padding: max(12px, env(safe-area-inset-top, 12px)) max(18px, env(safe-area-inset-right, 18px)) max(14px, env(safe-area-inset-bottom, 14px)) max(18px, env(safe-area-inset-left, 18px));
      color-scheme: dark;
      color: #f5ede0;
      background: radial-gradient(circle at 50% 42%, rgba(20, 17, 14, 0.80), rgba(7, 8, 13, 0.90));
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "Noto Sans SC", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif));
      pointer-events: auto;
      overflow: hidden;
      overscroll-behavior: contain;
    }
    #__aw_lightbox__ .aw-lb-topbar {
      flex: 0 0 auto;
      display: flex; align-items: center; justify-content: flex-end; gap: 8px;
      min-height: 32px; z-index: 5;
      pointer-events: none;
    }
    #__aw_lightbox__ .aw-lb-ctrl-btn {
      pointer-events: auto;
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      height: 30px; padding: 0 12px; border-radius: 999px; cursor: pointer;
      font: 600 calc(12px * var(--aw-font-scale, 1))/1 "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif;
      border: 1px solid rgba(214, 180, 118, 0.44);
      background: rgba(20, 16, 13, 0.62);
      color: #f5ede0;
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      transition: border-color 0.16s ease, background-color 0.16s ease, transform 0.16s ease;
    }
    #__aw_lightbox__ .aw-lb-ctrl-btn:hover,
    #__aw_lightbox__ .aw-lb-ctrl-btn:focus-visible {
      border-color: rgba(235, 202, 140, 0.88);
      background: rgba(32, 25, 19, 0.84);
      outline: none;
    }
    #__aw_lightbox__ .aw-lb-scroll {
      flex: 1 1 auto; width: 100%; min-height: 0;
      overflow-y: auto; overflow-x: hidden;
      display: flex; flex-direction: column;
      padding: 8px 4px 12px;
      scrollbar-width: thin;
      scrollbar-color: rgba(196, 160, 98, 0.44) transparent;
    }
    #__aw_lightbox__ .aw-lb-single-wrap {
      margin: auto;
      display: flex; flex-direction: column; align-items: center; gap: 12px;
      max-width: 100%; min-width: 0;
    }
    #__aw_lightbox__ .aw-lb-hero {
      position: relative;
      display: flex; align-items: center; justify-content: center; gap: 16px;
      max-width: 100%;
    }
    #__aw_lightbox__ .aw-lb-stage {
      display: flex; align-items: center; justify-content: center;
      max-width: 100%; min-width: 80px; min-height: 60px;
    }
    #__aw_lightbox__ .aw-lb-img {
      max-width: min(88vw, 1080px);
      max-height: min(73vh, 73dvh);
      width: auto; height: auto;
      object-fit: contain;
      border-radius: 8px;
      display: block;
      user-select: none;
      box-shadow: 0 22px 60px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 244, 224, 0.10);
    }
    #__aw_lightbox__ .aw-lb-img--silhouette {
      filter: brightness(0) drop-shadow(0 2px 16px rgba(255, 244, 224, 0.24));
      box-shadow: none;
    }
    #__aw_lightbox__ .aw-lb-nav {
      flex: 0 0 auto;
      width: 38px; height: 38px; padding: 0; border-radius: 999px; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center;
      border: 1px solid rgba(214, 180, 118, 0.44);
      background: rgba(20, 16, 13, 0.64);
      color: #f6ebd6;
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      transition: border-color 0.16s ease, background-color 0.16s ease, transform 0.16s ease;
    }
    #__aw_lightbox__ .aw-lb-nav:hover,
    #__aw_lightbox__ .aw-lb-nav:focus-visible {
      border-color: rgba(235, 202, 140, 0.88);
      background: rgba(34, 27, 20, 0.86);
      outline: none;
    }
    #__aw_lightbox__ .aw-lb-grid {
      margin: auto;
      display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-start;
      gap: 22px 20px;
      width: min(94vw, 1200px); max-width: 100%;
    }
    #__aw_lightbox__ .aw-lb-grid--2 {
      width: min(92vw, 1100px);
      gap: 24px;
    }
    #__aw_lightbox__ .aw-lb-grid--2 > .aw-lb-cell {
      flex: 0 0 calc((100% - 24px) / 2);
      max-width: calc((100% - 24px) / 2);
    }
    #__aw_lightbox__ .aw-lb-grid--2 .aw-lb-cell-media {
      height: min(62vh, 500px);
    }
    #__aw_lightbox__ .aw-lb-grid--3 > .aw-lb-cell,
    #__aw_lightbox__ .aw-lb-grid--multi > .aw-lb-cell {
      flex: 0 0 calc((100% - 40px) / 3);
      max-width: calc((100% - 40px) / 3);
    }
    #__aw_lightbox__ .aw-lb-grid--3 .aw-lb-cell-media {
      height: min(54vh, 420px);
    }
    #__aw_lightbox__ .aw-lb-grid--multi .aw-lb-cell-media {
      height: clamp(188px, 31vh, 276px);
    }
    #__aw_lightbox__ .aw-lb-cell {
      margin: 0; min-width: 0;
      display: flex; flex-direction: column; align-items: center; gap: 9px;
    }
    #__aw_lightbox__ .aw-lb-cell-media {
      width: 100%;
      display: flex; align-items: center; justify-content: center;
      cursor: zoom-in; position: relative; outline: none;
    }
    #__aw_lightbox__ .aw-lb-cell-img {
      max-width: 100%; max-height: 100%;
      width: auto; height: auto;
      object-fit: contain;
      border-radius: 7px;
      display: block;
      user-select: none;
      box-shadow: 0 16px 44px rgba(0, 0, 0, 0.58), 0 0 0 1px rgba(255, 244, 224, 0.10);
      transition: transform 0.2s cubic-bezier(.22, 1, .36, 1), box-shadow 0.2s ease;
    }
    #__aw_lightbox__ .aw-lb-cell--current .aw-lb-cell-img {
      box-shadow: 0 16px 44px rgba(0, 0, 0, 0.58), 0 0 0 1.5px rgba(218, 180, 112, 0.62);
    }
    #__aw_lightbox__ .aw-lb-cell-media:hover .aw-lb-cell-img,
    #__aw_lightbox__ .aw-lb-cell-media:focus-visible .aw-lb-cell-img {
      transform: translateY(-2px) scale(1.015);
      box-shadow: 0 22px 52px rgba(0, 0, 0, 0.68), 0 0 0 1.5px rgba(235, 202, 140, 0.82);
    }
    #__aw_lightbox__ .aw-lb-item-meta {
      max-width: 100%; text-align: center;
      display: flex; flex-direction: column; gap: 3px;
      padding: 0 4px;
    }
    #__aw_lightbox__ .aw-lb-hero-meta {
      max-width: min(86vw, 680px); text-align: center;
      display: flex; flex-direction: column; gap: 4px;
      padding: 0 8px;
    }
    #__aw_lightbox__ .aw-lb-item-title {
      font: 600 calc(13px * var(--aw-font-scale, 1))/1.4 "Noto Serif SC", "Microsoft YaHei", serif;
      color: #f7eedc; letter-spacing: 0.02em;
      overflow-wrap: anywhere;
    }
    #__aw_lightbox__ .aw-lb-item-title--hero {
      font-size: calc(14px * var(--aw-font-scale, 1));
    }
    #__aw_lightbox__ .aw-lb-item-desc {
      font: 400 calc(11.5px * var(--aw-font-scale, 1))/1.52 "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif;
      color: rgba(238, 228, 210, 0.82);
      overflow-wrap: anywhere;
    }
    #__aw_lightbox__ .aw-lb-item-desc--hero {
      font-size: calc(12.5px * var(--aw-font-scale, 1));
    }
    #__aw_lightbox__ .aw-lb-err {
      padding: 18px 20px; border-radius: 8px;
      font-size: calc(12px * var(--aw-font-scale, 1)); text-align: center;
      color: rgba(245, 239, 228, 0.76);
      background: rgba(20, 16, 13, 0.56);
      border: 1px dashed rgba(214, 178, 114, 0.38);
    }
    #__aw_lightbox__ .aw-lb-footer {
      flex: 0 0 auto;
      text-align: center;
      padding: 4px 10px 0;
      z-index: 4;
      pointer-events: none;
    }
    #__aw_lightbox__ .aw-lb-meta-line {
      display: inline-block;
      max-width: min(94vw, 880px);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      text-wrap: balance;
      font: 500 calc(12px * var(--aw-font-scale, 1))/1.45 "Noto Serif SC", "Noto Sans SC", "Microsoft YaHei", serif;
      color: rgba(244, 235, 220, 0.88);
      letter-spacing: 0.03em;
    }
    #__aw_lightbox__ .aw-lb-sub {
      color: rgba(226, 213, 191, 0.72);
      font-weight: 400;
    }
    #__aw_lightbox__ .aw-lb-idx {
      color: rgba(222, 188, 128, 0.88);
      font-variant-numeric: tabular-nums;
      font-weight: 500;
    }
    #__aw_lightbox__ .aw-lb-pack-grid {
      margin: auto;
      display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-start;
      gap: 28px 28px;
      width: min(92vw, 960px); max-width: 100%;
      padding: 8px 4px;
    }
    #__aw_lightbox__ .aw-lb-pack-card {
      appearance: none; -webkit-appearance: none;
      flex: 0 0 228px; width: 228px; max-width: calc((100% - 28px) / 2);
      min-width: 164px;
      margin: 0; padding: 8px 6px;
      border: none;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      color: #f7eedc; font: inherit;
      cursor: default; text-align: center;
      display: flex; flex-direction: column; align-items: center; gap: 10px;
      outline: none;
    }
    #__aw_lightbox__ .aw-lb-pack-card:hover,
    #__aw_lightbox__ .aw-lb-pack-card:focus-visible,
    #__aw_lightbox__ .aw-lb-pack-card.is-active {
      background: transparent;
      border: none;
      box-shadow: none;
      outline: none;
    }
    #__aw_lightbox__ .aw-lb-pack-badge-wrap,
    #__aw_lightbox__ .aw-lb-pack-title-row,
    #__aw_lightbox__ .aw-lb-pack-desc {
      cursor: pointer;
    }
    #__aw_lightbox__ .aw-lb-pack-badge-wrap {
      position: relative;
      width: 104px; height: 104px; flex: 0 0 104px;
      display: flex; align-items: center; justify-content: center;
    }
    #__aw_lightbox__ .aw-lb-pack-badge {
      width: 104px; height: 104px;
      border-radius: 23px;
      object-fit: cover; display: block; user-select: none;
      box-shadow: 0 14px 34px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(255, 244, 224, 0.14);
      transition: transform 0.2s cubic-bezier(.22, 1, .36, 1), box-shadow 0.2s ease;
    }
    #__aw_lightbox__ .aw-lb-pack-card:focus-visible .aw-lb-pack-badge,
    #__aw_lightbox__ .aw-lb-pack-badge-wrap:hover .aw-lb-pack-badge,
    #__aw_lightbox__ .aw-lb-pack-card:has(.aw-lb-pack-title-row:hover, .aw-lb-pack-desc:hover) .aw-lb-pack-badge {
      transform: translateY(-3px) scale(1.03);
      box-shadow: 0 20px 44px rgba(0, 0, 0, 0.70), 0 0 0 1.5px rgba(235, 202, 140, 0.72);
    }
    #__aw_lightbox__ .aw-lb-pack-card.is-active .aw-lb-pack-badge {
      box-shadow: 0 16px 38px rgba(0, 0, 0, 0.68), 0 0 0 2px rgba(232, 195, 126, 0.88);
    }
    #__aw_lightbox__ .aw-lb-pack-card.is-active:focus-visible .aw-lb-pack-badge,
    #__aw_lightbox__ .aw-lb-pack-card.is-active .aw-lb-pack-badge-wrap:hover .aw-lb-pack-badge,
    #__aw_lightbox__ .aw-lb-pack-card.is-active:has(.aw-lb-pack-title-row:hover, .aw-lb-pack-desc:hover) .aw-lb-pack-badge {
      transform: translateY(-3px) scale(1.03);
      box-shadow: 0 22px 46px rgba(0, 0, 0, 0.74), 0 0 0 2px rgba(238, 205, 140, 0.96);
    }
    #__aw_lightbox__ .aw-lb-pack-dot {
      position: absolute; top: -2px; right: -2px;
      width: 10px; height: 10px; border-radius: 50%;
      background: #e5b968;
      box-shadow: 0 0 0 2px rgba(15, 13, 12, 0.92), 0 0 10px rgba(229, 185, 104, 0.65);
      transition: transform 0.2s cubic-bezier(.22, 1, .36, 1);
    }
    #__aw_lightbox__ .aw-lb-pack-card:focus-visible .aw-lb-pack-dot,
    #__aw_lightbox__ .aw-lb-pack-badge-wrap:hover .aw-lb-pack-dot,
    #__aw_lightbox__ .aw-lb-pack-card:has(.aw-lb-pack-title-row:hover, .aw-lb-pack-desc:hover) .aw-lb-pack-dot {
      transform: translate(1px, -4px);
    }
    #__aw_lightbox__ .aw-lb-pack-title-row {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      flex-wrap: wrap; max-width: 100%;
    }
    #__aw_lightbox__ .aw-lb-pack-pill {
      display: inline-flex; align-items: center; justify-content: center;
      height: 18px; padding: 0 7px; border-radius: 999px;
      font: 600 calc(10.5px * var(--aw-font-scale, 1))/1.2 "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif;
      color: #f8ecd4;
      background: rgba(198, 156, 84, 0.24);
      border: 1px solid rgba(226, 188, 120, 0.52);
    }
    #__aw_lightbox__ .aw-lb-pack-desc {
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
      overflow: hidden;
      text-wrap: balance;
      font: 400 calc(11.5px * var(--aw-font-scale, 1))/1.5 "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif;
      color: rgba(236, 225, 206, 0.78);
      max-width: 100%;
    }
    @media (max-width: 640px) {
      #__aw_lightbox__ {
        padding: max(10px, env(safe-area-inset-top, 10px)) 10px max(12px, env(safe-area-inset-bottom, 12px)) 10px;
      }
      #__aw_lightbox__ .aw-lb-scroll {
        padding: 6px 0 8px;
      }
      #__aw_lightbox__ .aw-lb-grid,
      #__aw_lightbox__ .aw-lb-grid--2,
      #__aw_lightbox__ .aw-lb-grid--3,
      #__aw_lightbox__ .aw-lb-grid--multi {
        width: 100%;
        gap: 14px 10px;
      }
      #__aw_lightbox__ .aw-lb-grid--2 > .aw-lb-cell,
      #__aw_lightbox__ .aw-lb-grid--3 > .aw-lb-cell,
      #__aw_lightbox__ .aw-lb-grid--multi > .aw-lb-cell {
        flex: 0 0 calc((100% - 10px) / 2);
        max-width: calc((100% - 10px) / 2);
      }
      #__aw_lightbox__ .aw-lb-grid--2 .aw-lb-cell-media,
      #__aw_lightbox__ .aw-lb-grid--3 .aw-lb-cell-media,
      #__aw_lightbox__ .aw-lb-grid--multi .aw-lb-cell-media {
        height: clamp(146px, 24vh, 210px);
      }
      #__aw_lightbox__ .aw-lb-hero {
        width: 100%; gap: 0;
      }
      #__aw_lightbox__ .aw-lb-img {
        max-width: calc(100vw - 20px);
        max-height: min(68vh, 68dvh);
      }
      #__aw_lightbox__ .aw-lb-nav {
        position: absolute; top: 50%; transform: translateY(-50%);
        width: 34px; height: 34px; z-index: 4;
      }
      #__aw_lightbox__ .aw-lb-nav--prev { left: 4px; }
      #__aw_lightbox__ .aw-lb-nav--next { right: 4px; }
      #__aw_lightbox__ .aw-lb-item-title { font-size: calc(12px * var(--aw-font-scale, 1)); }
      #__aw_lightbox__ .aw-lb-item-desc { font-size: calc(11px * var(--aw-font-scale, 1)); }
      #__aw_lightbox__ .aw-lb-meta-line {
        font-size: calc(11.5px * var(--aw-font-scale, 1));
        white-space: normal;
        text-wrap: balance;
        overflow-wrap: anywhere;
      }
      #__aw_lightbox__ .aw-lb-pack-grid {
        width: 100%; gap: 16px 12px; padding: 4px 2px;
      }
      #__aw_lightbox__ .aw-lb-pack-card {
        flex: 0 0 calc((100% - 12px) / 2);
        width: calc((100% - 12px) / 2);
        max-width: calc((100% - 12px) / 2);
        min-width: 0;
        padding: 8px 6px;
        border-radius: 0;
        gap: 8px;
      }
      #__aw_lightbox__ .aw-lb-pack-badge-wrap,
      #__aw_lightbox__ .aw-lb-pack-badge {
        width: 80px; height: 80px; flex-basis: 80px;
        border-radius: 18px;
      }
    }
    @media (max-width: 340px) {
      #__aw_lightbox__ .aw-lb-grid--2 > .aw-lb-cell,
      #__aw_lightbox__ .aw-lb-grid--3 > .aw-lb-cell,
      #__aw_lightbox__ .aw-lb-grid--multi > .aw-lb-cell,
      #__aw_lightbox__ .aw-lb-pack-card {
        flex: 0 0 100%;
        width: 100%;
        max-width: 100%;
      }
    }
  `;
  if (!existing) {
    const styleHost = doc.head || doc.documentElement || doc.body;
    if (styleHost && typeof styleHost.appendChild === 'function') {
      styleHost.appendChild(st);
    }
  }
}

function resolveLightboxMountHost(doc) {
  return resolveTopLevelMountHost(doc);
}

function syncLightboxThemeVars(doc, lb, sourceEl) {
  if (!doc || !lb || !lb.style || typeof lb.style.setProperty !== 'function') return;
  const donor = sourceEl
    || (doc.getElementById && (doc.getElementById('__aw_codex_modal__') || doc.getElementById('__aw_mini_codex__')))
    || doc.documentElement
    || null;
  if (!donor || !donor.style || typeof donor.style.getPropertyValue !== 'function') return;
  LIGHTBOX_SYNC_VARS.forEach(name => {
    const val = donor.style.getPropertyValue(name);
    if (val) lb.style.setProperty(name, val);
  });
}

function closeAwImageLightbox(doc) {
  const targetDoc = preferCodexOwnerDoc(doc) || doc;
  const lb = (targetDoc && targetDoc.getElementById ? targetDoc.getElementById('__aw_lightbox__') : null)
    || (doc && doc.getElementById ? doc.getElementById('__aw_lightbox__') : null);
  if (!lb) return;
  if (typeof lb._awCleanupKeydown === 'function') {
    lb._awCleanupKeydown();
    lb._awCleanupKeydown = null;
  }
  const onClose = typeof lb._awOnClose === 'function' ? lb._awOnClose : null;
  lb._awOnClose = null;
  lb.style.display = 'none';
  lb.innerHTML = '';
  if (typeof lb.removeAttribute === 'function') {
    lb.removeAttribute('data-aw-creature-lightbox');
    lb.removeAttribute('data-aw-codex-lightbox');
    lb.removeAttribute('data-aw-lightbox-silhouette');
    lb.removeAttribute('data-aw-pack-lightbox');
    lb.removeAttribute('data-aw-lb-mode');
    lb.removeAttribute('aria-label');
  }
  if (onClose) onClose();
}

function destroyAwImageLightboxes(doc) {
  if (!doc || typeof doc.getElementById !== 'function') return;
  for (const id of ['__aw_lightbox__', '__aw_img_lightbox__']) {
    const lb = doc.getElementById(id);
    if (!lb) continue;
    try { lb._awCleanupKeydown?.(); } catch (e) { /* best-effort keydown cleanup */ }
    lb._awCleanupKeydown = null;
    lb._awOnClose = null;
    try { lb.remove?.(); } catch (e) { /* ignore */ }
  }
}

function mountAwFramelessLightbox(doc, spec) {
  doc = preferCodexOwnerDoc(doc);
  if (!doc) return null;
  const s = spec || {};
  ensureLightboxStyles(doc);
  const mountHost = resolveLightboxMountHost(doc);
  if (!mountHost) return null;

  let lb = doc.getElementById ? doc.getElementById('__aw_lightbox__') : null;
  if (!lb) {
    lb = doc.createElement('div');
    lb.id = '__aw_lightbox__';
    lb.setAttribute?.('role', 'dialog');
    lb.setAttribute?.('aria-modal', 'true');
    ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick'].forEach(evt => {
      if (typeof lb.addEventListener === 'function') {
        lb.addEventListener(evt, ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
        });
      }
    });
    mountHost.appendChild(lb);
  } else if (lb.parentElement !== mountHost && typeof mountHost.appendChild === 'function') {
    mountHost.appendChild(lb);
  }

  if (typeof lb._awCleanupKeydown === 'function') {
    lb._awCleanupKeydown();
    lb._awCleanupKeydown = null;
  }
  const prevOnClose = typeof lb._awOnClose === 'function' ? lb._awOnClose : null;
  lb._awOnClose = null;
  if (prevOnClose && prevOnClose !== s.onClose) {
    try { prevOnClose(); } catch (e) { /* ignore */ }
  }

  syncLightboxThemeVars(doc, lb, s.themeSourceEl);
  ['data-aw-creature-lightbox', 'data-aw-codex-lightbox', 'data-aw-lightbox-silhouette', 'data-aw-pack-lightbox', 'data-aw-lb-mode', 'aria-label'].forEach(attr => {
    lb.removeAttribute?.(attr);
  });
  if (s.attrs && typeof s.attrs === 'object') {
    for (const [k, v] of Object.entries(s.attrs)) {
      if (v != null && v !== false) lb.setAttribute?.(k, String(v));
    }
  }
  lb._awOnClose = typeof s.onClose === 'function' ? s.onClose : null;

  const close = () => closeAwImageLightbox(doc);
  if (typeof s.render === 'function') {
    s.render(lb, close, doc);
  } else {
    const hideCloseBtn = Boolean(s.hideCloseBtn);
    const closeAria = s.closeAriaLabel || '关闭';
    const topBarHtml = hideCloseBtn
      ? (s.topExtraHtml ? `<div class="aw-lb-topbar">${s.topExtraHtml}</div>` : '')
      : `<div class="aw-lb-topbar">
      ${s.topExtraHtml || ''}
      <button type="button" class="aw-lb-ctrl-btn aw-lb-close" data-aw-lb-close="1" aria-label="${esc(closeAria)}">关闭 ×</button>
    </div>`;
    lb.innerHTML = `${topBarHtml}<div class="aw-lb-scroll" data-aw-lb-scroll="1">${s.bodyHtml || ''}</div>${s.footerHtml || ''}`;
    const closeBtn = !hideCloseBtn && typeof lb.querySelector === 'function' ? lb.querySelector('[data-aw-lb-close="1"]') : null;
    if (closeBtn) {
      closeBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        close();
      };
    }
    if (typeof s.afterRender === 'function') {
      s.afterRender(lb, close, doc);
    }
  }
  lb.style.display = 'flex';

  const onKeyDown = ev => {
    if (!ev || lb.style.display === 'none') return;
    if (ev.key === 'Escape') {
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopPropagation) ev.stopPropagation();
      if (typeof s.onEscape === 'function' && s.onEscape(close) === true) return;
      close();
      return;
    }
    if (typeof s.onKeyDown === 'function') {
      s.onKeyDown(ev, close);
    }
  };
  const win = doc.defaultView || null;
  if (typeof doc.addEventListener === 'function') {
    doc.addEventListener('keydown', onKeyDown, true);
  }
  if (win && win !== doc && typeof win.addEventListener === 'function') {
    win.addEventListener('keydown', onKeyDown, true);
  }
  lb._awCleanupKeydown = () => {
    if (typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('keydown', onKeyDown, true);
    }
    if (win && win !== doc && typeof win.removeEventListener === 'function') {
      win.removeEventListener('keydown', onKeyDown, true);
    }
  };

  const protectedSel = s.protectedSelector
    || '.aw-lb-img, .aw-lb-cell-media, .aw-lb-item-meta, .aw-lb-hero-meta, .aw-lb-err, .aw-lb-ctrl-btn, .aw-lb-nav, .aw-lb-pack-badge-wrap, .aw-lb-pack-title-row, .aw-lb-pack-desc';
  lb.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const tgt = ev && ev.target;
    if (!tgt) { close(); return; }
    if (tgt.getAttribute && tgt.getAttribute('data-aw-lb-close')) { close(); return; }
    const hitProtected = typeof tgt.closest === 'function'
      ? Boolean(tgt.closest(protectedSel))
      : false;
    if (hitProtected) return;
    if (typeof s.onBackdropClick === 'function' && s.onBackdropClick(close) === true) return;
    close();
  };

  return lb;
}

function awOverlayNormalizeImages(rawImages, fallbackUrl) {
  const list = Array.isArray(rawImages) && rawImages.length
    ? rawImages
    : (fallbackUrl ? [{ title: '', description: '', url: fallbackUrl }] : []);
  const out = [];
  for (const item of list) {
    const entry = typeof item === 'string'
      ? { title: '', description: '', url: cleanIllustrationUrl(item) }
      : {
        title: String(item?.title || '').trim(),
        description: String(item?.description || '').trim(),
        url: cleanIllustrationUrl(item?.url)
      };
    if (entry.url) out.push(entry);
  }
  return out;
}

function openAwImageLightbox(doc, src, title, subtitle, opts) {
  const cleanSrc = cleanIllustrationUrl(src) || String(src || '').trim();
  if (!doc || !cleanSrc) return null;
  const o = opts || {};
  const isSilhouette = Boolean(o.silhouette);
  const items = isSilhouette
    ? [{ url: cleanSrc, title: '', description: '' }]
    : awOverlayNormalizeImages(o.images, cleanSrc);
  if (!items.length) return null;

  const isMulti = !isSilhouette && items.length >= 2;
  let activeIndex = Number.isInteger(o.initialIndex) && o.initialIndex >= 0 && o.initialIndex < items.length
    ? o.initialIndex
    : Math.max(0, items.findIndex(it => it.url === cleanSrc));
  let mode = isMulti && o.initialMode !== 'detail' ? 'grid' : (isMulti ? 'detail' : 'single');
  const safeAlt = title != null && String(title).trim() ? String(title).trim() : '图鉴配图';
  let rerender = null;

  return mountAwFramelessLightbox(doc, {
    themeSourceEl: o.themeSourceEl,
    onClose: o.onClose,
    attrs: {
      'data-aw-codex-lightbox': '1',
      ...(isSilhouette ? { 'data-aw-lightbox-silhouette': '1' } : {})
    },
    protectedSelector: '.aw-lb-img, .aw-lb-cell-media, .aw-lb-item-meta, .aw-lb-hero-meta, .aw-lb-err, .aw-lb-ctrl-btn, .aw-lb-nav',
    onEscape: () => {
      if (mode === 'detail' && isMulti && rerender) {
        mode = 'grid';
        rerender();
        return true;
      }
      return false;
    },
    onBackdropClick: () => {
      if (mode === 'detail' && isMulti && rerender) {
        mode = 'grid';
        rerender();
        return true;
      }
      return false;
    },
    onKeyDown: ev => {
      if (isMulti && mode === 'detail' && rerender && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        const delta = ev.key === 'ArrowLeft' ? -1 : 1;
        activeIndex = (activeIndex + delta + items.length) % items.length;
        rerender();
      }
    },
    render: (lb, close) => {
      const renderView = () => {
        lb.setAttribute?.('data-aw-lb-mode', isSilhouette ? 'silhouette' : mode);
        const backBtnHtml = (isMulti && mode === 'detail')
          ? `<button type="button" class="aw-lb-ctrl-btn" data-aw-lb-back="1" aria-label="返回全部配图网格">${LIGHTBOX_GRID_SVG}<span>全部配图 (${items.length})</span></button>`
          : '';
        const topBarHtml = `<div class="aw-lb-topbar">
          ${backBtnHtml}
          <button type="button" class="aw-lb-ctrl-btn aw-lb-close" data-aw-lb-close="1" aria-label="关闭大图">关闭 ×</button>
        </div>`;

        let stageBodyHtml = '';
        if (mode === 'grid' && isMulti) {
          const gridMod = items.length === 2 ? 'aw-lb-grid--2' : (items.length === 3 ? 'aw-lb-grid--3' : 'aw-lb-grid--multi');
          const cellsHtml = items.map((item, idx) => {
            const hasMeta = Boolean(item.title || item.description);
            const metaHtml = hasMeta
              ? `<figcaption class="aw-lb-item-meta" data-aw-lb-item-meta="${idx}">${item.title ? `<div class="aw-lb-item-title">${esc(item.title)}</div>` : ''}${item.description ? `<div class="aw-lb-item-desc">${esc(item.description)}</div>` : ''}</figcaption>`
              : '';
            const pickLabel = item.title ? `放大细看：${item.title}` : `放大细看第 ${idx + 1} 张配图`;
            return `<figure class="aw-lb-cell${idx === activeIndex ? ' aw-lb-cell--current' : ''}" data-aw-lb-cell="${idx}">
              <div class="aw-lb-cell-media" data-aw-lb-pick="${idx}" role="button" tabindex="0" aria-label="${esc(pickLabel)}">
                <img class="aw-lb-cell-img" src="${esc(item.url)}" alt="${esc(item.title || safeAlt)}" loading="eager">
                <div class="aw-lb-err" data-aw-lb-err="${idx}" style="display:none">配图暂时无法加载</div>
              </div>
              ${metaHtml}
            </figure>`;
          }).join('');
          stageBodyHtml = `<div class="aw-lb-grid ${gridMod}" data-aw-lb-grid="1">${cellsHtml}</div>`;
        } else {
          const cur = items[activeIndex] || items[0];
          const hasMeta = !isSilhouette && Boolean(cur.title || cur.description);
          const metaHtml = hasMeta
            ? `<div class="aw-lb-hero-meta" data-aw-lb-hero-meta="1">${cur.title ? `<div class="aw-lb-item-title aw-lb-item-title--hero">${esc(cur.title)}</div>` : ''}${cur.description ? `<div class="aw-lb-item-desc aw-lb-item-desc--hero">${esc(cur.description)}</div>` : ''}</div>`
            : '';
          const prevBtnHtml = isMulti
            ? `<button type="button" class="aw-lb-nav aw-lb-nav--prev" data-aw-lb-prev="1" aria-label="上一张配图">${GALLERY_PREV_SVG}</button>`
            : '';
          const nextBtnHtml = isMulti
            ? `<button type="button" class="aw-lb-nav aw-lb-nav--next" data-aw-lb-next="1" aria-label="下一张配图">${GALLERY_NEXT_SVG}</button>`
            : '';
          const imgCls = `aw-lb-img${isSilhouette ? ' aw-lb-img--silhouette' : ''}`;
          const imgAlt = isSilhouette ? '' : (cur.title || safeAlt);
          const silAttrs = isSilhouette ? ' aria-hidden="true"' : '';
          const errMsg = isSilhouette ? '未收录剪影暂时无法加载' : '配图暂时无法加载，请检查图片地址或网络连接';
          stageBodyHtml = `<div class="aw-lb-single-wrap" data-aw-lb-single="1">
            <div class="aw-lb-hero">
              ${prevBtnHtml}
              <div class="aw-lb-stage">
                <img class="${imgCls}" src="${esc(cur.url)}" alt="${esc(imgAlt)}"${silAttrs}>
                <div class="aw-lb-err" data-aw-lb-err="single" style="display:none">${errMsg}</div>
              </div>
              ${nextBtnHtml}
            </div>
            ${metaHtml}
          </div>`;
        }

        const idxTail = !isSilhouette && isMulti
          ? (mode === 'detail'
            ? ` · <span class="aw-lb-idx" data-aw-lb-counter="1">${activeIndex + 1} / ${items.length}</span>`
            : ` · <span class="aw-lb-idx" data-aw-lb-counter="1">共 ${items.length} 幅 · 点击单图放大</span>`)
          : '';
        const hasFooter = Boolean((title && String(title).trim()) || (subtitle && String(subtitle).trim()) || idxTail);
        const footerHtml = hasFooter
          ? `<div class="aw-lb-footer"><span class="aw-lb-meta-line"><span class="aw-lb-title">${esc(title || '')}</span>${subtitle ? ` · <span class="aw-lb-sub">${esc(subtitle)}</span>` : ''}${idxTail}</span></div>`
          : '';

        lb.innerHTML = `${topBarHtml}<div class="aw-lb-scroll" data-aw-lb-scroll="1">${stageBodyHtml}</div>${footerHtml}`;

        const q = sel => (typeof lb.querySelector === 'function' ? lb.querySelector(sel) : null);
        const qa = sel => (typeof lb.querySelectorAll === 'function' ? Array.from(lb.querySelectorAll(sel)) : []);

        const closeBtn = q('[data-aw-lb-close="1"]');
        if (closeBtn) {
          closeBtn.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            close();
          };
        }
        const backBtn = q('[data-aw-lb-back="1"]');
        if (backBtn) {
          backBtn.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            mode = 'grid';
            renderView();
          };
        }
        const prevBtn = q('[data-aw-lb-prev="1"]');
        if (prevBtn) {
          prevBtn.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            activeIndex = (activeIndex - 1 + items.length) % items.length;
            renderView();
          };
        }
        const nextBtn = q('[data-aw-lb-next="1"]');
        if (nextBtn) {
          nextBtn.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            activeIndex = (activeIndex + 1) % items.length;
            renderView();
          };
        }

        const singleImg = q('.aw-lb-img');
        const singleErr = q('[data-aw-lb-err="single"]');
        if (singleImg) {
          singleImg.onerror = () => {
            if (singleImg.style) singleImg.style.display = 'none';
            if (isSilhouette) {
              if (typeof singleImg.removeAttribute === 'function') singleImg.removeAttribute('src');
              else singleImg.src = '';
            }
            if (singleErr && singleErr.style) singleErr.style.display = 'block';
          };
        }

        qa('[data-aw-lb-pick]').forEach(pickEl => {
          const idx = Number(pickEl.getAttribute?.('data-aw-lb-pick'));
          if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) return;
          const cellImg = pickEl.querySelector?.('.aw-lb-cell-img');
          const cellErr = pickEl.querySelector?.(`[data-aw-lb-err="${idx}"]`);
          if (cellImg) {
            cellImg.onerror = () => {
              if (cellImg.style) cellImg.style.display = 'none';
              if (cellErr && cellErr.style) cellErr.style.display = 'block';
            };
          }
          const enterDetail = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            activeIndex = idx;
            mode = 'detail';
            renderView();
          };
          pickEl.onclick = enterDetail;
          pickEl.onkeydown = ev => {
            if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
              if (ev.preventDefault) ev.preventDefault();
              enterDetail(ev);
            }
          };
        });
      };
      rerender = renderView;
      renderView();
    }
  });
}

function cleanIllustrationUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
  if (!s) return '';
  if (/^(?:https?:\/\/|data:image\/|blob:|\/)/i.test(s)) return s;
  return '';
}

function extractIllustrationHostLabel(rawUrl) {
  try {
    const h = new URL(String(rawUrl || '')).hostname;
    return h ? String(h).replace(/^www\./i, '') : '';
  } catch (e) {
    return '';
  }
}

// Optional image title & short description below the frame. Zero placeholder when bare URLs have neither.
function awOverlayCaptionHtml(images) {
  if (!images?.length || !images.some(it => it.title || it.description)) return '';
  const first = images[0];
  const hiddenAttr = !(first.title || first.description) ? ' style="display:none"' : '';
  return `<div class="aw-img-meta" data-aw-img-meta="1"${hiddenAttr}>
    <div class="aw-img-caption" data-aw-img-caption="1" aria-live="polite">${esc(first.title || '')}</div>
    <div class="aw-img-desc" data-aw-img-desc="1">${esc(first.description || '')}</div>
  </div>`;
}

function renderCodexIllustrationHtml(spec) {
  const s = spec || {};
  const validImages = awOverlayNormalizeImages(s.images, s.imageUrl);
  const url = validImages[0]?.url || cleanIllustrationUrl(s.imageUrl);
  if (!url) return '';

  const concealed = Boolean(s.concealed);
  const isPeekedImage = Boolean(concealed && s.isPeekedImage);
  const showColor = !concealed || isPeekedImage;
  const contain = Boolean(s.containMode);
  const wrapExtraCls = `${contain ? ' aw-codex-img-wrap--creature' : ''}${s.wrapClass ? ` ${s.wrapClass}` : ''}`;
  const imgExtraCls = `${contain ? ' aw-codex-img--contain' : ''}${s.imgClass ? ` ${s.imgClass}` : ''}`;
  const wrapAttrs = s.wrapAttrs ? ` ${s.wrapAttrs}` : '';
  const imgAttrs = s.imgAttrs ? ` ${s.imgAttrs}` : '';
  const boxAttrs = s.boxAttrs ? ` ${s.boxAttrs}` : '';

  if (!showColor) {
    return `<div class="aw-codex-img-box aw-codex-img-box--silhouette" data-aw-img-box="silhouette" role="button" tabindex="0" aria-label="临时翻看原图" title="点击临时翻看，切走自动盖回"${boxAttrs}>
      <div class="aw-codex-img-wrap${wrapExtraCls} aw-codex-img-wrap--silhouette aw-codex-img-wrap--peekable" data-aw-silhouette-peek="1"${wrapAttrs}>
        <img class="aw-codex-img${imgExtraCls} aw-codex-img--silhouette" src="${esc(url)}" alt="" aria-hidden="true" loading="lazy"${imgAttrs}>
        <button type="button" class="aw-codex-zoom-btn aw-codex-zoom-btn--silhouette" data-aw-silhouette-zoom-btn="1" aria-label="放大查看剪影">${ZOOM_ICON_SVG}</button>
        <div class="aw-codex-img-err aw-codex-img-err--silhouette" data-aw-img-err="1" data-aw-img-err-msg="未收录剪影加载失败（宿主网络或图床受限）" style="display:none">
          <span class="aw-codex-img-err-msg">未收录剪影加载失败（宿主网络或图床受限）</span>
          <button type="button" class="aw-codex-img-retry-btn" data-aw-img-retry="1">重试</button>
        </div>
      </div>
    </div>`;
  }

  const isMulti = validImages.length >= 2;
  const altText = (!concealed || s.nameRevealed) ? String(s.title || '') : String(s.maskedTitle || '未知图鉴原图');
  const titleAttr = (!concealed || s.nameRevealed) ? ' title="点击放大查看高清原图"' : '';
  const zoomAttr = `${s.legacyZoomAttr ? ` ${s.legacyZoomAttr}="1"` : ''} data-aw-img-zoom="1"`;
  const peekedCls = isPeekedImage ? ' aw-codex-img--peek-revealed' : '';
  const hostLabel = (!concealed || s.nameRevealed || isPeekedImage) ? extractIllustrationHostLabel(url) : '';
  const hostNoteHtml = hostLabel ? `<span class="aw-codex-img-err-host">图床：${esc(hostLabel)}</span>` : '';
  const multiPagerHtml = isMulti
    ? `<button type="button" class="aw-img-nav aw-img-nav--prev" data-aw-img-nav="prev" aria-label="上一张配图">${GALLERY_PREV_SVG}</button>
      <button type="button" class="aw-img-nav aw-img-nav--next" data-aw-img-nav="next" aria-label="下一张配图">${GALLERY_NEXT_SVG}</button>
      <span class="aw-img-counter" data-aw-img-counter="1" aria-live="polite">1 / ${validImages.length}</span>`
    : '';
  const peekStatusBar = isPeekedImage
    ? `<button type="button" class="aw-peek-rehide-note aw-codex-peek-rehide-note" data-aw-silhouette-peek-status="1" data-aw-silhouette-rehide="1" title="点击恢复黑影">临时偷看 · 点击盖回</button>`
    : '';
  const activeIdxAttr = isMulti ? ' data-aw-img-active-idx="0"' : '';

  return `<div class="aw-codex-img-box${isPeekedImage ? ' aw-codex-img-box--peeked' : ''}" data-aw-img-box="${isPeekedImage ? 'peeked' : 'revealed'}"${activeIdxAttr}${boxAttrs}>
    <div class="aw-codex-img-wrap${wrapExtraCls}${isMulti ? ' aw-codex-img-wrap--multi' : ''}"${zoomAttr}${titleAttr}${wrapAttrs}>
      <img class="aw-codex-img${imgExtraCls}${peekedCls}" src="${esc(url)}" alt="${esc(altText)}" loading="lazy"${imgAttrs}>
      <button type="button" class="aw-codex-zoom-btn" data-aw-img-zoom-btn="1" aria-label="放大查看原图">${ZOOM_ICON_SVG}</button>
      ${multiPagerHtml}
      <div class="aw-codex-img-err" data-aw-img-err="1" data-aw-img-err-msg="配图加载失败（宿主网络或图床受限）" style="display:none">
        <span class="aw-codex-img-err-msg">配图加载失败（宿主网络或图床受限）</span>
        ${hostNoteHtml}
        <button type="button" class="aw-codex-img-retry-btn" data-aw-img-retry="1">重试加载</button>
      </div>
    </div>
    ${awOverlayCaptionHtml(validImages)}
    ${peekStatusBar}
  </div>`;
}

function bindCodexIllustrationEvents(containerEl, spec) {
  if (!containerEl || typeof containerEl.querySelector !== 'function') return;
  const s = spec || {};
  const doc = preferCodexOwnerDoc(s.doc || containerEl.ownerDocument);
  const validImages = awOverlayNormalizeImages(s.images, s.imageUrl);
  let url = validImages[0]?.url || cleanIllustrationUrl(s.imageUrl);
  if (!url || !doc) return;

  const box = s.boxSelector
    ? containerEl.querySelector(s.boxSelector)
    : (containerEl.getAttribute && containerEl.getAttribute('data-aw-img-box') != null
      ? containerEl
      : containerEl.querySelector('[data-aw-img-box]'));
  const findEl = sel => (box && typeof box.querySelector === 'function' && box.querySelector(sel)) || containerEl.querySelector(sel);

  const wrap = findEl('.aw-codex-img-wrap');
  const img = (wrap && typeof wrap.querySelector === 'function' && wrap.querySelector('.aw-codex-img'))
    || findEl('.aw-codex-img');
  const errPanel = (wrap && typeof wrap.querySelector === 'function' && wrap.querySelector('[data-aw-img-err="1"]'))
    || findEl('[data-aw-img-err="1"]');
  const retryBtn = (errPanel && typeof errPanel.querySelector === 'function' && errPanel.querySelector('[data-aw-img-retry="1"]'))
    || findEl('[data-aw-img-retry="1"]');
  const zoomBtn = findEl('[data-aw-img-zoom-btn="1"]');
  const silZoomBtn = findEl('[data-aw-silhouette-zoom-btn="1"]');
  const isSilBox = Boolean(box && box.getAttribute && box.getAttribute('data-aw-img-box') === 'silhouette');

  const markErrorState = hasErr => {
    if (box && typeof box.setAttribute === 'function') {
      if (hasErr) box.setAttribute('data-aw-img-error', '1');
      else if (typeof box.removeAttribute === 'function') box.removeAttribute('data-aw-img-error');
    }
    if (wrap && typeof wrap.setAttribute === 'function') {
      if (hasErr) wrap.setAttribute('data-aw-img-error', '1');
      else if (typeof wrap.removeAttribute === 'function') wrap.removeAttribute('data-aw-img-error');
    }
    if (img && img.style) img.style.display = hasErr ? 'none' : '';
    if (zoomBtn && zoomBtn.style) zoomBtn.style.display = hasErr ? 'none' : '';
    if (silZoomBtn && silZoomBtn.style) silZoomBtn.style.display = hasErr ? 'none' : '';
    if (errPanel && errPanel.style) errPanel.style.display = hasErr ? 'flex' : 'none';
  };

  if (img) {
    img.onload = () => {
      markErrorState(false);
    };
    img.onerror = () => {
      markErrorState(true);
      if (isSilBox) {
        if (typeof img.removeAttribute === 'function') img.removeAttribute('src');
        else img.src = '';
      }
    };
  }

  if (retryBtn) {
    retryBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      markErrorState(false);
      if (img) {
        const retrySeq = (Number(img._awRetrySeq) || 0) + 1;
        img._awRetrySeq = retrySeq;
        const sep = url.includes('?') ? '&' : '?';
        const retryUrl = /^https?:\/\//i.test(url) ? `${url}${sep}_aw_retry=${retrySeq}` : url;
        if (typeof img.setAttribute === 'function') img.setAttribute('src', retryUrl);
        img.src = retryUrl;
      }
    };
  }

  if (isSilBox && silZoomBtn) {
    silZoomBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (wrap && wrap.getAttribute && wrap.getAttribute('data-aw-img-error') === '1') return;
      const silTitle = String(s.maskedTitle || '??? · 未知图鉴').replace(/\s*·\s*临时偷看原图$/, '');
      const lb = openAwImageLightbox(doc, url, silTitle, s.subtitle || '', {
        silhouette: true,
        themeSourceEl: s.themeSourceEl || null,
        onClose: s.onCloseLightbox
      });
      if (lb && typeof s.onOpenLightbox === 'function') {
        s.onOpenLightbox(lb);
      }
    };
  }

  const peekBtn = findEl('[data-aw-silhouette-peek-btn="1"]');
  const handlePeekFlip = ev => {
    const tgt = ev && ev.target;
    if (tgt && ((tgt.getAttribute && (tgt.getAttribute('data-aw-img-retry') === '1' || tgt.getAttribute('data-aw-silhouette-zoom-btn') === '1'))
      || (typeof tgt.closest === 'function' && tgt.closest('[data-aw-img-retry="1"], [data-aw-silhouette-zoom-btn="1"]')))) return;
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (typeof s.onToggleImagePeek === 'function') {
      s.onToggleImagePeek(true);
    }
  };
  if (isSilBox && box) {
    box.onclick = handlePeekFlip;
    box.onkeydown = ev => {
      if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
        if (ev.preventDefault) ev.preventDefault();
        handlePeekFlip(ev);
      }
    };
  }
  if (peekBtn) peekBtn.onclick = handlePeekFlip;

  const rehideBtn = findEl('[data-aw-silhouette-rehide="1"]');
  if (rehideBtn) {
    rehideBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (typeof s.onToggleImagePeek === 'function') {
        s.onToggleImagePeek(false);
      }
    };
  }

  if (isSilBox) return;
  // The 850ms refresh may rebind handlers without replacing the current figure.
  const rawSavedIdx = Number(box?.getAttribute?.('data-aw-img-active-idx'));
  let activeIdx = Number.isInteger(rawSavedIdx) && rawSavedIdx >= 0 && rawSavedIdx < validImages.length
    ? rawSavedIdx
    : 0;
  if (validImages[activeIdx]) url = validImages[activeIdx].url;
  const prevBtn = findEl('[data-aw-img-nav="prev"]');
  const nextBtn = findEl('[data-aw-img-nav="next"]');
  const counterEl = findEl('[data-aw-img-counter="1"]');
  const metaEl = findEl('[data-aw-img-meta="1"]');
  const captionEl = findEl('[data-aw-img-caption]');
  const descEl = findEl('[data-aw-img-desc]');
  const host = findEl('.aw-codex-img-err-host');

  const selectImageAt = nextRawIdx => {
    if (validImages.length < 2 || !img) return;
    const len = validImages.length;
    const idx = ((nextRawIdx % len) + len) % len;
    const target = validImages[idx];
    if (!target || !target.url) return;
    activeIdx = idx;
    url = target.url;
    box?.setAttribute?.('data-aw-img-active-idx', String(idx));
    if (counterEl) counterEl.textContent = `${idx + 1} / ${len}`;
    if (captionEl) captionEl.textContent = target.title || '';
    if (descEl) descEl.textContent = target.description || '';
    if (metaEl && metaEl.style) metaEl.style.display = (target.title || target.description) ? '' : 'none';
    if (host) host.textContent = `图床：${extractIllustrationHostLabel(url)}`;
    markErrorState(false);
    img.setAttribute?.('src', url);
    img.src = url;
  };
  if (prevBtn) {
    prevBtn.onclick = ev => {
      ev?.stopPropagation?.();
      selectImageAt(activeIdx - 1);
    };
  }
  if (nextBtn) {
    nextBtn.onclick = ev => {
      ev?.stopPropagation?.();
      selectImageAt(activeIdx + 1);
    };
  }

  const zoomWrap = findEl('[data-aw-img-zoom="1"]');
  const handleOpenLightbox = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const tgt = ev && ev.target;
    if (tgt && ((tgt.getAttribute && (tgt.getAttribute('data-aw-img-retry') === '1' || tgt.getAttribute('data-aw-img-nav')))
      || (typeof tgt.closest === 'function' && tgt.closest('[data-aw-img-retry="1"], [data-aw-img-nav]')))) return;
    if (wrap && wrap.getAttribute && wrap.getAttribute('data-aw-img-error') === '1') return;
    const displayTitle = (!s.concealed || s.nameRevealed)
      ? String(s.title || '')
      : String(s.maskedTitle || '??? · 未知图鉴').replace(/\s*·\s*临时偷看原图$/, '');
    const lb = openAwImageLightbox(doc, url, displayTitle, s.subtitle || '', {
      images: validImages,
      initialIndex: activeIdx,
      themeSourceEl: s.themeSourceEl || null,
      onClose: s.onCloseLightbox
    });
    if (lb && typeof s.onOpenLightbox === 'function') {
      s.onOpenLightbox(lb);
    }
  };
  if (zoomWrap) zoomWrap.onclick = handleOpenLightbox;
  if (zoomBtn) zoomBtn.onclick = handleOpenLightbox;
}

function renderScopedConfirmHtml(dialog, opts) {
  const d = dialog || {};
  const o = opts || {};
  const overlayAttr = o.overlayAttr || 'data-aw-creature-confirm-overlay';
  const id = o.id || '__aw_creature_confirm__';
  const messageId = o.messageId || `${id}_message__`;
  const actionAttr = o.actionAttr || 'data-aw-creature-confirm';
  const okValue = o.okValue || 'ok';
  const cancelValue = o.cancelValue || 'cancel';
  const cancelLabel = d.cancelLabel || '取消';
  const acceptLabel = d.acceptLabel || '确认';
  const titleHtml = d.title ? `<div class="aw-card-title" style="margin-bottom:6px">${esc(d.title)}</div>` : '';
  const peekLabel = d.peekLabel || o.peekLabel || '';

  return `<div class="aw-creature-confirm-overlay" ${overlayAttr}="1">
    <div id="${esc(id)}" class="aw-creature-confirm" role="dialog" aria-modal="true" aria-labelledby="${esc(messageId)}" tabindex="-1">
      ${titleHtml}
      <p id="${esc(messageId)}">${esc(d.message || '')}</p>
      <div class="aw-creature-confirm-actions">
        <button type="button" class="aw-chip" ${actionAttr}="${esc(cancelValue)}">${esc(cancelLabel)}</button>
        ${peekLabel ? `<button type="button" class="aw-chip" ${actionAttr}-peek="1">${esc(peekLabel)}</button>` : ''}
        <button type="button" class="aw-chip aw-chip--on" ${actionAttr}="${esc(okValue)}">${esc(acceptLabel)}</button>
      </div>
    </div>
  </div>`;
}

function bindScopedConfirmEvents(containerEl, dialog, handlers) {
  if (!containerEl) return;
  const h = handlers || {};
  const actionAttr = h.actionAttr || 'data-aw-creature-confirm';
  const okValue = h.okValue || 'ok';
  const cancelValue = h.cancelValue || 'cancel';
  const onCancel = typeof h.onCancel === 'function' ? h.onCancel : (() => {});
  const onAccept = typeof h.onAccept === 'function'
    ? h.onAccept
    : (dialog && typeof dialog.onAccept === 'function' ? dialog.onAccept : (() => {}));
  const onPeek = typeof h.onPeek === 'function'
    ? h.onPeek
    : (dialog && typeof dialog.onPeek === 'function' ? dialog.onPeek : null);

  ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(evt => {
    containerEl.addEventListener(evt, ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    });
  });

  containerEl.addEventListener('keydown', ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (ev && ev.key === 'Escape') {
      if (ev.preventDefault) ev.preventDefault();
      onCancel();
    }
  });

  const cancelBtn = containerEl.querySelector(`[${actionAttr}="${cancelValue}"]`)
    || containerEl.querySelector('[data-aw-creature-fragment-confirm="cancel"]');
  const acceptBtn = containerEl.querySelector(`[${actionAttr}="${okValue}"]`)
    || containerEl.querySelector('[data-aw-creature-fragment-confirm="accept"]');

  if (cancelBtn) {
    cancelBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      onCancel();
    };
  }
  if (acceptBtn) {
    acceptBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      onAccept();
    };
  }
  const peekBtn = containerEl.querySelector(`[${actionAttr}-peek="1"]`);
  if (peekBtn && onPeek) {
    peekBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      onPeek();
    };
  }
  cancelBtn?.focus?.({ preventScroll: true });
}

function confirmCodexReset(UI, message) {
  const win = UI && (UI.codexModal?.ownerDocument?.defaultView || UI.hostDoc?.defaultView || UI.doc?.defaultView) || (typeof window !== 'undefined' ? window : null);
  if (win && typeof win.confirm === 'function') return Boolean(win.confirm(message));
  return true;
}

function readPureChassisGuard(opts) {
  if (!opts) return false;
  try {
    if (typeof opts.getPureChassisMode === 'function') return Boolean(opts.getPureChassisMode());
    const prefs = opts.api?.store?.getPrefs ? opts.api.store.getPrefs() : null;
    if (prefs && prefs.pureChassis !== undefined) return Boolean(prefs.pureChassis);
  } catch (e) { /* ignore */ }
  return false;
}

function readActiveMemoShareName(opts) {
  if (!opts) return '';
  try {
    const share = opts.api?.memo?.loadMemoShare ? opts.api.memo.loadMemoShare() : null;
    if (share && share.active && share.name) return String(share.name);
  } catch (e) { /* ignore */ }
  return '';
}

const CODEX_STORY_DIRECTIVE = '仅当当前场景与在场角色身份条件允许时才可以自然披露，严禁因为玩家直接打听就把设定或未解锁情报全盘倒出.';

function showCodexDomNotice(UI, message, isError = false) {
  const text = String(message || '').trim();
  if (!UI || !text) return;
  const doc = preferCodexOwnerDoc(UI && (UI.codexModal?.ownerDocument || UI.hostDoc || UI.doc));
  const candidateModal = UI.codexModal || (doc && typeof doc.querySelector === 'function' ? doc.querySelector('.aw-codex-modal, #__aw_codex_modal__') : null);
  const modalOpen = Boolean(
    candidateModal
    && UI.codexOpen !== false
    && candidateModal.style?.display !== 'none'
    && candidateModal.getAttribute?.('data-aw-closed') !== '1'
  );
  const host = modalOpen ? candidateModal : (doc && (doc.body || doc.documentElement));
  if (!host || typeof host.appendChild !== 'function' || !doc || typeof doc.createElement !== 'function') return;
  try {
    for (const scope of [candidateModal, host, doc?.body].filter(Boolean)) {
      if (typeof scope.querySelectorAll === 'function') {
        scope.querySelectorAll('[data-aw-codex-notice]').forEach(el => {
          if (typeof el.remove === 'function') el.remove();
        });
      }
    }
  } catch (e) { /* ignore */ }
  const notice = doc.createElement('div');
  notice.setAttribute?.('role', isError ? 'alert' : 'status');
  notice.setAttribute?.('data-aw-codex-notice', isError ? 'error' : 'info');
  notice.setAttribute?.('data-aw-codex-notice-anchor', modalOpen ? 'modal' : 'viewport');
  notice.textContent = text;
  const posCss = modalOpen
    ? `position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:${Z_LAYER.CODEX_NOTICE};max-width:min(92%,560px);`
    : `position:fixed;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:${Z_LAYER.CODEX_NOTICE};max-width:min(92vw,560px);`;
  notice.style.cssText = `${posCss}padding:9px 13px;border-radius:8px;border:1px solid rgba(214,178,114,.55);background:rgba(24,22,20,.96);color:#f5efe4;font:13px/1.5 var(--aw-chat-font,sans-serif);box-shadow:0 8px 28px rgba(0,0,0,.35);white-space:pre-wrap;pointer-events:none;text-shadow:none;`;
  host.appendChild(notice);
  setTimeout(() => { if (typeof notice.remove === 'function') notice.remove(); }, isError ? 6000 : 4500);
}

function codexCueCatalogRows(opts, domain) {
  const api = opts && opts.api;
  if (!api || !api.domains || typeof api.domains.getCatalog !== 'function') {
    throw new Error('图鉴目录 API 不可用，无法排入正文');
  }
  const catalog = api.domains.getCatalog(domain);
  let rows = Array.isArray(catalog) ? catalog : (catalog && (catalog.all || catalog.entries || catalog.enabled)) || [];
  if (!Array.isArray(catalog) && domain === 'material' && Array.isArray(catalog?.plants)) rows = [...rows, ...catalog.plants];
  return Array.isArray(rows) ? rows : [];
}

function resolveCodexCueRef(opts, domain, idOrName, subkind) {
  const dom = String(domain || '').trim();
  if (!['weather', 'phenology', 'creature', 'material'].includes(dom) && !dom.startsWith('custom_')) {
    throw new Error(`域「${dom}」暂不支持排入故事正文`);
  }
  const request = idOrName && typeof idOrName === 'object'
    ? idOrName
    : { id: idOrName, name: idOrName, subkind };
  const candidateIds = [request.entryId, request.codexId, request.id, request.w3Id, request.name]
    .filter(v => v != null && String(v).trim())
    .map(v => String(v).trim());
  if (!candidateIds.length) throw new Error('缺少图鉴条目 ID，无法排入正文');
  const wantedSubkind = String(request.subkind || request.subdomain || subkind || (dom === 'creature' ? 'monster' : '')).trim();
  let rows = codexCueCatalogRows(opts, dom);
  if (dom === 'creature' && wantedSubkind === 'plant') {
    rows = [...rows, ...codexCueCatalogRows(opts, 'material').filter(row => row && (row.subkind === 'plant' || row.domain === 'plant'))];
  }
  const entry = rows.find(row => {
    if (!row || typeof row !== 'object') return false;
    const rowSubkind = String(row.subkind || row.subdomain || (dom === 'creature' ? 'monster' : '')).trim();
    if (dom === 'creature' && wantedSubkind && rowSubkind !== wantedSubkind) return false;
    return [row.entryId, row.codexId, row.id, row.w3Id, row.name].some(value => candidateIds.includes(String(value ?? '').trim()));
  });
  if (!entry) throw new Error(`图鉴目录中找不到条目「${candidateIds[0]}」，无法排入正文`);
  const entrySubkind = String(entry.subkind || entry.subdomain || wantedSubkind || (dom === 'creature' ? 'monster' : '')).trim();
  const entryId = String(
    entry.entryId
    ?? (dom === 'creature' && entrySubkind === 'monster' ? entry.codexId : undefined)
    ?? entry.id
    ?? entry.codexId
    ?? entry.w3Id
    ?? entry.name
    ?? ''
  ).trim();
  if (!entryId) throw new Error('该图鉴条目没有可用 ID，无法排入正文');
  const allMatchIds = [...new Set([entryId, entry.entryId, entry.codexId, entry.id, entry.w3Id, entry.name].filter(v => v != null && String(v).trim()).map(v => String(v).trim()))];
  return { domain: dom, ...(dom === 'creature' ? { subkind: entrySubkind } : {}), entryId, _matchIds: allMatchIds };
}

function readCodexFloor(UI, opts) {
  const candidates = [UI && UI.msgId, opts && opts.latestMsgId,
    opts && typeof opts.getLatestMessageId === 'function' ? opts.getLatestMessageId() : undefined,
    UI && UI.snapshot && UI.snapshot.msgId,
    opts && opts.api?.store?.getSnapshot ? opts.api.store.getSnapshot().msgId : undefined];
  const floor = candidates.find(value => value != null && Number.isSafeInteger(Number(value)) && Number(value) >= 0);
  return floor == null ? undefined : Number(floor);
}

function isCodexCueActive(opts, domain, idOrName, subkind) {
  try {
    if (readPureChassisGuard(opts)) return false;
    const dom = String(domain || '').trim();
    const sk = String((idOrName && idOrName.subkind) || subkind || (dom === 'creature' ? 'monster' : '')).trim();
    const candidateId = idOrName && typeof idOrName === 'object'
      ? (idOrName.entryId ?? idOrName.codexId ?? idOrName.id ?? idOrName.w3Id ?? idOrName.name)
      : idOrName;
    const cueIndex = awOverlayCueIndex(opts);
    if (candidateId != null && String(candidateId).trim()) {
      return cueIndex.has(`${dom}|${sk}|${String(candidateId).trim()}`);
    }
    const ref = resolveCodexCueRef(opts, domain, idOrName, subkind);
    const matchSet = new Set(ref._matchIds || [ref.entryId]);
    const rows = awOverlayCachedNextTurnCues(opts);
    return Array.isArray(rows) && rows.some(row => row && row.domain === ref.domain
      && String(row.subkind || '') === String(ref.subkind || '')
      && matchSet.has(String(row.entryId)));
  } catch (e) {
    return false;
  }
}

function clearCodexCue(UI, opts, domain, idOrName, subkind) {
  try {
    if (readPureChassisGuard(opts)) return false;
    const ref = resolveCodexCueRef(opts, domain, idOrName, subkind);
    const matchSet = new Set(ref._matchIds || [ref.entryId]);
    const injection = opts.api.injection;
    const prepared = injection.prepareNextTurnCues();
    const target = Array.isArray(prepared) && prepared.find(row => row && row.domain === ref.domain
      && String(row.subkind || '') === String(ref.subkind || '')
      && matchSet.has(String(row.entryId)));
    if (!target || !target.deliveryId) throw new Error('没有找到可撤回的正文线索');
    const result = injection.ackNextTurnCues([target.deliveryId], readCodexFloor(UI, opts));
    if (!result) throw new Error('正文线索撤回保存失败');
    return true;
  } catch (e) {
    showCodexDomNotice(UI, `撤回失败：${e && e.message ? e.message : String(e)}`, true);
    return false;
  }
}

function queueCodexCue(UI, opts, domain, idOrName, subkind, extras = {}) {
  try {
    if (readPureChassisGuard(opts)) return false;
    const resolved = resolveCodexCueRef(opts, domain, idOrName, subkind);
    const ref = { domain: resolved.domain, ...(resolved.subkind ? { subkind: resolved.subkind } : {}), entryId: resolved.entryId };
    const result = opts.api.injection.queueNextTurnCue({ ...ref, ...extras });
    if (!result || result.ok !== true) {
      throw new Error(result && result.reason ? `backend:${result.reason}` : 'backend 未确认入队');
    }
    return true;
  } catch (e) {
    showCodexDomNotice(UI, `排入正文失败：${e && e.message ? e.message : String(e)}`, true);
    return false;
  }
}

function toggleCodexCue(UI, opts, domain, idOrName, subkind, extras = {}) {
  if (isCodexCueActive(opts, domain, idOrName, subkind)) {
    clearCodexCue(UI, opts, domain, idOrName, subkind);
    return false;
  }
  return queueCodexCue(UI, opts, domain, idOrName, subkind, extras);
}

function dismissCodexAskDialog(UI) {
  if (!UI) return;
  if (UI.codexAskDialog && typeof UI.codexAskDialog.remove === 'function') {
    UI.codexAskDialog.remove();
  }
  UI.codexAskDialog = null;
}

function askCodexInStory(UI, opts, payload) {
  const p = payload || {};
  const domain = p.domain || 'weather';
  const targetId = p.entry || p.id || p.entryId || p.name;
  const displayTarget = String(p.displayLabel || p.name || p.id || '这个线索').trim();
  const defaultQuestion = `我想向当前场景中的角色了解「${displayTarget}」，请只叙说他们此刻有条件知道的内容。`;
  const question = String(p.question || defaultQuestion).trim();
  const fullQuestion = question.includes(CODEX_STORY_DIRECTIVE) ? question : `${question}\n${CODEX_STORY_DIRECTIVE}`;

  const submitSilentQueue = customQ => {
    const cleanQ = String(customQ || defaultQuestion).trim();
    const finalQ = cleanQ.includes(CODEX_STORY_DIRECTIVE) ? cleanQ : `${cleanQ}\n${CODEX_STORY_DIRECTIVE}`;
    if (isCodexCueActive(opts, domain, targetId, p.subkind)) {
      clearCodexCue(UI, opts, domain, targetId, p.subkind);
    }
    const ok = queueCodexCue(UI, opts, domain, targetId, p.subkind, {
      directive: CODEX_STORY_DIRECTIVE,
      question: finalQ
    });
    if (ok) {
      showCodexDomNotice(UI, '已静默排入下轮正文提问队列（未覆盖聊天输入框）。');
    }
    return ok;
  };

  const ok = submitSilentQueue(question);
  if (UI && UI.codexModal && !p.immediate && p.openDialog !== false) {
    dismissCodexAskDialog(UI);
    const doc = UI.codexModal.ownerDocument || UI.doc;
    if (doc && typeof doc.createElement === 'function') {
      const presets = [
        `我想向当前场景中的角色了解「${displayTarget}」，请只叙说他们此刻有条件知道的内容。`,
        `请让角色观察周遭环境或近期风闻中是否有关于「${displayTarget}」的迹象。`,
        `请向在场的向导或熟知风物的角色请教「${displayTarget}」的传闻与来历。`
      ];
      const hostDiv = doc.createElement('div');
      hostDiv.setAttribute('class', 'aw-creature-confirm-overlay');
      hostDiv.setAttribute('data-aw-codex-ask-dialog', '1');
      hostDiv.innerHTML = `<div class="aw-creature-confirm" role="dialog" aria-modal="true" aria-label="向正文提问" style="width:min(420px,calc(100% - 24px))">
        <div class="aw-card-title" style="margin-bottom:6px">向正文静默提问（不占用聊天输入框）</div>
        <div class="aw-note-muted" style="margin-bottom:6px;font-size:calc(10.5px * var(--aw-font-scale, 1))">已默认排入下轮后台线索队列；你可点选快捷问法或微调提问后确认，或随时撤回。</div>
        <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:7px">
          ${presets.map((pr, idx) => `<button type="button" class="aw-chip" style="justify-content:flex-start;height:auto;padding:4px 8px;white-space:normal;text-align:left;line-height:1.4" data-aw-codex-ask-preset="${idx}">${esc(pr)}</button>`).join('')}
        </div>
        <input type="text" class="aw-master-input" style="width:100%;box-sizing:border-box;height:28px;margin-bottom:9px" data-aw-codex-ask-input="1" value="${esc(question)}">
        <div class="aw-creature-confirm-actions">
          <button type="button" class="aw-chip" data-aw-codex-ask-revoke="1">撤回本次提问</button>
          <button type="button" class="aw-chip" data-aw-codex-ask-cancel="1">保持默认并关闭</button>
          <button type="button" class="aw-chip aw-chip--on" data-aw-codex-ask-submit="1">更新提问并排入</button>
        </div>
      </div>`;
      const inp = hostDiv.querySelector('[data-aw-codex-ask-input="1"]');
      hostDiv.querySelectorAll('[data-aw-codex-ask-preset]').forEach(btn => {
        btn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const idx = Number(btn.getAttribute('data-aw-codex-ask-preset'));
          if (inp && presets[idx]) inp.value = presets[idx];
        };
      });
      const cancelBtn = hostDiv.querySelector('[data-aw-codex-ask-cancel="1"]');
      if (cancelBtn) {
        cancelBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          dismissCodexAskDialog(UI);
        };
      }
      const revokeBtn = hostDiv.querySelector('[data-aw-codex-ask-revoke="1"]');
      if (revokeBtn) {
        revokeBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          clearCodexCue(UI, opts, domain, targetId, p.subkind);
          dismissCodexAskDialog(UI);
          if (typeof p.onUpdated === 'function') p.onUpdated();
        };
      }
      const submitBtn = hostDiv.querySelector('[data-aw-codex-ask-submit="1"]');
      if (submitBtn) {
        submitBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          submitSilentQueue(inp ? inp.value : question);
          dismissCodexAskDialog(UI);
          if (typeof p.onUpdated === 'function') p.onUpdated();
        };
      }
      if (inp) {
        inp.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
        inp.onkeydown = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (ev && ev.key === 'Enter') {
            if (ev.preventDefault) ev.preventDefault();
            submitSilentQueue(inp.value);
            dismissCodexAskDialog(UI);
            if (typeof p.onUpdated === 'function') p.onUpdated();
          } else if (ev && ev.key === 'Escape') {
            if (ev.preventDefault) ev.preventDefault();
            dismissCodexAskDialog(UI);
          }
        };
      }
      UI.codexAskDialog = hostDiv;
      UI.codexModal.appendChild(hostDiv);
    }
  }
  return ok;
}

function unlockAndShareCodexEntry(UI, opts, payload) {
  const p = payload || {};
  return queueCodexCue(UI, opts, p.domain || 'weather', p.id || p.entryId || p.name, p.subkind);
}

function toggleStoryShareForUnlockedEntry(UI, opts, payload) {
  const p = payload || {};
  return toggleCodexCue(UI, opts, p.domain || 'weather', p.id || p.entryId || p.name, p.subkind);
}

function recordCodexManualEntry(UI, opts, domain, targetIdOrName, meta = {}) {
  const dom = String(domain || 'weather');
  const target = targetIdOrName != null ? String(targetIdOrName).trim() : '';
  if (!target) return;
  const isPlant = dom === 'plant' || dom === 'creature:plant';
  const ref = {
    domain: isPlant ? 'plant' : dom,
    ...(isPlant ? { subkind: 'plant' } : {}),
    entryId: target
  };
  if (opts && opts.api && opts.api.codex && typeof opts.api.codex.manualRecord === 'function') {
    try { opts.api.codex.manualRecord(ref, meta); } catch (e) { /* ignore */ }
  }
  if (UI) {
    const firstAt = meta && meta.firstAt ? meta.firstAt : new Date().toISOString();
    const fragKeys = Array.isArray(meta && meta.fragmentKeys) ? meta.fragmentKeys : [];
    const applyBag = (unlockedKey, lightsKey, revokedKey, aliases = []) => {
      if (!UI[unlockedKey]) UI[unlockedKey] = {};
      if (!UI[lightsKey]) UI[lightsKey] = {};
      const keys = [target, ...aliases].filter(Boolean);
      keys.forEach(k => {
        UI[unlockedKey][k] = Object.assign({ manualUnlocked: true, firstAt }, meta);
        if (fragKeys.length) {
          const lights = Object.assign({}, UI[lightsKey][k]);
          fragKeys.forEach(fk => { if (fk) lights[fk] = true; });
          UI[lightsKey][k] = lights;
        }
        if (revokedKey && UI[revokedKey]) delete UI[revokedKey][k];
      });
    };
    if (isPlant) {
      applyBag('plantManualUnlocked', 'plantManualLights', 'plantRevokedManual', meta && meta.aliases);
    } else if (dom === 'material') {
      applyBag('materialManualUnlocked', 'materialManualLights', 'materialRevokedManual', meta && meta.aliases);
    } else if (dom === 'phenology') {
      const stripped = target.replace(/^phenology:/, '');
      applyBag('phenologyUnlocked', 'phenologyManualLights', 'phenologyRevokedManual', [stripped, ...(meta && meta.aliases || [])]);
    } else if (dom.startsWith('custom_')) {
      if (!UI.customManualUnlocked) UI.customManualUnlocked = {};
      if (!UI.customManualUnlocked[dom]) UI.customManualUnlocked[dom] = {};
      UI.customManualUnlocked[dom][target] = Object.assign({ manualUnlocked: true, firstAt }, meta);
    } else {
      applyBag('weatherManualUnlocked', 'weatherManualLights', 'weatherRevokedManual', meta && meta.aliases);
    }
    UI._codexDataRevision = (UI._codexDataRevision || 0) + 1;
  }
}

function resetCodexManualEntry(UI, opts, domain, targetIdOrName) {
  const dom = String(domain || 'weather');
  const target = targetIdOrName != null ? String(targetIdOrName).trim() : '';
  const isPlant = dom === 'plant' || dom === 'creature:plant';
  const ref = {
    domain: isPlant ? 'plant' : dom,
    ...(isPlant ? { subkind: 'plant' } : {}),
    ...(target ? { entryId: target } : {})
  };
  const hasResetApi = Boolean(opts && opts.api && opts.api.codex && typeof opts.api.codex.resetEntry === 'function');
  if (hasResetApi) {
    try { opts.api.codex.resetEntry(ref); } catch (e) { /* ignore */ }
  }
  revokeCodexManualEntries(UI, opts, dom, targetIdOrName, { skipApiCall: hasResetApi });
}

function revokeCodexManualEntries(UI, opts, domain, targetIdOrName, extraOpts) {
  const dom = String(domain || 'weather');
  const target = targetIdOrName != null ? String(targetIdOrName).trim() : '';
  const isPlant = dom === 'plant' || dom === 'creature:plant';
  const ref = {
    domain: isPlant ? 'plant' : dom,
    ...(isPlant ? { subkind: 'plant' } : {}),
    ...(target ? { entryId: target } : {})
  };
  if (!(extraOpts && extraOpts.skipApiCall) && opts && opts.api && opts.api.codex && typeof opts.api.codex.revokeManualRecord === 'function') {
    try { opts.api.codex.revokeManualRecord(ref); } catch (e) { /* ignore */ }
  }
  const revokedNames = new Set();

  if (UI) {
    if (dom === 'plant' || dom === 'creature:plant') {
      if (!UI.plantRevokedManual) UI.plantRevokedManual = {};
      if (UI.plantPeekFields && typeof UI.plantPeekFields.clear === 'function') {
        UI.plantPeekFields.clear();
      }
      if (target) {
        const hadManual = Boolean(
          (UI.plantManualUnlocked && UI.plantManualUnlocked[target])
          || (UI.plantManualLights && UI.plantManualLights[target] && Object.keys(UI.plantManualLights[target]).length)
        );
        if (UI.plantManualUnlocked) delete UI.plantManualUnlocked[target];
        if (UI.plantManualLights) delete UI.plantManualLights[target];
        if (hadManual) {
          UI.plantRevokedManual[target] = true;
          revokedNames.add(target);
        }
      } else {
        Object.keys(UI.plantManualUnlocked || {}).forEach(k => {
          UI.plantRevokedManual[k] = true;
          revokedNames.add(k);
        });
        Object.keys(UI.plantManualLights || {}).forEach(k => {
          UI.plantRevokedManual[k] = true;
          revokedNames.add(k);
        });
        UI.plantManualUnlocked = {};
        UI.plantManualLights = {};
      }
    } else if (dom === 'material') {
      if (!UI.materialRevokedManual) UI.materialRevokedManual = {};
      if (UI.materialPeekFields && typeof UI.materialPeekFields.clear === 'function') {
        UI.materialPeekFields.clear();
      }
      if (target) {
        const hadManual = Boolean(
          (UI.materialManualUnlocked && UI.materialManualUnlocked[target])
          || (UI.materialManualLights && UI.materialManualLights[target] && Object.keys(UI.materialManualLights[target]).length)
        );
        if (UI.materialManualUnlocked) delete UI.materialManualUnlocked[target];
        if (UI.materialManualLights) delete UI.materialManualLights[target];
        if (hadManual) {
          UI.materialRevokedManual[target] = true;
          revokedNames.add(target);
        }
      } else {
        Object.keys(UI.materialManualUnlocked || {}).forEach(k => {
          UI.materialRevokedManual[k] = true;
          revokedNames.add(k);
        });
        Object.keys(UI.materialManualLights || {}).forEach(k => {
          UI.materialRevokedManual[k] = true;
          revokedNames.add(k);
        });
        UI.materialManualUnlocked = {};
        UI.materialManualLights = {};
      }
    } else if (dom === 'phenology') {
      if (!UI.phenologyRevokedManual) UI.phenologyRevokedManual = {};
      if (UI.phenologyPeekFields && typeof UI.phenologyPeekFields.clear === 'function') {
        UI.phenologyPeekFields.clear();
      }
      if (target) {
        const hadManual = Boolean(
          (UI.phenologyUnlocked && UI.phenologyUnlocked[target])
          || (UI.phenologyManualLights && UI.phenologyManualLights[target] && Object.keys(UI.phenologyManualLights[target]).length)
        );
        if (UI.phenologyUnlocked) {
          delete UI.phenologyUnlocked[target];
          const stripped = target.replace(/^phenology:/, '');
          if (UI.phenologyUnlocked[stripped]) {
            delete UI.phenologyUnlocked[stripped];
            revokedNames.add(stripped);
            UI.phenologyRevokedManual[stripped] = true;
          }
        }
        if (UI.phenologyManualLights) {
          delete UI.phenologyManualLights[target];
        }
        if (hadManual) {
          UI.phenologyRevokedManual[target] = true;
          revokedNames.add(target.replace(/^phenology:/, ''));
        }
      } else {
        Object.keys(UI.phenologyUnlocked || {}).forEach(k => {
          UI.phenologyRevokedManual[k] = true;
          revokedNames.add(k.replace(/^phenology:/, ''));
        });
        Object.keys(UI.phenologyManualLights || {}).forEach(k => {
          UI.phenologyRevokedManual[k] = true;
          revokedNames.add(k.replace(/^phenology:/, ''));
        });
        UI.phenologyUnlocked = {};
        UI.phenologyManualLights = {};
      }
    } else if (dom.startsWith('custom_')) {
      const cBag = UI.customManualUnlocked && UI.customManualUnlocked[dom];
      if (cBag && typeof cBag === 'object') {
        if (target) delete cBag[target];
        else Object.keys(cBag).forEach(k => { delete cBag[k]; });
      }
    } else {
      if (!UI.weatherRevokedManual) UI.weatherRevokedManual = {};
      if (UI.weatherPeekFields && typeof UI.weatherPeekFields.clear === 'function') {
        UI.weatherPeekFields.clear();
      }
      if (target) {
        const hadManual = Boolean(
          (UI.weatherManualUnlocked && UI.weatherManualUnlocked[target])
          || (UI.weatherManualLights && UI.weatherManualLights[target] && Object.keys(UI.weatherManualLights[target]).length)
        );
        if (UI.weatherManualUnlocked) delete UI.weatherManualUnlocked[target];
        if (UI.weatherManualLights) delete UI.weatherManualLights[target];
        if (hadManual) {
          UI.weatherRevokedManual[target] = true;
          revokedNames.add(target);
        }
      } else {
        Object.keys(UI.weatherManualUnlocked || {}).forEach(k => {
          UI.weatherRevokedManual[k] = true;
          revokedNames.add(k);
        });
        Object.keys(UI.weatherManualLights || {}).forEach(k => {
          UI.weatherRevokedManual[k] = true;
          revokedNames.add(k);
        });
        UI.weatherManualUnlocked = {};
        UI.weatherManualLights = {};
      }
    }
    UI._codexDataRevision = (UI._codexDataRevision || 0) + 1;
  }

  try {
    const memoApi = opts && opts.api && opts.api.memo;
    if (memoApi) {
      if (typeof memoApi.tearMemoPage === 'function') {
        revokedNames.forEach(nm => {
          if (nm) memoApi.tearMemoPage(nm);
        });
      }
      if (!target) {
        if (typeof memoApi.applyMemoCodexSync === 'function') {
          memoApi.applyMemoCodexSync(false);
        }
        if (typeof memoApi.clearMemoShare === 'function') {
          memoApi.clearMemoShare();
        }
      } else {
        if (typeof memoApi.applyMemoCodexSync === 'function') {
          memoApi.applyMemoCodexSync(false);
          memoApi.applyMemoCodexSync(true);
        }
        const curShare = readActiveMemoShareName(opts);
        if (curShare && revokedNames.has(curShare) && typeof memoApi.clearMemoShare === 'function') {
          memoApi.clearMemoShare();
        }
      }
    }
    if (opts && opts.api && opts.api.codex && typeof opts.api.codex.revoke === 'function') {
      revokedNames.forEach(nm => opts.api.codex.revoke(nm, dom));
    }
  } catch (e) { /* ignore */ }
}

function dismissCodexConfirmDialog(UI) {
  if (!UI) return;
  if (typeof UI._codexConfirmEscCleanup === 'function') {
    try { UI._codexConfirmEscCleanup(); } catch (e) { /* ignore */ }
    UI._codexConfirmEscCleanup = null;
  }
  if (UI.codexConfirmDialog && typeof UI.codexConfirmDialog.remove === 'function') {
    UI.codexConfirmDialog.remove();
  }
  UI.codexConfirmDialog = null;
}

function openCodexConfirmDialog(UI, spec) {
  const s = spec || {};
  if (!UI || !UI.codexModal) return;
  if (UI.codexConfirmDialog && UI.codexConfirmDialog.isConnected === false) {
    dismissCodexConfirmDialog(UI);
  }
  if (UI.codexConfirmDialog) return;
  const doc = UI.codexModal.ownerDocument || UI.doc;
  if (!doc) return;
  const hostDiv = doc.createElement('div');
  hostDiv.style.display = 'contents';
  hostDiv.innerHTML = renderScopedConfirmHtml(
    {
      title: s.title || '',
      message: s.message || '是否确认继续执行重置操作？',
      acceptLabel: s.acceptLabel || '确认重置',
      cancelLabel: s.cancelLabel || '取消',
      peekLabel: s.peekLabel || ''
    },
    {
      id: '__aw_codex_confirm__',
      messageId: '__aw_codex_confirm_message__',
      overlayAttr: 'data-aw-creature-confirm-overlay',
      actionAttr: 'data-aw-creature-fragment-confirm',
      cancelValue: 'cancel',
      okValue: 'accept'
    }
  );
  const overlay = hostDiv.firstElementChild || hostDiv;
  overlay.setAttribute?.('data-aw-codex-confirm-overlay', '1');
  const cancel = () => {
    dismissCodexConfirmDialog(UI);
    if (s.focusSelector && UI.codexModal && UI.codexModal.querySelector) {
      UI.codexModal.querySelector(s.focusSelector)?.focus?.({ preventScroll: true });
    }
  };
  overlay.onclick = ev => {
    if (ev && ev.target === overlay) {
      if (ev.stopPropagation) ev.stopPropagation();
      cancel();
    }
  };
  if (typeof doc.addEventListener === 'function') {
    const onEsc = ev => {
      if (ev && ev.key === 'Escape' && UI.codexConfirmDialog === overlay) {
        if (ev.stopPropagation) ev.stopPropagation();
        if (ev.preventDefault) ev.preventDefault();
        cancel();
      }
    };
    doc.addEventListener('keydown', onEsc, true);
    UI._codexConfirmEscCleanup = () => doc.removeEventListener?.('keydown', onEsc, true);
  }
  bindScopedConfirmEvents(overlay, { onAccept: s.onAccept, onPeek: s.onPeek }, {
    actionAttr: 'data-aw-creature-fragment-confirm',
    cancelValue: 'cancel',
    okValue: 'accept',
    onCancel: cancel,
    onPeek: () => {
      dismissCodexConfirmDialog(UI);
      if (typeof s.onPeek === 'function') s.onPeek();
    },
    onAccept: () => {
      dismissCodexConfirmDialog(UI);
      if (typeof s.onAccept === 'function') s.onAccept();
    }
  });
  UI.codexConfirmDialog = overlay;
  const mountHost = (typeof UI.codexModal.querySelector === 'function' && UI.codexModal.querySelector('.aw-book-case'))
    || UI.codexModal;
  mountHost.appendChild(overlay);
  if (overlay.querySelector) {
    overlay.querySelector('[data-aw-creature-fragment-confirm="cancel"]')?.focus?.({ preventScroll: true });
  }
}

function renderEntryMaskDualActionsHtml(spec) {
  const s = spec || {};
  const pureChassis = Boolean(s.pureChassis);
  const extraBtnsHtml = s.extraBtnsHtml || '';
  const askExtraAttr = s.askExtraAttr ? ` ${String(s.askExtraAttr).trim()}` : '';

  return `<div class="aw-codex-mask-actions" data-aw-codex-mask-actions="1">
    <button type="button" class="aw-chip" data-aw-codex-ask-story="1"${askExtraAttr}${pureChassis ? ' disabled aria-disabled="true"' : ''} title="把询问填入聊天输入框，并只在本轮递交防剧透线索">问正文</button>
    ${extraBtnsHtml}
  </div>`;
}

function resetAllCodexEphemeralPeeks(UI, pageStatesMap) {
  if (pageStatesMap && typeof pageStatesMap.forEach === 'function') {
    pageStatesMap.forEach(st => {
      if (st && typeof st === 'object') {
        if (st.peek && typeof st.peek === 'object') {
          st.peek.entryId = '';
          st.peek.full = false;
          st.peek.image = false;
          if (st.peek.fields && typeof st.peek.fields.clear === 'function') {
            st.peek.fields.clear();
          }
        }
        st.peekEntryId = '';
        st.peekImageEntryId = '';
        if (st.peekFields && typeof st.peekFields.clear === 'function') {
          st.peekFields.clear();
        }
        if (st._ephemeralBrowseAll) {
          st.browseAll = false;
        }
      }
    });
  }
  if (UI) {
    dismissCodexConfirmDialog(UI);
    if (UI.weatherPeekFields && typeof UI.weatherPeekFields.clear === 'function') {
      UI.weatherPeekFields.clear();
    }
    if (UI.phenologyPeekFields && typeof UI.phenologyPeekFields.clear === 'function') {
      UI.phenologyPeekFields.clear();
    }
    if (UI.plantPeekFields && typeof UI.plantPeekFields.clear === 'function') {
      UI.plantPeekFields.clear();
    }
    if (UI.materialPeekFields && typeof UI.materialPeekFields.clear === 'function') {
      UI.materialPeekFields.clear();
    }
    if (UI.creatureCodex) {
      UI.creatureCodex.peekEntry = '';
      if (UI.creatureCodex.peekFields && typeof UI.creatureCodex.peekFields.clear === 'function') {
        UI.creatureCodex.peekFields.clear();
      }
      UI.creatureCodex.lightbox = null;
    }
    const lightboxDoc = UI.codexModal?.ownerDocument || UI.hostDoc || UI.doc;
    if (lightboxDoc) closeAwImageLightbox(lightboxDoc);
  }
}

module.exports = {
  awOverlayWithCodexCache,
  cleanIllustrationUrl,
  mountAwFramelessLightbox,
  openAwImageLightbox,
  closeAwImageLightbox,
  destroyAwImageLightboxes,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  confirmCodexReset,
  readPureChassisGuard,
  CODEX_STORY_DIRECTIVE,
  isCodexCueActive,
  toggleCodexCue,
  askCodexInStory,
  unlockAndShareCodexEntry,
  recordCodexManualEntry,
  revokeCodexManualEntries,
  resetCodexManualEntry,
  openCodexConfirmDialog,
  dismissCodexConfirmDialog,
  toggleStoryShareForUnlockedEntry,
  renderEntryMaskDualActionsHtml,
  showCodexDomNotice,
  resetAllCodexEphemeralPeeks
};
