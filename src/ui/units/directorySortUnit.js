const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID, GEO_BIOME_LABELS } = require('../../catalog/geoCatalog');

const CODEX_SORT_DEFAULT = 'prob_desc';
const CODEX_SORT_OPTIONS = Object.freeze([
  ['prob_desc', '概率优先'],
  ['name_asc', '名称 A→Z'],
  ['name_desc', '名称 Z→A'],
  ['collected_first', '已录优先'],
  ['source_order', '图鉴原序']
]);

const CODEX_SEARCH_STRIP_RE = /[ \t\r\n\u200b-\u200d\ufeff·•・‧∙⋅\-－—–_~～:：,，.。!！?？;；/／\\|｜'‘’"“”`´《》〈〉〔〕【】〖〗（）()\[\]{}]+/g;
const CODEX_SEARCH_BIOME_FALLBACK = Object.freeze({
  forest: '森林', woodland: '林地', woods: '森林', jungle: '雨林',
  mountain: '山地', mountains: '山地', alpine: '高山', peak: '山峰', cliff: '崖壁',
  highland: '高原', plateau: '高原', hill: '丘陵', hills: '丘陵',
  plain: '平原', plains: '平原', grassland: '草原', meadow: '草甸', steppe: '荒原',
  desert: '荒漠', sand: '沙地', wasteland: '荒原', badlands: '恶地',
  swamp: '沼泽', marsh: '湿地', wetland: '湿地', bog: '泥沼',
  river: '河湖', lake: '河湖', water: '水域', stream: '溪流',
  coast: '海岸', coastal: '海岸', sea: '海洋', ocean: '海洋', island: '海岛', beach: '滩涂',
  cave: '洞穴', cavern: '洞穴', underground: '地下', subterranean: '地下', mine: '矿道',
  snow: '雪原', ice: '冰川', glacier: '冰川', tundra: '冻土', frost: '霜原',
  volcano: '火山', volcanic: '火山', lava: '熔岩', ash: '灰烬地',
  ruin: '遗迹', ruins: '遗迹', ancient_ruins: '古迹', battlefield: '古战场',
  urban: '聚落', city: '城镇', town: '村镇', village: '村落', farmland: '农田',
  canyon: '峡谷', valley: '山谷', gorge: '峡谷', oasis: '绿洲',
  sanctuary: '圣地', shrine: '圣地'
});

const CODEX_SEARCH_GEO_CACHE = new WeakMap();
const CODEX_SEARCH_STATIC_GEO_KEY = Object.freeze({ staticFallback: true });

function codexSearchFold(raw) {
  const s = String(raw == null ? '' : raw);
  const norm = typeof s.normalize === 'function' ? s.normalize('NFKC') : s;
  return norm.toLowerCase().trim();
}

function codexSearchNormalize(raw) {
  return codexSearchFold(raw).replace(CODEX_SEARCH_STRIP_RE, '');
}

function codexSearchParseQuery(rawQuery) {
  const folded = codexSearchFold(rawQuery);
  if (!folded) {
    return { active: false, fullCompact: '', tokens: [], rawTokens: [], punctuationOnly: false };
  }
  const rawParts = folded.split(/\s+/).filter(Boolean);
  const compactParts = rawParts.map(part => part.replace(CODEX_SEARCH_STRIP_RE, '')).filter(Boolean);
  const fullCompact = folded.replace(CODEX_SEARCH_STRIP_RE, '');
  if (compactParts.length > 0) {
    return { active: true, fullCompact, tokens: compactParts, rawTokens: rawParts, punctuationOnly: false };
  }
  return { active: true, fullCompact: folded, tokens: rawParts, rawTokens: rawParts, punctuationOnly: true };
}

function codexSearchEntryAliases(entry) {
  if (!entry || typeof entry !== 'object') return [];
  const fields = (entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const rawSources = [
    ...(Array.isArray(entry.aliases) ? entry.aliases : [entry.aliases]),
    entry.nickname,
    entry.alias,
    fields['外号'],
    fields['别名'],
    fields['别称'],
    fields['俗称']
  ];
  const out = [];
  const seen = new Set();
  for (const item of rawSources) {
    if (item == null) continue;
    const parts = String(item).split(/[、,，;；/／|｜\r\n]+/);
    for (const part of parts) {
      const clean = part.trim();
      if (!clean || /^(?:无|none|null|undefined)$/i.test(clean)) continue;
      if (!seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  return out;
}

function codexSearchResolveGeoIndex(api, explicitGeo) {
  let effGeo = explicitGeo && Array.isArray(explicitGeo.regions) ? explicitGeo : null;
  if (!effGeo && api && api.environment && typeof api.environment.getEffectiveGeo === 'function') {
    try {
      const candidate = api.environment.getEffectiveGeo();
      if (candidate && (Array.isArray(candidate.regions) || candidate.regionById || candidate.subRegionById)) {
        effGeo = candidate;
      }
    } catch (e) { /* fallback to static catalog */ }
  }
  const cacheKey = effGeo || CODEX_SEARCH_STATIC_GEO_KEY;
  if (CODEX_SEARCH_GEO_CACHE.has(cacheKey)) return CODEX_SEARCH_GEO_CACHE.get(cacheKey);

  const regions = (effGeo && Array.isArray(effGeo.regions) && effGeo.regions.length) ? effGeo.regions : REGIONS;
  const regionById = Object.assign({}, REGION_BY_ID, (effGeo && effGeo.regionById) || {});
  const subRegionById = Object.assign({}, SUBREGION_BY_ID, (effGeo && effGeo.subRegionById) || {});
  const termToParentRegions = new Map();
  const knownTermPairs = [];
  const termToParentRegionIds = new Map();
  const knownTermIdPairs = [];
  const regionIdByNorm = new Map();

  const registerMacroAlias = (term, regionId) => {
    const key = codexSearchNormalize(term);
    if (!key || !regionId) return;
    if (!regionIdByNorm.has(key)) regionIdByNorm.set(key, regionId);
  };

  const registerTerm = (term, parentNames, parentRegionId) => {
    const key = codexSearchNormalize(term);
    if (!key || key.length < 2) return;
    let bucket = termToParentRegions.get(key);
    if (!bucket) {
      bucket = new Set();
      termToParentRegions.set(key, bucket);
      knownTermPairs.push([key, bucket]);
    }
    for (const pName of parentNames) {
      if (pName) bucket.add(pName);
    }
    if (parentRegionId) {
      let idBucket = termToParentRegionIds.get(key);
      if (!idBucket) {
        idBucket = new Set();
        termToParentRegionIds.set(key, idBucket);
        knownTermIdPairs.push([key, idBucket]);
      }
      idBucket.add(parentRegionId);
    }
  };

  for (const reg of regions) {
    if (!reg || !reg.id) continue;
    if (!regionById[reg.id]) regionById[reg.id] = reg;
    const parentNames = [reg.name, reg.shortName].map(v => String(v || '').trim()).filter(Boolean);
    registerMacroAlias(reg.id, reg.id);
    registerMacroAlias(reg.name, reg.id);
    registerMacroAlias(reg.shortName, reg.id);
    for (const mt of (Array.isArray(effGeo && effGeo.macroTerms && effGeo.macroTerms[reg.id]) ? effGeo.macroTerms[reg.id] : [])) {
      registerMacroAlias(mt, reg.id);
      registerTerm(mt, parentNames, reg.id);
    }
    registerTerm(reg.name, parentNames, reg.id);
    registerTerm(reg.shortName, parentNames, reg.id);
    for (const kw of (Array.isArray(reg.keywords) ? reg.keywords : [])) {
      registerTerm(kw, parentNames, reg.id);
    }
    for (const sub of (Array.isArray(reg.subRegions) ? reg.subRegions : [])) {
      if (!sub || !sub.id) continue;
      if (!subRegionById[sub.id]) subRegionById[sub.id] = sub;
      registerTerm(sub.name, parentNames, reg.id);
      if (sub.shortName) registerTerm(sub.shortName, parentNames, reg.id);
      for (const kw of (Array.isArray(sub.keywords) ? sub.keywords : [])) {
        registerTerm(kw, parentNames, reg.id);
      }
    }
  }

  for (const sub of Object.values(subRegionById)) {
    if (!sub || !sub.regionId) continue;
    const parent = regionById[sub.regionId];
    if (!parent) continue;
    const parentNames = [parent.name, parent.shortName].map(v => String(v || '').trim()).filter(Boolean);
    registerTerm(sub.name, parentNames, sub.regionId);
    if (sub.shortName) registerTerm(sub.shortName, parentNames, sub.regionId);
    for (const st of (Array.isArray(effGeo && effGeo.subTerms && effGeo.subTerms[sub.id]) ? effGeo.subTerms[sub.id] : [])) {
      registerTerm(st, parentNames, sub.regionId);
    }
    for (const kw of (Array.isArray(sub.keywords) ? sub.keywords : [])) {
      registerTerm(kw, parentNames, sub.regionId);
    }
  }

  const built = {
    regions,
    regionById,
    subRegionById,
    termToParentRegions,
    knownTermPairs,
    termToParentRegionIds,
    knownTermIdPairs,
    regionIdByNorm
  };
  CODEX_SEARCH_GEO_CACHE.set(cacheKey, built);
  return built;
}

function codexSearchBuildGeoTokens(entry, presentation, api, options) {
  if (!entry || typeof entry !== 'object') return [];
  const opts = options || {};
  const geoIdx = codexSearchResolveGeoIndex(api, opts.effectiveGeo);
  const rule = (entry.rule && typeof entry.rule === 'object') ? entry.rule : {};
  const scope = entry.v2GeoScope || entry.geoScope || rule.v2GeoScope || rule.geoScope || {};
  const authoredGeo = (presentation && presentation.authoredGeo) || scope.authoredGeo || null;
  const fields = (entry.fields && typeof entry.fields === 'object') ? entry.fields : {};

  const excludedIds = new Set([
    ...(Array.isArray(entry.excludedRegionIds) ? entry.excludedRegionIds : []),
    ...(Array.isArray(entry.excludedSubRegionIds) ? entry.excludedSubRegionIds : []),
    ...(Array.isArray(rule.excludedRegions) ? rule.excludedRegions : []),
    ...(Array.isArray(rule.excludedSubRegions) ? rule.excludedSubRegions : []),
    ...(Array.isArray(scope.excludedRegionIds) ? scope.excludedRegionIds : []),
    ...(Array.isArray(scope.excludedSubRegionIds) ? scope.excludedSubRegionIds : [])
  ].map(v => String(v || '').trim()).filter(Boolean));

  const excludedTerms = new Set();
  excludedIds.forEach(id => {
    const sub = geoIdx.subRegionById[id];
    if (sub) {
      if (sub.name) excludedTerms.add(sub.name);
      (Array.isArray(sub.keywords) ? sub.keywords : []).forEach(kw => { if (kw) excludedTerms.add(kw); });
    }
    const reg = geoIdx.regionById[id];
    if (reg) {
      if (reg.name) excludedTerms.add(reg.name);
      if (reg.shortName) excludedTerms.add(reg.shortName);
    }
  });

  const wholeIds = [...new Set([
    ...(Array.isArray(entry.wholeRegionIds) ? entry.wholeRegionIds : []),
    ...(Array.isArray(rule.wholeRegionIds) ? rule.wholeRegionIds : []),
    ...(Array.isArray(scope.wholeRegionIds) ? scope.wholeRegionIds : [])
  ].map(v => String(v || '').trim()).filter(Boolean))];

  const regIds = [...new Set([
    ...(Array.isArray(entry.regionIds) ? entry.regionIds : []),
    ...(Array.isArray(rule.regions) ? rule.regions : []),
    ...(Array.isArray(scope.regionIds) ? scope.regionIds : [])
  ].map(v => String(v || '').trim()).filter(Boolean))];

  const subIds = [...new Set([
    ...(Array.isArray(entry.subRegionIds) ? entry.subRegionIds : []),
    ...(Array.isArray(rule.subRegions) ? rule.subRegions : []),
    ...(Array.isArray(scope.subRegionIds) ? scope.subRegionIds : []),
    ...(Array.isArray(scope.subRegions) ? scope.subRegions : [])
  ].map(v => String(v || '').trim()).filter(Boolean))];

  const scopePlaces = (Array.isArray(scope.places) ? scope.places : [])
    .map(p => String((p && (p.term || p.raw || p.name)) || p || '').trim())
    .filter(Boolean);

  let hasAllContinentToken = false;
  const explicitAuthoredTerms = [];
  const collectAuthoredText = rawVal => {
    if (rawVal == null) return;
    const list = Array.isArray(rawVal) ? rawVal : [rawVal];
    for (const item of list) {
      const parts = String(item == null ? '' : item).split(/[、,，;；/／|｜\r\n]+/);
      for (const part of parts) {
        const clean = part.trim();
        if (!clean || /^(?:无|none|null|undefined)$/i.test(clean)) continue;
        if (/^(?:全大陆|全大陆广域|all|any|every|\*)$/i.test(clean) || /^全大陆/.test(clean)) {
          hasAllContinentToken = true;
          continue;
        }
        if (/^[A-Za-z0-9_:-]+$/.test(clean)) continue;
        explicitAuthoredTerms.push(clean);
      }
    }
  };

  if (authoredGeo && typeof authoredGeo === 'object') {
    collectAuthoredText(authoredGeo.places);
    collectAuthoredText(authoredGeo.subRegions);
    collectAuthoredText(authoredGeo.regions);
    collectAuthoredText(authoredGeo.macroScopes);
  }
  for (const fk of ['出现大区', '出现子区', '出现城市/区域', '常见地带', '显现地带', '适用大区', '适用子区']) {
    collectAuthoredText(fields[fk]);
  }
  if (Array.isArray(opts.extraGeoTexts)) {
    opts.extraGeoTexts.forEach(collectAuthoredText);
  }

  const out = [];
  const seen = new Set();
  const pushTerm = raw => {
    const val = String(raw || '').trim();
    if (!val || excludedTerms.has(val)) return;
    if (!seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  };

  const isGlobalScope = Boolean(scope.unrestricted) || regIds.length >= 13 || wholeIds.length >= 13;
  if (isGlobalScope) {
    if (hasAllContinentToken || scope.unrestricted || (subIds.length === 0 && scopePlaces.length === 0 && explicitAuthoredTerms.length === 0)) {
      pushTerm('全大陆');
      pushTerm('全大陆广域');
    }
  }

  for (const sid of subIds) {
    if (excludedIds.has(sid)) continue;
    const sub = geoIdx.subRegionById[sid];
    if (sub) {
      pushTerm(sub.name);
      for (const kw of (Array.isArray(sub.keywords) ? sub.keywords : [])) pushTerm(kw);
      const parent = geoIdx.regionById[sub.regionId];
      if (parent && !excludedIds.has(parent.id)) {
        pushTerm(parent.name);
        pushTerm(parent.shortName);
      }
    }
  }

  if (!isGlobalScope) {
    const regionsNarrowedBySub = new Set(
      subIds.map(sid => geoIdx.subRegionById[sid] && geoIdx.subRegionById[sid].regionId).filter(Boolean)
    );
    const hasSpecificPlaces = scopePlaces.length > 0
      || Boolean(authoredGeo && Array.isArray(authoredGeo.places) && authoredGeo.places.length > 0);
    for (const rid of [...new Set([...wholeIds, ...regIds])]) {
      if (excludedIds.has(rid)) continue;
      const reg = geoIdx.regionById[rid];
      const subAsReg = !reg ? geoIdx.subRegionById[rid] : null;
      if (reg) {
        pushTerm(reg.name);
        pushTerm(reg.shortName);
        if (wholeIds.includes(rid) || (!regionsNarrowedBySub.has(rid) && !hasSpecificPlaces)) {
          for (const kw of (Array.isArray(reg.keywords) ? reg.keywords : [])) pushTerm(kw);
        }
      } else if (subAsReg) {
        pushTerm(subAsReg.name);
        for (const kw of (Array.isArray(subAsReg.keywords) ? subAsReg.keywords : [])) pushTerm(kw);
        const parent = geoIdx.regionById[subAsReg.regionId];
        if (parent && !excludedIds.has(parent.id)) {
          pushTerm(parent.name);
          pushTerm(parent.shortName);
        }
      }
    }
  }

  const rollupTermToParent = term => {
    const norm = codexSearchNormalize(term);
    if (!norm) return;
    const directParents = geoIdx.termToParentRegions.get(norm);
    if (directParents) {
      directParents.forEach(pushTerm);
      return;
    }
    if (norm.length >= 3) {
      for (const [knownKey, parents] of geoIdx.knownTermPairs) {
        if (knownKey.length >= 2 && norm.includes(knownKey)) {
          parents.forEach(pushTerm);
        }
      }
    }
  };

  for (const place of scopePlaces) {
    pushTerm(place);
    rollupTermToParent(place);
  }
  for (const term of explicitAuthoredTerms) {
    pushTerm(term);
    rollupTermToParent(term);
  }

  // Biomes / terrain / habitat tags
  const biomeLex = api && api.environment && typeof api.environment.getBiomeLexicon === 'function'
    ? api.environment.getBiomeLexicon()
    : null;
  const lexById = new Map(Array.isArray(biomeLex) ? biomeLex.map(r => [r.id, r.label]) : []);
  const rawBiomes = [
    ...(Array.isArray(presentation && presentation.biomeIds) ? presentation.biomeIds : []),
    ...(Array.isArray(entry.biomeIds) ? entry.biomeIds : []),
    ...(Array.isArray(entry.terrainTags) ? entry.terrainTags : []),
    ...(Array.isArray(rule.biomes) ? rule.biomes : []),
    ...(Array.isArray(rule.terrainTags) ? rule.terrainTags : []),
    ...(Array.isArray(entry.terrain) ? entry.terrain : (entry.terrain ? [entry.terrain] : [])),
    fields['出现地貌'] || '',
    fields['亲和地貌'] || '',
    ...(Array.isArray(presentation?.terrainAffinity?.requiredLabels) ? presentation.terrainAffinity.requiredLabels : []),
    ...(Array.isArray(presentation?.terrainAffinity?.requested) ? presentation.terrainAffinity.requested : [])
  ];
  for (const bRaw of rawBiomes) {
    for (const part of String(bRaw == null ? '' : bRaw).split(/[、,，;；/／|｜\s]+/)) {
      const k = part.trim();
      if (!k || /^(?:无|none|null|undefined)$/i.test(k)) continue;
      if (/^(?:all|any|every|\*)$/i.test(k)) { pushTerm('全地貌'); continue; }
      const mapped = lexById.get(k)
        || (GEO_BIOME_LABELS && GEO_BIOME_LABELS[k])
        || CODEX_SEARCH_BIOME_FALLBACK[k.toLowerCase()];
      if (mapped) pushTerm(mapped);
      else if (!/^[A-Za-z0-9_:-]+$/.test(k)) pushTerm(k);
    }
  }

  return out;
}

function codexSearchEvaluate(rawQuery, tiers) {
  const q = codexSearchParseQuery(rawQuery);
  if (!q.active) return { matched: true, tier: 0, rank: 0 };
  const t = tiers && typeof tiers === 'object' ? tiers : {};
  const norm = q.punctuationOnly ? codexSearchFold : codexSearchNormalize;
  const toList = arr => (Array.isArray(arr) ? arr : (arr != null ? [arr] : []))
    .map(norm)
    .filter(Boolean);

  const pList = toList(t.primaryNames);
  const aList = toList(t.aliases);
  const titleList = toList(t.titles);
  const tier1List = [...pList, ...aList, ...titleList];
  const gList = toList(t.geo);
  const eList = toList(t.extra);

  if (q.fullCompact) {
    if (pList.some(s => s === q.fullCompact)) return { matched: true, tier: 1, rank: 1 };
    if (aList.some(s => s === q.fullCompact) || pList.some(s => s.startsWith(q.fullCompact))) {
      return { matched: true, tier: 1, rank: 2 };
    }
    if (tier1List.some(s => s.includes(q.fullCompact))) {
      return { matched: true, tier: 1, rank: 3 };
    }
  }

  let hitTier1 = 0;
  let hitTier2 = 0;
  let hitTier3 = 0;
  for (const tok of q.tokens) {
    if (tier1List.some(s => s.includes(tok))) {
      hitTier1 += 1;
    } else if (gList.some(s => s.includes(tok))) {
      hitTier2 += 1;
    } else if (eList.some(s => s.includes(tok))) {
      hitTier3 += 1;
    } else {
      return { matched: false, tier: 0, rank: 99 };
    }
  }

  const totalTokens = q.tokens.length;
  if (hitTier1 === totalTokens) return { matched: true, tier: 1, rank: 3 };
  if (hitTier1 > 0) return { matched: true, tier: 1, rank: 4 };
  if (hitTier2 === totalTokens) {
    const exactOrPrefixGeo = Boolean(q.fullCompact && gList.some(s => s === q.fullCompact || s.startsWith(q.fullCompact)));
    return { matched: true, tier: 2, rank: exactOrPrefixGeo ? 5 : 6 };
  }
  if (hitTier2 > 0) return { matched: true, tier: 2, rank: 7 };
  return { matched: true, tier: 3, rank: 8 };
}

const dirSortValidModes = new Set(CODEX_SORT_OPTIONS.map(([mode]) => mode));
const dirSortCollator = (() => {
  try {
    return new Intl.Collator(['zh-Hans-CN-u-co-pinyin', 'zh-CN', 'zh'], { numeric: true, sensitivity: 'base' });
  } catch (e) {
    return null;
  }
})();

function dirSortCompareText(a, b) {
  const left = String(a == null ? '' : a);
  const right = String(b == null ? '' : b);
  if (dirSortCollator) return dirSortCollator.compare(left, right);
  return left.localeCompare(right, 'zh');
}

function dirSortNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function dirSortBool(value) {
  return value === true;
}

function dirSortNormalizeMeta(raw, catalogIndex) {
  const meta = raw && typeof raw === 'object' ? raw : {};
  return {
    pinTop: dirSortBool(meta.pinTop),
    codexOnly: dirSortBool(meta.codexOnly),
    inHerePool: dirSortBool(meta.inHerePool),
    probFrac: Math.max(0, Math.min(1, dirSortNum(meta.probFrac))),
    isRevealed: dirSortBool(meta.isRevealed),
    isCollected: dirSortBool(meta.isCollected),
    publicTitle: String(meta.publicTitle == null ? '' : meta.publicTitle),
    macroCategory: String(meta.macroCategory == null ? '' : meta.macroCategory),
    subkindRank: dirSortNum(meta.subkindRank),
    searchTier: Math.max(0, dirSortNum(meta.searchTier, 0)),
    searchRank: Math.max(0, dirSortNum(meta.searchRank, 0)),
    catalogIndex: dirSortNum(meta.catalogIndex, catalogIndex)
  };
}

function dirSortCompareSource(a, b) {
  return a.subkindRank - b.subkindRank || a.catalogIndex - b.catalogIndex;
}

function dirSortCompareProb(a, b) {
  if (a.pinTop !== b.pinTop) return a.pinTop ? -1 : 1;
  if (a.inHerePool !== b.inHerePool) return a.inHerePool ? -1 : 1;
  if (Math.abs(a.probFrac - b.probFrac) > 1e-9) return b.probFrac - a.probFrac;
  if (a.isCollected !== b.isCollected) return a.isCollected ? -1 : 1;
  if (a.subkindRank !== b.subkindRank) return a.subkindRank - b.subkindRank;
  if (a.isRevealed && b.isRevealed) {
    const byTitle = dirSortCompareText(a.publicTitle, b.publicTitle);
    if (byTitle) return byTitle;
  }
  return a.catalogIndex - b.catalogIndex;
}

function normalizeCodexSortMode(rawMode, opts) {
  const fallback = opts && dirSortValidModes.has(opts.defaultMode) ? opts.defaultMode : CODEX_SORT_DEFAULT;
  return dirSortValidModes.has(rawMode) ? rawMode : fallback;
}

function resolveCodexDomainSortMode(UI, domainId, pageState) {
  const fromUi = UI && UI.codexSortByDomain && UI.codexSortByDomain[domainId];
  const fromPage = pageState && pageState.sortMode;
  return normalizeCodexSortMode(fromUi || fromPage);
}

function setCodexDomainSortMode(UI, domainId, nextMode, pageState) {
  const mode = normalizeCodexSortMode(nextMode);
  if (UI && typeof UI === 'object') {
    if (!UI.codexSortByDomain || typeof UI.codexSortByDomain !== 'object') UI.codexSortByDomain = {};
    UI.codexSortByDomain[domainId] = mode;
  }
  if (pageState && typeof pageState === 'object') pageState.sortMode = mode;
  return mode;
}

function dirSortCompareNormalized(sortMode, left, right) {
  if (left.searchTier > 0 || right.searchTier > 0) {
    const lt = left.searchTier > 0 ? left.searchTier : 99;
    const rt = right.searchTier > 0 ? right.searchTier : 99;
    if (lt !== rt) return lt - rt;
    if (left.searchRank !== right.searchRank) return left.searchRank - right.searchRank;
  }
  if (left.codexOnly !== right.codexOnly) return left.codexOnly ? 1 : -1;
  if (sortMode === 'source_order') return dirSortCompareSource(left, right);
  if (sortMode === 'name_asc' || sortMode === 'name_desc') {
    if (left.isRevealed !== right.isRevealed) return left.isRevealed ? -1 : 1;
    if (left.isRevealed && right.isRevealed) {
      const byTitle = dirSortCompareText(left.publicTitle, right.publicTitle);
      if (byTitle) return sortMode === 'name_asc' ? byTitle : -byTitle;
      return dirSortCompareSource(left, right);
    }
    const byCategory = dirSortCompareText(left.macroCategory, right.macroCategory);
    return byCategory || dirSortCompareSource(left, right);
  }
  if (sortMode === 'collected_first' && left.isCollected !== right.isCollected) {
    return left.isCollected ? -1 : 1;
  }
  return dirSortCompareProb(left, right);
}

function createCodexSortComparator(mode, extractMeta) {
  const sortMode = normalizeCodexSortMode(mode);
  const extractor = typeof extractMeta === 'function' ? extractMeta : () => ({});
  return (leftItem, rightItem) => {
    const left = dirSortNormalizeMeta(extractor(leftItem, leftItem && leftItem.__dirSortIndex), 0);
    const right = dirSortNormalizeMeta(extractor(rightItem, rightItem && rightItem.__dirSortIndex), 0);
    return dirSortCompareNormalized(sortMode, left, right);
  };
}

function sortCodexDirectoryEntries(entries, options) {
  const source = Array.isArray(entries) ? entries : [];
  const opts = options || {};
  const extractor = typeof opts.extractMeta === 'function' ? opts.extractMeta : () => ({});
  const sortMode = normalizeCodexSortMode(opts.mode);
  return source
    .map((entry, catalogIndex) => ({ entry, catalogIndex, meta: dirSortNormalizeMeta(extractor(entry, catalogIndex), catalogIndex) }))
    .sort((a, b) => dirSortCompareNormalized(sortMode, a.meta, b.meta))
    .map(row => row.entry);
}

function sortCodexDirectoryGroups(groups, options) {
  const source = Array.isArray(groups) ? groups : [];
  const opts = options || {};
  const extractor = typeof opts.extractMeta === 'function' ? opts.extractMeta : () => ({});
  return source.map(group => {
    if (!group || typeof group !== 'object') return group;
    const items = Array.isArray(group.items) ? group.items : [];
    return Object.assign({}, group, {
      items: sortCodexDirectoryEntries(items, { mode: opts.mode, extractMeta: extractor })
    });
  });
}

function buildCodexSortControlSpec(cfg) {
  const c = cfg || {};
  const domainId = String(c.domainId || 'weather');
  const value = normalizeCodexSortMode(c.value);
  const options = Array.isArray(c.options) && c.options.length ? c.options : CODEX_SORT_OPTIONS;
  return {
    type: 'select',
    key: domainId,
    label: '排序',
    attrName: 'data-aw-codex-sort',
    value,
    options,
    onChange: c.onChange
  };
}

function codexResolveCurrentRegionInfo(UI, api, opts, explicitGeo) {
  const candidates = [
    UI && UI.snapshot,
    UI && UI.currentSnap,
    api && api.store && typeof api.store.getSnapshot === 'function' ? api.store.getSnapshot() : null,
    api && api.environment && typeof api.environment.getCurrentSnapshot === 'function' ? api.environment.getCurrentSnapshot() : null,
    api && typeof api.getWeatherSnapshot === 'function' ? api.getWeatherSnapshot() : null,
    opts && typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null
  ];
  let snap = null;
  let rawId = '';
  for (const cand of candidates) {
    if (!cand || typeof cand !== 'object') continue;
    if (!snap) snap = cand;
    if (cand.awaitingWorldTime === true) continue;
    const rid = String(
      (cand.location && cand.location.regionId)
      || (cand.currentRegion && cand.currentRegion.id)
      || (cand.environment && cand.environment.location && cand.environment.location.regionId)
      || ''
    ).trim();
    if (rid) {
      snap = cand;
      rawId = rid;
      break;
    }
  }
  if (!rawId) {
    return { hasRegion: false, regionId: '', regionName: '', awaitingLocation: true };
  }
  const geoIdx = codexSearchResolveGeoIndex(api, explicitGeo);
  let canonicalId = rawId;
  if (!geoIdx.regionById[canonicalId]) {
    const sub = geoIdx.subRegionById[canonicalId];
    if (sub && sub.regionId) {
      canonicalId = sub.regionId;
    } else {
      const mapped = geoIdx.regionIdByNorm.get(codexSearchNormalize(canonicalId));
      if (mapped) canonicalId = mapped;
    }
  }
  const reg = geoIdx.regionById[canonicalId];
  const regionName = String(
    (reg && (reg.shortName || reg.name))
    || (snap && snap.currentRegion && (snap.currentRegion.shortName || snap.currentRegion.name))
    || canonicalId
  ).trim();
  return { hasRegion: true, regionId: canonicalId, regionName, awaitingLocation: false };
}

function matchesCurrentRegion(entry, regionId, options) {
  if (!entry || typeof entry !== 'object') return false;
  const rawTarget = String(regionId == null ? '' : regionId).trim();
  if (!rawTarget) return false;
  const opts = options || {};
  const geoIdx = codexSearchResolveGeoIndex(opts.api, opts.effectiveGeo);

  let targetRegionId = rawTarget;
  if (!geoIdx.regionById[targetRegionId]) {
    const sub = geoIdx.subRegionById[targetRegionId];
    if (sub && sub.regionId) {
      targetRegionId = sub.regionId;
    } else {
      const mapped = geoIdx.regionIdByNorm.get(codexSearchNormalize(targetRegionId));
      if (mapped) targetRegionId = mapped;
    }
  }

  const rule = (entry.rule && typeof entry.rule === 'object') ? entry.rule : {};
  const ruleGeo = (rule.geo && typeof rule.geo === 'object') ? rule.geo : {};
  const scope = entry.v2GeoScope
    || entry.geoScope
    || rule.v2GeoScope
    || rule.geoScope
    || (entry.geography && typeof entry.geography === 'object' ? entry.geography : null)
    || null;
  const authoredGeo = (opts.presentation && opts.presentation.authoredGeo)
    || (scope && scope.authoredGeo)
    || null;
  const fields = (entry.fields && typeof entry.fields === 'object') ? entry.fields : {};

  const resolveMacroId = token => {
    const t = String(token == null ? '' : token).trim();
    if (!t) return '';
    if (geoIdx.regionById[t]) return t;
    const mapped = geoIdx.regionIdByNorm.get(codexSearchNormalize(t));
    return mapped || t;
  };

  // 1. Explicit macro-region exclusion always filters out
  const excludedRaw = [
    ...(Array.isArray(entry.excludedRegionIds) ? entry.excludedRegionIds : []),
    ...(Array.isArray(entry.excludedRegions) ? entry.excludedRegions : []),
    ...(Array.isArray(rule.excludedRegions) ? rule.excludedRegions : []),
    ...(Array.isArray(rule.excludedRegionIds) ? rule.excludedRegionIds : []),
    ...(Array.isArray(ruleGeo.excludedRegions) ? ruleGeo.excludedRegions : []),
    ...(Array.isArray(scope && scope.excludedRegionIds) ? scope.excludedRegionIds : [])
  ];
  if (!scope && fields['排除大区'] != null) {
    String(fields['排除大区']).split(/[、,，;；/／|｜\r\n]+/).forEach(part => {
      const clean = part.trim();
      if (clean && !/^(?:无|没有|不限|none|null|undefined)$/i.test(clean)) excludedRaw.push(clean);
    });
  }
  for (const ex of excludedRaw) {
    if (resolveMacroId(ex) === targetRegionId) return false;
  }

  // 2. Continent-wide / global / unrestricted scope
  if (
    entry.globalScope === true
    || entry.allRegions === true
    || rule.globalScope === true
    || rule.allRegions === true
    || Boolean(scope && scope.unrestricted)
  ) {
    return true;
  }
  if (authoredGeo && Array.isArray(authoredGeo.macroScopes)) {
    if (authoredGeo.macroScopes.some(s => /^全大陆/.test(String(s == null ? '' : s).trim()))) return true;
  }

  // 3. Positive region / sub-region / place rollup to macro-region
  const matchedRegionIds = new Set();
  let hasPositiveDeclaration = Boolean(scope && scope.declared);

  const addIdOrRollup = rawVal => {
    const val = String(rawVal == null ? '' : rawVal).trim();
    if (!val || /^(?:无|没有|none|null|undefined|-|—)$/i.test(val)) return false;
    if (/^(?:全大陆|全大陆广域|不限|大陆任意|all|any|every|\*)$/i.test(val) || /^全大陆/.test(val)) {
      matchedRegionIds.add('__ALL__');
      return true;
    }
    hasPositiveDeclaration = true;
    if (geoIdx.regionById[val]) {
      matchedRegionIds.add(val);
      return true;
    }
    const sub = geoIdx.subRegionById[val];
    if (sub && sub.regionId) {
      matchedRegionIds.add(sub.regionId);
      return true;
    }
    const norm = codexSearchNormalize(val);
    if (!norm) return true;
    const byRegNorm = geoIdx.regionIdByNorm.get(norm);
    if (byRegNorm) {
      matchedRegionIds.add(byRegNorm);
      return true;
    }
    const directParents = geoIdx.termToParentRegionIds.get(norm);
    if (directParents && directParents.size) {
      directParents.forEach(pid => matchedRegionIds.add(pid));
      return true;
    }
    if (norm.length >= 3) {
      let hit = false;
      for (const [knownKey, parentIds] of geoIdx.knownTermIdPairs) {
        if (knownKey.length >= 2 && norm.includes(knownKey)) {
          parentIds.forEach(pid => matchedRegionIds.add(pid));
          hit = true;
        }
      }
      if (hit) return true;
    }
    if (/^[A-Za-z0-9_:-]+$/.test(val)) {
      matchedRegionIds.add(val);
    }
    return true;
  };

  const idLists = [
    entry.wholeRegionIds,
    entry.regionIds,
    entry.subRegionIds,
    rule.wholeRegionIds,
    rule.regions,
    rule.regionIds,
    rule.subRegions,
    rule.subRegionIds,
    ruleGeo.wholeRegions,
    ruleGeo.regions,
    ruleGeo.subRegions,
    scope && scope.wholeRegionIds,
    scope && scope.regionIds,
    scope && scope.subRegionIds,
    scope && scope.subRegions
  ];
  for (const arr of idLists) {
    if (!Array.isArray(arr)) continue;
    for (const item of arr) addIdOrRollup(item);
  }

  if (scope && Array.isArray(scope.places)) {
    for (const p of scope.places) {
      if (!p) continue;
      hasPositiveDeclaration = true;
      if (Array.isArray(p.parents) && p.parents.length) {
        p.parents.forEach(par => { if (par && par.regionId) matchedRegionIds.add(par.regionId); });
      } else {
        addIdOrRollup(p.term || p.raw || p.name || p);
      }
    }
  }

  const collectTextField = rawVal => {
    if (rawVal == null) return;
    const list = Array.isArray(rawVal) ? rawVal : [rawVal];
    for (const item of list) {
      const parts = String(item == null ? '' : item).split(/[、,，;；/／|｜\r\n]+/);
      for (const part of parts) addIdOrRollup(part);
    }
  };

  collectTextField(entry.regions);
  collectTextField(entry.subRegions);
  collectTextField(entry.places);
  if (authoredGeo && typeof authoredGeo === 'object') {
    collectTextField(authoredGeo.regions);
    collectTextField(authoredGeo.subRegions);
    collectTextField(authoredGeo.places);
    collectTextField(authoredGeo.macroScopes);
  }
  for (const fk of ['出现大区', '出现子区', '出现城市/区域', '常见地带', '显现地带', '适用大区', '适用子区']) {
    collectTextField(fields[fk]);
  }
  if (!scope && !hasPositiveDeclaration) {
    const rawBody = String(entry.body || entry.content || '');
    if (rawBody) {
      for (const m of rawBody.matchAll(/^\s*(?:出现大区|出现子区|出现城市\/区域|适用大区|适用子区|常见地带|显现地带)\s*[:：]\s*([^\r\n]+)/gm)) {
        collectTextField(m[1]);
      }
    }
  }

  if (matchedRegionIds.has('__ALL__')) return true;
  if (!hasPositiveDeclaration) {
    return Boolean(!rule.pool || rule.pool.channel === 'global_fixed' || !scope);
  }
  return matchedRegionIds.has(targetRegionId);
}

module.exports = {
  CODEX_SORT_DEFAULT,
  CODEX_SORT_OPTIONS,
  normalizeCodexSortMode,
  resolveCodexDomainSortMode,
  setCodexDomainSortMode,
  sortCodexDirectoryEntries,
  sortCodexDirectoryGroups,
  buildCodexSortControlSpec,
  codexSearchNormalize,
  codexSearchEntryAliases,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate,
  codexResolveCurrentRegionInfo,
  matchesCurrentRegion
};
