const test = require('node:test');
const assert = require('node:assert/strict');
const { injectionBindPublisher } = require('../src/injectionRegistry');
const { runVirtualGreenLightTurn } = require('../src/virtualGreenLight');
const { estimateTextTokens } = require('../src/bridge');
const { ecologyWire } = require('./eco_wire_fixture');

const role = { comment: '[WS][DLC][角色]访客', key: ['访客'], content: '{"characterName":"青禾"}' };
const anchor = '<weather_current>晴</weather_current>';
const request = () => ({ prompt: [{ role: 'system', content: anchor }, { role: 'system', content: '青禾在场' }] });
function fixture(budget = 100) {
  const keys = ['GENERATION_STARTED', 'WORLD_INFO_ACTIVATED', 'GENERATE_AFTER_DATA', 'GENERATION_STOPPED',
    'GENERATION_ENDED', 'CHAT_CHANGED', 'MESSAGE_SWIPED', 'MESSAGE_RECEIVED', 'MESSAGE_DELETED', 'MESSAGE_EDITED'];
  const hooks = {};
  injectionBindPublisher(Object.fromEntries(keys.map(k => [k, k])), (k, f) => { hooks[k] = f; },
    () => budget == null ? null : { anchor, budget }, estimateTextTokens);
  return hooks;
}

test('publisher: strict role profiles, one optional hint and no mutation of shared messages or entries', () => {
  const h = fixture();
  for (const row of [role, { ...role, comment: '[DLC][角色][访客][<种族-精灵]', content: '青禾:\n  姓名: 青禾' },
    { ...role, content: '---\n青禾:\n  档案: 旅人' }, { ...role, content: '- 姓名：青禾' }]) {
    const data = request(), shared = data.prompt, original = JSON.stringify(row);
    h.GENERATION_STARTED('normal');
    h.WORLD_INFO_ACTIVATED([null, { ...role, constant: true }, row, role]);
    h.GENERATE_AFTER_DATA(data);
    assert.match(data.prompt[0].content, /【委托发布人】.*青禾/);
    assert.deepEqual(shared, request().prompt);
    assert.equal(JSON.stringify(row), original);
    const repeat = request();
    h.GENERATE_AFTER_DATA(repeat);
    assert.deepEqual(repeat, request());
  }
});

test('publisher: reject non-characters, system or equipment rows, ambiguous and malformed profiles', () => {
  const h = fixture();
  for (const patch of [{ disable: true }, { enabled: false }, { key: [] }, { constant: true },
    ...['地点', '种族', '设定', '势力', '任务板', '系统'].map(type => ({ comment: `[DLC][${type}][青禾]` })),
    { comment: '[DLC][角色][四方神器]青禾的武器' }, { comment: '[DLC][角色][任务助手]' },
    { content: '青禾' }, { content: '姓名: <青禾>' }, { content: role.content + role.content }]) {
    const data = request();
    h.GENERATION_STARTED('normal');
    h.WORLD_INFO_ACTIVATED([{ ...role, ...patch }]);
    h.GENERATE_AFTER_DATA(data);
    assert.deepEqual(data, request(), JSON.stringify(patch));
  }
});

test('publisher: lifecycle, dry-run, missing event, missing system context and quota all fail closed', () => {
  const h = fixture();
  for (const key of ['CHAT_CHANGED', 'MESSAGE_DELETED', 'MESSAGE_SWIPED', 'MESSAGE_RECEIVED', 'MESSAGE_EDITED',
    'GENERATION_ENDED', 'GENERATION_STOPPED', 'GENERATION_STARTED', 'WORLD_INFO_ACTIVATED']) {
    const data = request();
    h.GENERATION_STARTED('normal');
    h.WORLD_INFO_ACTIVATED([role]);
    h[key]();
    h.GENERATE_AFTER_DATA(data);
    assert.deepEqual(data, request(), key);
  }
  for (const [budget, type, dry, drySend, missing] of [[0], [1], [null], [100, 'quiet'], [100, 'normal', true],
    [100, 'normal', false, true], [100, 'normal', false, false, true]]) {
    const hooks = fixture(budget), data = request();
    hooks.GENERATION_STARTED(type, {}, dry);
    if (!missing) hooks.WORLD_INFO_ACTIVATED([role]);
    hooks.GENERATE_AFTER_DATA(data, drySend);
    assert.deepEqual(data, request());
  }
  for (const prompt of ['青禾', anchor, [{ role: 'system', content: anchor }, { role: 'user', content: '青禾' }]]) {
    const data = { prompt };
    h.GENERATION_STARTED('normal'); h.WORLD_INFO_ACTIVATED([role]); h.GENERATE_AFTER_DATA(data);
    assert.equal(data.prompt, prompt);
  }
  const data = { prompt: anchor + '青禾' };
  h.GENERATION_STARTED('regenerate'); h.MESSAGE_DELETED(); h.WORLD_INFO_ACTIVATED([role]); h.GENERATE_AFTER_DATA(data);
  assert.match(data.prompt, /【委托发布人】/);
});

test('publisher: leftover passive budget only; no independent slot after the total cap or zero frequency', async () => {
  const { domains } = await ecologyWire();
  const entry = domains.getCatalog('material').plants[0];
  const draw = (greenLightMaxTotal, greenLightFreqMult = 1) => runVirtualGreenLightTurn({
    catalogRows: [{ entry, domain: 'creature', subkind: 'plant' }], userText: entry.name,
    estimateTokens: estimateTextTokens, config: { greenLightMaxTotal, greenLightTokenBudget: 800 }, frequency: { greenLightFreqMult }
  });
  const one = draw(1), spare = draw(2);
  assert.equal(one.greenLightKeys.length, 1);
  assert.equal(one.publisherBudget, 0);
  assert.equal(draw(2, 0).publisherBudget, 0);
  assert.equal(spare.publisherBudget, 800 - estimateTextTokens(spare.text));
  assert.deepEqual(one.receipts, spare.receipts);
});
