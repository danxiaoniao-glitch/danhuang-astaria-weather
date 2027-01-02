// Single Source of Truth for release repositories, jsDelivr mirrors, public asset endpoints,
// and dual-repository cutover helpers (private dev repo vs anonymous public asset/release repo).

const DEFAULT_CDN_REPO = 'danxiaoniao-glitch/danhuang-astaria-world-assets';
const DEFAULT_PUBLIC_ASSET_REPO = DEFAULT_CDN_REPO;
const LEGACY_OFFICIAL_REPOS = Object.freeze([
  'danxiaoniao-glitch/danhuang-astaria-weather'
]);
const AUTHOR_DISCORD_URL = 'https://discord.com/channels/1417861565679669272/1574948327630315530';

const CDN_CFG_KEY = '__astaria_weather_cdn_cfg__';
const JSDELIVR_HOSTS = Object.freeze(['cdn.jsdelivr.net', 'testingcf.jsdelivr.net']);
const EXTENDED_JSDELIVR_HOSTS = Object.freeze(['testingcf.jsdelivr.net', 'fastly.jsdelivr.net', 'cdn.jsdelivr.net']);
const LOADER_JSDELIVR_HOSTS = Object.freeze(['testingcf.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'cdn.jsdelivr.net']);

const PLAYER_BUNDLE_REL_PATH = 'dist/astaria-weather.bundle.js';
const DEV_BUNDLE_REL_PATH = 'dist/astaria-weather.dev.bundle.js';
const VERSION_MANIFEST_REL_PATH = 'version.json';

const LEGACY_SCRIPT_CARD_NAMES = Object.freeze([
  '阿斯塔利亚 · 世界',
  '阿斯塔利亚 · 世界天象预报'
]);

const ROOT_MIRROR_RELEASE_FILES = Object.freeze([
  '阿斯塔利亚 · 世界.json',
  'astaria-weather.bundle.js',
  'version.json'
]);

const DIST_ONLY_RELEASE_FILES = Object.freeze([
  '阿斯塔利亚 · 世界 [开发版].json',
  'astaria-weather.dev.bundle.js',
  '阿斯塔利亚 · 世界 [云端热更加载器].json'
]);

const PUBLIC_ASSET_DOMAINS = Object.freeze([
  'books',
  'creatures',
  'phenomena',
  'plants',
  'weather',
  'materials'
]);

const RELEASE_JSDELIVR_ASSET_URL_RE = /^(https?:\/\/(?:cdn|testingcf|fastly|gcore)\.jsdelivr\.net\/gh\/)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([^/?#]+)(\/assets\/[^\s"'<>]+)$/i;
const RELEASE_RAW_GH_ASSET_URL_RE = /^(https?:\/\/raw\.githubusercontent\.com\/)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/([^/?#]+)(\/assets\/[^\s"'<>]+)$/i;

function releaseResolveHostOverride(host, propName) {
  const roots = [];
  if (host && (typeof host === 'object' || typeof host === 'function')) roots.push(host);
  if (typeof globalThis !== 'undefined' && globalThis && !roots.includes(globalThis)) roots.push(globalThis);
  for (const root of roots) {
    try {
      const direct = root[propName];
      if (typeof direct === 'string' && direct.trim()) return direct.trim();
    } catch { /* ignore cross-origin frame access */ }
    try {
      const topRef = root.top;
      if (topRef && topRef !== root) {
        const inherited = topRef[propName];
        if (typeof inherited === 'string' && inherited.trim()) return inherited.trim();
      }
    } catch { /* ignore cross-origin frame access */ }
  }
  return '';
}

function readLocalCdnUrl(raw) {
  const text = String(raw || '').trim();
  if (!/^(?:http:\/\/)?(?:localhost|127\.0\.0\.1)(?=[:/?#]|$)/i.test(text)) return null;
  try {
    const url = new URL(/^http:\/\//i.test(text) ? text : `http://${text}`);
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

function normalizeCdnRepo(raw) {
  const local = readLocalCdnUrl(raw);
  if (local) return local.href;
  const s = String(raw || '').trim()
    .replace(/^https?:\/\/(?:github\.com|raw\.githubusercontent\.com|(?:cdn|testingcf|fastly|gcore)\.jsdelivr\.net\/gh)\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .split('@')[0]
    .split(/[?#]/)[0];
  const parts = s.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return parts[0] + '/' + parts[1].replace(/\.git$/i, '');
  }
  return s;
}

function isValidGithubRepoSlug(raw) {
  if (readLocalCdnUrl(raw)) return false;
  const normalized = normalizeCdnRepo(raw);
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(normalized);
}

function isLegacyOfficialRepo(repoSlug, activeOfficialRepo = DEFAULT_CDN_REPO) {
  if (readLocalCdnUrl(repoSlug)) return false;
  const normalized = normalizeCdnRepo(repoSlug).toLowerCase();
  const active = normalizeCdnRepo(activeOfficialRepo || DEFAULT_CDN_REPO).toLowerCase();
  if (!normalized || normalized === active) return false;
  return LEGACY_OFFICIAL_REPOS.some(slug => slug.toLowerCase() === normalized);
}

function resolveDefaultCdnRepo(host) {
  const override = releaseResolveHostOverride(host, '__ASTARIA_DEFAULT_CDN_REPO__');
  if (override) {
    const normalized = normalizeCdnRepo(override);
    if (readLocalCdnUrl(normalized) || isValidGithubRepoSlug(normalized)) return normalized;
  }
  return DEFAULT_CDN_REPO;
}

function resolvePublicAssetRepo(host) {
  const override = releaseResolveHostOverride(host, '__ASTARIA_PUBLIC_ASSET_REPO__');
  if (override) {
    const normalized = normalizeCdnRepo(override);
    if (isValidGithubRepoSlug(normalized)) return normalized;
  }
  return DEFAULT_PUBLIC_ASSET_REPO;
}

function isValidExternalHttpsUrl(raw) {
  if (typeof raw !== 'string') return false;
  const text = raw.trim();
  if (!text || !/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(text)) return false;
  if (/[\s\x00-\x1f\x7f\\<>"']|%(?:0[\da-f]|1[\da-f]|20|7f)/i.test(text)) return false;
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) return false;
    const host = parsed.hostname;
    if (!/^[a-z0-9.-]+$/i.test(host) || host.startsWith('.') || host.endsWith('.') || host.includes('..') || !host.includes('.')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function buildJsdelivrGhUrl(hostDomain, repoSlug, ref = 'main', relPath = '') {
  const domain = String(hostDomain || JSDELIVR_HOSTS[0]).trim().replace(/^https?:\/\//i, '').replace(/\/+$/g, '');
  const repo = normalizeCdnRepo(repoSlug || DEFAULT_CDN_REPO) || DEFAULT_CDN_REPO;
  const cleanRef = String(ref || 'main').trim() || 'main';
  const cleanPath = String(relPath || '').replace(/^\/+/, '');
  return `https://${domain}/gh/${repo}@${cleanRef}/${cleanPath}`;
}

function buildVersionManifestUrls(repoSlug, ref = 'main') {
  const repo = normalizeCdnRepo(repoSlug || DEFAULT_CDN_REPO) || DEFAULT_CDN_REPO;
  return JSDELIVR_HOSTS.map(hostDomain => buildJsdelivrGhUrl(hostDomain, repo, ref, VERSION_MANIFEST_REL_PATH));
}

function buildGithubTagsApiUrl(repoSlug) {
  const repo = normalizeCdnRepo(repoSlug || DEFAULT_CDN_REPO) || DEFAULT_CDN_REPO;
  return `https://api.github.com/repos/${repo}/tags?per_page=100`;
}

function buildJsdelivrPackageApiUrl(repoSlug) {
  const repo = normalizeCdnRepo(repoSlug || DEFAULT_CDN_REPO) || DEFAULT_CDN_REPO;
  return `https://data.jsdelivr.com/v1/package/gh/${repo}`;
}

function buildPublicAssetUrl(relAssetPath, opts = {}) {
  const o = opts || {};
  const repo = isValidGithubRepoSlug(o.repo) ? normalizeCdnRepo(o.repo) : resolvePublicAssetRepo(o.host);
  const ref = String(o.ref || 'main').trim() || 'main';
  const hostDomain = String(o.hostDomain || JSDELIVR_HOSTS[0]).trim();
  const cleanPath = String(relAssetPath || '').replace(/^\/+/, '');
  const normalizedAssetPath = cleanPath.startsWith('assets/') ? cleanPath : `assets/${cleanPath}`;
  return buildJsdelivrGhUrl(hostDomain, repo, ref, normalizedAssetPath);
}

function rewriteOfficialPublicAssetUrl(rawUrl, opts = {}) {
  const url = String(rawUrl ?? '').trim();
  if (!url) return '';
  const o = opts || {};
  const targetRepo = isValidGithubRepoSlug(o.targetRepo)
    ? normalizeCdnRepo(o.targetRepo)
    : resolvePublicAssetRepo(o.host);
  if (!isValidGithubRepoSlug(targetRepo)) return url;

  const jsdMatch = RELEASE_JSDELIVR_ASSET_URL_RE.exec(url);
  if (jsdMatch) {
    const [, prefix, sourceRepo, sourceRef, assetTail] = jsdMatch;
    if (!LEGACY_OFFICIAL_REPOS.some(slug => slug.toLowerCase() === sourceRepo.toLowerCase())) return url;
    const nextRef = o.targetRef ? String(o.targetRef).trim() : sourceRef;
    if (sourceRepo.toLowerCase() === targetRepo.toLowerCase() && nextRef === sourceRef) return url;
    return `${prefix}${targetRepo}@${nextRef}${assetTail}`;
  }

  const rawMatch = RELEASE_RAW_GH_ASSET_URL_RE.exec(url);
  if (rawMatch) {
    const [, prefix, sourceRepo, sourceRef, assetTail] = rawMatch;
    if (!LEGACY_OFFICIAL_REPOS.some(slug => slug.toLowerCase() === sourceRepo.toLowerCase())) return url;
    const nextRef = o.targetRef ? String(o.targetRef).trim() : sourceRef;
    if (o.preferJsdelivr === true) {
      const hostDomain = String(o.hostDomain || JSDELIVR_HOSTS[0]).trim();
      return `https://${hostDomain}/gh/${targetRepo}@${nextRef}${assetTail}`;
    }
    if (sourceRepo.toLowerCase() === targetRepo.toLowerCase() && nextRef === sourceRef) return url;
    return `${prefix}${targetRepo}/${nextRef}${assetTail}`;
  }

  return url;
}

function getReleaseEndpointSnapshot(host) {
  return Object.freeze({
    defaultCdnRepo: resolveDefaultCdnRepo(host),
    publicAssetRepo: resolvePublicAssetRepo(host),
    legacyOfficialRepos: LEGACY_OFFICIAL_REPOS,
    authorDiscordUrl: AUTHOR_DISCORD_URL,
    jsdelivrHosts: JSDELIVR_HOSTS,
    extendedJsdelivrHosts: EXTENDED_JSDELIVR_HOSTS,
    loaderJsdelivrHosts: LOADER_JSDELIVR_HOSTS,
    playerBundlePath: PLAYER_BUNDLE_REL_PATH,
    devBundlePath: DEV_BUNDLE_REL_PATH,
    versionManifestPath: VERSION_MANIFEST_REL_PATH,
    rootMirrorFiles: ROOT_MIRROR_RELEASE_FILES,
    distOnlyFiles: DIST_ONLY_RELEASE_FILES,
    publicAssetDomains: PUBLIC_ASSET_DOMAINS
  });
}

module.exports = {
  DEFAULT_CDN_REPO,
  DEFAULT_PUBLIC_ASSET_REPO,
  LEGACY_OFFICIAL_REPOS,
  AUTHOR_DISCORD_URL,
  CDN_CFG_KEY,
  JSDELIVR_HOSTS,
  EXTENDED_JSDELIVR_HOSTS,
  LOADER_JSDELIVR_HOSTS,
  PLAYER_BUNDLE_REL_PATH,
  DEV_BUNDLE_REL_PATH,
  VERSION_MANIFEST_REL_PATH,
  LEGACY_SCRIPT_CARD_NAMES,
  ROOT_MIRROR_RELEASE_FILES,
  DIST_ONLY_RELEASE_FILES,
  PUBLIC_ASSET_DOMAINS,
  readLocalCdnUrl,
  normalizeCdnRepo,
  isValidGithubRepoSlug,
  isValidExternalHttpsUrl,
  isLegacyOfficialRepo,
  resolveDefaultCdnRepo,
  resolvePublicAssetRepo,
  buildJsdelivrGhUrl,
  buildVersionManifestUrls,
  buildGithubTagsApiUrl,
  buildJsdelivrPackageApiUrl,
  buildPublicAssetUrl,
  rewriteOfficialPublicAssetUrl,
  getReleaseEndpointSnapshot
};
