'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createTurnCoordinator } = require('../src/turnCoordinator');
const { buildStandardEnvironment } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { createMaterialDomain, parseW3ResourceEntries, buildRegionalResources, computeRegionalPlantRumorPool,
  floraMaterialEntryGate } = require('../src/floraMaterialPool');
const { parseCreatureEntries } = require('../src/creatures');
const { creatureSelectRemoteHook } = require('../src/creaturePool');
const { entryCatalogDiagnostics } = require('../src/entryDiagnostics');
const { entryReferenceTokens } = require('../src/entryIdentity');
const { buildImpactIndex, collectImpactContributions, impactLinkerWake } = require('../src/impactBridge');
const { runVirtualGreenLightTurn, w3EntryRef } = require('../src/virtualGreenLight');
const { memoStorageBracketedLoreEntries } = require('../src/memoStorage');
const { matchAcquiredLoreEntries } = require('../src/dossierParser');

const domain = createMaterialDomain();
const definition = '叶尖缀着晶莹的细绒和薄霜，迎风展开细长花序，清香随风飘散，茎节泛出安静的冷色微光';
function card(name, code, fields = [], kind = '植物', alias = '') {
  return { comment: `[DLC][${kind}][${name}]`, _world: '新版手册', content: [
    code && `编号: ${code}`, alias && `外号: ${alias}`, `${name}:`, `  核心定义: ${definition}`,
    ...fields.map(field => `  ${field}`)
  ].filter(Boolean).join('\n') };
}
function pure(name, code, ...fields) { return card(name, code, ['刷新模式: 环境底色', ...fields]); }
function view(raw = '农田', tags = ['farmland']) {
  return { seed: '种子', time: { totalSlots: 61, totalDays: 15, periodId: 'noon', month: 5 },
    location: { raw, regionId: 'augustium', subRegionId: 'augustium_redhill', siteTags: tags, isOutdoor: true },
    ecology: { gateMode: 'wild', habitatSafety: 65 }, axes: { temperature: 45, mana: 50, moisture: 50 }, weather: { kind: 'clear' } };
}
function evaluate(catalog, envView = view(), args = {}) {
  return domain.evaluate({ catalog, envView, turnCtx: { msgId: 10 }, ...args });
}
function setup(cards) {
  const domains = createDomainRegistry();
  domains.registerDomain(domain);
  domains.ingest(cards);
  const pools = createPoolCodexService(domains, { getItem: () => null });
  const coordinator = createTurnCoordinator({ domains, pools, injection: {}, estimateTokens: estimateTextTokens });
  const run = (env, ctx = {}, history = []) => {
    const environment = buildStandardEnvironment(env);
    return coordinator.evaluateDomains({ msgId: 10, ...ctx }, environment, history, {},
      { environment, location: environment.location, time: environment.time, seed: environment.seed });
  };
  return { domains, pools, run, catalog: domains.getCatalog('material') };
}

test('resource IDs preserve packed/loose leading zeros, aliases and legacy fallback without changing the wire name', () => {
  const plant = card('青羽', '002', ['出现地貌: 农田'], '植物', '旧青羽');
  const packed = { comment: '[DLC][总集][植物]', content: `=== ${plant.comment} ===\n${plant.content}` };
  const catalog = parseW3ResourceEntries([packed, card('青羽丝', '002', ['出现大区: 全大陆'], '材料'),
    card('散装旧草', '', ['出现地貌: 草原'])]);
  const [leaf, old] = catalog.plants;
  assert.equal(leaf.code, '002');
  assert.equal(leaf.id, 'plant:002');
  assert.equal(leaf.entryId, leaf.stableId);
  assert.equal(leaf.w3Id, leaf.legacyW3Id);
  assert.notEqual(leaf.w3Id, leaf.stableId);
  assert.equal(w3EntryRef(leaf).entryId, 'plant:002');
  assert.equal(catalog.byId['material:002'].name, '青羽丝');
  assert.equal(old.entryId, old.w3Id);
  assert.deepEqual(entryCatalogDiagnostics(id => id === 'material' ? catalog : null), []);
  const collect = message => domain.collectTurnEvents({ turnCtx: { msgId: 7, allowCollect: true,
    chat: [{ role: 'assistant', message }] }, catalog, evalResult: {} });
  assert.deepEqual(collect('在风里看见『旧青羽』。').map(e => e.entryId), ['plant:002']);
  assert.deepEqual(collect('编号『plant:002』和『002』。'), []);
});

test('catalog validation sees pure entries, counts dual once and diagnoses duplicate codes and dangling sources', () => {
  const { domains } = setup([pure('碎星草', 'B001'), card('同号草', 'B001', ['兼任底色: 是']),
    card('绒线', 'B001', ['来源生物: creature:404#旧名', '出现大区: 全大陆'], '材料')]);
  const issues = entryCatalogDiagnostics(id => domains.getCatalog(id));
  assert.deepEqual(issues.filter(d => d.code === 'DUPLICATE_ENTRY_CODE').map(d => d.name).sort(), ['同号草', '碎星草'].sort());
  assert.ok(issues.some(d => d.code === 'UNKNOWN_REFERENCE_ID' && d.fieldPath === '来源生物' && d.name === '绒线'));
  const missing = evaluate(domains.getCatalog('material'), view(), { poolPolicy: { satisfiedSourceCreatures: ['creature:404'] } });
  assert.equal(missing.rows.find(row => row.name === '绒线').reason, 'source-creature-unsatisfied');
});

test('material impact directives and plant remote hooks resolve code, stableId, alias and stale # comments', () => {
  const catalog = parseW3ResourceEntries([card('新版晶露', '002', ['出现大区: 全大陆'], '材料', '旧晶露')]);
  const index = buildImpactIndex({ material: catalog });
  const collect = impactText => collectImpactContributions([{ sourceDomain: 'weather', entry: { name: '晴昼', impactText } }],
    index, { ...view().location, appliesAtSlot: 61 });
  for (const token of ['002#旧备忘', 'material:002', '旧晶露']) {
    const hit = collect(`材料:${token}↓0.10`);
    const source = { impactText: `材料:${token}↓0.10` };
    const [legacy] = impactLinkerWake([source], { material: catalog });
    assert.equal(legacy.target.stableId, 'material:002');
    assert.equal(legacy.multiplier, .1);
    assert.deepEqual(impactLinkerWake([source], { material: catalog }, [{ name: '新版晶露' }]), []);
    assert.deepEqual(hit.diagnostics, []);
    assert.equal(hit.contributions[0].targetName, '新版晶露');
    assert.equal(hit.contributions[0].entryId, 'material:002');
    const row = evaluate(catalog, view(), { signalCtx: { activeImpacts: hit.contributions } }).rows[0];
    assert.equal(row.weight, row.baseWeight * .1);
  }
  const other = card('新版晶露', '003', ['出现大区: 全大陆'], '材料');
  const sameNames = parseW3ResourceEntries([other, card('新版晶露', '002', ['出现大区: 全大陆'], '材料')]);
  const guaranteed = collect('材料:material:002#备忘[必现]').contributions;
  assert.equal(guaranteed[0].guaranteed, true);
  assert.deepEqual(evaluate(sameNames, view(), { signalCtx: { activeImpacts: guaranteed } }).pickedIds, ['material:002']);
  assert.equal(collect('材料:999#遗漏↓0.10').diagnostics[0].code, 'UNKNOWN_REFERENCE_ID');
  const localEventTokens = entryReferenceTokens({ name: '雾汐', code: '011', stableId: 'phenology:011', aliases: ['旧潮'] });
  for (const token of ['011', 'phenology:011#旧备忘', '雾汐', '旧潮']) {
    const entry = { name: '潮花', subkind: 'plant', distantHook: `叶尖微垂；在“${token}”: 枝头浮现银光` };
    assert.equal(creatureSelectRemoteHook(entry, { localEventTokens }).text, '枝头浮现银光');
    assert.equal(creatureSelectRemoteHook(entry).text, '叶尖微垂');
  }
});

test('source creature identity gates material drops by actual picked ID, without relying on the memo name', () => {
  const creatures = parseCreatureEntries([card('岩蛛', '003', ['真名: 岩蛛', '生物分类: 自然-虫类', '栖息地貌: 森林', '生命层级: 1'], '魔物', '白蛛')]);
  const refs = ['003#错别名', 'creature:003', '白蛛', '岩蛛', '008、003'];
  const catalog = parseW3ResourceEntries(refs.map((ref, i) => card(`蛛丝${i}`, `T${i}`, ['出现大区: 全大陆', `来源生物: ${ref}`], '材料')));
  const run = id => evaluate(catalog, view(), { signalCtx: { creatureCatalog: { all: creatures }, creaturePickedIds: [id] } }).rows;
  assert.equal(catalog.materials.length, refs.length);
  assert.ok(run('creature:004').every(r => r.reason === 'source-creature-unsatisfied'));
  for (const row of run('creature:003')) {
    assert.equal(row.localGatePassed, true);
    assert.deepEqual(row.source, { found: true, displayName: '岩蛛', entryId: 'creature:003' });
    assert.equal(row.sourceCreature, '岩蛛');
  }
});

test('real resource journal read and append migrate old aliases and packed title pairs after cutoff, preserving earliest sections', () => {
  const { pools, catalog } = setup([card('雾羽', '001', ['出现地貌: 森林'], '植物', '旧雾羽'),
    card('石髓', '001', ['出现地貌: 山地'], '材料'), card('旧草', '', ['出现地貌: 森林'])]);
  const key = 'astaria_domain_material_journal';
  const event = (entryId, floor, op = 'near') => ({ domain: 'material', entryId, floor, op });
  const oldPair = 'creature:plant:["旧版手册","[DLC][植物][旧雾羽]"]';
  const original = [event(oldPair, 1, 'worldAppear'), event('旧雾羽', 3), event('石髓', 4, 'acquire'),
    event(catalog.plants[0].legacyW3Id, 5), event(catalog.plants[1].w3Id, 6), { ...event('雾羽', 7, 'booksInfo'), key: 'usage' }];
  const vars = { [key]: original };
  const replay = floor => pools.replay('material', pools.readJournal('material', vars, floor));
  assert.equal(pools.readJournal('material', vars, 1)[0].entryId, 'plant:001');
  assert.deepEqual(replay(2).seen, []);
  assert.deepEqual(replay(6).seen, ['plant:001', 'material:001', catalog.plants[1].w3Id]);
  assert.deepEqual(replay(6).sectionFloors['plant:001'], { appearance: 3, growth: 3 });
  assert.equal(replay(7).sectionFloors['plant:001'].usage, 7);
  const saved = pools.stageEvents('material', vars, [event('雾羽', 5)], 5);
  assert.deepEqual(saved.patch[key].map(e => e.entryId), ['plant:001', 'plant:001', 'material:001', 'plant:001']);
  assert.equal(vars[key][0].entryId, oldPair);
  assert.equal(vars[key][1].entryId, '旧雾羽');
});

test('pure scenery is physically absent from every public resource list, rumor, lookup, receipt and tag/inventory path', () => {
  const { catalog, run } = setup([pure('微光苔', 'B001'), { ...pure('停用草', 'B002'), disable: true }]);
  assert.equal(catalog.ambientPlants.length, 2);
  const [entry] = catalog.ambientPlants;
  assert.equal(entry.admission.channel, 'ambient_base');
  assert.equal(entry.admission.poolEligible, true);
  for (const list of [catalog.all, catalog.plants, catalog.enabled, catalog.materials, Object.values(catalog.byId),
    domain.wakeCatalogRows({ catalog }), computeRegionalPlantRumorPool(catalog.ambientPlants, view()),
    memoStorageBracketedLoreEntries('『微光苔』', catalog.ambientPlants), matchAcquiredLoreEntries(['潮湿的微光苔'], catalog.ambientPlants)]) assert.deepEqual(list, []);
  const turnCtx = { msgId: 10, allowCollect: true, statData: { inventoryItems: ['潮湿的微光苔'] },
    chat: [{ role: 'assistant', message: '『微光苔』<world_appear>微光苔</world_appear><books_info>微光苔|核心定义</books_info>' }] };
  const evalResult = evaluate(catalog, view(), { turnCtx });
  assert.deepEqual(domain.collectTurnEvents({ catalog, turnCtx, evalResult }), []);
  assert.deepEqual(evalResult.rows, []);
  assert.deepEqual(evalResult.pickedIds, []);
  assert.equal(evalResult.plantPoolSummary.randomPoolCount, 0);
  const { outputs, delivery } = run(view(), { userText: '寻找微光苔', wakeConfig: { capPlant: 0, greenLightMaxTotal: 0 } });
  assert.match(outputs.material.ambientText, /微光苔/);
  assert.equal(delivery.text, `<world_materials>\n${outputs.material.ambientText}\n</world_materials>`);
  assert.doesNotMatch(delivery.text, /停用草|plant:B001|<world_appear>|<books_info>/);
  assert.equal(delivery.tokens, estimateTextTokens(delivery.text));
  assert.deepEqual(delivery.receipts, []);
  assert.deepEqual(delivery.greenLightKeys, []);
  assert.deepEqual(delivery.resourceKeys, []);
  assert.equal(run(view(), { pureChassisMode: true }).outputs.material.ambientText, '');
});

test('dual plants remain collectible and in the ordinary pool; projected scenery consumes no wake quota or seen status', () => {
  const catalog = parseW3ResourceEntries([card('黄绒花', '057', ['兼任底色: 是', '出现地貌: 农田', '特性与用途: 禁露用途',
    '配图: https://example.org/plant.webp']), card('灵花', '058', ['出现地貌: 农田'])]);
  const [dual] = catalog.plants;
  assert.equal(dual, catalog.ambientPlants[0]);
  assert.equal(dual.ambientRole, 'dual');
  assert.equal(dual.admission.channel, 'plant_pool');
  assert.equal(dual.imageUrl, 'https://example.org/plant.webp');
  assert.equal(catalog.all.length, 2);
  const turnCtx = { msgId: 10, userText: '采集药草' };
  const result = evaluate(catalog, view(), { turnCtx });
  assert.equal(result.resourceIntent, true);
  assert.equal(result.plantPoolSummary.wildAppearChance, 0);
  assert.equal(result.plantPoolSummary.randomPoolCount, 2);
  assert.match(result.ambientText, /黄绒花/);
  assert.doesNotMatch(result.ambientText, /禁露用途|https|『黄绒花』/);
  assert.deepEqual(domain.collectTurnEvents({ turnCtx, evalResult: result, catalog }), []);
  assert.deepEqual(domain.collectTurnEvents({ turnCtx: { ...turnCtx, statData: { inventoryItems: ['黄绒花'] } }, evalResult: result, catalog })
    .map(e => [e.entryId, e.op]), [['plant:057', 'acquire']]);
  const seen = evaluate(catalog, view(), { journalState: { seen: [dual.id] } });
  assert.equal(seen.plantPoolSummary.randomPoolCount, 1);
  assert.equal(seen.ambientText, result.ambientText);
  const args = { catalogRows: domain.wakeCatalogRows({ catalog }), userText: '查看灵花', estimateTokens: estimateTextTokens,
    config: { capPlant: 1, greenLightMaxTotal: 1 } };
  const baseline = runVirtualGreenLightTurn(args);
  const plus = runVirtualGreenLightTurn({ ...args, ambientText: result.ambientText });
  assert.equal(baseline.receipts.length, 1);
  assert.deepEqual(plus.receipts, baseline.receipts);
  assert.equal(plus.receipts[0].ref.entryId, 'plant:058');
  assert.ok(plus.text.startsWith(`<world_materials>\n${result.ambientText}\n`));
  assert.equal(plus.tokens, estimateTextTokens(plus.text));
});

test('wild outdoor gates fail closed; local biome is hard only on the ambient track, with natural road fallback', () => {
  const catalog = parseW3ResourceEntries([pure('田梗', 'B001', '出现地貌: 农田'),
    card('水丝草', 'B002', ['环境底色: 兼任', '出现地貌: 河湖'])]);
  const here = view();
  for (const [mode, outdoor, raw] of [['city', true, '街道'], ['city', true, '城内'], ['sanctuary', true, '结界圣域'],
    ['wild', false, '旅馆'], ['wild', undefined, '农田'], [null, true, '农田']]) {
    const env = { ...here, location: { ...here.location, raw, isOutdoor: outdoor }, ecology: { gateMode: mode } };
    assert.equal(evaluate(catalog, env).ambientText, '');
  }
  const text = (raw, tags) => evaluate(catalog, view(raw, tags)).ambientText;
  for (const road of ['官道', '道路']) assert.match(text(road, ['road', 'town']), /田梗/);
  assert.match(text('草地-农田', ['river', 'farmland']), /田梗/);
  assert.doesNotMatch(text('草地-农田', ['river', 'farmland']), /水丝草/);
  assert.match(text('河湖', ['river']), /水丝草/);
  for (const raw of ['沙漠', '海洋', '洞窟', '沼泽']) assert.equal(text(raw, []), '');
  assert.equal(floraMaterialEntryGate(catalog.ambientPlants[0], view('河湖', ['lake'])).terrain.hardGate, true);
  assert.equal(floraMaterialEntryGate(catalog.plants[0], here).terrain.hardGate, false);
  assert.equal(evaluate(catalog, here, { poolPolicy: { plantEnabled: false } }).ambientText, '');
  assert.match(evaluate(catalog, here, { poolPolicy: { materialEnabled: false } }).ambientText, /田梗/);
  assert.equal(evaluate(catalog, here, { poolPolicy: { mutedIds: ['plant:B001'] } }).ambientText, '');
  const { run } = setup([pure('水纹花', 'B003', '出现地貌: 河湖')]);
  const empty = run(here).delivery;
  assert.equal(empty.text, '');
  assert.equal(empty.tokens, 0);
  assert.match(evaluate(parseW3ResourceEntries([pure('石衣', 'B004', '出现地貌: 洞窟')]), view('洞窟', [])).ambientText, /石衣/);
});

test('deterministic sampling always yields 1–2 distinct herbs plus at most one local tree; no tree fallback', () => {
  const herbs = ['春芽', '青苗', '香叶'].map((name, i) => pure(name, `H${i}`, '出现地貌: 农田'));
  const tree = (name, field) => card(name, name === '银冠' ? 'T1' : 'T2', ['刷新模式: 基础底色', field]);
  const catalog = parseW3ResourceEntries([...herbs, tree('银冠', '底色槽位: 树木'), tree('翠冠', '植物分类: 魔法乔木-阔叶乔木'),
    pure('枯苗', 'H4', '稀有权重: 0')]);
  const counts = new Set(), trees = new Set();
  for (let i = 0; i < 64; i++) {
    const env = { ...view(), seed: `种子${i}` };
    const text = evaluate(catalog, env).ambientText;
    assert.equal(evaluate(catalog, env, { turnCtx: { msgId: 45, userText: '采集' } }).ambientText, text);
    const picked = text.match(/春芽|青苗|香叶/g) || [];
    const woody = text.match(/银冠|翠冠/g) || [];
    assert.ok(picked.length === 1 || picked.length === 2);
    assert.equal(new Set(picked).size, picked.length);
    assert.equal(woody.length, 1);
    assert.doesNotMatch(text, /枯苗/);
    assert.ok(estimateTextTokens(text) <= 120);
    counts.add(picked.length); trees.add(woody[0]);
  }
  assert.equal(counts.size, 2);
  assert.equal(trees.size, 2);
  const noTree = parseW3ResourceEntries([...herbs, pure('远树', 'T1', '植物分类: 木本', '出现地貌: 河湖')]);
  assert.doesNotMatch(evaluate(noTree).ambientText, /远树/);
  assert.match(evaluate(catalog, view('森林', ['forest'])).ambientText, /银冠|翠冠/);
});

test('entry detail becomes a short single-line anchor only for consecutive generated floors in the same habitat', () => {
  const catalog = parseW3ResourceEntries([pure('风羽草', '001'), pure('青白木', '002', '植物分类: 林木')]);
  const here = view(), changed = view('森林', ['forest']);
  const prior = (msgId, environment, generated = true) => ({ msgId, generated, snapshot: { environment } });
  const project = history => evaluate(catalog, here, { history }).ambientText;
  const full = project([]), short = project([prior(8, here), prior(9, changed, false), prior(10, changed), prior(14, changed)]);
  assert.match(full, /非剧情焦点无需每轮点名，严禁加『』或任何标签/);
  assert.ok(estimateTextTokens(full) <= 120);
  assert.ok(!short.includes('\n') && short.length < full.length);
  assert.ok(estimateTextTokens(short) >= 25 && estimateTextTokens(short) <= 45);
  for (const name of ['风羽草', '青白木']) assert.match(short, new RegExp(`${name}·[^ /]{6,10}(?: / |$)`));
  const single = evaluate(parseW3ResourceEntries([pure('独穗', 'H00')]), here, { history: [prior(8, here)] }).ambientText;
  assert.ok(estimateTextTokens(single) >= 25 && estimateTextTokens(single) <= 45);
  assert.equal(project([prior(8, changed), prior(3, here)]), full);
  assert.equal(project([prior(8, { ...here, ecology: { gateMode: 'city' } })]), full);
  assert.equal(project([prior(8, { ...here, location: { ...here.location, subRegionId: 'augustium_capital' } })]), full);
});

test('destructive active disasters suppress scenery unless explicitly compatible; harmless or ended events do not', () => {
  const catalog = parseW3ResourceEntries([pure('白蕊', 'B01'), pure('灰芽', 'B02', '天色前提: 余烬之潮', '底色槽位: 树木')]);
  const special = { name: '余烬之潮', kind: 'disaster', stage: '爆发', summary: '草木焚毁枯死，地表焦黑' };
  const weather = { ...view(), specialKind: 'disaster', hasDisaster: true, weatherEffects: [{ name: special.name, kind: 'disaster' }] };
  const run = hit => evaluate(catalog, weather, { snapshot: { currentRegion: { special: hit } } }).ambientText;
  assert.doesNotMatch(run(special), /白蕊/);
  assert.match(run(special), /灰芽/);
  assert.match(run({ ...special, stage: '平息' }), /白蕊/);
  assert.match(run({ ...special, summary: '天空回荡巨响' }), /白蕊/);
  const ordinary = parseW3ResourceEntries([pure('白蕊', 'B01', '天色前提: 晴朗')]);
  const snapshot = { currentSubRegion: { special }, currentRegion: { special: null } };
  assert.equal(evaluate(ordinary, { ...weather, weather: { kind: 'clear', label: '晴朗' } }, { snapshot }).ambientText, '');
  assert.equal(evaluate(catalog, { ...view(), weather: { tier: 'disaster', label: '草木枯死' } }).ambientText, '');
});

test('only sampled family or subclass promotes ordinary plant weights once and never revives a blocked row', () => {
  const catalog = parseW3ResourceEntries([pure('苍穗', 'B01', '科属: 禾本科', '植物分类: 农作物-谷物', '出现地貌: 农田'),
    pure('远花', 'B02', '科属: 菊科', '出现地貌: 河湖'),
    ...['植物分类: 魔法植物-禾本科草本', '植物分类: 异变作物-谷物', '科属: 菊科', '植物分类: 农作物-果实',
      '科属: 禾本科\n  时令: 8月', '科属: 禾本科\n  三维约束:\n    寒暑: [80, 90]'].map((field, i) =>
      card(`灵草${i}`, `F${i}`, [field, '出现地貌: 农田', '稀有权重: 0.4']))]);
  const result = evaluate(catalog);
  assert.deepEqual(result.rows.map(r => r.kinAffinity), [1.35, 1.35, 1, 1, 1, 1]);
  const base = .4 * 1.5;
  assert.deepEqual(result.rows.map(r => r.weight), [base * 1.35, base * 1.35, base, base, 0, 0]);
  assert.equal(result.plantPoolSummary.randomPoolCount, 4);
  assert.ok(Math.abs(result.rows.reduce((sum, row) => sum + row.probability, 0) - .34) < 1e-10);
  const seen = buildRegionalResources({ catalogs: catalog, site: view(), seenIds: ['plant:F0'] });
  assert.equal(seen.rows[0].kinAffinity, 1);
  assert.equal(seen.rows[0].randomPoolEligible, false);
  assert.equal(seen.rows[1].kinAffinity, 1.35);
});

test('ambient gate respects explicit region, month, period, sky and axis, including malformed and unresolved rules', () => {
  const cards = [pure('午穗', '001', '出现大区: augustium', '时令: 5月', '出现时段: 中午', '天色前提: 晴朗', '三维约束:\n    寒暑: [40, 60]'),
    pure('坏轴', '002', '三维约束:\n    寒暑: [90, 10]'), pure('错地貌', '003', '出现地貌: 失效标签')];
  const catalog = parseW3ResourceEntries(cards), here = view();
  assert.match(evaluate(catalog).ambientText, /午穗/);
  assert.doesNotMatch(evaluate(catalog).ambientText, /坏轴|错地貌/);
  for (const change of [{ location: { ...here.location, regionId: 'nosgard', subRegionId: 'nosgard_valleys' } },
    { time: { ...here.time, month: 1 } }, { time: { ...here.time, periodId: 'night' } }, { weather: { kind: 'rain' } },
    { axes: { temperature: 61 } }]) assert.equal(evaluate(catalog, { ...here, ...change }).ambientText, '');
});

test('unmodified main worldbook runs through coordinator with no implicit ambient opt-in or duplicate resource IDs', () => {
  const world = require('../worldbooks/世界的世界书.json');
  const { catalog, run } = setup(Object.values(world.entries));
  assert.ok(catalog.plants.length && catalog.materials.length);
  assert.ok(catalog.plants.every(e => e.stableId === `plant:${e.code}` && e.code));
  assert.ok(catalog.materials.every(e => e.stableId === `material:${e.code}` && e.code));
  assert.equal(catalog.byId['material:002'].name, '矿泉水');
  assert.equal(catalog.byId['material:043'].name, '纯水');
  assert.equal(catalog.all.length, Object.keys(catalog.byId).length);
  assert.deepEqual(catalog.all.flatMap(e => e.diagnostics.filter(d => d.severity === 'error')), []);
  assert.deepEqual(catalog.ambientPlants, []);
  const result = run(view());
  assert.equal(result.outputs.material.ambientText, '');
  assert.equal(result.outputs.material.rows.length, catalog.all.length);
  assert.doesNotMatch(result.delivery.text, /【环境底色】/);
});
