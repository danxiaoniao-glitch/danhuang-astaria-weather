const { createEnvironmentExtensionRegistry, projectPhysicalTempC } = require('./envKernel');
const { createDomainRegistry, domainFrozenDto } = require('./domainRegistry');
const { createPoolCodexService } = require('./poolCodexService');
const { createInjectionRegistry } = require('./injectionRegistry');
const { createTurnCoordinator, createAstariaApi } = require('./turnCoordinator');
// Main TavernHelper Orchestrator for Astaria World Weather & Celestial Forecast

const { scanActiveWorldbooks, parseLoreEntries, findBracketedLoreTerms, parseBracketPair } = require('./loreScanner');
const { parseCreatureEntries, evaluateCreature } = require('./creatures');
const { CREATURE_POOL_MODES, computeCreaturePool, buildCreaturePrompt, buildCreatureDirectory, hasCreatureApproachIntent } = require('./creaturePool');
const { CREATURE_JOURNAL_KEY, loadCreatureJournal, replayCreatureJournal, creatureLitKeys } = require('./creatureJournal');
const { hashStr } = require('./poolKernel');
const { createChatVarVault, createUiLayoutVault, createSharedPrefsStore, resolveAstariaStorage } = require('./storageAdapter');
const { findMapInHost } = require('./ui/host/docBridge');
const { computeWorldWeather, computeRegionSubRegions, evaluateEntryRadar, extractChasedPhenomena } = require('./engine');
const {
  saveWeatherToChat, readWeatherHistory, loadCodex, recordCodexFromSnapshot,
  loadMemoBook, ackMemoTurn, buildTurnKey, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker,
  tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync, listMemoVaultSnapshots,
  saveMemoVaultSnapshot, setMemoShare, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, importMemoDiaryText, exportMemoDiaryText,
  loadChasePins, toggleChasePin, loadBlacklist, saveBlacklist, toggleBlacklist, clearBlacklist,
  loadMutedPool, saveMutedPool, toggleMutedPool, clearMutedPool, loadPoolPolicy, savePoolPolicy,
  loadMemoShare, clearMemoShare, loadRealismMode, saveRealismMode,
  loadWeatherBracket, saveWeatherBracket, loadContinentBrief, saveContinentBrief,
  loadSubRegionBrief, saveSubRegionBrief, loadPureChassisMode, savePureChassisMode,
  getRealismTokenStats, estimateTextTokens, extractNarrativeBodyForCodex, VAR_MAGE_BIAS
} = require('./bridge');
const { createWeatherAuthoringFacade } = require('./devEditor');
const { createTextFloatController } = require('./textFloat');
const { createMemoBookController } = require('./memoBook');
const { createMapUiController } = require('./ui');
const { evaluatePhenology, createPhenologyExtensions } = require('./phenology');

const SEED_KEY = 'astaria_weather_seed';
const CREATURE_ENABLED_KEY = '__astaria_creature_enabled__';
const CREATURE_MODES_KEY = '__astaria_creature_pool_modes__';
const CREATURE_MUTED_KEY = '__astaria_creature_muted__';
const ETERNAL_MODE_KEY = 'astaria_weather_eternal_mode';
const AUTO_RELOAD_VER_KEY = '__astaria_weather_auto_reloaded_ver__';
const CDN_CFG_KEY = '__astaria_weather_cdn_cfg__';
const SCRIPT_VERSION = '1.5.5';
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
  const storage = (topW && topW.localStorage) || h.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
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

const HOST_API_FUNCTIONS = new Set([
  'getVariables', 'insertOrAssignVariables', 'replaceVariables', 'getMessageVar', 'getWorldbook',
  'getCharWorldbookNames', 'getChatWorldbookName', 'getGlobalWorldbookNames',
  'createOrReplaceWorldbook', 'rebindGlobalWorldbooks', 'getChatMessages', 'getLastMessageId', 'eventOn'
]);
const HOST_API_OBJECTS = new Set(['tavern_events', 'SillyTavern', 'TavernHelper']);

function readHostProp(owner, key) {
  try { return owner?.[key]; } catch (e) { return undefined; }
}

function getHostTop(rawHost) {
  const localWindow = typeof window === 'undefined' ? rawHost : window;
  const top = readHostProp(rawHost, 'top') || readHostProp(localWindow, 'top') || localWindow;
  if (top && top !== rawHost) {
    try {
      // Reading WindowProxy.top can succeed even when accessing the parent is forbidden.
      void top.document;
      return top;
    } catch (e) { /* Keep lifecycle state on the accessible host. */ }
  }
  return rawHost;
}

function logTextFloatDebug(stage, details) {
  try { console.log('[AstariaWeather][TF-DBG]', stage, details); } catch (e) { /* Diagnostics only. */ }
}

function createResolvedHost(rawHost, topWin = getHostTop(rawHost)) {
  function resolveApi(key) {
    const isFunction = HOST_API_FUNCTIONS.has(key);
    const scopes = topWin === rawHost ? [[rawHost, 'rawHost']] : [[rawHost, 'rawHost'], [topWin, 'top']];
    for (const [scope, source] of scopes) {
      const direct = readHostProp(scope, key);
      if (isFunction ? typeof direct === 'function' : direct != null) {
        return { value: direct, owner: scope, source };
      }
      const helper = readHostProp(scope, 'TavernHelper');
      const nested = readHostProp(helper, key);
      if (isFunction ? typeof nested === 'function' : nested != null) {
        return { value: nested, owner: helper, source: `${source}.TavernHelper` };
      }
    }
    return { source: 'missing' };
  }

  const apiHost = new Proxy({}, {
    get(_target, key) {
      if (HOST_API_FUNCTIONS.has(key) || HOST_API_OBJECTS.has(key)) {
        const { value, owner } = resolveApi(key);
        return HOST_API_FUNCTIONS.has(key) && typeof value === 'function' ? value.bind(owner) : value;
      }
      if (key === 'top') return topWin;
      const value = readHostProp(rawHost, key);
      if (value !== undefined || rawHost === topWin || (typeof key === 'string' && key.startsWith('__aw'))) {
        return typeof value === 'function' ? value.bind(rawHost) : value;
      }
      const fallback = readHostProp(topWin, key);
      return typeof fallback === 'function' ? fallback.bind(topWin) : fallback;
    },
    set(_target, key, value) {
      return Reflect.set(rawHost, key, value);
    }
  });
  return {
    apiHost,
    getApiSources: () => Object.fromEntries(
      [...HOST_API_FUNCTIONS, ...HOST_API_OBJECTS].map(key => [key, resolveApi(key).source])
    )
  };
}

function bootAstariaWeather(host) {
  const rawHost = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const TOP = getHostTop(rawHost);
  const { apiHost, getApiSources } = createResolvedHost(rawHost, TOP);
  const layout = createUiLayoutVault(resolveAstariaStorage(apiHost, true));
  const backendStorage = createUiLayoutVault(resolveAstariaStorage(apiHost));
  const storageHost = new Proxy(apiHost, {
    get(target, key) {
      if (key === 'localStorage') return layout;
      if (key === 'getAstariaBackendStorage') return () => backendStorage;
      return target[key];
    }
  });
  const chatVars = createChatVarVault(storageHost);
  const h = chatVars.host;
  const environmentExtensions = createEnvironmentExtensionRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  const domains = createDomainRegistry();
  domains.registerDomain({ id: 'weather', label: '气象', version: 1,
    worldbook: { parseEntries: parseLoreEntries, includeDisabled: true },
    evaluate: ({ envView }) => ({ environment: envView }) });
  domains.registerDomain({ id: 'creature', label: '生物', version: 1, consumes: ['weather'], skipSamplingInPureChassis: true,
    worldbook: { parseEntries: parseCreatureEntries, includeDisabled: true },
    evaluate: ({ turnCtx, history, internal }) => prepareCreatureForFloor(internal.snapshot, turnCtx.msgId, history, internal.vars, turnCtx.allowCollect),
    evaluateSilent: ({ turnCtx, internal }) => {
      const events = loadCreatureJournal(internal.vars, turnCtx.msgId ?? -1);
      const journal = replayCreatureJournal(events, STATE.creature.entries);
      Object.assign(STATE.creature, journal, { promptText: '' });
      return { enabled: true, events, unlocked: journal.unlocked };
    } });
  domains.registerDomain({ id: 'phenology', label: '物候', version: 1, consumes: ['weather', 'creature'],
    evaluate: ({ upstream, history, internal }) => evaluatePhenology(upstream.creature?.pickedId
      ? { ...internal.snapshot, creaturePicked: [upstream.creature.pickedId] } : internal.snapshot, history, phenologyExtensions) });
  const pools = createPoolCodexService(domains, backendStorage);
  const injection = createInjectionRegistry();
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const executionWindow = typeof window === 'undefined' ? rawHost : window;
  const executionTop = readHostProp(executionWindow, 'top');
  logTextFloatDebug('bootAstariaWeather', {
    href: readHostProp(readHostProp(executionWindow, 'location'), 'href') ?? null,
    isTopWindow: executionWindow === executionTop,
    scriptVersion: SCRIPT_VERSION,
    buildToken: typeof ASTARIA_BUILD_TOKEN === 'undefined' ? null : ASTARIA_BUILD_TOKEN,
    apiSources: getApiSources()
  });
  TOP.__astariaBootWithHost = bootAstariaWeather;
  const instanceToken = {};

  if (typeof TOP.__astariaWeatherTeardown === 'function') {
    try { TOP.__astariaWeatherTeardown(); } catch (e) { /* ignore */ }
  }
  TOP.__astariaActiveToken = instanceToken;

  function readCreaturePreference(key, fallback) {
    try { return JSON.parse(getStorageSafe(h)?.getItem(key) || 'null') ?? fallback; }
    catch (e) { return fallback; }
  }

  function writeCreaturePreference(key, value) {
    try { getStorageSafe(h)?.setItem(key, JSON.stringify(value)); } catch (e) { /* Session state stays active. */ }
  }

  const prefsStore = createSharedPrefsStore(layout, {
    modCreature: {
      read: () => readCreaturePreference(CREATURE_ENABLED_KEY, false) === true,
      write: value => writeCreaturePreference(CREATURE_ENABLED_KEY, value === true)
    },
    pureChassisMode: { read: () => loadPureChassisMode(h), write: value => savePureChassisMode(h, value) },
    realismMode: { read: () => loadRealismMode(h), write: value => saveRealismMode(h, value) },
    weatherBracket: { read: () => loadWeatherBracket(h), write: value => saveWeatherBracket(h, value) },
    continentBrief: { read: () => loadContinentBrief(h), write: value => saveContinentBrief(h, value) },
    subRegionBrief: { read: () => loadSubRegionBrief(h), write: value => saveSubRegionBrief(h, value) }
  });
  const getThemeDoc = () => findMapInHost(h)?.doc || null;
  const textFloatDocFound = () => Boolean(STATE.textFloatCtrl?.getDebugReport?.()?.style);

  const STATE = {
    catalog: parseLoreEntries([]),
    creature: {
      enabled: prefsStore.get('modCreature'),
      poolModes: readCreaturePreference(CREATURE_MODES_KEY, {}),
      mutedIds: readCreaturePreference(CREATURE_MUTED_KEY, []),
      entries: [], rows: [], unlocked: {}, fragmentLights: {}, fragmentMode: 'peek', playerTierOverride: null, promptText: ''
    },
    lastScanAt: 0,
    lastSnapshot: null,
    phenology: null,
    uiCtrl: null,
    textFloatCtrl: null,
    memoBookCtrl: null,
    booted: false,
    lastSlotKey: '',
    creatureFloorStamp: null,
    ackedPurpleTurnKey: '',
    pendingPurpleGlow: false,
    busy: false,
    queuedSync: null
  };
  const legacyMap = makeLegacyMapOptions();
  const resync = () => syncLatest(false, { skipCodex: true });
  const varsNow = () => h.getVariables?.({ type: 'chat' }) || {};
  const policyFor = id => id === 'creature' ? {
    enabled: STATE.creature.enabled, modes: STATE.creature.poolModes, mutedIds: STATE.creature.mutedIds, global: loadPoolPolicy(h)
  } : id === 'weather' ? {
    enabled: true, modes: Object.fromEntries([
      ...loadChasePins(h).items.map(row => [row.name, 'up']), ...loadBlacklist(h).map(name => [name, 'down'])
    ]), mutedIds: loadMutedPool(h), global: loadPoolPolicy(h)
  } : pools.getPoolPolicy(id);
  const memoOperations = { loadMemoBook, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker,
    tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync, listMemoVaultSnapshots,
    saveMemoVaultSnapshot, loadMemoShare, setMemoShare, clearMemoShare, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, importMemoDiaryText };
  const memoApi = Object.freeze({ exportMemoDiaryText, ...Object.fromEntries(Object.entries(memoOperations).map(([name, fn]) => [name, (...args) => {
    const result = fn(h, ...args);
    if (!/^(load|list)/.test(name)) publishApi(['memo', 'codex']);
    return domainFrozenDto(result);
  }])) });
  const { api: astariaApi, publish: publishApi } = createAstariaApi({
    version: SCRIPT_VERSION, buildToken: typeof ASTARIA_BUILD_TOKEN === 'undefined' ? null : ASTARIA_BUILD_TOKEN,
    namespaces: {
      store: {
        getSnapshot: () => STATE.lastSnapshot,
        getFloorSnapshot: id => readWeatherHistory(varsNow()).find(row => Number(row.msgId) === Number(id))?.snapshot || null,
        getPrefs: prefsStore.snapshot,
        async patchPrefs(partial) {
          prefsStore.patch(partial);
          STATE.creature.enabled = prefsStore.get('modCreature');
          STATE.textFloatCtrl?.refresh();
          await resync();
          return prefsStore.snapshot();
        }
      },
      domains: {
        register(spec) {
          if (['weather', 'creature', 'phenology'].includes(spec?.id)) throw new Error('Built-in domain ID');
          domains.registerDomain(spec);
        },
        unregister: id => !['weather', 'creature', 'phenology'].includes(id) && domains.unregister(id),
        list: () => domains.list().map(row => ({ ...row, enabled: policyFor(row.id).enabled })),
        getCatalog: domains.getCatalog,
        getEvaluatedState: id => id === 'creature' ? STATE.creature : domains.getEvaluatedState(id),
        refreshCatalogs: force => syncLatest(Boolean(force))
      },
      pool: {
        isDomainEnabled: id => policyFor(id).enabled,
        async setDomainEnabled(id, enabled) {
          if (id === 'creature') return legacyMap.setCreatureEnabled(enabled);
          if (id === 'weather' || id === 'phenology') throw new Error('Core domain is always enabled');
          pools.patchPolicy(id, { enabled: Boolean(enabled) });
          await resync();
        },
        getItemPolicy(id, itemId) {
          const policy = policyFor(id);
          return { mode: policy.modes[itemId] || 'normal', muted: policy.mutedIds.includes(itemId) };
        },
        async setItemMode(id, itemId, mode) {
          if (!CREATURE_POOL_MODES.has(mode)) throw new TypeError('Invalid pool mode');
          if (id === 'creature') return legacyMap.setCreaturePoolMode(itemId, mode);
          if (id === 'weather') {
            const pins = loadChasePins(h).items.filter(row => row.name === itemId);
            if (mode !== 'up') for (const pin of pins) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
            if (mode === 'up' && !pins.length) toggleChasePin(h, itemId, '__all__', getLatestMessageId());
            saveBlacklist(h, [...loadBlacklist(h).filter(name => name !== itemId), ...(mode === 'down' ? [itemId] : [])]);
          } else pools.patchPolicy(id, { modes: { ...policyFor(id).modes, [itemId]: mode } });
          await resync();
        },
        async toggleItemMuted(id, itemId) {
          if (id === 'weather') return (await legacyMap.toggleMutedPool(itemId))?.muted;
          if (id === 'creature') {
            await legacyMap.toggleCreatureMuted(itemId);
            return STATE.creature.mutedIds.includes(itemId);
          }
          const muted = new Set(policyFor(id).mutedIds);
          if (!muted.delete(itemId)) muted.add(itemId);
          pools.patchPolicy(id, { mutedIds: [...muted] });
          await resync();
          return muted.has(itemId);
        },
        getGlobalPolicy: id => policyFor(id).global,
        async setGlobalPolicy(id, patch) {
          if (id === 'weather' || id === 'creature') return legacyMap.setPoolPolicy(patch);
          pools.patchPolicy(id, { global: { ...policyFor(id).global, ...patch } });
          await resync();
        },
        async resetDomainPolicy(id) {
          if (id === 'weather') {
            clearBlacklist(h);
            clearMutedPool(h);
            for (const pin of loadChasePins(h).items) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
          } else if (id === 'creature') {
            STATE.creature.poolModes = {};
            STATE.creature.mutedIds = [];
            writeCreaturePreference(CREATURE_MODES_KEY, {});
            writeCreaturePreference(CREATURE_MUTED_KEY, []);
          } else pools.patchPolicy(id, { modes: {}, mutedIds: [], global: {} });
          await resync();
        },
        getDomainSummary: id => ({ enabled: policyFor(id).enabled,
          ...(id === 'creature' ? STATE.creature.poolSummary : domains.getEvaluatedState(id)?.summary) })
      },
      codex: {
        getDomainCodex: id => id === 'weather' ? loadCodex(h) : id === 'creature' ? {
          unlocked: STATE.creature.unlocked, fragmentLights: STATE.creature.fragmentLights, fragmentMode: STATE.creature.fragmentMode
        } : pools.replay(id, pools.readJournal(id, varsNow(), journalFloor())),
        async dispatchJournalAction(id, action) {
          if (id === 'creature') {
            const handlers = {
              toggleFragment: () => legacyMap.toggleCreatureFragment(action.id, action.key),
              setFragmentMode: () => legacyMap.setCreatureFragmentMode(action.value),
              batchFeed: () => legacyMap.batchFeedCreatures(action.ids),
              resetEntry: () => legacyMap.resetCreatureFragments(action.id),
              resetAll: () => legacyMap.resetCreatureFragments(),
              setPlayerTier: () => legacyMap.setCreaturePlayerTier(action.value)
            };
            if (Object.hasOwn(handlers, action.op)) return handlers[action.op]();
          } else if (domains.getDescriptor(id)?.persistence?.storageMode === 'namespaced' && journalFloor() >= 0) {
            chatVars.run(() => h.insertOrAssignVariables(pools.stageEvents(id, varsNow(), [action], journalFloor()).patch, { type: 'chat' }));
            return resync();
          }
          throw new TypeError('Unsupported journal action');
        },
        memo: memoApi
      },
      environment: {
        getCurrentView: () => STATE.lastSnapshot?.environment || null,
        getRegionDetailView(regionId, subRegionId) {
          const row = STATE.lastSnapshot?.regions?.[regionId];
          return row ? { ...row, subRegion: row.subRegions?.find(sub => sub.id === subRegionId) || null } : null;
        },
        evaluateItemNDim(id, itemId, opts = {}) {
          const snapshot = STATE.lastSnapshot;
          if (!snapshot) return null;
          const currentRegion = snapshot.regions[opts.regionId] || snapshot.currentRegion;
          const currentSubRegion = currentRegion.subRegions?.find(row => row.id === opts.subRegionId);
          if (id === 'weather') return evaluateEntryRadar(STATE.catalog.byName[itemId], { ...snapshot, currentRegion });
          if (id === 'creature') {
            const entry = STATE.creature.entries.find(row => row.codexId === itemId);
            const useOverride = opts.regionId || opts.subRegionId;
            return entry ? evaluateCreature(entry, useOverride ? { ...snapshot, environment: null,
              currentRegion: { ...currentRegion, environment: null }, currentSubRegion,
              location: { regionId: currentRegion.id }, subRegionId: currentSubRegion?.id } : snapshot) : null;
          }
          const entry = domains.getCatalog(id)?.byId?.[itemId];
          return entry ? domains.getDescriptor(id).evaluateItemNDim?.(entry, snapshot.environment, domains.getEvaluatedState(id)) || null : null;
        },
        projectPhysicalTempC: snapshot => projectPhysicalTempC(snapshot || STATE.lastSnapshot || {}),
        getMageBias, adjustMageBias: legacyMap.setMageBias, getEternalOverride, setEternalOverride: legacyMap.setEternalOverride,
        registerCirculationProvider: environmentExtensions.registerCirculationProvider, registerDimension: environmentExtensions.registerDimension,
        registerPhenologyPrototype: phenologyExtensions.registerPhenologyPrototype, registerPhenologyPulseRule: phenologyExtensions.registerPhenologyPulseRule
      },
      injection: { registerSlot: injection.registerSlot, getTokenBreakdown: () => ({ ...legacyMap.getTokenStats(), ...injection.getTokenBreakdown() }) },
      authoring: createWeatherAuthoringFacade(h, () => syncLatest(true)),
      cdn: { getConfig: legacyMap.getCdnConfig, applyUpdate: legacyMap.applyCdnUpdate, disable: legacyMap.disableCdnUpdate }
    }
  });
  STATE.api = astariaApi;
  TOP.AstariaWeather = { ...TOP.AstariaWeather, api: astariaApi };
  rawHost.AstariaWeather = TOP.AstariaWeather;
  const unsubscribePrefs = prefsStore.subscribe(() => publishApi(['prefs']));
  let worldbookReport = null;
  let lastWorldbookLog = '';
  let cdnReport = null;
  let textFloatStartStatus = 'pending';
  let firstInvalidFloor = null;
  let clearShareOnSync = false;
  let chatRevision = 0;
  publishDiagnostics();

  function reportWorldbooks(report) {
    worldbookReport = report;
    const signature = JSON.stringify(report);
    if (signature === lastWorldbookLog) return;
    lastWorldbookLog = signature;
    logTextFloatDebug('scanActiveWorldbooks', report);
  }

  function reportCdn(report) {
    cdnReport = report;
    logTextFloatDebug('CDN', report);
  }

  TOP.__astariaWeatherTeardown = () => {
    unsubscribePrefs();
    if (TOP.AstariaWeather?.api === astariaApi) delete TOP.AstariaWeather.api;
    if (TOP.__astariaActiveToken === instanceToken) TOP.__astariaActiveToken = null;
    try {
      if (STATE.uiCtrl && typeof STATE.uiCtrl.destroy === 'function') STATE.uiCtrl.destroy();
      if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.destroy === 'function') STATE.textFloatCtrl.destroy();
      if (STATE.memoBookCtrl && typeof STATE.memoBookCtrl.destroy === 'function') STATE.memoBookCtrl.destroy();
    } catch (e) { /* ignore */ }
  };

  function log(...a) {
    try { console.log('%c[AstariaWeather]', 'color:#d97706;font-weight:bold', ...a); } catch (e) { /* ignore */ }
  }

  function getLatestMessageId() {
    try {
      if (typeof h.getLastMessageId === 'function') {
        const id = h.getLastMessageId();
        if (id != null && isFinite(Number(id))) return Number(id);
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof h.SillyTavern !== 'undefined' && Array.isArray(h.SillyTavern.chat) && h.SillyTavern.chat.length) {
        return h.SillyTavern.chat.length - 1;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function readStatData(msgId) {
    const idsToTry = msgId != null ? [msgId] : ['latest', -1, -2];
    for (const mid of idsToTry) {
      try {
        if (typeof h.getVariables === 'function') {
          const mv = h.getVariables({ type: 'message', message_id: mid }) || {};
          const root = mv.stat_data ? mv : (mv.variables || mv);
          if (root && root.stat_data) return root.stat_data;
        }
      } catch (e) { /* ignore */ }
    }
    try {
      if (typeof h.getMessageVar === 'function') {
        const sd = h.getMessageVar('stat_data');
        if (sd && typeof sd === 'object') return sd;
      }
    } catch (e) { /* ignore */ }
    return {};
  }

  function getOrCreateSeed() {
    try {
      if (typeof h.getVariables === 'function') {
        const cv = h.getVariables({ type: 'chat' }) || {};
        if (cv[SEED_KEY]) return String(cv[SEED_KEY]);
        const fresh = 'ast-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        if (typeof h.insertOrAssignVariables === 'function') {
          h.insertOrAssignVariables({ [SEED_KEY]: fresh }, { type: 'chat' });
        }
        return fresh;
      }
    } catch (e) { /* ignore */ }
    return 'astaria-default';
  }

  function getEternalOverride() {
    try {
      if (typeof h.getVariables === 'function') {
        const cv = h.getVariables({ type: 'chat' }) || {};
        const v = cv[ETERNAL_MODE_KEY];
        if (v === 'on' || v === 'off' || v === 'auto') return v;
      }
    } catch (e) { /* ignore */ }
    return 'auto';
  }

  function setEternalOverride(mode) {
    const next = (mode === 'on' || mode === 'off') ? mode : 'auto';
    try {
      if (typeof h.insertOrAssignVariables === 'function') {
        h.insertOrAssignVariables({ [ETERNAL_MODE_KEY]: next }, { type: 'chat' });
      }
    } catch (e) { /* ignore */ }
    return next;
  }

  function getMageBias() {
    try {
      if (typeof h.getVariables === 'function') {
        const cv = h.getVariables({ type: 'chat' }) || {};
        const b = cv[VAR_MAGE_BIAS];
        if (b && typeof b === 'object') {
          return {
            temp: Math.max(-35, Math.min(35, Number(b.temp) || 0)),
            moist: Math.max(-35, Math.min(35, Number(b.moist) || 0)),
            magic: Math.max(-35, Math.min(35, Number(b.magic) || 0))
          };
        }
      }
    } catch (e) { /* ignore */ }
    return { temp: 0, moist: 0, magic: 0 };
  }

  function setMageBias(nextBias) {
    const clean = {
      temp: Math.max(-35, Math.min(35, Math.round(Number(nextBias && nextBias.temp) || 0))),
      moist: Math.max(-35, Math.min(35, Math.round(Number(nextBias && nextBias.moist) || 0))),
      magic: Math.max(-35, Math.min(35, Math.round(Number(nextBias && nextBias.magic) || 0)))
    };
    try {
      if (typeof h.insertOrAssignVariables === 'function') {
        h.insertOrAssignVariables({ [VAR_MAGE_BIAS]: clean }, { type: 'chat' });
      }
    } catch (e) { /* ignore */ }
    return clean;
  }

  async function refreshCatalog(force) {
    const now = Date.now();
    if (!force && STATE.lastScanAt && now - STATE.lastScanAt < 8000) return STATE.catalog;
    try {
      let creatureEntries = [];
      STATE.catalog = await scanActiveWorldbooks(h, reportWorldbooks, rawEntries => {
        domains.ingest(rawEntries);
        creatureEntries = domains.getCatalog('creature').all;
      });
      STATE.creature.entries = creatureEntries;
      STATE.lastScanAt = now;
    } catch (e) { /* keep previous */ }
    return STATE.catalog;
  }

  function readChatSlice(msgId) {
    try {
      if (typeof h.getChatMessages === 'function') {
        const range = msgId != null ? `0-${Math.max(0, Number(msgId))}` : -8;
        const list = h.getChatMessages(range);
        if (Array.isArray(list)) return list;
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof h.SillyTavern !== 'undefined' && Array.isArray(h.SillyTavern.chat)) {
        return msgId != null ? h.SillyTavern.chat.slice(0, Number(msgId) + 1) : h.SillyTavern.chat;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function readRecentUserMessages(msgId, limit) {
    const maxUsers = limit || 2;
    const out = [];
    const chat = readChatSlice(msgId);
    if (!Array.isArray(chat)) return out;

    for (let i = chat.length - 1; i >= 0 && out.length < maxUsers; i--) {
      const m = chat[i];
      if (!m) continue;
      const isUser = m.is_user === true || m.role === 'user';
      if (!isUser) continue;
      const txt = String(m.message != null ? m.message : (m.mes != null ? m.mes : '')).trim();
      if (!txt || /^(?:\/ooc|[（(]\s*ooc)/i.test(txt)) continue;
      out.push(txt.slice(0, 900));
    }
    return out;
  }

  function readRecentAssistantMessages(msgId, limit) {
    const maxAi = limit || 2;
    const out = [];
    const chat = readChatSlice(msgId);
    if (!Array.isArray(chat)) return out;

    for (let i = chat.length - 1; i >= 0 && out.length < maxAi; i--) {
      const m = chat[i];
      if (!m) continue;
      const isUser = m.is_user === true || m.role === 'user';
      if (isUser || m.role === 'system') continue;
      const txt = String(m.message != null ? m.message : (m.mes != null ? m.mes : '')).trim();
      if (!txt) continue;
      out.push(txt.slice(0, 6000));
    }
    return out;
  }

  function hasPlayerStartedStory(msgId) {
    try {
      const chat = h.SillyTavern && Array.isArray(h.SillyTavern.chat) ? h.SillyTavern.chat : null;
      if (chat && chat.length > 0) {
        const hasUser = chat.some(m => m && (m.is_user === true || m.role === 'user'));
        if (!hasUser && (msgId === 0 || chat.length <= 1)) return false;
      }
    } catch (e) { /* ignore */ }
    return true;
  }

  function computeForMessage(msgId) {
    const statData = readStatData(msgId);
    const world = (statData && statData.世界) || {};
    const worldTime = world.时间 || '';
    const worldLocation = world.地点 || '';
    const seed = getOrCreateSeed();
    const userTexts = readRecentUserMessages(msgId, 2);
    const aiTexts = readRecentAssistantMessages(msgId, 2);
    const chasedNames = extractChasedPhenomena(userTexts, STATE.catalog);
    const pins = loadChasePins(h);
    const blacklistNames = loadBlacklist(h);
    const mutedNames = loadMutedPool(h);
    const poolPolicy = loadPoolPolicy(h);
    const codexData = loadCodex(h);
    const unlockedNames = Object.keys((codexData && codexData.unlocked) || {});
    return computeWorldWeather({
      seed,
      worldTime,
      worldLocation,
      extension: environmentExtensions,
      statData,
      loreCatalog: STATE.catalog,
      eternalOverride: getEternalOverride(),
      chasedNames,
      blacklistedNames: blacklistNames,
      mutedNames,
      unlockedNames,
      poolPolicy,
      chasePins: pins.items,
      msgId,
      mageBias: getMageBias(),
      aiTexts
    });
  }

  function journalFloor() {
    const id = getLatestMessageId();
    return Number.isSafeInteger(id) ? id : -1;
  }

  function changeCreatureJournal(makeEvents) {
    const revision = chatRevision;
    const floor = journalFloor();
    if (floor < 0) return;
    return enqueueTurn(async () => {
      if (revision !== chatRevision || floor !== journalFloor()) return;
      if (firstInvalidFloor != null) await runSyncLatest(false);
      if (revision !== chatRevision || floor !== journalFloor() || firstInvalidFloor != null) return;
      const updated = chatVars.run(() => {
        const events = loadCreatureJournal(h.getVariables({ type: 'chat' }), floor);
        const additions = makeEvents(replayCreatureJournal(events, STATE.creature.entries));
        if (!additions.length) return false;
        events.push(...additions.map(event => ({ ...event, floor })));
        h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: events }, { type: 'chat' });
        return true;
      });
      if (updated) return runSyncLatest(false, { skipCodex: true });
    });
  }

  function invalidateCreatureFloor(firstInvalid) {
    if (!Number.isSafeInteger(firstInvalid)) return;
    firstInvalidFloor = firstInvalidFloor == null ? firstInvalid : Math.min(firstInvalid, firstInvalidFloor);
  }

  function prepareCreatureForFloor(snapshot, msgId, history, vars, collect) {
    const state = STATE.creature;
    const events = loadCreatureJournal(vars, msgId ?? -1);
    let journal = replayCreatureJournal(events, state.entries);
    const meet = entry => {
      if (!Number.isSafeInteger(msgId) || msgId < 0 || journal.encountered.has(entry.codexId)) return;
      events.push({ op: 'meet', id: entry.codexId, floor: msgId });
      journal = replayCreatureJournal(events, state.entries);
    };
    const bracketSpec = loadWeatherBracket(h);
    const chat = readChatSlice(msgId) || [];
    const isUser = message => message?.is_user === true || message?.role === 'user';
    const turnIndex = chat.length ? chat.filter(isUser).length : undefined;
    const latest = chat.at(-1);
    const userText = isUser(latest) ? latest.message ?? latest.mes ?? '' : '';
    const assistant = [...chat].reverse().find(m => m && !isUser(m) && m.role !== 'system');
    const raw = String(assistant?.message ?? assistant?.mes ?? '').replace(/<(char_info|creature_ecology|thinking|reasoning|recorder_thinking|details)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, ' ');
    const prose = extractNarrativeBodyForCodex(raw);
    if (state.enabled && collect && latest === assistant && /<gametxt\b[^>]*>[\s\S]*?<\/gametxt>/i.test(raw)) {
      const index = new Map(state.entries.filter(entry => !entry.disabled).map(entry => [entry.name, entry]));
      for (const { term } of findBracketedLoreTerms(prose, [...index.keys()], '『』')) meet(index.get(term));
    }
    const { rows, selected, resident, scene, cooldownActive, ...poolSummary } = computeCreaturePool(state.entries, snapshot, {
      enabled: state.enabled, msgId, turnIndex, history, unlocked: journal.unlocked,
      poolModes: state.poolModes, mutedIds: state.mutedIds, unlockedMode: loadPoolPolicy(h).unlockedMode
    });
    const revealing = resident && !scene.revealed && hasCreatureApproachIntent(userText, resident);
    const replayReveal = resident && scene.revealedAt === Number(msgId);
    const reveal = Boolean(revealing || replayReveal);
    const distant = selected || (resident && scene.msgId === Number(msgId) && !scene.revealed ? resident : null);
    if (reveal) meet(resident);
    const lit = entry => creatureLitKeys(journal.fragmentLights[entry?.codexId]);
    const mentions = state.enabled ? state.entries.filter(entry => !entry.disabled && journal.unlocked[entry.codexId]
      && (userText.includes(entry.name) || prose.includes(entry.name))).map(entry => ({ entry, litKeys: lit(entry) })) : [];
    const asc = snapshot.ascension;
    const inferredTier = asc?.active || /第\s*[一二三四五六七八九十\d]+\s*(?:层级|阶)|^[1-9]\d?$/.test(asc?.lifeTier || '') ? asc.tierNum : 2;
    const tier = journal.playerTierOverride ?? inferredTier;
    const lookup = text => buildCreatureDirectory(state.entries, rows, text, tier, `${snapshot.seed}|${msgId}|${text}`);
    const query = state.enabled ? lookup(userText) || lookup(prose.slice(-500)) : '';
    const promptText = buildCreaturePrompt(reveal ? resident : distant, parseBracketPair(bracketSpec), {
      revealed: reveal, litKeys: lit(resident), mentions, query
    });
    const nextScene = revealing ? { ...scene, revealed: true, revealedAt: Number(msgId) } : scene;
    Object.assign(state, journal, { rows, promptText, poolSummary, cooldownActive, playerTier: tier });
    return { enabled: state.enabled, promptText, unlocked: journal.unlocked, events, scene: nextScene, pickedId: selected?.codexId, revealedId: reveal ? resident.codexId : null };
  }

  let turnTail = Promise.resolve();
  function enqueueTurn(task) {
    STATE.queuedSync = null;
    const done = turnTail.then(task);
    turnTail = done.catch(() => {});
    return done;
  }

  function syncLatest(forceCatalog, syncOpts) {
    const queued = STATE.queuedSync;
    if (queued) {
      queued.forceCatalog ||= Boolean(forceCatalog);
      queued.skipCodex &&= Boolean(syncOpts?.skipCodex);
      return queued.done;
    }
    const request = { forceCatalog: Boolean(forceCatalog), skipCodex: Boolean(syncOpts?.skipCodex) };
    request.done = enqueueTurn(() => {
      if (STATE.queuedSync === request) STATE.queuedSync = null;
      return runSyncLatest(request.forceCatalog, request);
    });
    STATE.queuedSync = request;
    return request.done;
  }

  async function runSyncLatest(forceCatalog, syncOpts) {
    STATE.busy = true;
    const skipCodex = Boolean(syncOpts?.skipCodex);
    const revision = chatRevision;
    try {
      await refreshCatalog(Boolean(forceCatalog));
      if (TOP.__astariaActiveToken !== instanceToken || revision !== chatRevision) return STATE.lastSnapshot;
      let nextPhenology;
      let glow;
      const oldCreature = { ...STATE.creature };
      let turn;
      try {
        turn = chatVars.run(() => {
          const msgId = getLatestMessageId();
          const message = readChatSlice(msgId)?.at(-1);
          // Some hosts regenerate via MESSAGE_RECEIVED/UPDATED without emitting MESSAGE_SWIPED.
          // Ordinary refreshes on the same floor are not a regeneration.
          const stamp = message && { id: msgId, hash: hashStr(JSON.stringify([message.swipe_id, message.is_user, message.role, message.message ?? message.mes])) };
          if (stamp && STATE.creatureFloorStamp?.id === msgId && STATE.creatureFloorStamp.hash !== stamp.hash) invalidateCreatureFloor(msgId);
          if (firstInvalidFloor != null) {
            const vars = h.getVariables({ type: 'chat' });
            if (!Array.isArray(vars[CREATURE_JOURNAL_KEY])) {
              h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: loadCreatureJournal(vars, firstInvalidFloor - 1) }, { type: 'chat' });
            }
            chatVars.rollbackAfterFloor(firstInvalidFloor - 1, pools.journalKeys());
          }
          if (clearShareOnSync && loadMemoShare(h)) clearMemoShare(h);
          const snap = computeForMessage(msgId);
          const aiTexts = readRecentAssistantMessages(msgId, 1);
          const collect = !skipCodex && hasPlayerStartedStory(msgId);
          const turnCtx = domainFrozenDto({ msgId, messageHash: stamp?.hash, allowCollect: collect, seed: snap.seed,
            pureChassisMode: loadPureChassisMode(h), statData: readStatData(msgId), prefs: prefsStore.snapshot(),
            recentUserTexts: readRecentUserMessages(msgId, 2), recentAiTexts: aiTexts, latestRawAiMessage: aiTexts[0] || '',
            syncMode: firstInvalidFloor != null ? 'swipe_or_edit' : skipCodex ? 'pre_send' : 'normal' });
          let reduced;
          let breakdown;
          const saved = saveWeatherToChat(h, msgId, snap, null, phenology => { nextPhenology = phenology; }, null, {
            evaluate: (history, vars) => coordinator.evaluateDomains(turnCtx, snap.environment, domainFrozenDto(history), vars, snap),
            reduce: (evaluated, vars) => { reduced = coordinator.reduceJournals(turnCtx, evaluated, vars); return reduced; },
            project: (evaluated, patch) => {
              const weather = patch.astaria_weather_inject;
              const computed = coordinator.projectPrompts(turnCtx, snap.environment, domainFrozenDto({ ...evaluated.outputs,
                weather: { ...evaluated.outputs.weather, prompt: { text: weather.text, meta: { v: weather.v, at: weather.at } } },
                creature: { ...evaluated.outputs.creature, prompt: patch.astaria_creature_inject?.text || '' }
              }));
              breakdown = computed.breakdown;
              return computed.patch;
            }
          });
          if (!saved) throw new Error('Could not stage the weather snapshot');
          if (turnCtx.pureChassisMode) glow = false;
          if (collect && !turnCtx.pureChassisMode) {
            const autoMintMemo = prefsStore.get('modMemoAutoCollect');
            const codexRes = recordCodexFromSnapshot(h, snap, {
              aiTexts,
              loreCatalog: STATE.catalog,
              msgId,
              blacklistNames: loadBlacklist(h),
              mutedNames: loadMutedPool(h),
              autoMintMemo
            });
            const curTurnKey = buildTurnKey(snap, msgId);
            const memoNow = loadMemoBook(h);
            const isTurnAcked = Boolean(
              curTurnKey && (
                STATE.ackedPurpleTurnKey === curTurnKey ||
                (memoNow && memoNow.ackedTurnKey === curTurnKey)
              )
            );
            const hasNewGrant = Boolean(
              codexRes && (
                (Array.isArray(codexRes.newlyUnlocked) && codexRes.newlyUnlocked.length) ||
                (Array.isArray(codexRes.inboxAdded) && codexRes.inboxAdded.length)
              )
            );
            const hasActivePhenom = Boolean(
              (codexRes && codexRes.narrativeMatchedCount > 0) ||
              (snap && snap.currentRegion && snap.currentRegion.special) ||
              (snap && snap.localSurprise)
            );
            if (hasNewGrant || (!isTurnAcked && hasActivePhenom)) glow = true;
            else if (isTurnAcked) glow = false;
          }
          return { snap, stamp, reduced, breakdown };
        });
      } catch (e) {
        for (const key of Object.keys(STATE.creature)) {
          if (!Object.hasOwn(oldCreature, key)) delete STATE.creature[key];
        }
        Object.assign(STATE.creature, oldCreature);
        throw e;
      }
      firstInvalidFloor = null;
      clearShareOnSync = false;
      STATE.creatureFloorStamp = turn.stamp;
      STATE.lastSnapshot = turn.snap;
      STATE.phenology = nextPhenology;
      coordinator.commitAndPublish(turn.reduced, turn.breakdown);
      publishApi(['snapshot', 'catalog', 'pool', 'codex', 'memo', 'tokenBudget']);
      await injection.ensureBridgeWorldbookSlots(h);
      if (TOP.__astariaActiveToken !== instanceToken || revision !== chatRevision) return STATE.lastSnapshot;
      if (glow !== undefined) {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.setPurpleGlow(glow);
        else STATE.pendingPurpleGlow = glow;
      }
      if (STATE.uiCtrl) STATE.uiCtrl.notifyUpdated();
      if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(120);
      if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      return turn.snap;
    } finally {
      STATE.busy = false;
    }
  }

  function wireEvents() {
    if (typeof h.eventOn === 'function' && typeof h.tavern_events !== 'undefined') {
      const EV = h.tavern_events;
      if (EV.CHAT_CHANGED) {
        try {
          h.eventOn(EV.CHAT_CHANGED, () => {
            if (TOP.__astariaActiveToken !== instanceToken) return;
            chatRevision++;
            firstInvalidFloor = null;
            clearShareOnSync = false;
            STATE.ackedPurpleTurnKey = '';
            STATE.creatureFloorStamp = null;
            STATE.creature.chatRevision = (STATE.creature.chatRevision || 0) + 1;
            setTimeout(() => { syncLatest(true); }, 80);
            if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(300);
          });
        } catch (e) { /* ignore */ }
      }
      ['MESSAGE_RECEIVED', 'MESSAGE_DELETED'].forEach(k => {
        if (EV[k]) {
          try {
            h.eventOn(EV[k], () => {
              if (TOP.__astariaActiveToken !== instanceToken) return;
              if (k === 'MESSAGE_DELETED') invalidateCreatureFloor(journalFloor() + 1);
              if (k === 'MESSAGE_RECEIVED') {
                STATE.ackedPurpleTurnKey = '';
                clearShareOnSync = true;
              }
              syncLatest(false);
              if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(260);
              if (k === 'MESSAGE_RECEIVED') {
                setTimeout(() => { syncLatest(false); }, 350);
              }
            });
          } catch (e) { /* ignore */ }
        }
      });
      ['MESSAGE_EDITED', 'MESSAGE_UPDATED', 'MESSAGE_SWIPED'].forEach(k => {
        if (EV[k]) {
          try {
            h.eventOn(EV[k], id => {
              if (TOP.__astariaActiveToken !== instanceToken) return;
              if (k === 'MESSAGE_SWIPED' || k === 'MESSAGE_EDITED') {
                const floor = Number.isInteger(id) && id >= 0 ? id : journalFloor();
                invalidateCreatureFloor(floor);
                STATE.ackedPurpleTurnKey = '';
              }
              setTimeout(() => { syncLatest(false); }, 60);
              if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(240);
            });
          } catch (e) { /* ignore */ }
        }
      });
      const evSent = EV.MESSAGE_SENT || EV.GENERATION_AFTER_COMMANDS;
      if (evSent) {
        try {
          h.eventOn(evSent, () => {
            if (TOP.__astariaActiveToken !== instanceToken) return;
            syncLatest(true, { skipCodex: true });
          });
        } catch (e) { /* ignore */ }
      }
    }
  }

  async function init() {
    try { await injection.ensureBridgeWorldbookSlots(h); } catch (e) { log('初始化 ensureWeatherBridgeWorldbook 失败：', e); }
    if (TOP.__astariaActiveToken !== instanceToken) return;
    try { await syncLatest(true); } catch (e) { log('初始化 syncLatest 失败：', e); }
    if (TOP.__astariaActiveToken !== instanceToken) return;
    try { wireEvents(); } catch (e) { log('初始化 wireEvents 失败：', e); }

    try { startMap(); } catch (e) { log('初始化 uiCtrl.start 失败：', e); }
    try { startMemo(); } catch (e) { log('初始化 memoBookCtrl.start 失败：', e); }
    textFloatStartStatus = 'starting';
    logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus });
    try {
      startTextFloat();
      textFloatStartStatus = textFloatDocFound() ? 'started_with_document' : 'started_waiting_for_document';
      logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus });
    } catch (e) {
      textFloatStartStatus = 'failed';
      logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus, error: e?.message });
      log('初始化 textFloatCtrl.start 失败：', e);
    }
    STATE.booted = true;

    const editionLabel = (typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev') ? ' [开发版]' : '';
    log(`阿斯塔利亚 · 世界天象预报${editionLabel} v${SCRIPT_VERSION}（作者：蛋黄鸟派）已启动，已扫描启用天象条目：` + STATE.catalog.enabled.length);
    scheduleInitialAutoReload(h);
  }

  function makeLegacyMapOptions() {
    return {
      computeFallback: (msgId) => computeForMessage(msgId),
      getEternalOverride,
      setEternalOverride: async (mode) => {
        setEternalOverride(mode);
        await syncLatest(false);
      },
      getMageBias,
      setMageBias: async (bias) => {
        setMageBias(bias);
        await syncLatest(false);
      },
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getCreatureState: () => STATE.creature,
      getCreatureEnabled: () => STATE.creature.enabled,
      setCreatureFragmentMode: mode => changeCreatureJournal(state => {
        if (!['story', 'peek'].includes(mode) || mode === state.fragmentMode) return [];
        return [...(mode === 'peek' ? [{ op: 'manualReset' }] : []), { op: 'mode', value: mode }];
      }),
      toggleCreatureFragment: (id, key) => changeCreatureJournal(state => {
        const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
        if (state.fragmentMode !== 'story' || !entry || (key !== '__title__' && !entry.fragments.some(f => f.key === key))) return [];
        const lights = state.fragmentLights[id];
        if (key === '__title__') {
          if (state.encountered?.has(id)) return [];
          const manualKeys = Object.keys(lights?.manual || {});
          if (manualKeys.length) return manualKeys.map(k => ({ op: 'off', id, key: k }));
          return [{ op: 'on', id, key: '__title__' }];
        }
        if (Object.hasOwn(lights?.encounter || {}, key)) return [];
        return [{ op: Object.hasOwn(lights?.manual || {}, key) ? 'off' : 'on', id, key }];
      }),
      batchFeedCreatures: ids => changeCreatureJournal(state => {
        const targetIds = Array.isArray(ids) ? ids : [];
        const additions = [];
        if (state.fragmentMode !== 'story') {
          additions.push({ op: 'mode', value: 'story' });
        }
        for (const id of targetIds) {
          const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
          if (!entry) continue;
          const lights = state.fragmentLights[id];
          const encounter = lights?.encounter || {};
          const manual = lights?.manual || {};
          const fragments = entry.fragments || [];
          if (!fragments.length) {
            if (!state.unlocked?.[id]) additions.push({ op: 'on', id, key: '__title__' });
            continue;
          }
          for (const frag of fragments) {
            if (!Object.hasOwn(encounter, frag.key) && !Object.hasOwn(manual, frag.key)) {
              additions.push({ op: 'on', id, key: frag.key });
            }
          }
        }
        return additions;
      }),
      resetCreatureFragments: id => changeCreatureJournal(state => {
        if (id) {
          const entryLights = state.fragmentLights?.[id];
          const hasLights = Boolean(Object.keys(entryLights?.manual || {}).length || Object.keys(entryLights?.encounter || {}).length);
          const hasManualCard = Boolean(state.unlocked?.[id] && !state.encountered?.has(id));
          return (hasLights || hasManualCard) ? [{ op: 'reset', id }] : [];
        }
        const hasAny = Object.entries(state.fragmentLights || {}).some(([card, l]) =>
          Object.keys(l?.manual || {}).length || Object.keys(l?.encounter || {}).length || (state.unlocked?.[card] && !state.encountered?.has(card))
        );
        return hasAny ? [{ op: 'reset', id }] : [];
      }),
      setCreaturePlayerTier: value => changeCreatureJournal(() => value == null || (Number.isInteger(Number(value)) && value >= 1 && value <= 6)
        ? [{ op: 'tier', value: value == null ? null : Number(value) }] : []),
      setCreatureEnabled: async (enabled) => {
        STATE.creature.enabled = enabled === true;
        prefsStore.patch({ modCreature: STATE.creature.enabled });
        STATE.textFloatCtrl?.refresh();
        await syncLatest(false, { skipCodex: true });
        return STATE.creature.enabled;
      },
      setCreaturePoolMode: async (id, mode) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id) || !CREATURE_POOL_MODES.has(mode)) return;
        STATE.creature.poolModes = { ...STATE.creature.poolModes, [id]: mode };
        writeCreaturePreference(CREATURE_MODES_KEY, STATE.creature.poolModes);
        await syncLatest(false, { skipCodex: true });
      },
      toggleCreatureMuted: async (id) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id)) return;
        const muted = new Set(STATE.creature.mutedIds);
        if (!muted.delete(id)) muted.add(id);
        STATE.creature.mutedIds = [...muted];
        writeCreaturePreference(CREATURE_MUTED_KEY, STATE.creature.mutedIds);
        await syncLatest(false, { skipCodex: true });
      },
      getChasePins: () => loadChasePins(h),
      toggleChasePin: async (name, regionId) => {
        const curMsgId = getLatestMessageId();
        const res = toggleChasePin(h, name, regionId || '__all__', curMsgId);
        if (res && res.pinned && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
        }
        await syncLatest(false);
        return res;
      },
      getBlacklist: () => loadBlacklist(h),
      toggleBlacklist: async (name) => {
        const res = toggleBlacklist(h, name);
        if (res && res.blacklisted && name) {
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearBlacklist: async () => {
        const res = clearBlacklist(h);
        await syncLatest(false);
        return res;
      },
      getMutedPool: () => loadMutedPool(h),
      toggleMutedPool: async (name) => {
        const res = toggleMutedPool(h, name);
        if (res && res.muted && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearMutedPool: async () => {
        const res = clearMutedPool(h);
        await syncLatest(false);
        return res;
      },
      getPoolPolicy: () => loadPoolPolicy(h),
      setPoolPolicy: async (patch) => {
        const res = savePoolPolicy(h, patch);
        await syncLatest(false);
        return res;
      },
      getRealismMode: () => prefsStore.get('realismMode'),
      setRealismMode: async (mode) => {
        prefsStore.patch({ realismMode: mode });
        await syncLatest(false);
      },
      getWeatherBracket: () => prefsStore.get('weatherBracket'),
      setWeatherBracket: async (spec) => {
        prefsStore.patch({ weatherBracket: spec });
        const next = prefsStore.get('weatherBracket');
        await syncLatest(false);
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        return next;
      },
      getContinentBrief: () => prefsStore.get('continentBrief'),
      setContinentBrief: async (on) => {
        prefsStore.patch({ continentBrief: on });
        const next = prefsStore.get('continentBrief');
        await syncLatest(false);
        return next;
      },
      getSubRegionBrief: () => prefsStore.get('subRegionBrief'),
      getPureChassisMode: () => prefsStore.get('pureChassisMode'),
      getPhenology: () => {
        if (STATE.phenology) return STATE.phenology;
        let history = [];
        try { history = readWeatherHistory(h.getVariables?.({ type: 'chat' })); } catch (e) { /* Host not ready. */ }
        return evaluatePhenology(STATE.lastSnapshot || history.at(-1)?.snapshot || {}, history);
      },
      setPureChassisMode: async (on) => {
        prefsStore.patch({ pureChassisMode: on });
        const next = prefsStore.get('pureChassisMode');
        await syncLatest(false);
        return next;
      },
      setSubRegionBrief: async (on) => {
        prefsStore.patch({ subRegionBrief: on });
        const next = prefsStore.get('subRegionBrief');
        await syncLatest(false);
        return next;
      },
      getRegionSubRegions: (rid, snapRef) => {
        const s = snapRef || STATE.lastSnapshot;
        if (!s) return [];
        const pins = loadChasePins(h);
        const chasedSet = new Set(s.chasedNames || []);
        (pins.items || []).forEach(p => {
          if (p && p.name && (p.regionId === '__all__' || p.regionId === rid)) chasedSet.add(p.name);
        });
        return computeRegionSubRegions(rid, {
          extension: environmentExtensions,
          seed: s.seed || getOrCreateSeed(),
          time: s.time,
          eternalNight: s.eternalNight,
          disasters: s.disasters,
          loreCatalog: STATE.catalog,
          chasedSet,
          blacklistSet: new Set(loadBlacklist(h)),
          mutedSet: new Set(loadMutedPool(h)),
          locInfo: s.location,
          regBias: s.location && s.location.regionId === rid ? s.effectiveMageBias : null,
          globalNames: (s.globalPhenomena || []).map(g => g.name)
        });
      },
      getTokenStats: (modeOverride, bracketOverride, briefOverride, subBriefOverride) => getRealismTokenStats(STATE.lastSnapshot, {
        realismMode: modeOverride || loadRealismMode(h),
        bracketPair: bracketOverride || loadWeatherBracket(h),
        continentBrief: typeof briefOverride === 'boolean' ? briefOverride : loadContinentBrief(h),
        subRegionBrief: typeof subBriefOverride === 'boolean' ? subBriefOverride : loadSubRegionBrief(h),
        pureChassisMode: loadPureChassisMode(h),
        phenology: STATE.phenology,
        creatureText: STATE.creature.enabled && !loadPureChassisMode(h) ? STATE.creature.promptText : ''
      }),
      onModulePrefsChanged: partial => {
        prefsStore.patch(partial || {});
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onMemoSizeChanged: () => {
        prefsStore.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onTextFloatFontSizeChanged: (fs) => {
        prefsStore.patch({ textFloatFontSize: fs });
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.setFontSize === 'function') {
          STATE.textFloatCtrl.setFontSize(fs);
        } else if (STATE.textFloatCtrl) {
          STATE.textFloatCtrl.refresh();
        }
      },
      onOpenMemoBook: (termName) => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(termName);
      },
      onCloseMemoBook: () => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.closeBook();
      },
      scriptVersion: SCRIPT_VERSION,
      defaultCdnRepo: DEFAULT_CDN_REPO,
      getCdnConfig: () => loadCdnConfig(h),
      applyCdnUpdate: async (patch) => {
        const nextCfg = saveCdnConfig(h, patch);
        return fetchAndRunCdnBundle(h, nextCfg);
      },
      disableCdnUpdate: () => saveCdnConfig(h, { enabled: false }),
      refreshCatalog: () => syncLatest(true),
      onWarn: (e) => log('UI warning:', e && e.message)
    };
  }

  function startMap() {
    STATE.uiCtrl = createMapUiController(h, { ...legacyMap, api: astariaApi,
      getMageBias: astariaApi.environment.getMageBias,
      getEternalOverride: astariaApi.environment.getEternalOverride,
      setEternalOverride: astariaApi.environment.setEternalOverride,
      setMageBias: astariaApi.environment.adjustMageBias,
      refreshCatalog: astariaApi.domains.refreshCatalogs });
    STATE.uiCtrl.start();
  }

  function startMemo() {
    STATE.memoBookCtrl = createMemoBookController(h, {
      api: astariaApi,
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getSnapshot: () => STATE.lastSnapshot,
      getStatData: () => readStatData(getLatestMessageId()),
      getAiTexts: () => readRecentAssistantMessages(getLatestMessageId(), 1),
      getSaveLabel: () => {
        try {
          const ctx = h.SillyTavern && typeof h.SillyTavern.getContext === 'function' ? h.SillyTavern.getContext() : null;
          if (ctx && ctx.name2) return String(ctx.name2);
          const sd = readStatData(getLatestMessageId());
          if (sd && sd.主角 && (sd.主角.姓名 || sd.主角.名字)) return String(sd.主角.姓名 || sd.主角.名字);
        } catch (e) { /* ignore */ }
        return '阿斯塔利亚存档';
      },
      getEnabled: () => prefsStore.get('modMemoBook'),
      onOpen: () => { if (STATE.uiCtrl) STATE.uiCtrl.closePanelsForMemo(); },
      getBookSize: () => ({ widthPct: prefsStore.get('memoWidthPct'), heightPct: prefsStore.get('memoHeightPct') }),
      getIconMode: () => prefsStore.get('iconMode'),
      getThemeDoc,
      onCodexChanged: () => {
        if (STATE.uiCtrl && typeof STATE.uiCtrl.notifyUpdated === 'function') STATE.uiCtrl.notifyUpdated();
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.scheduleScan === 'function') STATE.textFloatCtrl.scheduleScan(60);
      },
      onMemoShareChanged: () => {
        syncLatest(false);
      },
      getCurrentTurnKey: () => buildTurnKey(STATE.lastSnapshot, getLatestMessageId()),
      onAcknowledgeTurn: () => {
        const tk = buildTurnKey(STATE.lastSnapshot, getLatestMessageId());
        if (tk) {
          STATE.ackedPurpleTurnKey = tk;
          ackMemoTurn(h, tk);
        }
      }
    });
    STATE.memoBookCtrl.start();
    if (STATE.pendingPurpleGlow) {
      STATE.memoBookCtrl.setPurpleGlow(true);
      STATE.pendingPurpleGlow = false;
    }
  }

  function startTextFloat() {
    STATE.textFloatCtrl = createTextFloatController(h, {
      api: astariaApi,
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getCreatureState: () => STATE.creature,
      onOpenCodex: (termName, domain) => STATE.uiCtrl?.openCodexForTerm(termName, domain),
      getEnabled: () => prefsStore.get('modTextFloat'),
      getCodexEnabled: () => prefsStore.get('modCodexEntry'),
      getMemoEnabled: () => prefsStore.get('modMemoBook'),
      getFontSize: () => prefsStore.get('textFloatFontSize'),
      getIconMode: () => prefsStore.get('iconMode'),
      getCodexTheme: () => prefsStore.get('codexTheme'),
      getWeatherBracket: () => prefsStore.get('weatherBracket'),
      getThemeDoc,
      onOpenMemo: (termName) => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(termName);
      },
      onWarn: (e) => log('TextFloat warning:', e && e.message)
    });
    STATE.textFloatCtrl.start();
  }

  function publishDiagnostics() {
    try {
      TOP.__astariaWeatherDiag = () => ({
        version: SCRIPT_VERSION,
        buildToken: typeof ASTARIA_BUILD_TOKEN === 'string' ? ASTARIA_BUILD_TOKEN : null,
        apiSources: getApiSources(),
        worldbookScan: worldbookReport,
        cdn: cdnReport,
        textFloatStartStatus,
        textFloatDebug: STATE.textFloatCtrl?.getDebugReport?.() ?? null,
        loreEntriesTotal: STATE.catalog.all.length,
        loreEntriesEnabled: STATE.catalog.enabled.length,
        creatureCooldownActive: Boolean(STATE.creature.cooldownActive),
        creatureEntriesTotal: STATE.creature.entries.length,
        creatureEntriesEnabled: STATE.creature.entries.filter(entry => !entry.disabled).length,
        modCreature: STATE.creature.enabled,
        modTextFloat: prefsStore.get('modTextFloat'),
        weatherBracket: loadWeatherBracket(h),
        textFloatDocFound: textFloatDocFound(),
        hasGetWorldbook: typeof h.getWorldbook === 'function',
        latestMsgId: getLatestMessageId(),
        currentRegion: STATE.lastSnapshot && STATE.lastSnapshot.location,
        time: STATE.lastSnapshot && STATE.lastSnapshot.time,
        disasters: STATE.lastSnapshot && STATE.lastSnapshot.disasters,
        ascension: STATE.lastSnapshot && STATE.lastSnapshot.ascension,
        uiMounted: Boolean(STATE.uiCtrl && findMapInHost(h)?.canvas?.isConnected)
      });
    } catch (e) { /* ignore */ }
  }

  // Wait until TavernHelper APIs are ready, then honor remote jsDelivr version override if configured
  (function waitEnv(retries) {
    if (TOP.__astariaActiveToken !== instanceToken) return;
    if (typeof h.getVariables !== 'function') {
      if (retries > 0) return setTimeout(() => waitEnv(retries - 1), 400);
      logTextFloatDebug('waitEnv', { status: 'missing_getVariables', apiSources: getApiSources() });
      log('getVariables 不可用：请在酒馆助手环境中启用本脚本');
      return;
    }
    const cdnCfg = loadCdnConfig(h);
    const wantRef = normalizeCdnRef(cdnCfg.targetVersion);
    const curRef = normalizeCdnRef(SCRIPT_VERSION);
    const guard = TOP.__ASTARIA_CDN_BOOT_GUARD__ || '';
    const decision = !cdnCfg.enabled ? 'disabled' : !cdnCfg.repo ? 'missing_repo'
      : wantRef === curRef && !readLocalCdnUrl(cdnCfg.repo) ? 'same_version' : guard === wantRef ? 'already_loading_target' : 'attempt_remote_takeover';
    const check = { enabled: cdnCfg.enabled, repo: cdnCfg.repo, targetRef: wantRef, localRef: curRef, guard, decision };
    reportCdn({ ...check, status: 'checked' });
    if (decision === 'attempt_remote_takeover') {
      fetchAndRunCdnBundle(h, cdnCfg).then(res => {
        if (res?.ok) {
          reportCdn({ ...check, status: 'remote_script_executed', url: res.url });
        } else {
          reportCdn({ ...check, status: 'fallback_to_local', reason: res?.reason, message: res?.message });
          log('云端版本热更回退内置版：', res && res.message);
          init();
        }
      }).catch(e => {
        reportCdn({ ...check, status: 'fallback_to_local', message: e?.message });
        init();
      });
      return;
    }
    init();
  })(25);

  return STATE;
}

if (typeof window !== 'undefined' && typeof globalThis !== 'undefined' && !globalThis.__ASTARIA_WEATHER_TEST__) {
  getHostTop(globalThis).__astariaBootWithHost = bootAstariaWeather;
  bootAstariaWeather(globalThis);
}

module.exports = {
  bootAstariaWeather,
  scheduleInitialAutoReload,
  loadCdnConfig,
  saveCdnConfig,
  buildJsdelivrUrls,
  fetchAndRunCdnBundle
};
