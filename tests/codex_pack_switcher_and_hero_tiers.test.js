const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { readWorldPackRegistry } = require('../src/worldPackConfig');
const { getAwCodexPackHeroCss } = require('../src/ui/styles/codexPackHeroStyles');
const { closeAwImageLightbox } = require('../src/ui/host/overlayManager');
const {
  CODEX_PACK_NATIVE_WORLD_V1_SVG,
  CODEX_PACK_DEFAULT_EXT_SVG,
  resolveWorldPackFallbackEmblemSrc,
  resolveWorldPackCoverOrEmblemSrc
} = require('../src/ui/units/codexPackEmblemsUnit');
const {
  formatCodexSectionTitle,
  resolveEntryPackId,
  filterEntriesByActivePack,
  filterVisiblePagesForActivePack,
  renderCodexBrandBreadcrumbHtml,
  openCodexWorldPackLightbox,
  switchActiveWorldPack,
  resolveActiveCodexSkin,
  renderMasterWorldPacksHtml,
  renderMasterSkinRowHtml
} = require('../src/ui/units/codexPackSwitcherUnit');
const {
  CODEX_PACK_HERO_SEEN_KEY,
  CODEX_DOMAIN_HERO_SEEN_KEY,
  resolveActiveHeroDomainKey,
  dismissActiveCodexHero,
  renderCodexHero
} = require('../src/ui/units/codexHeroUnit');
const {
  codexTriggerGuideBuildSpec,
  renderCodexTriggerGuideHtml
} = require('../src/ui/units/codexTriggerGuideUnit');
const { awLoreManifestView } = require('../src/ui/units/loreDomainCacheUnit');
const { resolveCustomManifestLayout } = require('../src/ui/units/loreArticleUnit');

function createTinyElement(tag, ownerDoc) {
  const attrs = new Map();
  const children = [];
  const classSet = new Set();
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    ownerDocument: ownerDoc,
    parentElement: null,
    style: {
      display: '',
      opacity: '',
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; },
      getPropertyValue(k) { return this[k] || ''; },
      getPropertyPriority() { return ''; }
    },
    children,
    get firstChild() { return children[0] || null; },
    get firstElementChild() { return children[0] || null; },
    classList: {
      add(c) { classSet.add(c); },
      remove(c) { classSet.delete(c); },
      contains(c) { return classSet.has(c); },
      toggle(c, on) { if (on) classSet.add(c); else classSet.delete(c); }
    },
    set className(v) {
      classSet.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
    },
    get className() { return [...classSet].join(' '); },
    _html: '',
    _stubs: null,
    set innerHTML(v) {
      this._html = String(v || '');
      this._stubs = null;
      if (!v) children.length = 0;
    },
    get innerHTML() {
      return this._html + children.map(c => c.outerHTML).join('');
    },
    get outerHTML() {
      const attrStr = [...attrs.entries()].map(([k, v]) => ` ${k}="${v}"`).join('');
      return `<${tag}${attrStr}>${this.innerHTML}</${tag}>`;
    },
    get textContent() {
      return this.innerHTML.replace(/<[^>]+>/g, '');
    },
    set textContent(v) {
      this._html = String(v || '');
      this._stubs = null;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'id') el.id = String(v);
      if (k === 'class') this.className = v;
    },
    getAttribute(k) {
      if (k === 'id' && el.id) return el.id;
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'id') el.id = '';
    },
    addEventListener() {},
    removeEventListener() {},
    appendChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      child.parentElement = el;
      children.push(child);
      return child;
    },
    prepend(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      child.parentElement = el;
      children.unshift(child);
      return child;
    },
    remove() {
      if (!el.parentElement) return;
      const idx = el.parentElement.children.indexOf(el);
      if (idx >= 0) el.parentElement.children.splice(idx, 1);
      el.parentElement = null;
    },
    querySelector(sel) {
      for (const ch of children) {
        if (sel === '[data-aw-codex-hero]' && ch.getAttribute('data-aw-codex-hero')) return ch;
        if (sel === '[data-aw-codex-hero-medium]' && ch.getAttribute('data-aw-codex-hero-medium')) return ch;
        if (sel === '[data-aw-codex-hero-small]' && ch.getAttribute('data-aw-codex-hero-small')) return ch;
        if (sel === '.aw-book-spread' && ch.classList.contains('aw-book-spread')) return ch;
        if (sel === '.aw-codex-reader' && ch.classList.contains('aw-codex-reader')) return ch;
        const found = ch.querySelector?.(sel);
        if (found) return found;
      }
      const stubMap = (this._stubs ||= new Map());
      for (const key of [
        '[data-aw-codex-hero-next]',
        '[data-aw-hero-medium-ack]',
        '[data-aw-hero-medium-close]',
        '[data-aw-hero-small-close]',
        '[data-aw-lb-close="1"]'
      ]) {
        const token = key.replace(/^\[|\]$/g, '').split('=')[0];
        if (sel === key && this._html.includes(token)) {
          if (!stubMap.has(key)) stubMap.set(key, { onclick: null, removeAttribute() {}, setAttribute() {} });
          return stubMap.get(key);
        }
      }
      return null;
    },
    querySelectorAll(sel) {
      const stubMap = (this._stubs ||= new Map());
      if (sel === '[data-aw-pack-pick]') {
        if (!stubMap.has(sel)) {
          const cards = [...this._html.matchAll(/data-aw-pack-pick="([^"]+)"/g)].map(([, pid]) => ({
            onclick: null,
            getAttribute: k => (k === 'data-aw-pack-pick' ? pid : null)
          }));
          stubMap.set(sel, cards);
        }
        return stubMap.get(sel);
      }
      if (sel === '.aw-lb-pack-badge') {
        if (!stubMap.has(sel)) {
          const imgs = [...this._html.matchAll(/class="aw-lb-pack-badge"\s+src="([^"]+)"\s+data-aw-pack-fallback="([^"]+)"/g)].map(([, src, fb]) => ({
            src,
            onerror: null,
            setAttribute(k, v) { if (k === 'src') this.src = v; },
            getAttribute: k => (k === 'data-aw-pack-fallback' ? fb : null)
          }));
          stubMap.set(sel, imgs);
        }
        return stubMap.get(sel);
      }
      return [];
    }
  };
  return el;
}

function createTinyDoc(storage) {
  const keyListeners = new Set();
  const doc = {
    defaultView: { localStorage: storage },
    head: null,
    body: null,
    documentElement: null,
    createElement: tag => createTinyElement(tag, doc),
    addEventListener(type, fn) { if (type === 'keydown') keyListeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'keydown') keyListeners.delete(fn); },
    dispatchKey(key) {
      for (const fn of [...keyListeners]) {
        fn({ key, preventDefault() {}, stopPropagation() {} });
      }
    },
    getElementById(id) {
      const roots = [doc.documentElement, doc.head, doc.body].filter(Boolean);
      for (const r of roots) {
        if (r.id === id) return r;
        const found = r.children.find(ch => ch.id === id);
        if (found) return found;
      }
      return null;
    }
  };
  doc.documentElement = createTinyElement('html', doc);
  doc.head = createTinyElement('head', doc);
  doc.body = createTinyElement('body', doc);
  return doc;
}

function createMemoryStorage() {
  const bag = new Map();
  return {
    getItem: k => (bag.has(k) ? bag.get(k) : null),
    setItem: (k, v) => bag.set(k, String(v))
  };
}

test('low-intrusive pack switcher reuses frameless #__aw_lightbox__ without outer card box or close button, assigns v1.svg exclusively to native World, and links 3rd-level titles', () => {
  // Verify canonical native World v1.svg SHA-256 and neutral extension fallback SVG
  assert.equal(Buffer.byteLength(CODEX_PACK_NATIVE_WORLD_V1_SVG, 'utf8'), 11288);
  const sha = crypto.createHash('sha256').update(Buffer.from(CODEX_PACK_NATIVE_WORLD_V1_SVG, 'utf8')).digest('hex');
  assert.equal(sha, '26619a652efe4680b23769dd5799671d0c5d92cf26139aaa2fe7915395f5064d');
  assert.match(CODEX_PACK_DEFAULT_EXT_SVG, /#171C24/);

  // Verify 3rd-level section title suffix deduplication
  assert.equal(formatCodexSectionTitle('地理'), '地理图鉴');
  assert.equal(formatCodexSectionTitle('白砂奇物'), '白砂奇物图鉴');
  assert.equal(formatCodexSectionTitle('天象图鉴'), '天象图鉴');
  assert.equal(formatCodexSectionTitle('白砂教区志'), '白砂教区志');
  assert.equal(formatCodexSectionTitle('北境群像录'), '北境群像录');

  const singleHtml = renderCodexBrandBreadcrumbHtml({ UI: { activePackId: 'world' }, opts: {} });
  assert.equal(singleHtml, '阿斯塔利亚 · 世界');

  const { registry } = readWorldPackRegistry([
    { uid: 1, _world: '主世界', comment: '[DLC][天气][世界天象总览] v2.2.6', content: '版本: 2.2.6' },
    { uid: 2, _world: '白砂扩展', disable: true, comment: '[世界拓展-白砂教区-扉页]', content: '<%#\n包ID: white_sand\n包简介: 灰灯圣堂与盐原纪事\n主题预设: 暗红深渊\n开屏: 白砂晚钟\n  扉页样式: 中\n%>' },
    { uid: 3, _world: '白砂扩展', comment: '[世界拓展-白砂教区-生物][红雾魔狼]', content: '生命层级: 2' },
    { uid: 4, _world: '命定世界设定集', disable: true, comment: '[世界拓展-命定之诗-地理][棱镜圣城]', content: '<%#\n所属大区: 中央圣域\n风貌: 七曜圣咏之都。\n%>' }
  ], new Map());

  assert.equal(resolveEntryPackId({ name: '红雾魔狼', packLabel: '白砂教区' }, registry), 'white_sand');
  const nativeWorldPack = registry.packs.find(p => p.isNative);
  assert.ok(nativeWorldPack);
  const nativeWorldEmblem = resolveWorldPackCoverOrEmblemSrc(nativeWorldPack);
  assert.ok(nativeWorldEmblem.startsWith('data:image/svg+xml;utf8,') && nativeWorldEmblem.includes('dp1_starSun'), 'native World pack exclusively uses v1.svg');

  const destinedPack = registry.packs.find(p => p.label === '命定之诗');
  const whiteSandPack = registry.packs.find(p => p.id === 'white_sand');
  assert.ok(destinedPack && whiteSandPack);
  const destinedEmblem = resolveWorldPackCoverOrEmblemSrc(destinedPack);
  assert.ok(destinedEmblem.startsWith('data:image/svg+xml;utf8,') && !destinedEmblem.includes('dp1_starSun'), 'Destined Poem must NOT use native v1.svg');
  assert.ok(destinedEmblem.includes('%231F2631'), 'Destined Poem uses neutral extension fallback emblem');
  assert.equal(destinedEmblem, resolveWorldPackFallbackEmblemSrc(whiteSandPack));
  assert.equal(
    resolveWorldPackCoverOrEmblemSrc({ ...destinedPack, coverUrl: 'https://img.example.com/custom.webp' }),
    'https://img.example.com/custom.webp'
  );
  assert.equal(resolveWorldPackFallbackEmblemSrc(destinedPack), destinedEmblem);

  const storage = createMemoryStorage();
  const doc = createTinyDoc(storage);
  const modal = createTinyElement('div', doc);
  modal.id = '__aw_codex_modal__';
  doc.body.appendChild(modal);

  let renderCount = 0;
  const ctx = {
    host: { localStorage: storage },
    UI: { doc, codexModal: modal, activePackId: 'world', codexPackMenuOpen: false, codexSkinPref: 'follow_pack', codexDomain: 'creature', creatureCodex: { subkind: 'plant' } },
    opts: { api: { codex: { getWorldPacks: () => registry } } },
    renderCodexModal: () => { renderCount++; }
  };
  assert.equal(resolveActiveHeroDomainKey(ctx, registry.packs[0]), 'creature:plant');

  const multiHtml = renderCodexBrandBreadcrumbHtml(ctx);
  assert.match(multiHtml, /data-aw-pack-switch-btn="1"/);
  assert.match(multiHtml, /data-aw-ui-icon="chevron_down"/);
  assert.doesNotMatch(multiHtml, /aw-pack-popover/, 'header dropdown popover is completely retired');

  // Open frameless #__aw_lightbox__ pack gallery
  const lb = openCodexWorldPackLightbox(ctx, { doc, themeSourceEl: modal });
  assert.ok(lb && lb.id === '__aw_lightbox__' && lb.style.display === 'flex');
  assert.equal(lb.getAttribute('data-aw-pack-lightbox'), '1');
  assert.equal(lb.getAttribute('data-aw-lb-mode'), 'packs');
  assert.equal(ctx.UI.codexPackMenuOpen, true);
  assert.match(lb.innerHTML, /aw-lb-pack-grid/);
  assert.match(lb.innerHTML, /命定之诗/);
  assert.match(lb.innerHTML, /dp1_starSun/, 'native World pack card embeds v1.svg data URI emblem');
  assert.doesNotMatch(lb.innerHTML, /data-aw-lb-close|aw-lb-topbar|关闭 ×/, 'pack gallery omits top-right close button');
  assert.match(lb.innerHTML, /阿斯塔利亚 · 世界包[\s\S]*当前：世界[\s\S]*共 3 卷/);
  assert.doesNotMatch(lb.innerHTML, /点击卡片直接切换/);

  const lbStyle = doc.getElementById('__aw_lightbox_css__');
  assert.ok(lbStyle);
  assert.equal(lbStyle.getAttribute('data-aw-lb-style-ver'), 'frameless-gallery-v4');
  const packCardCss = lbStyle.textContent.slice(
    lbStyle.textContent.indexOf('#__aw_lightbox__ .aw-lb-pack-card {'),
    lbStyle.textContent.indexOf('#__aw_lightbox__ .aw-lb-pack-badge-wrap,')
  );
  assert.match(packCardCss, /background:\s*transparent/);
  assert.match(packCardCss, /border:\s*none/);
  assert.match(packCardCss, /box-shadow:\s*none/);

  // Escape closes pack lightbox immediately
  doc.dispatchKey('Escape');
  assert.equal(lb.style.display, 'none');
  assert.equal(ctx.UI.codexPackMenuOpen, false);

  // Backdrop click closes pack lightbox immediately
  const lbBackdrop = openCodexWorldPackLightbox(ctx, { doc, themeSourceEl: modal });
  lbBackdrop.onclick({ target: lbBackdrop, stopPropagation() {} });
  assert.equal(lbBackdrop.style.display, 'none');
  assert.equal(ctx.UI.codexPackMenuOpen, false);

  // Reopen and click Destined Poem pack card -> switches active pack and closes #__aw_lightbox__
  const lb2 = openCodexWorldPackLightbox(ctx, { doc, themeSourceEl: modal });
  const cards = lb2.querySelectorAll('[data-aw-pack-pick]');
  const dpCard = cards.find(c => c.getAttribute('data-aw-pack-pick') === destinedPack.id);
  assert.ok(dpCard);
  dpCard.onclick({ stopPropagation() {} });
  assert.equal(lb2.style.display, 'none');
  assert.equal(ctx.UI.activePackId, destinedPack.id);
  assert.equal(ctx.UI.codexPackMenuOpen, false);
  assert.ok(renderCount >= 1);
  closeAwImageLightbox(doc);

  const packCss = getAwCodexPackHeroCss();
  assert.doesNotMatch(packCss, /\.aw-pack-popover|\.aw-cx-merge-pill|\.aw-hero-close-btn/);
  const btnRule = packCss.slice(packCss.indexOf('.aw-pack-switch-btn'), packCss.indexOf('.aw-pack-switch-dot'));
  assert.match(btnRule, /background:\s*transparent/);
  assert.doesNotMatch(btnRule, /#00|#1d4ed8|#2563eb|#3b82f6|rgb\(0,\s*1|blue/i);

  const docsArch = fs.readFileSync(path.join(__dirname, '../docs/FRONTEND_ARCHITECTURE.md'), 'utf8');
  assert.doesNotMatch(docsArch, /蓝框/);
});

test('5-domain pack isolation, retired merge UI capsule, ear-tab filtering, and follow_pack skin switching', () => {
  const { registry } = readWorldPackRegistry([
    { uid: 1, _world: '主世界', comment: '[DLC][天气][世界天象总览] v2.2.6', content: '版本: 2.2.6' },
    { uid: 2, _world: '白砂扩展', disable: true, comment: '[世界拓展-白砂教区-扉页]', content: '<%#\n包ID: white_sand\n主题预设: 暗红深渊\n%>' },
    { uid: 3, _world: '白砂扩展', comment: '[世界拓展-白砂教区-生物][红雾魔狼]', content: '生命层级: 2' }
  ], new Map());

  const entries = [
    { name: '苔原巨熊', sourceWorld: '主世界' },
    { name: '红雾魔狼', sourceWorld: '白砂扩展', packLabel: '白砂教区' }
  ];
  const ctx = {
    UI: { activePackId: 'world', codexMergePacks: false, codexDomain: 'weather', codexSkinPref: 'follow_pack' },
    opts: { api: { codex: { getWorldPacks: () => registry } } }
  };

  const isolated = filterEntriesByActivePack(entries, 'creature', ctx);
  assert.deepEqual(isolated.entries.map(e => e.name), ['苔原巨熊']);
  assert.equal(isolated.showMergeToggle, false, 'redundant 含拓展 UI capsule toggle is retired');

  ctx.UI.codexMergePacks = true;
  const merged = filterEntriesByActivePack(entries, 'creature', ctx);
  assert.deepEqual(merged.entries.map(e => e.name), ['苔原巨熊', '红雾魔狼']);

  const noExt = filterEntriesByActivePack([{ name: '晴空', sourceWorld: '主世界' }], 'weather', ctx);
  assert.equal(noExt.showMergeToggle, false);

  ctx.UI.activePackId = 'white_sand';
  const allTabs = [
    { id: 'weather', label: '天象' },
    { id: 'creature', label: '生物' },
    { id: 'book', label: '书籍' },
    { id: 'master', label: '总控', alignEnd: true }
  ];
  const visTabs = filterVisiblePagesForActivePack(allTabs, ctx);
  assert.deepEqual(visTabs.map(p => p.id), ['creature', 'master']);

  const subPackFiltered = filterEntriesByActivePack(entries, 'creature', ctx);
  assert.deepEqual(subPackFiltered.entries.map(e => e.name), ['红雾魔狼']);
  assert.equal(subPackFiltered.showMergeToggle, false);
  const skin = resolveActiveCodexSkin(ctx, null);
  assert.equal(skin.presentation.colorScheme, 'dark');
  assert.equal(skin.presentation.themeTokens['--aw-book-active-bg'], '#9f1239');

  const masterPacksHtml = renderMasterWorldPacksHtml(ctx, [], new Set());
  assert.ok(masterPacksHtml.indexOf('data-aw-master-pack="white_sand"') < masterPacksHtml.indexOf('data-aw-master-pack="world"'));
  assert.match(renderMasterSkinRowHtml(ctx), /跟随世界包/);
});

test('3-tier heroes: large hero clean CTA without top-right skip/close + backdrop/Esc dismiss, legacy seen compat, and small/medium/large tiers', () => {
  const storage = createMemoryStorage();
  assert.equal(CODEX_PACK_HERO_SEEN_KEY, 'aw_codex_pack_hero_seen_v1');
  assert.equal(CODEX_DOMAIN_HERO_SEEN_KEY, 'aw_codex_domain_hero_seen_v1');

  const { registry } = readWorldPackRegistry([
    { uid: 1, _world: '主世界', comment: '[DLC][天气][世界天象总览] v2.2.6', content: '版本: 2.2.6' },
    {
      uid: 2,
      _world: '主世界',
      disable: true,
      comment: '[世界拓展-世界-扉页]',
      content: `<%#
天象: 苍穹三月的季风导读。
  扉页样式: 小
现象: 地脉涌动的征兆书笺。
  扉页样式: 中
生物: 万物争渡的大型篇章揭幕。
  扉页样式: 大
%>`
    },
    {
      uid: 3,
      _world: '白砂扩展',
      disable: true,
      comment: '[世界拓展-白砂教区-扉页]',
      content: `<%#
包ID: white_sand
开屏: 白砂飞地的晚钟再度敲响。
  扉页样式: 大
生物: 二十二种异化眷属档案。
  扉页样式: 小
%>`
    },
    { uid: 4, _world: '白砂扩展', comment: '[世界拓展-白砂教区-生物][红雾魔狼]', content: '生命层级: 2' }
  ], new Map());

  const doc = createTinyDoc(storage);
  const modal = createTinyElement('div', doc);
  const spread = createTinyElement('div', doc);
  spread.className = 'aw-book-spread';
  const reader = createTinyElement('div', doc);
  reader.className = 'aw-codex-reader';
  spread.appendChild(reader);
  modal.appendChild(spread);
  modal._awShell = { detailDiv: reader, bookSpread: spread };

  const ctx = {
    host: { localStorage: storage },
    UI: { doc, codexModal: modal, activePackId: 'world', codexDomain: 'weather' },
    opts: { api: { codex: { getWorldPacks: () => registry } } },
    pageRegistry: { getVisiblePages: () => [{ id: 'weather' }, { id: 'phenology' }, { id: 'creature' }, { id: 'master' }], clearSubviews() {} },
    renderCodexModal: () => renderCodexHero(modal, ctx)
  };

  // 1. Native 2-stage large opening hero has NO top-right skip/close button; progresses via CTA or dismisses via backdrop/Esc
  renderCodexHero(modal, ctx);
  const nativeOpening = modal.querySelector('[data-aw-codex-hero]');
  assert.ok(nativeOpening);
  assert.doesNotMatch(nativeOpening.innerHTML, /data-aw-codex-hero-close|aw-hero-close-btn|跳过 ×|关闭 ×/);
  assert.match(nativeOpening.innerHTML, /data-aw-codex-hero-next="1"[^>]*>继续</);
  nativeOpening.onclick({ target: nativeOpening, stopPropagation() {} });
  assert.equal(modal.querySelector('[data-aw-codex-hero]'), null, 'clicking empty backdrop removes large hero immediately');
  assert.equal(ctx.UI.codexHeroSeen, true);
  assert.equal(storage.getItem('aw_codex_hero_seen_v2_0_0'), '1');

  // Same turn on weather skips domain hero; switching to phenology then returning triggers weather small hero
  ctx.UI.codexDomain = 'phenology';
  renderCodexHero(modal, ctx);
  const medCard = spread.querySelector('[data-aw-codex-hero-medium]');
  assert.ok(medCard);
  assert.match(medCard.innerHTML, /地脉涌动的征兆书笺/);
  medCard.querySelector('[data-aw-hero-medium-ack]').onclick({});
  assert.equal(spread.querySelector('[data-aw-codex-hero-medium]'), null);

  ctx.UI.codexDomain = 'weather';
  renderCodexHero(modal, ctx);
  const smallBar = reader.querySelector('[data-aw-codex-hero-small]');
  assert.ok(smallBar);
  assert.match(smallBar.innerHTML, /苍穹三月的季风导读/);
  smallBar.querySelector('[data-aw-hero-small-close]').onclick({});

  // 2. Domain large hero omits top-right close button and supports Escape instant dismiss + seen persistence
  ctx.UI.codexDomain = 'creature';
  renderCodexHero(modal, ctx);
  const largeDomainHero = modal.querySelector('[data-aw-codex-hero]');
  assert.ok(largeDomainHero);
  assert.match(largeDomainHero.innerHTML, /万物争渡的大型篇章揭幕/);
  assert.doesNotMatch(largeDomainHero.innerHTML, /data-aw-codex-hero-close|aw-hero-close-btn|跳过 ×|关闭 ×/);
  doc.dispatchKey('Escape');
  assert.equal(modal.querySelector('[data-aw-codex-hero]'), null, 'Escape dismisses large domain hero immediately');
  renderCodexHero(modal, ctx);
  assert.equal(modal.querySelector('[data-aw-codex-hero]'), null, 'dismissed large domain hero persists seen hash');

  // 3. Third-party large opening hero omits top-right close button and dismisses cleanly without recurring
  switchActiveWorldPack(ctx, 'white_sand', { fromTopSwitcher: true, render: false });
  ctx.UI.codexDomain = 'creature';
  renderCodexHero(modal, ctx);
  const wsOpening = modal.querySelector('[data-aw-codex-hero]');
  assert.ok(wsOpening);
  assert.match(wsOpening.innerHTML, /白砂飞地的晚钟再度敲响/);
  assert.doesNotMatch(wsOpening.innerHTML, /data-aw-codex-hero-close|aw-hero-close-btn|跳过 ×|关闭 ×/);
  assert.ok(dismissActiveCodexHero(modal, ctx));
  assert.equal(modal.querySelector('[data-aw-codex-hero]'), null);

  switchActiveWorldPack(ctx, 'world', { fromTopSwitcher: true, render: false });
  switchActiveWorldPack(ctx, 'white_sand', { fromTopSwitcher: true, render: false });
  ctx.UI.codexDomain = 'creature';
  renderCodexHero(modal, ctx);
  assert.equal(modal.querySelector('[data-aw-codex-hero]'), null, 'third-party opening never recurs after dismiss');
});

test('plain-language trigger guide explains plant wild vs indoor/cultivation dual rail and zero-code display default public visibility', () => {
  const spec = codexTriggerGuideBuildSpec('plant', { name: '霜月草', subkind: 'plant' }, { randomPoolEligible: false, probabilityReason: 'indoor' });
  assert.ok(spec && spec.lines.length === 3);
  const plantGuide = renderCodexTriggerGuideHtml({
    domain: 'plant',
    entry: { name: '霜月草', subkind: 'plant' },
    presentation: { randomPoolEligible: false, probabilityReason: 'indoor' }
  });
  assert.match(plantGuide, /人工栽培与随时引入/);
  assert.match(plantGuide, /花房/);

  const layout = resolveCustomManifestLayout({
    id: 'custom_pack_geo',
    label: '地理',
    mode: 'codex_only',
    fields: [
      { key: '风貌', label: '风貌', type: 'textarea', slot: 'section', visibility: 'public' },
      { key: '暗层', label: '暗层', type: 'textarea', slot: 'section', visibility: 'locked' }
    ],
    codexView: { hideWhenLocked: false }
  });
  const pubView = awLoreManifestView(layout, { name: '王都', fields: { 风貌: '公开风貌', 暗层: '秘密地下城' } }, false, false, {});
  assert.equal(pubView.named, true);
  assert.equal(pubView.fields['风貌'], '公开风貌');
  assert.equal(pubView.fields['暗层'], undefined);

  const maskedEntryView = awLoreManifestView(layout, { name: '灰塔', defaultMasked: true, fields: { 风貌: '塔内秘景' } }, false, false, {});
  assert.equal(maskedEntryView.named, false);
  assert.equal(maskedEntryView.fields['风貌'], undefined);
});
