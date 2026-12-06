// Manual discovery stays in the domain adapter: data-aw-weather-manual-record="1"
// toggles 手动补录图鉴 / 撤回手动补录 without touching the reversible next-turn cue queue.
const { createWeatherCodexPageDefinition } = require('./weatherCodexAdapter');
const { bindDeclarativePageRender } = require('../registry/codexPageRegistry');

function createWeatherCodexPage(ctx) {
  return bindDeclarativePageRender(createWeatherCodexPageDefinition(ctx), ctx);
}

module.exports = {
  createWeatherCodexPage
};
