const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHostReaders } = require('../src/hostResolver');
const { createChatVarVault } = require('../src/storageAdapter');
const { scanActiveWorldbooks } = require('../src/loreScanner');

function clone(value) { return structuredClone(value); }

function sixHundredHost() {
  const chat = Array.from({ length: 600 }, (_, id) => ({
    message_id: id,
    role: id % 2 ? 'assistant' : 'user',
    is_user: id % 2 === 0,
    message: id % 2 ? `<gametxt>第 ${id} 楼。</gametxt>` : `玩家在第 ${id} 楼继续前进。`
  }));
  const calls = [];
  const vars = { astaria_weather_seed: 'perf', astaria_weather_history: [] };
  return {
    calls, vars,
    host: {
      getLastMessageId: () => 599,
      getChatMessages(range) {
        calls.push(String(range));
        const m = /^(-?\d+)(?:-(-?\d+))?$/.exec(String(range));
        if (!m) return [];
        const start = Math.max(0, Number(m[1]));
        const end = Math.min(599, Number(m[2] ?? m[1]));
        return clone(chat.slice(start, end + 1));
      },
      getVariables: options => options?.type === 'chat' ? clone(vars) : {},
      insertOrAssignVariables: patch => Object.assign(vars, clone(patch)),
      SillyTavern: { chat }
    }
  };
}

test('600-floor reader never requests a 0..N transcript and shares bounded windows', () => {
  const fixture = sixHundredHost();
  const readers = createHostReaders(fixture.host);
  assert.equal(readers.readOpeningHint(599), null);
  const first = readers.readRecentUserMessages(599, 2);
  const afterFirst = fixture.calls.length;
  const second = readers.readRecentAssistantMessages(599, 2);
  const afterSecond = fixture.calls.length;
  const wake = readers.readWakeWindow(599, { greenLightScanFloors: 4 });
  assert.equal(first.length, 2);
  assert.equal(second.length, 2);
  assert.equal(wake.length, 4);
  assert.ok(fixture.calls.every(range => {
    const [start, end = start] = range.split('-').map(Number);
    return start >= 0 && end - start + 1 <= 24;
  }), fixture.calls.join(', '));
  assert.ok(afterFirst <= 2, `bounded recent scan used ${afterFirst} calls`);
  assert.equal(afterSecond, afterFirst, 'assistant scan reuses the same request window');
  assert.ok(fixture.calls.every(range => range !== '0-599'));
  assert.deepEqual(readers.readWakeWindow(0), []);
});

test('chat vault reuses one host baseline and preserves isolated read-after-stage views', () => {
  const vars = { astaria_weather_history: [{ msgId: 1, snapshot: { time: 1 } }], nested: { keep: true } };
  let reads = 0, writes = 0;
  const host = {
    getVariables: () => { reads++; return clone(vars); },
    insertOrAssignVariables: patch => { writes++; Object.assign(vars, clone(patch)); }
  };
  const vault = createChatVarVault(host);
  vault.run(() => {
    const first = vault.host.getVariables({ type: 'chat' });
    first.astaria_weather_history.push({ msgId: 2, snapshot: { time: 2 } });
    assert.equal(vault.host.getVariables({ type: 'chat' }).astaria_weather_history.length, 1);
    vault.host.insertOrAssignVariables({ astaria_weather_history: first.astaria_weather_history }, { type: 'chat' });
    assert.equal(vault.host.getVariables({ type: 'chat' }).astaria_weather_history.length, 2);
  });
  assert.equal(reads, 1);
  assert.equal(writes, 1);
  assert.equal(vars.astaria_weather_history.length, 2);
});

test('worldbook scan reuses unchanged parsed rows and exposes cached diagnostics', async () => {
  const rows = [{ uid: 7, comment: '[DLC][天气][缓存测试]', content: '  天象层级: 区域\n  适用大区: 诺斯加德\n  预报简介: 测试' }];
  let reads = 0;
  const host = {
    getWorldbook: async () => { reads++; return clone(rows); },
    getGlobalWorldbookNames: async () => ['测试书']
  };
  const cache = { books: new Map(), bookNames: new Set(), catalog: null };
  const first = await scanActiveWorldbooks(host, { cache });
  const second = await scanActiveWorldbooks(host, { cache });
  assert.equal(reads, 2, 'explicit scans still re-read host content');
  assert.strictEqual(second, first, 'unchanged content returns the cached catalog');
  assert.equal(cache.books.get('测试书').rows.length, 1);
});

test('worldbook scan keeps raw-entry consumers on the compiled cache fast path', async () => {
  const rows = [{ uid: 8, comment: '[DLC][天气][回调缓存测试]', content: '天象层级: 区域\n适用大区: 诺斯加德\n预报简介: 测试' }];
  let parses = 0, callbacks = 0;
  const lore = require('../src/loreScanner');
  const original = lore.parseLoreEntries;
  const host = { getWorldbook: async () => clone(rows), getGlobalWorldbookNames: async () => ['回调测试书'] };
  const cache = { books: new Map(), bookNames: new Set(), catalog: null };
  const onRawEntries = raw => { callbacks++; return original(raw); };
  const first = await lore.scanActiveWorldbooks(host, { cache }, (...args) => {
    parses++;
    return onRawEntries(...args);
  });
  const second = await lore.scanActiveWorldbooks(host, { cache }, (...args) => {
    parses++;
    return onRawEntries(...args);
  });
  assert.equal(callbacks, 2, 'raw consumers still receive cached rows for side effects');
  assert.deepEqual(second, first, 'raw consumers receive the cached compiled catalog data');
  assert.equal(parses, 2, 'the callback remains the derived-side-effect seam; scanner itself does not reparse');
});

test('closed UI tick has no hidden host cue read or modal render path', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/ui.js'), 'utf8');
  const tick = source.slice(source.indexOf('  function tick()'), source.indexOf('\n  const globalRoot', source.indexOf('  function tick()')));
  assert.match(tick, /: 'closed'/);
  assert.doesNotMatch(tick, /getNextTurnCues/);
  assert.doesNotMatch(tick, /else\s+renderCodexModal\(false\)/);
});
