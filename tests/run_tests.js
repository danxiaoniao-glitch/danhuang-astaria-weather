const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { parseWorldTime, addDays, getCelestialState } = require('../src/calendar');
const { REGIONS, mapDisasterToRegions, resolveLocation, getSubRegionsForRegion } = require('../src/regions');
const { parseLoreEntries, findBracketedLoreTerms, parseBracketPair } = require('../src/loreScanner');
const { computeWorldWeather, computeRegionSubRegions, matchEntryCondition, detectEternalNight, extractChasedPhenomena, extractAscensionState, detectWeatherMageAffinity, evaluateEntryRadar, resolvePhenomenonBaseOverride, resolveDisplayMoistLabel, evaluateRegionCandidates, evaluateRegionSpecial, buildRegionSpecialPlan, buildLocalSurprisePlan, resolveEntryConditionEnvelope } = require('../src/engine');
const { buildTavernWorldbookEntry } = require('../src/devEditor');
const { buildPromptText, buildPromptResult, formatWeatherLoreForPrompt, toggleChasePin, getRealismTokenStats, saveWeatherToChat } = require('../src/bridge');
const { extractNarrativeBodyForCodex } = require('../src/dossierParser');
const { memoStorageLoadCodex, recordCodexFromSnapshot, loadMemoBook, exportMemoDiaryText, importMemoDiaryText, toggleMemoPin,
  renameMemoGroup, upsertMemoSticker, tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync,
  loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, listMemoVaultSnapshots, saveMemoVaultSnapshot, loadMemoShare, setMemoShare,
  clearMemoShare } = require('../src/memoStorage');
const { loadBlacklist, toggleBlacklist, clearBlacklist, loadMutedPool, toggleMutedPool, clearMutedPool, loadPoolPolicy,
  savePoolPolicy, loadRealismMode, saveRealismMode, loadWeatherBracket, saveWeatherBracket, loadContinentBrief, saveContinentBrief,
  loadSubRegionBrief, saveSubRegionBrief, loadPureChassisMode, savePureChassisMode } = require('../src/storageAdapter');
const { createTextFloatController, isNodeSkipped } = require('../src/textFloat');
const { createMemoBookController, MB_FONTS, MB_TEXTURES, MB_RULINGS, MB_STICKER_PACKS } = require('../src/memoBook');
const { createMapUiController, formatCreatureSections } = require('../src/ui');
const { bootAstariaWeather, scheduleInitialAutoReload, loadCdnConfig, saveCdnConfig, buildJsdelivrUrls, fetchAndRunCdnBundle } = require('../src/main');
const { build } = require('../build');
const { readHistoricalWorldbook, withHistoricalEngine } = require('./historical-worldbooks');
const { parseCreatureEntries, evaluateCreature } = require('../src/creatures');
const { computeCreaturePool, buildCreaturePrompt, COOLDOWN_TURNS } = require('../src/creaturePool');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION, deriveWorldbookVersion, REMOTE_TAGS_CACHE_TTL_MS, compareSemVer, inspectWorldbookCompatibility, resolveRemoteVersionsFromTags, fetchRemoteVersionTags, evaluateUpdateState, getVersionState } = require('../src/versioning');
const { getCandidateWeight, pickWeighted, resolvePoolPolicy, recentPoolIds } = require('../src/poolKernel');
const { computePressureSlots, evaluatePhenology, projectPhysicalTempC, environmentOf, readPhenologySiteTags,
  PHENOLOGY_PROTOTYPES, CLIMATE_FAMILY_BY_TYPE, CLIMATE_PROJECTION_MATRIX, COMPOUND_PROJECTION_RULES } = require('../src/phenology');
const { register: registerCreatureFragmentTests, readCreatureFixture } = require('./creature-fragment-prompts');
const { book: creatureBook, illustrated: hasIllustratedCreatureBook } = readCreatureFixture();
const unifiedWorldbook = require('../worldbooks/世界的世界书.json');
const repoRoot = path.join(__dirname, '..');
const scratch = path.join(repoRoot, 'roming', 'demo-weather-creature');

function createRunTestMemoApi(host) {
  const storage = require('../src/memoStorage');
  const names = ['loadMemoBook', 'saveMemoNote', 'toggleMemoPin', 'renameMemoGroup', 'upsertMemoSticker', 'removeMemoSticker',
    'tearMemoPage', 'claimInboxPaper', 'dismissInboxPaper', 'clearInboxPapers', 'applyMemoCodexSync', 'listMemoVaultSnapshots',
    'saveMemoVaultSnapshot', 'loadMemoShare', 'setMemoShare', 'clearMemoShare', 'loadFavoriteMemes', 'addFavoriteMeme',
    'removeFavoriteMeme', 'importMemoDiaryText'];
  const api = Object.fromEntries(names.map(name => [name, (...args) => storage[name](host, ...args)]));
  const bridge = require('../src/bridge');
  api.formatSnapshotTimestamp = storage.memoStorageFormatSnapshotTimestamp;
  api.extractStorySnippetForMemo = bridge.extractStorySnippetForMemo;
  api.exportMemoDiaryText = (memoBook, saveLabel, opts) => storage.exportMemoDiaryText(memoBook, saveLabel, { ...(opts || {}), host });
  api.capturePresentCharacters = bridge.capturePresentCharacters;
  api.captureContext = (phenomName = '') => {
    const statData = host.getStatData?.() || host.getVariables?.()?.stat_data || {};
    const aiTexts = host.getAiTexts?.() || [];
    return { characters: bridge.capturePresentCharacters(statData, aiTexts), snippet: bridge.extractStorySnippetForMemo(aiTexts, phenomName) };
  };
  return api;
}

function makeScratchDir(prefix) {
  fs.mkdirSync(scratch, { recursive: true });
  return fs.mkdtempSync(path.join(scratch, prefix));
}

// Use the unmodified split books for historical scan counts and original habitat contracts.
const legacyWeatherBook = () => readHistoricalWorldbook('weather');
const legacyCreatureBook = () => readHistoricalWorldbook('creature');

let passed = 0;
const queue = [];
function test(name, fn) {
  queue.push({ name, fn });
}

function openMasterCodex(ctrl) {
  ctrl.UI.codexDomain = 'master';
  ctrl.UI.codexOpen = true;
  const ownerDoc = ctrl.UI.doc || ctrl.UI.hostDoc;
  if (!ctrl.UI.codexModal && ownerDoc?.body) {
    const modal = ownerDoc.createElement('div');
    modal.id = '__aw_codex_modal__';
    modal.ownerDocument = ownerDoc;
    ownerDoc.body.appendChild(modal);
    ctrl.UI.codexModal = modal;
  }
  ctrl.renderAll(true);
  const modal = ctrl.UI.codexModal;
  assert.ok(modal, 'master codex modal exists');
  return modal._awShell?.bodyDiv || modal;
}

function masterCodexHtml(ctrl) {
  const shell = ctrl.UI.codexModal?._awShell;
  if (!shell) return ctrl.UI.codexModal?.innerHTML || '';
  return [shell.domainTabs, shell.headDiv, shell.tokenBarDiv, shell.filterBtnsSpan, shell.bodyDiv]
    .map(el => el?.innerHTML || '').join('');
}

function stepMemoAppearance(modal, setting, direction, count = 1) {
  for (let i = 0; i < count; i++) {
    const selector = `[data-aw-mb-style-step="${setting}:${direction}"]`;
    const button = modal.querySelector(selector);
    assert.ok(button && typeof button.onclick === 'function', `Appearance stepper ${setting}:${direction} is interactive`);
    button.onclick({ stopPropagation() {} });
  }
}

async function runAll() {
  for (const item of queue) {
    try {
      await item.fn();
      passed++;
      console.log('✓', item.name);
    } catch (err) {
      console.error('✗', item.name);
      console.error(err);
      process.exitCode = 1;
    }
  }
  console.log(`\nTotal passed: ${passed}/${queue.length}`);
  process.exit(process.exitCode ? process.exitCode : 0);
}

// 1. Calendar & Celestial Tests
test('Calendar parses canonical 360-day date & tolerates day=31', () => {
  const t1 = parseWorldTime('复兴纪元488年-3月-15日-星期一-14:00');
  assert.strictEqual(t1.year, 488);
  assert.strictEqual(t1.month, 3);
  assert.strictEqual(t1.day, 15);
  assert.strictEqual(t1.season, '初春');
  assert.strictEqual(t1.periodId, 'noon');
  assert.strictEqual(t1.periodLabel, '中午');

  const t31 = parseWorldTime('复兴纪元488年-5月-31日-星期日-23:45');
  assert.ok(t31);
  assert.strictEqual(t31.canonicalDay, 30);
  assert.strictEqual(t31.periodId, 'night');
  assert.strictEqual(t31.weekdayChar, '日');

  const next = addDays(parseWorldTime('复兴纪元488年-3月-30日-星期二-12:00'), 1);
  assert.strictEqual(next.month, 4);
  assert.strictEqual(next.day, 1);
  assert.strictEqual(next.season, '盛夏');
});

test('Celestial rhythms align with 天穹概览', () => {
  const tFull = parseWorldTime('复兴纪元488年-4月-15日-星期日-12:10');
  const cFull = getCelestialState(tFull, { isArctic: false, eternalNight: false });
  assert.strictEqual(cFull.blueMoon.manaTide, true);
  assert.strictEqual(cFull.blueMoon.manaEbb, false);
  assert.strictEqual(cFull.cometPeak, true);
  assert.strictEqual(cFull.cometDaylight, true);
  assert.strictEqual(cFull.skyClockWindow, true);
  assert.ok(cFull.doubleStar.includes('炽炬星遮掩守望星'));

  const tMeteor = parseWorldTime('复兴纪元488年-4月-3日-星期二-22:00');
  const cMeteor = getCelestialState(tMeteor, { isArctic: false, eternalNight: false });
  assert.ok(cMeteor.meteorStatus.includes('流星雨'));
  assert.strictEqual(cMeteor.meteorPeak, true);

  const tNew = parseWorldTime('复兴纪元489年-10月-1日-星期三-00:10');
  const cNew = getCelestialState(tNew, { isArctic: false, eternalNight: false });
  assert.strictEqual(cNew.blueMoon.manaEbb, true);
  assert.strictEqual(cNew.cometPeak, true);
  assert.strictEqual(cNew.skyClockWindow, true);
  assert.ok(cNew.doubleStar.includes('守望星遮掩炽炬星'));

  const tArcticWhiteNight = parseWorldTime('复兴纪元488年-6月-10日-星期五-22:00');
  const cArc = getCelestialState(tArcticWhiteNight, { isArctic: true, eternalNight: false });
  assert.strictEqual(cArc.arcticWhiteNight, true);
  assert.strictEqual(cArc.ringVisible, false);
});

// 2. Regions, Sanctuaries, Maritime Fallback & Disaster Mapping
test('13 Regions, Sanctuaries & Maritime Fallback resolve accurately', () => {
  assert.strictEqual(REGIONS.length, 13);
  REGIONS.forEach(r => {
    assert.ok(r.nx > 0 && r.nx < 1 && r.ny > 0 && r.ny < 1);
  });

  const valInner = resolveLocation('阿斯塔利亚-瓦伦蒂亚公国-诺瓦·瓦伦蒂亚城-广场');
  assert.strictEqual(valInner.regionId, 'endless_trees');
  assert.ok(valInner.sanctuary && valInner.sanctuary.name === '瓦伦蒂亚内城');

  const valOuter = resolveLocation('阿斯塔利亚-无尽树海-瓦伦蒂亚外环-哨站');
  assert.strictEqual(valOuter.sanctuary, null);

  const fogAcademy = resolveLocation('伯伦斯法环-雾晶港-雾晶学院结界内');
  assert.strictEqual(fogAcademy.regionId, 'bernes_fog');
  assert.ok(fogAcademy.sanctuary && fogAcademy.sanctuary.name === '雾晶学院结界');

  const ship = resolveLocation('东海航线区-商船-甲板');
  assert.strictEqual(ship.regionId, 'augustium');
  assert.strictEqual(ship.isMaritime, true);

  const iceShip = resolveLocation('北部冻海-破冰船');
  assert.strictEqual(iceShip.regionId, 'exile_frozen');
});

test('Disaster mapping isolates 火风暴 to 兽族大草原 without spilling to 暴风沙漠', () => {
  const mapped = mapDisasterToRegions('火风暴', '兽族联盟', '奥古斯提姆帝国-艾瑟嘉德');
  assert.deepStrictEqual(mapped, ['beast_steppe']);

  const wf = mapDisasterToRegions('白霜', '诺斯加德', '');
  assert.deepStrictEqual(wf, ['exile_frozen', 'nosgard']);
});

// 3. Lorebook Scanner (including custom future metadata & disabled filtering)
test('LoreScanner classifies existing & future entries and skips disabled/meta', () => {
  const sampleEntries = [
    { uid: 1, comment: '[DLC][天气][世界天象总览]', disable: false, content: '定位与锚定:' },
    { uid: 2, comment: '[DLC][天气][台风]', disable: false, content: '自然天象-台风:\n  常见地带: 索伦蒂斯王国沿海\n  时令倾向: 4至8月\n  景象: 铅黑低云贴着海面疾走。' },
    { uid: 3, comment: '[DLC][天气][凝露]', disable: false, content: '元素天象-凝露:\n  显现地带: 精灵王庭林野\n  景象: 露珠在草叶凝结。' },
    { uid: 4, comment: '[DLC][天气][旅者的金风]', disable: false, content: '神恩天象-旅者的金风:\n  显现地带: 帝国官道\n  景象: 暖金色顺风吹过大道。' },
    { uid: 5, comment: '[DLC][天气][彩影之夜]', disable: true, content: '星穹天象-彩影之夜:\n  出现条件: 15日\n  景象: 三色长影。' },
    { uid: 6, comment: '[DLC][天气][星雨落花]', disable: false, content: '天象层级: 微观\n预报简介: 星屑化作落花轻吻树梢。\n图鉴配图: https://i.ibb.co/demo/starflower.png\n适用大区: 精灵王庭\n触发时段: 夜\n适用月份: 4月,5月\n气象图标: 🌸\n景象: 很长的描述。' },
    { uid: 7, comment: '[DLC][灾厄][火风暴]', disable: false, content: '灾厄天象-火风暴:\n  常见地带: 兽族联盟风语草原\n  景象: 烈焰火墙席卷草原。' }
  ];

  const cat = parseLoreEntries(sampleEntries);
  assert.strictEqual(cat.byName['世界天象总览'], undefined);
  assert.strictEqual(cat.byName['台风'].tier, 'region');
  assert.strictEqual(cat.byName['凝露'].tier, 'micro');
  assert.strictEqual(cat.byName['旅者的金风'].tier, 'grace');
  assert.strictEqual(cat.byName['彩影之夜'].disabled, true);
  assert.strictEqual(cat.enabled.some(e => e.name === '彩影之夜'), false);

  const custom = cat.byName['星雨落花'];
  assert.strictEqual(custom.tier, 'micro');
  assert.strictEqual(custom.summary, '星屑化作落花轻吻树梢。');
  assert.deepStrictEqual(custom.regionIds, ['elven_court']);
  assert.deepStrictEqual(custom.periods, ['night']);
  assert.deepStrictEqual(custom.months, [4, 5]);
  assert.strictEqual(custom.explicitIcon, '🌸');
  assert.strictEqual(custom.imageUrl, 'https://i.ibb.co/demo/starflower.png');
});

// 4. Engine Determinism, 5-Day Storm Desert Rain, Anti-Spoiler & Prompt Bridge
test('Engine is deterministic, enforces Storm Desert 5-day rain & non-spoiler 3-day forecast', () => {
  const catalog = parseLoreEntries([
    { uid: 1, comment: '[DLC][天气][生之雨]', disable: false, content: '元素天象-生之雨:\n  显现地带: 精灵王庭全境\n  景象: 细密温软的雨丝斜斜洒下。' },
    { uid: 2, comment: '[DLC][天气][魔力涨潮]', disable: false, content: '魔力天象-魔力涨潮:\n  触发倾向: 15日、16日\n  景象: 空气里浮动着极淡的微光尘流。' },
    { uid: 3, comment: '[DLC][天气][旅者的金风]', disable: false, content: '神恩天象-旅者的金风:\n  显现地带: 官道\n  景象: 暖金色顺风。' },
    { uid: 4, comment: '[DLC][天气][不落黄昏]', disable: false, content: '奇幻天象-不落黄昏:\n  显现地带: 艾瑟嘉德\n  景象: 暗金暮光。' },
    { uid: 5, comment: '[DLC][灾厄][火风暴]', disable: false, content: '灾厄天象-火风暴:\n  常见地带: 兽族大草原\n  景象: 烈焰火墙。' }
  ]);

  const snapA = computeWorldWeather({
    seed: 'test-seed-1',
    worldTime: '复兴纪元488年-3月-5日-星期五-14:00',
    worldLocation: '卡拉什利亚斯-暴风沙漠-巡天王庭',
    statData: {
      事件: {
        随机灾厄: { 状态: '爆发', 当前灾厄: '火风暴', 所属地区: '兽族联盟' },
        信号: []
      }
    },
    loreCatalog: catalog
  });
  const snapB = computeWorldWeather({
    seed: 'test-seed-1',
    worldTime: '复兴纪元488年-3月-5日-星期五-14:00',
    worldLocation: '卡拉什利亚斯-暴风沙漠-巡天王庭',
    statData: {
      事件: {
        随机灾厄: { 状态: '爆发', 当前灾厄: '火风暴', 所属地区: '兽族联盟' },
        信号: []
      }
    },
    loreCatalog: catalog
  });

  // Deterministic across Swipe/reload
  assert.deepStrictEqual(snapA.regions.augustium.base, snapB.regions.augustium.base);
  // Storm desert 5-day rain rule (day 5 => totalDays % 5 === 4)
  const migratedDesert=snapA.regions.beast_steppe.subRegions.find(sr=>sr.id==='storm_desert_behemoth');
  assert.strictEqual(migratedDesert.base.kind,'rain');
  // Disaster isolated to beast_steppe, NOT storm_desert
  assert.ok(snapA.regions.beast_steppe.subRegions.some(sr=>sr.special?.kind==='disaster'&&sr.id!=='storm_desert_behemoth'));
  assert.notEqual(migratedDesert.special?.kind,'disaster');

  // Anti-spoiler check on 3-day forecasts across all 15 regions
  for (const r of Object.values(snapA.regions)) {
    for (const f of r.forecast.slice(1)) {
      assert.ok(!/旅者的金风|不落黄昏|火风暴/.test(f.dayLabel + f.celestialHint));
    }
  }

  // Silent mana rule on non-tide day (day 5) + default off vs opt-in 14-region brief check
  const promptNormal = buildPromptText(snapA);
  assert.ok(promptNormal.includes('[系统接管]'));
  assert.ok(promptNormal.includes('勿擅改战斗数值或造绝境'));
  assert.ok(!promptNormal.includes('魔力浓度'));
  assert.ok(!promptNormal.includes('他地传讯/远望参照，勿播报:'), '14-region brief defaults to OFF in v1.5.2 to save tokens');
  const promptWithBrief = buildPromptText(snapA, { continentBrief: true });
  assert.ok(promptWithBrief.includes('他地传讯/远望参照，勿播报:'));
  assert.ok(promptWithBrief.includes('索伦蒂斯:'));
  assert.ok(!promptWithBrief.includes('兽族大草原:'), 'the migrated current macro is omitted from other-region brief');
  assert.ok(!promptWithBrief.includes('(火风暴·灾厄)'), 'continent brief does not stamp a blanket disaster on the migrated desert');

  // Full moon day 15 injects mana tide without repeating (魔力涨潮) 14 times in the all-region summary
  const snapTide = computeWorldWeather({
    seed: 'test-seed-1',
    worldTime: '复兴纪元488年-4月-15日-星期一-21:00',
    worldLocation: '精灵王庭-艾尔文海姆',
    statData: { 事件: { 信号: [] } },
    loreCatalog: catalog
  });
  const promptTide = buildPromptText(snapTide, { continentBrief: true });
  assert.ok(promptTide.includes('魔力涨潮'));
  const briefLine = promptTide.split('\n').find(l => l.startsWith('他地传讯/远望参照，勿播报:')) || '';
  assert.ok(briefLine && !briefLine.includes('(魔力涨潮)'));

  // Eternal Night overrides all 15 regions even at 14:00 daytime & blocks sunlit entries
  const snapEternal = computeWorldWeather({
    seed: 'test-seed-1',
    worldTime: '复兴纪元488年-4月-15日-星期一-14:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    statData: { 事件: { 信号: ['阿斯塔利亚的永夜_active'] } },
    loreCatalog: catalog
  });
  assert.strictEqual(snapEternal.eternalNight, true);
  assert.strictEqual(snapEternal.celestial.eternalNight, true);
  for (const r of Object.values(snapEternal.regions)) {
    assert.ok(r.base.label.startsWith('永夜·'), `Expected 永夜· prefix on ${r.id}, got ${r.base.label}`);
    assert.notStrictEqual(r.base.icon, 'sun');
    assert.notStrictEqual(r.base.icon, 'partly');
  }
  const promptEternal = buildPromptText(snapEternal);
  assert.ok(promptEternal.includes('阿斯塔利亚的永夜'));
  assert.ok(promptEternal.includes('全域天象覆写'));

  // News fallback detects Eternal Night without MVU 事件.信号, while ignoring 永夜盟约 / 永夜长垣
  assert.strictEqual(detectEternalNight({
    事件: { 信号: ['SEED_INIT'] },
    新闻: { 阿斯塔利亚快讯: { 尊位行迹: '阿斯塔利亚的永夜降临全境', 灾害预警: '白昼消失，万物入暗' } }
  }), true);
  assert.strictEqual(detectEternalNight({
    事件: { 信号: ['SEED_INIT'] },
    新闻: { 阿斯塔利亚快讯: { 势力要闻: '永夜盟约十三席在永夜长垣以南与圣殿会晤' } }
  }), false);
  assert.strictEqual(detectEternalNight({
    事件: { 信号: ['SEED_INIT'] },
    新闻: { 阿斯塔利亚快讯: { 灾害预警: '阿斯塔利亚的永夜已结束，天空重归白昼' } }
  }), false);
  assert.strictEqual(detectEternalNight({ 事件: { 信号: ['SEED_INIT'] } }, 'on'), true);
  assert.strictEqual(detectEternalNight({ 事件: { 信号: ['阿斯塔利亚的永夜_active'] } }, 'off'), false);

  const snapEternalEnded = computeWorldWeather({
    seed: 'test-seed-1',
    worldTime: '复兴纪元488年-4月-15日-星期一-14:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    statData: { 事件: { 信号: ['阿斯塔利亚的永夜_active', '阿斯塔利亚的永夜_ended'] } },
    loreCatalog: catalog
  });
  assert.strictEqual(snapEternalEnded.eternalNight, false);

  const mockRegion = snapEternal.regions.augustium;
  const mockAxes = { effectiveTemp: 55, effectiveMoist: 55, wind: 40 };
  const clearDarkBase = { kind: 'clear', label: '永夜·暗夜星穹', icon: 'clear_night', justCleared: false };
  assert.strictEqual(matchEntryCondition({ name: '太阳雨', tier: 'nature', periods: ['noon'] }, mockRegion, snapEternal.time, { kind: 'rain_light' }, mockAxes, snapEternal.celestial, snapEternal.location, true), false);
  assert.strictEqual(matchEntryCondition({ name: '绚丽霞光', tier: 'nature', periods: ['dusk'] }, mockRegion, snapEternal.time, clearDarkBase, mockAxes, snapEternal.celestial, snapEternal.location, true), false);
  assert.strictEqual(matchEntryCondition({ name: '映天', tier: 'celestial', periods: ['night'] }, mockRegion, snapEternal.time, clearDarkBase, mockAxes, snapEternal.celestial, snapEternal.location, true), true);
});

// 4b. Player Chasing Phenomena (主动追气象权重倾斜：拉高权重、恪守条件、保留混沌不白送)
test('Player chasing phenomena boosts odds & weights while preserving preconditions and chaos', () => {
  const chaseCatalog = parseLoreEntries([
    { comment: '[DLC][天气][极光爆发]', enabled: true, content: '自然天象-极光爆发:\n  显现地带: 雾晶港\n  时令倾向: 12月晴夜\n  景象: 绿紫极光垂落苍穹。' },
    { comment: '[DLC][天气][星环连闪]', enabled: true, content: '星穹天象-星环连闪:\n  显现地带: 全大陆\n  时令倾向: 全年晴夜\n  景象: 老银色星环依次闪烁。' },
    { comment: '[DLC][天气][旅者的金风]', enabled: true, content: '神恩天象-旅者的金风:\n  显现地带: 全大陆\n  时令倾向: 春夏晴日微风\n  景象: 暖金微风抚平旅途疲惫。' },
    { comment: '[DLC][天气][火风暴]', enabled: true, content: '灾厄天象-火风暴:\n  常见地带: 兽族联盟\n  景象: 烈焰风暴。' },
    { comment: '[DLC][天气][魔力涨潮]', enabled: true, content: '魔力天象-魔力涨潮:\n  常见地带: 全大陆\n  景象: 满月魔力澎湃。' }
  ]);

  // Extract chased phenomena & verify negation / disaster / mana guards
  assert.deepStrictEqual(
    extractChasedPhenomena(['我们连夜去雾晶港想看极光！顺便也想碰碰运气等旅者的金风'], chaseCatalog),
    ['旅者的金风', '极光爆发']
  );
  assert.deepStrictEqual(
    extractChasedPhenomena(['千万别遇到火风暴，也不想看到极光爆发和魔力涨潮'], chaseCatalog),
    []
  );

  // Strict precondition guard: chasing 极光爆发 in Bernes Fog during June MUST NOT fire
  for (let i = 0; i < 20; i++) {
    const juneSnap = computeWorldWeather({
      seed: `june-${i}`,
      worldTime: '复兴纪元488年-6月-10日-星期三-21:00',
      worldLocation: '伯伦斯-雾晶港-照雾台地',
      statData: { 事件: { 信号: [] } },
      loreCatalog: chaseCatalog,
      chasedNames: ['极光爆发']
    });
    assert.notStrictEqual(juneSnap.currentRegion.special && juneSnap.currentRegion.special.name, '极光爆发');
  }

  // In valid December night clear skies, chasing 极光爆发 increases hit rate but never makes it 100%
  let clearCount = 0;
  let baseAuroraHits = 0;
  let chasedAuroraHits = 0;
  for (let i = 0; i < 80; i++) {
    const s = `dec-chase-${i}`;
    const baseSnap = computeWorldWeather({
      seed: s,
      worldTime: '复兴纪元488年-12月-10日-星期三-21:00',
      worldLocation: '伯伦斯-雾晶港-照雾台地',
      statData: { 事件: { 信号: [] } },
      loreCatalog: chaseCatalog,
      chasedNames: []
    });
    if (baseSnap.currentRegion.base.kind === 'clear') {
      clearCount++;
      if (baseSnap.currentRegion.special && baseSnap.currentRegion.special.name === '极光爆发') baseAuroraHits++;
      const chasedSnap = computeWorldWeather({
        seed: s,
        worldTime: '复兴纪元488年-12月-10日-星期三-21:00',
        worldLocation: '伯伦斯-雾晶港-照雾台地',
        statData: { 事件: { 信号: [] } },
        loreCatalog: chaseCatalog,
        chasedNames: ['极光爆发']
      });
      if (chasedSnap.currentRegion.special && chasedSnap.currentRegion.special.name === '极光爆发') chasedAuroraHits++;
    }
  }
  assert.ok(clearCount >= 10, `Expected clear December nights, got ${clearCount}`);
  assert.ok(chasedAuroraHits > baseAuroraHits, `Chased aurora hits (${chasedAuroraHits}) should exceed baseline (${baseAuroraHits})`);
  assert.ok(chasedAuroraHits < clearCount, `Chased aurora should still keep chaos (<100%): ${chasedAuroraHits}/${clearCount}`);

  // Rare grace chasing: increases odds across outdoor seeds without gifting 100%
  let baseRare = 0;
  let chasedRare = 0;
  for (let i = 0; i < 100; i++) {
    const s = `grace-chase-${i}`;
    const bSnap = computeWorldWeather({
      seed: s,
      worldTime: '复兴纪元488年-4月-8日-星期三-14:00',
      worldLocation: '奥古斯提姆帝国-驰原省-官道',
      statData: { 事件: { 信号: [] } },
      loreCatalog: chaseCatalog,
      chasedNames: []
    });
    const cSnap = computeWorldWeather({
      seed: s,
      worldTime: '复兴纪元488年-4月-8日-星期三-14:00',
      worldLocation: '奥古斯提姆帝国-驰原省-官道',
      statData: { 事件: { 信号: [] } },
      loreCatalog: chaseCatalog,
      chasedNames: ['旅者的金风']
    });
    if (bSnap.localSurprise && bSnap.localSurprise.name === '旅者的金风') baseRare++;
    if (cSnap.localSurprise && cSnap.localSurprise.name === '旅者的金风') chasedRare++;
  }
  assert.ok(chasedRare > baseRare, `Chased grace hits (${chasedRare}) should exceed baseline (${baseRare})`);
  assert.ok(chasedRare < 60, `Rare grace must remain genuinely rare (<60%): ${chasedRare}/100`);
  assert.ok(chaseCatalog && true);
  // Weather Mage detection, engine authority and strict celestial/snow candidate gates
  assert.strictEqual(detectWeatherMageAffinity({ 主角: { 职业: ['天象术师'] } }), true);
  assert.strictEqual(detectWeatherMageAffinity({ 主角: { 职业: ['观星占星师'] } }), true);
  assert.strictEqual(detectWeatherMageAffinity({ 主角: { 技能: { 风雪魔导: {} } } }), true);
  assert.strictEqual(detectWeatherMageAffinity({ 主角: { 职业: ['见习剑士'] } }), false);

  const tpCat = parseLoreEntries([
    { comment: '[DLC][天气][星钟归中]', enabled: true, content: '星穹天象-星钟归中:\n  出现条件: 全大陆晴朗天空下，多现于午夜零点或正午十二点前后半小时之内\n  景象: 一对蓝白色双星在正午或午夜精准靠拢重合。' },
    { comment: '[DLC][天气][干热风]', enabled: true, content: '自然天象-干热风:\n  常见地带: 神迹群山、帝国驰原省\n  时令倾向: 春末夏初或秋初偶发\n  景象: 干燥暖风吹遍原野。' },
    { comment: '[DLC][天气][沙尘暴]', enabled: true, content: '自然天象-沙尘暴:\n  常见地带: 暴风沙漠、帝国索莱尔省\n  景象: 厚重沙墙滚滚压境。' },
    { comment: '[DLC][天气][天帷大彗]', enabled: true, content: '星穹天象-天帷大彗:\n  出现条件: 全大陆晴朗天幕皆可见\n  景象: 三层色泽分明的巨型彗尾。' }
  ]);
  const devEntry = buildTavernWorldbookEntry({
    name: '月砂微风',
    tier: 'micro',
    allRegions: false,
    regionIds: ['sahra'],
    monthsText: '4至8月',
    periodId: 'night',
    weatherPremise: '晴朗',
    quote: '夜沙泛着淡银微光。',
    scene: '温凉微风掠过沙脊。',
    hook: '适合占星观礼。'
  }, 12);
  assert.strictEqual(devEntry.name, '[DLC][天气][月砂微风]');
  assert.ok(devEntry.strategy.keys.includes('蛋黄鸟派脚本托管中'));
  assert.ok(devEntry.content.includes('沙海') && devEntry.content.includes('旅途钩子'));

  const weatherInput = {
    seed: 'sync-1',
    worldTime: '复兴纪元488年-12月-10日-星期三-12:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    statData: { 主角: { 职业: ['天象术师'] }, 事件: { 信号: [] } },
    loreCatalog: tpCat,
    mageBias: { temp: -10, moist: -15, magic: 15 }
  };
  const engineSnap = computeWorldWeather(weatherInput);
  assert.strictEqual(engineSnap.isWeatherMage, true);
  assert.strictEqual(engineSnap.hasMageBias, true);
  assert.ok(buildPromptText(engineSnap).includes('术法三维扰动'));
  for (const text of [
    '正文……\n<tp>\n地点: 奥古斯提姆帝国-艾瑟嘉德\n天气: 倾盆暴雨\n</tp>',
    '<tp>\n复兴纪元488年-3月-12日-星期三-12:00 @ 东大陆-奥古斯提姆帝国-索莱尔省 | 绯红星辉\n</tp>',
    '【天象变化：精灵王庭 星钟归中】'
  ]) assert.deepStrictEqual(computeWorldWeather({...weatherInput, aiTexts:[text]}), engineSnap);

  // A model status tag cannot force a codex unlock; player chase pins still wait until the next floor.
  const tpSpecCat = parseLoreEntries([
    { comment: '[DLC][天气][夜之眼]', enabled: true, content: '星穹天象-夜之眼:\n  出现条件: 全大陆晴朗寒夜\n  景象: 苍白眼眸悬于夜穹。' },
    { comment: '[DLC][天气][流星雨]', enabled: true, content: '自然天象-流星雨:\n  常见地带: 全大陆晴朗夜空\n  景象: 流光划破长夜。' }
  ]);
  const mockHostVars = {};
  const mockH = {
    getVariables: () => mockHostVars,
    insertOrAssignVariables: (p) => Object.assign(mockHostVars, p)
  };
  const eyeInput = {seed:'eye-1',worldTime:'复兴纪元488年-12月-10日-星期三-22:00',
    worldLocation:'奥古斯提姆帝国-艾瑟嘉德',statData:{事件:{信号:[]}},loreCatalog:tpSpecCat};
  const tpEyeSnap=computeWorldWeather({...eyeInput,aiTexts:['<tp>\n488年-12月-10日 @ 奥古斯提姆帝国-艾瑟嘉德 | 夜之眼\n</tp>']});
  assert.deepStrictEqual(tpEyeSnap,computeWorldWeather(eyeInput));
  assert.notStrictEqual(tpEyeSnap.currentRegion.special?.name,'夜之眼');
  const codexAfter=recordCodexFromSnapshot(mockH,tpEyeSnap);
  assert.ok(!codexAfter?.unlocked?.['夜之眼'],'<tp> does not plant a catalog hit');

  const pinRes = toggleChasePin(mockH, '流星雨', 'augustium', 5);
  assert.strictEqual(pinRes.pinned, true);
  assert.strictEqual(pinRes.items[0].activeFromMsgId, 6);
  const floor5Snap = computeWorldWeather({
    seed: 'pin-test',
    worldTime: '复兴纪元488年-4月-8日-星期三-22:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    statData: { 事件: { 信号: [] } },
    loreCatalog: tpSpecCat,
    chasePins: pinRes.items,
    msgId: 5
  });
  assert.strictEqual(floor5Snap.chasedNames.includes('流星雨'), false, 'Pin added on msg 5 is NOT active on msg 5 yet (prevents instant wish-fulfillment)');
  const floor6Snap = computeWorldWeather({
    seed: 'pin-test',
    worldTime: '复兴纪元488年-4月-8日-星期三-22:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    statData: { 事件: { 信号: [] } },
    loreCatalog: tpSpecCat,
    chasePins: pinRes.items,
    msgId: 6
  });
  assert.strictEqual(floor6Snap.chasedNames.includes('流星雨'), true, 'Pin activates cleanly on next turn (msg 6+)');
  assert.ok(buildPromptText(floor6Snap).includes('寻象追寻中'), 'Prompt mentions active chase quest naturally');

  const etSnap = computeWorldWeather({
    seed: 'et-day2',
    worldTime: '复兴纪元488年-3月-12日-星期三-10:15',
    worldLocation: '梵尼亚-神迹群山',
    statData: { 事件: { 信号: ['阿斯塔利亚的永夜_active'] } },
    loreCatalog: chaseCatalog
  });
  assert.strictEqual(etSnap.currentRegion.forecast[2].dayLabel, '永夜笼罩·暗空未知');
});
test('Bundle compiles cleanly and mounts onto mock data-page="map" without floating balls', async () => {
  const buildDir = makeScratchDir('test-build-');
  let raw;
  try {
    build({ outputDir: buildDir });
    const bundlePath = path.join(buildDir, '阿斯塔利亚 · 世界.json');
    raw = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
  assert.strictEqual(raw.type, 'script');
  assert.ok(raw.content.length > 10000);

  // Minimal DOM mock for OpenSeadragon data-page="map"
  function makeEl(tag, doc) {
    const el = {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      style: {
        setProperty(k, v) { this[k] = String(v); }
      },
      dataset: {},
      attributes: {},
      children: [],
      parentElement: null,
      ownerDocument: doc,
      isConnected: true,
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); el.className = Array.from(this._set).join(' '); },
        remove(c) { this._set.delete(c); el.className = Array.from(this._set).join(' '); },
        contains(c) { return this._set.has(c); }
      },
      className: '',
      id: '',
      _html: '',
      _text: '',
      _listeners: {},
      setAttribute(k, v) {
        this.attributes[k] = String(v);
        if (k === 'id') this.id = String(v);
        if (k === 'class') { this.className = String(v); this.classList._set = new Set(String(v).split(/\s+/).filter(Boolean)); }
      },
      getAttribute(k) { return this.attributes[k] !== undefined ? this.attributes[k] : null; },
      appendChild(child) { child.parentElement = this; this.children.push(child); return child; },
      insertBefore(child, ref) {
        child.parentElement = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, child);
        else this.children.push(child);
        return child;
      },
      remove() {
        if (this.parentElement) {
          this.parentElement.children = this.parentElement.children.filter(c => c !== this);
        }
        this.isConnected = false;
      },
      addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 900, height: 600 }; },
      clientWidth: 900,
      clientHeight: 600,
      offsetWidth: 900,
      offsetHeight: 600,
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const res = [];
        const parts = sel.split(',').map(s => s.trim());
        const walk = (n) => {
          for (const ch of n.children || []) {
            for (const p of parts) {
              if (p.startsWith('#') && ch.id === p.slice(1)) res.push(ch);
              else if (p.startsWith('.') && ch.classList.contains(p.slice(1))) res.push(ch);
              else if (p.startsWith('[') && p.endsWith(']')) {
                const inner = p.slice(1, -1);
                const pIdx = inner.indexOf('^=');
                const eqIdx = inner.indexOf('=');
                if (pIdx > 0) {
                  const attr = inner.slice(0, pIdx).trim();
                  const val = inner.slice(pIdx + 2).trim().replace(/^["']|["']$/g, '');
                  if (String(ch.attributes[attr] || '').startsWith(val)) res.push(ch);
                } else if (eqIdx > 0) {
                  const attr = inner.slice(0, eqIdx).trim();
                  const val = inner.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
                  if (ch.attributes[attr] === val) res.push(ch);
                } else if (ch.attributes[inner] !== undefined) {
                  res.push(ch);
                }
              }
            }
            walk(ch);
          }
        };
        walk(this);
        return res;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return this._html; },
      set(v) {
        this._html = String(v);
        // Parse data-aw-act / data-aw-close / data-aw-astro-toggle attributes simply for click testing
        this.children = [];
        const actRe = /<(button|div|input)[^>]*data-aw-(act|close|astro-toggle|resize|range|cx|cx-st|cx-tr|cx-pick|cx-search|mage|codex-jump|card-act|unpin)="([^"]+)"/g;
        let m;
        while ((m = actRe.exec(this._html)) !== null) {
          const b = makeEl(m[1], doc);
          b.setAttribute(`data-aw-${m[2]}`, m[3]);
          this.appendChild(b);
        }
      }
    });
    Object.defineProperty(el, 'textContent', {
      get() { return this._text; },
      set(v) { this._text = String(v); }
    });
    return el;
  }

  const mockDoc = {
    _docListeners: {},
    createElement(tag) { return makeEl(tag, mockDoc); },
    createElementNS(ns, tag) { return makeEl(tag, mockDoc); },
    getElementById(id) { return this.documentElement.querySelector('#' + id); },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); },
    addEventListener(type, fn) { (this._docListeners[type] = this._docListeners[type] || []).push(fn); },
    removeEventListener(type, fn) { this._docListeners[type] = (this._docListeners[type] || []).filter(f => f !== fn); },
    dispatchDoc(type, ev) { (this._docListeners[type] || []).slice().forEach(fn => fn(ev)); }
  };
  mockDoc.documentElement = makeEl('html', mockDoc);
  mockDoc.head = makeEl('head', mockDoc);
  mockDoc.body = makeEl('body', mockDoc);
  mockDoc.documentElement.appendChild(mockDoc.head);
  mockDoc.documentElement.appendChild(mockDoc.body);

  const mapPage = makeEl('div', mockDoc);
  mapPage.setAttribute('data-page', 'map');
  const osdContainer = makeEl('div', mockDoc);
  osdContainer.setAttribute('class', 'openseadragon-container');
  const osdCanvas = makeEl('div', mockDoc);
  osdCanvas.setAttribute('class', 'openseadragon-canvas');
  const overlayWrap = makeEl('div', mockDoc);
  overlayWrap.setAttribute('class', 'openseadragon-overlay-wrapper');
  overlayWrap.textContent = '艾瑟嘉德';
  overlayWrap.style.left = '450px';
  overlayWrap.style.top = '300px';
  const overlayHost = makeEl('div', mockDoc);
  overlayHost.appendChild(overlayWrap);
  osdCanvas.appendChild(overlayHost);
  osdContainer.appendChild(osdCanvas);
  mapPage.appendChild(osdContainer);
  mockDoc.body.appendChild(mapPage);

  const chatVars = {};
  const worldbooks = {
    '《世界天象拓展》': [
      { uid: 0, name: '[DLC][天气][生之雨]', enabled: true, content: '元素天象-生之雨:\n  旅人手记: "林间叶尖都在滴落温润翡翠微光。"\n  显现地带: 精灵王庭、奥古斯提姆帝国\n  景象: 细雨带嫩绿微光。\n  旅途钩子: 受伤旅人可借助雨势迅速恢复。' }
    ]
  };
  let globalBooks = [];
  const charVars = {
    map_markers: [
      { id: 'm1', name: '艾瑟嘉德', position: { nx: 0.526, ny: 0.534 } },
      { id: 'm2', name: '银帆城', position: { nx: 0.628, ny: 0.766 } }
    ]
  };
  const msgVars = {
    stat_data: {
      世界: { 时间: '复兴纪元488年-4月-15日-星期日-14:00', 地点: '奥古斯提姆帝国-艾瑟嘉德' },
      事件: { 信号: [] }
    }
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Set,
    Map,
    RegExp,
    String,
    Number,
    Boolean,
    Promise,
    isFinite,
    parseFloat,
    localStorage: { _m: { aw_codex_hero_seen_v2_0_0: '1' }, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } },
    document: mockDoc,
    innerWidth: 1200,
    innerHeight: 800,
    frames: [],
    tavern_events: { MESSAGE_RECEIVED: 'mr', CHAT_CHANGED: 'cc', MESSAGE_SENT: 'ms' },
    _evHandlers: {},
    eventOn(ev, fn) { (this._evHandlers[ev] = this._evHandlers[ev] || []).push(fn); },
    getLastMessageId() { return 5; },
    getCharWorldbookNames() { return { primary: '《世界天象拓展》', additional: [] }; },
    getChatWorldbookName() { return null; },
    getGlobalWorldbookNames() { return globalBooks; },
    async rebindGlobalWorldbooks(list) { globalBooks = list; },
    async getWorldbook(name) { return worldbooks[name] || []; },
    async createOrReplaceWorldbook(name, entries) { worldbooks[name] = entries; },
    getVariables(opt) {
      if (opt && opt.type === 'chat') return chatVars;
      if (opt && opt.type === 'character') return charVars;
      if (opt && opt.type === 'message') return msgVars;
      return {};
    },
    insertOrAssignVariables(patch, opt) {
      if (opt && opt.type === 'chat') Object.assign(chatVars, patch);
    }
  };
  sandbox.window = sandbox;
  sandbox.top = sandbox;
  sandbox.globalThis = sandbox;
  mockDoc.defaultView = sandbox;

  vm.runInNewContext(raw.content, sandbox);

  // Wait briefly for async init + first UI tick
  return new Promise((resolve, reject) => {
    setTimeout(async () => {
      try {
        assert.ok(!globalBooks.includes('阿斯塔利亚同步') && !worldbooks['阿斯塔利亚同步'], 'Cold start never auto-creates or auto-binds standalone bridge worldbook');
        assert.ok(chatVars.astaria_weather_state, 'Weather state saved to chat vars');
        assert.ok(chatVars.astaria_weather_inject && chatVars.astaria_weather_inject.text.includes('<weather_current>'), 'Prompt injection ready');
        assert.strictEqual(msgVars.stat_data.世界.天气, undefined, 'Never pollutes stat_data.世界');

        // Verify zero floating balls on document.body directly
        assert.strictEqual(mockDoc.body.children.filter(c => c.id && c.id.includes('aw')).length, 0, 'No floating ball on body');

        // Verify toolbar mounted inside osdContainer
        const tb = osdContainer.querySelector('#__aw_toolbar__');
        assert.ok(tb, 'Toolbar mounted inside OpenSeadragon container');
        const toggleBtn = tb.querySelector('[data-aw-act="toggle-mode"]');
        assert.ok(toggleBtn, 'Toggle button present');

        // Simulate clicking toggle -> Forecast Mode ON
        toggleBtn.onclick({ stopPropagation() {} });
        const badgesHost = osdContainer.querySelector('#__aw_badges__');
        assert.strictEqual(badgesHost.style.display, 'block');
        assert.strictEqual(badgesHost.children.length, 13, 'All 13 region badges rendered');

        // Normal daylight: toolbar defaults collapsed; clicking master fold reveals [图鉴] [子区] [调节] [总控]
        assert.strictEqual(tb.querySelector('[data-aw-act="cycle-eternal"]'), null, 'No Eternal Night button when not active');
        assert.strictEqual(tb.querySelector('[data-aw-act="toggle-settings"]'), null, 'Toolbar defaults collapsed on initial mount');
        const foldBtn = tb.querySelector('[data-aw-act="toggle-tb-fold"]');
        assert.ok(foldBtn, 'Master toolbar fold button present');
        foldBtn.onclick({ stopPropagation() {} });
        assert.ok(tb.querySelector('[data-aw-act="toggle-settings"]'), 'Settings toggle present after expanding toolbar');
        assert.ok(osdContainer.querySelector('#__aw_fx_canvas__'), 'Dynamic FX canvas mounted');
        for (const id of ['__aw_subreg_pop__', '__aw_settings_pop__']) {
          const pop = osdContainer.querySelector(`#${id}`);
          assert.ok(pop && pop.className.split(/\s+/).includes('aw-corner-pop'), `${id} mounts in the map with the shared corner anchor`);
          assert.strictEqual(pop.parentElement, tb.parentElement, `${id} shares the toolbar positioning container`);
        }
        assert.strictEqual(mockDoc.getElementById('__aw_hud_edit_bar__'), null, 'Normal map mount does not show the layout editor');

        // Original city pins default hidden (opacity 0 + visibility hidden + pointer-events none + CSS lock classes)
        const firstMarker = osdContainer.querySelector('.openseadragon-overlay-wrapper');
        assert.strictEqual(firstMarker.style.opacity, '0', 'Native city markers hidden by default');
        assert.strictEqual(firstMarker.style.visibility, 'hidden', 'Native city markers set visibility:hidden');
        assert.strictEqual(firstMarker.style.pointerEvents, 'none', 'Native city markers non-clickable when hidden');
        assert.ok(osdCanvas.classList.contains('aw-markers-locked'), 'Canvas applies CSS pointer-event lock class');
        assert.ok(osdCanvas.classList.contains('aw-markers-hidden'), 'Canvas applies CSS hard-hide class');

        const eternalVeil = osdContainer.querySelector('#__aw_eternal_veil__');
        const astroBar = osdContainer.querySelector('#__aw_astro_bar__');
        assert.ok(eternalVeil, 'Eternal veil SVG rect exists');
        assert.strictEqual(eternalVeil.style.display, 'none', 'Eternal veil hidden during normal daylight');
        assert.ok(astroBar && !astroBar.innerHTML.includes('阿斯塔利亚的永夜笼罩中'));

        // Click first region badge -> Detail Card opens with draggable bottom-left resize grip & 3-axis bars
        badgesHost.children[0].onclick({ stopPropagation() {} });
        const detail = osdContainer.querySelector('#__aw_detail_card__');
        assert.strictEqual(detail.style.display, 'flex');
        assert.ok(detail.innerHTML.includes('天地三维实况'), 'Detail card renders 3-axis bars');
        const candsTog = detail.querySelector('[data-aw-card-act="toggle-cands"]');
        if (candsTog) {
          assert.ok(detail.innerHTML.includes('展开 ▸'), 'Candidate list defaults collapsed cleanly');
          candsTog.onclick({ stopPropagation() {} });
          assert.ok(detail.innerHTML.includes('收起 ▾') && detail.innerHTML.includes('aw-cand-wrap'), 'Expanding candidates shows scrollable wrap');
          const firstCand = detail.querySelector('[data-aw-codex-jump]');
          if (firstCand && typeof firstCand.oncontextmenu === 'function') {
            firstCand.oncontextmenu({ preventDefault() {}, stopPropagation() {} });
            await new Promise(r => setTimeout(r, 20));
            assert.ok(detail.innerHTML.includes('aw-chase-bar') && detail.innerHTML.includes('下轮生效'), 'Right-click marks chase pin for next turn without altering current floor');
            const unpinBtn = detail.querySelector('[data-aw-unpin]');
            assert.ok(unpinBtn, 'Unpin button renders inside chase bar');
            unpinBtn.onclick({ stopPropagation() {} });
            await new Promise(r => setTimeout(r, 20));
            assert.ok(!detail.innerHTML.includes('aw-chase-bar'), 'Clicking unpin removes chase pin cleanly');
          }
        }
        const resizeGrip = detail.querySelector('[data-aw-resize="1"]');
        assert.ok(resizeGrip && typeof resizeGrip.onmousedown === 'function', 'Resizable corner grip wired cleanly');

        // Verify no embarrassing internal ref text & pulsing here beacon replaces pushpin emoji
        assert.ok(!raw.content.includes('宝可梦') && !raw.content.includes('道渊') && !String(raw.info || '').includes('道渊') && !String(raw.info || '').includes('宝可梦'), 'Bundle contains zero internal reference phrasing');
        assert.ok(badgesHost.children.some(b => b.innerHTML.includes('aw-here-beacon')) && !badgesHost.children.some(b => b.innerHTML.includes('📍')), 'Active region uses pulsing diamond beacon instead of pin emoji');
        assert.strictEqual(badgesHost.className, 'aw-badges--serif', 'Badges default to refined serif theme');

        // Open Codex Wiki Modal -> defaults to exploration mode + journal beauty, preserves search <input> DOM node across CJK IME & toggles
        const codexBtn = tb.querySelector('[data-aw-act="toggle-codex"]');
        assert.ok(codexBtn, 'Codex button present in Forecast toolbar');
        codexBtn.onclick({ stopPropagation() {} });
        const codexModal = osdContainer.querySelector('#__aw_codex_modal__');
        assert.ok(codexModal && codexModal.style.display === 'flex', 'Codex modal opens centered');
        const codexHead = codexModal.querySelector('.aw-codex-head');
        const codexBody = codexModal.querySelector('.aw-codex-body');
        const searchInpBefore = codexModal.querySelector('[data-aw-cx-search="1"]');
        assert.ok(codexHead.innerHTML.includes('data-aw-cx="toggle-browse-all"') && codexHead.innerHTML.includes('aria-pressed="false"') && codexHead.innerHTML.includes('>全览</button>'), 'Codex defaults to the shared 全览 toggle in exploration mode');
        assert.ok(codexBody.innerHTML.includes('aw-codex-reader--journal'), 'Codex opens with 手札 journal style by default');
        codexHead.querySelector('[data-aw-cx="toggle-browse-all"]').onclick({ stopPropagation() {} });
        assert.ok(codexHead.innerHTML.includes('aria-pressed="true"') && codexHead.innerHTML.includes('>全览</button>'), 'Codex keeps the fixed 全览 label and lights the shared toggle');
        // Verify clicking another entry in Map Codex preserves .aw-codex-list scrollTop without jumping back to top
        const cxListEl = codexBody.querySelector('.aw-codex-list');
        if (cxListEl) cxListEl.scrollTop = 180;
        const cxPickBtns = codexBody.querySelectorAll('[data-aw-cx-pick]');
        if (cxPickBtns.length) cxPickBtns[0].onclick({ stopPropagation() {} });
        const cxListAfter = codexBody.querySelector('.aw-codex-list');
        assert.strictEqual(cxListAfter ? cxListAfter.scrollTop : 180, 180, 'Clicking entry in Map Codex preserves scroll position without snapping to top');
        assert.ok(codexHead.querySelector('[data-aw-cx="toggle-dev"]'), 'Official edition includes emoji-free 天象创作台 button');
        assert.ok(codexBody.innerHTML.includes('aw-lore-quote') && codexBody.innerHTML.includes('aw-lore-meta') && codexBody.innerHTML.includes('aw-lore-hook'), 'Codex formats lore entries as Pokedex cards (journal)');
        assert.strictEqual(codexHead.querySelector('[data-aw-cx="theme-archive"]'), null, '4 style buttons default collapsed inside 样式 ▾');
        codexHead.querySelector('[data-aw-cx="toggle-style-menu"]').onclick({ stopPropagation() {} });
        codexHead.querySelector('[data-aw-cx="theme-archive"]').onclick({ stopPropagation() {} });
        assert.ok(codexBody.innerHTML.includes('aw-lore-table'), 'Codex switches to archive table layout');
        codexHead.querySelector('[data-aw-cx="toggle-style-menu"]').onclick({ stopPropagation() {} });
        codexHead.querySelector('[data-aw-cx="theme-minimal"]').onclick({ stopPropagation() {} });
        assert.ok(codexBody.innerHTML.includes('aw-lore-para'), 'Codex switches to minimal raw layout');
        codexHead.querySelector('[data-aw-cx="toggle-style-menu"]').onclick({ stopPropagation() {} });
        codexHead.querySelector('[data-aw-cx="theme-journal"]').onclick({ stopPropagation() {} });
        // Verify IME composition guard + input element stability across live filtering
        searchInpBefore.value = 's';
        (searchInpBefore._listeners.compositionstart || []).forEach(fn => fn());
        searchInpBefore.oninput({ isComposing: true, stopPropagation() {} });
        assert.strictEqual(codexModal.querySelector('[data-aw-cx-search="1"]'), searchInpBefore, 'Input DOM node preserved during IME composition');
        searchInpBefore.value = '生之雨';
        (searchInpBefore._listeners.compositionend || []).forEach(fn => fn());
        assert.strictEqual(codexModal.querySelector('[data-aw-cx-search="1"]'), searchInpBefore, 'Input DOM node still identical after IME compositionend');
        assert.ok(codexBody.innerHTML.includes('生之雨'), 'Search filters to matching entry after IME commit');
        searchInpBefore.value = '';
        (searchInpBefore._listeners.compositionend || []).forEach(fn => fn());
        codexHead.querySelector('[data-aw-cx="close"]').onclick({ stopPropagation() {} });
        assert.strictEqual(codexModal.style.display, 'none', 'Codex closes cleanly');

        // Drag bottom-left grip leftward & downward -> cardWidth grows from 350 -> 420
        resizeGrip.onmousedown({ clientX: 500, clientY: 300, stopPropagation() {}, preventDefault() {} });
        mockDoc.dispatchDoc('mousemove', { clientX: 430, clientY: 360, stopPropagation() {}, preventDefault() {} });
        mockDoc.dispatchDoc('mouseup', { stopPropagation() {}, preventDefault() {} });
        assert.strictEqual(detail.style['--aw-card-w'], '420px', 'Dragging corner grip updates card width live');
        assert.strictEqual(JSON.parse(sandbox.localStorage.getItem('__astaria_weather_prefs__')).cardWidth, 420, 'Resized width persisted');

        // Open Settings Popover -> verify redundant width/height sliders removed, adjust badgeScale & marker opacity
        tb.querySelector('[data-aw-act="toggle-settings"]').onclick({ stopPropagation() {} });
        const settingsPop = osdContainer.querySelector('#__aw_settings_pop__');
        assert.strictEqual(settingsPop.style.display, 'flex');
        assert.ok(!settingsPop.innerHTML.includes('详情窗口宽幅') && !settingsPop.innerHTML.includes('详情窗口高度上限'), 'Redundant detail-card sliders removed from settings');
        settingsPop.querySelector('[data-aw-act="badge-0.75"]').onclick({ stopPropagation() {} });
        assert.strictEqual(badgesHost.style['--aw-badge-scale'], '0.75', 'Unified badge scale CSS variable updated');
        assert.strictEqual(JSON.parse(sandbox.localStorage.getItem('__astaria_weather_prefs__')).badgeScale, 0.75, 'Badge scale persisted');
        settingsPop.querySelector('[data-aw-act="btheme-scroll"]').onclick({ stopPropagation() {} });
        assert.strictEqual(badgesHost.className, 'aw-badges--scroll', 'Badge typography/theme switches cleanly to scroll style');
        assert.strictEqual(JSON.parse(sandbox.localStorage.getItem('__astaria_weather_prefs__')).badgeTheme, 'scroll', 'Badge theme persisted');
        settingsPop.querySelector('[data-aw-act="marker-20"]').onclick({ stopPropagation() {} });
        assert.strictEqual(firstMarker.style.opacity, '0.2', 'Marker opacity updated to 20%');
        assert.strictEqual(firstMarker.style.visibility, '', '20% dimmed markers visible again');
        assert.strictEqual(firstMarker.style.pointerEvents, 'none', '20% dimmed markers still disable misclicks');
        assert.ok(!osdCanvas.classList.contains('aw-markers-hidden'), 'Hard-hide class removed at 20%');
        assert.ok(osdCanvas.classList.contains('aw-markers-locked'), 'Click-lock class retained at 20%');

        // Verify 3-tier weather FX level switching (off / veil / dynamic)
        const veilSvg = osdContainer.querySelector('#__aw_veil_svg__');
        const fxCvs = osdContainer.querySelector('#__aw_fx_canvas__');
        settingsPop.querySelector('[data-aw-act="fx-veil"]').onclick({ stopPropagation() {} });
        assert.strictEqual(veilSvg.style.display, 'block', 'Static veil keeps SVG climate tint');
        assert.strictEqual(fxCvs.style.display, 'none', 'Static veil stops/hides dynamic FX canvas');
        settingsPop.querySelector('[data-aw-act="fx-off"]').onclick({ stopPropagation() {} });
        assert.strictEqual(veilSvg.style.display, 'none', 'Off mode hides SVG veil too');
        assert.strictEqual(fxCvs.style.display, 'none', 'Off mode hides FX canvas');
        settingsPop.querySelector('[data-aw-act="fx-dynamic"]').onclick({ stopPropagation() {} });
        assert.strictEqual(veilSvg.style.display, 'block');
        assert.strictEqual(fxCvs.style.display, 'block');

        settingsPop.querySelector('[data-aw-act="eternal-on"]').onclick({ stopPropagation() {} });

        setTimeout(() => {
          try {
            assert.strictEqual(chatVars.astaria_weather_eternal_mode, 'on');
            assert.strictEqual(eternalVeil.style.display, 'block', 'Manual override shows Eternal veil');
            assert.ok(tb.querySelector('[data-aw-act="cycle-eternal"]'), 'Toolbar reveals Eternal Night pill when active');
            assert.ok(chatVars.astaria_weather_inject.text.includes('全域天象覆写'), 'Prompt injection reflects manual Eternal Night');

            // Reset override back to 'auto' and verify Express news fallback via MESSAGE_SENT
            settingsPop.querySelector('[data-aw-act="eternal-auto"]').onclick({ stopPropagation() {} });
            setTimeout(() => {
              try {
                assert.strictEqual(chatVars.astaria_weather_eternal_mode, 'auto');
                msgVars.stat_data.事件.信号 = ['SEED_INIT'];
                msgVars.stat_data.新闻 = { 阿斯塔利亚快讯: { 尊位行迹: '阿斯塔利亚的永夜降临', 灾害预警: '全大陆入夜' } };
                (sandbox._evHandlers.ms || []).forEach(fn => fn());

                setTimeout(() => {
                  try {
                    assert.strictEqual(eternalVeil.style.display, 'block', 'News fallback triggers Eternal veil without 事件.信号');
                    assert.ok(astroBar.innerHTML.includes('阿斯塔利亚的永夜笼罩中'), 'Astro bar shows Eternal Night pill');
                    assert.ok(chatVars.astaria_weather_inject.text.includes('全域天象覆写'), 'Prompt injection updates from news fallback');

                    // Toggle back -> Explore Map Mode restores native city markers cleanly
                    tb.querySelector('[data-aw-act="toggle-mode"]').onclick({ stopPropagation() {} });
                    assert.strictEqual(badgesHost.style.display, 'none');
                    assert.strictEqual(detail.style.display, 'none');
                    assert.strictEqual(firstMarker.style.opacity, '', 'Native city markers restored on exit');
                    assert.strictEqual(firstMarker.style.visibility, '', 'Native city visibility restored on exit');
                    assert.strictEqual(firstMarker.style.pointerEvents, '', 'Native city markers clickable again on exit');
                    assert.ok(!osdCanvas.classList.contains('aw-markers-locked'), 'Click-lock class removed on exit');
                    resolve();
                  } catch (e3) {
                    reject(e3);
                  }
                }, 30);
              } catch (e1) {
                reject(e1);
              }
            }, 25);
          } catch (innerErr) {
            reject(innerErr);
          }
        }, 30);
      } catch (err) {
        reject(err);
      }
    }, 120);
  });
});

test('Dev Edition bundle mounts with Creator Studio & saves custom phenomenon to standalone worldbook', async () => {
  const playerPath = path.join(__dirname, '..', 'dist', '阿斯塔利亚 · 世界.json');
  const rawPlayer = JSON.parse(fs.readFileSync(playerPath, 'utf8'));
  const devDistPath = path.join(__dirname, '..', 'dist', '阿斯塔利亚 · 世界 [开发版].json');
  let rawDev;
  if (fs.existsSync(devDistPath)) {
    rawDev = JSON.parse(fs.readFileSync(devDistPath, 'utf8'));
  } else {
    const tmpDir = makeScratchDir('aw-dev-test-');
    try {
      build({ outputDir: tmpDir });
      rawDev = JSON.parse(fs.readFileSync(path.join(tmpDir, '阿斯塔利亚 · 世界 [开发版].json'), 'utf8'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
  assert.strictEqual(rawDev.type, 'script');
  assert.strictEqual(rawDev.name, '阿斯塔利亚 · 世界 [开发版]');
  assert.ok(rawDev.content.includes("ASTARIA_EDITION = 'dev'"), 'Dev edition flag compiled');

  assert.strictEqual(rawPlayer.name, '阿斯塔利亚 · 世界');
  assert.ok(rawPlayer.content.includes("ASTARIA_EDITION = 'player'"), 'Player edition flag compiled');
  assert.ok(rawPlayer.content.includes('// ---- devEditor.js ----'), 'Player edition includes Creator Workbench module');
  assert.ok(rawDev.content.includes('// ---- devEditor.js ----'), 'Dev edition includes devEditor.js module');

  const customBooks = { '《世界天象拓展》': [] };
  let globalBooks = [];
  const chatVars = {};
  const msgVars = { stat_data: { 世界: { 时间: '复兴纪元488年-4月-15日-星期日-14:00', 地点: '奥古斯提姆帝国-艾瑟嘉德' }, 事件: { 信号: [] } } };
  const docEl = { tagName: 'DIV', nodeType: 1, isConnected: true, style: { setProperty(k, v) { this[k] = v; } }, dataset: {}, attributes: {}, children: [], _listeners: {}, className: '', _html: '', classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } }, setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.classList._s = new Set(String(v).split(/\s+/)); }, getAttribute(k) { return this.attributes[k] ?? null; }, appendChild(c) { c.parentElement = this; this.children.push(c); return c; }, insertBefore(c) { c.parentElement = this; this.children.push(c); return c; }, addEventListener(t, f) { (this._listeners[t] = this._listeners[t] || []).push(f); }, getBoundingClientRect() { return { left: 0, top: 0, width: 900, height: 600 }; }, clientWidth: 900, clientHeight: 600, offsetWidth: 900, offsetHeight: 600 };
  function mk(tag, d) {
    const n = Object.create(docEl);
    n.tagName = tag.toUpperCase();
    n.style = { setProperty(k, v) { this[k] = v; } };
    n.dataset = {}; n.attributes = {}; n.children = []; n._listeners = {}; n.ownerDocument = d;
    n.classList = { _s: new Set(), add(c) { this._s.add(c); n.className = [...this._s].join(' '); }, remove(c) { this._s.delete(c); n.className = [...this._s].join(' '); }, contains(c) { return this._s.has(c); } };
    n.querySelectorAll = function (sel) {
      const res = [], parts = sel.split(',').map(s => s.trim());
      const walk = node => {
        for (const ch of node.children || []) {
          for (const p of parts) {
            if (p.startsWith('#') && ch.id === p.slice(1)) res.push(ch);
            else if (p.startsWith('.') && ch.classList.contains(p.slice(1))) res.push(ch);
            else if (p.startsWith('[') && p.endsWith(']')) {
              const inn = p.slice(1, -1), pIdx = inn.indexOf('^='), eIdx = inn.indexOf('=');
              if (pIdx > 0) { const a = inn.slice(0, pIdx).trim(), val = inn.slice(pIdx + 2).trim().replace(/^["']|["']$/g, ''); if (String(ch.attributes[a] || '').startsWith(val)) res.push(ch); }
              else if (eIdx > 0) { const a = inn.slice(0, eIdx).trim(), val = inn.slice(eIdx + 1).trim().replace(/^["']|["']$/g, ''); if (ch.attributes[a] === val) res.push(ch); }
              else if (ch.attributes[inn] !== undefined) res.push(ch);
            }
          }
          walk(ch);
        }
      };
      walk(this);
      return res;
    };
    n.querySelector = function (sel) { return this.querySelectorAll(sel)[0] || null; };
    Object.defineProperty(n, 'innerHTML', {
      get() { return this._html; },
      set(v) {
        this._html = String(v);
        this.children = [];
        const re = /<(button|div|input|select|textarea)[^>]*data-aw-(act|close|cx|cx-st|cx-tr|cx-pick|cx-search|dev|dev-inp|dev-sel|dev-ta|dev-reg|dev-status)="([^"]+)"/g;
        let m;
        while ((m = re.exec(this._html)) !== null) {
          const ch = mk(m[1], d);
          ch.setAttribute(`data-aw-${m[2]}`, m[3]);
          this.appendChild(ch);
        }
      }
    });
    return n;
  }
  const d = { createElement(t) { return mk(t, d); }, createElementNS(ns, t) { return mk(t, d); }, getElementById(id) { return d.documentElement.querySelector('#' + id); }, querySelectorAll(s) { return d.documentElement.querySelectorAll(s); }, querySelector(s) { return d.documentElement.querySelector(s); }, addEventListener() {}, removeEventListener() {} };
  d.documentElement = mk('html', d); d.head = mk('head', d); d.body = mk('body', d);
  d.documentElement.appendChild(d.head); d.documentElement.appendChild(d.body);
  const mp = mk('div', d); mp.setAttribute('data-page', 'map');
  const oc = mk('div', d); oc.setAttribute('class', 'openseadragon-container');
  const cv = mk('div', d); cv.setAttribute('class', 'openseadragon-canvas');
  oc.appendChild(cv); mp.appendChild(oc); d.body.appendChild(mp);

  const sbx = {
    console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array, Set, Map, RegExp, String, Number, Boolean, Promise, isFinite, parseFloat,
    localStorage: { _m: { aw_codex_hero_seen_v2_0_0: '1' }, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } },
    document: d, innerWidth: 1200, innerHeight: 800, frames: [],
    tavern_events: { MESSAGE_RECEIVED: 'mr', CHAT_CHANGED: 'cc' }, eventOn() {},
    getLastMessageId() { return 0; },
    getCharWorldbookNames() { return { primary: '《世界天象拓展》', additional: [] }; },
    getChatWorldbookName() { return null; },
    getWorldbookNames() { return Object.keys(customBooks); },
    getGlobalWorldbookNames() { return globalBooks; },
    async rebindGlobalWorldbooks(list) { globalBooks = list; },
    async getWorldbook(n) { return customBooks[n] || []; },
    async createOrReplaceWorldbook(n, arr) { customBooks[n] = arr; },
    getVariables(o) { return o && o.type === 'message' ? msgVars : chatVars; },
    insertOrAssignVariables(p, o) { if (o && o.type === 'chat') Object.assign(chatVars, p); }
  };
  sbx.window = sbx; sbx.top = sbx; sbx.globalThis = sbx; d.defaultView = sbx;
  vm.runInNewContext(rawDev.content, sbx);

  return new Promise((resolve, reject) => {
    setTimeout(async () => {
      try {
        const tb = oc.querySelector('#__aw_toolbar__');
        tb.querySelector('[data-aw-act="toggle-mode"]').onclick({ stopPropagation() {} });
        tb.querySelector('[data-aw-act="toggle-tb-fold"]').onclick({ stopPropagation() {} });
        let cm = oc.querySelector('#__aw_codex_modal__');
        if (cm.style.display === 'none') tb.querySelector('[data-aw-act="toggle-codex"]').onclick({ stopPropagation() {} });
        cm = oc.querySelector('#__aw_codex_modal__');
        const devBtn = cm.querySelector('[data-aw-cx="toggle-dev"]');
        assert.ok(devBtn, 'Dev Edition displays 新增天象 studio button in Codex');
        devBtn.onclick({ stopPropagation() {} });
        cm.querySelector('[data-aw-dev="mode-new"]').onclick({ stopPropagation() {} });
        const nameInp = cm.querySelector('[data-aw-dev-inp="name"]');
        const bookInp = cm.querySelector('[data-aw-dev-inp="newBookName"]');
        const sceneTa = cm.querySelector('[data-aw-dev-ta="scene"]');
        bookInp.value = '《玩家二创自然集》'; bookInp.oninput({ stopPropagation() {} });
        nameInp.value = '霜星坠野'; nameInp.oninput({ stopPropagation() {} });
        sceneTa.value = '群星垂霜降落荒野，银蓝冷焰随夜风漂浮。'; sceneTa.oninput({ stopPropagation() {} });
        cm.querySelector('[data-aw-dev="save"]').onclick({ stopPropagation() {} });
        setTimeout(() => {
          try {
            assert.ok(Array.isArray(customBooks['《玩家二创自然集》']) && customBooks['《玩家二创自然集》'].length === 1, 'Saved entry into brand-new worldbook');
            assert.strictEqual(customBooks['《玩家二创自然集》'][0].name, '[DLC][天气][霜星坠野]');
            assert.ok(!globalBooks.includes('《玩家二创自然集》'), 'Does NOT force-bind newly created worldbook without consent');
            resolve();
          } catch (e2) { reject(e2); }
        }, 35);
      } catch (e1) { reject(e1); }
    }, 100);
  });
});

test('v1.2.0: Master Module Toggles (no deadlock), TextFloat Popover & Lightbox, Official Covenant+Curtain, and 6th-Tier Ascension Banner', async () => {
  const playerPath = path.join(__dirname, '..', 'dist', '阿斯塔利亚 · 世界.json');
  const rawPlayer = JSON.parse(fs.readFileSync(playerPath, 'utf8'));

  // 1. Unit check: extractAscensionState & devEditor imageUrl
  const ascDefault = extractAscensionState({ 主角: { 生命层级: '第一层级/普通', 登神长阶: { 是否开启: false } } });
  assert.strictEqual(ascDefault.active, false);

  const asc6 = extractAscensionState({
    主角: {
      生命层级: '第六层级/半神',
      登神长阶: { 是否开启: true, 神位: '司晨星旅', 法则: { 晨曦织律: {}, 星轨溯影: {} }, 神国: { 名称: '银穹庭院' } }
    }
  });
  assert.strictEqual(asc6.active, true);
  assert.strictEqual(asc6.tierNum, 6);
  assert.strictEqual(asc6.tierLabel, '第六层级');
  assert.strictEqual(asc6.divineTitle, '司晨星旅');
  assert.deepStrictEqual(asc6.laws, ['晨曦织律', '星轨溯影']);
  assert.strictEqual(asc6.kingdomName, '银穹庭院');

  const imgEntry = buildTavernWorldbookEntry({
    name: '银辉雨幕',
    tier: 'region',
    imageUrl: 'https://i.ibb.co/example/silver-rain.png',
    scene: '银色雨丝倾落。'
  }, 1);
  assert.ok(imgEntry.content.includes('图鉴配图: https://i.ibb.co/example/silver-rain.png'));

  await checkTextFloatAndMap(rawPlayer);
});

function makeTextFloatDocument() {
  function mkTfNode(type, val, doc) {
    const node = {
      nodeType: type,
      nodeValue: type === 3 ? String(val || '') : null,
      tagName: type === 1 ? String(val || 'DIV').toUpperCase() : undefined,
      parentNode: null,
      parentElement: null,
      ownerDocument: doc,
      isConnected: true,
      childNodes: [],
      children: [],
      attributes: {},
      style: { setProperty(k, v) { this[k] = String(v); } },
      classList: {
        _s: new Set(),
        add(c) { this._s.add(c); node.className = [...this._s].join(' '); },
        remove(c) { this._s.delete(c); node.className = [...this._s].join(' '); },
        contains(c) { return this._s.has(c); }
      },
      className: '',
      id: '',
      _listeners: {},
      setAttribute(k, v) {
        this.attributes[k] = String(v);
        if (k === 'id') this.id = String(v);
        if (k === 'class') { this.className = String(v); this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); }
      },
      getAttribute(k) { return this.attributes[k] !== undefined ? this.attributes[k] : null; },
      appendChild(ch) {
        if (ch.nodeType === 11) {
          const items = ch.childNodes.slice();
          items.forEach(it => this.appendChild(it));
          return ch;
        }
        ch.parentNode = this;
        ch.parentElement = this.nodeType === 1 ? this : null;
        this.childNodes.push(ch);
        if (ch.nodeType === 1) this.children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (ch.nodeType === 11) {
          ch.childNodes.slice().forEach(it => this.insertBefore(it, ref));
          return ch;
        }
        ch.parentNode = this;
        ch.parentElement = this.nodeType === 1 ? this : null;
        const idx = this.childNodes.indexOf(ref);
        if (idx >= 0) this.childNodes.splice(idx, 0, ch);
        else this.childNodes.push(ch);
        if (ch.nodeType === 1) this.children = this.childNodes.filter(x => x.nodeType === 1);
        return ch;
      },
      replaceChild(newCh, oldCh) {
        const idx = this.childNodes.indexOf(oldCh);
        if (idx < 0) return oldCh;
        if (newCh.nodeType === 11) {
          const arr = newCh.childNodes.slice();
          this.childNodes.splice(idx, 1, ...arr);
          arr.forEach(it => { it.parentNode = this; it.parentElement = this.nodeType === 1 ? this : null; });
        } else {
          newCh.parentNode = this;
          newCh.parentElement = this.nodeType === 1 ? this : null;
          this.childNodes.splice(idx, 1, newCh);
        }
        oldCh.parentNode = null;
        oldCh.parentElement = null;
        this.children = this.childNodes.filter(x => x.nodeType === 1);
        return oldCh;
      },
      remove() {
        if (this.parentNode) {
          this.parentNode.childNodes = this.parentNode.childNodes.filter(x => x !== this);
          this.parentNode.children = this.parentNode.childNodes.filter(x => x.nodeType === 1);
        }
        this.isConnected = false;
      },
      normalize() {
        for (let i = 0; i < this.childNodes.length - 1; i++) {
          if (this.childNodes[i].nodeType === 3 && this.childNodes[i + 1].nodeType === 3) {
            this.childNodes[i].nodeValue += this.childNodes[i + 1].nodeValue;
            this.childNodes.splice(i + 1, 1);
            i--;
          }
        }
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (sel.startsWith('.') && cur.classList && cur.classList.contains(sel.slice(1))) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode || cur.parentElement;
        }
        return false;
      },
      addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(x => x !== fn); },
      getBoundingClientRect() { return { left: 120, top: 200, right: 180, bottom: 222, width: 60, height: 22 }; },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const res = [];
        const walk = n => {
          for (const ch of n.children || []) {
            if (sel.startsWith('#') && ch.id === sel.slice(1)) res.push(ch);
            else if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) res.push(ch);
            else if (sel.startsWith('[') && sel.endsWith(']')) {
              const inn = sel.slice(1, -1);
              const eq = inn.indexOf('=');
              if (eq > 0) {
                const a = inn.slice(0, eq).trim();
                const v = inn.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
                if (ch.attributes[a] === v) res.push(ch);
              } else if (ch.attributes[inn] !== undefined) res.push(ch);
            }
            walk(ch);
          }
        };
        walk(this);
        return res;
      }
    };
    Object.defineProperty(node, 'textContent', {
      get() {
        if (this.nodeType === 3) return this.nodeValue;
        return this.childNodes.map(c => c.textContent).join('');
      },
      set(v) {
        this.childNodes = [];
        this.children = [];
        if (v !== '' && v != null) this.appendChild(mkTfNode(3, String(v), doc));
      }
    });
    Object.defineProperty(node, 'innerHTML', {
      get() { return this._html || ''; },
      set(v) {
        this._html = String(v);
        this.childNodes = [];
        this.children = [];
        const tagRe = /<(div|img|button|span|input|textarea)\b([^>]*)>/g;
        let m;
        while ((m = tagRe.exec(this._html)) !== null) {
          const ch = mkTfNode(1, m[1], doc);
          const attrs = m[2] || '';
          const cm = /\bclass="([^"]*)"/.exec(attrs);
          if (cm) ch.setAttribute('class', cm[1]);
          const dm = /\b(data-aw-[a-z-]+)="([^"]*)"/.exec(attrs);
          if (dm) ch.setAttribute(dm[1], dm[2]);
          this.appendChild(ch);
        }
      }
    });
    return node;
  }

  const tfDoc = {
    _listeners: {},
    createElement(t) { return mkTfNode(1, t, tfDoc); },
    createTextNode(s) { return mkTfNode(3, s, tfDoc); },
    createDocumentFragment() { return mkTfNode(11, '', tfDoc); },
    getElementById(id) { return this.documentElement.querySelector('#' + id); },
    querySelector(s) { return this.documentElement.querySelector(s); },
    querySelectorAll(s) { return this.documentElement.querySelectorAll(s); },
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
    removeEventListener(t, fn) { this._listeners[t] = (this._listeners[t] || []).filter(f => f !== fn); },
    dispatchDoc(t, ev) { (this._listeners[t] || []).slice().forEach(fn => fn(ev)); }
  };
  tfDoc.defaultView = { innerWidth: 1024, innerHeight: 768, getComputedStyle() { return { fontFamily: '"PingFang SC", sans-serif', getPropertyValue() { return ''; } }; } };
  tfDoc.documentElement = mkTfNode(1, 'html', tfDoc);
  tfDoc.head = mkTfNode(1, 'head', tfDoc);
  tfDoc.body = mkTfNode(1, 'body', tfDoc);
  tfDoc.documentElement.appendChild(tfDoc.head);
  tfDoc.documentElement.appendChild(tfDoc.body);
  return { tfDoc, mkTfNode };
}

async function checkTextFloatAndMap(rawPlayer) {
  // 2. Real DOM-tree mock for TextFloat TreeWalker + Popover + Lightbox
  const { tfDoc, mkTfNode } = makeTextFloatDocument();
  const chat = mkTfNode(1, 'div', tfDoc); chat.setAttribute('id', 'chat');
  const aiMes = mkTfNode(1, 'div', tfDoc); aiMes.setAttribute('class', 'mes'); aiMes.setAttribute('is_user', 'false');
  const aiMesText = mkTfNode(1, 'div', tfDoc); aiMesText.setAttribute('class', 'mes_text');
  aiMesText.appendChild(mkTfNode(3, '夜空骤然降临「生之雨」，', tfDoc));
  const codeEl = mkTfNode(1, 'code', tfDoc); codeEl.appendChild(mkTfNode(3, '「生之雨」', tfDoc));
  aiMesText.appendChild(codeEl);
  const detEl = mkTfNode(1, 'details', tfDoc); detEl.appendChild(mkTfNode(3, '「星钟归中」', tfDoc));
  aiMesText.appendChild(detEl);
  aiMes.appendChild(aiMesText);

  const userMes = mkTfNode(1, 'div', tfDoc); userMes.setAttribute('class', 'mes'); userMes.setAttribute('is_user', 'true');
  const userMesText = mkTfNode(1, 'div', tfDoc); userMesText.setAttribute('class', 'mes_text');
  userMesText.appendChild(mkTfNode(3, '我想看「生之雨」', tfDoc));
  userMes.appendChild(userMesText);

  chat.appendChild(aiMes);
  chat.appendChild(userMes);
  tfDoc.body.appendChild(chat);

  const tfCatalog = parseLoreEntries([
    { comment: '[DLC][天气][生之雨]', enabled: true, content: '元素天象-生之雨:\n  图鉴配图: https://i.ibb.co/test/life-rain.png\n  预报简介: 翡翠微光雨丝洒落。\n  星象纪要: 每过八年总会如约归来，而且一连两年都是令人屏息的巨彗奇观，先是回归前奏，紧接着便是更加辉煌的回归之年，今天全部完整展现不要省略号。\n  景象: 细密温软的雨丝斜斜洒下，带着淡淡的青草与新叶清香，一路绵延到森林边缘都不带省略号。' },
    { comment: '[DLC][天气][星钟归中]', enabled: true, content: '星穹天象-星钟归中:\n  景象: 双星重合。' }
  ]);
  let tfEnabled = true;
  let jumpedTerm = '';
  let activeMiniTheme = 'journal';
  const tfLs = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
  const tfCtrl = createTextFloatController({ document: tfDoc, localStorage: tfLs, innerWidth: 1024, innerHeight: 768 }, {
    getCatalog: () => tfCatalog,
    getCodex: () => ({ unlocked: { '生之雨': { firstAt: '3月1日' } } }),
    getEnabled: () => tfEnabled,
    getCodexEnabled: () => true,
    getCodexTheme: () => activeMiniTheme,
    getWeatherBracket: () => '「」',
    onJumpToCodex: (name) => { jumpedTerm = name; }
  });
  tfCtrl.start();

  const highlighted = aiMesText.querySelectorAll('.aw-lore-term');
  assert.strictEqual(highlighted.length, 1, 'Highlights AI plain text only, skipping <code>, <details>, and user messages');
  assert.strictEqual(highlighted[0].getAttribute('data-aw-term'), '生之雨');
  assert.strictEqual(userMesText.querySelectorAll('.aw-lore-term').length, 0, 'User message skipped cleanly');

  highlighted[0].onmouseenter();
  const pop = tfDoc.getElementById('__aw_text_popover__');
  assert.ok(pop && pop.style.display === 'block', 'Hovering highlighted term opens Daoyuan-style popover');
  assert.ok(pop.innerHTML.includes('元素') || pop.innerHTML.includes('大区') || pop.innerHTML.includes('微观') || pop.innerHTML.includes('已收录'), 'Popover renders tier & codex pills');
  assert.ok(pop.innerHTML.includes('细密温软的雨丝斜斜洒下') && pop.innerHTML.includes('一路绵延到森林边缘都不带省略号') && !pop.innerHTML.includes('星象纪要') && !pop.innerHTML.includes('…'), 'First popover shows minimalist full 景象 text without nested Codex cards or ellipsis');
  assert.ok(pop.innerHTML.includes('https://i.ibb.co/test/life-rain.png') && pop.innerHTML.includes('loading="lazy"'), 'Popover renders optional lazy image');
  const tfStyleEl = tfDoc.getElementById('__astaria_text_float_css__');
  assert.ok(tfStyleEl && !tfStyleEl.textContent.includes('Noto Serif SC'), 'TextFloat CSS avoids lazy Noto Serif SC webfont FOUT flicker');
  assert.ok(pop.style['--aw-chat-font'] && pop.style['--aw-chat-font'].includes('PingFang SC'), 'Popover syncs exact chat page font immediately');

  // Drag corner resize grip on popover -> size persists across subsequent entries
  const popGrip = pop.querySelector('[data-aw-tf-resize="pop"]');
  assert.ok(popGrip && typeof popGrip.onmousedown === 'function', 'Popover includes persistent resize grip');
  popGrip.onmousedown({ clientX: 300, clientY: 200, stopPropagation() {}, preventDefault() {} });
  tfDoc.dispatchDoc('mousemove', { clientX: 360, clientY: 250 });
  tfDoc.dispatchDoc('mouseup', {});
  const savedTfPrefs = JSON.parse(tfLs.getItem('__astaria_weather_tf_prefs__'));
  assert.strictEqual(savedTfPrefs.popWidth, 328, 'Popover resized width persisted cleanly');
  highlighted[0].onmouseenter();
  assert.strictEqual(pop.style['--aw-pop-w'], '328px', 'Subsequent popover open reuses persisted width');

  // Click thumbnail -> Lightbox opens
  pop.querySelector('[data-aw-pop-zoom="1"]').onclick({ stopPropagation() {} });
  const lb = tfDoc.getElementById('__aw_lightbox__');
  assert.ok(lb && lb.style.display === 'flex' && lb.innerHTML.includes('https://i.ibb.co/test/life-rain.png'), 'Clicking thumbnail opens centered HD Lightbox');
  lb.querySelector('[data-aw-lb-close="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(lb.style.display, 'none', 'Lightbox closes cleanly');

  // Image onerror keeps wrapper in-place with zero-leak fallback placeholder & retry
  const brokenImg = pop.querySelector('.aw-pop-img');
  const imgWrap = pop.querySelector('.aw-pop-img-wrap');
  assert.ok(brokenImg && typeof brokenImg.onerror === 'function');
  brokenImg.onerror();
  assert.strictEqual(imgWrap.isConnected, true, 'Broken image preserves wrapper in-place per WebView2 fallback contract');
  assert.strictEqual(brokenImg.style.display, 'none', 'Broken img element hides in-place');
  const popErrBox = imgWrap.querySelector('[data-aw-img-err="1"]') || pop.querySelector('[data-aw-img-err="1"]');
  assert.ok(popErrBox && popErrBox.style.display === 'flex', 'Popover image error panel displays in-place');

  // Click 已收录 pill -> jumps to Codex AND opens progressive resizable Mini Codex right beside popover
  pop.querySelector('[data-aw-pop-jump="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(jumpedTerm, '生之雨');
  const miniCx = tfDoc.getElementById('__aw_mini_codex__');
  assert.ok(miniCx && miniCx.style.display === 'flex', 'Progressive Mini Codex opens cleanly on chat page');
  const miniHead = miniCx.querySelector('.aw-mini-head');
  const miniList = miniCx.querySelector('.aw-mini-list');
  const miniDetail = miniCx.querySelector('.aw-mini-detail');
  assert.ok(miniHead.innerHTML.includes('天象图鉴') && miniList.innerHTML.includes('生之雨') && miniList.innerHTML.includes('??? · 未知星穹') && !miniList.innerHTML.includes('星钟归中') && miniDetail.innerHTML.includes('aw-mj-meta') && miniDetail.innerHTML.includes('aw-mj-sec') && miniDetail.innerHTML.includes('细密温软的雨丝') && miniDetail.innerHTML.includes('今天全部完整展现不要省略号') && !miniDetail.innerHTML.includes('…'), 'Mini Codex renders full untruncated Journal cards cleanly and hides uncollected names');
  activeMiniTheme = 'archive';
  tfCtrl.openMiniCodex('生之雨');
  assert.ok(miniDetail.innerHTML.includes('aw-mj-table'), 'Mini Codex automatically syncs formatting theme with Map Codex');
  activeMiniTheme = 'journal';
  miniHead.querySelector('[data-aw-mc-act="toggle-all"]').onclick({ stopPropagation() {} });
  assert.ok(miniList.innerHTML.includes('星钟归中'), 'Switching Mini Codex to 全览 reveals uncollected entry names');
  const miniGrip = miniCx.querySelector('[data-aw-tf-resize="mini"]');
  assert.ok(miniGrip && typeof miniGrip.onmousedown === 'function', 'Mini Codex has its own persistent resize grip');
  miniGrip.onmousedown({ clientX: 500, clientY: 400, stopPropagation() {}, preventDefault() {} });
  tfDoc.dispatchDoc('mousemove', { clientX: 550, clientY: 440 });
  tfDoc.dispatchDoc('mouseup', {});
  assert.strictEqual(JSON.parse(tfLs.getItem('__astaria_weather_tf_prefs__')).miniWidth, 510, 'Mini Codex resized width persisted cleanly');

  // Toggle modTextFloat OFF -> unwraps cleanly back to text nodes
  tfEnabled = false;
  tfCtrl.refresh();
  assert.strictEqual(aiMesText.querySelectorAll('.aw-lore-term').length, 0, 'Disabling text float unwraps all spans cleanly');
  tfCtrl.destroy();

  // 3. Official Player Edition bundle: Master Module Control (no deadlock) + Ascension Banner + Covenant + Curtain Reveal
  function makeMapEl(tag, doc) {
    const el = {
      tagName: tag.toUpperCase(), nodeType: 1, isConnected: true, style: { setProperty(k, v) { this[k] = String(v); } },
      dataset: {}, attributes: {}, children: [], parentElement: null, ownerDocument: doc, className: '', id: '', _html: '', _text: '', _listeners: {},
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); el.className = Array.from(this._set).join(' '); },
        remove(c) { this._set.delete(c); el.className = Array.from(this._set).join(' '); },
        contains(c) { return this._set.has(c); }
      },
      setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') { this.className = String(v); this.classList._set = new Set(String(v).split(/\s+/).filter(Boolean)); } },
      getAttribute(k) { return this.attributes[k] !== undefined ? this.attributes[k] : null; },
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      insertBefore(c, r) { c.parentElement = this; const i = this.children.indexOf(r); if (i >= 0) this.children.splice(i, 0, c); else this.children.push(c); return c; },
      remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(x => x !== this); this.isConnected = false; },
      addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(x => x !== fn); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 900, height: 600 }; },
      clientWidth: 900, clientHeight: 600, offsetWidth: 900, offsetHeight: 600,
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const res = [], parts = sel.split(',').map(s => s.trim());
        const walk = n => {
          for (const ch of n.children || []) {
            for (const p of parts) {
              if (p.startsWith('#') && ch.id === p.slice(1)) res.push(ch);
              else if (p.startsWith('.') && ch.classList.contains(p.slice(1))) res.push(ch);
              else if (p.startsWith('[') && p.endsWith(']')) {
                const inn = p.slice(1, -1), pIdx = inn.indexOf('^='), eq = inn.indexOf('=');
                if (pIdx > 0) { const a = inn.slice(0, pIdx).trim(), v = inn.slice(pIdx + 2).trim().replace(/^["']|["']$/g, ''); if (String(ch.attributes[a] || '').startsWith(v)) res.push(ch); }
                else if (eq > 0) { const a = inn.slice(0, eq).trim(), v = inn.slice(eq + 1).trim().replace(/^["']|["']$/g, ''); if (ch.attributes[a] === v) res.push(ch); }
                else if (ch.attributes[inn] !== undefined) res.push(ch);
              }
            }
            walk(ch);
          }
        };
        walk(this);
        return res;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return this._html; },
      set(v) {
        this._html = String(v);
        this.children = [];
        const re = /<(button|div|input|select|textarea|span)[^>]*data-aw-(act|close|cx|cx-st|cx-tr|cx-pick|cx-search|cx-domain|mod|mod-close|cov-chk|cov-act|dev|dev-inp|dev-sel|dev-ta|dev-status)="([^"]+)"([^>]*)>/g;
        let m;
        while ((m = re.exec(this._html)) !== null) {
          const ch = makeMapEl(m[1], doc);
          ch.setAttribute(`data-aw-${m[2]}`, m[3]);
          if (/\bdisabled\b/.test(m[0])) ch.disabled = true;
          if (/\bchecked\b/.test(m[0])) ch.checked = true;
          this.appendChild(ch);
        }
      }
    });
    return el;
  }

  const mDoc = {
    createElement(t) { return makeMapEl(t, mDoc); },
    createElementNS(ns, t) { return makeMapEl(t, mDoc); },
    getElementById(id) { return mDoc.documentElement.querySelector('#' + id); },
    querySelectorAll(s) { return mDoc.documentElement.querySelectorAll(s); },
    querySelector(s) { return mDoc.documentElement.querySelector(s); },
    addEventListener() {}, removeEventListener() {}
  };
  mDoc.documentElement = makeMapEl('html', mDoc); mDoc.head = makeMapEl('head', mDoc); mDoc.body = makeMapEl('body', mDoc);
  mDoc.documentElement.appendChild(mDoc.head); mDoc.documentElement.appendChild(mDoc.body);
  const mp = makeMapEl('div', mDoc); mp.setAttribute('data-page', 'map');
  const oc = makeMapEl('div', mDoc); oc.setAttribute('class', 'openseadragon-container');
  const cv = makeMapEl('div', mDoc); cv.setAttribute('class', 'openseadragon-canvas');
  oc.appendChild(cv); mp.appendChild(oc); mDoc.body.appendChild(mp);

  const chatVars = {};
  const msgVars = {
    stat_data: {
      世界: { 时间: '复兴纪元488年-4月-15日-星期日-14:00', 地点: '奥古斯提姆帝国-艾瑟嘉德' },
      事件: { 信号: ['阿斯塔利亚的永夜_active'] },
      主角: {
        生命层级: '第六层级/星辰半神',
        登神长阶: { 是否开启: true, 神位: '守望星旅', 法则: { 晨光流律: {} }, 神国: { 名称: '星钟圣庭' } }
      }
    }
  };
  const sbx = {
    console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array, Set, Map, RegExp, String, Number, Boolean, Promise, isFinite, parseFloat,
    localStorage: { _m: { aw_codex_hero_seen_v2_0_0: '1' }, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } },
    document: mDoc, innerWidth: 1200, innerHeight: 800, frames: [],
    tavern_events: { MESSAGE_RECEIVED: 'mr', CHAT_CHANGED: 'cc' }, eventOn() {},
    getLastMessageId() { return 0; },
    getCharWorldbookNames() { return { primary: '《世界天象拓展》', additional: [] }; },
    getChatWorldbookName() { return null; },
    getWorldbookNames() { return ['《世界天象拓展》']; },
    getGlobalWorldbookNames() { return []; },
    async rebindGlobalWorldbooks() {},
    async getWorldbook() { return []; },
    async createOrReplaceWorldbook() {},
    getVariables(o) { return o && o.type === 'message' ? msgVars : chatVars; },
    insertOrAssignVariables(p, o) { if (o && o.type === 'chat') Object.assign(chatVars, p); }
  };
  sbx.window = sbx; sbx.top = sbx; sbx.globalThis = sbx; mDoc.defaultView = sbx;
  vm.runInNewContext(rawPlayer.content, sbx);

  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        const tb = oc.querySelector('#__aw_toolbar__');
        assert.strictEqual(oc.querySelector('#__aw_sovereign_banner__'), null, 'Independent top sovereign banner removed in v1.5.3');
        tb.querySelector('[data-aw-act="toggle-mode"]').onclick({ stopPropagation() {} });
        const astroOnMap = oc.querySelector('#__aw_astro_bar__');
        assert.ok(astroOnMap && astroOnMap.style.display === 'flex', 'Bottom-left astro & resonance bar mounts in Forecast Mode');
        assert.ok(astroOnMap.innerHTML.includes('data-aw-sovereign-pill="1"') && astroOnMap.innerHTML.includes('尊位 · 第六层级 · 守望星旅'), '6th-tier Sovereign pill renders compact single-line inside bottom-left resonance bar');
        assert.ok(astroOnMap.innerHTML.includes('阿斯塔利亚的永夜笼罩中'), 'Eternal Night coexists independently in bottom-left resonance stack');

        // Expand master toolbar fold -> Master module control prevents deadlock when ALL modules are turned OFF
        tb.querySelector('[data-aw-act="toggle-tb-fold"]').onclick({ stopPropagation() {} });
        const modBtn = tb.querySelector('[data-aw-act="toggle-modules"]');
        assert.ok(modBtn, 'Permanent master module control button exists when expanded');
        modBtn.onclick({ stopPropagation() {} });
        const modPop = oc.querySelector('#__aw_codex_modal__');
        const masterBody = modPop?._awShell?.bodyDiv || modPop;
        assert.ok(modPop && modPop.getAttribute('data-aw-codex-domain') === 'master', 'toolbar master button opens codex master page');
        assert.strictEqual(modPop.style.display, 'flex');
        masterBody.querySelector('[data-aw-mod="map"]').onclick({ stopPropagation() {} });
        masterBody.querySelector('[data-aw-mod="text"]').onclick({ stopPropagation() {} });
        assert.strictEqual(astroOnMap.style.display, 'none', 'Turning Map View OFF hides map overlays');
        assert.strictEqual(tb.querySelector('[data-aw-act="toggle-mode"]'), null, 'Turning Map View OFF hides forecast entry');
        assert.strictEqual(masterBody.querySelector('[data-aw-mod="codex"]'), null, 'Codex has no duplicate module toggle');
        assert.ok(tb.querySelector('[data-aw-act="toggle-codex"]'), 'Codex remains accessible directly from the toolbar');
        assert.ok(tb.querySelector('[data-aw-act="toggle-modules"]'), 'Master control stays accessible when map and text modules are off');

        // Re-enable Map View -> open Codex -> click 天象创作台 -> Covenant gate -> Curtain dedication
        masterBody.querySelector('[data-aw-mod="map"]').onclick({ stopPropagation() {} });
        tb.querySelector('[data-aw-act="toggle-mode"]').onclick({ stopPropagation() {} });
        const cm = oc.querySelector('#__aw_codex_modal__');
        cm.querySelector('[data-aw-cx-domain="weather"]').onclick({ stopPropagation() {} });
        cm.querySelector('[data-aw-cx="toggle-dev"]').onclick({ stopPropagation() {} });
        const covBody = cm.querySelector('.aw-covenant-wrap');
        assert.ok(covBody && covBody.innerHTML.includes('阿斯塔利亚 · 世界共创公约'), 'Official edition shows Covenant scroll before entering Workbench');
        assert.ok(covBody && covBody.innerHTML.includes('喜欢这份内容的话，记得给我们的帖子和创意工坊版本点个心！这很重要！'), 'Covenant displays single-line heart reminder under author line');
        assert.ok(covBody && covBody.innerHTML.includes('需要授权请来问我') && covBody.innerHTML.includes('未授权盗用'), 'Covenant scroll displays creator protection tip in corner');
        let signBtn = cm.querySelector('[data-aw-cov-act="sign"]');
        assert.strictEqual(signBtn.disabled, true, 'Sign button stays disabled until ALL clauses are manually checked');

        for (let i = 0; i < 4; i++) {
          const chk = cm.querySelector(`[data-aw-cov-chk="${i}"]`);
          chk.checked = true;
          chk.onchange({ stopPropagation() {} });
        }
        signBtn = cm.querySelector('[data-aw-cov-act="sign"]');
        assert.ok(!signBtn.disabled, 'Sign button enables after all 4 clauses checked');
        signBtn.onclick({ stopPropagation() {} });

        const stage = cm.querySelector('.aw-curtain-stage');
        assert.ok(stage && stage.innerHTML.includes('“你已经可以在我们的世界留下足迹，这里是你的第一个舞台。”') && stage.innerHTML.includes('“请带着爱去创作吧。”') && stage.innerHTML.includes('蛋黄鸟派') && stage.innerHTML.includes('鼠鼠剧终'), 'Curtain quotes the new dedication and credits both creators');
        stage.onclick({ stopPropagation() {} });
        setTimeout(() => {
          try {
            assert.ok(cm.querySelector('[data-aw-dev="save"]'), 'Workbench opens smoothly after Curtain reveal');
            assert.strictEqual(JSON.parse(sbx.localStorage.getItem('__astaria_weather_prefs__')).covenantSigned, true, 'Covenant signature persisted');

            // Verify workbench save + bindGlobal shows refresh reminder
            const wbInp = cm.querySelector('[data-aw-dev-inp="name"]');
            const bindChk = cm.querySelector('[data-aw-dev="bind-global"]');
            bindChk.checked = true;
            bindChk.onchange({ stopPropagation() {} });
            wbInp.value = '朝露微光';
            wbInp.oninput({ stopPropagation() {} });
            cm.querySelector('[data-aw-dev="save"]').onclick({ stopPropagation() {} });
            setTimeout(() => {
              try {
                const devForm = cm.querySelector('.aw-dev-form');
                assert.ok(devForm && devForm.innerHTML.includes('刷新网页') && devForm.innerHTML.includes('重新读取'), 'Workbench save reminds user to refresh webpage to search newly added entry');
                resolve();
              } catch (e3) { reject(e3); }
            }, 35);
          } catch (e2) { reject(e2); }
        }, 340);
      } catch (e1) { reject(e1); }
    }, 110);
  });
}

function makeFloatBootFixture({ inline = false, failInitialSync = false, reasoning = false, creatures = false, narrative, location = '奥古斯提姆帝国-艾瑟嘉德', mutedCreatureIds = [] } = {}) {
  const { tfDoc } = makeTextFloatDocument();
  const chat = tfDoc.createElement('div');
  chat.setAttribute('id', 'chat');
  const message = tfDoc.createElement('div');
  message.setAttribute('class', reasoning ? 'mes reasoning last_mes last_swipe active-message' : 'mes');
  message.setAttribute('is_user', 'false');
  const body = tfDoc.createElement('div');
  body.setAttribute('class', 'mes_text');
  let strong = null;
  let prose = null;
  let thoughts = null;
  if (reasoning) {
    prose = tfDoc.createElement('p');
    prose.setAttribute('class', 'gametxt-prose');
    const quote = tfDoc.createElement('q');
    quote.textContent = '『魔力涨潮』';
    prose.appendChild(quote);
    if (creatures) {
      quote.appendChild(tfDoc.createTextNode('、『'));
      strong = tfDoc.createElement('strong');
      strong.textContent = '山核巨灵';
      quote.appendChild(strong);
      quote.appendChild(tfDoc.createTextNode('』'));
    }
    thoughts = tfDoc.createElement('div');
    thoughts.setAttribute('class', 'mes_reasoning');
    const thoughtQuote = tfDoc.createElement('q');
    thoughtQuote.textContent = creatures ? '『彩影之夜』『山核巨灵』' : '『彩影之夜』';
    thoughts.appendChild(thoughtQuote);
    body.appendChild(prose);
    body.appendChild(thoughts);
  } else if (inline) {
    strong = tfDoc.createElement('strong');
    strong.textContent = '魔力涨潮';
    body.appendChild(tfDoc.createTextNode('『'));
    body.appendChild(strong);
    body.appendChild(tfDoc.createTextNode('』'));
  } else {
    body.textContent = '『魔力涨潮』';
  }
  if (reasoning) {
    const block = tfDoc.createElement('div');
    block.setAttribute('class', 'mes_block');
    block.appendChild(body);
    message.appendChild(block);
  } else {
    message.appendChild(body);
  }
  chat.appendChild(message);
  tfDoc.body.appendChild(chat);

  // Exercise the originally shipped split-book fixture through the real host/controller wiring.
  const worldbookName = '[DLC][拓展][世界天象拓展]';
  const entries = Object.values(legacyWeatherBook().entries);
  const variables = {};
  const listeners = new Map();
  let syncFailed = false;
  if (failInitialSync) {
    Object.defineProperty(variables, 'astaria_weather_history', {
      configurable: true,
      get() {
        // Read during saveWeatherToChat, after refreshCatalog has succeeded.
        delete variables.astaria_weather_history;
        syncFailed = true;
        throw new Error('fixture: initial sync history unavailable');
      }
    });
  }
  const storage = new Map([['__astaria_weather_auto_reloaded_ver__', '1.5.5']]);
  if (creatures) storage.set('__astaria_creature_enabled__', 'true');
  if (mutedCreatureIds.length) storage.set('__astaria_creature_muted__', JSON.stringify(mutedCreatureIds));
  const api = {
    getVariables({ type }) {
      return type === 'chat' ? variables : { stat_data: { 世界: {
        时间: '复兴纪元488年-4月-15日-星期一-14:00', 地点: location
      } } };
    },
    insertOrAssignVariables(patch) { Object.assign(variables, patch); },
    getGlobalWorldbookNames() { return creatures ? [worldbookName, '魔物世界书'] : [worldbookName]; },
    async getWorldbook(name) {
      if (name === worldbookName) return entries;
      if (name === '魔物世界书') return Object.values(creatureBook.entries);
      return [];
    },
    getLastMessageId() { return 0; },
    getChatMessages() { return [{ is_user: false, message: narrative ?? (creatures ? '<gametxt>『魔力涨潮』『山核巨灵』<thinking>『烬羽火精』</thinking></gametxt>' : '『魔力涨潮』') }]; },
    eventOn(name, fn) { listeners.set(name, fn); },
    tavern_events: { MESSAGE_EDITED: 'fixture_message_edited' }
  };
  const host = {
    document: tfDoc,
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) },
    TavernHelper: api
  };
  return { host, body, strong, prose, thoughts, listeners, variables, didSyncFail: () => syncFailed };
}

async function withFloatBoot(options, verify) {
  const fixture = makeFloatBootFixture(options);
  const state = bootAstariaWeather(fixture.host);
  try {
    const deadline = Date.now() + 1200;
    while (!state.booted && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(state.booted, 'Host completes weather initialization');
    await verify({ ...fixture, state });
  } finally {
    fixture.host.__astariaWeatherTeardown?.();
  }
}

function clickManaTide(body, doc) {
  const terms = body.querySelectorAll('.aw-lore-term');
  assert.strictEqual(terms.length, 1, 'Exactly one visible highlight for 魔力涨潮');
  assert.strictEqual(terms[0].getAttribute('data-aw-term'), '魔力涨潮');
  terms[0].onclick({ stopPropagation() {} });
  const pop = doc.getElementById('__aw_text_popover__');
  assert.ok(pop && pop.style.display === 'block' && pop.innerHTML.includes('魔力涨潮'), 'Highlight click opens the corresponding popover');
  return terms[0];
}

test('v1.5.5: TavernHelper-only host scans 103 enabled lore entries and highlights chat', () => withFloatBoot({}, ({ host, body, listeners }) => {
  assert.strictEqual(host.__astariaBootWithHost, bootAstariaWeather);
  const diag = host.__astariaWeatherDiag();
  assert.strictEqual(diag.loreEntriesEnabled, 103);
  assert.strictEqual(diag.hasGetWorldbook, true);
  assert.strictEqual(diag.modTextFloat, true);
  assert.strictEqual(diag.weatherBracket, '『』');
  assert.strictEqual(diag.textFloatDocFound, true);
  assert.strictEqual(diag.apiSources.getWorldbook, 'rawHost.TavernHelper');
  assert.strictEqual(diag.worldbookScan.enabledCount, 103);
  assert.strictEqual(diag.cdn.decision, 'disabled');
  assert.strictEqual(diag.textFloatStartStatus, 'started_with_document');
  assert.strictEqual(diag.textFloatDebug.scan.matcherNamesCount, 103);
  assert.strictEqual(typeof listeners.get('fixture_message_edited'), 'function');
  clickManaTide(body, host.document);
  assert.strictEqual(host.__astariaWeatherDiag().textFloatDebug.click.term, '魔力涨潮');
  assert.strictEqual(host.__astariaWeatherDiag().textFloatDebug.click.display, 'block');
}));

test('v1.5.5: Initial sync rejection leaves text float usable', () => withFloatBoot({ failInitialSync: true }, ({ host, body, didSyncFail }) => {
  assert.strictEqual(didSyncFail(), true, 'The initial synchronization reached the injected failing history read');
  clickManaTide(body, host.document);
}));

test('v1.5.5: Master module toggle restores the same highlight immediately after off/on', () => withFloatBoot({}, ({ host, state, body }) => {
  clickManaTide(body, host.document);
  // The chat DOM fixture supplies the module panel normally created on the map page.
  const map = state.uiCtrl;
  const master = openMasterCodex(map);
  const toggle = () => master.querySelector('[data-aw-mod="text"]').onclick({ stopPropagation() {} });
  toggle();
  assert.strictEqual(body.querySelectorAll('.aw-lore-term').length, 0);
  assert.strictEqual(body.textContent, '『魔力涨潮』');
  toggle();
  clickManaTide(body, host.document);
}));

test('v1.5.5: The reasoning message state leaves prose scannable and keeps inner reasoning skipped', () => withFloatBoot({ reasoning: true }, ({ host, prose, thoughts }) => {
  const term = clickManaTide(prose, host.document);
  assert.strictEqual(term.parentNode.tagName.toUpperCase(), 'Q');
  assert.strictEqual(thoughts.textContent, '『彩影之夜』');
  assert.strictEqual(thoughts.querySelectorAll('.aw-lore-term').length, 0);
}));

test('v1.5.5: Bracketed lore spanning inline DOM nodes preserves markup and opens popover', () => withFloatBoot({ inline: true }, ({ host, body, strong }) => {
  assert.strictEqual(body.textContent, '『魔力涨潮』');
  assert.strictEqual(strong.parentNode, body);
  const term = clickManaTide(body, host.document);
  assert.strictEqual(term.parentNode, strong);
  assert.strictEqual(strong.textContent, '魔力涨潮');
}));

test('Auto-reload triggers once 5s after first enabling script (naming 蛋黄鸟派) and never loops after refresh', () => {
  let reloadCount = 0;
  const ls = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
  const fakeNotice = { style: {}, id: '', remove() { this.removed = true; }, querySelector() { return null; } };
  const fakeDoc = {
    body: { children: [], appendChild(c) { this.children.push(c); return c; } },
    getElementById() { return null; },
    createElement() { return fakeNotice; }
  };
  const mockHost = {
    document: fakeDoc,
    localStorage: ls,
    location: { reload() { reloadCount += 1; } }
  };

  const res1 = scheduleInitialAutoReload(mockHost, { seconds: 5, stepMs: 12 });
  assert.strictEqual(res1.scheduled, true);
  assert.ok(fakeNotice.innerHTML.includes('蛋黄鸟派') && fakeNotice.innerHTML.includes('5 秒'), 'Notice shows 5s countdown and creator name 蛋黄鸟派');

  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        assert.strictEqual(reloadCount, 1, 'Triggers reload once after countdown completes');
        assert.strictEqual(ls.getItem('__astaria_weather_auto_reloaded_ver__'), SCRIPT_VERSION, 'Persists current version flag before reload');
        const res2 = scheduleInitialAutoReload(mockHost, { seconds: 5, stepMs: 12 });
        assert.strictEqual(res2.scheduled, false);
        assert.strictEqual(res2.reason, 'already_reloaded', 'Subsequent boot after reload never loops');
        resolve();
      } catch (err) { reject(err); }
    }, 120);
  });
});

test('TextFloat & Codex strictly match 「exact」 bracketed phenomena with zero heuristics (zero false positives)', () => {
  const cat = parseLoreEntries([
    { comment: '[DLC][天气][白夜]', enabled: true, content: '自然天象-白夜:\n  常见地带: 永冻冰原\n  景象: 太阳整日贴着地平线。' },
    { comment: '[DLC][天气][夜之眼]', enabled: true, content: '星穹天象-夜之眼:\n  出现条件: 全大陆晴朗寒夜\n  景象: 苍白渊瞳星折出眼眸轮廓。' },
    { comment: '[DLC][天气][天帷大彗]', enabled: true, content: '星穹天象-天帷大彗:\n  出现条件: 全大陆晴朗天幕\n  景象: 三层巨型彗尾扫过苍穹。' },
    { comment: '[DLC][天气][不落黄昏]', enabled: true, content: '奇幻天象-不落黄昏:\n  景象: 天穹浮现暗金暮光。' },
    { comment: '[DLC][天气][地动]', enabled: true, content: '尊位天象-地动:\n  景象: 大地轰鸣震颤。' },
    { comment: '[DLC][天气][流星雨]', enabled: true, content: '自然天象-流星雨:\n  景象: 漫天流星划过夜空。' }
  ]);

  // 1. Deterministic bracket matcher ignores bare prose, dialogue quotes & adapts to configured brackets
  const wDef = findBracketedLoreTerms('{艾莉亚}(通用)「已经过去八年，『天帷大彗』还会回归，苍白『夜之眼』、东方『不落黄昏』，可对话里提到的「地动」不算。」', cat);
  assert.deepStrictEqual(wDef.map(x => x.term), ['天帷大彗', '夜之眼', '不落黄昏'], 'Default 『』 extracts terms inside Prime dialogue 「...」 cleanly and ignores 「地动」');
  const w1 = findBracketedLoreTerms('南方「天帷大彗」、苍白「夜之眼」，以及东方「不落黄昏」。', cat, '「」');
  assert.deepStrictEqual(w1.map(x => x.term), ['天帷大彗', '夜之眼', '不落黄昏'], 'Explicit 「」 mode preserves legacy 「...」 matching');
  const wSq = findBracketedLoreTerms('观测到【天帷大彗】与[不落黄昏]以及〔地动〕。', cat, '[]');
  assert.deepStrictEqual(wSq.map(x => x.term), ['不落黄昏'], '[] mode extracts ONLY [不落黄昏] without colliding with 【】 or 〔〕');
  const wCustom = findBracketedLoreTerms('观测到<<天帷大彗>>和<<夜之眼>>。', cat, '<< >>');
  assert.deepStrictEqual(wCustom.map(x => x.term), ['天帷大彗', '夜之眼'], 'Custom multi-char << >> pair works deterministically');
  const w2 = findBracketedLoreTerms('尖耳好奇地动了动，苍白夜晚的风掠过低垂天际。对话：「她的尖耳好奇地动了动。」', cat);
  assert.deepStrictEqual(w2.map(x => x.term), [], 'Zero false positives on bare words AND long dialogue brackets');

  // 2. Per-message deduplication in chat TextFloat highlighter + live bracket switching (using 『』 / 【】)
  const sampleMsgHtml = '{艾莉亚}(通用)「已经过去八年，『天帷大彗』还会回归，『不落黄昏』降临，『天帷大彗』二次。」';
  function mkEl(nt, tag, doc) {
    const n = {
      nodeType: nt, tagName: nt === 1 ? tag.toUpperCase() : undefined,
      nodeValue: nt === 3 ? tag : undefined,
      ownerDocument: doc, parentElement: null, parentNode: null, childNodes: [], children: [],
      attributes: {}, style: { setProperty(k, v) { this[k] = v; } },
      classList: { _s: new Set(), add(c) { this._s.add(c); }, contains(c) { return this._s.has(c); } },
      setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this.classList._s = new Set(String(v).split(/\s+/)); },
      getAttribute(k) { return this.attributes[k] ?? null; },
      appendChild(c) {
        if (c.nodeType === 11) { const ch = c.childNodes.slice(); ch.forEach(x => n.appendChild(x)); return c; }
        c.parentNode = n; c.parentElement = n; n.childNodes.push(c); if (c.nodeType === 1) n.children.push(c); return c;
      },
      insertBefore(c, r) {
        if (c.nodeType === 11) { const ch = c.childNodes.slice(); ch.forEach(x => n.insertBefore(x, r)); return c; }
        const i = n.childNodes.indexOf(r); c.parentNode = n; c.parentElement = n;
        if (i >= 0) n.childNodes.splice(i, 0, c); else n.childNodes.push(c);
        if (c.nodeType === 1) n.children.push(c);
        return c;
      },
      replaceChild(newN, oldN) {
        const i = n.childNodes.indexOf(oldN);
        const ins = newN.nodeType === 11 ? newN.childNodes.slice() : [newN];
        ins.forEach(x => { x.parentNode = n; x.parentElement = n; });
        if (i >= 0) n.childNodes.splice(i, 1, ...ins); else n.childNodes.push(...ins);
        n.children = n.childNodes.filter(x => x.nodeType === 1);
        return oldN;
      },
      closest() { return null; },
      querySelectorAll(sel) {
        const res = [];
        const walk = x => {
          for (const ch of x.childNodes || []) {
            if (sel === '.mes_text' && ch.classList && ch.classList.contains('mes_text')) res.push(ch);
            if (sel === '.aw-lore-term' && ch.classList && ch.classList.contains('aw-lore-term')) res.push(ch);
            walk(ch);
          }
        };
        walk(n); return res;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    if (nt === 1) {
      Object.defineProperty(n, 'textContent', {
        get() { return this.childNodes.map(c => c.nodeType === 3 ? c.nodeValue : c.textContent).join(''); },
        set(v) { this.childNodes = v ? [mkEl(3, String(v), doc)] : []; this.children = []; }
      });
    }
    return n;
  }
  const d = {
    createElement(t) { return mkEl(1, t, d); },
    createTextNode(s) { return mkEl(3, s, d); },
    createDocumentFragment() { return mkEl(11, '', d); },
    getElementById() { return null; },
    querySelector(s) { return d.documentElement.querySelector(s); },
    querySelectorAll(s) { return d.documentElement.querySelectorAll(s); },
    addEventListener() {}
  };
  d.defaultView = { innerWidth: 1024, innerHeight: 768 };
  d.documentElement = mkEl(1, 'html', d); d.head = mkEl(1, 'head', d); d.body = mkEl(1, 'body', d);
  d.documentElement.appendChild(d.head); d.documentElement.appendChild(d.body);
  const chat = mkEl(1, 'div', d); chat.setAttribute('id', 'chat');
  const m1 = mkEl(1, 'div', d); m1.setAttribute('class', 'mes_text');
  m1.appendChild(mkEl(3, '尖耳好奇地动了动。东方浮出「不落黄昏」，头顶苍白「夜之眼」凝视大地，南边「天帷大彗」洒下光辉。', d));
  m1.appendChild(mkEl(3, '第二段再提「夜之眼」、「天帷大彗」、真正降临「地动」。', d));
  let curBracket = '『』';
  const m2 = mkEl(1, 'div', d); m2.setAttribute('class', 'mes_text');
  m2.appendChild(mkEl(3, '{艾莉亚}(通用)「已经过去八年，『天帷大彗』还会回归，东方『不落黄昏』，可对话里「地动」不算。」', d));
  chat.appendChild(m1);
  chat.appendChild(m2); d.body.appendChild(chat);

  const tf = createTextFloatController({ document: d }, {
    getCatalog: () => cat,
    getEnabled: () => true,
    getWeatherBracket: () => curBracket
  });
  tf.scanNow();
  assert.deepStrictEqual(m2.querySelectorAll('.aw-lore-term').map(el => el.getAttribute('data-aw-term')), ['天帷大彗', '不落黄昏'], 'Default 『』 highlights Prime-compatible 『...』 inside 「...」 dialogue without tripping');
  assert.strictEqual(m1.querySelectorAll('.aw-lore-term').length, 0, 'With 『』 active, legacy 「」 in m1 is left untouched');

  curBracket = '「」';
  tf.refresh();
  const terms = m1.querySelectorAll('.aw-lore-term').map(el => el.getAttribute('data-aw-term'));
  assert.deepStrictEqual(terms, ['不落黄昏', '夜之眼', '天帷大彗', '地动'], 'Switching to 「」 live re-scans m1 and extracts 「」 phenomena once per message');
  tf.destroy();

  // 3. Codex recording: snapshot items + explicitly bracketed terms ONLY
  const vars = {};
  const fakeHost = { getVariables: () => vars, insertOrAssignVariables: (p) => Object.assign(vars, p) };
  const snap = {
    time: { month: 3, day: 12, periodId: 'noon', periodLabel: '午' },
    celestial: { cometDaylight: true, cometPeak: false, blueMoon: {}, meteorPeak: false, skyClockWindow: false, eternalNight: false },
    currentRegion: { shortName: '帝国腹地', base: { label: '凛风', kind: 'wind' }, special: { name: '不落黄昏' } },
    localSurprise: null
  };
  const aiFloor = '<recorder_thinking>禁止出现『流星雨』</recorder_thinking><gametxt>{艾莉亚}(欢快)「尖耳好奇地动了动，苍白夜晚下『夜之眼』与『天帷大彗』同现，可不提「地动」。」</gametxt>';
  const resCodex = recordCodexFromSnapshot(fakeHost, snap, { aiTexts: [aiFloor], loreCatalog: cat, weatherBracket: '『』' });
  assert.ok(resCodex.unlocked['不落黄昏'], 'Records special 不落黄昏');
  assert.ok(resCodex.unlocked['夜之眼'], 'Records bracketed 「夜之眼」 cleanly');
  assert.ok(resCodex.unlocked['天帷大彗'], 'Records bracketed 「天帷大彗」 cleanly');
  assert.strictEqual(resCodex.unlocked['地动'], undefined, 'Never unlocks bare 尖耳好奇地动了动');
  assert.strictEqual(resCodex.unlocked['白夜'], undefined, 'Never unlocks bare 苍白夜晚');
  assert.strictEqual(resCodex.unlocked['流星雨'], undefined, 'Never unlocks thinking/negated 「流星雨」');
});

test('Auto-reload upgrades in-place without forcing full-page location.reload() back to SillyTavern Home', () => {
  let reloadCount = 0;
  const ls = { _m: { __astaria_weather_auto_reloaded_ver__: '1.3.7' }, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
  const fakeNotice = { style: {}, id: '', remove() { this.removed = true; }, querySelector() { return null; } };
  const fakeDoc = {
    body: { children: [], appendChild(c) { this.children.push(c); return c; } },
    getElementById() { return null; },
    createElement() { return fakeNotice; }
  };
  const topWin = {
    document: fakeDoc,
    localStorage: ls,
    location: { reload() { reloadCount += 1; } }
  };
  const iframeHost = {
    top: topWin,
    addEventListener() {}
  };

  // Case A: User had v1.3.7 and imports v1.3.8 -> updates token cleanly in-place with ZERO forced page reload!
  const r1 = scheduleInitialAutoReload(iframeHost, { buildToken: '1.3.8-player-a1b2c3d4', seconds: 5, stepMs: 10 });
  assert.strictEqual(r1.scheduled, false, 'Upgrading from an already-initialized install does NOT force location.reload()');
  assert.strictEqual(r1.reason, 'in_place_upgrade');
  assert.strictEqual(reloadCount, 0);
  assert.strictEqual(ls.getItem('__astaria_weather_auto_reloaded_ver__'), '1.3.8-player-a1b2c3d4');

  // Case B: Cloud hot-update (CDN boot guard set) on fresh storage also stays in-place without forced reload
  const freshLs = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
  const cdnTop = { document: fakeDoc, localStorage: freshLs, location: { reload() { reloadCount += 1; } }, __ASTARIA_CDN_BOOT_GUARD__: 'v1.3.8' };
  const r2 = scheduleInitialAutoReload({ top: cdnTop }, { buildToken: '1.3.8-player-a1b2c3d4', seconds: 5, stepMs: 10 });
  assert.strictEqual(r2.scheduled, false);
  assert.strictEqual(r2.reason, 'cdn_hot_update_in_place');
  assert.strictEqual(reloadCount, 0);
});

test('Prevents duplicate special + localSurprise (e.g. 不落黄昏) and isolates 兽祖的风息 out of non-frontier 帝国腹地', () => {
  const cat = parseLoreEntries([
    {
      comment: '[DLC][天气][不落黄昏]',
      enabled: true,
      content: '奇幻天象-不落黄昏:\n  显现地带: 帝国首都艾瑟嘉德及周边行省天际\n  景象: 无关何时，高空流云短暂凝滞。'
    },
    {
      comment: '[DLC][天气][兽祖的风息]',
      enabled: true,
      content: '奇幻天象-兽祖的风息:\n  显现地带: 风语草原、恒风草原、月隐谷原、风泣雪原、暴风沙漠边缘及驰原省西境旷野\n  景象: 开阔原野上吹过连绵平稳的长风。'
    }
  ]);

  // 1. Named steppe/desert sub-spots shouldn't bleed to snowfield/sahra via generic 雪原/沙漠 regex
  const beastEntry = cat.byName['兽祖的风息'];
  assert.ok(beastEntry.regionIds.includes('beast_steppe') && beastEntry.subRegionIds.includes('storm_desert_behemoth'));
  assert.ok(!beastEntry.regionIds.includes('exile_frozen') && !beastEntry.regionIds.includes('sahra'), 'Named sub-places 风泣雪原/暴风沙漠 must not bleed into 冰原/萨赫拉');

  // 2. Heartlands (艾瑟嘉德 -> augustium) must not list 兽祖的风息 in candidates, whereas 兽族大草原 does
  const heartInput = {
    seed: 'dedupe-seed',
    worldTime: '复兴纪元488年-4月-12日-星期二-10:00',
    worldLocation: '奥古斯提姆-艾瑟嘉德',
    loreCatalog: cat,
    mageBias: { temp: 10, moist: 0, magic: 0 }
  };
  const heartSnap=computeWorldWeather({...heartInput,aiTexts:['<tp>复兴纪元488年4月12日 10:00 @ 帝国-艾瑟嘉德 | 凛风 · 不落黄昏</tp>']});
  assert.deepStrictEqual(heartSnap,computeWorldWeather(heartInput));
  assert.ok(!heartSnap.localSurprise || heartSnap.localSurprise.name !== heartSnap.currentRegion.special?.name, 'localSurprise never duplicates an engine hit');
  assert.ok(!heartSnap.currentRegion.candidates.some(c => c.name === '兽祖的风息'), '帝国腹地(艾瑟嘉德) excludes 兽祖的风息');

  // Beast Steppe / Chiyuan frontier CAN encounter 兽祖的风息 when warm
  const steppeSnap = computeWorldWeather({
    seed: 'dedupe-seed',
    worldTime: '复兴纪元488年-4月-12日-星期二-14:00',
    worldLocation: '兽族联盟-风语草原',
    loreCatalog: cat
  });
  assert.ok(steppeSnap.currentRegion.candidates.some(c => c.name === '兽祖的风息'), '兽族大草原 includes 兽祖的风息');
});

test('Travelogue Open Book records year, flips spreads, zero-token & preserves notes across module toggle + Codex scroll position', () => {
  // 1. Codex records year + registers memo page with 0 AI prompt tokens
  const vars = {};
  const host = { getVariables: () => vars, insertOrAssignVariables: (p) => Object.assign(vars, p) };
  const cat = parseLoreEntries([
    { comment: '[DLC][天气][夜之眼]', enabled: true, content: '星穹天象-夜之眼:\n  景象: 苍白渊瞳注视大地。' },
    { comment: '[DLC][天气][不落黄昏]', enabled: true, content: '奇幻天象-不落黄昏:\n  景象: 暗金暮光凝滞。' },
    { comment: '[DLC][天气][星辰花雨]', enabled: true, content: '自然天象-星辰花雨:\n  景象: 未来新增的天象也自带手札页。' }
  ]);
  const snap = {
    time: { era: '复兴', year: 488, month: 3, day: 12, periodId: 'noon', periodLabel: '午', season: '初春', monthName: '风信之月', weekday: '星期一', hour: 12, minute: 0 },
    location: { raw: '帝国腹地', regionId: 'augustium', isOutdoor: true, sanctuary: null },
    celestial: { cometDaylight: false, cometPeak: false, blueMoon: {}, silverMoon: {}, meteorPeak: false, skyClockWindow: false, eternalNight: false },
    currentRegion: { name: '奥古斯提姆帝国腹地', shortName: '帝国腹地', base: { label: '凛风', kind: 'wind' }, tempLabel: '寒凉', moistLabel: '微湿', special: { name: '夜之眼', summary: '苍白渊瞳' } },
    localSurprise: { name: '不落黄昏', summary: '暗金暮光' }
  };
  const codexRes = recordCodexFromSnapshot(host, snap, { aiTexts: ['<gametxt>苍白『夜之眼』凝视『星辰花雨』。</gametxt>'], loreCatalog: cat });
  assert.ok(codexRes.unlocked['夜之眼'].firstAt.includes('复兴纪元488年'), 'Codex timestamp records exact year');

  // 2. Open Book controller mounts native chat bar button (no floating ball), flips pages, saves notes, and keeps notes after toggle OFF->ON
  function mkMbEl(tag, doc) {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(), nodeType: 1, isConnected: true, id: '', className: '',
      attributes: {}, style: { setProperty(k, v) { this[k] = String(v); } }, children: [], parentElement: null,
      ownerDocument: doc, _html: '', _val: '', _listeners: {}, scrollTop: 0,
      setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v); },
      getAttribute(k) { return this.attributes[k] !== undefined ? this.attributes[k] : null; },
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      insertBefore(c, r) { c.parentElement = this; const i = this.children.indexOf(r); if (i >= 0) this.children.splice(i, 0, c); else this.children.push(c); return c; },
      remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(x => x !== this); this.isConnected = false; },
      addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(x => x !== fn); },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const res = [];
        const parts = sel.split(',').map(s => s.trim());
        const walk = n => {
          for (const ch of n.children || []) {
            for (const p of parts) {
              if (p.startsWith('#') && ch.id === p.slice(1)) res.push(ch);
              else if (p.includes('[') && p.endsWith(']')) {
                const inn = p.slice(p.indexOf('[') + 1, -1), eq = inn.indexOf('=');
                if (eq > 0) {
                  const a = inn.slice(0, eq).trim(), v = inn.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
                  if (ch.attributes[a] === v) res.push(ch);
                } else if (ch.attributes[inn] !== undefined) res.push(ch);
              }
            }
            walk(ch);
          }
        };
        walk(this);
        return res;
      }
    };
    Object.defineProperty(el, 'value', { get() { return this._val; }, set(v) { this._val = String(v); } });
    Object.defineProperty(el, 'innerHTML', {
      get() { return this._html; },
      set(v) {
        this._html = String(v);
        this.children = [];
        const re = /<(div|button|textarea|span)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
        // Parse nested interactive tags robustly by scanning opening tags
        const openRe = /<(div|button|textarea|input|span|label)\b([^>]*)>/gi;
        let m;
        while ((m = openRe.exec(this._html)) !== null) {
          const ch = mkMbEl(m[1], doc);
          const attrs = m[2] || '';
          const cm = /\bclass="([^"]*)"/.exec(attrs);
          if (cm) ch.setAttribute('class', cm[1]);
          const vm = /\bvalue="([^"]*)"/.exec(attrs);
          if (vm) ch.value = vm[1];
          const dmRe = /\b(data-aw-[a-z-]+)="([^"]*)"/g;
          let dm;
          while ((dm = dmRe.exec(attrs)) !== null) ch.setAttribute(dm[1], dm[2]);
          if (m[1].toLowerCase() === 'textarea') {
            const after = this._html.slice(openRe.lastIndex);
            const endIdx = after.indexOf('</textarea>');
            if (endIdx >= 0) ch.value = after.slice(0, endIdx);
          }
          this.appendChild(ch);
        }
        void re;
      }
    });
    return el;
  }

  const mbDoc = {
    createElement(t) { return mkMbEl(t, mbDoc); },
    getElementById(id) { return this.documentElement.querySelector('#' + id); },
    querySelector(s) { return this.documentElement.querySelector(s); },
    querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
  };
  mbDoc.defaultView = { innerWidth: 1024, innerHeight: 768 };
  mbDoc.documentElement = mkMbEl('html', mbDoc);
  mbDoc.head = mkMbEl('head', mbDoc);
  mbDoc.body = mkMbEl('body', mbDoc);
  const leftSend = mkMbEl('div', mbDoc); leftSend.setAttribute('id', 'leftSendForm');
  const extMenu = mkMbEl('div', mbDoc); extMenu.setAttribute('id', 'extensionsMenu');
  mbDoc.body.appendChild(leftSend);
  mbDoc.body.appendChild(extMenu);
  mbDoc.documentElement.appendChild(mbDoc.head);
  mbDoc.documentElement.appendChild(mbDoc.body);

  let memoEnabled = true;
  const mockStatData = {
    关系: {
      莉娅: { 在场: true, 心理: '看着天顶的苍白眼眸悄悄许愿' },
      格伦: { 在场: false, 心理: '正在远方商道赶路' }
    }
  };
  const mockAiMsgs = ['<recorder_thinking>内心推演不要抓</recorder_thinking><gametxt>夜风吹过白桦石桥，莉娅轻声道：“你看天顶的夜之眼，今晚的星光像融进了水里。”</gametxt>'];
  const mbHost = Object.assign({ document: mbDoc }, host);
  mbHost.getStatData = () => mockStatData;
  mbHost.getAiTexts = () => mockAiMsgs;
  mbHost.getSaveLabel = () => '维奥莱塔旅途存档';
  const mbCtrl = createMemoBookController(mbHost, {
    api: { codex: { memo: createRunTestMemoApi(mbHost) } },
    getCatalog: () => cat,
    getCodex: () => ({ unlocked: codexRes.unlocked }),
    getSnapshot: () => snap,
    getStatData: () => mockStatData,
    getAiTexts: () => mockAiMsgs,
    getSaveLabel: () => '维奥莱塔旅途存档',
    getEnabled: () => memoEnabled
  });
  mbCtrl.start();

  const mbCssEl = mbDoc.getElementById('__astaria_memo_book_css__');
  assert.ok(
    mbCssEl &&
    !mbCssEl.textContent.includes('awMbFlipNext') &&
    mbCssEl.textContent.includes('stroke-dasharray') &&
    mbCssEl.textContent.includes('border: none !important') &&
    mbCssEl.textContent.includes('.aw-mb-desk') &&
    mbCssEl.textContent.includes('.aw-mb-jacket') &&
    mbCssEl.textContent.includes('.aw-mb-ribbon') &&
    mbCssEl.textContent.includes('rgba(14, 11, 8, 0.24)'),
    'Book CSS enforces !important borderless dashed lines, 3-layer desk/jacket/spread hierarchy & soft backdrop'
  );

  const chatBtn = extMenu.querySelector('#__aw_chat_memo_btn__');
  assert.ok(!leftSend.querySelector('#__aw_chat_memo_btn__'), 'Does NOT mount MemoBook button onto #leftSendForm (preserves mobile muscle memory)');
  assert.ok(chatBtn && chatBtn.style.display === 'flex' && chatBtn.innerHTML.includes('<span>手账本</span>'), 'Plain-text 手账本 entry mounts inside #extensionsMenu without emojis');
  chatBtn.onclick({ stopPropagation() {} });
  const modal = mbDoc.getElementById('__aw_memo_book__');
  assert.ok(modal && modal.style.display === 'flex' && modal.innerHTML.includes('aw-mb-spread') && modal.innerHTML.includes('复兴纪元488年'), 'Open Book spread displays frontispiece + first entry with Year stamp');

  // 1-click capture starter draft (Date line + present companions & psychology + monologue/dialogue + sign-off)
  const draftBtn = modal.querySelector('[data-aw-mb-cap="draft:夜之眼"]');
  assert.ok(draftBtn, 'Starter draft capture pill rendered');
  draftBtn.onclick({ stopPropagation() {} });
  const ta = modal.querySelector('textarea[data-aw-mb-name="夜之眼"]');
  assert.ok(ta.value.includes('日期：复兴纪元488年') && ta.value.includes('莉娅（看着天顶的苍白眼眸悄悄许愿）') && !ta.value.includes('格伦') && ta.value.includes('你看天顶的夜之眼') && ta.value.includes('—— 记于 帝国腹地'), 'Auto-draft captures present char + thought, skips off-scene char, strips thinking & adds sign-off');

  // Write personal memo on 夜之眼, turn page next -> previous -> close
  ta.value += '\n今晚抬头看见苍白眼眸，风很轻。';
  ta.oninput();
  ta.onblur();
  assert.ok(modal.querySelector('[data-aw-mb-nav="next"]'), 'Page-turn next ear rendered directly inside book');
  modal.querySelector('[data-aw-mb-nav="next"]').onclick({ stopPropagation() {} });
  assert.strictEqual(mbCtrl.MB.spreadIdx, 1, 'Flips forward smoothly to next spread');
  modal.querySelector('[data-aw-mb-nav="prev"]').onclick({ stopPropagation() {} });
  assert.strictEqual(mbCtrl.MB.spreadIdx, 0, 'Flips backward smoothly to previous spread');
  assert.ok(modal.querySelector('textarea[data-aw-mb-name="夜之眼"]').value.includes('今晚抬头看见苍白眼眸'), 'Written note persists across page turns');

  // Disable module -> hides UI without losing a single character, then re-enable
  memoEnabled = false;
  mbCtrl.refresh();
  assert.strictEqual(chatBtn.style.display, 'none', 'Disabling module hides chat button');
  assert.strictEqual(modal.style.display, 'none', 'Disabling module closes book cleanly');
  memoEnabled = true;
  mbCtrl.refresh();
  assert.strictEqual(chatBtn.style.display, 'flex', 'Re-enabling restores magic-wand menu entry');
  chatBtn.onclick({ stopPropagation() {} });
  const savedMemo = loadMemoBook(host);
  assert.ok(savedMemo.entries['夜之眼'].note.includes('今晚抬头看见苍白眼眸，风很轻。'), 'Disabling and re-enabling module NEVER loses diary notes');

  // Archive Extract / Cross-save Sync: open corner tools -> archive spread
  modal.querySelector('[data-aw-mb-act="toggle-panel"]').onclick({ stopPropagation() {} });
  modal.querySelector('[data-aw-mb-act="toggle-archive"]').onclick({ stopPropagation() {} });
  const fnameInp = modal.querySelector('[data-aw-mb-fname="1"]');
  assert.strictEqual(fnameInp && fnameInp.value, '维奥莱塔旅途存档的天象日记.txt', 'Default filename uses active save label');
  const exportedStr = modal.querySelector('[data-aw-mb-exp="1"]').value;
  assert.ok(exportedStr.includes('《维奥莱塔旅途存档的天象日记》') && exportedStr.includes('莉娅（看着天顶的苍白眼眸悄悄许愿）') && exportedStr.includes('ASTARIA_DIARY_SYNC_V1'), 'Readable export includes human-friendly diary text + lossless sync payload');

  const freshChatVars = {};
  const freshHost = { getVariables: () => freshChatVars, insertOrAssignVariables: (p) => Object.assign(freshChatVars, p) };
  const impRes = importMemoDiaryText(freshHost, exportedStr, { unlocked: {} });
  assert.ok(impRes.imported >= 3, 'Cross-save import loads all previous memories into blank new chat');
  const importedBook = loadMemoBook(freshHost, { unlocked: {} });
  assert.ok(importedBook.entries['夜之眼'].note.includes('今晚抬头看见苍白眼眸') && importedBook.entries['夜之眼'].crossSave === true, 'New blank chat preserves memories & companions tagged as 跨档回忆');

  // Verify zero token pollution in <weather_current>
  const promptOut = buildPromptText(snap);
  assert.ok(!promptOut.includes('今晚抬头看见苍白眼眸'), 'Memo diary notes add ZERO AI prompt tokens');
  mbCtrl.destroy();
});

test('v1.3.1: Pure Physical Book, Icon-Only Stickers, Handwritten Notes & Meme Images, Rotate/Resize Handles, Partitions, and Zero-False-Positive Codex Sync', () => {
  const lsStore = {};
  const vars = {};
  const host = {
    localStorage: {
      getItem: k => (Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null),
      setItem: (k, v) => { lsStore[k] = String(v); }
    },
    getVariables: () => vars,
    insertOrAssignVariables: (p) => Object.assign(vars, p)
  };
  const cat = parseLoreEntries([
    { comment: '[DLC][天气][夜之眼]', enabled: true, content: '星穹天象-夜之眼:\n  景象: 苍白渊瞳注视大地。' },
    { comment: '[DLC][天气][天帷大彗]', enabled: true, content: '星穹天象-天帷大彗:\n  景象: 盛大彗星掠过星海。' }
  ]);
  const snap = {
    time: { era: '复兴', year: 488, month: 3, day: 12, periodId: 'noon', periodLabel: '午', season: '初春', monthName: '风信之月', weekday: '星期一', hour: 12, minute: 0 },
    location: { raw: '帝国腹地', regionId: 'augustium', isOutdoor: true, sanctuary: null },
    celestial: { cometDaylight: false, cometPeak: false, blueMoon: {}, silverMoon: {}, meteorPeak: false, skyClockWindow: false, eternalNight: false },
    currentRegion: { name: '奥古斯提姆帝国腹地', shortName: '帝国腹地', base: { label: '晴空', kind: 'clear' }, tempLabel: '温和', moistLabel: '干爽', special: { name: '夜之眼', summary: '苍白渊瞳' } },
    localSurprise: null
  };
  recordCodexFromSnapshot(host, snap, { aiTexts: ['夜之眼升空。'], loreCatalog: cat });

  function mkEl(tag, doc) {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(), nodeType: 1, isConnected: true, id: '', className: '',
      attributes: {}, style: { setProperty(k, v) { this[k] = String(v); } }, children: [], parentElement: null,
      ownerDocument: doc, _html: '', _val: '', _listeners: {},
      setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v); },
      getAttribute(k) { return this.attributes[k] !== undefined ? this.attributes[k] : null; },
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      remove() { this.isConnected = false; },
      addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(x => x !== fn); },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const res = [];
        const parts = sel.split(',').map(s => s.trim());
        const walk = n => {
          for (const ch of n.children || []) {
            for (const p of parts) {
              if (p.startsWith('#') && ch.id === p.slice(1)) res.push(ch);
              else if (p.includes('[') && p.endsWith(']')) {
                const inn = p.slice(p.indexOf('[') + 1, -1), eq = inn.indexOf('=');
                if (eq > 0) {
                  const a = inn.slice(0, eq).trim(), v = inn.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
                  if (ch.attributes[a] === v) res.push(ch);
                } else if (ch.attributes[inn] !== undefined) res.push(ch);
              }
            }
            walk(ch);
          }
        };
        walk(this);
        return res;
      }
    };
    Object.defineProperty(el, 'value', { get() { return this._val; }, set(v) { this._val = String(v); } });
    Object.defineProperty(el, 'innerHTML', {
      get() { return this._html; },
      set(v) {
        this._html = String(v);
        this.children = [];
        const openRe = /<(div|button|textarea|input|span|label)\b([^>]*)>/gi;
        let m;
        while ((m = openRe.exec(this._html)) !== null) {
          const ch = mkEl(m[1], doc);
          const attrs = m[2] || '';
          const cm = /\bclass="([^"]*)"/.exec(attrs);
          if (cm) ch.setAttribute('class', cm[1]);
          const vm = /\bvalue="([^"]*)"/.exec(attrs);
          if (vm) ch.value = vm[1];
          const dmRe = /\b(data-aw-[a-z-]+)="([^"]*)"/g;
          let dm;
          while ((dm = dmRe.exec(attrs)) !== null) ch.setAttribute(dm[1], dm[2]);
          if (m[1].toLowerCase() === 'textarea') {
            const after = this._html.slice(openRe.lastIndex);
            const endIdx = after.indexOf('</textarea>');
            if (endIdx >= 0) ch.value = after.slice(0, endIdx);
          }
          this.appendChild(ch);
        }
      }
    });
    return el;
  }

  const doc = {
    createElement(t) { return mkEl(t, doc); },
    getElementById(id) { return this.documentElement.querySelector('#' + id); },
    querySelector(s) { return this.documentElement.querySelector(s); },
    querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
  };
  doc.defaultView = { innerWidth: 1024, innerHeight: 768 };
  doc.documentElement = mkEl('html', doc);
  doc.head = mkEl('head', doc);
  doc.body = mkEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const mbHost2 = Object.assign({ document: doc }, host);
  let codexNotifyCount = 0;
  const ctrl = createMemoBookController(mbHost2, {
    api: { codex: { memo: createRunTestMemoApi(mbHost2) } },
    getCatalog: () => cat,
    getCodex: () => memoStorageLoadCodex(mbHost2),
    getSnapshot: () => snap,
    getSaveLabel: () => '吟游诗人艾琳',
    getEnabled: () => true,
    onCodexChanged: () => { codexNotifyCount += 1; }
  });
  assert.strictEqual(Object.keys(MB_FONTS).length, 5, 'Offers 5 distinct selectable reading/writing fonts');
  assert.strictEqual(Object.keys(MB_TEXTURES).length, 4, 'Offers 4 paper textures including rough parchment and eye-care cream');
  assert.ok(MB_STICKER_PACKS.wiki.items.length >= 10 && MB_STICKER_PACKS.mood.items.some(i => i.label === '开心') && MB_STICKER_PACKS.mood.items.some(i => i.label === '悲伤'), 'Sticker packs include Wiki + full Mood emotions');

  ctrl.openBook();
  const modal = doc.getElementById('__aw_memo_book__');
  // Pure book default: floating panel starts auto-hidden (zero top/bottom workbench bars)
  assert.strictEqual(modal.querySelector('[data-aw-mb-panel]'), null, 'Opens as pure hardcover book with utility panel hidden by default');
  assert.strictEqual(modal.querySelector('[data-aw-mb-act="next-spread"]'), null, 'Removes redundant outer bottom toolbar controls');

  // Open corner utility panel, switch font to kaiti and paper texture to night_ink & verify persistence
  modal.querySelector('[data-aw-mb-act="toggle-panel"]').onclick({ stopPropagation() {} });
  modal.querySelector('[data-aw-mb-act="tab-style"]').onclick({ stopPropagation() {} });
  stepMemoAppearance(modal, 'font', 1);
  stepMemoAppearance(modal, 'texture', -1);
  assert.ok(modal.style['--aw-mb-font'].includes('KaiTi') && modal.innerHTML.includes('aw-mb-tex--night_ink'), 'Applies selected font and paper texture to active page');
  const savedPrefs = JSON.parse(lsStore['__astaria_weather_mb_prefs__']);
  assert.strictEqual(savedPrefs.pageStyles['夜之眼'].fontId, 'kaiti');
  assert.strictEqual(savedPrefs.pageStyles['夜之眼'].textureId, 'night_ink');

  // Open sticker pack (icon-only buttons), add mood emoji, custom long handwritten note + custom image meme sticker
  modal.querySelector('[data-aw-mb-act="tab-stickers"]').onclick({ stopPropagation() {} });
  assert.ok(modal.innerHTML.includes('data-aw-mb-addstk="✦:彗星"') && !modal.innerHTML.includes('☄️'), 'Sticker buttons display monochrome SVG icons without colorful emoji');
  modal.querySelector('[data-aw-mb-stkcat="mood"]').onclick({ stopPropagation() {} });
  modal.querySelector('[data-aw-mb-addstk="✦:开心"]').onclick({ stopPropagation() {} });

  // Custom handwritten text note ("和大家旅行好开心！") with crimson ink color
  modal.querySelector('[data-aw-mb-txtcol="#9e2f2b"]').onclick({ stopPropagation() {} });
  const customInp = modal.querySelector('[data-aw-mb-customemoji]');
  customInp.value = '和大家旅行好开心！';
  modal.querySelector('[data-aw-mb-act="add-custom-emoji"]').onclick({ stopPropagation() {} });

  // Custom pasted image meme URL ("https://example.com/meme.webp") -> kind: 'image'
  const customInp2 = modal.querySelector('[data-aw-mb-customemoji]');
  customInp2.value = 'https://example.com/meme.webp';
  modal.querySelector('[data-aw-mb-act="add-custom-emoji"]').onclick({ stopPropagation() {} });

  let memoNow = loadMemoBook(host);
  assert.strictEqual(memoNow.stickers.length, 3, 'Saves emoji + long handwritten text note + meme image sticker in VAR_MEMO');
  assert.strictEqual(memoNow.stickers[1].kind, 'text');
  assert.strictEqual(memoNow.stickers[1].emoji, '和大家旅行好开心！');
  assert.strictEqual(memoNow.stickers[1].color, '#9e2f2b');
  assert.strictEqual(memoNow.stickers[2].kind, 'image');
  assert.strictEqual(memoNow.stickers[2].src, 'https://example.com/meme.webp');

  // Intuitive selection frame exposes free-rotate knob + corner resize grip + single X remove button (no +/-/↻ buttons)
  const firstStkId = memoNow.stickers[0].id;
  ctrl.MB.selectedStickerId = firstStkId;
  ctrl.refresh();
  assert.ok(modal.querySelector(`[data-aw-mb-stkrot="${firstStkId}"]`) && modal.querySelector(`[data-aw-mb-stksize="${firstStkId}"]`) && modal.querySelector(`[data-aw-mb-stkdel="${firstStkId}"]`), 'Selected sticker exposes free rotate knob, diagonal resize grip & single X remove button');
  assert.strictEqual(modal.querySelector(`[data-aw-mb-stkact="bigger:${firstStkId}"]`), null, 'Removes clunky +/-/↻ buttons');

  // Verify upside-down (-180..180) rotation persists in memo storage
  upsertMemoSticker(host, Object.assign({}, memoNow.stickers[0], { rot: -165, size: 42 }));
  memoNow = loadMemoBook(host);
  assert.strictEqual(memoNow.stickers[0].rot, -165, 'Supports full upside-down rotation (-180..180)');
  assert.strictEqual(memoNow.stickers[0].size, 42, 'Persists custom sticker size cleanly');

  // Pin 夜之眼 & export archive (contains text notes, meme image stickers & pinned state)
  toggleMemoPin(host, '夜之眼');
  memoNow = loadMemoBook(host);
  assert.strictEqual(memoNow.entries['夜之眼'].pinned, true, 'Pins 夜之眼 to favorite section');
  const exported = exportMemoDiaryText(memoNow, '吟游诗人艾琳');
  assert.ok(exported.includes('[置顶]') && exported.includes('贴纸印记') && exported.includes('[贴纸:开心]') && !exported.includes('😊') && exported.includes('[贴图:') && exported.includes('和大家旅行好开心！'), 'Exported diary carries plain pinned and sticker labels, plus text notes');

  // New save (where only 天帷大彗 was seen naturally; 夜之眼 has never been seen here!)
  const newVars = {};
  const newHost = { getVariables: () => newVars, insertOrAssignVariables: (p) => Object.assign(newVars, p) };
  const newSnap = Object.assign({}, snap, {
    currentRegion: { name: '奥古斯提姆帝国腹地', shortName: '帝国腹地', base: { label: '晴空', kind: 'clear' }, tempLabel: '温和', moistLabel: '干爽', special: null }
  });
  recordCodexFromSnapshot(newHost, newSnap, { aiTexts: ['<gametxt>『天帷大彗』掠过。</gametxt>'], loreCatalog: cat });
  const importedRes = importMemoDiaryText(newHost, exported, memoStorageLoadCodex(newHost), { syncCodex: false });
  assert.strictEqual(importedRes.groupName, '《吟游诗人艾琳的旅程》', 'Auto-assigns imported entries to archive-named partition');
  assert.strictEqual(importedRes.importedStickers, 3, 'Cross-save import transfers emoji, handwritten text & image stickers without loss');

  // Re-importing same archive does NOT duplicate stickers
  const dupRes = importMemoDiaryText(newHost, exported, memoStorageLoadCodex(newHost), { syncCodex: false });
  assert.strictEqual(dupRes.importedStickers, 0, 'Duplicate sticker protection prevents cloning on re-import');

  // Rename partition inline (e.g. to user-requested custom journey title)
  renameMemoGroup(newHost, importedRes.groupId, '《我的吟游诗人艾琳的旅程》');
  const afterRename = loadMemoBook(newHost);
  assert.strictEqual(afterRename.groups[importedRes.groupId].name, '《我的吟游诗人艾琳的旅程》', 'Custom partition rename persists cleanly');

  // Reversible Codex sync check
  assert.strictEqual(Boolean(memoStorageLoadCodex(newHost).unlocked['夜之眼']), false, 'With syncCodex=false, imported 夜之眼 keeps ??? mystery in new save');
  applyMemoCodexSync(newHost, true);
  assert.strictEqual(memoStorageLoadCodex(newHost).unlocked['夜之眼']?.syncedFromMemo, true, 'With syncCodex=true, Codex lights up 夜之眼 from MemoBook');
  applyMemoCodexSync(newHost, false);
  const finalCodex = memoStorageLoadCodex(newHost);
  assert.strictEqual(Boolean(finalCodex.unlocked['夜之眼']), false, 'Turning syncCodex back OFF restores ??? mystery for memo-only entries');
  assert.ok(finalCodex.unlocked['天帷大彗'] && !finalCodex.unlocked['天帷大彗'].syncedFromMemo, 'Turning syncCodex OFF preserves genuinely witnessed chat unlocks');

  // Toggling corner panel back closes utility drawer cleanly, leaving pure book + frontispiece Codex sync button
  modal.querySelector('[data-aw-mb-act="toggle-panel"]').onclick({ stopPropagation() {} });
  assert.strictEqual(modal.querySelector('[data-aw-mb-panel]'), null, 'Closing corner panel hides floating utilities back to pure physical book');
  modal.querySelector('[data-aw-mb-act="toggle-codex-sync"]').onclick({ stopPropagation() {} });
  assert.strictEqual(codexNotifyCount, 1, 'Toggling Codex sync in UI notifies Map & TextFloat to refresh');

  // Click single X handle deletes sticker cleanly
  modal.querySelector(`[data-aw-mb-stkdel="${firstStkId}"]`).onclick({ stopPropagation() {} });
  assert.strictEqual(loadMemoBook(host).stickers.length, 2, 'Clicking single X remove handle deletes sticker cleanly');

  // Verify tight selection wrap around text sticker (uses .aw-mb-stk-txt & no whitespace padding between handles and text)
  const txtStk = loadMemoBook(host).stickers[0];
  ctrl.MB.selectedStickerId = txtStk.id;
  ctrl.refresh();
  assert.ok(modal.innerHTML.includes('<span class="aw-mb-stk-txt">和大家旅行好开心！</span>') && !modal.innerHTML.includes('↘</span>\n'), 'Text sticker box tightly wraps text inside .aw-mb-stk-txt with zero phantom handle newlines');

  // Verify Favorite Meme Library: Ctrl+V/URL paste does NOT enter favs, while uploaded Fav Meme stays globally across saves!
  assert.strictEqual(loadFavoriteMemes(host).length, 0, 'Pasted URL image remains ephemeral and does NOT pollute favorite meme pack');
  const favAdded = addFavoriteMeme(host, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB', '奶龙笑');
  assert.ok(favAdded && loadFavoriteMemes(host).length === 1, 'Uploaded favorite meme persists in global localStorage');

  // Clicking ❤️ 常用表情 tab shows uploaded meme cleanly and exports cleanly without base64 bloat when includeImages=false
  upsertMemoSticker(host, { kind: 'image', favId: favAdded.id, label: '奶龙笑', target: '__index__', xPct: 40, yPct: 40 });
  const cleanExport = exportMemoDiaryText(loadMemoBook(host), '吟游诗人艾琳', { host, includeImages: false });
  assert.ok(!cleanExport.includes('iVBORw0KGgo'), 'Same-device export omits bulky base64 gibberish when includeImages=false while keeping favId');
  const portableExport = exportMemoDiaryText(loadMemoBook(host), '吟游诗人艾琳', { host, includeImages: true });
  assert.ok(portableExport.includes('iVBORw0KGgo'), 'Portable export embeds base64 cleanly when includeImages=true');

  // Global Anti-Corruption Vault: even if current chat variables are wiped out (crash/corrupt save), new chat recovers from localStorage vault!
  saveMemoVaultSnapshot(host, '爆档前最后保存', loadMemoBook(host));
  const wipedChatVars = {};
  const recoveryHost = {
    localStorage: host.localStorage,
    getVariables: () => wipedChatVars,
    insertOrAssignVariables: (p) => Object.assign(wipedChatVars, p)
  };
  const vaults = listMemoVaultSnapshots(recoveryHost);
  assert.ok(vaults.length >= 1 && vaults[0].saveLabel === '爆档前最后保存', 'Global vault preserves backups even after chat variables are destroyed');
  const recovered = importMemoDiaryText(recoveryHost, vaults[0].data, memoStorageLoadCodex(recoveryHost), { syncCodex: false });
  assert.ok(recovered.memoBook.entries['夜之眼'].pinned === true && recovered.memoBook.stickers.some(s => s.favId === favAdded.id), 'One-click vault recovery restores notes, pins & favorite meme stickers');
  removeFavoriteMeme(recoveryHost, favAdded.id);
  assert.strictEqual(loadFavoriteMemes(recoveryHost).length, 0, 'Removes favorite meme cleanly from global pack');
  ctrl.destroy();
});

test('Travelogue Page Handoff to Story Characters (Text silent injection + Canvas snapshot attachment + one-shot clear)', async () => {
  const vars = {};
  const lsMap = {};
  const host = {
    localStorage: {
      getItem: k => (Object.prototype.hasOwnProperty.call(lsMap, k) ? lsMap[k] : null),
      setItem: (k, v) => { lsMap[k] = String(v); },
      removeItem: k => { delete lsMap[k]; }
    },
    getVariables: () => Object.assign({}, vars),
    insertOrAssignVariables: (p) => Object.assign(vars, p)
  };
  const cat = parseLoreEntries([
    { comment: '[DLC][天气][不落黄昏]', enabled: true, content: '尊位天象-不落黄昏:\n  地域: 帝国腹地\n  景象: 暮色永驻。' }
  ]);
  const snap = computeWorldWeather({
    worldTime: '复兴纪元488年-6月-2日-星期一-12:00',
    worldLocation: '帝国腹地',
    loreCatalog: cat
  });

  // 1. Bridge state + buildPromptText for both modes & one-shot clearing
  assert.strictEqual(loadMemoShare(host), null, 'No active memo share initially');
  setMemoShare(host, {
    mode: 'text',
    name: '不落黄昏',
    firstAt: '复兴纪元488年3月12日 [晨]',
    region: '帝国腹地',
    groupName: '我的吟游诗人艾琳',
    crossSave: true,
    noteText: '和艾琳在东门城墙看暗金暮光，她说总有一天还要再来一次。'
  });
  const activeTxt = loadMemoShare(host);
  assert.ok(activeTxt && activeTxt.mode === 'text' && activeTxt.name === '不落黄昏', 'setMemoShare arms one-shot text handoff cleanly');

  const promptTextMode = buildPromptText(snap, { memoShare: activeTxt });
  assert.ok(
    promptTextMode.includes('<memo_page_shown>') &&
    promptTextMode.includes('跨越过往存档带来的珍贵回忆') &&
    promptTextMode.includes('我的吟游诗人艾琳') &&
    promptTextMode.includes('和艾琳在东门城墙看暗金暮光') &&
    promptTextMode.includes('</memo_page_shown>'),
    'buildPromptText embeds <memo_page_shown> silently in text mode with cross-save origin'
  );

  setMemoShare(host, {
    mode: 'image',
    name: '不落黄昏',
    firstAt: '复兴纪元488年3月12日 [晨]',
    region: '帝国腹地',
    groupName: '',
    crossSave: false,
    noteText: '即使贴纸挡住了这一行字，文字原文依然会完整传给角色。'
  });
  const promptImgMode = buildPromptText(snap, { memoShare: loadMemoShare(host) });
  assert.ok(
    promptImgMode.includes('随附图片') &&
    promptImgMode.includes('不落黄昏') &&
    promptImgMode.includes('防贴纸/表情包遮挡补充核对') &&
    promptImgMode.includes('即使贴纸挡住了这一行字'),
    'Image mode prompt pairs visual screenshot cue with full note text so stickers never hide text from AI'
  );

  clearMemoShare(host);
  assert.strictEqual(loadMemoShare(host), null, 'clearMemoShare disarms handoff after message received');
  assert.ok(!buildPromptText(snap, { memoShare: loadMemoShare(host) }).includes('<memo_page_shown>'), 'Zero tokens injected once cleared');

  // 2. MemoBook UI: share menu, reminder hint, text mode arm + cancel, and Canvas snapshot + #file_form_input attachment
  const { JSDOM_NONE } = { JSDOM_NONE: null };
  void JSDOM_NONE;
  const mockDocs = (() => {
    function matchSelector(node, sel) {
      if (!node || !node.tagName) return false;
      const parts = sel.split(',').map(x => x.trim()).filter(Boolean);
      return parts.some(p => {
        if (p.startsWith('#')) return node.id === p.slice(1);
        const attrMatch = p.match(/^([a-z0-9]*)?\[([^\]=]+)(?:="([^"]*)")?\]$/i);
        if (attrMatch) {
          const [, tg, k, v] = attrMatch;
          if (tg && node.tagName !== tg.toUpperCase()) return false;
          const got = node.getAttribute(k);
          return v !== undefined ? got === v : got !== null;
        }
        return false;
      });
    }
    function mkEl(tag, docRef) {
      const attrs = {};
      const children = [];
      let _html = '';
      let _val = '';
      const clsSet = new Set();
      const el = {
        tagName: tag.toUpperCase(),
        children,
        style: { setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; }, display: '' },
        attributes: attrs,
        isConnected: true,
        textContent: '',
        parentElement: null,
        get id() { return attrs.id || ''; },
        set id(v) { attrs.id = String(v); },
        get value() { return _val; },
        set value(v) { _val = String(v == null ? '' : v); },
        classList: {
          add: (...a) => a.forEach(x => clsSet.add(x)),
          remove: (...a) => a.forEach(x => clsSet.delete(x)),
          contains: x => clsSet.has(x)
        },
        setAttribute(k, v) { attrs[k] = String(v); if (k === 'class') String(v).split(/\s+/).forEach(x => x && clsSet.add(x)); },
        getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
        appendChild(ch) { ch.parentElement = this; children.push(ch); return ch; },
        remove() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent(ev) { this._lastEvent = ev; return true; },
        focus() {},
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
        querySelectorAll(sel) {
          const out = [];
          const walk = n => {
            for (const c of n.children) {
              if (matchSelector(c, sel)) out.push(c);
              walk(c);
            }
          };
          walk(this);
          return out;
        }
      };
      if (tag === 'canvas') {
        el.width = 0;
        el.height = 0;
        el.getContext = () => ({
          fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'top', globalAlpha: 1,
          fillRect() {}, strokeRect() {}, setLineDash() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
          save() {}, restore() {}, translate() {}, rotate() {}, drawImage() {},
          measureText(s) { return { width: String(s || '').length * 18 }; },
          fillText() {}
        });
        el.toBlob = cb => cb(new Blob(['PNGDATA'], { type: 'image/png' }));
      }
      Object.defineProperty(el, 'innerHTML', {
        get() { return _html; },
        set(val) {
          _html = String(val);
          children.length = 0;
          const re = /<(button|textarea|input|span|div)\b([^>]*)>/gi;
          let m;
          while ((m = re.exec(_html))) {
            const tg = m[1].toLowerCase();
            const ch = mkEl(tg, docRef);
            const attrStr = m[2];
            const are = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
            let am;
            while ((am = are.exec(attrStr))) ch.setAttribute(am[1], am[2]);
            ch.hidden = /(?:^|\s)hidden(?=\s|$)/.test(attrStr);
            if (tg === 'textarea') {
              const after = _html.slice(re.lastIndex);
              const endIdx = after.indexOf('</textarea>');
              if (endIdx >= 0) ch.value = after.slice(0, endIdx);
            }
            this.appendChild(ch);
          }
        }
      });
      return el;
    }
    function FakeFile(parts, name, o) { this.name = name; this.type = (o && o.type) || ''; this.parts = parts; }
    function FakeDataTransfer() {
      const list = [];
      this.items = { add(f) { list.push(f); } };
      this.files = list;
    }
    function FakeEvent(type, init) { this.type = type; Object.assign(this, init || {}); }
    const doc = {
      createElement(t) { return mkEl(t, doc); },
      getElementById(id) { return this.documentElement.querySelector('#' + id); },
      querySelector(s) { return this.documentElement.querySelector(s); },
      querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
    };
    doc.defaultView = { innerWidth: 1024, innerHeight: 768, File: FakeFile, DataTransfer: FakeDataTransfer, Event: FakeEvent };
    doc.documentElement = mkEl('html', doc);
    doc.head = mkEl('head', doc);
    doc.body = mkEl('body', doc);
    const extMenu = mkEl('div', doc); extMenu.setAttribute('id', 'extensionsMenu');
    const fileInp = mkEl('input', doc); fileInp.setAttribute('id', 'file_form_input');
    doc.body.appendChild(extMenu);
    doc.body.appendChild(fileInp);
    doc.documentElement.appendChild(doc.head);
    doc.documentElement.appendChild(doc.body);
    return { doc, fileInp };
  })();

  let shareChangedCount = 0;
  const ctrl = createMemoBookController(Object.assign({ document: mockDocs.doc }, host), {
    api: { codex: { memo: createRunTestMemoApi(Object.assign({ document: mockDocs.doc }, host)) } },
    getCatalog: () => cat,
    getCodex: () => ({ unlocked: { 不落黄昏: { name: '不落黄昏', firstAt: '复兴纪元488年3月12日 [晨]' } } }),
    getSnapshot: () => snap,
    getEnabled: () => true,
    onMemoShareChanged: () => { shareChangedCount += 1; }
  });
  ctrl.start();
  ctrl.openBook('不落黄昏');
  const modal = mockDocs.doc.getElementById('__aw_memo_book__');
  const ta = modal.querySelector('textarea[data-aw-mb-name="不落黄昏"]');
  ta.value = '在荒原边看见漫长而不落的黄昏。';
  ta._awDirty = true;

  // Verify CSS floats .aw-mb-share-box strictly above .aw-mb-sticker-layer (z-index:25 > 6) and shows live word/token count
  const cssEl = mockDocs.doc.getElementById('__astaria_memo_book_css__');
  assert.ok(cssEl && cssEl.textContent.includes('.aw-mb-share-box {\n      position: relative; z-index: 25;'), 'Share popover z-index=25 cleanly renders above sticker layer (z-index=6)');

  // Open inline handoff choice menu & check live char/token estimate + story reminder
  const menuBtn = modal.querySelector('[data-aw-mb-sharemenu="不落黄昏"]');
  assert.ok(menuBtn, 'Page tools render 📨 递给角色看 action');
  menuBtn.onclick({ stopPropagation() {} });
  assert.ok(modal.innerHTML.includes('记得在故事里铺垫一下翻开手账递过去哦~'), 'Handoff box renders friendly story-cue parenthetical hint');
  assert.ok(/15\s*字\s*·\s*约\d+\s*Tokens/.test(modal.innerHTML), 'Handoff menu dynamically calculates character count and estimated Tokens for current note');

  // Click Pure Text mode -> flushes unsaved textarea, arms VAR_MEMO_SHARE, shows sticky toast + chat-bar armed badge
  modal.querySelector('[data-aw-mb-sharetext="不落黄昏"]').onclick({ stopPropagation() {} });
  assert.strictEqual(shareChangedCount, 1, 'Arming text handoff triggers onMemoShareChanged bridge sync');
  const savedShare = loadMemoShare(host);
  assert.ok(savedShare && savedShare.mode === 'text' && savedShare.noteText.includes('漫长而不落的黄昏'), 'Pure text handoff flushes active textarea edits into VAR_MEMO_SHARE');
  assert.ok(modal.querySelector('[data-aw-mb-sharestatus="不落黄昏"]') && modal.innerHTML.includes('✓ 已启用'), 'Armed status badge persists clearly inside book');
  const toastEl = mockDocs.doc.getElementById('__aw_memo_toast__');
  assert.ok(toastEl && toastEl.style.display === 'flex' && toastEl.querySelector('[data-aw-mt-cancel]') && toastEl.querySelector('[data-aw-mt-drag]'), 'Sticky draggable share reminder displays with 取消启用 button');
  assert.strictEqual(ctrl.MB.toastTimer, null, 'Share reminder does NOT auto-expire while handoff is armed');

  // Closing floating toast with X ONLY hides toast, leaving VAR_MEMO_SHARE & chat button armed badge intact!
  toastEl.querySelector('[data-aw-mt-close]').onclick({ stopPropagation() {} });
  assert.strictEqual(toastEl.style.display, 'none', 'Clicking X hides floating reminder window');
  assert.ok(loadMemoShare(host) && loadMemoShare(host).active === true, 'Closing reminder with X does NOT disarm active share');
  const chatBtnEl = mockDocs.doc.getElementById('__aw_chat_memo_btn__');
  assert.strictEqual(chatBtnEl.getAttribute('data-aw-state'), 'armed', 'Extension menu entry keeps armed state even when floating box is closed');
  assert.ok(chatBtnEl.classList.contains('aw-ext-memo-item--armed'), 'Extension menu entry carries armed CSS class');

  // Clicking 取消启用 inside book disarms cleanly & removes chat badge
  modal.querySelector('[data-aw-mb-sharecancel="不落黄昏"]').onclick({ stopPropagation() {} });
  assert.strictEqual(loadMemoShare(host), null, 'Clicking 取消启用 disarms pending handoff');
  assert.strictEqual(shareChangedCount, 2, 'Cancelling handoff triggers bridge re-sync');
  assert.strictEqual(chatBtnEl.getAttribute('data-aw-state'), 'idle', 'Chat button returns to idle state after cancel');

  // Trigger Snapshot Image+Text mode -> renders Canvas PNG, injects into #file_form_input, carries noteText as anti-occlusion backup, shows sticky toast with 取消启用
  modal.querySelector('[data-aw-mb-sharemenu="不落黄昏"]').onclick({ stopPropagation() {} });
  modal.querySelector('[data-aw-mb-shareimg="不落黄昏"]').onclick({ stopPropagation() {} });
  await new Promise(r => setTimeout(r, 30));
  const imgShare = loadMemoShare(host);
  assert.ok(imgShare && imgShare.mode === 'image' && imgShare.name === '不落黄昏' && imgShare.noteText.includes('漫长而不落的黄昏'), 'Image mode carries noteText alongside Canvas PNG so covered text stays readable');
  assert.ok(mockDocs.fileInp.files && mockDocs.fileInp.files.length === 1 && mockDocs.fileInp._lastEvent && mockDocs.fileInp._lastEvent.type === 'change', 'Canvas snapshot auto-attaches PNG to SillyTavern #file_form_input');
  assert.strictEqual(ctrl.MB.open, false, 'Book gently closes after snapshot attachment so chat input thumbnail is ready');
  assert.strictEqual(toastEl.style.display, 'flex', 'Snapshot mode shows sticky draggable toast');

  // Clicking 取消启用 directly on floating toast beside 回手账 disarms VAR_MEMO_SHARE and hides toast
  toastEl.querySelector('[data-aw-mt-cancel]').onclick({ stopPropagation() {} });
  assert.strictEqual(loadMemoShare(host), null, 'Clicking 取消启用 on floating toast disarms VAR_MEMO_SHARE completely');
  assert.strictEqual(toastEl.style.display, 'none', 'Floating toast hides cleanly after 取消启用');

  // Verify font size scaling, blank/grid/dots rulings, custom font/bg persistence & unconstrained horizontal/vertical sticker box + instant recolor
  assert.ok(MB_RULINGS.blank && MB_RULINGS.dashed && MB_RULINGS.grid && MB_RULINGS.dots && MB_RULINGS.solid, 'Exports all 5 official paper ruling formats including blank & dashed');
  ctrl.openBook('不落黄昏');
  modal.querySelector('[data-aw-mb-act="toggle-panel"]').onclick({ stopPropagation() {} });
  modal.querySelector('[data-aw-mb-act="tab-style"]').onclick({ stopPropagation() {} });
  const rowHtml = modal.innerHTML.match(/<div[^>]+data-aw-mb-style-row="1"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(rowHtml, 'All primary appearance controls share one row');
  for (const key of ['scope', 'font', 'size', 'ruling', 'texture']) {
    assert.match(rowHtml[1], new RegExp(`data-aw-mb-style-step="${key}:-1"[^>]*>‹<[\\s\\S]*?data-aw-mb-style-step="${key}:1"[^>]*>›<`), `${key} has both arrows in the same row`);
  }
  assert.match(rowHtml[1], /toggle-style-import[\s\S]*style-apply-all/);
  assert.doesNotMatch(rowHtml[1], /<input\b|data-aw-mb-fspreset=/);
  assert.match(cssEl.textContent, /\.aw-mb-style-row\s*\{[^}]*flex-wrap:\s*nowrap[^}]*overflow-x:\s*auto/, 'Appearance row scrolls instead of wrapping on narrow screens');
  assert.match(cssEl.textContent, /\.aw-mb-style-import\[hidden\]\s*\{\s*display:\s*none/);

  stepMemoAppearance(modal, 'font', 1);
  assert.match(modal.style['--aw-mb-font'], /KaiTi/);
  stepMemoAppearance(modal, 'font', -1);
  assert.match(modal.style['--aw-mb-font'], /Songti/);
  stepMemoAppearance(modal, 'texture', -1);
  assert.match(modal.innerHTML, /aw-mb-tex--night_ink/);
  stepMemoAppearance(modal, 'texture', 1);
  assert.doesNotMatch(modal.innerHTML, /aw-mb-tex--night_ink/);
  stepMemoAppearance(modal, 'size', 1, 6);
  stepMemoAppearance(modal, 'size', -1);
  assert.strictEqual(modal.style['--aw-mb-font-size'], '19px', 'Both size arrows update the reading font size');
  assert.strictEqual(modal.style['--aw-mb-line-h'], '38px', 'Scales lined paper SVG height proportionally (38px) with font size');
  stepMemoAppearance(modal, 'ruling', 1);
  assert.strictEqual(modal.style['--aw-mb-line-bg'], 'none', 'Switching to 空白纸页 removes ruling lines cleanly');
  stepMemoAppearance(modal, 'ruling', -1, 3);
  assert.ok(modal.style['--aw-mb-line-bg'].includes('%3Cpath'), 'Switching to 方格手账 renders aligned SVG grid');

  const importDrawer = modal.querySelector('[data-aw-mb-style-import]');
  const importBtn = modal.querySelector('[data-aw-mb-act="toggle-style-import"]');
  assert.strictEqual(importDrawer.hidden, true, 'Long import controls are hidden by default');
  assert.strictEqual(importBtn.getAttribute('aria-expanded'), 'false');
  importBtn.onclick();
  assert.strictEqual(importDrawer.hidden, false, 'Import button reveals secondary controls');
  assert.strictEqual(importBtn.getAttribute('aria-expanded'), 'true');
  importBtn.onclick();
  assert.strictEqual(importDrawer.hidden, true, 'Import button collapses secondary controls again');
  importBtn.onclick();
  const cfontInp = modal.querySelector('[data-aw-mb-cfont-inp]');
  cfontInp.value = '霞鹜文楷';
  modal.querySelector('[data-aw-mb-act="apply-cfont"]').onclick({ stopPropagation() {} });
  assert.ok(modal.style['--aw-mb-font'].includes('霞鹜文楷'), 'Applies imported custom font name cleanly');

  const cbgInp = modal.querySelector('[data-aw-mb-cbg-inp]');
  cbgInp.value = 'https://example.com/custom-paper.png';
  modal.querySelector('[data-aw-mb-act="apply-cbg"]').onclick({ stopPropagation() {} });
  const pageOv = ctrl.MB.pageStyles['不落黄昏'] || {};
  assert.strictEqual(pageOv.customBgSrc, 'https://example.com/custom-paper.png', 'Persists imported custom background image URL on current page');
  const savedPrefs = lsMap['__astaria_weather_mb_prefs__'] && JSON.parse(lsMap['__astaria_weather_mb_prefs__']);
  assert.strictEqual(savedPrefs && savedPrefs.pageStyles && savedPrefs.pageStyles['不落黄昏'] && savedPrefs.pageStyles['不落黄昏'].fontSize, 19, 'Persists per-page fontSize, ruling, custom font & custom bg into localStorage');

  // Text sticker unconstrained width/height via SINGLE unified corner grip (↘), instant recolor & directly editable numeric font-size input
  const txtSt = upsertMemoSticker(host, { kind: 'text', emoji: '一起去冒险吧！', target: '不落黄昏', boxW: 410, boxH: 130, size: 112, color: '#2d2013' }).stickers[0];
  assert.ok(txtSt.boxW === 410 && txtSt.boxH === 130 && txtSt.size === 112, 'Unlocks wide boxW (410px), tall boxH (130px) & large text size (112px) beyond old 96px/226px limits');
  ctrl.MB.selectedStickerId = txtSt.id;
  ctrl.openBook('不落黄昏');
  assert.ok(modal.querySelector(`[data-aw-mb-stksize="${txtSt.id}"]`) && !modal.querySelector(`[data-aw-mb-stkw]`) && !modal.querySelector(`[data-aw-mb-stkh]`), 'Selected sticker unifies horizontal/vertical/diagonal resize into ONE ↘ corner grip');
  modal.querySelector(`[data-aw-mb-stkrecolor="${txtSt.id}:#9e2f2b"]`).onclick({ stopPropagation() {} });
  modal.querySelector(`[data-aw-mb-stkfs="${txtSt.id}:2"]`).onclick({ stopPropagation() {} });
  let updatedSt = loadMemoBook(host).stickers.find(x => x.id === txtSt.id);
  assert.strictEqual(updatedSt.color, '#9e2f2b', 'Selected text sticker changes ink color directly without delete/retype');
  assert.strictEqual(updatedSt.size, 114, 'Selected sticker font size steps smoothly with A+ control');

  const fsInp = modal.querySelector(`[data-aw-mb-stkfsinp="${txtSt.id}"]`);
  assert.ok(fsInp, 'Selected sticker toolbar renders editable numeric font-size input');
  fsInp.value = '10';
  fsInp.onchange({ stopPropagation() {} });
  updatedSt = loadMemoBook(host).stickers.find(x => x.id === txtSt.id);
  assert.strictEqual(updatedSt.size, 10, 'Typing "10" directly into font-size input sets sticker font size to 10px');

  ctrl.destroy();
});

test('v1.3.2: Repeat-Trigger Paper Inbox, Tear Page, ??? Cross-Save Direct Trigger, Archive Source Header & Panel-Safe Sticker + Drag Ghost', () => {
  const vars = {};
  const lsMap = {};
  const host = {
    localStorage: {
      getItem: k => (Object.prototype.hasOwnProperty.call(lsMap, k) ? lsMap[k] : null),
      setItem: (k, v) => { lsMap[k] = String(v); }
    },
    getVariables: () => Object.assign({}, vars),
    insertOrAssignVariables: (p) => Object.assign(vars, p)
  };
  const cat = parseLoreEntries([
    { comment: '[DLC][天气][不落黄昏]', enabled: true, content: '尊位天象-不落黄昏:\n  地域: 帝国腹地\n  景象: 暮色永驻。' },
    { comment: '[DLC][天气][夜之眼]', enabled: true, content: '星穹天象-夜之眼:\n  景象: 苍白渊瞳注视大地。' }
  ]);

  // 1. First unlock grants page directly; repeated triggers deposit 1 folded paper per floor into Inbox (deduped per turn)
  const snap1 = {
    time: { year: 488, month: 3, day: 12, periodId: 'noon', periodLabel: '午' },
    celestial: { cometDaylight: false, cometPeak: false, blueMoon: {}, meteorPeak: false, skyClockWindow: false, eternalNight: false },
    currentRegion: { shortName: '帝国腹地', base: { label: '晴', kind: 'clear' }, special: { name: '不落黄昏' } },
    localSurprise: null
  };
  const r1 = recordCodexFromSnapshot(host, snap1, { loreCatalog: cat, msgId: 10 });
  assert.deepStrictEqual(r1.newlyUnlocked, ['不落黄昏'], '1st trigger directly unlocks Codex');
  assert.strictEqual(loadMemoBook(host).inbox.length, 0, '1st trigger goes directly into Book, not Inbox');

  // Repeat trigger on msgId=15 & duplicate syncLatest call on same msgId=15
  const snap2 = Object.assign({}, snap1, { time: { year: 488, month: 3, day: 18, periodId: 'noon', periodLabel: '午' } });
  const r2a = recordCodexFromSnapshot(host, snap2, { loreCatalog: cat, msgId: 15 });
  const r2b = recordCodexFromSnapshot(host, snap2, { loreCatalog: cat, msgId: 15 });
  assert.strictEqual(r2a.newlyUnlocked.length, 0, 'Repeat trigger does not spam newlyUnlocked');
  assert.strictEqual(r2a.inboxAdded.length, 1, 'Repeat trigger deposits 1 paper sheet into Inbox');
  assert.strictEqual(r2b.inboxAdded.length, 0, 'Duplicate scan on same floor/time never duplicates Inbox sheet');
  assert.strictEqual(loadMemoBook(host).inbox.length, 1);

  // Claiming sheet creates extra writable sheet cleanly; dismissing/clearing works cleanly; tearing removes page without resurrection
  const inbId = loadMemoBook(host).inbox[0].id;
  const claimed = claimInboxPaper(host, inbId);
  assert.strictEqual(claimed.pageName, '不落黄昏 · 拾页2', 'Claiming inbox paper when original page exists grants distinct sheet');
  assert.strictEqual(loadMemoBook(host).inbox.length, 0);

  // Deposit & dismiss/clear
  const snap3 = Object.assign({}, snap1, { time: { year: 488, month: 4, day: 1, periodId: 'noon', periodLabel: '午' } });
  recordCodexFromSnapshot(host, snap3, { loreCatalog: cat, msgId: 20 });
  const snap4 = Object.assign({}, snap1, { time: { year: 488, month: 4, day: 5, periodId: 'noon', periodLabel: '午' } });
  recordCodexFromSnapshot(host, snap4, { loreCatalog: cat, msgId: 24 });
  assert.strictEqual(loadMemoBook(host).inbox.length, 2);
  dismissInboxPaper(host, loadMemoBook(host).inbox[0].id);
  assert.strictEqual(loadMemoBook(host).inbox.length, 1);
  clearInboxPapers(host);
  assert.strictEqual(loadMemoBook(host).inbox.length, 0, 'clearInboxPapers empties hoarded sheets');

  // Tear out original 不落黄昏 page -> Codex remains unlocked, and loadMemoBook MUST NOT resurrect torn page!
  upsertMemoSticker(host, { emoji: '🔥', target: '不落黄昏', xPct: 50, yPct: 50 });
  tearMemoPage(host, '不落黄昏');
  const afterTear = loadMemoBook(host);
  assert.strictEqual(afterTear.entries['不落黄昏'], undefined, 'Torn page deleted cleanly');
  assert.ok(memoStorageLoadCodex(host).unlocked['不落黄昏'], 'Codex history preserved after tearing page');
  assert.strictEqual(afterTear.stickers.some(s => s.target === '不落黄昏'), false, 'Stickers on torn page are destroyed cleanly');

  // 2. Cross-save import keeping ??? mystery mode preserves old save origin title ("我的吟游诗人旅行") & grants fresh direct trigger in new save!
  const blankVars = {};
  const newHost = {
    localStorage: host.localStorage,
    getVariables: () => Object.assign({}, blankVars),
    insertOrAssignVariables: (p) => Object.assign(blankVars, p)
  };
  const oldExport = JSON.stringify({
    v: 2,
    title: '《我的吟游诗人旅行》',
    entries: {
      夜之眼: { name: '夜之眼', firstAt: '复兴纪元487年11月1日 [夜]', region: '暴风沙漠', note: '旧档艾琳留下的笔记' }
    },
    order: ['夜之眼'],
    groups: {},
    stickers: []
  });
  const imp = importMemoDiaryText(newHost, oldExport, memoStorageLoadCodex(newHost), { groupName: '我的吟游诗人旅行', syncCodex: false });
  assert.strictEqual(imp.memoBook.entries['夜之眼'].originTitle, '我的吟游诗人旅行', 'Imported entry keeps origin archive title');
  // Encounter 夜之眼 in new save while Codex kept ??? -> unlocks Codex + preserves old page + directly grants 夜之眼（新途）!
  const firstInNew = recordCodexFromSnapshot(newHost, Object.assign({}, snap1, { currentRegion: { shortName: '帝国腹地', base: { label: '晴', kind: 'clear' } } }), {
    loreCatalog: cat,
    aiTexts: ['<gametxt>苍白『夜之眼』再度浮现夜空。</gametxt>'],
    msgId: 3
  });
  assert.ok(firstInNew.newlyUnlocked.includes('夜之眼'), 'Mystery ??? imported entry still triggers 1st Codex unlock cleanly');
  assert.ok(firstInNew.newlyGrantedPages.includes('夜之眼（新途）'), 'Preserves old archive page & grants fresh page for new journey');
  // Repeat encounter now goes into Inbox!
  const repeatInNew = recordCodexFromSnapshot(newHost, Object.assign({}, snap2, { currentRegion: { shortName: '帝国腹地', base: { label: '晴', kind: 'clear' } } }), {
    loreCatalog: cat,
    aiTexts: ['<gametxt>『夜之眼』再次注视此地。</gametxt>'],
    msgId: 8
  });
  assert.strictEqual(repeatInNew.inboxAdded.length, 1, 'Subsequent repeat in new save neatly enters Paper Inbox');

  // 3. UI verification: Origin archive header, tear confirmation, Inbox controls, panel-safe spawn coords (outside toolbar!), and drag ghost fade
  function matchSel(node, sel) {
    if (!node || !node.tagName) return false;
    return sel.split(',').map(x => x.trim()).some(p => {
      if (p.startsWith('#')) return node.id === p.slice(1);
      const m = p.match(/^([a-z0-9]*)?\[([^\]=]+)(?:="([^"]*)")?\]$/i);
      if (!m) return false;
      if (m[1] && node.tagName !== m[1].toUpperCase()) return false;
      const g = node.getAttribute(m[2]);
      return m[3] !== undefined ? g === m[3] : g !== null;
    });
  }
  function mkEl(tag, docRef) {
    const attrs = {};
    const children = [];
    let _html = '';
    let _val = '';
    const clsSet = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      children,
      style: { setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; }, display: '' },
      attributes: attrs,
      isConnected: true,
      textContent: '',
      get id() { return attrs.id || ''; },
      set id(v) { attrs.id = String(v); },
      get value() { return _val; },
      set value(v) { _val = String(v == null ? '' : v); },
      classList: { add: (...a) => a.forEach(x => clsSet.add(x)), remove: (...a) => a.forEach(x => clsSet.delete(x)), contains: x => clsSet.has(x) },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'class') String(v).split(/\s+/).forEach(x => x && clsSet.add(x)); },
      getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
      appendChild(ch) { ch.parentElement = this; children.push(ch); return ch; },
      addEventListener() {},
      removeEventListener() {},
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = n => { for (const c of n.children) { if (matchSel(c, sel)) out.push(c); walk(c); } };
        walk(this);
        return out;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return _html; },
      set(val) {
        _html = String(val);
        children.length = 0;
        const re = /<(button|textarea|input|span|div)\b([^>]*)>/gi;
        let m;
        while ((m = re.exec(_html))) {
          const ch = mkEl(m[1].toLowerCase(), docRef);
          const are = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
          let am;
          while ((am = are.exec(m[2]))) ch.setAttribute(am[1], am[2]);
          this.appendChild(ch);
        }
      }
    });
    return el;
  }
  const doc = { createElement(t) { return mkEl(t, doc); }, getElementById(id) { return this.documentElement.querySelector('#' + id); }, querySelector(s) { return this.documentElement.querySelector(s); }, querySelectorAll(s) { return this.documentElement.querySelectorAll(s); } };
  doc.defaultView = { innerWidth: 1024, innerHeight: 768 };
  doc.documentElement = mkEl('html', doc); doc.head = mkEl('head', doc); doc.body = mkEl('body', doc);
  const extMenu = mkEl('div', doc); extMenu.setAttribute('id', 'extensionsMenu');
  doc.body.appendChild(extMenu); doc.documentElement.appendChild(doc.head); doc.documentElement.appendChild(doc.body);

  const ctrl = createMemoBookController(Object.assign({ document: doc }, newHost), {
    api: { codex: { memo: createRunTestMemoApi(Object.assign({ document: doc }, newHost)) } },
    getCatalog: () => cat,
    getCodex: () => memoStorageLoadCodex(newHost),
    getSnapshot: () => snap1,
    getEnabled: () => true
  });
  ctrl.start();
  ctrl.openBook('夜之眼');
  const modal = doc.getElementById('__aw_memo_book__');
  assert.ok(modal.innerHTML.includes('溯源 · 我的吟游诗人旅行'), 'Page top header displays clean archival source title');

  // Open Stickers panel while open -> click emoji -> MUST spawn outside floating toolbar (yPct >= 58) & HTML5 drag toggles ghost class
  modal.querySelector('[data-aw-mb-act="toggle-panel"]').onclick({ stopPropagation() {} });
  modal.querySelector('[data-aw-mb-act="tab-stickers"]').onclick({ stopPropagation() {} });
  const stkBtn = modal.querySelector('[data-aw-mb-addstk="✦:彗星"]');
  stkBtn.ondragstart({});
  assert.ok(modal.querySelector('[data-aw-mb-panel]').classList.contains('aw-mb-float-panel--ghost'), 'Dragging from sticker drawer fades toolbar into ghost mode');
  stkBtn.ondragend({});
  assert.ok(!modal.querySelector('[data-aw-mb-panel]').classList.contains('aw-mb-float-panel--ghost'), 'Releasing drag restores toolbar opacity');

  stkBtn.onclick({ stopPropagation() {} });
  const placed = loadMemoBook(newHost).stickers.find(s => s.target === '夜之眼');
  assert.ok(placed && placed.yPct >= 58, `Clicked emoji safely spawns below floating panel (got yPct=${placed && placed.yPct})`);

  // Open Inbox drawer on frontispiece -> claim & tear test
  ctrl.openBook();
  modal.querySelector('[data-aw-mb-act="toggle-inbox"]').onclick({ stopPropagation() {} });
  assert.ok(modal.querySelector('[data-aw-mb-inboxdrawer]') && modal.querySelector('[data-aw-mb-claiminbox]'), 'Frontispiece opens Paper Inbox showing repeat-encounter sheet');
  modal.querySelector('[data-aw-mb-claiminbox]').onclick({ stopPropagation() {} });
  assert.strictEqual(loadMemoBook(newHost).inbox.length, 0, 'Claiming inbox paper removes it from Inbox');
  // Tear the newly claimed sheet via inline confirm
  modal.querySelector('[data-aw-mb-tear="夜之眼 · 拾页2"]').onclick({ stopPropagation() {} });
  modal.querySelector('[data-aw-mb-tearconfirm="夜之眼 · 拾页2"]').onclick({ stopPropagation() {} });
  assert.strictEqual(loadMemoBook(newHost).entries['夜之眼 · 拾页2'], undefined, 'Confirming tear destroys page cleanly');

  // 4. Per-Page Independent Styling vs One-Click Whole-Book Compatibility:
  // Back to Spread 0 (Left=__index__, Right=夜之眼) -> edit only the left page.
  ctrl.MB.spreadIdx = 0;
  ctrl.MB.panelOpen = true;
  ctrl.refresh();
  modal.querySelector('[data-aw-mb-act="tab-style"]').onclick({ stopPropagation() {} });
  stepMemoAppearance(modal, 'scope', -1);
  assert.strictEqual(ctrl.MB.styleScope, 'left');
  stepMemoAppearance(modal, 'scope', 1);
  assert.strictEqual(ctrl.MB.styleScope, 'right');
  stepMemoAppearance(modal, 'scope', 1);
  assert.strictEqual(ctrl.MB.styleScope, 'global');
  stepMemoAppearance(modal, 'scope', 1);
  assert.strictEqual(ctrl.MB.styleScope, 'left', 'Scope cycles through all three values and wraps');
  stepMemoAppearance(modal, 'ruling', 1);
  stepMemoAppearance(modal, 'texture', -1);
  stepMemoAppearance(modal, 'size', 1, 5);
  assert.strictEqual(ctrl.MB.pageStyles['__index__'].fontSize, 19);
  assert.ok(modal.innerHTML.includes('aw-mb-page--left aw-mb-tex--night_ink') && modal.innerHTML.includes('aw-mb-page--right aw-mb-tex--rough_parchment'), 'Left page turns 空白+夜灯柔棕 while opposite right page stays untouched 羊皮纸+虚线格');
  assert.strictEqual(ctrl.MB.pageStyles['__index__'].rulingId, 'blank');
  assert.strictEqual(ctrl.MB.pageStyles['夜之眼'], undefined, 'Right page remains cleanly untouched by left-page edits');

  // Clicking ✨ 一键全本兼容 unifies whole book to active style & clears overrides
  modal.querySelector('[data-aw-mb-act="style-apply-all"]').onclick({ stopPropagation() {} });
  assert.strictEqual(ctrl.MB.textureId, 'night_ink', 'One-click apply-all promotes current page style to global default');
  assert.deepStrictEqual(ctrl.MB.pageStyles, {}, 'One-click apply-all clears per-page overrides so all pages stay unified');
  assert.ok(modal.innerHTML.includes('aw-mb-page--right aw-mb-tex--night_ink'), 'Right page immediately adopts unified style');
  ctrl.destroy();
});

test('v1.3.2: jsDelivr Cloud Hot-Update Loader (Dual-Mirror Failover, Teardown) & UI Version Input in Modules Popover', async () => {
  const lsMap = {};
  let teardownCalled = 0;
  const host = {
    localStorage: {
      getItem: k => (Object.prototype.hasOwnProperty.call(lsMap, k) ? lsMap[k] : null),
      setItem: (k, v) => { lsMap[k] = String(v); }
    },
    __astariaWeatherTeardown: () => { teardownCalled++; }
  };

  const legacyHost = {
    localStorage: {
      getItem: () => JSON.stringify({ enabled: true, repo: 'old-placeholder/stale-repo', targetVersion: '1.3.2' }),
      setItem: () => {}
    }
  };
  assert.strictEqual(loadCdnConfig(legacyHost).repo, 'danxiaoniao-glitch/danhuang-astaria-weather', 'Legacy localStorage without customRepo automatically heals back to official repo');

  const defaultCfg = loadCdnConfig(host);
  assert.strictEqual(defaultCfg.repo, 'danxiaoniao-glitch/danhuang-astaria-weather', 'Built-in CDN config pre-binds official author GitHub repo without user typing');
  assert.strictEqual(
    saveCdnConfig(host, { repo: 'danxiaoniao-glitch/danhuang-astaria-weather/blob/main/%E9%98%BF...json' }).repo,
    'danxiaoniao-glitch/danhuang-astaria-weather',
    'Strips /blob/main/... file suffix cleanly down to owner/repo'
  );
  const saved = saveCdnConfig(host, { enabled: true, repo: 'https://github.com/eggpie/astaria-weather/', targetVersion: '1.4.0' });
  assert.strictEqual(saved.repo, 'eggpie/astaria-weather', 'Normalizes full GitHub URL into owner/repo');
  const urls = buildJsdelivrUrls(saved);
  assert.deepStrictEqual(urls, [
    'https://cdn.jsdelivr.net/gh/eggpie/astaria-weather@v1.4.0/dist/astaria-weather.bundle.js',
    'https://testingcf.jsdelivr.net/gh/eggpie/astaria-weather@v1.4.0/dist/astaria-weather.bundle.js'
  ], 'Builds primary cdn.jsdelivr.net & mirror testingcf.jsdelivr.net URLs with v-prefixed tag');

  const hitUrls = [];
  let executedCode = '';
  const res = await fetchAndRunCdnBundle(host, saved, {
    fetcher: async (u) => {
      hitUrls.push(u);
      if (u.includes('cdn.jsdelivr.net')) return { ok: false, status: 404 };
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/javascript; charset=utf-8' },
        text: async () => '// @version v1.4.0\nconsole.log("remote boot ok");' + ' '.repeat(60)
      };
    },
    currentVersion: '1.3.0',
    dryRunExecutor: async (code) => { assert.strictEqual(teardownCalled, 0); executedCode = code; }
  });
  assert.strictEqual(res.ok, true, 'Falls over cleanly from primary CDN failure to testingcf mirror');
  assert.strictEqual(hitUrls.length, 2, 'Tried both jsDelivr endpoints in order');
  assert.strictEqual(teardownCalled, 0, 'A load-only executor cannot tear down the live instance');
  assert.ok(executedCode.includes('remote boot ok'), 'Executes verified remote JS payload');
  assert.strictEqual(host.__ASTARIA_CDN_BOOT_GUARD__, 'v1.4.0', 'Sets recursion boot guard for hot-loaded version');

  // A missing fixed tag must not read the otherwise available mutable @main JSON.
  const fallbackHits = [];
  let fallbackExec = '';
  const shortHost = Object.assign({}, host, {
    fetch: async (u) => {
      fallbackHits.push(u);
      if (decodeURIComponent(u).endsWith('@main/阿斯塔利亚 · 世界天象预报 v1.3.0.json')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json; charset=utf-8' },
          text: async () => JSON.stringify({ content: '// shorthand json v1.3.0 ok\nconsole.log("short130");' + ' '.repeat(60) })
        };
      }
      return { ok: false, status: 404 };
    }
  });
  const shortRes = await fetchAndRunCdnBundle(shortHost, { enabled: true, repo: 'danxiaoniao-glitch/danhuang-astaria-weather', targetVersion: '1.3' }, {
    dryRunExecutor: async (c) => { fallbackExec = c; }
  });
  assert.strictEqual(shortRes.reason, 'invalid_ref');
  assert.strictEqual(fallbackExec, '', 'A fixed ref miss does not execute mutable JSON');
  assert.ok(fallbackHits.length && fallbackHits.every(u => u.includes('@v1.3.0/')));

  // Verify UI Modules Popover: version input (without requiring user repo), Changelog viewer modal, MemoBook size sliders & Feedback drawer
  let appliedPatch = null;
  let disabledCalled = 0;
  let memoSizeChangedCount = 0;
  function mkUiEl(tag, docRef) {
    const ch = [];
    const attrs = {};
    let _html = '';
    const el = {
      tagName: tag.toUpperCase(),
      children: ch,
      style: {},
      className: '',
      isConnected: true,
      _value: '',
      get id() { return attrs.id || ''; },
      set id(v) { attrs.id = String(v); },
      get value() { return this._value !== undefined ? this._value : (attrs.value || ''); },
      set value(v) { this._value = String(v); },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'value') this._value = String(v); },
      getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
      appendChild(c) { c.parentElement = this; ch.push(c); return c; },
      remove() { this.isConnected = false; },
      querySelector(s) { return this.querySelectorAll(s)[0] || null; },
      querySelectorAll(s) {
        const out = [];
        const idMatch = s.match(/^#([a-zA-Z0-9_-]+)$/);
        const attrMatch = s.match(/^\[([a-zA-Z0-9_-]+)\]$/);
        const walk = n => {
          for (const x of n.children) {
            if (idMatch && x.id === idMatch[1]) out.push(x);
            else if (attrMatch && x.getAttribute && x.getAttribute(attrMatch[1]) !== null) out.push(x);
            walk(x);
          }
        };
        walk(this);
        return out;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return _html; },
      set(val) {
        _html = String(val);
        ch.length = 0;
        const re = /<(button|input|textarea|span|div)\b([^>]*)>/gi;
        let m;
        while ((m = re.exec(_html))) {
          const c = mkUiEl(m[1], docRef);
          const are = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
          let am;
          while ((am = are.exec(m[2]))) c.setAttribute(am[1], am[2]);
          ch.push(c);
        }
      }
    });
    return el;
  }
  const fakeDoc = {
    createElement(t) { return mkUiEl(t, fakeDoc); },
    getElementById(id) { return this.documentElement.querySelector('#' + id); },
    querySelector(s) { return this.documentElement.querySelector(s); },
    querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
  };
  fakeDoc.documentElement = mkUiEl('html', fakeDoc);
  fakeDoc.body = mkUiEl('body', fakeDoc);
  fakeDoc.documentElement.appendChild(fakeDoc.body);

  const fakeHost = Object.assign({ document: fakeDoc }, host);
  const uiCtrl = createMapUiController(fakeHost, {
    scriptVersion: '1.3.3',
    defaultCdnRepo: 'danxiaoniao-glitch/danhuang-astaria-weather',
    getCdnConfig: () => loadCdnConfig(host),
    applyCdnUpdate: async (p) => { appliedPatch = saveCdnConfig(host, p); return { ok: true, message: '已切换至 v1.5.0' }; },
    disableCdnUpdate: () => { disabledCalled++; saveCdnConfig(host, { enabled: false }); },
    onMemoSizeChanged: () => { memoSizeChangedCount += 1; }
  });
  uiCtrl.UI.doc = fakeDoc;
  let master = openMasterCodex(uiCtrl);

  assert.strictEqual(uiCtrl.UI.modMemoAutoCollect, false, '手札自动收录 defaults to OFF so new saves stay spotless');
  const verInp = master.querySelector('[data-aw-cdn-ver]');
  assert.ok(verInp, '⚙ 前端模块总控 renders clean version input');
  verInp.value = '1.5.0';
  await master.querySelector('[data-aw-cdn-apply]').onclick({ stopPropagation() {} });
  assert.strictEqual(appliedPatch && appliedPatch.targetVersion, '1.5.0', 'Saving version from ⚙ 模块总控 triggers jsDelivr hot-update with new version');
  assert.ok(master.innerHTML.includes('已切换至 v1.5.0'), 'Displays live CDN hot-update feedback inside popover');

  // Test built-in scrollable Markdown Changelog popup + edit/save/restore cycle (including editable 独立解绑 版本安装须知!)
  master.querySelector('[data-aw-open-changelog]').onclick({ stopPropagation() {} });
  assert.strictEqual(uiCtrl.UI.codexModal.style.display, 'none', 'Opening changelog closes the overlapping codex window');
  const clModal = fakeDoc.getElementById('__aw_changelog_modal__');
  assert.ok(clModal && clModal.style.display === 'flex' && clModal.innerHTML.includes(`v${SCRIPT_VERSION}`) && clModal.innerHTML.includes(`阿斯塔利亚 · 世界 ${SCRIPT_VERSION}`) && clModal.innerHTML.includes('<h1>【版本安装须知】</h1>') && clModal.innerHTML.includes('独立解绑设计'), 'Built-in Markdown Changelog modal renders large 【版本安装须知】 heading + 独立解绑 wording + current and historical release notes');
  clModal.querySelector('[data-aw-cl-edit]').onclick({ stopPropagation() {} });
  const clEd = clModal.querySelector('[data-aw-cl-editor]');
  assert.ok(clEd && uiCtrl.UI.changelogDraft.includes('# 【版本安装须知】'), 'Changelog editor includes 【版本安装须知】 so author can customize both notice & changelog');
  uiCtrl.UI.changelogDraft = '## v1.3.4 预览\n- **自定义公告母版测试**';
  clModal.querySelector('[data-aw-cl-save]').onclick({ stopPropagation() {} });
  assert.ok(clModal.innerHTML.includes('<strong>自定义公告母版测试</strong>') && clModal.querySelector('[data-aw-cl-restore]'), 'Saves custom Markdown as master & offers restore-previous button');
  clModal.querySelector('[data-aw-cl-restore]').onclick({ stopPropagation() {} });
  assert.ok(clModal.innerHTML.includes(`v${SCRIPT_VERSION}`) && clModal.innerHTML.includes(`阿斯塔利亚 · 世界 ${SCRIPT_VERSION}`), 'Restores previous changelog cleanly');
  clModal.onclick({ target: clModal });
  assert.strictEqual(clModal.style.display, 'none', 'Clicking outside Changelog popup closes it cleanly');

  // Reopen the master codex page in this mock (there is no toolbar mounted).
  master = openMasterCodex(uiCtrl);
  // Test MemoBook size sliders (unified aw-slider styling + anti-fullscreen mobile control)
  const wRange = master.querySelector('[data-aw-mbsize-w]');
  assert.ok(wRange && (wRange.getAttribute('class') || '').includes('aw-slider'), 'MemoBook size slider shares unified .aw-slider styling');
  wRange.value = '74';
  wRange.oninput({ stopPropagation() {} });
  assert.strictEqual(uiCtrl.UI.memoWidthPct, 74, 'Dragging width slider in ⚙ 模块总控 saves custom MemoBook width');
  assert.strictEqual(memoSizeChangedCount, 1);

  // Test collapsible Feedback Drawer (expanded categories + Discord link)
  master.querySelector('[data-aw-fb-toggle]').onclick({ stopPropagation() {} });
  const fbBody = master.querySelector('[data-aw-fb-body]');
  assert.ok(fbBody && !master.querySelector('[data-aw-fb-pickimg]') && master.querySelector('[data-aw-fb-dc]') && master.innerHTML.includes('天象灵感'), 'Feedback drawer expands cleanly without unused screenshot upload button');
  fbBody.value = '测试手札拖拽';
  fbBody.oninput();
  master.querySelector('[data-aw-fb-copy]').onclick({ stopPropagation() {} });
  assert.ok(uiCtrl.UI.feedbackStatusMsg.length > 0, 'Copy formatted report triggers status feedback');

  master.querySelector('[data-aw-cdn-local]').onclick({ stopPropagation() {} });
  assert.strictEqual(disabledCalled, 1, 'Clicking local fallback toggles CDN override off cleanly');
  assert.strictEqual(loadCdnConfig(host).enabled, false);
  uiCtrl.destroy();
});

test('v1.3.3: Phenomenon Blacklist (4% Low-Weight + Keep Codex), Sticker zIndex Layering, Zero-Auto-Write Purple Icon & Mobile Outside-Tap', () => {
  const vars = {};
  const lsMap = {};
  const host = {
    localStorage: {
      getItem: k => (Object.prototype.hasOwnProperty.call(lsMap, k) ? lsMap[k] : null),
      setItem: (k, v) => { lsMap[k] = String(v); }
    },
    getVariables: () => Object.assign({}, vars),
    insertOrAssignVariables: (p) => Object.assign(vars, p)
  };
  const cat = parseLoreEntries([
    { comment: '[DLC][天气][天帷大彗]', enabled: true, content: '星穹天象-天帷大彗:\n  景象: 盛大彗星掠过星海。' },
    { comment: '[DLC][天气][夜之眼]', enabled: true, content: '星穹天象-夜之眼:\n  景象: 苍白渊瞳注视大地。' },
    { comment: '[DLC][天气][池权测试天象]', enabled: true, content: '自然天象-池权测试天象:\n  景象: 测试天象掠过远山。' }
  ]);
  const poolName = '池权测试天象';

  // Comet stays ambient, not a random candidate; exercise random weighting on an eligible entry.
  const cometSnap = {
    time: { era: '复兴', year: 488, month: 3, day: 12, periodId: 'night', periodLabel: '夜', season: '初春', monthName: '风信之月', weekday: '星期一', hour: 21, minute: 0 },
    celestial: { cometDaylight: true, cometPeak: true, blueMoon: {}, silverMoon: {}, meteorPeak: false, skyClockWindow: false, eternalNight: false },
    currentRegion: { shortName: '帝国腹地', base: { label: '清朗夜空', kind: 'clear' }, special: null },
    localSurprise: null
  };
  const unblockedEng = computeWorldWeather({
    seed: 'blk-test',
    worldTime: '复兴纪元488年-3月-12日-星期一-21:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    loreCatalog: cat,
    blacklistedNames: []
  });
  assert.ok(cat.byName['天帷大彗'], 'The comet still has a Codex entry');
  assert.ok(!unblockedEng.currentRegion.candidates.some(c => c.name === '天帷大彗'), 'The comet is not a random candidate');
  const unblocked = unblockedEng.currentRegion.candidates.find(c => c.name === poolName);
  assert.ok(unblocked && unblocked.probPct >= 10, 'Normally an eligible entry carries full random pool candidate %');

  toggleBlacklist(host, '天帷大彗');
  toggleBlacklist(host, poolName);
  assert.deepStrictEqual(new Set(loadBlacklist(host)), new Set(['天帷大彗', poolName]), 'Persists active phenomenon blacklist');
  const blockedEng = computeWorldWeather({
    seed: 'blk-test',
    worldTime: '复兴纪元488年-3月-12日-星期一-21:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    loreCatalog: cat,
    blacklistedNames: loadBlacklist(host)
  });
  const blocked = blockedEng.currentRegion.candidates.find(c => c.name === poolName);
  assert.ok(blocked && blocked.isBlacklisted === true && blocked.probPct < unblocked.probPct, 'Blacklisted candidate stays visible in the pool with sharply reduced weight');
  assert.strictEqual(blocked.probPct, 4, 'A pool with only downweighted entries has the 4% gate');

  const seenParams = {
    seed: 'blk-test',
    worldTime: '复兴纪元488年-3月-12日-星期一-21:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    loreCatalog: cat,
    unlockedNames: [poolName]
  };
  const seenCandidate = poolPolicy => computeWorldWeather({ ...seenParams, poolPolicy })
    .currentRegion.candidates.find(c => c.name === poolName);
  for (const policy of [undefined, {}, { unlockedMode: 'downweight' }]) {
    assert.deepStrictEqual(seenCandidate(policy), blocked, 'Unlocked candidate uses the established 4% weighting by default');
  }
  assert.deepStrictEqual(seenCandidate({ unlockedMode: 'normal' }), unblocked, 'Explicit normal preserves full candidate weight');
  assert.strictEqual(seenCandidate({ unlockedMode: 'mute' }), undefined, 'Explicit mute removes the unlocked candidate');

  // Ambient celestial check won't auto-unlock 天帷大彗 while blacklisted, AND autoMintMemo=false keeps diary empty of forced pages!
  const hitRes = recordCodexFromSnapshot(host, cometSnap, { loreCatalog: cat, msgId: 2, blacklistNames: loadBlacklist(host), autoMintMemo: false });
  assert.strictEqual(hitRes.unlocked['天帷大彗'], undefined, 'Blacklisted 天帷大彗 does not spam auto-unlocks during 2-year comet window');

  clearBlacklist(host);
  assert.deepStrictEqual(loadBlacklist(host), [], 'clearBlacklist restores all entries to normal random weights');

  // 2. Manual-only diary guard (autoMintMemo: false) + Purple peeking-paper glow (zero popup/auto-open) + Sticker zIndex layering + Outside tap close
  const nightSnap = Object.assign({}, cometSnap, {
    celestial: { cometDaylight: false, cometPeak: false, blueMoon: {}, silverMoon: {}, meteorPeak: false, skyClockWindow: false, eternalNight: false },
    currentRegion: { shortName: '帝国腹地', base: { label: '清朗夜空', kind: 'clear' }, special: { name: '夜之眼' } }
  });
  const manRes = recordCodexFromSnapshot(host, nightSnap, { loreCatalog: cat, msgId: 3, autoMintMemo: false });
  assert.ok(manRes.unlocked['夜之眼'], 'Codex silently unlocks 夜之眼 for百科图鉴');
  const memoManual = loadMemoBook(host);
  assert.strictEqual(memoManual.manualMode, true, 'Sets manualMode=true when auto-collect is OFF');
  assert.strictEqual(memoManual.order.length, 0, 'Does NOT force-mint diary pages into MemoBook when autoCollect is OFF');
  assert.strictEqual(memoManual.inbox.length, 1, 'Routes discoverable 夜之眼 sheet cleanly into Paper Inbox for optional manual claim');

  // Mount MemoBook on mobile viewport (390x844), test Purple glow + zIndex layer controls + outside click close
  function mkEl(tag, dRef) {
    const attrs = {}, children = [];
    let _html = '';
    const el = {
      tagName: tag.toUpperCase(), style: { setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
      attributes: attrs, children, isConnected: true, textContent: '',
      get id() { return attrs.id || ''; }, set id(v) { attrs.id = String(v); },
      classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'class') this.classList._s = new Set(String(v).split(/\s+/)); },
      getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
      appendChild(c) { c.parentElement = this; children.push(c); return c; },
      addEventListener() {}, removeEventListener() {},
      querySelector(s) { return this.querySelectorAll(s)[0] || null; },
      querySelectorAll(s) {
        const out = [];
        const walk = n => {
          for (const c of n.children) {
            const m = s.match(/^(?:#([a-zA-Z0-9_-]+)|\.([a-zA-Z0-9_-]+)|\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\])$/);
            if (m) {
              if (m[1] && c.id === m[1]) out.push(c);
              else if (m[2] && c.classList && c.classList.contains(m[2])) out.push(c);
              else if (m[3]) { const g = c.getAttribute(m[3]); if (m[4] !== undefined ? g === m[4] : g !== null) out.push(c); }
            }
            walk(c);
          }
        };
        walk(this); return out;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return _html; },
      set(val) {
        _html = String(val); children.length = 0;
        const re = /<(button|textarea|input|span|div)\b([^>]*)>/gi; let m;
        while ((m = re.exec(_html))) {
          const ch = mkEl(m[1], dRef); const are = /([a-zA-Z0-9_-]+)="([^"]*)"/g; let am;
          while ((am = are.exec(m[2]))) ch.setAttribute(am[1], am[2]);
          this.appendChild(ch);
        }
      }
    });
    return el;
  }
  const mobDoc = { createElement: t => mkEl(t, mobDoc), getElementById(id) { return this.documentElement.querySelector('#' + id); }, querySelector(s) { return this.documentElement.querySelector(s); }, querySelectorAll(s) { return this.documentElement.querySelectorAll(s); } };
  mobDoc.defaultView = { innerWidth: 390, innerHeight: 844 };
  mobDoc.documentElement = mkEl('html', mobDoc); mobDoc.head = mkEl('head', mobDoc); mobDoc.body = mkEl('body', mobDoc);
  const extMenu = mkEl('div', mobDoc); extMenu.setAttribute('id', 'extensionsMenu');
  mobDoc.body.appendChild(extMenu); mobDoc.documentElement.appendChild(mobDoc.head); mobDoc.documentElement.appendChild(mobDoc.body);

  const mbCtrl = createMemoBookController(Object.assign({ document: mobDoc }, host), {
    api: { codex: { memo: createRunTestMemoApi(Object.assign({ document: mobDoc }, host)) } },
    getCatalog: () => cat,
    getCodex: () => memoStorageLoadCodex(host),
    getSnapshot: () => nightSnap,
    getBookSize: () => ({ widthPct: 82, heightPct: 58 }),
    getEnabled: () => true
  });
  mbCtrl.start();
  mbCtrl.notifyNewUnlock(['夜之眼'], []);
  assert.strictEqual(mbCtrl.MB.open, false, 'notifyNewUnlock NEVER auto-opens MemoBook');
  assert.strictEqual(mobDoc.getElementById('__aw_memo_toast__'), null, 'notifyNewUnlock NEVER pops blocking toast');
  const mobChatBtn = mobDoc.getElementById('__aw_chat_memo_btn__');
  assert.strictEqual(mobChatBtn.getAttribute('data-aw-state'), 'purple', 'Chat button lights up purple style with peeking paper when phenomenon hits');

  // Layer zIndex ordering: sticker content stays at real baseZ while selection overlay lives independently at z-index:9500
  const s1 = upsertMemoSticker(host, { emoji: '🌸', target: '__index__', zIndex: 10 }).stickers[0];
  const s2 = upsertMemoSticker(host, { emoji: '⭐', target: '__index__', zIndex: 12 }).stickers[1];
  mbCtrl.MB.selectedStickerId = s1.id;
  mbCtrl.openBook();
  const modal = mobDoc.getElementById('__aw_memo_book__');
  const cssTxt = mobDoc.getElementById('__astaria_memo_book_css__').textContent;
  assert.ok(cssTxt.includes('.aw-mb-stk-ctrlwrap') && cssTxt.includes('z-index: 9500 !important') && !cssTxt.includes('z-index: 9000 !important'), 'Control overlay stays on top (9500) while actual sticker keeps true layer zIndex');
  assert.ok(cssTxt.includes('.aw-mb-float-panel--ghost') && cssTxt.includes('backdrop-filter: none !important') && cssTxt.includes('filter: none !important'), 'Ghost panel disables backdrop-filter/filter so favorite meme drags never overexpose book');
  mbCtrl.MB.panelOpen = true;
  mbCtrl.openBook();
  assert.ok(modal.querySelector('[data-aw-mb-act="pick-temp-img"]') && modal.querySelector('[data-aw-mb-act="pick-stk-img"]'), 'Provides separate buttons for 上传临时贴图 (one-off) and 上传常用表情 (saved)');
  assert.ok(modal.querySelector(`[data-aw-mb-ctrlfor="${s1.id}"]`), 'Renders independent sibling control wrapper for selected sticker');
  assert.ok(cssTxt.includes('width: var(--aw-mb-desk-w, 86vw); height: var(--aw-mb-desk-h, 62vh)'), 'Mobile layout stays compact below fullscreen by default & obeys custom size vars');
  assert.strictEqual(modal.style['--aw-mb-desk-w'], '82vw', 'Applies custom book width from ⚙ 模块总控');

  modal.querySelector(`[data-aw-mb-stklayerbtn="${s1.id}:up"]`).onclick({ stopPropagation() {} });
  const stepUpS1 = loadMemoBook(host).stickers.find(x => x.id === s1.id);
  assert.ok(stepUpS1.zIndex > s2.zIndex, 'Clicking ▲ steps sticker zIndex clearly over higher adjacent sibling layer');

  modal.querySelector(`[data-aw-mb-stklayerbtn="${s1.id}:down"]`).onclick({ stopPropagation() {} });
  const stepDownS1 = loadMemoBook(host).stickers.find(x => x.id === s1.id);
  assert.ok(stepDownS1.zIndex < s2.zIndex, 'Clicking ▼ drops sticker zIndex cleanly below lower adjacent sibling layer');

  modal.querySelector(`[data-aw-mb-stklayerbtn="${s1.id}:top"]`).onclick({ stopPropagation() {} });
  const updatedS1 = loadMemoBook(host).stickers.find(x => x.id === s1.id);
  assert.ok(updatedS1.zIndex > s2.zIndex, 'Clicking 顶 moves sticker zIndex above all sibling stickers');

  // Clicking outside deskEl margin closes book cleanly
  const deskEl = modal.querySelector('[data-aw-mb-desk]');
  deskEl.onclick({ target: deskEl });
  assert.strictEqual(mbCtrl.MB.open, false, 'Tapping outside jacket margin closes MemoBook cleanly on mobile');
  mbCtrl.destroy();
});

test('v1.3.3: Astaria Weather Radar (Dynamic 3D Axes Math, Actionable Tips & Progressive Toggle in Codex UI)', () => {
  const cat = parseLoreEntries([
    { comment: '[DLC][天气][幻日与日晕]', enabled: true, content: '自然天象-幻日与日晕:\n  常见地带: 诺斯加德、艾瑟嘉德\n  触发倾向: 寒极晨晴\n  景象: 双侧冰晶幻日。' },
    { comment: '[DLC][天气][干热风]', enabled: true, content: '自然天象-干热风:\n  常见地带: 撒哈拉沙漠\n  景象: 热浪滚烫。' }
  ]);
  const halo = cat.byName['幻日与日晕'];
  const hotWind = cat.byName['干热风'];

  const warmSnap = computeWorldWeather({
    seed: 'radar-test',
    worldTime: '复兴纪元488年-6月-12日-星期一-08:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    loreCatalog: cat,
    mageBias: { temp: 30, moist: 20, magic: 0 }
  });
  const coldSnap = computeWorldWeather({
    seed: 'radar-test',
    worldTime: '复兴纪元488年-6月-12日-星期一-08:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    loreCatalog: cat,
    mageBias: { temp: -60, moist: -50, magic: 0 }
  });

  const warmRadar = evaluateEntryRadar(halo, warmSnap);
  const coldRadar = evaluateEntryRadar(halo, coldSnap);
  assert.ok(warmRadar && coldRadar, 'Computes radar breakdown for worldbook entries');
  assert.ok(coldRadar.syncPct > warmRadar.syncPct, '3D axis radar sync score dynamically increases when temperature/moisture move into target band');
  assert.ok(warmRadar.tips.some(t => t.includes('寒暑维度')), 'Actionable tips explicitly diagnose blocking temperature axis & how to tune it');

  const hotRadar = evaluateEntryRadar(hotWind, warmSnap);
  assert.ok(hotRadar.tips.some(t => t.includes('地理门槛')), 'Actionable tips explicitly diagnose region travel requirement');
  assert.ok(!hotRadar.tips.join('\n').includes('干热风') && hotRadar.tips.some(t => t.includes('在图鉴顶部点击「增权」')), 'Radar tips NEVER leak secret entry name on locked ??? entries');

  // Verify Progressive Disclosure inside Codex UI (collapsed compact bar -> click -> expanded 3D SVG radar)
  function mkEl(tag, dRef) {
    const attrs = {}, children = [];
    let _html = '';
    const el = {
      tagName: tag.toUpperCase(), style: { setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
      attributes: attrs, children, isConnected: true, textContent: '', value: '',
      get id() { return attrs.id || ''; }, set id(v) { attrs.id = String(v); },
      classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'class') this.classList._s = new Set(String(v).split(/\s+/)); },
      getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
      appendChild(c) { c.parentElement = this; children.push(c); return c; },
      addEventListener() {}, removeEventListener() {},
      querySelector(s) { return this.querySelectorAll(s)[0] || null; },
      querySelectorAll(s) {
        const out = [];
        const walk = n => {
          for (const c of n.children) {
            const m = s.match(/^(?:#([a-zA-Z0-9_-]+)|\.([a-zA-Z0-9_-]+)|\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\])$/);
            if (m) {
              if (m[1] && c.id === m[1]) out.push(c);
              else if (m[2] && c.classList && c.classList.contains(m[2])) out.push(c);
              else if (m[3]) { const g = c.getAttribute(m[3]); if (m[4] !== undefined ? g === m[4] : g !== null) out.push(c); }
            }
            walk(c);
          }
        };
        walk(this); return out;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return _html; },
      set(val) {
        _html = String(val); children.length = 0;
        const re = /<(button|textarea|input|span|div|svg)\b([^>]*)>/gi; let m;
        while ((m = re.exec(_html))) {
          const ch = mkEl(m[1], dRef); const are = /([a-zA-Z0-9_-]+)="([^"]*)"/g; let am;
          while ((am = are.exec(m[2]))) ch.setAttribute(am[1], am[2]);
          this.appendChild(ch);
        }
      }
    });
    return el;
  }
  const cxDoc = { createElement: t => mkEl(t, cxDoc), getElementById(id) { return this.documentElement.querySelector('#' + id); }, querySelector(s) { return this.documentElement.querySelector(s); }, querySelectorAll(s) { return this.documentElement.querySelectorAll(s); } };
  cxDoc.documentElement = mkEl('html', cxDoc); cxDoc.body = mkEl('body', cxDoc); cxDoc.documentElement.appendChild(cxDoc.body);

  const uiCtrl = createMapUiController({ document: cxDoc }, {
    api: {
      store: { getPrefs: () => ({}), getSnapshot: () => coldSnap, subscribe: () => () => {} },
      domains: {
        list: () => [{ id: 'weather', label: '天象', capabilities: ['codex'] }],
        getCatalog: () => cat,
        getEvaluatedState: () => ({ enabled: true, all: cat.all, candidates: [], pickedIds: [], unlocked: {} })
      },
      codex: {
        getDomainCodex: () => ({ unlocked: {} }),
        getEntryPresentation: (_domain, entry) => ({ radarView: evaluateEntryRadar(entry, coldSnap), admission: entry.admission || { poolEligible: true } })
      },
      environment: { evaluateItemNDim: (_domain, entry) => evaluateEntryRadar(entry, coldSnap), listDimensions: () => [] },
      pool: { listDomainPolicies: () => ({ downIds: [], mutedIds: [] }), getChasePins: () => ({ items: [] }) },
      injection: { getNextTurnCues: () => [] }
    },
    getCatalog: () => cat,
    getCodex: () => ({ unlocked: {} }),
    computeFallback: () => coldSnap
  });
  const cm = mkEl('div', cxDoc);
  cm.id = '__aw_codex_modal__';
  cxDoc.body.appendChild(cm);
  uiCtrl.UI.doc = cxDoc;
  uiCtrl.UI.codexModal = cm;
  uiCtrl.UI.snapshot = coldSnap;
  uiCtrl.openCodexForTerm('干热风'); // intentionally locked ??? entry to test both locked & unlocked compatibility

  const bodyEl = cm.querySelector('.aw-codex-body') || cm;
  const tog = cm.querySelector('[data-aw-cx-radartog]');
  assert.ok(tog && bodyEl.innerHTML.includes('雷达=寻踪条件') && !cm.querySelector('[data-aw-cx-radarpanel]'), 'Before clicking, Codex shows only compact single-line 雷达=寻踪条件 summary even for locked ??? entry');

  tog.onclick({ stopPropagation() {} });
  assert.strictEqual(uiCtrl.UI.codexRadarExpanded, true, 'Clicking compact radar bar expands 3D calculation panel');
  const panel = cm.querySelector('[data-aw-cx-radarpanel]');
  assert.ok(panel && bodyEl.innerHTML.includes('<svg') && bodyEl.innerHTML.includes('如何提高触发概率') && bodyEl.innerHTML.includes('三维'), 'Expanded radar renders SVG 3D geometry, formula & improvement tips');
  const radarSlice = bodyEl.innerHTML.slice(bodyEl.innerHTML.indexOf('data-aw-cx-radarpanel'));
  assert.ok(!radarSlice.includes('干热风'), 'Locked ??? expanded radar hides secret entry name inside radar & tips');

  // Verify <%# poem-workshop-meta... %> stripping across LoreScanner & Codex HTML
  const dirtyCat = parseLoreEntries([
    { comment: '[DLC][天气][瞬霜]', enabled: true, content: '<%# poem-workshop-meta:v1-start\n{"cw_project_id":"test","cw_project_name_display":"世界天象/气象拓展 V1.3.1 脚本已重大更新"}\npoem-workshop-meta:v1-end %>\n元素天象-瞬霜:\n  景象: 细碎寒霜凝结草叶。' }
  ]);
  assert.ok(!dirtyCat.byName['瞬霜'].content.includes('poem-workshop-meta') && dirtyCat.byName['瞬霜'].content.includes('细碎寒霜凝结草叶'), 'LoreScanner cleanly strips CreativeWorkshop EJS metadata block');

  // Verify MemoBook CSS version bump & zero-overexposure sticker/PNG drag fixes + mobile safety
  const mbCssNode = (() => {
    const d = { createElement: t => mkEl(t, d), getElementById(id) { return this.documentElement.querySelector('#' + id); }, querySelector(s) { return this.documentElement.querySelector(s); }, querySelectorAll(s) { return this.documentElement.querySelectorAll(s); } };
    d.documentElement = mkEl('html', d); d.head = mkEl('head', d); d.body = mkEl('body', d); d.documentElement.appendChild(d.head); d.documentElement.appendChild(d.body);
    const mc = createMemoBookController({ document: d, localStorage: { getItem: () => null, setItem: () => {} } }, { api: { codex: { memo: createRunTestMemoApi({ document: d, localStorage: { getItem: () => null, setItem: () => {} } }) } }, getCatalog: () => dirtyCat, getCodex: () => ({ unlocked: {} }), getSnapshot: () => coldSnap });
    mc.start();
    mc.openBook();
    const css = d.getElementById('__astaria_memo_book_css__');
    const txt = css ? css.textContent : '';
    const ver = css ? css.getAttribute('data-aw-mb-ver') : '';
    mc.destroy();
    return { txt, ver };
  })();
  assert.strictEqual(mbCssNode.ver, '1.3.13', 'Bumps MB_STYLE_VER so open browser tabs refresh the appearance toolbar CSS');
  assert.ok(!mbCssNode.txt.includes('filter: drop-shadow') && !mbCssNode.txt.includes('box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16)') && mbCssNode.txt.includes('touch-action: none') && mbCssNode.txt.includes('100dvh') && mbCssNode.txt.includes('max-height: min(72vh, 460px)') && mbCssNode.txt.includes('#__aw_mb_drag_proxy__'), 'Removes soft card box-shadow on PNG stickers, enforces opaque drag proxy & mobile 100dvh guard');

  // Verify v1.4.2 MemoBook bottom ribbon drag, position persistence, double-click reset & mobile top-clipping auto-clamp
  (() => {
    const mbStore = {};
    const mbLs = { getItem: k => mbStore[k] || null, setItem: (k, v) => { mbStore[k] = String(v); }, removeItem: k => { delete mbStore[k]; } };
    const listeners = {};
    const d = {
      defaultView: { innerWidth: 390, innerHeight: 740, visualViewport: { width: 390, height: 740, offsetTop: 0, offsetLeft: 0 } },
      addEventListener(t, fn) { if (!listeners[t]) listeners[t] = []; listeners[t].push(fn); },
      removeEventListener(t, fn) { if (listeners[t]) listeners[t] = listeners[t].filter(f => f !== fn); },
      createElement: t => mkEl(t, d),
      getElementById(id) { return this.documentElement.querySelector('#' + id); },
      querySelector(s) { return this.documentElement.querySelector(s); },
      querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
    };
    d.documentElement = mkEl('html', d); d.head = mkEl('head', d); d.body = mkEl('body', d);
    d.documentElement.appendChild(d.head); d.documentElement.appendChild(d.body);
    const mc = createMemoBookController({ document: d, localStorage: mbLs }, { api: { codex: { memo: createRunTestMemoApi({ document: d, localStorage: mbLs }) } }, getCatalog: () => dirtyCat, getCodex: () => ({ unlocked: {} }), getSnapshot: () => coldSnap });
    mc.start();
    mc.openBook();
    const modal = d.getElementById('__aw_memo_book__');
    const desk = modal.querySelector('[data-aw-mb-desk]');
    const ribbon = modal.querySelector('[data-aw-mb-dragbook="1"]');
    assert.ok(desk && ribbon, 'MemoBook renders draggable desk wrapper & bottom ribbon grip');
    // Mock a layout rect where book is visible inside mobile viewport and test dragging via ribbon
    desk.getBoundingClientRect = () => ({ left: 26, top: 140, width: 338, height: 420 });
    ribbon.ontouchstart({ touches: [{ clientX: 195, clientY: 560 }], stopPropagation() {}, cancelable: true, preventDefault() {} });
    (listeners.touchmove || []).forEach(fn => fn({ touches: [{ clientX: 215, clientY: 620 }], cancelable: true, preventDefault() {} }));
    (listeners.touchend || []).forEach(fn => fn({}));
    const savedPos = JSON.parse(mbStore.__astaria_weather_mb_pos__ || '{}');
    assert.strictEqual(savedPos.dx, 18, 'Horizontal drag offset persists & clamps safely to viewport margin');
    assert.strictEqual(savedPos.dy, 60, 'Vertical drag offset from ribbon persists in localStorage');
    assert.ok(String(desk.style.transform || '').includes('translate3d(18px, 60px, 0)'), 'Applies persisted drag transform immediately');
    // Re-render restores saved position (set desk rect unclipped at left:26, top:140)
    mc.openBook();
    const desk2 = modal.querySelector('[data-aw-mb-desk]');
    assert.ok(String(desk2.style.transform || '').includes('translate3d(18px, 60px, 0)'), 'Re-opening MemoBook remembers dragged position');
    // Double-click ribbon resets position cleanly
    modal.querySelector('[data-aw-mb-dragbook="1"]').ondblclick({ stopPropagation() {} });
    assert.strictEqual(mbStore.__astaria_weather_mb_pos__, '{"dx":0,"dy":0}', 'Double-clicking red ribbon resets book position to center');
    mc.destroy();
  })();

  // Verify v1.3.4 Realism Beta Switch + Token Transparency + Configurable Dialogue-Safe Bracket Delimiters
  const lsStore = {};
  const rHost = { localStorage: { getItem: k => lsStore[k] || null, setItem: (k, v) => { lsStore[k] = String(v); } } };
  assert.strictEqual(loadRealismMode(rHost), 'atmosphere', 'Defaults safely to 氛围感渲染');
  assert.strictEqual(loadWeatherBracket(rHost), '『』', 'Defaults safely to Prime-compatible 『』 bracket delimiter');
  assert.ok(buildPromptText(coldSnap, { realismMode: loadRealismMode(rHost), bracketPair: loadWeatherBracket(rHost) }).includes('天象与现象名用『精确全名』括起'), 'Default prompt guides AI to use 『』 to avoid 「...」 dialogue collisions');
  saveRealismMode(rHost, 'realism');
  saveWeatherBracket(rHost, '【】');
  assert.strictEqual(loadRealismMode(rHost), 'realism', 'Persists 最真实演算 beta mode');
  assert.strictEqual(loadWeatherBracket(rHost), '【】', 'Persists custom bracket pair');
  const realPrompt = buildPromptText(coldSnap, { realismMode: loadRealismMode(rHost), bracketPair: loadWeatherBracket(rHost) });
  assert.ok(realPrompt.includes('[天象·写实]') && realPrompt.includes('禁无端秒杀') && realPrompt.includes('探索机遇') && realPrompt.includes('天象与现象名用【精确全名】括起'), 'Prompt switches to 探索机遇 wording and custom 【】 bracket instructions');

  const tokStats = getRealismTokenStats(coldSnap, { realismMode: 'realism', bracketPair: '【】' });
  assert.ok(tokStats.deltaTokens > 0 && tokStats.totalTokens > tokStats.realismTokens, 'Computes transparent Token overhead stats for realism beta and full prompt block');

  let setModeCalled = '';
  let setBracketCalled = '';
  const modCtrl = createMapUiController({ document: cxDoc }, {
    scriptVersion: '1.3.4',
    getRealismMode: () => loadRealismMode(rHost),
    setRealismMode: (m) => { setModeCalled = m; saveRealismMode(rHost, m); },
    getWeatherBracket: () => loadWeatherBracket(rHost),
    setWeatherBracket: (b) => { setBracketCalled = b; saveWeatherBracket(rHost, b); },
    getTokenStats: (m, b) => getRealismTokenStats(coldSnap, { realismMode: m, bracketPair: b })
  });
  modCtrl.UI.doc = cxDoc;
  const master = openMasterCodex(modCtrl);
  const popHtml = masterCodexHtml(modCtrl);
  assert.ok(popHtml.includes('最真实演算(测试版)') && popHtml.includes('正文天象识别框'), 'Advanced settings retain realism and bracket controls');
  const detailsStart = popHtml.indexOf('<details class="aw-mod-details">');
  const tokenBar = popHtml.match(/<details[^>]*data-aw-token-stats="1"[^>]*>([\s\S]*?)<\/details>/);
  assert.ok(tokenBar && detailsStart > tokenBar.index, 'Token disclosure is always visible before collapsed preferences');
  assert.match(tokenBar[1], /Token 公示：[\s\S]*本轮实算约[\s\S]*\d+[\s\S]*Tokens[\s\S]*天象底盘[\s\S]*氛围感[\s\S]*真实演算/);
  assert.match(popHtml, /class="aw-chip aw-chip--on" data-aw-unlmode="downweight"/, 'Default pool mode is highlighted in the module panel');
  master.querySelector('[data-aw-realism="atmosphere"]').onclick({ stopPropagation() {} });
  assert.strictEqual(setModeCalled, 'atmosphere', 'Clicking 氛围感渲染 toggles back cleanly');
  master.querySelector('[data-aw-bracket="[]"]').onclick({ stopPropagation() {} });
  assert.strictEqual(setBracketCalled, '[]', 'Clicking [] preset updates bracket delimiter cleanly');
  assert.deepStrictEqual(parseBracketPair('  〔 〕 '), { open: '〔', close: '〕', raw: '〔〕' }, 'Parses spaced custom bracket input cleanly');
  modCtrl.destroy();
  uiCtrl.destroy();
});

test('v1.3.5: Token-Compressed Prompt Alignment, Same-Turn Paper Dedup & Tear/Purple-Badge Turn Ack', async () => {
  const cat = parseLoreEntries([
    { comment: '[DLC][天气][不落黄昏]', enabled: true, content: '尊位天象-不落黄昏:\n  景象: 暮色永驻。' }
  ]);
  const snapEarly = {
    time: { era: '复兴', year: 488, month: 3, day: 12, season: '初春', monthName: '芽月', weekday: '星期一', hour: 14, minute: 0, periodId: 'noon', periodLabel: '午' },
    celestial: { cometDaylight: false, cometPeak: false, blueMoon: {}, silverMoon: {}, meteorPeak: false, skyClockWindow: false, eternalNight: false },
    location: { isOutdoor: true, sanctuary: null },
    currentRegion: { id: 'augustium', shortName: '帝国腹地', name: '奥古斯提姆帝国', base: { label: '晴', kind: 'clear' }, tempLabel: '温', moistLabel: '适中', special: { name: '不落黄昏', summary: '暮色永驻', kind: 'sovereign' } },
    regions: {},
    localSurprise: null
  };

  // 1. Token compression & zero obsolete d20 phrasing
  const compressedPrompt = buildPromptText(snapEarly, { realismMode: 'atmosphere', bracketPair: '『』' });
  assert.ok(!compressedPrompt.includes('d20') && compressedPrompt.includes('[系统接管]') && compressedPrompt.includes('依本栏描写，勿推翻'), 'Removes obsolete d20 phrasing while keeping lock declaration');
  assert.ok(compressedPrompt.includes('天象与现象名用『精确全名』括起') && compressedPrompt.includes('勿擅改战斗数值或造绝境'), 'Retains exact bracket and combat rules in compact form');

  // 2. MVU timestamp drift on the SAME msgId (t=0ms vs t=350ms) NEVER deposits a 2nd paper in Inbox
  const chatVars1 = {};
  const h1 = {
    getVariables: () => Object.assign({}, chatVars1),
    insertOrAssignVariables: (p) => Object.assign(chatVars1, p)
  };
  const rFirst = recordCodexFromSnapshot(h1, snapEarly, { loreCatalog: cat, msgId: 20, autoMintMemo: false });
  assert.strictEqual(rFirst.newlyUnlocked.length, 1);
  assert.strictEqual(loadMemoBook(h1).inbox.length, 1, 'Deposits 1 sheet on initial turn scan');
  const snapLate = Object.assign({}, snapEarly, {
    time: Object.assign({}, snapEarly.time, { hour: 14, minute: 30 })
  });
  const rSecond = recordCodexFromSnapshot(h1, snapLate, { loreCatalog: cat, msgId: 20, autoMintMemo: false });
  assert.strictEqual(rSecond.inboxAdded.length, 0, 'MVU timestamp update on same msgId NEVER duplicates paper in Inbox');
  assert.strictEqual(loadMemoBook(h1).inbox.length, 1);

  // 3. Auto-mint mode (autoMintMemo: true) on first unlock + 350ms rescan NEVER adds a duplicate sheet to Inbox
  const chatVars2 = {};
  const h2 = {
    getVariables: () => Object.assign({}, chatVars2),
    insertOrAssignVariables: (p) => Object.assign(chatVars2, p)
  };
  const rMint1 = recordCodexFromSnapshot(h2, snapEarly, { loreCatalog: cat, msgId: 21, autoMintMemo: true });
  assert.strictEqual(rMint1.newlyUnlocked.length, 1);
  assert.ok(loadMemoBook(h2).entries['不落黄昏'], 'Auto-mint mode grants writable page directly in Book');
  assert.strictEqual(loadMemoBook(h2).inbox.length, 0);
  const rMint2 = recordCodexFromSnapshot(h2, snapLate, { loreCatalog: cat, msgId: 21, autoMintMemo: true });
  assert.strictEqual(rMint2.inboxAdded.length, 0, '350ms rescan after auto-minting in same turn NEVER stuffs duplicate sheet into Inbox');
  assert.strictEqual(loadMemoBook(h2).inbox.length, 0);

  // 4. Event orchestration: MESSAGE_SENT skips codex/inbox, and tearing a page acks turn so same-turn updates keep purple badge OFF
  function mkEl3(tag, dRef) {
    const attrs = {}, children = [];
    let _html = '';
    const el = {
      tagName: tag.toUpperCase(), style: { setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
      attributes: attrs, children, isConnected: true, textContent: '',
      get id() { return attrs.id || ''; }, set id(v) { attrs.id = String(v); },
      classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'class') this.classList._s = new Set(String(v).split(/\s+/)); },
      getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
      appendChild(c) { c.parentElement = this; children.push(c); return c; },
      insertBefore(c) { c.parentElement = this; children.push(c); return c; },
      remove() {}, addEventListener() {}, removeEventListener() {},
      querySelector(s) { return this.querySelectorAll(s)[0] || null; },
      querySelectorAll(s) {
        const out = [];
        const walk = n => {
          for (const c of n.children) {
            const m = s.match(/^(?:#([a-zA-Z0-9_-]+)|\.([a-zA-Z0-9_-]+)|\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\])$/);
            if (m) {
              if (m[1] && c.id === m[1]) out.push(c);
              else if (m[2] && c.classList && c.classList.contains(m[2])) out.push(c);
              else if (m[3]) { const g = c.getAttribute(m[3]); if (m[4] !== undefined ? g === m[4] : g !== null) out.push(c); }
            }
            walk(c);
          }
        };
        walk(this); return out;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return _html; },
      set(val) {
        _html = String(val); children.length = 0;
        const re = /<(button|textarea|input|span|div)\b([^>]*)>/gi; let m;
        while ((m = re.exec(_html))) {
          const ch = mkEl3(m[1], dRef); const are = /([a-zA-Z0-9_-]+)="([^"]*)"/g; let am;
          while ((am = are.exec(m[2]))) ch.setAttribute(am[1], am[2]);
          this.appendChild(ch);
        }
      }
    });
    return el;
  }
  const evDoc = { createElement: t => mkEl3(t, evDoc), getElementById(id) { return this.documentElement.querySelector('#' + id); }, querySelector(s) { return this.documentElement.querySelector(s); }, querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }, defaultView: { innerWidth: 1200, innerHeight: 800 } };
  evDoc.documentElement = mkEl3('html', evDoc); evDoc.head = mkEl3('head', evDoc); evDoc.body = mkEl3('body', evDoc);
  const extMenu = mkEl3('div', evDoc); extMenu.setAttribute('id', 'extensionsMenu');
  evDoc.body.appendChild(extMenu); evDoc.documentElement.appendChild(evDoc.head); evDoc.documentElement.appendChild(evDoc.body);

  const listeners = {};
  const chatMsgs = [
    { is_user: true, message: '观察四周天色' },
    { is_user: false, message: '『不落黄昏』正笼罩天际。' }
  ];
  const evChatVars = {};
  const evLs = {
    _m: {
      '__astaria_weather_auto_reloaded_ver__': '1.5.5',
      '__astaria_weather_prefs__': JSON.stringify({ prefsVer: '1.5.3', modMemoBook: true, memoExplicit: true })
    },
    getItem(k) { return this._m[k] || null; },
    setItem(k, v) { this._m[k] = String(v); },
    removeItem(k) { delete this._m[k]; }
  };
  const evHost = {
    document: evDoc,
    localStorage: evLs,
    SillyTavern: { chat: chatMsgs, getContext: () => ({ name2: '测试存档' }) },
    getLastMessageId: () => chatMsgs.length - 1,
    getChatMessages: () => chatMsgs,
    getGlobalWorldbookNames: () => ['《世界天象拓展》'],
    getWorldbook: async (nm) => nm === '《世界天象拓展》' ? [{ comment: '[DLC][天气][不落黄昏]', enabled: true, content: '尊位天象-不落黄昏:\n  景象: 暮色永驻。' }] : [],
    createOrReplaceWorldbook: async () => {},
    rebindGlobalWorldbooks: async () => {},
    getVariables: (opts) => (opts && opts.type === 'message')
      ? { stat_data: { 世界: { 时间: '复兴纪元488年-3月-12日-星期一-14:00', 地点: '奥古斯提姆帝国-艾瑟嘉德' }, 事件: { 信号: [] } } }
      : Object.assign({}, evChatVars),
    insertOrAssignVariables: (p) => Object.assign(evChatVars, p),
    tavern_events: {
      CHAT_CHANGED: 'chat_changed',
      MESSAGE_RECEIVED: 'message_received',
      MESSAGE_DELETED: 'message_deleted',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_UPDATED: 'message_updated',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_SENT: 'message_sent'
    },
    eventOn: (evName, cb) => { listeners[evName] = cb; }
  };

  const stateBoot = bootAstariaWeather(evHost);
  await new Promise(r => setTimeout(r, 120));
  const btn = evDoc.getElementById('__aw_chat_memo_btn__');
  assert.strictEqual(btn.getAttribute('data-aw-state'), 'purple', 'Initial AI turn with 『不落黄昏』 lights purple corner icon');

  // Open book, claim the sheet from inbox, then tear it in the SAME turn (msgId = 1)
  stateBoot.memoBookCtrl.openBook();
  const inb = loadMemoBook(evHost).inbox;
  assert.strictEqual(inb.length, 1, 'AI turn deposited 1 sheet');
  const modalEv = evDoc.getElementById('__aw_memo_book__');
  modalEv.querySelector('[data-aw-mb-act="toggle-inbox"]').onclick({ stopPropagation() {} });
  modalEv.querySelector('[data-aw-mb-claiminbox]').onclick({ stopPropagation() {} });
  modalEv.querySelector('[data-aw-mb-tear]').onclick({ stopPropagation() {} });
  modalEv.querySelector('[data-aw-mb-tearconfirm]').onclick({ stopPropagation() {} });
  stateBoot.memoBookCtrl.closeBook();
  assert.strictEqual(btn.getAttribute('data-aw-state'), 'idle', 'After tearing page, corner button stays idle');

  // Same-turn MESSAGE_UPDATED & MESSAGE_EDITED MUST NOT re-light purple badge or re-stuff paper
  listeners.message_updated();
  listeners.message_edited();
  await new Promise(r => setTimeout(r, 140));
  assert.strictEqual(btn.getAttribute('data-aw-state'), 'idle', 'Same-turn events do NOT re-light purple corner icon after tearing');
  assert.strictEqual(loadMemoBook(evHost).inbox.length, 0, 'Same-turn events do NOT re-stuff torn paper into Inbox');

  // User sends next prompt (MESSAGE_SENT) -> skips codex/inbox so it doesn't double-deposit before AI replies!
  chatMsgs.push({ is_user: true, message: '继续前行' });
  listeners.message_sent();
  await new Promise(r => setTimeout(r, 80));
  assert.strictEqual(loadMemoBook(evHost).inbox.length, 0, 'MESSAGE_SENT does not prematurely deposit paper before AI reply');

  // Next AI reply arrives (MESSAGE_RECEIVED, msgId = 3) -> deposits 1 fresh sheet & lights purple badge once
  chatMsgs.push({ is_user: false, message: '暮光依旧，『不落黄昏』仍在天幕。' });
  listeners.message_received();
  await new Promise(r => setTimeout(r, 450));
  assert.strictEqual(loadMemoBook(evHost).inbox.length, 1, 'New AI turn deposits exactly 1 sheet (even after 350ms retry)');
  assert.strictEqual(btn.getAttribute('data-aw-state'), 'purple', 'New AI turn re-lights purple corner icon cleanly');

  if (typeof evHost.__astariaWeatherTeardown === 'function') evHost.__astariaWeatherTeardown();
  if (stateBoot.memoBookCtrl) stateBoot.memoBookCtrl.destroy();
  if (stateBoot.uiCtrl) stateBoot.uiCtrl.destroy();
  if (stateBoot.textFloatCtrl) stateBoot.textFloatCtrl.destroy();

  // 5. Verify v1.5.2 Continent Brief defaults OFF + toggle & automatic changelog sync over stale localStorage cache
  const briefStore = {};
  const bHost = { localStorage: { getItem: k => briefStore[k] || null, setItem: (k, v) => { briefStore[k] = String(v); } } };
  assert.strictEqual(loadContinentBrief(bHost), false, 'Continent brief defaults to OFF in v1.5.2');
  saveContinentBrief(bHost, true);
  assert.strictEqual(loadContinentBrief(bHost), true, 'Persists Continent brief opt-in state');
  const pCompactOff = buildPromptText(snapEarly, { realismMode: 'atmosphere', bracketPair: '『』', continentBrief: false });
  assert.ok(!pCompactOff.includes('他地传讯/远望参照，勿播报:') && pCompactOff.includes('<weather_current>') && pCompactOff.includes('[系统接管]'), 'Turning off 14-region brief trims continent summary cleanly while retaining core directives');

  const upgStore = {
    '__astaria_weather_changelog_cur__': '## v1.3.3 旧缓存公告\n- 旧版本备注',
    '__astaria_weather_changelog_built_ver__': '1.3.3'
  };
  const upgLs = { getItem: k => upgStore[k] || null, setItem: (k, v) => { upgStore[k] = String(v); }, removeItem: k => { delete upgStore[k]; } };
  let briefToggledTo = null;
  const upgCtrl = createMapUiController({ document: evDoc, localStorage: upgLs }, {
    scriptVersion: SCRIPT_VERSION,
    worldbookVersion: WORLDBOOK_VERSION,
    getCdnConfig: () => ({ enabled: false, repo: 'danxiaoniao-glitch/danhuang-astaria-weather', targetVersion: SCRIPT_VERSION }),
    getRealismMode: () => 'atmosphere',
    getWeatherBracket: () => '『』',
    getContinentBrief: () => loadContinentBrief(bHost),
    setContinentBrief: (on) => { briefToggledTo = on; saveContinentBrief(bHost, on); },
    getTokenStats: (m, b, cb) => getRealismTokenStats(snapEarly, { realismMode: m, bracketPair: b, continentBrief: cb })
  });
  upgCtrl.UI.doc = evDoc;
  const upgMaster = openMasterCodex(upgCtrl);
  const upgHtml = masterCodexHtml(upgCtrl);
  assert.ok(upgHtml.includes(`运行 v${SCRIPT_VERSION}`) && !upgHtml.includes('尊位冠冕横幅') && upgHtml.includes('鸽子乐园') && upgHtml.includes('附带全大陆14区简况') && upgHtml.includes('附带本大区子区实况') && upgHtml.includes('data-aw-fbook-reset="1"') && upgHtml.includes('aw-mod-details') && upgHtml.includes('下一轮Token上传公示'), 'Cloud updater displays live running version header, removes sovereign toggle, keeps brief toggles, book reset, collapsed Token disclosure & collapsible details');
  upgMaster.querySelector('[data-aw-cbrief]').onclick({ stopPropagation() {} });
  assert.strictEqual(briefToggledTo, false, 'Clicking 14-region brief toggle switches it off');
  upgMaster.querySelector('[data-aw-open-changelog]').onclick({ stopPropagation() {} });
  const clUpd = evDoc.getElementById('__aw_changelog_modal__');
  assert.ok(clUpd && ['<h1>【版本安装须知】</h1>', `阿斯塔利亚 · 世界 ${SCRIPT_VERSION}`, `v${SCRIPT_VERSION}`, 'v2.1.4', '日常 Token 稳居 1000 以内', '常见疑问速查'].every(text => clUpd.innerHTML.includes(text)), 'Changelog sync displays the current runtime announcement while retaining historical release notes');
  assert.ok(!clUpd.innerHTML.includes('旧缓存公告'), 'The old announcement is no longer the visible master');
  assert.strictEqual(upgStore['__astaria_weather_changelog_built_ver__'], SCRIPT_VERSION);
  assert.ok(upgStore['__astaria_weather_changelog_prev__'].includes('v1.3.3 旧缓存公告'), 'Backs up previous cached changelog for restore');

  // 6. Verify v1.5.3 Sovereign pill renders compact single-line inside bottom-left astroBar ONLY when ascension.active is true
  const astroSovEl = mkEl3('div', evDoc);
  upgCtrl.UI.astroBar = astroSovEl;
  upgCtrl.UI.forecastMode = true;
  upgCtrl.UI.snapshot = Object.assign({}, snapEarly, {
    ascension: {
      active: true,
      tierLabel: '第七层级',
      divineTitle: '永曜终焉与和平裁决之神座（第七层级领域主宰）。1. 领域统治权：常驻全五维属性检定+10，攻击命中修正+15。2. 领域解释权：完全免疫控制。',
      laws: ['黑曜终焉法则', '时序回溯法则', '终末万骸归葬法则'],
      kingdomName: '永曜晨星神国'
    }
  });
  upgCtrl.renderAstroBar();
  assert.strictEqual(astroSovEl.style.display, 'flex');
  assert.ok(astroSovEl.innerHTML.includes('尊位 · 第七层级') && !astroSovEl.innerHTML.includes('领域解释权') && !astroSovEl.querySelector('[data-aw-sov-tog]'), 'Bottom-left sovereign pill stays compact single-line without giant multi-line expansion');
  upgCtrl.UI.snapshot = Object.assign({}, snapEarly, { ascension: { active: false, tierNum: 3 } });
  upgCtrl.renderAstroBar();
  assert.ok(!astroSovEl.innerHTML.includes('data-aw-sovereign-pill'), 'Sovereign pill omitted when below 6th tier');
  upgCtrl.destroy();

  // 6. Verify v1.4.0 LoreScanner compatibility for 星环连闪 & 黑色地狱
  const wb11Sample = parseLoreEntries([
    { comment: '[DLC][天气][星环连闪]', enabled: true, content: '星穹天象-星环连闪:\n  适用大区: 全大陆；永冻冰原北部与白港等极北之地亦不可见\n  出现条件: 盛夏及春末秋初的晴朗夜晚最明亮壮观；春分与秋分星环隐没不见\n  景象: 跨越天穹的老银色星环流光闪耀。' },
    { comment: '[DLC][灾厄][黑色地狱]', enabled: true, content: '灾厄天象-黑色地狱:\n  常见地带: 爆发广域疫病的人类与混居人口密集城邦、贫民区、港口街区、战后难民营与湿热村镇\n  景象: 疫城上空终日笼罩黑霾。' }
  ]);
  assert.ok(wb11Sample.byName['星环连闪'].regionIds.includes('augustium') && wb11Sample.byName['星环连闪'].geoScope.excludedSubRegionIds.includes('exile_hidden_wind'), '星环连闪 covers continent while excluding arctic frozen zone');
  assert.ok(wb11Sample.byName['黑色地狱'].regionIds.includes('augustium') && wb11Sample.byName['黑色地狱'].regionIds.includes('solentis'), '黑色地狱 covers human city-states & ports cleanly');
});

test('v1.4.3: Codex Weight Controls, Tear-Page Deep-Merge Fix, Mobile Album Picker, Global Bottom-Left Banners & Anti-Fatigue Policy', () => {
  // 1. Deep-merge insertOrAssignVariables simulation must NEVER resurrect a torn page at the end of order
  const deepMerge = (dst, src) => {
    Object.keys(src).forEach(k => {
      if (Array.isArray(src[k])) dst[k] = src[k].slice();
      else if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) {
        if (!dst[k] || typeof dst[k] !== 'object' || Array.isArray(dst[k])) dst[k] = {};
        deepMerge(dst[k], src[k]);
      } else dst[k] = src[k];
    });
  };
  const dmStore = {
    astaria_weather_memo: {
      entries: {
        '不落黄昏': { name: '不落黄昏', note: 'keep1', pinned: false, groupId: '', updatedAt: 1 },
        '极光爆发': { name: '极光爆发', note: 'tear-me', pinned: false, groupId: '', updatedAt: 2 },
        '翠雷': { name: '翠雷', note: 'keep2', pinned: false, groupId: '', updatedAt: 3 }
      },
      order: ['不落黄昏', '极光爆发', '翠雷'],
      torn: {}
    },
    astaria_weather_codex: { unlocked: { '不落黄昏': { firstAt: '1日' }, '极光爆发': { firstAt: '2日' }, '翠雷': { firstAt: '3日' } } }
  };
  const dmHost = {
    getVariables: () => dmStore,
    insertOrAssignVariables: patch => deepMerge(dmStore, patch)
  };
  tearMemoPage(dmHost, '极光爆发', 'turn-1');
  const reloadedMemo = loadMemoBook(dmHost);
  assert.deepStrictEqual(reloadedMemo.order, ['不落黄昏', '翠雷'], 'Torn page permanently removed under deep-merge without drifting to end of order');
  assert.strictEqual(reloadedMemo.entries['极光爆发'], undefined, 'Purges leftover deep-merged torn entry cleanly on load');

  // 2. Continent-wide phenomena (魔力落潮/魔力涨潮) lift into snapshot.globalPhenomena + render vertically in bottom-left #__aw_astro_bar__ instead of polluting all 14 region badges
  const globalCat = parseLoreEntries([
    { comment: '[DLC][天气][魔力涨潮]', enabled: true, content: '魔力天象-魔力涨潮:\n  常见地带: 全大陆\n  景象: 青月满月带来全境魔力潮汐。' },
    { comment: '[DLC][天气][魔力落潮]', enabled: true, content: '魔力天象-魔力落潮:\n  常见地带: 全大陆\n  景象: 青月新月引起全境魔力退潮。' },
    { comment: '[DLC][天气][流星雨]', enabled: true, content: '星穹天象-流星雨:\n  常见地带: 帝都、草原\n  出现条件: 夜晚晴空\n  景象: 流星划破夜空。' }
  ]);
  const ebbSnap = computeWorldWeather({
    seed: 'global-banner-test',
    worldTime: '复兴纪元488年-5月-30日-星期六-14:00',
    worldLocation: '帝国腹地·帝都奥古斯都',
    loreCatalog: globalCat,
    statData: { 事件: { 信号: ['ETERNAL_NIGHT_active'] } }
  });
  assert.ok(ebbSnap.globalPhenomena.some(g => g.name === '魔力落潮') && ebbSnap.eternalNight === true, 'Detects 魔力落潮 alongside Eternal Night as continent-wide globalPhenomena');
  assert.ok(Object.values(ebbSnap.regions).every(r => !r.special || r.special.name !== '魔力落潮'), 'Region badges do not spam · 魔力落潮 across all 14 macro-regions');

  // 3. Muted pool (暂退随机池) & Anti-fatigue Pool Policy + Codex-only weight transfer + Hide Seen on Map
  const muteLsMem = {};
  const muteHost = {
    localStorage: { getItem: k => muteLsMem[k] || null, setItem: (k, v) => { muteLsMem[k] = String(v); }, removeItem: k => { delete muteLsMem[k]; } }
  };
  toggleMutedPool(muteHost, '流星雨');
  assert.deepStrictEqual(loadMutedPool(muteHost), ['流星雨'], 'Persists 暂退随机池 entry cleanly');
  const mutedSnap = computeWorldWeather({
    seed: 'global-banner-test',
    worldTime: '复兴纪元488年-5月-30日-星期六-22:00',
    worldLocation: '帝国腹地·帝都奥古斯都',
    loreCatalog: globalCat,
    mutedNames: loadMutedPool(muteHost)
  });
  assert.ok(!(mutedSnap.currentRegion.candidates || []).some(c => c.name === '流星雨'), 'Muted entry temporarily exits random pool & candidate list');
  clearMutedPool(muteHost);
  assert.deepStrictEqual(loadPoolPolicy(muteHost), { unlockedMode: 'downweight', hideSeenOnMap: false }, 'Unset policy defaults to automatic downweight');
  muteHost.localStorage.setItem('__astaria_weather_pool_policy__', JSON.stringify({ hideSeenOnMap: true }));
  assert.deepStrictEqual(loadPoolPolicy(muteHost), { unlockedMode: 'downweight', hideSeenOnMap: true }, 'A partial stored policy fills only the missing mode');
  for (const unlockedMode of ['normal', 'mute', 'downweight']) {
    savePoolPolicy(muteHost, { unlockedMode, hideSeenOnMap: true });
    assert.deepStrictEqual(loadPoolPolicy({ localStorage: muteHost.localStorage }), { unlockedMode, hideSeenOnMap: true }, 'Reload preserves an explicit stored mode');
  }

  // Render UI & verify bottom-left vertical stack + detail card free of long-press + Codex unified weight buttons + hideSeenOnMap
  const mkEl4 = (tag, doc) => {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      style: {},
      className: '',
      dataset: {},
      children: [],
      parentElement: null,
      _attrs: {},
      _innerHTML: '',
      _textContent: '',
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      remove() { if (this.parentElement) { this.parentElement.children = this.parentElement.children.filter(x => x !== this); this.parentElement = null; } },
      setAttribute(k, v) { this._attrs[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') { this.className = String(v); this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); } },
      classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
      getAttribute(k) { return k === 'id' ? (this.id || null) : (k in this._attrs ? this._attrs[k] : null); },
      hasAttribute(k) { return k === 'id' ? Boolean(this.id) : (k in this._attrs); },
      addEventListener() {},
      removeEventListener() {},
      closest() { return null; }
    };
    const parseAttrs = raw => {
      const m = {};
      raw.replace(/([\w-]+)=("([^"]*)"|'([^']*)')/g, (_, k, __, d, s) => { m[k] = d != null ? d : (s || ''); return ''; });
      return m;
    };
    const matchSel = (node, sel) => {
      if (!node || !sel) return false;
      if (sel.startsWith('#')) return node.id === sel.slice(1);
      const bm = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (bm) return bm[2] != null ? node.getAttribute(bm[1]) === bm[2] : node.hasAttribute(bm[1]);
      return false;
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return el._innerHTML; },
      set(val) {
        el._innerHTML = String(val || '');
        el._virtualNodes = [];
        const re = /<(button|span|div|input|summary|details)\b([^>]*)>/gi;
        let mt;
        while ((mt = re.exec(el._innerHTML)) !== null) {
          const vn = mkEl4(mt[1], doc);
          const attrs = parseAttrs(mt[2]);
          Object.keys(attrs).forEach(ak => vn.setAttribute(ak, attrs[ak]));
          el._virtualNodes.push(vn);
        }
      }
    });
    Object.defineProperty(el, 'textContent', {
      get() { return el._textContent || el._innerHTML.replace(/<[^>]+>/g, ''); },
      set(val) { el._textContent = String(val || ''); }
    });
    el.querySelectorAll = sel => {
      const res = [];
      const walk = n => {
        if (matchSel(n, sel)) res.push(n);
        (n._virtualNodes || []).forEach(v => { if (matchSel(v, sel)) res.push(v); });
        (n.children || []).forEach(walk);
      };
      walk(el);
      return res;
    };
    el.querySelector = sel => el.querySelectorAll(sel)[0] || null;
    return el;
  };
  const d4 = {
    createElement: t => mkEl4(t, d4),
    getElementById(id) { return this.documentElement.querySelector('#' + id); },
    querySelector(s) { return this.documentElement.querySelector(s); },
    querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
  };
  d4.documentElement = mkEl4('html', d4); d4.head = mkEl4('head', d4); d4.body = mkEl4('body', d4);
  d4.documentElement.appendChild(d4.head); d4.documentElement.appendChild(d4.body);
  const uiLs4 = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
  let chaseArg = null;
  let muteArg = null;
  const ui4 = createMapUiController({ document: d4, localStorage: uiLs4 }, {
    scriptVersion: '1.5.2',
    computeFallback: () => ebbSnap,
    getCatalog: () => globalCat,
    getCodex: () => ({ unlocked: { '流星雨': { firstAt: '1日' } } }),
    getPoolPolicy: () => loadPoolPolicy(muteHost),
    setPoolPolicy: p => savePoolPolicy(muteHost, p),
    getMutedPool: () => loadMutedPool(muteHost),
    toggleMutedPool: nm => { muteArg = nm; return toggleMutedPool(muteHost, nm); },
    getBlacklist: () => [],
    toggleBlacklist: nm => ({ items: [nm], blacklisted: true }),
    getChasePins: () => ({ items: [] }),
    toggleChasePin: (nm, reg) => { chaseArg = { nm, reg }; return { items: [{ name: nm, regionId: reg }], pinned: true }; }
  });
  ui4.UI.doc = d4;
  ui4.UI.canvas = mkEl4('div', d4);
  ui4.UI.snapshot = ebbSnap;
  ui4.UI.forecastMode = true;
  ui4.UI.astroBar = mkEl4('div', d4);
  ui4.UI.codexModal = mkEl4('div', d4);
  ui4.UI.toolbar = mkEl4('div', d4);
  ui4.UI.subRegPop = mkEl4('div', d4);
  ui4.openCodexForTerm('流星雨');
  assert.ok(ui4.UI.astroBar.innerHTML.includes('aw-global-stack') && ui4.UI.astroBar.innerHTML.includes('永夜笼罩中') && ui4.UI.astroBar.innerHTML.includes('魔力落潮'), 'Bottom-left astroBar stacks Eternal Night and 魔力落潮 vertically inside aw-global-stack');
  // Verify all 3 emoji-free weight controls work inside Codex reader (with __all__ chase target)
  const cxModal = ui4.UI.codexModal;
  const cxChaseBtn = cxModal.querySelector('[data-aw-cx-chase]');
  const cxMuteBtn = cxModal.querySelector('[data-aw-cx-mute]');
  assert.ok(cxChaseBtn && cxModal.querySelector('[data-aw-cx-blk]') && cxMuteBtn, 'Codex renders unified emoji-free 提高权重 / 降低权重 / 暂退随机池 buttons');
  assert.ok(!cxModal.innerHTML.includes('🎯') && !cxModal.innerHTML.includes('⏬') && !cxModal.innerHTML.includes('🚫'), 'Removes colorful emojis from Codex weight chips and filter labels');
  cxChaseBtn.onclick({ stopPropagation() {} });
  cxMuteBtn.onclick({ stopPropagation() {} });
  assert.deepStrictEqual(chaseArg, { nm: '流星雨', reg: '__all__' }, 'Codex 提高权重 applies across all matching regions (__all__)');
  assert.strictEqual(muteArg, '流星雨', 'Codex 暂退随机池 toggles entry pause cleanly');

  // openCodexForTerm is now codex-only; explicitly render unrelated HUD panels for their own contract checks.
  ui4.renderAll();

  // Verify v1.5.3 clean emoji-free folded toolbar & sub-region forecast vertical report
  assert.strictEqual(ui4.UI.toolbarCollapsed, true, 'Toolbar defaults collapsed');
  assert.ok(!ui4.UI.toolbar.innerHTML.includes('data-aw-act="open-memo"'), 'Toolbar permanently removes 手札 entry');
  ui4.UI.toolbar.querySelector('[data-aw-act="toggle-tb-fold"]').onclick({ stopPropagation() {} });
  assert.ok(!ui4.UI.toolbar.innerHTML.includes('📖') && !ui4.UI.toolbar.innerHTML.includes('📓') && !ui4.UI.toolbar.innerHTML.includes('🎛') && ui4.UI.toolbar.innerHTML.includes('子区'), 'Expanded toolbar strips emojis and renders 子区 button');
  ui4.UI.toolbar.querySelector('[data-aw-act="toggle-subreg"]').onclick({ stopPropagation() {} });
  assert.ok(ui4.UI.subRegOpen && ui4.UI.subRegPop.innerHTML.includes('子区天气预报') && ui4.UI.subRegPop.innerHTML.includes('王都中部腹地'), 'Clicking 子区 opens vertical scrollable sub-region weather drawer');
  assert.strictEqual(ui4.UI.codexModal.style.display, 'none', 'Opening the sub-region drawer closes Codex');
  ui4.destroy();
});

test('v1.5.0: 13-Region Fine Sub-Regions, WorldBook Sub-Region Filtering & Dynamic Prompt Token Scope', () => {
  assert.strictEqual(REGIONS.length, 13);
  assert.ok(REGIONS.every(r => Array.isArray(r.subRegions) && r.subRegions.length >= 1), 'All 13 macro-regions define structured subRegions');
  const wpLoc = resolveLocation('诺斯加德-白港码头');
  assert.strictEqual(wpLoc.regionId, 'nosgard');
  assert.strictEqual(wpLoc.subRegionId, 'nosgard_whiteport', 'resolveLocation detects exact subRegionId within macro-region');

  const subCat = parseLoreEntries([
    { comment: '[DLC][天气][港雾迷灯]', enabled: true, content: '大区天象-港雾迷灯:\n  适用大区: 诺斯加德\n  适用子区: 白港\n  景象: 白港独有的海雾冷灯。' }
  ]);
  assert.deepStrictEqual(subCat.byName['港雾迷灯'].subRegionIds, ['nosgard_whiteport'], 'LoreScanner parses explicit 适用子区 narrowly');

  const subSnap = computeWorldWeather({
    seed: 'subreg-seed-1',
    worldTime: '复兴纪元488年-3月-15日-星期一-14:00',
    worldLocation: '诺斯加德-白港',
    loreCatalog: subCat
  });
  assert.ok(subSnap.currentSubRegion && subSnap.currentSubRegion.id === 'nosgard_whiteport', 'Snapshot resolves currentSubRegion');
  assert.ok(Array.isArray(subSnap.currentRegion.subRegions) && subSnap.currentRegion.subRegions.length === 7, 'Evaluates all subRegions inside current macro-region');
  const promptWithSub = buildPromptText(subSnap, { continentBrief: false, subRegionBrief: true });
  const promptNoSub = buildPromptText(subSnap, { continentBrief: false, subRegionBrief: false });
  assert.ok(promptWithSub.includes('诺斯加德联盟 · 极北苍白海与白夜圈层') && promptWithSub.includes('本区各子区实况:'), 'Prompt includes current subRegion header and local sub-regions summary when enabled');
  assert.ok(!promptNoSub.includes('本区各子区实况:'), 'Sub-region summary omits cleanly when subRegionBrief=false');
  assert.strictEqual(loadSubRegionBrief({ localStorage: { getItem: () => null } }), true, 'subRegionBrief defaults to enabled');
  const srTok = {};
  const srHost = { localStorage: { getItem: k => srTok[k] || null, setItem: (k, v) => { srTok[k] = String(v); } } };
  saveSubRegionBrief(srHost, false);
  assert.strictEqual(loadSubRegionBrief(srHost), false, 'Persists subRegionBrief toggle');
});

test('v1.5.1: Sub-Region Exclusions & Broad Aliases, Dawn Glow Gate, <gametxt> Thinking Strip and Codex Mutual Exclusion', () => {
  const { buildCompactSnapshot } = require('../src/bridge');
  const { matchEntryCondition } = require('../src/engine');

  // 1. Sub-region parsing: 台风 & 太阳雨 must NOT falsely lock inland augustium_capital via '帝国', while exclusions after ; / () work accurately
  const loreCheck = parseLoreEntries([
    { comment: '[DLC][灾厄][台风]', enabled: true, content: '灾厄天象-台风:\n  常见地带: 索伦蒂斯王国沿海与海岛、兽族南境海岸、无尽树海东岸、帝国索莱尔省沿海与辰钟省东南边缘\n  景象: 巨型热带气旋席卷近海。' },
    { comment: '[DLC][天气][太阳雨]', enabled: true, content: '自然天象-太阳雨:\n  常见地带: 帝国平原与丘陵（如红叶镇、索莱尔省）及索伦蒂斯王国局部\n  景象: 晴日忽落细雨。' },
    { comment: '[DLC][天气][星砂夜]', enabled: true, content: '星穹天象-星砂夜:\n  出现条件: 全大陆皆有可能；悲鸣沼泽亦不可见；诺斯加德白港亦不可见\n  景象: 星砂浮空。' },
    { comment: '[DLC][天气][霞光]', enabled: true, content: '自然天象-霞光:\n  出现条件: 清晨或黄昏晴间少云天幕\n  景象: 漫天赤金流霞。' }
  ]);
  const typhoon = loreCheck.byName['台风'];
  assert.ok(typhoon.subRegionIds && typhoon.subRegionIds.includes('augustium_chiyuan') && !typhoon.subRegionIds.includes('augustium_capital'), '台风 targets coastal 索莱尔 instead of inland 帝都');
  const sunRain = loreCheck.byName['太阳雨'];
  assert.strictEqual(sunRain.subRegionIds, null, '太阳雨 ignores parenthetical （如红叶镇、索莱尔省） example list and broad 帝国 alias');
  const starSand = loreCheck.byName['星砂夜'];
  assert.ok(!starSand.regionIds.includes('wailing_swamp') && starSand.regionIds.includes('nosgard'), 'Semicolon-separated exclusion strips 悲鸣沼泽 macro-region while keeping 诺斯加德');
  assert.ok(starSand.subRegionIds && !starSand.subRegionIds.includes('nosgard_whiteport') && starSand.subRegionIds.includes('nosgard_frostcoast'), 'Sub-region exclusion after semicolon strips 白港 from subRegionIds');

  const chiyuanMeta = REGIONS.find(r => r.id === 'augustium').subRegions.find(sr => sr.id === 'augustium_chiyuan');
  assert.ok(chiyuanMeta.notes.includes('索莱尔') && chiyuanMeta.notes.includes('沿海'), 'regions.js aligns 索莱尔 coastal geography');

  // 2. 霞光 / 绚丽霞光 gate + <gametxt> nested non-narrative block stripping
  const glowEntry = loreCheck.byName['霞光'];
  const regAug = REGIONS.find(r => r.id === 'augustium');
  assert.strictEqual(matchEntryCondition(glowEntry, regAug, { month: 4, periodId: 'noon', weekdayChar: '一' }, { kind: 'clear' }, { effectiveTemp: 50, effectiveMoist: 50, effectiveMagic: 50 }, { eternalNight: false, blueMoon: {} }), false, '霞光 blocked at noon');
  assert.strictEqual(matchEntryCondition(glowEntry, regAug, { month: 4, periodId: 'dusk', weekdayChar: '一' }, { kind: 'storm' }, { effectiveTemp: 50, effectiveMoist: 50, effectiveMagic: 50 }, { eternalNight: false, blueMoon: {} }), false, '霞光 blocked during storm');
  assert.strictEqual(matchEntryCondition(glowEntry, regAug, { month: 4, periodId: 'dusk', weekdayChar: '一' }, { kind: 'partly', justCleared: true }, { effectiveTemp: 50, effectiveMoist: 50, effectiveMagic: 50 }, { eternalNight: false, blueMoon: {} }), true, '霞光 allowed at clear/partly dusk after precipitation clears');

  const stripped = extractNarrativeBodyForCodex(
    '<gametxt><thinking>推演『地动』</thinking><cot>不应解锁『星环连闪』</cot><reasoning>假设『台风』</reasoning><details><summary>设定</summary>『极光爆发』</details>傍晚天际涌现『霞光』。</gametxt>'
  );
  assert.ok(stripped.includes('『霞光』') && !stripped.includes('地动') && !stripped.includes('星环连闪') && !stripped.includes('台风') && !stripped.includes('极光爆发'), 'Strips <thinking>/<cot>/<reasoning>/<details> inside <gametxt> cleanly');

  // 3. buildCompactSnapshot keeps subRegions metadata (notes, tempLabel, moistLabel, axes) for the sub-region drawer
  const fullSnap = computeWorldWeather({
    seed: 'v151-audit-seed',
    worldTime: '复兴纪元488年-4月-10日-星期二-18:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    loreCatalog: loreCheck
  });
  const compact = buildCompactSnapshot(fullSnap);
  const augSubs = compact.regions.augustium.subRegions;
  assert.ok(Array.isArray(augSubs) && augSubs[0].notes && augSubs[0].tempLabel && augSubs[0].moistLabel && augSubs[0].axes, 'Compact snapshot preserves subRegion notes, labels & 3 axes');

  const mkEl5 = (tag, docRef) => {
    const node = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      style: { _props: {}, setProperty(k, v) { this._props[k] = v; }, getPropertyValue(k) { return this._props[k] || ''; } },
      attrs: {},
      children: [],
      parentElement: null,
      isConnected: true,
      _listeners: {},
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); }
      },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') docRef._byId[v] = this; },
      getAttribute(k) { return this.attrs[k] || null; },
      addEventListener(t, fn) { if (!this._listeners[t]) this._listeners[t] = []; this._listeners[t].push(fn); },
      removeEventListener() {},
      dispatch(t, ev) { (this._listeners[t] || []).forEach(fn => fn(ev)); },
      appendChild(ch) { ch.parentElement = this; this.children.push(ch); return ch; },
      getBoundingClientRect() {
        return this === node.parentElement ? { left: 0, top: 0, width: 1000, height: 800 } : { left: 700, top: 10, width: 220, height: 34 };
      },
      remove() { this.isConnected = false; },
      set innerHTML(v) {
        this._html = String(v || '');
        this._cache = {};
      },
      get innerHTML() { return this._html || ''; },
      querySelector(sel) {
        if (sel === '[data-aw-resize]') return this._html && this._html.includes('data-aw-resize') ? (this._cache.resize || (this._cache.resize = mkEl5('div', docRef))) : null;
        if (sel === '[data-aw-sr-close]') return this._cache.srClose || (this._cache.srClose = mkEl5('button', docRef));
        return null;
      },
      querySelectorAll() { return []; }
    };
    return node;
  };
  const d5 = {
    _byId: {},
    _listeners: {},
    createElement(tag) { return mkEl5(tag, this); },
    getElementById(id) { return this._byId[id] || null; },
    addEventListener(t, fn) { if (!this._listeners[t]) this._listeners[t] = []; this._listeners[t].push(fn); },
    removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(f => f !== fn); },
    emitDoc(t, ev) { (this._listeners[t] || []).forEach(fn => fn(ev)); }
  };
  let closedMemoCount = 0;
  const ui5Ls = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
  const parent5 = mkEl5('div', d5);
  parent5.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800 });
  const ui5 = createMapUiController({ document: d5, localStorage: ui5Ls }, {
    scriptVersion: '1.5.1',
    computeFallback: () => compact,
    getCatalog: () => loreCheck,
    onCloseMemoBook: () => { closedMemoCount += 1; }
  });
  ui5.UI.doc = d5;
  ui5.UI.canvas = mkEl5('div', d5);
  ui5.UI.snapshot = compact;
  ui5.UI.forecastMode = true;
  ui5.UI.toolbar = mkEl5('div', d5); parent5.appendChild(ui5.UI.toolbar);
  ui5.UI.astroBar = mkEl5('div', d5); parent5.appendChild(ui5.UI.astroBar);
  ui5.UI.sovereignBanner = mkEl5('div', d5); parent5.appendChild(ui5.UI.sovereignBanner);
  ui5.UI.detailCard = mkEl5('div', d5); parent5.appendChild(ui5.UI.detailCard);
  ui5.UI.subRegPop = mkEl5('div', d5); parent5.appendChild(ui5.UI.subRegPop);
  ui5.UI.settingsPop = mkEl5('div', d5); parent5.appendChild(ui5.UI.settingsPop);
  ui5.UI.codexModal = mkEl5('div', d5); parent5.appendChild(ui5.UI.codexModal);

  // Open subReg -> then openCodexForTerm -> mutual exclusion closes subReg & memoBook
  ui5.UI.subRegOpen = true;
  ui5.notifyUpdated();
  assert.ok(ui5.UI.subRegPop.innerHTML.includes('aw-subreg-bars') && ui5.UI.subRegPop.innerHTML.includes('center王都'.replace('center', '中心')), 'Sub-region drawer renders rich notes & compact 3-axis bars');
  ui5.openCodexForTerm('霞光');
  assert.strictEqual(ui5.UI.subRegOpen, false, 'Mutual exclusion closes subRegPop when Codex opens');
  assert.ok(closedMemoCount >= 1, 'Mutual exclusion invokes onCloseMemoBook');
  ui5.destroy();
});

test('Regression: generic settlement lore, CoT stripping, DOM reasoning skip, storage priority and deep-merge tombstones', () => {
  const settlement = parseLoreEntries([{
    comment: '[DLC][灾厄][黑色地狱]', enabled: true,
    content: '灾厄天象-黑色地狱:\n  常见地带: 城镇、城市、主城、聚落\n  景象: 黑霾'
  }]);
  assert.ok(settlement.byName['黑色地狱'].regionIds.includes('augustium'), '城镇类区域描述 maps to human macro regions');

  assert.strictEqual(extractNarrativeBodyForCodex('<think>『流星雨』</think>正文'), '正文', 'closed think block is excluded');
  assert.strictEqual(extractNarrativeBodyForCodex('<analysis>『流星雨』'), '', 'truncated analysis block is excluded');
  assert.strictEqual(extractNarrativeBodyForCodex('<details><summary>标题</summary>『流星雨』</details>正文'), '正文', 'nested details and summary are removed as one non-narrative block');
  const reasoning = { nodeType: 1, tagName: 'DIV', classList: { contains: c => c === 'mes_reasoning' }, parentNode: null };
  const hiddenText = { nodeType: 3, parentNode: reasoning, parentElement: reasoning };
  assert.strictEqual(isNodeSkipped(hiddenText), true, 'common reasoning container is skipped by DOM scanner');

  const topStore = { getItem: () => 'realism', setItem() {} };
  const frameStore = { getItem: () => 'atmosphere', setItem() {} };
  assert.strictEqual(loadRealismMode({ top: { localStorage: topStore }, localStorage: frameStore }), 'realism', 'top localStorage has one consistent priority');

  const deepMerge = (dst, src) => Object.keys(src).forEach(k => {
    if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) {
      if (!dst[k] || typeof dst[k] !== 'object') dst[k] = {};
      deepMerge(dst[k], src[k]);
    } else dst[k] = src[k];
  });
  const vars = { astaria_weather_history: {}, astaria_weather_codex: { unlocked: { Old: { syncedFromMemo: true } } } };
  const host = { getVariables: () => vars, insertOrAssignVariables: p => deepMerge(vars, p) };
  const snap = computeWorldWeather({ seed: 'history-regression', worldTime: '复兴纪元488年-4月-8日-星期三-12:00', worldLocation: '奥古斯提姆-艾瑟嘉德', loreCatalog: parseLoreEntries([]), statData: { 事件: { 信号: [] } } });
  for (let i = 0; i < 125; i++) saveWeatherToChat(host, i, snap);
  const liveHistory = Object.values(vars.astaria_weather_history).filter(Boolean);
  assert.strictEqual(liveHistory.length, 120, 'deep-merge history keeps exactly 120 live floors');
  vars.astaria_weather_memo = { order: ['Old'], entries: { Old: { name: 'Old', firstAt: '1日' } }, syncCodex: true };
  applyMemoCodexSync(host, false);
  assert.strictEqual(memoStorageLoadCodex(host).unlocked.Old, undefined, 'deep-merge codex deletion does not resurrect stale entry');
});

test('v1.5.2: Sub-Region Ground Truth, Phenomenon Base Override, 5 Consistency Fixes, Token Pruning & Mute/Disabled Star Filtering', () => {
  // 1. Sub-region as single ground truth + distinct sub-region forecast schedules (渡鸦港沿海 vs 铁炉堡)
  const augRavenSnap = computeWorldWeather({
    seed: 'sub-truth-1',
    worldTime: '复兴纪元488年-7月-10日-星期二-14:00',
    worldLocation: '奥古斯提姆帝国-渡鸦港',
    loreCatalog: parseLoreEntries([])
  });
  const augForgeSnap = computeWorldWeather({
    seed: 'sub-truth-1',
    worldTime: '复兴纪元488年-7月-10日-星期二-14:00',
    worldLocation: '奥古斯提姆帝国-铁炉堡',
    loreCatalog: parseLoreEntries([])
  });
  assert.deepStrictEqual(augRavenSnap.currentRegion.base, augRavenSnap.currentSubRegion.base, 'Macro currentRegion.base equals currentSubRegion.base with zero split-brain');
  assert.deepStrictEqual(augRavenSnap.currentRegion.axes, augRavenSnap.currentSubRegion.axes, 'Macro currentRegion.axes equals currentSubRegion.axes');
  assert.deepStrictEqual(augForgeSnap.currentRegion.base, augForgeSnap.currentSubRegion.base, 'Forge macro base equals Forge sub-region base');
  assert.notStrictEqual(augRavenSnap.currentRegion.activeSubRegionId, augForgeSnap.currentRegion.activeSubRegionId, 'Different sub-regions within same macro-region preserve independent forecast tracks');
  const augRegMeta = REGIONS.find(r => r.id === 'augustium');
  const ravenDelta = augRegMeta.subRegions.find(s => s.id === 'augustium_raven').axisDelta;
  const forgeDelta = augRegMeta.subRegions.find(s => s.id === 'augustium_forge').axisDelta;
  assert.ok(ravenDelta.moist > forgeDelta.moist && forgeDelta.temp > ravenDelta.temp, 'Coastal vs Forge microclimate offsets pull weather axes in physically consistent directions');

  // 2. Sudden phenomenon / disaster overrides base weather cleanly while preserving original forecast
  const ovClear = resolvePhenomenonBaseOverride(
    { name: '暴风雪', kind: 'region', entry: { weatherCondition: 'snow_or_cold' } },
    { label: '晴朗', kind: 'clear', icon: 'sun' },
    { periodId: 'noon' },
    { arcticWhiteNight: false, eternalNight: false }
  );
  assert.strictEqual(ovClear.label, '暴风雪');
  assert.strictEqual(ovClear.kind, 'storm');
  assert.strictEqual(ovClear.overriddenFrom, '晴朗', 'Phenomenon override retains original forecasted sky in overriddenFrom');

  const ovTyphoon = resolvePhenomenonBaseOverride(
    { name: '台风', kind: 'disaster', entry: { weatherCondition: 'wind' } },
    { label: '晴微风', kind: 'clear', icon: 'partly' },
    { periodId: 'noon' },
    { arcticWhiteNight: false, eternalNight: false }
  );
  assert.strictEqual(ovTyphoon.label, '狂风暴雨');
  assert.strictEqual(ovTyphoon.overriddenFrom, '晴微风');

  // 3. Arctic White Night forbids night-sky labels (even at high humidity) & blocks night-only phenomena
  const whiteNightCatalog = parseLoreEntries([
    { comment: '[DLC][天气][流星雨]', enabled: true, content: '星穹天象-流星雨:\n  出现条件: 全大陆晴夜可见\n  景象: 流星划破夜空。' },
    { comment: '[DLC][天气][银叶潮]', enabled: true, content: '奇幻天象-银叶潮:\n  触发时段: 夜晚\n  常见地带: 诺斯加德\n  景象: 银叶入夜浮空。' }
  ]);
  const whiteSnap = computeWorldWeather({
    seed: 'wn-test-high-moist',
    worldTime: '复兴纪元488年-6月-12日-星期四-22:00',
    worldLocation: '诺斯加德-白港',
    mageBias: { temp: 0, moist: 35, magic: 0 },
    loreCatalog: whiteNightCatalog
  });
  const whiteLabel = whiteSnap.currentRegion.base.label;
  assert.ok(!/星夜|夜空|暗夜|晦夜/.test(whiteLabel), `White Night forbids night labels (got: ${whiteLabel})`);
  const regNos = REGIONS.find(r => r.id === 'nosgard');
  const dtWn = { month: 6, periodId: 'night', weekdayChar: '四' };
  const celWn = { eternalNight: false, arcticWhiteNight: true, blueMoon: {}, silverMoon: {}, ringVisible: false };
  assert.strictEqual(matchEntryCondition(whiteNightCatalog.byName['流星雨'], regNos, dtWn, { kind: 'clear' }, { effectiveTemp: 30, effectiveMoist: 30, effectiveMagic: 50 }, celWn), false, 'White Night blocks celestial流星雨');
  assert.strictEqual(matchEntryCondition(whiteNightCatalog.byName['银叶潮'], regNos, dtWn, { kind: 'clear' }, { effectiveTemp: 42, effectiveMoist: 40, effectiveMagic: 55 }, celWn), false, 'White Night blocks night-only phenomena');

  // 4. Precipitation & fog display moisture clamps at >= 微润
  assert.strictEqual(resolveDisplayMoistLabel({ label: '阵雨', kind: 'rain' }, { moistTier: -2 }), '微润', 'Rain clamps 极燥 display moisture up to 微润');
  assert.strictEqual(resolveDisplayMoistLabel({ label: '浓雾', kind: 'mist' }, { moistTier: -1 }), '微润', 'Mist clamps 干爽 display moisture up to 微润');
  assert.strictEqual(resolveDisplayMoistLabel({ label: '沙尘暴', kind: 'storm' }, { moistTier: -2 }), '极燥', 'Arid sandstorm preserves 极燥');

  // 5. Sanctuary inversion + Global mana resonance conflict avoidance + 祝圣恩典日/地动/帝都 cleanup + muted star hiding
  const sancSnap = computeWorldWeather({
    seed: 'sanc-invert-1',
    worldTime: '复兴纪元488年-12月-10日-星期一-14:00',
    worldLocation: '伯伦斯法环-雾晶港-雾晶学院结界内',
    statData: { 事件: { 随机灾厄: { 状态: '持续中', 当前灾厄: '三色海雾登陆', 所属地区: '雾晶港' }, 信号: [] } },
    loreCatalog: parseLoreEntries([
      { comment: '[DLC][天气][魔力涨潮]', enabled: true, content: '魔力天象-魔力涨潮:\n  触发倾向: 15日\n  景象: 魔力大涨。' },
      { comment: '[DLC][天气][魔力失衡]', enabled: true, content: '魔力天象-魔力失衡:\n  常见地带: 全大陆各地\n  景象: 魔力乱流。' }
    ])
  });
  const sancPrompt = buildPromptText(sancSnap);
  assert.ok(sancPrompt.includes('结界内: 恒温常润(雾晶学院结界庇护生效中; 城外:'), 'Sanctuary prompt puts 恒温常润 primary and pushes outside storm/disaster to secondary');

  const dSanc = { _byId: {}, createElement() { return { style: { setProperty() {} }, classList: { add() {}, remove() {} }, setAttribute() {}, addEventListener() {}, appendChild() {}, querySelector() { return null; }, querySelectorAll() { return []; }, set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h || ''; } }; } };
  const uiSanc = createMapUiController({ document: dSanc }, { scriptVersion: '1.5.2', computeFallback: () => sancSnap });
  uiSanc.UI.doc = dSanc;
  uiSanc.UI.canvas = dSanc.createElement('div');
  uiSanc.UI.detailCard = dSanc.createElement('div');
  uiSanc.UI.snapshot = sancSnap;
  uiSanc.UI.modMapView = true;
  uiSanc.UI.forecastMode = true;
  uiSanc.UI.selectedRegionId = 'bernes_fog';
  uiSanc.notifyUpdated();
  assert.ok(uiSanc.UI.detailCard.innerHTML.includes('<b>结界内：恒温常润') && uiSanc.UI.detailCard.innerHTML.includes('aw-sanctuary-out-note'), 'UI DetailCard renders Sanctuary primary header and muted outside weather note');
  uiSanc.destroy();

  // Global mana resonance filters conflicting local mana imbalance
  const tideCat = parseLoreEntries([
    { comment: '[DLC][天气][魔力涨潮]', enabled: true, content: '魔力天象-魔力涨潮:\n  景象: 全域涨潮。' },
    { comment: '[DLC][天气][魔力失衡]', enabled: true, content: '魔力天象-魔力失衡:\n  常见地带: 全大陆各地\n  景象: 失衡。' }
  ]);
  const tideCands = evaluateRegionCandidates(
    REGIONS[0],
    { month: 3, periodId: 'night', weekdayChar: '一', totalDays: 14, totalSlots: 59 },
    { kind: 'clear', label: '晴朗', icon: 'clear_night' },
    { effectiveTemp: 50, effectiveMoist: 50, effectiveMagic: 80 },
    { eternalNight: false, arcticWhiteNight: false, blueMoon: { manaTide: true, manaEbb: false }, silverMoon: {}, meteorPeak: false },
    tideCat, [], null, null, null, null
  );
  assert.ok(!tideCands.some(c => c.name === '魔力失衡'), 'Global 魔力涨潮 suppresses conflicting local 魔力失衡');

  // Regions & WorldBook sweep alignment checks
  const capMeta = REGIONS.find(r => r.id === 'augustium').subRegions.find(sr => sr.id === 'augustium_capital');
  assert.equal(resolveLocation('奥古斯提姆帝国-红丘省').subRegionId,'augustium_redhill',capMeta.id);
  const regSteppe = REGIONS.find(r => r.id === 'beast_steppe');
  const eqCat = parseLoreEntries([
    { comment: '[DLC][天气][地动]', enabled: true, content: '奇幻天象-地动:\n  显现地带: 暴风沙漠全境、风语草原北缘\n  景象: 沙丘微震。' },
    { comment: '[DLC][天气][祝圣恩典日]', enabled: true, content: '元素天象-祝圣恩典日:\n  触发倾向: 礼拜日（星期日）以圣日镇及各大教堂修道院上空最为显著\n  景象: 金尘洒下。' }
  ]);
  assert.strictEqual(matchEntryCondition(eqCat.byName['地动'], regSteppe, { month: 4, periodId: 'noon', weekdayChar: '一' }, { kind: 'clear' }, { effectiveTemp: 60, effectiveMoist: 40, effectiveMagic: 50 }, { eternalNight: false, blueMoon: {} }, { subRegionId: 'beast_windwhisper' }), true, '地动 aligns with 风语草原 (beast_steppe)');
  assert.strictEqual(eqCat.byName['祝圣恩典日'].subRegionIds, null, '祝圣恩典日 rhetorical example clause does not narrow-lock subRegionIds');

  // Celestial details are supplied only by the read-only ephemeris DTO, never weather injection.
  const starCat = parseLoreEntries([
    { comment: '[DLC][天气][天帷大彗]', enabled: true, content: '星穹天象-天帷大彗:\n  观察手记: 观察手记第一视角文本。\n  景象: 三色巨尾。\n  常见地带: 全大陆各地' },
    { comment: '[DLC][天气][流星雨]', enabled: false, content: '星穹天象-流星雨:\n  景象: 漫天流星。' }
  ]);
  const starSnap = computeWorldWeather({
    seed: 'star-mute-check',
    worldTime: '复兴纪元488年-3月-12日-星期一-21:00',
    worldLocation: '奥古斯提姆-艾瑟嘉德',
    mutedNames: ['天帷大彗'],
    loreCatalog: starCat
  });
  const starPrompt = buildPromptText(starSnap, { loreCatalog: starCat });
  assert.ok(!starPrompt.includes('星穹节点') && !starPrompt.includes('参考星穹节点') && !starPrompt.includes('天帷大彗:'), 'legacy hardcoded celestial notes are absent from weather injection');

  // 6. <weather_lore> whitelist pruning & floor-aware deduplication (2-3 turn follow-up + delete/reroll safety)
  const sampleLore = {
    name: '绚丽霞光',
    content: [
      '自然天象-绚丽霞光:',
      '  天象层级: region',
      '  预报简介: 短简介',
      '  常见地带: 全大陆各地',
      '  触发时段: 清晨、黄昏',
      '  观察手记: "抬头望向暮云的瞬间，仿佛金红与紫罗兰同时倾泻。"',
      '  景象: "云霞铺满天际。"',
      '  旅途钩子: "旅人常在桥头驻足。"'
    ].join('\n')
  };
  const pruned = formatWeatherLoreForPrompt(sampleLore);
  assert.ok(!pruned.includes('观察手记:') && pruned.includes('景象:') && pruned.includes('旅途钩子:') && !pruned.includes('常见地带:') && !pruned.includes('天象层级:') && !pruned.includes('预报简介:'), 'formatWeatherLoreForPrompt whitelists narrative fields & strips metadata');

  const dedupHistVars = {};
  const dedupHost = {
    getVariables: () => dedupHistVars,
    insertOrAssignVariables: p => Object.assign(dedupHistVars, p),
    localStorage: { getItem: () => null, setItem() {} }
  };
  const loreSnap = {
    version: '1.5.2',
    time: augRavenSnap.time,
    celestial: augRavenSnap.celestial,
    upcomingCelestial: [],
    hiddenLoreNames: [],
    location: augRavenSnap.location,
    currentRegion: Object.assign({}, augRavenSnap.currentRegion, {
      special: { kind: 'region', name: '绚丽霞光', summary: '云霞', entry: sampleLore },
      candidates: [], subRegions: []
    }),
    regions: { augustium: augRavenSnap.currentRegion },
    globalPhenomena: []
  };
  saveWeatherToChat(dedupHost, 10, loreSnap);
  const msg10Prompt = dedupHistVars.astaria_weather_inject.text;
  assert.ok(msg10Prompt.includes('景象:') && !msg10Prompt.includes('续效：'), 'First floor emits full pruned <weather_lore>');
  saveWeatherToChat(dedupHost, 11, loreSnap);
  const msg11Prompt = dedupHistVars.astaria_weather_inject.text;
  assert.ok(!msg11Prompt.includes('续效：') && !msg11Prompt.includes('观察手记:'), 'v2.1 removes consecutive-floor continuation shorthand');
  // Reroll at msgId=10 only reads history < 10 -> re-emits full <weather_lore>
  saveWeatherToChat(dedupHost, 10, loreSnap);
  assert.ok(dedupHistVars.astaria_weather_inject.text.includes('景象:'), 'Reroll/deleted floor recalculates strictly from < curMsgId without losing full lore');
});

test('v1.5.5: Layout editor, shared corner windows, module controls, memo entry, Sovereign pill, and minimalist Almanac', async () => {
  const loaderPath = path.join(__dirname, '..', 'dist', '阿斯塔利亚 · 世界 [云端热更加载器].json');
  const playerPath = path.join(__dirname, '..', 'dist', '阿斯塔利亚 · 世界.json');
  const devPath = path.join(__dirname, '..', 'dist', '阿斯塔利亚 · 世界 [开发版].json');
  const rootPlayerPath = path.join(__dirname, '..', '阿斯塔利亚 · 世界.json');
  const rootDevPath = path.join(__dirname, '..', '阿斯塔利亚 · 世界 [开发版].json');
  const rootLoaderPath = path.join(__dirname, '..', '阿斯塔利亚 · 世界 [云端热更加载器].json');

  // 1. Release version and byte-for-byte player artifact consistency.
  assert.deepStrictEqual(fs.readFileSync(playerPath), fs.readFileSync(rootPlayerPath), 'Root player JSON matches dist/');
  assert.deepStrictEqual(
    fs.readFileSync(path.join(__dirname, '..', 'dist', 'astaria-weather.bundle.js')),
    fs.readFileSync(path.join(__dirname, '..', 'astaria-weather.bundle.js')),
    'Root player bundle matches dist/'
  );
  const distManifest = fs.readFileSync(path.join(repoRoot, 'dist', 'version.json'));
  assert.deepStrictEqual(distManifest, fs.readFileSync(path.join(repoRoot, 'version.json')), 'Root release manifest matches dist/');
  assert.deepStrictEqual(JSON.parse(distManifest.toString('utf8')), {
    scriptVersion: SCRIPT_VERSION, worldbookVersion: '2.2.4', minWorldbookVersion: '2.0.0'
  });
  const devJsonBytes = fs.readFileSync(devPath);
  if (fs.existsSync(rootDevPath)) {
    assert.deepStrictEqual(devJsonBytes, fs.readFileSync(rootDevPath), 'Root dev JSON matches dist/');
  }
  const loaderJsonBytes = fs.readFileSync(loaderPath);
  if (fs.existsSync(rootLoaderPath)) {
    assert.deepStrictEqual(loaderJsonBytes, fs.readFileSync(rootLoaderPath), 'Root loader JSON matches dist/');
  }
  const loaderJson = JSON.parse(loaderJsonBytes.toString('utf8'));
  assert.strictEqual(loaderJson.name, '阿斯塔利亚 · 世界 [云端热更加载器]');
  assert.ok(loaderJson.content.includes(`const DEFAULT_VER = '${SCRIPT_VERSION}';`), 'Cloud loader targets current script version');

  const testCat = parseLoreEntries([
    { comment: '[DLC][天气][生之雨]', enabled: true, content: '元素天象-生之雨:\n  适用大区: 奥古斯提姆帝国\n  预报简介: 翡翠微光雨丝洒落。\n  景象: 细密温软的雨丝斜斜洒下。' },
    { comment: '[DLC][天气][星钟归中]', enabled: true, content: '星穹天象-星钟归中:\n  景象: 双星重合悬于天顶。' }
  ]);
  const snapTier3 = computeWorldWeather({
    seed: 'v153-tier3',
    worldTime: '复兴纪元488年-3月-12日-星期一-14:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    loreCatalog: testCat,
    statData: { 主角: { 生命层级: '第三层级/高阶', 登神长阶: { 是否开启: false } } }
  });
  assert.strictEqual(snapTier3.version, SCRIPT_VERSION, 'Engine snapshot emits current version');
  assert.strictEqual(snapTier3.ascension.active, false, 'Tier 3 protagonist has ascension.active = false');

  const snapTier6 = computeWorldWeather({
    seed: 'v153-tier6',
    worldTime: '复兴纪元488年-3月-12日-星期一-14:00',
    worldLocation: '奥古斯提姆帝国-艾瑟嘉德',
    loreCatalog: testCat,
    statData: { 主角: { 生命层级: '第六层级/神灵', 登神长阶: { 是否开启: true, 神位: '晨星守望者' } } }
  });
  assert.strictEqual(snapTier6.ascension.active, true, 'Tier 6 protagonist activates ascension');

  // Rich mock DOM helper for full interactive testing
  function mkNode(tag, docRef) {
    const attrs = {};
    const children = [];
    let _html = '';
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      style: {
        _vars: {},
        setProperty(k, v) { this[k] = String(v); this._vars[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || this[k] || ''; },
        removeProperty(k) { delete this[k]; delete this._vars[k]; }
      },
      dataset: {},
      attributes: attrs,
      children,
      parentElement: null,
      isConnected: true,
      textContent: '',
      value: '',
      _listeners: {},
      get id() { return attrs.id || ''; },
      set id(v) { attrs.id = String(v); if (docRef && docRef._byId) docRef._byId[String(v)] = el; },
      get className() { return attrs.class || ''; },
      set className(v) { el.setAttribute('class', v); },
      classList: {
        _s: new Set(),
        add(c) { this._s.add(c); attrs.class = Array.from(this._s).join(' '); },
        remove(c) { this._s.delete(c); attrs.class = Array.from(this._s).join(' '); },
        contains(c) { return this._s.has(c); }
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'id' && docRef && docRef._byId) docRef._byId[String(v)] = el;
        if (k === 'class') el.classList._s = new Set(String(v).split(/\s+/).filter(Boolean));
      },
      getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
      appendChild(c) { c.parentElement = el; children.push(c); return c; },
      insertBefore(c) { c.parentElement = el; children.unshift(c); return c; },
      remove() {
        el.isConnected = false;
        if (el.parentElement) {
          const siblings = el.parentElement.children;
          const index = siblings.indexOf(el);
          if (index !== -1) siblings.splice(index, 1);
          el.parentElement = null;
        }
        if (docRef && docRef._byId[el.id] === el) delete docRef._byId[el.id];
      },
      addEventListener(t, fn) { (el._listeners[t] = el._listeners[t] || []).push(fn); },
      removeEventListener(t, fn) { if (el._listeners[t]) el._listeners[t] = el._listeners[t].filter(x => x !== fn); },
      getBoundingClientRect: () => ({ left: 600, top: 20, width: 220, height: 40 }),
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const parts = String(sel).split(',').map(s => s.trim()).filter(Boolean);
        const matchOne = (node, s) => {
          if (s.startsWith('#')) return node.id === s.slice(1);
          if (s.startsWith('.')) return node.classList && node.classList.contains(s.slice(1));
          const m = s.match(/^\[([a-zA-Z0-9_-]+)(?:(\^=|=)"([^"]*)")?\]$/);
          if (m) {
            // Attribute selectors match elements, not the text nodes in this fixture's children array.
            const g = node.getAttribute?.(m[1]);
            if (g == null) return false;
            if (!m[2]) return true;
            if (m[2] === '=') return g === m[3];
            if (m[2] === '^=') return g.startsWith(m[3]);
          }
          return false;
        };
        const walk = n => {
          for (const c of (n.children || [])) {
            if (parts.some(p => matchOne(c, p))) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return _html; },
      set(val) {
        _html = String(val || '');
        children.length = 0;
        const re = /<(button|div|span|input|textarea|details|summary|sup|img)\b([^>]*)>/gi;
        let m;
        while ((m = re.exec(_html)) !== null) {
          const ch = mkNode(m[1], docRef);
          const are = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
          let am;
          while ((am = are.exec(m[2])) !== null) ch.setAttribute(am[1], am[2]);
          el.appendChild(ch);
        }
      }
    });
    return el;
  }

  const makeDoc = () => {
    const d = {
      _byId: {},
      _listeners: {},
      createElement: t => mkNode(t, d),
      createElementNS: (_ns, t) => mkNode(t, d),
      getElementById(id) { return this._byId[id] || this.documentElement.querySelector('#' + id); },
      querySelector(s) { return this.documentElement.querySelector(s); },
      querySelectorAll(s) { return this.documentElement.querySelectorAll(s); },
      addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(x => x !== fn); },
      emit(t, ev) { (this._listeners[t] || []).forEach(fn => fn(ev)); }
    };
    d.defaultView = { innerWidth: 1280, innerHeight: 800, getComputedStyle: () => ({ fontFamily: '"PingFang SC", sans-serif' }) };
    d.documentElement = mkNode('html', d);
    d.head = mkNode('head', d);
    d.body = mkNode('body', d);
    d.documentElement.appendChild(d.head);
    d.documentElement.appendChild(d.body);
    return d;
  };

  // 2. Module names, modMemoBook default OFF + pre-1.5.3 migration + explicit user opt-in preservation
  const lsFresh = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
  const doc1 = makeDoc();
  let syncedFloatFs = 15;
  let chasedSet = new Set();
  let blkSet = new Set();
  let muteSet = new Set();
  let poolPol = { unlockedMode: 'normal', hideSeenOnMap: false };
  const creatureEntries = parseCreatureEntries(creatureBook);
  const illustrated = creatureEntries.find(entry => entry.name === '霞翼蝶');
  if (hasIllustratedCreatureBook) {
    assert.match(illustrated.imageUrl, /^https:\/\//, 'The real illustrated book supplies the butterfly image');
  } else {
    assert.equal(illustrated.imageUrl, '', 'The original source has no illustration');
    // Explicit test-only renderer input; the historical book itself stays unmodified.
    illustrated.imageUrl = 'https://images.example.test/butterfly.webp';
  }
  const creatureSnapshot = ecologyFixture('精灵王庭-艾尔文海姆');
  const creaturePool = computeCreaturePool(creatureEntries, creatureSnapshot, { enabled: true });
  assert.ok(creaturePool.rows.find(row => row.entry === illustrated).probability > 0, 'The butterfly must be eligible at the radar test site');
  const creatureState = { enabled: true, entries: creatureEntries, rows: creaturePool.rows, poolSummary: creaturePool };
  const ctrlFresh = createMapUiController({ document: doc1, localStorage: lsFresh }, {
    scriptVersion: '1.5.5',
    computeFallback: () => snapTier3,
    getCreatureState: () => creatureState,
    getCatalog: () => testCat,
    getCodex: () => ({ unlocked: { '生之雨': { firstAt: '3月12日', region: '帝国腹地' } } }),
    getBlacklist: () => Array.from(blkSet),
    toggleBlacklist: nm => { if (blkSet.has(nm)) blkSet.delete(nm); else { blkSet.add(nm); muteSet.delete(nm); } return { blacklisted: blkSet.has(nm) }; },
    getMutedPool: () => Array.from(muteSet),
    toggleMutedPool: nm => { if (muteSet.has(nm)) muteSet.delete(nm); else { muteSet.add(nm); blkSet.delete(nm); } return { muted: muteSet.has(nm) }; },
    getChasePins: () => ({ items: Array.from(chasedSet).map(name => ({ name, regionId: '__all__', activeFromMsgId: 1 })) }),
    toggleChasePin: nm => { if (chasedSet.has(nm)) chasedSet.delete(nm); else { chasedSet.add(nm); blkSet.delete(nm); muteSet.delete(nm); } return { pinned: chasedSet.has(nm) }; },
    getPoolPolicy: () => poolPol,
    setPoolPolicy: p => { Object.assign(poolPol, p); return poolPol; },
    onOpenMemoBook: () => { throw new Error('Non-wand memo entry should never exist'); },
    onTextFloatFontSizeChanged: fs => { syncedFloatFs = fs; }
  });
  assert.strictEqual(ctrlFresh.UI.modMemoBook, false, 'Fresh install defaults modMemoBook to false');
  assert.strictEqual(ctrlFresh.UI.toolbarCollapsed, true, 'Fresh install defaults toolbarCollapsed to true');
  assert.strictEqual(ctrlFresh.UI.textFloatFontSize, 15, 'Fresh install defaults textFloatFontSize to 15px');

  // Legacy v1.5.2 prefs without prefsVer/memoExplicit must migrate modMemoBook -> false
  const lsLegacy = {
    _m: { '__astaria_weather_prefs__': JSON.stringify({
      iconMode: 'svg',
      modMemoBook: true,
      hudPos: { toolbar: { x: 8, y: 690 }, subreg: { x: 8, y: 640 }, settings: { x: 760, y: 640 } }
    }) },
    getItem(k) { return this._m[k] || null; },
    setItem(k, v) { this._m[k] = String(v); }
  };
  const ctrlLegacy = createMapUiController({ document: makeDoc(), localStorage: lsLegacy }, { scriptVersion: '1.5.5' });
  ctrlLegacy.start();
  assert.strictEqual(ctrlLegacy.UI.modMemoBook, false, 'Legacy pre-1.5.3 prefs without explicit opt-in migrate modMemoBook to false');
  assert.deepStrictEqual(ctrlLegacy.UI.hudPos, {}, 'Ambiguous legacy HUD coordinates are ignored');
  ctrlLegacy.destroy();

  lsLegacy.setItem('__astaria_weather_prefs__', JSON.stringify({ prefsVer: '1.5.3', modMemoBook: true }));
  const ctrl153 = createMapUiController({ document: makeDoc(), localStorage: lsLegacy }, { scriptVersion: '1.5.5' });
  ctrl153.start();
  assert.strictEqual(ctrl153.UI.modMemoBook, true, 'A v1.5.3 memo opt-in survives a v1.5.5 upgrade');
  ctrl153.destroy();

  // Mount map container + native city marker to test toolbar, corner windows, and sovereign pill
  const mapAnchor = mkNode('div', doc1);
  mapAnchor.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800 });
  mapAnchor.clientWidth = mapAnchor.offsetWidth = 1000;
  mapAnchor.clientHeight = mapAnchor.offsetHeight = 800;
  const osdCanvas = mkNode('div', doc1);
  osdCanvas.setAttribute('class', 'openseadragon-canvas');
  const overlayHost = mkNode('div', doc1);
  const cityMarker = mkNode('div', doc1);
  cityMarker.setAttribute('class', 'openseadragon-overlay-wrapper');
  cityMarker.style.opacity = '1';
  cityMarker.style.visibility = 'visible';
  cityMarker.style.pointerEvents = 'auto';
  overlayHost.appendChild(cityMarker);
  osdCanvas.appendChild(overlayHost);
  mapAnchor.appendChild(osdCanvas);
  doc1.body.appendChild(mapAnchor);

  ctrlFresh.UI.doc = doc1;
  ctrlFresh.UI.canvas = osdCanvas;
  ctrlFresh.UI.overlayHost = overlayHost;
  ctrlFresh.UI.snapshot = snapTier3;
  ctrlFresh.UI.toolbar = mkNode('div', doc1); mapAnchor.appendChild(ctrlFresh.UI.toolbar);
  ctrlFresh.UI.settingsPop = mkNode('div', doc1); mapAnchor.appendChild(ctrlFresh.UI.settingsPop);
  ctrlFresh.UI.astroBar = mkNode('div', doc1); mapAnchor.appendChild(ctrlFresh.UI.astroBar);
  ctrlFresh.UI.detailCard = mkNode('div', doc1); mapAnchor.appendChild(ctrlFresh.UI.detailCard);
  ctrlFresh.UI.subRegPop = mkNode('div', doc1); mapAnchor.appendChild(ctrlFresh.UI.subRegPop);
  ctrlFresh.UI.codexModal = mkNode('div', doc1); mapAnchor.appendChild(ctrlFresh.UI.codexModal);
  ctrlFresh.UI.svg = mkNode('svg', doc1); osdCanvas.appendChild(ctrlFresh.UI.svg);
  ctrlFresh.UI.badgesHost = mkNode('div', doc1); mapAnchor.appendChild(ctrlFresh.UI.badgesHost);
  ctrlFresh.renderAll(true);

  const styleCss = (doc1.getElementById('__astaria_weather_css__') || { textContent: '' }).textContent;
  ctrlFresh.start();
  const injectedCss = (doc1.getElementById('__astaria_weather_css__') || { textContent: styleCss }).textContent;
  assert.ok(injectedCss.includes('@media (max-width: 720px)') && !injectedCss.includes('#__aw_sovereign_banner__'), 'UI CSS includes <=720px mobile responsive rules and removes legacy top sovereign banner CSS');

  // Verify toolbar master fold & persistence
  assert.strictEqual(ctrlFresh.UI.toolbar.querySelector('[data-aw-act="toggle-codex"]'), null, 'Collapsed toolbar hides secondary buttons');
  ctrlFresh.UI.toolbar.querySelector('[data-aw-act="toggle-tb-fold"]').onclick({ stopPropagation() {} });
  assert.strictEqual(ctrlFresh.UI.toolbarCollapsed, false, 'Clicking 天象 ▾ expands toolbar');
  assert.strictEqual(JSON.parse(lsFresh.getItem('__astaria_weather_prefs__')).toolbarCollapsed, false, 'Toolbar fold state persists to localStorage');
  assert.ok(ctrlFresh.UI.toolbar.querySelector('[data-aw-act="toggle-codex"]') && ctrlFresh.UI.toolbar.querySelector('[data-aw-act="toggle-subreg"]') && ctrlFresh.UI.toolbar.querySelector('[data-aw-act="toggle-settings"]') && ctrlFresh.UI.toolbar.querySelector('[data-aw-act="toggle-modules"]'), 'Expanded toolbar reveals [图鉴] [子区] [调节] [总控]');
  assert.strictEqual(ctrlFresh.UI.toolbar.querySelector('[data-aw-act="open-memo"]'), null, 'Toolbar has zero 手札 button');

  // Verify remaining modules, memo opt-in persistence, and float font-size stepper
  ctrlFresh.UI.toolbar.querySelector('[data-aw-act="toggle-modules"]').onclick({ stopPropagation() {} });
  const masterFresh = ctrlFresh.UI.codexModal.querySelector('.aw-master-workbench');
  const modHtml = masterCodexHtml(ctrlFresh);
  assert.ok(modHtml.includes('地图世界视图') && modHtml.includes('正文世界浮窗') && modHtml.includes('手账本'), 'Modules popover retains map, text and memo controls');
  assert.doesNotMatch(modHtml, /地图天象视图|图鉴 Wiki 入口|天象手札本|尊位冠冕横幅|data-aw-quick|图鉴百科|子区预报|视图调节|data-aw-mod="codex"/, 'Modules popover has no obsolete or duplicate controls');
  assert.match(modHtml, /界面布局编辑/);
  assert.match(modHtml, /data-aw-tb-orient[^>]*>工具栏:横排<\/button>/);
  assert.match(modHtml, /data-aw-hud-edit[^>]*>自定义布局<\/button>/);
  assert.match(modHtml, /data-aw-window-reset[^>]*>重置<\/button>/);
  const layoutRow = modHtml.match(/界面布局编辑<\/span>([\s\S]*?)<\/div>/)?.[1] || '';
  assert.deepStrictEqual(Array.from(layoutRow.matchAll(/<button[^>]*>(.*?)<\/button>/g), match => match[1]), ['工具栏:横排', '自定义布局', '重置'], 'Layout section exposes orientation toggle, custom layout & reset');
  assert.ok(modHtml.includes('aw-mod-token-details') && modHtml.includes('<summary>下一轮Token上传公示'), 'Token banner collapses into a single summary line by default');
  assert.doesNotMatch(modHtml, /data-aw-token-details="1"\s+open/, 'Token disclosure stays collapsed until user opens it');
  assert.ok(modHtml.indexOf('下一轮Token上传公示') >= 0 && modHtml.indexOf('下一轮Token上传公示') < modHtml.indexOf('高级偏好'), 'Collapsed Token disclosure appears before collapsed settings');
  ctrlFresh.UI.codexModal._awShell.bodyDiv.querySelector('[data-aw-float-fs="+1"]').onclick({ stopPropagation() {} });
  ctrlFresh.UI.codexModal._awShell.bodyDiv.querySelector('[data-aw-float-fs="+1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(ctrlFresh.UI.textFloatFontSize, 17, 'Float font-size + stepper increments to 17px');
  assert.strictEqual(syncedFloatFs, 17, 'Notifies TextFloat controller immediately');
  assert.strictEqual(JSON.parse(lsFresh.getItem('__astaria_weather_prefs__')).textFloatFontSize, 17, 'Persists custom float font-size in localStorage');
  ctrlFresh.UI.codexModal._awShell.bodyDiv.querySelector('[data-aw-mod="memo"]').onclick({ stopPropagation() {} });
  assert.strictEqual(ctrlFresh.UI.modMemoBook, true, 'User can explicitly enable 手账本');
  const ctrlReloaded = createMapUiController({ document: makeDoc(), localStorage: lsFresh }, { scriptVersion: '1.5.5' });
  ctrlReloaded.start();
  assert.strictEqual(ctrlReloaded.UI.modMemoBook, true, 'Explicitly enabled 手账本 persists across reloads in v1.5.5');
  assert.strictEqual(ctrlReloaded.UI.textFloatFontSize, 17, 'Custom float font-size reloads cleanly');
  ctrlReloaded.destroy();

  // 3. TextFloat 15px default, live custom font-size sync, and header without 手札 button + MemoBook sole #extensionsMenu toggle
  const tfDoc = makeDoc();
  const chatRoot = mkNode('div', tfDoc); chatRoot.id = 'chat';
  const aiMes = mkNode('div', tfDoc); aiMes.setAttribute('class', 'mes'); aiMes.setAttribute('is_user', 'false');
  const mesTxt = mkNode('div', tfDoc); mesTxt.setAttribute('class', 'mes_text');
  mesTxt.children.push({ nodeType: 3, nodeValue: '窗外落下了「生之雨」。', parentElement: mesTxt });
  mesTxt.replaceChild = (frag, oldNode) => {
    const idx = mesTxt.children.indexOf(oldNode);
    if (idx >= 0) mesTxt.children.splice(idx, 1, ...(frag.children || [frag]));
  };
  tfDoc.createDocumentFragment = () => ({ children: [], appendChild(c) { this.children.push(c); return c; } });
  tfDoc.createTextNode = txt => ({ nodeType: 3, nodeValue: txt });
  aiMes.appendChild(mesTxt);
  chatRoot.appendChild(aiMes);
  const extMenu = mkNode('div', tfDoc); extMenu.id = 'extensionsMenu';
  tfDoc.body.appendChild(chatRoot);
  tfDoc.body.appendChild(extMenu);

  const tfLs = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
  const tfCtrl = createTextFloatController({ document: tfDoc, localStorage: tfLs, innerWidth: 1024, innerHeight: 768 }, {
    getCatalog: () => testCat,
    getCodex: () => ({ unlocked: { '生之雨': { firstAt: '3月12日' } } }),
    getCreatureState: () => creatureState,
    onOpenCodex: () => {},
    getEnabled: () => true,
    getCodexEnabled: () => true,
    getMemoEnabled: () => true,
    onOpenMemo: () => { throw new Error('TextFloat memo button must be removed'); }
  });
  tfCtrl.start();
  const tfCss = (tfDoc.getElementById('__astaria_text_float_css__') || { textContent: '' }).textContent;
  assert.ok(tfCss.includes('--aw-float-fs: 15px') && tfCss.includes('line-height: 1.65') && tfCss.includes('calc(var(--aw-float-fs, 15px) + 1px)'), 'TextFloat CSS defaults to --aw-float-fs: 15px, title 16px & line-height 1.65');
  tfCtrl.showPopoverForTerm(aiMes, '生之雨');
  const tfPop = tfDoc.getElementById('__aw_text_popover__');
  assert.strictEqual(tfPop.style.getPropertyValue('--aw-float-fs'), '15px', 'Popover applies default 15px --aw-float-fs');
  assert.ok(!tfPop.innerHTML.includes('手札') && !tfPop.innerHTML.includes('data-aw-pop-memo') && tfPop.innerHTML.includes('已收录') && tfPop.innerHTML.includes('data-aw-pop-close="1"'), 'Popover header stripped to [层级] [已收录] [×] with zero 手札 button');
  tfCtrl.setFontSize(18);
  assert.strictEqual(tfPop.style.getPropertyValue('--aw-float-fs'), '18px', 'setFontSize updates live popover --aw-float-fs immediately');
  assert.strictEqual(JSON.parse(tfLs.getItem('__astaria_weather_tf_prefs__')).fontSize, 18, 'TextFloat persists fontSize in localStorage');
  aiMes.setAttribute('data-aw-domain', 'creature');
  tfCtrl.showPopoverForTerm(aiMes, illustrated.name);
  assert.match(tfPop.innerHTML, /\?\?\? · 未知自然生物/);
  assert.ok(tfPop.innerHTML.includes(illustrated.silhouette));
  assert.ok(!tfPop.innerHTML.includes(illustrated.summary));
  assert.doesNotMatch(tfPop.innerHTML, /霞翼蝶|生命层级|data-aw-pop-jump/);
  assertCreatureIllustration(tfPop, tfDoc, 'aw-pop-img', illustrated, true);
  creatureState.unlocked = { [illustrated.codexId]: {} };
  tfCtrl.showPopoverForTerm(aiMes, illustrated.name);
  assert.match(tfPop.innerHTML, /霞翼蝶[\s\S]+data-aw-pop-jump/);
  assert.ok(!tfPop.innerHTML.includes(illustrated.summary), 'A card does not unlock its dossier definition');
  assertCreatureIllustration(tfPop, tfDoc, 'aw-pop-img', illustrated, false);
  delete creatureState.unlocked;
  tfCtrl.destroy();

  // MemoBook #extensionsMenu opens AND closes on click, and 手账随身工具 defaults collapsed
  const mbCtrl = createMemoBookController({ document: tfDoc, localStorage: tfLs }, {
    api: { codex: { memo: createRunTestMemoApi({ document: tfDoc, localStorage: tfLs }) } },
    getEnabled: () => true,
    getSnapshot: () => snapTier3,
    getCatalog: () => testCat,
    getCodex: () => ({ unlocked: { '生之雨': { firstAt: '3月12日' } } })
  });
  mbCtrl.start();
  const wandBtn = extMenu.querySelector('#__aw_chat_memo_btn__');
  assert.ok(wandBtn && wandBtn.innerHTML.includes('<span>手账本</span>'), '#extensionsMenu mounts sole 手账本 entry');
  wandBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(mbCtrl.MB.open, true, 'First click on #extensionsMenu 手账本 opens book');
  assert.strictEqual(mbCtrl.MB.panelOpen, false, '手账随身工具 toolbar defaults collapsed without blocking spread');
  wandBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(mbCtrl.MB.open, false, 'Second click on #extensionsMenu 手账本 closes book cleanly');
  mbCtrl.destroy();

  // 4. Sovereign pill and corner windows retain their positions and never hide native markers.
  ctrlFresh.UI.forecastMode = true;
  ctrlFresh.UI.markerOpacity = 100;
  ctrlFresh.UI.snapshot = snapTier3;
  ctrlFresh.renderAll(true);
  assert.ok(!ctrlFresh.UI.astroBar.innerHTML.includes('data-aw-sovereign-pill'), 'Tier 3 omits sovereign pill from bottom-left resonance bar');
  ctrlFresh.UI.snapshot = snapTier6;
  ctrlFresh.renderAll(true);
  assert.ok(ctrlFresh.UI.astroBar.innerHTML.includes('data-aw-sovereign-pill="1"') && ctrlFresh.UI.astroBar.innerHTML.includes('尊位 · 第六层级 · 晨星守望者'), 'Tier 6 renders single-line 尊位 pill inside bottom-left resonance bar');

  const cornerWindows = { subreg: ctrlFresh.UI.subRegPop, settings: ctrlFresh.UI.settingsPop };
  const cornerCss = injectedCss.match(/\.aw-corner-pop\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(cornerCss, /position:\s*absolute;\s*top:\s*44px;\s*right:/, 'All three windows anchor below the top-right toolbar');
  assert.doesNotMatch(cornerCss, /transform:\s*scale/, 'Corner popups resize natively by width/height instead of locked transform:scale');
  assert.match(injectedCss, /#__aw_toolbar__\.aw-tb--col\s*\{[^}]*flex-direction:\s*column/, 'Vertical toolbar CSS supports column layout');
  assert.match(injectedCss, /\.aw-pop-foot,\s*\.aw-detail-foot\s*\{[^}]*flex-shrink:\s*0/, 'Popups reserve non-overlapping footer bar for corner grip');
  assert.match(injectedCss, /@media\s*\(max-width:\s*720px\)\s*\{(?:[^{}]|\{[^{}]*\})*?\.aw-corner-pop\s*\{[^}]*--aw-window-right:\s*8px/);
  assert.doesNotMatch(injectedCss, /aw-hud-editing-map[^{}]*\.openseadragon-overlay-wrapper/, 'Layout editing never applies marker-specific hide styles');

  const clickToolbar = key => ctrlFresh.UI.toolbar.querySelector(`[data-aw-act="toggle-${key}"]`).onclick({ stopPropagation() {} });
  const assertOnlyOpen = key => {
    for (const [name, pop] of Object.entries({ ...cornerWindows, codex: ctrlFresh.UI.codexModal })) {
      assert.strictEqual(pop.style.display, name === key ? 'flex' : 'none', `${name} visibility when ${key || 'no window'} is open`);
    }
    assert.strictEqual(cityMarker.style.visibility, 'visible', 'Opening or closing windows leaves native markers visible');
    assert.strictEqual(cityMarker.style.opacity, '1', 'Opening or closing windows leaves native markers at full opacity');
    assert.strictEqual(ctrlFresh.UI.astroBar.style.display, 'flex', 'Bottom-left resonance bar stays visible');
  };
  const ptr = (clientX, clientY) => ({ pointerId: 1, button: 0, clientX, clientY, stopPropagation() {}, preventDefault() {}, cancelable: true });
  const drag = (grip, dx, dy, end = 'pointerup') => {
    grip.onpointerdown(ptr(400, 200));
    doc1.emit('pointermove', ptr(400 + dx, 200 + dy));
    doc1.emit(end, ptr(400 + dx, 200 + dy));
  };
  const dimVal = (pop, prop) => pop.style.getPropertyValue(prop);
  const windowDefaults = {
    subreg: { w: '340px', h: '420px' },
    settings: { w: '256px', h: '62%' }
  };
  for (const [key, pop] of Object.entries(cornerWindows)) {
    clickToolbar(key);
    assertOnlyOpen(key);
    const grip = pop.querySelector(`[data-aw-resize="${key}"]`);
    assert.ok(grip && typeof grip.onpointerdown === 'function', `${key} binds a Pointer Events resize grip`);
    assert.match(pop.innerHTML, new RegExp(`data-aw-resize="${key}"[^>]*><svg[^>]*data-aw-ui-icon="resize_sw"`), `${key} displays the resize_sw monochrome SVG inside .aw-pop-foot`);
    assert.strictEqual(pop.style.transform, '', `${key} uses zero proportional CSS scale transform`);

    // Drag horizontally ONLY -> width changes while height stays unchanged (independent axes!)
    const hBefore = dimVal(pop, '--aw-window-height');
    drag(grip, -60, 0);
    const wWide = parseFloat(dimVal(pop, '--aw-window-width'));
    assert.strictEqual(wWide, parseFloat(windowDefaults[key].w) + 60, `${key} supports horizontal-only free width expansion`);
    assert.strictEqual(dimVal(pop, '--aw-window-height'), hBefore, `${key} width drag does NOT lock or alter height`);

    // Drag vertically ONLY -> height changes while width stays unchanged!
    drag(grip, 0, 80, 'pointercancel');
    assert.strictEqual(parseFloat(dimVal(pop, '--aw-window-width')), wWide, `${key} vertical drag does NOT lock or alter width`);
    assert.ok(parseFloat(dimVal(pop, '--aw-window-height')) > parseFloat(hBefore), `${key} supports vertical-only free height expansion`);

    // Double click resets both axes cleanly
    grip.ondblclick(ptr(400, 200));
    assert.strictEqual(dimVal(pop, '--aw-window-width'), windowDefaults[key].w, `${key} width resets on double-click`);
    assert.strictEqual(dimVal(pop, '--aw-window-height'), windowDefaults[key].h, `${key} height resets on double-click`);

    // Set an asymmetric custom width+height to verify persistence
    drag(grip, -35, 64);
  }
  const savedAfterDrag = JSON.parse(lsFresh.getItem('__astaria_weather_prefs__'));
  assert.strictEqual(savedAfterDrag.subRegWidth, 375);
  assert.strictEqual(savedAfterDrag.subRegHeight, 484);
  assert.strictEqual(savedAfterDrag.settingsWidth, 291);
  const reopened = createMapUiController({ document: makeDoc(), localStorage: lsFresh }, { scriptVersion: '1.6.2' });
  reopened.start();
  assert.strictEqual(reopened.UI.subRegWidth, 375, 'Saved independent subreg width reloads');
  assert.strictEqual(reopened.UI.subRegHeight, 484, 'Saved independent subreg height reloads');
  assert.strictEqual(reopened.UI.settingsWidth, 291, 'Saved independent settings width reloads');
  reopened.destroy();

  // Test toolbar vertical vs horizontal orientation switch from the standalone master page.
  clickToolbar('modules');
  assertOnlyOpen('codex');
  ctrlFresh.UI.codexModal._awShell.bodyDiv.querySelector('[data-aw-tb-orient]').onclick({ stopPropagation() {} });
  assert.strictEqual(ctrlFresh.UI.toolbarOrientation, 'col', 'Clicking 工具栏:横排 switches toolbar to vertical column mode');
  assert.ok(ctrlFresh.UI.toolbar.classList.contains('aw-tb--col'), 'Toolbar receives .aw-tb--col class when expanded in vertical mode');
  ctrlFresh.UI.codexModal._awShell.bodyDiv.querySelector('[data-aw-tb-orient]').onclick({ stopPropagation() {} });
  assert.strictEqual(ctrlFresh.UI.toolbarOrientation, 'row', 'Clicking again switches toolbar back to horizontal row mode');
  assert.ok(!ctrlFresh.UI.toolbar.classList.contains('aw-tb--col'), 'Toolbar removes .aw-tb--col in row mode');

  assertOnlyOpen('codex');
  clickToolbar('settings');
  assertOnlyOpen('settings');
  clickToolbar('settings');
  assertOnlyOpen(null);
  const assertMarkerInteractive = () => {
    assert.strictEqual(cityMarker.style.visibility, 'visible');
    assert.strictEqual(cityMarker.style.opacity, '1');
    assert.strictEqual(cityMarker.style.pointerEvents, 'auto');
  };
  ctrlFresh.UI.canvas = mkNode('div', doc1); ctrlFresh.UI.canvas.isConnected = true; ctrlFresh.UI.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 900, bottom: 600, width: 900, height: 600 }); doc1.body.appendChild(ctrlFresh.UI.canvas);
  ctrlFresh.UI.modMapView = true;
  const enterLayout = () => {
    if (!ctrlFresh.UI.codexOpen || ctrlFresh.UI.codexDomain !== 'master') clickToolbar('modules');
    ctrlFresh.UI.codexModal._awShell.bodyDiv.querySelector('[data-aw-hud-edit]').onclick({ stopPropagation() {} });
    assert.strictEqual(ctrlFresh.UI.hudEditMode, true);
    const editor = doc1.getElementById('__aw_hud_editor__');
    assert.ok(editor?.querySelector('#__aw_hud_edit_bar__'), 'Entering layout editing mounts the control bar');
    assert.ok(editor.querySelector('[data-aw-layout-orient]'), 'Layout bar provides direct horizontal/vertical toolbar toggle');
    assert.match(editor.innerHTML, /完成编辑/);
    assert.match(editor.innerHTML, /重置布局/);
    for (const key of ['toolbar', 'astro', 'detail', 'subreg', 'settings']) {
      assert.ok(editor.querySelector(`[data-aw-layout-target="${key}"]`), `Editor can select ${key}`);
    }
    assert.ok(editor.querySelector('[data-aw-layout-move]'), 'The outline identifies where to drag');
    assertMarkerInteractive();
    return editor;
  };
  let editor = enterLayout();
  const moveGrip = () => doc1.querySelector('.aw-layout-outline');
  const scaleGrip = () => doc1.querySelector('[data-aw-layout-scale]');
  // Drag toolbar all the way down to bottom border (zero bottom reserve, 0px border hugging!)
  drag(moveGrip(), 400, 900);
  assert.ok(Number.isFinite(ctrlFresh.UI.hudPos.toolbar?.x) && Number.isFinite(ctrlFresh.UI.hudPos.toolbar?.y), 'Moving the toolbar stores an explicit position');
  assert.strictEqual(ctrlFresh.UI.hudPos.toolbar.x, 1, 'Right-edge drag snaps flush to x=1 (0px right border)');
  assert.strictEqual(ctrlFresh.UI.hudPos.toolbar.y, 1, 'Bottom-edge drag reaches y=1 (0px bottom border with no reserve block)');
  assert.strictEqual(scaleGrip().getAttribute('data-direction'), 'sw', 'Toolbar resize handle sits at bottom-left corner away from top-right move handle');

  editor.querySelector('[data-aw-layout-target="astro"]').onclick({ stopPropagation() {} });
  assert.strictEqual(scaleGrip().getAttribute('data-direction'), 'ne', 'The bottom-left resonance bar scales away from its anchor');
  assert.match(scaleGrip().innerHTML, /data-aw-ui-icon="resize_ne"/, 'The bottom-left resonance bar renders resize_ne monochrome SVG');
  assert.ok(moveGrip().classList.contains('aw-layout-outline--left'), 'Resonance bar ne handle pushes move handle to left so handles never overlap');
  drag(scaleGrip(), 38, -38);
  assert.ok(ctrlFresh.UI.hudPos.astro?.scale > 1, 'Dragging the resonance bar handle up-right increases scale');

  // Corner preview in HUD layout editor now resizes independent width & height instead of locked ratio
  editor.querySelector('[data-aw-layout-target="subreg"]').onclick({ stopPropagation() {} });
  assert.strictEqual(scaleGrip().getAttribute('data-direction'), 'sw');
  assert.match(scaleGrip().innerHTML, /data-aw-ui-icon="resize_sw"/);
  const prevSubW = ctrlFresh.UI.subRegWidth;
  const prevSubH = ctrlFresh.UI.subRegHeight;
  drag(scaleGrip(), -50, 0);
  assert.strictEqual(ctrlFresh.UI.subRegWidth, prevSubW + 50, 'HUD editor subreg handle resizes width independently');
  assert.strictEqual(ctrlFresh.UI.subRegHeight, prevSubH, 'HUD editor subreg handle does not lock height to width');

  const savedLayout = JSON.parse(lsFresh.getItem('__astaria_weather_prefs__')).hudLayout;
  assert.deepStrictEqual(savedLayout, ctrlFresh.UI.hudPos, 'Layout edits are written to preferences');

  editor.querySelector('[data-aw-layout-done]').onclick({ stopPropagation() {} });
  assert.strictEqual(ctrlFresh.UI.hudEditMode, false);
  assert.strictEqual(doc1.getElementById('__aw_hud_editor__'), null, 'Finishing editing removes the editor and map gesture shield');
  assert.strictEqual(doc1.querySelector('#__aw_hud_edit_bar__'), null, 'Finishing editing removes the control bar');
  assert.strictEqual(moveGrip(), null, 'Finishing editing removes the drag handles');
  assertMarkerInteractive();
  assert.deepStrictEqual(ctrlFresh.UI.hudPos, savedLayout, 'Layout stays applied after exiting editing');
  const restored = createMapUiController({ document: makeDoc(), localStorage: lsFresh }, { scriptVersion: '1.6.2' });
  restored.start();
  assert.deepStrictEqual(restored.UI.hudPos, savedLayout, 'Explicit custom layout reloads');
  restored.destroy();

  for (const key of ['subreg', 'settings']) {
    clickToolbar(key);
    assertOnlyOpen(key);
  }
  const assertLayoutReset = () => {
    assert.deepStrictEqual(ctrlFresh.UI.hudPos, {}, 'Reset clears map layout edits');
    assert.deepStrictEqual(JSON.parse(lsFresh.getItem('__astaria_weather_prefs__')).hudLayout, {}, 'Reset clears persisted map layout edits');
    assert.strictEqual(ctrlFresh.UI.subRegWidth, 340, 'Reset restores subreg width');
    assert.strictEqual(ctrlFresh.UI.subRegHeight, 420, 'Reset restores subreg height');
    assert.strictEqual(ctrlFresh.UI.settingsWidth, 256, 'Reset restores settings width');
  };
  ctrlFresh.UI.codexModal._awShell.bodyDiv.querySelector('[data-aw-window-reset]').onclick({ stopPropagation() {} });
  assertLayoutReset();
  editor = enterLayout();
  drag(moveGrip(), -60, 32);
  assert.ok(ctrlFresh.UI.hudPos.toolbar, 'Editing remains usable after resetting');
  editor.querySelector('[data-aw-layout-reset]').onclick({ stopPropagation() {} });
  assertLayoutReset();
  editor.querySelector('[data-aw-layout-done]').onclick({ stopPropagation() {} });
  clickToolbar('settings');
  assertOnlyOpen('settings');

  // 5. Almanac minimalist refactor: emoji-free, 样式 ▾, 隐藏/全览, 2-char filters, 层级 ▾ / 偏好 ▾ drawers, and merged [降权|常态|增权 · 暂退]
  ctrlFresh.openCodexForTerm('霞翼蝶', 'creature');
  const creatureShell = ctrlFresh.UI.codexModal._awShell;
  assert.match(creatureShell.headDiv.innerHTML, /data-aw-creature-explore="1" aria-pressed="false"[^>]*>全览<\/button>[\s\S]*?data-aw-cx="close"/);
  assert.match(creatureShell.bodyDiv.innerHTML, /data-aw-creature-title-mask="1"[^>]*aria-label="未知自然生物真名[^"]*"[^>]*><span class="aw-creature-mask" aria-hidden="true"><\/span><\/button>[\s\S]+◎ 生物雷达[\s\S]+出没线索[\s\S]+data-aw-creature-section="核心定义"[\s\S]+data-aw-creature-fragment="ability_0" data-aw-creature-fragment-state="hidden"/);
  assert.doesNotMatch(creatureShell.bodyDiv.innerHTML, /霞翼蝶|霞光迷幕|花粉安抚|逐光迁徙|aw-lore-meta|>盖回<|>收回<|仅临时偷看 · 不提供给正文/);
  // Peeking title on uncollected entry reveals title button (no extra 盖回 button), clicking title itself covers it back, and reset clears peek
  assert.match(creatureShell.bodyDiv.innerHTML, /data-aw-creature-fragment-reset="entry" disabled/);
  creatureShell.bodyDiv.querySelector('[data-aw-creature-title-mask="1"]').onclick({ stopPropagation() {} });
  assert.match(creatureShell.bodyDiv.innerHTML, /data-aw-creature-title="peek"><button[^>]+data-aw-creature-title-mask="1"[^>]*><span>霞翼蝶<\/span><span class="aw-peek-rehide-note aw-peek-rehide-note--inline">临时偷看 · 点击盖回<\/span><\/button><\/div>/);
  assert.doesNotMatch(creatureShell.bodyDiv.innerHTML, />盖回<|>收回<|仅临时偷看 · 不提供给正文|data-aw-creature-fragment-reset="entry" disabled/);
  // Reset clears the temporary title peek (self-click is covered by real-browser acceptance).
  creatureShell.bodyDiv.querySelector('[data-aw-creature-fragment-reset="entry"]').onclick({ stopPropagation() {} });
  assert.doesNotMatch(creatureShell.bodyDiv.innerHTML, /霞翼蝶/);
  assert.match(creatureShell.bodyDiv.innerHTML, /data-aw-creature-fragment-reset="entry" disabled/);
  // Peeking a field on uncollected entry enables reset button and clicking reset clears peek
  creatureShell.bodyDiv.querySelector('[data-aw-creature-fragment="ability_0"]').onclick({ stopPropagation() {} });
  assert.match(creatureShell.bodyDiv.innerHTML, /霞光迷幕/);
  assert.doesNotMatch(creatureShell.bodyDiv.innerHTML, />盖回<|>收回<|仅临时偷看 · 不提供给正文|data-aw-creature-fragment-reset="entry" disabled/);
  creatureShell.bodyDiv.querySelector('[data-aw-creature-fragment-reset="entry"]').onclick({ stopPropagation() {} });
  assert.doesNotMatch(creatureShell.bodyDiv.innerHTML, /霞光迷幕/);
  assert.match(creatureShell.bodyDiv.innerHTML, /data-aw-creature-fragment-reset="entry" disabled/);
  assertCreatureIllustration(creatureShell.bodyDiv, doc1, 'aw-codex-img', illustrated, true);
  creatureState.unlocked = { [illustrated.codexId]: {} };
  ctrlFresh.openCodexForTerm(illustrated.name, 'creature');
  assertCreatureIllustration(creatureShell.bodyDiv, doc1, 'aw-codex-img', illustrated, false);
  delete creatureState.unlocked;
  ctrlFresh.openCodexForTerm(illustrated.name, 'creature');
  creatureShell.bodyDiv.querySelector('[data-aw-creature-radar-toggle]').onclick();
  const radarHtml = creatureShell.bodyDiv.innerHTML;
  assert.match(radarHtml, /<svg[\s\S]+如何提高遇见概率/);
  assert.match(radarHtml, /data-aw-creature-pool-summary="1">遭遇总概率 \d+% · 随机池数量: \d+/);
  assert.match(radarHtml, /class="aw-radar-formula">P = [^<]+%（遭遇总概率 \d+% · 随机池数量: \d+）<\/div>/);
  assert.doesNotMatch(radarHtml, /总硬币|池内占比/);
  assert.deepStrictEqual([...radarHtml.matchAll(/<polygon points="([^"]+)"/g)].map(hit => hit[1].split(' ').length), [3, 3, 3, 3, 3, 3]);
  assert.deepStrictEqual([...radarHtml.matchAll(/class="aw-radar-ax"><span>([^<]+)/g)].map(hit => hit[1]), ['环境安全', '魔力浓度', '气候烈度']);
  assert.deepStrictEqual([...radarHtml.matchAll(/class="aw-lore-chip"[^>]*>[✓✕] ([^<]*)/g)].map(hit => hit[1]), ['地貌大区', '体型空间', '时段休眠', '冷暖生境']);
  creatureShell.headDiv.querySelector('[data-aw-creature-explore]').onclick({ stopPropagation() {} });
  assert.match(creatureShell.headDiv.innerHTML, /class="aw-chip aw-chip--on" data-aw-cx="toggle-browse-all" data-aw-creature-explore="1" aria-pressed="true"[^>]*>全览<\/button>/);
  assert.match(creatureShell.bodyDiv.innerHTML, /霞翼蝶/);
  assert.match(creatureShell.bodyDiv.innerHTML, /霞光迷幕/);
  assert.doesNotMatch(creatureShell.bodyDiv.innerHTML, /data-aw-creature-title-mask="1"/, 'Browse-all reveals uncollected creature identity and fields without writing persistent state');
  assert.doesNotMatch(creatureShell.bodyDiv.innerHTML, /稀缺度/);
  assert.match(creatureShell.bodyDiv.innerHTML, /data-aw-creature-rarity="1">(?:常见|偶见|罕见|奇珍|传说)<\/span>/);
  const originalTheme = ctrlFresh.UI.codexTheme;
  for (const theme of ['journal', 'parchment', 'minimal']) {
    ctrlFresh.UI.codexTheme = theme;
    ctrlFresh.openCodexForTerm('霞翼蝶', 'creature');
    assert.ok(creatureShell.bodyDiv.innerHTML.includes(`aw-radar-panel--${theme}`));
    assert.ok(creatureShell.bodyDiv.innerHTML.includes(`aw-creature-pool-summary--${theme}`));
    assert.ok(creatureShell.bodyDiv.innerHTML.includes(`data-aw-creature-theme="${theme}"`));
  }
  ctrlFresh.UI.codexTheme = originalTheme;
  const originalRows = creatureState.rows;
  creatureState.rows = computeCreaturePool(creatureEntries, creatureSnapshot, { enabled: false }).rows;
  ctrlFresh.openCodexForTerm('霞翼蝶', 'creature');
  assert.match(creatureShell.bodyDiv.innerHTML, /class="aw-radar-formula">P = 0%（生物 Demo 已关闭）<\/div>/);
  creatureState.rows = originalRows;
  ctrlFresh.openCodexForTerm('星钟归中');
  const cx = ctrlFresh.UI.codexModal;
  const cxHead = cx.querySelector('.aw-codex-head');
  const cxFilterBtns = cx._awShell.filterBtnsSpan;
  const cxBody = cx.querySelector('.aw-codex-body');
  assert.ok(!cxHead.innerHTML.includes('📖') && !cxHead.innerHTML.includes('🎨') && !cxHead.innerHTML.includes('✍') && cxHead.innerHTML.includes('阿斯塔利亚 · 世界') && !cxHead.innerHTML.includes('Demo') && cxHead.innerHTML.includes('天象图鉴'), 'Almanac header removes emojis');
  assert.ok(cxHead.innerHTML.includes('样式 ▾') && !cxHead.innerHTML.includes('典雅手札') && cxHead.innerHTML.includes('>全览</button>') && cxHead.querySelector('[data-aw-cx="toggle-browse-all"]').getAttribute('aria-pressed') === 'false', 'Almanac collapses styles into 样式 ▾ and uses the shared 全览 toggle');
  assert.ok(cxBody.innerHTML.includes('顶部「告诉正文」只投递下一轮线索') && cxBody.innerHTML.includes('下方补录只改变本条目收录状态'), 'Unrevealed reader hint separates reversible story cues from manual recording');
  assert.ok(
    cxFilterBtns.innerHTML.includes('>全部<') &&
    cxFilterBtns.innerHTML.includes('>本区<') &&
    cxFilterBtns.innerHTML.includes('>已录<') &&
    cxFilterBtns.innerHTML.includes('>增权<') &&
    cxFilterBtns.innerHTML.includes('>降权<') &&
    cxFilterBtns.innerHTML.includes('>暂退<') &&
    cxFilterBtns.innerHTML.includes('层级 ▾') &&
    cxFilterBtns.innerHTML.includes('偏好 ▾') &&
    !cxFilterBtns.innerHTML.includes('data-aw-cx-tr=') &&
    !cxFilterBtns.innerHTML.includes('data-aw-cx-unlmode='),
    'Almanac filter bar uses 2-char main tabs and collapses tier & preference switches by default'
  );

  // Expand 层级 ▾ -> select 星穹 -> collapses back showing 层级:星穹 ▾
  cxFilterBtns.querySelector('[data-aw-cx-menu="tier"]').onclick({ stopPropagation() {} });
  assert.ok(cxFilterBtns.querySelector('[data-aw-cx-tr="celestial"]'), 'Clicking 层级 ▾ reveals tier options');
  cxFilterBtns.querySelector('[data-aw-cx-tr="celestial"]').onclick({ stopPropagation() {} });
  assert.ok(cxFilterBtns.innerHTML.includes('层级:星穹 ▾') && !cxFilterBtns.querySelector('[data-aw-cx-tr="celestial"]'), 'Selecting 星穹 collapses drawer and shows 层级:星穹 ▾');
  cxFilterBtns.querySelector('[data-aw-cx-menu="tier"]').onclick({ stopPropagation() {} });
  cxFilterBtns.querySelector('[data-aw-cx-tr="all"]').onclick({ stopPropagation() {} });

  // Expand 偏好 ▾ -> toggle hideSeenOnMap
  cxFilterBtns.querySelector('[data-aw-cx-menu="pref"]').onclick({ stopPropagation() {} });
  assert.ok(cxFilterBtns.querySelector('[data-aw-cx-unlmode]') && cxFilterBtns.querySelector('[data-aw-cx-hideseen]'), 'Clicking 偏好 ▾ reveals global pool & hideSeen switches');
  cxFilterBtns.querySelector('[data-aw-cx-hideseen]').onclick({ stopPropagation() {} });
  await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(poolPol.hideSeenOnMap, true, 'Toggling 预报隐已录 inside 偏好 ▾ updates pool policy');

  // Switch to 生之雨 (unlocked) -> verify zero 记入天象手札 button & unified .aw-weight-seg [降权 | 常态 | 增权 · 暂退]
  ctrlFresh.openCodexForTerm('生之雨');
  assert.ok(!cxBody.innerHTML.includes('记入天象手札') && !cxBody.querySelector('[data-aw-cx-memo]'), 'Almanac detail removes 记入天象手札 button');
  const weightSeg = cxBody.querySelector('[data-aw-weight-ctrl="1"]');
  assert.ok(weightSeg, 'Almanac detail renders unified compact .aw-weight-seg control');
  cxBody.querySelector('[data-aw-cx-chase="生之雨"]').onclick({ stopPropagation() {} });
  await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(chasedSet.has('生之雨'), true, 'Unified seg 增权 pins entry');
  cxBody.querySelector('[data-aw-cx-norm="生之雨"]').onclick({ stopPropagation() {} });
  await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(chasedSet.has('生之雨'), false, 'Unified seg 常态 resets weight to normal in one tap');
  ctrlFresh.destroy();
});

test('Creature pool uses scene residence and cooldown instead of msgId reseeding', () => {
  const entries = parseCreatureEntries(creatureBook).filter(entry => !entry.disabled);
  const snapshot = ecologyFixture('诺斯加德-风切半岛');
  const first = computeCreaturePool(entries, { ...snapshot, seed: 'cooldown-test' }, { enabled: true, msgId: 0, turnIndex: 0 });
  assert.ok(first.selected || first.scene?.id == null);
  const picked = first.selected || first.rows.find(row => row.weight > 0)?.entry;
  assert.ok(picked);
  const history = [{ msgId: 0, snapshot: { ...snapshot, seed: 'cooldown-test' }, creaturePicked: [picked.codexId], creatureScene: { ...first.scene, id: picked.codexId, turn: 0 } }];
  for (let turn = 1; turn <= COOLDOWN_TURNS; turn++) {
    const current = computeCreaturePool(entries, { ...snapshot, seed: 'cooldown-test' }, { enabled: true, msgId: turn, turnIndex: turn, history });
    assert.equal(current.selected, null);
    assert.equal(current.cooldownActive, true);
    assert.equal(current.scene.id, picked.codexId);
  }
  const changedPeriod = snapshot.time.periodId === 'night' ? 'noon' : 'night';
  const periodSnapshot = { ...snapshot, seed: 'cooldown-test', time: { ...snapshot.time, periodId: changedPeriod }, environment: { ...snapshot.environment, time: { ...snapshot.environment.time, periodId: changedPeriod } } };
  const periodChange = computeCreaturePool(entries, periodSnapshot, { enabled: true, msgId: 1, turnIndex: 1, history });
  assert.equal(periodChange.cooldownActive, false);
  const after = computeCreaturePool(entries, { ...snapshot, seed: 'cooldown-test' }, { enabled: true, msgId: COOLDOWN_TURNS + 1, turnIndex: COOLDOWN_TURNS + 1, history });
  assert.equal(after.cooldownActive, false);
});

test('Creature prompt defaults to a name-free silhouette and reveals only on approach', () => {
  const entry = parseCreatureEntries(creatureBook).find(item => item.name === '霞翼蝶');
  const distant = buildCreaturePrompt(entry, parseBracketPair('『』'));
  assert.doesNotMatch(distant, new RegExp(entry.name));
  assert.match(distant, /远景掠影/);
  assert.match(distant, new RegExp(entry.silhouette));
  const revealed = buildCreaturePrompt(entry, parseBracketPair('『』'), { userText: '我走近仔细观察它' });
  assert.match(revealed, new RegExp(`『${entry.name}』`));
});

test('Creature admission requires a supported title even when unmarked lore has creature fields', () => {
  const content = '砂糖猫:\n  生物分类: 普通生态\n  核心定义: 一只会在屋檐下打盹的普通动物。\n  生命层级: 第一层级\n  稀有度: 少见\n  栖息地: 奥古斯提姆红丘省\n  外形: 柔软短毛与圆耳。\n  体型: 小型。';
  for (const name of ['[生物] 砂糖猫', '[DLC][生态] 砂糖猫', '[生态][日常生态] 砂糖猫', '砂糖猫', '标题提及[魔物]']) {
    assert.deepEqual(parseCreatureEntries([{ name, enabled: true, content }]), [], name);
  }
  for (const prefix of ['[魔物]', '[DLC][生物]', '[DLC][生灵]', '[魔物][异种]', '[DLC][魔物][异种]', '[WS][DLC][扩展][异种拓展VIII]']) {
    const [entry] = parseCreatureEntries([{ comment: `${prefix} 砂糖猫`, enabled: true, content }]);
    assert.equal(entry.name, '砂糖猫');
    assert.equal(entry.classification, '普通生态');
    assert.equal(entry.category, '自然');
    assert.equal(entry.rarityLabel, '偶见');
    assert.equal(entry.silhouette.includes(entry.name), false);
    assert.ok(evaluateCreature(entry, ecologyFixture('奥古斯提姆帝国-红丘省-旷野')).weight > 0);
  }
});

test('Creature Demo parses all 112 real entries, retaining the disabled source entry without Workshop metadata', () => {
  // The original Workshop export retained metadata; the illustrated docs export does not.
  const originalBook = legacyCreatureBook();
  const source = Object.values(originalBook.entries);
  const entries = parseCreatureEntries(originalBook);
  assert.strictEqual(entries.length, source.length);
  assert.strictEqual(entries.length, 112);
  assert.strictEqual(new Set(entries.map(e => e.codexId)).size, 112);
  assert.strictEqual(entries.filter(e => e.disabled).length, 1);
  assert.ok(entries.every(e => e.name && e.body && e.summary && !JSON.stringify(e).includes('<%#')));
  assert.ok(source.every(e => e.content.includes('<%# poem-workshop-meta:')));
});

test('Creature codex rejects unrelated DLC expansions mixed with the real monster book', () => {
  const source = Object.values(creatureBook.entries);
  const unrelated = ['东方龙裔(lili-很中国风的小龙人)', '地理与治理', '都城城区', '地下墓穴', '异种', '魔兽拓展IV']
    .map(label => ({ name: `[DLC][扩展][${label}]`, enabled: true, content: `${label}:\n  生物分类: 自然\n  核心定义: 测试条目。` }));
  assert.deepEqual(parseCreatureEntries([...source, ...unrelated]), parseCreatureEntries(source));
  assert.equal(parseCreatureEntries([...source, ...unrelated]).filter(entry => !entry.disabled).length, 111);
  const [entry] = parseCreatureEntries([{ name: '[DLC][魔物][测试兽]', enabled: true, content: '测试兽:\n  生物分类: 自然' }]);
  assert.equal(entry.name, '测试兽');
});

function assertCreatureIllustration(container, doc, imageClass, entry, concealed) {
  const img = container.querySelector(`.${imageClass}--contain`);
  const wrap = container.querySelector('[data-aw-creature-image]');
  assert.ok(img && wrap);
  assert.equal(img.getAttribute('src'), entry.imageUrl);
  assert.equal(img.getAttribute('alt'), concealed ? '' : entry.name);
  assert.equal(img.getAttribute('aria-hidden'), concealed ? 'true' : null);
  assert.equal(img.classList.contains(`${imageClass}--silhouette`), concealed);
  if (concealed) {
    assert.equal(wrap.getAttribute('title'), null);
    assert.equal(wrap.getAttribute('data-aw-creature-image-zoom'), null);
    assert.equal(wrap.onclick, undefined);
  } else {
    assert.equal(wrap.getAttribute('data-aw-creature-image-zoom'), '1');
    wrap.onclick({ stopPropagation() {} });
    const lightbox = doc.getElementById('__aw_lightbox__');
    assert.equal(lightbox.style.display, 'flex');
    assert.ok(lightbox.innerHTML.includes(entry.imageUrl));
    assert.ok(lightbox.innerHTML.includes(entry.name));
    lightbox.remove();
  }
  img.onerror();
  assert.ok(container.querySelector('[data-aw-creature-image]'), 'illustration wrapper stays in DOM on error');
  assert.equal(img.style.display, 'none');
  const errBox = container.querySelector('[data-aw-img-err="1"]');
  assert.ok(errBox && errBox.style.display === 'flex');
  const errMsg = container.querySelector('.aw-codex-img-err-msg') || errBox;
  const errText = `${errBox.innerHTML || ''} ${errBox.getAttribute?.('data-aw-img-err-msg') || ''} ${errMsg?.innerHTML || ''} ${errMsg?.textContent || ''}`;
  if (concealed) {
    assert.ok(!errText.includes(entry.imageUrl) && !errText.includes(entry.name));
    assert.ok(errText.includes('未收录剪影加载失败'));
  } else {
    assert.ok(errText.includes('配图加载失败'));
  }
}

test('Creature illustrations accept only HTTP(S) links and never become dossier prose', () => {
  const keys = ['图鉴配图', '配图', '插图', '图片'];
  const url = 'https://images.example.test/creature.webp';
  const parse = body => parseCreatureEntries([{ comment: '[DLC][魔物] 测试兽', content: body }])[0];
  for (const key of keys) {
    const entry = parse(`测试兽:\n  生物分类: 自然\n  ${key}： “<${url}>”\n  核心定义: 其形如鸟。`);
    assert.equal(entry.imageUrl, url);
    const html = formatCreatureSections(entry, 'journal', { encounter: { definition: 1 } });
    assert.match(html, /其形如鸟/);
    assert.ok(!html.includes(key) && !html.includes(url));
  }
  for (const malformed of ['javascript:alert(1)', 'file:///tmp/x.webp', '/images/x.webp', '//example.test/x.webp', 'https://foo.test/a b.webp']) {
    assert.equal(parse(`图鉴配图: ${malformed}`).imageUrl, '');
  }
  const minimal = parse(`图鉴配图:\n  <${url}>`);
  assert.equal(minimal.imageUrl, url);
  assert.ok(!formatCreatureSections(minimal).includes(url));
  assert.equal(parse('图鉴配图: http://example.test/x.webp').imageUrl, 'http://example.test/x.webp');
  assert.equal(parse('生物分类: 自然').imageUrl, '');
});

function ecologyFixture(location, weather = {}) {
  return computeWorldWeather({
    seed: 'eco-v4-fixture', worldTime: '复兴纪元488年-4月-15日-星期一-14:00',
    worldLocation: location, loreCatalog: parseLoreEntries([]), ...weather
  });
}

test('Creature geography rejects regions absent from the original habitat even with a matching terrain alias', () => {
  const entries = parseCreatureEntries(creatureBook);
  const match = entries.find(e => e.name === '山核巨灵');
  const result = evaluateCreature(match, ecologyFixture('暴风沙漠'));
  assert.equal(result.gates[0].ok, false);
  assert.equal(result.weight, 0);
});

test('The northern steppe recognizes all 20 legacy Wind-Eroded Wasteland habitats and still enforces local gates', () => {
  const entries = parseCreatureEntries(legacyCreatureBook());
  const desertEntries = entries.filter(entry => entry.habitat.includes('风蚀荒原'));
  assert.equal(desertEntries.length, 20);
  assert.ok(desertEntries.every(entry=>entry.geoScope.subRegionIds.includes('beast_frost')));
  const opts = { enabled: true, msgId: 8 };
  const day = ecologyFixture('风蚀荒原');
  const night = ecologyFixture('风蚀荒原', { worldTime: '复兴纪元488年-4月-15日-星期一-22:00' });
  const daytime = computeCreaturePool(entries, day, opts).rows;
  const nighttime = computeCreaturePool(entries, night, opts).rows;
  const leopard = daytime.find(row => row.entry.name === '炽爪沙豹');
  assert.equal(leopard.gates[0].ok, true);
  assert.equal(leopard.gates[2].ok, false);
  assert.equal(leopard.probability, 0);
  for (const name of ['炽爪沙豹', '沙颚地龙', '雷暴元素', '暴翼角飞龙']) {
    assert.ok(nighttime.find(row => row.entry.name === name).probability > 0, name);
  }
});

test('Ecology city size gate rejects large and colossal plus preserves normal tiny and medium encounters', () => {
  const entries = parseCreatureEntries(creatureBook);
  const city = ecologyFixture('奥古斯提姆帝国-艾瑟嘉德');
  const { rows } = computeCreaturePool(entries, city, { enabled: true, msgId: 8 });
  const giant = rows.find(r => r.entry.name === '山核巨灵');
  assert.equal(giant.entry.sizeClass, 'colossal');
  assert.equal(giant.gates[1].ok, false);
  assert.equal(giant.probability, 0);
  for (const sizeClass of ['tiny', 'medium']) {
    assert.ok(rows.some(r => r.entry.sizeClass === sizeClass && r.probability > 0), sizeClass);
  }
  assert.ok(rows.filter(r => ['large', 'colossal'].includes(r.entry.sizeClass)).every(r => !r.gates[1].ok && r.probability === 0));
});

test('Creature encounter coin follows sanctuary, city, exposed sites and all-downweighted policy', () => {
  const entries = parseCreatureEntries(creatureBook);
  const options = { enabled: true, msgId: 8 };
  const city = ecologyFixture('奥古斯提姆帝国-艾瑟嘉德');
  const wild = ecologyFixture('奥古斯提姆帝国-红丘省-旷野');
  assert.equal(wild.location.regionId, city.location.regionId);
  const sanctuary = ecologyFixture('艾瑟嘉德皇宫内院');
  assert.ok(sanctuary.location.sanctuary);
  for (const [snapshot, mode, pct] of [
    [city, 'city', 4], [wild, 'wild', 34], [sanctuary, 'sanctuary', 0],
    [ecologyFixture('奥古斯提姆帝国-驰原省-古战场-房间'), 'wild', 34]
  ]) {
    const pool = computeCreaturePool(entries, snapshot, options);
    assert.equal(pool.poolGateMode, mode);
    assert.equal(pool.poolGatePct, pct);
    assert.ok(pool.rows.every(row => row.poolGateMode === mode && row.poolGatePct === pct && row.poolGateLabel === pool.poolGateLabel));
    assert.ok(Math.abs(pool.rows.reduce((sum, row) => sum + row.probability, 0) - pct / 100) < 1e-12);
  }
  for (let msgId = 0; msgId < 16; msgId++) {
    const pool = computeCreaturePool(entries, sanctuary, { ...options, msgId });
    assert.equal(pool.selected, null);
    assert.equal(pool.passCount, 0);
    assert.equal(pool.rows[0].poolBlock, '结界庇护总率 0%');
    assert.equal(getRealismTokenStats(sanctuary, { creatureText: buildCreaturePrompt(pool.selected, parseBracketPair('『』')) }).creatureTokens, 0);
  }
  const poolModes = Object.fromEntries(entries.map(entry => [entry.codexId, 'down']));
  for (const snapshot of [city, wild]) {
    assert.equal(computeCreaturePool(entries, snapshot, { ...options, poolModes }).poolGatePct, 4);
  }
});

test('Pure chassis mode keeps only sensory environment and silences lore and creatures', () => {
  const snapshot = computeWorldWeather({ seed: 'pure-v8', worldTime: '复兴纪元488年-4月-15日-星期一-14:00', worldLocation: '奥古斯提姆帝国-艾瑟嘉德', loreCatalog: parseLoreEntries([]) });
  const pure = buildPromptResult(snapshot, { pureChassisMode: true, continentBrief: true, creatureText: '<creature_ecology>should disappear</creature_ecology>' }).text;
  assert.match(pure, /\[纯底盘留白模式\]/);
  assert.match(pure, /^现象监测：\[/m);
  assert.doesNotMatch(pure, /<weather_lore>|大区天象:|局部天象:|全大陆共鸣:|<creature_ecology>|安全度|气候烈度|\d+\/100/);
  assert.doesNotMatch(pure, /不落黄昏|魔力涨潮|彩影之夜/);
  const off = buildPromptResult(snapshot, { pureChassisMode: false, continentBrief: false });
  assert.match(off.text, /<weather_current>/);
  assert.ok(loadPureChassisMode({ localStorage: { getItem: () => '1' } }));
  const storage = { value: null, getItem: () => storage.value, setItem: (key, value) => { storage.value = value; } };
  assert.equal(savePureChassisMode({ localStorage: storage }, true), true);
  assert.equal(loadPureChassisMode({ localStorage: storage }), true);
  assert.equal(savePureChassisMode({ localStorage: storage }, false), false);
});

test('Phenology heat accumulates through a heatwave and cools without an automatic 88 vent', () => {
  const base = ecologyFixture('诺斯加德-风切半岛').environment;
  const reading = (offset, temperature, celsius) => ({ ...base, time: { ...base.time, totalSlots: base.time.totalSlots + offset },
    axes: { ...base.axes, temperature, celsius }, weather: { kind: 'clear' } });
  const baseline = Array.from({length:84},(_,i)=>reading(i-84,25,5));
  const hot = Array.from({ length: 36 }, (_, slot) => reading(slot, slot<4?52:90, slot<4?13:35));
  assert.ok(!evaluatePhenology(hot[0],baseline).active.some(entry => entry.id === 'glacier_thaw'));
  const stages = hot.map((sample, index) => evaluatePhenology(sample, baseline.concat(hot.slice(0, index))));
  const thaw = stages.findIndex(stage => stage.active.some(entry => entry.id === 'glacier_thaw'));
  const peak = stages.findIndex(stage => stage.slots.heat.released);
  assert.ok(thaw > 0 && peak > thaw && peak < stages.length - 1);
  const peakSlots = stages[peak].slots;
  assert.deepEqual(Object.keys(peakSlots), ['heat', 'cold', 'drought', 'mana', 'imbalance']);
  assert.ok(Object.values(peakSlots).every(slot => slot.releaseThreshold === 88));
  assert.equal(stages[peak].entries.length, 6);
  assert.ok(stages[peak - 1].slots.heat.value < 88);
  assert.ok(peakSlots.heat.value >= 88, 'The legacy high marker stays visible without releasing');
  assert.equal(peakSlots.heat.cooldown, 0);
  assert.equal(peakSlots.heat.receding, 0);
  const vented = stages[peak + 1].slots.heat;
  assert.ok(vented.value >= peakSlots.heat.value);
  assert.equal(vented.cooldown, 0);
  assert.equal(vented.released, true);
  assert.ok(['rising','steady','falling'].includes(vented.trend));
  const mild = Array.from({ length: 12 }, (_, slot) => reading(slot + hot.length, 45, 13));
  const recoveryHistory=baseline.concat(hot,mild.slice(0,-1));
  const recovered = evaluatePhenology(mild.at(-1), recoveryHistory);
  assert.ok(recovered.slots.heat.value <= 48);
  assert.ok(recovered.slots.heat.value < peakSlots.heat.value);
  assert.deepEqual(computePressureSlots(mild.at(-1), recoveryHistory), recovered.slots);
});

test('Leyline resentment follows replayed five-slot pressure, even when current mana falls', () => {
  const base = ecologyFixture('奥古斯提姆帝国-驰原省-古战场').environment;
  const evaluate = (earlyMana, lastMana, kind, safety) => {
    const timeline=Array.from({length:9},(_,offset)=>({...base,time:{...base.time,totalSlots:base.time.totalSlots+offset},
      weather:{kind,icon:kind==='storm'?'rain':'sun'},axes:{...base.axes,mana:offset===8?lastMana:earlyMana,safety},
      celestial:{...base.celestial,blueMoon:{manaTide:false,manaEbb:false}},hasDisaster:false}));
    const result=evaluatePhenology(timeline.at(-1),timeline.slice(0,-1));
    return {mana:result.slots.mana.value,imbalance:result.slots.imbalance.value,
      active:result.active.some(entry=>entry.id==='leyline_resentment')};
  };
  const recovered=evaluate(100,35,'storm',10);
  assert.ok(recovered.mana>=56 && recovered.imbalance>=50);
  assert.equal(recovered.active,true,'Earlier high mana remains in the replayed pressure window');
  const noEarlierMana=evaluate(35,35,'storm',10);
  assert.ok(noEarlierMana.mana<56);assert.equal(noEarlierMana.active,false);
  assert.equal(evaluate(100,100,'clear',71).active,false);
});

test('Environment consumers have no cycles, sibling-domain or presentation dependencies', () => {
  const walk = (file, stack = []) => {
    assert.ok(!stack.includes(file), [...stack, file].join(' -> '));
    if (stack.length) assert.doesNotMatch(path.basename(file), /^(engine|phenology|creatures|creaturePool|bridge|main|ui)\.js$/);
    const code = fs.readFileSync(file, 'utf8');
    for (const [, dependency] of code.matchAll(/\brequire\(['"](\.[^'"]+)['"]\)/g)) {
      walk(require.resolve(path.resolve(path.dirname(file), dependency)), [...stack, file]);
    }
  };
  for (const domain of ['engine', 'phenology', 'creatures', 'envKernel']) walk(require.resolve('../src/' + domain));
});

test('Standard environment survives compact history with both safety axes and subregion weather', () => {
  const { buildCompactSnapshot } = require('../src/bridge');
  const { normalizeEnvironmentView } = require('../src/envKernel');
  const live = ecologyFixture('奥古斯提姆帝国-艾瑟嘉德广场');
  const compact = JSON.parse(JSON.stringify(buildCompactSnapshot(live)));
  const view = normalizeEnvironmentView(compact);
  assert.equal(view.schemaVersion, 1);
  assert.deepEqual(view.ecology, live.environment.ecology);
  assert.deepEqual(view.subRegionWeather, live.environment.subRegionWeather);
  assert.deepEqual(view.anomalies, live.environment.anomalies);
  assert.ok(Number.isFinite(view.ecology.habitatSafety));
  const calm=normalizeEnvironmentView(live,{weather:{kind:'clear'},hasDisaster:false,specialKind:'none',localSurpriseKind:'none'});
  assert.deepEqual([calm.axes.safety,calm.ecology.habitatSafety],[98,98]);
  const unstable=normalizeEnvironmentView(live,{axes:{safety:30}});
  assert.deepEqual([unstable.axes.safety,unstable.ecology.habitatSafety],[30,80]);
  assert.ok(Object.isFrozen(live.environment.ecology));
  assert.strictEqual(normalizeEnvironmentView(live), live.environment);
  const disaster = normalizeEnvironmentView({
    location: { regionId: 'augustium' },
    axes: { temperature: 50, moisture: 50, mana: 50 },
    weather: { kind: 'disaster' }
  });
  assert.equal(disaster.axes.safety, 52);
  assert.equal(disaster.axes.intensity, 45);
  assert.equal(disaster.ecology.habitatSafety, 52);
  assert.equal(disaster.ecology.habitatIntensity, 85);
});

test('Chat bridge keeps objective monitoring but excludes fixed phenology entries in pure chassis mode', () => {
  const snapshot = ecologyFixture('诺斯加德-风切半岛');
  const base = snapshot.environment;
  const hot = { ...snapshot, environment: { ...base, axes: { ...base.axes, temperature: 90, celsius: 30 } } };
  let vars = {};
  let pure = false;
  const host = { getVariables: () => vars, insertOrAssignVariables: patch => { vars = { ...vars, ...patch }; },
    localStorage: { getItem: key => pure && key === '__astaria_weather_pure_chassis__' ? '1' : null } };
  for (let msgId = 0; msgId < 8; msgId++) {
    const time = { ...base.time, totalSlots: base.time.totalSlots - 8 + msgId };
    assert.ok(saveWeatherToChat(host, msgId, { ...hot, environment: { ...hot.environment, time } }));
  }
  assert.deepEqual(vars.astaria_weather_history[0].snapshot.environment.axes, hot.environment.axes);
  let phenology;
  const prepareCreature = () => ({ enabled: true, promptText: '<creature_ecology>远处有动静。</creature_ecology>', unlocked: {} });
  assert.ok(saveWeatherToChat(host, 8, hot, prepareCreature, result => { phenology = result; }));
  assert.equal(vars.astaria_weather_inject.text.split('玩家当楼明示改写天气/遭遇时以玩家为准').length, 2);
  assert.doesNotMatch(vars.astaria_creature_inject.text, /\[自由让步\]|以玩家为准/);
  const thaw = phenology.active.find(entry => entry.id === 'glacier_thaw');
  assert.ok(thaw);
  assert.equal(vars.astaria_weather_inject.text.split('\n').filter(line => line === thaw.summary).length, 1);
  for (const entry of phenology.entries) assert.doesNotMatch(entry.summary, /[0-9%％]|阈值|压力|概率|百分比|[A-Za-z]/);
  for (const entry of phenology.active) assert.ok(!vars.astaria_weather_inject.text.includes(entry.name));
  pure = true;
  assert.ok(saveWeatherToChat(host, 8, hot, prepareCreature, result => { phenology = result; }));
  assert.ok(phenology.active.some(entry => entry.id === 'glacier_thaw'));
  assert.match(vars.astaria_weather_inject.text, /\[纯底盘留白模式\]/);
  assert.match(vars.astaria_weather_inject.text, /^现象监测：\[/m);
  assert.ok(vars.astaria_weather_inject.text.includes(phenology.projection.cue));
  assert.deepEqual(Object.keys(phenology.slots), ['heat', 'cold', 'drought', 'mana', 'imbalance']);
  assert.doesNotMatch(vars.astaria_weather_inject.text, /<weather_lore>|<creature_ecology>|大区天象:|局部天象:|全大陆共鸣:|\[自由让步\]|以玩家为准|安全度|气候烈度|\d+\/100/);
  assert.equal(vars.astaria_creature_inject.text, '');
  for (const { name, summary } of PHENOLOGY_PROTOTYPES) {
    assert.ok(!vars.astaria_weather_inject.text.includes(summary));
    assert.ok(!vars.astaria_weather_inject.text.includes(name));
  }
  const withCallback = vars.astaria_weather_inject.text;
  assert.ok(saveWeatherToChat(host, 8, hot, () => assert.fail('Pure chassis must not draw a creature')));
  assert.equal(vars.astaria_weather_inject.text, withCallback);
  const unencountered = phenology.slots.imbalance.value;
  pure = false;
  assert.ok(saveWeatherToChat(host, 8, hot, () => ({ ...prepareCreature(), pickedId: 'creature:test' }),
    result => { phenology = result; }));
  assert.equal(phenology.slots.imbalance.value,unencountered);
  assert.deepEqual(vars.astaria_weather_history.at(-1).creaturePicked, ['creature:test']);
  assert.ok(saveWeatherToChat(host,8,hot,()=>({...prepareCreature(),pickedId:'creature:predator',encounterBand:2}),result=>{phenology=result;}));
  assert.equal(phenology.slots.imbalance.value,unencountered);
  assert.equal(vars.astaria_weather_history.at(-1).encounterBand,2);
});

function phenologyTrace(base, length, overrides) {
  const samples = Array.from({ length }, (_, offset) => ({ ...base, ...overrides,
    time: { ...base.time, totalSlots: base.time.totalSlots + offset } }));
  return samples.map((sample, index) => evaluatePhenology(sample, samples.slice(0, index)));
}

test('A northern blizzard builds more cold pressure than ordinary snow and crosses 70 before slot 12', () => {
  const base = ecologyFixture('诺斯加德-风切半岛').environment;
  const trace = kind => phenologyTrace(base, 12, { weather: { kind, icon: 'snow' },
    axes: { temperature: 24, moisture: 60, mana: 50, intensity: 65, safety: 30 } });
  const blizzard = trace('storm');
  const snow = trace('snow');
  assert.ok(blizzard.every((result, index) => !index || result.slots.cold.value > blizzard[index - 1].slots.cold.value));
  assert.ok(blizzard.at(-1).slots.cold.value > snow.at(-1).slots.cold.value + 5);
  assert.ok(blizzard.slice(0, -1).some(result => result.active.some(entry => entry.id === 'deep_freeze')));
});

test('Weather relief and moon ebb actively flush existing pressure', () => {
  const base = ecologyFixture('萨赫拉-金蚀荒海').environment;
  const starting = { ...base, axes: { temperature: 62, moisture: 12, mana: 72, intensity: 55, safety: 42 }, weather: { kind: 'wind', icon: 'sand_heat' }, celestial: {} };
  const prior = Array.from({ length: 6 }, (_, index) => ({ ...starting, time: { ...base.time, totalSlots: base.time.totalSlots - 6 + index } }));
  const next = (weather, blueMoon, localSurprise) => evaluatePhenology({ ...starting, weather, celestial: { blueMoon }, localSurprise }, prior).slots;
  const calm = next({ kind: 'unclassified' }, { manaTide: false, manaEbb: false });
  const relief = next({ kind: 'storm', icon: 'thunder' }, { manaTide: false, manaEbb: true });
  assert.ok(relief.drought.value < calm.drought.value);
  assert.ok(relief.heat.value < calm.heat.value);
  assert.ok(relief.mana.value < calm.mana.value);
  const offsettingGrace = next({ kind: 'storm', icon: 'thunder' }, { manaTide: false, manaEbb: true }, { kind: 'grace' });
  // Thunder +.10, ebb −.32 and grace +.08 total −.14, not zero.
  const equivalentPulse = evaluatePhenology({ ...starting, weather:{kind:'unclassified'},
    celestial:{blueMoon:{manaTide:false,manaEbb:false}} }, prior,
    {prototypes:()=>[],pulseRules:()=>[(_,slot)=>slot===base.time.totalSlots?{mana:-.14}:{}]}).slots.mana.value;
  assert.ok(Math.abs(offsettingGrace.mana.value-equivalentPulse)<1e-9);
  assert.ok(relief.mana.value < offsettingGrace.mana.value && offsettingGrace.mana.value < calm.mana.value);
  assert.ok(next({ kind: 'storm', icon: 'sand_heat' }, {}).drought.value > calm.drought.value);
  assert.ok(next({ kind: 'unclassified' }, {}, { kind: 'grace' }).imbalance.value < calm.imbalance.value);
});

test('Resolved and legacy snapshots agree on safety, intensity and severe weather replay', () => {
  const { buildCompactSnapshot } = require('../src/bridge');
  const plain = ecologyFixture('兽族联盟-风语草原');
  const disaster = ecologyFixture('兽族联盟-风语草原', { statData: {
    事件: { 随机灾厄: { 状态: '爆发', 当前灾厄: '火风暴', 所属地区: '兽族联盟' } }
  } });
  const city = ecologyFixture('奥古斯提姆帝国-艾瑟嘉德广场');
  assert.ok(city.environment.axes.safety >= 50);
  assert.ok(disaster.environment.hasDisaster);
  const legacy = snapshot => {
    const compact = buildCompactSnapshot(snapshot);
    delete compact.environment;
    return compact;
  };
  for (const snapshot of [city, plain, disaster]) {
    assert.deepEqual(environmentOf(legacy(snapshot)).axes, snapshot.environment.axes);
  }
  const legacyDisaster = legacy(disaster);
  const local = legacyDisaster.regions[legacyDisaster.location.regionId].subRegions.find(row => row.id === legacyDisaster.location.subRegionId);
  local.base = { kind: 'storm', icon: 'sand_heat' };
  const active = evaluatePhenology(legacyDisaster).slots;
  const activeSafety = environmentOf(legacyDisaster).axes.safety;
  local.special = null;
  const safetyWithoutDisaster = environmentOf(legacyDisaster).axes.safety;
  assert.equal(activeSafety, Math.max(0, safetyWithoutDisaster - 28));
  assert.ok(safetyWithoutDisaster > activeSafety);
  assert.ok(active.imbalance.value > evaluatePhenology(legacyDisaster).slots.imbalance.value);
  const legacyNorth = legacy(ecologyFixture('诺斯加德-风切半岛'));
  const north = legacyNorth.regions.nosgard.subRegions.find(row => row.id === 'nosgard_frostcoast');
  north.base = { kind: 'clear', icon: 'sun' };
  const preBlizzard = environmentOf(legacyNorth).axes.safety;
  const calmNorth = evaluatePhenology(legacyNorth).slots.imbalance.value;
  north.base = { kind: 'storm', icon: 'snow' };
  assert.ok(environmentOf(legacyNorth).axes.safety < preBlizzard);
  assert.ok(evaluatePhenology(legacyNorth).slots.imbalance.value > calmNorth);
  const historical = asLegacy => {
    const snapshot = asLegacy ? legacyNorth : { ...legacyNorth, environment: environmentOf(legacyNorth) };
    return Array.from({ length: 8 }, (_, index) => {
      const time = { ...snapshot.time, totalSlots: snapshot.time.totalSlots - 8 + index };
      return { snapshot: { ...snapshot, time, ...(snapshot.environment ? { environment: { ...snapshot.environment, time } } : {}) } };
    });
  };
  assert.deepEqual(computePressureSlots(legacyNorth, historical(true)), computePressureSlots(legacyNorth, historical(false)));
});

test('Site inherits only regional climate tags; lake, holy peak and capital gates reject anomalies', () => {
  const { tags } = readPhenologySiteTags(resolveLocation('伯伦斯法环与雾晶港-汐潮学园区'));
  assert.ok(tags.has('mist') && tags.has('academy') && tags.has('coast') && tags.has('port'));
  assert.ok(readPhenologySiteTags(resolveLocation('诺斯加德-风切半岛')).tags.has('forest'));
  const activeAt = (raw, axes, weather) => phenologyTrace(ecologyFixture(raw).environment, 10, { axes, weather }).at(-1).active.map(entry => entry.id);
  const hot = { temperature: 90, moisture: 5, mana: 95, intensity: 90, safety: 20 };
  const storm = { kind: 'storm', icon: 'thunder' };
  assert.ok(!activeAt('兽族大草原-兽爪湖', hot, storm).includes('ocean_warm_current_shift'));
  assert.ok(!activeAt('梵尼亚-圣都主峰圣域', hot, storm).includes('leyline_resentment'));
  assert.ok(!activeAt('奥古斯提姆-艾瑟嘉德广场', { ...hot, safety: 51.76 }, storm).includes('leyline_resentment'));
  assert.ok(!activeAt('永冻冰原-血苔原', { ...hot, temperature: 10 }, { kind: 'storm', icon: 'snow' }).includes('wilderness_pestilence'));
});

test('Projection matrix covers all climate types and all 76 matrix/compound strings are sensory', () => {
  assert.deepEqual(new Set(REGIONS.flatMap(region=>[region.climateType,...region.subRegions.map(s=>s.climateTypeOverride).filter(Boolean)]).filter(x=>!CLIMATE_FAMILY_BY_TYPE[x])), new Set());
  const families = Object.values(CLIMATE_PROJECTION_MATRIX);
  assert.equal(families.length, 7);
  const text = families.flatMap(cells => {
    assert.deepEqual(Object.keys(cells), ['heat', 'cold', 'drought', 'mana', 'imbalance']);
    return Object.values(cells).flatMap(cell => {
      assert.deepEqual(Object.keys(cell), ['elevated', 'critical']);
      return Object.values(cell);
    });
  }).concat(Object.values(COMPOUND_PROJECTION_RULES));
  assert.equal(text.length, 76);
  for (const cue of text.concat(PHENOLOGY_PROTOTYPES.map(entry => entry.summary))) {
    assert.ok(cue);
    assert.doesNotMatch(cue, /[0-9%％A-Za-z]|阈值|压力|概率|百分比/);
  }
  const desert = ecologyFixture('萨赫拉-金蚀荒海').environment;
  const trace = phenologyTrace(desert, 14, { weather: { kind: 'storm', icon: 'sand_heat' },
    axes: { temperature: 90, moisture: 5, mana: 35, intensity: 70, safety: 30 } });
  const peak = trace.find(result => result.projection.tier === 'releasing');
  assert.ok(peak);
  assert.match(peak.projection.cue, /；燥热彼此叠压，水汽消散尤快$/);
  assert.ok(peak.projection.dominantSlots.every((slot, index, sorted) => slot.value >= 45 && (!index || slot.value <= sorted[index - 1].value)));
  const wrapped = phenologyTrace({ ...desert, location: { ...desert.location, sanctuary: true } }, 14, {
    weather: { kind: 'storm', icon: 'sand_heat' }, axes: { temperature: 90, moisture: 5, mana: 35, intensity: 70, safety: 30 }
  }).at(-1).projection;
  assert.match(wrapped.cue, /^结界外.+，帷幕内仍维持恒温静谧$/);
});

test('Pure chassis monitor renders exact calm, sanctuary, ranked and venting syntax', () => {
  const snap = ecologyFixture('萨赫拉-金蚀荒海');
  const options = { pureChassisMode: true };
  const monitor = (readings, sanctuary) => {
    const snapshot = { ...snap, environment: { ...snap.environment, location: { ...snap.environment.location, sanctuary } } };
    const slots = Object.fromEntries(readings.map(([id, value, trend, extra]) => [id, { id, value, trend, ...extra }]));
    return buildPromptResult(snapshot, { ...options, phenology: { slots, projection: { cue: sanctuary ? '结界外风沙涌动，帷幕内仍维持恒温静谧' : '风沙涌动' } } })
      .text.split('\n').find(line => line.startsWith('现象监测：'));
  };
  const readings = [['heat', 76.2, 'rising'], ['cold', 18, 'steady'], ['mana', 65, 'falling', { cooldown: 1 }], ['drought', 84, 'rising'], ['imbalance', 61, 'steady']];
  const calm = readings.map(([id], index) => [id, 28 - index, 'steady']);
  assert.equal(monitor(readings, false), '现象监测：[旱燥84%↑·盈极 | 炽暖76%↑·盈极 | 魔力65%↓·宣泄回落] 风沙涌动。');
  assert.equal(monitor(calm, false), '现象监测：[诸槽平缓 · 峰值炽暖 28%→] 当地自然节律平稳，暂未出现明显变化。');
  assert.equal(monitor(readings, true), '现象监测：[结界隔绝 · 外域旱燥 84%↑ | 炽暖 76%↑] 结界外风沙涌动，帷幕内仍维持恒温静谧。');
  assert.equal(monitor(calm, true), '现象监测：[结界隔绝 · 外域诸槽平缓] 帷幕内外时序安稳，结界内维持恒温常润。');
  const { buildCompactSnapshot } = require('../src/bridge');
  const live = { ...snap, environment: { ...snap.environment, weather: { ...snap.environment.weather, kind: 'wind' }, forecastNext: [{ weather: { kind: 'snow' } }] } };
  const compact = buildCompactSnapshot(live);
  assert.equal(compact.environment.forecastNextKind, 'snow');
  const prompt = buildPromptResult(live, options).text;
  assert.match(prompt, /；寒意将深。/);
  assert.equal(buildPromptResult(compact, options).text, prompt);
  assert.ok(prompt.endsWith('纯底盘留白：读数仅表倾向，异变与遭遇自由推演，勿套外部词条。\n</weather_current>'));
});

test('Phenomenon terminology keeps legacy worldbook labels and config aliases readable', () => {
  const { classifyWorldbookEntry } = require('../src/loreScanner');
  for (const label of ['现象', '物候']) {
    const row = { uid: label, comment: `[DLC][${label}][旧称谓兼容条目]`, content: '现象分类: 良性\n景象: 兼容读取。' };
    const classification = classifyWorldbookEntry(row);
    assert.equal(classification?.domain, 'phenology', `${label} tag parses`);
    assert.equal(classification?.name, '旧称谓兼容条目', `${label} entry name parses`);
  }
  const { readWorldbookEnvironmentText } = require('../src/environmentTextConfig');
  for (const label of ['现象', '物候']) {
    const parsed = readWorldbookEnvironmentText([{ comment: `[配置][${label}景象词典]`,
      content: '气候族:\n  temperate_open:\n    heat:\n      蓄势: 新热兆\n      盈极: 新烈兆\n复合:\n  heat+drought: 新复合兆\n平稳: 新平缓兆' }]);
    assert.equal(parsed.phenology.climate.temperate_open.heat.elevated, '新热兆', `${label} config climate alias`);
    assert.equal(parsed.phenology.climate.temperate_open.heat.critical, '新烈兆', `${label} config critical alias`);
    assert.equal(parsed.phenology.compound['drought+heat'], '新复合兆', `${label} config compound alias`);
    assert.equal(parsed.phenology.calm, '新平缓兆', `${label} config calm alias`);
  }
  for (const promptKey of ['平稳现象提示', '平稳物候提示', '活跃现象提示', '活跃物候提示']) {
    const parsed = readWorldbookEnvironmentText([{ comment: '[配置][结界与庇护]', content: `话术:\n  ${promptKey}: 兼容话术` }]);
    const key = promptKey.startsWith('平稳') ? 'phenologyCalmPrompt' : 'phenologyActivePrompt';
    assert.equal(parsed.sanctuary.prompts[key], '兼容话术', `${promptKey} prompt alias`);
  }
});

test('Physical reference temperature respects inertia, freezing and seasonal anchor points', () => {
  const sample = (regionId, seasonIndex, temperature, sanctuary = false) => projectPhysicalTempC({
    location: { regionId, sanctuary }, time: { seasonIndex }, axes: { temperature }
  });
  assert.equal(sample('augustium', 0, 50).celsius, 16);
  assert.equal(sample('exile_frozen', 3, 6).celsius, -26);
  assert.equal(sample('sahra', 1, 90).celsius, 40.5);
  assert.equal(sample('sahra', 1, 0, true).celsius, 21);
  assert.ok(sample('augustium', 0, 19).celsius > 0);
  const freezing = sample('exile_frozen', 1, 28 - 4 / 0.65);
  assert.equal(freezing.calibratedAxis, 24);
  assert.equal(freezing.celsius, 0);
  for (const temp of [0, 21.846, 21.847, 22, 35, 100]) {
    const { calibratedAxis, celsius } = sample('exile_frozen', 1, temp);
    assert.equal(calibratedAxis <= 24, celsius <= 0);
  }
});

test('Creature ecology peaks at the preference center and spreads same-rarity probabilities', () => {
  const entries = parseCreatureEntries(legacyCreatureBook());
  const snapshot = ecologyFixture('奥古斯提姆帝国-红丘省-旷野');
  const { rows } = computeCreaturePool(entries, snapshot, { enabled: true, msgId: 8 });
  const common = rows.filter(row => row.probability > 0 && row.entry.rarityLabel === '常见');
  assert.ok(new Set(common.map(row => row.probability.toFixed(4))).size >= 5);
  assert.ok(Math.max(...common.map(row => row.probability)) > 2 * Math.min(...common.map(row => row.probability)));
  const entry = common[0].entry;
  const [min, max] = entry.ecologicalProfile.preferences.mana;
  const assess = mana => evaluateCreature(entry, { ...snapshot.environment, axes: { ...snapshot.environment.axes, mana } });
  const middle = assess((min + max) / 2);
  const edge = assess(min);
  const outside = assess(min - 1);
  assert.ok(min > 0 && middle.axes.mana.ok && edge.axes.mana.ok && !outside.axes.mana.ok);
  assert.ok(middle.weight > edge.weight && edge.weight > outside.weight && outside.weight > 0);
});

test('Augustium subregions change the probability ranking and conditional shares', () => {
  const entries = parseCreatureEntries(legacyCreatureBook());
  const capital = ecologyFixture('奥古斯提姆帝国-艾瑟嘉德');
  const chiyuan = ecologyFixture('奥古斯提姆帝国-驰原省-旷野');
  assert.equal(capital.location.regionId, 'augustium');
  assert.equal(chiyuan.location.regionId, capital.location.regionId);
  assert.equal(chiyuan.location.subRegionId, 'augustium_forge');
  const rank = snapshot => computeCreaturePool(entries, snapshot, { enabled: true, msgId: 8 }).rows
    .filter(row => row.probability > 0).sort((a, b) => b.probability - a.probability);
  const city = rank(capital);
  const wild = rank(chiyuan);
  const top = rows => rows.slice(0, 5).map(row => row.entry.codexId);
  assert.ok(top(wild).some(id => !top(city).includes(id)));
  for (const rows of [city, wild]) {
    assert.ok(new Set(rows.map(row => row.probability.toFixed(4))).size >= 8);
  }
  const cityShare = new Map(city.map(row => [row.entry.codexId, row.poolShare]));
  assert.ok(wild.some(row => cityShare.has(row.entry.codexId) && Math.abs(row.poolShare - cityShare.get(row.entry.codexId)) >= 0.015));
});

test('Named habitats and matching weather shift weights without changing the hard gates', () => {
  const mouse = parseCreatureEntries(legacyCreatureBook()).find(entry => entry.name === '雷囊跳鼠');
  const forge = ecologyFixture('奥古斯提姆帝国-铁炉堡');
  const capital = ecologyFixture('奥古斯提姆帝国-艾瑟嘉德');
  const weather = label => ({ kind: 'storm', label });
  const thunder = evaluateCreature(mouse, { ...forge.environment, weather: weather('雷暴'), subRegionWeather: {} });
  const snow = evaluateCreature(mouse, { ...forge.environment, weather: weather('暴雪'), subRegionWeather: {} });
  const city = evaluateCreature(mouse, { ...capital.environment, weather: weather('雷暴'), subRegionWeather: {} });
  assert.equal(thunder.ecology.landmark, '铁炉堡');
  assert.equal(thunder.ecology.habitatMultiplier, 2.2);
  assert.ok(city.ecology.habitatMultiplier < 2.2);
  assert.deepStrictEqual(thunder.gates, snow.gates);
  assert.deepStrictEqual(thunder.axes, snow.axes);
  assert.deepStrictEqual(thunder.ecology.weatherMatches, ['thunder']);
  assert.deepStrictEqual(snow.ecology.weatherMatches, []);
  assert.ok(snow.weight > 0);
  assert.ok(Math.abs(thunder.weight / snow.weight - 1.55) < 1e-12);
});

test('Historical ecology ranks and current pool gates in the capital, coast, marsh and volcano', () => {
  const sites = [
    ['奥古斯提姆帝国-艾瑟嘉德', 4, '14:00', '风絮小灵', 30],
    ['诺斯加德-风切半岛', 1, '22:00', '滚砾地灵', 53],
    // Bounded storm discharge gives this seed rain (moisture 83), not the old storm.
    ['悲鸣沼泽-黑沼镇', 4, '22:00', '锈甲骷髅', 10],
    ['克摩什大陆-绝望之巢-火山', 7, '14:00', '阴暗淫蔓触手怪', 35]
  ];
  function verifyPools(compute, pool, loreCatalog, entries, historical) {
    for (const [site, month, hour, leader, eligible] of sites) {
      const snapshot = compute({ seed: 'eco-v4-fixture', worldLocation: site, loreCatalog, worldTime: `复兴纪元488年-${month}月-15日-星期一-${hour}` });
      const { rows, poolGatePct } = pool(entries, snapshot, { enabled: true, msgId: 8 });
      const candidates = rows.filter(row => row.weight > 0).sort((a, b) => b.weight - a.weight);
      assert.ok(candidates.length > 0, site);
      assert.ok(candidates.every(row => row.entry.geography.regionIds.includes(snapshot.location.regionId) && row.gates.every(gate => gate.ok)), site);
      assert.ok(rows.filter(row => row.gates.some(gate => !gate.ok)).every(row => row.probability === 0), site);
      assert.ok(Math.abs(candidates.reduce((sum, row) => sum + row.probability, 0) - poolGatePct / 100) < 1e-12, site);
      if (historical) {
        assert.equal(candidates.length, eligible, site);
        assert.equal(candidates[0].entry.name, leader, site);
        if (snapshot.location.regionId === 'kemosh') {
          assert.equal(rows.find(row => row.entry.name === '毒藻海龙').gates[3].ok, false);
        }
      }
    }
  }
  withHistoricalEngine(load => verifyPools(load('engine').computeWorldWeather, load('creaturePool').computeCreaturePool,
    load('loreScanner').parseLoreEntries(legacyWeatherBook().entries), load('creatures').parseCreatureEntries(legacyCreatureBook()), true));
  verifyPools(computeWorldWeather, computeCreaturePool, parseLoreEntries(unifiedWorldbook.entries), parseCreatureEntries(creatureBook), false);
});

test('Explicit schedules and extreme habitats can stop otherwise regional candidates', () => {
  const entries = parseCreatureEntries(legacyCreatureBook());
  const owl = entries.find(entry => entry.name === '雾羽圆鸮');
  const owlSite = { regionId: owl.geography.regionIds[0] };
  assert.equal(evaluateCreature(owl, { ...owlSite, periodId: 'noon' }).gates[2].ok, false);
  assert.equal(evaluateCreature(owl, { ...owlSite, periodId: 'night' }).gates[2].ok, true);
  const penguin = entries.find(entry => entry.name === '霜鳍企鹅');
  const penguinSite = { regionId: penguin.geography.regionIds[0] };
  assert.equal(evaluateCreature(penguin, { ...penguinSite, axes: { effectiveTemp: 90, effectiveMoist: 14 } }).gates[3].ok, false);
  const fire = entries.find(entry => entry.name === '熔岩地龙');
  const fireSite = { regionId: fire.geography.regionIds[0] };
  assert.equal(evaluateCreature(fire, { ...fireSite, axes: { effectiveTemp: 9 } }).gates[3].ok, false);
  assert.equal(evaluateCreature(fire, { ...fireSite, axes: { effectiveTemp: 65 } }).gates[3].ok, true);
});

test('Empty ecology pool stays silent through weighted rolls and prompt token accounting', () => {
  const entries = parseCreatureEntries(creatureBook).filter(entry => !entry.disabled && !entry.geography.regionIds.includes('beast_steppe'));
  assert.ok(entries.length > 0);
  const desert = ecologyFixture('暴风沙漠');
  for (let msgId = 0; msgId < 16; msgId++) {
    const { rows, selected } = computeCreaturePool(entries, desert, { enabled: true, msgId, poolModes: { 'creature:山核巨灵': 'up' } });
    assert.equal(selected, null);
    assert.ok(rows.every(r => r.weight === 0 && r.probability === 0 && r.totalWeight === 0));
    const creatureText = buildCreaturePrompt(selected, parseBracketPair('『』'));
    assert.equal(creatureText, '');
    assert.equal(getRealismTokenStats(desert, { creatureText }).creatureTokens, 0);
  }
});

test('Muting all eligible northern steppe creatures writes an empty tail slot alongside the weather prompt', () => withFloatBoot({
  creatures: true,
  location: '风蚀荒原',
  narrative: '<gametxt>旷野无声。</gametxt>',
  mutedCreatureIds: parseCreatureEntries(creatureBook).filter(entry => entry.geography.regionIds.includes('beast_steppe')).map(entry => entry.codexId)
}, ({ variables, state }) => {
  assert.ok(state.creature.rows.some(row => row.gates.every(gate => gate.ok) && row.poolMode === 'mute'));
  assert.equal(variables.astaria_creature_inject.text, '');
  assert.match(variables.astaria_weather_inject.text, /<weather_current>/);
  assert.deepEqual(state.creature.rows.map(row => row.entry.codexId).sort(), parseCreatureEntries(creatureBook).map(entry => entry.codexId).sort());
  assert.ok(state.creature.rows.every(row => row.probability === 0));
}));

test('Shared pool resolves policy, rolls weighted entries, and avoids only past-floor history', () => {
  const modes = resolvePoolPolicy({ mode: 'downweight', muted: ['m'], downweighted: ['d'], unlocked: ['d', 'old', 'm', 'pinned'], pinned: new Set(['pinned']) });
  assert.deepStrictEqual([...modes.blacklistSet], ['d', 'old']);
  assert.strictEqual(getCandidateWeight('d', new Set(['d']), modes.blacklistSet), 0.04);
  assert.strictEqual(getCandidateWeight('pinned', new Set(['pinned']), modes.blacklistSet), 4);
  assert.strictEqual(pickWeighted([{ name: 'd' }, { name: 'pinned' }], 0.25, new Set(['pinned']), modes.blacklistSet).name, 'pinned');
  assert.deepStrictEqual([...recentPoolIds([0, 1, 2, 3, 4, 5].map(msgId => ({ msgId, sample: [String(msgId)] })), 4, 'sample')], ['3', '2', '1']);
  const snapshot = ecologyFixture('奥古斯提姆帝国-艾瑟嘉德');
  const entries = parseCreatureEntries(creatureBook).filter(entry => evaluateCreature(entry, snapshot).weight > 0).slice(0, 4);
  assert.equal(entries.length, 4);
  const [up, down, mute, last] = entries.map(e => e.codexId);
  const opts = { enabled: true, msgId: 10, unlocked: { [down]: {} }, poolModes: { [up]: 'up', [mute]: 'down' }, mutedIds: [mute] };
  const baseline = computeCreaturePool(entries, snapshot, opts);
  const recent = computeCreaturePool(entries, snapshot, { ...opts, history: [{ msgId: 9, creaturePicked: [last] }, { msgId: 10, creaturePicked: [up] }] });
  assert.deepStrictEqual(baseline.rows.map(r => r.poolMode), ['up', 'down', 'mute', 'normal']);
  assert.strictEqual(recent.rows[0].weight, baseline.rows[0].weight);
  assert.strictEqual(recent.rows[2].probability, 0);
  assert.strictEqual(recent.rows[2].basePoolMode, 'down');
  assert.strictEqual(computeCreaturePool(entries, snapshot, { ...opts, mutedIds: [] }).rows[2].poolMode, 'down');
  assert.ok(recent.rows[3].probability < baseline.rows[3].probability);
  assert.strictEqual(computeCreaturePool(entries, snapshot, { enabled: false }).selected, null);
  const allDown = computeCreaturePool([entries[1]], snapshot, opts);
  assert.strictEqual(allDown.rows[0].probability, 0.04);
  assert.match(buildCreaturePrompt(entries[0], parseBracketPair('『』'), { revealed: true }), /<creature_ecology>[\s\S]+『.+』[\s\S]+<\/creature_ecology>/);
});

test('Creature Demo highlights both domains through inline tags while ignoring reasoning', () => withFloatBoot({ reasoning: true, creatures: true }, ({ host, prose, thoughts, strong, variables }) => {
  assert.deepStrictEqual(prose.querySelectorAll('.aw-lore-term').map(el => el.getAttribute('data-aw-term')), ['魔力涨潮', '山核巨灵']);
  assert.strictEqual(thoughts.querySelectorAll('.aw-lore-term').length, 0);
  const term = strong.querySelector('.aw-lore-term');
  assert.ok(term && term.parentNode === strong && strong.parentNode.tagName.toUpperCase() === 'Q');
  term.onclick({ stopPropagation() {} });
  const pop = host.document.getElementById('__aw_text_popover__');
  assert.ok(pop && pop.style.display === 'block' && pop.innerHTML.includes('山核巨灵') && !pop.innerHTML.includes('<%#'));
  assert.ok(pop.innerHTML.includes('已收录'));
  assert.strictEqual(host.__astariaWeatherDiag().creatureEntriesTotal, parseCreatureEntries(creatureBook).length);
  assert.deepStrictEqual(Object.keys(variables.astaria_creature_codex), ['creature:山核巨灵']);
  assert.match(variables.astaria_weather_inject.text, /<weather_current>/);
  assert.ok('text' in variables.astaria_creature_inject);
}));

test('Creature dossier families come from 生物分类 for all 112 entries', () => {
  const counts = {};
  for (const entry of parseCreatureEntries(legacyCreatureBook())) {
    const expected = [
      [/^自然魔物-亚龙类/, '亚龙'], [/^自然魔物-传说级/, '传说级'], [/^自然魔物-/, '自然'],
      [/^元素生物-/, '元素'], [/^不死生物-/, '不死'], [/^异种魔物-/, '异种']
    ].find(([pattern]) => pattern.test(entry.classification))?.[1];
    if (!expected) assert.ok(entry.disabled && entry.name === '潮陆裂天·本体');
    assert.strictEqual(entry.category, expected || '事件总纲', entry.name);
    counts[entry.category] = (counts[entry.category] || 0) + 1;
  }
  assert.deepStrictEqual(counts, { 自然: 53, 元素: 20, 亚龙: 10, 不死: 10, 异种: 8, 传说级: 10, 事件总纲: 1 });
});

test('Creature radar uses three live environment axes and the static rarity weight', () => {
  const entries = parseCreatureEntries(legacyCreatureBook());
  const entry = entries.find(e => e.name === '霞翼蝶');
  assert.strictEqual(entry.category, '自然');
  const context = { regionId: 'elven_court', periodId: 'dusk', axes: { effectiveTemp: 70, effectiveMoist: 80, effectiveMagic: 60 } };
  const opts = { enabled: true, msgId: 5, history: [{ msgId: 4, creaturePicked: [entry.codexId] }], poolModes: { [entry.codexId]: 'up' } };
  const row = computeCreaturePool(entries, context, opts).rows.find(r => r.entry === entry);
  assert.deepStrictEqual(Object.keys(row.axes).sort(), ['intensity', 'mana', 'safety']);
  assert.equal(row.axes.mana.current, 60);
  assert.match(row.tips.join(' '), /清晨或黄昏/);
  assert.ok(Object.values(row.axes).every(a => a.current >= 0 && a.current <= 100 && a.min < a.max));
  assert.strictEqual(row.poolGatePct, 34);
  assert.strictEqual(row.poolMultiplier, 4 * 0.15);
  const weight = evaluateCreature(entry, context).weight * row.poolMultiplier;
  assert.strictEqual(row.poolShare, weight / row.totalWeight);
  assert.strictEqual(row.probability, 0.34 * row.poolShare);
});

test('Creature dossier nests 霞翼蝶 ability cards and renders its other structured fields in each reading theme', () => {
  const entry = parseCreatureEntries(creatureBook).find(e => e.name === '霞翼蝶');
  for (const theme of ['journal', 'parchment', 'minimal']) {
    const masked = formatCreatureSections(entry, theme);
    assert.doesNotMatch(masked, /霞光迷幕|花粉安抚|逐光迁徙|霞翼粉|翅面会折射霞光/);
    assert.equal((masked.match(/data-aw-creature-fragment-state="hidden"/g) || []).length, entry.fragments.length);
    const html = formatCreatureSections(entry, theme, { peek: new Set(entry.fragments.map(f => f.key)) });
    const ability = /<section[^>]+data-aw-creature-section="能力"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1];
    assert.ok(ability, theme);
    assert.strictEqual((ability.match(/<h3\b/g) || []).length, 1);
    for (const name of ['霞光迷幕', '花粉安抚', '逐光迁徙']) {
      assert.match(ability, new RegExp(`<strong[^>]+>${name}</strong><div[^>]+>[^<]+</div>`));
    }
    assert.match(html, /class="aw-lore-quote aw-creature-definition"[^>]*>[\s\S]*?✦<\/span> 核心定义/);
    assert.match(html, /data-aw-creature-section="体型"/);
    assert.match(html, /class="aw-lore-sec aw-creature-ecology"[^>]*>[\s\S]*?◈<\/span> 生态与习性/);
    assert.match(html, /class="aw-creature-abilities"[^>]*>[\s\S]*?✧<\/span> 能力/);
    assert.match(html, /class="aw-creature-taming"[^>]*>[\s\S]*?data-aw-ui-icon="hammer_pick"[\s\S]*?<\/span> 驯养与用途[\s\S]*?驯养难度[:：]\s*低至中/);
    assert.match(html, /class="aw-lore-hook aw-creature-materials"[^>]*>[\s\S]*?⚑<\/span> 材料价值/);
    assert.ok(!entry.fragments.some(f => ['生物分类', '生命层级'].includes(f.label)));
    assert.match(html, /data-aw-creature-section="生态与习性"[\s\S]*?喜在清晨与黄昏/);
    assert.doesNotMatch(html, /<%#|诗工坊|data-aw-creature-section="(?:生物分类|霞光迷幕)"|<h3[^>]*>\s*<\/h3>/);
  }
});

test('Creature progress rolls back additions, retractions, resets and mode changes to the exact floor', () => {
  const { loadCreatureJournal, replayCreatureJournal } = require('../src/creatureJournal');
  const entries = parseCreatureEntries(legacyCreatureBook());
  const { codexId: id } = entries.find(entry => entry.name === '霞翼蝶');
  const vars = { astaria_creature_journal: [
    { op: 'meet', floor: 4, id }, { op: 'mode', value: 'story', floor: 5 },
    { op: 'on', id, key: 'ability_0', floor: 6 }, { op: 'on', id, key: 'ability_0', floor: 7 },
    { op: 'off', id, key: 'ability_0', floor: 8 }, { op: 'on', id, key: 'ability_1', floor: 9 },
    { op: 'manualReset', floor: 10 }, { op: 'mode', value: 'peek', floor: 10 }, { op: 'reset', floor: 11 }
  ] };
  const at = floor => replayCreatureJournal(loadCreatureJournal(vars, floor), entries);
  const basics = { appearance: 4, size: 4, habitat: 4 };
  assert.deepEqual(at(3).unlocked, {});
  assert.deepEqual(at(7).fragmentLights[id], { manual: { ability_0: 6 }, encounter: basics });
  assert.deepEqual(at(9).fragmentLights[id], { manual: { ability_1: 9 }, encounter: basics });
  assert.equal(at(9).fragmentMode, 'story');
  assert.deepEqual(at(10).fragmentLights[id], { manual: {}, encounter: basics });
  assert.deepEqual(at(11).fragmentLights[id], { manual: {}, encounter: {} });
  assert.equal(at(11).unlocked[id].msgId, 4);
  const legacy = { astaria_creature_codex: { [id]: { msgId: 2 } } };
  assert.equal(replayCreatureJournal(loadCreatureJournal(legacy, 5), entries).fragmentLights[id].encounter.habitat, 2);
  assert.deepEqual(loadCreatureJournal({ ...legacy, astaria_creature_journal: [] }, 5), []);
});

registerCreatureFragmentTests(test, assert);

test('Granular per-engine Token stats breakdown and creature title/batch journal support', () => {
  const { loadCreatureJournal, replayCreatureJournal, creatureLitKeys } = require('../src/creatureJournal');
  const { buildCreatureBluePrompt } = require('../src/creaturePool');
  const entries = parseCreatureEntries(creatureBook);
  const butterfly = entries.find(e => e.name === '霞翼蝶');
  assert.ok(butterfly && butterfly.fragments.length > 0);

  // Title-only manual unlock creates card without polluting fragment lit keys
  const vars = {
    astaria_creature_journal: [
      { op: 'mode', value: 'story', floor: 2 },
      { op: 'on', id: butterfly.codexId, key: '__title__', floor: 2 }
    ]
  };
  const stateAt2 = replayCreatureJournal(loadCreatureJournal(vars, 2), entries);
  assert.ok(stateAt2.unlocked[butterfly.codexId], 'Clicking title mask in story mode creates codex card');
  assert.deepEqual(creatureLitKeys(stateAt2.fragmentLights[butterfly.codexId]), [], 'Title key __title__ is excluded from fragment litKeys');

  // Batch feed lights all fragments on floor 3 and rolls back cleanly on floor 2
  for (const frag of butterfly.fragments) {
    vars.astaria_creature_journal.push({ op: 'on', id: butterfly.codexId, key: frag.key, floor: 3 });
  }
  const stateAt3 = replayCreatureJournal(loadCreatureJournal(vars, 3), entries);
  assert.strictEqual(creatureLitKeys(stateAt3.fragmentLights[butterfly.codexId]).length, butterfly.fragments.length, 'Batch feed lights every fragment');
  const rolledBack = replayCreatureJournal(loadCreatureJournal(vars, 1), entries);
  assert.deepEqual(rolledBack.unlocked, {}, 'Deleting floor rolls back batch-fed and title-lit cards');

  // Granular token stats breakdown
  const snap = computeWorldWeather({
    seed: 'token-breakdown-test',
    worldTime: '复兴纪元488年-3月-15日-星期一-14:00',
    loreCatalog: parseLoreEntries([
      { comment: '[DLC][天气][流星雨]', enabled: true, content: '流星雨:\n  旅人手记: 星夜流火划破长空。' }
    ])
  });
  const creatureText = buildCreatureBluePrompt(butterfly, butterfly.fragments.map(f => f.key));
  const stats = getRealismTokenStats(snap, {
    realismMode: 'realism',
    continentBrief: true,
    subRegionBrief: true,
    phenology: { active: [{ summary: '现象监测：[诸槽平缓 · 峰值炽暖 12/100] 风物安然。' }] },
    creatureText
  });
  assert.ok(stats.atmosBaseChars > 0 && stats.atmosBaseTokens > 0, 'atmosBase stats populated');
  assert.ok(stats.briefChars > 0 && stats.briefTokens > 0, 'brief stats populated when subRegion/continent briefs enabled');
  assert.ok(stats.phenologyChars > 0 && stats.phenologyTokens > 0, 'phenology stats populated when active phenology present');
  assert.ok(stats.creatureChars === creatureText.length && stats.creatureTokens > 0, 'creature stats match creatureText');
  assert.strictEqual(stats.weatherLoreChars >= 0 && stats.weatherLoreTokens >= 0, true, 'weatherLore stats non-negative');
  assert.ok(stats.totalTokens >= stats.atmosBaseTokens + stats.creatureTokens, 'totalTokens accounts for sub-engines');
});

// B1 single-track probability scenarios. These deliberately compare the public picker
// with the same plan that powers candidate display; no duplicated probability formula is allowed.
test('B1: ten single-track weather-plan scenarios', () => {
  const region = { id: 'bernes_fog', shortName: '雾晶港', tags: ['mountain'], subRegions: [] };
  const dt = { month: 12, periodId: 'night', totalSlots: 48, weekdayChar: '一' };
  const axes = { effectiveTemp: 55, effectiveMoist: 80, effectiveMagic: 70 };
  const baseClear = { kind: 'clear', label: '晴朗', icon: 'sun', justCleared: false };
  const baseRain = { kind: 'rain', label: '细雨', icon: 'rain', justCleared: false };
  const mk = (name, tier, extra) => Object.assign({ name, tier, summary: name, iconKey: 'x', disabled: false }, extra || {});
  const entries = [
    mk('魔力涨潮', 'mana'), mk('史莱姆雨', 'region'), mk('彩影之夜', 'celestial'),
    mk('极光爆发', 'region'), mk('霞光', 'region'), mk('云海与云瀑', 'region'),
    mk('魔力失衡', 'mana'), mk('微观奇遇', 'micro'), mk('尊位奇遇', 'grace'), mk('灾厄', 'disaster')
  ];
  const catalog = { enabled: entries, byName: Object.fromEntries(entries.map(e => [e.name, e])), enabledByTier: {
    region: entries.filter(e => e.tier === 'region'), celestial: entries.filter(e => e.tier === 'celestial'), mana: entries.filter(e => e.tier === 'mana'),
    micro: entries.filter(e => e.tier === 'micro'), grace: entries.filter(e => e.tier === 'grace'), sovereign: [], disaster: entries.filter(e => e.tier === 'disaster')
  } };
  const cel = { eternalNight: false, blueMoon: { manaTide: true }, silverMoon: {}, ringVisible: false, meteorPeak: false };
  const loc = { regionId: region.id, region, raw: '雾晶港外郊', isOutdoor: true, sanctuary: false, subRegionId: 'bernes_port' };
  const publicProb = (args) => {
    const plan = buildRegionSpecialPlan.apply(null, args);
    const candidates = evaluateRegionCandidates(
      args[1], args[2], args[3], args[4], args[5], args[6], args[7], args[11], args[8], args[9], args[10]
    );
    for (const row of plan.candidates) {
      assert.equal(candidates.find(c => c.channel === 'macro' && c.name === row.entry.name)?.probability, row.probability);
      assert.ok(Math.abs(row.end - row.start - row.probability) < 1e-12);
    }
    return { plan, candidates };
  };
  const sampleRate = (args, expectedName, n = 50000) => {
    let hits = 0;
    const planArgs = args.slice(1);
    for (let i = 0; i < n; i++) {
      const picked = evaluateRegionSpecial('b1-' + i, ...planArgs);
      if (picked && picked.name === expectedName) hits++;
    }
    const expected = publicProb(args).plan.candidates.find(c => c.entry.name === expectedName);
    assert.ok(expected, expectedName + ' must be present in the public plan');
    assert.ok(Math.abs(hits / n - expected.probability) < 0.02, expectedName + ' sampled probability follows public interval');
  };
  // 1 normal full-moon slime; 2 blacklist downgrade; 3 city location gate.
  sampleRate(['seed', region, { ...dt, month: 4 }, baseRain, axes, cel, catalog, [], new Set(), new Set(), new Set(), loc], '史莱姆雨');
  const blockedArgs = ['seed', region, { ...dt, month: 4 }, baseRain, axes, cel, catalog, [], new Set(), new Set(['史莱姆雨']), new Set(), loc];
  assert.ok(publicProb(blockedArgs).plan.candidates.find(c => c.entry.name === '史莱姆雨').probability < 0.04);
  assert.ok(!evaluateRegionCandidates(region, { ...dt, month: 4 }, baseRain, axes, cel, catalog, [], Object.assign({}, loc, { raw: '艾瑟嘉德城内' }), new Set(), new Set(), new Set()).some(c => c.name === '史莱姆雨'));
  // 4 lunar color night, 5 December aurora, 6 dusk glow, 7 mountain cloud sea.
  sampleRate(['seed', region, dt, baseClear, axes, cel, catalog, [], new Set(), new Set(), new Set(), loc], '彩影之夜');
  sampleRate(['seed', region, dt, baseClear, axes, { ...cel, blueMoon: { manaTide: false } }, catalog, [], new Set(), new Set(), new Set(), loc], '极光爆发');
  const dusk = { ...dt, periodId: 'dusk' };
  const cleared = { ...baseClear, justCleared: true };
  const clearedArgs = ['seed', region, dusk, cleared, axes, { ...cel, blueMoon: { manaTide: false } }, catalog, [], new Set(), new Set(), new Set(), loc];
  sampleRate(clearedArgs, '霞光');
  sampleRate(clearedArgs, '云海与云瀑');
  // 8 chased causal odds use the same interval table; 9 local exclusion; 10 disaster short-circuit.
  const chasedArgs = ['seed', region, dt, baseClear, axes, { ...cel, blueMoon: { manaTide: false } }, catalog, [], new Set(['极光爆发']), new Set(), new Set(), loc];
  assert.ok(publicProb(chasedArgs).plan.candidates.find(c => c.entry.name === '极光爆发').probability > 0.8);
  const local = buildLocalSurprisePlan('seed', loc, dt, baseClear, axes, cel, catalog, new Set(), new Set(['尊位奇遇']), new Set(), new Set());
  assert.ok(!local.candidates.some(c => c.entry.name === '尊位奇遇'));
  const disaster = { name: '灾厄', regions: [region.id], stage: '持续中' };
  const locked = buildRegionSpecialPlan('seed', region, dt, baseClear, axes, cel, catalog, [disaster], new Set(), new Set(), new Set(), loc);
  assert.strictEqual(locked.disaster.name, '灾厄');
  assert.strictEqual(resolveEntryConditionEnvelope({ name: '花瓣雨与落叶暴' }, { region, dt }).tempRange[0], 38);
});

async function withChatTransactionFixture(verify, mergeOnly = false) {
  const fixture = makeFloatBootFixture({ creatures: true });
  const api = fixture.host.TavernHelper;
  const read = api.getVariables;
  const meet = { op: 'meet', id: parseCreatureEntries(Object.values(creatureBook.entries)).find(entry => entry.name === '山核巨灵').codexId, floor: 1 };
  const oldProse = { is_user: false, message: '<gametxt>『山核巨灵』</gametxt>', swipe_id: 0 };
  const newProse = { is_user: false, message: '<gametxt>路上寂静无声。</gametxt>', swipe_id: 1 };
  const first = { is_user: true, message: '继续前行' };
  const a = { astaria_weather_seed: 'backend-transaction-fixture', astaria_creature_journal: [meet], unrelated: { untouched: true } };
  const b = { astaria_weather_seed: 'second-chat', unrelated: { untouched: true } };
  let vars = a;
  const messages = [first, oldProse];
  const writes = [];
  function merge(dest, patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (value && typeof value === 'object' && !Array.isArray(value) && dest[key] && typeof dest[key] === 'object' && !Array.isArray(dest[key])) merge(dest[key], value);
      else dest[key] = value;
    }
  }
  api.getVariables = options => options.type === 'chat' ? vars : read(options);
  api.insertOrAssignVariables = patch => { writes.push({ vars, mode: 'merge', patch }); merge(vars, patch); };
  if (!mergeOnly) api.replaceVariables = patch => {
    writes.push({ vars, mode: 'replace', patch });
    for (const key of Object.keys(vars)) delete vars[key];
    Object.assign(vars, patch);
  };
  api.getLastMessageId = () => messages.length - 1;
  api.getChatMessages = () => messages;
  api.tavern_events = Object.fromEntries(['MESSAGE_DELETED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED', 'MESSAGE_UPDATED', 'CHAT_CHANGED'].map(name => [name, name]));
  const state = bootAstariaWeather(fixture.host);
  async function until(check) {
    const deadline = Date.now() + 2000;
    while (!check() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(check(), 'Expected a committed turn');
  }
  try {
    await until(() => state.booted);
    assert.strictEqual(writes.length, 1, 'First turn combines seed and floor writes');
    assert.ok(a.astaria_weather_seed && a.astaria_creature_codex[meet.id]);
    writes.length = 0;
    const emit = async (event, id) => {
      writes.length = 0;
      fixture.listeners.get(event)(id);
      await until(() => writes.length > 0 && !state.busy);
      assert.strictEqual(writes.length, 1, 'Exactly one host write for the turn');
      return writes[0];
    };
    await verify({ a, b, first, meet, newProse, messages, state, emit, host: fixture.host, useSecondChat() { vars = b; } });
  } finally {
    fixture.host.__astariaWeatherTeardown();
  }
}

test('B2 delete truncates floor history and journal in one replacement', () => withChatTransactionFixture(async ({ a, messages, emit }) => {
  messages.pop();
  const write = await emit('MESSAGE_DELETED');
  assert.strictEqual(write.mode, 'replace');
  assert.deepStrictEqual(a.astaria_weather_history.map(row => row.msgId), [0]);
  assert.deepStrictEqual(a.astaria_creature_journal, []);
  assert.deepStrictEqual(a.astaria_creature_codex, {});
  assert.deepStrictEqual(a.unrelated, { untouched: true });
}));

test('B2 swipe reconciles same-floor state even without MESSAGE_SWIPED', () => withChatTransactionFixture(async ({ a, newProse, messages, emit }) => {
  messages[1] = newProse;
  await emit('MESSAGE_UPDATED', 1);
  assert.deepStrictEqual(a.astaria_weather_history.map(row => row.msgId), [1]);
  assert.deepStrictEqual(a.astaria_creature_journal, []);
  assert.deepStrictEqual(a.astaria_creature_codex, {});
}));

test('B2 edit of an earlier floor drops all later replay inputs', () => withChatTransactionFixture(async ({ a, messages, emit }) => {
  messages[0] = { is_user: true, message: '改写起点' };
  messages[1] = { is_user: false, message: '<gametxt>长路无声。</gametxt>' };
  await emit('MESSAGE_EDITED', 0);
  assert.deepStrictEqual(a.astaria_weather_history.map(row => row.msgId), [1]);
  assert.deepStrictEqual(a.astaria_creature_journal, []);
}));

test('B2 chat switch leaves the previous chat intact', () => withChatTransactionFixture(async ({ a, b, messages, meet, emit, useSecondChat }) => {
  const before = JSON.stringify(a);
  useSecondChat();
  messages.splice(1);
  const write = await emit('CHAT_CHANGED');
  assert.strictEqual(write.vars, b);
  assert.strictEqual(JSON.stringify(a), before);
  assert.strictEqual(b.astaria_weather_seed, 'second-chat');
  assert.ok(!b.astaria_creature_codex[meet.id]);
}));

test('B2 merge-only replay ignores obsolete codex keys after deletion', () => withChatTransactionFixture(async ({ a, meet, messages, state, emit }) => {
  messages.pop();
  const write = await emit('MESSAGE_DELETED');
  assert.strictEqual(write.mode, 'merge');
  assert.ok(a.astaria_creature_codex[meet.id], 'Deep merge retains obsolete physical projection keys');
  assert.deepStrictEqual(a.astaria_creature_journal, []);
  assert.deepStrictEqual(state.creature.unlocked, {});
}, true));

test('B2 pure chassis clears previous creature injection and commits phenology with the floor', () => withChatTransactionFixture(async ({ a, host, state, emit }) => {
  const priorEvents = JSON.stringify(a.astaria_creature_journal);
  a.astaria_creature_inject.text = 'obsolete creature text';
  host.localStorage.setItem('__astaria_weather_pure_chassis__', '1');
  const write = await emit('MESSAGE_UPDATED', 1);
  assert.strictEqual(write.patch.astaria_creature_inject.text, '');
  assert.strictEqual(a.astaria_creature_inject.text, '');
  assert.match(a.astaria_weather_inject.text, /现象监测/);
  assert.ok(state.phenology?.slots);
  assert.strictEqual(JSON.stringify(a.astaria_creature_journal), priorEvents);
}));

test('Registered circulation and dimensions change only the intended environment and replay deterministically', () => {
  const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
  const extensions = createEnvironmentExtensionRegistry();
  const location = '奥古斯提姆帝国-艾瑟嘉德';
  const baseline = ecologyFixture(location);
  const dispose = extensions.registerCirculationProvider({ id: 'test_warm_current', version: 1,
    sampleAnomalies: (_seed, _time, site) => site.regionId === baseline.location.regionId
      ? { tempDelta: 3, moistDelta: -2, oceanCurrentTag: 'warm' } : {} });
  const removeDimension = extensions.registerDimension({ id: 'salt', min: 0, max: 100, compute: view => view.axes.moisture / 2 });
  const simulated = ecologyFixture(location, { extension: extensions });
  assert.equal(simulated.environment.axes.temperature, baseline.environment.axes.temperature + 3);
  assert.equal(simulated.environment.axes.moisture, baseline.environment.axes.moisture - 2);
  assert.deepEqual(simulated.environment.anomalies.tags, ['warm']);
  assert.equal(simulated.environment.extraAxes.salt, simulated.environment.axes.moisture / 2);
  assert.deepEqual(simulated, ecologyFixture(location, { extension: extensions }));
  dispose();
  removeDimension();
  assert.deepEqual(ecologyFixture(location, { extension: extensions }), baseline);
});

test('B3 same-seed turn preserves byte-identical snapshot, prompts and pressure', () => withChatTransactionFixture(async ({ a, emit, state }) => {
  const capture = () => JSON.stringify([a.astaria_weather_state, a.astaria_weather_inject.text,
    a.astaria_creature_inject.text, state.phenology.slots]);
  // Initial collection can change the next evaluation's unlocked-item weights.
  await state.api.domains.refreshCatalogs(false);
  const expected = capture();
  await emit('MESSAGE_UPDATED', 1);
  assert.equal(capture(), expected);
}));

test('B4 public extension traverses catalog, environment, journal and injection without core changes', () => withChatTransactionFixture(async ({ a, state, host, emit, messages, newProse }) => {
  const api = state.api;
  assert.equal(host.AstariaWeather.api, api);
  const tag = '山核巨灵';
  api.domains.register({ id: 'glacier_watch', label: '冰川观测', version: 1, consumes: ['phenology'],
    evaluate: ({ envView }) => ({ floorRecord: { temperature: envView.axes.temperature } }) });
  api.domains.register({ id: 'test_herbs', label: '测试灵草', version: 1, consumes: ['glacier_watch'], skipSamplingInPureChassis: true,
    worldbook: { matchEntry: entry => String(entry.name || entry.comment).includes(tag),
      parseEntries: rows => rows.map(() => ({ id: 'herb', name: tag })) },
    persistence: { storageMode: 'namespaced', journalReducer: (prior, event) => ({ ...prior, unlocked: { ...prior.unlocked, [event.id]: event.floor } }) },
    evaluate: ({ catalog, upstream, turnCtx }) => ({ pickedId: catalog.enabled.length && turnCtx.latestRawAiMessage.includes(tag) ? 'herb' : null,
      floorRecord: { observed: upstream.glacier_watch.floorRecord.temperature } }),
    collectTurnEvents: ({ evalResult }) => evalResult.pickedId ? [{ op: 'discover', id: evalResult.pickedId }] : [],
    evaluateItemNDim: (_entry, env) => ({ axes: [env.axes.temperature, env.axes.moisture, env.axes.mana, env.axes.safety] }) });
  let renders = 0;
  const dispose = api.injection.registerSlot({ domainId: 'test_herbs', entryName: '测试灵草槽', depth: 0, order: 520,
    renderPrompt: ({ output }) => { renders++; return output?.pickedId || ''; } });
  const baseline = api.environment.getCurrentView();
  const removeClimate = api.environment.registerCirculationProvider({ id: 'warm_test', version: 1,
    sampleAnomalies: (_seed, _time, location) => location.regionId === baseline.location.regionId ? { tempDelta: 2 } : {} });
  await api.domains.refreshCatalogs(true);
  assert.equal(api.domains.getCatalog('test_herbs').enabled.length, 1);
  assert.equal(api.environment.getCurrentView().axes.temperature, baseline.axes.temperature + 2);
  const radar = api.environment.evaluateItemNDim('test_herbs', 'herb');
  assert.equal(radar.axes.length, 4);
  assert.ok(Object.isFrozen(radar.axes));
  assert.equal(a.astaria_inject_test_herbs.text, 'herb');
  assert.equal(a.astaria_domain_test_herbs_journal.length, 1);
  const snapshot = JSON.stringify(api.store.getFloorSnapshot(1));
  await api.domains.refreshCatalogs(true);
  assert.equal(JSON.stringify(api.store.getFloorSnapshot(1)), snapshot);
  const before = renders;
  await api.store.patchPrefs({ pureChassisMode: true });
  assert.equal(renders, before);
  assert.equal(a.astaria_inject_test_herbs.text, '');
  assert.equal(api.injection.getTokenBreakdown().slots.find(row => row.id === 'test_herbs').tokens, 0);
  assert.equal(a.astaria_creature_inject.text, '');
  await api.store.patchPrefs({ pureChassisMode: false });
  removeClimate();
  messages[1] = newProse;
  await emit('MESSAGE_SWIPED', 1);
  assert.deepEqual(a.astaria_domain_test_herbs_journal, []);
  assert.equal(api.environment.getCurrentView().axes.temperature, baseline.axes.temperature);
  messages.pop();
  await emit('MESSAGE_DELETED');
  assert.equal(api.store.getFloorSnapshot(1), null);
  dispose();
}));

test('B5 loopback CDN URLs preserve explicit endpoints and encode Chinese JSON paths', () => {
  assert.deepEqual(buildJsdelivrUrls({ repo: 'http://localhost:8788', filePath: 'dist/astaria-weather.dev.bundle.js' }),
    ['http://localhost:8788/astaria-weather.dev.bundle.js']);
  const name = '阿斯塔利亚 · 世界.json';
  assert.deepEqual(buildJsdelivrUrls({ repo: `http://127.0.0.1:8788/${name}` }),
    [`http://127.0.0.1:8788/${encodeURIComponent(name)}`]);
});

test('B5 dev server serves real builds and keeps the last success after a watch build fails', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { build } = require('../build');
  const { startDevServer } = require('../dev-server');
  const watched = makeScratchDir('astaria-watch-test-');
  let fail = false;
  let attempts = 0;
  let server;
  try {
    server = await startDevServer({ port: 0, source: watched, scratchDir: scratch, buildProject(options) {
      attempts++;
      if (fail) throw new Error('watch test build error');
      return build(options);
    } });
    const origin = `http://127.0.0.1:${server.address.port}`;
    const dev = await fetch(`${origin}/astaria-weather.dev.bundle.js`);
    assert.equal(dev.status, 200);
    assert.equal(dev.headers.get('cache-control'), 'no-store');
    assert.equal(dev.headers.get('access-control-allow-origin'), '*');
    const original = await dev.text();
    assert.match(original, /ASTARIA_BUILD_TOKEN/);
    const player = await fetch(`${origin}/astaria-weather.bundle.js`);
    assert.match(await player.text(), /ASTARIA_BUILD_TOKEN/);
    const json = await fetch(`${origin}/${encodeURIComponent('阿斯塔利亚 · 世界.json')}`);
    assert.match((await json.json()).content, /ASTARIA_BUILD_TOKEN/);
    fail = true;
    const trigger = path.join(watched, 'trigger.js');
    fs.writeFileSync(trigger, '');
    const deadline = Date.now() + 3000;
    while (attempts < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(attempts >= 2, 'The file watcher must rebuild');
    assert.deepEqual(await (await fetch(`${origin}/health`)).json(), { ready: true, buildError: 'watch test build error' });
    assert.equal(await (await fetch(`${origin}/astaria-weather.dev.bundle.js`)).text(), original);
    fail = false;
    const prior = attempts;
    fs.writeFileSync(trigger, '// fixed');
    while (attempts === prior && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await (await fetch(`${origin}/health`)).json(), { ready: true, buildError: null });
  } finally {
    await server?.close();
    fs.rmSync(watched, { recursive: true, force: true });
  }
});

test('Pure chassis suppresses objective codex and memo writes and clears the purple indicator', () => withChatTransactionFixture(async ({ a, state, host }) => {
  await state.api.store.patchPrefs({ pureChassisMode: true });
  const keys = Object.keys(a).filter(key => /codex|memo/.test(key));
  const before = JSON.stringify(keys.map(key => a[key]));
  const snap = { ...state.lastSnapshot, localSurprise: { name: '局部奇遇' },
    globalPhenomena: [{ name: '全境天象' }], currentRegion: { ...state.lastSnapshot.currentRegion, special: { name: '区域天象' } } };
  assert.equal(recordCodexFromSnapshot(host, snap, { autoMintMemo: false }), null);
  await state.api.domains.refreshCatalogs(false);
  assert.deepEqual(Object.keys(a).filter(key => /codex|memo/.test(key)), keys);
  assert.equal(JSON.stringify(keys.map(key => a[key])), before);
  assert.equal(state.pendingPurpleGlow, false);
}));

test('Literary weather cues and unrelated player actions do not gate encounters', () => {
  const { hasCreatureApproachIntent } = require('../src/creaturePool');
  const creature = { name: '山核巨灵' };
  assert.equal(hasCreatureApproachIntent('观察路边招牌，与老板互动', creature), false);
  assert.equal(hasCreatureApproachIntent('我查看山核巨灵', creature), true);
  assert.equal(hasCreatureApproachIntent('我走近那道身影', creature), true);
  assert.equal(hasCreatureApproachIntent('我们遭遇魔物', creature), true);
  const catalog = parseLoreEntries([{ comment: '[DLC][天气][花雨试验]', content: '出现条件: 晴朗\n景象: 黑夜中花瓣如暴雨倾泻' }]);
  assert.equal(catalog.byName['花雨试验'].weatherCondition, 'clear');
  assert.equal(catalog.byName['花雨试验'].periods, null);
});

test('Stage 4 public API supports floor fallback, region details, token previews, and authoring', () => withChatTransactionFixture(async ({ a, state }) => {
  const api = state.api;
  const saved = api.store.getFloorSnapshot(1);
  const before = JSON.stringify(a);
  assert.equal(api.store.getFloorSnapshot(42), null);
  assert.ok(Object.isFrozen(api.store.getFloorSnapshot(42, { computeFallback: true }).environment.axes));
  state.phenology = null;
  assert.equal(Object.keys(api.domains.getEvaluatedState('phenology').slots).length, 5);
  const region = api.environment.getRegionDetailView(saved.location.regionId, saved.location.subRegionId, saved);
  assert.equal(region.subRegion.id, saved.location.subRegionId);
  assert.equal(region.schedule.forecast.length, 3);
  assert.equal(region.schedule.todayPeriods.length, 4);
  assert.equal(api.injection.previewTokenStats({ pureChassisMode: true }).creatureTokens, 0);
  assert.ok(api.injection.previewTokenStats({ pureChassisMode: true }).phenologyTokens > 0);
  assert.equal(JSON.stringify(a), before);
  const entry = state.creature.entries.find(row => !row.disabled && row.fragments?.length);
  assert.ok(api.codex.estimateCreatureFeedTokens([entry.codexId]) > 0);
  assert.equal(api.codex.estimateCreatureFeedTokens(['missing']), 0);
  const meta = api.authoring.getDomainMeta('weather');
  assert.ok(Object.isFrozen(meta.DEV_TIER_META));
  assert.ok(meta.createDefaultDevForm());
  assert.ok(meta.buildAuthoringGuideText().length > 0);
  assert.equal(api.cdn.getVersionState().sameVersion, true);
}));

test('Stage 4 public API scopes pins, clears policies independently, and publishes preference and memo updates', () => withChatTransactionFixture(async ({ state, host }) => {
  const api = state.api;
  await api.pool.setItemMode('weather', '霞光', 'up', { regionId: 'augustium' });
  await api.pool.setItemMode('weather', '霞光', 'up', { regionId: 'nosgard' });
  await api.pool.setItemMode('weather', '霞光', 'normal', { regionId: 'nosgard' });
  assert.deepEqual(api.pool.getChasePins().items.map(pin => pin.regionId), ['augustium']);
  await api.pool.setItemMode('weather', '台风', 'down');
  await api.pool.toggleItemMuted('weather', '翠雷');
  assert.deepEqual(api.pool.listDomainPolicies('weather'), { upIds: ['霞光'], downIds: ['台风'], mutedIds: ['翠雷'] });
  await api.pool.clearDomainPolicies('weather', { down: true });
  assert.deepEqual(api.pool.listDomainPolicies('weather'), { upIds: ['霞光'], downIds: [], mutedIds: ['翠雷'] });
  await api.pool.clearDomainPolicies('weather', { muted: true });
  assert.deepEqual(api.pool.listDomainPolicies('weather').mutedIds, []);
  const events = [];
  const off = api.store.subscribe(['prefs'], topics => events.push(topics));
  await api.store.patchPrefs({ pureChassisMode: true });
  off();
  assert.deepEqual(events, [['prefs']]);
  const memo = api.codex.memo;
  assert.ok(memo.formatSnapshotTimestamp(state.lastSnapshot.time));
  assert.ok(Array.isArray(memo.capturePresentCharacters({}, []).characters));
  assert.ok(memo.extractStorySnippetForMemo(['<gametxt>天边泛起『霞光』。</gametxt>'], '霞光'));
  const key = memo.getTurnKey();
  memo.acknowledgeTurn();
  assert.equal(loadMemoBook(host.TavernHelper).ackedTurnKey, key);
}));

test('v2.0.0: Three-part SemVer compatibility, decoupled script/worldbook versions, anomaly detection, GitHub->jsDelivr 5m cache & red-dot alerts', async () => {
  assert.strictEqual(require('../package.json').version, SCRIPT_VERSION, 'package.json version mirrors the runtime version SSOT');
  assert.strictEqual(WORLDBOOK_VERSION, '2.2.4');
  assert.strictEqual(MIN_WORLDBOOK_VERSION, '2.0.0');
  assert.strictEqual(deriveWorldbookVersion('1.6.4'), '1.6.0');
  assert.strictEqual(compareSemVer('v1.10.0', 'v1.6.0'), 1);

  // 1. Tag list resolution filters out beta/short tags and computes latest & branch-compatible frontend
  const resolved12 = resolveRemoteVersionsFromTags(
    ['v1.1', 'v1.5.5beta', 'v1.2.0', 'v1.2.3', 'v1.3.0', 'v1.3.1', 'v1.2.1'],
    '1.2.0'
  );
  assert.strictEqual(resolved12.latestFrontend.tag, 'v1.3.1');
  assert.strictEqual(resolved12.latestWorldbook.wbTag, 'v1.3.0');
  assert.strictEqual(resolved12.compatibleFrontend.tag, 'v1.2.3');

  // 1b. Decoupled future script v1.7.0 while worldbook remains v1.6.0 (via remote version.json manifest)
  const resolvedDecoupled = resolveRemoteVersionsFromTags(
    ['v1.6.0', 'v1.6.1', 'v1.7.0'],
    '1.6.0',
    { scriptVersion: '1.7.0', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' }
  );
  assert.strictEqual(resolvedDecoupled.latestFrontend.tag, 'v1.7.0');
  assert.strictEqual(resolvedDecoupled.latestWorldbook.tag, 'v1.6.0', 'Remote worldbook stays v1.6.0 when script bumps to v1.7.0 alone');
  assert.strictEqual(resolvedDecoupled.compatibleFrontend.tag, 'v1.7.0', 'v1.7.0 script is recognized as compatible with v1.6.0 worldbook');
  for (const highWorldbook of ['2.1.0', '2.2.0', '3.0.0']) {
    const resolvedHigh = resolveRemoteVersionsFromTags(['v2.1.2', 'v2.2.0', 'v3.0.0'], highWorldbook,
      { scriptVersion: '2.1.4', worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0' });
    assert.strictEqual(resolvedHigh.compatibleFrontend.tag, 'v3.0.0', `${highWorldbook} must track latest frontend above the manifest baseline`);
  }
  const resolvedNoMinimum = resolveRemoteVersionsFromTags(['v2.1.2', 'v2.2.0'], '3.0.0',
    { scriptVersion: '2.2.0', worldbookVersion: '2.0.0' });
  assert.strictEqual(resolvedNoMinimum.compatibleFrontend.tag, 'v2.2.0', 'high worldbook without manifest minimum falls back to the global minimum');

  // 2. Verify both the mounted pack and the exact v2.1.4 release fixture.
  const mounted = parseLoreEntries(unifiedWorldbook.entries);
  assert.strictEqual(mounted.worldbookMeta.status, 'matched');
  assert.strictEqual(mounted.worldbookMeta.installedWorldbookTag, unifiedWorldbook.entries[125].comment.match(/v\d+\.\d+\.\d+$/)[0]);
  const release = readHistoricalWorldbook('pack214');
  assert.match(release.entries[125].comment, /\bv2\.1\.4\b/);
  assert.match(release.entries[125].content, /^\/\/ @version v2\.1\.4$/m);
  const releaseCatalog = parseLoreEntries(release.entries);
  assert.strictEqual(releaseCatalog.worldbookMeta.status, 'matched');
  assert.strictEqual(releaseCatalog.worldbookMeta.installedWorldbookTag, 'v2.1.4');

  // 2b. Historical split book: a script-only version bump stays compatible with the unchanged worldbook.
  const wbJson = legacyWeatherBook();
  const wbCat = parseLoreEntries(wbJson.entries, { scriptVersion: '1.6.1', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' });
  assert.strictEqual(wbCat.worldbookMeta.status, 'matched');
  assert.strictEqual(wbCat.worldbookMeta.installedWorldbookTag, 'v1.6.0');
  assert.ok(wbCat.enabled.length >= 100, 'Historical worldbook lore entries remain intact after v1.6.0 annotation');
  const wb170 = parseLoreEntries(wbJson.entries, { scriptVersion: '1.7.0', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' });
  assert.strictEqual(wb170.worldbookMeta.status, 'matched', 'Script v1.7.0 with unchanged v1.6.0 worldbook stays matched');

  // 2c. evaluateUpdateState with remote 1.7.0 script + 1.6.0 worldbook manifest -> no false worldbook update
  const decoupledState = evaluateUpdateState({
    scriptVersion: '1.6.1',
    worldbookVersion: '1.6.0',
    minWorldbookVersion: '1.6.0',
    wbReport: wbCat.worldbookMeta,
    remoteReport: {
      ok: true,
      source: 'github',
      tags: ['v1.6.0', 'v1.6.1', 'v1.7.0'],
      manifest: { scriptVersion: '1.7.0', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' },
      checkedAt: 123456
    }
  });
  assert.strictEqual(decoupledState.hasWorldbookUpdate, false, 'Must NOT flag worldbook update when 1.7.0 manifest keeps worldbookVersion=1.6.0');
  assert.strictEqual(decoupledState.hasCompatibleUpdate, true);
  assert.strictEqual(decoupledState.compatibleFrontend.tag, 'v1.7.0');

  // 2d. High local worldbook remains matched and does not create a false update/red dot or stop latest frontend tracking.
  const mkOv = (comment, content, disable = false) => ({ comment, content, disable });
  const mkLore = (name = '流星雨', disable = false) => ({ comment: `[DLC][天气][${name}]`, content: '自然天象-流星雨:\n  景象: 星落。', disable });
  const mkBridge = (disable = false) => ({ comment: '前端天象同步注入', _world: '阿斯塔利亚天象同步', content: '<%- "" _%>', disable });
  const highWb = inspectWorldbookCompatibility([
    mkOv('[DLC][天气][世界天象总览] v2.1.0', '// @version v2.1.0\n总览'),
    mkLore('流星雨 v2.1.0'), mkBridge()
  ], { scriptVersion: '2.1.4', worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0' });
  const highState = evaluateUpdateState({
    scriptVersion: '2.1.4', worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0', wbReport: highWb,
    remoteReport: { ok: true, tags: ['v2.1.2', 'v2.2.0'], manifest: { scriptVersion: '2.2.0', worldbookVersion: '2.0.0', minWorldbookVersion: '2.0.0' } }
  });
  assert.strictEqual(highState.wbReport.status, 'matched');
  assert.strictEqual(highState.wbAnomaly, false);
  assert.strictEqual(highState.hasWorldbookUpdate, false);
  assert.strictEqual(highState.showRedDot, true, 'red dot is due to a compatible frontend update, not the higher worldbook');
  assert.strictEqual(highState.compatibleFrontend.tag, 'v2.2.0');
  assert.match(highState.wbLine, /本地更高，兼容/);
  const currentHighState = evaluateUpdateState({ scriptVersion: '2.1.4', wbReport: highWb });
  assert.strictEqual(currentHighState.showRedDot, false);
  assert.strictEqual(currentHighState.hasWorldbookUpdate, false);
  assert.match(currentHighState.wbLine, /v2.1.0/);
  assert.strictEqual(getVersionState({ wbReport: highWb }).compatible, true);

  // 3. Version mismatch directions & anomalies

  // 3a. Worldbook < Script (v1.5.0 vs v1.6.0)
  const wbOld = inspectWorldbookCompatibility([
    mkOv('[DLC][天气][世界天象总览] v1.5.0', '// @version v1.5.0\n总览'),
    mkLore(),
    mkBridge()
  ], { scriptVersion: '1.6.1', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' });
  assert.strictEqual(wbOld.status, 'wb_outdated');
  assert.ok(wbOld.detailMessage.includes('v1.6.0'));

  // 3b. Worldbook > Script (v1.7.0 vs v1.6.0) -> must advise updating script, NEVER downgrading worldbook
  const wbNew = inspectWorldbookCompatibility([
    mkOv('[DLC][天气][世界天象总览] v1.7.0', '// @version v1.7.0\n总览'),
    mkLore(),
    mkBridge()
  ], { scriptVersion: '1.6.1', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' });
  assert.strictEqual(wbNew.status, 'matched');
  assert.strictEqual(wbNew.statusLabel, '与脚本匹配');
  assert.strictEqual(wbNew.detailMessage, '');

  // 3c. Missing / Disabled / Partial / Conflict
  assert.strictEqual(inspectWorldbookCompatibility([]).status, 'wb_missing');
  assert.strictEqual(inspectWorldbookCompatibility([mkOv('[DLC][天气][世界天象总览]', '// @version v1.6.0', true), mkLore('流星雨', true)]).status, 'wb_disabled');
  assert.strictEqual(inspectWorldbookCompatibility([mkOv('[DLC][天气][世界天象总览]', '// @version v1.6.0'), mkLore('流星雨', true)]).status, 'wb_partial_disabled');
  assert.strictEqual(inspectWorldbookCompatibility([mkOv('[DLC][天气][世界天象总览]', '// @version v1.6.0'), mkLore(), mkBridge(true)]).status, 'wb_partial_disabled');
  assert.strictEqual(inspectWorldbookCompatibility([
    mkOv('[DLC][天气][世界天象总览] v1.5.0', '// @version v1.5.0'),
    mkOv('[DLC][天气][世界天象总览] v1.6.0', '// @version v1.6.0'),
    mkLore()
  ]).status, 'wb_conflict');

  // 4. GitHub Tags API -> jsDelivr fallback & 5-minute local cache cooldown + version.json manifest read
  const tagStore = {};
  const tagLs = { getItem: k => tagStore[k] ?? null, setItem: (k, v) => { tagStore[k] = String(v); } };
  let curNow = 1000000;
  let calls = [];
  const ghPrimary = await fetchRemoteVersionTags({
    repo: 'danxiaoniao-glitch/danhuang-astaria-weather',
    storage: tagLs,
    now: () => curNow,
    fetcher: async (url) => {
      calls.push(url);
      if (url.includes('version.json')) {
        return { ok: true, async json() { return { scriptVersion: '1.6.1', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' }; } };
      }
      return { ok: true, async json() { return [{ name: 'v1.6.0' }, { name: 'v1.6.1' }]; } };
    }
  });
  assert.strictEqual(ghPrimary.ok, true);
  assert.strictEqual(ghPrimary.source, 'github');
  assert.strictEqual(ghPrimary.manifest.worldbookVersion, '1.6.0');
  assert.strictEqual(calls.length, 2);

  curNow += 60 * 1000; // 1 min later -> cache hit
  const cachedHit = await fetchRemoteVersionTags({
    repo: 'danxiaoniao-glitch/danhuang-astaria-weather',
    storage: tagLs,
    now: () => curNow,
    fetcher: async () => { throw new Error('should use cache'); }
  });
  assert.strictEqual(cachedHit.ok, true);
  assert.strictEqual(cachedHit.fromCache, true);
  assert.strictEqual(cachedHit.manifest.worldbookVersion, '1.6.0');

  curNow += REMOTE_TAGS_CACHE_TTL_MS + 1000; // Past 5-min TTL -> GitHub fails -> jsDelivr fallback succeeds
  const fallbackUrls = [];
  const jsdRes = await fetchRemoteVersionTags({
    repo: 'danxiaoniao-glitch/danhuang-astaria-weather',
    storage: tagLs,
    now: () => curNow,
    fetcher: async (url) => {
      fallbackUrls.push(url);
      if (url.includes('api.github.com')) return { ok: false, status: 403 };
      if (url.includes('version.json')) {
        return { ok: true, async json() { return { scriptVersion: '1.6.2', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' }; } };
      }
      return { ok: true, async json() { return { versions: ['1.6.0', '1.6.2'] }; } };
    }
  });
  assert.strictEqual(jsdRes.ok, true);
  assert.strictEqual(jsdRes.source, 'jsdelivr');
  assert.ok(fallbackUrls.some(u => u.includes('data.jsdelivr.com')));

  // 5. Evaluate update alert + UI red-dot rendering (collapsed fold dot & expanded master dot)
  const cleanState = evaluateUpdateState({
    scriptVersion: '1.6.1',
    worldbookVersion: '1.6.0',
    minWorldbookVersion: '1.6.0',
    wbReport: wbCat.worldbookMeta,
    remoteReport: { ok: true, source: 'github', tags: ['v1.6.0', 'v1.6.1'], manifest: { scriptVersion: '1.6.1', worldbookVersion: '1.6.0', minWorldbookVersion: '1.6.0' }, checkedAt: curNow }
  });
  assert.strictEqual(cleanState.showRedDot, false);

  const updateState = evaluateUpdateState({
    scriptVersion: '1.6.1',
    worldbookVersion: '1.6.0',
    minWorldbookVersion: '1.6.0',
    wbReport: wbCat.worldbookMeta,
    remoteReport: jsdRes
  });
  assert.strictEqual(updateState.showRedDot, true);
  assert.strictEqual(updateState.hasCompatibleUpdate, true);
  assert.strictEqual(updateState.compatibleFrontend.tag, 'v1.6.2');

  const mkUiDoc = () => {
    const mk = tag => {
      const n = {
        nodeType: 1, tagName: tag.toUpperCase(), style: {}, dataset: {}, attributes: {}, childNodes: [], children: [],
        _ih: '',
        classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
        setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); },
        getAttribute(k) { return this.attributes[k] ?? null; },
        appendChild(c) { c.parentElement = n; c.parentNode = n; n.childNodes.push(c); n.children.push(c); return c; },
        remove() { if (n.parentElement) n.parentElement.children = n.parentElement.children.filter(x => x !== n); },
        querySelectorAll(sel) {
          const out = [];
          const mEq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(sel);
          const mHas = /^\[([^=\]]+)\]$/.exec(sel);
          const hit = x => {
            if (mEq) return x.attributes[mEq[1]] === mEq[2];
            if (mHas) return x.attributes[mHas[1]] != null;
            return false;
          };
          const walk = x => { for (const c of x.children || []) { if (hit(c)) out.push(c); walk(c); } };
          walk(n);
          return out;
        },
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
      };
      Object.defineProperty(n, 'innerHTML', {
        get() { return this._ih; },
        set(v) {
          this._ih = String(v || '');
          this.children = [];
          const actMatches = [...this._ih.matchAll(/data-aw-act="([^"]+)"/g)];
          actMatches.forEach(m => {
            const b = mk('button');
            b.setAttribute('data-aw-act', m[1]);
            this.appendChild(b);
          });
          if (this._ih.includes('data-aw-red-dot="1"')) {
            const rd = mk('span');
            rd.setAttribute('data-aw-red-dot', '1');
            this.appendChild(rd);
          }
          const qm = /data-aw-cdn-quick="([^"]+)"/.exec(this._ih);
          if (qm) {
            const qb = mk('button');
            qb.setAttribute('data-aw-cdn-quick', qm[1]);
            this.appendChild(qb);
          }
        }
      });
      return n;
    };
    const doc = { createElement: t => mk(t), getElementById: () => null, head: mk('head'), body: mk('body') };
    return { doc, mk };
  };
  const { doc: rdDoc, mk: rdMk } = mkUiDoc();
  let curVerState = cleanState;
  let switchedTo = '';
  let silentChecks = 0;
  const rdCtrl = createMapUiController({ document: rdDoc, localStorage: tagLs }, {
    scriptVersion: '1.6.1',
    worldbookVersion: '1.6.0',
    getVersionState: () => curVerState,
    checkVersionUpdates: async () => { silentChecks += 1; curVerState = updateState; return curVerState; },
    applyCdnUpdate: async patch => { switchedTo = patch.targetVersion; return { ok: true, message: `已切换 ${patch.targetVersion}` }; }
  });
  rdCtrl.UI.doc = rdDoc;
  rdCtrl.UI.toolbar = rdMk('div');
  rdCtrl.UI.codexModal = rdMk('div'); rdCtrl.UI.codexModal.id = '__aw_codex_modal__'; rdDoc.body?.appendChild?.(rdCtrl.UI.codexModal);
  rdCtrl.renderAll(true);
  assert.strictEqual(rdCtrl.UI.toolbar.querySelectorAll('[data-aw-red-dot]').length, 0, 'Red dot hidden when matched and latest');

  curVerState = updateState;
  rdCtrl.renderAll(true);
  assert.ok(rdCtrl.UI.toolbar.innerHTML.includes('世界 ▾<span class="aw-red-dot"'), 'Collapsed fold button shows red dot when update exists');

  // Expand toolbar -> 总控 shows red dot; open 总控 -> concise 3-line panel + quick-switch button
  rdCtrl.UI.toolbar.querySelector('[data-aw-act="toggle-tb-fold"]').onclick({ stopPropagation() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(rdCtrl.UI.toolbar.innerHTML.includes('总控<span class="aw-red-dot"'), 'Expanded 总控 button shows red dot');
  assert.ok(silentChecks >= 1, 'Expanding toolbar triggers silent background update check');

  rdCtrl.UI.toolbar.querySelector('[data-aw-act="toggle-modules"]').onclick({ stopPropagation() {} });
  const rdMaster = rdCtrl.UI.codexModal._awShell.bodyDiv;
  const rdHtml = masterCodexHtml(rdCtrl);
  assert.ok(rdHtml.includes('当前世界书：v1.6.0（远端版本：v1.6.0）') && rdHtml.includes('✓ 与脚本匹配'));
  assert.ok(rdHtml.includes('适配当前最新前端：v1.6.2（可更新）'));
  assert.ok(rdHtml.includes('当前脚本：v1.6.1 ｜ 最新前端：v1.6.2'));

  // Compatible 2.0.0 worldbook against 2.2.4 baseline surfaces a non-blocking update hint without red dot
  const wb200Compat = inspectWorldbookCompatibility([
    mkOv('[DLC][天气][世界天象总览] v2.0.0', '// @version v2.0.0\n总览'),
    mkLore('流星雨 v2.0.0'), mkBridge()
  ]);
  curVerState = evaluateUpdateState({
    wbReport: wb200Compat,
    remoteReport: { ok: true, source: 'github', tags: [`v${SCRIPT_VERSION}`], manifest: { scriptVersion: SCRIPT_VERSION, worldbookVersion: WORLDBOOK_VERSION, minWorldbookVersion: MIN_WORLDBOOK_VERSION }, checkedAt: curNow }
  });
  assert.strictEqual(curVerState.showRedDot, false);
  assert.strictEqual(curVerState.hasWorldbookUpdate, true);
  rdCtrl.renderAll(true);
  const compatHtml = masterCodexHtml(rdCtrl);
  assert.ok(compatHtml.includes('data-aw-wb-update-hint="1"') && compatHtml.includes('v2.2.4') && compatHtml.includes('✓ 与脚本匹配'), 'Compatible 2.0.0 worldbook renders non-blocking v2.2.4 update hint');
  assert.strictEqual(rdCtrl.UI.toolbar.querySelectorAll('[data-aw-red-dot]').length, 0, 'Compatible older worldbook does not light up toolbar red dot');

  curVerState = updateState;
  rdCtrl.renderAll(true);
  const qSwitch = rdMaster.querySelector('[data-aw-cdn-quick]');
  assert.ok(qSwitch && qSwitch.getAttribute('data-aw-cdn-quick') === '1.6.2', 'Renders quick-switch button for v1.6.2');
  await qSwitch.onclick({ stopPropagation() {} });
  assert.strictEqual(switchedTo, '1.6.2', 'Quick-switch triggers hot update to compatible v1.6.2');
  rdCtrl.destroy();
});

test('Version checker skips loopback and reads tags and manifest for a remote repo', async () => {
  const { createCdnVersionChecker } = require('../src/cdnUpdater');
  const data = new Map();
  const host = { localStorage: { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) } };
  const urls = [];
  const [major, minor, patch] = SCRIPT_VERSION.split('.').map(Number);
  const nextVersion = `${major}.${minor}.${patch + 1}`;
  const checker = createCdnVersionChecker(host, () => null, () => {}, async url => {
    urls.push(url);
    return { ok: true, json: async () => url.endsWith('/version.json')
      ? { scriptVersion: nextVersion, worldbookVersion: WORLDBOOK_VERSION, minWorldbookVersion: MIN_WORLDBOOK_VERSION }
      : [{ name: `v${nextVersion}` }] };
  });
  for (const repo of ['http://localhost:8788', 'http://127.0.0.1:8788']) {
    saveCdnConfig(host, { repo });
    assert.equal((await checker.checkVersionUpdates(true)).isLoopback, true);
  }
  assert.deepEqual(urls, []);
  saveCdnConfig(host, { repo: 'example/astaria' });
  const state = await checker.checkVersionUpdates(true);
  assert.equal(state.hasCompatibleUpdate, true);
  assert.equal(state.updateAvailable, true);
  assert.equal(urls.length, 2);
  assert.ok(urls[1].endsWith('/version.json'));
});

test('E1 four-floor physics retains the original fingerprint and current 13/53 deterministic replay', () => {
  const hours = [5, 12, 18, 23];
  const sample = (compute, catalog, hour) => compute({ seed: 'E1-physics', worldTime: `复兴纪元488年-6月-15日-星期三-${hour}:00`, worldLocation: '诺斯加德-白港', loreCatalog: catalog });
  withHistoricalEngine(load => {
    const catalog = load('loreScanner').parseLoreEntries(legacyWeatherBook().entries);
    const compute = load('engine').computeWorldWeather;
    const floors = hours.map(hour => Object.values(sample(compute, catalog, hour).regions)
      .map(r => [r.axes, r.base, r.special?.name, r.forecast, r.subRegions.map(t => [t.id, t.axes, t.base, t.special?.name])]));
    assert.equal(require('crypto').createHash('sha256').update(JSON.stringify(floors)).digest('hex'), '7a74f470e5c2311984ac579e61312d4c95749005c14e97c125b48d93b38b526b');
  });
  const catalog = parseLoreEntries(unifiedWorldbook.entries);
  for (const hour of hours) {
    const snap = sample(computeWorldWeather, catalog, hour);
    const regions = Object.values(snap.regions);
    assert.equal(regions.length, 13);
    assert.equal(regions.flatMap(region => region.subRegions).length, 53);
    assert.ok(regions.every(region => region.forecast.length === 3 && region.subRegions.every(sub => sub.base?.kind)));
    assert.deepStrictEqual(snap, sample(computeWorldWeather, catalog, hour));
  }
});

test('E1 empty-book continental frame and sealed modifier boundary', () => {
  const { computeRawContinentalEnvironment, createEnvironmentExtensionRegistry } = require('../src/envKernel');
  const frame = computeRawContinentalEnvironment();
  assert.equal(Object.keys(frame.regions).length, 13);
  assert.equal(Object.values(frame.regions).flatMap(r => r.subRegions).length, 53);
  assert.ok(Object.isFrozen(frame.regions.augustium.subRegions[0].axes));
  for (const key of ['blueMoon','silverMoon','redMoon','ringState','ringVisible','cometVisible','cometPeak','cometDaylight','doubleStarAlign','skyClockWindow','meteorPeak','meteorStatus','arcticWhiteNight','eternalNight']) assert.ok(key in frame.celestial);
  const ext = createEnvironmentExtensionRegistry();
  const unmodified = ecologyFixture('诺斯加德-白港').environment;
  ext.registerEnvironmentModifier({ id: 'test_patch', modify: raw => ({ axes:{temperature:99}, celsius:99, mana:99, gateModeOverride:'city', safetyDelta:-8 }) });
  const modified = ecologyFixture('诺斯加德-白港', { extension: ext }).environment;
  for (const key of ['temperature','moisture','mana','celsius']) assert.equal(modified.axes[key], unmodified.axes[key]);
  assert.equal(modified.axes.safety, Math.max(0, unmodified.axes.safety - 8));
  assert.equal(modified.ecology.gateMode, 'city');
});

test('E1 lore whitelist and exact slice accounting', () => {
  const entry = { name:'本地', content:'本地:\n  景象: 可见\n  旅途钩子: 留步\n  源头: 绝密' };
  assert.ok(formatWeatherLoreForPrompt(entry).includes('留步'));
  assert.ok(!formatWeatherLoreForPrompt(entry,'adjacent').includes('留步'));
  assert.ok(!formatWeatherLoreForPrompt(entry).includes('绝密'));
  assert.equal(formatWeatherLoreForPrompt({content:'普通无字段文本'}), '');
  assert.equal(formatWeatherLoreForPrompt({content:entry.content+'<% example %>'}), '');
  const snap = ecologyFixture('奥古斯提姆帝国');
  const opt = { memoShare:{active:true,name:'手账',noteText:'一页'}, creatureText:'魔物', customTexts:['苹果','矿石'],continentBrief:true };
  const stats = getRealismTokenStats(snap,opt);
  assert.equal(stats.totalChars, buildPromptText(snap,opt).length+6);
  for (const unit of ['chars','tokens']) assert.equal(Object.values(stats.slices).reduce((sum,x)=>sum+x[unit],0),stats[unit==='chars'?'totalChars':'totalTokens']);
  assert.ok(stats.memoShareTokens && stats.briefTokens && stats.customDomainsTokens);
});

test('E2 weather rules layer explicit gates over the official preset and strip metadata', () => {
  const [entry] = parseLoreEntries([{ comment:'[DLC][天气][极光爆发]', content:'样例:\n  景象: 暴雨倾泻于正午\n<%# astaria-rules:v1\ntier: micro\nmonths: [5, 6]\nsky:\n  allowedBaseKinds: [cloudy]\n%>' }]).all;
  assert.equal(entry.tier, 'micro');
  assert.deepEqual(entry.months, [5, 6]);
  assert.deepEqual(entry.rule.sky.allowedBaseKinds, ['cloudy']);
  assert.equal(entry.rule.celestial.requireDarkSky, true);
  assert.ok(!entry.content.includes('astaria-rules'));
  const [unknown] = parseLoreEntries([{comment:'[DLC][天气][新名称]',content:'样例:\n  景象: 正午暴雨倾泻'}]).all;
  assert.equal(unknown.periods, null);
  assert.equal(unknown.weatherCondition,'any');
});

test('E2 phenomenon text gates meet exact slot boundaries and replace empty-book prototypes', () => {
  const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('../src/phenologyRuleEngine');
  const { evaluatePhenology } = require('../src/phenology');
  const [entry] = parsePhenomenaEntries([{comment:'[DLC][现象][样例]',content:'现象性质: 好\n显现时机: 严寒-低\n现象烈度: 轻度\n时令: 寒冬至初春\n景象: 冻土微温\n<%# astaria-phenology-rules:v1\n{"regions":["nosgard"]}\n%>'}]);
  const site={location:{regionId:'nosgard'},season:0,tags:new Set(),view:{axes:{safety:70,intensity:25},time:{month:2}}};
  assert.deepEqual(entry.rule.seasons,[0,3]);
  for (const [value,active] of [[44.99,false],[45,true],[64.99,true],[65,false]]) assert.equal(evaluatePhenomenaRule(entry,site,{cold:{value}}).active,active);
  assert.ok(!entry.body.includes('astaria-phenology-rules'));
  assert.deepEqual(evaluatePhenology(ecologyFixture('诺斯加德-白港'),[],null,{all:[entry]}).entries.map(e=>e.id),[entry.id]);
});

test('E2 authoring draft, manifest round-trip and actual custom slot budgets', () => {
  const {createAuthoringRegistry,readDomainManifests}=require('../src/authoringRegistry');
  const {createInjectionRegistry}=require('../src/injectionRegistry');
  const {estimateTextTokens}=require('../src/bridge');
  const registry=createAuthoringRegistry({},()=>{},()=>ecologyFixture('奥古斯提姆帝国'),()=>null);
  const live=registry.evaluateDraftLive('weather',{name:'试算',rule:{tier:'region'}});
  assert.ok(live.probPct>0);
  assert.equal(live.heatmap.length,13);
  assert.ok(live.heatmap.every(row=>row.seasons.length===4));
  const creature=registry.evaluateDraftLive('creature',{name:'样例',fields:{真名:'样例',体型:'5米'},rule:{sizeClass:'tiny'}});
  assert.equal(creature.entry.sizeClass,'tiny');
  assert.ok(!creature.entry.body.includes('astaria-creature-rules'));
  const m={id:'custom_flora',label:'植物',entryPrefix:'[DLC][植物]',fields:[{key:'外观',type:'textarea',injectOnHere:true}]};
  registry.registerAdapter(m.id,m);
  const exported=registry.exportWorldbook(m.id,[{name:'样例',fields:{外观:'绿叶'}}],m);
  assert.equal(readDomainManifests(Object.values(exported.entries)).size,1);
  assert.equal(registry.importWorldbook(m.id,JSON.stringify(exported)).entries[0].name,'样例');
  const slots=createInjectionRegistry(),remove=slots.registerSummarySlot();
  const render=(n,pure=false)=>slots.renderAll({pureChassisMode:pure},null,Object.fromEntries(Array.from({length:n},(_,i)=>['d'+i,{customSummary:'绿'.repeat(1000)}])),estimateTextTokens);
  const single = render(1);
  const singleText = single.patch.astaria_inject_extensions.text;
  assert.ok(estimateTextTokens(singleText) <= 200);
  assert.ok(estimateTextTokens(singleText + '绿') > 200);
  assert.equal(render(3).breakdown.slots.at(-1).tokens,450);
  assert.equal(render(3,true).breakdown.slots.at(-1).tokens,0);
  remove();
  assert.equal(render(3).breakdown.slots.length,2);
});

test('E2 ready SDK, one-stop domain registration, dimensions, pool weights and mounted manifest lifecycle', () => withChatTransactionFixture(async ({ a, state, host }) => {
  const sdk = host.AstariaWeather;
  assert.equal(sdk.apiVersion, '1.1.0');
  assert.equal(sdk.isReady, true);
  assert.equal((await sdk.ready).api, state.api);
  let callback = false;
  const unsubReady = sdk.onReady(({ api }) => { callback = api === state.api; });
  assert.equal(typeof unsubReady, 'function');
  await Promise.resolve();
  assert.ok(callback);
  unsubReady();
  const api = state.api;
  assert.deepEqual(api.pool.MODES, ['down', 'normal', 'up']);
  assert.deepEqual(api.pool.WEIGHTS, { down: 0.04, normal: 1, up: 4 });
  assert.equal(api.pool.scoreDomainCandidates('weather', [{ id:'x' }], {modes:{x:'up'}})[0].weight, 4);
  assert.deepEqual(api.domains.getCatalog('phenomena'), api.domains.getCatalog('phenology'));
  const unsubDim = api.environment.registerDimension({
    id: 'test_uv', label: '紫外强度', shortLabel: 'UV', min: 0, max: 100, unit: '%',
    compute: () => 42
  });
  assert.ok(api.environment.listDimensions().some(d => d.id === 'test_uv' && d.shortLabel === 'UV'));
  unsubDim();
  assert.ok(!api.environment.listDimensions().some(d => d.id === 'test_uv'));

  let codexUnregistered = false;
  let hudUnregistered = false;
  sdk.ui = {
    registerCodexPage: () => {},
    unregisterCodexPage: id => { if (id === 'one_stop_page') codexUnregistered = true; },
    registerHudApplet: () => {},
    unregisterHudApplet: id => { if (id === 'one_stop_hud') hudUnregistered = true; }
  };
  api.domains.register({
    id: 'custom_onestop',
    label: '一站式测试域',
    version: 1,
    worldbook: { parseEntries: () => [{ id: 'os1', name: '测试项' }] },
    evaluate: () => ({ pickedIds: ['os1'] }),
    environmentModifier: { modify: () => ({ safetyDelta: -3 }) },
    authoring: { entryPrefix: '[DLC][一站式]' },
    injectionSlot: { entryName: '[DLC][一站式][前端注入]', depth: 0, order: 507, renderPrompt: () => '一站式注入' },
    codexPage: { id: 'one_stop_page', label: '一站式页' },
    hudApplet: { id: 'one_stop_hud', label: '一站式挂件' }
  });
  assert.ok(api.domains.list().some(d => d.id === 'custom_onestop'));
  assert.equal(api.authoring.getDomainMeta('custom_onestop').entryPrefix, '[DLC][一站式]');
  assert.equal(api.domains.unregister('custom_onestop'), true);
  assert.ok(!api.domains.list().some(d => d.id === 'custom_onestop'));
  assert.ok(codexUnregistered && hudUnregistered);

  const earlyHost = makeFloatBootFixture({ creatures: false }).host;
  let earlyCalled = false;
  earlyHost.AstariaWeather = { _earlyQueue: [({ api: earlyApi }) => { earlyCalled = Boolean(earlyApi); }] };
  bootAstariaWeather(earlyHost);
  await earlyHost.AstariaWeather.ready;
  await Promise.resolve();
  assert.ok(earlyCalled);
  earlyHost.__astariaWeatherTeardown?.();

  const helper = host.TavernHelper;
  const getNames = helper.getGlobalWorldbookNames.bind(helper);
  const getBook = helper.getWorldbook.bind(helper);
  let mounted = true;
  const manifest = { id:'custom_flora', label:'植物', entryPrefix:'[DLC][植物]', fields:[{key:'外观',type:'text',injectOnHere:true}] };
  helper.getGlobalWorldbookNames = async () => [...await getNames(), ...(mounted ? ['fixture flora'] : [])];
  helper.getWorldbook = async name => name === 'fixture flora' ? [
    { uid:0, disable:true, comment:'[DLC][系统定义][植物]', content:`<%# astaria-domain-manifest:v1\n${JSON.stringify(manifest)}\n%>` },
    { uid:1, comment:'[DLC][植物][青叶]', content:'外观: 青色' }
  ] : getBook(name);
  await api.domains.refreshCatalogs(true);
  assert.equal(api.domains.getCatalog(manifest.id).all[0].name, '青叶');
  assert.match(a.astaria_inject_extensions.text, /青色/);
  manifest.label = '更新后的植物';
  manifest.enabledSignals = ['slot.mana'];
  manifest.layout = { preset: 'dossier-split' };
  await api.domains.refreshCatalogs(true);
  assert.equal(api.authoring.getDomainMeta(manifest.id).label, manifest.label);
  assert.deepEqual(api.authoring.getDomainMeta(manifest.id).dependsOnDomains, ['phenology']);
  assert.deepEqual(api.authoring.getDomainMeta(manifest.id).layout, manifest.layout);
  assert.match(a.astaria_inject_extensions.text, /更新后的植物/);
  await api.store.patchPrefs({ pureChassisMode:true });
  assert.equal(a.astaria_inject_extensions.text, '');
  mounted = false;
  await api.domains.refreshCatalogs(true);
  assert.equal(api.domains.getCatalog(manifest.id), null);
  assert.ok(!api.injection.getTokenBreakdown().slots.some(s=>s.id==='extensions'));
}));

for (const file of ['r25_safety_and_opening_time.test.js', 'm1_m2_effective_geo_landmarks.test.js']) {
  test(`Independent regression: ${file}`, () => {
    require('node:child_process').execFileSync(process.execPath, ['--test', path.join(__dirname, file)], { stdio: 'inherit' });
  });
}

runAll();
