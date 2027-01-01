// Three-part Semantic Versioning (Major.Minor.Patch), Decoupled Worldbook Baseline & Remote Update Checker
// Script and worldbook versions evolve independently: script patches/minors (e.g. 1.6.1, 1.7.0)
// remain compatible with an unchanged worldbook (e.g. 1.6.0) via MIN_WORLDBOOK_VERSION & remote version.json.

const { expandWorldbookPackRows } = require('./lorePack');
const { META_SKIP_NAMES } = require('./catalog/weatherLoreCatalog');
const {
  parseWorldExpansionTitle, worldbookDlcTitle,
  readWorldbookRowTitle,
  worldbookHasManagedKey,
  isBridgeEntry,
  isStandaloneBridgeBookName,
  extractBridgeSlotVarKey
} = require('./catalog/worldbookTitleCatalog');

const SCRIPT_VERSION = '2.2.6';
const WORLDBOOK_VERSION = '2.2.6';
const MIN_WORLDBOOK_VERSION = '2.0.0';
const REMOTE_TAGS_CACHE_KEY = '__astaria_weather_remote_tags_cache__';
const REMOTE_TAGS_CACHE_TTL_MS = 5 * 60 * 1000;

function parseSemVer(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/i.exec(s);
  if (!m) return null;
  const major = Number(m[1]), minor = Number(m[2] || 0), patch = Number(m[3] || 0);
  const fourth = m[4] == null ? null : Number(m[4]);
  if (![major, minor, patch].every(Number.isSafeInteger) || (fourth != null && !Number.isSafeInteger(fourth))) return null;
  const prerelease = m[5] ? m[5].split('.').filter(Boolean) : [];
  const build = m[6] ? m[6].split('.').filter(Boolean) : [];
  const canonical = `${major}.${minor}.${patch}${fourth == null ? '' : `.${fourth}`}`;
  return { major, minor, patch, fourth, prerelease, build, raw: canonical,
    tag: `v${canonical}${m[5] ? `-${m[5]}` : ''}${m[6] ? `+${m[6]}` : ''}`,
    minorKey: `${major}.${minor}`, wbVersion: `${major}.${minor}.0`, wbTag: `v${major}.${minor}.0` };
}
function compareSemVer(a, b) {
  const pa = typeof a === 'object' && a && Number.isFinite(a.major) ? a : parseSemVer(a);
  const pb = typeof b === 'object' && b && Number.isFinite(b.major) ? b : parseSemVer(b);
  if (!pa && !pb) return 0; if (!pa) return -1; if (!pb) return 1;
  for (const key of ['major','minor','patch','fourth']) { const av=pa[key]??0,bv=pb[key]??0; if(av!==bv)return av>bv?1:-1; }
  const ap=pa.prerelease||[], bp=pb.prerelease||[];
  if (ap.length || bp.length) {
    if (!ap.length) return 1; if (!bp.length) return -1;
    for(let i=0;i<Math.max(ap.length,bp.length);i++){ if(i>=ap.length)return -1;if(i>=bp.length)return 1;const x=ap[i],y=bp[i];if(x===y)continue;const nx=/^\d+$/.test(x),ny=/^\d+$/.test(y);if(nx&&ny)return Number(x)>Number(y)?1:-1;if(nx!==ny)return nx?-1:1;return x>y?1:-1; }
  }
  const ad=(pa.build||[]).join('.'),bd=(pb.build||[]).join('.');
  if(ad!==bd && ((ad==='dev') !== (bd==='dev'))) return ad==='dev'?1:-1;
  return 0;
}

function deriveWorldbookVersion(raw) {
  const p = typeof raw === 'object' && raw && Number.isFinite(raw.major) ? raw : parseSemVer(raw);
  return p ? p.wbVersion : null;
}

function isSameMinorBranch(a, b) {
  const pa = typeof a === 'object' && a && Number.isFinite(a.major) ? a : parseSemVer(a);
  const pb = typeof b === 'object' && b && Number.isFinite(b.major) ? b : parseSemVer(b);
  return Boolean(pa && pb && pa.major === pb.major && pa.minor === pb.minor);
}

function resolveRemoteVersionsFromTags(tagNames, currentWbVer, remoteManifest) {
  const seen = new Map();
  for (const name of (Array.isArray(tagNames) ? tagNames : [])) {
    const parsed = parseSemVer(name);
    if (!parsed) continue;
    if (!seen.has(parsed.raw)) seen.set(parsed.raw, parsed);
  }
  const sorted = Array.from(seen.values()).sort((a, b) => compareSemVer(b, a));
  const latestFrontend = sorted[0] || null;
  const manifestWb = remoteManifest && parseSemVer(remoteManifest.worldbookVersion);
  const manifestMinWb = remoteManifest && parseSemVer(remoteManifest.minWorldbookVersion);
  const latestWorldbook = manifestWb || (latestFrontend ? parseSemVer(latestFrontend.wbVersion) : null);
  const curWb = typeof currentWbVer === 'object' && currentWbVer && Number.isFinite(currentWbVer.major)
    ? currentWbVer
    : parseSemVer(currentWbVer);

  let compatibleFrontend = null;
  if (curWb) {
    const requiredWb = manifestMinWb || parseSemVer(MIN_WORLDBOOK_VERSION);
    if (latestFrontend && requiredWb && compareSemVer(curWb, requiredWb) >= 0) {
      compatibleFrontend = latestFrontend;
    } else {
      compatibleFrontend = sorted.find(v => v.major === curWb.major && v.minor === curWb.minor) || null;
    }
  }
  return {
    tags: sorted.map(v => v.tag),
    parsedTags: sorted,
    latestFrontend,
    latestWorldbook,
    minWorldbook: manifestMinWb || latestWorldbook,
    compatibleFrontend
  };
}

function extractEntryVersion(rawEntry) {
  if (!rawEntry || typeof rawEntry !== 'object') return null;
  const content = String(rawEntry.content || '');
  const title = worldbookDlcTitle(readWorldbookRowTitle(rawEntry));

  // 1. Prefer explicit content top-comment fallback (// @version v1.6.0, <!-- @version v1.6.0 -->, <%# @version v1.6.0 %>)
  const contentMatch = /(?:^|\n)\s*(?:\/\/|<%#|\*|<!--)?\s*@version\s+v?(\d+\.\d+\.\d+)\b/im.exec(content);
  if (contentMatch) {
    const parsed = parseSemVer(contentMatch[1]);
    if (parsed) return parsed;
  }

  // 2. Title suffix/tag (e.g. [DLC][天气][世界天象总览] v1.6.0 or [DLC][天气][世界天象总览 v1.6.0])
  const titleMatch = /\bv?(\d+\.\d+\.\d+)\b(?=\s*(?:\]|$))/i.exec(title) || /\bv(\d+\.\d+\.\d+)\b/i.exec(title);
  if (titleMatch) {
    const parsed = parseSemVer(titleMatch[1]);
    if (parsed) return parsed;
  }

  return null;
}

function isOverviewTitle(title, rawEntry) {
  const s = worldbookDlcTitle(title);
  const expansion = parseWorldExpansionTitle(title);
  if (expansion?.domain === 'weather' && /^(?:世界天象总览|世界总览)$/.test(expansion.name)) return true;
  if (/^(?:世界天象总览|世界总览)(?:\s*v?\d+\.\d+\.\d+)?$/i.test(s)
    || /^\[DLC\]\[(?:天气|灾厄|气象)\]\[世界(?:天象)?总览(?:\s*v?\d+\.\d+\.\d+)?\](?:\s*v?\d+\.\d+\.\d+)?$/i.test(s)
    || /^\[DLC\]\[世界\]\[世界总览(?:\s*v?\d+\.\d+\.\d+)?\](?:\s*v?\d+\.\d+\.\d+)?$/i.test(s)) return true;
  if (rawEntry && worldbookHasManagedKey(rawEntry) && /(?:世界天象总览|世界总览)/.test(s)) return true;
  return false;
}

const versionWorldbookDlcTitle = /^\[DLC\]\[(?:天气|灾厄|气象|现象|物候|生物|魔物|植物|材料|书籍|世界)\]\[([^\]]+)\]/;

// Definition revisions and reference rules are independent of the content release.
function versionIsReferenceRow(raw, title, expansion) {
  if (expansion?.metaKind === 'hero' || expansion?.metaKind === 'theme' || expansion?.isDisplayOnly === true) return true;
  if (title.startsWith('[DLC][神秘学]') || expansion?.kind === '神秘学') return true;
  if (/^\s*<%#\s*astaria-(?:domain-manifest|plugin|geo-patch|injection)\b/u.test(String(raw.content || ''))) return true;
  if (worldbookHasManagedKey(raw)) {
    if (/七曜星辰与群星司职总则/u.test(title) || (/^\s*定性铁律\s*[:：]/mu.test(raw.content) && /七曜与次级司职/u.test(raw.content))) return true;
    if (!versionWorldbookDlcTitle.test(title) && /^\[DLC\](?:\[[^\[\]\r\n]+\])*\[(?:图鉴定义|系统定义)\]\[[^\]]+\]/u.test(title)) return true;
  }
  const phenomenon = expansion?.domain === 'phenology' || /^\[DLC\]\[(?:现象|物候)\]/u.test(title);
  return phenomenon && (raw.constant === true || raw.strategy?.type === 'constant' || /总览|参数说明/u.test(expansion?.name || title));
}
const versionNonBrokenBridgeReasons = new Set(['no_api', 'pending', 'missing_merged_slots']);

function versionFormatUnbindReason(errCode) {
  if (errCode === 'no_api') return '当前环境不支持自动修改全局世界书';
  if (errCode === 'non_global_binding') return '该同步书挂载在角色或聊天槽位，无法从全局自动解绑';
  return String(errCode || '自动解绑失败');
}

function versionIsWeatherBridgeEntry(x) {
  if (!x?.raw || typeof x.raw !== 'object') return false;
  const vk = extractBridgeSlotVarKey(x.raw);
  if (vk === 'astaria_weather_inject') return true;
  const nm = readWorldbookRowTitle(x.raw);
  return nm === '前端天象同步注入' || nm === '前端同步注入' || /\[(?:前端同步注入|前端天象同步注入)\]/u.test(nm);
}

function inspectWorldbookCompatibility(rawEntries, opts) {
  const o = opts || {};
  const scriptSem = parseSemVer(o.scriptVersion || SCRIPT_VERSION) || parseSemVer(SCRIPT_VERSION);
  const expectedWbSem = parseSemVer(o.worldbookVersion || WORLDBOOK_VERSION)
    || parseSemVer(deriveWorldbookVersion(scriptSem));
  const minWbSem = parseSemVer(o.minWorldbookVersion || MIN_WORLDBOOK_VERSION) || expectedWbSem;
  const list = expandWorldbookPackRows(rawEntries);

  const overviewEntries = [];
  const loreEntries = [];
  const bridgeEntries = [];
  const enabledVersions = new Map();

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const title = readWorldbookRowTitle(raw);
    const disabled = raw.disable === true || raw.enabled === false;
    const ver = extractEntryVersion(raw);

    if (isBridgeEntry(raw)) {
      bridgeEntries.push({ raw, disabled, ver });
      continue;
    }

    const normalized = worldbookDlcTitle(title);
    const expansion = parseWorldExpansionTitle(title);
    if (versionIsReferenceRow(raw, normalized, expansion)) continue;
    if (isOverviewTitle(title, raw)) {
      overviewEntries.push({ raw, disabled, ver, title });
      if (!disabled && ver) enabledVersions.set(ver.raw, ver);
      continue;
    }

    const dlc = versionWorldbookDlcTitle.exec(normalized) || (expansion?.domain && [title, expansion.name]);
    if (!dlc && (!worldbookHasManagedKey(raw) || !/\S\s*[:：]/.test(String(raw.content || '')))) continue;
    const innerName = (dlc ? dlc[1] : normalized.replace(/^(?:\[[^\]]+\]\s*)+/u, '')).trim().replace(/\s+v?\d+\.\d+\.\d+$/i, '');
    if (META_SKIP_NAMES.has(innerName) || innerName === '七曜星辰与群星司职总则') continue;
    loreEntries.push({ raw, disabled, ver, title });
    if (!disabled && ver) enabledVersions.set(ver.raw, ver);
  }

  const enabledOverview = overviewEntries.filter(x => !x.disabled);
  const enabledLore = loreEntries.filter(x => !x.disabled);
  const enabledBridge = bridgeEntries.filter(x => !x.disabled);
  const anomalies = [];

  // Detect conflicting minor versions enabled at the same time
  const distinctMinorBranches = Array.from(enabledVersions.values()).sort((a, b) => compareSemVer(a, b));
  const hasMultipleOverviewEnabled = enabledOverview.length > 1;
  const hasMixedUnversionedAndVersionedOverview = enabledOverview.length > 1
    && enabledOverview.some(x => x.ver)
    && enabledOverview.some(x => !x.ver);

  let installedWbSem = null;
  let installedWorldbookLabel = '未检测到';
  let status = 'matched';
  let statusLabel = '与脚本匹配';
  let detailMessage = '';

  const mergedBridgeEntries = bridgeEntries.filter(x => !isStandaloneBridgeBookName(x.raw._world || x.raw.world || ''));
  const standaloneBridgeEntries = bridgeEntries.filter(x => isStandaloneBridgeBookName(x.raw._world || x.raw.world || ''));
  const enabledMergedBridge = mergedBridgeEntries.filter(x => !x.disabled);
  const enabledStandaloneBridge = standaloneBridgeEntries.filter(x => !x.disabled);
  const mergedWeatherEntry = mergedBridgeEntries.find(versionIsWeatherBridgeEntry);
  const standaloneWeatherEntry = standaloneBridgeEntries.find(versionIsWeatherBridgeEntry);
  const staticMergedPartialDisabled = !o.bridgeResult && mergedBridgeEntries.length > 0 && mergedBridgeEntries.some(x => x.disabled);
  const mergedSlotsDisabled = Boolean(o.bridgeResult?.reason === 'merged_slots_disabled')
    || (mergedBridgeEntries.length > 0 && (
      enabledMergedBridge.length === 0
      || Boolean(mergedWeatherEntry && mergedWeatherEntry.disabled && !enabledMergedBridge.some(versionIsWeatherBridgeEntry))
      || staticMergedPartialDisabled
    ));
  const legacyBridgeDisabled = Boolean(o.bridgeResult?.reason === 'legacy_bridge_disabled')
    || (mergedBridgeEntries.length === 0 && standaloneBridgeEntries.length > 0 && (
      enabledStandaloneBridge.length === 0
      || Boolean(standaloneWeatherEntry && standaloneWeatherEntry.disabled && !enabledStandaloneBridge.some(versionIsWeatherBridgeEntry))
    ));
  const bridgeDisabled = mergedSlotsDisabled || legacyBridgeDisabled;
  const bridgeMissingHint = Boolean(
    o.bridgeResult
    && o.bridgeResult.ok === false
    && o.bridgeResult.reason
    && !versionNonBrokenBridgeReasons.has(o.bridgeResult.reason)
  );
  const bridgeUnbindError = o.bridgeResult?.unbindError ? String(o.bridgeResult.unbindError) : '';
  const unboundSet = new Set(o.bridgeResult?.unboundLegacyBooks || []);
  const duplicateBridgeBooks = bridgeUnbindError
    ? Array.from(new Set([
        ...(o.bridgeResult?.lingeringBridgeBooks || []),
        ...(enabledMergedBridge.length > 0
          ? enabledStandaloneBridge
              .map(x => String(x.raw._world || x.raw.world || '').trim())
              .filter(n => n && !unboundSet.has(n))
          : [])
      ]))
    : (o.bridgeResult?.lingeringBridgeBooks?.length
        ? Array.from(new Set(o.bridgeResult.lingeringBridgeBooks))
        : []);
  const duplicateBridgeWarning = (duplicateBridgeBooks.length > 0 && bridgeUnbindError)
    ? `自动解绑旧同步书「${duplicateBridgeBooks.join(' / ')}」失败（${versionFormatUnbindReason(bridgeUnbindError)}），请点击重试或在酒馆世界书设置中手动取消勾选。`
    : '';
  const hasAstariaContent = overviewEntries.length > 0 || loreEntries.length > 0;
  const isPendingStandby = !hasAstariaContent && (o.bridgeResult?.mode === 'pending' || o.bridgeResult?.reason === 'pending');

  if (!hasAstariaContent) {
    status = 'wb_missing';
    if (isPendingStandby) {
      statusLabel = '未进卡/待机';
      detailMessage = '当前未检测到激活的《阿斯塔利亚 · 世界》主世界书，脚本处于只读待机状态（不会自动新建或挂载同步书）。';
    } else {
      statusLabel = '未开启/未导入';
      detailMessage = '未检测到《世界天象拓展》世界书，请确认已导入并开启（全局或角色世界书）。';
    }
    anomalies.push(detailMessage);
  } else if (enabledOverview.length === 0 && enabledLore.length === 0) {
    status = 'wb_disabled';
    statusLabel = '条目未开启';
    detailMessage = '检测到世界书条目但均未开启，请勾选启用「世界天象总览」与天象词条。';
    anomalies.push(detailMessage);
  } else if (distinctMinorBranches.length > 1 || hasMixedUnversionedAndVersionedOverview) {
    status = 'wb_conflict';
    statusLabel = '新旧版本冲突';
    const labels = distinctMinorBranches.map(v => v.tag);
    if (hasMixedUnversionedAndVersionedOverview) labels.unshift('未标版本(旧版)');
    const highest = distinctMinorBranches[distinctMinorBranches.length - 1] || null;
    installedWbSem = highest;
    installedWorldbookLabel = labels.join(' / ');
    detailMessage = `检测到多个版本世界书条目同时启用（${installedWorldbookLabel}），请停用旧版条目避免冲突。`;
    anomalies.push(detailMessage);
  } else if (hasMultipleOverviewEnabled) {
    const onlyVer = (enabledOverview.find(x => x.ver) || {}).ver || distinctMinorBranches[0] || null;
    installedWbSem = onlyVer || null;
    installedWorldbookLabel = installedWbSem ? installedWbSem.tag : '旧版(未标版本)';
    status = 'wb_conflict';
    statusLabel = '重复条目冲突';
    detailMessage = `检测到 ${enabledOverview.length} 条「世界天象总览」同时启用，请仅保留当前版本条目。`;
    anomalies.push(detailMessage);
  } else {
    const detected = (enabledOverview[0] && enabledOverview[0].ver)
      || (distinctMinorBranches.length ? distinctMinorBranches[0] : null);
    installedWbSem = detected || null;
    const isUnversionedLegacy = !installedWbSem && (enabledOverview.length > 0 || enabledLore.length > 0);
    installedWorldbookLabel = installedWbSem
      ? installedWbSem.tag
      : (isUnversionedLegacy ? '旧版(未标版本)' : '未检测到');

    if (enabledOverview.length === 0 && enabledLore.length > 0) {
      status = 'wb_partial_disabled';
      statusLabel = '双条目缺失';
      detailMessage = overviewEntries.length > 0
        ? '仅开启了天象词条，未开启「世界天象总览」条目，请同时勾选启用。'
        : '仅开启了天象词条，缺少「世界天象总览」规则条目。';
      anomalies.push(detailMessage);
    } else if (enabledOverview.length > 0 && enabledLore.length === 0) {
      status = 'wb_partial_disabled';
      statusLabel = '词条未开启';
      detailMessage = '已开启「世界天象总览」，但未开启任何天象/灾厄词条。';
      anomalies.push(detailMessage);
    } else if (bridgeDisabled || bridgeMissingHint) {
      status = 'wb_partial_disabled';
      if (mergedSlotsDisabled) {
        statusLabel = '合并槽位未开启';
        detailMessage = '主世界书内置「阿斯塔利亚同步 / 前端同步注入」合并槽位未完整开启，请启用对应同步注入条目以保证世界推演注入生效。';
      } else {
        statusLabel = '注入桥接未开启';
        detailMessage = '「阿斯塔利亚同步 / 前端同步注入」未完整开启，请启用同步注入条目以保证世界推演注入生效。';
      }
      anomalies.push(detailMessage);
    } else if (isUnversionedLegacy) {
      if (minWbSem && compareSemVer(minWbSem, '1.6.0') >= 0) {
        status = 'wb_outdated';
        statusLabel = '世界书过旧';
        const clearGlobalSuffix = (expectedWbSem && compareSemVer(expectedWbSem, '2.2.4') >= 0 && enabledMergedBridge.length === 0)
          ? '（更新后可消除旧版全局同步书）'
          : '';
        detailMessage = `当前世界书为未标版本的旧版（< ${expectedWbSem.tag}），建议更新世界书至 ${expectedWbSem.tag}${clearGlobalSuffix}。`;
      } else {
        status = 'matched';
        statusLabel = '与脚本匹配';
      }
    } else if (installedWbSem && expectedWbSem) {
      if (compareSemVer(installedWbSem, minWbSem) < 0) {
        status = 'wb_outdated';
        statusLabel = '世界书过旧';
        const clearGlobalSuffix = (compareSemVer(expectedWbSem, '2.2.4') >= 0 && enabledMergedBridge.length === 0)
          ? '（更新后可消除旧版全局同步书）'
          : '';
        detailMessage = `世界书过旧（${installedWbSem.tag} < ${minWbSem.tag}），建议更新世界书至 ${expectedWbSem.tag}${clearGlobalSuffix}。`;
      } else {
        status = 'matched';
        statusLabel = '与脚本匹配';
      }
    }
  }

  const expectedTag = expectedWbSem ? expectedWbSem.tag : `v${WORLDBOOK_VERSION}`;
  const mergedBaseline = Boolean(expectedWbSem && compareSemVer(expectedWbSem, '2.2.4') >= 0);
  const legacyStandaloneBooks = (hasAstariaContent && enabledMergedBridge.length === 0 && !mergedSlotsDisabled)
    ? Array.from(new Set([
        ...(o.bridgeResult?.mode === 'legacy_standalone' && o.bridgeResult?.ok === true && o.bridgeResult?.bookName
          ? [String(o.bridgeResult.bookName).trim()]
          : []),
        ...(Array.isArray(o.bridgeResult?.legacyBridgeBooks) ? o.bridgeResult.legacyBridgeBooks.map(x => String(x || '').trim()).filter(Boolean) : []),
        ...enabledStandaloneBridge.map(x => String(x.raw._world || x.raw.world || '').trim()).filter(Boolean)
      ]))
    : [];
  const missingMergedSlots = hasAstariaContent
    && enabledMergedBridge.length === 0
    && legacyStandaloneBooks.length === 0
    && !bridgeDisabled
    && o.bridgeResult?.reason === 'missing_merged_slots';
  let legacyUpgradeHint = '';
  if (status === 'matched' && mergedBaseline && !legacyBridgeDisabled) {
    if (legacyStandaloneBooks.length > 0 && (o.bridgeResult?.mode === 'legacy_standalone' || !installedWbSem || compareSemVer(installedWbSem, expectedWbSem) < 0)) {
      legacyUpgradeHint = `当前世界书（${installedWorldbookLabel}）兼容运行；更新至最新世界书 ${expectedTag} 即可消除旧版全局同步书。`;
    } else if (missingMergedSlots) {
      legacyUpgradeHint = `当前世界书（${installedWorldbookLabel}）未内置同步槽位；更新至最新世界书 ${expectedTag} 即可消除旧版全局同步书。`;
    }
  }

  let bridgeState = '';
  let bridgeStateLabel = '';
  if (isPendingStandby) {
    bridgeState = 'pending';
    bridgeStateLabel = '未进卡待机';
  } else if (duplicateBridgeBooks.length > 0 && bridgeUnbindError) {
    bridgeState = 'unbind_failed';
    bridgeStateLabel = '同步书解绑失败';
  } else if (mergedSlotsDisabled) {
    bridgeState = 'merged_slots_disabled';
    bridgeStateLabel = '合并槽位被禁用';
  } else if (hasAstariaContent && (enabledMergedBridge.length > 0 || (o.bridgeResult?.mode === 'merged' && o.bridgeResult?.ok === true))) {
    bridgeState = 'merged_ready';
    bridgeStateLabel = '合并槽位就绪';
  } else if (legacyBridgeDisabled) {
    bridgeState = 'legacy_bridge_disabled';
    bridgeStateLabel = '注入桥接未开启';
  } else if (legacyStandaloneBooks.length > 0) {
    bridgeState = 'legacy_standalone';
    bridgeStateLabel = '旧版独立同步书兼容运行';
  } else if (missingMergedSlots) {
    bridgeState = 'missing_merged_slots';
    bridgeStateLabel = '缺少合并槽位';
  }

  return {
    status,
    statusLabel,
    detailMessage,
    anomalies,
    scriptVersion: scriptSem ? scriptSem.raw : SCRIPT_VERSION,
    expectedWorldbook: expectedWbSem ? expectedWbSem.raw : WORLDBOOK_VERSION,
    expectedWorldbookTag: expectedTag,
    minWorldbook: minWbSem ? minWbSem.raw : MIN_WORLDBOOK_VERSION,
    minWorldbookTag: minWbSem ? minWbSem.tag : `v${MIN_WORLDBOOK_VERSION}`,
    installedWorldbook: installedWbSem ? installedWbSem.raw : null,
    installedWorldbookTag: installedWbSem ? installedWbSem.tag : null,
    installedWorldbookLabel,
    overviewCount: overviewEntries.length,
    enabledOverviewCount: enabledOverview.length,
    loreCount: loreEntries.length,
    enabledLoreCount: enabledLore.length,
    bridgeDisabled,
    ...(bridgeState ? { bridgeState, bridgeStateLabel } : {}),
    ...(bridgeUnbindError ? { bridgeUnbindError } : {}),
    ...(duplicateBridgeBooks.length ? { duplicateBridgeBooks } : {}),
    ...(duplicateBridgeWarning ? { duplicateBridgeWarning } : {}),
    ...(legacyStandaloneBooks.length ? { legacyBridgeBooks: legacyStandaloneBooks } : {}),
    ...(legacyUpgradeHint ? { legacyUpgradeHint } : {})
  };
}

function extractTagsFromJsdelivrPayload(data) {
  if (!data || typeof data !== 'object') return [];
  const raw = [];
  if (Array.isArray(data.versions)) {
    for (const item of data.versions) {
      if (typeof item === 'string') raw.push(item);
      else if (item && typeof item.version === 'string') raw.push(item.version);
    }
  } else if (Array.isArray(data)) {
    for (const item of data) {
      if (typeof item === 'string') raw.push(item);
      else if (item && typeof item.name === 'string') raw.push(item.name);
      else if (item && typeof item.version === 'string') raw.push(item.version);
    }
  }
  if (data.tags && typeof data.tags === 'object') {
    for (const val of Object.values(data.tags)) {
      if (typeof val === 'string') raw.push(val);
    }
  }
  return raw;
}

function readRemoteTagsCache(storage, repo, nowMs) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(REMOTE_TAGS_CACHE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.tags)) return null;
    if (repo && obj.repo !== repo) return null;
    const age = (nowMs || Date.now()) - Number(obj.checkedAt || 0);
    if (!Number.isFinite(age) || age < 0 || age > REMOTE_TAGS_CACHE_TTL_MS) return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function writeRemoteTagsCache(storage, payload) {
  if (!storage || typeof storage.setItem !== 'function' || !payload) return;
  try {
    storage.setItem(REMOTE_TAGS_CACHE_KEY, JSON.stringify(payload));
  } catch (e) { /* ignore quota */ }
}

async function fetchRemoteVersionTags(opts) {
  const o = opts || {};
  const repo = String(o.repo || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    return { ok: false, source: 'invalid_repo', tags: [], checkedAt: 0, fromCache: false, error: '仓库地址无效' };
  }
  const nowMs = typeof o.now === 'function' ? o.now() : Date.now();
  const storage = o.storage || null;

  if (!o.force) {
    const cached = readRemoteTagsCache(storage, repo, nowMs);
    if (cached) {
      return {
        ok: true,
        source: 'cache',
        originSource: cached.source || 'github',
        tags: cached.tags.slice(),
        manifest: cached.manifest || null,
        checkedAt: cached.checkedAt,
        fromCache: true,
        error: ''
      };
    }
  }

  const fetcher = o.fetcher || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (typeof fetcher !== 'function') {
    return { ok: false, source: 'no_fetch', tags: [], manifest: null, checkedAt: 0, fromCache: false, error: '当前环境不支持网络请求' };
  }

  const manifestTimeoutMs = Number.isFinite(o.timeoutMs) && o.timeoutMs > 0 ? Math.max(25, Math.round(o.timeoutMs)) : 5000;
  async function fetchJsonWithTimeout(url, extraOpts = {}) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const reqOpts = { cache: 'no-store', ...extraOpts };
    if (ctrl?.signal) reqOpts.signal = ctrl.signal;
    else if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      reqOpts.signal = AbortSignal.timeout(manifestTimeoutMs);
    }
    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`版本清单请求超时 (${manifestTimeoutMs}ms)`);
        err.name = 'TimeoutError';
        try { ctrl?.abort(err); } catch (e) { /* ignore */ }
        reject(err);
      }, manifestTimeoutMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
    });
    try {
      return await Promise.race([
        (async () => {
          const r = await fetcher(url, reqOpts);
          if (!r || !r.ok) return { ok: false, status: r?.status || 0, data: null };
          const data = typeof r.json === 'function' ? await r.json() : JSON.parse(await r.text());
          return { ok: true, status: r.status || 200, data };
        })(),
        timeoutPromise
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchRemoteManifest(tags) {
    const resolved = resolveRemoteVersionsFromTags(tags);
    const ref = resolved.latestFrontend ? resolved.latestFrontend.tag : 'main';
    const urls = [
      `https://cdn.jsdelivr.net/gh/${repo}@${ref}/version.json`,
      `https://testingcf.jsdelivr.net/gh/${repo}@${ref}/version.json`
    ];
    for (const url of urls) {
      try {
        const r = await fetchJsonWithTimeout(url);
        if (!r.ok) continue;
        const m = r.data;
        if (m && typeof m === 'object' && (m.worldbookVersion || m.scriptVersion)) {
          return {
            scriptVersion: m.scriptVersion ? String(m.scriptVersion) : '',
            worldbookVersion: m.worldbookVersion ? String(m.worldbookVersion) : '',
            minWorldbookVersion: m.minWorldbookVersion ? String(m.minWorldbookVersion) : ''
          };
        }
      } catch (e) { /* optional manifest */ }
    }
    return null;
  }

  let lastErr = '';
  // 1. Primary: GitHub Tags API
  try {
    const ghUrl = `https://api.github.com/repos/${repo}/tags?per_page=100`;
    const res = await fetchJsonWithTimeout(ghUrl, { headers: { Accept: 'application/vnd.github+json' } });
    if (res.ok) {
      const data = res.data;
      if (Array.isArray(data)) {
        const tags = data.map(t => t && t.name).filter(Boolean);
        const manifest = await fetchRemoteManifest(tags);
        const entry = { repo, checkedAt: nowMs, source: 'github', tags, manifest };
        writeRemoteTagsCache(storage, entry);
        return { ok: true, source: 'github', originSource: 'github', tags, manifest, checkedAt: nowMs, fromCache: false, error: '' };
      }
      lastErr = 'GitHub 标签格式异常';
    } else {
      lastErr = `GitHub HTTP ${res.status || 'ERR'}`;
    }
  } catch (e) {
    lastErr = (e && e.message) ? e.message : 'GitHub 请求失败';
  }

  // 2. Fallback: jsDelivr package version API
  try {
    const jsdUrl = `https://data.jsdelivr.com/v1/package/gh/${repo}`;
    const res = await fetchJsonWithTimeout(jsdUrl);
    if (res.ok) {
      const data = res.data;
      const tags = extractTagsFromJsdelivrPayload(data);
      if (tags.length) {
        const manifest = await fetchRemoteManifest(tags);
        const entry = { repo, checkedAt: nowMs, source: 'jsdelivr', tags, manifest };
        writeRemoteTagsCache(storage, entry);
        return { ok: true, source: 'jsdelivr', originSource: 'jsdelivr', tags, manifest, checkedAt: nowMs, fromCache: false, error: '' };
      }
      lastErr = 'jsDelivr 无可用版本标签';
    } else {
      lastErr = `jsDelivr HTTP ${res.status || 'ERR'}`;
    }
  } catch (e) {
    lastErr = (e && e.message) ? e.message : 'jsDelivr 请求失败';
  }

  return { ok: false, source: 'error', tags: [], manifest: null, checkedAt: nowMs, fromCache: false, error: lastErr || '版本检查失败' };
}

function evaluateUpdateState(params) {
  const p = params || {};
  const scriptSem = parseSemVer(p.scriptVersion || SCRIPT_VERSION) || parseSemVer(SCRIPT_VERSION);
  const loadedSem = parseSemVer(p.loadedRef) || scriptSem;
  const expectedWbSem = parseSemVer(p.worldbookVersion || (p.wbReport && p.wbReport.expectedWorldbook) || WORLDBOOK_VERSION)
    || parseSemVer(deriveWorldbookVersion(scriptSem));
  const minWbSem = parseSemVer(p.minWorldbookVersion || (p.wbReport && p.wbReport.minWorldbook) || MIN_WORLDBOOK_VERSION) || expectedWbSem;
  const wbReport = p.wbReport || inspectWorldbookCompatibility([], {
    scriptVersion: scriptSem.raw,
    worldbookVersion: expectedWbSem.raw,
    minWorldbookVersion: minWbSem.raw
  });
  const remoteRaw = p.remoteReport || null;
  const resolved = remoteRaw && remoteRaw.ok
    ? resolveRemoteVersionsFromTags(remoteRaw.tags, wbReport.installedWorldbook || expectedWbSem.raw, remoteRaw.manifest || null)
    : { tags: [], latestFrontend: null, latestWorldbook: null, minWorldbook: null, compatibleFrontend: null };

  const latestFrontend = resolved.latestFrontend;
  const latestWorldbook = resolved.latestWorldbook;
  const compatibleFrontend = resolved.compatibleFrontend;

  const hasFrontendUpdate = Boolean(latestFrontend && compareSemVer(latestFrontend, scriptSem) > 0);
  const hasCompatibleUpdate = Boolean(compatibleFrontend && compareSemVer(compatibleFrontend, scriptSem) > 0);
  const installedWbSem = wbReport.installedWorldbook ? parseSemVer(wbReport.installedWorldbook) : null;
  const effectiveWbForCompare = installedWbSem || expectedWbSem;
  const recommendedWorldbook = (latestWorldbook && expectedWbSem)
    ? (compareSemVer(latestWorldbook, expectedWbSem) >= 0 ? latestWorldbook : expectedWbSem)
    : (latestWorldbook || expectedWbSem);
  const hasWorldbookUpdate = Boolean(
    recommendedWorldbook && (
      (wbReport.status === 'wb_outdated' && !installedWbSem)
      || compareSemVer(recommendedWorldbook, effectiveWbForCompare) > 0
    )
  );

  const wbAnomaly = wbReport.status !== 'matched';
  const wbRepair = ['wb_conflict', 'wb_partial_disabled'].includes(wbReport.status);
  const explicitRepair = wbRepair || hasCompatibleUpdate || (hasFrontendUpdate && isSameMinorBranch(latestFrontend, loadedSem));
  const showRedDot = Boolean(explicitRepair);
  const badgeLevel = showRedDot ? 'red' : (remoteRaw && !remoteRaw.ok ? 'amber' : 'neutral');

  const reasons = [];
  if (wbAnomaly) reasons.push(wbReport.statusLabel);
  if (hasCompatibleUpdate) reasons.push(`适配新版 ${compatibleFrontend.tag}`);
  else if (hasFrontendUpdate) reasons.push(`最新前端 ${latestFrontend.tag}`);
  if (hasWorldbookUpdate && recommendedWorldbook) reasons.push(`最新世界书 ${recommendedWorldbook.tag}`);

  const latestWbDisplay = latestWorldbook
    ? (installedWbSem && compareSemVer(installedWbSem, latestWorldbook) > 0 ? `${latestWorldbook.tag}（本地更高，兼容）` : latestWorldbook.tag)
    : (installedWbSem && expectedWbSem && compareSemVer(installedWbSem, expectedWbSem) > 0 ? `${expectedWbSem.tag}（本地更高，兼容）` : expectedWbSem.tag);
  const latestFeDisplay = latestFrontend ? latestFrontend.tag : scriptSem.tag;
  const wbLine = `当前世界书：${wbReport.installedWorldbookLabel}（远端版本：${latestWbDisplay}）`;
  let worldbookUpdateHint = '';
  if (wbReport.status === 'matched') {
    const targetTag = (recommendedWorldbook && recommendedWorldbook.tag) || wbReport.expectedWorldbookTag || expectedWbSem.tag;
    const mergedBaseline = Boolean(expectedWbSem && compareSemVer(expectedWbSem, '2.2.4') >= 0);
    if (mergedBaseline && wbReport.bridgeState === 'legacy_standalone' && (hasWorldbookUpdate || Boolean(wbReport.legacyUpgradeHint))) {
      worldbookUpdateHint = `当前世界书（${wbReport.installedWorldbookLabel}）兼容运行；更新至最新世界书 ${targetTag} 即可消除旧版全局同步书。`;
    } else if (mergedBaseline && wbReport.bridgeState === 'missing_merged_slots') {
      worldbookUpdateHint = `当前世界书（${wbReport.installedWorldbookLabel}）未内置同步槽位；更新至最新世界书 ${targetTag} 即可消除旧版全局同步书。`;
    } else if (hasWorldbookUpdate && recommendedWorldbook) {
      worldbookUpdateHint = `当前世界书（${wbReport.installedWorldbookLabel}）兼容运行；已有新版世界书 ${recommendedWorldbook.tag} 可更新。`;
    } else if (wbReport.legacyUpgradeHint) {
      worldbookUpdateHint = wbReport.legacyUpgradeHint;
    }
  }

  let compatLine = '';
  if (wbReport.status === 'wb_outdated' && compatibleFrontend) {
    const sameAsRunning = compareSemVer(compatibleFrontend, scriptSem) === 0;
    compatLine = `适配当前世界书最新前端：${compatibleFrontend.tag}${sameAsRunning ? '（当前运行中）' : '（可热切换）'}`;
  } else if (compatibleFrontend) {
    compatLine = hasCompatibleUpdate
      ? `适配当前最新前端：${compatibleFrontend.tag}（可更新）`
      : `适配当前最新前端：${compatibleFrontend.tag}（已是最新）`;
  } else if (wbReport.installedWorldbook) {
    compatLine = `适配当前最新前端：${scriptSem.tag}（本地）`;
  } else {
    compatLine = `适配当前最新前端：${latestFeDisplay}`;
  }

  const scriptLine = `当前脚本：${scriptSem.tag} ｜ 最新前端：${latestFeDisplay}`;

  return {
    scriptVersion: scriptSem.raw,
    scriptTag: scriptSem.tag,
    worldbookVersion: expectedWbSem.raw,
    worldbookTag: expectedWbSem.tag,
    minWorldbookVersion: minWbSem.raw,
    minWorldbookTag: minWbSem.tag,
    wbReport,
    remoteOk: Boolean(remoteRaw && remoteRaw.ok),
    remoteSource: remoteRaw ? (remoteRaw.originSource || remoteRaw.source || '') : '',
    fromCache: Boolean(remoteRaw && remoteRaw.fromCache),
    checkedAt: remoteRaw ? Number(remoteRaw.checkedAt || 0) : 0,
    remoteError: remoteRaw && !remoteRaw.ok ? (remoteRaw.error || '') : '',
    latestFrontend,
    latestWorldbook,
    compatibleFrontend,
    hasFrontendUpdate,
    hasCompatibleUpdate,
    hasWorldbookUpdate,
    wbAnomaly,
    showRedDot,
    hasRedDot: showRedDot,
    badgeLevel,
    reasons,
    wbLine,
    worldbookUpdateHint,
    compatLine,
    scriptLine
  };
}

function getVersionState(opts = {}) {
  const report = evaluateUpdateState(opts);
  const dto = {
    scriptVersion: report.scriptVersion,
    worldbookVersion: report.wbReport?.installedWorldbook || report.worldbookVersion,
    minRequiredVersion: report.wbReport?.minWorldbook || report.minWorldbookVersion,
    remoteVersion: report.latestFrontend?.raw || null,
    status: report.wbReport?.status || (report.remoteOk ? 'checked' : 'unknown'),
    compatible: report.wbReport?.status === 'matched' || report.wbReport?.status === 'wb_outdated'
      ? report.wbReport.status === 'matched' : Boolean(report.compatibleFrontend),
    unversionedFallback: Boolean(report.wbReport && !report.wbReport.installedWorldbook
      && report.wbReport.installedWorldbookLabel === '旧版(未标版本)')
  };
  for (const value of Object.values(dto)) if (value && typeof value === 'object') Object.freeze(value);
  return Object.freeze(dto);
}

module.exports = {
  getVersionState,
  SCRIPT_VERSION,
  WORLDBOOK_VERSION,
  MIN_WORLDBOOK_VERSION,
  REMOTE_TAGS_CACHE_KEY,
  REMOTE_TAGS_CACHE_TTL_MS,
  parseSemVer,
  compareSemVer,
  deriveWorldbookVersion,
  resolveRemoteVersionsFromTags,
  extractEntryVersion,
  isBridgeEntry,
  inspectWorldbookCompatibility,
  readRemoteTagsCache,
  fetchRemoteVersionTags,
  evaluateUpdateState
};
