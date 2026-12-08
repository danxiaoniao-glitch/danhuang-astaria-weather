const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateCompanionRail, creatureSelectRemoteHook } = require('../src/creaturePool');
const entries = [
  { codexId:'test-addon:mouse', name:'仙子小鼠', admission:{channel:'companion'}, rarityLabel:'常见' },
  { codexId:'test-addon:cat', name:'黑帽星杖猫', admission:{channel:'companion'}, rarityLabel:'奇珍' },
  { codexId:'wild', name:'野生卡', admission:{channel:'wild_encounter'}, rarityLabel:'常见' }
];
const snapshot = { seed:'s', environment:{ location:{regionId:'augustium',subRegionId:'trees_valencia',landmarkName:'迷雾村',biomes:['town']}, ecology:{gateMode:'city'} } };
const always = () => 0;
const never = () => 1;

test('companion rail is isolated, deterministic, and supports two non-repeating draws', () => {
  const result = evaluateCompanionRail({entries,snapshot,turnIndex:10,config:{companionMaxPerTurn:2},roll:always});
  assert.equal(result.pickedRefs.length,2);
  assert.deepEqual(new Set(result.pickedRefs),new Set(['test-addon:mouse','test-addon:cat']));
  assert.equal(result.sceneKey,'augustium/trees_valencia/迷雾村');
  assert.equal(result.rows.length,2);
});

test('companion geography honors exact places and subregions without granting their parent', () => {
  const scope = { places: [{ term: '迷雾村', parents: [{ regionId: 'augustium', subRegionId: 'trees_valencia' }] }] };
  const exact = { ...entries[0], v2GeoScope: scope };
  const run = (entry, location) => evaluateCompanionRail({ entries: [entry], snapshot: { ...snapshot,
    environment: { ...snapshot.environment, location: { ...snapshot.environment.location, ...location } } }, roll: always });
  assert.equal(run(exact, { raw: '帝国西南行省地区·迷雾村' }).rows[0].probability, .24);
  const elsewhere = { raw: '白石镇', landmarkName: '白石镇', subRegionId: 'augustium_capital' };
  const miss = run(exact, elsewhere);
  assert.deepEqual(miss.pickedRefs, []);
  assert.deepEqual([miss.rows[0].eligible, miss.rows[0].weight, miss.rows[0].probability, miss.rows[0].reason], [false, 0, 0, 'geography']);
  assert.equal(run({ ...exact, v2GeoScope: { subRegionIds: ['trees_valencia'] } }, elsewhere).rows[0].reason, 'geography');
  assert.equal(run({ ...exact, v2GeoScope: { unrestricted: true } }, elsewhere).rows[0].probability, .16);
});

test('companion cap and failed first gate stop subsequent draws', () => {
  assert.equal(evaluateCompanionRail({entries,snapshot,turnIndex:10,config:{companionMaxPerTurn:0},roll:always}).pickedRefs.length,0);
  assert.equal(evaluateCompanionRail({entries,snapshot,turnIndex:10,config:{companionMaxPerTurn:2},roll:never}).pickedRefs.length,0);
});

test('remote hook selects exact local event before weather and strips unsafe clauses', () => {
  const entry = { name:'苔背芽兽', silhouette:'远处一团低矮的影子', remoteHook:'在小雨：雨幕里传来细碎的刮擦声；在「蝗灾」：弱点：不可见；一只小兽贴着草根穿行' };
  assert.equal(creatureSelectRemoteHook(entry,{weatherLabel:'小雨',localEventNames:['蝗灾']}).text,'雨幕里传来细碎的刮擦声');
  assert.equal(creatureSelectRemoteHook({...entry,remoteHook:'在小雨：雨幕里传来细碎的刮擦声'},{weatherLabel:'小雨'}).text,'雨幕里传来细碎的刮擦声');
  assert.equal(creatureSelectRemoteHook({...entry,remoteHook:'在小雨：弱点：隐秘；无条件镜头'},{weatherLabel:'小雨'}).text,'无条件镜头');
});

test('scene and individual cooldowns are independent from wild pool', () => {
  const history=[{msgId:10,domains:{creature:{companion:{turnIndex:10,sceneKey:'augustium/trees_valencia/迷雾村',pickedRefs:['test-addon:mouse']}}}}];
  const same=evaluateCompanionRail({entries,snapshot,history,turnIndex:11,config:{companionMaxPerTurn:2},roll:always});
  assert.deepEqual(same.pickedRefs,[]);
  const other=evaluateCompanionRail({entries,snapshot:{...snapshot,environment:{...snapshot.environment,location:{...snapshot.environment.location,landmarkName:'白石镇'}}},history,turnIndex:11,config:{companionMaxPerTurn:2},roll:always});
  assert.equal(other.pickedRefs.includes('test-addon:mouse'),false);
  assert.equal(other.pickedRefs.includes('test-addon:cat'),true);
});
