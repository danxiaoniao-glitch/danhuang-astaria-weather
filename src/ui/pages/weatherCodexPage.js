// Manual discovery stays in the domain adapter: data-aw-weather-manual-record="1"
// toggles 手动补录图鉴 / 撤回手动补录 without touching the reversible next-turn cue queue.
const { createWeatherCodexPageDefinition } = require('../units/weatherCodexAdapter');
const { createCodexPageRegistry } = require('../registry/codexPageRegistry');

function createWeatherCodexPage(ctx) {
  const page = createWeatherCodexPageDefinition(ctx);
  let fallbackRegistry = null;
  page.render = (liveCtx, shell, pageState, extraOpts) => {
    const renderCtx = liveCtx || ctx || {};
    let registry = renderCtx.pageRegistry;
    if (!registry) {
      fallbackRegistry = fallbackRegistry || createCodexPageRegistry(renderCtx);
      registry = fallbackRegistry;
      registry.registerPage(page);
    }
    return registry.renderUnitsPage(page.id, shell, pageState, extraOpts);
  };
  return page;
}

module.exports = {
  createWeatherCodexPage
};
