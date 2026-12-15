// Universal Authoring Studio, Co-creation Covenant & SchemaFormUnit styles.

function getAwStudioCss() {
  return `
      .aw-dev-shell {
        grid-column: 1 / -1;
        flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
      }
      .aw-covenant-wrap {
        --aw-hero-line: color-mix(in srgb, var(--theme-card-border, #9c8665) 45%, transparent);
        grid-column: 1 / -1;
        width: 100%; box-sizing: border-box;
        flex: 1; min-height: 0; overflow-y: auto; padding: 8px 20px 10px;
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        background: radial-gradient(circle at 50% 36%, color-mix(in srgb, var(--theme-surface-muted, #cbb793) 24%, transparent) 0%, transparent 70%), var(--theme-card-bg, #f6efe0);
        box-shadow: inset 0 0 0 1px var(--aw-hero-line), inset 0 0 0 5px color-mix(in srgb, var(--aw-hero-line) 28%, transparent);
      }
      .aw-covenant-scroll {
        width: min(560px, 100%); margin: 0 auto; box-sizing: border-box; padding: 10px 16px 10px; border-radius: 9px;
        border: 1px solid color-mix(in srgb, var(--aw-book-brass, var(--theme-primary-bg, #8b6935)) 42%, var(--aw-book-line, #8b7355));
        background: color-mix(in srgb, var(--aw-book-page-bg, #fbf7ee) 92%, rgba(255, 255, 255, 0.5));
        box-shadow: 0 4px 16px rgba(42, 28, 14, 0.08);
        font-family: "Noto Serif SC", "Songti SC", Georgia, serif;
      }
      .aw-covenant-title {
        text-align: center; font-size: 14.5px; font-weight: 800; letter-spacing: 1px;
        color: var(--theme-primary-bg); margin-bottom: 2px;
      }
      .aw-covenant-sub {
        text-align: center; font-size: calc(10.8px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7d6b56);
        margin-bottom: 3px;
      }
      .aw-covenant-heart {
        text-align: center; font-size: clamp(9.5px, 2.3vw, 11.2px); font-weight: 700;
        color: var(--theme-primary-bg);
        margin-bottom: 6px; padding-bottom: 5px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .aw-cov-clause {
        display: flex; align-items: flex-start; gap: 9px; padding: 4px 8px; margin-bottom: 4px;
        border-radius: 7px; cursor: pointer; user-select: none; position: relative;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 60%, transparent);
        transition: border-color 0.14s ease, background-color 0.14s ease;
      }
      .aw-cov-clause:hover { border-color: var(--theme-primary-bg); }
      .aw-cov-clause--on {
        border-color: color-mix(in srgb, var(--theme-primary-bg) 62%, var(--theme-card-border, #8b7355));
        background: color-mix(in srgb, var(--theme-primary-bg) 9%, var(--theme-card-bg, #faf5ea));
      }
      #__aw_codex_modal__ .aw-cov-clause input[type="checkbox"],
      .aw-cov-clause input[type="checkbox"],
      .aw-cov-clause input {
        appearance: none !important; -webkit-appearance: none !important;
        width: 17px; height: 17px; min-width: 17px; min-height: 17px;
        margin: 1px 0 0 0; flex-shrink: 0; cursor: pointer; pointer-events: auto;
        border-radius: 4px; box-sizing: border-box;
        border: 1.5px solid color-mix(in srgb, var(--aw-book-brass, var(--theme-primary-bg, #8b6935)) 72%, var(--aw-book-line, #8b7355)) !important;
        background-color: color-mix(in srgb, var(--aw-book-page-bg, #faf5ea) 94%, #fff) !important;
        background-image: none !important;
        box-shadow: inset 0 1px 2px rgba(70, 50, 24, 0.14), 0 1px 1px rgba(255, 250, 240, 0.6);
        display: inline-grid; place-content: center; position: relative;
      }
      #__aw_codex_modal__ .aw-cov-clause:hover input[type="checkbox"],
      .aw-cov-clause:hover input[type="checkbox"] {
        border-color: var(--aw-book-brass, var(--theme-primary-bg, #8b6935)) !important;
      }
      #__aw_codex_modal__ .aw-cov-clause input[type="checkbox"]::after,
      .aw-cov-clause input[type="checkbox"]::after {
        content: "";
        width: 8px; height: 4.5px;
        box-sizing: border-box;
        border-left: 2px solid #fffaf0;
        border-bottom: 2px solid #fffaf0;
        transform: translateY(-1px) rotate(-45deg) scale(0);
        transform-origin: center;
      }
      #__aw_codex_modal__ .aw-cov-clause input[type="checkbox"]:checked,
      .aw-cov-clause input[type="checkbox"]:checked {
        background-color: var(--aw-book-brass, #8b6935) !important;
        background-image:
          url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.4 8.3 6.6 11.4 12.7 4.7' fill='none' stroke='%23fffaf0' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"),
          linear-gradient(145deg, color-mix(in srgb, var(--aw-book-brass, #8b6935) 88%, #c49a52), var(--aw-book-brass, #7a5828)) !important;
        background-repeat: no-repeat, no-repeat !important;
        background-position: center, center !important;
        background-size: 13px 13px, 100% 100% !important;
        border-color: color-mix(in srgb, var(--aw-book-brass, #7a5828) 92%, #4a3314) !important;
        box-shadow: 0 1px 3px rgba(60, 42, 18, 0.24), inset 0 1px 0 rgba(255, 245, 220, 0.28);
      }
      #__aw_codex_modal__ .aw-cov-clause input[type="checkbox"]:checked::after,
      .aw-cov-clause input[type="checkbox"]:checked::after {
        transform: translateY(-1px) rotate(-45deg) scale(0);
      }
      #__aw_codex_modal__ [data-aw-cov-act="sign"]:not(:disabled):not(.aw-btn--disabled),
      .aw-covenant-scroll [data-aw-cov-act="sign"]:not(:disabled):not(.aw-btn--disabled) {
        opacity: 1 !important; filter: none !important; transition: transform 0.14s ease, box-shadow 0.14s ease !important;
        background: linear-gradient(145deg, color-mix(in srgb, var(--aw-book-brass, #8b6935) 90%, #c49a52), var(--aw-book-brass, #7a5828)) !important;
        color: #fffaf0 !important;
        border-color: color-mix(in srgb, var(--aw-book-brass, #7a5828) 92%, #4a3314) !important;
        box-shadow: 0 2px 8px rgba(70, 48, 20, 0.24), inset 0 1px 0 rgba(255, 246, 224, 0.28);
      }
      .aw-cov-actions {
        display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 6px; flex-wrap: wrap;
      }
      .aw-cov-tip {
        margin-top: 6px; padding: 4px 7px; border-radius: 6px;
        font-size: calc(10.3px * var(--aw-font-scale, 1)); line-height: 1.42; text-align: right;
        color: var(--theme-text-muted, #7d6b56);
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 45%, transparent);
        opacity: 0.92;
      }
      .aw-dev-topbar {
        position: relative; z-index: 9; flex-shrink: 0; display: flex; flex-direction: column; gap: 6px;
        padding: 7px 12px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        background: var(--aw-book-page-bg);
      }
      .aw-dev-domain-tabs { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
      .aw-dev-json-bar { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: 6px 28px; }
      .aw-dev-load-group { grid-column: 1; display: inline-flex; align-items: center; gap: 5px; width: 100%; min-width: 0; }
      .aw-dev-json-actions { grid-column: 2; display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; min-width: 0; }
      .aw-dev-load-search-wrap { position: relative; display: inline-flex; align-items: center; flex: 1 1 180px; min-width: 140px; }
      .aw-dev-load-search { flex: 1 1 auto; margin-left: 0; width: 100%; min-width: 0; box-sizing: border-box; padding: 4px 22px 4px 9px; border-radius: 6px; font-size: calc(11px * var(--aw-font-scale, 1)); }
      .aw-dev-load-clear {
        position: absolute; right: 4px; width: 16px; height: 16px; border: none; background: transparent;
        color: var(--theme-text-muted, #7d6b56); cursor: pointer; font-size: 13px; line-height: 1; padding: 0;
        border-radius: 999px; display: inline-flex; align-items: center; justify-content: center;
      }
      .aw-dev-load-clear:hover {
        color: var(--theme-primary-bg);
        background: color-mix(in srgb, var(--theme-primary-bg) 12%, transparent);
      }
      .aw-dev-load-sel { flex: 1 1 170px; min-width: 140px; max-width: 280px; width: auto; }
      .aw-dev-import-panel {
        display: flex; flex-direction: column; gap: 5px;
        padding: 7px 8px; border-radius: 7px;
        border: 1px dashed color-mix(in srgb, var(--theme-primary-bg) 45%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fffaf0) 88%, transparent);
      }
      .aw-dev-wrap { flex: 1; min-height: 0; overflow: hidden; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
      .aw-dev-form { min-height: 0; min-width: 0; overflow-y: auto; overscroll-behavior: contain; padding: 12px 18px 16px 14px; display: flex; flex-direction: column; gap: 7px; }
      .aw-dev-preview { min-height: 0; min-width: 0; overflow-y: auto; overscroll-behavior: contain; padding: 12px 14px 16px 18px; display: flex; flex-direction: column; gap: 8px; }
      .aw-dev-form > *, .aw-dev-preview > * { flex-shrink: 0; min-width: 0; }
      .aw-dev-preview .aw-phenology-track { height: 84px; }
      .aw-dev-row { display: flex; flex-direction: column; gap: 3px; flex-wrap: wrap; min-width: 0; }
      .aw-dev-row label { font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-text-secondary, #5c4935); }
      .aw-dev-inp, .aw-dev-sel, .aw-dev-ta,
      .aw-dev-input, .aw-dev-select, .aw-dev-textarea {
        width: 100%; box-sizing: border-box; padding: 4px 7px; border-radius: 6px; font: inherit; font-size: calc(11px * var(--aw-font-scale, 1));
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 48%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 80%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dev-ta { min-height: 52px; resize: vertical; line-height: 1.5; }
      .aw-dev-textarea { min-height: 46px; resize: vertical; line-height: 1.5; }
      .aw-dev-raw {
        white-space: pre-wrap; font-family: "Consolas", "Noto Sans SC", monospace; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.5;
        padding: 7px 9px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
      }
      .aw-dev-rule-box {
        padding: 6px 8px; border-radius: 7px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
      }
      .aw-dev-rule-box > summary {
        cursor: pointer; font-size: calc(11px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-primary-bg);
        user-select: none;
      }
      .aw-dev-rule-body { margin-top: 6px; display: flex; flex-direction: column; gap: 6px; }
      .aw-dev-range-grid { display: flex; flex-direction: column; gap: 4px; }
      .aw-dev-range-row {
        display: grid; grid-template-columns: minmax(140px, max-content) minmax(44px, 1fr) minmax(44px, 1fr); align-items: center; gap: 6px;
        font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--theme-text-secondary, #5c4935);
      }
      .aw-dev-range-row > label, .aw-dev-range-row > span { white-space: nowrap; }
      .aw-dev-range-row--pheno {
        grid-template-columns: minmax(108px, 1.15fr) 56px minmax(48px, 1fr) minmax(48px, 1fr) 56px; gap: 5px;
      }
      .aw-dev-range-row--pheno.is-disabled { opacity: 0.72; }
      .aw-dev-gate-chk {
        display: inline-flex; align-items: center; gap: 4px; cursor: pointer; font-weight: 600;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .aw-dev-gate-chk input { margin: 0; flex-shrink: 0; accent-color: var(--theme-primary-bg); }
      .aw-dev-range-num {
        width: 100%; min-width: 48px; box-sizing: border-box; padding: 2px 5px; border-radius: 5px; font: inherit; font-size: calc(10.5px * var(--aw-font-scale, 1)); text-align: center;
        font-variant-numeric: tabular-nums; -moz-appearance: textfield;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 48%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 82%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dev-range-num::-webkit-inner-spin-button,
      .aw-dev-range-num::-webkit-outer-spin-button {
        -webkit-appearance: none; margin: 0;
      }
      .aw-dev-heatmap {
        padding: 7px 9px; border-radius: 7px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.07)) 65%, transparent);
      }
      .aw-hm-head, .aw-hm-row {
        display: grid; grid-template-columns: minmax(76px, 1.2fr) repeat(4, minmax(36px, 1fr));
        gap: 3px; align-items: center; font-size: calc(10px * var(--aw-font-scale, 1));
      }
      .aw-hm-head {
        font-weight: 700; text-align: center; padding-bottom: 3px;
        color: var(--theme-text-muted, #7d6b56);
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-hm-head span:first-child { text-align: left; }
      .aw-hm-grid { display: flex; flex-direction: column; gap: 2px; margin-top: 3px; }
      .aw-hm-reg { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--theme-text-primary, #2b2015); }
      .aw-hm-cell {
        text-align: center; padding: 1px 3px; border-radius: 4px;
        background: rgba(139, 58, 43, var(--aw-hm-a, 0.04));
        color: var(--theme-text-muted, #7d6b56);
      }
      .aw-hm-cell--mid { color: var(--theme-text-primary, #2b2015); font-weight: 600; }
      .aw-hm-cell--hi { color: #fffaf0; font-weight: 700; }
      .aw-dev-kv-row { display: grid; grid-template-columns: 0.75fr 1.4fr auto; gap: 4px; align-items: center; }
      .aw-dev-mfield-row { display: grid; grid-template-columns: minmax(76px, 0.9fr) 68px minmax(0, 1.3fr) auto; gap: 4px; align-items: center; }
      .aw-dev-sig-group { display: flex; flex-direction: column; gap: 4px; padding: 5px 7px; border-radius: 6px; border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent); }
      .aw-dev-sig-group-title { font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-primary-bg); }
      .aw-dev-journal-sim { display: grid; grid-template-columns: minmax(120px, 0.85fr) minmax(0, 1.35fr); gap: 8px; align-items: start; }
      @media (max-width: 759px) {
        .aw-dev-mfield-row { grid-template-columns: 1fr 1fr; }
        .aw-dev-journal-sim { grid-template-columns: 1fr; }
      }
      .aw-dev-preview-kv { display: flex; flex-direction: column; gap: 4px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.5; margin-top: 5px; }
      .aw-dev-mini-ul { margin: 2px 0 0; padding-left: 16px; }
      .aw-dev-mini-ul li { margin-bottom: 2px; }
      .aw-dev-masked {
        display: inline-block; padding: 0 5px; border-radius: 4px; font-family: Consolas, monospace; font-size: calc(10.5px * var(--aw-font-scale, 1));
        background: rgba(24, 24, 27, 0.14); color: var(--theme-text-muted, #7d6b56);
      }
      .aw-dev-sim-box {
        display: flex; flex-direction: column; gap: 4px; padding: 7px 9px; border-radius: 7px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
      }
      .aw-dev-sim-row { display: grid; grid-template-columns: 64px minmax(0, 1fr) 54px; align-items: center; gap: 6px; font-size: calc(10.5px * var(--aw-font-scale, 1)); }
      .aw-dev-sim-val { text-align: right; color: var(--theme-primary-bg); }
      .aw-dev-active-badge {
        display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
        font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.14)) 75%, transparent);
        color: var(--theme-text-muted, #7d6b56);
      }
      .aw-dev-active-badge.is-active {
        background: rgba(22, 163, 74, 0.15); border-color: rgba(22, 163, 74, 0.45); color: #15803d;
      }
      .aw-dev-guard-card {
        padding: 8px 10px; border-radius: 8px; font-size: calc(10.5px * var(--aw-font-scale, 1)); line-height: 1.55;
        border: 1px solid rgba(217, 119, 6, 0.45);
        background: rgba(217, 119, 6, 0.09);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dev-export-box { display: flex; flex-direction: column; gap: 4px; }
      .aw-dev-json-ta { min-height: 92px; font-family: Consolas, "Noto Sans SC", monospace; font-size: calc(10px * var(--aw-font-scale, 1)); }
      .aw-schema-form { display: flex; flex-direction: column; gap: 6px; }
      .aw-sf-row { display: flex; flex-direction: column; gap: 3px; }
      .aw-sf-label { font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-text-secondary, #5c4935); }
      .aw-sf-req { color: #dc2626; margin-left: 2px; }
      .aw-sf-chips { display: flex; flex-wrap: wrap; gap: 4px; }
      .aw-sf-range-pair { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 6px; }
      @media (max-width: 759px) {
        .aw-dev-wrap { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; overflow: visible; }
        .aw-dev-form, .aw-dev-preview { overflow: visible; height: auto; padding: 10px 12px; }
        .aw-dev-json-bar { grid-template-columns: minmax(0, 1fr); }
        .aw-dev-load-group { grid-column: 1; width: 100%; flex-wrap: wrap; }
        .aw-dev-json-actions { grid-column: 1; justify-content: flex-start; }
        .aw-dev-load-search-wrap { flex: 1 1 180px; min-width: 140px; }
        .aw-dev-load-sel { flex: 1 1 170px; min-width: 140px; max-width: 100%; }
        .aw-dev-range-row--pheno { grid-template-columns: minmax(94px, 1.1fr) 52px 1fr 1fr 52px; gap: 4px; }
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
        opacity: 0; transform: translateY(8px);
        transition: opacity 0.85s ease, transform 0.85s ease;
      }
      #__aw_codex_modal__:not([data-aw-no-shadows="1"]) .aw-curtain-msg {
        text-shadow: 0 2px 14px rgba(217, 155, 48, 0.35);
      }
      .aw-curtain-stage--open .aw-curtain-msg { opacity: 1; transform: translateY(0); }
      .aw-curtain-skip { margin-top: 14px; font-size: calc(10.5px * var(--aw-font-scale, 1)); color: rgba(248, 236, 212, 0.62); cursor: pointer; }
  `;
}

module.exports = { getAwStudioCss };
