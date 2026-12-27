'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { parseCreatureEntries } = require('../src/creatures');
const {
  injectionBindPublisher,
  extractActivatedRoleCandidate,
  selectCommissionPublishers
} = require('../src/injectionRegistry');
const {
  COMMISSION_PUBLISHER_ANCHOR,
  registerCommissionInspirationHook,
  flattenCommissionMaterialDefinition,
  buildCommissionMaterialPool,
  commissionPoolRegionAndDay,
  evaluateCommissionRefreshNeed,
  buildCommissionPromptBlock
} = require('../src/commissionPool');
const { createEmptyCommissionLedger } = require('../src/commissionLedger');

const ROOT = path.resolve(__dirname, '..');
const MAIN_WB = JSON.parse(fs.readFileSync(path.join(ROOT, 'worldbooks/世界的世界书.json'), 'utf8'));
const EXT_WB = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/命定拓展-魔兽拓展_已配图.json'), 'utf8'));

test('Real worldbook verification: 42/42 main materials use 核心定义 and 191/191 monster-expansion materials flatten 特性与用途', () => {
  const resMain = parseW3ResourceEntries(MAIN_WB);
  const resExt = parseW3ResourceEntries(EXT_WB);
  assert.equal(resMain.materials.length, 42);
  assert.equal(resExt.materials.length, 191);

  for (const entry of resMain.materials) {
    const def = flattenCommissionMaterialDefinition(entry, 'material');
    assert.ok(def.length >= 6, `${entry.name} must produce non-empty core definition`);
    assert.doesNotMatch(def, /\n|\s{4}/, `${entry.name} definition must be single-line without indentation`);
  }

  for (const entry of resExt.materials) {
    assert.equal(Boolean(entry.fields?.['核心定义']), false, `${entry.name} has no 核心定义 in monster expansion`);
    const def = flattenCommissionMaterialDefinition(entry, 'material');
    assert.ok(def.length >= 8, `${entry.name} must flatten 特性与用途`);
    assert.doesNotMatch(def, /\n|\s{4}/, `${entry.name} flattened 特性与用途 must not leak 4-space multiline blocks`);
    // Ensure it used 特性与用途 rather than 外观特征
    const firstUsageChildKey = String(entry.fields?.['特性与用途'] || '').split(/\r?\n/)[0]?.split(/[:：]/)[0]?.trim();
    if (firstUsageChildKey) {
      assert.ok(def.includes(firstUsageChildKey), `${entry.name} summary should start from 特性与用途 (${firstUsageChildKey})`);
    }
  }
});

test('buildCommissionMaterialPool includes weight=0, codex_only, plants, 191 monster materials & creature drops while respecting lost/disabled/occult filters', () => {
  const resMain = parseW3ResourceEntries(MAIN_WB);
  const resExt = parseW3ResourceEntries(EXT_WB);
  const creMain = parseCreatureEntries(MAIN_WB.entries);
  const creExt = parseCreatureEntries(EXT_WB.entries);

  const syntheticZeroWeight = {
    id: 'mat:zero_weight_shop_ingot',
    name: '零权重市集精铁',
    domain: 'material',
    baseWeight: 0,
    weight: 0,
    regionIds: ['endless_trees'],
    admission: { wikiEligible: true, channel: 'codex_only' },
    fields: { 核心定义: '野外随机权重为0但可在铁匠铺直接购得的精炼铁料', 材料分类: '金属', 品质与层级: '传说' }
  };
  const syntheticLost = {
    id: 'mat:lost_relic',
    name: '失传神代残晶',
    domain: 'material',
    regionIds: ['endless_trees'],
    fields: { 核心定义: '已彻底失传的古代禁物', 信息分级: '失传' }
  };
  const syntheticOccult = {
    id: 'mat:occult_salt',
    name: '灵视灰盐',
    domain: 'material',
    occultExclusive: true,
    regionIds: ['endless_trees'],
    fields: { 核心定义: '神秘学仪式专用的媒介盐晶', 性质与神秘学定性: '神秘学专属' }
  };

  const materialCatalog = {
    plants: [...resMain.plants, ...resExt.plants],
    materials: [...resMain.materials, ...resExt.materials, syntheticZeroWeight, syntheticLost, syntheticOccult]
  };
  const creatureCatalog = { all: [...creMain, ...creExt] };
  const snapshot = {
    location: { regionId: 'endless_trees', subRegionId: 'trees_valencia_city', raw: '瓦伦西亚城' },
    currentRegion: { id: 'endless_trees', name: '无尽林海' },
    time: { year: 488, month: 3, day: 15, periodId: 'day' }
  };

  const poolNoOccult = buildCommissionMaterialPool({
    materialCatalog,
    creatureCatalog,
    snapshot,
    occultEnabled: false
  });
  assert.ok(poolNoOccult.counts.plant > 0, 'includes regional plants');
  assert.ok(poolNoOccult.counts.material > 0, 'includes regional base materials');
  assert.ok(poolNoOccult.counts.monsterMaterial > 0, 'includes monster-expansion 来源生物 materials without sourceCreatureSatisfied gate');
  assert.ok(poolNoOccult.counts.creatureDrop > 0, 'includes main-worldbook creature 材料价值 drops');
  assert.ok(poolNoOccult.items.some(i => i.name === '零权重市集精铁'), 'includes weight=0 and codex_only and legendary grade items');
  assert.equal(poolNoOccult.items.some(i => i.name === '失传神代残晶'), false, 'excludes 失传 items');
  assert.equal(poolNoOccult.items.some(i => i.name === '灵视灰盐'), false, 'excludes occultExclusive when occultEnabled=false');

  const poolWithOccult = buildCommissionMaterialPool({
    materialCatalog,
    creatureCatalog,
    snapshot,
    occultEnabled: true
  });
  assert.equal(poolWithOccult.items.some(i => i.name === '灵视灰盐'), true, 'includes occultExclusive when occultEnabled=true');

  // Verify refresh decision & prompt composition
  const ledger = createEmptyCommissionLedger(3);
  const regDay = commissionPoolRegionAndDay(snapshot);
  assert.equal(regDay.regionKey, 'endless_trees');
  const decision = evaluateCommissionRefreshNeed({ ledger, snapshot, commissionEnabled: true, pureChassisMode: false, maxCount: 3, targetFloor: 2 });
  assert.equal(decision.shouldRefresh, true);
  assert.equal(decision.reason, 'initial_empty');

  const disposeHook = registerCommissionInspirationHook(() => '林海潮湿雨季可考虑防潮药剂');
  const prompt = buildCommissionPromptBlock({
    ledger,
    snapshot,
    materialPool: poolNoOccult,
    refreshDecision: decision,
    occultEnabled: false,
    publishers: [{ name: '艾琳', tier: 'special' }]
  });
  disposeHook();
  assert.ok(prompt.includes('<commission_prompt>'));
  assert.ok(prompt.includes(COMMISSION_PUBLISHER_ANCHOR));
  assert.ok(prompt.includes('艾琳'));
  assert.ok(prompt.includes('零权重市集精铁：野外随机权重为0但可在铁匠铺直接购得的精炼铁料'));
  assert.ok(prompt.includes('林海潮湿雨季可考虑防潮药剂'));
});

test('selectCommissionPublishers & injectionBindPublisher prioritize [特殊角色] > [角色], check stat_data.关系列表, and suppress legacy 【委托发布人】', () => {
  const rows = [
    { comment: '[DLC][角色] 旅店老板罗恩', key: ['罗恩'], content: '姓名: 罗恩' },
    { comment: '[DLC][特殊角色] 薇尔莉特', key: ['薇尔莉特'], content: '姓名: 薇尔莉特' },
    { comment: '[DLC][特殊角色] 现场同伴伊芙', key: ['伊芙'], content: '姓名: 伊芙' },
    { comment: '[DLC][特殊角色] 隐藏幕后黑手', key: ['黑手'], content: '姓名: 莫德' },
    { comment: '[DLC][特殊角色] 未入驻远方友人', key: ['克莱尔'], content: '姓名: 克莱尔' }
  ];
  assert.equal(extractActivatedRoleCandidate(rows[1]).tier, 'special');
  const statData = {
    关系列表: {
      薇尔莉特: { 在场: false, 好感度: 60 },
      伊芙: { 在场: true, 好感度: 80 },
      莫德: { 在场: false, _隐藏: true },
      罗恩: { 在场: false }
    }
  };
  const selected = selectCommissionPublishers(rows, statData);
  assert.deepEqual(
    selected.map(r => `${r.tier}:${r.name}`),
    ['special:薇尔莉特', 'special:克莱尔', 'normal:罗恩'],
    '[特殊角色] must precede [角色]; 在场===true and _隐藏===true excluded; absent from 关系列表 directly allowed'
  );

  // Verify injectionBindPublisher in commissionMode injects off-stage candidates without system.includes(name) deadlock and never stacks legacy 【委托发布人】
  const handlers = new Map();
  const EVENTS = {
    GENERATION_STARTED: 'started',
    WORLD_INFO_ACTIVATED: 'wi',
    GENERATE_AFTER_DATA: 'after',
    GENERATION_ENDED: 'ended'
  };
  injectionBindPublisher(
    EVENTS,
    (ev, fn) => handlers.set(ev, fn),
    () => ({
      anchor: '<weather_current>晴朗微风</weather_current>',
      budget: 500,
      commissionMode: true,
      commissionRefresh: true,
      commissionPromptText: `<commission_prompt>\n${COMMISSION_PUBLISHER_ANCHOR}请刷新委托\n</commission_prompt>`,
      commissionAnchor: COMMISSION_PUBLISHER_ANCHOR,
      statData
    }),
    s => s.length
  );

  handlers.get(EVENTS.GENERATION_STARTED)('normal', {}, false);
  handlers.get(EVENTS.WORLD_INFO_ACTIVATED)(rows);
  const data = {
    prompt: [
      { role: 'system', content: '<weather_current>晴朗微风</weather_current>' }
    ]
  };
  handlers.get(EVENTS.GENERATE_AFTER_DATA)(data, false);
  const injected = data.prompt[0].content;
  assert.ok(injected.includes('【优先委托人候选（绿灯激活且当前离场）】薇尔莉特、克莱尔、罗恩'));
  assert.equal(injected.includes('【委托发布人】'), false, 'MUST NOT stack legacy 【委托发布人】');
});
