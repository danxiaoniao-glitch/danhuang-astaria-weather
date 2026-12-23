'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  worldbookDlcTitle,
  worldbookHasManagedKey,
  readWorldbookPackFirstLineHeader
} = require('../src/catalog/worldbookTitleCatalog');
const { expandWorldbookPackRows } = require('../src/lorePack');
const { parseLoreEntries, classifyWorldbookEntry, scanActiveWorldbooks } = require('../src/loreScanner');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { parseCreatureEntries } = require('../src/creatures');
const { parseW3ResourceEntries, createMaterialDomain, computeRegionalPlantRumorPool, computeRegionalMaterialCommissionPool } = require('../src/floraMaterialPool');
const { parseBookEntries } = require('../src/bookCatalog');
const { inspectWorldbookCompatibility } = require('../src/versioning');
const { syncOccultWorldbooks } = require('../src/bridge');
const { computeWorldWeather, evaluateEntryRadar, createWeatherDomain } = require('../src/engine');
const { evaluatePhenology, createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createCreatureDomain, detectQuestAssistantCommissionTurn, computeRegionalRumorPool, buildRegionalRumorPrompt } = require('../src/creaturePool');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createWeatherCodexPageDefinition } = require('../src/ui/pages/weatherCodexAdapter');
const { directoryRow: phenologyDirectoryRow } = require('../src/ui/pages/phenologyCodexAdapter');
const { buildCombinedUiStylesheet } = require('../src/ui/styles/uiStyles');

const WB_PATH = path.join(__dirname, '..', 'worldbooks', '世界的世界书.json');

test('workshop [工坊][DLC][玩法机制] rewrite preserves all volumes, occult switch, overview version, and ignores foreign non-managed entries', async () => {
  const rawBook = JSON.parse(fs.readFileSync(WB_PATH, 'utf8'));
  const originalRows = Object.values(rawBook.entries);

  // Rewrite every entry title the exact way the new Workshop rewrites them:
  // [DLC][总集][天象]第二卷 -> [工坊][DLC][玩法机制][天象]第二卷
  // [DLC][神秘学][七曜星辰与群星司职总则] v2.1.4 -> [工坊][DLC][玩法机制][七曜星辰与群星司职总则] v2.1.4
  // [DLC][天气][世界天象总览] v2.2.0 -> [工坊][DLC][玩法机制][世界天象总览] v2.2.0
  // [DLC][灾厄][随机灾厄调度器] -> [工坊][DLC][玩法机制][随机灾厄调度器]
  const rewrittenRows = originalRows.map(row => {
    const srcTitle = String(row.comment || row.name || '').trim();
    const rewrittenTitle = srcTitle.replace(/^\[DLC\]\[[^\[\]]+\]/u, '[工坊][DLC][玩法机制]');
    return { ...row, comment: rewrittenTitle, name: rewrittenTitle };
  });

  // Add foreign entries from other workshop authors that must NOT be false-positively ingested
  const foreignRows = [
    {
      uid: 9001,
      comment: '[工坊][DLC][玩法机制][其他作者的战斗生物说明]',
      key: ['普通触发词'],
      disable: false,
      content: '火龙:\n  生物分类: 亚龙类\n  生命层级: 第四层级\n  出现大区: 全大陆'
    },
    {
      uid: 9002,
      comment: '[工坊][DLC][玩法机制][其他作者的书籍系统]',
      key: ['书店'],
      disable: false,
      content: '外人手册:\n  书籍分类: 文学民俗-小说戏剧\n  信息分级: 公开'
    }
  ];

  const combined = [...rewrittenRows, ...foreignRows];

  // 1. Version compatibility still recognizes 世界天象总览 and shows matched
  const compat = inspectWorldbookCompatibility(combined);
  assert.equal(compat.status, 'matched');
  assert.ok(compat.installedWorldbook);

  // 2. Occult toggle still finds and flips 七曜星辰与群星司职总则
  let mutableRows = combined.map(r => ({ ...r }));
  const host = {
    getWorldbookNames: () => ['工坊世界书'],
    getWorldbook: () => mutableRows,
    createOrReplaceWorldbook: (_, next) => { mutableRows = next; }
  };
  const occultOn = await syncOccultWorldbooks(host, true);
  assert.equal(occultOn.entries, 1);
  const occultRow = mutableRows.find(r => /七曜星辰与群星司职总则/.test(r.comment));
  assert.equal(occultRow.disable, false);

  // 3. Domain counts match original unmodified worldbook exactly (zero foreign false positives)
  assert.equal(parseLoreEntries(combined).all.length, parseLoreEntries(originalRows).all.length);
  assert.equal(parsePhenomenaEntries(combined).length, parsePhenomenaEntries(originalRows).length);
  assert.equal(parseCreatureEntries(combined).length, parseCreatureEntries(originalRows).length);
  const origRes = parseW3ResourceEntries(originalRows);
  const newRes = parseW3ResourceEntries(combined);
  assert.equal(newRes.plants.length, origRes.plants.length);
  assert.equal(newRes.materials.length, origRes.materials.length);
  assert.equal(parseBookEntries(combined).length, parseBookEntries(originalRows).length);
});

test('first-line pack header and managed-key signal unpack volumes even when entry title is completely arbitrary', () => {
  const arbitraryPackWithFirstLine = {
    uid: 10,
    comment: '创意工坊随便改的名字_第一册',
    key: [],
    disable: false,
    content: [
      '[DLC][总集][天象]第一卷',
      '=== [DLC][天气][测试晴岚] ===',
      '编号: 001',
      '自然天象-测试晴岚:',
      '  天象层级: 大区',
      '  气象图标: 晴朗',
      '  出现大区: 全大陆',
      '  时令: 全年皆可',
      '  出现时段: 全天',
      '  天色前提: 无',
      '  三维约束:',
      '    寒暑: [0, 100]',
      '    水汽: [0, 100]',
      '    魔力: [0, 100]',
      '  景象: 测试晴岚漫过山脊。'
    ].join('\n')
  };
  assert.equal(readWorldbookPackFirstLineHeader(arbitraryPackWithFirstLine.content), '[DLC][总集][天象]第一卷');
  const expanded = expandWorldbookPackRows([arbitraryPackWithFirstLine]);
  assert.equal(expanded.length, 1);
  assert.equal(parseLoreEntries([arbitraryPackWithFirstLine]).all[0]?.name, '测试晴岚');

  const managedStandalone = {
    uid: 11,
    comment: '[工坊][DLC][玩法机制][单篇雾花]',
    key: ['脚本托管中，不要念这句话喔'],
    disable: false,
    content: [
      '单篇雾花:',
      '  植物分类: 魔法植物-草本',
      '  品质与层级: 优良',
      '  出现大区: 全大陆',
      '  核心定义: 由托管关键词兜底识别的独立植物条目'
    ].join('\n')
  };
  assert.equal(worldbookHasManagedKey(managedStandalone), true);
  assert.equal(classifyWorldbookEntry(managedStandalone)?.subkind, 'plant');
  assert.equal(parseW3ResourceEntries([managedStandalone]).plants[0]?.name, '单篇雾花');
});

test('刷新模式: 条件必现 triggers 100% deterministically in weather & phenology when time/geo/sky gates match, and stays 0% otherwise', () => {
  const guaranteedWeatherRaw = {
    uid: 103,
    comment: '[DLC][天气][无雾净海之月]',
    key: ['脚本托管中，不要念这句话喔'],
    disable: false,
    content: [
      '旅人手记: “唯独第十二个月份来临，海面上的液球才会彻底消散。”',
      '魔力天象-无雾净海之月:',
      '  刷新模式: 条件必现',
      '  天象层级: 大区',
      '  气象图标: 极光',
      '  出现子区: 雾晶港湾与照雾台地',
      '  时令: -12月',
      '  出现时段: 夜晚',
      '  天色前提: 无雨雪',
      '  景象: 外海三色海雾彻底消散，近海化作平滑澄澈的镜面并垂落极光。',
      '  旅途钩子: 雾晶港迎来一年中最盛大的星轨祭。'
    ].join('\n')
  };

  const competingRandomWeatherRaw = {
    uid: 104,
    comment: '[DLC][天气][普通海风]',
    disable: false,
    content: [
      '自然天象-普通海风:',
      '  天象层级: 大区',
      '  气象图标: 风系',
      '  出现大区: 全大陆',
      '  时令: 全年皆可',
      '  出现时段: 全天',
      '  三维约束:',
      '    寒暑: [0, 100]',
      '    水汽: [0, 100]',
      '    魔力: [0, 100]',
      '  景象: 寻常海风吹拂海岸。'
    ].join('\n')
  };

  const catalog = parseLoreEntries([guaranteedWeatherRaw, competingRandomWeatherRaw]);
  const entry = catalog.byName['无雾净海之月'];
  assert.ok(entry);
  assert.equal(entry.admission.scheduleKind, 'guaranteed_scene');
  assert.equal(entry.admission.poolEligible, true);

  // Matching site (照雾台地 -> bernes_port), month (12月), period (夜晚), clear sky
  const snapMatch = computeWorldWeather({
    seed: 'guaranteed-test-clear',
    worldLocation: '伯伦斯·雾晶-照雾台地',
    worldTime: '复兴纪元488年-12月-15日-21:00',
    mageBias: { temp: 0, moist: -35, magic: 20 },
    unlockedNames: ['无雾净海之月'],
    poolPolicy: { unlockedMode: 'mute' },
    loreCatalog: catalog
  });
  assert.equal(snapMatch.currentRegion.special?.name, '无雾净海之月');
  const radarMatch = evaluateEntryRadar(entry, snapMatch);
  assert.equal(radarMatch.probPct, 100);

  // Wrong month (11月) -> 0%, does NOT trigger 无雾净海之月
  const snapWrongMonth = computeWorldWeather({
    seed: 'guaranteed-test-clear',
    worldLocation: '伯伦斯·雾晶-照雾台地',
    worldTime: '复兴纪元488年-11月-15日-21:00',
    mageBias: { temp: 0, moist: -35, magic: 20 },
    loreCatalog: catalog
  });
  assert.notEqual(snapWrongMonth.currentRegion.special?.name, '无雾净海之月');
  assert.equal(evaluateEntryRadar(entry, snapWrongMonth).probPct, 0);

  // Wrong location (白石镇) -> 0%
  const snapWrongPlace = computeWorldWeather({
    seed: 'guaranteed-test-clear',
    worldLocation: '白石镇',
    worldTime: '复兴纪元488年-12月-15日-21:00',
    mageBias: { temp: 0, moist: -35, magic: 20 },
    loreCatalog: catalog
  });
  assert.notEqual(snapWrongPlace.currentRegion.special?.name, '无雾净海之月');

  // Phenology domain: 刷新模式: 条件必现 bypasses empty weight and triggers 100% when time & geo match
  const guaranteedPhenoRaw = {
    uid: 201,
    comment: '[DLC][现象][岁末星环大礼花]',
    key: ['脚本托管中，不要念这句话喔'],
    disable: false,
    content: [
      '岁末星环大礼花:',
      '  刷新模式: 条件必现',
      '  现象归卷: 人文社会',
      '  现象分类: 良性',
      '  现象烈度: 剧烈',
      '  出现子区: 雾晶港湾与照雾台地',
      '  出现日期: 12月30日',
      '  出现时段: 夜晚',
      '  景象: 岁末最后一夜，凝晶秘社在镜面般的外海燃起贯通天际的星环礼花。',
      '  叙事钩子: 全港旅人齐聚照雾台地仰望花火。'
    ].join('\n')
  };
  const phenoEntries = parsePhenomenaEntries([guaranteedPhenoRaw]);
  assert.equal(phenoEntries.length, 1);
  assert.equal(phenoEntries[0].admission.scheduleKind, 'guaranteed_scene');

  const snapNewYearEve = computeWorldWeather({
    seed: 'pheno-guaranteed',
    worldLocation: '伯伦斯·雾晶-照雾台地',
    worldTime: '复兴纪元488年-12月-30日-22:00',
    loreCatalog: catalog
  });
  // Even with pickRoll = 0.9999 (which would normally hit PHENOLOGY_EMPTY_WEIGHT blank), guaranteed scene hits 100%
  const phenoHit = evaluatePhenology(snapNewYearEve, [], createPhenologyExtensions(), { all: phenoEntries }, {
    sampled: true,
    pickRoll: 0.9999,
    unlockedNames: ['岁末星环大礼花'],
    poolPolicy: { unlockedMode: 'mute' },
    turnCtx: { auditInjection: true }
  });
  assert.equal(phenoHit.picked?.name, '岁末星环大礼花');
  assert.equal(phenoHit.probabilities[phenoEntries[0].id], 1);
  assert.equal(phenoHit.auditDraw.emptyProbability, 0);

  const snapOtherDay = computeWorldWeather({
    seed: 'pheno-guaranteed',
    worldLocation: '伯伦斯·雾晶-照雾台地',
    worldTime: '复兴纪元488年-12月-29日-22:00',
    loreCatalog: catalog
  });
  const phenoMiss = evaluatePhenology(snapOtherDay, [], createPhenologyExtensions(), { all: phenoEntries }, {
    sampled: true,
    pickRoll: 0.5
  });
  assert.equal(phenoMiss.picked, null);
});

test('uncollected guaranteed-scene entries render subtle violet masked class in codex directory and drop it once revealed', () => {
  const css = buildCombinedUiStylesheet();
  assert.match(css, /\.aw-codex-item--guaranteed-masked\s*>\s*\.aw-codex-item-main\s*>\s*b/);
  assert.doesNotMatch(css, /\.aw-codex-item--guaranteed-masked\s*\{[^}]*border-left/s);

  const catalog = parseLoreEntries([
    {
      uid: 1,
      comment: '[DLC][天气][星海巨构降临]',
      content: '魔力天象-星海巨构降临:\n  刷新模式: 条件必现\n  天象层级: 星穹\n  出现大区: 全大陆\n  时令: -12月\n  景象: 巨型星轨在冬夜降临。'
    },
    {
      uid: 2,
      comment: '[DLC][天气][寻常微风]',
      content: '自然天象-寻常微风:\n  天象层级: 大区\n  出现大区: 全大陆\n  景象: 微风拂面。'
    }
  ]);
  const snap = computeWorldWeather({
    seed: 'ui-test',
    worldLocation: '白石镇',
    worldTime: '复兴纪元488年-5月-10日-12:00',
    loreCatalog: catalog
  });

  const UI = {
    snapshot: snap,
    codexFilterTier: 'all',
    codexFilterStatus: 'all',
    codexBrowseAll: false,
    iconMode: 'svg'
  };
  const pageDef = createWeatherCodexPageDefinition({
    UI,
    opts: { getCatalog: () => catalog, getCodex: () => ({ unlocked: {} }) }
  });
  const ctx = pageDef.resolveContext({ UI, opts: { getCatalog: () => catalog, getCodex: () => ({ unlocked: {} }) } }, {});
  const dir = pageDef.units.directory(ctx);
  const guaranteedItem = dir.items.find(it => it.id === '星海巨构降临');
  const normalItem = dir.items.find(it => it.id === '寻常微风');
  assert.equal(guaranteedItem.extraClass, 'aw-codex-item--guaranteed-masked');
  assert.equal(guaranteedItem.title, '??? · 未知星穹');
  assert.equal(normalItem.extraClass, undefined);

  // Once unlocked, it becomes a normal revealed entry without the uncollected violet mask class
  const ctxUnlocked = pageDef.resolveContext({
    UI,
    opts: { getCatalog: () => catalog, getCodex: () => ({ unlocked: { '星海巨构降临': { firstSeen: 1 } } }) }
  }, {});
  const dirUnlocked = pageDef.units.directory(ctxUnlocked);
  const unlockedItem = dirUnlocked.items.find(it => it.id === '星海巨构降临');
  assert.equal(unlockedItem.extraClass, undefined);
  assert.equal(unlockedItem.title, '星海巨构降临');

  // Phenology directory row check
  const phenoLockedRow = phenologyDirectoryRow({
    id: 'phenology:epic',
    entry: { id: 'phenology:epic', name: '巨构潮汐', scheduleKind: 'guaranteed_scene', admission: { scheduleKind: 'guaranteed_scene', poolEligible: true } },
    presentation: { scheduleKind: 'guaranteed_scene', admission: { scheduleKind: 'guaranteed_scene', poolEligible: true } },
    revealed: false,
    encountered: false,
    probability: 0,
    cooldown: 0,
    volumeLabel: '自然',
    valenceLabel: '良性',
    sortMeta: {}
  }, 0, '');
  assert.equal(phenoLockedRow.extraClass, 'aw-codex-item--guaranteed-masked');
});

test('workshop [WS][DLC][扩展/拓展] rewrite matches v2.2.4 overview, toggles occult, ignores third-party [DLC][扩展], and scans fast', async () => {
  const rawBook = JSON.parse(fs.readFileSync(WB_PATH, 'utf8'));
  const originalRows = Object.values(rawBook.entries);
  const rewrittenRows = originalRows.map((row, idx) => {
    const srcTitle = String(row.comment || row.name || '').trim();
    const prefix = idx % 2 === 0 ? '[WS][DLC][扩展]' : '[WS][DLC][拓展]';
    const rewrittenTitle = srcTitle.replace(/^\[DLC\]\[[^\[\]]+\]/u, prefix);
    return { ...row, comment: rewrittenTitle, name: rewrittenTitle };
  });
  const foreignRows = [
    {
      uid: 70,
      comment: '[DLC][扩展][克苏鲁扩展]种族-深潜者',
      key: ['深潜者'],
      disable: false,
      content: '深潜者:\n  生物分类: 异种\n  生命层级: 第三层级\n  出现大区: 全大陆\n  核心定义: 外神眷族'
    },
    {
      uid: 21605,
      comment: '[WS][DLC][扩展][冒险区域][放逐之地]隐风关⭐',
      key: ['隐风关'],
      disable: false,
      content: '<%# poem-workshop-meta:v1-start %>\n隐风关:\n  出现大区: 西北大陆\n  核心定义: 放逐之地关口'
    },
    {
      uid: 289026,
      comment: '[WS][DLC][扩展][世界主设定]',
      key: [],
      constant: true,
      disable: false,
      content: '世界设定:\n  核心定义: 大陆背景'
    },
    ...Array.from({ length: 400 }, (_, i) => ({
      uid: 10000 + i,
      comment: `[本体][角色]测试角色_${i}`,
      key: [`角色_${i}`],
      disable: false,
      content: `角色_${i}:\n  阵营: 奥古斯提姆帝国\n  简介: ${'这是一段较长的角色背景描述文本，包含各种设定细节。'.repeat(20)}`
    }))
  ];
  const combined = [...rewrittenRows, ...foreignRows];

  const baselineCounts = {
    weather: parseLoreEntries(originalRows).all.length,
    phenology: parsePhenomenaEntries(originalRows).length,
    creature: parseCreatureEntries(originalRows).length,
    plants: parseW3ResourceEntries(originalRows).plants.length,
    materials: parseW3ResourceEntries(originalRows).materials.length,
    books: parseBookEntries(originalRows).length
  };

  const compat = inspectWorldbookCompatibility(combined);
  assert.equal(compat.status, 'matched');
  assert.equal(compat.installedWorldbook, '2.2.4');
  assert.equal(compat.anomalies.length, 0);

  let mutableRows = combined.map(r => ({ ...r }));
  const host = {
    getWorldbookNames: () => ['命定之诗与黄昏之歌v4.3'],
    getCharWorldbookNames: () => ({ primary: '命定之诗与黄昏之歌v4.3', additional: [] }),
    getWorldbook: () => mutableRows,
    createOrReplaceWorldbook: (_, next) => { mutableRows = next; }
  };
  const occultOn = await syncOccultWorldbooks(host, true);
  assert.equal(occultOn.entries, 1);
  assert.equal(mutableRows.find(r => /七曜星辰与群星司职总则/.test(r.comment)).disable, false);

  const cache = {};
  const t0 = performance.now();
  await scanActiveWorldbooks(host, { cache, reuseRawProjection: true }, rows => {
    const w = parseLoreEntries(rows);
    assert.equal(w.all.length, baselineCounts.weather);
    assert.equal(parsePhenomenaEntries(rows).length, baselineCounts.phenology);
    assert.equal(parseCreatureEntries(rows).length, baselineCounts.creature);
    const curRes = parseW3ResourceEntries(rows);
    assert.equal(curRes.plants.length, baselineCounts.plants);
    assert.equal(curRes.materials.length, baselineCounts.materials);
    assert.equal(parseBookEntries(rows).length, baselineCounts.books);
    return w;
  });
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 750, `merged workshop scan took ${elapsedMs.toFixed(1)}ms, expected < 750ms`);
});

test('quest-assistant compatibility bridge delivers authentic local monsters, plants, and commission-suitable materials on board refresh & wild rescan', () => {
  const { resolveLocation } = require('../src/regions');
  const { createBookDomain } = require('../src/bookPool');
  const { createPoolCodexService, createLegacyPoolAdapters } = require('../src/poolCodexService');
  const { createInjectionRegistry } = require('../src/injectionRegistry');
  const { createTurnCoordinator } = require('../src/turnCoordinator');
  const { estimateTextTokens } = require('../src/bridge');
  const { createEnvironmentExtensionRegistry } = require('../src/envKernel');

  const rawBook = JSON.parse(fs.readFileSync(WB_PATH, 'utf8'));
  const rows = Object.values(rawBook.entries);

  // 1. Unit check on detectQuestAssistantCommissionTurn across Wild Rescan, Town Init, Relocate, Refill, and Quiet Room
  const wildSnap = computeWorldWeather({
    seed: 'qa-wild',
    worldLocation: '无尽树海-第一前哨站外围雨林',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00'
  });
  // Wild without rescan -> false
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: { 世界: { 地点: '无尽树海' }, 事件: { 任务情报板: { 区域: '诺瓦·瓦伦蒂亚城', 列表: [{ 标题: '旧委托1' }, { 标题: '旧委托2' }, { 标题: '旧委托3' }] } } },
    snapshot: wildSnap
  }), false);
  // Wild WITH 待重扫 (野外免费探索 / 100 FP 重扫) -> true!
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: { 世界: { 地点: '无尽树海' }, 事件: { 任务情报板: { 待重扫: { 野外免费探索: true, 消息数: 12 }, 列表: [] } } },
    snapshot: wildSnap
  }), true);

  const valenciaSnap = computeWorldWeather({
    seed: 'qa-city',
    worldLocation: '诺瓦·瓦伦蒂亚城',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00'
  });
  // First-ever entry into town when quest-assistant worldbook is active -> true!
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: { 世界: { 地点: '诺瓦·瓦伦蒂亚城' }, 事件: {} },
    snapshot: valenciaSnap,
    questAssistantWorldbook: true
  }), true);
  // Relocate from 雾晶港 to 诺瓦·瓦伦蒂亚城 -> true!
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: { 世界: { 地点: '诺瓦·瓦伦蒂亚城' }, 事件: { 任务情报板: { 区域: '雾晶港', 列表: [{ 标题: 'A' }, { 标题: 'B' }, { 标题: 'C' }] } } },
    snapshot: valenciaSnap
  }), true);
  // Private bedroom -> false!
  assert.equal(detectQuestAssistantCommissionTurn({
    statData: { 世界: { 地点: '我的卧室' }, 事件: {} },
    snapshot: { location: { raw: '我的卧室' } },
    questAssistantWorldbook: true
  }), false);

  // 2. Material suitability check: excludes miracle-only orbs & legendary dragon blood, keeps authentic local minerals/resins
  const parsedRes = parseW3ResourceEntries(rows);
  const mistSnap = computeWorldWeather({
    seed: 'qa-mist',
    worldLocation: '雾晶港',
    worldTime: '复兴纪元488年-4月-10日-星期二-14:00'
  });
  const mistMats = computeRegionalMaterialCommissionPool(parsedRes.materials, mistSnap.environment, { seed: 'qa-mist', occultEnabled: true });
  assert.ok(mistMats.length >= 1 && mistMats.length <= 2);
  for (const m of mistMats) {
    assert.doesNotMatch(m.entry.name, /白金色雾球|青蓝色雾球|金橙色雾球|倒转日月耀石|龙血/);
  }

  // 3. Full TurnCoordinator end-to-end simulation in 无尽树海 (player only says "继续赶路", zero "委托" keyword, even with near encounter!)
  const envExt = createEnvironmentExtensionRegistry();
  const phenoExt = createPhenologyExtensions();
  const domains = createDomainRegistry();
  domains.ingest(rows, {}, {
    upsert: [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenoExt, envExt), createMaterialDomain(), createBookDomain()]
  });
  const memStore = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const fakePrefs = { get: key => key === 'modCreature' ? true : false };
  const creatureState = { enabled: true, poolModes: {}, mutedIds: [], entries: domains.getCatalog('creature').all };
  const pools = createPoolCodexService(domains, memStore, createLegacyPoolAdapters({}, creatureState, fakePrefs, () => {}));
  const injection = createInjectionRegistry(domains, id => pools.getPoolPolicy(id).enabled);
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens, phenologyExtensions: phenoExt });

  const treeSeaSnap = computeWorldWeather({
    seed: 'qa-treesea-e2e',
    worldLocation: '无尽树海-龙骨丘陵',
    worldTime: '复兴纪元488年-5月-2日-星期一-10:00',
    loreCatalog: domains.getCatalog('weather')
  });
  const firstTreeMonster = domains.getCatalog('creature').all.find(e => !e.disabled && (e.v2GeoScope?.subRegionIds || []).includes(treeSeaSnap.location.subRegionId));
  const vars = firstTreeMonster ? { astaria_creature_journal_v1: [{ op: 'near', id: firstTreeMonster.codexId, floor: 1 }] } : {};
  const turnCtx = {
    msgId: 2,
    isUserTurn: true,
    allowCollect: false,
    seed: treeSeaSnap.seed,
    pureChassisMode: false,
    occultSystemEnabled: true,
    questAssistantWorldbook: true,
    statData: {
      世界: { 时间: '复兴纪元488年-5月-2日-星期一-10:00', 地点: '无尽树海-龙骨丘陵' },
      事件: { 任务情报板: { 待重扫: { 野外免费探索: true, 消息数: 2 }, 列表: [] } }
    },
    chat: [{ message_id: 2, role: 'user', is_user: true, message: '继续沿着山道向前走。' }],
    recentUserTexts: ['继续沿着山道向前走。'],
    recentAiTexts: ['雨后的林间腾起白雾。'],
    latestRawAiMessage: '雨后的林间腾起白雾。'
  };
  const evaluated = coordinator.evaluateDomains(turnCtx, treeSeaSnap.environment, [], vars, treeSeaSnap);
  const projected = coordinator.projectPrompts(turnCtx, treeSeaSnap.environment, evaluated.outputs, evaluated.delivery, {
    creature: evaluated.delivery?.creatureText || ''
  });
  const creatureWire = projected.patch.astaria_creature_inject?.text || '';

  assert.match(creatureWire, /【区域生态名录·客观背景】/);
  assert.match(creatureWire, /委托对齐：本轮若刷新任务情报板或野外机遇/);
  const rosterLines = creatureWire.split('\n').filter(line => /^- (?:本地|城外·.+|邻近·.+|.+附近)｜/.test(line));
  assert.ok(rosterLines.length >= 5 && rosterLines.length <= 7, `expected compact monster+plant+material roster (5..7 lines), got ${rosterLines.length}:\n${rosterLines.join('\n')}`);
  assert.ok(rosterLines.some(line => /｜Tier [1-5]｜/.test(line)), 'includes authentic local monsters');
  assert.ok(rosterLines.some(line => !/｜Tier |｜材料·/.test(line)), 'includes authentic local seasonal plants');
  assert.ok(rosterLines.some(line => /｜材料·/.test(line)), 'includes authentic commission-suitable local materials');
  const qaOnlySlice = creatureWire.slice(creatureWire.indexOf('【区域生态名录·客观背景】')).replace(/\n(?:\[图鉴渐进披露规则\]|<\/creature_ecology>)[\s\S]*$/, '');
  assert.ok(estimateTextTokens(qaOnlySlice) <= 460, `expected slimmed quest-assistant roster <= 460 tokens, got ${estimateTextTokens(qaOnlySlice)}`);

  // 4. Conditional Token disclosure row: hidden when 任务助手 is NOT mounted, visible when 任务助手 IS mounted
  const { createTokenStatsHelper } = require('../src/ui/units/tokenStatsUnit');
  const helperNoQa = createTokenStatsHelper({
    UI: {},
    opts: {
      getCreatureState: () => ({ enabled: true, entries: [{ id: 'c1' }] }),
      api: {
        injection: {
          previewTokenStats: () => ({
            atmosBaseChars: 200, atmosBaseTokens: 210,
            atmosChars: 50, atmosTokens: 55, realismChars: 90, realismTokens: 98, deltaTokens: 43,
            creatureChars: 0, creatureTokens: 0,
            questAssistantMounted: false, questAssistantActive: false, questAssistantChars: 0, questAssistantTokens: 0
          })
        }
      }
    }
  });
  assert.doesNotMatch(helperNoQa.renderTokenStatsBarHtml(true).html, /data-aw-token-row="questAssistant"/);

  const helperWithQa = createTokenStatsHelper({
    UI: {},
    opts: {
      getCreatureState: () => ({ enabled: true, entries: [{ id: 'c1' }] }),
      api: {
        injection: {
          previewTokenStats: () => ({
            atmosBaseChars: 200, atmosBaseTokens: 210,
            atmosChars: 50, atmosTokens: 55, realismChars: 90, realismTokens: 98, deltaTokens: 43,
            creatureChars: 0, creatureTokens: 0,
            questAssistantMounted: true, questAssistantActive: true, questAssistantChars: 292, questAssistantTokens: 318
          })
        }
      }
    }
  });
  const htmlWithQa = helperWithQa.renderTokenStatsBarHtml(true).html;
  assert.match(htmlWithQa, /data-aw-token-row="questAssistant"/);
  assert.match(htmlWithQa, /冒险手记委托桥接/);
  assert.match(htmlWithQa, /292 字 · 约 318 Tokens/);
  assert.match(htmlWithQa, /528<\/b> Tokens · 492 字/);
});
