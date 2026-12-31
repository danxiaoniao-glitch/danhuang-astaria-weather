const { Z_LAYER } = require('../host/docBridge');

// Map Overlay, Toolbar, Badges, Astro Bar, Corner Popovers, Detail Card, HUD Layout Editor & Changelog Modal styles.

function getAwMapHudCss() {
  return `
      #__aw_toolbar__ {
        position: absolute; top: 10px; right: 10px; z-index: 8920;
        max-width: calc(100% - 20px);
        display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex-wrap: wrap;
        font-family: "Noto Serif SC", "Microsoft YaHei", serif;
        pointer-events: auto; user-select: none; overflow: visible;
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
      #__aw_subreg_pop__, #__aw_landmark_pop__, .aw-geo-dev-dock {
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
      #__aw_subreg_pop__.aw-card--resizing, #__aw_landmark_pop__.aw-card--resizing, .aw-geo-dev-dock.aw-card--resizing {
        border-color: var(--theme-primary-bg);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-subreg-head {
        flex-shrink: 0;
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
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
      .aw-detail-foot { margin: 0 -12px; padding: 4px 8px 6px; flex-shrink: 0; }
      .aw-pop-foot .aw-resize-grip, .aw-detail-foot .aw-resize-grip {
        position: static; float: none; margin: 0; width: 22px; height: 22px; flex-shrink: 0; z-index: 4;
      }
      .aw-pop-foot-hint {
        font-size: calc(9.5px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7d6b56); opacity: 0.78; user-select: none;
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
        border-color: var(--theme-primary-bg);
        background: color-mix(in srgb, var(--theme-primary-bg) 9%, transparent);
      }
      .aw-subreg-bars {
        display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center;
        font-size: calc(9.5px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7d6b56);
      }
      .aw-subreg-bar-item { display: inline-flex; align-items: center; gap: 4px; }
      .aw-subreg-bar-track {
        width: 32px; height: 4px; border-radius: 999px; overflow: hidden;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 24%, transparent);
      }
      .aw-subreg-bar-fill { display: block; height: 100%; border-radius: 999px; }
      .aw-ver-card {
        display: flex; flex-direction: column; gap: 4px;
        padding: 7px 8px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
      }
      .aw-ver-row {
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
        font-size: calc(10.5px * var(--aw-font-scale, 1)); line-height: 1.45;
      }
      .aw-ver-badge {
        display: inline-flex; align-items: center; gap: 3px;
        padding: 1px 6px; border-radius: 999px; font-size: calc(9.5px * var(--aw-font-scale, 1)); font-weight: 700; white-space: nowrap;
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
        font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.48; padding: 4px 6px; border-radius: 6px;
        background: rgba(217, 119, 6, 0.10); color: #92400e;
        border-left: 2.5px solid #d97706;
      }
      .aw-ver-hint--action {
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      }
      .aw-corner-pill {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 4px 10px; border-radius: 999px; font-size: calc(11px * var(--aw-font-scale, 1));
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
        position: absolute; left: 0; top: 0;
        /* GPU-composited positioning: JS only rewrites --aw-bx / --aw-by, never left/top. */
        transform: translate3d(var(--aw-bx, 0px), var(--aw-by, 0px), 0) translate(-50%, -50%) scale(calc(var(--aw-badge-scale, 1) * var(--aw-badge-map-scale, 1)));
        will-change: transform;
        pointer-events: auto; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
        padding: 3px 9px; border-radius: 999px;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.52));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.94)) 92%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: 11px/1.3 "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, serif;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 2px 9px rgba(24,16,8,0.30);
        /* Perf: no blur layer here — 13 badges pan/zoom every frame and each blurred
           backdrop forces a full-frame re-composite. The pill background is already ~92% opaque. */
        white-space: nowrap;
        transition: border-color 0.14s ease, box-shadow 0.14s ease;
      }
      .aw-badges--serif .aw-badge-name { letter-spacing: 0.6px; font-size: calc(11px * var(--aw-font-scale, 1)); }
      .aw-badges--scroll .aw-region-badge {
        border-radius: 7px;
        border-color: rgba(152, 115, 62, 0.72);
        background: linear-gradient(180deg, rgba(249, 240, 218, 0.96), rgba(235, 218, 184, 0.94));
        color: #352514;
        box-shadow: inset 0 0 0 1px rgba(176, 138, 80, 0.25), 0 3px 10px rgba(24, 15, 6, 0.34);
      }
      .aw-badges--scroll .aw-badge-name { letter-spacing: 0.75px; font-size: calc(11px * var(--aw-font-scale, 1)); }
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
      .aw-badges--clean .aw-badge-name { letter-spacing: 0.2px; font-size: calc(10.5px * var(--aw-font-scale, 1)); }
      .aw-region-badge:hover {
        transform: translate3d(var(--aw-bx, 0px), var(--aw-by, 0px), 0) translate(-50%, -54%) scale(calc(var(--aw-badge-scale, 1) * var(--aw-badge-map-scale, 1) * 1.05));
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
      }
      /* Disaster pulse lives on a pseudo-element so the animation only touches
         compositor-only properties (opacity/transform) and never repaints the badge itself. */
      .aw-region-badge.aw-region-badge--disaster::after {
        content: ''; position: absolute; inset: 0; border-radius: inherit;
        box-shadow: 0 0 0 2px rgba(220, 38, 38, 0.55);
        pointer-events: none;
        will-change: opacity, transform;
        animation: awPulseDisasterRing 2.2s ease-in-out infinite;
      }
      @media (prefers-reduced-motion: reduce) {
        .aw-region-badge.aw-region-badge--disaster::after,
        .aw-here-pulse,
        .aw-here-dot {
          animation: none !important;
        }
        .aw-region-badge.aw-region-badge--disaster::after { opacity: 0.6; }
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
      .aw-badge-name { font-weight: 700; font-size: calc(11px * var(--aw-font-scale, 1)); opacity: 0.94; display: inline-flex; align-items: center; }
      .aw-badge-weather { font-size: calc(10px * var(--aw-font-scale, 1)); opacity: 0.86; }
      .aw-badge-spec { font-size: calc(9.5px * var(--aw-font-scale, 1)); color: #b45309; font-weight: 700; }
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
        font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; line-height: 1.35;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.5));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.94)) 92%, transparent);
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 3px 12px rgba(0,0,0,0.24);
        /* Perf: no blur layer — these banners sit on top of the live FX canvas. */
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
      .aw-global-banner.aw-pheno-strip-banner {
        border-radius: 10px; padding: 4px 10px; display: inline-flex; flex-wrap: wrap;
        align-items: center; gap: 2px 5px; max-width: 100%; box-sizing: border-box;
        line-height: 1.4; cursor: default;
      }
      .aw-pheno-hud-prefix, .aw-pheno-hud-slot, .aw-pheno-hud-picked { white-space: nowrap; }
      .aw-pheno-hud-sep { opacity: 0.45; font-weight: 400; }
      @media (max-width: 560px) {
        .aw-pheno-hud-sep { display: none; }
        .aw-global-banner.aw-pheno-strip-banner { gap: 3px 8px; }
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
      .aw-astro-title { font-weight: 700; font-size: calc(11.5px * var(--aw-font-scale, 1)); letter-spacing: 0.4px; }
      .aw-astro-body { padding: 7px 10px; display: flex; flex-direction: column; gap: 5px; }
      .aw-moons-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
      .aw-moon-chip { display: inline-flex; align-items: center; gap: 4px; font-size: calc(10.5px * var(--aw-font-scale, 1)); }
      .aw-moon-orb {
        display: inline-block; width: 10px; height: 10px; border-radius: 50%;
        background: var(--moon-tint, #e2e8f0); border: 1px solid rgba(0,0,0,0.25);
      }
      .aw-astro-meta { font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--theme-text-secondary, #5c4935); display: flex; flex-wrap: wrap; gap: 4px 10px; }
      .aw-astro-upcoming { display: flex; flex-wrap: wrap; gap: 4px; }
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
        border-color: var(--theme-primary-bg);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-set-row { display: flex; flex-direction: column; gap: 3px; padding: 5px 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent); }
      .aw-set-row:first-of-type { border-top: none; padding-top: 2px; }
      .aw-set-row--subtle { opacity: 0.84; }
      .aw-set-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 700; font-size: calc(11px * var(--aw-font-scale, 1)); }
      .aw-set-val { font-weight: 600; font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--theme-primary-bg); }
      .aw-markers-locked .openseadragon-overlay-wrapper,
      .aw-markers-locked .openseadragon-overlay-wrapper * {
        pointer-events: none !important;
      }
      .aw-markers-hidden .openseadragon-overlay-wrapper,
      .aw-markers-hidden .openseadragon-overlay-wrapper * {
        visibility: hidden !important;
        pointer-events: none !important;
      }
      #__aw_detail_card__ {
        position: absolute; top: 48px; right: 10px; z-index: 8930;
        box-sizing: border-box;
        width: min(var(--aw-card-w, 350px), calc(100% - 20px));
        max-height: min(var(--aw-card-mh, 76%), calc(100% - var(--aw-detail-bottom-clear, 62px)));
        display: flex; flex-direction: column; overflow: hidden;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11.5px * var(--aw-font-scale, 1))/1.6 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 8px 26px rgba(0,0,0,0.36);
        backdrop-filter: blur(6px);
        pointer-events: auto;
        padding: 10px 12px 0 12px;
      }
      .aw-detail-scroll {
        flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch; padding: 0 2px 10px 0;
      }
      #__aw_detail_card__::-webkit-scrollbar, .aw-detail-scroll::-webkit-scrollbar, .aw-corner-scroll::-webkit-scrollbar, .aw-subreg-list::-webkit-scrollbar { width: 5px; }
      #__aw_detail_card__::-webkit-scrollbar-thumb, .aw-detail-scroll::-webkit-scrollbar-thumb, .aw-corner-scroll::-webkit-scrollbar-thumb, .aw-subreg-list::-webkit-scrollbar-thumb {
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
      .aw-resize-grip:hover { opacity: 1; border-color: var(--theme-primary-bg); }
      #__aw_detail_card__.aw-card--resizing {
        border-color: var(--theme-primary-bg);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-periods-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
      .aw-period-cell {
        display: flex; flex-direction: column; align-items: center; gap: 2px;
        padding: 4px 3px; border-radius: 6px; text-align: center; font-size: calc(10px * var(--aw-font-scale, 1));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 70%, transparent);
        border: 1px solid transparent;
      }
      .aw-period-cell--now {
        border-color: var(--theme-primary-bg);
        background: color-mix(in srgb, var(--theme-primary-bg) 10%, transparent);
        font-weight: 700;
      }
      .aw-forecast-row {
        display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 6px; padding: 3px 0; font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-special-box {
        padding: 7px 9px; border-radius: 7px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.6;
        background: color-mix(in srgb, var(--theme-primary-bg) 9%, transparent);
        border-left: 3px solid var(--theme-primary-bg);
      }
      .aw-special-box--disaster { background: rgba(220, 38, 38, 0.12); border-left-color: #dc2626; }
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
        border-color: var(--theme-primary-bg);
        background: color-mix(in srgb, var(--theme-primary-bg) 9%, transparent);
      }
      .aw-mage-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; align-items: center; }
      .aw-mage-grp { display: inline-flex; align-items: center; gap: 2px; font-size: calc(10px * var(--aw-font-scale, 1)); padding: 2px 5px; border-radius: 6px; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent); }
      .aw-mini-step {
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: transparent; color: var(--theme-text-primary, #2b2015);
        border-radius: 4px; cursor: pointer; font-size: calc(10px * var(--aw-font-scale, 1)); padding: 0 4px; line-height: 1.4;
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
      .aw-mod-details {
        font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.5;
        color: var(--theme-text-secondary, #5a4632);
      }
      .aw-mod-details > summary {
        cursor: pointer; user-select: none; opacity: 0.85;
        color: var(--theme-primary-bg);
      }
      .aw-mod-details > div {
        margin-top: 3px; padding: 4px 6px; border-radius: 6px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 75%, transparent);
      }
      #__aw_changelog_modal__[data-aw-top-portal="1"] { z-index: ${Z_LAYER.CHANGELOG_MODAL}; }
      #__aw_changelog_modal__ {
        position: fixed; inset: 0; z-index: ${Z_LAYER.CHANGELOG_MODAL}; display: none; align-items: center; justify-content: center;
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
        flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 12px 15px; font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.68;
      }
      .aw-notice-pin {
        margin-bottom: 12px; padding: 9px 12px; border-radius: 8px;
        border: 1.5px solid color-mix(in srgb, var(--theme-primary-bg) 45%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg) 9%, transparent);
      }
      .aw-md-view h1 { font-size: 16.5px; font-weight: 900; letter-spacing: 0.6px; margin: 4px 0 6px; color: var(--theme-primary-bg); }
      .aw-md-view h2 { font-size: 13.5px; margin: 10px 0 5px; color: var(--theme-primary-bg); }
      .aw-md-view h3 { font-size: 12px; margin: 8px 0 4px; color: var(--theme-text-primary, #2b2015); }
      .aw-md-view p { margin: 4px 0; }
      .aw-md-view ul { margin: 4px 0 8px; padding-left: 18px; }
      .aw-md-view li { margin-bottom: 4px; }
      .aw-md-view blockquote {
        margin: 4px 0; padding: 4px 9px; border-left: 3px solid var(--theme-primary-bg);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 70%, transparent);
        border-radius: 4px; font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-md-view code {
        padding: 1px 4px; border-radius: 4px; font-family: Consolas, monospace; font-size: calc(10.5px * var(--aw-font-scale, 1));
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
        color: var(--theme-text-primary, #2b2015); font: inherit; font-size: calc(10.5px * var(--aw-font-scale, 1));
      }
      .aw-mod-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 6px 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-mod-row:first-of-type { border-top: none; }
      .aw-mod-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .aw-mod-name { font-weight: 700; font-size: calc(11.5px * var(--aw-font-scale, 1)); }
      .aw-mod-desc { font-size: calc(10px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7d6b56); }
      .aw-mod-toggle {
        padding: 3px 9px; border-radius: 999px; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; cursor: pointer; flex-shrink: 0;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.48));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-mod-toggle--on {
        background: var(--theme-primary-bg);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg);
      }
      .aw-subreg-row--hl {
        border-color: #d97706 !important;
        box-shadow: 0 0 0 1px rgba(217, 119, 6, 0.35), 0 4px 12px rgba(217, 119, 6, 0.14);
      }
      .aw-map-field {
        width: 100%; box-sizing: border-box; padding: 4px 7px; border-radius: 6px; font: inherit; font-size: calc(11px * var(--aw-font-scale, 1));
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 48%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 80%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      textarea.aw-map-field { min-height: 52px; resize: vertical; line-height: 1.5; }
      .aw-map-raw {
        white-space: pre-wrap; font-family: "Consolas", "Noto Sans SC", monospace; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.5;
        padding: 7px 9px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
      }
      .aw-geo-dev-dock {
        --aw-window-width: 376px;
        --aw-window-height: 520px;
        z-index: 8934;
        padding: 0;
        overflow: hidden;
        flex-direction: column;
      }
      .aw-geo-dev-dock .aw-subreg-head {
        cursor: move;
        user-select: none;
      }
      .aw-geo-dev-dock .aw-subreg-head button,
      .aw-geo-dev-dock .aw-subreg-head .aw-chip,
      .aw-geo-dev-dock .aw-subreg-head .aw-close-btn {
        cursor: pointer;
      }
      .aw-lasso-hit {
        position: absolute; inset: 0; left: 0; top: 0; width: 100%; height: 100%;
        z-index: 8915; pointer-events: none; user-select: none;
      }
      .aw-geo-cell-label {
        pointer-events: none; user-select: none;
        font-family: "Noto Serif SC", "Microsoft YaHei", serif;
      }
      .aw-geo-envelope { transition: fill-opacity 0.18s ease; }
      .aw-geo-pin-halo { filter: drop-shadow(0 0 4px rgba(245, 158, 11, 0.45)); }
      .aw-custom-pins-layer {
        position: absolute; inset: 0; left: 0; top: 0; width: 100%; height: 100%;
        z-index: 8815; pointer-events: none; overflow: visible;
      }
      .aw-custom-pins-layer.is-lasso-passthrough {
        opacity: 0.45 !important; pointer-events: none !important;
      }
      .aw-custom-pins-layer.is-lasso-passthrough .aw-custom-pin {
        pointer-events: none !important;
      }
      .aw-custom-pin {
        position: absolute; left: 0; top: 0; width: 22px; height: 26px;
        margin-left: -11px; margin-top: -26px; padding: 0; border: none;
        background: transparent; pointer-events: auto; cursor: pointer;
        display: inline-flex; flex-direction: column; align-items: center; justify-content: flex-end;
        user-select: none; will-change: transform;
      }
      .aw-custom-pin-anchor {
        display: inline-flex; flex-direction: column; align-items: center;
      }
      .aw-custom-pin-head {
        width: 20px; height: 20px; border-radius: 50%;
        display: inline-flex; align-items: center; justify-content: center;
        font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1;
        background: rgba(252, 246, 232, 0.92);
        border: 1.6px solid #9a6b32;
        box-shadow: 0 2px 6px rgba(30, 20, 10, 0.36);
        color: #3d2a16;
      }
      .aw-custom-pin-head svg {
        width: 13px; height: 13px; display: block; flex-shrink: 0;
      }
      .aw-custom-pin-tip {
        width: 0; height: 0;
        border-left: 4px solid transparent;
        border-right: 4px solid transparent;
        border-top: 6px solid #9a6b32;
        margin-top: -1px;
      }
      .aw-custom-pin.is-active .aw-custom-pin-head,
      .aw-custom-pin.is-flash .aw-custom-pin-head,
      .aw-custom-pin.is-here .aw-custom-pin-head {
        border-color: #d97706;
        box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.38), 0 3px 8px rgba(30, 20, 10, 0.45);
      }
      .aw-custom-pin.is-unresolved .aw-custom-pin-head {
        border-color: #dc2626;
        background: rgba(254, 242, 242, 0.95);
      }
      .aw-custom-pin-label {
        position: absolute; bottom: 28px; left: 50%; transform: translateX(-50%);
        white-space: nowrap; pointer-events: none;
        padding: 2px 7px; border-radius: 6px; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.3;
        background: rgba(43, 32, 21, 0.92); color: #fffaf0;
        border: 1px solid rgba(217, 158, 75, 0.55);
        display: none; flex-direction: column; align-items: center;
        z-index: 2;
      }
      .aw-custom-pin-label small { font-size: calc(9px * var(--aw-font-scale, 1)); opacity: 0.84; }
      .aw-custom-pin:hover .aw-custom-pin-label,
      .aw-custom-pin:focus-visible .aw-custom-pin-label,
      .aw-custom-pin.is-active .aw-custom-pin-label,
      .aw-custom-pin.is-flash .aw-custom-pin-label {
        display: inline-flex;
      }
      .aw-landmark-banner {
        background: rgba(43, 32, 21, 0.92); color: #fffaf0;
        border: 1px solid rgba(245, 158, 11, 0.65);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
      }
      #__aw_landmark_pop__ {
        --aw-window-width: 348px;
        --aw-window-height: 490px;
        height: var(--aw-window-max-height);
        z-index: 8933;
        padding: 0;
        overflow: hidden;
        flex-direction: column;
        background-color: var(--theme-card-bg, rgba(248, 241, 226, 0.97));
      }
      #__aw_landmark_pop__ .aw-subreg-head {
        cursor: move; user-select: none;
      }
      #__aw_landmark_pop__ .aw-subreg-head button,
      #__aw_landmark_pop__ .aw-subreg-head .aw-chip,
      #__aw_landmark_pop__ .aw-subreg-head .aw-close-btn {
        cursor: pointer;
      }
      #__aw_landmark_pop__ .aw-subreg-list > * {
        flex-shrink: 0;
      }
      #__aw_reload_notice__ {
        top: 56px !important;
      }
      @media (max-width: 720px) {
        #__aw_toolbar__ { top: 8px; right: 8px; gap: 4px; max-width: calc(100% - 20px); }
        #__aw_toolbar__ .aw-btn { padding: 3px 8px; font-size: calc(10.5px * var(--aw-font-scale, 1)); }
        #__aw_toolbar__ .aw-btn--mini { padding: 3px 7px; font-size: calc(10px * var(--aw-font-scale, 1)); }
        .aw-region-badge { padding: 2px 6px; gap: 3px; }
        .aw-badge-name { font-size: calc(10px * var(--aw-font-scale, 1)); }
        .aw-badge-weather { font-size: calc(9.5px * var(--aw-font-scale, 1)); }
        .aw-badge-spec { font-size: calc(9px * var(--aw-font-scale, 1)); }
        .aw-corner-pop { --aw-window-right: 8px; }
        #__aw_astro_bar__ { max-width: calc(100% - 20px); }
        #__aw_detail_card__ { top: 46px; right: 8px; max-height: min(var(--aw-card-mh, 76%), calc(100% - var(--aw-detail-bottom-clear, 232px))); }
      }`;
}

module.exports = { getAwMapHudCss };
