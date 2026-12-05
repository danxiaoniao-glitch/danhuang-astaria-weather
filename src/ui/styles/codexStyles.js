// Codex SplitShell, DirectoryTree, FilterToolbar, NDimView, LoreArticle, Creature Dossier & Phenomena styles.
// Layout scroll containers (.aw-codex-body, .aw-codex-list, .aw-codex-reader) are strictly isolated from content cards.

function getAwCodexCss() {
  return `
      #__aw_codex_modal__ {
        --aw-book-page-bg: #faf5ea;
        --aw-book-page-deep: #f3ead7;
        --aw-book-jacket: linear-gradient(145deg, #2d241d, #1f1914);
        --aw-book-jacket-solid: #2d241d;
        --aw-book-brass: #9a7438;
        --aw-book-brass-light: #c4a062;
        --aw-book-ink: #2b2117;
        --aw-book-muted: #6f5d47;
        --aw-book-line: rgba(154, 116, 56, 0.34);
        --aw-book-spine-opacity: 0.72;
        --theme-card-bg: var(--aw-book-page-bg);
        --theme-card-border: var(--aw-book-line);
        --theme-surface-muted: color-mix(in srgb, var(--aw-book-page-deep) 58%, transparent);
        --theme-text-primary: var(--aw-book-ink);
        --theme-text-secondary: var(--aw-book-muted);
        --theme-text-muted: color-mix(in srgb, var(--aw-book-muted) 82%, transparent);
        --theme-primary-bg: var(--aw-book-brass);
        --theme-primary-text: #fffaf0;
        position: fixed;
        left: calc(50% + var(--aw-codex-dx, 0px));
        top: calc(50% + var(--aw-codex-dy, 0px));
        transform: translate(-50%, -50%);
        z-index: 8945;
        width: min(var(--aw-codex-w, 820px), calc(100vw - 24px));
        height: min(var(--aw-codex-h, 580px), calc(100vh - 24px));
        min-width: 0; min-height: 0;
        display: grid; grid-template-columns: minmax(0, 1fr) 28px; grid-template-rows: minmax(0, 1fr);
        overflow: visible;
        border: 0; border-radius: 12px;
        background: transparent;
        color: var(--theme-text-primary, #2b2117);
        font: 11.5px/1.55 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: none;
        backdrop-filter: none;
        pointer-events: auto;
        animation: awBookSpreadOpen 250ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      #__aw_codex_modal__[data-aw-top-portal="1"] { z-index: 2147482920; }
      #__aw_changelog_modal__[data-aw-top-portal="1"] { z-index: 2147482940; }
      #__aw_lightbox__, #__aw_img_lightbox__ { z-index: 2147482960; }
      .aw-codex-domain-tab--end { margin-left: auto; position: relative; }
      .aw-codex-domain-tab--end .aw-red-dot { right: -5px; top: -4px; }
      .aw-codex-body > .aw-master-workbench { min-width: 0; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 10px 12px 16px; }
      .aw-master-anchors { position: sticky; top: -10px; z-index: 2; display: flex; flex-wrap: wrap; gap: 5px; padding: 7px 0 10px; background: color-mix(in srgb, var(--theme-card-bg, rgba(248,241,226,.98)) 94%, transparent); backdrop-filter: blur(6px); }
      .aw-master-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; align-items: start; }
      .aw-master-card { min-width: 0; padding: 10px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,.07)) 58%, transparent); box-shadow: 0 5px 16px rgba(40,28,16,.08); scroll-margin-top: 46px; }
      .aw-master-card > h3 { margin: 0 0 7px; padding-bottom: 5px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent); font: 700 12px/1.4 "Noto Serif SC", "Microsoft YaHei", serif; color: var(--theme-text-primary, #2b2015); }
      @media (min-width: 760px) { .aw-master-grid { column-gap: 32px; } }
      @media (max-width: 759px) { .aw-master-grid { grid-template-columns: minmax(0, 1fr); } }
      @media (max-width: 380px) {
        #__aw_codex_modal__ { min-width: 0; width: calc(100vw - 8px); height: calc(100vh - 8px); }
      }
      .aw-codex-head, .aw-codex-domain-tabs { cursor: move; user-select: none; }
      .aw-codex-resize-grip {
        position: absolute; right: 3px; bottom: 3px; z-index: 25;
        width: 18px; height: 18px; display: flex; align-items: center; justify-content: center;
        cursor: nwse-resize; font-size: 11px; line-height: 1; opacity: 0.68;
        color: var(--theme-text-muted, #7d6b56);
        border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
        border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
        border-bottom-right-radius: 5px; user-select: none; touch-action: none;
      }
      .aw-codex-resize-grip:hover { opacity: 1; color: var(--theme-primary-bg, #8b3a2b); border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-codex-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        padding: 9px 12px; border-bottom: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      }
      .aw-codex-token-bar { padding: 4px 12px 0; }
      .aw-codex-token-bar .aw-mod-token-stats { margin: 0; }
      .aw-codex-filters {
        display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center;
        padding: 7px 12px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-codex-search {
        margin-left: auto; width: 144px; max-width: 100%; padding: 3px 9px; border-radius: 999px; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
        color: var(--theme-text-primary, #2b2015);
        outline: none;
      }
      .aw-codex-search:focus { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-codex-body { flex: 1; min-height: 0; overflow: hidden; display: grid; grid-template-columns: var(--aw-workbench-cols, minmax(0, 1.05fr) minmax(0, 1.25fr)); }
      .aw-codex-list {
        min-height: 0; min-width: 0;
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 8px;
        border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        display: flex; flex-direction: column; gap: 5px;
      }
      .aw-codex-reader {
        min-height: 0; min-width: 0;
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 11px 13px;
      }
      .aw-codex-reader > * { flex-shrink: 0; }

      #__aw_codex_modal__[data-aw-book-theme="journal"] {
        --aw-book-page-bg: #faf5ea; --aw-book-page-deep: #f3ead7;
        --aw-book-jacket: linear-gradient(145deg, #2d241d, #1f1914); --aw-book-jacket-solid: #2d241d;
        --aw-book-brass: #9a7438; --aw-book-brass-light: #c4a062;
        --aw-book-ink: #2b2117; --aw-book-muted: #6f5d47; --aw-book-line: rgba(154, 116, 56, 0.34);
      }
      #__aw_codex_modal__[data-aw-book-theme="parchment"] {
        --aw-book-page-bg: #f4ead4; --aw-book-page-deep: #eadcc0;
        --aw-book-jacket: linear-gradient(145deg, #36281c, #261b12); --aw-book-jacket-solid: #36281c;
        --aw-book-brass: #8f652c; --aw-book-brass-light: #c29a58;
        --aw-book-ink: #302317; --aw-book-muted: #725c3f; --aw-book-line: rgba(143, 101, 44, 0.36);
      }
      #__aw_codex_modal__[data-aw-book-theme="archive"] {
        --aw-book-page-bg: #f5f6f8; --aw-book-page-deep: #e7ebef;
        --aw-book-jacket: linear-gradient(145deg, #1e2630, #141a21); --aw-book-jacket-solid: #1e2630;
        --aw-book-brass: #49657a; --aw-book-brass-light: #89a2b5;
        --aw-book-ink: #202a33; --aw-book-muted: #586a78; --aw-book-line: rgba(73, 101, 122, 0.32);
      }
      #__aw_codex_modal__[data-aw-book-theme="minimal"] {
        --aw-book-page-bg: #fcfaf5; --aw-book-page-deep: #f3efe6;
        --aw-book-jacket: linear-gradient(145deg, #f7f2e8, #e8dfcf); --aw-book-jacket-solid: #d8c7a8;
        --aw-book-brass: #6e5d49; --aw-book-brass-light: #a9987f;
        --aw-book-ink: #29241d; --aw-book-muted: #716455; --aw-book-line: rgba(110, 93, 73, 0.24);
        --aw-book-spine-opacity: 0.22;
      }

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
        position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; border-radius: 6px;
        display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr);
        background:
          radial-gradient(circle at 0 0, color-mix(in srgb, var(--aw-book-brass) 5%, transparent), transparent 42%),
          radial-gradient(circle at 100% 100%, color-mix(in srgb, var(--aw-book-brass) 5%, transparent), transparent 42%),
          var(--aw-book-page-bg);
        box-shadow: inset 0 0 0 1px rgba(255,255,255,.58), inset 0 0 28px rgba(93, 68, 35, 0.05), 3px 3px 0 var(--aw-book-page-deep), 6px 6px 0 color-mix(in srgb, var(--aw-book-page-deep) 78%, #fff), -3px 3px 0 var(--aw-book-page-deep), -6px 5px 0 color-mix(in srgb, var(--aw-book-page-deep) 72%, #fff);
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
      #__aw_codex_modal__[data-aw-book-view="master"] .aw-book-spread > [data-aw-codex-body="1"],
      #__aw_codex_modal__[data-aw-book-view="studio"] .aw-book-spread > [data-aw-codex-body="1"] { display: block; grid-column: 1 / -1; grid-row: 1 / -1; height: 100%; overflow: auto; }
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
        color: var(--aw-book-brass); opacity: .38; font-size: 10px; pointer-events: none;
      }
      .aw-codex-token-bar { padding: 3px 12px 2px; border-bottom: 1px dashed color-mix(in srgb, var(--aw-book-line) 62%, transparent); background: var(--aw-book-page-bg); }
      .aw-codex-token-bar .aw-mod-token-stats { margin: 0; font-size: 10px; }
      .aw-codex-domain-tabs {
        grid-column: 2; grid-row: 1; display: flex; flex-direction: column; gap: 6px;
        padding: 14px 0; min-height: 0; z-index: 8;
      }
      .aw-codex-domain-tabs .aw-chip {
        width: 28px; min-height: 46px; height: auto; margin-left: -1px; padding: 5px 0;
        writing-mode: vertical-rl; border-radius: 0 6px 6px 0; border: 1px solid var(--aw-book-line);
        background: color-mix(in srgb, var(--aw-book-jacket-solid) 22%, var(--aw-book-page-deep));
        color: var(--aw-book-ink); box-shadow: 2px 2px 5px rgba(40,28,16,.14);
      }
      .aw-codex-domain-tabs .aw-chip--on {
        margin-left: -2px; border-left-color: transparent; background: var(--aw-book-page-bg);
        color: var(--aw-book-ink); box-shadow: inset 2px 0 0 var(--aw-book-brass), 2px 2px 6px rgba(40,28,16,.12);
      }
      .aw-codex-domain-tabs .aw-codex-domain-tab--end { margin-top: auto; margin-left: -1px; }
      .aw-codex-domain-tabs .aw-codex-domain-tab--end.aw-chip--on { margin-left: -2px; }
      .aw-codex-domain-tabs .aw-red-dot { right: -3px; top: -3px; }
      .aw-book-mobile-bar { display: none; }
      .aw-book-drawer-scrim { display: none; }
      .aw-book-ribbon-grip {
        position: absolute; z-index: 30; left: calc((100% - 28px) / 2); bottom: -14px;
        width: 18px; height: 14px; transform: translateX(-50%); cursor: move; touch-action: none;
        clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%);
        background: linear-gradient(180deg, var(--aw-book-brass-light), var(--aw-book-brass));
        filter: drop-shadow(0 2px 2px rgba(40,28,16,.24));
      }
      .aw-codex-resize-grip { right: 30px; bottom: 2px; color: var(--aw-book-brass); border-color: var(--aw-book-brass) !important; }
      .aw-codex-resize-grip:hover { color: var(--aw-book-brass); }
      .aw-master-anchors { background: color-mix(in srgb, var(--aw-book-page-bg) 94%, transparent); }
      .aw-master-card { background: color-mix(in srgb, var(--aw-book-page-deep) 42%, transparent); border-color: var(--aw-book-line); }
      .aw-master-card > h3 { border-bottom-color: var(--aw-book-line); }
      .aw-book-spread > [data-aw-codex-body="1"] > :is(.aw-codex-list, .aw-codex-reader) { animation: awBookPageTurnFade 160ms ease-out both; }
      @keyframes awBookSpreadOpen {
        from { opacity: 0; transform: translate(-50%, -50%) scale(.965, .985); }
        to { opacity: 1; transform: translate(-50%, -50%) scale(1, 1); }
      }
      @keyframes awBookPageTurnFade { from { opacity: .35; } to { opacity: 1; } }
      .aw-codex-item {
        flex-shrink: 0;
        display: flex; align-items: center; gap: 7px; padding: 6px 8px; border-radius: 8px; cursor: pointer; text-align: left;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 60%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-codex-item--sel { border-color: var(--theme-primary-bg, #8b3a2b); box-shadow: 0 0 0 1px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 40%, transparent); }
      .aw-codex-item--high { border-color: rgba(180, 83, 9, 0.48); background: rgba(217, 119, 6, 0.10); }
      .aw-codex-item--ok { border-color: rgba(77, 124, 91, 0.42); background: rgba(77, 124, 91, 0.09); }
      .aw-codex-item--locked { opacity: 0.72; }
      .aw-lore-quote {
        margin-top: 8px; padding: 8px 10px; border-radius: 8px; font-style: italic; line-height: 1.68; font-size: 11.5px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 80%, transparent);
        border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 70%, transparent);
      }
      .aw-lore-meta {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px; display: flex; flex-direction: column; gap: 4px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 65%, transparent);
        font-size: 11px; line-height: 1.55;
      }
      .aw-lore-chip {
        display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; margin-right: 5px;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 13%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-lore-sec {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        font-size: 11.5px; line-height: 1.68;
      }
      .aw-lore-hook {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 8%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 24%, transparent);
        font-size: 11.2px; line-height: 1.64;
      }
      .aw-lore-lbl { font-size: 10.5px; font-weight: 800; letter-spacing: 0.4px; color: var(--theme-primary-bg, #8b3a2b); margin-bottom: 3px; }
      .aw-lore-txt { white-space: pre-wrap; }
      .aw-lore-para { white-space: pre-wrap; line-height: 1.7; font-size: 11.5px; margin-top: 6px; }
      .aw-radar-toggle {
        margin-top: 7px; width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 5px 9px; border-radius: 7px; cursor: pointer; font: inherit; font-size: 11px; text-align: left;
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-radar-toggle:hover {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent);
      }
      .aw-radar-panel {
        flex-shrink: 0;
        margin-top: 6px; padding: 9px 10px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
        display: flex; flex-direction: column; gap: 7px; font-size: 10.8px;
      }
      .aw-radar-grid {
        display: grid; grid-template-columns: 126px minmax(0, 1fr); gap: 10px; align-items: center;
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
        font-family: inherit; font-size: 11px; white-space: normal; overflow-x: visible; overflow-wrap: anywhere;
      }
      .aw-creature-pool-summary {
        flex: none; margin: 0 0 5px; padding: 4px 6px; font-size: 11px; line-height: 1.45;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
        border-radius: 6px; overflow-wrap: anywhere; min-width: 0;
      }
      .aw-creature-pool-summary--journal { background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 7%, transparent); }
      .aw-creature-pool-summary--parchment { background: color-mix(in srgb, #ad854c 12%, transparent); }
      .aw-creature-pool-summary--minimal { border-width: 0 0 1px; border-radius: 0; }
      .aw-phenology-list, .aw-phenology-reader { min-width: 0; min-height: 0; }
      .aw-phenology-panel { min-width: 0; flex-shrink: 0; }
      .aw-phenology-panel h3 { margin: 0 0 2px; font-size: 11px; font-weight: 700; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-phenology-list .aw-codex-item { min-width: 0; }
      .aw-phenology-item-label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .aw-phenology-columns { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); align-items: end; gap: 6px; padding: 8px 4px 4px; }
      .aw-phenology-column { display: grid; justify-items: center; gap: 4px; color: var(--theme-text-secondary, #765f48); font-size: 10px; }
      .aw-phenology-column strong { color: var(--theme-text-primary, #2b2015); font-size: 11px; }
      .aw-phenology-column--focus { color: var(--theme-primary-bg, #8b3a2b); font-weight: 700; }
      .aw-phenology-track { position: relative; box-sizing: border-box; width: min(100%, 40px); height: 125px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 60%, transparent); border-radius: 5px; background: color-mix(in srgb, var(--theme-surface-muted, #e9dbbd) 55%, transparent); overflow: hidden; }
      .aw-phenology-column--focus .aw-phenology-track { border-color: var(--theme-primary-bg, #8b3a2b); outline: 1px solid var(--theme-primary-bg, #8b3a2b); }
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
        font-family: Consolas, "Noto Sans SC", monospace; font-size: 10px; padding: 4px 7px; border-radius: 5px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 65%, transparent);
      }
      .aw-radar-ax {
        display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; align-items: center; gap: 6px; font-size: 10.5px;
      }
      .aw-radar-tips {
        margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 2px; font-size: 10.5px; line-height: 1.5;
      }
      .aw-creature-dossier { overflow-wrap: anywhere; }
      .aw-creature-heading { margin: 0 0 5px; font-style: normal; }
      #__aw_codex_modal__ .aw-creature-definition {
        border-width: 0 0 0 3px; border-left-style: solid; border-radius: 0;
        font-style: italic; background: transparent;
      }
      .aw-creature-child { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 7px; }
      .aw-creature-child > .aw-lore-txt { flex: 1 1 85px; min-width: 0; margin: 0; }
      .aw-creature-child-name { max-width: 100%; margin: 0; }
      .aw-creature-items { display: grid; gap: 4px; }
      #__aw_codex_modal__ .aw-creature-ecology {
        border: 0; background: color-mix(in srgb, var(--theme-surface-muted, #e9dbbd) 65%, transparent);
      }
      .aw-creature-abilities {
        margin-top: 9px; padding: 2px 0 2px 8px; font-size: 11.5px;
        border-left: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      }
      .aw-creature-taming {
        margin-top: 9px; padding: 4px 8px; font-size: 11px;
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
      button.aw-creature-fragment:hover .aw-creature-mask { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-creature-fragment--peek {
        padding: 3px 6px; border-inline-start: 2px dotted var(--theme-card-border, #8b7355);
        background: color-mix(in srgb, var(--theme-card-border, #ab8758) 8%, transparent);
      }
      button.aw-creature-fragment:is(.aw-creature-fragment--peek, .aw-creature-fragment--manual):hover {
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-creature-fragment-note { font-size: 10px; color: var(--theme-text-muted, #7d6b56); font-style: normal; }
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
        padding: 16px; box-sizing: border-box;
        background: rgba(18, 13, 8, 0.48);
        backdrop-filter: blur(2px);
        pointer-events: auto;
      }
      .aw-creature-confirm {
        box-sizing: border-box; width: min(360px, calc(100% - 24px)); padding: 14px 16px;
        border: 1px solid var(--theme-card-border, #ab8758); border-radius: 10px;
        background: var(--theme-card-bg, #faf2df); color: var(--theme-text-primary, #2b2015);
        font: inherit; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
      }
      .aw-creature-confirm p { margin: 0 0 10px; line-height: 1.55; }
      .aw-creature-confirm-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
      [data-aw-creature-theme="minimal"] :is(.aw-lore-sec:not(.aw-creature-ecology), .aw-lore-meta) {
        background: none; border: 0; padding-inline: 0;
      }
      .aw-codex-themes { display: inline-flex; align-items: center; gap: 3px; flex-wrap: wrap; }
      .aw-codex-pop-wrap { position: relative; display: inline-flex; align-items: center; }
      .aw-codex-pop-menu {
        position: absolute; top: calc(100% + 5px); right: 0; z-index: 30;
        display: flex; align-items: center; gap: 4px; padding: 5px 7px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 55%, transparent);
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.99));
        box-shadow: 0 8px 22px rgba(0,0,0,0.28); white-space: nowrap;
      }
      .aw-codex-subdrawer {
        width: 100%; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px;
        margin-top: 3px; padding-top: 5px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
      }
      .aw-cx-cnt { margin-left: 2px; font-size: 9px; opacity: 0.78; font-weight: 600; }
      .aw-weight-seg {
        display: inline-flex; align-items: center; border-radius: 999px; overflow: hidden;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 50%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
      }
      .aw-seg-btn {
        border: none; background: transparent; cursor: pointer; font: inherit;
        padding: 2px 7px; font-size: 10px; line-height: 1.35;
        color: var(--theme-text-secondary, #5c4935); white-space: nowrap;
      }
      .aw-seg-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent); }
      .aw-seg-btn:disabled { opacity: 0.42; cursor: not-allowed; }
      .aw-seg-btn--on {
        background: var(--theme-primary-bg, #8b3a2b);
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
        border-left: 2px double var(--theme-primary-bg, #8b3a2b);
        border-right: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        border-radius: 2px; font-style: normal;
      }
      .aw-codex-reader--parchment .aw-lore-sec, .aw-codex-reader--parchment .aw-lore-meta {
        border-style: double; border-width: 3px; border-radius: 4px;
      }
      .aw-lore-scroll-div { text-align: center; font-size: 10px; letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0; }
      .aw-codex-reader--archive .aw-lore-table {
        width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
      }
      .aw-lore-table th, .aw-lore-table td {
        padding: 5px 7px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        vertical-align: top; text-align: left;
      }
      .aw-lore-table th {
        width: 74px; font-weight: 700; color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 7%, transparent);
      }
      .aw-codex-reader--minimal .aw-lore-para {
        font-family: "Consolas", "Noto Sans SC", monospace; font-size: 11px;
        padding: 8px 10px; border-radius: 6px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
      }
      .aw-codex-img-box {
        margin-top: 8px;
        display: flex;
        flex-direction: column;
        gap: 0;
      }
      .aw-codex-img-box > .aw-codex-img-wrap { margin-top: 0; }
      .aw-codex-img-box--silhouette > .aw-codex-img-wrap,
      .aw-codex-img-box--peeked > .aw-codex-img-wrap {
        border-bottom-left-radius: 0;
        border-bottom-right-radius: 0;
      }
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
        border-color: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 62%, transparent);
      }
      .aw-codex-img--silhouette { filter: brightness(0) drop-shadow(0 1px 2px rgba(255,255,255,0.22)); }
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
      .aw-codex-peek-bar {
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
        width: 100%; box-sizing: border-box;
        padding: 4px 9px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        border-top: 0;
        border-radius: 0 0 9px 9px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 82%, transparent);
        color: var(--theme-text-secondary, #5c4935);
        font: inherit; font-size: 10.5px; line-height: 1.4;
      }
      button.aw-codex-peek-bar {
        cursor: pointer; text-align: center; justify-content: center;
        transition: background-color 0.15s ease, color 0.15s ease;
      }
      button.aw-codex-peek-bar:hover {
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-codex-peek-bar--active {
        background: color-mix(in srgb, rgba(217, 119, 6, 0.14) 75%, var(--theme-surface-muted, rgba(160,130,90,0.10)));
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-codex-peek-rehide {
        padding: 1px 7px; border-radius: 999px; cursor: pointer; font: inherit; font-size: 10px; font-weight: 600;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 52%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fffaf0) 80%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-codex-peek-rehide:hover {
        border-color: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-codex-peek-banner {
        margin-top: 7px; padding: 6px 9px; border-radius: 8px;
        display: flex; align-items: center; justify-content: space-between; gap: 6px 8px; flex-wrap: wrap;
        border: 1px dashed rgba(180, 83, 9, 0.48);
        background: rgba(217, 119, 6, 0.10);
        color: var(--theme-text-primary, #2b2015);
        font-size: 10.8px; line-height: 1.45;
      }
      .aw-codex-mask-actions {
        margin-top: 8px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      }
      #__aw_codex_modal__ .aw-tag-pill,
      #__aw_codex_modal__ .aw-chip {
        display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
        height: 22px; padding: 0 8px; border-radius: 999px; font-size: 10.5px;
        line-height: 1; vertical-align: middle; white-space: nowrap;
      }
      #__aw_codex_modal__ .aw-codex-filters select.aw-chip { height: 22px; padding: 0 20px 0 8px; line-height: 20px; }
      #__aw_codex_modal__ .aw-weight-seg { display: inline-flex; align-items: center; box-sizing: border-box; height: 22px; border-radius: 999px; overflow: hidden; }
      #__aw_codex_modal__ .aw-seg-btn { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; height: 100%; padding: 0 8px; font-size: 10.5px; line-height: 1; }
      .aw-chip-row > .aw-codex-mask-actions { display: contents; margin-top: 0; }
      [data-aw-top-portal="1"]#__aw_codex_modal__ { z-index: 2147483000; }
      .aw-chip--story-unlock {
        font-weight: 700;
        border-color: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 55%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 12%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-chip--story-unlock:hover:not(:disabled) {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
      }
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
        font-size: 9.8px;
        line-height: 1.45;
        white-space: nowrap;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-pheno-mini-slot.is-focused {
        font-weight: 700;
        border-color: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 58%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 12%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-pheno-mini-slot.is-supercritical {
        font-weight: 700;
        border-color: rgba(217, 119, 6, 0.72);
        background: rgba(217, 119, 6, 0.14);
        color: #b91c1c;
      }
      .aw-codex-filters select.aw-chip {
        padding: 2px 7px;
        height: 22px;
        font-size: 10.5px;
        cursor: pointer;
        outline: none;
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
        padding: 4px 8px; margin-top: 3px; border-radius: 7px; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
        color: var(--theme-text-secondary, #5c4935);
        font: inherit; font-size: 10.5px; font-weight: 700; text-align: left;
        transition: background-color 0.14s ease, border-color 0.14s ease;
      }
      .aw-dir-group-hdr:hover {
        border-color: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 55%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 8%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dir-group-arrow { display: inline-block; font-size: 9px; line-height: 1; transition: transform 0.16s ease; }
      .aw-dir-group-hdr[aria-expanded="false"] .aw-dir-group-arrow,
      .aw-dir-group-hdr--collapsed .aw-dir-group-arrow { transform: rotate(-90deg); }
      .aw-dir-group-cnt {
        padding: 0 5px; border-radius: 999px; font-size: 9.5px; font-weight: 600;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 12%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-ndim-matrix-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .aw-codex-error-boundary {
        margin: 10px; padding: 12px 14px; border-radius: 9px;
        border: 1.5px dashed color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 52%, var(--theme-card-border, #8b7355));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.96)) 92%, var(--theme-surface-muted, rgba(160,130,90,0.12)));
        color: var(--theme-text-primary, #2b2015);
        display: flex; flex-direction: column; gap: 8px;
        font-size: 11.5px; line-height: 1.55;
      }
      .aw-codex-error-boundary .aw-error-summary {
        font-family: Consolas, "Noto Sans SC", monospace; font-size: 10.5px;
        padding: 6px 8px; border-radius: 6px; overflow-wrap: anywhere;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 80%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-codex-error-boundary .aw-error-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      @media (max-width: 759px) {
        #__aw_codex_modal__ {
          width: calc(100vw - 8px); height: calc(100vh - 8px);
          grid-template-columns: minmax(0, 1fr); grid-template-rows: 30px minmax(0, 1fr);
          border-radius: 10px;
        }
        .aw-book-case { grid-column: 1; grid-row: 2; padding: 4px 4px 4px 8px; border-radius: 8px; }
        .aw-book-case::before {
          content: ''; position: absolute; z-index: 12; left: 0; top: 0; bottom: 0; width: 5px;
          border-radius: 7px 0 0 7px; pointer-events: none;
          background: linear-gradient(90deg, color-mix(in srgb, var(--aw-book-jacket-solid) 92%, #000), var(--aw-book-jacket-solid));
          box-shadow: inset -1px 0 var(--aw-book-brass-light), 1px 0 2px rgba(40,28,16,.18);
        }
        .aw-book-spread { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); border-radius: 4px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.54), 2px 2px 0 var(--aw-book-page-deep), -2px 2px 0 var(--aw-book-page-deep); }
        .aw-codex-domain-tabs {
          grid-column: 1; grid-row: 1; flex-direction: row; gap: 0; padding: 0; overflow: hidden;
          border-radius: 9px 9px 0 0; background: var(--aw-book-jacket);
        }
        .aw-codex-domain-tabs .aw-chip,
        .aw-codex-domain-tabs .aw-codex-domain-tab--end,
        .aw-codex-domain-tabs .aw-codex-domain-tab--end.aw-chip--on {
          flex: 1 1 0; min-width: 0; width: auto; height: 30px; min-height: 30px; margin: 0; padding: 0 2px;
          writing-mode: horizontal-tb; border-radius: 0; border-width: 0 0 1px;
          font-size: 10px; box-shadow: none; background: color-mix(in srgb, var(--aw-book-jacket-solid) 30%, var(--aw-book-page-deep));
        }
        .aw-codex-domain-tabs .aw-chip--on {
          background: var(--aw-book-page-bg); box-shadow: inset 0 -2px var(--aw-book-brass);
        }
        .aw-codex-domain-tabs .aw-red-dot { right: 2px; top: 2px; }
        .aw-codex-head { padding: 5px 7px 6px; gap: 4px; }
        .aw-codex-head::before { display: none; }
        .aw-codex-head .aw-chip { height: 22px; padding: 0 6px; font-size: 10px; }
        .aw-codex-token-bar { padding: 2px 7px; }
        .aw-book-mobile-bar {
          display: flex; align-items: center; gap: 5px; height: 30px; flex: 0 0 30px;
          padding: 2px 7px; border-bottom: 1px dashed var(--aw-book-line); background: var(--aw-book-page-bg);
        }
        .aw-book-mobile-bar .aw-chip { height: 24px; padding: 0 7px; font-size: 10px; }
        .aw-book-mobile-position { margin-left: auto; font-size: 10px; color: var(--aw-book-muted); font-variant-numeric: tabular-nums; }
        .aw-book-mobile-nav { display: inline-flex; gap: 4px; }
        #__aw_codex_modal__[data-aw-book-view="master"] .aw-book-mobile-bar,
        #__aw_codex_modal__[data-aw-book-view="studio"] .aw-book-mobile-bar { display: none; }
        .aw-book-spine-line { display: none; }
        .aw-book-spread > [data-aw-codex-body="1"],
        #__aw_codex_modal__[data-aw-book-view="master"] .aw-book-spread > [data-aw-codex-body="1"],
        #__aw_codex_modal__[data-aw-book-view="studio"] .aw-book-spread > [data-aw-codex-body="1"] { display: block; height: 100%; overflow: hidden; }
        .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-reader {
          grid-column: 1; grid-row: 1; width: 100%; height: 100%; padding: 10px 11px 14px 12px;
        }
        #__aw_codex_modal__[data-aw-book-view="spread"] .aw-book-spread > .aw-codex-filters {
          display: flex !important; position: absolute; z-index: 22; top: 0; left: 0; bottom: auto;
          width: min(84%, 308px); min-height: 0; max-height: 92px; overflow-y: auto;
          padding: 8px 10px; border-right: 1px solid var(--aw-book-line); border-bottom: 1px dashed var(--aw-book-line);
          background: var(--aw-book-page-bg); box-shadow: 8px 0 22px rgba(40,28,16,.12);
          transform: translateX(-104%); visibility: hidden;
          transition: transform 220ms cubic-bezier(.22,1,.36,1), visibility 0s linear 220ms;
        }
        #__aw_codex_modal__[data-aw-book-view="spread"] .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-list {
          position: absolute; z-index: 21; top: 0; bottom: 0; left: 0; width: min(84%, 308px);
          padding: 102px 10px 12px; border-right: 1px solid var(--aw-book-line); background: var(--aw-book-page-bg);
          box-shadow: 8px 0 22px rgba(40,28,16,.12);
          transform: translateX(-104%); visibility: hidden;
          transition: transform 220ms cubic-bezier(.22,1,.36,1), visibility 0s linear 220ms;
        }
        #__aw_codex_modal__[data-aw-mobile-drawer="open"] .aw-book-spread > .aw-codex-filters,
        #__aw_codex_modal__[data-aw-mobile-drawer="open"] .aw-book-spread > [data-aw-codex-body="1"] > .aw-codex-list {
          transform: translateX(0); visibility: visible; transition: transform 220ms cubic-bezier(.22,1,.36,1), visibility 0s;
        }
        .aw-book-spread > .aw-codex-filters .aw-codex-search { width: 100%; margin-left: 0; }
        .aw-book-drawer-scrim {
          display: block; position: absolute; z-index: 20; inset: 0; background: rgba(22,16,10,.30);
          backdrop-filter: blur(1px); opacity: 0; pointer-events: none; transition: opacity 220ms ease;
        }
        #__aw_codex_modal__[data-aw-mobile-drawer="open"] .aw-book-drawer-scrim { opacity: 1; pointer-events: auto; }
        .aw-book-ribbon-grip { left: 50%; bottom: -12px; }
        .aw-codex-resize-grip { right: 2px; bottom: 1px; }
        .aw-phenology-columns { gap: 3px; }
        .aw-ndim-matrix-grid { grid-template-columns: minmax(0, 1fr); }
      }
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
