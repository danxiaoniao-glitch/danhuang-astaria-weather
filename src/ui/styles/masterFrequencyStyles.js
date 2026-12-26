function getAwMasterFrequencyCss() {
  const S = '#__aw_codex_modal__ .aw-master-grid';
  return `
    ${S} .aw-mf-display { flex-direction: column; align-items: stretch; gap: 2px; }
    ${S} .aw-mf-presets { padding-bottom: 5px; }
    ${S} .aw-mf-line, ${S} .aw-mf-buttons {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 4px 8px; min-width: 0; color: var(--aw-book-ink);
    }
    ${S} .aw-mf-buttons { justify-content: flex-start; gap: 4px; margin-top: 5px; }
    ${S} .aw-mf-buttons .aw-chip { padding-inline: 7px; min-height: 24px; font-variant-numeric: tabular-nums; }
    ${S} .aw-mf-fold, ${S} .aw-mf-note, ${S} .aw-mf-status, ${S} .aw-mf-range {
      min-width: 0; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.7;
      color: var(--aw-book-ink); overflow-wrap: anywhere; font-variant-numeric: tabular-nums;
    }
    ${S} .aw-mf-note, ${S} .aw-mf-track .aw-mf-line > span { color: var(--aw-book-muted); }
    ${S} .aw-mf-status:empty { display: none; }
    ${S} .aw-mf-status { font-weight: 600; }
    ${S} [data-aw-master-card="advanced"] details > summary, ${S} .aw-mf-commission > summary {
      cursor: pointer; user-select: none; padding-block: 4px; color: var(--aw-book-ink);
      font: 600 calc(12px * var(--aw-font-scale, 1))/1.55 "Noto Serif SC", "Microsoft YaHei", serif;
      opacity: 1; overflow-wrap: anywhere;
    }
    ${S} [data-aw-master-card="advanced"] details > summary::marker, ${S} .aw-mf-commission > summary::marker { color: var(--aw-book-brass); }
    ${S} .aw-mf-fold > summary:hover { text-decoration: underline; text-underline-offset: 3px; }
    ${S} .aw-mf-fold:not([open]) > .aw-mf-paper { display: none; }
    ${S} .aw-mf-paper {
      margin: 4px 0 6px 4px; padding: 0 0 0 10px; border-left: 2px solid var(--aw-book-brass);
      background: transparent; min-width: 0;
    }
    ${S} .aw-mf-track, ${S} .aw-mf-material, ${S} .aw-mf-quota-fields {
      border-top: 1px dotted var(--aw-book-line); margin-top: 5px; padding-top: 5px;
    }
    ${S} .aw-mf-track strong, ${S} .aw-mf-commission strong {
      font: 700 calc(12px * var(--aw-font-scale, 1))/1.7 "Noto Serif SC", "Microsoft YaHei", serif;
    }
    ${S} [data-aw-frequency-reset] { margin-top: 6px; }
    ${S} .aw-mf-range {
      display: grid; grid-template-columns: minmax(0, 7em) minmax(52px, 1fr) 3.5em;
      align-items: center; gap: 6px; margin: 0; padding: 0; cursor: pointer;
    }
    ${S} .aw-mf-range output { text-align: right; font-weight: 600; color: var(--aw-book-ink); }
    ${S} .aw-mf-range input[type="range"] {
      appearance: auto; width: 100%; min-width: 0; height: 26px; margin: 0; padding: 0;
      border: none; box-shadow: none; background: transparent; accent-color: var(--aw-book-brass);
      cursor: pointer; touch-action: pan-y;
    }
    ${S} .aw-mf-range input:disabled { opacity: .55; cursor: default; }
    ${S} :is(.aw-mf-fold, .aw-mf-display, .aw-mf-presets) :is(input, button, summary):focus-visible {
      outline: 2px solid var(--aw-book-brass); outline-offset: 1px;
    }
    ${S} .aw-mf-quota-fields { display: grid; gap: 4px; margin-bottom: 6px; }
    ${S} .aw-mf-quota-fields input.aw-master-input { min-width: 0; max-width: 40%; }
    ${S} .aw-mf-commission { margin: 0 10px; border-bottom: 1px dotted var(--aw-book-line); padding-bottom: 4px; }
    ${S} .aw-mf-commission .aw-mf-paper { font-size: calc(12px * var(--aw-font-scale, 1)); }
    @media (pointer: coarse) {
      ${S} .aw-mf-range input[type="range"], ${S} .aw-mf-buttons .aw-chip { min-height: 32px; }
    }
  `;
}

module.exports = { getAwMasterFrequencyCss };
