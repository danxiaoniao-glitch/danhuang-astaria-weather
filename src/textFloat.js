// Chat Message Lore Highlighter, Daoyuan-Style Instant Popover & Centered HD Lightbox
// DOM-safe TreeWalker highlighting inside visible AI .mes_text nodes without regex collisions.

const { renderWeatherIcon } = require('./icons');
const { findBracketedLoreTerms, parseBracketPair, readLoreDossier, normalizeMacroCategory, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { REGION_BY_ID } = require('./regions');
const { openAwImageLightbox } = require('./ui/host/overlayManager');
const { escStamp } = require('./ui/host/domUtils');
const { formatLoreJournalHtml, formatCreatureSections } = require('./ui/units/loreArticleUnit');
const { syncThemeVariablesTo } = require('./ui/host/docBridge');
const { wireBoxCornerResize } = require('./ui/host/gestureKit');
const { mountOrUpdateDirectoryTree } = require('./ui/units/directoryTreeUnit');

const TF_STYLE_VER = '1.7.0-public-five-domain' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');
const TF_STYLE_ID = '__astaria_text_float_css__';
const TF_DEBUG_PREFIX = '[AstariaWeather][TF-DBG]';
const TF_DEBUG_INTERVAL = 4000;
const TF_DEBUG_DOC_LIMIT = 30;
const TF_DEBUG_SHADOW_LIMIT = 2000;
const TF_DEBUG_TERMS = ['魔力涨潮', '彩影之夜'];
const TF_PREFS_KEY = '__astaria_weather_tf_prefs__';
const TF_THEME_CACHE_KEY = '__astaria_weather_theme_cache__';

const TF_TIER_LABELS = {
  region: '大区',
  celestial: '星穹',
  micro: '微观',
  mana: '魔力',
  grace: '神恩',
  sovereign: '尊位',
  disaster: '灾厄'
};

const SKIP_TAGS = new Set([
  'CODE', 'PRE', 'DETAILS', 'SUMMARY', 'SCRIPT', 'STYLE', 'NOSCRIPT',
  'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'BUTTON', 'A', 'SVG', 'CANVAS', 'IMG'
]);
const SKIP_CLASSES = new Set([
  'mes_reasoning', 'mes_reasoning_edit', 'reasoning', 'cot', 'cot-box',
  'thought', 'thoughts', 'thinking', 'analysis', 'analysis-box'
]);
const INLINE_TEXT_TAGS = new Set([
  'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I',
  'INS', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP',
  'TIME', 'U', 'VAR'
]);

function escTf(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function distillBrief(entry) {
  if (!entry) return '';
  const { fields, travelerNoteLabel } = readLoreDossier(entry.content, 'weather', entry.name);
  // A cached summary from an older scanner may itself be a quotation from the note.
  const fallback = travelerNoteLabel ? `${entry.name}已降临` : entry.summary || `${entry.name}已显现。`;
  return (fields.景象 || fields.预报简介 || fields.地图简介 || fallback).trim().replace(/^["“]|["”]$/g, '');
}

function isNodeSkipped(node, stopRoot) {
  let cur = node;
  let guard = 0;
  // The message wrapper may carry a reasoning state class even when its prose should be scanned.
  while (cur && cur !== stopRoot && guard++ < 24) {
    if (cur.nodeType === 1) {
      const tag = String(cur.tagName || '').toUpperCase();
      if (SKIP_TAGS.has(tag)) return true;
      if (cur.id === '__aw_text_popover__' || cur.id === '__aw_mini_codex__' || cur.id === '__aw_lightbox__') return true;
      if (cur.classList && typeof cur.classList.contains === 'function' &&
        (cur.classList.contains('aw-lore-term') || Array.from(SKIP_CLASSES).some(c => cur.classList.contains(c)))) return true;
      if (typeof cur.getAttribute === 'function' && cur.getAttribute('data-aw-ignore') != null) return true;
    }
    cur = cur.parentElement || cur.parentNode;
  }
  return false;
}

function collectTextNodes(root, doc) {
  const out = [];
  if (!root) return out;
  if (doc && typeof doc.createTreeWalker === 'function') {
    try {
      const SHOW_TEXT = (doc.defaultView && doc.defaultView.NodeFilter && doc.defaultView.NodeFilter.SHOW_TEXT) || 4;
      const walker = doc.createTreeWalker(root, SHOW_TEXT, null);
      let n;
      while ((n = walker.nextNode())) {
        if (n.nodeValue && n.nodeValue.trim() && !isNodeSkipped(n.parentNode || n.parentElement, root)) {
          out.push(n);
        }
      }
      return out;
    } catch (e) { /* fallback to recursive walk */ }
  }
  const walk = (el) => {
    if (!el) return;
    if (el.nodeType === 3) {
      if (el.nodeValue && el.nodeValue.trim()) out.push(el);
      return;
    }
    if (el !== root && el.nodeType === 1 && isNodeSkipped(el, root)) return;
    const ch = el.childNodes || el.children || [];
    for (let i = 0; i < ch.length; i++) walk(ch[i]);
  };
  walk(root);
  return out;
}

function scanInlineRuns(root, names, pair, choose) {
  let text = '';
  const nodes = [];

  const flush = () => {
    if (nodes.length > 1 && text.includes(pair.open) && text.includes(pair.close)) {
      let index = 0;
      for (const match of findBracketedLoreTerms(text, names, pair.raw)) {
        const { term, start, end } = match;
        const bracketStart = start - pair.open.length;
        const bracketEnd = end + pair.close.length;
        // The fallback only matches the exact enclosure and wraps terms contained in one node.
        if (bracketStart < 0 || !text.startsWith(pair.open, bracketStart) || !text.startsWith(pair.close, end)) continue;
        while (index < nodes.length && start >= nodes[index].end) index++;
        const part = nodes[index];
        if (!part || end > part.end || (bracketStart >= part.start && bracketEnd <= part.end)) continue;
        choose(part.node, { term, start: start - part.start, end: end - part.start });
      }
    }
    text = '';
    nodes.length = 0;
  };

  const walk = (node) => {
    if (node.nodeType === 3 && node.nodeValue) {
      const start = text.length;
      text += node.nodeValue;
      nodes.push({ node, start, end: text.length });
    } else if (node.nodeType === 1) {
      if (node !== root && isNodeSkipped(node, root)) {
        flush();
        return;
      }
      const boundary = !INLINE_TEXT_TAGS.has(String(node.tagName || '').toUpperCase());
      if (boundary) flush();
      for (const child of (node.childNodes || [])) walk(child);
      if (boundary) flush();
    }
  };

  walk(root);
  flush();
}

function ensureTextFloatStyles(doc) {
  if (!doc) return;
  const prev = doc.getElementById(TF_STYLE_ID);
  if (prev && prev.getAttribute && prev.getAttribute('data-aw-tf-ver') === TF_STYLE_VER) return 'reused';
  const st = prev || doc.createElement('style');
  st.id = TF_STYLE_ID;
  if (typeof st.setAttribute === 'function') st.setAttribute('data-aw-tf-ver', TF_STYLE_VER);
  st.textContent = `
    .aw-lore-term {
      border-bottom: 1.5px dashed color-mix(in srgb, var(--theme-primary-bg, #b45309) 72%, transparent);
      text-decoration: none;
      cursor: pointer;
      border-radius: 2px;
      padding: 0 1px;
      background: color-mix(in srgb, var(--theme-primary-bg, #d97706) 8%, transparent);
      box-shadow: 0 1px 0 color-mix(in srgb, var(--theme-primary-bg, #d97706) 22%, transparent);
      transition: background 0.16s ease, border-color 0.16s ease;
    }
    .aw-lore-term:hover, .aw-lore-term:focus-visible {
      background: color-mix(in srgb, var(--theme-primary-bg, #d97706) 17%, transparent);
      border-bottom-style: solid;
      outline: none;
    }
    #__aw_text_popover__ {
      position: fixed;
      z-index: 99990;
      --aw-float-fs: 15px;
      width: min(var(--aw-pop-w, 268px), calc(100vw - 20px));
      max-height: min(var(--aw-pop-mh, 300px), calc(100vh - 24px));
      overflow-y: auto;
      pointer-events: auto;
      display: none;
      border-radius: 10px;
      padding: 11px 13px 15px;
      border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.55));
      background: var(--theme-card-bg, rgba(248, 241, 226, 0.97));
      color: var(--theme-text-primary, #2b2015);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif));
      font-size: var(--aw-float-fs, 15px);
      line-height: 1.65;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      backdrop-filter: blur(8px);
      box-sizing: border-box;
    }
    #__aw_text_popover__.aw-tf--resizing, #__aw_mini_codex__.aw-tf--resizing {
      user-select: none;
    }
    #__aw_text_popover__ *, #__aw_mini_codex__ * {
      font-family: inherit;
    }
    .aw-tf-resize-grip {
      position: sticky;
      float: right;
      bottom: 2px;
      width: 15px;
      height: 15px;
      margin-top: 2px;
      margin-right: -4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: nwse-resize;
      font-size: 10px;
      line-height: 1;
      opacity: 0.55;
      color: var(--theme-text-muted, #7d6b56);
      border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      border-bottom-right-radius: 4px;
      touch-action: none;
      user-select: none;
    }
    .aw-tf-resize-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #967238); }
    .aw-pop-head {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding-bottom: 6px; margin-bottom: 6px; cursor: move; user-select: none;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
    }
    .aw-mini-head { cursor: move; user-select: none; }
    .aw-pop-title {
      display: inline-flex; align-items: center; gap: 5px;
      font-weight: 800; font-size: calc(var(--aw-float-fs, 15px) + 1px); min-width: 0;
      color: var(--theme-text-primary, #2b2015);
    }
    .aw-pop-pills {
      display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0;
    }
    .aw-pop-pill {
      padding: 2px 7px; border-radius: 999px; font-size: calc(var(--aw-float-fs, 15px) - 3.5px); font-weight: 700;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
      background: var(--theme-surface-muted, rgba(160, 130, 90, 0.14));
      color: var(--theme-text-secondary, #5a4632);
      white-space: nowrap;
    }
    .aw-pop-pill--unlocked {
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 14%, transparent);
      border-color: color-mix(in srgb, var(--theme-primary-bg, #967238) 42%, transparent);
      color: var(--theme-primary-bg, #967238);
    }
    .aw-pop-pill--jump { cursor: pointer; }
    .aw-pop-pill--jump:hover { filter: brightness(1.08); }
    .aw-pop-body {
      font-size: var(--aw-float-fs, 15px); line-height: 1.65; white-space: pre-wrap;
      color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-pop-img-wrap {
      margin-top: 7px; border-radius: 7px; overflow: hidden; position: relative;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
      background: var(--theme-surface-muted, rgba(0, 0, 0, 0.08));
      cursor: pointer;
    }
    .aw-pop-img {
      display: block; width: 100%; max-height: 128px; object-fit: cover;
      transition: transform 0.22s ease;
    }
    .aw-pop-img-wrap:not(.aw-pop-img-wrap--creature):hover .aw-pop-img { transform: scale(1.03); }
    .aw-pop-img-wrap--creature { background: #f3ead9; }
    .aw-pop-img-wrap--creature .aw-pop-img--contain { object-fit: contain; max-height: 148px; transform: none; }
    .aw-pop-img-wrap--silhouette { cursor: default; }
    .aw-pop-img--silhouette { filter: brightness(0) drop-shadow(0 1px 2px rgba(255,255,255,0.22)); }
    .aw-pop-img-hint {
      position: absolute; right: 5px; bottom: 4px;
      padding: 1px 6px; border-radius: 999px; font-size: 9.5px;
      background: rgba(15, 18, 28, 0.68); color: #f8fafc;
      pointer-events: none;
    }
    .aw-pop-close {
      background: transparent; border: none; padding: 0 4px; cursor: pointer;
      color: var(--theme-text-muted, #7d6b56); font-size: 14px; line-height: 1;
    }
    #__aw_mini_codex__ {
      position: fixed;
      z-index: 99992;
      --aw-float-fs: 15px;
      width: min(var(--aw-mini-w, 460px), calc(100vw - 20px));
      height: min(var(--aw-mini-h, 360px), calc(100vh - 24px));
      display: none;
      flex-direction: column;
      border-radius: 11px;
      border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.58));
      background: var(--theme-card-bg, rgba(248, 241, 226, 0.98));
      color: var(--theme-text-primary, #2b2015);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif));
      font-size: calc(var(--aw-float-fs, 15px) - 1px);
      line-height: 1.6;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.36);
      backdrop-filter: blur(8px);
      overflow: hidden;
      box-sizing: border-box;
      pointer-events: auto;
    }
    .aw-mini-head {
      display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      padding: 7px 10px;
      border-bottom: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 70%, transparent);
    }
    .aw-mini-filters {
      display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
      padding: 6px 10px;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
    }
    .aw-mini-search {
      min-width: 110px; width: 130px; padding: 3px 7px; border-radius: 999px; font-size: 11px;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      background: var(--theme-window-bg, rgba(255,255,255,0.65));
      color: var(--theme-text-primary, #2b2015);
      outline: none;
    }
    .aw-mini-chip {
      padding: 2px 7px; border-radius: 999px; font-size: 10px; cursor: pointer;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
      background: transparent; color: var(--theme-text-secondary, #5a4632);
    }
    .aw-mini-chip--on {
      background: var(--theme-primary-bg, #967238); color: var(--theme-primary-text, #fffaf0);
      border-color: var(--theme-primary-bg, #967238); font-weight: 700;
    }
    .aw-mini-body {
      flex: 1; min-height: 0; display: flex; position: relative;
    }
    .aw-mini-body--stack { flex-direction: column; }
    .aw-mini-list {
      width: 38%; min-width: 124px; overflow-y: auto; padding: 6px;
      border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
    }
    .aw-mini-body--stack .aw-mini-list {
      width: 100%; max-height: 112px; border-right: none;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
    }
    .aw-mini-item {
      display: flex; align-items: center; justify-content: space-between; gap: 5px;
      padding: 5px 7px; margin-bottom: 4px; border-radius: 7px; cursor: pointer;
      font-size: 11px; color: var(--theme-text-primary, #2b2015);
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.08)) 60%, transparent);
    }
    .aw-mini-item:hover { background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.16)) 75%, transparent); }
    .aw-mini-item--sel {
      border-color: var(--theme-primary-bg, #967238);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--theme-primary-bg, #967238) 36%, transparent);
      font-weight: 700;
    }
    .aw-mini-item--locked { opacity: 0.72; }
    .aw-mini-detail {
      flex: 1; min-width: 0; overflow-y: auto; padding: 9px 12px 18px;
    }
    .aw-mj-meta {
      margin-top: 7px; padding: 6px 8px; border-radius: 8px; display: flex; flex-direction: column; gap: 3px;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.06)) 65%, transparent);
      font-size: 10.5px; line-height: 1.5; color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-mj-chip {
      display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 9.5px; font-weight: 700; margin-right: 4px;
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 13%, transparent);
      color: var(--theme-primary-bg, #967238);
    }
    .aw-mj-quote {
      margin-top: 7px; padding: 7px 9px; border-radius: 8px; font-style: italic; font-size: 11px; line-height: 1.6;
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 80%, transparent);
      border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #967238) 70%, transparent);
      color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-mj-sec {
      margin-top: 7px; padding: 6px 8px; border-radius: 8px; font-size: 11px; line-height: 1.62;
      border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-mj-hook {
      margin-top: 7px; padding: 6px 8px; border-radius: 8px; font-size: 10.8px; line-height: 1.58;
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 8%, transparent);
      border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #967238) 24%, transparent);
      color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-mj-lbl {
      font-size: 10px; font-weight: 800; letter-spacing: 0.4px;
      color: var(--theme-primary-bg, #967238); margin-bottom: 2px;
    }
    .aw-mini-detail--parchment {
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(190, 155, 100, 0.12)) 55%, transparent);
    }
    .aw-mini-detail--parchment .aw-mj-quote {
      border-left: 2px double var(--theme-primary-bg, #967238);
      border-right: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      border-radius: 2px; font-style: normal;
    }
    .aw-mini-detail--parchment .aw-mj-sec, .aw-mini-detail--parchment .aw-mj-meta {
      border-style: double; border-width: 3px; border-radius: 4px;
    }
    .aw-mj-scroll-div {
      text-align: center; font-size: 10px; letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0;
    }
    .aw-mj-table {
      width: 100%; border-collapse: collapse; margin-top: 7px; font-size: 10.5px;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
    }
    .aw-mj-table th, .aw-mj-table td {
      padding: 4px 6px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      vertical-align: top; text-align: left;
    }
    .aw-mj-table th {
      width: 68px; font-weight: 700; color: var(--theme-primary-bg, #967238);
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 8%, transparent);
    }
    .aw-mj-para {
      white-space: pre-wrap; line-height: 1.68; font-size: 11px; margin-top: 6px;
      padding: 7px 9px; border-radius: 6px;
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.08)) 65%, transparent);
    }
    .aw-mini-foot-grip {
      position: absolute; right: 5px; bottom: 5px; z-index: 3;
      width: 15px; height: 15px; display: flex; align-items: center; justify-content: center;
      cursor: nwse-resize; font-size: 10px; line-height: 1; opacity: 0.6;
      color: var(--theme-text-muted, #7d6b56);
      border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      border-bottom-right-radius: 4px; touch-action: none; user-select: none;
    }
    .aw-mini-foot-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #967238); }
    #__aw_lightbox__ {
      position: fixed; inset: 0; z-index: 99998;
      display: none; align-items: center; justify-content: center; flex-direction: column; gap: 10px;
      padding: 18px;
      background: rgba(8, 10, 18, 0.80);
      backdrop-filter: blur(5px);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif));
      pointer-events: auto;
    }
    .aw-lb-card {
      position: relative; max-width: min(92vw, 880px); max-height: 88vh;
      display: flex; flex-direction: column; align-items: center; gap: 8px;
      padding: 10px; border-radius: 12px;
      border: 1px solid var(--theme-card-border, rgba(214, 178, 114, 0.45));
      background: var(--theme-window-bg, var(--theme-card-bg, rgba(24, 22, 20, 0.94)));
      color: var(--theme-text-primary, #f5efe4);
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
    }
    .aw-lb-img {
      max-width: 100%; max-height: 76vh; object-fit: contain; border-radius: 8px; display: block;
    }
    .aw-lb-cap {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%;
      font-size: 12px; font-weight: 700; padding: 2px 4px;
    }
    .aw-lb-close {
      padding: 3px 9px; border-radius: 6px; cursor: pointer; font-size: 11.5px;
      border: 1px solid var(--theme-card-border, rgba(214, 178, 114, 0.45));
      background: transparent; color: var(--theme-text-primary, #f5efe4);
    }
  `;
  if (!prev) (doc.head || doc.documentElement).appendChild(st);
  return prev ? 'updated' : 'injected';
}

function debugDescribeElement(el) {
  return el ? {
    tag: String(el.tagName || '').slice(0, 80),
    id: String(el.id || '').slice(0, 100),
    class: String((typeof el.getAttribute === 'function' && el.getAttribute('class')) || '').slice(0, 160)
  } : null;
}

function debugDocHref(doc) {
  try { return String(doc.URL || (doc.location && doc.location.href) || '').slice(0, 512); }
  catch (e) { return ''; }
}

function debugSelectorCount(scope, selector) {
  if (!scope) return null;
  try { return scope.querySelectorAll(selector).length; }
  catch (e) { return null; }
}

function debugAlternativeStructures(doc) {
  const selectors = ['[mesid]', '.mes', '.chat-message', '[role="log"]', 'iframe', 'iframe:not([src]), iframe[srcdoc]'];
  const counts = Object.fromEntries(selectors.map(selector => [selector, debugSelectorCount(doc, selector)]));
  const shadow = { visitedElements: 0, openRoots: 0, mesTextCount: 0, samples: [], truncated: false };
  // Follow open roots and cap the walk independently of the size of the chat.
  const pending = [];
  let el = doc.documentElement;
  while (el && shadow.visitedElements < TF_DEBUG_SHADOW_LIMIT) {
    shadow.visitedElements++;
    const root = el.shadowRoot;
    if (root) {
      const mesTextCount = debugSelectorCount(root, '.mes_text');
      shadow.openRoots++;
      shadow.mesTextCount += mesTextCount || 0;
      if (shadow.samples.length < 5) shadow.samples.push({ host: debugDescribeElement(el), mesTextCount });
    }
    if (el.nextElementSibling) pending.push(el.nextElementSibling);
    if (root && root.firstElementChild) pending.push(root.firstElementChild);
    el = el.firstElementChild || pending.pop();
  }
  shadow.truncated = Boolean(el);
  return { href: debugDocHref(doc), selectors: counts, shadow };
}

function formatLegacyCreatureImage(entry) {
  if (!entry?.imageUrl) return '';
  return `<div class="aw-pop-img-wrap aw-pop-img-wrap--creature aw-pop-img-wrap--silhouette" data-aw-creature-image="1">
    <img class="aw-pop-img aw-pop-img--contain aw-pop-img--silhouette" src="${escTf(entry.imageUrl)}" alt="" aria-hidden="true" loading="lazy">
  </div>`;
}

function formatCreatureImage(entry, concealed, surface) {
  // Unrevealed cards expose no illustration URL, filename, alt text or zoom affordance.
  if (concealed) return '';
  const urls = publicTermImageUrls(entry);
  if (!urls.length) return '';
  const css = surface === 'popover' ? 'aw-pop-img' : 'aw-codex-img';
  return `<div class="${css}-wrap ${css}-wrap--creature" data-aw-creature-image="1" data-aw-creature-image-zoom="1" data-aw-image-urls="${escTf(JSON.stringify(urls))}" title="点击查看大图">
    <img class="${css} ${css}--contain" src="${escTf(urls[0])}" alt="${escTf(entry.name)}" loading="lazy">${surface === 'popover' ? '<span class="aw-pop-img-hint">点击看大图</span>' : ''}
  </div>`;
}

function formatFallbackImage(entry, concealed, extraClass = '') {
  if (concealed) return '';
  const urls = publicTermImageUrls(entry);
  if (!urls.length) return '';
  return `<div class="aw-pop-img-wrap ${extraClass}" data-aw-pop-zoom="1" data-aw-image-zoom="1" data-aw-image-urls="${escTf(JSON.stringify(urls))}" title="点击查看大图">
    <img class="aw-pop-img" src="${escTf(urls[0])}" alt="${escTf(entry.name)}" loading="lazy"><span class="aw-pop-img-hint">点击看大图</span>
  </div>`;
}

function bindImageFallback(container, entry, onOpen) {
  const wrap = container?.querySelector('[data-aw-pop-zoom]') || container?.querySelector('[data-aw-creature-image]') || container?.querySelector('[data-aw-image-urls]');
  // Some host/test DOMs flatten generated HTML; do not require img to be a descendant of wrap.
  const img = wrap?.querySelector('img') || container?.querySelector('.aw-pop-img');
  if (!wrap || !img) return () => {};
  let urls = [];
  try { urls = JSON.parse(wrap.getAttribute('data-aw-image-urls') || '[]'); } catch (error) { /* invalid markup */ }
  if (!Array.isArray(urls) || !urls.length) urls = publicTermImageUrls(entry);
  let index = Math.max(0, urls.indexOf(img.getAttribute('src')));
  const open = () => {
    const url = urls[index] || img.getAttribute('src');
    if (url && typeof onOpen === 'function') onOpen(url);
  };
  img.onerror = () => {
    index++;
    if (index < urls.length) img.src = urls[index];
    else wrap.remove();
  };
  if (wrap.getAttribute('data-aw-creature-image-zoom') === '1' || wrap.getAttribute('data-aw-image-zoom') === '1' || wrap.getAttribute('data-aw-pop-zoom') === '1') wrap.onclick = ev => {
    ev.stopPropagation();
    open();
  };
  return () => { img.onerror = null; wrap.onclick = null; };
}

function bindCreatureImage(container, entry, doc, subtitle, onLightbox) {
  const wrap = container.querySelector('[data-aw-creature-image]');
  if (!wrap) return;
  bindImageFallback(container, entry, url => {
    const lightbox = openImageLightbox(doc, url, entry.name, subtitle);
    lightbox?.setAttribute?.('data-aw-creature-lightbox', entry.codexId);
    onLightbox?.(lightbox);
  });
}

function openImageLightbox(doc, imageUrl, title, subtitle) {
  if (!doc || !imageUrl) return null;
  ensureTextFloatStyles(doc);
  return openAwImageLightbox(doc, imageUrl, title, subtitle);
}

// Frontend-only public term projection. Raw DTOs never become hidden search text.
const PUBLIC_DOMAINS = Object.freeze(['weather', 'phenology', 'monster', 'plant', 'material']);
const PUBLIC_DOMAIN_LABELS = Object.freeze({ weather: '天象', phenology: '现象', monster: '魔物', plant: '植物', material: '材料' });

function publicTermArray(value) { return Array.isArray(value) ? value : []; }
function publicTermId(entry) { return String(entry?.codexId ?? entry?.id ?? entry?.w3Id ?? entry?.sourceKey ?? entry?.name ?? ''); }
function publicTermCodexState(api, domain) {
  if (!api?.codex?.getDomainCodex) return {};
  try { return api.codex.getDomainCodex(domain) || {}; } catch (error) { return {}; }
}
function publicTermEvaluatedState(api, domain, legacy) {
  try { return api?.domains?.getEvaluatedState?.(domain) || legacy?.() || {}; } catch (error) { return {}; }
}
function publicTermUnlocked(codex, entry, domain, state) {
  const name = entry?.name, id = publicTermId(entry);
  if (domain === 'monster') return Boolean(codex.unlocked?.[id] || codex.unlocked?.[name] || state.unlocked?.[id] || state.unlocked?.[name]);
  if (codex.unlocked?.[name] != null || codex.unlocked?.[id] != null) return Boolean(codex.unlocked[name] || codex.unlocked[id]);
  const pickedIds = publicTermArray(state?.pickedIds);
  const picked = publicTermArray(state?.picked).map(row => row?.id || row?.codexId || row?.entryId || row?.name);
  const seen = publicTermArray(codex.seen).concat(publicTermArray(codex.records).map(row => row?.entryId || row?.id));
  const current = publicTermArray(state?.all).concat(publicTermArray(state?.candidates)).filter(row => row?.picked || row?.selected)
    .map(row => row?.id || row?.entryId || row?.entry?.id || row?.entry?.name);
  return [id, name].some(key => key && (pickedIds.includes(key) || picked.includes(key) || seen.includes(key) || current.includes(key)));
}
function publicTermCreatureLights(codex, state, entry) {
  const light = codex.fragmentLights?.[publicTermId(entry)] || state.fragmentLights?.[publicTermId(entry)] || {};
  const manual = light.manual && typeof light.manual === 'object' ? light.manual : {};
  const encounter = light.encounter && typeof light.encounter === 'object' ? light.encounter : {};
  return { manual, encounter, keys: new Set([...Object.keys(manual), ...Object.keys(encounter)]) };
}
function publicTermVisibleFragments(entry, lights, unlocked) {
  return unlocked ? publicTermArray(entry?.fragments).filter(fragment => lights.keys.has(fragment.key)) : [];
}
function publicTermImageUrls(entry) {
  const values = publicTermArray(entry?.imageUrls).concat(entry?.imageUrl || []);
  return [...new Set(values.map(value => String(value || '').trim()).filter(value => /^https?:\/\/[^\s"'<>]+$/i.test(value)))];
}
function publicTermSearchText(entry, domain, unlocked, fragments) {
  if (!unlocked) return '';
  const values = domain === 'monster'
    ? [entry.name, ...fragments.map(fragment => fragment.label), ...fragments.map(fragment => fragment.name)]
    : [entry.name, entry.category, entry.categoryLabel, entry.severityLabel, entry.grade, entry.classification,
      entry.summary, entry.hook, entry.appearance, entry.usage, entry.travelerNote,
      entry.fields?.['景象'], entry.fields?.['核心定义'], entry.fields?.['外观特征'], entry.fields?.['特性与用途']];
  return values.filter(value => typeof value === 'string' && value.trim()).join('\n');
}
function buildPublicTermIndex({ api, catalogs = {}, legacy = {} } = {}) {
  const rows = [];
  const add = (entry, domain, backendDomain, state) => {
    if (!entry || typeof entry.name !== 'string' || !entry.name.trim() || entry.disabled || (entry.role && entry.role !== 'entry')) return;
    const codex = domain === 'weather' && !api?.codex?.getDomainCodex && legacy.weatherCodex
      ? legacy.weatherCodex() : publicTermCodexState(api, backendDomain);
    const unlocked = publicTermUnlocked(codex, entry, domain, state);
    const lights = domain === 'monster' ? publicTermCreatureLights(codex, state, entry) : { manual: {}, encounter: {}, keys: new Set() };
    const fragments = publicTermVisibleFragments(entry, lights, unlocked);
    rows.push({ domain, backendDomain, entry, codex, state, unlocked, lights, fragments,
      imageUrls: publicTermImageUrls(entry), searchText: publicTermSearchText(entry, domain, unlocked, fragments) });
  };
  const weather = catalogs.weather || legacy.weather?.(), phenology = catalogs.phenology || legacy.phenology?.();
  const creature = catalogs.creature || legacy.creature?.(), material = catalogs.material || legacy.material?.();
  const weatherState = publicTermEvaluatedState(api, 'weather');
  const phenologyState = publicTermEvaluatedState(api, 'phenology', legacy.phenologyState);
  const creatureState = publicTermEvaluatedState(api, 'creature', legacy.creatureState);
  const materialState = publicTermEvaluatedState(api, 'material');
  for (const entry of publicTermArray(weather?.all ?? weather?.enabled)) add(entry, 'weather', 'weather', weatherState);
  for (const entry of publicTermArray(phenology?.all ?? phenology?.enabled)) add(entry, 'phenology', 'phenology', phenologyState);
  for (const entry of publicTermArray(creature?.all ?? creature?.entries)) {
    if (entry.subkind === 'plant' || entry.subdomain === 'plant' || entry.domain === 'plant') add(entry, 'plant', 'material', materialState);
    else add(entry, 'monster', 'creature', creatureState);
  }
  for (const entry of publicTermArray(material?.all ?? material?.enabled)) {
    if (entry.subkind === 'plant' || entry.domain === 'creature') {
      if (!rows.some(row => row.domain === 'plant' && publicTermId(row.entry) === publicTermId(entry))) add(entry, 'plant', 'material', materialState);
    } else add(entry, 'material', 'material', materialState);
  }
  rows.sort((a, b) => b.entry.name.length - a.entry.name.length || PUBLIC_DOMAINS.indexOf(a.domain) - PUBLIC_DOMAINS.indexOf(b.domain));
  const byName = new Map();
  for (const row of rows) {
    const list = byName.get(row.entry.name) || [];
    if (!list.some(item => item.domain === row.domain && publicTermId(item.entry) === publicTermId(row.entry))) list.push(row);
    byName.set(row.entry.name, list);
  }
  return { rows, byName, domains: PUBLIC_DOMAINS, labels: PUBLIC_DOMAIN_LABELS };
}
function findPublicTermRows(index, name, domain) {
  const rows = index?.byName?.get?.(name) || [];
  if (!domain) return rows[0] ? [rows[0]] : [];
  const aliases = domain === 'creature' ? ['monster', 'plant'] : domain === 'phenomena' ? ['phenology'] : [domain];
  const exact = rows.find(row => aliases.includes(row.domain));
  return exact ? [exact] : [];
}
function publicTermLabel(row) {
  if (!row || !row.entry) return '';
  const name = String(row.entry.name || '');
  const cleanMacro = (raw, fallback) => (typeof normalizeMacroCategory === 'function'
    ? normalizeMacroCategory(raw, name, fallback)
    : (String(raw || '').split(/\s*[-－—~～·/／|｜]\s*/)[0].trim() || fallback));
  if (row.domain === 'monster') return row.unlocked ? (row.entry.category || '魔物') : cleanMacro(row.entry.category, '魔物');
  if (row.domain === 'plant' || row.domain === 'material') return PUBLIC_DOMAIN_LABELS[row.domain];
  if (row.domain === 'phenology') {
    const rawCat = row.entry.categoryLabel || row.entry.category || '现象';
    return row.unlocked ? rawCat : cleanMacro(rawCat, '现象');
  }
  return TF_TIER_LABELS[row.entry.tier] || row.entry.tierLabel || cleanMacro(row.entry.tier, '天象');
}

function createTextFloatController(host, options) {
  const opts = options || {};
  const TF = {
    doc: null,
    chatRoot: null,
    observer: null,
    popover: null,
    miniCodex: null,
    miniOpen: false,
    miniSelectedName: '',
    miniUnlockHintName: '',
    miniFilterTier: 'all',
    miniFilterStatus: 'all',
    miniSearch: '',
    miniBrowseAll: false,
    activeTermEl: null,
    activeName: '',
    activeFromClick: false,
    activeCreatureProgress: null,
    activeDomain: '',
    activePublicSignature: '',
    miniDomain: 'weather',
    publicIndex: null,
    creatureLightbox: null,
    closeTimer: null,
    scanTimer: null,
    pollTimer: null,
    mutating: false,
    resizing: false,
    destroyed: false,
    lastCatSig: '',
    compiledNames: [],
    docBound: false,
    prefs: {
      popWidth: 268,
      popMaxHeight: 0,
      miniWidth: 460,
      miniHeight: 360,
      fontSize: 15
    }
  };

  const debug = { discovery: null, style: null, observer: null, scan: null, click: null };
  let debugDiscoveryKey = '';
  let debugHadTarget = false;
  let debugMatcherVersion = 0;
  let debugLastScanState = '';
  let debugLastScanDetail = '';
  let debugLastScanLogAt = 0;
  let debugPopoverPosition = null;

  function debugLog(event, value, level = 'debug') {
    if (typeof console === 'undefined') return;
    const log = console[level] || console.log;
    if (typeof log === 'function') log.call(console, TF_DEBUG_PREFIX, event, value);
  }

  function getDebugReport() {
    return JSON.parse(JSON.stringify(debug));
  }

  function getDiagSnapshot() {
    const dbg = getDebugReport();
    return {
      docFound: Boolean(dbg && dbg.style),
      debug: dbg
    };
  }

  function readSharedPrefs() {
    const p = opts.api?.store?.getPrefs?.();
    return (p && typeof p === 'object') ? p : {};
  }

  function getWeatherCatalog() {
    return opts.api?.domains?.getCatalog?.('weather') || (typeof opts.getCatalog === 'function' ? opts.getCatalog() : null);
  }

  function getWeatherCodex() {
    return opts.api?.codex?.getDomainCodex?.('weather') || (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
  }

  function getIconMode() {
    const p = readSharedPrefs();
    if (typeof p.iconMode === 'string' && p.iconMode) return p.iconMode;
    return typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
  }

  function getCodexEnabled() {
    const p = readSharedPrefs();
    if (typeof p.modCodexEntry === 'boolean') return p.modCodexEntry;
    return typeof opts.getCodexEnabled === 'function' ? Boolean(opts.getCodexEnabled()) : true;
  }

  function getWeatherBracket() {
    const p = readSharedPrefs();
    if (typeof p.weatherBracket === 'string' && p.weatherBracket) return p.weatherBracket;
    return typeof opts.getWeatherBracket === 'function'
      ? (opts.getWeatherBracket() || DEFAULT_WEATHER_BRACKET)
      : DEFAULT_WEATHER_BRACKET;
  }

  function ensureStyle(targetChanged = false) {
    const doc = TF.doc;
    const action = ensureTextFloatStyles(doc);
    const style = doc.getElementById(TF_STYLE_ID);
    const parent = style && (style.parentElement || style.parentNode);
    const previous = debug.style;
    const snapshot = {
      id: TF_STYLE_ID,
      version: TF_STYLE_VER,
      href: debugDocHref(doc),
      isSameAsScriptDoc: typeof document !== 'undefined' && doc === document,
      parent: debugDescribeElement(parent),
      inHead: Boolean(parent && parent === doc.head)
    };
    if (targetChanged || action !== 'reused' || !previous ||
        Object.keys(snapshot).some(key => JSON.stringify(snapshot[key]) !== JSON.stringify(previous[key]))) {
      debug.style = { ...snapshot, action };
      debugLog('ensureStyle', debug.style);
    }
  }

  function getTfStorage() {
    try {
      if (host && host.localStorage && typeof host.localStorage.getItem === 'function') return host.localStorage;
      if (TF.doc && TF.doc.defaultView && TF.doc.defaultView.localStorage) return TF.doc.defaultView.localStorage;
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (e) { /* ignore */ }
    return null;
  }

  function clampFontSize(v) {
    const n = Number(v);
    if (!isFinite(n)) return 15;
    return Math.max(12, Math.min(22, Math.round(n)));
  }

  function resolveFontSize() {
    const p = readSharedPrefs();
    if (p.textFloatFontSize != null && isFinite(Number(p.textFloatFontSize))) {
      return clampFontSize(p.textFloatFontSize);
    }
    if (typeof opts.getFontSize === 'function') {
      const ext = opts.getFontSize();
      if (ext != null && isFinite(Number(ext))) return clampFontSize(ext);
    }
    return clampFontSize(TF.prefs.fontSize || 15);
  }

  function loadTfPrefs() {
    try {
      const shared = readSharedPrefs();
      if (shared.textFloatFontSize != null && isFinite(Number(shared.textFloatFontSize))) {
        TF.prefs.fontSize = clampFontSize(shared.textFloatFontSize);
      }
      const st = getTfStorage();
      if (!st) return;
      const raw = st.getItem(TF_PREFS_KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (!o || typeof o !== 'object') return;
      if (typeof o.popWidth === 'number' && isFinite(o.popWidth)) {
        TF.prefs.popWidth = Math.max(210, Math.min(560, Math.round(o.popWidth)));
      }
      if (typeof o.popMaxHeight === 'number' && isFinite(o.popMaxHeight)) {
        TF.prefs.popMaxHeight = o.popMaxHeight <= 0 ? 0 : Math.max(120, Math.min(560, Math.round(o.popMaxHeight)));
      }
      if (typeof o.miniWidth === 'number' && isFinite(o.miniWidth)) {
        TF.prefs.miniWidth = Math.max(280, Math.min(760, Math.round(o.miniWidth)));
      }
      if (typeof o.miniHeight === 'number' && isFinite(o.miniHeight)) {
        TF.prefs.miniHeight = Math.max(220, Math.min(620, Math.round(o.miniHeight)));
      }
      if (typeof o.fontSize === 'number' && isFinite(o.fontSize)) {
        TF.prefs.fontSize = clampFontSize(o.fontSize);
      }
    } catch (e) { /* ignore */ }
  }

  function saveTfPrefs() {
    try {
      const st = getTfStorage();
      if (!st) return;
      st.setItem(TF_PREFS_KEY, JSON.stringify(TF.prefs));
    } catch (e) { /* ignore */ }
  }

  function applySizeVars(el, kind) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
    const fs = resolveFontSize();
    el.style.setProperty('--aw-float-fs', fs + 'px');
    if (kind === 'pop') {
      el.style.setProperty('--aw-pop-w', TF.prefs.popWidth + 'px');
      el.style.setProperty('--aw-pop-mh', TF.prefs.popMaxHeight > 0 ? TF.prefs.popMaxHeight + 'px' : '300px');
    } else if (kind === 'mini') {
      el.style.setProperty('--aw-mini-w', TF.prefs.miniWidth + 'px');
      el.style.setProperty('--aw-mini-h', TF.prefs.miniHeight + 'px');
    }
  }

  function setFontSize(nextFs) {
    TF.prefs.fontSize = clampFontSize(nextFs);
    saveTfPrefs();
    if (TF.popover) applySizeVars(TF.popover, 'pop');
    if (TF.miniCodex) applySizeVars(TF.miniCodex, 'mini');
    return TF.prefs.fontSize;
  }

  function wireCornerResize(gripEl, boxEl, kind) {
    if (!gripEl || !boxEl || !TF.doc) return;
    wireBoxCornerResize(TF.doc, boxEl, gripEl, {
      host,
      minW: kind === 'mini' ? 280 : 210,
      maxW: kind === 'mini' ? 760 : 560,
      minH: kind === 'mini' ? 220 : 120,
      maxH: kind === 'mini' ? 620 : 560,
      getSize: () => (kind === 'mini'
        ? { width: TF.prefs.miniWidth, height: TF.prefs.miniHeight }
        : { width: TF.prefs.popWidth, height: TF.prefs.popMaxHeight || 180 }),
      onStart: () => { cancelCloseTimer(); TF.resizing = true; },
      onResize: (w, h) => {
        if (kind === 'pop') {
          TF.prefs.popWidth = w;
          TF.prefs.popMaxHeight = h;
        } else {
          TF.prefs.miniWidth = w;
          TF.prefs.miniHeight = h;
          const bodyEl = boxEl.querySelector ? boxEl.querySelector('.aw-mini-body') : null;
          if (bodyEl && bodyEl.classList) {
            if (TF.prefs.miniWidth < 370) bodyEl.classList.add('aw-mini-body--stack');
            else bodyEl.classList.remove('aw-mini-body--stack');
          }
        }
        applySizeVars(boxEl, kind);
      },
      onEnd: () => { TF.resizing = false; saveTfPrefs(); }
    });
  }

  function isEnabled() {
    const p = readSharedPrefs();
    if (typeof p.modTextFloat === 'boolean') return p.modTextFloat;
    return typeof opts.getEnabled === 'function' ? Boolean(opts.getEnabled()) : true;
  }

  function findChatDoc() {
    const wins = [];
    const seen = new Set();
    const skipped = new Set();
    let readableDocCount = 0;
    let found = null;
    const documents = [];
    const probeDocs = [];
    const pushW = w => {
      if (w && !seen.has(w)) {
        seen.add(w);
        wins.push(w);
      }
    };
    try { if (host.top) pushW(host.top); } catch (e) { skipped.add(host); }
    pushW(host);
    for (let i = 0; i < wins.length && i < 30; i++) {
      const w = wins[i];
      try {
        const fr = w.frames;
        if (!fr) continue;
        for (let k = 0; k < fr.length && k < 30; k++) pushW(fr[k]);
      } catch (e) { skipped.add(w); }
    }
    const scriptDoc = typeof document !== 'undefined' ? document : null;
    let selectedDoc = null;
    for (const w of wins) {
      try {
        const doc = w.document;
        if (!doc) continue;
        const chatEl = doc.querySelector('#chat');
        const mesEl = !found && !chatEl && doc.querySelector('.mes_text');
        readableDocCount++;
        const isSelected = !found && Boolean(chatEl || mesEl);
        const capture = documents.length < TF_DEBUG_DOC_LIMIT;
        const info = capture || isSelected ? {
          href: debugDocHref(doc),
          hasChatEl: Boolean(chatEl),
          mesTextCount: debugSelectorCount(doc, '.mes_text'),
          isSameAsScriptDoc: doc === scriptDoc
        } : null;
        if (capture) documents.push(info);
        if (probeDocs.length < 3 && !probeDocs.includes(doc)) probeDocs.push(doc);
        if (isSelected) {
          found = { doc, root: chatEl || doc.body || doc.documentElement };
          selectedDoc = info;
        }
      } catch (e) { skipped.add(w); }
    }
    const snapshot = {
      windowCount: wins.length,
      skippedWindowCount: skipped.size,
      readableDocCount,
      omittedDocCount: readableDocCount - documents.length,
      documents,
      selectedDoc,
      chatRoot: debugDescribeElement(found && found.root),
      error: found ? null : '未能定位到任何 #chat 或 .mes_text'
    };
    if (!found) {
      if (scriptDoc && !probeDocs.includes(scriptDoc)) probeDocs[2] = scriptDoc;
      snapshot.alternatives = probeDocs.filter(Boolean).map(debugAlternativeStructures);
    }
    const key = JSON.stringify(snapshot);
    const targetChanged = found && (!debugHadTarget || TF.doc !== found.doc || TF.chatRoot !== found.root);
    if (targetChanged || (!found && debugDiscoveryKey !== key)) {
      debugLog('findChatDoc', snapshot, found ? 'debug' : 'error');
    }
    debug.discovery = snapshot;
    debugDiscoveryKey = key;
    debugHadTarget = Boolean(found);
    return found;
  }

  function getEnabledCreatureState() {
    const state = opts.api?.domains?.getEvaluatedState?.('creature')
      || (typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null);
    return state && state.enabled ? state : null;
  }

  function buildCatalogMatcher() {
    const get = id => opts.api?.domains?.getCatalog?.(id);
    const index = buildPublicTermIndex({ api: opts.api, catalogs: {
      weather: get('weather') || getWeatherCatalog(), phenology: get('phenology'),
      creature: get('creature'), material: get('material')
    }, legacy: { weather: getWeatherCatalog, weatherCodex: getWeatherCodex,
      creature: () => ({ entries: getEnabledCreatureState()?.entries || [] }), creatureState: getEnabledCreatureState } });
    TF.publicIndex = index;
    const bracket = parseBracketPair(getWeatherBracket());
    const names = [...index.byName.keys()].filter(name => name.length >= 2);
    const visibility = index.rows.map(row => [row.domain, publicTermId(row.entry), row.unlocked, row.fragments.map(item => item.key)]);
    const sig = JSON.stringify([bracket.raw, names, visibility]);
    const changed = sig !== TF.lastCatSig;
    if (changed) {
      TF.lastCatSig = sig;
      TF.compiledNames = names;
      debugMatcherVersion++;
    }
    return { sig, changed, names: TF.compiledNames, index, bracket, enabledCount: index.rows.length };
  }

  function unwrapContainer(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const spans = Array.from(root.querySelectorAll('.aw-lore-term'));
    if (!spans.length) return;
    const doc = root.ownerDocument || TF.doc;
    TF.mutating = true;
    try {
      for (const sp of spans) {
        const parent = sp.parentNode || sp.parentElement;
        if (!parent || !doc || typeof doc.createTextNode !== 'function') continue;
        const txt = doc.createTextNode(sp.textContent || '');
        if (typeof parent.replaceChild === 'function') {
          parent.replaceChild(txt, sp);
        } else if (typeof sp.remove === 'function') {
          parent.insertBefore(txt, sp);
          sp.remove();
        }
        if (typeof parent.normalize === 'function') parent.normalize();
      }
    } finally {
      TF.mutating = false;
    }
  }

  function closeMiniCodex() {
    TF.miniOpen = false;
    if (TF.miniCodex) TF.miniCodex.style.display = 'none';
  }

  function clearAllHighlights() {
    const messages = new Set();
    for (const scope of [TF.chatRoot, TF.doc]) {
      if (!scope || typeof scope.querySelectorAll !== 'function') continue;
      for (const el of scope.querySelectorAll('.mes_text')) messages.add(el);
    }
    for (const el of messages) {
      delete el._awLoreSig;
      unwrapContainer(el);
    }
    closeMiniCodex();
    hidePopover(true);
    if (TF.doc) {
      const lb = TF.doc.getElementById('__aw_lightbox__');
      if (lb) lb.style.display = 'none';
    }
  }

  function cancelCloseTimer() {
    if (TF.closeTimer) {
      clearTimeout(TF.closeTimer);
      TF.closeTimer = null;
    }
  }

  function scheduleClosePopover() {
    if (TF.resizing || TF.dragging || TF.miniOpen) return;
    cancelCloseTimer();
    TF.closeTimer = setTimeout(() => {
      if (TF.resizing || TF.dragging || TF.miniOpen) return;
      hidePopover(true);
    }, 180);
  }

  function wireFloatingDrag(handleEl, boxEl) {
    const doc = TF.doc;
    if (!handleEl || !boxEl || !doc) return;
    const Win = doc.defaultView || host;
    const isInteractive = target => {
      let cur = target;
      while (cur && cur !== handleEl && cur !== boxEl) {
        const tag = String(cur.tagName || '').toUpperCase();
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'A') return true;
        if (cur.getAttribute && (cur.getAttribute('data-aw-pop-jump') || cur.getAttribute('data-aw-pop-close') || cur.getAttribute('data-aw-mc-act') || cur.getAttribute('data-aw-mc-domain') || cur.getAttribute('data-aw-tf-resize'))) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    };
    const readPt = ev => {
      if (ev?.touches?.[0]) return { x: Number(ev.touches[0].clientX) || 0, y: Number(ev.touches[0].clientY) || 0 };
      if (ev?.changedTouches?.[0]) return { x: Number(ev.changedTouches[0].clientX) || 0, y: Number(ev.changedTouches[0].clientY) || 0 };
      return { x: Number(ev?.clientX) || 0, y: Number(ev?.clientY) || 0 };
    };
    const startDrag = ev => {
      if (ev && ev.button != null && ev.button !== 0) return;
      if (ev && isInteractive(ev.target)) return;
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.preventDefault) ev.preventDefault();
      cancelCloseTimer();
      const pt0 = readPt(ev);
      const rect = typeof boxEl.getBoundingClientRect === 'function' ? boxEl.getBoundingClientRect() : null;
      const startLeft = (rect && rect.width > 0) ? rect.left : (parseFloat(boxEl.style.left) || 10);
      const startTop = (rect && rect.height > 0) ? rect.top : (parseFloat(boxEl.style.top) || 10);
      const boxW = (rect && rect.width > 0) ? rect.width : (boxEl.offsetWidth || 268);
      const boxH = (rect && rect.height > 0) ? rect.height : (boxEl.offsetHeight || 160);
      TF.dragging = true;
      const onMove = mv => {
        const pt = readPt(mv);
        const vw = (Win && Win.innerWidth) || 960;
        const vh = (Win && Win.innerHeight) || 720;
        const nextL = Math.round(Math.max(6, Math.min(Math.max(6, vw - boxW - 6), startLeft + (pt.x - pt0.x))));
        const nextT = Math.round(Math.max(6, Math.min(Math.max(6, vh - boxH - 6), startTop + (pt.y - pt0.y))));
        boxEl.style.left = `${nextL}px`;
        boxEl.style.top = `${nextT}px`;
        boxEl.style.right = 'auto';
        boxEl.style.bottom = 'auto';
        if (boxEl === TF.popover) {
          debugPopoverPosition = Object.assign({}, debugPopoverPosition || {}, { left: nextL, top: nextT });
        }
      };
      const onUp = () => {
        TF.dragging = false;
        doc.removeEventListener('pointermove', onMove, true);
        doc.removeEventListener('pointerup', onUp, true);
        doc.removeEventListener('mousemove', onMove, true);
        doc.removeEventListener('mouseup', onUp, true);
        doc.removeEventListener('touchmove', onMove, true);
        doc.removeEventListener('touchend', onUp, true);
      };
      doc.addEventListener('pointermove', onMove, true);
      doc.addEventListener('pointerup', onUp, true);
      doc.addEventListener('mousemove', onMove, true);
      doc.addEventListener('mouseup', onUp, true);
      doc.addEventListener('touchmove', onMove, { capture: true, passive: false });
      doc.addEventListener('touchend', onUp, true);
    };
    handleEl.onpointerdown = startDrag;
    handleEl.onmousedown = startDrag;
    handleEl.ontouchstart = startDrag;
  }

  function hidePopover(immediate) {
    if (!immediate) {
      scheduleClosePopover();
      return;
    }
    cancelCloseTimer();
    if (TF.popover) {
      TF.popover.style.display = 'none';
      if (TF.activeCreatureProgress) TF.popover.innerHTML = '';
    }
    TF.activeTermEl = null;
    TF.activeName = '';
    TF.activeFromClick = false;
    TF.activeDomain = '';
    TF.activePublicSignature = '';
    TF.activeCreatureProgress = null;
  }

  function positionPopover(termEl) {
    const pop = TF.popover;
    const doc = TF.doc;
    if (!pop || !termEl || !doc) return;
    const Win = doc.defaultView || host;
    const vw = (Win && Win.innerWidth) || 960;
    const vh = (Win && Win.innerHeight) || 720;
    const rect = typeof termEl.getBoundingClientRect === 'function'
      ? termEl.getBoundingClientRect()
      : { left: 100, top: 100, right: 160, bottom: 120, width: 60, height: 20 };

    const popW = Math.min(TF.prefs.popWidth || 268, vw - 20);
    const popH = (pop.offsetHeight && pop.offsetHeight > 20) ? pop.offsetHeight : 140;

    let left = rect.left;
    if (left + popW > vw - 10) left = Math.max(10, vw - popW - 10);
    if (left < 10) left = 10;

    let top = rect.bottom + 6;
    if (top + popH > vh - 10 && rect.top - popH - 6 >= 10) {
      top = rect.top - popH - 6;
    } else if (top + popH > vh - 10) {
      top = Math.max(10, vh - popH - 10);
    }

    const roundedLeft = Math.round(left);
    const roundedTop = Math.round(top);
    pop.style.left = roundedLeft + 'px';
    pop.style.top = roundedTop + 'px';
    debugPopoverPosition = {
      left: roundedLeft,
      top: roundedTop,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
    };
  }

  function positionMiniCodex(anchorEl) {
    const mc = TF.miniCodex;
    const doc = TF.doc;
    if (!mc || !doc) return;
    const Win = doc.defaultView || host;
    const vw = (Win && Win.innerWidth) || 960;
    const vh = (Win && Win.innerHeight) || 720;
    const mcW = Math.min(TF.prefs.miniWidth || 460, vw - 20);
    const mcH = Math.min(TF.prefs.miniHeight || 360, vh - 24);
    const refEl = (TF.popover && TF.popover.style.display === 'block' && TF.popover) || anchorEl;
    const rect = (refEl && typeof refEl.getBoundingClientRect === 'function')
      ? refEl.getBoundingClientRect()
      : { left: 40, right: 300, top: 80, bottom: 200 };

    let left = rect.right + 10;
    if (left + mcW > vw - 10) {
      left = rect.left - mcW - 10;
    }
    if (left < 10) {
      left = Math.max(10, Math.round((vw - mcW) / 2));
    }

    let top = rect.top;
    if (top + mcH > vh - 12) top = Math.max(12, vh - mcH - 12);
    if (top < 12) top = 12;

    mc.style.left = Math.round(left) + 'px';
    mc.style.top = Math.round(top) + 'px';
  }

  function getActiveCodexTheme() {
    try {
      const shared = readSharedPrefs();
      const stTheme = shared.codexTheme;
      if (stTheme === 'journal' || stTheme === 'parchment' || stTheme === 'archive' || stTheme === 'minimal') return stTheme;
      if (typeof opts.getCodexTheme === 'function') {
        const t = opts.getCodexTheme();
        if (t === 'journal' || t === 'parchment' || t === 'archive' || t === 'minimal') return t;
      }
    } catch (e) { /* ignore */ }
    return 'journal';
  }

  function findThemeSourceEl() {
    const tryDoc = d => {
      try {
        if (!d || !d.defaultView || typeof d.defaultView.getComputedStyle !== 'function') return null;
        const m = d.querySelector && d.querySelector('[data-page="map"]');
        if (m) return { win: d.defaultView, el: m };
        const cand = d.body || d.documentElement;
        if (cand && d.defaultView.getComputedStyle(cand).getPropertyValue('--theme-primary-bg').trim()) {
          return { win: d.defaultView, el: cand };
        }
      } catch (e) { /* ignore */ }
      return null;
    };
    const explicitDoc = typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : null;
    const hit1 = tryDoc(explicitDoc);
    if (hit1) return hit1;
    try {
      const topW = host.top || host;
      const hitTop = tryDoc(topW && topW.document);
      if (hitTop) return hitTop;
      const fr = topW && topW.frames;
      if (fr) {
        for (let i = 0; i < fr.length && i < 30; i++) {
          const hitFr = tryDoc(fr[i] && fr[i].document);
          if (hitFr) return hitFr;
        }
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function syncThemeVarsTo(el) {
    if (!el) return;
    syncThemeVariablesTo(el, typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : TF.doc, host);
  }

  function ensurePopover() {
    const doc = TF.doc;
    if (!doc) return null;
    if (TF.popover && TF.popover.isConnected) return TF.popover;
    let pop = doc.getElementById('__aw_text_popover__');
    if (!pop) {
      pop = doc.createElement('div');
      pop.id = '__aw_text_popover__';
      pop.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(pop);
    }
    pop.onmouseenter = () => cancelCloseTimer();
    pop.onmouseleave = () => scheduleClosePopover();
    pop.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    };
    TF.popover = pop;
    return pop;
  }

  function formatMiniDetailHtml(row, isRevealed, iconMode) {
    if (!row) return '<div style="opacity:0.7">未找到匹配条目。</div>';
    const { entry, domain, unlocked, lights, fragments, codex } = row;
    const domainLabel = row.domain === 'weather' ? (TF_TIER_LABELS[entry.tier] || '天象') :
      row.domain === 'phenology' ? (entry.categoryLabel || '现象') : publicTermLabel(row);
    if (!isRevealed) {
      return `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        ${domain === 'weather' ? renderWeatherIcon('cloudy', iconMode, 16) : ''}
        <b style="font-size:12.5px">??? · 未知${escTf(domainLabel)}</b>
        <span class="aw-pop-pill">未解锁</span>
      </div><div class="aw-mj-hook"><div class="aw-mj-lbl">探索提示</div><div>在故事中遭遇或采集后点亮收录；未点亮条目的名称与档案不会参与搜索。</div></div>`;
    }
    let h = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      ${domain === 'weather' ? renderWeatherIcon(entry.iconKey, iconMode, 16) : ''}
      <b style="font-size:13.5px">${escTf(entry.name)}</b>
      <span class="aw-pop-pill">${escTf(domainLabel)}</span>
      <span class="aw-pop-pill ${unlocked ? 'aw-pop-pill--unlocked' : ''}">${unlocked ? '已收录' : '临时全览'}</span>
    </div>`;
    const unlockInfo = domain === 'monster' ? codex.unlocked?.[publicTermId(entry)] : codex.unlocked?.[entry.name];
    if (unlocked && (unlockInfo?.firstAt || unlockInfo?.region)) {
      h += `<div style="font-size:10px;opacity:0.75;margin-top:4px">★ 首次收录：${escTf(unlockInfo.region || '阿斯塔利亚')} · ${escStamp(unlockInfo.firstAt || '')}</div>`;
    }
    if (domain === 'weather') {
      const regNames = (entry.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
      const regionHint = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '') || '待探索');
      const monthHint = entry.months && entry.months.length ? `${entry.months.join('/')}月` : '全年皆可';
      h += `<div style="font-size:10px;opacity:0.75;margin-top:4px">收录范围：${escTf(regionHint)} ｜ 时令窗口：${escTf(monthHint)}</div>`;
    }
    h += formatFallbackImage(entry, false, domain === 'monster' ? 'aw-pop-img-wrap--creature' : '');
    if (domain === 'monster') {
      // Browse-all is a local reveal, not a fragment unlock: keep every fragment masked.
      h += formatCreatureSections(entry, getActiveCodexTheme(), {
        mode: 'peek', canReveal: false, manual: unlocked ? lights.manual : {},
        encounter: unlocked ? lights.encounter : {}, browseAll: false
      });
    } else {
      const rendered = { ...entry, domain: domain === 'phenology' ? 'phenology' : domain === 'plant' ? 'creature' : domain };
      h += formatLoreJournalHtml(rendered, getActiveCodexTheme());
    }
    return h;
  }

  function ensureMiniCodexShell(doc) {
    let mc = TF.miniCodex && TF.miniCodex.isConnected ? TF.miniCodex : doc.getElementById('__aw_mini_codex__');
    if (!mc) {
      mc = doc.createElement('div');
      mc.id = '__aw_mini_codex__';
      mc.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(mc);
    }
    TF.miniCodex = mc;
    if (mc._awShell) return mc._awShell;

    mc.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    };

    const headDiv = doc.createElement('div');
    headDiv.setAttribute('class', 'aw-mini-head');

    const filtersDiv = doc.createElement('div');
    filtersDiv.setAttribute('class', 'aw-mini-filters');

    const filterBtnsSpan = doc.createElement('div');
    filterBtnsSpan.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;flex:1;min-width:120px;align-items:center;';

    const searchInp = doc.createElement('input');
    searchInp.type = 'text';
    searchInp.setAttribute('class', 'aw-mini-search');
    searchInp.setAttribute('placeholder', '搜天象…');
    searchInp.setAttribute('data-aw-mc-search', '1');

    let composing = false;
    searchInp.addEventListener('compositionstart', () => { composing = true; });
    searchInp.addEventListener('compositionend', () => {
      composing = false;
      TF.miniSearch = searchInp.value || '';
      renderMiniCodex();
    });
    searchInp.oninput = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (composing || (ev && ev.isComposing)) return;
      TF.miniSearch = searchInp.value || '';
      renderMiniCodex();
    };
    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt =>
      searchInp.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); })
    );

    filtersDiv.appendChild(filterBtnsSpan);
    filtersDiv.appendChild(searchInp);

    const bodyDiv = doc.createElement('div');
    bodyDiv.setAttribute('class', 'aw-mini-body');
    const listDiv = doc.createElement('div');
    listDiv.setAttribute('class', 'aw-mini-list');
    const detailDiv = doc.createElement('div');
    detailDiv.setAttribute('class', 'aw-mini-detail');
    bodyDiv.appendChild(listDiv);
    bodyDiv.appendChild(detailDiv);

    const gripDiv = doc.createElement('div');
    gripDiv.setAttribute('class', 'aw-mini-foot-grip');
    gripDiv.setAttribute('data-aw-tf-resize', 'mini');
    gripDiv.setAttribute('title', '按住斜拉调整图鉴小窗宽高（自动记住大小）');
    gripDiv.textContent = '↘';
    wireCornerResize(gripDiv, mc, 'mini');

    mc.appendChild(headDiv);
    mc.appendChild(filtersDiv);
    mc.appendChild(bodyDiv);
    mc.appendChild(gripDiv);
    wireFloatingDrag(headDiv, mc);

    mc._awShell = { headDiv, filtersDiv, filterBtnsSpan, searchInp, bodyDiv, listDiv, detailDiv, isComposing: () => composing };
    return mc._awShell;
  }

  function renderMiniCodex() {
    const doc = TF.doc;
    if (!doc) return;
    if (!TF.miniOpen) {
      if (TF.miniCodex) TF.miniCodex.style.display = 'none';
      return;
    }
    ensureStyle();
    const shell = ensureMiniCodexShell(doc);
    const mc = TF.miniCodex;
    syncThemeVarsTo(mc);
    applySizeVars(mc, 'mini');
    if (shell.bodyDiv.classList) {
      if (TF.prefs.miniWidth < 370) shell.bodyDiv.classList.add('aw-mini-body--stack');
      else shell.bodyDiv.classList.remove('aw-mini-body--stack');
    }
    mc.style.display = 'flex';
    const matcher = buildCatalogMatcher();
    const index = matcher.index;
    const domain = TF.miniDomain;
    const entries = index.rows.filter(row => row.domain === domain);
    const iconMode = getIconMode();
    const unlockedCount = entries.filter(row => row.unlocked).length;
    shell.searchInp.setAttribute('placeholder', `搜${index.labels[domain]}…`);
    if (!shell.isComposing() && shell.searchInp.value !== (TF.miniSearch || '')) shell.searchInp.value = TF.miniSearch || '';

    const searchLow = String(TF.miniSearch || '').trim().toLowerCase();
    const filtered = entries.filter(row => {
      if (domain === 'weather' && TF.miniFilterTier !== 'all' && row.entry.tier !== TF.miniFilterTier) return false;
      if (TF.miniFilterStatus === 'unlocked' && !row.unlocked) return false;
      // Browse-all reveals display text only; it never makes hidden DTO fields searchable.
      const hay = `${row.unlocked ? row.searchText : ''} ${index.labels[domain]} ${row.domain === 'weather' ? (TF_TIER_LABELS[row.entry.tier] || '') : ''}`.toLowerCase();
      return !searchLow || hay.includes(searchLow);
    }).sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || a.entry.name.localeCompare(b.entry.name, 'zh'));
    const selected = filtered.find(row => row.entry.name === TF.miniSelectedName && row.domain === domain)
      || entries.find(row => row.entry.name === TF.miniSelectedName) || filtered[0] || null;
    if (selected && !TF.miniSelectedName) TF.miniSelectedName = selected.entry.name;

    const domainTabs = index.domains.map(id => `<button type="button" class="aw-mini-chip ${domain === id ? 'aw-mini-chip--on' : ''}" data-aw-mc-domain="${id}">${index.labels[id]}</button>`).join('');
    shell.headDiv.innerHTML = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:800;font-size:12.5px">
        <span>${index.labels[domain]}图鉴</span><span class="aw-pop-pill">已收录 ${unlockedCount}/${entries.length}</span>
        <span style="display:inline-flex;gap:3px;flex-wrap:wrap">${domainTabs}</span>
      </div>
      <div style="display:flex;align-items:center;gap:5px">
        <button type="button" class="aw-mini-chip ${TF.miniBrowseAll ? 'aw-mini-chip--on' : ''}" data-aw-mc-act="toggle-all">${TF.miniBrowseAll ? '全览' : '隐藏'}</button>
        <button type="button" class="aw-pop-close" data-aw-mc-act="close" title="关闭图鉴小窗">×</button>
      </div>`;
    const closeBtn = shell.headDiv.querySelector('[data-aw-mc-act="close"]');
    if (closeBtn) closeBtn.onclick = ev => { ev.stopPropagation(); closeMiniCodex(); };
    const togAllBtn = shell.headDiv.querySelector('[data-aw-mc-act="toggle-all"]');
    if (togAllBtn) togAllBtn.onclick = ev => {
      ev.stopPropagation(); TF.miniBrowseAll = !TF.miniBrowseAll; renderMiniCodex();
    };
    shell.headDiv.querySelectorAll('[data-aw-mc-domain]').forEach(button => {
      button.onclick = ev => {
        ev.stopPropagation();
        TF.miniDomain = button.getAttribute('data-aw-mc-domain');
        TF.miniSelectedName = ''; TF.miniFilterStatus = 'all'; TF.miniFilterTier = 'all'; TF.miniSearch = '';
        renderMiniCodex();
      };
    });

    let fHtml = [['all', '全部'], ['unlocked', '已收录']].map(([sid, lbl]) =>
      `<button type="button" class="aw-mini-chip ${TF.miniFilterStatus === sid ? 'aw-mini-chip--on' : ''}" data-aw-mc-st="${sid}">${lbl}</button>`).join('');
    if (domain === 'weather') fHtml += [['all', '全层级'], ['region', '大区'], ['celestial', '星穹'], ['micro', '微观'], ['mana', '魔力'], ['grace', '神恩'], ['sovereign', '尊位'], ['disaster', '灾厄']].map(([tid, lbl]) =>
      `<button type="button" class="aw-mini-chip ${TF.miniFilterTier === tid ? 'aw-mini-chip--on' : ''}" data-aw-mc-tr="${tid}">${lbl}</button>`).join('');
    shell.filterBtnsSpan.innerHTML = fHtml;
    shell.filterBtnsSpan.querySelectorAll('[data-aw-mc-st]').forEach(button => {
      button.onclick = ev => { ev.stopPropagation(); TF.miniFilterStatus = button.getAttribute('data-aw-mc-st') || 'all'; renderMiniCodex(); };
    });
    shell.filterBtnsSpan.querySelectorAll('[data-aw-mc-tr]').forEach(button => {
      button.onclick = ev => { ev.stopPropagation(); TF.miniFilterTier = button.getAttribute('data-aw-mc-tr') || 'all'; renderMiniCodex(); };
    });
    const miniFilterSig = `${domain}|${TF.miniBrowseAll}|${TF.miniFilterStatus}|${TF.miniFilterTier}|${TF.miniSearch}`;
    const keepMiniScroll = TF._lastMiniFilterSig === miniFilterSig;
    TF._lastMiniFilterSig = miniFilterSig;
    mountOrUpdateDirectoryTree(shell.listDiv, {
      mode: 'flat', listClass: 'aw-tf-mini-list', pickAttrName: 'data-aw-mc-pick', preserveScroll: keepMiniScroll,
      emptyText: '无匹配条目', items: filtered.map((row, idx) => ({ id: String(idx), entry: row })),
      renderItemHtml: (item, idx) => {
        const row = item.entry;
        const isSel = selected === row;
        const revealed = row.unlocked || TF.miniBrowseAll;
        const label = row.domain === 'weather' ? (TF_TIER_LABELS[row.entry.tier] || '天象') : index.labels[row.domain];
        const displayName = revealed ? row.entry.name : `??? · 未知${label}`;
        const icon = row.domain === 'weather' ? renderWeatherIcon(revealed ? row.entry.iconKey : 'cloudy', iconMode, 12) : '';
        return `<div class="aw-mini-item ${isSel ? 'aw-mini-item--sel' : ''} ${revealed ? '' : 'aw-mini-item--locked'}" data-aw-mc-pick="${idx}">
          <span style="display:inline-flex;align-items:center;gap:4px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${icon}<span>${escTf(displayName)}</span></span>
          <span style="font-size:10px;opacity:0.75;flex-shrink:0">${row.unlocked ? '★' : '？'}</span></div>`;
      },
      onSelect: idxStr => {
        const picked = filtered[Number(idxStr)];
        if (picked) { TF.miniSelectedName = picked.entry.name; renderMiniCodex(); }
      }
    });
    const isRevealed = Boolean(selected && (selected.unlocked || TF.miniBrowseAll));
    shell.detailDiv.setAttribute('class', `aw-mini-detail aw-mini-detail--${getActiveCodexTheme()}`);
    shell.detailDiv.innerHTML = formatMiniDetailHtml(selected, isRevealed, iconMode);
    if (selected && isRevealed) bindImageFallback(shell.detailDiv, selected.entry, url => {
      const lb = openImageLightbox(doc, url, selected.entry.name, publicTermLabel(selected));
      syncThemeVarsTo(lb);
    });
  }

  function openMiniCodex(termName, anchorEl, domain) {
    if (!TF.doc) return false;
    TF.miniOpen = true;
    TF.miniDomain = domain || TF.activeDomain || 'weather';
    TF.miniSelectedName = String(termName || '');
    TF.miniUnlockHintName = String(termName || '');
    TF.miniFilterStatus = 'all';
    TF.miniFilterTier = 'all';
    renderMiniCodex();
    positionMiniCodex(anchorEl || TF.activeTermEl);
    return true;
  }

  function findCatalogEntry(name) {
    const cat = getWeatherCatalog();
    return cat && cat.byName && cat.byName[name];
  }

  function findTermEntry(name, domain) {
    const index = buildCatalogMatcher().index;
    const row = findPublicTermRows(index, name, domain)[0] || null;
    if (!row) return { entry: null, row: null, state: null };
    const poolRow = domain === 'monster' ? row.state.rows?.find(item =>
      item?.entry?.codexId === row.entry.codexId && item?.entry?.name === name) : null;
    return { entry: row.entry, row: poolRow, state: row.state, publicRow: row };
  }

  function creaturePopoverProgress(entry, state) {
    const id = entry.codexId;
    const unlocked = Boolean(state.unlocked?.[id] || state.unlocked?.[entry.name]);
    const light = state.fragmentLights?.[id];
    const visible = unlocked ? (entry.fragments || []).filter(item =>
      Object.hasOwn(light?.manual || {}, item.key) || Object.hasOwn(light?.encounter || {}, item.key)) : [];
    const brief = visible.find(item => item.key === 'definition')?.text
      || visible.find(item => item.key === 'appearance')?.text
      || (unlocked ? '其余档案尚未点亮。' : '遭遇后解锁详细档案。');
    return {
      unlocked,
      brief,
      signature: JSON.stringify([state.chatRevision || 0, id, unlocked, visible.map(item => item.key), brief, entry.imageUrl])
    };
  }

  function revalidateCreaturePopover({ close = false } = {}) {
    if (TF.activePublicSignature) {
      const { publicRow } = findTermEntry(TF.activeName, TF.activeDomain);
      const signature = publicRow ? JSON.stringify([publicRow.domain, publicTermId(publicRow.entry), publicRow.unlocked,
        publicRow.fragments.map(item => item.key), publicRow.entry.imageUrl]) : '';
      if (close || TF.activeTermEl?.isConnected === false || !publicRow || signature !== TF.activePublicSignature) hidePopover(true);
    } else if (TF.activeCreatureProgress) {
      const { entry, state } = findTermEntry(TF.activeName, true);
      if (close || TF.activeTermEl?.isConnected === false || !entry ||
          creaturePopoverProgress(entry, state).signature !== TF.activeCreatureProgress) hidePopover(true);
    }
    const image = TF.creatureLightbox;
    if (!image) return;
    const state = getEnabledCreatureState();
    if (close || !state?.unlocked?.[image.id] || (state.chatRevision || 0) !== image.revision) {
      if (image.element.getAttribute('data-aw-creature-lightbox') === image.id) {
        image.element.style.display = 'none';
        image.element.innerHTML = '';
        image.element.removeAttribute?.('data-aw-creature-lightbox');
      }
      TF.creatureLightbox = null;
    }
  }

  function showPopoverForTerm(termEl, name, click) {
    if (!isEnabled() || !TF.doc || !termEl || !name) {
      if (click) click.reason = 'precondition';
      return;
    }
    const domain = termEl.getAttribute?.('data-aw-domain') || 'weather';
    const legacyCreature = domain === 'creature';
    const isCreature = domain === 'monster' || legacyCreature;
    const { entry, row, state, publicRow } = findTermEntry(name, domain);
    if (click) click.catalogHit = Boolean(entry);
    if (!entry || entry.disabled) {
      if (click) click.reason = entry ? 'entry-disabled' : 'entry-missing';
      return;
    }

    cancelCloseTimer();
    ensureStyle();
    const pop = ensurePopover();
    if (!pop) {
      if (click) click.reason = 'popover-unavailable';
      return;
    }
    syncThemeVarsTo(pop);
    applySizeVars(pop, 'pop');

    const codex = publicRow?.codex || getWeatherCodex();
    const progress = isCreature ? creaturePopoverProgress(entry, state) : null;
    const unlocked = Boolean(publicRow?.unlocked);
    const iconMode = getIconMode();
    const codexEnabled = getCodexEnabled();
    // Weather popovers historically expose the forecast entry; mini-codex and search remain gated.
    const concealed = !unlocked && domain !== 'weather';
    const jumpDomain = domain === 'monster' || domain === 'plant' ? 'creature' : domain;
    const canJump = codexEnabled && (legacyCreature ? unlocked :
      (typeof opts.onOpenCodex === 'function' || (domain === 'weather' && typeof opts.onJumpToCodex === 'function')));
    const title = concealed ? `??? · 未知${publicTermLabel(publicRow)}${isCreature ? '生物' : ''}` : entry.name;
    const jumpTitle = '在完整图鉴中打开此条目（未解锁时保持遮罩）';
    const tierLbl = publicTermLabel(publicRow);
    const brief = !unlocked && domain !== 'weather' ? (legacyCreature ? entry.silhouette || '遭遇后解锁详细档案。' : '遭遇或采集后解锁详细档案。')
      : progress ? progress.brief
      : domain === 'weather' ? distillBrief(entry)
      : String(entry.summary || entry.hook || entry.appearance || entry.usage || '已收录，详细档案见完整图鉴。');
    const icon = domain === 'weather' ? renderWeatherIcon(entry.iconKey, iconMode, 15) : '';

    let html = `<div class="aw-pop-head">
      <div class="aw-pop-title">${icon}<span>${escTf(title)}</span></div>
      <div class="aw-pop-pills">
        <span class="aw-pop-pill">${escTf(tierLbl)}</span>
        <span class="aw-pop-pill ${unlocked ? 'aw-pop-pill--unlocked' : ''} ${canJump ? 'aw-pop-pill--jump' : ''}" ${canJump ? `data-aw-pop-jump="1" title="${jumpTitle}"` : ''}>${unlocked ? '已收录' : '未收录'}</span>
        <button type="button" class="aw-pop-close" data-aw-pop-close="1" title="收起">×</button>
      </div>
    </div>`;
    if (isCreature && !concealed) {
      const { min, max } = entry.lifeLevel || {};
      const fields = [
        ['分类', entry.classification || entry.category],
        ['生命层级', min == null ? '' : min === max ? `第${min}层级` : `第${min}–${max}层级`],
        ['生态频度', entry.rarityLabel],
        ['生态契合', Number.isFinite(row?.fit) ? `${row.fit}%` : ''],
        ['当前出没', row && (row.weight > 0 ? '可参与抽样' : '本区静默')]
      ];
      const rows = fields.filter(([, value]) => value != null && value !== '').map(([label, value]) =>
        `<div><span class="aw-mj-chip">${label}</span><span>${escTf(value)}</span></div>`);
      if (rows.length) html += `<div class="aw-mj-meta">${rows.join('')}</div>`;
    }
    html += `<div class="aw-pop-body">${escTf(brief)}</div>`;

    if (isCreature) html += legacyCreature && concealed ? formatLegacyCreatureImage(entry) : formatCreatureImage(entry, concealed, 'popover');
    else html += formatFallbackImage(entry, concealed);
    html += '<div class="aw-tf-resize-grip" data-aw-tf-resize="pop" title="按住斜拉调整浮窗宽高（自动记住大小）">↘</div>';

    pop.innerHTML = html;
    pop.style.display = 'block';
    TF.activeTermEl = termEl;
    TF.activeName = name;
    TF.activeDomain = domain;
    TF.activeFromClick = Boolean(click);
    TF.activeCreatureProgress = progress?.signature || null;
    TF.activePublicSignature = publicRow ? JSON.stringify([publicRow.domain, publicTermId(publicRow.entry), publicRow.unlocked,
      publicRow.fragments.map(item => item.key), publicRow.entry.imageUrl]) : '';
    positionPopover(termEl);
    if (click) click.reason = 'shown';

    const popGrip = pop.querySelector('[data-aw-tf-resize="pop"]');
    if (popGrip) wireCornerResize(popGrip, pop, 'pop');
    const popHead = pop.querySelector('.aw-pop-head');
    if (popHead) wireFloatingDrag(popHead, pop);

    const closeBtn = pop.querySelector('[data-aw-pop-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        closeMiniCodex();
        hidePopover(true);
      };
    }

    const jumpBtn = pop.querySelector('[data-aw-pop-jump]');
    if (jumpBtn) {
      jumpBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        closeMiniCodex();
        hidePopover(true);
        if (jumpDomain === 'weather') {
          if (typeof opts.onJumpToCodex === 'function') opts.onJumpToCodex(name);
          openMiniCodex(name, termEl);
        } else {
          opts.onOpenCodex(name, jumpDomain);
        }
      };
    }

    if (isCreature) {
      bindCreatureImage(pop, entry, TF.doc, tierLbl, lightbox => {
        if (!lightbox) return;
        syncThemeVarsTo(lightbox);
        TF.creatureLightbox = { id: entry.codexId, revision: state.chatRevision || 0, element: lightbox };
        revalidateCreaturePopover();
      });
      return;
    }
    if (!concealed) bindImageFallback(pop, entry, url => {
      const lb = openImageLightbox(TF.doc, url, entry.name, tierLbl);
      syncThemeVarsTo(lb);
    });
  }

  function highlightMesText(mesText, matcher, detail, blockedReason) {
    if (!mesText || (!detail && !TF.doc)) return;
    const mesWrap = typeof mesText.closest === 'function' ? mesText.closest('.mes') : null;
    const isUser = Boolean(mesWrap && mesWrap.getAttribute && mesWrap.getAttribute('is_user') === 'true');
    if (isUser && !detail) return;

    const bPair = matcher.bracket || parseBracketPair(DEFAULT_WEATHER_BRACKET);
    const rawTxt = mesText.textContent || '';
    const hasOpenBracket = rawTxt.includes(bPair.open);
    const hasCloseBracket = rawTxt.includes(bPair.close);
    const hasBrackets = hasOpenBracket && hasCloseBracket;
    // Use the full text so same-length edits in the middle of a streamed message invalidate the cache.
    const sig = `${matcher.sig}|${rawTxt}`;
    const sigMatch = mesText._awLoreSig === sig;
    if (detail) {
      const idWrap = typeof mesText.closest === 'function' ? mesText.closest('[mesid]') || mesWrap : mesWrap;
      const mesid = idWrap && idWrap.getAttribute && idWrap.getAttribute('mesid');
      Object.assign(detail, {
        mesid: mesid == null ? null : String(mesid).slice(0, 80),
        mesClasses: debugDescribeElement(mesWrap)?.class ?? null,
        isUser,
        textLen: rawTxt.length,
        preview40: rawTxt.slice(0, 40),
        sigMatch,
        hasOpenBracket,
        hasCloseBracket,
        singleNodeHits: 0,
        crossNodeHits: 0,
        existingSpanCount: debugSelectorCount(mesText, '.aw-lore-term')
      });
    }
    const skipReason = blockedReason || (!matcher.names.length ? 'no-matcher-names' :
      isUser ? 'user-message' : sigMatch && (!hasBrackets || mesText.querySelector('.aw-lore-term')) ? 'signature-cache' : null);
    if (skipReason) {
      if (skipReason === 'no-matcher-names' && matcher.changed) unwrapContainer(mesText);
      if (detail) detail.skipReason = skipReason;
      return;
    }

    unwrapContainer(mesText);
    if (!hasBrackets) {
      mesText._awLoreSig = sig;
      if (detail) detail.skipReason = 'missing-brackets';
      return;
    }

    const seenInMsg = new Set();
    const chosenByNode = new Map();
    const choose = (node, match, path) => {
      if (detail) detail[path]++;
      if (seenInMsg.has(match.term)) return;
      seenInMsg.add(match.term);
      if (!chosenByNode.has(node)) chosenByNode.set(node, []);
      chosenByNode.get(node).push(match);
    };

    // Keep the single-text-node fast path and its existing match order.
    for (const tn of collectTextNodes(mesText, TF.doc)) {
      const val = tn.nodeValue;
      if (!val || !val.includes(bPair.open) || !val.includes(bPair.close)) continue;
      for (const match of findBracketedLoreTerms(val, matcher.names, bPair.raw)) choose(tn, match, 'singleNodeHits');
    }

    if (seenInMsg.size < matcher.names.length) {
      scanInlineRuns(mesText, matcher.names, bPair, (node, match) => choose(node, match, 'crossNodeHits'));
    }
    if (detail) detail.skipReason = chosenByNode.size ? null : 'no-term-match';

    TF.mutating = true;
    try {
      for (const [tn, chosen] of chosenByNode) {
        const val = tn.nodeValue;
        chosen.sort((a, b) => a.start - b.start);
        const frag = typeof TF.doc.createDocumentFragment === 'function'
          ? TF.doc.createDocumentFragment()
          : TF.doc.createElement('span');
        let lastIdx = 0;
        for (const w of chosen) {
          if (w.start > lastIdx) {
            frag.appendChild(TF.doc.createTextNode(val.slice(lastIdx, w.start)));
          }
          const span = TF.doc.createElement('span');
          span.setAttribute('class', 'aw-lore-term');
          span.setAttribute('data-aw-term', w.term);
          span.setAttribute('tabindex', '0');
          span.textContent = w.term;
          const domain = findPublicTermRows(matcher.index || { byName: new Map() }, w.term)[0]?.domain || 'weather';
          if (domain !== 'weather') span.setAttribute('data-aw-domain', domain);
          bindTermEvents(span, w.term, domain);
          frag.appendChild(span);
          lastIdx = w.end;
        }
        if (lastIdx < val.length) {
          frag.appendChild(TF.doc.createTextNode(val.slice(lastIdx)));
        }
        const parent = tn.parentNode || tn.parentElement;
        if (parent) {
          if (typeof parent.replaceChild === 'function') {
            parent.replaceChild(frag, tn);
          } else {
            parent.insertBefore(frag, tn);
            if (typeof tn.remove === 'function') tn.remove();
          }
        }
      }
      mesText._awLoreSig = sig;
    } finally {
      TF.mutating = false;
    }
  }

  function bindTermEvents(span, term, domain) {
    span.onmouseenter = () => showPopoverForTerm(span, term);
    span.onmouseleave = () => scheduleClosePopover();
    span.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const click = { term: String(term).slice(0, 120), catalogHit: null, reason: null };
      if (TF.activeTermEl === span && TF.popover?.style.display === 'block' && TF.activeFromClick) {
        hidePopover(true);
        click.reason = 'toggled-closed';
      } else {
        showPopoverForTerm(span, term, click);
      }
      if (click.catalogHit === null) {
        try { click.catalogHit = Boolean(findTermEntry(term, domain).entry); } catch (e) { /* diagnostic lookup only */ }
      }
      click.display = TF.popover ? TF.popover.style.display : null;
      click.position = click.reason === 'shown' || click.reason === 'toggled-closed' ? debugPopoverPosition : null;
      debug.click = click;
      debugLog('term click', click);
    };
  }

  function bindDocListeners(doc) {
    if (!doc || TF.docBound) return;
    TF.docBound = true;
    doc.addEventListener('click', ev => {
      const tgt = ev && ev.target;
      const insidePop = TF.popover && (TF.popover === tgt || (typeof TF.popover.contains === 'function' && TF.popover.contains(tgt)));
      const insideMini = TF.miniCodex && (TF.miniCodex === tgt || (typeof TF.miniCodex.contains === 'function' && TF.miniCodex.contains(tgt)));
      const isTerm = tgt && tgt.classList && typeof tgt.classList.contains === 'function' && tgt.classList.contains('aw-lore-term');
      if (TF.miniOpen && !insideMini && !insidePop && !isTerm) {
        closeMiniCodex();
      }
      if (TF.popover && TF.popover.style.display === 'block' && !insidePop && !insideMini && !isTerm) {
        hidePopover(true);
      }
    });
    doc.addEventListener('keydown', ev => {
      if (ev && ev.key === 'Escape') {
        closeMiniCodex();
        hidePopover(true);
        const lb = doc.getElementById('__aw_lightbox__');
        if (lb && lb.style.display !== 'none') lb.style.display = 'none';
      }
    });
  }

  function attachObserver() {
    if (TF.observer) {
      try { TF.observer.disconnect(); } catch (e) { /* ignore */ }
      TF.observer = null;
    }
    const doc = TF.doc;
    const root = TF.chatRoot || (doc && (doc.body || doc.documentElement));
    const Win = doc && doc.defaultView;
    const activity = {
      status: 'unavailable',
      href: doc ? debugDocHref(doc) : '',
      root: debugDescribeElement(root),
      callbacks: 0,
      scheduled: 0,
      skipped: 0,
      lastRecordCount: 0
    };
    debug.observer = activity;
    if (root && Win && Win.MutationObserver) {
      TF.observer = new Win.MutationObserver(records => {
        activity.callbacks++;
        activity.lastRecordCount = records ? records.length : 0;
        if (TF.mutating || !isEnabled()) {
          activity.skipped++;
          return;
        }
        activity.scheduled++;
        scheduleScan(220, 'mutation');
      });
      try {
        TF.observer.observe(root, { childList: true, subtree: true, characterData: true });
        activity.status = 'observing';
      } catch (e) { activity.status = 'observe-failed'; }
    }
    debugLog('MutationObserver', { ...activity });
  }

  function reportScan(state, detail, source, targetChanged) {
    debug.scan = { ...state, ...detail, source };
    const stateKey = JSON.stringify(state);
    const detailKey = JSON.stringify(detail);
    const now = Date.now();
    if (source === 'start' || targetChanged || stateKey !== debugLastScanState ||
        (detailKey !== debugLastScanDetail && now - debugLastScanLogAt >= TF_DEBUG_INTERVAL)) {
      debugLastScanState = stateKey;
      debugLastScanDetail = detailKey;
      debugLastScanLogAt = now;
      debugLog('scanNow', { ...debug.scan, observer: debug.observer && { ...debug.observer } });
    }
  }

  function scanNow(source = 'manual') {
    if (TF.destroyed) return;
    const enabled = isEnabled();
    if (!enabled && TF._disabledCleaned) return;
    if (!enabled) {
      TF._disabledCleaned = true;
      clearAllHighlights();
      reportScan({ enabled: false, reason: 'disabled', catalogEnabledCount: null, matcherVersion: debugMatcherVersion, matcherNamesCount: 0, matcherNamesPreview: [], watchedTerms: {}, rootMesTextCount: null, docMesTextCount: null }, { messages: [] }, source, false);
      return;
    }
    TF._disabledCleaned = false;
    const found = findChatDoc();
    const targetChanged = Boolean(found && (TF.doc !== found.doc || TF.chatRoot !== found.root));
    revalidateCreaturePopover({ close: !found || targetChanged });
    if (targetChanged) {
      TF.doc = found.doc;
      TF.chatRoot = found.root;
      TF.docBound = false;
      ensureStyle(true);
      bindDocListeners(TF.doc);
      attachObserver();
    } else if (found) {
      ensureStyle();
    }

    const matcher = found ? buildCatalogMatcher() : { bracket: parseBracketPair(DEFAULT_WEATHER_BRACKET), enabledCount: null, names: [], sig: '' };
    const doc = enabled ? found && found.doc : TF.doc;
    const root = enabled ? found && (found.root || found.doc) : TF.chatRoot || doc;
    let nodes = null;
    try { if (root) nodes = Array.from(root.querySelectorAll('.mes_text')); } catch (e) { /* report below */ }
    const docMesTextCount = doc && doc === root ? (nodes && nodes.length) : debugSelectorCount(doc, '.mes_text');
    const reason = !enabled ? 'disabled' : !found ? 'chat-document-missing' : !nodes ? 'message-query-failed' : null;
    const state = {
      enabled,
      reason,
      bracketPair: { open: matcher.bracket.open, close: matcher.bracket.close, raw: matcher.bracket.raw.slice(0, 80) },
      catalogEnabledCount: matcher.enabledCount,
      matcherVersion: debugMatcherVersion,
      matcherNamesCount: matcher.names.length,
      matcherNamesPreview: matcher.names.slice(0, 5).map(name => name.slice(0, 120)),
      watchedTerms: Object.fromEntries(TF_DEBUG_TERMS.map(term => [term, matcher.names.includes(term)])),
      rootMesTextCount: nodes ? nodes.length : null,
      docMesTextCount
    };
    const detail = { messages: [] };
    if (docMesTextCount === 0) detail.alternatives = debugAlternativeStructures(doc);
    if (nodes) {
      const firstSample = Math.max(0, nodes.length - 3);
      const startIndex = reason || (!matcher.names.length && !matcher.changed) ? firstSample : 0;
      for (let idx = startIndex; idx < nodes.length; idx++) {
        const sample = idx >= firstSample ? { idx } : null;
        highlightMesText(nodes[idx], matcher, sample, reason);
        if (sample) detail.messages.push(sample);
      }
    }
    reportScan(state, detail, source, targetChanged);
  }

  function scheduleScan(delayMs, source = 'scheduled') {
    if (TF.destroyed || !isEnabled()) return;
    if (TF.scanTimer) clearTimeout(TF.scanTimer);
    TF.scanTimer = setTimeout(() => {
      TF.scanTimer = null;
      scanNow(source);
    }, typeof delayMs === 'number' ? delayMs : 120);
  }

  let unsubStore = null;

  function start() {
    loadTfPrefs();
    if (!unsubStore && typeof opts.api?.store?.subscribe === 'function') {
      unsubStore = opts.api.store.subscribe(['prefs'], changed => {
        if (TF.destroyed) return;
        const keys = Array.isArray(changed) ? changed : [];
        if (keys.includes('prefs')) {
          const p = readSharedPrefs();
          if (p.textFloatFontSize != null && Number.isFinite(Number(p.textFloatFontSize)) && Number(p.textFloatFontSize) !== TF.prefs.fontSize) {
            setFontSize(p.textFloatFontSize);
          } else {
            refresh();
          }
        }
      });
    }
    scanNow('start');
    const tickChat = () => {
      if (TF.destroyed) return;
      if (isEnabled() && (!TF.doc || !TF.chatRoot || !TF.chatRoot.isConnected)) {
        scanNow('poll');
      }
      TF.pollTimer = setTimeout(tickChat, 1600);
    };
    TF.pollTimer = setTimeout(tickChat, 1600);
  }

  function refresh() {
    loadTfPrefs();
    if (TF.popover) applySizeVars(TF.popover, 'pop');
    if (TF.miniCodex) applySizeVars(TF.miniCodex, 'mini');
    scanNow('refresh');
  }

  function destroy() {
    TF.destroyed = true;
    if (typeof unsubStore === 'function') {
      try { unsubStore(); } catch (e) { /* ignore */ }
      unsubStore = null;
    }
    if (TF.scanTimer) clearTimeout(TF.scanTimer);
    if (TF.pollTimer) clearTimeout(TF.pollTimer);
    cancelCloseTimer();
    if (TF.observer) {
      try { TF.observer.disconnect(); } catch (e) { /* ignore */ }
      TF.observer = null;
      if (debug.observer) debug.observer.status = 'disconnected';
    }
    revalidateCreaturePopover({ close: true });
    clearAllHighlights();
    if (TF.popover && typeof TF.popover.remove === 'function') {
      try { TF.popover.remove(); } catch (e) { /* ignore */ }
      TF.popover = null;
    }
    if (TF.miniCodex && typeof TF.miniCodex.remove === 'function') {
      try { TF.miniCodex.remove(); } catch (e) { /* ignore */ }
      TF.miniCodex = null;
    }
    if (TF.lightbox && typeof TF.lightbox.remove === 'function') {
      try { TF.lightbox.remove(); } catch (e) { /* ignore */ }
      TF.lightbox = null;
    }
    if (TF.doc && typeof TF.doc.getElementById === 'function') {
      ['__aw_text_popover__', '__aw_mini_codex__', '__aw_tf_lightbox__', '__astaria_text_float_css__'].forEach(id => {
        try {
          const el = TF.doc.getElementById(id);
          if (el && typeof el.remove === 'function') el.remove();
        } catch (e) { /* ignore */ }
      });
    }
  }

  return {
    TF,
    getDebugReport,
    getDiagSnapshot,
    start,
    scanNow,
    scheduleScan,
    refresh,
    setFontSize,
    showPopoverForTerm,
    hidePopover,
    openMiniCodex,
    closeMiniCodex,
    destroy
  };
}

module.exports = {
  createTextFloatController,
  openImageLightbox,
  openAwImageLightbox,
  formatCreatureImage,
  bindCreatureImage,
  distillBrief,
  collectTextNodes,
  isNodeSkipped
};
