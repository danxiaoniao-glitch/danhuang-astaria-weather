const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parseBookEntries, parseBookPublishSchedule, isBookPublishedToday, selectBookBinding } = require('../src/bookCatalog');
const { classifyWorldbookEntry, w3ReadDossier, expandWorldbookPackRows } = require('../src/loreScanner');
const { poolAdmMatchGeo, poolAdmParseGeo } = require('../src/poolAdmission');
const { getEffectiveGeo } = require('../src/effectiveGeo');
const { parseWorldTime, addDays } = require('../src/calendar');

const fixturePath = process.env.AW_REAL_BOOK_CATALOG || resolve(__dirname, '../../sideria_bridge_full_pack/received_files/1797230830847_[世界书]v2.1.4 (2).json');

test('新版原件 uid 6：22 本逐条逐字段匹配，15 条干净 / 6 权重 + 1 关联词恢复', {
  skip: !process.env.AW_REAL_BOOK_CATALOG && !existsSync(fixturePath) && '外部真实原件缺失；用 AW_REAL_BOOK_CATALOG 指定文件'
}, () => {
  const input = readFileSync(fixturePath, 'utf8');
  const { entries } = JSON.parse(input);
  const rows = Object.values(entries).map(row => ({ ...row, _world: '真实新版世界书' }));
  const pristine = JSON.stringify(rows);
  const books = parseBookEntries(rows);
  const packed = expandWorldbookPackRows(rows).filter(row => row._packContainerUid === 6);
  const originalBlocks = entries[6].content.split(/^=== \[DLC\]\[书籍\]\[([^\]]+)\] ===\r?\n/gmu).slice(1);
  assert.equal(books.length, 22);
  assert.equal(packed.length, 22);
  assert.equal(new Set(books.map(book => book.codexId)).size, 22);
  assert.deepEqual(books.map(book => book.id), Array.from({ length: 22 }, (_, i) => String(i + 1).padStart(3, '0')));
  assert.equal(books.filter(book => book.diagnostics.length === 0).length, 15);
  assert.deepEqual(books.flatMap(book => book.diagnostics.map(({ key }) => [book.id, key])), [
    ['013', '稀有权重'], ['014', '稀有权重'], ['015', '关联词'], ['016', '稀有权重'],
    ['018', '稀有权重'], ['020', '稀有权重'], ['021', '稀有权重']
  ]);

  for (const [i, book] of books.entries()) {
    const [name, body] = originalBlocks.slice(i * 2, i * 2 + 2);
    assert.equal(packed[i].content, body, name);
    assert.equal(w3ReadDossier(packed[i]).parent, name);
    assert.equal(classifyWorldbookEntry(packed[i]).subkind, 'book');
    const lines = body.split(/\r?\n/u);
    // Source witnesses for this fixture: compare exact author text, not just field presence.
    const field = key => (lines.find(line => line.trimStart().startsWith(`${key}:`)) ?? '').trimStart().slice(key.length + 1).trim();
    const list = key => field(key) === '无' ? [] : field(key).split('、');
    const category = field('书籍分类');
    const [macroCategory, subCategory] = category.split('-');
    const coreDefinition = field('核心定义');
    const [publicSummary, ...hidden] = coreDefinition.split('；');
    const appearance = field('外观特征');
    assert.deepEqual(
      { id: book.id, name: book.name, aliases: book.aliases, relatedTerms: book.relatedTerms, enabled: book.enabled, disabled: book.disabled,
        backstory: book.backstory, category: book.category, macroCategory: book.macroCategory, subCategory: book.subCategory,
        infoTier: book.infoTier, publishSchedule: book.publishSchedule, isPeriodical: book.isPeriodical, occultNote: book.occultNote,
        refreshMode: book.refreshMode, rarityWeight: book.rarityWeight, coreDefinition: book.coreDefinition, publicSummary: book.publicSummary,
        hiddenSummary: book.hiddenSummary, regions: book.regions, subRegions: book.subRegions, places: book.places, biomes: book.biomes,
        appearance: book.appearance, readingGain: book.readingGain, sourceWorld: book.sourceWorld, sourceType: book.sourceType, sourceUid: book.sourceUid },
      { id: field('编号'), name, aliases: list('外号'), relatedTerms: list('关联词'), enabled: true, disabled: false,
        backstory: field('背后的故事'), category, macroCategory, subCategory, infoTier: field('信息分级'),
        publishSchedule: field('更新日'), isPeriodical: subCategory === '期刊杂志', occultNote: field('性质与神秘学定性'),
        refreshMode: field('刷新模式'), rarityWeight: Number(field('稀有权重')), coreDefinition, publicSummary,
        hiddenSummary: hidden.join('；'), regions: list('出现大区'), subRegions: list('出现子区'), places: list('出现城市/区域'),
        biomes: list('出现地貌'), appearance, readingGain: field('阅读收获'), sourceWorld: '真实新版世界书', sourceType: 'packed', sourceUid: `6::${i}` }, name
    );
    const bindings = field('装帧与版本').split('｜').map(s => {
      const [version, quality] = s.slice(0, -1).split('（');
      return { name: version, quality };
    });
    assert.deepEqual(book.bindings, bindings, name);
    assert.deepEqual(book.bindingAppearances, Object.fromEntries(appearance.split('；').map(part => {
      const at = part.indexOf(': ');
      assert.ok(at > 0, name);
      return [part.slice(0, at), part.slice(at + 2)];
    })), name);
    const chapters = lines.filter(line => /^ {4}[^:]+·[^:]+: /u.test(line)).map(line => {
      const at = line.indexOf(': ');
      return { title: line.slice(4, at), text: line.slice(at + 2) };
    });
    assert.ok(chapters.length >= 2 && chapters.length <= 5, name);
    assert.deepEqual(book.chapters, chapters, name);
    assert.deepEqual(book.geoScope, poolAdmParseGeo({ '出现大区': field('出现大区'), '出现子区': field('出现子区'), '出现城市/区域': field('出现城市/区域') }, getEffectiveGeo()), name);
    assert.equal(book.admission.poolEligible, false);
    assert.equal(book.admission.onDemandEligible, true);
    assert.equal(book.admission.channel, 'impact_only');
    assert.equal(book.admission.badgeText, '按需唤醒');
    if (book.isPeriodical) assert.ok(parseBookPublishSchedule(book.publishSchedule), name);
    for (const warning of book.diagnostics) {
      assert.equal(warning.code, 'W3_BOOK_FIELD_INDENT_RECOVERED');
      assert.equal(warning.severity, 'warning');
      assert.equal(warning.actualIndent, 4);
      assert.equal(warning.expectedIndent, 2);
      assert.equal(warning.name, name);
      assert.ok(lines[warning.line - 1].startsWith(`    ${warning.key}:`));
    }
  }
  assert.equal(JSON.stringify(rows), pristine);
  assert.equal(readFileSync(fixturePath, 'utf8'), input);
});

const standalone = {
  uid: 2, comment: '作者备注', name: '[WS] [DLC][书籍][旧港印刷录]', world: '乙书',
  key: ['不能升格的原生关键词'], keysecondary: ['印刷工坊'],
  content: [
    '编号: 0009', '外号: 无', '状态: 启用', '背后的故事: “他听见钟了。”', '旧港印刷录:',
    '  书籍分类: 自然百工-工艺制造', '  信息分级: 孤本', '  装帧与版本: 档案印本（史诗）',
    '  性质与神秘学定性: 无', '  刷新模式: 仅图鉴', '  稀有权重: 0', '  关联词: 印刷工坊、装订工艺',
    '  核心定义: 可见；暗线一；暗线二。', '  出现子区: 帝国东南沿海地带', '  出现地貌: 城镇、海岸',
    '  外观特征: 封面的铭记：铅字；油墨。', '  正文章节:', '    第一章·铸字: 别漏掉: 这一半。',
    '  阅读收获: 可学装订。', '  存在影响: 已废除', '  远景钩子: 已废除', '  图鉴配图: 已废除'
  ].join('\r\n')
};

test('散装/WS、分卷、无前缀档案回退、来源隔离与入册门控', () => {
  const volume = { uid: 7, comment: '[WS] [DLC][总集][书籍]第2卷', _world: '甲书',
    content: `=== [DLC][书籍][旧港印刷录] ===\n${standalone.content.replace('状态: 启用', '状态: 停用')}` };
  assert.deepEqual(expandWorldbookPackRows([{ ...volume, content: '空卷说明，不是散装条目' }]), []);
  const [packed, loose, enabled, disabledByHost, untagged] = parseBookEntries([
    volume, standalone, { ...standalone, world: '丙书', content: standalone.content.replace('刷新模式: 仅图鉴', '刷新模式: 按需唤醒').replace('外号: 无', '外号: 印刷小册、旧港录') },
    { ...standalone, world: '丁书', enabled: false },
    { ...standalone, world: '戊书', name: '旧港印刷录', comment: '' },
    { ...standalone, name: '[DLC][材料][旧港印刷录]' }
  ]);
  assert.equal(packed.sourceType, 'packed');
  assert.equal(loose.sourceType, 'standalone');
  assert.equal(loose.sourceWorld, '乙书');
  assert.equal(loose.id, '0009');
  assert.equal(packed.id, loose.id);
  assert.notEqual(packed.codexId, loose.codexId);
  assert.equal(packed.enabled, false);
  assert.equal(packed.disabled, true);
  assert.equal(disabledByHost.disabled, true);
  assert.equal(untagged.name, loose.name);
  assert.equal(packed.admission.onDemandEligible, false);
  assert.equal(loose.admission.onDemandEligible, false);
  assert.equal(loose.admission.poolEligible, false);
  assert.equal(enabled.admission.onDemandEligible, true);
  assert.equal(enabled.admission.poolEligible, false);
  assert.deepEqual(enabled.aliases, ['印刷小册', '旧港录']);
  assert.deepEqual(loose.aliases, []);
  assert.deepEqual(loose.relatedTerms, ['印刷工坊', '装订工艺']);
  assert.equal(loose.rarityWeight, 0);
  assert.equal(loose.hiddenSummary, '暗线一；暗线二。');
  assert.deepEqual(loose.chapters, [{ title: '第一章·铸字', text: '别漏掉: 这一半。' }]);
  assert.equal(loose.occultNote, '无');
  assert.equal(loose.backstory, '“他听见钟了。”');
  assert.ok(loose.geoScope.subRegionIds.length);
  assert.equal(poolAdmMatchGeo(loose.geoScope, { subRegionId: loose.geoScope.subRegionIds[0] }), true);
  assert.equal(poolAdmMatchGeo(loose.geoScope, { subRegionId: 'unrelated' }), false);
  assert.equal(loose.imageUrl, '');
  assert.equal(loose.impactText, undefined);
  assert.equal(loose.remoteHook, undefined);
  assert.deepEqual(selectBookBinding(loose, { raw: '行商' }), { name: '档案印本', quality: '史诗', appearance: '封面的铭记：铅字；油墨。' });
  assert.equal(parseBookEntries([{ ...standalone, name: '[DLC][材料][旧港印刷录]' }]).length, 0);
});

test('未知分类组合与分级各发一条警告，保留作者原值', () => {
  const [book] = parseBookEntries([{ ...standalone, content: standalone.content
    .replace('自然百工-工艺制造', '自然百工-童话绘本').replace('信息分级: 孤本', '信息分级: 私藏') }]);
  assert.equal(book.category, '自然百工-童话绘本');
  assert.equal(book.infoTier, '私藏');
  assert.deepEqual(book.diagnostics.map(({ code, severity, key, value, line }) => ({ code, severity, key, value, line })), [
    { code: 'BOOK_UNKNOWN_CATEGORY', severity: 'warning', key: '书籍分类', value: '自然百工-童话绘本', line: 6 },
    { code: 'BOOK_UNKNOWN_INFO_TIER', severity: 'warning', key: '信息分级', value: '私藏', line: 7 }
  ]);
});

test('装帧选取支持地点对象/字符串、城市场所层级与档次回退', () => {
  const entry = parseBookEntries([{ ...standalone, content: standalone.content
    .replace('档案印本（史诗）', '馆藏印本（稀有）｜街市印本（普通）｜便携合订本（优良）')
    .replace('封面的铭记：铅字；油墨。', '馆藏印本: 丝封: 金边；街市印本: 软封；便携合订本: 硬壳') }])[0];
  assert.deepEqual(selectBookBinding(entry, '街头书摊'), { name: '街市印本', quality: '普通', appearance: '软封' });
  assert.deepEqual(selectBookBinding(entry, { raw: '城内-贵族书房' }), { name: '馆藏印本', quality: '稀有', appearance: '丝封: 金边' });
  assert.equal(selectBookBinding(entry, { raw: '修道院-酒馆' }).name, '街市印本');
  assert.equal(selectBookBinding({ ...entry, bindings: entry.bindings.slice(1) }, '学院').name, '便携合订本');
  assert.equal(selectBookBinding(entry, undefined).name, '街市印本');
  assert.equal(selectBookBinding({ bindings: [] }, '王宫'), null);
  assert.equal(entry.bindings[0].name, '馆藏印本');
});

const calendarCases = [
  ['每日清晨', 'daily', ['3月15日-清晨', '3月15日-21:00'], ['3月15日-04:59']],
  ['每周五', 'weekly', ['3月15日-星期五'], ['3月15日-星期六']],
  ['每周一、每周四', 'weekly', ['3月15日-星期一', '3月15日-星期四'], ['3月15日-星期五']],
  ['每月15日', 'monthly', ['3月15日', '4月15日'], ['3月16日']],
  ['1月1日、4月1日、7月1日、10月1日', 'dates', ['1月1日','4月1日','7月1日','10月1日'], ['1月2日','2月1日']],
  ['每年4月20日', 'yearly', ['复兴纪元488年-4月20日', '复兴纪元489年-4月20日'], ['3月20日', '4月21日']]
];
for (const [schedule, kind, positives, negatives] of calendarCases) test(`刊期: ${schedule}`, () => {
  const parsed = parseBookPublishSchedule(schedule);
  assert.equal(parsed?.kind, kind);
  for (const [dates, expected] of [[positives, true], [negatives, false]]) for (const date of dates) {
    const time = parseWorldTime(date);
    assert.ok(time, date);
    assert.equal(isBookPublishedToday(schedule, time), expected, date);
    assert.equal(isBookPublishedToday(parsed, { time }), expected, date);
  }
});

test('刊期严格拒绝无效格式，跟随 30 日历月、显式星期与待机时钟', () => {
  for (const invalid of ['', '每月31日', '每年13月1日', '每年4月0日', '1月1日、4月31日', '每周日、每周九', '每日清晨，另行通知']) {
    assert.equal(parseBookPublishSchedule(invalid), null, invalid);
    assert.equal(isBookPublishedToday(invalid, parseWorldTime('4月1日-星期日-07:30')), false, invalid);
  }
  const lastDay = parseWorldTime('12月31日-星期六-18:00');
  const nextDay = addDays(lastDay, 1);
  assert.equal(isBookPublishedToday('每月30日', lastDay), true);
  assert.equal(isBookPublishedToday('每月1日', nextDay), true);
  assert.equal(isBookPublishedToday('每周日', nextDay), true);
  assert.equal(isBookPublishedToday('每月1日', { time: nextDay, timeProvisional: true }), false);
  assert.equal(isBookPublishedToday('每日清晨', null), false);
});

test('书籍可选图鉴配图外链解析：支持四字段别名、清洗直链并过滤非法协议', () => {
  const withImg = parseBookEntries([{
    ...standalone,
    content: standalone.content.replace('装帧与版本: 档案印本（史诗）', '装帧与版本: 档案印本（史诗）\n  图鉴配图: https://i.ibb.co/demo/book-cover.png')
  }])[0];
  assert.equal(withImg.imageUrl, 'https://i.ibb.co/demo/book-cover.png');
  assert.deepEqual(withImg.imageUrls, ['https://i.ibb.co/demo/book-cover.png']);

  const withAlias = parseBookEntries([{
    ...standalone,
    content: standalone.content.replace('装帧与版本: 档案印本（史诗）', '装帧与版本: 档案印本（史诗）\n  插图: ![封面](http://cdn.example.org/cover.jpg)')
  }])[0];
  assert.equal(withAlias.imageUrl, 'http://cdn.example.org/cover.jpg');

  const withInvalid = parseBookEntries([{
    ...standalone,
    content: standalone.content.replace('装帧与版本: 档案印本（史诗）', '装帧与版本: 档案印本（史诗）\n  配图: javascript:alert(1)')
  }])[0];
  assert.equal(withInvalid.imageUrl, '');
  assert.deepEqual(withInvalid.imageUrls, []);

  const withoutImg = parseBookEntries([standalone])[0];
  assert.equal(withoutImg.imageUrl, '');
  assert.deepEqual(withoutImg.imageUrls, []);
});
