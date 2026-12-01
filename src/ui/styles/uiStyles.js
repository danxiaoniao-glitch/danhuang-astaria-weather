// Stylesheet registry for Map Overlay, Weather Forecast, Codex & Unitized Workbench UI.

const STYLE_VER = '1.6.2-creature-polish-v2' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');

function ensureUiStyles(doc, host) {
  void host;
  if (!doc) return;
  const prev = doc.getElementById('__astaria_weather_css__');
  if (prev && prev.getAttribute && prev.getAttribute('data-aw-style-ver') === STYLE_VER) return;
  const st = prev || doc.createElement('style');
  st.id = '__astaria_weather_css__';
  if (typeof st.setAttribute === 'function') st.setAttribute('data-aw-style-ver', STYLE_VER);
  st.textContent = `
      @keyframes awPulseDisaster {
        0%, 100% { transform: translate(-50%, -50%) scale(var(--aw-badge-scale, 1)); box-shadow: 0 0 0 0 rgba(220,38,38,0.45); }
        50% { transform: translate(-50%, -50%) scale(calc(var(--aw-badge-scale, 1) * 1.04)); box-shadow: 0 0 0 7px rgba(220,38,38,0); }
      }
      @keyframes awHereRing {
        0% { transform: rotate(45deg) scale(0.85); opacity: 0.72; }
        75% { transform: rotate(45deg) scale(2.05); opacity: 0; }
        100% { transform: rotate(45deg) scale(2.05); opacity: 0; }
      }
      @keyframes awHereDot {
        0%, 100% { transform: rotate(45deg) scale(0.92); opacity: 0.88; }
        50% { transform: rotate(45deg) scale(1.16); opacity: 1; }
      }
      #__aw_toolbar__ {
        position: absolute; top: 10px; right: 10px; z-index: 8920;
        max-width: calc(100% - 20px);
        display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex-wrap: wrap;
        font-family: "Noto Serif SC", "Microsoft YaHei", serif;
        pointer-events: auto; user-select: none;
        transform-origin: top right;
      }
      #__aw_toolbar__.aw-tb--col {
        flex-direction: column; align-items: flex-end; flex-wrap: nowrap;
        max-width: max-content;
      }
      #__aw_toolbar__.aw-tb--col.aw-tb--left {
        align-items: flex-start;
      }
      .aw-corner-pop {
        --aw-window-right: 10px;
        --aw-window-max-height: min(var(--aw-window-height), var(--aw-window-room-y, calc(100% - 62px)));
        position: absolute; top: 44px; right: var(--aw-window-right); box-sizing: border-box;
        width: min(var(--aw-window-width), var(--aw-window-room-x, calc(100% - 20px)));
        max-height: var(--aw-window-max-height);
        display: none; flex-direction: column; overflow: hidden;
      }
      .aw-corner-scroll {
        flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch; padding: 8px 10px 10px;
      }
      #__aw_subreg_pop__ {
        z-index: 8932; --aw-window-width: 340px;
        --aw-window-height: 420px;
        height: var(--aw-window-max-height);
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11.5px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 10px 28px rgba(0,0,0,0.34);
        backdrop-filter: blur(6px);
        pointer-events: auto; overflow: hidden;
      }
      #__aw_subreg_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-subreg-head {
        flex-shrink: 0;
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 9px 11px 7px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
        background: var(--aw-sub-head-bg, transparent);
      }
      .aw-subreg-tabs {
        flex-shrink: 0; min-height: 36px; align-items: center;
        display: flex; gap: 5px; overflow-x: auto; padding: 6px 10px; scrollbar-width: thin;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
      }
      .aw-subreg-tabs .aw-chip { flex-shrink: 0; line-height: 1.35; white-space: nowrap; }
      .aw-subreg-list {
        flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch; padding: 7px 10px 10px;
        display: flex; flex-direction: column; gap: 6px;
      }
      .aw-pop-foot, .aw-detail-foot {
        flex-shrink: 0;
        display: flex; align-items: center; justify-content: flex-start; gap: 8px;
        padding: 3px 7px 5px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.96)) 94%, transparent);
      }
      .aw-detail-foot {
        margin: 8px -12px -14px; padding: 4px 8px 6px;
      }
      .aw-pop-foot .aw-resize-grip, .aw-detail-foot .aw-resize-grip {
        position: static; float: none; margin: 0; width: 22px; height: 22px; flex-shrink: 0; z-index: 4;
      }
      .aw-pop-foot-hint {
        font-size: 9.5px; color: var(--theme-text-muted, #7d6b56); opacity: 0.78; user-select: none;
      }
      .aw-subreg-row {
        display: flex; flex-direction: column; gap: 4px; padding: 7px 9px; border-radius: 8px; min-width: 0;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(180,150,100,0.08)) 65%, transparent);
      }
      .aw-subreg-row--special {
        border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #b45309) 85%, #d97706);
      }
      .aw-subreg-row--here {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-subreg-bars {
        display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center;
        font-size: 9.5px; color: var(--theme-text-muted, #7d6b56);
      }
      .aw-subreg-bar-item { display: inline-flex; align-items: center; gap: 4px; }
      .aw-subreg-bar-track {
        width: 32px; height: 4px; border-radius: 999px; overflow: hidden;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 24%, transparent);
      }
      .aw-subreg-bar-fill { display: block; height: 100%; border-radius: 999px; }
      .aw-btn {
        position: relative;
        display: inline-flex; align-items: center; gap: 5px;
        padding: 5px 11px; border-radius: 999px; cursor: pointer;
        font-size: 11.5px; font-weight: 600; letter-spacing: 0.3px;
        border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.45));
        background: var(--theme-card-bg, rgba(246, 238, 220, 0.92));
        color: var(--theme-text-primary, #2e2216);
        box-shadow: 0 2px 10px rgba(0,0,0,0.22);
        backdrop-filter: blur(4px);
        transition: all 0.16s ease;
      }
      .aw-red-dot {
        position: absolute; top: -3px; right: -3px;
        width: 8px; height: 8px; border-radius: 50%;
        background: #e11d48;
        border: 1.5px solid var(--theme-card-bg, #fffaf0);
        box-shadow: 0 0 0 1px rgba(225, 29, 72, 0.32);
        pointer-events: none;
      }
      .aw-ver-card {
        display: flex; flex-direction: column; gap: 4px;
        padding: 7px 8px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
      }
      .aw-ver-row {
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
        font-size: 10.5px; line-height: 1.45;
      }
      .aw-ver-badge {
        display: inline-flex; align-items: center; gap: 3px;
        padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 700; white-space: nowrap;
      }
      .aw-ver-badge--ok {
        background: rgba(22, 163, 74, 0.14); color: #15803d;
        border: 1px solid rgba(22, 163, 74, 0.35);
      }
      .aw-ver-badge--warn {
        background: rgba(217, 119, 6, 0.14); color: #b45309;
        border: 1px solid rgba(217, 119, 6, 0.4);
      }
      .aw-ver-badge--err {
        background: rgba(220, 38, 38, 0.14); color: #b91c1c;
        border: 1px solid rgba(220, 38, 38, 0.42);
      }
      .aw-ver-hint {
        font-size: 10px; line-height: 1.48; padding: 4px 6px; border-radius: 6px;
        background: rgba(217, 119, 6, 0.10); color: #92400e;
        border-left: 2.5px solid #d97706;
      }
      .aw-btn:hover { filter: brightness(1.05); transform: translateY(-1px); }
      .aw-btn--active {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-btn--mini { padding: 4px 8px; font-size: 10.5px; font-weight: 500; }
      .aw-corner-pill {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 4px 10px; border-radius: 999px; font-size: 11px;
        border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.35));
        background: var(--theme-card-bg, rgba(246, 238, 220, 0.88));
        color: var(--theme-text-secondary, #5a4632);
        box-shadow: 0 2px 8px rgba(0,0,0,0.16);
        cursor: pointer;
      }
      #__aw_badges__ {
        position: absolute; inset: 0; pointer-events: none; z-index: 8820; overflow: hidden;
      }
      .aw-region-badge {
        position: absolute; transform: translate(-50%, -50%) scale(var(--aw-badge-scale, 1));
        pointer-events: auto; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
        padding: 3px 9px; border-radius: 999px;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.52));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.94)) 92%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: 11px/1.3 "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, serif;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 2px 9px rgba(24,16,8,0.30);
        backdrop-filter: blur(4px);
        white-space: nowrap;
        transition: transform 0.14s ease, border-color 0.14s ease;
      }
      .aw-badges--serif .aw-badge-name { letter-spacing: 0.6px; font-size: 11px; }
      .aw-badges--scroll .aw-region-badge {
        border-radius: 7px;
        border-color: rgba(152, 115, 62, 0.72);
        background: linear-gradient(180deg, rgba(249, 240, 218, 0.96), rgba(235, 218, 184, 0.94));
        color: #352514;
        box-shadow: inset 0 0 0 1px rgba(176, 138, 80, 0.25), 0 3px 10px rgba(24, 15, 6, 0.34);
      }
      .aw-badges--scroll .aw-badge-name { letter-spacing: 0.75px; font-size: 11px; }
      .aw-badges--scroll .aw-badge-spec { color: #a14912; }
      .aw-badges--glass .aw-region-badge {
        background: rgba(20, 24, 36, 0.84);
        border-color: rgba(214, 178, 114, 0.45);
        color: #f3ece0;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 3px 12px rgba(0,0,0,0.42);
      }
      .aw-badges--glass .aw-badge-spec { color: #fbbf24; }
      .aw-badges--clean .aw-region-badge {
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 2px 8px rgba(0,0,0,0.26);
      }
      .aw-badges--clean .aw-badge-name { letter-spacing: 0.2px; font-size: 10.5px; }
      .aw-region-badge:hover {
        transform: translate(-50%, -54%) scale(calc(var(--aw-badge-scale, 1) * 1.05));
        z-index: 8850;
      }
      .aw-region-badge--selected {
        border-color: var(--theme-primary-bg, #9a3f2e);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #9a3f2e) 35%, transparent), 0 4px 12px rgba(0,0,0,0.32);
        z-index: 8851;
      }
      .aw-region-badge--here {
        border-color: rgba(217, 119, 6, 0.82);
        box-shadow: 0 0 0 1.5px rgba(217, 119, 6, 0.24), 0 3px 10px rgba(0,0,0,0.3);
      }
      .aw-region-badge.aw-region-badge--disaster {
        border-color: #dc2626;
        background: rgba(65, 16, 16, 0.92);
        color: #fee2e2;
        animation: awPulseDisaster 2.2s ease-in-out infinite;
      }
      .aw-here-beacon {
        position: relative; display: inline-flex; align-items: center; justify-content: center;
        width: 10px; height: 10px; margin-left: 4px; vertical-align: middle; flex-shrink: 0;
      }
      .aw-here-pulse {
        position: absolute; inset: 2px; border-radius: 1.5px;
        border: 1.3px solid #d97706;
        animation: awHereRing 2.4s ease-out infinite;
      }
      .aw-here-dot {
        width: 5.5px; height: 5.5px; border-radius: 1px;
        background: #d97706;
        box-shadow: 0 0 4px rgba(217, 119, 6, 0.65);
        animation: awHereDot 2.4s ease-in-out infinite;
      }
      html:not([data-theme-mode="light"]) .aw-here-dot, .aw-badges--glass .aw-here-dot { background: #fbbf24; }
      html:not([data-theme-mode="light"]) .aw-here-pulse, .aw-badges--glass .aw-here-pulse { border-color: #fbbf24; }
      .aw-badge-text { display: flex; flex-direction: column; line-height: 1.24; }
      .aw-badge-name { font-weight: 700; font-size: 11px; opacity: 0.94; display: inline-flex; align-items: center; }
      .aw-badge-weather { font-size: 10px; opacity: 0.86; }
      .aw-badge-spec { font-size: 9.5px; color: #b45309; font-weight: 700; }
      .aw-region-badge--disaster .aw-badge-spec { color: #fca5a5; }
      html:not([data-theme-mode="light"]) .aw-badge-spec { color: #fbbf24; }
      #__aw_astro_bar__ {
        position: absolute; left: 10px; bottom: 10px; z-index: 8910;
        max-width: min(560px, calc(100% - 290px));
        display: flex; flex-direction: column; align-items: flex-start; gap: 5px;
        background: transparent; border: none; box-shadow: none; padding: 0;
        font: 11px/1.55 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        pointer-events: none;
      }
      .aw-global-stack {
        display: flex; flex-direction: column; align-items: flex-start; gap: 4px;
        max-width: 100%; pointer-events: none;
      }
      .aw-global-banner {
        display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap;
        max-width: 100%; padding: 3px 9px; border-radius: 999px;
        font-size: 10.5px; font-weight: 700; line-height: 1.35;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.5));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.94)) 92%, transparent);
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 3px 12px rgba(0,0,0,0.24);
        backdrop-filter: blur(5px);
        pointer-events: auto; cursor: pointer;
      }
      .aw-global-banner--warn {
        background: rgba(127, 29, 29, 0.88);
        border-color: rgba(248, 113, 113, 0.6);
        color: #fee2e2;
      }
      .aw-global-banner--mana {
        background: color-mix(in srgb, #065f46 22%, var(--theme-card-bg, rgba(247, 239, 222, 0.95)));
        border-color: rgba(16, 185, 129, 0.55);
        color: var(--theme-text-primary, #064e3b);
      }
      .aw-global-banner--sovereign {
        flex-wrap: nowrap; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        background: color-mix(in srgb, #92400e 16%, var(--theme-card-bg, rgba(247, 239, 222, 0.96)));
        border-color: rgba(180, 130, 56, 0.62);
        color: var(--theme-text-primary, #5c3a16);
      }
      .aw-astro-card {
        width: 100%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.45));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.95)) 94%, transparent);
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 4px 18px rgba(0,0,0,0.28);
        backdrop-filter: blur(5px);
        pointer-events: auto;
      }
      .aw-astro-head {
        display: flex; align-items: center; gap: 8px; padding: 6px 10px; cursor: pointer;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, rgba(130,100,62,0.3)) 70%, transparent);
      }
      .aw-astro-head--collapsed { border-bottom: none; }
      .aw-astro-title { font-weight: 700; font-size: 11.5px; letter-spacing: 0.4px; }
      .aw-astro-body { padding: 7px 10px; display: flex; flex-direction: column; gap: 5px; }
      .aw-moons-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
      .aw-moon-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; }
      .aw-moon-orb {
        display: inline-block; width: 10px; height: 10px; border-radius: 50%;
        background: var(--moon-tint, #e2e8f0); border: 1px solid rgba(0,0,0,0.25);
      }
      .aw-astro-meta { font-size: 10.5px; color: var(--theme-text-secondary, #5c4935); display: flex; flex-wrap: wrap; gap: 4px 10px; }
      .aw-astro-upcoming { display: flex; flex-wrap: wrap; gap: 4px; }
      .aw-tag-pill {
        padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 600;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 12%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 35%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-tag-pill--warn { background: rgba(220,38,38,0.14); border-color: rgba(220,38,38,0.45); color: #dc2626; }
      #__aw_settings_pop__ {
        z-index: 8925; --aw-window-width: 256px;
        --aw-window-height: 62%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 8px 26px rgba(0,0,0,0.34);
        backdrop-filter: blur(6px);
        pointer-events: auto;
      }
      #__aw_settings_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-set-row { display: flex; flex-direction: column; gap: 3px; padding: 5px 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent); }
      .aw-set-row:first-of-type { border-top: none; padding-top: 2px; }
      .aw-set-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 700; font-size: 11px; }
      .aw-set-val { font-weight: 600; font-size: 10.5px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-slider { width: 100%; accent-color: var(--theme-primary-bg, #8b3a2b); cursor: pointer; height: 18px; touch-action: pan-x; }
      .aw-markers-locked .openseadragon-overlay-wrapper,
      .aw-markers-locked .openseadragon-overlay-wrapper * {
        pointer-events: none !important;
      }
      .aw-markers-hidden .openseadragon-overlay-wrapper,
      .aw-markers-hidden .openseadragon-overlay-wrapper * {
        visibility: hidden !important;
        pointer-events: none !important;
      }
      .aw-chip-row { display: flex; flex-wrap: wrap; gap: 4px; }
      .aw-chip {
        padding: 2px 7px; border-radius: 999px; font-size: 10px; cursor: pointer;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.45));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-chip--on {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      #__aw_detail_card__ {
        position: absolute; top: 48px; right: 10px; z-index: 8930;
        width: min(var(--aw-card-w, 350px), calc(100% - 20px));
        max-height: min(var(--aw-card-mh, 76%), calc(100% - 62px));
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11.5px * var(--aw-font-scale, 1))/1.6 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 8px 26px rgba(0,0,0,0.36);
        backdrop-filter: blur(6px);
        pointer-events: auto;
        padding: 10px 12px 14px 12px;
      }
      #__aw_detail_card__::-webkit-scrollbar, .aw-corner-scroll::-webkit-scrollbar, .aw-subreg-list::-webkit-scrollbar { width: 5px; }
      #__aw_detail_card__::-webkit-scrollbar-thumb, .aw-corner-scroll::-webkit-scrollbar-thumb, .aw-subreg-list::-webkit-scrollbar-thumb {
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 55%, transparent);
        border-radius: 999px;
      }
      .aw-resize-grip {
        position: sticky; bottom: -10px; float: left; margin: 4px 8px -8px -6px;
        width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
        border-radius: 7px; cursor: nesw-resize; touch-action: none; user-select: none;
        font-size: 13px; font-weight: 700; opacity: 0.82;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248,241,226,0.96)) 92%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 65%, transparent);
        color: var(--theme-text-secondary, #5c4935);
        box-shadow: 0 2px 6px rgba(0,0,0,0.16);
      }
      .aw-resize-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #8b3a2b); }
      #__aw_detail_card__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
      .aw-card-title { font-size: calc(13px * var(--aw-font-scale, 1)); font-weight: 800; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .aw-close-btn {
        background: transparent; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 60%, transparent);
        color: var(--theme-text-secondary, #5c4935); border-radius: 6px; cursor: pointer; padding: 1px 7px; font-size: 11px; flex-shrink: 0;
      }
      .aw-card-sec { margin-top: 8px; padding-top: 7px; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); }
      .aw-sec-label { font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-text-secondary, #6b543c); margin-bottom: 4px; }
      .aw-periods-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
      .aw-period-cell {
        display: flex; flex-direction: column; align-items: center; gap: 2px;
        padding: 4px 3px; border-radius: 6px; text-align: center; font-size: calc(10px * var(--aw-font-scale, 1));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 70%, transparent);
        border: 1px solid transparent;
      }
      .aw-period-cell--now {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent);
        font-weight: 700;
      }
      .aw-forecast-row {
        display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 6px; padding: 3px 0; font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-special-box {
        padding: 7px 9px; border-radius: 7px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.6;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
        border-left: 3px solid var(--theme-primary-bg, #8b3a2b);
      }
      .aw-special-box--disaster { background: rgba(220, 38, 38, 0.12); border-left-color: #dc2626; }
      .aw-note-muted { font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7d6b56); }
      .aw-axes-box { display: flex; flex-direction: column; gap: 5px; margin-top: 4px; }
      .aw-axis-row { display: grid; grid-template-columns: 54px minmax(0, 1fr) 74px; align-items: center; gap: 6px; font-size: calc(10.5px * var(--aw-font-scale, 1)); }
      .aw-axis-track {
        height: 7px; border-radius: 999px; overflow: hidden;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 22%, transparent);
      }
      .aw-axis-fill { height: 100%; border-radius: 999px; transition: width 0.25s ease; }
      .aw-axis-fill--temp { background: #c4885a; }
      .aw-axis-fill--moist { background: #688fad; }
      .aw-axis-fill--magic { background: #8c80ab; }
      .aw-subreg-bar-fill--temp { background: #c4885a; }
      .aw-subreg-bar-fill--moist { background: #688fad; }
      .aw-subreg-bar-fill--magic { background: #8c80ab; }
      .aw-sanctuary-out-note {
        padding: 6px 8px; border-radius: 7px; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.5;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(135,125,110,0.10)) 72%, transparent);
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
        color: var(--theme-text-muted, #7d6b56);
      }
      .aw-card-subs-grid { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
      .aw-card-sub-chip {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        width: 100%; text-align: left; cursor: pointer;
        padding: 5px 8px; border-radius: 7px;
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(180,150,100,0.08)) 60%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-card-sub-chip--active {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-mage-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; align-items: center; }
      .aw-mage-grp { display: inline-flex; align-items: center; gap: 2px; font-size: 10px; padding: 2px 5px; border-radius: 6px; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent); }
      .aw-mini-step {
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: transparent; color: var(--theme-text-primary, #2b2015);
        border-radius: 4px; cursor: pointer; font-size: 10px; padding: 0 4px; line-height: 1.4;
      }
      .aw-cands-toggle {
        width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        background: transparent; border: none; padding: 0; margin: 0; cursor: pointer;
        font: inherit; color: var(--theme-text-muted, #7d6b56); text-align: left;
      }
      .aw-cands-toggle:hover { color: var(--theme-text-primary, #2b2015); }
      .aw-cand-wrap {
        display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px;
        max-height: 108px; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        padding-right: 2px;
      }
      .aw-cand-pill {
        display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px;
        font-size: calc(10px * var(--aw-font-scale, 1)); cursor: pointer; transition: filter 0.14s ease;
        border: 1px solid rgba(77, 124, 91, 0.36); background: rgba(77, 124, 91, 0.10); color: #2f6f4e;
      }
      .aw-cand-pill:hover { filter: brightness(1.06); }
      .aw-cand-pill--high {
        border-color: rgba(180, 83, 9, 0.45); background: rgba(217, 119, 6, 0.13); color: #9a4a0c; font-weight: 600;
      }
      .aw-cand-pill--disaster { border-color: rgba(220,38,38,0.45); background: rgba(220,38,38,0.12); color: #dc2626; font-weight: 700; }
      .aw-cand-pill--chased {
        border-color: #9333ea !important; box-shadow: 0 0 0 1px rgba(147, 51, 234, 0.25); font-weight: 700;
      }
      .aw-chase-bar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 5px;
        padding: 4px 6px; border-radius: 6px; font-size: calc(10px * var(--aw-font-scale, 1));
        background: rgba(147, 51, 234, 0.08); border: 1px dashed rgba(147, 51, 234, 0.36);
      }
      html:not([data-theme-mode="light"]) .aw-cand-pill { color: #86efac; border-color: rgba(110, 231, 183, 0.32); background: rgba(16, 185, 129, 0.12); }
      html:not([data-theme-mode="light"]) .aw-cand-pill--high { color: #fcd34d; border-color: rgba(251, 191, 36, 0.42); background: rgba(245, 158, 11, 0.16); }
      html:not([data-theme-mode="light"]) .aw-cand-pill--chased { border-color: #c084fc !important; box-shadow: 0 0 0 1px rgba(192, 132, 252, 0.32); }
      #__aw_codex_modal__ {
        position: fixed;
        left: calc(50% + var(--aw-codex-dx, 0px));
        top: calc(50% + var(--aw-codex-dy, 0px));
        transform: translate(-50%, -50%);
        z-index: 8945;
        width: min(var(--aw-codex-w, 760px), calc(100vw - 16px));
        height: min(var(--aw-codex-h, 540px), calc(100vh - 16px));
        min-width: 360px; min-height: 260px;
        display: flex; flex-direction: column; overflow: hidden;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.6));
        border-radius: 12px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.98)) 98%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: 11.5px/1.55 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 14px 40px rgba(0,0,0,0.44);
        backdrop-filter: blur(8px);
        pointer-events: auto;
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
      #__aw_codex_modal__ .aw-codex-reader--parchment button.aw-creature-fragment {
        font-family: inherit;
      }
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
      .aw-phenology-list, .aw-phenology-reader { min-width:0; min-height:0; }
      .aw-phenology-panel { min-width:0; flex-shrink:0; }
      .aw-phenology-panel h3 { margin:0 0 2px; font-size:11px; font-weight:700; color:var(--theme-primary-bg,#8b3a2b); }
      .aw-phenology-list .aw-codex-item { min-width:0; }
      .aw-phenology-item-label { flex:1; min-width:0; overflow-wrap:anywhere; }
      .aw-phenology-columns { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); align-items:end; gap:6px; padding:8px 4px 4px; }
      .aw-phenology-column { display:grid; justify-items:center; gap:4px; color:var(--theme-text-secondary,#765f48); font-size:10px; }
      .aw-phenology-column strong { color:var(--theme-text-primary,#2b2015); font-size:11px; }
      .aw-phenology-column--focus { color:var(--theme-primary-bg,#8b3a2b); font-weight:700; }
      .aw-phenology-track { position:relative; box-sizing:border-box; width:min(100%,40px); height:125px; border:1px solid color-mix(in srgb,var(--theme-card-border,#8b7355) 60%,transparent); border-radius:5px; background:color-mix(in srgb,var(--theme-surface-muted,#e9dbbd) 55%,transparent); overflow:hidden; }
      .aw-dev-preview .aw-phenology-track { height:84px; }
      .aw-phenology-column--focus .aw-phenology-track { border-color:var(--theme-primary-bg,#8b3a2b); outline:1px solid var(--theme-primary-bg,#8b3a2b); }
      .aw-phenology-track i { position:absolute; inset:auto 0 0; }
      .aw-phenology-track b { position:absolute; left:0; right:0; border-top:2px dashed #8d2f2f; filter:drop-shadow(0 1px #fff8e9); }
      .aw-phenology-detail { margin-top:8px; }
      @media (max-width:520px) {
        .aw-codex-body { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(130px,38%) minmax(0,1fr); }
        .aw-codex-list { border-right:0; border-bottom:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
        .aw-phenology-columns { gap:3px; }
      }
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
      .aw-lore-lbl { font-size: 10.5px; font-weight: 800; letter-spacing: 0.4px; color: var(--theme-primary-bg, #8b3a2b); margin-bottom: 3px; }
      .aw-lore-txt { white-space: pre-wrap; }
      .aw-lore-para { white-space: pre-wrap; line-height: 1.7; font-size: 11.5px; margin-top: 6px; }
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
      .aw-cx-cnt {
        margin-left: 2px; font-size: 9px; opacity: 0.78; font-weight: 600;
      }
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
      .aw-seg-btn:disabled {
        opacity: 0.42; cursor: not-allowed;
      }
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
      .aw-lore-scroll-div {
        text-align: center; font-size: 10px; letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0;
      }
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
      .aw-dev-wrap { flex: 1; min-height: 0; overflow: hidden; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }
      .aw-dev-form { min-height: 0; min-width: 0; overflow-y: auto; overscroll-behavior: contain; padding: 10px 12px; display: flex; flex-direction: column; gap: 7px; border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
      .aw-dev-preview { min-height: 0; min-width: 0; overflow-y: auto; overscroll-behavior: contain; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
      .aw-dev-form > *, .aw-dev-preview > * { flex-shrink: 0; min-width: 0; }
      .aw-dev-row { display: flex; flex-direction: column; gap: 3px; }
      .aw-dev-row label { font-size: 10.5px; font-weight: 700; color: var(--theme-text-secondary, #5c4935); }
      .aw-dev-inp, .aw-dev-sel, .aw-dev-ta {
        width: 100%; box-sizing: border-box; padding: 4px 7px; border-radius: 6px; font: inherit; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 48%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 80%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dev-ta { min-height: 52px; resize: vertical; line-height: 1.5; }
      .aw-dev-raw {
        white-space: pre-wrap; font-family: "Consolas", "Noto Sans SC", monospace; font-size: 10px; line-height: 1.5;
        padding: 7px 9px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
      }
      @media (max-width: 720px) {
        #__aw_toolbar__ { top: 8px; right: 8px; gap: 4px; max-width: calc(100% - 20px); }
        #__aw_toolbar__ .aw-btn { padding: 3px 8px; font-size: 10.5px; }
        #__aw_toolbar__ .aw-btn--mini { padding: 3px 7px; font-size: 10px; }
        .aw-corner-pop { --aw-window-right: 8px; }
        #__aw_astro_bar__ { max-width: calc(100% - 20px); }
        #__aw_detail_card__ { top: 46px; right: 8px; }
        .aw-codex-body { grid-template-columns: 1fr; grid-template-rows: 46% 54%; }
        .aw-codex-list { border-right: none; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
        .aw-dev-wrap { grid-template-columns: 1fr; grid-template-rows: 56% 44%; }
        .aw-dev-form { border-right: none; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
      }
      .aw-btn--master {
        padding: 4px 8px; min-width: 28px; justify-content: center;
        font-size: 10.5px; opacity: 0.92;
      }
      .aw-btn--fold {
        padding: 4px 9px; font-size: 10.5px; font-weight: 600;
      }
      #__aw_modules_pop__ {
        z-index: 8940; --aw-window-width: 304px;
        --aw-window-height: 58%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.58));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.98)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 10px 28px rgba(0,0,0,0.36);
        backdrop-filter: blur(7px);
        pointer-events: auto;
      }
      #__aw_modules_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      #__aw_hud_editor__ { position: absolute; inset: 0; z-index: 8960; touch-action: none; }
      #__aw_hud_edit_bar__ {
        position: absolute; top: 6px; left: 50%; transform: translateX(-50%);
        width: max-content; max-width: calc(100% - 12px); box-sizing: border-box;
        display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 7px;
        padding: 5px 8px; border-radius: 8px; z-index: 1;
      }
      #__aw_hud_edit_bar__, .aw-layout-handle {
        background: var(--theme-card-bg, #f8f1e2); color: var(--theme-text-primary, #2b2015);
        border: 1px solid var(--theme-card-border, #ae9879); font: 10.5px/1.4 "Microsoft YaHei", sans-serif;
        box-shadow: 0 2px 9px rgba(58, 39, 24, .16);
      }
      .aw-layout-outline {
        position: absolute; box-sizing: border-box; border: 1.5px dashed var(--theme-card-border, #9d7855);
        border-radius: 8px; cursor: grab;
      }
      .aw-layout-handle {
        position: absolute; width: 26px; height: 26px; border-radius: 7px; touch-action: none;
        display: inline-flex; align-items: center; justify-content: center; z-index: 2; padding: 0;
      }
      [data-aw-layout-move] { cursor: grab; top: -12px; right: 2px; left: auto; bottom: auto; }
      .aw-layout-outline--left [data-aw-layout-move] { right: auto; left: 2px; }
      .aw-layout-outline--flip-y [data-aw-layout-move] { top: auto; bottom: -14px; }
      [data-aw-layout-scale] { cursor: nwse-resize; right: -10px; bottom: -10px; left: auto; top: auto; }
      [data-aw-layout-scale][data-direction="sw"] { right: auto; left: -10px; bottom: -10px; top: auto; cursor: nesw-resize; }
      [data-aw-layout-scale][data-direction="ne"] { bottom: auto; top: -10px; right: -10px; left: auto; cursor: nesw-resize; }
      .aw-layout-outline--edge-x [data-aw-layout-scale][data-direction="sw"] { left: 2px; }
      .aw-layout-outline--edge-x [data-aw-layout-scale][data-direction="se"],
      .aw-layout-outline--edge-x [data-aw-layout-scale][data-direction="ne"] { right: 2px; }
      .aw-layout-outline--edge-y [data-aw-layout-scale][data-direction="sw"],
      .aw-layout-outline--edge-y [data-aw-layout-scale][data-direction="se"] { bottom: 2px; }
      .aw-layout-outline--edge-y [data-aw-layout-scale][data-direction="ne"] { top: 2px; }
      .aw-pop--left .aw-pop-foot { justify-content: flex-end; flex-direction: row-reverse; }
      .aw-mod-token-details {
        margin: 0 0 4px;
      }
      .aw-mod-token-stats {
        margin: 3px 0 0; padding: 5px 7px; border-radius: 6px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 70%, transparent);
        color: var(--theme-text-secondary, #5a4632); font-size: 10px; line-height: 1.48;
      }
      .aw-token-details > summary {
        cursor: pointer; user-select: none; list-style: none;
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      }
      .aw-token-details > summary::-webkit-details-marker { display: none; }
      .aw-token-summary-hint {
        color: var(--theme-primary-bg, #8b3a2b); font-weight: 600; font-size: 9.8px;
      }
      .aw-token-breakdown {
        margin-top: 5px; padding-top: 5px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        display: flex; flex-direction: column; gap: 3px;
      }
      .aw-token-row {
        display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      }
      .aw-token-row--sub {
        font-size: 9.5px; color: var(--theme-text-muted, #7d6b56); padding-left: 8px;
      }
      .aw-token-row--total {
        margin-top: 2px; padding-top: 3px;
        border-top: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-codex-token-bar {
        padding: 4px 12px 0;
      }
      .aw-codex-token-bar .aw-mod-token-stats {
        margin: 0;
      }
      .aw-mod-details {
        font-size: 10px; line-height: 1.5;
        color: var(--theme-text-secondary, #5a4632);
      }
      .aw-mod-details > summary {
        cursor: pointer; user-select: none; opacity: 0.85;
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-mod-details > div {
        margin-top: 3px; padding: 4px 6px; border-radius: 6px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 75%, transparent);
      }
      #__aw_changelog_modal__ {
        position: fixed; inset: 0; z-index: 99993; display: none; align-items: center; justify-content: center;
        padding: 16px; background: rgba(14, 11, 8, 0.34); backdrop-filter: blur(2px);
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      .aw-changelog-card {
        width: min(560px, 92vw); max-height: min(76vh, 580px); display: flex; flex-direction: column;
        border-radius: 12px; border: 1.5px solid var(--theme-card-border, rgba(130, 100, 62, 0.65));
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.98));
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 18px 46px rgba(0, 0, 0, 0.38); overflow: hidden;
      }
      .aw-changelog-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 10px 14px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      }
      .aw-changelog-body {
        flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 12px 15px; font-size: 11.5px; line-height: 1.68;
      }
      .aw-notice-pin {
        margin-bottom: 12px; padding: 9px 12px; border-radius: 8px;
        border: 1.5px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 45%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-md-view h1 { font-size: 16.5px; font-weight: 900; letter-spacing: 0.6px; margin: 4px 0 6px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-md-view h2 { font-size: 13.5px; margin: 10px 0 5px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-md-view h3 { font-size: 12px; margin: 8px 0 4px; color: var(--theme-text-primary, #2b2015); }
      .aw-md-view p { margin: 4px 0; }
      .aw-md-view ul { margin: 4px 0 8px; padding-left: 18px; }
      .aw-md-view li { margin-bottom: 4px; }
      .aw-md-view blockquote {
        margin: 4px 0; padding: 4px 9px; border-left: 3px solid var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 70%, transparent);
        border-radius: 4px; font-size: 11px;
      }
      .aw-md-view code {
        padding: 1px 4px; border-radius: 4px; font-family: Consolas, monospace; font-size: 10.5px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.14)) 85%, transparent);
      }
      .aw-md-view hr { border: none; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); margin: 10px 0; }
      .aw-changelog-foot {
        display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 8px 14px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 80%, transparent);
      }
      .aw-fb-box {
        display: flex; flex-direction: column; gap: 5px; margin-top: 4px; padding: 7px 8px; border-radius: 8px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 70%, transparent);
      }
      .aw-fb-ta {
        width: 100%; min-height: 54px; resize: vertical; box-sizing: border-box; padding: 4px 6px; border-radius: 6px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 84%, transparent);
        color: var(--theme-text-primary, #2b2015); font: inherit; font-size: 10.5px;
      }
      .aw-mod-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 6px 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-mod-row:first-of-type { border-top: none; }
      .aw-mod-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .aw-mod-name { font-weight: 700; font-size: 11.5px; }
      .aw-mod-desc { font-size: 10px; color: var(--theme-text-muted, #7d6b56); }
      .aw-mod-toggle {
        padding: 3px 9px; border-radius: 999px; font-size: 10.5px; font-weight: 700; cursor: pointer; flex-shrink: 0;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.48));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-mod-toggle--on {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-set-row--subtle { opacity: 0.84; }
      .aw-codex-img-wrap {
        margin-top: 8px; border-radius: 9px; overflow: hidden; position: relative;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(0,0,0,0.08)) 65%, transparent);
        cursor: pointer;
      }
      .aw-codex-img {
        display: block; width: 100%; max-height: 170px; object-fit: cover;
        transition: transform 0.24s ease;
      }
      .aw-codex-img-wrap:not(.aw-codex-img-wrap--creature):hover .aw-codex-img { transform: scale(1.02); }
      .aw-codex-img-wrap--creature { background: #f3ead9; }
      .aw-codex-img-wrap--creature .aw-codex-img--contain { object-fit: contain; max-height: 240px; transform: none; }
      .aw-codex-img-wrap--silhouette { cursor: default; }
      .aw-codex-img--silhouette { filter: brightness(0) drop-shadow(0 1px 2px rgba(255,255,255,0.22)); }
      .aw-covenant-wrap {
        flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px;
        display: flex; flex-direction: column; align-items: center;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(190,155,100,0.10)) 55%, transparent);
      }
      .aw-covenant-scroll {
        width: min(560px, 100%); padding: 16px 18px; border-radius: 10px;
        border: 2px double color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 55%, var(--theme-card-border, #8b7355));
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.96));
        box-shadow: 0 6px 24px rgba(0,0,0,0.16);
        font-family: "Noto Serif SC", "Songti SC", Georgia, serif;
      }
      .aw-covenant-title {
        text-align: center; font-size: 15px; font-weight: 800; letter-spacing: 1px;
        color: var(--theme-primary-bg, #8b3a2b); margin-bottom: 6px;
      }
      .aw-covenant-sub {
        text-align: center; font-size: 11px; color: var(--theme-text-muted, #7d6b56);
        margin-bottom: 5px;
      }
      .aw-covenant-heart {
        text-align: center; font-size: clamp(9.5px, 2.3vw, 11.5px); font-weight: 700;
        color: var(--theme-primary-bg, #8b3a2b);
        margin-bottom: 12px; padding-bottom: 8px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .aw-cov-clause {
        display: flex; align-items: flex-start; gap: 8px; padding: 7px 9px; margin-bottom: 7px;
        border-radius: 7px; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 60%, transparent);
      }
      .aw-cov-clause:hover { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-cov-clause input { margin-top: 3px; flex-shrink: 0; accent-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-cov-actions {
        display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 12px; flex-wrap: wrap;
      }
      .aw-cov-tip {
        margin-top: 11px; padding: 6px 9px; border-radius: 6px;
        font-size: 10.5px; line-height: 1.5; text-align: right;
        color: var(--theme-text-muted, #7d6b56);
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 45%, transparent);
        opacity: 0.92;
      }
      .aw-btn--disabled { opacity: 0.42; cursor: not-allowed; filter: grayscale(0.5); }
      .aw-curtain-stage {
        position: absolute; inset: 0; z-index: 8960; overflow: hidden;
        display: flex; align-items: center; justify-content: center;
        background: radial-gradient(circle at center, rgba(28, 22, 16, 0.94), rgba(12, 10, 10, 0.98));
        transition: opacity 0.55s ease;
      }
      .aw-curtain-panel {
        position: absolute; top: 0; bottom: 0; width: 52%;
        background: linear-gradient(90deg, #2b1414, #4a1c1c 60%, #2a1010);
        border-right: 2px solid rgba(214, 178, 114, 0.55);
        box-shadow: inset 0 0 36px rgba(0, 0, 0, 0.65);
        transition: transform 1.25s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .aw-curtain-left { left: 0; }
      .aw-curtain-right { right: 0; border-right: none; border-left: 2px solid rgba(214, 178, 114, 0.55); }
      .aw-curtain-stage--open .aw-curtain-left { transform: translateX(-96%); }
      .aw-curtain-stage--open .aw-curtain-right { transform: translateX(96%); }
      .aw-curtain-msg {
        position: relative; z-index: 2; max-width: 82%; text-align: center; padding: 18px 22px;
        font-family: "Noto Serif SC", "Songti SC", Georgia, serif;
        color: #f8ecd4; line-height: 1.95; font-size: 14px; letter-spacing: 0.8px;
        text-shadow: 0 2px 14px rgba(217, 155, 48, 0.35);
        opacity: 0; transform: translateY(8px);
        transition: opacity 0.85s ease, transform 0.85s ease;
      }
      .aw-curtain-stage--open .aw-curtain-msg { opacity: 1; transform: translateY(0); }
      .aw-curtain-skip {
        margin-top: 14px; font-size: 10.5px; color: rgba(248, 236, 212, 0.62); cursor: pointer;
      }
      /* Unitized workbench enhancements */
      .aw-ndim-gauges {
        display: grid;
        grid-template-columns: repeat(var(--aw-gauge-count, 5), minmax(0, 1fr));
        gap: 10px;
      }
      .aw-dir-group-hdr {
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
      .aw-dir-group-arrow {
        display: inline-block; font-size: 9px; line-height: 1;
        transition: transform 0.16s ease;
      }
      .aw-dir-group-hdr[aria-expanded="false"] .aw-dir-group-arrow,
      .aw-dir-group-hdr--collapsed .aw-dir-group-arrow {
        transform: rotate(-90deg);
      }
      .aw-dir-group-cnt {
        padding: 0 5px; border-radius: 999px; font-size: 9.5px; font-weight: 600;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 12%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-ndim-matrix-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }
      @media (max-width: 520px) {
        .aw-ndim-matrix-grid { grid-template-columns: minmax(0, 1fr); }
      }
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
      .aw-codex-error-boundary .aw-error-actions {
        display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      }
      /* Universal Authoring Studio v2 */
      .aw-dev-shell {
        flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
      }
      .aw-dev-topbar {
        flex-shrink: 0; display: flex; flex-direction: column; gap: 6px;
        padding: 7px 12px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
      }
      .aw-dev-domain-tabs {
        display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
      }
      .aw-dev-json-bar {
        display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      }
      .aw-dev-load-sel {
        width: auto; min-width: 170px; max-width: 260px; flex: 0 1 auto;
      }
      .aw-dev-import-panel {
        display: flex; flex-direction: column; gap: 5px;
        padding: 7px 8px; border-radius: 7px;
        border: 1px dashed color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 45%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fffaf0) 88%, transparent);
      }
      .aw-dev-rule-box {
        padding: 6px 8px; border-radius: 7px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
      }
      .aw-dev-rule-box > summary {
        cursor: pointer; font-size: 11px; font-weight: 700; color: var(--theme-primary-bg, #8b3a2b);
        user-select: none;
      }
      .aw-dev-rule-body {
        margin-top: 6px; display: flex; flex-direction: column; gap: 6px;
      }
      .aw-dev-range-grid {
        display: flex; flex-direction: column; gap: 4px;
      }
      .aw-dev-range-row {
        display: grid; grid-template-columns: 118px 1fr 1fr; align-items: center; gap: 6px;
        font-size: 10.5px; color: var(--theme-text-secondary, #5c4935);
      }
      .aw-dev-heatmap {
        padding: 7px 9px; border-radius: 7px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.07)) 65%, transparent);
      }
      .aw-hm-head, .aw-hm-row {
        display: grid; grid-template-columns: minmax(76px, 1.2fr) repeat(4, minmax(36px, 1fr));
        gap: 3px; align-items: center; font-size: 10px;
      }
      .aw-hm-head {
        font-weight: 700; text-align: center; padding-bottom: 3px;
        color: var(--theme-text-muted, #7d6b56);
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-hm-head span:first-child { text-align: left; }
      .aw-hm-grid { display: flex; flex-direction: column; gap: 2px; margin-top: 3px; }
      .aw-hm-reg {
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-hm-cell {
        text-align: center; padding: 1px 3px; border-radius: 4px;
        background: rgba(139, 58, 43, var(--aw-hm-a, 0.04));
        color: var(--theme-text-muted, #7d6b56);
      }
      .aw-hm-cell--mid { color: var(--theme-text-primary, #2b2015); font-weight: 600; }
      .aw-hm-cell--hi { color: #fffaf0; font-weight: 700; }
      .aw-dev-kv-row {
        display: grid; grid-template-columns: 0.75fr 1.4fr auto; gap: 4px; align-items: center;
      }
      .aw-dev-mfield-row {
        display: grid; grid-template-columns: 0.9fr 0.75fr 1.1fr auto auto; gap: 4px; align-items: center;
      }
      .aw-dev-preview-kv {
        display: flex; flex-direction: column; gap: 4px; font-size: 11px; line-height: 1.5; margin-top: 5px;
      }
      .aw-dev-mini-ul { margin: 2px 0 0; padding-left: 16px; }
      .aw-dev-mini-ul li { margin-bottom: 2px; }
      .aw-dev-masked {
        display: inline-block; padding: 0 5px; border-radius: 4px; font-family: Consolas, monospace; font-size: 10.5px;
        background: rgba(24, 24, 27, 0.14); color: var(--theme-text-muted, #7d6b56);
      }
      .aw-dev-sim-box {
        display: flex; flex-direction: column; gap: 4px; padding: 7px 9px; border-radius: 7px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
      }
      .aw-dev-sim-row {
        display: grid; grid-template-columns: 64px 1fr 30px; align-items: center; gap: 6px; font-size: 10.5px;
      }
      .aw-dev-sim-val { text-align: right; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-dev-active-badge {
        display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
        font-size: 10.5px; font-weight: 700;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.14)) 75%, transparent);
        color: var(--theme-text-muted, #7d6b56);
      }
      .aw-dev-active-badge.is-active {
        background: rgba(22, 163, 74, 0.15); border-color: rgba(22, 163, 74, 0.45); color: #15803d;
      }
      .aw-dev-guard-card {
        padding: 8px 10px; border-radius: 8px; font-size: 10.5px; line-height: 1.55;
        border: 1px solid rgba(217, 119, 6, 0.45);
        background: rgba(217, 119, 6, 0.09);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dev-export-box { display: flex; flex-direction: column; gap: 4px; }
      .aw-dev-json-ta {
        min-height: 92px; font-family: Consolas, "Noto Sans SC", monospace; font-size: 10px;
      }
      .aw-schema-form { display: flex; flex-direction: column; gap: 6px; }
      .aw-sf-row { display: flex; flex-direction: column; gap: 3px; }
      .aw-sf-label { font-size: 10.5px; font-weight: 700; color: var(--theme-text-secondary, #5c4935); }
      .aw-sf-req { color: #dc2626; margin-left: 2px; }
      .aw-sf-chips { display: flex; flex-wrap: wrap; gap: 4px; }
      .aw-sf-range-pair { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 6px; }
      .aw-dev-input, .aw-dev-select, .aw-dev-textarea {
        width: 100%; box-sizing: border-box; padding: 4px 7px; border-radius: 6px; font: inherit; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 48%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 80%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dev-textarea { min-height: 46px; resize: vertical; line-height: 1.5; }
    `;
  if (!prev) (doc.head || doc.documentElement).appendChild(st);
}

module.exports = {
  STYLE_VER,
  ensureUiStyles
};
