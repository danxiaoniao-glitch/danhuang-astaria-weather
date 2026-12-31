function getXsmInspectorCss() {
  const bookScope = '#__aw_codex_modal__[data-aw-book-view="xsm"]';
  const scope = `${bookScope} .aw-xsm-inspector`;
  return `
    ${bookScope} .aw-book-case :is(.aw-codex-filters,.aw-book-spine-line,.aw-book-mobile-bar,.aw-book-drawer-scrim) {
      display: none !important;
    }
    ${bookScope} .aw-book-spread > [data-aw-codex-body="1"] {
      display: block; grid-column: 1 / -1; grid-row: 1 / -1; min-width: 0; min-height: 0; height: 100%; overflow: hidden;
    }
    ${scope} {
      box-sizing: border-box; width: 100%; height: 100%; min-height: 0;
      padding: 12px clamp(10px, 3%, 32px) 22px; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; overflow-anchor: none;
      scrollbar-width: thin; scrollbar-color: var(--aw-book-brass) transparent;
      color: var(--aw-book-ink); font-size: calc(13px * var(--aw-font-scale, 1)); line-height: 1.7;
      font-variant-numeric: tabular-nums; overflow-wrap: anywhere; white-space: normal; text-align: left;
    }
    ${scope} > * { max-width: 68em; margin-inline: auto; }
    ${scope} .aw-xsm-heading {
      display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
      padding-bottom: 6px; border-bottom: 3px double var(--aw-book-line);
    }
    ${scope} .aw-xsm-heading strong, ${scope} [data-aw-xsm-stage] > summary {
      font: 700 1.14em/1.6 "Noto Serif SC", "Microsoft YaHei", serif;
    }
    ${scope} .aw-xsm-heading span, ${scope} summary small {
      color: var(--aw-book-muted); font-weight: 400; font-size: calc(12px * var(--aw-font-scale, 1)); line-height: 1.5;
    }
    ${scope} details, ${scope} details > summary {
      padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; color: var(--aw-book-ink);
    }
    ${scope} [data-aw-xsm-stage] { margin-block: 0; border-bottom: 1px dotted var(--aw-book-line); }
    ${scope} [data-aw-xsm-section] { margin: 0 0 4px 5px; padding-left: 10px; border-left: 2px solid var(--aw-book-brass); }
    ${scope} details > summary {
      display: flex; align-items: center; gap: 8px; min-height: 36px; margin: 0; cursor: pointer;
      font-weight: 600; list-style: none; white-space: normal; text-shadow: none;
    }
    ${scope} [data-aw-xsm-stage] > summary { min-height: 44px; }
    ${scope} summary b { flex: 0 0 3.6em; }
    ${scope} summary small { margin-left: auto; white-space: nowrap; }
    ${scope} summary::-webkit-details-marker, ${scope} summary::marker { display: none; content: ''; }
    ${scope} summary::after {
      content: ''; flex: none; width: 6px; height: 6px; margin: 0 6px 0 auto;
      border: solid currentColor; border-width: 0 1px 1px 0; transform: rotate(-45deg);
    }
    ${scope} [data-aw-xsm-stage] > summary::after { margin-left: 3px; }
    ${scope} details[open] > summary::after { transform: rotate(45deg); }
    ${scope} summary:hover { background: color-mix(in srgb, var(--aw-book-brass) 9%, transparent); }
    ${scope}:focus-visible, ${scope} summary:focus-visible { outline: 2px solid var(--aw-book-brass); outline-offset: -2px; }
    ${scope} details:not([open]) > :not(summary) { display: none !important; }
    ${scope} dl { display: block; margin: 0; padding: 0 0 4px; }
    ${scope} dl > div {
      display: grid; grid-template-columns: minmax(0, min(33%, 13em)) minmax(0, 1fr); column-gap: 12px;
      padding: 4px 0; border-top: 1px dotted var(--aw-book-line);
    }
    ${scope} dt, ${scope} dd { margin: 0; padding: 0; font: inherit; color: inherit; }
    ${scope} dt { color: var(--aw-book-muted); }
  `;
}

module.exports = { getXsmInspectorCss };
