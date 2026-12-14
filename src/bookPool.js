const { parseBookEntries, parseBookPublishSchedule, isBookPublishedToday, selectBookBinding } = require('./bookCatalog');
const { poolAdmMatchGeo } = require('./poolAdmission');
const { biomeLexScan, biomeLexAffinity } = require('./catalog/geoCatalog');
const { BOOK_INJECTION_SLOT } = require('./injectionRegistry');

function bookPoolCanWake(entry) {
  return entry.enabled !== false && !entry.disabled && entry.refreshMode === '按需唤醒'
    && entry.infoTier !== '失传' && entry.admission?.onDemandEligible !== false;
}

function bookPoolLocal(scope, site) {
  if (!scope?.declared || (scope.unrestricted && !scope.authoredGeo?.macroScopes?.length)) return false;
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

// Scope is a hard gate for topical matches only. Never infer a settlement from
// a regional tag: the environment kernel already resolved the actual leaf.
function bookPoolRankWake(entry, direct, { site = {}, calendarState } = {}) {
  if (!bookPoolCanWake(entry)) return null;
  const scope = entry.geoScope;
  const local = bookPoolLocal(scope, site);
  const periodical = entry.isPeriodical || entry.category === '文学民俗-期刊杂志' || Boolean(entry.publishSchedule);
  const civilized = site.gateMode === 'city' || site.gateMode === 'sanctuary';
  if (!direct && (!local || (periodical && !civilized))) return null;
  const today = isBookPublishedToday(entry.publishSchedule, calendarState);
  const biomes = biomeLexScan(site.raw || '', site.tags || []);
  if (civilized) biomes.push('city');
  const affinity = biomeLexAffinity(entry.biomes, biomes);
  const specificity = !local ? 0 : scope.places.length ? 3 : scope.subRegionIds.length ? 2 : scope.unrestricted ? 0 : 1;
  const score = (entry.rarityWeight ?? 0) * affinity + specificity * 0.1 + (today ? 0.5 : 0);
  return { score, today, periodical, referenceOnly: !local || (periodical && !civilized) };
}

function bookPoolRenderWake(hit, { site, occultEnabled, scalar }) {
  const { entry, rank } = hit;
  const name = scalar(entry.name);
  const summary = scalar(entry.publicSummary);
  if (!name || !summary) return '';
  const binding = selectBookBinding(entry, site);
  const chapters = (entry.chapters || []).map(chapter => scalar(chapter.title)).filter(Boolean);
  const hidden = scalar(entry.hiddenSummary);
  const note = occultEnabled && scalar(entry.occultNote);
  const rawSchedule = scalar(entry.publishSchedule);
  const schedule = rawSchedule && !/^(?:不适用|无|none|-|—)$/i.test(rawSchedule) ? rawSchedule : '';
  return [
    `【书籍｜${name}】${scalar(entry.category)}｜${scalar(entry.infoTier)}${rank.today ? '｜今日刚出最新一期' : ''}${schedule ? `｜更新日：${schedule}` : ''}`,
    rank.referenceOnly && '仅限书目介绍，不得虚构当地报摊、售卖或实物偶遇。',
    binding && `装帧：${scalar(binding.name)}（${scalar(binding.quality)}）｜${scalar(binding.appearance)}`,
    `核心定义：${summary}${hidden ? `；【暗线，未深读前勿向角色剧透】${hidden}` : ''}`,
    note && `性质与神秘学定性：${note}`,
    chapters.length && `目录：${chapters.join('、')}`,
    rank.periodical && '可结合所在城市与日期自由编撰当期地方头条。'
  ].filter(Boolean).join('\n');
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
    id: 'book', label: '书籍', version: 1, capabilities: ['wakeCatalog'], skipSamplingInPureChassis: true,
    worldbook: { includeDisabled: true, parseEntries: rows => bookPoolCatalog(parseBookEntries(rows)) },
    vglDomain: BOOK_POOL_VGL, injectionSlot: BOOK_INJECTION_SLOT,
    evaluate: ({ poolPolicy }) => ({ mutedIds: poolPolicy.mutedIds || [] }),
    wakeCatalogRows: ({ catalog, output }) => (catalog?.books || [])
      .filter(entry => bookPoolCanWake(entry) && !output?.mutedIds?.includes(entry.id))
      .map(entry => ({ domain: 'book', entry })),
    projectCodex: ({ catalog, occultEnabled }) => ({ books: catalog?.books || [], occultEnabled }),
    projectCatalog: ({ catalog, snapshot }) => bookPoolCatalog(catalog.books.map(entry => ({ ...entry,
      isPublishedToday: !snapshot?.awaitingWorldTime && isBookPublishedToday(entry.publishSchedule, snapshot?.time)
    })))
  };
}

module.exports = { createBookDomain, BOOK_POOL_VGL, parseBookEntries, parseBookPublishSchedule, isBookPublishedToday, selectBookBinding };
