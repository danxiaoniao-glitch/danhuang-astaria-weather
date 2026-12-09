const test = require('node:test');
const assert = require('node:assert/strict');
const { domainFrozenDto, createDomainRegistry } = require('../src/domainRegistry');
const { getLoreAuthorSource, rememberLoreAuthorSource } = require('../src/loreScanner');
const { createCreatureDomain } = require('../src/creaturePool');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnRuntime } = require('../src/turnCoordinator');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createPhenologyExtensions } = require('../src/phenology');

test('DTO clones mutable nodes once per graph, not once per index or API wrapper', t => {
  const source = { comment: 'original' }, gate = { poolEligible: false };
  const all = Array.from({ length: 500 }, (_, i) => Object.defineProperty(
    rememberLoreAuthorSource({ id: i, name: `name-${i}` }, source), 'admission', { value: gate }));
  const raw = { all, byId: new Map(all.map(x => [x.id, x])), byName: Object.fromEntries(all.map(x => [x.name, x])), gate };
  raw.loop = new Set([raw]);
  const dto = domainFrozenDto(raw);
  assert.equal(dto.loop[0], dto);
  for (const entry of dto.all) {
    assert.equal(entry, dto.byId[entry.id]); assert.equal(entry, dto.byName[entry.name]);
    assert.ok(Object.isFrozen(entry)); assert.equal(entry.admission, dto.gate);
    assert.equal(getLoreAuthorSource(entry), source); assert.ok(!Object.keys(entry).includes('admission'));
  }
  assert.ok(Object.isFrozen(dto.gate)); assert.ok(Object.isFrozen(dto.loop));
  all[0].name = 'changed'; assert.notEqual(dto.all[0].name, all[0].name);
  assert.equal(domainFrozenDto(raw).all[0].name, 'changed');
  const shallow = Object.freeze({ deep: {} }); assert.notEqual(domainFrozenDto(shallow).deep, shallow.deep);
  const start = performance.now();
  for (let i = 0; i < 10000; i++) assert.equal(domainFrozenDto(dto), dto);
  const elapsed = performance.now() - start;
  t.diagnostic(`10,000 repeat calls: ${elapsed.toFixed(2)} ms`); assert.ok(elapsed < 250);
});

test('public codex remote appearance selects safe text for both monster and plant', () => {
  const domains = createDomainRegistry(), injection = createInjectionRegistry(domains);
  const hook = '在[晴]：亮纹闪动；在[花潮]：两点微光在摇晃';
  const creature = { name: '试验魔物', codexId: 'c:test', remoteHook: hook, silhouette: '一道暗影' };
  const plant = { name: '试验植物', id: 'p:test', domain: 'plant', subkind: 'plant', fields: { 远景钩子: hook } };
  for (const [spec, entries] of [[createCreatureDomain(), [creature]], [createMaterialDomain(), [plant]]]) {
    domains.registerDomain({ ...spec, worldbook: { parseEntries: () => entries } });
  }
  const vars = {}, chatVars = createChatVarVault({ getVariables: () => vars, getLastMessageId: () => 1 });
  const h = chatVars.host, STATE = { creature: { entries: [creature] } };
  const pools = createPoolCodexService(domains, { getItem: () => null });
  const { astariaApi: api } = createTurnRuntime({ h, STATE, chatVars, domains, pools, injection, readers: createHostReaders(h),
    prefsStore: { get: () => false }, environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions: createPhenologyExtensions(), isActive: () => true, deferRuntimeAttachment: true });
  for (const [entry, domain] of [[creature, 'creature'], [plant, 'plant']]) {
    const get = context => api.codex.getRemoteAppearance(entry.name, { domain, ...context });
    assert.deepEqual(get({ weatherLabel: '晴' }), { text: '亮纹闪动', source: 'distantHook', matched: true });
    assert.deepEqual(get({ weatherLabel: '晴', localEventNames: ['花潮'] }), { text: '两点微光在摇晃', source: 'distantHook', matched: true });
    const fallback = get({}); assert.equal(fallback.matched, false); assert.ok(fallback.text); assert.doesNotMatch(fallback.text, /\[object Object\]/);
  }
});
