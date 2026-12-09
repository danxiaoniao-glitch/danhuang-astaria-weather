const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createVglRegistry,
  registerVglDomain,
  unregisterVglDomain,
  listVglDomains,
  runVirtualGreenLightTurn,
  buildVirtualGreenLightIndex, buildWorldMaterialsPrompt, w3EntryRef, queueNextTurnCue, prepareNextTurnCuesPatch,
} = require('../src/virtualGreenLight');

const estimateTokens = text => Math.ceil(String(text || '').length / 4);

test('declared VGL domains resolve dynamically in the real turn core with quota and receipt metadata', () => {
  const registry = createVglRegistry();
  const unregister = registerVglDomain(registry, 'relic', {
    label: '遗物',
    passive: true,
    quotaBucket: 'relic',
    capKey: 'capRelic',
    cap: 1,
    receiptSlot: 'archive',
  });
  assert.equal(typeof unregister, 'function');
  assert.ok(listVglDomains(registry).some(row => row.domain === 'relic'));

  const catalogRows = [
    { domain: 'relic', entry: { id: 'relic-1', name: '暮潮遗物', summary: '一枚刻有潮汐纹路的古老徽记。' } },
    { domain: 'relic', entry: { id: 'relic-2', name: '晨星遗物', summary: '一枚保存完好的银色徽记。' } },
  ];
  const result = runVirtualGreenLightTurn({
    catalogRows,
    history: [],
    registry,
    config: { greenLightMaxTotal: 4, greenLightTokenBudget: 4000, capRelic: 1 },
    wakeMessages: [{ role: 'user', floor: 8, text: '暮潮遗物和晨星遗物的来历是什么？' }],
    estimateTokens,
    audit: true,
  });

  assert.equal(result.greenLightKeys.length, 1);
  assert.deepEqual(result.receipts.filter(row => row.kind === 'passive').map(row => row.slotId), ['archive']);
  assert.equal(result.text, '');
  assert.match(result.slotTexts.archive, /遗物｜暮潮遗物/);
  const injection = require('../src/injectionRegistry').createInjectionRegistry();
  const render = () => injection.renderAll({ msgId: 8 }, {}, {}, estimateTokens, result);
  assert.deepEqual(render().receipts, []);
  const off = injection.registerDeliverySlot({ domainId: 'archive', renderPrompt: ({ delivery }) => delivery.slotTexts.archive });
  assert.equal(render().patch.astaria_inject_archive.text, result.slotTexts.archive);
  assert.deepEqual(render().receipts, result.receipts);
  off();
  assert.deepEqual(render().receipts, []);
  assert.ok(result.audit.skipped.some(row => row.reason === '达到分域上限'));
  assert.ok(result.audit.greenLightHits.some(row => row.name === '暮潮遗物' && row.status === 'delivered'));

  assert.equal(unregisterVglDomain(registry, 'relic'), true);
  assert.equal(listVglDomains(registry).some(row => row.domain === 'relic'), false);
});

test('turn policy is snapshotted; only registered refs and declared resource domains enter', () => {
  const registry = createVglRegistry({ defaults: false });
  const entry = { id: 'r1', name: '暮潮遗物', summary: '刻纹徽记' };
  const item = { entry, domain: 'relic' };
  assert.equal(w3EntryRef(entry, 'material', undefined, registry), null);
  assert.equal(w3EntryRef(entry, 'relic'), null);
  assert.equal(w3EntryRef(entry, 'constructor'), null);
  const staleOff = registry.registerVglDomain('relic', { resource: true, receiptSlot: 'archive' });
  const index = buildVirtualGreenLightIndex([item], { registry });
  const off = registry.registerVglDomain('relic', { resource: false });
  assert.equal(staleOff(), false);
  const input = { resources: [item], resourceIntent: true, estimateTokens, registry };
  assert.deepEqual(buildWorldMaterialsPrompt(input).receipts, []);
  const catalogs = { relic: [entry] };
  const cue = queueNextTurnCue({}, item, catalogs, registry);
  const { prepared } = prepareNextTurnCuesPatch(cue.patch, catalogs, {}, registry);
  assert.equal(prepared[0].key, 'relic:r1');
  assert.equal(off(), true);
  assert.equal(off(), false);
  assert.equal(buildVirtualGreenLightIndex([item], { registry }).getEntry(prepared[0]), null);
  assert.equal(index.getDomainMetadata('relic').resource, true);
  for (const [kind, extra] of [['resource', {}], ['cue', { cues: prepared }], ['guaranteed', {
    resources: [{ ...item, guaranteedEffective: true, sources: [{ sourceName: '潮汐' }] }] }]]) {
    const result = buildWorldMaterialsPrompt({ ...input, index, ...extra });
    assert.deepEqual(result.receipts.map(r => [r.kind, r.slotId]), [[kind, 'archive']]);
    assert.match(result.slotTexts.archive, /暮潮遗物/);
    assert.equal(result.text, '');
  }
  const defaults = createVglRegistry();
  defaults.unregisterVglDomain('creature:plant');
  assert.equal(w3EntryRef(entry, 'creature', 'plant', defaults), null);
  defaults.unregisterVglDomain('material');
  assert.equal(buildWorldMaterialsPrompt({ ...input, registry: defaults, resources: [{ entry, domain: 'material' }] }).text, '');
});

test('default declarations preserve built-in policy metadata and historical VGL defaults', () => {
  const registry = createVglRegistry();
  const index = buildVirtualGreenLightIndex([
    { domain: 'weather', entry: { id: 'w', name: '试验天象' } },
    { domain: 'phenology', entry: { id: 'p', name: '试验现象' } },
    { domain: 'creature', subkind: 'monster', entry: { id: 'm', name: '试验魔物' } },
    { domain: 'creature', subkind: 'plant', entry: { id: 'pl', name: '试验植物' } },
    { domain: 'material', entry: { id: 'ma', name: '试验材料' } },
  ], { registry });
  assert.deepEqual(
    ['weather', 'phenology', 'creature:monster', 'creature:plant', 'material'].map(key => {
      const [domain, subkind] = key.split(':');
      return index.getDomainMetadata(domain, subkind);
    }).map(({ passive, quotaBucket, capKey, cap, receiptSlot, renderer }) => ({ passive, quotaBucket, capKey, cap, receiptSlot, renderer })),
    [
      { passive: false, quotaBucket: 'weatherPheno', capKey: 'capWeatherPheno', cap: 1, receiptSlot: 'material', renderer: undefined },
      { passive: false, quotaBucket: 'weatherPheno', capKey: 'capWeatherPheno', cap: 1, receiptSlot: 'material', renderer: undefined },
      { passive: true, quotaBucket: 'monster', capKey: 'capMonsterBlue', cap: 2, receiptSlot: 'creature', renderer: 'monster' },
      { passive: true, quotaBucket: 'plant', capKey: 'capPlant', cap: 2, receiptSlot: 'material', renderer: undefined },
      { passive: true, quotaBucket: 'material', capKey: 'capMaterial', cap: 2, receiptSlot: 'material', renderer: undefined },
    ],
  );
});
