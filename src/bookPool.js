const { parseBookEntries, parseBookPublishSchedule, isBookPublishedToday, getBookIssueStatus, bookCatalogContentMode, bookCatalogHasReadingGain, bookCatalogIsPurchasable, bookCatalogEliteLocation, selectBookBinding } = require('./bookCatalog');
const { poolAdmMatchGeo } = require('./poolAdmission');
const { biomeLexScan, biomeLexResolve, biomeLexAffinity, REGION_BY_ID, SUBREGION_BY_ID } = require('./catalog/geoCatalog');
const { drawWithoutReplacement, rand01 } = require('./poolKernel');
const { BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT } = require('./injectionRegistry');
const { normalizeBookShopIntent } = require('./storageAdapter');
const { hostIsCompletedAssistant } = require('./chatMessageState');
const { readVisibleDossierText } = require('./dossierParser');

const bookPoolCivilizationModes = new Set(['city', 'sanctuary']);
const bookPoolCivilizationBiomes = new Set(['town', 'sanctum', 'city']);
const bookPoolShopMinCount = 3;
const bookPoolShopMaxCount = 5;
const bookPoolWildMinCount = 1;
const bookPoolWildMaxCount = 2;
const BOOK_JOURNAL_KEY = 'astaria_domain_book_journal_v1';
const BOOK_POOL_READ_TAG_RE = /<world_book_read\b[^>]*>([\s\S]*?)<\/world_book_read\s*>|&lt;world_book_read\b[^&]*&gt;([\s\S]*?)&lt;\/world_book_read\s*&gt;/gi;
const BOOK_POOL_ESCAPED_HIDDEN_RE = /&lt;(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|world_book_shop|book_shop_prompt|world_books|script|style)\b[^&]*&gt;[\s\S]*?&lt;\/(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|world_book_shop|book_shop_prompt|world_books|script|style)\s*&gt;/gi;
const bookPoolLostTomeRestriction = '限令：本书已失传，仅限书名、传闻或残迹提及（书店/报摊不可售卖，严禁虚构直接买到整本或原文全文复述）；玩家提起书名不代表在场 NPC 知道此书，除非公开定义中明确世人皆闻其名或剧情已有铺垫，否则旁人/NPC 默认不识此书，严禁借玩家提及顺口科普或全知接话。';

function bookPoolIsLostTome(entry) {
  return Boolean(entry && (entry.infoTier === '失传' || entry.directMentionOnly === true || entry.admission?.directMentionOnly === true));
}

function bookPoolCanWake(entry) {
  if (!entry || entry.enabled === false || entry.disabled || entry.refreshMode !== '按需唤醒') return false;
  if (entry.admission?.channel && entry.admission.channel !== 'impact_only') return false;
  if (bookPoolIsLostTome(entry)) return entry.admission?.directWakeEligible !== false;
  return entry.admission?.onDemandEligible !== false;
}

function bookPoolIsPeriodical(entry) {
  const schedule = String(entry?.publishSchedule ?? '').trim();
  return Boolean(
    entry?.isPeriodical
    || entry?.category === '文学民俗-期刊杂志'
    || (schedule && !/^(?:不适用|无|none|-|—)$/i.test(schedule))
  );
}

function bookPoolLocal(scope, site) {
  if (!scope?.declared || (scope.unrestricted && !scope.authoredGeo?.macroScopes?.length)) return false;
  if (!site) return false;
  if (!scope.places.length) return poolAdmMatchGeo(scope, site);
  // Locations can end in a venue (城-酒馆). Match whole path components, not
  // substrings of a macro name. A named city can prove its own parent even
  // where the engine deliberately supplies no broad subregion entitlement.
  const path = String(site.raw || '').split(/[-－—>＞/／,，、;；]+/).map(part => part.trim());
  const landmarkTerms = [...(site.landmarkTerms || []), ...path];
  const city = scope.places.find(place => landmarkTerms.includes(place.term));
  const exactParent = city?.parents.some(p => p.regionId === site.regionId && p.subRegionId === site.subRegionId);
  return poolAdmMatchGeo(scope, { ...site, landmarkTerms,
    geoScopeSubRegionId: exactParent && !scope.subRegionIds.length ? site.subRegionId : site.geoScopeSubRegionId });
}

function bookPoolMatchesFreshRegion(scope, site) {
  if (!scope?.declared) return false;
  if (scope.unrestricted) return true;
  if (!site || (!site.regionId && !site.subRegionId && !site.raw)) return true;
  if (bookPoolLocal(scope, site)) return true;
  if (!scope.places.length) return false;
  // For city-bound periodicals (e.g. 海雾周刊 / 钟摆评论), allow wild outskirts of the same subregion/region
  // to still see today's fresh issue in the codex without requiring a town venue.
  const siteRegion = site.regionId || '';
  const siteSub = site.subRegionId || '';
  const parents = scope.places.flatMap(place => Array.isArray(place?.parents) ? place.parents : []);
  if (siteSub && parents.some(parent => parent?.subRegionId === siteSub)) return true;
  if (!siteSub && siteRegion && (parents.some(parent => parent?.regionId === siteRegion) || scope.regionIds?.includes(siteRegion))) {
    return true;
  }
  return false;
}

function bookPoolEntryBiomeIds(entry) {
  const raw = Array.isArray(entry?.biomes) ? entry.biomes : [];
  const ids = [];
  for (const label of raw) {
    const id = biomeLexResolve(label);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function bookPoolSiteBiomeIds(site) {
  const ids = new Set();
  if (!site) return ids;
  const rawLists = [site.biomes, site.siteTags, site.tags, site.ecology?.biomes];
  for (const list of rawLists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const id = biomeLexResolve(item);
      if (id) ids.add(id);
    }
  }
  for (const text of [site.raw, site.safetyRaw, site.landmark?.name]) {
    if (!text) continue;
    for (const id of biomeLexScan(String(text))) ids.add(id);
  }
  // If no natural biome was directly provided on site, consult subregion/region tags so wild terrain
  // (e.g. grassland / desert / forest / mountain / coast) still aligns cleanly.
  const hasWild = [...ids].some(id => !bookPoolCivilizationBiomes.has(id));
  if (!hasWild) {
    const subTags = SUBREGION_BY_ID[site.subRegionId]?.tags || [];
    const regionTags = REGION_BY_ID[site.regionId]?.tags || [];
    for (const tag of [...subTags, ...regionTags]) {
      const id = biomeLexResolve(tag);
      if (id && !bookPoolCivilizationBiomes.has(id)) ids.add(id);
    }
  }
  return ids;
}

function bookPoolHasWildBiome(entry) {
  return bookPoolEntryBiomeIds(entry).some(id => !bookPoolCivilizationBiomes.has(id));
}

function bookPoolWildBiomeCompatible(entry, site) {
  const wildBiomes = bookPoolEntryBiomeIds(entry).filter(id => !bookPoolCivilizationBiomes.has(id));
  if (!wildBiomes.length) return false;
  const siteBiomes = bookPoolSiteBiomeIds(site);
  const siteWildBiomes = [...siteBiomes].filter(id => !bookPoolCivilizationBiomes.has(id));
  if (siteWildBiomes.length) {
    return wildBiomes.some(id => siteBiomes.has(id));
  }
  return true;
}

function bookPoolSiteFromSnapshot(snapshot, envView) {
  const envLoc = envView?.location || snapshot?.environment?.location || null;
  const snapLoc = snapshot?.location || null;
  const regionId = snapLoc?.regionId || envLoc?.regionId || snapshot?.currentRegion?.id || '';
  const subRegionId = snapLoc?.subRegionId || envLoc?.subRegionId || snapshot?.currentSubRegion?.id || '';
  const raw = snapLoc?.raw || envLoc?.raw || '';
  const landmark = snapLoc?.landmark || envLoc?.landmark || null;
  const gateMode = envView?.ecology?.gateMode || snapshot?.environment?.ecology?.gateMode || snapLoc?.gateMode || null;
  const siteTags = envLoc?.siteTags || snapLoc?.siteTags || envLoc?.tags || snapLoc?.tags || null;
  const biomes = envView?.ecology?.biomes || snapLoc?.biomes || envLoc?.biomes || null;
  if (!regionId && !subRegionId && !raw && !gateMode) return null;
  const landmarkTerms = [landmark?.name, ...(landmark?.aliases || []), snapLoc?.city, snapLoc?.siteName, envLoc?.city, envLoc?.siteName].filter(Boolean);
  return {
    ...(envLoc || {}),
    ...(snapLoc || {}),
    regionId,
    subRegionId,
    raw,
    ...(landmark ? { landmark } : {}),
    ...(gateMode ? { gateMode } : {}),
    ...(Array.isArray(siteTags) ? { siteTags } : {}),
    ...(Array.isArray(biomes) ? { biomes } : {}),
    ...(landmarkTerms.length ? { landmarkTerms } : {})
  };
}

function bookPoolIssueBrief(schedule, calendarState, issueStatus) {
  const clean = String(schedule ?? '').trim();
  if (!clean || /^(?:不适用|无|none|-|—)$/i.test(clean)) return '';
  const status = issueStatus || getBookIssueStatus(clean, calendarState);
  const parts = [`更新日：${clean}`];
  if (status?.isPublishedToday) {
    parts.push('今日已出最新一期');
  } else if (status?.pendingToday) {
    parts.push(status.releaseClock ? `今日${status.releaseClock}更新（当前暂未更新）` : '今日暂未更新');
  }
  return parts.join('｜');
}

// Scope is a hard gate for topical matches only. Never infer a settlement from
// a regional tag: the environment kernel already resolved the actual leaf.
function bookPoolRankWake(entry, direct, { site = {}, calendarState } = {}) {
  if (!bookPoolCanWake(entry)) return null;
  const lostTome = bookPoolIsLostTome(entry);
  if (lostTome && !direct) return null;
  const scope = entry.geoScope;
  const local = bookPoolLocal(scope, site);
  const periodical = !lostTome && bookPoolIsPeriodical(entry);
  const civilized = bookPoolCivilizationModes.has(site.gateMode);
  const wild = site.gateMode === 'wild';
  const wildAllowed = !periodical && (!wild || bookPoolWildBiomeCompatible(entry, site));
  if (!direct) {
    if (!local) return null;
    if (periodical && !civilized) return null;
    if (!periodical && wild && !wildAllowed) return null;
  }
  const issueStatus = !lostTome && entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null;
  const today = Boolean(issueStatus?.isPublishedToday);
  const biomes = [...bookPoolSiteBiomeIds(site)];
  if (civilized) biomes.push('city');
  const affinity = biomeLexAffinity(entry.biomes, biomes);
  const specificity = !local ? 0 : scope?.places?.length ? 3 : scope?.subRegionIds?.length ? 2 : scope?.unrestricted ? 0 : 1;
  const score = (entry.rarityWeight ?? 0) * affinity + specificity * 0.1 + (today ? 0.5 : 0);
  const referenceOnly = lostTome || !local || (periodical && !civilized) || (!periodical && wild && !wildAllowed);
  return { score, today, issueStatus, periodical, referenceOnly, lostTome };
}

function bookPoolIsEntryReadEligibleType(entry) {
  const mode = bookCatalogContentMode(entry);
  return mode === 'fixed_canon' || mode === 'improvisable';
}

function bookPoolChapterTitlesLine(entry, scalar = v => String(v ?? '')) {
  if (bookCatalogContentMode(entry) !== 'fixed_canon') return '';
  const titles = (Array.isArray(entry?.chapters) ? entry.chapters : [])
    .map(ch => scalar(String(ch?.title || '').trim()))
    .filter(Boolean);
  return titles.join('｜');
}

function bookPoolFormatReadingGainLine(entry, alreadyRead = false, scalar = v => String(v ?? '')) {
  if (!bookCatalogHasReadingGain(entry)) return '';
  const gain = scalar(String(entry.readingGain || '').replace(/\s+/g, ' ').trim());
  if (!gain) return '';
  if (alreadyRead) {
    return `已读领悟留存：${gain}（角色此前已读过此书，仅作既有认知与交涉底色，勿重复描写初次读完的顿悟或重复结算收益，严禁越权直写宿主 stat_data 变量）`;
  }
  return `首次阅读收获：${gain}（仅在角色实际翻阅内文后自然融入叙事认知、谈资或心境，严禁未读先知，严禁越权直写宿主 stat_data 未授权属性或物品变量）`;
}

function bookPoolInventoryMatchedEntries(books, inventoryItems) {
  const rows = Array.isArray(books) ? books : [];
  const inventory = Array.isArray(inventoryItems) ? inventoryItems : [];
  if (!rows.length || !inventory.length) return [];
  const invRawSet = new Set();
  const invNormSet = new Set();
  for (const item of inventory) {
    const raw = String(item || '').trim();
    if (!raw) continue;
    invRawSet.add(raw);
    const norm = bookPoolNormalizeTitleKey(raw);
    if (norm) invNormSet.add(norm);
  }
  if (!invRawSet.size && !invNormSet.size) return [];
  const out = [];
  for (const entry of rows) {
    if (!entry || entry.disabled || entry.enabled === false) continue;
    const names = [entry.name, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].filter(Boolean);
    if (names.some(n => invRawSet.has(n) || invNormSet.has(bookPoolNormalizeTitleKey(n)))) {
      out.push(entry);
    }
  }
  return out;
}

function bookPoolIsEntryOwned(entry, { journalState, inventoryItems } = {}) {
  if (!entry || !entry.id) return false;
  const id = String(entry.id);
  if (journalState && (
    journalState.acquired?.[id]
    || journalState.unlocked?.[id]
    || (Array.isArray(journalState.seen) && journalState.seen.includes(id))
  )) {
    return true;
  }
  return bookPoolInventoryMatchedEntries([entry], inventoryItems).length > 0;
}

function bookPoolParseReadTags(rawText, catalog) {
  if (typeof rawText !== 'string' || !rawText) return [];
  const rows = Array.isArray(catalog)
    ? catalog
    : (Array.isArray(catalog?.books) ? catalog.books : (Array.isArray(catalog?.all) ? catalog.all : []));
  const eligible = rows.filter(bookPoolIsEntryReadEligibleType);
  if (!eligible.length) return [];
  const byNorm = new Map();
  for (const entry of eligible) {
    const keys = [entry.name, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].filter(Boolean);
    for (const key of keys) {
      const norm = bookPoolNormalizeTitleKey(key);
      if (norm && !byNorm.has(norm)) byNorm.set(norm, entry);
    }
  }
  if (!byNorm.size) return [];
  const preCleaned = rawText.replace(BOOK_POOL_ESCAPED_HIDDEN_RE, ' ');
  const visible = readVisibleDossierText(preCleaned, false, { preserveDisclosureTags: true });
  if (!visible) return [];
  const matched = [];
  const seenIds = new Set();
  const pushHit = candidate => {
    const norm = bookPoolNormalizeTitleKey(candidate);
    if (!norm) return false;
    const entry = byNorm.get(norm);
    if (!entry) return false;
    if (!seenIds.has(entry.id)) {
      seenIds.add(entry.id);
      matched.push(entry);
    }
    return true;
  };
  for (const m of visible.matchAll(BOOK_POOL_READ_TAG_RE)) {
    const rawBody = String(m[1] ?? m[2] ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[a-z][\w-]*\b[^>]*>/gi, '')
      .replace(/&nbsp;|&#160;|&#x0*a0;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')
      .trim();
    if (!rawBody) continue;
    for (const line of rawBody.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      if (pushHit(line)) continue;
      const bracketed = [...line.matchAll(/《([^《》\r\n]{1,60})》/g)].map(x => x[1]);
      if (bracketed.length) {
        for (const t of bracketed) pushHit(t);
        continue;
      }
      for (const token of line.split(/[、，,;；｜|]/u)) pushHit(token);
    }
  }
  return matched;
}

function bookPoolRenderWake(hit, { site, occultEnabled, scalar = v => String(v ?? ''), calendarState, journalState, inventoryItems } = {}) {
  const { entry, rank } = hit;
  const name = scalar(entry.name);
  const rawPublic = String(entry.publicSummary ?? '').split('；')[0].trim();
  const summary = scalar(rawPublic);
  if (!name || !summary) return '';
  const rawOccult = String(entry.occultNote ?? '').trim();
  const note = occultEnabled && rawOccult && !/^(?:无|暂无|无固定|不限|未知|N\/A)$/i.test(rawOccult) ? scalar(rawOccult) : '';
  if (rank?.lostTome || bookPoolIsLostTome(entry)) {
    return [
      `【书籍｜${name}】${scalar(entry.category)}｜失传`,
      bookPoolLostTomeRestriction,
      `核心定义：${summary}`,
      note && `性质与神秘学定性：${note}`
    ].filter(Boolean).join('\n');
  }
  const binding = selectBookBinding(entry, site);
  const rawSchedule = scalar(entry.publishSchedule);
  const schedule = rawSchedule && !/^(?:不适用|无|none|-|—)$/i.test(rawSchedule) ? rawSchedule : '';
  const issueStatus = rank.issueStatus || (schedule ? getBookIssueStatus(schedule, calendarState) : null);
  const effectiveStatus = issueStatus ? { ...issueStatus, isPublishedToday: Boolean(rank.today || issueStatus.isPublishedToday) } : null;
  const issueBrief = schedule ? bookPoolIssueBrief(schedule, calendarState, effectiveStatus) : '';
  const restriction = rank.referenceOnly
    ? (rank.periodical
      ? '限令：当前不在该刊流通地或处于野外，不得虚构当地报摊售卖。'
      : '限令：当前不在该书流通或可偶遇范围，不得虚构当地售卖或实物偶遇。')
    : '';
  const contentMode = bookCatalogContentMode(entry);
  const chapterLine = contentMode === 'fixed_canon' ? bookPoolChapterTitlesLine(entry, scalar) : '';
  const isOwned = bookPoolIsEntryOwned(entry, { journalState, inventoryItems });
  const alreadyRead = Boolean(journalState?.readApplied?.[entry.id]);
  const gainLine = isOwned ? bookPoolFormatReadingGainLine(entry, alreadyRead, scalar) : '';
  const readLightRule = (!rank.referenceOnly || isOwned)
    ? `翻阅点亮：仅当角色在场实际持有、借阅或翻开本书时，于正文末尾输出 <world_book_read>${name}</world_book_read>（仅口头谈及书名时禁出）。`
    : '';
  return [
    `【书籍｜${name}】${scalar(entry.category)}｜${scalar(entry.infoTier)}${issueBrief ? `｜${scalar(issueBrief)}` : ''}`,
    restriction,
    binding && `装帧：${scalar(binding.name)}（${scalar(binding.quality)}）${binding.appearance ? `｜${scalar(binding.appearance)}` : ''}`,
    `核心定义：${summary}`,
    chapterLine && `章节目录（禁现编卷章正文或伪造引句）：${chapterLine}`,
    gainLine,
    note && `性质与神秘学定性：${note}`,
    readLightRule
  ].filter(Boolean).join('\n');
}

function bookPoolCivilizationBiomeCompatible(entry) {
  const biomes = bookPoolEntryBiomeIds(entry);
  return !biomes.length || biomes.some(id => bookPoolCivilizationBiomes.has(id));
}

function bookPoolEliteCollectionCompatible(entry) {
  if (!entry || entry.infoTier !== '典藏') return false;
  return bookPoolCivilizationBiomeCompatible(entry);
}

function bookPoolListShopCandidates(catalog, site, { mutedIds = [], excludeIds = [] } = {}) {
  const rows = Array.isArray(catalog?.enabled) ? catalog.enabled : (Array.isArray(catalog?.books) ? catalog.books : []);
  if (!rows.length || !site) return [];
  const civilized = bookPoolCivilizationModes.has(site.gateMode);
  const wild = site.gateMode === 'wild';
  if (!civilized && !wild) return [];
  const elite = civilized && bookCatalogEliteLocation(site);
  const muted = new Set((mutedIds || []).map(String));
  const excluded = new Set((excludeIds || []).map(String));
  return rows.filter(entry => {
    if (!entry || entry.disabled || entry.enabled === false) return false;
    if (entry.infoTier === '失传') return false;
    if (String(entry.refreshMode ?? '').includes('仅图鉴')) return false;
    if (muted.has(String(entry.id)) || muted.has(String(entry.codexId || ''))) return false;
    if (excluded.has(String(entry.id)) || excluded.has(String(entry.codexId || ''))) return false;
    if (!String(entry.name || '').trim() || !String(entry.publicSummary || '').trim()) return false;
    if (!bookPoolLocal(entry.geoScope, site)) return false;
    if (civilized) {
      return (bookCatalogIsPurchasable(entry) && bookPoolCivilizationBiomeCompatible(entry))
        || (elite && bookPoolEliteCollectionCompatible(entry));
    }
    return !bookPoolIsPeriodical(entry) && bookPoolWildBiomeCompatible(entry, site);
  });
}

function bookPoolSelectShopCatalog({
  catalog,
  site,
  calendarState,
  seed = 'astaria-default',
  msgId = 0,
  mutedIds = [],
  excludeIds = [],
  minCount,
  maxCount
} = {}) {
  const candidates = bookPoolListShopCandidates(catalog, site, { mutedIds, excludeIds });
  if (!candidates.length) return [];
  const isWild = site?.gateMode === 'wild';
  const defaultMin = isWild ? bookPoolWildMinCount : bookPoolShopMinCount;
  const defaultMax = isWild ? bookPoolWildMaxCount : bookPoolShopMaxCount;
  const effMin = Number.isInteger(minCount) ? minCount : defaultMin;
  const effMax = Number.isInteger(maxCount) ? maxCount : defaultMax;
  const lower = Math.max(1, Math.min(effMin, effMax));
  const upper = Math.max(lower, effMax);
  const drawSeed = `${seed}|book-shop|${isWild ? 'wild' : 'city'}|${site?.regionId || 'unknown'}|${site?.subRegionId || 'macro'}|${calendarState?.totalDays ?? 0}|${calendarState?.periodIndex ?? 0}|${msgId ?? 0}`;
  const targetCount = candidates.length <= lower
    ? candidates.length
    : Math.min(candidates.length, lower + Math.floor(rand01(`${drawSeed}|count`) * (upper - lower + 1)));

  const civilized = bookPoolCivilizationModes.has(site?.gateMode);
  const weighted = candidates.map(entry => {
    const issueStatus = entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null;
    const baseWeight = Number.isFinite(entry.rarityWeight) && entry.rarityWeight > 0
      ? Math.max(0.05, entry.rarityWeight)
      : 0.5;
    const freshBoost = issueStatus?.isPublishedToday ? 1.5 : 1;
    const isEliteRare = civilized && !bookCatalogIsPurchasable(entry) && entry.infoTier === '典藏';
    return {
      entry,
      issueStatus,
      isEliteRare,
      weight: baseWeight * freshBoost * (isEliteRare ? 0.25 : 1)
    };
  });
  const drawn = drawWithoutReplacement(weighted, targetCount, index => rand01(`${drawSeed}|draw|${index}`)).draws;
  if (!civilized) return drawn;
  // Cap elite 典藏混入 to at most 1 book per turn in city/sanctuary.
  let rareSeen = 0;
  const kept = [];
  for (const item of drawn) {
    if (item.isEliteRare) {
      if (rareSeen >= 1) continue;
      rareSeen++;
    }
    kept.push(item);
  }
  if (kept.length < targetCount) {
    const keptIds = new Set(kept.map(i => i.entry?.id));
    const standardRest = weighted.filter(w => !w.isEliteRare && !keptIds.has(w.entry?.id));
    if (standardRest.length) {
      const fill = drawWithoutReplacement(standardRest, Math.min(targetCount - kept.length, standardRest.length),
        index => rand01(`${drawSeed}|fill|${index}`)).draws;
      kept.push(...fill);
    }
  }
  return kept;
}

function bookPoolRenderShopCatalog({ items = [], site, calendarState } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const isWild = site?.gateMode === 'wild';
  const lines = items.map(item => {
    const entry = item.entry || item;
    const binding = selectBookBinding(entry, site);
    const issueStatus = item.issueStatus || (entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null);
    const issueBrief = entry.publishSchedule ? bookPoolIssueBrief(entry.publishSchedule, calendarState, issueStatus) : '';
    const summary = String(entry.publicSummary || '').replace(/\s+/g, ' ').trim();
    const bindingText = binding ? `${binding.name}（${binding.quality}）` : '常规装帧（普通）';
    const parts = [`《${entry.name}》`, bindingText];
    if (issueBrief) parts.push(issueBrief);
    if (summary) parts.push(summary);
    return `- ${parts.join('｜')}`;
  });
  const header = isWild
    ? `以下为当前野外区域可偶遇或翻寻的典籍书卷（${lines.length} 册，仅作遗迹翻查、前人遗物或旅途交换参考，平时赶路或战斗勿强行插入）：`
    : `以下为当前城镇/圣地书店与报摊在架可购书目（${lines.length} 册，仅作书架陈列与选购参考）：`;
  const triggerRule = '情景指令：仅当正文自然出现逛书店/书摊、翻查藏书/遗迹书卷或交换书籍时，在正文末尾输出 <world_book_shelf>场景名</world_book_shelf>（仅限上述白名单书目，切勿虚构名单外书名；未涉及翻书/购书/换书时勿输出此标签）；若角色当场购得或拾起其中某册并翻开阅读，另在末尾输出 <world_book_read>书名</world_book_read>（未实际到手翻阅时禁出）。';
  return `<world_book_shop>\n${header}\n${lines.join('\n')}\n${triggerRule}\n</world_book_shop>`;
}

function bookPoolFindEntry(catalog, intent) {
  if (!catalog || !intent) return null;
  const all = Array.isArray(catalog.books) ? catalog.books : [];
  const keys = [intent.entryId, intent.id, intent.codexId, intent.name].filter(Boolean).map(String);
  for (const key of keys) {
    if (catalog.byId?.[key]) return catalog.byId[key];
    const hit = all.find(entry => entry && (entry.id === key || entry.codexId === key || entry.name === key));
    if (hit) return hit;
  }
  return null;
}

function bookPoolBuildShopIntent({ intent, catalog, site, calendarState, journalState } = {}) {
  const empty = { text: '', blocked: false, fulfillable: false, firstGainInjected: false, entry: null, mode: '' };
  const normalized = normalizeBookShopIntent(intent);
  if (!normalized) return empty;
  const entry = bookPoolFindEntry(catalog, normalized);
  if (!entry || !bookPoolIsEntryReadEligibleType(entry)) return empty;
  const isPickup = normalized.mode === 'pickup';
  if (!isPickup && !bookCatalogIsPurchasable(entry)) return empty;
  const periodical = bookPoolIsPeriodical(entry);
  const mode = isPickup ? 'pickup' : (normalized.mode === 'latest' && periodical ? 'latest' : 'buy');
  const binding = selectBookBinding(entry, site);
  const bindingText = binding ? `${binding.name}（${binding.quality}）` : '常规装帧（普通）';
  const local = site ? bookPoolLocal(entry.geoScope, site) : true;
  const civilized = site ? bookPoolCivilizationModes.has(site.gateMode) : true;
  const issueStatus = entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null;
  const issueBrief = entry.publishSchedule ? bookPoolIssueBrief(entry.publishSchedule, calendarState, issueStatus) : '';
  const summary = String(entry.publicSummary || '').replace(/\s+/g, ' ').trim();

  const lines = [
    mode === 'pickup'
      ? `玩家意图：下一轮在当前场景拾取并翻阅《${entry.name}》。`
      : mode === 'latest'
        ? `玩家意图：下一轮向书商/报摊询问《${entry.name}》的最新一期。`
        : `玩家意图：下一轮前往书店/书摊选购《${entry.name}》。`,
    `${mode === 'pickup' ? '书卷装帧外观' : '当地在售装帧'}：${bindingText}${binding?.appearance ? `（${binding.appearance}）` : ''}`
  ];
  if (issueBrief) lines.push(`刊期状态：${issueBrief}`);
  if (summary) lines.push(`核心定义：${summary}`);

  let blocked = false;
  let firstGainInjected = false;
  if (mode === 'pickup') {
    if (site && !local) {
      blocked = true;
      lines.push('场景限制：当前地域不在该书卷可偶遇或馆藏范围，不得虚构就地拾得此书。');
    } else if (site && site.gateMode === 'wild' && !bookPoolWildBiomeCompatible(entry, site)) {
      blocked = true;
      lines.push('场景限制：当前野外地貌不在该书卷可偶遇范围，不得虚构就地拾得此书。');
    }
  } else if (periodical && !civilized) {
    blocked = true;
    lines.push('场景限制：当前位于野外（非城镇/非圣地），附近无报摊或书店，不得虚构当地报摊售卖；请提示待回城后再行购买。');
  } else if (!civilized) {
    blocked = true;
    lines.push('场景限制：当前位于野外（非城镇/非圣地），附近无书店，不得虚构就地书店售卖；请提示待回城后再前往选购。');
  } else if (!local) {
    blocked = true;
    lines.push('场景限制：当前地域不在该书常规流通范围，不得虚构当地报摊或书店现货常售；书商可表示暂缺或需跨区调货。');
  } else if (periodical && issueStatus?.pendingToday) {
    blocked = true;
    lines.push(`刊期提醒：今日尚早（${issueStatus.releaseClock ? `${issueStatus.releaseClock}起` : '稍晚'}才出新刊），最新一期暂未上架，可先购上期或稍后再来。`);
  }

  if (!blocked) {
    const contentMode = bookCatalogContentMode(entry);
    if (contentMode === 'fixed_canon') {
      const chapterLine = bookPoolChapterTitlesLine(entry);
      if (chapterLine) lines.push(`章节目录（仅作翻阅锚点）：${chapterLine}`);
    }
    if (bookCatalogHasReadingGain(entry)) {
      const alreadyRead = Boolean(journalState?.readApplied?.[entry.id]);
      const gainLine = bookPoolFormatReadingGainLine(entry, alreadyRead);
      if (gainLine) {
        lines.push(gainLine);
        firstGainInjected = !alreadyRead;
      }
    }
    if (contentMode === 'fixed_canon') {
      lines.push(`防幻觉与点亮指令：${mode === 'pickup' ? '自然承接角色拾取与检视封面的动作；' : ''}本书含固定正文章节，实际到手翻开时仅描写装帧触感、表层主旨与卷名印象，严禁现编具体段落情节或伪造原文引句，未深入研读前勿剧透暗线，并在正文末尾输出 <world_book_read>${entry.name}</world_book_read> 点亮图鉴真本。`);
    } else if (periodical) {
      lines.push(`叙事引导：自然安排进店${mode === 'latest' ? '询问新刊与' : ''}购阅，允许结合当地城市与当日时事现编本期版面报道，勿提前剧透暗线；实际购得翻阅时在正文末尾输出 <world_book_read>${entry.name}</world_book_read>。`);
    } else {
      lines.push(`叙事引导：${mode === 'pickup' ? '自然承接角色拾取、检视封面与翻阅表层内容的动作' : '自然安排进店询价与翻看外观'}，勿提前剧透暗线；实际到手翻阅时在正文末尾输出 <world_book_read>${entry.name}</world_book_read>。`);
    }
  }

  return {
    text: `<book_shop_prompt>\n${lines.join('\n')}\n</book_shop_prompt>`,
    blocked,
    fulfillable: !blocked,
    firstGainInjected,
    entry,
    mode
  };
}

function bookPoolRenderShopIntent(opts = {}) {
  return bookPoolBuildShopIntent(opts).text;
}

function bookPoolNormalizeTitleKey(raw) {
  const s = String(raw || '').normalize('NFKC').trim();
  if (!s) return '';
  return s
    .replace(/^[《〈「『【\[("'“‘]+|[》〉」』】\]"'”’]+$/gu, '')
    .replace(/\s*(?:[×xX*]\s*\d+|（[^）]*）|\([^)]*\))\s*$/u, '')
    .replace(/^[《〈「『【\[("'“‘]+|[》〉」』】\]"'”’]+$/gu, '')
    .replace(/\s+/g, '')
    .trim();
}

function bookPoolEvaluateShopTurn({
  catalog,
  site,
  calendarState,
  journalState = null,
  seed = 'astaria-default',
  msgId = 0,
  mutedIds = [],
  bookShopIntent = null,
  intentConsuming = false
} = {}) {
  const normalizedIntent = normalizeBookShopIntent(bookShopIntent);
  const intentEntry = normalizedIntent ? bookPoolFindEntry(catalog, normalizedIntent) : null;
  const builtIntent = bookPoolBuildShopIntent({ intent: normalizedIntent, catalog, site, calendarState, journalState });
  const rawIntentText = builtIntent.text;
  const shopIntentText = intentConsuming ? '' : rawIntentText;
  const excludeIds = intentEntry && shopIntentText ? [intentEntry.id, intentEntry.codexId].filter(Boolean) : [];
  const eligibleSite = Boolean(site && (bookPoolCivilizationModes.has(site.gateMode) || site.gateMode === 'wild'));
  const picked = eligibleSite
    ? bookPoolSelectShopCatalog({ catalog, site, calendarState, seed, msgId, mutedIds, excludeIds })
    : [];
  const shopCatalogText = picked.length
    ? bookPoolRenderShopCatalog({ items: picked, site, calendarState })
    : '';
  const shopPrompt = [shopIntentText, shopCatalogText].filter(Boolean).join('\n\n');
  return {
    shopPickedIds: picked.map(item => item.entry?.id).filter(Boolean),
    shopPickedNames: picked.map(item => item.entry?.name).filter(Boolean),
    intentConsumed: Boolean(rawIntentText),
    intentFulfillable: Boolean(rawIntentText && builtIntent.fulfillable),
    firstGainInjected: Boolean(rawIntentText && builtIntent.firstGainInjected),
    activeIntent: Boolean(rawIntentText) && normalizedIntent && intentEntry
      ? {
          entryId: intentEntry.id,
          mode: builtIntent.mode || normalizedIntent.mode,
          requestedAtFloor: normalizedIntent.requestedAtFloor,
          fulfillable: Boolean(builtIntent.fulfillable)
        }
      : null,
    shopIntentText,
    shopCatalogText,
    shopPrompt
  };
}

const BOOK_POOL_VGL = Object.freeze({
  label: '书籍', passive: true, manualCue: false, quotaBucket: 'book', capKey: 'capBook', cap: 2, hardCap: 2,
  receiptSlot: 'book', rankWake: bookPoolRankWake, renderPassive: bookPoolRenderWake,
  wrapPassive: lines => ['<world_books>', '仅作谈资或阅读参考，不代表已获取；未辨认时只描述外观。', ...lines, '</world_books>'].join('\n')
});

function bookPoolCatalog(entries) {
  return { all: entries, books: entries, enabled: entries.filter(entry => entry.enabled),
    byId: Object.fromEntries(entries.map(entry => [entry.id, entry])) };
}

function createBookJournalPersistence() {
  return {
    storageMode: 'namespaced',
    journalKey: BOOK_JOURNAL_KEY,
    initialState: () => ({ seen: [], unlocked: {}, acquired: {}, readApplied: {} }),
    journalReducer: (state, event) => {
      const base = state && typeof state === 'object' ? state : { seen: [], unlocked: {}, acquired: {}, readApplied: {} };
      if (!event || event.domain !== 'book' || !event.entryId || !Number.isSafeInteger(event.floor)) return base;
      const entryId = String(event.entryId);
      const op = String(event.op || 'acquire');
      const prevSeen = Array.isArray(base.seen) ? base.seen : [];
      const prevUnlocked = { ...(base.unlocked || {}) };
      const prevAcquired = { ...(base.acquired || {}) };
      const prevReadApplied = { ...(base.readApplied || {}) };
      if (op === 'read_gain') {
        if (!Object.hasOwn(prevReadApplied, entryId)) {
          prevReadApplied[entryId] = { floor: event.floor, ...(event.source ? { source: event.source } : {}) };
        }
        return { seen: prevSeen, unlocked: prevUnlocked, acquired: prevAcquired, readApplied: prevReadApplied };
      }
      const seen = prevSeen.includes(entryId) ? prevSeen : [...prevSeen, entryId];
      if (!Object.hasOwn(prevUnlocked, entryId)) {
        prevUnlocked[entryId] = { floor: event.floor, source: event.source || event.op || 'story', mode: event.mode || '' };
      }
      prevAcquired[entryId] = true;
      return { seen, unlocked: prevUnlocked, acquired: prevAcquired, readApplied: prevReadApplied };
    }
  };
}

function createBookDomain() {
  return {
    id: 'book', label: '书籍', version: 1, capabilities: ['wakeCatalog', 'bookShop'], skipSamplingInPureChassis: true,
    worldbook: { includeDisabled: true, parseEntries: rows => bookPoolCatalog(parseBookEntries(rows)) },
    persistence: createBookJournalPersistence(),
    vglDomain: BOOK_POOL_VGL, injectionSlot: BOOK_INJECTION_SLOT, extraInjectionSlots: [BOOK_SHOP_SLOT],
    evaluate: ({ catalog, poolPolicy, snapshot, envView, turnCtx, signalCtx, history, journalState }) => {
      const mutedIds = poolPolicy.mutedIds || [];
      const site = bookPoolSiteFromSnapshot(snapshot, envView);
      const calendarState = envView?.time || snapshot?.time || null;
      const bookShopIntent = signalCtx?.bookShopIntent || turnCtx?.bookShopIntent || null;
      const normalizedIntent = normalizeBookShopIntent(bookShopIntent);
      const currentMsgId = Number.isSafeInteger(turnCtx?.msgId) ? turnCtx.msgId : 0;
      const isUserTurn = Boolean(turnCtx?.isUserTurn);
      const isCompletedAssistant = Boolean(turnCtx?.isCompletedAssistant);
      const intentConsuming = Boolean(
        isCompletedAssistant && normalizedIntent &&
        Number.isSafeInteger(normalizedIntent.requestedAtFloor) &&
        currentMsgId > normalizedIntent.requestedAtFloor
      );
      const seed = snapshot?.seed || envView?.seed || turnCtx?.seed || 'astaria-default';
      const nextTargetFloor = isUserTurn
        ? currentMsgId + 1
        : (isCompletedAssistant ? currentMsgId + 2 : currentMsgId);
      const shop = bookPoolEvaluateShopTurn({
        catalog,
        site,
        calendarState,
        journalState,
        seed,
        msgId: nextTargetFloor,
        mutedIds,
        bookShopIntent,
        intentConsuming
      });
      const books = Array.isArray(catalog?.books) ? catalog.books : [];
      const inventoryMatched = bookPoolInventoryMatchedEntries(books, turnCtx?.statData?.inventoryItems);
      const ownedIds = [...new Set([
        ...Object.keys(journalState?.acquired || {}).filter(k => journalState.acquired[k]),
        ...Object.keys(journalState?.unlocked || {}).filter(k => journalState.unlocked[k]),
        ...(Array.isArray(journalState?.seen) ? journalState.seen : []),
        ...inventoryMatched.map(entry => entry.id)
      ])].filter(id => bookPoolIsEntryReadEligibleType(catalog?.byId?.[id]));
      const localWakeEligibleIds = books
        .filter(entry => bookPoolIsEntryReadEligibleType(entry) && bookPoolRankWake(entry, true, { site: site || {}, calendarState })?.referenceOnly === false)
        .map(entry => entry.id);

      const mode = site?.gateMode === 'wild' ? 'wild' : (bookPoolCivilizationModes.has(site?.gateMode) ? 'city' : '');
      const siteName = String(site?.landmark?.name || site?.raw || '');
      const nextFulfillableIntentId = (!intentConsuming && shop.intentFulfillable && shop.activeIntent?.entryId)
        ? shop.activeIntent.entryId
        : null;
      const nextShopFirstGainIds = (!intentConsuming && shop.firstGainInjected && shop.activeIntent?.entryId)
        ? [shop.activeIntent.entryId]
        : [];
      const nextShelfIds = [...new Set([
        ...(Array.isArray(shop.shopPickedIds) ? shop.shopPickedIds : []),
        ...(nextFulfillableIntentId ? [nextFulfillableIntentId] : [])
      ])];
      const nextShopRecord = {
        targetFloor: nextTargetFloor,
        shelfIds: nextShelfIds,
        fulfillableIntentId: nextFulfillableIntentId,
        ...(nextShopFirstGainIds.length ? { firstGainIds: nextShopFirstGainIds } : {}),
        mode,
        siteName
      };

      const histRows = Array.isArray(signalCtx?.bookHistory)
        ? signalCtx.bookHistory
        : (Array.isArray(history) ? history : []);
      const existingSameFloor = histRows.find(row =>
        Number(row?.msgId) === currentMsgId && row?.generated === true && Array.isArray(row?.domains?.book?.shelfIds)
      );
      let floorRecord;
      let effectiveActiveIntent = shop.activeIntent;
      let handedWokenIds = [];
      let handedFirstGainIds = [];
      let curShopFirstGainIds = [];
      let hasHandedNextShop = false;
      let floorFrozenReadEligibleIds = null;

      if (existingSameFloor) {
        floorFrozenReadEligibleIds = Array.isArray(existingSameFloor.domains.book.readEligibleIds)
          ? existingSameFloor.domains.book.readEligibleIds.slice()
          : null;
        // Freeze already-generated floor's shelfIds/order during same-floor syncLatest (e.g. clicking 购入).
        floorRecord = {
          shelfIds: existingSameFloor.domains.book.shelfIds.slice(),
          ...(floorFrozenReadEligibleIds ? { readEligibleIds: floorFrozenReadEligibleIds } : {}),
          mode: String(existingSameFloor.domains.book.mode || mode),
          siteName: String(existingSameFloor.domains.book.siteName || siteName),
          nextShop: nextShopRecord
        };
      } else if (isCompletedAssistant) {
        // Align AI reply floor whitelist with the exact prompt injected at sender floor U (or prior turn A-2).
        let handed = null;
        for (let i = histRows.length - 1; i >= 0; i--) {
          const row = histRows[i];
          if (!row || !(Number(row.msgId) < currentMsgId)) continue;
          const ns = row.domains?.book?.nextShop;
          if (ns && Array.isArray(ns.shelfIds) && ns.targetFloor === currentMsgId) {
            handed = ns;
            break;
          }
        }
        if (!handed) {
          for (let i = histRows.length - 1; i >= 0; i--) {
            const row = histRows[i];
            if (!row || Number(row.msgId) !== currentMsgId - 1) continue;
            const ns = row.domains?.book?.nextShop;
            if (ns && Array.isArray(ns.shelfIds)) {
              handed = ns;
              break;
            }
          }
        }
        if (handed) {
          hasHandedNextShop = true;
          handedWokenIds = Array.isArray(handed.wokenIds) ? handed.wokenIds.slice() : [];
          handedFirstGainIds = Array.isArray(handed.firstGainIds) ? handed.firstGainIds.slice() : [];
          const mergedIds = handed.shelfIds.slice();
          if (intentConsuming && shop.activeIntent) {
            const wasFulfillable = handed.fulfillableIntentId !== undefined
              ? handed.fulfillableIntentId === shop.activeIntent.entryId
              : Boolean(shop.intentFulfillable);
            effectiveActiveIntent = { ...shop.activeIntent, fulfillable: wasFulfillable };
            if (wasFulfillable && !mergedIds.includes(shop.activeIntent.entryId)) {
              mergedIds.push(shop.activeIntent.entryId);
            }
          }
          floorRecord = {
            shelfIds: mergedIds,
            mode: String(handed.mode || mode),
            siteName: String(handed.siteName || siteName),
            nextShop: nextShopRecord
          };
        } else {
          const curShop = bookPoolEvaluateShopTurn({
            catalog,
            site,
            calendarState,
            journalState,
            seed,
            msgId: currentMsgId,
            mutedIds,
            bookShopIntent,
            intentConsuming: false
          });
          if (curShop.firstGainInjected && curShop.activeIntent?.entryId) {
            curShopFirstGainIds = [curShop.activeIntent.entryId];
          }
          if (intentConsuming && curShop.activeIntent) {
            effectiveActiveIntent = curShop.activeIntent;
          }
          const curShelfIds = [...new Set([
            ...(Array.isArray(curShop.shopPickedIds) ? curShop.shopPickedIds : []),
            ...(curShop.intentFulfillable && curShop.activeIntent?.entryId ? [curShop.activeIntent.entryId] : [])
          ])];
          floorRecord = { shelfIds: curShelfIds, mode, siteName, nextShop: nextShopRecord };
        }
      } else {
        floorRecord = { shelfIds: nextShelfIds, mode, siteName, nextShop: nextShopRecord };
      }

      const initialReadEligibleIds = floorFrozenReadEligibleIds
        ? [...new Set([...floorFrozenReadEligibleIds, ...ownedIds])]
        : [...new Set([
            ...(Array.isArray(floorRecord.shelfIds) ? floorRecord.shelfIds : []),
            ...(effectiveActiveIntent?.fulfillable !== false && effectiveActiveIntent?.entryId ? [effectiveActiveIntent.entryId] : []),
            ...handedWokenIds,
            ...ownedIds
          ])].filter(id => bookPoolIsEntryReadEligibleType(catalog?.byId?.[id]));
      floorRecord = { ...floorRecord, readEligibleIds: initialReadEligibleIds };

      const ownedSetForShop = new Set(ownedIds);
      const shopOccupiedIds = [...new Set([
        ...((shop.shopIntentText || intentConsuming) && effectiveActiveIntent?.entryId ? [effectiveActiveIntent.entryId] : []),
        ...(Array.isArray(shop.shopPickedIds) ? shop.shopPickedIds : []).filter(id => {
          const entry = catalog?.byId?.[id];
          if (!entry) return true;
          if (bookCatalogContentMode(entry) === 'fixed_canon') return false;
          if (ownedSetForShop.has(id) && bookCatalogHasReadingGain(entry)) return false;
          return true;
        })
      ])];

      return {
        mutedIds,
        ...shop,
        shopOccupiedIds,
        activeIntent: effectiveActiveIntent,
        ownedIds,
        localWakeEligibleIds,
        handedWokenIds,
        handedFirstGainIds,
        curShopFirstGainIds,
        hasHandedNextShop,
        floorFrozenReadEligibleIds,
        readEligibleIds: initialReadEligibleIds,
        firstGainDeliveredIds: hasHandedNextShop ? handedFirstGainIds : curShopFirstGainIds,
        nextShopRecord,
        floorRecord
      };
    },
    reduceDelivery: ({ result, receipts, turnCtx, catalog, journalState }) => {
      if (!result || typeof result !== 'object') return result;
      const ownedSet = new Set(Array.isArray(result.ownedIds) ? result.ownedIds : []);
      const localWakeSet = new Set(Array.isArray(result.localWakeEligibleIds) ? result.localWakeEligibleIds : []);
      const deliveredBookIds = (Array.isArray(receipts) ? receipts : [])
        .filter(row => row && row.slotId === 'book' && row.ref?.domain === 'book' && row.ref?.entryId)
        .map(row => String(row.ref.entryId));
      const deliveredReadableWokenIds = deliveredBookIds.filter(id => {
        const entry = catalog?.byId?.[id];
        return bookPoolIsEntryReadEligibleType(entry) && (localWakeSet.has(id) || ownedSet.has(id));
      });
      const deliveredFirstGainWokenIds = deliveredBookIds.filter(id => {
        const entry = catalog?.byId?.[id];
        return bookPoolIsEntryReadEligibleType(entry)
          && ownedSet.has(id)
          && bookCatalogHasReadingGain(entry)
          && !journalState?.readApplied?.[id];
      });

      let nextShopRecord = result.nextShopRecord;
      if (nextShopRecord && !turnCtx?.isCompletedAssistant) {
        const mergedNextFirstGain = [...new Set([
          ...(Array.isArray(nextShopRecord.firstGainIds) ? nextShopRecord.firstGainIds : []),
          ...deliveredFirstGainWokenIds
        ])];
        nextShopRecord = {
          ...nextShopRecord,
          ...(deliveredReadableWokenIds.length ? { wokenIds: deliveredReadableWokenIds } : {}),
          ...(mergedNextFirstGain.length ? { firstGainIds: mergedNextFirstGain } : {})
        };
      }

      const readEligibleIds = Array.isArray(result.floorFrozenReadEligibleIds)
        ? [...new Set([...result.floorFrozenReadEligibleIds, ...ownedSet])]
        : [...new Set([
            ...(Array.isArray(result.floorRecord?.shelfIds) ? result.floorRecord.shelfIds : []),
            ...(result.activeIntent?.fulfillable !== false && result.activeIntent?.entryId ? [result.activeIntent.entryId] : []),
            ...(Array.isArray(result.handedWokenIds) ? result.handedWokenIds : []),
            ...(turnCtx?.isCompletedAssistant ? deliveredReadableWokenIds : []),
            ...ownedSet
          ])].filter(id => bookPoolIsEntryReadEligibleType(catalog?.byId?.[id]));

      const firstGainDeliveredIds = result.hasHandedNextShop
        ? [...new Set(Array.isArray(result.handedFirstGainIds) ? result.handedFirstGainIds : [])]
        : [...new Set([
            ...(Array.isArray(result.curShopFirstGainIds) ? result.curShopFirstGainIds : []),
            ...deliveredFirstGainWokenIds
          ])];

      const floorRecord = result.floorRecord
        ? { ...result.floorRecord, readEligibleIds, nextShop: nextShopRecord }
        : result.floorRecord;

      return {
        ...result,
        readEligibleIds,
        firstGainDeliveredIds,
        nextShopRecord,
        floorRecord
      };
    },
    collectTurnEvents: ({ turnCtx, evalResult, catalog, journalState, commitDelivery }) => {
      if (!Number.isSafeInteger(turnCtx?.msgId)) return [];
      const books = Array.isArray(catalog?.books) ? catalog.books : [];
      if (!books.length) return [];
      const known = new Set([
        ...(Array.isArray(journalState?.seen) ? journalState.seen : []),
        ...Object.keys(journalState?.acquired || {}).filter(k => journalState.acquired[k])
      ]);
      const readGainKnown = new Set(Object.keys(journalState?.readApplied || {}).filter(k => journalState.readApplied[k]));
      const events = [];
      const emitAcquire = (entry, source, mode = '') => {
        if (!entry || !entry.id || !bookPoolIsEntryReadEligibleType(entry) || known.has(entry.id)) return;
        known.add(entry.id);
        events.push({ domain: 'book', entryId: entry.id, op: 'acquire', source, ...(mode ? { mode } : {}), originFloor: turnCtx.msgId });
      };
      const emitReadGain = (entry, source = 'wake') => {
        if (!entry || !entry.id || !bookPoolIsEntryReadEligibleType(entry) || !bookCatalogHasReadingGain(entry) || readGainKnown.has(entry.id)) return;
        readGainKnown.add(entry.id);
        events.push({ domain: 'book', entryId: entry.id, op: 'read_gain', source, originFloor: turnCtx.msgId });
      };

      for (const entry of bookPoolInventoryMatchedEntries(books, turnCtx.statData?.inventoryItems)) {
        emitAcquire(entry, 'inventory');
      }

      const intent = evalResult?.activeIntent;
      const intentSettling = Boolean(
        commitDelivery && intent && intent.fulfillable !== false
        && Number.isSafeInteger(intent.requestedAtFloor) && turnCtx.msgId > intent.requestedAtFloor
      );
      if (intentSettling) {
        const entry = bookPoolFindEntry(catalog, intent);
        if (entry) emitAcquire(entry, 'shop_intent', intent.mode || 'buy');
      }

      const latestRow = Array.isArray(turnCtx?.chat) ? turnCtx.chat.at(-1) : null;
      const latestFloor = latestRow ? (latestRow.message_id ?? latestRow.msgId ?? latestRow.id) : null;
      let assistantRawText = '';
      if (latestRow) {
        if (hostIsCompletedAssistant(latestRow) && (latestFloor == null || Number(latestFloor) === turnCtx.msgId)) {
          assistantRawText = String(latestRow.message ?? latestRow.mes ?? '');
        }
      } else if (turnCtx?.isCompletedAssistant || commitDelivery) {
        assistantRawText = String(turnCtx?.latestRawAiMessage ?? turnCtx?.recentAiTexts?.[0] ?? '');
      }

      if (assistantRawText) {
        const parsedReadEntries = bookPoolParseReadTags(assistantRawText, catalog);
        if (parsedReadEntries.length) {
          const explicitEligible = Array.isArray(evalResult?.readEligibleIds)
            ? evalResult.readEligibleIds
            : (Array.isArray(evalResult?.floorRecord?.readEligibleIds)
              ? evalResult.floorRecord.readEligibleIds
              : (Array.isArray(evalResult?.floorRecord?.shelfIds) ? evalResult.floorRecord.shelfIds : []));
          const eligibleSet = new Set([...explicitEligible, ...known]);
          for (const entry of parsedReadEntries) {
            if (eligibleSet.has(entry.id)) {
              emitAcquire(entry, 'story_read');
            }
          }
        }
      }

      if (commitDelivery) {
        const gainIds = Array.isArray(evalResult?.firstGainDeliveredIds)
          ? evalResult.firstGainDeliveredIds
          : (intentSettling && intent?.entryId ? [intent.entryId] : []);
        for (const id of gainIds) {
          const entry = catalog?.byId?.[id] || books.find(b => b && b.id === id);
          if (entry) {
            const gainSource = intentSettling && intent?.entryId === entry.id ? 'shop_intent' : 'wake';
            emitReadGain(entry, gainSource);
          }
        }
      }

      return events;
    },
    wakeCatalogRows: ({ catalog, output }) => (catalog?.books || [])
      .filter(entry => bookPoolCanWake(entry) && !output?.mutedIds?.includes(entry.id) && !output?.mutedIds?.includes(entry.codexId))
      .map(entry => ({ domain: 'book', entry })),
    projectCodex: ({ catalog, occultEnabled }) => ({ books: catalog?.books || [], occultEnabled }),
    projectCatalog: ({ catalog, snapshot }) => {
      const awaiting = Boolean(snapshot?.awaitingWorldTime);
      const time = awaiting ? null : snapshot?.time;
      const activeSite = bookPoolSiteFromSnapshot(snapshot);
      const hasSite = Boolean(activeSite && (activeSite.regionId || activeSite.subRegionId || activeSite.raw));
      return bookPoolCatalog(catalog.books.map(entry => {
        const issueStatus = awaiting || !entry.publishSchedule ? null : getBookIssueStatus(entry.publishSchedule, time);
        const isPublishedToday = Boolean(issueStatus?.isPublishedToday);
        const isLocalRegion = hasSite ? bookPoolMatchesFreshRegion(entry.geoScope, activeSite) : true;
        const isPublishedTodayHere = isPublishedToday && isLocalRegion;
        const isPublishPendingToday = Boolean(issueStatus?.pendingToday) && isLocalRegion;
        return {
          ...entry,
          purchasable: bookCatalogIsPurchasable(entry),
          isPublishedToday,
          isPublishedTodayHere,
          isPublishPendingToday,
          publishReleaseClock: issueStatus?.releaseClock || '',
          isLocalRegion
        };
      }));
    }
  };
}

module.exports = {
  createBookDomain,
  BOOK_POOL_VGL,
  parseBookEntries,
  parseBookPublishSchedule,
  isBookPublishedToday,
  selectBookBinding,
  bookPoolLocal,
  bookPoolMatchesFreshRegion,
  bookPoolEntryBiomeIds,
  bookPoolSiteBiomeIds,
  bookPoolHasWildBiome,
  bookPoolWildBiomeCompatible,
  bookPoolSiteFromSnapshot,
  bookPoolListShopCandidates,
  bookPoolSelectShopCatalog,
  bookPoolRenderShopCatalog,
  bookPoolRenderShopIntent,
  bookPoolEvaluateShopTurn,
  bookPoolNormalizeTitleKey,
  bookPoolParseReadTags,
  bookPoolRankWake,
  bookPoolRenderWake
};
