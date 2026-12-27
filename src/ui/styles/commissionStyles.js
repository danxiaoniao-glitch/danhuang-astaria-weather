// Stylesheet for Bookmark Hang-Tag Production Commission anchors & Top-Portal floating popover.

const { Z_LAYER } = require('../host/domUtils');

function getAwCommissionCss() {
  const NARROW_MODAL = '#__aw_codex_modal__[data-aw-narrow="1"]';
  return `
      /* === Desktop Spine-Midline Bookmark Hang-Tag (inside .aw-book-spread, never inside .aw-book-spine-line) === */
      #__aw_codex_modal__ .aw-commission-spine-tag {
        position: absolute;
        left: 50%;
        top: 0;
        transform: translateX(-50%);
        z-index: 15;
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 25px;
        padding: 0 10px 2px;
        margin: 0;
        border: 1px solid var(--aw-book-line, #c7ad82);
        border-top: 0;
        border-radius: 0 0 8px 8px;
        background: linear-gradient(180deg, color-mix(in srgb, var(--aw-book-page-deep, #eadcc3) 86%, var(--aw-book-brass-light, #d8bc86)), var(--aw-book-page-bg, #f6efe2));
        color: var(--aw-book-ink, #2b2015);
        font: 700 calc(11px * var(--aw-font-scale, 1))/1 "Noto Serif SC", "PingFang SC", "Microsoft YaHei", serif;
        letter-spacing: 0.03em;
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        box-shadow: 0 3px 10px rgba(40, 28, 16, 0.14), inset 0 -1px 0 rgba(255, 255, 255, 0.45);
        transition: transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease;
      }
      #__aw_codex_modal__ .aw-commission-spine-tag:hover {
        transform: translateX(-50%) translateY(1px);
        border-color: var(--aw-book-brass, #9a7338);
        box-shadow: 0 5px 14px rgba(40, 28, 16, 0.2);
      }
      #__aw_codex_modal__ .aw-commission-spine-tag.is-open,
      #__aw_codex_modal__ .aw-commission-spine-tag.has-accepted {
        border-color: var(--aw-book-brass, #9a7338);
        background: linear-gradient(180deg, color-mix(in srgb, var(--aw-book-brass-light, #d8bc86) 46%, var(--aw-book-page-deep, #eadcc3)), var(--aw-book-page-bg, #f6efe2));
      }
      #__aw_codex_modal__ .aw-commission-spine-tag[hidden],
      #__aw_codex_modal__ .aw-book-spread:has(.aw-covenant-wrap) .aw-commission-spine-tag {
        display: none !important;
      }
      #__aw_codex_modal__:not([data-aw-narrow="1"]) .aw-commission-head-btn {
        display: none !important;
      }

      .aw-comm-anchor-cnt {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 15px;
        height: 15px;
        padding: 0 4px;
        border-radius: 999px;
        font-size: calc(10px * var(--aw-font-scale, 1));
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        background: color-mix(in srgb, var(--aw-book-brass, #9a7338) 18%, transparent);
        color: var(--aw-book-ink, #2b2015);
      }
      .aw-comm-anchor-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: var(--aw-book-brass, #9a7338);
        flex-shrink: 0;
      }

      /* === Mobile Header Pre-Close Anchor (inside .aw-codex-head-actions immediately left of close x) === */
      @media (max-width: 759px) {
        #__aw_codex_modal__ .aw-commission-spine-tag {
          display: none !important;
        }
        #__aw_codex_modal__ .aw-codex-head .aw-commission-head-btn:not([hidden]) {
          display: inline-flex !important;
          align-items: center;
          gap: 3px;
          position: absolute;
          top: 4px;
          right: 33px;
          z-index: 4;
          height: 24px;
          padding: 0 7px;
          margin: 0;
          border-radius: 999px;
          border: 1px solid var(--aw-book-line, #c7ad82);
          background: color-mix(in srgb, var(--aw-book-page-deep, #eadcc3) 76%, var(--aw-book-page-bg, #f6efe2));
          color: var(--aw-book-ink, #2b2015);
          font-size: calc(11px * var(--aw-font-scale, 1));
          font-weight: 700;
          white-space: nowrap;
        }
        #__aw_codex_modal__ .aw-codex-head:has(.aw-commission-head-btn:not([hidden])) {
          padding-right: 98px;
        }
      }
      ${NARROW_MODAL} .aw-commission-spine-tag {
        display: none !important;
      }
      ${NARROW_MODAL} .aw-codex-head .aw-commission-head-btn:not([hidden]) {
        display: inline-flex !important;
        align-items: center;
        gap: 3px;
        position: absolute;
        top: 4px;
        right: 33px;
        z-index: 4;
        height: 24px;
        padding: 0 7px;
        margin: 0;
        border-radius: 999px;
        border: 1px solid var(--aw-book-line, #c7ad82);
        background: color-mix(in srgb, var(--aw-book-page-deep, #eadcc3) 76%, var(--aw-book-page-bg, #f6efe2));
        color: var(--aw-book-ink, #2b2015);
        font-size: calc(11px * var(--aw-font-scale, 1));
        font-weight: 700;
        white-space: nowrap;
      }
      ${NARROW_MODAL} .aw-codex-head:has(.aw-commission-head-btn:not([hidden])) {
        padding-right: 98px;
      }
      #__aw_codex_modal__ .aw-commission-head-btn[hidden] {
        display: none !important;
      }

      /* === Top-Portal Commission Hang-Tag Popover === */
      #__aw_commission_popover__, #__aw_commission_popover__ * {
        box-sizing: border-box;
        text-shadow: none;
      }
      #__aw_commission_popover__ {
        --aw-book-page-bg: #f6efe2;
        --aw-book-page-deep: #eadcc3;
        --aw-book-ink: #2b2015;
        --aw-book-muted: #6b563c;
        --aw-book-line: rgba(138, 108, 66, 0.34);
        --aw-book-brass: #9a7338;
        --aw-book-brass-light: #d8bc86;
        position: fixed;
        z-index: ${Z_LAYER.COMMISSION_POPOVER};
        display: none;
        flex-direction: column;
        width: 380px;
        max-width: calc(100vw - 16px);
        max-height: min(520px, calc(100dvh - 64px));
        border-radius: 10px;
        border: 1px solid var(--aw-book-brass, #9a7338);
        background:
          radial-gradient(circle at 0 0, rgba(154, 115, 56, 0.08), transparent 45%),
          var(--aw-book-page-bg, #f6efe2);
        color: var(--aw-book-ink, #2b2015);
        font-family: var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif);
        box-shadow: 0 16px 40px rgba(24, 16, 8, 0.32), inset 0 0 0 1px rgba(255, 255, 255, 0.55);
        overflow: hidden;
        pointer-events: auto;
      }
      #__aw_commission_popover__[data-aw-book-theme="archive"] {
        --aw-book-page-bg: #f2f4f7;
        --aw-book-page-deep: #e3e8ef;
        --aw-book-ink: #1e293b;
        --aw-book-muted: #526277;
        --aw-book-line: rgba(100, 116, 139, 0.32);
        --aw-book-brass: #476788;
        --aw-book-brass-light: #94afc9;
      }
      #__aw_commission_popover__[data-aw-book-theme="minimal"] {
        --aw-book-page-bg: #faf9f6;
        --aw-book-page-deep: #efede8;
        --aw-book-ink: #22201c;
        --aw-book-muted: #666055;
        --aw-book-line: rgba(120, 113, 102, 0.28);
        --aw-book-brass: #786a52;
        --aw-book-brass-light: #b8ab96;
      }

      #__aw_commission_popover__ .aw-comm-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 11px 8px;
        border-bottom: 2px double var(--aw-book-line);
        background: color-mix(in srgb, var(--aw-book-page-deep) 68%, var(--aw-book-page-bg));
      }
      #__aw_commission_popover__ .aw-comm-head-title {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
      }
      #__aw_commission_popover__ .aw-comm-head-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        border-radius: 7px;
        border: 1px solid var(--aw-book-line);
        background: color-mix(in srgb, var(--aw-book-brass) 12%, var(--aw-book-page-bg));
        color: var(--aw-book-brass);
        flex-shrink: 0;
      }
      #__aw_commission_popover__ .aw-comm-title-text {
        font: 700 13px/1.25 "Noto Serif SC", "Microsoft YaHei", serif;
        color: var(--aw-book-ink);
      }
      #__aw_commission_popover__ .aw-comm-subtitle-text {
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        color: var(--aw-book-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #__aw_commission_popover__ .aw-comm-head-ctrl {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      #__aw_commission_popover__ .aw-comm-refresh-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 25px;
        padding: 0 8px;
        border-radius: 999px;
        border: 1px solid var(--aw-book-line);
        background: var(--aw-book-page-bg);
        color: var(--aw-book-ink);
        font-size: calc(11px * var(--aw-font-scale, 1));
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      #__aw_commission_popover__ .aw-comm-refresh-btn.is-pending {
        border-color: var(--aw-book-brass);
        background: color-mix(in srgb, var(--aw-book-brass) 18%, var(--aw-book-page-bg));
        color: var(--aw-book-ink);
      }
      #__aw_commission_popover__ .aw-comm-close-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 25px;
        height: 25px;
        padding: 0;
        border-radius: 6px;
        border: 1px solid var(--aw-book-line);
        background: transparent;
        color: var(--aw-book-muted);
        cursor: pointer;
      }
      #__aw_commission_popover__ .aw-comm-close-btn:hover {
        color: var(--aw-book-ink);
        border-color: var(--aw-book-brass);
      }

      #__aw_commission_popover__ .aw-comm-toolbar {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 5px 11px;
        border-bottom: 1px dashed var(--aw-book-line);
        background: color-mix(in srgb, var(--aw-book-page-deep) 30%, var(--aw-book-page-bg));
        font-size: calc(11px * var(--aw-font-scale, 1));
        color: var(--aw-book-muted);
      }
      #__aw_commission_popover__ .aw-comm-stepper {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        border: 1px solid var(--aw-book-line);
        border-radius: 6px;
        padding: 1px 2px;
        background: var(--aw-book-page-bg);
      }
      #__aw_commission_popover__ .aw-comm-step-btn {
        width: 19px;
        height: 18px;
        padding: 0;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: var(--aw-book-ink);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      #__aw_commission_popover__ .aw-comm-step-btn:disabled {
        opacity: 0.36;
        cursor: default;
      }
      #__aw_commission_popover__ .aw-comm-step-val {
        min-width: 16px;
        text-align: center;
        font-weight: 700;
        color: var(--aw-book-ink);
        font-variant-numeric: tabular-nums;
      }
      #__aw_commission_popover__ .aw-comm-toolbar-hint {
        margin-left: auto;
        font-size: calc(10px * var(--aw-font-scale, 1));
        opacity: 0.82;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      #__aw_commission_popover__ .aw-comm-body {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        overflow-x: hidden;
        padding: 9px 10px 11px;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      #__aw_commission_popover__ .aw-comm-sec {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      #__aw_commission_popover__ .aw-comm-sec-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: calc(11px * var(--aw-font-scale, 1));
        font-weight: 700;
        color: var(--aw-book-muted);
        padding: 0 2px;
      }
      #__aw_commission_popover__ .aw-comm-sec-cnt {
        font-variant-numeric: tabular-nums;
        font-size: calc(10.5px * var(--aw-font-scale, 1));
      }
      #__aw_commission_popover__ .aw-comm-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      #__aw_commission_popover__ .aw-comm-card {
        border: 1px solid var(--aw-book-line);
        border-radius: 8px;
        background: color-mix(in srgb, var(--aw-book-page-bg) 88%, #ffffff);
        overflow: hidden;
      }
      #__aw_commission_popover__ .aw-comm-card--accepted {
        border-color: var(--aw-book-brass);
        background: color-mix(in srgb, var(--aw-book-brass-light) 16%, var(--aw-book-page-bg));
      }
      #__aw_commission_popover__ .aw-comm-card-head {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 9px;
        border: 0;
        background: transparent;
        color: inherit;
        text-align: left;
        cursor: pointer;
      }
      #__aw_commission_popover__ .aw-comm-trade-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        border-radius: 6px;
        border: 1px solid var(--aw-book-line);
        background: color-mix(in srgb, var(--aw-book-page-deep) 64%, var(--aw-book-page-bg));
        color: var(--aw-book-brass);
        flex-shrink: 0;
      }
      #__aw_commission_popover__ .aw-comm-card-main {
        flex: 1 1 auto;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      #__aw_commission_popover__ .aw-comm-card-title-row {
        display: flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
      }
      #__aw_commission_popover__ .aw-comm-card-title {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--aw-book-ink);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #__aw_commission_popover__ .aw-comm-card-sub {
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        color: var(--aw-book-muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #__aw_commission_popover__ .aw-comm-card-chev {
        color: var(--aw-book-muted);
        flex-shrink: 0;
        display: inline-flex;
        transition: transform 140ms ease;
      }
      #__aw_commission_popover__ .aw-comm-card.is-expanded .aw-comm-card-chev {
        transform: rotate(180deg);
      }
      #__aw_commission_popover__ .aw-comm-pill {
        display: inline-flex;
        align-items: center;
        padding: 1px 6px;
        border-radius: 999px;
        border: 1px solid var(--aw-book-line);
        background: color-mix(in srgb, var(--aw-book-page-deep) 70%, var(--aw-book-page-bg));
        color: var(--aw-book-muted);
        font-size: calc(10px * var(--aw-font-scale, 1));
        font-weight: 700;
        flex-shrink: 0;
      }

      #__aw_commission_popover__ .aw-comm-card-body {
        padding: 0 10px 9px;
        border-top: 1px dashed var(--aw-book-line);
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      #__aw_commission_popover__ .aw-comm-summary {
        margin-top: 7px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--aw-book-ink);
        overflow-wrap: anywhere;
      }
      #__aw_commission_popover__ .aw-comm-mats-wrap {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      #__aw_commission_popover__ .aw-comm-mats-lbl {
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        font-weight: 700;
        color: var(--aw-book-muted);
      }
      #__aw_commission_popover__ .aw-comm-mats-list {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      #__aw_commission_popover__ .aw-comm-mat-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 7px;
        border-radius: 6px;
        border: 1px solid var(--aw-book-line);
        background: var(--aw-book-page-bg);
        color: var(--aw-book-ink);
        font-size: calc(11px * var(--aw-font-scale, 1));
        font-weight: 600;
        cursor: pointer;
        max-width: 100%;
      }
      #__aw_commission_popover__ .aw-comm-mat-chip.is-active,
      #__aw_commission_popover__ .aw-comm-mat-chip:hover {
        border-color: var(--aw-book-brass);
        background: color-mix(in srgb, var(--aw-book-brass) 14%, var(--aw-book-page-bg));
      }
      #__aw_commission_popover__ .aw-comm-mat-preview {
        margin-top: 2px;
        padding: 6px 8px;
        border-radius: 6px;
        border: 1px solid var(--aw-book-line);
        background: color-mix(in srgb, var(--aw-book-page-deep) 56%, var(--aw-book-page-bg));
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      #__aw_commission_popover__ .aw-comm-mat-preview-head {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        font-size: calc(11px * var(--aw-font-scale, 1));
      }
      #__aw_commission_popover__ .aw-comm-link-btn {
        margin-left: auto;
        padding: 1px 6px;
        border-radius: 5px;
        border: 1px solid var(--aw-book-brass);
        background: transparent;
        color: var(--aw-book-brass);
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        font-weight: 700;
        cursor: pointer;
      }
      #__aw_commission_popover__ .aw-comm-mat-preview-body {
        font-size: calc(11px * var(--aw-font-scale, 1));
        line-height: 1.45;
        color: var(--aw-book-ink);
        overflow-wrap: anywhere;
      }

      #__aw_commission_popover__ .aw-comm-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        margin-top: 2px;
      }
      #__aw_commission_popover__ .aw-comm-btn {
        height: 25px;
        padding: 0 11px;
        border-radius: 6px;
        font-size: calc(11px * var(--aw-font-scale, 1));
        font-weight: 700;
        cursor: pointer;
      }
      #__aw_commission_popover__ .aw-comm-btn--primary {
        border: 1px solid var(--aw-book-brass);
        background: color-mix(in srgb, var(--aw-book-brass) 22%, var(--aw-book-page-deep));
        color: var(--aw-book-ink);
      }
      #__aw_commission_popover__ .aw-comm-btn--primary:hover {
        background: color-mix(in srgb, var(--aw-book-brass) 32%, var(--aw-book-page-deep));
      }
      #__aw_commission_popover__ .aw-comm-btn--ghost {
        border: 1px solid var(--aw-book-line);
        background: transparent;
        color: var(--aw-book-muted);
      }
      #__aw_commission_popover__ .aw-comm-btn--ghost:hover {
        color: var(--aw-book-ink);
        border-color: var(--aw-book-brass);
      }

      #__aw_commission_popover__ .aw-comm-empty {
        padding: 18px 12px;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        color: var(--aw-book-muted);
      }
      #__aw_commission_popover__ .aw-comm-empty-icon {
        color: var(--aw-book-brass);
        opacity: 0.85;
      }
      #__aw_commission_popover__ .aw-comm-empty-title {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--aw-book-ink);
      }
      #__aw_commission_popover__ .aw-comm-empty-desc {
        font-size: calc(11px * var(--aw-font-scale, 1));
        line-height: 1.5;
        max-width: 310px;
      }
  `;
}

module.exports = {
  getAwCommissionCss
};
