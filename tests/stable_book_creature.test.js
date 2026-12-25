const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { computeWorldWeather } = require('../src/engine');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createBookDomain, bookPoolParseReadTags, bookPoolRenderWake } = require('../src/bookPool');
const { parseCreatureEntries, parseWorldAppearAndBooksInfoTags } = require('../src/creatures');
const { createCreatureDomain, creatureSelectRemoteHook, buildCreatureNearEvent, hasCreatureApproachIntent,
  buildWorldAppearPrompt, computeCreaturePool } = require('../src/creaturePool');
const { loadCreatureJournal, replayCreatureJournal, applyDisclosureTagEvents, creatureDisclosureState } = require('../src/creatureJournal');

const creatureRow = { comment: '[DLC][魔物][暮雾狸]', content: `编号: 007
外号: 雪尾兽
暮雾狸:
  生物分类: 自然魔物-兽类
  生命层级: 第二层级
  核心定义: 小型捕食者。
  出现大区: 全大陆
  外形: 灰白色短毛。
  远景钩子: 在“phenology:012#旧潮”: 枝头略弯；风吹落叶` };
const bookRow = { comment: '[DLC][书籍][海山新卷]', content: `编号: 002
外号: 海山旧卷
海山新卷:
  书籍分类: 历史地理-地方风物
  信息分级: 公开
  刷新模式: 按需唤醒
  核心定义: 风物记；暗层内容
  阅读收获: 熟悉地形
  出现大区: 全大陆
  出现地貌: 城镇` };
const pack = { comment: '[DLC][总集]', _world: '甲卷', content: [creatureRow, bookRow]
  .map(row => `=== ${row.comment} ===\n${row.content}`).join('\n') };
const bookDomain = createBookDomain();
const bookCatalog = bookDomain.worldbook.parseEntries([pack]);
const book = bookCatalog.books[0];
const monsters = parseCreatureEntries([pack]);
const beast = monsters[0];
const withoutCode = row => ({ ...row, content: row.content.replace(/^编号: .*\n/, '') });

test('packed and loose book/creature IDs keep zeroes, aliases and unnumbered compatibility', () => {
  for (const rows of [[pack], [bookRow, creatureRow]]) {
    const [entry] = parseCreatureEntries(rows);
    const catalog = bookDomain.worldbook.parseEntries(rows);
    assert.deepEqual([entry.code, entry.stableId, entry.codexId], ['007', 'creature:007', 'creature:007']);
    assert.equal(entry.legacyW3Id, entry.w3Id);
    assert.equal(entry.fields['外形'], '灰白色短毛。');
    assert.deepEqual(entry.aliases, ['雪尾兽']);
    assert.equal(catalog.byId['002'].code, '002');
    assert.equal(catalog.byId['002'].stableId, 'book:002');
    assert.equal(catalog.byId['book:002'], catalog.byId['002']);
  }
  const loose = parseCreatureEntries([withoutCode(creatureRow)])[0];
  assert.equal(loose.stableId, loose.w3Id);
  assert.equal(loose.codexId, 'creature:暮雾狸');
  assert.match(bookDomain.worldbook.parseEntries([withoutCode(bookRow)]).books[0].id, /^book_auto_[0-9a-f]{8}$/);
});

test('legacy book keys replay to one acquisition and one read gain, preserving the short-id view', () => {
  const { initialState, journalReducer } = bookDomain.persistence;
  const oldRow = withoutCode({ ...bookRow, _world: pack._world, content: bookRow.content.replaceAll('海山新卷', '海山旧卷') });
  const oldAutoId = bookDomain.worldbook.parseEntries([oldRow]).books[0].id;
  for (const entryId of [book.name, ...book.aliases, book.legacyW3Id, book.id, book.codexId, book.stableId, oldAutoId]) {
    const event = { domain: 'book', entryId, op: 'acquire', floor: 2 };
    const before = journalReducer(initialState(), event, bookCatalog);
    const read = journalReducer(before, { ...event, entryId: book.stableId, op: 'read_gain', floor: 5 }, bookCatalog);
    const after = journalReducer(read, { ...event, floor: 7 }, bookCatalog);
    assert.deepEqual(after.seen, [book.id]);
    assert.equal(after.acquired[book.stableId], true);
    assert.equal(after.unlocked[book.id], after.unlocked[book.stableId]);
    assert.equal(after.unlocked[book.id].floor, 2);
    assert.equal(after.readApplied[book.id].floor, 5);
    assert.deepEqual(before.readApplied, {});
    const prompt = bookPoolRenderWake({ entry: book, rank: {} }, { journalState: after });
    assert.match(prompt, /已读领悟留存/);
    assert.doesNotMatch(prompt, /首次阅读收获|暗层内容|book:002/);
  }
});

test('book serialization is idempotent, prefers stable IDs and preserves unknown DLC events', () => {
  const { serializeEvents } = bookDomain.persistence;
  const events = Object.freeze([
    { domain: 'book', entryId: book.stableId, op: 'acquire', floor: 1 },
    { domain: 'book', entryId: '海山旧卷', op: 'read_gain', floor: 2 },
    { domain: 'book', entryId: 'outdated', stableId: book.stableId, op: 'read_gain', floor: 3 },
    { domain: 'book', entryId: 'missing', op: 'acquire', floor: 4 }
  ].map(Object.freeze));
  const saved = serializeEvents(events, bookCatalog);
  assert.deepEqual(saved.slice(0, 3), events.slice(0, 3).map(e => ({ ...e, stableId: 'book:002', entryId: '002' })));
  assert.equal(saved[3], events[3]);
  assert.deepEqual(serializeEvents(saved, bookCatalog), saved);
});

test('name-only reading tags accept aliases; verified book events carry stable identity through storage and rollback', () => {
  const domains = createDomainRegistry();
  domains.registerDomain(bookDomain);
  domains.ingest([pack]);
  const pools = createPoolCodexService(domains, {});
  const catalog = domains.getCatalog('book');
  const raw = '<world_book_read>《海山旧卷》</world_book_read>';
  assert.deepEqual(bookPoolParseReadTags('<world_book_read>book:002</world_book_read>', catalog), []);
  const collect = (readEligibleIds, journalState) => bookDomain.collectTurnEvents({ catalog, journalState, commitDelivery: true,
    turnCtx: { msgId: 6, isCompletedAssistant: true, latestRawAiMessage: raw },
    evalResult: { readEligibleIds, conditionalFirstGainIds: [book.stableId] } });
  assert.deepEqual(collect([]), []);
  const events = collect([book.stableId]);
  assert.deepEqual(events.map(e => [e.op, e.entryId, e.stableId]), [['acquire', '002', 'book:002'], ['read_gain', '002', 'book:002']]);
  const { patch, state } = pools.stageEvents('book', {}, events, 6);
  assert.equal(patch[bookDomain.persistence.journalKey].length, 2);
  assert.ok(patch[bookDomain.persistence.journalKey].every(e => e.stableId === book.stableId && e.entryId === book.id));
  assert.equal(state.readApplied[book.stableId].floor, 6);
  assert.deepEqual(collect([book.id], state), []);
  assert.deepEqual(pools.replay('book', pools.readJournal('book', patch, 5)), bookDomain.persistence.initialState());
});

test('legacy creature identifiers converge before near, reset and cutoff replay without mutating host events', () => {
  const legacy = Object.freeze([
    { id: 'creature:雪尾兽', op: 'worldAppear', floor: 1 },
    { id: '雪尾兽', op: 'near', floor: 2 },
    { id: beast.legacyW3Id, op: 'booksInfo', key: 'definition', floor: 3 },
    { id: beast.name, op: 'reset', floor: 4 }
  ].map(Object.freeze));
  const vars = { astaria_creature_journal: legacy };
  const saved = loadCreatureJournal(vars, 3, monsters);
  assert.deepEqual(saved.map(e => [e.op, e.id]), [['appear', 'creature:007'], ['near', 'creature:007'], ['books_info', 'creature:007']]);
  const oldSourceId = beast.legacyW3Id.replace('甲卷', '旧世界书').replace('暮雾狸', '雪尾兽');
  const fromOldSource = replayCreatureJournal([{ op: 'near', id: oldSourceId, floor: 2 }], monsters);
  assert.equal(fromOldSource.unlocked[beast.stableId].msgId, 2);
  assert.equal(legacy[0].id, 'creature:雪尾兽');
  assert.deepEqual(replayCreatureJournal(legacy.slice(0, 1), monsters).unlocked, {});
  const state = replayCreatureJournal(legacy.slice(0, 3), monsters);
  assert.deepEqual(Object.keys(state.unlocked), [beast.stableId]);
  assert.equal(state.fragmentLights[beast.stableId].encounter.definition, 3);
  assert.deepEqual(creatureDisclosureState(legacy, monsters, 1)[beast.stableId].worldAppearFloors, [1]);
  assert.equal(creatureDisclosureState(legacy, monsters, 2)[beast.stableId].imageUnmaskedFloor, 2);
  assert.deepEqual(creatureDisclosureState(legacy, monsters, 4), {});
  assert.equal(loadCreatureJournal({ astaria_creature_codex: { 'creature:雪尾兽': { msgId: 1 } } }, 1, monsters)[0].id, beast.stableId);
});

test('far and near recovery uses human names only and carries a legacy near scene forward', () => {
  const text = '<world_appear>生物|雪尾兽</world_appear><books_info>雪尾兽|外形</books_info>';
  const parsed = parseWorldAppearAndBooksInfoTags(text, monsters);
  const events = applyDisclosureTagEvents([], parsed, 3, monsters);
  assert.deepEqual(events.map(e => [e.id, e.op]), [['creature:007', 'appear'], ['creature:007', 'books_info']]);
  assert.deepEqual(parseWorldAppearAndBooksInfoTags(text.replaceAll('雪尾兽', beast.stableId), monsters), { worldAppear: [], booksInfo: [] });
  assert.equal(buildCreatureNearEvent('雪尾兽', 4, monsters).id, beast.stableId);
  assert.equal(hasCreatureApproachIntent('靠近雪尾兽', beast), true);
  assert.equal(hasCreatureApproachIntent('不要靠近雪尾兽', beast), false);
  assert.doesNotMatch(buildWorldAppearPrompt([{ entry: beast }]), /creature:007|phenology:012/);
  const poolPolicy = { enabled: true, modes: {}, mutedIds: [], global: {} };
  const turn = createCreatureDomain().evaluate({ catalog: { all: monsters }, snapshot: {}, history: [], poolPolicy,
    turnCtx: { msgId: 5 }, journalEvents: [{ op: 'near', id: 'creature:雪尾兽', floor: 4 }] });
  assert.deepEqual(turn.revealedIds, [beast.stableId]);
  assert.equal(turn.events[0].id, beast.stableId);
  const pool = computeCreaturePool(monsters, {}, { enabled: true, mutedIds: ['creature:雪尾兽'] });
  assert.equal(pool.rows[0].poolMode, 'mute');
  assert.equal(pool.rows[0].weight, 0);
});

test('renamed creature keeps the current scene, approach and soft cooldown without rolling again', () => {
  const snapshot = computeWorldWeather({ worldLocation: '无尽树海-森林', worldTime: '复兴纪元488年-04月-12日-12:00' });
  const initial = computeCreaturePool(monsters, snapshot, { enabled: true, msgId: 2 });
  const history = [{ msgId: 2, creaturePicked: ['雪尾兽'], creatureScene: { ...initial.scene, id: 'creature:雪尾兽' } }];
  const options = { enabled: true, msgId: 3, history, poolModes: { 'creature:雪尾兽': 'up' } };
  const pool = computeCreaturePool(monsters, snapshot, options);
  assert.equal(pool.resident, beast);
  assert.equal(pool.selected, null);
  assert.equal(pool.scene.id, beast.stableId);
  assert.equal(pool.rows[0].poolMode, 'up');
  assert.ok(pool.rows[0].historyMultiplier < 1);
  const muted = computeCreaturePool(monsters, snapshot, { ...options, mutedIds: [beast.legacyW3Id] });
  assert.equal(muted.resident, null);
  assert.equal(muted.passCount, 0);
  assert.equal(history[0].creatureScene.id, 'creature:雪尾兽');
});

test('an ambiguous alias cannot unlock a second creature or book; exact names win', () => {
  const other = { ...beast, name: '杉叶兽', codexId: 'creature:008', stableId: 'creature:008', code: '008' };
  assert.equal(buildCreatureNearEvent('雪尾兽', 1, [beast, other]), null);
  assert.equal(buildCreatureNearEvent('雪尾兽', 1, [beast, { ...other, name: '雪尾兽' }]).id, other.codexId);
  const secondBook = { ...book, name: '别卷', id: '003', stableId: 'book:003' };
  const tag = '<world_book_read>海山旧卷</world_book_read>';
  assert.deepEqual(bookPoolParseReadTags(tag, [book, secondBook]), []);
  assert.equal(bookPoolParseReadTags(tag, [book, { ...secondBook, name: '海山旧卷' }])[0].id, '003');
});

test('remote hook ignores #memo and preserves event priority over weather and default', () => {
  for (const token of ['012', 'phenology:012', '旧潮']) {
    const entry = { ...beast, distantHook: `在“${token}#旧备忘”: 枝头略弯；在[晴天]: 盘上高枝；风吹落叶` };
    const context = { weatherLabel: '晴天', localEventTokens: [token] };
    assert.equal(creatureSelectRemoteHook(entry, context).text, '枝头略弯');
    assert.equal(creatureSelectRemoteHook(entry, { weatherLabel: '晴天', localEventNames: ['旧备忘'] }).text, '盘上高枝');
    assert.equal(creatureSelectRemoteHook(entry, {}).text, '风吹落叶');
  }
  assert.equal(creatureSelectRemoteHook(beast, { localEventNames: ['phenology:012'] }).text, '枝头略弯');
});
