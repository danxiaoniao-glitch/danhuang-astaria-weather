'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { computeWorldWeather, evaluateEntryRadar } = require('../src/engine');
const { parseLoreEntries } = require('../src/loreScanner');
const { buildPromptText, buildCompactSnapshot } = require('../src/bridge');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION, compareSemVer } = require('../src/versioning');
const loreCatalog = parseLoreEntries(require('../worldbooks/世界的世界书.json').entries);
const fixture = { seed:'authority-199', worldTime:'复兴纪元488年-4月-8日-星期三-12:00',
  worldLocation:'奥古斯提姆-红丘省', loreCatalog };

const tide = '<tp>复兴纪元488年-4月-8日-星期三-12:00 @ 奥古斯提姆-红丘省 | 魔力涨潮</tp>';
const rain = '<tp>\n地点：奥古斯提姆-红丘省\n天气：暴雨\n</tp>';

test('real catalog: model status and narrative tags cannot change a draw, candidate odds or forecasts', () => {
  const baseline = computeWorldWeather(fixture);
  assert.notEqual(baseline.environment.weather.kind,'storm');
  assert.notEqual(baseline.currentRegion.special?.name,'魔力涨潮');
  for (const text of [tide,rain,'【天象变化：精灵王庭 魔力涨潮】','当前天气：暴雨']) {
    const actual = computeWorldWeather({...fixture,aiTexts:[text]});
    assert.deepEqual(actual,baseline); // Includes all macro/sub-region candidates, four periods and forecast arrays.
    for(const card of ['魔力涨潮','冰雹']){
      assert.deepEqual(evaluateEntryRadar(loreCatalog.byName[card],actual),evaluateEntryRadar(loreCatalog.byName[card],baseline));
    }
    assert.equal(buildPromptText(actual),buildPromptText(baseline));
  }
});

test('successive model echoes across floors do not lock weather; explicit player pins still apply', () => {
  const assistant = [];
  const refresh = [5,12,18,23,5,12,18,23];
  const observed = [];
  for (const [i,hour] of refresh.entries()) {
    // Replay a model repeating the same status on every floor as the world clock advances.
    assistant.unshift(rain+'\n'+tide);
    const msgId=i+5;
    const input={...fixture,msgId,worldTime:`复兴纪元488年-4月-${8+Math.floor(i/4)}日-星期三-${hour}:00`};
    const withEcho=computeWorldWeather({...input,aiTexts:assistant.slice(0,2)});
    assert.deepEqual(withEcho,computeWorldWeather(input));
    observed.push(withEcho.environment.weather.kind);
    const pinned = [{name:'流星雨',regionId:withEcho.location.regionId,activeFromMsgId:6}];
    const playerPlan=computeWorldWeather({...input,chasePins:pinned,aiTexts:assistant.slice(0,2)});
    assert.equal(playerPlan.chasedNames.includes('流星雨'),msgId>=6);
  }
  assert.ok(new Set(observed).size>1,'advancing the real clock must exercise distinct engine weather');
});

test('legacy sync metadata is ignored by the prompt and not carried into new compact records', () => {
  const baseline=computeWorldWeather(fixture);
  const legacy={...baseline,currentRegion:{...baseline.currentRegion,narrativeSync:{source:'<tp>',rawText:'魔力涨潮'}},
    regions:{...baseline.regions,[baseline.currentRegion.id]:{...baseline.currentRegion,narrativeSync:{source:'<tp>',rawText:'魔力涨潮'}}}};
  assert.equal(buildPromptText(legacy),buildPromptText(baseline));
  assert.equal(Object.hasOwn(buildCompactSnapshot(legacy).regions[baseline.currentRegion.id],'narrativeSync'),false);
});

test('release versions are numeric SemVer and the bundled worldbook meets the minimum', () => {
  for (const version of [SCRIPT_VERSION,WORLDBOOK_VERSION,MIN_WORLDBOOK_VERSION]) assert.match(version,/^\d+\.\d+\.\d+$/);
  assert.strictEqual(require('../package.json').version, SCRIPT_VERSION, 'package.json version mirrors the runtime version SSOT');
  assert.deepEqual([WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION], ['2.0.0', '2.0.0']);
  const manifest=require('../version.json');
  assert.deepEqual([manifest.scriptVersion,manifest.worldbookVersion,manifest.minWorldbookVersion],
    [SCRIPT_VERSION,WORLDBOOK_VERSION,MIN_WORLDBOOK_VERSION]);
  assert.ok(compareSemVer(WORLDBOOK_VERSION,MIN_WORLDBOOK_VERSION)>=0);
  assert.ok(compareSemVer('1.10.0','1.9.9')>0);
  assert.ok(compareSemVer('1.9.9','1.6.2')>0);
});

test('formal build syncs a stale package.json version from the runtime SSOT', () => {
  const { syncPackageVersion } = require('../build');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-version-sync-'));
  const packagePath = path.join(dir, 'package.json');
  try {
    fs.writeFileSync(packagePath, JSON.stringify({ name: 'version-sync-fixture', version: '0.0.0' }, null, 2) + '\n');
    assert.equal(syncPackageVersion(packagePath), true);
    assert.equal(JSON.parse(fs.readFileSync(packagePath, 'utf8')).version, SCRIPT_VERSION);
    assert.equal(syncPackageVersion(packagePath), false, 'an already synchronized package is not rewritten');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
