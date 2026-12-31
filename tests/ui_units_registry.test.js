'use strict';

const assert = require('assert');

function createTestAuthoringApi(overrides = {}) {
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const host = {
    async getWorldbook() { return []; },
    async createOrReplaceWorldbook() { return { ok: true }; }
  };
  const base = createAuthoringRegistry(host, () => {}, () => null, () => null);
  return { ...base, ...overrides };
}

function createTestEnvironmentApi(overrides = {}) {
  const { getEffectiveGeo, getGeoRevision, getSubRegionShape, locateNormalizedPoint } = require('../src/effectiveGeo');
  return { getEffectiveGeo, getGeoRevision, getSubRegionShape, locateNormalizedPoint, ...overrides };
}

const {
  renderDirectoryTreeHtml,
  mountOrUpdateDirectoryTree,
  createDirectoryTreeUnit
} = require('../src/ui/units/directoryTreeUnit');
const {
  computePolygonRadarGeometry,
  renderNDimViewHtml,
  createNDimViewUnit
} = require('../src/ui/units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  renderDeclarativeFiltersHtml,
  bindDeclarativeFiltersEvents,
  updateWorkbenchFilterBar
} = require('../src/ui/units/filterToolbarUnit');
const {
  CODEX_SORT_DEFAULT,
  CODEX_SORT_OPTIONS,
  normalizeCodexSortMode,
  sortCodexDirectoryEntries,
  sortCodexDirectoryGroups
} = require('../src/ui/units/directorySortUnit');
const {
  formatCreatureSections,
  formatLoreSections,
  formatLoreJournalHtml
} = require('../src/ui/units/loreArticleUnit');
const {
  ensureWorkbenchShell,
  updateWorkbenchShellHeader
} = require('../src/ui/units/splitShellUnit');
const {
  createCodexPageRegistry,
  registerGlobalCodexPage,
  unregisterGlobalCodexPage,
  getGlobalCustomCodexPages
} = require('../src/ui/registry/codexPageRegistry');
const {
  createHudAppletRegistry
} = require('../src/ui/registry/hudAppletRegistry');
const { createMapUiController } = require('../src/ui');
const { createTextFloatController } = require('../src/textFloat');
const { createMemoBookController } = require('../src/memoBook');
const {
  renderSchemaFormHtml,
  extractSchemaFormValues,
  bindSchemaFormEvents,
  validateSchemaForm,
  SchemaFormUnit
} = require('../src/ui/units/schemaFormUnit');
const { createTokenStatsHelper } = require('../src/ui/units/tokenStatsUnit');
const { createPhenologyCodexPage } = require('../src/ui/pages/phenologyCodexPage');
const { createDevStudioController } = require('../src/ui/studio/devStudioSubview');
const { createMapHudPanels } = require('../src/ui/map/mapHudPanels');
const { ensureUiStyles } = require('../src/ui/styles/uiStyles');

// ---------------------------------------------------------------------------
// Lightweight self-contained mock DOM with nested HTML parser (zero browser deps)
// ---------------------------------------------------------------------------
const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr', 'line', 'circle', 'polygon', 'path', 'rect'
]);

function decodeHtmlAttr(str) {
  return String(str)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrText) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    const key = m[1];
    const val = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    attrs[key] = decodeHtmlAttr(val);
  }
  return attrs;
}

function createMockDocument() {
  function makeEl(tag, doc) {
    const classSet = new Set();
    const styleObj = {
      _props: {},
      setProperty(k, v) {
        this._props[k] = String(v);
        this[k] = String(v);
      },
      removeProperty(k) {
        delete this._props[k];
        delete this[k];
      },
      getPropertyValue(k) {
        return this._props[k] || '';
      }
    };

    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      style: styleObj,
      attributes: {},
      children: [],
      parentElement: null,
      parentNode: null,
      ownerDocument: doc,
      isConnected: true,
      id: '',
      className: '',
      value: '',
      type: '',
      checked: false,
      disabled: false,
      scrollTop: 0,
      focused: false,
      _html: '',
      _text: '',
      _listeners: {},
      classList: {
        _set: classSet,
        add(c) {
          classSet.add(c);
          el.className = Array.from(classSet).join(' ');
          el.attributes.class = el.className;
        },
        remove(c) {
          classSet.delete(c);
          el.className = Array.from(classSet).join(' ');
          el.attributes.class = el.className;
        },
        toggle(c, force) {
          const shouldAdd = force !== undefined ? Boolean(force) : !classSet.has(c);
          if (shouldAdd) classSet.add(c);
          else classSet.delete(c);
          el.className = Array.from(classSet).join(' ');
          el.attributes.class = el.className;
          return shouldAdd;
        },
        contains(c) {
          return classSet.has(c);
        }
      },
      setAttribute(k, v) {
        const str = String(v);
        this.attributes[k] = str;
        if (k === 'id') this.id = str;
        if (k === 'class') {
          this.className = str;
          classSet.clear();
          str.split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
        }
        if (k === 'disabled') this.disabled = true;
        if (k === 'value') this.value = str;
        if (k === 'type') this.type = str;
        if (k === 'checked') this.checked = true;
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null;
      },
      hasAttribute(k) {
        return Object.prototype.hasOwnProperty.call(this.attributes, k);
      },
      removeAttribute(k) {
        delete this.attributes[k];
        if (k === 'disabled') this.disabled = false;
        if (k === 'checked') this.checked = false;
      },
      appendChild(child) {
        if (child.parentElement) {
          child.parentElement.children = child.parentElement.children.filter(c => c !== child);
        }
        child.parentElement = this;
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      remove() {
        if (this.parentElement) {
          this.parentElement.children = this.parentElement.children.filter(c => c !== this);
        }
        this.parentElement = null;
        this.parentNode = null;
        this.isConnected = false;
      },
      focus() {
        this.focused = true;
        doc.activeElement = this;
      },
      addEventListener(type, fn) {
        (this._listeners[type] = this._listeners[type] || []).push(fn);
      },
      dispatchEvent(type, ev) {
        const list = this._listeners[type] || [];
        list.slice().forEach(fn => fn(ev));
      },
      matchesSelector(part) {
        const p = part.trim();
        if (!p) return false;
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return this.classList.contains(p.slice(1));
        if (p.startsWith('[') && p.endsWith(']')) {
          const inner = p.slice(1, -1);
          const pIdx = inner.indexOf('^=');
          const eqIdx = inner.indexOf('=');
          if (pIdx > 0) {
            const attr = inner.slice(0, pIdx).trim();
            const val = inner.slice(pIdx + 2).trim().replace(/^["']|["']$/g, '');
            return String(this.attributes[attr] || '').startsWith(val);
          }
          if (eqIdx > 0) {
            const attr = inner.slice(0, eqIdx).trim();
            const val = inner.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
            return this.attributes[attr] === val;
          }
          return Object.prototype.hasOwnProperty.call(this.attributes, inner);
        }
        return this.tagName === p.toUpperCase();
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const res = [];
        const parts = String(sel).split(',').map(s => s.trim()).filter(Boolean);
        const walk = node => {
          for (const ch of node.children || []) {
            if (parts.some(p => ch.matchesSelector(p))) {
              res.push(ch);
            }
            walk(ch);
          }
        };
        walk(this);
        return res;
      }
    };

    function serializeNode(node) {
      const tag = node.tagName.toLowerCase();
      const attrStr = Object.entries(node.attributes)
        .map(([k, val]) => ` ${k}="${String(val).replace(/"/g, '&quot;')}"`)
        .join('');
      if (VOID_TAGS.has(tag)) return `<${tag}${attrStr}/>`;
      const inner = node._html || (node._text + node.children.map(serializeNode).join(''));
      return `<${tag}${attrStr}>${inner}</${tag}>`;
    }

    Object.defineProperty(el, 'innerHTML', {
      get() {
        if (this._html) return this._html;
        return this._text + this.children.map(serializeNode).join('');
      },
      set(v) {
        const html = String(v == null ? '' : v);
        this._html = html;
        this.children = [];
        const stack = [this];
        const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>/g;
        let lastIndex = 0;
        let m;
        while ((m = tokenRe.exec(html)) !== null) {
          const textChunk = html.slice(lastIndex, m.index);
          if (textChunk && stack.length > 0) {
            const top = stack[stack.length - 1];
            top._text += decodeHtmlAttr(textChunk);
            if (top.tagName === 'TEXTAREA') top.value = top._text;
          }
          lastIndex = tokenRe.lastIndex;

          const isClose = m[1] === '/';
          const tagName = m[2].toLowerCase();
          const attrStr = m[3] || '';
          const selfClose = m[4] === '/' || VOID_TAGS.has(tagName);

          if (isClose) {
            for (let i = stack.length - 1; i >= 1; i--) {
              if (stack[i].tagName.toLowerCase() === tagName) {
                stack.length = i;
                break;
              }
            }
            continue;
          }

          const node = makeEl(tagName, doc);
          const attrs = parseAttributes(attrStr);
          for (const [ak, av] of Object.entries(attrs)) {
            node.setAttribute(ak, av);
          }
          if (tagName === 'option' && Object.prototype.hasOwnProperty.call(attrs, 'selected')) {
            const parent = stack[stack.length - 1];
            if (parent && parent.tagName === 'SELECT') {
              parent.value = attrs.value != null ? attrs.value : '';
            }
          }
          stack[stack.length - 1].appendChild(node);
          if (!selfClose) {
            stack.push(node);
          }
        }
        const tail = html.slice(lastIndex);
        if (tail && stack.length > 0) {
          stack[stack.length - 1]._text += decodeHtmlAttr(tail);
        }
      }
    });

    Object.defineProperty(el, 'textContent', {
      get() {
        return this._text + this.children.map(c => c.textContent).join('');
      },
      set(v) {
        this._text = String(v == null ? '' : v);
        this._html = '';
        this.children = [];
      }
    });

    return el;
  }

  const doc = {
    activeElement: null,
    _listeners: {},
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { if (this._listeners[type]) this._listeners[type] = this._listeners[type].filter(f => f !== fn); },
    createElement(tag) { return makeEl(tag, doc); },
    getElementById(id) { return this.body.querySelector(`#${id}`); },
    querySelector(sel) { return this.body.querySelector(sel); },
    querySelectorAll(sel) { return this.body.querySelectorAll(sel); }
  };
  doc.body = makeEl('body', doc);
  return doc;
}

// ---------------------------------------------------------------------------
// Minimal test runner
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const failures = [];

function runTest(group, name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${group} :: ${name}`);
  } catch (err) {
    failed += 1;
    failures.push({ group, name, err });
    console.error(`  [FAIL] ${group} :: ${name}\n    ${err && err.stack ? err.stack : err}`);
  }
}

// ===========================================================================
// Group 1: DirectoryTreeUnit
// ===========================================================================
console.log('\n[Group 1] DirectoryTreeUnit');

runTest('DirectoryTreeUnit', 'flat mode renders headerSlotHtml, default items, and custom renderItemHtml', () => {
  const flatHtml = renderDirectoryTreeHtml({
    mode: 'flat',
    headerSlotHtml: '<div class="aw-dir-hdr-slot">已收录 2 / 3</div>',
    pickAttrName: 'data-aw-custom-pick',
    items: [
      { id: 'a', title: '生之雨', subtitle: '常见', active: true, iconHtml: '<i>*</i>', badgeHtml: '<span class="aw-pill">增</span>' },
      { id: 'b', title: '赤潮', locked: true, muted: true }
    ]
  });
  assert.ok(flatHtml.includes('<div class="aw-dir-hdr-slot">已收录 2 / 3</div>'), 'headerSlotHtml present');
  assert.ok(flatHtml.includes('data-aw-custom-pick="a"'), 'custom pickAttrName applied');
  assert.ok(flatHtml.includes('aw-codex-item--sel'), 'active item gets selected class');
  assert.ok(flatHtml.includes('aria-pressed="true"'), 'active item gets aria-pressed=true');
  assert.ok(flatHtml.includes('aw-codex-item--locked'), 'locked item gets locked class');
  assert.ok(flatHtml.includes('data-aw-dir-muted="1"'), 'muted item gets muted attr');

  const customHtml = renderDirectoryTreeHtml({
    mode: 'flat',
    items: [{ id: 'x', name: '自定义项' }],
    renderItemHtml: (it, idx) => `<button type="button" data-aw-dir-pick="${it.id}">#${idx}:${it.name}</button>`
  });
  assert.ok(customHtml.includes('#0:自定义项'), 'custom renderItemHtml used');
});

runTest('DirectoryTreeUnit', 'grouped-tree renders headers, aria-expanded, toggles collapse and hides items', () => {
  const doc = createMockDocument();
  const host = doc.createElement('div');
  const unit = createDirectoryTreeUnit({ mode: 'grouped-tree' });
  const toggled = [];

  const groupsData = [
    {
      id: 'natural',
      label: '自然系',
      items: [
        { id: 'c1', title: '霞翼蝶', active: true },
        { id: 'c2', title: '苔背龟' }
      ]
    },
    {
      id: 'elemental',
      label: '元素系',
      items: [{ id: 'c3', title: '风沙灵' }]
    }
  ];

  const renderTree = () => unit.mount(host, {
    groups: groupsData,
    onToggleGroup: gid => toggled.push(gid)
  });

  let listEl = renderTree();
  let hdrs = listEl.querySelectorAll('.aw-dir-group-hdr');
  assert.strictEqual(hdrs.length, 2, 'renders 2 group headers');
  assert.strictEqual(hdrs[0].getAttribute('aria-expanded'), 'true');
  assert.strictEqual(listEl.querySelectorAll('[data-aw-dir-pick]').length, 3, 'all 3 items visible initially');

  // Click first group header to collapse
  listEl.onclick({ target: hdrs[0], stopPropagation() {} });
  assert.deepStrictEqual(toggled, ['natural'], 'onToggleGroup called with group id');
  assert.strictEqual(unit.collapsedGroups.has('natural'), true, 'unit tracks collapsed state');

  listEl = renderTree();
  hdrs = listEl.querySelectorAll('.aw-dir-group-hdr');
  assert.strictEqual(hdrs[0].getAttribute('aria-expanded'), 'false', 'collapsed header has aria-expanded=false');
  assert.strictEqual(hdrs[1].getAttribute('aria-expanded'), 'true', 'expanded header stays aria-expanded=true');
  assert.strictEqual(listEl.querySelectorAll('[data-aw-dir-pick]').length, 1, 'collapsed group items are hidden');
  assert.strictEqual(listEl.querySelector('[data-aw-dir-pick="c1"]'), null, 'c1 hidden when natural collapsed');
  assert.ok(listEl.querySelector('[data-aw-dir-pick="c3"]'), 'c3 still visible');
});

runTest('DirectoryTreeUnit', 'mountOrUpdateDirectoryTree preserves scrollTop = 185 across re-renders', () => {
  const doc = createMockDocument();
  const host = doc.createElement('div');
  const items = Array.from({ length: 12 }, (_, i) => ({ id: `it-${i}`, title: `条目 ${i}`, active: i === 0 }));

  const firstList = mountOrUpdateDirectoryTree(host, { mode: 'flat', items });
  const firstButton = firstList.querySelector('[data-aw-dir-pick="it-0"]');
  firstList.scrollTop = 185;
  const originalQuerySelectorAll = firstList.querySelectorAll.bind(firstList);
  let selectionFullScanCalls = 0;
  firstList.querySelectorAll = selector => {
    if (selector === '[data-aw-dir-pick]') selectionFullScanCalls += 1;
    return originalQuerySelectorAll(selector);
  };

  const updatedList = mountOrUpdateDirectoryTree(firstList, {
    mode: 'flat',
    items: items.map((it, i) => Object.assign({}, it, { active: i === 5 }))
  });
  assert.strictEqual(updatedList, firstList, 'selection-only update reuses the list node');
  assert.strictEqual(updatedList.querySelector('[data-aw-dir-pick="it-0"]'), firstButton, 'selection-only update reuses item nodes');
  assert.strictEqual(firstButton.getAttribute('aria-pressed'), 'false');
  assert.strictEqual(firstButton.getAttribute('aria-current'), null);
  assert.strictEqual(updatedList.querySelector('[data-aw-dir-pick="it-5"]').getAttribute('aria-current'), 'true');
  assert.strictEqual(selectionFullScanCalls, 0, 'selection-only update never scans or rebinds the full directory');
  assert.strictEqual(updatedList.scrollTop, 185, 'incremental update preserves exact scrollTop = 185');

  const changedList = mountOrUpdateDirectoryTree(firstList, {
    mode: 'flat',
    items: items.map((it, i) => Object.assign({}, it, { active: i === 5, title: i === 0 ? 'changed' : it.title }))
  });
  assert.strictEqual(changedList, firstList, 'list shell remains stable when content changes');
  assert.notStrictEqual(changedList.querySelector('[data-aw-dir-pick="it-0"]'), firstButton, 'content changes still rebuild item nodes');
});

runTest('DirectoryTreeUnit', 'empty state renders empty message and fires onReset when reset button clicked', () => {
  const doc = createMockDocument();
  const host = doc.createElement('div');
  let resetCalls = 0;

  const listEl = mountOrUpdateDirectoryTree(host, {
    mode: 'flat',
    items: [],
    emptyText: '没有匹配的天象条目。',
    resetActionHtml: '<button type="button" class="aw-chip" data-aw-dir-reset="1">重置筛选</button>',
    onReset: () => { resetCalls += 1; }
  });

  assert.ok(listEl.innerHTML.includes('没有匹配的天象条目。'), 'renders custom emptyText');
  const resetBtn = listEl.querySelector('[data-aw-dir-reset="1"]');
  assert.ok(resetBtn, 'reset button exists');
  listEl.onclick({ target: resetBtn, stopPropagation() {} });
  assert.strictEqual(resetCalls, 1, 'onReset callback fired');
});

runTest('DirectoryTreeUnit', 'ArrowDown / ArrowUp keyboard navigation advances selection and focuses target', () => {
  const doc = createMockDocument();
  const host = doc.createElement('div');
  const baseItems = [
    { id: 'alpha', title: '甲' },
    { id: 'beta', title: '乙' },
    { id: 'gamma', title: '丙' }
  ];
  let selected = 'alpha';
  const history = [];

  const mountWithSel = () => mountOrUpdateDirectoryTree(host, {
    mode: 'flat',
    items: baseItems.map(it => Object.assign({}, it, { active: it.id === selected })),
    onSelect: id => {
      selected = id;
      history.push(id);
    }
  });

  let listEl = mountWithSel();
  let prevented = false;
  listEl.onkeydown({ key: 'ArrowDown', preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.strictEqual(prevented, true, 'ArrowDown calls preventDefault');
  assert.strictEqual(selected, 'beta', 'ArrowDown moves from alpha to beta');
  assert.strictEqual(listEl.querySelector('[data-aw-dir-pick="beta"]').focused, true, 'beta button focused');

  listEl = mountWithSel();
  listEl.onkeydown({ key: 'ArrowDown', preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(selected, 'gamma', 'ArrowDown moves from beta to gamma');

  listEl = mountWithSel();
  listEl.onkeydown({ key: 'ArrowDown', preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(selected, 'gamma', 'ArrowDown clamps at last item');

  listEl = mountWithSel();
  listEl.onkeydown({ key: 'ArrowUp', preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(selected, 'beta', 'ArrowUp moves back from gamma to beta');

  assert.deepStrictEqual(history, ['beta', 'gamma', 'gamma', 'beta']);

  // Locked state suppresses selection
  const lockedList = mountOrUpdateDirectoryTree(host, {
    mode: 'flat',
    items: baseItems.map(it => Object.assign({}, it, { active: it.id === selected })),
    isLocked: () => true,
    onSelect: id => { history.push(`locked:${id}`); }
  });
  lockedList.onkeydown({ key: 'ArrowUp', preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(history.length, 4, 'locked tree ignores ArrowUp');
});

// ===========================================================================
// Group 2: NDimViewUnit
// ===========================================================================
console.log('\n[Group 2] NDimViewUnit');

runTest('NDimViewUnit', 'computePolygonRadarGeometry handles n = 3, 4, 5, 6, 8 with exact coordinates and symmetry', () => {
  for (const n of [3, 4, 5, 6, 8]) {
    const dims = Array.from({ length: n }, (_, i) => ({
      id: `d${i}`,
      label: `维${i}`,
      current: 20 + ((i * 15) % 80),
      min: 30,
      max: 70
    }));
    const geom = computePolygonRadarGeometry(dims);
    assert.strictEqual(geom.n, n, `n=${n} count`);
    assert.strictEqual(geom.vertices.length, n, `n=${n} vertices length`);
    assert.strictEqual(geom.ringPolygons.length, 4, `n=${n} has 4 default rings`);
    for (const ring of geom.ringPolygons) {
      assert.strictEqual(ring.points.split(' ').length, n, `n=${n} ring ${ring.pct}% has ${n} points`);
    }
    assert.strictEqual(geom.targetMidPolygon.split(' ').length, n, `n=${n} targetMidPolygon has ${n} points`);
    assert.strictEqual(geom.valuePolygon.split(' ').length, n, `n=${n} valuePolygon has ${n} points`);
  }

  // n = 3 exact classic triangle label coordinates
  const tri = computePolygonRadarGeometry([
    { id: 'safe', label: '环境安全', current: 80, min: 50, max: 90 },
    { id: 'mana', label: '魔力浓度', current: 60, min: 40, max: 80 },
    { id: 'intensity', label: '气候烈度', current: 35, min: 10, max: 50 }
  ]);
  assert.deepStrictEqual(tri.labelPositions, [
    { x: 62, y: 13, anchor: 'middle' },
    { x: 108, y: 96, anchor: 'middle' },
    { x: 16, y: 96, anchor: 'middle' }
  ], 'n=3 label coordinates match (62,13), (108,96), (16,96)');

  // n = 3 with creature vertexOrder [0, 2, 1]: top=安全, bottom-right=烈度, bottom-left=魔力
  const creatureTri = computePolygonRadarGeometry([
    { id: 'safe', label: '环境安全', current: 80, min: 50, max: 90 },
    { id: 'mana', label: '魔力浓度', current: 60, min: 40, max: 80 },
    { id: 'intensity', label: '气候烈度', current: 35, min: 10, max: 50 }
  ], { vertexOrder: [0, 2, 1] });
  assert.strictEqual(creatureTri.vertices[0].dim.label, '环境安全', 'vertex 0 is 环境安全 (top)');
  assert.strictEqual(creatureTri.vertices[1].dim.label, '气候烈度', 'vertex 1 is 气候烈度 (bottom-right)');
  assert.strictEqual(creatureTri.vertices[2].dim.label, '魔力浓度', 'vertex 2 is 魔力浓度 (bottom-left)');
  assert.ok(creatureTri.vertices[0].outerY < creatureTri.cy, 'vertex 0 is above center');
  assert.ok(creatureTri.vertices[1].outerX > creatureTri.cx && creatureTri.vertices[1].outerY > creatureTri.cy, 'vertex 1 is bottom-right');
  assert.ok(creatureTri.vertices[2].outerX < creatureTri.cx && creatureTri.vertices[2].outerY > creatureTri.cy, 'vertex 2 is bottom-left');

  // n = 4 regular diamond (top / right / bottom / left)
  const quad = computePolygonRadarGeometry([
    { label: '光照', current: 70, min: 40, max: 80 },
    { label: '湿度', current: 50, min: 30, max: 70 },
    { label: '地脉', current: 90, min: 60, max: 100 },
    { label: '酸碱', current: 40, min: 20, max: 60 }
  ]);
  assert.strictEqual(quad.vertices[0].outerX, 62);
  assert.strictEqual(quad.vertices[0].outerY, 20);
  assert.strictEqual(quad.vertices[1].outerX, 104);
  assert.strictEqual(quad.vertices[1].outerY, 62);
  assert.strictEqual(quad.vertices[2].outerX, 62);
  assert.strictEqual(quad.vertices[2].outerY, 104);
  assert.strictEqual(quad.vertices[3].outerX, 20);
  assert.strictEqual(quad.vertices[3].outerY, 62);
  assert.deepStrictEqual(
    quad.labelPositions.map(p => p.anchor),
    ['middle', 'start', 'middle', 'end'],
    'n=4 text-anchor symmetry (top/right/bottom/left)'
  );

  // n = 6 regular hexagon symmetry and anchors
  const hex = computePolygonRadarGeometry(
    Array.from({ length: 6 }, (_, i) => ({ label: `轴${i}`, current: 50, min: 20, max: 80 }))
  );
  for (let i = 0; i < 3; i++) {
    const a = hex.vertices[i];
    const b = hex.vertices[i + 3];
    assert.ok(Math.abs((a.outerX + b.outerX) / 2 - hex.cx) < 0.2, `hex opposite vertices ${i}/${i + 3} X symmetric`);
    assert.ok(Math.abs((a.outerY + b.outerY) / 2 - hex.cy) < 0.2, `hex opposite vertices ${i}/${i + 3} Y symmetric`);
  }
  assert.deepStrictEqual(
    hex.labelPositions.map(p => p.anchor),
    ['middle', 'start', 'start', 'middle', 'end', 'end'],
    'n=6 text-anchor automatically sets start on right and end on left'
  );

  // n < 3 safe empty return
  const tiny = computePolygonRadarGeometry([{ label: '单维', current: 50 }]);
  assert.strictEqual(tiny.vertices.length, 0);
  assert.strictEqual(tiny.valuePolygon, '');
});

runTest('NDimViewUnit :: null axes and pending gates stay neutral without NaN or null ranges', 'unknown readings keep the SVG shape and render pending gates with detail tooltips', () => {
  const html = renderNDimViewHtml({
    renderer: 'polygon-radar',
    theme: 'journal',
    formula: 'P = —（伴生轨 · 本轮未评估概率）',
    dimensions: [
      { label: '环境安全', current: null, min: null, max: null, ok: null, displayValue: '—', status: '不限 待定' },
      { label: '魔力浓度', current: 42, min: 0, max: 100, ok: true },
      { label: '气候烈度', current: null, min: null, max: null, ok: null, displayValue: '—', status: '不限 待定' }
    ],
    gates: [
      { id: 'geography', label: '地理', ok: true, detail: '命中世界书记载的地点' },
      { id: 'site', label: '站点／生境', ok: null, detail: '本轮尚未取得站点评估' },
      { id: 'size', label: '体型空间', ok: false, detail: '空间不足' },
      { id: 'period', label: '时段休眠', ok: null, detail: '时段待确认' }
    ],
    tips: ['记载分布：白港。']
  });
  assert.ok(html.includes('<svg') && html.includes('aw-radar-panel'), 'null readings still render the full radar');
  assert.ok(html.includes('— / 不限 待定'), 'null ranges render a neutral unlimited status');
  assert.ok(html.includes('data-aw-gate-state="pending"') && html.includes('title="本轮尚未取得站点评估"'), 'pending gates are neutral and expose detail');
  assert.ok(!html.includes('NaN') && !html.includes('null–null'), 'null readings never leak NaN or null ranges');
});

runTest('NDimViewUnit', 'renderNDimViewHtml renders polygon-radar, vertical-gauges, horizontal-tracks, and matrix-grid', () => {
  // 1. polygon-radar
  const radarHtml = renderNDimViewHtml({
    renderer: 'polygon-radar',
    theme: 'journal',
    formula: 'P = 24.5%',
    dimensions: [
      { id: 'safe', label: '环境安全', current: 72, min: 40, max: 90, ok: true },
      { id: 'mana', label: '魔力浓度', current: 64, min: 50, max: 85, ok: true },
      { id: 'intensity', label: '气候烈度', current: 82, min: 10, max: 60, ok: false }
    ],
    vertexOrder: [0, 2, 1],
    gates: [
      { label: '地貌大区', ok: true },
      { label: '时段休眠', ok: false }
    ],
    tips: ['夜间前往高魔区域可提高概率'],
    tipsTitle: '如何提高遇见概率'
  });
  assert.ok(radarHtml.includes('class="aw-radar-panel aw-radar-panel--journal"'), 'polygon-radar renders .aw-radar-panel');
  assert.ok(radarHtml.includes('<svg viewBox="0 0 124 124"'), 'polygon-radar renders SVG');
  assert.ok(radarHtml.includes('class="aw-axis-track"'), 'polygon-radar renders .aw-axis-track');
  assert.ok(radarHtml.includes('✓ 地貌大区') && radarHtml.includes('✕ 时段休眠'), 'polygon-radar renders gates');
  assert.ok(radarHtml.includes('class="aw-radar-tips"') && radarHtml.includes('夜间前往高魔区域可提高概率'), 'polygon-radar renders tips');

  // collapsed toggle returns toggle button only
  const collapsedHtml = renderNDimViewHtml({
    renderer: 'polygon-radar',
    toggle: { expanded: false, labelHtml: '◎ 雷达' },
    dimensions: [
      { label: 'A', current: 50 },
      { label: 'B', current: 50 },
      { label: 'C', current: 50 }
    ]
  });
  assert.ok(collapsedHtml.includes('aw-radar-toggle') && !collapsedHtml.includes('<svg'), 'collapsed toggle hides SVG');

  // 2. vertical-gauges (n = 4 and n = 5)
  const makeGauges = count => renderNDimViewHtml({
    renderer: 'vertical-gauges',
    theme: 'archive',
    title: '现象蓄压',
    cue: '风切半岛即将迎来季风转折',
    dimensions: Array.from({ length: count }, (_, i) => ({
      id: `slot_${i}`,
      label: `槽${i}`,
      value: 25 + i * 15,
      threshold: 82,
      trend: i % 2 === 0 ? 'rising' : 'falling',
      focused: i === 1
    }))
  });
  const g4 = makeGauges(4);
  const g5 = makeGauges(5);
  assert.ok(g4.includes('--aw-gauge-count:4'), 'n=4 sets --aw-gauge-count:4');
  assert.ok(g5.includes('--aw-gauge-count:5'), 'n=5 sets --aw-gauge-count:5');
  assert.ok(g4.includes('data-aw-pressure-slot="slot_0"'), 'vertical-gauges sets data-aw-pressure-slot');
  assert.ok(g4.includes('<i style="height:25%;'), 'vertical-gauges renders bar fill <i style="height:...">');
  assert.ok(g4.includes('<b style="bottom:82%"'), 'vertical-gauges renders threshold marker <b style="bottom:...">');
  assert.ok(g4.includes('class="aw-note-muted aw-phenology-cue"'), 'vertical-gauges renders .aw-phenology-cue');
  assert.strictEqual((g5.match(/data-aw-pressure-slot="/g) || []).length, 5, 'n=5 renders 5 pressure slots');

  // 3. horizontal-tracks (detail + subregion)
  const detailTracks = renderNDimViewHtml({
    renderer: 'horizontal-tracks',
    variant: 'detail',
    dimensions: [
      { id: 'temp', label: '寒暖', value: 42, fillMod: 'temp', trend: '↑' },
      { id: 'humid', label: '干湿', value: 68, fillMod: 'humid', trend: '→' },
      { id: 'mana', label: '魔潮', value: 85, fillMod: 'mana', trend: '↑' }
    ],
    stepper: {
      visible: true,
      attrName: 'data-aw-bias-axis',
      step: 10,
      axes: [
        { id: 'temp', label: '寒暖', bias: 10 },
        { id: 'mana', label: '魔潮', bias: -10 }
      ]
    }
  });
  assert.ok(detailTracks.includes('class="aw-mage-row aw-mage-stepper"'), 'detail horizontal-tracks renders .aw-mage-stepper');
  assert.ok(detailTracks.includes('data-aw-bias-axis="temp:+10"'), 'stepper renders [data-aw-bias-axis] controls');
  assert.ok(detailTracks.includes('data-aw-bias-axis="reset:0"'), 'stepper renders reset button');

  const subregTracks = renderNDimViewHtml({
    renderer: 'horizontal-tracks',
    variant: 'subregion',
    dimensions: [
      { id: 'temp', label: '寒', value: 30, fillMod: 'temp' },
      { id: 'humid', label: '湿', value: 77, fillMod: 'humid' }
    ]
  });
  assert.ok(subregTracks.includes('class="aw-subreg-bars aw-subreg-axes"'), 'subregion variant renders .aw-subreg-axes');
  assert.ok(subregTracks.includes('aw-subreg-bar-fill--humid'), 'subregion variant applies fillMod');

  // 4. matrix-grid (n = 8)
  const unit = createNDimViewUnit({ theme: 'journal' });
  const matrixHtml = unit.renderHtml({
    renderer: 'matrix-grid',
    dimensions: Array.from({ length: 8 }, (_, i) => ({
      id: `m_${i}`,
      label: `指标${i + 1}`,
      value: 10 + i * 11,
      ok: i !== 6,
      status: i === 6 ? '偏高' : '适宜'
    }))
  });
  assert.ok(matrixHtml.includes('class="aw-ndim-matrix-grid aw-radar-panel--journal"'), 'matrix-grid renders .aw-ndim-matrix-grid');
  assert.strictEqual((matrixHtml.match(/class="aw-ndim-matrix-card/g) || []).length, 8, 'matrix-grid renders 8 cells');
  assert.ok(matrixHtml.includes('data-aw-ndim-id="m_7"'), 'matrix-grid attaches data-aw-ndim-id');
});

// ===========================================================================
// Group 3: SegmentedPolicyUnit & StructuredLoreArticleUnit
// ===========================================================================
console.log('\n[Group 3] SegmentedPolicyUnit & StructuredLoreArticleUnit');

runTest('SegmentedPolicyUnit', 'renders 降权/常态/增权 + 暂退, honors mute & lock, and fires click callbacks', () => {
  const doc = createMockDocument();
  const host = doc.createElement('div');
  const events = [];
  let locked = false;

  host.innerHTML = renderSegmentedPolicyHtml({
    mode: 'up',
    muted: false,
    ariaLabel: '抽样权重'
  });
  assert.ok(host.innerHTML.includes('>降权</button>'));
  assert.ok(host.innerHTML.includes('>常态</button>'));
  assert.ok(host.innerHTML.includes('>增权</button>'));
  assert.ok(host.innerHTML.includes('>暂退</button>'));
  const upBtn = host.querySelector('[data-aw-policy-mode="up"]');
  assert.ok(upBtn.classList.contains('aw-seg-btn--on'), 'active mode button highlighted');
  assert.strictEqual(upBtn.getAttribute('aria-pressed'), 'true');

  bindSegmentedPolicyEvents(host, {
    isLocked: () => locked,
    onModeChange: mode => events.push(`mode:${mode}`),
    onMuteToggle: () => events.push('mute')
  });

  host.querySelector('[data-aw-policy-mode="down"]').onclick({ stopPropagation() {} });
  host.querySelector('[data-aw-policy-mode="normal"]').onclick({ stopPropagation() {} });
  host.querySelector('[data-aw-policy-mode="mute"]').onclick({ stopPropagation() {} });
  assert.deepStrictEqual(events, ['mode:down', 'mode:normal', 'mute'], 'generic mode/mute callbacks fire');

  // Locked state suppresses clicks
  locked = true;
  host.querySelector('[data-aw-policy-mode="up"]').onclick({ stopPropagation() {} });
  host.querySelector('[data-aw-policy-mode="mute"]').onclick({ stopPropagation() {} });
  assert.strictEqual(events.length, 3, 'locked segmented policy ignores clicks');

  // Exclusive with mute + custom attribute names
  host.innerHTML = renderSegmentedPolicyHtml({
    mode: 'up',
    muted: true,
    exclusiveWithMute: true,
    entryValue: '生之雨',
    downAttr: 'data-aw-cx-ban',
    normalAttr: 'data-aw-cx-norm',
    upAttr: 'data-aw-cx-chase',
    muteAttr: 'data-aw-cx-mute'
  });
  assert.strictEqual(host.querySelector('[data-aw-cx-chase="生之雨"]').classList.contains('aw-seg-btn--on'), false, 'exclusiveWithMute clears active weight when muted');
  assert.ok(host.querySelector('[data-aw-cx-mute="生之雨"]').classList.contains('aw-seg-btn--mute-on'), 'mute button active');
  assert.ok(host.innerHTML.includes('>已退</button>'), 'muted label switches to 已退');

  const customEvents = [];
  bindSegmentedPolicyEvents(host, {
    downAttr: 'data-aw-cx-ban',
    normalAttr: 'data-aw-cx-norm',
    upAttr: 'data-aw-cx-chase',
    muteAttr: 'data-aw-cx-mute',
    onModeChange: (mode, val) => customEvents.push(`${mode}:${val}`),
    onMuteToggle: btn => customEvents.push(`mute:${btn.getAttribute('data-aw-cx-mute')}`)
  });
  host.querySelector('[data-aw-cx-ban="生之雨"]').onclick({ stopPropagation() {} });
  host.querySelector('[data-aw-cx-mute="生之雨"]').onclick({ stopPropagation() {} });
  assert.deepStrictEqual(customEvents, ['down:生之雨', 'mute:生之雨']);

  // Also sanity-check declarative filters helper
  const fltHost = doc.createElement('div');
  const fltEvents = [];
  fltHost.innerHTML = renderDeclarativeFiltersHtml([
    { id: 'all', label: '全部', active: true },
    { type: 'select', key: 'rarity', label: '稀有度', value: 'rare', options: [['all', '全部'], ['rare', '稀有']] }
  ]);
  bindDeclarativeFiltersEvents(fltHost, {
    onChipClick: id => fltEvents.push(`chip:${id}`),
    onSelectChange: (k, v) => fltEvents.push(`sel:${k}=${v}`)
  });
  fltHost.querySelector('[data-aw-filter-chip="all"]').onclick({ stopPropagation() {} });
  const sel = fltHost.querySelector('[data-aw-filter-select="rarity"]');
  sel.value = 'all';
  sel.onchange({});
  assert.deepStrictEqual(fltEvents, ['chip:all', 'sel:rarity=all']);
});

runTest('StructuredLoreArticleUnit', 'formatCreatureSections groups nested 能力/材料价值 without empty parent headings and renders fragment masks', () => {
  const entry = {
    name: '霞翼蝶',
    fragments: [
      { key: 'core', label: '核心定义', group: 'field', text: '栖息于晨雾林间的微光鳞翅目魔物。' },
      { key: 'ability_0', label: '能力', group: 'ability', name: '霞光迷幕', text: '振翅散播折射微尘，扰乱视觉追踪。' },
      { key: 'ability_1', label: '能力', group: 'ability', name: '花粉安抚', text: '温和花粉可缓解旅人焦躁。' },
      { key: 'drop_0', label: '材料价值', group: 'drop', name: '霞鳞粉', text: '炼金光学药剂辅料。' },
      { key: 'drop_1', label: '材料价值', group: 'drop', name: '虹膜翼膜', text: '轻质魔导灯罩素材。' }
    ]
  };

  // Hidden / partial peek mode
  const hiddenHtml = formatCreatureSections(entry, 'journal', {
    mode: 'peek',
    canReveal: true,
    encounter: { core: true },
    peek: new Set(['ability_0'])
  });
  assert.strictEqual((hiddenHtml.match(/data-aw-creature-section="能力"/g) || []).length, 1, '能力 rendered as single grouped section');
  assert.strictEqual((hiddenHtml.match(/data-aw-creature-section="材料价值"/g) || []).length, 1, '材料价值 rendered as single grouped section');
  assert.strictEqual((hiddenHtml.match(/<section /g) || []).length, 3, 'exact 3 sections (核心定义, 能力, 材料价值), no split sub-headings');
  assert.ok(hiddenHtml.includes('data-aw-creature-fragment="ability_0" data-aw-creature-fragment-state="peek"'), 'peeked ability revealed');
  assert.ok(hiddenHtml.includes('霞光迷幕'), 'peeked ability name visible');
  assert.ok(hiddenHtml.includes('data-aw-creature-fragment="ability_1" data-aw-creature-fragment-state="hidden"'), 'unrevealed ability masked');
  assert.ok(!hiddenHtml.includes('花粉安抚'), 'hidden ability text is not leaked');
  assert.ok(!hiddenHtml.includes('霞鳞粉'), 'hidden drop text is not leaked');
  assert.ok(hiddenHtml.includes('class="aw-creature-mask"'), 'mask span rendered for hidden fragments');

  // browseAll mode reveals all nested children
  const browseHtml = formatCreatureSections(entry, 'parchment', { browseAll: true });
  assert.ok(browseHtml.includes('aw-lore-scroll-div'), 'parchment theme adds scroll divider');
  assert.ok(browseHtml.includes('霞光迷幕') && browseHtml.includes('花粉安抚') && browseHtml.includes('霞鳞粉') && browseHtml.includes('虹膜翼膜'), 'browseAll reveals all nested children');
});

runTest('StructuredLoreArticleUnit', 'formatLoreSections and formatLoreJournalHtml parse sections, strip <%# ... %>, and support themes', () => {
  const raw = [
    '<%# workshop:meta=secret_should_strip %>',
    '气象-生之雨:',
    '天象层级: 地方气候',
    '图鉴配图: https://example.com/rain.png',
    '景象: 温润翠绿的雨丝洒满原野。',
    '旅人手记: 淋过这场雨的伤口会更快结痂。',
    '旅途钩子: 雨停后苔藓间会冒出荧光芽。'
  ].join('\n');

  const journalSec = formatLoreSections(raw, '生之雨', '', 'journal');
  assert.ok(!journalSec.includes('secret_should_strip'), 'strips <%# ... %> workshop metadata');
  assert.ok(!journalSec.includes('图鉴配图'), 'omits illustration key from body');
  assert.ok(journalSec.includes('aw-lore-meta') && journalSec.includes('地方气候'), 'renders meta block');
  assert.ok(journalSec.includes('◈ 景象') && journalSec.includes('温润翠绿的雨丝'), 'renders scene section');
  assert.ok(journalSec.includes('aw-lore-quote') && journalSec.includes('✦ 旅人手记'), 'renders quote section');
  assert.ok(journalSec.includes('aw-lore-hook') && journalSec.includes('⚑ 旅途钩子'), 'renders hook section');

  const archiveSec = formatLoreSections(raw, '生之雨', '', 'archive');
  assert.ok(archiveSec.includes('<table class="aw-lore-table">'), 'archive theme renders meta table');

  const journalEntryHtml = formatLoreJournalHtml({ name: '生之雨', content: raw }, 'parchment');
  assert.ok(!journalEntryHtml.includes('secret_should_strip'), 'journal html strips workshop metadata');
  assert.ok(journalEntryHtml.includes('aw-mj-scroll-div'), 'parchment journal html renders divider');
  assert.ok(journalEntryHtml.includes('aw-mj-quote') && journalEntryHtml.includes('aw-mj-hook'), 'journal html renders quote and hook');
});

// ===========================================================================
// Group 4: CodexPageRegistry
// ===========================================================================
console.log('\n[Group 4] CodexPageRegistry');

runTest('CodexPageRegistry', 'SDK red dot stays inside its icon tab and unchanged renders preserve the button', () => {
  const doc = createMockDocument();
  doc.head = doc.createElement('head');
  const host = { document: doc, localStorage: { getItem: () => '1', setItem() {} } };
  const ctrl = createMapUiController(host, {});
  const sdk = host.AstariaWeather.ui;
  const id = 'sdk_archive';
  let ctx, dot = false, next = false;
  try {
    Object.assign(ctrl.UI, { doc, codexModal: doc.createElement('div'), codexOpen: true, codexDomain: id });
    assert.strictEqual(sdk.registerCodexPage({ id, label: '卷宗', iconKey: 'book_tome',
      hasRedDot: () => dot, render(c) { ctx = c; dot = next; } }), true);
    const tabs = ctrl.UI.codexModal._awShell.domainTabs;
    const button = () => tabs.querySelector(`[data-aw-cx-domain="${id}"]`);
    for (next of [false, true, false]) {
      ctx.requestRender(true);
      const tab = button();
      assert.strictEqual(tab.getAttribute('title'), '卷宗');
      assert.strictEqual(tab.textContent, '卷宗');
      assert.ok(tab.querySelector('svg'));
      assert.strictEqual(tab.querySelectorAll('.aw-red-dot').length, Number(next));
      if (next) assert.strictEqual(tab.querySelector('[data-aw-red-dot="1"]').parentNode, tab);
      ctx.requestRender(true);
      assert.strictEqual(button(), tab, 'same tab signature must preserve DOM identity');
    }
  } finally {
    ctrl.UI.codexOpen = false;
    sdk.unregisterCodexPage(id);
    ctrl.destroy();
  }
});

runTest('CodexPageRegistry', 'dynamic 4th declarative page, openCodexForTerm, search isolation, idempotency, subviewStack, and Error Boundary', () => {
  const doc = createMockDocument();
  const codexModal = doc.createElement('div');
  doc.body.appendChild(codexModal);

  const UI = {
    doc,
    codexOpen: true,
    codexDomain: 'weather',
    codexTheme: 'journal',
    codexSearch: '',
    codexSelectedName: '',
    codexDevOpen: false,
    codexCovenantOpen: false,
    creatureCodex: {
      search: '',
      selected: '',
      category: 'all',
      level: 'all',
      status: 'all'
    }
  };

  let registry = null;
  let shell = null;
  let renderAllCalls = 0;
  let renderCodexCalls = 0;

  const renderCodex = () => {
    shell = ensureWorkbenchShell(codexModal, {
      doc,
      UI,
      pageRegistry: registry,
      activeDomain: UI.codexDomain,
      onDomainSwitch: domain => {
        registry.clearSubviews();
        UI.codexDomain = domain;
        renderCodex();
      },
      onSearchInput: val => {
        registry.handleSearchInput(val);
      }
    });
    registry.renderActivePage(shell);
    shell.syncTabs();
  };

  registry = createCodexPageRegistry({
    UI,
    requestRender: () => renderCodex(),
    renderCodexModal: () => { renderCodexCalls += 1; renderCodex(); },
    renderAll: () => { renderAllCalls += 1; renderCodex(); }
  });

  // Register 3 built-in mock pages
  registry.registerPage({
    id: 'weather',
    label: '天象',
    order: 10,
    render(ctx, sh, pageState) {
      sh.filtersDiv.style.display = 'flex';
      sh.searchInp.value = ctx.UI.codexSearch || pageState.search || '';
      sh.headDiv.innerHTML = '<div class="aw-card-title">天象图鉴</div>';
      sh.bodyDiv.innerHTML = `<div class="aw-weather-mock" data-aw-weather-sel="${ctx.UI.codexSelectedName || ''}">weather:${ctx.UI.codexSearch || ''}</div>`;
    }
  });
  registry.registerPage({
    id: 'creature',
    label: '生物',
    order: 20,
    render(ctx, sh) {
      sh.filtersDiv.style.display = 'flex';
      sh.searchInp.value = ctx.UI.creatureCodex.search || '';
      sh.headDiv.innerHTML = '<div class="aw-card-title">生物图鉴</div>';
      sh.bodyDiv.innerHTML = `<div class="aw-creature-mock">creature:${ctx.UI.creatureCodex.search || ''}</div>`;
    }
  });
  registry.registerPage({
    id: 'phenology',
    label: '现象',
    order: 30,
    render(ctx, sh) {
      sh.filtersDiv.style.display = 'none';
      sh.headDiv.innerHTML = '<div class="aw-card-title">现象</div>';
      sh.bodyDiv.innerHTML = '<div class="aw-phenology-mock">phenology</div>';
    }
  });

  renderCodex();
  assert.strictEqual(shell.domainTabs.querySelectorAll('[data-aw-cx-domain]').length, 3, 'starts with 3 tabs');

  // Dynamically register declarative 4th page: alchemy_herbs (灵草)
  const herbsCatalog = [
    {
      id: '月光草',
      title: '月光草',
      groupId: 'alpine',
      tags: '高寒 夜光 炼金',
      dims: [
        { id: 'light', label: '光照', current: 25, min: 10, max: 40, ok: true },
        { id: 'water', label: '湿度', current: 65, min: 50, max: 80, ok: true },
        { id: 'ley', label: '地脉', current: 82, min: 60, max: 95, ok: true },
        { id: 'ph', label: '酸碱', current: 48, min: 35, max: 65, ok: true }
      ],
      content: '景象: 银白色叶片在弦月下泛起微芒。\n旅人手记: 采摘时需用骨刀切根。'
    },
    {
      id: '霜露花',
      title: '霜露花',
      groupId: 'alpine',
      tags: '高寒 冰霜',
      dims: [
        { id: 'light', label: '光照', current: 40, min: 20, max: 60, ok: true },
        { id: 'water', label: '湿度', current: 55, min: 40, max: 70, ok: true },
        { id: 'ley', label: '地脉', current: 60, min: 40, max: 80, ok: true },
        { id: 'ph', label: '酸碱', current: 50, min: 30, max: 70, ok: true }
      ],
      content: '景象: 寒露凝结成晶状花萼。'
    },
    {
      id: '幽影苔',
      title: '幽影苔',
      groupId: 'valley',
      tags: '幽谷 阴湿',
      dims: [
        { id: 'light', label: '光照', current: 10, min: 0, max: 20, ok: true },
        { id: 'water', label: '湿度', current: 90, min: 75, max: 100, ok: true },
        { id: 'ley', label: '地脉', current: 70, min: 50, max: 90, ok: true },
        { id: 'ph', label: '酸碱', current: 35, min: 20, max: 50, ok: true }
      ],
      content: '景象: 覆于湿滑岩壁的墨绿绒苔。'
    }
  ];

  const herbPolicyState = { mode: 'normal', muted: false };

  function makeHerbPageDef(label) {
    return {
      id: 'alchemy_herbs',
      label,
      order: 40,
      resolveContext(ctx, pageState) {
        const q = String(pageState.search || '').trim();
        const filtered = q
          ? herbsCatalog.filter(h => h.title.includes(q) || h.tags.includes(q))
          : herbsCatalog;
        const selected = filtered.find(h => h.id === pageState.selectedId) || filtered[0] || null;
        return { filtered, selected };
      },
      units: {
        header: { title: '灵草图鉴', subtitle: '四维水土演算' },
        filters: { searchPlaceholder: '搜灵草/生境…', controls: [] },
        directory: derived => ({
          mode: 'grouped-tree',
          groups: [
            { id: 'alpine', label: '高寒灵草', items: derived.filtered.filter(h => h.groupId === 'alpine') },
            { id: 'valley', label: '幽谷灵草', items: derived.filtered.filter(h => h.groupId === 'valley') }
          ]
        }),
        ndimView: derived => (derived.selected ? {
          renderer: 'polygon-radar',
          formula: `生境契合度 · ${derived.selected.title}`,
          dimensions: derived.selected.dims
        } : null),
        poolPolicy: () => ({
          mode: herbPolicyState.mode,
          muted: herbPolicyState.muted,
          onModeChange: mode => { herbPolicyState.mode = mode; },
          onMuteToggle: () => { herbPolicyState.muted = !herbPolicyState.muted; }
        }),
        article: derived => (derived.selected ? {
          title: derived.selected.title,
          name: derived.selected.title,
          content: derived.selected.content
        } : { html: '<div class="aw-empty">无匹配灵草</div>' })
      }
    };
  }

  try {
    assert.strictEqual(registerGlobalCodexPage(makeHerbPageDef('灵草')), true);
    const tabsAfterAdd = shell.domainTabs.querySelectorAll('[data-aw-cx-domain]');
    assert.strictEqual(tabsAfterAdd.length, 4, 'top bar auto-generates 4th tab');
    const herbTab = shell.domainTabs.querySelector('[data-aw-cx-domain="alchemy_herbs"]');
    assert.ok(herbTab && herbTab.textContent.includes('灵草'), '4th tab is alchemy_herbs (灵草)');

    // Cross-page direct jump: openCodexForTerm('月光草', 'alchemy_herbs')
    const renderAllBeforeJump = renderAllCalls;
    const renderCodexBeforeJump = renderCodexCalls;
    registry.openCodexForTerm('月光草', 'alchemy_herbs');
    assert.strictEqual(renderAllCalls, renderAllBeforeJump, 'term jump does not redraw the entire map/HUD');
    assert.strictEqual(renderCodexCalls, renderCodexBeforeJump + 1, 'term jump uses the codex-only light render path');
    assert.strictEqual(UI.codexDomain, 'alchemy_herbs', 'switches active domain to alchemy_herbs');
    assert.strictEqual(registry.getPageState('alchemy_herbs').selectedId, '月光草', 'selects 月光草');
    assert.ok(shell.bodyDiv.innerHTML.includes('银白色叶片在弦月下泛起微芒'), 'renders 月光草 article content');
    const polyMatches = [...shell.bodyDiv.innerHTML.matchAll(/<polygon points="([^"]+)"/g)];
    assert.ok(polyMatches.length >= 5, 'renders 4-ring + target + current SVG polygons');
    for (const pm of polyMatches) {
      assert.strictEqual(pm[1].split(' ').length, 4, 'each SVG polygon has 4 vertices for 4D water/soil radar');
    }

    // Pool policy inside declarative page works
    shell.bodyDiv.querySelector('[data-aw-policy-mode="up"]').onclick({ stopPropagation() {} });
    assert.strictEqual(herbPolicyState.mode, 'up', 'declarative poolPolicy updates state');

    // Search isolation: search '高寒' on alchemy_herbs only filters herb list
    registry.handleSearchInput('高寒');
    assert.strictEqual(registry.getPageState('alchemy_herbs').search, '高寒');
    assert.ok(shell.bodyDiv.querySelector('[data-aw-dir-pick="月光草"]'), '高寒 matches 月光草');
    assert.ok(shell.bodyDiv.querySelector('[data-aw-dir-pick="霜露花"]'), '高寒 matches 霜露花');
    assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-dir-pick="幽影苔"]'), null, '高寒 excludes 幽影苔');

    // Switch to weather and creature: search terms do not pollute each other
    assert.strictEqual(UI.codexSearch, '', 'weather search unaffected by alchemy_herbs');
    assert.strictEqual(UI.creatureCodex.search, '', 'creature search unaffected by alchemy_herbs');
    UI.codexDomain = 'weather';
    renderCodex();
    registry.handleSearchInput('赤潮');
    assert.strictEqual(UI.codexSearch, '赤潮');
    assert.strictEqual(registry.getPageState('alchemy_herbs').search, '高寒', 'alchemy_herbs search stays 高寒');
    assert.strictEqual(UI.creatureCodex.search, '', 'creature search stays empty');

    // Switch back to alchemy_herbs: search input restores 高寒
    UI.codexDomain = 'alchemy_herbs';
    renderCodex();
    assert.strictEqual(shell.searchInp.value, '高寒', 'switching back restores alchemy_herbs search input');

    // Idempotent re-registration: updates label without duplicate tabs
    registerGlobalCodexPage(makeHerbPageDef('灵草志'));
    const tabsAfterUpdate = shell.domainTabs.querySelectorAll('[data-aw-cx-domain]');
    assert.strictEqual(tabsAfterUpdate.length, 4, 'idempotent re-registration does not duplicate tab');
    assert.strictEqual(shell.domainTabs.querySelectorAll('[data-aw-cx-domain="alchemy_herbs"]').length, 1);
    assert.ok(shell.domainTabs.querySelector('[data-aw-cx-domain="alchemy_herbs"]').textContent.includes('灵草志'), 'tab label updated');
    assert.strictEqual(getGlobalCustomCodexPages().filter(p => p.id === 'alchemy_herbs').length, 1);

    // subviewStack: pushSubview / popSubview / main tab switch auto-clears
    registry.pushSubview('devStudio');
    assert.strictEqual(UI.codexDevOpen, true, 'pushSubview(devStudio) sets UI.codexDevOpen = true');
    assert.strictEqual(registry.getActiveSubview(), 'devStudio');
    assert.strictEqual(registry.popSubview(), 'devStudio');
    assert.strictEqual(UI.codexDevOpen, false, 'popSubview() resets UI.codexDevOpen = false');
    assert.strictEqual(registry.getActiveSubview(), null);

    registry.pushSubview('devStudio');
    assert.strictEqual(UI.codexDevOpen, true);
    shell.domainTabs.querySelector('[data-aw-cx-domain="creature"]').onclick({ stopPropagation() {} });
    assert.strictEqual(UI.codexDomain, 'creature', 'domain tab click switches to creature');
    assert.strictEqual(UI.codexDevOpen, false, 'switching main tab auto-clears subviewStack');
    assert.strictEqual(registry.getActiveSubview(), null);

    // Error Boundary: broken_plugin throws inside resolveContext
    registerGlobalCodexPage({
      id: 'broken_plugin',
      label: '故障扩展',
      order: 90,
      resolveContext() {
        throw new Error('模拟第三方扩展崩溃');
      },
      units: {
        header: { title: '故障扩展' },
        directory: { items: [] }
      }
    });

    UI.codexDomain = 'broken_plugin';
    assert.doesNotThrow(() => renderCodex(), 'broken page must not throw uncaught exception');
    const boundaryEl = shell.bodyDiv.querySelector('.aw-codex-error-boundary');
    assert.ok(boundaryEl, 'Error Boundary fallback card rendered inside bodyDiv');
    assert.ok(boundaryEl.innerHTML.includes('模拟第三方扩展崩溃'), 'Error Boundary displays error message');
    const recoverBtn = shell.bodyDiv.querySelector('[data-aw-error-recover="weather"]');
    assert.ok(recoverBtn, 'Error Boundary renders [data-aw-error-recover="weather"] button');

    // Clicking recovery button safely returns to weather page
    recoverBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(UI.codexDomain, 'weather', 'recovery button switches back to weather');
    assert.strictEqual(shell.bodyDiv.querySelector('.aw-codex-error-boundary'), null, 'error boundary cleared after recovery');
    assert.ok(shell.bodyDiv.querySelector('.aw-weather-mock'), 'weather page rendered cleanly after recovery');

    // Quick verification of updateWorkbenchShellHeader helper
    let closed = false;
    const updated = updateWorkbenchShellHeader(shell, {
      headKey: 'custom-h1',
      titleHtml: '<div class="aw-card-title">测试标题</div>',
      actionsHtml: '<button type="button" data-aw-cx="close">×</button>',
      onClose: () => { closed = true; }
    });
    assert.strictEqual(updated, true);
    shell.headDiv.querySelector('[data-aw-cx="close"]').onclick({ stopPropagation() {} });
    assert.strictEqual(closed, true);
  } finally {
    unregisterGlobalCodexPage('alchemy_herbs');
    unregisterGlobalCodexPage('broken_plugin');
    registry.destroy();
  }
});

// ===========================================================================
// Group 5: HudAppletRegistry
// ===========================================================================
console.log('\n[Group 5] HudAppletRegistry');

runTest('HudAppletRegistry', 'custom hudDraggable applet dynamically extends getHudLayoutTargets and participates in closeOtherPanels mutual exclusion', () => {
  const doc = createMockDocument();
  const anchor = doc.createElement('div');
  doc.body.appendChild(anchor);

  const UI = {
    doc,
    toolbar: doc.createElement('div'),
    astroBar: doc.createElement('div'),
    detailCard: doc.createElement('div'),
    subRegPop: doc.createElement('div'),
    settingsPop: doc.createElement('div'),
    fontScale: 1.1,
    cardWidth: 360,
    cardMaxHeightPct: 70,
    windowScales: { subreg: 1, settings: 1, modules: 1 },
    selectedRegionId: 'r1',
    subRegOpen: true,
    settingsOpen: true,
    modulesOpen: true,
    codexOpen: true,
    codexDevOpen: true,
    customApplets: { alchemy_bag: true }
  };

  let closeHookCount = 0;
  const registry = createHudAppletRegistry();
  assert.strictEqual(registry.registerApplet({
    id: 'alchemy_bag',
    label: '随身药囊',
    elementId: '__aw_alchemy_bag__',
    propName: 'alchemyBagPop',
    hudDraggable: true,
    isCornerPop: true,
    order: 20,
    close(ctx) {
      closeHookCount += 1;
      ctx.UI.customApplets.alchemy_bag = false;
      if (ctx.UI.alchemyBagPop) ctx.UI.alchemyBagPop.style.display = 'none';
    }
  }), true);

  // Non-draggable non-corner applet should NOT enter HUD layout targets
  registry.registerApplet({
    id: 'hidden_daemon',
    label: '后台守护',
    hudDraggable: false,
    isCornerPop: false
  });

  const ctx = { UI, opts: {} };
  registry.ensureCustomLayers(ctx, anchor, doc);
  assert.ok(UI.alchemyBagPop, 'ensureCustomLayers mounts and assigns propName element');
  assert.strictEqual(UI.alchemyBagPop.parentElement, anchor, 'custom applet mounted on anchor');

  // Dynamic HUD layout targets include custom draggable applet
  const targets = registry.getHudLayoutTargets(ctx);
  assert.ok(targets.toolbar && targets.settings && targets.subreg, 'built-in targets preserved');
  assert.ok(targets.alchemy_bag, 'custom hudDraggable applet dynamically added to getHudLayoutTargets');
  assert.strictEqual(targets.alchemy_bag.label, '随身药囊');
  assert.strictEqual(targets.alchemy_bag.isCorner, true);
  assert.strictEqual(targets.alchemy_bag.getEl(), UI.alchemyBagPop);
  assert.strictEqual(targets.hidden_daemon, undefined, 'non-draggable non-corner applet excluded from HUD layout targets');

  // Mutual exclusion: keeping alchemy_bag closes all built-in panels
  UI.alchemyBagPop.style.display = 'block';
  registry.closeOtherPanels('alchemy_bag', ctx);
  assert.strictEqual(UI.selectedRegionId, null, 'detail closed');
  assert.strictEqual(UI.subRegOpen, false, 'subreg closed');
  assert.strictEqual(UI.settingsOpen, false, 'settings closed');
  assert.strictEqual(UI.codexOpen, false, 'codex closed');
  assert.strictEqual(UI.codexDevOpen, false, 'codexDev closed');
  assert.strictEqual(UI.customApplets.alchemy_bag, true, 'excepted custom applet stays open');
  assert.strictEqual(UI.alchemyBagPop.style.display, 'block', 'excepted custom applet element stays visible');
  assert.strictEqual(closeHookCount, 0, 'excepted custom applet close hook not called');

  // Mutual exclusion: opening settings closes alchemy_bag
  UI.settingsOpen = true;
  registry.closeOtherPanels('settings', ctx);
  assert.strictEqual(UI.settingsOpen, true, 'excepted settings stays open');
  assert.strictEqual(closeHookCount, 1, 'custom applet close hook invoked');
  assert.strictEqual(UI.customApplets.alchemy_bag, false, 'custom applet state closed');
  assert.strictEqual(UI.alchemyBagPop.style.display, 'none', 'custom applet element hidden');

  // Card sizing propagates font/window scale to custom corner applet
  UI.windowScales.alchemy_bag = 1.25;
  registry.applyCardSizing(ctx);
  assert.strictEqual(UI.alchemyBagPop.style.getPropertyValue('--aw-font-scale'), '1.1');
  assert.strictEqual(UI.alchemyBagPop.style.getPropertyValue('--aw-window-scale'), '1.25');
});

runTest('HudAppletRegistry', 'AstariaWeather.ui.registerChatPortal and registerHudApplet wire cleanly into hudRegistry and toolbar', () => {
  const doc = createMockDocument();
  const store = {};
  const ls = { getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const host = { document: doc, localStorage: ls };
  const ctrl = createMapUiController(host, { scriptVersion: '1.6.2' });

  try {
    assert.ok(host.AstariaWeather && host.AstariaWeather.ui, 'AstariaWeather.ui namespace exposed on host');
    assert.doesNotThrow(() => {
      host.AstariaWeather.ui.registerChatPortal({ id: 'test_portal', label: '测试入口' });
    }, 'registerChatPortal succeeds without throwing');

    const freshHudRegistry = createHudAppletRegistry();
    const portals = freshHudRegistry.getChatPortals();
    assert.ok(
      portals.some(p => p && p.id === 'test_portal' && p.label === '测试入口'),
      'registerChatPortal writes test_portal into hudRegistry.getChatPortals()'
    );

    assert.doesNotThrow(() => {
      host.AstariaWeather.ui.registerHudApplet({ id: 'test_applet', label: '测试角窗', toolbarLabel: '✦ 测' });
    }, 'registerHudApplet succeeds without throwing');

    ctrl.UI.doc = doc;
    ctrl.UI.toolbar = doc.createElement('div');
    ctrl.UI.toolbarCollapsed = false;
    if (typeof ctrl.renderToolbar === 'function') ctrl.renderToolbar(true);
    else ctrl.renderAll(true);

    const appletBtn = ctrl.UI.toolbar.querySelector('[data-aw-act="toggle-applet:test_applet"]');
    assert.ok(appletBtn, 'renderToolbar(true) auto-renders [data-aw-act="toggle-applet:test_applet"] button');
    assert.ok(appletBtn.textContent.includes('✦ 测'), 'toolbar button displays custom toolbarLabel');
  } finally {
    ctrl.destroy();
  }
});

// ---------------------------------------------------------------------------
// [Group 6] Stage 4 astariaApi Cutover
// ---------------------------------------------------------------------------
runTest('Stage 4 astariaApi Cutover', 'createMapUiController operates purely via opts.api without legacy callbacks', () => {
  const doc = createMockDocument();
  const store = {};
  const ls = {
    getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  };
  const host = { document: doc, localStorage: ls };

  const calls = {
    getSnapshot: 0,
    getCatalogWeather: 0,
    getCreatureState: 0,
    getPhenologyState: 0,
    getVersionState: 0,
    unsubscribed: false
  };
  const listeners = [];
  const prefs = {
    modMapView: true,
    modTextFloat: true,
    modMemoBook: true,
    modMemoAutoCollect: true,
    textFloatFontSize: 15,
    iconMode: 'svg',
    codexTheme: 'journal',
    memoWidthPct: 82,
    memoHeightPct: 78,
    realismMode: 'standard',
    weatherBracket: '「」'
  };
  const snapshot = {
    time: { year: 1024, month: 4, day: 12, period: '午' },
    location: { regionId: 'r1' },
    currentRegion: {
      id: 'r1',
      name: '圣城阿斯塔利亚',
      shortName: '圣城',
      base: { label: '晴朗', iconKey: 'sunny' },
      axes: { temp: 50, moist: 40, mana: 50, safety: 80 },
      todayPeriods: [],
      forecast: []
    },
    regions: {
      r1: {
        id: 'r1',
        name: '圣城阿斯塔利亚',
        shortName: '圣城',
        base: { label: '晴朗', iconKey: 'sunny' },
        axes: { temp: 50, moist: 40, mana: 50, safety: 80 },
        todayPeriods: [],
        forecast: []
      }
    }
  };
  const weatherCatalog = {
    all: [{ name: '星穹极光', tier: 'celestial', iconKey: 'celestial', summary: '极光摘要', content: '极光正文' }],
    enabled: [{ name: '星穹极光', tier: 'celestial', iconKey: 'celestial', summary: '极光摘要', content: '极光正文' }],
    byName: { '星穹极光': { name: '星穹极光', tier: 'celestial', iconKey: 'celestial', summary: '极光摘要', content: '极光正文' } }
  };
  const creatureState = {
    enabled: true,
    entries: [],
    rows: [],
    unlocked: {},
    fragmentLights: {},
    fragmentMode: 'peek',
    poolModes: {},
    mutedIds: []
  };
  const phenologyState = {
    pressure: { bloom: 20, storm: 15, frost: 10, ember: 5, void: 0 },
    events: []
  };
  const versionState = {
    currentVersion: '1.6.2',
    latestVersion: '1.6.2',
    hasUpdate: false,
    status: 'latest'
  };

  const mockAstariaApi = {
    version: '1.6.2',
    store: {
      getSnapshot() { calls.getSnapshot += 1; return snapshot; },
      getFloorSnapshot() { calls.getSnapshot += 1; return snapshot; },
      getPrefs() { return { ...prefs }; },
      patchPrefs(partial) { Object.assign(prefs, partial); return Promise.resolve({ ...prefs }); },
      subscribe(topics, fn) {
        listeners.push({ topics, fn });
        return () => { calls.unsubscribed = true; };
      }
    },
    domains: {
      getCatalog(id) {
        if (id === 'weather') { calls.getCatalogWeather += 1; return weatherCatalog; }
        return { all: [], enabled: [], byName: {} };
      },
      getEvaluatedState(id) {
        if (id === 'creature') { calls.getCreatureState += 1; return creatureState; }
        if (id === 'phenology') { calls.getPhenologyState += 1; return phenologyState; }
        return null;
      },
      refreshCatalogs: () => Promise.resolve(weatherCatalog)
    },
    pool: {
      isDomainEnabled: () => true,
      getChasePins: () => ({ items: [] }),
      listDomainPolicies: () => ({ upIds: [], downIds: [], mutedIds: [] }),
      getGlobalPolicy: () => ({})
    },
    codex: {
      getDomainCodex: id => (id === 'weather' ? { unlocked: { '星穹极光': true } } : { unlocked: {} }),
      estimateCreatureFeedTokens: () => 0
    },
    environment: {
          ...createTestEnvironmentApi(),
      getMageBias: () => ({}),
      getEternalOverride: () => null,
      projectPhysicalTempC: () => 22
    },
    injection: {
      previewTokenStats: () => ({ total: 0, items: [] }),
      getTokenBreakdown: () => ({ total: 0 })
    },
    cdn: {
      getConfig: () => ({ enabled: false, repo: '', targetVersion: '1.6.2' }),
      getVersionState() { calls.getVersionState += 1; return versionState; },
      checkUpdates: () => Promise.resolve(versionState)
    }
  };

  // Pass ONLY { api: mockAstariaApi } — zero legacy getSnapshot/getCatalog/getCodex/getCreatureState callbacks
  const ctrl = createMapUiController(host, { api: mockAstariaApi });
  try {
    // 1. Unmounted diag snapshot
    const diagBefore = ctrl.getDiagSnapshot();
    assert.deepStrictEqual(diagBefore, { mounted: false, doc: null }, 'getDiagSnapshot returns { mounted: false, doc: null } before mount');

    // 2. Mount mock DOM elements and trigger snapshot + codex + modules rendering
    const canvas = doc.createElement('div');
    doc.body.appendChild(canvas);
    ctrl.UI.doc = doc;
    ctrl.UI.canvas = canvas;
    ctrl.UI.toolbar = doc.createElement('div');
    ctrl.UI.codexModal = doc.createElement('div');
    ctrl.UI.codexOpen = true;
    ctrl.UI.codexDomain = 'weather';

    const diagAfter = ctrl.getDiagSnapshot();
    assert.strictEqual(diagAfter.mounted, true, 'getDiagSnapshot.mounted is true when canvas is connected');
    assert.strictEqual(diagAfter.doc, doc, 'getDiagSnapshot.doc returns active UI.doc');

    ctrl.notifyUpdated();
    assert.strictEqual(ctrl.UI.snapshot, snapshot, 'UI.snapshot populated from api.store.getSnapshot()');
    assert.ok(calls.getSnapshot > 0, 'api.store.getSnapshot called');
    assert.ok(calls.getCatalogWeather > 0, 'api.domains.getCatalog("weather") called');
    assert.strictEqual(calls.getCreatureState, 0, 'weather codex does not eagerly read creature state');
    assert.strictEqual(calls.getPhenologyState, 0, 'weather codex does not eagerly read phenology state');
    assert.ok(calls.getVersionState > 0, 'api.cdn.getVersionState() called');

    // 3. Trigger api.store 'prefs' broadcast -> controller prefs auto-sync
    assert.ok(listeners.length > 0, 'controller subscribed to api.store');
    prefs.codexTheme = 'parchment';
    prefs.textFloatFontSize = 19;
    prefs.iconMode = 'emoji';
    prefs.modTextFloat = false;
    listeners.forEach(l => l.fn(['prefs']));

    assert.strictEqual(ctrl.UI.codexTheme, 'parchment', 'UI.codexTheme synced on prefs broadcast');
    assert.strictEqual(ctrl.UI.textFloatFontSize, 19, 'UI.textFloatFontSize synced on prefs broadcast');
    assert.strictEqual(ctrl.UI.iconMode, 'emoji', 'UI.iconMode synced on prefs broadcast');
    assert.strictEqual(ctrl.UI.modTextFloat, false, 'UI.modTextFloat synced on prefs broadcast');

    ctrl.UI._devGeoUnsub = () => { calls.devGeoUnsubscribed = true; };
    ctrl.UI._devGeoSubHooked = true;
  } finally {
    ctrl.destroy();
  }
  assert.strictEqual(calls.unsubscribed, true, 'destroy() unsubscribes from api.store');
  assert.strictEqual(calls.devGeoUnsubscribed, true, 'destroy() tears down the studio geo/catalog subscription');
  assert.strictEqual(ctrl.UI.codexOpen, false, 'destroy() clears codex open state');
});

runTest('Stage 4 astariaApi Cutover', 'createTextFloatController and createMemoBookController operate purely via opts.api', () => {
  const doc = createMockDocument();
  doc.head = doc.createElement('head');
  doc.documentElement = doc.body;
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  const chatRoot = doc.createElement('div');
  chatRoot.id = 'chat';
  doc.body.appendChild(chatRoot);
  const store = {};
  const ls = {
    getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  };
  const host = { document: doc, localStorage: ls };

  const prefs = {
    modTextFloat: true,
    modCodexEntry: true,
    modMemoBook: true,
    textFloatFontSize: 16,
    iconMode: 'svg',
    codexTheme: 'archive',
    weatherBracket: '「」',
    memoWidthPct: 84,
    memoHeightPct: 80
  };
  const tfListeners = [];
  const memoCalls = { loadMemoShare: 0, acknowledgeTurn: 0, unsub: 0 };

  const mockApi = {
    store: {
      getSnapshot: () => null,
      getPrefs: () => ({ ...prefs }),
      subscribe(topics, fn) {
        tfListeners.push({ topics, fn });
        return () => { memoCalls.unsub += 1; };
      }
    },
    domains: {
      getCatalog: () => ({ all: [], enabled: [], byName: {} }),
      getEvaluatedState: () => ({ enabled: false, entries: [], rows: [], unlocked: {} })
    },
    codex: {
      getDomainCodex: () => ({ unlocked: {} }),
      memo: {
        loadMemoBook: () => ({ order: [], entries: {}, groups: {}, stickers: [], inbox: [], torn: {} }),
        loadMemoShare: () => { memoCalls.loadMemoShare += 1; return null; },
        loadFavoriteMemes: () => [],
        listMemoVaultSnapshots: () => [],
        getTurnKey: () => 'turn-1',
        acknowledgeTurn: () => { memoCalls.acknowledgeTurn += 1; }
      }
    }
  };

  const tfCtrl = createTextFloatController(host, { api: mockApi });
  const memoCtrl = createMemoBookController(host, { api: mockApi });
  try {
    tfCtrl.start();
    const tfDiag = tfCtrl.getDiagSnapshot();
    assert.strictEqual(typeof tfDiag.docFound, 'boolean', 'textFloat.getDiagSnapshot() exposes boolean docFound');
    assert.ok(tfDiag.debug && typeof tfDiag.debug === 'object', 'textFloat.getDiagSnapshot() exposes debug object');
    assert.strictEqual(tfCtrl.TF.prefs.fontSize, 16, 'textFloat loads fontSize from api.store.getPrefs()');

    prefs.textFloatFontSize = 20;
    tfListeners.forEach(l => l.fn(['prefs']));
    assert.strictEqual(tfCtrl.TF.prefs.fontSize, 20, 'textFloat syncs fontSize on api.store prefs broadcast');

    memoCtrl.start();
    memoCtrl.MB.doc = doc;
    memoCtrl.openBook();
    assert.ok(memoCalls.loadMemoShare > 0, 'memoBook delegates loadMemoShare to api.codex.memo');
    assert.ok(memoCalls.acknowledgeTurn > 0, 'memoBook delegates acknowledgeTurn to api.codex.memo');
  } finally {
    tfCtrl.destroy();
    memoCtrl.destroy();
  }
  assert.strictEqual(memoCalls.unsub, 2, 'both textFloat and memoBook unsubscribe on destroy()');
});

function mountTextFloatMockMessage(doc, text) {
  doc.head = doc.body;
  doc.documentElement = doc.body;
  doc.createTextNode = value => ({ nodeType: 3, nodeValue: String(value), parentNode: null, parentElement: null });
  const chat = doc.createElement('div'); chat.id = 'chat'; doc.body.appendChild(chat);
  const mes = doc.createElement('div'); mes.setAttribute('class', 'mes_text'); chat.appendChild(mes);
  const textNode = doc.createTextNode(text); textNode.parentNode = mes; textNode.parentElement = mes; mes.childNodes = [textNode]; mes._text = text;
  mes.replaceChild = (replacement, oldNode) => {
    if (oldNode !== textNode) return replacement;
    mes._text = ''; mes.children = [];
    for (const child of (replacement.children || []).filter(child => child.nodeType === 1)) { child.parentNode = mes; child.parentElement = mes; mes.children.push(child); }
    mes.childNodes = mes.children.slice();
    return oldNode;
  };
  return { chat, mes };
}

runTest('TextFloat public index :: large catalogs read each domain codex once and open the clicked term', 'caches getDomainCodex per backend domain during one scan and renders title plus brief', () => {
  const doc = createMockDocument();
  const weatherEntries = Array.from({ length: 128 }, (_, i) => ({
    name: `回归天象${String(i).padStart(3, '0')}`,
    tier: 'region',
    content: i === 0 ? '景象: 回归天象简介' : `景象: 第${i}种天象`,
    summary: i === 0 ? '回归天象简介' : `第${i}种天象`
  }));
  const catalogs = {
    weather: { all: weatherEntries },
    phenology: { all: [{ name: '回归潮汐', categoryLabel: '潮汐' }] },
    creature: { all: [{ name: '回归林枭', codexId: 'regression_owl', subkind: 'monster' }] },
    material: { all: [{ name: '回归木材', codexId: 'regression_wood' }] }
  };
  const codexCalls = Object.create(null);
  const api = {
    store: { getPrefs: () => ({ weatherBracket: '「」' }), getSnapshot: () => null, subscribe: () => () => {} },
    domains: {
      getCatalog: id => catalogs[id] || { all: [], enabled: [], byName: {} },
      getEvaluatedState: () => ({ enabled: true, all: [], candidates: [], pickedIds: [], unlocked: {} })
    },
    codex: {
      getDomainCodex(domain) {
        codexCalls[domain] = (codexCalls[domain] || 0) + 1;
        return { unlocked: domain === 'weather' ? { [weatherEntries[0].name]: true } : {}, seen: [], records: [], fragmentLights: {} };
      }
    }
  };
  const { mes } = mountTextFloatMockMessage(doc, `观测「${weatherEntries[0].name}」。`);
  const host = { document: doc, frames: [], localStorage: { getItem: () => null, setItem: () => {} } };
  host.top = host; host.parent = host;
  const ctrl = createTextFloatController(host, { api });
  try {
    ctrl.scanNow('regression-large-catalog');
    assert.deepStrictEqual({ ...codexCalls }, { weather: 1, phenology: 1, creature: 1, material: 1 }, 'one index build reads each backend codex at most once');
    assert.strictEqual(ctrl.TF.publicIndex.rows.length, 131, 'all 131 public entries are indexed');
    const term = mes.querySelector('.aw-lore-term');
    assert.ok(term, 'bracketed weather term is wrapped');
    term.onclick({ target: term, stopPropagation() {} });
    const popover = doc.getElementById('__aw_text_popover__');
    assert.ok(popover, 'clicked term creates the popover');
    assert.strictEqual(popover.style.display, 'block', 'popover opens');
    assert.ok(popover.innerHTML.includes(weatherEntries[0].name), 'popover contains the term title');
    assert.ok(popover.innerHTML.includes('回归天象简介'), 'popover contains the term brief');
    assert.ok(doc.getElementById('__astaria_text_float_css__'), 'popover target document has text-float styles');
  } finally {
    ctrl.destroy();
  }
});

runTest('TextFloat document discovery :: parent fallback preserves same-host priority', 'subframe hosts fall back to parent #chat and never cross to parent when their own #chat exists', () => {
  const api = {
    store: { getPrefs: () => ({ weatherBracket: '「」' }), getSnapshot: () => null, subscribe: () => () => {} },
    domains: {
      getCatalog: () => ({ all: [{ name: '父窗天象', tier: 'region', content: '景象: 父窗天象简介', summary: '父窗天象简介' }] }),
      getEvaluatedState: () => ({ enabled: true, all: [], candidates: [], pickedIds: [], unlocked: {} })
    },
    codex: { getDomainCodex: () => ({ unlocked: { '父窗天象': true }, seen: [], records: [], fragmentLights: {} }) }
  };
  const makeHost = (withOwnChat) => {
    const ownDoc = createMockDocument(); const parentDoc = createMockDocument();
    const own = mountTextFloatMockMessage(ownDoc, withOwnChat ? '本窗「父窗天象」。' : '');
    const parent = mountTextFloatMockMessage(parentDoc, '父窗「父窗天象」。');
    if (!withOwnChat) { own.chat.remove(); own.mes.remove(); }
    const parentWin = { document: parentDoc, frames: [], localStorage: { getItem: () => null, setItem: () => {} } };
    const hostWin = { document: ownDoc, frames: [], parent: parentWin, top: parentWin, localStorage: { getItem: () => null, setItem: () => {} } };
    parentWin.parent = parentWin; parentWin.top = parentWin; parentWin.frames = [hostWin];
    return { ownDoc, parentDoc, own, parent, hostWin };
  };
  const fallback = makeHost(false);
  const fallbackCtrl = createTextFloatController(fallback.hostWin, { api });
  try {
    fallbackCtrl.scanNow('regression-parent-fallback');
    assert.strictEqual(fallbackCtrl.TF.doc, fallback.parentDoc, 'missing own #chat falls back to parent document');
    const term = fallback.parent.mes.querySelector('.aw-lore-term');
    assert.ok(term, 'parent message term is wrapped');
    term.onclick({ target: term, stopPropagation() {} });
    const popover = fallback.parentDoc.getElementById('__aw_text_popover__');
    assert.ok(popover && popover.ownerDocument === fallback.parentDoc, 'popover mounts in the parent document');
    assert.strictEqual(popover.style.display, 'block', 'parent-document popover opens');
    assert.strictEqual(fallback.ownDoc.getElementById('__aw_text_popover__'), null, 'fallback does not mount in the child document');
  } finally {
    fallbackCtrl.destroy();
  }
  const isolated = makeHost(true);
  const isolatedCtrl = createTextFloatController(isolated.hostWin, { api });
  try {
    isolatedCtrl.scanNow('regression-same-host-priority');
    assert.strictEqual(isolatedCtrl.TF.doc, isolated.ownDoc, 'existing own #chat wins over parent #chat');
    assert.strictEqual(isolatedCtrl.TF.chatRoot, isolated.own.chat, 'same-host chat root is selected');
    const term = isolated.own.mes.querySelector('.aw-lore-term');
    assert.ok(term, 'same-host message term is wrapped');
    assert.strictEqual(isolated.parent.mes.querySelector('.aw-lore-term'), null, 'parent message remains untouched');
  } finally {
    isolatedCtrl.destroy();
  }
});

runTest('TextFloat mini codex :: title follows the active public domain', 'normalizes creature/phenomena/flora aliases and never leaves a stale 天象图鉴 title', () => {
  const doc = createMockDocument();
  doc.head = doc.createElement('head');
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  const catalogs = {
    weather: { all: [{ name: '星轨极光', tier: 'grace' }] },
    phenology: { all: [{ name: '霜降寒潮', categoryLabel: '寒潮' }] },
    creature: { all: [{ name: '霜冠林枭', codexId: 'c_frost', subkind: 'monster' }] },
    material: { all: [{ name: '月辉木', codexId: 'm_moon' }] }
  };
  const api = {
    store: { getPrefs: () => ({}), getSnapshot: () => null, subscribe: () => () => {} },
    domains: {
      getCatalog: id => catalogs[id] || { all: [], enabled: [], byName: {} },
      getEvaluatedState: domain => ({ enabled: true, entries: catalogs[domain]?.all || [], rows: [], unlocked: {} })
    },
    codex: { getDomainCodex: () => ({ unlocked: {} }) }
  };
  const ctrl = createTextFloatController({ document: doc, localStorage: { getItem: () => null, setItem: () => {} } }, { api });
  try {
    ctrl.TF.doc = doc;
    const cases = [
      ['星轨极光', 'weather', 'weather', '天象图鉴'],
      ['霜降寒潮', 'phenomena', 'phenology', '现象图鉴'],
      ['霜冠林枭', 'creature', 'monster', '魔物图鉴'],
      ['月辉木', 'material', 'material', '材料图鉴'],
      ['月辉木', 'flora', 'plant', '植物图鉴']
    ];
    for (const [term, alias, expectedDomain, title] of cases) {
      assert.strictEqual(ctrl.openMiniCodex(term, null, alias), true, `openMiniCodex(${alias}) succeeds`);
      assert.strictEqual(ctrl.TF.miniDomain, expectedDomain, `${alias} normalizes to ${expectedDomain}`);
      assert.ok(ctrl.TF.miniCodex.innerHTML.includes(`data-aw-mc-title="1">${title}</span>`), `${alias} renders ${title}`);
    }
    const label = `异闻 <em>卷一</em> & "引文" '甲'`;
    const kind = 'custom_archive';
    api.codex.getDisclosureIndex = () => ({ revision: 1, rows: [], views: [
      { id: 'weather', kind: 'weather', label: '天象' }, { id: kind, kind, label }
    ] });
    assert.strictEqual(ctrl.openMiniCodex('', null, 'weather'), true);
    const mini = ctrl.TF.miniCodex;
    const tab = mini.querySelector(`[data-aw-mc-domain="${kind}"]`);
    assert.strictEqual(tab.textContent, label);
    assert.strictEqual(tab.children.length, 0);
    tab.onclick({ stopPropagation() {} });
    const title = mini.querySelector('[data-aw-mc-title="1"]');
    assert.strictEqual(title.textContent, `${label}图鉴`);
    assert.strictEqual(title.children.length, 0);
    assert.strictEqual(mini.querySelector('[data-aw-mc-search]').getAttribute('placeholder'), `搜${label}…`);
  } finally {
    ctrl.destroy();
  }
});

// ===========================================================================
// [Group 7] Batch E3 Explicit Engine Frontend
// ===========================================================================
console.log('\n[Group 7] Batch E3 Explicit Engine Frontend');

runTest('Batch E3 :: SchemaFormUnit', 'renders select/text/textarea/number/multiselect/tags/toggle/range-pair, binds updates, extracts & validates', () => {
  const doc = createMockDocument();
  const host = { document: doc, localStorage: { getItem: () => null, setItem: () => {} } };
  const ctrl = createMapUiController(host, { scriptVersion: '1.6.2' });
  try {
    assert.strictEqual(host.AstariaWeather.ui.units.SchemaFormUnit, SchemaFormUnit, 'AstariaWeather.ui.units.SchemaFormUnit exposed');
  } finally {
    ctrl.destroy();
  }

  const schema = [
    { key: 'kind', label: '分类', type: 'select', required: true, options: [{ value: 'herb', label: '草药' }, { value: 'tree', label: '乔木' }] },
    { key: 'title', label: '名称', type: 'text', required: true, placeholder: '输入名称' },
    { key: 'desc', label: '描述', type: 'textarea', rows: 3 },
    { key: 'weight', label: '权重', type: 'number', min: 1, max: 100 },
    { key: 'biomes', label: '生境', type: 'multiselect', options: ['森林', '雪原', '海岸'] },
    { key: 'keywords', label: '标签', type: 'tags' },
    { key: 'active', label: '启用', type: 'toggle' },
    { key: 'tempRange', label: '温度区间', type: 'range-pair', min: 0, max: 100 }
  ];
  const values = {
    kind: 'herb',
    title: '霜星莲',
    desc: '极寒雪崖绽放的冰蓝莲花',
    weight: 42,
    biomes: ['雪原'],
    keywords: ['寒地', '炼金'],
    active: true,
    tempRange: [10, 45]
  };

  const container = doc.createElement('div');
  container.innerHTML = renderSchemaFormHtml(schema, values);

  const kindEl = container.querySelector('[data-aw-sf-field="kind"]');
  assert.ok(kindEl && kindEl.tagName === 'SELECT', 'select rendered');
  const titleEl = container.querySelector('[data-aw-sf-field="title"]');
  assert.ok(titleEl && titleEl.tagName === 'INPUT', 'text rendered');
  const descEl = container.querySelector('[data-aw-sf-field="desc"]');
  assert.ok(descEl && descEl.tagName === 'TEXTAREA', 'textarea rendered');
  const weightEl = container.querySelector('[data-aw-sf-field="weight"]');
  assert.ok(weightEl && weightEl.tagName === 'INPUT' && weightEl.type === 'number', 'number rendered');
  assert.strictEqual(container.querySelectorAll('[data-aw-sf-chip="biomes"]').length, 3, 'multiselect chips rendered');
  assert.ok(container.querySelector('[data-aw-sf-tags="1"]'), 'tags input rendered');
  const activeEl = container.querySelector('[data-aw-sf-field="active"]');
  assert.ok(activeEl && activeEl.tagName === 'INPUT' && activeEl.type === 'checkbox', 'toggle checkbox rendered');
  assert.ok(container.querySelector('[data-aw-sf-range-min="tempRange"]'), 'range-pair min rendered');
  assert.ok(container.querySelector('[data-aw-sf-range-max="tempRange"]'), 'range-pair max rendered');

  const changedKeys = [];
  bindSchemaFormEvents(container, schema, values, (_next, k) => changedKeys.push(k));

  // Mutate controls & fire handlers
  const kindSel = container.querySelector('[data-aw-sf-field="kind"]');
  kindSel.value = 'tree';
  kindSel.onchange();

  const titleInp = container.querySelector('[data-aw-sf-field="title"]');
  titleInp.value = '月光冷杉';
  titleInp.oninput();

  const descTa = container.querySelector('[data-aw-sf-field="desc"]');
  descTa.value = '在极光下泛起银辉';
  descTa.oninput();

  const weightInp = container.querySelector('[data-aw-sf-field="weight"]');
  weightInp.value = '75';
  weightInp.oninput();

  const forestChip = container.querySelectorAll('[data-aw-sf-chip="biomes"]')[0];
  forestChip.onclick({ stopPropagation() {} });

  const tagsInp = container.querySelector('[data-aw-sf-field="keywords"]');
  tagsInp.value = '极光, 高寒, 稀有';
  tagsInp.oninput();

  const toggleCb = container.querySelector('[data-aw-sf-field="active"]');
  toggleCb.checked = false;
  toggleCb.onchange();

  const rangeMin = container.querySelector('[data-aw-sf-range-min="tempRange"]');
  const rangeMax = container.querySelector('[data-aw-sf-range-max="tempRange"]');
  rangeMin.value = '15';
  rangeMin.oninput();
  rangeMax.value = '60';
  rangeMax.oninput();

  const extracted = extractSchemaFormValues(container, schema, {});
  assert.strictEqual(extracted.kind, 'tree');
  assert.strictEqual(extracted.title, '月光冷杉');
  assert.strictEqual(extracted.desc, '在极光下泛起银辉');
  assert.strictEqual(extracted.weight, 75);
  assert.deepStrictEqual(extracted.biomes, ['森林', '雪原']);
  assert.deepStrictEqual(extracted.keywords, ['极光', '高寒', '稀有']);
  assert.strictEqual(extracted.active, false);
  assert.deepStrictEqual(extracted.tempRange, [15, 60]);
  assert.ok(changedKeys.includes('kind') && changedKeys.includes('biomes') && changedKeys.includes('tempRange'));

  // Validation checks
  assert.deepStrictEqual(validateSchemaForm(schema, extracted), [], 'valid values pass validation');
  const badIssues = validateSchemaForm(schema, {
    kind: '',
    title: '',
    weight: 150,
    tempRange: [80, 20]
  });
  assert.ok(badIssues.some(i => i.field === 'kind' && i.level === 'error'), 'missing required select flagged');
  assert.ok(badIssues.some(i => i.field === 'title' && i.level === 'error'), 'missing required text flagged');
  assert.ok(badIssues.some(i => i.field === 'weight' && i.level === 'error'), 'out-of-range number flagged');
  assert.ok(badIssues.some(i => i.field === 'tempRange' && i.level === 'error'), 'inverted range-pair flagged');
});

runTest('Batch E3 :: DevStudioSubview', 'switches weather/creature/phenology/__manifest__, renders 15x4 heatmap, creature silhouette, phenology sim activation, and JSON export/import round-trip', () => {
  const doc = createMockDocument();
  const host = { document: doc, localStorage: { getItem: () => null, setItem: () => {} } };
  const UI = {
    doc,
    codexTheme: 'journal',
    iconMode: 'emoji',
    devActiveDomain: 'weather',
    devWorldbooks: ['测试世界书']
  };
  const mockAuthoring = {
    listEditableDomains: () => ['weather', 'creature', 'phenology'],
    evaluateDraftLive: (domain, _draft, evalOpts) => {
      if (domain === 'weather') {
        return {
          inCandidatePool: true,
          probPct: 24,
          syncPct: 86,
          regionName: '帝国腹地',
          poolCount: 4,
          axes: {
            temp: { id: 'temp', label: '寒暑', current: 50, min: 20, max: 80 },
            moist: { id: 'moist', label: '水汽', current: 45, min: 15, max: 75 },
            magic: { id: 'magic', label: '魔力', current: 60, min: 30, max: 90 }
          },
          heatmap: Array.from({ length: 15 }, (_, idx) => ({
            regionId: `r_${idx}`,
            seasons: [12, 24, 18, 6]
          })),
          gates: [],
          tips: []
        };
      }
      if (domain === 'creature') {
        return {
          axes: [
            { id: 'safety', label: '庇护', current: 55, min: 25, max: 85 },
            { id: 'mana', label: '魔力', current: 50, min: 20, max: 85 },
            { id: 'intensity', label: '烈度', current: 40, min: 15, max: 80 }
          ]
        };
      }
      if (domain === 'phenology') {
        const slots = (evalOpts && evalOpts.slots) || {};
        const coldVal = Number(slots.cold || 0);
        const met = coldVal >= 88;
        return {
          active: met,
          siteMatches: true,
          baseWeight: 18,
          worldTags: ['霜冻'],
          cue: met ? '寒潮已宣泄' : '寒意潜伏',
          requirements: [{ slot: 'cold', min: 88, max: Infinity, value: coldVal, met }]
        };
      }
      return null;
    },
    previewEntry: (domain, draft) => ({
      title: domain === 'weather'
        ? `[DLC][天气][${draft.name || '未命名'}]`
        : (domain === 'creature' ? `[DLC][魔物][${draft.name || '未命名'}]` : `[DLC][现象][${draft.name || '未命名'}]`),
      content: `名称: ${draft.name || '未命名'}\n景象: ${draft.scene || '测试景象'}`,
      issues: []
    }),
    exportWorldbook: (domain, drafts) => ({
      entries: {
        '0': {
          uid: 0,
          comment: domain === 'weather' ? `[DLC][天气][${drafts[0]?.name || '导出天象'}]` : `[DLC][现象][${drafts[0]?.name || '导出现象'}]`,
          content: `自然天象-${drafts[0]?.name || '导出天象'}:\n  常见地带: 全大陆\n  景象: ${drafts[0]?.scene || '测试景象'}`
        }
      }
    }),
    importWorldbook: (_domain, jsonText) => {
      const obj = JSON.parse(jsonText);
      const first = Object.values(obj.entries || {})[0] || {};
      const m = String(first.comment || '').match(/\[([^\]]+)\]$/);
      const name = m ? m[1] : '导入回填天象';
      return {
        entries: [{ name, tier: 'fantasy', scene: '来自导入的回填景象', allRegions: true, regionIds: [] }]
      };
    }
  };
  const ctx = {
    UI,
    host,
    opts: {
      api: {
        domains: { list: () => [], getCatalog: () => ({ all: [], enabled: [], byName: {} }) },
        authoring: { ...createTestAuthoringApi(), ...mockAuthoring }
      }
    },
    renderCodexModal: () => {}
  };
  const devStudio = createDevStudioController(ctx);
  const modal = doc.createElement('div');
  const shell = {
    headDiv: doc.createElement('div'),
    filtersDiv: doc.createElement('div'),
    bodyDiv: doc.createElement('div')
  };
  modal.appendChild(shell.headDiv);
  modal.appendChild(shell.filtersDiv);
  modal.appendChild(shell.bodyDiv);

  // 1. Weather mode: 15x4 heatmap + live radar
  UI.devActiveDomain = 'weather';
  devStudio.renderDevStudioPane(modal, shell);
  const hm = shell.bodyDiv.querySelector('[data-aw-dev-heatmap="15x4"]');
  assert.ok(hm, 'weather mode renders 15x4 seasonal heatmap');
  assert.strictEqual(hm.querySelectorAll('.aw-hm-cell').length, 60, '15x4 heatmap renders 60 seasonal cells');
  assert.ok(shell.bodyDiv.querySelector('[data-aw-dev-live-radar="weather"]'), 'weather mode renders live radar');
  assert.deepStrictEqual(
    Array.from(shell.bodyDiv.querySelectorAll('[data-aw-dev-domain]')).map(el => el.getAttribute('data-aw-dev-domain')),
    ['weather', 'creature', 'phenology', 'plant', 'material', '__manifest__'],
    'builtin authoring domains are not rediscovered as duplicate custom studio tabs'
  );

  // Export JSON & Import JSON round-trip
  UI.devForm.name = '星辉回廊';
  UI.devForm.scene = '星芒在夜幕连成光带';
  const exportBtn = shell.bodyDiv.querySelector('[data-aw-dev-export-json="1"]');
  assert.ok(exportBtn, 'export JSON button exists');
  exportBtn.onclick({ stopPropagation() {} });
  assert.ok(UI.devLastExportedJson && UI.devLastExportedJson.includes('星辉回廊'), 'exported JSON contains weather name');

  const importToggle = shell.bodyDiv.querySelector('[data-aw-dev-import-toggle="1"]');
  importToggle.onclick({ stopPropagation() {} });
  const importTa = shell.bodyDiv.querySelector('[data-aw-dev-import-text="1"]');
  assert.ok(importTa, 'import textarea visible after toggle');
  importTa.value = JSON.stringify({ entries: { '0': { comment: '[DLC][天气][赤霞回廊]', content: '景象: 霞光映天' } } });
  importTa.oninput();
  const importApply = shell.bodyDiv.querySelector('[data-aw-dev-import-apply="1"]');
  importApply.onclick({ stopPropagation() {} });
  assert.strictEqual(UI.devForm.name, '赤霞回廊', 'reverse import populates weather form name');

  // 2. Creature mode: dynamic abilities/drops + first-encounter mask silhouette preview
  shell.bodyDiv.querySelector('[data-aw-dev-domain="creature"]').onclick({ stopPropagation() {} });
  assert.strictEqual(UI.devActiveDomain, 'creature');
  UI.devCreatureForm.name = '霜冠林枭';
  UI.devCreatureForm.imageUrl = 'https://example.com/owl.png';
  const initAbCount = UI.devCreatureForm.abilities.length;
  const initDrCount = UI.devCreatureForm.drops.length;
  shell.bodyDiv.querySelector('[data-aw-dev-c-add-ability="1"]').onclick({ stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-dev-c-add-drop="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(UI.devCreatureForm.abilities.length, initAbCount + 1, 'ability row added');
  assert.strictEqual(UI.devCreatureForm.drops.length, initDrCount + 1, 'drop row added');
  // Toggle mask preview to first-encounter masked silhouette
  const maskBtn = shell.bodyDiv.querySelector('[data-aw-dev-c-mask-toggle="1"]');
  assert.ok(maskBtn, 'creature mask preview toggle rendered');
  if (!UI.devCreaturePreviewMasked) maskBtn.onclick({ stopPropagation() {} });
  assert.ok(shell.bodyDiv.innerHTML.includes('aw-codex-img--silhouette'), 'first-encounter masked preview renders black silhouette class');
  assert.ok(shell.bodyDiv.innerHTML.includes('???'), 'first-encounter masked preview masks deep fields with ???');

  // 3. Phenology mode: dragging 5-slot slider triggers live active badge
  shell.bodyDiv.querySelector('[data-aw-dev-domain="phenology"]').onclick({ stopPropagation() {} });
  assert.strictEqual(UI.devActiveDomain, 'phenology');
  UI.devPhenologyForm.slotLabel = '严寒';
  UI.devPhenologyForm.stage = '高';
  UI.devPhenoSimSlots.cold = 30;
  devStudio.renderDevStudioPane(modal, shell);
  let activeBadge = shell.bodyDiv.querySelector('[data-aw-dev-pheno-active]');
  assert.strictEqual(activeBadge.getAttribute('data-aw-dev-pheno-active'), '0', 'cold=30 does not activate high stage');
  const coldSlider = shell.bodyDiv.querySelector('[data-aw-dev-sim-slot="cold"]');
  assert.ok(coldSlider, 'cold simulator slider exists');
  coldSlider.value = '92';
  coldSlider.oninput();
  activeBadge = shell.bodyDiv.querySelector('[data-aw-dev-pheno-active]');
  assert.strictEqual(activeBadge.getAttribute('data-aw-dev-pheno-active'), '1', 'dragging cold slider to 92 activates phenology badge');

  // 4. __manifest__ mode: domain creation form
  shell.bodyDiv.querySelector('[data-aw-dev-domain="__manifest__"]').onclick({ stopPropagation() {} });
  assert.strictEqual(UI.devActiveDomain, '__manifest__');
  assert.ok(shell.bodyDiv.querySelector('[data-aw-dev-m-inp="id"]'), 'manifest domain ID input rendered');
  assert.ok(shell.bodyDiv.querySelector('[data-aw-dev-m-add-field="1"]'), 'manifest add-field button rendered');
});

runTest('Batch E3 :: Phenomena Rename & Alias', 'phenologyCodexPage renders 🌾 现象, accepts phenomena alias, and exposes worldbook pool policy controls', () => {
  const doc = createMockDocument();
  const host = { document: doc, localStorage: { getItem: () => null, setItem: () => {} } };
  const policyCalls = [];
  const mockApi = {
    store: { getSnapshot: () => null, getPrefs: () => ({}), subscribe: () => () => {} },
    domains: {
      list: () => [],
      getCatalog: () => ({ all: [], enabled: [], byName: {} }),
      getEvaluatedState: id => (id === 'phenology' ? {
        slots: { heat: { value: 50 }, cold: { value: 92 }, drought: { value: 20 }, mana: { value: 40 }, imbalance: { value: 15 } },
        active: [{ id: 'p_frost', name: '霜降寒潮' }],
        entries: [{
          id: 'p_frost',
          name: '霜降寒潮',
          active: true,
          baseWeight: 18,
          summary: '寒气凝霜',
          body: '景象: 屋檐悬满冰棱。',
          rule: { valence: 'bad', severity: 'severe', slotGates: [{ slot: 'cold', stage: 'high' }] },
          requirements: [{ slot: 'cold', min: 88, ratio: 1, met: true }]
        }]
      } : null)
    },
    pool: {
      getItemPolicy: () => ({ mode: 'normal', muted: false }),
      setItemMode: (domain, id, mode) => { policyCalls.push({ op: 'mode', domain, id, mode }); },
      toggleItemMuted: (domain, id) => { policyCalls.push({ op: 'mute', domain, id }); }
    }
  };
  const ctrl = createMapUiController(host, { api: mockApi });
  try {
    // Alias route 'phenomena' -> 'phenology'
    assert.strictEqual(ctrl.setActiveTab('phenomena'), 'phenology', 'setActiveTab("phenomena") normalizes to "phenology"');
    const page = createPhenologyCodexPage({ UI: ctrl.UI, opts: { api: mockApi } });
    assert.strictEqual(page.label, '现象', 'page.label is pure emoji-free 现象');
    assert.strictEqual(page.tabLabel, '现象', 'page.tabLabel is pure emoji-free 现象');

    const shell = {
      headDiv: doc.createElement('div'),
      filtersDiv: doc.createElement('div'),
      searchInput: doc.createElement('input'),
      filterBtnsSpan: doc.createElement('span'),
      bodyDiv: doc.createElement('div')
    };
    page.render({ UI: ctrl.UI, opts: { api: mockApi }, renderCodexModal: () => {} }, shell, { search: '', selectedId: '' });
    assert.ok(shell.headDiv.innerHTML.includes('现象'), 'header shows 现象');
    assert.ok(shell.bodyDiv.querySelector('[data-aw-pheno-policy-mode="up"]'), 'worldbook phenology pool policy controls rendered');
    shell.bodyDiv.querySelector('[data-aw-pheno-policy-mode="up"]').onclick({ stopPropagation() {} });
    assert.deepStrictEqual(policyCalls[0], { op: 'mode', domain: 'phenology', id: 'p_frost', mode: 'up' });
  } finally {
    ctrl.destroy();
  }
});

runTest('Batch E3 :: TokenStatsUnit', 'renders 现象引擎 label, empty creature notice, exact slice sum equality, and >=440 Token custom budget warning', () => {
  const helper = createTokenStatsHelper({
    UI: { realismMode: 'atmos', weatherBracket: '『』' },
    opts: {
      api: {
        store: { getPrefs: () => ({ realismMode: 'atmos', pureChassisMode: false, continentBrief: true, subRegionBrief: true }) },
        domains: { getCatalog: id => (id === 'creature' ? { entries: [], all: [] } : { all: [] }) },
        pool: { isDomainEnabled: () => true },
        injection: {
          previewTokenStats: () => ({
            atmosBaseChars: 120, atmosBaseTokens: 60,
            weatherLoreChars: 80, weatherLoreTokens: 40,
            briefChars: 100, briefTokens: 50,
            phenologyChars: 60, phenologyTokens: 30,
            memoShareChars: 20, memoShareTokens: 10,
            creatureChars: 0, creatureTokens: 0,
            customDomainsChars: 900, customDomainsTokens: 445,
            atmosChars: 120, atmosTokens: 60,
            realismChars: 200, realismTokens: 100,
            deltaTokens: 40,
            totalChars: 9999, totalTokens: 9999
          }),
          getTokenBreakdown: () => null
        }
      }
    }
  });

  const info = helper.computeCurrentTokenStats();
  assert.strictEqual(info.hasCreature, false, 'empty creature catalog sets hasCreature=false');
  const html = helper.buildCollapsibleTokenStatsHtml(info, true);
  assert.ok(html.includes('<b>现象引擎</b>'), 'renamed to 现象引擎');
  assert.ok(html.includes('未挂载魔物世界书（0 字）'), 'empty creature catalog shows 未挂载魔物世界书（0 字）');
  assert.ok(html.includes('data-aw-custom-budget-warn="1"'), 'customDomainsTokens >= 440 renders 450 Token fuse warning');

  const expectedChars = 120 + 80 + 100 + 60 + 20 + 0 + 900;
  const expectedTokens = 60 + 40 + 50 + 30 + 10 + 0 + 445;
  assert.ok(html.includes(`<b>${expectedChars} 字 · 约 ${expectedTokens} Tokens</b>`), 'total chars/tokens equals exact sum of slices');
});

runTest('Batch E3 :: TokenStatsUnit Split Slots & 450 Fuse Isolation', 'separates material/bookWake/bookShop from customDomains and suppresses false 450 warning when extensions are unmounted', () => {
  let extMounted = false;
  let extChars = 0;
  let extTokens = 0;
  let extTruncated = false;
  const helper = createTokenStatsHelper({
    UI: { realismMode: 'atmos', weatherBracket: '『』' },
    opts: {
      api: {
        store: { getPrefs: () => ({ realismMode: 'atmos', pureChassisMode: false, continentBrief: true, subRegionBrief: true }) },
        domains: {
          getCatalog: id => {
            if (id === 'creature') return { entries: [{ id: 'c1' }], all: [{ id: 'c1' }] };
            if (id === 'material') return { plants: [{ id: 'p1' }], materials: [{ id: 'm1' }], all: [{ id: 'p1' }, { id: 'm1' }] };
            if (id === 'book') return { books: [{ id: 'b1' }], all: [{ id: 'b1' }] };
            return { all: [] };
          }
        },
        pool: { isDomainEnabled: () => true },
        codex: {
          getBookShopIntent: () => ({ entryId: 'b1', name: '雨林搭档培育手记', mode: 'buy', active: true }),
          getPendingNearInspections: () => [{ domain: 'creature', entryId: 'c1', active: true }]
        },
        injection: {
          previewTokenStats: () => ({
            atmosBaseChars: 327, atmosBaseTokens: 273,
            weatherLoreChars: 155, weatherLoreTokens: 144,
            briefChars: 88, briefTokens: 90,
            phenologyChars: 377, phenologyTokens: 425,
            memoShareChars: 0, memoShareTokens: 0,
            creatureChars: 1120, creatureTokens: 1110,
            materialChars: 320, materialTokens: 310,
            bookWakeChars: 180, bookWakeTokens: 175,
            bookShopChars: 451, bookShopTokens: 417,
            extensionsChars: extChars, extensionsTokens: extTokens,
            extensionsMounted: extMounted, extensionsTruncated: extTruncated,
            customDomainsChars: extChars, customDomainsTokens: extTokens,
            atmosChars: 327, atmosTokens: 273,
            realismChars: 482, realismTokens: 417,
            deltaTokens: 144,
            totalChars: 3018 + extChars, totalTokens: 2944 + extTokens
          }),
          getTokenBreakdown: () => null
        }
      }
    }
  });

  // Case 1: Built-in material + bookWake + bookShop total 951 chars / 902 tokens (> 450), no third-party custom domain mounted
  const info1 = helper.computeCurrentTokenStats();
  const html1 = helper.buildCollapsibleTokenStatsHtml(info1, true);
  assert.ok(html1.includes('data-aw-token-row="material"') && html1.includes('<b>植物与风物材料</b>'), 'renders dedicated material row');
  assert.ok(html1.includes('data-aw-token-row="bookWake"') && html1.includes('<b>书籍按需唤醒</b>'), 'renders dedicated bookWake row');
  assert.ok(html1.includes('data-aw-token-row="bookShop"') && html1.includes('<b>书店/遗迹引导</b>') && html1.includes('&lt;book_shop_prompt&gt;') && html1.includes('待下一轮兑现购书/追刊/拾取意图'), 'renders dedicated bookShop row with active intent status');
  assert.ok(html1.includes('含待下一轮兑现循迹近观'), 'renders pendingNear status on creature row');
  assert.ok(html1.includes('data-aw-token-row="customDomains"') && html1.includes('未挂载自建扩展域（0 字）'), 'unmounted custom domains explicitly show 0 chars');
  assert.strictEqual(html1.includes('data-aw-custom-budget-warn="1"'), false, 'must NOT trigger false 450 warning from built-in material/book slots');
  assert.ok(html1.includes('<b>3018 字 · 约 2944 Tokens</b>'), 'total sum matches all split rows');

  // Case 2: Real third-party custom domain mounted and truncated at <=450 summary cap (e.g. post-truncation 390 tokens < 440, but extensionsTruncated=true)
  extMounted = true;
  extChars = 410;
  extTokens = 390;
  extTruncated = true;
  const info2 = helper.computeCurrentTokenStats();
  const html2 = helper.buildCollapsibleTokenStatsHtml(info2, true);
  assert.strictEqual(html2.includes('data-aw-custom-budget-warn="1"'), true, 'real summary-slot truncation triggers 450 fuse warning even when post-truncation tokens < 440');
});

runTest('Batch E3 :: ExtraAxes & Unregister Cleanup', 'mapHudPanels auto-renders 4th custom dimension track in detail card & subreg drawer, and unregisterHudApplet/unregisterChatPortal clean DOM', () => {
  const doc = createMockDocument();
  const store = {};
  const ls = { getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const host = { document: doc, localStorage: ls };

  const snap = {
    time: { year: 1024, month: 4, day: 12, period: '午' },
    location: { regionId: 'imperial_heartland', subRegionId: 'imperial_heartland__core' },
    environment: {
          ...createTestEnvironmentApi(),
      extraAxes: { wind_shear: 60 },
      extraAxisMeta: [{ id: 'wind_shear', label: '风切变', shortLabel: '风切', min: 0, max: 120, unit: 'km/h' }]
    },
    currentRegion: {
      id: 'imperial_heartland',
      name: '帝国腹地',
      shortName: '腹地',
      base: { label: '晴朗', iconKey: 'sunny' },
      axes: { temp: 52, moist: 44, magic: 38, tempLabel: '温和', moistLabel: '适中', magicLabel: '平稳' },
      subRegions: [{
        id: 'imperial_heartland__core',
        name: '王都近郊',
        isHere: true,
        base: { label: '晴朗', iconKey: 'sunny' },
        axes: { temp: 52, moist: 44, magic: 38, effectiveTemp: 52, effectiveMoist: 44, effectiveMagic: 38 },
        tempLabel: '温和',
        moistLabel: '适中',
        magicLabel: '平稳'
      }],
      todayPeriods: [],
      forecast: []
    },
    regions: {}
  };
  snap.regions.imperial_heartland = snap.currentRegion;

  const mockApi = {
    store: { getSnapshot: () => snap, getPrefs: () => ({}), subscribe: () => () => {} },
    domains: { list: () => [], getCatalog: () => ({ all: [], enabled: [], byName: {} }), getEvaluatedState: () => null },
    environment: {
          ...createTestEnvironmentApi(),
      listDimensions: () => [{ id: 'wind_shear', label: '风切变', shortLabel: '风切', min: 0, max: 120, unit: 'km/h' }],
      getMageBias: () => ({ temp: 0, moist: 0, magic: 0 })
    },
    pool: { getChasePins: () => ({ items: [] }) }
  };

  const UI = {
    doc,
    snapshot: snap,
    modMapView: true,
    forecastMode: true,
    selectedRegionId: 'imperial_heartland',
    detailSubRegionMap: {},
    subRegOpen: true,
    iconMode: 'emoji',
    detailCard: doc.createElement('div'),
    subRegPop: doc.createElement('div')
  };
  doc.body.appendChild(UI.detailCard);
  doc.body.appendChild(UI.subRegPop);

  const panels = createMapHudPanels({
    UI,
    host,
    opts: { api: mockApi },
    savePrefs: () => {},
    renderAll: () => {},
    closeOtherPanels: () => {},
    applyCardSizing: () => {},
    hudAppletRegistry: createHudAppletRegistry(),
    pageRegistry: createCodexPageRegistry({ UI, opts: { api: mockApi } })
  });

  panels.renderDetailCard(true);
  panels.renderSubRegionPop(true);

  const detailRows = UI.detailCard.querySelectorAll('.aw-axis-row');
  assert.strictEqual(detailRows.length, 4, 'detail card renders 3 built-in + 1 custom wind_shear axis');
  assert.ok(UI.detailCard.innerHTML.includes('风切') && UI.detailCard.innerHTML.includes('60km/h'), 'detail card displays wind_shear label & value');

  const subRegRows = UI.subRegPop.querySelectorAll('.aw-subreg-bar-row');
  assert.strictEqual(subRegRows.length, 4, 'subregion drawer renders 3 built-in + 1 custom wind_shear axis');
  assert.ok(UI.subRegPop.innerHTML.includes('风切') && UI.subRegPop.innerHTML.includes('60km/h'), 'subregion drawer displays wind_shear label & value');

  // Test unregisterHudApplet & unregisterChatPortal DOM cleanup
  const extMenu = doc.createElement('div');
  extMenu.id = 'extensionsMenu';
  doc.body.appendChild(extMenu);
  const ctrl = createMapUiController(host, { api: mockApi });
  try {
    ctrl.UI.doc = doc;
    ctrl.UI.toolbar = doc.createElement('div');
    ctrl.UI.toolbarCollapsed = false;
    doc.body.appendChild(ctrl.UI.toolbar);

    host.AstariaWeather.ui.registerHudApplet({ id: 'tmp_applet', label: '临时角窗', toolbarLabel: '✦ 临', elementId: '__aw_applet_tmp_applet__' });
    const appletEl = doc.createElement('div');
    appletEl.id = '__aw_applet_tmp_applet__';
    doc.body.appendChild(appletEl);
    ctrl.renderAll(true);
    assert.ok(ctrl.UI.toolbar.querySelector('[data-aw-act="toggle-applet:tmp_applet"]'), 'applet button mounted');

    const removedApplet = host.AstariaWeather.ui.unregisterHudApplet('tmp_applet');
    assert.strictEqual(removedApplet, true, 'unregisterHudApplet returns true');
    assert.strictEqual(doc.getElementById('__aw_applet_tmp_applet__'), null, 'applet DOM node removed');
    assert.strictEqual(ctrl.UI.toolbar.querySelector('[data-aw-act="toggle-applet:tmp_applet"]'), null, 'applet toolbar button removed');

    host.AstariaWeather.ui.registerChatPortal({ id: 'tmp_portal', label: '临时入口' });
    const portalEl = doc.createElement('div');
    portalEl.setAttribute('data-aw-chat-portal', 'tmp_portal');
    extMenu.appendChild(portalEl);
    assert.ok(extMenu.querySelector('[data-aw-chat-portal="tmp_portal"]'), 'portal mounted in extensionsMenu');

    const removedPortal = host.AstariaWeather.ui.unregisterChatPortal('tmp_portal');
    assert.strictEqual(removedPortal, true, 'unregisterChatPortal returns true');
    assert.strictEqual(extMenu.querySelector('[data-aw-chat-portal="tmp_portal"]'), null, 'portal DOM node removed');
  } finally {
    ctrl.destroy();
  }
});

runTest('Batch E3', 'Studio UX Fixes :: concise modules header, 通用制作台 rename, codex modal drag/resize, and zero forced scroll/select reset across background ticks', () => {
  const doc = createMockDocument();
  const store = {};
  const ls = { getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const host = { document: doc, localStorage: ls };
  const snap = {
    time: { year: 1024, month: 4, day: 12, period: '午', totalSlots: 100 },
    location: { raw: '王都', regionId: 'imperial_heartland', subRegionId: 'imperial_heartland__core' },
    environment: {},
    currentRegion: { id: 'imperial_heartland', name: '帝国腹地', shortName: '腹地', base: { label: '晴朗' }, candidates: [] },
    regions: {}
  };
  const mockApi = {
    store: { getSnapshot: () => snap, getPrefs: () => ({}), subscribe: () => () => {} },
    domains: {
      list: () => [{ id: 'weather', label: '天象', enabled: true }],
      getCatalog: () => ({ all: [], enabled: [], byName: {} }),
      getEvaluatedState: () => null
    },
    codex: { getDomainCodex: () => ({ unlocked: {} }) },
    pool: { listDomainPolicies: () => ({ downIds: [], mutedIds: [] }), getChasePins: () => ({ items: [] }), getGlobalPolicy: () => ({}) },
    environment: { listDimensions: () => [] },
    authoring: {
          ...createTestAuthoringApi(),
      getDomainMeta: () => ({ ...createTestAuthoringApi().getDomainMeta('weather'), DEV_TIER_META: { region: { label: '大区天象', cat: '天气', prefix: '自然天象', quote: '旅人手记', area: '常见地带', season: '时令倾向' } }, COVENANT_CLAUSES: [] }),
      listWritableBooks: () => ['《世界天象拓展》', '《魔物世界书》'],
      previewEntry: (_id, f) => ({ title: `[DLC][天气][${f.name || '未命名'}]`, content: `${f.name || '未命名'}:\n  景象: 测试`, entry: {} }),
      evaluateDraftLive: () => ({ regionName: '艾瑟', baseLabel: '晴', probPct: 25, syncPct: 88, poolCount: 2, inCandidatePool: true, axes: { temp: { label: '寒暑', current: 50, min: 0, max: 100, ok: true } }, gates: [], tips: [], heatmap: [] })
    },
    cdn: { getVersionState: () => ({ showRedDot: false }), getConfig: () => ({}) }
  };

  const ctrl = createMapUiController(host, { api: mockApi });
  try {
    ctrl.UI.doc = doc;
    ctrl.UI.snapshot = snap;
    ctrl.UI.codexDomain = 'master';
    ctrl.UI.codexModal = doc.createElement('div');
    ctrl.UI.codexModal.id = '__aw_codex_modal__';
    ctrl.UI.codexOpen = true;
    doc.body.appendChild(ctrl.UI.codexModal);

    // 1. Master controls now live in the standalone codex workbench.
    ctrl.renderAll(true);
    const masterBody = ctrl.UI.codexModal.querySelector('.aw-master-workbench');
    const masterHead = ctrl.UI.codexModal.querySelector('.aw-codex-head');
    assert.ok(masterBody && masterHead, 'master codex workbench renders: ' + ctrl.UI.codexModal.innerHTML.slice(-1200));
    assert.ok(!masterHead.innerHTML.includes('世界 Demo 前端模块总控'), 'master header removes verbose 世界 Demo 前端模块总控');
    assert.ok(masterHead.innerHTML.includes('阿斯塔利亚世界 · 模块与系统总控') && masterHead.innerHTML.includes('运行 v'), 'master header retains concise title and version');

    // 2. Rename to 通用制作台
    ctrl.renderAll(true);
    const toggleDevBtn = ctrl.UI.codexModal.querySelector('[data-aw-cx="toggle-dev"]');
    assert.ok(toggleDevBtn, 'toggle-dev button exists');
    assert.strictEqual(toggleDevBtn.textContent.trim(), '通用制作台', 'toggle-dev button renamed to 通用制作台');
    assert.ok(!ctrl.UI.codexModal.innerHTML.includes('天象创作台') && !ctrl.UI.codexModal.innerHTML.includes('天象制作台'), 'no legacy 天象创作台/天象制作台 label');

    // 3. Codex modal drag & resize grip
    const shell = ctrl.UI.codexModal._awShell;
    assert.ok(shell && shell.resizeGrip, 'codex modal mounts bottom-right resizeGrip');
    shell.headDiv.onmousedown({ button: 0, clientX: 400, clientY: 300, target: shell.headDiv, preventDefault() {}, stopPropagation() {} });
    (doc._listeners.mousemove || []).forEach(fn => fn({ clientX: 460, clientY: 340 }));
    (doc._listeners.mouseup || []).forEach(fn => fn({}));
    assert.strictEqual(ctrl.UI.codexDx, 60, 'dragging header updates codexDx');
    assert.strictEqual(ctrl.UI.codexDy, 40, 'dragging header updates codexDy');

    shell.resizeGrip.onmousedown({ button: 0, clientX: 700, clientY: 500, target: shell.resizeGrip, preventDefault() {}, stopPropagation() {} });
    (doc._listeners.mousemove || []).forEach(fn => fn({ clientX: 820, clientY: 580 }));
    (doc._listeners.mouseup || []).forEach(fn => fn({}));
    assert.strictEqual(ctrl.UI.codexW, 880, 'dragging resize grip updates codexW');
    assert.strictEqual(ctrl.UI.codexH, 620, 'dragging resize grip updates codexH');

    // 4. Open 通用制作台 -> scroll formDiv & select targetBook -> repeated renderAll(false) ticks must NOT rebuild formDiv or reset scrollTop
    ctrl.UI.covenantSigned = true;
    toggleDevBtn.onclick({ stopPropagation() {} });
    const formDivBefore = ctrl.UI.codexModal.querySelector('.aw-dev-form');
    const targetBookSelBefore = formDivBefore.querySelector('[data-aw-dev-sel="targetBook"]');
    assert.ok(formDivBefore && targetBookSelBefore, 'Dev studio form and targetBook select rendered');
    formDivBefore.scrollTop = 240;
    targetBookSelBefore.value = '《魔物世界书》';
    targetBookSelBefore.onchange({ stopPropagation() {} });

    // Simulate multiple background renderAll(false) ticks
    ctrl.renderAll(false);
    ctrl.renderAll(false);
    ctrl.renderAll(false);

    const formDivAfter = ctrl.UI.codexModal.querySelector('.aw-dev-form');
    const targetBookSelAfter = formDivAfter.querySelector('[data-aw-dev-sel="targetBook"]');
    assert.strictEqual(formDivAfter, formDivBefore, 'background ticks must NOT destroy/replace .aw-dev-form DOM node');
    assert.strictEqual(targetBookSelAfter, targetBookSelBefore, 'background ticks must NOT destroy/replace targetBook <select> DOM node');
    assert.strictEqual(formDivAfter.scrollTop, 240, 'formDiv.scrollTop remains at 240 without jumping back to 0');
    assert.strictEqual(targetBookSelAfter.value, '《魔物世界书》', 'targetBook selection stays preserved');
  } finally {
    ctrl.destroy();
  }
});

runTest('Batch E3', 'Phenology SplitShell Fix & Universal Topbar/Direct-Edit :: no display:block override, toggle-dev available on all domains, and edit-entry jumps & hydrates studio', () => {
  const doc = createMockDocument();
  doc.head = doc.createElement('head');
  doc.body.appendChild(doc.head);
  ensureUiStyles(doc, {});
  const styleEl = doc.getElementById('__astaria_weather_css__');
  assert.ok(styleEl, 'stylesheet injected');
  assert.ok(
    !styleEl.textContent.includes('[data-aw-codex-domain="phenology"] .aw-codex-body { display:block'),
    'phenology domain must NOT override .aw-codex-body with display:block'
  );
  assert.ok(
    styleEl.textContent.includes('.aw-codex-body { flex: 1; min-height: 0; overflow: hidden; display: grid;'),
    '.aw-codex-body retains standard SplitShell grid layout'
  );

  const host = { document: doc, localStorage: { getItem: () => null, setItem: () => {} } };
  const snap = {
    time: { year: 1024, month: 4, day: 12, period: '午', totalSlots: 100 },
    location: { raw: '王都', regionId: 'imperial_heartland', subRegionId: 'imperial_heartland__core' },
    environment: {},
    currentRegion: { id: 'imperial_heartland', name: '帝国腹地', shortName: '腹地', base: { label: '晴朗' }, candidates: [] },
    regions: {}
  };

  const weatherEntry = {
    name: '星轨极光',
    tier: 'celestial',
    iconKey: 'celestial',
    regionIds: ['imperial_heartland'],
    months: [1, 2],
    summary: '极光如星轨垂落',
    content: '星穹天象-星轨极光:\n  预报简介: 极光如星轨垂落\n  源头: 高空魔力激荡\n  星象纪要: 夜空被幽蓝星带照亮\n  景象: 七彩极光在天幕流淌\n  旅途钩子: 观星者的最佳时机'
  };
  const creatureEntry = {
    codexId: 'creature:霜冠林枭',
    name: '霜冠林枭',
    subdomain: 'monster',
    category: '自然',
    classification: '自然魔物',
    lifeLevel: { min: 3, max: 3 },
    lifeLevels: [3],
    rarityLabel: '稀有',
    sizeClass: 'medium',
    geography: { regionIds: ['imperial_heartland'] },
    fragments: [
      { key: '核心定义', text: '栖息于高寒针叶林的夜行猛禽' },
      { key: '外形', text: '羽冠凝结着永不融化的冰晶' }
    ]
  };
  const phenoEntry = {
    id: 'phenology:霜降寒潮',
    name: '霜降寒潮',
    category: '坏',
    active: true,
    baseWeight: 18,
    summary: '寒气凝霜封锁浅滩',
    body: '霜降寒潮:\n  现象性质: 坏\n  显现时机: 严寒-高\n  现象烈度: 剧烈\n  常见地带: 全大陆\n  时令: 寒冬\n  景象: 屋檐悬满冰棱，浅滩一夜间封冻。\n  旅途钩子: 旅人需及时寻觅炉火庇护。',
    rule: { valence: 'bad', severity: 'severe', slotGates: [{ slot: 'cold', stage: 'high' }], regions: [] },
    requirements: [{ slot: 'cold', min: 88, ratio: 1, met: true }]
  };
  const customEntry = {
    id: '月光冷杉',
    name: '月光冷杉',
    fields: { '分类': '木本', '外观特征': '针叶在月夜泛起银辉' }
  };

  const mockApi = {
    store: { getSnapshot: () => snap, getPrefs: () => ({}), subscribe: () => () => {} },
    domains: {
      list: () => [
        { id: 'weather', label: '天象', enabled: true },
        { id: 'creature', label: '生物', enabled: true },
        { id: 'phenology', label: '现象', enabled: true },
        { id: 'custom_flora', label: '植物', enabled: true }
      ],
      getCatalog: id => {
        if (id === 'weather') return { all: [weatherEntry], enabled: [weatherEntry], byName: { [weatherEntry.name]: weatherEntry } };
        if (id === 'creature') return { entries: [creatureEntry], all: [creatureEntry] };
        if (id === 'phenology') return { all: [phenoEntry] };
        if (id === 'custom_flora') return { all: [customEntry] };
        return { all: [], enabled: [], byName: {} };
      },
      getEvaluatedState: id => {
        if (id === 'creature') {
          return {
            enabled: true,
            entries: [creatureEntry],
            rows: [{ entry: creatureEntry, probability: 0.25, environment: { regionName: '帝国腹地' }, axes: { safety: { current: 50, min: 0, max: 100, ok: true }, mana: { current: 50, min: 0, max: 100, ok: true }, intensity: { current: 50, min: 0, max: 100, ok: true } }, gates: [], tips: [], poolGatePct: 50, passCount: 1 }],
            unlocked: { [creatureEntry.codexId]: true }
          };
        }
        if (id === 'phenology') {
          return {
            slots: { heat: { value: 30 }, cold: { value: 92 }, drought: { value: 20 }, mana: { value: 40 }, imbalance: { value: 15 } },
            active: [phenoEntry],
            entries: [phenoEntry]
          };
        }
        if (id === 'custom_flora') {
          return { pickedIds: ['月光冷杉'] };
        }
        return null;
      }
    },
    codex: { getDomainCodex: id => (id === 'creature' ? { unlocked: { [creatureEntry.codexId]: true } } : { unlocked: { [weatherEntry.name]: { firstAt: '第1楼', region: '帝国腹地' } } }) },
    pool: { listDomainPolicies: () => ({ downIds: [], mutedIds: [] }), getChasePins: () => ({ items: [] }), getGlobalPolicy: () => ({}), getItemPolicy: () => ({ mode: 'normal', muted: false }), setItemMode: () => {} },
    environment: { listDimensions: () => [] },
    authoring: {
          ...createTestAuthoringApi(),
      getDomainMeta: id => {
        if (id === 'custom_flora') {
          return {
            id: 'custom_flora',
            label: '植物',
            tabIcon: '🌿',
            entryPrefix: '[DLC][植物]',
            fields: [
              { key: '分类', label: '分类', type: 'select', options: ['草本', '木本'] },
              { key: '外观特征', label: '外观特征', type: 'textarea' }
            ]
          };
        }
        return { DEV_TIER_META: { celestial: { label: '星穹天象', cat: '天象', prefix: '星穹天象', quote: '星象纪要', area: '常见地带', season: '时令倾向' }, region: { label: '大区天象', cat: '天气', prefix: '自然天象', quote: '旅人手记', area: '常见地带', season: '时令倾向' } }, COVENANT_CLAUSES: [] };
      },
      listWritableBooks: () => ['《世界天象拓展》'],
      previewEntry: (_id, f) => ({ title: `[DLC][${f.name || '未命名'}]`, content: `${f.name || '未命名'}:\n  景象: 测试`, entry: {} }),
      evaluateDraftLive: () => null,
      saveEntry: (_id, f) => Promise.resolve({ ok: true, replaced: true, entryName: f.name, bookName: '《世界天象拓展》', count: 1 })
    },
    cdn: { getVersionState: () => ({ showRedDot: false }), getConfig: () => ({}) }
  };

  const ctrl = createMapUiController(host, { api: mockApi });
  try {
    ctrl.UI.doc = doc;
    ctrl.UI.snapshot = snap;
    ctrl.UI.covenantSigned = true;
    ctrl.UI.codexModal = doc.createElement('div');
    ctrl.UI.codexModal.id = '__aw_codex_modal__';
    ctrl.UI.codexOpen = true;
    doc.body.appendChild(ctrl.UI.codexModal);

    // ① Check toggle-dev presence and studio toggle across creature, phenology, and custom_flora
    for (const domainId of ['creature', 'phenology', 'custom_flora']) {
      ctrl.setActiveTab(domainId);
      const devBtn = ctrl.UI.codexModal.querySelector('[data-aw-cx="toggle-dev"]');
      assert.ok(devBtn, `[${domainId}] header renders [data-aw-cx="toggle-dev"]`);
      assert.strictEqual(devBtn.textContent.trim(), '通用制作台', `[${domainId}] toggle-dev shows 通用制作台`);
      assert.ok(ctrl.UI.codexModal.querySelector('[data-aw-cx="toggle-style-menu"]'), `[${domainId}] header renders shared style menu`);

      if (domainId === 'phenology') {
        assert.strictEqual(ctrl.UI.codexModal._awShell.bodyDiv.getAttribute('class'), 'aw-codex-body', 'phenology uses .aw-codex-body');
        assert.ok(ctrl.UI.codexModal.querySelector('.aw-phenology-list'), 'phenology renders left .aw-phenology-list');
        assert.ok(ctrl.UI.codexModal.querySelector('.aw-phenology-reader'), 'phenology renders right .aw-phenology-reader');
      }

      // Click toggle-dev -> opens DevStudio aligned to domainId
      devBtn.onclick({ stopPropagation() {} });
      assert.strictEqual(ctrl.UI.codexDevOpen, true, `[${domainId}] clicking toggle-dev opens studio`);
      assert.strictEqual(ctrl.UI.devActiveDomain, domainId, `[${domainId}] studio auto-aligns devActiveDomain to ${domainId}`);
      assert.ok(ctrl.UI.codexModal.querySelector('.aw-dev-form'), `[${domainId}] studio form mounted`);
      const backBtn = ctrl.UI.codexModal.querySelector('[data-aw-cx="toggle-dev"]');
      assert.strictEqual(backBtn.textContent.trim(), '返回图鉴', `[${domainId}] button text switches to 返回图鉴`);

      // Click 返回图鉴 -> restores codex split view
      backBtn.onclick({ stopPropagation() {} });
      assert.strictEqual(ctrl.UI.codexDevOpen, false, `[${domainId}] clicking 返回图鉴 closes studio`);
      assert.ok(ctrl.UI.codexModal.querySelector('.aw-codex-list'), `[${domainId}] split list restored after leaving studio`);
    }

    // ② Direct edit from Weather detail card
    ctrl.setActiveTab('weather');
    const weatherEditBtn = ctrl.UI.codexModal.querySelector('[data-aw-cx="edit-entry"]');
    assert.ok(weatherEditBtn, 'weather detail card renders [data-aw-cx="edit-entry"]');
    weatherEditBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(ctrl.UI.codexDevOpen, true, 'clicking weather edit-entry opens studio');
    assert.strictEqual(ctrl.UI.devActiveDomain, 'weather', 'studio switches to weather tab');
    assert.strictEqual(ctrl.UI.devForm.name, '星轨极光', 'studio hydrates weather name 星轨极光');
    assert.strictEqual(ctrl.UI.devForm.scene, '七彩极光在天幕流淌', 'studio hydrates weather scene');
    ctrl.UI.codexModal.querySelector('[data-aw-cx="toggle-dev"]').onclick({ stopPropagation() {} });

    // ③ Direct edit from Phenology detail card
    ctrl.setActiveTab('phenology');
    const phenoEditBtn = ctrl.UI.codexModal.querySelector('[data-aw-cx="edit-entry"]');
    assert.ok(phenoEditBtn, 'phenology detail card renders [data-aw-cx="edit-entry"]');
    phenoEditBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(ctrl.UI.codexDevOpen, true, 'clicking phenology edit-entry opens studio');
    assert.strictEqual(ctrl.UI.devActiveDomain, 'phenology', 'studio switches to phenology tab');
    assert.strictEqual(ctrl.UI.devPhenologyForm.name, '霜降寒潮', 'studio hydrates phenology name 霜降寒潮');
    assert.strictEqual(ctrl.UI.devPhenologyForm.valence, '恶性', 'studio hydrates phenology valence 恶性 (from legacy 坏)');
    assert.strictEqual(ctrl.UI.devPhenologyForm.slotLabel, '严寒', 'studio hydrates phenology slotLabel 严寒');
    assert.strictEqual(ctrl.UI.devPhenologyForm.stage, '积压爆发', 'studio hydrates phenology stage 积压爆发 (from legacy 高)');
    assert.strictEqual(ctrl.UI.devPhenologyForm.severity, '剧烈', 'studio hydrates phenology severity 剧烈');
    assert.ok(ctrl.UI.devPhenologyForm.scene.includes('屋檐悬满冰棱'), 'studio hydrates phenology scene');
    const phenoPreviewHtml = ctrl.UI.codexModal.querySelector('.aw-dev-preview').innerHTML;
    assert.ok(phenoPreviewHtml.includes('现象五槽实时激活沙盘'), 'phenology studio uses unified 现象五槽实时激活沙盘 title');
    assert.ok(phenoPreviewHtml.includes('0~44 低平稳定 · 45~87 趋势渐浓 · 88+ 积压爆发'), 'phenology studio gauge header uses updated 0~44/45~87/88+ bands');
    assert.ok(!ctrl.UI.codexModal.innerHTML.includes('物候'), 'codex & studio UI removes all deprecated 物候 naming');
    ctrl.UI.codexModal.querySelector('[data-aw-cx="toggle-dev"]').onclick({ stopPropagation() {} });

    // ④ Direct edit from Creature detail card
    ctrl.setActiveTab('creature');
    const creatureEditBtn = ctrl.UI.codexModal.querySelector('[data-aw-cx="edit-entry"]');
    assert.ok(creatureEditBtn, 'creature detail card renders [data-aw-cx="edit-entry"]');
    creatureEditBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(ctrl.UI.codexDevOpen, true, 'clicking creature edit-entry opens studio');
    assert.strictEqual(ctrl.UI.devActiveDomain, 'creature', 'studio switches to creature tab');
    assert.strictEqual(ctrl.UI.devCreatureForm.name, '霜冠林枭', 'studio hydrates creature name 霜冠林枭');
    assert.strictEqual(ctrl.UI.devCreatureForm.fields['外观特征'], '羽冠凝结着永不融化的冰晶', 'studio hydrates creature fragment field');
    ctrl.UI.codexModal.querySelector('[data-aw-cx="toggle-dev"]').onclick({ stopPropagation() {} });

    // ⑤ Direct edit from Custom Domain detail card
    ctrl.setActiveTab('custom_flora');
    const customEditBtn = ctrl.UI.codexModal.querySelector('[data-aw-cx="edit-entry"]');
    assert.ok(customEditBtn, 'custom domain detail card renders [data-aw-cx="edit-entry"]');
    customEditBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(ctrl.UI.codexDevOpen, true, 'clicking custom domain edit-entry opens studio');
    assert.strictEqual(ctrl.UI.devActiveDomain, 'custom_flora', 'studio switches to custom_flora tab');
    assert.strictEqual(ctrl.UI.devCustomForms.custom_flora.name, '月光冷杉', 'studio hydrates custom entry name 月光冷杉');
    assert.strictEqual(ctrl.UI.devCustomForms.custom_flora.fields['外观特征'], '针叶在月夜泛起银辉', 'studio hydrates custom entry schema field');
  } finally {
    ctrl.destroy();
  }
});

runTest('Batch E3 :: Phenology Studio Note & Hook Aliases', 'supports 旅人手记 & 叙事钩子 top-level Chinese-colon parsing, round-trip hydration, payload output, and loreArticle formatting', () => {
  const { parseStudioYamlFields } = require('../src/ui/studio/studioShared');
  const rawWorldbookEntry = [
    '旅人手记：“在北境，最叫人害怕的从来不是刮得人脸疼的暴风雪，而是明明身处冰原，吹过来的风却突然变得温吞潮湿。”',
    '现象分类：恶性',
    '显现时机：积压爆发',
    '现象烈度：极端剧烈',
    '关联趋势：主趋势：炽暖 / 副趋势：失衡（泄压后将大幅压制并消减旱燥，同时加剧区域失衡）',
    '适用大区：永冻冰原与放逐之地、诺斯加德联盟、碎冕冰脊与碧霜寒地',
    '适用子区：适用大区全境',
    '时令倾向：春末至盛夏反常回暖期（4至7月）或地脉热流异常期',
    '景象：反常积压的暖湿气流与地底热脉在极寒北境轰然爆发，古老冰川成片崩裂坍塌。',
    '叙事钩子：依赖冻土与冰面通行的北境陆路商道大面积瘫痪，低洼营地与矿坑面临融冰洪水倒灌。'
  ].join('\n');

  const parsed = parseStudioYamlFields(rawWorldbookEntry);
  assert.strictEqual(parsed.fields['旅人手记'], '在北境，最叫人害怕的从来不是刮得人脸疼的暴风雪，而是明明身处冰原，吹过来的风却突然变得温吞潮湿。', 'parses top-level 旅人手记 with Chinese colon');
  assert.strictEqual(parsed.fields['现象分类'], '恶性', 'parses 现象分类');
  assert.strictEqual(parsed.fields['景象'], '反常积压的暖湿气流与地底热脉在极寒北境轰然爆发，古老冰川成片崩裂坍塌。', '景象 does not absorb 叙事钩子 or 旅人手记');
  assert.strictEqual(parsed.fields['叙事钩子'], '依赖冻土与冰面通行的北境陆路商道大面积瘫痪，低洼营地与矿坑面临融冰洪水倒灌。', 'parses top-level 叙事钩子');

  const loreHtml = formatLoreSections(rawWorldbookEntry, '冰川消融', '', 'journal');
  assert.ok(loreHtml.includes('aw-lore-quote') && loreHtml.includes('✦ 旅人手记'), 'formatLoreSections renders 旅人手记 as quote block');
  assert.ok(loreHtml.includes('aw-lore-meta') && loreHtml.includes('现象分类') && loreHtml.includes('关联趋势'), 'formatLoreSections groups phenomena meta fields into meta block');
  assert.ok(loreHtml.includes('◈ 景象') && !loreHtml.includes('坍塌。叙事钩子'), 'formatLoreSections renders clean 景象 section');
  assert.ok(loreHtml.includes('aw-lore-hook') && loreHtml.includes('⚑ 叙事钩子'), 'formatLoreSections renders 叙事钩子 as hook block');

  const journalHtml = formatLoreJournalHtml({ name: '冰川消融', content: rawWorldbookEntry }, 'journal');
  assert.ok(journalHtml.includes('aw-mj-quote') && journalHtml.includes('aw-mj-meta') && journalHtml.includes('aw-mj-hook') && journalHtml.includes('⚑ 叙事钩子'), 'formatLoreJournalHtml renders quote, meta, and 叙事钩子 hook');

  const doc = createMockDocument();
  const UI = { doc, codexTheme: 'journal', devActiveDomain: 'phenology' };
  let savedPayload = null;
  const devCtrl = createDevStudioController({
    UI,
    host: { document: doc },
    opts: {
      api: {
        domains: { list: () => [] },
        environment: createTestEnvironmentApi(),
        authoring: {
          ...createTestAuthoringApi(),
          previewEntry: (_dom, p) => ({
            title: p.comment,
            content: `${p.name}:\n` + Object.entries(p.fields || {}).map(([k, v]) => `  ${k}: ${v}`).join('\n')
          }),
          saveEntry: (_dom, p) => {
            savedPayload = p;
            return { ok: true, replaced: false, entryName: p.name, bookName: '测试现象书' };
          }
        }
      }
    }
  });

  const hydrated = devCtrl.applyEntryToPhenologyDraft({
    name: '冰川消融',
    body: rawWorldbookEntry
  });
  assert.strictEqual(hydrated.note, '在北境，最叫人害怕的从来不是刮得人脸疼的暴风雪，而是明明身处冰原，吹过来的风却突然变得温吞潮湿。', 'hydrates note from 旅人手记');
  assert.strictEqual(hydrated.valence, '恶性', 'hydrates 恶性');
  assert.strictEqual(hydrated.severity, '极端剧烈', 'hydrates 极端剧烈');
  assert.strictEqual(hydrated.slotLabel, '炽暖', 'hydrates 主趋势：炽暖 -> 炽暖');
  assert.strictEqual(hydrated.stage, '积压爆发', 'hydrates 积压爆发');
  assert.ok(hydrated.secondaryTrend.includes('失衡'), 'hydrates 副趋势：失衡');
  assert.strictEqual(hydrated.subRegionsText, '适用大区全境', 'hydrates 适用子区');
  assert.strictEqual(hydrated.seasonCustomText, '春末至盛夏反常回暖期（4至7月）或地脉热流异常期', 'preserves full 时令倾向 phrasing without truncation');
  assert.strictEqual(hydrated.allRegions, false, 'hydrates specific regions from 适用大区');
  assert.ok(hydrated.regionIds.includes('nosgard'), 'hydrates current regions from 适用大区');
  assert.strictEqual(hydrated.scene, '反常积压的暖湿气流与地底热脉在极寒北境轰然爆发，古老冰川成片崩裂坍塌。', 'hydrates scene cleanly');
  assert.strictEqual(hydrated.hook, '依赖冻土与冰面通行的北境陆路商道大面积瘫痪，低洼营地与矿坑面临融冰洪水倒灌。', 'hydrates hook from 叙事钩子');

  // Legacy format compatibility & clean reset of optional fields on switch
  const legacyHydrated = devCtrl.applyEntryToPhenologyDraft({
    name: '旧式微光',
    body: [
      '旧式微光:',
      '  现象性质: 好',
      '  显现时机: 魔力-低',
      '  现象烈度: 极度剧烈',
      '  常见地带: 全大陆',
      '  时令: 全年',
      '  景象: 微光浮动。',
      '  旅途钩子: 旅人驻足。'
    ].join('\n')
  });
  assert.strictEqual(legacyHydrated.valence, '良性', 'legacy 好 maps to 良性');
  assert.strictEqual(legacyHydrated.stage, '低平稳定', 'legacy 低 maps to 低平稳定');
  assert.strictEqual(legacyHydrated.severity, '极端剧烈', 'legacy 极度剧烈 maps to 极端剧烈');
  assert.strictEqual(legacyHydrated.secondaryTrend, '', 'switching entry resets previous secondaryTrend');
  assert.strictEqual(legacyHydrated.subRegionsText, '', 'switching entry resets previous subRegionsText');
  assert.strictEqual(legacyHydrated.note, '', 'switching entry resets previous note');
  assert.strictEqual(legacyHydrated.hook, '旅人驻足。', 'legacy 旅途钩子 maps to hook');

  const bodyDiv = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv });
  const noteTa = bodyDiv.querySelector('[data-aw-dev-p-ta="note"]');
  const hookTa = bodyDiv.querySelector('[data-aw-dev-p-ta="hook"]');
  const subRegInp = bodyDiv.querySelector('[data-aw-dev-p-inp="subRegionsText"]');
  const stableTrendBtn = bodyDiv.querySelector('[data-aw-dev-p-sectrend="平稳（其余四槽在低位）"]');
  assert.ok(noteTa, 'phenology studio form renders [data-aw-dev-p-ta="note"] textarea');
  assert.ok(hookTa, 'phenology studio form renders [data-aw-dev-p-ta="hook"] textarea');
  assert.ok(subRegInp, 'phenology studio form renders [data-aw-dev-p-inp="subRegionsText"] input');
  const subRegChip = bodyDiv.querySelector('[data-aw-dev-p-subreg]');
  assert.ok(subRegChip, 'phenology studio renders structured subregion chips');
  assert.doesNotThrow(() => subRegChip.onclick({ stopPropagation() {} }), 'structured subregion changes resolve parents from effective geo without stale bindings');
  assert.ok(stableTrendBtn, 'phenology studio form renders secondaryTrend chip');
  assert.ok(bodyDiv.innerHTML.includes('旅人手记（第一视角见闻，不进正文提示词、仅作图鉴展示）'), 'renders explicit 旅人手记 label');
  assert.ok(bodyDiv.innerHTML.includes('叙事钩子'), 'renders 叙事钩子 label');

  subRegInp.value = '铁炉堡与熔铁矿区';
  subRegInp.oninput({ stopPropagation() {} });
  stableTrendBtn.onclick({ stopPropagation() {} });
  noteTa.value = '“手心接住的雨滴带着微温的银光。”';
  noteTa.oninput({ stopPropagation() {} });
  hookTa.value = '旅人与施法者在微雨中卸下焦躁。';
  hookTa.oninput({ stopPropagation() {} });
  bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
  assert.ok(savedPayload && savedPayload.fields, 'saveEntry receives phenology payload');
  assert.strictEqual(savedPayload.fields['旅人手记'], '手心接住的雨滴带着微温的银光。', 'payload writes 旅人手记 into fields');
  assert.strictEqual(savedPayload.fields['现象分类'], '良性', 'payload writes 现象分类');
  assert.strictEqual(savedPayload.fields['显现时机'], '低平稳定', 'payload writes 显现时机: 低平稳定');
  assert.strictEqual(savedPayload.fields['现象烈度'], '极端剧烈', 'payload writes 现象烈度: 极端剧烈');
  assert.strictEqual(savedPayload.fields['关联趋势'], '主趋势：魔力 / 副趋势：平稳（其余四槽在低位）', 'payload writes 关联趋势 with 主趋势 and 副趋势');
  assert.strictEqual(savedPayload.fields['适用大区'], '全大陆', 'payload writes 适用大区');
  assert.strictEqual(savedPayload.fields['适用子区'], '铁炉堡与熔铁矿区', 'payload writes 适用子区');
  assert.strictEqual(savedPayload.fields['时令倾向'], '全年', 'payload writes 时令倾向');
  assert.strictEqual(savedPayload.fields['叙事钩子'], '旅人与施法者在微雨中卸下焦躁。', 'payload writes standard 叙事钩子 key into fields');
  assert.strictEqual(savedPayload.fields['旅途钩子'], undefined, 'payload does not emit legacy 旅途钩子 key for phenology');
});

runTest('Batch E3 :: Weather Studio Entry Switch Reset & SubRegion Preservation', 'switching from 10/11/12月 + 晴朗 entry to 虚海倒影 resets stale months/weatherPremise, preserves subRegionIds, and produces non-zero 15x4 heatmap', () => {
  const { parseLoreEntries, expandWorldbookPackRows } = require('../src/loreScanner');
  const { computeWorldWeather } = require('../src/engine');
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const fs = require('fs');
  const path = require('path');
  const legacyWbPath = path.join(__dirname, '../worldbooks/[DLC][拓展][世界天象拓展].json');
  const wbRows = fs.existsSync(legacyWbPath)
    ? Object.values(require(legacyWbPath).entries)
    : [
      ...expandWorldbookPackRows(require('../worldbooks/世界的世界书.json').entries).filter(e => !String(e && e.comment || '').includes('[虚海倒影]')),
      {
        uid: 180,
        comment: '[DLC][天气][虚海倒影]',
        content: '魔力天象-虚海倒影:\n  天象分类: 奇幻 · 短暂异景\n  旅人手记: “天空像水面一样荡开波纹。”\n  源头: 位面折光\n  常见地带: 铁炉堡、伯伦斯主城、碎岛带\n  时令倾向: 全年皆可，无固定季节与天色前提\n  景象: 晴空或云层缝隙间短暂泛起水波般的细微涟漪。\n  旅途钩子: 学者对此高度警觉。'
      }
    ];
  const catalog = parseLoreEntries(wbRows);
  const snap = computeWorldWeather({ seed: 'astaria-default', worldLocation: '奥古斯提姆帝国', loreCatalog: catalog });
  const authoring = createAuthoringRegistry({}, () => {}, () => snap, () => catalog);

  const doc = createMockDocument();
  const UI = { doc, codexTheme: 'journal', devActiveDomain: 'weather', snapshot: snap };
  const devCtrl = createDevStudioController({
    UI,
    host: { document: doc },
    opts: {
      api: {
        domains: {
          list: () => [],
          getCatalog: id => (id === 'weather' ? catalog : null)
        },
        authoring
      }
    }
  });

  // First load a 10/11/12月 + clear entry
  devCtrl.applyEntryToDevDraft({
    name: '冬夜晴霜',
    tier: 'region',
    months: [10, 11, 12],
    periods: ['night'],
    weatherCondition: 'clear',
    summary: '冬夜简介',
    imageUrl: 'https://i.ibb.co/test.png',
    content: '自然天象-冬夜晴霜:\n  源头: 寒潮\n  旅人手记: "冬夜记录"\n  景象: 冬夜晴空\n  旅途钩子: 冬夜钩子'
  });
  assert.strictEqual(UI.devForm.monthsText, '10/11/12月');
  assert.strictEqual(UI.devForm.periodId, 'night');
  assert.strictEqual(UI.devForm.weatherPremise, '晴朗');

  // Now switch to 虚海倒影 (months: null, periods: null, weatherCondition: 'any', subRegionIds: [...])
  const xuhai = catalog.byName['虚海倒影'];
  assert.ok(xuhai, '虚海倒影 exists in weather catalog');
  devCtrl.applyEntryToDevDraft(xuhai);
  assert.strictEqual(UI.devForm.name, '虚海倒影');
  assert.strictEqual(UI.devForm.monthsText, '全年皆可', 'resets monthsText to 全年皆可 when entry.months is null');
  assert.strictEqual(UI.devForm.periodId, 'all', 'resets periodId to all when entry.periods is null');
  assert.strictEqual(UI.devForm.weatherPremise, '任意', 'maps weatherCondition any -> 任意');
  assert.strictEqual(UI.devForm.imageUrl, '', 'resets imageUrl when new entry has none');
  assert.ok(UI.devForm.rule && UI.devForm.rule.geo && Array.isArray(UI.devForm.rule.geo.subRegionIds) && UI.devForm.rule.geo.subRegionIds.includes('augustium_forge'), 'preserves rule.geo.subRegionIds across syncWeatherFormRule');

  const bodyDiv = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv });
  const live = authoring.evaluateDraftLive('weather', UI.devForm);
  assert.ok(live && Array.isArray(live.heatmap), 'evaluateDraftLive returns heatmap for hydrated 虚海倒影');
  const nonZeroRegions = live.heatmap.filter(r => r.seasons.some(p => p > 0)).map(r => r.regionId);
  assert.ok(nonZeroRegions.includes('augustium') && nonZeroRegions.includes('bernes_fog') && nonZeroRegions.includes('solentis'), `hydrated 虚海倒影 heatmap has non-zero regions (${nonZeroRegions.join(',')})`);
});

runTest('Batch E3 :: Structural Arbitrary TravelerNote & Studio Label Preservation', 'recognizes arbitrary 1st non-system note labels (未知留名 / 街角传单) in loreArticleUnit and preserves them on studio round-trip save', () => {
  const { readLoreDossier } = require('../src/loreScanner');
  const customPhenoRaw = [
    '未知留名：“在街角捡到的字条，上面写着今晚的露水是甜的。”',
    '现象分类：良性',
    '显现时机：低平稳定',
    '现象烈度：轻度',
    '关联趋势：主趋势：魔力',
    '适用大区：全大陆',
    '适用子区：适用大区全境',
    '时令倾向：全年',
    '景象：夜露泛着淡银微光，草叶格外清甜。',
    '叙事钩子：炼金术士纷纷提灯出门采露。'
  ].join('\n');

  const customWeatherRaw = [
    '自然天象-迷雾夜航:',
    '  天象分类: 自然天象',
    '  街角传单: "雾里有钟声，切勿应答。"',
    '  常见地带: 索伦蒂斯',
    '  时令倾向: 全年皆可',
    '  景象: 浓白海雾吞没航标。',
    '  叙事钩子: 船长下令封舱静默。'
  ].join('\n');

  // 1. Codex & TextFloat article unit renders arbitrary note labels into quote box without leaking into scene
  const phenoLoreHtml = formatLoreSections(customPhenoRaw, '甜露之夜', '', 'journal', { id: 'phenology:甜露之夜' });
  assert.ok(phenoLoreHtml.includes('aw-lore-quote') && phenoLoreHtml.includes('✦ 未知留名'), 'phenology formatLoreSections renders 未知留名 in quote box');
  assert.ok(phenoLoreHtml.includes('◈ 景象') && !phenoLoreHtml.includes('草叶格外清甜。未知留名'), 'phenology 景象 does not merge with 未知留名');

  const weatherLoreHtml = formatLoreSections(customWeatherRaw, '迷雾夜航', '', 'journal', { tier: 'region' });
  assert.ok(weatherLoreHtml.includes('aw-lore-quote') && weatherLoreHtml.includes('✦ 街角传单'), 'weather formatLoreSections renders 街角传单 in quote box');

  const floatJournalHtml = formatLoreJournalHtml({ name: '迷雾夜航', content: customWeatherRaw }, 'journal');
  assert.ok(floatJournalHtml.includes('aw-mj-quote') && floatJournalHtml.includes('✦ 街角传单'), 'formatLoreJournalHtml renders 街角传单 in quote box');

  // 2. Phenology & Weather studios hydrate and preserve custom note labels at exact structural positions
  const doc = createMockDocument();
  const UI = { doc, codexTheme: 'journal', devActiveDomain: 'phenology' };
  let lastSavedDomain = '';
  let lastSavedPayload = null;
  const devCtrl = createDevStudioController({
    UI,
    host: { document: doc },
    opts: {
      api: {
        domains: { list: () => [] },
        authoring: {
          ...createTestAuthoringApi(),
          previewEntry: (dom, p) => ({
            title: p.comment || `[DLC][天气][${p.name}]`,
            content: p.content || (`${p.name}:\n` + Object.entries(p.fields || {}).map(([k, v]) => `  ${k}: ${v}`).join('\n'))
          }),
          saveEntry: (dom, p) => {
            lastSavedDomain = dom;
            lastSavedPayload = p;
            return { ok: true, replaced: true, entryName: p.name, bookName: '测试书', count: 1 };
          }
        }
      }
    }
  });

  const pf = devCtrl.applyEntryToPhenologyDraft({ name: '甜露之夜', body: customPhenoRaw });
  assert.strictEqual(pf.travelerNoteLabel, '未知留名', 'phenology studio remembers travelerNoteLabel 未知留名');
  assert.strictEqual(pf.note, '在街角捡到的字条，上面写着今晚的露水是甜的。', 'phenology studio hydrates note text');
  const bodyDiv = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv });
  bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(lastSavedDomain, 'phenology');
  assert.strictEqual(Object.keys(lastSavedPayload.fields)[0], '未知留名', 'phenology payload preserves 未知留名 as the 1st field');
  assert.strictEqual(lastSavedPayload.fields['未知留名'], '在街角捡到的字条，上面写着今晚的露水是甜的。');

  UI.devActiveDomain = 'weather';
  const wf = devCtrl.applyEntryToDevDraft({ name: '迷雾夜航', tier: 'region', content: customWeatherRaw });
  assert.strictEqual(wf.travelerNoteLabel, '街角传单', 'weather studio remembers travelerNoteLabel 街角传单');
  assert.strictEqual(wf.quote, '雾里有钟声，切勿应答。', 'weather studio hydrates quote text');
  assert.strictEqual(wf.hook, '船长下令封舱静默。', 'weather studio compatibly hydrates 叙事钩子');
  assert.strictEqual(wf.hookLabel, '叙事钩子', 'weather studio remembers original hookLabel 叙事钩子');
  devCtrl.renderDevStudioPane({ bodyDiv });
  bodyDiv.querySelector('[data-aw-dev="save"]').onclick({ stopPropagation() {} });
  assert.strictEqual(lastSavedDomain, 'weather');
  const reParsedWeather = readLoreDossier(lastSavedPayload.content, 'weather', '迷雾夜航');
  assert.strictEqual(reParsedWeather.travelerNoteLabel, '街角传单', 'saved weather content places 街角传单 immediately after 天象分类 so readLoreDossier re-parses it identically');
  assert.ok(reParsedWeather.travelerNote.includes('雾里有钟声，切勿应答。'));
});

runTest('Batch E3 :: Studio Load Entry Search Filter', 'filters by keyword/multi-token without rebuilding shell, preserves origIdx, guards IME composition & empty value="", isolates domains, and unlocks on openAndLoadEntry', () => {
  const doc = createMockDocument();
  const phenoCatalog = [
    { id: 'phenology:冬夜晴霜', name: '冬夜晴霜', categoryLabel: '中性', severityLabel: '轻度', body: '现象分类：中性\n关联趋势：主趋势：严寒\n适用大区：诺斯加德\n景象：冬夜微霜。' },
    { id: 'phenology:沙海融化', name: '沙海融化', categoryLabel: '恶性', severityLabel: '剧烈', body: '现象分类：恶性\n关联趋势：主趋势：炽暖\n适用大区：暴风沙漠\n景象：沙海玻璃化。' },
    { id: 'phenology:冰川消融', name: '冰川消融', categoryLabel: '恶性', severityLabel: '极端剧烈', body: '现象分类：恶性\n关联趋势：主趋势：炽暖\n适用大区：永冻冰原\n景象：万年冰壁崩塌。' },
    { id: 'phenology:天之泪雨·平息', name: '天之泪雨·平息', categoryLabel: '中性', severityLabel: '中度', body: '现象分类：中性\n关联趋势：主趋势：魔力\n适用大区：全大陆\n景象：温润泪雨平息争端。' },
    { id: 'phenology:天之泪雨·哀伤', name: '天之泪雨·哀伤', categoryLabel: '恶性', severityLabel: '剧烈', body: '现象分类：恶性\n关联趋势：主趋势：失衡\n适用大区：全大陆\n景象：苦涩冷雨笼罩原野。' }
  ];
  const weatherCatalog = [
    { name: '暴风雪', tier: 'region', regionIds: ['nosgard'], summary: '北境暴雪', content: '自然天象-暴风雪:\n  景象: 暴雪漫天。' },
    { name: '虚海倒影', tier: 'region', regionIds: ['augustium'], summary: '异界倒影', content: '奇幻天象-虚海倒影:\n  景象: 高空涟漪。' }
  ];
  const creatureCatalog = [
    { id: 'c_1', name: '霜冠林枭', classification: '自然魔物', body: '霜冠林枭:\n  生物分类: 自然魔物' },
    { id: 'c_2', name: '熔岩火蜥', classification: '元素生物', body: '熔岩火蜥:\n  生物分类: 元素生物' }
  ];

  const UI = { doc, codexTheme: 'journal', devActiveDomain: 'phenology' };
  const devCtrl = createDevStudioController({
    UI,
    host: { document: doc },
    opts: {
      api: {
        domains: {
          list: () => [],
          getCatalog: dom => {
            if (dom === 'weather') return { all: weatherCatalog, enabled: weatherCatalog };
            if (dom === 'creature') return { all: creatureCatalog, entries: creatureCatalog };
            if (dom === 'phenology') return { all: phenoCatalog };
            return { all: [] };
          },
          getEvaluatedState: dom => (dom === 'phenology' ? { entries: phenoCatalog } : null)
        },
        authoring: {
          ...createTestAuthoringApi(),
          previewEntry: (_dom, p) => ({ title: p.comment || p.name, content: p.content || '' })
        }
      }
    }
  });

  const bodyDiv = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv });

  const formDivRef = bodyDiv.querySelector('.aw-dev-form');
  const searchInp = bodyDiv.querySelector('[data-aw-dev-load-search="1"]');
  const clearBtn = bodyDiv.querySelector('[data-aw-dev-load-clear="1"]');
  const loadSel = bodyDiv.querySelector('[data-aw-dev-load-entry="1"]');
  assert.ok(searchInp && clearBtn && loadSel, 'renders .aw-dev-load-group with search input, clear button, and select');

  // 1 & 2. Typing filters in-place without rebuilding formDiv/searchInp, preserves draft & maps origIdx
  UI.devPhenologyForm.name = '未保存新草稿';
  searchInp.value = '泪雨';
  searchInp.oninput({ stopPropagation() {} });
  assert.strictEqual(bodyDiv.querySelector('.aw-dev-form'), formDivRef, 'formDiv DOM reference is not rebuilt during search input');
  assert.strictEqual(bodyDiv.querySelector('[data-aw-dev-load-search="1"]'), searchInp, 'searchInp DOM reference is preserved');
  assert.strictEqual(UI.devPhenologyForm.name, '未保存新草稿', 'unsaved draft name is untouched by filtering');

  const optsAfterFilter = loadSel.querySelectorAll('option');
  assert.strictEqual(optsAfterFilter.length, 3, 'select has 1 header + 2 matched options');
  assert.ok(optsAfterFilter[0].textContent.includes('2 / 5'), 'header option shows 2 / 5 matched count');
  assert.strictEqual(optsAfterFilter[1].getAttribute('value'), '3', '1st matched option preserves origIdx="3"');
  assert.strictEqual(optsAfterFilter[2].getAttribute('value'), '4', '2nd matched option preserves origIdx="4"');

  // Empty value="" selection must NOT load index 0
  loadSel.value = '';
  loadSel.onchange({ stopPropagation() {} });
  assert.strictEqual(UI.devPhenologyForm.name, '未保存新草稿', 'selecting value="" does not accidentally load index 0');

  // Selecting value="4" loads index 4 (天之泪雨·哀伤), not index 1
  loadSel.value = '4';
  loadSel.onchange({ stopPropagation() {} });
  assert.strictEqual(UI.devPhenologyForm.name, '天之泪雨·哀伤', 'selecting origIdx 4 hydrates 天之泪雨·哀伤');
  assert.strictEqual(UI.devPhenologyForm.scene, '苦涩冷雨笼罩原野。');

  // 3. Chinese IME composition guard
  const searchInp2 = bodyDiv.querySelector('[data-aw-dev-load-search="1"]');
  const loadSel2 = bodyDiv.querySelector('[data-aw-dev-load-entry="1"]');
  const fireEvt = (el, type, extra) => {
    const list = (el._listeners && el._listeners[type]) || [];
    list.forEach(fn => fn(Object.assign({ stopPropagation() {}, preventDefault() {} }, extra)));
  };
  fireEvt(searchInp2, 'compositionstart');
  searchInp2.value = 'bing';
  searchInp2.oninput({ stopPropagation() {}, isComposing: true });
  assert.strictEqual(loadSel2.querySelectorAll('option').length, 3, 'options do not jump during IME composition');
  searchInp2.value = '冰';
  fireEvt(searchInp2, 'compositionend');
  const iceOpts = loadSel2.querySelectorAll('option');
  assert.strictEqual(iceOpts.length, 2, 'compositionend triggers filter for 冰 (1 match + header)');
  assert.strictEqual(iceOpts[1].getAttribute('value'), '2', '冰 matches origIdx 2 (冰川消融)');

  // 4. Per-domain isolation across domain tabs
  bodyDiv.querySelector('[data-aw-dev-domain="creature"]').onclick({ stopPropagation() {} });
  const creatureSearchInp = bodyDiv.querySelector('[data-aw-dev-load-search="1"]');
  const creatureSel = bodyDiv.querySelector('[data-aw-dev-load-entry="1"]');
  assert.strictEqual(creatureSearchInp.getAttribute('value'), '', 'creature domain search starts empty');
  assert.strictEqual(creatureSel.querySelectorAll('option').length, 3, 'creature domain shows all 2 creatures + header');

  bodyDiv.querySelector('[data-aw-dev-domain="phenology"]').onclick({ stopPropagation() {} });
  assert.strictEqual(bodyDiv.querySelector('[data-aw-dev-load-search="1"]').getAttribute('value'), '冰', 'phenology domain restores its saved search query 冰');

  // 5. Empty result state + clear button & Escape recovery
  const searchInp3 = bodyDiv.querySelector('[data-aw-dev-load-search="1"]');
  const loadSel3 = bodyDiv.querySelector('[data-aw-dev-load-entry="1"]');
  const clearBtn3 = bodyDiv.querySelector('[data-aw-dev-load-clear="1"]');
  searchInp3.value = '不存在的XYZ';
  searchInp3.oninput({ stopPropagation() {} });
  const emptyOpts = loadSel3.querySelectorAll('option');
  assert.strictEqual(emptyOpts.length, 1, 'empty match renders only disabled warning option');
  assert.ok(emptyOpts[0].textContent.includes('0 / 5'), 'warning option shows 0 / 5');
  assert.strictEqual(clearBtn3.style.display, '', 'clear button is visible when query is non-empty');

  fireEvt(searchInp3, 'keydown', { key: 'Escape' });
  assert.strictEqual(searchInp3.value, '', 'Escape clears search input value');
  assert.strictEqual(loadSel3.querySelectorAll('option').length, 6, 'Escape restores all 5 phenology options + header');

  searchInp3.value = '沙漠 剧烈';
  searchInp3.oninput({ stopPropagation() {} });
  assert.strictEqual(loadSel3.querySelectorAll('option').length, 2, 'multi-token AND query matches 沙海融化');
  clearBtn3.onclick({ stopPropagation() {} });
  assert.strictEqual(loadSel3.querySelectorAll('option').length, 6, 'clicking clear button restores all options');

  // 6. openAndLoadEntry auto-unlocks mismatched domain filter
  UI.devLoadSearchByDomain.weather = '暴雪';
  devCtrl.openAndLoadEntry('weather', '虚海倒影');
  devCtrl.renderDevStudioPane({ bodyDiv });
  assert.strictEqual(UI.devLoadSearchByDomain.weather, '', 'openAndLoadEntry clears incompatible weather search filter');
  const weatherSelOpts = bodyDiv.querySelector('[data-aw-dev-load-entry="1"]').querySelectorAll('option');
  assert.strictEqual(weatherSelOpts.length, 3, 'all weather options are visible after openAndLoadEntry unlock');
});

runTest('Batch E3 :: Phenology Studio 5-Slot Explicit Gates, Weight & 0..155 Sandbox', 'supports dual sliders/number inputs 0..155, single-card weight, lossless explicitRule hydration with travelerNoteLabel, pure-text zero pollution, and in-place DOM updates', () => {
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
  const { computeWorldWeather } = require('../src/engine');
  const snap = computeWorldWeather({ seed: 'regression', worldLocation: '诺斯加德-白港' });
  const authoring = createAuthoringRegistry({}, () => {}, () => snap, () => null);

  const doc = createMockDocument();
  const UI = {
    doc,
    codexTheme: 'journal',
    devActiveDomain: 'phenology',
    devPhenoSimSlots: { heat: 132, cold: 40, drought: 25, mana: 80, imbalance: 20 }
  };
  let savedPayload = null;
  const devCtrl = createDevStudioController({
    UI,
    host: { document: doc },
    opts: {
      api: {
        domains: { list: () => [] },
        authoring: {
          ...createTestAuthoringApi(),
          previewEntry: (dom, p) => authoring.previewEntry(dom, p),
          evaluateDraftLive: (dom, p, opt) => authoring.evaluateDraftLive(dom, p, opt),
          saveEntry: (_dom, p) => {
            savedPayload = p;
            return { ok: true, replaced: false, entryName: p.name, bookName: '现象测试书' };
          }
        }
      }
    }
  });

  // 4. Pure-text legacy entry zero-pollution check first
  const legacyEntry = parsePhenomenaEntries([{
    comment: '[DLC][现象][借势的炉火]',
    content: [
      '旅人手记：“炉火借着暖流蹿得老高。”',
      '现象分类：良性',
      '显现时机：趋势渐浓',
      '现象烈度：轻度',
      '关联趋势：主趋势：炽暖',
      '适用大区：全大陆',
      '适用子区：适用大区全境',
      '时令倾向：全年',
      '景象：工坊炉火格外旺盛。',
      '叙事钩子：铁匠铺效率倍增。'
    ].join('\n')
  }])[0];
  devCtrl.applyEntryToPhenologyDraft(legacyEntry);
  const bodyDiv = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv });
  bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(savedPayload.rule, undefined, 'pure-text entry without explicit edits does not emit payload.rule');
  assert.ok(!bodyDiv.querySelector('.aw-dev-raw').textContent.includes('astaria-phenology-rules:v1'), 'raw preview has no <%# astaria-phenology-rules:v1 %> tail for pure-text entry');

  // 1, 2 & 5. Dual sliders / number inputs + weight + 0..155 sandbox + zero focus loss
  const heatNumMin = bodyDiv.querySelector('[data-aw-dev-p-gate-num-min="heat"]');
  const heatSliderMax = bodyDiv.querySelector('[data-aw-dev-p-gate-max="heat"]');
  const coldNumMin = bodyDiv.querySelector('[data-aw-dev-p-gate-num-min="cold"]');
  const coldNumMax = bodyDiv.querySelector('[data-aw-dev-p-gate-num-max="cold"]');
  const weightInp = bodyDiv.querySelector('[data-aw-dev-p-weight="1"]');
  assert.ok(heatNumMin && heatSliderMax && coldNumMin && coldNumMax && weightInp, 'phenology rule box renders 5-slot number/slider controls and weight input');

  heatNumMin.value = '98';
  heatNumMin.oninput({ stopPropagation() {} });
  heatSliderMax.value = '155';
  heatSliderMax.oninput({ stopPropagation() {} });

  coldNumMin.value = '0';
  coldNumMin.oninput({ stopPropagation() {} });
  coldNumMax.value = '55';
  coldNumMax.oninput({ stopPropagation() {} });

  weightInp.value = '0.06';
  weightInp.oninput({ stopPropagation() {} });

  // Verify DOM references did not rebuild on input (zero focus loss)
  assert.strictEqual(bodyDiv.querySelector('[data-aw-dev-p-gate-num-min="heat"]'), heatNumMin, 'heat number input reference preserved across oninput');
  assert.strictEqual(bodyDiv.querySelector('[data-aw-dev-p-weight="1"]'), weightInp, 'weight input reference preserved across oninput');
  assert.ok(bodyDiv.querySelector('[data-aw-dev-p-gate-lbl="heat"]').textContent.includes('[98..155+)'), 'heat label displays [98..155+)');
  assert.ok(bodyDiv.querySelector('[data-aw-dev-p-gate-lbl="cold"]').textContent.includes('[0..55)'), 'cold label displays [0..55)');

  bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
  assert.ok(savedPayload.rule, 'explicit slot edits produce payload.rule');
  assert.strictEqual(savedPayload.rule.weight, 0.06, 'payload.rule.weight equals 0.06');
  assert.deepStrictEqual(savedPayload.rule.slotGates, [
    { slot: 'heat', stage: 'high', min: 98 },
    { slot: 'cold', stage: 'custom', min: 0, max: 55 }
  ], 'slotGates omits max when 155 and uses stage custom for [0..55)');
  assert.ok(bodyDiv.querySelector('.aw-dev-raw').textContent.includes('astaria-phenology-rules:v1'), 'raw preview includes <%# astaria-phenology-rules:v1 %>');

  // Check 0..155 supercritical sandbox activation (heat=132 in [98..155+), cold=40 in [0..55))
  const badgeActive = bodyDiv.querySelector('[data-aw-dev-pheno-active]');
  assert.strictEqual(badgeActive.getAttribute('data-aw-dev-pheno-active'), '1', 'sandbox lights up active badge at supercritical heat=132 & cold=40');
  assert.ok(bodyDiv.querySelector('.aw-dev-preview').textContent.includes('0.06'), 'sandbox preview reflects custom baseWeight 0.06');

  const coldSimSlider = bodyDiv.querySelector('[data-aw-dev-sim-slot="cold"]');
  coldSimSlider.value = '60';
  coldSimSlider.oninput({ stopPropagation() {} });
  assert.strictEqual(bodyDiv.querySelector('[data-aw-dev-pheno-active]').getAttribute('data-aw-dev-pheno-active'), '0', 'sliding cold to 60 (>=55) immediately deactivates sandbox badge');

  // 3. Lossless hydration of entry with explicitRule + custom travelerNoteLabel + preserved extra rule keys
  const parsedExplicitEntry = parsePhenomenaEntries([{
    comment: '[DLC][现象][星渊夜涌]',
    content: [
      '未知留名：“测试引言手记”',
      '现象分类：中性',
      '显现时机：趋势渐浓',
      '现象烈度：剧烈',
      '关联趋势：主趋势：魔力',
      '适用大区：全大陆',
      '适用子区：适用大区全境',
      '时令倾向：全年',
      '景象：夜色中魔力如潮水暗涌。',
      '叙事钩子：夜行者感知倍增。',
      '<%# astaria-phenology-rules:v1',
      JSON.stringify({
        nightOnly: true,
        slotGates: [{ slot: 'mana', stage: 'custom', min: 70, max: 95 }],
        weight: 0.12
      }, null, 2),
      '%>'
    ].join('\n')
  }])[0];

  const hydratedExplicit = devCtrl.applyEntryToPhenologyDraft(parsedExplicitEntry);
  assert.strictEqual(hydratedExplicit.travelerNoteLabel, '未知留名', 'preserves arbitrary travelerNoteLabel 未知留名');
  assert.strictEqual(hydratedExplicit.note, '测试引言手记', 'hydrates note text');
  assert.strictEqual(hydratedExplicit._ruleUi.slots.mana.enabled, true, 'mana slot enabled from explicitRule');
  assert.strictEqual(hydratedExplicit._ruleUi.slots.mana.min, 70, 'mana min=70 not overwritten by 趋势渐浓 text');
  assert.strictEqual(hydratedExplicit._ruleUi.slots.mana.max, 95, 'mana max=95 not overwritten by 趋势渐浓 text');
  assert.strictEqual(hydratedExplicit._ruleUi.slots.heat.enabled, false, 'other 4 slots remain disabled');
  assert.strictEqual(hydratedExplicit._ruleUi.weight, '0.12', 'hydrates explicit weight 0.12');

  devCtrl.renderDevStudioPane({ bodyDiv });
  bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(savedPayload.fields['未知留名'], '测试引言手记', 'round-trip preserves 未知留名');
  assert.strictEqual(savedPayload.rule.nightOnly, true, 'round-trip preserves _preservedRuleBase.nightOnly');
  assert.strictEqual(savedPayload.rule.weight, 0.12, 'round-trip preserves explicit weight 0.12');
  assert.deepStrictEqual(savedPayload.rule.slotGates, [{ slot: 'mana', stage: 'custom', min: 70, max: 95 }], 'round-trip preserves exact [70..95) gate');
});

runTest('Batch E3 :: Stage 2B Declarative Journal Layout Engine & 7 Safe Slots', 'renders 7 slots (excluding prompt-only), groups directory by groupByField, filters via topbar chips, infers layout for legacy manifests, and supports hideWhenLocked & showNDimRadar', () => {
  const { resolveCustomManifestLayout, renderCustomDomainArticleHtml } = require('../src/ui/units/loreArticleUnit');
  const { createCodexPageRegistry } = require('../src/ui/registry/codexPageRegistry');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');

  // 1. Legacy manifest without layout or slot automatically infers groupByField, subtitleField & slots
  const legacyManifest = {
    id: 'custom_flora',
    label: '植物',
    tabIcon: '🌿',
    entryPrefix: '[DLC][植物]',
    fields: [
      { key: '分类', label: '分类', type: 'select', options: ['草本', '木本'] },
      { key: '分布地带', label: '分布地带', type: 'text' },
      { key: '外观特征', label: '外观特征', type: 'textarea' },
      { key: '采摘与用途', label: '采摘与用途', type: 'textarea' }
    ]
  };
  const inferred = resolveCustomManifestLayout(legacyManifest);
  assert.strictEqual(inferred.preset, 'parchment-journal', 'defaults to parchment-journal preset');
  assert.strictEqual(inferred.groupByField, '分类', 'infers first select field as groupByField');
  assert.strictEqual(inferred.subtitleField, '分布地带', 'infers first non-group text field as subtitleField');
  assert.deepStrictEqual(
    inferred.fields.map(f => f.slot),
    ['pill', 'meta-grid', 'section', 'hook'],
    'infers pill, meta-grid, section, hook slots for legacy fields'
  );

  // 2. Explicit 7-slot manifest rendering (verify prompt-only is hidden, XSS is escaped, unknown slot falls back to section)
  const sevenSlotManifest = {
    id: 'custom_relic',
    label: '遗物',
    tabIcon: '🏺',
    entryPrefix: '[DLC][遗物]',
    enabledSignals: ['axis.temperature', 'axis.moisture', 'axis.mana'],
    layout: {
      preset: 'field-archive',
      groupByField: '品阶',
      subtitleField: '出土年代',
      showNDimRadar: 'auto',
      hideWhenLocked: false
    },
    fields: [
      { key: '品阶', label: '品阶', type: 'select', options: ['凡品', '圣遗'], slot: 'pill' },
      { key: '纹章配图', label: '纹章配图', type: 'text', slot: 'illustration' },
      { key: '铭文手记', label: '铭文手记', type: 'textarea', slot: 'quote' },
      { key: '出土年代', label: '出土年代', type: 'text', slot: 'meta-grid' },
      { key: '材质', label: '材质', type: 'text', slot: 'meta-grid' },
      { key: '形制考据', label: '形制考据', type: 'textarea', slot: 'section' },
      { key: '异变反应', label: '异变反应', type: 'textarea', slot: 'unknown_future_slot' },
      { key: '交互钩子', label: '交互钩子', type: 'textarea', slot: 'hook' },
      { key: '后台暗线', label: '后台暗线', type: 'textarea', slot: 'prompt-only', injectOnHere: true }
    ]
  };
  const sampleEntry = {
    id: '星盘残片',
    name: '星盘残片',
    fields: {
      '品阶': '圣遗',
      '纹章配图': 'https://example.com/astrolabe.png',
      '铭文手记': '“星轨交汇之时，青铜亦会低语。”',
      '出土年代': '第一纪元末',
      '材质': '陨铁青铜',
      '形制考据': '表面刻有十二星宫刻度。<script>alert(1)</script>',
      '异变反应': '满月夜微热。',
      '交互钩子': '可持往占星塔破译。',
      '后台暗线': 'SECRET_PROMPT_ONLY_DO_NOT_SHOW_IN_READER'
    },
    rules: {
      weight: 1.5,
      ranges: { 'axis.temperature': [10, 80], 'axis.moisture': [20, 75], 'axis.mana': [50, 100] }
    }
  };
  const articleHtml = renderCustomDomainArticleHtml(sevenSlotManifest, sampleEntry);
  assert.ok(articleHtml.includes('data-aw-cd-preset="field-archive"'), 'renders field-archive preset wrapper');
  assert.ok(articleHtml.includes('data-aw-cd-slot="pill"') && articleHtml.includes('圣遗'), 'renders pill slot');
  assert.ok(articleHtml.includes('data-aw-cd-slot="illustration"') && articleHtml.includes('https://example.com/astrolabe.png'), 'renders illustration slot');
  assert.ok(articleHtml.includes('data-aw-cd-slot="quote"') && articleHtml.includes('✦ 铭文手记'), 'renders quote slot');
  assert.ok(articleHtml.includes('data-aw-cd-slot="meta-grid"') && articleHtml.includes('第一纪元末') && articleHtml.includes('陨铁青铜'), 'renders meta-grid slot');
  assert.ok(articleHtml.includes('data-aw-cd-slot="section"') && articleHtml.includes('◈ 形制考据') && articleHtml.includes('◈ 异变反应'), 'renders section slot and degrades unknown slot to section');
  assert.ok(articleHtml.includes('data-aw-cd-slot="hook"') && articleHtml.includes('⚑ 交互钩子'), 'renders hook slot');
  assert.ok(!articleHtml.includes('SECRET_PROMPT_ONLY_DO_NOT_SHOW_IN_READER') && !articleHtml.includes('后台暗线'), 'prompt-only slot is excluded from reader HTML');
  assert.ok(!articleHtml.includes('<script>alert(1)</script>') && articleHtml.includes('&lt;script&gt;'), 'all field values are HTML-escaped');

  // 3. CodexPageRegistry integration: grouped directory tree, topbar filter chips, NDim radar & edit button
  const doc = createMockDocument();
  const catalogEntries = [
    sampleEntry,
    {
      id: '锈蚀铜铃',
      name: '锈蚀铜铃',
      fields: { '品阶': '凡品', '出土年代': '第三纪元', '形制考据': '寻常车马铜铃。', '后台暗线': 'HIDDEN_BELL_SECRET' },
      rules: { weight: 1, ranges: {} }
    }
  ];
  const UI = { doc, codexOpen: true, codexDomain: 'custom_relic', codexTheme: 'journal', snapshot: { environment: { axes: { temperature: 45, moisture: 50, mana: 70 } } } };
  let reg;
  const liveCtx = {
    UI,
    opts: {
      api: {
        domains: {
          list: () => [{ id: 'custom_relic', label: '遗物', capabilities: ['codex'] }],
          getCatalog: id => (id === 'custom_relic' ? { all: catalogEntries } : { all: [] }),
          getEvaluatedState: id => (id === 'custom_relic' ? { pickedIds: ['星盘残片'] } : null)
        },
        authoring: {
          ...createTestAuthoringApi(),
          getDomainMeta: id => (id === 'custom_relic' ? sevenSlotManifest : null)
        },
        pool: {
          getItemPolicy: () => ({ mode: 'normal', muted: false }),
          setItemMode: () => {},
          toggleItemMuted: () => {}
        }
      }
    },
    requestRender: () => { if (reg && UI.codexModal?._awShell) reg.renderActivePage(UI.codexModal._awShell); }
  };
  reg = createCodexPageRegistry(liveCtx);
  liveCtx.pageRegistry = reg;
  reg.syncManifestPages();
  const modal = doc.createElement('div');
  UI.codexModal = modal;
  const shell = ensureWorkbenchShell(modal, liveCtx);
  reg.renderActivePage(shell);

  const readerEl = shell.bodyDiv.querySelector('.aw-codex-reader');
  const listEl = shell.bodyDiv.querySelector('.aw-codex-list');
  assert.ok(shell.filtersDiv.innerHTML.includes('data-aw-cd-filter-chip="圣遗"') && shell.filtersDiv.innerHTML.includes('data-aw-cd-filter-chip="凡品"'), 'filterToolbarUnit renders topbar category filter chips');
  assert.ok(listEl.innerHTML.includes('data-aw-dir-group="圣遗"') && listEl.innerHTML.includes('data-aw-dir-group="凡品"'), 'directoryTreeUnit renders collapsible groups by groupByField');
  assert.ok(listEl.innerHTML.includes('第一纪元末'), 'directoryTreeUnit renders subtitleField');
  assert.ok(readerEl.innerHTML.includes('data-aw-cd-ndim="polygon-radar"'), 'ndimViewUnit mounts polygon radar when entry has 3 range gates');
  assert.ok(!readerEl.innerHTML.includes('SECRET_PROMPT_ONLY_DO_NOT_SHOW_IN_READER'), 'prompt-only field stays hidden in codex reader');

  // Filter chip click filters list to 凡品
  const fanChip = shell.filtersDiv.querySelector('[data-aw-cd-filter-chip="凡品"]');
  fanChip.onclick({ stopPropagation() {} });
  const readerAfterFilter = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(readerAfterFilter.innerHTML.includes('锈蚀铜铃') && !readerAfterFilter.innerHTML.includes('data-aw-cd-ndim="polygon-radar"'), 'filtering to 凡品 selects 锈蚀铜铃 and auto-skips ndim radar when entry has no range gates');
});

runTest('Batch E3 :: Stage 2C Studio Signal Selector, Presets, Custom Rules & Live Journal Preview', 'supports __manifest__ signal presets/checkboxes + slot/layout round-trip, custom_* dynamic range/enum-multi/keyword-any controls with astaria-custom-rules:v1, and [表单结构 | 手账实景] preview switcher', () => {
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const { computeWorldWeather } = require('../src/engine');
  const snap = computeWorldWeather({ seed: 'regression', worldLocation: '诺斯加德-白港' });
  const authoring = createAuthoringRegistry({}, () => {}, () => snap, () => null, () => ({
    recentChatText: '旅人弯腰在雪林间采摘冰晶草。'
  }));

  let customMeta = {
    id: 'custom_flora',
    label: '植物',
    tabIcon: '🌿',
    entryPrefix: '[DLC][植物]',
    maxItemsPerTurn: 1,
    promptHeader: '当地可见植物风物',
    enabledSignals: ['geo.regions', 'axis.temperature', 'context.chatKeywords'],
    dependsOnDomains: [],
    layout: {
      preset: 'parchment-journal',
      groupByField: '分类',
      subtitleField: '分布地带',
      showNDimRadar: 'auto',
      hideWhenLocked: false
    },
    fields: [
      { key: '分类', label: '分类', type: 'select', options: ['草本', '木本'], injectOnHere: false, slot: 'pill' },
      { key: '分布地带', label: '分布地带', type: 'text', options: [], injectOnHere: false, slot: 'meta-grid' },
      { key: '外观特征', label: '外观特征', type: 'textarea', options: [], injectOnHere: true, slot: 'section' },
      { key: '暗线备注', label: '暗线备注', type: 'textarea', options: [], injectOnHere: true, slot: 'prompt-only' }
    ]
  };
  authoring.registerAdapter('custom_flora', customMeta);

  const doc = createMockDocument();
  const UI = { doc, codexTheme: 'journal', devActiveDomain: '__manifest__' };
  let savedManifestContent = '';
  let savedCustomPayload = null;
  const devCtrl = createDevStudioController({
    UI,
    host: { document: doc },
    opts: {
      api: {
        domains: { list: () => [{ id: 'custom_flora', label: '植物', capabilities: ['codex'] }] },
        authoring: Object.assign({}, authoring, {
          saveEntry: (dom, p) => {
            if (p.uid === 0) savedManifestContent = p.content;
            else savedCustomPayload = p;
            return { ok: true, replaced: true, entryName: p.name, bookName: '植物测试书' };
          }
        })
      }
    }
  });

  const bodyDiv = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv });

  // 1. __manifest__ signal preset button + slot selector + layout config + preview mode switcher
  const presetBtn = bodyDiv.querySelector('[data-aw-dev-m-preset="五槽现象与跨系统伴生"]');
  assert.ok(presetBtn, 'renders DOMAIN_SIGNAL_PRESETS one-click buttons');
  presetBtn.onclick({ stopPropagation() {} });
  assert.ok(UI.devManifestForm.enabledSignals.includes('slot.mana') && UI.devManifestForm.enabledSignals.includes('context.chatKeywords'), 'clicking preset populates enabledSignals');
  assert.ok(UI.devManifestForm.dependsOnDomains.includes('phenology') && UI.devManifestForm.dependsOnDomains.includes('weather'), 'automatically derives dependsOnDomains [phenology, weather]');

  const slotSel0 = bodyDiv.querySelector('[data-aw-dev-m-fslot="0"]');
  assert.ok(slotSel0, 'renders per-field slot selector dropdown');
  slotSel0.value = 'quote';
  slotSel0.onchange({ stopPropagation() {} });
  assert.strictEqual(UI.devManifestForm.fields[0].slot, 'quote', 'changing slot dropdown updates field.slot');

  // Toggle right-pane preview mode between journal and form
  assert.ok(bodyDiv.querySelector('[data-aw-dev-preview-pane="journal"]'), 'defaults to Hand-Journal live preview');
  bodyDiv.querySelector('[data-aw-dev-preview-mode="form"]').onclick({ stopPropagation() {} });
  assert.ok(bodyDiv.querySelector('[data-aw-dev-preview-pane="form"]'), 'switches to Form Structure preview');
  bodyDiv.querySelector('[data-aw-dev-preview-mode="journal"]').onclick({ stopPropagation() {} });
  assert.ok(bodyDiv.querySelector('[data-aw-dev-preview-pane="journal"]'), 'switches back to Hand-Journal live preview');

  bodyDiv.querySelector('[data-aw-dev-manifest-save="1"]').onclick({ stopPropagation() {} });
  assert.ok(savedManifestContent.includes('"enabledSignals"') && savedManifestContent.includes('"dependsOnDomains"') && savedManifestContent.includes('"layout"') && savedManifestContent.includes('"slot": "quote"'), 'saved uid:0 manifest persists enabledSignals, dependsOnDomains, layout, and field slots');

  // 2. custom_flora entry editing: dynamic range / enum-multi / keyword-any controls & astaria-custom-rules:v1
  bodyDiv.querySelector('[data-aw-dev-domain="custom_flora"]').onclick({ stopPropagation() {} });
  const tempNumMax = bodyDiv.querySelector('[data-aw-dev-x-sig-num-max="axis.temperature"]');
  const regChip = bodyDiv.querySelector('[data-aw-dev-x-sig-val="nosgard"]');
  const kwInp = bodyDiv.querySelector('[data-aw-dev-x-sig-tags="context.chatKeywords"]');
  const weightInp = bodyDiv.querySelector('[data-aw-dev-x-weight="1"]');
  assert.ok(tempNumMax && regChip && kwInp && weightInp, 'custom_flora dynamically renders only its enabled signals (axis.temperature, geo.regions, context.chatKeywords) + weight');
  assert.strictEqual(bodyDiv.querySelector('[data-aw-dev-x-sig-min="slot.heat"]'), null, 'disabled signals (like slot.heat) are not rendered');

  const nameInp = bodyDiv.querySelector('[data-aw-dev-x-inp="name"]');
  nameInp.value = '霜脉冰晶草';
  nameInp.oninput({ stopPropagation() {} });

  tempNumMax.value = '65';
  tempNumMax.oninput({ stopPropagation() {} });
  assert.strictEqual(bodyDiv.querySelector('[data-aw-dev-x-sig-num-max="axis.temperature"]'), tempNumMax, 'range number input updates in-place without losing focus');

  regChip.onclick({ stopPropagation() {} });
  kwInp.value = '采摘, 挖掘';
  kwInp.oninput({ stopPropagation() {} });
  weightInp.value = '1.8';
  weightInp.oninput({ stopPropagation() {} });

  const rawText = bodyDiv.querySelector('.aw-dev-raw').textContent;
  assert.ok(rawText.includes('astaria-custom-rules:v1'), 'preview serializes <%# astaria-custom-rules:v1 %>');
  assert.strictEqual(bodyDiv.querySelector('[data-aw-dev-x-active]').getAttribute('data-aw-dev-x-active'), '1', 'live signal evaluation lights up active badge when nosgard + temp + chatKeyword match');

  bodyDiv.querySelector('[data-aw-dev-x-save="1"]').onclick({ stopPropagation() {} });
  assert.ok(savedCustomPayload && savedCustomPayload.rule, 'saving custom entry outputs payload.rule');
  assert.strictEqual(savedCustomPayload.rule.weight, 1.8);
  assert.deepStrictEqual(savedCustomPayload.rule.ranges['axis.temperature'], [0, 65]);
  assert.deepStrictEqual(savedCustomPayload.rule.in['geo.regions'], ['nosgard']);
  assert.deepStrictEqual(savedCustomPayload.rule.upstream['context.chatKeywords'], ['采摘', '挖掘']);

  // Verify legacy axes.temp round-trip hydration into new ranges['axis.temperature']
  const legacyHydrated = devCtrl.applyEntryToCustomDraft('custom_flora', {
    name: '老版火绒草',
    fields: { '分类': '草本' },
    rule: { axes: { temp: [30, 90] } }
  }, customMeta);
  assert.strictEqual(legacyHydrated._signalUi.ranges['axis.temperature'].enabled, true);
  assert.strictEqual(legacyHydrated._signalUi.ranges['axis.temperature'].min, 30);
  assert.strictEqual(legacyHydrated._signalUi.ranges['axis.temperature'].max, 90);
});

runTest('Batch E3 :: Creature 5-Tier Ecological Frequency (生态频度) Alignment', 'aligns 5 tiers (常见/偶见/罕见/奇珍/传说) across studio dropdown, legacy 少见/稀有 hydration, codex Morandi capsules & filter chips, and textFloat meta', () => {
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { buildCombinedUiStylesheet } = require('../src/ui/styles/uiStyles');

  // 1. Stylesheet contains all 5 Morandi rarity capsule rules
  const css = buildCombinedUiStylesheet();
  ['常见', '偶见', '罕见', '奇珍', '传说'].forEach(tier => {
    assert.ok(css.includes(`[data-aw-rarity-tier="${tier}"]`), `stylesheet defines Morandi color rule for ${tier}`);
  });

  // 2. Studio creature plugin: 5-tier options, 生态频度 label & output, and legacy 少见->偶见 / 稀有->罕见 lossless hydration
  const doc = createMockDocument();
  const UI = {
    doc,
    codexOpen: true,
    codexDomain: 'creature',
    codexTheme: 'journal',
    devActiveDomain: 'creature',
    creatureCodex: {
      subtab: 'monster',
      category: 'all',
      level: 'all',
      status: 'all',
      rarity: 'all',
      search: '',
      selected: '',
      browseAll: true,
      radarOpen: false,
      peekEntry: '',
      peekFields: new Set()
    }
  };
  let savedCreaturePayload = null;
  const devCtrl = createDevStudioController({
    UI,
    host: { document: doc },
    opts: {
      api: {
        domains: { list: () => [] },
        authoring: {
          ...createTestAuthoringApi(),
          previewEntry: (_dom, p) => ({ title: p.comment, content: p.content }),
          saveEntry: (_dom, p) => {
            savedCreaturePayload = p;
            return { ok: true, replaced: false, entryName: p.name, bookName: '魔物书' };
          }
        }
      }
    }
  });

  const bodyDiv = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv });
  const raritySel = bodyDiv.querySelector('[data-aw-dev-c-sel="rarity"]');
  assert.ok(raritySel, 'renders creature rarity select');
  const rarityOpts = raritySel.querySelectorAll('option').map(o => o.getAttribute('value'));
  assert.deepStrictEqual(rarityOpts, ['常见', '偶见', '罕见', '奇珍', '传说'], 'creature studio dropdown offers exact 5 ecological frequency tiers');
  assert.ok(bodyDiv.querySelector('.aw-dev-form').innerHTML.includes('生态频度'), 'creature studio labels field as 生态频度');

  // Legacy '少见' and '稀有' map cleanly to '偶见' and '罕见'
  const c1 = devCtrl.applyEntryToCreatureDraft({ name: '旧少见兽', body: '旧少见兽:\n  生物分类: 自然魔物\n  稀有度: 少见' });
  assert.strictEqual(c1.rarity, '偶见', 'legacy 少见 maps to 偶见');
  const c2 = devCtrl.applyEntryToCreatureDraft({ name: '旧稀有龙', body: '旧稀有龙:\n  生物分类: 自然魔物-亚龙类\n  稀有度: 稀有' });
  assert.strictEqual(c2.rarity, '罕见', 'legacy 稀有 maps to 罕见');

  c2.rarity = '奇珍';
  devCtrl.renderDevStudioPane({ bodyDiv });
  bodyDiv.querySelector('[data-aw-dev-c-save="1"]').onclick({ stopPropagation() {} });
  assert.ok(savedCreaturePayload.content.includes('  生态频度: 奇珍'), 'saved creature entry writes 生态频度: 奇珍');

  // 3. Creature codex page: 5-tier filter chips & data-aw-rarity-tier capsule
  const mockCreatures = [
    { codexId: 'c_common', name: '林间灰兔', subdomain: 'monster', category: '自然', classification: '自然魔物', lifeLevel: { min: 1, max: 1 }, lifeLevels: [1], rarityLabel: '常见', geography: { regionIds: [] }, fragments: [] },
    { codexId: 'c_curio', name: '晶冠亚龙', subdomain: 'monster', category: '亚龙', classification: '自然魔物-亚龙类', lifeLevel: { min: 4, max: 4 }, lifeLevels: [4], rarityLabel: '奇珍', geography: { regionIds: [] }, fragments: [] }
  ];
  const creatureCtx = {
    UI,
    opts: {
      getCreatureState: () => ({
        enabled: true,
        entries: mockCreatures,
        rows: mockCreatures.map((e, idx) => ({ entry: e, probability: idx === 0 ? 0.25 : 0.08, weight: 1, totalWeight: 2, poolGatePct: 34, passCount: 2, axes: { safety: { current: 50, min: 0, max: 100, ok: true }, mana: { current: 50, min: 0, max: 100, ok: true }, intensity: { current: 50, min: 0, max: 100, ok: true } }, gates: [], environment: { regionName: '诺斯加德' }, tips: [] })),
        unlocked: { c_common: true, c_curio: true },
        poolSummary: { poolGateMode: 'wild', poolGatePct: 34, passCount: 2 }
      })
    }
  };
  creatureCtx.renderCodexModal = () => {
    const page = createCreatureCodexPage(creatureCtx);
    page.render(creatureCtx, UI.codexModal._awShell, {});
  };
  const cModal = doc.createElement('div');
  UI.codexModal = cModal;
  const shell = ensureWorkbenchShell(cModal, creatureCtx);
  const cPage = createCreatureCodexPage(creatureCtx);
  cPage.render(creatureCtx, shell, {});

  assert.ok(shell.filtersDiv.innerHTML.includes('生态频度 ▾'), 'creature codex collapses 生态频度 into a drawer');
  assert.ok(!shell.filtersDiv.querySelector('[data-aw-creature-filter="rarity"]'), '生态频度 no longer occupies a permanent second row');
  assert.ok(shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML.includes('data-aw-rarity-tier="常见"'), 'detail card renders data-aw-rarity-tier attribute');

  const rarityDrawer = shell.filtersDiv.querySelector('[data-aw-cx-menu="rarity"]') || shell.filtersDiv.querySelector('[data-aw-creature-rarity-filter="奇珍"]');
  assert.ok(rarityDrawer, '生态频度 drawer exposes rarity choices');
  shell.filtersDiv.querySelector('[data-aw-cx-menu="rarity"]').onclick({ stopPropagation() {} });
  const raritySelect = shell.filtersDiv.querySelector('[data-aw-creature-rarity-filter="奇珍"]');
  raritySelect.onclick({ stopPropagation() {} });
  assert.strictEqual(UI.creatureCodex.selected, 'c_curio', 'selecting 奇珍 in 生态频度 dropdown filters creature list to 晶冠亚龙');
  assert.ok(shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML.includes('data-aw-rarity-tier="奇珍" data-aw-creature-rarity="1">奇珍</span>'), 'filtered detail card renders 奇珍 Morandi capsule');
});

runTest('Batch E3 :: Stage U1 + U2 Supercritical Gauges, Phenology Codex Cooldown/Volume/Badges & R2 Signals', 'renders >100 .is-supercritical gauges with clamped bar height, phenology cooldown/volume pills & filter chips, 4-state directory badges (本轮命中/达标待抽/冷却中/蓄压), and runtime R2 signals in studio', () => {
  const { createPhenologyCodexPage } = require('../src/ui/pages/phenologyCodexPage');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');

  // 1. Stage U1-1: NDimViewUnit vertical-gauges >100 supercritical display
  const scHtml = renderNDimViewHtml({
    renderer: 'vertical-gauges',
    theme: 'journal',
    title: '超临界测试',
    dimensions: [
      { id: 'heat', label: '炽暖', value: 118, threshold: 98, focused: true, trend: 'rising' },
      { id: 'cold', label: '严寒', value: 42, threshold: 88, focused: false, trend: 'steady' },
      { id: 'mana', label: '魔力', value: 145, threshold: 112, focused: true, trend: 'rising' }
    ]
  });
  assert.ok(scHtml.includes('is-supercritical" data-aw-pressure-slot="heat"><strong>118%</strong>'), 'heat=118 adds .is-supercritical and displays 118%');
  assert.ok(scHtml.includes('data-aw-pressure-track="heat" title="临界阈值 98%"><i style="height:100%;'), 'heat=118 clamps bar fill height at 100%');
  assert.ok(!scHtml.includes('is-supercritical" data-aw-pressure-slot="cold"'), 'cold=42 does not have .is-supercritical');
  assert.ok(scHtml.includes('is-supercritical" data-aw-pressure-slot="mana"><strong>145%</strong>'), 'mana=145 adds .is-supercritical and displays 145%');
  assert.ok(scHtml.includes('title="临界阈值 112"'), 'threshold > 100 displays exact threshold title');

  // 2. Stage U1-2: PhenologyCodexPage cooldown capsule, volume filter chips, v2 STAGE_LABELS, 极端剧烈 & 4-state badges
  const doc = createMockDocument();
  const mockEntries = [
    {
      id: 'phenology:天火焚原',
      name: '天火焚原',
      category: '恶性',
      volume: '天地异变',
      active: true,
      baseWeight: 0.08,
      summary: '赤红流火自地脉裂口漫溢。',
      requirements: [{ slot: 'heat', value: 122, min: 98, max: 155, ratio: 1, met: true }],
      rule: {
        valence: 'bad',
        severity: 'extreme',
        volume: '天地异变',
        slotGates: [
          { slot: 'heat', stage: 'extreme_high', min: 98 },
          { slot: 'cold', stage: 'trough', min: 0, max: 35 }
        ]
      }
    },
    {
      id: 'phenology:霞彩大迁徙',
      name: '霞彩大迁徙',
      category: '良性',
      volume: '万物生灵',
      active: true,
      baseWeight: 1,
      summary: '彩翼蝶群顺暖流越过山脊。',
      requirements: [{ slot: 'heat', value: 68, min: 45, max: 88, ratio: 1, met: true }],
      rule: {
        valence: 'good',
        severity: 'light',
        volume: '万物生灵',
        slotGates: [
          { slot: 'heat', stage: 'gradual', min: 45, max: 88 },
          { slot: 'imbalance', stage: 'low_calm', min: 0, max: 45 }
        ]
      }
    },
    {
      id: 'phenology:死冰锁港',
      name: '死冰锁港',
      category: '恶性',
      volume: '天地异变',
      active: true,
      cooldownRemainingSlots: 14,
      baseWeight: 0.45,
      summary: '海湾被厚重玄冰封锁。',
      requirements: [{ slot: 'cold', value: 92, min: 82, max: 155, ratio: 1, met: true }],
      rule: {
        valence: 'bad',
        severity: 'severe',
        volume: '天地异变',
        slotGates: [
          { slot: 'cold', stage: 'severe_high', min: 82 },
          { slot: 'heat', stage: 'receding_low', min: 0, max: 55 }
        ]
      }
    },
    {
      id: 'phenology:夜集灯潮',
      name: '夜集灯潮',
      category: '良性',
      volume: '人间烟火',
      active: false,
      baseWeight: 1.25,
      summary: '街巷灯火通明。',
      requirements: [{ slot: 'mana', value: 36, min: 60, max: 90, ratio: 0.6, met: false }],
      rule: {
        valence: 'good',
        severity: 'trace',
        volume: '人间烟火',
        slotGates: [
          { slot: 'mana', stage: 'custom', min: 60, max: 90 },
          { slot: 'imbalance', stage: 'unguarded', min: 0, max: 65 }
        ]
      }
    }
  ];

  const UI = {
    doc,
    codexOpen: true,
    codexDomain: 'phenology',
    codexTheme: 'journal',
    phenologyBrowseAll: true,
    phenologySelectedId: 'phenology:死冰锁港'
  };
  const pageState = { search: '', selectedId: 'phenology:死冰锁港', volume: 'all' };
  const phenoState = {
    slots: {
      heat: { id: 'heat', value: 122, trend: 'rising' },
      cold: { id: 'cold', value: 92, trend: 'rising' },
      drought: { id: 'drought', value: 30, trend: 'steady' },
      mana: { id: 'mana', value: 36, trend: 'steady' },
      imbalance: { id: 'imbalance', value: 18, trend: 'falling' }
    },
    entries: mockEntries,
    active: mockEntries.slice(0, 3),
    picked: mockEntries[0],
    cooldownRemainingSlots: { 'phenology:死冰锁港': 14 },
    projection: { cue: '炽暖超临界蓄积' }
  };
  const phenoCtx = {
    UI,
    opts: {
      getPhenology: () => phenoState
    }
  };
  const pModal = doc.createElement('div');
  UI.codexModal = pModal;
  const pShell = ensureWorkbenchShell(pModal, phenoCtx);
  const pPage = createPhenologyCodexPage(phenoCtx);
  phenoCtx.renderCodexModal = () => pPage.render(phenoCtx, pShell, pageState);
  pPage.render(phenoCtx, pShell, pageState);

  const listHtml = pShell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
  const readerHtml = pShell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML;

  // Verify 4 distinct directory badge states all displaying unified 本区概率 XX% (no 蓄压 term in list)
  assert.ok(listHtml.includes('data-aw-pheno-badge="picked">本区概率 '), 'renders 本区概率 badge for picked entry');
  assert.ok(listHtml.includes('data-aw-pheno-badge="active">本区概率 '), 'renders 本区概率 badge for active unpicked entry');
  assert.ok(listHtml.includes('data-aw-pheno-badge="cooldown">本区概率 0%</span>'), 'renders 本区概率 0% badge for entry with cooldownRemainingSlots > 0');
  assert.ok(listHtml.includes('data-aw-pheno-badge="charging">本区概率 0%</span>') && !listHtml.includes('蓄压'), 'renders 本区概率 0% badge for charging entry without 蓄压 jargon');

  // Verify cooldown capsule, volume capsule, v2 stage labels & collapsible supercritical gauge in reader
  assert.ok(readerHtml.includes('data-aw-pheno-cooldown="1">冷却余韵 · 剩 14 时段</span>'), 'renders emoji-free cooldown remaining slots capsule on detail card');
  assert.ok(readerHtml.includes('data-aw-pheno-volume="1">天地异变</span>'), 'renders emoji-free volume capsule on detail card');
  assert.ok(readerHtml.includes('严寒·爆发[>=82] / 炽暖·消退[0..55)'), 'renders v2 STAGE_LABELS (severe_high & receding_low)');
  assert.ok(
    !readerHtml.includes('data-aw-phenology-panel="1"') &&
    readerHtml.includes('is-supercritical" data-aw-pheno-mini-slot="heat">炽暖 122%↑</span>'),
    'phenology codex collapses 5-slot panel by default and highlights supercritical mini slot in summary bar'
  );
  pShell.bodyDiv.querySelector('[data-aw-pheno-gauges-toggle="1"]').onclick({ stopPropagation() {} });
  const expandedGaugeReaderHtml = pShell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML;
  assert.ok(expandedGaugeReaderHtml.includes('is-supercritical" data-aw-pressure-slot="heat"><strong>122%</strong>'), 'phenology codex gauge renders heat=122% as supercritical once expanded');

  // Select 天火焚原 to verify extreme -> 极端剧烈 & extreme_high / trough labels
  UI.phenologySelectedId = 'phenology:天火焚原';
  pPage.render(phenoCtx, pShell, pageState);
  const extremeReaderHtml = pShell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML;
  assert.ok(extremeReaderHtml.includes('烈度：极端剧烈') && !extremeReaderHtml.includes('极度剧烈'), 'extreme severity renders 极端剧烈');
  assert.ok(extremeReaderHtml.includes('炽暖·爆发[>=98] / 严寒·低谷[0..35)'), 'renders extreme_high & trough stage labels');

  // Verify volume dropdown in filter bar (replaces enumerated chip row)
  const volSelect = pShell.filtersDiv.querySelector('[data-aw-pheno-select="volume"]');
  assert.ok(
    volSelect &&
    volSelect.innerHTML.includes('value="天地异变"') &&
    volSelect.innerHTML.includes('value="万物生灵"') &&
    volSelect.innerHTML.includes('value="人间烟火"') &&
    !pShell.filtersDiv.innerHTML.includes('data-aw-pheno-volume-filter='),
    'filter bar folds volumes [天地异变 | 万物生灵 | 人间烟火] into a compact <select> dropdown'
  );
  volSelect.value = '人间烟火';
  volSelect.onchange({});
  const filteredListHtml = pShell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
  assert.ok(filteredListHtml.includes('夜集灯潮') && !filteredListHtml.includes('天火焚原'), 'selecting 人间烟火 volume filters list to 夜集灯潮');
  const filteredReaderHtml = pShell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML;
  assert.ok(filteredReaderHtml.includes('魔力·精确区间 / 失衡·未盛[0..65)'), 'renders custom & unguarded stage labels');

  // 3. Stage U2: current runtime axes promoted to the studio
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const { computeWorldWeather } = require('../src/engine');
  const snap = computeWorldWeather({ seed: 'regression', worldLocation: '诺斯加德-白港' });
  const authoring = createAuthoringRegistry({}, () => {}, () => snap, () => null);
  const r2Meta = {
    id: 'custom_fauna',
    label: '生灵',
    tabIcon: '🦌',
    entryPrefix: '[DLC][生灵]',
    enabledSignals: ['axis.temperature', 'axis.moisture', 'axis.mana'],
    fields: [{ key: '习性', label: '习性', type: 'textarea', slot: 'section' }]
  };
  authoring.registerAdapter('custom_fauna', r2Meta);

  const studioUI = { doc, codexTheme: 'journal', devActiveDomain: '__manifest__' };
  let savedFaunaPayload = null;
  const devCtrl = createDevStudioController({
    UI: studioUI,
    host: { document: doc },
    opts: {
      api: {
        domains: { list: () => [{ id: 'custom_fauna', label: '生灵' }] },
        authoring: Object.assign({}, authoring, {
          saveEntry: (_dom, p) => {
            savedFaunaPayload = p;
            return { ok: true, replaced: false, entryName: p.name, bookName: '生灵书' };
          }
        })
      }
    }
  });
  const studioBody = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv: studioBody });

  // Verify the 3 current axes appear in __manifest__ selector
  assert.ok(studioBody.querySelector('[data-aw-dev-m-signal="axis.temperature"]'), '__manifest__ exposes axis.temperature checkbox');
  assert.ok(studioBody.querySelector('[data-aw-dev-m-signal="axis.moisture"]'), '__manifest__ exposes axis.moisture checkbox');
  assert.ok(studioBody.querySelector('[data-aw-dev-m-signal="axis.mana"]'), '__manifest__ exposes axis.mana checkbox');

  // Switch to custom_fauna and verify range controls + round-trip hydration for all 3 axes
  studioBody.querySelector('[data-aw-dev-domain="custom_fauna"]').onclick({ stopPropagation() {} });
  const tempMin = studioBody.querySelector('[data-aw-dev-x-sig-num-min="axis.temperature"]');
  const moistureMax = studioBody.querySelector('[data-aw-dev-x-sig-num-max="axis.moisture"]');
  const manaMax = studioBody.querySelector('[data-aw-dev-x-sig-num-max="axis.mana"]');
  assert.ok(tempMin && moistureMax && manaMax, 'custom_fauna renders range controls for temperature, moisture, and mana (0..100)');
  assert.strictEqual(manaMax.getAttribute('max'), '100', 'axis.mana max attribute is 100');

  const faunaName = studioBody.querySelector('[data-aw-dev-x-inp="name"]');
  faunaName.value = '风原雪鹿';
  faunaName.oninput({ stopPropagation() {} });
  tempMin.value = '40';
  tempMin.oninput({ stopPropagation() {} });
  moistureMax.value = '35';
  moistureMax.oninput({ stopPropagation() {} });
  manaMax.value = '60';
  manaMax.oninput({ stopPropagation() {} });

  studioBody.querySelector('[data-aw-dev-x-save="1"]').onclick({ stopPropagation() {} });
  assert.deepStrictEqual(savedFaunaPayload.rule.ranges, {
    'axis.temperature': [40, 100],
    'axis.moisture': [0, 35],
    'axis.mana': [0, 60]
  }, 'saves exact ranges for temperature, moisture, and mana');

  const hydratedFauna = devCtrl.applyEntryToCustomDraft('custom_fauna', {
    name: '回填雪鹿',
    fields: { '习性': '喜静怕风' },
    rule: savedFaunaPayload.rule
  }, r2Meta);
  assert.deepStrictEqual(hydratedFauna._signalUi.ranges['axis.temperature'], { enabled: true, min: 40, max: 100 });
  assert.deepStrictEqual(hydratedFauna._signalUi.ranges['axis.moisture'], { enabled: true, min: 0, max: 35 });
  assert.deepStrictEqual(hydratedFauna._signalUi.ranges['axis.mana'], { enabled: true, min: 0, max: 60 });
});

runTest('Batch E3 :: SubRegion Map Range Highlight & Dev Lasso Tool (5 Quantitative Redlines)', 'validates <1e-4 round-trip coordinate math across 5 transforms x 20 pts, 0/1/2/collinear3/5-pt envelope geometry, concave pointInPolygon with 1.5e-4 edge tolerance, lossless duplicate-stem UI.mapMarkers, orphan+conflict audit & 白港/挽歌堡/内苍白海 4-col diff, 0 floating balls, and Player/Dev bundle physical isolation', () => {
  const fs = require('fs');
  const path = require('path');
  const {
    setupMapRefs,
    normToCanvasPx,
    clientToCanvasPx,
    canvasPxToNorm
  } = require('../src/ui/host/docBridge');
  const {
    pointInPolygon,
    computeSubRegionEnvelopePath
  } = require('../src/ui/map/mapSubRegionHighlight');
  const {
    auditContinentalMarkers,
    computeSubRegionLassoDiff
  } = require('../src/ui/map/mapDevLassoTool');

  // 1. Coordinate forward/inverse transform precision: 5 transforms x 20 points = 100 round-trips (< 1e-4)
  const transforms = [
    { k: 0.22, ox: 40, oy: 18, cssScale: 1.0 },
    { k: 0.65, ox: -120, oy: -45, cssScale: 1.0 },
    { k: 1.45, ox: -860, oy: -310, cssScale: 1.25 },
    { k: 2.30, ox: -1950, oy: -1120, cssScale: 0.85 },
    { k: 3.50, ox: -3400, oy: -2100, cssScale: 1.50 }
  ];
  let maxRoundTripErr = 0;
  transforms.forEach((tr, ti) => {
    const mockUI = {
      k: tr.k,
      ox: tr.ox,
      oy: tr.oy,
      canvas: {
        clientWidth: 1200,
        clientHeight: 800,
        getBoundingClientRect: () => ({
          left: 30,
          top: 20,
          width: 1200 * tr.cssScale,
          height: 800 * tr.cssScale
        })
      }
    };
    for (let i = 0; i < 20; i++) {
      const nx = Number(((0.03 + ((i * 37 + ti * 13) % 94) / 100)).toFixed(4));
      const ny = Number(((0.04 + ((i * 53 + ti * 29) % 92) / 100)).toFixed(4));
      const [px, py] = normToCanvasPx(mockUI, nx, ny, 4864, 2774);
      const clientX = 30 + px * tr.cssScale;
      const clientY = 20 + py * tr.cssScale;
      const [cPx, cPy] = clientToCanvasPx(mockUI, clientX, clientY);
      const [backNx, backNy] = canvasPxToNorm(mockUI, cPx, cPy, 4864, 2774);
      const err = Math.max(Math.abs(backNx - nx), Math.abs(backNy - ny));
      if (err > maxRoundTripErr) maxRoundTripErr = err;
      assert.ok(err < 1e-4, `transform #${ti} point #${i} round-trip error ${err} must be < 1e-4`);
    }
  });
  assert.ok(maxRoundTripErr < 1e-4, `max round-trip error ${maxRoundTripErr} < 1e-4`);

  // 2. Envelope geometry across 0 / 1 / 2 / 3 (collinear) / 5 (convex hull) points + explicit polygon
  const env0 = computeSubRegionEnvelopePath([], 30, { anchorPx: [200, 150] });
  const env1 = computeSubRegionEnvelopePath([[300, 220]], 32);
  const env2 = computeSubRegionEnvelopePath([[200, 200], [340, 260]], 28);
  const env3Collinear = computeSubRegionEnvelopePath([[100, 100], [200, 150], [300, 200]], 28);
  const env5Hull = computeSubRegionEnvelopePath([[150, 120], [280, 110], [320, 240], [180, 260], [220, 180]], 30);
  const envExplicit = computeSubRegionEnvelopePath([[150, 120]], 30, { polygonPx: [[100, 100], [200, 100], [180, 220]] });

  assert.strictEqual(env0.kind, 'empty-warning');
  assert.strictEqual(env1.kind, 'single-circle');
  assert.strictEqual(env2.kind, 'capsule');
  assert.strictEqual(env3Collinear.kind, 'capsule', 'collinear 3 points smoothly degrade to capsule without NaN');
  assert.strictEqual(env5Hull.kind, 'rounded-hull');
  assert.strictEqual(envExplicit.kind, 'polygon');
  [env0, env1, env2, env3Collinear, env5Hull, envExplicit].forEach((env, idx) => {
    assert.ok(typeof env.path === 'string' && env.path.length > 10, `env #${idx} path is non-empty`);
    assert.ok(!env.path.includes('NaN') && !env.path.includes('undefined'), `env #${idx} path has no NaN: ${env.path}`);
  });

  // 3. Concave polygon pointInPolygon with 1.5e-4 boundary/vertex tolerance
  const concavePoly = [
    [0.20, 0.20],
    [0.60, 0.20],
    [0.60, 0.60],
    [0.40, 0.38], // concave notch vertex pushing inward
    [0.20, 0.60]
  ];
  assert.strictEqual(pointInPolygon([0.28, 0.35], concavePoly), true, 'interior left wing is inside concave polygon');
  assert.strictEqual(pointInPolygon([0.40, 0.52], concavePoly), false, 'point inside concave V-notch is outside polygon');
  assert.strictEqual(pointInPolygon([0.60, 0.20], concavePoly), true, 'exact vertex is inside polygon');
  assert.strictEqual(pointInPolygon([0.40, 0.20], concavePoly), true, 'exact top edge midpoint is inside polygon');
  assert.strictEqual(pointInPolygon([0.40, 0.20 - 1.1e-4], concavePoly), true, 'point within 1.5e-4 edge tolerance is inside polygon');
  assert.strictEqual(pointInPolygon([0.40, 0.20 - 5e-4], concavePoly), false, 'point outside 1.5e-4 tolerance is outside polygon');

  // 4. Lossless UI.mapMarkers collection (duplicate stems & id-less markers)
  const markerUI = {};
  const markerRows = [
    { id: 'm1', name: '北境哨站（东）', group: '诺斯加德', position: { nx: 0.51, ny: 0.21 } },
    { id: 'm2', name: '北境哨站（西）', group: '诺斯加德', position: { nx: 0.49, ny: 0.21 } },
    { id: '', name: '北境哨站', group: '诺斯加德', position: { nx: 0.50, ny: 0.20 } },
    { id: 'm4', name: '白港', group: '诺斯加德', position: { nx: 0.55, ny: 0.24 } }
  ];
  setupMapRefs({}, markerUI, { environment: { listLandmarks: () => markerRows } });
  assert.strictEqual(markerUI.mapMarkers.length, 4, 'UI.mapMarkers preserves all 4 markers including same-stem and id-less items');

  // 5. Continental Audit (orphan + conflict) & 4-Column Smart Diff (re-lassoing 白港 evicts 挽歌堡 and preserves 内苍白海)
  const testMarkers = [
    { idx: 0, id: 'mk_whiteport', name: '白港', stem: '白港', normName: '白港', normStem: '白港', group: '诺斯加德', nx: 0.552, ny: 0.242 },
    { idx: 1, id: 'mk_elegy', name: '挽歌堡', stem: '挽歌堡', normName: '挽歌堡', normStem: '挽歌堡', group: '诺斯加德', nx: 0.412, ny: 0.268 },
    { idx: 2, id: 'mk_windcut', name: '风切港', stem: '风切港', normName: '风切港', normStem: '风切港', group: '诺斯加德', nx: 0.585, ny: 0.192 },
    { idx: 3, id: 'mk_orphan', name: '霜语孤村', stem: '霜语孤村', normName: '霜语孤村', normStem: '霜语孤村', group: '诺斯加德', nx: 0.558, ny: 0.248 }
  ];
  const testSubRegions = [
    { id: 'nosgard_whiteport', name: '白港', regionId: 'nosgard', keywords: ['白港', '挽歌堡', '风切港', '内苍白海'] },
    { id: 'nosgard_windcut', name: '风切半岛', regionId: 'nosgard', keywords: ['风切港', '长夜边塞'] }
  ];
  const auditRes = auditContinentalMarkers(testMarkers, testSubRegions);
  assert.strictEqual(auditRes.total, 4);
  assert.strictEqual(auditRes.orphanCount, 1, 'detects 1 orphan marker without subList[0] fallback');
  assert.strictEqual(auditRes.orphans[0].name, '霜语孤村');
  assert.strictEqual(auditRes.conflictCount, 1, 'detects 1 conflict marker');
  assert.strictEqual(auditRes.conflicts[0].name, '风切港');
  assert.deepStrictEqual(auditRes.conflicts[0].matchedSubIds, ['nosgard_whiteport', 'nosgard_windcut']);

  // Re-lasso 白港 with a polygon that encloses 白港 (0.552, 0.242) and 霜语孤村 (0.558, 0.248), excluding 挽歌堡 (0.412, 0.268) and 风切港 (0.585, 0.192)
  const whiteportLassoPoly = [
    [0.540, 0.230],
    [0.570, 0.230],
    [0.570, 0.260],
    [0.540, 0.260]
  ];
  const diffRes = computeSubRegionLassoDiff(testSubRegions[0], whiteportLassoPoly, testMarkers, testSubRegions);
  assert.deepStrictEqual(diffRes.insideMarkers.map(m => m.name), ['白港', '霜语孤村'], 'Column 1 captures 白港 (existing) and 霜语孤村 (new)');
  assert.deepStrictEqual(diffRes.outsideEvictedMarkers.map(m => m.name), ['挽歌堡', '风切港'], 'Column 2 identifies outside markers 挽歌堡 and 风切港 for eviction');
  assert.deepStrictEqual(diffRes.nonMarkerKeywords.map(k => k.keyword), ['内苍白海'], 'Column 3 preserves non-marker maritime keyword 内苍白海');
  assert.deepStrictEqual(diffRes.nextKeywords, ['白港', '霜语孤村', '内苍白海'], 'final nextKeywords evicts 挽歌堡/风切港 while keeping 内苍白海');

  // 6. Player vs Dev bundle physical isolation & 0 floating balls check
  const rootDir = path.resolve(__dirname, '..');
  const playerBundlePath = path.join(rootDir, 'astaria-weather.bundle.js');
  const devJsonPath = path.join(rootDir, 'dist', '阿斯塔利亚 · 世界 [开发版].json');
  if (fs.existsSync(playerBundlePath) && fs.existsSync(devJsonPath)) {
    const playerCode = fs.readFileSync(playerBundlePath, 'utf8');
    const devCode = fs.readFileSync(devJsonPath, 'utf8');
    assert.ok(!playerCode.includes('createMapDevLassoTool'), 'Player bundle must contain 0 occurrences of createMapDevLassoTool');
    assert.ok(!playerCode.includes('__aw_lasso_dock__'), 'Player bundle must contain 0 occurrences of __aw_lasso_dock__');
    assert.ok(!playerCode.includes('toggle-dev-lasso'), 'Player bundle must contain 0 occurrences of toggle-dev-lasso');
    assert.ok(devCode.includes('createMapDevLassoTool') && devCode.includes('__aw_lasso_dock__') && devCode.includes('toggle-dev-lasso'), 'Dev bundle contains full dev lasso tool');
  }
});

runTest('Batch E3 :: Seamless 50-SubRegion Voronoi Tiling, OverlayHost-Null Recovery, Capture Interception & Shared-Edge Linked Drag', 'validates 50-cell Voronoi area sum=1.0 (<1e-6), 20x20=400 grid unique ownership, overlayHost:null marker+transform recovery, capture-phase pointerdown interception on anchor, shared-edge linked vertex drag area conservation, and closed-state click-to-switch subregion', () => {
  const { REGIONS } = require('../src/regions');
  const {
    setupMapRefs,
    resolveLiveMapTransform,
    normToCanvasPx
  } = require('../src/ui/host/docBridge');
  const {
    pointInPolygon,
    awGeoPolygonArea,
    awGeoComputeVoronoiCells,
    createMapSubRegionHighlight
  } = require('../src/ui/map/mapSubRegionHighlight');
  const { createMapDevLassoTool } = require('../src/ui/map/mapDevLassoTool');

  // 1. Voronoi 50-cell mathematical invariants: exact 50 convex polygons, total area = 1.0 (< 1e-6), 400 grid points unique ownership
  const sampleMarkers = [
    { name: '白港', nx: 0.552, ny: 0.242 },
    { name: '挽歌堡', nx: 0.120, ny: 0.880 }, // distant outlier (>0.18 from nosgard) must be filtered out
    { name: '阿斯塔利亚帝都', nx: 0.500, ny: 0.500 }
  ];
  const cells = awGeoComputeVoronoiCells(REGIONS, sampleMarkers);
  assert.strictEqual(cells.length, 53, 'generates a fallback cell for every formal subregion');
  let areaSum = 0;
  cells.forEach((cell, idx) => {
    assert.ok(Array.isArray(cell.polygon) && cell.polygon.length >= 3, `cell #${idx} (${cell.id}) has >= 3 vertices`);
    const a = awGeoPolygonArea(cell.polygon);
    assert.ok(Number.isFinite(a) && a > 0, `cell #${idx} (${cell.id}) has positive finite area ${a}`);
    areaSum += a;
  });
  assert.ok(Math.abs(areaSum - 1.0) < 1e-6, `53 Voronoi cells total area ${areaSum} must equal 1.0 within 1e-6`);

  for (let ix = 0; ix < 20; ix++) {
    for (let iy = 0; iy < 20; iy++) {
      const px = (ix + 0.5) / 20 + 0.000137;
      const py = (iy + 0.5) / 20 + 0.000219;
      const hits = cells.filter(c => pointInPolygon([px, py], c.polygon, 0));
      assert.strictEqual(hits.length, 1, `grid sample (${px.toFixed(4)}, ${py.toFixed(4)}) must belong to exactly 1 Voronoi cell, got ${hits.length}`);
    }
  }

  // 2. overlayHost: null recovery (simulating native geography script altering DOM) + 4-tier transform solver
  const doc = createMockDocument();
  const anchor = doc.createElement('div');
  const canvas = doc.createElement('div');
  canvas.clientWidth = 1200;
  canvas.clientHeight = 800;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1200, height: 800 });
  anchor.appendChild(canvas);

  const mockHost = {
    document: doc,
    getVariables: () => ({
      map_markers: [
        { id: 'mk_1', name: '白港', group: '诺斯加德', position: { nx: 0.552, ny: 0.242 } },
        { id: 'mk_2', name: '寒渊港', group: '诺斯加德', position: { nx: 0.520, ny: 0.180 } }
      ]
    })
  };
  const UI = {
    doc,
    canvas,
    overlayHost: null, // explicitly null!
    mapMarkers: [],
    mapMarkersLoaded: false,
    transformMode: 'none',
    k: 0,
    ox: 0,
    oy: 0,
    lassoOpen: false,
    lassoMode: false,
    geoAuditMode: false
  };

  setupMapRefs(mockHost, UI, { environment: { listLandmarks: () => mockHost.getVariables().map_markers } });
  assert.strictEqual(UI.mapMarkersLoaded, true, 'setupMapRefs sets mapMarkersLoaded=true even when overlayHost is null');
  assert.strictEqual(UI.mapMarkers.length, 2, 'UI.mapMarkers loads all markers even when overlayHost is null');

  const solved = resolveLiveMapTransform(mockHost, UI, 4864, 2774);
  assert.strictEqual(solved, true, 'resolveLiveMapTransform succeeds in Tier 4 when overlayHost is null');
  assert.ok(UI.k > 0, `UI.k must be > 0, got ${UI.k}`);
  assert.strictEqual(UI.transformMode, 'estimated-fit');

  // Also test Tier 1 (OSD Viewer viewport direct read)
  mockHost.viewer = {
    viewport: {
      imageToViewerElementCoordinates: pt => ({ x: pt.x * 0.4 + 25, y: pt.y * 0.4 + 12 })
    }
  };
  resolveLiveMapTransform(mockHost, UI, 4864, 2774);
  assert.strictEqual(UI.transformMode, 'osd-viewport', 'Tier 1 OSD viewport direct read takes priority when viewer is present');
  assert.ok(Math.abs(UI.k - 0.4) < 1e-6 && UI.ox === 25 && UI.oy === 12);

  // 3. #__aw_lasso_hit__ mounted on anchor + capture-phase pointerdown interception + closed-state click-to-switch subregion
  const toolCtx = {
    UI,
    host: mockHost,
    imgW: 4864,
    imgH: 2774,
    toCanvasPx: (nx, ny) => normToCanvasPx(UI, nx, ny, 4864, 2774),
    syncNow: () => resolveLiveMapTransform(mockHost, UI, 4864, 2774)
  };
  const hlCtrl = createMapSubRegionHighlight(toolCtx);
  toolCtx.subRegionHighlight = hlCtrl;
  const lassoCtrl = createMapDevLassoTool(toolCtx);
  toolCtx.geoDevTool = lassoCtrl;

  hlCtrl.ensureGeoSvgLayer();
  lassoCtrl.ensureLayers(canvas, anchor, doc);
  assert.strictEqual(UI.lassoHitLayer.parentElement, anchor, '#__aw_lasso_hit__ is mounted on anchor (canvas.parentElement), not inside canvas');

  lassoCtrl.openTool('lasso', 'nosgard', 'nosgard_whiteport');
  lassoCtrl.renderDock(true);
  assert.strictEqual(lassoCtrl.state.subRegionId, 'nosgard_whiteport');
  assert.strictEqual(lassoCtrl.state.closed, true, 'starts with closed Voronoi polygon');

  // Find a neighboring cell (e.g. nosgard_windcut) and test:
  // (A) Non-handle drag pan (+40px > 5px): 100% pass-through to UI.canvas (stopPropagation is NOT called) and does NOT switch subregion
  const windcutCell = require('../src/effectiveGeo').getSubRegionShape('nosgard_windcut');
  const [wcX, wcY] = normToCanvasPx(UI, windcutCell.centroid[0], windcutCell.centroid[1], 4864, 2774);
  assert.strictEqual(UI.lassoHitLayer.style.pointerEvents, 'none', '#__aw_lasso_hit__ container is pointer-events: none so map drags & wheel pass through');

  const fireAnchorPointer = (type, clientX, clientY, targetEl) => {
    let stopped = false;
    const ev = {
      type,
      button: 0,
      pointerId: 1,
      clientX,
      clientY,
      target: targetEl || canvas,
      stopPropagation() { stopped = true; },
      stopImmediatePropagation() { stopped = true; },
      preventDefault() {}
    };
    const fns = (anchor._listeners && anchor._listeners[type]) || [];
    fns.forEach(fn => fn(ev));
    return stopped;
  };

  // Drag pan on blank polygon surface (from wcX, wcY to wcX+40, wcY+25 -> dist = 47.17px > 5px)
  const stopDownPan = fireAnchorPointer('pointerdown', wcX, wcY, canvas);
  const stopMovePan = fireAnchorPointer('pointermove', wcX + 40, wcY + 25, canvas);
  const stopUpPan = fireAnchorPointer('pointerup', wcX + 40, wcY + 25, canvas);
  assert.strictEqual(stopDownPan, false, 'non-handle pointerdown does NOT call stopPropagation (passes to OSD canvas)');
  assert.strictEqual(stopMovePan, false, 'non-handle pointermove does NOT call stopPropagation (passes to OSD canvas)');
  assert.strictEqual(stopUpPan, false, 'non-handle pointerup does NOT call stopPropagation (passes to OSD canvas)');
  assert.strictEqual(lassoCtrl.state.subRegionId, 'nosgard_whiteport', 'dragging >5px to pan the map does NOT accidentally switch subregion');

  // (B) Stationary short click (<= 2px move) on neighboring polygon: switches subregion to nosgard_windcut
  fireAnchorPointer('pointerdown', wcX, wcY, canvas);
  fireAnchorPointer('pointerup', wcX + 1, wcY + 1, canvas);
  assert.strictEqual(lassoCtrl.state.subRegionId, 'nosgard_windcut', 'stationary short click (<=5px) inside neighboring polygon switches active subregion to nosgard_windcut');

  // (C) Node handle drag interception: pointerdown directly on [data-lasso-vtx="0"] DOES call stopPropagation (blocks OSD pan) and moves vertex
  hlCtrl.renderGeoOverlay();
  const vtx0El = UI.lassoHitLayer.querySelector('[data-lasso-vtx="0"]');
  assert.ok(vtx0El, 'renders interactive [data-lasso-vtx="0"] handle inside #__aw_lasso_handles_svg__');
  const [v0Px, v0Py] = normToCanvasPx(UI, lassoCtrl.state.vertices[0][0], lassoCtrl.state.vertices[0][1], 4864, 2774);
  const stopDownVtx = fireAnchorPointer('pointerdown', v0Px, v0Py, vtx0El);
  const stopMoveVtx = fireAnchorPointer('pointermove', v0Px + 8, v0Py + 6, vtx0El);
  const stopUpVtx = fireAnchorPointer('pointerup', v0Px + 8, v0Py + 6, vtx0El);
  assert.strictEqual(stopDownVtx, true, 'pointerdown on vertex handle calls stopPropagation to block OSD map pan');
  assert.strictEqual(stopMoveVtx, true, 'pointermove while dragging vertex calls stopPropagation');
  assert.strictEqual(stopUpVtx, true, 'pointerup after dragging vertex calls stopPropagation');

  // (D) Wheel zoom pass-through on both map surface AND directly on top of a vertex handle
  let canvasWheelEvents = [];
  canvas.addEventListener('wheel', ev => { canvasWheelEvents.push(ev); });
  // Wheel on vertex handle (not inside canvas) -> forwarded to canvas
  const handleWheelFns = (UI.lassoHitLayer._listeners && UI.lassoHitLayer._listeners.wheel) || [];
  handleWheelFns.forEach(fn => fn({ type: 'wheel', deltaY: -120, clientX: v0Px, clientY: v0Py, target: vtx0El, defaultPrevented: false }));
  assert.strictEqual(canvasWheelEvents.length, 1, 'wheel event over a vertex handle is forwarded to UI.canvas');
  assert.strictEqual(Boolean(canvasWheelEvents[0].defaultPrevented), false, 'forwarded wheel event is not defaultPrevented');

  // (E) Freehand drawing mode (state.closed === false): drag >5px does NOT drop vertex; short click <=2px drops vertex
  lassoCtrl.state.vertices = [];
  lassoCtrl.state.closed = false;
  fireAnchorPointer('pointerdown', 300, 300, canvas);
  fireAnchorPointer('pointermove', 350, 330, canvas);
  fireAnchorPointer('pointerup', 350, 330, canvas);
  assert.strictEqual(lassoCtrl.state.vertices.length, 0, 'dragging >5px in freehand mode pans map without dropping a stray vertex');
  fireAnchorPointer('pointerdown', 300, 300, canvas);
  fireAnchorPointer('pointerup', 301, 300, canvas);
  assert.strictEqual(lassoCtrl.state.vertices.length, 1, 'stationary short click <=5px in freehand mode drops a new vertex');
  lassoCtrl.loadSubRegionIntoState('nosgard', 'nosgard_windcut', false);

  // 4. Shared-Edge Linked Vertex Drag (🧲 共边联动): dragging a shared vertex between two adjacent Voronoi cells preserves combined area
  const activePoly = lassoCtrl.getEffectivePolygonForSub('nosgard_windcut');
  let sharedVtxIdx = -1;
  let neighborCell = null;
  for (let vi = 0; vi < activePoly.length && sharedVtxIdx < 0; vi++) {
    const v = activePoly[vi];
    // Pick an interior shared vertex (not on the [0,1] outer border)
    if (v[0] <= 0.01 || v[0] >= 0.99 || v[1] <= 0.01 || v[1] >= 0.99) continue;
    for (const c of cells) {
      if (c.id === 'nosgard_windcut') continue;
      const nPoly = lassoCtrl.getEffectivePolygonForSub(c.id);
      const owners=cells.map(row=>lassoCtrl.getEffectivePolygonForSub(row.id)).filter(poly=>poly.some(nv=>Math.hypot(nv[0]-v[0],nv[1]-v[1])<=6e-4));
      // Author polygons have near-neighbor seams. Only an exact shared vertex with
      // cancelling incident edges has the area-conservation invariant of a tiling.
      const exact=owners.every(poly=>poly.some(nv=>Math.hypot(nv[0]-v[0],nv[1]-v[1])<1e-8));
      const areaSensitivity=owners.reduce((sum,poly)=>{
        const moved=poly.map(nv=>Math.hypot(nv[0]-v[0],nv[1]-v[1])<1e-8?[nv[0]+.004,nv[1]-.003]:nv);
        return sum+awGeoPolygonArea(moved)-awGeoPolygonArea(poly);
      },0);
      if (exact&&Math.abs(areaSensitivity)<1e-7&&nPoly.some(nv => Math.hypot(nv[0] - v[0], nv[1] - v[1]) <= 6e-4)) {
        sharedVtxIdx = vi;
        neighborCell = c;
        break;
      }
    }
  }
  assert.ok(sharedVtxIdx >= 0 && neighborCell, 'found an interior shared vertex between nosgard_windcut and a neighboring Voronoi cell');

  // Find all cells sharing that vertex before drag
  const origV = [activePoly[sharedVtxIdx][0], activePoly[sharedVtxIdx][1]];
  const sharingIds = cells
    .filter(c => lassoCtrl.getEffectivePolygonForSub(c.id).some(nv => Math.hypot(nv[0] - origV[0], nv[1] - origV[1]) <= 6e-4))
    .map(c => c.id);
  const areaBefore = sharingIds.reduce((s, id) => s + awGeoPolygonArea(lassoCtrl.getEffectivePolygonForSub(id)), 0);

  const movedV = [Number((origV[0] + 0.004).toFixed(4)), Number((origV[1] - 0.003).toFixed(4))];
  const affectedIds = lassoCtrl.dragVertexWithSharedLink(sharedVtxIdx, movedV);
  assert.ok(affectedIds.includes('nosgard_windcut') && affectedIds.includes(neighborCell.id), 'dragVertexWithSharedLink updates both active cell and shared neighbor cell');

  const areaAfter = sharingIds.reduce((s, id) => s + awGeoPolygonArea(lassoCtrl.getEffectivePolygonForSub(id)), 0);
  assert.ok(Math.abs(areaAfter - areaBefore) < 1e-6, `combined area of cells sharing the dragged vertex stays conserved (${areaBefore} vs ${areaAfter})`);
  sharingIds.forEach(id => {
    const polyAfter = lassoCtrl.getEffectivePolygonForSub(id);
    assert.ok(polyAfter.some(nv => Math.hypot(nv[0] - movedV[0], nv[1] - movedV[1]) < 1e-6), `cell ${id} updated its shared vertex to movedV without gap`);
  });

  // 5. Dock scroll preservation & zero DOM rebuild across cursor moves + background renderDock(false) + forced renderDock(true)
  lassoCtrl.renderDock(true);
  const bodyRef = UI.lassoDock.querySelector('.aw-lasso-body');
  const listRef = UI.lassoDock.querySelector('.aw-lasso-list');
  assert.ok(bodyRef && listRef, 'renders .aw-lasso-body and .aw-lasso-list scroll containers');
  bodyRef.scrollTop = 240;
  listRef.scrollTop = 120;

  // Simulate multiple pointermove events on the map changing cursorNorm and zoom k, followed by renderDock(false)
  fireAnchorPointer('pointermove', 250, 180, canvas);
  lassoCtrl.renderDock(false);
  fireAnchorPointer('pointermove', 420, 290, canvas);
  UI.k = 0.525;
  lassoCtrl.renderDock(false);

  assert.strictEqual(UI.lassoDock.querySelector('.aw-lasso-body'), bodyRef, 'renderDock(false) after cursor/zoom change does NOT rebuild .aw-lasso-body DOM node');
  assert.strictEqual(UI.lassoDock.querySelector('.aw-lasso-body').scrollTop, 240, '.aw-lasso-body scrollTop=240 is untouched across renderDock(false)');
  assert.strictEqual(UI.lassoDock.querySelector('.aw-lasso-list').scrollTop, 120, '.aw-lasso-list scrollTop=120 is untouched across renderDock(false)');
  const curTextAfter = UI.lassoDock.querySelector('[data-aw-lasso-cursor="1"]').textContent;
  assert.ok(/\(\d+\.\d{4},\s*\d+\.\d{4}\)/.test(curTextAfter), `cursor diagnostic updated in-place to ${curTextAfter}`);
  const mainDiagAfter = UI.lassoDock.querySelector('[data-aw-lasso-diag-main="1"]').textContent;
  assert.ok(mainDiagAfter.includes('k=0.525'), `zoom diagnostic updated in-place to ${mainDiagAfter}`);

  // Simulate pointermove inside #__aw_lasso_dock__ itself: must be ignored and NOT alter cursorNorm
  const prevCursorText = curTextAfter;
  fireAnchorPointer('pointermove', 950, 400, bodyRef);
  assert.strictEqual(UI.lassoDock.querySelector('[data-aw-lasso-cursor="1"]').textContent, prevCursorText, 'moving mouse inside dock does not alter cursorNorm');

  // Force full rebuild renderDock(true) and verify scrollTop snapshot & restore
  lassoCtrl.renderDock(true);
  assert.strictEqual(UI.lassoDock.querySelector('.aw-lasso-body').scrollTop, 240, 'renderDock(true) restores .aw-lasso-body scrollTop=240');
  assert.strictEqual(UI.lassoDock.querySelector('.aw-lasso-list').scrollTop, 120, 'renderDock(true) restores .aw-lasso-list scrollTop=120');

  // 6. Free dragging of #__aw_lasso_dock__ via .aw-subreg-head + button exclusion + persistence across renderDock(true) + dblclick reset
  anchor.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1200, height: 800 });
  UI.lassoDock.getBoundingClientRect = () => ({ left: 812, top: 44, width: 376, height: 520 });
  const headEl = UI.lassoDock.querySelector('.aw-subreg-head');
  const tabBtnEl = UI.lassoDock.querySelector('[data-aw-lasso-tab="audit"]');
  assert.ok(headEl && tabBtnEl, 'renders .aw-subreg-head and tab buttons');

  // (a) Pressing on a button inside .aw-subreg-head must NOT trigger window drag
  headEl.onpointerdown({ button: 0, clientX: 900, clientY: 55, target: tabBtnEl, stopPropagation() {}, preventDefault() {} });
  assert.strictEqual(UI.lassoPos, undefined, 'clicking a button inside .aw-subreg-head does not start window drag');

  // (b) Pressing on .aw-subreg-head blank area and dragging (-320, +60) updates left/top, sets right=auto, saves UI.lassoPos, and keeps scrollTop=240
  headEl.onpointerdown({ button: 0, pointerId: 2, clientX: 950, clientY: 55, target: headEl, stopPropagation() {}, preventDefault() {} });
  const moveFns = (headEl._listeners && headEl._listeners.pointermove) || [];
  moveFns.forEach(fn => fn({ clientX: 950 - 320, clientY: 55 + 60, stopPropagation() {}, preventDefault() {} }));
  const upFns = (headEl._listeners && headEl._listeners.pointerup) || [];
  upFns.forEach(fn => fn({ pointerId: 2 }));

  assert.deepStrictEqual(UI.lassoPos, { left: 492, top: 104 }, 'dragging .aw-subreg-head by (-320, +60) updates UI.lassoPos to {left: 492, top: 104}');
  assert.strictEqual(UI.lassoDock.style.left, '492px', 'dock.style.left updated to 492px');
  assert.strictEqual(UI.lassoDock.style.top, '104px', 'dock.style.top updated to 104px');
  assert.strictEqual(UI.lassoDock.style.right, 'auto', 'dock.style.right set to auto');
  assert.strictEqual(UI.lassoDock.querySelector('.aw-lasso-body').scrollTop, 240, 'dragging window preserves .aw-lasso-body scrollTop=240');

  // (c) Forced rebuild renderDock(true) keeps dragged position without snapping back to top-right
  lassoCtrl.renderDock(true);
  assert.strictEqual(UI.lassoDock.style.left, '492px', 'renderDock(true) preserves dragged dock.style.left');
  assert.strictEqual(UI.lassoDock.style.top, '104px', 'renderDock(true) preserves dragged dock.style.top');
  assert.strictEqual(UI.lassoDock.style.right, 'auto', 'renderDock(true) preserves dock.style.right=auto');

  // (d) Double-clicking .aw-subreg-head blank area resets UI.lassoPos and restores default top-right anchoring
  const newHeadEl = UI.lassoDock.querySelector('.aw-subreg-head');
  newHeadEl.ondblclick({ target: newHeadEl, stopPropagation() {} });
  assert.strictEqual(UI.lassoPos, null, 'dblclick on .aw-subreg-head resets UI.lassoPos to null');
  assert.strictEqual(UI.lassoDock.style.left, '', 'dblclick clears dock.style.left');
  assert.strictEqual(UI.lassoDock.style.top, '', 'dblclick clears dock.style.top');
  assert.strictEqual(UI.lassoDock.style.right, '', 'dblclick clears dock.style.right back to default top-right');

  // 7. Custom Subregion Full Lifecycle: Create -> Auto-save Rename -> Reassign Parent Region -> Two-step Delete & Restore Built-in -> Hard Delete Custom -> Legacy localStorage Compat
  // (a) Legacy localStorage draft without isCustom/deleted fields loads cleanly without error
  const draftsMapRef = lassoCtrl.getDraftsMap();
  draftsMapRef.nosgard_whiteport = {
    id: 'nosgard_whiteport',
    name: '白港旧草稿',
    regionId: 'nosgard',
    keywords: ['白港', '内苍白海'],
    polygon: [[0.52, 0.21], [0.58, 0.21], [0.58, 0.27], [0.52, 0.27]]
  };
  lassoCtrl.loadSubRegionIntoState('nosgard', 'nosgard_whiteport', false);
  lassoCtrl.renderDock(true);
  assert.strictEqual(lassoCtrl.state.editName, '白港旧草稿', 'legacy draft without isCustom/deleted loads cleanly');

  // (b) Create custom subregion via [➕ 新建子区]
  const createBtn = UI.lassoDock.querySelector('[data-aw-lasso-act="create-custom-sub"]');
  assert.ok(createBtn, 'renders [➕ 新建子区] button');
  createBtn.onclick({ stopPropagation() {} });
  const createdId = lassoCtrl.state.subRegionId;
  assert.ok(createdId.startsWith('nosgard_custom_'), `auto-generates non-colliding custom id: ${createdId}`);
  assert.strictEqual(draftsMapRef[createdId].isCustom, true, 'custom subregion draft is marked isCustom: true');
  assert.ok(Array.isArray(draftsMapRef[createdId].polygon) && draftsMapRef[createdId].polygon.length === 4, 'custom subregion initializes with a 4-point default quad');

  // (c) Rename custom subregion and switch away without pressing Enter — auto-persists!
  const nameInp = UI.lassoDock.querySelector('[data-aw-lasso-edit-name="1"]');
  nameInp.value = '凛冬前哨区';
  nameInp.oninput({ stopPropagation() {} });
  // Switch to another subregion via dropdown onchange (triggers flushPendingEditsIfDirty)
  const subSelEl = UI.lassoDock.querySelector('[data-aw-lasso-sub="1"]');
  subSelEl.value = 'nosgard_whiteport';
  subSelEl.onchange({ stopPropagation() {} });
  assert.strictEqual(draftsMapRef[createdId].name, '凛冬前哨区', 'switching subregion auto-saves pending editName into draftsMap');
  // Switch back to custom subregion and verify name is preserved
  subSelEl.value = createdId;
  subSelEl.onchange({ stopPropagation() {} });
  assert.strictEqual(lassoCtrl.state.editName, '凛冬前哨区', 'switching back restores renamed custom subregion');

  // (d) Reassign built-in subregion (nosgard_windcut) to another parent region (exile_frozen)
  lassoCtrl.loadSubRegionIntoState('nosgard', 'nosgard_windcut', false);
  lassoCtrl.renderDock(true);
  const moveRegSel = UI.lassoDock.querySelector('[data-aw-lasso-move-reg="1"]');
  assert.ok(moveRegSel, 'renders parent region reassignment selector [data-aw-lasso-move-reg="1"]');
  moveRegSel.value = 'exile_frozen';
  moveRegSel.onchange({ stopPropagation() {} });
  assert.strictEqual(lassoCtrl.state.regionId, 'exile_frozen', 'top region filter switches to new parent region exile_frozen');
  assert.strictEqual(draftsMapRef.nosgard_windcut.regionId, 'exile_frozen', 'draft records new regionId exile_frozen');
  assert.strictEqual(draftsMapRef.nosgard_windcut.origRegionId, 'nosgard', 'draft records origRegionId nosgard for backend merge trace');
  assert.ok(!lassoCtrl.getEffectiveSubRegionsByRegion('nosgard').some(s => s.id === 'nosgard_windcut'), 'nosgard_windcut is removed from old region nosgard list');
  assert.ok(lassoCtrl.getEffectiveSubRegionsByRegion('exile_frozen').some(s => s.id === 'nosgard_windcut'), 'nosgard_windcut appears in new region exile_frozen list');

  // (e) Delete built-in subregion (frost_ridge_bishops) with two-step inline confirmation & restore it
  lassoCtrl.loadSubRegionIntoState('augustium', 'frost_ridge_bishops', false);
  lassoCtrl.renderDock(true);
  const reqDelBtn = UI.lassoDock.querySelector('[data-aw-lasso-act="request-delete-sub"]');
  assert.ok(reqDelBtn, 'renders [🗑 删除本子区] button');
  reqDelBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(lassoCtrl.state.pendingDeleteConfirm, true, 'first click enters inline confirmation state without window.confirm');
  const confirmDelBtn = UI.lassoDock.querySelector('[data-aw-lasso-act="confirm-delete-sub"]');
  assert.ok(confirmDelBtn, 'renders [⚠️ 再次点击确认删除] button');
  confirmDelBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(draftsMapRef.frost_ridge_bishops.deleted, true, 'built-in subregion is soft-deleted with deleted: true');
  assert.strictEqual(draftsMapRef.frost_ridge_bishops.origRegionId, 'augustium', 'deleted built-in subregion preserves origRegionId');
  assert.ok(!lassoCtrl.getEffectiveSubRegionsList().some(s => s.id === 'frost_ridge_bishops'), 'deleted built-in subregion is hidden from effective subregions list');
  const restoreBtn = UI.lassoDock.querySelector('[data-aw-lasso-restore="frost_ridge_bishops"]');
  assert.ok(restoreBtn, 'renders [↩ 恢复] button in deleted subregions box');

  // Verify export-all-json includes custom, reassigned, and deleted entries before restoring
  const exportAllBtn = UI.lassoDock.querySelector('[data-aw-lasso-act="export-all-json"]');
  exportAllBtn.onclick({ stopPropagation() {} });
  const exportedPatch = JSON.parse(lassoCtrl.state.exportText);
  assert.strictEqual(exportedPatch[createdId].isCustom, true, 'exported patch includes custom subregion with isCustom: true');
  assert.strictEqual(exportedPatch[createdId].name, '凛冬前哨区', 'exported patch includes renamed custom subregion');
  assert.strictEqual(exportedPatch.nosgard_windcut.regionId, 'exile_frozen', 'exported patch includes reassigned regionId');
  assert.strictEqual(exportedPatch.nosgard_windcut.origRegionId, 'nosgard', 'exported patch includes origRegionId');
  assert.strictEqual(exportedPatch.frost_ridge_bishops.deleted, true, 'exported patch includes soft-deleted built-in subregion with deleted: true');

  // Click [↩ 恢复] to restore frost_ridge_bishops
  restoreBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(draftsMapRef.frost_ridge_bishops, undefined, 'restoring built-in subregion removes soft-delete tombstone');
  assert.ok(lassoCtrl.getEffectiveSubRegionsList().some(s => s.id === 'frost_ridge_bishops'), 'restored built-in subregion returns to effective subregions list');

  // (f) Delete custom subregion -> completely removed from draftsMap
  lassoCtrl.loadSubRegionIntoState('nosgard', createdId, false);
  lassoCtrl.renderDock(true);
  UI.lassoDock.querySelector('[data-aw-lasso-act="request-delete-sub"]').onclick({ stopPropagation() {} });
  UI.lassoDock.querySelector('[data-aw-lasso-act="confirm-delete-sub"]').onclick({ stopPropagation() {} });
  assert.strictEqual(draftsMapRef[createdId], undefined, 'deleting custom subregion permanently removes it from draftsMap');
});

runTest('Batch E3 :: Stage R2.5 Phenology Studio Safety Gate, Sandbox 0..100 Slider & Codex Dynamic Safety Display', 'supports safetyMin/safetyMax (0..100, presets, clear), entry-switch reset, text/JSON round-trip, sandbox opt.safety live evaluation with safetyGate & ruleError, and codex axes.safety + safetyEquilibrium + gateMode display with missing-field fallback', () => {
  const { computeWorldWeather } = require('../src/engine');
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');

  const snap = computeWorldWeather({ seed: 'astaria-r25-fe', worldLocation: '奥古斯提姆帝国' });
  const evalCalls = [];
  const baseAuthoring = createAuthoringRegistry({}, () => {}, () => snap, () => ({ all: [], enabled: [] }));
  const authoring = Object.assign({}, baseAuthoring, {
    evaluateDraftLive(domain, form, opt) {
      evalCalls.push({ domain, form, opt });
      return baseAuthoring.evaluateDraftLive(domain, form, opt);
    }
  });

  const doc = createMockDocument();
  const UI = { doc, codexTheme: 'journal', devActiveDomain: 'phenology', snapshot: snap };
  const devCtrl = createDevStudioController({
    UI,
    host: { document: doc },
    opts: {
      api: {
        domains: { list: () => [], getCatalog: () => ({ all: [], enabled: [] }) },
        authoring
      }
    }
  });

  // 1. Hydrate an entry with explicit safety bounds & aftermath, then switch to an unbounded entry -> zero stale leakage
  const firstEntry = parsePhenomenaEntries([{
    comment: '[DLC][现象][夜巡灯火]',
    content: [
      '夜巡灯火：',
      '旅人手记：城墙火把彻夜不熄。',
      '现象归卷：人间烟火',
      '现象分类：良性',
      '显现时机：低平稳定',
      '现象烈度：轻度',
      '关联趋势：主趋势：魔力',
      '适用大区：全大陆',
      '适用子区：适用大区全境',
      '时令倾向：全年',
      '安全度：[40, 85]',
      '景象：巡城卫队的灯火在雾中连成金线。',
      '叙事钩子：旅人可以安心在驿站歇脚。',
      '跨槽改写：安全度·小幅抬升',
      '<%# astaria-phenology-rules:v1',
      JSON.stringify({ safetyMin: 40, safetyMax: 85, weight: 1.1 }, null, 2),
      '%>'
    ].join('\n')
  }])[0];

  devCtrl.applyEntryToPhenologyDraft(firstEntry);
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMin, '40', 'hydrates safetyMin=40');
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMax, '85', 'hydrates safetyMax=85');

  const secondEntry = parsePhenomenaEntries([{
    comment: '[DLC][现象][微风晴草]',
    content: [
      '微风晴草：',
      '现象分类：中性',
      '显现时机：低平稳定',
      '现象烈度：轻度',
      '关联趋势：主趋势：炽暖',
      '适用大区：全大陆',
      '适用子区：适用大区全境',
      '时令倾向：全年',
      '景象：草叶随风轻摆。',
      '叙事钩子：适宜赶路。'
    ].join('\n')
  }])[0];

  devCtrl.applyEntryToPhenologyDraft(secondEntry);
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMin, '', 'switching entry resets safetyMin to empty');
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMax, '', 'switching entry resets safetyMax to empty');

  // 2. Mount phenology studio pane and test safetyMin/safetyMax inputs (including 0, 100, presets, clear) & round-trip
  devCtrl.applyEntryToPhenologyDraft(firstEntry);
  const bodyDiv = doc.createElement('div');
  devCtrl.renderDevStudioPane({ bodyDiv });

  const sMinInp = bodyDiv.querySelector('[data-aw-dev-p-safety-min="1"]');
  const sMaxInp = bodyDiv.querySelector('[data-aw-dev-p-safety-max="1"]');
  const simSafetySlider = bodyDiv.querySelector('[data-aw-dev-sim-safety="1"]');
  const simSafetyNum = bodyDiv.querySelector('[data-aw-dev-sim-safety-num="1"]');
  assert.ok(sMinInp && sMaxInp && simSafetySlider && simSafetyNum, 'renders safetyMin/safetyMax inputs and sandbox 0..100 slider + number box');

  // Test boundary values 0 and 100
  sMinInp.value = '0';
  sMinInp.oninput({ stopPropagation() {} });
  sMaxInp.value = '100';
  sMaxInp.oninput({ stopPropagation() {} });
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMin, '0', '0 is accepted as valid safetyMin');
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMax, '100', '100 is accepted as valid safetyMax');

  // Test preset [安稳 ≥65]
  const calmPresetBtn = bodyDiv.querySelector('[data-aw-dev-p-safety-preset="calm"]');
  assert.ok(calmPresetBtn, 'renders [安稳 ≥65] preset button');
  calmPresetBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMin, '65', 'calm preset sets safetyMin=65');
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMax, '', 'calm preset clears safetyMax');

  // Drag sandbox safety slider to 0 -> passes opt.safety = 0 to evaluateDraftLive and fails ≥65 gate
  simSafetySlider.value = '0';
  simSafetySlider.oninput({ stopPropagation() {} });
  const lastCallAt0 = evalCalls[evalCalls.length - 1];
  assert.strictEqual(lastCallAt0.opt.safety, 0, 'sandbox safety slider passes opt.safety = 0 to evaluateDraftLive');
  const gateChipAt0 = bodyDiv.querySelector('[data-aw-dev-pheno-safety-gate]');
  assert.ok(gateChipAt0 && gateChipAt0.getAttribute('data-aw-dev-pheno-safety-gate') === '0', 'safetyGate chip shows unmet (0) when safety=0 < 65');

  // Drag sandbox safety slider to 80 -> passes opt.safety = 80 and meets ≥65 gate
  simSafetySlider.value = '80';
  simSafetySlider.oninput({ stopPropagation() {} });
  const lastCallAt80 = evalCalls[evalCalls.length - 1];
  assert.strictEqual(lastCallAt80.opt.safety, 80, 'sandbox safety slider passes opt.safety = 80 to evaluateDraftLive');
  const gateChipAt80 = bodyDiv.querySelector('[data-aw-dev-pheno-safety-gate]');
  assert.ok(gateChipAt80 && gateChipAt80.getAttribute('data-aw-dev-pheno-safety-gate') === '1', 'safetyGate chip shows met (1) when safety=80 >= 65');

  // Test reversed interval ruleError display (safetyMin=80 > safetyMax=30)
  sMinInp.value = '80';
  sMinInp.oninput({ stopPropagation() {} });
  sMaxInp.value = '30';
  sMaxInp.oninput({ stopPropagation() {} });
  const ruleErrEl = bodyDiv.querySelector('[data-aw-dev-pheno-rule-error="1"]');
  assert.ok(ruleErrEl && ruleErrEl.textContent.includes('安全度区间反向'), 'renders evaluated.ruleError when safetyMin > safetyMax');

  // Test valid interval [50, 90] export & import round-trip preserving 旅人手记 and 跨槽改写
  sMinInp.value = '50';
  sMinInp.oninput({ stopPropagation() {} });
  sMaxInp.value = '90';
  sMaxInp.oninput({ stopPropagation() {} });
  const exportBtn = bodyDiv.querySelector('[data-aw-dev-export-json="1"]');
  exportBtn.onclick({ stopPropagation() {} });
  assert.ok(UI.devLastExportedJson.includes('"安全度: [50, 90]"') || UI.devLastExportedJson.includes('安全度: [50, 90]'), 'exported worldbook JSON contains 安全度: [50, 90]');
  assert.ok(UI.devLastExportedJson.includes('跨槽改写: 安全度·小幅抬升'), 'exported worldbook JSON preserves 跨槽改写');
  const importedObj = authoring.importWorldbook('phenology', UI.devLastExportedJson);
  devCtrl.applyEntryToPhenologyDraft(importedObj.entries[0]);
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMin, '50', 'round-trip import preserves safetyMin=50');
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMax, '90', 'round-trip import preserves safetyMax=90');
  assert.strictEqual(UI.devPhenologyForm.note, '城墙火把彻夜不熄。', 'round-trip import preserves 旅人手记');

  // Test [不限] preset clears safety bounds (re-query after export rebuild)
  const unboundBtn = bodyDiv.querySelector('[data-aw-dev-p-safety-preset="unbounded"]');
  unboundBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMin, '', 'unbounded preset clears safetyMin');
  assert.strictEqual(UI.devPhenologyForm._ruleUi.safetyMax, '', 'unbounded preset clears safetyMax');
  const clearedRule = bodyDiv.querySelector('.aw-dev-raw')
    ? bodyDiv.querySelector('.aw-dev-raw').textContent
    : '';
  assert.ok(!clearedRule.includes('安全度: [50, 90]'), 'unbounded preset removes text 安全度 line from raw preview');

  // 3. Phenology Codex Page: dynamic safety monitor (axes.safety + safetyEquilibrium + gateMode), missing-field fallback, and entry safetyGate badge
  const codexDoc = createMockDocument();
  const codexUI = {
    doc: codexDoc,
    codexOpen: true,
    codexDomain: 'phenology',
    codexTheme: 'journal',
    phenologyBrowseAll: true,
    phenologySelectedId: 'phenology:夜巡灯火',
    snapshot: {
      timeProvisional: true,
      environment: {
          ...createTestEnvironmentApi(),
        axes: { safety: 78.4 },
        ecology: { safetyEquilibrium: 88.2, gateMode: 'city' }
      }
    }
  };
  const phenoEntries = [
    Object.assign({}, firstEntry, {
      safetyGate: { value: 78.4, min: 40, max: 85, met: true },
      requirements: [{ slot: 'mana', min: 0, max: 45, value: 20, met: true, ratio: 1 }]
    }),
    Object.assign({}, secondEntry, {
      safetyGate: { value: 78.4, min: null, max: null, met: true },
      requirements: [{ slot: 'heat', min: 0, max: 45, value: 20, met: true, ratio: 1 }]
    })
  ];
  const phenoState = {
    slots: { heat: { value: 20 }, cold: { value: 15 }, drought: { value: 10 }, mana: { value: 20 }, imbalance: { value: 12 } },
    entries: phenoEntries,
    active: phenoEntries
  };
  const phenoCtx = {
    UI: codexUI,
    opts: { getPhenology: () => phenoState }
  };
  const codexModal = codexDoc.createElement('div');
  codexUI.codexModal = codexModal;
  const shell = ensureWorkbenchShell(codexModal, phenoCtx);
  const phenoPage = createPhenologyCodexPage(phenoCtx);
  phenoPage.render(phenoCtx, shell, { search: '', selectedId: 'phenology:夜巡灯火', volume: 'all' });

  const monitorEl = shell.headDiv.querySelector('[data-aw-pheno-safety-monitor="1"]');
  assert.ok(monitorEl, 'renders [data-aw-pheno-safety-monitor="1"] in phenology codex header');
  assert.strictEqual(monitorEl.textContent, '动态安全度 78 · 基线 88 · 聚落', 'displays emoji-free rounded axes.safety (78), safetyEquilibrium (88), and gateMode (聚落)');
  assert.ok(shell.headDiv.querySelector('[data-aw-pheno-time-provisional="1"]'), 'renders provisional time badge when timeProvisional === true');

  const detailSafetyPill = shell.bodyDiv.querySelector('[data-aw-pheno-safety-gate="1"]');
  assert.ok(detailSafetyPill && detailSafetyPill.textContent.includes('安全度 40–85'), 'renders closed-interval safety badge for bounded entry');
  const aftermathPill = shell.bodyDiv.querySelector('[data-aw-pheno-aftermath-effects="1"]');
  assert.ok(aftermathPill && aftermathPill.textContent.includes('安全度 +8'), 'formats axis.safety crossTickEffects naturally as 安全度 +8');

  // Switch to unbounded entry (微风晴草) -> must NOT render redundant safety gate badge
  codexUI.phenologySelectedId = 'phenology:微风晴草';
  phenoPage.render(phenoCtx, shell, { search: '', selectedId: 'phenology:微风晴草', volume: 'all' });
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-pheno-safety-gate="1"]'), null, 'unbounded entry does not render redundant safety gate badge');

  // Fallback when old snapshot lacks axes.safety / safetyEquilibrium -> renders — instead of 0 or NaN
  codexUI.snapshot = { environment: { axes: {}, ecology: {} } };
  phenoPage.render(phenoCtx, shell, { search: '', selectedId: 'phenology:微风晴草', volume: 'all' });
  const fallbackMonitorText = shell.headDiv.querySelector('[data-aw-pheno-safety-monitor="1"]').textContent;
  assert.strictEqual(fallbackMonitorText, '动态安全度 —', 'gracefully falls back to — without 0 or NaN when safety is undefined');
  assert.ok(!fallbackMonitorText.includes('NaN') && !fallbackMonitorText.includes('0'), 'never renders NaN or false 0 for missing safety');
});

runTest('Batch E3 :: Stage M1 Grouped Searchable SubRegion Selector (Pinyin/Chinese/Alias) & 4-Domain Studio Round-Trip', 'validates 16/17 threshold, baigang/bg/白港/沙 & custom alias pinyin search, view-only filter & visible-only batch select, migrated/unresolved badges, 4-domain save->import->evaluate, and unsaved draft preservation across geoRevision', () => {
  const { applyEffectiveGeoPatches } = require('../src/effectiveGeo');
  const { resolveSignalOptions } = require('../src/domainSignals');
  const { computeWorldWeather } = require('../src/engine');
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const { parseLoreEntries } = require('../src/loreScanner');
  const { parseCreatureEntries, evaluateCreature } = require('../src/creatures');
  const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');

  try {
    applyEffectiveGeoPatches([], null);
    const doc = createMockDocument();

    // 1. 16 vs 17 threshold & tuple/object compatibility
    const opts16 = Array.from({ length: 16 }, (_, i) => [`opt_${i}`, `选项${i}`]);
    const opts17 = Array.from({ length: 17 }, (_, i) => [`opt_${i}`, `选项${i}`]);
    const box16 = doc.createElement('div');
    box16.innerHTML = renderSchemaFormHtml([{ key: 's16', type: 'multiselect', label: '16项', options: opts16 }], { s16: ['opt_1'] });
    assert.strictEqual(box16.querySelector('[data-aw-sf-enhanced="0"]') !== null, true, '<=16 ungrouped options renders flat mode');
    assert.strictEqual(box16.querySelector('[data-aw-sf-search-inp="s16"]'), null, '<=16 ungrouped options does not render search input');

    const box17 = doc.createElement('div');
    box17.innerHTML = renderSchemaFormHtml([{ key: 's17', type: 'multiselect', label: '17项', options: opts17 }], { s17: ['opt_2'] });
    assert.strictEqual(box17.querySelector('[data-aw-sf-enhanced="1"]') !== null, true, '17 options activates enhanced grouped mode');
    assert.ok(box17.querySelector('[data-aw-sf-group-name="全部"]'), 'ungrouped >16 options use default group 全部');

    // 2. Pinyin full-spelling (baigang), initials (bg), Chinese (白港 / 沙), custom alias, view-only filter & visible-only batch select
    applyEffectiveGeoPatches([{
      book: 'geo-test',
      uid: 1,
      ordinal: 0,
      patch: {
        schema: 'astaria.geo-patch.v1',
        subRegionPatches: {
          bernes_academy: { deleted: true, redirectToSubRegion: 'bernes_port' },
          frost_ridge_whitestone: { deleted: true },
          augustium_custom_54: {
            regionId: 'augustium',
            name: '曜金新垦区',
            keywords: ['曜金谷', '紫晶渡口'],
            polygon: [[0.42, 0.51], [0.46, 0.51], [0.46, 0.55], [0.42, 0.55]]
          }
        }
      }
    }], null);

    const subOpts = resolveSignalOptions('geo.subRegions');
    assert.ok(subOpts.some(o => o.value === 'augustium_custom_54'), 'resolveSignalOptions includes dynamic 54th subregion');
    assert.ok(!subOpts.some(o => o.value === 'frost_ridge_whitestone'), 'resolveSignalOptions hides deleted subregion');

    const sfBox = doc.createElement('div');
    const sfSchema = [{
      key: 'subIds',
      type: 'multiselect',
      label: '子区选择',
      options: subOpts
    }];
    const sfVals = { subIds: ['bernes_academy', 'frost_ridge_whitestone', 'augustium_capital'] };
    sfBox.innerHTML = renderSchemaFormHtml(sfSchema, sfVals, { environment: createTestEnvironmentApi() });

    // Check migrated & unresolved yellow badges
    const migratedBadge = sfBox.querySelector('[data-aw-sf-migrated="bernes_academy"]');
    assert.ok(migratedBadge && migratedBadge.textContent.includes('已迁移'), 'renders yellow 已迁移 badge for redirected old ID bernes_academy');
    const unresolvedChip = sfBox.querySelector('[data-aw-sf-unresolved="1"]');
    assert.ok(unresolvedChip && unresolvedChip.getAttribute('data-aw-sf-val') === 'frost_ridge_whitestone' && unresolvedChip.textContent.includes('已移除'), 'renders yellow 已移除 chip for deleted ID without redirect');

    let changeCount = 0;
    bindSchemaFormEvents(sfBox, sfSchema, sfVals, () => { changeCount++; });

    const searchInp = sfBox.querySelector('[data-aw-sf-search-inp="subIds"]');
    for (const q of ['baigang', 'bg', '白港']) {
      searchInp.value = q;
      searchInp.oninput({ stopPropagation() {} });
      const wpChip = sfBox.querySelector('[data-aw-sf-val="nosgard_whiteport"]');
      assert.strictEqual(wpChip.getAttribute('data-aw-sf-hidden'), '0', `query "${q}" matches nosgard_whiteport`);
      const capChip = sfBox.querySelector('[data-aw-sf-val="augustium_capital"]');
      assert.strictEqual(capChip.getAttribute('data-aw-sf-hidden'), '1', `query "${q}" hides augustium_capital`);
    }

    // Hidden selected item (augustium_capital) must NOT be lost when extracting values during active search filter!
    const extractedDuringSearch = extractSchemaFormValues(sfBox, sfSchema, sfVals);
    assert.ok(extractedDuringSearch.subIds.includes('augustium_capital'), 'view filter never drops hidden selected items');
    assert.ok(extractedDuringSearch.subIds.includes('bernes_port'), 'redirected bernes_academy normalizes to canonical bernes_port');
    assert.ok(extractedDuringSearch.subIds.includes('frost_ridge_whitestone'), 'unresolved deleted ID stays in draft until explicitly removed');

    // Search "沙" & custom Chinese alias "紫晶渡口"
    searchInp.value = '沙';
      searchInp.oninput({ stopPropagation() {} });
    assert.strictEqual(sfBox.querySelector('[data-aw-sf-val="storm_desert_behemoth"]').getAttribute('data-aw-sf-hidden'), '0', 'query "沙" matches desert subregion');
    searchInp.value = '紫晶渡口';
    searchInp.oninput({ stopPropagation() {} });
    assert.strictEqual(sfBox.querySelector('[data-aw-sf-val="augustium_custom_54"]').getAttribute('data-aw-sf-hidden'), '0', 'query "紫晶渡口" matches newly added custom alias');

    // Group select-all while filtered to "紫晶渡口" only selects visible item (augustium_custom_54) in 帝国腹地 and fires onChange once
    const beforeChanges = changeCount;
    const augAllBtn = sfBox.querySelector('[data-aw-sf-group-target="帝国腹地"]');
    augAllBtn.onclick({ stopPropagation() {}, preventDefault() {} });
    assert.strictEqual(changeCount, beforeChanges + 1, 'batch group select fires onChange exactly once');
    assert.ok(sfVals.subIds.includes('augustium_custom_54'), 'visible item in group is selected');
    assert.ok(!sfVals.subIds.includes('augustium_chiyuan'), 'hidden item in group is not selected by filtered group-all');

    // Click unresolved chip to explicitly remove it
    unresolvedChip.onclick({ stopPropagation() {} });
    assert.ok(!sfVals.subIds.includes('frost_ridge_whitestone'), 'clicking unresolved chip removes it from draft');

    // 3. Four Studio Domains Round-Trip & Unsaved Draft Preservation across geoRevision
    const snap = computeWorldWeather({ seed: 'm1-studio', worldTime: '复兴纪元488年-3月-15日-星期一-14:00', worldLocation: '奥古斯提姆帝国' });
    const authoring = createAuthoringRegistry({}, () => {}, () => snap, () => ({ all: [], enabled: [], byName: {} }));
    authoring.registerAdapter('custom_herbs', {
      id: 'custom_herbs',
      label: '草药',
      tabIcon: '🌿',
      entryPrefix: '[DLC][草药]',
      enabledSignals: ['geo.subRegions'],
      fields: [{ key: '功效', label: '功效', type: 'text', slot: 'section' }]
    });

    let geoListeners = [];
    const studioUI = { doc, codexOpen: true, codexDevOpen: true, codexTheme: 'journal', devActiveDomain: 'weather', snapshot: snap };
    const devCtrl = createDevStudioController({
      UI: studioUI,
      host: { document: doc },
      opts: {
        api: {
          store: {
            subscribe(topics, fn) {
              geoListeners.push(fn);
              return () => { geoListeners = geoListeners.filter(x => x !== fn); };
            }
          },
          environment: {
          ...createTestEnvironmentApi(),
            getEffectiveGeo: () => require('../src/effectiveGeo').getEffectiveGeo(),
            getGeoRevision: () => require('../src/effectiveGeo').getGeoRevision()
          },
          domains: { list: () => [{ id: 'custom_herbs', label: '草药' }], getCatalog: () => ({ all: [], enabled: [], byName: {} }) },
          authoring
        }
      }
    });

    const bodyDiv = doc.createElement('div');
    devCtrl.renderDevStudioPane({ bodyDiv });

    // (a) Weather studio: select augustium_custom_54, export -> import -> evaluate, then clear and verify baseGeo is cleared
    studioUI.devForm.name = '曜金晴岚';
    studioUI.devForm.allRegions = false;
    studioUI.devForm.regionIds = ['augustium'];
    studioUI.devForm.subRegionIds = ['augustium_custom_54'];
    devCtrl.renderDevStudioPane({ bodyDiv });
    bodyDiv.querySelector('[data-aw-dev-export-json="1"]').onclick({ stopPropagation() {} });
    const wImported = authoring.importWorldbook('weather', studioUI.devLastExportedJson);
    assert.deepStrictEqual(wImported.entries[0].rule.geo.subRegionIds, ['augustium_custom_54'], 'weather round-trip preserves subRegionIds');
    const wParsed = parseLoreEntries([wImported.entries[0].rawEntry]);
    assert.ok(wParsed.all[0].geoScope.subRegionIds.includes('augustium_custom_54'), 'parsed weather entry narrows geoScope to augustium_custom_54');

    // Clear weather subRegionIds -> must clear _ruleUi.baseGeo.subRegionIds and not resurrect
    devCtrl.applyEntryToDevDraft(wImported.entries[0]);
    studioUI.devForm.subRegionIds = [];
    devCtrl.renderDevStudioPane({ bodyDiv });
    bodyDiv.querySelector('[data-aw-dev-export-json="1"]').onclick({ stopPropagation() {} });
    const wCleared = authoring.importWorldbook('weather', studioUI.devLastExportedJson);
    assert.strictEqual(wCleared.entries[0].rule?.geo?.subRegionIds, undefined, 'clearing weather subRegionIds removes geo.subRegionIds without resurrection');

    // (b) Creature studio: pick augustium_custom_54 in augustium -> another subregion in augustium (augustium_capital) has 0 weight!
    bodyDiv.querySelector('[data-aw-dev-domain="creature"]').onclick({ stopPropagation() {} });
    studioUI.devCreatureForm.name = '曜金岩蜥';
    studioUI.devCreatureForm.regionIds = ['augustium'];
    studioUI.devCreatureForm.subRegionIds = ['augustium_custom_54'];
    devCtrl.renderDevStudioPane({ bodyDiv });
    bodyDiv.querySelector('[data-aw-dev-export-json="1"]').onclick({ stopPropagation() {} });
    const cImported = authoring.importWorldbook('creature', studioUI.devLastExportedJson);
    assert.deepStrictEqual(cImported.entries[0].rule.subRegionIds, ['augustium_custom_54'], 'creature round-trip saves rule.subRegionIds');
    const cParsed = parseCreatureEntries([cImported.entries[0].rawEntry])[0];
    const snapInCustom54 = computeWorldWeather({ seed: 'm1-c', worldTime: '复兴纪元488年-3月-15日-星期一-14:00', worldLocation: '奥古斯提姆·曜金谷' });
    const snapInCapital = computeWorldWeather({ seed: 'm1-c', worldTime: '复兴纪元488年-3月-15日-星期一-14:00', worldLocation: '奥古斯提姆·阿斯塔利亚帝都' });
    const radarIn54 = evaluateCreature(cParsed, snapInCustom54);
    const radarInCap = evaluateCreature(cParsed, snapInCapital);
    assert.ok(radarIn54.gates.find(g => g.label === '地貌大区').ok === true, 'creature passes region gate in selected subregion augustium_custom_54');
    assert.strictEqual(radarInCap.gates.find(g => g.label === '地貌大区').ok, false, 'creature hard-fails region gate in sibling subregion augustium_capital');
    assert.strictEqual(radarInCap.weight, 0, 'creature weight is strictly 0 in sibling subregion augustium_capital');

    // (c) Phenology studio: macro region augustium + outside leaf storm_desert_behemoth -> union scope
    bodyDiv.querySelector('[data-aw-dev-domain="phenology"]').onclick({ stopPropagation() {} });
    studioUI.devPhenologyForm.name = '金沙共鸣';
    studioUI.devPhenologyForm.allRegions = false;
    studioUI.devPhenologyForm.regionIds = ['augustium'];
    studioUI.devPhenologyForm.subRegionIds = ['storm_desert_behemoth'];
    studioUI.devPhenologyForm.subRegionIdsEdited = true;
    devCtrl.renderDevStudioPane({ bodyDiv });
    bodyDiv.querySelector('[data-aw-dev-export-json="1"]').onclick({ stopPropagation() {} });
    const pImported = authoring.importWorldbook('phenology', studioUI.devLastExportedJson);
    const pParsed = parsePhenomenaEntries([pImported.entries[0].rawEntry])[0];
    assert.ok(pParsed.rule.geoScope.wholeRegionIds.includes('augustium'), 'un-narrowed macro region augustium stays wholeRegion');
    assert.ok(pParsed.rule.geoScope.subRegionIds.includes('storm_desert_behemoth'), 'outside leaf storm_desert_behemoth is included in union');

    // (d) Custom domain studio: geo.subRegions saves into rule.in['geo.subRegions']
    bodyDiv.querySelector('[data-aw-dev-domain="custom_herbs"]').onclick({ stopPropagation() {} });
    const herbChip = bodyDiv.querySelector('[data-aw-dev-x-subreg="augustium_custom_54"]');
    assert.ok(herbChip, 'custom_herbs renders grouped subregion chip for augustium_custom_54');
    herbChip.onclick({ stopPropagation() {} });
    studioUI.devCustomForms.custom_herbs.name = '紫晶灵草';
    bodyDiv.querySelector('[data-aw-dev-export-json="1"]').onclick({ stopPropagation() {} });
    const xImported = authoring.importWorldbook('custom_herbs', studioUI.devLastExportedJson);
    assert.deepStrictEqual(xImported.entries[0].rule.in['geo.subRegions'], ['augustium_custom_54'], 'custom domain writes rule.in["geo.subRegions"]');
    assert.strictEqual(xImported.entries[0].rule.signals, undefined, 'custom domain does not duplicate into rule.signals');

    // (e) Unsaved draft & search query preserved across geoRevision change
    const sfSearch = bodyDiv.querySelector('[data-aw-sf-search-inp="geo.subRegions"]');
    sfSearch.value = '曜金';
    sfSearch.oninput({ stopPropagation() {} });
    applyEffectiveGeoPatches([], null); // triggers geoRevision increment back to 50 subregions
    studioUI._devForceRebuildNext = true;
    devCtrl.renderDevStudioPane({ bodyDiv });
    assert.strictEqual(studioUI.devCustomForms.custom_herbs.name, '紫晶灵草', 'unsaved custom draft name preserved across geoRevision change');
    assert.strictEqual(bodyDiv.querySelector('[data-aw-sf-search-inp="geo.subRegions"]').value, '曜金', 'search query preserved across geoRevision rebuild');
  } finally {
    applyEffectiveGeoPatches([], null);
  }
});


// Stage G: real authoring registry + studio DOM. node:test awaits host writes and
// keeps these async groups independent of the synchronous legacy runner above.
{
  const stageGTest = require('node:test');
  const { setImmediate: nextTurn } = require('node:timers/promises');
  const { createAuthoringRegistry } = require('../src/authoringRegistry');
  const { createDevStudioController } = require('../src/ui/studio/devStudioSubview');
  const { formatLoreSections, formatLoreJournalHtml, extractLoreFragmentList, formatLoreFragmentSections } = require('../src/ui/units/loreArticleUnit');
  const { parseLoreEntries } = require('../src/loreScanner');
  const { parseCreatureEntries, evaluateCreature } = require('../src/creatures');
  const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('../src/phenologyRuleEngine');
  const { resolveLocation } = require('../src/regions');
  const { computeWorldWeather, matchEntryCondition } = require('../src/engine');
  const { readSite } = require('../src/phenology');
  const { xsmYamlComparable } = require('../src/xsmYamlCompiler');
  const event = { stopPropagation() {} };
  const tag = { weather: '天气', creature: '魔物', phenology: '现象' };
  const fixture = (domain, name, content) => ({ uid: 9, comment: `[DLC][${tag[domain]}][${name}]`, content, key: ['保留宿主键'] });
  function studio() {
    let hostWrites = 0;
    const books = new Map(), catalogs = new Map();
    const host = {
      async getWorldbook(name) { return structuredClone(books.get(name) || []); },
      async createOrReplaceWorldbook(name, rows) { hostWrites++; books.set(name, structuredClone(rows)); }
    };
    const snap = computeWorldWeather({ seed: 'f1-verify', worldTime: '复兴纪元489年-6月-8日-星期三-18:00', worldLocation: '风语草原' });
    const authoring = createAuthoringRegistry(host, () => {}, () => snap, d => catalogs.get(d) || { all: [], enabled: [] });
    const doc = createMockDocument();
    const UI = { doc, codexOpen: true, codexTheme: 'journal', devActiveDomain: 'weather', snapshot: snap };
    const opts = { api: { domains: { list: () => [], getCatalog: d => catalogs.get(d) }, authoring } };
    const devCtrl = createDevStudioController({ UI, host, opts });
    const bodyDiv = doc.createElement('div');
    const render = () => devCtrl.renderDevStudioPane({ bodyDiv });
    const form = d => UI[{ weather: 'devForm', creature: 'devCreatureForm', phenology: 'devPhenologyForm' }[d]];
    const parse = (d, r) => d==='weather'?parseLoreEntries([r]).all[0]:d==='creature'?parseCreatureEntries([r])[0]:parsePhenomenaEntries([r])[0];
    function load(d, r, ingress='import', target='测试书') {
      UI.devActiveDomain = d;
      if(ingress==='codex') {
        const parsed=parse(d,r); catalogs.set(d,{all:[parsed],enabled:[parsed]});
        assert.ok(devCtrl.openAndLoadEntry(d,parsed.name), '图鉴直接编辑打开制作台');
      } else {
        const imported=authoring.importWorldbook(d,{entries:{[r.uid??0]:r}}).entries[0];
        devCtrl[{weather:'applyEntryToDevDraft',creature:'applyEntryToCreatureDraft',phenology:'applyEntryToPhenologyDraft'}[d]](imported);
      }
      form(d).targetBook=target;render();
    }
    return {UI,doc,devCtrl,authoring,bodyDiv,host,books,snap,parse,render,load,form,writes:()=>hostWrites};
  }
  function stageGClick(root, selector) {
    const el=root.querySelector(selector);
    assert.ok(el, selector);
    el.onclick(event);
  }
  function stageGInput(root, selector, value) {
    const el=root.querySelector(selector);
    assert.ok(el, selector);
    el.value=String(value);
    el.oninput(event);
  }

  stageGTest("Stage G :: 27 format round trips via each ingress (54 saves)", async () => {
    const {UI,authoring,bodyDiv,devCtrl,writes,books,render,load,form,snap,parse}=studio();
    const matrixCases = [
      {
        domain: 'weather',
        name: '矩阵天象',
        yaml: '自然天象-矩阵天象:\n  景象: 矩阵霞光。\n  环境条件:\n    寒暑: 25~75\n    水汽: 30~80',
        ejs: '自然天象-矩阵天象:\n  景象: 矩阵霞光。\n<%# astaria-rules:v1 {"axes":{"temp":[25,75],"moist":[30,80]}} %>',
        mixed: '自然天象-矩阵天象:\n  景象: 矩阵霞光。\n  环境条件:\n    寒暑: 25~75\n<%# astaria-rules:v1 {"axes":{"moist":[30,80]}} %>',
        edit(bDiv) {
          const inp = bDiv.querySelector('[data-aw-dev-rule-min="temp"]');
          inp.value = '40';
          inp.oninput({ stopPropagation() {} });
        },
        saveSel: '[data-aw-dev="save"]',
        checkRule(r) {
          assert.deepEqual(r.axes.temp, [40, 75]);
          assert.deepEqual(r.axes.moist, [30, 80]);
        }
      },
      {
        domain: 'creature',
        name: '矩阵魔物',
        yaml: '真名: 矩阵魔物\n生物分类: 自然魔物\n生命层级: 第二层级\n栖息地: 奥古斯丁\n生态偏好:\n  生境安全: 20~70\n  魔力: 30~85',
        ejs: '真名: 矩阵魔物\n生物分类: 自然魔物\n生命层级: 第二层级\n栖息地: 奥古斯丁\n<%# astaria-creature-rules:v1 {"ecologicalProfile":{"preferences":{"safety":[20,70],"mana":[30,85]}}} %>',
        mixed: '真名: 矩阵魔物\n生物分类: 自然魔物\n生命层级: 第二层级\n栖息地: 奥古斯丁\n生态偏好:\n  生境安全: 20~70\n<%# astaria-creature-rules:v1 {"ecologicalProfile":{"preferences":{"mana":[30,85]}}} %>',
        edit(bDiv) {
          const inp = bDiv.querySelector('[data-aw-dev-c-rule-min="safety"]');
          inp.value = '35';
          inp.oninput({ stopPropagation() {} });
        },
        saveSel: '[data-aw-dev-c-save="1"]',
        checkRule(r) {
          assert.deepEqual(r.ecologicalProfile.preferences.safety, [35, 70]);
          assert.deepEqual(r.ecologicalProfile.preferences.mana, [30, 85]);
          assert.equal(r.preferences, undefined, 'no top-level preferences mirror');
        }
      },
      {
        domain: 'phenology',
        name: '矩阵现象',
        yaml: '景象：矩阵暖雾。\n环境条件：\n  安全度：25~75\n抽选调度：\n  基础权重：1.4',
        ejs: '景象：矩阵暖雾。\n<%# astaria-phenology-rules:v1 {"safetyMin":25,"safetyMax":75,"weight":1.4} %>',
        mixed: '景象：矩阵暖雾。\n环境条件：\n  安全度：25~75\n<%# astaria-phenology-rules:v1 {"weight":1.4} %>',
        edit(bDiv) {
          const inp = bDiv.querySelector('[data-aw-dev-p-safety-min="1"]');
          inp.value = '40';
          inp.oninput({ stopPropagation() {} });
        },
        saveSel: '[data-aw-dev-p-save="1"]',
        checkRule(r) {
          assert.equal(r.safetyMin, 40);
          assert.equal(r.safetyMax, 75);
          assert.equal(r.weight, 1.4);
        }
      }
    ];


    const expectedEdits={weather:r=>{r.axes.temp=[40,75];},creature:r=>{r.ecologicalProfile.preferences.safety=[35,70];},phenology:r=>{r.safetyMin=40;}};
    function assertLive(domain,entry) {
      assert.ok(entry);
      if(domain==='weather') {
        const loc=resolveLocation('风语草原'),time={month:6,periodId:'dusk'},base={kind:'clear'};
        const match=t=>matchEntryCondition(entry,loc.region,time,base,{effectiveTemp:t,effectiveMoist:50,effectiveMagic:50},{},loc);
        assert.equal(match(50),true);assert.equal(match(0),false);
      } else if(domain==='creature') {
        const score=evaluateCreature(entry,snap);assert.equal(score.axes.mana.min,30);assert.equal(score.axes.safety.max,70);
      } else {
        const site=readSite(snap),at=safety=>evaluatePhenomenaRule(entry,{...site,view:{...site.view,axes:{...site.view.axes,safety}}},{});
        assert.equal(at(55).siteMatches,true);assert.equal(at(10).siteMatches,false);
      }
    }
    let combos=0;
    for (const mc of matrixCases) {
      assertLive(mc.domain,parse(mc.domain,fixture(mc.domain,mc.name,mc.yaml)));
      for (const source of ['yaml','ejs','mixed']) for(const target of ['preserve','yaml','ejs']) {
        // Run both public ingress paths for every cell, each with an independent host record.
        for(const ingress of ['import','codex']) {
          const label=`${mc.domain} ${source}→${target} (${ingress})`;
          const row=fixture(mc.domain,mc.name,mc[source]);
          const book=`矩阵书${combos}`;books.set(book,[row]);
          const expected=structuredClone(authoring.inspectEntry(mc.domain,row).explicitRule);expectedEdits[mc.domain](expected);
          load(mc.domain,row,ingress,book);
          assert.equal(bodyDiv.querySelector('.aw-dev-raw').textContent,row.content,label);
          stageGClick(bodyDiv,`[data-aw-dev-rule-format="${target}"]`);
          mc.edit(bodyDiv);
          const preview=bodyDiv.querySelector('.aw-dev-raw').textContent;
          stageGClick(bodyDiv,'[data-aw-dev-export-json="1"]');
          const exported=JSON.parse(UI.devLastExportedJson).entries[0];
          assert.equal(exported.content,preview,label);
          assert.deepEqual(exported.key,row.key,label);
          const before=writes();stageGClick(bodyDiv,mc.saveSel);await nextTurn();
          assert.equal(writes(),before+1,label);
          const [saved]=books.get(book);assert.equal(saved.content,preview,label);assert.deepEqual(saved.key,row.key,label);
          const parsed=authoring.inspectEntry(mc.domain,saved);
          assert.deepEqual(parsed.diagnostics,[],label);
          const format=target==='preserve'?source:target;assert.equal(parsed.sourceFormat,format,label);
          if(format==='yaml')assert.doesNotMatch(saved.content,/<%#/,label);
          assert.deepEqual(xsmYamlComparable(mc.domain,parsed.explicitRule),xsmYamlComparable(mc.domain,expected),label);
          mc.checkRule(parsed.explicitRule);
          if(format==='ejs')assertLive(mc.domain,parse(mc.domain,saved));
          combos++;
        }
      }
    }
    assert.equal(combos,54);
  });

  stageGTest("Stage G :: creature A/B reset and nested preferences", async () => {
    const {UI,authoring,bodyDiv,devCtrl,writes,books,render,load,form,snap,parse}=studio();
    UI.devActiveDomain='creature';
    const cCardA = parseCreatureEntries([{
      comment: '[DLC][魔物][霜爪狼]',
      content: [
        '真名: 霜爪狼',
        '生物分类: 自然魔物',
        '生命层级: 第四层级',
        '生态频度: 罕见',
        '体型档位: 大型',
        '食性角色: 掠食',
        '社会习性: 群居',
        '生态位阶: 霸主尊位',
        '核心定义: 寒原狼王。',
        '栖息地: 诺斯加德的霜镜港',
        '能力:',
        '  霜袭: 冻结撕咬。',
        '材料价值:',
        '  霜狼牙: 锋利冰牙。',
        '环境条件:',
        '  适用大区: [诺斯加德]',
        '  适用子区: [白港]',
        '生态偏好:',
        '  生境安全: 10~40',
        '  魔力浓度: 60~95',
        '伴生修正:',
        '  - 目标: 寒暑',
        '    偏移: -15'
      ].join('\n')
    }])[0];
    const cCardB = parseCreatureEntries([{
      comment: '[DLC][魔物][灰毛兔]',
      content: [
        '真名: 灰毛兔',
        '生物分类: 自然魔物',
        '生命层级: 第一层级',
        '生态频度: 常见',
        '栖息地: 奥古斯丁与风语草原'
      ].join('\n')
    }])[0];

    devCtrl.applyEntryToCreatureDraft(cCardA);
    assert.equal(UI.devCreatureForm.abilities.length, 1);
    assert.equal(UI.devCreatureForm.drops.length, 1);
    assert.deepEqual(UI.devCreatureForm.subRegionIds, ['nosgard_whiteport']);
    assert.equal(UI.devCreatureForm.safetyMin, 10);
    assert.equal(UI.devCreatureForm.safetyMax, 40);


    devCtrl.applyEntryToCreatureDraft(cCardB);
    assert.deepEqual([UI.devCreatureForm.abilities.length,UI.devCreatureForm.drops.length],[0,0]);
    assert.equal(UI.devCreatureForm.fields['核心定义'],'');assert.deepEqual(UI.devCreatureForm.subRegionIds,[]);
    devCtrl.applyEntryToCreatureDraft(cCardA);
    UI.devCreatureForm.targetBook='魔物测试书';render();
    stageGInput(bodyDiv,'[data-aw-dev-c-rule-min="mana"]',50);
    stageGClick(bodyDiv,'[data-aw-dev-rule-format="ejs"]');
    stageGClick(bodyDiv,'[data-aw-dev-c-save="1"]');await nextTurn();assert.equal(writes(),1);
    const saved=authoring.inspectEntry('creature',books.get('魔物测试书')[0]);
    assert.equal(saved.explicitRule.preferences,undefined);
    assert.deepEqual(saved.explicitRule.ecologicalProfile.preferences.mana,[50,95]);
    assert.equal(saved.explicitRule.trophicRole,'predator');assert.deepEqual(saved.explicitRule.companion_pull,{axis:'temperature',offset:-15});
    assert.match(saved.narrativeContent,/霜袭/);assert.match(saved.narrativeContent,/霜狼牙/);
  });

  stageGTest("Stage G :: 55℃, multi-period rain_light and half-open slot order", async () => {
    const {UI,authoring,bodyDiv,devCtrl,writes,books,render,load,form,snap,parse}=studio();
    const wYamlContent = [
      '自然天象-绯烬焚风:',
      '  天象层级: 大区',
      '  气象图标: 沙暴',
      '  预报简介: 日下散出热气。',
      '  荒原行商手记: 水囊像漏了一样。',
      '  景象: 天光如熔铜。',
      '  旅途钩子: 及时补水。',
      '  环境条件:',
      '    适用大区: [兽族大草原, 龙脊山脉]',
      '    排除子区: [巡天王庭]',
      '    适用月份: 4~8月',
      '    触发时段: [午, 暮]',
      '    寒暑: 20~90',
      '    摄氏温度: -20~55℃',
      '    天气前提: 小雨',
      '  环境修正:',
      '    寒暑偏移: +12',
      '    槽位推力: {炽暖: 中升}'
    ].join('\n');
    const wRow = { uid: 1, comment: '[DLC][天气][绯烬焚风]', content: wYamlContent };

    load('weather',wRow,'codex');
    assert.equal(UI.devForm._ruleUi.celsiusMax,55);assert.equal(UI.devForm.periodId,'noon,dusk');assert.equal(UI.devForm.weatherPremise,'小雨');
    stageGInput(bodyDiv,'[data-aw-dev-rule-min="temp"]',35);
    stageGClick(bodyDiv,'[data-aw-dev-export-json="1"]');
    const rule=authoring.importWorldbook('weather',UI.devLastExportedJson).entries[0].explicitRule;
    assert.deepEqual(rule.axes,{celsius:[-20,55],temp:[35,90]});assert.deepEqual(rule.time.periods,['noon','dusk']);
    assert.equal(rule.sky.weatherCondition,'rain_light');assert.deepEqual(rule.effects,{axisDeltas:{temp:12},slotPulses:{heat:.16}});
    const pYamlContent = [
      '巡山人手记：雪化作白雾。',
      '现象归卷：自然',
      '现象分类：良性',
      '现象烈度：中度',
      '景象：泉边浮起暖雾。',
      '叙事钩子：泉眼边可以避寒。',
      '环境条件：',
      '  安全度：25~80',
      '  槽位门限：',
      '    魔力：[45, 155)',
      '    严寒：>=88'
    ].join('\n');
    const pRow = { uid: 2, comment: '[DLC][现象][暖泉白雾]', content: pYamlContent };

    load('phenology',pRow);
    assert.deepEqual(UI.devPhenologyForm._ruleUi.slotOrder,['mana','cold']);
    stageGInput(bodyDiv,'[data-aw-dev-p-safety-min="1"]',30);
    stageGClick(bodyDiv,'[data-aw-dev-rule-format="ejs"]');
    stageGClick(bodyDiv,'[data-aw-dev-export-json="1"]');
    const p=authoring.importWorldbook('phenology',UI.devLastExportedJson).entries[0].explicitRule;
    assert.equal(p.safetyMin,30);assert.deepEqual(p.slotGates,[{slot:'mana',stage:'custom',min:45,max:155},{slot:'cold',stage:'high',min:88}]);
  });

  stageGTest("Stage G :: source-line diagnosis, blocked writes and online repair", async () => {
    const {UI,authoring,bodyDiv,devCtrl,writes,books,render,load,form,snap,parse}=studio();
    UI.devActiveDomain='phenology';
    const errRow = {
      uid: 3,
      comment: '[DLC][现象][错误测试卡]',
      content: '景象：测试。\n环境条件：\n  安全度：95~20'
    };
    const errImported = authoring.importWorldbook('phenology', { entries: { 3: errRow } }).entries[0];
    devCtrl.applyEntryToPhenologyDraft(errImported);
    UI.devPhenologyForm.targetBook = '现象测试书';
    devCtrl.renderDevStudioPane({ bodyDiv });

    const diagBox = bodyDiv.querySelector('[data-aw-dev-diagnostics="1"]');
    assert.ok(diagBox, 'renders diagnostics container');
    const diagItem = diagBox.querySelector('[data-aw-dev-diag-code="INTERVAL_REVERSED"]');
    assert.ok(diagItem, 'renders INTERVAL_REVERSED diagnostic item on load');
    assert.equal(diagItem.getAttribute('data-aw-dev-diag-line'), '3', 'diagnostic points to exact line 3');

    // Click diagnostic item -> focuses raw editor on line 3
    const rawEditor = bodyDiv.querySelector('[data-aw-dev-raw-editor="1"]');
    let selected; rawEditor.setSelectionRange=(from,to)=>{selected=[from,to];};
    diagItem.onclick(event);
    assert.equal(rawEditor.value.slice(...selected).trim(),'安全度：95~20');
    assert.equal(rawEditor.getAttribute('data-aw-focused-line'), '3', 'clicking diagnostic focuses line 3 in raw editor');

    // Attempt save while error is present -> 0 host writes
    const writesBeforeErrSave = writes();
    bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
    await nextTurn();
    assert.equal(writes(), writesBeforeErrSave, 'save is blocked with 0 host writes when error exists');

    assert.throws(()=>authoring.exportWorldbook('phenology',[{name:'错误测试卡',content:errRow.content}]),{code:'INVALID_DRAFT'});
    // Attempt export while error is present -> caught and reported in status
    bodyDiv.querySelector('[data-aw-dev-export-json="1"]').onclick({ stopPropagation() {} });
    assert.match(UI.devPhenologyForm.statusMsg, /导出失败/, 'export catches INVALID_DRAFT and shows error status');

    // Fix error in raw editor -> diagnostics clear -> save succeeds (1 host write)
    rawEditor.value = '景象：测试。\n环境条件：\n  安全度：20~95';
    rawEditor.oninput({ stopPropagation() {} });
    assert.equal(bodyDiv.querySelector('[data-aw-dev-diagnostics="1"]').getAttribute('data-aw-dev-diag-count'), '0', 'fixing raw editor clears error diagnostics');
    bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
    await nextTurn();
    assert.equal(writes(), writesBeforeErrSave + 1, 'save writes 1 time after error is fixed');
  });

  stageGTest("Stage G :: reserved warnings, lossy conversion, manifest and custom preservation", async () => {
    const {UI,authoring,bodyDiv,devCtrl,writes,books,render,load,form,snap,parse}=studio();
    UI.devActiveDomain='phenology';
    const warnContent = [
      '景象：带预留字段的现象。',
      '环境条件：',
      '  安全度：20~80',
      '  寒暑：30~70'
    ].join('\n');
    const warnRow = { uid: 10, comment: '[DLC][现象][预留告警卡]', content: warnContent };
    devCtrl.applyEntryToPhenologyDraft(authoring.importWorldbook('phenology', { entries: { 10: warnRow } }).entries[0]);
    UI.devPhenologyForm.targetBook = '现象测试书';
    devCtrl.renderDevStudioPane({ bodyDiv });

    const warnDiag = bodyDiv.querySelector('[data-aw-dev-diag-code="UNIMPLEMENTED_ENGINE_CAPABILITY"]');
    assert.ok(warnDiag, 'renders UNIMPLEMENTED_ENGINE_CAPABILITY warning on load');
    assert.equal(warnDiag.getAttribute('data-aw-dev-diag-severity'), 'warning');

    // Edit safetyMin under preserve -> warning does NOT block save and reserved line 寒暑: 30~70 is NOT swallowed!
    const pMinWarn = bodyDiv.querySelector('[data-aw-dev-p-safety-min="1"]');
    pMinWarn.value = '35';
    pMinWarn.oninput({ stopPropagation() {} });
    const warnPreserveRaw = bodyDiv.querySelector('.aw-dev-raw').textContent;
    assert.match(warnPreserveRaw, /安全度: 35~80/, 'updates 安全度 under preserve');
    assert.match(warnPreserveRaw, /寒暑[:：]\s*30~70/, 'preserve mode does not swallow reserved 寒暑 declaration');
    const wBeforeWarn = writes();
    bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
    await nextTurn();
    assert.equal(writes(), wBeforeWarn + 1, 'warning does not block save in preserve mode');

    // Attempting to convert card with reserved declaration to EJS must report LOSSY_FORMAT_CONVERSION error and keep original text
    bodyDiv.querySelector('[data-aw-dev-rule-format="ejs"]').onclick({ stopPropagation() {} });
    const lossyDiag = bodyDiv.querySelector('[data-aw-dev-diag-code="LOSSY_FORMAT_CONVERSION"]');
    assert.ok(lossyDiag, 'converting reserved card to ejs produces LOSSY_FORMAT_CONVERSION error');
    const wBeforeLossy = writes();
    bodyDiv.querySelector('[data-aw-dev-p-save="1"]').onclick({ stopPropagation() {} });
    await nextTurn();
    assert.equal(writes(), wBeforeLossy, 'lossy format conversion error blocks save (0 host writes)');

    // Switch to clean card -> old diagnostics are completely cleared
    assert.equal(bodyDiv.querySelector('.aw-dev-raw').textContent,warnContent,'failed conversion retains original bytes');
    load('phenology',fixture('phenology','清洁卡','景象：清光。'));
    devCtrl.renderDevStudioPane({ bodyDiv });
    assert.equal(bodyDiv.querySelector('[data-aw-dev-diagnostics="1"]').getAttribute('data-aw-dev-diag-count'), '0', 'switching cards clears all old diagnostics');


    const manifest={id:'custom_stageg',label:'集成自定义域',enabledSignals:['axis.temperature']};
    authoring.registerAdapter(manifest.id,{entryPrefix:'[DLC][集成域]'});
    const book=authoring.exportWorldbook(manifest.id,[{name:'样例',rule:{ranges:{'axis.temperature':[20,80]}}}],manifest);
    assert.match(book.entries[0].content,/<%# astaria-domain-manifest:v1/);
    assert.match(book.entries[1].content,/<%# astaria-custom-rules:v1/);
    assert.deepEqual(authoring.importWorldbook(manifest.id,book).entries[0].rule,{ranges:{'axis.temperature':[20,80]}});
  });

  stageGTest("Stage G :: four themes, two prose renderers, fragments and empty prose", async () => {
    const sentinelText = [
      '自然天象-哨兵测试:',
      '  旅人手记: "正常手记内容"',
      '  景象: 正常景象内容',
      '  环境条件:',
      '    寒暑: 30~79',
      '    排除地点词: [绝密规则哨兵_ALPHA]',
      '  抽选调度:',
      '    追猎别名: [绝密规则哨兵_BETA]',
      '  环境修正:',
      '    星穹横幅注记: 绝密规则哨兵_GAMMA'
    ].join('\n');
    for (const theme of ['journal', 'parchment', 'archive', 'minimal']) {
      const h1 = formatLoreSections(sentinelText, '哨兵测试', '', theme, 'weather');
      const h2 = formatLoreJournalHtml({ name: '哨兵测试', content: sentinelText, domain: 'weather' }, theme);
      for (const h of [h1, h2]) {
        assert.ok(h.includes('正常景象内容'), `theme ${theme} retains normal prose`);
        assert.doesNotMatch(h, /绝密规则哨兵|环境条件|抽选调度|环境修正|30~79/, `theme ${theme} has zero rule/sentinel leakage`);
      }
    }
    const fragHtml = formatLoreFragmentSections(sentinelText, '哨兵测试', '', 'journal', { browseAll: true, domain: 'weather' });
    assert.doesNotMatch(fragHtml, /绝密规则哨兵|环境条件|抽选调度|环境修正/, 'fragment sections have zero rule/sentinel leakage');

    // Rule-only card (empty prose after sanitization) must NOT fallback to raw!
    const ruleOnlyText = '环境条件:\n  寒暑: 30~79\n  排除地点词: [绝密纯规则卡哨兵]';
    for (const theme of ['journal', 'parchment', 'archive', 'minimal']) {
      const h1 = formatLoreSections(ruleOnlyText, '纯规则', '', theme, 'weather');
      const h2 = formatLoreJournalHtml({ name: '纯规则', content: ruleOnlyText, domain: 'weather' }, theme);
      const fl = extractLoreFragmentList(ruleOnlyText, '纯规则', '', 'weather');
      assert.doesNotMatch(h1 + h2 + JSON.stringify(fl), /绝密纯规则卡哨兵|环境条件|30~79/, `rule-only card in ${theme} never falls back to raw`);
    }
  });
}

runTest('Batch E3 :: Stage M2 Custom Map Landmarks Controller, 0/1/64 Pins, 3-State Display, Lifecycle & Player/Dev Draft Separation', 'validates Player effective polygon isolation from unapplied Dev drafts, subscriber stability across mount/unmount/remount, 0/1/64 pins, 3-state display (always/near/hidden), and lossless M3 extraProps on update without external floor', () => {
  const { applyEffectiveGeoPatches } = require('../src/effectiveGeo');
  const { createMapSubRegionHighlight } = require('../src/ui/map/mapSubRegionHighlight');
  const { createMapCustomLandmarks } = require('../src/ui/map/mapCustomLandmarks');

  try {
    const doc = createMockDocument();
    const anchor = doc.createElement('div');
    const canvas = doc.createElement('div');
    canvas.clientWidth = 1200;
    canvas.clientHeight = 760;
    anchor.appendChild(canvas);

    // 1. Player/Normal preview uses only effective sr.polygon, ignoring unapplied Dev drafts when Lasso is closed
    const effectivePoly = [[0.51, 0.21], [0.58, 0.21], [0.58, 0.27], [0.51, 0.27]];
    const unappliedDraftPoly = [[0.11, 0.11], [0.19, 0.11], [0.19, 0.19]];
    applyEffectiveGeoPatches([{
      book: 'geo-m2',
      uid: 1,
      ordinal: 0,
      patch: {
        schema: 'astaria.geo-patch.v1',
        subRegionPatches: {
          nosgard_whiteport: { polygon: effectivePoly }
        }
      }
    }], null);

    const hlUI = {
      doc,
      canvas,
      k: 0.25,
      ox: 0,
      oy: 0,
      lassoOpen: false,
      subRegHighlightOn: true,
      activeHighlightSubId: 'nosgard_whiteport'
    };
    const hlCtrl = createMapSubRegionHighlight({
      UI: hlUI,
      geoDevTool: {
        getDraftsMap: () => ({
          nosgard_whiteport: { id: 'nosgard_whiteport', polygon: unappliedDraftPoly }
        })
      }
    });
    hlCtrl.renderGeoOverlay();
    const expectedX = (0.51 * 4864 * 0.25).toFixed(2);
    assert.ok(hlUI.geoSvg.innerHTML.includes(`M ${expectedX}`), 'closed-lasso / Player highlight uses effective sr.polygon, not unapplied Dev draft');

    // 2. Custom Landmarks mount/unmount/remount subscriber stability & 0 / 1 / 64 pins + 3-state visibility
    let activeSubs = 0;
    let storedItems = [];
    let lastUpdateArgs = null;
    const lmUI = {
      doc,
      canvas,
      k: 0.25,
      ox: 10,
      oy: 20,
      msgId: 20,
      landmarkDisplayMode: 'always'
    };
    const lmCtx = {
      UI: lmUI,
      opts: {
        api: {
          store: {
            subscribe(_topics, _fn) {
              activeSubs++;
              return () => { activeSubs--; };
            }
          },
          environment: {
          ...createTestEnvironmentApi(),
            listLandmarks: () => storedItems,
            getLandmark: id => storedItems.find(x => x.id === id) || null,
            updateLandmark: (id, partial) => {
              lastUpdateArgs = { id, partial };
              return Promise.resolve(Object.assign({}, storedItems[0], partial));
            }
          }
        }
      }
    };

    const lmCtrl = createMapCustomLandmarks(lmCtx);
    lmCtrl.mount(canvas, anchor, doc);
    const firstPinsHost = lmUI.customPinsHost;
    assert.strictEqual(activeSubs, 1, 'mount registers 1 store subscription');
    // Idempotent second mount on same anchor
    lmCtrl.mount(canvas, anchor, doc);
    assert.strictEqual(lmUI.customPinsHost, firstPinsHost, 'second mount on same anchor reuses same #__aw_custom_pins__ node');
    assert.strictEqual(activeSubs, 1, 'second mount does not duplicate store subscription');

    // Unmount and remount
    lmCtrl.unmount();
    assert.strictEqual(activeSubs, 0, 'unmount releases store subscription');
    assert.strictEqual(anchor.querySelector('#__aw_custom_pins__'), null, 'unmount removes #__aw_custom_pins__');
    lmCtrl.mount(canvas, anchor, doc);
    assert.strictEqual(activeSubs, 1, 'remount restores exactly 1 store subscription');

    // 0 pins
    assert.strictEqual(lmUI.customPinsHost.querySelectorAll('.aw-custom-pin').length, 0, '0 landmarks renders 0 pins');
    assert.strictEqual(lmUI.customPinsHost.style.display, 'none', '0 landmarks hides pin container');

    // 1 pin
    storedItems = [{
      id: 'lm_1',
      name: '灰苇营地',
      aliases: ['芦苇点'],
      nx: 0.5,
      ny: 0.5,
      regionId: 'wailing_swamp',
      subRegionId: 'wailing_swamp_core',
      geoMode: 'auto',
      kind: 'camp',
      icon: 'campfire',
      safetyMode: 'delta',
      safetyValue: 18,
      sanctuary: false,
      pinToPrompt: true,
      notes: '高坡篝火',
      createdAtMsgId: 12,
      pinnedPermanent: false,
      customTags: ['alchemy_bench'],
      extraProps: { supplyTier: 2 }
    }];
    lmCtrl.refresh();
    assert.strictEqual(lmUI.customPinsHost.querySelectorAll('.aw-custom-pin').length, 1, '1 landmark renders 1 pin');
    assert.strictEqual(lmUI.customPinsHost.style.display, 'block', 'always mode displays pins');

    // 3-state visibility: near (threshold k / (1200/4864) >= 1.5 -> k >= 0.370) & hidden
    lmUI.landmarkDisplayMode = 'near';
    lmUI.k = 0.25; // ratio ~1.01 < 1.5
    lmCtrl.position();
    assert.strictEqual(lmUI.customPinsHost.style.display, 'none', 'near mode hides pins when zoom ratio < 1.5x');
    lmUI.k = 0.42; // ratio ~1.70 >= 1.5
    lmCtrl.position();
    assert.strictEqual(lmUI.customPinsHost.style.display, 'block', 'near mode shows pins when zoom ratio >= 1.5x');
    lmUI.landmarkDisplayMode = 'hidden';
    lmCtrl.position();
    assert.strictEqual(lmUI.customPinsHost.style.display, 'none', 'hidden mode hides pins');
    lmUI.landmarkDisplayMode = 'always';
    lmCtrl.position();
    assert.strictEqual(lmUI.customPinsHost.style.display, 'block', 'always mode restores pins');

    // Edit & save landmark -> preserves customTags / extraProps and does NOT send createdAtMsgId
    lmCtrl.openEdit('lm_1');
    const saveBtn = lmUI.landmarkPop.querySelector('[data-aw-lm-act="save"]');
    saveBtn.onclick({ stopPropagation() {} });
    assert.ok(lastUpdateArgs && lastUpdateArgs.id === 'lm_1', 'calls updateLandmark for lm_1');
    assert.strictEqual(Object.prototype.hasOwnProperty.call(lastUpdateArgs.partial, 'createdAtMsgId'), false, 'update payload does not pass external createdAtMsgId');
    assert.deepStrictEqual(lastUpdateArgs.partial.customTags, ['alchemy_bench'], 'update payload preserves M3 customTags');
    assert.deepStrictEqual(lastUpdateArgs.partial.extraProps, { supplyTier: 2 }, 'update payload preserves M3 extraProps');

    // 64 pins
    storedItems = Array.from({ length: 64 }, (_, i) => ({
      id: `lm_${i + 1}`,
      name: `驻点${i + 1}`,
      aliases: [],
      nx: ((i % 8) + 1) / 10,
      ny: (Math.floor(i / 8) + 1) / 10,
      regionId: 'augustium',
      subRegionId: 'augustium_capital',
      geoMode: 'auto',
      kind: 'camp',
      icon: 'campfire',
      safetyMode: 'delta',
      safetyValue: 15,
      sanctuary: false,
      pinToPrompt: true,
      notes: '',
      createdAtMsgId: 1,
      pinnedPermanent: false
    }));
    lmCtrl.refresh();
    assert.strictEqual(lmUI.customPinsHost.querySelectorAll('.aw-custom-pin').length, 64, 'renders all 64 pins cleanly');
  } finally {
    applyEffectiveGeoPatches([], null);
  }
});

runTest('Batch E3 :: Phenology Codex Polish', 'validates canonical 3 volumes, default-collapsed 5-slot panel, exploration mask toggle & clues, 5-way filters, Chinese city search via effectiveGeo, and zero-English unknown fallback', () => {
  const { DEFAULT_PHENO_VOLUMES, createPhenologyCodexPage } = require('../src/ui/pages/phenologyCodexPage');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { getEffectiveGeo } = require('../src/effectiveGeo');

  assert.deepStrictEqual(DEFAULT_PHENO_VOLUMES, ['自然', '生态', '人文社会'], 'DEFAULT_PHENO_VOLUMES aligns to 自然 / 生态 / 人文社会');

  const doc = createMockDocument();
  const polishEntries = [
    {
      id: 'phenology:北境霜鸣',
      name: '北境霜鸣',
      category: '恶性',
      volume: '自然',
      active: false,
      summary: '严寒凝霜回荡城垣。',
      body: '旅人手记：城墙结满幽蓝冰棱。\n现象归卷：自然\n现象分类：恶性\n现象烈度：剧烈\n时令倾向：冬季\n景象：寒雾封锁北地要塞。\n叙事钩子：守军燃起双倍篝火。',
      requirements: [{ slot: 'cold', value: 52, min: 82, max: 155, ratio: 0.63, met: false }],
      rule: {
        valence: 'bad',
        severity: 'severe',
        volume: '自然',
        wholeRegion: true,
        regions: ['nosgard'],
        subRegions: [],
        excludedRegions: [],
        excludedSubRegions: [],
        seasons: ['winter'],
        slotGates: [{ slot: 'cold', stage: 'severe_high', min: 82 }]
      }
    },
    {
      id: 'phenology:炉火丰穰',
      name: '炉火丰穰',
      category: '良性',
      volume: '人文社会',
      active: true,
      summary: '帝都工坊与农庄暖意融融。',
      body: '旅人手记：风车昼夜不停。\n现象归卷：人文社会\n现象分类：良性\n现象烈度：轻度\n景象：矿坊与农庄麦香四溢。\n叙事钩子：市集粮价回落。',
      requirements: [{ slot: 'heat', value: 55, min: 45, max: 88, ratio: 1, met: true }],
      safetyGate: { value: 78, min: 65, max: null, met: true },
      rule: {
        valence: 'good',
        severity: 'light',
        volume: '人文社会',
        wholeRegion: true,
        regions: ['augustium'],
        subRegions: [],
        excludedRegions: [],
        excludedSubRegions: [],
        safetyMin: 65,
        slotGates: [{ slot: 'heat', stage: 'gradual', min: 45, max: 88 }]
      }
    },
    {
      id: 'phenology:苔原迁羽',
      name: '苔原迁羽',
      category: '中性',
      volume: '生态',
      active: false,
      summary: '候鸟沿静风迁徙。',
      body: '现象归卷：生态\n现象分类：中性\n现象烈度：极轻度\n景象：群鸟低空掠过草甸。',
      requirements: [{ slot: 'unknown', stage: 'unknown', value: 20, ratio: 0.4, met: false }],
      rule: {
        valence: 'neutral',
        severity: 'unknown',
        volume: '生态',
        wholeRegion: false,
        regions: ['nosgard'],
        subRegions: ['nosgard_whiteport'],
        excludedRegions: [],
        excludedSubRegions: [],
        slotGates: [
          { slot: 'unknown', stage: 'unknown' },
          { slot: 'imbalance', stage: 'stable' }
        ]
      }
    }
  ];

  const UI = {
    doc,
    codexOpen: true,
    codexDomain: 'phenology',
    codexTheme: 'journal',
    phenologyBrowseAll: true,
    snapshot: {
      location: { regionId: 'augustium', subRegionId: 'augustium_capital', sanctuary: false },
      environment: { axes: { safety: 78 }, ecology: { safetyEquilibrium: 75, gateMode: 'city' } }
    }
  };
  const phenoState = {
    slots: {
      heat: { id: 'heat', value: 55, trend: 'rising' },
      cold: { id: 'cold', value: 52, trend: 'steady' },
      drought: { id: 'drought', value: 22, trend: 'falling' },
      mana: { id: 'mana', value: 40, trend: 'steady' },
      imbalance: { id: 'imbalance', value: 18, trend: 'steady' }
    },
    entries: polishEntries,
    active: [polishEntries[1]],
    picked: polishEntries[1], // 炉火丰穰 is encountered via picked
    projection: { cue: '暖流平稳回升' }
  };

  const ctx = {
    UI,
    opts: {
      getPhenology: () => phenoState,
      api: {
        environment: {
          ...createTestEnvironmentApi(),
          getEffectiveGeo: () => getEffectiveGeo(),
          getCurrentSnapshot: () => UI.snapshot
        }
      }
    }
  };
  const modal = doc.createElement('div');
  UI.codexModal = modal;
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createPhenologyCodexPage(ctx);
  const pageState = page.initialState();
  ctx.renderCodexModal = () => page.render(ctx, shell, pageState);
  UI.phenologySelectedId = 'phenology:北境霜鸣';
  page.render(ctx, shell, pageState);

  // 1. Deprecated 3 volumes removed; new 3 volumes folded into compact <select> (no enumerated chip row)
  const filtersHtml = shell.filtersDiv.innerHTML;
  assert.ok(!filtersHtml.includes('天地异变') && !filtersHtml.includes('万物生灵') && !filtersHtml.includes('人间烟火'), 'deprecated old 3 volumes are completely removed');
  assert.ok(!filtersHtml.includes('data-aw-pheno-volume-filter=') && !filtersHtml.includes('data-aw-pheno-valence-filter='), 'volume and valence are folded into dropdowns rather than enumerated chips');
  const volSel = shell.filtersDiv.querySelector('[data-aw-pheno-select="volume"]');
  const valSel = shell.filtersDiv.querySelector('[data-aw-pheno-select="valence"]');
  assert.ok(
    volSel &&
    volSel.innerHTML.includes('value="自然"') &&
    volSel.innerHTML.includes('value="生态"') &&
    volSel.innerHTML.includes('value="人文社会"') &&
    valSel &&
    valSel.innerHTML.includes('value="良性"') &&
    valSel.innerHTML.includes('value="中性"') &&
    valSel.innerHTML.includes('value="恶性"'),
    'renders current canonical volumes 自然 / 生态 / 人文社会 and valences inside folded dropdowns'
  );

  // 2. Collapsible 5-slot panel defaults to collapsed, expands on click, and persists across entry switch
  let readerEl = shell.bodyDiv.querySelector('.aw-phenology-reader');
  assert.ok(!readerEl.innerHTML.includes('data-aw-phenology-panel="1"'), '5-slot bar chart is collapsed by default');
  assert.ok(readerEl.innerHTML.includes('展开详情 ▾'), 'renders expand hint on compact 5-slot summary bar');
  assert.ok(readerEl.innerHTML.includes('aw-pheno-mini-slot is-focused" data-aw-pheno-mini-slot="cold"'), 'highlights focused cold slot for 北境霜鸣 in compact summary');
  readerEl.querySelector('[data-aw-pheno-gauges-toggle="1"]').onclick({ stopPropagation() {} });
  readerEl = shell.bodyDiv.querySelector('.aw-phenology-reader');
  assert.ok(readerEl.innerHTML.includes('data-aw-phenology-panel="1"') && readerEl.innerHTML.includes('暖流平稳回升'), 'clicking toggle expands full 5-slot bar chart & cue');
  UI.phenologySelectedId = 'phenology:苔原迁羽';
  page.render(ctx, shell, pageState);
  assert.ok(shell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML.includes('data-aw-phenology-panel="1"'), 'expanded state persists across entry switches without jumping');
  // Collapse back
  shell.bodyDiv.querySelector('[data-aw-pheno-gauges-toggle="1"]').onclick({ stopPropagation() {} });
  assert.ok(!shell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML.includes('data-aw-phenology-panel="1"'), 'collapses cleanly when clicked again');

  // 3. Zero English leak fallback for unknown slot / stage / severity
  const featherHtml = shell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML;
  assert.ok(!featherHtml.toLowerCase().includes('unknown') && !featherHtml.toLowerCase().includes('undefined'), 'never leaks raw English unknown or undefined in pills or requirements');
  assert.ok(featherHtml.includes('未指定趋势·按规则判定'), 'renders graceful Chinese fallback 未指定趋势·按规则判定 for unknown slot/stage');
  assert.ok(featherHtml.includes('烈度：常规烈度'), 'renders graceful Chinese fallback 常规烈度 for unknown severity');

  // 4. Exploration mask toggle (隐藏 / 全览): masks unencountered entries with clues, reveals encountered picked entry
  UI.phenologySelectedId = 'phenology:北境霜鸣';
  page.render(ctx, shell, pageState);
  const maskToggleBtn = shell.headDiv.querySelector('[data-aw-pheno-cx="toggle-mask"]');
  assert.ok(maskToggleBtn && maskToggleBtn.textContent === '全览', 'header renders the shared fixed 全览 toggle button');
  assert.strictEqual(maskToggleBtn.getAttribute('aria-pressed'), 'true', 'phenology starts in browse-all mode');
  maskToggleBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(shell.headDiv.querySelector('[data-aw-pheno-cx="toggle-mask"]').textContent, '全览', 'toggle keeps the fixed 全览 label when returning to exploration mask mode');
  assert.strictEqual(shell.headDiv.querySelector('[data-aw-pheno-cx="toggle-mask"]').getAttribute('aria-pressed'), 'false');

  const maskedListHtml = shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
  assert.ok(!maskedListHtml.includes('北境霜鸣') && maskedListHtml.includes('??? · 未知自然现象'), 'unencountered entry name is masked in directory list');
  assert.ok(maskedListHtml.includes('炉火丰穰'), 'picked/encountered entry 炉火丰穰 remains revealed in mask mode');

  let maskedDetailHtml = shell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML;
  assert.ok(!maskedDetailHtml.includes('北境霜鸣') && !maskedDetailHtml.includes('城墙结满幽蓝冰棱'), 'masked detail hides real title and lore text');
  assert.ok(maskedDetailHtml.includes('data-aw-pheno-mask-hint="1"') && maskedDetailHtml.includes('诺斯加德'), 'masked detail shows gentle region & volume exploration hints');
  shell.bodyDiv.querySelector('[data-aw-pheno-clue-toggle="1"]').onclick({ stopPropagation() {} });
  maskedDetailHtml = shell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML;
  assert.ok(maskedDetailHtml.includes('data-aw-pheno-mask-reqs="1"') && maskedDetailHtml.includes('严寒 ≥82%'), 'clicking clue toggle reveals trigger requirements without spoiling story text');

  // Switch back to 全览
  shell.headDiv.querySelector('[data-aw-pheno-cx="toggle-mask"]').onclick({ stopPropagation() {} });
  assert.strictEqual(shell.headDiv.querySelector('[data-aw-pheno-cx="toggle-mask"]').getAttribute('aria-pressed'), 'true');
  assert.ok(shell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML.includes('城墙结满幽蓝冰棱'), 'switching back to 全览 reveals full lore text');

  // 5. 5-way filters: volume + valence + unified header here-only + severity select + trend select
  assert.strictEqual(shell.filtersDiv.querySelector('[data-aw-pheno-here-filter="1"]'), null, 'legacy left-bar onlyHere button is removed in favor of unified header toggle');
  shell.headDiv.querySelector('[data-aw-cx="toggle-here-only"]').onclick({ stopPropagation() {} });
  assert.strictEqual(shell.headDiv.querySelector('[data-aw-cx="toggle-here-only"]').getAttribute('aria-pressed'), 'true');
  let curListHtml = shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
  assert.ok(curListHtml.includes('炉火丰穰') && !curListHtml.includes('北境霜鸣'), 'onlyHere filter matches current macro-region augustium');
  shell.headDiv.querySelector('[data-aw-cx="toggle-here-only"]').onclick({ stopPropagation() {} }); // reset onlyHere
  assert.strictEqual(shell.headDiv.querySelector('[data-aw-cx="toggle-here-only"]').getAttribute('aria-pressed'), 'false');

  const valenceSelect = shell.filtersDiv.querySelector('[data-aw-pheno-select="valence"]');
  valenceSelect.value = '恶性';
  valenceSelect.onchange({});
  curListHtml = shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
  assert.ok(curListHtml.includes('北境霜鸣') && !curListHtml.includes('炉火丰穰'), 'valence dropdown isolates 恶性 entries');
  valenceSelect.value = 'all';
  valenceSelect.onchange({}); // reset valence

  const sevSelect = shell.filtersDiv.querySelector('[data-aw-pheno-select="severity"]');
  sevSelect.value = 'light';
  sevSelect.onchange({});
  assert.ok(shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML.includes('炉火丰穰') && !shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML.includes('北境霜鸣'), 'severity select filters 轻度');
  sevSelect.value = 'all';
  sevSelect.onchange({});

  const trendSelect = shell.filtersDiv.querySelector('[data-aw-pheno-select="trend"]');
  trendSelect.value = 'safety';
  trendSelect.onchange({});
  assert.ok(shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML.includes('炉火丰穰') && !shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML.includes('苔原迁羽'), 'trend select filters 含安全度门槛');
  trendSelect.value = 'stable';
  trendSelect.onchange({});
  assert.ok(shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML.includes('苔原迁羽') && !shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML.includes('北境霜鸣'), 'trend select filters 平稳');
  trendSelect.value = 'all';
  trendSelect.onchange({});

  // 6. Chinese region, subregion & city keyword search (挽歌堡 / 白曜城 / 铁炉堡 / 风车镇 / 白港)
  // Note: 苔原迁羽 only mentions "群鸟低空掠过草甸" in body (no city name in text), only subRegionId 'nosgard_whiteharbor' -> must match "白港" via getEffectiveGeo!
  for (const [cityQuery, expectedName, excludedName] of [
    ['挽歌堡', '北境霜鸣', '炉火丰穰'],
    ['白曜城', '北境霜鸣', '炉火丰穰'],
    ['铁炉堡', '炉火丰穰', '北境霜鸣'],
    ['风车镇', '炉火丰穰', '北境霜鸣'],
    ['白港', '苔原迁羽', '炉火丰穰']
  ]) {
    pageState.search = cityQuery;
    page.render(ctx, shell, pageState);
    const searchListHtml = shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
    assert.ok(
      searchListHtml.includes(expectedName) && !searchListHtml.includes(excludedName),
      `searching Chinese city "${cityQuery}" resolves via effectiveGeo to ${expectedName}`
    );
  }

  // Verify excludedSubRegions drops excluded city from geo search index
  polishEntries[1].rule.excludedSubRegions = ['augustium_forge'];
  pageState.search = '铁炉堡';
  page.render(ctx, shell, pageState);
  assert.ok(!shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML.includes('炉火丰穰'), 'excludedSubRegions omits excluded city keywords');
  pageState.search = '风车镇';
  page.render(ctx, shell, pageState);
  assert.ok(shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML.includes('炉火丰穰'), 'non-excluded subregion city still matches');

  // 7. Full 48 real worldbook entries audit: zero raw "unknown" / "undefined" across every real entry
  const fs = require('fs');
  const path = require('path');
  const wbPath = path.join(__dirname, '..', 'worldbooks', '[DLC][现象][世界现象].json');
  if (fs.existsSync(wbPath)) {
    const wbRaw = JSON.parse(fs.readFileSync(wbPath, 'utf8'));
    const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
    const parsedReal = parsePhenomenaEntries(
      Object.values(wbRaw.entries || {}).map(e => ({
        uid: e.uid,
        comment: e.comment || e.name || '',
        content: e.content || '',
        disable: Boolean(e.disable)
      }))
    );
    assert.ok(parsedReal.length >= 40, 'parses real phenomena worldbook entries');
    phenoState.entries = parsedReal;
    pageState.search = '';
    for (const realEntry of parsedReal) {
      UI.phenologySelectedId = realEntry.id;
      page.render(ctx, shell, pageState);
      const rHtml = shell.bodyDiv.querySelector('.aw-phenology-reader').innerHTML;
      assert.ok(
        !/\bunknown\b|\bundefined\b|\bNaN\b/i.test(rHtml),
        `real worldbook entry ${realEntry.name} renders with zero unknown/undefined/NaN leaks`
      );
    }
  }
});

runTest('Batch E3', 'Codex Entry Mask (Peek vs Record), Silhouette Red Line & Lightbox Fix :: validates temporary peek reset on switch/reopen, persistent record with pureChassis guard, uncollected silhouette red line, and lightbox Esc/backdrop/close/fullscreen across 3 codices', () => {
  const doc = createMockDocument();
  const mapPage = doc.createElement('div');
  mapPage.setAttribute('data-page', 'map');
  const osdContainer = doc.createElement('div');
  osdContainer.className = 'openseadragon-container';
  const osdCanvas = doc.createElement('div');
  osdCanvas.className = 'openseadragon-canvas';
  osdContainer.appendChild(osdCanvas);
  mapPage.appendChild(osdContainer);
  doc.body.appendChild(mapPage);

  const host = {
    document: doc,
    localStorage: { _s: {}, getItem(k) { return this._s[k] || null; }, setItem(k, v) { this._s[k] = String(v); } }
  };

  const codexSet = new Set(['已知晴岚']);
  let pureChassisMode = false;
  const unlockCalls = [];
  const memoShares = [];

  const weatherCatalog = [
    {
      uid: 101,
      name: '幻月流萤',
      tier: 'celestial',
      regions: ['augustium'],
      imageUrl: 'https://images.example.test/weather-moon.webp',
      content: '幻月流萤:\n  天象分类: 星穹\n  旅人手记: 月华如水，流萤漫天。\n  景象: 银蓝色的微光沿林冠缓缓垂落。\n  旅途钩子: 夜行旅人常借此辨认古道。'
    },
    {
      uid: 102,
      name: '已知晴岚',
      tier: 'regional',
      regions: ['augustium'],
      imageUrl: 'https://images.example.test/weather-clear.webp',
      content: '已知晴岚:\n  天象分类: 区域\n  景象: 晴空万里，山岚轻散。'
    }
  ];

  const phenoEntries = [
    {
      id: 'pheno_frost_bell',
      uid: 201,
      name: '霜钟夜鸣',
      volume: '自然',
      nature: '中性',
      severity: 'medium',
      regions: ['nosgard'],
      travelerNoteLabel: '守夜人手记',
      travelerNote: '冰钟无风自鸣三声。',
      scene: '城墙冰凌共振出清越回音。',
      hook: '老兵说这是寒潮退却的信号。',
      body: '守夜人手记：冰钟无风自鸣三声。\n现象分类：中性\n现象烈度：中度\n景象：城墙冰凌共振出清越回音。\n叙事钩子：老兵说这是寒潮退却的信号。',
      imageUrl: 'https://images.example.test/pheno-bell.webp',
      active: false,
      eligible: true,
      progress: 0.45,
      rule: {
        regions: ['nosgard'],
        slotGates: [{ slot: 'cold', stage: 'gradual' }]
      }
    },
    {
      id: 'pheno_hearth_warm',
      uid: 202,
      name: '炉火丰穰',
      volume: '人文社会',
      nature: '良性',
      severity: 'mild',
      regions: ['augustium'],
      scene: '街巷暖雾升腾。',
      hook: '酒馆麦酒半价。',
      active: true,
      eligible: true,
      progress: 0.8,
      rule: {
        regions: ['augustium'],
        slotGates: [{ slot: 'heat', stage: 'stable' }]
      }
    }
  ];

  const { parseCreatureEntries } = require('../src/creatures');
  const { computeCreaturePool } = require('../src/creaturePool');
  const creatureEntries = parseCreatureEntries([
    {
      uid: 301,
      comment: '[DLC][魔物] 雾尾灵狐',
      content: '雾尾灵狐:\n  生物分类: 魔物 · 幻兽\n  生命层级: 第二层级\n  生态频度: 罕见\n  体型: 小型\n  栖息地: 奥古斯丁\n  图鉴配图: https://images.example.test/creature-fox.webp\n  核心定义: 栖于迷雾林地的敏捷幻兽。\n  能力:\n    雾影折跃: 借薄雾隐去气息。'
    },
    {
      uid: 302,
      comment: '[DLC][魔物] 苔背岩龟',
      content: '苔背岩龟:\n  生物分类: 魔物 · 幻兽\n  生命层级: 第一层级\n  生态频度: 常见\n  体型: 中型\n  栖息地: 奥古斯丁\n  图鉴配图: https://images.example.test/creature-turtle.webp\n  核心定义: 行动迟缓却甲壳坚固。'
    }
  ]);

  const { computeWorldWeather } = require('../src/engine');
  const snap = computeWorldWeather({
    timeStr: '复兴纪元488年-4月-12日-星期三-20:00',
    locationStr: '奥古斯丁·白曜城',
    catalogEntries: weatherCatalog
  });

  const creaturePool = computeCreaturePool(creatureEntries, snap, { enabled: true });
  const creatureUnlocked = {};
  const creatureState = {
    enabled: true,
    unlocked: creatureUnlocked,
    entries: creatureEntries,
    rows: creaturePool.rows,
    poolSummary: creaturePool
  };

  const phenoObj = {
    slots: {
      heat: { id: 'heat', value: 50, trend: 'steady' },
      cold: { id: 'cold', value: 52, trend: 'rising' },
      drought: { id: 'drought', value: 20, trend: 'steady' },
      mana: { id: 'mana', value: 45, trend: 'steady' },
      imbalance: { id: 'imbalance', value: 15, trend: 'steady' }
    },
    entries: phenoEntries,
    active: [phenoEntries[1]],
    picked: phenoEntries[1]
  };

  const buildCodexDto = () => ({
    unlocked: Object.fromEntries(Array.from(codexSet).map(k => [k, { count: 1 }]))
  });

  const ctrl = createMapUiController(host, {
    scriptVersion: '1.6.2',
    computeFallback: () => snap,
    getCatalog: () => ({ enabled: weatherCatalog }),
    getCodex: buildCodexDto,
    getCreatureState: () => creatureState,
    getPhenology: () => phenoObj,
    getPureChassisMode: () => pureChassisMode,
    getSettings: () => ({ pureChassis: pureChassisMode }),
    onUnlockEntry: term => {
      unlockCalls.push(term);
      if (!pureChassisMode && term) codexSet.add(term);
    },
    api: {
      store: {
        getSnapshot: () => snap,
        getPrefs: () => ({ pureChassis: pureChassisMode })
      },
      domains: {
        getCatalog: d => (d === 'weather' ? { enabled: weatherCatalog } : { enabled: [] }),
        getEvaluatedState: d => (d === 'creature' ? creatureState : phenoObj)
      },
      environment: {
          ...createTestEnvironmentApi(),
        getEffectiveGeo: () => require('../src/effectiveGeo').getEffectiveGeo(),
        getCurrentSnapshot: () => snap
      },
      codex: {
        getDomainCodex: d => (d === 'creature' ? { unlocked: creatureUnlocked } : buildCodexDto()),
        listUnlocked: () => Array.from(codexSet),
        unlock: term => {
          unlockCalls.push(term);
          if (!pureChassisMode && term) codexSet.add(term);
        }
      },
      memo: {
        loadMemoBook: () => ({ entries: {} }),
        saveMemoNote: name => {
          unlockCalls.push(name);
          if (!pureChassisMode && name) codexSet.add(name);
        },
        applyMemoCodexSync: () => {},
        setMemoShare: sh => { memoShares.push(sh); },
        getMemoShare: () => memoShares[memoShares.length - 1] || null,
        clearMemoShare: () => { memoShares.length = 0; }
      }
    }
  });

  try {
    ctrl.UI.doc = doc;
    ctrl.UI.canvas = osdCanvas;
    ctrl.UI.snapshot = snap;
    ctrl.UI.codexModal = doc.createElement('div');
    ctrl.UI.codexModal.id = '__aw_codex_modal__';
    doc.body.appendChild(ctrl.UI.codexModal);
    // -------------------------------------------------------------------------
    // 1. Weather Codex: Per-entry Peek (memory-only) + Switch/Reopen Reset + Record + Lightbox
    // -------------------------------------------------------------------------
    ctrl.openCodexForTerm('幻月流萤', 'weather');
  const modal = ctrl.UI.codexModal;
  assert.ok(modal && ctrl.UI.codexOpen, 'weather codex modal opens');

  // Default concealed state (no top-bar 偷偷看 button; click mask blocks directly to peek)
  let wBody = modal.querySelector('.aw-codex-body');
  let wReader = modal.querySelector('.aw-codex-reader');
  assert.ok(wReader && /[?？]{3}/.test(wReader.innerHTML) && !wReader.innerHTML.includes('银蓝色的微光'), 'unencountered weather entry starts masked');
  assert.strictEqual(wBody.querySelector('[data-aw-codex-peek-entry="1"]'), null, 'weather masked entry removes top-bar 偷偷看 button');
  assert.ok(wBody.querySelector('[data-aw-codex-ask-story="1"]'), 'weather masked entry retains 问正文 button');
  assert.ok(wBody.querySelector('[data-aw-codex-share-story="1"]'), 'weather masked entry renders the unified 告诉正文 cue');

  // Click title mask + prose fragment + silhouette -> reveals title, prose, and illustration without mutating codexSet
  wBody.querySelector('[data-aw-codex-title-mask="1"]').onclick({ stopPropagation() {} });
  wBody.querySelectorAll('[data-aw-codex-fragment]').forEach(btn => btn.onclick({ stopPropagation() {} }));
  const wSilBox = wBody.querySelector('[data-aw-img-box="silhouette"]');
  assert.ok(wSilBox, 'weather uncollected illustration starts as pure black silhouette');
  wSilBox.onclick({ stopPropagation() {} });
  wReader = modal.querySelector('.aw-codex-reader');
  assert.ok(wReader.innerHTML.includes('幻月流萤') && wReader.innerHTML.includes('银蓝色的微光'), 'weather per-block peek reveals title and prose');
  assert.ok(wReader.querySelector('.aw-peek-rehide-note')?.textContent.includes('临时偷看 · 点击盖回'), 'peeked weather block shows minimal corner rehide note');
  assert.strictEqual(wReader.querySelector('[data-aw-codex-peek-banner="1"]'), null, 'weather peek renders no bulky top peek banner');
  assert.strictEqual(codexSet.has('幻月流萤'), false, 'weather peek never writes to persistent codex');
  assert.strictEqual(unlockCalls.length, 0, 'weather peek never invokes memo/codex persistence');
  assert.strictEqual(memoShares.length, 0, 'weather peek never triggers story share');

  // Clicking illustration while peeked opens HD lightbox!
  const wZoomBtn = wBody.querySelector('[data-aw-img-zoom-btn="1"]');
  assert.ok(wZoomBtn, 'peeked weather illustration exposes zoom button');
  wZoomBtn.onclick({ stopPropagation() {} });
  let lb = doc.getElementById('__aw_lightbox__');
  assert.ok(lb && lb.style.display === 'flex' && lb.innerHTML.includes('weather-moon.webp'), 'weather illustration opens HD lightbox');

  // Pressing Escape closes lightbox ONLY while keeping codex modal open
  (doc._listeners.keydown || []).slice().forEach(fn => fn({ type: 'keydown', key: 'Escape', preventDefault() {}, stopPropagation() {} }));
  assert.strictEqual(lb.style.display, 'none', 'Escape closes open lightbox');
  assert.strictEqual(ctrl.UI.codexOpen, true, 'Escape while lightbox open does not close underlying codex modal');

  // Switching to another weather entry and back resets temporary peek!
  const knownPick = wBody.querySelector('[data-aw-cx-pick="已知晴岚"]');
  assert.ok(knownPick, 'can pick second weather entry');
  knownPick.onclick({ stopPropagation() {} });
  const backPick = wBody.querySelector('[data-aw-cx-pick="幻月流萤"]');
  backPick.onclick({ stopPropagation() {} });
  wReader = modal.querySelector('.aw-codex-reader');
  assert.ok(/[?？]{3}/.test(wReader.innerHTML) && !wReader.innerHTML.includes('银蓝色的微光'), 'switching weather entry resets temporary peek back to mask');

  // Peek again via fragment click, then close codex modal and reopen -> resets temporary peek!
  wBody.querySelectorAll('[data-aw-codex-fragment]').forEach(btn => btn.onclick({ stopPropagation() {} }));
  assert.ok(modal.querySelector('.aw-codex-reader').innerHTML.includes('银蓝色的微光'), 'peeked again before modal close');
  modal.querySelector('[data-aw-cx="close"]').onclick({ stopPropagation() {} });
  assert.strictEqual(ctrl.UI.codexOpen, false, 'codex modal closed');
  ctrl.openCodexForTerm('幻月流萤', 'weather');
  wBody = modal.querySelector('.aw-codex-body');
  wReader = modal.querySelector('.aw-codex-reader');
  assert.ok(/[?？]{3}/.test(wReader.innerHTML) && !wReader.innerHTML.includes('银蓝色的微光'), 'closing and reopening codex modal resets weather peek');

  // Pure-chassis guard disables 记入图鉴 button
  pureChassisMode = true;
  ctrl.openCodexForTerm('幻月流萤', 'weather');
  const disabledRecBtn = wBody.querySelector('[data-aw-codex-share-story="1"]');
  assert.ok(disabledRecBtn && (disabledRecBtn.disabled || disabledRecBtn.getAttribute('disabled') !== null), 'pureChassis mode disables weather 告诉正文 cue');
  pureChassisMode = false;
  ctrl.openCodexForTerm('幻月流萤', 'weather');

  // W3 contract: telling the story is a reversible one-turn cue, never permanent discovery.
  wBody.querySelector('[data-aw-codex-share-story="1"]').onclick({ stopPropagation() {} });
  wBody.querySelector('[data-aw-creature-fragment-confirm="accept"]')?.onclick({ stopPropagation() {} });
  assert.strictEqual(codexSet.has('幻月流萤'), false, 'telling story never permanently records weather entry');
  assert.ok(!memoShares.some(s => s && s.name === '幻月流萤'), 'telling story never writes memo share');
  wReader = modal.querySelector('.aw-codex-reader');
  assert.ok(!wReader.innerHTML.includes('银蓝色的微光'), 'queued clue does not tear off the discovery mask');

  // -------------------------------------------------------------------------
  // 2. Phenology Codex: Per-entry Peek (memory-only) + Switch/Reopen Reset + Record + Lightbox
  // -------------------------------------------------------------------------
  ctrl.openCodexForTerm('霜钟夜鸣', 'phenology');
  // Turn on exploration mask (phenology defaults to unmasked for legacy compatibility, toggle mask ON)
  let pToggleMask = modal.querySelector('[data-aw-pheno-cx="toggle-mask"]');
  if (pToggleMask && pToggleMask.getAttribute('aria-pressed') === 'true') {
    pToggleMask.onclick({ stopPropagation() {} });
  }
  let pReader = modal.querySelector('.aw-phenology-reader');
  assert.ok(pReader.innerHTML.includes('???') && !pReader.innerHTML.includes('城墙冰凌共振'), 'masked phenology entry conceals title and prose');

  // Click title mask + fragments + silhouette directly (no standalone top-bar 偷偷看 button)
  assert.strictEqual(pReader.querySelector('[data-aw-codex-peek-entry="1"]'), null, 'phenology masked entry removes standalone 偷偷看 button');
  pReader.querySelector('[data-aw-codex-title-mask="1"]').onclick({ stopPropagation() {} });
  modal.querySelector('.aw-phenology-reader').querySelectorAll('[data-aw-codex-fragment]').forEach(btn => btn.onclick({ stopPropagation() {} }));
  modal.querySelector('.aw-phenology-reader').querySelector('[data-aw-img-box="silhouette"]').onclick({ stopPropagation() {} });
  pReader = modal.querySelector('.aw-phenology-reader');
  assert.ok(pReader.innerHTML.includes('霜钟夜鸣') && pReader.innerHTML.includes('冰钟无风自鸣三声') && pReader.innerHTML.includes('城墙冰凌共振'), 'phenology per-block peek reveals title, note & scene');
  assert.ok(pReader.querySelector('.aw-peek-rehide-note')?.textContent.includes('临时偷看 · 点击盖回'), 'peeked phenology block shows minimal corner rehide note');
  assert.strictEqual(codexSet.has('霜钟夜鸣'), false, 'phenology peek never writes to persistent codex');

  // Fullscreen host support + Lightbox backdrop & close button on phenology illustration
  const fsHost = doc.createElement('div');
  fsHost.id = 'mock-fullscreen-root';
  doc.body.appendChild(fsHost);
  doc.fullscreenElement = fsHost;
  pReader.querySelector('[data-aw-img-zoom="1"]').onclick({ stopPropagation() {} });
  lb = doc.getElementById('__aw_lightbox__');
  assert.ok(lb && lb.parentElement === fsHost && lb.style.display === 'flex', 'lightbox mounts inside fullscreenElement when fullscreen is active');
  assert.ok(lb.innerHTML.includes('pheno-bell.webp'), 'phenology lightbox displays target image');
  // Click × close button
  lb.querySelector('.aw-lb-close').onclick({ stopPropagation() {} });
  assert.strictEqual(lb.style.display, 'none', 'clicking × button closes lightbox');
  doc.fullscreenElement = null;

  // Switch to another phenology entry and back -> resets temporary peek!
  const pOtherItem = modal.querySelector('[data-aw-phenology-pick="pheno_hearth_warm"]');
  assert.ok(pOtherItem, 'can click encountered phenology entry');
  pOtherItem.onclick({ stopPropagation() {} });
  // Click back on masked entry via directory token
  const maskedItems = modal.querySelectorAll('[data-aw-phenology-pick]');
  const frostItem = Array.from(maskedItems).find(el => el.getAttribute('data-aw-phenology-pick') !== 'pheno_hearth_warm');
  assert.ok(frostItem, 'finds masked phenology item in directory');
  frostItem.onclick({ stopPropagation() {} });
  pReader = modal.querySelector('.aw-phenology-reader');
  assert.ok(pReader.innerHTML.includes('???') && !pReader.innerHTML.includes('城墙冰凌共振'), 'switching phenology entry resets temporary peek');

  // Peek again via fragment click -> close modal -> reopen -> resets temporary peek!
  pReader.querySelectorAll('[data-aw-codex-fragment]').forEach(btn => btn.onclick({ stopPropagation() {} }));
  assert.ok(modal.querySelector('.aw-phenology-reader').innerHTML.includes('城墙冰凌共振'), 'phenology peeked before modal close');
  modal.querySelector('[data-aw-cx="close"]').onclick({ stopPropagation() {} });
  ctrl.openCodexForTerm(undefined, 'phenology');
  const reopenedMaskedItem = Array.from(modal.querySelectorAll('[data-aw-phenology-pick]')).find(el => el.getAttribute('data-aw-phenology-pick') !== 'pheno_hearth_warm');
  assert.ok(reopenedMaskedItem, 'masked phenology entry remains available after reopen');
  reopenedMaskedItem.onclick({ stopPropagation() {} });
  pReader = modal.querySelector('.aw-phenology-reader');
  assert.ok(pReader.innerHTML.includes('???') && !pReader.innerHTML.includes('城墙冰凌共振'), 'closing and reopening modal resets phenology peek');

  // Telling the story is a reversible cue, never permanent discovery.
  pReader.querySelector('[data-aw-codex-share-story="1"]').onclick({ stopPropagation() {} });
  pReader.querySelector('[data-aw-creature-fragment-confirm="accept"]')?.onclick({ stopPropagation() {} });
  assert.strictEqual(codexSet.has('霜钟夜鸣'), false, 'telling story never persists phenology entry into codex');
  pReader = modal.querySelector('.aw-phenology-reader');
  assert.ok(!pReader.innerHTML.includes('城墙冰凌共振'), 'queued phenology clue does not tear off the discovery mask');

  // -------------------------------------------------------------------------
  // 3. Creature Codex: Unencountered Silhouette Never Exposes Color or Lightbox
  // -------------------------------------------------------------------------
  ctrl.openCodexForTerm(undefined, 'creature');
  let cBody = modal.querySelector('.aw-codex-body');
  let silBox = cBody.querySelector('[data-aw-img-box="silhouette"]');
  let silImg = cBody.querySelector('.aw-codex-img');
  assert.ok(silBox && silImg && silImg.classList.contains('aw-codex-img--silhouette'), 'unencountered creature renders black silhouette');
  assert.strictEqual(cBody.querySelector('[data-aw-img-zoom="1"]'), null, 'black silhouette cannot directly pop lightbox before flipping');

  // Clicking an uncollected silhouette temporarily peeks the image without mutating persistent unlocked state,
  // and switching to another creature automatically covers the silhouette back.
  silBox.onclick?.({ stopPropagation() {} });
  cBody = modal.querySelector('.aw-codex-body');
  const peekedCreatureImg = cBody.querySelector('.aw-codex-img');
  assert.ok(peekedCreatureImg && !peekedCreatureImg.classList.contains('aw-codex-img--silhouette'), 'clicking silhouette temporarily peeks single creature image');
  const creatureLightbox = doc.getElementById('__aw_lightbox__');
  assert.ok(!creatureLightbox || creatureLightbox.style.display !== 'flex', 'first click on silhouette peeks inline without jumping straight into lightbox');
  assert.strictEqual(Object.keys(creatureUnlocked).length, 0, 'peeking silhouette never mutates creatureUnlocked state');

  // Switch to another creature and back -> silhouette automatically covers back!
  const creaturePicks = Array.from(cBody.querySelectorAll('[data-aw-creature-pick]'));
  const firstToken = creaturePicks.find(el => el.classList.contains('aw-codex-item--sel'))?.getAttribute('data-aw-creature-pick');
  const otherCreatureItem = creaturePicks.find(el => !el.classList.contains('aw-codex-item--sel'));
  assert.ok(firstToken && otherCreatureItem, 'finds second creature in directory via desensitized pick token');
  otherCreatureItem.onclick({ stopPropagation() {} });
  const foxItem = Array.from(cBody.querySelectorAll('[data-aw-creature-pick]')).find(
    el => el.getAttribute('data-aw-creature-pick') === firstToken
  );
  foxItem.onclick({ stopPropagation() {} });
  assert.ok(cBody.querySelector('[data-aw-img-box="silhouette"]') && cBody.querySelector('.aw-codex-img').classList.contains('aw-codex-img--silhouette'), 'switching creature entry automatically covers silhouette back');

  // Close/reopen keeps the uncollected image masked.
  modal.querySelector('[data-aw-cx="close"]').onclick({ stopPropagation() {} });
  ctrl.openCodexForTerm(undefined, 'creature');
  assert.ok(modal.querySelector('[data-aw-img-box="silhouette"]') && modal.querySelector('.aw-codex-img').classList.contains('aw-codex-img--silhouette'), 'closing and reopening codex modal keeps silhouette masked');
  } finally {
    if (ctrl && typeof ctrl.destroy === 'function') ctrl.destroy();
  }
});

runTest('Batch E3', 'Codex Unified Specification (Zero Emoji, 4-Zone Creature Alignment, Weather cand&&!unl Mask Guard, Per-Section Peek, Single-Entry Reset Only, Rarity Select & 魔造生物)', () => {
  const { CREATURE_STUDIO_CATEGORIES } = require('../src/ui/studio/creatureStudioPlugin');
  assert.ok(CREATURE_STUDIO_CATEGORIES.includes('魔造生物'), 'creatureStudioPlugin includes 魔造生物 preset category');

  const doc = createMockDocument();
  const mapPage = doc.createElement('div');
  mapPage.setAttribute('data-page', 'map');
  const osdContainer = doc.createElement('div');
  osdContainer.className = 'openseadragon-container';
  const osdCanvas = doc.createElement('div');
  osdCanvas.className = 'openseadragon-canvas';
  osdContainer.appendChild(osdCanvas);
  mapPage.appendChild(osdContainer);
  doc.body.appendChild(mapPage);

  const host = {
    document: doc,
    localStorage: { _s: {}, getItem(k) { return this._s[k] || null; }, setItem(k, v) { this._s[k] = String(v); } }
  };

  const codexSet = new Set(['已知晴岚']);
  const tornNames = [];

  const weatherCatalog = [
    {
      uid: 101,
      name: '幻月流萤',
      tier: 'celestial',
      regionIds: ['augustium'],
      regions: ['augustium'],
      imageUrl: 'https://images.example.test/weather-moon.webp',
      content: '幻月流萤:\n  天象分类: 星穹\n  旅人手记: 月华如水，流萤漫天。\n  景象: 银蓝色的微光沿林冠缓缓垂落。\n  旅途钩子: 夜行旅人常借此辨认古道。'
    },
    {
      uid: 102,
      name: '已知晴岚',
      tier: 'region',
      regionIds: ['augustium'],
      regions: ['augustium'],
      content: '已知晴岚:\n  天象分类: 区域\n  景象: 晴空万里，山岚轻散。'
    }
  ];

  const phenoEntries = [
    {
      id: 'pheno_frost_bell',
      uid: 201,
      name: '霜钟夜鸣',
      volume: '自然',
      category: '中性',
      severity: 'moderate',
      regions: ['augustium'],
      travelerNoteLabel: '守夜人手记',
      travelerNote: '冰钟无风自鸣三声。',
      scene: '城墙冰凌共振出清越回音。',
      hook: '老兵说这是寒潮退却的信号。',
      body: '守夜人手记：冰钟无风自鸣三声。\n现象分类：中性\n现象烈度：中度\n景象：城墙冰凌共振出清越回音。\n叙事钩子：老兵说这是寒潮退却的信号。',
      active: true,
      eligible: true,
      baseWeight: 0.75,
      rule: {
        regions: ['augustium'],
        severity: 'moderate',
        slotGates: [{ slot: 'cold', stage: 'gradual' }]
      }
    },
    {
      id: 'pheno_hearth_warm',
      uid: 202,
      name: '炉火丰穰',
      volume: '人文社会',
      category: '良性',
      severity: 'light',
      regions: ['augustium'],
      body: '现象分类：良性\n现象烈度：轻度\n景象：街巷暖雾升腾。\n叙事钩子：酒馆麦酒半价。',
      active: true,
      eligible: true,
      baseWeight: 1.0,
      rule: {
        regions: ['augustium'],
        severity: 'light',
        slotGates: [{ slot: 'heat', stage: 'stable' }]
      }
    }
  ];

  const { parseCreatureEntries } = require('../src/creatures');
  const { computeCreaturePool } = require('../src/creaturePool');
  const creatureEntries = parseCreatureEntries([
    {
      uid: 301,
      comment: '[DLC][魔物] 发条巡林偶',
      content: '发条巡林偶:\n  生物分类: 魔造生物\n  生命层级: 第二层级\n  生态频度: 奇珍\n  体型: 中型\n  栖息地: 奥古斯丁\n  核心定义: 炼金齿轮驱动的自动巡林造物。'
    }
  ]);

  const { computeWorldWeather } = require('../src/engine');
  const snap = computeWorldWeather({
    timeStr: '复兴纪元488年-4月-12日-星期三-20:00',
    locationStr: '奥古斯丁·白曜城',
    catalogEntries: weatherCatalog
  });
  // Inject cand && !unl condition on currentRegion for 幻月流萤 to verify strict mask guard!
  snap.currentRegion = Object.assign({}, snap.currentRegion || { id: 'augustium', shortName: '奥古斯丁' }, {
    candidates: [
      { name: '幻月流萤', tier: 'celestial', probability: 0.28, probPct: 28, isHighProb: true },
      { name: '已知晴岚', tier: 'region', probability: 0.14, probPct: 14, isHighProb: false }
    ]
  });

  const creaturePool = computeCreaturePool(creatureEntries, snap, { enabled: true });
  const creatureState = {
    enabled: true,
    unlocked: {},
    entries: creatureEntries,
    rows: creaturePool.rows,
    poolSummary: creaturePool
  };

  const phenoObj = {
    slots: {
      heat: { id: 'heat', value: 38, trend: 'steady' },
      cold: { id: 'cold', value: 56, trend: 'rising' },
      drought: { id: 'drought', value: 20, trend: 'steady' },
      mana: { id: 'mana', value: 45, trend: 'steady' },
      imbalance: { id: 'imbalance', value: 15, trend: 'steady' }
    },
    entries: phenoEntries,
    active: phenoEntries,
    eligible: phenoEntries,
    picked: phenoEntries[1]
  };

  const buildCodexDto = () => ({
    unlocked: Object.fromEntries(Array.from(codexSet).map(k => [k, { count: 1 }]))
  });

  const ctrl = createMapUiController(host, {
    scriptVersion: '1.6.2',
    computeFallback: () => snap,
    getCatalog: () => ({ enabled: weatherCatalog }),
    getCodex: buildCodexDto,
    getCreatureState: () => creatureState,
    getPhenology: () => phenoObj,
    api: {
      store: {
        getSnapshot: () => snap,
        getPrefs: () => ({ pureChassis: false })
      },
      domains: {
        getCatalog: d => (d === 'weather' ? { enabled: weatherCatalog } : { enabled: [] }),
        getEvaluatedState: d => (d === 'creature' ? creatureState : phenoObj)
      },
      environment: {
          ...createTestEnvironmentApi(),
        getEffectiveGeo: () => require('../src/effectiveGeo').getEffectiveGeo(),
        getCurrentSnapshot: () => snap
      },
      codex: {
        getDomainCodex: d => (d === 'creature' ? { unlocked: {} } : buildCodexDto()),
        listUnlocked: () => Array.from(codexSet),
        unlock: term => { if (term) codexSet.add(term); },
        revoke: term => { if (term) codexSet.delete(term); }
      },
      memo: {
        loadMemoBook: () => ({ entries: {} }),
        saveMemoNote: name => { if (name) codexSet.add(name); },
        tearMemoPage: name => { tornNames.push(name); codexSet.delete(name); },
        applyMemoCodexSync: () => {},
        setMemoShare: () => {},
        getMemoShare: () => null,
        clearMemoShare: () => {}
      }
    }
  });

  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}\u{26A1}\u{26C4}\u{2708}-\u{2712}\u{2728}\u{2744}\u{23F0}-\u{23FF}\u{2B50}\u{FE0F}]/u;

  try {
    ctrl.UI.doc = doc;
    ctrl.UI.canvas = osdCanvas;
    ctrl.UI.snapshot = snap;
    ctrl.UI.codexModal = doc.createElement('div');
    ctrl.UI.codexModal.id = '__aw_codex_modal__';
    doc.body.appendChild(ctrl.UI.codexModal);

    // 1. Weather Codex: cand && !unl NEVER breaks mask, shows 本区触发概率 & 本区概率, supports per-section peek and single-entry reset only
    ctrl.openCodexForTerm('幻月流萤', 'weather');
    const modal = ctrl.UI.codexModal;
    assert.ok(!emojiRe.test(modal.innerHTML), 'Weather Codex DOM contains zero colorful Emoji characters');
    assert.strictEqual(modal.querySelector('[data-aw-weather-fragment-mode]'), null, 'Weather topbar has no redundant 告诉正文 / 偷偷看 mode buttons');
    assert.ok(modal.querySelector('.aw-codex-head').innerHTML.includes('已收录 1/2'), 'Weather header shows 已收录 1/2');
    assert.ok(modal.querySelector('[data-aw-weather-pool-summary="1"]').textContent.includes('本区触发概率') && modal.querySelector('[data-aw-weather-pool-summary="1"]').textContent.includes('随机池数量：2'), 'Weather left list header shows 本区触发概率 XX% · 随机池数量：2');
    const wListHtml = modal.querySelector('.aw-codex-list').innerHTML;
    assert.ok(wListHtml.includes('本区概率 28%') && !wListHtml.includes('可遇'), 'Weather directory item shows 本区概率 28% instead of 可遇');
    assert.ok(wListHtml.includes('??? · 未知星穹') && !wListHtml.includes('aw-codex-item--here'), 'Weather cand && !unl entry remains strictly masked in directory list without green highlight');
    let wReader = modal.querySelector('.aw-codex-reader');
    assert.ok(!wReader.innerHTML.includes('银蓝色的微光') && wReader.innerHTML.includes('data-aw-codex-fragment="scene"'), 'Weather cand && !unl entry remains masked in right detail with per-section fragment buttons');

    // Click single section fragment [data-aw-codex-fragment="scene"] -> default safe peek reveals ONLY scene!
    wReader.querySelector('[data-aw-codex-fragment="scene"]').onclick({ stopPropagation() {} });
    wReader = modal.querySelector('.aw-codex-reader');
    assert.ok(wReader.innerHTML.includes('银蓝色的微光') && !wReader.innerHTML.includes('月华如水，流萤漫天'), 'clicking single section fragment reveals only 景象 while keeping 旅人手记 masked');
    assert.strictEqual(codexSet.has('幻月流萤'), false, 'per-section peek never writes to persistent codex');

    // Entry-level story action is a reversible cue and must not mutate permanent codex state.
    modal.querySelector('[data-aw-codex-share-story="1"]').onclick({ stopPropagation() {} });
    modal.querySelector('[data-aw-creature-fragment-confirm="accept"]')?.onclick({ stopPropagation() {} });
    assert.strictEqual(codexSet.has('幻月流萤'), false, 'entry-level 告诉正文 never records entry into codex');
    assert.ok(!modal.querySelector('[data-aw-codex-peek-entry="1"]') || !modal.querySelector('.aw-codex-reader').innerHTML.includes('银蓝色的微光'), 'story action alone never permanently reveals weather entry');
    assert.strictEqual(modal.querySelector('[data-aw-weather-fragment-reset="all"]'), null, 'no bulk reset in weather codex');
    modal.querySelector('[data-aw-codex-fragment="scene"]').onclick({ stopPropagation() {} });
    assert.ok(modal.querySelector('.aw-codex-reader').innerHTML.includes('银蓝色的微光'), 'scene can still be peeked before resetting this entry');
    modal.querySelector('[data-aw-weather-fragment-reset="entry"]').onclick({ stopPropagation() {} });
    assert.ok(!modal.querySelector('.aw-codex-reader').innerHTML.includes('银蓝色的微光'), 'single-entry reset restores the scene mask');
    assert.deepStrictEqual([...codexSet], ['已知晴岚'], 'reset keeps the unrecorded entry locked and preserves other records');

    // 2. Phenology Codex: 已收录 x/总数, NO topbar fragment-mode buttons, 本区触发概率 & 本区概率 (zero 蓄压 in directory), per-section peek
    ctrl.UI.phenologyBrowseAll = false;
    ctrl.openCodexForTerm('pheno_frost_bell', 'phenology');
    assert.ok(!emojiRe.test(modal.innerHTML), 'Phenology Codex DOM contains zero colorful Emoji characters');
    assert.strictEqual(modal.querySelector('[data-aw-pheno-fragment-mode]'), null, 'Phenology topbar has no redundant 告诉正文 / 偷偷看 mode buttons');
    const pHeadHtml = modal.querySelector('.aw-codex-head').innerHTML;
    assert.ok(pHeadHtml.includes('已收录 1/2') && !pHeadHtml.includes('已探索'), 'Phenology header shows 已收录 1/2 without 已探索');
    const pListHtml = modal.querySelector('.aw-phenology-list').innerHTML;
    assert.ok(pListHtml.includes('本区触发概率') && pListHtml.includes('随机池数量：2'), 'Phenology left list header shows 本区触发概率 XX% · 随机池数量：2');
    assert.ok(pListHtml.includes('本区概率 ') && !pListHtml.includes('蓄压'), 'Phenology directory items show 本区概率 XX% and zero 蓄压 jargon');

    let pReader = modal.querySelector('.aw-phenology-reader');
    assert.ok(pReader.querySelector('[data-aw-codex-fragment="scene"]'), 'Phenology masked entry renders per-section clickable fragment blocks');
    pReader.querySelector('[data-aw-codex-fragment="scene"]').onclick({ stopPropagation() {} });
    pReader = modal.querySelector('.aw-phenology-reader');
    assert.ok(pReader.innerHTML.includes('城墙冰凌共振') && !pReader.innerHTML.includes('冰钟无风自鸣三声'), 'Phenology per-section peek reveals only 景象 while keeping 手记 masked');

    // 3. Creature Codex: NO topbar fragment-mode buttons, entry-level 偷偷看 & 记入图鉴 / 告诉正文, 生态频度 <select> dropdown & 魔造生物 category
    ctrl.openCodexForTerm(undefined, 'creature');
    assert.ok(!emojiRe.test(modal.innerHTML), 'Creature Codex DOM contains zero colorful Emoji characters');
    assert.strictEqual(modal.querySelector('[data-aw-creature-fragment-mode]'), null, 'Creature topbar has no redundant 告诉正文 / 偷偷看 mode buttons');
    let cReader = modal.querySelector('.aw-codex-reader');
    assert.strictEqual(cReader.querySelector('[data-aw-codex-peek-entry="1"]'), null, 'Creature masked entry removes top-bar 偷偷看 button');
    assert.ok(cReader.querySelector('[data-aw-codex-ask-story="1"]') && cReader.querySelector('[data-aw-creature-cue="1"]'), 'Creature masked entry keeps 问正文 and reversible 告诉正文 cue');
    assert.strictEqual(cReader.querySelector('[data-aw-codex-story-unlock="1"]'), null, 'Creature has no permanent story-unlock duplicate');
    const cFilterHtml = modal._awShell.filtersDiv.innerHTML;
    assert.ok(cFilterHtml.includes('生态频度 ▾') && cFilterHtml.includes('data-aw-creature-subtab="plant"'), 'Creature codex collapses rarity and exposes the plant subtab');
    assert.ok(cFilterHtml.includes('<option value="魔造">魔造</option>'), 'Creature codex category dropdown includes 魔造');
  } finally {
    if (ctrl && typeof ctrl.destroy === 'function') ctrl.destroy();
  }
});

runTest('plant probability frontend :: backend fractions use the unified 本区概率 label', 'no weight recomputation or channel jargon; materials never show random probability', () => {
  const { creatureResourceProbability, creatureResourceChannelBadge, creatureResourceBuildDirectoryItem } = require('../src/ui/units/creatureResourceUnit');
  const resource = { weight: .22, totalWeight: .3, probability: .2493, wildAppearChance: .34, poolShare: .7333, randomPoolEligible: true };
  const presentation = { probFrac: .2493, guaranteedHere: false, probabilityReason: 'wild_random', admission: { channel: 'plant_pool' }, rarityLabel: '奇珍', rarityLabelSource: 'weight' };
  assert.strictEqual(creatureResourceProbability(resource, presentation), .2493, 'presentation probability wins over misleading weight/totalWeight');
  assert.strictEqual(creatureResourceProbability(resource), .2493, 'resource row probability is the fallback');
  assert.strictEqual(creatureResourceProbability({ weight: 1, totalWeight: 2, probability: 0 }, { probFrac: 0 }), 0, 'zero stays zero');
  assert.strictEqual(creatureResourceProbability(resource, { probFrac: null }), null, 'null stays non-random');
  const plantEntry = { id: 'plant:test', name: '测试植物', subkind: 'plant', fields: {} };
  const item = creatureResourceBuildDirectoryItem({ kind: 'plant', entry: plantEntry, known: true, resource, presentation });
  assert.ok(item.badgeHtml.includes('本区概率 24.93%') && !item.badgeHtml.includes('野外随机显现'), 'directory shows only the unified real probability label');
  const guaranteed = creatureResourceChannelBadge(true, { ...presentation, probFrac: 1, guaranteedHere: true, probabilityReason: 'impact_guaranteed' }, resource, plantEntry);
  assert.strictEqual(guaranteed.label, '本区概率 100%', 'impact guaranteed keeps the unified backend probability label');
  assert.ok(!guaranteed.label.includes('伴生'), 'guaranteed channel jargon is removed');
  const zero = creatureResourceChannelBadge(true, { ...presentation, probFrac: 0, probabilityReason: 'wild_gate_closed' }, resource, plantEntry);
  assert.strictEqual(zero.label, '本区概率 0%', 'zero probability uses the same clean label');
  const pending = creatureResourceChannelBadge(true, { ...presentation, probFrac: null }, resource, plantEntry);
  assert.strictEqual(pending.label, '本区概率待演算', 'null probability uses the shared placeholder');
  const codexOnly = creatureResourceChannelBadge(true, { ...presentation, admission: { channel: 'codex_only' } }, resource, plantEntry);
  assert.strictEqual(codexOnly.label, '仅图鉴 · 不随机刷新');
  const material = creatureResourceChannelBadge(false, { probFrac: .9, guaranteedHere: true, probabilityReason: 'impact_guaranteed', admission: { channel: 'impact_only', poolEligible: false } }, { probability: .9 }, { id: 'material:test', name: '测试材料' });
  assert.strictEqual(material.label, '按需唤醒 · 天象伴生', 'material keeps on-demand wording');
  assert.ok(!material.label.includes('%'), 'material never shows random probability');
});

runTest('creature authoring rarity :: weight and inferred labels never backfill authored frequency', 'read-only preview preserves the original explicit numeric weight through narrative rebuild', () => {
  const { creatureAuthoringCreateDefaultForm, creatureAuthoringApplyEntryToDraft, creatureAuthoringBuildPayload } = require('../src/ui/studio/creatureAuthoringAdapter');
  for (const source of ['weight', 'inferred']) {
    let draft = creatureAuthoringCreateDefaultForm({});
    draft = creatureAuthoringApplyEntryToDraft({
      name: source === 'weight' ? '显痕兽' : '推导兽', body: `${source === 'weight' ? '显痕兽' : '推导兽'}:\n  生物分类: 自然魔物${source === 'weight' ? '\n  稀有权重: 0.08' : ''}`,
      rarityLabel: source === 'weight' ? '奇珍' : '偶见', rarityLabelSource: source,
      explicitRarityWeight: source === 'weight' ? .08 : null
    }, () => draft, { api: { authoring: createTestAuthoringApi() } });
    assert.strictEqual(draft.rarity, '', source + ' label must not populate the editable authored frequency');
    assert.strictEqual(draft.rarityLabelSource, source);
    assert.strictEqual(draft.rarityPreview, source === 'weight' ? '奇珍' : '常见');
    if (source === 'weight') assert.strictEqual(draft._explicitRarityWeight, .08, 'explicit weight retains its original numeric value');
    draft.fields['核心定义'] = '编辑后的定义。';
    const payload = creatureAuthoringBuildPayload(draft, false, { api: { authoring: createTestAuthoringApi() } });
    assert.ok(!payload.content.includes('生态频度:'), source + ' save must not fabricate an authored frequency');
    if (source === 'weight') assert.ok(payload.content.includes('稀有权重: 0.08'), 'save preserves explicit 0.08 instead of replacing it with a tier base');
  }
  let authored = creatureAuthoringCreateDefaultForm({});
  authored = creatureAuthoringApplyEntryToDraft({ name: '作者兽', body: '作者兽:\n  生物分类: 自然魔物\n  生态频率: 传说\n  稀有权重: 0.07', rarityLabel: '传说', rarityLabelSource: 'authored', explicitRarityWeight: .07 }, () => authored, { api: { authoring: createTestAuthoringApi() } });
  assert.strictEqual(authored.rarity, '传说', 'authored label still backfills normally');
  const payload = creatureAuthoringBuildPayload(authored, false, { api: { authoring: createTestAuthoringApi() } });
  assert.ok(/生态频[度率]: 传说/.test(payload.content) && payload.content.includes('稀有权重: 0.07'));
});

runTest('W3 frontend :: reversible cue queue never mutates discovery or memo, ask fills host input', 'real prepare/ack contract and anti-spoiler input directive', () => {
  const { toggleCodexCue, isCodexCueActive, askCodexInStory, CODEX_STORY_DIRECTIVE } = require('../src/ui/host/overlayManager');
  const rows = [];
  const entry = { id: 'material:real-id', name: '沙之魔晶', domain: 'material', role: 'entry' };
  const api = { domains: { getCatalog: () => ({ all: [entry] }) }, injection: {
    getNextTurnCues: () => rows.filter(row => row.status !== 'consumed'),
    queueNextTurnCue: cue => { if (!rows.some(row => row.key === cue.entryId && row.status !== 'consumed')) rows.push({ ...cue, key: cue.entryId, status: 'queued' }); return { ok: true, changed: true }; },
    prepareNextTurnCues: () => rows.filter(row => row.status !== 'consumed').map(row => ({ ...row, status: 'prepared', deliveryId: `delivery:${row.entryId}` })),
    ackNextTurnCues: ids => { rows.forEach(row => { if (ids.includes(`delivery:${row.entryId}`)) row.status = 'consumed'; }); return {}; }
  }, memo: { saveMemoNote: () => { throw Error('memo must not be written'); } } };
  const opts = { api, getPureChassisMode: () => false };
  const UI = { weatherManualUnlocked: { 沙之魔晶: { firstAt: 'manual' } }, msgId: 7 };
  const before = JSON.stringify(UI);
  assert.strictEqual(toggleCodexCue(UI, opts, 'material', entry.id, undefined, entry), true);
  assert.strictEqual(isCodexCueActive(opts, 'material', entry.id), true);
  assert.strictEqual(JSON.stringify(UI), before, 'queue action leaves permanent UI discovery untouched');
  assert.strictEqual(toggleCodexCue(UI, opts, 'material', entry.id), false);
  assert.strictEqual(isCodexCueActive(opts, 'material', entry.id), false);
  assert.strictEqual(rows[0].status, 'consumed', 'revoke is persisted through real prepare/ack contract');
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} }, Event: class { constructor(type, opts) { this.type = type; Object.assign(this, opts); } initEvent(type) { this.type = type; } } };
  const input = doc.createElement('textarea'); input.id = 'send_textarea'; input.value = '玩家正在撰写的长段正文'; doc.body.appendChild(input);
  UI.doc = doc;
  assert.strictEqual(askCodexInStory(UI, opts, { domain: 'material', entry, name: entry.name }), true);
  assert.strictEqual(input.value, '玩家正在撰写的长段正文', 'askCodexInStory silently queues without overwriting #send_textarea');
  const activeCues = api.injection.getNextTurnCues();
  assert.ok(activeCues.some(row => row.question && row.question.includes(entry.name) && row.directive === CODEX_STORY_DIRECTIVE));
  assert.ok(CODEX_STORY_DIRECTIVE.includes('严禁因为玩家直接打听就把设定或未解锁情报全盘倒出'));
});

runTest('W3 frontend :: same-entry reader refresh preserves scroll, entry switch resets, icons are monochrome', 'Bug 2 regression and complete SVG icon coverage', () => {
  const { mountWorkbenchSplitPanes } = require('../src/ui/units/directoryTreeUnit');
  const { renderUiIcon, UI_ICON_PATHS } = require('../src/icons');
  const doc = createMockDocument();
  const shell = { bodyDiv: doc.createElement('div') };
  shell.bodyDiv.cloneNode = () => doc.createElement('div');
  const ctx = { UI: { doc } };
  const spec = { entryKey: 'a', readerHtml: '<p>long entry</p>', dirCfg: { items: [{ id: 'a', title: 'A', active: true }, { id: 'b', title: 'B', active: false }] } };
  let pane = mountWorkbenchSplitPanes(shell, ctx, spec);
  const listNode = pane.listEl;
  const firstItemNode = listNode.querySelector('[data-aw-dir-pick="a"]');
  pane.readerEl.scrollTop = 240;
  pane = mountWorkbenchSplitPanes(shell, ctx, spec);
  assert.strictEqual(pane.readerEl.scrollTop, 240);
  assert.strictEqual(pane.readerEl._awLastReaderHtml, spec.readerHtml);
  pane = mountWorkbenchSplitPanes(shell, ctx, {
    ...spec,
    entryKey: 'b',
    readerHtml: '<p>other</p>',
    dirCfg: { items: [{ id: 'a', title: 'A', active: false }, { id: 'b', title: 'B', active: true }] }
  });
  assert.strictEqual(pane.listEl, listNode, 'entry switch keeps the directory list node');
  assert.strictEqual(pane.listEl.querySelector('[data-aw-dir-pick="a"]'), firstItemNode, 'entry switch keeps directory item nodes');
  assert.strictEqual(firstItemNode.getAttribute('aria-pressed'), 'false');
  assert.strictEqual(pane.listEl.querySelector('[data-aw-dir-pick="b"]').getAttribute('aria-current'), 'true');
  assert.strictEqual(pane.readerEl.scrollTop, 0);
  for (const key of ['flora_leaf', 'pheno_wave', 'plant_sprout', 'material_crystal', 'occult_sigil', 'freq_sliders', 'tell_story', 'peek_eye', 'peek_eye_off', 'pin', 'castle', 'anchor', 'forest', 'peak', 'arcane_orb', 'crossed_swords', 'camp']) {
    assert.ok(UI_ICON_PATHS[key], `missing icon ${key}`);
    assert.ok(renderUiIcon(key).includes('stroke="currentColor"'));
  }
});

runTest('W3 frontend :: two-step theme-colored hero is persisted and replayable', '2.0.0 non-red two-stage opening', () => {
  const { ensureWorkbenchShell, renderCodexHero } = require('../src/ui/units/splitShellUnit');
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  const ctx = { UI: { doc, codexModal: modal }, opts: {} };
  ensureWorkbenchShell(modal, ctx);
  let hero = modal.querySelector('[data-aw-codex-hero]');
  assert.ok(hero && hero.textContent.includes('阿斯塔利亚世界'));
  assert.ok(hero && hero.textContent.includes('项目创作者') && hero.textContent.includes('蛋黄鸟派'));
  assert.ok(!/#8b3a2b|red|crimson/i.test(hero.style.cssText + hero.innerHTML));
  hero.querySelector('[data-aw-codex-hero-next]').onclick({ stopPropagation() {} });
  hero = modal.querySelector('[data-aw-codex-hero]');
  assert.ok(hero.textContent.includes('致谢帮助者') && hero.textContent.includes('fiona') && hero.textContent.includes('hkg3') && hero.textContent.includes('大白兔泡芙'));
  hero.querySelector('[data-aw-codex-hero-next]').onclick({ stopPropagation() {} });
  assert.strictEqual(modal.querySelector('[data-aw-codex-hero]'), null);
  assert.strictEqual(ctx.UI.codexHeroSeen, true);
  renderCodexHero(modal, ctx, true);
  assert.ok(modal.querySelector('[data-aw-codex-hero]'));
});

runTest('W3 step-5b :: hero motion contract is complete and red-theme variables are absent', 'six keyframes, staggered stages, reduced-motion fallback, soft theme tokens', () => {
  const fs = require('fs');
  const path = require('path');
  const css = fs.readFileSync(path.join(__dirname, '../src/ui/styles/codexStyles.js'), 'utf8');
  const heroCss = css.slice(css.indexOf('@keyframes awHeroBackdropIn'));
  for (const name of ['awHeroBackdropIn', 'awHeroItemRise', 'awHeroRuleDraw', 'awHeroStageOut', 'awHeroStageIn', 'awHeroCurtainExit']) {
    assert.ok(heroCss.includes(`@keyframes ${name}`), `missing ${name}`);
  }
  assert.ok(heroCss.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(heroCss.includes('.aw-hero-stage--initial .aw-hero-title'));
  assert.ok(heroCss.includes('.aw-codex-hero--exit'));
  assert.ok(!heroCss.includes('--theme-primary-bg') && !heroCss.includes('--theme-text-main'));
  assert.ok(!/#8b3a2b|red|crimson/i.test(heroCss));
});

runTest('W3 step-5b :: settings remove the phenology placeholder and material empty state is safe', 'no 现象现象 / 不可关闭 row; empty material catalog and empty filter render without null dereference', () => {
  const fs = require('fs');
  const path = require('path');
  const settings = fs.readFileSync(path.join(__dirname, '../src/ui/pages/masterControlCodexPage.js'), 'utf8');
  assert.ok(!settings.includes('现象现象') && !settings.includes('moduleState.phenomenon'));
  assert.ok(settings.includes('data-aw-domain-toggle-group="1"') && settings.includes("['material', '材料'"));

  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createMaterialCodexPage } = require('../src/ui/pages/materialCodexPage');
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div'); doc.body.appendChild(modal);
  const api = {
    domains: { getCatalog: () => ({ all: [{ id: 'material:test', name: '测试材料', role: 'entry', fields: {} }], enabled: [{ id: 'material:test', name: '测试材料', role: 'entry', fields: {} }] }), getEvaluatedState: () => ({ materials: [], rows: [] }) },
    codex: { getDomainCodex: () => ({ seen: [], unlocked: {} }) },
    injection: { getNextTurnCues: () => [] }
  };
  const UI = { doc, codexModal: modal, codexTheme: 'journal' };
  const ctx = { UI, opts: { api }, renderCodexModal: () => {} };
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createMaterialCodexPage(ctx);
  const state = page.initialState();
  page.render(ctx, shell, state, { domainChanged: true });
  state.search = 'material:test';
  page.render(ctx, shell, state, { domainChanged: true });
  assert.ok(shell.bodyDiv.innerHTML.includes('data-aw-material-pick="material:test"'));
  state.search = '不存在的材料'; state.filterValues.status = 'seen';
  page.render(ctx, shell, state, { domainChanged: true });
  assert.ok(shell.bodyDiv.innerHTML.includes('当前筛选条件下暂无匹配材料。'));
});

runTest('R4 P2-D shell teardown :: direct destroy clears modal shell and rebuilds listeners', 'production ensureWorkbenchShell → destroyWorkbenchShell → ensureWorkbenchShell creates a fresh live shell', () => {
  const { ensureWorkbenchShell, destroyWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem() {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const UI = { doc, codexModal: modal, codexTheme: 'journal' };
  const ctx = { UI, opts: { api: { domains: { getCatalog: () => ({ all: [], enabled: [] }), getEvaluatedState: () => ({ entries: [], rows: [] }) }, codex: { getDomainCodex: () => ({ seen: [], unlocked: {} }) }, injection: { getNextTurnCues: () => [] } } }, renderCodexModal() {} };
  const first = ensureWorkbenchShell(modal, ctx);
  assert.strictEqual(modal._awShell, first);
  const firstKeydowns = (doc._listeners.keydown || []).length;
  assert.ok(firstKeydowns >= 1, 'first shell binds the document keydown listener');
  destroyWorkbenchShell(first);
  assert.strictEqual(modal._awShell, null, 'direct shell destroy clears the modal reference');
  assert.strictEqual((doc._listeners.keydown || []).length, firstKeydowns - 1, 'direct shell destroy removes the old keydown listener');
  const second = ensureWorkbenchShell(modal, ctx);
  assert.notStrictEqual(second, first, 'same modal receives a fresh shell instance');
  assert.strictEqual(modal._awShell, second);
  assert.strictEqual((doc._listeners.keydown || []).length, firstKeydowns, 'rebuilt shell restores exactly one keydown listener');
  destroyWorkbenchShell(second);
});

runTest('W3 step-5b :: weather name-only IDs resolve and timestamp entities decode safely', '海天回流 ask/tell fallback plus escStamp XSS-safe entity normalization', () => {
  const { isCodexCueActive, askCodexInStory } = require('../src/ui/host/overlayManager');
  const { escStamp } = require('../src/ui/host/domUtils');
  const rows = [];
  const entry = { name: '海天回流', w3Id: 'weather:haitian' };
  const api = { domains: { getCatalog: () => ({ all: [entry] }) }, injection: {
    getNextTurnCues: () => rows,
    queueNextTurnCue: cue => { rows.push(cue); return { ok: true }; }
  } };
  const opts = { api, getPureChassisMode: () => false };
  assert.strictEqual(isCodexCueActive(opts, 'weather', '海天回流'), false);
  assert.strictEqual(require('../src/ui/host/overlayManager').unlockAndShareCodexEntry({ msgId: 1 }, opts, { domain: 'weather', entry, name: entry.name }), true);
  assert.strictEqual(rows[0].entryId, 'weather:haitian');
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} }, Event: class { constructor(type, opts) { this.type = type; Object.assign(this, opts); } initEvent(type) { this.type = type; } } };
  const input = doc.createElement('textarea'); input.id = 'send_textarea'; input.value = '玩家已有输入'; doc.body.appendChild(input);
  assert.strictEqual(askCodexInStory({ doc, msgId: 1 }, opts, { domain: 'weather', entry, name: entry.name }), true);
  assert.strictEqual(input.value, '玩家已有输入', 'askCodexInStory preserves #send_textarea');
  assert.ok(rows.some(r => r.question && r.question.includes('海天回流')));
  assert.strictEqual(escStamp('复兴纪元488年11月15日 &#91;午&#93;'), '复兴纪元488年11月15日 [午]');
  assert.strictEqual(escStamp('&amp;#91;午&amp;#93;'), '[午]');
  assert.strictEqual(escStamp('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
});

runTest('W3 step-5b :: manual record is reversible and independent from next-turn cues', 'manual revoke clears discovery overlays but never acknowledges or mutates queued story cues', () => {
  const { revokeCodexManualEntries } = require('../src/ui/host/overlayManager');
  const UI = { weatherManualUnlocked: { 海天回流: { firstAt: '手动补录' } }, weatherManualLights: {}, weatherPeekFields: new Set() };
  const cue = { domain: 'weather', entryId: 'weather:haitian', status: 'queued' };
  let acked = 0;
  const opts = { api: { injection: { ackNextTurnCues: () => { acked += 1; } }, memo: {} } };
  revokeCodexManualEntries(UI, opts, 'weather', '海天回流');
  assert.ok(!UI.weatherManualUnlocked['海天回流']);
  assert.strictEqual(cue.status, 'queued');
  assert.strictEqual(acked, 0);
  const fs = require('fs'); const path = require('path');
  const weather = fs.readFileSync(path.join(__dirname, '../src/ui/pages/weatherCodexAdapter.js'), 'utf8');
  const creature = fs.readFileSync(path.join(__dirname, '../src/ui/pages/creatureCodexPage.js'), 'utf8');
  assert.ok(weather.includes('data-aw-weather-manual-record') && weather.includes('手动补录图鉴') && weather.includes('撤回手动补录'));
  assert.ok(creature.includes('data-aw-creature-manual-record') && creature.includes("op: 'batchFeed'"));
});

runTest('W3 step-5b :: map resource shortcuts select plants and remain available off-location', 'plant jump sets subkind and non-current cards retain explanatory shortcuts', () => {
  const fs = require('fs'); const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '../src/ui/map/mapHudPanels.js'), 'utf8');
  assert.ok(src.includes("UI.creatureCodex.subkind = 'plant'"));
  assert.ok(src.includes('物产评估仅对当前所在地点实时计算'));
  assert.ok(src.includes('data-aw-resource-domain="creature"') && src.includes('data-aw-resource-domain="material"'));
});


runTest('W3 step-6b :: host preferences', 'phenology browse-all defaults off and codex book position persists', () => {
  const { PREFS_KEY, createInitialUiState, loadUiPrefs, saveUiPrefs } = require('../src/ui/host/domUtils');
  const state = createInitialUiState();
  assert.strictEqual(state.phenologyBrowseAll, false);
  assert.deepStrictEqual(state.codexBookPos, { xRatio: null, yRatio: 0.72, side: 'right', docked: false });
  const store = { [PREFS_KEY]: JSON.stringify({ codexBookPos: { xRatio: 0.25, yRatio: 0.42, side: 'left', docked: false } }) };
  const host = { localStorage: { getItem: key => store[key] || null, setItem: (key, value) => { store[key] = String(value); } } };
  const loaded = createInitialUiState();
  loadUiPrefs(host, loaded, {});
  assert.deepStrictEqual(loaded.codexBookPos, { xRatio: 0.25, yRatio: 0.42, side: 'left', docked: false });
  saveUiPrefs(host, loaded, {});
  assert.deepStrictEqual(JSON.parse(store[PREFS_KEY]).codexBookPos, { xRatio: 0.25, yRatio: 0.42, side: 'left', docked: false });
});

runTest('W3 step-6b :: cross-window host bridge', 'resolves tavern top document, writes its input, and detects collapsed map viewport', () => {
  const { resolveTavernHostDoc, findTavernChatInput, writeTavernChatInput, isMapViewportVisible } = require('../src/ui/host/docBridge');
  const events = [];
  const input = {
    value: '', ownerDocument: null, tagName: 'TEXTAREA', focused: false,
    focus() { this.focused = true; },
    setSelectionRange() {},
    dispatchEvent(event) { events.push(event.type); return true; }
  };
  const topDoc = { querySelector: selector => selector === '#send_textarea' ? input : null, getElementById: () => null, body: {}, defaultView: null };
  input.ownerDocument = topDoc;
  class FakeEvent { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } }
  const topWin = { document: topDoc, frames: [], addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 900, Event: FakeEvent, InputEvent: FakeEvent };
  topDoc.defaultView = topWin; topWin.top = topWin; topWin.parent = topWin;
  const mapWin = { document: {}, frames: [], top: topWin, parent: topWin };
  assert.strictEqual(resolveTavernHostDoc(mapWin, mapWin.document), topDoc);
  const found = findTavernChatInput(topWin);
  assert.strictEqual(found.doc, topDoc);
  assert.strictEqual(found.input, input);
  assert.strictEqual(writeTavernChatInput(input, '测试线索'), true);
  assert.strictEqual(input.value, '测试线索');
  assert.strictEqual(input.focused, true);
  assert.deepStrictEqual(events, ['input', 'change']);
  const frameElement = { ownerDocument: { defaultView: {} }, getBoundingClientRect: () => ({ width: 800, height: 600, top: 0, left: 0, bottom: 600, right: 800 }) };
  const mapDoc = { defaultView: { frameElement } };
  assert.strictEqual(isMapViewportVisible(topWin, { modMapView: true, canvas: { isConnected: true, getBoundingClientRect: () => ({ width: 700, height: 500 }) }, doc: mapDoc }), true);
  frameElement.getBoundingClientRect = () => ({ width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0 });
  assert.strictEqual(isMapViewportVisible(topWin, { modMapView: true, canvas: { isConnected: true, getBoundingClientRect: () => ({ width: 700, height: 500 }) }, doc: mapDoc }), false);
});

runTest('W3 step-2.5 :: codex standalone host', 'cross-window codex modal permanently stays in the top document regardless of map viewport', () => {
  const { ensureCodexModalHost } = require('../src/ui/host/docBridge');
  const mapDoc = createMockDocument();
  const topDoc = createMockDocument();
  const chat = topDoc.createElement('div'); chat.id = 'chat'; topDoc.body.appendChild(chat);
  const frameElement = { ownerDocument: topDoc, getBoundingClientRect: () => ({ width: 0, height: 0, top: 2400, bottom: 2400, left: 0, right: 0 }) };
  const mapWin = { document: mapDoc, frameElement, top: null, parent: null, frames: [] };
  const topWin = { document: topDoc, frames: [], addEventListener() {}, removeEventListener() {} };
  mapWin.top = topWin; mapWin.parent = topWin; topWin.top = topWin; topWin.parent = topWin;
  mapDoc.defaultView = mapWin; topDoc.defaultView = topWin;
  const anchor = mapDoc.createElement('div');
  const canvas = mapDoc.createElement('div');
  canvas.getBoundingClientRect = () => ({ width: 700, height: 500, top: 0, bottom: 500, left: 0, right: 700 });
  anchor.appendChild(canvas); mapDoc.body.appendChild(anchor);
  const UI = { doc: mapDoc, canvas, modMapView: true, codexOpen: true, snapshot: {} };
  let styles = 0;
  const helpers = { ensureStyles: doc => { if (doc === topDoc) styles += 1; }, refreshSnapshot: () => {} };
  const first = ensureCodexModalHost(mapWin, UI, helpers);
  assert.strictEqual(first.ownerDocument, topDoc);
  assert.strictEqual(first.parentElement, topDoc.body);
  assert.strictEqual(first.getAttribute('data-aw-top-portal'), '1');
  frameElement.getBoundingClientRect = () => ({ width: 800, height: 600, top: 80, bottom: 680, left: 0, right: 800 });
  const second = ensureCodexModalHost(mapWin, UI, helpers);
  assert.strictEqual(second, first);
  assert.strictEqual(second.ownerDocument, topDoc);
  assert.strictEqual(second.parentElement, topDoc.body);
  assert.strictEqual(second.getAttribute('data-aw-top-portal'), '1');
  assert.strictEqual(styles, 2);
});

runTest('W3 step-6b :: floating book lifecycle', 'mounts one top-document book, deduplicates hot reload, and removes every node on destroy', () => {
  const doc = createMockDocument();
  doc.head = doc.body;
  const chat = doc.createElement('div'); chat.id = 'chat'; doc.body.appendChild(chat);
  const win = { document: doc, frames: [], innerWidth: 1280, innerHeight: 900, addEventListener() {}, removeEventListener() {} };
  doc.defaultView = win; win.top = win; win.parent = win;
  const registry = createHudAppletRegistry();
  const ctx = { host: win, UI: { doc, modCodexFloatingBall: true, codexBookPos: null }, renderCodexModal() {} };
  registry.syncHostCodexShortcuts(ctx);
  const first = doc.getElementById('__aw_codex_floating_book__');
  assert.ok(first && first.parentElement === doc.body);
  registry.syncHostCodexShortcuts(ctx);
  assert.strictEqual(doc.getElementById('__aw_codex_floating_book__'), first);
  assert.strictEqual(doc.querySelectorAll('#__aw_codex_floating_book__').length, 1);
  const reloaded = createHudAppletRegistry();
  reloaded.syncHostCodexShortcuts(ctx);
  const second = doc.getElementById('__aw_codex_floating_book__');
  assert.ok(second && second !== first);
  assert.strictEqual(doc.querySelectorAll('#__aw_codex_floating_book__').length, 1);
  reloaded.destroyShortcuts(ctx);
  assert.strictEqual(doc.getElementById('__aw_codex_floating_book__'), null);
  assert.strictEqual(doc.getElementById('__aw_codex_floating_book_css__'), null);
});

runTest('W3 step-6b :: weather global fixed state', 'blue-moon global weather shows 100% in directory badge, pool banner, and survives current-region filtering', () => {
  const { createWeatherCodexPage } = require('../src/ui/pages/weatherCodexPage');
  const doc = createMockDocument();
  const entry = { id: 'weather:mana-tide', w3Id: '魔力涨潮', name: '魔力涨潮', enabled: true, tier: 'mana', content: '魔力天象-魔力涨潮:\n  常见地带: 全大陆\n  景象: 青月满月带来全境魔力潮汐。' };
  const UI = {
    doc, codexModal: doc.createElement('div'), codexSearch: '', codexFilterTier: 'all', codexFilterStatus: 'all', weatherCodexBrowseAll: false,
    snapshot: { chatId: 'global-weather', globalPhenomena: [{ name: '魔力涨潮' }], currentRegion: { id: 'test', candidates: [] }, location: { regionId: 'test', sanctuary: false } }
  };
  const api = {
    domains: { getCatalog: () => ({ enabled: [entry] }) },
    codex: {
      getDomainCodex: () => ({ unlocked: {} }),
      getEntryPresentation: () => ({ scheduleKind: 'fixed_cycle', activeHere: true, admission: { poolEligible: true } })
    },
    pool: { listDomainPolicies: () => ({ downIds: [], mutedIds: [] }), getChasePins: () => ({ items: [] }) },
    injection: { getNextTurnCues: () => [] }
  };
  const page = createWeatherCodexPage({ UI, opts: { api } });
  const shell = { searchInp: doc.createElement('input'), filtersDiv: doc.createElement('div'), headDiv: doc.createElement('div'), bodyDiv: doc.createElement('div') };
  page.render({ UI, opts: { api } }, shell, { search: '', selectedId: '魔力涨潮' });
  const html = shell.bodyDiv.innerHTML;
  assert.match(html, /全域生效 100%/);
  assert.match(html, /全域固定生效 100%（魔力涨潮）/);
  assert.ok(html.indexOf('魔力涨潮') < html.length, 'global entry remains selectable');
});

runTest('W3 step-6b :: map five-slot HUD', 'renders all five pressure slots with 现象 prefixes and wraps the banner', () => {
  const fs = require('fs'); const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '../src/ui/map/mapVeilAndFx.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../src/ui/styles/mapHudStyles.js'), 'utf8');
  assert.ok(!src.includes('.slice(0, 3)'), 'five-slot HUD must not truncate the list');
  assert.ok(src.includes('现象 ·') && src.includes('生态失衡'));
  assert.ok(css.includes('.aw-pheno-strip-banner') && css.includes('flex-wrap: wrap'));
});

runTest('W3 unification gate :: all 5 codex domains enforce identical 7-slot detail card topology', 'head -> chips -> body -> hook(:last-child) across weather, phenology, monster, plant, and material', () => {
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createWeatherCodexPage } = require('../src/ui/pages/weatherCodexPage');
  const { createPhenologyCodexPage } = require('../src/ui/pages/phenologyCodexPage');
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
const { createMaterialCodexPage } = require('../src/ui/pages/materialCodexPage');
  const { w3ReadEntity } = require('../src/loreScanner');

  const plantRaw = {
    uid: 701,
    comment: '[DLC][植物][祝圣麦穗]',
    content: [
      '背后的故事: 神殿秋收时最先献上的金色麦穗。',
      '植物-祝圣麦穗:',
      '  植物分类: 超凡农作物-祝圣谷物',
      '  品质与层级: 优良（对应第二层级）',
      '  出现大区: 奥古斯提姆帝国',
      '  出现子区: 帝国腹地',
      '  出现城市/区域: 无',
      '  出现地貌: 平原与农田',
      '  时令: 秋',
      '  核心定义: 沐浴温和祝圣魔力的作物。',
      '  外观特征: 麦芒泛着柔和金辉。',
      '  性质与神秘学定性: 温和滋养（太阳星曜）。',
      '  获取与生长环境: 秋季成熟期收割。',
      '  特性与用途:',
      '    甘醇烘焙与酿造: 可制成恢复体力的圣饼与麦酒。',
      '    温和滋养: 长期食用舒缓疲惫。'
    ].join('\n')
  };
  const materialRaw = {
    uid: 801,
    comment: '[DLC][材料][凝光魔晶]',
    content: [
      '背后的故事: 矿工在晶脉深处偶然撬出的澄澈矿石。',
      '材料-凝光魔晶:',
      '  材料分类: 超凡矿物-天然属性魔晶',
      '  品质与层级: 精良（对应第三层级）',
      '  出现大区: 诺斯加德',
      '  出现子区: 凛冬海岸',
      '  出现城市/区域: 无',
      '  出现地貌: 山脉与矿洞',
      '  核心定义: 富含高纯度以太的天然结晶体。',
      '  外观特征: 琥珀金色半透明六棱魔晶。',
      '  性质与神秘学定性: 稳定导魔。',
      '  获取与保存方式: 矿脉镐采后密封保存。',
      '  特性与用途:',
      '    法杖镶嵌: 作为中阶施法媒介。',
      '    炼金触媒: 调和元素药剂。'
    ].join('\n')
  };
  const plantEntry = w3ReadEntity(plantRaw);
  const materialEntry = w3ReadEntity(materialRaw);
  const weatherEntry = {
    id: 'weather:aurora',
    w3Id: '极光帷幕',
    name: '极光帷幕',
    enabled: true,
    tier: 'celestial',
    regionIds: ['nosgard'],
    months: [10, 11, 12],
    summary: '极北夜空垂落的翠紫光幕。',
    content: '旅人手记：冰原夜行者的引路灯。\n星穹天象-极光帷幕：\n  景象：夜空垂下流动的极光。\n  叙事钩子：观星者在此驻足。'
  };
  const phenoEntry = {
    id: 'phenology:frost-bell',
    name: '霜钟自鸣',
    domain: 'phenology',
    enabled: true,
    valence: 'omen',
    severityLabel: '中度',
    summary: '寒潮将至时城钟无风自鸣。',
    body: '旅人手记：听见第三声钟响便该封门。\n现象归卷：天时卷\n景象：冰凌挂满钟楼，寒音回荡。\n旅途钩子：守夜人点燃火盆。'
  };
  const monsterEntry = {
    codexId: 'creature:frost-wolf',
    id: 'creature:frost-wolf',
    name: '霜脊冬狼',
    subdomain: 'monster',
    category: '自然',
    classification: '自然魔物-冰原狼种',
    lifeLevel: { min: 2, max: 3 },
    lifeLevels: [2, 3],
    rarityLabel: '常见',
    geography: { regionIds: ['nosgard'] },
    fragments: [
      { key: 'definition', label: '核心定义', group: 'field', name: '', text: '游荡在冰原成群狩猎的魔狼。' },
      { key: 'ability_0', label: '能力', group: 'ability', name: '霜息撕咬', text: '牙锋附带冻伤寒气。' }
    ]
  };

  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const UI = {
    doc,
    codexModal: modal,
    codexTheme: 'journal',
    codexSearch: '',
    codexFilterTier: 'all',
    codexFilterStatus: 'all',
    codexBrowseAll: false,
    phenologyBrowseAll: false,
    weatherPeekFields: new Set(),
    phenologyPeekFields: new Set(),
    plantPeekFields: new Set(),
    materialPeekFields: new Set(),
    creatureCodex: {
      subkind: 'monster', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 1, peekEntry: '', peekFields: new Set()
    },
    snapshot: {
      chatId: 'gate-chat',
      globalPhenomena: [],
      currentRegion: { id: 'nosgard', name: '诺斯加德', candidates: [{ name: '极光帷幕', prob: 18 }] },
      location: { regionId: 'nosgard', sanctuary: false }
    }
  };
  const api = {
    domains: {
      getCatalog: dom => {
        if (dom === 'weather') return { enabled: [weatherEntry], all: [weatherEntry] };
        if (dom === 'phenology') return { enabled: [phenoEntry], all: [phenoEntry] };
        if (dom === 'creature') return { all: [monsterEntry, plantEntry], plants: [plantEntry] };
        if (dom === 'material') return { all: [materialEntry], enabled: [materialEntry], plants: [plantEntry] };
        return { all: [] };
      },
      getEvaluatedState: dom => {
        if (dom === 'creature') {
          return {
            enabled: true,
            entries: [monsterEntry],
            plants: [plantEntry],
            rows: [{
              entry: monsterEntry, probability: 0.12, weight: 1, totalWeight: 1, poolGatePct: 34, passCount: 1,
              axes: { safety: { current: 50, min: 0, max: 100, ok: true }, mana: { current: 50, min: 0, max: 100, ok: true }, intensity: { current: 50, min: 0, max: 100, ok: true } },
              gates: [], environment: { regionName: '诺斯加德' }, tips: []
            }],
            unlocked: {},
            fragmentLights: {},
            poolSummary: { poolGateMode: 'wild', poolGatePct: 34, passCount: 1 }
          };
        }
        if (dom === 'material') return { materials: [], plants: [], rows: [] };
        if (dom === 'phenology') return { entries: [phenoEntry], rows: [], unlocked: {} };
        return {};
      }
    },
    codex: {
      getDomainCodex: () => ({ unlocked: {}, seen: [], fragmentLights: {} }),
      dispatchJournalAction: () => {}
    },
    pool: {
      listDomainPolicies: () => ({ downIds: [], mutedIds: [] }),
      getChasePins: () => ({ items: [] }),
      getItemPolicy: () => ({ mode: 'normal', muted: false }),
      setItemMode: () => {},
      toggleItemMuted: () => {}
    },
    injection: { getNextTurnCues: () => [] },
    store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }) }
  };

  const ctx = { UI, opts: { api }, renderCodexModal: () => {} };
  const shell = ensureWorkbenchShell(modal, ctx);

  const weatherPage = createWeatherCodexPage(ctx);
  const phenoPage = createPhenologyCodexPage(ctx);
  const creaturePage = createCreatureCodexPage(ctx);
  const materialPage = createMaterialCodexPage(ctx);

  const cases = [
    ['weather', () => weatherPage.render(ctx, shell, { search: '', selectedId: '极光帷幕' }, { domainChanged: true })],
    ['phenology', () => phenoPage.render(ctx, shell, phenoPage.initialState(), { domainChanged: true })],
    ['creature-monster', () => { UI.creatureCodex.subkind = 'monster'; UI.creatureCodex.selected = ''; creaturePage.render(ctx, shell, {}, { domainChanged: true }); }],
    ['creature-plant', () => { UI.creatureCodex.subkind = 'plant'; UI.creatureCodex.selected = ''; creaturePage.render(ctx, shell, {}, { domainChanged: true }); }],
    ['material', () => materialPage.render(ctx, shell, materialPage.initialState(), { domainChanged: true })]
  ];

  for (const [label, renderFn] of cases) {
    renderFn();
    const reader = shell.bodyDiv.querySelector('.aw-codex-reader');
    assert.ok(reader, `[${label}] mounts .aw-codex-reader`);
    const card = reader.querySelector('[data-aw-codex-detail-card="1"]');
    assert.ok(card, `[${label}] renders unified [data-aw-codex-detail-card="1"]`);

    const headEl = card.querySelector('[data-aw-detail-slot="head"]');
    const chipsEl = card.querySelector('[data-aw-detail-slot="chips"]');
    const bodyEl = card.querySelector('[data-aw-detail-slot="body"]');
    const hookEl = card.querySelector('[data-aw-detail-slot="hook"]');
    assert.ok(headEl && chipsEl && bodyEl && hookEl, `[${label}] contains head, chips, body, and hook slots`);

    assert.strictEqual(headEl.querySelector('[data-aw-codex-peek-entry]'), null, `[${label}] head must not contain peek button`);
    assert.strictEqual(headEl.querySelector('[data-aw-codex-ask-story]'), null, `[${label}] head must not contain ask-story button`);
    assert.strictEqual(headEl.querySelector('.aw-weight-seg'), null, `[${label}] head must not contain weight segmented bar`);

    assert.ok(chipsEl.querySelector('.aw-tag-pill'), `[${label}] chips slot contains tag pill`);
    assert.strictEqual(chipsEl.querySelector('[data-aw-codex-peek-entry="1"]'), null, `[${label}] chips slot removes standalone 偷偷看 button`);
    assert.ok(chipsEl.querySelector('[data-aw-codex-ask-story="1"]'), `[${label}] chips slot contains 问正文 button`);
    assert.ok(chipsEl.querySelector('.aw-weight-seg'), `[${label}] chips slot contains segmented policy bar`);

    const maskBtns = bodyEl.querySelectorAll('[data-aw-codex-fragment], [data-aw-creature-fragment]');
    assert.ok(maskBtns.length >= 2, `[${label}] body slot renders at least 2 masked section buttons (got ${maskBtns.length})`);

    const directChildren = Array.from(card.children);
    const idxHead = directChildren.indexOf(headEl);
    const idxChips = directChildren.indexOf(chipsEl);
    const idxBody = directChildren.indexOf(bodyEl);
    const idxHook = directChildren.indexOf(hookEl);
    assert.ok(idxHead >= 0 && idxHead < idxChips && idxChips < idxBody && idxBody < idxHook, `[${label}] enforces strict slot order head(${idxHead}) < chips(${idxChips}) < body(${idxBody}) < hook(${idxHook})`);
    const lastChild = card.lastElementChild || directChildren[directChildren.length - 1];
    assert.ok(lastChild === hookEl, `[${label}] .aw-lore-hook is strictly :last-child of detail card`);
    assert.ok(hookEl.querySelector('[data-aw-codex-manual-record="1"]'), `[${label}] hook bottom-right contains manual record button`);
  }
});

runTest('W3 unification gate :: plant and material mask narrative sections under subheadings and support per-section & entry peek', 'preserves 背后的故事 and 特性与用途 subheadings while masking prose until peeked', () => {
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { createMaterialCodexPage } = require('../src/ui/pages/materialCodexPage');
  const { w3ReadEntity } = require('../src/loreScanner');

  const plantEntry = w3ReadEntity({
    uid: 702,
    comment: '[DLC][植物][祝圣麦穗]',
    content: [
      '背后的故事: 神殿秋收时最先献上的金色麦穗。',
      '植物-祝圣麦穗:',
      '  植物分类: 超凡农作物-祝圣谷物',
      '  品质与层级: 优良（对应第二层级）',
      '  出现大区: 奥古斯提姆帝国',
      '  出现地貌: 平原与农田',
      '  时令: 秋',
      '  核心定义: 沐浴温和祝圣魔力的作物。',
      '  外观特征: 麦芒泛着柔和金辉。',
      '  特性与用途:',
      '    甘醇烘焙与酿造: 可制成恢复体力的圣饼与麦酒。',
      '    温和滋养: 长期食用舒缓疲惫。'
    ].join('\n')
  });
  const materialEntry = w3ReadEntity({
    uid: 802,
    comment: '[DLC][材料][凝光魔晶]',
    content: [
      '背后的故事: 矿工在晶脉深处偶然撬出的澄澈矿石。',
      '材料-凝光魔晶:',
      '  材料分类: 超凡矿物-天然属性魔晶',
      '  品质与层级: 精良（对应第三层级）',
      '  出现大区: 诺斯加德',
      '  出现地貌: 山脉与矿洞',
      '  核心定义: 富含高纯度以太的天然结晶体。',
      '  外观特征: 琥珀金色半透明六棱魔晶。',
      '  特性与用途:',
      '    法杖镶嵌: 作为中阶施法媒介。'
    ].join('\n')
  });

  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const UI = {
    doc,
    codexModal: modal,
    codexTheme: 'journal',
    plantPeekFields: new Set(),
    materialPeekFields: new Set(),
    creatureCodex: {
      subkind: 'plant', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 1, peekEntry: '', peekFields: new Set()
    }
  };
  const api = {
    domains: {
      getCatalog: dom => dom === 'material'
        ? { all: [materialEntry], enabled: [materialEntry], plants: [plantEntry] }
        : { all: [plantEntry], plants: [plantEntry] },
      getEvaluatedState: () => ({ entries: [], plants: [plantEntry], materials: [materialEntry], rows: [] })
    },
    codex: { getDomainCodex: () => ({ unlocked: {}, seen: [], fragmentLights: {} }) },
    pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }), setItemMode: () => {}, toggleItemMuted: () => {} },
    injection: { getNextTurnCues: () => [] },
    store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }) }
  };
  let activePage = null;
  let activeState = {};
  const ctx = {
    UI,
    opts: { api },
    renderCodexModal: () => { if (activePage) activePage.render(ctx, shell, activeState, { domainChanged: false }); }
  };
  const shell = ensureWorkbenchShell(modal, ctx);

  // 1. Plant per-section & entry peek
  const cPage = createCreatureCodexPage(ctx);
  activePage = cPage;
  activeState = {};
  cPage.render(ctx, shell, activeState, { domainChanged: true });
  let readerHtml = shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML;
  assert.ok(readerHtml.includes('背后的故事') && readerHtml.includes('核心定义') && readerHtml.includes('外观特征') && readerHtml.includes('特性与用途'), 'plant unrevealed card keeps all section subheadings');
  assert.ok(!readerHtml.includes('神殿秋收时最先献上的金色麦穗') && !readerHtml.includes('甘醇烘焙与酿造') && !readerHtml.includes('圣饼与麦酒'), 'plant unrevealed card masks story and usage prose');

  shell.bodyDiv.querySelector('[data-aw-codex-fragment="story"]').onclick({ stopPropagation() {} });
  readerHtml = shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML;
  assert.ok(readerHtml.includes('神殿秋收时最先献上的金色麦穗'), 'clicking story fragment reveals 背后的故事');
  assert.ok(readerHtml.includes('临时偷看 · 点击盖回'), 'peeked plant fragment renders minimal corner rehide note');
  assert.ok(!readerHtml.includes('甘醇烘焙与酿造'), 'other sections remain masked during single-section peek');

  // Click usage child fragments individually and click again to cover back
  const useFrags = shell.bodyDiv.querySelectorAll('[data-aw-codex-fragment^="use_"]');
  assert.ok(useFrags.length >= 2, 'plant exposes clickable usage mask blocks');
  useFrags.forEach(btn => btn.onclick({ stopPropagation() {} }));
  readerHtml = shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML;
  assert.ok(readerHtml.includes('甘醇烘焙与酿造') && readerHtml.includes('圣饼与麦酒') && readerHtml.includes('温和滋养'), 'clicking usage fragments reveals all usage children');

  shell.bodyDiv.querySelector('[data-aw-codex-fragment="story"]').onclick({ stopPropagation() {} });
  shell.bodyDiv.querySelectorAll('[data-aw-codex-fragment^="use_"]').forEach(btn => btn.onclick({ stopPropagation() {} }));
  readerHtml = shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML;
  assert.ok(!readerHtml.includes('神殿秋收时最先献上的金色麦穗') && !readerHtml.includes('甘醇烘焙与酿造'), 'clicking peeked fragments again restores full mask');

  // 2. Material per-section peek (no standalone top-bar 偷偷看 button)
  const mPage = createMaterialCodexPage(ctx);
  activePage = mPage;
  activeState = mPage.initialState();
  mPage.render(ctx, shell, activeState, { domainChanged: true });
  readerHtml = shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML;
  assert.ok(readerHtml.includes('背后的故事') && readerHtml.includes('特性与用途'), 'material unrevealed card keeps subheadings');
  assert.ok(!readerHtml.includes('琥珀金色半透明六棱魔晶') && !readerHtml.includes('法杖镶嵌'), 'material unrevealed card masks prose');
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-codex-peek-entry="1"]'), null, 'material removes top-bar 偷偷看 button');

  shell.bodyDiv.querySelectorAll('[data-aw-codex-fragment]').forEach(btn => btn.onclick({ stopPropagation() {} }));
  readerHtml = shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML;
  assert.ok(readerHtml.includes('琥珀金色半透明六棱魔晶') && readerHtml.includes('法杖镶嵌'), 'clicking material fragments reveals prose');
  assert.ok(readerHtml.includes('临时偷看 · 点击盖回'), 'peeked material fragment shows minimal corner rehide note');
});

runTest('W3 unification gate :: creature subtabs (全部 / 魔物 / 植物) maintain live counts, single-active highlight, and round-trip switching', 'eliminates renderPlantCodex lockup and stale signature cache', () => {
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { w3ReadEntity } = require('../src/loreScanner');

  const monsters = [
    { codexId: 'm_wolf', name: '霜脊冬狼', subdomain: 'monster', category: '自然', classification: '自然魔物-冬狼', lifeLevel: { min: 2, max: 2 }, lifeLevels: [2], rarityLabel: '常见', admission: { poolEligible: false, channel: 'codex_only', badgeText: '仅图鉴 · 不随机刷新' }, geography: { regionIds: [] }, fragments: [] },
    { codexId: 'm_drake', name: '晶冠亚龙', subdomain: 'monster', category: '亚龙', classification: '亚龙魔物-晶龙', lifeLevel: { min: 4, max: 4 }, lifeLevels: [4], rarityLabel: '奇珍', admission: { poolEligible: true, channel: 'companion' }, geography: { regionIds: [] }, fragments: [] }
  ];
  const plants = [
    w3ReadEntity({ uid: 901, comment: '[DLC][植物][爱梅斯薰衣梦草]', content: '植物-爱梅斯薰衣梦草:\n  植物分类: 超凡魔法植物-梦境安神香草\n  品质与层级: 优良（对应第二层级）\n  出现大区: 艾琉德雷姆\n  核心定义: 安神香草。' }),
    w3ReadEntity({ uid: 902, comment: '[DLC][植物][翠蕾白花]', content: '植物-翠蕾白花:\n  植物分类: 超凡魔法植物-雷激瞬生花\n  品质与层级: 精良（对应第三层级）\n  出现大区: 诺斯加德\n  核心定义: 雷雨花朵。' })
  ];

  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const UI = {
    doc,
    codexModal: modal,
    codexTheme: 'journal',
    plantPeekFields: new Set(),
    creatureCodex: {
      subkind: 'all', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 1, peekEntry: '', peekFields: new Set()
    }
  };
  const api = {
    domains: {
      getCatalog: () => ({ all: [...monsters, ...plants], plants }),
      getEvaluatedState: () => ({
        enabled: true,
        entries: monsters,
        plants,
        rows: monsters.map(m => ({
          entry: m, probability: m.codexId === 'm_wolf' ? .9 : 0, weight: 1, totalWeight: 2, poolGatePct: 34, passCount: 2,
          axes: { safety: { current: 50, min: 0, max: 100, ok: true }, mana: { current: 50, min: 0, max: 100, ok: true }, intensity: { current: 50, min: 0, max: 100, ok: true } },
          gates: [], environment: { regionName: '诺斯加德' }, tips: []
        })),
        companion: { rows: [{ ref: 'm_drake', entry: monsters[1], eligible: true, probability: .006 }] },
        unlocked: { m_wolf: true, m_drake: true },
        poolSummary: { poolGateMode: 'wild', poolGatePct: 34, passCount: 2 }
      })
    },
    codex: { getDomainCodex: () => ({ unlocked: {}, seen: [], fragmentLights: {} }) },
    pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }) },
    injection: { getNextTurnCues: () => [] },
    store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }) }
  };

  let page = null;
  const ctx = {
    UI,
    opts: { api },
    renderCodexModal: () => page.render(ctx, shell, {}, { domainChanged: false })
  };
  const shell = ensureWorkbenchShell(modal, ctx);
  page = createCreatureCodexPage(ctx);
  page.render(ctx, shell, {}, { domainChanged: true });

  const getSubtabs = () => Array.from(shell.filtersDiv.querySelectorAll('[data-aw-creature-subtab]')).filter(b => !b.disabled && b.getAttribute('disabled') == null);
  const getActiveSubtabs = () => getSubtabs().filter(b => (b.getAttribute('class') || '').includes('aw-chip--on'));
  const getListItems = () => Array.from(shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]'));

  // Initial 'all' view: 4 items (2 monsters + 2 plants), only 'all' active
  assert.deepStrictEqual(getSubtabs().map(b => b.textContent.trim()), ['全部 (4)', '魔物 (2)', '植物 (2)']);
  assert.strictEqual(getActiveSubtabs().length, 1);
  assert.strictEqual(getActiveSubtabs()[0].getAttribute('data-aw-creature-subtab'), 'all');
  assert.strictEqual(getListItems().length, 4);
  assert.strictEqual(getListItems()[0].getAttribute('data-aw-creature-pick'), 'm_drake', 'companion real probability participates in probability-first sorting');
  assert.strictEqual(getListItems()[3].getAttribute('data-aw-creature-pick'), 'm_wolf', 'codex-only monster stays last despite its wild-row probability');
  assert.ok(shell.bodyDiv.innerHTML.includes('data-aw-admission-channel="companion">本区概率 0.6%') && !shell.bodyDiv.innerHTML.includes('伴生日常轨'), 'companion directory badge uses the unified probability label');
  assert.ok(shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML.includes('data-aw-companion-summary="1">伴生轨门控通过 · 本区概率 0.6%'), 'companion detail summary uses the same real probability');

  // Switch to 'plant' -> 2 items, only 'plant' active
  shell.filtersDiv.querySelector('[data-aw-creature-subtab="plant"]').onclick({ stopPropagation() {} });
  assert.strictEqual(UI.creatureCodex.subkind, 'plant');
  assert.strictEqual(getActiveSubtabs().length, 1);
  assert.strictEqual(getActiveSubtabs()[0].getAttribute('data-aw-creature-subtab'), 'plant');
  assert.strictEqual(getListItems().length, 2);

  // Switch from 'plant' back to 'monster' -> must NOT hit stale cache, immediately renders 2 monsters
  shell.filtersDiv.querySelector('[data-aw-creature-subtab="monster"]').onclick({ stopPropagation() {} });
  assert.strictEqual(UI.creatureCodex.subkind, 'monster');
  assert.strictEqual(getActiveSubtabs().length, 1);
  assert.strictEqual(getActiveSubtabs()[0].getAttribute('data-aw-creature-subtab'), 'monster');
  assert.strictEqual(getListItems().length, 2);
  assert.ok(shell.bodyDiv.innerHTML.includes('霜脊冬狼') && shell.bodyDiv.innerHTML.includes('晶冠亚龙'));

  // Switch back to 'plant', then click 'all' -> must NOT lock back to 'plant', renders all 4 items
  shell.filtersDiv.querySelector('[data-aw-creature-subtab="plant"]').onclick({ stopPropagation() {} });
  assert.strictEqual(getListItems().length, 2);
  shell.filtersDiv.querySelector('[data-aw-creature-subtab="all"]').onclick({ stopPropagation() {} });
  assert.strictEqual(UI.creatureCodex.subkind, 'all');
  assert.strictEqual(getActiveSubtabs().length, 1);
  assert.strictEqual(getActiveSubtabs()[0].getAttribute('data-aw-creature-subtab'), 'all');
  assert.strictEqual(getListItems().length, 4);
});

runTest('W3 DTO bus :: companion directory, summary and unified ndim radar share backend probability and authored geography', 'all monster rails render the same full radar and never fall back to wild-row odds, gates or tips', () => {
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const monster = {
    codexId: 'm_dto_companion', name: '星轨伴生兽', subdomain: 'monster', category: '亚龙', classification: '亚龙魔物',
    lifeLevel: { min: 4, max: 4 }, lifeLevels: [4], rarityLabel: '奇珍',
    admission: { poolEligible: true, channel: 'companion' }, geography: { regionIds: ['parent'] }, fragments: []
  };
  const presentation = {
    ref: { domain: 'creature', subkind: 'monster', entryId: monster.codexId },
    isRevealed: false, displayName: '???', category: '亚龙', admission: monster.admission, scheduleKind: 'random',
    poolSource: 'companion', probFrac: .0466, activeHere: true, guaranteedHere: false,
    companionEligible: true, companionWeight: 2.5, companionProbability: .0466, companionReason: null,
    authoredGeo: { regions: ['诺斯加德'], subRegions: ['白港旧城区'], places: ['白港'], macroScopes: [] },
    radarView: {
      regionName: '白港',
      axes: {
        safety: { current: null, min: null, max: null, ok: null },
        mana: { current: 42, min: 0, max: 100, ok: true },
        intensity: { current: null, min: null, max: null, ok: null }
      },
      gates: [
        { id: 'geography', label: '地理', ok: true, detail: '命中世界书记载的地点' },
        { id: 'site', label: '站点／生境', ok: null, detail: '本轮尚未取得站点评估' },
        { id: 'size', label: '体型空间', ok: true, detail: '空间充足' },
        { id: 'period', label: '时段休眠', ok: false, detail: '当前时段处于休眠' }
      ],
      formula: 'P = 4.66%（伴生轨 · 地理匹配）',
      tips: ['记载分布：白港、白港旧城区、诺斯加德。', '优先在夜间寻找。']
    },
    rarityLabel: '奇珍', rarityLabelSource: 'weight', explicitRarityWeight: .08,
    allowedMonths: [], excludedMonths: [], allowedPeriods: [], biomeIds: []
  };
  const doc = createMockDocument();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const UI = {
    doc, codexModal: modal, codexTheme: 'journal', codexOpen: true, codexDomain: 'creature',
    creatureCodex: { subkind: 'monster', category: 'all', level: 'all', status: 'all', rarity: 'all', search: '', selected: monster.codexId, browseAll: false, radarOpen: true, chatRevision: 1, peekEntry: '', peekFields: new Set() }
  };
  const wildRow = {
    entry: monster, probability: 0, weight: 0, totalWeight: 10, poolGatePct: 34, passCount: 1, poolBlock: '野生池禁止',
    axes: { safety: { current: 50, min: 0, max: 100, ok: false }, mana: { current: 50, min: 0, max: 100, ok: false }, intensity: { current: 50, min: 0, max: 100, ok: false } },
    gates: [{ label: '野生门控失败', ok: false }], environment: { regionName: '错误父大区' }, tips: ['野生雷达提示不得出现']
  };
  let evaluatedRows = [wildRow];
  const api = {
    domains: {
      getCatalog: () => ({ all: [monster], enabled: [monster] }),
      getEvaluatedState: () => ({ enabled: true, entries: [monster], rows: evaluatedRows, companion: { rows: [] }, unlocked: {}, poolSummary: { poolGateMode: 'wild', poolGatePct: 34, passCount: 1 } })
    },
    codex: {
      getEntryPresentation: () => presentation,
      getDomainCodex: () => ({ unlocked: {}, seen: [], fragmentLights: {} })
    },
    pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }) },
    injection: { getNextTurnCues: () => [] },
    store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }) }
  };
  const ctx = { UI, opts: { api }, renderCodexModal: () => page.render(ctx, shell, {}, { domainChanged: false }) };
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createCreatureCodexPage(ctx);
  page.render(ctx, shell, {}, { domainChanged: true });
  const html = shell.bodyDiv.innerHTML;
  assert.ok(html.includes('data-aw-admission-channel="companion">本区概率 4.66%'), 'directory badge uses companion DTO probability');
  assert.ok(html.includes('data-aw-companion-summary="1">伴生轨门控通过 · 本区概率 4.66%'), 'detail summary uses the same companion DTO probability');
  assert.ok(html.includes('◎ 生物雷达</b> · 白港、白港旧城区、诺斯加德 · 本项 4.66%'), 'radar toggle uses the same DTO probability and authored geography');
  assert.ok(html.includes('<svg') && html.includes('P = 4.66%（伴生轨 · 地理匹配）'), 'companion renders the full backend ndim radar and formula');
  assert.strictEqual((html.match(/data-aw-gate-state=/g) || []).length, 4, 'companion radar keeps all four gates');
  assert.ok(html.includes('data-aw-gate-state="pending"') && html.includes('— / 不限 待定'), 'null companion axes and gates render neutrally');
  assert.ok(!html.includes('NaN') && !html.includes('null–null'), 'companion null readings never leak invalid numbers');
  assert.ok(!html.includes('P = 0%') && !html.includes('野生雷达提示不得出现') && !html.includes('野生门控失败'), 'companion radar never leaks wild-row odds, gates or tips');
  assert.ok(html.indexOf('白港旧城区') >= 0 && html.indexOf('白港旧城区') < html.indexOf('诺斯加德'), 'authored subregion/place is shown before the parent region');

  presentation.companionReason = 'not_evaluated';
  presentation.companionEligible = false;
  presentation.companionWeight = 0;
  presentation.companionProbability = null;
  presentation.probFrac = null;
  presentation.activeHere = false;
  presentation.radarView.formula = 'P = —（伴生轨 · 本轮未评估概率）';
  page.render(ctx, shell, {}, { domainChanged: true });
  const pendingHtml = shell.bodyDiv.innerHTML;
  assert.ok(pendingHtml.includes('暂无本区伴生评估') && pendingHtml.includes('本区概率待演算'), 'missing companion row is pending, not a wild-pool zero');
  assert.ok(pendingHtml.includes('<svg') && pendingHtml.includes('P = —（伴生轨 · 本轮未评估概率）'), 'pending companion still renders the full unified radar');
  assert.strictEqual((pendingHtml.match(/data-aw-gate-state=/g) || []).length, 4, 'pending companion keeps all four gates');
  assert.ok(!pendingHtml.includes('P = 0%') && !pendingHtml.includes('野生雷达提示不得出现'), 'pending companion never falls back to the wild radar');

  evaluatedRows = [];
  presentation.poolSource = 'codex_only';
  presentation.admission = { poolEligible: false, channel: 'codex_only', badgeText: '仅图鉴 · 不随机刷新' };
  presentation.radarView.formula = 'P = —（仅图鉴，不随机刷新）';
  presentation.radarView.tips = ['记载分布：白港。', '此档案不参与随机刷新。'];
  page.render(ctx, shell, {}, { domainChanged: true });
  const codexOnlyHtml = shell.bodyDiv.innerHTML;
  assert.ok(codexOnlyHtml.includes('data-aw-admission-banner="codex_only"'), 'codex-only banner remains visible');
  assert.ok(codexOnlyHtml.includes('<svg') && codexOnlyHtml.includes('P = —（仅图鉴，不随机刷新）'), 'codex-only monster with no row still renders the full radar');
  assert.strictEqual((codexOnlyHtml.match(/data-aw-gate-state=/g) || []).length, 4, 'codex-only radar keeps all four gates');
});

runTest('W3 DTO bus :: plant summary prefers authored geography and explains soft terrain affinity', 'shows precise places/subregions and soft multiplier without claiming a hard gate', () => {
  const { creatureResourceBuildPublicSummaryHtml } = require('../src/ui/units/creatureResourceUnit');
  const entry = { id: 'plant:dto', name: '霜港药草', subkind: 'plant', fields: { '出现大区': '错误父大区', '出现子区': '错误子区', '出现城市/区域': '错误城市', '出现地貌': '雪山' } };
  const presentation = {
    probFrac: .2493, guaranteedHere: false, activeHere: true, randomPoolEligible: true,
    wildAppearChance: .34, poolShare: .7333, probabilityReason: 'wild_random',
    admission: { channel: 'plant_pool', badgeText: '植物随机池' },
    authoredGeo: { regions: [], subRegions: ['霜叶镇'], places: ['白港'], macroScopes: [] },
    terrainAffinity: { matched: false, multiplier: .65, requested: ['森林', '山地', '河湖', '洞穴'], required: ['forest', 'mountain', 'river', 'lake', 'cave'], requiredLabels: ['森林', '山地', '河湖', '洞穴'], unresolved: ['battlefield'] },
    biomeIds: [], allowedMonths: [], excludedMonths: []
  };
  const html = creatureResourceBuildPublicSummaryHtml(entry, { name: entry.name, probability: .99 }, true, true, null, presentation, null);
  assert.ok(html.includes('白港') && html.includes('霜叶镇'), 'authored place and subregion are displayed');
  assert.ok(!html.includes('错误父大区') && !html.includes('错误子区') && !html.includes('错误城市'), 'parent/raw geography cannot overwrite authored precise tokens');
  assert.ok(html.includes('未命中 · 软加权 ×0.65（不是硬门）'), 'terrain affinity is explicitly soft weighting');
  assert.ok(html.includes('作者地貌：森林、山地、河湖、洞穴'), 'requiredLabels and requested Chinese labels are deduplicated');
  assert.ok(html.includes('部分地貌标签待解析') && html.includes('作者地貌：森林、山地、河湖、洞穴'), 'English-only unresolved tags are summarized without suppressing Chinese labels');
  assert.strictEqual((html.match(/森林、山地、河湖、洞穴/g) || []).length, 1, 'duplicate Chinese terrain labels render once');
  assert.ok(!/forest|mountain|river|lake|cave|battlefield|swamp|ruin/i.test(html), 'English internal terrain keys never reach plant markup');
  const visibleText = html.replace(/<[^>]+>/g, ' ');
  assert.ok(!/[A-Za-z]/.test(visibleText), 'plant summary visible text contains zero ASCII internal keys');
  assert.ok(html.includes('野外触发 34% · 池内占比 73.33%'), 'plant odds diagnostics come from the DTO');
  assert.ok(html.includes('随机池内'), 'probability reason is surfaced');
});

runTest('W3 category bus :: 魔造使魔, 魔造生物 and 人造造物 normalize to 魔造 in identity and filtering', 'legacy unpreprocessed entries keep full classification but match the 魔造 macro filter', () => {
  const { formatCodexEntryIdentity } = require('../src/ui/units/loreArticleUnit');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const classifications = ['魔造使魔-梦境魔宠', '魔造生物-发条巡林偶', '人造造物-星轨傀儡'];
  for (const classification of classifications) {
    const identity = formatCodexEntryIdentity({ category: classification, classification, name: '枕边小貘' }, 'creature', true);
    assert.strictEqual(identity.macroCategory, '魔造', `${classification} maps to 魔造`);
    assert.strictEqual(identity.fullClassification, classification, `${classification} remains available as full classification`);
  }
  const monsters = classifications.map((classification, index) => ({
    codexId: `m_magic_${index}`, name: ['枕边小貘', '发条巡林偶', '星轨傀儡'][index],
    subdomain: 'monster', category: classification, classification,
    lifeLevel: { min: 2, max: 2 }, lifeLevels: [2], rarityLabel: '偶见',
    admission: { poolEligible: true, channel: 'wild' }, fragments: []
  }));
  const doc = createMockDocument();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const UI = {
    doc, codexModal: modal, codexTheme: 'journal', codexOpen: true, codexDomain: 'creature',
    creatureCodex: { subkind: 'monster', category: '魔造', level: 'all', status: 'all', rarity: 'all', search: '', selected: monsters[0].codexId, browseAll: true, radarOpen: false, chatRevision: 1, peekEntry: '', peekFields: new Set() }
  };
  const api = {
    domains: {
      getCatalog: () => ({ all: monsters, enabled: monsters }),
      getEvaluatedState: () => ({ enabled: true, entries: monsters, rows: [], companion: { rows: [] }, unlocked: {}, poolSummary: { poolGateMode: 'wild', poolGatePct: 34, passCount: 0 } })
    },
    codex: { getDomainCodex: () => ({ unlocked: {}, seen: [], fragmentLights: {} }) },
    pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }) },
    injection: { getNextTurnCues: () => [] },
    store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }) }
  };
  const ctx = { UI, opts: { api }, renderCodexModal: () => {} };
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createCreatureCodexPage(ctx);
  page.render(ctx, shell, {}, { domainChanged: true });
  const rows = Array.from(shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]'));
  assert.strictEqual(rows.length, 3, '魔造 filter matches all three legacy macro variants');
  assert.ok(rows.every(row => row.innerHTML.includes('[魔造]')), 'directory badges use the normalized macro category');
  assert.ok(shell.bodyDiv.innerHTML.includes('枕边小貘') && shell.bodyDiv.innerHTML.includes('发条巡林偶') && shell.bodyDiv.innerHTML.includes('星轨傀儡'), 'all 魔造 entries remain visible');
});

runTest('W3 unification gate :: unrevealed category dropdown, directory rows, and detail tags strip hyphenated subtype spoilers', 'collapses hyphenated categories to pure macro-categories and reveals full classification only after unlock/peek', () => {
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { createMaterialCodexPage } = require('../src/ui/pages/materialCodexPage');
  const { w3ReadEntity } = require('../src/loreScanner');

  const p1 = w3ReadEntity({
    uid: 911,
    comment: '[DLC][植物][爱梅斯薰衣梦草]',
    content: '植物-爱梅斯薰衣梦草:\n  植物分类: 超凡魔法植物-梦境安神香草\n  品质与层级: 优良（对应第二层级）\n  出现大区: 艾琉德雷姆\n  核心定义: 让人安眠的紫色香草。'
  });
  const p2 = w3ReadEntity({
    uid: 912,
    comment: '[DLC][植物][翠蕾白花]',
    content: '植物-翠蕾白花:\n  植物分类: 超凡魔法植物-雷激瞬生花\n  品质与层级: 精良（对应第三层级）\n  出现大区: 诺斯加德\n  核心定义: 雷暴中绽放的白花。'
  });
  const m1 = w3ReadEntity({
    uid: 913,
    comment: '[DLC][材料][六角霜花]',
    content: '材料-六角霜花:\n  材料分类: 超凡元素材料-凝实霜晶（元素与矿物交融科）\n  品质与层级: 精良（对应第三层级）\n  出现大区: 诺斯加德\n  核心定义: 永不融化的六角冰晶。'
  });

  assert.strictEqual(p1.category, '超凡魔法植物');
  assert.strictEqual(p2.category, '超凡魔法植物');
  assert.strictEqual(m1.category, '超凡元素材料');

  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const UI = {
    doc,
    codexModal: modal,
    codexTheme: 'journal',
    plantPeekFields: new Set(),
    materialPeekFields: new Set(),
    creatureCodex: {
      subkind: 'plant', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 1, peekEntry: '', peekFields: new Set()
    }
  };
  const api = {
    domains: {
      getCatalog: dom => dom === 'material'
        ? { all: [m1], enabled: [m1], plants: [p1, p2] }
        : { all: [p1, p2], plants: [p1, p2] },
      getEvaluatedState: () => ({ entries: [], plants: [p1, p2], materials: [m1], rows: [] })
    },
    codex: { getDomainCodex: () => ({ unlocked: {}, seen: [], fragmentLights: {} }) },
    pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }) },
    injection: { getNextTurnCues: () => [] },
    store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }) }
  };
  const ctx = { UI, opts: { api }, renderCodexModal: () => {} };
  const shell = ensureWorkbenchShell(modal, ctx);

  // Check plant codex unrevealed state
  const cPage = createCreatureCodexPage(ctx);
  cPage.render(ctx, shell, {}, { domainChanged: true });
  const plantFilterHtml = shell.filtersDiv.innerHTML;
  const plantBodyHtml = shell.bodyDiv.innerHTML;
  const magicPlantOptionCount = (plantFilterHtml.match(/<option value="超凡魔法植物"/g) || []).length;
  assert.strictEqual(magicPlantOptionCount, 1, 'two magic plants collapse into a single 超凡魔法植物 <option>');
  for (const spoiler of ['梦境安神香草', '雷激瞬生花', '爱梅斯薰衣梦草', '翠蕾白花']) {
    assert.ok(!plantFilterHtml.includes(spoiler), `plant filter bar must not leak "${spoiler}"`);
    assert.ok(!plantBodyHtml.includes(spoiler), `plant directory and detail must not leak "${spoiler}"`);
  }
  assert.ok(plantBodyHtml.includes('??? · 未知超凡魔法植物') && plantBodyHtml.includes('[超凡魔法植物] · 优良（第2层级）'));

  // Check material codex unrevealed state
  const mPage = createMaterialCodexPage(ctx);
  const mState = mPage.initialState();
  mPage.render(ctx, shell, mState, { domainChanged: true });
  const matFilterHtml = shell.filtersDiv.innerHTML;
  const matBodyHtml = shell.bodyDiv.innerHTML;
  for (const spoiler of ['凝实霜晶', '元素与矿物交融科', '六角霜花']) {
    assert.ok(!matFilterHtml.includes(spoiler), `material filter bar must not leak "${spoiler}"`);
    assert.ok(!matBodyHtml.includes(spoiler), `material directory and detail must not leak "${spoiler}"`);
  }
  assert.ok(matBodyHtml.includes('??? · 未知超凡元素材料') && matBodyHtml.includes('[超凡元素材料] · 精良（第3层级）'));

  // Reveal via browseAll -> full classification appears
  mState.browseAll = true;
  mPage.render(ctx, shell, mState, { domainChanged: false });
  assert.ok(shell.bodyDiv.innerHTML.includes('超凡元素材料-凝实霜晶（元素与矿物交融科）'), 'revealed state displays full classification');
});

runTest('W3 R3.5 :: open-book shell, mobile drawer, entry paging, and Escape priority', 'Book exterior controls stay outside the five-domain detail pipeline', () => {
  const doc = createMockDocument();
  doc.defaultView = {
    localStorage: { getItem: () => '1', setItem: () => {} },
    matchMedia: query => ({ matches: String(query).includes('max-width: 759px') }),
    setTimeout: fn => { fn(); return 1; }
  };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const UI = { doc, codexModal: modal, codexOpen: true, codexDomain: 'weather', codexTheme: 'journal' };
  let lastRender = null;
  const ctx = { UI, doc, renderCodexModal: force => { lastRender = force; } };
  const shell = ensureWorkbenchShell(modal, ctx);

  assert.ok(shell.bookCase && shell.bookSpread && shell.spineLine && shell.bookRibbonGrip, 'physical book case, spread, spine, and ribbon grip exist');
  assert.ok(shell.mobileBar && shell.drawerScrim, 'mobile navigation bar and drawer scrim exist');
  assert.strictEqual(UI.codexMobileDrawerOpen, false, 'mobile drawer defaults closed');
  assert.strictEqual(modal.getAttribute('data-aw-mobile-drawer'), 'closed');
  assert.strictEqual(modal.getAttribute('data-aw-book-view'), 'spread');

  shell.mobileDrawerToggle.onclick({ stopPropagation() {} });
  assert.strictEqual(UI.codexMobileDrawerOpen, true, 'directory button opens the drawer');
  assert.strictEqual(modal.getAttribute('data-aw-mobile-drawer'), 'open');
  assert.strictEqual(shell.mobileDrawerToggle.getAttribute('aria-expanded'), 'true');

  shell.bodyDiv.innerHTML = '<div class="aw-codex-list"><button class="aw-codex-item aw-codex-item--sel" data-id="a">甲</button><button class="aw-codex-item" data-id="b">乙</button></div><div class="aw-codex-reader"></div>';
  shell.refreshMobileBar();
  assert.strictEqual(shell.mobileCount.textContent, '2 条');
  assert.strictEqual(shell.mobilePosition.textContent, '1/2');
  const items = shell.bodyDiv.querySelectorAll('.aw-codex-item');
  let selectedId = '';
  items.forEach(item => { item.onclick = () => { selectedId = item.getAttribute('data-id'); }; });
  shell.bodyDiv.dispatchEvent('click', { target: items[1], stopPropagation() {} });
  items[1].onclick(); // mock dispatch does not synthesize the native onclick phase
  assert.strictEqual(selectedId, 'b', 'captured directory click preserves the existing page selection handler');
  assert.strictEqual(UI.codexMobileDrawerOpen, false, 'selecting an entry automatically closes the drawer');
  assert.strictEqual(modal.getAttribute('data-aw-mobile-drawer'), 'closed');

  items[0].classList.add('aw-codex-item--sel');
  items[1].classList.remove('aw-codex-item--sel');
  shell.refreshMobileBar();
  shell.mobileNext.onclick({ stopPropagation() {} });
  assert.strictEqual(selectedId, 'b', 'next-entry button clicks the adjacent existing directory item');
  items[1].classList.add('aw-codex-item--sel');
  items[0].classList.remove('aw-codex-item--sel');
  shell.refreshMobileBar();
  shell.mobilePrev.onclick({ stopPropagation() {} });
  assert.strictEqual(selectedId, 'a', 'prev-entry button clicks the adjacent existing directory item');

  shell.mobileDrawerToggle.onclick({ stopPropagation() {} });
  let immediateStops = 0;
  const esc = { key: 'Escape', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() { immediateStops += 1; } };
  doc._listeners.keydown[0](esc);
  assert.strictEqual(UI.codexMobileDrawerOpen, false, 'first Escape closes the open mobile drawer');
  assert.strictEqual(UI.codexOpen, true, 'first Escape does not also close the codex');
  assert.strictEqual(immediateStops, 1, 'drawer Escape is consumed before outer handlers');
  doc._listeners.keydown[0](esc);
  assert.strictEqual(UI.codexOpen, false, 'second Escape closes the codex');
  assert.strictEqual(lastRender, false, 'Escape close follows the existing render contract');
});

runTest('W3 R3.5 :: empty mobile directory auto-opens and master mode retires drawer', 'Narrow-screen empty states cannot strand the reader on a blank page', () => {
  const doc = createMockDocument();
  doc.defaultView = {
    localStorage: { getItem: () => '1', setItem: () => {} },
    matchMedia: query => ({ matches: String(query).includes('max-width: 759px') })
  };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const UI = { doc, codexModal: modal, codexOpen: true, codexDomain: 'weather', codexTheme: 'archive' };
  const shell = ensureWorkbenchShell(modal, { UI, doc });
  shell.bodyDiv.innerHTML = '<div class="aw-codex-list"></div><div class="aw-codex-reader"></div>';
  shell._awRefreshBookBar();
  assert.strictEqual(UI.codexMobileDrawerOpen, true, 'empty narrow-screen directory auto-opens');
  assert.strictEqual(modal.getAttribute('data-aw-mobile-drawer'), 'open');
  assert.strictEqual(modal.getAttribute('data-aw-book-theme'), 'archive', 'current book theme is mirrored to the shell root');
  shell.mobileDrawerToggle.onclick({ stopPropagation() {} });
  shell.bodyDiv.innerHTML = '<div class="aw-codex-list"><button class="aw-codex-item">未选条目</button></div><div class="aw-codex-reader"></div>';
  shell._awRefreshBookBar();
  assert.strictEqual(UI.codexMobileDrawerOpen, true, 'a non-empty directory with no selection also auto-opens');

  UI.codexDomain = 'master';
  shell.syncTabs();
  assert.strictEqual(modal.getAttribute('data-aw-book-view'), 'master');
  assert.strictEqual(UI.codexMobileDrawerOpen, false, 'master mode force-closes the entry drawer');
  assert.strictEqual(modal.getAttribute('data-aw-mobile-drawer'), 'closed');

  UI.codexDomain = 'weather';
  UI.codexDevOpen = true;
  shell.syncTabs();
  assert.strictEqual(modal.getAttribute('data-aw-book-view'), 'studio', 'dev studio is a single-page book view');
});

runTest('W3 R3.5 :: responsive book styling contract', 'Desktop spread, mobile drawer, four themes, and reduced-motion guards are present', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const css = getAwCodexCss();
  const shellCss = css.slice(css.indexOf('#__aw_codex_modal__ {'), css.indexOf('.aw-codex-item {'));
  assert.ok(shellCss.includes('var(--aw-codex-w, 820px)') && shellCss.includes('var(--aw-codex-h, 580px)'), 'desktop default open book is 820 by 580');
  assert.ok(shellCss.includes('grid-template-columns: minmax(0, 1fr) 28px'), 'desktop shell reserves an in-bounds 28px thumb-index column');
  assert.ok(shellCss.includes('grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)'), 'desktop pages are strictly symmetric');
  assert.ok(shellCss.includes('width: 28px; transform: translateX(-50%)'), 'center spine gutter is 28px wide');
  assert.ok(shellCss.includes('column-gap: 32px'), 'master cards use a 32px cross-spine gap');
  assert.ok(shellCss.includes('[data-aw-book-view="master"] .aw-book-spine-line { opacity: .32; }'), 'master spine fades to a gatefold crease');
  const mobileCss = css.slice(css.indexOf('@media (max-width: 759px)'));
  assert.ok(mobileCss.includes('@media (max-width: 759px)'), 'mobile book breakpoint is 759px');
  assert.ok(mobileCss.includes('width: 5px'), 'mobile spine strip is 5px');
  assert.ok(mobileCss.includes('transform 220ms cubic-bezier(.22,1,.36,1)'), 'mobile drawer uses the specified 220ms easing');
  assert.ok(css.includes('content-visibility: auto; contain-intrinsic-size: auto 42px;'), 'directory items use native off-screen rendering skips');
  assert.ok(mobileCss.includes('height: calc(100vh - 8px); height: calc(100dvh - 8px);'), 'mobile height keeps vh fallback before dvh');
  assert.ok(mobileCss.includes('max-height: calc(100vh - 8px); max-height: calc(100dvh - 8px);'), 'mobile max-height follows the dynamic viewport');
  assert.ok(css.includes('#__aw_codex_modal__ input,') && css.includes('background-color: color-mix(in srgb, var(--aw-book-page-deep) 58%, var(--aw-book-page-bg)) !important;'), 'form controls override external dark important skins');
  assert.ok(css.includes('color: var(--aw-book-ink) !important;') && css.includes('border-color: var(--aw-book-line) !important;'), 'form control text and borders stay theme-bound under external important skins');
  assert.ok(shellCss.includes('data-aw-cx') === false, 'styling contract does not duplicate interaction hooks');
  for (const theme of ['journal', 'parchment', 'archive', 'minimal']) assert.ok(shellCss.includes(`data-aw-book-theme="${theme}"`), `${theme} book theme is mapped`);
  assert.ok(shellCss.includes('--theme-primary-bg: var(--aw-book-brass)'), 'legacy primary token is remapped from dark red to book brass');
  assert.ok(shellCss.includes('@keyframes awBookSpreadOpen') && shellCss.includes('@keyframes awBookPageTurnFade'), 'open and page-turn animations exist');
  assert.ok(css.includes('prefers-reduced-motion: reduce') && css.includes('#__aw_codex_modal__, .aw-book-spine-line'), 'reduced-motion protection covers the book shell');
  assert.ok(css.includes('.aw-codex-token-bar .aw-token-details:not([open]) > .aw-token-breakdown { display: none !important; }'), 'collapsed token breakdown cannot protrude over the book spread');
  assert.ok(css.includes('box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--aw-book-ink) 10%, transparent), inset 0 0 28px rgba(93, 68, 35, 0.05);'), 'book spread keeps only inset shadows so no page corner protrudes outside the shared shell');
  assert.ok(!css.includes('3px 3px 0 var(--aw-book-page-deep), 6px 6px 0'), 'book spread has no outward offset shadow at any corner');
  const newShellCss = css.slice(css.indexOf('#__aw_codex_modal__[data-aw-book-theme="journal"]'), css.indexOf('.aw-codex-item {'));
  assert.ok(!newShellCss.includes('--theme-primary-bg, #8b3a2b'), 'new book shell has no dark-red primary fallback');
});

runTest('Codex host details/summary isolation :: token bar and disclosure shells resist dark host borders', 'Hostile global details/summary borders do not leak into token bar and modal folds, while intentional paper borders stay intact', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const css = getAwCodexCss();
  assert.match(
    css,
    /#__aw_codex_modal__\s+\.aw-codex-token-bar\s+\.aw-token-details\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent;[^}]*box-shadow:\s*none;/,
    'token upload disclosure isolates host details border'
  );
  assert.match(
    css,
    /#__aw_codex_modal__\s+\.aw-codex-token-bar\s+\.aw-token-details\s*>\s*summary\s*\{[^}]*margin:\s*0;\s*padding:\s*0;\s*border:\s*0;[^}]*list-style:\s*none;/,
    'token upload summary isolates host details[open] > summary border and native margin/padding'
  );
  assert.match(css, /#__aw_codex_modal__\s+\.aw-codex-token-bar\s+\.aw-token-details\s*>\s*summary::-webkit-details-marker\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /#__aw_codex_modal__\s+\.aw-codex-token-bar\s+\.aw-token-details\s*>\s*summary::marker\s*\{\s*content:\s*'';\s*\}/);
  assert.match(
    css,
    /#__aw_codex_modal__\s+:is\(\.aw-mod-details,\s*\.aw-mf-fold\)\s*\{\s*border:\s*0;\s*box-shadow:\s*none;\s*\}/,
    'borderless modal disclosure shells isolate host details border without touching bordered paper blocks'
  );
  assert.match(
    css,
    /#__aw_codex_modal__\s+details\[open\]\s*>\s*summary\s*\{\s*border-bottom:\s*0;\s*\}/,
    'open modal summaries isolate host details[open] > summary border-bottom'
  );
  assert.match(css, /\.aw-resource-geo-details\s*\{[^}]*border:\s*1px dashed/, 'intentional geo details dashed border stays defined');
});

runTest('W3 R3.5 fix :: short grade labels strip parenthetical spoilers and retain fullGrade', 'Material and plant identities expose safe short labels without leaking named resources', () => {
  const { extractShortGradeLabel, formatCodexEntryIdentity } = require('../src/ui/units/loreArticleUnit');
  const raw = '普通至稀有（依凝聚时的能量转化规模与纯净度，从第一层级碎晶至第三层级高纯结晶不等）';
  const entry = { name: '未知材料', domain: 'material', fields: { '品质与层级': raw } };
  assert.strictEqual(extractShortGradeLabel(entry, 'material'), '普通至稀有（第1-3层级）');
  const id = formatCodexEntryIdentity(entry, 'material', false);
  assert.strictEqual(id.shortGrade, '普通至稀有（第1-3层级）');
  assert.strictEqual(id.fullGrade, raw);
  for (const secret of ['碎晶', '高纯结晶', '能量转化']) assert.ok(!id.shortGrade.includes(secret), `short grade leaks ${secret}`);
  const single = formatCodexEntryIdentity({ domain: 'plant', fields: { '品质与层级': '优良（对应第二层级自然魔力凝聚物，若集齐一整瓶高纯度露蜜可达稀有级价值）' } }, 'plant', false);
  assert.strictEqual(single.shortGrade, '优良（第2层级）');
  assert.ok(!single.shortGrade.includes('露蜜'));
  const noLevel = formatCodexEntryIdentity({ domain: 'material', fields: { '品质与层级': '优良（单朵完整六角霜花即为第二层级优良材料）' } }, 'material', false);
  assert.strictEqual(noLevel.shortGrade, '优良（第2层级）');
});

runTest('W3 R3.5 fix :: filter toolbar labels and mobile filter height are measured', 'Declarative selects stay elastic and the drawer list follows the real filter height', () => {
  const { renderDeclarativeFiltersHtml, updateWorkbenchFilterBar } = require('../src/ui/units/filterToolbarUnit');
  const html = renderDeclarativeFiltersHtml([{ type: 'select', key: 'grade', label: '品质', options: [['all', '全部'], ['rare', '稀有']] }]);
  assert.ok(html.includes('class="aw-filter-select-lbl"'));
  const doc = createMockDocument();
  const span = doc.createElement('span');
  const filtersDiv = doc.createElement('div');
  filtersDiv.offsetHeight = 170;
  const bookSpread = doc.createElement('div');
  const shell = { filtersDiv, filterBtnsSpan: span, bookSpread };
  updateWorkbenchFilterBar(shell, { visible: true, controls: [{ type: 'select', key: 'grade', label: '品质', options: [['all', '全部']] }] });
  assert.strictEqual(bookSpread.style.getPropertyValue('--aw-mobile-filters-h'), '170px');
  filtersDiv.offsetHeight = 260;
  updateWorkbenchFilterBar(shell, { visible: true, force: true, controls: [] });
  assert.strictEqual(bookSpread.style.getPropertyValue('--aw-mobile-filters-h'), '220px');
});

runTest('W3 R3.5 fix :: book shell CSS enforces grid, weighted tabs, scrollbar isolation, and symmetric studio', 'Open-state inline flex cannot defeat the book grid and host scrollbars cannot bleed through', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const { getAwStudioCss } = require('../src/ui/styles/studioStyles');
  const css = getAwCodexCss();
  assert.ok(css.includes('color-scheme: light;'));
  assert.ok(!css.includes('#__aw_codex_modal__:not([style*="none"])'));
  assert.ok(css.includes('#__aw_codex_modal__:not([data-aw-closed="1"]):not([style*="display: none"]):not([style*="display:none"]) { display: grid !important; }'));
  assert.ok(css.includes('#__aw_codex_modal__ .aw-codex-domain-tabs .aw-chip {'));
  assert.ok(css.includes('width: 36px; margin-left: -8px; padding-left: 8px;'));
  assert.ok(css.includes('#__aw_codex_modal__ ::-webkit-scrollbar-thumb'));
  assert.ok(css.includes('#__aw_codex_modal__ label { color: var(--aw-book-muted); margin: 0; }'));
  assert.ok(css.includes('top: var(--aw-mobile-filters-h, 112px)'));
  assert.ok(css.includes('[data-aw-book-view="studio"] .aw-book-spread > [data-aw-codex-body="1"] { display: flex; flex-direction: column;'));
  const studio = getAwStudioCss();
  assert.ok(studio.includes('grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)'));
  assert.ok(!studio.includes('grid-template-columns: minmax(0, 1.15fr)'));
  assert.ok(studio.includes('padding: 12px 18px 16px 14px') && studio.includes('padding: 12px 14px 16px 18px'));
});

runTest('W3 R3.5 fix :: master columns, markup, inputs, and frontend API fallbacks', 'Master workbench has two independent page stacks and no dead occult/frequency controls', () => {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '../src/ui/pages/masterControlCodexPage.js'), 'utf8');
  assert.ok(src.includes('<div class="aw-master-col">${modulesHtml}${entryHtml}</div>'));
  assert.ok(src.includes('<div class="aw-master-col">${advancedHtml}${versionHtml}${feedbackHtml}${noteHtml}</div>'));
  assert.ok(!src.includes('</summary>（随机池避让 / 演算强度 / 识别框 / 手账参数）</summary>'));
  assert.ok(!src.includes('class="aw-codex-search"'));
  assert.ok(src.includes('class="aw-master-input"'));
  assert.ok(src.includes('随行图鉴典籍默认开启；其余快捷入口可按需开启，地图工具栏始终保留图鉴入口。'));
  assert.ok(src.includes('opts.getOccultSystemEnabled') && src.includes('store.getPrefs()?.occultSystemEnabled'));
  assert.ok(src.includes('store.getTriggerFrequencyConfig') && src.includes('store.setTriggerFrequencyConfig'));
});

runTest('W3 R3.5 fix :: plant season exclusion months render as readable Chinese', 'Public resource summaries format negative-month DSL without mutating the source entry', () => {
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { w3ReadEntity } = require('../src/loreScanner');
  const plant = w3ReadEntity({
    uid: 914,
    comment: '[DLC][植物][试点霜花]',
    content: '植物-试点霜花:\n  植物分类: 超凡元素植物-试点霜花\n  品质与层级: 优良（对应第二层级）\n  出现大区: 诺斯加德\n  时令: -4月、-5月、-6月、-7月、-8月、-9月\n  核心定义: 试点公开摘要。'
  });
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const UI = {
    doc, codexModal: modal, codexTheme: 'journal', plantPeekFields: new Set(), materialPeekFields: new Set(),
    creatureCodex: { subkind: 'plant', category: 'all', level: 'all', status: 'all', rarity: 'all', search: '', selected: '', browseAll: true, radarOpen: false, chatRevision: 1, peekEntry: '', peekFields: new Set() }
  };
  const api = {
    domains: { getCatalog: () => ({ all: [plant], plants: [plant] }), getEvaluatedState: () => ({ entries: [], plants: [plant], materials: [], rows: [] }) },
    codex: { getDomainCodex: () => ({ unlocked: {}, seen: [], fragmentLights: {} }) },
    pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }) },
    injection: { getNextTurnCues: () => [] },
    store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }) }
  };
  const ctx = { UI, opts: { api }, renderCodexModal: () => {} };
  const shell = ensureWorkbenchShell(modal, ctx);
  createCreatureCodexPage(ctx).render(ctx, shell, {}, { domainChanged: true });
  assert.ok(shell.bodyDiv.innerHTML.includes('4–9月'));
  assert.ok(!shell.bodyDiv.innerHTML.includes('-4月、-5月') && !shell.bodyDiv.innerHTML.includes('避开'));
  assert.strictEqual(plant.fields['时令'], '-4月、-5月、-6月、-7月、-8月、-9月');
  const excludedPlant = w3ReadEntity({
    uid: 915,
    comment: '[DLC][植物][冬眠霜草]',
    content: '植物-冬眠霜草:\n  植物分类: 超凡元素植物-冬眠霜草\n  品质与层级: 优良（对应第二层级）\n  出现大区: 诺斯加德\n  时令: 排除: 6月、7月、8月\n  核心定义: 避暑冬生。'
  });
  assert.deepStrictEqual(excludedPlant.excludedMonths, [6, 7, 8]);
});

runTest('W3 R3.5 polish :: selects keep the parchment skin and master has no anchor bar', 'Desktop dropdowns retain custom arrows, hover/focus feedback, safe option colors, and max-width', () => {
  const fs = require('fs');
  const path = require('path');
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const css = getAwCodexCss();
  const master = fs.readFileSync(path.join(__dirname, '../src/ui/pages/masterControlCodexPage.js'), 'utf8');
  assert.ok(css.includes('#__aw_codex_modal__ select {'));
  assert.ok(css.includes('appearance: none !important; -webkit-appearance: none !important; -moz-appearance: none !important;'));
  assert.ok(css.includes('background-image: url("data:image/svg+xml,'));
  assert.ok(css.includes('#__aw_codex_modal__ select:hover:not(:disabled)'));
  assert.ok(css.includes('#__aw_codex_modal__ select:focus-visible'));
  assert.ok(css.includes('#__aw_codex_modal__ select option'));
  assert.ok(css.includes('max-width: min(185px, calc(100% - 34px))'));
  assert.ok(!css.includes('.aw-master-anchors'));
  assert.ok(!master.includes('aw-master-anchors'));
  assert.ok(!master.includes('data-aw-master-anchor'));
});

runTest('W3 R3.5 search bar :: filters stack above a full-width final search row', 'All codex domains keep search on its own last row on desktop and mobile', () => {
  const fs = require('fs');
  const path = require('path');
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const css = getAwCodexCss();
  const shell = fs.readFileSync(path.join(__dirname, '../src/ui/units/splitShellUnit.js'), 'utf8');
  assert.ok(css.includes('display: flex; flex-direction: column; flex-wrap: nowrap; gap: 5px; align-items: stretch;'));
  assert.ok(css.includes('#__aw_codex_modal__ .aw-codex-filter-btns { display: flex; flex-wrap: wrap;'));
  assert.ok(css.includes('width: 100%; min-width: 0; max-width: 100%; flex: 0 0 auto;'));
  assert.ok(css.includes('flex: 0 0 26px; width: 100%; min-width: 0; max-width: 100%; margin-left: 0;'));
  assert.ok(css.includes('.aw-codex-search:focus { border-color: var(--aw-book-brass);'));
  assert.ok(shell.includes('flex:0 0 auto;min-width:0;width:100%;align-items:center;'));
});

runTest('W3 R3.5 sort unit :: phenology defaults to probability descending', 'The phenomenon directory follows poolStats probability instead of source-book order', () => {
  const { getEffectiveGeo } = require('../src/effectiveGeo');
  const doc = createMockDocument();
  const entries = [
    { id: 'p:low', name: '低概率', volume: '自然', baseWeight: 1, active: true, body: '低概率现象。', rule: { volume: '自然', valence: 'neutral', severity: 'light', wholeRegion: true, slotGates: [] } },
    { id: 'p:high', name: '高概率', volume: '自然', baseWeight: 9, active: true, body: '高概率现象。', rule: { volume: '自然', valence: 'neutral', severity: 'light', wholeRegion: true, slotGates: [] } },
    { id: 'p:mid', name: '中概率', volume: '自然', baseWeight: 4, active: true, body: '中概率现象。', rule: { volume: '自然', valence: 'neutral', severity: 'light', wholeRegion: true, slotGates: [] } }
  ];
  const UI = {
    doc, codexOpen: true, codexDomain: 'phenology', codexTheme: 'journal', phenologyBrowseAll: true,
    snapshot: { location: { regionId: 'augustium', subRegionId: 'augustium_capital', sanctuary: false }, environment: { axes: { safety: 78 } } }
  };
  const phenologyState = { slots: {}, entries, eligible: entries, active: entries, picked: null };
  const ctx = { UI, opts: { getPhenology: () => phenologyState, api: { environment: { getEffectiveGeo: () => getEffectiveGeo(), getCurrentSnapshot: () => UI.snapshot } } } };
  const modal = doc.createElement('div');
  UI.codexModal = modal;
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createPhenologyCodexPage(ctx);
  const pageState = page.initialState();
  page.render(ctx, shell, pageState);
  const order = Array.from(shell.bodyDiv.querySelectorAll('[data-aw-phenology-pick]')).map(el => el.getAttribute('data-aw-phenology-pick'));
  assert.deepStrictEqual(order, ['p:high', 'p:mid', 'p:low']);
  assert.strictEqual(shell.filtersDiv.querySelector('[data-aw-codex-sort="phenology"]').value, CODEX_SORT_DEFAULT);
});

runTest('W3 R3.5 sort unit :: five domains and custom pages share the sort control', 'Sort selection is declarative, persistent, cache-aware, and leaves search on the final row', () => {
  const fs = require('fs');
  const path = require('path');
  const pageContracts = [
    ['../src/ui/pages/weatherCodexAdapter.js', 'weather'],
    ['../src/ui/pages/creatureCodexPage.js', 'creature'],
    ['../src/ui/pages/materialCodexPage.js', 'material'],
    ['../src/ui/pages/phenologyCodexPage.js', 'phenology']
  ];
  for (const [file, domainId] of pageContracts) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    assert.ok(source.includes(`domainId: '${domainId}'`) && source.includes('sortCodexDirectoryEntries'), `${file} wires ${domainId} sorting`);
  }
  const doc = createMockDocument();
  const UI = { doc, codexTheme: 'journal', codexSortByDomain: {} };
  for (const domainId of ['weather', 'creature', 'phenology', 'material']) {
    const modal = doc.createElement('div');
    const shell = ensureWorkbenchShell(modal, { UI });
    updateWorkbenchFilterBar(shell, {
      visible: true, force: true, filterKey: `fixture:${domainId}`, controls: [],
      sort: { domainId, value: CODEX_SORT_DEFAULT, onChange: nextMode => { UI.codexSortByDomain[domainId] = nextMode; } }
    });
    const select = shell.filtersDiv.querySelector(`[data-aw-codex-sort="${domainId}"]`);
    assert.ok(select, `${domainId} mounts the shared sort select`);
    assert.strictEqual(select.value, CODEX_SORT_DEFAULT, `${domainId} sort defaults to probability`);
    select.value = 'name_asc';
    select.onchange({});
    assert.strictEqual(UI.codexSortByDomain[domainId], 'name_asc', `${domainId} sort change persists`);
    updateWorkbenchFilterBar(shell, {
      visible: true, force: true, filterKey: `fixture:${domainId}`, controls: [],
      sort: { domainId, value: UI.codexSortByDomain[domainId], onChange: nextMode => { UI.codexSortByDomain[domainId] = nextMode; } }
    });
    assert.ok(shell.filterBtnsSpan._awKey.endsWith('|sort:name_asc'), `${domainId} filter cache key includes sort`);
    assert.strictEqual(shell.filtersDiv.children[shell.filtersDiv.children.length - 1], shell.searchInp, `${domainId} search remains final row`);
  }

  let reg;
  const customUi = { doc, codexOpen: true, codexDomain: 'custom_sort_fixture', codexTheme: 'journal', codexSortByDomain: {} };
  const customCtx = {
    UI: customUi, opts: { api: {} },
    requestRender: () => { if (reg && customUi.codexModal?._awShell) reg.renderActivePage(customUi.codexModal._awShell); }
  };
  reg = createCodexPageRegistry(customCtx);
  reg.registerPage({
    id: 'custom_sort_fixture', label: '排序夹具',
    units: {
      filters: { controls: [] },
      directory: { items: [{ id: 'b', title: 'Beta' }, { id: 'a', title: 'Alpha' }] },
      article: () => '<div class="aw-note-muted">fixture</div>'
    }
  });
  const modal = doc.createElement('div');
  customUi.codexModal = modal;
  const shell = ensureWorkbenchShell(modal, customCtx);
  reg.renderActivePage(shell);
  const customSort = shell.filtersDiv.querySelector('[data-aw-codex-sort="custom_sort_fixture"]');
  assert.ok(customSort, 'custom_* pages receive the shared sort control automatically');
  customSort.value = 'name_asc';
  customSort.onchange({});
  assert.strictEqual(customUi.codexSortByDomain.custom_sort_fixture, 'name_asc');
  const customListHtml = shell.bodyDiv.querySelector('.aw-codex-list').innerHTML;
  assert.ok(customListHtml.indexOf('Alpha') >= 0 && customListHtml.indexOf('Alpha') < customListHtml.indexOf('Beta'), 'custom_* directory reorders immediately after name_asc');
});

runTest('W3 R3.5 sort unit :: masked name sorting never leaks hidden titles', 'Unrevealed entries stay after revealed entries and retain catalog order in both name directions', () => {
  const entries = [
    { id: 'z', name: 'Zebra', revealed: false, category: '同大类' },
    { id: 'a', name: 'Alpha', revealed: false, category: '同大类' },
    { id: 'm', name: 'Middle', revealed: false, category: '同大类' },
    { id: 'r', name: 'Beta', revealed: true, category: '同大类' }
  ];
  const extractMeta = (entry, catalogIndex) => ({
    isRevealed: entry.revealed,
    publicTitle: entry.revealed ? entry.name : '',
    macroCategory: entry.category,
    catalogIndex
  });
  for (const mode of ['name_asc', 'name_desc']) {
    const sorted = sortCodexDirectoryEntries(entries, { mode, extractMeta });
    assert.deepStrictEqual(sorted.map(entry => entry.id), ['r', 'z', 'a', 'm']);
  }
  assert.deepStrictEqual(entries.map(entry => entry.id), ['z', 'a', 'm', 'r'], 'sorting never mutates the source array');
  assert.deepStrictEqual(CODEX_SORT_OPTIONS.map(([mode]) => mode), ['prob_desc', 'name_asc', 'name_desc', 'collected_first', 'source_order']);
  assert.strictEqual(normalizeCodexSortMode('invalid'), CODEX_SORT_DEFAULT);
});

runTest('W3 R3.5 sort unit :: codex-only entries stay last in every sort mode', 'codex-only outranks pinTop, collected, name and source order without mutating the catalog', () => {
  const entries = [
    { id: 'codex_pinned', title: 'AAA', codexOnly: true, pinTop: true, collected: true, probFrac: .99, catalogIndex: 0 },
    { id: 'zero', title: 'BBB', probFrac: 0, catalogIndex: 1 },
    { id: 'wild', title: 'CCC', probFrac: .2, catalogIndex: 2 },
    { id: 'codex_other', title: 'ZZZ', codexOnly: true, probFrac: .5, catalogIndex: 3 }
  ];
  const extractMeta = item => ({ codexOnly: item.codexOnly, pinTop: item.pinTop, isCollected: item.collected, isRevealed: true, publicTitle: item.title, probFrac: item.probFrac, inHerePool: item.probFrac > 0, catalogIndex: item.catalogIndex });
  for (const mode of ['prob_desc', 'name_asc', 'name_desc', 'collected_first', 'source_order']) {
    const sorted = sortCodexDirectoryEntries(entries, { mode, extractMeta });
    assert.deepStrictEqual(new Set(sorted.slice(-2).map(item => item.id)), new Set(['codex_pinned', 'codex_other']), mode + ' keeps codex-only entries at the end');
    assert.deepStrictEqual(entries.map(item => item.id), ['codex_pinned', 'zero', 'wild', 'codex_other'], mode + ' does not mutate source order');
  }
  assert.deepStrictEqual(sortCodexDirectoryEntries(entries, { mode: 'prob_desc', extractMeta }).slice(0, 2).map(item => item.id), ['wild', 'zero']);
});

runTest('W3 R3.5 sort unit :: grouped trees preserve group shell and membership', 'Only items inside each group are sorted; group order, counts, and identities remain stable', () => {
  const groups = [
    { id: 'g2', label: '第二组', items: [{ id: 'b', title: 'Beta' }, { id: 'a', title: 'Alpha' }] },
    { id: 'g1', label: '第一组', items: [{ id: 'd', title: 'Delta' }, { id: 'c', title: 'Charlie' }] }
  ];
  const sorted = sortCodexDirectoryGroups(groups, {
    mode: 'name_asc',
    extractMeta: (item, catalogIndex) => ({ isRevealed: true, publicTitle: item.title, catalogIndex })
  });
  assert.deepStrictEqual(sorted.map(group => group.id), ['g2', 'g1']);
  assert.deepStrictEqual(sorted.map(group => group.items.length), [2, 2]);
  assert.deepStrictEqual(sorted[0].items.map(item => item.id), ['a', 'b']);
  assert.deepStrictEqual(sorted[1].items.map(item => item.id), ['c', 'd']);
  assert.deepStrictEqual(groups[0].items.map(item => item.id), ['b', 'a']);
});

runTest('W3 V2.1 Frontend Unification :: admission badges, wake quota 11-item panel, silent ask-story dialog, native script button, covenant version re-sign & zero Demo', 'verifies §1 & §2 frontend unification contracts', () => {
  const { SCRIPT_VERSION } = require('../src/versioning');
  const { COVENANT_CLAUSES, AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP } = require('../src/devEditor');
  const { createInitialUiState, loadUiPrefs, isCovenantSignedForCurrentVersion } = require('../src/ui/host/domUtils');
  const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');
  const { createStudioCovenantHelper } = require('../src/ui/studio/covenantSubview');
  const { toggleCodexCue, isCodexCueActive, askCodexInStory } = require('../src/ui/host/overlayManager');

  // 1. Covenant clauses, dedication, and versioned re-sign
  assert.strictEqual(AUTHOR_DEDICATION.line1, '你已经可以在我们的世界留下足迹，这里是你的第一个舞台。');
  assert.strictEqual(AUTHOR_DEDICATION.line2, '请带着爱去创作吧。');
  assert.strictEqual(AUTHOR_DEDICATION.author, '蛋黄鸟派 & 鼠鼠剧终');
  assert.strictEqual(COVENANT_CLAUSES[0].title, '尊重原著与双创作者署名');
  assert.ok(COVENANT_AUTHOR_TIP.includes('本《阿斯塔利亚 · 世界》相关内容及后续更新将不再更新'));

  const uiVerTest = createInitialUiState('『』');
  const fakeHostOldVer = {
    localStorage: {
      getItem: () => JSON.stringify({ covenantSigned: true, covenantSignedVersion: '1.9.0' }),
      setItem: () => {}
    }
  };
  loadUiPrefs(fakeHostOldVer, uiVerTest, {});
  assert.strictEqual(uiVerTest.covenantSigned, false, 'stale covenantSignedVersion forces re-signing on new release');
  assert.strictEqual(isCovenantSignedForCurrentVersion(uiVerTest), false);

  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const covHelper = createStudioCovenantHelper({ UI: uiVerTest, savePrefs: () => {} });
  const covBody = doc.createElement('div');
  covHelper.renderCovenantPane({ bodyDiv: covBody });
  assert.ok(covBody.innerHTML.includes('《阿斯塔利亚 · 世界共创公约》'));
  assert.ok(covBody.innerHTML.includes('喜欢这份内容的话，记得给我们的帖子和创意工坊版本点个心！这很重要！'));

  // 2. 5-domain monster id !== codexId cue symmetry & silent ask-story dialog
  const cueRows = [];
  const monsterEntry = { id: '99337', codexId: 'creature:苔背芽兽', name: '苔背芽兽', subkind: 'monster', domain: 'creature' };
  const cueApi = {
    domains: { getCatalog: id => (id === 'creature' ? { all: [monsterEntry] } : { all: [] }) },
    injection: {
      getNextTurnCues: () => cueRows.filter(r => r.status !== 'consumed'),
      queueNextTurnCue: cue => {
        cueRows.push({ ...cue, entryId: monsterEntry.codexId, status: 'queued', deliveryId: 'deliv:1' });
        return { ok: true, changed: true };
      },
      prepareNextTurnCues: () => cueRows.filter(r => r.status !== 'consumed'),
      ackNextTurnCues: ids => {
        cueRows.forEach(r => { if (ids.includes(r.deliveryId)) r.status = 'consumed'; });
        return {};
      }
    }
  };
  const cueOpts = { api: cueApi, getPureChassisMode: () => false };
  assert.strictEqual(toggleCodexCue(uiVerTest, cueOpts, 'creature', monsterEntry.codexId, 'monster'), true);
  assert.strictEqual(isCodexCueActive(cueOpts, 'creature', monsterEntry.codexId, 'monster'), true, 'monster cue active when entry.id !== entry.codexId');
  assert.strictEqual(toggleCodexCue(uiVerTest, cueOpts, 'creature', monsterEntry.codexId, 'monster'), false, 'monster cue cleanly toggles off');
  assert.strictEqual(isCodexCueActive(cueOpts, 'creature', monsterEntry.codexId, 'monster'), false);

  uiVerTest.codexModal = modal;
  assert.strictEqual(askCodexInStory(uiVerTest, cueOpts, { domain: 'creature', id: monsterEntry.codexId, subkind: 'monster', name: '苔背芽兽' }), true);
  const askDialog = modal.querySelector('[data-aw-codex-ask-dialog="1"]');
  assert.ok(askDialog, 'askCodexInStory opens lightweight in-modal ask dialog');
  const askInput = askDialog.querySelector('[data-aw-codex-ask-input="1"]');
  askInput.value = '请问向导哪里见过苔背芽兽？';
  askDialog.querySelector('[data-aw-codex-ask-submit="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(modal.querySelector('[data-aw-codex-ask-dialog="1"]'), null, 'submitting ask dialog closes dialog');
  assert.ok(cueApi.injection.getNextTurnCues().some(r => r.question && r.question.includes('请问向导哪里见过苔背芽兽？')));

  // 3. Master Control 12-item aw_wake_quota_v1 panel (including capBook) & conflict error handling
  let quotaState = {
    version: 1,
    revision: 2,
    greenLightScanFloors: 4,
    greenLightScanCharsPerFloor: 3000,
    greenLightCooldownTurns: 2,
    greenLightAllowAliases: true,
    greenLightMaxTotal: 4,
    greenLightTokenBudget: 800,
    capPlant: 2,
    capMaterial: 2,
    capBook: 2,
    companionMaxPerTurn: 2,
    capMonsterBlue: 2,
    capWeatherPheno: 1
  };
  let simulateConflict = false;
  let debugEnabledState = false;
  let lastDebugReport = null;
  const masterListeners = [];
  const masterOpts = {
    api: {
      debug: {
        getLastTurnReport: () => lastDebugReport,
        diag: () => ({ enabled: debugEnabledState, lastTurn: lastDebugReport ? { revision: lastDebugReport.revision, floor: lastDebugReport.floor, timestamp: lastDebugReport.timestamp, totals: lastDebugReport.totals } : null })
      },
      store: {
        getWakeQuotaConfig: () => quotaState,
        setWakeQuotaConfig: async (patch, { expectedRevision } = {}) => {
          if (simulateConflict) {
            const err = new Error('唤醒配额已被其他面板更新，请刷新后重试');
            err.code = 'WAKE_QUOTA_CONFLICT';
            throw err;
          }
          quotaState = Object.assign({}, quotaState, patch, { revision: (expectedRevision || 0) + 1 });
          return quotaState;
        },
        resetWakeQuotaConfig: async () => {
          quotaState = Object.assign({}, quotaState, { greenLightScanFloors: 4, revision: quotaState.revision + 1 });
          return quotaState;
        },
        getLastTurnDebugReport: () => lastDebugReport,
        getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true, debugInjectionLog: debugEnabledState }),
        patchPrefs: async partial => {
          if (partial && Object.prototype.hasOwnProperty.call(partial, 'debugInjectionLog')) {
            debugEnabledState = partial.debugInjectionLog === true;
          }
          masterListeners.forEach(fn => fn(['prefs']));
          return { pureChassis: false, occultSystemEnabled: true, debugInjectionLog: debugEnabledState };
        },
        subscribe: (_topics, fn) => {
          masterListeners.push(fn);
          return () => {};
        }
      }
    }
  };
  const masterCtx = { UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'master' }), opts: masterOpts };
  const masterShell = ensureWorkbenchShell(modal, masterCtx);
  const masterPage = createMasterControlCodexPage(masterCtx);
  masterPage.render(masterCtx, masterShell, {}, { domainChanged: true });
  const quotaInputs = masterShell.bodyDiv.querySelectorAll('[data-aw-wake-quota]');
  assert.strictEqual(quotaInputs.length, 12, 'master control renders all 12 wake quota controls including capBook');
  const capBookInput = masterShell.bodyDiv.querySelector('[data-aw-wake-quota="capBook"]');
  assert.ok(capBookInput && capBookInput.value === '2', 'master control renders capBook input defaulting to 2');
  const debugDetails = masterShell.bodyDiv.querySelector('[data-aw-debug-audit-details="1"]');
  assert.ok(debugDetails && !debugDetails.hasAttribute('open'), 'developer debug audit details is collapsed by default');
  const debugToggle = masterShell.bodyDiv.querySelector('[data-aw-debug-injection-toggle="1"]');
  assert.ok(debugToggle && debugToggle.textContent === '已关闭', 'debug injection toggle defaults to 已关闭');
  assert.ok(masterShell.bodyDiv.querySelector('[data-aw-debug-report-empty="1"]'), 'renders null report empty state hint');

  return Promise.resolve(debugToggle.onclick({ stopPropagation() {} })).then(() => {
    assert.strictEqual(debugEnabledState, true, 'clicking debug toggle calls patchPrefs({ debugInjectionLog: true })');
    const toggledBtn = masterShell.bodyDiv.querySelector('[data-aw-debug-injection-toggle="1"]');
    assert.strictEqual(toggledBtn.textContent, '已开启', 'debug toggle updates to 已开启');
    lastDebugReport = {
      revision: 3,
      timestamp: '2026-04-04T12:00:00.000Z',
      floor: 5,
      coord: { place: '奥古斯丁·白曜城', month: 4, season: '春', periodLabel: '夜', macroWeather: '晴朗', occultEnabled: true },
      totals: { delivered: 1, skipped: 1, greenLightHits: 1, scanWarnings: 1, poolCandidates: 2, poolDraws: 1, injectedPayloads: 1, estimatedChars: 42, estimatedTokens: 20 },
      delivered: [{ domain: 'weather', name: '极光爆发', channel: 'random_pool', slotId: 'astaria_weather_inject', reason: '随机池加权抽中', estimatedChars: 42, estimatedTokens: 20 }],
      poolDraws: [{ domain: 'weather', channel: 'macro', outcome: 'picked', roll: 0.12, picked: ['极光爆发'], candidates: [{ id: '极光爆发', name: '极光爆发', weight: 1, probability: 0.5, picked: true, reason: '抽中' }] }],
      poolCandidates: [{ id: '极光爆发', name: '极光爆发', domain: 'weather', weight: 1, probability: 0.5, picked: true, reason: '抽中' }],
      greenLightHits: [{ term: '月光银矿', floor: 4, source: 'chat', status: 'delivered' }],
      skipped: [{ domain: 'weather', name: '天帷大彗', reason: 'codex_only' }],
      scanWarnings: [{ uid: 0, name: '测试条目', code: 'W3_DOSSIER_INDENT_RECOVERED', message: '缩进已恢复' }],
      injectedPayloads: [{ slotId: 'astaria_weather_inject', varKey: 'astaria_weather_inject', label: '天象主槽', text: '<weather_current>极光爆发</weather_current>', blocks: [{ section: 'weather', text: '<weather_current>极光爆发</weather_current>' }], estimatedChars: 42, estimatedTokens: 20 }]
    };
    masterListeners.forEach(fn => fn(['debug']));
    assert.ok(masterShell.bodyDiv.querySelector('[data-aw-debug-sec="summary"]'), 'renders debug summary section');
    assert.ok(masterShell.bodyDiv.querySelector('[data-aw-debug-sec="delivered"]').textContent.includes('极光爆发'), 'renders delivered section');
    assert.ok(masterShell.bodyDiv.querySelector('[data-aw-debug-sec="pools"]').textContent.includes('roll=0.12'), 'renders pools section');
    assert.ok(masterShell.bodyDiv.querySelector('[data-aw-debug-sec="warnings"]').textContent.includes('W3_DOSSIER_INDENT_RECOVERED'), 'renders warnings section');
    assert.ok(masterShell.bodyDiv.querySelector('[data-aw-debug-sec="payloads"]').textContent.includes('<weather_current>极光爆发</weather_current>'), 'renders payloads section');
    const copyBtn = masterShell.bodyDiv.querySelector('[data-aw-debug-copy-report="1"]');
    return Promise.resolve(copyBtn.onclick({ stopPropagation() {} }));
  }).then(() => {
    assert.ok(masterCtx.UI._lastCopiedDebugReportJson.includes('"极光爆发"'), 'copy report button serializes TurnDebugReport JSON');
    simulateConflict = true;
    return Promise.resolve(masterShell.bodyDiv.querySelector('[data-aw-wake-quota-save="1"]').onclick({ stopPropagation() {} }));
  }).then(() => {
    assert.strictEqual(masterCtx.UI.wakeQuotaStatusErr, true, 'WAKE_QUOTA_CONFLICT reports real error state');
    assert.ok(masterCtx.UI.wakeQuotaStatusMsg.includes('WAKE_QUOTA_CONFLICT'), 'status message includes WAKE_QUOTA_CONFLICT');

    // Step 32: Real worldbook phenomena v2GeoScope region hint & location filter verification
    const wbRows = Object.values(require('../worldbooks/世界的世界书.json').entries);
    const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
    const { getEffectiveGeo } = require('../src/effectiveGeo');
    const effGeo = getEffectiveGeo();
    const realPhenoEntries = parsePhenomenaEntries(wbRows, { effectiveGeo: effGeo });
    const bingchuan = realPhenoEntries.find(e => e.name === '冰川消融');
    const shahai = realPhenoEntries.find(e => e.name === '沙海融化');
    assert.ok(bingchuan && shahai, 'finds 冰川消融 and 沙海融化 in 世界的世界书.json');
    const phenoCtx = {
      UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'phenology', phenologySelectedId: bingchuan.id, phenologyBrowseAll: false }),
      opts: {
        api: {
          environment: { getEffectiveGeo: () => effGeo },
          domains: {
            getCatalog: () => ({ all: realPhenoEntries, enabled: realPhenoEntries }),
            getEvaluatedState: () => ({ entries: realPhenoEntries, picked: null, eligible: realPhenoEntries.filter(entry => entry.name === '沙海融化') })
          },
          codex: { getDomainCodex: () => ({ unlocked: {} }) },
          store: { getPrefs: () => ({ pureChassis: false }), getSnapshot: () => ({ location: { regionId: 'sahra', subRegionId: 'sahra_dunes' } }) }
        }
      }
    };
    const phenoShell = ensureWorkbenchShell(modal, phenoCtx);
    const phenoPage = createPhenologyCodexPage(phenoCtx);
    const phenoState = { selectedId: bingchuan.id, filterValues: { volume: 'all', valence: 'all', severity: 'all', trend: 'all' }, hereOnly: false, browseAll: false };
    phenoPage.render(phenoCtx, phenoShell, phenoState, { domainChanged: true });
    const maskHintEl = phenoShell.bodyDiv.querySelector('[data-aw-pheno-mask-hint="1"]');
    assert.ok(maskHintEl && !maskHintEl.textContent.includes('全大陆广域') && !maskHintEl.textContent.includes('全大陆多数大区'), `冰川消融 must not be mislabeled as 全大陆广域: ${maskHintEl && maskHintEl.textContent}`);
    assert.ok(maskHintEl.textContent.includes('诺斯加德') || maskHintEl.textContent.includes('永冻冰原'), `冰川消融 displays its real regions/subregions: ${maskHintEl.textContent}`);

    // Verify location filter (onlyHere at sahra_dunes includes 沙海融化 and excludes 冰川消融)
    phenoState.onlyHere = true;
    phenoCtx.UI.phenologyOnlyHere = true;
    phenoState.browseAll = true;
    phenoCtx.UI.phenologyBrowseAll = true;
    phenoCtx.UI.snapshot = { location: { regionId: 'sahra', subRegionId: 'sahra_dunes' } };
    phenoPage.render(phenoCtx, phenoShell, phenoState, { forceRebuild: true });
    const listHtml = phenoShell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
    assert.ok(listHtml.includes(shahai.name) && !listHtml.includes(bingchuan.name), 'onlyHere at sahra_dunes includes 沙海融化 and excludes 冰川消融');
  });
});

runTest('W3 R2 Frontend Polish :: 36 unique vector SVG stickers, color/mono SVG toggle, fbook reset & minimal badge, bracket box surfaced, dynamic window bounds, and character script unload teardown', 'verifies all 9 R2 frontend polish items', () => {
  const { ICON_COLORS, UI_ICON_PATHS, SVG_PATHS, renderWeatherIcon, renderUiIcon } = require('../src/icons');
  const { MB_STICKER_PACKS } = require('../src/memoBook');
  const { bootAstariaWeather } = require('../src/main');
  const { createInitialUiState, loadUiPrefs } = require('../src/ui/host/domUtils');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');

  // 1. Original 676a92e color SVG restored + mono toggle + 36 unique sticker vector SVG paths
  assert.notStrictEqual(ICON_COLORS.sun, 'currentColor', 'ICON_COLORS.sun restored to color hex');
  assert.strictEqual(ICON_COLORS.comet, '#fbbf24', 'ICON_COLORS.comet defined');
  const colorSvg = renderWeatherIcon('sun', 'svg', 16);
  const monoSvg = renderWeatherIcon('sun', 'mono', 16);
  assert.ok(colorSvg.includes(`stroke="${ICON_COLORS.sun}"`), 'svg mode renders colored stroke');
  assert.ok(monoSvg.includes('stroke="currentColor"'), 'mono mode renders currentColor stroke');

  const allStickerItems = [
    ...MB_STICKER_PACKS.wiki.items,
    ...MB_STICKER_PACKS.mood.items,
    ...MB_STICKER_PACKS.travel.items
  ];
  assert.strictEqual(allStickerItems.length, 36, '36 stickers across 3 packs');
  const iconKeys = allStickerItems.map(it => it.iconKey);
  const renderedPaths = iconKeys.map(k => UI_ICON_PATHS[k] || SVG_PATHS[k]);
  assert.strictEqual(new Set(iconKeys).size, 36, 'all 36 sticker iconKeys are 100% distinct');
  assert.strictEqual(new Set(renderedPaths).size, 36, 'all 36 sticker SVG paths are 100% distinct');
  assert.ok(renderedPaths.every(p => p && p !== UI_ICON_PATHS.material_crystal), 'zero stickers fall back to pentagon material_crystal');
  assert.ok(renderUiIcon('sun', 16).includes(SVG_PATHS.sun), 'renderUiIcon falls back to SVG_PATHS when key is in SVG_PATHS');

  // 2. Master control: fbook-reset & fbook-style & icon-mode bound on initial render, bracket box surfaced in entry card
  const doc = createMockDocument();
  const modal = doc.createElement('div');
  modal.id = '__aw_codex_modal__';
  doc.body.appendChild(modal);
  let resetCalled = 0;
  const masterUI = Object.assign(createInitialUiState('『』'), {
    doc,
    codexModal: modal,
    codexOpen: true,
    codexDomain: 'master',
    codexBookPos: { xRatio: 0.25, yRatio: 0.35, side: 'left', docked: false }
  });
  const masterCtx = {
    UI: masterUI,
    opts: { api: { store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }), subscribe: () => () => {} } } },
    hudRegistry: {
      resetBookPosition: c => {
        resetCalled++;
        c.UI.codexBookPos = { xRatio: null, yRatio: 0.72, side: 'right', docked: false };
      },
      syncHostCodexShortcuts: () => {}
    },
    savePrefs: () => {}
  };
  const masterShell = ensureWorkbenchShell(modal, masterCtx);
  const masterPage = createMasterControlCodexPage(masterCtx);
  masterPage.render(masterCtx, masterShell, {}, { domainChanged: true });

  const entryCard = masterShell.bodyDiv.querySelector('[data-aw-master-card="entry"]');
  assert.ok(entryCard && entryCard.querySelector('[data-aw-bracket-box="1"]'), '正文天象识别框 is surfaced directly inside the open 入口与界面 card');
  const fbookResetBtn = masterShell.bodyDiv.querySelector('[data-aw-fbook-reset="1"]');
  assert.ok(fbookResetBtn && typeof fbookResetBtn.onclick === 'function', '[data-aw-fbook-reset] is bound on initial render');
  fbookResetBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(resetCalled, 1, 'clicking [data-aw-fbook-reset] invokes resetBookPosition');
  assert.strictEqual(masterUI.codexBookPos.xRatio, null, 'codexBookPos reset to default right position');

  const minStyleBtn = masterShell.bodyDiv.querySelector('[data-aw-fbook-style="minimal"]');
  assert.ok(minStyleBtn && typeof minStyleBtn.onclick === 'function', '[data-aw-fbook-style="minimal"] is bound');
  minStyleBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(masterUI.fbookStyle, 'minimal', 'fbookStyle switches to minimal');

  const monoModeBtn = masterShell.bodyDiv.querySelector('[data-aw-icon-mode="mono"]');
  assert.ok(monoModeBtn && typeof monoModeBtn.onclick === 'function', '[data-aw-icon-mode="mono"] is bound');
  monoModeBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(masterUI.iconMode, 'mono', 'iconMode switches to mono');

  // 3. Dynamic window bounds (no 540px hard cap in loadUiPrefs)
  const stMap = new Map([['__astaria_weather_prefs__', JSON.stringify({ cardWidth: 680, subRegWidth: 720, settingsWidth: 640, fbookStyle: 'minimal', iconMode: 'mono' })]]);
  const hostWithPrefs = { localStorage: { getItem: k => stMap.get(k) || null, setItem: (k, v) => stMap.set(k, v) } };
  const loadedUI = createInitialUiState('『』');
  loadUiPrefs(hostWithPrefs, loadedUI, {});
  assert.strictEqual(loadedUI.cardWidth, 680, 'cardWidth > 540 is preserved without 540px hard cap');
  assert.strictEqual(loadedUI.subRegWidth, 720, 'subRegWidth > 560 is preserved');
  assert.strictEqual(loadedUI.fbookStyle, 'minimal', 'fbookStyle persists');
  assert.strictEqual(loadedUI.iconMode, 'mono', 'iconMode mono persists');

  // 4. Character script unload (pagehide / unload) teardown cleans TOP.document without harming a newer instance
  const topDoc = createMockDocument();
  const charListeners = {};
  const topWindow = {
    document: topDoc,
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  topDoc.defaultView = topWindow;
  const charFrameEl = { isConnected: true };
  const charScriptHost = {
    top: topWindow,
    parent: topWindow,
    document: topDoc,
    frameElement: charFrameEl,
    addEventListener: (ev, fn) => { (charListeners[ev] = charListeners[ev] || []).push(fn); },
    removeEventListener: (ev, fn) => { charListeners[ev] = (charListeners[ev] || []).filter(f => f !== fn); },
    getVariables: () => ({}),
    replaceVariables: () => {},
    insertOrAssignVariables: () => ({}),
    getChatMessages: () => [],
    getLastMessageId: () => 0
  };
  bootAstariaWeather(charScriptHost);
  // Simulate mounted nodes in topDoc
  const dummyBook = topDoc.createElement('button');
  dummyBook.id = '__aw_codex_floating_book__';
  topDoc.body.appendChild(dummyBook);
  const dummyModal = topDoc.createElement('div');
  dummyModal.id = '__aw_codex_modal__';
  topDoc.body.appendChild(dummyModal);
  assert.ok(topDoc.getElementById('__aw_codex_floating_book__') && topDoc.getElementById('__aw_codex_modal__'), 'nodes mounted before pagehide');

  // Fire pagehide on character script host
  (charListeners.pagehide || []).slice().forEach(fn => fn());
  assert.strictEqual(topDoc.getElementById('__aw_codex_floating_book__'), null, 'pagehide removes floating book from TOP.document');
  assert.strictEqual(topDoc.getElementById('__aw_codex_modal__'), null, 'pagehide removes codex modal from TOP.document');
  assert.strictEqual(topWindow.__astariaActiveToken, null, 'active token cleared on character script unload');
});

runTest('W3 frontend slimming :: shared codex detail actions bind once without double-binding title masks', 'Weather, phenology, creature and declarative pages share one reversible action binder', () => {
  const { bindCodexDetailActions } = require('../src/ui/units/loreArticleUnit');
  const doc = createMockDocument();
  const reader = doc.createElement('div');
  reader.innerHTML = `
    <button data-aw-codex-peek-entry="1"></button>
    <button data-aw-codex-rehide-entry="1"></button>
    <button data-aw-codex-ask-story="1"></button>
    <button data-aw-codex-share-story="1"></button>
    <button data-aw-codex-fragment="scene"></button>
    <button data-aw-creature-fragment="ability_0" data-aw-creature-title-mask="1"></button>
    <button data-aw-weather-manual-record="1"></button>
    <button data-aw-pheno-fragment-reset="entry"></button>`;
  const calls = [];
  let renders = 0;
  bindCodexDetailActions(reader, {
    UI: {}, opts: {}, domain: 'phenology', entryId: 'p:1', name: '测试现象',
    fragmentSelector: '[data-aw-codex-fragment], [data-aw-creature-fragment]',
    onRender: () => { renders++; },
    onPeek: () => calls.push('peek'),
    onRehide: () => calls.push('rehide'),
    onAsk: () => calls.push('ask'),
    onShare: () => calls.push('share'),
    onFragment: () => calls.push('fragment'),
    onTitleMask: () => calls.push('title'),
    onManualRecord: () => calls.push('manual'),
    onReset: () => calls.push('reset'),
    illustration: false,
    crossLinks: false
  });
  reader.querySelector('[data-aw-codex-peek-entry="1"]').onclick({ stopPropagation() {} });
  reader.querySelector('[data-aw-codex-rehide-entry="1"]').onclick({ stopPropagation() {} });
  reader.querySelector('[data-aw-codex-ask-story="1"]').onclick({ stopPropagation() {} });
  reader.querySelector('[data-aw-codex-share-story="1"]').onclick({ stopPropagation() {} });
  reader.querySelector('[data-aw-codex-fragment="scene"]').onclick({ stopPropagation() {} });
  reader.querySelector('[data-aw-weather-manual-record="1"]').onclick({ stopPropagation() {} });
  reader.querySelector('[data-aw-pheno-fragment-reset="entry"]').onclick({ stopPropagation() {} });
  assert.deepStrictEqual(calls, ['peek', 'rehide', 'ask', 'share', 'fragment', 'manual', 'reset']);
  assert.strictEqual(renders, 7);
  const titleMask = reader.querySelector('[data-aw-creature-title-mask="1"]');
  assert.strictEqual(typeof titleMask.onclick, 'function');
  titleMask.onclick({ stopPropagation() {} });
  assert.strictEqual(calls[calls.length - 1], 'title', 'title mask uses its own handler instead of the fragment handler');
});

runTest('Post-slim closure gate :: confirm dialog Esc/backdrop, dynamic resize signs, radar viewBox, 5-layer units purity', 'All P0-P2 frontend invariants hold', () => {
  const fs = require('fs');
  const path = require('path');
  const { openCodexConfirmDialog } = require('../src/ui/host/overlayManager');
  const { bindUnifiedResizeGrip } = require('../src/ui/host/gestureKit');

  const unitFiles = fs.readdirSync(path.join(__dirname, '../src/ui/units'));
  assert.ok(!unitFiles.includes('weatherCodexAdapter.js') && !unitFiles.includes('phenologyCodexAdapter.js') && !unitFiles.includes('creatureResourceCodexUnit.js'));
  const uiLines = fs.readFileSync(path.join(__dirname, '../src/ui.js'), 'utf8').split(/\r?\n/).length;
  assert.ok(uiLines < 180, `src/ui.js stays < 180 lines (actual ${uiLines})`);

  const radarHtml = renderNDimViewHtml({
    renderer: 'polygon-radar',
    dimensions: [
      { label: '生境安全', current: 80, min: 40, max: 100, ok: true },
      { label: '魔力浓度', current: 65, min: 30, max: 90, ok: true },
      { label: '气候剧烈', current: 25, min: 0, max: 50, ok: true }
    ]
  });
  assert.ok(radarHtml.includes('overflow:visible') && radarHtml.includes('padding:0 22px'));

  const doc = createMockDocument();
  const modal = doc.createElement('div');
  const staleDialog = doc.createElement('div');
  staleDialog.isConnected = false;
  const UI = { doc, codexModal: modal, codexConfirmDialog: staleDialog };
  openCodexConfirmDialog(UI, { message: '测试重置', onAccept: () => {} });
  assert.ok(UI.codexConfirmDialog && UI.codexConfirmDialog !== staleDialog, 'stale disconnected confirm dialog self-heals');
  UI.codexConfirmDialog.onclick({ target: UI.codexConfirmDialog, stopPropagation() {} });
  assert.strictEqual(UI.codexConfirmDialog, null, 'clicking confirm overlay backdrop dismisses dialog');

  const box = doc.createElement('div');
  box.style.left = '12px';
  box.style.top = '12px';
  const grip = doc.createElement('div');
  let resized = null;
  bindUnifiedResizeGrip(grip, box, {
    doc,
    minW: 100,
    minH: 80,
    getSize: () => ({ width: 200, height: 150 }),
    onResize: sz => { resized = sz; }
  });
  box.style.left = 'auto';
  box.style.right = '12px';
  grip.onpointerdown({ button: 0, pointerId: 1, clientX: 300, clientY: 200, preventDefault() {}, stopPropagation() {} });
  doc._listeners?.pointermove?.forEach(fn => fn({ pointerId: 1, clientX: 260, clientY: 230 }));
  doc._listeners?.pointerup?.forEach(fn => fn({ pointerId: 1, clientX: 260, clientY: 230 }));
  if (resized) {
    assert.strictEqual(resized.width, 240, 'after flipping to right-anchored, dragging left (-40px) expands width');
  }
  assert.ok(!box.style.getPropertyValue?.('--aw-window-width'), 'onResize without setSize does not write inline --aw-window-width');
});

runTest('Stage 1 sync :: occult system defaults off across master, plant, material, and creature codex pages', 'Missing configuration is false; only explicit true enables occult sections', () => {
  const { createInitialUiState } = require('../src/ui/host/domUtils');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { createMaterialCodexPage } = require('../src/ui/pages/materialCodexPage');
  const { creatureResourceReadOccultEnabledFlag } = require('../src/ui/units/creatureResourceUnit');
  const { w3ReadEntity } = require('../src/loreScanner');

  assert.strictEqual(creatureResourceReadOccultEnabledFlag({}, {}), false, 'resource reader defaults to false without configuration');
  assert.strictEqual(creatureResourceReadOccultEnabledFlag({ store: { getOccultSystemEnabled: () => undefined } }, {}), false, 'undefined store getter is not treated as enabled');
  assert.strictEqual(creatureResourceReadOccultEnabledFlag({}, { getOccultSystemEnabled: () => true }), true, 'explicit opts getter true enables the resource reader');
  assert.strictEqual(creatureResourceReadOccultEnabledFlag({ store: { getPrefs: () => ({ occultSystemEnabled: true }) } }, {}), true, 'explicit prefs true enables the resource reader');

  const renderMasterOccultButton = prefs => {
    const doc = createMockDocument();
    doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
    const modal = doc.createElement('div');
    doc.body.appendChild(modal);
    const ctx = {
      UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'master' }),
      opts: { api: { store: { getPrefs: () => prefs, subscribe: () => () => {} } } }
    };
    const shell = ensureWorkbenchShell(modal, ctx);
    createMasterControlCodexPage(ctx).render(ctx, shell, {}, { domainChanged: true });
    return shell.bodyDiv.querySelector('[data-aw-occult="1"]');
  };
  const masterOff = renderMasterOccultButton({ pureChassis: false });
  assert.ok(masterOff && masterOff.textContent === '已关闭' && !masterOff.classList.contains('aw-mod-toggle--on'), 'master occult toggle defaults off when prefs omit the flag');
  const masterOn = renderMasterOccultButton({ pureChassis: false, occultSystemEnabled: true });
  assert.ok(masterOn && masterOn.textContent === '已开启' && masterOn.classList.contains('aw-mod-toggle--on'), 'master occult toggle is on only for explicit true');

  const plant = w3ReadEntity({
    uid: 921,
    comment: '[DLC][植物][星辉试植草]',
    content: '植物-星辉试植草:\n  植物分类: 超凡魔法植物-试植草\n  品质与层级: 优良（对应第二层级）\n  出现大区: 诺斯加德\n  核心定义: 测试植物。\n  性质与神秘学定性: 植物神秘学内容'
  });
  const material = w3ReadEntity({
    uid: 922,
    comment: '[DLC][材料][星辉试矿晶]',
    content: '材料-星辉试矿晶:\n  材料分类: 超凡矿物-试矿晶\n  品质与层级: 精良（对应第三层级）\n  出现大区: 诺斯加德\n  核心定义: 测试材料。\n  性质与神秘学定性: 材料神秘学内容'
  });
  const monster = {
    codexId: 'm_occult_stage1', id: 'm_occult_stage1', name: '星辉试魔物', subdomain: 'monster', category: '自然',
    classification: '自然魔物-试魔物', lifeLevel: { min: 2, max: 2 }, lifeLevels: [2], rarityLabel: '常见', geography: { regionIds: [] },
    fragments: [{ key: 'occultProperty', label: '性质与神秘学定性', group: 'field', name: '', text: '魔物神秘学内容' }]
  };

  const renderCodexBody = (kind, prefs) => {
    const doc = createMockDocument();
    doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
    const modal = doc.createElement('div');
    doc.body.appendChild(modal);
    const UI = {
      doc, codexModal: modal, codexTheme: 'journal', plantPeekFields: new Set(), materialPeekFields: new Set(),
      creatureCodex: {
        subkind: kind === 'plant' ? 'plant' : 'monster', category: 'all', level: 'all', status: 'all', rarity: 'all',
        search: '', selected: '', browseAll: true, radarOpen: false, chatRevision: 1, peekEntry: '', peekFields: new Set()
      }
    };
    const api = {
      domains: {
        getCatalog: domain => domain === 'material'
          ? { all: [material], enabled: [material], plants: [plant] }
          : { all: kind === 'plant' ? [plant] : [monster, plant], plants: [plant] },
        getEvaluatedState: () => ({
          enabled: true, entries: [monster], plants: [plant], materials: [material],
          rows: monster ? [{ entry: monster, probability: 0.1, weight: 1, totalWeight: 1, poolGatePct: 34, passCount: 1, axes: { safety: { current: 50, min: 0, max: 100, ok: true }, mana: { current: 50, min: 0, max: 100, ok: true }, intensity: { current: 50, min: 0, max: 100, ok: true } }, gates: [], environment: {}, tips: [] }] : [],
          unlocked: { [monster.codexId]: true }, poolSummary: { poolGateMode: 'wild', poolGatePct: 34, passCount: 1 }
        })
      },
      codex: { getDomainCodex: () => ({ unlocked: {}, seen: [], fragmentLights: {} }) },
      pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }), setItemMode: () => {}, toggleItemMuted: () => {} },
      injection: { getNextTurnCues: () => [] },
      store: { getPrefs: () => prefs }
    };
    const ctx = { UI, opts: { api }, renderCodexModal: () => {} };
    const shell = ensureWorkbenchShell(modal, ctx);
    if (kind === 'material') {
      const page = createMaterialCodexPage(ctx);
      const state = page.initialState();
      state.browseAll = true;
      page.render(ctx, shell, state, { domainChanged: true });
    } else {
      createCreatureCodexPage(ctx).render(ctx, shell, {}, { domainChanged: true });
    }
    return shell.bodyDiv.innerHTML;
  };

  for (const kind of ['plant', 'material', 'monster']) {
    const offHtml = renderCodexBody(kind, { pureChassis: false });
    assert.ok(!offHtml.includes('性质与神秘学定性'), `${kind} codex omits occult section when configuration is missing`);
    const onHtml = renderCodexBody(kind, { pureChassis: false, occultSystemEnabled: true });
    assert.ok(onHtml.includes('性质与神秘学定性'), `${kind} codex renders occult section for explicit true`);
  }
});

runTest('Stage 1 sync :: master wake quota accepts 4000 token ceiling and saves 3600 unchanged', 'Wake quota panel exposes the widened range and submits the entered numeric value', () => {
  const { createInitialUiState } = require('../src/ui/host/domUtils');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  let quota = {
    version: 1, revision: 1, greenLightScanFloors: 4, greenLightScanCharsPerFloor: 3000,
    greenLightCooldownTurns: 2, greenLightAllowAliases: true, greenLightMaxTotal: 4,
    greenLightTokenBudget: 800, capPlant: 2, capMaterial: 2, companionMaxPerTurn: 2,
    capMonsterBlue: 2, capWeatherPheno: 1
  };
  let savedPatch = null;
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'master' }),
    opts: {
      api: {
        store: {
          getPrefs: () => ({ pureChassis: false, occultSystemEnabled: true }),
          subscribe: () => () => {},
          getWakeQuotaConfig: () => quota,
          setWakeQuotaConfig: (patch, options) => {
            savedPatch = patch;
            quota = Object.assign({}, quota, patch, { revision: (options.expectedRevision || 0) + 1 });
            return Promise.resolve(quota);
          }
        }
      }
    }
  };
  const shell = ensureWorkbenchShell(modal, ctx);
  const querySelectorAll = shell.bodyDiv.querySelectorAll.bind(shell.bodyDiv);
  shell.bodyDiv.querySelectorAll = selector => selector === 'input[data-aw-wake-quota]'
    ? querySelectorAll('[data-aw-wake-quota]').filter(el => el.tagName === 'INPUT')
    : querySelectorAll(selector);
  createMasterControlCodexPage(ctx).render(ctx, shell, {}, { domainChanged: true });
  assert.ok(shell.bodyDiv.innerHTML.includes('Token预算 (200-4000)'), 'master renders the 200-4000 token label');
  const input = shell.bodyDiv.querySelector('[data-aw-wake-quota="greenLightTokenBudget"]');
  assert.ok(input && /max="4000"[^>]*data-aw-wake-quota="greenLightTokenBudget"/.test(shell.bodyDiv.innerHTML), 'token budget input has max=4000');
  assert.strictEqual(input.value, '800', 'token budget default remains 800');
  input.value = '3600';
  input.oninput({ stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-wake-quota-save="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(savedPatch.greenLightTokenBudget, 3600, 'saving submits the entered 3600 value unchanged');
});

runTest('Stage 5 :: live ephemeris map rendering', 'renders benchmark, three moons and real bodies; missing ephemeris keeps five slots without legacy hints', () => {
  const { createMapVeilAndFx } = require('../src/ui/map/mapVeilAndFx');
  const doc = createMockDocument();
  const phenology = {
    slots: Object.fromEntries([
      ['heat', { value: 12, label: '炽暖蓄压' }], ['cold', { value: 8, label: '严寒蓄压' }],
      ['drought', { value: 5, label: '旱燥蓄压' }], ['mana', { value: 18, label: '魔力蓄压' }],
      ['imbalance', { value: 3, label: '生态失衡' }]
    ])
  };
  const ephemeris = {
    active: true, title: '菲佬实时星历', benchmark: { timeText: '复兴纪元488年 4月7日 20:30', siteText: '奥古斯提亚', skyText: '夜幕' },
    nightGlow: '三月色光照稳定', meteorForecast: '4月7日天帷星流星雨逐日eZHR：18 / 22 / 15',
    items: [
      { raw: '太阳', name: '太阳', detail: '地平线下' },
      { raw: '星环', name: '星环', detail: '横贯南天' },
      { raw: '赤月', name: '赤月(火月)', detail: '盈凸月，照明度 72%' },
      { raw: '银月', name: '银月(月)', detail: '弦月，照明度 41%' },
      { raw: '青月', name: '青月(风月)', detail: '满月，照明度 100%' },
      { raw: '天帷大彗', name: '天帷大彗', detail: '当前可见', subLines: ['接近近日点'] },
      { raw: '天帷星', name: '克莉索菲(天帷星)', detail: '可见' }
    ]
  };
  const UI = { doc, astroBar: doc.createElement('div'), modMapView: true, forecastMode: true, iconMode: 'mono', snapshot: { time: {}, ephemeris, celestial: null, phenology } };
  const map = createMapVeilAndFx({ UI });
  map.renderAstroBar();
  const html = UI.astroBar.innerHTML;
  assert.ok(html.includes('aw-astro-card') && html.includes('aw-moons-row'));
  for (const text of ['复兴纪元488年 4月7日 20:30', '天幕：夜幕', '观测地：奥古斯提亚', '赤月(火月)', '银月(月)', '青月(风月)', '太阳', '星环', '克莉索菲(天帷星)', '18 / 22 / 15']) assert.ok(html.includes(text), text);
  assert.ok(html.includes('aw-pheno-hud-slot') && (html.match(/aw-pheno-hud-slot/g) || []).length === 5);
  UI.snapshot = { time: {}, ephemeris: null, upcomingCelestial: [{ label: '旧彗星', date: '明日', tags: ['回归'] }], celestial: { cometStatus: '回归' }, phenology };
  map.renderAstroBar();
  const missingHtml = UI.astroBar.innerHTML;
  assert.ok(!missingHtml.includes('aw-astro-card') && !missingHtml.includes('aw-moons-row') && !missingHtml.includes('aw-astro-upcoming'));
  assert.ok(!missingHtml.includes('旧彗星') && !missingHtml.includes('天帷彗星'));
  assert.ok(missingHtml.includes('aw-pheno-hud-slot') && (missingHtml.match(/aw-pheno-hud-slot/g) || []).length === 5);
  assert.strictEqual(UI.astroBar.style.display, 'flex');
});

runTest('Stage 5 :: region forecast drops legacy celestialHint', 'missing ephemeris never prints old celestial hints or meteor forecast', () => {
  const doc = createMockDocument();
  const snap = {
    time: { era: '复兴', year: 488, month: 4, day: 7, totalDays: 1, season: '春', monthName: '樱月', weekday: '一', periodLabel: '夜' },
    location: { regionId: 'test' }, currentRegion: { id: 'test' }, celestial: {},
    regions: { test: {
      name: '测试地区', shortName: '测试', base: { icon: 'clear', label: '晴朗' }, axes: {}, candidates: [],
      todayPeriods: [{ periodLabel: '夜', icon: 'clear', label: '晴朗' }],
      forecast: [{ dateLabel: '4月8日', dayLabel: '明日', icon: 'clear', celestialHint: '旧硬编码月相提示' }]
    } }
  };
  const UI = { doc, detailCard: doc.createElement('div'), detailSubRegionMap: {}, subRegPop: doc.createElement('div'), modMapView: true, forecastMode: true, selectedRegionId: 'test', snapshot: snap };
  const panels = createMapHudPanels({ UI, opts: { api: { environment: { getCurrentEphemeris: () => null } } } });
  panels.renderDetailCard(true);
  assert.ok(!UI.detailCard.innerHTML.includes('旧硬编码月相提示'));
  assert.ok(!UI.detailCard.innerHTML.includes('data-aw-meteor-forecast'));
});

runTest('Stage 5 :: synced weather HUD source of truth', 'banner, current period and local surprise follow backend DTO only', () => {
  const { createMapVeilAndFx } = require('../src/ui/map/mapVeilAndFx');
  const doc = createMockDocument();
  const astroBar = doc.createElement('div');
  const animal = { name: '小动物打架', durationText: '', scopeText: '全大陆', summary: '轻微争斗', icon: 'magic' };
  const tree = { name: '世界树盛放', durationText: '', scopeText: '', summary: '极端盛放', icon: 'magic' };
  const phenology = { picked: animal, active: [tree], eligible: [tree], bannerItems: [], slots: {
    heat: { value: 12 }, cold: { value: 0 }, drought: { value: 0 }, mana: { value: 3 }, imbalance: { value: 0 }
  } };
  const snapshot = { time: {}, celestial: null, globalPhenomena: [{ name: '测试全球天象', icon: 'celestial', summary: '全球极端天象' }], phenology };
  const UI = { doc, astroBar, modMapView: true, forecastMode: true, iconMode: 'mono', snapshot };
  const map = createMapVeilAndFx({ UI });
  map.renderAstroBar();
  assert.ok(!astroBar.innerHTML.includes('小动物打架'));
  assert.ok(!astroBar.innerHTML.includes('世界树盛放'));
  assert.ok(!astroBar.innerHTML.includes('广域显现'));
  assert.ok(astroBar.innerHTML.includes('测试全球天象'));
  assert.ok(astroBar.innerHTML.includes('12') && astroBar.innerHTML.includes('魔力蓄压 3'));
  snapshot.phenology = { ...phenology, bannerItems: [tree] };
  map.renderAstroBar();
  assert.ok(astroBar.innerHTML.includes('data-aw-pheno-jump="世界树盛放"'));
  assert.ok(!astroBar.innerHTML.includes('世界树盛放 · 广域'));
  assert.ok(!astroBar.innerHTML.includes('小动物打架'));

  const base = { label: '晴微风', icon: 'wind', kind: 'wind', localSurpriseName: '旅者的金风', localSurpriseTier: 'grace' };
  const hit = { name: '旅者的金风', tier: 'grace', summary: '旅人感到和风随行。', icon: 'grace', overridesBase: false };
  const periods = [{ periodLabel: '晨', label: '阴', icon: 'cloudy', type: 'cloudy', isCurrent: false },
    { periodLabel: '午', label: base.label, icon: base.icon, type: base.kind, isCurrent: true },
    { periodLabel: '暮', label: '小雨', icon: 'rain', type: 'rain', isCurrent: false }];
  const candidates = [{ name: hit.name, channel: 'local', picked: true, probPct: 7, summary: hit.summary, tier: 'grace' },
    { name: '远方雷暴', channel: 'macro', picked: false, probPct: 11 }];
  const sub = { id: 'here', name: '当前子区', base, isHere: true };
  const other = { id: 'other', name: '其他子区', base: { label: '晴朗', icon: 'clear', kind: 'clear' }, isHere: false };
  const snap = { time: {}, location: { regionId: 'test', subRegionId: 'here' }, currentSubRegion: sub,
    localSurprise: hit, regions: { test: { name: '测试大区', shortName: '测试', base: { label: '旧快照天色', icon: 'cloudy' },
      activeSubRegionId: 'here', axes: {}, candidates: [{ name: '旧候选', probPct: 99 }], todayPeriods: [], forecast: [] } } };
  let detailFor = sid => sid === 'other'
    ? { subRegions: [sub, other], subRegion: other, base: other.base, localSurprise: null,
      candidates: [{ name: '远方雷暴', channel: 'macro', picked: false, probPct: 11 }],
      schedule: { todayPeriods: [{ periodLabel: '午', label: other.base.label, icon: 'clear', type: 'clear', isCurrent: true }], forecast: [], forecastNext: [] } }
    : { subRegions: [sub, other], subRegion: sub, base, localSurprise: hit, candidates,
      schedule: { todayPeriods: periods, forecast: [], forecastNext: [] } };
  const mapUI = { doc, detailCard: doc.createElement('div'), detailSubRegionMap: {}, modMapView: true,
    forecastMode: true, selectedRegionId: 'test', iconMode: 'mono', snapshot: snap };
  const panels = createMapHudPanels({ UI: mapUI, opts: { api: { environment: {
          ...createTestEnvironmentApi(),
    getCurrentEphemeris: () => null, getRegionDetailView: (_rid, sid) => detailFor(sid || 'here')
  } } } });
  panels.renderDetailCard(true);
  let html = mapUI.detailCard.innerHTML;
  assert.ok(html.includes('实况：<b>晴微风</b>'));
  assert.ok(html.includes('data-aw-local-surprise="旅者的金风"'));
  assert.ok(html.includes('grace') && html.includes('旅人感到和风随行。'));
  assert.ok(html.includes('未覆写基础天色'));
  assert.ok(!html.includes('突发覆写'));
  assert.ok(html.includes('旅者的金风 7% · 本轮命中'));
  assert.ok(html.includes('data-aw-candidate-picked="1"'));
  const currentCell = html.match(/<div class="aw-period-cell aw-period-cell--now">.*?<\/div>/)[0];
  assert.ok(currentCell.includes('晴微风'));
  assert.ok(!html.includes('旧快照天色') && !html.includes('旧候选'));
  mapUI.detailSubRegionMap.test = 'other';
  panels.renderDetailCard(true);
  html = mapUI.detailCard.innerHTML;
  assert.ok(html.includes('实况：<b>晴朗</b>'));
  assert.ok(!html.includes('旅者的金风'));
  assert.ok(!html.includes('本轮命中'));
  mapUI.detailSubRegionMap.test = 'here';
  detailFor = sid => { const overrideBase = { ...base, label: '金风覆写', kind: 'wind', icon: 'wind', overrideBy: '旅者的金风', overriddenFrom: '晴微风' };
    return { subRegions: [sub, other], subRegion: { ...sub, base: overrideBase },
      base: overrideBase, localSurprise: { ...hit, overridesBase: true }, candidates,
      schedule: { todayPeriods: [{ ...periods[1], label: '金风覆写' }], forecast: [], forecastNext: [] } }; };
  assert.equal(detailFor('here').base.label, '金风覆写');
  panels.renderDetailCard(true);
  html = mapUI.detailCard.innerHTML;
  assert.ok(html.includes('实况：<b>金风覆写</b>'), html.slice(0, 700));
  assert.ok(html.includes('突发覆写 · 原预报：晴微风'));
});

runTest('Stage 5 :: awaiting world time standby and recovery', 'map waits cleanly, codex still opens, real snapshot restores region weather', () => {
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  doc.createElementNS = doc.createElement;
  const createElement = doc.createElement.bind(doc);
  doc.createElement = tag => Object.assign(createElement(tag), { dataset: {} });
  const host = { document: doc, localStorage: doc.defaultView.localStorage };
  let snap = { awaitingWorldTime: true, time: null, regions: {}, ephemeris: null, currentRegion: null, location: null };
  const api = {
    store: { getSnapshot: () => snap, getPrefs: () => ({}), subscribe: () => () => {} },
    domains: { list: () => [], getCatalog: () => ({ all: [], enabled: [], byName: {} }), getEvaluatedState: () => null },
    codex: { getDomainCodex: () => ({ unlocked: {} }) }, pool: { listDomainPolicies: () => ({ downIds: [], mutedIds: [] }), getChasePins: () => ({ items: [] }) },
    injection: { getNextTurnCues: () => [] }, environment: { listDimensions: () => [] }
  };
  const ctrl = createMapUiController(host, { api });
  try {
    Object.assign(ctrl.UI, { doc, modMapView: true, forecastMode: true, selectedRegionId: 'exile_frozen', detailSubRegionMap: {} });
    ctrl.UI.astroBar = doc.createElement('div');
    ctrl.UI.detailCard = doc.createElement('div');
    ctrl.UI.subRegPop = doc.createElement('div');
    ctrl.UI.svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ctrl.UI.badgesHost = doc.createElement('div');
    ctrl.UI.badgeMap = {}; ctrl.UI.veilMap = {}; ctrl.UI.ringMap = {};
    ctrl.UI.fxCanvas = doc.createElement('canvas');
    ctrl.UI.subRegOpen = true;
    ctrl.UI.snapshot = snap;
    ctrl.renderAll(true);
    assert.ok(ctrl.UI.detailCard.innerHTML.includes('等待首楼世界时间同步'));
    assert.strictEqual(ctrl.UI.astroBar.style.display, 'none');
    assert.strictEqual(ctrl.UI.svg.style.display, 'none');
    assert.strictEqual(ctrl.UI.fxCanvas.style.display, 'none');
    assert.strictEqual(ctrl.UI.badgesHost.style.display, 'none');
    assert.strictEqual(ctrl.UI.subRegPop.style.display, 'none');
    ctrl.UI.codexOpen = true;
    ctrl.UI.codexModal = doc.createElement('div');
    doc.body.appendChild(ctrl.UI.codexModal);
    ctrl.renderAll(true);
    assert.strictEqual(ctrl.UI.codexModal.style.display, 'flex');
    snap = {
      awaitingWorldTime: false, time: { era: '复兴', year: 488, month: 4, day: 7, totalDays: 1, season: '春', monthName: '樱月', weekday: '一', periodLabel: '夜' },
      location: { regionId: 'exile_frozen' }, currentRegion: { id: 'exile_frozen' },
      regions: { exile_frozen: { name: '测试地区', shortName: '测试', base: { icon: 'clear', label: '晴朗' }, axes: {}, candidates: [], todayPeriods: [], forecast: [] } }
    };
    ctrl.UI.snapshot = snap;
    ctrl.UI.subRegOpen = false;
    ctrl.renderAll(true);
    assert.strictEqual(ctrl.UI.snapshot, snap, 'render keeps current real snapshot');
    assert.strictEqual(ctrl.UI.selectedRegionId, 'exile_frozen', 'selected region remains selected');
    assert.ok(ctrl.UI.detailCard.innerHTML.includes('测试地区'), `real snapshot restores detail: ${ctrl.UI.detailCard.innerHTML.slice(0, 300)}`);
    assert.strictEqual(ctrl.UI.svg.style.display, 'block');
    assert.strictEqual(ctrl.UI.badgesHost.style.display, 'block');
  } finally { ctrl.destroy(); }
});

runTest('Stage 7A :: uncollected monster image red line', 'prose peek never exposes color image or HD lightbox; formal collection restores both', () => {
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { closeAwImageLightbox } = require('../src/ui/host/overlayManager');
  const doc = createMockDocument();
  const UI = {
    doc,
    codexOpen: true,
    codexDomain: 'creature',
    codexTheme: 'journal',
    creatureCodex: {
      subkind: 'monster', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: false, radarOpen: false,
      peekEntry: '', peekImageId: '', peekFields: new Set(), lightbox: null
    }
  };
  const monster = {
    codexId: 'stage7a_monster',
    name: '雾尾灵狐',
    subdomain: 'monster',
    category: '自然',
    classification: '自然魔物',
    lifeLevel: { min: 2, max: 2 },
    lifeLevels: [2],
    rarityLabel: '罕见',
    imageUrl: 'https://images.example.test/stage7a-fox.webp',
    geography: { regionIds: [] },
    fragments: [{ key: 'core', name: '核心定义', text: '栖于迷雾林地的敏捷幻兽。' }]
  };
  const creatureState = {
    enabled: true,
    entries: [monster],
    rows: [],
    unlocked: {},
    fragmentLights: {},
    poolSummary: { poolGateMode: 'wild', poolGatePct: 34, passCount: 1 }
  };
  const ctx = {
    UI,
    opts: {
      getCreatureState: () => creatureState,
      getPureChassisMode: () => false
    }
  };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createCreatureCodexPage(ctx);
  const pageState = page.initialState();
  ctx.renderCodexModal = () => page.render(ctx, shell, pageState);
  const render = () => page.render(ctx, shell, pageState);
  const assertMaskedImage = stage => {
    const box = shell.bodyDiv.querySelector('[data-aw-img-box="silhouette"]');
    const img = shell.bodyDiv.querySelector('.aw-codex-img');
    assert.ok(box && img, `${stage}: masked image exists`);
    assert.ok(img.classList.contains('aw-codex-img--silhouette'), `${stage}: image keeps black silhouette class`);
    assert.strictEqual(img.getAttribute('alt'), '', `${stage}: image alt is empty`);
    assert.strictEqual(img.getAttribute('aria-hidden'), 'true', `${stage}: image is hidden from accessibility tree`);
    assert.strictEqual(img.getAttribute('title'), null, `${stage}: image has no title`);
    assert.strictEqual(img.getAttribute('data-aw-codex-img-url'), null, `${stage}: image has no lightbox URL attribute`);
    assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-img-zoom="1"]'), null, `${stage}: no lightbox target is exposed`);
    const lightbox = doc.getElementById('__aw_lightbox__');
    assert.ok(!lightbox || lightbox.style.display !== 'flex', `${stage}: image does not open lightbox while masked`);
  };

  try {
    render();
    assertMaskedImage('default uncollected');

    assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-codex-peek-entry="1"]'), null, 'uncollected monster removes top-bar 偷偷看 button');
    const fragBtn = shell.bodyDiv.querySelector('[data-aw-creature-fragment]');
    assert.ok(fragBtn, 'uncollected monster exposes clickable fragment mask');
    fragBtn.onclick({ stopPropagation() {} });
    assert.ok(shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML.includes('栖于迷雾林地的敏捷幻兽'), 'fragment click reveals prose temporarily');
    assertMaskedImage('prose peek');
    assert.strictEqual(creatureState.unlocked[monster.codexId], undefined, 'prose peek does not formally collect monster');

    // Single-image temporary peek via clicking silhouette directly (no text bar) lifts and re-hides cleanly without mutating persistence
    assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-silhouette-peek-btn="1"]'), null, 'silhouette removes verbose bottom text bar');
    const silBox = shell.bodyDiv.querySelector('[data-aw-img-box="silhouette"]');
    assert.ok(silBox, 'silhouette box is clickable for single-image peek');
    silBox.onclick({ stopPropagation() {} });
    const singlePeekImg = shell.bodyDiv.querySelector('.aw-codex-img');
    assert.ok(singlePeekImg && !singlePeekImg.classList.contains('aw-codex-img--silhouette'), 'single silhouette click temporarily unmasks image');
    assert.strictEqual(creatureState.unlocked[monster.codexId], undefined, 'single image peek never mutates persistent unlocked');
    const rehideImgBtn = shell.bodyDiv.querySelector('[data-aw-silhouette-rehide="1"]');
    assert.ok(rehideImgBtn && rehideImgBtn.textContent.includes('临时偷看 · 点击盖回'), 'peeked image exposes minimal corner re-hide button');
    rehideImgBtn.onclick({ stopPropagation() {} });
    assertMaskedImage('re-hidden after single image peek');

    // Global browse-all ("全局偷偷看") immediately unmasks all illustrations and restores mask when turned off
    UI.creatureCodex.browseAll = true;
    render();
    const browseImg = shell.bodyDiv.querySelector('.aw-codex-img');
    assert.ok(browseImg && !browseImg.classList.contains('aw-codex-img--silhouette'), 'browseAll (全局偷偷看) immediately unmasks monster illustration');
    assert.strictEqual(creatureState.unlocked[monster.codexId], undefined, 'browseAll does not mutate persistent unlocked state');
    UI.creatureCodex.browseAll = false;
    render();
    assertMaskedImage('browse-all turned off restores black silhouette');

    creatureState.unlocked[monster.codexId] = true;
    render();
    const revealedImg = shell.bodyDiv.querySelector('.aw-codex-img');
    const zoomTarget = shell.bodyDiv.querySelector('[data-aw-img-zoom="1"]');
    assert.ok(revealedImg && !revealedImg.classList.contains('aw-codex-img--silhouette'), 'collected monster image is full color');
    assert.strictEqual(revealedImg.getAttribute('alt'), monster.name, 'collected monster image restores accessible name');
    assert.ok(zoomTarget, 'collected monster image restores lightbox target');
    zoomTarget.onclick({ stopPropagation() {} });
    const lightbox = doc.getElementById('__aw_lightbox__');
    assert.ok(lightbox && lightbox.style.display === 'flex', 'collected monster image opens HD lightbox');
    assert.ok(lightbox.innerHTML.includes('stage7a-fox.webp'), 'HD lightbox displays collected monster image');
  } finally {
    closeAwImageLightbox?.(doc);
  }
});

runTest('V2.1 Line-2 :: awakened monster keeps black silhouette until appearance unmasks', 'base unlock shows title while imageUnmasked:false preserves pure black silhouette and blocks lightbox', () => {
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { closeAwImageLightbox } = require('../src/ui/host/overlayManager');
  const doc = createMockDocument();
  const UI = {
    doc,
    codexOpen: true,
    codexDomain: 'creature',
    codexTheme: 'journal',
    creatureCodex: {
      subkind: 'monster', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: false, radarOpen: false,
      peekEntry: '', peekImageId: '', peekFields: new Set(), lightbox: null
    }
  };
  const monster = {
    codexId: 'line2_wake_monster',
    name: '星辉夜枭',
    subdomain: 'monster',
    category: '自然',
    classification: '自然魔物',
    lifeLevel: { min: 3, max: 3 },
    lifeLevels: [3],
    rarityLabel: '奇珍',
    imageUrl: 'https://images.example.test/line2-owl.webp',
    geography: { regionIds: [] },
    fragments: [
      { key: 'appearance', name: '外观特征', text: '双翼点缀银蓝星纹的静默猛禽。' },
      { key: 'core', name: '核心定义', text: '夜巡星林的高阶猛禽。' }
    ]
  };
  const creatureState = {
    enabled: true,
    entries: [monster],
    rows: [],
    unlocked: { [monster.codexId]: { msgId: 2, imageUnmasked: false } },
    fragmentLights: { [monster.codexId]: { manual: {}, encounter: {} } },
    poolSummary: { poolGateMode: 'wild', poolGatePct: 34, passCount: 1 }
  };
  const ctx = {
    UI,
    opts: {
      getCreatureState: () => creatureState,
      getPureChassisMode: () => false
    }
  };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createCreatureCodexPage(ctx);
  const pageState = page.initialState();
  ctx.renderCodexModal = () => page.render(ctx, shell, pageState);
  try {
    page.render(ctx, shell, pageState);
    assert.ok(shell.bodyDiv.querySelector('.aw-codex-reader').innerHTML.includes(monster.name), 'line-2 awakened monster shows unlocked card title');
    const maskedImg = shell.bodyDiv.querySelector('.aw-codex-img');
    assert.ok(maskedImg && maskedImg.classList.contains('aw-codex-img--silhouette'), 'line-2 awakened monster keeps black silhouette while imageUnmasked is false');
    assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-img-zoom="1"]'), null, 'line-2 awakened monster blocks lightbox while imageUnmasked is false');

    // Global browseAll ("全局偷偷看") unmasks even Line-2 imageUnmasked:false without altering persistent imageUnmasked
    UI.creatureCodex.browseAll = true;
    page.render(ctx, shell, pageState);
    const browseLine2Img = shell.bodyDiv.querySelector('.aw-codex-img');
    assert.ok(browseLine2Img && !browseLine2Img.classList.contains('aw-codex-img--silhouette'), 'browseAll unmasks Line-2 imageUnmasked:false monster');
    assert.deepStrictEqual(creatureState.unlocked[monster.codexId], { msgId: 2, imageUnmasked: false }, 'browseAll preserves persistent imageUnmasked:false');
    UI.creatureCodex.browseAll = false;
    page.render(ctx, shell, pageState);
    assert.ok(shell.bodyDiv.querySelector('.aw-codex-img').classList.contains('aw-codex-img--silhouette'), 'turning off browseAll restores Line-2 black silhouette');

    creatureState.unlocked[monster.codexId] = { msgId: 2, imageUnmasked: true };
    creatureState.fragmentLights[monster.codexId].encounter.appearance = 3;
    page.render(ctx, shell, pageState);
    const revealedImg = shell.bodyDiv.querySelector('.aw-codex-img');
    assert.ok(revealedImg && !revealedImg.classList.contains('aw-codex-img--silhouette'), 'books_info appearance unlock reveals color image');
    assert.ok(shell.bodyDiv.querySelector('[data-aw-img-zoom="1"]'), 'books_info appearance unlock enables HD lightbox');
  } finally {
    closeAwImageLightbox?.(doc);
  }
});

runTest('V2.1 DOMPurify raw-read :: stripped mes_text renders multiline appear & 3-part books_info and refreshes on edit', 'reads raw chat[mesid], cleans pipe residue, preserves inline prose, and retracts on tag removal', () => {
  const { createTextFloatController } = require('../src/textFloat');
  const doc = createMockDocument();
  doc.head = doc.body;
  doc.documentElement = doc.body;
  doc.createTextNode = value => ({
    nodeType: 3,
    nodeValue: String(value),
    parentNode: null,
    parentElement: null,
    get previousSibling() {
      const list = this.parentNode?.childNodes || [];
      const idx = list.indexOf(this);
      return idx > 0 ? list[idx - 1] : null;
    },
    get nextSibling() {
      const list = this.parentNode?.childNodes || [];
      const idx = list.indexOf(this);
      return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.childNodes = (this.parentNode.childNodes || []).filter(n => n !== this);
      this.parentNode = null;
      this.parentElement = null;
    }
  });
  const origCreateEl = doc.createElement.bind(doc);
  doc.createElement = tag => {
    const base = origCreateEl(tag);
    const el = Object.create(base);
    el.tagName = base.tagName;
    el.nodeType = 1;
    el.nodeName = String(tag).toUpperCase();
    el.attributes = base.attributes;
    el.style = base.style;
    el.classList = base.classList;
    el.dataset = base.dataset;
    el.children = base.children;
    el.childNodes = el.children;
    const syncChildren = () => {
      el.children = (el.childNodes || []).filter(n => n && n.nodeType === 1);
      base.children = el.children;
    };
    el.appendChild = child => {
      if (child.parentNode) child.remove?.();
      child.parentNode = el;
      child.parentElement = el;
      el.childNodes = el.childNodes || [];
      el.childNodes.push(child);
      syncChildren();
      return child;
    };
    el.insertBefore = (child, ref) => {
      if (child.parentNode) child.remove?.();
      child.parentNode = el;
      child.parentElement = el;
      el.childNodes = el.childNodes || [];
      const idx = ref ? el.childNodes.indexOf(ref) : -1;
      if (idx >= 0) el.childNodes.splice(idx, 0, child);
      else el.childNodes.push(child);
      syncChildren();
      return child;
    };
    el.removeChild = child => {
      const hadChild = (el.childNodes || []).includes(child);
      if (child.parentNode === el) {
        el.childNodes = (el.childNodes || []).filter(n => n !== child);
        child.parentNode = null;
        child.parentElement = null;
        child.isConnected = false;
      }
      if (hadChild) syncChildren();
      else base.removeChild(child);
      return child;
    };
    el.remove = () => {
      if (el.parentNode) {
        el.parentNode.childNodes = (el.parentNode.childNodes || []).filter(n => n !== el);
        el.parentNode.children = (el.parentNode.childNodes || []).filter(n => n && n.nodeType === 1);
      }
      el.parentNode = null;
      el.parentElement = null;
      el.isConnected = false;
    };
    Object.defineProperty(el, 'previousSibling', {
      configurable: true,
      get() {
        const list = el.parentNode?.childNodes || [];
        const idx = list.indexOf(el);
        return idx > 0 ? list[idx - 1] : null;
      }
    });
    Object.defineProperty(el, 'nextSibling', {
      configurable: true,
      get() {
        const list = el.parentNode?.childNodes || [];
        const idx = list.indexOf(el);
        return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
      }
    });
    Object.defineProperty(el, 'firstElementChild', {
      configurable: true,
      get() { return (el.children || [])[0] || null; }
    });
    Object.defineProperty(el, 'firstChild', {
      configurable: true,
      get() { return (el.childNodes || [])[0] || null; }
    });
    Object.defineProperty(el, 'textContent', {
      configurable: true,
      get() {
        if (!el.childNodes || !el.childNodes.length) return el._text || '';
        return el.childNodes.map(n => n.nodeType === 3 ? n.nodeValue : (n.textContent || '')).join('');
      },
      set(v) {
        el._text = String(v ?? '');
        base.textContent = el._text;
        el.childNodes = el._text ? [doc.createTextNode(el._text)] : [];
        el.childNodes.forEach(n => { n.parentNode = el; n.parentElement = el; });
        syncChildren();
      }
    });
    Object.defineProperty(el, 'innerHTML', {
      configurable: true,
      get() {
        return base.innerHTML;
      },
      set(v) {
        base.innerHTML = v;
        el.children = base.children;
        el.childNodes = el.children.slice();
      }
    });
    el.querySelectorAll = sel => base.querySelectorAll(sel);
    el.querySelector = sel => base.querySelector(sel);
    el.setAttribute = (k, v) => base.setAttribute(k, v);
    el.getAttribute = k => base.getAttribute(k);
    el.removeAttribute = k => base.removeAttribute(k);
    el.hasAttribute = k => base.hasAttribute(k);
    el.matchesSelector = sel => base.matchesSelector(sel);
    Object.defineProperty(el, 'id', {
      configurable: true,
      get() { return base.id; },
      set(v) { base.id = v; }
    });
    el.closest = sel => {
      let cur = el;
      while (cur) {
        if (typeof cur.matchesSelector === 'function' && cur.matchesSelector(sel)) return cur;
        cur = cur.parentNode || cur.parentElement;
      }
      return null;
    };
    return el;
  };

  const chat = doc.createElement('div');
  chat.id = 'chat';
  doc.body.appendChild(chat);

  const mes = doc.createElement('div');
  mes.setAttribute('class', 'mes');
  mes.setAttribute('mesid', '0');
  mes.setAttribute('is_user', 'false');
  const mesText = doc.createElement('div');
  mesText.setAttribute('class', 'mes_text');
  const setSanitizedLines = lines => {
    mesText.innerHTML = '';
    const p = doc.createElement('p');
    lines.forEach((ln, idx) => {
      if (idx > 0) p.appendChild(doc.createElement('br'));
      p.appendChild(doc.createTextNode(idx > 0 ? '\n' + ln : ln));
    });
    mesText.appendChild(p);
  };
  setSanitizedLines(['余烬跳火', '魔物|余烬跳火|外观特征']);
  mes.appendChild(mesText);
  chat.appendChild(mes);
  doc.defaultView = { Event: class { constructor(type, opts) { this.type = type; Object.assign(this, opts); } }, InputEvent: class { constructor(type, opts) { this.type = type; Object.assign(this, opts); } } };
  const sendInput = doc.createElement('textarea');
  sendInput.id = 'send_textarea';
  sendInput.value = '玩家自己写的原文';
  doc.body.appendChild(sendInput);

  const rawChat = [{
    mes: '<world_appear>\n余烬跳火\n</world_appear>\n<books_info>\n魔物|余烬跳火|外观特征\n</books_info>',
    is_user: false,
    is_system: false
  }];
  const monsterEntry = {
    codexId: 'creature:余烬跳火',
    name: '余烬跳火',
    subkind: 'monster',
    domain: 'monster',
    category: '元素魔物',
    imageUrl: 'https://cdn.example/ember.webp',
    remoteHook: '岩缝间跃动的一团橘红火苗；在小雨：雨丝撞上岩石边缘溅起细小白汽与火星。',
    silhouette: '短短的自动剪影。',
    content: '外观特征: 形如拳头大小的跳动火球。'
  };
  const nearCalls = [];
  const revokeCalls = [];
  let nearPending = false;
  let storeCallback = null;
  let remoteAppearance = { matched: true, text: monsterEntry.remoteHook };
  let remoteCalls = 0;
  let catalogCalls = 0;
  const codexJumps = [];
  const api = {
    store: {
      getPrefs: () => ({ modTextFloat: true, modCreature: true, weatherBracket: '『』' }),
      getSnapshot: () => ({ currentSubRegion: { base: { label: '小雨' } } }),
      subscribe: (_topics, callback) => { storeCallback = callback; return () => {}; }
    },
    domains: {
      getCatalog: d => { catalogCalls += 1; return d === 'creature' ? { all: [monsterEntry], enabled: [monsterEntry], byName: { '余烬跳火': monsterEntry } } : { all: [], enabled: [], byName: {} }; },
      getEvaluatedState: d => (d === 'creature' ? { enabled: true, all: [monsterEntry], candidates: [], pickedIds: [], unlocked: {} } : { enabled: true, all: [], candidates: [], pickedIds: [], unlocked: {} }),
      isNearInspectionPending: () => nearPending,
      triggerNearInspection: (name, fl) => { nearCalls.push({ name, fl }); nearPending = true; return { domain: 'monster', entryId: monsterEntry.codexId, name, originFloor: fl, requestedAtFloor: fl, status: 'pendingNear' }; },
      revokeNearInspection: (name, fl) => { revokeCalls.push({ name, fl }); nearPending = false; return true; }
    },
    codex: {
      getDomainCodex: d => (d === 'creature' ? { unlocked: {}, fragmentLights: {}, imageUnmasked: {} } : { unlocked: {} }),
      getRemoteAppearance: () => { remoteCalls += 1; return remoteAppearance; }
    }
  };
  const hostEvents = new Map();
  const host = {
    document: doc,
    frames: [],
    localStorage: { getItem: () => null, setItem: () => {} },
    tavern_events: { GENERATION_STARTED: 'generation_started', STREAM_TOKEN_RECEIVED: 'stream_token', GENERATION_ENDED: 'generation_ended', CHARACTER_MESSAGE_RENDERED: 'message_rendered', MESSAGE_RECEIVED: 'message_received' },
    eventOn: (event, callback) => { hostEvents.set(event, callback); return () => hostEvents.delete(event); },
    eventOff: event => hostEvents.delete(event),
    SillyTavern: { getContext: () => ({ chat: rawChat }) }
  };
  host.top = host;
  host.parent = host;
  const ctrl = createTextFloatController(host, { api, streamSettleMs: 500, onOpenCodex: (name, domain) => codexJumps.push({ name, domain }) });
  try {
    ctrl.start();
    const firstCard = mesText.querySelector('.aw-world-appear-card');
    assert.ok(firstCard, 'renders world_appear card from raw chat[].mes');
    assert.strictEqual(mesText.querySelectorAll('.aw-books-info-banner').length, 1, 'renders 3-part books_info banner from raw chat[].mes');
    assert.ok(!mesText.textContent.includes('魔物|余烬跳火|外观特征'), 'cleans bare pipe residue from DOMPurify-stripped mes_text');
    assert.ok(!rawChat[0].mes.includes('aw-world-appear-card'), 'never writes card HTML back into raw chat message');
    assert.ok(firstCard.innerHTML.includes('雨丝撞上岩石边缘溅起细小白汽与火星'), 'selects weather-matched remoteHook prose instead of auto silhouette');
    assert.ok(!firstCard.innerHTML.includes('[object Object]'), 'never stringifies creatureSelectRemoteHook object');
    const flipper = firstCard.querySelector('[data-aw-appear-flip="1"]');
    assert.ok(flipper, 'card with image renders 3D flipper');
    assert.strictEqual(firstCard.getAttribute('data-aw-flipped'), '0');
    remoteAppearance = { matched: false, text: '天气变化后的最新远景钩子。' };
    flipper.onclick({ stopPropagation() {} });
    assert.strictEqual(firstCard.getAttribute('data-aw-flipped'), '1', 'clicking flipper rotates 3D card to back face');
    assert.ok(firstCard.classList.contains('is-flipped'), 'card toggles is-flipped class for 3D rotateY(180deg)');
    assert.strictEqual(firstCard.querySelector('.aw-appear-hook-prose').textContent, '天气变化后的最新远景钩子。', 'flip refreshes remote appearance from the current snapshot');
    assert.ok(remoteCalls >= 2, 'flip calls getRemoteAppearance again');
    const inspectBtn = firstCard.querySelector('[data-aw-near-inspect]');
    assert.strictEqual(firstCard.getAttribute('data-aw-image-unmasked'), '0');
    inspectBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(nearCalls.length, 1, 'clicking near-inspect invokes api.domains.triggerNearInspection');
    assert.strictEqual(nearCalls[0].name, '余烬跳火');
    assert.strictEqual(inspectBtn.getAttribute('data-aw-near-pending'), '1', 'near inspection becomes a revocable pending toggle');
    assert.strictEqual(inspectBtn.disabled, false, 'pending near inspection remains clickable for revoke');
    assert.strictEqual(firstCard.getAttribute('data-aw-image-unmasked'), '0', 'near inspection never unmasks the remote card early');
    assert.ok(sendInput.value.includes('玩家自己写的原文'), 'near prompt preserves player-authored input');
    assert.ok(sendInput.value.includes('循迹靠近查看远处那道元素魔物的身影'), 'locked card writes a safe category-only near prompt');
    assert.ok(!sendInput.value.includes('余烬跳火'), 'locked card never writes the hidden true name into the tavern input');
    inspectBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(revokeCalls.length, 1, 'second click revokes the pending near inspection');
    assert.strictEqual(inspectBtn.getAttribute('data-aw-near-pending'), '0', 'revoke restores the unpressed button state');
    assert.strictEqual(sendInput.value, '玩家自己写的原文', 'revoke removes only the exact injected prompt');
    assert.strictEqual(firstCard.getAttribute('data-aw-image-unmasked'), '0', 'revoke also leaves the image truth gate untouched');
    nearPending = true;
    storeCallback?.(['pendingNear']);
    assert.strictEqual(inspectBtn.getAttribute('data-aw-near-pending'), '1', 'pendingNear store updates refresh existing card buttons in place');
    nearPending = false;
    storeCallback?.(['pendingNear']);
    assert.strictEqual(inspectBtn.getAttribute('data-aw-near-pending'), '0', 'pendingNear rollback updates refresh existing card buttons in place');
    const preexistingPrompt = '循迹靠近查看远处那道元素魔物的身影';
    sendInput.value = `玩家自己写的原文\n${preexistingPrompt}`;
    inspectBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(inspectBtn.getAttribute('data-aw-near-pending'), '1', 'pre-existing identical prompt still allows pending state');
    assert.strictEqual(sendInput.value, `玩家自己写的原文\n${preexistingPrompt}`, 'controller does not duplicate a pre-existing identical prompt');
    inspectBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(sendInput.value, `玩家自己写的原文\n${preexistingPrompt}`, 'revoke never deletes a pre-existing player-authored identical prompt');
    sendInput.value = '玩家自己写的原文';
    const banner = mesText.querySelector('.aw-books-info-banner');
    assert.ok(banner, 'books_info banner exists');
    assert.strictEqual(banner.onclick, null, 'books_info banner has no DOM0 onclick handler');
    assert.strictEqual(banner.getAttribute('data-aw-books-domain'), 'monster', 'books_info banner stores its resolved domain');
    const callsBeforeJump = catalogCalls;
    const clickListeners = ctrl.TF.doc?._listeners.click || doc._listeners.click || [];
    const jumpEvent = { target: { closest: selector => selector === '[data-aw-books-info]' ? banner : null } };
    clickListeners.forEach(fn => fn(jumpEvent));
    clickListeners.forEach(fn => fn(jumpEvent));
    assert.ok(clickListeners.length > 0, `document click delegation is bound: sameDoc=${ctrl.TF.doc === doc} keys=${JSON.stringify(Object.keys(ctrl.TF.doc?._listeners || doc._listeners || {}))}`);
    assert.deepEqual(codexJumps[0], { name: '余烬跳火', domain: 'creature' });
    assert.strictEqual(catalogCalls, callsBeforeJump, 'books_info jump does not rebuild the catalog matcher');
    remoteAppearance = { matched: false, text: { invalid: true } };
    monsterEntry.fields = { '外观特征': { invalid: true } };
    monsterEntry.hook = { invalid: true };
    monsterEntry.silhouette = { invalid: true };
    rawChat[0].mes = '林荫雾气里走出一只<world_appear>余烬跳火</world_appear>，抖落火星。';
    setSanitizedLines(['林荫雾气里走出一只余烬跳火，抖落火星。']);
    ctrl.scanNow('object-fallback-guard');
    const fallbackCard = mesText.querySelector('.aw-world-appear-card');
    assert.ok(fallbackCard, 'fallback probe card renders');
    assert.ok(!fallbackCard.innerHTML.includes('[object Object]'), 'non-string remote and fallback objects never stringify to [object Object]');
    assert.strictEqual(fallbackCard.querySelector('.aw-appear-hook-prose').textContent, '远方隐约浮现未知的生态踪迹。', 'invalid object fallbacks use the safe default prose');
    const styleEl = doc.getElementById('__astaria_text_float_css__');
    assert.ok(styleEl && styleEl.textContent.includes('object-fit: contain') && styleEl.textContent.includes('preserve-3d'), 'injects contain aspect & 3D flip styles');

    // Edit to inline prose + different tag
    rawChat[0].mes = '林荫雾气里走出一只<world_appear>余烬跳火</world_appear>，抖落火星。';
    setSanitizedLines(['林荫雾气里走出一只余烬跳火，抖落火星。']);
    ctrl.scanNow('dompurify-step-2');
    assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 1, 'renders card for inline appear');
    assert.strictEqual(mesText.querySelectorAll('.aw-books-info-banner').length, 0, 'removes old books_info banner after edit');
    assert.ok(mesText.textContent.includes('林荫雾气里走出一只余烬跳火，抖落火星。'), 'preserves inline prose sentence without breaking');

    // Edit to remove all tags (even without external DOM reset)
    rawChat[0].mes = '林荫雾气里走出一只余烬跳火，抖落火星。';
    ctrl.scanNow('dompurify-step-3');
    assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 0, 'retracts old world_appear card when tag edited out');

    // Streaming chunks must never inject cards or wrap terms, even when a closed tag is already visible.
    hostEvents.get('generation_started')?.();
    rawChat[0].complete = false;
    rawChat[0].mes = '林荫雾气里『余烬跳火』掠过。<world_appear>余烬跳火</world_appear><books_info>魔物|余烬跳火|外观特征';
    setSanitizedLines(['林荫雾气里『余烬跳火』掠过。', '魔物|余烬跳火|外观特征']);
    ctrl.scanNow('stream-chunk-1');
    assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 0, 'streaming chunk never injects a partial card');
    assert.strictEqual(mesText.querySelectorAll('.aw-books-info-banner').length, 0, 'streaming chunk never injects a partial banner');
    assert.strictEqual(mesText.querySelectorAll('.aw-lore-term').length, 0, 'streaming chunk never wraps highlighted terms');
    for (let chunk = 2; chunk <= 4; chunk++) {
      hostEvents.get('stream_token')?.();
      rawChat[0].mes += `，第${chunk}段`;
      setSanitizedLines([`林荫雾气里『余烬跳火』掠过，第${chunk}段。`, '魔物|余烬跳火|外观特征']);
      ctrl.scanNow(`stream-chunk-${chunk}`);
      assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 0, `streaming chunk ${chunk} stays card-free`);
      assert.strictEqual(mesText.querySelectorAll('.aw-lore-term').length, 0, `streaming chunk ${chunk} stays highlight-free`);
    }
    assert.ok(ctrl.TF.streaming.active && ctrl.TF.streaming.pending, 'generation events keep the controller in streaming state');

    rawChat[0].mes = '林荫雾气里『余烬跳火』掠过。<world_appear>余烬跳火</world_appear><books_info>魔物|余烬跳火|外观特征</books_info>';
    rawChat[0].complete = true;
    setSanitizedLines(['林荫雾气里『余烬跳火』掠过。', '魔物|余烬跳火|外观特征']);
    hostEvents.get('generation_ended')?.();
    ctrl.scanNow('generation-ended-before-settle');
    assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 0, 'final render waits for the settlement delay');
    assert.ok(ctrl.TF.settleTimer, 'generation end arms the stable recovery timer');
    clearTimeout(ctrl.TF.settleTimer); ctrl.TF.settleTimer = null;
    ctrl.TF.streaming.active = false; ctrl.TF.streaming.pending = false;
    ctrl.scanNow('stream-settled-final');
    assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 1, 'settled stream renders exactly one final card');
    assert.strictEqual(mesText.querySelectorAll('.aw-books-info-banner').length, 1, 'settled stream renders exactly one final banner');
    assert.strictEqual(mesText.querySelectorAll('.aw-lore-term').length, 1, 'settled stream highlights the final term once');
  } finally {
    ctrl.destroy();
  }
});

runTest('V2.1 TH-render isolation :: textFloat never overwrites mesText.innerHTML', 'preserves .TH-render iframe object identity across initial, secondary refresh, retract, and literal replacement cycles', () => {
  const { createTextFloatController } = require('../src/textFloat');
  const doc = createMockDocument();
  doc.head = doc.body;
  doc.documentElement = doc.body;
  doc.createTextNode = value => ({
    nodeType: 3,
    nodeValue: String(value),
    parentNode: null,
    parentElement: null,
    get previousSibling() {
      const list = this.parentNode?.childNodes || [];
      const idx = list.indexOf(this);
      return idx > 0 ? list[idx - 1] : null;
    },
    get nextSibling() {
      const list = this.parentNode?.childNodes || [];
      const idx = list.indexOf(this);
      return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.childNodes = (this.parentNode.childNodes || []).filter(n => n !== this);
      this.parentNode = null;
      this.parentElement = null;
    }
  });
  const origCreateEl = doc.createElement.bind(doc);
  doc.createElement = tag => {
    const base = origCreateEl(tag);
    const el = Object.create(base);
    el.tagName = base.tagName;
    el.nodeType = 1;
    el.nodeName = String(tag).toUpperCase();
    el.attributes = base.attributes;
    el.style = base.style;
    el.classList = base.classList;
    el.dataset = base.dataset;
    el.children = base.children;
    el.childNodes = el.children;
    const syncChildren = () => {
      el.children = (el.childNodes || []).filter(n => n && n.nodeType === 1);
      base.children = el.children;
    };
    el.appendChild = child => {
      if (child.parentNode) child.remove?.();
      child.parentNode = el;
      child.parentElement = el;
      el.childNodes = el.childNodes || [];
      el.childNodes.push(child);
      syncChildren();
      return child;
    };
    el.insertBefore = (child, ref) => {
      if (child.parentNode) child.remove?.();
      child.parentNode = el;
      child.parentElement = el;
      el.childNodes = el.childNodes || [];
      const idx = ref ? el.childNodes.indexOf(ref) : -1;
      if (idx >= 0) el.childNodes.splice(idx, 0, child);
      else el.childNodes.push(child);
      syncChildren();
      return child;
    };
    el.removeChild = child => {
      el.childNodes = (el.childNodes || []).filter(n => n !== child);
      syncChildren();
      if (child) {
        child.parentNode = null;
        child.parentElement = null;
      }
      return child;
    };
    el.remove = () => {
      if (el.parentNode && typeof el.parentNode.removeChild === 'function') el.parentNode.removeChild(el);
    };
    Object.defineProperty(el, 'previousSibling', {
      configurable: true,
      get() {
        const list = el.parentNode?.childNodes || [];
        const idx = list.indexOf(el);
        return idx > 0 ? list[idx - 1] : null;
      }
    });
    Object.defineProperty(el, 'nextSibling', {
      configurable: true,
      get() {
        const list = el.parentNode?.childNodes || [];
        const idx = list.indexOf(el);
        return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
      }
    });
    Object.defineProperty(el, 'firstElementChild', {
      configurable: true,
      get() { return (el.children || [])[0] || null; }
    });
    Object.defineProperty(el, 'firstChild', {
      configurable: true,
      get() { return (el.childNodes || [])[0] || null; }
    });
    Object.defineProperty(el, 'textContent', {
      configurable: true,
      get() {
        if (!el.childNodes || !el.childNodes.length) return el._text || '';
        return el.childNodes.map(n => n.nodeType === 3 ? n.nodeValue : (n.textContent || '')).join('');
      },
      set(v) {
        el._text = String(v ?? '');
        base.textContent = el._text;
        el.childNodes = el._text ? [doc.createTextNode(el._text)] : [];
        el.childNodes.forEach(n => { n.parentNode = el; n.parentElement = el; });
        syncChildren();
      }
    });
    Object.defineProperty(el, 'innerHTML', {
      configurable: true,
      get() { return base.innerHTML; },
      set(v) {
        base.innerHTML = v;
        el.children = base.children;
        el.childNodes = el.children.slice();
      }
    });
    el.querySelectorAll = sel => base.querySelectorAll(sel);
    el.querySelector = sel => base.querySelector(sel);
    el.setAttribute = (k, v) => base.setAttribute(k, v);
    el.getAttribute = k => base.getAttribute(k);
    el.removeAttribute = k => base.removeAttribute(k);
    el.hasAttribute = k => base.hasAttribute(k);
    el.matchesSelector = sel => base.matchesSelector(sel);
    Object.defineProperty(el, 'id', {
      configurable: true,
      get() { return base.id; },
      set(v) { base.id = v; }
    });
    el.closest = sel => {
      let cur = el;
      while (cur) {
        if (typeof cur.matchesSelector === 'function' && cur.matchesSelector(sel)) return cur;
        cur = cur.parentNode || cur.parentElement;
      }
      return null;
    };
    return el;
  };

  const chatRoot = doc.createElement('div');
  chatRoot.setAttribute('id', 'chat');
  doc.body.appendChild(chatRoot);

  const mes = doc.createElement('div');
  mes.setAttribute('class', 'mes');
  mes.setAttribute('mesid', '0');
  mes.setAttribute('is_user', 'false');
  const mesText = doc.createElement('div');
  mesText.setAttribute('class', 'mes_text');
  mes.appendChild(mesText);
  chatRoot.appendChild(mes);

  // Trap any write to mesText.innerHTML after initial setup
  let mesTextInnerHtmlWrites = 0;
  const origInnerHtmlDesc = Object.getOwnPropertyDescriptor(mesText, 'innerHTML');
  Object.defineProperty(mesText, 'innerHTML', {
    configurable: true,
    get() { return origInnerHtmlDesc.get.call(mesText); },
    set(v) {
      mesTextInnerHtmlWrites += 1;
      origInnerHtmlDesc.set.call(mesText, v);
    }
  });

  const monsterEntry = {
    codexId: 'creature:余烬跳火',
    name: '余烬跳火',
    subkind: 'monster',
    domain: 'monster',
    category: '元素魔物',
    imageUrl: 'https://cdn.example/ember.webp',
    remoteHook: '岩缝间跃动的一团橘红火苗。',
    content: '外观特征: 形如拳头大小的跳动火球。'
  };
  let catalogLoaded = false;
  let unlockedState = false;
  let imageUnmaskedState = false;
  const rawChat = [{
    is_user: false,
    is_system: false,
    mes: '溪谷夜雾渐浓，『余烬跳火』掠过。\n<world_appear>\n余烬跳火\n</world_appear>\n<books_info>\n魔物|余烬跳火|外观特征\n</books_info>'
  }];

  const host = {
    document: doc,
    frames: [],
    localStorage: { getItem: () => null, setItem: () => {} },
    SillyTavern: { getContext: () => ({ chat: rawChat }) }
  };
  host.top = host;
  host.parent = host;

  const api = {
    store: {
      getPrefs: () => ({ modTextFloat: true, modCreature: true, weatherBracket: '『』' }),
      getSnapshot: () => ({ currentSubRegion: { base: { label: '晴朗' } } }),
      subscribe: () => () => {}
    },
    domains: {
      getCatalog: d => (catalogLoaded && d === 'creature'
        ? { all: [monsterEntry], enabled: [monsterEntry], byName: { '余烬跳火': monsterEntry } }
        : { all: [], enabled: [], byName: {} }),
      getEvaluatedState: d => (catalogLoaded && d === 'creature'
        ? { enabled: true, all: [monsterEntry], candidates: [], pickedIds: [], unlocked: unlockedState ? { 'creature:余烬跳火': true } : {} }
        : { enabled: true, all: [], candidates: [], pickedIds: [], unlocked: {} })
    },
    codex: {
      getDomainCodex: d => (d === 'creature'
        ? { unlocked: unlockedState ? { 'creature:余烬跳火': true } : {}, fragmentLights: {}, imageUnmasked: { 'creature:余烬跳火': imageUnmaskedState } }
        : { unlocked: {} })
    }
  };

  // Helper to build initial sanitized prose + TH-render status bar
  const pProse = doc.createElement('p');
  pProse.appendChild(doc.createTextNode('溪谷夜雾渐浓，『余烬跳火』掠过。'));
  pProse.appendChild(doc.createElement('br'));
  pProse.appendChild(doc.createTextNode('余烬跳火'));
  pProse.appendChild(doc.createElement('br'));
  pProse.appendChild(doc.createTextNode('魔物|余烬跳火|外观特征'));
  mesText.appendChild(pProse);

  const buildThRenderPair = () => {
    const thDiv = doc.createElement('div');
    thDiv.setAttribute('class', 'TH-render');
    const thIframe = doc.createElement('iframe');
    thIframe.setAttribute('data-th', '1');
    thDiv.appendChild(thIframe);
    const thBtn = doc.createElement('div');
    thBtn.setAttribute('class', 'TH-collapse-code-block-button');
    thBtn.textContent = '折叠代码';
    const thPre = doc.createElement('pre');
    thPre.setAttribute('class', 'hidden!');
    const thCode = doc.createElement('code');
    thCode.textContent = '<body><script>window.dlcStatusBar=1;/* 『余烬跳火』 <world_appear>假代码块</world_appear> */</script></body>';
    thPre.appendChild(thCode);
    return { thDiv, thIframe, thBtn, thPre, thCode };
  };

  // Phase 1: First scan BEFORE TH-render mounts & BEFORE catalog loads (simulates early boot race)
  const ctrl = createTextFloatController(host, { api });
  try {
    ctrl.scanNow('th-phase-1-before-th-mount');
    assert.strictEqual(mesTextInnerHtmlWrites, 0, 'Phase 1: zero mesText.innerHTML writes');
    const initialCard = mesText.querySelector('.aw-world-appear-card');
    assert.ok(initialCard, 'Phase 1: initial unresolved card mounted');
    assert.strictEqual(initialCard.getAttribute('data-aw-appear-unresolved'), '1', 'Phase 1: unresolved before catalog loads');

    // Phase 2: JS-Slash-Runner mounts .TH-render + iframe + hidden <pre><code> AFTER initial card scan
    const { thDiv, thIframe, thBtn, thPre, thCode } = buildThRenderPair();
    mesText.appendChild(thDiv);
    mesText.appendChild(thBtn);
    mesText.appendChild(thPre);

    // Now catalog loads AND monster unlocks -> desiredSig changes, triggering secondary in-place refresh!
    catalogLoaded = true;
    unlockedState = true;
    imageUnmaskedState = true;
    ctrl.scanNow('th-phase-2-secondary-refresh-after-th-mount');

    assert.strictEqual(mesTextInnerHtmlWrites, 0, 'Phase 2: secondary refresh performs zero mesText.innerHTML writes');
    assert.strictEqual(mesText.querySelector('.TH-render'), thDiv, 'Phase 2: .TH-render is exact same DOM object reference (===)');
    assert.strictEqual(mesText.querySelector('.TH-render').querySelector('iframe'), thIframe, 'Phase 2: TH-render iframe is exact same DOM object reference (===)');
    assert.strictEqual(mesText.querySelector('pre'), thPre, 'Phase 2: hidden <pre> is exact same DOM object reference (===)');
    assert.strictEqual(thCode.querySelectorAll('.aw-lore-term').length, 0, 'Phase 2: highlightMesText skips <pre><code> terms');
    assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 1, 'Phase 2: exactly 1 upgraded world_appear card');
    const upgradedCard = mesText.querySelector('.aw-world-appear-card');
    assert.strictEqual(upgradedCard.getAttribute('data-aw-appear-unresolved'), '0', 'Phase 2: card upgraded in place to resolved catalog entry');
    assert.strictEqual(upgradedCard.getAttribute('data-aw-image-unmasked'), '1', 'Phase 2: card upgraded in place to imageUnmasked=1');

    // Phase 3: Tags removed -> card retracts without touching .TH-render or iframe
    rawChat[0].mes = '溪谷夜雾渐浓，『余烬跳火』掠过。';
    ctrl.scanNow('th-phase-3-retract');
    assert.strictEqual(mesTextInnerHtmlWrites, 0, 'Phase 3: retraction performs zero mesText.innerHTML writes');
    assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 0, 'Phase 3: world_appear card cleanly retracted');
    assert.strictEqual(mesText.querySelectorAll('.aw-books-info-banner').length, 0, 'Phase 3: books_info banner cleanly retracted');
    assert.strictEqual(mesText.querySelector('.TH-render'), thDiv, 'Phase 3: .TH-render preserved (===) on retraction');
    assert.strictEqual(thDiv.querySelector('iframe'), thIframe, 'Phase 3: iframe preserved (===) on retraction');

    // Phase 4: Literal tags present in DOM while .TH-render already exists (both custom element & text literal)
    const pLit = doc.createElement('p');
    pLit.appendChild(doc.createTextNode('火光一闪。<world_appear>余烬跳火</world_appear><books_info>余烬跳火|外观特征</books_info>'));
    mesText.insertBefore(pLit, thDiv);
    ctrl.scanNow('th-phase-4-literal-with-existing-th-render');
    assert.strictEqual(mesTextInnerHtmlWrites, 0, 'Phase 4: literal replacement performs zero mesText.innerHTML writes');
    assert.strictEqual(mesText.querySelectorAll('.aw-world-appear-card').length, 1, 'Phase 4: literal world_appear locally replaced with card');
    assert.strictEqual(mesText.querySelectorAll('.aw-books-info-banner').length, 1, 'Phase 4: literal books_info locally replaced with banner');
    assert.strictEqual(mesText.querySelector('.TH-render'), thDiv, 'Phase 4: .TH-render preserved (===) during literal tag replacement');
    assert.strictEqual(thDiv.querySelector('iframe'), thIframe, 'Phase 4: iframe preserved (===) during literal tag replacement');
  } finally {
    ctrl.destroy();
  }
});

runTest('V2.1 plant explicit contract :: sectionFloors gates dossier + silhouette and never mutates the backend codex', 'known plant shows title and 核心定义 only; 外观特征/获取与生长环境/特性与用途 stay masked and the illustration stays a black silhouette until peek or browseAll', () => {
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
  const { w3ReadEntity } = require('../src/loreScanner');

  const plant = w3ReadEntity({
    uid: 951,
    comment: '[DLC][植物][霜月铃兰]',
    content: [
      '背后的故事: 守夜人用霜月铃兰标记归途。',
      '植物-霜月铃兰:',
      '  植物分类: 超凡魔法植物-夜放香草',
      '  品质与层级: 优良（对应第二层级）',
      '  出现大区: 诺斯加德',
      '  出现地貌: 针叶林与溪谷',
      '  时令: 秋',
      '  核心定义: 只在霜月夜绽放的铃兰。',
      '  外观特征: 花冠泛着银白冷光。',
      '  获取与生长环境: 霜降后于溪谷采集。',
      '  特性与用途:',
      '    夜行提神: 佩戴可驱散困意。',
      '    祭仪香料: 用于冬祭熏香。'
    ].join('\n')
  });
  plant.imageUrl = 'https://images.example.test/frost-lily.webp';
  plant.imageUrls = [plant.imageUrl];

  const plantCodex = {
    unlocked: { [plant.id]: plant },
    imageUnmasked: { [plant.id]: false },
    sectionFloors: { [plant.id]: { definition: 2 } }
  };
  const snapshotSectionFloors = JSON.stringify(plantCodex.sectionFloors);
  const snapshotImageUnmasked = JSON.stringify(plantCodex.imageUnmasked);

  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const UI = {
    doc,
    codexModal: modal,
    codexTheme: 'journal',
    plantPeekFields: new Set(),
    materialPeekFields: new Set(),
    creatureCodex: {
      subkind: 'plant', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 1, peekEntry: '', peekFields: new Set()
    }
  };
  const api = {
    domains: {
      getCatalog: dom => (dom === 'material'
        ? { all: [], enabled: [], plants: [plant] }
        : { all: [plant], plants: [plant] }),
      getEvaluatedState: () => ({
        entries: [], plants: [plant], materials: [],
        rows: [{ entry: plant, name: plant.name, entryId: plant.id, domain: 'creature', subkind: 'plant', probability: .2493, weight: .22, totalWeight: .3, poolShare: .7333, wildAppearChance: .34, randomPoolEligible: true, probabilityReason: 'wild_random', eligibleHere: true }],
        plantPoolSummary: { randomPoolCount: 1, totalWeight: .3, wildAppearChance: .34, eligibleCount: 1, guaranteedCount: 0 }
      })
    },
    codex: {
      getDomainCodex: d => (d === 'plant' ? plantCodex : { unlocked: {}, seen: [], fragmentLights: {} }),
      getEntryPresentation: () => ({ probFrac: .2493, guaranteedHere: false, probabilityReason: 'wild_random', admission: { channel: 'plant_pool' }, rarityLabel: '奇珍', rarityLabelSource: 'weight', activeHere: true })
    },
    pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }), setItemMode: () => {}, toggleItemMuted: () => {} },
    injection: { getNextTurnCues: () => [] },
    store: { getPrefs: () => ({ pureChassis: false, occultSystemEnabled: false }) }
  };
  const ctx = { UI, opts: { api }, renderCodexModal: () => {} };
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createCreatureCodexPage(ctx);
  const pageState = page.initialState();
  ctx.renderCodexModal = () => page.render(ctx, shell, pageState, { domainChanged: false });
  const reader = () => shell.bodyDiv.querySelector('.aw-codex-reader');
  const readerHtml = () => reader().innerHTML;
  const fragState = key => {
    const el = shell.bodyDiv.querySelector(`[data-aw-codex-fragment="${key}"]`);
    return el ? el.getAttribute('data-aw-creature-fragment-state') : null;
  };
  const img = () => shell.bodyDiv.querySelector('.aw-codex-img');

  page.render(ctx, shell, pageState, { domainChanged: true });
  assert.ok(readerHtml().includes(plant.name), 'known plant shows its real title');
  assert.ok(shell.bodyDiv.innerHTML.includes('本区概率 34%') && shell.bodyDiv.innerHTML.includes('随机池植物: 1') && shell.bodyDiv.innerHTML.includes('本区适配植物: 1'), 'plant summary shows the backend random-pool statistics');
  assert.ok(shell.bodyDiv.innerHTML.includes('本区概率') && shell.bodyDiv.innerHTML.includes('24.93%') && !shell.bodyDiv.innerHTML.includes('野外随机显现'), 'plant directory and detail show only the unified backend probability');
  assert.ok(readerHtml().includes('data-aw-rarity-source="weight"') && readerHtml().includes('显式权重推导'), 'revealed detail shows the backend rarity source without backfilling it');
  assert.strictEqual(fragState('definition'), 'encounter', '核心定义 lit by sectionFloors renders as encounter');
  assert.strictEqual(fragState('appearance'), 'hidden', '外观特征 stays masked without sectionFloors appearance');
  assert.strictEqual(fragState('harvest'), 'hidden', '获取与生长环境 stays masked without sectionFloors growth');
  assert.strictEqual(fragState('use_0'), 'hidden', '特性与用途 child stays masked without sectionFloors usage');
  assert.ok(readerHtml().includes('只在霜月夜绽放的铃兰。'), 'lit 核心定义 prose is visible');
  assert.ok(!readerHtml().includes('花冠泛着银白冷光。') && !readerHtml().includes('霜降后于溪谷采集。') && !readerHtml().includes('夜行提神'), 'unlit plant sections never leak their prose');
  assert.ok(img() && img().classList.contains('aw-codex-img--silhouette'), 'imageUnmasked:false plant keeps a pure black silhouette');
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-img-zoom="1"]'), null, 'imageUnmasked:false plant blocks the HD lightbox');
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-codex-peek-entry="1"]'), null, 'partially lit plant removes top-bar 偷偷看 button');

  // Single-fragment temporary peek
  shell.bodyDiv.querySelector('[data-aw-codex-fragment="harvest"]').onclick({ stopPropagation() {} });
  assert.strictEqual(fragState('harvest'), 'peek', 'clicking a masked plant fragment temporarily reveals it');
  assert.ok(readerHtml().includes('霜降后于溪谷采集。'), 'peeked 获取与生长环境 prose is visible');
  assert.strictEqual(fragState('appearance'), 'hidden', 'single-fragment peek keeps other plant sections masked');
  assert.ok(img() && img().classList.contains('aw-codex-img--silhouette'), 'single-fragment peek keeps the silhouette');

  // Click remaining fragments and silhouette directly to reveal & re-hide
  shell.bodyDiv.querySelector('[data-aw-codex-fragment="appearance"]').onclick({ stopPropagation() {} });
  shell.bodyDiv.querySelectorAll('[data-aw-codex-fragment^="use_"]').forEach(btn => btn.onclick({ stopPropagation() {} }));
  shell.bodyDiv.querySelector('[data-aw-img-box="silhouette"]').onclick({ stopPropagation() {} });
  assert.ok(readerHtml().includes('花冠泛着银白冷光。') && readerHtml().includes('夜行提神') && readerHtml().includes('祭仪香料'), 'per-block clicks reveal every plant section');
  assert.ok(img() && !img().classList.contains('aw-codex-img--silhouette'), 'clicking silhouette temporarily unmasks the plant illustration');

  shell.bodyDiv.querySelector('[data-aw-codex-fragment="appearance"]').onclick({ stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-silhouette-rehide="1"]').onclick({ stopPropagation() {} });
  assert.strictEqual(fragState('appearance'), 'hidden', 'clicking peeked fragment restores the plant mask');
  assert.ok(img() && img().classList.contains('aw-codex-img--silhouette'), 'clicking corner re-hide restores the plant silhouette');

  // Global browseAll
  UI.creatureCodex.browseAll = true;
  page.render(ctx, shell, pageState, { domainChanged: false });
  assert.ok(readerHtml().includes('花冠泛着银白冷光。') && readerHtml().includes('夜行提神'), 'browseAll reveals every plant section');
  assert.ok(img() && !img().classList.contains('aw-codex-img--silhouette'), 'browseAll unmasks the plant illustration');
  UI.creatureCodex.browseAll = false;
  page.render(ctx, shell, pageState, { domainChanged: false });
  assert.strictEqual(fragState('appearance'), 'hidden', 'turning browseAll off restores the plant mask');

  assert.strictEqual(JSON.stringify(plantCodex.sectionFloors), snapshotSectionFloors, 'peek/browseAll never mutate plantCodex.sectionFloors');
  assert.strictEqual(JSON.stringify(plantCodex.imageUnmasked), snapshotImageUnmasked, 'peek/browseAll never mutate plantCodex.imageUnmasked');

  // Backend finally unlocks appearance + unmasks the image
  plantCodex.sectionFloors[plant.id].appearance = 5;
  plantCodex.imageUnmasked[plant.id] = true;
  page.render(ctx, shell, pageState, { domainChanged: false });
  assert.strictEqual(fragState('appearance'), 'encounter', 'sectionFloors appearance unlocks 外观特征 permanently');
  assert.ok(img() && !img().classList.contains('aw-codex-img--silhouette'), 'imageUnmasked:true unmaskes the plant illustration');
  assert.ok(shell.bodyDiv.querySelector('[data-aw-img-zoom="1"]'), 'imageUnmasked:true enables the HD lightbox');
});

runTest('V2.1 plant explicit contract :: textFloat plant rows and world_appear cards honour getDomainCodex("plant")', 'reads the plant codex, keeps imageUnmasked:false, and unmasks only after appearance/imageUnmasked land', () => {
  const plant = {
    id: 'creature:plant:frost-lily',
    codexId: 'creature:plant:frost-lily',
    name: '霜月铃兰',
    subkind: 'plant',
    domain: 'plant',
    category: '超凡魔法植物',
    imageUrl: 'https://images.example.test/frost-lily.webp',
    fields: {
      '核心定义': '只在霜月夜绽放的铃兰。',
      '外观特征': '花冠泛着银白冷光。',
      '获取与生长环境': '霜降后于溪谷采集。',
      '特性与用途': '夜行提神：佩戴可驱散困意。'
    }
  };
  const plantCodex = {
    unlocked: { [plant.id]: plant },
    imageUnmasked: { [plant.id]: false },
    sectionFloors: { [plant.id]: { definition: 2 } }
  };
  const codexCalls = Object.create(null);
  const doc = createMockDocument();
  doc.head = doc.body;
  doc.documentElement = doc.body;
  const origCreateElement = doc.createElement.bind(doc);
  doc.createElement = tag => {
    const el = origCreateElement(tag);
    if (!Object.getOwnPropertyDescriptor(el, 'firstElementChild')) {
      Object.defineProperty(el, 'firstElementChild', { configurable: true, get() { return (this.children || [])[0] || null; } });
    }
    if (!Object.getOwnPropertyDescriptor(el, 'firstChild')) {
      Object.defineProperty(el, 'firstChild', { configurable: true, get() { return (this.children || [])[0] || null; } });
    }
    if (typeof el.closest !== 'function') el.closest = () => null;
    if (typeof el.insertBefore !== 'function') {
      el.insertBefore = function (child, ref) {
        if (child.parentElement && Array.isArray(child.parentElement.children)) {
          child.parentElement.children = child.parentElement.children.filter(c => c !== child);
        }
        child.parentElement = this; child.parentNode = this;
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx >= 0) this.children.splice(idx, 0, child); else this.children.push(child);
        return child;
      };
    }
    if (typeof el.removeChild !== 'function') {
      el.removeChild = function (child) {
        this.children = this.children.filter(c => c !== child);
        if (child.parentElement === this) { child.parentElement = null; child.parentNode = null; }
        return child;
      };
    }
    return el;
  };
  doc.createTextNode = value => ({
    nodeType: 3,
    nodeValue: String(value),
    parentNode: null,
    parentElement: null,
    get textContent() { return this.nodeValue; },
    remove() { const p = this.parentNode; if (p && typeof p.removeChild === 'function') p.removeChild(this); }
  });
  const chat = doc.createElement('div');
  chat.id = 'chat';
  doc.body.appendChild(chat);
  const mes = doc.createElement('div');
  mes.setAttribute('class', 'mes_text');
  chat.appendChild(mes);
  const textNode = doc.createTextNode('<world_appear>\n霜月铃兰\n</world_appear>');
  const nodeList = [textNode];
  textNode.parentNode = mes;
  textNode.parentElement = mes;
  Object.defineProperty(mes, 'childNodes', { configurable: true, get() { return nodeList.slice(); } });
  mes.insertBefore = (child, ref) => {
    const idx = ref ? nodeList.indexOf(ref) : -1;
    if (idx >= 0) nodeList.splice(idx, 0, child); else nodeList.push(child);
    child.parentNode = mes; child.parentElement = mes;
    if (child.nodeType === 1) {
      const kids = mes.children;
      const rIdx = ref ? kids.indexOf(ref) : -1;
      if (rIdx >= 0) kids.splice(rIdx, 0, child); else kids.push(child);
    }
    return child;
  };
  mes.removeChild = child => {
    const i = nodeList.indexOf(child);
    if (i >= 0) nodeList.splice(i, 1);
    mes.children = mes.children.filter(c => c !== child);
    child.parentNode = null; child.parentElement = null;
    return child;
  };
  const api = {
    store: { getPrefs: () => ({ weatherBracket: '「」' }), getSnapshot: () => null, subscribe: () => () => {} },
    domains: {
      getCatalog: id => (id === 'creature' ? { all: [plant], plants: [plant] } : { all: [], enabled: [], byName: {} }),
      getEvaluatedState: () => ({ enabled: true, all: [], candidates: [], pickedIds: [], unlocked: {} })
    },
    codex: {
      getDomainCodex(domain) {
        codexCalls[domain] = (codexCalls[domain] || 0) + 1;
        return domain === 'plant' ? plantCodex : { unlocked: {}, seen: [], records: [], fragmentLights: {} };
      }
    }
  };
  const host = { document: doc, frames: [], localStorage: { getItem: () => null, setItem: () => {} } };
  host.top = host; host.parent = host;
  const ctrl = createTextFloatController(host, { api });
  try {
    ctrl.scanNow('plant-contract-masked');
    assert.ok(codexCalls.plant >= 1, 'buildPublicTermIndex reads getDomainCodex("plant")');
    const row = ctrl.TF.publicIndex.rows.find(r => r.domain === 'plant');
    assert.ok(row, 'plant entry is indexed as a plant row');
    assert.strictEqual(row.backendDomain, 'plant', 'plant rows use the plant backend domain');
    assert.strictEqual(row.unlocked, true, 'plant row is unlocked from the plant codex');
    assert.strictEqual(row.imageUnmasked, false, 'plant row keeps imageUnmasked:false while appearance is unlit');
    assert.ok(row.lights.keys.has('definition') && !row.lights.keys.has('appearance'), 'plant lights come from sectionFloors');
    const card = mes.querySelector('.aw-world-appear-card');
    assert.ok(card, 'world_appear tag renders a plant card');
    assert.strictEqual(card.getAttribute('data-aw-image-unmasked'), '0', 'world_appear plant card stays a silhouette');

    plantCodex.sectionFloors[plant.id].appearance = 5;
    plantCodex.imageUnmasked[plant.id] = true;
    ctrl.scanNow('plant-contract-unmasked');
    const row2 = ctrl.TF.publicIndex.rows.find(r => r.domain === 'plant');
    assert.strictEqual(row2.imageUnmasked, true, 'plant row unmasks once appearance + imageUnmasked land');
    const card2 = mes.querySelector('.aw-world-appear-card');
    assert.ok(card2, 'world_appear plant card survives the refresh');
    assert.strictEqual(card2.getAttribute('data-aw-image-unmasked'), '1', 'world_appear plant card unmasks after appearance unlock');
  } finally {
    ctrl.destroy();
  }
});


runTest('Frontend teardown closure', 'UI remount keeps subscriptions and SDK handles flat', () => {
  const doc = createMockDocument();
  const host = { document: doc, localStorage: { getItem: () => null, setItem() {} } };
  let activeSubscriptions = 0;
  let totalSubscriptions = 0;
  let totalUnsubscriptions = 0;
  const api = {
    store: {
      getPrefs: () => ({}),
      getSnapshot: () => null,
      subscribe() {
        activeSubscriptions += 1;
        totalSubscriptions += 1;
        return () => { activeSubscriptions -= 1; totalUnsubscriptions += 1; };
      }
    },
    domains: { list: () => [] },
    codex: { getDisclosureBracket: () => ({ raw: '《》', open: '《', close: '》' }) }
  };
  for (let cycle = 0; cycle < 3; cycle += 1) {
    const ctrl = createMapUiController(host, { api });
    assert.strictEqual(activeSubscriptions, 1, `cycle ${cycle} has exactly one live UI store subscription`);
    const sdk = host.AstariaWeather.ui;
    let shellObserverDisconnects = 0;
    let viewportCleanups = 0;
    let themeCleanups = 0;
    ctrl.UI.codexModal = Object.assign(doc.createElement('div'), {
      _awShell: { _awBookObserver: { disconnect() { shellObserverDisconnects += 1; } } },
      _awCleanupViewportClamp() { viewportCleanups += 1; },
      _awThemeSyncCleanup() { themeCleanups += 1; }
    });
    let disposed = 0;
    sdk.registerStudioPlugin({ id: 'custom_teardown_probe', plugin: { mountPane() {}, dispose() { disposed += 1; } } });
    assert.strictEqual(sdk.unregisterStudioPlugin('custom_teardown_probe'), true, 'public studio plugin unregister succeeds');
    assert.strictEqual(disposed, 1, 'unregister invokes plugin dispose exactly once');
    let pageDisposed = 0;
    let pageSecondaryDisposed = 0;
    sdk.registerCodexPage({ id: 'custom_teardown_page', label: '清理探针', order: 999, capabilities: [], render() {}, destroy() { pageDisposed += 1; }, dispose() { pageSecondaryDisposed += 1; } });
    assert.strictEqual(sdk.unregisterCodexPage('custom_teardown_page'), true, 'public codex page unregister succeeds');
    assert.strictEqual(pageDisposed, 1, 'unregister invokes page destroy exactly once');
    assert.strictEqual(pageSecondaryDisposed, 0, 'registry prefers destroy and does not double-dispose');
    ctrl.destroy();
    ctrl.destroy();
    assert.strictEqual(sdk.registerHudApplet({ id: 'post_destroy_applet', elementId: 'post_destroy_applet' }), false, 'destroyed SDK rejects applet registration');
    assert.strictEqual(sdk.registerChatPortal({ id: 'post_destroy_portal' }), false, 'destroyed SDK rejects portal registration');
    assert.strictEqual(sdk.registerCodexPage({ id: 'post_destroy_page' }), false, 'destroyed SDK rejects page registration');
    assert.strictEqual(sdk.registerStudioPlugin({ id: 'post_destroy_studio' }), false, 'destroyed SDK rejects studio registration');
    assert.strictEqual(sdk.unregisterHudApplet('post_destroy_applet'), false, 'destroyed SDK rejects applet unregister');
    assert.strictEqual(sdk.unregisterChatPortal('post_destroy_portal'), false, 'destroyed SDK rejects portal unregister');
    assert.strictEqual(sdk.unregisterCodexPage('post_destroy_page'), false, 'destroyed SDK rejects page unregister');
    assert.strictEqual(sdk.unregisterStudioPlugin('post_destroy_studio'), false, 'destroyed SDK rejects studio unregister');
    assert.strictEqual(ctrl.openCodexForTerm('post_destroy_term', 'creature'), null, 'destroyed controller cannot mount a codex page');
    assert.strictEqual(activeSubscriptions, 0, `cycle ${cycle} releases the UI store subscription`);
    assert.strictEqual(shellObserverDisconnects, 1, `cycle ${cycle} disconnects the codex shell observer`);
    assert.strictEqual(viewportCleanups, 1, `cycle ${cycle} releases codex viewport resources`);
    assert.strictEqual(themeCleanups, 1, `cycle ${cycle} releases codex theme listeners`);
    assert.strictEqual(host.AstariaWeather && host.AstariaWeather.ui, undefined, `cycle ${cycle} removes the owned SDK handle`);
  }
  assert.strictEqual(totalSubscriptions, 3);
  assert.strictEqual(totalUnsubscriptions, 3);
});

runTest('Codex compatibility', 'legacy reset confirmation uses the modal host; public resource search excludes private fields', () => {
  const { confirmCodexReset } = require('../src/ui/host/overlayManager');
  const { creatureResourcePublicSearchText } = require('../src/ui/units/creatureResourceUnit');
  const modalWindow = { confirm: message => message === '接受' };
  const UI = { codexModal: { ownerDocument: { defaultView: modalWindow } }, doc: { defaultView: { confirm: () => true } } };
  assert.strictEqual(confirmCodexReset(UI, '取消'), false);
  assert.strictEqual(confirmCodexReset(UI, '接受'), true);
  const text = creatureResourcePublicSearchText({ name: '隐名', fields: { 出现地貌: '草原', 核心定义: '隐秘定义' } }, 'plant');
  assert.match(text, /草原/);
  assert.doesNotMatch(text, /隐名|隐秘定义/);
});

runTest('Master refresh', 'one controller subscription and one token bar computation per evaluated frequency change', () => {
  const { createMapUiController } = require('../src/ui');
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem() {} } };
  const listeners = new Set();
  let previews = 0;
  const snapshot = { msgId: 1 };
  const api = {
    store: { getPrefs: () => ({}), getSnapshot: () => snapshot,
      subscribe(topics, fn) {
        const notify = keys => fn(keys.filter(k => topics.includes(k)));
        listeners.add(notify);
        return () => listeners.delete(notify);
      } },
    injection: { previewTokenStats() { previews++; return {}; } }
  };
  const ctrl = createMapUiController({ document: doc }, { api });
  try {
    const modal = doc.createElement('div');
    doc.body.appendChild(modal);
    Object.assign(ctrl.UI, { doc, codexModal: modal, codexOpen: true });
    ctrl.setActiveTab('master');
    assert.strictEqual(listeners.size, 1);
    const before = modal.querySelector('.aw-master-workbench');
    assert.ok(before);
    assert.strictEqual(previews, 1);
    for (const notify of listeners) notify(['prefs', 'frequency']);
    assert.strictEqual(modal.querySelector('.aw-master-workbench'), before);
    assert.strictEqual(previews, 1);
    for (const notify of listeners) notify(['snapshot', 'catalog', 'tokenBudget']);
    assert.notStrictEqual(modal.querySelector('.aw-master-workbench'), before);
    assert.strictEqual(previews, 2);
  } finally { ctrl.destroy(); }
  assert.strictEqual(listeners.size, 0);
});

runTest('Frontend teardown closure', 'master page unsubscribes and ignores late store callbacks', () => {
  const { createInitialUiState } = require('../src/ui/host/domUtils');
  const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
  const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem() {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  let liveSubscriptions = 0;
  let unsubscriptions = 0;
  let lateCallback = null;
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'master' }),
    opts: { api: { store: {
      getPrefs: () => ({}),
      getSnapshot: () => null,
      subscribe(_topics, callback) {
        liveSubscriptions += 1;
        lateCallback = callback;
        return () => { liveSubscriptions -= 1; unsubscriptions += 1; };
      }
    } } }
  };
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createMasterControlCodexPage(ctx);
  page.render(ctx, shell, {}, { domainChanged: true });
  assert.strictEqual(liveSubscriptions, 1, 'master render opens one store subscription');
  page.destroy();
  page.destroy();
  assert.strictEqual(liveSubscriptions, 0, 'master destroy releases the subscription once');
  assert.strictEqual(unsubscriptions, 1, 'double destroy does not double-unsubscribe');
  shell.bodyDiv.innerHTML = 'destroyed-sentinel';
  assert.doesNotThrow(() => lateCallback && lateCallback(['prefs']), 'late store callback is safe after destroy');
  assert.strictEqual(shell.bodyDiv.innerHTML, 'destroyed-sentinel', 'late store callback cannot rerender a destroyed master page');
});

runTest('Frontend teardown closure', 'MemoBook and TextFloat remount without listener or timer accumulation', () => {
  const doc = createMockDocument();
  doc.head = doc.createElement('head');
  doc.documentElement = doc.body;
  let docAdds = 0;
  let docRemoves = 0;
  doc.addEventListener = () => { docAdds += 1; };
  doc.removeEventListener = () => { docRemoves += 1; };
  const chatRoot = doc.createElement('div');
  chatRoot.id = 'chat';
  doc.body.appendChild(chatRoot);
  let hostAdds = 0;
  let hostRemoves = 0;
  const host = {
    document: doc,
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() { hostAdds += 1; },
    removeEventListener() { hostRemoves += 1; }
  };
  let activeSubscriptions = 0;
  let totalUnsubscriptions = 0;
  const mockApi = {
    store: {
      getSnapshot: () => null,
      getPrefs: () => ({ modTextFloat: true, modMemoBook: true, textFloatFontSize: 16, iconMode: 'svg', codexTheme: 'archive', weatherBracket: '「」', memoWidthPct: 84, memoHeightPct: 80 }),
      subscribe() {
        activeSubscriptions += 1;
        return () => { activeSubscriptions -= 1; totalUnsubscriptions += 1; };
      }
    },
    domains: {
      getCatalog: () => ({ all: [], enabled: [], byName: {} }),
      getEvaluatedState: () => ({ enabled: false, entries: [], rows: [], unlocked: {} })
    },
    codex: {
      getDomainCodex: () => ({ unlocked: {} }),
      memo: {
        loadMemoBook: () => ({ order: [], entries: {}, groups: {}, stickers: [], inbox: [], torn: {} }),
        loadMemoShare: () => null,
        loadFavoriteMemes: () => [],
        listMemoVaultSnapshots: () => [],
        getTurnKey: () => 'turn-1',
        acknowledgeTurn() {}
      }
    }
  };
  for (let cycle = 0; cycle < 3; cycle += 1) {
    const tfCtrl = createTextFloatController(host, { api: mockApi });
    const memoCtrl = createMemoBookController(host, { api: mockApi });
    tfCtrl.start();
    memoCtrl.start();
    memoCtrl.MB.doc = doc;
    memoCtrl.openBook();
    assert.strictEqual(activeSubscriptions, 2, `cycle ${cycle} has one TextFloat and one MemoBook subscription`);
    tfCtrl.destroy();
    memoCtrl.destroy();
    const subscriptionsAfterDestroy = totalUnsubscriptions;
    const docAddsAfterDestroy = docAdds;
    tfCtrl.start();
    assert.strictEqual(totalUnsubscriptions, subscriptionsAfterDestroy, `cycle ${cycle} destroyed TextFloat start does not resubscribe`);
    assert.strictEqual(activeSubscriptions, 0, `cycle ${cycle} destroyed TextFloat start cannot revive the store subscription`);
    assert.strictEqual(docAdds, docAddsAfterDestroy, `cycle ${cycle} destroyed TextFloat start cannot rebind document listeners`);
    assert.strictEqual(activeSubscriptions, 0, `cycle ${cycle} releases both subscriptions`);
    assert.strictEqual(tfCtrl.TF.docEventDisposers.size, 0, `cycle ${cycle} clears document listener disposers`);
    assert.strictEqual(tfCtrl.TF.styleDocs.size, 0, `cycle ${cycle} clears visited style documents`);
    assert.strictEqual(memoCtrl.MB._eventRoot, null, `cycle ${cycle} clears the MemoBook event root`);
    assert.strictEqual(memoCtrl.MB._hudUnlockListener, null, `cycle ${cycle} clears the MemoBook listener handle`);
    assert.strictEqual(memoCtrl.MB._timers.size, 0, `cycle ${cycle} clears tracked MemoBook timers`);
    assert.strictEqual(memoCtrl.MB._pointerDisposers.size, 0, `cycle ${cycle} clears MemoBook drag disposers`);
  }
  assert.strictEqual(totalUnsubscriptions, 6);
  assert.strictEqual(hostAdds, hostRemoves, 'every host-level MemoBook listener is removed');
  assert.ok(docAdds >= 3 && docRemoves >= 3, 'document listeners are repeatedly bound and removed');
});

runTest('Catalog API boundary', 'creature rarity and resource biome normalization prefer astariaApi wrappers', () => {
  const { creaturePreviewRender } = require('../src/ui/studio/creaturePreviewUnit');
  const { createW3ResourceStudioPlugin } = require('../src/ui/studio/resourceStudioPlugin');
  let rarityCalls = 0;
  let resolveCalls = 0;
  let scanCalls = 0;
  const opts = { api: {
    authoring: {
      normalizeCreatureRarity(value) { rarityCalls += 1; return value === '少见' ? '接口稀有档' : value; },
      previewEntry(_domain, payload) { return { title: payload.comment, content: payload.content, diagnostics: [], canSave: true }; }
    },
    environment: {
      biomeLexResolve(value) { resolveCalls += 1; return `api_${value}`; },
      biomeLexScan(value) { scanCalls += 1; return value === '森林' ? ['api_scan_forest'] : []; }
    }
  } };
  const previewEl = createMockDocument().createElement('div');
  const form = { name: '接口归一兽', category: '自然', lifeLevel: '第二层级', rarity: '少见', abilities: [], drops: [], materials: [], fragments: [], fields: { '外形': '测试外形' } };
  creaturePreviewRender(previewEl, form, { codexTheme: 'journal', devCreatureMaskPreview: false }, opts, () => ({ comment: '接口归一兽', content: '接口归一兽' }), () => {});
  assert.strictEqual(rarityCalls, 1, 'creature preview calls the public rarity wrapper');
  assert.ok(previewEl.innerHTML.includes('接口稀有档') && !previewEl.innerHTML.includes('data-aw-rarity-tier="偶见"'), 'preview renders the API-normalized rarity instead of the backend fallback');

  const UI = {};
  const deps = { getUI: () => UI, getOpts: () => opts, getHost: () => ({}), syncSavedEntryToCodex() {}, setActiveStatus() {}, triggerRender() {} };
  const resolvePlugin = createW3ResourceStudioPlugin('plant', deps);
  resolvePlugin.applyEntryToDraft({ name: '解析地貌草', fields: { '出现地貌': '森林' }, biomeIds: ['forest'] });
  assert.deepStrictEqual(resolvePlugin.ensureDraft().terrains, ['api_forest'], 'resource hydration uses biomeLexResolve through the API');
  const scanPlugin = createW3ResourceStudioPlugin('material', deps);
  scanPlugin.applyEntryToDraft({ name: '扫描地貌晶', fields: { '出现地貌': '森林' }, biomeIds: [] });
  assert.deepStrictEqual(scanPlugin.ensureDraft().terrains, ['api_scan_forest'], 'resource fallback uses biomeLexScan through the API');
  assert.strictEqual(resolveCalls, 1);
  assert.strictEqual(scanCalls, 1);
});

runTest('v2.1.5 tt-tavern font blur & image fallback contracts', 'verifies --aw-font-scale modal injection, text-rendering:auto, codex image error fallback without DOM removal/spoiler leak, and markdown/html image extraction', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const { getAwBaseAndCommonCss } = require('../src/ui/styles/baseAndCommonStyles');
  const { renderCodexIllustrationHtml, bindCodexIllustrationEvents } = require('../src/ui/host/overlayManager');
  const { parseLoreEntries, w3ReadEntity } = require('../src/loreScanner');
  const { createMapUiController } = require('../src/ui');

  const codexCss = getAwCodexCss();
  const baseCss = getAwBaseAndCommonCss();
  assert.ok(codexCss.includes('text-rendering: auto'), 'codexStyles uses text-rendering: auto');
  assert.ok(!codexCss.includes('text-rendering: optimizeLegibility'), 'codexStyles eliminates optimizeLegibility subpixel blur');
  assert.ok(codexCss.includes('.aw-master-input') && codexCss.includes('font-size: calc(11px * var(--aw-font-scale, 1))'), 'master input raised to 11px scaled');
  assert.ok(codexCss.includes('.aw-cx-cnt { margin-left: 2px; font-size: calc(10px * var(--aw-font-scale, 1))'), 'tab badge count raised from 9px to 10px scaled');
  assert.ok(codexCss.includes('.aw-seg-btn') && codexCss.includes('font-size: calc(11px * var(--aw-font-scale, 1))'), 'segment button raised to 11px scaled');
  assert.ok(baseCss.includes('.aw-chip') && baseCss.includes('font-size: calc(11px * var(--aw-font-scale, 1))'), 'chip raised to 11px scaled');

  // Verify modal root receives --aw-font-scale
  const doc = createMockDocument();
  const win = { document: doc, innerWidth: 1280, innerHeight: 800, localStorage: { getItem: () => JSON.stringify({ fontScale: 1.15 }), setItem() {} } };
  doc.defaultView = win;
  const ctrl = createMapUiController(win, {
    api: {
      store: { subscribe: () => () => {}, getPrefs: () => ({}) },
      environment: { getCurrentSnapshot: () => null, getEffectiveGeo: () => ({}) },
      domains: { getCatalog: () => ({ all: [], byName: {} }), getEvaluatedState: () => ({}) },
      codex: { getDomainCodex: () => ({ unlocked: {} }) },
      pool: { getItemPolicy: () => ({ mode: 'normal', muted: false }) },
      injection: { getNextTurnCues: () => [] }
    }
  });
  ctrl.UI.doc = doc;
  ctrl.UI.fontScale = 1.15;
  ctrl.UI.codexModal = doc.createElement('div');
  ctrl.UI.codexModal.id = '__aw_codex_modal__';
  doc.body.appendChild(ctrl.UI.codexModal);
  ctrl.openCodexForTerm('', 'master');
  assert.strictEqual(ctrl.UI.codexModal.style.getPropertyValue('--aw-font-scale'), '1.15', 'codexModal root receives --aw-font-scale');
  ctrl.destroy();

  // Verify concealed silhouette onerror keeps box/peek button and never leaks URL or true name
  const secretUrl = 'https://i.ibb.co/secret-hash-999/hidden-dragon.webp';
  const secretName = '深渊隐龙真名';
  const silContainer = doc.createElement('div');
  silContainer.innerHTML = renderCodexIllustrationHtml({
    imageUrl: secretUrl,
    title: secretName,
    concealed: true,
    isPeekedImage: false,
    containMode: true
  });
  let peekClicked = 0;
  bindCodexIllustrationEvents(silContainer, {
    doc,
    imageUrl: secretUrl,
    title: secretName,
    concealed: true,
    isPeekedImage: false,
    onToggleImagePeek: () => { peekClicked += 1; }
  });
  const silImg = silContainer.querySelector('.aw-codex-img');
  silImg.onerror();
  const silBox = silContainer.querySelector('[data-aw-img-box="silhouette"]');
  const silErr = silContainer.querySelector('[data-aw-img-err="1"]');
  const silPeekBtn = silContainer.querySelector('[data-aw-silhouette-peek-btn="1"]');
  assert.ok(silBox, 'silhouette box remains in DOM after img.onerror');
  assert.strictEqual(silImg.style.display, 'none', 'failed silhouette img is hidden');
  assert.strictEqual(silImg.getAttribute('src'), null, 'failed silhouette img strips src to prevent leak');
  assert.strictEqual(silErr.style.display, 'flex', 'silhouette error fallback is shown');
  assert.ok(silErr.innerHTML.includes('未收录剪影加载失败'), 'silhouette error fallback shows generic message');
  assert.ok(!silErr.innerHTML.includes('i.ibb.co') && !silErr.innerHTML.includes('hidden-dragon') && !silErr.innerHTML.includes(secretName), 'concealed error fallback never leaks URL, host, filename or true name');
  assert.strictEqual(silPeekBtn, null, 'silhouette has no verbose peek bar text');
  silBox.onclick({ stopPropagation() {} });
  assert.strictEqual(peekClicked, 1, 'silhouette box remains clickable to peek after image load error');

  // Verify revealed image onerror shows host note and retry restores src
  const revContainer = doc.createElement('div');
  revContainer.innerHTML = renderCodexIllustrationHtml({
    imageUrl: secretUrl,
    title: secretName,
    concealed: false,
    isPeekedImage: false
  });
  bindCodexIllustrationEvents(revContainer, {
    doc,
    imageUrl: secretUrl,
    title: secretName,
    concealed: false,
    isPeekedImage: false
  });
  const revImg = revContainer.querySelector('.aw-codex-img');
  revImg.onerror();
  const revErr = revContainer.querySelector('[data-aw-img-err="1"]');
  assert.strictEqual(revErr.style.display, 'flex', 'revealed error fallback is shown');
  assert.ok(revErr.innerHTML.includes('配图加载失败') && revErr.innerHTML.includes('i.ibb.co'), 'revealed error fallback shows host domain');
  const retryBtn = revContainer.querySelector('[data-aw-img-retry="1"]');
  retryBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(revErr.style.display, 'none', 'retry hides error box');
  assert.strictEqual(revImg.style.display, '', 'retry restores img display');
  assert.ok(String(revImg.getAttribute('src') || '').startsWith(secretUrl), 'retry restores image src with cache-buster');

  // Verify loreScanner extractImageUrls supports Markdown and HTML <img> in image fields without false-positive on prose
  const mdParsed = parseLoreEntries([{
    uid: 1,
    comment: '[DLC][天气][星辉雾]',
    enabled: true,
    content: '自然天象-星辉雾:\n  图鉴配图: ![星辉雾](https://img.example.test/star-mist.webp "title")\n  配图: <img class="preview" src="https://cdn.example.test/star-mist-2.png">\n  景象: 雾气如星，参考 https://prose.example.test/not-an-illustration.png 。'
  }]);
  assert.strictEqual(mdParsed.all.length, 1);
  assert.strictEqual(mdParsed.all[0].imageUrl, 'https://img.example.test/star-mist.webp');
  assert.deepStrictEqual(mdParsed.all[0].imageUrls, [
    'https://img.example.test/star-mist.webp',
    'https://cdn.example.test/star-mist-2.png'
  ]);
  const w3Entity = w3ReadEntity({
    uid: 2,
    comment: '[DLC][材料][星屑晶]',
    content: '材料-星屑晶:\n  材料分类: 矿石与结晶\n  品质与层级: 优良（对应第二层级）\n  性质与神秘学定性: 水曜时钟星（调和之汞）\n  图鉴配图: ![星屑晶](https://img.example.test/crystal.webp)\n  核心定义: 闪烁微光。'
  });
  assert.strictEqual(w3Entity.imageUrl, 'https://img.example.test/crystal.webp');
});

runTest('V2.2 bookReadBannerUnit & TH-render iframe identity', 'preserves .TH-render iframe reference across <world_book_read> streaming freeze -> steady mount alongside <books_info> & <world_book_shelf> -> click/keyboard jump -> edit retract', () => {
  const { createTextFloatController } = require('../src/textFloat');
  const { textFloatUnclosedDisclosureTag } = require('../src/ui/units/textFloatStreamUnit');

  assert.strictEqual(textFloatUnclosedDisclosureTag('他翻开史书。<world_book_read>丝特拉纪事'), true, 'unclosed <world_book_read> detected');
  assert.strictEqual(textFloatUnclosedDisclosureTag('他翻开史书。&lt;world_book_read&gt;丝特拉纪事'), true, 'HTML-escaped unclosed <world_book_read> detected');
  assert.strictEqual(textFloatUnclosedDisclosureTag('他翻开史书。<world_book_read>丝特拉纪事</world_book_read>'), false, 'closed <world_book_read> passes');

  const doc = createMockDocument();
  doc.head = doc.body;
  doc.documentElement = doc.body;
  doc.createTextNode = value => ({
    nodeType: 3,
    nodeValue: String(value),
    parentNode: null,
    parentElement: null,
    get previousSibling() {
      const list = this.parentNode?.childNodes || [];
      const idx = list.indexOf(this);
      return idx > 0 ? list[idx - 1] : null;
    },
    get nextSibling() {
      const list = this.parentNode?.childNodes || [];
      const idx = list.indexOf(this);
      return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.childNodes = (this.parentNode.childNodes || []).filter(n => n !== this);
      this.parentNode = null;
      this.parentElement = null;
    }
  });
  const origCreateEl = doc.createElement.bind(doc);
  doc.createElement = tag => {
    const base = origCreateEl(tag);
    const el = Object.create(base);
    el.tagName = base.tagName;
    el.nodeType = 1;
    el.nodeName = String(tag).toUpperCase();
    el.attributes = base.attributes;
    el.style = base.style;
    el.classList = base.classList;
    el.dataset = base.dataset;
    el.children = base.children;
    el.childNodes = el.children;
    const syncChildren = () => {
      el.children = (el.childNodes || []).filter(n => n && n.nodeType === 1);
      base.children = el.children;
    };
    el.appendChild = child => {
      if (child.parentNode) child.remove?.();
      child.parentNode = el;
      child.parentElement = el;
      el.childNodes = el.childNodes || [];
      el.childNodes.push(child);
      syncChildren();
      return child;
    };
    el.insertBefore = (child, ref) => {
      if (child.parentNode) child.remove?.();
      child.parentNode = el;
      child.parentElement = el;
      el.childNodes = el.childNodes || [];
      const idx = ref ? el.childNodes.indexOf(ref) : -1;
      if (idx >= 0) el.childNodes.splice(idx, 0, child);
      else el.childNodes.push(child);
      syncChildren();
      return child;
    };
    el.removeChild = child => {
      el.childNodes = (el.childNodes || []).filter(n => n !== child);
      syncChildren();
      if (child) {
        child.parentNode = null;
        child.parentElement = null;
      }
      return child;
    };
    el.remove = () => {
      if (el.parentNode && typeof el.parentNode.removeChild === 'function') el.parentNode.removeChild(el);
    };
    Object.defineProperty(el, 'previousSibling', {
      configurable: true,
      get() {
        const list = el.parentNode?.childNodes || [];
        const idx = list.indexOf(el);
        return idx > 0 ? list[idx - 1] : null;
      }
    });
    Object.defineProperty(el, 'nextSibling', {
      configurable: true,
      get() {
        const list = el.parentNode?.childNodes || [];
        const idx = list.indexOf(el);
        return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
      }
    });
    Object.defineProperty(el, 'firstElementChild', {
      configurable: true,
      get() { return (el.children || [])[0] || null; }
    });
    Object.defineProperty(el, 'firstChild', {
      configurable: true,
      get() { return (el.childNodes || [])[0] || null; }
    });
    Object.defineProperty(el, 'textContent', {
      configurable: true,
      get() {
        if (!el.childNodes || !el.childNodes.length) return el._text || '';
        return el.childNodes.map(n => n.nodeType === 3 ? n.nodeValue : (n.textContent || '')).join('');
      },
      set(v) {
        el._text = String(v ?? '');
        base.textContent = el._text;
        el.childNodes = el._text ? [doc.createTextNode(el._text)] : [];
        el.childNodes.forEach(n => { n.parentNode = el; n.parentElement = el; });
        syncChildren();
      }
    });
    Object.defineProperty(el, 'innerHTML', {
      configurable: true,
      get() { return base.innerHTML; },
      set(v) {
        base.innerHTML = v;
        el.children = base.children;
        el.childNodes = el.children.slice();
      }
    });
    el.querySelectorAll = sel => base.querySelectorAll(sel);
    el.querySelector = sel => base.querySelector(sel);
    el.setAttribute = (k, v) => base.setAttribute(k, v);
    el.getAttribute = k => base.getAttribute(k);
    el.removeAttribute = k => base.removeAttribute(k);
    el.hasAttribute = k => base.hasAttribute(k);
    el.matchesSelector = sel => base.matchesSelector(sel);
    Object.defineProperty(el, 'id', {
      configurable: true,
      get() { return base.id; },
      set(v) { base.id = v; }
    });
    el.closest = sel => {
      let cur = el;
      while (cur) {
        if (typeof cur.matchesSelector === 'function' && cur.matchesSelector(sel)) return cur;
        cur = cur.parentNode || cur.parentElement;
      }
      return null;
    };
    return el;
  };

  const chatRoot = doc.createElement('div');
  chatRoot.setAttribute('id', 'chat');
  doc.body.appendChild(chatRoot);

  const mes = doc.createElement('div');
  mes.setAttribute('class', 'mes');
  mes.setAttribute('mesid', '0');
  mes.setAttribute('is_user', 'false');
  const mesText = doc.createElement('div');
  mesText.setAttribute('class', 'mes_text');
  mes.appendChild(mesText);
  chatRoot.appendChild(mes);

  let mesTextInnerHtmlWrites = 0;
  const origInnerHtmlDesc = Object.getOwnPropertyDescriptor(mesText, 'innerHTML');
  Object.defineProperty(mesText, 'innerHTML', {
    configurable: true,
    get() { return origInnerHtmlDesc.get.call(mesText); },
    set(v) {
      mesTextInnerHtmlWrites += 1;
      origInnerHtmlDesc.set.call(mesText, v);
    }
  });

  const pProse = doc.createElement('p');
  pProse.appendChild(doc.createTextNode('你在皇家学院书库翻开了《丝特拉纪事》。'));
  const pShelfResidue = doc.createElement('p');
  pShelfResidue.appendChild(doc.createTextNode('皇家史馆｜《丝特拉纪事》'));
  const pReadResidue = doc.createElement('p');
  pReadResidue.appendChild(doc.createTextNode('丝特拉纪事'));
  const pFakeResidue = doc.createElement('p');
  pFakeResidue.appendChild(doc.createTextNode('旧纪失传伪书'));
  const thDiv = doc.createElement('div');
  thDiv.setAttribute('class', 'TH-render');
  const thIframe = doc.createElement('iframe');
  thIframe.setAttribute('data-th-keep', '1');
  thDiv.appendChild(thIframe);

  mesText.appendChild(pProse);
  mesText.appendChild(pShelfResidue);
  mesText.appendChild(pReadResidue);
  mesText.appendChild(pFakeResidue);
  mesText.appendChild(thDiv);

  const monsterEntry = {
    codexId: 'creature:余烬跳火',
    name: '余烬跳火',
    subkind: 'monster',
    domain: 'monster',
    category: '元素魔物',
    content: '外观特征: 跳动火球。'
  };
  const rawChat = [{
    is_user: false,
    is_system: false,
    mes: '你在皇家学院书库翻开了《丝特拉纪事》。\n<books_info>魔物|余烬跳火|外观特征</books_info>\n<world_book_shelf>皇家史馆｜《丝特拉纪事》</world_book_shelf>\n<world_book_read>丝特拉纪事</world_book_read'
  }];

  const host = {
    document: doc,
    frames: [],
    localStorage: { getItem: () => null, setItem: () => {} },
    SillyTavern: { getContext: () => ({ chat: rawChat }) }
  };
  host.top = host;
  host.parent = host;

  const floorShelfDto = {
    floor: 0,
    mode: 'city',
    siteName: '皇家史馆',
    shelfIds: ['002'],
    items: [{
      id: '002',
      codexId: 'book:["","002","丝特拉纪事"]',
      name: '丝特拉纪事',
      category: '历史地理-人物传记',
      infoTier: '典藏',
      isPeriodical: false,
      bindingName: '皇家史馆铅印本',
      bindingQuality: '稀有',
      publicSummary: '帝国皇家史馆根据第一次位面战争末期的残存军报编纂的写实传记。',
      purchasable: false,
      unlocked: true
    }],
    readEligibleIds: ['002'],
    readItems: [{
      id: '002',
      codexId: 'book:["","002","丝特拉纪事"]',
      name: '丝特拉纪事',
      aliases: ['丝特拉传记'],
      category: '历史地理-人物传记',
      infoTier: '典藏',
      contentMode: 'fixed_canon',
      isPeriodical: false,
      chapterCount: 4,
      unlocked: true
    }]
  };

  const openCodexCalls = [];
  const api = {
    store: {
      getPrefs: () => ({ modTextFloat: true, modCreature: true, fontScale: 1.1, weatherBracket: '『』' }),
      getSnapshot: () => ({ currentSubRegion: { base: { label: '晴朗' } } }),
      subscribe: () => () => {}
    },
    domains: {
      getCatalog: d => (d === 'creature'
        ? { all: [monsterEntry], enabled: [monsterEntry], byName: { '余烬跳火': monsterEntry } }
        : { all: [], enabled: [], byName: {} }),
      getEvaluatedState: d => (d === 'creature'
        ? { enabled: true, all: [monsterEntry], candidates: [], pickedIds: [], unlocked: { 'creature:余烬跳火': true } }
        : { enabled: true, all: [], candidates: [], pickedIds: [], unlocked: {} })
    },
    codex: {
      getDomainCodex: () => ({ unlocked: { 'creature:余烬跳火': true, '002': true }, fragmentLights: {}, imageUnmasked: {} }),
      getFloorBookShelf: () => floorShelfDto,
      getBookShopIntent: () => null,
      resolveFloorBookReadItems: (_f, titles) => floorShelfDto.readItems.filter(it => titles.includes(it.name))
    }
  };

  const ctrl = createTextFloatController(host, {
    api,
    onOpenCodex: (id, domain) => openCodexCalls.push([id, domain])
  });

  try {
    // Phase 1: Streaming unclosed <world_book_read> -> skipped cleanly, zero banners mounted, iframe untouched
    ctrl.scanNow('book-read-phase-1-streaming-unclosed');
    assert.strictEqual(mesTextInnerHtmlWrites, 0, 'Phase 1: zero mesText.innerHTML writes');
    assert.strictEqual(mesText.querySelector('.aw-book-read-banner'), null, 'Phase 1: unclosed stream must not mount half-baked banner');
    assert.strictEqual(mesText.querySelector('.TH-render').querySelector('iframe'), thIframe, 'Phase 1: TH-render iframe preserved');

    // Phase 2: Stream finishes with valid 丝特拉纪事 + hallucinated/lost 旧纪失传伪书
    rawChat[0].mes = '你在皇家学院书库翻开了《丝特拉纪事》。\n<books_info>魔物|余烬跳火|外观特征</books_info>\n<world_book_shelf>皇家史馆｜《丝特拉纪事》</world_book_shelf>\n<world_book_read>丝特拉纪事</world_book_read>\n<world_book_read>旧纪失传伪书</world_book_read>';
    ctrl.scanNow('book-read-phase-2-settled');

    assert.strictEqual(mesTextInnerHtmlWrites, 0, 'Phase 2: steady mount performs zero mesText.innerHTML writes');
    assert.strictEqual(mesText.querySelector('.TH-render'), thDiv, 'Phase 2: .TH-render node identity ===');
    assert.strictEqual(mesText.querySelector('.TH-render').querySelector('iframe'), thIframe, 'Phase 2: .TH-render iframe identity ===');
    assert.ok(mesText.querySelector('.aw-books-info-banner'), 'Phase 2: coexisting <books_info> banner mounted');
    assert.ok(mesText.querySelector('.aw-book-shelf-card'), 'Phase 2: coexisting <world_book_shelf> card mounted');

    const banners = mesText.querySelectorAll('.aw-book-read-banner');
    assert.strictEqual(banners.length, 1, 'Phase 2: mounts exactly 1 valid banner and drops hallucinated book');
    const banner = banners[0];
    assert.strictEqual(banner.getAttribute('data-aw-book-id'), '002');
    assert.strictEqual(banner.style.getPropertyValue('--aw-font-scale'), '1.1', 'Phase 2: syncs --aw-font-scale');
    assert.ok(banner.innerHTML.includes('典籍展卷') && banner.innerHTML.includes('《丝特拉纪事》') && banner.innerHTML.includes('4 节正文章节已收录图鉴') && banner.innerHTML.includes('翻阅真本 ▸'));
    assert.strictEqual(/[\u{1F300}-\u{1FAFF}]/u.test(banner.innerHTML), false, 'Phase 2: zero colored emoji');
    assert.strictEqual(mesText.textContent.includes('旧纪失传伪书'), false, 'Phase 2: stripped bare residue of rejected tag removed');
    assert.ok(pProse.textContent.includes('你在皇家学院书库翻开了《丝特拉纪事》。'), 'Phase 2: narrative prose mention untouched');

    // Click and keyboard Enter/Space trigger opts.onOpenCodex('002', 'book')
    banner.onclick({ stopPropagation() {} });
    banner.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
    banner.onkeydown({ key: ' ', preventDefault() {}, stopPropagation() {} });
    assert.deepStrictEqual(openCodexCalls, [['002', 'book'], ['002', 'book'], ['002', 'book']]);

    // Phase 3: Message edit retracts <world_book_read> while keeping <books_info> & <world_book_shelf>
    rawChat[0].mes = '你在皇家学院书库翻开了《丝特拉纪事》。\n<books_info>魔物|余烬跳火|外观特征</books_info>\n<world_book_shelf>皇家史馆｜《丝特拉纪事》</world_book_shelf>';
    ctrl.scanNow('book-read-phase-3-edit-retract');

    assert.strictEqual(mesTextInnerHtmlWrites, 0, 'Phase 3: retract performs zero mesText.innerHTML writes');
    assert.strictEqual(mesText.querySelectorAll('.aw-book-read-banner').length, 0, 'Phase 3: retracted <world_book_read> removes banner');
    assert.ok(mesText.querySelector('.aw-books-info-banner'), 'Phase 3: sibling <books_info> banner intact');
    assert.ok(mesText.querySelector('.aw-book-shelf-card'), 'Phase 3: sibling <world_book_shelf> card intact');
    assert.strictEqual(mesText.querySelector('.TH-render').querySelector('iframe'), thIframe, 'Phase 3: .TH-render iframe identity ===');
  } finally {
    ctrl.destroy();
  }
});

runTest('V2.2 bookReadBannerUnit :: mid-prose inline <world_book_read>, <br>/same-line residuals, P2-4 multi-tag alignment & P2-5 deep-link hero deferral', 'mounts banners inline right after reading passages without deleting prose mentions, aligns [fakeEl, validEl] by tagIdx, and defers .aw-codex-hero on deep-link open', () => {
  const doc = createMockDocument();
  const wrapTextEl = base => {
    if (!base || base._awTextWrapped) return base;
    const el = Object.create(base);
    el._awTextWrapped = true;
    el.tagName = base.tagName;
    el.nodeType = 1;
    el.nodeName = base.tagName;
    el.attributes = base.attributes;
    el.style = base.style;
    el.classList = base.classList;
    el.dataset = base.dataset;
    el.children = base.children;
    el.childNodes = base.children.slice();
    const syncTextFromChildren = () => {
      el.children = el.childNodes.filter(c => c && c.nodeType === 1);
      base.children = el.children;
    };
    el.appendChild = child => {
      if (child.parentNode && Array.isArray(child.parentNode.childNodes)) {
        child.parentNode.childNodes = child.parentNode.childNodes.filter(c => c !== child);
        if (child.parentNode.children) child.parentNode.children = child.parentNode.childNodes.filter(c => c.nodeType === 1);
      }
      child.parentNode = el;
      child.parentElement = el;
      el.childNodes.push(child);
      syncTextFromChildren();
      return child;
    };
    el.insertBefore = (newNode, refNode) => {
      if (!refNode) return el.appendChild(newNode);
      if (newNode.parentNode && Array.isArray(newNode.parentNode.childNodes)) {
        newNode.parentNode.childNodes = newNode.parentNode.childNodes.filter(c => c !== newNode);
        if (newNode.parentNode.children) newNode.parentNode.children = newNode.parentNode.childNodes.filter(c => c.nodeType === 1);
      }
      const idx = el.childNodes.indexOf(refNode);
      newNode.parentNode = el;
      newNode.parentElement = el;
      if (idx >= 0) el.childNodes.splice(idx, 0, newNode);
      else el.childNodes.push(newNode);
      syncTextFromChildren();
      return newNode;
    };
    el.removeChild = child => {
      el.childNodes = el.childNodes.filter(c => c !== child);
      child.parentNode = null;
      child.parentElement = null;
      syncTextFromChildren();
      return child;
    };
    Object.defineProperty(el, 'firstChild', {
      configurable: true,
      get() { return el.childNodes[0] || null; }
    });
    Object.defineProperty(el, 'firstElementChild', {
      configurable: true,
      get() { return el.children[0] || null; }
    });
    Object.defineProperty(el, 'nextSibling', {
      configurable: true,
      get() {
        const p = el.parentNode;
        if (!p || !Array.isArray(p.childNodes)) return null;
        const idx = p.childNodes.indexOf(el);
        return idx >= 0 && idx + 1 < p.childNodes.length ? p.childNodes[idx + 1] : null;
      }
    });
    Object.defineProperty(el, 'textContent', {
      configurable: true,
      get() {
        if (!el.childNodes.length) return el._text || '';
        return el.childNodes.map(c => (c.nodeType === 3 ? (c.nodeValue || '') : (c.textContent || ''))).join('');
      },
      set(v) {
        el._text = String(v == null ? '' : v);
        el.childNodes = [];
        el.children = [];
      }
    });
    el.setAttribute = (k, v) => base.setAttribute(k, v);
    el.getAttribute = k => base.getAttribute(k);
    el.removeAttribute = k => base.removeAttribute(k);
    el.hasAttribute = k => base.hasAttribute(k);
    el.matchesSelector = sel => base.matchesSelector(sel);
    el.querySelectorAll = sel => {
      const res = [];
      const parts = String(sel).split(',').map(s => s.trim()).filter(Boolean);
      const walk = node => {
        for (const ch of node.children || []) {
          if (parts.some(p => ch.matchesSelector(p))) res.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return res;
    };
    el.querySelector = sel => el.querySelectorAll(sel)[0] || null;
    Object.defineProperty(el, 'innerHTML', {
      configurable: true,
      get() { return base.innerHTML; },
      set(v) {
        base.innerHTML = v;
        el.children = base.children.map(wrapTextEl);
        base.children = el.children;
        el.childNodes = el.children.slice();
      }
    });
    Object.defineProperty(el, 'id', {
      configurable: true,
      get() { return base.id; },
      set(v) { base.id = v; }
    });
    el.closest = sel => {
      let cur = el;
      while (cur) {
        if (typeof cur.matchesSelector === 'function' && cur.matchesSelector(sel)) return cur;
        cur = cur.parentNode || cur.parentElement;
      }
      return null;
    };
    return el;
  };
  const origCreateEl = doc.createElement.bind(doc);
  doc.createElement = tag => wrapTextEl(origCreateEl(tag));
  doc.createTextNode = text => {
    const tn = {
      nodeType: 3,
      nodeValue: String(text == null ? '' : text),
      parentNode: null,
      parentElement: null,
      remove() {
        if (this.parentNode && typeof this.parentNode.removeChild === 'function') this.parentNode.removeChild(this);
      }
    };
    Object.defineProperty(tn, 'nextSibling', {
      configurable: true,
      get() {
        const p = tn.parentNode;
        if (!p || !Array.isArray(p.childNodes)) return null;
        const idx = p.childNodes.indexOf(tn);
        return idx >= 0 && idx + 1 < p.childNodes.length ? p.childNodes[idx + 1] : null;
      }
    });
    return tn;
  };
  doc.body = wrapTextEl(doc.body);
  doc.head = doc.body;
  doc.documentElement = doc.body;

  const chatRoot = doc.createElement('div');
  chatRoot.setAttribute('id', 'chat');
  doc.body.appendChild(chatRoot);

  const makeFloor = (mesId, rawMes) => {
    const mes = doc.createElement('div');
    mes.setAttribute('class', 'mes');
    mes.setAttribute('mesid', String(mesId));
    mes.setAttribute('is_user', 'false');
    const mt = doc.createElement('div');
    mt.setAttribute('class', 'mes_text');
    mes.appendChild(mt);
    chatRoot.appendChild(mes);
    rawChat[mesId] = { is_user: false, is_system: false, mes: rawMes };
    return mt;
  };

  const rawChat = [];
  // Floor 0: <br>-delimited mid-paragraph stripped tag + same-line inline stripped tag in multi-part reply
  const mt0 = makeFloor(0, '她翻开《丝特拉纪事》细读序章。\n<world_book_read>丝特拉纪事</world_book_read>\n合上《丝特拉纪事》后，她又拿起《双鹫金红报》浏览头版。<world_book_read>双鹫金红报</world_book_read>随后推门步入雨夜。');
  const p0 = doc.createElement('p');
  p0.appendChild(doc.createTextNode('她翻开《丝特拉纪事》细读序章。'));
  p0.appendChild(doc.createElement('br'));
  p0.appendChild(doc.createTextNode('丝特拉纪事'));
  p0.appendChild(doc.createElement('br'));
  p0.appendChild(doc.createTextNode('合上《丝特拉纪事》后，她又拿起《双鹫金红报》浏览头版。双鹫金红报随后推门步入雨夜。'));
  mt0.appendChild(p0);

  // Floor 1 (P2-4): Unstripped host with [fakeEl, validEl] across 3 paragraphs
  const mt1 = makeFloor(1, '她随口提起一部伪书。\n<world_book_read>虚空伪造秘典</world_book_read>\n接着翻开真正的史书细读。\n<world_book_read>丝特拉纪事</world_book_read>\n读罢转身离去。');
  const f1p1 = doc.createElement('p'); f1p1.appendChild(doc.createTextNode('她随口提起一部伪书。'));
  const fakeLit = doc.createElement('world_book_read'); fakeLit.appendChild(doc.createTextNode('虚空伪造秘典'));
  const f1p2 = doc.createElement('p'); f1p2.appendChild(doc.createTextNode('接着翻开真正的史书细读。'));
  const validLit = doc.createElement('world_book_read'); validLit.appendChild(doc.createTextNode('丝特拉纪事'));
  const f1p3 = doc.createElement('p'); f1p3.appendChild(doc.createTextNode('读罢转身离去。'));
  mt1.appendChild(f1p1);
  mt1.appendChild(fakeLit);
  mt1.appendChild(f1p2);
  mt1.appendChild(validLit);
  mt1.appendChild(f1p3);

  const readItems = [
    { id: '002', name: '丝特拉纪事', contentMode: 'fixed_canon', isPeriodical: false, chapterCount: 4, unlocked: true },
    { id: '001', name: '双鹫金红报', contentMode: 'improvisable', isPeriodical: true, chapterCount: 0, unlocked: true }
  ];
  const host = {
    document: doc,
    frames: [],
    localStorage: { getItem: () => null, setItem: () => {} },
    SillyTavern: { getContext: () => ({ chat: rawChat }) }
  };
  host.top = host;
  host.parent = host;

  const api = {
    store: {
      getPrefs: () => ({ modTextFloat: true, modCreature: true, fontScale: 1, weatherBracket: '『』' }),
      getSnapshot: () => ({ currentSubRegion: { base: { label: '晴朗' } } }),
      subscribe: () => () => {}
    },
    domains: {
      getCatalog: () => ({ all: [], enabled: [], byName: {} }),
      getEvaluatedState: () => ({ enabled: true, all: [], candidates: [], pickedIds: [], unlocked: {} })
    },
    codex: {
      getDomainCodex: () => ({ unlocked: { '002': true, '001': true }, fragmentLights: {}, imageUnmasked: {} }),
      getFloorBookShelf: () => ({ items: [], readItems }),
      getBookShopIntent: () => null,
      resolveFloorBookReadItems: (_f, titles) => readItems.filter(it => titles.includes(it.name))
    }
  };

  const ctrl = createTextFloatController(host, { api, onOpenCodex() {} });
  try {
    ctrl.scanNow('mid-prose-and-p2-4');

    // Floor 0 checks: <p> split cleanly into [P(reading 002), Banner(002), P(closing 002 + reading 001), Banner(001), P(closing walk)]
    const mt0Kids = mt0.children;
    assert.strictEqual(mt0Kids.length, 5, 'Floor 0 splits mid-paragraph <br> and inline tags into 3 prose paragraphs + 2 inline banners');
    assert.strictEqual(mt0Kids[0].tagName, 'P');
    assert.strictEqual(mt0Kids[0].textContent, '她翻开《丝特拉纪事》细读序章。');
    assert.ok(mt0Kids[1].classList.contains('aw-book-read-banner') && mt0Kids[1].getAttribute('data-aw-book-id') === '002');
    assert.strictEqual(mt0Kids[2].tagName, 'P');
    assert.strictEqual(mt0Kids[2].textContent, '合上《丝特拉纪事》后，她又拿起《双鹫金红报》浏览头版。');
    assert.ok(mt0Kids[3].classList.contains('aw-book-read-banner') && mt0Kids[3].getAttribute('data-aw-book-id') === '001');
    assert.strictEqual(mt0Kids[4].tagName, 'P');
    assert.strictEqual(mt0Kids[4].textContent, '随后推门步入雨夜。');

    // Floor 1 (P2-4) checks: fakeLit deleted, valid banner mounted strictly between f1p2 and f1p3 (index 2 of [f1p1, f1p2, banner, f1p3])
    const mt1Kids = mt1.children;
    assert.strictEqual(mt1.querySelectorAll('world_book_read').length, 0, 'all raw <world_book_read> custom elements cleaned');
    assert.strictEqual(mt1Kids.length, 4);
    assert.strictEqual(mt1Kids[0], f1p1);
    assert.strictEqual(mt1Kids[1], f1p2);
    assert.ok(mt1Kids[2].classList.contains('aw-book-read-banner') && mt1Kids[2].getAttribute('data-aw-book-id') === '002', 'valid banner placed right after f1p2, not shifted to fakeLit slot');
    assert.strictEqual(mt1Kids[3], f1p3);
  } finally {
    ctrl.destroy();
  }

  // P2-5: First-time openCodexForTerm deep-link defers .aw-codex-hero without burning seen flag; subsequent general open still shows hero
  const modalDoc = createMockDocument();
  modalDoc.head = modalDoc.body;
  modalDoc.documentElement = modalDoc.body;
  const modalChat = modalDoc.createElement('div');
  modalChat.setAttribute('id', 'chat');
  modalDoc.body.appendChild(modalChat);
  let storedHeroSeen = null;
  const modalStorage = {
    getItem: k => (k === 'aw_codex_hero_seen_v2_0_0' ? storedHeroSeen : null),
    setItem: (k, v) => { if (k === 'aw_codex_hero_seen_v2_0_0') storedHeroSeen = String(v); }
  };
  const modalHost = {
    document: modalDoc,
    localStorage: modalStorage,
    frames: [],
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {}
  };
  modalHost.top = modalHost;
  modalHost.parent = modalHost;
  modalDoc.defaultView = modalHost;
  const bookRow = {
    id: '002',
    codexId: 'book:["","002","丝特拉纪事"]',
    name: '丝特拉纪事',
    category: '历史地理-人物传记',
    infoTier: '典藏',
    contentMode: 'fixed_canon',
    publicSummary: '写实传记。',
    chapters: [{ title: '第一卷·火种与残军', text: '正文一。' }],
    enabled: true
  };
  const uiCtrl = createMapUiController(modalHost, {
    api: {
      store: {
        getPrefs: () => ({ codexTheme: 'journal', fontScale: 1 }),
        setPrefs: () => {},
        getSnapshot: () => ({}),
        subscribe: () => () => {}
      },
      environment: createTestEnvironmentApi(),
      authoring: createTestAuthoringApi(),
      domains: {
        list: () => [{ id: 'book', label: '书籍' }],
        getCatalog: d => (d === 'book' ? { all: [bookRow], books: [bookRow], enabled: [bookRow], byId: { '002': bookRow } } : { all: [], enabled: [] }),
        getEvaluatedState: () => ({ enabled: true, all: [bookRow], books: [bookRow], candidates: [], pickedIds: [] }),
        projectCodex: d => (d === 'book' ? { books: [bookRow], occultEnabled: false } : {})
      },
      codex: {
        getDomainCodex: () => ({ seen: ['002'], unlocked: { '002': { floor: 1, source: 'story_read' } }, acquired: { '002': true }, readApplied: {} })
      },
      injection: { getNextTurnCues: () => [] }
    }
  });
  try {
    uiCtrl.openCodexForTerm('002', 'book');
    const modal = modalDoc.querySelector('#__aw_codex_modal__');
    assert.ok(modal, 'codex modal mounted');
    assert.strictEqual(modal.querySelector('[data-aw-codex-hero]'), null, 'deep-link openCodexForTerm defers .aw-codex-hero curtain so book detail is immediately visible');
    assert.strictEqual(storedHeroSeen, null, 'deferred hero must not prematurely mark aw_codex_hero_seen_v2_0_0');
    modal.querySelector('[data-aw-codex-close]')?.onclick?.({ stopPropagation() {} });
    uiCtrl.openCodexForTerm('', 'book');
    const modal2 = modalDoc.querySelector('#__aw_codex_modal__');
    assert.ok(modal2 && modal2.querySelector('[data-aw-codex-hero]'), 'subsequent general codex open still displays two-stage hero');
  } finally {
    uiCtrl.destroy?.();
  }
});

runTest('Master Control version card :: clean merged UI, failure-only unbind retry button, and single concise legacy hint', 'Merged ready shows zero unbind buttons; unbind failure shows retry; legacy shows single upgrade hint with zero buttons', async () => {
  const { createInitialUiState } = require('../src/ui/host/domUtils');
  const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');
  const { inspectWorldbookCompatibility, evaluateUpdateState } = require('../src/versioning');

  const mergedRows = [
    { uid: 1, comment: '[DLC][天气][世界天象总览] v2.2.4', content: '// @version v2.2.4\n总览', disable: false, _world: '世界的世界书' },
    { uid: 2, comment: '[DLC][天气][流星雨]', content: '自然天象-流星雨:\n  景象: 流星。', disable: false, _world: '世界的世界书' },
    { uid: 219, comment: '[DLC][天气][前端同步注入]', content: "<%- getLocalVar('astaria_weather_inject') %>", disable: false, _world: '世界的世界书' }
  ];
  const legacyRows = [
    { uid: 1, comment: '[DLC][天气][世界天象总览] v2.2.0', content: '// @version v2.2.0\n总览', disable: false, _world: '旧版世界书' },
    { uid: 2, comment: '[DLC][天气][流星雨]', content: '自然天象-流星雨:\n  景象: 流星。', disable: false, _world: '旧版世界书' },
    { uid: 0, comment: '[DLC][天气][前端同步注入]', content: "<%- getLocalVar('astaria_weather_inject') %>", disable: false, _world: '阿斯塔利亚同步' }
  ];

  let curVerState = evaluateUpdateState({
    wbReport: inspectWorldbookCompatibility(mergedRows, {
      bridgeResult: { ok: true, mode: 'merged', bookName: '世界的世界书', unboundLegacyBooks: ['阿斯塔利亚同步'] }
    })
  });
  let unbindCalls = 0;
  const doc = createMockDocument();
  doc.defaultView = { localStorage: { getItem: () => null, setItem: () => {} } };
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'master' }),
    opts: {
      api: {
        store: { getPrefs: () => ({}), subscribe: () => () => {} },
        cdn: {
          getConfig: () => ({ enabled: false, repo: 'danhuang/astaria-weather', targetVersion: '2.2.4' }),
          getVersionState: () => curVerState
        },
        injection: {
          unbindLegacyBridgeBooks: async () => {
            unbindCalls += 1;
            return { ok: true, unboundBooks: ['阿斯塔利亚同步'] };
          }
        }
      }
    }
  };
  const shell = ensureWorkbenchShell(modal, ctx);
  const page = createMasterControlCodexPage(ctx);

  // 1. Merged ready + auto-unbind succeeded: clean badge, zero warnings, zero unbind buttons
  page.render(ctx, shell, {}, { forceRebuild: true });
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-bridge-dup-warn]'), null);
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-unbind-legacy-bridge]'), null);
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-wb-update-hint]'), null);
  assert.ok(shell.bodyDiv.innerHTML.includes('✓ 与脚本匹配') && !shell.bodyDiv.innerHTML.includes('合并槽位就绪'));

  // 2. Merged + auto-unbind failed: displays failure reason & manual retry button
  curVerState = evaluateUpdateState({
    wbReport: inspectWorldbookCompatibility(mergedRows, {
      bridgeResult: { ok: true, mode: 'merged', bookName: '世界的世界书', lingeringBridgeBooks: ['阿斯塔利亚同步'], unbindError: 'global_settings_locked' }
    })
  });
  page.render(ctx, shell, {}, { forceRebuild: true });
  const dupWarn = shell.bodyDiv.querySelector('[data-aw-bridge-dup-warn]');
  const retryBtn = shell.bodyDiv.querySelector('[data-aw-unbind-legacy-bridge]');
  assert.ok(dupWarn && dupWarn.innerHTML.includes('global_settings_locked'), 'renders explicit unbind failure reason');
  assert.ok(retryBtn, 'renders manual unbind retry button on failure');
  await retryBtn.onclick({ stopPropagation() {} });
  assert.strictEqual(unbindCalls, 1);

  // 3. Legacy worldbook + old global sync book: single concise upgrade hint, zero distracting buttons
  curVerState = evaluateUpdateState({
    wbReport: inspectWorldbookCompatibility(legacyRows, {
      bridgeResult: { ok: true, mode: 'legacy_standalone', bookName: '阿斯塔利亚同步', mainBookName: '旧版世界书' }
    })
  });
  page.render(ctx, shell, {}, { forceRebuild: true });
  const legacyHint = shell.bodyDiv.querySelector('[data-aw-wb-update-hint]');
  assert.ok(legacyHint && legacyHint.innerHTML.includes('更新至最新世界书 v2.2.4 即可消除旧版全局同步书'), 'renders single concise legacy upgrade hint');
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-bridge-dup-warn]'), null);
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-unbind-legacy-bridge]'), null);
  assert.strictEqual(shell.bodyDiv.querySelector('[data-aw-bind-legacy-bridge]'), null);
  page.destroy?.();
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n=== ui_units_registry.test.js: ${passed} passed, ${failed} failed ===`);
if (failed > 0) {
  process.exit(1);
}

// === P0-3 & P0-4 Frontend Architecture Gates ===
(function testFrontendP0ArchitectureGates() {
  const fsMod = require('fs');
  const pathMod = require('path');
  const rootDir = pathMod.resolve(__dirname, '..');
  const walk = dir => {
    const out = [];
    for (const ent of fsMod.readdirSync(dir, { withFileTypes: true })) {
      const full = pathMod.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walk(full));
      else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  const feFiles = [
    pathMod.join(rootDir, 'src/ui.js'),
    pathMod.join(rootDir, 'src/icons.js'),
    pathMod.join(rootDir, 'src/textFloat.js'),
    pathMod.join(rootDir, 'src/memoBook.js'),
    ...walk(pathMod.join(rootDir, 'src/ui'))
  ];
  const regionViolations = [];
  const emojiViolations = [];
  const emojiRe = /[\u{1F300}-\u{1FAFF}]/u;
  for (const f of feFiles) {
    const src = fsMod.readFileSync(f, 'utf8');
    const rel = pathMod.relative(rootDir, f).replace(/\\/g, '/');
    if (/require\(['"][^'"]*\/regions['"]\)/.test(src)) regionViolations.push(rel);
    if (emojiRe.test(src)) emojiViolations.push(rel);
  }
  const memoStorageSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/memoStorage.js'), 'utf8');
  if (emojiRe.test(memoStorageSrc)) emojiViolations.push('src/memoStorage.js');
  assert.deepStrictEqual(regionViolations, [], 'Frontend must not require stateful src/regions.js: ' + regionViolations.join(', '));
  assert.deepStrictEqual(emojiViolations, [], 'Frontend and memoStorage must have zero color emojis: ' + emojiViolations.join(', '));
  const iconsSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/icons.js'), 'utf8');
  assert.ok(!/\bEMOJI_MAP\b/.test(iconsSrc), 'src/icons.js must not retain zombie EMOJI_MAP');
  console.log('[PASS] P0-3 & P0-4 Frontend Architecture Gates (zero regions.js, zero color emoji, zero EMOJI_MAP)');
})();
