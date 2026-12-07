// Chat Message Lore Highlighter, Daoyuan-Style Instant Popover & Centered HD Lightbox
// DOM-safe TreeWalker highlighting inside visible AI .mes_text nodes without regex collisions.
const { renderWeatherIcon } = require('./icons');
const { findBracketedLoreTerms, parseBracketPair, readLoreDossier, normalizeMacroCategory, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { REGION_BY_ID } = require('./regions');
const { openAwImageLightbox } = require('./ui/host/overlayManager');
const { esc, escStamp, getUiStorage, ensureVersionedStyle } = require('./ui/host/domUtils');
const { formatLoreJournalHtml, formatCreatureSections } = require('./ui/units/loreArticleUnit');
const { syncThemeVariablesTo, collectAccessibleDocs, Z_LAYER, mountOverlayPortal } = require('./ui/host/docBridge');
const { wireBoxCornerResize, bindPointerDragSession } = require('./ui/host/gestureKit');
const { mountOrUpdateDirectoryTree } = require('./ui/units/directoryTreeUnit');
const { sortCodexDirectoryEntries, resolveCodexDomainSortMode } = require('./ui/units/directorySortUnit');
const TF_STYLE_VER = '1.7.0-public-five-domain' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');
const TF_STYLE_ID = '__astaria_text_float_css__';
const TF_DEBUG_PREFIX = '[AstariaWeather][TF-DBG]';
const TF_DEBUG_INTERVAL = 4000;
const TF_DEBUG_DOC_LIMIT = 30;
const TF_DEBUG_SHADOW_LIMIT = 2000;
const TF_PREFS_KEY = '__astaria_weather_tf_prefs__';
const TF_TIER_LABELS = {
  region: '大区',
  celestial: '星穹',
  micro: '微观',
  mana: '魔力',
  grace: '神恩',
  sovereign: '尊位',
  disaster: '灾厄'
}; const SKIP_TAGS = new Set([
  'CODE', 'PRE', 'DETAILS', 'SUMMARY', 'SCRIPT', 'STYLE', 'NOSCRIPT',
  'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'BUTTON', 'A', 'SVG', 'CANVAS', 'IMG'
]); const SKIP_CLASSES = new Set([
  'mes_reasoning', 'mes_reasoning_edit', 'reasoning', 'cot', 'cot-box',
  'thought', 'thoughts', 'thinking', 'analysis', 'analysis-box'
]); const INLINE_TEXT_TAGS = new Set([
  'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I',
  'INS', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP',
  'TIME', 'U', 'VAR'
]); function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function distillBrief(entry) {
  if (!entry) return '';
  const domainHint = entry.domain === 'phenomena' ? 'phenology' : (entry.domain || 'weather');
  const { fields, travelerNote, travelerNoteLabel, publicBody } = readLoreDossier(entry.content || entry.body || '', domainHint, entry.name);
  const cleanSummary = entry.summary && !String(entry.summary).trim().endsWith('…') ? String(entry.summary).trim() : '';
  const direct = fields.景象 || fields.外观特征 || fields.核心定义 || fields.天象表现 || fields.现象表现 || fields.场景表现 || fields.预报简介 || fields.地图简介 || fields.特性与用途 || '';
  if (direct && String(direct).trim()) return String(direct).trim().replace(/^["“]|["”]$/g, '');
  if (cleanSummary && !travelerNoteLabel) return cleanSummary.replace(/^["“]|["”]$/g, '');
  const bodyText = String(publicBody || '').trim();
  if (bodyText && !travelerNoteLabel) return bodyText.replace(/^["“]|["”]$/g, '');
  if (travelerNote && !travelerNoteLabel) return String(travelerNote).trim().replace(/^["“]|["”]$/g, '');
  const fallback = travelerNoteLabel ? `${entry.name}已降临` : (cleanSummary || bodyText || entry.summary || `${entry.name}已显现。`);
  return String(fallback).trim().replace(/^["“]|["”]$/g, '');
}
function isNodeSkipped(node, stopRoot) {
  let cur = node; let guard = 0;
  // The message wrapper may carry a reasoning state class even when its prose should be scanned.
  while (cur && cur !== stopRoot && guard++ < 24) {
    if (cur.nodeType === 1) {
      const tag = String(cur.tagName || '').toUpperCase(); if (SKIP_TAGS.has(tag)) return true; if (cur.id === '__aw_text_popover__' || cur.id === '__aw_mini_codex__' || cur.id === '__aw_lightbox__') return true; if (cur.classList && typeof cur.classList.contains === 'function' &&
        (cur.classList.contains('aw-lore-term') || Array.from(SKIP_CLASSES).some(c => cur.classList.contains(c)))) return true; if (typeof cur.getAttribute === 'function' && cur.getAttribute('data-aw-ignore') != null) return true;
    }
    cur = cur.parentElement || cur.parentNode;
  }
  return false;
}
function collectTextNodes(root, doc) {
  const out = []; if (!root) return out; if (doc && typeof doc.createTreeWalker === 'function') {
    try {
      const SHOW_TEXT = (doc.defaultView && doc.defaultView.NodeFilter && doc.defaultView.NodeFilter.SHOW_TEXT) || 4; const walker = doc.createTreeWalker(root, SHOW_TEXT, null); let n; while ((n = walker.nextNode())) {
        if (n.nodeValue && n.nodeValue.trim() && !isNodeSkipped(n.parentNode || n.parentElement, root)) {
          out.push(n);
        }
      }
      return out;
    } catch (e) { /* fallback to recursive walk */ }
  }
  const walk = (el) => {
    if (!el) return; if (el.nodeType === 3) {
      if (el.nodeValue && el.nodeValue.trim()) out.push(el); return;
    }
    if (el !== root && el.nodeType === 1 && isNodeSkipped(el, root)) return; const ch = el.childNodes || el.children || []; for (let i = 0; i < ch.length; i++) walk(ch[i]);
  }; walk(root); return out;
}
function scanInlineRuns(root, names, pair, choose) {
  let text = ''; const nodes = []; const flush = () => {
    if (nodes.length > 1 && text.includes(pair.open) && text.includes(pair.close)) {
      let index = 0; for (const match of findBracketedLoreTerms(text, names, pair.raw)) {
        const { term, start, end } = match; const bracketStart = start - pair.open.length; const bracketEnd = end + pair.close.length;
        // The fallback only matches the exact enclosure and wraps terms contained in one node.
        if (bracketStart < 0 || !text.startsWith(pair.open, bracketStart) || !text.startsWith(pair.close, end)) continue; while (index < nodes.length && start >= nodes[index].end) index++; const part = nodes[index]; if (!part || end > part.end || (bracketStart >= part.start && bracketEnd <= part.end)) continue; choose(part.node, { term, start: start - part.start, end: end - part.start });
      }
    }
    text = ''; nodes.length = 0;
  }; const walk = (node) => {
    if (node.nodeType === 3 && node.nodeValue) {
      const start = text.length; text += node.nodeValue; nodes.push({ node, start, end: text.length });
    } else if (node.nodeType === 1) {
      if (node !== root && isNodeSkipped(node, root)) {
        flush(); return;
      }
      const boundary = !INLINE_TEXT_TAGS.has(String(node.tagName || '').toUpperCase()); if (boundary) flush(); for (const child of (node.childNodes || [])) walk(child); if (boundary) flush();
    }
  }; walk(root); flush();
}
function ensureTextFloatStyles(doc) {
  if (!doc) return; const prev = doc.getElementById(TF_STYLE_ID); if (prev && prev.getAttribute && prev.getAttribute('data-aw-tf-ver') === TF_STYLE_VER) return 'reused';
  const css = `
    .aw-lore-term {
    border-bottom: 1.5px dashed color-mix(in srgb, var(--theme-primary-bg, #b45309) 72%, transparent); text-decoration: none; cursor: pointer; border-radius: 2px; padding: 0 1px; background: color-mix(in srgb, var(--theme-primary-bg, #d97706) 8%, transparent); box-shadow: 0 1px 0 color-mix(in srgb, var(--theme-primary-bg, #d97706) 22%, transparent); transition: background 0.16s ease, border-color 0.16s ease; }
    .aw-lore-term:hover, .aw-lore-term:focus-visible {
    background: color-mix(in srgb, var(--theme-primary-bg, #d97706) 17%, transparent); border-bottom-style: solid; outline: none; }
    #__aw_text_popover__ {
    position: fixed; z-index: 99990; --aw-float-fs: 15px; width: min(var(--aw-pop-w, 268px), calc(100vw - 20px)); max-height: min(var(--aw-pop-mh, 300px), calc(100vh - 24px)); overflow-y: auto; pointer-events: auto; display: none; border-radius: 10px; padding: 11px 13px 15px; border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.55)); background: var(--theme-card-bg, rgba(248, 241, 226, 0.97)); color: var(--theme-text-primary, #2b2015); font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif)); font-size: var(--aw-float-fs, 15px); line-height: 1.65; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.25); backdrop-filter: blur(8px); box-sizing: border-box; }
    #__aw_text_popover__.aw-tf--resizing, #__aw_mini_codex__.aw-tf--resizing {
    user-select: none; }
    #__aw_text_popover__ *, #__aw_mini_codex__ * {
    font-family: inherit; }
    .aw-tf-resize-grip {
    position: sticky; float: right; bottom: 2px; width: 15px; height: 15px; margin-top: 2px; margin-right: -4px; display: inline-flex; align-items: center; justify-content: center; cursor: nwse-resize; font-size: 10px; line-height: 1; opacity: 0.55; color: var(--theme-text-muted, #7d6b56); border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent); border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent); border-bottom-right-radius: 4px; touch-action: none; user-select: none; }
    .aw-tf-resize-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #967238); }
    .aw-pop-head {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-bottom: 6px; margin-bottom: 6px; cursor: move; user-select: none; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); }
    .aw-mini-head { cursor: move; user-select: none; }
    .aw-pop-title {
    display: inline-flex; align-items: center; gap: 5px; font-weight: 800; font-size: calc(var(--aw-float-fs, 15px) + 1px); min-width: 0; color: var(--theme-text-primary, #2b2015); }
    .aw-pop-pills {
    display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }
    .aw-pop-pill {
    padding: 2px 7px; border-radius: 999px; font-size: calc(var(--aw-float-fs, 15px) - 3.5px); font-weight: 700; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent); background: var(--theme-surface-muted, rgba(160, 130, 90, 0.14)); color: var(--theme-text-secondary, #5a4632); white-space: nowrap; }
    .aw-pop-pill--unlocked {
    background: color-mix(in srgb, var(--theme-primary-bg, #967238) 14%, transparent); border-color: color-mix(in srgb, var(--theme-primary-bg, #967238) 42%, transparent); color: var(--theme-primary-bg, #967238); }
    .aw-pop-pill--jump { cursor: pointer; }
    .aw-pop-pill--jump:hover { filter: brightness(1.08); }
    .aw-pop-body {
    font-size: var(--aw-float-fs, 15px); line-height: 1.65; white-space: pre-wrap; color: var(--theme-text-secondary, #4b3a28); }
    .aw-pop-img-wrap {
    margin-top: 7px; border-radius: 7px; overflow: hidden; position: relative; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent); background: var(--theme-surface-muted, rgba(0, 0, 0, 0.08)); cursor: pointer; }
    .aw-pop-img {
    display: block; width: 100%; max-height: 128px; object-fit: cover; transition: transform 0.22s ease; }
    .aw-pop-img-wrap:not(.aw-pop-img-wrap--creature):hover .aw-pop-img { transform: scale(1.03); }
    .aw-pop-img-wrap--creature { background: #f3ead9; }
    .aw-pop-img-wrap--silhouette { cursor: default; }
    .aw-pop-img--silhouette { filter: brightness(0) drop-shadow(0 1px 2px rgba(255,255,255,0.22)); }
    .aw-pop-img-wrap--creature .aw-pop-img--contain { object-fit: contain; max-height: 148px; transform: none; }
    .aw-pop-img-hint {
    position: absolute; right: 5px; bottom: 4px; padding: 1px 6px; border-radius: 999px; font-size: 9.5px; background: rgba(15, 18, 28, 0.68); color: #f8fafc; pointer-events: none; }
    .aw-pop-close {
    background: transparent; border: none; padding: 0 4px; cursor: pointer; color: var(--theme-text-muted, #7d6b56); font-size: 14px; line-height: 1; }
    #__aw_mini_codex__ {
    position: fixed; z-index: 99992; --aw-float-fs: 15px; width: min(var(--aw-mini-w, 460px), calc(100vw - 20px)); height: min(var(--aw-mini-h, 360px), calc(100vh - 24px)); display: none; flex-direction: column; border-radius: 11px; border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.58)); background: var(--theme-card-bg, rgba(248, 241, 226, 0.98)); color: var(--theme-text-primary, #2b2015); font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif)); font-size: calc(var(--aw-float-fs, 15px) - 1px); line-height: 1.6; box-shadow: 0 14px 36px rgba(0, 0, 0, 0.36); backdrop-filter: blur(8px); overflow: hidden; box-sizing: border-box; pointer-events: auto; }
    .aw-mini-head {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; padding: 7px 10px; border-bottom: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent); background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 70%, transparent); }
    .aw-mini-filters {
    display: flex; align-items: center; gap: 5px; flex-wrap: wrap; padding: 6px 10px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent); }
    .aw-mini-search {
    min-width: 110px; width: 130px; padding: 3px 7px; border-radius: 999px; font-size: 11px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); background: var(--theme-window-bg, rgba(255,255,255,0.65)); color: var(--theme-text-primary, #2b2015); outline: none; }
    .aw-mini-chip {
    padding: 2px 7px; border-radius: 999px; font-size: 10px; cursor: pointer; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent); background: transparent; color: var(--theme-text-secondary, #5a4632); }
    .aw-mini-chip--on {
    background: var(--theme-primary-bg, #967238); color: var(--theme-primary-text, #fffaf0); border-color: var(--theme-primary-bg, #967238); font-weight: 700; }
    .aw-mini-body {
    flex: 1; min-height: 0; display: flex; position: relative; }
    .aw-mini-body--stack { flex-direction: column; }
    .aw-mini-list {
    width: 38%; min-width: 124px; overflow-y: auto; padding: 6px; border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent); }
    .aw-mini-body--stack .aw-mini-list {
    width: 100%; max-height: 112px; border-right: none; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent); }
    .aw-mini-item {
    display: flex; align-items: center; justify-content: space-between; gap: 5px; padding: 5px 7px; margin-bottom: 4px; border-radius: 7px; cursor: pointer; font-size: 11px; color: var(--theme-text-primary, #2b2015); border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent); background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.08)) 60%, transparent); }
    .aw-mini-item:hover { background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.16)) 75%, transparent); }
    .aw-mini-item--sel {
    border-color: var(--theme-primary-bg, #967238); box-shadow: 0 0 0 1px color-mix(in srgb, var(--theme-primary-bg, #967238) 36%, transparent); font-weight: 700; }
    .aw-mini-item--locked { opacity: 0.72; }
    .aw-mini-detail {
    flex: 1; min-width: 0; overflow-y: auto; padding: 9px 12px 18px; }
    .aw-mj-meta {
    margin-top: 7px; padding: 6px 8px; border-radius: 8px; display: flex; flex-direction: column; gap: 3px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent); background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.06)) 65%, transparent); font-size: 10.5px; line-height: 1.5; color: var(--theme-text-secondary, #4b3a28); }
    .aw-mj-chip {
    display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 9.5px; font-weight: 700; margin-right: 4px; background: color-mix(in srgb, var(--theme-primary-bg, #967238) 13%, transparent); color: var(--theme-primary-bg, #967238); }
    .aw-mj-quote {
    margin-top: 7px; padding: 7px 9px; border-radius: 8px; font-style: italic; font-size: 11px; line-height: 1.6; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 80%, transparent); border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #967238) 70%, transparent); color: var(--theme-text-secondary, #4b3a28); }
    .aw-mj-sec {
    margin-top: 7px; padding: 6px 8px; border-radius: 8px; font-size: 11px; line-height: 1.62; border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent); color: var(--theme-text-secondary, #4b3a28); }
    .aw-mj-hook {
    margin-top: 7px; padding: 6px 8px; border-radius: 8px; font-size: 10.8px; line-height: 1.58; background: color-mix(in srgb, var(--theme-primary-bg, #967238) 8%, transparent); border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #967238) 24%, transparent); color: var(--theme-text-secondary, #4b3a28); }
    .aw-mj-lbl {
    font-size: 10px; font-weight: 800; letter-spacing: 0.4px; color: var(--theme-primary-bg, #967238); margin-bottom: 2px; }
    .aw-mini-detail--parchment {
    background: color-mix(in srgb, var(--theme-surface-muted, rgba(190, 155, 100, 0.12)) 55%, transparent); }
    .aw-mini-detail--parchment .aw-mj-quote {
    border-left: 2px double var(--theme-primary-bg, #967238); border-right: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); border-radius: 2px; font-style: normal; }
    .aw-mini-detail--parchment .aw-mj-sec, .aw-mini-detail--parchment .aw-mj-meta {
    border-style: double; border-width: 3px; border-radius: 4px; }
    .aw-mj-scroll-div {
    text-align: center; font-size: 10px; letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0; }
    .aw-mj-table {
    width: 100%; border-collapse: collapse; margin-top: 7px; font-size: 10.5px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent); }
    .aw-mj-table th, .aw-mj-table td {
    padding: 4px 6px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent); vertical-align: top; text-align: left; }
    .aw-mj-table th {
    width: 68px; font-weight: 700; color: var(--theme-primary-bg, #967238); background: color-mix(in srgb, var(--theme-primary-bg, #967238) 8%, transparent); }
    .aw-mj-para {
    white-space: pre-wrap; line-height: 1.68; font-size: 11px; margin-top: 6px; padding: 7px 9px; border-radius: 6px; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.08)) 65%, transparent); }
    .aw-mini-foot-grip {
    position: absolute; right: 5px; bottom: 5px; z-index: 3; width: 15px; height: 15px; display: flex; align-items: center; justify-content: center; cursor: nwse-resize; font-size: 10px; line-height: 1; opacity: 0.6; color: var(--theme-text-muted, #7d6b56); border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent); border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent); border-bottom-right-radius: 4px; touch-action: none; user-select: none; }
    .aw-mini-foot-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #967238); }
  `; ensureVersionedStyle(doc, {
    id: TF_STYLE_ID,
    verAttr: 'data-aw-tf-ver',
    ver: TF_STYLE_VER,
    css,
    appendTo: doc.head || doc.documentElement
  }); return prev ? 'updated' : 'injected';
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
  if (!scope) return null; try { return scope.querySelectorAll(selector).length; }
  catch (e) { return null; }
}
function debugAlternativeStructures(doc) {
  const selectors = ['[mesid]', '.mes', '.chat-message', '[role="log"]', 'iframe', 'iframe:not([src]), iframe[srcdoc]']; const counts = Object.fromEntries(selectors.map(selector => [selector, debugSelectorCount(doc, selector)])); const shadow = { visitedElements: 0, openRoots: 0, mesTextCount: 0, samples: [], truncated: false }; const pending = []; let el = doc?.documentElement; while (el && shadow.visitedElements < TF_DEBUG_SHADOW_LIMIT) {
    shadow.visitedElements++; const root = el.shadowRoot; if (root) {
      const mesTextCount = debugSelectorCount(root, '.mes_text'); shadow.openRoots++; shadow.mesTextCount += mesTextCount || 0; if (shadow.samples.length < 5) shadow.samples.push({ host: debugDescribeElement(el), mesTextCount });
    }
    if (el.nextElementSibling) pending.push(el.nextElementSibling); if (root?.firstElementChild) pending.push(root.firstElementChild); el = el.firstElementChild || pending.pop();
  }
  shadow.truncated = Boolean(el); return { href: debugDocHref(doc), selectors: counts, shadow };
}
function formatCreatureImage(entry, concealed, surface, options = {}) {
  // Legacy cards retain the historical silhouette; reveal URLs never leave the DTO projection.
  if (concealed) {
    if (!entry?.imageUrl) return ''; return `<div class="aw-pop-img-wrap aw-pop-img-wrap--creature aw-pop-img-wrap--silhouette" data-aw-creature-image="1"><img class="aw-pop-img aw-pop-img--contain aw-pop-img--silhouette aw-codex-img--silhouette" src="${esc(entry.imageUrl)}" alt="" aria-hidden="true" loading="lazy"></div>`;
  }
  const urls = publicTermImageUrls(entry);
  if (!urls.length) return '';
  return `<div class="aw-pop-img-wrap aw-pop-img-wrap--creature" data-aw-creature-image="1" data-aw-creature-image-zoom="1" data-aw-image-urls="${esc(JSON.stringify(urls))}" title="点击查看大图"><img class="aw-pop-img aw-pop-img--contain" src="${esc(urls[0])}" alt="${esc(entry.name)}" loading="lazy"><span class="aw-pop-img-hint">点击看大图</span></div>`;
}
function formatFallbackImage(entry, concealed, extraClass = '') {
  if (concealed) return ''; const urls = publicTermImageUrls(entry); if (!urls.length) return ''; return `<div class="aw-pop-img-wrap ${extraClass}" data-aw-pop-zoom="1" data-aw-image-zoom="1" data-aw-image-urls="${esc(JSON.stringify(urls))}" title="点击查看大图"><img class="aw-pop-img" src="${esc(urls[0])}" alt="${esc(entry.name)}" loading="lazy"><span class="aw-pop-img-hint">点击看大图</span></div>`;
}
function bindLegacyCreatureSilhouetteError(container) {
  const wrap = container?.querySelector('[data-aw-creature-image]'); const img = wrap?.querySelector('img') || container?.querySelector('.aw-pop-img--silhouette'); if (!wrap || !img) return; img.onerror = () => { if (typeof wrap.remove === 'function') wrap.remove(); };
}
function bindImageFallback(container, entry, onOpen) {
  const wrap = container?.querySelector('[data-aw-pop-zoom]') || container?.querySelector('[data-aw-creature-image]') || container?.querySelector('[data-aw-image-urls]');
  // Some host/test DOMs flatten generated HTML; do not require img to be a descendant of wrap.
  const img = wrap?.querySelector('img') || container?.querySelector('.aw-pop-img'); if (!wrap || !img) return () => {}; let urls = []; try { urls = JSON.parse(wrap.getAttribute('data-aw-image-urls') || '[]'); } catch (error) { /* invalid markup */ }
  if (!Array.isArray(urls) || !urls.length) urls = publicTermImageUrls(entry); let index = Math.max(0, urls.indexOf(img.getAttribute('src'))); const open = () => {
    const url = urls[index] || img.getAttribute('src'); if (url && typeof onOpen === 'function') onOpen(url);
  }; img.onerror = () => {
    index++; if (index < urls.length) img.src = urls[index]; else wrap.remove();
  }; if (wrap.getAttribute('data-aw-creature-image-zoom') === '1' || wrap.getAttribute('data-aw-image-zoom') === '1' || wrap.getAttribute('data-aw-pop-zoom') === '1') wrap.onclick = ev => {
    ev.stopPropagation(); open();
  }; return () => { img.onerror = null; wrap.onclick = null; };
}
function bindCreatureImage(container, entry, doc, subtitle, onLightbox) {
  const wrap = container.querySelector('[data-aw-creature-image]'); if (!wrap) return; bindImageFallback(container, entry, url => {
    const lightbox = openImageLightbox(doc, url, entry.name, subtitle); lightbox?.setAttribute?.('data-aw-creature-lightbox', entry.codexId); onLightbox?.(lightbox);
  });
}
function openImageLightbox(doc, imageUrl, title, subtitle) {
  if (!doc || !imageUrl) return null; ensureTextFloatStyles(doc); return openAwImageLightbox(doc, imageUrl, title, subtitle);
}
// Frontend-only public term projection. Raw DTOs never become hidden search text.
const PUBLIC_DOMAINS = Object.freeze(['weather', 'phenology', 'monster', 'plant', 'material']); const PUBLIC_DOMAIN_LABELS = Object.freeze({ weather: '天象', phenology: '现象', monster: '魔物', creature: '魔物', plant: '植物', material: '材料' }); function publicTermArray(value) { return Array.isArray(value) ? value : []; }
function publicTermId(entry) { return String(entry?.codexId ?? entry?.id ?? entry?.w3Id ?? entry?.sourceKey ?? entry?.name ?? ''); }
function publicTermCodexState(api, domain) {
  if (!api?.codex?.getDomainCodex) return {}; try { return api.codex.getDomainCodex(domain) || {}; } catch (error) { return {}; }
}
function publicTermEvaluatedState(api, domain, legacy) {
  try { return api?.domains?.getEvaluatedState?.(domain) || legacy?.() || {}; } catch (error) { return {}; }
}
function publicTermUnlocked(codex, entry, domain, state) {
  const name = entry?.name, id = publicTermId(entry); if (domain === 'monster') return Boolean(codex.unlocked?.[id] || codex.unlocked?.[name] || state.unlocked?.[id] || state.unlocked?.[name]); if (codex.unlocked?.[name] != null || codex.unlocked?.[id] != null) return Boolean(codex.unlocked[name] || codex.unlocked[id]); const pickedIds = publicTermArray(state?.pickedIds); const picked = publicTermArray(state?.picked).map(row => row?.id || row?.codexId || row?.entryId || row?.name); const seen = publicTermArray(codex.seen).concat(publicTermArray(codex.records).map(row => row?.entryId || row?.id)); const current = publicTermArray(state?.all).concat(publicTermArray(state?.candidates)).filter(row => row?.picked || row?.selected)
    .map(row => row?.id || row?.entryId || row?.entry?.id || row?.entry?.name); return [id, name].some(key => key && (pickedIds.includes(key) || picked.includes(key) || seen.includes(key) || current.includes(key)));
}
function publicTermCreatureLights(codex, state, entry) {
  const light = codex.fragmentLights?.[publicTermId(entry)] || state.fragmentLights?.[publicTermId(entry)] || {}; const manual = light.manual && typeof light.manual === 'object' ? light.manual : {}; const encounter = light.encounter && typeof light.encounter === 'object' ? light.encounter : {}; return { manual, encounter, keys: new Set([...Object.keys(manual), ...Object.keys(encounter)]) };
}
function publicTermVisibleFragments(entry, lights, unlocked) {
  return unlocked ? publicTermArray(entry?.fragments).filter(fragment => lights.keys.has(fragment.key)) : [];
}
function publicTermImageUrls(entry) {
  const values = publicTermArray(entry?.imageUrls).concat(entry?.imageUrl || []); return [...new Set(values.map(value => String(value || '').trim()).filter(value => /^https?:\/\/[^\s"'<>]+$/i.test(value)))];
}
function publicTermSearchText(entry, domain, unlocked, fragments) {
  if (!unlocked) return ''; const values = domain === 'monster'
    ? [entry.name, ...fragments.map(fragment => fragment.label), ...fragments.map(fragment => fragment.name)]
    : [entry.name, entry.category, entry.categoryLabel, entry.severityLabel, entry.grade, entry.classification,
      entry.summary, entry.hook, entry.appearance, entry.usage, entry.travelerNote,
      entry.fields?.['景象'], entry.fields?.['核心定义'], entry.fields?.['外观特征'], entry.fields?.['特性与用途']]; return values.filter(value => typeof value === 'string' && value.trim()).join('\n');
}
function publicTermImageUnmasked(codex, entry, domain, state, unlocked, lights) {
  if (!unlocked) return false;
  const id = publicTermId(entry), name = entry?.name;
  if (domain === 'monster') {
    if (lights?.keys?.has('appearance')) return true;
    if (codex?.imageUnmasked && Object.prototype.hasOwnProperty.call(codex.imageUnmasked, id)) return Boolean(codex.imageUnmasked[id]);
    const card = state?.unlocked?.[id] ?? codex?.unlocked?.[id];
    if (card && typeof card === 'object' && Object.prototype.hasOwnProperty.call(card, 'imageUnmasked')) return Boolean(card.imageUnmasked);
    return true;
  }
  if (domain === 'plant') {
    for (const key of [id, name].filter(Boolean)) {
      if (codex?.imageUnmasked && Object.prototype.hasOwnProperty.call(codex.imageUnmasked, key)) return Boolean(codex.imageUnmasked[key]);
      if (state?.imageUnmasked && Object.prototype.hasOwnProperty.call(state.imageUnmasked, key)) return Boolean(state.imageUnmasked[key]);
    }
  }
  return true;
}
function buildPublicTermIndex({ api, catalogs = {}, legacy = {} } = {}) {
  const codexCache = new Map();
  const getCodex = backendDomain => {
    if (!codexCache.has(backendDomain)) codexCache.set(backendDomain, backendDomain === 'weather' && !api?.codex?.getDomainCodex && legacy.weatherCodex
      ? legacy.weatherCodex() : publicTermCodexState(api, backendDomain));
    return codexCache.get(backendDomain);
  };
  const rows = []; const add = (entry, domain, backendDomain, state) => {
    if (!entry || typeof entry.name !== 'string' || !entry.name.trim() || entry.disabled || (entry.role && entry.role !== 'entry')) return; const codex = getCodex(backendDomain); const unlocked = publicTermUnlocked(codex, entry, domain, state); const lights = domain === 'monster' ? publicTermCreatureLights(codex, state, entry) : { manual: {}, encounter: {}, keys: new Set() }; const imageUnmasked = publicTermImageUnmasked(codex, entry, domain, state, unlocked, lights); const fragments = publicTermVisibleFragments(entry, lights, unlocked); rows.push({ domain, backendDomain, entry, codex, state, unlocked, imageUnmasked, lights, fragments,
      imageUrls: publicTermImageUrls(entry), searchText: publicTermSearchText(entry, domain, unlocked, fragments) });
  }; const weather = catalogs.weather || legacy.weather?.(), phenology = catalogs.phenology || legacy.phenology?.(); const creature = catalogs.creature || legacy.creature?.(), material = catalogs.material || legacy.material?.(); const weatherState = publicTermEvaluatedState(api, 'weather'); const phenologyState = publicTermEvaluatedState(api, 'phenology', legacy.phenologyState); const creatureState = publicTermEvaluatedState(api, 'creature', legacy.creatureState); const materialState = publicTermEvaluatedState(api, 'material'); for (const entry of publicTermArray(weather?.all ?? weather?.enabled)) add(entry, 'weather', 'weather', weatherState); for (const entry of publicTermArray(phenology?.all ?? phenology?.enabled)) add(entry, 'phenology', 'phenology', phenologyState); for (const entry of publicTermArray(creature?.all ?? creature?.entries)) {
    if (entry.subkind === 'plant' || entry.subdomain === 'plant' || entry.domain === 'plant') add(entry, 'plant', 'material', materialState); else add(entry, 'monster', 'creature', creatureState);
  }
  for (const entry of publicTermArray(material?.all ?? material?.enabled)) {
    if (entry.subkind === 'plant' || entry.domain === 'creature') {
      if (!rows.some(row => row.domain === 'plant' && publicTermId(row.entry) === publicTermId(entry))) add(entry, 'plant', 'material', materialState);
    } else add(entry, 'material', 'material', materialState);
  }
  rows.sort((a, b) => b.entry.name.length - a.entry.name.length || PUBLIC_DOMAINS.indexOf(a.domain) - PUBLIC_DOMAINS.indexOf(b.domain)); const byName = new Map();
  const registerTerm = (term, row) => {
    const key = String(term || '').trim();
    if (!key) return;
    const list = byName.get(key) || [];
    if (!list.some(item => item.domain === row.domain && publicTermId(item.entry) === publicTermId(row.entry))) list.push(row);
    byName.set(key, list);
  };
  for (const row of rows) {
    registerTerm(row.entry.name, row);
    for (const alias of publicTermArray(row.entry.aliases)) registerTerm(alias, row);
  }
  return { rows, byName, domains: PUBLIC_DOMAINS, labels: PUBLIC_DOMAIN_LABELS };
}
function tfNormalizeMiniDomain(domain) {
  const aliases = { creature: 'monster', phenomena: 'phenology', flora: 'plant' };
  const value = String(domain || '').trim();
  return aliases[value] || value || 'weather';
}

function tfMiniDomainLabel(index, domain) {
  const id = tfNormalizeMiniDomain(domain);
  return (index && index.labels && index.labels[id]) || PUBLIC_DOMAIN_LABELS[id] || '天象';
}

function findPublicTermRows(index, name, domain) {
  const rows = index?.byName?.get?.(name) || []; if (!domain) return rows[0] ? [rows[0]] : []; const aliases = domain === 'creature' ? ['monster', 'plant'] : domain === 'phenomena' ? ['phenology'] : [domain]; const exact = rows.find(row => aliases.includes(row.domain)); return exact ? [exact] : [];
}
function publicTermLabel(row) {
  if (!row || !row.entry) return ''; const name = String(row.entry.name || ''); const cleanMacro = (raw, fallback) => (typeof normalizeMacroCategory === 'function'
    ? normalizeMacroCategory(raw, name, fallback)
    : (String(raw || '').split(/\s*[-－—~～·/／|｜]\s*/)[0].trim() || fallback)); if (row.domain === 'monster') return row.unlocked ? (row.entry.category || '魔物') : cleanMacro(row.entry.category, '魔物'); if (row.domain === 'plant' || row.domain === 'material') return PUBLIC_DOMAIN_LABELS[row.domain]; if (row.domain === 'phenology') {
    const rawCat = row.entry.categoryLabel || row.entry.category || '现象'; return row.unlocked ? rawCat : cleanMacro(rawCat, '现象');
  }
  return TF_TIER_LABELS[row.entry.tier] || row.entry.tierLabel || cleanMacro(row.entry.tier, '天象');
}
function createTextFloatController(host, options) {
  const opts = options || {}; const TF = {
    doc: null,
    chatRoot: null,
    observer: null,
    popover: null,
    miniCodex: null,
    miniOpen: false,
    miniSelectedName: '',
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
  }; const debug = { discovery: null, style: null, observer: null, scan: null, click: null }; let debugDiscoveryKey = ''; let debugHadTarget = false; let debugMatcherVersion = 0; let debugLastScanState = ''; let debugLastScanDetail = ''; let debugLastScanLogAt = 0; let debugPopoverPosition = null; function debugLog(event, value, level = 'debug') {
    // Diagnostics remain available through getDebugReport/getDiagSnapshot, but
    // console output is deliberately opt-in for normal play and automated runs.
    const enabled = opts.debug === true || opts.textFloatDebug === true || opts.enableDebug === true; if (!enabled || typeof console === 'undefined') return; const log = console[level] || console.log; if (typeof log === 'function') log.call(console, TF_DEBUG_PREFIX, event, value);
  }
  function getDebugReport() {
    return JSON.parse(JSON.stringify(debug));
  }
  function getDiagSnapshot() {
    const dbg = getDebugReport(); return {
      docFound: Boolean(dbg && dbg.style),
      debug: dbg
    };
  }
  function readSharedPrefs() {
    const p = opts.api?.store?.getPrefs?.(); return (p && typeof p === 'object') ? p : {};
  }
  function getWeatherCatalog() {
    return opts.api?.domains?.getCatalog?.('weather') || (typeof opts.getCatalog === 'function' ? opts.getCatalog() : null);
  }
  function getWeatherCodex() {
    return opts.api?.codex?.getDomainCodex?.('weather') || (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
  }
  function getIconMode() {
    const p = readSharedPrefs(); if (typeof p.iconMode === 'string' && p.iconMode) return p.iconMode; return typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
  }
  function getCodexEnabled() {
    const p = readSharedPrefs(); if (typeof p.modCodexEntry === 'boolean') return p.modCodexEntry; return typeof opts.getCodexEnabled === 'function' ? Boolean(opts.getCodexEnabled()) : true;
  }
  function getWeatherBracket() {
    const p = readSharedPrefs(); if (typeof p.weatherBracket === 'string' && p.weatherBracket) return p.weatherBracket; return typeof opts.getWeatherBracket === 'function'
      ? (opts.getWeatherBracket() || DEFAULT_WEATHER_BRACKET)
      : DEFAULT_WEATHER_BRACKET;
  }
  function ensureStyle(targetChanged = false) {
    const doc = TF.doc; const action = ensureTextFloatStyles(doc); const style = doc.getElementById(TF_STYLE_ID); const parent = style && (style.parentElement || style.parentNode); const previous = debug.style; const snapshot = {
      id: TF_STYLE_ID,
      version: TF_STYLE_VER,
      href: debugDocHref(doc),
      isSameAsScriptDoc: typeof document !== 'undefined' && doc === document,
      parent: debugDescribeElement(parent),
      inHead: Boolean(parent && parent === doc.head)
    }; if (targetChanged || action !== 'reused' || !previous ||
        Object.keys(snapshot).some(key => JSON.stringify(snapshot[key]) !== JSON.stringify(previous[key]))) {
      debug.style = { ...snapshot, action }; debugLog('ensureStyle', debug.style);
    }
  }
  function getTfStorage() {
    return getUiStorage(host, TF.doc && TF.doc.defaultView);
  }
  function clampFontSize(v) {
    const n = Number(v); if (!isFinite(n)) return 15; return Math.max(12, Math.min(22, Math.round(n)));
  }
  function resolveFontSize() {
    const p = readSharedPrefs(); if (p.textFloatFontSize != null && isFinite(Number(p.textFloatFontSize))) {
      return clampFontSize(p.textFloatFontSize);
    }
    if (typeof opts.getFontSize === 'function') {
      const ext = opts.getFontSize(); if (ext != null && isFinite(Number(ext))) return clampFontSize(ext);
    }
    return clampFontSize(TF.prefs.fontSize || 15);
  }
  function loadTfPrefs() {
    try {
      const shared = readSharedPrefs(); if (shared.textFloatFontSize != null && isFinite(Number(shared.textFloatFontSize))) {
        TF.prefs.fontSize = clampFontSize(shared.textFloatFontSize);
      }
      const st = getTfStorage(); if (!st) return; const raw = st.getItem(TF_PREFS_KEY); if (!raw) return; const o = JSON.parse(raw); if (!o || typeof o !== 'object') return; if (typeof o.popWidth === 'number' && isFinite(o.popWidth)) {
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
      const st = getTfStorage(); if (!st) return; st.setItem(TF_PREFS_KEY, JSON.stringify(TF.prefs));
    } catch (e) { /* ignore */ }
  }
  function applySizeVars(el, kind) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return; const fs = resolveFontSize(); el.style.setProperty('--aw-float-fs', fs + 'px'); if (kind === 'pop') {
      el.style.setProperty('--aw-pop-w', Math.round(TF.prefs.popWidth) + 'px'); el.style.setProperty('--aw-pop-mh', Math.round(TF.prefs.popMaxHeight > 0 ? TF.prefs.popMaxHeight : 300) + 'px');
    } else if (kind === 'mini') {
      el.style.setProperty('--aw-mini-w', Math.round(TF.prefs.miniWidth) + 'px'); el.style.setProperty('--aw-mini-h', Math.round(TF.prefs.miniHeight) + 'px');
    }
  }
  function setFontSize(nextFs) {
    TF.prefs.fontSize = clampFontSize(nextFs); saveTfPrefs(); if (TF.popover) applySizeVars(TF.popover, 'pop'); if (TF.miniCodex) applySizeVars(TF.miniCodex, 'mini'); return TF.prefs.fontSize;
  }
  function clampFloatingBoxInViewport(boxEl, kind) {
    const doc = TF.doc; if (!boxEl || !boxEl.style || !doc) return;
    const Win = doc.defaultView || host; const vw = (Win && Win.innerWidth) || 960; const vh = (Win && Win.innerHeight) || 720;
    const marginX = 10; const marginY = kind === 'mini' ? 12 : 10;
    if (kind === 'mini' && typeof boxEl.style.setProperty === 'function') {
      boxEl.style.maxWidth = Math.max(240, vw - marginX * 2) + 'px';
      boxEl.style.maxHeight = Math.max(200, vh - marginY * 2) + 'px';
    }
    const r = typeof boxEl.getBoundingClientRect === 'function' ? boxEl.getBoundingClientRect() : null;
    const bw = Math.min(vw - marginX * 2, (r && r.width) || boxEl.offsetWidth || (kind === 'mini' ? TF.prefs.miniWidth : TF.prefs.popWidth) || 320);
    const bh = Math.min(vh - marginY * 2, (r && r.height) || boxEl.offsetHeight || (kind === 'mini' ? TF.prefs.miniHeight : TF.prefs.popMaxHeight) || 240);
    const curLeft = parseFloat(boxEl.style.left); const curTop = parseFloat(boxEl.style.top);
    if (Number.isFinite(curLeft)) boxEl.style.left = Math.round(Math.max(marginX, Math.min(vw - bw - marginX, curLeft))) + 'px';
    if (Number.isFinite(curTop)) boxEl.style.top = Math.round(Math.max(marginY, Math.min(vh - bh - marginY, curTop))) + 'px';
  }
  function wireCornerResize(gripEl, boxEl, kind) {
    if (!gripEl || !boxEl || !TF.doc) return; wireBoxCornerResize(TF.doc, boxEl, gripEl, {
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
        const Win = TF.doc && TF.doc.defaultView || host;
        const maxW = Math.max(240, ((Win && Win.innerWidth) || 960) - 20);
        const maxH = Math.max(200, ((Win && Win.innerHeight) || 720) - 24);
        const cw = Math.min(w, maxW), ch = Math.min(h, maxH);
        if (kind === 'pop') {
          TF.prefs.popWidth = cw; TF.prefs.popMaxHeight = ch;
        } else {
          TF.prefs.miniWidth = cw; TF.prefs.miniHeight = ch; const bodyEl = boxEl.querySelector ? boxEl.querySelector('.aw-mini-body') : null; if (bodyEl && bodyEl.classList) {
            if (TF.prefs.miniWidth < 370) bodyEl.classList.add('aw-mini-body--stack'); else bodyEl.classList.remove('aw-mini-body--stack');
          }
        }
        applySizeVars(boxEl, kind);
        clampFloatingBoxInViewport(boxEl, kind);
      },
      onEnd: () => { TF.resizing = false; clampFloatingBoxInViewport(boxEl, kind); saveTfPrefs(); }
    });
  }
  function isEnabled() {
    const p = readSharedPrefs(); if (typeof p.modTextFloat === 'boolean') return p.modTextFloat; return typeof opts.getEnabled === 'function' ? Boolean(opts.getEnabled()) : true;
  }
  function findChatDoc() {
    const scriptDoc = typeof document !== 'undefined' ? document : null; const docs = collectAccessibleDocs(host, scriptDoc, { includeParent: false }); let found = null, skipped = 0, selectedDoc = null; const documents = [], probes = [], probedDocs = new Set(); const probeDocs = sourceDocs => {
      for (const doc of sourceDocs) {
        try {
          if (!doc || probedDocs.has(doc)) continue; probedDocs.add(doc); const chat = doc.querySelector('#chat'), capture = documents.length < TF_DEBUG_DOC_LIMIT; const info = capture ? { href: debugDocHref(doc), hasChatEl: Boolean(chat), mesTextCount: debugSelectorCount(doc, '.mes_text'), isSameAsScriptDoc: doc === scriptDoc } : null; if (capture) documents.push(info); if (probes.length < 3 && !probes.includes(doc)) probes.push(doc); if (!found && (chat || doc.querySelector('.mes_text'))) {
            found = { doc, root: chat || doc.body || doc.documentElement }; selectedDoc = info;
          }
        } catch (e) { skipped++; }
      }
    }; probeDocs(docs); if (!found) {
      const fallbackDocs = collectAccessibleDocs(host, scriptDoc, { includeParent: true }); for (const doc of fallbackDocs) if (!docs.includes(doc)) docs.push(doc); probeDocs(fallbackDocs);
    }
    const snapshot = { windowCount: docs.length, skippedWindowCount: skipped, readableDocCount: docs.length - skipped, omittedDocCount: Math.max(0, docs.length - skipped - documents.length), documents, selectedDoc, chatRoot: debugDescribeElement(found?.root), error: found ? null : '未能定位到任何 #chat 或 .mes_text' }; if (!found) {
      if (scriptDoc && !probes.includes(scriptDoc)) probes[2] = scriptDoc; snapshot.alternatives = probes.filter(Boolean).map(debugAlternativeStructures);
    }
    const key = JSON.stringify(snapshot); const changed = found && (!debugHadTarget || TF.doc !== found.doc || TF.chatRoot !== found.root); if (changed || (!found && debugDiscoveryKey !== key)) debugLog('findChatDoc', snapshot, found ? 'debug' : 'error'); debug.discovery = snapshot; debugDiscoveryKey = key; debugHadTarget = Boolean(found); return found;
  }
  function getEnabledCreatureState() {
    const state = opts.api?.domains?.getEvaluatedState?.('creature')
      || (typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null); return state && state.enabled ? state : null;
  }
  function buildCatalogMatcher() {
    const get = id => opts.api?.domains?.getCatalog?.(id); const index = buildPublicTermIndex({ api: opts.api, catalogs: {
      weather: get('weather') || getWeatherCatalog(), phenology: get('phenology'),
      creature: get('creature'), material: get('material')
    }, legacy: { weather: getWeatherCatalog, weatherCodex: getWeatherCodex,
      creature: () => ({ entries: getEnabledCreatureState()?.entries || [] }), creatureState: getEnabledCreatureState } }); TF.publicIndex = index; const bracket = parseBracketPair(getWeatherBracket()); const names = [...index.byName.entries()].filter(([name, rows]) => name.length >= 2 && rows.some(row => row.domain !== 'weather' || row.entry.name === name)).map(([name]) => name); const visibility = index.rows.map(row => [row.domain, publicTermId(row.entry), row.unlocked, row.fragments.map(item => item.key)]); const sig = JSON.stringify([bracket.raw, names, visibility]); const changed = sig !== TF.lastCatSig; if (changed) {
      TF.lastCatSig = sig; TF.compiledNames = names; debugMatcherVersion++;
    }
    return { sig, changed, names: TF.compiledNames, index, bracket, enabledCount: index.rows.length };
  }
  function unwrapContainer(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return; const spans = Array.from(root.querySelectorAll('.aw-lore-term')); if (!spans.length) return; const doc = root.ownerDocument || TF.doc; TF.mutating = true; try {
      for (const sp of spans) {
        const parent = sp.parentNode || sp.parentElement; if (!parent || !doc || typeof doc.createTextNode !== 'function') continue; const txt = doc.createTextNode(sp.textContent || ''); if (typeof parent.replaceChild === 'function') {
          parent.replaceChild(txt, sp);
        } else if (typeof sp.remove === 'function') {
          parent.insertBefore(txt, sp); sp.remove();
        }
        if (typeof parent.normalize === 'function') parent.normalize();
      }
    } finally {
      TF.mutating = false;
    }
  }
  function closeMiniCodex() {
    TF.miniOpen = false; if (TF.miniCodex) TF.miniCodex.style.display = 'none';
  }
  function clearAllHighlights() {
    const messages = new Set(); for (const scope of [TF.chatRoot, TF.doc]) {
      if (!scope || typeof scope.querySelectorAll !== 'function') continue; for (const el of scope.querySelectorAll('.mes_text')) messages.add(el);
    }
    for (const el of messages) {
      delete el._awLoreSig; unwrapContainer(el);
    }
    closeMiniCodex(); hidePopover(true); if (TF.doc) {
      const lb = TF.doc.getElementById('__aw_lightbox__'); if (lb) lb.style.display = 'none';
    }
  }
  function cancelCloseTimer() {
    if (TF.closeTimer) {
      clearTimeout(TF.closeTimer); TF.closeTimer = null;
    }
  }
  function scheduleClosePopover() {
    if (TF.resizing || TF.dragging || TF.miniOpen) return; cancelCloseTimer(); TF.closeTimer = setTimeout(() => {
      if (TF.resizing || TF.dragging || TF.miniOpen) return; hidePopover(true);
    }, 180);
  }
  function wireFloatingDrag(handleEl, boxEl) {
    const doc = TF.doc; if (!handleEl || !boxEl || !doc) return; const win = doc.defaultView || host; bindPointerDragSession(handleEl, boxEl, {
      doc, host: win, threshold: 2, dragCleanupTarget: boxEl,
      enabled: ev => {
        let cur = ev?.target; while (cur && cur !== handleEl && cur !== boxEl) {
          const tag = String(cur.tagName || '').toUpperCase(); if (['BUTTON', 'INPUT', 'SELECT', 'A'].includes(tag)) return false; if (cur.getAttribute?.(['data-aw-pop-jump', 'data-aw-pop-close', 'data-aw-mc-act', 'data-aw-mc-domain', 'data-aw-tf-resize'].find(key => cur.getAttribute(key)))) return false; cur = cur.parentElement || cur.parentNode;
        }
        return true;
      },
      onStart: (pt, ev, session) => {
        cancelCloseTimer(); const rect = boxEl.getBoundingClientRect?.(); session.startLeft = rect?.width > 0 ? rect.left : (parseFloat(boxEl.style.left) || 10); session.startTop = rect?.height > 0 ? rect.top : (parseFloat(boxEl.style.top) || 10); session.boxW = rect?.width > 0 ? rect.width : (boxEl.offsetWidth || 268); session.boxH = rect?.height > 0 ? rect.height : (boxEl.offsetHeight || 160); TF.dragging = true;
      },
      onMove: (pt, dx, dy, ev, session) => {
        const vw = win?.innerWidth || 960, vh = win?.innerHeight || 720; const left = Math.round(Math.max(6, Math.min(Math.max(6, vw - session.boxW - 6), session.startLeft + dx))); const top = Math.round(Math.max(6, Math.min(Math.max(6, vh - session.boxH - 6), session.startTop + dy))); Object.assign(boxEl.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' }); if (boxEl === TF.popover) debugPopoverPosition = Object.assign({}, debugPopoverPosition || {}, { left, top });
      },
      onEnd: () => { TF.dragging = false; },
      onCancel: () => { TF.dragging = false; }
    });
  }
  function hidePopover(immediate) {
    if (!immediate) {
      scheduleClosePopover(); return;
    }
    cancelCloseTimer(); if (TF.popover) {
      TF.popover.style.display = 'none'; if (TF.activeCreatureProgress) TF.popover.innerHTML = '';
    }
    TF.activeTermEl = null; TF.activeName = ''; TF.activeFromClick = false; TF.activeDomain = ''; TF.activePublicSignature = ''; TF.activeCreatureProgress = null;
  }
  function positionPopover(termEl) {
    const pop = TF.popover; const doc = TF.doc; if (!pop || !termEl || !doc) return; const Win = doc.defaultView || host; const vw = (Win && Win.innerWidth) || 960; const vh = (Win && Win.innerHeight) || 720; const rect = typeof termEl.getBoundingClientRect === 'function'
      ? termEl.getBoundingClientRect()
      : { left: 100, top: 100, right: 160, bottom: 120, width: 60, height: 20 }; const popW = Math.min(TF.prefs.popWidth || 268, vw - 20); const popH = (pop.offsetHeight && pop.offsetHeight > 20) ? pop.offsetHeight : 140; let left = rect.left; if (left + popW > vw - 10) left = Math.max(10, vw - popW - 10); if (left < 10) left = 10; let top = rect.bottom + 6; if (top + popH > vh - 10 && rect.top - popH - 6 >= 10) {
      top = rect.top - popH - 6;
    } else if (top + popH > vh - 10) {
      top = Math.max(10, vh - popH - 10);
    }
    const roundedLeft = Math.round(left); const roundedTop = Math.round(top); pop.style.left = roundedLeft + 'px'; pop.style.top = roundedTop + 'px'; pop.style.transform = 'none'; debugPopoverPosition = {
      left: roundedLeft,
      top: roundedTop,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
    };
  }
  function positionMiniCodex(anchorEl) {
    const mc = TF.miniCodex; const doc = TF.doc; if (!mc || !doc) return; const Win = doc.defaultView || host; const vw = (Win && Win.innerWidth) || 960; const vh = (Win && Win.innerHeight) || 720; const mcW = Math.min(TF.prefs.miniWidth || 460, vw - 20); const mcH = Math.min(TF.prefs.miniHeight || 360, vh - 24); const refEl = (TF.popover && TF.popover.style.display === 'block' && TF.popover) || anchorEl; const rect = (refEl && typeof refEl.getBoundingClientRect === 'function')
      ? refEl.getBoundingClientRect()
      : { left: 40, right: 300, top: 80, bottom: 200 }; let left = rect.right + 10; if (left + mcW > vw - 10) {
      left = rect.left - mcW - 10;
    }
    if (left < 10) {
      left = Math.max(10, Math.round((vw - mcW) / 2));
    }
    let top = rect.top; if (top + mcH > vh - 12) top = Math.max(12, vh - mcH - 12); if (top < 12) top = 12; mc.style.left = Math.round(left) + 'px'; mc.style.top = Math.round(top) + 'px'; mc.style.transform = 'none';
    clampFloatingBoxInViewport(mc, 'mini');
  }
  function getActiveCodexTheme() {
    try {
      const shared = readSharedPrefs(); const stTheme = shared.codexTheme; if (stTheme === 'journal' || stTheme === 'parchment' || stTheme === 'archive' || stTheme === 'minimal') return stTheme; if (typeof opts.getCodexTheme === 'function') {
        const t = opts.getCodexTheme(); if (t === 'journal' || t === 'parchment' || t === 'archive' || t === 'minimal') return t;
      }
    } catch (e) { /* ignore */ }
    return 'journal';
  }
  function findThemeSourceEl() {
    const tryDoc = d => {
      try {
        if (!d || !d.defaultView || typeof d.defaultView.getComputedStyle !== 'function') return null; const m = d.querySelector && d.querySelector('[data-page="map"]'); if (m) return { win: d.defaultView, el: m }; const cand = d.body || d.documentElement; if (cand && d.defaultView.getComputedStyle(cand).getPropertyValue('--theme-primary-bg').trim()) {
          return { win: d.defaultView, el: cand };
        }
      } catch (e) { /* ignore */ }
      return null;
    }; const explicitDoc = typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : null; const hit1 = tryDoc(explicitDoc); if (hit1) return hit1; try {
      const topW = host.top || host; const hitTop = tryDoc(topW && topW.document); if (hitTop) return hitTop; const fr = topW && topW.frames; if (fr) {
        for (let i = 0; i < fr.length && i < 30; i++) {
          const hitFr = tryDoc(fr[i] && fr[i].document); if (hitFr) return hitFr;
        }
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function syncThemeVarsTo(el) {
    if (!el) return; syncThemeVariablesTo(el, typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : TF.doc, host);
  }
  function ensurePopover() {
    const doc = TF.doc; if (!doc) return null; if (TF.popover && TF.popover.isConnected) return TF.popover;
    const pop = mountOverlayPortal(doc, host, {
      id: '__aw_text_popover__',
      zLayer: 'TEXT_POPOVER',
      attrs: { 'data-aw-ignore': '1' },
      ensureStyles: targetDoc => ensureTextFloatStyles(targetDoc),
      sourceDoc: typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : doc
    });
    if (!pop) return null;
    pop.onmouseenter = () => cancelCloseTimer(); pop.onmouseleave = () => scheduleClosePopover(); pop.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    }; TF.popover = pop; return pop;
  }
  function formatMiniDetailHtml(row, isRevealed, iconMode) {
    if (!row) return '<div style="opacity:0.7">未找到匹配条目。</div>'; const { entry, domain, unlocked, lights, fragments, codex } = row; const domainLabel = row.domain === 'weather' ? (TF_TIER_LABELS[entry.tier] || '天象') :
      row.domain === 'phenology' ? (entry.categoryLabel || '现象') : publicTermLabel(row); if (!isRevealed) {
      return `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        ${domain === 'weather' ? renderWeatherIcon('cloudy', iconMode, 16) : ''}
        <b style="font-size:12.5px">??? · 未知${esc(domainLabel)}</b>
        <span class="aw-pop-pill">未解锁</span>
      </div><div class="aw-mj-hook"><div class="aw-mj-lbl">探索提示</div><div>在故事中遭遇或采集后点亮收录；未点亮条目的名称与档案不会参与搜索。</div></div>`;
    }
    let h = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      ${domain === 'weather' ? renderWeatherIcon(entry.iconKey, iconMode, 16) : ''}
      <b style="font-size:13.5px">${esc(entry.name)}</b>
      <span class="aw-pop-pill">${esc(domainLabel)}</span>
      <span class="aw-pop-pill ${unlocked ? 'aw-pop-pill--unlocked' : ''}">${unlocked ? '已收录' : '临时全览'}</span>
    </div>`; const unlockInfo = domain === 'monster' ? codex.unlocked?.[publicTermId(entry)] : codex.unlocked?.[entry.name]; if (unlocked && (unlockInfo?.firstAt || unlockInfo?.region)) {
      h += `<div style="font-size:10px;opacity:0.75;margin-top:4px">★ 首次收录：${esc(unlockInfo.region || '阿斯塔利亚')} · ${escStamp(unlockInfo.firstAt || '')}</div>`;
    }
    if (domain === 'weather') {
      const regNames = (entry.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id); const regionHint = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '') || '待探索'); const monthHint = entry.months && entry.months.length ? `${entry.months.join('/')}月` : '全年皆可'; h += `<div style="font-size:10px;opacity:0.75;margin-top:4px">收录范围：${esc(regionHint)} ｜ 时令窗口：${esc(monthHint)}</div>`;
    }
    h += domain === 'monster' && row.imageUnmasked === false
      ? formatCreatureImage(entry, true, 'popover', { legacySilhouette: true })
      : formatFallbackImage(entry, false, domain === 'monster' ? 'aw-pop-img-wrap--creature' : ''); if (domain === 'monster') {
      // Browse-all is a local reveal, not a fragment unlock: keep every fragment masked.
      h += formatCreatureSections(entry, getActiveCodexTheme(), {
        mode: 'peek', canReveal: false, manual: unlocked ? lights.manual : {},
        encounter: unlocked ? lights.encounter : {}, browseAll: false
      });
    } else {
      const rendered = { ...entry, domain: domain === 'phenology' ? 'phenology' : domain === 'plant' ? 'creature' : domain }; h += formatLoreJournalHtml(rendered, getActiveCodexTheme());
    }
    return h;
  }
  function ensureMiniCodexShell(doc) {
    let mc = TF.miniCodex && TF.miniCodex.isConnected ? TF.miniCodex : doc.getElementById('__aw_mini_codex__'); if (!mc) {
      mc = mountOverlayPortal(doc, host, {
        id: '__aw_mini_codex__',
        zLayer: 'MINI_CODEX',
        attrs: { 'data-aw-ignore': '1' },
        ensureStyles: targetDoc => ensureTextFloatStyles(targetDoc),
        sourceDoc: typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : doc
      });
    }
    TF.miniCodex = mc; if (mc._awShell) return mc._awShell; mc.onclick = ev => ev?.stopPropagation?.(); const headDiv = doc.createElement('div'); headDiv.setAttribute('class', 'aw-mini-head'); const filtersDiv = doc.createElement('div'); filtersDiv.setAttribute('class', 'aw-mini-filters'); const filterBtnsSpan = doc.createElement('div'); filterBtnsSpan.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;flex:1;min-width:120px;align-items:center;'; const searchInp = doc.createElement('input'); searchInp.type = 'text'; searchInp.setAttribute('class', 'aw-mini-search'); searchInp.setAttribute('placeholder', '搜天象…'); searchInp.setAttribute('data-aw-mc-search', '1'); let composing = false; searchInp.addEventListener('compositionstart', () => { composing = true; }); searchInp.addEventListener('compositionend', () => { composing = false; TF.miniSearch = searchInp.value || ''; renderMiniCodex(); }); searchInp.oninput = ev => {
      ev?.stopPropagation?.(); if (composing || ev?.isComposing) return; TF.miniSearch = searchInp.value || ''; renderMiniCodex();
    }; ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt => searchInp.addEventListener(evt, ev => ev?.stopPropagation?.())); filtersDiv.appendChild(filterBtnsSpan); filtersDiv.appendChild(searchInp); const bodyDiv = doc.createElement('div'); bodyDiv.setAttribute('class', 'aw-mini-body'); const listDiv = doc.createElement('div'); listDiv.setAttribute('class', 'aw-mini-list'); const detailDiv = doc.createElement('div'); detailDiv.setAttribute('class', 'aw-mini-detail'); bodyDiv.appendChild(listDiv); bodyDiv.appendChild(detailDiv); const gripDiv = doc.createElement('div'); gripDiv.setAttribute('class', 'aw-mini-foot-grip'); gripDiv.setAttribute('data-aw-tf-resize', 'mini'); gripDiv.setAttribute('title', '按住斜拉调整图鉴小窗宽高（自动记住大小）'); gripDiv.textContent = '↘'; wireCornerResize(gripDiv, mc, 'mini'); mc.appendChild(headDiv); mc.appendChild(filtersDiv); mc.appendChild(bodyDiv); mc.appendChild(gripDiv); wireFloatingDrag(headDiv, mc); mc._awShell = { headDiv, filtersDiv, filterBtnsSpan, searchInp, bodyDiv, listDiv, detailDiv, isComposing: () => composing }; return mc._awShell;
  }
  function renderMiniCodex() {
    const doc = TF.doc; if (!doc) return; if (!TF.miniOpen) {
      if (TF.miniCodex) TF.miniCodex.style.display = 'none'; return;
    }
    ensureStyle(); const shell = ensureMiniCodexShell(doc); const mc = TF.miniCodex; syncThemeVarsTo(mc); applySizeVars(mc, 'mini'); if (shell.bodyDiv.classList) {
      if (TF.prefs.miniWidth < 370) shell.bodyDiv.classList.add('aw-mini-body--stack'); else shell.bodyDiv.classList.remove('aw-mini-body--stack');
    }
    mc.style.display = 'flex'; const matcher = buildCatalogMatcher(); const index = matcher.index; const domain = tfNormalizeMiniDomain(TF.miniDomain); TF.miniDomain = domain; const domainLabel = tfMiniDomainLabel(index, domain); const entries = index.rows.filter(row => row.domain === domain); const iconMode = getIconMode(); const unlockedCount = entries.filter(row => row.unlocked).length; shell.searchInp.setAttribute('placeholder', `搜${domainLabel}…`); if (!shell.isComposing() && shell.searchInp.value !== (TF.miniSearch || '')) shell.searchInp.value = TF.miniSearch || ''; const searchLow = String(TF.miniSearch || '').trim().toLowerCase(); const filteredSource = entries.filter(row => {
      if (domain === 'weather' && TF.miniFilterTier !== 'all' && row.entry.tier !== TF.miniFilterTier) return false; if (TF.miniFilterStatus === 'unlocked' && !row.unlocked) return false;
      // Browse-all reveals display text only; it never makes hidden DTO fields searchable.
      const hay = `${row.unlocked ? row.searchText : ''} ${index.labels[domain]} ${row.domain === 'weather' ? (TF_TIER_LABELS[row.entry.tier] || '') : ''}`.toLowerCase(); return !searchLow || hay.includes(searchLow);
    });
    const sortDomainId = domain === 'monster' || domain === 'plant' ? 'creature' : domain;
    const sharedPrefs = readSharedPrefs();
    const hasExplicitSort = Boolean(sharedPrefs && sharedPrefs.codexSortByDomain && sharedPrefs.codexSortByDomain[sortDomainId]);
    const sortMode = hasExplicitSort
      ? resolveCodexDomainSortMode(sharedPrefs, sortDomainId, null)
      : 'name_asc';
    const filtered = sortCodexDirectoryEntries(filteredSource, {
      mode: sortMode,
      extractMeta: (row, catalogIndex) => {
        const revealed = Boolean(row.unlocked || TF.miniBrowseAll);
        return {
          rawName: String(row.entry && row.entry.name || ''),
          isKnown: Boolean(row.unlocked),
          isRevealed: revealed,
          currentProb: Number(row.entry && (row.entry.currentProb != null ? row.entry.currentProb : row.entry.weight)) || 0,
          tierRank: 0,
          catalogIndex
        };
      }
    });
    const selected = filtered.find(row => row.entry.name === TF.miniSelectedName && row.domain === domain)
      || entries.find(row => row.entry.name === TF.miniSelectedName) || filtered[0] || null; if (selected && !TF.miniSelectedName) TF.miniSelectedName = selected.entry.name; const domainTabs = index.domains.map(id => `<button type="button" class="aw-mini-chip ${domain === id ? 'aw-mini-chip--on' : ''}" data-aw-mc-domain="${id}">${index.labels[id]}</button>`).join('');
    shell.headDiv.innerHTML = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:800;font-size:12.5px">
        <span data-aw-mc-title="1">${domainLabel}图鉴</span><span class="aw-pop-pill">已收录 ${unlockedCount}/${entries.length}</span>
        <span style="display:inline-flex;gap:3px;flex-wrap:wrap">${domainTabs}</span>
      </div>
      <div style="display:flex;align-items:center;gap:5px">
        <button type="button" class="aw-mini-chip ${TF.miniBrowseAll ? 'aw-mini-chip--on' : ''}" data-aw-mc-act="toggle-all">${TF.miniBrowseAll ? '全览' : '隐藏'}</button>
        <button type="button" class="aw-pop-close" data-aw-mc-act="close" title="关闭图鉴小窗">×</button>
      </div>`; const closeBtn = shell.headDiv.querySelector('[data-aw-mc-act="close"]'); if (closeBtn) closeBtn.onclick = ev => { ev.stopPropagation(); closeMiniCodex(); }; const togAllBtn = shell.headDiv.querySelector('[data-aw-mc-act="toggle-all"]'); if (togAllBtn) togAllBtn.onclick = ev => { ev.stopPropagation(); TF.miniBrowseAll = !TF.miniBrowseAll; renderMiniCodex(); }; shell.headDiv.querySelectorAll('[data-aw-mc-domain]').forEach(button => {
      button.onclick = ev => {
        ev.stopPropagation(); TF.miniDomain = button.getAttribute('data-aw-mc-domain'); TF.miniSelectedName = ''; TF.miniFilterStatus = 'all'; TF.miniFilterTier = 'all'; TF.miniSearch = ''; renderMiniCodex();
      };
    }); let fHtml = [['all', '全部'], ['unlocked', '已收录']].map(([sid, lbl]) =>
      `<button type="button" class="aw-mini-chip ${TF.miniFilterStatus === sid ? 'aw-mini-chip--on' : ''}" data-aw-mc-st="${sid}">${lbl}</button>`).join(''); if (domain === 'weather') fHtml += [['all', '全层级'], ['region', '大区'], ['celestial', '星穹'], ['micro', '微观'], ['mana', '魔力'], ['grace', '神恩'], ['sovereign', '尊位'], ['disaster', '灾厄']].map(([tid, lbl]) =>
      `<button type="button" class="aw-mini-chip ${TF.miniFilterTier === tid ? 'aw-mini-chip--on' : ''}" data-aw-mc-tr="${tid}">${lbl}</button>`).join(''); shell.filterBtnsSpan.innerHTML = fHtml; [['st', 'miniFilterStatus'], ['tr', 'miniFilterTier']].forEach(([attr, key]) => shell.filterBtnsSpan.querySelectorAll(`[data-aw-mc-${attr}]`).forEach(button => {
      button.onclick = ev => { ev.stopPropagation(); TF[key] = button.getAttribute(`data-aw-mc-${attr}`) || 'all'; renderMiniCodex(); };
    })); const miniFilterSig = `${domain}|${TF.miniBrowseAll}|${TF.miniFilterStatus}|${TF.miniFilterTier}|${TF.miniSearch}`; const keepMiniScroll = TF._lastMiniFilterSig === miniFilterSig; TF._lastMiniFilterSig = miniFilterSig; mountOrUpdateDirectoryTree(shell.listDiv, {
      mode: 'flat', listClass: 'aw-tf-mini-list', pickAttrName: 'data-aw-mc-pick', preserveScroll: keepMiniScroll,
      emptyText: '无匹配条目', items: filtered.map((row, idx) => ({ id: String(idx), entry: row })),
      renderItemHtml: (item, idx) => {
        const row = item.entry; const isSel = selected === row; const revealed = row.unlocked || TF.miniBrowseAll; const label = row.domain === 'weather' ? (TF_TIER_LABELS[row.entry.tier] || '天象') : index.labels[row.domain]; const displayName = revealed ? row.entry.name : `??? · 未知${label}`; const icon = row.domain === 'weather' ? renderWeatherIcon(revealed ? row.entry.iconKey : 'cloudy', iconMode, 12) : '';
        return `<div class="aw-mini-item ${isSel ? 'aw-mini-item--sel' : ''} ${revealed ? '' : 'aw-mini-item--locked'}" data-aw-mc-pick="${idx}">
          <span style="display:inline-flex;align-items:center;gap:4px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${icon}<span>${esc(displayName)}</span></span>
          <span style="font-size:10px;opacity:0.75;flex-shrink:0">${row.unlocked ? '★' : '？'}</span></div>`;
      },
      onSelect: idxStr => {
        const picked = filtered[Number(idxStr)]; if (picked) { TF.miniSelectedName = picked.entry.name; renderMiniCodex(); }
      }
    }); const isRevealed = Boolean(selected && (selected.unlocked || TF.miniBrowseAll)); shell.detailDiv.setAttribute('class', `aw-mini-detail aw-mini-detail--${getActiveCodexTheme()}`); shell.detailDiv.innerHTML = formatMiniDetailHtml(selected, isRevealed, iconMode); if (selected && isRevealed) bindImageFallback(shell.detailDiv, selected.entry, url => {
      const lb = openImageLightbox(doc, url, selected.entry.name, publicTermLabel(selected)); syncThemeVarsTo(lb);
    });
  }
  function openMiniCodex(termName, anchorEl, domain) {
    if (!TF.doc) return false; const anchorDomain = anchorEl && anchorEl.getAttribute ? anchorEl.getAttribute('data-aw-domain') : ''; TF.miniOpen = true; TF.miniDomain = tfNormalizeMiniDomain(domain || anchorDomain || TF.activeDomain || 'weather'); TF.miniSelectedName = String(termName || ''); TF.miniFilterStatus = 'all'; TF.miniFilterTier = 'all'; renderMiniCodex(); positionMiniCodex(anchorEl || TF.activeTermEl); return true;
  }
  function findCatalogEntry(name) {
    const cat = getWeatherCatalog(); return cat && cat.byName && cat.byName[name];
  }
  function findTermEntry(name, domain) {
    const index = buildCatalogMatcher().index; const row = findPublicTermRows(index, name, domain)[0] || null; if (!row) return { entry: null, row: null, state: null }; const poolRow = domain === 'monster' ? row.state.rows?.find(item =>
      item?.entry?.codexId === row.entry.codexId && item?.entry?.name === name) : null; return { entry: row.entry, row: poolRow, state: row.state, publicRow: row };
  }
  function creaturePopoverProgress(entry, state) {
    const id = entry.codexId; const unlocked = Boolean(state.unlocked?.[id] || state.unlocked?.[entry.name]); const light = state.fragmentLights?.[id]; const visible = unlocked ? (entry.fragments || []).filter(item =>
      Object.hasOwn(light?.manual || {}, item.key) || Object.hasOwn(light?.encounter || {}, item.key)) : []; const brief = visible.find(item => item.key === 'definition')?.text
      || visible.find(item => item.key === 'appearance')?.text
      || (unlocked ? '其余档案尚未点亮。' : '遭遇后解锁详细档案。'); return {
      unlocked,
      brief,
      signature: JSON.stringify([state.chatRevision || 0, id, unlocked, visible.map(item => item.key), brief, entry.imageUrl])
    };
  }
  function revalidateCreaturePopover({ close = false } = {}) {
    if (TF.activePublicSignature) {
      const { publicRow } = findTermEntry(TF.activeName, TF.activeDomain); const signature = publicRow ? JSON.stringify([publicRow.domain, publicTermId(publicRow.entry), publicRow.unlocked,
        publicRow.fragments.map(item => item.key), publicRow.entry.imageUrl]) : ''; if (close || TF.activeTermEl?.isConnected === false || !publicRow || signature !== TF.activePublicSignature) hidePopover(true);
    } else if (TF.activeCreatureProgress) {
      const { entry, state } = findTermEntry(TF.activeName, true); if (close || TF.activeTermEl?.isConnected === false || !entry ||
          creaturePopoverProgress(entry, state).signature !== TF.activeCreatureProgress) hidePopover(true);
    }
    const image = TF.creatureLightbox; if (!image) return; const state = getEnabledCreatureState(); if (close || !state?.unlocked?.[image.id] || (state.chatRevision || 0) !== image.revision) {
      if (image.element.getAttribute('data-aw-creature-lightbox') === image.id) {
        image.element.style.display = 'none'; image.element.innerHTML = ''; image.element.removeAttribute?.('data-aw-creature-lightbox');
      }
      TF.creatureLightbox = null;
    }
  }
  function showPopoverForTerm(termEl, name, click) {
    if (!isEnabled() || !TF.doc || !termEl || !name) {
      if (click) click.reason = 'precondition'; return;
    }
    const domain = termEl.getAttribute?.('data-aw-domain') || 'weather'; const legacyCreature = domain === 'creature'; const isCreature = domain === 'monster' || legacyCreature; const { entry, row, state, publicRow } = findTermEntry(name, domain); if (click) click.catalogHit = Boolean(entry); if (!entry || entry.disabled) {
      if (click) click.reason = entry ? 'entry-disabled' : 'entry-missing'; return;
    }
    cancelCloseTimer(); ensureStyle(); const pop = ensurePopover(); if (!pop) {
      if (click) click.reason = 'popover-unavailable'; return;
    }
    syncThemeVarsTo(pop); applySizeVars(pop, 'pop'); const codex = publicRow?.codex || getWeatherCodex(); const progress = isCreature ? creaturePopoverProgress(entry, state) : null; const unlocked = Boolean(publicRow?.unlocked); const iconMode = getIconMode(); const codexEnabled = getCodexEnabled();
    // Weather popovers historically expose the forecast entry; mini-codex and search remain gated.
    const concealed = !unlocked && domain !== 'weather'; const jumpDomain = domain === 'monster' || domain === 'plant' ? 'creature' : domain; const canJump = codexEnabled && (legacyCreature ? unlocked :
      (typeof opts.onOpenCodex === 'function' || (domain === 'weather' && typeof opts.onJumpToCodex === 'function'))); const title = concealed ? `??? · 未知${publicTermLabel(publicRow)}${isCreature ? '生物' : ''}` : entry.name; const jumpTitle = '在完整图鉴中打开此条目（未解锁时保持遮罩）'; const tierLbl = publicTermLabel(publicRow); const brief = !unlocked && domain !== 'weather' ? (legacyCreature ? entry.silhouette || '遭遇后解锁详细档案。' : '遭遇或采集后解锁详细档案。')
      : progress ? progress.brief
      : domain === 'weather' ? distillBrief(entry)
      : (distillBrief(entry) || String(entry.appearance || entry.hook || entry.usage || entry.summary || '已收录，详细档案见完整图鉴。')); const icon = domain === 'weather' ? renderWeatherIcon(entry.iconKey, iconMode, 15) : '';
    let html = `<div class="aw-pop-head">
      <div class="aw-pop-title">${icon}<span>${esc(title)}</span></div>
      <div class="aw-pop-pills">
        <span class="aw-pop-pill">${esc(tierLbl)}</span>
        <span class="aw-pop-pill ${unlocked ? 'aw-pop-pill--unlocked' : ''} ${canJump ? 'aw-pop-pill--jump' : ''}" ${canJump ? `data-aw-pop-jump="1" title="${jumpTitle}"` : ''}>${unlocked ? '已收录' : '未收录'}</span>
        <button type="button" class="aw-pop-close" data-aw-pop-close="1" title="收起">×</button>
      </div>
    </div>`; if (isCreature && !concealed) {
      const { min, max } = entry.lifeLevel || {}; const fields = [
        ['分类', entry.classification || entry.category],
        ['生命层级', min == null ? '' : min === max ? `第${min}层级` : `第${min}–${max}层级`],
        ['生态频度', entry.rarityLabel],
        ['生态契合', Number.isFinite(row?.fit) ? `${row.fit}%` : ''],
        ['当前出没', row && (row.weight > 0 ? '可参与抽样' : '本区静默')]
      ]; const rows = fields.filter(([, value]) => value != null && value !== '').map(([label, value]) =>
        `<div><span class="aw-mj-chip">${label}</span><span>${esc(value)}</span></div>`); if (rows.length) html += `<div class="aw-mj-meta">${rows.join('')}</div>`;
    }
    const imageConcealed = concealed || (publicRow && publicRow.imageUnmasked === false);
    html += `<div class="aw-pop-body">${esc(brief)}</div>`; if (isCreature) html += formatCreatureImage(entry, imageConcealed, 'popover', { legacySilhouette: legacyCreature || imageConcealed }); else html += formatFallbackImage(entry, imageConcealed); html += '<div class="aw-tf-resize-grip" data-aw-tf-resize="pop" title="按住斜拉调整浮窗宽高（自动记住大小）">↘</div>'; pop.innerHTML = html; pop.style.display = 'block'; TF.activeTermEl = termEl; TF.activeName = name; TF.activeDomain = domain; TF.activeFromClick = Boolean(click); TF.activeCreatureProgress = progress?.signature || null; TF.activePublicSignature = publicRow ? JSON.stringify([publicRow.domain, publicTermId(publicRow.entry), publicRow.unlocked, publicRow.imageUnmasked,
      publicRow.fragments.map(item => item.key), publicRow.entry.imageUrl]) : ''; positionPopover(termEl); if (click) click.reason = 'shown'; const popGrip = pop.querySelector('[data-aw-tf-resize="pop"]'); if (popGrip) wireCornerResize(popGrip, pop, 'pop'); const popHead = pop.querySelector('.aw-pop-head'); if (popHead) wireFloatingDrag(popHead, pop); const closeBtn = pop.querySelector('[data-aw-pop-close]'); if (closeBtn) {
      closeBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); closeMiniCodex(); hidePopover(true);
      };
    }
    const jumpBtn = pop.querySelector('[data-aw-pop-jump]'); if (jumpBtn) {
      jumpBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); closeMiniCodex(); hidePopover(true); if (jumpDomain === 'weather') {
          if (typeof opts.onJumpToCodex === 'function') opts.onJumpToCodex(name); openMiniCodex(name, termEl);
        } else {
          opts.onOpenCodex(name, jumpDomain);
        }
      };
    }
    if (isCreature) {
      if (imageConcealed) bindLegacyCreatureSilhouetteError(pop);
      else bindCreatureImage(pop, entry, TF.doc, tierLbl, lightbox => {
        if (!lightbox) return; syncThemeVarsTo(lightbox); TF.creatureLightbox = { id: entry.codexId, revision: state.chatRevision || 0, element: lightbox }; revalidateCreaturePopover();
      }); return;
    }
    if (!imageConcealed) bindImageFallback(pop, entry, url => {
      const lb = openImageLightbox(TF.doc, url, entry.name, tierLbl); syncThemeVarsTo(lb);
    });
  }
  function renderDisclosureCardsInMesText(mesText, matcher) {
    if (!mesText || !TF.doc || typeof mesText.innerHTML !== 'string') return;
    const rawHtml = mesText.innerHTML || '';
    const rawTxt = mesText.textContent || '';
    const index = matcher?.index || TF.publicIndex || { byName: new Map(), rows: [] };
    const hasCatalog = Array.isArray(index.rows) && index.rows.length > 0;
    const hasRawTags = /<(?:world_appear|books_info)\b/i.test(rawHtml) || /<(?:world_appear|books_info)\b/i.test(rawTxt);
    const unresolvedCards = hasCatalog && typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('.aw-world-appear-card[data-aw-appear-unresolved="1"]'))
      : [];
    if (!hasRawTags && !unresolvedCards.length) return;
    const mesWrap = typeof mesText.closest === 'function' ? mesText.closest('.mes') : null;
    const idWrap = typeof mesText.closest === 'function' ? mesText.closest('[mesid]') || mesWrap : mesWrap;
    const floorNum = Number(idWrap?.getAttribute?.('mesid') ?? 0) || 0;
    const resolveRow = rawName => {
      const key = String(rawName || '').trim();
      if (!key) return null;
      const direct = findPublicTermRows(index, key)[0];
      if (direct) return direct;
      for (const row of (index.rows || [])) {
        if (row.entry?.name === key || (Array.isArray(row.entry?.aliases) && row.entry.aliases.includes(key))) return row;
      }
      return null;
    };
    const buildAppearCardHtml = rawName => {
      const cleanName = String(rawName || '').trim();
      const row = resolveRow(cleanName);
      const entry = row?.entry || { name: cleanName, domain: 'monster' };
      const domain = row?.domain || entry.domain || (entry.subkind === 'plant' ? 'plant' : 'monster');
      const isPlant = domain === 'plant' || domain === 'flora' || entry.subkind === 'plant';
      const unlocked = Boolean(row?.unlocked);
      const imageUnmasked = row ? Boolean(row.imageUnmasked) : Boolean(entry?.imageUnmasked);
      const rawImg = String(entry.imageUrl || entry.illustrationUrl || entry.image || '').trim();
      const visualFallback = entry.fields?.['远景钩子'] || entry.fields?.['外观特征'] || entry.fields?.['外形'] || entry.fields?.['景象'] || '';
      const hookText = String(entry.distantHook || entry.hook || entry.silhouette || visualFallback || (row ? distillBrief(entry) : '') || '远方隐约浮现未知的生态踪迹。').trim();
      const categoryText = String(entry.category || (isPlant ? '奇花异草' : '未知生灵')).trim();
      const displayName = unlocked ? (entry.name || cleanName) : `??? · ${categoryText}`;
      const btnLabel = isPlant ? '拨雾一探究竟' : '循迹近观';
      const hasImage = Boolean(rawImg);
      const imgFaceHtml = hasImage
        ? `<div class="aw-appear-face aw-appear-face--front" data-aw-appear-front="1" style="position:relative;cursor:pointer" title="点击卡片翻面查看远景描述">
             <img src="${esc(rawImg)}" alt="" aria-hidden="true" style="display:block;width:100%;max-height:180px;object-fit:cover;border-radius:6px;${imageUnmasked ? '' : 'filter:brightness(0) contrast(1.15);'}">
             <div style="font-size:11px;opacity:0.78;margin-top:4px;text-align:right">点击翻面阅读远景掠影 ↻</div>
           </div>
           <div class="aw-appear-face aw-appear-face--back" data-aw-appear-back="1" hidden style="cursor:pointer;padding:8px;background:rgba(139,115,85,0.08);border-radius:6px" title="点击翻回立绘面">
             <div style="font-size:12.5px;line-height:1.55">${esc(hookText)}</div>
             <div style="font-size:11px;opacity:0.78;margin-top:4px;text-align:right">点击翻回立绘 ↻</div>
           </div>`
        : `<div class="aw-appear-prose" style="padding:6px 2px;font-size:12.5px;line-height:1.55">${esc(hookText)}</div>`;
      return `<div class="aw-world-appear-card" data-aw-world-appear="${esc(entry.name || cleanName)}" data-aw-appear-unresolved="${row ? '0' : '1'}" data-aw-appear-domain="${esc(domain)}" data-aw-appear-floor="${floorNum}" data-aw-has-image="${hasImage ? '1' : '0'}" data-aw-image-unmasked="${imageUnmasked ? '1' : '0'}" style="margin:8px 0;padding:10px 12px;border:1px solid rgba(139,115,85,0.45);border-radius:8px;background:rgba(246,241,231,0.92);color:#2c221e;box-shadow:0 2px 6px rgba(0,0,0,0.08)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
          <span style="font-weight:700;font-size:13px">✦ 生态远景 · ${esc(displayName)}</span>
          <span style="font-size:11px;padding:1px 6px;border-radius:999px;background:rgba(139,115,85,0.16)">${esc(categoryText)}</span>
        </div>
        <div class="aw-appear-body" data-aw-appear-flip="${hasImage ? '1' : '0'}">${imgFaceHtml}</div>
        <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:8px">
          <button type="button" class="aw-appear-inspect-btn" data-aw-near-inspect="${esc(entry.name || cleanName)}" data-aw-inspect-floor="${floorNum}" style="padding:4px 10px;font-size:12px;border-radius:6px;border:1px solid rgba(139,58,43,0.55);background:rgba(139,58,43,0.12);color:#8b3a2b;cursor:pointer;font-weight:600">${esc(btnLabel)}</button>
        </div>
      </div>`;
    };
    const buildBooksInfoBannerHtml = rawBody => {
      const lines = String(rawBody || '').split(/\r?\n|;/).map(s => s.trim()).filter(Boolean);
      const items = [];
      for (const line of lines) {
        if (!line.includes('|')) continue;
        const parts = line.split('|').map(s => s.trim()).filter(Boolean);
        if (parts.length >= 2) {
          const targetName = parts[0];
          const secs = parts.slice(1);
          items.push({ name: targetName, sections: secs });
        }
      }
      if (!items.length) return '';
      return items.map(it => {
        const row = resolveRow(it.name);
        const canonical = row?.entry?.name || it.name;
        const secLabel = it.sections.join('、');
        return `<div class="aw-books-info-banner" data-aw-books-info="${esc(canonical)}" data-aw-books-sections="${esc(secLabel)}" style="margin:6px 0;padding:6px 10px;border-left:3px solid #8b3a2b;border-radius:4px;background:rgba(139,115,85,0.12);font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer" title="点击在完整图鉴中查阅已解锁内容">
          <span>✦ 图鉴记录更新 · <b>${esc(canonical)}</b> ｜ 已点亮「${esc(secLabel)}」</span>
          <span style="font-size:11px;opacity:0.75">查阅图鉴 ▸</span>
        </div>`;
      }).join('');
    };

    let mutated = false;
    if (unresolvedCards.length) {
      TF.mutating = true;
      try {
        for (const staleCard of unresolvedCards) {
          const targetName = staleCard.getAttribute('data-aw-world-appear') || '';
          if (targetName && resolveRow(targetName)) {
            staleCard.outerHTML = buildAppearCardHtml(targetName);
            mutated = true;
          }
        }
      } finally {
        TF.mutating = false;
      }
    }
    const currentHtml = mutated ? (mesText.innerHTML || '') : rawHtml;
    let nextHtml = currentHtml
      .replace(/&lt;world_appear&gt;([\s\S]*?)&lt;\/world_appear&gt;|<world_appear>([\s\S]*?)<\/world_appear>/gi, (_, a, b) => buildAppearCardHtml(a || b))
      .replace(/&lt;books_info&gt;([\s\S]*?)(?:&lt;\/books_info&gt;|$)|<books_info>([\s\S]*?)(?:<\/books_info>|$)/gi, (_, a, b) => buildBooksInfoBannerHtml(a || b));

    if (nextHtml !== currentHtml || mutated) {
      TF.mutating = true;
      try {
        if (nextHtml !== currentHtml) mesText.innerHTML = nextHtml;
        mesText.querySelectorAll('[data-aw-appear-flip="1"]').forEach(flipEl => {
          flipEl.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const front = flipEl.querySelector('[data-aw-appear-front]');
            const back = flipEl.querySelector('[data-aw-appear-back]');
            if (!front || !back) return;
            const showingBack = !back.hasAttribute('hidden');
            if (showingBack) {
              back.setAttribute('hidden', '');
              back.hidden = true;
              front.removeAttribute('hidden');
              front.hidden = false;
            } else {
              front.setAttribute('hidden', '');
              front.hidden = true;
              back.removeAttribute('hidden');
              back.hidden = false;
            }
          };
        });
        mesText.querySelectorAll('[data-aw-near-inspect]').forEach(btn => {
          btn.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const targetName = btn.getAttribute('data-aw-near-inspect') || '';
            const fl = Number(btn.getAttribute('data-aw-inspect-floor') || 0) || 0;
            const inspectFn = opts.api?.domains?.triggerNearInspection || opts.api?.codex?.triggerNearInspection || opts.triggerNearInspection;
            if (typeof inspectFn === 'function') inspectFn(targetName, fl);
            const card = typeof btn.closest === 'function' ? btn.closest('.aw-world-appear-card') : null;
            if (card) {
              card.setAttribute('data-aw-image-unmasked', '1');
              const img = card.querySelector('img');
              if (img) img.style.filter = 'none';
            }
            btn.textContent = '已记入下轮近观';
            btn.disabled = true;
          };
        });
        mesText.querySelectorAll('[data-aw-books-info]').forEach(banner => {
          banner.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const targetName = banner.getAttribute('data-aw-books-info') || '';
            const row = resolveRow(targetName);
            const dom = row?.domain || 'monster';
            if (typeof opts.onOpenCodex === 'function') opts.onOpenCodex({ domain: dom, name: targetName });
          };
        });
      } finally {
        TF.mutating = false;
      }
    }
  }
  function highlightMesText(mesText, matcher, detail, blockedReason) {
    if (!mesText || (!detail && !TF.doc)) return; renderDisclosureCardsInMesText(mesText, matcher); const mesWrap = typeof mesText.closest === 'function' ? mesText.closest('.mes') : null; const isUser = Boolean(mesWrap && mesWrap.getAttribute && mesWrap.getAttribute('is_user') === 'true'); if (isUser && !detail) return; const bPair = matcher.bracket || parseBracketPair(DEFAULT_WEATHER_BRACKET); const rawTxt = mesText.textContent || ''; const hasOpenBracket = rawTxt.includes(bPair.open); const hasCloseBracket = rawTxt.includes(bPair.close); const hasBrackets = hasOpenBracket && hasCloseBracket;
    // Use the full text so same-length edits in the middle of a streamed message invalidate the cache.
    const sig = `${matcher.sig}|${rawTxt}`; const sigMatch = mesText._awLoreSig === sig; if (detail) {
      const idWrap = typeof mesText.closest === 'function' ? mesText.closest('[mesid]') || mesWrap : mesWrap; const mesid = idWrap && idWrap.getAttribute && idWrap.getAttribute('mesid'); Object.assign(detail, {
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
      isUser ? 'user-message' : sigMatch && (!hasBrackets || mesText.querySelector('.aw-lore-term')) ? 'signature-cache' : null); if (skipReason) {
      if (skipReason === 'no-matcher-names' && matcher.changed) unwrapContainer(mesText); if (detail) detail.skipReason = skipReason; return;
    }
    unwrapContainer(mesText); if (!hasBrackets) {
      mesText._awLoreSig = sig; if (detail) detail.skipReason = 'missing-brackets'; return;
    }
    const seenInMsg = new Set(); const chosenByNode = new Map(); const choose = (node, match, path) => {
      if (detail) detail[path]++; if (seenInMsg.has(match.term)) return; seenInMsg.add(match.term); if (!chosenByNode.has(node)) chosenByNode.set(node, []); chosenByNode.get(node).push(match);
    };
    // Keep the single-text-node fast path and its existing match order.
    for (const tn of collectTextNodes(mesText, TF.doc)) {
      const val = tn.nodeValue; if (!val || !val.includes(bPair.open) || !val.includes(bPair.close)) continue; for (const match of findBracketedLoreTerms(val, matcher.names, bPair.raw)) choose(tn, match, 'singleNodeHits');
    }
    if (seenInMsg.size < matcher.names.length) {
      scanInlineRuns(mesText, matcher.names, bPair, (node, match) => choose(node, match, 'crossNodeHits'));
    }
    if (detail) detail.skipReason = chosenByNode.size ? null : 'no-term-match'; TF.mutating = true; try {
      for (const [tn, chosen] of chosenByNode) {
        const val = tn.nodeValue; chosen.sort((a, b) => a.start - b.start); const frag = typeof TF.doc.createDocumentFragment === 'function'
          ? TF.doc.createDocumentFragment()
          : TF.doc.createElement('span'); let lastIdx = 0; for (const w of chosen) {
          if (w.start > lastIdx) {
            frag.appendChild(TF.doc.createTextNode(val.slice(lastIdx, w.start)));
          }
          const span = TF.doc.createElement('span'); span.setAttribute('class', 'aw-lore-term'); span.setAttribute('data-aw-term', w.term); span.setAttribute('tabindex', '0'); span.textContent = w.term; const domain = findPublicTermRows(matcher.index || { byName: new Map() }, w.term)[0]?.domain || 'weather'; if (domain !== 'weather') span.setAttribute('data-aw-domain', domain); bindTermEvents(span, w.term, domain); frag.appendChild(span); lastIdx = w.end;
        }
        if (lastIdx < val.length) {
          frag.appendChild(TF.doc.createTextNode(val.slice(lastIdx)));
        }
        const parent = tn.parentNode || tn.parentElement; if (parent) {
          if (typeof parent.replaceChild === 'function') {
            parent.replaceChild(frag, tn);
          } else {
            parent.insertBefore(frag, tn); if (typeof tn.remove === 'function') tn.remove();
          }
        }
      }
      mesText._awLoreSig = sig;
    } finally {
      TF.mutating = false;
    }
  }
  function bindTermEvents(span, term, domain) {
    span.onmouseenter = () => showPopoverForTerm(span, term); span.onmouseleave = () => scheduleClosePopover(); span.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation(); const click = { term: String(term).slice(0, 120), catalogHit: null, reason: null }; if (TF.activeTermEl === span && TF.popover?.style.display === 'block' && TF.activeFromClick) {
        hidePopover(true); click.reason = 'toggled-closed';
      } else {
        showPopoverForTerm(span, term, click);
      }
      if (click.catalogHit === null) {
        try { click.catalogHit = Boolean(findTermEntry(term, domain).entry); } catch (e) { /* diagnostic lookup only */ }
      }
      click.display = TF.popover ? TF.popover.style.display : null; click.position = click.reason === 'shown' || click.reason === 'toggled-closed' ? debugPopoverPosition : null; debug.click = click; debugLog('term click', click);
    };
  }
  function bindDocListeners(doc) {
    if (!doc || TF.docBound) return; TF.docBound = true; doc.addEventListener('click', ev => {
      const tgt = ev && ev.target; const insideByClosest = el => el && typeof tgt?.closest === 'function' && Boolean(tgt.closest(`#${el.id}`)); const insidePop = TF.popover && (TF.popover === tgt || (typeof TF.popover.contains === 'function' && TF.popover.contains(tgt)) || insideByClosest(TF.popover)); const insideMini = TF.miniCodex && (TF.miniCodex === tgt || (typeof TF.miniCodex.contains === 'function' && TF.miniCodex.contains(tgt)) || insideByClosest(TF.miniCodex)); const isTerm = tgt && ((tgt.classList && typeof tgt.classList.contains === 'function' && tgt.classList.contains('aw-lore-term')) || (typeof tgt.closest === 'function' && Boolean(tgt.closest('.aw-lore-term')))); if (TF.miniOpen && !insideMini && !insidePop && !isTerm) {
        closeMiniCodex();
      }
      if (TF.popover && TF.popover.style.display === 'block' && !insidePop && !insideMini && !isTerm) {
        hidePopover(true);
      }
    }); doc.addEventListener('keydown', ev => {
      if (ev && ev.key === 'Escape') {
        closeMiniCodex(); hidePopover(true); const lb = doc.getElementById('__aw_lightbox__'); if (lb && lb.style.display !== 'none') lb.style.display = 'none';
      }
    });
  }
  function attachObserver() {
    if (TF.observer) {
      try { TF.observer.disconnect(); } catch (e) { /* ignore */ }
      TF.observer = null;
    }
    const doc = TF.doc; const root = TF.chatRoot || (doc && (doc.body || doc.documentElement)); const Win = doc && doc.defaultView; const activity = {
      status: 'unavailable',
      href: doc ? debugDocHref(doc) : '',
      root: debugDescribeElement(root),
      callbacks: 0,
      scheduled: 0,
      skipped: 0,
      lastRecordCount: 0
    }; debug.observer = activity; if (root && Win && Win.MutationObserver) {
      TF.observer = new Win.MutationObserver(records => {
        activity.callbacks++; activity.lastRecordCount = records ? records.length : 0; if (TF.mutating || !isEnabled()) {
          activity.skipped++; return;
        }
        activity.scheduled++; scheduleScan(220, 'mutation');
      }); try {
        TF.observer.observe(root, { childList: true, subtree: true, characterData: true }); activity.status = 'observing';
      } catch (e) { activity.status = 'observe-failed'; }
    }
    debugLog('MutationObserver', { ...activity });
  }
  function reportScan(state, detail, source, targetChanged) {
    debug.scan = { ...state, ...detail, source }; const stateKey = JSON.stringify(state); const detailKey = JSON.stringify(detail); const now = Date.now(); if (source === 'start' || targetChanged || stateKey !== debugLastScanState ||
        (detailKey !== debugLastScanDetail && now - debugLastScanLogAt >= TF_DEBUG_INTERVAL)) {
      debugLastScanState = stateKey; debugLastScanDetail = detailKey; debugLastScanLogAt = now; debugLog('scanNow', { ...debug.scan, observer: debug.observer && { ...debug.observer } });
    }
  }
  function scanNow(source = 'manual') {
    if (TF.destroyed) return; const enabled = isEnabled(); if (!enabled && TF._disabledCleaned) return; if (!enabled) {
      TF._disabledCleaned = true; clearAllHighlights(); reportScan({ enabled: false, reason: 'disabled', catalogEnabledCount: null, matcherVersion: debugMatcherVersion, matcherNamesCount: 0, matcherNamesPreview: [], watchedTerms: {}, rootMesTextCount: null, docMesTextCount: null }, { messages: [] }, source, false); return;
    }
    TF._disabledCleaned = false; const found = findChatDoc(); const targetChanged = Boolean(found && (TF.doc !== found.doc || TF.chatRoot !== found.root)); revalidateCreaturePopover({ close: !found || targetChanged }); if (targetChanged) {
      TF.doc = found.doc; TF.chatRoot = found.root; TF.docBound = false; ensureStyle(true); bindDocListeners(TF.doc); attachObserver();
    } else if (found) {
      ensureStyle();
    }
    const matcher = found ? buildCatalogMatcher() : { bracket: parseBracketPair(DEFAULT_WEATHER_BRACKET), enabledCount: null, names: [], sig: '' }; const doc = enabled ? found && found.doc : TF.doc; const root = enabled ? found && (found.root || found.doc) : TF.chatRoot || doc; let nodes = null; try { if (root) nodes = Array.from(root.querySelectorAll('.mes_text')); } catch (e) { /* report below */ }
    const docMesTextCount = doc && doc === root ? (nodes && nodes.length) : debugSelectorCount(doc, '.mes_text'); const reason = !enabled ? 'disabled' : !found ? 'chat-document-missing' : !nodes ? 'message-query-failed' : null; const state = {
      enabled,
      reason,
      bracketPair: { open: matcher.bracket.open, close: matcher.bracket.close, raw: matcher.bracket.raw.slice(0, 80) },
      catalogEnabledCount: matcher.enabledCount,
      matcherVersion: debugMatcherVersion,
      matcherNamesCount: matcher.names.length,
      matcherNamesPreview: matcher.names.slice(0, 5).map(name => name.slice(0, 120)),
      watchedTerms: {},
      rootMesTextCount: nodes ? nodes.length : null,
      docMesTextCount
    }; const detail = { messages: [] }; if (docMesTextCount === 0) detail.alternatives = debugAlternativeStructures(doc); if (nodes) {
      const firstSample = Math.max(0, nodes.length - 3); const startIndex = reason || (!matcher.names.length && !matcher.changed) ? firstSample : 0; for (let idx = startIndex; idx < nodes.length; idx++) {
        const sample = idx >= firstSample ? { idx } : null; highlightMesText(nodes[idx], matcher, sample, reason); if (sample) detail.messages.push(sample);
      }
    }
    reportScan(state, detail, source, targetChanged);
  }
  function scheduleScan(delayMs, source = 'scheduled') {
    if (TF.destroyed || !isEnabled()) return; if (TF.scanTimer) clearTimeout(TF.scanTimer); TF.scanTimer = setTimeout(() => {
      TF.scanTimer = null; scanNow(source);
    }, typeof delayMs === 'number' ? delayMs : 120);
  }
  let unsubStore = null; function start() {
    loadTfPrefs(); if (!unsubStore && typeof opts.api?.store?.subscribe === 'function') {
      unsubStore = opts.api.store.subscribe(['prefs'], changed => {
        if (TF.destroyed) return; const keys = Array.isArray(changed) ? changed : []; if (keys.includes('prefs')) {
          const p = readSharedPrefs(); if (p.textFloatFontSize != null && Number.isFinite(Number(p.textFloatFontSize)) && Number(p.textFloatFontSize) !== TF.prefs.fontSize) {
            setFontSize(p.textFloatFontSize);
          } else {
            refresh();
          }
        }
      });
    }
    scanNow('start'); const tickChat = () => {
      if (TF.destroyed) return; if (isEnabled() && (!TF.doc || !TF.chatRoot || !TF.chatRoot.isConnected)) {
        scanNow('poll');
      }
      TF.pollTimer = setTimeout(tickChat, 1600);
    }; TF.pollTimer = setTimeout(tickChat, 1600);
  }
  function refresh() {
    loadTfPrefs(); if (TF.popover) applySizeVars(TF.popover, 'pop'); if (TF.miniCodex) applySizeVars(TF.miniCodex, 'mini'); scanNow('refresh');
  }
  function destroy() {
    TF.destroyed = true; if (typeof unsubStore === 'function') {
      try { unsubStore(); } catch (e) { /* ignore */ }
      unsubStore = null;
    }
    if (TF.scanTimer) clearTimeout(TF.scanTimer); if (TF.pollTimer) clearTimeout(TF.pollTimer); cancelCloseTimer(); if (TF.observer) {
      try { TF.observer.disconnect(); } catch (e) { /* ignore */ }
      TF.observer = null; if (debug.observer) debug.observer.status = 'disconnected';
    }
    revalidateCreaturePopover({ close: true }); clearAllHighlights(); if (TF.popover && typeof TF.popover.remove === 'function') {
      try { TF.popover.remove(); } catch (e) { /* ignore */ }
      TF.popover = null;
    }
    if (TF.miniCodex && typeof TF.miniCodex.remove === 'function') {
      try { TF.miniCodex.remove(); } catch (e) { /* ignore */ }
      TF.miniCodex = null;
    }
    if (TF.doc && typeof TF.doc.getElementById === 'function') {
      ['__aw_text_popover__', '__aw_mini_codex__', '__astaria_text_float_css__'].forEach(id => {
        try {
          const el = TF.doc.getElementById(id); if (el && typeof el.remove === 'function') el.remove();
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
  distillBrief,
  isNodeSkipped
};
