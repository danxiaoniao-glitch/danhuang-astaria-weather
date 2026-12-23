'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { buildWorldAppearPrompt, creatureSelectRemoteHook, appendCreatureBlueLines, appendCreatureDisclosureRule, buildCreatureBluePrompt, buildCreaturePrompt } = require('../src/creaturePool');
const { BOOKS_INFO_RULE_TEXT, parseWorldAppearAndBooksInfoTags } = require('../src/creatures');
const { createMaterialDomain, buildRegionalResources } = require('../src/floraMaterialPool');
const { impactSiteKey } = require('../src/impactBridge');
const { rand01 } = require('../src/poolKernel');
const { STORY_YIELD_RULE, estimateTextTokens } = require('../src/bridge');
const { buildVirtualGreenLightIndex, buildWorldMaterialsPrompt, w3EntryRef } = require('../src/virtualGreenLight');
const { readRecentSignalChat } = require('../src/dossierParser');
const { createHostReaders, hostIsCompletedAssistant } = require('../src/hostResolver');
const { fetchAndRunCdnBundle } = require('../src/cdnUpdater');
const { SCRIPT_VERSION } = require('../src/versioning');

const monster = { name: '雾甲兽', codexId: 'creature:雾甲兽', silhouette: '模糊剪影', fragments: [{ label: '外形', key: 'appearance', text: '粗鳞', group: 'field' }] };
const plant = { name: '月光花', id: 'plant:月光花', subkind: 'plant', admission: { channel: 'plant_pool', poolEligible: true },
  fragments: [{ label: '外观特征', key: 'appearance', text: '圆叶' }, { label: '核心定义', key: 'definition', text: '未公开' }] };

test('free books_info still accepts ordinary aliases, ignores prototype titles and keeps multiple rows', () => {
  const result = parseWorldAppearAndBooksInfoTags('<books_info>魔物|雾甲兽|constructor|toString|__proto__<br>雾甲兽|外观特征</books_info>', [monster]);
  assert.deepEqual(result.booksInfo.map(row => row.key), ['appearance']);
});

test('far prompt uses only the shared safe weather/event resolution', () => {
  const row = { ...monster, distantHook: '  ', remoteHook: '在雷暴：响起猛烈的震响；弱点：不可泄漏；在清泉涌现：碎石轻响' };
  const clear = { weatherLabel: '晴朗' };
  assert.equal(creatureSelectRemoteHook(row, clear).text, '模糊剪影');
  assert.match(buildWorldAppearPrompt([{ entry: row }], clear), /雾甲兽\|模糊剪影\|尚未解锁\|解锁:名未\/貌未/);
  assert.match(buildWorldAppearPrompt([{ entry: row }], clear), /解锁:名未\/貌未/);
  assert.doesNotMatch(buildWorldAppearPrompt([{ entry: row }], clear), /在雷暴|猛烈|不可泄漏|碎石轻响/);
  const active = { ...clear, weatherLabel: '雷暴', localEventNames: ['清泉涌现'] };
  assert.match(buildWorldAppearPrompt([{ entry: row }], active), /碎石轻响/);
  assert.match(buildWorldAppearPrompt([{ entry: row, unlocked: true }], active), /雾甲兽\|碎石轻响\|已解锁\|解锁:名已\/貌已/);
  assert.match(buildWorldAppearPrompt([{ entry: row, unlocked: true }], active), /解锁:名已\/貌已/);
});

test('blue admission uses final two-slot delta and a single disclosure rule; occupied far/near ids cannot turn blue', () => {
  const index = buildVirtualGreenLightIndex([{ domain: 'creature', subkind: 'monster', entry: monster }, { domain: 'creature', subkind: 'plant', entry: plant }]);
  const renderCreatureSlot = lines => {
    const body = appendCreatureDisclosureRule(appendCreatureBlueLines('', lines));
    return body && `${body}\n${STORY_YIELD_RULE}`;
  };
  const base = { index, estimateTokens: estimateTextTokens, renderMonster: entry => buildCreatureBluePrompt(entry, [], { unlocked: false }), renderCreatureSlot };
  const build = (text, passiveBudget, occupied) => buildWorldMaterialsPrompt({ ...base, wakeMessages: [{ role: 'user', text }], passiveBudget, occupied });
  const full = build(monster.name, 4000);
  const cost = estimateTextTokens(full.creatureText);
  assert.match(full.creatureText, /<creature_ecology>/);
  assert.ok(full.creatureText.endsWith(STORY_YIELD_RULE));
  assert.equal(build(monster.name, cost).receipts.length, 1);
  assert.equal(build(monster.name, cost - 1).receipts.length, 0);
  const mixed = build(`${monster.name}和${plant.name}`, 4000);
  assert.equal(mixed.receipts.length, 2);
  assert.equal(`${mixed.creatureText}${mixed.text}`.split(BOOKS_INFO_RULE_TEXT).length, 2);
  assert.doesNotMatch(`${mixed.creatureText}${mixed.text}`, /不出<books_info>|禁报<books_info>/);
  const partial = buildWorldMaterialsPrompt({ ...base, wakeMessages: [{ role: 'user', text: `${monster.name}和${plant.name}` }],
    passiveBudget: 4000, resolveNarrativeAccess: () => ({ unlocked: true, litKeys: ['appearance'] }) });
  assert.equal(partial.receipts.length, 2);
  assert.equal(`${partial.creatureText}${partial.text}`.split(BOOKS_INFO_RULE_TEXT).length, 2);
  const fullyLit = buildWorldMaterialsPrompt({ ...base, renderMonster: entry => buildCreatureBluePrompt(entry, ['appearance', 'definition'], { unlocked: true }),
    wakeMessages: [{ role: 'user', text: `${monster.name}和${plant.name}` }],
    passiveBudget: 4000, resolveNarrativeAccess: () => ({ unlocked: true, litKeys: ['appearance', 'definition'] }) });
  assert.ok(!`${fullyLit.creatureText}${fullyLit.text}`.includes(BOOKS_INFO_RULE_TEXT));
  assert.equal(mixed.tokens, estimateTextTokens(mixed.text));
  assert.equal(build(`${monster.name}和${plant.name}`, 4000, [w3EntryRef(monster, 'creature'), w3EntryRef(plant, 'creature', 'plant')]).receipts.length, 0);
});

test('already-unlocked codex-only creature mentions remain available to the creature blue prompt', () => {
  const codexOnly = { ...monster, fields: { 刷新模式: '仅图鉴' }, admission: { channel: 'codex_only', poolEligible: false } };
  const prompt = buildCreaturePrompt(null, undefined, { mentions: [{ entry: codexOnly, litKeys: ['appearance'], unlocked: true }] });
  assert.match(prompt, /雾甲兽/);
  assert.match(prompt, /解锁:名已/);
});

test('plant domains draw ordinary wild far candidates deterministically and let checked near take precedence', () => {
  const envView = { location: { regionId: 'elven_court', subRegionId: 'elven_root_cliff', raw: '世界树地区', isOutdoor: true, siteTags: ['forest'] },
    ecology: { gateMode: 'wild', habitatSafety: 42 }, time: { totalSlots: 20, month: 4, periodId: 'night' }, weather: { kind: 'storm', icon: 'rain' }, axes: { safety: 42 } };
  const fields = { '出现地貌': '森林', '天色前提': '暴雨', '三维偏好': '生境安全：[30, 50]', '出现时段': '夜晚', '稀有权重': ' ０.２ # 注解 ', '远景钩子': '  月色间一抹轮廓  ' };
  const entry = { ...plant, fields };
  const zero = { ...entry, name: '零权花', id: 'plant:zero', fields: { ...fields, 稀有权重: ' ０ ' } };
  const catalog = { plants: [entry, zero], materials: [] };
  const key = impactSiteKey(envView.location);
  const floor = Array.from({ length: 30 }, (_, i) => i + 1).find(i => rand01(`plant-test|${key}|20|${i}|plant-far`) < .34);
  const turnCtx = { seed: 'plant-test', msgId: floor };
  const run = extra => createMaterialDomain().evaluate({ envView, catalog, turnCtx, ...extra });
  assert.equal(run().plantFar.id, entry.id);
  assert.equal(run().plantFar.id, entry.id);
  assert.equal(run().plants[0].baseWeight, .2);
  assert.equal(run().plants[0].distantHook, '月色间一抹轮廓');
  assert.ok(!run().plants.some(row => row.entryId === zero.id));
  const near = { op: 'near', floor: floor - 1, entryId: entry.id };
  assert.equal(run({ journalEvents: [near] }).plantNear[0].id, entry.id);
  assert.equal(run({ journalEvents: [near] }).plantFar, undefined);
  const gates = (view, editedFields = fields) => buildRegionalResources({ site: { environment: view }, catalogs: { plants: [{ ...entry, fields: editedFields }] } }).rows[0].gates;
  const desert = { ...envView, location: { ...envView.location, siteTags: ['desert'] } };
  const affinityAt = (view, editedFields = fields) => buildRegionalResources({ site: { environment: view }, catalogs: { plants: [{ ...entry, fields: editedFields }] } }).rows[0];
  assert.equal(gates(desert).terrain.hardGate, false);
  assert.equal(gates(desert).terrain.ok, true);
  assert.deepEqual(affinityAt(desert).terrainAffinity, { matched: false, multiplier: .75, requested: ['森林'], required: ['forest'], requiredLabels: ['森林'], unresolved: [] });
  assert.equal(affinityAt(desert).weight, .2 * .75);
  assert.equal(affinityAt(envView).weight, .2 * 1.5);
  assert.equal(affinityAt(desert, { ...fields, 出现地貌: '无' }).weight, .2);
  assert.equal(affinityAt(desert, { ...fields, 出现地貌: undefined }).weight, .2);
  assert.deepEqual(affinityAt(desert, { ...fields, 出现地貌: '战场、遗迹、沼泽' }).terrainAffinity.requiredLabels, ['战场', '遗迹', '沼泽']);
  assert.equal(gates({ ...envView, weather: { kind: 'clear' } }).sky.ok, false);
  assert.equal(gates({ ...envView, ecology: { habitatSafety: 51 } }).axes.ok, false);
  assert.equal(gates(envView, { ...fields, 出现时段: '夜晚、不存在的时段' }).period.valid, false);
  assert.equal(gates(envView, { ...fields, 三维偏好: '生境安全：[invalid]' }).axes.ok, false);
});

test('signal chat and assistant ingestion reject all incomplete and non-narrative roles', () => {
  const good = { role: 'assistant', message: '<gametxt>可用</gametxt>' };
  for (const flags of [{ complete: false }, { streaming: true }, { extra: { is_streaming: true } }, { hidden: true }, { deleted: true }, { role: 'tool' }]) {
    const bad = { ...good, message: '不可用', ...flags };
    assert.equal(hostIsCompletedAssistant(bad), false);
    assert.deepEqual(readRecentSignalChat([good, bad]), ['可用']);
  }
});

test('helper rows missing native completion flags cannot make a streaming floor visible', () => {
  const chat = [{ mes: '已完成', is_user: false }, { mes: '流式幻影', streaming: true, is_user: false }];
  const host = { SillyTavern: { getContext: () => ({ chat }) }, getLastMessageId: () => 1,
    getChatMessages: () => chat.map((row, id) => ({ message_id: id, role: 'assistant', message: row.mes })) };
  const readers = createHostReaders(host);
  assert.equal(hostIsCompletedAssistant(readers.readChatSlice(1).at(-1)), false);
  assert.deepEqual(readers.readWakeWindow(2).map(row => row.floor), [0]);
});

test('fixed CDN tags verify complete version and refuse non-staged legacy replacements before executing', async () => {
  const chosen = '3.0.0-beta.2';
  const host = { __astariaWeatherTeardown: () => assert.fail('old runtime must remain untouched') };
  const urls = [];
  const code = header => `// @version v${header}\n${'// legacy without staging\n'.repeat(5)}`;
  const cfg = { repo: 'a/b', targetVersion: chosen };
  const result = await fetchAndRunCdnBundle(host, cfg, { fetcher: async url => {
    urls.push(url);
    return { ok: true, text: async () => code('3.0.0') };
  } });
  assert.equal(result.reason, 'ref_version_mismatch');
  assert.ok(urls.length && urls.every(url => url.includes('@v3.0.0-beta.2/')));
  const legacy = await fetchAndRunCdnBundle(host, cfg, { fetcher: async () => ({ ok: true, text: async () => code(chosen) }) });
  assert.equal(legacy.reason, 'unstaged_bundle');
  assert.deepEqual([legacy.requestedRef, legacy.actualRef, legacy.remoteVersion], [`v${chosen}`, `v${chosen}`, chosen]);
});

test('loaded replacement registers before teardown; failure after staging leaves the real live handle intact', async () => {
  const code = fs.readFileSync(require.resolve('../dist/astaria-weather.bundle.js'), 'utf8');
  const events = [];
  const oldTeardown = () => events.push('teardown');
  const token = {};
  const host = { __astariaActiveToken: token, __astariaWeatherTeardown: oldTeardown, __ASTARIA_CDN_BOOT_GUARD__: 'old',
    getVariables: () => ({}), console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval, clearInterval };
  host.window = host; host.top = host;
  const sandbox = vm.createContext(host);
  const cfg = { repo: 'a/b', targetVersion: SCRIPT_VERSION };
  const fetcher = async () => ({ ok: true, text: async () => code });
  const options = { fetcher, closePanels: () => events.push('close'), dryRunExecutor: body => {
    vm.runInContext(body, sandbox);
    assert.equal(host.__astariaActiveToken, token);
    assert.equal(host.__astariaWeatherTeardown, oldTeardown);
    throw new Error('late module error');
  } };
  const failed = await fetchAndRunCdnBundle(host, cfg, options);
  assert.equal(failed.reason, 'exec_failed');
  assert.match(failed.message, /late module error/);
  assert.equal(host.__ASTARIA_CDN_BOOT_GUARD__, 'old');
  assert.equal(host.__astariaCdnStage, undefined);
  assert.deepEqual(events, []);
  const success = await fetchAndRunCdnBundle(host, cfg, { ...options, dryRunExecutor: body => vm.runInContext(body, sandbox) });
  try {
    assert.equal(success.ok, true);
    assert.deepEqual([success.requestedRef, success.actualRef, success.remoteVersion], [`v${SCRIPT_VERSION}`, `v${SCRIPT_VERSION}`, SCRIPT_VERSION]);
    assert.deepEqual(events, ['close', 'teardown']);
    assert.notEqual(host.__astariaActiveToken, token);
  } finally { if (host.__astariaWeatherTeardown !== oldTeardown) host.__astariaWeatherTeardown?.(); }
});
