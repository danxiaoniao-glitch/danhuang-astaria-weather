const test = require('node:test');
const assert = require('node:assert/strict');
const { extractImageItems, extractImageUrls, readLoreDossier, parseLoreEntries } = require('../src/loreScanner');
const { parseBookEntries } = require('../src/bookCatalog');
const { bookPoolRenderWake, bookPoolRenderShopCatalog } = require('../src/bookPromptBuilder');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { parseCreatureEntries } = require('../src/creatures');
const { buildNearCreaturePrompt, buildCreatureBluePrompt } = require('../src/creaturePool');
const { parsePhenomenaEntries, formatPhenomenonCue } = require('../src/phenologyRuleEngine');
const { formatWeatherLoreForPrompt } = require('../src/bridge');
const { projectW3Narrative, runVirtualGreenLightTurn } = require('../src/virtualGreenLight');
const { formatLoreJournalHtml, formatLoreSections, extractLoreFragmentList } = require('../src/ui/units/loreArticleUnit');
const {
  mountAwFramelessLightbox,
  openAwImageLightbox,
  closeAwImageLightbox,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents
} = require('../src/ui/host/overlayManager');

const a = 'https://one.test/a.png';
const b = 'https://two.test/b.webp?version=2&n=4';
const c = 'https://three.test/c.webp';
const d = 'https://four.test/d.webp';
const images = [{ title: '藏图甲', url: a }, { title: '藏图乙', url: b }];
const imagesWithCaptions = [
  { title: '藏图甲', url: a, description: '晨雾散尽，山脊初现、金光微露。' },
  { title: '藏图乙', url: b, description: '入夜后魔力微粒升腾；星辉如帘。' }
];
const secret = /藏图|晨雾散尽|金光微露|魔力微粒升腾|one\.test|two\.test|three\.test|图鉴配图|插图|图片|配图/;
const block = `图鉴配图:\n    藏图甲: ${a} | 晨雾散尽，山脊初现、金光微露。\n    藏图乙：${b} | 入夜后魔力微粒升腾；星辉如帘。`;
const row = (kind, content) => ({ comment: `[DLC][${kind}][测试样本]`, content });

test('gallery: legacy bare URLs, ordered deduplication, named blocks and optional descriptions', () => {
  assert.deepEqual(extractImageItems(`配图: ${a}`), [{ title: '', url: a }]);
  assert.deepEqual(extractImageUrls(`图片: ${a} | ${b}、${a}`), [a, b]);
  assert.deepEqual(extractImageUrls(`插图: ![甲](${a})\n  <img src="${b}">`), [a, b]);
  assert.deepEqual(extractImageItems(`图鉴配图: 藏图甲|${a}、藏图乙 | ${b}`), images);
  assert.deepEqual(extractImageItems(`  图片:\r\n    - 藏图甲: ${a}\r\n\r\n    藏图乙: ${b}\r\n  景象: https://not.test/c`), images);
  assert.deepEqual(extractImageItems(`配图: 无效|javascript:alert(1)\n  失效: file:///etc\n  ${a} invalid`), []);
  assert.deepEqual(extractImageUrls(`封面: ${b}`, ['封面']), [b]);

  // Optional title + optional description (inline pipe, bare URL + description, indented sub-line, structured YAML)
  assert.deepEqual(extractImageItems(block), imagesWithCaptions);
  assert.deepEqual(
    extractImageItems(`配图: ${a} | 无标题单图仅附简短图注，包含逗号、顿号。`),
    [{ title: '', url: a, description: '无标题单图仅附简短图注，包含逗号、顿号。' }]
  );
  assert.deepEqual(
    extractImageItems(`图鉴配图:\n  - 形态一 | ${a} | 昼间舒展形态。\n  - 形态二 | ${b}`),
    [{ title: '形态一', url: a, description: '昼间舒展形态。' }, { title: '形态二', url: b }]
  );
  assert.deepEqual(
    extractImageItems(`图鉴配图:\n  晨光卷: ${a}\n    简介: 破晓第一缕天光。\n  - 标题: 星夜卷\n    链接: ${b}\n    图注: 星轨垂落夜海。`),
    [
      { title: '晨光卷', url: a, description: '破晓第一缕天光。' },
      { title: '星夜卷', url: b, description: '星轨垂落夜海。' }
    ]
  );
  assert.deepEqual(
    extractImageItems(`配图: ${a} | javascript:alert(1)`),
    [{ title: '', url: a }]
  );
});

test('gallery: all aliases, titles and descriptions remain strictly isolated from prose, VGL and prompts', () => {
  for (const alias of ['图鉴配图', '配图', '插图', '图片']) {
    const body = `景象: 留下正文。\n${alias}:\n  藏图甲: ${a} | 晨雾散尽，山脊初现。\n    简介: 金光微露。\n  景象: ${b} | 魔力微粒升腾。\n  藏图乙\n旅途钩子: 保留后文。`;
    const entry = { name: '样本', domain: 'weather', content: body };
    const card = projectW3Narrative(entry);
    assert.ok(card);
    const outputs = [
      readLoreDossier(body, 'weather', entry.name).publicBody,
      formatWeatherLoreForPrompt(entry),
      formatLoreJournalHtml(entry, 'journal'),
      formatLoreSections(body, entry.name, '', 'journal', entry),
      JSON.stringify(extractLoreFragmentList(body, entry.name, '', entry)),
      JSON.stringify(card)
    ];
    outputs.forEach(text => assert.doesNotMatch(text, secret));
    assert.match(outputs[1], /留下正文[\s\S]*保留后文/);
    const plain = projectW3Narrative({ ...entry, content: `前段。\n${alias}:\n  藏图乙 | ${b} | 晨雾散尽\n后段。` });
    assert.match(plain.appearance, /前段.*后段/);
    assert.doesNotMatch(plain.appearance, secret);
  }
});

test('gallery: six entry kinds expose optional description DTO while zero prompt builders leak titles or descriptions', () => {
  const body = `测试样本:\n  ${block}\n    外观特征: ${b}\n    编号: ${a}\n  `;
  const weather = parseLoreEntries([row('天气', body + '天象层级: 微观\n  景象: 清明。')]).all[0];
  const pheno = parsePhenomenaEntries([row('现象', body + '现象分类: 自然\n  景象: 清明。')])[0];
  const beast = parseCreatureEntries([row('魔物', body + '生物分类: 自然\n  核心定义: 轻盈。\n  外观特征: 羽白。')])[0];
  const resources = parseW3ResourceEntries(['植物', '材料'].map(kind => row(kind,
    body + `${kind}分类: 山野\n  出现大区: 全域\n  核心定义: 浅色。`)));
  const book = parseBookEntries([row('书籍', `编号: 007\n${block}\n测试样本:\n  书籍分类: 文学民俗-期刊杂志\n  信息分级: 公开\n  刷新模式: 按需唤醒\n  核心定义: 诗篇。`)])[0];

  for (const entry of [weather, pheno, beast, resources.plants[0], resources.materials[0], book]) {
    assert.deepEqual(entry.images, imagesWithCaptions);
    assert.deepEqual(entry.imageUrls, [a, b]);
    assert.equal(entry.imageUrl, a);
    const { body: eBody, fields, summary, fragments, code, content, travelerNote } = entry;
    assert.doesNotMatch(JSON.stringify({ eBody, fields, summary, fragments, code, content, travelerNote }), secret);
  }
  assert.equal(book.id, '007');
  assert.equal(book.publicSummary, '诗篇。');
  assert.doesNotMatch(formatPhenomenonCue(pheno), secret);
  assert.doesNotMatch(formatWeatherLoreForPrompt(weather), secret);

  // Verify creature near/blue prompts, VGL resource prompt, and book shop/wake prompts never leak image titles/descriptions
  const nearPrompt = buildNearCreaturePrompt(beast, { open: '《', close: '》' }, ['appearance', 'definition'], { occultEnabled: true });
  const bluePrompt = buildCreatureBluePrompt(beast, ['appearance'], { occultEnabled: true });
  const bookWake = bookPoolRenderWake({ entry: book, rank: {} }, { occultEnabled: true });
  const bookShop = bookPoolRenderShopCatalog({ items: [book], site: { gateMode: 'city' } });
  const vglTurn = runVirtualGreenLightTurn({
    catalogRows: [
      { domain: 'plant', entry: resources.plants[0] },
      { domain: 'material', entry: resources.materials[0] }
    ],
    chatText: '看看测试样本',
    occultEnabled: true
  });
  for (const promptOut of [nearPrompt, bluePrompt, bookWake, bookShop, JSON.stringify(vglTurn)]) {
    assert.doesNotMatch(String(promptOut || ''), secret);
  }
});

test('gallery: entry inline switcher replaces pill strip, guards silhouette & omits empty bare-URL placeholders', () => {
  const spec = { title: '秘密真名', maskedTitle: '??? · 未知典籍', subtitle: '文学民俗 · 公开', images: imagesWithCaptions, imageUrl: a, concealed: true };
  const hidden = renderCodexIllustrationHtml(spec);
  assert.equal((hidden.match(/<img /g) || []).length, 1);
  assert.ok(hidden.includes(`src="${a}" alt="" aria-hidden="true"`));
  assert.doesNotMatch(hidden, /秘密真名|藏图|晨雾散尽|金光微露|two\.test|aw-img-choice|data-aw-img-(gallery|caption|desc|counter|nav|index|zoom)/);
  assert.match(hidden, /data-aw-silhouette-zoom-btn="1"/);

  const peek = renderCodexIllustrationHtml({ ...spec, isPeekedImage: true });
  assert.doesNotMatch(peek, /aw-img-choice|aw-img-choices/, 'pill strip is completely removed');
  assert.match(peek, /data-aw-img-nav="prev"/);
  assert.match(peek, /data-aw-img-nav="next"/);
  assert.match(peek, /data-aw-img-counter="1"[^>]*>1 \/ 2</);
  assert.match(peek, /data-aw-img-caption="1"[^>]*>藏图甲</);
  assert.match(peek, /data-aw-img-desc="1"[^>]*>晨雾散尽，山脊初现、金光微露。</);
  assert.doesNotMatch(peek, /秘密真名/);
  assert.equal(renderCodexIllustrationHtml(spec), hidden);

  // Single image with escaped caption/desc renders no prev/next or counter
  const single = renderCodexIllustrationHtml({ images: [{ url: a, title: '<script>题注</script>', description: '<b>简介</b>' }] });
  assert.match(single, /&lt;script&gt;题注&lt;\/script&gt;/);
  assert.match(single, /&lt;b&gt;简介&lt;\/b&gt;/);
  assert.doesNotMatch(single, /<script>|<b>|data-aw-img-nav|data-aw-img-counter/);

  // Bare URL single & multi images render zero caption/description wrappers and never expose URL filenames as caption text
  const bareSingle = renderCodexIllustrationHtml({ imageUrl: a });
  assert.doesNotMatch(bareSingle, /data-aw-img-meta|data-aw-img-caption|data-aw-img-desc|data-aw-img-nav|>[^<]*a\.png/);
  const bareMulti = renderCodexIllustrationHtml({ images: [{ title: '', url: a }, { title: '', url: b }] });
  assert.match(bareMulti, /data-aw-img-nav="prev"/);
  assert.match(bareMulti, /1 \/ 2/);
  assert.doesNotMatch(bareMulti, /data-aw-img-meta|>[^<]*(?:a\.png|b\.webp)/);
});

function createMiniDomDoc() {
  const makeEl = tag => {
    const attrs = new Map();
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      innerHTML: '',
      textContent: '',
      style: {
        display: '',
        setProperty(k, v) { this[k] = v; },
        getPropertyValue(k) { return this[k] || ''; }
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'src') el.src = String(v);
      },
      getAttribute(k) {
        if (k === 'id' && el.id) return el.id;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'src') el.src = '';
      },
      children: [],
      appendChild(child) {
        child.parentElement = el;
        this.children.push(child);
        return child;
      },
      remove() {
        if (this.parentElement) {
          this.parentElement.children = this.parentElement.children.filter(x => x !== this);
        }
      },
      _controls: new Map(),
      querySelector(sel) {
        return this._controls.get(sel) || null;
      },
      querySelectorAll(sel) {
        return this._controls.get(`all:${sel}`) || [];
      }
    };
    return el;
  };
  const listeners = new Map();
  const doc = {
    head: makeEl('head'),
    body: makeEl('body'),
    documentElement: makeEl('html'),
    createElement: makeEl,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchKey(key) {
      for (const fn of [...(listeners.get('keydown') || [])]) {
        fn({ key, preventDefault() {}, stopPropagation() {} });
      }
    },
    getElementById(id) {
      const all = [...this.documentElement.children, ...this.head.children, ...this.body.children];
      return all.find(x => x.id === id) || null;
    }
  };
  return { doc, makeEl };
}

test('gallery: inline prev/next pager preserves selection across refresh and opens frameless grid & silhouette lightbox', () => {
  const { doc, makeEl } = createMiniDomDoc();
  const img = makeEl('img');
  img.setAttribute('src', a);
  const wrap = makeEl('div');
  const retry = makeEl('button');
  retry.setAttribute('data-aw-img-retry', '1');
  const prevBtn = makeEl('button');
  prevBtn.setAttribute('data-aw-img-nav', 'prev');
  const nextBtn = makeEl('button');
  nextBtn.setAttribute('data-aw-img-nav', 'next');
  const counter = makeEl('span');
  counter.textContent = '1 / 2';
  const meta = makeEl('div');
  const caption = makeEl('div');
  const desc = makeEl('div');
  const host = makeEl('span');
  const box = makeEl('div');
  box.setAttribute('data-aw-img-box', 'revealed');
  box.setAttribute('data-aw-img-active-idx', '0');
  box.ownerDocument = doc;
  const map = new Map([
    ['.aw-codex-img', img],
    ['.aw-codex-img-wrap', wrap],
    ['[data-aw-img-zoom="1"]', wrap],
    ['[data-aw-img-retry="1"]', retry],
    ['[data-aw-img-nav="prev"]', prevBtn],
    ['[data-aw-img-nav="next"]', nextBtn],
    ['[data-aw-img-counter="1"]', counter],
    ['[data-aw-img-meta="1"]', meta],
    ['[data-aw-img-caption]', caption],
    ['[data-aw-img-desc]', desc],
    ['.aw-codex-img-err-host', host]
  ]);
  box.querySelector = sel => map.get(sel) || null;

  bindCodexIllustrationEvents(box, { doc, imageUrl: a, images: imagesWithCaptions, title: '样本', subtitle: '微观' });
  nextBtn.onclick({ stopPropagation() {} });
  assert.equal(img.src, b);
  assert.equal(box.getAttribute('data-aw-img-active-idx'), '1');
  assert.equal(counter.textContent, '2 / 2');
  assert.equal(caption.textContent, '藏图乙');
  assert.equal(desc.textContent, '入夜后魔力微粒升腾；星辉如帘。');

  // Rebind simulating 850ms periodic refresh keeps active index 1
  bindCodexIllustrationEvents(box, { doc, imageUrl: a, images: imagesWithCaptions, title: '样本', subtitle: '微观' });
  img.onerror();
  retry.onclick({ stopPropagation() {} });
  assert.ok(img.src.startsWith(`${b}&_aw_retry=`));

  // Open frameless multi-image grid lightbox (no .aw-lb-card window box!)
  wrap.onclick({ stopPropagation() {} });
  const lb = doc.getElementById('__aw_lightbox__');
  assert.ok(lb && lb.style.display === 'flex');
  assert.equal(lb.getAttribute('data-aw-lb-mode'), 'grid');
  assert.doesNotMatch(lb.innerHTML, /aw-lb-card/, 'hard-boxed light beige card frame is gone');
  assert.match(lb.innerHTML, /aw-lb-grid--2/);
  assert.match(lb.innerHTML, /藏图甲[\s\S]*晨雾散尽/);
  assert.match(lb.innerHTML, /two\.test[\s\S]*藏图乙[\s\S]*魔力微粒升腾/);
  prevBtn.onclick({ stopPropagation() {} });
  assert.equal(img.src, a);
  assert.equal(counter.textContent, '1 / 2');
  closeAwImageLightbox(doc);

  // Test 4-image grid -> detail zoom mode -> ArrowRight / Escape back to grid -> Escape close
  const fourItems = [
    ...imagesWithCaptions,
    { title: '', url: c, description: '仅简介无标题第三图' },
    { title: '', url: d }
  ];
  const lb4 = openAwImageLightbox(doc, a, '四图典籍', '文学民俗 · 公开', { images: fourItems, initialIndex: 0 });
  const pick1 = makeEl('div');
  pick1.setAttribute('data-aw-lb-pick', '1');
  assert.equal(lb4.getAttribute('data-aw-lb-mode'), 'grid');
  assert.match(lb4.innerHTML, /aw-lb-grid--multi/);
  assert.match(lb4.innerHTML, /仅简介无标题第三图/);
  // Re-open directly in detail mode to verify keyboard navigation & Escape back-to-grid closed loop
  const lbDetail = openAwImageLightbox(doc, b, '四图典籍', '文学民俗 · 公开', {
    images: fourItems,
    initialIndex: 1,
    initialMode: 'detail'
  });
  assert.equal(lbDetail.getAttribute('data-aw-lb-mode'), 'detail');
  assert.match(lbDetail.innerHTML, /data-aw-lb-back="1"/);
  assert.match(lbDetail.innerHTML, /2 \/ 4/);
  doc.dispatchKey('ArrowRight');
  assert.match(lbDetail.innerHTML, /three\.test[\s\S]*仅简介无标题第三图[\s\S]*3 \/ 4/);
  doc.dispatchKey('Escape');
  assert.equal(lbDetail.getAttribute('data-aw-lb-mode'), 'grid', 'first Escape exits detail zoom back to multi-image grid');
  doc.dispatchKey('Escape');
  assert.equal(lbDetail.style.display, 'none', 'second Escape closes lightbox');

  // Uncollected silhouette zoom strictly shows 1st silhouette only and leaks nothing
  const silBox = makeEl('div');
  silBox.setAttribute('data-aw-img-box', 'silhouette');
  silBox.ownerDocument = doc;
  const silImg = makeEl('img');
  silImg.setAttribute('src', a);
  const silWrap = makeEl('div');
  const silZoom = makeEl('button');
  silZoom.setAttribute('data-aw-silhouette-zoom-btn', '1');
  const silMap = new Map([
    ['.aw-codex-img', silImg],
    ['.aw-codex-img-wrap', silWrap],
    ['[data-aw-silhouette-zoom-btn="1"]', silZoom]
  ]);
  silBox.querySelector = sel => silMap.get(sel) || null;
  let inlinePeekCount = 0;
  bindCodexIllustrationEvents(silBox, {
    doc,
    imageUrl: a,
    images: fourItems,
    title: '绝密真名',
    maskedTitle: '??? · 未知典籍 · 临时偷看原图',
    subtitle: '文学民俗 · 公开',
    concealed: true,
    onToggleImagePeek: () => { inlinePeekCount++; }
  });
  silZoom.onclick({ target: silZoom, stopPropagation() {} });
  assert.equal(inlinePeekCount, 0, 'clicking silhouette zoom icon does not flip inline color peek');
  const silLb = doc.getElementById('__aw_lightbox__');
  assert.equal(silLb.style.display, 'flex');
  assert.equal(silLb.getAttribute('data-aw-lightbox-silhouette'), '1');
  assert.equal((silLb.innerHTML.match(/<img /g) || []).length, 1);
  assert.match(silLb.innerHTML, /aw-lb-img--silhouette/);
  assert.match(silLb.innerHTML, /\?\?\? · 未知典籍[\s\S]*文学民俗 · 公开/);
  assert.doesNotMatch(silLb.innerHTML, /绝密真名|藏图|晨雾散尽|two\.test|three\.test|four\.test|共 4 幅|1 \/ 4|aw-lb-grid/);
  closeAwImageLightbox(doc);

  // Shared frameless shell mountAwFramelessLightbox coexists cleanly on the same #__aw_lightbox__ singleton
  let customClosed = 0;
  const customLb = mountAwFramelessLightbox(doc, {
    hideCloseBtn: true,
    attrs: { 'data-aw-pack-lightbox': '1', 'data-aw-lb-mode': 'packs' },
    bodyHtml: '<div class="aw-lb-pack-grid">pack-cards</div>',
    onClose: () => { customClosed++; }
  });
  assert.equal(customLb, silLb, 'reuses the exact #__aw_lightbox__ singleton');
  assert.equal(customLb.getAttribute('data-aw-pack-lightbox'), '1');
  assert.equal(customLb.getAttribute('data-aw-lightbox-silhouette'), null);
  assert.doesNotMatch(customLb.innerHTML, /data-aw-lb-close|aw-lb-topbar/, 'hideCloseBtn omits top-right close button for pack gallery');
  doc.dispatchKey('Escape');
  assert.equal(customLb.style.display, 'none');
  assert.equal(customClosed, 1);

  // Default mountAwFramelessLightbox (without hideCloseBtn) still renders top-right close button
  const defaultShellLb = mountAwFramelessLightbox(doc, {
    bodyHtml: '<div>default-shell</div>'
  });
  assert.match(defaultShellLb.innerHTML, /data-aw-lb-close="1"/);
  closeAwImageLightbox(doc);
});
