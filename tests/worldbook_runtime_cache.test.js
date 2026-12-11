const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createWeatherDomain } = require('../src/engine');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createHostReaders } = require('../src/hostResolver');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createChatVarVault } = require('../src/storageAdapter');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const worldbook = require('../worldbooks/世界的世界书.json');

const bookName = '世界的世界书';
const entryName = '流星雨';

function createFixture(t) {
  const rows = structuredClone(Object.values(worldbook.entries));
  const row = rows.find(entry => /^\[DLC\]\[总集\]\[天象\](?:第一卷)?$/.test(entry.comment));
  assert.ok(row, 'the real fixture contains the weather pack');
  assert.ok(row.content.split(/\r?\n/).includes(`=== [DLC][天气][${entryName}] ===`),
    'the weather pack contains the target card');

  let vars = {};
  let reads = 0;
  let readError;
  let parses = 0;
  let report;
  const host = {
    getLastMessageId: () => 0,
    getChatMessages: () => [{ message_id: 0, role: 'assistant', message: '序章。' }],
    getVariables: opts => opts?.type === 'message' ? {} : vars,
    insertOrAssignVariables: patch => Object.assign(vars, patch),
    getGlobalWorldbookNames: () => [bookName],
    async getWorldbook(name) {
      if (name !== bookName) return [];
      reads++;
      if (readError) throw readError;
      return structuredClone(rows);
    }
  };
  const chatVars = createChatVarVault(host);
  const weather = createWeatherDomain();
  const parseEntries = weather.worldbook.parseEntries;
  weather.worldbook.parseEntries = function (entries, options) {
    // Chat reset may parse an empty list to clear the catalog. Count book parses.
    if (entries.length > 0) parses++;
    return parseEntries.call(this, entries, options);
  };
  const domains = createDomainRegistry();
  domains.registerDomain(weather);
  const pools = createPoolCodexService(domains, { getItem: () => null, setItem() {} });
  const injection = createInjectionRegistry(domains);
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: () => 0 });
  const STATE = { creature: { entries: [] }, lastScanAt: 0, lastSnapshot: null };
  const runtime = createTurnRuntime({
    h: chatVars.host, STATE, chatVars, domains, pools, injection, coordinator,
    environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions: {},
    prefsStore: { get: () => false, snapshot: () => ({}), getWakeQuotaConfig: () => ({}) },
    readers: createHostReaders(chatVars.host),
    reportWorldbooks: details => { report = details; },
    isActive: () => true
  });
  t.after(() => runtime.releaseGeo());

  return {
    row, STATE,
    get reads() { return reads; },
    get parses() { return parses; },
    get report() { return report; },
    get summary() { return STATE.catalog?.byName?.[entryName]?.summary; },
    setReadError(error) { readError = error; },
    async sync() {
      assert.ok(await runtime.syncLatest(), 'production sync returns a snapshot');
    },
    changeChat() {
      vars = {};
      runtime.changeChat();
    }
  };
}

function assertScan(fixture, cached) {
  assert.equal(fixture.report?.status, 'completed');
  assert.equal(fixture.report.cached === true, cached);
  assert.equal(fixture.report.books.find(book => book.name === bookName)?.status, 'read');
}

test('runtime compiles a cold worldbook and reuses it after throttle expiry', async t => {
  const fixture = createFixture(t);
  await fixture.sync();
  assert.equal(fixture.reads, 1);
  assert.equal(fixture.parses, 1);
  assertScan(fixture, false);
  const originalSummary = fixture.summary;
  assert.ok(originalSummary);

  fixture.STATE.lastScanAt = 0;
  await fixture.sync();
  assert.equal(fixture.reads, 2, 'throttle expiry causes a fresh host read');
  assert.equal(fixture.parses, 1, 'identical content skips the domain parser');
  assertScan(fixture, true);
  assert.equal(fixture.summary, originalSummary);
});

test('runtime recompiles when only worldbook content changes', async t => {
  const fixture = createFixture(t);
  await fixture.sync();
  assert.equal(fixture.parses, 1);
  assert.ok(fixture.summary);

  const editedSummary = '银色流星映亮了整个山谷';
  const originalContent = fixture.row.content;
  const delimiter = `=== [DLC][天气][${entryName}] ===`;
  const start = originalContent.indexOf(delimiter) + delimiter.length;
  const next = originalContent.indexOf('\n=== ', start);
  const end = next === -1 ? originalContent.length : next;
  const block = originalContent.slice(start, end);
  const editedBlock = block.replace(/^([ \t]*景象[:：][ \t]*).+$/m, `$1${editedSummary}`);
  assert.notEqual(editedBlock, block);
  // Change only this embedded card's body, not metadata or adjacent cards.
  fixture.row.content = originalContent.slice(0, start) + editedBlock + originalContent.slice(end);
  fixture.STATE.lastScanAt = 0;
  await fixture.sync();
  assert.equal(fixture.reads, 2);
  assert.equal(fixture.parses, 2, 'editing only the content invalidates the parsed catalog');
  assertScan(fixture, false);
  assert.equal(fixture.summary, editedSummary);
});

test('runtime chat reset recompiles the same worldbook on the next unforced sync', async t => {
  const fixture = createFixture(t);
  await fixture.sync();
  assert.equal(fixture.parses, 1);
  const originalSummary = fixture.summary;
  assert.ok(originalSummary);

  fixture.changeChat();
  assert.equal(fixture.STATE.lastScanAt, 0);
  await fixture.sync();
  assert.equal(fixture.reads, 2);
  assert.equal(fixture.parses, 2, 'the new chat compiles the book even when its content is identical');
  assertScan(fixture, false);
  assert.equal(fixture.summary, originalSummary);
});

test('runtime reports a worldbook read failure and recompiles when the book returns', async t => {
  const fixture = createFixture(t);
  await fixture.sync();
  assert.equal(fixture.parses, 1);
  const originalSummary = fixture.summary;
  assert.ok(originalSummary);

  fixture.setReadError(new Error('fixture worldbook unavailable'));
  fixture.STATE.lastScanAt = 0;
  await fixture.sync();
  assert.equal(fixture.reads, 2);
  assert.equal(fixture.report?.status, 'completed');
  assert.notEqual(fixture.report.cached, true);
  const failedBook = fixture.report.books.find(book => book.name === bookName);
  assert.equal(failedBook?.status, 'read_failed');
  assert.equal(failedBook.error, 'fixture worldbook unavailable');

  const parsesBeforeRecovery = fixture.parses;
  fixture.setReadError(undefined);
  fixture.STATE.lastScanAt = 0;
  await fixture.sync();
  assert.equal(fixture.reads, 3);
  assert.equal(fixture.parses, parsesBeforeRecovery + 1);
  assertScan(fixture, false);
  assert.equal(fixture.summary, originalSummary);
});
