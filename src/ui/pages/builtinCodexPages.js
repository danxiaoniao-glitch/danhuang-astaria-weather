const { createWeatherCodexPage } = require('./weatherCodexPage');
const { createCreatureCodexPage } = require('./creatureCodexPage');
const { createMaterialCodexPage } = require('./materialCodexPage');
const { createPhenologyCodexPage } = require('./phenologyCodexPage');
const { createBookCodexPage } = require('./bookCodexPage');
const { createCommissionCodexPage } = require('./commissionCodexPage');
const { createMasterControlCodexPage } = require('./masterControlCodexPage');

function registerBuiltinCodexPages(ctx, registry) {
  const pages = [
    createWeatherCodexPage(ctx),
    createCreatureCodexPage(ctx),
    createPhenologyCodexPage(ctx),
    createMaterialCodexPage(ctx),
    createBookCodexPage(ctx),
    createCommissionCodexPage(ctx),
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
