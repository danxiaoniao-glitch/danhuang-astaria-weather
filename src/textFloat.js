// Chat Message Lore Highlighter, Daoyuan-Style Instant Popover & Centered HD Lightbox
// DOM-safe TreeWalker highlighting inside visible AI .mes_text nodes without regex collisions.

const { renderWeatherIcon } = require('./icons');
const { findBracketedLoreTerms, parseBracketPair, stripWorkshopMeta, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { REGION_BY_ID } = require('./regions');

const TF_STYLE_VER = '1.5.6-creature-polish-v2' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');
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
  const content = String(entry.content || '');
  const mScene = /(?:^|\n)\s*景象\s*[:：]\s*([\s\S]*?)(?=\n\s*[^\s：:]{2,12}\s*[:：]|$)/m.exec(content);
  const sceneText = mScene && mScene[1] ? mScene[1].trim().replace(/^["“]|["”]$/g, '') : '';
  if (sceneText) return sceneText;
  const mQuote = /(?:^|\n)\s*(?:旅人手记|星象纪要|灾厄纪要|预报简介|地图简介)\s*[:：]\s*([\s\S]*?)(?=\n\s*[^\s：:]{2,12}\s*[:：]|$)/m.exec(content);
  const quoteText = mQuote && mQuote[1] ? mQuote[1].trim().replace(/^["“]|["”]$/g, '') : '';
  if (quoteText) return quoteText;
  if (entry.summary && !String(entry.summary).endsWith('…')) return String(entry.summary).trim();
  return content.trim() || String(entry.summary || `${entry.name}已显现。`);
}

function formatLoreJournalHtml(entry, themeId) {
  if (!entry) return '';
  const theme = themeId || 'journal';
  const raw = String(entry.content || '').replace(/<%#[\s\S]*?%>/g, '').trim();
  if (theme === 'minimal') {
    return `<div class="aw-mj-para">${escTf(raw || distillBrief(entry) || '暂无详细记述。')}</div>`;
  }
  const sections = [];
  let cur = null;
  raw.split(/\r?\n/).forEach((orig, idx) => {
    const line = orig.trim();
    if (!line) return;
    if (idx === 0 && /^[^：:]{2,18}[-—][^：:]{1,24}[：:]\s*$/.test(line)) return;
    if (idx === 0 && entry.name && line.replace(/[：:]\s*$/, '').endsWith(entry.name)) return;
    const kv = /^([^\s：:]{2,12})[：:]\s*(.*)$/.exec(line);
    if (kv) {
      cur = { key: kv[1].trim(), lines: kv[2] ? [kv[2]] : [] };
      sections.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    } else {
      cur = { key: '', lines: [line] };
      sections.push(cur);
    }
  });

  if (!sections.length) {
    return `<div class="aw-mj-sec"><div class="aw-mj-lbl">☀ 景象</div><div style="white-space:pre-wrap">${escTf(distillBrief(entry) || '暂无详细记述。')}</div></div>`;
  }

  const QUOTE_KEYS = /^(?:旅人手记|星象纪要|灾厄纪要|纪要|手记)$/;
  const META_KEYS = /^(?:天象层级|气象层级|气象图标|图标|预报简介|地图简介|常见地带|显现地带|时令倾向|出现条件|触发倾向|源头|交融源头|触发与门槛|灾厄门槛|门槛)$/;
  const HOOK_KEYS = /^(?:旅途钩子|观测影响|余韵|交互提示)$/;
  let h = theme === 'parchment' ? '<div class="aw-mj-scroll-div">══ ✦ ══</div>' : '';
  const metaRows = [];
  const flushMeta = () => {
    if (!metaRows.length) return;
    if (theme === 'archive') {
      h += '<table class="aw-mj-table">';
      metaRows.forEach(m => {
        h += `<tr><th>${escTf(m.key)}</th><td style="white-space:pre-wrap">${escTf(m.text)}</td></tr>`;
      });
      h += '</table>';
    } else {
      h += '<div class="aw-mj-meta">';
      metaRows.forEach(m => {
        h += `<div><span class="aw-mj-chip">${escTf(m.key)}</span><span style="white-space:pre-wrap">${escTf(m.text)}</span></div>`;
      });
      h += '</div>';
    }
    metaRows.length = 0;
  };

  sections.forEach(sec => {
    if (/^(?:图鉴配图|配图|插图|图片|气象图标|图标)$/.test(sec.key)) return;
    const text = sec.lines.join('\n').trim();
    if (!text && !sec.key) return;
    if (META_KEYS.test(sec.key)) {
      metaRows.push({ key: sec.key, text });
      return;
    }
    flushMeta();
    if (QUOTE_KEYS.test(sec.key)) {
      h += `<div class="aw-mj-quote"><div class="aw-mj-lbl">✦ ${escTf(sec.key)}</div><div style="white-space:pre-wrap">${escTf(text)}</div></div>`;
    } else if (HOOK_KEYS.test(sec.key)) {
      h += `<div class="aw-mj-hook"><div class="aw-mj-lbl">⚑ ${escTf(sec.key)}</div><div style="white-space:pre-wrap">${escTf(text)}</div></div>`;
    } else if (sec.key) {
      const icon = sec.key === '景象' ? '☀ ' : '◈ ';
      h += `<div class="aw-mj-sec"><div class="aw-mj-lbl">${icon}${escTf(sec.key)}</div><div style="white-space:pre-wrap">${escTf(text)}</div></div>`;
    } else {
      h += `<div class="aw-mj-sec" style="white-space:pre-wrap">${escTf(text)}</div>`;
    }
  });
  flushMeta();
  return h;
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
      padding-bottom: 6px; margin-bottom: 6px;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
    }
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

function formatCreatureImage(entry, concealed, surface) {
  if (!entry.imageUrl) return '';
  const css = surface === 'popover' ? 'aw-pop-img' : 'aw-codex-img';
  return `<div class="${css}-wrap ${css}-wrap--creature${concealed ? ` ${css}-wrap--silhouette` : ''}" data-aw-creature-image="1"${concealed ? '' : ' data-aw-creature-image-zoom="1" title="点击查看大图"'}>
    <img class="${css} ${css}--contain${concealed ? ` ${css}--silhouette` : ''}" src="${escTf(entry.imageUrl)}" alt="${concealed ? '' : escTf(entry.name)}"${concealed ? ' aria-hidden="true"' : ''} loading="lazy">${!concealed && surface === 'popover' ? '<span class="aw-pop-img-hint">点击看大图</span>' : ''}
  </div>`;
}

function bindCreatureImage(container, entry, doc, subtitle, onLightbox) {
  const wrap = container.querySelector('[data-aw-creature-image]');
  const img = container.querySelector('.aw-pop-img--contain, .aw-codex-img--contain');
  if (!wrap || !img) return;
  img.onerror = () => wrap.remove();
  if (img.complete && img.naturalWidth === 0) {
    img.onerror();
    return;
  }
  if (wrap.getAttribute('data-aw-creature-image-zoom') === '1') {
    wrap.onclick = ev => {
      ev.stopPropagation();
      const lightbox = openImageLightbox(doc, entry.imageUrl, entry.name, subtitle);
      lightbox?.setAttribute?.('data-aw-creature-lightbox', entry.codexId);
      onLightbox?.(lightbox);
    };
  }
}

function openImageLightbox(doc, imageUrl, title, subtitle) {
  if (!doc || !imageUrl) return null;
  ensureTextFloatStyles(doc);
  let lb = doc.getElementById('__aw_lightbox__');
  if (!lb) {
    lb = doc.createElement('div');
    lb.id = '__aw_lightbox__';
    (doc.body || doc.documentElement).appendChild(lb);
  }
  lb.removeAttribute?.('data-aw-creature-lightbox');
  lb.innerHTML = `<div class="aw-lb-card" data-aw-lb-card="1">
    <img class="aw-lb-img" src="${escTf(imageUrl)}" alt="${escTf(title || '天象配图')}">
    <div class="aw-lb-cap">
      <span>${escTf(title || '')}${subtitle ? ` · <span style="opacity:0.75;font-weight:500">${escTf(subtitle)}</span>` : ''}</span>
      <button type="button" class="aw-lb-close" data-aw-lb-close="1">关闭 ✕</button>
    </div>
  </div>`;
  lb.style.display = 'flex';

  const close = () => {
    lb.style.display = 'none';
    lb.innerHTML = '';
  };
  lb.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const tgt = ev && ev.target;
    if (tgt === lb || (tgt && tgt.getAttribute && tgt.getAttribute('data-aw-lb-close'))) {
      close();
    }
  };
  const img = lb.querySelector('.aw-lb-img');
  if (img) {
    img.onerror = () => {
      close();
    };
  }
  const btn = lb.querySelector('[data-aw-lb-close]');
  if (btn) {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      close();
    };
  }
  const card = lb.querySelector('[data-aw-lb-card]');
  if (card) {
    card.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    };
  }
  return lb;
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
    if (typeof opts.getFontSize === 'function') {
      const ext = opts.getFontSize();
      if (ext != null && isFinite(Number(ext))) return clampFontSize(ext);
    }
    return clampFontSize(TF.prefs.fontSize || 15);
  }

  function loadTfPrefs() {
    try {
      const st = getTfStorage();
      if (!st) return;
      const uiRaw = st.getItem('__astaria_weather_prefs__');
      if (uiRaw) {
        try {
          const uo = JSON.parse(uiRaw);
          if (uo && typeof uo.textFloatFontSize === 'number' && isFinite(uo.textFloatFontSize)) {
            TF.prefs.fontSize = clampFontSize(uo.textFloatFontSize);
          }
        } catch (e) { /* ignore */ }
      }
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
    const doc = TF.doc;
    const startDrag = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.preventDefault) ev.preventDefault();
      cancelCloseTimer();
      TF.resizing = true;
      const pt = (ev && ev.touches && ev.touches[0]) || ev || {};
      const startX = Number(pt.clientX) || 0;
      const startY = Number(pt.clientY) || 0;
      const Win = doc.defaultView || host;
      const vw = (Win && Win.innerWidth) || 960;
      const vh = (Win && Win.innerHeight) || 720;
      const startW = (boxEl.offsetWidth && boxEl.offsetWidth > 60)
        ? boxEl.offsetWidth
        : (kind === 'mini' ? TF.prefs.miniWidth : TF.prefs.popWidth);
      const startH = (boxEl.offsetHeight && boxEl.offsetHeight > 60)
        ? boxEl.offsetHeight
        : (kind === 'mini' ? TF.prefs.miniHeight : (TF.prefs.popMaxHeight || 180));

      if (boxEl.classList && typeof boxEl.classList.add === 'function') {
        boxEl.classList.add('aw-tf--resizing');
      }

      const onMove = mv => {
        const mp = (mv && mv.touches && mv.touches[0]) || mv || {};
        const dx = (Number(mp.clientX) || startX) - startX;
        const dy = (Number(mp.clientY) || startY) - startY;
        if (kind === 'pop') {
          TF.prefs.popWidth = Math.max(210, Math.min(Math.min(560, vw - 20), Math.round(startW + dx)));
          TF.prefs.popMaxHeight = Math.max(120, Math.min(Math.min(560, vh - 24), Math.round(startH + dy)));
        } else {
          TF.prefs.miniWidth = Math.max(280, Math.min(Math.min(760, vw - 20), Math.round(startW + dx)));
          TF.prefs.miniHeight = Math.max(220, Math.min(Math.min(620, vh - 24), Math.round(startH + dy)));
          const bodyEl = boxEl.querySelector ? boxEl.querySelector('.aw-mini-body') : null;
          if (bodyEl && bodyEl.classList) {
            if (TF.prefs.miniWidth < 370) bodyEl.classList.add('aw-mini-body--stack');
            else bodyEl.classList.remove('aw-mini-body--stack');
          }
        }
        applySizeVars(boxEl, kind);
      };

      const onUp = () => {
        TF.resizing = false;
        if (boxEl.classList && typeof boxEl.classList.remove === 'function') {
          boxEl.classList.remove('aw-tf--resizing');
        }
        if (typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('mousemove', onMove);
          doc.removeEventListener('mouseup', onUp);
          doc.removeEventListener('touchmove', onMove);
          doc.removeEventListener('touchend', onUp);
        }
        saveTfPrefs();
      };

      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('mousemove', onMove);
        doc.addEventListener('mouseup', onUp);
        doc.addEventListener('touchmove', onMove);
        doc.addEventListener('touchend', onUp);
      }
    };

    gripEl.onmousedown = startDrag;
    gripEl.ontouchstart = startDrag;
  }

  function isEnabled() {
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
    const state = typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null;
    return state && state.enabled ? state : null;
  }

  function buildCatalogMatcher() {
    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    const enabled = (cat && Array.isArray(cat.enabled)) ? cat.enabled : [];
    const creatures = getEnabledCreatureState();
    const creatureEntries = Array.isArray(creatures?.entries) ? creatures.entries : [];
    const bracketRaw = typeof opts.getWeatherBracket === 'function'
      ? (opts.getWeatherBracket() || DEFAULT_WEATHER_BRACKET)
      : DEFAULT_WEATHER_BRACKET;
    const bracket = parseBracketPair(bracketRaw);
    const validName = name => typeof name === 'string' && name.length >= 2;
    const weatherNames = new Set(enabled.map(e => e && e.name).filter(validName));
    const creatureNames = new Set(creatureEntries.filter(e => e && !e.disabled).map(e => e.name).filter(validName));
    // The same brackets mark both domains. Keep weather precedence for names already recognized there.
    for (const name of weatherNames) creatureNames.delete(name);
    const names = [...weatherNames, ...creatureNames].sort((a, b) => b.length - a.length);
    const sig = JSON.stringify([bracket.raw, names, [...creatureNames]]);
    const changed = sig !== TF.lastCatSig;
    if (changed) {
      TF.lastCatSig = sig;
      TF.compiledNames = names;
      debugMatcherVersion++;
    }
    return { sig, changed, names: TF.compiledNames, creatureNames, bracket, enabledCount: enabled.length };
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
    if (TF.resizing || TF.miniOpen) return;
    cancelCloseTimer();
    TF.closeTimer = setTimeout(() => {
      if (TF.resizing || TF.miniOpen) return;
      hidePopover(true);
    }, 180);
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
      if (typeof opts.getCodexTheme === 'function') {
        const t = opts.getCodexTheme();
        if (t === 'journal' || t === 'parchment' || t === 'archive' || t === 'minimal') return t;
      }
      const st = getTfStorage();
      if (st) {
        const raw = st.getItem('__astaria_weather_prefs__');
        if (raw) {
          const p = JSON.parse(raw);
          if (p && (p.codexTheme === 'journal' || p.codexTheme === 'parchment' || p.codexTheme === 'archive' || p.codexTheme === 'minimal')) {
            return p.codexTheme;
          }
        }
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
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
    const vars = [
      '--theme-card-bg', '--theme-card-border', '--theme-text-primary',
      '--theme-text-secondary', '--theme-text-muted', '--theme-primary-bg',
      '--theme-primary-text', '--theme-surface-muted', '--theme-window-bg'
    ];
    try {
      const tfWin = TF.doc && TF.doc.defaultView;
      if (tfWin && typeof tfWin.getComputedStyle === 'function') {
        const fontSrc = TF.chatRoot || TF.doc.body || TF.doc.documentElement;
        if (fontSrc) {
          const cf = tfWin.getComputedStyle(fontSrc).fontFamily;
          if (cf && String(cf).trim()) {
            el.style.setProperty('--aw-chat-font', String(cf).trim());
          }
        }
      }

      // 1. Apply cached card theme immediately so there is zero red/default flash on first paint
      const st = getTfStorage();
      if (st) {
        try {
          const rawC = st.getItem(TF_THEME_CACHE_KEY);
          if (rawC) {
            const cached = JSON.parse(rawC);
            if (cached && typeof cached === 'object') {
              for (const v of vars) {
                if (cached[v]) el.style.setProperty(v, String(cached[v]));
              }
            }
          }
        } catch (e) { /* ignore */ }
      }

      // 2. Read live card theme variables from [data-page="map"] or status iframe and refresh cache
      const src = findThemeSourceEl();
      if (src) {
        const cs = src.win.getComputedStyle(src.el);
        const captured = {};
        for (const v of vars) {
          const val = cs.getPropertyValue(v).trim();
          if (val) {
            el.style.setProperty(v, val);
            captured[v] = val;
          }
        }
        if (st && Object.keys(captured).length) {
          try { st.setItem(TF_THEME_CACHE_KEY, JSON.stringify(captured)); } catch (e) { /* ignore */ }
        }
        return;
      }

      // 3. Fallback to SillyTavern's native frontend theme CSS vars (--SmartTheme*) if no status card exists
      if (tfWin && typeof tfWin.getComputedStyle === 'function' && (TF.doc.body || TF.doc.documentElement)) {
        const rootCs = tfWin.getComputedStyle(TF.doc.documentElement || TF.doc.body);
        const pairs = [
          ['--theme-card-bg', '--SmartThemeBlurTintColor'],
          ['--theme-text-primary', '--SmartThemeBodyColor'],
          ['--theme-text-secondary', '--SmartThemeBodyColor'],
          ['--theme-card-border', '--SmartThemeBorderColor'],
          ['--theme-primary-bg', '--SmartThemeEmColor'],
          ['--theme-window-bg', '--SmartThemeBlurTintColor']
        ];
        for (const [dstV, srcV] of pairs) {
          if (rootCs.getPropertyValue(dstV).trim()) continue;
          const sv = rootCs.getPropertyValue(srcV).trim();
          if (sv) el.style.setProperty(dstV, sv);
        }
      }
    } catch (e) { /* ignore */ }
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

  function formatMiniDetailHtml(entry, unlockedObj, isRevealed, iconMode) {
    if (!entry) return '<div style="opacity:0.7">未找到匹配的天象条目。</div>';
    const tierLbl = TF_TIER_LABELS[entry.tier] || '天象';
    const isUnl = Boolean(unlockedObj);
    const regNames = (entry.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
    const regionHint = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '') || '待探索');
    const monthHint = entry.months && entry.months.length ? `${entry.months.join('/')}月` : '全年皆可';

    if (!isRevealed) {
      let mh = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        ${renderWeatherIcon('cloudy', iconMode, 16)}
        <b style="font-size:12.5px">??? · 未知${escTf(tierLbl)}</b>
        <span class="aw-pop-pill">？ 未遇见</span>
      </div>`;
      mh += `<div class="aw-mj-meta">
        <div><span class="aw-mj-chip">出没大区</span><span>${escTf(regionHint)}</span></div>
        <div><span class="aw-mj-chip">时令窗口</span><span>${escTf(monthHint)}</span></div>
      </div>`;
      mh += `<div class="aw-mj-hook"><div class="aw-mj-lbl">探索提示</div><div>在对应地带满足气象与时令条件即可点亮收录；点右上「隐藏」切至「全览」查阅。</div></div>`;
      return mh;
    }

    let h = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      ${renderWeatherIcon(entry.iconKey, iconMode, 16)}
      <b style="font-size:13.5px">${escTf(entry.name)}</b>
      <span class="aw-pop-pill">${escTf(tierLbl)}</span>
      <span class="aw-pop-pill ${isUnl ? 'aw-pop-pill--unlocked' : ''}">${isUnl ? '已收录' : '未遇见'}</span>
    </div>`;
    if (isUnl && (unlockedObj.firstAt || unlockedObj.region)) {
      h += `<div style="font-size:10px;opacity:0.75;margin-top:4px">★ 首次收录：${escTf(unlockedObj.region || '阿斯塔利亚')} · ${escTf(unlockedObj.firstAt || '')}</div>`;
    }
    h += `<div style="font-size:10px;opacity:0.75;margin-top:4px">收录范围：${escTf(regionHint)} ｜ 时令窗口：${escTf(monthHint)}</div>`;

    if (entry.imageUrl) {
      h += `<div class="aw-pop-img-wrap" data-aw-mc-zoom="1" title="点击查看大图">
        <img class="aw-pop-img" src="${escTf(entry.imageUrl)}" alt="${escTf(entry.name)}" loading="lazy">
      </div>`;
    }

    // Complete untruncated formatting synced to Map Codex active theme
    h += formatLoreJournalHtml(entry, getActiveCodexTheme());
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

    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    const entries = (cat && Array.isArray(cat.enabled)) ? cat.enabled : [];
    const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
    const unlocked = codex.unlocked || {};
    const iconMode = typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
    const unlockedCount = entries.filter(e => Boolean(unlocked[e.name])).length;

    if (!shell.isComposing() && shell.searchInp.value !== (TF.miniSearch || '')) {
      shell.searchInp.value = TF.miniSearch || '';
    }

    const searchLow = String(TF.miniSearch || '').trim().toLowerCase();
    const filtered = entries.filter(e => {
      if (TF.miniFilterTier !== 'all' && e.tier !== TF.miniFilterTier) return false;
      const isUnl = Boolean(unlocked[e.name]);
      if (TF.miniFilterStatus === 'unlocked' && !isUnl) return false;
      if (searchLow) {
        const revealed = isUnl || TF.miniBrowseAll;
        const hay = revealed ? `${e.name} ${e.summary} ${e.content}`.toLowerCase() : (TF_TIER_LABELS[e.tier] || '').toLowerCase();
        if (!hay.includes(searchLow)) return false;
      }
      return true;
    }).sort((a, b) => {
      const ua = unlocked[a.name] ? 1 : 0;
      const ub = unlocked[b.name] ? 1 : 0;
      if (ub !== ua) return ub - ua;
      return a.name.localeCompare(b.name, 'zh');
    });

    const selected = filtered.find(e => e.name === TF.miniSelectedName)
      || entries.find(e => e.name === TF.miniSelectedName)
      || filtered[0]
      || null;
    if (selected && !TF.miniSelectedName) TF.miniSelectedName = selected.name;

    shell.headDiv.innerHTML = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:800;font-size:12.5px">
        <span>天象图鉴</span>
        <span class="aw-pop-pill">已收录 ${unlockedCount}/${entries.length}</span>
      </div>
      <div style="display:flex;align-items:center;gap:5px">
        <button type="button" class="aw-mini-chip ${TF.miniBrowseAll ? 'aw-mini-chip--on' : ''}" data-aw-mc-act="toggle-all">${TF.miniBrowseAll ? '全览' : '隐藏'}</button>
        <button type="button" class="aw-pop-close" data-aw-mc-act="close" title="关闭图鉴小窗">×</button>
      </div>`;
    const closeBtn = shell.headDiv.querySelector('[data-aw-mc-act="close"]');
    if (closeBtn) closeBtn.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeMiniCodex(); };
    const togAllBtn = shell.headDiv.querySelector('[data-aw-mc-act="toggle-all"]');
    if (togAllBtn) {
      togAllBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        TF.miniBrowseAll = !TF.miniBrowseAll;
        renderMiniCodex();
      };
    }

    let fHtml = '';
    [['all', '全部'], ['unlocked', '已收录']].forEach(([sid, lbl]) => {
      fHtml += `<button type="button" class="aw-mini-chip ${TF.miniFilterStatus === sid ? 'aw-mini-chip--on' : ''}" data-aw-mc-st="${sid}">${lbl}</button>`;
    });
    [['all', '全层级'], ['region', '大区'], ['celestial', '星穹'], ['micro', '微观'], ['mana', '魔力'], ['grace', '神恩'], ['sovereign', '尊位'], ['disaster', '灾厄']].forEach(([tid, lbl]) => {
      fHtml += `<button type="button" class="aw-mini-chip ${TF.miniFilterTier === tid ? 'aw-mini-chip--on' : ''}" data-aw-mc-tr="${tid}">${lbl}</button>`;
    });
    shell.filterBtnsSpan.innerHTML = fHtml;
    shell.filterBtnsSpan.querySelectorAll('[data-aw-mc-st]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        TF.miniFilterStatus = b.getAttribute('data-aw-mc-st') || 'all';
        renderMiniCodex();
      };
    });
    shell.filterBtnsSpan.querySelectorAll('[data-aw-mc-tr]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        TF.miniFilterTier = b.getAttribute('data-aw-mc-tr') || 'all';
        renderMiniCodex();
      };
    });

    const prevMiniScroll = shell.listDiv.scrollTop || 0;
    const miniFilterSig = `${TF.miniBrowseAll}|${TF.miniFilterStatus}|${TF.miniFilterTier}|${TF.miniSearch}`;
    const keepMiniScroll = TF._lastMiniFilterSig === miniFilterSig;
    TF._lastMiniFilterSig = miniFilterSig;

    shell.listDiv.innerHTML = filtered.map((e, idx) => {
      const isSel = selected && selected.name === e.name;
      const isUnl = Boolean(unlocked[e.name]);
      const revealed = isUnl || TF.miniBrowseAll;
      const tierLbl = TF_TIER_LABELS[e.tier] || '天象';
      const displayName = revealed ? e.name : `??? · 未知${tierLbl}`;
      return `<div class="aw-mini-item ${isSel ? 'aw-mini-item--sel' : ''} ${revealed ? '' : 'aw-mini-item--locked'}" data-aw-mc-pick="${idx}">
        <span style="display:inline-flex;align-items:center;gap:4px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${renderWeatherIcon(revealed ? e.iconKey : 'cloudy', iconMode, 12)}<span>${escTf(displayName)}</span></span>
        <span style="font-size:10px;opacity:0.75;flex-shrink:0">${isUnl ? '★' : '？'}</span>
      </div>`;
    }).join('') || '<div style="padding:8px;opacity:0.65;font-size:11px">无匹配条目</div>';
    if (keepMiniScroll && prevMiniScroll > 0) shell.listDiv.scrollTop = prevMiniScroll;

    shell.listDiv.querySelectorAll('[data-aw-mc-pick]').forEach(it => {
      it.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const picked = filtered[Number(it.getAttribute('data-aw-mc-pick'))];
        if (picked && picked.name) {
          TF.miniSelectedName = picked.name;
          renderMiniCodex();
        }
      };
    });

    const isRevealed = Boolean(selected && (unlocked[selected.name] || TF.miniBrowseAll));
    const activeTheme = getActiveCodexTheme();
    shell.detailDiv.setAttribute('class', `aw-mini-detail aw-mini-detail--${activeTheme}`);
    shell.detailDiv.innerHTML = formatMiniDetailHtml(selected, selected ? unlocked[selected.name] : null, isRevealed, iconMode);
    const mcZoom = shell.detailDiv.querySelector('[data-aw-mc-zoom]');
    if (mcZoom && selected && selected.imageUrl) {
      mcZoom.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const lb = openImageLightbox(doc, selected.imageUrl, selected.name, TF_TIER_LABELS[selected.tier] || '天象');
        syncThemeVarsTo(lb);
      };
    }
  }

  function openMiniCodex(termName, anchorEl) {
    if (!TF.doc) return false;
    TF.miniOpen = true;
    TF.miniSelectedName = String(termName || '');
    TF.miniUnlockHintName = String(termName || '');
    TF.miniFilterStatus = 'all';
    TF.miniFilterTier = 'all';
    renderMiniCodex();
    positionMiniCodex(anchorEl || TF.activeTermEl);
    return true;
  }

  function findCatalogEntry(name) {
    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    return cat && cat.byName && cat.byName[name];
  }

  function findTermEntry(name, isCreature) {
    if (!isCreature) return { entry: findCatalogEntry(name), row: null };
    const state = getEnabledCreatureState();
    const entry = state?.entries?.find(e => e?.name === name && !e.disabled);
    const row = entry && state.rows?.find(r => r?.entry?.codexId === entry.codexId && r?.entry?.name === name);
    return { entry, row, state };
  }

  function creaturePopoverProgress(entry, state) {
    const id = entry.codexId;
    const unlocked = Boolean(state.unlocked?.[id]);
    const light = state.fragmentLights?.[id];
    const visible = unlocked ? (entry.fragments || []).filter(item =>
      Object.hasOwn(light?.manual || {}, item.key) || Object.hasOwn(light?.encounter || {}, item.key)) : [];
    const brief = visible.find(item => item.key === 'definition')?.text
      || visible.find(item => item.key === 'appearance')?.text
      || (unlocked ? '其余档案尚未点亮。' : entry.silhouette || '遭遇后解锁详细档案。');
    return {
      unlocked,
      brief,
      signature: JSON.stringify([state.chatRevision || 0, id, unlocked, visible.map(item => item.key), brief, entry.imageUrl])
    };
  }

  function revalidateCreaturePopover({ close = false } = {}) {
    if (TF.activeCreatureProgress) {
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
    const isCreature = termEl.getAttribute?.('data-aw-domain') === 'creature';
    const { entry, row, state } = findTermEntry(name, isCreature);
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

    const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
    const progress = isCreature ? creaturePopoverProgress(entry, state) : null;
    const unlocked = progress ? progress.unlocked : Boolean(codex.unlocked?.[name]);
    const iconMode = typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
    const codexEnabled = typeof opts.getCodexEnabled === 'function' ? Boolean(opts.getCodexEnabled()) : true;
    const concealed = isCreature && !unlocked;
    const canJump = codexEnabled && (!isCreature || (!concealed && typeof opts.onOpenCodex === 'function'));
    const title = concealed ? `??? · 未知${entry.category || '魔物'}生物` : entry.name;
    const jumpTitle = isCreature ? '点击查看生物图鉴详情' : '点击在旁边展开图鉴目录详情';
    const tierLbl = isCreature
      ? (entry.subdomain === 'monster' ? '魔物' : '普通生态')
      : (TF_TIER_LABELS[entry.tier] || '天象');
    const brief = progress ? progress.brief : distillBrief(entry);
    const icon = isCreature ? '' : renderWeatherIcon(entry.iconKey, iconMode, 15);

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
        ['稀有度', entry.rarityLabel],
        ['生态契合', Number.isFinite(row?.fit) ? `${row.fit}%` : ''],
        ['当前出没', row && (row.weight > 0 ? '可参与抽样' : '本区静默')]
      ];
      const rows = fields.filter(([, value]) => value != null && value !== '').map(([label, value]) =>
        `<div><span class="aw-mj-chip">${label}</span><span>${escTf(value)}</span></div>`);
      if (rows.length) html += `<div class="aw-mj-meta">${rows.join('')}</div>`;
    }
    html += `<div class="aw-pop-body">${escTf(brief)}</div>`;

    if (isCreature) {
      html += formatCreatureImage(entry, concealed, 'popover');
    } else if (entry.imageUrl) {
      html += `<div class="aw-pop-img-wrap" data-aw-pop-zoom="1" title="点击查看高清大图">
        <img class="aw-pop-img" src="${escTf(entry.imageUrl)}" alt="${escTf(entry.name)}" loading="lazy">
        <span class="aw-pop-img-hint">🔍 点击看大图</span>
      </div>`;
    }
    html += '<div class="aw-tf-resize-grip" data-aw-tf-resize="pop" title="按住斜拉调整浮窗宽高（自动记住大小）">↘</div>';

    pop.innerHTML = html;
    pop.style.display = 'block';
    TF.activeTermEl = termEl;
    TF.activeName = name;
    TF.activeFromClick = Boolean(click);
    TF.activeCreatureProgress = progress?.signature || null;
    positionPopover(termEl);
    if (click) click.reason = 'shown';

    const popGrip = pop.querySelector('[data-aw-tf-resize="pop"]');
    if (popGrip) wireCornerResize(popGrip, pop, 'pop');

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
        if (isCreature) {
          closeMiniCodex();
          hidePopover(true);
          opts.onOpenCodex(name, 'creature');
        } else {
          if (typeof opts.onJumpToCodex === 'function') opts.onJumpToCodex(name);
          openMiniCodex(name, termEl);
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
    const imgWrap = pop.querySelector('[data-aw-pop-zoom]');
    const imgEl = pop.querySelector('.aw-pop-img');
    if (imgEl) {
      imgEl.onerror = () => {
        if (imgWrap && typeof imgWrap.remove === 'function') imgWrap.remove();
        else if (imgWrap && imgWrap.style) imgWrap.style.display = 'none';
      };
    }
    if (imgWrap && entry.imageUrl) {
      imgWrap.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const lb = openImageLightbox(TF.doc, entry.imageUrl, entry.name, tierLbl);
        syncThemeVarsTo(lb);
      };
    }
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
          const isCreature = matcher.creatureNames.has(w.term);
          if (isCreature) span.setAttribute('data-aw-domain', 'creature');
          bindTermEvents(span, w.term, isCreature);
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

  function bindTermEvents(span, term, isCreature) {
    span.onmouseenter = () => showPopoverForTerm(span, term);
    span.onmouseleave = () => scheduleClosePopover();
    span.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const click = { term: String(term).slice(0, 120), catalogHit: null, reason: null };
      if (TF.activeTermEl === span && TF.popover?.style.display === 'block' && (!isCreature || TF.activeFromClick)) {
        hidePopover(true);
        click.reason = 'toggled-closed';
      } else {
        showPopoverForTerm(span, term, click);
      }
      if (click.catalogHit === null) {
        try { click.catalogHit = Boolean(findTermEntry(term, isCreature).entry); } catch (e) { /* diagnostic lookup only */ }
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
    const found = enabled ? findChatDoc() : null;
    const targetChanged = Boolean(found && (TF.doc !== found.doc || TF.chatRoot !== found.root));
    revalidateCreaturePopover({ close: !found || targetChanged });
    if (!enabled) {
      clearAllHighlights();
    } else if (targetChanged) {
      TF.doc = found.doc;
      TF.chatRoot = found.root;
      TF.docBound = false;
      ensureStyle(true);
      bindDocListeners(TF.doc);
      attachObserver();
    } else if (found) {
      ensureStyle();
    }

    let matcher;
    if (enabled && found) {
      matcher = buildCatalogMatcher();
    } else {
      // These paths previously returned before reading the catalog. Keep debug-only failures isolated.
      try { matcher = buildCatalogMatcher(); } catch (e) {
        matcher = { bracket: parseBracketPair(DEFAULT_WEATHER_BRACKET), enabledCount: null, names: [], sig: '' };
      }
    }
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
    if (TF.destroyed) return;
    if (TF.scanTimer) clearTimeout(TF.scanTimer);
    TF.scanTimer = setTimeout(() => {
      TF.scanTimer = null;
      scanNow(source);
    }, typeof delayMs === 'number' ? delayMs : 120);
  }

  function start() {
    loadTfPrefs();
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
  }

  return {
    TF,
    getDebugReport,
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
  formatCreatureImage,
  bindCreatureImage,
  distillBrief,
  collectTextNodes,
  isNodeSkipped
};
