const { parseBookEntries, parseBookPublishSchedule, isBookPublishedToday, getBookIssueStatus, bookCatalogContentMode, bookCatalogHasReadingGain, bookCatalogIsPurchasable, bookCatalogEliteLocation, selectBookBinding } = require('./bookCatalog');
const {
  bookPoolIsLostTome,
  bookPoolIsPeriodical,
  bookPoolNormalizeTitleKey,
  bookPoolIsEntryReadEligibleType,
  bookPoolHasDirectTermMention,
  bookPoolParseReadTags,
  bookPoolFindEntry,
  bookPoolReadApplied,
  bookPoolRenderWake,
  bookPoolWrapPassive,
  bookPoolRenderShopCatalog,
  bookPoolComposeShopIntentResult,
  createBookJournalPersistence,
  bookPoolResolveFloorState
} = require('./bookPromptBuilder');
const { matchAcquiredLoreEntries } = require('./dossierParser');
const { poolAdmMatchGeo, poolAdmSiteBiomeIds } = require('./poolAdmission');
const { entryLegacyKeys } = require('./entryIdentity');
const { biomeLexResolve, biomeLexAffinity } = require('./catalog/geoCatalog');
const { drawWithoutReplacement, rand01 } = require('./poolKernel');
const { BOOK_INJECTION_SLOT, BOOK_SHOP_SLOT } = require('./injectionRegistry');
const { normalizeBookShopIntent } = require('./storageAdapter');
const { hostIsCompletedAssistant } = require('./chatMessageState');

const bookPoolCivilizationModes = new Set(['city', 'sanctuary']);
const bookPoolCivilizationBiomes = new Set(['town', 'sanctum', 'city']);
const bookPoolShopMinCount = 3;
const bookPoolShopMaxCount = 5;
const bookPoolWildMinCount = 1;
const bookPoolWildMaxCount = 2;

function bookPoolCanWake(entry) {
  if (!entry || entry.enabled === false || entry.disabled || entry.refreshMode !== '按需唤醒') return false;
  if (entry.admission?.channel && entry.admission.channel !== 'impact_only') return false;
  if (bookPoolIsLostTome(entry)) return entry.admission?.directWakeEligible !== false;
  return entry.admission?.onDemandEligible !== false;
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

function bookPoolWildBiomeCompatible(entry, site) {
  const wildBiomes = bookPoolEntryBiomeIds(entry).filter(id => !bookPoolCivilizationBiomes.has(id));
  if (!wildBiomes.length) return false;
  const siteBiomes = poolAdmSiteBiomeIds(site);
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
  const biomes = [...poolAdmSiteBiomeIds(site)];
  if (civilized) biomes.push('city');
  const affinity = biomeLexAffinity(entry.biomes, biomes);
  const specificity = !local ? 0 : scope?.places?.length ? 3 : scope?.subRegionIds?.length ? 2 : scope?.unrestricted ? 0 : 1;
  const score = (entry.rarityWeight ?? 0) * affinity + specificity * 0.1 + (today ? 0.5 : 0);
  const referenceOnly = lostTome || !local || (periodical && !civilized) || (!periodical && wild && !wildAllowed);
  return { score, today, issueStatus, periodical, referenceOnly, lostTome };
}

function bookPoolCivilizationBiomeCompatible(entry) {
  const biomes = bookPoolEntryBiomeIds(entry);
  return !biomes.length || biomes.some(id => bookPoolCivilizationBiomes.has(id));
}

function bookPoolEliteCollectionCompatible(entry) {
  if (!entry || entry.infoTier !== '典藏') return false;
  return bookPoolCivilizationBiomeCompatible(entry);
}

function bookPoolListShopCandidates(catalog, site, { mutedIds = [], excludeIds = [], rejected } = {}) {
  const rows = Array.isArray(catalog?.enabled) ? catalog.enabled : (Array.isArray(catalog?.books) ? catalog.books : []);
  if (!rows.length || !site) return [];
  const civilized = bookPoolCivilizationModes.has(site.gateMode);
  const wild = site.gateMode === 'wild';
  if (!civilized && !wild) return [];
  const elite = civilized && bookCatalogEliteLocation(site);
  const muted = new Set((mutedIds || []).map(String));
  const excluded = new Set((excludeIds || []).map(String));
  const reject = key => {
    if (rejected) rejected[key] = (rejected[key] || 0) + 1;
    return false;
  };
  return rows.filter(entry => {
    if (!entry || entry.disabled || entry.enabled === false) return false;
    if (entry.infoTier === '失传') return reject('lost');
    if (String(entry.refreshMode ?? '').includes('仅图鉴')) return reject('archive');
    if (entryLegacyKeys(entry).some(key => muted.has(key) || excluded.has(key))) return reject('policy');
    if (!String(entry.name || '').trim() || !String(entry.publicSummary || '').trim()) return false;
    if (!bookPoolLocal(entry.geoScope, site)) return reject('geo');
    if (civilized) {
      return (bookCatalogIsPurchasable(entry) && bookPoolCivilizationBiomeCompatible(entry))
        || (elite && bookPoolEliteCollectionCompatible(entry)) || reject('city');
    }
    return (!bookPoolIsPeriodical(entry) && bookPoolWildBiomeCompatible(entry, site)) || reject('wild');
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
  maxCount,
  frequency, observeShelf
} = {}) {
  const rejected = observeShelf ? {} : null;
  const candidates = bookPoolListShopCandidates(catalog, site, { mutedIds, excludeIds, rejected });
  observeShelf?.({ count: candidates.length, rejected });
  if (!candidates.length) return [];
  const isWild = site?.gateMode === 'wild';
  const defaultMin = isWild ? bookPoolWildMinCount : bookPoolShopMinCount;
  const defaultMax = isWild ? bookPoolWildMaxCount : bookPoolShopMaxCount;
  const effMin = Number.isInteger(minCount) ? minCount : defaultMin;
  const effMax = Number.isInteger(maxCount) ? maxCount : defaultMax;
  const lower = Math.max(1, Math.min(effMin, effMax));
  const upper = Math.max(lower, effMax);
  const drawSeed = `${seed}|book-shop|${isWild ? 'wild' : 'city'}|${site?.regionId || 'unknown'}|${site?.subRegionId || 'macro'}|${calendarState?.totalDays ?? 0}|${calendarState?.periodIndex ?? 0}|${msgId ?? 0}`;
  // A stocked shelf already appears every turn. Thin whole shelves below 1x; above
  // 1x grow the original count with seeded rounding, never the individual weights.
  const value = frequency?.bookFreqMult;
  const mult = Number.isFinite(value) ? Math.max(0, Math.min(2, value)) : 1;
  const limit = isWild ? frequency?.bookWildMax : frequency?.bookMax;
  // Preserve the legacy selector's explicit maxCount override when no new cap is supplied.
  const configuredCap = Number.isFinite(limit) ? Math.max(0, Math.min(isWild ? 4 : 8, Math.floor(limit))) : upper;
  const cap = Number.isInteger(maxCount) ? Math.min(upper, configuredCap) : configuredCap;
  if (!cap || (mult < 1 && rand01(`${drawSeed}|frequency`) >= mult)) return [];
  const baseCount = candidates.length <= lower
    ? candidates.length
    : Math.min(candidates.length, lower + Math.floor(rand01(`${drawSeed}|count`) * (upper - lower + 1)));
  const scaledCount = mult > 1 ? Math.floor(baseCount * mult + rand01(`${drawSeed}|extra`)) : baseCount;
  const targetCount = Math.min(candidates.length, cap, scaledCount);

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
  const local = site ? bookPoolLocal(entry.geoScope, site) : true;
  const civilized = site ? bookPoolCivilizationModes.has(site.gateMode) : true;
  const wildBiomeOk = site && site.gateMode === 'wild' ? bookPoolWildBiomeCompatible(entry, site) : true;
  return bookPoolComposeShopIntentResult({
    entry,
    mode,
    periodical,
    site,
    calendarState,
    journalState,
    local,
    civilized,
    wildBiomeOk
  });
}

function bookPoolRenderShopIntent(opts = {}) {
  return bookPoolBuildShopIntent(opts).text;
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
  intentConsuming = false,
  frequency, observeShelf
} = {}) {
  const normalizedIntent = normalizeBookShopIntent(bookShopIntent);
  const intentEntry = normalizedIntent ? bookPoolFindEntry(catalog, normalizedIntent) : null;
  const builtIntent = bookPoolBuildShopIntent({ intent: normalizedIntent, catalog, site, calendarState, journalState });
  const rawIntentText = builtIntent.text;
  const shopIntentText = intentConsuming ? '' : rawIntentText;
  const hasActiveShopPrompt = Boolean(shopIntentText);
  const excludeIds = intentEntry && hasActiveShopPrompt ? [intentEntry.id, intentEntry.codexId].filter(Boolean) : [];
  const eligibleSite = !hasActiveShopPrompt && Boolean(site && (bookPoolCivilizationModes.has(site.gateMode) || site.gateMode === 'wild'));
  const picked = eligibleSite
    ? bookPoolSelectShopCatalog({ catalog, site, calendarState, seed, msgId, mutedIds, excludeIds, frequency, observeShelf })
    : [];
  const shopCatalogText = picked.length
    ? bookPoolRenderShopCatalog({ items: picked, site, calendarState })
    : '';
  const shopPrompt = hasActiveShopPrompt ? shopIntentText : shopCatalogText;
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
  wrapPassive: bookPoolWrapPassive
});

function bookPoolCatalog(entries) {
  return { all: entries, books: entries, enabled: entries.filter(entry => entry.enabled),
    byId: Object.fromEntries(entries.flatMap(entry => [[entry.id, entry], [entry.stableId, entry]])) };
}

// Shelf, intent and wake DTOs retain the short book ID even when the journal or a receipt uses stableId.
function bookPoolShortIds(catalog, ids) {
  return new Set(ids.map(entryId => bookPoolFindEntry(catalog, { entryId })?.id).filter(Boolean));
}

function bookPoolEvaluateDomain({ catalog, poolPolicy, snapshot, envView, turnCtx, signalCtx, history, journalState, observeShelf }) {
  const mutedIds = poolPolicy.mutedIds || [];
  const site = bookPoolSiteFromSnapshot(snapshot, envView);
  const calendarState = envView?.time || snapshot?.time || null;
  const bookShopIntent = signalCtx?.bookShopIntent || turnCtx?.bookShopIntent || null;
  const normalizedIntent = normalizeBookShopIntent(bookShopIntent);
  const currentMsgId = Number.isSafeInteger(turnCtx?.msgId) ? turnCtx.msgId : 0;
  const isUserTurn = Boolean(turnCtx?.isUserTurn);
  const isCompletedAssistant = Boolean(turnCtx?.isCompletedAssistant);
  const intentConsuming = Boolean(
    isCompletedAssistant && normalizedIntent
    && Number.isSafeInteger(normalizedIntent.requestedAtFloor)
    && currentMsgId > normalizedIntent.requestedAtFloor
  );
  const seed = snapshot?.seed || envView?.seed || turnCtx?.seed || 'astaria-default';
  const nextTargetFloor = isUserTurn ? currentMsgId + 1 : (isCompletedAssistant ? currentMsgId + 2 : currentMsgId);
  const shopOptions = { catalog, site, calendarState, journalState, seed, mutedIds, bookShopIntent, frequency: turnCtx?.frequency };
  const shop = bookPoolEvaluateShopTurn({ ...shopOptions, msgId: nextTargetFloor, intentConsuming, observeShelf });

  const books = Array.isArray(catalog?.books) ? catalog.books : [];
  const inventoryMatched = matchAcquiredLoreEntries(turnCtx?.statData?.inventoryItems, books, {
    domain: 'book',
    exactCatalogNames: turnCtx?.exactCatalogNames
  });
  const ownedIds = [...bookPoolShortIds(catalog, [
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

  const histRows = Array.isArray(signalCtx?.bookHistory) ? signalCtx.bookHistory : (Array.isArray(history) ? history : []);
  const existingSameFloor = histRows.find(row =>
    Number(row?.msgId) === currentMsgId && row?.generated === true && Array.isArray(row?.domains?.book?.shelfIds)
  );
  const resolved = bookPoolResolveFloorState({
    existingSameFloor,
    isCompletedAssistant,
    histRows,
    currentMsgId,
    intentConsuming,
    shop,
    nextShelfIds,
    nextShopRecord,
    mode,
    siteName,
    evalCurShop: () => bookPoolEvaluateShopTurn({ ...shopOptions, msgId: currentMsgId })
  });

  const initialReadEligibleIds = resolved.floorFrozenReadEligibleIds
    ? [...new Set([...resolved.floorFrozenReadEligibleIds, ...ownedIds])]
    : [...new Set([
        ...(Array.isArray(resolved.floorRecord.shelfIds) ? resolved.floorRecord.shelfIds : []),
        ...(resolved.effectiveActiveIntent?.fulfillable !== false && resolved.effectiveActiveIntent?.entryId ? [resolved.effectiveActiveIntent.entryId] : []),
        ...resolved.handedWokenIds,
        ...ownedIds
      ])].filter(id => bookPoolIsEntryReadEligibleType(catalog?.byId?.[id]));
  const floorRecord = { ...resolved.floorRecord, readEligibleIds: initialReadEligibleIds };

  const currentUserText = String(turnCtx?.recentUserTexts?.[0] ?? turnCtx?.userText ?? '');
  const ownedSetForShop = new Set(ownedIds);
  const shopOccupiedIds = [...new Set([
    ...((shop.shopIntentText || intentConsuming) && resolved.effectiveActiveIntent?.entryId ? [resolved.effectiveActiveIntent.entryId] : []),
    ...(Array.isArray(shop.shopPickedIds) ? shop.shopPickedIds : []).filter(id => {
      const entry = catalog?.byId?.[id];
      if (!entry) return true;
      if (bookPoolHasDirectTermMention(currentUserText, entry)) return false;
      if (bookCatalogContentMode(entry) === 'fixed_canon') return false;
      if (ownedSetForShop.has(id) && bookCatalogHasReadingGain(entry)) return false;
      return true;
    })
  ])];

  return {
    mutedIds,
    ...shop,
    shopOccupiedIds,
    activeIntent: resolved.effectiveActiveIntent,
    inventoryBookIds: inventoryMatched.map(entry => entry.id),
    ownedIds,
    localWakeEligibleIds,
    handedWokenIds: resolved.handedWokenIds,
    handedFirstGainIds: resolved.handedFirstGainIds,
    handedConditionalFirstGainIds: resolved.handedConditionalFirstGainIds,
    curShopFirstGainIds: resolved.curShopFirstGainIds,
    hasHandedNextShop: resolved.hasHandedNextShop,
    floorFrozenReadEligibleIds: resolved.floorFrozenReadEligibleIds,
    readEligibleIds: initialReadEligibleIds,
    firstGainDeliveredIds: resolved.hasHandedNextShop ? resolved.handedFirstGainIds : resolved.curShopFirstGainIds,
    conditionalFirstGainIds: resolved.hasHandedNextShop ? resolved.handedConditionalFirstGainIds : [],
    nextShopRecord,
    floorRecord
  };
}

function bookPoolReduceDomainDelivery({ result, receipts, turnCtx, catalog, journalState }) {
  if (!result || typeof result !== 'object') return result;
  const ownedSet = new Set(Array.isArray(result.ownedIds) ? result.ownedIds : []);
  const localWakeSet = new Set(Array.isArray(result.localWakeEligibleIds) ? result.localWakeEligibleIds : []);
  const deliveredBookIds = [...bookPoolShortIds(catalog, (Array.isArray(receipts) ? receipts : [])
    .filter(row => row && row.slotId === 'book' && row.ref?.domain === 'book' && row.ref?.entryId)
    .map(row => String(row.ref.entryId)))];
  const deliveredReadableWokenIds = deliveredBookIds.filter(id => {
    const entry = catalog?.byId?.[id];
    return bookPoolIsEntryReadEligibleType(entry) && (localWakeSet.has(id) || ownedSet.has(id));
  });
  const deliveredFirstGainWokenIds = deliveredBookIds.filter(id => {
    const entry = catalog?.byId?.[id];
    return bookPoolIsEntryReadEligibleType(entry)
      && ownedSet.has(id)
      && bookCatalogHasReadingGain(entry)
      && !bookPoolReadApplied(entry, journalState);
  });

  // Only eagerly commit passive wake readingGain when the current user turn directly mentioned the book;
  // 4-floor lookback hits require the AI reply to actually emit <world_book_read> before burning read_gain.
  const currentUserText = String(turnCtx?.recentUserTexts?.[0] ?? turnCtx?.userText ?? '');
  const eagerWakeGainIds = [];
  const lookbackWakeGainIds = [];
  for (const id of deliveredFirstGainWokenIds) {
    const entry = catalog?.byId?.[id];
    if (bookPoolHasDirectTermMention(currentUserText, entry)) eagerWakeGainIds.push(id);
    else lookbackWakeGainIds.push(id);
  }

  let nextShopRecord = result.nextShopRecord;
  if (nextShopRecord && !turnCtx?.isCompletedAssistant) {
    const mergedNextFirstGain = [...new Set([
      ...(Array.isArray(nextShopRecord.firstGainIds) ? nextShopRecord.firstGainIds : []),
      ...eagerWakeGainIds
    ])];
    const mergedConditionalGain = [...new Set([
      ...(Array.isArray(nextShopRecord.conditionalFirstGainIds) ? nextShopRecord.conditionalFirstGainIds : []),
      ...lookbackWakeGainIds
    ])].filter(id => !mergedNextFirstGain.includes(id));
    nextShopRecord = {
      ...nextShopRecord,
      ...(deliveredReadableWokenIds.length ? { wokenIds: deliveredReadableWokenIds } : {}),
      ...(mergedNextFirstGain.length ? { firstGainIds: mergedNextFirstGain } : {}),
      ...(mergedConditionalGain.length ? { conditionalFirstGainIds: mergedConditionalGain } : {})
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
        ...eagerWakeGainIds
      ])];
  const conditionalFirstGainIds = result.hasHandedNextShop
    ? [...new Set(Array.isArray(result.handedConditionalFirstGainIds) ? result.handedConditionalFirstGainIds : [])]
    : [...new Set(lookbackWakeGainIds)];

  const floorRecord = result.floorRecord
    ? { ...result.floorRecord, readEligibleIds, nextShop: nextShopRecord }
    : result.floorRecord;

  return {
    ...result,
    readEligibleIds,
    firstGainDeliveredIds,
    conditionalFirstGainIds,
    nextShopRecord,
    floorRecord
  };
}

function bookPoolCollectDomainEvents({ turnCtx, evalResult, catalog, journalState, commitDelivery }) {
  if (!Number.isSafeInteger(turnCtx?.msgId)) return [];
  const invOnly = turnCtx?.allowCollect === false && Boolean(turnCtx?.allowInventoryCollect);
  if (turnCtx?.allowCollect === false && !invOnly) return [];
  const books = Array.isArray(catalog?.books) ? catalog.books : [];
  if (!books.length) return [];
  const known = bookPoolShortIds(catalog, [
    ...(Array.isArray(journalState?.seen) ? journalState.seen : []),
    ...Object.keys(journalState?.acquired || {}).filter(k => journalState.acquired[k]),
    ...Object.keys(journalState?.unlocked || {}).filter(k => journalState.unlocked[k])
  ]);
  const readGainKnown = bookPoolShortIds(catalog, Object.keys(journalState?.readApplied || {}).filter(k => journalState.readApplied[k]));
  const events = [];
  const emitAcquire = (entry, source, mode = '') => {
    if (!entry || !entry.id || entry.disabled || entry.enabled === false || known.has(entry.id)) return;
    if (source !== 'inventory' && !bookPoolIsEntryReadEligibleType(entry)) return;
    known.add(entry.id);
    events.push({ domain: 'book', entryId: entry.id, stableId: entry.stableId, op: 'acquire', source, ...(mode ? { mode } : {}), originFloor: turnCtx.msgId });
  };
  const emitReadGain = (entry, source = 'wake') => {
    if (!entry || !entry.id || !bookPoolIsEntryReadEligibleType(entry) || !bookCatalogHasReadingGain(entry) || readGainKnown.has(entry.id)) return;
    readGainKnown.add(entry.id);
    events.push({ domain: 'book', entryId: entry.id, stableId: entry.stableId, op: 'read_gain', source, originFloor: turnCtx.msgId });
  };

  for (const entry of matchAcquiredLoreEntries(turnCtx.statData?.inventoryItems, books, {
    domain: 'book',
    exactCatalogNames: turnCtx?.exactCatalogNames
  })) {
    emitAcquire(entry, 'inventory');
  }
  if (invOnly) return events;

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

  const verifiedReadIdSet = new Set();
  if (assistantRawText) {
    const parsedReadEntries = bookPoolParseReadTags(assistantRawText, catalog);
    if (parsedReadEntries.length) {
      const explicitEligible = Array.isArray(evalResult?.readEligibleIds)
        ? evalResult.readEligibleIds
        : (Array.isArray(evalResult?.floorRecord?.readEligibleIds)
          ? evalResult.floorRecord.readEligibleIds
          : (Array.isArray(evalResult?.floorRecord?.shelfIds) ? evalResult.floorRecord.shelfIds : []));
      const eligibleSet = bookPoolShortIds(catalog, [...explicitEligible, ...known]);
      for (const entry of parsedReadEntries) {
        if (eligibleSet.has(entry.id)) {
          verifiedReadIdSet.add(entry.id);
          emitAcquire(entry, 'story_read');
        }
      }
    }
  }

  if (commitDelivery) {
    const eagerGainIds = Array.isArray(evalResult?.firstGainDeliveredIds)
      ? evalResult.firstGainDeliveredIds
      : (intentSettling && intent?.entryId ? [intent.entryId] : []);
    for (const id of eagerGainIds) {
      const entry = bookPoolFindEntry(catalog, { entryId: id });
      if (entry) {
        const gainSource = intentSettling && bookPoolFindEntry(catalog, intent) === entry ? 'shop_intent' : 'wake';
        emitReadGain(entry, gainSource);
      }
    }
    const condGainIds = Array.isArray(evalResult?.conditionalFirstGainIds) ? evalResult.conditionalFirstGainIds : [];
    for (const id of condGainIds) {
      const entry = bookPoolFindEntry(catalog, { entryId: id });
      if (entry && verifiedReadIdSet.has(entry.id)) emitReadGain(entry, 'story_read');
    }
  }

  return events;
}

function bookPoolProjectCatalog({ catalog, snapshot }) {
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

function createBookDomain() {
  return {
    id: 'book', label: '书籍', version: 1, capabilities: ['wakeCatalog', 'bookShop'], skipSamplingInPureChassis: true,
    worldbook: { includeDisabled: true, parseEntries: rows => bookPoolCatalog(parseBookEntries(rows)) },
    persistence: createBookJournalPersistence(),
    vglDomain: BOOK_POOL_VGL, injectionSlot: BOOK_INJECTION_SLOT, extraInjectionSlots: [BOOK_SHOP_SLOT],
    evaluate: bookPoolEvaluateDomain,
    reduceDelivery: bookPoolReduceDomainDelivery,
    collectTurnEvents: bookPoolCollectDomainEvents,
    wakeCatalogRows: ({ catalog, output }) => (catalog?.books || [])
      .filter(entry => bookPoolCanWake(entry) && !entryLegacyKeys(entry).some(key => output?.mutedIds?.includes(key)))
      .map(entry => ({ domain: 'book', entry })),
    projectCodex: ({ catalog, occultEnabled }) => ({ books: catalog?.books || [], occultEnabled }),
    projectCatalog: bookPoolProjectCatalog
  };
}

module.exports = {
  createBookDomain,
  BOOK_POOL_VGL,
  parseBookEntries,
  parseBookPublishSchedule,
  isBookPublishedToday,
  selectBookBinding,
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
