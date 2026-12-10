const test = require('node:test');
const assert = require('node:assert/strict');
const { w3CompileRules, compileXsmNaturalYaml, mergeThreeLayerRules } = require('../src/xsmYamlCompiler');
const { w3ReadEntity } = require('../src/loreScanner');
const { parseW3ResourceEntries, createMaterialDomain } = require('../src/floraMaterialPool');
const { getEffectiveGeo } = require('../src/effectiveGeo');

test('W3 compiler emits the shared XSM IR, diagnostics, source map, and fail-closed geography contract', () => {
  const fields = Object.assign(Object.create(null), {
    '出现大区': '不存在的大区',
    '三维约束': '寒暑: 80~30'
  });
  const dossier = { fields, records: {
    '出现大区': { key:'出现大区', line:4 },
    '三维约束': { key:'三维约束', line:9 }
  } };
  const result = w3CompileRules(dossier, 'plant', getEffectiveGeo());
  assert.equal(result.ir.version, 1);
  assert.equal(result.ir.domain, 'plant');
  assert.ok(Array.isArray(result.ir.items));
  assert.ok(result.ir.items.every(item => Array.isArray(item.target)));
  assert.equal(result.ir.items.find(item => item.target.join('.') === 'plantAxisGate.axes.temperature').status, 'invalid');
  assert.deepEqual(result.patch.plantAxisGate, { valid: false, axes: {} });
  assert.equal(result.geoDenied, true);
  assert.equal(result.hasErrors, true);
  assert.ok(result.diagnostics.every(d => d.code && d.severity === 'error' && d.line && d.fieldPath && d.message && d.suggestion));
  assert.equal(result.diagnostics.find(d => d.code === 'INVALID_AXIS_RANGE').line, 9);
  assert.equal(result.diagnostics.find(d => d.code === 'UNKNOWN_GEO_NAME').line, 4);
  assert.equal(result.sourceMap['geoText'].line, 4);
  assert.equal(result.sourceMap['plantAxisGate.valid'].line, 9);
});

test('W3 structured rules use shared parsing, duplicate detection, and physical leaf provenance', () => {
  const raw = { uid: 3, comment: '[DLC][植物][测试植物]', content: [
    '旅者评语: 保留原文', '测试植物:', '  植物分类: 奇异植物', '  出现大区: 全大陆',
    '  三维约束:', '    魔力: [10, 90]', '', '    魔力浓度: [20, 80]',
    '    未知轴: [0, 50]', '  三维偏好:', '    寒暑: &anchor [0, 50]',
    '  自定义正文: 不是规则键'
  ].join('\r\n') };
  const entry = w3ReadEntity(raw);
  assert.deepEqual(entry.rule.plantAxisGate, { valid: false, axes: { mana: [10, 90] } });
  assert.deepEqual(entry.xsm.sourceMap['plantAxisGate.axes.mana'], { layer: 1, line: 6, fieldPath: '三维约束.魔力' });
  assert.deepEqual(entry.diagnostics.map(d => [d.code, d.line]), [
    ['DUPLICATE_AXIS_DECLARATION', 8], ['UNKNOWN_RULE_FIELD', 9], ['UNSAFE_YAML', 11]
  ]);
  assert.match(entry.body, /自定义正文: 不是规则键/);
  assert.equal(entry.admission.poolEligible, false);
  assert.equal(entry.admission.reason, 'xsm_rule_error');
});

test('W3 is the fallback layer for explicit and natural declarations', () => {
  const w3 = w3CompileRules({ fields: { '稀有权重': '0.2', '三维约束': '寒暑: [10, 90]; 水汽: 0~70' } }, 'plant');
  assert.deepEqual(w3.patch.plantAxisGate, { valid: true, axes: { temperature: [10, 90], moisture: [0, 70] } });
  const legacy = { baseWeight: 0.4 };
  assert.equal(mergeThreeLayerRules({}, legacy, w3).rule.baseWeight, 0.4);
  const natural = compileXsmNaturalYaml('抽选调度:\n  基础权重: 0.6', 'plant');
  const merged = mergeThreeLayerRules(w3.patch, legacy, natural);
  assert.equal(merged.rule.baseWeight, 0.6);
  assert.deepEqual(merged.rule.plantAxisGate, w3.patch.plantAxisGate);
  assert.ok(merged.diagnostics.some(d => d.code === 'LEGACY_BLOCK_OVERRIDDEN'));
});

test('W3 contradictions fail closed without rewriting authored gate values', () => {
  const w3 = w3CompileRules({ fields: { '时令': '5月、排除5月', '天色前提': '雨 + 无雨' } }, 'weather');
  assert.equal(w3.hasErrors, true);
  assert.deepEqual(w3.diagnostics.map(d => [d.code, d.fieldPath]), [
    ['CONTRADICTORY_GATES', '时令'], ['CONTRADICTORY_GATES', '天色前提']
  ]);
  assert.deepEqual(w3.patch.monthSpec.allowedMonths, [5]);
  assert.deepEqual(w3.patch.monthSpec.excludedMonths, [5]);
});

test('natural YAML errors reject the production resource pool while warnings remain compatible', () => {
  const domain = createMaterialDomain();
  const invalid = { uid:1, comment:'[DLC][植物][错误规则植物]', content:'核心定义: 一株测试植物。\n植物分类: 奇异植物\n环境条件:\n  寒暑: 80~30' };
  const catalog = parseW3ResourceEntries([invalid]);
  const [entry] = catalog.plants;
  assert.ok(entry);
  assert.ok(entry.diagnostics.some(d => d.severity === 'error'));
  assert.equal(entry.admission.poolEligible, false);
  assert.equal(entry.admission.reason, 'xsm_rule_error');
  const result = domain.evaluate({ catalog, envView:{ location:{regionId:'augustium',siteTags:['forest'],isOutdoor:true}, axes:{temperature:50}, time:{month:5,periodId:'noon',totalSlots:1}, ecology:{gateMode:'wild'} }, turnCtx:{msgId:1} });
  assert.equal(result.rows.find(row => row.entryId === entry.id).weight, 0);
  assert.equal(result.plantPoolSummary.randomPoolCount, 0);

  const warning = { uid:2, comment:'[DLC][植物][警告规则植物]', content:'核心定义: 一株测试植物。\n植物分类: 奇异植物\n生态偏好: {摄氏温度: 20~40}' };
  const warningEntry = parseW3ResourceEntries([warning]).plants[0];
  assert.ok(warningEntry?.diagnostics.some(d => d.severity === 'warning'));
  assert.notEqual(warningEntry.admission.reason, 'xsm_rule_error');
});
