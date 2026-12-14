const test = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { computeWorldWeather } = require('../src/engine');
const { createPhenologyExtensions } = require('../src/phenology');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');

function fixture() {
  const domains = createDomainRegistry(), injection = createInjectionRegistry(domains);
  const disabled = new Set();
  const pools = { getPoolPolicy: id => ({ enabled: !disabled.has(id) }), readJournal: () => [], replay: () => ({}) };
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: text => text.length });
  const h = { getVariables: () => ({}) };
  const { astariaApi: api } = createTurnRuntime({ h, STATE: { creature: { entries: [] } }, domains, pools, injection, coordinator,
    chatVars: createChatVarVault(h), readers: createHostReaders(h), prefsStore: { get: () => false, snapshot: () => ({}) },
    environmentExtensions: createEnvironmentExtensionRegistry(), phenologyExtensions: createPhenologyExtensions(), deferRuntimeAttachment: true });
  const snap = computeWorldWeather({ worldTime: '复兴纪元488年-11月-30日-星期三-22:00', worldLocation: '奥古斯提姆帝国' });
  function run() {
    const ctx = { msgId: 4, wakeMessages: [{ floor: 4, role: 'user', text: '暮潮遗物' }] };
    const result = coordinator.evaluateDomains(ctx, snap.environment, [], {}, snap);
    return { ...result, rendered: coordinator.projectPrompts(ctx, snap.environment, result.outputs, result.delivery) };
  }
  return { domains, api, run, disabled };
}

test('descriptor codex projections extend frozen DTOs without overriding the shared ledger', () => {
  const { domains, api } = fixture();
  const spec = { id: 'archive', evaluate: () => ({}) };
  assert.throws(() => domains.registerDomain({ ...spec, projectCodex: true }), /Invalid projectCodex/);
  assert.throws(() => domains.registerDomain({ ...spec, persistence: { storageMode: 'legacy-adapter', rollback: 1 } }), /rollback hook/);
  domains.registerDomain({ ...spec, projectCodex: ({ domain, occultEnabled }) => ({
    archive: { domain, occultEnabled }, unlocked: { forged: true }
  }) });
  const dto = api.codex.getDomainCodex('archive');
  assert.deepEqual(dto.archive, { domain: 'archive', occultEnabled: false });
  assert.ok(Object.isFrozen(dto.archive));
  assert.deepEqual(dto.unlocked, {});
  domains.unregister('archive');
  assert.equal(api.codex.getDomainCodex('archive').archive, undefined);
});

test('host-registered VGL descriptor routes its wake through the declared wire only while active', () => {
  const { api, run, disabled, domains } = fixture();
  const id = 'relic', entry = { id: 'r1', name: '暮潮遗物', summary: '一枚刻有潮汐纹路的徽章。' };
  api.domains.register({ id, evaluate: () => ({}), worldbook: { parseEntries: () => [entry] },
    vglDomain: { label: '遗物', passive: true, cap: 1, receiptSlot: 'archive' } });
  assert.ok(Object.isFrozen(domains.getDescriptor(id).vglDomain));
  assert.deepEqual(run().rendered.receipts, []);
  api.injection.registerDeliverySlot({ domainId: id, slotId: 'archive', receiptSlotIds: ['archive'],
    renderPrompt: ({ delivery }) => delivery.slotTexts.archive });
  const { rendered, delivery } = run();
  assert.equal(delivery.text, '');
  assert.match(rendered.patch.astaria_inject_relic.text, /暮潮遗物/);
  assert.deepEqual(rendered.receipts.map(r => [r.ref.domain,r.slotId]), [['relic','archive']]);
  disabled.add(id);
  assert.deepEqual(run().delivery.receipts, []);
  disabled.clear();
  api.domains.unregister(id);
  const removed = run();
  assert.equal(removed.rendered.patch.astaria_inject_relic.text, '');
  assert.deepEqual(removed.rendered.receipts, []);
});

test('custom provider replay, upstream signals and actual impacts require no builtin domain IDs', () => {
  const { domains, run, disabled } = fixture();
  let prepared = 0;
  domains.registerDomain({ id: 'tide', prepareReplay() { prepared++; return { slots: { tide: { value: 12 } } }; },
    signalExports: { tideName: ({ output }) => output.name },
    impactSources: ({ output }) => [output], evaluate: () => ({ id: 't1', name: '涨潮', impactText: '遗物：徽章↑' }) });
  domains.registerDomain({ id: 'archive', optionalConsumes: ['tide'], capabilities: ['pressureConsumer'],
    signalMappings: { occurrence: 'tide.name' }, signalAliases: { links: '$impacts' },
    impactTargets: [{ label: '遗物', domain: 'archive', getEntries: catalogs => catalogs.archive }],
    worldbook: { parseEntries: () => [{ id: 'r1', name: '徽章' }] },
    evaluate: ({ signalCtx, blackboard }) => ({ name: signalCtx.tideName, occurrence: signalCtx.signals.occurrence,
      hits: signalCtx.links.map(hit => hit.entryId), pressure: blackboard.base.pressure.tide }) });
  assert.deepEqual(run().outputs.archive, { name: '涨潮', occurrence: '涨潮', hits: ['r1'], pressure: 12 });
  disabled.add('tide');
  assert.deepEqual(run().outputs.archive, { name: undefined, occurrence: undefined, hits: [], pressure: undefined });
  assert.equal(prepared, 1);
});
