const { Z_LAYER } = require('../host/docBridge');

function makePageRulingBg(rulingId, strokeHexEncoded, lineH) {
  const lh = Math.max(20, Math.min(56, Math.round(Number(lineH) || 28))); const stroke = strokeHexEncoded || '%23856842'; if (rulingId === 'blank') return 'none'; if (rulingId === 'solid') {
    return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='${lh}'%3E%3Cline x1='0' y1='${lh - 1}' x2='12' y2='${lh - 1}' stroke='${stroke}' stroke-opacity='0.28' stroke-width='1'/%3E%3C/svg%3E")`;
  }
  if (rulingId === 'grid') {
    const g = Math.max(18, Math.round(lh * 0.85)); return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${g}' height='${g}'%3E%3Cpath d='M ${g} 0 L 0 0 0 ${g}' fill='none' stroke='${stroke}' stroke-opacity='0.18' stroke-width='1'/%3E%3C/svg%3E")`;
  }
  if (rulingId === 'dots') {
    const g = Math.max(16, Math.round(lh * 0.72)); return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${g}' height='${g}'%3E%3Ccircle cx='2' cy='${g - 2}' r='1.15' fill='${stroke}' fill-opacity='0.34'/%3E%3C/svg%3E")`;
  }
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='${lh}'%3E%3Cline x1='0' y1='${lh - 1}' x2='12' y2='${lh - 1}' stroke='${stroke}' stroke-opacity='0.36' stroke-width='1' stroke-dasharray='4,4'/%3E%3C/svg%3E")`;
}
function makeDashedLineBg(strokeHexEncoded) {
  return makePageRulingBg('dashed', strokeHexEncoded, 28);
}
const PARCHMENT_GRAIN_BG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.065'/%3E%3C/svg%3E\")"; const LINEN_WEAVE_BG = "repeating-linear-gradient(0deg,rgba(120,108,88,0.03) 0 1px,transparent 1px 6px),repeating-linear-gradient(90deg,rgba(120,108,88,0.03) 0 1px,transparent 1px 6px)";

function getAwMemoBookCss() {
  return `
    .aw-ext-memo-item {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-radius: 6px; cursor: pointer; color: var(--SmartThemeBodyColor, var(--theme-text-primary, inherit)); font-size: 13px; line-height: 1.35; transition: background 0.16s ease, color 0.16s ease; }
    .aw-ext-memo-item:hover {
    background: color-mix(in srgb, var(--theme-primary-bg, #967238) 14%, transparent); }
    .aw-ext-memo-tag {
    font-size: calc(11px * var(--aw-font-scale, 1)); padding: 1px 7px; border-radius: 999px; border: 1px solid rgba(214, 158, 62, 0.72); color: #b77718; font-weight: 700; }
    .aw-ext-memo-tag--new {
    border-color: rgba(139, 92, 246, 0.72); color: #7c3aed; }
    #__aw_memo_toast__ {
    position: fixed; bottom: 72px; right: 18px; z-index: ${Z_LAYER.MEMO_TOAST}; display: none; flex-direction: column; align-items: stretch; gap: 6px; max-width: min(372px, calc(100vw - 24px)); padding: 8px 11px; border-radius: 10px; border: 1.5px solid var(--theme-card-border, rgba(165, 122, 54, 0.65)); background: var(--theme-card-bg, rgba(248, 241, 226, 0.98)); color: var(--theme-text-primary, #2b2015); font-family: var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", sans-serif); font-size: calc(11.5px * var(--aw-font-scale, 1)); box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24); backdrop-filter: blur(6px); touch-action: none; }
    .aw-mb-toast-drag {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: grab; user-select: none; font-size: calc(10px * var(--aw-font-scale, 1)); opacity: 0.72; padding-bottom: 3px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, rgba(145, 114, 70, 0.45)) 70%, transparent); }
    .aw-mb-toast-drag:active { cursor: grabbing; }
    .aw-mb-toast-body {
    display: flex; align-items: flex-start; gap: 8px; }
    .aw-mb-toast-actions {
    display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; }
    #__aw_memo_book__ {
    position: fixed; inset: 0; z-index: ${Z_LAYER.MEMO_BOOK}; width: 100%; height: 100vh; height: 100dvh; max-height: 100dvh; box-sizing: border-box; display: none; align-items: center; justify-content: center; padding: max(12px, env(safe-area-inset-top, 12px)) 16px max(18px, env(safe-area-inset-bottom, 18px)); background: rgba(14, 11, 8, 0.24); font-family: var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif); pointer-events: auto; overflow: hidden; }
    /* Transparent outer wrapper (no ugly dark workbench bars!) holding the pure physical book */
    .aw-mb-desk {
    position: relative; width: var(--aw-mb-desk-w, min(868px, 92vw)); max-width: calc(100vw - 20px); height: var(--aw-mb-desk-h, min(552px, 84vh)); max-height: calc(100vh - 28px); max-height: calc(100dvh - 34px); display: flex; flex-direction: column; background: transparent; border: none; box-shadow: none; padding: 0; box-sizing: border-box; overflow: visible; will-change: transform; }
    .aw-mb-desk--dragging,
    .aw-mb-desk--dragging * {
    user-select: none; -webkit-user-select: none; }
    /* Discreet corner tabs clipped to upper-right of the leather book cover */
    .aw-mb-corner-tabs {
    position: absolute; top: -15px; right: 14px; z-index: 12; display: inline-flex; align-items: center; gap: 6px; }
    .aw-mb-corner-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 26px; padding: 0 9px; border-radius: 999px; cursor: pointer; font-family: inherit; font-size: calc(11px * var(--aw-font-scale, 1)); border: 1px solid rgba(218, 178, 108, 0.48); background: rgba(58, 38, 22, 0.84); color: #f7e7c8; opacity: 0.72; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28); transition: opacity 0.16s ease, transform 0.14s ease, background 0.16s ease; }
    .aw-mb-corner-btn:hover, .aw-mb-corner-btn--on {
    opacity: 1; background: rgba(74, 48, 28, 0.96); color: #fffaf0; }
    /* Floating auto-tuck utility drawer popped only when requested */
    .aw-mb-float-panel {
    position: absolute; top: 18px; right: 12px; z-index: 15; width: min(640px, calc(100vw - 44px)); max-height: min(72vh, 460px); overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 7px; padding: 9px 11px; border-radius: 11px; background: rgba(34, 24, 16, 0.96); border: 1px solid rgba(214, 178, 114, 0.45); color: #f6e7cb; font-size: calc(11px * var(--aw-font-scale, 1)); box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42); transition: opacity 0.14s ease; }
    .aw-mb-float-panel--style {
    box-sizing: border-box; max-width: calc(100% - 12px); }
    .aw-mb-float-panel--ghost {
    opacity: 0.12 !important; transition: none !important; pointer-events: none !important; box-shadow: none !important; filter: none !important; backdrop-filter: none !important; }
    .aw-mb-drawer-row {
    display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .aw-mb-top-btn {
    padding: 3px 9px; border-radius: 999px; font-size: calc(10.5px * var(--aw-font-scale, 1)); cursor: pointer; font-family: inherit; border: 1px solid rgba(214, 178, 114, 0.42); background: rgba(255, 245, 224, 0.08); color: #f6e7cb; transition: background 0.14s ease, border-color 0.14s ease; }
    .aw-mb-top-btn:hover { background: rgba(214, 178, 114, 0.22); }
    .aw-mb-top-btn--on {
    background: rgba(214, 178, 114, 0.34); border-color: #fde6ba; color: #fffaf0; font-weight: 700; }
    .aw-mb-chip {
    padding: 2px 8px; border-radius: 999px; font-size: calc(10.5px * var(--aw-font-scale, 1)); cursor: pointer; font-family: inherit; border: 1px solid rgba(214, 178, 114, 0.34); background: rgba(255, 248, 232, 0.06); color: #ebd8b7; }
    .aw-mb-chip:hover { background: rgba(214, 178, 114, 0.22); }
    .aw-mb-chip--on {
    border-color: #fde4af; background: rgba(214, 178, 114, 0.32); color: #fffaf0; font-weight: 700; }
    .aw-mb-style-row {
    display: flex; flex-wrap: nowrap; align-items: center; gap: 5px; min-width: 0; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: thin; scrollbar-color: rgba(214, 178, 114, 0.45) transparent; padding: 2px; white-space: nowrap; }
    .aw-mb-style-row > * { flex: none; }
    .aw-mb-style-stepper {
    display: inline-flex; align-items: center; min-height: 26px; border-radius: 7px; border: 1px solid rgba(214, 178, 114, 0.34); background: linear-gradient(180deg, #faedce, #eedaba); color: #503923; }
    .aw-mb-style-stepper button {
    flex: none; width: 21px; min-height: 26px; padding: 0; margin: 0; border: 0; border-radius: 6px; background: transparent; color: #705135; cursor: pointer; font: inherit; font-size: 17px; line-height: 1; }
    .aw-mb-style-stepper button:hover { background: rgba(143, 101, 44, 0.16); }
    .aw-mb-style-stepper button:focus-visible { outline: 1px solid #8f652c; outline-offset: -2px; }
    .aw-mb-style-value {
    min-width: var(--aw-mb-style-value-width); max-width: var(--aw-mb-style-value-width); overflow: hidden; text-overflow: ellipsis; text-align: center; font-weight: 700; }
    .aw-mb-style-row > .aw-mb-chip { min-height: 28px; margin: 0; }
    .aw-mb-style-import {
    padding: 5px 7px; border-radius: 7px; border: 1px solid rgba(214, 178, 114, 0.28); background: rgba(255, 248, 232, 0.05); }
    .aw-mb-style-import[hidden] { display: none !important; }
    .aw-mb-style-import .aw-mb-drawer-row + .aw-mb-drawer-row { margin-top: 4px; }
    .aw-mb-stk-btn {
    display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border-radius: 7px; cursor: grab; font-size: 16px; border: 1px solid rgba(214, 178, 114, 0.26); background: rgba(255, 248, 232, 0.08); user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; -webkit-tap-highlight-color: transparent; }
    .aw-mb-stk-btn:hover { background: rgba(214, 178, 114, 0.24); border-color: #fde4af; transform: scale(1.08); }
    .aw-mb-fav-wrap {
    position: relative; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 7px; padding: 2px; border: 1px solid rgba(214, 178, 114, 0.32); background: rgba(255, 248, 232, 0.08); cursor: grab; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; -webkit-tap-highlight-color: transparent; }
    .aw-mb-fav-wrap:hover { border-color: #fde4af; transform: scale(1.06); }
    .aw-mb-fav-img { width: 100%; height: 100%; object-fit: contain; border-radius: 4px; pointer-events: none; -webkit-user-drag: none; }
    #__aw_mb_drag_proxy__ {
    position: fixed; z-index: ${Z_LAYER.MEMO_DRAG_PROXY}; pointer-events: none; transform: translate(-50%, -50%); opacity: 1 !important; filter: none !important; backdrop-filter: none !important; background: transparent !important; mix-blend-mode: normal !important; box-shadow: none !important; }
    .aw-mb-fav-del {
    position: absolute; top: -5px; right: -5px; width: 14px; height: 14px; padding: 0; border-radius: 50%; border: 1px solid rgba(214, 178, 114, 0.6); background: rgba(28, 20, 14, 0.92); color: #fde6ba; font-size: calc(9px * var(--aw-font-scale, 1)); line-height: 1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
    .aw-mb-fav-del:hover { background: #a2322d; color: #fff; }
    .aw-mb-custom-emoji {
    flex: 1; min-width: 140px; padding: 3px 8px; border-radius: 7px; font-size: calc(11px * var(--aw-font-scale, 1)); font-family: inherit; border: 1px solid rgba(214, 178, 114, 0.4); background: rgba(255, 250, 240, 0.10); color: #fff8ea; outline: none; }
    .aw-mb-colordot {
    width: 14px; height: 14px; border-radius: 50%; cursor: pointer; padding: 0; border: 1.5px solid rgba(255, 255, 255, 0.45); }
    .aw-mb-colordot--on {
    border-color: #fde6ba; transform: scale(1.2); box-shadow: 0 0 0 1px #fde6ba; }
    /* Hardcover Stitched Leather Book Jacket */
    .aw-mb-jacket {
    position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 10px 12px 11px; border-radius: 12px; background: linear-gradient(148deg, #64422a, #472e1c 52%, #593923); border: 1.5px solid rgba(214, 172, 102, 0.56);
      box-shadow:
        0 20px 50px rgba(0, 0, 0, 0.46),
        inset 0 0 0 1px rgba(255, 232, 186, 0.14);
    box-sizing: border-box; }
    .aw-mb-jacket::before {
    content: ""; position: absolute; inset: 4px; border-radius: 9px; border: 1px dashed rgba(232, 194, 128, 0.34); pointer-events: none; }
    .aw-mb-ribbon {
    position: absolute; bottom: -14px; left: calc(50% - 11px); width: 22px; height: 26px; z-index: 8; background: linear-gradient(180deg, #a83530, #6c1f1c); clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%); box-shadow: 0 3px 8px rgba(0, 0, 0, 0.42); pointer-events: auto; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
    .aw-mb-ribbon::before {
    content: ""; position: absolute; top: 5px; left: 5px; right: 5px; height: 2px; border-radius: 2px; background: rgba(255, 226, 172, 0.72); box-shadow: 0 4px 0 rgba(255, 226, 172, 0.55); pointer-events: none; }
    .aw-mb-ribbon::after {
    content: ""; position: absolute; inset: -14px -20px; pointer-events: auto; }
    .aw-mb-ribbon:active,
    .aw-mb-desk--dragging .aw-mb-ribbon {
    cursor: grabbing; }
    /* Dual-Page Stacked Paper Spread */
    .aw-mb-spread {
    position: relative; z-index: 2; flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); border-radius: 6px; overflow: hidden; font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif)); background: var(--aw-mb-page-bg, #f3e5c7); color: var(--aw-mb-ink, #2d2013); border: 1px solid rgba(90, 62, 32, 0.42);
      box-shadow:
        -4px 0 0 -1px rgba(232, 218, 190, 0.92),
        -7px 1px 0 -2px rgba(204, 186, 152, 0.85),
        4px 0 0 -1px rgba(232, 218, 190, 0.92),
        7px 1px 0 -2px rgba(204, 186, 152, 0.85),
        0 4px 14px rgba(0, 0, 0, 0.25); }
    .aw-mb-spine {
    position: absolute; top: 0; bottom: 0; left: 50%; width: 24px; transform: translateX(-50%); pointer-events: none; z-index: 3; background: linear-gradient(90deg, rgba(45, 28, 14, 0), rgba(38, 22, 10, 0.14) 44%, rgba(20, 11, 4, 0.24) 50%, rgba(38, 22, 10, 0.12) 56%, rgba(45, 28, 14, 0)); }
    .aw-mb-page {
    position: relative; min-height: 0; display: flex; flex-direction: column; padding: 15px 20px 28px; overflow: hidden; box-sizing: border-box; font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif)); background-color: var(--aw-mb-page-bg, #f3e5c7); color: var(--aw-mb-ink, #2d2013); }
    .aw-mb-tex--rough_parchment .aw-mb-page, .aw-mb-page.aw-mb-tex--rough_parchment {
    background-image: ${PARCHMENT_GRAIN_BG}, radial-gradient(ellipse at center, transparent 58%, rgba(154, 112, 58, 0.12) 100%); }
    .aw-mb-tex--eye_cream .aw-mb-page, .aw-mb-page.aw-mb-tex--eye_cream {
    background-image: none; }
    .aw-mb-tex--linen_ivory .aw-mb-page, .aw-mb-page.aw-mb-tex--linen_ivory {
    background-image: ${LINEN_WEAVE_BG}; }
    .aw-mb-tex--night_ink .aw-mb-page, .aw-mb-page.aw-mb-tex--night_ink {
    background-image: radial-gradient(ellipse at center, rgba(255, 220, 165, 0.03), rgba(0, 0, 0, 0.14) 100%); }
    .aw-mb-page--left { padding-right: 22px; }
    .aw-mb-page--right { padding-left: 22px; }
    .aw-mb-page-origin {
    position: relative; z-index: 2; display: inline-flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; margin-bottom: 4px; padding: 2px 7px; border-radius: 6px; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--aw-mb-accent, #8f652c); background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 11%, transparent); border-left: 2.5px solid var(--aw-mb-accent, #8f652c); }
    .aw-mb-inbox-drawer {
    position: relative; z-index: 4; margin-top: 6px; padding: 6px 8px; border-radius: 7px; border: 1px dashed var(--aw-mb-accent, #8f652c); background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 8%, var(--aw-mb-page-bg, #f7eed6)); max-height: 155px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; font-size: calc(10.5px * var(--aw-font-scale, 1)); }
    .aw-mb-inbox-item {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 3px 2px; border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-border, rgba(130, 96, 52, 0.35)) 60%, transparent); }
    .aw-mb-page-head {
    position: relative; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; padding-bottom: 5px; border-bottom: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.42)); }
    .aw-mb-page-title {
    display: inline-flex; align-items: center; gap: 6px; font-weight: 800; font-size: 13.5px; color: var(--aw-mb-ink, #2d2013); }
    .aw-mb-pill {
    padding: 1px 6px; border-radius: 999px; font-size: calc(9.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--aw-mb-accent, #8f652c); background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 12%, transparent); }
    .aw-mb-stamp {
    position: relative; z-index: 2; margin-top: 5px; display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--aw-mb-muted, #70583d); }
    .aw-mb-tools {
    position: relative; z-index: 2; margin-top: 5px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .aw-mb-action-link {
    padding: 1px 6px; border-radius: 4px; font-size: calc(10px * var(--aw-font-scale, 1)); cursor: pointer; font-family: inherit; border: none; border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-accent, #8f652c) 60%, transparent); background: transparent; color: var(--aw-mb-accent, #8f652c); }
    .aw-mb-action-link:hover {
    background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 12%, transparent); }
    .aw-mb-action-link--share {
    font-weight: 700; border-bottom-color: var(--aw-mb-accent, #8f652c); }
    .aw-mb-action-link--armed {
    background: var(--aw-mb-accent, #8f652c); color: #fffaf0; border-bottom: none; border-radius: 999px; padding: 2px 8px; font-weight: 700; }
    .aw-mb-action-link--armed:hover {
    background: var(--aw-mb-accent, #8f652c); opacity: 0.92; }
    .aw-mb-share-box {
      position: relative; z-index: 25;
      margin-top: 6px; padding: 9px 10px; border-radius: 8px;
      border: 1.5px solid var(--aw-mb-accent, #8f652c);
      background: var(--aw-mb-page-bg, #f7eed6);
      box-shadow: 0 10px 26px rgba(24, 16, 8, 0.28);
      display: flex; flex-direction: column; gap: 6px;
    }
    .aw-mb-share-armed-bar {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; padding: 4px 7px; border-radius: 6px; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 15%, transparent); color: var(--aw-mb-ink, #2d2013); }
    .aw-mb-share-btns {
    display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .aw-mb-share-note {
    font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.5; color: var(--aw-mb-muted, #70583d); }
    /* Strict borderless dashed textarea overriding all SillyTavern defaults */
    #__aw_memo_book__ textarea.aw-mb-paper,
    #__aw_memo_book__ textarea.aw-mb-paper:hover,
    #__aw_memo_book__ textarea.aw-mb-paper:focus,
    #__aw_memo_book__ textarea.aw-mb-paper:focus-visible {
    position: relative; z-index: 2; flex: 1; min-height: 0; width: 100%; margin-top: 4px; padding: 0 2px !important; border: none !important; border-width: 0 !important; border-radius: 0 !important; outline: none !important; box-shadow: none !important; resize: none !important; -webkit-appearance: none !important; appearance: none !important; box-sizing: border-box; font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif)) !important; font-size: var(--aw-mb-font-size, 14px) !important; line-height: var(--aw-mb-line-h, 28px) !important; color: var(--aw-mb-ink, #2d2013) !important; background-color: transparent !important; background-image: var(--aw-mb-line-bg, ${makeDashedLineBg('%23856842')}); background-attachment: local; overflow-y: auto; }
    #__aw_memo_book__ textarea.aw-mb-paper::placeholder {
    color: var(--aw-mb-muted, #70583d); opacity: 0.78; }
    .aw-mb-index-scroll {
    position: relative; z-index: 2; flex: 1; min-height: 0; overflow-y: auto; margin-top: 6px; padding-right: 4px; display: flex; flex-direction: column; gap: 2px; }
    .aw-mb-group-hdr {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 7px; padding: 3px 4px; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 800; color: var(--aw-mb-accent, #8f652c); border-bottom: 1px solid color-mix(in srgb, var(--aw-mb-accent, #8f652c) 26%, transparent); }
    .aw-mb-group-rename-inp {
    flex: 1; min-width: 80px; padding: 1px 6px; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-family: inherit; border: none; border-bottom: 1px dashed var(--aw-mb-accent, #8f652c); background: transparent; color: var(--aw-mb-ink, #2d2013); outline: none; }
    .aw-mb-index-item {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 4px; cursor: pointer; text-align: left; font-family: inherit; border: none; border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-border, rgba(130, 96, 52, 0.35)) 70%, transparent); background: transparent; color: var(--aw-mb-ink, #2d2013); font-size: calc(11.5px * var(--aw-font-scale, 1)); }
    .aw-mb-index-item:hover {
    background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 8%, transparent); }
    .aw-mb-pin-mini {
    background: transparent; border: none; padding: 0 3px; cursor: pointer; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1; color: var(--aw-mb-accent, #8f652c); opacity: 0.72; }
    .aw-mb-pin-mini--on { opacity: 1; }
    .aw-mb-turn-ear {
    position: absolute; bottom: 6px; z-index: 4; padding: 2px 8px; border-radius: 999px; font-size: calc(10.5px * var(--aw-font-scale, 1)); cursor: pointer; font-family: inherit; border: none; border-bottom: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.5)); background: transparent; color: var(--aw-mb-muted, #70583d); }
    .aw-mb-turn-ear:hover { color: var(--aw-mb-accent, #8f652c); }
    .aw-mb-turn-ear--prev { left: 14px; }
    .aw-mb-turn-ear--next { right: 14px; }
    .aw-mb-turn-ear[disabled] { opacity: 0.25; cursor: default; pointer-events: none; }
    .aw-mb-pagenum {
    position: absolute; bottom: 8px; z-index: 4; font-size: calc(10px * var(--aw-font-scale, 1)); opacity: 0.55; pointer-events: none; }
    .aw-mb-page--left .aw-mb-pagenum { right: 18px; }
    .aw-mb-page--right .aw-mb-pagenum { left: 18px; }
    .aw-mb-arch-box {
    position: relative; z-index: 2; flex: 1; min-height: 0; width: 100%; margin-top: 6px; padding: 6px 8px; border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.45)); border-radius: 6px; outline: none; resize: none; box-sizing: border-box; background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 6%, transparent); color: var(--aw-mb-ink, #2d2013); font-family: inherit; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.55; }
    .aw-mb-fname {
    flex: 1; min-width: 110px; padding: 3px 7px; border-radius: 5px; font-size: calc(11px * var(--aw-font-scale, 1)); font-family: inherit; border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.5)); background: transparent; color: var(--aw-mb-ink, #2d2013); outline: none; }
    .aw-mb-btn-solid {
    padding: 4px 10px; border-radius: 999px; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; cursor: pointer; font-family: inherit; border: 1px solid var(--aw-mb-accent, #8f652c); background: var(--aw-mb-accent, #8f652c); color: #fffaf0; }
    .aw-mb-sync-box {
    margin-top: 6px; padding: 6px 8px; border-radius: 7px; font-size: calc(10.5px * var(--aw-font-scale, 1)); line-height: 1.5; border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.45)); background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 7%, transparent); }
    /* Stickers & Intuitive Transform Handles (Free Rotate + Corner Resize + Single Remove X) */
    .aw-mb-sticker-layer {
    position: absolute; inset: 0; pointer-events: none; z-index: 6; overflow: visible; }
    .aw-mb-sticker {
    position: absolute; transform-origin: center center; pointer-events: auto; display: inline-flex; align-items: center; justify-content: center; width: max-content; max-width: none; box-sizing: border-box; cursor: grab; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; -webkit-tap-highlight-color: transparent; padding: 4px 8px; font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif)); }
    .aw-mb-stk-txt {
    display: block; width: 100%; max-width: 100%; white-space: pre-wrap; word-break: break-word; line-height: 1.28; text-align: center; font-weight: 600; }
    .aw-mb-sticker img.aw-mb-stk-img {
    display: block; width: 100%; height: 100%; object-fit: fill; pointer-events: none; opacity: 1; mix-blend-mode: normal; background: transparent; -webkit-user-drag: none; user-select: none; -webkit-user-select: none; }
    .aw-mb-stk-ctrlwrap {
    position: absolute; transform-origin: center center; pointer-events: none; z-index: 9500 !important; display: inline-flex; align-items: center; justify-content: center; width: max-content; max-width: none; box-sizing: border-box; padding: 4px 8px; outline: 1.5px dashed var(--aw-mb-accent, #d8ab62); border-radius: 7px; background: transparent; touch-action: none; -webkit-tap-highlight-color: transparent; font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif)); }
    .aw-mb-stk-mirror {
    visibility: hidden; pointer-events: none; display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
    .aw-mb-stk-ctrlwrap .aw-mb-stk-rot-knob,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-del-x,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-resize-grip,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-bar {
    pointer-events: auto; }
    .aw-mb-stk-rot-stem {
    position: absolute; top: -15px; left: 50%; width: 1.5px; height: 15px; transform: translateX(-50%); background: var(--aw-mb-accent, #d8ab62); pointer-events: none; }
    .aw-mb-stk-rot-knob {
    position: absolute; top: -25px; left: 50%; width: 12px; height: 12px; transform: translateX(-50%); border-radius: 50%; cursor: grab; background: #fff8ea; border: 2px solid var(--aw-mb-accent, #8f652c); box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35); }
    .aw-mb-stk-del-x {
    position: absolute; top: -9px; right: -9px; width: 17px; height: 17px; padding: 0; border-radius: 50%; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1; font-weight: 800; background: rgba(34, 24, 16, 0.92); color: #fde6ba; border: 1px solid rgba(214, 178, 114, 0.65); box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35); }
    .aw-mb-stk-del-x:hover { background: #a2322d; color: #fff; }
    .aw-mb-stk-resize-grip {
    position: absolute; bottom: -8px; right: -8px; width: 16px; height: 16px; border-radius: 4px; cursor: nwse-resize; display: inline-flex; align-items: center; justify-content: center; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1; font-weight: 700; background: rgba(34, 24, 16, 0.88); color: #fde6ba; border: 1px solid rgba(214, 178, 114, 0.55); box-shadow: 0 2px 5px rgba(0, 0, 0, 0.32); }
    .aw-mb-stk-bar {
    position: absolute; top: calc(100% + 12px); left: 50%; transform: translateX(-50%); z-index: 12; display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border-radius: 999px; background: rgba(34, 24, 16, 0.94); border: 1px solid rgba(214, 178, 114, 0.52); color: #fde6ba; font-size: calc(10px * var(--aw-font-scale, 1)); white-space: nowrap; box-shadow: 0 6px 16px rgba(0, 0, 0, 0.38); }
    .aw-mb-stk-bar button {
    background: rgba(255, 248, 224, 0.12); color: #fde6ba; border: none; border-radius: 4px; padding: 1px 5px; font-size: calc(10px * var(--aw-font-scale, 1)); font-weight: 700; cursor: pointer; font-family: inherit; }
    .aw-mb-stk-bar button:hover { background: rgba(214, 178, 114, 0.32); }
    .aw-mb-stk-fsinp {
    width: 34px; padding: 1px 2px; border-radius: 4px; text-align: center; border: 1px solid rgba(214, 178, 114, 0.45); background: rgba(255, 250, 240, 0.12); color: #fde6ba; font-size: calc(10px * var(--aw-font-scale, 1)); font-weight: 700; font-family: inherit; outline: none; }
    .aw-mb-stk-fsinp::-webkit-outer-spin-button,
    .aw-mb-stk-fsinp::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
    .aw-mb-only-sm { display: none; }
    @media (max-width: 640px) {
      #__aw_memo_book__ { padding: max(10px, env(safe-area-inset-top, 10px)) 10px max(18px, env(safe-area-inset-bottom, 18px)); }
      .aw-mb-desk { width: var(--aw-mb-desk-w, 86vw); height: var(--aw-mb-desk-h, 62vh); max-height: 560px; max-height: calc(100dvh - 36px); max-width: calc(100vw - 20px); }
      .aw-mb-jacket { padding: 7px; }
      .aw-mb-page { padding: 11px 12px 26px; }
      .aw-mb-spread { grid-template-columns: minmax(0, 1fr); }
      .aw-mb-spine { display: none; }
      .aw-mb-page--hidden-sm { display: none; }
      .aw-mb-only-sm { display: inline-flex; }
      .aw-mb-page--left .aw-mb-pagenum { right: 50%; transform: translateX(50%); }
      .aw-mb-page--right .aw-mb-pagenum { left: 50%; transform: translateX(-50%); }
      .aw-mb-float-panel { right: 6px; width: calc(100vw - 36px); max-height: min(64vh, 420px); }
      .aw-mb-stk-bar { max-width: calc(100vw - 28px); flex-wrap: wrap; justify-content: center; } }
  `;
}

module.exports = {
  getAwMemoBookCss,
  makePageRulingBg,
  makeDashedLineBg,
  PARCHMENT_GRAIN_BG,
  LINEN_WEAVE_BG
};
