const test = require('node:test');
const assert = require('node:assert/strict');
const { createInjectionRegistry, BRIDGE_ENTRY_NAME } = require('../src/injectionRegistry');

const ctx = { msgId: 41, pureChassisMode: false };
const estimate = text => text.length;

test('built-in delivery slot declarations preserve legacy wire ids, keys, order and rendered receipts', () => {
  const registry = createInjectionRegistry();
  assert.deepEqual(registry.listSlots().map(slot => slot.domainId), ['weather', 'creature', 'material']);
  registry.registerSummarySlot();
  const slots = Object.fromEntries(registry.listSlots().map(slot => [slot.domainId, slot]));
  assert.deepEqual(['weather', 'creature', 'extensions', 'material'].map(id => slots[id].domainId),
    ['weather', 'creature', 'extensions', 'material']);
  assert.deepEqual(['weather', 'creature', 'extensions', 'material'].map(id => slots[id].order), [504, 505, 506, 507]);
  assert.deepEqual(['weather', 'creature', 'extensions', 'material'].map(id => slots[id].uid), [0, 1, 370250957, 3538210914]);
  assert.deepEqual(['weather', 'creature', 'material'].map(id => slots[id].varKey),
    ['astaria_weather_inject', 'astaria_creature_inject', 'astaria_inject_material']);
  assert.equal(slots.weather.entryName, BRIDGE_ENTRY_NAME);
  const delivery = { text: 'service', creatureText: 'creature', receipts: [
    { slotId: 'material', kind: 'cue', key: 'm' },
    { slotId: 'creature', kind: 'passive', key: 'c' },
    { slotId: 'weather', kind: 'cue', key: 'w' },
  ] };
  const result = registry.renderAll(ctx, {}, { weather: { prompt: 'weather' }, creature: { prompt: 'creature' } }, estimate, delivery);
  assert.deepEqual(result.receipts, [delivery.receipts[1], delivery.receipts[0]]);
  assert.equal(result.patch.astaria_inject_material.text, 'service');
});

test('declared service slots render by their declaration and filter receipts by declared slot and kind', () => {
  const registry = createInjectionRegistry();
  const dispose = registry.registerDeliverySlot({
    slotId: 'audit_service', domainId: 'audit', uid: 88, varKey: 'astaria_audit_delivery',
    entryName: 'Audit delivery', depth: 2, order: 777,
    receiptSlotIds: ['audit', 'shared'], receiptKinds: ['resource'],
    renderPrompt: ({ output }) => output?.text || '',
  });
  const slot = registry.listSlots().find(row => row.domainId === 'audit');
  assert.equal(slot.uid, 88);
  assert.equal(slot.varKey, 'astaria_audit_delivery');
  assert.equal(slot.order, 777);
  const receipts = [
    { slotId: 'audit', kind: 'resource', key: 'include-a' },
    { slotId: 'shared', kind: 'resource', key: 'include-b' },
    { slotId: 'audit', kind: 'cue', key: 'exclude-kind' },
    { slotId: 'other', kind: 'resource', key: 'exclude-slot' },
  ];
  const delivery = { receipts, slotTexts: { audit: 'audit prompt', shared: 'audit prompt' } };
  const render = text => registry.renderAll(ctx, {}, { audit: { text } }, estimate, delivery);
  assert.deepEqual(render('unrelated nonempty output').receipts, []);
  assert.deepEqual(render('').receipts, []);
  const rendered = render('audit prompt');
  assert.equal(rendered.patch.astaria_audit_delivery.text, 'audit prompt');
  assert.deepEqual(rendered.receipts, receipts.slice(0, 2));
  assert.equal(dispose(), true);
  assert.equal(registry.listSlots().some(row => row.domainId === 'audit'), false);
  assert.deepEqual(registry.renderAll(ctx, {}, {}, estimate).patch.astaria_audit_delivery,
    { msgId: ctx.msgId, text: '' });
});

test('delivery declaration validation and collisions fail before registration', () => {
  const registry = createInjectionRegistry();
  assert.throws(() => registry.registerDeliverySlot({ domainId: 'bad-slot', renderPrompt() {} }), /Invalid delivery slot/);
  assert.throws(() => registry.registerDeliverySlot({ domainId: 'audit', uid: 0, renderPrompt() {} }), /UID collision/);
  assert.throws(() => registry.registerDeliverySlot({ domainId: 'audit', varKey: 'bad-key',
    receiptKinds: ['resource'], renderPrompt() {} }), /Invalid injection slot declaration/);
  assert.equal(registry.listSlots().some(row => row.domainId === 'audit'), false);
});
