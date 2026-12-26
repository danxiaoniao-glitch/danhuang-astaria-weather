'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getStorageSchema, createSharedPrefsStore } = require('../src/storageAdapter');
const { renderMasterFrequency } = require('../src/ui/units/masterFrequencyUnit');
const { textFloatCardBudget } = require('../src/ui/units/textFloatDisclosureUnit');
const { bookShelfCardCoverHtml, bookShelfCardBindCovers } = require('../src/ui/units/bookShelfCardUnit');
const { createInitialUiState, PREFS_KEY, saveUiPrefs } = require('../src/ui/host/domUtils');

function fixture() {
  const prefs = createSharedPrefsStore({ getItem: () => null }, {});
  const frequency = prefs.getTriggerFrequencyConfig();
  const quota = prefs.getWakeQuotaConfig();
  return { UI: {}, prefs: prefs.snapshot(), frequency, quota, moduleState: {},
    summary: { caps: getStorageSchema('frequency').caps, passiveCooldownTurns: 2, lastEvaluation: null } };
}

test('master: all six tracks map one-to-one to schema fields and caps; material is not a random track', () => {
  const model = fixture();
  const { frequencyHtml, quotaHtml, disclosureHtml, commissionHtml } = renderMasterFrequency(model);
  const schema = getStorageSchema('frequency');
  const attrs = name => Array.from(frequencyHtml.matchAll(new RegExp(`data-aw-frequency-${name}="(.*?)"`, 'g')), m => m[1]);
  assert.deepEqual(attrs('track'), ['weather', 'phenology', 'creature', 'plant', 'book', 'greenLight']);
  assert.deepEqual(attrs('field').sort(), [...schema.fields, ...schema.extraFields].sort());
  assert.deepEqual(attrs('cap').sort(), Object.keys(schema.caps).sort());
  for (const [key, [initial, upper]] of Object.entries(schema.caps)) {
    assert.match(frequencyHtml, new RegExp(`max="${upper}"[^>]*data-aw-frequency-cap="${key}"[^>]*value="${initial}"`));
  }
  assert.equal((quotaHtml.match(/data-aw-wake-quota=/g) || []).length, 7);
  assert.match(frequencyHtml, /材料暂无随机池/);
  assert.match(frequencyHtml, /野外遭遇 待演算/);
  assert.match(disclosureHtml, /data-aw-disclosure-max="disclosureCardsMax"[^>]*value="2"/);
  assert.match(commissionHtml, /^<details [^>]*data-aw-master-card="commission"[^>]*>\s*<summary>委托辅助<\/summary>/);
  assert.doesNotMatch(commissionHtml, /\bopen\b|<input|<button|tendencies/);
  assert.ok(commissionHtml.includes('如果本轮世界书中出现了合适的角色，系统会顺带提醒 AI，可以让这位角色来发布委托。发不发、委托什么，都由剧情决定。'));
  assert.match(quotaHtml, /关键词联动/);
  assert.doesNotMatch(frequencyHtml + quotaHtml + commissionHtml, /蓝灯|绿灯/);
});

test('master: display published probabilities once, distinguish cooldown, paused channels and rich preset', () => {
  const model = fixture();
  model.snapshot = { currentRegion: { candidates: [
    { channel: 'macro', probability: 0.15 }, { channel: 'macro', probability: 0.2 }, { channel: 'local', probability: 0.04 }
  ] } };
  model.summary.lastEvaluation = { monsterGatePct: 7, monsterCooldown: true, plantChance: 0.125, phenologyChance: 0.02 };
  model.frequency = { ...model.frequency, weatherFreqMult: 1.35, greenLightFreqMult: 0 };
  model.summary.passiveCooldownTurns = null;
  const { frequencyHtml, commissionHtml } = renderMasterFrequency(model);
  assert.match(frequencyHtml, /大区 35% · 局地 4%/);
  assert.match(frequencyHtml, /step="0.05"[^>]*data-aw-frequency-field="weatherFreqMult"[^>]*value="1.35"/);
  assert.match(frequencyHtml, /野外遭遇 7%（冷却中）/);
  assert.match(frequencyHtml, /野外远景 12.5%/);
  assert.match(frequencyHtml, /本时段触发 2%/);
  assert.match(frequencyHtml, /已关闭关键词联动/);
  assert.doesNotMatch(frequencyHtml + commissionHtml, /蓝灯|绿灯|被动唤醒/);
  assert.match(commissionHtml, /提示暂停/);
  assert.match(renderMasterFrequency({ ...model, pureChassis: true }).commissionHtml, /纯底盘模式下暂停/);
});

test('one display budget per floor, independent from shared preferences and other floors', () => {
  const { prefs } = fixture();
  const counts = settings => [1, 1, 1, 1].map(textFloatCardBudget(Object.freeze(settings)));
  assert.deepEqual(counts(prefs), [1, 1, 0, 0]);
  assert.deepEqual(counts({ ...prefs, disclosureCardsMax: 1 }), [1, 0, 0, 0]);
  assert.deepEqual(counts({ ...prefs, disclosureCardsEnabled: false }), [0, 0, 0, 0]);
  const next = textFloatCardBudget(prefs);
  assert.equal(next(9), 2);
  assert.equal(next(1), 0);
  assert.equal(textFloatCardBudget({ disclosureCardsMax: 99 })(9), 6);
});

test('layout saves preserve independent display preferences after a skin switch', () => {
  const storage = new Map([[PREFS_KEY, JSON.stringify({ disclosureCardsEnabled: false, disclosureCardsMax: 1 })]]);
  const host = { localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) } };
  const UI = createInitialUiState('《》');
  UI.codexTheme = 'archive';
  saveUiPrefs(host, UI);
  const saved = JSON.parse(storage.get(PREFS_KEY));
  assert.equal(saved.codexTheme, 'archive');
  assert.equal(saved.disclosureCardsEnabled, false);
  assert.equal(saved.disclosureCardsMax, 1);
});

test('book cover uses only the projected link; cached image failures leave a neutral imprint', () => {
  const item = { name: '未授权书名', unlocked: true, image: 'https://hidden.invalid/cover' };
  for (const imageUrl of ['', 'bad', 'data:text/plain,x', 'https://hidden.invalid/"x', 'https://user@hidden.invalid/a']) {
    const html = bookShelfCardCoverHtml({ ...item, imageUrl });
    assert.match(html, /<svg/);
    assert.doesNotMatch(html, /未授权书名|hidden.invalid|<img/);
  }
  const html = bookShelfCardCoverHtml({ ...item, imageUrl: 'https://books.example/a?x=1&y=2' });
  assert.match(html, /alt=""[^>]*referrerpolicy="no-referrer"[^>]*src="https:\/\/books.example\/a\?x=1&amp;y=2"/);
  const box = new Map();
  const img = { complete: true, naturalWidth: 0, parentElement: { setAttribute: (k, v) => box.set(k, v) },
    src: 'https://books.example/a', removeAttribute(key) { delete this[key]; } };
  bookShelfCardBindCovers({ querySelectorAll: () => [img] });
  assert.equal(box.get('data-aw-cover-state'), 'error');
  assert.equal(img.src, undefined);
});
