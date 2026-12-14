'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { exportMemoDiaryText, importMemoDiaryText, upsertMemoSticker } = require('../src/memoStorage');

function memoHost() {
  const vars = {};
  return { getVariables: () => vars, insertOrAssignVariables: patch => Object.assign(vars, patch) };
}

test('diary exports plain headers and image fallback, preserving user text and sync payload', () => {
  const h = memoHost();
  const image = upsertMemoSticker(h, { kind: 'image', src: '/example.png', label: '旧照片' }).stickers[0];
  assert.equal(image.emoji, '贴图');
  const record = { note: '原笔记', pinned: true, tier: '旧闻', groupId: 'group', firstAt: '12日', region: '山地' };
  const book = { entries: { 暮雨: record }, order: ['暮雨'], groups: { group: { name: '北行' } }, stickers: [image] };
  const text = exportMemoDiaryText(book, '旅人');
  assert.doesNotMatch(text, /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B50\uFE0F]/u);
  assert.match(text, /━━ 暮雨 \[旧闻\] \[置顶\] \[分区:北行\] ━━/);
  assert.match(text, /\[贴图:旧照片\]@封壳/);
  const full = importMemoDiaryText(memoHost(), text);
  assert.equal(full.memoBook.entries.暮雨.note, '原笔记');
  assert.equal(full.memoBook.stickers[0].src, '/example.png');
  const readable = importMemoDiaryText(memoHost(), text.split('<!-- ASTARIA_DIARY_SYNC_V1:')[0]);
  assert.deepEqual(readable.memoBook.order, ['暮雨']);
  assert.equal(readable.memoBook.entries.暮雨.pinned, true);
  assert.equal(readable.memoBook.entries.暮雨.firstAt, '12日');

  const oldText = '━━ \u{1F4D6} 暮雨 [旧闻] \u2B50[置顶] \u{1F4C2}[北行] ━━\n旧笔记\n\n━━ \u{1F3A8} 手札贴纸印记（1 枚） ━━\n注意';
  const legacy = importMemoDiaryText(memoHost(), oldText);
  assert.deepEqual(legacy.memoBook.order, ['暮雨']);
  assert.equal(legacy.memoBook.entries.暮雨.note, '旧笔记');
  assert.equal(legacy.memoBook.entries.暮雨.pinned, true);
});

test('memoStorage source contains no literal colorable Emoji', () => {
  const source = readFileSync(join(__dirname, '../src/memoStorage.js'), 'utf8');
  assert.doesNotMatch(source, /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B50\uFE0F]/u);
});
