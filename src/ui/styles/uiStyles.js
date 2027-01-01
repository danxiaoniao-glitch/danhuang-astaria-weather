// Stylesheet registry aggregator for Map Overlay, Weather Forecast, Codex & Unitized Workbench UI.
const { getAwBaseAndCommonCss } = require('./baseAndCommonStyles');
const { getAwMapHudCss } = require('./mapHudStyles');
const { getAwCodexCss } = require('./codexStyles');
const { getAwCodexPackHeroCss } = require('./codexPackHeroStyles');
const { getAwMasterFrequencyCss } = require('./masterFrequencyStyles');
const { getXsmInspectorCss } = require('./xsmInspectorStyles');
const { getAwTextFloatCss } = require('./textFloatStyles');
const { getAwMemoBookCss } = require('./memoStyles');

const STYLE_VER = 'xsm-inspector-v1' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');

function buildCombinedUiStylesheet() {
  return [
    getAwBaseAndCommonCss(),
    getAwMapHudCss(),
    getAwCodexCss(),
    getAwCodexPackHeroCss(),
    getXsmInspectorCss(),
    getAwMasterFrequencyCss(),
    getAwTextFloatCss(),
    getAwMemoBookCss()
  ].join('\n');
}

function ensureUiStyles(doc, host) {
  void host;
  if (!doc) return;
  const prev = doc.getElementById('__astaria_weather_css__');
  if (prev && prev.getAttribute && prev.getAttribute('data-aw-style-ver') === STYLE_VER) return;
  const st = prev || doc.createElement('style');
  st.id = '__astaria_weather_css__';
  if (typeof st.setAttribute === 'function') st.setAttribute('data-aw-style-ver', STYLE_VER);
  st.textContent = buildCombinedUiStylesheet();
  if (!prev) (doc.head || doc.documentElement || doc.body)?.appendChild?.(st);
}

module.exports = {
  buildCombinedUiStylesheet,
  ensureUiStyles
};
