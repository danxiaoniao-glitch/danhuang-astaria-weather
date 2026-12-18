const { worldbook, worldbookHost, scanFixtureCatalog } = require('./pack5in1_turn_fixture');
const { createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const expansion = Object.values(require('../docs/命定拓展-魔兽拓展_已配图.json').entries);

async function ecologyWire({ books = [...worldbook, ...expansion], seed = 'v51', location = '索伦蒂斯王城', message = '出发。', time = '489年5月5日 12:00' } = {}) {
  const vars = { astaria_weather_seed: seed, stat_data: { 世界: { 地点: location, 时间: time } } };
  const messages = [{ role: 'user', message }, { role: 'assistant', message: '风吹过。' }];
  const host = { ...worldbookHost(books), getLastMessageId: () => messages.length - 1,
    getChatMessages: () => messages, getVariables: opts => opts.type === 'chat' ? vars : {},
    insertOrAssignVariables: patch => Object.assign(vars, patch) };
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const chatVars = createChatVarVault(host);
  const domains = createDomainRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  for (const spec of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions), createMaterialDomain()]) domains.registerDomain(spec);
  await scanFixtureCatalog(host, domains);
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry();
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = { creature: { entries: domains.getCatalog('creature').all }, catalog: domains.getCatalog('weather'),
    lastScanAt: Date.now(), lastSnapshot: null, bridgeResult: { ok: false, reason: 'no_api' } };
  const runtime = createTurnRuntime({ h: chatVars.host, STATE, chatVars, domains, pools, injection, coordinator, prefsStore,
    readers: createHostReaders(chatVars.host), environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions, isActive: () => true });
  await runtime.syncLatest(false);
  return { runtime, vars, domains, messages, api: runtime.astariaApi };
}
module.exports = { ecologyWire };
