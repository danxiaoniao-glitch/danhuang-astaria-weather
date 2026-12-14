const test = require('node:test');
const assert = require('node:assert/strict');

const { worldbookDlcTitle, readWorldbookRowTitle } = require('../src/lorePack');
const { createAuthoringRegistry } = require('../src/authoringRegistry');
const { computeWorldWeather } = require('../src/engine');
const {
  studioWorldbookDlcTitle,
  studioReadWorldbookRowTitle,
  studioExtractEntryBusinessName,
  studioResolveHydratedName,
  studioBuildEntryTitle,
  studioIndexRawWorldbookRows,
  studioResolveRawAuthorEntry,
  studioClearRawSourceCache
} = require('../src/ui/studio/studioShared');
const { createWeatherStudioPlugin } = require('../src/ui/studio/weatherStudioPlugin');
const { createCreatureStudioPlugin } = require('../src/ui/studio/creatureStudioPlugin');
const { createPhenologyStudioPlugin, createW3ResourceStudioPlugin } = require('../src/ui/studio/phenologyStudioPlugin');
const { createManifestAndCustomPlugin } = require('../src/ui/studio/manifestAndCustomPlugin');
const { createDevStudioController } = require('../src/ui/studio/devStudioSubview');

const SNAP = computeWorldWeather({
  seed: 'ws-prefix-studio',
  worldLocation: '奥古斯提姆帝国',
  worldTime: '复兴纪元488年-4月-12日-星期二-14:00'
});

function createMockElement(tagName, ownerDocument) {
  const attrs = new Map();
  const children = [];
  const listeners = new Map();
  const classes = new Set();

  function syncClassSetFromAttr(val) {
    classes.clear();
    String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
  }
  function syncAttrFromClassSet() {
    attrs.set('class', Array.from(classes).join(' '));
  }

  let _innerHTML = '';
  let _textContent = '';
  let _value = '';

  const el = {
    tagName: String(tagName || 'DIV').toUpperCase(),
    nodeType: 1,
    ownerDocument,
    parentElement: null,
    style: {},
    dataset: {},
    checked: false,
    disabled: false,
    scrollTop: 0,
    get children() { return children; },
    get className() { return attrs.get('class') || ''; },
    set className(v) { syncClassSetFromAttr(v); syncAttrFromClassSet(); },
    classList: {
      add(...cs) { cs.filter(Boolean).forEach(c => classes.add(c)); syncAttrFromClassSet(); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); syncAttrFromClassSet(); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const next = typeof force === 'boolean' ? force : !classes.has(c);
        if (next) classes.add(c);
        else classes.delete(c);
        syncAttrFromClassSet();
        return next;
      }
    },
    setAttribute(k, v) {
      const str = String(v);
      attrs.set(k, str);
      if (k === 'class') syncClassSetFromAttr(str);
      if (k === 'value') _value = str;
      if (k === 'checked') el.checked = true;
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'class') classes.clear();
    },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = el;
      children.push(child);
      return child;
    },
    remove() {
      if (!el.parentElement) return;
      const idx = el.parentElement.children.indexOf(el);
      if (idx >= 0) el.parentElement.children.splice(idx, 1);
      el.parentElement = null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter(f => f !== fn));
    },
    focus() {
      if (ownerDocument) ownerDocument.activeElement = el;
    },
    setSelectionRange() {},
    click() {
      if (typeof el.onclick === 'function') el.onclick({ target: el, stopPropagation() {}, preventDefault() {} });
      (listeners.get('click') || []).forEach(fn => fn({ target: el, stopPropagation() {}, preventDefault() {} }));
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    get value() {
      if (el.tagName === 'SELECT' && !_value && children.length) {
        const selOpt = children.find(c => c.hasAttribute && c.hasAttribute('selected')) || children[0];
        return selOpt ? (selOpt.getAttribute('value') ?? selOpt.textContent ?? '') : '';
      }
      return _value;
    },
    set value(v) {
      _value = String(v ?? '');
      attrs.set('value', _value);
    },
    get textContent() {
      if (children.length) return children.map(c => c.textContent).join('');
      return _textContent;
    },
    set textContent(v) {
      children.length = 0;
      _innerHTML = '';
      _textContent = String(v ?? '');
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(html) {
      _innerHTML = String(html ?? '');
      _textContent = _innerHTML.replace(/<[^>]+>/g, '');
      children.length = 0;
      parseHtmlFragment(_innerHTML, el, ownerDocument);
    },
    querySelectorAll(selector) {
      const out = [];
      const selectors = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
      function walk(node) {
        for (const ch of node.children) {
          if (selectors.some(sel => matchesSimpleSelector(ch, sel))) out.push(ch);
          walk(ch);
        }
      }
      walk(el);
      return out;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    }
  };
  return el;
}

function decodeBasicEntities(s) {
  return String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrText, targetEl) {
  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(attrText))) {
    const key = m[1];
    const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
    const val = decodeBasicEntities(rawVal);
    targetEl.setAttribute(key, val);
    if (key === 'checked') targetEl.checked = true;
    if (key === 'disabled') targetEl.disabled = true;
  }
}

function parseHtmlFragment(html, rootEl, doc) {
  const voidTags = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK']);
  const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|([^<]+)/g;
  const stack = [rootEl];
  let m;
  while ((m = tokenRe.exec(html))) {
    if (m[3] != null) {
      const top = stack[stack.length - 1];
      if (top && (top.tagName === 'TEXTAREA' || top.tagName === 'OPTION' || top.children.length === 0)) {
        const txt = decodeBasicEntities(m[3]);
        if (top.tagName === 'TEXTAREA') top.value = (top.value || '') + txt;
        else if (!top.children.length) top._rawText = (top._rawText || '') + txt;
      }
      continue;
    }
    const full = m[0];
    const tag = m[1].toUpperCase();
    const attrStr = m[2] || '';
    const isClosing = full.startsWith('</');
    const isSelfClosing = voidTags.has(tag) || /\/\s*>$/.test(full);
    if (isClosing) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === tag) {
          const closed = stack[i];
          if (closed._rawText && !closed.children.length) closed.textContent = closed._rawText;
          stack.length = i;
          break;
        }
      }
    } else {
      const child = createMockElement(tag, doc);
      parseAttributes(attrStr, child);
      stack[stack.length - 1].appendChild(child);
      if (!isSelfClosing) stack.push(child);
    }
  }
  while (stack.length > 1) {
    const closed = stack.pop();
    if (closed._rawText && !closed.children.length) closed.textContent = closed._rawText;
  }
}

function matchesSimpleSelector(el, selector) {
  if (!el || !selector) return false;
  let rest = selector.trim();
  if (rest.includes(' ')) return false;
  const tagMatch = /^[a-zA-Z][a-zA-Z0-9-]*/.exec(rest);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const classMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
  for (const cls of classMatches) {
    if (!el.classList.contains(cls.slice(1))) return false;
  }
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
  const attrRe = /\[([a-zA-Z0-9_:-]+)(?:="([^"]*)")?\]/g;
  let am;
  while ((am = attrRe.exec(rest))) {
    const k = am[1];
    const expected = am[2];
    if (!el.hasAttribute(k)) return false;
    if (expected !== undefined && el.getAttribute(k) !== expected) return false;
  }
  return true;
}

function createMockDoc() {
  const doc = {
    activeElement: null,
    defaultView: null,
    body: null,
    createElement(tag) {
      return createMockElement(tag, doc);
    }
  };
  doc.body = createMockElement('BODY', doc);
  return doc;
}

function createAuthoringHarness(initialBooks = {}) {
  const books = Object.fromEntries(
    Object.entries(initialBooks).map(([k, rows]) => [k, rows.map(r => ({ ...r }))])
  );
  const doc = createMockDoc();
  const host = {
    document: doc,
    getWorldbookNames: () => Object.keys(books),
    getWorldbook: async name => (books[name] ? books[name].map(r => ({ ...r })) : []),
    createOrReplaceWorldbook: async (name, rows) => {
      books[name] = rows.map(r => ({ ...r }));
    }
  };
  const authoring = createAuthoringRegistry(host, () => {}, () => SNAP, () => null);
  const UI = {
    doc,
    codexTheme: 'journal',
    snapshot: SNAP
  };
  const opts = {
    api: {
      authoring,
      domains: {
        list: () => [],
        getCatalog: () => ({ all: [], enabled: [], byName: {} }),
        getEvaluatedState: () => null,
        refreshCatalogs: async () => {}
      }
    }
  };
  const pluginDeps = {
    UI,
    opts,
    getUI: () => UI,
    getHost: () => host,
    getOpts: () => opts,
    getCtx: () => ({ UI, host, opts }),
    getAuthoringMeta: (id = 'weather') => authoring.getDomainMeta(id),
    isDevEditionAvailable: () => true,
    syncSavedEntryToCodex() {},
    setActiveStatus(_div, _dom, msg) { UI._lastStatus = msg; },
    triggerRender() {}
  };
  return { books, doc, host, authoring, UI, opts, pluginDeps };
}

test('studioShared workshop helpers maintain strict parity with lorePack worldbookDlcTitle and readWorldbookRowTitle', () => {
  const plant = '[DLC][植物][测试株]';
  const occult = '[WS][DLC][神秘学][总则]';
  const fullWidthWs = `[WS]　[工坊]\u00a0${plant}`;
  const cases = [
    plant,
    `[WS]${plant}`,
    fullWidthWs,
    `[WS][1.0.0]${plant} v2.0.0`,
    `${fullWidthWs}${occult}`,
    `[WS]\n${plant}`,
    `[WS] 参考 ${plant}`,
    `[]${plant}`,
    `[WS${plant}`,
    `【WS】${plant}`,
    '普通词条备注'
  ];
  for (const title of cases) {
    assert.equal(studioWorldbookDlcTitle(title), worldbookDlcTitle(title), `worldbookDlcTitle parity for: ${title}`);
  }

  const rowCases = [
    { comment: '备注', name: fullWidthWs },
    { comment: '  ', name: `[WS][DLC][草药][青叶] v1.0` },
    { comment: occult, name: plant },
    { comment: '  ', name: ' 短名 ' },
    { comment: '自由备注', name: '' }
  ];
  for (const row of rowCases) {
    assert.equal(studioReadWorldbookRowTitle(row), readWorldbookRowTitle(row));
  }

  assert.equal(studioExtractEntryBusinessName('[WS] [工坊] [DLC][草药][青叶] v1.0', '[DLC][草药]'), '青叶');
  assert.equal(studioExtractEntryBusinessName('[WS][DLC][拓展][魔兽拓展II][霜牙狼] v2.1', '[DLC][魔物]'), '霜牙狼');
  assert.equal(
    studioResolveHydratedName({ name: '[WS][DLC][天气][云瀑]', comment: '备注' }, null, '[DLC][天气]'),
    '云瀑'
  );
  assert.equal(
    studioBuildEntryTitle({
      sourceEntry: { name: '[WS] [工坊] [DLC][天气][云瀑] v1.2', comment: '工坊说明' },
      hydratedName: '云瀑',
      entryPrefix: '[DLC][灾厄]',
      allowedPrefixes: ['[DLC][灾厄]'],
      strictCategory: true,
      name: '云'
    }),
    '[WS] [工坊] [DLC][灾厄][云] v1.2'
  );
});

test('weather studio preserves [WS] prefixes and version suffixes across tier toggles, substring renames, DOM edits, preview and save', async () => {
  const initialRow = {
    uid: 7,
    comment: '工坊备注',
    name: '[WS] [工坊] [DLC][天气][云瀑] v1.2',
    content: '云瀑:\n  层级: 地域奇观\n  适用大区: 奥古斯提姆\n  时令: 全年皆可\n  触发时段: 昼夜皆可\n  景象: 云海倾泻如瀑。'
  };
  const h = createAuthoringHarness({ 工坊天象书: [initialRow] });
  const weather = createWeatherStudioPlugin(h.pluginDeps);

  // 1. Hydrate from imported entry where [WS][DLC]... lived in row.name behind a note comment
  const imported = h.authoring.importWorldbook('weather', { entries: [initialRow] });
  assert.equal(imported.entries.length, 1);
  weather.applyEntryToDraft({ ...imported.entries[0], _world: '工坊天象书' });
  const f = weather.ensureDraft();
  assert.equal(f.name, '云瀑');
  assert.equal(f.tier, 'region');

  // Unmodified sync keeps exact workshop title + version suffix
  weather.syncWeatherFormRule(f);
  assert.equal(f.comment, '[WS] [工坊] [DLC][天气][云瀑] v1.2');

  // 2. Mount real schema DOM, switch tier region -> disaster and substring-rename 云瀑 -> 云
  const formDiv = h.doc.createElement('div');
  const previewDiv = h.doc.createElement('div');
  const mount = () => weather.mountPane({
    formDiv,
    previewDiv,
    books: ['工坊天象书'],
    syncBooksAsync() {},
    rebuildStudio: () => mount()
  });
  mount();

  const tierSel = formDiv.querySelector('[data-aw-dev-sel="tier"]');
  assert.ok(tierSel);
  tierSel.value = 'disaster';
  tierSel.onchange({ target: tierSel, stopPropagation() {} });
  assert.equal(f.comment, '[WS] [工坊] [DLC][灾厄][云瀑] v1.2');
  assert.equal(previewDiv.querySelector('[data-aw-dev-raw-title="1"]').textContent, '[WS] [工坊] [DLC][灾厄][云瀑] v1.2');

  const nameInp = formDiv.querySelector('[data-aw-dev-inp="name"]');
  assert.ok(nameInp);
  nameInp.value = '云';
  nameInp.oninput({ target: nameInp, stopPropagation() {} });
  assert.equal(f.comment, '[WS] [工坊] [DLC][灾厄][云] v1.2');
  assert.equal(previewDiv.querySelector('[data-aw-dev-raw-title="1"]').textContent, '[WS] [工坊] [DLC][灾厄][云] v1.2');

  // Switch back disaster -> celestial ([天气]) and expand name 云 -> 紫雷云瀑
  tierSel.value = 'celestial';
  tierSel.onchange({ target: tierSel, stopPropagation() {} });
  nameInp.value = '紫雷云瀑';
  nameInp.oninput({ target: nameInp, stopPropagation() {} });
  assert.equal(f.comment, '[WS] [工坊] [DLC][天气][紫雷云瀑] v1.2');

  // Export spec & exportWorldbook preserve [WS]
  const expSpec = weather.buildExportSpec();
  const exported = h.authoring.exportWorldbook(expSpec.domain, expSpec.entries, expSpec.manifest);
  assert.equal(exported.entries[0].comment, '[WS] [工坊] [DLC][天气][紫雷云瀑] v1.2');

  // Save back to worldbook via DOM save button and verify saved row + post-save entryName baseline
  formDiv.querySelector('[data-aw-dev="save"]').click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(h.books['工坊天象书'].some(r => r.comment === '[WS] [工坊] [DLC][天气][紫雷云瀑] v1.2'));
  assert.equal(f._hydratedSnapshot.name, '紫雷云瀑');

  // 3. [气象] synonym preserved when staying in non-disaster tier, switched to [灾厄] on disaster
  weather.applyEntryToDraft({
    uid: 9,
    comment: '[WS][DLC][气象][白雾]',
    content: '白雾:\n  层级: 地域奇观\n  景象: 江面起雾。'
  });
  f.name = '浓白雾';
  weather.syncWeatherFormRule(f);
  assert.equal(f.comment, '[WS][DLC][气象][浓白雾]');
  f.tier = 'disaster';
  weather.syncWeatherFormRule(f);
  assert.equal(f.comment, '[WS][DLC][灾厄][浓白雾]');
});

test('custom domain and __manifest__ preserve [WS] prefixes across blank-comment UI import, multi-manifest disambiguation, rename, export, save, and block unclosed entryPrefix', async () => {
  const herbManifest = {
    id: 'custom_herbs',
    label: '药草',
    entryPrefix: '[DLC][草药]',
    fields: [{ key: '外观', type: 'text', label: '外观', slot: 'core', injectOnHere: true }]
  };
  const otherManifest = {
    id: 'custom_other',
    label: '杂项',
    entryPrefix: '[DLC][杂项]',
    fields: [{ key: '说明', type: 'text', label: '说明', slot: 'core', injectOnHere: false }]
  };
  const otherDefRow = {
    uid: 0,
    disable: true,
    comment: '[WS-OTHER][DLC][系统定义][杂项]',
    content: `<%# astaria-domain-manifest:v1\n${JSON.stringify(otherManifest, null, 2)}\n%>`
  };
  const herbDefRow = {
    uid: 0,
    disable: true,
    comment: '  ',
    name: '[WS] [工坊] [DLC][系统定义][药草]',
    content: `<%# astaria-domain-manifest:v1\n${JSON.stringify(herbManifest, null, 2)}\n%>`
  };
  const herbEntryRow = {
    uid: 1,
    comment: '  ',
    name: '[WS][DLC][草药][青叶] v1.0',
    content: '青叶:\n  外观: 叶片呈翠绿色'
  };

  const h = createAuthoringHarness({ 工坊草药书: [herbDefRow, herbEntryRow] });
  h.authoring.registerAdapter('custom_herbs', herbManifest);
  h.opts.api.domains.list = () => [{ id: 'custom_herbs', label: '药草', capabilities: ['codex'] }];
  h.UI._covSigned = true;
  h.UI._devBooksCache = ['工坊草药书'];
  h.UI.devActiveDomain = 'custom_herbs';
  h.UI.devImportOpen = true;

  const ctrl = createDevStudioController({
    UI: h.UI,
    host: h.host,
    opts: h.opts,
    renderCodexModal() {},
    requestRender() {}
  });
  const shell = {
    headDiv: h.doc.createElement('div'),
    bodyDiv: h.doc.createElement('div')
  };
  ctrl.renderDevStudioPane(shell);

  // 1. On custom_herbs tab, paste worldbook JSON with two uid:0 manifests (otherDefRow first, blank-comment herbDefRow second) + blank-comment [WS] entry
  const multiManifestJson = JSON.stringify({ entries: { 0: otherDefRow, 1: herbDefRow, 2: herbEntryRow } }, null, 2);
  let importTa = shell.bodyDiv.querySelector('[data-aw-dev-import-text="1"]');
  assert.ok(importTa);
  importTa.value = multiManifestJson;
  importTa.oninput({ target: importTa, stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-dev-import-apply="1"]').click();

  assert.equal(h.UI.devManifestForm.id, 'custom_herbs');
  assert.equal(h.UI.devManifestForm.sourceEntry?.name, '[WS] [工坊] [DLC][系统定义][药草]');
  assert.equal(h.UI.devCustomForms.custom_herbs.name, '青叶');

  // 2. Switch to __manifest__ tab and verify single-book import from __manifest__ tab also hydrates both manifest & custom entry
  shell.bodyDiv.querySelector('[data-aw-dev-domain="__manifest__"]').click();
  h.UI.devCustomForms = {};
  importTa = shell.bodyDiv.querySelector('[data-aw-dev-import-text="1"]');
  const herbOnlyJson = JSON.stringify({ entries: { 0: herbDefRow, 1: herbEntryRow } }, null, 2);
  importTa.value = herbOnlyJson;
  importTa.oninput({ target: importTa, stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-dev-import-apply="1"]').click();

  assert.equal(h.UI.devManifestForm.id, 'custom_herbs');
  assert.ok(shell.bodyDiv.querySelector('.aw-dev-preview').innerHTML.includes('[WS] [工坊] [DLC][系统定义][药草]'));
  assert.equal(h.UI.devCustomForms.custom_herbs.name, '青叶');

  // Configure manifest targetBook so in-place save updates uid:0 in 工坊草药书 while preserving [WS]
  h.UI.devManifestForm.bookMode = 'existing';
  h.UI.devManifestForm.targetBook = '工坊草药书';

  // Verify unclosed entryPrefix guard blocks both inline export & save on __manifest__
  const prefixInp = shell.bodyDiv.querySelector('[data-aw-dev-m-inp="entryPrefix"]');
  assert.ok(prefixInp);
  prefixInp.value = '[DLC][草';
  prefixInp.oninput({ target: prefixInp, stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-dev-manifest-export="1"]').click();
  assert.match(shell.bodyDiv.querySelector('[data-aw-dev-status="1"]').textContent, /闭合/);
  shell.bodyDiv.querySelector('[data-aw-dev-manifest-save="1"]').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(!h.books['工坊草药书'].some(r => String(r.content || '').includes('[DLC][草"')));

  // Restore valid entryPrefix, save in-place without label rename -> updates uid:0 preserving [WS]
  prefixInp.value = '[DLC][草药]';
  prefixInp.oninput({ target: prefixInp, stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-dev-manifest-save="1"]').click();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(readWorldbookRowTitle(h.books['工坊草药书'][0]), '[WS] [工坊] [DLC][系统定义][药草]');

  // Rename label 药草 -> 灵草, export JSON (both inline & topbar) and save to new book 工坊灵草书 (uid:0)
  const labelInp = shell.bodyDiv.querySelector('[data-aw-dev-m-inp="label"]');
  labelInp.value = '灵草';
  labelInp.oninput({ target: labelInp, stopPropagation() {} });

  shell.bodyDiv.querySelector('[data-aw-dev-manifest-export="1"]').click();
  const inlineExportedBook = JSON.parse(h.UI.devLastExportedJson);
  assert.equal(inlineExportedBook.entries[0].comment, '[WS] [工坊] [DLC][系统定义][灵草]');

  shell.bodyDiv.querySelector('[data-aw-dev-export-json="1"]').click();
  const exportedManifestBook = JSON.parse(h.UI.devLastExportedJson);
  assert.equal(exportedManifestBook.entries[0].comment, '[WS] [工坊] [DLC][系统定义][灵草]');
  assert.equal(exportedManifestBook.entries[0].disable, true);

  h.UI.devManifestForm.bookMode = 'new';
  h.UI.devManifestForm.newBookName = '工坊灵草书';
  shell.bodyDiv.querySelector('[data-aw-dev-manifest-save="1"]').click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(h.books['工坊灵草书'].some(r => r.uid === 0 && r.comment === '[WS] [工坊] [DLC][系统定义][灵草]'));

  // 3. Switch to custom_herbs tab: entry 青叶 keeps [WS][DLC][草药][青叶] v1.0 when untouched, and [WS][DLC][草药][青] v1.0 on substring rename
  shell.bodyDiv.querySelector('[data-aw-dev-domain="custom_herbs"]').click();
  const xf = h.UI.devCustomForms.custom_herbs;
  xf.bookMode = 'existing';
  xf.targetBook = '工坊草药书';
  assert.equal(xf.name, '青叶');
  assert.equal(xf.fields['外观'], '叶片呈翠绿色');

  const customPlugin = createManifestAndCustomPlugin(h.pluginDeps);
  assert.equal(
    customPlugin.buildCustomDomainPayload('custom_herbs', xf, herbManifest, false).comment,
    '[WS][DLC][草药][青叶] v1.0'
  );

  const xNameInp = shell.bodyDiv.querySelector('[data-aw-dev-x-inp="name"]');
  assert.ok(xNameInp);
  xNameInp.value = '青';
  xNameInp.oninput({ target: xNameInp, stopPropagation() {} });

  shell.bodyDiv.querySelector('[data-aw-dev-export-json="1"]').click();
  const exportedCustomBook = JSON.parse(h.UI.devLastExportedJson);
  assert.equal(exportedCustomBook.entries[0].comment, '[WS] [工坊] [DLC][系统定义][灵草]');
  assert.equal(exportedCustomBook.entries[1].comment, '[WS][DLC][草药][青] v1.0');

  shell.bodyDiv.querySelector('[data-aw-dev-x-save="1"]').click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(h.books['工坊草药书'].some(r => r.comment === '[WS][DLC][草药][青] v1.0'));

  ctrl.destroy();
});

test('creature, phenology, plant and material studio plugins preserve [WS] prefixes across untouched edits, substring renames, name-only rows and post-save entryName sync', async () => {
  studioClearRawSourceCache();
  const creatureRaw = {
    uid: 11,
    comment: '工坊注记',
    name: '[WS][DLC][魔物][霜牙狼] v1.4',
    content: '真名: 霜牙狼\n分类: 自然魔物\n生命层级: 第二层级\n生态稀有度: 偶见\n核心定义: 北境寒原群居猎食者。'
  };
  const phenoRaw = {
    uid: 12,
    comment: '[WS] [工坊] [DLC][物候][早霜凝叶] v2.0',
    content: '早霜凝叶:\n  现象分类: 中性\n  现象烈度: 轻度\n  适用大区: 全大陆\n  景象: 叶片覆上一层薄霜。'
  };
  const plantRaw = {
    uid: 13,
    comment: '[WS][1.0.0][DLC][植物][月光草] v1.1.0',
    content: '月光草:\n  植物分类: 草本\n  稀有度: 罕见\n  出现大区: 全大陆\n  外观特征: 夜间散发银白微光。'
  };
  const materialRaw = {
    uid: 14,
    comment: '备注',
    name: '[WS][DLC][材料][星纹铁]',
    content: '星纹铁:\n  材料分类: 矿石\n  出现大区: 全大陆\n  外观特征: 断面带有银色星纹。'
  };

  const h = createAuthoringHarness({
    工坊综合书: [creatureRaw, phenoRaw, plantRaw, materialRaw]
  });

  // Raw cache indexing recognizes [WS] and name-only rows
  studioIndexRawWorldbookRows([creatureRaw, phenoRaw, plantRaw, materialRaw], h.opts);
  assert.equal(studioResolveRawAuthorEntry('creature', { name: '霜牙狼' }, h.opts)?.uid, 11);
  assert.equal(studioResolveRawAuthorEntry('phenology', { name: '早霜凝叶' }, h.opts)?.uid, 12);

  // 1. Creature: untouched & substring rename 霜牙狼 -> 霜牙
  const creaturePlugin = createCreatureStudioPlugin(h.pluginDeps);
  creaturePlugin.applyEntryToDraft(creatureRaw);
  const cf = creaturePlugin.ensureDraft();
  assert.equal(cf.name, '霜牙狼');
  assert.equal(creaturePlugin.buildPayload(cf, false).comment, '[WS][DLC][魔物][霜牙狼] v1.4');
  cf.name = '霜牙';
  assert.equal(creaturePlugin.buildPayload(cf, false).comment, '[WS][DLC][魔物][霜牙] v1.4');

  // 2. Phenology: preserves [DLC][物候] category + [WS] [工坊] + v2.0 on untouched and rename
  const phenoPlugin = createPhenologyStudioPlugin(h.pluginDeps);
  phenoPlugin.applyEntryToDraft(phenoRaw);
  const pf = phenoPlugin.ensureDraft();
  assert.equal(pf.name, '早霜凝叶');
  assert.equal(phenoPlugin.buildPayload(pf, false).comment, '[WS] [工坊] [DLC][物候][早霜凝叶] v2.0');
  pf.name = '早霜';
  assert.equal(phenoPlugin.buildPayload(pf, false).comment, '[WS] [工坊] [DLC][物候][早霜] v2.0');

  // 3. Plant: preserves [WS][1.0.0] + v1.1.0, and untagged draft saving into existing [WS] row adopts res.entryName
  const plantPlugin = createW3ResourceStudioPlugin('plant', h.pluginDeps);
  plantPlugin.applyEntryToDraft(plantRaw);
  const plf = plantPlugin.ensureDraft();
  assert.equal(plf.name, '月光草');
  assert.equal(plantPlugin.buildPayload(plf, false).comment, '[WS][1.0.0][DLC][植物][月光草] v1.1.0');
  plf.name = '月光';
  assert.equal(plantPlugin.buildPayload(plf, false).comment, '[WS][1.0.0][DLC][植物][月光] v1.1.0');

  // Fresh untagged plant draft matching existing [WS] row adopts res.entryName after DOM save
  h.UI.devPlantForm = null;
  const formDiv = h.doc.createElement('div');
  const previewDiv = h.doc.createElement('div');
  plantPlugin.mountPane({
    formDiv,
    previewDiv,
    books: ['工坊综合书'],
    syncBooksAsync() {},
    rebuildStudio() {}
  });
  const freshPlf = plantPlugin.ensureDraft();
  freshPlf.targetBook = '工坊综合书';
  freshPlf.name = '月光草';
  freshPlf.appearance = '夜间散发柔和银白微光。';
  formDiv.querySelector('[data-aw-dev-w3res-save="1"]').click();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(freshPlf.comment, '[WS][1.0.0][DLC][植物][月光草] v1.1.0');
  freshPlf.name = '银月光草';
  assert.equal(plantPlugin.buildPayload(freshPlf, false).comment, '[WS][1.0.0][DLC][植物][银月光草] v1.1.0');

  // 4. Material: name-only [WS][DLC][材料][星纹铁] behind note comment
  const matPlugin = createW3ResourceStudioPlugin('material', h.pluginDeps);
  matPlugin.applyEntryToDraft(materialRaw);
  const mtf = matPlugin.ensureDraft();
  assert.equal(mtf.name, '星纹铁');
  assert.equal(matPlugin.buildPayload(mtf, false).comment, '[WS][DLC][材料][星纹铁]');
  mtf.name = '星纹';
  assert.equal(matPlugin.buildPayload(mtf, false).comment, '[WS][DLC][材料][星纹]');
  studioClearRawSourceCache();
});
