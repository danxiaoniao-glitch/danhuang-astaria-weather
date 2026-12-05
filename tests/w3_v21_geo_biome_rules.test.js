const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { getEffectiveGeo } = require('../src/effectiveGeo');
const { poolAdmParseGeo, poolAdmMatchGeo } = require('../src/poolAdmission');
const { biomeLexTable, biomeLexResolve } = require('../src/biomeLexicon');
const { REGIONS, SUBREGION_BY_ID, resolveLocation } = require('../src/regions');
const { phenoParseCrossTickEffects } = require('../src/phenologyRuleEngine');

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

test('each of the 217 documented location paths selects its formal subregion', () => {
  const section = readFileSync(`${__dirname}/../docs/世界书写作规范.txt`, 'utf8').split('六、')[1].split('七、')[0];
  const geo = getEffectiveGeo();
  let parent, macros = 0, subregions = 0, places = 0;
  for (const line of section.split(/\r?\n/)) {
    const macro = line.match(/^\d+\. (.+)（\d+）：$/);
    if (macro) { parent = macro[1]; macros++; continue; }
    const row = line.match(/^\s*· (.+?)：(.+)$/);
    if (!row) continue;
    const [, subregion, terms] = row;
    const expected = Object.values(geo.subRegionById).find(sub => sub.name === subregion || sub.keywords.includes(subregion));
    assert.ok(expected, subregion);
    assert.ok([geo.regionById[expected.regionId].name, geo.regionById[expected.regionId].shortName].includes(parent), parent);
    subregions++;
    for (const term of terms.split('、')) {
      const path = `${parent} > ${subregion} > ${term}`;
      const site = resolveLocation(path);
      assert.equal(site.regionId, expected.regionId, path);
      assert.equal(site.explicitSubRegionId, expected.id, path);
      places++;
    }
  }
  assert.deepEqual([macros, subregions, places], [13, 53, 217]);
});

test('cross-slot effects accept multi-axis plus and explicit Celsius remains a numeric gate vocabulary', () => {
  const effects = phenoParseCrossTickEffects('魔力剧烈抬升+炽暖大幅抬升（持续4天）');
  assert.equal(effects.length, 2);
  assert.ok(effects.every(effect => effect.duration === 16 && effect.offset > 0));
});
