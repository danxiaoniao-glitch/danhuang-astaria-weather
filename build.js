// Bundles src/*.js into a single self-contained TavernHelper importable script JSON.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION } = require('./src/versioning');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

const ORDER_PLAYER = [
  'calendar.js',
  'regions.js',
  'versioning.js',
  'loreScanner.js',
  'engine.js',
  'icons.js',
  'bridge.js',
  'devEditor.js',
  'memoBook.js',
  'textFloat.js',
  'ui.js',
  'main.js'
];

const ORDER_DEV = [
  'calendar.js',
  'regions.js',
  'versioning.js',
  'loreScanner.js',
  'engine.js',
  'icons.js',
  'bridge.js',
  'devEditor.js',
  'memoBook.js',
  'textFloat.js',
  'ui.js',
  'main.js'
];

function stripCommonJs(code, filename) {
  // Keep generated bundles stable regardless of the checkout's working-tree EOL.
  code = String(code).replace(/\r\n/g, '\n');
  // Remove require(...) lines that reference local sibling modules
  let out = code.replace(/^\s*const\s+\{[^}]+\}\s*=\s*require\(['"]\.\/[^'"]+['"]\);\s*\r?\n?/gm, '');
  // Remove trailing module.exports = { ... };
  out = out.replace(/\r?\nmodule\.exports\s*=\s*\{[\s\S]*?\};\s*$/m, '\n');
  return `// ---- ${filename} ----\n${out.trim()}\n`;
}

function buildEdition(opts) {
  const isDev = Boolean(opts && opts.isDev);
  const outputDir = (opts && (opts.outputDir || opts.outDir)) || DIST;
  const order = isDev ? ORDER_DEV : ORDER_PLAYER;
  const editionTag = isDev ? ' [开发版]' : '';

  const parts = order.map(f => {
    const raw = fs.readFileSync(path.join(SRC, f), 'utf8');
    return stripCommonJs(raw, f);
  });
  const editionName = isDev ? 'dev' : 'player';
  const buildHash = crypto.createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 8);
  const buildToken = `${SCRIPT_VERSION}-${editionName}-${buildHash}`;

  const bundledJs = [
    '// ============================================================',
    `// 阿斯塔利亚 · 世界天象与全大陆天气预报${editionTag} (内核 v${SCRIPT_VERSION})`,
    '// 创作者 / 原世界书作者：蛋黄鸟派',
    '// 适配《命定之诗与黄昏之歌 v4.3》原版地图与《世界天象拓展》世界书',
    isDev
      ? '// 特性：含图鉴「天象创作台」· 地图天象预报 · 正文天象浮窗 · 图鉴百科 · 手账本与云端热更'
      : '// 特性：地图天象预报 · 正文天象浮窗 · 图鉴百科 · 手账本 · jsDelivr云端热更',
    '// 卸载：在酒馆助手中停用本脚本（可按需删除全局世界书「阿斯塔利亚天象同步」）',
    '// ============================================================',
    '(() => {',
    "  'use strict';",
    `  const ASTARIA_EDITION = '${editionName}';`,
    `  const ASTARIA_BUILD_TOKEN = '${buildToken}';`,
    '',
    parts.join('\n'),
    '})();'
  ].join('\n');

  // Verify syntax with Node's Function constructor
  new Function(bundledJs);

  const scriptJson = {
    type: 'script',
    enabled: true,
    name: `阿斯塔利亚 · 世界天象预报${editionTag}`,
    id: isDev ? 'a7c3f8d2-9e14-4b65-a821-7f4e90c3b211' : 'a7c3f8d2-9e14-4b65-a821-7f4e90c3b210',
    content: bundledJs,
    info: isDev
      ? '[开发版] · 作者：蛋黄鸟派 · 名称已去版本号方便云端热更，实际运行版本请在「⚙ 前端模块总控」查看'
      : '作者：蛋黄鸟派 · 名称已去版本号方便云端热更，实际运行版本请在「⚙ 前端模块总控」查看',
    button: {
      enabled: true,
      buttons: []
    },
    data: {},
    export_with: {
      data: true,
      button: true
    }
  };

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  const outJsonPath = path.join(outputDir, `阿斯塔利亚 · 世界天象预报${editionTag}.json`);
  const outJsPath = path.join(outputDir, isDev ? 'astaria-weather.dev.bundle.js' : 'astaria-weather.bundle.js');
  fs.writeFileSync(outJsonPath, JSON.stringify(scriptJson, null, 2), 'utf8');
  fs.writeFileSync(outJsPath, bundledJs, 'utf8');

  console.log('Built:', outJsonPath, '(' + Math.round(fs.statSync(outJsonPath).size / 1024) + ' KB)');
  return { json: outJsonPath, js: outJsPath };
}

function buildCdnLoader(opts) {
  const outputDir = (opts && (opts.outputDir || opts.outDir)) || DIST;
  const loaderJs = [
    '// ============================================================',
    '// 阿斯塔利亚 · 世界天象预报 [云端热更加载器]',
    '// 创作者 / 原世界书作者：蛋黄鸟派',
    '// 说明：已内置绑定仓库 danxiaoniao-glitch/danhuang-astaria-weather；改版本号即可从 jsDelivr 拉取新版。',
    '// ============================================================',
    '(async () => {',
    "  'use strict';",
    "  const DEFAULT_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';",
    `  const DEFAULT_VER = '${SCRIPT_VERSION}'; // 改此处版本号（如 '${SCRIPT_VERSION}'）或直接在游戏内「前端模块总控」修改`,
    "  const FILE_PATH = 'dist/astaria-weather.bundle.js';",
    "  const CFG_KEY = '__astaria_weather_cdn_cfg__';",
    "  const HOSTS = ['testingcf.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'cdn.jsdelivr.net'];",
    '  const st = (() => { try { return (window.top || window).localStorage; } catch (e) { return localStorage; } })();',
    '  let cfg = { enabled: true, repo: DEFAULT_REPO, targetVersion: DEFAULT_VER, filePath: FILE_PATH };',
    '  try {',
    '    const saved = st && st.getItem(CFG_KEY);',
    '    if (saved) cfg = Object.assign(cfg, JSON.parse(saved));',
    '  } catch (e) {}',
    '  const repo = cfg.repo || DEFAULT_REPO;',
    "  const rawVer = String(cfg.targetVersion || DEFAULT_VER).trim();",
    "  const cleanVer = rawVer.replace(/^v/i, '');",
    '  const dottedVer = /^\\d+\\.\\d+$/.test(cleanVer) ? (cleanVer + ".0") : "";',
    '  const verList = Array.from(new Set([cleanVer, dottedVer].filter(Boolean)));',
    "  const ref = /^(main|master)$/i.test(rawVer) ? rawVer : ('v' + cleanVer);",
    '  const basePaths = [cfg.filePath || FILE_PATH, "astaria-weather.bundle.js"];',
    '  const jsonPaths = [encodeURIComponent("阿斯塔利亚 · 世界天象预报.json")].concat(verList.flatMap(v => [',
    '    encodeURIComponent("阿斯塔利亚 · 世界天象预报 v" + v + ".json"),',
    '    encodeURIComponent("阿斯塔利亚 · 世界天象预报v" + v + ".json")',
    '  ]));',
    '  const refs = Array.from(new Set([ref].concat(verList.flatMap(v => ["v" + v, v])).concat(["main"])));',
    '  for (const r of refs) {',
    '    const paths = r === "main" ? basePaths.concat(jsonPaths) : basePaths;',
    '    for (const p of paths) {',
    '      for (const host of HOSTS) {',
    '        try {',
    '          const url = `https://${host}/gh/${repo}@${r}/${p}`;',
    '          const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });',
    '          if (!res.ok) continue;',
    '          let txt = await res.text();',
    '          if (txt && txt.trim().startsWith("{")) {',
    '            try { const parsed = JSON.parse(txt); if (parsed && typeof parsed.content === "string") txt = parsed.content; } catch (e) {}',
    '          }',
    '          if (!txt || txt.startsWith("<")) continue;',
    '          const blob = new Blob([txt], { type: "application/javascript;charset=utf-8" });',
    '          const modUrl = URL.createObjectURL(blob);',
    '          try { await import(modUrl); } catch (impErr) { (0, eval)(txt); } finally { URL.revokeObjectURL(modUrl); }',
    '          return;',
    '        } catch (e) { /* try next mirror */ }',
    '      }',
    '    }',
    '  }',
    "  console.error('[AstariaWeather-Loader] jsDelivr 拉取失败，请检查版本 Tag 或 dist/astaria-weather.bundle.js：', repo, ref);",
    '})();'
  ].join('\n');

  new Function('return async function(){' + loaderJs + '}');

  const loaderJson = {
    type: 'script',
    enabled: false,
    name: '阿斯塔利亚 · 世界天象预报 [云端热更加载器]',
    id: 'a7c3f8d2-9e14-4b65-a821-7f4e90c3b299',
    content: loaderJs,
    info: '极简云端加载器：已永久绑定官方 GitHub 仓库，改版本号即可通过 jsDelivr 自动拉取最新脚本',
    button: { enabled: true, buttons: [] },
    data: {},
    export_with: { data: true, button: true }
  };

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  const outLoaderPath = path.join(outputDir, '阿斯塔利亚 · 世界天象预报 [云端热更加载器].json');
  fs.writeFileSync(outLoaderPath, JSON.stringify(loaderJson, null, 2), 'utf8');
  console.log('Built:', outLoaderPath, '(' + Math.round(fs.statSync(outLoaderPath).size / 1024) + ' KB)');
  return outLoaderPath;
}

function buildVersionManifest(opts) {
  const outputDir = (opts && (opts.outputDir || opts.outDir)) || DIST;
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  const manifestPath = path.join(outputDir, 'version.json');
  const payload = {
    scriptVersion: SCRIPT_VERSION,
    worldbookVersion: WORLDBOOK_VERSION,
    minWorldbookVersion: MIN_WORLDBOOK_VERSION
  };
  fs.writeFileSync(manifestPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return manifestPath;
}

function build(opts) {
  const outputDir = (opts && (opts.outputDir || opts.outDir)) || DIST;
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  const player = buildEdition({ isDev: false, outputDir });
  const dev = buildEdition({ isDev: true, outputDir });
  const loader = buildCdnLoader({ outputDir });
  const manifest = buildVersionManifest({ outputDir });
  // The repository historically publishes the same release artifacts both
  // at its root and under dist/. Keep that release convention, but never mirror
  // when a caller supplies a temporary output directory for tests.
  if (path.resolve(outputDir) === path.resolve(DIST)) {
    [player.json, player.js, dev.json, dev.js, loader, manifest].forEach(file => {
      fs.copyFileSync(file, path.join(ROOT, path.basename(file)));
    });
  }
  return { player, dev, loader, manifest, outputDir };
}

module.exports = { build, buildEdition, buildCdnLoader, buildVersionManifest, stripCommonJs };

if (require.main === module) build();
