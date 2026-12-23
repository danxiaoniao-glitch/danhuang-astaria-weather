const { parseCreatureEntries, CREATURE_BASE_FRAGMENT_KEYS, extractPublicAppearance, plantRemoteKey, parseWorldAppearAndBooksInfoTags, WORLD_APPEAR_RULE_TEXT, BOOKS_INFO_RULE_TEXT, BOOKS_INFO_LOCKED_SECTION_TEXT, formatDisclosureFragmentLines, disclosureFragmentTitle } = require('../src/creatures');
const { createCreatureDomain, computeCreaturePool, buildCreaturePrompt, buildCreatureBluePrompt, appendCreatureBlueLines, buildCreatureDirectory, hasCreatureApproachIntent, buildCreatureEcologySlice, computeRegionalRumorPool, buildRegionalRumorPrompt, creatureSelectRemoteHook, buildWorldAppearPrompt, hasCreatureLockedSections, appendCreatureDisclosureRule } = require('../src/creaturePool');
const { estimateTextTokens } = require('../src/bridge');
const { CREATURE_ECOLOGY_DYNAMIC_MATRIX, CREATURE_FRAGMENT_FIELDS, SEASON_NAMES } = require('../src/catalog/creatureEcologyCatalog');
const { resolveLocation } = require('../src/regions');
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
    assert.equal(CREATURE_FRAGMENT_FIELDS.some(([key]) => key === 'period' || key === 'weight'), false, 'scheduling metadata period/weight must not enter CREATURE_FRAGMENT_FIELDS');
    const [occultEntry] = parseCreatureEntries([{
      comment: '[魔物] 霜脊白狼',
      key: ['白影假名'],
      content: `${fixture.content}\n  性质与神秘学定性: 寒潮位阶共鸣体\n  触发时段: 夜\n  稀有权重: 0.4`
    }]);
    assert.equal(occultEntry.fragments.some(f => f.key === 'period' || f.key === 'weight'), false);
    assert.equal(occultEntry.fragments.some(f => f.key === 'occultProperty'), true);
    const occultOffPrompt = buildCreaturePrompt(occultEntry, pair, { revealed: true, litKeys: occultEntry.fragments.map(f => f.key), occultEnabled: false });
    const occultOnPrompt = buildCreaturePrompt(occultEntry, pair, { revealed: true, litKeys: occultEntry.fragments.map(f => f.key), occultEnabled: true });
    assert.doesNotMatch(occultOffPrompt, /性质与神秘学定性|寒潮位阶共鸣体/);
    assert.match(occultOnPrompt, /性质与神秘学定性：寒潮位阶共鸣体/);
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
    assert.match(far, /解锁:名未\/貌未；仅远景轮廓，非已近观或收录；其余 \?\?\?，勿点破真名\/能力或触发<char_info>。/);
    assert.equal(hasCreatureApproachIntent('我前去与它互动'), true);
    assert.equal(hasCreatureApproachIntent('我不与它互动'), false);
    assert.equal(hasCreatureApproachIntent('(ooc)靠近它'), false);

    const first = buildCreaturePrompt(entry, pair, { revealed: true });
    const [front, back] = first.split('【后台建模参考】');
    assert.match(front, /\[生灵：『霜脊白狼』（近距遭遇）\]/);
    assert.match(front, /自然魔物-犬科 · 第二层级 \| 体型：肩高1.5m \| 栖息地：凛风雪原密林暗记/);
    assert.match(front, /- 外形：.*冰晶骨刺/);
    assert.match(front, /- 已明维度：无/);
    assert.match(front, /勿在正文\/<gametxt>\/面板预泄未验证项\(\?\?\?\)或照抄后台底稿；现场验证项按披露规则解锁。/);
    assert.match(front, /【前台可见事实】（已点亮可直接引用；未验证项勿预泄）/);
    assert.match(front, /- 未解锁小标题（保持 \?\?\? 勿编造；当场验证表现后按小标题报<books_info>）：核心定义 \/ 生命本质 \/ 生态与习性 \/ 驯养与用途 \/ 能力（第1项） \/ 能力（第2项） \/ 材料价值（第1项）/);
    assert.doesNotMatch(front, /定位暗记|本质暗记|习性暗记|冰脊突刺|霜脊髓|幼崽可|逐项索引/);
    assert.match(back, /- 未亮底稿：生命本质：隐性本质暗记｜核心定义：某种定位暗记｜生态与习性：此处存放隐性习性暗记｜未亮能力：\[寒息吐纳\] 呼出冻气迟缓目标 \| \[冰脊突刺\] 背刺格挡暗记/);
    assert.doesNotMatch(back, /霜脊髓|冰晶骨刺|肩高1\.5m|密林暗记/);
    assert.match(back, /^（仅首次生成<char_info>换算用；勿照抄正文\/剧透弱点）：\n按<角色生成>换算五维\/体长\/技能倾向；勿泄未亮生态。/);
    assert.equal(first.split(BOOKS_INFO_RULE_TEXT).length - 1, 1);
    const manualPrompt = buildCreaturePrompt(entry, pair, { revealed: true, litKeys: ['definition', 'ability_0'] });
    const [manual, manualBack] = manualPrompt.split('【后台建模参考】');
    assert.match(manual, /核心定义：某种定位暗记 \| 能力：\[寒息吐纳\] 呼出冻气迟缓目标/);
    assert.match(manual, /- 未解锁小标题.*外观特征 \/ 体型 \/ 出现地貌 \/ 生态与习性 \/ 驯养与用途 \/ 能力（第2项） \/ 材料价值（第1项）/);
    assert.doesNotMatch(manual, /冰脊突刺|霜脊髓|冰晶骨刺|肩高1.5m|密林暗记|逐项索引/);
    assert.doesNotMatch(manualBack, /某种定位暗记|寒息吐纳|霜脊髓/);
    assert.match(manualBack, /冰脊突刺/);
    const allModelingLit = buildCreaturePrompt(entry, pair, {
      revealed: true,
      litKeys: ['appearance', 'size', 'habitat', 'nature', 'definition', 'ecology', 'ability_0', 'ability_1']
    });
    assert.doesNotMatch(allModelingLit, /【后台建模参考】/, 'when all modeling fields are lit in front, differential modeling section must be omitted');
    const fullNear = buildCreaturePrompt(entry, pair, { revealed: true, litKeys: entry.fragments.map(f => f.key) });
    assert.doesNotMatch(fullNear, /未解锁小标题|【后台建模参考】|\[图鉴渐进披露规则\]/);
    const reset = buildCreaturePrompt(entry, pair, { revealed: true, litKeys: [] }).split('【后台建模参考】')[0];
    assert.match(reset, /体型：\?\?\? \| 栖息地：\?\?\?\n- 外形：\?\?\?/);
    assert.match(reset, /- 未解锁小标题.*外观特征 \/ 体型 \/ 出现地貌/);
    assert.doesNotMatch(reset, /冰晶骨刺|肩高1.5m|密林暗记|逐项索引/);
  });

  test('Far candidates omit only an already rendered hook, retaining standalone and plant descriptions', () => {
    const [entry] = parseCreatureEntries([fixture]);
    const hook = { text: '雪泥里一声簌响', matched: true };
    const plant = { name: '隐名植物', subkind: 'plant', id: 'test-plant', silhouette: '水边一抹野叶' };
    const options = { entry, hook, unlocked: false, nameUnlocked: true, appearanceUnlocked: false };
    const prompt = buildWorldAppearPrompt([{ ...options, hookInScene: true }, { entry: plant }]);
    assert.ok(prompt.includes(`\n自然|${entry.name}|尚未解锁|解锁:名已/貌未\n`));
    assert.ok(!prompt.includes(hook.text));
    const key = plantRemoteKey(plant);
    assert.ok(prompt.includes(`\n植物|${key}|${plant.silhouette}|尚未解锁|解锁:名未/貌未`));
    assert.match(prompt, /远植编号仅原样填入标签；正文只写远景，勿写编号或真名/);
    assert.ok(!prompt.includes(plant.name));
    assert.ok(buildWorldAppearPrompt([options]).includes(`|${hook.text}|`), 'a supplied hook alone does not imply scene rendering');
    assert.ok(buildCreaturePrompt(null, pair, { worldAppearCandidates: [options] }).includes(`|${hook.text}|`));
    assert.ok(buildWorldAppearPrompt([{ entry }]).includes(`|${entry.silhouette}|`));
    const tag = name => `<world_appear>${name}</world_appear>`;
    assert.deepEqual(parseWorldAppearAndBooksInfoTags(tag(entry.name) + tag(key), [entry, plant]).worldAppear, [entry, plant]);
    assert.match(WORLD_APPEAR_RULE_TEXT, /识别名非角色已知真名。仅场景契合且未解锁时随文写 <world_appear>名字<\/world_appear>；勿强提，未近观勿细写未知特征/);
    assert.ok(estimateTextTokens(WORLD_APPEAR_RULE_TEXT) <= 90);
  });

  test('Disclosure rules require actual locked headings, preserve the multiline protocol and never duplicate', () => {
    assert.match(BOOKS_INFO_RULE_TEXT, /本轮角色亲眼见到\/当场验证某未解锁小标题表现时，应随文声明解锁（口头提及\/耳闻不算；勿编造未知或重复已亮）：\n<books_info>\n条目名\|准确小标题\n<\/books_info>$/);
    assert.ok(estimateTextTokens(BOOKS_INFO_RULE_TEXT) <= 100);
    const fragments = [{ key: 'appearance', label: '外观特征', text: '圆叶' }, { key: 'definition', label: '核心定义', text: '隐藏设定' }];
    assert.deepEqual(formatDisclosureFragmentLines(fragments, ['appearance'], part => part.text),
      ['外观特征：圆叶', '核心定义：尚未解锁（???）']);
    for (const line of ['- 未解锁小标题（未知=???）：核心定义', '- 尚未解锁小标题（未知=???）：核心定义', `外观特征：${BOOKS_INFO_LOCKED_SECTION_TEXT}`]) {
      assert.equal(hasCreatureLockedSections(line), true);
      const prompt = appendCreatureDisclosureRule(`<creature_ecology>\n${line}\n</creature_ecology>`);
      assert.equal(prompt.includes(BOOKS_INFO_RULE_TEXT), true);
      assert.equal(appendCreatureDisclosureRule(prompt), prompt);
    }
    assert.equal(hasCreatureLockedSections(`- 传闻：未解锁小标题不是实见。\n${BOOKS_INFO_RULE_TEXT}`), false);
  });

  test('Creature blue prompts count only existing unique lit switches and fully disclose only at 100%', () => {
    const [entry] = parseCreatureEntries([fixture]);
    assert.equal(buildCreaturePrompt(null, pair), '');
    const mention = litKeys => buildCreaturePrompt(null, pair, { mentions: [{ entry, litKeys }] });
    const zero = mention([]);
    const zeroBlueOnly = appendCreatureDisclosureRule(appendCreatureBlueLines('', [buildCreatureBluePrompt(entry, [], { unlocked: false })]));
    for (const sample of [zero, zeroBlueOnly]) {
      assert.match(sample, /\[生灵：霜脊白狼（传闻局部认知）\] 解锁:名/);
      assert.match(sample, /- 公开传闻：Tier 2；某种定位暗记/);
      assert.match(sample, /- 未解锁小标题（未知=\?\?\?）：核心定义 \/ 生命本质 \/ 外观特征 \/ 体型 \/ 出现地貌 \/ 生态与习性 \/ 驯养与用途 \/ 能力（第1项） \/ 能力（第2项） \/ 材料价值（第1项）/);
      assert.ok(sample.includes(BOOKS_INFO_RULE_TEXT));
      assert.match(sample, /【图鉴解锁态】勿在正文\/<gametxt>\/面板预泄未验证项\(\?\?\?\)/);
      assert.doesNotMatch(sample, /不出<books_info>|禁报<books_info>|本质暗记|冰晶骨刺|肩高1\.5m|密林暗记|习性暗记|幼崽可|寒息吐纳|冰脊突刺|霜脊髓/);
    }
    const seven = [...CREATURE_BASE_FRAGMENT_KEYS, 'definition', 'ecology', 'taming', 'ability_0'];
    const partial = mention([...seven, 'definition', 'bogus']);
    assert.match(partial, /传闻局部认知/);
    assert.match(partial, /■ 霜脊白狼 \| 自然魔物-犬科 \| Tier 2/);
    assert.match(partial, /能力: \[寒息吐纳\] 呼出冻气迟缓目标 \| \?\?\?\(余1项\)/);
    assert.match(partial, /材料: \?\?\?\(余1种\)/);
    assert.match(partial, /\[已列外均未知\(\?\?\?\)勿编造；在场验证项按披露规则解锁\]/);
    assert.match(partial, /- 被动提及：未在场仅作谈资\/见闻，勿凭空刷出。/);
    assert.match(partial, /- 未解锁小标题（未知=\?\?\?）：生命本质 \/ 能力（第2项） \/ 材料价值（第1项）/);
    assert.doesNotMatch(partial, /叙事许可/);
    assert.doesNotMatch(partial, /已摸透|本质暗记|冰脊突刺|霜脊髓|【后台建模参考】|尚未解锁（当前图鉴未知/);
    const groupsOnlyUnknown = mention([...seven.filter(key => key !== 'ability_0'), 'nature']);
    assert.match(groupsOnlyUnknown, /- 未解锁小标题（未知=\?\?\?）：能力（第1项） \/ 能力（第2项） \/ 材料价值（第1项）/);
    const eighty = mention([...seven, 'nature']);
    assert.doesNotMatch(eighty, /已摸透|冰脊突刺|霜脊髓|尚未解锁（当前图鉴未知/);
    assert.match(eighty, /- 未解锁小标题（未知=\?\?\?）：能力（第2项） \/ 材料价值（第1项）/);
    const full = mention(entry.fragments.map(fragment => fragment.key));
    assert.match(full, /全量解析100%/);
    assert.match(full, /Tier 2 \[已摸透\]/);
    assert.match(full, /本质暗记/);
    assert.match(full, /冰脊突刺.*\n材料: \[霜脊髓\] 炼金主材暗记/);
    assert.doesNotMatch(full, /未知=|余\d|【后台建模参考】|未解锁小标题|\[图鉴渐进披露规则\]/);
    const second = { ...entry, name: '次要生物' };
    const combined = buildCreaturePrompt(entry, pair, { revealed: true, mentions: [
      { entry, litKeys: seven }, { entry: second, litKeys: seven }, { entry: second, litKeys: seven }
    ] });
    assert.doesNotMatch(combined, /霜脊白狼（传闻局部认知）/);
    assert.equal(combined.match(/次要生物（传闻局部认知）/g)?.length ?? 0, 1);
    assert.equal(combined.match(/<creature_ecology>/g).length, 1);
  });

  test('Creature ecology uses the 14-state matrix, public appearance guard, and no zero-score fallback', () => {
    const [entry] = parseCreatureEntries([fixture]);
    assert.equal(CREATURE_ECOLOGY_DYNAMIC_MATRIX.length, 14);
    const appearance = extractPublicAppearance(entry, { anonymous: false });
    assert.match(appearance, /冰晶骨刺/);
    assert.match(appearance, /肩高1\.5m/);
    assert.doesNotMatch(appearance, /定位暗记|习性暗记/);
    const anonymous = extractPublicAppearance(entry, { anonymous: true });
    assert.doesNotMatch(anonymous, /霜脊白狼|白影假名/);
    const slice = buildCreatureEcologySlice(entry, { weather: { label: '暴风雪' }, period: 'night', ecology: { safety: 20 } }, 'fixed-seed');
    assert.match(slice, /生态动态切面/);
    assert.match(slice, /可选生态池（14类）/);
    assert.match(slice, /供自由编排，勿强推事件\/遭遇\/解锁或泄密/);
    assert.doesNotMatch(slice, /本轮偏好切面：。/);
  });

  test('Valencia commissions mix all three slots without relaxing eligibility or falling back to companions and landmarks', () => {
    const site = resolveLocation('瓦伦蒂亚内城');
    const sub = ['trees_outposts', 'trees_thunder_rot', 'trees_south_coast'];
    const make = (name, id, extra = {}) => ({ name, tier: 3, codexId: name, v2GeoScope: { subRegionIds: [id] }, ...extra });
    const wild = sub.map((id, i) => make(`林兽${i}`, id));
    const local = make('城内兽', site.subRegionId);
    const draw = (entries, opts = {}) => computeRegionalRumorPool({ entries, contextText: '来一份冒险委托',
      snapshot: { location: site, time: { seasonIndex: 0 } }, ...opts });
    for (const contextText of ['委托', '悬赏', '冒险者公会', '行会', '公告栏', '布告栏', '告示板', '任务']) {
      const rows = draw(wild, { contextText });
      assert.equal(rows.length, 3);
      const prompt = buildRegionalRumorPrompt(rows);
      for (const [i, label] of ['北部', '中部', '南部与沿海'].entries()) {
        assert.ok(prompt.includes(`- 城外·无尽树海${label}｜林兽${i}｜`), prompt);
      }
    }
    const outcomes = new Set();
    for (let seed = 0; seed < 128; seed++) {
      const entries = [...wild, local];
      const rows = draw(entries, { worldSeed: seed });
      assert.deepEqual(rows, draw(entries, { worldSeed: seed }));
      assert.equal(new Set(rows.map(row => row.key)).size, 3);
      outcomes.add(rows.filter(row => !row.local).length);
    }
    assert.deepEqual([...outcomes].sort(), [2, 3]);
    const authored = { name: '手填', authoredGeo: { subRegions: ['无尽树海中部'] } };
    assert.equal(draw([authored])[0].locationTag, '城外·无尽树海中部');
    assert.equal(draw([{ ...local, v2GeoScope: { subRegionIds: [sub[2], site.subRegionId] } }])[0].locationTag, '本地');
    assert.equal(draw([{ ...wild[0], v2GeoScope: { subRegionIds: [sub[2], sub[0]], excludedSubRegionIds: [sub[2]] } }])[0].locationTag, '城外·无尽树海北部');
    const invalid = [make('伴生', site.subRegionId, { admission: { channel: 'companion' } }),
      make('休眠', sub[0], { ecologicalProfile: { dormantSeasons: [SEASON_NAMES[0]] } }), make('停用', sub[0], { disabled: true }),
      make('超阶', sub[1], { tier: 6 }), make('外省', 'trees_valencia'), make('地标', sub[0], { authoredGeo: { places: ['别处'] } }),
      { ...wild[0], v2GeoScope: { subRegionIds: sub, authoredGeo: { places: ['别处'] } } },
      { ...wild[1], v2GeoScope: { subRegionIds: sub, places: [{ term: '别处', parents: [] }] } }];
    assert.deepEqual(draw([...invalid, ...wild, local], { selected: [wild[0]], monsterEntries: [wild[1]],
      mutedIds: [wild[2].name], poolModes: { [local.name]: 'mute' } }), []);
    for (const contextText of ['酒馆闲谈', '新闻', '采药', '风闻', '出发']) {
      assert.ok(draw(wild, { contextText }).every(row => row.locationTag.startsWith('邻近·')));
    }
    const wrongRegion = { ...site, regionId: 'augustium' };
    assert.deepEqual(draw(wild, { snapshot: { location: wrongRegion } }), []);
  });

  test('Mounted worldbook: Valencia commission tags stay out of street encounters, daily rumors and other cities', () => {
    const book = require('../worldbooks/世界的世界书.json');
    const originalPack = Object.values(book.entries).some(row => row.comment === '[DLC][天气][世界天象总览] v2.1.4');
    const entries = parseCreatureEntries(book);
    const time = { seasonIndex: 0, month: 1, periodId: 'day', totalDays: 1 };
    const draw = (snapshot, contextText, worldSeed) => computeRegionalRumorPool({ entries, snapshot, contextText, worldSeed });
    for (const name of ['瓦伦蒂亚内城', '诺瓦·瓦伦蒂亚城', '瓦伦蒂亚外环']) {
      const snapshot = { location: resolveLocation(name), time };
      assert.equal(snapshot.location.subRegionId, 'trees_valencia_city');
      const outer = name.endsWith('外环');
      const encounter = computeCreaturePool(entries, snapshot, { enabled: true, msgId: 1, turnIndex: 1, history: [] });
      assert.equal(encounter.poolGateMode, outer ? 'city' : 'sanctuary');
      assert.equal(encounter.poolGatePct, outer ? 4 : 0);
      const daily = draw(snapshot, '出发。', 'daily');
      assert.equal(daily.length, 2);
      assert.ok(daily.every(row => row.local));
      const counts = new Set();
      for (let i = 0; i < 128; i++) {
        const rows = draw(snapshot, '来一份冒险委托', `guild-${i}`);
        assert.equal(rows.length, originalPack ? 1 : 3);
        assert.doesNotMatch(buildRegionalRumorPrompt(rows), /｜(?:拼接小恐龙|巡林偶|安全鼹鼠|飞雨蜂雀|滑翔鼠|冒险背包|绒球鸟·雷林的模样|林鹿|大南瓜妖|迷咪)｜/);
        for (const row of rows) {
          assert.equal(row.kind, 'monster');
          if (row.local) continue;
          assert.match(row.locationTag, /^城外·无尽树海(?:北部|中部|南部与沿海)$/);
          assert.equal(row.entry.v2GeoScope.places.length, 0);
          assert.equal(encounter.rows.find(x => x.entry === row.entry).weight, 0);
        }
        counts.add(rows.filter(row => !row.local).length);
      }
      // The original six-volume v2.1.4 pack predates the forest expansion.
      if (originalPack) assert.deepEqual([...counts], [0]);
      else assert.ok(counts.has(2) && counts.has(3));
    }
    for (const name of ['索伦蒂斯王城', '白港', '时钟塔城', '翠庭城', '帝国西南行省地区']) {
      const snapshot = { location: resolveLocation(name), time };
      assert.deepEqual(draw(snapshot, '冒险委托', 'same'), draw(snapshot, '酒馆新闻', 'same'), name);
    }
  });

  test('Regional rumor pool filters occupied/legendary entries and remote hooks select compatible branches', () => {
    const [entry] = parseCreatureEntries([fixture]);
    const rows = computeRegionalRumorPool({ entries: [entry, { ...entry, codexId: 'legend', name: '传说兽', tier: 6 }, { ...entry, codexId: 'blocked', name: '已选兽' }], selected: ['blocked'], snapshot: { location: '白港城镇' }, regionId: '', subRegionId: '', contextText: '任务背景' });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].entry.name, entry.name);
    const townRows = computeRegionalRumorPool({ entries: [entry, { ...entry, codexId: 'second', name: '第二只' }], snapshot: { location: '白港城镇' }, regionId: '', subRegionId: '', contextText: '任务背景' });
    assert.equal(townRows.length, 2);
    const compactPrompt = buildRegionalRumorPrompt(townRows, { weather: '暴风雪', period: '夜' });
    assert.equal(compactPrompt.match(/可选生态池（14类）/g)?.length ?? 0, 0);
    assert.match(compactPrompt, /天气=暴风雪，时段=夜/);
    const prompt = buildRegionalRumorPrompt(rows, { regionId: '北境', subRegionId: '雪原', location: '白港' });
    assert.match(prompt, /仅供告示\/酒桌\/委托点缀；对仅见本名录未在场项，勿编未知、勿凭名录出<world_appear>\/<books_info>/);
    assert.doesNotMatch(prompt, /寒息吐纳|冰脊突刺|霜脊髓|炼金主材暗记/);
    const hook = creatureSelectRemoteHook({ codexId: 'wolf', name: '霜脊白狼', distantHook: '在[暴风雪·带伤]: 雪线下有断续拖痕；在[风闻]: 酒桌传来低声警告；普通远影' }, { weatherLabel: '暴风雪', ecologyState: '带伤', localEventNames: [] });
    assert.equal(hook.text, '雪线下有断续拖痕');

    const realBook = readCreatureFixture().book;
    const realEntries = parseCreatureEntries(realBook).filter(item => item.category !== '事件总纲');
    const realSnapshot = { environment: { location: { regionId: 'solentis', subRegionId: 'solentis_throne', name: '野外' }, time: { totalDays: 4, period: '夜' }, weather: { label: '暴雪' } } };
    const realRows = computeRegionalRumorPool({ entries: realEntries, worldSeed: 'real-geo', snapshot: realSnapshot,
      regionId: 'solentis', subRegionId: 'solentis_throne', contextText: '新闻与采集背景' });
    assert.ok(realRows.length >= 3 && realRows.length <= 4);
    assert.ok(realRows.every(row => /^(本地|邻近·.+|.+附近)$/.test(row.locationTag)));
    assert.ok(realRows.every(row => row.appearance === row.entry.fields.核心定义 || row.appearance.length <= 80));
    const realTownRows = computeRegionalRumorPool({ entries: realEntries, worldSeed: 'real-geo', snapshot: { ...realSnapshot, environment: { ...realSnapshot.environment, location: { ...realSnapshot.environment.location, name: '索伦蒂斯王城' } } },
      regionId: 'solentis', subRegionId: 'solentis_throne', contextText: '新闻与采集背景' });
    const realPrompt = buildRegionalRumorPrompt(realTownRows, { regionId: 'solentis', subRegionId: 'solentis_throne', location: '索伦蒂斯王城', weather: '暴雪', period: '夜' });
    assert.ok(realTownRows.length >= 3 && realTownRows.length <= 4);
    assert.match(realPrompt, /仅供告示\/酒桌\/委托点缀；对仅见本名录未在场项，勿编未知、勿凭名录出<world_appear>\/<books_info>/);
    assert.doesNotMatch(realPrompt, /公会.{1,3}级|狩猎.{1,3}阶|雇主|近郊·大陆外海岸线地区与近海/);
    assert.equal(realPrompt.match(/可选生态池（14类）/g)?.length ?? 0, 0);
    assert.match(realPrompt, /索伦蒂斯王城/);
    assert.match(realPrompt, /天气=暴雪，时段=夜/);
  });

  test('Creature wake delivery keeps raw creature text separate from protocol suffix', () => {
    const { buildWorldMaterialsPrompt } = require('../src/virtualGreenLight');
    const result = buildWorldMaterialsPrompt({
      renderCreatureSlot: () => ({ text: '<creature_ecology>正文</creature_ecology>\n[自由让步]', raw: '<creature_ecology>正文</creature_ecology>' }),
      estimateTokens: text => Math.ceil(String(text || '').length / 4)
    });
    assert.equal(result.creatureTextRaw, '<creature_ecology>正文</creature_ecology>');
    assert.match(result.creatureText, /\[自由让步\]/);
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
    assert.match(sample, /^\[检索小抄·自然\(Tier 1~3抽样\) \| 仅作传闻\/目录，未知勿编\]:/);
    const names = sample.split('\n')[1].split(' / ');
    assert.ok(names.length >= 3 && names.length <= 6);
    assert.equal(new Set(names).size, names.length);
    assert.ok(names.every(name => /^生物[0-5]\(T[1-3]\)$/.test(name)));
    assert.ok(new Set(Array.from({ length: 12 }, (_, n) => directory('自然有哪些', 2, n))).size > 1);
    assert.match(directory('查询自然第４层级', 3), /生物9\(T4\)/);
    const all = directory('命定核心自然名录');
    assert.match(all, /^\[命定名录·自然\(Tier 1~3全集\) \| 仅真名与阶位\]:/);
    assert.match(all, /T1: 生物0、生物3、生物6\nT2: 生物1、生物4、生物7\nT3: 生物2、生物5/);
    assert.doesNotMatch(all, /生物8|生物9|生物10|生物11|内容禁止外泄|核心锁定/);
    const single = directory('查询自然命定核心『生物1』');
    assert.match(single, /\[核心锁定：生物1（命定生态锚点·三道锁激活）\]/);
    assert.match(single, /前台仅真名\/阶位；禁改阶位\/本质；未满足剧情前置，禁强杀、驯化或掉落核心材料/);
    assert.doesNotMatch(directory('命定核心：生物10，自然名录'), /核心锁定/);
    assert.match(directory('查询自然：『生物1』是否为命定核心'), /核心锁定：生物1/);
    assert.doesNotMatch(directory('查询自然命定核心名录，另提到『生物1』'), /核心锁定/);
    assert.doesNotMatch(directory('查询自然命定核心『生物1』和命定核心『生物2』'), /核心锁定/);
    assert.match(directory('命定核心自然第六层级名录', 5), /T6: 生物10/);
    const queryOnly = buildCreaturePrompt(null, pair, { query: all });
    assert.ok(queryOnly.includes(all));
    assert.match(queryOnly, /勿在正文\/<gametxt>\/面板预泄未验证项\(\?\?\?\)或照抄后台底稿/);
    assert.doesNotMatch(queryOnly, /远景掠影|近距遭遇|【后台建模参考】|\[图鉴渐进披露规则\]/);
  });

  test('Companion small monster stays compact on ambient turns but exposes locked books_info headings when directly mentioned by user', () => {
    const [pet] = parseCreatureEntries([{
      comment: '[魔物] 酒桶绒绒',
      content: `酒桶绒绒:
  生物分类: 魔造魔宠
  生命层级: 第一层级
  刷新模式: 伴生
  出现大区: 全大陆
  核心定义: 圆滚滚的伴生毛团暗记
  外观特征: 顶着小木塞的琥珀色绒毛团子
  体型: 体长0.3m
  生态与习性: 喜欢钻进空麦酒桶打盹暗记
  能力:
    麦香安抚: 散发微甜酒花香让人放松暗记
  材料价值: 绒绒脱落软毛: 缝制暖手袋暗记`
    }]);
    assert.equal(pet.admission.channel, 'companion');
    const domain = createCreatureDomain();
    const loc = resolveLocation('索伦蒂斯王城');
    let hitSeed = null;
    for (let i = 0; i < 64; i++) {
      const candidateSeed = `pet-hit-${i}`;
      const snap = { seed: candidateSeed, location: loc, time: { seasonIndex: 0, month: 4, periodId: 'day', totalDays: 2 }, environment: { seed: candidateSeed, location: loc, time: { seasonIndex: 0, month: 4, periodId: 'day', totalDays: 2 }, ecology: { gateMode: 'city' } } };
      const out = domain.evaluate({
        snapshot: snap,
        turnCtx: { msgId: 2, allowCollect: false, wakeConfig: {}, chat: [{ role: 'user', message: '在街上散步。' }] },
        history: [], catalog: { all: [pet] }, poolPolicy: { enabled: true, modes: {}, mutedIds: [], global: {} }, journalEvents: [], signalCtx: { occultSystemEnabled: false }
      });
      if (out.view.companion.pickedRefs.includes(pet.codexId)) {
        hitSeed = candidateSeed;
        const ambient = appendCreatureDisclosureRule(out.promptText);
        assert.match(ambient, /\[日常伴生风物 · 无害生灵\]/);
        assert.doesNotMatch(ambient, /未解锁小标题|\[图鉴渐进披露规则\]|麦香安抚|暖手袋暗记/);
        break;
      }
    }
    assert.ok(hitSeed, 'must find a deterministic seed that rolls the companion creature');
    const snap = { seed: hitSeed, location: loc, time: { seasonIndex: 0, month: 4, periodId: 'day', totalDays: 2 }, environment: { seed: hitSeed, location: loc, time: { seasonIndex: 0, month: 4, periodId: 'day', totalDays: 2 }, ecology: { gateMode: 'city' } } };
    const interacted = domain.evaluate({
      snapshot: snap,
      turnCtx: { msgId: 2, allowCollect: false, wakeConfig: {}, chat: [{ role: 'user', message: '我把酒桶绒绒抓起来揉揉它的肚皮，仔细观察它！' }] },
      history: [], catalog: { all: [pet] }, poolPolicy: { enabled: true, modes: {}, mutedIds: [], global: {} }, journalEvents: [], signalCtx: { occultSystemEnabled: false }
    });
    const directPrompt = appendCreatureDisclosureRule(interacted.promptText);
    assert.match(directPrompt, /\[日常伴生风物 · 无害生灵\]/);
    assert.match(directPrompt, /- 未解锁小标题（未知=\?\?\?；当场互动验证某项表现后报<books_info>）：核心定义 \/ 外观特征 \/ 体型 \/ 生态与习性 \/ 能力（第1项） \/ 材料价值（第1项）/);
    assert.ok(directPrompt.includes(BOOKS_INFO_RULE_TEXT));
    assert.doesNotMatch(directPrompt, /伴生毛团暗记|麦酒桶打盹暗记|麦香安抚|暖手袋暗记/);
  });
}

module.exports = { register, readCreatureFixture };

if (require.main === module) {
  const { test } = require('node:test');
  register(test, require('node:assert/strict'));
}
