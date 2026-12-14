// Sky Phenomenon Travelogue & Physical Open-Book Memo Controller (v1.3.2)
// Zero AI prompt token overhead: persists purely in TavernHelper chat variables (astaria_weather_memo).
// Features pure physical hardcover book (collapsible corner utility panel), paper inbox for repeat triggers & tear-page support,
// selectable fonts/font-size/rulings/custom imports, panel-safe sticker placement & auto-ghost drag mode.
const { renderWeatherIcon, renderUiIcon, getStickerSvgDataUrl, UI_ICON_PATHS, SVG_PATHS } = require('./icons');
const { esc, escStamp, decodeStamp, getUiStorage, triggerDownloadFile, ensureVersionedStyle } = require('./ui/host/domUtils');
const { syncThemeVariablesTo, resolveTavernHostDoc, Z_LAYER, mountOverlayPortal } = require('./ui/host/docBridge');
const { getAwMemoBookCss, makePageRulingBg, makeDashedLineBg, PARCHMENT_GRAIN_BG, LINEN_WEAVE_BG } = require('./ui/styles/memoStyles');
const { bindPointerDragSession } = require('./ui/host/gestureKit');
const MB_STYLE_VER = '1.3.13' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');
const MB_PREFS_KEY = '__astaria_weather_mb_prefs__';
const MB_TOAST_POS_KEY = '__astaria_weather_mb_toast_pos__';
const MB_POS_KEY = '__astaria_weather_mb_pos__';
const {
  MB_RULINGS,
  MB_TIER_LABELS,
  MB_FONTS,
  MB_TEXTURES,
  MB_STICKER_PACKS,
  MB_STICKER_LABEL_TO_ICON,
  sanitizeFilename,
  compressImageFileToDataUrl,
  createMemoBookSnapshotHelpers
} = require('./ui/units/memoBookPresetsUnit');
const { createMemoBookViewHelpers } = require('./ui/units/memoBookRenderUnit');
function ensureMemoBookStyles(doc) {
  if (!doc) return;
  const prev = doc.getElementById('__astaria_memo_book_css__');
  if (prev && prev.getAttribute && prev.getAttribute('data-aw-mb-ver') === MB_STYLE_VER) return;
  ensureVersionedStyle(doc, {
    id: '__astaria_memo_book_css__',
    verAttr: 'data-aw-mb-ver',
    ver: MB_STYLE_VER,
    css: getAwMemoBookCss(),
    appendTo: doc.head || doc.documentElement
  });
}
function createMemoBookController(host, options) {
  const opts = options || {}; const MB = {
    doc: null,
    chatBtn: null,
    bookModal: null,
    toastEl: null,
    toastTimer: null,
    open: false,
    panelOpen: false, // Clean pure book by default; corner toggle opens quick settings/stickers
    archiveMode: false,
    archiveMsg: '',
    drawerTab: 'stickers', // 'style' | 'stickers' inside collapsible panel
    stickerCat: 'wiki',
    stickerTargetPref: 'auto', // 'auto' | 'left' | 'right' | 'desk'
    customTextColor: '#2d2013',
    selectedStickerId: '',
    exportIncludeImages: false,
    importGroupDraft: '',
    importSyncChoice: null,
    editingGroupId: '',
    fontId: 'serif',
    textureId: 'rough_parchment',
    rulingId: 'dashed',
    fontSize: 14,
    customFontName: '',
    customFontSrc: '',
    customBgSrc: '',
    customBgMode: 'veil', // 'veil' | 'clear' | 'tile'
    styleScope: 'current', // 'current' | 'left' | 'right' | 'global'
    pageStyles: {},
    prefsLoaded: false,
    spreadIdx: 0,
    mobilePageOffset: 0,
    focusTermName: '',
    onlyAnnotated: false,
    inboxOpen: false,
    confirmTearTerm: '',
    shareMenuTerm: '',
    hasPurpleGlow: false,
    _dragGuardUntil: 0,
    deskOffset: null,
    toastKind: '', // '' | 'unlock' | 'share'
    toastDismissed: false,
    lastSharePreviewUrl: '',
    lastShareDownloadName: '',
    lastShareBlob: null,
    saveTimer: null,
    destroyed: false,
    pollTimer: null,
    _timers: new Set(),
    _pointerDisposers: new Set(),
    _eventRoot: null,
    _hudUnlockListener: null
  }; function estimateShareTextStats(noteText, name, stamp) {
    const body = String(noteText || '').trim(); const visible = body.replace(/\s+/g, ''); const charCount = Array.from(visible).length; const headerSample = `${String(name || '')}${String(stamp || '')}${body}`; let cjk = 0; let other = 0; for (const ch of Array.from(headerSample)) {
      if (/[\u3000-\u9fff\uff00-\uffef]/.test(ch)) cjk += 1; else if (!/\s/.test(ch)) other += 1;
    }
    const textBodyTokens = Math.max(12, Math.ceil(cjk * 1.6 + other * 0.45)); const totalTextModeTokens = 42 + textBodyTokens; const totalImgCompanionTokens = 52 + (body ? textBodyTokens : 0); return {
      charCount,
      textBodyTokens,
      totalTextModeTokens,
      totalImgCompanionTokens
    };
  }
  const memoSvc = opts.api?.codex?.memo; let selfMemoWriteDepth = 0; const requireMemo = name => {
    if (!memoSvc || typeof memoSvc[name] !== 'function') throw new Error(`当前环境缺少 memo.${name} 接口`);
    return memoSvc[name];
  }; const callMemoHost = (name, _fallback, ...args) => {
    const isWrite = !/^(load|list)/.test(name); if (isWrite) selfMemoWriteDepth += 1; try {
      return requireMemo(name)(...args);
    } finally {
      if (isWrite) selfMemoWriteDepth -= 1;
    }
  }; const callMemoPure = (name, _fallback, ...args) => requireMemo(name)(...args); const mb = {
    loadMemoBook: (...args) => callMemoHost('loadMemoBook', null, ...args),
    saveMemoNote: (...args) => callMemoHost('saveMemoNote', null, ...args),
    toggleMemoPin: (...args) => callMemoHost('toggleMemoPin', null, ...args),
    renameMemoGroup: (...args) => callMemoHost('renameMemoGroup', null, ...args),
    upsertMemoSticker: (...args) => callMemoHost('upsertMemoSticker', null, ...args),
    removeMemoSticker: (...args) => callMemoHost('removeMemoSticker', null, ...args),
    tearMemoPage: (...args) => callMemoHost('tearMemoPage', null, ...args),
    claimInboxPaper: (...args) => callMemoHost('claimInboxPaper', null, ...args),
    dismissInboxPaper: (...args) => callMemoHost('dismissInboxPaper', null, ...args),
    clearInboxPapers: (...args) => callMemoHost('clearInboxPapers', null, ...args),
    applyMemoCodexSync: (...args) => callMemoHost('applyMemoCodexSync', null, ...args),
    listMemoVaultSnapshots: (...args) => callMemoHost('listMemoVaultSnapshots', null, ...args),
    saveMemoVaultSnapshot: (...args) => callMemoHost('saveMemoVaultSnapshot', null, ...args),
    loadMemoShare: (...args) => callMemoHost('loadMemoShare', null, ...args),
    setMemoShare: (...args) => callMemoHost('setMemoShare', null, ...args),
    clearMemoShare: (...args) => callMemoHost('clearMemoShare', null, ...args),
    loadFavoriteMemes: (...args) => callMemoHost('loadFavoriteMemes', null, ...args),
    addFavoriteMeme: (...args) => callMemoHost('addFavoriteMeme', null, ...args),
    removeFavoriteMeme: (...args) => callMemoHost('removeFavoriteMeme', null, ...args),
    importMemoDiaryText: (...args) => callMemoHost('importMemoDiaryText', null, ...args),
    exportMemoDiaryText: (...args) => callMemoPure('exportMemoDiaryText', null, ...args),
    formatSnapshotTimestamp: (...args) => callMemoPure('formatSnapshotTimestamp', null, ...args),
    captureContext: (...args) => callMemoPure('captureContext', null, ...args),
    capturePresentCharacters: (...args) => callMemoPure('capturePresentCharacters', null, ...args),
    extractStorySnippetForMemo: (...args) => callMemoPure('extractStorySnippetForMemo', null, ...args),
    getTurnKey: (...args) => (
      memoSvc && typeof memoSvc.getTurnKey === 'function'
        ? memoSvc.getTurnKey(...args)
        : (typeof opts.getCurrentTurnKey === 'function' ? opts.getCurrentTurnKey(...args) : '')
    ),
    acknowledgeTurn: (...args) => {
      selfMemoWriteDepth += 1; try {
        return memoSvc && typeof memoSvc.acknowledgeTurn === 'function'
          ? memoSvc.acknowledgeTurn(...args)
          : (typeof opts.onAcknowledgeTurn === 'function' ? opts.onAcknowledgeTurn(...args) : undefined);
      } finally {
        selfMemoWriteDepth -= 1;
      }
    }
  }; function readSharedPrefs() {
    const p = opts.api?.store?.getPrefs?.(); return (p && typeof p === 'object') ? p : {};
  }
  function getWeatherCatalog() {
    return opts.api?.domains?.getCatalog?.('weather') || (typeof opts.getCatalog === 'function' ? opts.getCatalog() : null);
  }
  function getWeatherCodex() {
    return opts.api?.codex?.getDomainCodex?.('weather') || (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
  }
  function getSnapshot() {
    return opts.api?.store?.getSnapshot?.() || (typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null);
  }
  function getIconMode() {
    const p = readSharedPrefs(); if (typeof p.iconMode === 'string' && p.iconMode) return p.iconMode; return typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
  }
  function getBookSize() {
    const p = readSharedPrefs(); if (p.memoWidthPct != null || p.memoHeightPct != null) {
      return { widthPct: p.memoWidthPct, heightPct: p.memoHeightPct };
    }
    return typeof opts.getBookSize === 'function' ? (opts.getBookSize() || {}) : {};
  }
  function isEnabled() {
    const p = readSharedPrefs(); if (typeof p.modMemoBook === 'boolean') return p.modMemoBook; return typeof opts.getEnabled === 'function' ? Boolean(opts.getEnabled()) : true;
  }
  function getStorage(doc) {
    return getUiStorage(host, doc && doc.defaultView);
  }
  function normalizePageStyleObj(p) {
    if (!p || typeof p !== 'object') return {}; const out = {}; if (MB_FONTS[p.fontId]) out.fontId = p.fontId; if (MB_TEXTURES[p.textureId]) out.textureId = p.textureId; if (MB_RULINGS[p.rulingId]) out.rulingId = p.rulingId; if (isFinite(Number(p.fontSize))) out.fontSize = Math.max(11, Math.min(26, Math.round(Number(p.fontSize)))); if (typeof p.customFontName === 'string') out.customFontName = p.customFontName.slice(0, 80); if (typeof p.customFontSrc === 'string') out.customFontSrc = p.customFontSrc.slice(0, 1800000); if (typeof p.customBgSrc === 'string') out.customBgSrc = p.customBgSrc.slice(0, 600000); if (p.customBgMode === 'veil' || p.customBgMode === 'clear' || p.customBgMode === 'tile') out.customBgMode = p.customBgMode; return out;
  }
  function loadBookPrefs(doc) {
    if (MB.prefsLoaded) return; MB.prefsLoaded = true; const st = getStorage(doc); if (!st) return; try {
      const raw = st.getItem(MB_PREFS_KEY); if (raw) {
        const p = JSON.parse(raw); if (p && MB_FONTS[p.fontId]) MB.fontId = p.fontId; if (p && MB_TEXTURES[p.textureId]) MB.textureId = p.textureId; if (p && MB_RULINGS[p.rulingId]) MB.rulingId = p.rulingId; if (p && isFinite(Number(p.fontSize))) MB.fontSize = Math.max(11, Math.min(26, Math.round(Number(p.fontSize)))); if (p && typeof p.customFontName === 'string') MB.customFontName = p.customFontName.slice(0, 80); if (p && typeof p.customFontSrc === 'string') MB.customFontSrc = p.customFontSrc.slice(0, 1800000); if (p && typeof p.customBgSrc === 'string') MB.customBgSrc = p.customBgSrc.slice(0, 600000); if (p && (p.customBgMode === 'veil' || p.customBgMode === 'clear' || p.customBgMode === 'tile')) MB.customBgMode = p.customBgMode; if (p && p.pageStyles && typeof p.pageStyles === 'object') {
          const ps = {}; Object.keys(p.pageStyles).forEach(k => {
            const norm = normalizePageStyleObj(p.pageStyles[k]); if (Object.keys(norm).length) ps[k] = norm;
          }); MB.pageStyles = ps;
        }
      }
    } catch (e) { /* ignore */ }
  }
  function saveBookPrefs(doc) {
    const st = getStorage(doc); if (!st) return; const payload = {
      fontId: MB.fontId,
      textureId: MB.textureId,
      rulingId: MB.rulingId,
      fontSize: MB.fontSize,
      customFontName: MB.customFontName,
      customFontSrc: MB.customFontSrc,
      customBgSrc: MB.customBgSrc,
      customBgMode: MB.customBgMode,
      pageStyles: MB.pageStyles || {}
    }; try {
      st.setItem(MB_PREFS_KEY, JSON.stringify(payload));
    } catch (e) {
      try {
        st.setItem(MB_PREFS_KEY, JSON.stringify(Object.assign({}, payload, {
          customFontSrc: payload.customFontSrc.startsWith('data:') ? '' : payload.customFontSrc,
          customBgSrc: payload.customBgSrc.length > 180000 ? '' : payload.customBgSrc
        })));
      } catch (e2) { /* ignore */ }
    }
  }
  function getGlobalStyleObj() {
    return {
      fontId: MB.fontId,
      textureId: MB.textureId,
      rulingId: MB.rulingId,
      fontSize: MB.fontSize,
      customFontName: MB.customFontName,
      customFontSrc: MB.customFontSrc,
      customBgSrc: MB.customBgSrc,
      customBgMode: MB.customBgMode
    };
  }
  function resolvePageStyle(pageKey) {
    const base = getGlobalStyleObj(); const ov = (pageKey && pageKey !== '__global__' && MB.pageStyles && MB.pageStyles[pageKey]) || null; if (!ov) return Object.assign(base, { hasCustom: false }); return Object.assign(base, ov, { hasCustom: Object.keys(ov).length > 0 });
  }
  function getStyleScopeContext(leftPage, rightPage, doc) {
    const leftKey = leftPage ? (leftPage.kind === 'index' ? '__index__' : leftPage.name) : '__blank_left__'; const leftLabel = leftPage ? (leftPage.kind === 'index' ? '扉页' : leftPage.name) : '左留白页'; const rightKey = rightPage ? rightPage.name : '__blank_right__'; const rightLabel = rightPage ? rightPage.name : '右留白页'; const Win = (doc && doc.defaultView) || host; const isNarrow = Boolean(Win && Win.innerWidth && Win.innerWidth <= 640); let activeSide = MB.styleScope; if (activeSide === 'current') {
      if (isNarrow) activeSide = MB.mobilePageOffset === 0 ? 'left' : 'right'; else if (MB.focusTermName && MB.focusTermName === leftKey) activeSide = 'left'; else activeSide = rightPage ? 'right' : 'left';
    }
    const targetKey = activeSide === 'global' ? '__global__' : (activeSide === 'left' ? leftKey : rightKey); const targetLabel = activeSide === 'global' ? '全本通用' : (activeSide === 'left' ? leftLabel : rightLabel); return {
      scope: MB.styleScope,
      activeSide,
      targetKey,
      targetLabel,
      leftKey,
      leftLabel,
      rightKey,
      rightLabel,
      style: resolvePageStyle(targetKey)
    };
  }
  function hexToRgba(hex, alpha) {
    const clean = String(hex || '').trim().replace(/^#/, ''); if (/^[0-9a-f]{6}$/i.test(clean)) {
      const r = parseInt(clean.slice(0, 2), 16); const g = parseInt(clean.slice(2, 4), 16); const b = parseInt(clean.slice(4, 6), 16); return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return `rgba(243, 229, 199, ${alpha})`;
  }
  function getActiveFontStack(stOpt) {
    const st = stOpt || getGlobalStyleObj(); const base = (MB_FONTS[st.fontId] || MB_FONTS.serif).stack; if (st.customFontName) {
      const safeName = st.customFontName.replace(/["'\\;]/g, ''); return `"${safeName}", ${base}`;
    }
    return base;
  }
  function syncCustomFontTag(doc, styleListOpt) {
    if (!doc || !doc.head) return; const list = Array.isArray(styleListOpt) && styleListOpt.length ? styleListOpt : [getGlobalStyleObj()]; const cssLinks = []; const faceRules = []; const seen = new Set(); list.forEach(st => {
      if (!st || !st.customFontSrc) return; const sig = `${st.customFontName}|${st.customFontSrc}`; if (seen.has(sig)) return; seen.add(sig); if (/^https?:\/\/.+\.css/i.test(st.customFontSrc)) {
        cssLinks.push(st.customFontSrc);
      } else if (st.customFontName && /^(?:data:|https?:\/\/|\/)/i.test(st.customFontSrc)) {
        const safeFam = st.customFontName.replace(/["'\\;]/g, ''); const safeUrl = st.customFontSrc.replace(/["'\\]/g, ''); faceRules.push(`@font-face { font-family: "${safeFam}"; src: url("${safeUrl}"); font-display: swap; }`);
      }
    }); const oldStyle = doc.getElementById('__aw_mb_custom_font__'); const oldLink = doc.getElementById('__aw_mb_custom_font_css__'); if (cssLinks.length) {
      const lnk = oldLink || doc.createElement('link'); lnk.id = '__aw_mb_custom_font_css__'; lnk.rel = 'stylesheet'; lnk.href = cssLinks[0]; if (!oldLink) doc.head.appendChild(lnk);
    } else if (oldLink && oldLink.remove) {
      oldLink.remove();
    }
    if (faceRules.length) {
      const stEl = oldStyle || doc.createElement('style'); stEl.id = '__aw_mb_custom_font__'; stEl.textContent = faceRules.join('\n'); if (!oldStyle) doc.head.appendChild(stEl);
    } else if (oldStyle && oldStyle.remove) {
      oldStyle.remove();
    }
  }
  function findHostDoc() {
    let fallbackDoc = null; try { fallbackDoc = host && host.document; } catch (e) { /* ignore */ }
    if (!fallbackDoc && typeof document !== 'undefined') fallbackDoc = document; return resolveTavernHostDoc(host, fallbackDoc, { includeParent: false });
  }
  function syncThemeTo(el, doc) {
    if (!el || !doc) return; syncThemeVariablesTo(el, typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : doc, host);
  }
  function applyBookTypographyAndPaper(el, doc, styleOpt, allStylesOpt) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return; const st = styleOpt || getGlobalStyleObj(); syncCustomFontTag(doc || MB.doc, allStylesOpt || [st]); const t = MB_TEXTURES[st.textureId] || MB_TEXTURES.rough_parchment; const fs = Math.max(11, Math.min(26, Math.round(Number(st.fontSize) || 14))); const lh = Math.max(22, Math.round(fs * 2)); el.style.setProperty('--aw-mb-font', getActiveFontStack(st)); el.style.setProperty('--aw-mb-font-size', `${fs}px`); el.style.setProperty('--aw-mb-line-h', `${lh}px`); el.style.setProperty('--aw-mb-page-bg', t.pageBg); el.style.setProperty('--aw-mb-ink', t.ink); el.style.setProperty('--aw-mb-muted', t.muted); el.style.setProperty('--aw-mb-accent', t.accent); el.style.setProperty('--aw-mb-border', t.border); el.style.setProperty('--aw-mb-line-bg', makePageRulingBg(st.rulingId || 'dashed', t.lineStroke, lh));
  }
  function buildPageInlineStyle(pageKey) {
    const st = resolvePageStyle(pageKey); const t = MB_TEXTURES[st.textureId] || MB_TEXTURES.rough_parchment; const fs = Math.max(11, Math.min(26, Math.round(Number(st.fontSize) || 14))); const lh = Math.max(22, Math.round(fs * 2)); const vars = [
      `--aw-mb-font:${getActiveFontStack(st)}`,
      `--aw-mb-font-size:${fs}px`,
      `--aw-mb-line-h:${lh}px`,
      `--aw-mb-page-bg:${t.pageBg}`,
      `--aw-mb-ink:${t.ink}`,
      `--aw-mb-muted:${t.muted}`,
      `--aw-mb-accent:${t.accent}`,
      `--aw-mb-border:${t.border}`,
      `--aw-mb-line-bg:${makePageRulingBg(st.rulingId || 'dashed', t.lineStroke, lh)}`
    ]; if (st.customBgSrc) {
      const safeBg = String(st.customBgSrc).replace(/["'\\]/g, ''); const alpha = st.customBgMode === 'clear' ? 0.56 : (st.customBgMode === 'tile' ? 0.62 : 0.80); const veil = hexToRgba(t.pageBg, alpha); vars.push(`background-image:linear-gradient(to bottom,${veil},${veil}),url("${safeBg}")`); if (st.customBgMode === 'tile') {
        vars.push('background-repeat:repeat', 'background-size:220px auto', 'background-position:top left');
      } else {
        vars.push('background-repeat:no-repeat', 'background-size:cover', 'background-position:center center');
      }
    }
    return { st, texCls: `aw-mb-tex--${t.id}`, styleAttr: vars.join(';') };
  }
  function syncChatBarShareBadge(btn) {
    if (!btn) return; const active = mb.loadMemoShare(); const armed = Boolean(active && active.active && active.name); const purple = !armed && Boolean(MB.hasPurpleGlow); const st = armed ? 'armed' : (purple ? 'purple' : 'idle'); const cls = armed
      ? 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item aw-ext-memo-item--armed'
      : (purple ? 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item aw-ext-memo-item--purple' : 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item'); if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('class', cls); btn.setAttribute('data-aw-state', st); btn.setAttribute(
        'title',
        armed
          ? `已启用下轮递送手账：「${active.name}」（${active.mode === 'image' ? '快照+文字' : '纯文字'}），点此打开或收起`
          : (purple
            ? '本轮天象已显露（可点击打开手账本拾取新纸页或写下此刻）'
            : '打开或收起阿斯塔利亚手账本（记录旅途天象与同伴记忆 · 零Token）')
      );
    }
    const tagHtml = armed
      ? '<span class="aw-ext-memo-tag">待递送</span>'
      : (purple ? '<span class="aw-ext-memo-tag aw-ext-memo-tag--new">新纸页</span>' : ''); btn.innerHTML = `<span>手账本</span>${tagHtml}`;
  }
  function ensureChatBarBtn() {
    const doc = MB.doc; if (!doc) return; const extMenu = doc.querySelector ? doc.querySelector('#extensionsMenu') : null; let btn = MB.chatBtn && MB.chatBtn.isConnected ? MB.chatBtn : doc.getElementById('__aw_chat_memo_btn__');
    // Always remove legacy leftSendForm / rightSendForm button so mobile muscle memory stays clean
    if (btn && extMenu && btn.parentElement && btn.parentElement !== extMenu) {
      try { if (typeof btn.remove === 'function') btn.remove(); } catch (e) { /* ignore */ }
      btn = null; MB.chatBtn = null;
    }
    if (!isEnabled() || !extMenu) {
      if (btn && btn.style) btn.style.display = 'none'; return;
    }
    if (!btn) {
      btn = doc.createElement('div'); btn.id = '__aw_chat_memo_btn__'; if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('role', 'button'); btn.setAttribute('tabindex', '0'); btn.setAttribute('data-aw-ignore', '1');
      }
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); try {
          if (extMenu.style) extMenu.style.display = 'none'; const wandBtn = doc.querySelector && doc.querySelector('#extensionsMenuButton'); if (wandBtn && wandBtn.classList && wandBtn.classList.contains('active') && typeof wandBtn.click === 'function') {
            wandBtn.click();
          }
        } catch (e) { /* ignore */ }
        if (MB.open) {
          closeBook(); return;
        }
        const active = mb.loadMemoShare(); openBook(active && active.active && active.name ? active.name : '');
      }; extMenu.appendChild(btn);
    }
    syncChatBarShareBadge(btn); if (btn.style) btn.style.display = 'flex'; MB.chatBtn = btn;
  }
  function getBookPages() {
    const codex = getWeatherCodex(); const memo = mb.loadMemoBook(codex); const cat = getWeatherCatalog(); const byName = (cat && cat.byName) || {}; const names = memo.order.slice(); if (MB.focusTermName && !names.includes(MB.focusTermName)) {
      names.push(MB.focusTermName);
    }
    const pages = names.map(name => {
      const rec = memo.entries[name] || { name, firstAt: '', region: '', note: '', pinned: false, groupId: '' }; const catEntry = byName[name] || null; const originTitle = (memo.groups && rec.groupId && memo.groups[rec.groupId] && memo.groups[rec.groupId].name)
        || rec.originTitle
        || ''; return {
        kind: 'entry',
        name,
        baseName: rec.baseName || '',
        tier: (catEntry && catEntry.tier) || rec.tier || '',
        iconKey: (catEntry && catEntry.iconKey) || rec.iconKey || 'celestial',
        firstAt: rec.firstAt || '',
        region: rec.region || '',
        note: rec.note || '',
        pinned: Boolean(rec.pinned),
        groupId: rec.groupId || '',
        originTitle,
        crossSave: Boolean(rec.crossSave) && !(codex.unlocked && codex.unlocked[name]),
        updatedAt: rec.updatedAt || 0
      };
    }); const filteredIdx = pages.filter(p => !MB.onlyAnnotated || Boolean(String(p.note || '').trim())); return {
      memo,
      allPages: pages,
      indexEntries: filteredIdx,
      inbox: Array.isArray(memo.inbox) ? memo.inbox : [],
      totalCollected: pages.length,
      totalAnnotated: pages.filter(p => String(p.note || '').trim().length > 0).length
    };
  }
  function flushPendingSaves() {
    if (MB.saveTimer) {
      clearTimeout(MB.saveTimer); MB.saveTimer = null;
    }
    if (!MB.bookModal) return; const areas = MB.bookModal.querySelectorAll ? MB.bookModal.querySelectorAll('textarea[data-aw-mb-name]') : []; const cat = getWeatherCatalog(); const snap = getSnapshot(); const fallbackWhen = snap && snap.time && snap.awaitingWorldTime !== true ? mb.formatSnapshotTimestamp(snap.time) : ''; const fallbackReg = (snap && snap.currentRegion && snap.currentRegion.shortName) || ''; areas.forEach(ta => {
      const nm = ta.getAttribute('data-aw-mb-name'); if (!nm || ta._awDirty !== true) return; ta._awDirty = false; const catEntry = cat && cat.byName && cat.byName[nm]; mb.saveMemoNote(nm, ta.value || '', {
        tier: (catEntry && catEntry.tier) || '',
        iconKey: (catEntry && catEntry.iconKey) || 'celestial',
        firstAt: fallbackWhen,
        region: fallbackReg
      });
    }); const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : ''; if (saveLbl) mb.saveMemoVaultSnapshot(saveLbl, mb.loadMemoBook());
  }
  function buildSceneDraft(phenomName, kind) {
    const snap = getSnapshot(); const when = snap && snap.time && snap.awaitingWorldTime !== true ? mb.formatSnapshotTimestamp(snap.time) : ''; const where = (snap && snap.currentRegion && snap.currentRegion.shortName) || '阿斯塔利亚'; const captured = mb.captureContext(phenomName); const chars = captured.characters || { summaryText: '' }; const snippet = captured.snippet || ''; if (kind === 'chars') {
      return chars.summaryText
        ? `在场：${chars.summaryText}`
        : `在场：（暂未从角色管理器识别到同行人物，可手动补记）`;
    }
    if (kind === 'snippet') {
      return snippet ? `「${snippet.replace(/^[「“]+|[」”]+$/g, '')}」` : '';
    }
    if (kind === 'stamp') {
      return `—— 记于 ${[when, where].filter(Boolean).join(' · ') || where}`;
    }
    const lines = []; lines.push(`日期：${[when, where].filter(Boolean).join(' · ') || where}`); if (chars.summaryText) lines.push(`在场：${chars.summaryText}`); else lines.push('在场：'); if (snippet) lines.push(snippet); else lines.push(''); lines.push(`—— 记于 ${where}`); return lines.join('\n');
  }
  const {
    renderStickersForTarget,
    renderStyleStepper,
    renderFloatingPanelHtml,
    renderArchiveSpreadHtml,
    renderIndexItemRow,
    renderPageHtml,
    wireStickerInteractions
  } = createMemoBookViewHelpers({
    MB, mb, host, opts, getIconMode, getGlobalStyleObj, buildPageInlineStyle, estimateShareTextStats,
    bindTrackedPointerDrag: (...a) => bindTrackedPointerDrag(...a),
    buildStickerObject: (...a) => buildStickerObject(...a),
    setPanelDragGhost: (...a) => setPanelDragGhost(...a),
    renderBook: (...a) => renderBook(...a)
  });
  function wrapCanvasLines(ctx, text, maxWidth) {
    const out = []; const paras = String(text || '').replace(/\r\n/g, '\n').split('\n'); for (const para of paras) {
      if (!para) { out.push(''); continue; }
      let line = ''; for (const ch of Array.from(para)) {
        const next = line + ch; if (line && ctx.measureText(next).width > maxWidth) {
          out.push(line); line = ch;
        } else {
          line = next;
        }
      }
      if (line) out.push(line);
    }
    return out;
  }
  function trackTimer(fn, delay) {
    let timer = null;
    timer = setTimeout(() => { MB._timers.delete(timer); fn(); }, delay);
    MB._timers.add(timer);
    return timer;
  }
  function clearTrackedTimers() {
    for (const timer of MB._timers) clearTimeout(timer);
    MB._timers.clear();
  }
  function clearPointerDrags() {
    for (const dispose of MB._pointerDisposers) { try { dispose(); } catch (e) { /* ignore */ } }
    MB._pointerDisposers.clear();
  }
  function bindTrackedPointerDrag(handle, target, cfg) {
    const dispose = bindPointerDragSession(handle, target, cfg);
    let tracked = null;
    tracked = () => { dispose(); MB._pointerDisposers.delete(tracked); };
    MB._pointerDisposers.add(tracked);
    return tracked;
  }
  function bindHudUnlockListener() {
    const eventRoot = (MB.doc && MB.doc.defaultView) || host;
    if (eventRoot === MB._eventRoot) return;
    if (MB._eventRoot && typeof MB._eventRoot.removeEventListener === 'function' && MB._hudUnlockListener) {
      MB._eventRoot.removeEventListener('astaria:hud-applet-unlocked', MB._hudUnlockListener);
    }
    MB._eventRoot = eventRoot;
    MB._hudUnlockListener = eventRoot && typeof eventRoot.addEventListener === 'function'
      ? ev => notifyHudAppletUnlocked(ev && ev.detail) : null;
    if (MB._hudUnlockListener) eventRoot.addEventListener('astaria:hud-applet-unlocked', MB._hudUnlockListener);
  }
  const {
    loadCanvasStickerImage,
    renderMemoPageSnapshotBlob,
    attachImageBlobToSillyTavern
  } = createMemoBookSnapshotHelpers({ MB, opts, host, hexToRgba, wrapCanvasLines, trackTimer });
  function resolveTargetKey(leftPage, rightPage, dropTargetKey) {
    if (dropTargetKey) return dropTargetKey; if (MB.stickerTargetPref === 'desk') return 'desk'; if (MB.stickerTargetPref === 'left') {
      return leftPage ? (leftPage.kind === 'index' ? '__index__' : leftPage.name) : 'desk';
    }
    if (MB.stickerTargetPref === 'right') {
      return rightPage ? rightPage.name : '__blank_right__';
    }
    if (rightPage && rightPage.name) return rightPage.name; if (leftPage && leftPage.name) return leftPage.name; return '__index__';
  }
  function buildStickerObject(rawInput, optsStk) {
    const o = optsStk || {}; const targetKey = o.target || '__index__'; const xPct = isFinite(Number(o.xPct)) ? Number(o.xPct) : 76; const yPct = isFinite(Number(o.yPct)) ? Number(o.yPct) : 22; const rot = isFinite(Number(o.rot)) ? Number(o.rot) : 0; const id = `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`; if (o.favId || o.src || /^(?:data:image\/|https?:\/\/)/i.test(String(rawInput || '').trim())) {
      const srcVal = String(o.src || (o.favId ? '' : rawInput) || '').trim(); return {
        id,
        kind: 'image',
        emoji: '',
        src: srcVal,
        favId: String(o.favId || ''),
        label: String(o.label || '表情包'),
        color: '',
        target: targetKey,
        xPct,
        yPct,
        size: isFinite(Number(o.size)) ? Number(o.size) : 88,
        rot
      };
    }
    const cleanTxt = String(rawInput || '').trim(); const mappedIconKey = o.iconKey || MB_STICKER_LABEL_TO_ICON[o.label] || ((UI_ICON_PATHS[cleanTxt] || SVG_PATHS[cleanTxt]) ? cleanTxt : ''); const isText = !mappedIconKey && (Array.from(cleanTxt).length > 3 || /[a-zA-Z0-9\u4e00-\u9fa5]/.test(cleanTxt)); return {
      id,
      kind: isText ? 'text' : 'emoji',
      emoji: cleanTxt || '✦',
      iconKey: mappedIconKey || '',
      src: '',
      label: String(o.label || ''),
      color: (isText || mappedIconKey) ? (o.color || MB.customTextColor || '#2d2013') : '',
      target: targetKey,
      xPct,
      yPct,
      size: isFinite(Number(o.size)) ? Number(o.size) : (isText ? 18 : 28),
      rot
    };
  }
  function setPanelDragGhost(modal, active) {
    const doc = MB.doc; const win = (doc && doc.defaultView) || host; const fp = modal && modal.querySelector ? modal.querySelector('[data-aw-mb-panel]') : null; if (MB._clearGhostCleanup) {
      try { MB._clearGhostCleanup(); } catch (e) { /* ignore */ }
      MB._clearGhostCleanup = null;
    }
    if (!fp || !fp.classList) return; if (!active) {
      fp.classList.remove('aw-mb-float-panel--ghost'); return;
    }
    fp.classList.add('aw-mb-float-panel--ghost'); const clearNow = () => setPanelDragGhost(modal, false); const evs = ['dragend', 'drop', 'mouseup', 'touchend', 'touchcancel', 'pointerup', 'pointercancel']; if (doc && typeof doc.addEventListener === 'function') {
      evs.forEach(t => doc.addEventListener(t, clearNow, true));
    }
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('blur', clearNow);
    }
    MB._clearGhostCleanup = () => {
      if (doc && typeof doc.removeEventListener === 'function') {
        evs.forEach(t => doc.removeEventListener(t, clearNow, true));
      }
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('blur', clearNow);
      }
    };
  }
  function pickPanelSafeSpawnCoords(modal, targetKey, stickersList) {
    const sameList = (stickersList || []).filter(s => s && s.target === targetKey); const n = sameList.length; let minSafeY = MB.panelOpen ? 62 : 24; if (MB.panelOpen && modal && modal.querySelector) {
      try {
        const panelEl = modal.querySelector('[data-aw-mb-panel]'); const dropEl = modal.querySelector(`[data-aw-mb-drop="${targetKey}"]`); const pRect = panelEl && typeof panelEl.getBoundingClientRect === 'function' ? panelEl.getBoundingClientRect() : null; const hRect = dropEl && typeof dropEl.getBoundingClientRect === 'function' ? dropEl.getBoundingClientRect() : null; if (pRect && hRect && hRect.height > 40 && pRect.bottom > hRect.top) {
          const pct = Math.ceil(((pRect.bottom - hRect.top) / hRect.height) * 100) + 8; minSafeY = Math.max(58, Math.min(84, pct));
        }
      } catch (e) { /* ignore */ }
    }
    return {
      xPct: Math.max(16, Math.min(84, 74 - (n % 4) * 16)),
      yPct: Math.min(86, minSafeY + Math.floor(n / 4) * 13)
    };
  }
  function renderBook() {
    const doc = MB.doc; if (!doc) return; if (!isEnabled() || !MB.open) {
      setPanelDragGhost(MB.bookModal, false); if (MB.bookModal) MB.bookModal.style.display = 'none'; return;
    }
    loadBookPrefs(doc); ensureMemoBookStyles(doc); let modal = MB.bookModal && MB.bookModal.isConnected ? MB.bookModal : doc.getElementById('__aw_memo_book__'); if (modal) setPanelDragGhost(modal, false); if (!modal) {
      modal = mountOverlayPortal(doc, host, {
        id: '__aw_memo_book__',
        zLayer: 'MEMO_BOOK',
        attrs: { 'data-aw-ignore': '1' },
        onCreate: created => {
          created.onclick = ev => {
            if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return; const t = ev && ev.target; const isOutside = !t || t === created || (t.getAttribute && t.getAttribute('data-aw-mb-desk') === '1'); if (isOutside) closeBook();
          };
        }
      });
    }
    MB.bookModal = modal; syncThemeTo(modal, doc); if (modal.style && typeof modal.style.setProperty === 'function') {
      const sz = getBookSize(); if (sz.widthPct > 0) modal.style.setProperty('--aw-mb-desk-w', `${Math.max(55, Math.min(98, Number(sz.widthPct)))}vw`); else if (typeof modal.style.removeProperty === 'function') modal.style.removeProperty('--aw-mb-desk-w'); if (sz.heightPct > 0) modal.style.setProperty('--aw-mb-desk-h', `${Math.max(40, Math.min(94, Number(sz.heightPct)))}vh`); else if (typeof modal.style.removeProperty === 'function') modal.style.removeProperty('--aw-mb-desk-h');
    }
    const data = getBookPages(); const flatPages = [
      { kind: 'index', memo: data.memo, indexEntries: data.indexEntries, totalCollected: data.totalCollected, totalAnnotated: data.totalAnnotated },
      ...data.allPages
    ]; const maxSpread = Math.max(0, Math.ceil(flatPages.length / 2) - 1); if (MB.spreadIdx > maxSpread) MB.spreadIdx = maxSpread; if (MB.spreadIdx < 0) MB.spreadIdx = 0; const leftIdx = MB.spreadIdx * 2; const rightIdx = leftIdx + 1; const leftPage = flatPages[leftIdx] || null; const rightPage = flatPages[rightIdx] || null; const scopeCtx = getStyleScopeContext(leftPage, rightPage, doc); applyBookTypographyAndPaper(modal, doc, scopeCtx.style, [
      getGlobalStyleObj(),
      resolvePageStyle(scopeCtx.leftKey),
      resolvePageStyle(scopeCtx.rightKey)
    ]); const snap = getSnapshot(); const curReg = snap && snap.awaitingWorldTime !== true && snap.currentRegion; const curPhenom = (curReg && curReg.special && curReg.special.name)
      || (snap && snap.localSurprise && snap.localSurprise.name)
      || (curReg && curReg.base && curReg.base.label)
      || ''; const texClass = `aw-mb-tex--${MB.textureId}`; const stickers = (data.memo && data.memo.stickers) || []; const favList = mb.loadFavoriteMemes(); const favMap = {}; favList.forEach(f => { favMap[f.id] = f.src; }); const activeShare = mb.loadMemoShare(); const previousPanel = modal.querySelector('[data-aw-mb-panel]'); const keepStyleUi = previousPanel && previousPanel.style.display !== 'none' && modal.style.display !== 'none'; const previousStyleRow = keepStyleUi && modal.querySelector('[data-aw-mb-style-row]'); const previousImport = keepStyleUi && modal.querySelector('[data-aw-mb-style-import]'); const importOpen = Boolean(previousImport && previousImport.hidden === false); const styleScrollLeft = previousStyleRow ? previousStyleRow.scrollLeft : 0; const focusedStepper = previousStyleRow && doc.activeElement && previousStyleRow.contains(doc.activeElement)
      ? doc.activeElement.getAttribute('data-aw-mb-style-step') : '';
    modal.innerHTML = `<div class="aw-mb-desk ${texClass}" data-aw-mb-desk="1" data-aw-mb-drop="desk">
      ${renderStickersForTarget(stickers, 'desk', favMap)}
      <div class="aw-mb-corner-tabs">
        <button type="button" class="aw-mb-corner-btn ${MB.panelOpen ? 'aw-mb-corner-btn--on' : ''}" data-aw-mb-act="toggle-panel" title="展开/收起手札工具盒（字体/纸纹/贴纸贴图/跨存档同步）">${renderUiIcon('settings', 13)} 工具</button>
        <button type="button" class="aw-mb-corner-btn" data-aw-mb-act="close" title="合上手札">✕</button>
      </div>
      ${renderFloatingPanelHtml(curPhenom, MB.spreadIdx, maxSpread, favList, scopeCtx, importOpen)}
      <div class="aw-mb-jacket" data-aw-mb-jacket="1">
        <div class="aw-mb-ribbon" data-aw-mb-dragbook="1" title="按住红色书签或书皮边缘可拖动移动手札位置（双击复位）"></div>
        <div class="aw-mb-spread">
          <div class="aw-mb-spine"></div>
          ${MB.archiveMode
            ? renderArchiveSpreadHtml(data.memo)
            : renderPageHtml(leftPage, 'left', leftIdx + 1, { spreadIdx: MB.spreadIdx, maxSpread, hasRightPage: Boolean(rightPage), isMobileActive: MB.mobilePageOffset === 0, stickers, favMap, activeShare }) +
              renderPageHtml(rightPage, 'right', rightIdx + 1, { spreadIdx: MB.spreadIdx, maxSpread, hasRightPage: Boolean(rightPage), isMobileActive: MB.mobilePageOffset === 1, stickers, favMap, activeShare })}
        </div>
      </div>
    </div>`; modal.style.display = 'flex'; const styleRow = modal.querySelector('[data-aw-mb-style-row]'); if (styleRow) {
      if (focusedStepper) {
        const step = styleRow.querySelector(`[data-aw-mb-style-step="${focusedStepper}"]`); if (step && typeof step.focus === 'function') step.focus({ preventScroll: true });
      }
      styleRow.scrollLeft = styleScrollLeft;
    }
    const deskEl = modal.querySelector('[data-aw-mb-desk]'); if (deskEl) {
      applySavedDeskOffset(deskEl, doc); wireBookDeskDrag(
        deskEl,
        modal.querySelector('[data-aw-mb-dragbook="1"]'),
        modal.querySelector('[data-aw-mb-jacket="1"]'),
        doc
      ); deskEl.onclick = ev => {
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return; if (ev && ev.target === deskEl) {
          closeBook(); return;
        }
        if (ev && ev.stopPropagation) ev.stopPropagation(); const hitPanel = ev.target && ev.target.closest && (ev.target.closest('[data-aw-mb-panel]') || ev.target.closest('[data-aw-mb-act="toggle-panel"]')); const hitStk = ev.target && ev.target.closest && ev.target.closest('[data-aw-mb-stkid]'); const hitInteractive = ev.target && ev.target.closest && ev.target.closest('textarea, input, button, label'); if (MB.panelOpen && !hitPanel && !hitStk) {
          MB.panelOpen = false; if (hitInteractive) {
            const fp = modal.querySelector('[data-aw-mb-panel]'); if (fp && fp.style) fp.style.display = 'none'; const tb = modal.querySelector('[data-aw-mb-act="toggle-panel"]'); if (tb && tb.classList) tb.classList.remove('aw-mb-corner-btn--on');
          } else {
            MB.selectedStickerId = ''; renderBook(); return;
          }
        }
        if (MB.selectedStickerId && !hitStk && !hitPanel && !hitInteractive) {
          MB.selectedStickerId = ''; renderBook();
        }
      };
    }
    // Helper to insert sticker directly onto active target
    const placeStickerObj = st => {
      if (!st) return; const savedMb = mb.upsertMemoSticker(st); const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : ''; if (saveLbl) mb.saveMemoVaultSnapshot(saveLbl, savedMb); MB.selectedStickerId = st.id; renderBook();
    }; const placeFromInput = (rawVal, labelHint) => {
      const val = String(rawVal || '').trim(); if (!val) return; const targetKey = resolveTargetKey(leftPage, rightPage); const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers); const st = buildStickerObject(val, {
        label: labelHint,
        target: targetKey,
        color: MB.customTextColor,
        xPct: pos.xPct,
        yPct: pos.yPct,
        rot: 0
      }); placeStickerObj(st);
    };
    // Global clipboard image paste support inside book (Ctrl+V pasted meme/image!)
    deskEl.onpaste = ev => {
      const cd = ev && ev.clipboardData; if (!cd || !cd.items) return; for (let i = 0; i < cd.items.length; i++) {
        const it = cd.items[i]; if (it && it.type && it.type.indexOf('image/') === 0 && typeof it.getAsFile === 'function') {
          const file = it.getAsFile(); if (file) {
            if (ev.preventDefault) ev.preventDefault(); compressImageFileToDataUrl(doc, file, dataUrl => {
              if (!dataUrl) return; const targetKey = resolveTargetKey(leftPage, rightPage); const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers); placeStickerObj(buildStickerObject('', { src: dataUrl, label: '粘贴表情包', target: targetKey, xPct: pos.xPct, yPct: pos.yPct }));
            }); return;
          }
        }
      }
    }; const closeBtn = modal.querySelector('[data-aw-mb-act="close"]'); if (closeBtn) closeBtn.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeBook(); }; const togglePanelBtn = modal.querySelector('[data-aw-mb-act="toggle-panel"]'); if (togglePanelBtn) {
      togglePanelBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.panelOpen = !MB.panelOpen; renderBook();
      };
    }
    const tuckBtn = modal.querySelector('[data-aw-mb-act="tuck-panel"]'); if (tuckBtn) {
      tuckBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.panelOpen = false; renderBook();
      };
    }
    const tabStyleBtn = modal.querySelector('[data-aw-mb-act="tab-style"]'); if (tabStyleBtn) {
      tabStyleBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.archiveMode = false; MB.drawerTab = 'style'; MB.panelOpen = true; renderBook();
      };
    }
    const tabStickersBtn = modal.querySelector('[data-aw-mb-act="tab-stickers"]'); if (tabStickersBtn) {
      tabStickersBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.archiveMode = false; MB.drawerTab = 'stickers'; MB.panelOpen = true; renderBook();
      };
    }
    const toggleStyleImport = modal.querySelector('[data-aw-mb-act="toggle-style-import"]'); const styleImport = modal.querySelector('[data-aw-mb-style-import]'); if (toggleStyleImport && styleImport) {
      const setImportOpen = open => {
        styleImport.hidden = !open; toggleStyleImport.setAttribute('aria-expanded', String(open)); toggleStyleImport.textContent = open ? '导入 ▴' : '导入 ▾';
      }; setImportOpen(importOpen); toggleStyleImport.onclick = () => setImportOpen(styleImport.hidden);
    }
    const updateScopedStyle = patch => {
      if (scopeCtx.targetKey === '__global__') {
        Object.assign(MB, patch);
      } else {
        if (!MB.pageStyles || typeof MB.pageStyles !== 'object') MB.pageStyles = {}; const curOv = Object.assign({}, MB.pageStyles[scopeCtx.targetKey] || {}, patch); MB.pageStyles[scopeCtx.targetKey] = curOv;
      }
      saveBookPrefs(doc); renderBook();
    }; modal.querySelectorAll('[data-aw-mb-style-step]').forEach(button => {
      button.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const [key, offset] = button.getAttribute('data-aw-mb-style-step').split(':'); const direction = Number(offset); const wrap = (index, length) => (index + direction + length) % length; const cycle = (values, current) => values[wrap(values.indexOf(current), values.length)]; const st = scopeCtx.style; switch (key) {
          case 'scope': {
            const next = cycle(['left', 'right', 'global'], scopeCtx.activeSide); MB.styleScope = next; const win = doc.defaultView || host; if (win && win.innerWidth <= 640 && next !== 'global') MB.mobilePageOffset = next === 'left' ? 0 : 1; renderBook(); break;
          }
          case 'font': {
            const fonts = Object.keys(MB_FONTS); const fontId = st.customFontName ? fonts[direction < 0 ? fonts.length - 1 : 0] : cycle(fonts, st.fontId); updateScopedStyle({ fontId, customFontName: '', customFontSrc: '' }); break;
          }
          case 'size':
            updateScopedStyle({ fontSize: 11 + wrap(st.fontSize - 11, 16) }); break; case 'ruling':
            updateScopedStyle({ rulingId: cycle(Object.keys(MB_RULINGS), st.rulingId) }); break; case 'texture':
            updateScopedStyle({ textureId: cycle(Object.keys(MB_TEXTURES), st.textureId) }); break;
        }
      };
    }); const applyAllBtn = modal.querySelector('[data-aw-mb-act="style-apply-all"]'); if (applyAllBtn) {
      applyAllBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const stNow = resolvePageStyle(scopeCtx.targetKey); MB.fontId = stNow.fontId; MB.textureId = stNow.textureId; MB.rulingId = stNow.rulingId; MB.fontSize = stNow.fontSize; MB.customFontName = stNow.customFontName || ''; MB.customFontSrc = stNow.customFontSrc || ''; MB.customBgSrc = stNow.customBgSrc || ''; MB.customBgMode = stNow.customBgMode || 'veil'; MB.pageStyles = {}; MB.styleScope = 'global'; saveBookPrefs(doc); renderBook();
      };
    }
    const resetPageBtn = modal.querySelector('[data-aw-mb-act="style-reset-page"]'); if (resetPageBtn) {
      resetPageBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); if (MB.pageStyles && scopeCtx.targetKey && MB.pageStyles[scopeCtx.targetKey]) {
          delete MB.pageStyles[scopeCtx.targetKey]; saveBookPrefs(doc);
        }
        renderBook();
      };
    }
    const applyCfontBtn = modal.querySelector('[data-aw-mb-act="apply-cfont"]'); const cfontInp = modal.querySelector('[data-aw-mb-cfont-inp]'); if (applyCfontBtn && cfontInp) {
      applyCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const raw = String(cfontInp.value || '').trim(); if (!raw) return; if (/^https?:\/\//i.test(raw)) {
          const famMatch = raw.match(/[?&]family=([^:&]+)/i); const curName = (scopeCtx.style && scopeCtx.style.customFontName) || ''; updateScopedStyle({
            customFontSrc: raw,
            customFontName: curName || (famMatch ? decodeURIComponent(famMatch[1]).replace(/\+/g, ' ') : 'AstariaCustomFont')
          });
        } else {
          updateScopedStyle({ customFontName: raw.slice(0, 80), customFontSrc: '' });
        }
      };
    }
    const pickCfontBtn = modal.querySelector('[data-aw-mb-act="pick-cfont-file"]'); if (pickCfontBtn) {
      pickCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const inp = doc.createElement('input'); inp.type = 'file'; inp.accept = '.ttf,.otf,.woff,.woff2,font/*'; inp.style.display = 'none'; inp.onchange = () => {
          const file = inp.files && inp.files[0]; if (!file || typeof FileReader === 'undefined') return; const fr = new FileReader(); fr.onload = () => {
            const dataUrl = String(fr.result || ''); if (!dataUrl) return; const fam = (file.name ? file.name.replace(/\.[^.]+$/, '') : 'ImportedFont').slice(0, 40) || 'ImportedFont'; updateScopedStyle({ customFontName: fam, customFontSrc: dataUrl });
          }; fr.readAsDataURL(file);
        }; (doc.body || doc.documentElement).appendChild(inp); if (typeof inp.click === 'function') inp.click(); trackTimer(() => { try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ } }, 1200);
      };
    }
    const clearCfontBtn = modal.querySelector('[data-aw-mb-act="clear-cfont"]'); if (clearCfontBtn) {
      clearCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); updateScopedStyle({ customFontName: '', customFontSrc: '' });
      };
    }
    const applyCbgBtn = modal.querySelector('[data-aw-mb-act="apply-cbg"]'); const cbgInp = modal.querySelector('[data-aw-mb-cbg-inp]'); if (applyCbgBtn && cbgInp) {
      applyCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const raw = String(cbgInp.value || '').trim(); if (/^(?:data:image\/|https?:\/\/|\/)/i.test(raw)) {
          updateScopedStyle({ customBgSrc: raw.slice(0, 600000) });
        }
      };
    }
    const openImageAlbumPicker = (onFile) => {
      const inp = doc.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
      // Keep offscreen (not display:none) & stay alive long enough for mobile photo gallery selection
      inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;'; let cleaned = false; const cleanup = () => {
        if (cleaned) return; cleaned = true; try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ }
      }; inp.onchange = () => {
        const file = inp.files && inp.files[0]; cleanup(); if (file && typeof onFile === 'function') onFile(file);
      }; inp.oncancel = cleanup; (doc.body || doc.documentElement).appendChild(inp); if (typeof inp.click === 'function') inp.click(); trackTimer(cleanup, 120000);
    }; const pickCbgBtn = modal.querySelector('[data-aw-mb-act="pick-cbg-file"]'); if (pickCbgBtn) {
      pickCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); openImageAlbumPicker(file => {
          compressImageFileToDataUrl(doc, file, dataUrl => {
            if (!dataUrl) return; updateScopedStyle({ customBgSrc: dataUrl });
          }, 960);
        });
      };
    }
    modal.querySelectorAll('[data-aw-mb-bgmode]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const mode = b.getAttribute('data-aw-mb-bgmode'); if (mode === 'veil' || mode === 'clear' || mode === 'tile') {
          updateScopedStyle({ customBgMode: mode });
        }
      };
    }); const clearCbgBtn = modal.querySelector('[data-aw-mb-act="clear-cbg"]'); if (clearCbgBtn) {
      clearCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); updateScopedStyle({ customBgSrc: '' });
      };
    }
    modal.querySelectorAll('[data-aw-mb-stkcat]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.stickerCat = b.getAttribute('data-aw-mb-stkcat') || 'wiki'; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-stktgt]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.stickerTargetPref = b.getAttribute('data-aw-mb-stktgt') || 'auto'; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-txtcol]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.customTextColor = b.getAttribute('data-aw-mb-txtcol') || '#2d2013'; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-addstk]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return; const spec = String(b.getAttribute('data-aw-mb-addstk') || ''); const sep = spec.indexOf(':'); const emoji = sep >= 0 ? spec.slice(0, sep) : spec; const label = sep >= 0 ? spec.slice(sep + 1) : ''; placeFromInput(emoji, label);
      };
    }); const addCustomBtn = modal.querySelector('[data-aw-mb-act="add-custom-emoji"]'); const customEmojiInp = modal.querySelector('[data-aw-mb-customemoji]'); if (addCustomBtn && customEmojiInp) {
      addCustomBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); if (customEmojiInp.value && customEmojiInp.value.trim()) {
          placeFromInput(customEmojiInp.value.trim(), '自选');
        }
      };
    }
    const wireUploadStickerBtn = (btnSel, saveToFav) => {
      const btn = modal.querySelector(btnSel); if (!btn) return; btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); openImageAlbumPicker(file => {
          compressImageFileToDataUrl(doc, file, dataUrl => {
            if (!dataUrl) return; const lbl = file.name ? file.name.replace(/\.[^.]+$/, '').slice(0, 18) : (saveToFav ? '常用表情' : '临时贴图'); const targetKey = resolveTargetKey(leftPage, rightPage); const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers); if (saveToFav) {
              const savedFav = mb.addFavoriteMeme(dataUrl, lbl); MB.stickerCat = 'fav'; if (savedFav) {
                placeStickerObj(buildStickerObject('', { favId: savedFav.id, label: savedFav.label, target: targetKey, xPct: pos.xPct, yPct: pos.yPct })); return;
              }
            }
            placeStickerObj(buildStickerObject('', { src: dataUrl, label: lbl, target: targetKey, xPct: pos.xPct, yPct: pos.yPct }));
          });
        });
      };
    }; wireUploadStickerBtn('[data-aw-mb-act="pick-temp-img"]', false); wireUploadStickerBtn('[data-aw-mb-act="pick-stk-img"]', true); modal.querySelectorAll('[data-aw-mb-delfav]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const fid = b.getAttribute('data-aw-mb-delfav'); if (fid) {
          mb.removeFavoriteMeme(fid); renderBook();
        }
      };
    }); modal.querySelectorAll('[data-aw-mb-usefav]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return; if (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-aw-mb-delfav')) return; const fid = b.getAttribute('data-aw-mb-usefav'); const fv = mb.loadFavoriteMemes().find(x => x.id === fid); if (!fv) return; const targetKey = resolveTargetKey(leftPage, rightPage); const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers); placeStickerObj(buildStickerObject('', {
          favId: fv.id,
          label: fv.label,
          target: targetKey,
          xPct: pos.xPct,
          yPct: pos.yPct
        }));
      };
    }); wireStickerInteractions(modal, doc); const archBtn = modal.querySelector('[data-aw-mb-act="toggle-archive"]'); if (archBtn) {
      archBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); flushPendingSaves(); MB.archiveMode = !MB.archiveMode; MB.archiveMsg = ''; if (MB.archiveMode) MB.panelOpen = false; renderBook();
      };
    }
    modal.querySelectorAll('[data-aw-mb-act="go-index"]').forEach(goIdxBtn => {
      goIdxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); flushPendingSaves(); MB.archiveMode = false; MB.panelOpen = false; MB.spreadIdx = 0; MB.mobilePageOffset = 0; renderBook();
      };
    }); const addCurBtn = modal.querySelector('[data-aw-mb-act="add-cur"]'); if (addCurBtn && curPhenom) {
      addCurBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); flushPendingSaves(); MB.archiveMode = false; MB.panelOpen = false; openBook(curPhenom);
      };
    }
    if (MB.archiveMode) {
      const expArea = modal.querySelector('[data-aw-mb-exp]'); const fnameInp = modal.querySelector('[data-aw-mb-fname]'); const impArea = modal.querySelector('[data-aw-mb-imp]'); const impGrpInp = modal.querySelector('[data-aw-mb-impgrp]'); if (impGrpInp) {
        impGrpInp.oninput = () => { MB.importGroupDraft = impGrpInp.value || ''; };
      }
      modal.querySelectorAll('[data-aw-mb-impsync]').forEach(rd => {
        rd.onchange = () => {
          MB.importSyncChoice = rd.getAttribute('data-aw-mb-impsync') === 'true';
        };
      }); const expImgCb = modal.querySelector('[data-aw-mb-expimg]'); if (expImgCb) {
        expImgCb.onchange = () => {
          MB.exportIncludeImages = Boolean(expImgCb.checked); renderBook();
        };
      }
      modal.querySelectorAll('[data-aw-mb-vault]').forEach(vb => {
        vb.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation(); const idx = Number(vb.getAttribute('data-aw-mb-vault')); const vaults = mb.listMemoVaultSnapshots(); const picked = vaults[idx]; if (!picked || !picked.data) return; const codex = getWeatherCodex(); const syncChoice = MB.importSyncChoice === null ? Boolean(data.memo && data.memo.syncCodex) : Boolean(MB.importSyncChoice); const grpVal = impGrpInp && impGrpInp.value ? impGrpInp.value.trim() : MB.importGroupDraft.trim(); const res = mb.importMemoDiaryText(picked.data, codex, {
            groupName: grpVal || undefined,
            syncCodex: syncChoice
          }); MB.archiveMsg = `已从防炸档保险箱捞回「${picked.saveLabel}」的 ${res.imported} 项记忆与 ${res.importedStickers} 枚贴纸至分区「${res.groupName}」！`; if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged(); renderBook();
        };
      }); const dlBtn = modal.querySelector('[data-aw-mb-act="dl-txt"]'); if (dlBtn && expArea) {
        dlBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation(); const fn = sanitizeFilename(fnameInp && fnameInp.value ? fnameInp.value : '阿斯塔利亚天象日记.txt'); const ok = triggerDownloadFile(MB.doc, (MB.doc && MB.doc.defaultView) || host, fn, expArea.value || '', 'text/plain;charset=utf-8'); MB.archiveMsg = ok ? `已触发下载：${fn}` : '当前环境不支持自动下载，请点「复制全文」手动保存～'; renderBook();
        };
      }
      const cpBtn = modal.querySelector('[data-aw-mb-act="copy-txt"]'); if (cpBtn && expArea) {
        cpBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation(); const txt = expArea.value || ''; const Win = doc.defaultView || host; if (Win && Win.navigator && Win.navigator.clipboard && typeof Win.navigator.clipboard.writeText === 'function') {
            Win.navigator.clipboard.writeText(txt).then(() => {
              MB.archiveMsg = '已复制全部《天象日记》文本到剪贴板 ✓'; renderBook();
            }).catch(() => {
              MB.archiveMsg = '请全选上方文本框手动 Ctrl+C 复制'; renderBook();
            });
          } else {
            if (typeof expArea.select === 'function') expArea.select(); MB.archiveMsg = '已选中全文，请直接 Ctrl+C 复制保存'; renderBook();
          }
        };
      }
      const runImp = rawText => {
        const codex = getWeatherCodex(); const syncChoice = MB.importSyncChoice === null ? Boolean(data.memo && data.memo.syncCodex) : Boolean(MB.importSyncChoice); const grpVal = impGrpInp && impGrpInp.value ? impGrpInp.value.trim() : MB.importGroupDraft.trim(); const res = mb.importMemoDiaryText(rawText, codex, {
          groupName: grpVal || undefined,
          syncCodex: syncChoice
        }); const totalImp = (res.imported || 0) + (res.importedStickers || 0); MB.archiveMsg = totalImp > 0
          ? `✦ 已将 ${res.imported} 项记忆${res.importedStickers ? `与 ${res.importedStickers} 枚贴纸` : ''}归入分区「${res.groupName}」（图鉴：${syncChoice ? '已点亮收录' : '保持未收录'}）！`
          : '未检测到可识别的日记条目（可粘贴导出全文或带「━━ 天象名 ━━」的段落）'; if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged(); renderBook();
      }; const impBtn = modal.querySelector('[data-aw-mb-act="run-import"]'); if (impBtn && impArea) {
        impBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation(); runImp(impArea.value || '');
        };
      }
      const pickFileBtn = modal.querySelector('[data-aw-mb-act="pick-file"]'); if (pickFileBtn) {
        pickFileBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation(); const inp = doc.createElement('input'); inp.type = 'file'; inp.accept = '.txt,.md,.json'; inp.style.display = 'none'; inp.onchange = () => {
            const file = inp.files && inp.files[0]; if (!file || typeof FileReader === 'undefined') return; const fr = new FileReader(); fr.onload = () => {
              if (impArea) impArea.value = String(fr.result || ''); runImp(String(fr.result || ''));
            }; fr.readAsText(file, 'utf-8');
          }; (doc.body || doc.documentElement).appendChild(inp); if (typeof inp.click === 'function') inp.click(); trackTimer(() => { try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ } }, 1000);
        };
      }
      return;
    }
    const codexSyncBtn = modal.querySelector('[data-aw-mb-act="toggle-codex-sync"]'); if (codexSyncBtn) {
      codexSyncBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const curSync = Boolean(data.memo && data.memo.syncCodex); mb.applyMemoCodexSync(!curSync); if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged(); renderBook();
      };
    }
    const filterBtn = modal.querySelector('[data-aw-mb-act="toggle-filter"]'); if (filterBtn) {
      filterBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.onlyAnnotated = !MB.onlyAnnotated; renderBook();
      };
    }
    const inboxBtn = modal.querySelector('[data-aw-mb-act="toggle-inbox"]'); if (inboxBtn) {
      inboxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.inboxOpen = !MB.inboxOpen; renderBook();
      };
    }
    const ackTurn = () => {
      MB.hasPurpleGlow = false; syncChatBarShareBadge(MB.chatBtn); mb.acknowledgeTurn();
    }; const clearInboxBtn = modal.querySelector('[data-aw-mb-act="clear-inbox"]'); if (clearInboxBtn) {
      clearInboxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); mb.clearInboxPapers(); ackTurn(); renderBook();
      };
    }
    modal.querySelectorAll('[data-aw-mb-claiminbox]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const id = b.getAttribute('data-aw-mb-claiminbox') || ''; const res = mb.claimInboxPaper(id); ackTurn(); if (res && res.pageName) {
          jumpToTerm(res.pageName);
        } else {
          renderBook();
        }
      };
    }); modal.querySelectorAll('[data-aw-mb-dropinbox]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const id = b.getAttribute('data-aw-mb-dropinbox') || ''; mb.dismissInboxPaper(id); ackTurn(); renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-tear]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.confirmTearTerm = b.getAttribute('data-aw-mb-tear') || ''; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-tearcancel]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.confirmTearTerm = ''; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-tearconfirm]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const nm = b.getAttribute('data-aw-mb-tearconfirm') || ''; MB.confirmTearTerm = ''; if (nm) {
          if (MB.saveTimer) {
            clearTimeout(MB.saveTimer); MB.saveTimer = null;
          }
          modal.querySelectorAll('textarea[data-aw-mb-name]').forEach(ta => {
            if (ta.getAttribute('data-aw-mb-name') === nm) ta._awDirty = false;
          }); const shareNow = mb.loadMemoShare(); if (shareNow && shareNow.active && shareNow.name === nm) {
            mb.clearMemoShare(); if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged(); syncShareToast(); syncChatBarShareBadge(MB.chatBtn);
          }
          const tk = mb.getTurnKey(); mb.tearMemoPage(nm, tk); if (MB.focusTermName === nm) MB.focusTermName = ''; ackTurn();
        }
        renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-grpedit]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.editingGroupId = b.getAttribute('data-aw-mb-grpedit') || ''; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-grpsave]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const gid = b.getAttribute('data-aw-mb-grpsave') || ''; const inp = modal.querySelector(`[data-aw-mb-grpnameinp="${gid}"]`); if (gid && inp && inp.value.trim()) {
          mb.renameMemoGroup(gid, inp.value.trim());
        }
        MB.editingGroupId = ''; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-pin]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); flushPendingSaves(); const nm = b.getAttribute('data-aw-mb-pin') || ''; if (nm) {
          mb.toggleMemoPin(nm); renderBook();
        }
      };
    }); const turnSpread = dir => {
      flushPendingSaves(); const Win = doc.defaultView || host; const isNarrow = Win && Win.innerWidth && Win.innerWidth <= 640; if (isNarrow) {
        if (dir === 'next') {
          if (MB.mobilePageOffset === 0 && rightPage) { MB.mobilePageOffset = 1; renderBook(); return; }
          if (MB.spreadIdx < maxSpread) { MB.spreadIdx += 1; MB.mobilePageOffset = 0; renderBook(); }
        } else {
          if (MB.mobilePageOffset === 1) { MB.mobilePageOffset = 0; renderBook(); return; }
          if (MB.spreadIdx > 0) { MB.spreadIdx -= 1; MB.mobilePageOffset = 1; renderBook(); }
        }
        return;
      }
      if (dir === 'next' && MB.spreadIdx < maxSpread) {
        MB.spreadIdx += 1; renderBook();
      } else if (dir === 'prev' && MB.spreadIdx > 0) {
        MB.spreadIdx -= 1; renderBook();
      }
    }; modal.querySelectorAll('[data-aw-mb-nav="prev"]').forEach(b => {
      b.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); turnSpread('prev'); };
    }); modal.querySelectorAll('[data-aw-mb-nav="next"]').forEach(b => {
      b.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); turnSpread('next'); };
    }); modal.querySelectorAll('[data-aw-mb-jump]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const nm = btn.getAttribute('data-aw-mb-jump'); if (nm) {
          flushPendingSaves(); jumpToTerm(nm);
        }
      };
    }); const cat = getWeatherCatalog(); modal.querySelectorAll('textarea[data-aw-mb-name]').forEach(ta => {
      const nm = ta.getAttribute('data-aw-mb-name'); const savedLbl = modal.querySelector(`[data-aw-mb-saved="${nm}"]`); const commitNow = () => {
        ta._awDirty = false; const memoNow = mb.loadMemoBook(); if (memoNow && memoNow.torn && memoNow.torn[nm]) return; const catEntry = cat && cat.byName && cat.byName[nm]; const fallbackWhen = snap && snap.time && snap.awaitingWorldTime !== true ? mb.formatSnapshotTimestamp(snap.time) : ''; const fallbackReg = (snap && snap.currentRegion && snap.currentRegion.shortName) || ''; const savedMb = mb.saveMemoNote(nm, ta.value || '', {
          tier: (catEntry && catEntry.tier) || '',
          iconKey: (catEntry && catEntry.iconKey) || 'celestial',
          firstAt: fallbackWhen,
          region: fallbackReg
        }); const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : ''; if (saveLbl) mb.saveMemoVaultSnapshot(saveLbl, savedMb); if (savedLbl) savedLbl.textContent = String(ta.value || '').trim() ? '✓ 已留存' : '✎ 轻点虚线记下此刻';
      }; let composing = false; ta.addEventListener('compositionstart', () => { composing = true; }); ta.addEventListener('compositionend', () => {
        composing = false; ta._awDirty = true; if (savedLbl) savedLbl.textContent = '落笔中…'; if (MB.saveTimer) clearTimeout(MB.saveTimer); MB.saveTimer = setTimeout(commitNow, 220);
      }); ta.oninput = () => {
        ta._awDirty = true; if (composing) return; if (savedLbl) savedLbl.textContent = '落笔中…'; if (MB.saveTimer) clearTimeout(MB.saveTimer); MB.saveTimer = setTimeout(commitNow, 220);
      }; ta.onblur = () => {
        if (ta._awDirty) commitNow();
      };
    }); modal.querySelectorAll('[data-aw-mb-cap]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const spec = String(btn.getAttribute('data-aw-mb-cap') || ''); const sep = spec.indexOf(':'); if (sep < 0) return; const kind = spec.slice(0, sep); const nm = spec.slice(sep + 1); const ta = nm && modal.querySelector(`textarea[data-aw-mb-name="${nm}"]`); if (!ta) return; const insertTxt = buildSceneDraft(nm, kind); if (!insertTxt) return; const curVal = String(ta.value || ''); if (kind === 'draft' && !curVal.trim()) {
          ta.value = insertTxt;
        } else {
          ta.value = curVal ? `${curVal.replace(/\s+$/, '')}\n${insertTxt}` : insertTxt;
        }
        ta._awDirty = true; if (typeof ta.oninput === 'function') ta.oninput(); if (typeof ta.focus === 'function') ta.focus();
      };
    }); modal.querySelectorAll('[data-aw-mb-sharemenu]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); flushPendingSaves(); const nm = btn.getAttribute('data-aw-mb-sharemenu') || ''; MB.shareMenuTerm = MB.shareMenuTerm === nm ? '' : nm; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-shareclose]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); flushPendingSaves(); MB.shareMenuTerm = ''; renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-sharecancel]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); flushPendingSaves(); mb.clearMemoShare(); resetShareUiState(); if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged(); syncShareToast(); syncChatBarShareBadge(MB.chatBtn); renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-sharetext]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const nm = btn.getAttribute('data-aw-mb-sharetext') || ''; if (!nm) return; flushPendingSaves(); const curMemo = mb.loadMemoBook(); const entry = (curMemo.entries && curMemo.entries[nm]) || {}; const groupName = (curMemo.groups && entry.groupId && curMemo.groups[entry.groupId] && curMemo.groups[entry.groupId].name) || ''; mb.setMemoShare({
          mode: 'text',
          name: nm,
          firstAt: entry.firstAt || '',
          region: entry.region || '',
          groupName,
          crossSave: Boolean(entry.crossSave),
          noteText: entry.note || ''
        }); resetShareUiState(); if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged(); syncChatBarShareBadge(MB.chatBtn); syncShareToast(); renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-shareimg]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const nm = btn.getAttribute('data-aw-mb-shareimg') || ''; if (!nm) return; flushPendingSaves(); btn.textContent = '生成快照中…'; btn.disabled = true; const freshData = getBookPages(); const pageObj = freshData.allPages.find(p => p.name === nm) || { kind: 'entry', name: nm, firstAt: '', region: '', note: '' }; const pageNum = Math.max(2, freshData.allPages.findIndex(p => p.name === nm) + 2); const curMemo = freshData.memo; const entry = (curMemo.entries && curMemo.entries[nm]) || {}; const groupName = (curMemo.groups && entry.groupId && curMemo.groups[entry.groupId] && curMemo.groups[entry.groupId].name) || ''; const freshFavMap = {}; mb.loadFavoriteMemes().forEach(f => { freshFavMap[f.id] = f.src; }); const snapName = `${sanitizeFilename(nm)}_手账快照.png`; const pageSt = resolvePageStyle(nm); renderMemoPageSnapshotBlob(doc, pageObj, curMemo.stickers || [], freshFavMap, {
          fontId: pageSt.fontId,
          textureId: pageSt.textureId,
          rulingId: pageSt.rulingId,
          fontSize: pageSt.fontSize,
          customFontStack: getActiveFontStack(pageSt),
          customBgSrc: pageSt.customBgSrc,
          customBgMode: pageSt.customBgMode,
          pageNum
        }).then(blob => {
          mb.setMemoShare({
            mode: 'image',
            name: nm,
            firstAt: pageObj.firstAt || '',
            region: pageObj.region || '',
            groupName,
            crossSave: Boolean(pageObj.crossSave),
            noteText: pageObj.note || ''
          }); MB.shareMenuTerm = ''; MB.toastDismissed = false; if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged(); const res = attachImageBlobToSillyTavern(doc, blob, snapName); MB.lastSharePreviewUrl = res.previewUrl || ''; MB.lastShareDownloadName = snapName; MB.lastShareBlob = blob || null; syncChatBarShareBadge(MB.chatBtn); closeBook(); syncShareToast(Boolean(res.attachedVia));
        }).catch(() => {
          btn.textContent = '拍这页快照+文字给AI看'; btn.disabled = false;
        });
      };
    });
  }
  function jumpToTerm(termName) {
    const name = String(termName || '').trim(); if (!name) return; MB.archiveMode = false; MB.focusTermName = name; const data = getBookPages(); const pos = data.allPages.findIndex(p => p.name === name); const flatIdx = pos >= 0 ? pos + 1 : 0; MB.spreadIdx = Math.floor(flatIdx / 2); MB.mobilePageOffset = flatIdx % 2; renderBook();
  }
  function openBook(termName, optsOpen) {
    if (!isEnabled()) return false; MB.doc = MB.doc || findHostDoc(); if (!MB.doc) return false; bindHudUnlockListener(); if (!MB.open && typeof opts.onOpen === 'function') opts.onOpen(); MB.open = true; MB.archiveMode = Boolean(optsOpen && optsOpen.archiveMode); MB.archiveMsg = ''; const cleanName = String(termName || '').trim(); MB.hasPurpleGlow = false; syncChatBarShareBadge(MB.chatBtn); mb.acknowledgeTurn(); if (cleanName) {
      const cat = getWeatherCatalog(); const catEntry = cat && cat.byName && cat.byName[cleanName]; const snap = getSnapshot(); const memo = mb.loadMemoBook(); if (!memo.entries[cleanName]) {
        mb.saveMemoNote(cleanName, '', {
          tier: (catEntry && catEntry.tier) || '',
          iconKey: (catEntry && catEntry.iconKey) || 'celestial',
          firstAt: snap && snap.time && snap.awaitingWorldTime !== true ? mb.formatSnapshotTimestamp(snap.time) : '',
          region: (snap && snap.currentRegion && snap.currentRegion.shortName) || ''
        });
      }
      jumpToTerm(cleanName);
    } else {
      MB.focusTermName = ''; renderBook();
    }
    return true;
  }
  function closeBook() {
    if (MB._clearGhostCleanup) { try { MB._clearGhostCleanup(); } catch (e) { /* ignore */ } MB._clearGhostCleanup = null; }
    clearPointerDrags();
    flushPendingSaves(); MB.open = false; MB.panelOpen = false; MB.archiveMode = false; MB.selectedStickerId = ''; MB.shareMenuTerm = ''; if (MB.bookModal) MB.bookModal.style.display = 'none';
  }
  function getBookViewportBox(doc) {
    const Win = (doc && doc.defaultView) || host; const vv = Win && Win.visualViewport; const iw = (Win && Number(Win.innerWidth)) || 0; const ih = (Win && Number(Win.innerHeight)) || 0; const vvw = (vv && Number(vv.width)) || 0; const vvh = (vv && Number(vv.height)) || 0; const vw = (iw && vvw ? Math.min(iw, vvw) : (vvw || iw)) || 1024; const vh = (ih && vvh ? Math.min(ih, vvh) : (vvh || ih)) || 768; const offTop = (vv && Number(vv.offsetTop)) || 0; const offLeft = (vv && Number(vv.offsetLeft)) || 0; return { vw, vh, offTop, offLeft };
  }
  function loadBookDeskPos(doc) {
    if (MB.deskOffset && isFinite(Number(MB.deskOffset.dx)) && isFinite(Number(MB.deskOffset.dy))) {
      return MB.deskOffset;
    }
    const st = getStorage(doc); if (st) {
      try {
        const raw = st.getItem(MB_POS_KEY); if (raw) {
          const parsed = JSON.parse(raw); if (parsed && isFinite(Number(parsed.dx)) && isFinite(Number(parsed.dy))) {
            MB.deskOffset = { dx: Math.round(Number(parsed.dx)), dy: Math.round(Number(parsed.dy)) }; return MB.deskOffset;
          }
        }
      } catch (e) { /* ignore */ }
    }
    MB.deskOffset = { dx: 0, dy: 0 }; return MB.deskOffset;
  }
  function saveBookDeskPos(doc, pos) {
    const clean = {
      dx: Math.round(Number(pos && pos.dx) || 0),
      dy: Math.round(Number(pos && pos.dy) || 0)
    }; MB.deskOffset = clean; const st = getStorage(doc); if (st) {
      try { st.setItem(MB_POS_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ }
    }
    return clean;
  }
  function setDeskTransform(deskEl, dx, dy) {
    if (!deskEl || !deskEl.style) return; const x = Math.round(Number(dx) || 0); const y = Math.round(Number(dy) || 0); deskEl.style.transform = (x === 0 && y === 0) ? '' : `translate3d(${x}px, ${y}px, 0)`;
  }
  function clampDeskOffsetForRect(rect, doc, candDx, candDy, appliedDx, appliedDy) {
    const { vw, vh, offLeft, offTop } = getBookViewportBox(doc); if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
      return { dx: Math.round(Number(candDx) || 0), dy: Math.round(Number(candDy) || 0) };
    }
    const baseLeft = rect.left - (Number(appliedDx) || 0); const baseTop = rect.top - (Number(appliedDy) || 0); const marginX = 8; const topSafe = offTop + 8; const bottomSafe = offTop + vh - 18; // leave space so the bottom ribbon grip stays visible
    const minLeft = rect.width <= vw - marginX * 2 ? offLeft + marginX : offLeft + vw - rect.width - marginX; const maxLeft = rect.width <= vw - marginX * 2 ? offLeft + vw - rect.width - marginX : offLeft + marginX; const availH = bottomSafe - topSafe; const minTop = rect.height <= availH ? topSafe : bottomSafe - rect.height; const maxTop = rect.height <= availH ? bottomSafe - rect.height : topSafe; const clampedLeft = Math.max(minLeft, Math.min(maxLeft, baseLeft + (Number(candDx) || 0))); const clampedTop = Math.max(minTop, Math.min(maxTop, baseTop + (Number(candDy) || 0))); return {
      dx: Math.round(clampedLeft - baseLeft),
      dy: Math.round(clampedTop - baseTop)
    };
  }
  function applySavedDeskOffset(deskEl, doc) {
    if (!deskEl || !doc) return; const saved = loadBookDeskPos(doc); let dx = Number(saved.dx) || 0; let dy = Number(saved.dy) || 0; setDeskTransform(deskEl, dx, dy); if (typeof deskEl.getBoundingClientRect === 'function') {
      const rect = deskEl.getBoundingClientRect(); if (rect && rect.width > 0 && rect.height > 0) {
        const clamped = clampDeskOffsetForRect(rect, doc, dx, dy, dx, dy); if (clamped.dx !== dx || clamped.dy !== dy) {
          dx = clamped.dx; dy = clamped.dy; setDeskTransform(deskEl, dx, dy); MB.deskOffset = { dx, dy };
        }
      }
    }
  }
  function wireBookDeskDrag(deskEl, ribbonEl, jacketEl, doc) {
    if (!deskEl || !doc) return; const wireDeskHandle = (handle, requireRimHit) => {
      if (!handle) return; if (typeof handle._awMbDeskDragCleanup === 'function') handle._awMbDeskDragCleanup(); let startOffset = { dx: 0, dy: 0 }; let rect0 = null; let latest = { dx: 0, dy: 0 }; handle._awMbDeskDragCleanup = bindTrackedPointerDrag(handle, deskEl, {
        doc,
        host: doc.defaultView || host,
        threshold: 3,
        draggingClass: 'aw-mb-desk--dragging',
        enabled: ev => {
          if (!requireRimHit || !ev || !ev.target) return true; const target = ev.target; if (typeof target.closest !== 'function') return true; return !(target.closest('.aw-mb-spread')
            || target.closest('button, textarea, input, select, a, label')
            || target.closest('[data-aw-mb-stkid]')
            || target.closest('[data-aw-mb-panel]'));
        },
        onStart: () => {
          startOffset = loadBookDeskPos(doc); rect0 = typeof deskEl.getBoundingClientRect === 'function' ? deskEl.getBoundingClientRect() : null; latest = { dx: Number(startOffset.dx) || 0, dy: Number(startOffset.dy) || 0 };
        },
        onMove: (pt, dx, dy) => {
          MB._dragGuardUntil = Date.now() + 280; const candDx = (Number(startOffset.dx) || 0) + dx; const candDy = (Number(startOffset.dy) || 0) + dy; latest = rect0 && rect0.width > 0 && rect0.height > 0
            ? clampDeskOffsetForRect(rect0, doc, candDx, candDy, startOffset.dx, startOffset.dy)
            : { dx: Math.round(candDx), dy: Math.round(candDy) }; setDeskTransform(deskEl, latest.dx, latest.dy);
        },
        onEnd: session => {
          if (session && session.moved) {
            MB._dragGuardUntil = Date.now() + 280; saveBookDeskPos(doc, latest);
          }
        }
      });
    }; wireDeskHandle(ribbonEl, false); wireDeskHandle(jacketEl, true); if (ribbonEl) ribbonEl.ondblclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation(); const resetPos = saveBookDeskPos(doc, { dx: 0, dy: 0 }); setDeskTransform(deskEl, resetPos.dx, resetPos.dy); applySavedDeskOffset(deskEl, doc);
    };
  }
  function applySavedToastPosition(toast, doc) {
    if (!toast || !doc) return; const st = getStorage(doc); if (!st) return; try {
      const raw = st.getItem(MB_TOAST_POS_KEY); if (!raw) return; const pos = JSON.parse(raw); const Win = doc.defaultView || host; const vw = (Win && Number(Win.innerWidth)) || 1024; const vh = (Win && Number(Win.innerHeight)) || 768; if (pos && isFinite(Number(pos.left)) && isFinite(Number(pos.top))) {
        const left = Math.max(8, Math.min(Math.max(8, vw - 220), Number(pos.left))); const top = Math.max(8, Math.min(Math.max(8, vh - 96), Number(pos.top))); toast.style.left = `${Math.round(left)}px`; toast.style.top = `${Math.round(top)}px`; toast.style.right = 'auto'; toast.style.bottom = 'auto';
      }
    } catch (e) { /* ignore */ }
  }
  function wireToastDrag(toast, handle, doc) {
    if (!toast || !handle || !doc) return; if (typeof handle._awMbToastDragCleanup === 'function') handle._awMbToastDragCleanup(); let geometry = null; handle._awMbToastDragCleanup = bindTrackedPointerDrag(handle, toast, {
      doc,
      host: doc.defaultView || host,
      enabled: ev => !(ev && ev.target && typeof ev.target.closest === 'function' && ev.target.closest('button')),
      onStart: () => {
        const rect = typeof toast.getBoundingClientRect === 'function' ? toast.getBoundingClientRect() : null; if (!rect) return; const win = doc.defaultView || host; const vw = (win && Number(win.innerWidth)) || 1024; const vh = (win && Number(win.innerHeight)) || 768; geometry = {
          left: rect.left,
          top: rect.top,
          maxLeft: Math.max(8, vw - Math.max(200, rect.width || 280) - 8),
          maxTop: Math.max(8, vh - Math.max(70, rect.height || 90) - 8)
        };
      },
      onMove: (pt, dx, dy) => {
        if (!geometry) return; const left = Math.max(8, Math.min(geometry.maxLeft, geometry.left + dx)); const top = Math.max(8, Math.min(geometry.maxTop, geometry.top + dy)); toast.style.left = `${Math.round(left)}px`; toast.style.top = `${Math.round(top)}px`; toast.style.right = 'auto'; toast.style.bottom = 'auto';
      },
      onEnd: () => {
        if (!geometry) return; const st = getStorage(doc); if (st) {
          try { st.setItem(MB_TOAST_POS_KEY, JSON.stringify({ left: parseFloat(toast.style.left) || geometry.left, top: parseFloat(toast.style.top) || geometry.top })); } catch (e) { /* ignore */ }
        }
      }
    });
  }
  function resetShareUiState() {
    MB.shareMenuTerm = ''; MB.toastDismissed = false;
    MB.lastSharePreviewUrl = ''; MB.lastShareDownloadName = ''; MB.lastShareBlob = null;
  }
  function syncShareToast(attachedViaFlag) {
    const doc = MB.doc || findHostDoc(); if (!doc) return; MB.doc = doc; ensureMemoBookStyles(doc); syncChatBarShareBadge(MB.chatBtn); const active = mb.loadMemoShare(); const existingToast = (MB.toastEl && MB.toastEl.isConnected) ? MB.toastEl : doc.getElementById('__aw_memo_toast__'); if (!active || !active.active || !active.name) {
      resetShareUiState(); if (existingToast && MB.toastKind === 'share') {
        existingToast.style.display = 'none'; MB.toastKind = '';
      }
      return;
    }
    if (MB.toastDismissed) {
      if (existingToast && MB.toastKind === 'share') existingToast.style.display = 'none'; return;
    }
    let toast = existingToast; if (!toast) {
      toast = mountOverlayPortal(doc, host, {
        id: '__aw_memo_toast__',
        zLayer: 'TOAST',
        attrs: { 'data-aw-ignore': '1' }
      });
    }
    MB.toastEl = toast; MB.toastKind = 'share'; if (MB.toastTimer) {
      clearTimeout(MB.toastTimer); MB.toastTimer = null;
    }
    syncThemeTo(toast, doc); applySavedToastPosition(toast, doc); const isImg = active.mode === 'image'; const stamp = [active.firstAt, active.region, active.groupName].filter(Boolean).join(' · '); const stats = estimateShareTextStats(active.noteText, active.name, stamp); const msg = isImg
      ? (attachedViaFlag === false
        ? `快照已启用「${active.name}」（快照+防遮挡文字，约260~990 + ${stats.totalImgCompanionTokens} Tokens），若未自动上栏可点保存快照手动挂入`
        : `快照已启用「${active.name}」（快照+完整文字 · 图片约260~990 + 文字${stats.totalImgCompanionTokens} Tokens），下轮发消息自动递给角色看`)
      : `递送已启用「${active.name}」（纯文字 ${stats.charCount}字 · 约${stats.totalTextModeTokens} Tokens），下轮发消息自动递给角色看`; const thumbHtml = isImg && MB.lastSharePreviewUrl
      ? `<img src="${esc(MB.lastSharePreviewUrl)}" alt="快照预览" style="width:34px;height:44px;object-fit:cover;border-radius:4px;border:1px solid rgba(255,255,255,0.28);flex-shrink:0">`
      : ''; const dlHtml = isImg && MB.lastShareBlob
      ? `<button type="button" class="aw-mb-action-link" data-aw-mt-dl="1">保存快照</button>`
      : '';
    toast.innerHTML = `<div class="aw-mb-toast-drag" data-aw-mt-drag="1" title="按住此处自由拖动悬浮窗，避免遮挡输入栏">
        <span>⋮⋮ 拖动位置 · 下轮手账递送常驻提醒</span>
        <button type="button" style="background:transparent;border:none;cursor:pointer;opacity:0.7;color:inherit;font-size:12px;padding:0 2px" data-aw-mt-close="1" title="仅收起此提示窗（仍保持已启用，可从手账入口随时查看）">✕</button>
      </div>
      <div class="aw-mb-toast-body">
        ${thumbHtml}
        <span style="line-height:1.45">${esc(msg)}<br><i style="opacity:0.78">（记得在故事里铺垫一下翻开手账递过去哦~）</i></span>
      </div>
      <div class="aw-mb-toast-actions">
        ${dlHtml}
        <button type="button" class="aw-mb-action-link" data-aw-mt-reopen="1">回手账</button>
        <button type="button" class="aw-mb-action-link aw-mb-action-link--share" data-aw-mt-cancel="1" title="彻底关闭本轮手账递送，不向AI发送此页">取消启用</button>
      </div>`; toast.style.display = 'flex'; wireToastDrag(toast, toast.querySelector('[data-aw-mt-drag]'), doc); const dlBtn = toast.querySelector('[data-aw-mt-dl]'); if (dlBtn && MB.lastShareBlob) {
      dlBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); triggerDownloadFile(MB.doc, (MB.doc && MB.doc.defaultView) || host, MB.lastShareDownloadName || '手账快照.png', MB.lastShareBlob, 'image/png');
      };
    }
    const reopenBtn = toast.querySelector('[data-aw-mt-reopen]'); if (reopenBtn) {
      reopenBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); openBook(active.name);
      };
    }
    const cancelBtn = toast.querySelector('[data-aw-mt-cancel]'); if (cancelBtn) {
      cancelBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); mb.clearMemoShare(); MB.toastDismissed = false; if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged(); syncShareToast(); if (MB.open) renderBook();
      };
    }
    const closeBtn = toast.querySelector('[data-aw-mt-close]'); if (closeBtn) {
      closeBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); MB.toastDismissed = true; toast.style.display = 'none';
      };
    }
  }
  function setPurpleGlow(on) {
    MB.hasPurpleGlow = Boolean(on); syncChatBarShareBadge(MB.chatBtn);
  }
  function notifyNewUnlock(names, grantedPages) {
    if (!isEnabled()) return; const hasHits = Array.isArray(names) && names.length > 0; const hasPages = Array.isArray(grantedPages) && grantedPages.length > 0; if (!hasHits && !hasPages) return;
    // Keep unlocks non-blocking: light up the existing chat-bar entry.
    setPurpleGlow(true);
  }
  function notifyHudAppletUnlocked(detail) {
    if (!isEnabled()) return;
    const doc = MB.doc || findHostDoc(); if (!doc || !doc.body) return; let toast = doc.getElementById('__aw_hud_unlock_toast__'); if (!toast) {
      toast = mountOverlayPortal(doc, host, {
        id: '__aw_hud_unlock_toast__',
        zLayer: 'TOAST',
        attrs: { role: 'status' },
        onCreate: created => {
          created.style.cssText = `position:fixed;right:18px;bottom:132px;z-index:${Z_LAYER.TOAST};max-width:280px;padding:9px 13px;border:1px solid var(--theme-card-border,#8b7355);border-radius:8px;background:var(--theme-card-bg,#fff8e7);color:var(--theme-text,#4a3728);box-shadow:0 5px 20px rgba(0,0,0,.18);font-size:12px`;
        }
      });
    }
    const label = String(detail && detail.label || detail && detail.id || 'HUD 挂件'); toast.innerHTML = `${renderUiIcon('occult_sigil', 15)} <span>${esc(label)} 已解锁</span>`; toast.style.display = 'flex'; toast.style.alignItems = 'center'; toast.style.gap = '7px'; if (MB.hudUnlockTimer) clearTimeout(MB.hudUnlockTimer); MB.hudUnlockTimer = setTimeout(() => { toast.style.display = 'none'; }, 3200);
  }
  function scheduleMemoPoll() {
    if (MB.destroyed || !isEnabled()) {
      if (MB.pollTimer) { clearTimeout(MB.pollTimer); MB.pollTimer = null; }
      return;
    }
    if (MB.pollTimer) return;
    const tick = () => {
      MB.pollTimer = null;
      if (MB.destroyed || !isEnabled()) return;
      if (!MB.chatBtn || !MB.chatBtn.isConnected) {
        MB.doc = findHostDoc(); ensureChatBarBtn(); bindHudUnlockListener();
      }
      scheduleMemoPoll();
    };
    MB.pollTimer = setTimeout(tick, 1800);
  }
  function refresh() {
    if (!isEnabled()) {
      if (MB.pollTimer) { clearTimeout(MB.pollTimer); MB.pollTimer = null; }
      if (MB._disabledCleaned && !MB.open) return;
      // Disable cleanup must not discover documents or inject/create UI first: stale
      // instances can outlive a changed host, and re-enable rebuilds from scratch.
      closeBook(); const cleanupDoc = MB.doc || (MB.toastEl && MB.toastEl.ownerDocument) ||
        (MB.chatBtn && MB.chatBtn.ownerDocument) || (MB.bookModal && MB.bookModal.ownerDocument); if (MB.toastTimer) {
        clearTimeout(MB.toastTimer); MB.toastTimer = null;
      }
      if (MB.toastEl && MB.toastEl.style) MB.toastEl.style.display = 'none'; if (cleanupDoc && typeof cleanupDoc.getElementById === 'function') {
        const staleToast = cleanupDoc.getElementById('__aw_memo_toast__'); if (staleToast && staleToast.style) staleToast.style.display = 'none'; const staleBook = cleanupDoc.getElementById('__aw_memo_book__'); if (staleBook && staleBook.style) staleBook.style.display = 'none'; for (const id of ['__aw_chat_memo_btn__', '__aw_ext_memo_btn__']) {
          const staleBtn = cleanupDoc.getElementById(id); if (staleBtn && staleBtn.style) staleBtn.style.display = 'none';
        }
      }
      if (MB.chatBtn && MB.chatBtn.style) MB.chatBtn.style.display = 'none'; MB.toastKind = ''; MB._disabledCleaned = true; return;
    }
    MB._disabledCleaned = false;
    MB.doc = MB.doc || findHostDoc(); if (!MB.doc) return; bindHudUnlockListener(); ensureMemoBookStyles(MB.doc); ensureChatBarBtn(); syncShareToast(); if (MB.open) renderBook();
    scheduleMemoPoll();
  }
  let unsubStore = null; function start() {
    if (!unsubStore && typeof opts.api?.store?.subscribe === 'function') {
      unsubStore = opts.api.store.subscribe(['prefs', 'memo', 'codex', 'snapshot'], changed => {
        if (MB.destroyed) return; const keys = Array.isArray(changed) ? changed : []; if (keys.includes('prefs') || selfMemoWriteDepth === 0) {
          refresh();
        }
      });
    }
    refresh();
  }
  function destroy() {
    MB.destroyed = true; if (typeof unsubStore === 'function') {
      try { unsubStore(); } catch (e) { /* ignore */ }
      unsubStore = null;
    }
    clearTrackedTimers();
    if (MB._eventRoot && typeof MB._eventRoot.removeEventListener === 'function' && MB._hudUnlockListener) {
      MB._eventRoot.removeEventListener('astaria:hud-applet-unlocked', MB._hudUnlockListener);
    }
    MB._eventRoot = null; MB._hudUnlockListener = null;
    if (MB.pollTimer) clearTimeout(MB.pollTimer); if (MB.hudUnlockTimer) clearTimeout(MB.hudUnlockTimer); if (MB.toastTimer) clearTimeout(MB.toastTimer); closeBook(); if (MB.bookModal && typeof MB.bookModal.remove === 'function') {
      try { MB.bookModal.remove(); } catch (e) { /* ignore */ }
      MB.bookModal = null;
    }
    if (MB.toastEl && typeof MB.toastEl.remove === 'function') {
      try { MB.toastEl.remove(); } catch (e) { /* ignore */ }
      MB.toastEl = null;
    }
    if (MB.chatBtn && typeof MB.chatBtn.remove === 'function') {
      try { MB.chatBtn.remove(); } catch (e) { /* ignore */ }
      MB.chatBtn = null;
    }
    if (MB.doc && typeof MB.doc.getElementById === 'function') {
      ['__aw_hud_unlock_toast__', '__aw_mb_drag_proxy__', '__aw_memo_book__', '__aw_memo_toast__', '__aw_chat_memo_btn__', '__aw_ext_memo_btn__', '__astaria_memo_book_css__', '__aw_mb_custom_font__', '__aw_mb_custom_font_css__'].forEach(id => {
        try {
          const el = MB.doc.getElementById(id); if (el && typeof el.remove === 'function') el.remove();
        } catch (e) { /* ignore */ }
      });
    }
  }
  return {
    MB,
    start,
    refresh,
    openBook,
    closeBook,
    notifyNewUnlock,
    notifyHudAppletUnlocked,
    setPurpleGlow,
    destroy
  };
}
module.exports = {
  createMemoBookController,
  MB_STYLE_VER,
  MB_FONTS,
  MB_TEXTURES,
  MB_RULINGS,
  MB_STICKER_PACKS
};
