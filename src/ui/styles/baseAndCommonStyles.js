// Shared CSS primitives: keyframes, buttons, chips, pills, sliders, token bar & curtain stage.

function getAwBaseAndCommonCss() {
  return `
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
      .aw-btn:hover { filter: brightness(1.05); transform: translateY(-1px); }
      .aw-btn--active {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-btn--mini { padding: 4px 8px; font-size: 10.5px; font-weight: 500; }
      .aw-btn--master {
        padding: 4px 8px; min-width: 28px; justify-content: center;
        font-size: 10.5px; opacity: 0.92;
      }
      .aw-btn--fold {
        padding: 4px 9px; font-size: 10.5px; font-weight: 600;
      }
      .aw-btn--disabled { opacity: 0.42; cursor: not-allowed; filter: grayscale(0.5); }
      .aw-red-dot {
        position: absolute; top: -3px; right: -3px;
        width: 8px; height: 8px; border-radius: 50%;
        background: #e11d48;
        border: 1.5px solid var(--theme-card-bg, #fffaf0);
        box-shadow: 0 0 0 1px rgba(225, 29, 72, 0.32);
        pointer-events: none;
      }
      .aw-tag-pill {
        display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
        padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 600; line-height: 1.2;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 12%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 35%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-tag-pill--warn { background: rgba(220,38,38,0.14); border-color: rgba(220,38,38,0.45); color: #dc2626; }
      .aw-slider { width: 100%; accent-color: var(--theme-primary-bg, #8b3a2b); cursor: pointer; height: 18px; touch-action: pan-x; }
      .aw-chip-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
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
      .aw-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
      .aw-card-title { font-size: calc(13px * var(--aw-font-scale, 1)); font-weight: 800; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .aw-close-btn {
        background: transparent; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 60%, transparent);
        color: var(--theme-text-secondary, #5c4935); border-radius: 6px; cursor: pointer; padding: 1px 7px; font-size: 11px; flex-shrink: 0;
      }
      .aw-card-sec { margin-top: 8px; padding-top: 7px; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); }
      .aw-sec-label { font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-text-secondary, #6b543c); margin-bottom: 4px; }
      .aw-note-muted { font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7d6b56); }
      .aw-mod-token-details { margin: 0 0 4px; }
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
      }`;
}

module.exports = { getAwBaseAndCommonCss };
