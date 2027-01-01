const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { readWorldPackRegistry } = require('../src/worldPackConfig');
const { getAwCodexPackHeroCss } = require('../src/ui/styles/codexPackHeroStyles');
const {
  resolveEntryPackId,
  filterEntriesByActivePack,
  filterVisiblePagesForActivePack,
  renderCodexBrandBreadcrumbHtml,
  switchActiveWorldPack,
  resolveActiveCodexSkin,
  renderMasterWorldPacksHtml,
  renderMasterSkinRowHtml
} = require('../src/ui/units/codexPackSwitcherUnit');
const {
  CODEX_PACK_HERO_SEEN_KEY,
  CODEX_DOMAIN_HERO_SEEN_KEY,
  resolveActiveHeroDomainKey,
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
    set innerHTML(v) {
      this._html = String(v || '');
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
    },
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'class') this.className = v; },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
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
      if ((sel === '[data-aw-codex-hero-next]' && this._html.includes('data-aw-codex-hero-next'))
          || (sel === '[data-aw-hero-medium-ack]' && this._html.includes('data-aw-hero-medium-ack'))
          || (sel === '[data-aw-hero-small-close]' && this._html.includes('data-aw-hero-small-close'))) {
        return (this._btnStub ||= { onclick: null, removeAttribute() {}, setAttribute() {} });
      }
      return null;
    }
  };
  return el;
}

function createMemoryStorage() {
  const bag = new Map();
  return {
    getItem: k => (bag.has(k) ? bag.get(k) : null),
    setItem: (k, v) => bag.set(k, String(v))
  };
}

test('low-intrusive pack switcher degrades to static text on single pack and forbids blue box styling', () => {
  const singleHtml = renderCodexBrandBreadcrumbHtml({ UI: { activePackId: 'world' }, opts: {} });
  assert.equal(singleHtml, '阿斯塔利亚 · 世界');

  const { registry } = readWorldPackRegistry([
    { uid: 1, _world: '主世界', comment: '[DLC][天气][世界天象总览] v2.2.6', content: '版本: 2.2.6' },
    { uid: 2, _world: '白砂扩展', disable: true, comment: '[世界拓展-白砂教区-扉页]', content: '<%#\n包ID: white_sand\n主题预设: 暗红深渊\n开屏: 白砂晚钟\n  扉页样式: 中\n%>' },
    { uid: 3, _world: '白砂扩展', comment: '[世界拓展-白砂教区-生物][红雾魔狼]', content: '生命层级: 2' }
  ], new Map());

  assert.equal(resolveEntryPackId({ name: '红雾魔狼', packLabel: '白砂教区' }, registry), 'white_sand');

  const ctx = {
    UI: { activePackId: 'world', codexPackMenuOpen: false, codexSkinPref: 'follow_pack', codexDomain: 'creature', creatureCodex: { subkind: 'plant' } },
    opts: { api: { codex: { getWorldPacks: () => registry } } }
  };
  assert.equal(resolveActiveHeroDomainKey(ctx, registry.packs[0]), 'creature:plant');

  const multiHtml = renderCodexBrandBreadcrumbHtml(ctx);
  assert.match(multiHtml, /data-aw-pack-switch-btn="1"/);
  assert.match(multiHtml, /data-aw-ui-icon="chevron_down"/);

  const packCss = getAwCodexPackHeroCss();
  const btnRule = packCss.slice(packCss.indexOf('.aw-pack-switch-btn'), packCss.indexOf('.aw-pack-popover'));
  assert.match(btnRule, /background:\s*transparent/);
  assert.doesNotMatch(btnRule, /#00|#1d4ed8|#2563eb|#3b82f6|rgb\(0,\s*1|blue/i);

  const docsArch = fs.readFileSync(path.join(__dirname, '../docs/FRONTEND_ARCHITECTURE.md'), 'utf8');
  assert.doesNotMatch(docsArch, /蓝框/);
});

test('5-domain pack isolation, merge pill visibility, ear-tab filtering, and follow_pack skin switching', () => {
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
  assert.equal(isolated.showMergeToggle, true);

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

test('3-tier heroes: legacy seen compat, third-party opening only on first switch, and small/medium/large tiers', () => {
  const storage = createMemoryStorage();
  storage.setItem('aw_codex_hero_seen_v2_0_0', '1');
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
  扉页样式: 中
生物: 二十二种异化眷属档案。
  扉页样式: 小
%>`
    },
    { uid: 4, _world: '白砂扩展', comment: '[世界拓展-白砂教区-生物][红雾魔狼]', content: '生命层级: 2' }
  ], new Map());

  const doc = { defaultView: { localStorage: storage }, createElement: tag => createTinyElement(tag, doc) };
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

  renderCodexHero(modal, ctx);
  assert.equal(modal.querySelector('[data-aw-codex-hero]'), null);
  assert.equal(modal.querySelector('[data-aw-codex-hero-medium]'), null);
  const smallBar = reader.querySelector('[data-aw-codex-hero-small]');
  assert.ok(smallBar);
  assert.match(smallBar.innerHTML, /苍穹三月的季风导读/);
  smallBar.querySelector('[data-aw-hero-small-close]').onclick({});

  ctx.UI.codexDomain = 'phenology';
  renderCodexHero(modal, ctx);
  const medCard = spread.querySelector('[data-aw-codex-hero-medium]');
  assert.ok(medCard);
  assert.match(medCard.innerHTML, /地脉涌动的征兆书笺/);
  medCard.querySelector('[data-aw-hero-medium-ack]').onclick({});
  assert.equal(spread.querySelector('[data-aw-codex-hero-medium]'), null);

  switchActiveWorldPack(ctx, 'white_sand', { fromTopSwitcher: true, render: false });
  ctx.UI.codexDomain = 'creature';
  renderCodexHero(modal, ctx);
  const wsOpening = spread.querySelector('[data-aw-codex-hero-medium]');
  assert.ok(wsOpening);
  assert.match(wsOpening.innerHTML, /白砂飞地的晚钟再度敲响/);
  wsOpening.querySelector('[data-aw-hero-medium-ack]').onclick({});

  switchActiveWorldPack(ctx, 'world', { fromTopSwitcher: true, render: false });
  switchActiveWorldPack(ctx, 'white_sand', { fromTopSwitcher: true, render: false });
  ctx.UI.codexDomain = 'creature';
  renderCodexHero(modal, ctx);
  assert.equal(spread.querySelector('[data-aw-codex-hero-medium]'), null);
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
