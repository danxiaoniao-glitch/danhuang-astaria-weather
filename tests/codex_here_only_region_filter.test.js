'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { getEffectiveGeo, getGeoRevision, getSubRegionShape, locateNormalizedPoint } = require('../src/effectiveGeo');
const { parseLoreEntries } = require('../src/loreScanner');
const { parseCreatureEntries } = require('../src/creatures');
const { parsePhenomenaEntries } = require('../src/phenologyRuleEngine');
const { parseW3ResourceEntries } = require('../src/floraMaterialPool');
const { parseBookEntries } = require('../src/bookCatalog');
const { createInitialUiState } = require('../src/ui/host/domUtils');
const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
const {
  codexResolveCurrentRegionInfo,
  matchesCurrentRegion
} = require('../src/ui/units/directorySortUnit');
const { createCodexPageRegistry } = require('../src/ui/registry/codexPageRegistry');
const { registerBuiltinCodexPages } = require('../src/ui/pages/builtinCodexPages');

function createStackDom() {
  const VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
    'param', 'source', 'track', 'wbr', 'path', 'circle', 'line', 'polygon', 'rect', 'ellipse'
  ]);

  function decodeEntities(str) {
    return String(str || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function makeEl(tag, doc) {
    const attrs = new Map();
    const classSet = new Set();
    const styleProps = new Map();
    const listeners = {};
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      nodeType: 1,
      ownerDocument: doc,
      parentNode: null,
      parentElement: null,
      children: [],
      value: '',
      placeholder: '',
      disabled: false,
      open: false,
      scrollTop: 0,
      offsetHeight: 36,
      selectionStart: 0,
      selectionEnd: 0,
      selectionDirection: 'none',
      _rawHtml: '',
      _text: '',
      style: {
        display: '',
        cssText: '',
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
        removeProperty(k) { styleProps.delete(k); }
      },
      classList: {
        add(...names) { names.forEach(n => n && classSet.add(n)); },
        remove(...names) { names.forEach(n => classSet.delete(n)); },
        toggle(name, force) {
          const on = force !== undefined ? Boolean(force) : !classSet.has(name);
          if (on) classSet.add(name); else classSet.delete(name);
          return on;
        },
        contains(name) { return classSet.has(name); }
      },
      setAttribute(k, v) {
        const str = String(v);
        attrs.set(k, str);
        if (k === 'id') el.id = str;
        if (k === 'class') {
          classSet.clear();
          str.split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
        }
        if (k === 'value') el.value = str;
        if (k === 'placeholder') el.placeholder = str;
        if (k === 'disabled') el.disabled = true;
        if (k === 'open') el.open = true;
      },
      getAttribute(k) {
        if (k === 'class' && classSet.size) return Array.from(classSet).join(' ');
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'disabled') el.disabled = false;
        if (k === 'open') el.open = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode.children) {
          child.parentNode.children = child.parentNode.children.filter(c => c !== child);
        }
        child.parentNode = el;
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      remove() {
        if (el.parentNode && el.parentNode.children) {
          el.parentNode.children = el.parentNode.children.filter(c => c !== el);
        }
        el.parentNode = null;
        el.parentElement = null;
      },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener(type, fn) { if (listeners[type]) listeners[type] = listeners[type].filter(x => x !== fn); },
      click() {
        const ev = { target: el, currentTarget: el, stopPropagation() {}, preventDefault() {} };
        if (typeof el.onclick === 'function') el.onclick(ev);
        for (const fn of (listeners.click || [])) fn(ev);
      },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = null; },
      setSelectionRange(s, e, dir) { el.selectionStart = s; el.selectionEnd = e; if (dir) el.selectionDirection = dir; },
      get nextElementSibling() {
        if (!el.parentNode || !Array.isArray(el.parentNode.children)) return null;
        const idx = el.parentNode.children.indexOf(el);
        if (idx < 0) return null;
        for (let i = idx + 1; i < el.parentNode.children.length; i++) {
          if (el.parentNode.children[i].nodeType === 1) return el.parentNode.children[i];
        }
        return null;
      },
      get textContent() {
        if (el.children.length) return el.children.map(c => c.textContent).join('');
        return el._text;
      },
      set textContent(v) {
        el.children = [];
        el._text = String(v == null ? '' : v);
        el._rawHtml = el._text;
      }
    };

    Object.defineProperty(el, 'className', {
      get() { return Array.from(classSet).join(' '); },
      set(v) { el.setAttribute('class', v || ''); }
    });

    Object.defineProperty(el, 'innerHTML', {
      get() { return el._rawHtml; },
      set(v) {
        const html = String(v == null ? '' : v);
        el._rawHtml = html;
        el.children = [];
        el._text = '';
        const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)([^>]*?)(\/?)>|([^<]+)/g;
        const stack = [el];
        let m;
        while ((m = tokenRe.exec(html)) !== null) {
          if (m[0].startsWith('<!--')) continue;
          if (m[1]) {
            const closeName = m[1].toUpperCase();
            for (let i = stack.length - 1; i > 0; i--) {
              if (stack[i].tagName === closeName) {
                stack.length = i;
                break;
              }
            }
          } else if (m[2]) {
            const tagName = m[2].toLowerCase();
            const attrStr = m[3] || '';
            const selfClose = Boolean(m[4]) || VOID_TAGS.has(tagName);
            const node = makeEl(tagName, doc);
            const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
            let am;
            while ((am = attrRe.exec(attrStr)) !== null) {
              const ak = am[1];
              const av = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
              node.setAttribute(ak, decodeEntities(av));
            }
            stack[stack.length - 1].appendChild(node);
            if (!selfClose) stack.push(node);
          } else if (m[5]) {
            const txt = decodeEntities(m[5]);
            if (txt) {
              const tNode = makeEl('#text', doc);
              tNode.nodeType = 3;
              tNode._text = txt;
              stack[stack.length - 1].appendChild(tNode);
            }
          }
        }
      }
    });

    const matchSingle = (node, part) => {
      if (node.nodeType !== 1) return false;
      let rest = part.trim();
      if (!rest) return false;
      const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
      if (tagMatch) {
        if (node.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
        rest = rest.slice(tagMatch[0].length);
      }
      for (const idM of rest.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
        if (node.id !== idM[1] && node.getAttribute('id') !== idM[1]) return false;
      }
      rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
      for (const clsM of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
        if (!node.classList.contains(clsM[1])) return false;
      }
      rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
      for (const attrM of rest.matchAll(/\[([a-zA-Z0-9_:-]+)(?:(\^=|\$=|\*=|=)"([^"]*)")?\]/g)) {
        const attrName = attrM[1];
        const op = attrM[2];
        const expected = attrM[3];
        if (!node.hasAttribute(attrName)) return false;
        if (op) {
          const actual = String(node.getAttribute(attrName) || '');
          if (op === '=' && actual !== expected) return false;
          if (op === '^=' && !actual.startsWith(expected)) return false;
          if (op === '$=' && !actual.endsWith(expected)) return false;
          if (op === '*=' && !actual.includes(expected)) return false;
        }
      }
      rest = rest.replace(/\[[a-zA-Z0-9_:-]+(?:(?:\^=|\$=|\*=|=)"[^"]*")?\]/g, '');
      if (rest.trim()) return false;
      return true;
    };

    const matchChain = (node, chainStr) => {
      const segments = chainStr.trim().split(/\s+/);
      if (!matchSingle(node, segments[segments.length - 1])) return false;
      let cur = node.parentElement;
      for (let i = segments.length - 2; i >= 0; i--) {
        while (cur && !matchSingle(cur, segments[i])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
      }
      return true;
    };

    el.querySelectorAll = selector => {
      const groups = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
      const out = [];
      const walk = parent => {
        for (const ch of parent.children || []) {
          if (ch.nodeType === 1 && groups.some(g => matchChain(ch, g))) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    };
    el.querySelector = selector => el.querySelectorAll(selector)[0] || null;
    return el;
  }

  const doc = {
    activeElement: null,
    defaultView: { innerWidth: 1280, innerHeight: 800, localStorage: { getItem: () => null, setItem: () => {} } },
    createElement: tag => makeEl(tag, doc)
  };
  doc.documentElement = makeEl('html', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.getElementById = id => doc.documentElement.querySelector(`#${id}`);
  doc.querySelector = sel => doc.documentElement.querySelector(sel);
  doc.querySelectorAll = sel => doc.documentElement.querySelectorAll(sel);
  return doc;
}

function loadRealWorldbookParsed() {
  const wbPath = path.resolve(__dirname, '../worldbooks/世界的世界书.json');
  const raw = JSON.parse(fs.readFileSync(wbPath, 'utf8'));
  const entriesObj = raw.entries || {};
  const wbRows = Object.values(entriesObj);
  const weatherParsed = parseLoreEntries(wbRows);
  const creatures = parseCreatureEntries(wbRows);
  const phenomena = parsePhenomenaEntries(wbRows);
  const w3Res = parseW3ResourceEntries(wbRows);
  const books = parseBookEntries(wbRows);
  return {
    weatherEntries: Array.isArray(weatherParsed) ? weatherParsed : (weatherParsed.enabled || weatherParsed.all || []),
    creatures,
    phenomena,
    plants: w3Res.plants || [],
    materials: w3Res.materials || [],
    books
  };
}

const REAL_WB = loadRealWorldbookParsed();

test('matchesCurrentRegion & codexResolveCurrentRegionInfo: macro-region rollup, global inclusion, and excludedRegionIds filtering', () => {
  const effGeo = getEffectiveGeo();
  const api = { environment: { getEffectiveGeo, getGeoRevision, getSubRegionShape, locateNormalizedPoint } };

  // 1. Subregion in endless_trees matches currentRegionId = endless_trees (Valencia validation case)
  const croco = REAL_WB.creatures.find(e => e.name === '深水河鳄');
  assert.ok(croco, 'real worldbook contains 深水河鳄');
  assert.equal(matchesCurrentRegion(croco, 'endless_trees', { effectiveGeo: effGeo, api }), true, 'subregion monster in endless_trees matches Valencia macro-region');
  assert.equal(matchesCurrentRegion(croco, 'nosgard', { effectiveGeo: effGeo, api }), false, 'endless_trees monster is excluded in nosgard');

  // 2. Continent-wide / unrestricted entries remain visible in any macro-region
  const wanderer = REAL_WB.creatures.find(e => e.name === '游荡雨狩');
  const springWater = REAL_WB.materials.find(e => e.name === '山泉活水');
  assert.ok(wanderer && springWater, 'real worldbook contains unrestricted entries');
  assert.equal(matchesCurrentRegion(wanderer, 'endless_trees', { effectiveGeo: effGeo, api }), true);
  assert.equal(matchesCurrentRegion(springWater, 'endless_trees', { effectiveGeo: effGeo, api }), true);

  // 3. Explicit excludedRegionIds filters out current macro-region even when unrestricted is true
  const excludedCurrent = {
    id: 'syn_excl_trees',
    name: '树海禁绝样本',
    v2GeoScope: {
      unrestricted: true,
      excludedRegionIds: ['endless_trees'],
      regionIds: [],
      subRegionIds: [],
      places: []
    }
  };
  assert.equal(matchesCurrentRegion(excludedCurrent, 'endless_trees', { effectiveGeo: effGeo, api }), false, 'explicitly excluded currentRegionId is filtered out');
  assert.equal(matchesCurrentRegion(excludedCurrent, 'augustium', { effectiveGeo: effGeo, api }), true, 'non-excluded region still matches');

  // 4. Standby / missing location resolution
  const standbyInfo = codexResolveCurrentRegionInfo(
    { currentSnap: { awaitingWorldTime: true, location: { regionId: 'endless_trees' } } },
    api,
    {}
  );
  assert.equal(standbyInfo.hasRegion, false);
  assert.equal(standbyInfo.regionId, '');

  const valenciaInfo = codexResolveCurrentRegionInfo(
    { currentSnap: { awaitingWorldTime: false, location: { regionId: 'endless_trees', subRegionId: 'trees_valencia_city' } } },
    api,
    {}
  );
  assert.equal(valenciaInfo.hasRegion, true);
  assert.equal(valenciaInfo.regionId, 'endless_trees');
  assert.ok(valenciaInfo.regionName.includes('无尽树海'));
});

test('All 5 codex pages render 当前地区 right next to 全览, share UI.codexHereOnly, filter by endless_trees macro-region, preserve anti-spoiler masks, and handle standby cleanly', () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  let snapState = {
    awaitingWorldTime: false,
    location: {
      regionId: 'endless_trees',
      regionName: '无尽树海·精灵领与自治城邦',
      subRegionId: 'trees_valencia_city',
      subRegionName: '瓦伦蒂亚',
      city: '瓦伦蒂亚'
    }
  };

  const api = {
    environment: { getEffectiveGeo, getGeoRevision, getSubRegionShape, locateNormalizedPoint },
    getWeatherSnapshot: () => snapState,
    domains: {
      getCatalog(domain) {
        if (domain === 'weather') return { all: REAL_WB.weatherEntries, entries: REAL_WB.weatherEntries, enabled: REAL_WB.weatherEntries };
        if (domain === 'creature') return { all: REAL_WB.creatures, entries: REAL_WB.creatures, enabled: REAL_WB.creatures, plants: REAL_WB.plants };
        if (domain === 'phenology') return { all: REAL_WB.phenomena, entries: REAL_WB.phenomena, enabled: REAL_WB.phenomena };
        if (domain === 'material') return { all: REAL_WB.materials, materials: REAL_WB.materials, plants: REAL_WB.plants, enabled: REAL_WB.materials };
        if (domain === 'book') return { all: REAL_WB.books, books: REAL_WB.books, enabled: REAL_WB.books };
        return { all: [] };
      },
      getEvaluatedState(domain) {
        if (domain === 'phenology') return { location: snapState.location, entries: REAL_WB.phenomena, active: [], picked: [] };
        return { location: snapState.location };
      }
    },
    codex: {
      getDomainCodex(domain) {
        if (domain === 'weather') return { entries: REAL_WB.weatherEntries, encounteredIds: [], manualIds: [] };
        if (domain === 'creature') return { entries: REAL_WB.creatures, monsters: REAL_WB.creatures, encounteredIds: [], manualIds: [] };
        if (domain === 'phenology') return { entries: REAL_WB.phenomena, encounteredIds: [], manualIds: [] };
        if (domain === 'plant') return { plants: REAL_WB.plants, entries: REAL_WB.plants, encounteredIds: [], manualIds: [] };
        if (domain === 'material') return { materials: REAL_WB.materials, entries: REAL_WB.materials, encounteredIds: [], manualIds: [], occultEnabled: false };
        if (domain === 'book') return { books: REAL_WB.books, entries: REAL_WB.books, occultEnabled: false };
        return {};
      }
    }
  };

  let registry;
  let shell;
  const UI = Object.assign(createInitialUiState('『』'), {
    doc,
    codexModal: modal,
    codexOpen: true,
    codexDomain: 'weather',
    snapshot: snapState,
    currentSnap: snapState,
    codexWeatherEntries: REAL_WB.weatherEntries,
    codexCreatureEntries: REAL_WB.creatures
  });

  const ctx = {
    UI,
    opts: {
      api,
      getSnapshot: () => snapState
    },
    renderCodexModal: () => registry.renderActivePage(shell),
    requestRender: () => registry.renderActivePage(shell),
    onSearchInput: val => registry.handleSearchInput(val)
  };
  registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registerBuiltinCodexPages(ctx, registry);
  shell = ensureWorkbenchShell(modal, ctx);

  assert.equal(UI.codexHereOnly, false, 'UI.codexHereOnly defaults to false');

  const countItemsOnActivePage = domain => {
    if (domain === 'weather') return shell.bodyDiv.querySelectorAll('[data-aw-cx-pick]').length;
    if (domain === 'creature') return shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]').length;
    if (domain === 'phenology') return shell.bodyDiv.querySelectorAll('[data-aw-phenology-pick]').length;
    if (domain === 'material') return shell.bodyDiv.querySelectorAll('[data-aw-material-pick]').length;
    if (domain === 'book') return shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length;
    return 0;
  };

  const expectedTotals = {
    weather: { all: 104, here: 33 },
    creature: { all: 148, here: 86 },
    phenology: { all: 83, here: 33 },
    material: { all: 42, here: 3 },
    book: { all: 70, here: 36 }
  };

  // 1. Baseline full-catalog render across all 5 codex pages & button adjacency check
  for (const domain of ['weather', 'creature', 'phenology', 'material', 'book']) {
    UI.codexDomain = domain;
    registry.renderActivePage(shell, { domainChanged: true });
    const browseBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]');
    const hereBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-here-only"]');
    assert.ok(browseBtn, `${domain}: renders 全览 button`);
    assert.ok(hereBtn, `${domain}: renders 当前地区 button`);
    assert.equal(browseBtn.nextElementSibling, hereBtn, `${domain}: 当前地区 sits immediately next to 全览`);
    assert.doesNotMatch(shell.headDiv.innerHTML, /全部重置|data-aw-\w+-fragment-reset="all"|data-aw-material-reset/, `${domain}: no bulk reset markup or label`);
    for (const action of ['replay-hero', 'toggle-style-menu', 'toggle-maximize', 'close']) {
      const button = shell.headDiv.querySelector(`[data-aw-cx="${action}"]`);
      assert.equal(typeof button?.onclick, 'function', `${domain}: ${action} stays bound`);
    }
    assert.equal(hereBtn.textContent, '当前地区');
    assert.equal(hereBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(hereBtn.getAttribute('title'), '仅显示当前所在大区（含其子区与全大陆通用）可出现的条目');
    assert.equal(shell.filtersDiv.querySelector('[data-aw-pheno-here-filter="1"]'), null, `${domain}: zero duplicate legacy here button`);
    assert.equal(countItemsOnActivePage(domain), expectedTotals[domain].all, `${domain}: full catalog count matches`);
  }

  // 2. Toggle 当前地区 ON from weather page; verify shared state persists across all 5 pages + creature subtabs
  UI.codexDomain = 'weather';
  registry.renderActivePage(shell, { domainChanged: true });
  shell.headDiv.querySelector('[data-aw-cx="toggle-here-only"]').click();
  assert.equal(UI.codexHereOnly, true, 'clicking 当前地区 sets UI.codexHereOnly = true');

  for (const domain of ['weather', 'creature', 'phenology', 'material', 'book']) {
    UI.codexDomain = domain;
    registry.renderActivePage(shell, { domainChanged: true });
    const hereBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-here-only"]');
    assert.equal(hereBtn.getAttribute('aria-pressed'), 'true', `${domain}: aria-pressed stays true across tab switches`);
    assert.equal(countItemsOnActivePage(domain), expectedTotals[domain].here, `${domain}: filtered count matches endless_trees macro-region`);

    const summaryEl = shell.bodyDiv.querySelector('[data-aw-codex-pool-summary="1"]');
    assert.ok(summaryEl && summaryEl.textContent.includes(`${expectedTotals[domain].here}`), `${domain}: top summary slot shows filtered macro-region count`);

    // Anti-spoiler check in default unencountered exploration mask mode (browseAll === false)
    const browseBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]');
    if (browseBtn.getAttribute('aria-pressed') === 'true') {
      browseBtn.click();
    }
    assert.equal(shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]').getAttribute('aria-pressed'), 'false');
    const bodyText = shell.bodyDiv.textContent;
    if (domain === 'creature') {
      assert.ok(!bodyText.includes('深水河鳄') && !bodyText.includes('亮闪闪幻菌'), 'creature: locked endless_trees monster/plant true names never leak under 当前地区');
      assert.ok(bodyText.includes('???'), 'creature: locked entries remain masked');
    } else if (domain === 'phenology') {
      assert.ok(!bodyText.includes('森林疯长') && !bodyText.includes('腐瘴云弥漫'), 'phenology: locked endless_trees phenomena true names never leak');
      assert.ok(bodyText.includes('??? · 未知自然现象'));
    } else if (domain === 'material') {
      assert.ok(!bodyText.includes('山泉活水'), 'material: locked material true name never leaks');
      assert.ok(bodyText.includes('???'));
    } else if (domain === 'book') {
      assert.ok(!bodyText.includes('环大陆旅行记'), 'book: locked book true name never leaks');
      assert.ok(bodyText.includes('??? · 未知典籍'));
    } else if (domain === 'weather') {
      assert.ok(!bodyText.includes('死霾'), 'weather: locked weather true name never leaks');
    }
  }

  // Verify creature monster / plant subtabs under Valencia endless_trees in browseAll mode
  UI.codexDomain = 'creature';
  registry.renderActivePage(shell, { domainChanged: true });
  if (shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]').getAttribute('aria-pressed') !== 'true') {
    shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]').click();
  }
  assert.ok(shell.filtersDiv.querySelector('[data-aw-creature-subtab="all"]').textContent.includes('86'));
  assert.ok(shell.filtersDiv.querySelector('[data-aw-creature-subtab="monster"]').textContent.includes('46'));
  assert.ok(shell.filtersDiv.querySelector('[data-aw-creature-subtab="plant"]').textContent.includes('40'));

  shell.filtersDiv.querySelector('[data-aw-creature-subtab="monster"]').click();
  assert.equal(countItemsOnActivePage('creature'), 46, 'creature monster subtab shows all 46 endless_trees + global monsters');
  assert.ok(shell.bodyDiv.textContent.includes('深水河鳄'), 'Valencia player sees non-Valencia endless_trees monster 深水河鳄 in browseAll');

  shell.filtersDiv.querySelector('[data-aw-creature-subtab="plant"]').click();
  assert.equal(countItemsOnActivePage('creature'), 40, 'creature plant subtab shows all 40 endless_trees + global plants');
  assert.ok(shell.bodyDiv.textContent.includes('亮闪闪幻菌') && !shell.bodyDiv.textContent.includes('海尔菲雅的玫瑰'));
  shell.filtersDiv.querySelector('[data-aw-creature-subtab="all"]').click();

  // 3. Standby / missing location graceful empty prompt + one-click reset across all 5 pages
  snapState = { awaitingWorldTime: true, location: null };
  UI.snapshot = snapState;
  UI.currentSnap = snapState;
  for (const domain of ['weather', 'creature', 'phenology', 'material', 'book']) {
    UI.codexHereOnly = true;
    UI.codexDomain = domain;
    registry.renderActivePage(shell, { domainChanged: true });
    assert.equal(countItemsOnActivePage(domain), 0, `${domain}: standby with hereOnly renders 0 items without throwing`);
    assert.ok(shell.bodyDiv.textContent.includes('暂未获取到当前所在地'), `${domain}: displays gentle standby hint`);
    const resetBtn = shell.bodyDiv.querySelector('[data-aw-cx="reset-here-only"]');
    assert.ok(resetBtn, `${domain}: renders 查看全部地区 reset button`);
    resetBtn.click();
    assert.equal(UI.codexHereOnly, false, `${domain}: clicking 查看全部地区 resets UI.codexHereOnly to false`);
    assert.equal(countItemsOnActivePage(domain), expectedTotals[domain].all, `${domain}: full list is restored after reset`);
  }
});
