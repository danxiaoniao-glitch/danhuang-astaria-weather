const { resolveAstariaStorage } = require('./storageAdapter');
const { logTextFloatDebug, Z_LAYER } = require('./hostResolver');

const RELOAD_NOTICE_ID = '__aw_reload_notice__';
const CDN_BUNDLE_TIMEOUT_MS = 15000;
const CDN_MANIFEST_TIMEOUT_MS = 5000;

const AUTO_RELOAD_VER_KEY = '__astaria_weather_auto_reloaded_ver__';
const CDN_CFG_KEY = '__astaria_weather_cdn_cfg__';
const { SCRIPT_VERSION, readRemoteTagsCache, fetchRemoteVersionTags, evaluateUpdateState, compareSemVer, parseSemVer } = require('./versioning');
const DEFAULT_CDN_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';
const JSDELIVR_HOSTS = ['cdn.jsdelivr.net', 'testingcf.jsdelivr.net'];
const CDN_SCRIPT_REF_PATTERN = /^(\s*\/\/\s*@ref[ \t]+)([^\s*]+)/im;
const EXTENDED_JSDELIVR_HOSTS = ['testingcf.jsdelivr.net', 'fastly.jsdelivr.net', 'cdn.jsdelivr.net'];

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
  if (/^(main|master|latest)$/i.test(v)) return v.toLowerCase() === 'latest' ? 'main' : v.toLowerCase();
  return parseSemVer(v)?.tag || v;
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
  const mutable = /^(main|master|latest)$/i.test(ref);
  return JSDELIVR_HOSTS.map(domain => `https://${domain}/gh/${repo}@${ref}/${filePath}${mutable ? `?t=${Date.now()}` : ''}`);
}

function fetchAndRunCdnBundle(host, cfg, opts = {}) {
  const h = host || globalThis;
  const top = (() => { try { return h.top || h; } catch { return h; } })();
  if (switchingPromise || top.__astariaCdnSwitch) return Promise.resolve({ ok: false, reason: 'switch_in_progress', message: '热更正在进行' });
  const epoch = ++switchEpoch;
  switchingPromise = Promise.resolve().then(() => {
    if (opts.isDestroyed?.()) return { ok: false, reason: 'destroyed' };
    return runCdnBundleSwitch(h, top, cfg, opts);
  }).finally(() => {
    if (switchEpoch === epoch) {
      if (top.__astariaCdnSwitch === switchingPromise) delete top.__astariaCdnSwitch;
      switchingPromise = null;
    }
  });
  top.__astariaCdnSwitch = switchingPromise;
  return switchingPromise;
}

async function cdnFetchTextWithTimeout(fetcher, url, timeoutMs = CDN_BUNDLE_TIMEOUT_MS) {
  const ms = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.max(25, Math.round(timeoutMs)) : CDN_BUNDLE_TIMEOUT_MS;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const fetchOpts = { cache: 'no-store' };
  if (ctrl?.signal) fetchOpts.signal = ctrl.signal;
  else if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    fetchOpts.signal = AbortSignal.timeout(ms);
  }
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`CDN 请求超时 (${ms}ms)`);
      err.name = 'TimeoutError';
      try { ctrl?.abort(err); } catch (e) { /* ignore */ }
      reject(err);
    }, ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  try {
    return await Promise.race([
      (async () => {
        const res = await fetcher(url, fetchOpts);
        if (!res || !res.ok) return { ok: false, status: res?.status || 0, contentType: '', text: '' };
        const ct = (res.headers && typeof res.headers.get === 'function') ? String(res.headers.get('content-type') || '') : '';
        if (ct && !/^(application|text)\/(x-)?javascript|application\/json|text\/plain/i.test(ct)) {
          return { ok: false, status: res.status || 200, contentType: ct, badMime: true, text: '' };
        }
        const text = typeof res.text === 'function' ? await res.text() : '';
        return { ok: true, status: res.status || 200, contentType: ct, text };
      })(),
      timeoutPromise
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runCdnBundleSwitch(h, TOP, cfg, o) {
  const urls = buildJsdelivrUrls(cfg);
  if (!urls.length) return { ok: false, reason: 'invalid_repo', message: '未配置有效的 GitHub 仓库（格式：用户名/仓库名）' };

  const fetcher = o.fetcher || h.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (typeof fetcher !== 'function') return { ok: false, reason: 'no_fetch', message: '当前环境不支持 fetch 网络请求' };

  // Fixed releases may change mirror or filename, never to a mutable branch.
  const repo = normalizeCdnRepo((cfg && cfg.repo) || DEFAULT_CDN_REPO);
  const rawVer = String((cfg && cfg.targetVersion) || SCRIPT_VERSION).trim();
  const requestedRef = normalizeCdnRef(rawVer);
  const fixedVersion = parseSemVer(requestedRef);
  const mutable = /^(main|master)$/.test(requestedRef);
  const local = Boolean(readLocalCdnUrl(repo));
  const baseName = getDefaultBundleFile().replace(/^dist\//, '');
  const isDevEd = typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev';
  const edTag = isDevEd ? ' [开发版]' : '';
  const tryUrls = urls.slice();
  if (!o.fetcher && repo && !readLocalCdnUrl(repo)) {
    const altRefs = [...new Set([requestedRef, ...(mutable ? ['main'] : [])])];
    const altPaths = [getDefaultBundleFile(), baseName];
    altRefs.forEach(rf => {
      altPaths.forEach(fp => {
        EXTENDED_JSDELIVR_HOSTS.forEach(dom => {
          const u = `https://${dom}/gh/${repo}@${rf}/${fp}`;
          if (!tryUrls.includes(u)) tryUrls.push(u);
        });
      });
    });
    const jsonCandidates = mutable ? ['阿斯塔利亚 · 世界', '阿斯塔利亚 · 世界天象预报'].flatMap(name => [
      `${name}${edTag}.json`, `${name}.json`
    ]) : [];
    jsonCandidates.forEach(fname => {
      const encName = encodeURIComponent(fname);
      EXTENDED_JSDELIVR_HOSTS.forEach(dom => {
        const u = `https://${dom}/gh/${repo}@main/${encName}`;
        if (!tryUrls.includes(u)) tryUrls.push(u);
      });
    });
  }

  logTextFloatDebug('CDN fetch', { status: 'starting', repo, targetRef: normalizeCdnRef(rawVer), candidateCount: tryUrls.length });
  let lastErr = ''; let saw404 = false; let sawNetworkError = false;
  let fetchedCode = '';
  let fetchedFrom = '';
  let remoteVersion = null;
  let rejectedVersion = null;
  const currentVersion = String(o.currentVersion || SCRIPT_VERSION).replace(/^v/i, '');
  const bundleTimeoutMs = Number.isFinite(o.timeoutMs) && o.timeoutMs > 0 ? o.timeoutMs : CDN_BUNDLE_TIMEOUT_MS;
  for (const url of tryUrls) {
    try {
      const urlTimeoutMs = /\/version\.json(?:[?#]|$)/i.test(url)
        ? (Number.isFinite(o.manifestTimeoutMs) && o.manifestTimeoutMs > 0 ? o.manifestTimeoutMs : CDN_MANIFEST_TIMEOUT_MS)
        : bundleTimeoutMs;
      const fetched = await cdnFetchTextWithTimeout(fetcher, url, urlTimeoutMs);
      if (!fetched.ok) {
        if (fetched.badMime) {
          lastErr = `MIME 异常(${fetched.contentType})`;
          continue;
        }
        lastErr = `HTTP ${fetched.status || 'ERR'}`; saw404 ||= fetched.status === 404;
        continue;
      }
      let txt = fetched.text;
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
      const version = extractBundleHeaderVersion(txt);
      if (!local && fixedVersion && (!version || parseSemVer(version)?.tag !== fixedVersion.tag)) {
        rejectedVersion = { url, remoteVersion: version };
        lastErr = '脚本声明版本与固定版本不一致';
        continue;
      }
      fetchedCode = txt;
      fetchedFrom = url;
      remoteVersion = version;
      break;
    } catch (e) {
      lastErr = (e && e.message) ? e.message : '网络请求失败'; sawNetworkError = true;
    }
  }

  if (!fetchedCode) {
    logTextFloatDebug('CDN fetch', { status: 'failed', lastError: lastErr });
    if (rejectedVersion) return { ok: false, reason: 'ref_version_mismatch', requestedRef, ...rejectedVersion, message: lastErr };
    return { ok: false, reason: sawNetworkError ? 'networkError' : saw404 ? 'invalid_ref' : 'fetch_failed', requestedRef, invalidRef: saw404, message: `CDN 节点拉取失败（${lastErr || '请检查仓库名与版本标签'} · ${repo}@${normalizeCdnRef(rawVer)}）` };
  }

  const allowDowngrade = o.allowDowngrade === true;
  if (remoteVersion && compareSemver(remoteVersion, currentVersion) < 0 && !allowDowngrade) {
    return { ok: false, reason: 'stale_cache', remoteVersion, currentVersion, url: fetchedFrom, message: `拒绝低于当前版本的远端包（${remoteVersion} < ${currentVersion}）` };
  }
  if (o.isDestroyed?.()) return { ok: false, reason: 'destroyed' };
  const actualRef = local ? null : new URL(fetchedFrom).pathname.match(/@([^/]+)/)?.[1] || requestedRef;
  const previousGuard = TOP.__ASTARIA_CDN_BOOT_GUARD__;
  let activate = null;
  const stage = { register(version, commit) {
    if (activate || typeof commit !== 'function' || (remoteVersion && parseSemVer(version)?.tag !== parseSemVer(remoteVersion)?.tag)) {
      throw new Error('Replacement bundle activation/version handshake failed');
    }
    activate = commit;
  } };
  try {
    // Legacy bundles can call teardown as soon as they execute. Refuse those when replacing a live instance.
    const stagedBundle = /^\/\/ @astaria-activation staged-v1\s*$/m.test(fetchedCode.slice(0, 2048));
    if (!o.dryRunExecutor && !stagedBundle && typeof TOP.__astariaWeatherTeardown === 'function') {
      return { ok: false, reason: 'unstaged_bundle', requestedRef, actualRef, remoteVersion,
        message: '此版本不支持安全热切换；请在宿主重新加载该版本。' };
    }
    TOP.__ASTARIA_CDN_BOOT_GUARD__ = actualRef || requestedRef;
    TOP.__astariaCdnStage = stage;
    logTextFloatDebug('CDN execute', { status: 'starting', url: fetchedFrom, requestedRef, actualRef });
    if (o.dryRunExecutor) await o.dryRunExecutor(fetchedCode, fetchedFrom);
    else {
      const blob = new Blob([fetchedCode], { type: 'application/javascript;charset=utf-8' });
      const moduleUrl = URL.createObjectURL(blob);
      try {
        await import(moduleUrl);
      } catch (impErr) {
        // Fallback for WebViews whose CSP restricts blob: module imports
        logTextFloatDebug('CDN execute', { status: 'blob_import_failed_try_eval', error: impErr?.message });
        if (activate) throw impErr;
        (0, eval)(fetchedCode);
      } finally {
        try { URL.revokeObjectURL(moduleUrl); } catch (e) { /* ignore */ }
      }
    }
    if (!o.dryRunExecutor && stagedBundle && !activate) throw new Error('Replacement bundle did not register its activation');
    if (o.isDestroyed?.()) throw new Error('Update origin was destroyed before activation');
    o.closePanels?.();
    await activate?.();
    logTextFloatDebug('CDN execute', { status: 'remote_script_executed', url: fetchedFrom });
  } catch (e) {
    TOP.__ASTARIA_CDN_BOOT_GUARD__ = previousGuard;
    logTextFloatDebug('CDN execute', { status: 'failed', url: fetchedFrom, error: e?.message });
    return { ok: false, reason: 'exec_failed', requestedRef, actualRef, remoteVersion, message: `脚本执行失败：${(e && e.message) || '未知错误'}` };
  } finally {
    if (TOP.__astariaCdnStage === stage) delete TOP.__astariaCdnStage;
  }
  if (o.saveConfig) saveCdnConfig(h, { ...cfg, targetVersion: actualRef || requestedRef });

  let persisted = false;
  if (!readLocalCdnUrl(fetchedFrom)) {
    // The previous runtime was intentionally torn down; its lifecycle token cannot guard this write.
    const persistRes = await persistVersionToHostScriptTree(actualRef, {
      host: h, repo: cfg?.repo, filePath: cfg?.filePath, url: fetchedFrom, code: fetchedCode, requestedRef, remoteVersion
    });
    persisted = persistRes.ok;
    if (!persisted) try { getStorageSafe(h)?.setItem(SCRIPT_REF_KEY, actualRef); } catch {}
  }
  return { ok: true, requestedRef, actualRef, remoteVersion, url: fetchedFrom, persisted, message: `已热更载入 ${actualRef || requestedRef}（${new URL(fetchedFrom).host}）` };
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
      notice = doc.getElementById(RELOAD_NOTICE_ID) || doc.createElement('div');
      notice.id = RELOAD_NOTICE_ID;
      notice.style.cssText = [
        `position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:${Z_LAYER.RELOAD_NOTICE};`,
        'max-width:min(520px,calc(100vw - 24px));padding:9px 14px;border-radius:10px;',
        'display:flex;align-items:center;gap:8px;flex-wrap:wrap;',
        'border:1px solid var(--theme-card-border,rgba(145,114,70,0.58));',
        'background:var(--theme-card-bg,rgba(248,241,226,0.97));',
        'color:var(--theme-text-primary,#2b2015);text-shadow:none;',
        'font:12px/1.55 "Noto Serif SC","Noto Sans SC","Microsoft YaHei",serif;',
        'box-shadow:0 10px 28px rgba(0,0,0,0.34);backdrop-filter:blur(6px);'
      ].join('');
      if (!notice.parentElement) doc.body.appendChild(notice);
      notice._awDispose = cleanup;
    }
    notice.innerHTML = `<span style="flex:1;min-width:190px">✦ 《阿斯塔利亚世界 v${SCRIPT_VERSION}》（创作者：<b>蛋黄鸟派</b>）已启用，<b>${rem} 秒</b>后将自动刷新网页以确保世界书与天象完整载入…</span>` +
      '<button type="button" data-aw-rld="now" style="padding:3px 9px;border-radius:999px;cursor:pointer;font-size:11px;font-weight:700;border:1px solid var(--theme-primary-bg,#9a7438);background:var(--theme-primary-bg,#9a7438);color:var(--theme-primary-text,#fffaf0);text-shadow:none">立即刷新</button>' +
      '<button type="button" data-aw-rld="cancel" style="padding:3px 8px;border-radius:999px;cursor:pointer;font-size:11px;border:1px solid var(--theme-card-border,rgba(145,114,70,0.5));background:transparent;color:var(--theme-text-secondary,#5a4632);text-shadow:none">暂不刷新</button>';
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
    let remote = null;
    if (!isLoopback) {
      if (cachedRepo === repo && remoteReport) remote = remoteReport;
      else {
        const cached = readRemoteTagsCache(getStorageSafe(host), repo, Date.now());
        if (cached) remote = { ...cached, ok: true, source: 'cache', originSource: cached.source || 'github', fromCache: true };
      }
    }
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

const SCRIPT_REF_KEY = '__astaria_weather_script_ref__';
let switchingPromise = null;
let switchEpoch = 0;
function scanHostScript(rawHost) {
  const host = rawHost || (typeof globalThis !== 'undefined' ? globalThis : {});
  let scriptId = ''; try { scriptId = typeof host.getScriptId === 'function' ? String(host.getScriptId() || '') : ''; } catch {}
  if (!scriptId) { try { scriptId = String(host.getIframeName?.() || '').match(/TH-script--[^-]+--(.+)$/)?.[1] || ''; } catch {} }
  const scopes = ['global', 'character', 'preset'];
  const walk = (node, seen) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return null; seen.add(node);
    if (Array.isArray(node)) {
      for (const child of node) { const hit = walk(child, seen); if (hit) return hit; }
      return null;
    }
    const id = String(node.id ?? node.scriptId ?? node.name ?? '');
    const body = String(node.content ?? node.script ?? node.code ?? '');
    if (scriptId && id === scriptId) return { node, currentRef: body.match(CDN_SCRIPT_REF_PATTERN)?.[2] || extractBundleHeaderVersion(body) || null };
    for (const child of Array.isArray(node.scripts) ? node.scripts : []) { const hit = walk(child, seen); if (hit) return hit; }
    for (const child of Array.isArray(node.folders) ? node.folders : []) { const hit = walk(child, seen); if (hit) return hit; }
    return null;
  };
  for (const scope of scopes) { try {
    const trees = host.getScriptTrees?.({ type: scope });
    const hit = walk(trees, new Set());
    if (hit) return { scriptId, scope, currentRef: hit.currentRef, node: hit.node };
  } catch {} }
  return { scriptId, scope: null, currentRef: null, node: null };
}
function cleanStaleOverrideOnBoot(rawHost) {
  const host = rawHost || globalThis;
  const storage = getStorageSafe(host);
  try {
    const overrideRef = storage?.getItem(SCRIPT_REF_KEY);
    if (!overrideRef) return { cleaned: false, ref: null };
    const scan = scanHostScript(host);
    const stale = scan.currentRef
      ? normalizeCdnRef(scan.currentRef) === normalizeCdnRef(overrideRef) ||
        Boolean(parseSemVer(scan.currentRef) && parseSemVer(overrideRef) && compareSemver(scan.currentRef, overrideRef) >= 0)
      : !scan.node && Boolean(parseSemVer(overrideRef) && compareSemver(SCRIPT_VERSION, overrideRef) > 0);
    if (!stale) return { cleaned: false, ref: scan.currentRef || null };
    storage.removeItem(SCRIPT_REF_KEY);
    return { cleaned: true, ref: scan.currentRef || ('v' + SCRIPT_VERSION) };
  } catch { return { cleaned: false, ref: null }; }
}
function cleanPersistUrl(url) {
  return String(url || '').replace(/[?#].*$/, '')
    .replace(/^https?:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\//i, 'https://cdn.jsdelivr.net/gh/$1@$2/');
}
async function persistVersionToHostScriptTree(targetRef, opts = {}) {
  const host = opts.host || globalThis;
  let timer;
  try {
    if (opts.isDestroyed?.()) return { ok: false, reason: 'destroyed' };
    opts.closePanels?.();
    if (typeof host.updateScriptTreesWith !== 'function') return { ok: false, reason: 'update_api_missing' };
    const scan = scanHostScript(host);
    if (!scan.node) return { ok: false, reason: 'script_not_found' };
    const url = cleanPersistUrl(opts.url || `https://cdn.jsdelivr.net/gh/${normalizeCdnRepo(opts.repo || DEFAULT_CDN_REPO)}@${normalizeCdnRef(targetRef)}/${opts.filePath || getDefaultBundleFile()}`);
    let found = false;
    const replace = node => {
      if (Array.isArray(node)) return node.map(replace);
      if (!node || typeof node !== 'object') return node;
      if (String(node.id ?? node.scriptId ?? node.name ?? '') === scan.scriptId) {
        found = true;
        const field = ['content', 'script', 'code'].find(key => typeof node[key] === 'string') || 'content';
        const code = opts.code ?? node[field] ?? '';
        const content = CDN_SCRIPT_REF_PATTERN.test(code) ? code.replace(CDN_SCRIPT_REF_PATTERN, (_, prefix) => prefix + targetRef) : `// @ref ${targetRef}\n${code}`;
        return { ...node, [field]: content, url };
      }
      return { ...node, ...(Array.isArray(node.scripts) ? { scripts: node.scripts.map(replace) } : {}),
        ...(Array.isArray(node.folders) ? { folders: node.folders.map(replace) } : {}) };
    };
    await Promise.race([
      Promise.resolve(host.updateScriptTreesWith(replace, { type: scan.scope })),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 3500); })
    ]);
    if (!found) return { ok: false, reason: 'script_not_found' };
    try {
      const storage = getStorageSafe(host);
      storage?.removeItem(SCRIPT_REF_KEY);
      storage?.setItem('__astaria_weather_update_receipt__', JSON.stringify({ ref: targetRef, requestedRef: opts.requestedRef ?? targetRef, remoteVersion: opts.remoteVersion ?? null, url, at: Date.now() }));
    } catch { /* Script tree write succeeded even if local storage is blocked. */ }
    return { ok: true, ref: targetRef, url };
  } catch (error) { return { ok: false, reason: error?.message === 'timeout' ? 'timeout' : 'update_failed', error }; }
  finally { clearTimeout(timer); }
}
const compareSemver = compareSemVer;
function extractBundleHeaderVersion(code) {
  const head = String(code || '').slice(0, 2048);
  const raw = head.match(/^\/\/\s*@version[ \t]+(\S+)/im)?.[1] || head.match(/SCRIPT_VERSION\s*=\s*['"]([^'"]+)['"]/i)?.[1];
  return parseSemVer(raw)?.tag.slice(1) || null;
}
module.exports = { SCRIPT_VERSION, RELOAD_NOTICE_ID, createCdnVersionChecker, DEFAULT_CDN_REPO, SCRIPT_REF_KEY, getStorageSafe, readLocalCdnUrl, normalizeCdnRef, scheduleInitialAutoReload, loadCdnConfig, saveCdnConfig, buildJsdelivrUrls, fetchAndRunCdnBundle, cleanStaleOverrideOnBoot, persistVersionToHostScriptTree, compareSemver, extractBundleHeaderVersion };
