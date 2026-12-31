const test = require('node:test');
const assert = require('node:assert/strict');
const { extractImageItems, extractImageUrls, readLoreDossier, parseLoreEntries } = require('../src/loreScanner');
const { parseBookEntries } = require('../src/bookCatalog');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { parseCreatureEntries } = require('../src/creatures');
const { parsePhenomenaEntries, formatPhenomenonCue } = require('../src/phenologyRuleEngine');
const { formatWeatherLoreForPrompt } = require('../src/bridge');
const { projectW3Narrative } = require('../src/virtualGreenLight');
const { formatLoreJournalHtml, formatLoreSections, extractLoreFragmentList } = require('../src/ui/units/loreArticleUnit');
const { renderCodexIllustrationHtml, bindCodexIllustrationEvents } = require('../src/ui/host/overlayManager');

const a = 'https://one.test/a.png', b = 'https://two.test/b.webp?version=2&n=4';
const images = [{ title: '藏图甲', url: a }, { title: '藏图乙', url: b }];
const secret = /藏图|one\.test|two\.test|图鉴配图|插图|图片|配图/;
const block = `图鉴配图:\n    藏图甲: ${a}\n    藏图乙：${b}`;
const row = (kind, content) => ({ comment: `[DLC][${kind}][测试样本]`, content });

test('gallery: legacy media, ordered deduplication, named blocks and compact notation', () => {
  assert.deepEqual(extractImageItems(`配图: ${a}`), [{ title: '', url: a }]);
  assert.deepEqual(extractImageUrls(`图片: ${a} | ${b}、${a}`), [a, b]);
  assert.deepEqual(extractImageUrls(`插图: ![甲](${a})\n  <img src="${b}">`), [a, b]);
  assert.deepEqual(extractImageItems(`图鉴配图: 藏图甲|${a}、藏图乙 | ${b}`), images);
  assert.deepEqual(extractImageItems(`  图片:\r\n    - 藏图甲: ${a}\r\n\r\n    藏图乙: ${b}\r\n  景象: https://not.test/c`), images);
  assert.deepEqual(extractImageItems(`配图: 无效|javascript:alert(1)\n  失效: file:///etc\n  ${a} invalid`), []);
  assert.deepEqual(extractImageUrls(`封面: ${b}`, ['封面']), [b]);
});

test('gallery: all aliases and their children are private even in fallback prose and VGL', () => {
  for (const alias of ['图鉴配图', '配图', '插图', '图片']) {
    const body = `景象: 留下正文。\n${alias}:\n  藏图甲:\n    ${a}\n  景象: ${b}\n  藏图乙\n旅途钩子: 保留后文。`;
    const entry = { name: '样本', domain: 'weather', content: body };
    const card = projectW3Narrative(entry);
    assert.ok(card);
    const outputs = [readLoreDossier(body, 'weather', entry.name).publicBody,
      formatWeatherLoreForPrompt(entry), formatLoreJournalHtml(entry, 'journal'),
      formatLoreSections(body, entry.name, '', 'journal', entry),
      JSON.stringify(extractLoreFragmentList(body, entry.name, '', entry)), JSON.stringify(card)];
    outputs.forEach(text => assert.doesNotMatch(text, secret));
    assert.match(outputs[1], /留下正文[\s\S]*保留后文/);
    const plain = projectW3Narrative({ ...entry, content: `前段。\n${alias}:\n  藏图乙\n  ${b}\n后段。` });
    assert.match(plain.appearance, /前段.*后段/);
    assert.doesNotMatch(plain.appearance, secret);
  }
});

test('gallery: six entry kinds expose the same DTO, never interpreting image names as fields', () => {
  const body = `测试样本:\n  ${block}\n    外观特征: ${b}\n    编号: ${a}\n  `;
  const weather = parseLoreEntries([row('天气', body + '天象层级: 微观\n  景象: 清明。')]).all[0];
  const pheno = parsePhenomenaEntries([row('现象', body + '现象分类: 自然\n  景象: 清明。')])[0];
  const beast = parseCreatureEntries([row('魔物', body + '生物分类: 自然\n  核心定义: 轻盈。')])[0];
  const resources = parseW3ResourceEntries(['植物', '材料'].map(kind => row(kind,
    body + `${kind}分类: 山野\n  出现大区: 全域\n  核心定义: 浅色。`)));
  const book = parseBookEntries([row('书籍', `编号: 007\n${block}\n测试样本:\n  书籍分类: 文学民俗-期刊杂志\n  信息分级: 公开\n  核心定义: 诗篇。`)])[0];
  for (const entry of [weather, pheno, beast, resources.plants[0], resources.materials[0], book]) {
    assert.deepEqual(entry.images, images);
    assert.deepEqual(entry.imageUrls, [a, b]);
    assert.equal(entry.imageUrl, a);
    const { body, fields, summary, fragments, code, content, travelerNote } = entry;
    assert.doesNotMatch(JSON.stringify({ body, fields, summary, fragments, code, content, travelerNote }), secret);
  }
  assert.equal(book.id, '007');
  assert.equal(book.publicSummary, '诗篇。');
  assert.doesNotMatch(formatPhenomenonCue(pheno), secret);
  assert.doesNotMatch(formatWeatherLoreForPrompt(weather), secret);
});

test('gallery: first-only silhouette, escaped microcaption and reversible color controls', () => {
  const spec = { title: '秘密真名', images, imageUrl: a, concealed: true };
  const hidden = renderCodexIllustrationHtml(spec);
  assert.equal((hidden.match(/<img /g) || []).length, 1);
  assert.ok(hidden.includes(`src="${a}" alt="" aria-hidden="true"`));
  assert.doesNotMatch(hidden, /秘密真名|藏图|two\.test|data-aw-img-(gallery|caption|index|zoom)/);
  const peek = renderCodexIllustrationHtml({ ...spec, isPeekedImage: true });
  assert.match(peek, /data-aw-img-index="1"/);
  assert.match(peek, /data-aw-img-caption="1"[^>]*>藏图甲/);
  assert.doesNotMatch(peek, /秘密真名/);
  assert.equal(renderCodexIllustrationHtml(spec), hidden);
  const single = renderCodexIllustrationHtml({ images: [{ url: a, title: '<script>题注</script>' }] });
  assert.match(single, /&lt;script&gt;/);
  assert.doesNotMatch(single, /<script>|data-aw-img-index/);
  assert.doesNotMatch(renderCodexIllustrationHtml({ imageUrl: a }), /aw-img-gallery/);
});

test('gallery: selection updates the same image, retry target, caption and lightbox', () => {
  const node = () => ({ style: {}, setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; },
    removeAttribute(k) { delete this[k]; }, querySelector() { return null; } });
  const img = node(), wrap = node(), retry = node(), caption = node(), buttons = [node(), node()];
  let lightbox;
  const doc = { createElement: node, body: { appendChild(el) { if (el.id === '__aw_lightbox__') lightbox = el; } } };
  const elements = { '.aw-codex-img': img, '.aw-codex-img-wrap': wrap, '[data-aw-img-zoom="1"]': wrap,
    '[data-aw-img-retry="1"]': retry, '[data-aw-img-caption]': caption };
  const box = { ...node(), 'data-aw-img-box': 'revealed', querySelector: key => elements[key], querySelectorAll: () => buttons };
  bindCodexIllustrationEvents(box, { doc, imageUrl: a, images, title: '样本' });
  buttons[1].onclick();
  assert.equal(img.src, b);
  assert.equal(buttons[1]['aria-pressed'], 'true');
  assert.equal(caption.textContent, '藏图乙');
  bindCodexIllustrationEvents(box, { doc, imageUrl: a, images, title: '样本' });
  img.onerror();
  retry.onclick();
  assert.ok(img.src.startsWith(`${b}&_aw_retry=`));
  wrap.onclick();
  assert.match(lightbox.innerHTML, /two\.test[\s\S]*藏图乙/);
  buttons[0].onclick();
  assert.equal(img.src, a);
  assert.equal(caption.textContent, '藏图甲');
});
