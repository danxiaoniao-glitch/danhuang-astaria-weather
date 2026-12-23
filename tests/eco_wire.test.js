'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ecologyWire } = require('./eco_wire_fixture');
const { estimateTextTokens, STORY_YIELD_RULE } = require('../src/bridge');
const { ecologyPublicFeature, parseCreatureEntries, parseWorldAppearAndBooksInfoTags, plantRemoteKey, BOOKS_INFO_RULE_TEXT, BOOKS_INFO_LOCKED_SECTION_TEXT } = require('../src/creatures');
const { buildCreatureBluePrompt } = require('../src/creaturePool');
const { buildPlantEcologySlice, computeRegionalPlantRumorPool, parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { PLANT_WILD_SIGHTING_SLICES } = require('../src/catalog/creatureEcologyCatalog');
const { worldbook, readPack214 } = require('./pack5in1_turn_fixture');
const { plants } = parseW3ResourceEntries(worldbook);
const marker = '【区域生态名录·客观背景】';
const roster = text => text.split(marker)[1].split('</creature_ecology>')[0];
const woke = vars => vars.astaria_weather_history.at(-1).domains.material.wake.passiveKeys;

test('daily and news turns inject a bounded, named background without a random or passive hit', async () => {
  const pack = readPack214();
  const { plants } = parseW3ResourceEntries(pack);
  const books = [...pack, ...Object.values(require('../docs/命定拓展-魔兽拓展_已配图.json').entries)];
  for (const [message, count] of [['出发。', 1], ['在酒馆看看公告栏的采药委托。', 2]]) {
    const { vars, api } = await ecologyWire({ message, books });
    const creatures = api.domains.getCatalog('creature').all;
    assert.equal(creatures.length, 155);
    assert.equal(creatures.filter(row => !row.disabled).length, 154);
    assert.deepEqual(creatures.filter(row => row.disabled).map(row => [row.name, row.category, row.admission.poolEligible]),
      [['潮陆裂天·本体', '事件总纲', false]]);
    assert.equal(api.domains.getCatalog('material').plants.length, 43);
    const text = vars.astaria_creature_inject.text;
    assert.doesNotMatch(text, /潮陆裂天/);
    assert.ok(text.startsWith(`<creature_ecology>\n${marker}`));
    assert.equal(text.split(marker).length, 2);
    assert.equal(vars.astaria_inject_material.text, '');
    assert.deepEqual(woke(vars), []);
    assert.match(text, /仅供告示\/酒桌\/委托点缀；对仅见本名录未在场项，勿编未知、勿凭名录出<world_appear>\/<books_info>/);
    assert.doesNotMatch(text, /当地植株|切面参考|xerophytic_volcanic|、无、|近郊·大陆外海岸线地区与近海/);
    const rows = api.domains.getEvaluatedState('material').plantRumorRows;
    assert.equal(rows.length, count);
    assert.equal(plants.filter(row => text.includes(`｜${row.name}｜`)).length, count);
    for (const { entry } of rows) {
      assert.ok(text.includes(`｜${entry.name}｜${entry.grade}｜`));
      assert.ok(!api.codex.getDomainCodex('plant').unlocked[entry.id]);
    }
    for (const { label } of Object.values(PLANT_WILD_SIGHTING_SLICES)) assert.ok(!text.includes(label));
    assert.match(text, /苍羽隼｜Tier 2｜以高速俯冲和精准猎杀闻名.*（关联材料：苍羽隼落羽、苍羽隼爪）/);
  }
});

test('Valencia uses the mounted commission roster only in the regional background, never as a discovery', async () => {
  const originalPack = worldbook.some(row => row.comment === '[DLC][天气][世界天象总览] v2.1.4');
  const { vars, api } = await ecologyWire({ books: worldbook, location: '瓦伦蒂亚内城', message: '来一份冒险委托' });
  const text = vars.astaria_creature_inject.text;
  const lines = roster(text).split('\n').filter(line => /^- [^｜]+｜[^｜]+｜Tier /.test(line));
  assert.equal(lines.length, originalPack ? 1 : 3);
  const outside = lines.filter(line => line.includes('城外·'));
  assert.equal(outside.length, originalPack ? 0 : 3);
  const catalog = api.domains.getCatalog('creature').all;
  const codex = api.codex.getDomainCodex('creature');
  for (const line of outside) {
    const name = line.split('｜')[1];
    const entry = catalog.find(row => row.name === name);
    assert.ok(entry && entry.v2GeoScope.places.length === 0);
    assert.ok(!codex.unlocked[entry.codexId]);
    assert.ok(!text.split(marker)[0].includes(name));
  }
  assert.deepEqual(woke(vars), []);
});

test('four named monsters plus a plant deliver 2+1 inside the default 800-token incremental budget and retain receipts', async () => {
  const { vars, api } = await ecologyWire({ message: '打听云帆信鸥、暴潮海龙、月之麋鹿、诺斯加德大雪熊和迷迭香。' });
  const text = vars.astaria_creature_inject.text, material = vars.astaria_inject_material.text;
  const delivery = api.domains.getEvaluatedState('material').virtualGreenLight;
  assert.equal(delivery.creatureText, text);
  assert.deepEqual(woke(vars), delivery.greenLightKeys);
  assert.equal(woke(vars).filter(key => key.startsWith('creature:monster:')).length, 2);
  assert.equal(woke(vars).filter(key => key.startsWith('creature:plant:')).length, 1);
  const passive = text.replace(/【区域生态名录·客观背景】[\s\S]*?(?=<\/creature_ecology>)/, '');
  assert.ok(estimateTextTokens(passive) + estimateTextTokens(material) <= 800);
  assert.match(passive, /北境淳朴民生保持着奇妙的共生默契/);
  assert.match(passive, /云帆信鸥.*解锁:名未\/貌未\n- 公开传闻：Tier 2；.*关联材料：信鸥脱落云羽、鸥鸣骨/);
  assert.match(passive, /- 未解锁小标题（.*）：.*外观特征/);
  assert.match(material, /迷迭香.*解锁:名未\/貌未/);
  assert.match(material, /- 未解锁小标题（.*）：.*外观特征/);
  assert.equal((text + material).split(BOOKS_INFO_RULE_TEXT).length - 1, 1);
  for (const forbidden of [BOOKS_INFO_LOCKED_SECTION_TEXT, '不出<books_info>', '禁报<books_info>', '、无、', '海岸、海洋、空域、城镇、圣地']) assert.ok(!(text + material).includes(forbidden));
  for (const row of delivery.receipts) {
    const entry = api.domains.getCatalog(row.ref.subkind === 'plant' ? 'material' : 'creature').all
      .find(item => (item.codexId || item.id) === row.ref.entryId);
    assert.ok(!roster(text).includes(`｜${entry.name}｜`));
  }
});

test('simultaneous far sightings beat named wakes; accepted wakes beat a fresh background draw', async () => {
  const { vars, api } = await ecologyWire({ location: '世界树地区', seed: 'v51-3', message: '提到余烬跳火、血根草、林鹿、夜莺草。' });
  const text = vars.astaria_creature_inject.text, material = vars.astaria_inject_material.text;
  const state = api.domains.getEvaluatedState('material');
  assert.equal(state.plantFar.name, '血根草');
  const expectedHook = '将熄的灶膛与锻炉余热沟边，一团拳头大小的橘红小火苗忽地弹起半尺高，下方几缕短焰像小脚丫似的颠颠跳向那块刚掉出来的干木炭';
  assert.ok(text.includes(`\n- 远景动静：${expectedHook}\n`));
  assert.equal(text.split(expectedHook).length - 1, 1, 'matched monster hook appears only in the foreground');
  assert.match(text, /^元素\|余烬跳火\|尚未解锁\|解锁:名未\/貌未$/m);
  assert.equal(state.virtualGreenLight.creatureText, text);
  assert.match(material, /植物\|远植-[a-z0-9]+\|[^|]+；切面参考:[^|]+\|尚未解锁\|解锁:名未\/貌未/);
  assert.doesNotMatch(material, /血根草|药用|剥开|烘烤|xerophytic_volcanic/);
  assert.doesNotMatch(material.split('- 【植物｜夜莺草】')[0], /特性与用途/);
  const key = plantRemoteKey(state.plantFar);
  const monster = api.domains.getCatalog('creature').all.find(row => row.name === '余烬跳火');
  const parsed = parseWorldAppearAndBooksInfoTags(`<world_appear>${monster.name}</world_appear><world_appear>${key}</world_appear><books_info>${key}|外观特征</books_info>`, [monster, state.plantFar]);
  assert.deepEqual(parsed.worldAppear, [monster, state.plantFar]);
  assert.deepEqual(parsed.booksInfo, []);
  assert.equal(woke(vars).length, 2);
  assert.match(text, /林鹿（传闻局部认知/);
  assert.match(material, /【植物｜夜莺草】/);
  assert.doesNotMatch(roster(text), /余烬跳火|血根草|林鹿|夜莺草/);
  assert.doesNotMatch(woke(vars).join('\n'), /余烬跳火|血根草/);
});

test('plant rotation keeps seen rows eligible, honors exclusions and habitat-gates substrate and dew', () => {
  const wheat = plants.find(entry => entry.name === '丰收祝圣金麦');
  const site = { location: { regionId: 'solentis', subRegionId: 'solentis_throne', raw: '索伦蒂斯王城' }, time: { month: 5, totalDays: 4 } };
  const draw = (day, options) => computeRegionalPlantRumorPool(plants, { ...site, time: { ...site.time, totalDays: day } }, { broad: true, ...options }).map(row => row.entry.id);
  const first = draw(4);
  assert.equal(first.length, 2);
  assert.deepEqual(draw(5, { seenIds: first }), first);
  assert.ok(draw(4, { excluded: new Set(first) }).every(id => !first.includes(id)));
  assert.ok(new Set(Array.from({ length: 24 }, (_, i) => draw(i)).flat()).size > 2);
  assert.deepEqual(draw(4, { sourceBlocked: () => true }), []);
  const slices = (entry, raw) => new Set(Array.from({ length: 256 }, (_, i) => buildPlantEcologySlice(entry, { location: { raw } }, `s${i}`).key));
  assert.ok(!slices(wheat, '普通农田').has('substrate_frame'));
  assert.ok(!slices(wheat, '草地').has('substrate_frame'));
  assert.ok(!slices({ ...wheat, ecologicalTraits: ['xerophytic_volcanic'] }, '火山').has('dew_rain_frost'));
  assert.equal(slices({ ...wheat, fields: { 出现地貌: '岩壁' } }, '遗迹石壁').size, 7);
});

test('public summaries prefer nature, fall back to appearance, and never copy drop prose', () => {
  const deer = parseCreatureEntries(worldbook).find(entry => entry.name === '月之麋鹿');
  assert.match(ecologyPublicFeature(deer), /具庇护弱小鹿群的天性/);
  const row = { ...deer, fields: { 核心定义: '无', 外观特征: '浅灰色', 材料价值: '秘密掉落' } };
  const card = buildCreatureBluePrompt(row, [], { unlocked: false });
  assert.match(card, /浅灰色/);
  assert.doesNotMatch(card, /秘密掉落|尚未解锁/);
});

test('near encounters preserve only broad regional rosters and defer player priority to the weather slot', async () => {
  const { runtime, vars, messages, api } = await ecologyWire({ location: '索伦蒂斯王城', message: '在街头漫步。' });
  const falcon = api.domains.getCatalog('creature').all.find(e => e.name === '苍羽隼');
  assert.ok(falcon);

  // Trigger pendingNear on completed assistant floor 1, then send user floor 2 -> near prompt injected, regional rumor roster skipped!
  const q1 = await api.codex.triggerNearInspection(falcon.name, 1);
  assert.equal(q1?.status, 'pendingNear');
  messages.push({ role: 'user', message: '走上前仔细观察这只禽鸟。' });
  await runtime.syncLatest(false, { skipCodex: true });
  const nearText = vars.astaria_creature_inject.text;
  assert.match(nearText, /苍羽隼.*（近距遭遇）/);
  assert.equal(nearText.includes(marker), false, 'near encounter without broad rumor cue must skip regional rumor roster');
  const assertYieldAndWire = text => {
    const weather = vars.astaria_weather_inject.text;
    assert.equal(weather.split(STORY_YIELD_RULE).length - 1, 1, 'weather text owns the sole player-priority rule');
    assert.ok(!text.includes(STORY_YIELD_RULE));
    assert.doesNotMatch(text, /\[自由让步\]|以玩家(?:正文)?为(?:先|准)/);
    assert.equal(api.domains.getEvaluatedState('material').virtualGreenLight.creatureText, text);
  };
  assertYieldAndWire(nearText);

  // Broad commission turn even during near encounter -> preserves regional rumor roster!
  messages[messages.length - 1] = { role: 'user', message: '对照公会公告栏上的悬赏委托观察这只禽鸟。' };
  await runtime.syncLatest(false, { skipCodex: true });
  assert.equal(vars.astaria_creature_inject.text.includes(marker), true, 'broad commission cue retains regional rumor roster even on near turn');
  assertYieldAndWire(vars.astaria_creature_inject.text);
});
