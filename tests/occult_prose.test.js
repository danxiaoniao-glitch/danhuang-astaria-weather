'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { syncOccultWorldbooks } = require('../src/bridge');
const { buildVirtualGreenLightIndex, buildWorldMaterialsPrompt, projectW3Narrative, w3EntryRef } = require('../src/virtualGreenLight');

const anchor = /\[超凡材料体系准则\]/g;
const label = /性质与神秘学定性\s*[:：]/g;
const fullMaterial = {
  id: 'test-crystal', domain: 'material', name: '青纹晶',
  fields: {
    '材料分类': '矿物-魔晶',
    '外观特征': '外壳呈灰色。星曜魔法在晶芯流转；边缘有一圈细纹。',
    '来源生物': '炼金魔偶',
    '特性与用途': [
      '擦亮后便于辨识。',
      '魔药用途: 魔药能显出星曜纹路；磨粉后仍有银光。',
      '性质与神秘学定性: 非公开定性甲',
      '  非公开续行乙',
      '燃灯: 也可照明。',
      '隐藏弱点: 不可投递的弱点。',
      '数值区间: [0, 10]',
      '<!--内部备注-->'
    ].join('\n'),
    '性质与神秘学定性': '非公开定性甲\n非公开续行乙',
  },
  occultProperty: '非公开定性甲\n非公开续行乙',
};

function prompt(entries, options) {
  return buildWorldMaterialsPrompt({ index: buildVirtualGreenLightIndex(entries), estimateTokens: text => text.length, ...options });
}

function occurrences(text, pattern) { return [...text.matchAll(pattern)].length; }

test('materials retain mundane and magical prose, even from a flavor-labelled usage or a whole source value', () => {
  const off = projectW3Narrative(fullMaterial, { revealSource: true });
  const on = projectW3Narrative(fullMaterial, { occultEnabled: true, revealSource: true });
  for (const fragment of ['外壳呈灰色。', '星曜魔法在晶芯流转', '边缘有一圈细纹。']) assert.ok(off.appearance.includes(fragment));
  for (const fragment of ['擦亮后便于辨识。', '魔药能显出星曜纹路', '磨粉后仍有银光。', '也可照明。']) assert.ok(off.usage.includes(fragment));
  assert.equal(off.source, '炼金魔偶');
  assert.equal(on.appearance, off.appearance);
  assert.equal(on.usage, off.usage);
  assert.equal(on.source, off.source);
  assert.equal(on.occultRelevant, true);
  assert.equal(off.occultRelevant, false);

  for (const occultEnabled of [false, true]) {
    const wake = prompt([fullMaterial], { userText: '拿出青纹晶', occultEnabled });
    assert.equal(wake.greenLightKeys.length, 1);
    assert.match(wake.text, /星曜魔法在晶芯流转/);
    assert.match(wake.text, /魔药能显出星曜纹路/);
    assert.doesNotMatch(wake.text, /不可投递的弱点|数值区间|内部备注/);
    assert.equal(occurrences(wake.text, label), Number(occultEnabled));
    assert.equal(occurrences(wake.text, /非公开定性甲/g), Number(occultEnabled));
    assert.equal(occurrences(wake.text, /非公开续行乙/g), Number(occultEnabled));
    assert.equal(occurrences(wake.text, anchor), Number(occultEnabled));
  }
});

test('an inline-only occult field is retained once in a full card only when enabled', () => {
  const entry = { ...fullMaterial, occultProperty: undefined, fields: { '外观特征': '白色矿片。\n性质与神秘学定性：幽微甲\n  幽微乙' } };
  const cues = [w3EntryRef(entry)];
  const off = prompt([entry], { cues, occultEnabled: false });
  const on = prompt([entry], { cues, occultEnabled: true });
  assert.match(off.text, /白色矿片/);
  assert.doesNotMatch(off.text, /性质与神秘学定性|幽微/);
  assert.equal(occurrences(on.text, label), 1);
  assert.match(on.text, /幽微甲；幽微乙/);
  assert.equal(occurrences(on.text, anchor), 1);
});

test('a cue with only an occult field delivers only when enabled and still respects its token budget', () => {
  const entry = { ...fullMaterial, fields: { '性质与神秘学定性': '幽微定性' }, occultProperty: undefined };
  const cues = [w3EntryRef(entry)];
  const off = prompt([entry], { cues });
  const on = prompt([entry], { cues, occultEnabled: true });
  assert.equal(off.text, '');
  assert.equal(on.receipts.length, 1);
  assert.equal(occurrences(on.text, label), 1);
  const capped = prompt([entry], { cues, occultEnabled: true, activeBudget: on.tokens - 1, audit: true });
  assert.deepEqual(capped.receipts, []);
  assert.ok(capped.audit.skipped.some(row => row.reason === '主动投递 Token预算截断'));
});

test('plant magic flavor survives disclosure while an occult fragment needs both a lit key and the switch', () => {
  const plant = { id: 'test-plant', domain: 'creature', subkind: 'plant', name: '流纹苔', appearance: '叶背有魔力微光。',
    fields: { '外观特征': '叶背有魔力微光。', '特性与用途': '炼金配剂: 浸出的汁液富含魔力。' },
    occultProperty: '正式定性丙', fragments: [
      { key: 'appearance', label: '外观特征', text: '叶背有魔力微光。' },
      { key: 'usage', label: '特性与用途', text: '炼金配剂: 浸出的汁液富含魔力。\n性质与神秘学定性：正式定性丙' },
      { key: 'occultProperty', label: '性质与神秘学定性', text: '正式定性丙' },
    ],
  };
  const wake = (occultEnabled, litKeys) => prompt([plant], { occultEnabled, userText: '找流纹苔',
    resolveNarrativeAccess: () => ({ unlocked: true, litKeys }) });
  const rumor = wake(true, []);
  assert.match(rumor.text, /公开传闻: 叶背有魔力微光（未在场仅作耳闻，勿编造未知项）/);
  assert.match(rumor.text, /- 未解锁小标题（.*）：外观特征 \/ 特性与用途/);
  assert.doesNotMatch(rumor.text, /禁报<books_info>|汁液富含魔力|正式定性丙|性质与神秘学定性/);
  const keys = ['appearance', 'usage', 'occultProperty'];
  const off = wake(false, keys);
  const on = wake(true, keys);
  for (const result of [off, on]) {
    assert.equal(result.greenLightKeys.length, 1);
    assert.match(result.text, /叶背有魔力微光。/);
    assert.match(result.text, /浸出的汁液富含魔力。/);
  }
  assert.doesNotMatch(off.text, /正式定性丙|性质与神秘学定性|超凡材料体系准则/);
  assert.equal(occurrences(on.text, label), 1);
  assert.equal(occurrences(on.text, /正式定性丙/g), 1);
  assert.equal(occurrences(on.text, anchor), 1);
  const locked = wake(true, ['appearance']);
  assert.doesNotMatch(locked.text, /汁液富含魔力|正式定性丙|性质与神秘学定性/);
  const occultLocked = wake(true, ['appearance', 'usage']);
  assert.match(occultLocked.text, /浸出的汁液富含魔力。/);
  assert.doesNotMatch(occultLocked.text, /正式定性丙|性质与神秘学定性/);
});

test('anchor responds to delivered magical reference or enabled explicit intent, never mundane text or a closed switch', () => {
  const mundane = { id: 'test-clay', domain: 'material', name: '灰纹陶泥', fields: { '外观特征': '呈灰白色。', '性质与神秘学定性': '无' } };
  const occultPlant = { id: 'test-occult-plant', domain: 'creature', subkind: 'plant', name: '寒叶苔',
    fields: { '外观特征': '叶面覆霜。', '特性与用途': '可用于星曜炼金。' },
    fragments: [{ key: 'usage', label: '特性与用途', text: '可用于星曜炼金。' }],
  };
  const ordinary = prompt([mundane, occultPlant], { occultEnabled: true, userText: '看看灰纹陶泥与寒叶苔' });
  assert.equal(ordinary.greenLightKeys.length, 2);
  assert.match(ordinary.text, /呈灰白色/);
  assert.doesNotMatch(ordinary.text, /星曜炼金|性质与神秘学定性|超凡材料体系准则/);
  for (const occultEnabled of [false, true]) {
    const result = prompt([], { occultEnabled, userText: '准备调配魔药' });
    assert.equal(occurrences(result.text, anchor), Number(occultEnabled));
  }
});

test('occultExclusive still gates cues and wakes in both supported flag locations', () => {
  for (const flag of [{ occultExclusive: true }, { w3: { occultExclusive: true } }]) {
    const entry = { ...fullMaterial, ...flag };
    const cues = [w3EntryRef(entry)];
    assert.equal(projectW3Narrative(entry), null);
    for (const options of [{ cues }, { userText: `看看${entry.name}` }]) {
      const off = prompt([entry], options);
      const on = prompt([entry], { ...options, occultEnabled: true });
      assert.equal(off.text, '');
      assert.deepEqual(off.receipts, []);
      assert.equal(on.receipts.length, 1);
      assert.equal(occurrences(on.text, anchor), 1);
    }
  }
});

const sample = process.env.AW_OCCULT_WORLDBOOK || resolve(__dirname, '../../sideria_bridge_full_pack/received_files/1797230830847_[世界书]v2.1.4 (2).json');
test('new worldbook runs through real material/plant parsing, VGL and host occult-row synchronization', {
  skip: !process.env.AW_OCCULT_WORLDBOOK && !existsSync(sample) && 'Set AW_OCCULT_WORLDBOOK to the original v2.1.4 export'
}, async () => {
  const rows = Object.values(JSON.parse(readFileSync(sample, 'utf8')).entries);
  const { materials, plants } = parseW3ResourceEntries(rows);
  const crystal = materials.find(entry => entry.name === '沙之魔晶');
  const rye = plants.find(entry => entry.name === '腐败诅咒黑麦');
  assert.ok(crystal && rye);
  assert.ok(crystal.occultProperty && rye.occultProperty);
  for (const [entry, prose] of [[crystal, '调配抗暑火抗药剂'], [rye, '可调配迟缓腐蚀毒与衰弱药剂']]) {
    for (const occultEnabled of [false, true]) {
      const result = prompt([entry], { occultEnabled, cues: [w3EntryRef(entry)] });
      assert.equal(result.receipts.length, 1);
      assert.ok(result.text.includes(prose), entry.name);
      assert.equal(occurrences(result.text, label), Number(occultEnabled));
      assert.equal(result.text.includes(entry.occultProperty), occultEnabled);
      assert.equal(occurrences(result.text, anchor), Number(occultEnabled));
    }
  }

  const original = JSON.stringify(rows);
  let mounted = rows;
  const host = { getWorldbookNames: () => ['sample-occult-wb'], getWorldbook: () => mounted,
    createOrReplaceWorldbook: (_, entries) => { mounted = entries; } };
  const isOccult = row => row.comment.startsWith('[DLC][神秘学]');
  const unaffected = rows.filter(row => !isOccult(row));
  for (const enabled of [true, false]) {
    const result = await syncOccultWorldbooks(host, enabled);
    assert.equal(result.hostStatus, 'ok');
    assert.equal(result.entries, 1);
    assert.deepEqual(mounted.filter(row => !isOccult(row)), unaffected);
    assert.equal(mounted.find(isOccult).enabled, enabled);
    assert.equal(mounted.find(isOccult).disable, !enabled);
  }
  assert.equal(JSON.stringify(rows), original);
});
