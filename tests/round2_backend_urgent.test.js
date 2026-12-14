const test = require('node:test');
const assert = require('node:assert/strict');
const { parseImpactDirectives, buildImpactIndex, collectImpactContributions } = require('../src/impactBridge');
const { computeCreaturePool } = require('../src/creaturePool');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { buildVirtualGreenLightIndex, matchVirtualGreenLight, buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
const { resolveOccultSystemEnabled, loadOccultSystemEnabled, saveOccultSystemEnabled } = require('../src/bridge');
const { getBridgeStorage, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');

const baseSnapshot = (mode = 'wild') => ({ seed: 'urgent', poolGateMode: mode, location: { regionId: 'kemosh', siteName: '灼脊火山带' }, time: { totalSlots: 10 }, environment: { location: { regionId: 'kemosh', siteName: '灼脊火山带', sanctuary: mode === 'sanctuary' }, ecology: { gateMode: mode } } });
const entry = (name, extra = {}) => ({ name, codexId: `creature:${name}`, id: `id:${name}`, geography: { regionIds: ['kemosh'], subRegionIds: [] }, lifeLevel: { min: 1, max: 2 }, rarityBase: 1, ecology: '', ecologicalProfile: { dormantSeasons: [], activePeriods: [], schedule: '', extremeCold: false, extremeHeat: false, deepWater: false, marine: false, aquatic: false, dryHabitat: false, preferences: { temperature: [0, 100], moisture: [0, 100], mana: [0, 100], intensity: [0, 100], safety: [0, 100] } }, sizeClass: 'medium', w3: true, ...extra });

function pool(entries, impacts = [], mode = 'wild', mutedIds = []) {
  return computeCreaturePool(entries, baseSnapshot(mode), { enabled: true, msgId: 100, turnIndex: 10, history: [], unlocked: {}, poolModes: {}, mutedIds, unlockedMode: 'all', impacts });
}

test('impact parser accepts creature guaranteed forms and index aliases', () => {
  for (const suffix of ['[必现]', '(必现)']) {
    const parsed = parseImpactDirectives(`生物:游荡雨狩${suffix}`, { sourceId: 'weather:1', line: 1 });
    assert.equal(parsed.diagnostics.length, 0);
    assert.deepEqual(parsed.directives[0], { domain: 'creature', subkind: 'monster', targetName: '游荡雨狩', multiplier: 10, tier: 2, guaranteed: true, sourceId: 'weather:1', line: 1 });
  }
  const target = entry('游荡雨狩');
  const index = buildImpactIndex({ creature: [target] });
  assert.equal(index.exact.get(JSON.stringify(['creature', 'monster', target.codexId])).size, 1);
  assert.equal(index.exact.get(JSON.stringify(['creature', 'monster', target.id])).size, 1);
});

test('guaranteed creature impact is gated, direct-picked, and sanctuary-safe', () => {
  const target = entry('必现兽');
  const impact = [{ domain: 'creature', subkind: 'monster', entryId: target.codexId, multiplier: 10, guaranteed: true, sourceId: 'weather:1' }];
  const result = pool([target], impact);
  assert.equal(result.selected, target);
  assert.deepEqual(result.guaranteedRefs, [target.codexId]);
  assert.equal(result.rows[0].guaranteedEffective, true);
  assert.equal(pool([target], impact, 'sanctuary').rows[0].guaranteedEffective, false);
  assert.equal(pool([entry('暂退兽')], [{ ...impact[0], entryId: 'creature:暂退兽' }], 'wild', ['creature:暂退兽']).selected, null);
});

test('ecology family caps only opted-in members and preserves single member weight', () => {
  const a = entry('甲', { ecologyFamily: '史莱姆' });
  const b = entry('乙', { ecologyFamily: '史莱姆' });
  const c = entry('丙');
  const result = pool([a, b, c]);
  const rows = result.rows;
  const family = rows.filter(row => row.ecologyFamily);
  const max = Math.max(...family.map(row => row.preFamilyWeight));
  assert.ok(Math.abs(family.reduce((sum, row) => sum + row.weight, 0) - max) < 1e-9);
  assert.ok(Math.abs(rows.find(row => row.entry === c).weight - rows.find(row => row.entry === c).preFamilyWeight) < 1e-12);
  const one = pool([a]);
  assert.ok(Math.abs(one.rows[0].weight - one.rows[0].preFamilyWeight) < 1e-12);
});

test('passive green light wakes codex-only records but rejects invalid, disabled, weather and phenology records', () => {
  const rows = [
    { domain: 'weather', entry: { name: '风暴', id: 'w', summary: '风暴景象' } },
    { domain: 'phenology', entry: { name: '花期', id: 'p', summary: '花期景象' } },
    { domain: 'material', entry: { name: '仅图鉴矿', id: 'm', admission: { channel: 'codex_only', wikiEligible: true, poolEligible: false }, fields: { 材料分类: '矿物' }, summary: '银色矿石。' } },
    { domain: 'material', entry: { name: '停用矿', id: 'disabled', disabled: true, admission: { channel: 'codex_only', reason: 'disabled', wikiEligible: true }, fields: { 材料分类: '矿物' }, summary: '停用矿石。' } },
    { domain: 'material', entry: { name: '停用标记矿', id: 'disabled-mark', admission: { channel: 'codex_only', reason: 'disabled', wikiEligible: true }, fields: { 材料分类: '矿物' }, summary: '停用标记矿石。' } },
    { domain: 'material', entry: { name: '无效矿', id: 'invalid', admission: { channel: 'codex_only', reason: 'invalid_record', wikiEligible: false }, fields: {}, summary: '无效矿石。' } },
    { domain: 'creature', subkind: 'monster', entry: { name: '未收录兽', codexId: 'c', summary: '兽' } }
  ];
  const index = buildVirtualGreenLightIndex(rows);
  const prompt = buildWorldMaterialsPrompt({ index, wakeMessages: [{ role: 'user', text: '风暴 花期 仅图鉴矿 停用矿 停用标记矿 无效矿 未收录兽' }],
    estimateTokens: text => Math.ceil(String(text).length / 4), resolveNarrativeAccess: () => ({ unlocked: false }), audit: true,
    renderMonster: entry => entry.name });
  assert.match(prompt.text, /仅图鉴矿/);
  assert.deepEqual(prompt.creatureLines, ['未收录兽']);
  assert.deepEqual(prompt.receipts.map(row => [row.kind, row.slotId]), [['passive', 'material'], ['passive', 'creature']]);
  assert.ok(prompt.audit.delivered.some(row => row.name === '仅图鉴矿'));
  assert.doesNotMatch(prompt.text, /停用矿|停用标记矿|无效矿/);
  assert.equal(index.getEntry({ domain: 'material', entryId: 'disabled' }), null);
  assert.equal(index.getEntry({ domain: 'material', entryId: 'disabled-mark' }), null);
  assert.equal(index.getEntry({ domain: 'material', entryId: 'invalid' }), null);
  assert.ok(prompt.audit.skipped.some(row => /被动通道剔除/.test(row.reason)));
});

test('occult bridge defaults false and honors explicit boolean/string compatibility', () => {
  const values = new Map();
  const store = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
  const host = { getVariables: () => ({}), getChatId: () => 'urgent', localStorage: store };
  assert.equal(loadOccultSystemEnabled(host), false);
  store.setItem('__astaria_occult_system_enabled__', '1');
  assert.equal(loadOccultSystemEnabled(host), true);
  assert.equal(saveOccultSystemEnabled(host, undefined), false);
  assert.equal(saveOccultSystemEnabled({ getVariables: () => ({ astaria_occult_system_enabled: true }) }, true), true);
  assert.equal(getBridgeStorage({ localStorage: store }), store);
  assert.equal(loadOccultSystemEnabled({ getVariables() { throw new Error('unavailable'); } }), false);
});

test('shared occult resolver honors chat booleans and evaluates fallback only when needed', () => {
  let fallbackCalls = 0;
  const fallback = () => { fallbackCalls++; return true; };
  assert.equal(resolveOccultSystemEnabled({ astaria_occult_system_enabled: false }, fallback), false);
  assert.equal(resolveOccultSystemEnabled({ astaria_occult_system_enabled: true }, fallback), true);
  assert.equal(fallbackCalls, 0);
  assert.equal(resolveOccultSystemEnabled({ astaria_occult_system_enabled: 'true' }, false), false);
  assert.equal(resolveOccultSystemEnabled({}, true), true);
  assert.equal(resolveOccultSystemEnabled(null, fallback), true);
  assert.equal(fallbackCalls, 1);
});

test('coordinator passes collected real impact into the creature domain pool', () => {
  const target = entry('协调器必现兽');
  const weather = { id: 'weather:coordinator', name: '协调器天气', impactText: '生物:协调器必现兽[必现]' };
  const snapshot = baseSnapshot();
  snapshot.currentRegion = { special: { name: weather.name } };
  snapshot.localSurprise = { name: weather.name };
  let seenImpacts;
  const domains = {
    ordered: () => [{ id: 'weather', consumes: [], evaluate: () => ({ picked: weather }) },
      { id: 'creature', consumes: ['weather'], evaluate: args => { seenImpacts = args.signalCtx.activeImpacts; return computeCreaturePool([target], args.snapshot, {
        enabled: true, msgId: 100, turnIndex: 10, history: [], unlocked: {}, poolModes: {}, mutedIds: [], unlockedMode: 'all',
        impacts: args.signalCtx.activeImpacts
      }); } }],
    getCatalog: id => id === 'weather' ? { byName: { [weather.name]: weather }, all: [weather] } : { all: [target] }
  };
  const pools = { getPoolPolicy: () => ({ enabled: true, modes: {}, mutedIds: [], global: { unlockedMode: 'all' } }), readJournal: () => [], replay: () => ({}) };
  const evaluated = createTurnCoordinator({ domains, pools, injection: {}, estimateTokens: () => 0 })
    .evaluateDomains({ msgId: 100 }, snapshot.environment, [], {}, snapshot);
  assert.equal(seenImpacts.length, 1, JSON.stringify(seenImpacts));
  const rerun = computeCreaturePool([target], snapshot, {
    enabled: true, msgId: 100, turnIndex: 10, history: [], unlocked: {}, poolModes: {}, mutedIds: [], unlockedMode: 'all', impacts: seenImpacts
  });
  assert.equal(rerun.selected, target, JSON.stringify({ seenImpacts, output: evaluated.outputs.creature }));
  assert.deepEqual(rerun.guaranteedRefs, [target.codexId]);
});

test('real impact collection carries location and slot into guaranteed creature pool selection', () => {
  const target = entry('真实必现兽');
  const source = { id: 'weather:real', name: '真实天气', domain: 'weather', impactText: '生物:真实必现兽[必现]' };
  const snapshot = baseSnapshot();
  const site = { location: snapshot.location, appliesAtSlot: snapshot.time.totalSlots };
  const collected = collectImpactContributions([{ entry: source, sourceDomain: 'weather' }], buildImpactIndex({ creature: [target] }), site);
  assert.equal(collected.diagnostics.length, 0);
  assert.equal(collected.contributions.length, 1);
  assert.equal(collected.contributions[0].siteKey, JSON.stringify(['kemosh', '', '灼脊火山带']));
  assert.equal(collected.contributions[0].appliesAtSlot, 10);
  const result = pool([target], collected.contributions);
  assert.equal(result.selected, target);
  assert.deepEqual(result.guaranteedRefs, [target.codexId]);
});

test('active cue narratives preserve long prose, reject later over-budget cards, and reject empty shells', () => {
  const long = '长正文'.repeat(700);
  const rows = [
    { domain: 'weather', entry: { id: 'weather-long', name: '长天象', summary: long } },
    { domain: 'phenology', entry: { id: 'phenology-second', name: '第二现象', hook: '第二条正文'.repeat(700) } },
    { domain: 'weather', entry: { id: 'weather-empty', name: '空天象' } }
  ];
  const index = buildVirtualGreenLightIndex(rows);
  const prompt = buildWorldMaterialsPrompt({ index, cues: [
    { domain: 'weather', entryId: 'weather-long' },
    { domain: 'phenology', entryId: 'phenology-second' },
    { domain: 'weather', entryId: 'weather-empty' }
  ], estimateTokens: text => Math.ceil(String(text).length / 4), activeBudget: 800, passiveBudget: 800, audit: true });
  assert.ok(prompt.text.includes(long), 'the first long narrative is injected in full');
  assert.equal(prompt.text.includes('第二条正文'), false, 'the second card is rejected as a whole when cumulative budget is exceeded');
  assert.equal(prompt.text.includes('空天象】'), false, 'an empty weather card never emits a heading-only shell');
  assert.ok(prompt.audit.skipped.some(row => row.name === '空天象' && row.reason === '无有效正文描述'));
});

test('weather codex preserves raw metadata while adding manual unlocks', () => {
  const weather = { id: 'weather:manual', entryId: 'weather:manual', codexId: 'weather:manual', name: '手动天象' };
  let vars = { astaria_weather_codex: { unlocked: {
    [weather.name]: { firstAt: '第7楼', region: '帝国腹地', sources: { story: true, memo: false, manual: false } }
  } } };
  const host = { getVariables: () => vars, insertOrAssignVariables: patch => { vars = { ...vars, ...patch }; } };
  const chatVars = { getSnapshot: () => vars, getRevision: () => 0, invalidate() {}, run: fn => fn() };
  const domains = { getCatalog: id => id === 'weather' ? { all: [weather] } : { all: [] }, getEvaluatedState: () => ({}) };
  const pools = { getPoolPolicy: () => ({ enabled: true, modes: {}, mutedIds: [], global: {} }), readJournal: () => [], replay: () => ({}) };
  const readers = { getLatestMessageId: () => 7, readStatData: () => ({}), readOpeningHint: () => '', getOrCreateSeed: () => 'urgent',
    getEternalOverride: () => null, setEternalOverride() {}, getMageBias: () => null, setMageBias() {}, readChatSlice: () => [],
    readWakeWindow: () => [], readRecentUserMessages: () => [], readRecentAssistantMessages: () => [], hasPlayerStartedStory: () => false };
  const runtime = createTurnRuntime({ h: host, STATE: { creature: { entries: [] }, lastSnapshot: null }, chatVars, domains, pools,
    injection: {}, coordinator: {}, environmentExtensions: {}, phenologyExtensions: {}, prefsStore: { get: () => false, snapshot: () => ({}) }, readers, isActive: () => true });
  runtime.astariaApi.codex.manualRecord({ domain: 'weather', entryId: weather.entryId });
  const codex = runtime.astariaApi.codex.getDomainCodex('weather');
  assert.deepEqual(codex.manualUnlocked[weather.entryId], weather);
  assert.deepEqual(codex.unlocked[weather.name], { firstAt: '第7楼', region: '帝国腹地', sources: { story: true, memo: false, manual: false } });
});

test('domain codex repeated reads stay below the regression budget', () => {
  const makeEntries = (domain, count) => Array.from({ length: count }, (_, i) => ({ id: `${domain}:${i}`, entryId: `${domain}:${i}`, codexId: `${domain}:${i}`, name: `${domain}-${i}` }));
  const catalogs = { weather: { all: makeEntries('weather', 103) }, creature: { all: makeEntries('creature', 103) }, material: { all: makeEntries('material', 103) }, phenology: { all: makeEntries('phenology', 103) } };
  let vars = {};
  const host = { getVariables: () => vars, insertOrAssignVariables: patch => { vars = { ...vars, ...patch }; } };
  const chatVars = { getSnapshot: () => vars, getRevision: () => 0, invalidate() {}, run: fn => fn() };
  const domains = { getCatalog: id => catalogs[id] || { all: [] }, getEvaluatedState: () => ({}) };
  const pools = { getPoolPolicy: () => ({ enabled: true, modes: {}, mutedIds: [], global: {} }), readJournal: () => [], replay: () => ({}) };
  const readers = { getLatestMessageId: () => 0, readStatData: () => ({}), readOpeningHint: () => '', getOrCreateSeed: () => 'urgent',
    getEternalOverride: () => null, setEternalOverride() {}, getMageBias: () => null, setMageBias() {}, readChatSlice: () => [],
    readWakeWindow: () => [], readRecentUserMessages: () => [], readRecentAssistantMessages: () => [], hasPlayerStartedStory: () => false };
  const runtime = createTurnRuntime({ h: host, STATE: { creature: { entries: catalogs.creature.all }, lastSnapshot: null }, chatVars, domains, pools,
    injection: {}, coordinator: {}, environmentExtensions: {}, phenologyExtensions: {}, prefsStore: { get: () => false, snapshot: () => ({}) }, readers, isActive: () => true });
  const start = process.hrtime.bigint();
  for (let i = 0; i < 20; i++) for (const domain of ['weather', 'creature', 'material', 'plant', 'phenology']) runtime.astariaApi.codex.getDomainCodex(domain);
  const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(elapsed < 200, `codex reads took ${elapsed.toFixed(2)}ms`);
});

test('wake token budget accepts 4000 and rejects 4001', async () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, String(value)); return true; }, removeItem: key => values.delete(key) };
  const prefs = createSharedPrefsStore(createUiLayoutVault(storage), {});
  const saved = await prefs.setWakeQuotaConfig({ greenLightTokenBudget: 4000 });
  assert.equal(saved.greenLightTokenBudget, 4000);
  await assert.rejects(() => prefs.setWakeQuotaConfig({ greenLightTokenBudget: 4001 }), /Invalid wake quota/);
});

test('projectW3Narrative and virtual green light preserve full headers (name/category/grade/geo/source/reason) without ellipsis', () => {
  const { projectW3Narrative, buildVirtualGreenLightIndex, buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
  const longName = '辉耀星穹裂隙深渊结晶古树伴生秘银琥珀凝露矿脉原石样本超长全称测试';
  const longCat = '超稀有高阶炼金锻造与奥术魔导双系核心矿物材料分类测试';
  const longGrade = '传奇阶位第三序列高纯度王冠级炼金素材层级测试';
  const longOrigin = '奥古斯提亚北境凛风山脉白狼隘口深处终年不化冰川裂隙与地下暗河交界矿洞地带';
  const longSource = '栖息于极北万年冰脉深处的霜冠古龙蜕鳞与星陨秘银矿脉伴生矿床';
  const longReason = '极寒魔力潮汐与天帷星流星雨碎屑共鸣催化的深层矿脉伴生析出反应';
  const rawEntry = {
    id: `material:${longName}`,
    entryId: `material:${longName}`,
    name: longName,
    domain: 'material',
    fields: {
      材料分类: longCat,
      品质与层级: longGrade,
      常规产地: longOrigin,
      关联来源: longSource,
      外观特征: '晶体内封存着细碎星芒，触手微凉如冬夜山泉。'
    }
  };
  const projected = projectW3Narrative(rawEntry, { domain: 'material', revealSource: true });
  assert.ok(projected);
  assert.equal(projected.name, longName);
  assert.equal(projected.category, longCat);
  assert.equal(projected.grade, longGrade);
  assert.equal(projected.geoBrief, longOrigin);
  assert.equal(projected.source, longSource);
  assert.ok(!projected.name.includes('…') && !projected.geoBrief.includes('…') && !projected.source.includes('…'));

  const longHabitat = '奥古斯提亚极北永冻苔原冰裂深谷与白狼隘口高海拔暴风雪线交界岩壁巢穴地带';
  const monsterEntry = {
    id: 'creature:test-dragon',
    entryId: 'creature:test-dragon',
    codexId: 'creature:test-dragon',
    name: longName,
    domain: 'creature',
    subkind: 'monster',
    fragments: [
      { key: 'classification', text: longCat },
      { key: 'lifeLevel', text: longGrade },
      { key: 'habitat', text: longHabitat },
      { key: 'appearance', text: '双翼覆满冰晶银鳞。' }
    ]
  };
  const monsterProj = projectW3Narrative(monsterEntry, {
    domain: 'creature',
    subkind: 'monster',
    unlocked: true,
    litKeys: ['classification', 'lifeLevel', 'habitat', 'appearance']
  });
  assert.equal(monsterProj.geoBrief, longHabitat);
  assert.ok(!monsterProj.geoBrief.includes('…'));

  const index = buildVirtualGreenLightIndex([{ domain: 'material', entry: rawEntry }]);
  const res = buildWorldMaterialsPrompt({
    index,
    cues: [{ domain: 'material', entryId: rawEntry.entryId, question: longReason }],
    passiveBudget: 2000,
    activeBudget: 2000,
    estimateTokens: s => Math.ceil(String(s || '').length / 2)
  });
  assert.ok(res.text.includes(longName));
  assert.ok(res.text.includes(longCat));
  assert.ok(res.text.includes(longGrade));
  assert.ok(res.text.includes(longOrigin));
  assert.ok(res.text.includes(longReason));
  assert.ok(!res.text.includes('…'));
});

