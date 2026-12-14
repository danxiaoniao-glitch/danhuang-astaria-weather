const test = require('node:test');
const assert = require('node:assert/strict');
const { createPhenologyStudioPlugin, createW3ResourceStudioPlugin } = require('../src/ui/studio/phenologyStudioPlugin');
const { createManifestAndCustomPlugin } = require('../src/ui/studio/manifestAndCustomPlugin');
const { studioNormalizeImageUrlInput, studioValidateHttpImageUrl, studioRenderImagePreviewHtml } = require('../src/ui/studio/studioShared');
const { createAuthoringRegistry } = require('../src/authoringRegistry');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { getLoreAuthorSource } = require('../src/loreScanner');
const { computeWorldWeather } = require('../src/engine');
const book = require('../worldbooks/世界的世界书.json');

const snap = computeWorldWeather({ seed: 'step34', worldLocation: '奥古斯提姆帝国', worldTime: '复兴纪元488年-3月-15日-星期一-14:00' });
const resources = parseW3ResourceEntries(book.entries);
const phenomena = parsePhenomenaEntries(book.entries);
const image = 'https://example.com/step34.webp';

function deps() {
  const UI = {};
  const host = {
    async getWorldbook() { return book.entries; },
    async createOrReplaceWorldbook() {}
  };
  const authoring = createAuthoringRegistry(host, () => {}, () => snap, () => null);
  return { UI, opts: { api: { authoring } } };
}
function pluginDeps() {
  const d = deps();
  return { getUI: () => d.UI, getOpts: () => d.opts, getHost: () => ({}),
    syncSavedEntryToCodex() {}, setActiveStatus() {}, triggerRender() {}, ...d };
}

test('image helpers normalize Markdown, validate HTTP URLs and render zero-height empty state', () => {
  assert.equal(studioNormalizeImageUrlInput(`  ![x](${image}) `), image);
  assert.equal(studioNormalizeImageUrlInput(` <${image}> `), image);
  assert.deepEqual(studioValidateHttpImageUrl('  '), { empty: true, ok: true, url: '' });
  assert.deepEqual(studioValidateHttpImageUrl(image), { empty: false, ok: true, url: image });
  for (const bad of ['file:///tmp/a.png', 'https://user:pass@example.com/a.png', 'https://example.com/a b.png', 'not-a-url']) {
    assert.equal(studioValidateHttpImageUrl(bad).ok, false, bad);
  }
  assert.equal(studioRenderImagePreviewHtml(''), '');
  assert.doesNotMatch(studioRenderImagePreviewHtml('bad'), /#8b3a2b|--theme-primary-bg/);
  assert.match(studioRenderImagePreviewHtml(image), /aw-codex-img-box[\s\S]*aw-codex-img-wrap[\s\S]*img class="aw-codex-img"/);
  assert.match(studioRenderImagePreviewHtml(image), /onerror=/);
});

test('phenomenon studio hydrates image and preserves all V2.1 fields through narrative edits', () => {
  const raw = { comment: '[DLC][现象][配图回归]', content: `背后的故事：“源头故事”\n配图回归:\n  现象分类: 中性\n  现象烈度: 中度\n  显现时机: 低平稳定\n  关联趋势: 主趋势：魔力\n  适用大区: 全大陆\n  时令倾向: 全年\n  刷新模式: 仅图鉴\n  入池策略: 条件伴生\n  出现大区: 奥古斯提姆\n  出现子区: 白港\n  出现城市/区域: 白港城区\n  出现地貌: 海岸\n  时令: 全年皆可\n  触发时段: 清晨\n  天色前提: 雨后\n  影响: 魔力回升\n  稀有权重: 0.75\n  出现条件: 安全度: ≥50\n  跨槽改写: 炽暖槽 +5\n  景象: 微光\n  叙事钩子: 旅人驻足` };
  const p = createPhenologyStudioPlugin(pluginDeps());
  p.applyEntryToDraft(raw);
  assert.equal(p.ensureDraft().imageUrl, '');
  p.ensureDraft().imageUrl = image;
  p.ensureDraft().scene = '微光 altered';
  const payload = p.buildPayload(p.ensureDraft(), false);
  assert.ok(payload.dirtyPaths.includes('fields.图鉴配图'));
  for (const field of ['刷新模式', '入池策略', '出现大区', '出现子区', '出现城市/区域', '出现地貌', '时令', '触发时段', '天色前提', '影响', '稀有权重', '跨槽改写']) {
    assert.match(payload.content, new RegExp(`  ${field}:`), field);
  }
  assert.match(payload.content, /^背后的故事：“源头故事”\n配图回归:/);
  assert.match(payload.content, new RegExp(`  图鉴配图: ${image.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const roundTrip = parsePhenomenaEntries([{ ...raw, content: payload.content }])[0];
  assert.equal(roundTrip.imageUrl, image);
  p.ensureDraft().imageUrl = '';
  const cleared = p.buildPayload(p.ensureDraft(), false).content;
  assert.doesNotMatch(cleared, /图鉴配图|配图:/);
  p.ensureDraft().imageUrl = 'javascript:alert(1)';
  assert.doesNotMatch(p.buildPayload(p.ensureDraft(), false).content, /图鉴配图/);
});

test('phenomenon alias image stays verbatim until explicitly edited', () => {
  const raw = { comment: '[DLC][现象][别名]', content: '别名:\n  现象分类: 中性\n  配图: https://example.com/old.png\n  刷新模式: 仅图鉴\n  景象: 原稿' };
  const p = createPhenologyStudioPlugin(pluginDeps());
  p.applyEntryToDraft(raw);
  assert.equal(p.ensureDraft().imageUrl, 'https://example.com/old.png');
  p.ensureDraft().scene = '改动';
  const content = p.buildPayload(p.ensureDraft(), false).content;
  assert.match(content, /  配图: https:\/\/example.com\/old.png/);
  assert.doesNotMatch(content, /  图鉴配图:/);
});

for (const domain of ['plant', 'material']) {
  test(`${domain} studio loads real worldbook entry, edits, saves and round-trips image`, async () => {
    const entry = (domain === 'plant' ? resources.plants : resources.materials)[0];
    assert.ok(entry);
    const raw = getLoreAuthorSource(entry);
    assert.ok(raw && typeof raw.content === 'string');
    const d = deps();
    const p = createW3ResourceStudioPlugin(domain, pluginDeps());
    p.applyEntryToDraft(entry);
    assert.equal(p.ensureDraft().name, entry.name);
    const unmodified = p.buildPayload(p.ensureDraft(), false);
    assert.equal(unmodified.content, raw.content);
    p.ensureDraft().imageUrl = image;
    p.ensureDraft().appearance = 'Step 34 edited appearance';
    p.ensureDraft().targetBook = 'Step34 测试世界书';
    const payload = p.buildPayload(p.ensureDraft(), false);
    assert.ok(payload.dirtyPaths.includes('fields.图鉴配图'));
    assert.match(payload.content, new RegExp(`  图鉴配图: ${image.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    const parsed = parseW3ResourceEntries([{ ...raw, content: payload.content }]).all[0];
    assert.equal(parsed.imageUrl, image);
    assert.equal(parsed.name, entry.name);
    const inspected = d.opts.api.authoring.inspectEntry(domain, { ...raw, content: payload.content });
    assert.equal(inspected.entry.imageUrl, image);
    assert.equal(d.opts.api.authoring.previewEntry(domain, payload).canSave, true);
    assert.equal(d.opts.api.authoring.evaluateDraftLive(domain, payload).entry.imageUrl, image);
    const exported = d.opts.api.authoring.exportWorldbook(domain, [payload]);
    const imported = d.opts.api.authoring.importWorldbook(domain, exported);
    assert.equal(imported.entries.length, 1);
    let saved;
    const host = { async getWorldbook() { return []; }, async createOrReplaceWorldbook(_name, rows) { saved = rows; } };
    const registry = createAuthoringRegistry(host, () => {}, () => snap, () => null);
    const result = await registry.saveEntry(domain, payload);
    assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
    assert.equal(parseW3ResourceEntries(saved).all[0].imageUrl, image);
    const invalid = { ...payload, imageUrl: 'ftp://bad', fields: { ...payload.fields, 图鉴配图: 'ftp://bad' } };
    assert.equal(registry.previewEntry(domain, invalid).canSave, false);
    assert.equal((await registry.saveEntry(domain, invalid)).ok, false);
  });
}

test('plant and material codex detail edit actions carry the correct domain and entry', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const creatureSource = fs.readFileSync(path.join(__dirname, '../src/ui/pages/creatureCodexPage.js'), 'utf8');
  const materialSource = fs.readFileSync(path.join(__dirname, '../src/ui/pages/materialCodexPage.js'), 'utf8');
  assert.match(creatureSource, /renderEditEntryBtnHtml\(c, \{ domain: 'plant', entryId: pid, entry: selected \}\)/);
  assert.match(materialSource, /renderEditEntryBtnHtml\(c, \{ domain: 'material', entryId: selectedId, entry: selected \}\)/);
  assert.match(creatureSource, /bindDetailEditEntryAction\(readerDiv, c, \{\s*domain: 'plant',[\s\S]*?entryId: pid/);
});

test('same-name plant and material saves target separate worldbook prefixes', async () => {
  const { savePhenomenonToWorldbook } = require('../src/devEditor');
  const rows = [
    { uid: 1, comment: '[DLC][植物][同名]', name: '[DLC][植物][同名]', content: '植物' },
    { uid: 2, comment: '[DLC][材料][同名]', name: '[DLC][材料][同名]', content: '材料' }
  ];
  let saved;
  const host = { async getWorldbook() { return rows; }, async createOrReplaceWorldbook(_n, next) { saved = next; } };
  const result = await savePhenomenonToWorldbook(host, { name: '同名', targetBook: '测试', bookMode: 'existing' }, form => ({ uid: 0, comment: '[DLC][材料][同名]', name: '[DLC][材料][同名]', content: '更新材料' }));
  assert.equal(result.ok, true);
  assert.equal(saved.length, 2);
  assert.equal(saved[0].content, '植物');
  assert.equal(saved[1].content, '更新材料');
});

test('custom domain preserves undeclared fields and normalizes illustration input', () => {
  const meta = { id: 'custom_test', label: '测试', entryPrefix: '[DLC][测试]', fields: [
    { key: '图鉴配图', label: '图鉴配图', type: 'text', slot: 'illustration' },
    { key: '外观', label: '外观', type: 'textarea' }
  ] };
  const plugin = createManifestAndCustomPlugin(pluginDeps());
  const entry = { name: '自定义', comment: '[DLC][测试][自定义]', content: `自定义:\n  图鉴配图: ![x](${image})\n  外观: 旧外观\n  隐藏附加字段: 必须保留` };
  plugin.applyEntryToCustomDraft('custom_test', entry, meta);
  const xf = plugin.ensureCustomDomainDraft('custom_test', meta);
  assert.equal(xf.fields['图鉴配图'], image);
  xf.fields['外观'] = '新外观';
  const payload = plugin.buildCustomDomainPayload('custom_test', xf, meta, false);
  assert.match(payload.content, /  隐藏附加字段: 必须保留/);
  assert.match(payload.content, new RegExp(`  图鉴配图: ${image.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
});

test('resource studio preserves specific region, empty-macro-region (无), biome scan fallback and single top-level story header', () => {
  const p = createW3ResourceStudioPlugin('plant', pluginDeps());
  const swampPlant = {
    comment: '[DLC][植物][沼泽幻菌]',
    content: '背后的故事：“旧传说”\n沼泽幻菌:\n  植物分类: 超凡魔法真菌\n  品质与层级: 稀有（第3层级）\n  出现大区: 悲鸣沼泽\n  出现子区: 无\n  出现地貌: 沼泽、洞窟\n  时令: 全年皆可\n  外观特征: 幽蓝菌盖'
  };
  p.applyEntryToDraft(swampPlant);
  assert.equal(p.ensureDraft().allRegions, false);
  assert.deepEqual(p.ensureDraft().regionIds, ['wailing_swamp']);
  p.ensureDraft().note = '改写后的传说';
  p.ensureDraft().imageUrl = image;
  const outSwamp = p.buildPayload(p.ensureDraft(), false).content;
  assert.match(outSwamp, /^背后的故事：“改写后的传说”\n沼泽幻菌:/);
  assert.equal((outSwamp.match(/背后的故事/g) || []).length, 1);
  assert.match(outSwamp, /  出现大区: 悲鸣沼泽/);

  const cityOnly = {
    comment: '[DLC][植物][盆栽香草]',
    content: '盆栽香草:\n  植物分类: 超凡魔法植物\n  出现大区: 无\n  出现城市/区域: 迷雾村\n  出现地貌: 城镇'
  };
  p.applyEntryToDraft({ name: '盆栽香草', comment: cityOnly.comment, sourceContent: cityOnly.content, fields: { '出现大区': '无', '出现城市/区域': '迷雾村', '出现地貌': '城镇' }, biomeIds: [] });
  assert.equal(p.ensureDraft().allRegions, false);
  assert.deepEqual(p.ensureDraft().regionIds, []);
  assert.ok(p.ensureDraft().terrains.includes('town'));
  p.ensureDraft().imageUrl = image;
  const outCity = p.buildPayload(p.ensureDraft(), false).content;
  assert.match(outCity, /  出现大区: 无/);
  assert.match(outCity, /  出现城市-区域: 迷雾村/);
});

function createResourceStudioHarness(domain) {
  const { createW3ResourceStudioPlugin } = require('../src/ui/studio/resourceStudioPlugin');
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const { computeWorldWeather } = require('../src/engine');
  const book = require('../worldbooks/世界的世界书.json');
  const snapshot = computeWorldWeather({ seed: 'xsm-resource-test', worldLocation: '奥古斯提姆帝国', worldTime: '复兴纪元488年-3月-15日-星期一-14:00' });
  const authoring = createAuthoringRegistry({
    async getWorldbook() { return book.entries; },
    async createOrReplaceWorldbook() {}
  }, () => {}, () => snapshot, () => null);
  const UI = {};
  const opts = { api: { authoring, environment: { biomeLexResolve: value => value, biomeLexScan: () => [] } } };
  const plugin = createW3ResourceStudioPlugin(domain, {
    getUI: () => UI,
    getOpts: () => opts,
    getHost: () => ({}),
    syncSavedEntryToCodex() {},
    setActiveStatus() {},
    triggerRender() {}
  });
  return { plugin, authoring, opts };
}

test('plant studio structured XSM controls preview and round-trip the complete rule patch', () => {
  const { plugin, authoring } = createResourceStudioHarness('plant');
  const form = plugin.ensureDraft();
  Object.assign(form, {
    name: '结构化星辉草', category: '超凡魔法植物', grade: '精良', baseWeight: '0.08', rarityLabel: '罕见',
    impactText: '魔力回升', seasonText: '4月/5月', periodsText: '清晨', skyText: '雨后',
    allRegions: false, regionIds: ['nosgard'], subRegionIds: [], subRegionsText: '白港旧城区', citiesText: '白港旧城区', terrains: ['forest']
  });
  form._ruleUi.tempMin = 10;
  form._ruleUi.tempMax = 80;
  const payload = plugin.buildPayload(form, false);
  const preview = authoring.previewEntry('plant', payload);
  assert.equal(preview.canSave, true);
  assert.deepEqual(preview.diagnostics, []);
  const inspected = authoring.inspectEntry('plant', { comment: payload.comment, content: preview.content });
  assert.equal(inspected.explicitRule.baseWeight, 0.08);
  assert.equal(inspected.explicitRule.rarityLabel, '罕见');
  assert.equal(inspected.explicitRule.impactText, '魔力回升');
  assert.deepEqual(inspected.explicitRule.months, [4, 5]);
  assert.deepEqual(inspected.explicitRule.periods, ['morning']);
  assert.equal(inspected.explicitRule.skyText, '雨后');
  assert.deepEqual(inspected.explicitRule.regionIds, ['nosgard']);
  assert.equal(inspected.explicitRule.locationInRegion, '白港旧城区');
  assert.deepEqual(inspected.explicitRule.terrainTags, ['forest']);
  assert.match(preview.content, /出现子区:\s*白港旧城区/);
  assert.deepEqual(inspected.explicitRule.plantAxisGate.axes.temperature, [10, 80]);

  plugin.applyEntryToDraft({
    name: '结构化星辉草', comment: '[DLC][植物][结构化星辉草]',
    content: '结构化星辉草:\n  植物分类: 超凡魔法植物\n  出现子区: 旧子区'
  });
  const hydrated = plugin.ensureDraft();
  hydrated.subRegionsText = '新子区';
  const hydratedPayload = plugin.buildPayload(hydrated, false);
  assert.match(hydratedPayload.content, /出现子区:\s*新子区/, 'hydrated resource subregion text edits are not discarded when parsed ids stay unchanged');
});

test('studio field hydration and lexicon hints prefer authoring API DTOs', () => {
  const { studioReadEntryFields, resolveStudioBiomeOptions, studioRenderRawAndDiagnosticsHtml } = require('../src/ui/studio/studioShared');
  let dossierCalls = 0;
  const api = { authoring: {
    getEntryDossier(domain, entry) {
      dossierCalls += 1;
      assert.equal(domain, 'creature');
      assert.equal(entry.name, '探针魔物');
      return { fields: { '生态频率': '罕见', '能力': '幽影突袭: 无声扑击\n雾行: 隐藏身形' }, travelerNoteLabel: '旅人手记', travelerNote: '接口手记' };
    },
    getRuleLexicon(domain) {
      return { fields: { 顶层: { baseWeight: { status: 'active', label: '稀有权重' } } }, sections: {} };
    }
  }, environment: {
    getBiomeLexicon() { return [{ id: 'forest', label: '森林' }, { id: 'mountain', label: '山地' }]; }
  } };
  const parsed = studioReadEntryFields(api, 'creature', '本地解析器不应覆盖接口字段', '探针魔物');
  assert.equal(dossierCalls, 1);
  assert.equal(parsed.fields['生态频率'], '罕见');
  assert.deepEqual(parsed.nested['能力'], [
    { name: '幽影突袭', desc: '无声扑击' },
    { name: '雾行', desc: '隐藏身形' }
  ]);
  assert.equal(parsed.dossier.travelerNote, '接口手记');
  assert.deepEqual(resolveStudioBiomeOptions({ api }), [['forest', '森林'], ['mountain', '山地']]);
  const html = studioRenderRawAndDiagnosticsHtml('探针', '原文', 'creature', api);
  assert.match(html, /稀有权重/, 'lexicon hint accepts the API direct fields shape');
  assert.doesNotMatch(html, /伴生修正|跨槽余波/, 'hardcoded domain hint drift is removed');
});

test('studio raw author-source cache has an explicit destroy-safe clear entry', () => {
  const { studioBindCatalogAuthorSources, studioResolveRawAuthorEntry, studioClearRawSourceCache } = require('../src/ui/studio/studioShared');
  const entry = { name: '缓存探针' };
  const raw = { name: '缓存探针', comment: '[DLC][魔物][缓存探针]', content: '缓存探针:\n  外观特征: 原始作者源码' };
  const opts = { api: {
    authoring: { resolveRawEntry() { return raw; } },
    domains: { getCatalog(domain) { return domain === 'creature' ? { all: [entry], enabled: [entry] } : { all: [], enabled: [] }; }, getEvaluatedState() { return { entries: [] }; } }
  } };
  studioClearRawSourceCache();
  studioBindCatalogAuthorSources(opts);
  assert.equal(studioResolveRawAuthorEntry('creature', entry, opts).content, raw.content);
  studioClearRawSourceCache();
  assert.equal(studioResolveRawAuthorEntry('creature', entry, { api: { authoring: {} } }), undefined, 'clear removes cached author source');
});

test('material studio structured XSM controls and raw override stay on the shared rule DTO path', () => {
  const { plugin, authoring, opts } = createResourceStudioHarness('material');
  const form = plugin.ensureDraft();
  Object.assign(form, { name: '结构化星辉晶', category: '超凡矿物', grade: '精良', baseWeight: '0.12', impactText: '霜气凝结', seasonText: '全年皆可', periodsText: '夜晚' });
  form._ruleUi.manaMin = 20;
  form._ruleUi.manaMax = 90;
  let payload = plugin.buildPayload(form, false);
  let preview = authoring.previewEntry('material', payload);
  let inspected = authoring.inspectEntry('material', { comment: payload.comment, content: preview.content });
  assert.equal(inspected.explicitRule.baseWeight, 0.12);
  assert.equal(inspected.explicitRule.impactText, '霜气凝结');
  assert.deepEqual(inspected.explicitRule.periods, ['night']);
  assert.deepEqual(inspected.explicitRule.plantAxisGate.axes.mana, [20, 90]);

  const cachedRaw = {
    name: '结构化星辉晶', comment: '[DLC][材料][结构化星辉晶]',
    content: '结构化星辉晶:\n  材料分类: 超凡矿物\n  品质与层级: 精良\n<%# astaria-material-rules:v1\n{"baseWeight":0.12,"impactText":"旧规则"}\n%>'
  };
  opts.api.domains = {
    getCatalog: domain => domain === 'material' ? { all: [cachedRaw], enabled: [cachedRaw], entries: [cachedRaw] } : { all: [], enabled: [], entries: [] },
    getEvaluatedState: () => ({ entries: [] })
  };
  plugin.applyEntryToDraft({ name: '结构化星辉晶', comment: '[DLC][材料][结构化星辉晶]', rule: {} });
  const warmedForm = plugin.ensureDraft();
  warmedForm._rawOverrideContent = '结构化星辉晶:\n  材料分类: 超凡矿物\n  品质与层级: 精良\n<%# astaria-material-rules:v1\n{"baseWeight":0.2,"impactText":"魔力回流"}\n%>';
  payload = plugin.buildPayload(warmedForm, false);
  preview = authoring.previewEntry('material', payload);
  inspected = authoring.inspectEntry('material', { comment: payload.comment, content: preview.content });
  assert.equal(payload.rule.baseWeight, 0.2);
  assert.equal(inspected.explicitRule.baseWeight, 0.2);
  assert.equal(inspected.explicitRule.impactText, '魔力回流');
});
