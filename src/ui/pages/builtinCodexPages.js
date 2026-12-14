const { createWeatherCodexPage } = require('./weatherCodexPage');
const { createCreatureCodexPage, createMaterialCodexPage } = require('./creatureCodexPage');
const { createPhenologyCodexPage } = require('./phenologyCodexPage');
const { createBookCodexPage } = require('./bookCodexPage');
const { createMasterControlCodexPage } = require('./masterControlCodexPage');

function registerBuiltinCodexPages(ctx, registry) {
  const pages = [
    createWeatherCodexPage(ctx),
    createCreatureCodexPage(ctx),
    createPhenologyCodexPage(ctx),
    createMaterialCodexPage(ctx),
    createBookCodexPage(ctx),
    createMasterControlCodexPage(ctx)
  ];
  const registered = [];
  for (const page of pages) {
    if (!page || typeof page.id !== 'string') continue;
    const capabilities = Array.isArray(page.capabilities) && page.capabilities.length
      ? page.capabilities
      : ['codex', 'search', 'prewarm'];
    registry.registerPage({ ...page, capabilities });
    registered.push(page.id);
  }
  return Object.freeze(registered);
}

module.exports = { registerBuiltinCodexPages };
