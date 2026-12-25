'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createWeatherDomain, computeWorldWeather } = require('../src/engine');
const { createPhenologyDomain, evaluatePhenology } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createCreatureDomain } = require('../src/creaturePool');
const { createBookDomain } = require('../src/bookPool');
const { createAuthoringRegistry } = require('../src/authoringRegistry');
const { memoBindCatalogs } = require('../src/memoIdentity');
const { toggleChasePin, loadChasePins } = require('../src/bridge');
const { loadBlacklist, saveBlacklist, loadMutedPool, saveMutedPool } = require('../src/storageAdapter');
const { migrationEntryKey } = require('../src/saveMigration');
const { parseWorldTime } = require('../src/calendar');

function registry(rows) {
  const domains = createDomainRegistry();
  for (const factory of [createWeatherDomain, createCreatureDomain, createPhenologyDomain, createMaterialDomain, createBookDomain]) {
    domains.registerDomain(factory());
  }
  domains.ingest(rows);
  return domains;
}
function row(kind, name, fields, code = '002') {
  return { _world: '旧册', comment: `[DLC][${kind}][${name}]`, content: `编号: ${code}\n${name}:\n  ${fields.join('\n  ')}` };
}

test('the deployed worldbook has unique, domain-qualified string codes and no dangling IDs across all six directories', () => {
  const domains = registry(Object.values(require('../worldbooks/世界的世界书.json').entries));
  const ids = new Set();
  for (const id of ['weather', 'phenology', 'creature', 'material', 'book']) {
    const entries = domains.getCatalog(id).all;
    assert.ok(entries.length);
    for (const item of entries) {
      const prefix = item.subkind === 'plant' ? 'plant' : id;
      assert.match(item.code, /^\d{3}$/);
      assert.equal(item.stableId, `${prefix}:${item.code}`);
      assert.equal(ids.has(item.stableId), false);
      ids.add(item.stableId);
    }
  }
  assert.equal(ids.size, 447);
  assert.deepEqual(domains.getEntryDiagnostics(), []);
});

test('catalog and authoring diagnostics follow rescans and report each broken ID, not memos', () => {
  const weather = row('天气', '曙光', ['天象层级: 大区', '影响: 材料:909#旧备忘↓0.10、910↑', '景象: 彩色霞光。']);
  const other = row('天气', '初光', ['天象层级: 大区', '景象: 霞光。']);
  const hook = row('植物', '白霞藤', ['刷新模式: 环境底色', '核心定义: 芳香', '远景钩子: 在phenology:999#假: 垂落', '出现地貌: 森林']);
  const event = row('现象', '白浪', ['刷新模式: 条件必现', '前置天象: 809', '互斥天象: weather:810#旧', '景象: 浪涌。']);
  const domains = registry([weather, other, hook, event]);
  const issues = domains.getEntryDiagnostics();
  assert.ok(Object.isFrozen(issues));
  assert.deepEqual(issues.filter(d => d.code === 'DUPLICATE_ENTRY_CODE').map(d => d.name).sort(), ['初光','曙光']);
  const tokens = ds => ds.filter(d => d.code === 'UNKNOWN_REFERENCE_ID').map(d => d.token).sort();
  assert.deepEqual(tokens(issues), ['809','909','910','phenology:999','weather:810']);
  const studio = createAuthoringRegistry({}, null, null, domains.getCatalog);
  const draft = studio.inspectEntry('weather', weather);
  assert.deepEqual(tokens(draft.diagnostics), ['909','910']);
  assert.equal(studio.inspectEntry('plant', hook).diagnostics.find(d => d.fieldPath === '远景钩子').line, 5);
  domains.ingest([other]);
  assert.deepEqual(domains.getEntryDiagnostics(), []);
  assert.deepEqual(studio.inspectEntry('weather', other).diagnostics, []);
});

test('weather preferences and regional pins store stable keys and display the current name on a later scan', () => {
  const vars = {}, values = new Map();
  const host = { getVariables: () => vars, insertOrAssignVariables: patch => Object.assign(vars, patch),
    localStorage: { getItem: k => values.get(k), setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) } };
  let catalog = { all: [{ name: '霞晕', stableId: 'weather:002', code: '002' }] };
  memoBindCatalogs(host, () => ({ loreCatalog: catalog }));
  assert.deepEqual(saveBlacklist(host, ['霞晕']), ['霞晕']);
  assert.deepEqual(saveMutedPool(host, ['霞晕']), ['霞晕']);
  assert.equal(toggleChasePin(host, '霞晕', 'region', 3).pinned, true);
  assert.equal(vars.astaria_weather_chase_pins.items[0].name, 'weather:002');
  assert.deepEqual(host.__awBlacklistMem, ['weather:002']);
  assert.deepEqual(host.__awMutedPoolMem, ['weather:002']);
  catalog = { all: [{ ...catalog.all[0], name: '霞晖' }] };
  assert.deepEqual(loadBlacklist(host), ['霞晖']);
  assert.deepEqual(loadMutedPool(host), ['霞晖']);
  assert.deepEqual(loadChasePins(host).items, [{ name: '霞晖', regionId: 'region', activeFromMsgId: 4 }]);
  assert.equal(toggleChasePin(host, '霞晖', 'region', 5).pinned, false);
});

test('canonical morning and renamed phenomenon respect old packed uniqueness, mute and same-floor rollback', () => {
  assert.equal(parseWorldTime('783年5月12日 早晨').hour, 7);
  assert.equal(parseWorldTime('783年5月12日 早晨以后'), null);
  const source = row('现象', '晨雾', ['外号: 雾海', '刷新模式: 条件必现·百楼唯一', '出现时段: 早晨', '出现大区: 全大陆', '现象分类: 良性', '现象烈度: 轻微', '景象: 风吹薄雾。']);
  const catalog = registry([source]).getCatalog('phenology');
  const snapshot = computeWorldWeather({ seed: 'id-morning', worldTime: '783年5月12日 早晨', worldLocation: '王都艾瑟嘉德', msgId: 4 });
  const pick = (history, mutedIds = []) => evaluatePhenology(snapshot, history, null, catalog, { msgId: 4, poolPolicy: { mutedIds } }).picked?.name;
  assert.equal(pick([]), '晨雾');
  const pair = '["原世界书","[DLC][现象][雾海]"]';
  for (const key of ['phenology:002','雾海','phenology:雾海',pair,`phenology:${pair}`]) {
    assert.equal(migrationEntryKey(key, catalog.all), 'phenology:002');
    assert.equal(pick([], [key]), undefined);
    assert.equal(pick([{ msgId: 3, generated: true, phenomenaPicked: [key] }]), undefined);
    assert.equal(pick([{ msgId: 4, generated: true, phenomenaPicked: [key] }]), '晨雾');
  }
});
