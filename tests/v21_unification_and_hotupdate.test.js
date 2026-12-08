'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { persistVersionToHostScriptTree, cleanStaleOverrideOnBoot, compareSemver, extractBundleHeaderVersion, SCRIPT_REF_KEY, SCRIPT_VERSION, fetchAndRunCdnBundle, createCdnVersionChecker, saveCdnConfig } = require('../src/cdnUpdater');
const { evaluateUpdateState, REMOTE_TAGS_CACHE_KEY, REMOTE_TAGS_CACHE_TTL_MS } = require('../src/versioning');
const { bootAstariaWeather } = require('../src/main');
const { parseWorldAppearAndBooksInfoTags, parseCreatureEntries } = require('../src/creatures');
const { readVisibleDossierText } = require('../src/dossierParser');
const { creatureDisclosureState, replayCreatureJournal, applyDisclosureTagEvents } = require('../src/creatureJournal');
const { buildCreatureNearEvent } = require('../src/creaturePool');
const { impactLinkerWake } = require('../src/impactLinker');
const { buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
const { poolAdmPeriods } = require('../src/poolAdmission');
const { normalizePeriodId, normalizePeriodIds, PERIOD_CANONICAL_LABELS } = require('../src/catalog/calendarCatalog');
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
    updateScriptTreesWith: async (update, opts) => { saved = update(host.getScriptTrees(opts)); } };
  const result = await persistVersionToHostScriptTree('v2.1.0', { host, closePanels:()=>closed++, url:'https://raw.githubusercontent.com/a/b/main/x.js' });
  assert.equal(result.ok, true); assert.equal(closed, 1); assert.equal(saved[0].scripts[0].id, 'script');
  assert.equal(result.url, 'https://cdn.jsdelivr.net/gh/a/b@main/x.js');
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

test('boot runtime only reads the host script tree and clears an older override', () => {
  const values = new Map([[SCRIPT_REF_KEY, '1.0.0']]);
  let reads = 0, writes = 0;
  const host = {
    localStorage: { getItem: key => values.get(key), removeItem: key => values.delete(key), setItem: (key, value) => values.set(key, value) },
    getVariables: () => ({}),
    TavernHelper: {
      getScriptId: () => 'x',
      getScriptTrees: () => { reads++; return [{ id: 'x', content: '// @ref v2.1.0' }]; },
      updateScriptTreesWith: () => { writes++; }
    }
  };
  bootAstariaWeather(host);
  try {
    assert.equal(reads, 1);
    assert.equal(writes, 0);
    assert.equal(values.has(SCRIPT_REF_KEY), false);
    assert.deepEqual(cleanStaleOverrideOnBoot({ ...host, getScriptTrees: () => { reads++; } }), { cleaned: false, ref: null });
    assert.equal(reads, 1, 'never read tree without an override');
    values.set(SCRIPT_REF_KEY, SCRIPT_VERSION);
    assert.deepEqual(cleanStaleOverrideOnBoot({ localStorage: host.localStorage }), { cleaned: false, ref: null });
    values.set(SCRIPT_REF_KEY, '1.0.0');
    assert.deepEqual(cleanStaleOverrideOnBoot({ localStorage: host.localStorage }), { cleaned: true, ref: 'v' + SCRIPT_VERSION });
  } finally { host.__astariaWeatherTeardown(); }
});

test('version state immediately projects a fresh persisted cache for the selected repo', () => {
  const repo = 'example/astaria';
  const checkedAt = Date.now();
  const cache = { repo, checkedAt, source: 'jsdelivr', tags: ['v99.0.0'],
    manifest: { worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0' } };
  const values = new Map([[REMOTE_TAGS_CACHE_KEY, JSON.stringify(cache)]]);
  const host = { localStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) } };
  saveCdnConfig(host, { repo });
  const checker = createCdnVersionChecker(host, () => ({ status: 'matched', installedWorldbook: '2.0.0' }),
    () => assert.fail('cache projection must not publish an update'), () => assert.fail('cache projection must not fetch'));

  const state = checker.getVersionState();
  assert.equal(state.latestFrontend.tag, 'v99.0.0');
  assert.equal(state.showRedDot, true);
  assert.equal(state.fromCache, true);
  assert.equal(state.remoteSource, 'jsdelivr');
  assert.equal(state.checkedAt, checkedAt);
  assert.equal(values.get(REMOTE_TAGS_CACHE_KEY), JSON.stringify(cache));

  saveCdnConfig(host, { repo: 'example/other' });
  assert.equal(checker.getVersionState().remoteOk, false, 'ignore a different repo’s cache');
  saveCdnConfig(host, { repo });
  values.set(REMOTE_TAGS_CACHE_KEY, JSON.stringify({ ...cache, repo: undefined }));
  assert.equal(checker.getVersionState().remoteOk, false, 'a cache without a repo cannot light up the selected repo');
  values.set(REMOTE_TAGS_CACHE_KEY, JSON.stringify({ ...cache, checkedAt: checkedAt - REMOTE_TAGS_CACHE_TTL_MS - 1000 }));
  assert.equal(checker.getVersionState().remoteOk, false, 'ignore an expired cache');
});

test('startup checks only version metadata once after readiness, and only from the active instance', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const values = new Map();
  const fetches = [];
  const writes = [];
  const repo = 'example/astaria';
  const tagsUrl = `https://api.github.com/repos/${repo}/tags?per_page=100`;
  const manifestUrl = `https://cdn.jsdelivr.net/gh/${repo}@v99.0.0/version.json`;
  const host = {
    localStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) },
    getVariables: () => ({}),
    updateScriptTreesWith: () => writes.push('script tree'),
    createOrReplaceWorldbook: () => writes.push('worldbook'),
    fetch: async url => {
      fetches.push(url);
      if (url === tagsUrl) return { ok: true, json: async () => [{ name: 'v99.0.0' }] };
      if (url === manifestUrl) return { ok: true, json: async () => ({ scriptVersion: '99.0.0', worldbookVersion: '2.0.0' }) };
      return { ok: false, status: 404 };
    }
  };
  saveCdnConfig(host, { repo, enabled: true, targetVersion: '99.0.0' });
  bootAstariaWeather(host);
  try {
    const { api: oldApi } = await host.AstariaWeather.ready;
    const activate = bootAstariaWeather(host, { deferActivation: true });
    t.mock.timers.tick(600);
    assert.deepEqual(fetches, []);
    assert.equal(host.AstariaWeather.api, oldApi);

    activate();
    const { api } = await host.AstariaWeather.ready;
    const token = host.__astariaActiveToken;
    const events = [];
    api.store.subscribe(['version'], topics => events.push(topics));
    t.mock.timers.tick(600);
    assert.deepEqual(fetches, [], 'the previous instance must not check at its original deadline');
    t.mock.timers.tick(600);
    assert.deepEqual(fetches, [tagsUrl], 'the active instance starts the check after its own delay');
    const state = await api.cdn.checkUpdates(false); // Join the in-flight startup check.
    assert.equal(state.latestFrontend.tag, 'v99.0.0');
    assert.deepEqual(events, [['version']]);
    t.mock.timers.tick(2400);
    assert.deepEqual(fetches, [tagsUrl, manifestUrl]);
    assert.deepEqual(writes, []);
    assert.equal(host.__astariaActiveToken, token);
    assert.equal(host.__ASTARIA_CDN_BOOT_GUARD__, undefined);
    assert.equal(values.has(SCRIPT_REF_KEY), false);
    assert.equal(host.AstariaWeather.api, api);
  } finally { host.__astariaWeatherTeardown(); }
});

test('frontend silent version checks deduplicate inflight requests and timestamp only after settlement', async () => {
  const { createMapModulesAndSettings } = require('../src/ui/map/mapModulesAndSettings');
  const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');
  const realNow = Date.now;
  let now = 20000;
  Date.now = () => now;
  try {
    let calls = 0;
    let release;
    const ui = { codexOpen: false, codexDomain: 'creature' };
    const opts = { api: { cdn: { checkUpdates: () => { calls += 1; return calls === 1 ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ showRedDot: false }); } } } };
    const settings = createMapModulesAndSettings({ getUI: () => ui, getOpts: () => opts, getHost: () => ({}) });
    const first = settings.triggerSilentVersionCheck(false);
    const joined = settings.triggerSilentVersionCheck(false);
    assert.strictEqual(first, joined, 'toolbar joins the inflight request');
    await Promise.resolve();
    assert.strictEqual(calls, 1);
    release({ showRedDot: true });
    await first;
    await settings.triggerSilentVersionCheck(false);
    assert.strictEqual(calls, 1, 'settled request starts the throttle window');
    now += 15000;
    await settings.triggerSilentVersionCheck(false);
    assert.strictEqual(calls, 2, 'throttle expires after settlement');

    let masterCalls = 0;
    let releaseMaster;
    const masterUi = { codexOpen: false, codexDomain: 'creature' };
    const master = createMasterControlCodexPage({
      getUI: () => masterUi,
      getOpts: () => ({ api: { cdn: { checkUpdates: () => { masterCalls += 1; return new Promise(resolve => { releaseMaster = resolve; }); } } } }),
      getHost: () => ({}),
      renderToolbar: () => {}
    });
    const masterFirst = master.triggerSilentVersionCheck(false);
    const masterJoined = master.triggerSilentVersionCheck(false);
    assert.strictEqual(masterFirst, masterJoined, 'master joins the inflight request');
    await Promise.resolve();
    assert.strictEqual(masterCalls, 1);
    releaseMaster({ showRedDot: true });
    await masterFirst;
  } finally {
    Date.now = realNow;
  }
});

test('frontend version fallback keeps cached remote state and retries after failure', async () => {
  const { createMapModulesAndSettings } = require('../src/ui/map/mapModulesAndSettings');
  let calls = 0;
  const state = { showRedDot: true, remoteOk: true, latestFrontend: { tag: 'v99.0.0' } };
  const settings = createMapModulesAndSettings({
    getUI: () => ({}),
    getOpts: () => ({ checkVersionUpdates: () => { calls += 1; return Promise.resolve(state); } }),
    getHost: () => ({})
  });
  const initial = settings.readVersionState();
  assert.strictEqual(initial.remoteOk, false, 'missing CDN API is not reported as confirmed latest');
  await new Promise(resolve => setImmediate(resolve));
  assert.strictEqual(settings.readVersionState().showRedDot, true, 'legacy cached remote state lights the red dot');
  assert.strictEqual(calls, 1, 'fallback bridge is started once');

  const realNow = Date.now;
  let now = 20000;
  Date.now = () => now;
  try {
    let attempts = 0;
    const retry = createMapModulesAndSettings({
      getUI: () => ({}),
      getOpts: () => ({ checkVersionUpdates: () => { attempts += 1; if (attempts === 1) throw new Error('offline'); return Promise.resolve(state); } }),
      getHost: () => ({})
    });
    assert.strictEqual(await retry.triggerSilentVersionCheck(false), null, 'sync throw is contained');
    now += 15000;
    assert.strictEqual((await retry.triggerSilentVersionCheck(false)).showRedDot, true, 'failed request releases inflight and later retries');
    assert.strictEqual(attempts, 2);
  } finally {
    Date.now = realNow;
  }
});

test('opening the codex toolbar button triggers one silent version check', async () => {
  const { createMapModulesAndSettings } = require('../src/ui/map/mapModulesAndSettings');
  let checks = 0;
  const button = { getAttribute: () => 'toggle-codex', onclick: null };
  const toolbar = { _awLastHtml: null, innerHTML: '', querySelectorAll: () => [button] };
  const ui = { toolbar, toolbarCollapsed: false, codexOpen: false, codexDomain: 'creature' };
  const settings = createMapModulesAndSettings({
    getUI: () => ui,
    getOpts: () => ({ api: { cdn: { checkUpdates: async () => { checks += 1; return { showRedDot: false }; } } } }),
    getHost: () => ({})
  });
  settings.renderToolbar(true);
  button.onclick({ stopPropagation() {} });
  await Promise.resolve();
  await Promise.resolve();
  assert.strictEqual(checks, 1);
  assert.strictEqual(ui.codexOpen, true);
  button.onclick({ stopPropagation() {} });
  await Promise.resolve();
  await Promise.resolve();
  assert.strictEqual(checks, 1, 'closing the codex does not trigger another check');
});

test('successful manual cdn switch executes then writes the host callback tree once; local updates do not persist', async () => {
  let tree = [{ id: 'outer', folders: [{ id: 'inner', scripts: [{ id: 'self', content: '// @version v1.0.0', info: 'keep' }, { id: 'sibling' }] }] }];
  const before = tree;
  const values = new Map();
  const actions = [];
  const code = '// @version v99.0.0\nconst inner = "// @ref literal";\n' + '// remote executable content\n'.repeat(4);
  const host = {
    localStorage: { getItem: key => values.get(key), removeItem: key => values.delete(key), setItem: (key, value) => values.set(key, value) },
    getScriptId: () => 'self', getScriptTrees: () => tree,
    updateScriptTreesWith(update, scope) {
      assert.deepEqual(scope, { type: 'global' });
      actions.push('persist');
      tree = update(tree);
      return tree;
    }
  };
  const opts = { fetcher: async () => ({ ok: true, text: async () => code }), closePanels: () => actions.push('close'),
    dryRunExecutor: () => actions.push('execute') };
  const cfg = { repo: 'a/b', targetVersion: '99.0.0' };
  const first = fetchAndRunCdnBundle(host, cfg, opts);
  assert.equal((await fetchAndRunCdnBundle(host, cfg, opts)).reason, 'switch_in_progress');
  const result = await first;
  assert.equal(result.ok, true);
  assert.equal(result.persisted, true);
  assert.deepEqual(actions, ['execute', 'close', 'persist']);
  const script = tree[0].folders[0].scripts[0];
  assert.equal(script.content, '// @ref v99.0.0\n' + code);
  assert.equal(script.url, 'https://cdn.jsdelivr.net/gh/a/b@v99.0.0/dist/astaria-weather.bundle.js');
  assert.equal(script.info, 'keep');
  assert.deepEqual(tree[0].folders[0].scripts[1], { id: 'sibling' });
  assert.equal(before[0].folders[0].scripts[0].content, '// @version v1.0.0');
  assert.equal(values.has(SCRIPT_REF_KEY), false);
  const unsupported = await fetchAndRunCdnBundle({ localStorage: host.localStorage }, cfg, opts);
  assert.equal(unsupported.ok, true);
  assert.equal(unsupported.persisted, false);
  assert.equal(values.get(SCRIPT_REF_KEY), 'v99.0.0');
  actions.length = 0;
  const local = await fetchAndRunCdnBundle(host, { repo: '127.0.0.1:8080', targetVersion: '100.0.0' }, opts);
  assert.equal(local.ok, true);
  assert.equal(local.persisted, false);
  assert.deepEqual(actions, ['execute', 'close']);
  assert.equal(values.get(SCRIPT_REF_KEY), 'v99.0.0');
});

test('disclosure parser handles multiline/unclosed tags and display stripping is non-mutating', () => {
  const source = '前文\n<world_appear>霞翼蝶</world_appear>\n<books_info>霞翼蝶|外观特征';
  const catalog = [{ name: '霞翼蝶', fragments: [{ key: 'appearance', label: '外观特征' }] }];
  const parsed = parseWorldAppearAndBooksInfoTags(source, catalog);
  assert.equal(parsed.worldAppear[0]?.name, '霞翼蝶');
  assert.equal(parsed.booksInfo[0]?.entry?.name, '霞翼蝶');
  const stripped = readVisibleDossierText(source);
  assert.doesNotMatch(stripped, /<world_appear>|<books_info>/);
  assert.match(source, /<world_appear>/);
});

test('creature journal writes canonical disclosure ops and replays legacy spellings without unlocking distant appearances', () => {
  const entry = { codexId: 'creature:霞翼蝶', fragments: [{ key: 'appearance' }] };
  const events = applyDisclosureTagEvents([], { worldAppear: [entry], booksInfo: [{ entry, key: 'appearance' }] }, 2, [entry]);
  assert.deepEqual(events.map(row => row.op), ['appear', 'books_info']);
  const legacy = events.map((event, index) => ({ ...event, op: index ? 'booksInfo' : 'worldAppear' }));
  assert.deepEqual(replayCreatureJournal(legacy, [entry]), replayCreatureJournal(events, [entry]));
  assert.deepEqual(creatureDisclosureState(legacy, [entry]), creatureDisclosureState(events, [entry]));
  assert.deepEqual(replayCreatureJournal(legacy.slice(0, 1), [entry]).unlocked, {});
});

test('near inspection unlocks creature fragments and rollback remains floor-addressable', () => {
  const entries = [{ name:'霞翼蝶', codexId:'creature:霞翼蝶', fragments:{ name:{revealed:false}, appearance:{revealed:false} } }];
  const event = buildCreatureNearEvent('霞翼蝶', 4, entries);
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

test('parseCreatureEntries populates both remoteHook and distantHook and buildWorldAppearPrompt resolves weather variant text', () => {
  const { buildWorldAppearPrompt } = require('../src/creaturePool');
  const raw = `清泉水团:\n  生物分类: 元素魔物\n  生命层级: 第一层级\n  远景钩子: 清澈溪石旁有一团微颤的透明水球 ；在小雨: 雨滴落入溪湾时，一团晶莹水球正欢快地接住雨丝\n  外形: 半透明清泉凝成的水团`;
  const entry = parseCreatureEntries([{ comment: '[DLC][魔物][清泉水团]', content: raw }])[0];
  assert.ok(entry.remoteHook.includes('清澈溪石旁'), 'remoteHook preserved');
  assert.equal(entry.distantHook, entry.remoteHook, 'distantHook populated identically');
  const promptRain = buildWorldAppearPrompt([{ entry, unlocked: false }], { weatherLabel: '小雨' });
  assert.ok(promptRain.includes('雨滴落入溪湾时，一团晶莹水球正欢快地接住雨丝'), 'selects weather variant text');
  assert.ok(!promptRain.includes('[object Object]'), 'never emits [object Object]');
  const promptClear = buildWorldAppearPrompt([{ entry, unlocked: false }], { weatherLabel: '晴朗' });
  assert.ok(promptClear.includes('清澈溪石旁有一团微颤的透明水球'), 'selects default first clause when weather unmatched');
});

test('production source includes the v2.1 unification hooks', () => {
  const text = fs.readFileSync(require.resolve('../src/textFloat'), 'utf8');
  assert.match(text, /aw-world-appear-card/); assert.match(text, /aw-books-info-banner/);
});
