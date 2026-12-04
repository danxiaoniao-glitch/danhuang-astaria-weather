const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createHash} = require('node:crypto');
const {join} = require('node:path');
const lore = require('../src/loreScanner');
const {parseW3ResourceEntries, buildRegionalResources} = require('../src/floraMaterialPool');
const {parseCreatureEntries} = require('../src/creatures');
const {parsePhenomenaEntries} = require('../src/phenologyRuleEngine');

const inputs = [
  ['[DLC][拓展][世界天象拓展] (16).json','d47132c03d3f75af6333ec3bfee9830b4ed9409b9c39e079a2ecdd96d7fd920d',95],
  ['[DLC][现象][世界现象拓展] (2).json','39d5a52a51657ef7271c32462c837e5c4cd8b32e44e24dff0c18accbcdbb781d',60],
  ['[DLC][拓展][世界生物拓展].json','8870dfeb91d0492f0b468c8fe100a7941a909adfb3e3c11d285c5c76472020fc',16],
  ['[DLC][拓展][世界植物拓展].json','b9a26d9028ffeb6a8a3b4f645711cba9f0f66591f06ddd26d50cf9da9750b43b',8],
  ['[DLC][拓展][世界材料拓展].json','6e2da46a84887e9550a1e27cbb7e2cf0742c78d888b59ede86f1c73d4e9aafa5',40],
];
const books = inputs.map(([file, hash, count])=>{
  const bytes=readFileSync(join(process.env.AW_W3_BOOK_DIR||'F:/hermescache/hermes-workspace/data/received_files',file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash,file);
  const rows=Object.values(JSON.parse(bytes).entries);
  assert.equal(rows.length,count,file);
  return rows.map(row=>({...row,_world:file}));
});
const rows=books.flat();

test('five originals retain source identity and route every entry exactly once',()=>{
  const before=JSON.stringify(rows);
  const routes=rows.map(lore.classifyWorldbookEntry);
  assert.equal(new Set(routes.map(r=>r.sourceKey)).size,219);
  const counts={};
  for(const r of routes){const k=`${r.domain}/${r.subkind||''}/${r.role}`;counts[k]=(counts[k]||0)+1;}
  assert.deepEqual(counts,{'weather/weather/entry':71,'weather/disaster/entry':21,'weather/weather/meta':2,'weather/disaster/meta':1,'phenology//entry':60,'creature/monster/entry':16,'creature/plant/entry':8,'material//entry':39,'material//occultMeta':1});
  assert.equal(routes.find(r=>r.role==='occultMeta').name,'七曜星辰与群星司职总则');
  const monster=lore.w3ReadDossier(books[2][0]);
  assert.equal(monster.note.label,'水手手记');
  assert.equal(monster.note.line,1);
  assert.equal(monster.fields['作息偏好'],'夜行');
  assert.deepEqual(monster.records['能力'].children.map(c=>c.key),['渊海惑歌','巨浪绞杀','暗流急漩']);
  assert.equal(monster.fields['渊海惑歌'],undefined);
  assert.equal(lore.w3ReadDossier(books[1][0]).fields['现象归卷'],'自然');
  assert.equal(lore.w3ReadDossier(books[1][0]).records['影响'].line,16);
  assert.equal(JSON.stringify(rows),before);
});

test('runtime catalogs preserve weather name identity and add W3 entities without management shells',()=>{
  const weather=lore.parseLoreEntries(rows);
  assert.equal(weather.all.length,92);
  assert.equal(weather.byName['流星雨'].name,'流星雨');
  assert.ok(weather.all.every(e=>e.w3&&e.sourceKey&&e.w3Id));
  const monsters=parseCreatureEntries(rows);
  assert.equal(monsters.length,16);
  assert.equal(monsters[0].name,'深海蛇妖');
  assert.ok(monsters.every(e=>e.w3&&e.sourceKey&&e.w3Id===e.id));
  const phenomena=parsePhenomenaEntries(rows);
  assert.equal(phenomena.length,60);
  assert.ok(phenomena.every(e=>e.w3&&e.sourceKey&&e.w3Id===e.id));
  assert.equal(phenomena[0].impactText,'生物:游荡雨狩↑4.5；材料:温银天泪[必现]');
});

test('real plant and material classifications retain full text but expose only six macro categories each', () => {
  const catalogs = parseW3ResourceEntries(rows);
  const pool = buildRegionalResources({catalogs, site: {regionId: 'augustium'}});
  assert.equal(pool.rows.length, 47);
  const projected = new Map(pool.rows.map(row => [row.entryId, row]));
  for (const [entries, field, expected] of [
    [catalogs.plants, '植物分类', {'超凡农作物': 1, '超凡异变作物': 1, '超凡魔法植物': 3, '超凡魔法真菌': 1, '超凡魔法乔木': 1, '超凡草本植物': 1}],
    [catalogs.materials, '材料分类', {'生物材料': 24, '超凡矿物': 5, '超凡异变矿物': 1, '超凡元素材料': 6, '超凡炼金与烹饪素材': 2, '基础与炼金素材': 1}],
  ]) {
    const counts = {};
    for (const entry of entries) {
      assert.equal(entry.classification, entry.fields[field], entry.name);
      assert.doesNotMatch(entry.category, /[-－—~～·/／|｜()（）]/, entry.name);
      assert.ok(!entry.category.includes(entry.name), entry.name);
      assert.equal(projected.get(entry.id).category, entry.category, entry.name);
      assert.equal(projected.get(entry.id).classification, entry.classification, entry.name);
      counts[entry.category] = (counts[entry.category] || 0) + 1;
    }
    assert.deepEqual(counts, expected);
  }
});

test('macro category strips qualifiers and separators and rejects spoilers in the prefix', () => {
  const {normalizeMacroCategory} = lore;
  for (const separator of '-－—~～·/／|｜') {
    assert.equal(normalizeMacroCategory(`超凡矿物（矿物科）(临时-注) ${separator} 六角霜花`, '六角霜花'), '超凡矿物');
  }
  assert.equal(normalizeMacroCategory('霜花', '霜花', '超凡材料'), '超凡材料');
  assert.equal(normalizeMacroCategory('珍稀霜花晶', '六角霜花', '超凡材料'), '超凡材料');
  assert.equal(normalizeMacroCategory('霜花科', '六角霜花'), '霜花科');
  assert.equal(normalizeMacroCategory('（材料科）-亚种', '', '超凡材料'), '超凡材料');
  assert.equal(normalizeMacroCategory(undefined), '未分类');
  const plant = {id: 'legacy-plant', subkind: 'plant', name: '六角霜花', category: '珍稀霜花晶-花科'};
  const material = {id: 'legacy-material', domain: 'material', name: '旧材料'};
  const {rows: [p, m]} = buildRegionalResources({catalogs: {plants: [plant], materials: [material]}, site: {regionId: 'augustium'}});
  assert.deepEqual([p.category, p.classification, m.category], ['奇异植物', plant.category, '超凡材料']);
});
