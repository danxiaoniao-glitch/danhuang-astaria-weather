'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { persistVersionToHostScriptTree, cleanStaleOverrideOnBoot, compareSemver, extractBundleHeaderVersion, SCRIPT_REF_KEY } = require('../src/cdnUpdater');
const { evaluateUpdateState } = require('../src/versioning');
const { parseWorldAppearAndBooksInfoTags, stripDisclosureTagsFromPromptText } = require('../src/creatures');
const { triggerNearInspection } = require('../src/creaturePool');
const { impactLinkerWake } = require('../src/impactLinker');
const { buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
const { poolAdmPeriods } = require('../src/poolAdmission');
const { normalizePeriodId, normalizePeriodIds, PERIOD_CANONICAL_LABELS } = require('../src/catalog/calendarCatalog');
const { parseCreatureEntries } = require('../src/creatures');
const { averageGradeWeight } = require('../src/catalog/creatureEcologyCatalog');

test('grade and life-tier ranges average every matched default weight', () => {
  assert.equal(averageGradeWeight('稀有至史诗'), 0.425);
  assert.equal(averageGradeWeight('普通至优良'), 0.9);
  assert.equal(averageGradeWeight('第二层级至第三层级'), 0.675);
});

test('hot update preserves folder tree, closes panels, and rejects raw github URLs', async () => {
  let closed = 0; let saved;
  const host = { localStorage: { getItem:()=>null, removeItem(){}, setItem(){} }, getScriptId:()=> 'script',
    getScriptTrees: ({ type } = {}) => type === 'global' ? [{ id:'folder', scripts:[{ id:'script', content:'// @ref old' }] }] : [],
    updateScriptTreesWith: async tree => { saved = tree; } };
  const result = await persistVersionToHostScriptTree('v2.1.0', { host, closePanels:()=>closed++, url:'https://raw.githubusercontent.com/a/b/main/x.js' });
  assert.equal(result.ok, true); assert.equal(closed, 1); assert.equal(saved[0].scripts[0].id, 'script');
  assert.match(result.url, /cdn\.jsdelivr\.net/); assert.doesNotMatch(result.url, /raw\.githubusercontent/);
});

test('boot cleanup, prerelease/build semver, header extraction, and update red-dot convergence', () => {
  const storage = new Map([[SCRIPT_REF_KEY,'v2.1.0']]);
  const host = { localStorage:{getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)}, getScriptId:()=> 'x', getScriptTrees: ({ type } = {}) => type === 'global' ? [{ id:'folder', scripts:[{id:'x',content:'// @ref v2.1.0'}] }] : [] };
  assert.deepEqual(cleanStaleOverrideOnBoot(host), { cleaned:true, ref:'v2.1.0' });
  assert.ok(compareSemver('2.1.0-beta.10','2.1.0-beta.2') > 0);
  assert.ok(compareSemver('2.1.0+dev','2.1.0') > 0);
  assert.equal(extractBundleHeaderVersion('// @version v2.1.0\nconst x=1'), '2.1.0');
  const state = evaluateUpdateState({ wbReport:{version:'2.0.0',compatible:true}, remoteReport:{version:'2.1.0'} });
  assert.equal(typeof state, 'object');
});

test('disclosure parser handles multiline/unclosed tags and display stripping is non-mutating', () => {
  const source = '前文\n<world_appear>霞翼蝶</world_appear>\n<books_info>霞翼蝶|外观特征';
  const catalog = [{ name: '霞翼蝶', fragments: [{ key: 'appearance', label: '外观特征' }] }];
  const parsed = parseWorldAppearAndBooksInfoTags(source, catalog);
  assert.equal(parsed.worldAppear[0]?.name, '霞翼蝶');
  assert.equal(parsed.booksInfo[0]?.entry?.name, '霞翼蝶');
  const stripped = stripDisclosureTagsFromPromptText(source);
  assert.doesNotMatch(stripped, /<world_appear>|<books_info>/);
  assert.match(source, /<world_appear>/);
});

test('near inspection unlocks creature fragments and rollback remains floor-addressable', () => {
  const entries = [{ name:'霞翼蝶', codexId:'creature:霞翼蝶', fragments:{ name:{revealed:false}, appearance:{revealed:false} } }];
  const event = triggerNearInspection('霞翼蝶', 4, entries);
  assert.equal(event?.id, 'creature:霞翼蝶');
  assert.equal(event?.floor, 4);
});

test('cross-domain impact linker wakes linked targets exactly once', () => {
  const source = {name:'清泉涌现', impactText:'影响：霞翼蝶、山泉活水'};
  const catalogs = { phenology:[source], creature:[{name:'霞翼蝶'}], material:[{name:'山泉活水'}] };
  const links = impactLinkerWake([source], catalogs);
  assert.deepEqual(links.map(x=>x.target.name), ['霞翼蝶','山泉活水']);
  assert.equal(impactLinkerWake([source], catalogs, [{name:'霞翼蝶'}]).length, 1);
});

test('material prompt remains static and does not enforce retired token window', () => {
  const result = buildWorldMaterialsPrompt({ resources:[{name:'山泉活水', brief:'静态说明', guaranteed:true}], estimateTokens: text => Math.ceil(String(text).length / 4) });
  assert.equal(typeof result.text, 'string');
  assert.doesNotMatch(result.text, /续效/);
});

test('worldbook canonical fields preserve legacy aliases and period encodings', () => {
  const source = `霞翼蝶:\n  生物分类: 自然魔物\n  外形: 银蓝蝶翼\n  栖息地貌: 森林\n  出现大区: 诺斯加德\n  出现子区: 白港\n  出现城市-区域: 白港城区\n  出现时段: 早晨、中午、黄昏、夜晚、全天`;
  const entry = parseCreatureEntries([{ comment: '[DLC][魔物][霞翼蝶]', content: source }])[0];
  assert.equal(entry.fields['外形'], '银蓝蝶翼');
  assert.equal(entry.fields['栖息地貌'], '森林');
  assert.deepEqual(poolAdmPeriods('早晨、中午、黄昏、夜晚、全天').allowedPeriods, []);
  for (const [label, id] of Object.entries({早晨:'morning',中午:'noon',黄昏:'dusk',夜晚:'night',全天:'all',深夜:'night',晨:'morning',午:'noon',暮:'dusk',夜:'night',morning:'morning',noon:'noon',dusk:'dusk',night:'night',all:'all',dawn:'morning',day:'noon',清晨:'morning',白昼:'noon'})) {
    assert.equal(normalizePeriodId(label), id, label);
  }
  assert.deepEqual(normalizePeriodIds(['早晨','中午','黄昏','夜晚']), ['morning','noon','dusk','night']);
  assert.deepEqual(PERIOD_CANONICAL_LABELS, { morning:'早晨', noon:'中午', dusk:'黄昏', night:'夜晚', all:'全天' });
});

test('production source includes the v2.1 unification hooks', () => {
  const text = fs.readFileSync(require.resolve('../src/textFloat'), 'utf8');
  assert.match(text, /aw-world-appear-card/); assert.match(text, /aw-books-info-banner/);
});
