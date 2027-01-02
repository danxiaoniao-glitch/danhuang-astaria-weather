'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const build = require('../build');
const release = require('../src/catalog/releaseEndpointCatalog');
const { SCRIPT_VERSION } = require('../src/versioning');
const { loadCdnConfig, saveCdnConfig } = require('../src/cdnUpdater');
const { extractImageUrls } = require('../src/loreScanner');
const { createInitialUiState } = require('../src/ui/host/domUtils');
const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');

const ROOT = path.resolve(__dirname, '..');

function walkJsFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkJsFiles(full));
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => map.set(key, String(val)),
    removeItem: key => map.delete(key),
    _map: map
  };
}

test('SSOT release endpoint catalog preserves live default repo and eliminates scattered hardcoded repo literals', () => {
  assert.equal(release.DEFAULT_CDN_REPO, 'danxiaoniao-glitch/danhuang-astaria-world-assets');
  assert.equal(release.DEFAULT_PUBLIC_ASSET_REPO, 'danxiaoniao-glitch/danhuang-astaria-world-assets');
  assert.equal(release.AUTHOR_DISCORD_URL, 'https://discord.com/channels/1417861565679669272/1574948327630315530');
  assert.equal(release.isValidExternalHttpsUrl(release.AUTHOR_DISCORD_URL), true);
  assert.equal(release.isValidExternalHttpsUrl('http://discord.com/channels/1/2'), false);
  assert.equal(release.isValidExternalHttpsUrl('javascript:alert(1)'), false);
  assert.equal(release.isValidExternalHttpsUrl('https://user:pass@discord.com/channels/1/2'), false);
  assert.equal(release.isValidExternalHttpsUrl('https://localhost/channels/1/2'), false);
  assert.equal(release.isValidExternalHttpsUrl('https://discord.com/channels/1%0a/2'), false);

  const checkedFiles = [
    path.join(ROOT, 'build.js'),
    ...walkJsFiles(path.join(ROOT, 'src'))
  ];
  const catalogPath = path.join(ROOT, 'src', 'catalog', 'releaseEndpointCatalog.js');
  const violations = [];
  for (const file of checkedFiles) {
    if (path.resolve(file) === path.resolve(catalogPath)) continue;
    const src = fs.readFileSync(file, 'utf8');
    if (src.includes('danxiaoniao-glitch/danhuang-astaria-weather')
      || src.includes('danxiaoniao-glitch/danhuang-astaria-world-assets')
      || src.includes('discord.com/channels/@danhuangniaopai')
      || src.includes('1417861565679669272/1574948327630315530')
      || src.includes('issues/new')
      || src.includes('astaria-feedback.danhuang.workers.dev')) {
      violations.push(path.relative(ROOT, file).replace(/\\/g, '/'));
    }
  }
  assert.deepEqual(violations, [], `Hardcoded release/feedback literals must exist only in releaseEndpointCatalog.js: ${violations.join(', ')}`);
});

test('loadCdnConfig and saveCdnConfig support dual-repo default override and heal retired official slugs while keeping custom forks', () => {
  const nextOfficial = 'danxiaoniao-glitch/astaria-weather-public';

  // 1. Default player localStorage entry (customRepo: false) migrates automatically when official repo changes
  const nonCustomHost = {
    __ASTARIA_DEFAULT_CDN_REPO__: nextOfficial,
    localStorage: makeMemoryStorage({
      [release.CDN_CFG_KEY]: JSON.stringify({
        enabled: true,
        repo: 'danxiaoniao-glitch/danhuang-astaria-weather',
        customRepo: false,
        targetVersion: SCRIPT_VERSION
      })
    })
  };
  const migratedCfg = loadCdnConfig(nonCustomHost);
  assert.equal(migratedCfg.repo, nextOfficial);
  assert.equal(migratedCfg.customRepo, false);

  // 2. Retired official slug accidentally stored with customRepo: true also auto-heals to active official repo
  const retiredCustomHost = {
    __ASTARIA_DEFAULT_CDN_REPO__: nextOfficial,
    localStorage: makeMemoryStorage({
      [release.CDN_CFG_KEY]: JSON.stringify({
        enabled: true,
        repo: 'https://github.com/danxiaoniao-glitch/danhuang-astaria-weather.git',
        customRepo: true,
        targetVersion: SCRIPT_VERSION
      })
    })
  };
  const healedCfg = loadCdnConfig(retiredCustomHost);
  assert.equal(healedCfg.repo, nextOfficial);
  assert.equal(healedCfg.customRepo, false);
  assert.equal(saveCdnConfig(retiredCustomHost, { repo: 'danxiaoniao-glitch/danhuang-astaria-weather' }).repo, nextOfficial);

  // 3. Genuine third-party fork and loopback dev server remain intact
  const forkHost = {
    __ASTARIA_DEFAULT_CDN_REPO__: nextOfficial,
    localStorage: makeMemoryStorage()
  };
  const savedFork = saveCdnConfig(forkHost, { enabled: true, repo: 'https://github.com/eggpie/astaria-weather' });
  assert.equal(savedFork.repo, 'eggpie/astaria-weather');
  assert.equal(savedFork.customRepo, true);
  assert.equal(loadCdnConfig(forkHost).repo, 'eggpie/astaria-weather');

  const savedLocal = saveCdnConfig(forkHost, { enabled: true, repo: 'http://127.0.0.1:8788' });
  assert.equal(savedLocal.repo, 'http://127.0.0.1:8788/');
  assert.equal(savedLocal.customRepo, true);
  assert.equal(loadCdnConfig(forkHost).repo, 'http://127.0.0.1:8788/');
});

test('buildCdnLoader avoids localStorage migration deadlock when switching official repo while honoring genuine custom forks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-loader-cutover-'));
  try {
    const nextOfficial = 'danxiaoniao-glitch/astaria-weather-public';
    const loaderPath = build.buildCdnLoader({ outputDir: tmpDir, defaultRepo: nextOfficial });
    const loaderJson = JSON.parse(fs.readFileSync(loaderPath, 'utf8'));

    async function runLoaderWithStorage(savedPayload) {
      const requestedUrls = [];
      let executedBundle = false;
      const storage = makeMemoryStorage(savedPayload ? { [release.CDN_CFG_KEY]: JSON.stringify(savedPayload) } : {});
      const win = { localStorage: storage };
      win.top = win;
      const ctx = vm.createContext({
        window: win,
        globalThis: win,
        localStorage: storage,
        encodeURIComponent,
        AbortSignal: { timeout: () => undefined },
        Blob: class MockBlob { constructor(parts) { this.parts = parts; } },
        URL: {
          createObjectURL: () => 'blob:mock-astaria',
          revokeObjectURL: () => {}
        },
        fetch: async url => {
          requestedUrls.push(url);
          return {
            ok: true,
            text: async () => `// @version v${SCRIPT_VERSION}\nglobalThis.__LOADER_RAN__ = true;`
          };
        },
        console: { error: () => {} }
      });
      await vm.runInContext(loaderJson.content, ctx);
      executedBundle = Boolean(win.__LOADER_RAN__);
      return { requestedUrls, executedBundle };
    }

    // Case A: stale non-custom localStorage pointing to old private repo must NOT deadlock; must fetch from nextOfficial
    const caseA = await runLoaderWithStorage({
      enabled: true,
      repo: 'danxiaoniao-glitch/danhuang-astaria-weather',
      customRepo: false,
      targetVersion: SCRIPT_VERSION
    });
    assert.equal(caseA.executedBundle, true);
    assert.ok(caseA.requestedUrls[0].includes(`/gh/${nextOfficial}@v${SCRIPT_VERSION}/dist/astaria-weather.bundle.js`), caseA.requestedUrls[0]);

    // Case B: genuine third-party customRepo is honored
    const caseB = await runLoaderWithStorage({
      enabled: true,
      repo: 'eggpie/astaria-weather',
      customRepo: true,
      targetVersion: SCRIPT_VERSION
    });
    assert.equal(caseB.executedBundle, true);
    assert.ok(caseB.requestedUrls[0].includes(`/gh/eggpie/astaria-weather@v${SCRIPT_VERSION}/dist/astaria-weather.bundle.js`), caseB.requestedUrls[0]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Master Control feedback panel removes GitHub Issue button, targets Discord thread URL, and auto-copies + echoes direct URL when popup open returns null', () => {
  let openCalls = [];
  let openReturnVal = null;
  let copiedTexts = [];
  let anchorClicks = [];
  const { createMapUiController } = require('../src/ui');
  assert.equal(typeof createMapUiController, 'function');

  function mkEl(tag, doc) {
    const attrs = {};
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      attributes: attrs,
      children,
      style: { display: '', setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      dataset: {},
      ownerDocument: doc,
      isConnected: true,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      removeAttribute(k) { delete attrs[k]; },
      appendChild(c) { c.parentNode = el; c.parentElement = el; children.push(c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) children.splice(i, 1); c.parentNode = null; return c; },
      remove() { if (el.parentNode && el.parentNode.removeChild) el.parentNode.removeChild(el); },
      click() {
        if (el.tagName === 'A') anchorClicks.push({ href: attrs.href, target: attrs.target, rel: attrs.rel });
      },
      addEventListener() {},
      querySelector(sel) {
        if (sel === '[data-aw-fb-gh]') return el._fbGh || null;
        if (sel === '[data-aw-fb-dc]') return el._fbDc || null;
        return null;
      },
      querySelectorAll() { return []; }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return el._html || ''; },
      set(v) {
        el._html = String(v);
        el._fbGh = el._html.includes('data-aw-fb-gh') ? mkEl('button', doc) : null;
        el._fbDc = el._html.includes('data-aw-fb-dc') ? mkEl('button', doc) : null;
      }
    });
    return el;
  }
  const fakeWin = {
    localStorage: makeMemoryStorage(),
    navigator: {
      clipboard: {
        writeText: txt => {
          copiedTexts.push(txt);
          return Promise.resolve();
        }
      }
    },
    open: (url, target, features) => {
      openCalls.push({ url, target, features });
      return openReturnVal;
    }
  };
  const fakeDoc = {
    defaultView: fakeWin,
    documentElement: null,
    head: null,
    body: null,
    createElement: tag => mkEl(tag, fakeDoc),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}
  };
  fakeDoc.documentElement = mkEl('html', fakeDoc);
  fakeDoc.head = mkEl('head', fakeDoc);
  fakeDoc.body = mkEl('body', fakeDoc);

  const modal = mkEl('div', fakeDoc);
  const bodyDiv = mkEl('div', fakeDoc);
  const shell = {
    modal,
    headerDiv: mkEl('div', fakeDoc),
    searchRowDiv: mkEl('div', fakeDoc),
    tabsRail: mkEl('div', fakeDoc),
    mobileSelect: mkEl('div', fakeDoc),
    filterDiv: mkEl('div', fakeDoc),
    guideHostDiv: mkEl('div', fakeDoc),
    splitDiv: mkEl('div', fakeDoc),
    dirDiv: mkEl('div', fakeDoc),
    readerDiv: mkEl('div', fakeDoc),
    bodyDiv
  };
  assert.equal(typeof ensureWorkbenchShell, 'function');
  const uiState = Object.assign(createInitialUiState('『』'), {
    doc: fakeDoc,
    codexModal: modal,
    codexOpen: true,
    codexDomain: 'master',
    feedbackOpen: true,
    feedbackCategory: 'bug',
    feedbackBody: '内嵌窗口弹窗拦截兜底测试'
  });
  const ctx = {
    UI: uiState,
    host: fakeWin,
    opts: {
      scriptVersion: SCRIPT_VERSION,
      api: {
        store: { getPrefs: () => ({}), subscribe: () => () => {} },
        cdn: {
          getConfig: () => ({ enabled: true, repo: 'http://127.0.0.1:8788/', targetVersion: SCRIPT_VERSION }),
          getVersionState: () => ({ status: 'matched' })
        }
      }
    }
  };
  const page = createMasterControlCodexPage(ctx);
  page.render(ctx, shell, {}, { forceRebuild: true });

  // 1. Zero [data-aw-fb-gh] and zero issues/new; updated Discord feedback guide text
  assert.equal(bodyDiv.querySelector('[data-aw-fb-gh]'), null);
  assert.equal(bodyDiv.innerHTML.includes('data-aw-fb-gh'), false);
  assert.equal(bodyDiv.innerHTML.includes('issues/new'), false);
  assert.ok(bodyDiv.innerHTML.includes('复制报告后前往作者 Discord 反馈帖粘贴'));

  // 2. Popup blocked (open returns null): tries dynamic <a target="_blank" rel="noopener noreferrer">, auto-copies direct thread URL, and echoes selectable URL in UI.feedbackStatusMsg
  const fbDcBtn = bodyDiv.querySelector('[data-aw-fb-dc]');
  assert.ok(fbDcBtn && typeof fbDcBtn.onclick === 'function', 'Feedback Discord button bound');
  fbDcBtn.onclick({ stopPropagation() {} });
  assert.equal(openCalls.length, 1);
  assert.deepEqual(openCalls[0], {
    url: release.AUTHOR_DISCORD_URL,
    target: '_blank',
    features: 'noopener,noreferrer'
  });
  assert.equal(anchorClicks.length, 1);
  assert.deepEqual(anchorClicks[0], {
    href: release.AUTHOR_DISCORD_URL,
    target: '_blank',
    rel: 'noopener noreferrer'
  });
  assert.deepEqual(copiedTexts, [release.AUTHOR_DISCORD_URL]);
  assert.ok(uiState.feedbackStatusMsg.includes(release.AUTHOR_DISCORD_URL));
  assert.ok(bodyDiv.innerHTML.includes('data-aw-fb-status="1"'));
  assert.ok(bodyDiv.innerHTML.includes(release.AUTHOR_DISCORD_URL));

  // 3. When open succeeds with a non-null window handle, reports opened without fallback noise
  openReturnVal = { closed: false };
  copiedTexts = [];
  const fbDcBtn2 = bodyDiv.querySelector('[data-aw-fb-dc]');
  fbDcBtn2.onclick({ stopPropagation() {} });
  assert.deepEqual(copiedTexts, []);
  assert.ok(uiState.feedbackStatusMsg.includes('已打开作者 Discord 反馈帖'));
});

test('loreScanner image parser keeps official asset URLs byte-identical by default and transparently rewrites on dual-repo switch', () => {
  const sampleText = [
    '图鉴配图:',
    '  - 标题: 主立绘',
    '    链接: https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-weather@main/assets/creatures/001.webp',
    '  - 标题: 原始分支图',
    '    链接: https://raw.githubusercontent.com/danxiaoniao-glitch/danhuang-astaria-weather/main/assets/books/070.webp',
    '  - 标题: 外部图床',
    '    链接: https://i.ibb.co/abc123/sample.png'
  ].join('\n');

  // 1. Default live behavior after cutover: legacy official repo transparently rewrites to public assets repo, external untouched
  assert.deepEqual(extractImageUrls(sampleText), [
    'https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-world-assets@main/assets/creatures/001.webp',
    'https://raw.githubusercontent.com/danxiaoniao-glitch/danhuang-astaria-world-assets/main/assets/books/070.webp',
    'https://i.ibb.co/abc123/sample.png'
  ]);

  // 2. Dual-repo switch via __ASTARIA_PUBLIC_ASSET_REPO__: official assets/ links transparently redirect, external links untouched
  const prev = globalThis.__ASTARIA_PUBLIC_ASSET_REPO__;
  globalThis.__ASTARIA_PUBLIC_ASSET_REPO__ = 'danxiaoniao-glitch/astaria-weather-assets';
  try {
    assert.deepEqual(extractImageUrls(sampleText), [
      'https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/astaria-weather-assets@main/assets/creatures/001.webp',
      'https://raw.githubusercontent.com/danxiaoniao-glitch/astaria-weather-assets/main/assets/books/070.webp',
      'https://i.ibb.co/abc123/sample.png'
    ]);
    assert.equal(
      release.rewriteOfficialPublicAssetUrl(
        'https://raw.githubusercontent.com/danxiaoniao-glitch/danhuang-astaria-weather/main/assets/plants/005.webp',
        { targetRepo: 'danxiaoniao-glitch/astaria-weather-assets', preferJsdelivr: true }
      ),
      'https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/astaria-weather-assets@main/assets/plants/005.webp'
    );
  } finally {
    if (prev === undefined) delete globalThis.__ASTARIA_PUBLIC_ASSET_REPO__;
    else globalThis.__ASTARIA_PUBLIC_ASSET_REPO__ = prev;
  }
});

test('public asset manifests, worldbook official asset links, and root release mirrors stay 100% case-accurate and complete', () => {
  // 1. Root mirror contract: strictly 3 player artifacts matching dist/, zero dev/loader leftovers in root
  for (const name of release.ROOT_MIRROR_RELEASE_FILES) {
    const rootBuf = fs.readFileSync(path.join(ROOT, name));
    const distBuf = fs.readFileSync(path.join(ROOT, 'dist', name));
    assert.ok(rootBuf.equals(distBuf), `Root release mirror ${name} must match dist/${name} byte-for-byte`);
  }
  for (const stale of release.DIST_ONLY_RELEASE_FILES) {
    assert.equal(fs.existsSync(path.join(ROOT, stale)), false, `Dev/loader artifact must not pollute repo root: ${stale}`);
  }

  // 2. Every assets/<domain>/manifest.json item must exist on disk with exact case-sensitive filename match
  const assetDomainsWithManifest = fs.readdirSync(path.join(ROOT, 'assets'), { withFileTypes: true })
    .filter(ent => ent.isDirectory() && fs.existsSync(path.join(ROOT, 'assets', ent.name, 'manifest.json')))
    .map(ent => ent.name);
  assert.ok(assetDomainsWithManifest.length >= 5);

  const exactFilesByDomain = new Map();
  for (const dom of assetDomainsWithManifest) {
    const dirPath = path.join(ROOT, 'assets', dom);
    const exactSet = new Set(fs.readdirSync(dirPath));
    exactFilesByDomain.set(dom, exactSet);
    const manifest = JSON.parse(fs.readFileSync(path.join(dirPath, 'manifest.json'), 'utf8'));
    assert.equal(manifest.baseUrl, `https://cdn.jsdelivr.net/gh/${release.DEFAULT_PUBLIC_ASSET_REPO}@main/assets/${dom}`);
    assert.equal(manifest.count, (manifest.items || []).length);
    for (const item of manifest.items || []) {
      assert.ok(exactSet.has(item.file), `Missing or case-mismatched asset file assets/${dom}/${item.file}`);
      assert.equal(item.url, `https://cdn.jsdelivr.net/gh/${release.DEFAULT_PUBLIC_ASSET_REPO}@main/assets/${dom}/${item.file}`);
    }
  }

  // 3. Every official assets/ URL in worldbooks/世界的世界书.json must target DEFAULT_PUBLIC_ASSET_REPO and exist on disk with exact case match
  const wbRaw = fs.readFileSync(path.join(ROOT, 'worldbooks', '世界的世界书.json'), 'utf8');
  assert.equal(wbRaw.includes('danxiaoniao-glitch/danhuang-astaria-weather'), false, 'Main worldbook must have 0 legacy private-repo asset links');
  const wbObj = JSON.parse(wbRaw);
  const escapedRepo = release.DEFAULT_PUBLIC_ASSET_REPO.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const assetUrlRe = new RegExp(`https:\\/\\/cdn\\.jsdelivr\\.net\\/gh\\/${escapedRepo}@[^/\\s"'|｜,，、;；<>]+\\/assets\\/([^/\\s"'|｜,，、;；<>]+)\\/([^/\\s"'|｜,，、;；<>]+)`, 'g');
  let count = 0;
  for (const row of Object.values(wbObj.entries || {})) {
    const content = String(row && row.content || '');
    for (const match of content.matchAll(assetUrlRe)) {
      const [, dom, filename] = match;
      const exactSet = exactFilesByDomain.get(dom);
      assert.ok(exactSet && exactSet.has(filename), `Worldbook references missing or case-mismatched public asset: assets/${dom}/${filename}`);
      count += 1;
    }
  }
  assert.ok(count >= 224, `Expected >= 224 verified public asset references in main worldbook, got ${count}`);
});

test('module-resolved zero dead export gate: every src/**/*.js export has an actual module consumer', () => {
  const srcAbs = walkJsFiles(path.join(ROOT, 'src'));
  const consumerAbs = [
    ...srcAbs,
    ...walkJsFiles(path.join(ROOT, 'tests')),
    path.join(ROOT, 'build.js'),
    ...(fs.existsSync(path.join(ROOT, 'dev-server.js')) ? [path.join(ROOT, 'dev-server.js')] : [])
  ];
  const consumedByTarget = new Map();
  const mark = (rel, sym) => {
    if (consumedByTarget.get(rel) === 'ALL') return;
    if (sym === 'ALL') { consumedByTarget.set(rel, 'ALL'); return; }
    if (!consumedByTarget.has(rel)) consumedByTarget.set(rel, new Set());
    consumedByTarget.get(rel).add(sym);
  };
  for (const file of consumerAbs) {
    const code = fs.readFileSync(file, 'utf8');
    const reqRe = /(?:(const|let|var)\s+(\{[\s\S]*?\}|[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*)?require\(\s*['"]([^'"]+)['"]\s*\)(?:\.([A-Za-z_$][A-Za-z0-9_$]*))?/g;
    let m;
    while ((m = reqRe.exec(code)) !== null) {
      const [, , lhs, spec, propAccess] = m;
      if (!spec.startsWith('.')) continue;
      let resolved = path.resolve(path.dirname(file), spec);
      if (!resolved.endsWith('.js')) resolved += '.js';
      const relToSrc = path.relative(path.join(ROOT, 'src'), resolved).replace(/\\/g, '/');
      if (relToSrc.startsWith('..') || !fs.existsSync(resolved)) continue;
      if (lhs && lhs.startsWith('{')) {
        for (const part of lhs.slice(1, -1).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').split(',')) {
          const imported = part.trim().split(':')[0].split('=')[0].trim();
          if (imported) mark(relToSrc, imported);
        }
      } else if (propAccess && !lhs) {
        mark(relToSrc, propAccess);
      } else {
        mark(relToSrc, 'ALL');
      }
    }
    for (const cm of code.matchAll(/catalog\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      mark(`catalog/${cm[1]}.js`, 'ALL');
    }
  }

  const unused = [];
  for (const file of srcAbs) {
    const rel = path.relative(path.join(ROOT, 'src'), file).replace(/\\/g, '/');
    if (rel === 'main.js') continue;
    const code = fs.readFileSync(file, 'utf8');
    const match = /(?:^|\r?\n)\s*module\.exports\s*=\s*\{([\s\S]*?)\};\s*$/m.exec(code);
    if (!match) continue;
    const used = consumedByTarget.get(rel);
    if (used === 'ALL') continue;
    const set = used || new Set();
    const syms = match[1].replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',').map(s => s.trim().split(':')[0].trim()).filter(Boolean);
    for (const sym of syms) {
      if (!set.has(sym)) unused.push(`${rel} -> ${sym}`);
    }
  }
  assert.deepEqual(unused, [], `Module-resolved dead exports detected:\n${unused.join('\n')}`);
});
