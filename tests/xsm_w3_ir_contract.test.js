const test = require('node:test');
const assert = require('node:assert/strict');
const { w3CompileRules } = require('../src/xsmYamlCompiler');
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
  assert.ok(result.ir.items.every(item => item.status === 'valid' && Array.isArray(item.target)));
  assert.equal(result.geoDenied, true);
  assert.equal(result.hasErrors, true);
  assert.ok(result.diagnostics.every(d => d.code && d.severity === 'error' && d.line && d.fieldPath && d.message && d.suggestion));
  assert.equal(result.diagnostics.find(d => d.code === 'INVALID_AXIS_RANGE').line, 9);
  assert.equal(result.diagnostics.find(d => d.code === 'UNKNOWN_GEO_NAME').line, 4);
  assert.equal(result.sourceMap['geoText'].line, 4);
  assert.equal(result.sourceMap['plantAxisGate.valid'].line, 9);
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
