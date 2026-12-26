const test = require('node:test');
const assert = require('node:assert/strict');
const { worldbook, worldbookHost, scanFixtureCatalog } = require('./pack5in1_turn_fixture');
const { createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createPhenologyExtensions } = require('../src/phenology');
const { createWeatherDomain } = require('../src/engine');
const { createBookDomain } = require('../src/bookPool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');

test('real book shelf and read DTOs disclose only floor-authorized covers, never inject them', async () => {
  const vars = { astaria_weather_seed: 'cover', stat_data: { 世界: { 地点: '索伦蒂斯王城', 时间: '489年5月5日 12:00' }, 主角: { 背包: [] } } };
  const messages = [{ role: 'user', message: '看看书店。' }, { role: 'assistant', message: '门开了。' }];
  const host = { ...worldbookHost(worldbook), getLastMessageId: () => messages.length - 1, getChatMessages: () => messages,
    getVariables: opts => opts.type === 'chat' ? vars : {}, insertOrAssignVariables: patch => Object.assign(vars, patch) };
  const domains = createDomainRegistry();
  domains.registerDomain(createWeatherDomain());
  domains.registerDomain(createBookDomain());
  await scanFixtureCatalog(host, domains);
  const storage = { getItem: () => null, setItem: () => true };
  const chatVars = createChatVarVault(host);
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry(domains);
  const runtime = createTurnRuntime({ h: chatVars.host, STATE: { creature: { entries: [] }, catalog: domains.getCatalog('weather'), lastScanAt: Date.now() },
    chatVars, domains, pools, injection, coordinator: createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens }),
    prefsStore: createSharedPrefsStore(createUiLayoutVault(storage), {}), readers: createHostReaders(chatVars.host),
    phenologyExtensions: createPhenologyExtensions(), environmentExtensions: createEnvironmentExtensionRegistry(), isActive: () => true, deferRuntimeAttachment: true });
  const { codex } = runtime.astariaApi;
  await runtime.syncLatest(false);
  const shelf = codex.getFloorBookShelf(1);
  const item = shelf.items.find(row => shelf.readEligibleIds.includes(row.id));
  assert.ok(item);
  assert.equal(item.imageUrl, '');
  const entry = domains.getCatalog('book').byId[item.id];
  assert.match(entry.imageUrl, /^https?:\/\//);
  vars.stat_data.主角.背包 = [entry.name];
  messages.push({ role: 'user', message: `购买《${entry.name}》。` }, { role: 'assistant', message: `已翻开。<world_book_read>${entry.name}</world_book_read>` });
  await runtime.syncLatest(false);
  const read = codex.resolveFloorBookReadItems(3, [entry.name]);
  assert.equal(read[0].imageUrl, entry.imageUrl);
  assert.ok(Object.isFrozen(read[0]));
  assert.equal(codex.resolveFloorBookReadItems(1, [entry.name])[0].imageUrl, '');
  assert.equal(codex.getFloorBookShelf(1).items.find(row => row.id === entry.id).imageUrl, '');
  for (const [key, slot] of Object.entries(vars)) if (key.includes('inject')) assert.ok(!slot.text?.includes(entry.imageUrl));
});
