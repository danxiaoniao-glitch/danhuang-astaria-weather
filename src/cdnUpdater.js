const { resolveAstariaStorage } = require('./storageAdapter');
const { logTextFloatDebug } = require('./hostResolver');

const AUTO_RELOAD_VER_KEY = '__astaria_weather_auto_reloaded_ver__';
const CDN_CFG_KEY = '__astaria_weather_cdn_cfg__';
const { SCRIPT_VERSION, fetchRemoteVersionTags, evaluateUpdateState } = require('./versioning');
const DEFAULT_CDN_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';
const JSDELIVR_HOSTS = ['cdn.jsdelivr.net', 'testingcf.jsdelivr.net'];
const EXTENDED_JSDELIVR_HOSTS = ['testingcf.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'cdn.jsdelivr.net'];

function getStorageSafe(host) {
  return resolveAstariaStorage(host);
}

function getDefaultBundleFile() {
  return (typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev')
    ? 'dist/astaria-weather.dev.bundle.js'
    : 'dist/astaria-weather.bundle.js';
}

function readLocalCdnUrl(raw) {
  const text = String(raw || '').trim();
  if (!/^(?:http:\/\/)?(?:localhost|127\.0\.0\.1)(?=[:/?#]|$)/i.test(text)) return null;
  try {
    const url = new URL(/^http:\/\//i.test(text) ? text : `http://${text}`);
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.username || url.password) return null;
    return url;
  } catch { return null; }
}

function normalizeCdnRepo(raw) {
  const local = readLocalCdnUrl(raw);
  if (local) return local.href;
  let s = String(raw || '').trim()
    .replace(/^https?:\/\/(?:github\.com|raw\.githubusercontent\.com|cdn\.jsdelivr\.net\/gh|testingcf\.jsdelivr\.net\/gh|fastly\.jsdelivr\.net\/gh|gcore\.jsdelivr\.net\/gh)\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .split('@')[0]
    .split(/[?#]/)[0];
  const parts = s.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return parts[0] + '/' + parts[1].replace(/\.git$/i, '');
  }
  return s;
}

function normalizeCdnRef(ver) {
  const v = String(ver || '').trim();
  if (!v) return 'v' + SCRIPT_VERSION;
  if (/^(main|master|latest)$/i.test(v)) return v.toLowerCase() === 'latest' ? 'main' : v;
  return v.startsWith('v') ? v : ('v' + v);
}

function loadCdnConfig(host) {
  const def = {
    enabled: false,
    repo: (host && host.__ASTARIA_DEFAULT_CDN_REPO__) ? normalizeCdnRepo(host.__ASTARIA_DEFAULT_CDN_REPO__) : DEFAULT_CDN_REPO,
    targetVersion: SCRIPT_VERSION,
    filePath: getDefaultBundleFile()
  };
  try {
    const st = getStorageSafe(host);
    if (!st) return def;
    const raw = st.getItem(CDN_CFG_KEY);
    if (!raw) return def;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return def;
    return {
      enabled: Boolean(obj.enabled),
      repo: obj.customRepo ? (normalizeCdnRepo(obj.repo || def.repo) || DEFAULT_CDN_REPO) : DEFAULT_CDN_REPO,
      customRepo: Boolean(obj.customRepo),
      targetVersion: String(obj.targetVersion || def.targetVersion).trim() || def.targetVersion,
      filePath: String(obj.filePath || def.filePath).replace(/^\/+/, '') || def.filePath
    };
  } catch (e) {
    return def;
  }
}

function saveCdnConfig(host, patch) {
  const prev = loadCdnConfig(host);
  const next = Object.assign({}, prev, patch || {});
  next.repo = normalizeCdnRepo(next.repo || DEFAULT_CDN_REPO) || DEFAULT_CDN_REPO;
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'repo')) {
    next.customRepo = next.repo !== DEFAULT_CDN_REPO;
  } else {
    next.customRepo = Boolean(prev.customRepo && next.repo !== DEFAULT_CDN_REPO);
  }
  next.targetVersion = String(next.targetVersion || SCRIPT_VERSION).trim() || SCRIPT_VERSION;
  next.filePath = String(next.filePath || getDefaultBundleFile()).replace(/^\/+/, '');
  try {
    const st = getStorageSafe(host);
    if (st && typeof st.setItem === 'function') {
      st.setItem(CDN_CFG_KEY, JSON.stringify(next));
    }
  } catch (e) { /* ignore */ }
  return next;
}

function buildJsdelivrUrls(cfg) {
  const repo = normalizeCdnRepo((cfg && cfg.repo) || DEFAULT_CDN_REPO);
  const local = readLocalCdnUrl(repo);
  if (local) {
    if (local.pathname === '/') local.pathname = '/' + String(cfg?.filePath || 'astaria-weather.dev.bundle.js').replace(/^\/*(?:dist\/)?/, '');
    return [local.href];
  }
  if (!repo || !repo.includes('/')) return [];
  const ref = normalizeCdnRef(cfg && cfg.targetVersion);
  const filePath = String((cfg && cfg.filePath) || getDefaultBundleFile()).replace(/^\/+/, '');
  return JSDELIVR_HOSTS.map(domain => `https://${domain}/gh/${repo}@${ref}/${filePath}`);
}

async function fetchAndRunCdnBundle(host, cfg, opts) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const TOP = (() => { try { return h.top || h; } catch (e) { return h; } })();
  const o = opts || {};
  const urls = buildJsdelivrUrls(cfg);
  if (!urls.length) return { ok: false, reason: 'invalid_repo', message: '未配置有效的 GitHub 仓库（格式：用户名/仓库名）' };

  const fetcher = o.fetcher || h.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (typeof fetcher !== 'function') return { ok: false, reason: 'no_fetch', message: '当前环境不支持 fetch 网络请求' };

  // Build candidate URLs: primary Tag dist/*.bundle.js first, then main branch bundle / root JSON exports
  const repo = normalizeCdnRepo((cfg && cfg.repo) || DEFAULT_CDN_REPO);
  const rawVer = String((cfg && cfg.targetVersion) || SCRIPT_VERSION).trim();
  const cleanVer = rawVer.replace(/^v/i, '');
  const dottedVer = /^\d+\.\d+$/.test(cleanVer) ? (cleanVer + '.0') : '';
  const verVariants = Array.from(new Set([cleanVer, dottedVer].filter(Boolean)));
  const baseName = getDefaultBundleFile().replace(/^dist\//, '');
  const isDevEd = typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev';
  const edTag = isDevEd ? ' [开发版]' : '';
  const tryUrls = urls.slice();
  if (!o.fetcher && repo && !readLocalCdnUrl(repo)) {
    const altRefs = Array.from(new Set(
      [normalizeCdnRef(rawVer)]
        .concat(verVariants.flatMap(v => ['v' + v, v]))
        .concat(['main'])
        .filter(Boolean)
    ));
    const altPaths = [getDefaultBundleFile(), baseName];
    altRefs.forEach(rf => {
      altPaths.forEach(fp => {
        EXTENDED_JSDELIVR_HOSTS.forEach(dom => {
          const u = `https://${dom}/gh/${repo}@${rf}/${fp}`;
          if (!tryUrls.includes(u)) tryUrls.push(u);
        });
      });
    });
    if (cleanVer && !/^(main|master)$/i.test(cleanVer)) {
      const jsonCandidates = [
        `阿斯塔利亚 · 世界天象预报${edTag}.json`,
        '阿斯塔利亚 · 世界天象预报.json'
      ].concat(verVariants.flatMap(v => [
        `阿斯塔利亚 · 世界天象预报${edTag} v${v}.json`,
        `阿斯塔利亚 · 世界天象预报${edTag}v${v}.json`,
        `阿斯塔利亚 · 世界天象预报 v${v}.json`,
        `阿斯塔利亚 · 世界天象预报v${v}.json`
      ]));
      jsonCandidates.forEach(fname => {
        const encName = encodeURIComponent(fname);
        EXTENDED_JSDELIVR_HOSTS.forEach(dom => {
          const u = `https://${dom}/gh/${repo}@main/${encName}`;
          if (!tryUrls.includes(u)) tryUrls.push(u);
        });
      });
    }
  }

  logTextFloatDebug('CDN fetch', { status: 'starting', repo, targetRef: normalizeCdnRef(rawVer), candidateCount: tryUrls.length });
  let lastErr = '';
  let fetchedCode = '';
  let fetchedFrom = '';
  for (const url of tryUrls) {
    try {
      const fetchOpts = { cache: 'no-store' };
      if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        fetchOpts.signal = AbortSignal.timeout(10000);
      }
      const res = await fetcher(url, fetchOpts);
      if (!res || !res.ok) {
        lastErr = `HTTP ${(res && res.status) || 'ERR'}`;
        continue;
      }
      const ct = (res.headers && typeof res.headers.get === 'function') ? String(res.headers.get('content-type') || '') : '';
      if (ct && !/^(application|text)\/(x-)?javascript|application\/json|text\/plain/i.test(ct)) {
        lastErr = `MIME 异常(${ct})`;
        continue;
      }
      let txt = typeof res.text === 'function' ? await res.text() : '';
      if (txt && txt.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(txt);
          if (parsed && typeof parsed.content === 'string') txt = parsed.content;
        } catch (e) { /* keep raw */ }
      }
      if (!txt || txt.length < 80 || /^\s*</.test(txt)) {
        lastErr = '返回内容非有效 JS 脚本';
        continue;
      }
      fetchedCode = txt;
      fetchedFrom = url;
      break;
    } catch (e) {
      lastErr = (e && e.message) ? e.message : '网络请求失败';
    }
  }

  if (!fetchedCode) {
    logTextFloatDebug('CDN fetch', { status: 'failed', lastError: lastErr });
    return { ok: false, reason: 'fetch_failed', message: `CDN 节点拉取失败（${lastErr || '请检查仓库名与版本标签'} · ${repo}@${normalizeCdnRef(rawVer)}）` };
  }

  if (o.dryRunExecutor) {
    if (typeof TOP.__astariaWeatherTeardown === 'function') {
      try { TOP.__astariaWeatherTeardown(); } catch (e) { /* ignore */ }
    }
    TOP.__ASTARIA_CDN_BOOT_GUARD__ = normalizeCdnRef(cfg && cfg.targetVersion);
    await o.dryRunExecutor(fetchedCode, fetchedFrom);
    return { ok: true, url: fetchedFrom, message: `已热更加载 ${normalizeCdnRef(cfg && cfg.targetVersion)}（${fetchedFrom.split('/')[2]}）` };
  }

  try {
    TOP.__ASTARIA_CDN_BOOT_GUARD__ = normalizeCdnRef(cfg && cfg.targetVersion);
    if (typeof TOP.__astariaWeatherTeardown === 'function') {
      try { TOP.__astariaWeatherTeardown(); } catch (e) { /* ignore */ }
    }
    logTextFloatDebug('CDN execute', { status: 'starting', url: fetchedFrom, targetRef: TOP.__ASTARIA_CDN_BOOT_GUARD__ });
    const blob = new Blob([fetchedCode], { type: 'application/javascript;charset=utf-8' });
    const moduleUrl = URL.createObjectURL(blob);
    try {
      await import(moduleUrl);
    } catch (impErr) {
      // Fallback for WebViews whose CSP restricts blob: module imports
      logTextFloatDebug('CDN execute', { status: 'blob_import_failed_try_eval', error: impErr?.message });
      (0, eval)(fetchedCode);
    } finally {
      try { URL.revokeObjectURL(moduleUrl); } catch (e) { /* ignore */ }
    }
    logTextFloatDebug('CDN execute', { status: 'remote_script_executed', url: fetchedFrom });
    return { ok: true, url: fetchedFrom, message: `已从 jsDelivr 热更载入 ${normalizeCdnRef(cfg && cfg.targetVersion)}，无需重导脚本` };
  } catch (e) {
    TOP.__ASTARIA_CDN_BOOT_GUARD__ = '';
    logTextFloatDebug('CDN execute', { status: 'failed', url: fetchedFrom, error: e?.message });
    return { ok: false, reason: 'exec_failed', message: `脚本执行失败：${(e && e.message) || '未知错误'}` };
  }
}

function scheduleInitialAutoReload(host, opts) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const o = opts || {};
  let topW = h;
  try { if (h.top) topW = h.top; } catch (e) { topW = h; }
  const loc = (topW && topW.location) || h.location;
  if (!loc || typeof loc.reload !== 'function') {
    return { scheduled: false, reason: 'no_reload_api' };
  }
  const storage = resolveAstariaStorage(topW || h, true) || resolveAstariaStorage(h);
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    return { scheduled: false, reason: 'no_storage' };
  }
  const buildToken = (o.buildToken != null && String(o.buildToken))
    ? String(o.buildToken)
    : ((typeof ASTARIA_BUILD_TOKEN !== 'undefined' && ASTARIA_BUILD_TOKEN) ? String(ASTARIA_BUILD_TOKEN) : SCRIPT_VERSION);

  try {
    if (topW && topW.__ASTARIA_CDN_BOOT_GUARD__) {
      storage.setItem(AUTO_RELOAD_VER_KEY, buildToken);
      return { scheduled: false, reason: 'cdn_hot_update_in_place' };
    }
    const prevToken = storage.getItem(AUTO_RELOAD_VER_KEY);
    if (prevToken && String(prevToken).trim()) {
      if (prevToken !== buildToken) storage.setItem(AUTO_RELOAD_VER_KEY, buildToken);
      return { scheduled: false, reason: prevToken === buildToken ? 'already_reloaded' : 'in_place_upgrade' };
    }
  } catch (e) {
    return { scheduled: false, reason: 'storage_error' };
  }

  const totalSec = typeof o.seconds === 'number' && isFinite(o.seconds) ? Math.max(1, Math.round(o.seconds)) : 5;
  const stepMs = typeof o.stepMs === 'number' && isFinite(o.stepMs) ? Math.max(5, Math.round(o.stepMs)) : 1000;
  let rem = totalSec;
  let timer = null;
  let notice = null;

  const doc = (topW && topW.document) || h.document;
  const renderNotice = () => {
    if (!doc || !doc.body || typeof doc.createElement !== 'function') return;
    if (!notice) {
      notice = doc.getElementById('__aw_reload_notice__') || doc.createElement('div');
      notice.id = '__aw_reload_notice__';
      notice.style.cssText = [
        'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99995;',
        'max-width:min(520px,calc(100vw - 24px));padding:9px 14px;border-radius:10px;',
        'display:flex;align-items:center;gap:8px;flex-wrap:wrap;',
        'border:1px solid var(--theme-card-border,rgba(145,114,70,0.58));',
        'background:var(--theme-card-bg,rgba(248,241,226,0.97));',
        'color:var(--theme-text-primary,#2b2015);',
        'font:12px/1.55 "Noto Serif SC","Noto Sans SC","Microsoft YaHei",serif;',
        'box-shadow:0 10px 28px rgba(0,0,0,0.34);backdrop-filter:blur(6px);'
      ].join('');
      if (!notice.parentElement) doc.body.appendChild(notice);
    }
    notice.innerHTML = `<span style="flex:1;min-width:190px">✦ 《阿斯塔利亚 · 世界天象预报 v${SCRIPT_VERSION}》（创作者：<b>蛋黄鸟派</b>）已启用，<b>${rem} 秒</b>后将自动刷新网页以确保世界书与天象完整载入…</span>` +
      '<button type="button" data-aw-rld="now" style="padding:3px 9px;border-radius:999px;cursor:pointer;font-size:11px;font-weight:700;border:1px solid var(--theme-primary-bg,#8b3a2b);background:var(--theme-primary-bg,#8b3a2b);color:var(--theme-primary-text,#fffaf0)">立即刷新</button>' +
      '<button type="button" data-aw-rld="cancel" style="padding:3px 8px;border-radius:999px;cursor:pointer;font-size:11px;border:1px solid var(--theme-card-border,rgba(145,114,70,0.5));background:transparent;color:var(--theme-text-secondary,#5a4632)">暂不刷新</button>';
    const nowBtn = notice.querySelector ? notice.querySelector('[data-aw-rld="now"]') : null;
    if (nowBtn) nowBtn.onclick = () => doReload();
    const cancelBtn = notice.querySelector ? notice.querySelector('[data-aw-rld="cancel"]') : null;
    if (cancelBtn) cancelBtn.onclick = () => cancel();
  };

  const cleanup = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (notice && typeof notice.remove === 'function') notice.remove();
    notice = null;
  };

  const markDone = () => {
    try { storage.setItem(AUTO_RELOAD_VER_KEY, buildToken); } catch (e) { /* ignore */ }
    try { if (topW && topW !== h) topW.__awStoppedInSameTab = false; } catch (e) { /* ignore */ }
  };

  const doReload = () => {
    cleanup();
    markDone();
    try { loc.reload(); } catch (e) { /* ignore */ }
  };

  const cancel = () => {
    cleanup();
    markDone();
  };

  const tick = () => {
    rem -= 1;
    if (rem <= 0) {
      doReload();
      return;
    }
    renderNotice();
    timer = setTimeout(tick, stepMs);
  };

  renderNotice();
  timer = setTimeout(tick, stepMs);
  return { scheduled: true, seconds: totalSec, cancel, doReload };
}

function createCdnVersionChecker(host, getWorldbookReport, onUpdate, fetcher) {
  let pending;
  let cachedRepo;
  let remoteReport;

  function getVersionState() {
    const cfg = loadCdnConfig(host);
    const repo = cfg.repo || DEFAULT_CDN_REPO;
    const isLoopback = Boolean(readLocalCdnUrl(repo));
    const remote = !isLoopback && cachedRepo === repo ? remoteReport : null;
    const state = evaluateUpdateState({ wbReport: getWorldbookReport(), remoteReport: remote });
    return { ...state, localVersion: SCRIPT_VERSION, targetVersion: cfg.targetVersion, isLoopback,
      sameVersion: normalizeCdnRef(cfg.targetVersion) === normalizeCdnRef(SCRIPT_VERSION),
      updateAvailable: state.remoteOk ? state.hasFrontendUpdate : null };
  }

  function checkVersionUpdates(force) {
    const repo = loadCdnConfig(host).repo || DEFAULT_CDN_REPO;
    if (readLocalCdnUrl(repo) || typeof fetcher !== 'function') return Promise.resolve(getVersionState());
    if (!force && pending?.repo === repo) return pending.promise;
    const request = { repo };
    pending = request;
    request.promise = fetchRemoteVersionTags({ repo, force: Boolean(force), storage: getStorageSafe(host), fetcher })
      .then(report => {
        if (pending === request) {
          cachedRepo = repo;
          remoteReport = report;
          onUpdate();
        }
        return getVersionState();
      }).finally(() => { if (pending === request) pending = null; });
    return request.promise;
  }
  return { getVersionState, checkVersionUpdates };
}

module.exports = { SCRIPT_VERSION, createCdnVersionChecker, DEFAULT_CDN_REPO, getStorageSafe, readLocalCdnUrl, normalizeCdnRef, scheduleInitialAutoReload, loadCdnConfig, saveCdnConfig, buildJsdelivrUrls, fetchAndRunCdnBundle };
