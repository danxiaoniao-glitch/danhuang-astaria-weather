const { parseCreatureEntries, CREATURE_BASE_FRAGMENT_KEYS } = require('../src/creatures');
const { buildCreaturePrompt, buildCreatureDirectory, hasCreatureApproachIntent } = require('../src/creaturePool');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { readHistoricalWorldbook } = require('./historical-worldbooks');

const illustratedCreatureBookPath = join(__dirname, '..', 'docs', '命定拓展-魔兽拓展_已配图.json');
function readCreatureFixture() {
  const illustrated = existsSync(illustratedCreatureBookPath);
  return { illustrated, book: illustrated ? require(illustratedCreatureBookPath) : readHistoricalWorldbook('creature') };
}

const pair = { open: '『', close: '』' };
const fixture = {
  comment: '[魔物] 霜脊白狼',
  key: ['白影假名'],
  content: `霜脊白狼:
  生物分类: 自然魔物-犬科
  生命层级: 第二层级
  核心定义: 某种定位暗记
  生命本质: 隐性本质暗记
  外形: 霜脊白狼的银白粗毛覆盖四肢，背后长着白影假名般的冰晶骨刺
  体型: 肩高1.5m
  栖息地: 凛风雪原密林暗记
  生态与习性: 此处存放隐性习性暗记
  互动与用途: 幼崽可在雪地训练
  能力:
    寒息吐纳: 呼出冻气迟缓目标
    - 冰脊突刺：背刺格挡暗记
  材料价值: 霜脊髓: 炼金主材暗记
  图鉴配图: https://example.com/wolf.webp`
};

function register(test, assert) {
  test('Creature fragment parsing preserves public identity and splits each real ability/material line', () => {
    const [entry] = parseCreatureEntries([fixture]);
    assert.deepEqual(entry.fragments.map(fragment => fragment.key), [
      'definition', 'nature', 'appearance', 'size', 'habitat', 'ecology', 'taming', 'ability_0', 'ability_1', 'drop_0'
    ]);
    assert.deepEqual(entry.fragments.at(-2), { key: 'ability_1', label: '能力', group: 'ability', name: '冰脊突刺', text: '背刺格挡暗记' });
    assert.deepEqual(entry.fragments.at(-1), { key: 'drop_0', label: '材料价值', group: 'drop', name: '霜脊髓', text: '炼金主材暗记' });
    assert.equal(entry.fragments.find(fragment => fragment.key === 'taming').text, '幼崽可在雪地训练');
    assert.equal(entry.classification, '自然魔物-犬科');
    assert.equal(entry.tier, 2);
    assert.deepEqual(CREATURE_BASE_FRAGMENT_KEYS, ['appearance', 'size', 'habitat']);
    const real = parseCreatureEntries(readCreatureFixture().book).filter(item => item.category !== '事件总纲');
    assert.equal(real.length, 111);
    for (const item of real) {
      assert.equal(item.fragments.filter(fragment => fragment.group === 'ability').length, item.fields['能力'].split('\n').length, item.name);
      const drops = item.fields['材料价值'] || item.fields['材料与信物'];
      assert.equal(item.fragments.filter(fragment => fragment.group === 'drop').length, drops.split('\n').length, item.name);
      assert.equal(new Set(item.fragments.map(fragment => fragment.key)).size, item.fragments.length, item.name);
    }
  });

  test('Creature distant and near prompts separate observable silhouette, foreground lights and char_info only', () => {
    const [entry] = parseCreatureEntries([fixture]);
    const far = buildCreaturePrompt(entry, pair);
    assert.match(far, /\[生灵：\?\?\?（远景掠影）\]/);
    assert.ok(far.includes(entry.silhouette));
    assert.doesNotMatch(far, /霜脊白狼|白影假名|肩高1.5m|密林暗记|寒息吐纳|【后台建模参考】/);
    assert.match(far, /严禁点破真名、能力或触发<char_info>。/);
    assert.equal(hasCreatureApproachIntent('我前去与它互动'), true);
    assert.equal(hasCreatureApproachIntent('我不与它互动'), false);
    assert.equal(hasCreatureApproachIntent('(ooc)靠近它'), false);

    const first = buildCreaturePrompt(entry, pair, { revealed: true });
    const [front, back] = first.split('【后台建模参考】');
    assert.match(front, /\[生灵：『霜脊白狼』（近距遭遇）\]/);
    assert.match(front, /自然魔物-犬科 · 第二层级 \| 体型：肩高1.5m \| 栖息地：凛风雪原密林暗记/);
    assert.match(front, /- 外形：.*冰晶骨刺/);
    assert.match(front, /- 已明维度：无/);
    assert.match(front, /核心定义\/生命本质\/生态与习性\/驯养与用途\/能力\(余2项\)\/材料价值\(余1种\)均为 \?\?\?/);
    assert.doesNotMatch(front, /定位暗记|本质暗记|习性暗记|冰脊突刺|霜脊髓|幼崽可/);
    assert.match(back, /隐性本质暗记｜某种定位暗记｜此处存放隐性习性暗记｜.*冰脊突刺.*｜.*霜脊髓/);
    assert.match(back, /- 死命令①：若本轮按<角色生成>首次构建<char_info>，须参考此底稿换算匹配其五维、体长、技能与倾向；但严禁在面板或<gametxt>照抄词条原话，严禁泄露未交手\/未解锁的弱点攻略、生态秘密与可拆解掉落材料表！\n- 死命令②：若本轮不生成<char_info>，彻底忽略本段，正文对 \?\?\? 项严格保持未知。\n- 死命令③：无论是否生成面板，图鉴解锁进度只认【前台可见事实】。/);
    const manual = buildCreaturePrompt(entry, pair, { revealed: true, litKeys: ['definition', 'ability_0'] }).split('【后台建模参考】')[0];
    assert.match(manual, /核心定义：某种定位暗记 \| 能力：\[寒息吐纳\] 呼出冻气迟缓目标 \| \?\?\?\(余1项\)/);
    assert.doesNotMatch(manual, /冰脊突刺|霜脊髓|冰晶骨刺|肩高1.5m|密林暗记/);
    const reset = buildCreaturePrompt(entry, pair, { revealed: true, litKeys: [] }).split('【后台建模参考】')[0];
    assert.match(reset, /体型：\?\?\? \| 栖息地：\?\?\?\n- 外形：\?\?\?/);
    assert.match(reset, /外形\/体型\/栖息地/);
    assert.doesNotMatch(reset, /冰晶骨刺|肩高1.5m|密林暗记/);
  });

  test('Creature blue prompts count only existing unique lit switches and fully disclose only at 100%', () => {
    const [entry] = parseCreatureEntries([fixture]);
    assert.equal(buildCreaturePrompt(null, pair), '');
    const mention = litKeys => buildCreaturePrompt(null, pair, { mentions: [{ entry, litKeys }] });
    const seven = [...CREATURE_BASE_FRAGMENT_KEYS, 'definition', 'ecology', 'taming', 'ability_0'];
    const partial = mention([...seven, 'definition', 'bogus']);
    assert.match(partial, /传闻局部认知/);
    assert.match(partial, /■ 霜脊白狼 \| 自然魔物-犬科 \| Tier 2/);
    assert.match(partial, /能力: \[寒息吐纳\] 呼出冻气迟缓目标 \| \?\?\?\(余1项\)/);
    assert.match(partial, /材料: \?\?\?\(余1种\)/);
    assert.match(partial, /未知=\?\?\?\(生命本质\)/);
    assert.doesNotMatch(partial, /已摸透|本质暗记|冰脊突刺|霜脊髓|【后台建模参考】/);
    const groupsOnlyUnknown = mention([...seven.filter(key => key !== 'ability_0'), 'nature']);
    assert.match(groupsOnlyUnknown, /未知=\?\?\?\(能力\/材料\)/);
    const eighty = mention([...seven, 'nature']);
    assert.doesNotMatch(eighty, /已摸透|冰脊突刺|霜脊髓/);
    assert.match(eighty, /能力（第2项）：尚未解锁/);
    assert.match(eighty, /材料价值（第1项）：尚未解锁/);
    const full = mention(entry.fragments.map(fragment => fragment.key));
    assert.match(full, /全量解析100%/);
    assert.match(full, /Tier 2 \[已摸透\]/);
    assert.match(full, /本质暗记/);
    assert.match(full, /冰脊突刺.*\n材料: \[霜脊髓\] 炼金主材暗记/);
    assert.doesNotMatch(full, /未知=|余\d|【后台建模参考】/);
    const second = { ...entry, name: '次要生物' };
    const combined = buildCreaturePrompt(entry, pair, { revealed: true, mentions: [
      { entry, litKeys: seven }, { entry: second, litKeys: seven }, { entry: second, litKeys: seven }
    ] });
    assert.doesNotMatch(combined, /霜脊白狼（传闻局部认知）/);
    assert.equal(combined.match(/次要生物（传闻局部认知）/g)?.length ?? 0, 1);
    assert.equal(combined.match(/<creature_ecology>/g).length, 1);
  });

  test('Creature names-only directories enforce all three locks and sample deterministic local candidates', () => {
    const entries = Array.from({ length: 12 }, (_, n) => ({
      name: `生物${n}`, category: n === 8 ? '不死' : '自然', tier: n === 9 ? 4 : n === 10 ? 6 : n % 3 + 1,
      disabled: n === 11, fragments: [{ key: 'definition', text: '内容禁止外泄' }]
    }));
    const rows = entries.map((entry, n) => ({ entry, weight: n === 6 ? 0 : 1, gates: [{ ok: n !== 7 }] }));
    const directory = (text, tier, seed = 'seed') => buildCreatureDirectory(entries, rows, text, tier, seed);
    assert.equal(directory('自然'), '');
    assert.equal(directory('有哪些生物'), '');
    assert.equal(buildCreatureDirectory([{ name: '熔脉元素' }], rows, '查询『熔脉元素』图鉴', 2, 'seed'), '');
    assert.equal(directory('自然第四层级名录'), '');
    assert.equal(directory('命定核心自然第六层级名录', 4), '');
    const sample = directory('自然有哪些', 2);
    assert.equal(sample, directory('自然有哪些', 2));
    assert.equal(sample, buildCreatureDirectory(entries, rows.slice().reverse(), '自然有哪些', 2, 'seed'));
    assert.match(sample, /^\[检索小抄·自然\(Tier 1~3抽样\) \| 仅作传闻\/目录提及，无蓝灯档案者禁编造生态与能力细节\]:/);
    const names = sample.split('\n')[1].split(' / ');
    assert.ok(names.length >= 3 && names.length <= 6);
    assert.equal(new Set(names).size, names.length);
    assert.ok(names.every(name => /^生物[0-5]\(T[1-3]\)$/.test(name)));
    assert.ok(new Set(Array.from({ length: 12 }, (_, n) => directory('自然有哪些', 2, n))).size > 1);
    assert.match(directory('查询自然第４层级', 3), /生物9\(T4\)/);
    const all = directory('命定核心自然名录');
    assert.match(all, /^\[命定名录·自然\(Tier 1~3全集\) \| 仅亮真名与阶位，未解锁详情禁剧透\]:/);
    assert.match(all, /T1: 生物0、生物3、生物6\nT2: 生物1、生物4、生物7\nT3: 生物2、生物5/);
    assert.doesNotMatch(all, /生物8|生物9|生物10|生物11|内容禁止外泄|核心锁定/);
    const single = directory('查询自然命定核心『生物1』');
    assert.match(single, /\[核心锁定：生物1（命定生态锚点·三道锁激活）\]/);
    assert.match(single, /前台仅暴露\[真名\/生命层级\]；严禁私自覆写其生命层级与本质/);
    assert.doesNotMatch(directory('命定核心：生物10，自然名录'), /核心锁定/);
    assert.match(directory('查询自然：『生物1』是否为命定核心'), /核心锁定：生物1/);
    assert.doesNotMatch(directory('查询自然命定核心名录，另提到『生物1』'), /核心锁定/);
    assert.doesNotMatch(directory('查询自然命定核心『生物1』和命定核心『生物2』'), /核心锁定/);
    assert.match(directory('命定核心自然第六层级名录', 5), /T6: 生物10/);
    const queryOnly = buildCreaturePrompt(null, pair, { query: all });
    assert.ok(queryOnly.includes(all));
    assert.doesNotMatch(queryOnly, /远景掠影|近距遭遇|【后台建模参考】/);
  });
}

module.exports = { register, readCreatureFixture };

if (require.main === module) {
  const { test } = require('node:test');
  register(test, require('node:assert/strict'));
}
