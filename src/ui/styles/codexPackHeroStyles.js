function getAwCodexPackHeroCss() {
  return `
      @keyframes awHeroBackdropIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes awHeroItemRise { from { opacity: 0; transform: translate3d(0, 10px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
      @keyframes awHeroRuleDraw { from { opacity: 0; transform: scaleX(0.18); } to { opacity: 1; transform: scaleX(1); } }
      @keyframes awHeroStageOut { from { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } to { opacity: 0; transform: translate3d(0, -9px, 0) scale(0.985); } }
      @keyframes awHeroStageIn { from { opacity: 0; transform: translate3d(0, 10px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
      @keyframes awHeroCurtainExit { from { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } to { opacity: 0; transform: translate3d(0, -6px, 0) scale(1.022); } }
      @keyframes awHeroMediumCardIn { from { opacity: 0; transform: translate3d(0, 6px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }

      .aw-codex-hero {
        --aw-hero-line: color-mix(in srgb, var(--theme-card-border, #9c8665) 45%, transparent);
        --aw-hero-accent: color-mix(in srgb, var(--aw-book-brass, #9c8665) 76%, #bfa36f);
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
      .aw-hero-eyebrow { font-size: calc(12px * var(--aw-font-scale, 1)); letter-spacing: 0.34em; padding-left: 0.34em; color: var(--theme-text-muted, #7b6d5a); }
      .aw-hero-title { font-size: calc(26px * var(--aw-font-scale, 1)); font-weight: 700; letter-spacing: 0.14em; padding-left: 0.14em; color: var(--theme-text-primary, #2f261c); }
      .aw-hero-rule { width: 84px; height: 1px; transform-origin: center; background: linear-gradient(90deg, transparent, var(--aw-hero-accent), transparent); }
      .aw-hero-detail { max-height: 52dvh; overflow-y: auto; font-size: calc(15px * var(--aw-font-scale, 1)); line-height: 1.95; color: var(--theme-text-secondary, #564838); }
      .aw-hero-highlights { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 4px; }
      .aw-hero-heart-note { margin-top: 6px; font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.5; letter-spacing: 0.04em; color: var(--theme-text-muted, #7b6d5a); opacity: 0.86; }
      .aw-hero-footer { margin-top: 18px; display: flex; flex-direction: column; align-items: center; gap: 12px; animation: awHeroItemRise 380ms cubic-bezier(0.16, 1, 0.3, 1) 175ms both; }
      .aw-hero-dots { display: inline-flex; align-items: center; gap: 6px; }
      .aw-hero-dot { width: 6px; height: 6px; border-radius: 999px; background: color-mix(in srgb, var(--theme-text-muted, #7b6d5a) 32%, transparent); transition: width 240ms cubic-bezier(0.22, 1, 0.36, 1), background-color 240ms ease; }
      .aw-hero-dot.is-active { width: 18px; background: var(--aw-hero-accent); }
      .aw-hero-btn { padding: 8px 28px; border-radius: 999px; cursor: pointer; font-size: calc(13px * var(--aw-font-scale, 1)); font-weight: 600; letter-spacing: 0.14em; padding-left: calc(28px + 0.14em); border: 1px solid color-mix(in srgb, var(--aw-hero-accent) 68%, transparent); background: color-mix(in srgb, var(--theme-surface-muted, #dccdb2) 62%, var(--theme-card-bg, #f6efe0)); color: var(--theme-text-primary, #2f261c); box-shadow: 0 3px 12px rgba(0, 0, 0, 0.08); transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), border-color 160ms ease, background-color 160ms ease, box-shadow 160ms ease; }
      .aw-hero-btn:hover { transform: translateY(-1px); border-color: var(--aw-hero-accent); background: color-mix(in srgb, var(--theme-surface-muted, #dccdb2) 82%, var(--theme-card-bg, #f6efe0)); box-shadow: 0 5px 16px rgba(0, 0, 0, 0.12); }
      .aw-hero-btn:active { transform: translateY(0) scale(0.975); transition-duration: 85ms; }
      .aw-hero-btn:focus-visible { outline: 2px solid var(--aw-hero-accent); outline-offset: 2px; }
      .aw-hero-sub-link { background: transparent; border: none; padding: 2px 6px; cursor: pointer; font: inherit; font-size: calc(11px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7b6d5a); text-decoration: underline; text-underline-offset: 3px; opacity: 0.85; }
      .aw-hero-sub-link:hover { color: var(--theme-text-primary, #2f261c); opacity: 1; }

      .aw-codex-hero-medium {
        position: absolute; inset: 0; z-index: 85; display: flex; align-items: center; justify-content: center;
        padding: 16px; background: rgba(18, 13, 8, 0.36);
        animation: awHeroBackdropIn 180ms ease both;
      }
      .aw-hero-medium-card {
        position: relative; width: min(400px, calc(100% - 40px)); max-height: min(68dvh, calc(100% - 28px));
        overflow-y: auto; padding: 18px 22px; text-align: center; box-sizing: border-box;
        border: 3px double var(--aw-book-line, rgba(154, 116, 56, 0.42));
        border-radius: calc(8px * var(--aw-book-radius-scale, 1));
        background: var(--aw-book-page-bg, var(--theme-card-bg, #faf5ea));
        color: var(--aw-book-ink, var(--theme-text-primary, #2b2117));
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
        display: flex; flex-direction: column; align-items: center; gap: 10px;
        animation: awHeroMediumCardIn 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      .aw-hero-medium-close {
        position: absolute; top: 8px; right: 8px; width: 28px; height: 28px;
        display: inline-flex; align-items: center; justify-content: center;
        background: transparent; border: 1px solid transparent; border-radius: 6px;
        color: var(--aw-book-muted, #6f5d47); cursor: pointer;
      }
      .aw-hero-medium-close:hover {
        border-color: var(--aw-book-line); color: var(--aw-book-ink);
      }
      .aw-hero-medium-crest { color: var(--aw-book-brass, #9a7438); display: inline-flex; align-items: center; justify-content: center; }
      .aw-hero-medium-sub { font-size: calc(11px * var(--aw-font-scale, 1)); letter-spacing: 0.16em; color: var(--aw-book-muted, #6f5d47); }
      .aw-hero-medium-title { font-size: calc(18px * var(--aw-font-scale, 1)); font-weight: 700; letter-spacing: 0.08em; color: var(--aw-book-ink); }
      .aw-hero-medium-body { font-size: calc(13.5px * var(--aw-font-scale, 1)); line-height: 1.75; color: var(--theme-text-secondary, #564838); white-space: pre-line; }

      .aw-codex-hero-small {
        display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
        width: 100%; box-sizing: border-box; margin: 0 0 10px; padding: 6px 10px 6px 12px;
        border-left: 2px solid var(--aw-book-brass, #9a7438);
        border-bottom: 1px dashed var(--aw-book-line, rgba(154, 116, 56, 0.34));
        background: color-mix(in srgb, var(--aw-book-page-deep, #f3ead7) 58%, transparent);
        border-radius: 0 calc(4px * var(--aw-book-radius-scale, 1)) calc(4px * var(--aw-book-radius-scale, 1)) 0;
        transition: opacity 160ms ease;
      }
      .aw-hero-small-main {
        display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; min-width: 0; flex: 1 1 auto;
        font-size: calc(12px * var(--aw-font-scale, 1)); line-height: 1.55; color: var(--theme-text-secondary, #564838);
      }
      .aw-hero-small-icon { color: var(--aw-book-brass, #9a7438); flex-shrink: 0; transform: translateY(2px); }
      .aw-hero-small-title { font-weight: 700; color: var(--aw-book-ink, #2b2117); }
      .aw-hero-small-text { min-width: 0; }
      .aw-hero-small-close {
        flex-shrink: 0; min-width: 28px; height: 26px; padding: 0 6px;
        display: inline-flex; align-items: center; justify-content: center; gap: 3px;
        background: transparent; border: 1px solid transparent; border-radius: 4px;
        font: inherit; font-size: calc(11px * var(--aw-font-scale, 1));
        color: var(--aw-book-muted, #6f5d47); cursor: pointer;
      }
      .aw-hero-small-close:hover {
        border-color: var(--aw-book-line); color: var(--aw-book-ink);
      }

      /* Low-intrusive breadcrumb world-pack switcher (strictly blended into paper/ink aesthetic) */
      .aw-pack-breadcrumb {
        display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap;
        font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700;
        letter-spacing: 0.14em; color: var(--aw-book-muted, #6f5d47);
      }
      .aw-pack-switch-wrap { position: relative; display: inline-flex; align-items: center; letter-spacing: normal; }
      .aw-pack-switch-btn {
        display: inline-flex; align-items: center; gap: 3px;
        padding: 1px 6px; min-height: 20px; box-sizing: border-box;
        border-radius: calc(4px * var(--aw-book-radius-scale, 1));
        border: 1px solid color-mix(in srgb, var(--aw-book-line, rgba(154, 116, 56, 0.34)) 68%, transparent);
        background: transparent;
        color: var(--aw-book-muted, #6f5d47);
        font: inherit; font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700;
        letter-spacing: 0.1em; line-height: 1.25; cursor: pointer;
        transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
      }
      .aw-pack-switch-btn:hover,
      .aw-pack-switch-btn[aria-expanded="true"] {
        background: color-mix(in srgb, var(--aw-book-brass, #9a7438) 10%, transparent);
        border-color: color-mix(in srgb, var(--aw-book-brass, #9a7438) 44%, var(--aw-book-line));
        color: var(--aw-book-ink, #2b2117);
      }
      .aw-pack-switch-dot {
        width: 5px; height: 5px; border-radius: 50%; flex-shrink: 0;
        background: var(--aw-book-brass, #9a7438);
      }
      .aw-pack-popover {
        position: absolute; top: calc(100% + 6px); left: 0; z-index: 120;
        min-width: 224px; max-width: min(300px, 84vw); padding: 6px;
        border: 1px solid var(--aw-book-line, rgba(154, 116, 56, 0.42));
        border-radius: calc(8px * var(--aw-book-radius-scale, 1));
        background: var(--aw-book-page-bg, #faf5ea);
        color: var(--aw-book-ink, #2b2117);
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.24);
        display: flex; flex-direction: column; gap: 4px;
      }
      .aw-pack-option {
        display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box;
        padding: 7px 9px; text-align: left; cursor: pointer;
        border: 1px solid transparent;
        border-radius: calc(6px * var(--aw-book-radius-scale, 1));
        background: transparent; color: var(--aw-book-ink, #2b2117); font: inherit;
        transition: background-color 0.14s ease, border-color 0.14s ease;
      }
      .aw-pack-option:hover {
        background: color-mix(in srgb, var(--aw-book-page-deep, #f3ead7) 85%, transparent);
        border-color: color-mix(in srgb, var(--aw-book-line) 70%, transparent);
      }
      .aw-pack-option.is-active {
        background: color-mix(in srgb, var(--aw-book-active-bg, var(--aw-book-brass)) 13%, var(--aw-book-page-deep));
        border-color: color-mix(in srgb, var(--aw-book-active-bg, var(--aw-book-brass)) 48%, var(--aw-book-line));
      }
      .aw-pack-option-thumb {
        width: 28px; height: 28px; border-radius: 4px; object-fit: cover; flex-shrink: 0;
        border: 1px solid var(--aw-book-line);
      }
      .aw-pack-option-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
      .aw-pack-option-title {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        font-size: calc(12px * var(--aw-font-scale, 1)); font-weight: 700; line-height: 1.3;
      }
      .aw-pack-option-sub {
        font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--aw-book-muted, #6f5d47);
        line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }

      /* Row-2 search bar + inline merge-extensions capsule (strictly <= 2 toolbar rows) */
      .aw-codex-search-row {
        display: flex; align-items: center; gap: 6px; width: 100%; box-sizing: border-box; flex: 0 0 auto;
      }
      #__aw_codex_modal__ .aw-codex-search-row > .aw-codex-search,
      .aw-codex-search-row > .aw-codex-search {
        flex: 1 1 auto; height: 26px; min-width: 0; width: auto;
      }
      .aw-cx-merge-pill {
        flex: 0 0 auto; white-space: nowrap; height: 26px; box-sizing: border-box;
        display: inline-flex; align-items: center; justify-content: center; padding: 0 9px;
      }

      /* Controlled HTTPS watermark image inside reader */
      .aw-book-watermark {
        position: absolute; right: 14px; bottom: 14px; z-index: 0;
        max-width: min(220px, 42%); max-height: min(220px, 42%);
        object-fit: contain; opacity: 0.06; pointer-events: none; user-select: none;
        contain: paint;
      }

      /* Collapsible single-line trigger & wake plain-language guide */
      .aw-trigger-guide-details {
        margin: 6px 0 8px; padding: 5px 8px;
        border-radius: calc(6px * var(--aw-book-radius-scale, 1));
        border: 1px solid color-mix(in srgb, var(--aw-book-line) 55%, transparent);
        background: color-mix(in srgb, var(--aw-book-page-deep) 52%, transparent);
        font-size: calc(11.5px * var(--aw-font-scale, 1)); line-height: 1.55;
      }
      .aw-trigger-guide-details > summary {
        cursor: pointer; user-select: none; list-style: none;
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        font-weight: 600; color: var(--theme-text-secondary, #5c4935);
      }
      .aw-trigger-guide-details > summary::-webkit-details-marker { display: none; }
      .aw-trigger-guide-summary-left { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
      .aw-trigger-guide-status {
        font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 600;
        color: var(--aw-book-brass, #9a7438);
      }
      .aw-trigger-guide-body {
        margin-top: 6px; padding: 4px 0 2px 9px;
        border-left: 2px solid var(--aw-book-brass, #9a7438);
        display: flex; flex-direction: column; gap: 4px;
        color: var(--theme-text-secondary, #564838);
      }
      .aw-trigger-guide-line strong { color: var(--aw-book-ink, #2b2117); font-weight: 700; }

      /* Skin swatch dot & Master Control world-pack groups */
      .aw-skin-swatch-dot {
        display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0;
        margin-right: 4px; vertical-align: middle; box-sizing: border-box;
        border: 1px solid rgba(128, 128, 128, 0.45);
      }
      .aw-master-pack-group {
        border: 1px solid color-mix(in srgb, var(--aw-book-line) 65%, transparent);
        border-radius: calc(6px * var(--aw-book-radius-scale, 1));
        padding: 6px 8px; margin-bottom: 6px;
        background: color-mix(in srgb, var(--aw-book-page-deep) 45%, transparent);
      }
      .aw-master-pack-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      }
      .aw-master-pack-tabs {
        margin-top: 6px; padding-top: 6px;
        border-top: 1px dashed color-mix(in srgb, var(--aw-book-line) 48%, transparent);
        display: flex; flex-direction: column; gap: 4px;
      }

      #__aw_codex_modal__ .aw-codex-card,
      #__aw_codex_modal__ .aw-input,
      #__aw_codex_modal__ .aw-select {
        border-radius: calc(6px * var(--aw-book-radius-scale, 1));
      }

      @media (max-width: 759px) {
        .aw-codex-hero { padding: 24px 18px; }
        .aw-hero-medium-card { width: calc(100% - 28px); max-height: 68dvh; padding: 16px 16px; }
      }
      #__aw_codex_modal__[data-aw-narrow="1"] .aw-codex-hero { padding: 24px 18px; }
      #__aw_codex_modal__[data-aw-narrow="1"] .aw-hero-medium-card { width: calc(100% - 28px); max-height: 68dvh; padding: 16px 16px; }

      @media (prefers-reduced-motion: reduce) {
        .aw-codex-hero, .aw-codex-hero--exit, .aw-hero-stage--initial .aw-hero-eyebrow,
        .aw-hero-stage--initial .aw-hero-title, .aw-hero-stage--initial .aw-hero-rule,
        .aw-hero-stage--initial .aw-hero-detail, .aw-hero-stage--in, .aw-hero-stage--out,
        .aw-hero-footer, .aw-hero-dot, .aw-hero-btn,
        .aw-codex-hero-medium, .aw-hero-medium-card, .aw-codex-hero-small {
          animation-duration: 0.01ms !important; animation-delay: 0ms !important; transition-duration: 0.01ms !important;
        }
      }
  `;
}

module.exports = { getAwCodexPackHeroCss };
