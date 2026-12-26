const { Z_LAYER } = require('../host/docBridge');
const { getAwBookThemeCss } = require('./baseAndCommonStyles');

function getAwTextFloatCss() {
  return `
    ${getAwBookThemeCss(':is(.aw-book-shelf-card, .aw-book-read-banner)')}
    .aw-lore-term {
    border-bottom: 1.5px dashed color-mix(in srgb, var(--theme-primary-bg, #b45309) 72%, transparent); text-decoration: none; cursor: pointer; border-radius: 2px; padding: 0 1px; background: color-mix(in srgb, var(--theme-primary-bg, #d97706) 8%, transparent); box-shadow: 0 1px 0 color-mix(in srgb, var(--theme-primary-bg, #d97706) 22%, transparent); transition: background 0.16s ease, border-color 0.16s ease; }
    .aw-lore-term:hover, .aw-lore-term:focus-visible {
    background: color-mix(in srgb, var(--theme-primary-bg, #d97706) 17%, transparent); border-bottom-style: solid; outline: none; }
    #__aw_text_popover__ {
    position: fixed; z-index: ${Z_LAYER.TEXT_POPOVER}; --aw-float-fs: 15px; width: min(var(--aw-pop-w, 268px), calc(100vw - 20px)); max-height: min(var(--aw-pop-mh, 300px), calc(100vh - 24px)); overflow-y: auto; pointer-events: auto; display: none; border-radius: 10px; padding: 11px 13px 15px; border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.55)); background: var(--theme-card-bg, rgba(248, 241, 226, 0.97)); color: var(--theme-text-primary, #2b2015); font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif)); font-size: var(--aw-float-fs, 15px); line-height: 1.65; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.25); backdrop-filter: blur(8px); box-sizing: border-box; }
    #__aw_text_popover__.aw-tf--resizing, #__aw_mini_codex__.aw-tf--resizing {
    user-select: none; }
    #__aw_text_popover__ *, #__aw_mini_codex__ * {
    font-family: inherit; }
    .aw-tf-resize-grip {
    position: sticky; float: right; bottom: 2px; width: 15px; height: 15px; margin-top: 2px; margin-right: -4px; display: inline-flex; align-items: center; justify-content: center; cursor: nwse-resize; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1; opacity: 0.55; color: var(--theme-text-muted, #7d6b56); border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent); border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent); border-bottom-right-radius: 4px; touch-action: none; user-select: none; }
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
    position: absolute; right: 5px; bottom: 4px; padding: 1px 6px; border-radius: 999px; font-size: calc(9.5px * var(--aw-font-scale, 1)); background: rgba(15, 18, 28, 0.68); color: #f8fafc; pointer-events: none; }
    .aw-pop-img-wrap[data-aw-img-error="1"] { cursor: default; }
    .aw-pop-img-err {
    min-height: 54px; padding: 8px 10px; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 5px; text-align: center; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.45; color: var(--theme-text-secondary, #5a4632); background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 78%, transparent); text-shadow: none; }
    .aw-pop-img-err .aw-codex-img-retry-btn {
    padding: 2px 8px; border-radius: 999px; cursor: pointer; font-size: calc(10.5px * var(--aw-font-scale, 1)); border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 48%, transparent); background: transparent; color: var(--theme-text-primary, #2b2015); text-shadow: none; }
    .aw-pop-close {
    background: transparent; border: none; padding: 0 4px; cursor: pointer; color: var(--theme-text-muted, #7d6b56); font-size: 14px; line-height: 1; }
    #__aw_mini_codex__ {
    position: fixed; z-index: ${Z_LAYER.MINI_CODEX}; --aw-float-fs: 15px; width: min(var(--aw-mini-w, 460px), calc(100vw - 20px)); height: min(var(--aw-mini-h, 360px), calc(100vh - 24px)); display: none; flex-direction: column; border-radius: 11px; border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.58)); background: var(--theme-card-bg, rgba(248, 241, 226, 0.98)); color: var(--theme-text-primary, #2b2015); font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif)); font-size: calc(var(--aw-float-fs, 15px) - 1px); line-height: 1.6; box-shadow: 0 14px 36px rgba(0, 0, 0, 0.36); backdrop-filter: blur(8px); overflow: hidden; box-sizing: border-box; pointer-events: auto; }
    .aw-mini-head {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; padding: 7px 10px; border-bottom: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent); background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 70%, transparent); }
    .aw-mini-filters {
    display: flex; align-items: center; gap: 5px; flex-wrap: wrap; padding: 6px 10px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent); }
    .aw-mini-search {
    min-width: 110px; width: 130px; padding: 3px 7px; border-radius: 999px; font-size: calc(11px * var(--aw-font-scale, 1)); border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); background: var(--theme-window-bg, rgba(255,255,255,0.65)); color: var(--theme-text-primary, #2b2015); outline: none; }
    .aw-mini-chip {
    padding: 2px 7px; border-radius: 999px; font-size: calc(10px * var(--aw-font-scale, 1)); cursor: pointer; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent); background: transparent; color: var(--theme-text-secondary, #5a4632); }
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
    display: flex; align-items: center; justify-content: space-between; gap: 5px; padding: 5px 7px; margin-bottom: 4px; border-radius: 7px; cursor: pointer; font-size: calc(11px * var(--aw-font-scale, 1)); color: var(--theme-text-primary, #2b2015); border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent); background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.08)) 60%, transparent); }
    .aw-mini-item:hover { background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.16)) 75%, transparent); }
    .aw-mini-item--sel {
    border-color: var(--theme-primary-bg, #967238); box-shadow: 0 0 0 1px color-mix(in srgb, var(--theme-primary-bg, #967238) 36%, transparent); font-weight: 700; }
    .aw-mini-item--locked { opacity: 0.72; }
    .aw-mini-detail {
    flex: 1; min-width: 0; overflow-y: auto; padding: 9px 12px 18px; }
    .aw-mj-meta {
    margin-top: 7px; padding: 6px 8px; border-radius: 8px; display: flex; flex-direction: column; gap: 3px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent); background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.06)) 65%, transparent); font-size: calc(10.5px * var(--aw-font-scale, 1)); line-height: 1.5; color: var(--theme-text-secondary, #4b3a28); }
    .aw-mj-chip {
    display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: calc(9.5px * var(--aw-font-scale, 1)); font-weight: 700; margin-right: 4px; background: color-mix(in srgb, var(--theme-primary-bg, #967238) 13%, transparent); color: var(--theme-primary-bg, #967238); }
    .aw-mj-quote {
    margin-top: 7px; padding: 7px 9px; border-radius: 8px; font-style: italic; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.6; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 80%, transparent); border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #967238) 70%, transparent); color: var(--theme-text-secondary, #4b3a28); }
    .aw-mj-sec {
    margin-top: 7px; padding: 6px 8px; border-radius: 8px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.62; border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent); color: var(--theme-text-secondary, #4b3a28); }
    .aw-mj-hook {
    margin-top: 7px; padding: 6px 8px; border-radius: 8px; font-size: calc(10.8px * var(--aw-font-scale, 1)); line-height: 1.58; background: color-mix(in srgb, var(--theme-primary-bg, #967238) 8%, transparent); border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #967238) 24%, transparent); color: var(--theme-text-secondary, #4b3a28); }
    .aw-mj-lbl {
    font-size: calc(10px * var(--aw-font-scale, 1)); font-weight: 800; letter-spacing: 0.4px; color: var(--theme-primary-bg, #967238); margin-bottom: 2px; }
    .aw-mini-detail--parchment {
    background: color-mix(in srgb, var(--theme-surface-muted, rgba(190, 155, 100, 0.12)) 55%, transparent); }
    .aw-mini-detail--parchment .aw-mj-quote {
    border-left: 2px double var(--theme-primary-bg, #967238); border-right: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); border-radius: 2px; font-style: normal; }
    .aw-mini-detail--parchment .aw-mj-sec, .aw-mini-detail--parchment .aw-mj-meta {
    border-style: double; border-width: 3px; border-radius: 4px; }
    .aw-mj-scroll-div {
    text-align: center; font-size: calc(10px * var(--aw-font-scale, 1)); letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0; }
    .aw-mj-table {
    width: 100%; border-collapse: collapse; margin-top: 7px; font-size: calc(10.5px * var(--aw-font-scale, 1)); border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent); }
    .aw-mj-table th, .aw-mj-table td {
    padding: 4px 6px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent); vertical-align: top; text-align: left; }
    .aw-mj-table th {
    width: 68px; font-weight: 700; color: var(--theme-primary-bg, #967238); background: color-mix(in srgb, var(--theme-primary-bg, #967238) 8%, transparent); }
    .aw-mj-para {
    white-space: pre-wrap; line-height: 1.68; font-size: calc(11px * var(--aw-font-scale, 1)); margin-top: 6px; padding: 7px 9px; border-radius: 6px; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.08)) 65%, transparent); }
    .aw-mini-foot-grip {
    position: absolute; right: 5px; bottom: 5px; z-index: 3; width: 15px; height: 15px; display: flex; align-items: center; justify-content: center; cursor: nwse-resize; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1; opacity: 0.6; color: var(--theme-text-muted, #7d6b56); border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent); border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent); border-bottom-right-radius: 4px; touch-action: none; user-select: none; }
    .aw-mini-foot-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #967238); }
    .aw-world-appear-card {
    box-sizing: border-box; width: min(100%, var(--aw-appear-card-w, 600px)); margin: 14px auto; padding: 13px 15px 12px; border-radius: 13px; border: 1px solid rgba(198, 162, 98, 0.58); outline: 1px solid rgba(198, 162, 98, 0.2); outline-offset: -5px; background: radial-gradient(125% 120% at 14% 0%, rgba(196, 160, 98, 0.16) 0%, rgba(36, 28, 21, 0.96) 52%, rgba(23, 18, 14, 0.98) 100%); color: #f2e8d5; box-shadow: 0 12px 30px rgba(8, 6, 4, 0.44), inset 0 1px 0 rgba(255, 236, 198, 0.14), inset 0 0 28px rgba(206, 168, 102, 0.04); font-family: var(--aw-chat-font, var(--mainFontFamily, "Songti SC", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif)); transition: border-color 0.22s ease, box-shadow 0.22s ease; }
    .aw-world-appear-card:hover { border-color: rgba(220, 182, 114, 0.62); box-shadow: 0 14px 34px rgba(8, 6, 4, 0.52), inset 0 1px 0 rgba(255, 236, 198, 0.2); }
    .aw-appear-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding-bottom: 9px; border-bottom: 1px dashed rgba(196, 160, 98, 0.26); }
    .aw-appear-title-stack { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .aw-appear-eyebrow { font-size: calc(10.5px * var(--aw-font-scale, 1)); letter-spacing: 0.1em; color: #d4b170; opacity: 0.92; font-weight: 600; line-height: 1.25; }
    .aw-appear-title { font-size: 15px; font-weight: 700; color: #f8efe0; line-height: 1.35; overflow-wrap: anywhere; }
    .aw-appear-cat-pill { flex: 0 0 auto; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.4; padding: 2px 10px; border-radius: 999px; border: 1px solid rgba(198, 162, 98, 0.36); background: rgba(154, 116, 56, 0.18); color: #e6c992; font-weight: 600; white-space: nowrap; }
    .aw-appear-stage { perspective: 1200px; -webkit-perspective: 1200px; margin: 11px 0; }
    .aw-appear-flipper { display: grid; grid-template-columns: minmax(0, 1fr); position: relative; width: 100%; min-height: 268px; transform-style: preserve-3d; -webkit-transform-style: preserve-3d; transition: transform 0.58s cubic-bezier(0.22, 1, 0.36, 1); cursor: pointer; user-select: none; }
    .aw-world-appear-card.is-flipped .aw-appear-flipper { transform: rotateY(180deg); -webkit-transform: rotateY(180deg); }
    .aw-appear-face { grid-area: 1 / 1; box-sizing: border-box; width: 100%; min-height: 268px; border-radius: 10px; backface-visibility: hidden; -webkit-backface-visibility: hidden; display: flex; flex-direction: column; justify-content: space-between; }
    .aw-appear-face--front { transform: rotateY(0deg); -webkit-transform: rotateY(0deg); background: linear-gradient(158deg, rgba(58, 43, 29, 0.98) 0%, rgba(25, 19, 14, 0.98) 100%); border: 1px solid rgba(196, 160, 98, 0.28); padding: 10px 10px 8px; overflow: hidden; }
    .aw-appear-face--back { transform: rotateY(180deg); -webkit-transform: rotateY(180deg); background: linear-gradient(162deg, rgba(47, 37, 27, 0.98) 0%, rgba(27, 21, 16, 0.99) 100%); border: 1px solid rgba(196, 160, 98, 0.36); padding: 15px 16px 10px; user-select: text; }
    .aw-world-appear-card:not(.is-flipped) .aw-appear-face--back { pointer-events: none; }
    .aw-world-appear-card.is-flipped .aw-appear-face--front { pointer-events: none; }
    .aw-appear-art-well { flex: 1 1 auto; display: flex; align-items: center; justify-content: center; width: 100%; padding: 0; border-radius: 8px; overflow: hidden; position: relative; background: rgba(14, 11, 8, 0.72); }
    .aw-appear-art-img { display: block !important; width: 100% !important; height: auto !important; max-width: 100% !important; max-height: none !important; object-fit: contain !important; border-radius: 8px !important; clip-path: none !important; mask-image: none !important; -webkit-mask-image: none !important; margin: 0 auto !important; filter: drop-shadow(0 8px 20px rgba(0, 0, 0, 0.48)); transition: filter 0.32s ease; }
    .aw-world-appear-card[data-aw-image-unmasked="0"] .aw-appear-art-img { filter: brightness(0) contrast(1.12); }
    .aw-appear-mystery-seal { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; pointer-events: none; color: rgba(214, 176, 108, 0.62); text-align: center; }
    .aw-appear-mystery-seal::before { content: "✦"; display: grid; place-items: center; width: 86px; height: 86px; border: 1px solid rgba(214, 176, 108, 0.32); border-radius: 50%; box-shadow: inset 0 0 0 5px rgba(214, 176, 108, 0.035), 0 0 22px rgba(214, 176, 108, 0.08); font-size: 25px; }
    .aw-appear-mystery-seal span { font-size: calc(10px * var(--aw-font-scale, 1)); letter-spacing: 0.22em; }
    body:not(.noShadows) .aw-world-appear-card .aw-appear-mystery-seal span { text-shadow: 0 1px 6px #000; }
    .aw-world-appear-card[data-aw-image-unmasked="1"] .aw-appear-mystery-seal { display: none; }
    .aw-appear-flip-cue { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 7px; margin-top: 6px; border-top: 1px solid rgba(196, 160, 98, 0.16); font-size: calc(11px * var(--aw-font-scale, 1)); color: rgba(228, 200, 146, 0.8); letter-spacing: 0.03em; }
    .aw-appear-back-kicker { font-size: calc(11px * var(--aw-font-scale, 1)); font-weight: 600; letter-spacing: 0.08em; color: #d6b372; margin-bottom: 8px; display: flex; align-items: center; gap: 6px; }
    .aw-appear-hook-prose { flex: 1 1 auto; font-size: 13.2px; line-height: 1.74; color: #f1e6d2; text-align: justify; overflow-wrap: anywhere; white-space: pre-wrap; }
    .aw-appear-prose-plaque { margin: 10px 0 11px; padding: 13px 15px; border-radius: 10px; border: 1px solid rgba(196, 160, 98, 0.28); background: linear-gradient(162deg, rgba(44, 34, 25, 0.94) 0%, rgba(27, 21, 16, 0.97) 100%); }
    .aw-appear-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 8px; border-top: 1px dashed rgba(196, 160, 98, 0.22); }
    .aw-appear-foot-hint { font-size: calc(11px * var(--aw-font-scale, 1)); color: rgba(220, 201, 168, 0.66); line-height: 1.35; }
    .aw-appear-inspect-btn { flex: 0 0 auto; padding: 5px 14px; font-size: 12px; font-weight: 600; font-family: inherit; border-radius: 999px; border: 1px solid rgba(210, 168, 100, 0.56); background: linear-gradient(180deg, rgba(162, 120, 56, 0.36) 0%, rgba(112, 76, 32, 0.48) 100%); color: #f9ebd0; cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 238, 204, 0.16); transition: background 0.18s ease, border-color 0.18s ease, transform 0.12s ease; }
    .aw-appear-inspect-btn:hover:not(:disabled) { border-color: rgba(232, 192, 122, 0.82); background: linear-gradient(180deg, rgba(186, 138, 66, 0.48) 0%, rgba(128, 88, 38, 0.6) 100%); }
    .aw-appear-inspect-btn[data-aw-near-pending="1"] { cursor: pointer; opacity: 1; border-color: rgba(232, 192, 122, 0.92); background: linear-gradient(180deg, rgba(96, 126, 82, 0.72), rgba(54, 82, 48, 0.82)); color: #f4ecd2; box-shadow: 0 0 0 1px rgba(232, 192, 122, 0.18), 0 3px 10px rgba(0, 0, 0, 0.28); }
    .aw-appear-inspect-btn[aria-busy="true"] { cursor: progress; opacity: 0.78; }
    .aw-appear-inspect-btn:disabled { cursor: default; opacity: 0.85; border-color: rgba(142, 176, 136, 0.48); background: rgba(72, 98, 68, 0.28); color: #cfe3c8; }
    .aw-books-info-banner { box-sizing: border-box; width: min(100%, 780px); margin: 10px auto; padding: 6px 14px; line-height: 1.35; min-height: 0; border-radius: 10px; border: 1px solid rgba(198, 162, 98, 0.38); border-left: 3px solid #cfa866; background: linear-gradient(92deg, rgba(44, 34, 25, 0.96) 0%, rgba(30, 23, 17, 0.96) 100%); color: #f2e7d3; box-shadow: 0 6px 18px rgba(8, 6, 4, 0.32), inset 0 1px 0 rgba(255, 236, 198, 0.1); font-family: var(--aw-chat-font, var(--mainFontFamily, "Songti SC", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif)); font-size: 12.5px; display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer; transition: border-color 0.18s ease, background 0.18s ease; }
    .aw-books-info-banner:hover { border-color: rgba(224, 188, 122, 0.68); background: linear-gradient(92deg, rgba(52, 40, 29, 0.98) 0%, rgba(36, 28, 20, 0.98) 100%); }
    .aw-books-info-main { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
    .aw-books-seal { flex: 0 0 auto; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; letter-spacing: 0.06em; padding: 1.5px 8px; border-radius: 999px; border: 1px solid rgba(206, 168, 102, 0.44); background: rgba(176, 134, 66, 0.22); color: #ebd09a; }
    .aw-books-name { font-weight: 700; font-size: 13px; color: #fbf2e3; }
    .aw-books-sec-chip { display: inline-flex; align-items: center; font-size: calc(11px * var(--aw-font-scale, 1)); padding: 1px 8px; border-radius: 5px; border: 1px solid rgba(198, 162, 98, 0.28); background: rgba(245, 232, 206, 0.08); color: #e4cfa4; }
    .aw-books-jump { flex: 0 0 auto; font-size: calc(11.5px * var(--aw-font-scale, 1)); font-weight: 600; color: #dfc082; white-space: nowrap; opacity: 0.92; }
    .aw-books-info-banner:hover .aw-books-jump { opacity: 1; color: #f3d79e; }
    @media (prefers-reduced-motion: reduce) { .aw-appear-flipper, .aw-appear-art-img { transition: none !important; } }

    /* A single paper surface for both floor projections; only the book host supplies the palette. */
    .aw-book-shelf-card, .aw-book-read-banner {
      --aw-bs-paper: var(--aw-book-page-bg, #faf5ea);
      --aw-bs-fold: var(--aw-book-page-deep, #f3ead7);
      --aw-bs-ink: var(--aw-book-ink, #2b2117);
      --aw-bs-brass: var(--aw-book-brass, #9a7438);
      --aw-bs-line: var(--aw-book-line, rgba(154,116,56,.34));
      --aw-bs-note: color-mix(in srgb, var(--aw-book-muted, #6f5d47) 68%, var(--aw-bs-ink));
      --aw-bs-accent: color-mix(in srgb, var(--aw-bs-brass) 44%, var(--aw-bs-ink));
      width: min(100%, 720px);
      margin: 12px auto;
      padding: 10px 16px;
      border: 1px solid var(--aw-bs-line);
      border-left: 2px solid var(--aw-bs-brass);
      background: linear-gradient(90deg, var(--aw-bs-fold), transparent 16px), var(--aw-bs-paper);
      color: var(--aw-bs-ink);
      font-family: var(--aw-font-sans, "PingFang SC", "Microsoft YaHei", sans-serif);
      font-size: calc(13px * var(--aw-font-scale, 1));
      line-height: 1.6;
      text-align: start;
      white-space: normal;
      overflow-wrap: anywhere;
      text-rendering: auto;
    }
    :is(.aw-book-shelf-card, .aw-book-read-banner), :is(.aw-book-shelf-card, .aw-book-read-banner) * {
      box-sizing: border-box;
      min-width: 0;
      text-shadow: none !important;
    }
    :is(.aw-book-shelf-card, .aw-book-read-banner) .aw-icon-svg { flex: none; }
    .aw-book-cover {
      position: relative;
      display: grid;
      place-items: center;
      width: 44px;
      aspect-ratio: 5 / 7;
      color: var(--aw-bs-accent);
      background: var(--aw-bs-fold);
      border: 1px solid var(--aw-bs-line);
      border-radius: 2px 4px 4px 2px;
      box-shadow: inset 3px 0 var(--aw-bs-line), 1px 2px 3px var(--aw-bs-line);
      overflow: hidden;
      pointer-events: none;
    }
    .aw-book-cover::after {
      content: "";
      position: absolute;
      inset: 4px 3px 4px 6px;
      border-block: 1px solid var(--aw-bs-line);
    }
    .aw-book-cover[data-aw-cover-state="ready"] svg,
    .aw-book-cover[data-aw-cover-state="ready"]::after { display: none; }
    .aw-book-cover img.aw-book-cover-img {
      position: absolute;
      inset: 0;
      width: 100% !important;
      height: 100% !important;
      max-height: none !important;
      margin: 0 !important;
      padding: 0;
      border: 0;
      border-radius: 0;
      object-fit: cover;
      visibility: hidden;
    }
    .aw-book-cover[data-aw-cover-state="ready"] img.aw-book-cover-img { visibility: visible; }
    .aw-bs-card-head {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 2px 8px;
      padding-bottom: 7px;
      border-bottom: 1px solid var(--aw-bs-line);
    }
    .aw-bs-card-head-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--aw-bs-accent);
    }
    .aw-bs-card-head-meta { margin-inline-start: auto; font-variant-numeric: tabular-nums; }
    .aw-bs-card-row {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      column-gap: 12px;
      align-items: start;
      padding-block: 10px;
    }
    .aw-bs-card-row + .aw-bs-card-row { border-top: 1px dotted var(--aw-bs-line); }
    .aw-bs-card-row:last-child { padding-bottom: 0; }
    .aw-bs-card-row .aw-book-cover { grid-row: 1 / span 3; }
    .aw-bs-card-row-top, .aw-br-banner-main {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 2px 8px;
    }
    .aw-bs-card-head-title, .aw-bs-card-title, .aw-br-banner-title {
      font-family: var(--aw-font-serif, "Songti SC", "STSong", "SimSun", serif);
      font-size: calc(15px * var(--aw-font-scale, 1));
      font-weight: 700;
      line-height: 1.5;
    }
    .aw-bs-card-head-meta, .aw-bs-card-binding, .aw-bs-card-badge, .aw-br-banner-meta {
      font-size: calc(12px * var(--aw-font-scale, 1));
      color: var(--aw-bs-note);
    }
    .aw-bs-card-badge--fresh, .aw-br-banner-seal {
      color: var(--aw-bs-accent);
      font-size: calc(12px * var(--aw-font-scale, 1));
      font-weight: 700;
    }
    .aw-bs-card-summary { margin-top: 3px; line-height: 1.7; }
    .aw-bs-card-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 6px;
    }
    .aw-book-shelf-card .aw-bs-card-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      width: auto;
      max-width: 100%;
      height: auto;
      min-height: 30px;
      margin: 0;
      padding: 4px 10px;
      border-radius: 3px;
      border: 1px solid var(--aw-bs-line);
      background: var(--aw-bs-fold);
      color: var(--aw-bs-ink);
      box-shadow: none;
      font-family: inherit;
      font-size: calc(12px * var(--aw-font-scale, 1));
      line-height: 1.5;
      white-space: normal;
      cursor: pointer;
    }
    .aw-book-shelf-card .aw-bs-card-btn--codex {
      background: transparent;
      border-color: transparent;
      color: var(--aw-bs-accent);
    }
    .aw-book-shelf-card .aw-bs-card-btn:hover, .aw-book-shelf-card .aw-bs-card-btn.is-active {
      background: color-mix(in srgb, var(--aw-bs-brass) 14%, var(--aw-bs-paper));
      border-color: var(--aw-bs-brass);
    }
    .aw-book-shelf-card .aw-bs-card-btn.is-active { font-weight: 700; }
    .aw-book-read-banner {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: 4px 12px;
      cursor: pointer;
    }
    .aw-book-read-banner .aw-book-cover { width: 38px; }
    .aw-br-banner-title { flex-basis: 100%; }
    .aw-br-banner-cta {
      color: var(--aw-bs-accent);
      font-size: calc(13px * var(--aw-font-scale, 1));
      font-weight: 700;
    }
    .aw-book-read-banner:hover { border-color: var(--aw-bs-brass); }
    .aw-book-read-banner:hover .aw-br-banner-cta { text-decoration: underline; text-underline-offset: 3px; }
    .aw-book-read-banner:focus-visible, .aw-book-shelf-card .aw-bs-card-btn:focus-visible {
      outline: 2px solid var(--aw-bs-accent);
      outline-offset: -2px;
    }
    @media (max-width: 560px) {
      .aw-book-shelf-card, .aw-book-read-banner { padding: 9px 10px; }
      .aw-bs-card-row { column-gap: 8px; align-items: center; }
      .aw-bs-card-row .aw-book-cover { grid-row: 1; width: 34px; }
      .aw-bs-card-title { flex-basis: 100%; }
      .aw-bs-card-summary, .aw-bs-card-actions { grid-column: 1 / -1; }
      .aw-book-shelf-card .aw-bs-card-btn { min-height: 36px; }
      .aw-book-read-banner { grid-template-columns: auto minmax(0, 1fr); gap: 2px 8px; }
      .aw-book-read-banner .aw-book-cover { grid-row: 1 / span 2; }
      .aw-br-banner-cta { justify-self: end; }
    }

  `;
}

module.exports = {
  getAwTextFloatCss
};
