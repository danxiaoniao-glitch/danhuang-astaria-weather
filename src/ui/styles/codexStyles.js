const { Z_LAYER } = require('../host/docBridge');
const { getAwBookThemeCss } = require('./baseAndCommonStyles');

// Codex SplitShell, DirectoryTree, FilterToolbar, NDimView, LoreArticle, Creature Dossier & Phenomena styles.
// Layout scroll containers (.aw-codex-body, .aw-codex-list, .aw-codex-reader) are strictly isolated from content cards.

function codexNarrowLayoutCss(scope) {
  const S = String(scope || '#__aw_codex_modal__');
  return `
        /* narrow: the modal itself becomes the full-viewport frame and carries the mask */
        ${S} {
          position: fixed !important;
          left: 0 !important; top: 0 !important; right: 0 !important; bottom: 0 !important;
          width: 100vw !important;
          height: calc(100vh - 8px); height: calc(100dvh - 8px);
          max-width: 100vw !important;
          max-height: calc(100vh - 8px); max-height: calc(100dvh - 8px);
          min-width: 0; min-height: 0;
          margin: 0 !important; padding: 4px !important; box-sizing: border-box !important;
          transform: none !important; animation: none !important;
          grid-template-columns: minmax(0, 1fr); grid-template-rows: 34px minmax(0, 1fr);
          border: 0; border-radius: 0; background: rgba(14, 10, 7, 0.84) !important;
          box-shadow: none; overflow: hidden;
        }
        /* full-bleed override: no inset gap and no ::before mask, so nothing can push the frame out of the viewport */
        ${S} {
          height: 100vh !important; height: 100dvh !important;
          max-height: 100vh !important; max-height: 100dvh !important;
        }
        /* runtime repair when position:fixed is defeated by a transformed ancestor or a scrolled layout viewport */
        ${S}[data-aw-fs-fallback="1"] {
          position: absolute !important;
          left: var(--aw-fs-left, 0px) !important; top: var(--aw-fs-top, 0px) !important;
          right: auto !important; bottom: auto !important;
          width: var(--aw-fs-w, 100vw) !important; height: var(--aw-fs-h, 100vh) !important;
          max-width: none !important; max-height: none !important;
        }
        ${S} .aw-codex-domain-tabs {
          grid-column: 1; grid-row: 1; width: 100%; max-width: none; height: 34px; min-height: 34px;
          display: flex; flex-direction: row; flex-wrap: nowrap; align-items: stretch; justify-content: stretch;
          gap: 3px; padding: 0 2px; margin: 0; box-sizing: border-box;
          background: transparent; border: 0; overflow: hidden; z-index: 8; cursor: default; pointer-events: auto;
        }
        ${S} .aw-codex-domain-tabs .aw-chip,
        ${S} .aw-codex-domain-tabs .aw-codex-domain-tab--end,
        ${S} .aw-codex-domain-tabs .aw-codex-domain-tab--end.aw-chip--on,
        ${S} .aw-codex-domain-tabs .aw-chip.aw-chip--on {
          position: relative; flex: 1 1 0; min-width: 0; width: auto; max-width: none;
          height: 32px; min-height: 32px; margin: 0; padding: 0 3px; box-sizing: border-box;
          display: flex; align-items: center; justify-content: center;
          writing-mode: horizontal-tb; text-orientation: mixed; letter-spacing: 0; white-space: nowrap; overflow: hidden;
          border-radius: 8px 8px 0 0; border: 1px solid var(--aw-book-line); border-bottom: 0;
          font: 600 11.5px/1 "Noto Serif SC", "Microsoft YaHei", serif;
          background: color-mix(in srgb, var(--aw-book-jacket-solid) 28%, var(--aw-book-page-deep));
          color: var(--aw-book-muted); box-shadow: none; transform: none;
        }
        ${S} .aw-codex-domain-tabs .aw-chip.aw-chip--on {
          background: var(--aw-book-page-bg); color: var(--aw-book-ink); font-weight: 700;
          box-shadow: inset 0 2px 0 var(--aw-book-brass);
        }
        ${S} .aw-codex-domain-tabs .aw-codex-domain-tab--end { margin: 0; }
        ${S} .aw-codex-domain-tabs .aw-red-dot { right: 2px; top: 2px; }
        ${S} .aw-book-case { grid-column: 1; grid-row: 2; padding: 4px 4px 4px 8px; border-radius: 8px; min-width: 0; min-height: 0; }
        ${S} .aw-book-case::before {
          content: ''; position: absolute; z-index: 12; left: 0; top: 0; bottom: 0; width: 5px;
          border-radius: 7px 0 0 7px; pointer-events: none;
          background: linear-gradient(90deg, color-mix(in srgb, var(--aw-book-jacket-solid) 92%, #000), var(--aw-book-jacket-solid));
          box-shadow: inset -1px 0 var(--aw-book-brass-light), 1px 0 2px rgba(40,28,16,.18);
        }
        ${S} .aw-book-spread {
          grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); border-radius: 4px;
          box-shadow: inset 0 0 0 1px rgba(255,255,255,.54), 2px 2px 0 var(--aw-book-page-deep), -2px 2px 0 var(--aw-book-page-deep);
        }
        ${S} .aw-book-spine-line { display: none; }
        ${S} .aw-book-ribbon-grip, ${S} .aw-book-ribbon { display: none; }
        ${S} .aw-codex-head {
          position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px;
          padding: 5px 36px 5px 8px;
        }
        ${S} .aw-codex-head::before { display: none; }
        ${S} .aw-codex-head > .aw-card-title { flex: 1 1 100%; min-width: 0; font-size: calc(13px * var(--aw-font-scale, 1)); gap: 4px; }
        ${S} .aw-codex-head-actions {
          flex: 1 1 100%; min-width: 0; max-width: 100%;
          flex-wrap: nowrap !important; gap: 4px !important;
          overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
        }
        ${S} .aw-codex-head-actions::-webkit-scrollbar { display: none; }
        ${S} .aw-codex-head-actions > * { flex: 0 0 auto; }
        ${S} .aw-codex-head .aw-chip { height: 22px; padding: 0 7px; font-size: calc(11px * var(--aw-font-scale, 1)); }
        ${S} .aw-codex-head .aw-close-btn {
          position: absolute; top: 4px; right: 5px; z-index: 4;
          width: 24px; height: 24px; padding: 0; margin: 0; font-size: 15px; line-height: 1;
          display: inline-flex; align-items: center; justify-content: center;
        }
        ${S} .aw-codex-token-bar { padding: 2px 8px; }
        ${S} .aw-book-mobile-bar {
          display: flex; align-items: center; gap: 5px; height: 30px; flex: 0 0 30px;
          padding: 2px 8px; border-bottom: 1px dashed var(--aw-book-line); background: var(--aw-book-page-bg);
        }
        ${S} .aw-book-mobile-bar .aw-chip { height: 24px; padding: 0 7px; font-size: calc(11px * var(--aw-font-scale, 1)); }
        ${S} .aw-book-mobile-position { margin-left: auto; font-size: calc(11px * var(--aw-font-scale, 1)); color: var(--aw-book-muted); font-variant-numeric: tabular-nums; }
        ${S} .aw-book-mobile-nav { display: inline-flex; gap: 4px; }
        ${S}[data-aw-book-view="master"] .aw-book-mobile-bar,
        ${S}[data-aw-book-view="studio"] .aw-book-mobile-bar { display: none; }
        ${S} .aw-book-spread > [data-aw-codex-body="1"] { position: relative; display: block; height: 100%; overflow: hidden; }
        ${S} .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-list { grid-column: auto; grid-row: auto; }
        ${S}[data-aw-book-view="master"] .aw-book-spread > [data-aw-codex-body="1"] { display: flex; flex-direction: column; min-height: 0; height: 100%; overflow: hidden; }
        ${S}[data-aw-book-view="studio"] .aw-book-spread > [data-aw-codex-body="1"] { display: block; height: 100%; overflow-y: auto; overflow-x: hidden; }
        ${S} .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-reader {
          grid-column: 1; grid-row: 1; width: 100%; height: 100%; padding: 10px 11px 14px 12px;
        }
        ${S}[data-aw-book-view="spread"] .aw-book-spread > .aw-codex-filters {
          display: flex !important; position: absolute; z-index: 22; top: 0; left: 0; bottom: auto;
          box-sizing: border-box; width: min(92%, 380px); min-height: 0; max-height: min(46%, 240px); overflow-y: auto; overflow-x: hidden;
          padding: 7px 10px; gap: 4px 5px; border-right: 1px solid var(--aw-book-line); border-bottom: 1px dashed var(--aw-book-line);
          background: var(--aw-book-page-bg); box-shadow: 8px 0 22px rgba(40,28,16,.12);
          transform: translateX(-104%); visibility: hidden;
          transition: transform 220ms cubic-bezier(.22,1,.36,1), visibility 0s linear 220ms;
        }
        ${S}[data-aw-book-view="spread"] .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-list {
          position: absolute; z-index: 21; top: var(--aw-mobile-filters-h, 112px); bottom: 0; left: 0;
          box-sizing: border-box; width: min(92%, 380px);
          padding: 8px 10px 16px; border-right: 1px solid var(--aw-book-line); background: var(--aw-book-page-bg);
          box-shadow: 8px 0 22px rgba(40,28,16,.12);
          transform: translateX(-104%); visibility: hidden;
          transition: transform 220ms cubic-bezier(.22,1,.36,1), visibility 0s linear 220ms;
        }
        ${S}[data-aw-mobile-drawer="open"] .aw-book-spread > .aw-codex-filters,
        ${S}[data-aw-mobile-drawer="open"] .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-list {
          transform: none; visibility: visible; transition: transform 220ms cubic-bezier(.22,1,.36,1), visibility 0s;
        }
        ${S} .aw-book-spread > .aw-codex-filters .aw-codex-search { width: 100%; margin-left: 0; }
        ${S} .aw-book-spread > .aw-codex-filters .aw-codex-filter-btns { gap: 3px 4px; }
        ${S} .aw-book-spread > .aw-codex-filters .aw-chip { height: 21px; padding: 0 6px; font-size: calc(11px * var(--aw-font-scale, 1)); }
        ${S} .aw-book-drawer-scrim {
          display: block; position: absolute; z-index: 20; inset: 0; background: rgba(22,16,10,.30);
          backdrop-filter: none; opacity: 0; pointer-events: none; transition: opacity 220ms ease;
        }
        ${S}[data-aw-mobile-drawer="open"] .aw-book-drawer-scrim { opacity: 1; pointer-events: auto; }
        ${S} .aw-codex-list .aw-codex-item {
          flex-wrap: wrap; align-items: flex-start; row-gap: 4px; column-gap: 8px; padding: 8px 10px;
        }
        ${S} .aw-codex-list .aw-codex-item > .aw-codex-item-main { flex: 1 1 100%; min-width: 0; }
        ${S} .aw-codex-list .aw-codex-item > .aw-codex-item-main > b { display: block; overflow-wrap: anywhere; }
        ${S} .aw-codex-list .aw-codex-item > .aw-codex-item-badge { flex: 0 0 auto; max-width: 100%; display: inline-flex; }
        ${S} .aw-codex-list .aw-codex-item > .aw-codex-item-badge .aw-tag-pill { max-width: 100%; white-space: normal; }
        ${S} .aw-codex-foot, ${S} .aw-codex-resize-grip, ${S} .aw-codex-resize-edge, ${S} .aw-codex-max-btn, ${S} .aw-codex-pop-row--desktop, ${S} .aw-master-codex-size-row { display: none !important; }
        ${S} .aw-codex-pop-menu { right: 8px; left: auto; max-width: calc(100vw - 16px); }
        ${S} .aw-phenology-columns { gap: 3px; }
        ${S} .aw-ndim-matrix-grid { grid-template-columns: minmax(0, 1fr); }
`;
}

function getAwCodexCss() {
  return `
      #__aw_codex_modal__ {
        color-scheme: light;
        --aw-book-page-bg: var(--aw-host-card-bg, #faf5ea);
        --aw-book-page-deep: var(--aw-host-page-deep, #f3ead7);
        --aw-book-jacket: linear-gradient(145deg, var(--aw-host-jacket-hi, #2d241d), var(--aw-host-jacket-lo, #1f1914));
        --aw-book-jacket-solid: var(--aw-host-jacket-hi, #2d241d);
        --aw-book-brass: var(--aw-host-brass, #9a7438);
        --aw-book-brass-light: var(--aw-host-brass-light, #c4a062);
        --aw-book-ink: var(--aw-host-ink, #2b2117);
        --aw-book-muted: var(--aw-host-muted, #6f5d47);
        --aw-book-line: var(--aw-host-line, rgba(154, 116, 56, 0.34));
        --aw-book-spine-opacity: 0.72;
        --theme-card-bg: var(--aw-book-page-bg);
        --theme-card-border: var(--aw-book-line);
        --theme-surface-muted: color-mix(in srgb, var(--aw-book-page-deep) 58%, transparent);
        --theme-text-primary: var(--aw-book-ink);
        --theme-text-secondary: var(--aw-book-muted);
        --theme-text-muted: color-mix(in srgb, var(--aw-book-muted) 82%, transparent);
        --theme-primary-bg: var(--aw-book-brass);
        --theme-primary-text: var(--aw-host-primary-text, #fffaf0);
        position: fixed;
        left: var(--aw-codex-left, 0px);
        top: var(--aw-codex-top, 0px);
        transform: var(--aw-codex-transform, none);
        z-index: ${Z_LAYER.CODEX_MODAL};
        width: min(var(--aw-codex-w, 820px), calc(100vw - 24px));
        height: min(var(--aw-codex-h, 580px), calc(100vh - 24px));
        min-width: 0; min-height: 0;
        display: grid; grid-template-columns: minmax(0, 1fr) 28px; grid-template-rows: minmax(0, 1fr);
        overflow: visible;
        border: 0; border-radius: 12px;
        background: transparent;
        color: var(--theme-text-primary, #2b2117);
        text-shadow: none;
        font: 12px/1.55 "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif;
        -webkit-font-smoothing: auto;
        -moz-osx-font-smoothing: auto;
        text-rendering: auto;
        font-synthesis: none;
        box-shadow: none;
        backdrop-filter: none;
        pointer-events: auto;
        animation: awBookSpreadOpen 250ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      #__aw_codex_modal__:not([data-aw-closed="1"]):not([style*="display: none"]):not([style*="display:none"]) { display: grid !important; }
      #__aw_codex_modal__[data-aw-top-portal="1"] { z-index: ${Z_LAYER.CODEX_MODAL}; }
      #__aw_lightbox__, #__aw_img_lightbox__ { z-index: ${Z_LAYER.LIGHTBOX}; }
      .aw-codex-domain-tab--end { margin-left: auto; position: relative; }
      .aw-codex-domain-tab--end .aw-red-dot { right: 2px; top: 3px; }
      #__aw_codex_modal__[data-aw-book-view="master"] .aw-book-spread > [data-aw-codex-body="1"] { display: flex; flex-direction: column; grid-column: 1 / -1; grid-row: 1 / -1; height: 100%; min-height: 0; overflow: hidden; }
      #__aw_codex_modal__[data-aw-book-view="master"] .aw-codex-body > .aw-master-workbench { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; touch-action: pan-y; -webkit-overflow-scrolling: touch; padding: 12px 16px 18px; }
      .aw-master-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 32px; row-gap: 0; align-items: start; }
      .aw-master-col { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
      .aw-master-card { min-width: 0; padding: 10px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,.07)) 58%, transparent); box-shadow: 0 5px 16px rgba(40,28,16,.08); scroll-margin-top: 48px; }
      .aw-master-card > h3 { margin: 0 0 7px; padding-bottom: 5px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent); font: 700 calc(12px * var(--aw-font-scale, 1))/1.4 "Noto Serif SC", "Microsoft YaHei", serif; color: var(--theme-text-primary, #2b2015); }
      @media (min-width: 760px) { .aw-master-grid { column-gap: 32px; } }
      @media (max-width: 759px) { .aw-master-grid { grid-template-columns: minmax(0, 1fr); } }
      @media (max-width: 380px) {
        #__aw_codex_modal__ { min-width: 0; width: calc(100vw - 8px); height: calc(100vh - 8px); height: calc(100dvh - 8px); max-height: calc(100vh - 8px); max-height: calc(100dvh - 8px); }
      }
      .aw-codex-head { cursor: move; user-select: none; }
      .aw-codex-max-btn { display: inline-flex; align-items: center; justify-content: center; padding: 0; }
      .aw-codex-max-btn[aria-pressed="true"] { color: var(--theme-primary-bg); border-color: color-mix(in srgb, var(--theme-primary-bg) 55%, transparent); }
      .aw-codex-resize-edge {
        position: absolute; z-index: 16; touch-action: none; user-select: none; background: transparent;
      }
      .aw-codex-resize-edge--n { top: -4px; left: 16px; right: 16px; height: 10px; cursor: ns-resize; }
      .aw-codex-resize-edge--s { bottom: -4px; left: 16px; right: 34px; height: 10px; cursor: ns-resize; }
      .aw-codex-resize-edge--w { left: -4px; top: 16px; bottom: 16px; width: 10px; cursor: ew-resize; }
      .aw-codex-resize-edge--e { right: -5px; top: 16px; bottom: 30px; width: 11px; z-index: 7; cursor: ew-resize; }
      .aw-codex-resize-edge--nw { top: -6px; left: -6px; width: 18px; height: 18px; z-index: 18; cursor: nwse-resize; }
      .aw-codex-resize-edge--ne { top: -6px; right: -6px; width: 18px; height: 18px; z-index: 18; cursor: nesw-resize; }
      .aw-codex-resize-edge--sw { bottom: -6px; left: -6px; width: 20px; height: 20px; z-index: 18; cursor: nesw-resize; }
      .aw-codex-resize-edge--se { right: -6px; bottom: -6px; width: 34px; height: 28px; z-index: 18; cursor: nwse-resize; }
      .aw-codex-foot {
        flex-shrink: 0;
        display: flex; align-items: center; justify-content: flex-end; gap: 8px;
        padding: 3px 7px 4px;
        border-top: 1px dashed color-mix(in srgb, var(--aw-book-line, rgba(154, 116, 56, 0.34)) 65%, transparent);
        background: color-mix(in srgb, var(--aw-book-page-bg, rgba(248, 241, 226, 0.96)) 96%, var(--aw-book-page-deep, #f3ead7));
        border-radius: 0 0 6px 6px;
      }
      .aw-codex-resize-grip {
        position: static; float: none; margin: 0;
        width: 22px; height: 22px; flex-shrink: 0; z-index: 4;
        display: inline-flex; align-items: center; justify-content: center;
        border-radius: 6px; cursor: nwse-resize; touch-action: none; user-select: none;
        font-size: 12px; font-weight: 700; line-height: 1; opacity: 0.85;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248,241,226,0.96)) 92%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 65%, transparent);
        color: var(--theme-text-secondary, #5c4935);
        box-shadow: 0 2px 6px rgba(0,0,0,0.16);
      }
      .aw-codex-resize-grip:hover { opacity: 1; color: var(--theme-primary-bg); border-color: var(--theme-primary-bg); }
      .aw-codex-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        padding: 9px 12px; border-bottom: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      }
      .aw-codex-token-bar { padding: 4px 12px 0; }
      .aw-codex-filters {
        display: flex; flex-direction: column; flex-wrap: nowrap; gap: 5px; align-items: stretch; min-width: 0; max-width: 100%; overflow-x: hidden;
        padding: 7px 12px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      #__aw_codex_modal__ .aw-codex-filter-btns { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; width: 100%; min-width: 0; max-width: 100%; flex: 0 0 auto; }
      #__aw_codex_modal__ .aw-filter-select-lbl { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; margin: 0; font-size: calc(11px * var(--aw-font-scale, 1)); color: var(--aw-book-muted); }
      #__aw_codex_modal__ .aw-codex-filters select.aw-chip { width: auto; min-width: 0; max-width: min(185px, calc(100% - 34px)); overflow: hidden; text-overflow: ellipsis; background-color: color-mix(in srgb, var(--aw-book-page-deep) 62%, var(--aw-book-page-bg)); color: var(--aw-book-ink); border: 1px solid var(--aw-book-line); }
      #__aw_codex_modal__ .aw-codex-filter-btns label:has(select[data-aw-codex-sort]) { flex: 0 0 auto; }
      #__aw_codex_modal__ .aw-codex-filters select.aw-chip[data-aw-codex-sort] { width: auto; min-width: 112px; max-width: none; flex: 0 0 auto; overflow: visible; text-overflow: clip; white-space: nowrap; }
      .aw-codex-search {
        flex: 0 0 26px; width: 100%; min-width: 0; max-width: 100%; margin-left: 0; padding: 3px 9px; box-sizing: border-box; border-radius: 999px; font-size: calc(11px * var(--aw-font-scale, 1));
        border: 1px solid color-mix(in srgb, var(--aw-book-brass) 42%, var(--aw-book-line));
        background: color-mix(in srgb, var(--aw-book-page-deep) 52%, var(--aw-book-page-bg));
        color: var(--aw-book-ink);
        outline: none;
      }
      .aw-codex-search:focus { border-color: var(--aw-book-brass); box-shadow: 0 0 0 2px color-mix(in srgb, var(--aw-book-brass) 18%, transparent); }
      .aw-codex-body { flex: 1; min-height: 0; overflow: hidden; display: grid; grid-template-columns: var(--aw-workbench-cols, minmax(0, 1.05fr) minmax(0, 1.25fr)); }
      .aw-codex-list {
        min-height: 0; min-width: 0;
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 8px;
        border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        display: flex; flex-direction: column; gap: 6px;
      }
      .aw-codex-reader {
        min-height: 0; min-width: 0;
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 11px 13px;
      }
      .aw-codex-reader > * { flex-shrink: 0; }

      ${getAwBookThemeCss('#__aw_codex_modal__')}

      .aw-book-case {
        grid-column: 1; grid-row: 1; position: relative; min-width: 0; min-height: 0;
        display: flex; flex-direction: column; padding: 7px; border-radius: 12px;
        border: 1px solid color-mix(in srgb, var(--aw-book-brass-light) 58%, transparent);
        background: var(--aw-book-jacket);
        box-shadow: 0 18px 48px rgba(20, 14, 8, 0.42), 0 3px 0 color-mix(in srgb, var(--aw-book-jacket-solid) 82%, #000), inset 0 0 0 1px rgba(255, 246, 224, 0.10);
      }
      .aw-book-case::before, .aw-book-case::after {
        content: ''; position: absolute; width: 10px; height: 10px; pointer-events: none; z-index: 3;
        border-color: color-mix(in srgb, var(--aw-book-brass-light) 72%, transparent);
      }
      .aw-book-case::before { left: 3px; top: 3px; border-left: 1px solid; border-top: 1px solid; border-top-left-radius: 7px; }
      .aw-book-case::after { right: 3px; bottom: 3px; border-right: 1px solid; border-bottom: 1px solid; border-bottom-right-radius: 7px; }
      .aw-book-spread {
        position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; border-radius: 6px 6px 0 0;
        display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr);
        background:
          radial-gradient(circle at 0 0, color-mix(in srgb, var(--aw-book-brass) 5%, transparent), transparent 42%),
          radial-gradient(circle at 100% 100%, color-mix(in srgb, var(--aw-book-brass) 5%, transparent), transparent 42%),
          var(--aw-book-page-bg);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--aw-book-ink) 10%, transparent), inset 0 0 28px rgba(93, 68, 35, 0.05);
      }
      .aw-book-spread > [data-aw-codex-body="1"] { display: contents; }
      .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-list { grid-column: 1; grid-row: 2; padding: 8px 14px 14px 14px; border-right: 0; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--aw-book-brass) 38%, transparent) transparent; }
      .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-reader { grid-column: 2; grid-row: 1 / span 2; box-sizing: border-box; padding: 14px 16px 18px 18px; }
      .aw-book-spread > .aw-codex-filters {
        position: relative; z-index: 7; grid-column: 1; grid-row: 1; box-sizing: border-box;
        min-height: 0; padding: 8px 14px 10px 14px; border-bottom: 1px dashed var(--aw-book-line);
        background: var(--aw-book-page-bg);
      }
      #__aw_codex_modal__[data-aw-book-view="master"] .aw-book-spread > .aw-codex-filters,
      #__aw_codex_modal__[data-aw-book-view="studio"] .aw-book-spread > .aw-codex-filters { display: none !important; }
      #__aw_codex_modal__[data-aw-book-view="studio"] .aw-book-spread > [data-aw-codex-body="1"] { display: flex; flex-direction: column; grid-column: 1 / -1; grid-row: 1 / -1; min-width: 0; min-height: 0; height: 100%; overflow: hidden; }
      #__aw_codex_modal__[data-aw-book-view="studio"] .aw-book-spread > [data-aw-codex-body="1"].aw-covenant-wrap { display: flex; flex-direction: column; align-items: center; justify-content: flex-start; width: 100%; box-sizing: border-box; overflow-y: auto; }
      #__aw_codex_modal__[data-aw-book-view="studio"] .aw-book-spine-line { opacity: .48; }
      #__aw_codex_modal__[data-aw-book-view="studio"]:has(.aw-covenant-wrap) .aw-book-spine-line,
      .aw-book-spread:has(.aw-covenant-wrap) .aw-book-spine-line { opacity: 0; pointer-events: none; transition: none; }
      .aw-book-spine-line {
        position: absolute; z-index: 5; left: 50%; top: 0; bottom: 0; width: 28px; transform: translateX(-50%);
        pointer-events: none; opacity: var(--aw-book-spine-opacity);
        background: linear-gradient(90deg, rgba(48,34,18,0) 0%, rgba(48,34,18,.06) 36%, rgba(36,24,12,.15) 50%, rgba(48,34,18,.05) 64%, rgba(48,34,18,0) 100%);
        transition: opacity 250ms ease;
      }
      #__aw_codex_modal__[data-aw-book-view="master"] .aw-book-spine-line { opacity: .32; }
      .aw-codex-head {
        position: relative; padding: 7px 12px 8px; border-bottom: 3px double var(--aw-book-line);
        background: color-mix(in srgb, var(--aw-book-page-bg) 94%, var(--aw-book-brass-light));
      }
      .aw-codex-head::before {
        content: '✦'; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
        color: var(--aw-book-brass); opacity: .38; font-size: calc(10px * var(--aw-font-scale, 1)); pointer-events: none;
      }
      .aw-codex-token-bar { padding: 3px 12px 2px; border-bottom: 1px dashed color-mix(in srgb, var(--aw-book-line) 62%, transparent); background: var(--aw-book-page-bg); }
      .aw-codex-token-bar .aw-token-details:not([open]) > .aw-token-breakdown { display: none !important; }
      .aw-codex-token-bar .aw-mod-token-stats { margin: 0; font-size: calc(11px * var(--aw-font-scale, 1)); }
      /* 隔离酒馆宿主全局 details/summary 黑框：Token 公示折叠壳与标题保持无边框、无原生三角 */
      #__aw_codex_modal__ .aw-codex-token-bar .aw-token-details {
        border: 0; margin-inline: 0; background: transparent; box-shadow: none;
      }
      #__aw_codex_modal__ .aw-codex-token-bar .aw-token-details > summary {
        margin: 0; padding: 0; border: 0; background: transparent; box-shadow: none; list-style: none;
      }
      #__aw_codex_modal__ .aw-codex-token-bar .aw-token-details > summary::-webkit-details-marker { display: none; }
      #__aw_codex_modal__ .aw-codex-token-bar .aw-token-details > summary::marker { content: ''; }
      #__aw_codex_modal__ .aw-codex-domain-tabs {
        grid-column: 2; grid-row: 1; display: flex; flex-direction: column; align-items: stretch; gap: 5px;
        padding: 18px 0; min-height: 0; max-width: none; overflow: visible; overflow-x: visible; overflow-y: visible;
        z-index: 8; background: transparent; border: 0; flex-wrap: nowrap; cursor: default; pointer-events: none; user-select: none;
      }
      #__aw_codex_modal__ .aw-codex-domain-tabs .aw-chip {
        box-sizing: border-box; pointer-events: auto;
        width: 28px; min-height: 54px; height: auto; margin: 0 0 0 -2px; padding: 9px 4px 9px 2px;
        display: flex; align-items: center; justify-content: center;
        writing-mode: vertical-rl; text-orientation: upright; letter-spacing: 2px;
        font: 600 calc(12px * var(--aw-font-scale, 1))/1.1 "Noto Serif SC", "Microsoft YaHei", serif;
        border-radius: 0 6px 6px 0; border: 1px solid color-mix(in srgb, var(--aw-book-brass-light) 52%, var(--aw-book-line)); border-left: 0;
        background: linear-gradient(90deg, color-mix(in srgb, var(--aw-book-jacket-solid) 34%, var(--aw-book-page-deep)) 0%, var(--aw-book-page-deep) 42%, color-mix(in srgb, var(--aw-book-page-bg) 86%, var(--aw-book-brass-light)) 100%);
        color: var(--aw-book-muted);
        box-shadow: inset -2px 0 0 color-mix(in srgb, var(--aw-book-brass) 42%, transparent), 2px 3px 7px rgba(20, 14, 8, 0.22);
        transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
      }
      #__aw_codex_modal__ .aw-codex-domain-tabs .aw-chip:hover:not(:disabled):not(.aw-chip--on) { transform: translateX(1px); color: var(--aw-book-ink); box-shadow: inset -2px 0 0 var(--aw-book-brass), 2px 3px 7px rgba(20, 14, 8, 0.22); }
      #__aw_codex_modal__ .aw-codex-domain-tabs .aw-chip.aw-chip--on {
        width: 36px; margin-left: -8px; padding-left: 8px; padding-right: 5px; z-index: 12; position: relative;
        background: linear-gradient(90deg, var(--aw-book-page-bg) 0%, var(--aw-book-page-bg) 80%, color-mix(in srgb, var(--aw-book-page-bg) 82%, var(--aw-book-brass-light)) 100%);
        color: var(--aw-book-ink); font-weight: 700; border-color: color-mix(in srgb, var(--aw-book-brass) 72%, transparent); border-left: 0;
        box-shadow: inset -3px 0 0 var(--aw-book-brass), 3px 3px 8px rgba(20, 14, 8, 0.20); transform: none;
      }
      #__aw_codex_modal__ .aw-codex-domain-tabs .aw-codex-domain-tab--end { margin-top: auto; margin-bottom: 24px; }
      #__aw_codex_modal__ .aw-codex-domain-tabs .aw-codex-domain-tab--end .aw-red-dot { right: 2px; top: 3px; }
      .aw-book-mobile-bar { display: none; }
      .aw-book-drawer-scrim { display: none; }
      .aw-master-card { background: color-mix(in srgb, var(--aw-book-page-deep) 42%, transparent); border-color: var(--aw-book-line); }
      .aw-master-card > h3 { border-bottom-color: var(--aw-book-line); }
      #__aw_codex_modal__ .aw-master-input { margin: 0; width: auto; max-width: 100%; height: 25px; padding: 2px 8px; border-radius: 6px; border: 1px solid var(--aw-book-line); background: color-mix(in srgb, var(--aw-book-page-deep) 56%, var(--aw-book-page-bg)); color: var(--aw-book-ink); font-size: calc(11px * var(--aw-font-scale, 1)); outline: none; }
      #__aw_codex_modal__, #__aw_codex_modal__ .aw-codex-list, #__aw_codex_modal__ .aw-codex-reader, #__aw_codex_modal__ .aw-codex-filters, #__aw_codex_modal__ [data-aw-codex-body="1"], #__aw_codex_modal__ .aw-master-workbench, #__aw_codex_modal__ .aw-dev-form, #__aw_codex_modal__ .aw-dev-preview, #__aw_codex_modal__ .aw-covenant-wrap, #__aw_codex_modal__ textarea { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--aw-book-brass) 42%, transparent) transparent; }
      #__aw_codex_modal__ ::-webkit-scrollbar { width: 6px; height: 6px; }
      #__aw_codex_modal__ ::-webkit-scrollbar-track, #__aw_codex_modal__ ::-webkit-scrollbar-corner { background: transparent; }
      #__aw_codex_modal__ ::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--aw-book-brass) 40%, transparent); border-radius: 999px; border: 1px solid transparent; background-clip: padding-box; }
      #__aw_codex_modal__ ::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--aw-book-brass) 65%, transparent); background-clip: padding-box; }
      #__aw_codex_modal__ .aw-mod-row { min-width: 0; }
      #__aw_codex_modal__ .aw-mod-info { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
      #__aw_codex_modal__ .aw-mod-desc { overflow-wrap: anywhere; }
      #__aw_codex_modal__ label { color: var(--aw-book-muted); margin: 0; }
      #__aw_codex_modal__ summary { color: var(--aw-book-ink); }
      /* 宿主 details/summary 全局边框隔离：仅清掉无设计边框的折叠壳，保留 .aw-resource-geo-details / .aw-dev-rule-box / 行内边框与委托折页标题分隔线 */
      #__aw_codex_modal__ :is(.aw-mod-details, .aw-mf-fold) { border: 0; box-shadow: none; }
      #__aw_codex_modal__ details[open] > summary { border-bottom: 0; }
      #__aw_codex_modal__ select:not(.aw-chip), #__aw_codex_modal__ input[type="text"]:not(.aw-codex-search):not(.aw-master-input), #__aw_codex_modal__ input[type="number"], #__aw_codex_modal__ textarea { background: color-mix(in srgb, var(--aw-book-page-deep) 58%, var(--aw-book-page-bg)); color: var(--aw-book-ink); border: 1px solid var(--aw-book-line); margin: 0; }
      .aw-book-spread > [data-aw-codex-body="1"] > :is(.aw-codex-list, .aw-codex-reader) { animation: awBookPageTurnFade 160ms ease-out both; }
      @keyframes awBookSpreadOpen {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes awBookPageTurnFade { from { opacity: .35; } to { opacity: 1; } }
      .aw-codex-item {
        content-visibility: auto; contain-intrinsic-size: auto 42px;
        contain-intrinsic-size: auto 56px;
        flex-shrink: 0;
        display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; cursor: pointer; text-align: left;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 60%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-codex-item--sel { border-color: var(--theme-primary-bg); box-shadow: 0 0 0 1px color-mix(in srgb, var(--theme-primary-bg) 40%, transparent); }
      .aw-codex-item > .aw-codex-item-main { flex: 1 1 auto; min-width: 0; font-size: calc(14px * var(--aw-font-scale, 1)); line-height: 1.48; }
      .aw-codex-item > .aw-codex-item-main > b { display: block; font-size: calc(14px * var(--aw-font-scale, 1)); font-weight: 700; line-height: 1.48; overflow-wrap: anywhere; }
      .aw-codex-item > .aw-codex-item-main > .aw-note-muted { display: block; font-size: calc(12px * var(--aw-font-scale, 1)); line-height: 1.45; margin-top: 3px; overflow-wrap: anywhere; }
      .aw-codex-item > .aw-codex-item-badge { flex: 0 0 auto; display: inline-flex; align-items: center; min-width: 0; white-space: nowrap; }
      .aw-codex-item > .aw-codex-item-badge .aw-tag-pill { font-size: calc(11.5px * var(--aw-font-scale, 1)); white-space: nowrap; }
      .aw-book-ribbon-grip, .aw-book-ribbon {
        position: absolute; z-index: 30; left: calc((100% - 28px) / 2); bottom: -19px;
        width: 24px; height: 20px; transform: translateX(-50%); cursor: grab; touch-action: none;
        clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 68%, 0 100%);
        background: linear-gradient(180deg, #6b1212 0%, #991b1b 46%, #7f1d1d 100%);
        box-shadow: inset 0 1px 0 rgba(255, 224, 214, 0.30), inset -2px 0 3px rgba(36, 6, 6, 0.48), inset 2px 0 3px rgba(255, 175, 165, 0.18);
        filter: drop-shadow(0 3px 5px rgba(28, 6, 6, 0.46));
        transition: filter 150ms ease, background 150ms ease;
      }
      .aw-book-ribbon-grip:hover, .aw-book-ribbon:hover {
        background: linear-gradient(180deg, #7f1d1d 0%, #b91c1c 50%, #991b1b 100%);
        filter: drop-shadow(0 4px 7px rgba(120, 18, 18, 0.56)) brightness(1.08);
      }
      .aw-book-ribbon-grip:active, .aw-book-ribbon:active { cursor: grabbing; }
      .aw-codex-item--locked { opacity: 0.72; }
      #__aw_codex_modal__ .aw-codex-item--guaranteed-masked {
        opacity: 0.92;
      }
      #__aw_codex_modal__ .aw-codex-item--guaranteed-masked > .aw-codex-item-main > b {
        color: #5b338a;
      }
      .aw-codex-detail-card { position: relative; display: flex; flex-direction: column; }
      [data-aw-codex-domain="commission"] :is(.aw-codex-resize-edge--e, .aw-codex-resize-edge--ne, .aw-codex-resize-edge--se) { right: 0; }
      [data-aw-comm-status] :is(.aw-codex-detail-head, .aw-codex-detail-chips) { margin-inline: 0; padding-inline: 0; }
      .aw-comm-tendency-bar { display: flex; align-items: center; gap: 3px; width: 100%; min-width: 0; flex-wrap: nowrap; }
      .aw-comm-tendency-btn { display: inline-flex; align-items: center; gap: 2px; padding: 2px 5px; font-size: calc(11px * var(--aw-font-scale, 1)); flex: 0 1 auto; min-width: 0; white-space: nowrap; }
      .aw-comm-view-select { margin-left: auto; max-width: 82px; min-width: 0; padding: 2px 4px; font-size: calc(11px * var(--aw-font-scale, 1)); }
      .aw-comm-pending-pill { border-color: color-mix(in srgb, var(--aw-book-brass, #9a7438) 45%, transparent); color: var(--aw-book-brass, #9a7438); font-weight: 600; }
      .aw-comm-pending-pill--warn { border-style: dashed; }
      .aw-codex-detail-head {
        position: sticky; top: -14px; z-index: 15;
        margin: -6px -4px 0; padding: 8px 4px 6px;
        background: var(--aw-book-page-bg, #faf5ea);
        border-bottom: 1px solid color-mix(in srgb, var(--aw-book-line, rgba(154, 116, 56, 0.34)) 65%, transparent);
      }
      .aw-codex-detail-chips {
        position: sticky; top: calc(24px * var(--aw-font-scale, 1)); z-index: 14;
        margin: 0 -4px; padding: 5px 4px 6px;
        background: var(--aw-book-page-bg, #faf5ea);
        border-bottom: 1px dashed color-mix(in srgb, var(--aw-book-line, rgba(154, 116, 56, 0.34)) 55%, transparent);
        box-shadow: 0 4px 10px -4px rgba(40, 28, 16, 0.08);
      }
      .aw-lore-quote {
        margin-top: 8px; padding: 8px 10px; border-radius: 8px; font-style: italic; line-height: 1.68; font-size: calc(12px * var(--aw-font-scale, 1));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 80%, transparent);
        border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg) 70%, transparent);
      }
      .aw-lore-meta {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px; display: flex; flex-direction: column; gap: 4px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 65%, transparent);
        font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.55;
      }
      .aw-resource-compact-summary {
        margin-top: 5px; padding: 5px 9px; border-radius: 7px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 26%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 68%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.5;
      }
      .aw-resource-geo-details {
        margin-top: 6px; border-radius: 8px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.05)) 55%, transparent);
      }
      .aw-resource-geo-details:not([open]) > .aw-lore-meta { display: none !important; }
      .aw-resource-geo-summary {
        cursor: pointer; user-select: none; list-style: none;
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 4px 9px; font-size: calc(11px * var(--aw-font-scale, 1)); font-weight: 700;
        color: var(--aw-book-brass, #b8924a);
      }
      .aw-resource-geo-summary::-webkit-details-marker { display: none; }
      .aw-resource-geo-summary::after { content: '▾'; font-size: calc(11px * var(--aw-font-scale, 1)); opacity: 0.78; transition: transform 150ms ease; }
      .aw-resource-geo-details[open] > .aw-resource-geo-summary::after { transform: rotate(180deg); }
      .aw-resource-geo-details > .aw-lore-meta {
        margin-top: 0; border: 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        border-radius: 0 0 8px 8px; background: transparent;
      }
      .aw-lore-chip {
        display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: calc(11px * var(--aw-font-scale, 1)); font-weight: 700; margin-right: 5px;
        background: color-mix(in srgb, var(--theme-primary-bg) 13%, transparent);
        color: var(--theme-primary-bg);
      }
      .aw-lore-sec {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        font-size: calc(12px * var(--aw-font-scale, 1)); line-height: 1.68;
      }
      .aw-lore-hook {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px;
        background: color-mix(in srgb, var(--theme-primary-bg) 8%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg) 24%, transparent);
        font-size: calc(12px * var(--aw-font-scale, 1)); line-height: 1.64;
      }
      .aw-lore-lbl { font-size: calc(11px * var(--aw-font-scale, 1)); font-weight: 800; letter-spacing: 0.4px; color: var(--theme-primary-bg); margin-bottom: 3px; }
      .aw-lore-txt { white-space: pre-wrap; }
      .aw-lore-para { white-space: pre-wrap; line-height: 1.7; font-size: calc(12px * var(--aw-font-scale, 1)); margin-top: 6px; }
      .aw-radar-toggle {
        margin-top: 7px; width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 5px 9px; border-radius: 7px; cursor: pointer; font: inherit; font-size: calc(11px * var(--aw-font-scale, 1)); text-align: left;
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-radar-toggle > span:first-child { min-width: 0; word-break: keep-all; overflow-wrap: normal; }
      .aw-radar-toggle > .aw-note-muted { flex: 0 0 auto; white-space: nowrap; }
      .aw-radar-toggle:hover {
        border-color: var(--theme-primary-bg);
        background: color-mix(in srgb, var(--theme-primary-bg) 10%, transparent);
      }
      .aw-radar-panel {
        flex-shrink: 0;
        margin-top: 6px; padding: 9px 10px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
        display: flex; flex-direction: column; gap: 7px; font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-radar-grid {
        display: grid; grid-template-columns: 162px minmax(0, 1fr); gap: 8px; align-items: center;
      }
      @media (max-width: 540px) { .aw-radar-grid { grid-template-columns: 1fr; } }
      [data-aw-creature-radar-panel] { container-type: inline-size; }
      #__aw_codex_modal__[data-aw-codex-domain="creature"] {
        color: var(--theme-text-primary, #2b2015);
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      #__aw_codex_modal__ :is(.aw-card-title, .aw-mod-token-stats, button, select, input, label) {
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      #__aw_codex_modal__ .aw-codex-reader--parchment button.aw-creature-fragment { font-family: inherit; }
      [data-aw-creature-radar-panel] .aw-radar-formula {
        font-family: inherit; font-size: calc(11px * var(--aw-font-scale, 1)); white-space: normal; overflow-x: visible; overflow-wrap: anywhere;
      }
      .aw-creature-pool-summary {
        flex: none; margin: 0 0 5px; padding: 4px 6px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.45;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
        border-radius: 6px; overflow-wrap: anywhere; min-width: 0;
      }
      .aw-creature-pool-summary--journal { background: color-mix(in srgb, var(--theme-primary-bg) 7%, transparent); }
      .aw-creature-pool-summary--parchment { background: color-mix(in srgb, #ad854c 12%, transparent); }
      .aw-creature-pool-summary--minimal { border-width: 0 0 1px; border-radius: 0; }
      .aw-phenology-list, .aw-phenology-reader { min-width: 0; min-height: 0; }
      .aw-phenology-panel { min-width: 0; flex-shrink: 0; }
      .aw-phenology-panel h3 { margin: 0 0 2px; font-size: calc(11px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-primary-bg); }
      .aw-phenology-list .aw-codex-item { min-width: 0; }
      .aw-phenology-columns { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); align-items: end; gap: 6px; padding: 8px 4px 4px; }
      .aw-phenology-column { display: grid; justify-items: center; gap: 4px; color: var(--theme-text-secondary, #765f48); font-size: calc(11px * var(--aw-font-scale, 1)); }
      .aw-phenology-column strong { color: var(--theme-text-primary, #2b2015); font-size: calc(11px * var(--aw-font-scale, 1)); }
      .aw-phenology-column--focus { color: var(--theme-primary-bg); font-weight: 700; }
      .aw-phenology-track { position: relative; box-sizing: border-box; width: min(100%, 40px); height: 125px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 60%, transparent); border-radius: 5px; background: color-mix(in srgb, var(--theme-surface-muted, #e9dbbd) 55%, transparent); overflow: hidden; }
      .aw-phenology-column--focus .aw-phenology-track { border-color: var(--theme-primary-bg); outline: 1px solid var(--theme-primary-bg); }
      .aw-phenology-track i { position: absolute; inset: auto 0 0; }
      .aw-phenology-track b { position: absolute; left: 0; right: 0; border-top: 2px dashed #8d2f2f; filter: drop-shadow(0 1px #fff8e9); }
      .aw-phenology-detail { margin-top: 8px; }
      [data-aw-creature-radar-panel] .aw-radar-ax { grid-template-columns: 44px minmax(0, 1fr) auto; }
      [data-aw-creature-radar-panel] .aw-radar-ax > span,
      [data-aw-creature-radar-panel] .aw-lore-chip { white-space: nowrap; }
      @container (max-width: 268px) {
        [data-aw-creature-radar-panel] .aw-radar-grid { grid-template-columns: minmax(0, 1fr); }
      }
      .aw-radar-formula {
        font-family: Consolas, "Noto Sans SC", monospace; font-size: calc(11px * var(--aw-font-scale, 1)); padding: 4px 7px; border-radius: 5px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 65%, transparent);
      }
      .aw-radar-ax {
        display: grid; grid-template-columns: auto minmax(42px, 1fr) auto; align-items: center; gap: 6px; font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-radar-ax > span:first-child { white-space: nowrap; }
      .aw-radar-tips {
        margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 2px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.5;
      }
      .aw-creature-dossier { overflow-wrap: anywhere; }
      .aw-creature-heading { margin: 0 0 5px; font-style: normal; }
      #__aw_codex_modal__ .aw-creature-definition {
        border-width: 0 0 0 3px; border-left-style: solid; border-radius: 0;
        font-style: italic; background: transparent;
      }
      .aw-creature-child { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
      .aw-creature-child > .aw-lore-txt { width: 100%; min-width: 0; margin: 0; line-height: 1.66; }
      .aw-creature-child-name { max-width: 100%; margin: 0; align-self: flex-start; }
      .aw-creature-items { display: grid; gap: 9px; }
      #__aw_codex_modal__ .aw-creature-ecology {
        border: 0; background: color-mix(in srgb, var(--theme-surface-muted, #e9dbbd) 65%, transparent);
      }
      .aw-creature-abilities {
        margin-top: 9px; padding: 2px 0 2px 8px; font-size: calc(12px * var(--aw-font-scale, 1));
        border-left: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      }
      .aw-creature-taming {
        margin-top: 9px; padding: 4px 8px; font-size: calc(11px * var(--aw-font-scale, 1));
        border-block: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent);
      }
      .aw-creature-materials { border-style: dashed; }
      .aw-creature-fragment { min-width: 0; text-align: start; }
      button.aw-creature-fragment {
        font: inherit; color: inherit; border: 0; padding: 4px 2px; width: 100%;
        background: none; cursor: pointer; border-radius: 4px; transition: background-color 0.14s ease;
      }
      .aw-creature-mask {
        display: block; box-sizing: border-box; width: min(100%, var(--aw-mask-width));
        height: calc(var(--aw-mask-lines) * 0.85em); min-height: 12px;
        border-radius: 3px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #ab8758) 30%, transparent);
        background: repeating-linear-gradient(-25deg, transparent 0 4px, color-mix(in srgb, var(--theme-text-primary, #725130) 6%, transparent) 4px 5px),
          color-mix(in srgb, var(--theme-card-bg, #fff2da) 79%, var(--theme-card-border, #ab8758));
        box-shadow: inset 0 1px color-mix(in srgb, #fff7e5 28%, transparent);
      }
      button.aw-creature-fragment:hover .aw-creature-mask { border-color: var(--theme-primary-bg); }
      .aw-creature-fragment--peek {
        display: flex; flex-direction: column; align-items: stretch; gap: 3px;
        padding: 4px 7px; border-inline-start: 2px dotted var(--theme-card-border, #8b7355);
        background: color-mix(in srgb, var(--theme-card-border, #ab8758) 8%, transparent);
      }
      button.aw-creature-fragment.aw-creature-title-btn.aw-creature-fragment--peek {
        flex-direction: row; align-items: baseline; flex-wrap: wrap; gap: 6px;
      }
      .aw-peek-rehide-note {
        align-self: flex-end;
        font-family: "Noto Serif SC", "Songti SC", serif;
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        font-weight: 400;
        letter-spacing: 0.04em;
        line-height: 1.3;
        color: var(--theme-text-secondary, #6f5d47);
        opacity: 0.82;
        pointer-events: none;
      }
      .aw-peek-rehide-note--inline {
        align-self: baseline;
        margin-left: 2px;
      }
      button.aw-codex-peek-rehide-note {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        align-self: flex-end;
        margin: 3px 6px 4px auto;
        padding: 1px 4px;
        border: 0;
        background: transparent;
        cursor: pointer;
        pointer-events: auto;
        transition: color 140ms ease, opacity 140ms ease;
      }
      button.aw-codex-peek-rehide-note:hover {
        color: var(--theme-primary-bg);
        opacity: 1;
      }
      button.aw-creature-fragment:is(.aw-creature-fragment--peek, .aw-creature-fragment--manual):hover {
        background: color-mix(in srgb, var(--theme-primary-bg) 9%, transparent);
      }
      .aw-creature-fragment-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
      .aw-creature-title-mask {
        display: inline-flex; align-items: center; width: auto; max-width: 100%; padding: 2px 0;
      }
      .aw-creature-title-mask .aw-creature-mask {
        display: inline-block;
        min-width: 10.5em; width: 11.5em; height: 1.55em; min-height: 22px;
      }
      button.aw-creature-fragment.aw-creature-title-btn {
        display: inline-flex; align-items: center; width: auto; max-width: 100%;
        padding: 1px 6px; border-radius: 5px;
      }
      .aw-creature-confirm-overlay {
        position: absolute; inset: 0; z-index: 95;
        display: flex; align-items: center; justify-content: center;
        padding: 14px; box-sizing: border-box;
        border-radius: inherit; overflow: hidden;
        background: rgba(18, 13, 8, 0.34);
        backdrop-filter: none;
        pointer-events: auto;
      }
      .aw-creature-confirm {
        box-sizing: border-box;
        width: fit-content;
        min-width: min(260px, calc(100% - 24px));
        max-width: min(390px, calc(100% - 24px));
        padding: 14px 16px;
        border: 1px solid var(--aw-book-brass, var(--theme-card-border, #ab8758));
        border-radius: 10px;
        background: var(--aw-book-page-bg, var(--theme-card-bg, #faf2df));
        color: var(--aw-book-ink, var(--theme-text-primary, #2b2015));
        font: inherit;
        box-shadow: 0 12px 28px rgba(18, 13, 8, 0.30);
      }
      .aw-creature-confirm p { margin: 0 0 10px; line-height: 1.55; }
      .aw-creature-confirm-actions {
        display: flex; justify-content: flex-end; align-items: center;
        flex-wrap: nowrap; gap: 8px;
      }
      .aw-creature-confirm-actions .aw-chip {
        white-space: nowrap; flex-shrink: 0;
      }
      [data-aw-creature-theme="minimal"] :is(.aw-lore-sec:not(.aw-creature-ecology), .aw-lore-meta) {
        background: none; border: 0; padding-inline: 0;
      }
      .aw-codex-pop-wrap { position: relative; display: inline-flex; align-items: center; }
      .aw-codex-pop-menu {
        position: absolute; top: calc(100% + 4px); right: 12px; z-index: 40;
        display: flex; flex-direction: column; align-items: stretch; gap: 5px; padding: 7px 9px; border-radius: 9px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 55%, transparent);
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.99));
        box-shadow: 0 10px 26px rgba(0,0,0,0.28); cursor: default;
      }
      .aw-codex-pop-row { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; }
      .aw-codex-pop-lbl { flex: 0 0 auto; font-size: calc(11px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-text-secondary, #5c4935); min-width: 26px; }
      .aw-codex-pop-btns { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
      .aw-codex-subdrawer {
        width: 100%; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px;
        margin-top: 3px; padding-top: 5px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
      }
      .aw-cx-cnt { margin-left: 2px; font-size: calc(10px * var(--aw-font-scale, 1)); opacity: 0.78; font-weight: 600; }
      .aw-weight-seg {
        display: inline-flex; align-items: center; border-radius: 999px; overflow: hidden;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 50%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
      }
      .aw-seg-btn {
        border: none; background: transparent; cursor: pointer; font: inherit;
        padding: 2px 7px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.35;
        color: var(--theme-text-secondary, #5c4935); white-space: nowrap;
      }
      .aw-seg-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--theme-primary-bg) 10%, transparent); }
      .aw-seg-btn:disabled { opacity: 0.42; cursor: not-allowed; }
      .aw-seg-btn--on {
        background: var(--theme-primary-bg);
        color: var(--theme-primary-text, #fffaf0);
        font-weight: 700;
      }
      .aw-seg-btn--mute-on {
        background: color-mix(in srgb, #64748b 82%, #334155);
        color: #f8fafc;
        font-weight: 700;
      }
      .aw-seg-div {
        width: 1px; height: 12px; flex-shrink: 0;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
      }
      .aw-codex-reader--parchment {
        font-family: "Noto Serif SC", "Songti SC", serif;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(190,155,100,0.12)) 55%, transparent);
      }
      .aw-codex-reader--parchment .aw-lore-quote {
        border-left: 2px double var(--theme-primary-bg);
        border-right: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        border-radius: 2px; font-style: normal;
      }
      .aw-codex-reader--parchment .aw-lore-sec, .aw-codex-reader--parchment .aw-lore-meta {
        border-style: double; border-width: 3px; border-radius: 4px;
      }
      .aw-lore-scroll-div { text-align: center; font-size: calc(11px * var(--aw-font-scale, 1)); letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0; }
      .aw-codex-reader--archive .aw-lore-table {
        width: 100%; border-collapse: collapse; margin-top: 8px; font-size: calc(11px * var(--aw-font-scale, 1));
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
      }
      .aw-lore-table th, .aw-lore-table td {
        padding: 5px 7px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        vertical-align: top; text-align: left;
      }
      .aw-lore-table th {
        width: 74px; font-weight: 700; color: var(--theme-primary-bg);
        background: color-mix(in srgb, var(--theme-primary-bg) 7%, transparent);
      }
      .aw-codex-reader--minimal .aw-lore-para {
        font-family: "Consolas", "Noto Sans SC", monospace; font-size: calc(11px * var(--aw-font-scale, 1));
        padding: 8px 10px; border-radius: 6px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
      }
      #__aw_codex_modal__ [data-aw-comm-status] details {
        margin-inline: 0; box-shadow: none;
      }
      #__aw_codex_modal__ [data-aw-comm-status] .aw-lore-sec {
        background: transparent;
        border-color: color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        overflow-wrap: anywhere; line-height: 1.7;
      }
      #__aw_codex_modal__ .aw-codex-reader--minimal [data-aw-comm-status] :is(.aw-lore-sec, .aw-lore-meta) {
        background: none; border: 0; padding-inline: 0;
      }
      #__aw_codex_modal__ .aw-comm-refresh-alert {
        margin: 8px 0 0; padding: 6px 9px; border-radius: 7px;
        border: 1px dashed color-mix(in srgb, var(--aw-book-brass, #9a7438) 34%, transparent);
        background: color-mix(in srgb, var(--aw-book-brass, #9a7438) 7%, transparent);
        font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.62; color: var(--aw-book-ink);
        display: flex; align-items: center; gap: 6px; overflow-wrap: anywhere;
      }
      #__aw_codex_modal__ .aw-comm-paper-meta {
        font-size: calc(12px * var(--aw-font-scale, 1)); line-height: 1.65; overflow-wrap: anywhere;
      }
      #__aw_codex_modal__ .aw-comm-paper-meta b {
        color: var(--theme-text-secondary, var(--aw-book-muted, #6f5d47)); font-weight: 600;
      }
      #__aw_codex_modal__ [data-aw-comm-status] summary {
        list-style: none; cursor: pointer; user-select: none;
        display: flex; align-items: center; gap: 6px;
        margin: 0; padding: 0; border: 0; background: transparent; box-shadow: none;
      }
      #__aw_codex_modal__ [data-aw-comm-status] summary::-webkit-details-marker { display: none; }
      #__aw_codex_modal__ [data-aw-comm-status] summary::marker { content: ''; }
      #__aw_codex_modal__ [data-aw-comm-status] summary::after {
        content: '▾'; margin-left: auto; flex: 0 0 auto;
        font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1;
        color: var(--aw-book-brass, #9a7438); opacity: 0.72;
        transition: transform 150ms ease;
      }
      #__aw_codex_modal__ [data-aw-comm-status] details[open] > summary::after { transform: rotate(180deg); }
      #__aw_codex_modal__ .aw-comm-fold:not([open]) > .aw-comm-fold-body,
      #__aw_codex_modal__ .aw-comm-mat-item:not([open]) > .aw-comm-mat-body { display: none; }
      #__aw_codex_modal__ .aw-comm-fold-sum,
      #__aw_codex_modal__ .aw-comm-sec-h {
        font-family: "Noto Serif SC", "Microsoft YaHei", serif;
        font-size: calc(11.5px * var(--aw-font-scale, 1)); font-weight: 800; letter-spacing: 0.04em;
        color: var(--theme-primary-bg, var(--aw-book-brass, #9a7438));
      }
      #__aw_codex_modal__ .aw-comm-fold[open] > .aw-comm-fold-sum,
      #__aw_codex_modal__ .aw-comm-sec-h {
        margin-bottom: 6px; padding-bottom: 4px;
        border-bottom: 1px solid color-mix(in srgb, var(--aw-book-brass, #8b7355) 24%, transparent);
      }
      #__aw_codex_modal__ .aw-comm-extra-req { margin-top: 5px; }
      #__aw_codex_modal__ .aw-comm-occult-note {
        margin-top: 7px; padding: 6px 9px; border-radius: 6px;
        background: color-mix(in srgb, var(--aw-book-brass, #9a7438) 7%, transparent);
        border: 1px dashed color-mix(in srgb, var(--aw-book-brass, #9a7438) 24%, transparent);
        border-left: 2px solid color-mix(in srgb, var(--aw-book-brass, #9a7438) 56%, transparent);
        font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.66; overflow-wrap: anywhere;
      }
      #__aw_codex_modal__ .aw-comm-occult-note > b {
        color: var(--theme-primary-bg, var(--aw-book-brass, #9a7438)); font-weight: 700;
      }
      #__aw_codex_modal__ .aw-comm-mats-list { display: flex; flex-direction: column; gap: 7px; }
      #__aw_codex_modal__ .aw-comm-mat-item {
        padding: 2px 0 7px 10px; border-radius: 0;
        border: 0;
        border-left: 2px solid color-mix(in srgb, var(--aw-book-brass, #8b7355) 48%, transparent);
        border-bottom: 1px dotted color-mix(in srgb, var(--theme-card-border, #8b7355) 26%, transparent);
        background: transparent; overflow-wrap: anywhere;
      }
      #__aw_codex_modal__ .aw-comm-mat-item:last-child { border-bottom: 0; padding-bottom: 2px; }
      #__aw_codex_modal__ .aw-comm-mat-sum {
        font-size: calc(12px * var(--aw-font-scale, 1)); font-weight: 700; line-height: 1.45;
        color: var(--theme-text-secondary, var(--aw-book-muted, #6f5d47));
      }
      #__aw_codex_modal__ .aw-comm-mat-sum > .aw-icon-svg { color: var(--aw-book-brass, #9a7438); flex: 0 0 auto; }
      #__aw_codex_modal__ .aw-comm-mat-name { min-width: 0; }
      #__aw_codex_modal__ .aw-comm-mat-body { margin-top: 4px; font-size: calc(12px * var(--aw-font-scale, 1)); line-height: 1.68; }
      #__aw_codex_modal__ .aw-comm-mat-origin {
        margin-top: 4px; padding-top: 3px;
        border-top: 1px dotted color-mix(in srgb, var(--theme-card-border, #8b7355) 22%, transparent);
        font-size: calc(11px * var(--aw-font-scale, 1)); color: var(--aw-book-muted); line-height: 1.58; overflow-wrap: anywhere;
      }
      #__aw_codex_modal__ .aw-comm-mat-actions { margin-top: 5px; display: flex; align-items: center; }
      .aw-codex-img-box {
        margin-top: 8px;
        display: flex;
        flex-direction: column;
        gap: 0;
      }
      .aw-codex-img-box > .aw-codex-img-wrap { margin-top: 0; }
      .aw-codex-img-wrap {
        margin-top: 8px; border-radius: 9px; overflow: hidden; position: relative;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(0,0,0,0.08)) 65%, transparent);
        cursor: pointer;
      }
      .aw-codex-img { display: block; width: 100%; max-height: 170px; object-fit: cover; transition: transform 0.24s ease, filter 0.28s ease; }
      .aw-codex-img-wrap:not(.aw-codex-img-wrap--creature):hover .aw-codex-img { transform: scale(1.02); }
      .aw-codex-img-wrap--creature { background: #f3ead9; }
      .aw-codex-img-wrap--creature .aw-codex-img--contain { object-fit: contain; max-height: 240px; transform: none; }
      .aw-codex-img-wrap--silhouette { cursor: default; }
      .aw-codex-img-wrap--peekable { cursor: pointer; }
      .aw-codex-img-wrap--peekable:hover {
        border-color: color-mix(in srgb, var(--theme-primary-bg) 62%, transparent);
      }
      .aw-codex-img--silhouette { filter: brightness(0) drop-shadow(0 1px 2px rgba(255,255,255,0.22)); }
      .aw-codex-img-err {
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
        padding: 14px 12px; text-align: center; box-sizing: border-box;
        font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.45;
        color: var(--theme-text-muted, #7d6b56);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
      }
      .aw-codex-img-err-host {
        font-size: calc(10.5px * var(--aw-font-scale, 1)); opacity: 0.78;
      }
      .aw-codex-img-retry-btn {
        padding: 2px 9px; border-radius: 999px; cursor: pointer; font: inherit;
        font-size: calc(11px * var(--aw-font-scale, 1)); font-weight: 600;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 52%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fffaf0) 84%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-codex-img-retry-btn:hover {
        border-color: var(--theme-primary-bg); color: var(--theme-primary-bg);
      }
      @keyframes awPeekRevealImg {
        from { filter: brightness(0.18) saturate(0.4); }
        to { filter: none; }
      }
      .aw-codex-img--peek-revealed { animation: awPeekRevealImg 0.26s ease-out; }
      .aw-codex-zoom-btn {
        position: absolute; top: 7px; right: 7px; z-index: 3;
        width: 26px; height: 26px; padding: 0; border-radius: 7px;
        display: inline-flex; align-items: center; justify-content: center;
        border: 1px solid rgba(255, 245, 228, 0.34);
        background: rgba(20, 16, 12, 0.62);
        color: #fff8ec; cursor: pointer;
        backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
        opacity: 0.86;
        transition: opacity 0.16s ease, transform 0.16s ease, background-color 0.16s ease;
      }
      .aw-codex-img-wrap:hover .aw-codex-zoom-btn,
      .aw-codex-zoom-btn:hover,
      .aw-codex-zoom-btn:focus-visible {
        opacity: 1; transform: scale(1.06);
        background: rgba(20, 16, 12, 0.84);
      }
      .aw-codex-mask-actions {
        margin-top: 8px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      }
      #__aw_codex_modal__ .aw-tag-pill,
      #__aw_codex_modal__ .aw-chip {
        display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
        height: 22px; padding: 0 8px; border-radius: 999px; font-size: calc(11px * var(--aw-font-scale, 1));
        line-height: 1; vertical-align: middle; white-space: nowrap;
      }
      #__aw_codex_modal__ .aw-tag-pill { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
      #__aw_codex_modal__ .aw-codex-filters select.aw-chip { height: 22px; padding: 0 20px 0 8px; line-height: 20px; }
      #__aw_codex_modal__ .aw-weight-seg { display: inline-flex; align-items: center; box-sizing: border-box; height: 22px; border-radius: 999px; overflow: hidden; }
      #__aw_codex_modal__ .aw-seg-btn { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; height: 100%; padding: 0 8px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1; }
      .aw-chip-row > .aw-codex-mask-actions { display: contents; margin-top: 0; }
      .aw-chip:disabled {
        opacity: 0.45; cursor: not-allowed;
      }
      .aw-tag-pill[data-aw-rarity-tier="常见"] { color: #4b6043; background: rgba(75, 96, 67, 0.10); border: 1px solid rgba(75, 96, 67, 0.28); }
      .aw-tag-pill[data-aw-rarity-tier="偶见"] { color: #3d646b; background: rgba(61, 100, 107, 0.12); border: 1px solid rgba(61, 100, 107, 0.30); }
      .aw-tag-pill[data-aw-rarity-tier="罕见"] { color: #8c5828; background: rgba(180, 115, 45, 0.14); border: 1px solid rgba(180, 115, 45, 0.34); }
      .aw-tag-pill[data-aw-rarity-tier="奇珍"] { color: #6b3fa0; background: rgba(107, 63, 160, 0.14); border: 1px solid rgba(107, 63, 160, 0.34); }
      .aw-tag-pill[data-aw-rarity-tier="传说"] { color: #9a3412; background: rgba(194, 132, 45, 0.22); border: 1px solid rgba(154, 52, 18, 0.42); font-weight: 700; }
      .aw-cd-article { display: flex; flex-direction: column; gap: 7px; margin-top: 6px; }
      .aw-cd-meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 5px 10px; }
      .aw-cd-meta-cell { display: flex; align-items: baseline; gap: 5px; min-width: 0; }
      .aw-cd-article--field-archive .aw-lore-sec,
      .aw-cd-article--field-archive .aw-lore-quote,
      .aw-cd-article--field-archive .aw-lore-hook { padding: 6px 8px; }
      .aw-cd-article--compact-cards { gap: 4px; }
      .aw-cd-article--compact-cards .aw-lore-sec,
      .aw-cd-article--compact-cards .aw-lore-meta { padding: 5px 7px; border-style: dashed; }
      .aw-book-emblem-frame {
        margin-top: 6px; padding: 4px 8px; border-radius: 6px;
        display: flex; flex-direction: row; align-items: center; justify-content: center; gap: 10px;
        border: 0;
        background: transparent;
        text-rendering: auto;
      }
      .aw-book-emblem-rule {
        flex: 1 1 auto; height: 1px; max-width: 120px;
        background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--aw-book-brass, #8b7355) 46%, transparent), transparent);
      }
      .aw-book-emblem-glyph,
      .aw-book-emblem-ring {
        flex: 0 0 28px; width: 28px; height: 28px; border-radius: 999px;
        display: inline-flex; align-items: center; justify-content: center;
        border: 1px solid color-mix(in srgb, var(--aw-book-brass, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--aw-book-brass, #8b7355) 9%, transparent);
        color: var(--aw-book-brass, #7a5c2e);
      }
      #__aw_codex_modal__ .aw-codex-filters > .aw-codex-filter-btns:not(:has(> .aw-codex-subdrawer)):not(:has(> .aw-filter-row)) {
        flex-wrap: nowrap !important;
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
        gap: 4px 5px;
      }
      #__aw_codex_modal__ .aw-codex-filters > .aw-codex-filter-btns:not(:has(> .aw-codex-subdrawer)):not(:has(> .aw-filter-row))::-webkit-scrollbar { display: none; height: 0; }
      #__aw_codex_modal__ .aw-codex-filters > .aw-codex-filter-btns:not(:has(> .aw-codex-subdrawer)):not(:has(> .aw-filter-row)) > * { flex: 0 0 auto; white-space: nowrap; }
      #__aw_codex_modal__ .aw-codex-filter-btns:has(> .aw-filter-row) {
        display: flex !important;
        flex-direction: column !important;
        flex-wrap: nowrap !important;
        align-items: stretch !important;
        gap: 4px !important;
        overflow: visible !important;
        width: 100%;
        min-width: 0;
      }
      #__aw_codex_modal__ .aw-filter-row {
        display: flex;
        align-items: center;
        gap: 4px;
        width: 100%;
        min-width: 0;
        max-width: 100%;
        flex-wrap: nowrap;
      }
      #__aw_codex_modal__ .aw-filter-row--trail {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        width: auto;
        margin-left: auto;
        flex: 0 0 auto;
      }
      #__aw_codex_modal__ .aw-filter-row--creature-top {
        gap: 4px;
      }
      #__aw_codex_modal__ .aw-filter-row--creature-top > .aw-chip {
        flex: 0 1 auto;
        min-width: 0;
        padding: 0 6px;
        white-space: nowrap;
      }
      #__aw_codex_modal__ .aw-filter-row--grid4 {
        display: grid !important;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 4px;
        align-items: center;
      }
      #__aw_codex_modal__ .aw-filter-row--grid4 > select.aw-chip,
      #__aw_codex_modal__ .aw-filter-row--grid4 > select.aw-chip[data-aw-codex-sort] {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        padding: 0 16px 0 6px !important;
        background-position: right 4px center !important;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #__aw_codex_modal__ .aw-filter-row--pheno-sub {
        gap: 5px;
      }
      #__aw_codex_modal__ .aw-filter-row--pheno-sub > select.aw-chip[data-aw-codex-sort] {
        flex: 0 1 118px;
        width: auto;
        min-width: 82px;
        max-width: 132px;
        padding: 0 16px 0 6px !important;
        background-position: right 4px center !important;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #__aw_codex_modal__ .aw-pheno-count-pill {
        margin-left: auto;
        font-size: calc(11px * var(--aw-font-scale, 1));
        white-space: nowrap;
        flex: 0 0 auto;
      }
      #__aw_codex_modal__[data-aw-codex-domain="material"] .aw-codex-filter-btns,
      #__aw_codex_modal__ .aw-codex-filter-btns:has([data-aw-material-filter]) {
        display: grid !important;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 4px;
        align-items: center;
        flex-wrap: nowrap !important;
        overflow-x: hidden;
      }
      #__aw_codex_modal__[data-aw-codex-domain="material"] .aw-codex-filter-btns .aw-filter-select-lbl,
      #__aw_codex_modal__ .aw-codex-filter-btns:has([data-aw-material-filter]) .aw-filter-select-lbl {
        display: flex;
        align-items: center;
        gap: 2px;
        width: 100%;
        min-width: 0;
        max-width: 100%;
        white-space: nowrap;
      }
      #__aw_codex_modal__[data-aw-codex-domain="material"] .aw-codex-filters select.aw-chip,
      #__aw_codex_modal__[data-aw-codex-domain="material"] .aw-codex-filters select.aw-chip[data-aw-codex-sort],
      #__aw_codex_modal__ .aw-codex-filter-btns:has([data-aw-material-filter]) select.aw-chip,
      #__aw_codex_modal__ .aw-codex-filter-btns:has([data-aw-material-filter]) select.aw-chip[data-aw-codex-sort] {
        flex: 1 1 0;
        width: 100%;
        min-width: 0;
        max-width: 100%;
        padding: 0 15px 0 5px;
        background-position: right 4px center !important;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #__aw_codex_modal__[data-aw-codex-domain="book"] .aw-codex-filter-btns,
      #__aw_codex_modal__ .aw-codex-filter-btns:has([data-aw-book-filter]) {
        display: grid !important;
        grid-template-columns: minmax(0, 1.24fr) minmax(0, 0.90fr) minmax(0, 1.06fr);
        gap: 4px;
        align-items: center;
        flex-wrap: nowrap !important;
      }
      #__aw_codex_modal__[data-aw-codex-domain="book"] .aw-codex-filter-btns .aw-filter-select-lbl,
      #__aw_codex_modal__ .aw-codex-filter-btns:has([data-aw-book-filter]) .aw-filter-select-lbl {
        display: flex;
        align-items: center;
        gap: 3px;
        width: 100%;
        min-width: 0;
        max-width: 100%;
        white-space: nowrap;
      }
      #__aw_codex_modal__[data-aw-codex-domain="book"] .aw-codex-filters select.aw-chip,
      #__aw_codex_modal__[data-aw-codex-domain="book"] .aw-codex-filters select.aw-chip[data-aw-codex-sort],
      #__aw_codex_modal__ .aw-codex-filter-btns:has([data-aw-book-filter]) select.aw-chip,
      #__aw_codex_modal__ .aw-codex-filter-btns:has([data-aw-book-filter]) select.aw-chip[data-aw-codex-sort] {
        flex: 1 1 0;
        width: 100%;
        min-width: 0;
        max-width: 100%;
        padding: 0 18px 0 7px;
        background-position: right 6px center !important;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #__aw_codex_modal__ .aw-chip-row > .aw-book-mask-actions {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        margin-left: auto;
        margin-top: 0;
      }
      .aw-book-dir-idx {
        flex: 0 0 auto; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700;
        color: var(--aw-book-muted, #6f5d47); margin-right: 4px; font-variant-numeric: tabular-nums;
      }
      .aw-dir-badges { display: inline-flex; align-items: center; gap: 3px; flex-wrap: wrap; justify-content: flex-end; }
      .aw-tag-pill[data-aw-book-tier="公开"],
      .aw-tag-pill[data-aw-book-info-tier="公开"] { color: #4b6043; background: rgba(75, 96, 67, 0.10); border: 1px solid rgba(75, 96, 67, 0.28); }
      .aw-tag-pill[data-aw-book-tier="流通"],
      .aw-tag-pill[data-aw-book-info-tier="流通"] { color: #3d646b; background: rgba(61, 100, 107, 0.12); border: 1px solid rgba(61, 100, 107, 0.30); }
      .aw-tag-pill[data-aw-book-tier="典藏"],
      .aw-tag-pill[data-aw-book-info-tier="典藏"] { color: #8c5828; background: rgba(180, 115, 45, 0.14); border: 1px solid rgba(180, 115, 45, 0.34); }
      .aw-tag-pill[data-aw-book-tier="孤本"],
      .aw-tag-pill[data-aw-book-info-tier="孤本"],
      .aw-tag-pill[data-aw-book-tier="隐秘"],
      .aw-tag-pill[data-aw-book-info-tier="隐秘"] { color: #6b3fa0; background: rgba(107, 63, 160, 0.14); border: 1px solid rgba(107, 63, 160, 0.36); font-weight: 700; }
      .aw-tag-pill[data-aw-book-tier="禁书"],
      .aw-tag-pill[data-aw-book-info-tier="禁书"] { color: #8f2d38; background: rgba(143, 45, 56, 0.13); border: 1px solid rgba(143, 45, 56, 0.38); font-weight: 700; }
      .aw-tag-pill[data-aw-book-tier="失传"],
      .aw-tag-pill[data-aw-book-info-tier="失传"] { color: #645547; background: rgba(100, 85, 71, 0.13); border: 1px dashed rgba(100, 85, 71, 0.44); }
      .aw-tag-pill[data-aw-book-fresh="1"],
      .aw-book-today-pill { color: #92400e; background: rgba(217, 119, 6, 0.16); border: 1px solid rgba(180, 83, 9, 0.40); font-weight: 700; }
      .aw-book-article .aw-lore-h {
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
        font-size: calc(11.5px * var(--aw-font-scale, 1));
        font-weight: 800;
        letter-spacing: 0.04em;
        color: var(--theme-primary-bg, #9a7438);
        margin-bottom: 6px;
        padding-bottom: 4px;
        border-bottom: 1px solid color-mix(in srgb, var(--aw-book-brass, #8b7355) 26%, transparent);
      }
      .aw-book-bindings-list,
      .aw-book-binding-list { display: flex; flex-direction: column; gap: 7px; }
      .aw-book-binding-card,
      .aw-book-binding-pair,
      .aw-book-binding-single {
        padding: 3px 0 7px 10px; border-radius: 0; display: flex; flex-direction: column; gap: 3px;
        border: 0;
        border-left: 2px solid color-mix(in srgb, var(--aw-book-brass, #8b7355) 48%, transparent);
        border-bottom: 1px dotted color-mix(in srgb, var(--theme-card-border, #8b7355) 26%, transparent);
        background: transparent;
      }
      .aw-book-binding-card:last-child { border-bottom: 0; padding-bottom: 2px; }
      .aw-book-binding-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px; }
      .aw-book-binding-name-text {
        font-size: calc(12px * var(--aw-font-scale, 1));
        font-weight: 700;
        letter-spacing: 0.02em;
        color: var(--theme-text-secondary, #6f5d47);
      }
      .aw-book-quality-mark {
        font-size: calc(11px * var(--aw-font-scale, 1));
        font-weight: 600;
        letter-spacing: 0.03em;
        color: var(--theme-text-secondary, #6f5d47);
      }
      .aw-book-quality-mark::before {
        content: '· ';
        opacity: 0.55;
        font-weight: 400;
      }
      .aw-book-quality-mark[data-aw-book-quality="普通"] { color: #5c5346; }
      .aw-book-quality-mark[data-aw-book-quality="优良"] { color: #3f6244; }
      .aw-book-quality-mark[data-aw-book-quality="稀有"] { color: #2c5e7a; }
      .aw-book-quality-mark[data-aw-book-quality="史诗"] { color: #6b3fa0; }
      .aw-book-quality-mark[data-aw-book-quality="传说"] { color: #9a4a12; font-weight: 700; }
      .aw-book-quality-mark[data-aw-book-quality="神话"] { color: #8f2d38; font-weight: 700; }
      .aw-book-quality-mark[data-aw-book-quality="唯一"] { color: #7c5816; font-weight: 700; text-decoration: underline; text-decoration-color: rgba(148, 106, 28, 0.42); text-underline-offset: 2px; }
      .aw-book-def-layers,
      .aw-book-core-layers { display: flex; flex-direction: column; gap: 8px; }
      .aw-book-def-layer,
      .aw-book-core-layer { display: flex; flex-direction: column; align-items: stretch; gap: 3px; width: 100%; min-width: 0; }
      .aw-book-def-hidden {
        padding-top: 7px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
      }
      .aw-book-layer-label {
        font-size: calc(11.5px * var(--aw-font-scale, 1));
        font-weight: 700;
        letter-spacing: 0.04em;
        line-height: 1.35;
        padding-left: 8px;
        border-left: 2.5px solid color-mix(in srgb, var(--aw-book-brass, #8b6d43) 72%, transparent);
        color: var(--theme-text-secondary, #6f5d47);
      }
      .aw-book-layer-label--hidden {
        border-left-color: rgba(107, 63, 160, 0.58);
        color: #6b4e87;
      }
      .aw-book-layer-body { padding-left: 10.5px; }
      .aw-book-chapters-list { display: flex; flex-direction: column; gap: 9px; }
      .aw-book-chapter-item {
        display: flex; flex-direction: column; align-items: stretch; gap: 4px;
        padding-bottom: 8px;
        border-bottom: 1px dotted color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      }
      .aw-book-chapter-item:last-child { border-bottom: 0; padding-bottom: 0; }
      .aw-book-chapter-title {
        font-size: calc(12px * var(--aw-font-scale, 1));
        font-weight: 700;
        letter-spacing: 0.03em;
        line-height: 1.38;
        padding-left: 8px;
        border-left: 2.5px solid color-mix(in srgb, var(--aw-book-brass, #8b6d43) 72%, transparent);
        color: var(--theme-text-secondary, #6f5d47);
      }
      .aw-book-chapter-body { width: 100%; min-width: 0; box-sizing: border-box; padding-left: 10.5px; line-height: 1.72; }
      .aw-book-meta-table,
      .aw-book-geo-table { display: flex; flex-direction: column; gap: 4px; }
      .aw-book-meta-table .aw-lore-tr,
      .aw-book-geo-table .aw-lore-tr {
        display: flex; align-items: baseline; gap: 8px; line-height: 1.5;
      }
      .aw-book-meta-table .aw-lore-k {
        flex: 0 0 78px; font-weight: 600; color: var(--theme-text-secondary, #6f5d47);
        font-size: calc(11.5px * var(--aw-font-scale, 1));
      }
      .aw-book-geo-table .aw-lore-k {
        flex: 0 0 88px; font-weight: 600; color: var(--theme-text-secondary, #6f5d47);
        font-size: calc(11.5px * var(--aw-font-scale, 1));
      }
      .aw-book-meta-table .aw-lore-v,
      .aw-book-geo-table .aw-lore-v {
        flex: 1 1 auto; min-width: 0; color: var(--theme-text-primary, #524232);
      }
      .aw-book-geo-wrap {
        display: flex; flex-direction: column; gap: 5px; margin-top: 6px; padding-top: 6px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 26%, transparent);
      }
      .aw-book-geo-wrap:first-child {
        margin-top: 0; padding-top: 0; border-top: 0;
      }
      .aw-book-geo-compact { margin-top: 0; }
      .aw-book-geo-details { margin-top: 0; }
      .aw-book-geo-details:not([open]) > .aw-book-geo-table { display: none !important; }
      .aw-book-geo-details > .aw-book-geo-summary {
        color: var(--theme-primary-bg, #9a7438);
      }
      .aw-book-geo-details > .aw-book-geo-table {
        padding: 6px 9px 7px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      }
      #__aw_codex_modal__ .aw-book-detail-card,
      #__aw_codex_modal__ .aw-book-article {
        color: var(--theme-text-primary, #524232);
      }
      #__aw_codex_modal__ .aw-book-title-wrap {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
      #__aw_codex_modal__ .aw-book-title-unknown {
        font-size: calc(12px * var(--aw-font-scale, 1));
        font-weight: 500;
      }
      #__aw_codex_modal__ .aw-book-alias-inline {
        font-size: calc(13px * var(--aw-font-scale, 1));
        font-weight: 500;
        color: var(--theme-text-secondary, #6f5d47);
      }
      #__aw_codex_modal__ .aw-book-unread-pill {
        opacity: 0.78;
        font-style: italic;
      }
      #__aw_codex_modal__ button.aw-book-mask-block {
        appearance: none;
        width: 100%;
        box-sizing: border-box;
        text-align: left;
        cursor: pointer;
        font: inherit;
        color: var(--theme-text-primary, #524232);
        transition: border-color 150ms ease, background-color 150ms ease, color 150ms ease;
      }
      #__aw_codex_modal__ .aw-book-mask-block--masked {
        display: block;
        border: 0;
        padding: 4px 2px;
        background: transparent;
      }
      #__aw_codex_modal__ button.aw-book-mask-block--masked:hover .aw-creature-mask {
        border-color: var(--theme-primary-bg);
      }
      #__aw_codex_modal__ .aw-book-mask-block--peeked {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 3px;
        margin-top: 2px;
        padding: 5px 9px 5px 10px;
        border: 0;
        border-left: 2px dotted color-mix(in srgb, var(--theme-card-border, #8b7355) 72%, transparent);
        border-radius: 0 5px 5px 0;
        background: color-mix(in srgb, var(--theme-card-border, #ab8758) 8%, transparent);
      }
      #__aw_codex_modal__ button.aw-book-mask-block--peeked:hover {
        background: color-mix(in srgb, var(--theme-primary-bg) 10%, transparent);
      }
      .aw-book-mask-block--browse {
        width: 100%;
        box-sizing: border-box;
      }
      .aw-book-mask-revealed {
        display: block;
        width: 100%;
        line-height: 1.72;
      }
      .aw-book-mask-revealed--rich {
        white-space: normal;
      }
      .aw-book-binding-desc {
        margin-top: 2px;
      }
      .aw-book-peek-entry-btn {
        font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-book-mask-actions {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
      .aw-book-shop-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-book-shop-btn .aw-icon-svg {
        flex-shrink: 0;
      }
      #__aw_book_shop_toast__ {
        position: fixed;
        bottom: 186px;
        right: 18px;
        z-index: ${Z_LAYER.BOOK_SHOP_TOAST};
        display: none;
        flex-direction: column;
        align-items: stretch;
        gap: 6px;
        box-sizing: border-box;
        width: min(372px, calc(100vw - 36px));
        max-width: min(372px, calc(100vw - 36px));
        padding: 8px 11px;
        border-radius: 10px;
        border: 1.5px solid var(--aw-book-border, var(--theme-card-border, rgba(165, 122, 54, 0.65)));
        background: var(--aw-book-page-bg, var(--theme-card-bg, rgba(250, 245, 234, 0.98)));
        color: var(--aw-book-ink, var(--theme-text-primary, #2b2117));
        font-family: var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", sans-serif);
        font-size: calc(11.5px * var(--aw-font-scale, 1));
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24);
        backdrop-filter: blur(6px);
        touch-action: none;
      }
      #__aw_book_shop_toast__.aw-bs-toast--dragging,
      #__aw_book_shop_toast__.aw-bs-toast--dragging * {
        user-select: none;
        -webkit-user-select: none;
      }
      .aw-bs-toast-drag {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        cursor: grab;
        user-select: none;
        touch-action: none;
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        color: var(--aw-book-muted, var(--theme-text-secondary, #6f5d47));
        padding-bottom: 4px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, rgba(145, 114, 70, 0.45)) 70%, transparent);
      }
      .aw-bs-toast-drag:active { cursor: grabbing; }
      .aw-bs-toast-drag-label {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .aw-bs-toast-close {
        flex-shrink: 0;
        background: transparent;
        border: none;
        cursor: pointer;
        color: inherit;
        opacity: 0.72;
        font-size: 14px;
        line-height: 1;
        padding: 0 3px;
      }
      .aw-bs-toast-close:hover { opacity: 1; }
      .aw-bs-toast-body {
        display: flex;
        flex-direction: column;
        gap: 3px;
        line-height: 1.48;
      }
      .aw-bs-toast-msg {
        font-weight: 600;
        color: var(--aw-book-ink, var(--theme-text-primary, #2b2117));
        word-break: break-word;
      }
      .aw-bs-toast-hint {
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        color: var(--aw-book-muted, var(--theme-text-secondary, #6f5d47));
        font-style: italic;
      }
      .aw-bs-toast-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        flex-wrap: wrap;
      }
      .aw-bs-toast-btn {
        border-radius: 999px;
        padding: 3px 10px;
        font: inherit;
        font-size: calc(11px * var(--aw-font-scale, 1));
        line-height: 1.35;
        cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 55%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 75%, transparent);
        color: var(--aw-book-ink, var(--theme-text-primary, #2b2117));
      }
      .aw-bs-toast-btn:hover {
        border-color: var(--theme-primary-bg, #967238);
      }
      .aw-bs-toast-btn--cancel {
        border-color: color-mix(in srgb, var(--theme-primary-bg, #967238) 65%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg, #967238) 14%, transparent);
        font-weight: 600;
      }
      .aw-book-geo-titled {
        display: flex;
        flex-direction: row !important;
        align-items: flex-start;
        gap: 8px;
      }
      .aw-book-geo-heading {
        flex: 0 0 78px;
        font-weight: 600;
        color: var(--theme-text-secondary, #6f5d47);
        font-size: calc(11.5px * var(--aw-font-scale, 1));
        line-height: 1.5;
      }
      .aw-book-geo-body {
        flex: 1 1 auto;
        min-width: 0;
      }
      .aw-book-geo-body > .aw-book-geo-wrap {
        margin-top: 0;
        padding-top: 0;
        border-top: 0;
      }
      .aw-book-mask-rehide-note {
        align-self: flex-end;
      }
      .aw-ndim-gauges {
        display: grid;
        grid-template-columns: repeat(var(--aw-gauge-count, 5), minmax(0, 1fr));
        gap: 10px;
      }
      .aw-phenology-column.is-supercritical {
        border-color: rgba(217, 119, 6, 0.72);
        box-shadow: 0 0 0 1px rgba(217, 119, 6, 0.28), 0 0 10px rgba(185, 28, 28, 0.20);
      }
      .aw-phenology-column.is-supercritical > strong {
        color: #b91c1c;
      }
      #__aw_codex_modal__:not([data-aw-no-shadows="1"]) .aw-phenology-column.is-supercritical > strong {
        text-shadow: 0 0 6px rgba(217, 119, 6, 0.35);
      }
      .aw-tag-pill[data-aw-pheno-cooldown="1"] {
        color: #7c4a15;
        background: rgba(180, 115, 45, 0.16);
        border: 1px solid rgba(140, 88, 40, 0.38);
      }
      .aw-pheno-gauges-toggle {
        margin-top: 0;
        margin-bottom: 6px;
        padding: 4px 8px;
        gap: 4px;
      }
      .aw-pheno-gauges-summary {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 3px 4px;
        min-width: 0;
      }
      .aw-pheno-mini-slot {
        display: inline-flex;
        align-items: center;
        gap: 1px;
        padding: 0 4px;
        border-radius: 999px;
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        line-height: 1.45;
        white-space: nowrap;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-pheno-mini-slot.is-focused {
        font-weight: 700;
        border-color: color-mix(in srgb, var(--theme-primary-bg) 58%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg) 12%, transparent);
        color: var(--theme-primary-bg);
      }
      .aw-pheno-mini-slot.is-supercritical {
        font-weight: 700;
        border-color: rgba(217, 119, 6, 0.72);
        background: rgba(217, 119, 6, 0.14);
        color: #b91c1c;
      }
      #__aw_codex_modal__ select {
        appearance: none !important; -webkit-appearance: none !important; -moz-appearance: none !important; color-scheme: light;
        width: auto; min-width: 0; max-width: 100%; height: 24px; box-sizing: border-box;
        padding: 0 26px 0 10px; border-radius: 999px;
        border: 1px solid color-mix(in srgb, var(--aw-book-brass) 48%, var(--aw-book-line));
        background-color: color-mix(in srgb, var(--aw-book-page-deep) 54%, var(--aw-book-page-bg));
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5 6 6.5 11 1.5' fill='none' stroke='%23735a38' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") !important;
        background-repeat: no-repeat !important; background-position: right 9px center !important; background-size: 10px 6px !important;
        color: var(--aw-book-ink); font: 600 calc(11px * var(--aw-font-scale, 1))/1 "Noto Serif SC", "Microsoft YaHei", serif;
        cursor: pointer; outline: none;
        box-shadow: inset 0 1px 0 color-mix(in srgb, var(--aw-book-page-bg) 55%, transparent), 0 1px 2px rgba(40,28,16,.08);
        transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease, color 150ms ease;
      }
      #__aw_codex_modal__ select:hover:not(:disabled) {
        border-color: var(--aw-book-brass);
        background-color: color-mix(in srgb, var(--aw-book-page-deep) 36%, var(--aw-book-page-bg));
        color: var(--aw-book-ink);
        box-shadow: inset 0 1px 0 color-mix(in srgb, var(--aw-book-page-bg) 65%, transparent), 0 0 0 2px color-mix(in srgb, var(--aw-book-brass) 12%, transparent);
      }
      #__aw_codex_modal__ select:focus-visible {
        border-color: var(--aw-book-brass); outline: none;
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--aw-book-brass) 24%, transparent), inset 0 1px 0 color-mix(in srgb, var(--aw-book-page-bg) 65%, transparent);
      }
      #__aw_codex_modal__ select:disabled { cursor: not-allowed; opacity: .5; }
      #__aw_codex_modal__ .aw-codex-filters select.aw-chip {
        width: auto; min-width: 0; max-width: min(185px, calc(100% - 34px)); height: 22px;
        padding: 0 24px 0 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        background-color: color-mix(in srgb, var(--aw-book-page-deep) 58%, var(--aw-book-page-bg));
        background-position: right 8px center; color: var(--aw-book-ink); border: 1px solid color-mix(in srgb, var(--aw-book-brass) 48%, var(--aw-book-line));
      }
      #__aw_codex_modal__ .aw-dev-select, #__aw_codex_modal__ .aw-dev-sel { width: 100%; height: 26px; border-radius: 8px; background-position: right 10px center; }
      #__aw_codex_modal__ select option, #__aw_codex_modal__ select optgroup {
        background: var(--aw-book-page-bg, #faf5ea); color: var(--aw-book-ink, #3b2a1b);
      }
      #__aw_codex_modal__ select option:checked { background: color-mix(in srgb, var(--aw-book-brass-light) 32%, var(--aw-book-page-bg)); color: var(--aw-book-ink); }
      #__aw_codex_modal__ input,
      #__aw_codex_modal__ select,
      #__aw_codex_modal__ textarea {
        background-color: color-mix(in srgb, var(--aw-book-page-deep) 58%, var(--aw-book-page-bg)) !important;
        color: var(--aw-book-ink) !important;
        border-color: var(--aw-book-line) !important;
      }
      #__aw_codex_modal__ select option,
      #__aw_codex_modal__ select optgroup {
        background-color: var(--aw-book-page-bg) !important;
        color: var(--aw-book-ink) !important;
      }
      .aw-pheno-filter-sep {
        width: 1px;
        height: 13px;
        display: inline-block;
        vertical-align: middle;
        margin: 0 2px;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
      }
      .aw-dir-group-hdr {
        flex-shrink: 0;
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        width: 100%; box-sizing: border-box;
        padding: 5px 10px; margin-top: 4px; border-radius: 7px; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
        color: var(--theme-text-secondary, #5c4935);
        font: inherit; font-size: calc(12.5px * var(--aw-font-scale, 1)); font-weight: 700; line-height: 1.38; text-align: left;
        transition: background-color 0.14s ease, border-color 0.14s ease;
      }
      .aw-dir-group-hdr > .aw-pill { flex-shrink: 0; font-size: calc(11.5px * var(--aw-font-scale, 1)); opacity: 0.85; }
      .aw-dir-group-hdr:hover {
        border-color: color-mix(in srgb, var(--theme-primary-bg) 55%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg) 8%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-ndim-matrix-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .aw-codex-error-boundary {
        margin: 10px; padding: 12px 14px; border-radius: 9px;
        border: 1.5px dashed color-mix(in srgb, var(--theme-primary-bg) 52%, var(--theme-card-border, #8b7355));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.96)) 92%, var(--theme-surface-muted, rgba(160,130,90,0.12)));
        color: var(--theme-text-primary, #2b2015);
        display: flex; flex-direction: column; gap: 8px;
        font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.55;
      }
      @media (max-width: 759px) { ${codexNarrowLayoutCss('#__aw_codex_modal__')} }
      ${codexNarrowLayoutCss('#__aw_codex_modal__[data-aw-narrow="1"]')}
      @keyframes awHeroBackdropIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes awHeroItemRise { from { opacity: 0; transform: translate3d(0, 10px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
      @keyframes awHeroRuleDraw { from { opacity: 0; transform: scaleX(0.18); } to { opacity: 1; transform: scaleX(1); } }
      @keyframes awHeroStageOut { from { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } to { opacity: 0; transform: translate3d(0, -9px, 0) scale(0.985); } }
      @keyframes awHeroStageIn { from { opacity: 0; transform: translate3d(0, 10px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
      @keyframes awHeroCurtainExit { from { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } to { opacity: 0; transform: translate3d(0, -6px, 0) scale(1.022); } }
      .aw-codex-hero {
        --aw-hero-line: color-mix(in srgb, var(--theme-card-border, #9c8665) 45%, transparent);
        --aw-hero-accent: color-mix(in srgb, var(--theme-card-border, #9c8665) 76%, #bfa36f);
        position: absolute; inset: 0; z-index: 1000; display: flex; flex-direction: column;
        align-items: center; justify-content: center; padding: 36px 28px; text-align: center;
        overflow: hidden; border-radius: inherit;
        background: radial-gradient(circle at 50% 36%, color-mix(in srgb, var(--theme-surface-muted, #cbb793) 24%, transparent) 0%, transparent 70%), var(--theme-card-bg, #f6efe0);
        color: var(--theme-text-primary, #2f261c);
        box-shadow: inset 0 0 0 1px var(--aw-hero-line), inset 0 0 0 5px color-mix(in srgb, var(--aw-hero-line) 28%, transparent);
        animation: awHeroBackdropIn 340ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      .aw-codex-hero--exit { pointer-events: none !important; user-select: none; animation: awHeroCurtainExit 300ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
      .aw-hero-stage-wrap { position: relative; width: min(460px, 100%); display: grid; place-items: center; }
      .aw-hero-stage { grid-area: 1 / 1; width: 100%; display: flex; flex-direction: column; align-items: center; gap: 18px; }
      .aw-hero-stage--initial .aw-hero-eyebrow { animation: awHeroItemRise 340ms cubic-bezier(0.16, 1, 0.3, 1) 0ms both; }
      .aw-hero-stage--initial .aw-hero-title { animation: awHeroItemRise 380ms cubic-bezier(0.16, 1, 0.3, 1) 55ms both; }
      .aw-hero-stage--initial .aw-hero-rule { animation: awHeroRuleDraw 420ms cubic-bezier(0.16, 1, 0.3, 1) 105ms both; }
      .aw-hero-stage--initial .aw-hero-detail { animation: awHeroItemRise 380ms cubic-bezier(0.16, 1, 0.3, 1) 145ms both; }
      .aw-hero-stage--in { animation: awHeroStageIn 300ms cubic-bezier(0.16, 1, 0.3, 1) 35ms both; }
      .aw-hero-stage--out { pointer-events: none; animation: awHeroStageOut 210ms cubic-bezier(0.4, 0, 1, 1) forwards; }
      .aw-hero-eyebrow { font-size: 12px; letter-spacing: 0.34em; padding-left: 0.34em; color: var(--theme-text-muted, #7b6d5a); }
      .aw-hero-title { font-size: 28px; font-weight: 700; letter-spacing: 0.14em; padding-left: 0.14em; color: var(--theme-text-primary, #2f261c); }
      .aw-hero-rule { width: 84px; height: 1px; transform-origin: center; background: linear-gradient(90deg, transparent, var(--aw-hero-accent), transparent); }
      .aw-hero-detail { font-size: 15.5px; line-height: 2.05; color: var(--theme-text-secondary, #564838); }
      .aw-hero-heart-note { margin-top: 6px; font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.5; letter-spacing: 0.04em; color: var(--theme-text-muted, #7b6d5a); opacity: 0.86; }
      .aw-hero-footer { margin-top: 22px; display: flex; flex-direction: column; align-items: center; gap: 14px; animation: awHeroItemRise 380ms cubic-bezier(0.16, 1, 0.3, 1) 175ms both; }
      .aw-hero-dots { display: inline-flex; align-items: center; gap: 6px; }
      .aw-hero-dot { width: 6px; height: 6px; border-radius: 999px; background: color-mix(in srgb, var(--theme-text-muted, #7b6d5a) 32%, transparent); transition: width 240ms cubic-bezier(0.22, 1, 0.36, 1), background-color 240ms ease; }
      .aw-hero-dot.is-active { width: 18px; background: var(--aw-hero-accent); }
      .aw-hero-btn { padding: 9px 28px; border-radius: 999px; cursor: pointer; font-size: 13px; font-weight: 600; letter-spacing: 0.14em; padding-left: calc(28px + 0.14em); border: 1px solid color-mix(in srgb, var(--aw-hero-accent) 68%, transparent); background: color-mix(in srgb, var(--theme-surface-muted, #dccdb2) 62%, var(--theme-card-bg, #f6efe0)); color: var(--theme-text-primary, #2f261c); box-shadow: 0 3px 12px rgba(0, 0, 0, 0.08); transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), border-color 160ms ease, background-color 160ms ease, box-shadow 160ms ease; }
      .aw-hero-btn:hover { transform: translateY(-1px); border-color: var(--aw-hero-accent); background: color-mix(in srgb, var(--theme-surface-muted, #dccdb2) 82%, var(--theme-card-bg, #f6efe0)); box-shadow: 0 5px 16px rgba(0, 0, 0, 0.12); }
      .aw-hero-btn:active { transform: translateY(0) scale(0.975); transition-duration: 85ms; }
      .aw-hero-btn:focus-visible { outline: 2px solid var(--aw-hero-accent); outline-offset: 2px; }
      @media (prefers-reduced-motion: reduce) {
        #__aw_codex_modal__, .aw-book-spine-line, .aw-book-spread > [data-aw-codex-body="1"] > :is(.aw-codex-list, .aw-codex-reader),
        .aw-book-spread > .aw-codex-filters, .aw-book-drawer-scrim { animation-duration: 0.01ms !important; animation-delay: 0ms !important; transition-duration: 0.01ms !important; transition-delay: 0ms !important; }
        .aw-codex-hero, .aw-codex-hero--exit, .aw-hero-stage--initial .aw-hero-eyebrow,
        .aw-hero-stage--initial .aw-hero-title, .aw-hero-stage--initial .aw-hero-rule,
        .aw-hero-stage--initial .aw-hero-detail, .aw-hero-stage--in, .aw-hero-stage--out,
        .aw-hero-footer, .aw-hero-dot, .aw-hero-btn { animation-duration: 0.01ms !important; animation-delay: 0ms !important; transition-duration: 0.01ms !important; }
      }`;
}

module.exports = { getAwCodexCss };
