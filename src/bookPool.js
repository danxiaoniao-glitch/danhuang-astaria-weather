const { parseBookEntries, parseBookPublishSchedule, isBookPublishedToday, getBookIssueStatus, bookCatalogIsPurchasable, selectBookBinding } = require('./bookCatalog');
const { poolAdmMatchGeo } = require('./poolAdmission');
const { biomeLexScan, biomeLexResolve, biomeLexAffinity, REGION_BY_ID, SUBREGION_BY_ID } = require('./catalog/geoCatalog');
const { drawWithoutReplacement, rand01 } = require('./poolKernel');
const { BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT } = require('./injectionRegistry');
const { normalizeBookShopIntent } = require('./storageAdapter');

const bookPoolCivilizationModes = new Set(['city', 'sanctuary']);
const bookPoolCivilizationBiomes = new Set(['town', 'sanctum', 'city']);
const bookPoolShopMinCount = 3;
const bookPoolShopMaxCount = 6;

function bookPoolCanWake(entry) {
  return entry.enabled !== false && !entry.disabled && entry.refreshMode === '按需唤醒'
    && entry.infoTier !== '失传' && entry.admission?.onDemandEligible !== false;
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
  const scope = entry.geoScope;
  const local = bookPoolLocal(scope, site);
  const periodical = bookPoolIsPeriodical(entry);
  const civilized = bookPoolCivilizationModes.has(site.gateMode);
  const wild = site.gateMode === 'wild';
  const wildAllowed = !periodical && (!wild || bookPoolWildBiomeCompatible(entry, site));
  if (!direct) {
    if (!local) return null;
    if (periodical && !civilized) return null;
    if (!periodical && wild && !wildAllowed) return null;
  }
  const issueStatus = entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null;
  const today = Boolean(issueStatus?.isPublishedToday);
  const biomes = [...bookPoolSiteBiomeIds(site)];
  if (civilized) biomes.push('city');
  const affinity = biomeLexAffinity(entry.biomes, biomes);
  const specificity = !local ? 0 : scope.places.length ? 3 : scope.subRegionIds.length ? 2 : scope.unrestricted ? 0 : 1;
  const score = (entry.rarityWeight ?? 0) * affinity + specificity * 0.1 + (today ? 0.5 : 0);
  const referenceOnly = !local || (periodical && !civilized) || (!periodical && wild && !wildAllowed);
  return { score, today, issueStatus, periodical, referenceOnly };
}

function bookPoolRenderWake(hit, { site, occultEnabled, scalar = v => String(v ?? ''), calendarState } = {}) {
  const { entry, rank } = hit;
  const name = scalar(entry.name);
  const summary = scalar(entry.publicSummary);
  if (!name || !summary) return '';
  const binding = selectBookBinding(entry, site);
  const note = occultEnabled && scalar(entry.occultNote);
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
  return [
    `【书籍｜${name}】${scalar(entry.category)}｜${scalar(entry.infoTier)}${issueBrief ? `｜${scalar(issueBrief)}` : ''}`,
    restriction,
    binding && `装帧：${scalar(binding.name)}（${scalar(binding.quality)}）${binding.appearance ? `｜${scalar(binding.appearance)}` : ''}`,
    `核心定义：${summary}`,
    note && `性质与神秘学定性：${note}`
  ].filter(Boolean).join('\n');
}

function bookPoolListShopCandidates(catalog, site, { mutedIds = [], excludeIds = [] } = {}) {
  const rows = Array.isArray(catalog?.enabled) ? catalog.enabled : (Array.isArray(catalog?.books) ? catalog.books : []);
  if (!rows.length || !site) return [];
  if (!bookPoolCivilizationModes.has(site.gateMode)) return [];
  const muted = new Set((mutedIds || []).map(String));
  const excluded = new Set((excludeIds || []).map(String));
  return rows.filter(entry => {
    if (!entry || entry.disabled || entry.enabled === false) return false;
    if (String(entry.refreshMode ?? '').includes('仅图鉴')) return false;
    if (!bookCatalogIsPurchasable(entry)) return false;
    if (muted.has(String(entry.id)) || muted.has(String(entry.codexId || ''))) return false;
    if (excluded.has(String(entry.id)) || excluded.has(String(entry.codexId || ''))) return false;
    if (!String(entry.name || '').trim() || !String(entry.publicSummary || '').trim()) return false;
    return bookPoolLocal(entry.geoScope, site);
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
  minCount = bookPoolShopMinCount,
  maxCount = bookPoolShopMaxCount
} = {}) {
  const candidates = bookPoolListShopCandidates(catalog, site, { mutedIds, excludeIds });
  if (!candidates.length) return [];
  const lower = Math.max(1, Math.min(minCount, maxCount));
  const upper = Math.max(lower, maxCount);
  const drawSeed = `${seed}|book-shop|${site?.regionId || 'unknown'}|${site?.subRegionId || 'macro'}|${calendarState?.totalDays ?? 0}|${calendarState?.periodIndex ?? 0}|${msgId ?? 0}`;
  const targetCount = candidates.length <= lower
    ? candidates.length
    : Math.min(candidates.length, lower + Math.floor(rand01(`${drawSeed}|count`) * (upper - lower + 1)));

  const weighted = candidates.map(entry => {
    const issueStatus = entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null;
    const baseWeight = Number.isFinite(entry.rarityWeight) ? Math.max(0.05, entry.rarityWeight) : 0.5;
    const freshBoost = issueStatus?.isPublishedToday ? 1.5 : 1;
    return {
      entry,
      issueStatus,
      weight: baseWeight * freshBoost
    };
  });
  return drawWithoutReplacement(weighted, targetCount, index => rand01(`${drawSeed}|draw|${index}`)).draws;
}

function bookPoolRenderShopCatalog({ items = [], site, calendarState } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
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
  return `<world_book_shop>\n以下为当前城镇/圣地书店与报摊在架可购书目（${lines.length} 册，仅作书架陈列与选购参考）：\n${lines.join('\n')}\n</world_book_shop>`;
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

function bookPoolRenderShopIntent({ intent, catalog, site, calendarState } = {}) {
  const normalized = normalizeBookShopIntent(intent);
  if (!normalized) return '';
  const entry = bookPoolFindEntry(catalog, normalized);
  if (!entry || !bookCatalogIsPurchasable(entry)) return '';
  const periodical = bookPoolIsPeriodical(entry);
  const mode = normalized.mode === 'latest' && periodical ? 'latest' : 'buy';
  const binding = selectBookBinding(entry, site);
  const bindingText = binding ? `${binding.name}（${binding.quality}）` : '常规装帧（普通）';
  const local = site ? bookPoolLocal(entry.geoScope, site) : true;
  const civilized = site ? bookPoolCivilizationModes.has(site.gateMode) : true;
  const issueStatus = entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null;
  const issueBrief = entry.publishSchedule ? bookPoolIssueBrief(entry.publishSchedule, calendarState, issueStatus) : '';
  const summary = String(entry.publicSummary || '').replace(/\s+/g, ' ').trim();

  const lines = [
    mode === 'latest'
      ? `玩家意图：下一轮向书商/报摊询问《${entry.name}》的最新一期。`
      : `玩家意图：下一轮前往书店/书摊选购《${entry.name}》。`,
    `当地在售装帧：${bindingText}${binding?.appearance ? `（${binding.appearance}）` : ''}`
  ];
  if (issueBrief) lines.push(`刊期状态：${issueBrief}`);
  if (summary) lines.push(`核心定义：${summary}`);
  if (periodical && !civilized) {
    lines.push('场景限制：当前位于野外（非城镇/非圣地），附近无报摊或书店，不得虚构当地报摊售卖；请提示待回城后再行购买。');
  } else if (!civilized) {
    lines.push('场景限制：当前位于野外（非城镇/非圣地），附近无书店，不得虚构就地书店售卖；请提示待回城后再前往选购。');
  } else if (!local) {
    lines.push('场景限制：当前地域不在该书常规流通范围，不得虚构当地报摊或书店现货常售；书商可表示暂缺或需跨区调货。');
  } else if (periodical && issueStatus?.pendingToday) {
    lines.push(`刊期提醒：今日尚早（${issueStatus.releaseClock ? `${issueStatus.releaseClock}起` : '稍晚'}才出新刊），最新一期暂未上架，可先购上期或稍后再来。`);
  } else {
    lines.push('叙事引导：自然安排进店询价与翻看外观；实际购得或翻开后再展开内文，勿提前剧透暗线。');
  }
  return `<book_shop_prompt>\n${lines.join('\n')}\n</book_shop_prompt>`;
}

function bookPoolEvaluateShopTurn({
  catalog,
  site,
  calendarState,
  seed = 'astaria-default',
  msgId = 0,
  mutedIds = [],
  bookShopIntent = null
} = {}) {
  const normalizedIntent = normalizeBookShopIntent(bookShopIntent);
  const intentEntry = normalizedIntent ? bookPoolFindEntry(catalog, normalizedIntent) : null;
  const shopIntentText = bookPoolRenderShopIntent({ intent: normalizedIntent, catalog, site, calendarState });
  const excludeIds = intentEntry && shopIntentText ? [intentEntry.id, intentEntry.codexId].filter(Boolean) : [];
  const picked = site && bookPoolCivilizationModes.has(site.gateMode)
    ? bookPoolSelectShopCatalog({ catalog, site, calendarState, seed, msgId, mutedIds, excludeIds })
    : [];
  const shopCatalogText = picked.length
    ? bookPoolRenderShopCatalog({ items: picked, site, calendarState })
    : '';
  const shopPrompt = [shopIntentText, shopCatalogText].filter(Boolean).join('\n\n');
  return {
    shopPickedIds: picked.map(item => item.entry?.id).filter(Boolean),
    shopPickedNames: picked.map(item => item.entry?.name).filter(Boolean),
    intentConsumed: Boolean(shopIntentText),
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

function createBookDomain() {
  return {
    id: 'book', label: '书籍', version: 1, capabilities: ['wakeCatalog', 'bookShop'], skipSamplingInPureChassis: true,
    worldbook: { includeDisabled: true, parseEntries: rows => bookPoolCatalog(parseBookEntries(rows)) },
    vglDomain: BOOK_POOL_VGL, injectionSlot: BOOK_INJECTION_SLOT, extraInjectionSlots: [BOOK_SHOP_SLOT],
    evaluate: ({ catalog, poolPolicy, snapshot, envView, turnCtx, signalCtx }) => {
      const mutedIds = poolPolicy.mutedIds || [];
      const site = bookPoolSiteFromSnapshot(snapshot, envView);
      const calendarState = envView?.time || snapshot?.time || null;
      const bookShopIntent = signalCtx?.bookShopIntent || turnCtx?.bookShopIntent || null;
      const shop = bookPoolEvaluateShopTurn({
        catalog,
        site,
        calendarState,
        seed: snapshot?.seed || envView?.seed || turnCtx?.seed || 'astaria-default',
        msgId: turnCtx?.msgId ?? 0,
        mutedIds,
        bookShopIntent
      });
      return { mutedIds, ...shop };
    },
    wakeCatalogRows: ({ catalog, output }) => (catalog?.books || [])
      .filter(entry => bookPoolCanWake(entry) && !output?.mutedIds?.includes(entry.id))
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
  bookPoolRankWake,
  bookPoolRenderWake
};
