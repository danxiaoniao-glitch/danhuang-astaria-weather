// Sky Phenomenon Travelogue & Physical Open-Book Memo Controller (v1.3.2)
// Zero AI prompt token overhead: persists purely in TavernHelper chat variables (astaria_weather_memo).
// Features pure physical hardcover book (collapsible corner utility panel), paper inbox for repeat triggers & tear-page support,
// selectable fonts/font-size/rulings/custom imports, panel-safe sticker placement & auto-ghost drag mode.

const { renderWeatherIcon, renderUiIcon, getStickerSvgDataUrl, UI_ICON_PATHS, SVG_PATHS } = require('./icons');
const { escStamp, decodeStamp } = require('./ui/host/domUtils');
const { syncThemeVariablesTo } = require('./ui/host/docBridge');
const {
  loadMemoBook,
  saveMemoNote,
  toggleMemoPin,
  renameMemoGroup,
  upsertMemoSticker,
  removeMemoSticker,
  tearMemoPage,
  claimInboxPaper,
  dismissInboxPaper,
  clearInboxPapers,
  applyMemoCodexSync,
  loadFavoriteMemes,
  addFavoriteMeme,
  removeFavoriteMeme,
  listMemoVaultSnapshots,
  saveMemoVaultSnapshot,
  formatSnapshotTimestamp,
  capturePresentCharacters,
  extractStorySnippetForMemo,
  exportMemoDiaryText,
  importMemoDiaryText,
  loadMemoShare,
  setMemoShare,
  clearMemoShare
} = require('./bridge');

const MB_STYLE_VER = '1.3.13' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');
const MB_THEME_CACHE_KEY = '__astaria_weather_theme_cache__';
const MB_PREFS_KEY = '__astaria_weather_mb_prefs__';
const MB_TOAST_POS_KEY = '__astaria_weather_mb_toast_pos__';
const MB_POS_KEY = '__astaria_weather_mb_pos__';

const MB_RULINGS = {
  dashed: { id: 'dashed', label: '虚线纸页' },
  blank: { id: 'blank', label: '空白纸页' },
  solid: { id: 'solid', label: '横线纸页' },
  grid: { id: 'grid', label: '方格手账' },
  dots: { id: 'dots', label: '点阵纸页' }
};

const MB_TIER_LABELS = {
  region: '大区',
  celestial: '星穹',
  micro: '微观',
  mana: '魔力',
  grace: '神恩',
  sovereign: '尊位',
  disaster: '灾厄'
};

const MB_FONTS = {
  serif: {
    id: 'serif',
    label: '典雅宋体',
    stack: '"Songti SC", "SimSun", "Noto Serif SC", "STSong", Georgia, serif'
  },
  kaiti: {
    id: 'kaiti',
    label: '手写楷体',
    stack: '"KaiTi", "STKaiti", "BiauKai", "Kaiti SC", "FangSong", serif'
  },
  fangsong: {
    id: 'fangsong',
    label: '古籍仿宋',
    stack: '"FangSong", "STFangsong", "Noto Serif SC", "SimSun", serif'
  },
  sans: {
    id: 'sans',
    label: '清雅黑体',
    stack: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif'
  },
  round: {
    id: 'round',
    label: '温柔圆体',
    stack: '"YouYuan", "STYuanti", "PingFang SC", "Microsoft YaHei", ui-rounded, sans-serif'
  }
};

const MB_TEXTURES = {
  rough_parchment: {
    id: 'rough_parchment',
    label: '粗粝羊皮纸',
    pageBg: '#f3e5c7',
    ink: '#2d2013',
    muted: '#70583d',
    accent: '#8f652c',
    border: 'rgba(130, 96, 52, 0.45)',
    lineStroke: '%23856842',
    dark: false
  },
  eye_cream: {
    id: 'eye_cream',
    label: '护眼米黄',
    pageBg: '#f7f0dd',
    ink: '#2b2217',
    muted: '#72624d',
    accent: '#8d6b38',
    border: 'rgba(145, 118, 76, 0.40)',
    lineStroke: '%238c7656',
    dark: false
  },
  linen_ivory: {
    id: 'linen_ivory',
    label: '素雅棉麻',
    pageBg: '#f3efe4',
    ink: '#252320',
    muted: '#6c665d',
    accent: '#7a6345',
    border: 'rgba(128, 118, 100, 0.42)',
    lineStroke: '%23847b6c',
    dark: false
  },
  night_ink: {
    id: 'night_ink',
    label: '夜灯柔棕',
    pageBg: '#2b241d',
    ink: '#ebd9be',
    muted: '#b59f80',
    accent: '#d8ab62',
    border: 'rgba(210, 174, 114, 0.36)',
    lineStroke: '%23b89b72',
    dark: true
  }
};

const MB_TEXT_COLORS = [
  { id: '#2d2013', label: '墨黑' },
  { id: '#9e2f2b', label: '绯红' },
  { id: '#2d4f7c', label: '靛青' },
  { id: '#8f652c', label: '鎏金' },
  { id: '#f6ead2', label: '奶白' }
];

const MB_STICKER_PACKS = {
  wiki: {
    label: 'Wiki天象',
    items: [
      { emoji: '✦', iconKey: 'stk_comet', label: '彗星' },
      { emoji: '✦', iconKey: 'stk_meteor', label: '流星' },
      { emoji: '✦', iconKey: 'stk_bluemoon', label: '蓝月' },
      { emoji: '✦', iconKey: 'stk_whitenight', label: '白夜' },
      { emoji: '✦', iconKey: 'stk_firmament', label: '星穹' },
      { emoji: '✦', iconKey: 'stk_thunder', label: '雷暴' },
      { emoji: '✦', iconKey: 'stk_frost', label: '霜雪' },
      { emoji: '✦', iconKey: 'stk_grace', label: '圣光' },
      { emoji: '✦', iconKey: 'stk_crown', label: '冠冕' },
      { emoji: '✦', iconKey: 'stk_scroll', label: '卷轴' },
      { emoji: '✦', iconKey: 'stk_astrolabe', label: '星盘' },
      { emoji: '✦', iconKey: 'stk_manatide', label: '魔潮' }
    ]
  },
  mood: {
    label: '心情情绪',
    items: [
      { emoji: '✦', iconKey: 'stk_happy', label: '开心' },
      { emoji: '✦', iconKey: 'stk_joy', label: '欣喜' },
      { emoji: '✦', iconKey: 'stk_sad', label: '难过' },
      { emoji: '✦', iconKey: 'stk_sorrow', label: '悲伤' },
      { emoji: '✦', iconKey: 'stk_peace', label: '安心' },
      { emoji: '✦', iconKey: 'stk_touched', label: '动容' },
      { emoji: '✦', iconKey: 'stk_angry', label: '生气' },
      { emoji: '✦', iconKey: 'stk_sleepy', label: '困倦' },
      { emoji: '✦', iconKey: 'stk_ponder', label: '沉思' },
      { emoji: '✦', iconKey: 'stk_amazed', label: '惊艳' },
      { emoji: '✦', iconKey: 'stk_heart', label: '心动' },
      { emoji: '✦', iconKey: 'stk_company', label: '陪伴' }
    ]
  },
  travel: {
    label: '旅途小物',
    items: [
      { emoji: '✦', iconKey: 'stk_petal', label: '花瓣' },
      { emoji: '✦', iconKey: 'stk_clover', label: '四叶草' },
      { emoji: '✦', iconKey: 'stk_teacup', label: '热茶' },
      { emoji: '✦', iconKey: 'stk_campfire', label: '篝火' },
      { emoji: '✦', iconKey: 'stk_quill', label: '羽毛笔' },
      { emoji: '✦', iconKey: 'stk_lyre', label: '吟游琴' },
      { emoji: '✦', iconKey: 'stk_sword', label: '佩剑' },
      { emoji: '✦', iconKey: 'stk_letter', label: '信笺' },
      { emoji: '✦', iconKey: 'stk_butterfly', label: '蝶影' },
      { emoji: '✦', iconKey: 'stk_footprints', label: '足迹' },
      { emoji: '✦', iconKey: 'stk_ribbon', label: '缎带' },
      { emoji: '✦', iconKey: 'stk_starbadge', label: '星标' }
    ]
  }
};

const MB_STICKER_LABEL_TO_ICON = Object.fromEntries(
  Object.values(MB_STICKER_PACKS).flatMap(pack => (pack.items || []).map(it => [it.label, it.iconKey]))
);

function makePageRulingBg(rulingId, strokeHexEncoded, lineH) {
  const lh = Math.max(20, Math.min(56, Math.round(Number(lineH) || 28)));
  const stroke = strokeHexEncoded || '%23856842';
  if (rulingId === 'blank') return 'none';
  if (rulingId === 'solid') {
    return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='${lh}'%3E%3Cline x1='0' y1='${lh - 1}' x2='12' y2='${lh - 1}' stroke='${stroke}' stroke-opacity='0.28' stroke-width='1'/%3E%3C/svg%3E")`;
  }
  if (rulingId === 'grid') {
    const g = Math.max(18, Math.round(lh * 0.85));
    return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${g}' height='${g}'%3E%3Cpath d='M ${g} 0 L 0 0 0 ${g}' fill='none' stroke='${stroke}' stroke-opacity='0.18' stroke-width='1'/%3E%3C/svg%3E")`;
  }
  if (rulingId === 'dots') {
    const g = Math.max(16, Math.round(lh * 0.72));
    return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${g}' height='${g}'%3E%3Ccircle cx='2' cy='${g - 2}' r='1.15' fill='${stroke}' fill-opacity='0.34'/%3E%3C/svg%3E")`;
  }
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='${lh}'%3E%3Cline x1='0' y1='${lh - 1}' x2='12' y2='${lh - 1}' stroke='${stroke}' stroke-opacity='0.36' stroke-width='1' stroke-dasharray='4,4'/%3E%3C/svg%3E")`;
}

function makeDashedLineBg(strokeHexEncoded) {
  return makePageRulingBg('dashed', strokeHexEncoded, 28);
}

const PARCHMENT_GRAIN_BG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.065'/%3E%3C/svg%3E\")";
const LINEN_WEAVE_BG = "repeating-linear-gradient(0deg,rgba(120,108,88,0.03) 0 1px,transparent 1px 6px),repeating-linear-gradient(90deg,rgba(120,108,88,0.03) 0 1px,transparent 1px 6px)";

function escMb(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function sanitizeFilename(s) {
  return String(s || '阿斯塔利亚存档').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim() || '阿斯塔利亚存档';
}

function compressImageFileToDataUrl(doc, file, cb, maxDimOpt) {
  if (!file || typeof FileReader === 'undefined') { cb(''); return; }
  void doc;
  void maxDimOpt;
  const fr = new FileReader();
  fr.onload = () => {
    const rawUrl = String(fr.result || '');
    cb(rawUrl || '');
  };
  fr.onerror = () => cb('');
  fr.readAsDataURL(file);
}

function ensureMemoBookStyles(doc) {
  if (!doc) return;
  const prev = doc.getElementById('__astaria_memo_book_css__');
  if (prev && prev.getAttribute && prev.getAttribute('data-aw-mb-ver') === MB_STYLE_VER) return;
  const st = prev || doc.createElement('style');
  st.id = '__astaria_memo_book_css__';
  if (typeof st.setAttribute === 'function') st.setAttribute('data-aw-mb-ver', MB_STYLE_VER);
  st.textContent = `
    .aw-ext-memo-item {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 6px 10px; border-radius: 6px; cursor: pointer;
      color: var(--SmartThemeBodyColor, var(--theme-text-primary, inherit));
      font-size: 13px; line-height: 1.35;
      transition: background 0.16s ease, color 0.16s ease;
    }
    .aw-ext-memo-item:hover {
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 14%, transparent);
    }
    .aw-ext-memo-tag {
      font-size: 11px; padding: 1px 7px; border-radius: 999px;
      border: 1px solid rgba(214, 158, 62, 0.72);
      color: #b77718; font-weight: 700;
    }
    .aw-ext-memo-tag--new {
      border-color: rgba(139, 92, 246, 0.72);
      color: #7c3aed;
    }
    #__aw_memo_toast__ {
      position: fixed; bottom: 72px; right: 18px; z-index: 99986;
      display: none; flex-direction: column; align-items: stretch; gap: 6px;
      max-width: min(372px, calc(100vw - 24px));
      padding: 8px 11px; border-radius: 10px;
      border: 1.5px solid var(--theme-card-border, rgba(165, 122, 54, 0.65));
      background: var(--theme-card-bg, rgba(248, 241, 226, 0.98));
      color: var(--theme-text-primary, #2b2015);
      font-family: var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", sans-serif);
      font-size: 11.5px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24);
      backdrop-filter: blur(6px);
      touch-action: none;
    }
    .aw-mb-toast-drag {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      cursor: grab; user-select: none; font-size: 10px; opacity: 0.72;
      padding-bottom: 3px;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, rgba(145, 114, 70, 0.45)) 70%, transparent);
    }
    .aw-mb-toast-drag:active { cursor: grabbing; }
    .aw-mb-toast-body {
      display: flex; align-items: flex-start; gap: 8px;
    }
    .aw-mb-toast-actions {
      display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap;
    }
    #__aw_memo_book__ {
      position: fixed; inset: 0; z-index: 99994;
      width: 100%; height: 100vh; height: 100dvh; max-height: 100dvh;
      box-sizing: border-box;
      display: none; align-items: center; justify-content: center;
      padding: max(12px, env(safe-area-inset-top, 12px)) 16px max(18px, env(safe-area-inset-bottom, 18px));
      background: rgba(14, 11, 8, 0.24);
      font-family: var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif);
      pointer-events: auto;
      overflow: hidden;
    }
    /* Transparent outer wrapper (no ugly dark workbench bars!) holding the pure physical book */
    .aw-mb-desk {
      position: relative;
      width: var(--aw-mb-desk-w, min(868px, 92vw));
      max-width: calc(100vw - 20px);
      height: var(--aw-mb-desk-h, min(552px, 84vh));
      max-height: calc(100vh - 28px);
      max-height: calc(100dvh - 34px);
      display: flex; flex-direction: column;
      background: transparent; border: none; box-shadow: none; padding: 0;
      box-sizing: border-box;
      overflow: visible;
      will-change: transform;
    }
    .aw-mb-desk--dragging,
    .aw-mb-desk--dragging * {
      user-select: none; -webkit-user-select: none;
    }
    /* Discreet corner tabs clipped to upper-right of the leather book cover */
    .aw-mb-corner-tabs {
      position: absolute; top: -15px; right: 14px; z-index: 12;
      display: inline-flex; align-items: center; gap: 6px;
    }
    .aw-mb-corner-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      height: 26px; padding: 0 9px; border-radius: 999px; cursor: pointer; font-family: inherit; font-size: 11px;
      border: 1px solid rgba(218, 178, 108, 0.48);
      background: rgba(58, 38, 22, 0.84);
      color: #f7e7c8;
      opacity: 0.72;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
      transition: opacity 0.16s ease, transform 0.14s ease, background 0.16s ease;
    }
    .aw-mb-corner-btn:hover, .aw-mb-corner-btn--on {
      opacity: 1; background: rgba(74, 48, 28, 0.96); color: #fffaf0;
    }
    /* Floating auto-tuck utility drawer popped only when requested */
    .aw-mb-float-panel {
      position: absolute; top: 18px; right: 12px; z-index: 15;
      width: min(640px, calc(100vw - 44px));
      max-height: min(72vh, 460px);
      overflow-y: auto; overscroll-behavior: contain;
      display: flex; flex-direction: column; gap: 7px;
      padding: 9px 11px; border-radius: 11px;
      background: rgba(34, 24, 16, 0.96);
      border: 1px solid rgba(214, 178, 114, 0.45);
      color: #f6e7cb; font-size: 11px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42);
      transition: opacity 0.14s ease;
    }
    .aw-mb-float-panel--style {
      box-sizing: border-box; max-width: calc(100% - 12px);
    }
    .aw-mb-float-panel--ghost {
      opacity: 0.12 !important;
      transition: none !important;
      pointer-events: none !important;
      box-shadow: none !important;
      filter: none !important;
      backdrop-filter: none !important;
    }
    .aw-mb-drawer-row {
      display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
    }
    .aw-mb-top-btn {
      padding: 3px 9px; border-radius: 999px; font-size: 10.5px; cursor: pointer; font-family: inherit;
      border: 1px solid rgba(214, 178, 114, 0.42);
      background: rgba(255, 245, 224, 0.08); color: #f6e7cb;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .aw-mb-top-btn:hover { background: rgba(214, 178, 114, 0.22); }
    .aw-mb-top-btn--on {
      background: rgba(214, 178, 114, 0.34); border-color: #fde6ba; color: #fffaf0; font-weight: 700;
    }
    .aw-mb-chip {
      padding: 2px 8px; border-radius: 999px; font-size: 10.5px; cursor: pointer; font-family: inherit;
      border: 1px solid rgba(214, 178, 114, 0.34);
      background: rgba(255, 248, 232, 0.06); color: #ebd8b7;
    }
    .aw-mb-chip:hover { background: rgba(214, 178, 114, 0.22); }
    .aw-mb-chip--on {
      border-color: #fde4af; background: rgba(214, 178, 114, 0.32); color: #fffaf0; font-weight: 700;
    }
    .aw-mb-style-row {
      display: flex; flex-wrap: nowrap; align-items: center; gap: 5px; min-width: 0;
      overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: thin;
      scrollbar-color: rgba(214, 178, 114, 0.45) transparent;
      padding: 2px; white-space: nowrap;
    }
    .aw-mb-style-row > * { flex: none; }
    .aw-mb-style-stepper {
      display: inline-flex; align-items: center; min-height: 26px; border-radius: 7px;
      border: 1px solid rgba(214, 178, 114, 0.34);
      background: linear-gradient(180deg, #faedce, #eedaba); color: #503923;
    }
    .aw-mb-style-stepper button {
      flex: none; width: 21px; min-height: 26px; padding: 0; margin: 0; border: 0;
      border-radius: 6px; background: transparent; color: #705135; cursor: pointer;
      font: inherit; font-size: 17px; line-height: 1;
    }
    .aw-mb-style-stepper button:hover { background: rgba(143, 101, 44, 0.16); }
    .aw-mb-style-stepper button:focus-visible { outline: 1px solid #8f652c; outline-offset: -2px; }
    .aw-mb-style-value {
      min-width: var(--aw-mb-style-value-width); max-width: var(--aw-mb-style-value-width);
      overflow: hidden; text-overflow: ellipsis; text-align: center; font-weight: 700;
    }
    .aw-mb-style-row > .aw-mb-chip { min-height: 28px; margin: 0; }
    .aw-mb-style-import {
      padding: 5px 7px; border-radius: 7px; border: 1px solid rgba(214, 178, 114, 0.28);
      background: rgba(255, 248, 232, 0.05);
    }
    .aw-mb-style-import[hidden] { display: none !important; }
    .aw-mb-style-import .aw-mb-drawer-row + .aw-mb-drawer-row { margin-top: 4px; }
    .aw-mb-stk-btn {
      display: inline-flex; align-items: center; justify-content: center;
      width: 28px; height: 28px; padding: 0; border-radius: 7px; cursor: grab; font-size: 16px;
      border: 1px solid rgba(214, 178, 114, 0.26);
      background: rgba(255, 248, 232, 0.08);
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      touch-action: none; -webkit-tap-highlight-color: transparent;
    }
    .aw-mb-stk-btn:hover { background: rgba(214, 178, 114, 0.24); border-color: #fde4af; transform: scale(1.08); }
    .aw-mb-fav-wrap {
      position: relative; display: inline-flex; align-items: center; justify-content: center;
      width: 34px; height: 34px; border-radius: 7px; padding: 2px;
      border: 1px solid rgba(214, 178, 114, 0.32); background: rgba(255, 248, 232, 0.08);
      cursor: grab;
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      touch-action: none; -webkit-tap-highlight-color: transparent;
    }
    .aw-mb-fav-wrap:hover { border-color: #fde4af; transform: scale(1.06); }
    .aw-mb-fav-img { width: 100%; height: 100%; object-fit: contain; border-radius: 4px; pointer-events: none; -webkit-user-drag: none; }
    #__aw_mb_drag_proxy__ {
      position: fixed; z-index: 999999; pointer-events: none;
      transform: translate(-50%, -50%);
      opacity: 1 !important; filter: none !important; backdrop-filter: none !important;
      background: transparent !important; mix-blend-mode: normal !important;
      box-shadow: none !important;
    }
    .aw-mb-fav-del {
      position: absolute; top: -5px; right: -5px; width: 14px; height: 14px; padding: 0; border-radius: 50%;
      border: 1px solid rgba(214, 178, 114, 0.6); background: rgba(28, 20, 14, 0.92); color: #fde6ba;
      font-size: 9px; line-height: 1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
    }
    .aw-mb-fav-del:hover { background: #a2322d; color: #fff; }
    .aw-mb-custom-emoji {
      flex: 1; min-width: 140px; padding: 3px 8px; border-radius: 7px; font-size: 11px; font-family: inherit;
      border: 1px solid rgba(214, 178, 114, 0.4);
      background: rgba(255, 250, 240, 0.10); color: #fff8ea; outline: none;
    }
    .aw-mb-colordot {
      width: 14px; height: 14px; border-radius: 50%; cursor: pointer; padding: 0;
      border: 1.5px solid rgba(255, 255, 255, 0.45);
    }
    .aw-mb-colordot--on {
      border-color: #fde6ba; transform: scale(1.2); box-shadow: 0 0 0 1px #fde6ba;
    }
    /* Hardcover Stitched Leather Book Jacket */
    .aw-mb-jacket {
      position: relative; flex: 1; min-height: 0;
      display: flex; flex-direction: column;
      padding: 10px 12px 11px;
      border-radius: 12px;
      background: linear-gradient(148deg, #64422a, #472e1c 52%, #593923);
      border: 1.5px solid rgba(214, 172, 102, 0.56);
      box-shadow:
        0 20px 50px rgba(0, 0, 0, 0.46),
        inset 0 0 0 1px rgba(255, 232, 186, 0.14);
      box-sizing: border-box;
    }
    .aw-mb-jacket::before {
      content: ""; position: absolute; inset: 4px; border-radius: 9px;
      border: 1px dashed rgba(232, 194, 128, 0.34);
      pointer-events: none;
    }
    .aw-mb-ribbon {
      position: absolute; bottom: -14px; left: calc(50% - 11px); width: 22px; height: 26px; z-index: 8;
      background: linear-gradient(180deg, #a83530, #6c1f1c);
      clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%);
      box-shadow: 0 3px 8px rgba(0, 0, 0, 0.42);
      pointer-events: auto;
      cursor: grab;
      touch-action: none;
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      -webkit-tap-highlight-color: transparent;
    }
    .aw-mb-ribbon::before {
      content: ""; position: absolute; top: 5px; left: 5px; right: 5px; height: 2px;
      border-radius: 2px;
      background: rgba(255, 226, 172, 0.72);
      box-shadow: 0 4px 0 rgba(255, 226, 172, 0.55);
      pointer-events: none;
    }
    .aw-mb-ribbon::after {
      content: ""; position: absolute; inset: -14px -20px;
      pointer-events: auto;
    }
    .aw-mb-ribbon:active,
    .aw-mb-desk--dragging .aw-mb-ribbon {
      cursor: grabbing;
    }
    /* Dual-Page Stacked Paper Spread */
    .aw-mb-spread {
      position: relative; z-index: 2; flex: 1; min-height: 0;
      display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      border-radius: 6px; overflow: hidden;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif));
      background: var(--aw-mb-page-bg, #f3e5c7);
      color: var(--aw-mb-ink, #2d2013);
      border: 1px solid rgba(90, 62, 32, 0.42);
      box-shadow:
        -4px 0 0 -1px rgba(232, 218, 190, 0.92),
        -7px 1px 0 -2px rgba(204, 186, 152, 0.85),
        4px 0 0 -1px rgba(232, 218, 190, 0.92),
        7px 1px 0 -2px rgba(204, 186, 152, 0.85),
        0 4px 14px rgba(0, 0, 0, 0.25);
    }
    .aw-mb-spine {
      position: absolute; top: 0; bottom: 0; left: 50%; width: 24px; transform: translateX(-50%);
      pointer-events: none; z-index: 3;
      background: linear-gradient(90deg, rgba(45, 28, 14, 0), rgba(38, 22, 10, 0.14) 44%, rgba(20, 11, 4, 0.24) 50%, rgba(38, 22, 10, 0.12) 56%, rgba(45, 28, 14, 0));
    }
    .aw-mb-page {
      position: relative; min-height: 0; display: flex; flex-direction: column;
      padding: 15px 20px 28px; overflow: hidden; box-sizing: border-box;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif));
      background-color: var(--aw-mb-page-bg, #f3e5c7);
      color: var(--aw-mb-ink, #2d2013);
    }
    .aw-mb-tex--rough_parchment .aw-mb-page, .aw-mb-page.aw-mb-tex--rough_parchment {
      background-image: ${PARCHMENT_GRAIN_BG}, radial-gradient(ellipse at center, transparent 58%, rgba(154, 112, 58, 0.12) 100%);
    }
    .aw-mb-tex--eye_cream .aw-mb-page, .aw-mb-page.aw-mb-tex--eye_cream {
      background-image: none;
    }
    .aw-mb-tex--linen_ivory .aw-mb-page, .aw-mb-page.aw-mb-tex--linen_ivory {
      background-image: ${LINEN_WEAVE_BG};
    }
    .aw-mb-tex--night_ink .aw-mb-page, .aw-mb-page.aw-mb-tex--night_ink {
      background-image: radial-gradient(ellipse at center, rgba(255, 220, 165, 0.03), rgba(0, 0, 0, 0.14) 100%);
    }
    .aw-mb-page--left { padding-right: 22px; }
    .aw-mb-page--right { padding-left: 22px; }
    .aw-mb-page-origin {
      position: relative; z-index: 2;
      display: inline-flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      margin-bottom: 4px; padding: 2px 7px; border-radius: 6px;
      font-size: 10.5px; font-weight: 700;
      color: var(--aw-mb-accent, #8f652c);
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 11%, transparent);
      border-left: 2.5px solid var(--aw-mb-accent, #8f652c);
    }
    .aw-mb-inbox-drawer {
      position: relative; z-index: 4;
      margin-top: 6px; padding: 6px 8px; border-radius: 7px;
      border: 1px dashed var(--aw-mb-accent, #8f652c);
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 8%, var(--aw-mb-page-bg, #f7eed6));
      max-height: 155px; overflow-y: auto;
      display: flex; flex-direction: column; gap: 4px; font-size: 10.5px;
    }
    .aw-mb-inbox-item {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding: 3px 2px;
      border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-border, rgba(130, 96, 52, 0.35)) 60%, transparent);
    }
    .aw-mb-page-head {
      position: relative; z-index: 2;
      display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      padding-bottom: 5px;
      border-bottom: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.42));
    }
    .aw-mb-page-title {
      display: inline-flex; align-items: center; gap: 6px; font-weight: 800; font-size: 13.5px;
      color: var(--aw-mb-ink, #2d2013);
    }
    .aw-mb-pill {
      padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 700;
      color: var(--aw-mb-accent, #8f652c);
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 12%, transparent);
    }
    .aw-mb-stamp {
      position: relative; z-index: 2;
      margin-top: 5px; display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      font-size: 10.5px; color: var(--aw-mb-muted, #70583d);
    }
    .aw-mb-tools {
      position: relative; z-index: 2;
      margin-top: 5px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
    }
    .aw-mb-action-link {
      padding: 1px 6px; border-radius: 4px; font-size: 10px; cursor: pointer; font-family: inherit;
      border: none; border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-accent, #8f652c) 60%, transparent);
      background: transparent;
      color: var(--aw-mb-accent, #8f652c);
    }
    .aw-mb-action-link:hover {
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 12%, transparent);
    }
    .aw-mb-action-link--share {
      font-weight: 700;
      border-bottom-color: var(--aw-mb-accent, #8f652c);
    }
    .aw-mb-action-link--armed {
      background: var(--aw-mb-accent, #8f652c);
      color: #fffaf0;
      border-bottom: none;
      border-radius: 999px;
      padding: 2px 8px;
      font-weight: 700;
    }
    .aw-mb-action-link--armed:hover {
      background: var(--aw-mb-accent, #8f652c);
      opacity: 0.92;
    }
    .aw-mb-share-box {
      position: relative; z-index: 25;
      margin-top: 6px; padding: 9px 10px; border-radius: 8px;
      border: 1.5px solid var(--aw-mb-accent, #8f652c);
      background: var(--aw-mb-page-bg, #f7eed6);
      box-shadow: 0 10px 26px rgba(24, 16, 8, 0.28);
      display: flex; flex-direction: column; gap: 6px;
    }
    .aw-mb-share-armed-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      padding: 4px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 700;
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 15%, transparent);
      color: var(--aw-mb-ink, #2d2013);
    }
    .aw-mb-share-btns {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
    }
    .aw-mb-share-note {
      font-size: 10px; line-height: 1.5;
      color: var(--aw-mb-muted, #70583d);
    }
    /* Strict borderless dashed textarea overriding all SillyTavern defaults */
    #__aw_memo_book__ textarea.aw-mb-paper,
    #__aw_memo_book__ textarea.aw-mb-paper:hover,
    #__aw_memo_book__ textarea.aw-mb-paper:focus,
    #__aw_memo_book__ textarea.aw-mb-paper:focus-visible {
      position: relative; z-index: 2;
      flex: 1; min-height: 0; width: 100%; margin-top: 4px; padding: 0 2px !important;
      border: none !important; border-width: 0 !important; border-radius: 0 !important;
      outline: none !important; box-shadow: none !important; resize: none !important;
      -webkit-appearance: none !important; appearance: none !important;
      box-sizing: border-box;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif)) !important;
      font-size: var(--aw-mb-font-size, 14px) !important; line-height: var(--aw-mb-line-h, 28px) !important;
      color: var(--aw-mb-ink, #2d2013) !important;
      background-color: transparent !important;
      background-image: var(--aw-mb-line-bg, ${makeDashedLineBg('%23856842')});
      background-attachment: local;
      overflow-y: auto;
    }
    #__aw_memo_book__ textarea.aw-mb-paper::placeholder {
      color: var(--aw-mb-muted, #70583d);
      opacity: 0.78;
    }
    .aw-mb-index-scroll {
      position: relative; z-index: 2;
      flex: 1; min-height: 0; overflow-y: auto; margin-top: 6px; padding-right: 4px;
      display: flex; flex-direction: column; gap: 2px;
    }
    .aw-mb-group-hdr {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      margin-top: 7px; padding: 3px 4px;
      font-size: 10.5px; font-weight: 800; color: var(--aw-mb-accent, #8f652c);
      border-bottom: 1px solid color-mix(in srgb, var(--aw-mb-accent, #8f652c) 26%, transparent);
    }
    .aw-mb-group-rename-inp {
      flex: 1; min-width: 80px; padding: 1px 6px; font-size: 10.5px; font-family: inherit;
      border: none; border-bottom: 1px dashed var(--aw-mb-accent, #8f652c);
      background: transparent; color: var(--aw-mb-ink, #2d2013); outline: none;
    }
    .aw-mb-index-item {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding: 4px 4px; cursor: pointer; text-align: left; font-family: inherit;
      border: none; border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-border, rgba(130, 96, 52, 0.35)) 70%, transparent);
      background: transparent;
      color: var(--aw-mb-ink, #2d2013); font-size: 11.5px;
    }
    .aw-mb-index-item:hover {
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 8%, transparent);
    }
    .aw-mb-pin-mini {
      background: transparent; border: none; padding: 0 3px; cursor: pointer;
      font-size: 11px; line-height: 1; color: var(--aw-mb-accent, #8f652c); opacity: 0.72;
    }
    .aw-mb-pin-mini--on { opacity: 1; }
    .aw-mb-turn-ear {
      position: absolute; bottom: 6px; z-index: 4;
      padding: 2px 8px; border-radius: 999px; font-size: 10.5px; cursor: pointer; font-family: inherit;
      border: none; border-bottom: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.5));
      background: transparent; color: var(--aw-mb-muted, #70583d);
    }
    .aw-mb-turn-ear:hover { color: var(--aw-mb-accent, #8f652c); }
    .aw-mb-turn-ear--prev { left: 14px; }
    .aw-mb-turn-ear--next { right: 14px; }
    .aw-mb-turn-ear[disabled] { opacity: 0.25; cursor: default; pointer-events: none; }
    .aw-mb-pagenum {
      position: absolute; bottom: 8px; z-index: 4; font-size: 10px; opacity: 0.55; pointer-events: none;
    }
    .aw-mb-page--left .aw-mb-pagenum { right: 18px; }
    .aw-mb-page--right .aw-mb-pagenum { left: 18px; }
    .aw-mb-arch-box {
      position: relative; z-index: 2;
      flex: 1; min-height: 0; width: 100%; margin-top: 6px; padding: 6px 8px;
      border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.45));
      border-radius: 6px; outline: none; resize: none; box-sizing: border-box;
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 6%, transparent);
      color: var(--aw-mb-ink, #2d2013);
      font-family: inherit; font-size: 11px; line-height: 1.55;
    }
    .aw-mb-fname {
      flex: 1; min-width: 110px; padding: 3px 7px; border-radius: 5px; font-size: 11px; font-family: inherit;
      border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.5));
      background: transparent; color: var(--aw-mb-ink, #2d2013); outline: none;
    }
    .aw-mb-btn-solid {
      padding: 4px 10px; border-radius: 999px; font-size: 10.5px; font-weight: 700; cursor: pointer; font-family: inherit;
      border: 1px solid var(--aw-mb-accent, #8f652c);
      background: var(--aw-mb-accent, #8f652c); color: #fffaf0;
    }
    .aw-mb-sync-box {
      margin-top: 6px; padding: 6px 8px; border-radius: 7px; font-size: 10.5px; line-height: 1.5;
      border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.45));
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 7%, transparent);
    }
    /* Stickers & Intuitive Transform Handles (Free Rotate + Corner Resize + Single Remove X) */
    .aw-mb-sticker-layer {
      position: absolute; inset: 0; pointer-events: none; z-index: 6; overflow: visible;
    }
    .aw-mb-sticker {
      position: absolute; transform-origin: center center; pointer-events: auto;
      display: inline-flex; align-items: center; justify-content: center;
      width: max-content; max-width: none; box-sizing: border-box;
      cursor: grab; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      touch-action: none; -webkit-tap-highlight-color: transparent;
      padding: 4px 8px;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif));
    }
    .aw-mb-stk-txt {
      display: block; width: 100%; max-width: 100%; white-space: pre-wrap; word-break: break-word;
      line-height: 1.28; text-align: center; font-weight: 600;
    }
    .aw-mb-sticker img.aw-mb-stk-img {
      display: block; width: 100%; height: 100%; object-fit: fill; pointer-events: none;
      opacity: 1; mix-blend-mode: normal; background: transparent;
      -webkit-user-drag: none; user-select: none; -webkit-user-select: none;
    }
    .aw-mb-stk-ctrlwrap {
      position: absolute; transform-origin: center center; pointer-events: none;
      z-index: 9500 !important;
      display: inline-flex; align-items: center; justify-content: center;
      width: max-content; max-width: none; box-sizing: border-box;
      padding: 4px 8px;
      outline: 1.5px dashed var(--aw-mb-accent, #d8ab62);
      border-radius: 7px;
      background: transparent;
      touch-action: none; -webkit-tap-highlight-color: transparent;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif));
    }
    .aw-mb-stk-mirror {
      visibility: hidden; pointer-events: none;
      display: inline-flex; align-items: center; justify-content: center;
      width: 100%; height: 100%;
    }
    .aw-mb-stk-ctrlwrap .aw-mb-stk-rot-knob,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-del-x,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-resize-grip,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-bar {
      pointer-events: auto;
    }
    .aw-mb-stk-rot-stem {
      position: absolute; top: -15px; left: 50%; width: 1.5px; height: 15px; transform: translateX(-50%);
      background: var(--aw-mb-accent, #d8ab62); pointer-events: none;
    }
    .aw-mb-stk-rot-knob {
      position: absolute; top: -25px; left: 50%; width: 12px; height: 12px; transform: translateX(-50%);
      border-radius: 50%; cursor: grab;
      background: #fff8ea; border: 2px solid var(--aw-mb-accent, #8f652c);
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
    }
    .aw-mb-stk-del-x {
      position: absolute; top: -9px; right: -9px; width: 17px; height: 17px; padding: 0;
      border-radius: 50%; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
      font-size: 10px; line-height: 1; font-weight: 800;
      background: rgba(34, 24, 16, 0.92); color: #fde6ba;
      border: 1px solid rgba(214, 178, 114, 0.65);
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
    }
    .aw-mb-stk-del-x:hover { background: #a2322d; color: #fff; }
    .aw-mb-stk-resize-grip {
      position: absolute; bottom: -8px; right: -8px; width: 16px; height: 16px;
      border-radius: 4px; cursor: nwse-resize; display: inline-flex; align-items: center; justify-content: center;
      font-size: 11px; line-height: 1; font-weight: 700;
      background: rgba(34, 24, 16, 0.88); color: #fde6ba;
      border: 1px solid rgba(214, 178, 114, 0.55);
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.32);
    }
    .aw-mb-stk-bar {
      position: absolute; top: calc(100% + 12px); left: 50%; transform: translateX(-50%); z-index: 12;
      display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border-radius: 999px;
      background: rgba(34, 24, 16, 0.94); border: 1px solid rgba(214, 178, 114, 0.52);
      color: #fde6ba; font-size: 10px; white-space: nowrap; box-shadow: 0 6px 16px rgba(0, 0, 0, 0.38);
    }
    .aw-mb-stk-bar button {
      background: rgba(255, 248, 224, 0.12); color: #fde6ba; border: none; border-radius: 4px;
      padding: 1px 5px; font-size: 10px; font-weight: 700; cursor: pointer; font-family: inherit;
    }
    .aw-mb-stk-bar button:hover { background: rgba(214, 178, 114, 0.32); }
    .aw-mb-stk-fsinp {
      width: 34px; padding: 1px 2px; border-radius: 4px; text-align: center;
      border: 1px solid rgba(214, 178, 114, 0.45);
      background: rgba(255, 250, 240, 0.12); color: #fde6ba;
      font-size: 10px; font-weight: 700; font-family: inherit; outline: none;
    }
    .aw-mb-stk-fsinp::-webkit-outer-spin-button,
    .aw-mb-stk-fsinp::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
    @media (max-width: 640px) {
      #__aw_memo_book__ { padding: max(10px, env(safe-area-inset-top, 10px)) 10px max(18px, env(safe-area-inset-bottom, 18px)); }
      .aw-mb-desk { width: var(--aw-mb-desk-w, 86vw); height: var(--aw-mb-desk-h, 62vh); max-height: 560px; max-height: calc(100dvh - 36px); max-width: calc(100vw - 20px); }
      .aw-mb-jacket { padding: 7px; }
      .aw-mb-page { padding: 11px 12px 26px; }
      .aw-mb-spread { grid-template-columns: minmax(0, 1fr); }
      .aw-mb-spine { display: none; }
      .aw-mb-page--hidden-sm { display: none; }
      .aw-mb-float-panel { right: 6px; width: calc(100vw - 36px); max-height: min(64vh, 420px); }
      .aw-mb-stk-bar { max-width: calc(100vw - 28px); flex-wrap: wrap; justify-content: center; }
    }
  `;
  if (!prev) (doc.head || doc.documentElement).appendChild(st);
}

function createMemoBookController(host, options) {
  const opts = options || {};
  const MB = {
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
    pollTimer: null
  };

  function estimateShareTextStats(noteText, name, stamp) {
    const body = String(noteText || '').trim();
    const visible = body.replace(/\s+/g, '');
    const charCount = Array.from(visible).length;
    const headerSample = `${String(name || '')}${String(stamp || '')}${body}`;
    let cjk = 0;
    let other = 0;
    for (const ch of Array.from(headerSample)) {
      if (/[\u3000-\u9fff\uff00-\uffef]/.test(ch)) cjk += 1;
      else if (!/\s/.test(ch)) other += 1;
    }
    const textBodyTokens = Math.max(12, Math.ceil(cjk * 1.6 + other * 0.45));
    const totalTextModeTokens = 42 + textBodyTokens;
    const totalImgCompanionTokens = 52 + (body ? textBodyTokens : 0);
    return {
      charCount,
      textBodyTokens,
      totalTextModeTokens,
      totalImgCompanionTokens
    };
  }

  const memoSvc = opts.api?.codex?.memo;
  let selfMemoWriteDepth = 0;
  const callMemoHost = (name, fallback, ...args) => {
    const isWrite = !/^(load|list)/.test(name);
    if (isWrite) selfMemoWriteDepth += 1;
    try {
      return memoSvc && typeof memoSvc[name] === 'function' ? memoSvc[name](...args) : fallback(host, ...args);
    } finally {
      if (isWrite) selfMemoWriteDepth -= 1;
    }
  };
  const callMemoPure = (name, fallback, ...args) => (
    memoSvc && typeof memoSvc[name] === 'function' ? memoSvc[name](...args) : fallback(...args)
  );
  const mb = {
    loadMemoBook: (...args) => callMemoHost('loadMemoBook', loadMemoBook, ...args),
    saveMemoNote: (...args) => callMemoHost('saveMemoNote', saveMemoNote, ...args),
    toggleMemoPin: (...args) => callMemoHost('toggleMemoPin', toggleMemoPin, ...args),
    renameMemoGroup: (...args) => callMemoHost('renameMemoGroup', renameMemoGroup, ...args),
    upsertMemoSticker: (...args) => callMemoHost('upsertMemoSticker', upsertMemoSticker, ...args),
    removeMemoSticker: (...args) => callMemoHost('removeMemoSticker', removeMemoSticker, ...args),
    tearMemoPage: (...args) => callMemoHost('tearMemoPage', tearMemoPage, ...args),
    claimInboxPaper: (...args) => callMemoHost('claimInboxPaper', claimInboxPaper, ...args),
    dismissInboxPaper: (...args) => callMemoHost('dismissInboxPaper', dismissInboxPaper, ...args),
    clearInboxPapers: (...args) => callMemoHost('clearInboxPapers', clearInboxPapers, ...args),
    applyMemoCodexSync: (...args) => callMemoHost('applyMemoCodexSync', applyMemoCodexSync, ...args),
    listMemoVaultSnapshots: (...args) => callMemoHost('listMemoVaultSnapshots', listMemoVaultSnapshots, ...args),
    saveMemoVaultSnapshot: (...args) => callMemoHost('saveMemoVaultSnapshot', saveMemoVaultSnapshot, ...args),
    loadMemoShare: (...args) => callMemoHost('loadMemoShare', loadMemoShare, ...args),
    setMemoShare: (...args) => callMemoHost('setMemoShare', setMemoShare, ...args),
    clearMemoShare: (...args) => callMemoHost('clearMemoShare', clearMemoShare, ...args),
    loadFavoriteMemes: (...args) => callMemoHost('loadFavoriteMemes', loadFavoriteMemes, ...args),
    addFavoriteMeme: (...args) => callMemoHost('addFavoriteMeme', addFavoriteMeme, ...args),
    removeFavoriteMeme: (...args) => callMemoHost('removeFavoriteMeme', removeFavoriteMeme, ...args),
    importMemoDiaryText: (...args) => callMemoHost('importMemoDiaryText', importMemoDiaryText, ...args),
    exportMemoDiaryText: (...args) => callMemoPure('exportMemoDiaryText', exportMemoDiaryText, ...args),
    formatSnapshotTimestamp: (...args) => callMemoPure('formatSnapshotTimestamp', formatSnapshotTimestamp, ...args),
    capturePresentCharacters: (...args) => callMemoPure('capturePresentCharacters', capturePresentCharacters, ...args),
    extractStorySnippetForMemo: (...args) => callMemoPure('extractStorySnippetForMemo', extractStorySnippetForMemo, ...args),
    getTurnKey: (...args) => (
      memoSvc && typeof memoSvc.getTurnKey === 'function'
        ? memoSvc.getTurnKey(...args)
        : (typeof opts.getCurrentTurnKey === 'function' ? opts.getCurrentTurnKey(...args) : '')
    ),
    acknowledgeTurn: (...args) => {
      selfMemoWriteDepth += 1;
      try {
        return memoSvc && typeof memoSvc.acknowledgeTurn === 'function'
          ? memoSvc.acknowledgeTurn(...args)
          : (typeof opts.onAcknowledgeTurn === 'function' ? opts.onAcknowledgeTurn(...args) : undefined);
      } finally {
        selfMemoWriteDepth -= 1;
      }
    }
  };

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

  function getSnapshot() {
    return opts.api?.store?.getSnapshot?.() || (typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null);
  }

  function getIconMode() {
    const p = readSharedPrefs();
    if (typeof p.iconMode === 'string' && p.iconMode) return p.iconMode;
    return typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
  }

  function getBookSize() {
    const p = readSharedPrefs();
    if (p.memoWidthPct != null || p.memoHeightPct != null) {
      return { widthPct: p.memoWidthPct, heightPct: p.memoHeightPct };
    }
    return typeof opts.getBookSize === 'function' ? (opts.getBookSize() || {}) : {};
  }

  function isEnabled() {
    const p = readSharedPrefs();
    if (typeof p.modMemoBook === 'boolean') return p.modMemoBook;
    return typeof opts.getEnabled === 'function' ? Boolean(opts.getEnabled()) : true;
  }

  function getStorage(doc) {
    const win = doc && doc.defaultView;
    try {
      return (host && host.localStorage) || (win && win.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
    } catch (e) {
      return null;
    }
  }

  function normalizePageStyleObj(p) {
    if (!p || typeof p !== 'object') return {};
    const out = {};
    if (MB_FONTS[p.fontId]) out.fontId = p.fontId;
    if (MB_TEXTURES[p.textureId]) out.textureId = p.textureId;
    if (MB_RULINGS[p.rulingId]) out.rulingId = p.rulingId;
    if (isFinite(Number(p.fontSize))) out.fontSize = Math.max(11, Math.min(26, Math.round(Number(p.fontSize))));
    if (typeof p.customFontName === 'string') out.customFontName = p.customFontName.slice(0, 80);
    if (typeof p.customFontSrc === 'string') out.customFontSrc = p.customFontSrc.slice(0, 1800000);
    if (typeof p.customBgSrc === 'string') out.customBgSrc = p.customBgSrc.slice(0, 600000);
    if (p.customBgMode === 'veil' || p.customBgMode === 'clear' || p.customBgMode === 'tile') out.customBgMode = p.customBgMode;
    return out;
  }

  function loadBookPrefs(doc) {
    if (MB.prefsLoaded) return;
    MB.prefsLoaded = true;
    const st = getStorage(doc);
    if (!st) return;
    try {
      const raw = st.getItem(MB_PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && MB_FONTS[p.fontId]) MB.fontId = p.fontId;
        if (p && MB_TEXTURES[p.textureId]) MB.textureId = p.textureId;
        if (p && MB_RULINGS[p.rulingId]) MB.rulingId = p.rulingId;
        if (p && isFinite(Number(p.fontSize))) MB.fontSize = Math.max(11, Math.min(26, Math.round(Number(p.fontSize))));
        if (p && typeof p.customFontName === 'string') MB.customFontName = p.customFontName.slice(0, 80);
        if (p && typeof p.customFontSrc === 'string') MB.customFontSrc = p.customFontSrc.slice(0, 1800000);
        if (p && typeof p.customBgSrc === 'string') MB.customBgSrc = p.customBgSrc.slice(0, 600000);
        if (p && (p.customBgMode === 'veil' || p.customBgMode === 'clear' || p.customBgMode === 'tile')) MB.customBgMode = p.customBgMode;
        if (p && p.pageStyles && typeof p.pageStyles === 'object') {
          const ps = {};
          Object.keys(p.pageStyles).forEach(k => {
            const norm = normalizePageStyleObj(p.pageStyles[k]);
            if (Object.keys(norm).length) ps[k] = norm;
          });
          MB.pageStyles = ps;
        }
      }
    } catch (e) { /* ignore */ }
  }

  function saveBookPrefs(doc) {
    const st = getStorage(doc);
    if (!st) return;
    const payload = {
      fontId: MB.fontId,
      textureId: MB.textureId,
      rulingId: MB.rulingId,
      fontSize: MB.fontSize,
      customFontName: MB.customFontName,
      customFontSrc: MB.customFontSrc,
      customBgSrc: MB.customBgSrc,
      customBgMode: MB.customBgMode,
      pageStyles: MB.pageStyles || {}
    };
    try {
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
    const base = getGlobalStyleObj();
    const ov = (pageKey && pageKey !== '__global__' && MB.pageStyles && MB.pageStyles[pageKey]) || null;
    if (!ov) return Object.assign(base, { hasCustom: false });
    return Object.assign(base, ov, { hasCustom: Object.keys(ov).length > 0 });
  }

  function getStyleScopeContext(leftPage, rightPage, doc) {
    const leftKey = leftPage ? (leftPage.kind === 'index' ? '__index__' : leftPage.name) : '__blank_left__';
    const leftLabel = leftPage ? (leftPage.kind === 'index' ? '扉页' : leftPage.name) : '左留白页';
    const rightKey = rightPage ? rightPage.name : '__blank_right__';
    const rightLabel = rightPage ? rightPage.name : '右留白页';
    const Win = (doc && doc.defaultView) || host;
    const isNarrow = Boolean(Win && Win.innerWidth && Win.innerWidth <= 640);

    let activeSide = MB.styleScope;
    if (activeSide === 'current') {
      if (isNarrow) activeSide = MB.mobilePageOffset === 0 ? 'left' : 'right';
      else if (MB.focusTermName && MB.focusTermName === leftKey) activeSide = 'left';
      else activeSide = rightPage ? 'right' : 'left';
    }
    const targetKey = activeSide === 'global' ? '__global__' : (activeSide === 'left' ? leftKey : rightKey);
    const targetLabel = activeSide === 'global' ? '全本通用' : (activeSide === 'left' ? leftLabel : rightLabel);
    return {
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
    const clean = String(hex || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{6}$/i.test(clean)) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return `rgba(243, 229, 199, ${alpha})`;
  }

  function getActiveFontStack(stOpt) {
    const st = stOpt || getGlobalStyleObj();
    const base = (MB_FONTS[st.fontId] || MB_FONTS.serif).stack;
    if (st.customFontName) {
      const safeName = st.customFontName.replace(/["'\\;]/g, '');
      return `"${safeName}", ${base}`;
    }
    return base;
  }

  function syncCustomFontTag(doc, styleListOpt) {
    if (!doc || !doc.head) return;
    const list = Array.isArray(styleListOpt) && styleListOpt.length ? styleListOpt : [getGlobalStyleObj()];
    const cssLinks = [];
    const faceRules = [];
    const seen = new Set();
    list.forEach(st => {
      if (!st || !st.customFontSrc) return;
      const sig = `${st.customFontName}|${st.customFontSrc}`;
      if (seen.has(sig)) return;
      seen.add(sig);
      if (/^https?:\/\/.+\.css/i.test(st.customFontSrc)) {
        cssLinks.push(st.customFontSrc);
      } else if (st.customFontName && /^(?:data:|https?:\/\/|\/)/i.test(st.customFontSrc)) {
        const safeFam = st.customFontName.replace(/["'\\;]/g, '');
        const safeUrl = st.customFontSrc.replace(/["'\\]/g, '');
        faceRules.push(`@font-face { font-family: "${safeFam}"; src: url("${safeUrl}"); font-display: swap; }`);
      }
    });

    const oldStyle = doc.getElementById('__aw_mb_custom_font__');
    const oldLink = doc.getElementById('__aw_mb_custom_font_css__');
    if (cssLinks.length) {
      const lnk = oldLink || doc.createElement('link');
      lnk.id = '__aw_mb_custom_font_css__';
      lnk.rel = 'stylesheet';
      lnk.href = cssLinks[0];
      if (!oldLink) doc.head.appendChild(lnk);
    } else if (oldLink && oldLink.remove) {
      oldLink.remove();
    }
    if (faceRules.length) {
      const stEl = oldStyle || doc.createElement('style');
      stEl.id = '__aw_mb_custom_font__';
      stEl.textContent = faceRules.join('\n');
      if (!oldStyle) doc.head.appendChild(stEl);
    } else if (oldStyle && oldStyle.remove) {
      oldStyle.remove();
    }
  }

  function findHostDoc() {
    const wins = [];
    const seen = new Set();
    const pushW = w => { try { if (w && !seen.has(w)) { seen.add(w); wins.push(w); } } catch (e) { /* ignore */ } };
    try { if (host.top) pushW(host.top); } catch (e) { /* ignore */ }
    pushW(host);
    for (let i = 0; i < wins.length && i < 20; i++) {
      let fr = null;
      try { fr = wins[i].frames; } catch (e) { continue; }
      if (!fr) continue;
      for (let k = 0; k < fr.length && k < 20; k++) pushW(fr[k]);
    }
    for (const w of wins) {
      let d = null;
      try { d = w.document; } catch (e) { continue; }
      if (!d) continue;
      try {
        if (d.querySelector('#leftSendForm') || d.querySelector('#rightSendForm') || d.querySelector('#chat')) {
          return d;
        }
      } catch (e) { /* ignore */ }
    }
    for (const w of wins) {
      try { if (w.document && w.document.body) return w.document; } catch (e) { /* ignore */ }
    }
    return host.document || null;
  }

  function syncThemeTo(el, doc) {
    if (!el || !doc) return;
    syncThemeVariablesTo(el, typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : doc, host);
  }

  function applyBookTypographyAndPaper(el, doc, styleOpt, allStylesOpt) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
    const st = styleOpt || getGlobalStyleObj();
    syncCustomFontTag(doc || MB.doc, allStylesOpt || [st]);
    const t = MB_TEXTURES[st.textureId] || MB_TEXTURES.rough_parchment;
    const fs = Math.max(11, Math.min(26, Math.round(Number(st.fontSize) || 14)));
    const lh = Math.max(22, Math.round(fs * 2));
    el.style.setProperty('--aw-mb-font', getActiveFontStack(st));
    el.style.setProperty('--aw-mb-font-size', `${fs}px`);
    el.style.setProperty('--aw-mb-line-h', `${lh}px`);
    el.style.setProperty('--aw-mb-page-bg', t.pageBg);
    el.style.setProperty('--aw-mb-ink', t.ink);
    el.style.setProperty('--aw-mb-muted', t.muted);
    el.style.setProperty('--aw-mb-accent', t.accent);
    el.style.setProperty('--aw-mb-border', t.border);
    el.style.setProperty('--aw-mb-line-bg', makePageRulingBg(st.rulingId || 'dashed', t.lineStroke, lh));
  }

  function buildPageInlineStyle(pageKey) {
    const st = resolvePageStyle(pageKey);
    const t = MB_TEXTURES[st.textureId] || MB_TEXTURES.rough_parchment;
    const fs = Math.max(11, Math.min(26, Math.round(Number(st.fontSize) || 14)));
    const lh = Math.max(22, Math.round(fs * 2));
    const vars = [
      `--aw-mb-font:${getActiveFontStack(st)}`,
      `--aw-mb-font-size:${fs}px`,
      `--aw-mb-line-h:${lh}px`,
      `--aw-mb-page-bg:${t.pageBg}`,
      `--aw-mb-ink:${t.ink}`,
      `--aw-mb-muted:${t.muted}`,
      `--aw-mb-accent:${t.accent}`,
      `--aw-mb-border:${t.border}`,
      `--aw-mb-line-bg:${makePageRulingBg(st.rulingId || 'dashed', t.lineStroke, lh)}`
    ];
    if (st.customBgSrc) {
      const safeBg = String(st.customBgSrc).replace(/["'\\]/g, '');
      const alpha = st.customBgMode === 'clear' ? 0.56 : (st.customBgMode === 'tile' ? 0.62 : 0.80);
      const veil = hexToRgba(t.pageBg, alpha);
      vars.push(`background-image:linear-gradient(to bottom,${veil},${veil}),url("${safeBg}")`);
      if (st.customBgMode === 'tile') {
        vars.push('background-repeat:repeat', 'background-size:220px auto', 'background-position:top left');
      } else {
        vars.push('background-repeat:no-repeat', 'background-size:cover', 'background-position:center center');
      }
    }
    return { st, texCls: `aw-mb-tex--${t.id}`, styleAttr: vars.join(';') };
  }

  function syncChatBarShareBadge(btn) {
    if (!btn) return;
    const active = mb.loadMemoShare();
    const armed = Boolean(active && active.active && active.name);
    const purple = !armed && Boolean(MB.hasPurpleGlow);
    const st = armed ? 'armed' : (purple ? 'purple' : 'idle');
    const cls = armed
      ? 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item aw-ext-memo-item--armed'
      : (purple ? 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item aw-ext-memo-item--purple' : 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item');
    if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('class', cls);
      btn.setAttribute('data-aw-state', st);
      btn.setAttribute(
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
      : (purple ? '<span class="aw-ext-memo-tag aw-ext-memo-tag--new">新纸页</span>' : '');
    btn.innerHTML = `<span>手账本</span>${tagHtml}`;
  }

  function ensureChatBarBtn() {
    const doc = MB.doc;
    if (!doc) return;
    const extMenu = doc.querySelector ? doc.querySelector('#extensionsMenu') : null;
    let btn = MB.chatBtn && MB.chatBtn.isConnected ? MB.chatBtn : doc.getElementById('__aw_chat_memo_btn__');
    // Always remove legacy leftSendForm / rightSendForm button so mobile muscle memory stays clean
    if (btn && extMenu && btn.parentElement && btn.parentElement !== extMenu) {
      try { if (typeof btn.remove === 'function') btn.remove(); } catch (e) { /* ignore */ }
      btn = null;
      MB.chatBtn = null;
    }
    if (!isEnabled() || !extMenu) {
      if (btn && btn.style) btn.style.display = 'none';
      return;
    }
    if (!btn) {
      btn = doc.createElement('div');
      btn.id = '__aw_chat_memo_btn__';
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.setAttribute('data-aw-ignore', '1');
      }
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        try {
          if (extMenu.style) extMenu.style.display = 'none';
          const wandBtn = doc.querySelector && doc.querySelector('#extensionsMenuButton');
          if (wandBtn && wandBtn.classList && wandBtn.classList.contains('active') && typeof wandBtn.click === 'function') {
            wandBtn.click();
          }
        } catch (e) { /* ignore */ }
        if (MB.open) {
          closeBook();
          return;
        }
        const active = mb.loadMemoShare();
        openBook(active && active.active && active.name ? active.name : '');
      };
      extMenu.appendChild(btn);
    }
    syncChatBarShareBadge(btn);
    if (btn.style) btn.style.display = 'flex';
    MB.chatBtn = btn;
  }

  function getBookPages() {
    const codex = getWeatherCodex();
    const memo = mb.loadMemoBook(codex);
    const cat = getWeatherCatalog();
    const byName = (cat && cat.byName) || {};

    const names = memo.order.slice();
    if (MB.focusTermName && !names.includes(MB.focusTermName)) {
      names.push(MB.focusTermName);
    }

    const pages = names.map(name => {
      const rec = memo.entries[name] || { name, firstAt: '', region: '', note: '', pinned: false, groupId: '' };
      const catEntry = byName[name] || null;
      const originTitle = (memo.groups && rec.groupId && memo.groups[rec.groupId] && memo.groups[rec.groupId].name)
        || rec.originTitle
        || '';
      return {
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
    });

    const filteredIdx = pages.filter(p => !MB.onlyAnnotated || Boolean(String(p.note || '').trim()));
    return {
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
      clearTimeout(MB.saveTimer);
      MB.saveTimer = null;
    }
    if (!MB.bookModal) return;
    const areas = MB.bookModal.querySelectorAll ? MB.bookModal.querySelectorAll('textarea[data-aw-mb-name]') : [];
    const cat = getWeatherCatalog();
    const snap = getSnapshot();
    const fallbackWhen = snap && snap.time ? mb.formatSnapshotTimestamp(snap.time) : '';
    const fallbackReg = (snap && snap.currentRegion && snap.currentRegion.shortName) || '';
    areas.forEach(ta => {
      const nm = ta.getAttribute('data-aw-mb-name');
      if (!nm || ta._awDirty !== true) return;
      ta._awDirty = false;
      const catEntry = cat && cat.byName && cat.byName[nm];
      mb.saveMemoNote(nm, ta.value || '', {
        tier: (catEntry && catEntry.tier) || '',
        iconKey: (catEntry && catEntry.iconKey) || 'celestial',
        firstAt: fallbackWhen,
        region: fallbackReg
      });
    });
    const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '';
    if (saveLbl) mb.saveMemoVaultSnapshot(saveLbl, mb.loadMemoBook());
  }

  function buildSceneDraft(phenomName, kind) {
    const snap = getSnapshot();
    const statData = typeof opts.getStatData === 'function' ? opts.getStatData() : {};
    const aiTexts = typeof opts.getAiTexts === 'function' ? opts.getAiTexts() : [];

    const when = snap && snap.time ? mb.formatSnapshotTimestamp(snap.time) : '';
    const where = (snap && snap.currentRegion && snap.currentRegion.shortName) || '阿斯塔利亚';
    const chars = mb.capturePresentCharacters(statData, aiTexts);
    const snippet = mb.extractStorySnippetForMemo(aiTexts, phenomName);

    if (kind === 'chars') {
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
    const lines = [];
    lines.push(`日期：${[when, where].filter(Boolean).join(' · ') || where}`);
    if (chars.summaryText) lines.push(`在场：${chars.summaryText}`);
    else lines.push('在场：');
    if (snippet) lines.push(snippet);
    else lines.push('');
    lines.push(`—— 记于 ${where}`);
    return lines.join('\n');
  }

  function renderStickersForTarget(stickers, targetKey, favMapOpt) {
    const list = (stickers || []).filter(s => s && s.target === targetKey)
      .slice()
      .sort((a, b) => (Number(a.zIndex) || 10) - (Number(b.zIndex) || 10));
    if (!list.length) return '';
    const favMap = favMapOpt || {};
    let selCtrlHtml = '';
    const itemsHtml = list.map(s => {
      const isSel = MB.selectedStickerId === s.id;
      const resolvedSrc = s.src || (s.favId && favMap[s.favId]) || '';
      const isImg = s.kind === 'image' && Boolean(resolvedSrc);
      const isText = s.kind === 'text';
      const hasBoxW = isFinite(Number(s.boxW)) && Number(s.boxW) > 0;
      const hasBoxH = isFinite(Number(s.boxH)) && Number(s.boxH) > 0;
      const baseZ = isFinite(Number(s.zIndex)) ? Number(s.zIndex) : 10;
      let dimStyle = '';
      if (isImg) {
        dimStyle = `width:${s.size}px;${hasBoxH ? `height:${s.boxH}px;` : ''}`;
      } else {
        const wCss = hasBoxW ? `width:${s.boxW}px;` : 'max-width:440px;';
        const hCss = hasBoxH ? `min-height:${s.boxH}px;` : '';
        dimStyle = `${wCss}${hCss}font-size:${s.size}px;${s.color ? `color:${escMb(s.color)};` : ''}`;
      }
      const posTrans = `left:${s.xPct}%;top:${s.yPct}%;${dimStyle}transform:translate(-50%,-50%) rotate(${s.rot}deg);`;
      // Keep the sticker content strictly at its true user zIndex (never pull selected content above foreground layers!)
      const styleStr = `${posTrans}z-index:${baseZ};`;
      const stkIconKey = (!isImg && !isText)
        ? (s.iconKey || MB_STICKER_LABEL_TO_ICON[s.label] || ((UI_ICON_PATHS[s.emoji] || SVG_PATHS[s.emoji]) ? s.emoji : ''))
        : '';
      const stkRenderHtml = stkIconKey
        ? renderUiIcon(stkIconKey, Number(s.size) || 28, { color: s.color || 'currentColor' })
        : escMb(s.emoji);
      const bodyHtml = isImg
        ? `<img class="aw-mb-stk-img" src="${escMb(resolvedSrc)}" alt="${escMb(s.label || '贴图')}" draggable="false">`
        : (isText ? `<span class="aw-mb-stk-txt">${escMb(s.emoji)}</span>` : `<span class="aw-mb-stk-svg" data-aw-mb-svg-key="${escMb(stkIconKey)}">${stkRenderHtml}</span>`);
      if (isSel) {
        const colorBtns = (isText || Boolean(stkIconKey))
          ? MB_TEXT_COLORS.map(c => `<button type="button" class="aw-mb-colordot${s.color === c.id ? ' aw-mb-colordot--on' : ''}" style="background:${c.id}" data-aw-mb-stkrecolor="${escMb(s.id)}:${c.id}" title="直接换色：${c.label}"></button>`).join('') +
            `<input type="color" value="${escMb(/^#[0-9a-f]{6}$/i.test(String(s.color || '')) ? s.color : '#2d2013')}" data-aw-mb-stkcolpick="${escMb(s.id)}" title="自选任意颜色" style="width:18px;height:16px;padding:0;border:none;background:transparent;cursor:pointer">`
          : '';
        const stepVal = isImg ? 12 : 2;
        const resetBtn = (hasBoxW || hasBoxH)
          ? `<button type="button" data-aw-mb-stkreset="${escMb(s.id)}" title="还原默认自适应宽高">↺</button>`
          : '';
        const layerBtns = `<button type="button" data-aw-mb-stklayerbtn="${escMb(s.id)}:top" title="置顶到最上层">顶</button><button type="button" data-aw-mb-stklayerbtn="${escMb(s.id)}:up" title="上移一层">▲</button><button type="button" data-aw-mb-stklayerbtn="${escMb(s.id)}:down" title="下移一层">▼</button><button type="button" data-aw-mb-stklayerbtn="${escMb(s.id)}:bottom" title="置底到最下层">底</button>`;
        const selBar = `<span class="aw-mb-stk-bar" data-aw-mb-stkbar="1">${colorBtns}<button type="button" data-aw-mb-stkfs="${escMb(s.id)}:-${stepVal}" title="缩小字号/尺寸">${isImg ? '小-' : 'A-'}</button><input type="number" class="aw-mb-stk-fsinp" min="${isImg ? 24 : 8}" max="${isImg ? 520 : 160}" value="${s.size}" data-aw-mb-stkfsinp="${escMb(s.id)}" title="直接输入数字修改字号/大小"><button type="button" data-aw-mb-stkfs="${escMb(s.id)}:${stepVal}" title="放大字号/尺寸">${isImg ? '大+' : 'A+'}</button>${layerBtns}${resetBtn}</span>`;
        const handles = `<span class="aw-mb-stk-rot-stem"></span><span class="aw-mb-stk-rot-knob" data-aw-mb-stkrot="${escMb(s.id)}" title="按住围绕中心自由旋转（支持倒转）"></span><button type="button" class="aw-mb-stk-del-x" data-aw-mb-stkdel="${escMb(s.id)}" title="撕下贴纸">✕</button><span class="aw-mb-stk-resize-grip" data-aw-mb-stksize="${escMb(s.id)}" title="按住单角自由拉宽、拉高与缩放">↘</span>`;
        const mirrorHtml = isImg
          ? `<span class="aw-mb-stk-mirror"><span style="display:block;width:${s.size}px;${hasBoxH ? `height:${s.boxH}px;` : `height:${s.size}px;`}"></span></span>`
          : `<span class="aw-mb-stk-mirror">${isText ? escMb(s.emoji) : stkRenderHtml}</span>`;
        selCtrlHtml = `<span class="aw-mb-stk-ctrlwrap" data-aw-mb-ctrlfor="${escMb(s.id)}" style="${posTrans}z-index:9500;">${handles}${mirrorHtml}${selBar}</span>`;
      }
      const cls = `aw-mb-sticker${isText ? ' aw-mb-sticker--text' : ''}${isSel ? ' aw-mb-sticker--sel' : ''}`;
      return `<span class="${cls}" data-aw-mb-stkid="${escMb(s.id)}" style="${styleStr}" title="拖拽移动 · 点选后可调图层/旋转/大小">${bodyHtml}</span>`;
    }).join('');
    return `<div class="aw-mb-sticker-layer" data-aw-mb-stklayer="${escMb(targetKey)}">` + itemsHtml + selCtrlHtml + '</div>';
  }

  function renderStyleStepper(key, label, value, width, title = value) {
    const arrow = (direction, glyph, verb) => `<button type="button" data-aw-mb-style-step="${key}:${direction}" aria-label="${verb}${label}" title="${verb}${label}">${glyph}</button>`;
    return `<span class="aw-mb-style-stepper" data-aw-mb-stepper="${key}" role="group" aria-label="${label}" style="--aw-mb-style-value-width:${width}">
      ${arrow(-1, '‹', '上一项')}
      <span class="aw-mb-style-value" title="${escMb(title)}">${escMb(value)}</span>
      ${arrow(1, '›', '下一项')}
    </span>`;
  }

  function renderFloatingPanelHtml(curPhenom, spreadIdx, maxSpread, favList, scopeCtx, importOpen) {
    if (!MB.panelOpen) return '';
    const sc = scopeCtx || { activeSide: 'global', targetKey: '__global__', targetLabel: '全本通用', leftLabel: '左页', rightLabel: '右页', style: getGlobalStyleObj() };
    const st = sc.style || getGlobalStyleObj();
    let tabBody = '';
    if (MB.drawerTab === 'style') {
      const scopeLabel = { left: '左页', right: '右页', global: '全本' }[sc.activeSide];
      const fontLabel = st.customFontName || MB_FONTS[st.fontId].label;
      const customFontUrl = st.customFontSrc || st.customFontName || '';
      const bgModeChips = st.customBgSrc ? [
        { id: 'veil', label: '淡雅垫底' },
        { id: 'clear', label: '轻纱透图' },
        { id: 'tile', label: '平铺纸纹' }
      ].map(m =>
        `<button type="button" class="aw-mb-chip${st.customBgMode === m.id ? ' aw-mb-chip--on' : ''}" data-aw-mb-bgmode="${m.id}">${m.label}</button>`
      ).join('') : '';

      tabBody = `<div class="aw-mb-style-row" data-aw-mb-style-row="1">
          ${renderStyleStepper('scope', '生效范围', scopeLabel, '24px', sc.targetLabel)}
          ${renderStyleStepper('font', '字体', fontLabel, '48px')}
          ${renderStyleStepper('size', '字号', `${st.fontSize}px`, '28px')}
          ${renderStyleStepper('ruling', '纸页格式', MB_RULINGS[st.rulingId].label, '48px')}
          ${renderStyleStepper('texture', '纸纹配色', MB_TEXTURES[st.textureId].label, '58px')}
          <button type="button" class="aw-mb-chip" data-aw-mb-act="toggle-style-import" aria-controls="__aw_mb_style_import__" aria-expanded="${Boolean(importOpen)}">导入 ${importOpen ? '▴' : '▾'}</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="style-apply-all" title="将此刻选定样式一键应用到全本所有纸页">同步全本</button>
          ${(sc.targetKey !== '__global__' && st.hasCustom) ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="style-reset-page" title="清除本页独立样式，恢复跟随全本默认">重置本页</button>' : ''}
        </div>
        <div class="aw-mb-style-import" id="__aw_mb_style_import__" data-aw-mb-style-import="1"${importOpen ? '' : ' hidden'}>
          <div class="aw-mb-drawer-row">
            <input type="text" class="aw-mb-custom-emoji" data-aw-mb-cfont-inp="1" aria-label="字体名称或 CSS 链接" value="${escMb(customFontUrl)}" placeholder="系统字体名或字体 CSS 链接…">
            <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="apply-cfont">套用字体</button>
            <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-cfont-file" title="导入本地 .ttf / .otf / .woff2 字体文件">上传字体</button>
            ${customFontUrl ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="clear-cfont">↺ 还原字体</button>' : ''}
          </div>
          <div class="aw-mb-drawer-row">
            <input type="text" class="aw-mb-custom-emoji" data-aw-mb-cbg-inp="1" aria-label="底图或纸纹链接" value="${escMb(st.customBgSrc && !st.customBgSrc.startsWith('data:') ? st.customBgSrc : '')}" placeholder="底图或平铺纸纹 URL…">
            <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="apply-cbg">套用底图</button>
            <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-cbg-file">上传图片</button>
            ${bgModeChips}
            ${st.customBgSrc ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="clear-cbg">✕ 清除底图</button>' : ''}
          </div>
        </div>`;
    } else if (MB.drawerTab === 'stickers') {
      const cats = Object.keys(MB_STICKER_PACKS);
      const favCount = (favList && favList.length) || 0;
      const catTabs = cats.map(k =>
        `<button type="button" class="aw-mb-chip${MB.stickerCat === k ? ' aw-mb-chip--on' : ''}" data-aw-mb-stkcat="${escMb(k)}">${escMb(MB_STICKER_PACKS[k].label)}</button>`
      ).join('') + `<button type="button" class="aw-mb-chip${MB.stickerCat === 'fav' ? ' aw-mb-chip--on' : ''}" data-aw-mb-stkcat="fav">常用表情(${favCount})</button>`;
      const targets = [
        { id: 'auto', label: '当前页' },
        { id: 'left', label: '左页' },
        { id: 'right', label: '右页' },
        { id: 'desk', label: '皮壳边' }
      ].map(tg =>
        `<button type="button" class="aw-mb-chip${MB.stickerTargetPref === tg.id ? ' aw-mb-chip--on' : ''}" data-aw-mb-stktgt="${tg.id}">${tg.label}</button>`
      ).join('');

      let itemsHtml = '';
      if (MB.stickerCat === 'fav') {
        itemsHtml = favCount
          ? favList.map(fv => `<span class="aw-mb-fav-wrap" data-aw-mb-usefav="${escMb(fv.id)}" title="${escMb(fv.label)}（点击或按住拖进书页）"><img class="aw-mb-fav-img" draggable="false" style="pointer-events:none" src="${escMb(fv.src)}" alt="${escMb(fv.label)}"><button type="button" class="aw-mb-fav-del" data-aw-mb-delfav="${escMb(fv.id)}" title="从常用库移除">×</button></span>`).join('')
          : '<span style="opacity:0.72;font-size:10.5px">尚未收藏常用表情：点下方「上传常用表情」可跨存档永久收藏；只需贴一次请点「上传临时贴图」或直接 Ctrl+V。</span>';
      } else {
        const curCat = MB_STICKER_PACKS[MB.stickerCat] || MB_STICKER_PACKS.wiki;
        itemsHtml = curCat.items.map(it =>
          `<button type="button" class="aw-mb-stk-btn" data-aw-mb-addstk="${escMb(it.emoji)}:${escMb(it.label)}" title="${escMb(it.label)}（点击贴上或直接按住拖到书页）">${it.iconKey ? renderUiIcon(it.iconKey, 18) : renderWeatherIcon(it.iconKey || 'magic', 'svg', 18)}</button>`
        ).join('');
      }

      const colorDots = MB_TEXT_COLORS.map(c =>
        `<button type="button" class="aw-mb-colordot${MB.customTextColor === c.id ? ' aw-mb-colordot--on' : ''}" style="background:${c.id}" data-aw-mb-txtcol="${c.id}" title="手写便签字色：${c.label}"></button>`
      ).join('');
      tabBody = `<div class="aw-mb-drawer-row" style="justify-content:space-between">
          <span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap">${catTabs}</span>
          <span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap"><span style="opacity:0.75">贴至：</span>${targets}</span>
        </div>
        <div class="aw-mb-drawer-row">${itemsHtml}</div>
        <div class="aw-mb-drawer-row">
          <input type="text" class="aw-mb-custom-emoji" data-aw-mb-customemoji="1" placeholder="写短句/颜文字，或 Ctrl+V 临时贴图/贴图网址…">
          <span style="display:inline-flex;align-items:center;gap:4px">${colorDots}</span>
          <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="add-custom-emoji">＋ 贴上</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-temp-img" title="从手机相册或电脑选取图片作为一次性临时贴图贴到当前页（不加入常用库）">相册/上传临时贴图</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-stk-img" title="从手机相册或电脑选取图片并永久加入「常用表情」库，跨存档全局可用">相册/上传常用表情</button>
        </div>
        <div style="font-size:10px;opacity:0.74;line-height:1.4">提示：手机端可直接在弹出面板点选「图库/相册」选图；点选或上传后自动贴在空白书页区，按住贴纸或拖曳入页时工具栏会半透明让路。</div>`;
    }

    return `<div class="aw-mb-float-panel${MB.drawerTab === 'style' && !MB.archiveMode ? ' aw-mb-float-panel--style' : ''}" data-aw-mb-panel="1">
      <div class="aw-mb-drawer-row" style="justify-content:space-between">
        <span style="font-weight:700;color:#fde6ba">✦ 手账随身工具 · 第 ${spreadIdx + 1}/${maxSpread + 1} 跨页</span>
        <span style="display:inline-flex;gap:5px;flex-wrap:wrap">
          ${curPhenom ? `<button type="button" class="aw-mb-top-btn" data-aw-mb-act="add-cur">＋ 记「${escMb(curPhenom)}」</button>` : ''}
          <button type="button" class="aw-mb-top-btn ${MB.drawerTab === 'stickers' && !MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="tab-stickers">贴纸/插图</button>
          <button type="button" class="aw-mb-top-btn ${MB.drawerTab === 'style' && !MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="tab-style">Aa 字体/纸纹</button>
          <button type="button" class="aw-mb-top-btn ${MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="toggle-archive">提取/同步</button>
          <button type="button" class="aw-mb-top-btn" data-aw-mb-act="go-index">扉页</button>
          <button type="button" class="aw-mb-top-btn" data-aw-mb-act="tuck-panel">收起 ▴</button>
        </span>
      </div>
      ${MB.archiveMode ? '' : tabBody}
    </div>`;
  }

  function renderArchiveSpreadHtml(memo) {
    const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '阿斯塔利亚存档';
    const defaultFname = `${sanitizeFilename(saveLbl)}的天象日记.txt`;
    const exportedText = mb.exportMemoDiaryText(memo, saveLbl, { host, includeImages: MB.exportIncludeImages });
    const syncVal = MB.importSyncChoice === null ? Boolean(memo.syncCodex) : Boolean(MB.importSyncChoice);
    const vaults = mb.listMemoVaultSnapshots().slice(0, 4);
    const vaultRows = vaults.map((v, idx) => {
      const dt = v.updatedAt ? new Date(v.updatedAt).toISOString().slice(5, 16).replace('T', ' ') : '';
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px;font-size:10px">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">▪ ${escMb(v.saveLabel)}（${v.noteCount}篇/${v.stickerCount}贴 · ${dt}）</span>
        <button type="button" class="aw-mb-action-link" data-aw-mb-vault="${idx}">一键捞回</button>
      </div>`;
    }).join('');

    const leftHtml = `<div class="aw-mb-page aw-mb-page--left">
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">✦ 提取本存档《天象日记》</span>
        <span class="aw-mb-pill">${memo.order.length} 页 · ${(memo.stickers || []).length} 贴纸</span>
      </div>
      <div style="margin-top:6px;display:flex;align-items:center;gap:6px;font-size:10.5px">
        <span style="opacity:0.75;flex-shrink:0">文件名：</span>
        <input type="text" class="aw-mb-fname" data-aw-mb-fname="1" value="${escMb(defaultFname)}">
      </div>
      <label style="margin-top:5px;display:inline-flex;align-items:center;gap:5px;font-size:10px;opacity:0.84;cursor:pointer">
        <input type="checkbox" ${MB.exportIncludeImages ? 'checked' : ''} data-aw-mb-expimg="1">
        <span>内嵌表情包图片编码（跨设备备份时勾选；同机换档可不勾，文本干净无乱码）</span>
      </label>
      <textarea class="aw-mb-arch-box" readonly data-aw-mb-exp="1">${escMb(exportedText)}</textarea>
      <div style="margin-top:7px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <button type="button" class="aw-mb-btn-solid" data-aw-mb-act="dl-txt">导出日记文档 (.txt)</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="copy-txt">复制全文</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="go-index">‹ 返回手札</button>
      </div>
      ${MB.archiveMsg ? `<div style="margin-top:4px;font-size:10.5px;color:var(--aw-mb-accent,#8f652c)">${escMb(MB.archiveMsg)}</div>` : ''}
    </div>`;

    const rightHtml = `<div class="aw-mb-page aw-mb-page--right">
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">✦ 跨存档同步导入 / 防炸档保险箱</span>
        <span class="aw-mb-pill">自动归入分区</span>
      </div>
      <div style="margin-top:5px;display:flex;align-items:center;gap:6px;font-size:10.5px">
        <span style="opacity:0.78;flex-shrink:0">导入分区名：</span>
        <input type="text" class="aw-mb-fname" data-aw-mb-impgrp="1" value="${escMb(MB.importGroupDraft)}" placeholder="自动读取档案名，例如《我的吟游诗人的旅程》">
      </div>
      <div class="aw-mb-sync-box">
        <div style="font-weight:700;margin-bottom:2px">✦ 导入后，如何判定大图鉴收录状态？</div>
        <label style="display:flex;align-items:center;gap:5px;cursor:pointer">
          <input type="radio" name="aw_mb_imp_sync" value="keep" ${!syncVal ? 'checked' : ''} data-aw-mb-impsync="false">
          <span><b>保持新旅程神秘感（??? 未收录）</b>：仅留在手札回味</span>
        </label>
        <label style="display:flex;align-items:center;gap:5px;cursor:pointer;margin-top:2px">
          <input type="radio" name="aw_mb_imp_sync" value="sync" ${syncVal ? 'checked' : ''} data-aw-mb-impsync="true">
          <span><b>同步点亮图鉴（判定已收录）</b>：直接点亮手札条目</span>
        </label>
      </div>
      <textarea class="aw-mb-arch-box" data-aw-mb-imp="1" placeholder="粘贴此前导出的天象日记全文（支持 .txt / .md / .json，或在下方选择文件）…"></textarea>
      <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <button type="button" class="aw-mb-btn-solid" data-aw-mb-act="run-import">✦ 合并同步至当前手札</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="pick-file">选择文件导入</button>
      </div>
      ${vaultRows ? `<div class="aw-mb-sync-box" style="margin-top:6px"><div style="font-weight:700">✦ 本机防炸档保险箱（旧档炸了也能直接捞回）：</div>${vaultRows}</div>` : ''}
    </div>`;

    return leftHtml + rightHtml;
  }

  function renderIndexItemRow(it, iconMode) {
    const hasNote = Boolean(String(it.note || '').trim());
    const crossTag = it.crossSave ? '<span style="font-size:9.5px;opacity:0.72;margin-left:4px">[跨档]</span>' : '';
    return `<div class="aw-mb-index-item" data-aw-mb-row="${escMb(it.name)}">
      <button type="button" style="flex:1;min-width:0;display:inline-flex;align-items:center;gap:5px;background:transparent;border:none;padding:0;color:inherit;font-family:inherit;font-size:inherit;cursor:pointer;text-align:left;overflow:hidden" data-aw-mb-jump="${escMb(it.name)}">
        ${renderWeatherIcon(it.iconKey, iconMode, 13)}
        <b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escMb(it.name)}</b>${crossTag}
      </button>
      <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">
        <span style="font-size:10px;opacity:0.72">${hasNote ? '✎ 已题' : '· 留白'}</span>
        <button type="button" class="aw-mb-pin-mini${it.pinned ? ' aw-mb-pin-mini--on' : ''}" data-aw-mb-pin="${escMb(it.name)}" title="${it.pinned ? '取消置顶' : '置顶此条记忆'}">${it.pinned ? '✦' : '☆'}</button>
      </span>
    </div>`;
  }

  function renderPageHtml(page, side, pageNum, optsPage) {
    const iconMode = getIconMode();
    const isLeft = side === 'left';
    const canPrev = optsPage.spreadIdx > 0;
    const canNext = optsPage.spreadIdx < optsPage.maxSpread;
    const smHidden = optsPage.isMobileActive ? '' : ' aw-mb-page--hidden-sm';
    const stickers = optsPage.stickers || [];

    if (!page) {
      const blankKey = `__blank_${side}__`;
      const blankMeta = buildPageInlineStyle(blankKey);
      return `<div class="aw-mb-page aw-mb-page--${side} ${blankMeta.texCls}${smHidden}" style="${escMb(blankMeta.styleAttr)}" data-aw-mb-drop="${blankKey}">
        ${renderStickersForTarget(stickers, blankKey, optsPage.favMap)}
        <div class="aw-mb-page-head"><span class="aw-mb-page-title" style="opacity:0.58">✦ 留白日记页</span></div>
        <div style="flex:1;display:flex;align-items:center;justify-content:center;text-align:center;opacity:0.55;font-size:11.5px;padding:18px;line-height:1.9">
          故事的书页仍敞开着，<br>下一次遇见新天象或导入过往记忆时，<br>这一页会为你写满回忆。
        </div>
        ${!isLeft ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--next" data-aw-mb-nav="next" ${canNext ? '' : 'disabled'}>下一页 ›</button>` : ''}
        <span class="aw-mb-pagenum">P.${pageNum}</span>
      </div>`;
    }

    if (page.kind === 'index') {
      const idxMeta = buildPageInlineStyle('__index__');
      const groups = (page.memo && page.memo.groups) || {};
      const entries = page.indexEntries || [];
      const pinnedList = entries.filter(e => e.pinned);
      const localList = entries.filter(e => !e.groupId || !groups[e.groupId]);
      const groupedMap = {};
      entries.forEach(e => {
        if (e.groupId && groups[e.groupId]) {
          if (!groupedMap[e.groupId]) groupedMap[e.groupId] = [];
          groupedMap[e.groupId].push(e);
        }
      });

      const sections = [];
      if (pinnedList.length) {
        sections.push(`<div class="aw-mb-group-hdr"><span>✦ 置顶珍藏 (${pinnedList.length})</span></div>`);
        sections.push(pinnedList.map(it => renderIndexItemRow(it, iconMode)).join(''));
      }
      if (localList.length) {
        if (pinnedList.length || Object.keys(groupedMap).length) {
          sections.push(`<div class="aw-mb-group-hdr"><span>本档见闻 (${localList.length})</span></div>`);
        }
        sections.push(localList.map(it => renderIndexItemRow(it, iconMode)).join(''));
      }
      Object.keys(groupedMap).forEach(gid => {
        const grp = groups[gid];
        const items = groupedMap[gid];
        if (MB.editingGroupId === gid) {
          sections.push(`<div class="aw-mb-group-hdr">
            <span>分组</span>
            <input type="text" class="aw-mb-group-rename-inp" data-aw-mb-grpnameinp="${escMb(gid)}" value="${escMb(grp.name)}">
            <button type="button" class="aw-mb-action-link" data-aw-mb-grpsave="${escMb(gid)}">保存</button>
          </div>`);
        } else {
          sections.push(`<div class="aw-mb-group-hdr">
            <span>分组 ${escMb(grp.name)} (${items.length})</span>
            <button type="button" class="aw-mb-action-link" data-aw-mb-grpedit="${escMb(gid)}" title="自定义分区名称">✎ 改名</button>
          </div>`);
        }
        sections.push(items.map(it => renderIndexItemRow(it, iconMode)).join(''));
      });

      const rowsHtml = sections.join('') || '<div style="opacity:0.6;font-size:11px;padding:12px">尚无记录。剧情遇见天象会自动生成专属页，也可以点右上角「⚙ 工具」新增天象页或同步旧存档～</div>';
      const syncOn = Boolean(page.memo && page.memo.syncCodex);
      const anyShare = optsPage.activeShare && optsPage.activeShare.active ? optsPage.activeShare : null;
      const inboxList = Array.isArray(page.memo && page.memo.inbox) ? page.memo.inbox : [];
      const inboxHtml = (MB.inboxOpen)
        ? `<div class="aw-mb-inbox-drawer" data-aw-mb-inboxdrawer="1">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:700">
              <span>重复触发纸页收容筐（图鉴已有条目不直接发页）</span>
              ${inboxList.length ? '<button type="button" class="aw-mb-action-link" data-aw-mb-act="clear-inbox" title="一键销毁所有囤积空白纸页">清空纸库</button>' : ''}
            </div>
            ${inboxList.length
              ? inboxList.map(ib => `<div class="aw-mb-inbox-item" data-aw-mb-inboxid="${escMb(ib.id)}">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${escMb(ib.name)}</b> <span style="opacity:0.72">(${[escStamp(ib.firstAt), escMb(ib.region)].filter(Boolean).join(' · ') || '重复邂逅'})</span></span>
                  <span style="display:inline-flex;gap:5px;flex-shrink:0">
                    <button type="button" class="aw-mb-action-link" data-aw-mb-claiminbox="${escMb(ib.id)}" title="取一张写进手账">取页</button>
                    <button type="button" class="aw-mb-action-link" data-aw-mb-dropinbox="${escMb(ib.id)}" title="撕毁这张重复触发纸页">销毁</button>
                  </span>
                </div>`).join('')
              : '<div style="opacity:0.68;padding:3px 0">当前没有待领取的重复天象纸页。</div>'}
          </div>`
        : '';

      return `<div class="aw-mb-page aw-mb-page--left ${idxMeta.texCls}${smHidden}" style="${escMb(idxMeta.styleAttr)}" data-aw-mb-drop="__index__">
        ${renderStickersForTarget(stickers, '__index__', optsPage.favMap)}
        <div class="aw-mb-page-head">
          <span class="aw-mb-page-title">✦ 扉页 · 天象回忆录</span>
          <span class="aw-mb-pill" style="color:#f5e6c8;text-shadow:0 1px 2px rgba(0,0,0,.55)">已写 ${page.totalAnnotated}/${page.totalCollected}</span>
        </div>
        <div class="aw-mb-stamp">
          <button type="button" class="aw-mb-action-link" data-aw-mb-act="toggle-codex-sync" title="切换是否将手札记录同步点亮到大图鉴">
            ${syncOn ? '图鉴联动：已同步点亮' : '图鉴联动：保持未收录'}
          </button>
          <span style="display:inline-flex;align-items:center;gap:6px">
            <button type="button" class="aw-mb-action-link ${inboxList.length ? 'aw-mb-action-link--share' : ''}" data-aw-mb-act="toggle-inbox" title="查看已收录天象再次触发时收容进来的纸页，可自由取页或销毁">纸页收容(${inboxList.length})</button>
            <button type="button" class="aw-mb-action-link" data-aw-mb-act="toggle-filter">${MB.onlyAnnotated ? '查看全部' : '仅看已写'}</button>
          </span>
        </div>
        ${inboxHtml}
        ${anyShare ? `<div class="aw-mb-share-armed-bar" style="margin-top:5px" data-aw-mb-idxshare="1">
          <span>✓ 下轮递出：「${escMb(anyShare.name)}」（${anyShare.mode === 'image' ? '快照+文字' : '纯文字'}）</span>
          <span style="display:inline-flex;gap:5px">
            <button type="button" class="aw-mb-action-link" data-aw-mb-jump="${escMb(anyShare.name)}">查看页</button>
            <button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${escMb(anyShare.name)}">取消启用</button>
          </span>
        </div>` : ''}
        <div class="aw-mb-index-scroll">${rowsHtml}</div>
        ${canPrev ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--prev" data-aw-mb-nav="prev">‹ 上一页</button>` : ''}
        <span class="aw-mb-pagenum">扉页</span>
      </div>`;
    }

    const pageMeta = buildPageInlineStyle(page.name);
    const tierLbl = MB_TIER_LABELS[page.tier] || '天象';
    const stampText = [page.firstAt || '旅途拾遗', page.region].filter(Boolean).join(' · ');
    const savedMark = String(page.note || '').trim() ? '✓ 已留存' : '✎ 轻点虚线记下此刻';
    const activeShare = optsPage.activeShare && optsPage.activeShare.active && optsPage.activeShare.name === page.name
      ? optsPage.activeShare
      : null;
    const isShareMenuOpen = MB.shareMenuTerm === page.name;
    const isConfirmTear = MB.confirmTearTerm === page.name;
    const shareStats = estimateShareTextStats(page.note, page.name, stampText);
    const tearCtrlHtml = isConfirmTear
      ? `<span style="display:inline-flex;align-items:center;gap:4px" data-aw-mb-tearbox="${escMb(page.name)}"><button type="button" class="aw-mb-action-link aw-mb-action-link--armed" data-aw-mb-tearconfirm="${escMb(page.name)}">确认撕毁</button><button type="button" class="aw-mb-action-link" data-aw-mb-tearcancel="1">取消</button></span>`
      : `<button type="button" class="aw-mb-action-link" data-aw-mb-tear="${escMb(page.name)}" title="从手账中撕掉并销毁这一页（不会删除大图鉴收录记录）">撕页</button>`;
    return `<div class="aw-mb-page aw-mb-page--${side} ${pageMeta.texCls}${smHidden}" style="${escMb(pageMeta.styleAttr)}" data-aw-mb-drop="${escMb(page.name)}">
      ${renderStickersForTarget(stickers, page.name, optsPage.favMap)}
      ${page.originTitle ? `<div class="aw-mb-page-origin" data-aw-mb-origin="${escMb(page.name)}"><span>溯源 · ${escMb(page.originTitle)}</span>${page.crossSave ? '<span class="aw-mb-pill">跨档回忆</span>' : ''}</div>` : ''}
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">${renderWeatherIcon(page.iconKey, iconMode, 15)}<span>${escMb(page.name)}</span>${(!page.originTitle && page.crossSave) ? '<span class="aw-mb-pill">跨档回忆</span>' : ''}</span>
        <span style="display:inline-flex;align-items:center;gap:4px">
          <button type="button" class="aw-mb-action-link" data-aw-mb-pin="${escMb(page.name)}" title="${page.pinned ? '从置顶区移出' : '置顶到扉页收藏区'}">${page.pinned ? '★ 已置顶' : '☆ 置顶'}</button>
          ${tearCtrlHtml}
          <span class="aw-mb-pill">${escMb(tierLbl)}</span>
        </span>
      </div>
      <div class="aw-mb-stamp">
        <span>★ ${escStamp(stampText)}${pageMeta.st.hasCustom ? ' <span class="aw-mb-pill" title="该页拥有独立纸页/字体/底图设置">✦ 独立纸页</span>' : ''}</span>
        <span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">
          ${activeShare ? `<span class="aw-mb-pill" data-aw-mb-sharestatus="${escMb(page.name)}">✓ 已启用递送(${activeShare.mode === 'image' ? '快照+文字' : '纯文字'})</span><button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${escMb(page.name)}">取消启用</button>` : ''}
          <span data-aw-mb-saved="${escMb(page.name)}" style="opacity:0.74">${savedMark}</span>
        </span>
      </div>
      <div class="aw-mb-tools">
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="draft:${escMb(page.name)}" title="一键生成含日期、在场人物与正文摘录的日记模板">✦ 一键拾取本轮记忆</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="chars:${escMb(page.name)}" title="从角色管理器导入此刻在场角色与心绪">＋ 在场人物</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="snippet:${escMb(page.name)}" title="摘录当前正文里的对话或环境独白">＋ 正文独白</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="stamp:${escMb(page.name)}" title="在文末落款当前年份日期与地点">＋ 落款</button>
        <button type="button" class="aw-mb-action-link ${activeShare ? 'aw-mb-action-link--armed' : 'aw-mb-action-link--share'}" data-aw-mb-sharemenu="${escMb(page.name)}" title="${activeShare ? '当前已启用下轮递送，点击可切换模式或取消启用' : '将这一页手账在下一轮对话递给正文角色看'}">${activeShare ? `✓ 已启用(${activeShare.mode === 'image' ? '快照+文字' : '纯文字'})` : '✦ 递给角色看'}</button>
      </div>
      ${isShareMenuOpen ? `<div class="aw-mb-share-box" data-aw-mb-sharebox="${escMb(page.name)}">
        ${activeShare ? `<div class="aw-mb-share-armed-bar">
          <span>✓ 本页已启用下轮递送（${activeShare.mode === 'image' ? '快照+文字对照' : '纯文字'}，重复点只覆盖不叠加）</span>
          <button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${escMb(page.name)}">✕ 取消启用</button>
        </div>` : ''}
        <div class="aw-mb-share-btns">
          <button type="button" class="aw-mb-btn-solid" data-aw-mb-sharetext="${escMb(page.name)}">${activeShare && activeShare.mode === 'text' ? '更新文字递送' : '仅传这页文字'}（${shareStats.charCount}字 · 约${shareStats.totalTextModeTokens} Tokens）</button>
          <button type="button" class="aw-mb-action-link aw-mb-action-link--share" data-aw-mb-shareimg="${escMb(page.name)}">${activeShare && activeShare.mode === 'image' ? '重拍快照+文字' : '拍这页快照+文字给AI看'}</button>
          <button type="button" class="aw-mb-action-link" data-aw-mb-shareclose="1">收起</button>
        </div>
        <div class="aw-mb-share-note">动态估算：本页手写共 <b>${shareStats.charCount} 字</b> — <b>纯文字</b>本轮约耗 <b>${shareStats.totalTextModeTokens} Tokens</b>（静默后置，不占输入框）；<b>拍快照+附文字</b>会同时把整页表情拼贴截成 PNG 挂进发图栏（图片约 260~990 Tokens）并附带文字原文（+${shareStats.totalImgCompanionTokens} Tokens，防止贴图/贴纸挡住文字让 AI 看不清）；两者发完本轮均自动卸下。<br><i>（记得在故事里铺垫一下翻开手账递过去哦~）</i></div>
      </div>` : ''}
      <textarea class="aw-mb-paper" data-aw-mb-name="${escMb(page.name)}" placeholder="第一行可写日期与在场同行，慢慢写下这一刻的故事、心事或拾取本轮剧情……">${escMb(page.note)}</textarea>
      ${isLeft
        ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--prev" data-aw-mb-nav="prev" ${canPrev ? '' : 'disabled'}>‹ 上一页</button>`
        : `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--next" data-aw-mb-nav="next" ${canNext ? '' : 'disabled'}>下一页 ›</button>`}
      <span class="aw-mb-pagenum">P.${pageNum}</span>
    </div>`;
  }

  function triggerDownloadFile(filename, content, mimeType) {
    const doc = MB.doc;
    if (!doc || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return false;
    }
    try {
      const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename || '天象日记.txt';
      a.style.display = 'none';
      (doc.body || doc.documentElement).appendChild(a);
      if (typeof a.click === 'function') a.click();
      setTimeout(() => {
        try { if (a.remove) a.remove(); URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
      }, 400);
      return true;
    } catch (e) {
      return false;
    }
  }

  function wrapCanvasLines(ctx, text, maxWidth) {
    const out = [];
    const paras = String(text || '').replace(/\r\n/g, '\n').split('\n');
    for (const para of paras) {
      if (!para) { out.push(''); continue; }
      let line = '';
      for (const ch of Array.from(para)) {
        const next = line + ch;
        if (line && ctx.measureText(next).width > maxWidth) {
          out.push(line);
          line = ch;
        } else {
          line = next;
        }
      }
      if (line) out.push(line);
    }
    return out;
  }

  function loadCanvasStickerImage(doc, src) {
    return new Promise(resolve => {
      const Win = (doc && doc.defaultView) || host;
      const ImgCtor = (Win && Win.Image) || (typeof Image !== 'undefined' ? Image : null);
      if (!src || !ImgCtor) { resolve(null); return; }
      let done = false;
      const finish = val => { if (!done) { done = true; resolve(val || null); } };
      const timer = setTimeout(() => finish(null), 1800);
      try {
        const img = new ImgCtor();
        if (!/^data:/i.test(src)) img.crossOrigin = 'anonymous';
        img.onload = () => { clearTimeout(timer); finish(img); };
        img.onerror = () => { clearTimeout(timer); finish(null); };
        img.src = src;
      } catch (e) {
        clearTimeout(timer);
        finish(null);
      }
    });
  }

  function renderMemoPageSnapshotBlob(doc, page, pageStickers, favMap, optsSnap) {
    if (!doc || typeof doc.createElement !== 'function') return Promise.resolve(null);
    let canvas = null;
    try { canvas = doc.createElement('canvas'); } catch (e) { canvas = null; }
    if (!canvas || typeof canvas.getContext !== 'function') return Promise.resolve(null);
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);

    const W = 760;
    const H = 980;
    canvas.width = W;
    canvas.height = H;

    const fontStack = (optsSnap && optsSnap.customFontStack) || (MB_FONTS[(optsSnap && optsSnap.fontId) || MB.fontId] || MB_FONTS.serif).stack;
    const texSpec = MB_TEXTURES[(optsSnap && optsSnap.textureId) || MB.textureId] || MB_TEXTURES.rough_parchment;
    const rulingId = (optsSnap && optsSnap.rulingId) || MB.rulingId || 'dashed';
    const baseFs = Math.max(11, Math.min(26, Math.round(Number((optsSnap && optsSnap.fontSize) || MB.fontSize) || 14)));
    const canvasFs = Math.round(baseFs * 1.72);
    const pageBg = texSpec.pageBg || '#f5ead1';
    const ink = texSpec.ink || '#2d2013';
    const muted = texSpec.muted || '#70583d';
    const accent = texSpec.accent || '#8f652c';
    const bgSrc = (optsSnap && optsSnap.customBgSrc) || MB.customBgSrc || '';
    const bgMode = (optsSnap && optsSnap.customBgMode) || MB.customBgMode || 'veil';

    return loadCanvasStickerImage(doc, bgSrc).then(bgImg => {
      // 1. Paper backdrop + optional custom background/texture image + stitched journal margin
      ctx.fillStyle = pageBg;
      ctx.fillRect(0, 0, W, H);
      if (bgImg && bgImg.width && bgImg.height) {
        try {
          if (bgMode === 'tile') {
            const tw = Math.min(320, bgImg.width);
            const th = Math.round(tw * (bgImg.height / bgImg.width));
            for (let tx = 0; tx < W; tx += tw) {
              for (let ty = 0; ty < H; ty += th) ctx.drawImage(bgImg, tx, ty, tw, th);
            }
          } else {
            const ratio = Math.max(W / bgImg.width, H / bgImg.height);
            const dw = bgImg.width * ratio;
            const dh = bgImg.height * ratio;
            ctx.drawImage(bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
          }
          ctx.fillStyle = hexToRgba(pageBg, bgMode === 'clear' ? 0.56 : (bgMode === 'tile' ? 0.62 : 0.80));
          ctx.fillRect(0, 0, W, H);
        } catch (e) { /* ignore tainted */ }
      }
      ctx.strokeStyle = texSpec.border || 'rgba(130, 96, 52, 0.38)';
      ctx.lineWidth = 2;
      ctx.strokeRect(16, 16, W - 32, H - 32);

      // 2. Page Header
      ctx.fillStyle = ink;
      ctx.font = `700 28px ${fontStack}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      const titleStr = page.originTitle ? `${page.originTitle} · ${page.name || ''}` : `天象手札 · ${page.name || ''}`;
      ctx.fillText(titleStr, 44, 38);

      const tierLbl = MB_TIER_LABELS[page.tier] || '天象';
      const tagStr = page.crossSave ? `${tierLbl} · 跨档回忆` : tierLbl;
      ctx.fillStyle = accent;
      ctx.font = `700 18px ${fontStack}`;
      ctx.textAlign = 'right';
      ctx.fillText(tagStr, W - 44, 44);

      // Sub-stamp row + header divider
      const stampText = [page.firstAt || '旅途拾遗', page.region].filter(Boolean).join(' · ');
      ctx.fillStyle = muted;
      ctx.font = `18px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.fillText(`★ ${decodeStamp(stampText)}`, 44, 82);

      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(44, 118);
      ctx.lineTo(W - 44, 118);
      ctx.stroke();
      ctx.restore();

      // 3. Ruling lines (blank / dashed / solid / grid / dots) + wrapped diary text
      const startY = 142;
      const lineH = Math.max(36, Math.round(canvasFs * 1.85));
      const maxLines = Math.floor((H - 80 - startY) / lineH);
      if (rulingId !== 'blank') {
        ctx.save();
        ctx.strokeStyle = muted;
        ctx.fillStyle = muted;
        ctx.lineWidth = 1;
        if (rulingId === 'grid') {
          const step = Math.max(28, Math.round(lineH * 0.85));
          ctx.globalAlpha = 0.18;
          for (let gx = 44; gx <= W - 44; gx += step) {
            ctx.beginPath(); ctx.moveTo(gx, startY); ctx.lineTo(gx, H - 64); ctx.stroke();
          }
          for (let gy = startY; gy <= H - 64; gy += step) {
            ctx.beginPath(); ctx.moveTo(44, gy); ctx.lineTo(W - 44, gy); ctx.stroke();
          }
        } else if (rulingId === 'dots') {
          const step = Math.max(24, Math.round(lineH * 0.72));
          ctx.globalAlpha = 0.34;
          for (let gx = 48; gx <= W - 44; gx += step) {
            for (let gy = startY + 14; gy <= H - 64; gy += step) {
              ctx.fillRect(gx, gy, 2, 2);
            }
          }
        } else {
          if (rulingId === 'dashed') ctx.setLineDash([6, 6]);
          ctx.globalAlpha = rulingId === 'solid' ? 0.26 : 0.34;
          for (let i = 0; i < maxLines; i++) {
            const ly = startY + (i + 1) * lineH - 6;
            ctx.beginPath();
            ctx.moveTo(44, ly);
            ctx.lineTo(W - 44, ly);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      ctx.fillStyle = ink;
      ctx.font = `${canvasFs}px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      const noteBody = String(page.note || '').trim() || '（本页尚留白，唯将这页手账递于眼前。）';
      const lines = wrapCanvasLines(ctx, noteBody, W - 92);
      for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
        ctx.fillText(lines[i], 46, startY + (i + 1) * lineH - Math.round(lineH * 0.28));
      }

      // 4. Footer
      ctx.fillStyle = muted;
      ctx.font = `16px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.fillText(`阿斯塔利亚 · 旅途手账快照 · P.${(optsSnap && optsSnap.pageNum) || 1}`, 44, H - 36);

      // 5. Render Stickers / Memes on this page in zIndex layer order
      const list = (pageStickers || []).filter(s => s && s.target === page.name)
        .slice()
        .sort((a, b) => (Number(a.zIndex) || 10) - (Number(b.zIndex) || 10));
      return Promise.all(list.map(s => {
        if (s.kind === 'image') {
          const src = s.src || (s.favId && favMap && favMap[s.favId]) || '';
          return loadCanvasStickerImage(doc, src);
        }
        if (s.kind !== 'text') {
          const stkKey = s.iconKey || MB_STICKER_LABEL_TO_ICON[s.label] || ((UI_ICON_PATHS[s.emoji] || SVG_PATHS[s.emoji]) ? s.emoji : '');
          if (stkKey && typeof getStickerSvgDataUrl === 'function') {
            return loadCanvasStickerImage(doc, getStickerSvgDataUrl(stkKey, s.color || ink));
          }
        }
        return Promise.resolve(null);
      })).then(imgs => {
        const scale = W / 440;
        list.forEach((s, idx) => {
          ctx.save();
          ctx.translate(((Number(s.xPct) || 50) / 100) * W, ((Number(s.yPct) || 50) / 100) * H);
          ctx.rotate(((Number(s.rot) || 0) * Math.PI) / 180);
          if (s.kind === 'image' || (s.kind !== 'text' && imgs[idx])) {
            const img = imgs[idx];
            if (img) {
              const baseSz = s.kind === 'image' ? (Number(s.size) || 88) : (Number(s.size) || 28);
              const dw = Math.max(20, Math.round(baseSz * scale));
              const dh = (isFinite(Number(s.boxH)) && Number(s.boxH) > 0)
                ? Math.round(Number(s.boxH) * scale)
                : (img.width ? Math.round(dw * ((img.height || dw) / img.width)) : dw);
              try { ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh); } catch (e) { /* ignore tainted */ }
            }
          } else if (s.kind === 'text') {
            const fsz = Math.max(14, Math.round((Number(s.size) || 20) * scale));
            ctx.font = `600 ${fsz}px ${fontStack}`;
            ctx.fillStyle = s.color || ink;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const wrapW = (isFinite(Number(s.boxW)) && Number(s.boxW) > 0 ? Number(s.boxW) : 360) * scale;
            const tLines = wrapCanvasLines(ctx, String(s.emoji || ''), wrapW);
            const tLh = Math.round(fsz * 1.28);
            const offsetTop = -((tLines.length - 1) * tLh) / 2;
            tLines.forEach((tl, ti) => ctx.fillText(tl, 0, offsetTop + ti * tLh));
          } else {
            const emSz = Math.max(20, Math.round((Number(s.size) || 46) * scale));
            ctx.font = `${emSz}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(s.emoji || ''), 0, 0);
          }
          ctx.restore();
        });

        return new Promise(resolve => {
          try {
            if (typeof canvas.toBlob === 'function') {
              canvas.toBlob(b => resolve(b || null), 'image/png');
            } else {
              resolve(null);
            }
          } catch (e) {
            resolve(null);
          }
        });
      });
    });
  }

  function attachImageBlobToSillyTavern(doc, blob, filename) {
    if (!doc || !blob) return { attachedVia: '', previewUrl: '' };
    const Win = doc.defaultView || host;
    let previewUrl = '';
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(blob);
      }
    } catch (e) { /* ignore */ }

    let attachedVia = '';
    try {
      const FileCtor = (Win && Win.File) || (typeof File !== 'undefined' ? File : null);
      const DtCtor = (Win && Win.DataTransfer) || (typeof DataTransfer !== 'undefined' ? DataTransfer : null);
      if (FileCtor && DtCtor) {
        const file = new FileCtor([blob], filename || 'astaria-memo-page.png', { type: 'image/png' });
        const dt = new DtCtor();
        dt.items.add(file);

        const fileInp = doc.querySelector && doc.querySelector('#file_form_input');
        if (fileInp) {
          try {
            fileInp.files = dt.files;
            const EvCtor = (Win && Win.Event) || (typeof Event !== 'undefined' ? Event : null);
            if (EvCtor && typeof fileInp.dispatchEvent === 'function') {
              fileInp.dispatchEvent(new EvCtor('change', { bubbles: true }));
              attachedVia = 'file_input';
            }
          } catch (e) { /* fallback next */ }
        }

        if (!attachedVia) {
          const sendTa = doc.querySelector && doc.querySelector('#send_textarea');
          const ClipCtor = (Win && Win.ClipboardEvent) || (typeof ClipboardEvent !== 'undefined' ? ClipboardEvent : null);
          if (sendTa && ClipCtor && typeof sendTa.dispatchEvent === 'function') {
            try {
              const pasteEv = new ClipCtor('paste', { bubbles: true, cancelable: true, clipboardData: dt });
              sendTa.dispatchEvent(pasteEv);
              attachedVia = 'textarea_paste';
            } catch (e) { /* ignore */ }
          }
        }
      }
    } catch (e) { /* ignore */ }

    try {
      const nav = (Win && Win.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
      const ClipItemCtor = (Win && Win.ClipboardItem) || (typeof ClipboardItem !== 'undefined' ? ClipboardItem : null);
      if (nav && nav.clipboard && typeof nav.clipboard.write === 'function' && ClipItemCtor) {
        nav.clipboard.write([new ClipItemCtor({ 'image/png': blob })]).catch(() => {});
      }
    } catch (e) { /* ignore */ }

    return { attachedVia, previewUrl };
  }

  function resolveTargetKey(leftPage, rightPage, dropTargetKey) {
    if (dropTargetKey) return dropTargetKey;
    if (MB.stickerTargetPref === 'desk') return 'desk';
    if (MB.stickerTargetPref === 'left') {
      return leftPage ? (leftPage.kind === 'index' ? '__index__' : leftPage.name) : 'desk';
    }
    if (MB.stickerTargetPref === 'right') {
      return rightPage ? rightPage.name : '__blank_right__';
    }
    if (rightPage && rightPage.name) return rightPage.name;
    if (leftPage && leftPage.name) return leftPage.name;
    return '__index__';
  }

  function buildStickerObject(rawInput, optsStk) {
    const o = optsStk || {};
    const targetKey = o.target || '__index__';
    const xPct = isFinite(Number(o.xPct)) ? Number(o.xPct) : 76;
    const yPct = isFinite(Number(o.yPct)) ? Number(o.yPct) : 22;
    const rot = isFinite(Number(o.rot)) ? Number(o.rot) : 0;
    const id = `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    if (o.favId || o.src || /^(?:data:image\/|https?:\/\/)/i.test(String(rawInput || '').trim())) {
      const srcVal = String(o.src || (o.favId ? '' : rawInput) || '').trim();
      return {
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
    const cleanTxt = String(rawInput || '').trim();
    const mappedIconKey = o.iconKey || MB_STICKER_LABEL_TO_ICON[o.label] || ((UI_ICON_PATHS[cleanTxt] || SVG_PATHS[cleanTxt]) ? cleanTxt : '');
    const isText = !mappedIconKey && (Array.from(cleanTxt).length > 3 || /[a-zA-Z0-9\u4e00-\u9fa5]/.test(cleanTxt));
    return {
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
    const doc = MB.doc;
    const win = (doc && doc.defaultView) || host;
    const fp = modal && modal.querySelector ? modal.querySelector('[data-aw-mb-panel]') : null;
    if (MB._clearGhostCleanup) {
      try { MB._clearGhostCleanup(); } catch (e) { /* ignore */ }
      MB._clearGhostCleanup = null;
    }
    if (!fp || !fp.classList) return;
    if (!active) {
      fp.classList.remove('aw-mb-float-panel--ghost');
      return;
    }
    fp.classList.add('aw-mb-float-panel--ghost');
    const clearNow = () => setPanelDragGhost(modal, false);
    const evs = ['dragend', 'drop', 'mouseup', 'touchend', 'touchcancel', 'pointerup', 'pointercancel'];
    if (doc && typeof doc.addEventListener === 'function') {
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
    const sameList = (stickersList || []).filter(s => s && s.target === targetKey);
    const n = sameList.length;
    let minSafeY = MB.panelOpen ? 62 : 24;
    if (MB.panelOpen && modal && modal.querySelector) {
      try {
        const panelEl = modal.querySelector('[data-aw-mb-panel]');
        const dropEl = modal.querySelector(`[data-aw-mb-drop="${targetKey}"]`);
        const pRect = panelEl && typeof panelEl.getBoundingClientRect === 'function' ? panelEl.getBoundingClientRect() : null;
        const hRect = dropEl && typeof dropEl.getBoundingClientRect === 'function' ? dropEl.getBoundingClientRect() : null;
        if (pRect && hRect && hRect.height > 40 && pRect.bottom > hRect.top) {
          const pct = Math.ceil(((pRect.bottom - hRect.top) / hRect.height) * 100) + 8;
          minSafeY = Math.max(58, Math.min(84, pct));
        }
      } catch (e) { /* ignore */ }
    }
    return {
      xPct: Math.max(16, Math.min(84, 74 - (n % 4) * 16)),
      yPct: Math.min(86, minSafeY + Math.floor(n / 4) * 13)
    };
  }

  function wireStickerInteractions(modal, doc) {
    const getPoint = ev => (ev && ev.touches && ev.touches[0]) || ev || {};
    const findStEl = stId => modal.querySelector(`[data-aw-mb-stkid="${stId}"]`);
    const findCtrlEl = stId => modal.querySelector(`[data-aw-mb-ctrlfor="${stId}"]`);

    // 1. Free 360° Rotation Handle (supports upside-down -180°..180°; syncs real sticker + floating control frame)
    modal.querySelectorAll('[data-aw-mb-stkrot]').forEach(knob => {
      const startRot = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.preventDefault) ev.preventDefault();
        const stId = knob.getAttribute('data-aw-mb-stkrot');
        const ctrlEl = findCtrlEl(stId) || knob.parentElement;
        const stEl = findStEl(stId) || ctrlEl;
        if (!stId || !stEl) return;
        const rect = typeof stEl.getBoundingClientRect === 'function' ? stEl.getBoundingClientRect() : null;
        const cx = rect ? rect.left + rect.width / 2 : 0;
        const cy = rect ? rect.top + rect.height / 2 : 0;
        const curMemo = mb.loadMemoBook();
        const found = (curMemo.stickers || []).find(x => x.id === stId);
        let latestRot = found ? (found.rot || 0) : 0;

        const onMove = mv => {
          const pt = getPoint(mv);
          if (!isFinite(pt.clientX) || !isFinite(pt.clientY)) return;
          const deg = Math.round((Math.atan2(pt.clientY - cy, pt.clientX - cx) * 180) / Math.PI + 90);
          const norm = ((deg + 540) % 360) - 180;
          latestRot = norm;
          const tf = `translate(-50%,-50%) rotate(${latestRot}deg)`;
          stEl.style.transform = tf;
          if (ctrlEl && ctrlEl !== stEl) ctrlEl.style.transform = tf;
        };
        const onUp = () => {
          if (typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onUp);
          }
          if (found) mb.upsertMemoSticker(Object.assign({}, found, { rot: latestRot }));
          renderBook();
        };
        if (typeof doc.addEventListener === 'function') {
          doc.addEventListener('mousemove', onMove);
          doc.addEventListener('mouseup', onUp);
          doc.addEventListener('touchmove', onMove);
          doc.addEventListener('touchend', onUp);
        }
      };
      knob.onmousedown = startRot;
      knob.ontouchstart = startRot;
    });

    // 2. Unified Single Corner Resize Handle (↘): stretches width (dx), height (dy), or diagonal scale together
    modal.querySelectorAll('[data-aw-mb-stksize]').forEach(grip => {
      const startResize = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.preventDefault) ev.preventDefault();
        const stId = grip.getAttribute('data-aw-mb-stksize');
        const ctrlEl = findCtrlEl(stId) || grip.parentElement;
        const stEl = findStEl(stId) || ctrlEl;
        if (!stId || !stEl) return;
        const curMemo = mb.loadMemoBook();
        const found = (curMemo.stickers || []).find(x => x.id === stId);
        if (!found) return;
        const pt0 = getPoint(ev);
        const sx = Number(pt0.clientX) || 0;
        const sy = Number(pt0.clientY) || 0;
        const rect = typeof stEl.getBoundingClientRect === 'function' ? stEl.getBoundingClientRect() : null;
        const isImg = found.kind === 'image';
        const isTxt = found.kind === 'text';
        const baseSz = found.size || (isImg ? 88 : 28);
        const baseW = isImg ? (found.size || 88) : (found.boxW > 0 ? found.boxW : Math.round((rect && rect.width) || 180));
        const baseH = found.boxH > 0 ? found.boxH : Math.round((rect && rect.height) || (isImg ? 88 : 54));
        let latestSz = baseSz;
        let latestW = baseW;
        let latestH = baseH;

        const onMove = mv => {
          const pt = getPoint(mv);
          const dx = (Number(pt.clientX) || sx) - sx;
          const dy = (Number(pt.clientY) || sy) - sy;
          if (isImg) {
            latestW = Math.max(24, Math.min(520, Math.round(baseW + dx * 1.8)));
            latestH = Math.max(24, Math.min(520, Math.round(baseH + dy * 1.8)));
            stEl.style.width = `${latestW}px`;
            stEl.style.height = `${latestH}px`;
            if (ctrlEl && ctrlEl !== stEl) {
              ctrlEl.style.width = `${latestW}px`;
              ctrlEl.style.height = `${latestH}px`;
            }
          } else if (isTxt) {
            latestW = Math.max(48, Math.min(560, Math.round(baseW + dx * 1.8)));
            latestH = Math.max(20, Math.min(420, Math.round(baseH + dy * 1.8)));
            stEl.style.width = `${latestW}px`;
            stEl.style.minHeight = `${latestH}px`;
            if (ctrlEl && ctrlEl !== stEl) {
              ctrlEl.style.width = `${latestW}px`;
              ctrlEl.style.minHeight = `${latestH}px`;
            }
          } else {
            latestSz = Math.max(8, Math.min(160, Math.round(baseSz + (dx + dy) * 0.42)));
            stEl.style.fontSize = `${latestSz}px`;
            if (ctrlEl && ctrlEl !== stEl) ctrlEl.style.fontSize = `${latestSz}px`;
          }
        };
        const onUp = () => {
          if (typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onUp);
          }
          const patch = isImg
            ? { size: latestW, boxH: latestH }
            : (isTxt ? { boxW: latestW, boxH: latestH } : { size: latestSz });
          mb.upsertMemoSticker(Object.assign({}, found, patch));
          renderBook();
        };
        if (typeof doc.addEventListener === 'function') {
          doc.addEventListener('mousemove', onMove);
          doc.addEventListener('mouseup', onUp);
          doc.addEventListener('touchmove', onMove);
          doc.addEventListener('touchend', onUp);
        }
      };
      grip.onmousedown = startResize;
      grip.ontouchstart = startResize;
    });

    // 2d. Direct Mini-Toolbar actions for selected sticker (Instant Recolor + A-/A+/Input + Reset)
    modal.querySelectorAll('[data-aw-mb-stkrecolor]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const spec = String(btn.getAttribute('data-aw-mb-stkrecolor') || '');
        const sep = spec.indexOf(':');
        if (sep < 0) return;
        const stId = spec.slice(0, sep);
        const col = spec.slice(sep + 1);
        const found = (mb.loadMemoBook().stickers || []).find(x => x.id === stId);
        if (found) {
          mb.upsertMemoSticker(Object.assign({}, found, { color: col }));
          MB.customTextColor = col;
          renderBook();
        }
      };
    });
    modal.querySelectorAll('[data-aw-mb-stkcolpick]').forEach(inp => {
      inp.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
      inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stId = inp.getAttribute('data-aw-mb-stkcolpick');
        const col = inp.value || '';
        const found = (mb.loadMemoBook().stickers || []).find(x => x.id === stId);
        if (found && col) {
          mb.upsertMemoSticker(Object.assign({}, found, { color: col }));
          renderBook();
        }
      };
    });
    modal.querySelectorAll('[data-aw-mb-stkfs]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const spec = String(btn.getAttribute('data-aw-mb-stkfs') || '');
        const sep = spec.lastIndexOf(':');
        if (sep < 0) return;
        const stId = spec.slice(0, sep);
        const delta = Number(spec.slice(sep + 1)) || 0;
        const found = (mb.loadMemoBook().stickers || []).find(x => x.id === stId);
        if (found && delta) {
          const minSz = found.kind === 'image' ? 24 : 8;
          const maxSz = found.kind === 'image' ? 520 : 160;
          const nextSz = Math.max(minSz, Math.min(maxSz, Math.round((found.size || 20) + delta)));
          mb.upsertMemoSticker(Object.assign({}, found, { size: nextSz }));
          renderBook();
        }
      };
    });
    modal.querySelectorAll('[data-aw-mb-stkfsinp]').forEach(inp => {
      inp.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
      inp.onmousedown = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
      const applyTypedSize = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stId = inp.getAttribute('data-aw-mb-stkfsinp');
        const raw = Number(inp.value);
        const found = (mb.loadMemoBook().stickers || []).find(x => x.id === stId);
        if (found && isFinite(raw) && raw > 0) {
          const minSz = found.kind === 'image' ? 24 : 8;
          const maxSz = found.kind === 'image' ? 520 : 160;
          const nextSz = Math.max(minSz, Math.min(maxSz, Math.round(raw)));
          mb.upsertMemoSticker(Object.assign({}, found, { size: nextSz }));
          renderBook();
        }
      };
      inp.onchange = applyTypedSize;
      inp.onkeydown = ev => {
        if (ev && ev.key === 'Enter') {
          if (ev.preventDefault) ev.preventDefault();
          applyTypedSize(ev);
        }
      };
    });
    modal.querySelectorAll('[data-aw-mb-stkreset]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stId = btn.getAttribute('data-aw-mb-stkreset');
        const found = (mb.loadMemoBook().stickers || []).find(x => x.id === stId);
        if (found) {
          mb.upsertMemoSticker(Object.assign({}, found, { boxW: 0, boxH: 0 }));
          renderBook();
        }
      };
    });

    // 2e. Sticker z-index Layer Ordering (top / up / down / bottom) — always crosses nearest sibling layer!
    modal.querySelectorAll('[data-aw-mb-stklayerbtn]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const spec = String(btn.getAttribute('data-aw-mb-stklayerbtn') || '');
        const sep = spec.lastIndexOf(':');
        if (sep < 0) return;
        const stId = spec.slice(0, sep);
        const dir = spec.slice(sep + 1);
        const allStks = mb.loadMemoBook().stickers || [];
        const found = allStks.find(x => x.id === stId);
        if (!found) return;
        const others = allStks.filter(x => x && x.target === found.target && x.id !== found.id);
        const zVals = others.map(x => Number(x.zIndex) || 10);
        const curZ = Number(found.zIndex) || 10;
        let nextZ = curZ;
        if (dir === 'top') {
          const maxZ = zVals.length ? Math.max(...zVals) : curZ;
          nextZ = Math.min(999, Math.max(curZ + 1, maxZ + 1));
        } else if (dir === 'bottom') {
          const minZ = zVals.length ? Math.min(...zVals) : curZ;
          nextZ = Math.max(1, Math.min(curZ - 1, minZ - 1));
          if (nextZ === 1 && minZ <= 1) {
            others.filter(o => (Number(o.zIndex) || 10) <= 1).forEach(o => {
              mb.upsertMemoSticker(Object.assign({}, o, { zIndex: 2 }));
            });
          }
        } else if (dir === 'up') {
          const higher = zVals.filter(z => z > curZ).sort((a, b) => a - b);
          const equal = zVals.some(z => z === curZ);
          nextZ = equal ? curZ + 1 : (higher.length ? Math.min(999, higher[0] + 1) : curZ + 1);
        } else if (dir === 'down') {
          const lower = zVals.filter(z => z < curZ).sort((a, b) => b - a);
          const equal = zVals.some(z => z === curZ);
          if (equal) {
            if (curZ <= 1) {
              others.filter(o => (Number(o.zIndex) || 10) <= 1).forEach(o => {
                mb.upsertMemoSticker(Object.assign({}, o, { zIndex: 2 }));
              });
              nextZ = 1;
            } else {
              nextZ = curZ - 1;
            }
          } else if (lower.length) {
            nextZ = Math.max(1, lower[0] - 1);
          } else {
            nextZ = Math.max(1, curZ - 1);
          }
        }
        mb.upsertMemoSticker(Object.assign({}, found, { zIndex: nextZ }));
        renderBook();
      };
    });

    // 3. Single Remove X button
    modal.querySelectorAll('[data-aw-mb-stkdel]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stId = btn.getAttribute('data-aw-mb-stkdel');
        if (stId) {
          mb.removeMemoSticker(stId);
          if (MB.selectedStickerId === stId) MB.selectedStickerId = '';
          renderBook();
        }
      };
    });

    // 4. Body drag repositioning (delta-based so edges NEVER teleport/snap back) & click selection
    modal.querySelectorAll('[data-aw-mb-stkid]').forEach(stEl => {
      const startDrag = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.target && ((ev.target.closest && ev.target.closest('[data-aw-mb-stkbar]')) || (ev.target.getAttribute && (ev.target.getAttribute('data-aw-mb-stkrot') || ev.target.getAttribute('data-aw-mb-stksize') || ev.target.getAttribute('data-aw-mb-stkdel'))))) return;
        const stId = stEl.getAttribute('data-aw-mb-stkid');
        if (!stId) return;
        const ctrlEl = findCtrlEl(stId);
        const layer = stEl.parentElement;
        const hostBox = layer && layer.parentElement;
        const rect = hostBox && typeof hostBox.getBoundingClientRect === 'function' ? hostBox.getBoundingClientRect() : null;
        if (!rect || !rect.width || !rect.height) {
          MB.selectedStickerId = MB.selectedStickerId === stId ? '' : stId;
          renderBook();
          return;
        }
        const foundNow = (mb.loadMemoBook().stickers || []).find(x => x.id === stId);
        const origX = foundNow && isFinite(Number(foundNow.xPct)) ? Number(foundNow.xPct) : (parseFloat(stEl.style.left) || 50);
        const origY = foundNow && isFinite(Number(foundNow.yPct)) ? Number(foundNow.yPct) : (parseFloat(stEl.style.top) || 50);
        const pt0 = getPoint(ev);
        const startX = Number(pt0.clientX) || 0;
        const startY = Number(pt0.clientY) || 0;
        let moved = false;
        let latestX = origX;
        let latestY = origY;

        const onMove = mv => {
          const pt = getPoint(mv);
          const dx = (Number(pt.clientX) || startX) - startX;
          const dy = (Number(pt.clientY) || startY) - startY;
          if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
          if (mv && mv.preventDefault) mv.preventDefault();
          if (!moved && MB.panelOpen) {
            setPanelDragGhost(modal, true);
          }
          moved = true;
          latestX = Math.max(2, Math.min(96, origX + (dx / rect.width) * 100));
          latestY = Math.max(2, Math.min(96, origY + (dy / rect.height) * 100));
          stEl.style.left = `${latestX.toFixed(1)}%`;
          stEl.style.top = `${latestY.toFixed(1)}%`;
          if (ctrlEl) {
            ctrlEl.style.left = `${latestX.toFixed(1)}%`;
            ctrlEl.style.top = `${latestY.toFixed(1)}%`;
          }
        };
        const onUp = () => {
          setPanelDragGhost(modal, false);
          if (typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onUp);
            doc.removeEventListener('touchcancel', onUp);
            doc.removeEventListener('pointercancel', onUp);
          }
          if (moved) {
            MB._dragGuardUntil = Date.now() + 180;
            const curMemo = mb.loadMemoBook();
            const found = (curMemo.stickers || []).find(x => x.id === stId);
            if (found) {
              mb.upsertMemoSticker(Object.assign({}, found, { xPct: Number(latestX.toFixed(1)), yPct: Number(latestY.toFixed(1)) }));
            }
            MB.selectedStickerId = stId;
          } else {
            MB.selectedStickerId = MB.selectedStickerId === stId ? '' : stId;
          }
          renderBook();
        };
        if (typeof doc.addEventListener === 'function') {
          doc.addEventListener('mousemove', onMove);
          doc.addEventListener('mouseup', onUp);
          doc.addEventListener('touchmove', onMove, { passive: false });
          doc.addEventListener('touchend', onUp);
          doc.addEventListener('touchcancel', onUp);
          doc.addEventListener('pointercancel', onUp);
        }
      };
      stEl.onmousedown = startDrag;
      stEl.ontouchstart = startDrag;
    });

    // 5. Opaque Custom Pointer Drag-and-Drop from sticker / favorite meme drawer (eliminates Chromium native translucent washout!)
    const removeDragProxy = () => {
      if (!doc || typeof doc.getElementById !== 'function') return;
      const old = doc.getElementById('__aw_mb_drag_proxy__');
      if (old && typeof old.remove === 'function') old.remove();
    };
    const resolveDropTargetAtPoint = (cx, cy) => {
      const zones = Array.from(modal.querySelectorAll('[data-aw-mb-drop]') || []);
      let best = null;
      zones.forEach(z => {
        const zk = z.getAttribute('data-aw-mb-drop') || 'desk';
        const r = typeof z.getBoundingClientRect === 'function' ? z.getBoundingClientRect() : null;
        if (!r || !r.width || !r.height) return;
        if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
          // Prefer inner book pages over outer desk cover
          if (!best || (best.key === 'desk' && zk !== 'desk')) {
            best = { key: zk, rect: r };
          }
        }
      });
      return best;
    };
    const wireDrawerPointerDrag = (btn, kind) => {
      const startDrawerDrag = ev => {
        if (ev && ev.button != null && ev.button !== 0) return;
        if (ev && ev.target && ev.target.getAttribute && ev.target.getAttribute('data-aw-mb-delfav')) return;
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const pt0 = getPoint(ev);
        const startX = Number(pt0.clientX) || 0;
        const startY = Number(pt0.clientY) || 0;
        let moved = false;
        let proxy = null;
        let lastX = startX;
        let lastY = startY;

        const onMove = mv => {
          const pt = getPoint(mv);
          lastX = Number(pt.clientX) || lastX;
          lastY = Number(pt.clientY) || lastY;
          if (!moved && Math.abs(lastX - startX) + Math.abs(lastY - startY) < 5) return;
          if (mv && mv.preventDefault) mv.preventDefault();
          if (!moved) {
            moved = true;
            setPanelDragGhost(modal, true);
            removeDragProxy();
            proxy = doc.createElement('div');
            proxy.id = '__aw_mb_drag_proxy__';
            if (kind === 'fav') {
              const favId = btn.getAttribute('data-aw-mb-usefav') || '';
              const fv = mb.loadFavoriteMemes().find(x => x.id === favId);
              if (fv && fv.src) {
                const im = doc.createElement('img');
                im.src = fv.src;
                im.alt = fv.label || '';
                im.style.cssText = 'display:block;width:68px;height:68px;object-fit:contain;opacity:1;filter:none;mix-blend-mode:normal;background:transparent;';
                proxy.appendChild(im);
              }
            } else {
              const spec = String(btn.getAttribute('data-aw-mb-addstk') || '');
              const sep = spec.indexOf(':');
              const emoji = sep >= 0 ? spec.slice(0, sep) : spec;
              const lbl = sep >= 0 ? spec.slice(sep + 1) : '';
              const dragIconKey = MB_STICKER_LABEL_TO_ICON[lbl] || ((UI_ICON_PATHS[emoji] || SVG_PATHS[emoji]) ? emoji : '');
              if (dragIconKey) {
                proxy.innerHTML = renderUiIcon(dragIconKey, 30, { color: MB.customTextColor || '#2d2013' });
              } else {
                proxy.textContent = emoji;
                proxy.style.fontSize = '30px';
              }
              proxy.style.lineHeight = '1';
            }
            (doc.body || modal).appendChild(proxy);
          }
          if (proxy) {
            proxy.style.left = `${Math.round(lastX)}px`;
            proxy.style.top = `${Math.round(lastY)}px`;
          }
        };
        const onUp = upEv => {
          const ptEnd = getPoint(upEv);
          const endX = isFinite(Number(ptEnd.clientX)) ? Number(ptEnd.clientX) : lastX;
          const endY = isFinite(Number(ptEnd.clientY)) ? Number(ptEnd.clientY) : lastY;
          removeDragProxy();
          setPanelDragGhost(modal, false);
          if (typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onUp);
            doc.removeEventListener('touchcancel', onUp);
            doc.removeEventListener('pointercancel', onUp);
          }
          if (!moved) return;
          MB._dragGuardUntil = Date.now() + 260;
          const hit = resolveDropTargetAtPoint(endX, endY);
          if (!hit) return;
          const xPct = Math.max(5, Math.min(92, Number((((endX - hit.rect.left) / hit.rect.width) * 100).toFixed(1))));
          const yPct = Math.max(5, Math.min(92, Number((((endY - hit.rect.top) / hit.rect.height) * 100).toFixed(1))));
          let st = null;
          if (kind === 'fav') {
            const favId = btn.getAttribute('data-aw-mb-usefav') || '';
            const fv = mb.loadFavoriteMemes().find(x => x.id === favId);
            if (fv) st = buildStickerObject('', { favId: fv.id, label: fv.label, target: hit.key, xPct, yPct });
          } else {
            const spec = String(btn.getAttribute('data-aw-mb-addstk') || '');
            const sep = spec.indexOf(':');
            const emoji = sep >= 0 ? spec.slice(0, sep) : spec;
            const label = sep >= 0 ? spec.slice(sep + 1) : '';
            st = buildStickerObject(emoji, { label, target: hit.key, xPct, yPct });
          }
          if (st) {
            mb.upsertMemoSticker(st);
            MB.selectedStickerId = st.id;
            renderBook();
          }
        };
        if (typeof doc.addEventListener === 'function') {
          doc.addEventListener('mousemove', onMove);
          doc.addEventListener('mouseup', onUp);
          doc.addEventListener('touchmove', onMove, { passive: false });
          doc.addEventListener('touchend', onUp);
          doc.addEventListener('touchcancel', onUp);
          doc.addEventListener('pointercancel', onUp);
        }
      };
      btn.onmousedown = startDrawerDrag;
      btn.ontouchstart = startDrawerDrag;
    };

    modal.querySelectorAll('[data-aw-mb-addstk]').forEach(btn => {
      wireDrawerPointerDrag(btn, 'stk');
      btn.ondragstart = ev => {
        setPanelDragGhost(modal, true);
        if (ev && ev.dataTransfer) {
          ev.dataTransfer.setData('text/plain', 'stk:' + (btn.getAttribute('data-aw-mb-addstk') || ''));
        }
      };
      btn.ondragend = () => setPanelDragGhost(modal, false);
    });
    modal.querySelectorAll('[data-aw-mb-usefav]').forEach(btn => {
      wireDrawerPointerDrag(btn, 'fav');
      btn.ondragstart = ev => {
        setPanelDragGhost(modal, true);
        if (ev && ev.dataTransfer) {
          ev.dataTransfer.setData('text/plain', 'fav:' + (btn.getAttribute('data-aw-mb-usefav') || ''));
        }
      };
      btn.ondragend = () => setPanelDragGhost(modal, false);
    });
    modal.querySelectorAll('[data-aw-mb-drop]').forEach(zone => {
      zone.ondragover = ev => {
        if (ev && ev.preventDefault) ev.preventDefault();
      };
      zone.ondrop = ev => {
        setPanelDragGhost(modal, false);
        if (!ev || !ev.dataTransfer) return;
        const payload = String(ev.dataTransfer.getData('text/plain') || '');
        if (!payload) return;
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        const targetKey = zone.getAttribute('data-aw-mb-drop') || 'desk';
        const rect = typeof zone.getBoundingClientRect === 'function' ? zone.getBoundingClientRect() : null;
        let xPct = 78;
        let yPct = 22;
        if (rect && rect.width && rect.height && isFinite(ev.clientX) && isFinite(ev.clientY)) {
          xPct = Math.max(5, Math.min(92, Number((((ev.clientX - rect.left) / rect.width) * 100).toFixed(1))));
          yPct = Math.max(5, Math.min(92, Number((((ev.clientY - rect.top) / rect.height) * 100).toFixed(1))));
        }
        let st = null;
        if (payload.startsWith('fav:')) {
          const favId = payload.slice(4);
          const fv = mb.loadFavoriteMemes().find(x => x.id === favId);
          if (fv) st = buildStickerObject('', { favId: fv.id, label: fv.label, target: targetKey, xPct, yPct });
        } else {
          const raw = payload.startsWith('stk:') ? payload.slice(4) : payload;
          const sep = raw.indexOf(':');
          const emoji = sep >= 0 ? raw.slice(0, sep) : raw;
          const label = sep >= 0 ? raw.slice(sep + 1) : '';
          st = buildStickerObject(emoji, { label, target: targetKey, xPct, yPct });
        }
        if (st) {
          mb.upsertMemoSticker(st);
          MB.selectedStickerId = st.id;
          renderBook();
        }
      };
    });
  }

  function renderBook() {
    const doc = MB.doc;
    if (!doc) return;
    if (!isEnabled() || !MB.open) {
      setPanelDragGhost(MB.bookModal, false);
      if (MB.bookModal) MB.bookModal.style.display = 'none';
      return;
    }
    loadBookPrefs(doc);
    ensureMemoBookStyles(doc);
    let modal = MB.bookModal && MB.bookModal.isConnected ? MB.bookModal : doc.getElementById('__aw_memo_book__');
    if (modal) setPanelDragGhost(modal, false);
    if (!modal) {
      modal = doc.createElement('div');
      modal.id = '__aw_memo_book__';
      modal.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(modal);
      modal.onclick = ev => {
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return;
        const t = ev && ev.target;
        const isOutside = !t || t === modal || (t.getAttribute && t.getAttribute('data-aw-mb-desk') === '1');
        if (isOutside) closeBook();
      };
    }
    MB.bookModal = modal;
    syncThemeTo(modal, doc);
    if (modal.style && typeof modal.style.setProperty === 'function') {
      const sz = getBookSize();
      if (sz.widthPct > 0) modal.style.setProperty('--aw-mb-desk-w', `${Math.max(55, Math.min(98, Number(sz.widthPct)))}vw`);
      else if (typeof modal.style.removeProperty === 'function') modal.style.removeProperty('--aw-mb-desk-w');
      if (sz.heightPct > 0) modal.style.setProperty('--aw-mb-desk-h', `${Math.max(40, Math.min(94, Number(sz.heightPct)))}vh`);
      else if (typeof modal.style.removeProperty === 'function') modal.style.removeProperty('--aw-mb-desk-h');
    }

    const data = getBookPages();
    const flatPages = [
      { kind: 'index', memo: data.memo, indexEntries: data.indexEntries, totalCollected: data.totalCollected, totalAnnotated: data.totalAnnotated },
      ...data.allPages
    ];
    const maxSpread = Math.max(0, Math.ceil(flatPages.length / 2) - 1);
    if (MB.spreadIdx > maxSpread) MB.spreadIdx = maxSpread;
    if (MB.spreadIdx < 0) MB.spreadIdx = 0;

    const leftIdx = MB.spreadIdx * 2;
    const rightIdx = leftIdx + 1;
    const leftPage = flatPages[leftIdx] || null;
    const rightPage = flatPages[rightIdx] || null;
    const scopeCtx = getStyleScopeContext(leftPage, rightPage, doc);
    applyBookTypographyAndPaper(modal, doc, scopeCtx.style, [
      getGlobalStyleObj(),
      resolvePageStyle(scopeCtx.leftKey),
      resolvePageStyle(scopeCtx.rightKey)
    ]);

    const snap = getSnapshot();
    const curReg = snap && snap.currentRegion;
    const curPhenom = (curReg && curReg.special && curReg.special.name)
      || (snap && snap.localSurprise && snap.localSurprise.name)
      || (curReg && curReg.base && curReg.base.label)
      || '';

    const texClass = `aw-mb-tex--${MB.textureId}`;
    const stickers = (data.memo && data.memo.stickers) || [];
    const favList = mb.loadFavoriteMemes();
    const favMap = {};
    favList.forEach(f => { favMap[f.id] = f.src; });
    const activeShare = mb.loadMemoShare();

    const previousPanel = modal.querySelector('[data-aw-mb-panel]');
    const keepStyleUi = previousPanel && previousPanel.style.display !== 'none' && modal.style.display !== 'none';
    const previousStyleRow = keepStyleUi && modal.querySelector('[data-aw-mb-style-row]');
    const previousImport = keepStyleUi && modal.querySelector('[data-aw-mb-style-import]');
    const importOpen = Boolean(previousImport && previousImport.hidden === false);
    const styleScrollLeft = previousStyleRow ? previousStyleRow.scrollLeft : 0;
    const focusedStepper = previousStyleRow && doc.activeElement && previousStyleRow.contains(doc.activeElement)
      ? doc.activeElement.getAttribute('data-aw-mb-style-step') : '';

    modal.innerHTML = `<div class="aw-mb-desk ${texClass}" data-aw-mb-desk="1" data-aw-mb-drop="desk">
      ${renderStickersForTarget(stickers, 'desk', favMap)}
      <div class="aw-mb-corner-tabs">
        <button type="button" class="aw-mb-corner-btn ${MB.panelOpen ? 'aw-mb-corner-btn--on' : ''}" data-aw-mb-act="toggle-panel" title="展开/收起手札工具盒（字体/纸纹/贴纸贴图/跨存档同步）">⚙ 工具</button>
        <button type="button" class="aw-mb-corner-btn" data-aw-mb-act="close" title="合上手札">✕</button>
      </div>
      ${renderFloatingPanelHtml(curPhenom, MB.spreadIdx, maxSpread, favList, scopeCtx, importOpen)}
      <div class="aw-mb-jacket" data-aw-mb-jacket="1">
        <div class="aw-mb-ribbon" data-aw-mb-dragbook="1" title="按住红色书签或书皮边缘可拖动移动手札位置（双击复位）"></div>
        <div class="aw-mb-spread">
          <div class="aw-mb-spine"></div>
          ${MB.archiveMode
            ? renderArchiveSpreadHtml(data.memo)
            : renderPageHtml(leftPage, 'left', leftIdx + 1, { spreadIdx: MB.spreadIdx, maxSpread, isMobileActive: MB.mobilePageOffset === 0, stickers, favMap, activeShare }) +
              renderPageHtml(rightPage, 'right', rightIdx + 1, { spreadIdx: MB.spreadIdx, maxSpread, isMobileActive: MB.mobilePageOffset === 1, stickers, favMap, activeShare })}
        </div>
      </div>
    </div>`;
    modal.style.display = 'flex';

    const styleRow = modal.querySelector('[data-aw-mb-style-row]');
    if (styleRow) {
      if (focusedStepper) {
        const step = styleRow.querySelector(`[data-aw-mb-style-step="${focusedStepper}"]`);
        if (step && typeof step.focus === 'function') step.focus({ preventScroll: true });
      }
      styleRow.scrollLeft = styleScrollLeft;
    }

    const deskEl = modal.querySelector('[data-aw-mb-desk]');
    if (deskEl) {
      applySavedDeskOffset(deskEl, doc);
      wireBookDeskDrag(
        deskEl,
        modal.querySelector('[data-aw-mb-dragbook="1"]'),
        modal.querySelector('[data-aw-mb-jacket="1"]'),
        doc
      );
      deskEl.onclick = ev => {
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return;
        if (ev && ev.target === deskEl) {
          closeBook();
          return;
        }
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const hitPanel = ev.target && ev.target.closest && (ev.target.closest('[data-aw-mb-panel]') || ev.target.closest('[data-aw-mb-act="toggle-panel"]'));
        const hitStk = ev.target && ev.target.closest && ev.target.closest('[data-aw-mb-stkid]');
        const hitInteractive = ev.target && ev.target.closest && ev.target.closest('textarea, input, button, label');
        if (MB.panelOpen && !hitPanel && !hitStk) {
          MB.panelOpen = false;
          if (hitInteractive) {
            const fp = modal.querySelector('[data-aw-mb-panel]');
            if (fp && fp.style) fp.style.display = 'none';
            const tb = modal.querySelector('[data-aw-mb-act="toggle-panel"]');
            if (tb && tb.classList) tb.classList.remove('aw-mb-corner-btn--on');
          } else {
            MB.selectedStickerId = '';
            renderBook();
            return;
          }
        }
        if (MB.selectedStickerId && !hitStk && !hitPanel && !hitInteractive) {
          MB.selectedStickerId = '';
          renderBook();
        }
      };
    }

    // Helper to insert sticker directly onto active target
    const placeStickerObj = st => {
      if (!st) return;
      const savedMb = mb.upsertMemoSticker(st);
      const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '';
      if (saveLbl) mb.saveMemoVaultSnapshot(saveLbl, savedMb);
      MB.selectedStickerId = st.id;
      renderBook();
    };

    const placeFromInput = (rawVal, labelHint) => {
      const val = String(rawVal || '').trim();
      if (!val) return;
      const targetKey = resolveTargetKey(leftPage, rightPage);
      const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers);
      const st = buildStickerObject(val, {
        label: labelHint,
        target: targetKey,
        color: MB.customTextColor,
        xPct: pos.xPct,
        yPct: pos.yPct,
        rot: 0
      });
      placeStickerObj(st);
    };

    // Global clipboard image paste support inside book (Ctrl+V pasted meme/image!)
    deskEl.onpaste = ev => {
      const cd = ev && ev.clipboardData;
      if (!cd || !cd.items) return;
      for (let i = 0; i < cd.items.length; i++) {
        const it = cd.items[i];
        if (it && it.type && it.type.indexOf('image/') === 0 && typeof it.getAsFile === 'function') {
          const file = it.getAsFile();
          if (file) {
            if (ev.preventDefault) ev.preventDefault();
            compressImageFileToDataUrl(doc, file, dataUrl => {
              if (!dataUrl) return;
              const targetKey = resolveTargetKey(leftPage, rightPage);
              const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers);
              placeStickerObj(buildStickerObject('', { src: dataUrl, label: '粘贴表情包', target: targetKey, xPct: pos.xPct, yPct: pos.yPct }));
            });
            return;
          }
        }
      }
    };

    const closeBtn = modal.querySelector('[data-aw-mb-act="close"]');
    if (closeBtn) closeBtn.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeBook(); };

    const togglePanelBtn = modal.querySelector('[data-aw-mb-act="toggle-panel"]');
    if (togglePanelBtn) {
      togglePanelBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.panelOpen = !MB.panelOpen;
        renderBook();
      };
    }

    const tuckBtn = modal.querySelector('[data-aw-mb-act="tuck-panel"]');
    if (tuckBtn) {
      tuckBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.panelOpen = false;
        renderBook();
      };
    }

    const tabStyleBtn = modal.querySelector('[data-aw-mb-act="tab-style"]');
    if (tabStyleBtn) {
      tabStyleBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.archiveMode = false;
        MB.drawerTab = 'style';
        MB.panelOpen = true;
        renderBook();
      };
    }

    const tabStickersBtn = modal.querySelector('[data-aw-mb-act="tab-stickers"]');
    if (tabStickersBtn) {
      tabStickersBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.archiveMode = false;
        MB.drawerTab = 'stickers';
        MB.panelOpen = true;
        renderBook();
      };
    }

    const toggleStyleImport = modal.querySelector('[data-aw-mb-act="toggle-style-import"]');
    const styleImport = modal.querySelector('[data-aw-mb-style-import]');
    if (toggleStyleImport && styleImport) {
      const setImportOpen = open => {
        styleImport.hidden = !open;
        toggleStyleImport.setAttribute('aria-expanded', String(open));
        toggleStyleImport.textContent = open ? '导入 ▴' : '导入 ▾';
      };
      setImportOpen(importOpen);
      toggleStyleImport.onclick = () => setImportOpen(styleImport.hidden);
    }

    const updateScopedStyle = patch => {
      if (scopeCtx.targetKey === '__global__') {
        Object.assign(MB, patch);
      } else {
        if (!MB.pageStyles || typeof MB.pageStyles !== 'object') MB.pageStyles = {};
        const curOv = Object.assign({}, MB.pageStyles[scopeCtx.targetKey] || {}, patch);
        MB.pageStyles[scopeCtx.targetKey] = curOv;
      }
      saveBookPrefs(doc);
      renderBook();
    };

    modal.querySelectorAll('[data-aw-mb-style-step]').forEach(button => {
      button.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const [key, offset] = button.getAttribute('data-aw-mb-style-step').split(':');
        const direction = Number(offset);
        const wrap = (index, length) => (index + direction + length) % length;
        const cycle = (values, current) => values[wrap(values.indexOf(current), values.length)];
        const st = scopeCtx.style;
        switch (key) {
          case 'scope': {
            const next = cycle(['left', 'right', 'global'], scopeCtx.activeSide);
            MB.styleScope = next;
            const win = doc.defaultView || host;
            if (win && win.innerWidth <= 640 && next !== 'global') MB.mobilePageOffset = next === 'left' ? 0 : 1;
            renderBook();
            break;
          }
          case 'font': {
            const fonts = Object.keys(MB_FONTS);
            const fontId = st.customFontName ? fonts[direction < 0 ? fonts.length - 1 : 0] : cycle(fonts, st.fontId);
            updateScopedStyle({ fontId, customFontName: '', customFontSrc: '' });
            break;
          }
          case 'size':
            updateScopedStyle({ fontSize: 11 + wrap(st.fontSize - 11, 16) });
            break;
          case 'ruling':
            updateScopedStyle({ rulingId: cycle(Object.keys(MB_RULINGS), st.rulingId) });
            break;
          case 'texture':
            updateScopedStyle({ textureId: cycle(Object.keys(MB_TEXTURES), st.textureId) });
            break;
        }
      };
    });

    const applyAllBtn = modal.querySelector('[data-aw-mb-act="style-apply-all"]');
    if (applyAllBtn) {
      applyAllBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stNow = resolvePageStyle(scopeCtx.targetKey);
        MB.fontId = stNow.fontId;
        MB.textureId = stNow.textureId;
        MB.rulingId = stNow.rulingId;
        MB.fontSize = stNow.fontSize;
        MB.customFontName = stNow.customFontName || '';
        MB.customFontSrc = stNow.customFontSrc || '';
        MB.customBgSrc = stNow.customBgSrc || '';
        MB.customBgMode = stNow.customBgMode || 'veil';
        MB.pageStyles = {};
        MB.styleScope = 'global';
        saveBookPrefs(doc);
        renderBook();
      };
    }

    const resetPageBtn = modal.querySelector('[data-aw-mb-act="style-reset-page"]');
    if (resetPageBtn) {
      resetPageBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (MB.pageStyles && scopeCtx.targetKey && MB.pageStyles[scopeCtx.targetKey]) {
          delete MB.pageStyles[scopeCtx.targetKey];
          saveBookPrefs(doc);
        }
        renderBook();
      };
    }

    const applyCfontBtn = modal.querySelector('[data-aw-mb-act="apply-cfont"]');
    const cfontInp = modal.querySelector('[data-aw-mb-cfont-inp]');
    if (applyCfontBtn && cfontInp) {
      applyCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const raw = String(cfontInp.value || '').trim();
        if (!raw) return;
        if (/^https?:\/\//i.test(raw)) {
          const famMatch = raw.match(/[?&]family=([^:&]+)/i);
          const curName = (scopeCtx.style && scopeCtx.style.customFontName) || '';
          updateScopedStyle({
            customFontSrc: raw,
            customFontName: curName || (famMatch ? decodeURIComponent(famMatch[1]).replace(/\+/g, ' ') : 'AstariaCustomFont')
          });
        } else {
          updateScopedStyle({ customFontName: raw.slice(0, 80), customFontSrc: '' });
        }
      };
    }
    const pickCfontBtn = modal.querySelector('[data-aw-mb-act="pick-cfont-file"]');
    if (pickCfontBtn) {
      pickCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const inp = doc.createElement('input');
        inp.type = 'file';
        inp.accept = '.ttf,.otf,.woff,.woff2,font/*';
        inp.style.display = 'none';
        inp.onchange = () => {
          const file = inp.files && inp.files[0];
          if (!file || typeof FileReader === 'undefined') return;
          const fr = new FileReader();
          fr.onload = () => {
            const dataUrl = String(fr.result || '');
            if (!dataUrl) return;
            const fam = (file.name ? file.name.replace(/\.[^.]+$/, '') : 'ImportedFont').slice(0, 40) || 'ImportedFont';
            updateScopedStyle({ customFontName: fam, customFontSrc: dataUrl });
          };
          fr.readAsDataURL(file);
        };
        (doc.body || doc.documentElement).appendChild(inp);
        if (typeof inp.click === 'function') inp.click();
        setTimeout(() => { try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ } }, 1200);
      };
    }
    const clearCfontBtn = modal.querySelector('[data-aw-mb-act="clear-cfont"]');
    if (clearCfontBtn) {
      clearCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        updateScopedStyle({ customFontName: '', customFontSrc: '' });
      };
    }

    const applyCbgBtn = modal.querySelector('[data-aw-mb-act="apply-cbg"]');
    const cbgInp = modal.querySelector('[data-aw-mb-cbg-inp]');
    if (applyCbgBtn && cbgInp) {
      applyCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const raw = String(cbgInp.value || '').trim();
        if (/^(?:data:image\/|https?:\/\/|\/)/i.test(raw)) {
          updateScopedStyle({ customBgSrc: raw.slice(0, 600000) });
        }
      };
    }
    const openImageAlbumPicker = (onFile) => {
      const inp = doc.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*';
      // Keep offscreen (not display:none) & stay alive long enough for mobile photo gallery selection
      inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ }
      };
      inp.onchange = () => {
        const file = inp.files && inp.files[0];
        cleanup();
        if (file && typeof onFile === 'function') onFile(file);
      };
      inp.oncancel = cleanup;
      (doc.body || doc.documentElement).appendChild(inp);
      if (typeof inp.click === 'function') inp.click();
      setTimeout(cleanup, 120000);
    };

    const pickCbgBtn = modal.querySelector('[data-aw-mb-act="pick-cbg-file"]');
    if (pickCbgBtn) {
      pickCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        openImageAlbumPicker(file => {
          compressImageFileToDataUrl(doc, file, dataUrl => {
            if (!dataUrl) return;
            updateScopedStyle({ customBgSrc: dataUrl });
          }, 960);
        });
      };
    }
    modal.querySelectorAll('[data-aw-mb-bgmode]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const mode = b.getAttribute('data-aw-mb-bgmode');
        if (mode === 'veil' || mode === 'clear' || mode === 'tile') {
          updateScopedStyle({ customBgMode: mode });
        }
      };
    });
    const clearCbgBtn = modal.querySelector('[data-aw-mb-act="clear-cbg"]');
    if (clearCbgBtn) {
      clearCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        updateScopedStyle({ customBgSrc: '' });
      };
    }

    modal.querySelectorAll('[data-aw-mb-stkcat]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.stickerCat = b.getAttribute('data-aw-mb-stkcat') || 'wiki';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-stktgt]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.stickerTargetPref = b.getAttribute('data-aw-mb-stktgt') || 'auto';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-txtcol]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.customTextColor = b.getAttribute('data-aw-mb-txtcol') || '#2d2013';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-addstk]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return;
        const spec = String(b.getAttribute('data-aw-mb-addstk') || '');
        const sep = spec.indexOf(':');
        const emoji = sep >= 0 ? spec.slice(0, sep) : spec;
        const label = sep >= 0 ? spec.slice(sep + 1) : '';
        placeFromInput(emoji, label);
      };
    });

    const addCustomBtn = modal.querySelector('[data-aw-mb-act="add-custom-emoji"]');
    const customEmojiInp = modal.querySelector('[data-aw-mb-customemoji]');
    if (addCustomBtn && customEmojiInp) {
      addCustomBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (customEmojiInp.value && customEmojiInp.value.trim()) {
          placeFromInput(customEmojiInp.value.trim(), '自选');
        }
      };
    }

    const wireUploadStickerBtn = (btnSel, saveToFav) => {
      const btn = modal.querySelector(btnSel);
      if (!btn) return;
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        openImageAlbumPicker(file => {
          compressImageFileToDataUrl(doc, file, dataUrl => {
            if (!dataUrl) return;
            const lbl = file.name ? file.name.replace(/\.[^.]+$/, '').slice(0, 18) : (saveToFav ? '常用表情' : '临时贴图');
            const targetKey = resolveTargetKey(leftPage, rightPage);
            const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers);
            if (saveToFav) {
              const savedFav = mb.addFavoriteMeme(dataUrl, lbl);
              MB.stickerCat = 'fav';
              if (savedFav) {
                placeStickerObj(buildStickerObject('', { favId: savedFav.id, label: savedFav.label, target: targetKey, xPct: pos.xPct, yPct: pos.yPct }));
                return;
              }
            }
            placeStickerObj(buildStickerObject('', { src: dataUrl, label: lbl, target: targetKey, xPct: pos.xPct, yPct: pos.yPct }));
          });
        });
      };
    };
    wireUploadStickerBtn('[data-aw-mb-act="pick-temp-img"]', false);
    wireUploadStickerBtn('[data-aw-mb-act="pick-stk-img"]', true);

    modal.querySelectorAll('[data-aw-mb-delfav]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const fid = b.getAttribute('data-aw-mb-delfav');
        if (fid) {
          mb.removeFavoriteMeme(fid);
          renderBook();
        }
      };
    });

    modal.querySelectorAll('[data-aw-mb-usefav]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return;
        if (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-aw-mb-delfav')) return;
        const fid = b.getAttribute('data-aw-mb-usefav');
        const fv = mb.loadFavoriteMemes().find(x => x.id === fid);
        if (!fv) return;
        const targetKey = resolveTargetKey(leftPage, rightPage);
        const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers);
        placeStickerObj(buildStickerObject('', {
          favId: fv.id,
          label: fv.label,
          target: targetKey,
          xPct: pos.xPct,
          yPct: pos.yPct
        }));
      };
    });

    wireStickerInteractions(modal, doc);

    const archBtn = modal.querySelector('[data-aw-mb-act="toggle-archive"]');
    if (archBtn) {
      archBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        MB.archiveMode = !MB.archiveMode;
        MB.archiveMsg = '';
        if (MB.archiveMode) MB.panelOpen = false;
        renderBook();
      };
    }

    modal.querySelectorAll('[data-aw-mb-act="go-index"]').forEach(goIdxBtn => {
      goIdxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        MB.archiveMode = false;
        MB.panelOpen = false;
        MB.spreadIdx = 0;
        MB.mobilePageOffset = 0;
        renderBook();
      };
    });

    const addCurBtn = modal.querySelector('[data-aw-mb-act="add-cur"]');
    if (addCurBtn && curPhenom) {
      addCurBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        MB.archiveMode = false;
        MB.panelOpen = false;
        openBook(curPhenom);
      };
    }

    if (MB.archiveMode) {
      const expArea = modal.querySelector('[data-aw-mb-exp]');
      const fnameInp = modal.querySelector('[data-aw-mb-fname]');
      const impArea = modal.querySelector('[data-aw-mb-imp]');
      const impGrpInp = modal.querySelector('[data-aw-mb-impgrp]');
      if (impGrpInp) {
        impGrpInp.oninput = () => { MB.importGroupDraft = impGrpInp.value || ''; };
      }
      modal.querySelectorAll('[data-aw-mb-impsync]').forEach(rd => {
        rd.onchange = () => {
          MB.importSyncChoice = rd.getAttribute('data-aw-mb-impsync') === 'true';
        };
      });
      const expImgCb = modal.querySelector('[data-aw-mb-expimg]');
      if (expImgCb) {
        expImgCb.onchange = () => {
          MB.exportIncludeImages = Boolean(expImgCb.checked);
          renderBook();
        };
      }
      modal.querySelectorAll('[data-aw-mb-vault]').forEach(vb => {
        vb.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const idx = Number(vb.getAttribute('data-aw-mb-vault'));
          const vaults = mb.listMemoVaultSnapshots();
          const picked = vaults[idx];
          if (!picked || !picked.data) return;
          const codex = getWeatherCodex();
          const syncChoice = MB.importSyncChoice === null ? Boolean(data.memo && data.memo.syncCodex) : Boolean(MB.importSyncChoice);
          const grpVal = impGrpInp && impGrpInp.value ? impGrpInp.value.trim() : MB.importGroupDraft.trim();
          const res = mb.importMemoDiaryText(picked.data, codex, {
            groupName: grpVal || undefined,
            syncCodex: syncChoice
          });
          MB.archiveMsg = `已从防炸档保险箱捞回「${picked.saveLabel}」的 ${res.imported} 项记忆与 ${res.importedStickers} 枚贴纸至分区「${res.groupName}」！`;
          if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged();
          renderBook();
        };
      });

      const dlBtn = modal.querySelector('[data-aw-mb-act="dl-txt"]');
      if (dlBtn && expArea) {
        dlBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const fn = sanitizeFilename(fnameInp && fnameInp.value ? fnameInp.value : '阿斯塔利亚天象日记.txt');
          const ok = triggerDownloadFile(fn, expArea.value || '');
          MB.archiveMsg = ok ? `已触发下载：${fn}` : '当前环境不支持自动下载，请点「复制全文」手动保存～';
          renderBook();
        };
      }
      const cpBtn = modal.querySelector('[data-aw-mb-act="copy-txt"]');
      if (cpBtn && expArea) {
        cpBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const txt = expArea.value || '';
          const Win = doc.defaultView || host;
          if (Win && Win.navigator && Win.navigator.clipboard && typeof Win.navigator.clipboard.writeText === 'function') {
            Win.navigator.clipboard.writeText(txt).then(() => {
              MB.archiveMsg = '已复制全部《天象日记》文本到剪贴板 ✓';
              renderBook();
            }).catch(() => {
              MB.archiveMsg = '请全选上方文本框手动 Ctrl+C 复制';
              renderBook();
            });
          } else {
            if (typeof expArea.select === 'function') expArea.select();
            MB.archiveMsg = '已选中全文，请直接 Ctrl+C 复制保存';
            renderBook();
          }
        };
      }
      const runImp = rawText => {
        const codex = getWeatherCodex();
        const syncChoice = MB.importSyncChoice === null ? Boolean(data.memo && data.memo.syncCodex) : Boolean(MB.importSyncChoice);
        const grpVal = impGrpInp && impGrpInp.value ? impGrpInp.value.trim() : MB.importGroupDraft.trim();
        const res = mb.importMemoDiaryText(rawText, codex, {
          groupName: grpVal || undefined,
          syncCodex: syncChoice
        });
        const totalImp = (res.imported || 0) + (res.importedStickers || 0);
        MB.archiveMsg = totalImp > 0
          ? `✦ 已将 ${res.imported} 项记忆${res.importedStickers ? `与 ${res.importedStickers} 枚贴纸` : ''}归入分区「${res.groupName}」（图鉴：${syncChoice ? '已点亮收录' : '保持未收录'}）！`
          : '未检测到可识别的日记条目（可粘贴导出全文或带「━━ 天象名 ━━」的段落）';
        if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged();
        renderBook();
      };
      const impBtn = modal.querySelector('[data-aw-mb-act="run-import"]');
      if (impBtn && impArea) {
        impBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          runImp(impArea.value || '');
        };
      }
      const pickFileBtn = modal.querySelector('[data-aw-mb-act="pick-file"]');
      if (pickFileBtn) {
        pickFileBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const inp = doc.createElement('input');
          inp.type = 'file';
          inp.accept = '.txt,.md,.json';
          inp.style.display = 'none';
          inp.onchange = () => {
            const file = inp.files && inp.files[0];
            if (!file || typeof FileReader === 'undefined') return;
            const fr = new FileReader();
            fr.onload = () => {
              if (impArea) impArea.value = String(fr.result || '');
              runImp(String(fr.result || ''));
            };
            fr.readAsText(file, 'utf-8');
          };
          (doc.body || doc.documentElement).appendChild(inp);
          if (typeof inp.click === 'function') inp.click();
          setTimeout(() => { try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ } }, 1000);
        };
      }
      return;
    }

    const codexSyncBtn = modal.querySelector('[data-aw-mb-act="toggle-codex-sync"]');
    if (codexSyncBtn) {
      codexSyncBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const curSync = Boolean(data.memo && data.memo.syncCodex);
        mb.applyMemoCodexSync(!curSync);
        if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged();
        renderBook();
      };
    }

    const filterBtn = modal.querySelector('[data-aw-mb-act="toggle-filter"]');
    if (filterBtn) {
      filterBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.onlyAnnotated = !MB.onlyAnnotated;
        renderBook();
      };
    }

    const inboxBtn = modal.querySelector('[data-aw-mb-act="toggle-inbox"]');
    if (inboxBtn) {
      inboxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.inboxOpen = !MB.inboxOpen;
        renderBook();
      };
    }

    const ackTurn = () => {
      MB.hasPurpleGlow = false;
      syncChatBarShareBadge(MB.chatBtn);
      mb.acknowledgeTurn();
    };

    const clearInboxBtn = modal.querySelector('[data-aw-mb-act="clear-inbox"]');
    if (clearInboxBtn) {
      clearInboxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        mb.clearInboxPapers();
        ackTurn();
        renderBook();
      };
    }

    modal.querySelectorAll('[data-aw-mb-claiminbox]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const id = b.getAttribute('data-aw-mb-claiminbox') || '';
        const res = mb.claimInboxPaper(id);
        ackTurn();
        if (res && res.pageName) {
          jumpToTerm(res.pageName);
        } else {
          renderBook();
        }
      };
    });

    modal.querySelectorAll('[data-aw-mb-dropinbox]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const id = b.getAttribute('data-aw-mb-dropinbox') || '';
        mb.dismissInboxPaper(id);
        ackTurn();
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-tear]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.confirmTearTerm = b.getAttribute('data-aw-mb-tear') || '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-tearcancel]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.confirmTearTerm = '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-tearconfirm]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nm = b.getAttribute('data-aw-mb-tearconfirm') || '';
        MB.confirmTearTerm = '';
        if (nm) {
          if (MB.saveTimer) {
            clearTimeout(MB.saveTimer);
            MB.saveTimer = null;
          }
          modal.querySelectorAll('textarea[data-aw-mb-name]').forEach(ta => {
            if (ta.getAttribute('data-aw-mb-name') === nm) ta._awDirty = false;
          });
          const shareNow = mb.loadMemoShare();
          if (shareNow && shareNow.active && shareNow.name === nm) {
            mb.clearMemoShare();
            if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
            syncShareToast();
            syncChatBarShareBadge(MB.chatBtn);
          }
          const tk = mb.getTurnKey();
          mb.tearMemoPage(nm, tk);
          if (MB.focusTermName === nm) MB.focusTermName = '';
          ackTurn();
        }
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-grpedit]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.editingGroupId = b.getAttribute('data-aw-mb-grpedit') || '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-grpsave]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const gid = b.getAttribute('data-aw-mb-grpsave') || '';
        const inp = modal.querySelector(`[data-aw-mb-grpnameinp="${gid}"]`);
        if (gid && inp && inp.value.trim()) {
          mb.renameMemoGroup(gid, inp.value.trim());
        }
        MB.editingGroupId = '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-pin]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        const nm = b.getAttribute('data-aw-mb-pin') || '';
        if (nm) {
          mb.toggleMemoPin(nm);
          renderBook();
        }
      };
    });

    const turnSpread = dir => {
      flushPendingSaves();
      const Win = doc.defaultView || host;
      const isNarrow = Win && Win.innerWidth && Win.innerWidth <= 640;
      if (isNarrow) {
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
        MB.spreadIdx += 1;
        renderBook();
      } else if (dir === 'prev' && MB.spreadIdx > 0) {
        MB.spreadIdx -= 1;
        renderBook();
      }
    };

    modal.querySelectorAll('[data-aw-mb-nav="prev"]').forEach(b => {
      b.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); turnSpread('prev'); };
    });
    modal.querySelectorAll('[data-aw-mb-nav="next"]').forEach(b => {
      b.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); turnSpread('next'); };
    });

    modal.querySelectorAll('[data-aw-mb-jump]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nm = btn.getAttribute('data-aw-mb-jump');
        if (nm) {
          flushPendingSaves();
          jumpToTerm(nm);
        }
      };
    });

    const cat = getWeatherCatalog();
    modal.querySelectorAll('textarea[data-aw-mb-name]').forEach(ta => {
      const nm = ta.getAttribute('data-aw-mb-name');
      const savedLbl = modal.querySelector(`[data-aw-mb-saved="${nm}"]`);
      const commitNow = () => {
        ta._awDirty = false;
        const memoNow = mb.loadMemoBook();
        if (memoNow && memoNow.torn && memoNow.torn[nm]) return;
        const catEntry = cat && cat.byName && cat.byName[nm];
        const fallbackWhen = snap && snap.time ? mb.formatSnapshotTimestamp(snap.time) : '';
        const fallbackReg = (snap && snap.currentRegion && snap.currentRegion.shortName) || '';
        const savedMb = mb.saveMemoNote(nm, ta.value || '', {
          tier: (catEntry && catEntry.tier) || '',
          iconKey: (catEntry && catEntry.iconKey) || 'celestial',
          firstAt: fallbackWhen,
          region: fallbackReg
        });
        const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '';
        if (saveLbl) mb.saveMemoVaultSnapshot(saveLbl, savedMb);
        if (savedLbl) savedLbl.textContent = String(ta.value || '').trim() ? '✓ 已留存' : '✎ 轻点虚线记下此刻';
      };

      let composing = false;
      ta.addEventListener('compositionstart', () => { composing = true; });
      ta.addEventListener('compositionend', () => {
        composing = false;
        ta._awDirty = true;
        if (savedLbl) savedLbl.textContent = '落笔中…';
        if (MB.saveTimer) clearTimeout(MB.saveTimer);
        MB.saveTimer = setTimeout(commitNow, 220);
      });
      ta.oninput = () => {
        ta._awDirty = true;
        if (composing) return;
        if (savedLbl) savedLbl.textContent = '落笔中…';
        if (MB.saveTimer) clearTimeout(MB.saveTimer);
        MB.saveTimer = setTimeout(commitNow, 220);
      };
      ta.onblur = () => {
        if (ta._awDirty) commitNow();
      };
    });

    modal.querySelectorAll('[data-aw-mb-cap]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const spec = String(btn.getAttribute('data-aw-mb-cap') || '');
        const sep = spec.indexOf(':');
        if (sep < 0) return;
        const kind = spec.slice(0, sep);
        const nm = spec.slice(sep + 1);
        const ta = nm && modal.querySelector(`textarea[data-aw-mb-name="${nm}"]`);
        if (!ta) return;
        const insertTxt = buildSceneDraft(nm, kind);
        if (!insertTxt) return;
        const curVal = String(ta.value || '');
        if (kind === 'draft' && !curVal.trim()) {
          ta.value = insertTxt;
        } else {
          ta.value = curVal ? `${curVal.replace(/\s+$/, '')}\n${insertTxt}` : insertTxt;
        }
        ta._awDirty = true;
        if (typeof ta.oninput === 'function') ta.oninput();
        if (typeof ta.focus === 'function') ta.focus();
      };
    });

    modal.querySelectorAll('[data-aw-mb-sharemenu]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        const nm = btn.getAttribute('data-aw-mb-sharemenu') || '';
        MB.shareMenuTerm = MB.shareMenuTerm === nm ? '' : nm;
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-shareclose]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        MB.shareMenuTerm = '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-sharecancel]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        mb.clearMemoShare();
        MB.shareMenuTerm = '';
        MB.toastDismissed = false;
        MB.lastSharePreviewUrl = '';
        MB.lastShareBlob = null;
        if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
        syncShareToast();
        syncChatBarShareBadge(MB.chatBtn);
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-sharetext]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nm = btn.getAttribute('data-aw-mb-sharetext') || '';
        if (!nm) return;
        flushPendingSaves();
        const curMemo = mb.loadMemoBook();
        const entry = (curMemo.entries && curMemo.entries[nm]) || {};
        const groupName = (curMemo.groups && entry.groupId && curMemo.groups[entry.groupId] && curMemo.groups[entry.groupId].name) || '';
        mb.setMemoShare({
          mode: 'text',
          name: nm,
          firstAt: entry.firstAt || '',
          region: entry.region || '',
          groupName,
          crossSave: Boolean(entry.crossSave),
          noteText: entry.note || ''
        });
        MB.shareMenuTerm = '';
        MB.toastDismissed = false;
        MB.lastSharePreviewUrl = '';
        MB.lastShareDownloadName = '';
        MB.lastShareBlob = null;
        if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
        syncChatBarShareBadge(MB.chatBtn);
        syncShareToast();
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-shareimg]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nm = btn.getAttribute('data-aw-mb-shareimg') || '';
        if (!nm) return;
        flushPendingSaves();
        btn.textContent = '生成快照中…';
        btn.disabled = true;
        const freshData = getBookPages();
        const pageObj = freshData.allPages.find(p => p.name === nm) || { kind: 'entry', name: nm, firstAt: '', region: '', note: '' };
        const pageNum = Math.max(2, freshData.allPages.findIndex(p => p.name === nm) + 2);
        const curMemo = freshData.memo;
        const entry = (curMemo.entries && curMemo.entries[nm]) || {};
        const groupName = (curMemo.groups && entry.groupId && curMemo.groups[entry.groupId] && curMemo.groups[entry.groupId].name) || '';
        const freshFavMap = {};
        mb.loadFavoriteMemes().forEach(f => { freshFavMap[f.id] = f.src; });
        const snapName = `${sanitizeFilename(nm)}_手账快照.png`;

        const pageSt = resolvePageStyle(nm);
        renderMemoPageSnapshotBlob(doc, pageObj, curMemo.stickers || [], freshFavMap, {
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
          });
          MB.shareMenuTerm = '';
          MB.toastDismissed = false;
          if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
          const res = attachImageBlobToSillyTavern(doc, blob, snapName);
          MB.lastSharePreviewUrl = res.previewUrl || '';
          MB.lastShareDownloadName = snapName;
          MB.lastShareBlob = blob || null;
          syncChatBarShareBadge(MB.chatBtn);
          closeBook();
          syncShareToast(Boolean(res.attachedVia));
        }).catch(() => {
          btn.textContent = '拍这页快照+文字给AI看';
          btn.disabled = false;
        });
      };
    });
  }

  function jumpToTerm(termName) {
    const name = String(termName || '').trim();
    if (!name) return;
    MB.archiveMode = false;
    MB.focusTermName = name;
    const data = getBookPages();
    const pos = data.allPages.findIndex(p => p.name === name);
    const flatIdx = pos >= 0 ? pos + 1 : 0;
    MB.spreadIdx = Math.floor(flatIdx / 2);
    MB.mobilePageOffset = flatIdx % 2;
    renderBook();
  }

  function openBook(termName, optsOpen) {
    if (!isEnabled()) return false;
    MB.doc = MB.doc || findHostDoc();
    if (!MB.doc) return false;
    if (!MB.open && typeof opts.onOpen === 'function') opts.onOpen();
    MB.open = true;
    MB.archiveMode = Boolean(optsOpen && optsOpen.archiveMode);
    MB.archiveMsg = '';
    const cleanName = String(termName || '').trim();
    MB.hasPurpleGlow = false;
    syncChatBarShareBadge(MB.chatBtn);
    mb.acknowledgeTurn();
    if (cleanName) {
      const cat = getWeatherCatalog();
      const catEntry = cat && cat.byName && cat.byName[cleanName];
      const snap = getSnapshot();
      const memo = mb.loadMemoBook();
      if (!memo.entries[cleanName]) {
        mb.saveMemoNote(cleanName, '', {
          tier: (catEntry && catEntry.tier) || '',
          iconKey: (catEntry && catEntry.iconKey) || 'celestial',
          firstAt: snap && snap.time ? mb.formatSnapshotTimestamp(snap.time) : '',
          region: (snap && snap.currentRegion && snap.currentRegion.shortName) || ''
        });
      }
      jumpToTerm(cleanName);
    } else {
      MB.focusTermName = '';
      renderBook();
    }
    return true;
  }

  function closeBook() {
    flushPendingSaves();
    MB.open = false;
    MB.panelOpen = false;
    MB.archiveMode = false;
    MB.selectedStickerId = '';
    MB.shareMenuTerm = '';
    if (MB.bookModal) MB.bookModal.style.display = 'none';
  }

  function getBookViewportBox(doc) {
    const Win = (doc && doc.defaultView) || host;
    const vv = Win && Win.visualViewport;
    const iw = (Win && Number(Win.innerWidth)) || 0;
    const ih = (Win && Number(Win.innerHeight)) || 0;
    const vvw = (vv && Number(vv.width)) || 0;
    const vvh = (vv && Number(vv.height)) || 0;
    const vw = (iw && vvw ? Math.min(iw, vvw) : (vvw || iw)) || 1024;
    const vh = (ih && vvh ? Math.min(ih, vvh) : (vvh || ih)) || 768;
    const offTop = (vv && Number(vv.offsetTop)) || 0;
    const offLeft = (vv && Number(vv.offsetLeft)) || 0;
    return { vw, vh, offTop, offLeft };
  }

  function loadBookDeskPos(doc) {
    if (MB.deskOffset && isFinite(Number(MB.deskOffset.dx)) && isFinite(Number(MB.deskOffset.dy))) {
      return MB.deskOffset;
    }
    const st = getStorage(doc);
    if (st) {
      try {
        const raw = st.getItem(MB_POS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && isFinite(Number(parsed.dx)) && isFinite(Number(parsed.dy))) {
            MB.deskOffset = { dx: Math.round(Number(parsed.dx)), dy: Math.round(Number(parsed.dy)) };
            return MB.deskOffset;
          }
        }
      } catch (e) { /* ignore */ }
    }
    MB.deskOffset = { dx: 0, dy: 0 };
    return MB.deskOffset;
  }

  function saveBookDeskPos(doc, pos) {
    const clean = {
      dx: Math.round(Number(pos && pos.dx) || 0),
      dy: Math.round(Number(pos && pos.dy) || 0)
    };
    MB.deskOffset = clean;
    const st = getStorage(doc);
    if (st) {
      try { st.setItem(MB_POS_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ }
    }
    return clean;
  }

  function setDeskTransform(deskEl, dx, dy) {
    if (!deskEl || !deskEl.style) return;
    const x = Math.round(Number(dx) || 0);
    const y = Math.round(Number(dy) || 0);
    deskEl.style.transform = (x === 0 && y === 0) ? '' : `translate3d(${x}px, ${y}px, 0)`;
  }

  function clampDeskOffsetForRect(rect, doc, candDx, candDy, appliedDx, appliedDy) {
    const { vw, vh, offLeft, offTop } = getBookViewportBox(doc);
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
      return { dx: Math.round(Number(candDx) || 0), dy: Math.round(Number(candDy) || 0) };
    }
    const baseLeft = rect.left - (Number(appliedDx) || 0);
    const baseTop = rect.top - (Number(appliedDy) || 0);
    const marginX = 8;
    const topSafe = offTop + 8;
    const bottomSafe = offTop + vh - 18; // leave space so the bottom ribbon grip stays visible
    const minLeft = rect.width <= vw - marginX * 2 ? offLeft + marginX : offLeft + vw - rect.width - marginX;
    const maxLeft = rect.width <= vw - marginX * 2 ? offLeft + vw - rect.width - marginX : offLeft + marginX;
    const availH = bottomSafe - topSafe;
    const minTop = rect.height <= availH ? topSafe : bottomSafe - rect.height;
    const maxTop = rect.height <= availH ? bottomSafe - rect.height : topSafe;
    const clampedLeft = Math.max(minLeft, Math.min(maxLeft, baseLeft + (Number(candDx) || 0)));
    const clampedTop = Math.max(minTop, Math.min(maxTop, baseTop + (Number(candDy) || 0)));
    return {
      dx: Math.round(clampedLeft - baseLeft),
      dy: Math.round(clampedTop - baseTop)
    };
  }

  function applySavedDeskOffset(deskEl, doc) {
    if (!deskEl || !doc) return;
    const saved = loadBookDeskPos(doc);
    let dx = Number(saved.dx) || 0;
    let dy = Number(saved.dy) || 0;
    setDeskTransform(deskEl, dx, dy);
    if (typeof deskEl.getBoundingClientRect === 'function') {
      const rect = deskEl.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        const clamped = clampDeskOffsetForRect(rect, doc, dx, dy, dx, dy);
        if (clamped.dx !== dx || clamped.dy !== dy) {
          dx = clamped.dx;
          dy = clamped.dy;
          setDeskTransform(deskEl, dx, dy);
          MB.deskOffset = { dx, dy };
        }
      }
    }
  }

  function wireBookDeskDrag(deskEl, ribbonEl, jacketEl, doc) {
    if (!deskEl || !doc) return;
    const getPt = e => (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]) || e || {};
    const onDragStart = (ev, requireRimHit) => {
      if (ev && ev.button && ev.button !== 0) return;
      const t = ev && ev.target;
      if (requireRimHit) {
        if (!t) return;
        const hitControl = t.closest && (
          t.closest('.aw-mb-spread')
          || t.closest('button, textarea, input, select, a, label')
          || t.closest('[data-aw-mb-stkid]')
          || t.closest('[data-aw-mb-panel]')
        );
        if (hitControl) return;
      }
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.cancelable && typeof ev.preventDefault === 'function') ev.preventDefault();
      const pt0 = getPt(ev);
      const sx = Number(pt0.clientX) || 0;
      const sy = Number(pt0.clientY) || 0;
      const startOffset = loadBookDeskPos(doc);
      let latest = { dx: Number(startOffset.dx) || 0, dy: Number(startOffset.dy) || 0 };
      const rect0 = typeof deskEl.getBoundingClientRect === 'function' ? deskEl.getBoundingClientRect() : null;
      let moved = false;
      if (deskEl.classList) deskEl.classList.add('aw-mb-desk--dragging');

      const onMove = mv => {
        const pt = getPt(mv);
        const mx = (Number(pt.clientX) || sx) - sx;
        const my = (Number(pt.clientY) || sy) - sy;
        if (!moved && (Math.abs(mx) > 3 || Math.abs(my) > 3)) {
          moved = true;
          MB._dragGuardUntil = Date.now() + 280;
        }
        if (mv && mv.cancelable && typeof mv.preventDefault === 'function') mv.preventDefault();
        const candDx = (Number(startOffset.dx) || 0) + mx;
        const candDy = (Number(startOffset.dy) || 0) + my;
        latest = rect0 && rect0.width > 0 && rect0.height > 0
          ? clampDeskOffsetForRect(rect0, doc, candDx, candDy, startOffset.dx, startOffset.dy)
          : { dx: Math.round(candDx), dy: Math.round(candDy) };
        setDeskTransform(deskEl, latest.dx, latest.dy);
      };

      const onUp = () => {
        if (typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('mousemove', onMove);
          doc.removeEventListener('mouseup', onUp);
          doc.removeEventListener('touchmove', onMove, { passive: false });
          doc.removeEventListener('touchend', onUp);
          doc.removeEventListener('touchcancel', onUp);
        }
        if (deskEl.classList) deskEl.classList.remove('aw-mb-desk--dragging');
        if (moved) {
          MB._dragGuardUntil = Date.now() + 280;
          saveBookDeskPos(doc, latest);
        }
      };

      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('mousemove', onMove);
        doc.addEventListener('mouseup', onUp);
        doc.addEventListener('touchmove', onMove, { passive: false });
        doc.addEventListener('touchend', onUp);
        doc.addEventListener('touchcancel', onUp);
      }
    };

    if (ribbonEl) {
      ribbonEl.onmousedown = ev => onDragStart(ev, false);
      ribbonEl.ontouchstart = ev => onDragStart(ev, false);
      ribbonEl.ondblclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const resetPos = saveBookDeskPos(doc, { dx: 0, dy: 0 });
        setDeskTransform(deskEl, resetPos.dx, resetPos.dy);
        applySavedDeskOffset(deskEl, doc);
      };
    }
    if (jacketEl) {
      jacketEl.onmousedown = ev => onDragStart(ev, true);
      jacketEl.ontouchstart = ev => onDragStart(ev, true);
    }
  }

  function applySavedToastPosition(toast, doc) {
    if (!toast || !doc) return;
    const st = getStorage(doc);
    if (!st) return;
    try {
      const raw = st.getItem(MB_TOAST_POS_KEY);
      if (!raw) return;
      const pos = JSON.parse(raw);
      const Win = doc.defaultView || host;
      const vw = (Win && Number(Win.innerWidth)) || 1024;
      const vh = (Win && Number(Win.innerHeight)) || 768;
      if (pos && isFinite(Number(pos.left)) && isFinite(Number(pos.top))) {
        const left = Math.max(8, Math.min(Math.max(8, vw - 220), Number(pos.left)));
        const top = Math.max(8, Math.min(Math.max(8, vh - 96), Number(pos.top)));
        toast.style.left = `${Math.round(left)}px`;
        toast.style.top = `${Math.round(top)}px`;
        toast.style.right = 'auto';
        toast.style.bottom = 'auto';
      }
    } catch (e) { /* ignore */ }
  }

  function wireToastDrag(toast, handle, doc) {
    if (!toast || !handle || !doc) return;
    const getPt = e => (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]) || e || {};
    const onStart = ev => {
      if (ev && ev.target && ev.target.closest && ev.target.closest('button')) return;
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const rect = typeof toast.getBoundingClientRect === 'function' ? toast.getBoundingClientRect() : null;
      if (!rect) return;
      const pt0 = getPt(ev);
      const sx = Number(pt0.clientX) || 0;
      const sy = Number(pt0.clientY) || 0;
      const origLeft = rect.left;
      const origTop = rect.top;
      let latestLeft = origLeft;
      let latestTop = origTop;
      const Win = doc.defaultView || host;
      const vw = (Win && Number(Win.innerWidth)) || 1024;
      const vh = (Win && Number(Win.innerHeight)) || 768;
      const maxLeft = Math.max(8, vw - Math.max(200, rect.width || 280) - 8);
      const maxTop = Math.max(8, vh - Math.max(70, rect.height || 90) - 8);
      const onMove = mv => {
        const pt = getPt(mv);
        latestLeft = Math.max(8, Math.min(maxLeft, origLeft + ((Number(pt.clientX) || sx) - sx)));
        latestTop = Math.max(8, Math.min(maxTop, origTop + ((Number(pt.clientY) || sy) - sy)));
        toast.style.left = `${Math.round(latestLeft)}px`;
        toast.style.top = `${Math.round(latestTop)}px`;
        toast.style.right = 'auto';
        toast.style.bottom = 'auto';
      };
      const onUp = () => {
        if (typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('mousemove', onMove);
          doc.removeEventListener('mouseup', onUp);
          doc.removeEventListener('touchmove', onMove);
          doc.removeEventListener('touchend', onUp);
        }
        const st = getStorage(doc);
        if (st) {
          try { st.setItem(MB_TOAST_POS_KEY, JSON.stringify({ left: Math.round(latestLeft), top: Math.round(latestTop) })); } catch (e) { /* ignore */ }
        }
      };
      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('mousemove', onMove);
        doc.addEventListener('mouseup', onUp);
        doc.addEventListener('touchmove', onMove);
        doc.addEventListener('touchend', onUp);
      }
    };
    handle.onmousedown = onStart;
    handle.ontouchstart = onStart;
  }

  function syncShareToast(attachedViaFlag) {
    const doc = MB.doc || findHostDoc();
    if (!doc) return;
    MB.doc = doc;
    ensureMemoBookStyles(doc);
    syncChatBarShareBadge(MB.chatBtn);

    const active = mb.loadMemoShare();
    const existingToast = (MB.toastEl && MB.toastEl.isConnected) ? MB.toastEl : doc.getElementById('__aw_memo_toast__');

    if (!active || !active.active || !active.name) {
      MB.toastDismissed = false;
      MB.lastShareBlob = null;
      MB.lastSharePreviewUrl = '';
      MB.lastShareDownloadName = '';
      if (existingToast && MB.toastKind === 'share') {
        existingToast.style.display = 'none';
        MB.toastKind = '';
      }
      return;
    }

    if (MB.toastDismissed) {
      if (existingToast && MB.toastKind === 'share') existingToast.style.display = 'none';
      return;
    }

    let toast = existingToast;
    if (!toast) {
      toast = doc.createElement('div');
      toast.id = '__aw_memo_toast__';
      toast.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(toast);
    }
    MB.toastEl = toast;
    MB.toastKind = 'share';
    if (MB.toastTimer) {
      clearTimeout(MB.toastTimer);
      MB.toastTimer = null;
    }
    syncThemeTo(toast, doc);
    applySavedToastPosition(toast, doc);

    const isImg = active.mode === 'image';
    const stamp = [active.firstAt, active.region, active.groupName].filter(Boolean).join(' · ');
    const stats = estimateShareTextStats(active.noteText, active.name, stamp);
    const msg = isImg
      ? (attachedViaFlag === false
        ? `快照已启用「${active.name}」（快照+防遮挡文字，约260~990 + ${stats.totalImgCompanionTokens} Tokens），若未自动上栏可点保存快照手动挂入`
        : `快照已启用「${active.name}」（快照+完整文字 · 图片约260~990 + 文字${stats.totalImgCompanionTokens} Tokens），下轮发消息自动递给角色看`)
      : `递送已启用「${active.name}」（纯文字 ${stats.charCount}字 · 约${stats.totalTextModeTokens} Tokens），下轮发消息自动递给角色看`;
    const thumbHtml = isImg && MB.lastSharePreviewUrl
      ? `<img src="${escMb(MB.lastSharePreviewUrl)}" alt="快照预览" style="width:34px;height:44px;object-fit:cover;border-radius:4px;border:1px solid rgba(255,255,255,0.28);flex-shrink:0">`
      : '';
    const dlHtml = isImg && MB.lastShareBlob
      ? `<button type="button" class="aw-mb-action-link" data-aw-mt-dl="1">保存快照</button>`
      : '';

    toast.innerHTML = `<div class="aw-mb-toast-drag" data-aw-mt-drag="1" title="按住此处自由拖动悬浮窗，避免遮挡输入栏">
        <span>⋮⋮ 拖动位置 · 下轮手账递送常驻提醒</span>
        <button type="button" style="background:transparent;border:none;cursor:pointer;opacity:0.7;color:inherit;font-size:12px;padding:0 2px" data-aw-mt-close="1" title="仅收起此提示窗（仍保持已启用，可从手账入口随时查看）">✕</button>
      </div>
      <div class="aw-mb-toast-body">
        ${thumbHtml}
        <span style="line-height:1.45">${escMb(msg)}<br><i style="opacity:0.78">（记得在故事里铺垫一下翻开手账递过去哦~）</i></span>
      </div>
      <div class="aw-mb-toast-actions">
        ${dlHtml}
        <button type="button" class="aw-mb-action-link" data-aw-mt-reopen="1">回手账</button>
        <button type="button" class="aw-mb-action-link aw-mb-action-link--share" data-aw-mt-cancel="1" title="彻底关闭本轮手账递送，不向AI发送此页">取消启用</button>
      </div>`;
    toast.style.display = 'flex';

    wireToastDrag(toast, toast.querySelector('[data-aw-mt-drag]'), doc);
    const dlBtn = toast.querySelector('[data-aw-mt-dl]');
    if (dlBtn && MB.lastShareBlob) {
      dlBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        triggerDownloadFile(MB.lastShareDownloadName || '手账快照.png', MB.lastShareBlob, 'image/png');
      };
    }
    const reopenBtn = toast.querySelector('[data-aw-mt-reopen]');
    if (reopenBtn) {
      reopenBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        openBook(active.name);
      };
    }
    const cancelBtn = toast.querySelector('[data-aw-mt-cancel]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        mb.clearMemoShare();
        MB.toastDismissed = false;
        if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
        syncShareToast();
        if (MB.open) renderBook();
      };
    }
    const closeBtn = toast.querySelector('[data-aw-mt-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.toastDismissed = true;
        toast.style.display = 'none';
      };
    }
  }

  function setPurpleGlow(on) {
    MB.hasPurpleGlow = Boolean(on);
    syncChatBarShareBadge(MB.chatBtn);
  }

  function notifyNewUnlock(names, grantedPages) {
    if (!isEnabled()) return;
    const hasHits = Array.isArray(names) && names.length > 0;
    const hasPages = Array.isArray(grantedPages) && grantedPages.length > 0;
    if (!hasHits && !hasPages) return;
    // Keep unlocks non-blocking: light up the existing chat-bar entry.
    setPurpleGlow(true);
  }

  function notifyHudAppletUnlocked(detail) {
    const doc = MB.doc || findHostDoc();
    if (!doc || !doc.body) return;
    let toast = doc.getElementById('__aw_hud_unlock_toast__');
    if (!toast) {
      toast = doc.createElement('div');
      toast.id = '__aw_hud_unlock_toast__';
      toast.setAttribute('role', 'status');
      toast.style.cssText = 'position:fixed;right:18px;bottom:132px;z-index:99999;max-width:280px;padding:9px 13px;border:1px solid var(--theme-card-border,#8b7355);border-radius:8px;background:var(--theme-card-bg,#fff8e7);color:var(--theme-text,#4a3728);box-shadow:0 5px 20px rgba(0,0,0,.18);font-size:12px';
      doc.body.appendChild(toast);
    }
    const label = String(detail && detail.label || detail && detail.id || 'HUD 挂件');
    toast.innerHTML = `${renderUiIcon('occult_sigil', 15)} <span>${escMb(label)} 已解锁</span>`;
    toast.style.display = 'flex';
    toast.style.alignItems = 'center';
    toast.style.gap = '7px';
    if (MB.hudUnlockTimer) clearTimeout(MB.hudUnlockTimer);
    MB.hudUnlockTimer = setTimeout(() => { toast.style.display = 'none'; }, 3200);
  }

  function refresh() {
    MB.doc = MB.doc || findHostDoc();
    if (!MB.doc) return;
    ensureMemoBookStyles(MB.doc);
    ensureChatBarBtn();
    if (!isEnabled()) {
      closeBook();
      if (MB.toastEl) MB.toastEl.style.display = 'none';
    } else {
      syncShareToast();
      if (MB.open) renderBook();
    }
  }

  let unsubStore = null;

  function start() {
    const eventRoot = (MB.doc && MB.doc.defaultView) || host;
    if (eventRoot && typeof eventRoot.addEventListener === 'function') {
      eventRoot.addEventListener('astaria:hud-applet-unlocked', ev => notifyHudAppletUnlocked(ev && ev.detail));
    }
    if (!unsubStore && typeof opts.api?.store?.subscribe === 'function') {
      unsubStore = opts.api.store.subscribe(['prefs', 'memo', 'codex', 'snapshot'], changed => {
        if (MB.destroyed) return;
        const keys = Array.isArray(changed) ? changed : [];
        if (keys.includes('prefs') || selfMemoWriteDepth === 0) {
          refresh();
        }
      });
    }
    refresh();
    const tick = () => {
      if (MB.destroyed) return;
      if (isEnabled() && (!MB.chatBtn || !MB.chatBtn.isConnected)) {
        MB.doc = findHostDoc();
        ensureChatBarBtn();
      }
      MB.pollTimer = setTimeout(tick, 1800);
    };
    MB.pollTimer = setTimeout(tick, 1800);
  }

  function destroy() {
    MB.destroyed = true;
    if (typeof unsubStore === 'function') {
      try { unsubStore(); } catch (e) { /* ignore */ }
      unsubStore = null;
    }
    if (MB.pollTimer) clearTimeout(MB.pollTimer);
    if (MB.hudUnlockTimer) clearTimeout(MB.hudUnlockTimer);
    if (MB.toastTimer) clearTimeout(MB.toastTimer);
    closeBook();
    if (MB.bookModal && typeof MB.bookModal.remove === 'function') {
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
      ['__aw_hud_unlock_toast__', '__aw_mb_drag_proxy__', '__aw_memo_book__', '__aw_memo_toast__', '__aw_chat_memo_btn__', '__aw_ext_memo_btn__', '__astaria_memo_book_css__'].forEach(id => {
        try {
          const el = MB.doc.getElementById(id);
          if (el && typeof el.remove === 'function') el.remove();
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
