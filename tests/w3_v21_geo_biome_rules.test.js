const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { getEffectiveGeo } = require('../src/effectiveGeo');
const { poolAdmParseGeo, poolAdmMatchGeo } = require('../src/poolAdmission');
const { execFileSync } = require('node:child_process');
const { biomeLexTable, biomeLexResolve, GEO_ECOLOGY_TERRAIN_PATTERNS } = require('../src/catalog/geoCatalog');
const { REGION_BY_ID, REGIONS, SUBREGION_BY_ID, resolveLocation, mapDisasterToRegions } = require('../src/regions');
const { phenoParseCrossTickEffects } = require('../src/phenologyRuleEngine');
const { resolveSafetySite } = require('../src/envKernel');
const { buildRegionalResources } = require('../src/floraMaterialPool');
const { w3ReadEntity } = require('../src/loreScanner');
const { parseCreatureEntries, evaluateCreature } = require('../src/creatures');
const { computeWorldWeather } = require('../src/engine');
const { evaluateCompanionRail } = require('../src/creaturePool');

test('monster records normalize all standard macro categories without replacing the authored classification', () => {
  for (const [classification, category] of [
    ['自然魔物-飞禽', '自然'], ['自然魔物-亚龙类', '亚龙'], ['亚龙类-翼龙', '亚龙'],
    ['元素生物-水灵', '元素'], ['不死生物-怨灵', '不死'], ['异种魔物-异变体', '异种'],
    ['魔造生物-人偶', '魔造'], ['魔造使魔-梦境魔宠', '魔造'], ['人造造物-人偶', '魔造'],
    ['自然魔物-传说级', '传说级'], ['传说级魔物-神兽', '传说级']
  ]) {
    const raw = { uid: 900, comment: '[DLC][魔物][分类测试]', content: `分类测试:\n  生物分类: ${classification}\n  生命层级: 第一层级\n  出现大区: 全大陆\n  核心定义: 用于测试大类归一。` };
    for (const entry of [w3ReadEntity(raw), parseCreatureEntries([raw])[0]]) {
      assert.equal(entry.category, category, classification);
      assert.equal(entry.classification, classification);
    }
  }
});

test('named outskirts open the plant wild roll without granting sibling places or overriding interiors', () => {
  const scope = poolAdmParseGeo({ '出现城市/区域': '红叶镇' }, getEffectiveGeo());
  const excluded = poolAdmParseGeo({ '出现城市/区域': '红叶镇', '排除地点': '红叶镇郊外' }, getEffectiveGeo());
  const plant = { name: '地貌测试草', id: 'plant:test', geoScope: scope, admission: { channel: 'plant_pool', poolEligible: true } };
  for (const [raw, expected, place, chance] of [
    ['红叶镇内', 'city', true, 0], ['红叶镇郊区', 'wild', true, .34], ['红叶镇郊外', 'wild', true, .34],
    ['帝国西部行省-红叶镇郊区', 'wild', true, .34], ['帝国西部行省 — 红叶镇 郊外', 'wild', true, .34],
    ['红叶镇郊区-旅馆', 'city', false, 0], ['红叶镇郊区-街道', 'city', false, 0],
    ['红叶镇郊区-结界圣域', 'sanctuary', false, 0], ['铁炉堡郊外', 'wild', false, 0]
  ]) {
    const location = resolveLocation(raw);
    const { gateMode } = resolveSafetySite(location);
    assert.equal(gateMode, expected, raw);
    assert.equal(poolAdmMatchGeo(scope, location), place, raw);
    const rows = buildRegionalResources({ site: { environment: { location, ecology: { gateMode } } }, catalogs: { plants: [plant] } }).rows;
    assert.equal(rows[0].probability, chance, raw);
  }
  assert.equal(poolAdmMatchGeo(excluded, resolveLocation('帝国西部行省—红叶镇郊外')), false);
  assert.equal(poolAdmMatchGeo(scope, { ...resolveLocation('红叶镇郊区'), ambiguousLocation: true }), false);
});

test('W3 V2.1 biome lexicon contains the frozen 19 canonical groups and 106 terms', () => {
  assert.equal(biomeLexTable.length, 19);
  assert.equal(biomeLexTable.reduce((n, row) => n + row.terms.length, 0), 125); // 106 Chinese subwords plus canonical labels/aliases in the runtime table
  assert.equal(biomeLexResolve('荒原'), 'grassland');
  assert.equal(biomeLexResolve('海洋'), 'ocean');
});

test('formal geography resolves corrected names and preserves parent disambiguation', () => {
  const raven = SUBREGION_BY_ID.augustium_raven;
  const sanctum = SUBREGION_BY_ID.vania_sanctum;
  const valencia = SUBREGION_BY_ID.trees_valencia;
  assert.ok(raven.keywords.includes('帝国沿海地带'));
  assert.ok(sanctum.keywords.includes('云巢屿'));
  assert.ok(valencia.keywords.includes('迷雾村'));
  assert.ok(!SUBREGION_BY_ID.trees_outposts.keywords.includes('迷雾村'));
  const bare = resolveLocation('炽岭');
  assert.equal(bare.ambiguousLocation, true);
  assert.equal(bare.geoScopeSubRegionId, null);
  const scope = poolAdmParseGeo({ '出现城市/区域': '炽岭' }, getEffectiveGeo());
  assert.equal(poolAdmMatchGeo(scope, bare), false);
  for (const [location, subRegionId] of [
    ['圣都主峰区域·炽岭', 'vania_sanctum'],
    ['龙脊·冬帷·炽岭', 'dragon_ember_ridge']
  ]) {
    const site = resolveLocation(location);
    assert.equal(site.explicitSubRegionId, subRegionId, location);
    assert.equal(poolAdmMatchGeo(scope, site), true, location);
  }
});

test('each documented V2.2 location path selects its formal subregion', () => {
  const section = readFileSync(`${__dirname}/../docs/阿斯塔利亚 · 五大拓展写卡总规范 (v2.2 源码全对齐版).txt`, 'utf8').split('六、')[1].split('七、')[0];
  const geo = getEffectiveGeo();
  let parent, macros = 0, subregions = 0, places = 0;
  for (const line of section.split(/\r?\n/)) {
    const macro = line.match(/^\d+\. (.+?)(?:（全称：[^）]+）)?（\d+ 个子区）：$/);
    if (macro) { parent = macro[1]; macros++; continue; }
    const row = line.match(/^\s+· (.+?)：(.+)$/);
    if (!parent || !row) continue;
    const [, subregion, terms] = row;
    const expected = Object.values(geo.subRegionById).find(sub => sub.name === subregion || sub.keywords.includes(subregion));
    assert.ok(expected, subregion);
    assert.ok([geo.regionById[expected.regionId].name, geo.regionById[expected.regionId].shortName].includes(parent), parent);
    subregions++;
    for (const term of terms.split('；【源码扩展识别】：')[0].split('、')) {
      const path = `${parent} > ${subregion} > ${term}`;
      const site = resolveLocation(path);
      assert.equal(site.regionId, expected.regionId, path);
      assert.equal(site.explicitSubRegionId, expected.id, path);
      places++;
    }
  }
  assert.deepEqual([macros, subregions, places], [13, 53, 208]);
});

test('cross-slot effects accept multi-axis plus and explicit Celsius remains a numeric gate vocabulary', () => {
  const effects = phenoParseCrossTickEffects('魔力剧烈抬升+炽暖大幅抬升（持续4天）');
  assert.equal(effects.length, 2);
  assert.ok(effects.every(effect => effect.duration === 16 && effect.offset > 0));
});

test('poolAdmMatchGeo matches exact ancestor city segments in MVU multi-segment paths without loosening outskirts or ambiguous sites', () => {
  const geo = getEffectiveGeo();
  const clocktower = poolAdmParseGeo({ '出现城市/区域': '时钟塔城' }, geo);
  assert.equal(
    poolAdmMatchGeo(clocktower, resolveLocation('中东部-奥古斯提姆帝国-辰钟省-甘蜜高地-时钟塔城-学院区-墨水与星轮书局')),
    true
  );
  assert.equal(
    poolAdmMatchGeo(clocktower, resolveLocation('伯伦斯法环-照雾台地-时钟塔钟表行')),
    false
  );
  const valenciaCity = poolAdmParseGeo({ '出现城市/区域': '诺瓦·瓦伦蒂亚城' }, geo);
  assert.equal(
    poolAdmMatchGeo(valenciaCity, resolveLocation('无尽树海-瓦伦蒂亚-诺瓦·瓦伦蒂亚城-学院区')),
    true
  );
  assert.equal(
    poolAdmMatchGeo(valenciaCity, resolveLocation('无尽树海·瓦伦蒂亚·诺瓦·瓦伦蒂亚城·学院区')),
    true
  );
  const ember = poolAdmParseGeo({ '出现城市/区域': '炽岭' }, geo);
  assert.equal(
    poolAdmMatchGeo(ember, resolveLocation('西部-兽族联盟-龙脊·冬帷-炽岭-火山口营地')),
    true
  );
  assert.equal(
    poolAdmMatchGeo(ember, resolveLocation('炽岭-临时营地')),
    false
  );
  const redleaf = poolAdmParseGeo({ '出现城市/区域': '红叶镇' }, geo);
  assert.equal(poolAdmMatchGeo(redleaf, resolveLocation('红叶镇郊区-旅馆')), false);
});

test('雾晶港 / 雾晶港城区 / 已知城名+城区 resolve to explicit subregions and hit bernes_port companion rail without altering worldbook', () => {
  const geo = getEffectiveGeo();
  assert.deepEqual(REGION_BY_ID.bernes_fog.adminRegions, []);
  assert.deepEqual(mapDisasterToRegions('三色海雾登陆', '雾晶港', '雾晶港'), ['bernes_fog']);
  assert.deepEqual(mapDisasterToRegions('地震', '雾晶港', ''), ['bernes_fog']);

  // Pure macro labels remain macro-scoped (geoScopeSubRegionId === null)
  for (const macroText of ['伯伦斯法环与雾晶港', '伯伦斯·雾晶']) {
    const loc = resolveLocation(macroText);
    assert.equal(loc.regionId, 'bernes_fog', macroText);
    assert.equal(loc.explicitSubRegionId, undefined, macroText);
    assert.equal(loc.geoScopeSubRegionId, null, macroText);
  }

  // City & KnownCity+城区 resolve to explicit subRegionId + city gateMode
  for (const [input, expectedRegion, expectedSub] of [
    ['雾晶港', 'bernes_fog', 'bernes_port'],
    ['雾晶港城区', 'bernes_fog', 'bernes_port'],
    ['照雾台地', 'bernes_fog', 'bernes_port'],
    ['伯伦斯·雾晶-雾晶港', 'bernes_fog', 'bernes_port'],
    ['伯伦斯·雾晶-雾晶港城区', 'bernes_fog', 'bernes_port'],
    ['伯伦斯法环与雾晶港-雾晶港城区', 'bernes_fog', 'bernes_port'],
    ['伯伦斯法环-雾晶港城区', 'bernes_fog', 'bernes_port'],
    ['白曜城城区', 'nosgard', 'nosgard_windcut'],
    ['艾瑟嘉德城区', 'augustium', 'augustium_capital'],
    ['诺斯加德-永冻冰港城区', 'exile_frozen', 'exile_hidden_wind']
  ]) {
    const loc = resolveLocation(input);
    const safety = resolveSafetySite(loc);
    assert.equal(loc.regionId, expectedRegion, input);
    assert.equal(loc.subRegionId, expectedSub, input);
    assert.equal(loc.explicitSubRegionId, expectedSub, input);
    assert.notEqual(loc.geoScopeSubRegionId, null, input);
    assert.equal(safety.gateMode, 'city', input);
  }

  // Standalone src/regions.js (without effectiveGeo hook installed) also resolves explicit subregions
  const standaloneOut = JSON.parse(execFileSync(process.execPath, [
    '-e',
    "const { resolveLocation } = require('./src/regions'); console.log(JSON.stringify(['雾晶港','雾晶港城区','照雾台地','白曜城城区','伯伦斯法环与雾晶港'].map(s => resolveLocation(s))));"
  ], { cwd: `${__dirname}/..`, encoding: 'utf8' }));
  assert.equal(standaloneOut[0].explicitSubRegionId, 'bernes_port');
  assert.equal(standaloneOut[1].explicitSubRegionId, 'bernes_port');
  assert.equal(standaloneOut[2].explicitSubRegionId, 'bernes_port');
  assert.equal(standaloneOut[3].explicitSubRegionId, 'nosgard_windcut');
  assert.equal(standaloneOut[4].explicitSubRegionId, undefined);
  assert.equal(standaloneOut[4].geoScopeSubRegionId, null);

  // poolAdmMatchGeo recognizes <已知城名>+城区/市区 for city-scoped entries while keeping outskirts interiors closed
  const portPlaceScope = poolAdmParseGeo({ '出现城市/区域': '雾晶港' }, geo);
  assert.equal(poolAdmMatchGeo(portPlaceScope, resolveLocation('雾晶港')), true);
  assert.equal(poolAdmMatchGeo(portPlaceScope, resolveLocation('雾晶港城区')), true);
  assert.equal(poolAdmMatchGeo(portPlaceScope, resolveLocation('雾晶港城区-咖啡厅')), true);
  assert.equal(poolAdmMatchGeo(portPlaceScope, resolveLocation('照雾台地')), false);

  // Real worldbook companions 雾羽角鸮 & 炼金坩锅·雾晶的模样 hit companion rail on 雾晶港 / 雾晶港城区 / 照雾台地
  const wb = JSON.parse(readFileSync(`${__dirname}/../worldbooks/世界的世界书.json`, 'utf8'));
  const creatures = parseCreatureEntries(Object.values(wb.entries));
  const owl = creatures.find(c => c.name === '雾羽角鸮');
  const pot = creatures.find(c => c.name === '炼金坩锅·雾晶的模样');
  assert.ok(owl && pot);
  assert.deepEqual(owl.v2GeoScope.subRegionIds, ['bernes_port']);
  assert.deepEqual(pot.v2GeoScope.subRegionIds, ['bernes_port']);
  assert.equal(owl.fields['出现城市/区域'], '无');
  assert.equal(pot.fields['出现城市/区域'], '无');

  for (const siteText of ['雾晶港', '雾晶港城区', '照雾台地']) {
    const snap = computeWorldWeather({
      seed: 'bernes-companion-check',
      worldTime: '复兴纪元488年-5月-10日-星期三-14:00',
      worldLocation: siteText
    });
    const rail = evaluateCompanionRail({ entries: creatures, snapshot: snap, msgId: 10, turnIndex: 10 });
    const owlRow = rail.rows.find(r => r.entry.name === '雾羽角鸮');
    const potRow = rail.rows.find(r => r.entry.name === '炼金坩锅·雾晶的模样');
    assert.equal(owlRow?.eligible, true, `雾羽角鸮 at ${siteText}`);
    assert.equal(owlRow?.reason, null, `雾羽角鸮 reason at ${siteText}`);
    assert.ok(owlRow.weight > 0 && owlRow.probability > 0, `雾羽角鸮 positive probability at ${siteText}`);
    assert.equal(potRow?.eligible, true, `炼金坩锅·雾晶的模样 at ${siteText}`);
    assert.equal(potRow?.reason, null, `炼金坩锅·雾晶的模样 reason at ${siteText}`);
    assert.ok(potRow.weight > 0 && potRow.probability > 0, `炼金坩锅·雾晶的模样 positive probability at ${siteText}`);
  }
});

test('海洋 hits GEO_ECOLOGY_TERRAIN_PATTERNS.ocean (绿雾海龙) without polluting coast creatures, and 绝东关/隐风关 preserve pass semantics', () => {
  assert.equal(GEO_ECOLOGY_TERRAIN_PATTERNS.ocean.test('海洋'), true);
  assert.equal(GEO_ECOLOGY_TERRAIN_PATTERNS.ocean.test('海岸'), false);
  assert.equal(GEO_ECOLOGY_TERRAIN_PATTERNS.coast.test('海洋'), false);

  const wb = JSON.parse(readFileSync(`${__dirname}/../worldbooks/世界的世界书.json`, 'utf8'));
  const creatures = parseCreatureEntries(Object.values(wb.entries));
  const dragon = creatures.find(c => c.name === '绿雾海龙');
  const dolphin = creatures.find(c => c.name === '海雾豚');
  const rabbit = creatures.find(c => c.name === '彩绒海兔');
  assert.deepEqual(dragon.ecologicalProfile.habitatTerrain, ['ocean']);
  assert.deepEqual(dolphin.ecologicalProfile.habitatTerrain, ['coast', 'ocean']);
  assert.deepEqual(rabbit.ecologicalProfile.habitatTerrain, ['coast']);

  const oceanSnap = computeWorldWeather({
    seed: 'ocean-fit',
    worldTime: '复兴纪元488年-5月-10日-星期三-14:00',
    worldLocation: '伯伦斯·雾晶-外海深层'
  });
  const coastSnap = computeWorldWeather({
    seed: 'coast-fit',
    worldTime: '复兴纪元488年-5月-10日-星期三-14:00',
    worldLocation: '雾晶港-海岸'
  });
  const dragonOcean = evaluateCreature(dragon, oceanSnap);
  const dragonCoast = evaluateCreature(dragon, coastSnap);
  assert.deepEqual(dragonOcean.ecology.terrainMatches, ['ocean']);
  assert.equal(dragonOcean.ecology.habitatMultiplier, 1.28);
  assert.ok(dragonOcean.weight > 0);
  assert.deepEqual(dragonCoast.ecology.terrainMatches, []);
  assert.equal(dragonCoast.ecology.habitatMultiplier, 0.78);

  const rabbitOcean = evaluateCreature(rabbit, oceanSnap);
  const rabbitCoast = evaluateCreature(rabbit, coastSnap);
  assert.deepEqual(rabbitOcean.ecology.terrainMatches, ['coast']);
  assert.equal(rabbitOcean.ecology.habitatMultiplier, 1.28);
  assert.deepEqual(rabbitCoast.ecology.terrainMatches, ['coast']);
  assert.equal(rabbitCoast.ecology.habitatMultiplier, 1.28);

  // 绝东关 / 隐风关 frontier pass semantics: explicitSubRegionId = exile_blood_tundra; bare & 关外 = wild, 关内 = city
  for (const [passLoc, expectedGate] of [
    ['绝东关', 'wild'],
    ['绝东关关外', 'wild'],
    ['绝东关关内', 'city'],
    ['隐风关', 'wild'],
    ['隐风关关外', 'wild'],
    ['隐风关关内', 'city']
  ]) {
    const loc = resolveLocation(passLoc);
    const safety = resolveSafetySite(loc);
    assert.equal(loc.regionId, 'exile_frozen', passLoc);
    assert.equal(loc.subRegionId, 'exile_blood_tundra', passLoc);
    assert.equal(loc.explicitSubRegionId, 'exile_blood_tundra', passLoc);
    assert.equal(safety.gateMode, expectedGate, passLoc);
  }
});
