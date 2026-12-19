'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  normalizeAcquiredItemKey,
  extractAcquiredItemsFromMessage,
  matchAcquiredLoreEntries
} = require('../src/dossierParser');
const { plantRemoteKey } = require('../src/creatures');
const { bootAstariaWeather } = require('../src/main');

const ROOT = path.resolve(__dirname, '..');
const WB_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'worldbooks', '世界的世界书.json'), 'utf8'));
const MONSTER_WB_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', '命定拓展-魔兽拓展_已配图.json'), 'utf8'));

function createLiveRuntimeHost({ location, time = '复兴纪元488年-05月-12日-星期二-14:00', seed = 'fern-card-seed-1' }) {
  const chatVars = { astaria_weather_seed: seed };
  const statData = {
    世界: { 时间: time, 地点: location },
    主角: { 背包: {} }
  };
  const chat = [
    { message_id: 0, is_user: false, is_system: false, message: `${time}，旅途启程。` },
    { message_id: 1, is_user: true, is_system: false, message: '沿着哨卡石径前行。' }
  ];
  const wbEntries = Object.values(WB_JSON.entries || {});
  const monsterEntries = Object.values(MONSTER_WB_JSON.entries || {});
  const host = {
    getVariables(opts) {
      if (opts && opts.type === 'message') return { stat_data: statData };
      return { ...chatVars, stat_data: statData };
    },
    insertOrAssignVariables(patch) {
      assert.ok(!Object.prototype.hasOwnProperty.call(patch || {}, 'stat_data'), 'stat_data must remain read-only');
      Object.assign(chatVars, patch);
      return chatVars;
    },
    replaceVariables(next) {
      assert.ok(!Object.prototype.hasOwnProperty.call(next || {}, 'stat_data'), 'stat_data must remain read-only');
      Object.keys(chatVars).forEach(k => delete chatVars[k]);
      Object.assign(chatVars, next);
      return chatVars;
    },
    getWorldbookNames: () => ['世界的世界书', '命定拓展-魔兽拓展_已配图'],
    getGlobalWorldbookNames: () => ['世界的世界书', '命定拓展-魔兽拓展_已配图'],
    getCharWorldbookNames: () => ({ primary: null, additional: [] }),
    getChatWorldbookName: () => null,
    getWorldbook: name => (name === '世界的世界书' ? wbEntries : name === '命定拓展-魔兽拓展_已配图' ? monsterEntries : []),
    getLastMessageId: () => chat.length - 1,
    getChatMessages(range) {
      const [a, b] = String(range).split('-').map(Number);
      return chat.slice(a, b + 1);
    },
    SillyTavern: { chat, getContext: () => ({ chat, chatId: 'fern-card-test' }) }
  };
  return { host, chat, chatVars, statData };
}

test('extractAcquiredItemsFromMessage extracts HTML item_info, standalone resource cards, and UpdateVariable patches while rejecting noise', () => {
  assert.equal(normalizeAcquiredItemKey('翠扇铁线蕨 × 1'), '翠扇铁线蕨');
  assert.equal(normalizeAcquiredItemKey('「少女发蕨」× 2株'), '少女发蕨');
  assert.equal(normalizeAcquiredItemKey('暗影颠茄（鲜叶） × 1'), '暗影颠茄');

  const primeCardMsg = [
    '<recorder_thinking>',
    'Step 2: 5_Entity Info (<item_info>): 候选 龙血树 × 1 优良 · 材料，但本轮不触发龙血树。',
    '</recorder_thinking>',
    '<tp>复兴纪元488年-05月-12日-星期二-14:05｜塌岸外围巡林哨卡｜起风·阴湿</tp>',
    '<gametxt>',
    '你弯腰从石缝间剪下那丛乌柄翠扇小蕨草，抖落水珠收入采集袋。',
    '<!-- itemSheet:\n[ITEM_COMPILE]\n- TYPE_QUALITY=[材料；优良]\n-->',
    '<item_info><style>.item-card-9a1f{background:#1b3326;color:#e9f5ee}</style>',
    '<div class="item-card-9a1f">',
    '  <div class="hdr"><span class="title">翠扇铁线蕨 × 1</span><span class="badge">优良 · 材料</span></div>',
    '  <div class="tags"><span>植物</span><span>草药</span><span>炼金</span></div>',
    '  <div class="desc">性质与神秘学定性：润泽药性，叶柄乌亮纤尘不染。</div>',
    '</div></item_info>',
    '</gametxt>',
    '<UpdateVariable><Analysis>- add fern and spring water</Analysis><JSONPatch>',
    JSON.stringify([
      { op: 'insert', path: '/主角/背包/山泉活水', value: { 品质: '普通', 类型: '材料', 数量: 1 } },
      { op: 'insert', path: '/主角/背包/精钢长剑', value: { 品质: '优良', 类型: '武器', 数量: 1 } },
      { op: 'remove', path: '/主角/背包/露蜜' }
    ]),
    '</JSONPatch></UpdateVariable>'
  ].join('\n');

  assert.deepEqual(extractAcquiredItemsFromMessage(primeCardMsg), ['翠扇铁线蕨', '山泉活水']);

  // Reject code fences, shop menus, equipment cards, and plain prose without cards
  const noisyMsg = [
    '<gametxt>',
    '路边石缝里长着铁线蕨与露蜜，你匆匆路过并未采摘。',
    '```html\n<item_info><div>曼德拉草 × 1</div><div>优良 · 材料</div></item_info>\n```',
    '<item_info><div>今日货单</div><div>苦艾 × 1 — 30Z</div><div>迷迭香 × 1 — 25Z</div></item_info>',
    '<item_info><div>秘银长剑 × 1</div><div>稀有 · 武器</div></item_info>',
    '<div class="custom-loot-card"><div>少女发蕨 &times; 2</div><div>普通至优良 · 材料</div></div>',
    '</gametxt>'
  ].join('\n');

  assert.deepEqual(extractAcquiredItemsFromMessage(noisyMsg), ['少女发蕨']);

  // Prefix/suffix disambiguation: head-final modifier resolves, crafted derivative & fake prefixes reject
  const entries = [
    { name: '铁线蕨', aliases: ['少女发蕨'] },
    { name: '曼陀罗', aliases: ['曼陀罗花'] },
    { name: '白曼陀罗', aliases: ['遗忘之花'] },
    { name: '露蜜', aliases: [] }
  ];
  assert.deepEqual(matchAcquiredLoreEntries(['翠扇铁线蕨'], entries).map(e => e.name), ['铁线蕨']);
  assert.deepEqual(matchAcquiredLoreEntries(['新鲜白曼陀罗'], entries).map(e => e.name), ['白曼陀罗']);
  assert.deepEqual(matchAcquiredLoreEntries(['铁线蕨避水香脂', '伪铁线蕨'], entries), []);
});

test('direct harvest HTML card (翠扇铁线蕨 × 1) unlocks and unmasks 铁线蕨 at exact screenshot location and rolls back cleanly', async () => {
  const { host, chat } = createLiveRuntimeHost({
    location: '阿斯塔利亚大陆西南部-无尽树海-中层区域-龙骨丘陵北麓-塌岸外围巡林哨卡'
  });
  const events = new Map();
  host.tavern_events = {
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_DELETED: 'message_deleted'
  };
  host.eventOn = (ev, fn) => { events.set(ev, fn); return () => events.delete(ev); };
  bootAstariaWeather(host);
  await host.AstariaWeather.ready;
  const api = host.AstariaWeather.api;
  try {
    const fern = api.domains.getCatalog('material').plants.find(p => p.name === '铁线蕨');
    assert.ok(fern, '铁线蕨 exists as a plant in 世界的世界书.json');
    const matState = api.domains.getEvaluatedState('material');
    const fernRow = matState.plants.find(r => r.entryId === fern.id);
    assert.ok(fernRow, '铁线蕨 is in the local plant pool at 塌岸外围巡林哨卡');
    assert.equal((fernRow.probability * 100).toFixed(2), '22.03');
    assert.equal(api.codex.getDomainCodex('plant').unlocked[fern.id], undefined);
    assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[fern.id], false);

    // Player harvests directly without clicking near-inspection; AI outputs 翠扇铁线蕨 × 1 HTML card without brackets
    chat.push({
      message_id: 2,
      is_user: false,
      is_system: false,
      message: [
        '<gametxt>你将崖壁石缝间的乌柄翠扇小蕨草采入袋中。',
        '<item_info><style>.item-card-fern{color:#cfead9}</style>',
        '<div class="item-card-fern"><div>翠扇铁线蕨 × 1</div><div>优良 · 材料</div><div>植物 草药 炼金</div></div>',
        '</item_info></gametxt>'
      ].join('\n')
    });
    events.get('message_received')();
    await new Promise(r => setTimeout(r, 60));

    const plantCodex = api.codex.getDomainCodex('plant');
    assert.ok(plantCodex.unlocked[fern.id], '铁线蕨 is unlocked in plant codex');
    assert.equal(plantCodex.imageUnmasked[fern.id], true, '铁线蕨 illustration is unmasked on physical acquisition');
    assert.deepEqual(plantCodex.sectionFloors[fern.id], { appearance: 2, growth: 2 }, 'only appearance & growth light up; deep sections stay anti-spoiler gated');
    assert.equal(api.codex.getEntryPresentation({ domain: 'plant', entryId: fern.id }).displayName, '铁线蕨');

    // Rollback check: delete floor 2 -> floor <= 1 must revert unlock, sectionFloors, and imageUnmasked
    chat.splice(2);
    events.get('message_deleted')();
    await new Promise(r => setTimeout(r, 60));
    const rolledBack = api.codex.getDomainCodex('plant');
    assert.equal(rolledBack.unlocked[fern.id], undefined);
    assert.equal(rolledBack.imageUnmasked[fern.id], false);
    assert.equal(rolledBack.sectionFloors[fern.id], undefined);
  } finally {
    host.__astariaWeatherTeardown?.();
  }
});

test('freeform player approach to distant world_appear plant injects near prompt without button click and commits on reply', async () => {
  const { host, chat, chatVars } = createLiveRuntimeHost({
    location: '阿斯塔利亚大陆西南部-无尽树海-中层区域-龙骨丘陵北麓-塌岸外围巡林哨卡'
  });
  const events = new Map();
  host.tavern_events = {
    MESSAGE_SENT: 'message_sent',
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_DELETED: 'message_deleted'
  };
  host.eventOn = (ev, fn) => { events.set(ev, fn); return () => events.delete(ev); };

  bootAstariaWeather(host);
  await host.AstariaWeather.ready;
  const api = host.AstariaWeather.api;
  try {
    const fern = api.domains.getCatalog('material').plants.find(p => p.name === '铁线蕨');
    const remoteKey = plantRemoteKey(fern);

    // Floor 2: AI emits distant <world_appear>远植-xxx</world_appear>
    chat.push({
      message_id: 2,
      is_user: false,
      is_system: false,
      message: `<gametxt>石缝间隐约有一抹翠色。<world_appear>${remoteKey}</world_appear></gametxt>`
    });
    events.get('message_received')();
    await new Promise(r => setTimeout(r, 40));
    assert.equal(api.codex.getDomainCodex('plant').unlocked[fern.id], undefined);
    assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[fern.id], false);

    // Negated or non-plant user action must NOT inject plantNear
    chat.push({ message_id: 3, is_user: true, is_system: false, message: '不要靠近那株植物，先上前查看哨卡的木门。' });
    events.get('message_sent')();
    await new Promise(r => setTimeout(r, 40));
    assert.doesNotMatch(String(chatVars.astaria_inject_material?.text || ''), /植物近距观察[\s\S]*铁线蕨/);

    // Replace Floor 3 with freeform approach/pick action WITHOUT clicking UI button
    chat[3] = { message_id: 3, is_user: true, is_system: false, message: '上前靠近查看石缝里那丛小蕨草并摘下一株。' };
    events.get('message_sent')();
    await new Promise(r => setTimeout(r, 40));
    assert.match(String(chatVars.astaria_inject_material?.text || ''), /植物近距观察[\s\S]*铁线蕨/);
    assert.match(String(chatVars.astaria_inject_material?.text || ''), /解锁:名已\/貌已/);
    assert.equal(api.codex.getDomainCodex('plant').unlocked[fern.id], undefined, 'pre-send never mutates persistent codex');

    // Floor 4: Assistant replies (even without <item_info> or brackets) -> commits near unlock at floor 4
    chat.push({ message_id: 4, is_user: false, is_system: false, message: '<gametxt>你走近细看，这正是滴水不沾的铁线蕨。</gametxt>' });
    events.get('message_received')();
    await new Promise(r => setTimeout(r, 40));
    const afterReply = api.codex.getDomainCodex('plant');
    assert.ok(afterReply.unlocked[fern.id]);
    assert.equal(afterReply.imageUnmasked[fern.id], true);
    assert.deepEqual(afterReply.sectionFloors[fern.id], { appearance: 4, growth: 4 });

    // Delete Floor 4 -> rolls back cleanly to distant-only state
    chat.splice(4);
    events.get('message_deleted')();
    await new Promise(r => setTimeout(r, 40));
    assert.equal(api.codex.getDomainCodex('plant').unlocked[fern.id], undefined);
    assert.equal(api.codex.getDomainCodex('plant').imageUnmasked[fern.id], false);
  } finally {
    host.__astariaWeatherTeardown?.();
  }
});

test('plant world_appear card uses scene-neutral copy with zero 拨雾 across repository', () => {
  const forbiddenHits = [];
  function walkRepo(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', 'dist', 'roming', 'tests'].includes(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkRepo(full);
      else if (/\.(js|md|txt)$/i.test(ent.name) && !ent.name.endsWith('bundle.js')) {
        const content = fs.readFileSync(full, 'utf8');
        if (content.includes('拨雾')) forbiddenHits.push(full);
      }
    }
  }
  walkRepo(ROOT);
  assert.deepEqual(forbiddenHits, [], 'zero 拨雾 occurrences remain in src/ and docs/');

  // Verify textFloatDisclosureUnit renders 上前细看 & 上前靠近查看远处那株魔法植物 and unmasks on codex update without touching .TH-render
  const textFloatRaw = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'units', 'textFloatDisclosureUnit.js'), 'utf8');
  assert.match(textFloatRaw, /上前靠近查看远处那株\$\{categoryText\}/);
  assert.match(textFloatRaw, /上前靠近查看「\$\{entry\.name \|\| cleanName\}」/);
  assert.match(textFloatRaw, /const btnLabel = isPlant \? '上前细看' : '循迹近观';/);
});
