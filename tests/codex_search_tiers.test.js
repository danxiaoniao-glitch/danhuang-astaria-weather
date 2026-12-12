const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  codexSearchNormalize,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate,
  sortCodexDirectoryEntries
} = require('../src/ui/units/directorySortUnit');
const { parseLoreEntries } = require('../src/loreScanner');
const { parseCreatureEntries } = require('../src/creatures');
const { parseW3ResourceEntries, createMaterialDomain } = require('../src/floraMaterialPool');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createPoolCodexService, createLegacyPoolAdapters } = require('../src/poolCodexService');
const { createChatVarVault, createSharedPrefsStore } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');
const { createMapUiController } = require('../src/ui');
const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
const { createCodexPageRegistry } = require('../src/ui/registry/codexPageRegistry');
const { registerBuiltinCodexPages } = require('../src/ui/pages/builtinCodexPages');

const WB_PATH = path.join(__dirname, '..', 'worldbooks', '世界的世界书.json');
const WB_ENTRIES = Object.values(JSON.parse(fs.readFileSync(WB_PATH, 'utf8')).entries);

function createMiniDom() {
  const makeEl = (tag, doc) => {
    const attrs = new Map();
    const listeners = {};
    const classSet = new Set();
    const styleProps = new Map();
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentNode: null,
      parentElement: null,
      children: [],
      value: '',
      placeholder: '',
      disabled: false,
      scrollTop: 0,
      offsetHeight: 36,
      selectionStart: 0,
      selectionEnd: 0,
      selectionDirection: 'none',
      _html: '',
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
        if (k === 'placeholder') el.placeholder = str;
      },
      getAttribute(k) {
        if (k === 'class' && classSet.size) return Array.from(classSet).join(' ');
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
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
      addEventListener(type, fn) {
        (listeners[type] = listeners[type] || []).push(fn);
      },
      removeEventListener(type, fn) {
        if (listeners[type]) listeners[type] = listeners[type].filter(x => x !== fn);
      },
      dispatchEvent(type, ev = {}) {
        (listeners[type] || []).slice().forEach(fn => fn(ev));
      },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = null; },
      setSelectionRange(s, e, dir) {
        el.selectionStart = s;
        el.selectionEnd = e;
        if (dir) el.selectionDirection = dir;
      },
      cloneNode() { return makeEl(tag, doc); },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.body || cur === doc.documentElement) return true;
          cur = cur.parentNode;
        }
        return false;
      }
    };
    Object.defineProperty(el, 'className', {
      get() { return Array.from(classSet).join(' '); },
      set(v) { el.setAttribute('class', v || ''); }
    });
    Object.defineProperty(el, 'innerHTML', {
      get() {
        if (el.children.length) {
          return el._html || el.children.map(c => c.outerHTML || c.innerHTML || '').join('');
        }
        return el._html;
      },
      set(v) {
        el._html = String(v == null ? '' : v);
        el.children = [];
        const tagRe = /<(button|div|input|select|span)\b([^>]*)>([\s\S]*?)<\/\1>|<(input)\b([^>]*)\/?>/gi;
        let m;
        while ((m = tagRe.exec(el._html)) !== null) {
          const tName = m[1] || m[4];
          const attrText = m[2] || m[5] || '';
          const inner = m[3] || '';
          const child = makeEl(tName, doc);
          for (const am of attrText.matchAll(/([a-zA-Z0-9_:-]+)="([^"]*)"/g)) {
            child.setAttribute(am[1], am[2]);
          }
          child._html = inner;
          child.textContent = inner.replace(/<[^>]+>/g, '');
          el.appendChild(child);
        }
      }
    });
    const matchSimpleSelector = (node, sel) => {
      const s = sel.trim();
      if (!s) return false;
      if (s.startsWith('#')) return node.id === s.slice(1) || node.getAttribute('id') === s.slice(1);
      if (s.startsWith('.')) return node.classList.contains(s.slice(1));
      const attrExact = s.match(/^\[([a-zA-Z0-9_:-]+)="([^"]*)"\]$/);
      if (attrExact) return node.getAttribute(attrExact[1]) === attrExact[2];
      const attrAny = s.match(/^\[([a-zA-Z0-9_:-]+)\]$/);
      if (attrAny) return node.hasAttribute(attrAny[1]);
      return node.tagName.toLowerCase() === s.toLowerCase();
    };
    el.querySelectorAll = selector => {
      const groups = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
      const found = [];
      const walk = node => {
        for (const ch of node.children || []) {
          if (groups.some(g => matchSimpleSelector(ch, g))) found.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return found;
    };
    el.querySelector = selector => el.querySelectorAll(selector)[0] || null;
    return el;
  };

  const doc = {
    activeElement: null,
    createElement: tag => makeEl(tag, doc),
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener() {},
    removeEventListener() {}
  };
  doc.documentElement = makeEl('html', doc);
  doc.documentElement.clientWidth = 1280;
  doc.documentElement.clientHeight = 800;
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.defaultView = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    localStorage: { getItem: () => '1', setItem() {} },
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: id => clearTimeout(id),
    setInterval: () => 1,
    clearInterval() {}
  };
  return doc;
}

function createRealWorldbookCoordinator(t, chatVars = {}) {
  const vars = Object.assign({
    stat_data: { 世界: { 地点: '兽族大草原-风语草原', 时间: '复兴纪元488年-5月-12日-星期三-10:00' } }
  }, chatVars);
  const rawHost = {
    getGlobalWorldbookNames: () => ['世界的世界书'],
    getWorldbook: name => (name === '世界的世界书' ? WB_ENTRIES : []),
    getVariables: ({ type } = {}) => (type === 'character' ? {} : vars),
    insertOrAssignVariables: patch => { Object.assign(vars, patch); return vars; },
    replaceVariables: next => { Object.keys(vars).forEach(k => delete vars[k]); Object.assign(vars, next); return vars; },
    getLastMessageId: () => 2,
    getCurrentMessageId: () => 2,
    getChatMessages: () => [{ message_id: 2, message: '草原风起。' }]
  };
  const chatVarsVault = createChatVarVault(rawHost);
  const h = chatVarsVault.host;
  const readers = createHostReaders(h);
  const environmentExtensions = createEnvironmentExtensionRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  const domains = createDomainRegistry();
  domains.ingest([], undefined, {
    upsert: [
      createWeatherDomain(),
      createCreatureDomain(),
      createPhenologyDomain(phenologyExtensions, environmentExtensions),
      createMaterialDomain()
    ]
  });
  const memStore = new Map();
  const storage = {
    getItem: k => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => { memStore.set(k, String(v)); return true; }
  };
  let occult = false;
  const prefsStore = createSharedPrefsStore(storage, {
    occultSystemEnabled: { read: () => occult, write: v => { occult = Boolean(v); } }
  });
  const STATE = {
    catalog: parseLoreEntries([]),
    creature: {
      enabled: true,
      poolModes: {},
      mutedIds: [],
      entries: [],
      rows: [],
      unlocked: {},
      fragmentLights: {},
      fragmentMode: 'peek',
      playerTierOverride: null,
      promptText: ''
    },
    lastScanAt: 0,
    lastSnapshot: null,
    phenology: null
  };
  const pools = createPoolCodexService(
    domains,
    storage,
    createLegacyPoolAdapters(h, STATE.creature, prefsStore, () => {})
  );
  const injection = createInjectionRegistry(domains, id => pools.getPoolPolicy(id).enabled);
  const coordinator = createTurnCoordinator({
    domains,
    pools,
    injection,
    estimateTokens: s => String(s || '').length,
    phenologyExtensions
  });
  const runtime = createTurnRuntime({
    h,
    STATE,
    chatVars: chatVarsVault,
    domains,
    pools,
    injection,
    coordinator,
    environmentExtensions,
    phenologyExtensions,
    prefsStore,
    readers,
    reportWorldbooks: () => {},
    deferRuntimeAttachment: true,
    isActive: () => true
  });
  if (t && typeof t.after === 'function') t.after(() => runtime.releaseGeo());
  return { coord: runtime, api: runtime.astariaApi, host: h, vars, STATE };
}

test('codexSearchNormalize and codexSearchEvaluate implement strict Tier 1 (name/alias) > Tier 2 (region/biome) ranking', () => {
  assert.equal(codexSearchNormalize('《天之泪雨·平息》'), '天之泪雨平息');
  assert.equal(codexSearchNormalize('  天之泪雨 - 平息  '), '天之泪雨平息');
  assert.equal(codexSearchNormalize('ＡＢＣ-123'), 'abc123');

  const tier1Exact = codexSearchEvaluate('兽族大草原', {
    primaryNames: ['兽族大草原'],
    geo: ['奥古斯提姆']
  });
  const tier1Alias = codexSearchEvaluate('祝圣金麦', {
    primaryNames: ['丰收祝圣金麦'],
    aliases: ['祝圣金麦'],
    geo: ['兽族大草原']
  });
  const tier1Substring = codexSearchEvaluate('草原', {
    primaryNames: ['草原角马'],
    geo: ['奥古斯提姆']
  });
  const tier2Region = codexSearchEvaluate('草原', {
    primaryNames: ['滚沙馋甲兽'],
    geo: ['兽族大草原', '恒风草原']
  });
  const tier3Body = codexSearchEvaluate('草原', {
    primaryNames: ['远方旅人'],
    geo: ['雾晶港'],
    extra: ['曾听闻草原上的歌谣']
  });

  assert.equal(tier1Exact.tier, 1);
  assert.equal(tier1Alias.tier, 1);
  assert.equal(tier1Substring.tier, 1);
  assert.equal(tier2Region.tier, 2);
  assert.equal(tier3Body.tier, 3);

  // Tier 1 hit MUST sort ahead of Tier 2 hit even if Tier 1 hit is codexOnly (e.g. celestial static archive) and Tier 2 has high probFrac
  const entries = [
    { id: 'tier3_high_prob', prob: 0.9, codexOnly: false, score: tier3Body },
    { id: 'tier2_high_prob', prob: 0.85, codexOnly: false, score: tier2Region },
    { id: 'tier1_codex_only_sub', prob: 0, codexOnly: true, score: tier1Substring },
    { id: 'tier1_exact', prob: 0.1, codexOnly: false, score: tier1Exact }
  ];
  const sorted = sortCodexDirectoryEntries(entries, {
    mode: 'prob_desc',
    extractMeta: (it, idx) => ({
      codexOnly: it.codexOnly,
      inHerePool: it.prob > 0,
      probFrac: it.prob,
      isRevealed: true,
      publicTitle: it.id,
      searchTier: it.score.tier,
      searchRank: it.score.rank,
      catalogIndex: idx
    })
  });
  assert.deepEqual(
    sorted.map(e => e.id),
    ['tier1_exact', 'tier1_codex_only_sub', 'tier2_high_prob', 'tier3_high_prob']
  );
});

test('codexSearchBuildGeoTokens rolls up subregions/cities to parent macro-region (兽族大草原) and isolates 全大陆 unrestricted entries', () => {
  const weather = parseLoreEntries(WB_ENTRIES).all;
  const resources = parseW3ResourceEntries(WB_ENTRIES);
  const monsters = parseCreatureEntries(WB_ENTRIES);

  // 1. 流星雨 is celestial & unrestricted (全大陆): must NOT match 兽族大草原
  const meteor = weather.find(e => e.name === '流星雨');
  assert.ok(meteor);
  const meteorGeo = codexSearchBuildGeoTokens(meteor, null, null);
  assert.ok(meteorGeo.includes('全大陆'));
  assert.ok(!meteorGeo.includes('兽族大草原'), 'unrestricted 全大陆 entry must not pollute 兽族大草原 search');

  // 2. 龙卷风 only authors subRegions (风语大草原, 恒风草原南部, 恒风草原北部) with 出现大区: 无 -> must roll up to 兽族大草原
  const tornado = weather.find(e => e.name === '龙卷风');
  assert.ok(tornado);
  const tornadoGeo = codexSearchBuildGeoTokens(tornado, null, null);
  assert.ok(tornadoGeo.includes('兽族大草原'), 'subregions 风语大草原/恒风草原 roll up to parent 兽族大草原');

  // 3. Plant 丰收祝圣金麦 only mentions 风信子城 in 出现城市/区域 -> must roll up to 兽族大草原
  const wheat = resources.plants.find(e => e.name === '丰收祝圣金麦');
  assert.ok(wheat);
  const wheatGeo = codexSearchBuildGeoTokens(wheat, null, null);
  assert.ok(wheatGeo.includes('兽族大草原'), 'city 风信子城 rolls up to parent 兽族大草原');

  // 4. Monster 滚沙馋甲兽 -> must roll up to 兽族大草原
  const beast = monsters.find(e => e.name === '滚沙馋甲兽');
  assert.ok(beast);
  const beastGeo = codexSearchBuildGeoTokens(beast, null, null);
  assert.ok(beastGeo.includes('兽族大草原'), 'monster in 恒风草原/风语大草原 rolls up to 兽族大草原');

  // 5. Raw mock entry without precompiled regionIds/subRegionIds still rolls up authored subregion/city to 兽族大草原
  const rawMock = { name: '草原牧歌草', fields: { '出现大区': '无', '出现子区': '风语草原' } };
  assert.ok(codexSearchBuildGeoTokens(rawMock, null, null).includes('兽族大草原'));
});

test('all codex domains (weather/celestial, phenology, monster, plant, material, custom_*) support Tier 1 name & Tier 2 兽族大草原 search consistently', async t => {
  const { coord, api } = createRealWorldbookCoordinator(t);
  await api.domains.refreshCatalogs(true);
  await coord.computeForMessage(2);

  const doc = createMiniDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const UI = {
    doc,
    codexModal: modal,
    codexOpen: true,
    codexHeroSeen: true,
    codexHeroStage: -1,
    codexDomain: 'weather',
    codexTheme: 'journal',
    codexFilterStatus: 'all',
    codexFilterTier: 'all',
    codexSearch: '',
    codexBrowseAll: true,
    phenologyBrowseAll: true,
    creatureCodex: {
      subkind: 'all', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: true, radarOpen: false, chatRevision: 0
    },
    codexSortByDomain: {}
  };
  let registry;
  const ctx = {
    UI,
    opts: { api },
    renderCodexModal: () => registry.renderActivePage(shell),
    requestRender: () => registry.renderActivePage(shell),
    onSearchInput: val => registry.handleSearchInput(val)
  };
  registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registerBuiltinCodexPages(ctx, registry);
  registry.registerPage({
    id: 'custom_relics',
    label: '遗物',
    title: '古遗物图鉴',
    units: {
      filters: { controls: [] },
      directory: (_d, st) => {
        const items = [
          { id: 'r1', name: '兽族图腾柱', region: '奥古斯提姆' },
          { id: 'r2', name: '青铜号角', region: '兽族大草原' }
        ].map((it, idx) => {
          const m = codexSearchEvaluate(st.search, { primaryNames: [it.name], geo: [it.region] });
          return m.matched ? {
            id: it.id, title: it.name,
            sortMeta: { isRevealed: true, publicTitle: it.name, searchTier: m.tier, searchRank: m.rank, catalogIndex: idx }
          } : null;
        }).filter(Boolean);
        return { items };
      },
      article: () => '<div>custom</div>'
    }
  });
  const shell = ensureWorkbenchShell(modal, ctx);

  // 1. Weather + Celestial (星穹): browseAll ON -> direct search 流星雨 & 天帷大彗 works!
  UI.codexDomain = 'weather';
  registry.renderActivePage(shell);
  registry.handleSearchInput('流星雨');
  let picks = shell.bodyDiv.querySelectorAll('[data-aw-cx-pick]').map(el => el.getAttribute('data-aw-cx-pick'));
  assert.ok(picks.length >= 1 && picks[0] === '流星雨', `weather Tier 1 exact match puts 流星雨 first, got ${picks.join(',')}`);

  registry.handleSearchInput('《天帷大彗》');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-cx-pick]').map(el => el.getAttribute('data-aw-cx-pick'));
  assert.deepEqual(picks, ['天帷大彗'], 'celestial static codex_only entry matches normalized bracketed name');

  // Weather Tier 2: search 兽族大草原 -> finds Beast Steppe weather (e.g. 龙卷风), excludes 全大陆 流星雨
  registry.handleSearchInput('兽族大草原');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-cx-pick]').map(el => el.getAttribute('data-aw-cx-pick'));
  assert.ok(picks.includes('龙卷风'), 'weather Tier 2 兽族大草原 includes subregion weather 龙卷风');
  assert.ok(!picks.includes('流星雨'), 'weather Tier 2 兽族大草原 excludes global unrestricted 流星雨');

  // Clear search -> immediately restores all weather entries
  registry.handleSearchInput('');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-cx-pick]');
  assert.equal(picks.length, 101, 'clearing weather search restores all 101 entries');

  // 2. Phenology: Tier 1 normalized name (天之泪雨平息 -> 天之泪雨·平息) & Tier 2 兽族大草原
  UI.codexDomain = 'phenology';
  registry.renderActivePage(shell, { domainChanged: true });
  registry.handleSearchInput('天之泪雨平息');
  let phenoHtml = shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
  assert.ok(phenoHtml.includes('天之泪雨·平息'), 'phenology Tier 1 matches normalized middle-dot title');

  registry.handleSearchInput('兽族大草原');
  phenoHtml = shell.bodyDiv.querySelector('.aw-phenology-list').innerHTML;
  assert.ok(phenoHtml.includes('魔力病涌现') || phenoHtml.includes('城市魔力网断裂'), 'phenology Tier 2 matches的风信子城/石蒜城 phenomena under 兽族大草原');
  assert.ok(!phenoHtml.includes('天之泪雨·平息'), 'phenology Tier 2 excludes global unrestricted phenomena');
  registry.handleSearchInput('');

  // 3. Creature (Monster + Plant): Tier 1 name/alias & Tier 2 兽族大草原 & Tier 1 > Tier 2 ordering
  UI.codexDomain = 'creature';
  registry.renderActivePage(shell, { domainChanged: true });
  registry.handleSearchInput('祝圣金麦');
  let cHtml = shell.bodyDiv.querySelector('.aw-codex-list').innerHTML;
  assert.ok(cHtml.includes('丰收祝圣金麦'), 'plant alias 祝圣金麦 matches 丰收祝圣金麦 at Tier 1');

  registry.handleSearchInput('馋甲兽');
  cHtml = shell.bodyDiv.querySelector('.aw-codex-list').innerHTML;
  assert.ok(cHtml.includes('滚沙馋甲兽'), 'monster alias 馋甲兽 matches 滚沙馋甲兽 at Tier 1');

  registry.handleSearchInput('兽族大草原');
  cHtml = shell.bodyDiv.querySelector('.aw-codex-list').innerHTML;
  assert.ok(cHtml.includes('滚沙馋甲兽'), 'monster in 恒风草原 matches 兽族大草原');
  assert.ok(cHtml.includes('大蒲公英') && cHtml.includes('丰收祝圣金麦') && cHtml.includes('苦艾'), 'plants in 兽族大草原 / 风语大草原 / 风信子城 all match 兽族大草原');
  registry.handleSearchInput('');

  // 4. Material: Tier 1 name/alias & Tier 2 兽族大草原
  UI.codexDomain = 'material';
  const matState = registry.getPageState('material');
  matState.browseAll = true;
  registry.renderActivePage(shell, { domainChanged: true });
  registry.handleSearchInput('火岩');
  let mPicks = shell.bodyDiv.querySelectorAll('[data-aw-material-pick]');
  assert.ok(mPicks.length >= 1 && shell.bodyDiv.querySelector('.aw-codex-list').innerHTML.includes('熔岩火岩'), 'material alias 火岩 matches 熔岩火岩');

  registry.handleSearchInput('兽族大草原');
  const mHtml = shell.bodyDiv.querySelector('.aw-codex-list').innerHTML;
  assert.ok(mHtml.includes('地霜之盐') && mHtml.includes('冰元素结晶'), 'materials in 月隐谷原 / 风泣雪原 / 巨熊城 match 兽族大草原');
  registry.handleSearchInput('');

  // 5. Custom domain Tier 1 ('兽族图腾柱') ranks ahead of Tier 2 ('青铜号角' in '兽族大草原')
  UI.codexDomain = 'custom_relics';
  registry.renderActivePage(shell, { domainChanged: true });
  registry.handleSearchInput('兽族');
  const customPicks = shell.bodyDiv.querySelectorAll('[data-aw-dir-pick]').map(el => el.getAttribute('data-aw-dir-pick'));
  assert.deepEqual(customPicks, ['r1', 'r2'], 'custom domain ranks Tier 1 name match ahead of Tier 2 region match');
});

test('AGENTS.md §2.3 anti-spoiler redline: locked / partially-lit entries never leak true names, aliases, regions, or unlit sections', async t => {
  const { coord, api } = createRealWorldbookCoordinator(t);
  await api.domains.refreshCatalogs(true);
  await coord.computeForMessage(2);

  const doc = createMiniDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const UI = {
    doc,
    codexModal: modal,
    codexOpen: true,
    codexHeroSeen: true,
    codexHeroStage: -1,
    codexDomain: 'creature',
    codexTheme: 'journal',
    codexFilterStatus: 'all',
    codexFilterTier: 'all',
    codexSearch: '',
    codexBrowseAll: false,
    phenologyBrowseAll: false,
    creatureCodex: {
      subkind: 'all', category: 'all', level: 'all', status: 'all', rarity: 'all',
      search: '', selected: '', browseAll: false, radarOpen: false, chatRevision: 0
    },
    codexSortByDomain: {}
  };
  let registry;
  const ctx = {
    UI,
    opts: { api },
    renderCodexModal: () => registry.renderActivePage(shell),
    requestRender: () => registry.renderActivePage(shell),
    onSearchInput: val => registry.handleSearchInput(val)
  };
  registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registerBuiltinCodexPages(ctx, registry);
  const shell = ensureWorkbenchShell(modal, ctx);

  // 1. Locked Monster & Locked Plant (browseAll = false, 0 unlocked):
  // Searching true name, alias, or region "兽族大草原" MUST return 0 items!
  registry.renderActivePage(shell);
  for (const secretQuery of ['滚沙馋甲兽', '馋甲兽', '丰收祝圣金麦', '祝圣金麦', '深海蛇妖', '兽族大草原', '风信子城']) {
    registry.handleSearchInput(secretQuery);
    const items = shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]');
    assert.equal(items.length, 0, `locked creature/plant codex must NOT leak results for "${secretQuery}"`);
  }

  // Toggling [全览] on creature page MUST preserve existing search query instead of wiping it!
  registry.handleSearchInput('滚沙馋甲兽');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]').length, 0);
  const browseBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]');
  assert.ok(browseBtn);
  browseBtn.onclick({ stopPropagation() {} });
  assert.equal(UI.creatureCodex.browseAll, true);
  assert.equal(UI.creatureCodex.search, '滚沙馋甲兽', 'toggling [全览] preserves active search query');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]').length, 1, 'entry appears immediately once [全览] is enabled');

  // Turn [全览] back off -> immediately re-hides spoiler result
  browseBtn.onclick({ stopPropagation() {} });
  assert.equal(UI.creatureCodex.browseAll, false);
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]').length, 0);

  // 2. Locked Material with ID containing true name (e.g. "material:熔岩火岩"): must NOT leak by true name, alias, or region
  UI.codexDomain = 'material';
  registry.renderActivePage(shell, { domainChanged: true });
  for (const secretQuery of ['熔岩火岩', '火岩', '兽族大草原', '地霜之盐']) {
    registry.handleSearchInput(secretQuery);
    const items = shell.bodyDiv.querySelectorAll('[data-aw-material-pick]');
    assert.equal(items.length, 0, `locked material codex must NOT leak results for "${secretQuery}"`);
  }

  // 3. Partially unlocked plant (sectionFloors only lights 'appearance', while 'story' is unlit):
  // Must match name & region, MUST NOT match unlit 'story' prose ("烘烤庆典面包")!
  const wheat = api.domains.getCatalog('material').plants.find(p => p.name === '丰收祝圣金麦');
  assert.ok(wheat);
  const partialPlantApi = {
    domains: {
      getCatalog: dom => (dom === 'material' ? { all: [wheat], plants: [wheat], materials: [] } : { all: [], entries: [] }),
      getEvaluatedState: () => ({ enabled: true, entries: [], plants: [wheat], rows: [] })
    },
    codex: {
      getDomainCodex: dom => (dom === 'plant' || dom === 'material'
        ? {
          unlocked: { [wheat.id]: { sources: { story: true } } },
          seen: [wheat.id],
          imageUnmasked: { [wheat.id]: true },
          sectionFloors: { [wheat.id]: { appearance: 2 } }
        }
        : { unlocked: {} }),
      getEntryPresentation: ref => api.codex.getEntryPresentation(ref)
    },
    environment: api.environment
  };
  ctx.opts.api = partialPlantApi;
  UI._codexDataRevision = (UI._codexDataRevision || 0) + 1;
  UI.codexDomain = 'creature';
  UI.creatureCodex.subkind = 'plant';
  UI.creatureCodex.browseAll = false;
  registry.renderActivePage(shell, { domainChanged: true });

  registry.handleSearchInput('祝圣金麦');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]').length, 1, 'partially unlocked plant matches visible alias');
  registry.handleSearchInput('兽族大草原');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]').length, 1, 'partially unlocked plant matches exposed region');
  registry.handleSearchInput('烘烤庆典面包');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-creature-pick]').length, 0, 'partially unlocked plant MUST NOT leak unlit story section');
});

test('search input preserves DOM node identity, active focus, and caret selection across typing and periodic refreshes', async t => {
  const { coord, api, host } = createRealWorldbookCoordinator(t);
  await api.domains.refreshCatalogs(true);
  await coord.computeForMessage(2);

  const doc = createMiniDom();
  const chatNode = doc.createElement('div');
  chatNode.setAttribute('id', 'chat');
  doc.body.appendChild(chatNode);
  host.document = doc;
  host.window = doc.defaultView;
  const ctrl = createMapUiController(host, { api, scriptVersion: '2.1.8' });
  try {
    ctrl.UI.doc = doc;
    ctrl.UI.hostDoc = doc;
    ctrl.UI.codexHeroSeen = true;
    ctrl.UI.codexHeroStage = -1;
    ctrl.UI.codexOpen = true;
    ctrl.UI.codexBrowseAll = true;
    ctrl.renderAll(true);

    const modal = ctrl.UI.codexModal;
    assert.ok(modal);
    const searchInp = modal.querySelector('[data-aw-cx-search="1"]');
    assert.ok(searchInp);

    // Focus search input and place caret in the middle of text
    searchInp.focus();
    searchInp.value = '兽族草原';
    searchInp.setSelectionRange(2, 2);
    assert.equal(doc.activeElement, searchInp);

    // Simulate user inserting '大' at caret position 2 -> '兽族大草原', caret at 3
    searchInp.value = '兽族大草原';
    searchInp.setSelectionRange(3, 3);
    searchInp.oninput({ isComposing: false, stopPropagation() {} });

    assert.equal(modal.querySelector('[data-aw-cx-search="1"]'), searchInp, 'search input DOM node is never recreated');
    assert.equal(doc.activeElement, searchInp, 'search input retains focus after live filter render');
    assert.equal(searchInp.selectionStart, 3, 'caret selectionStart preserved at insertion point');
    assert.equal(searchInp.selectionEnd, 3, 'caret selectionEnd preserved at insertion point');

    // Simulate periodic renderAll(false) / renderAll(true) refresh while user is editing at caret 2
    searchInp.setSelectionRange(2, 2);
    ctrl.renderAll(false);
    ctrl.renderAll(true);
    assert.equal(doc.activeElement, searchInp, 'periodic renderAll never steals focus from active search input');
    assert.equal(searchInp.value, '兽族大草原');
    assert.equal(searchInp.selectionStart, 2);
    assert.equal(searchInp.selectionEnd, 2);
  } finally {
    ctrl.destroy();
  }
});
