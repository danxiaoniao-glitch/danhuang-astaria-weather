'use strict';

const { w3ReadEntity, normalizeMacroCategory } = require('./loreScanner');

// Static flora/material candidates. This module deliberately has no prompt injection,
// worldbook IO, or turn coordination side effects. It only projects catalog rows into
// a deterministic, gated, without-replacement resource ordering.
const { REGIONS } = require('./regions');
const { createDescriptorPersistence: createW3ResourcePersistence } = require('./authoringRegistry');

const FLORA_MATERIAL_TERRAIN_ALIASES = Object.freeze({
  '高山': ['high_altitude'], '山地': ['mountain', 'canyon'], '草原': ['grassland', 'steppe'],
  '海洋': ['ocean', 'deep_sea'], '海岸': ['coast', 'port'], '沙漠': ['desert', 'arid'],
  '森林': ['forest', 'rainforest'], '城镇': ['city', 'citySquare', 'town', 'port'],
  '农田': ['farmland'], '遗迹': ['ruin', 'ruins'], '雪原': ['snowfield', 'arctic'],
  '河湖': ['river', 'lake'], '沼泽': ['swamp', 'wetland'], '空域': ['cloudsea'],
  '火山': ['volcano', 'lava', 'volcanic'], '圣地': ['holy', 'church', 'sanctuary'],
  '工坊': ['forge'], '战场': ['battlefield'], '洞窟': ['cave', 'mine', 'underground'],
});
const FLORA_MATERIAL_TERRAIN_CANONICAL = Object.freeze({
  rainforest: 'forest', port: 'coast', citySquare: 'city', town: 'city', steppe: 'grassland',
  wetland: 'swamp', lava: 'volcano', volcanic: 'volcano', arctic: 'snowfield',
  ruins: 'ruin', deep_sea: 'ocean', sanctuary: 'holy', church: 'holy',
});
const FLORA_MATERIAL_PERIOD_ALIASES = Object.freeze({
  清晨: 'morning', 破晓: 'morning', 黎明: 'morning', 日出: 'morning', 上午: 'morning',
  正午: 'noon', 午后: 'noon', 白昼: 'noon', 白天: 'noon',
  黄昏: 'dusk', 傍晚: 'dusk', 日落: 'dusk', 暮: 'dusk',
  夜晚: 'night', 深夜: 'night', 入夜: 'night', 夜幕: 'night', 夜间: 'night', 夜: 'night',
});

function floraMaterialText(value) { return String(value ?? '').normalize('NFKC').replace(/[\u3000\s]+/g, '').trim(); }
function floraMaterialDisplayText(value) { return String(value ?? '').normalize('NFKC').replace(/[\u3000]+/g, ' ').trim(); }
function floraMaterialArray(value) { return Array.isArray(value) ? value : value == null ? [] : [value]; }
function floraMaterialRows(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value.all)) return value.all;
  if (Array.isArray(value.entries)) return value.entries;
  return Object.values(value);
}
function floraMaterialSplit(value) {
  return floraMaterialDisplayText(value).split(/[、,，;；\n]+/).map(item => item.trim()).filter(Boolean);
}
function floraMaterialIsNone(value) { return !value || /^(?:无|不限|全地貌|全大陆|大陆任意|全年|全年皆可|无限制)$/.test(floraMaterialText(value)); }
function floraMaterialEntryId(entry, domain) {
  return String(entry?.entryId ?? entry?.w3Id ?? entry?.id ?? entry?.codexId ?? entry?.sourceKey
    ?? `${domain}:${entry?.name ?? ''}`);
}
function floraMaterialEntryName(entry) {
  return floraMaterialDisplayText(entry?.name ?? entry?.displayName ?? entry?.parent ?? '');
}
function floraMaterialFields(entry) {
  return entry?.fields && typeof entry.fields === 'object' ? entry.fields
    : entry?.rule && typeof entry.rule === 'object' ? entry.rule : {};
}
function floraMaterialField(entry, ...names) {
  const fields = entry?.fields && typeof entry.fields === 'object' ? entry.fields : {};
  const rule = entry?.rule && typeof entry.rule === 'object' ? entry.rule : {};
  for (const name of names) {
    if (fields[name] != null && floraMaterialDisplayText(fields[name])) return fields[name];
    if (rule[name] != null && floraMaterialDisplayText(rule[name])) return rule[name];
  }
  return '';
}
function floraMaterialDomain(entry, fallback) {
  if (entry?.domain === 'material') return 'material';
  if (entry?.domain === 'plant' || entry?.subkind === 'plant') return 'plant';
  if (entry?.domain === 'creature' && entry?.subkind === 'plant') return 'plant';
  if (fallback === 'material' || fallback === 'plant') return fallback;
  return floraMaterialField(entry, '材料分类') ? 'material' : 'plant';
}
function floraMaterialCatalogRows(catalogs, domain) {
  const source = catalogs || {};
  const values = domain === 'plant'
    ? [source.plants, source.plant, source.flora, source.creature?.plants, source.creature?.plant,
      source.creature?.all?.filter(entry => floraMaterialDomain(entry) === 'plant')]
    : [source.materials, source.material, source.materialCatalog,
      source.material?.all, source.materialCatalog?.all];
  const direct = values.flatMap(floraMaterialRows);
  if (direct.length) return direct;
  if (Array.isArray(source)) return source.filter(entry => floraMaterialDomain(entry) === domain);
  return floraMaterialRows(source).filter(entry => floraMaterialDomain(entry) === domain);
}

function floraMaterialBuildGeoIndex() {
  const macro = new Map(), sub = new Map(), places = new Map();
  const add = (map, term, value) => {
    const key = floraMaterialText(term);
    if (!key) return;
    const values = map.get(key) || new Set(); values.add(value); map.set(key, values);
  };
  for (const region of REGIONS) {
    for (const term of [region.id, region.name, region.shortName, ...(region.adminRegions || [])]) add(macro, term, region.id);
    for (const child of region.subRegions || []) {
      const terms = [child.id, child.name, ...(child.keywords || []), ...(child.legacyNames || [])];
      for (const term of terms) { add(sub, term, child.id); add(places, term, child.id); }
    }
  }
  return { macro, sub, places };
}
const FLORA_MATERIAL_GEO_INDEX = floraMaterialBuildGeoIndex();

function floraMaterialResolveIds(value, index) {
  const tokens = floraMaterialSplit(value);
  const ids = new Set();
  let unresolved = false;
  for (const token of tokens) {
    const key = floraMaterialText(token);
    if (floraMaterialIsNone(key)) continue;
    const hits = index.get(key);
    if (!hits?.size) unresolved = true;
    else hits.forEach(id => ids.add(id));
  }
  return { tokens, ids, unresolved };
}
function floraMaterialNormalizeSite(site = {}) {
  const environment = site.environment && typeof site.environment === 'object' ? site.environment : site;
  const location = environment.location && typeof environment.location === 'object' ? environment.location : environment;
  const time = environment.time && typeof environment.time === 'object' ? environment.time : site.time || {};
  const landmark = location.landmark;
  const landmarkTerms = [
    location.landmarkId, location.landmarkName, location.siteName, location.raw, location.place,
    location.city, site.landmark, site.landmarkName, site.siteName, site.raw,
    landmark?.id, landmark?.name, ...(landmark?.aliases || []),
  ].filter(Boolean).map(floraMaterialText);
  const microTags = location.microTags && typeof location.microTags === 'object'
    ? Object.entries(location.microTags).filter(([, enabled]) => enabled).map(([tag]) => tag) : [];
  const rawTags = [location.siteTags, location.tags, location.terrain, microTags, location.subRegion?.tags, location.region?.tags,
    site.siteTags, site.tags, site.terrain, site.microTags, site.subRegion?.tags, site.region?.tags]
    .flatMap(value => value instanceof Set ? [...value] : typeof value === 'object' && value && !Array.isArray(value)
      ? Object.entries(value).filter(([, enabled]) => enabled).map(([tag]) => tag) : floraMaterialArray(value));
  const tags = new Set(rawTags.map(floraMaterialText).filter(Boolean).map(tag => FLORA_MATERIAL_TERRAIN_CANONICAL[tag] || tag));
  return {
    regionId: location.regionId ?? site.regionId ?? null,
    subRegionId: location.explicitSubRegionId ?? location.subRegionId ?? site.subRegionId ?? null,
    landmarkTerms: [...new Set(landmarkTerms)], tags,
    month: Number(time.month ?? site.month),
    periodId: time.periodId ?? site.periodId ?? null,
    totalSlots: Number(time.totalSlots ?? site.totalSlots),
    outdoor: site.isOutdoor ?? location.isOutdoor,
    gateMode: environment.ecology?.gateMode ?? site.gateMode ?? null,
    raw: location.raw ?? site.raw ?? '',
  };
}
function floraMaterialDirectGeo(entry, site) {
  const fields = floraMaterialFields(entry);
  const directRegion = floraMaterialArray(entry.regionIds ?? entry.geography?.regionIds ?? entry.geo?.regionIds);
  const directSub = floraMaterialArray(entry.subRegionIds ?? entry.geography?.subRegionIds ?? entry.geo?.subRegionIds);
  const regionValue = directRegion.length ? { ids: new Set(directRegion.map(String)), unresolved: false } : floraMaterialResolveIds(
    floraMaterialField(entry, '出现大区', '适用大区', 'regionIds'), FLORA_MATERIAL_GEO_INDEX.macro);
  const subValue = directSub.length ? { ids: new Set(directSub.map(String)), unresolved: false } : floraMaterialResolveIds(
    floraMaterialField(entry, '出现子区', '适用子区', 'subRegionIds'), FLORA_MATERIAL_GEO_INDEX.sub);
  const placeValue = floraMaterialResolveIds(floraMaterialField(entry, '出现城市/区域', '常见地带', '显现地带', 'locationInRegion'), FLORA_MATERIAL_GEO_INDEX.places);
  const regionText = floraMaterialField(entry, '出现大区', '适用大区');
  const subText = floraMaterialField(entry, '出现子区', '适用子区');
  const placeText = floraMaterialField(entry, '出现城市/区域', '常见地带', '显现地带', 'locationInRegion');
  const restrictedRegion = directRegion.length > 0 || (regionText && !floraMaterialIsNone(regionText));
  const restrictedSub = directSub.length > 0 || (subText && !floraMaterialIsNone(subText));
  const restrictedPlace = Boolean(placeText && !floraMaterialIsNone(placeText));
  const regionOk = !regionValue.unresolved && (!restrictedRegion || regionValue.ids.has(String(site.regionId)));
  const subOk = !subValue.unresolved && (!restrictedSub || subValue.ids.has(String(site.subRegionId)));
  const placeMatched = site.landmarkTerms.some(term => floraMaterialSplit(placeText).some(token => {
    const normalized = floraMaterialText(token);
    return term === normalized || term.includes(normalized) || normalized.includes(term);
  }));
  // A generic sub-region view has no city identity; its exact leaf gate is sufficient.
  // Once a concrete landmark/city is supplied, a listed place must match exactly.
  const placeOk = !restrictedPlace || placeMatched;
  // A listed sub-region is a hard leaf gate. A macro-only entry may match any child of that macro.
  const geoScope = entry.geoScope;
  const scopeOk = geoScope && typeof geoScope === 'object'
    ? (!geoScope.unresolved?.length && (!geoScope.restricted || geoScope.wholeRegionIds?.includes(site.regionId) || geoScope.subRegionIds?.includes(site.subRegionId))
      && !geoScope.excludedRegionIds?.includes(site.regionId) && !geoScope.excludedSubRegionIds?.includes(site.subRegionId))
    : true;
  return { regionOk, subOk, placeOk, scopeOk, restrictedRegion, restrictedSub, restrictedPlace,
    regionIds: [...regionValue.ids], subRegionIds: [...subValue.ids], placeTokens: placeValue.tokens,
    fields };
}

function floraMaterialParseMonths(value) {
  if (Array.isArray(value)) {
    const numbers = value.map(Number).filter(month => Number.isInteger(month) && month >= 1 && month <= 12);
    return { restricted: numbers.length > 0, values: new Set(numbers), valid: numbers.length === value.length };
  }
  const text = floraMaterialDisplayText(value);
  if (!text || floraMaterialIsNone(text) || /全年|四季皆|不依四季|无固定季节/.test(text)) return { restricted: false, values: new Set(), valid: true };
  const values = new Set();
  const ranges = [...text.matchAll(/(?:^|[^\d])(-?\d{1,2})\s*(?:至|到|~|～|-|—)\s*(-?\d{1,2})\s*月/g)];
  for (const [, rawA, rawB] of ranges) {
    const a = Number(rawA), b = Number(rawB); if (!(a >= 1 && a <= 12 && b >= 1 && b <= 12)) continue;
    for (let month = a, count = 0; count < 12; count++, month = month === 12 ? 1 : month + 1) { values.add(month); if (month === b) break; }
  }
  const singles = [...text.matchAll(/(?:^|[^\d])(?:-)?(\d{1,2})\s*月/g)];
  for (const [, raw] of singles) { const month = Number(raw); if (month >= 1 && month <= 12) values.add(month); }
  if (!values.size) {
    if (/春/.test(text)) [1, 2, 3].forEach(month => values.add(month));
    if (/夏/.test(text)) [4, 5, 6].forEach(month => values.add(month));
    if (/秋/.test(text)) [7, 8, 9].forEach(month => values.add(month));
    if (/冬/.test(text)) [10, 11, 12].forEach(month => values.add(month));
  }
  return { restricted: true, values, valid: values.size > 0 };
}
function floraMaterialParsePeriods(value) {
  if (Array.isArray(value)) return { restricted: value.length > 0, values: new Set(value.map(String)), valid: true };
  const text = floraMaterialDisplayText(value);
  if (!text || floraMaterialIsNone(text) || /昼夜皆可|昼夜不息|无关何时/.test(text)) return { restricted: false, values: new Set(), valid: true };
  const values = new Set();
  for (const [label, period] of Object.entries(FLORA_MATERIAL_PERIOD_ALIASES)) if (text.includes(label)) values.add(period);
  return { restricted: true, values, valid: values.size > 0 };
}
function floraMaterialTerrainGate(entry, site) {
  const value = floraMaterialField(entry, '出现地貌', '栖息地貌', 'terrain', 'siteTags');
  const direct = floraMaterialArray(entry.terrainTags ?? entry.siteTags);
  const requested = direct.length ? direct.flatMap(tag => [String(tag)]) : floraMaterialSplit(value);
  if (!requested.length || requested.every(floraMaterialIsNone)) return { ok: true, requested: [] };
  const required = new Set(), unresolved = [];
  for (const token of requested) {
    const aliases = FLORA_MATERIAL_TERRAIN_ALIASES[token];
    if (!aliases) { const canonical = FLORA_MATERIAL_TERRAIN_CANONICAL[token] || token; if (site.tags.has(canonical)) required.add(canonical); else unresolved.push(token); }
    else aliases.forEach(alias => required.add(FLORA_MATERIAL_TERRAIN_CANONICAL[alias] || alias));
  }
  const ok = !unresolved.length && [...required].some(tag => site.tags.has(tag));
  return { ok, requested, required: [...required], unresolved };
}
function floraMaterialEntryGate(entry, site) {
  const normalizedSite = floraMaterialNormalizeSite(site);
  const geo = floraMaterialDirectGeo(entry, normalizedSite);
  const monthValue = entry.months ?? entry.monthsAllowed ?? floraMaterialField(entry, '时令', '适用月份', 'monthsText');
  const monthGate = floraMaterialParseMonths(monthValue);
  const periodValue = entry.periods ?? entry.periodIds ?? floraMaterialField(entry, '触发时段', '时段', 'periods', '获取与生长环境', '出现条件');
  const periodGate = floraMaterialParsePeriods(periodValue);
  const terrain = floraMaterialTerrainGate(entry, normalizedSite);
  const monthOk = !monthGate.restricted || (Number.isInteger(normalizedSite.month) && monthGate.values.has(normalizedSite.month));
  const periodOk = !periodGate.restricted || (normalizedSite.periodId != null && periodGate.values.has(normalizedSite.periodId));
  return { ok: geo.regionOk && geo.subOk && geo.placeOk && geo.scopeOk && terrain.ok && monthGate.valid && monthOk && periodGate.valid && periodOk,
    geography: geo, terrain, month: { ...monthGate, current: normalizedSite.month, ok: monthOk }, period: { ...periodGate, current: normalizedSite.periodId, ok: periodOk } };
}

function floraMaterialPolicySet(policy, ...keys) {
  const values = keys.flatMap(key => floraMaterialArray(policy?.[key]));
  return new Set(values.map(value => String(value)));
}
function floraMaterialPolicyValue(policy, entry, domain) {
  const id = floraMaterialEntryId(entry, domain), name = floraMaterialEntryName(entry);
  const maps = [policy?.weights, policy?.weightMultipliers, policy?.multipliers].filter(value => value && typeof value === 'object');
  for (const map of maps) for (const key of [id, name, domain]) if (map[key] != null && Number.isFinite(Number(map[key]))) return Number(map[key]);
  const value = policy?.weightMultiplier ?? policy?.[`${domain}WeightMultiplier`] ?? 1;
  return Number.isFinite(Number(value)) ? Number(value) : 1;
}
function floraMaterialPolicyAllowsSource(entry, policy, source) {
  if (!source) return true;
  if (policy?.allowSourceDrops === true || policy?.sourceCreatureSatisfied === true) return true;
  const sourceId = floraMaterialEntryId(source, 'creature'), sourceName = floraMaterialEntryName(source);
  const allowed = floraMaterialPolicySet(policy, 'satisfiedSourceCreatures', 'sourceCreatureIds', 'unlockedCreatureIds', 'unlockedSources', 'knownCreatures');
  if (allowed.has(sourceId) || allowed.has(sourceName)) return true;
  for (const key of ['sourceCreatureSatisfied', 'isSourceCreatureSatisfied', 'sourceUnlocked']) {
    if (typeof policy?.[key] === 'function' && policy[key](source, entry) === true) return true;
  }
  return false;
}
function floraMaterialResolveSource(entry, catalogs) {
  const sourceName = floraMaterialDisplayText(entry?.sourceCreature ?? floraMaterialField(entry, '来源生物'));
  if (!sourceName) return { name: null, entry: null };
  const sourceRows = [...floraMaterialRows(catalogs?.creatures), ...floraMaterialRows(catalogs?.creature), ...floraMaterialRows(catalogs?.monsters)];
  const source = sourceRows.find(candidate => floraMaterialEntryName(candidate) === sourceName);
  return { name: sourceName, entry: source || null };
}
function floraMaterialImpactRows(impacts, entry, domain) {
  const id = floraMaterialEntryId(entry, domain), name = floraMaterialEntryName(entry);
  return floraMaterialArray(impacts).filter(row => {
    if (!row || !['material', 'plant', 'creature'].includes(row.domain)) return false;
    const rowDomain = row.subkind === 'plant' || row.domain === 'plant' ? 'plant' : row.domain;
    if (rowDomain !== domain) return false;
    return row.entryId === id || row.targetName === name || row.name === name;
  });
}
function floraMaterialClampMultiplier(value) { return Math.max(.05, Math.min(10, Number(value) || 1)); }
function floraMaterialImpactTier(value) { return value <= .3 ? -2 : value < 1 ? -1 : value === 1 ? 0 : value < 3 ? 1 : 2; }
function floraMaterialCombineImpactWeights(contributions, { baseWeight = 1, localGatePassed = true } = {}) {
  let strongest = 1, positiveBonus = 0, negative = 1, guaranteed = false;
  for (const row of floraMaterialArray(contributions)) {
    const value = floraMaterialClampMultiplier(row?.multiplier);
    if (value > strongest) { positiveBonus += strongest - 1; strongest = value; }
    else if (value > 1) positiveBonus += value - 1;
    else negative = Math.min(negative, value);
    guaranteed ||= Boolean(row?.guaranteed);
  }
  const multiplier = floraMaterialClampMultiplier(Math.min(10, strongest * (1 + .25 * positiveBonus)) * negative);
  const weight = localGatePassed && Number.isFinite(baseWeight) && baseWeight > 0 ? baseWeight * multiplier : 0;
  return { multiplier, tier: floraMaterialImpactTier(multiplier), guaranteed, weight,
    localGatePassed, guaranteedEffective: guaranteed && weight > 0 };
}
function floraMaterialHash(text) {
  let hash = 2166136261 >>> 0;
  for (const char of String(text)) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619) >>> 0; }
  return hash >>> 0;
}
function floraMaterialRoll(text) { return (floraMaterialHash(text) + 0.5) / 4294967296; }
function floraMaterialStableSignature(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return `[${value.map(floraMaterialStableSignature).sort().join(',')}]`;
  if (typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${key}:${floraMaterialStableSignature(value[key])}`).join('|')}}`;
  return String(value);
}
function floraMaterialImpactSignature(impacts) {
  return floraMaterialArray(impacts).map(row => [row.domain, row.subkind, row.entryId, row.targetName, row.multiplier, row.guaranteed, row.siteKey, row.appliesAtSlot].join(':')).sort().join('|');
}

function floraMaterialParseW3ResourceEntries(rows) {
  const list = Array.isArray(rows) ? rows : Object.values(rows || {});
  const plants = [], materials = [];
  for (const raw of list) {
    const entry = w3ReadEntity(raw);
    if (!entry || entry.role !== 'entry' || !['creature','material'].includes(entry.domain)) continue;
    if (entry.subkind === 'plant') plants.push(entry);
    else if (entry.domain === 'material') materials.push(entry);
  }
  return { all: [...plants, ...materials], plants, materials,
    enabled: [...plants, ...materials].filter(entry => !entry.disabled),
    byId: Object.fromEntries([...plants, ...materials].map(entry => [entry.id, entry])) };
}

function floraMaterialCreateDomain() {
  return { id: 'material', label: '植物与材料', version: 1, consumes: ['weather','creature','phenology'],
    skipSamplingInPureChassis: true,
    worldbook: { parseEntries: floraMaterialParseW3ResourceEntries, includeDisabled: true },
    persistence: createW3ResourcePersistence('material', 'seen'),
    collectTurnEvents({ turnCtx, evalResult }) {
      if (!Number.isSafeInteger(turnCtx?.msgId)) return [];
      const rows = Array.isArray(evalResult?.pickedIds) ? evalResult.pickedIds :
        (Array.isArray(evalResult?.all) ? evalResult.all.filter(row => row?.picked || row?.selected).map(row => row.id) : []);
      return rows.filter(id => typeof id === 'string' && id).map(entryId => ({
        domain: 'material', entryId, slot: Number.isSafeInteger(turnCtx.slot) ? turnCtx.slot : null,
        siteKey: typeof turnCtx.siteKey === 'string' ? turnCtx.siteKey : null, originFloor: turnCtx.msgId
      }));
    },
    evaluate({ envView, catalog, poolPolicy = {}, turnCtx, signalCtx }) {
      const site = { environment: envView, regionId: envView.location?.regionId, subRegionId: envView.location?.subRegionId,
        siteName: envView.location?.landmark?.name || envView.location?.raw, siteTags: envView.location?.siteTags || envView.location?.tags,
        isOutdoor: envView.location?.isOutdoor, month: envView.time?.month, periodId: envView.time?.periodId,
        totalSlots: envView.time?.totalSlots };
      const resources = floraMaterialBuildRegionalResources({ catalogs: catalog || {}, site, seed: envView.seed || turnCtx?.seed || 'astaria-default',
        totalSlots: envView.time?.totalSlots ?? 0, impacts: signalCtx?.activeImpacts || [], policy: poolPolicy });
      const text = String(turnCtx?.userText || turnCtx?.recentUserText ||
        (Array.isArray(turnCtx?.recentUserTexts) ? turnCtx.recentUserTexts.join('\n') : '') ||
        turnCtx?.latestRawAiMessage || turnCtx?.recentChatText || '');
      const intent = /采集|采摘|勘探|寻找|调查|材料|植物|药草|矿石/.test(text);
      const pickedIds = intent ? resources.candidates.map(row => row?.entryId).filter(Boolean) : [];
      return {...resources, pickedIds, promptText: floraMaterialBuildResourcePrompt(resources, { intent }), resourceIntent: intent};
    },
    evaluateSilent: () => ({ plants: [], materials: [], all: [], candidates: [], rows: [], promptText: '', tokenCount: 0, empty: true })
  };
}

function floraMaterialBuildRegionalResources({ catalogs = {}, site: rawSite = {}, seed = 'astaria-default', totalSlots = 0, impacts = [], policy = {} } = {}) {
  const site = floraMaterialNormalizeSite(rawSite);
  const slot = Number.isSafeInteger(Number(totalSlots)) ? Number(totalSlots) : Number.isSafeInteger(site.totalSlots) ? site.totalSlots : null;
  const epochBucket = slot == null ? null : Math.floor(slot / 12);
  const empty = (reason = null) => ({ regionId: site.regionId, subRegionId: site.subRegionId, slot, epochBucket,
    plants: [], materials: [], all: [], candidates: [], rows: [], totalWeight: 0, empty: true, reason,
    tokenCount: 0, promptText: '', cacheKey: floraMaterialStableSignature({ seed, regionId: site.regionId, subRegionId: site.subRegionId, epochBucket,
      geoRevision: policy.geoRevision ?? null, catalogRevision: policy.catalogRevision ?? null, impacts: floraMaterialImpactSignature(impacts) }) });
  if (policy.enabled === false || policy.resourcesEnabled === false) return empty('disabled');
  if (!site.regionId) return empty('location-missing');
  const rows = [];
  for (const domain of ['plant', 'material']) {
    for (const entry of floraMaterialCatalogRows(catalogs, domain)) {
      if (!entry || entry.role && entry.role !== 'entry' || entry.disabled || entry.meta || entry.role === 'meta' || entry.role === 'occultMeta') continue;
      const name = floraMaterialEntryName(entry); if (!name) continue;
      const id = floraMaterialEntryId(entry, domain);
      const source = floraMaterialResolveSource(entry, catalogs);
      const sourceBlocked = Boolean(source.name) && !floraMaterialPolicyAllowsSource(entry, policy, source.entry || { name: source.name });
      const mutedSet = floraMaterialPolicySet(policy, 'muted', 'mutedIds', 'excluded', 'excludedIds');
      const mode = policy?.modes?.[id] ?? policy?.modes?.[name];
      const muted = mutedSet.has(id) || mutedSet.has(name) || mode === 'mute';
      const gate = floraMaterialEntryGate(entry, site);
      const directExclusive = entry.exclusive === true || /^(?:是|true|专属)/i.test(floraMaterialDisplayText(floraMaterialField(entry, '专属')));
      const exclusiveBlocked = directExclusive && policy.allowExclusive !== true && !floraMaterialPolicySet(policy, 'unlockedIds', 'unlockedEntries').has(id);
      const impactRows = floraMaterialImpactRows(impacts, entry, domain);
      const baseWeight = Number(entry.baseWeight ?? entry.weight ?? floraMaterialField(entry, '稀有权重', '基础权重'));
      const base = Number.isFinite(baseWeight) && baseWeight > 0 ? baseWeight : 1;
      const modeMultiplier = mode === 'up' ? 4 : mode === 'down' ? .04 : 1;
      const policyMultiplier = floraMaterialPolicyValue(policy, entry, domain) * modeMultiplier;
      const localGatePassed = gate.ok && !sourceBlocked && !muted && !exclusiveBlocked && policyMultiplier > 0;
      const impact = floraMaterialCombineImpactWeights(impactRows, { baseWeight: base, localGatePassed });
      const weight = localGatePassed ? impact.weight * policyMultiplier : 0;
      const guaranteed = Boolean(impact.guaranteed || entry.guaranteed || entry.required);
      const scoreWeight = weight > 0 ? weight : 0;
      const u = floraMaterialRoll(`${seed}|${domain}|${site.regionId}|${site.subRegionId || ''}|${epochBucket ?? 0}|${id}`);
      const priority = scoreWeight > 0 ? -Math.log(Math.max(u, Number.EPSILON)) / scoreWeight : Infinity;
      const classification = entry.classification ?? (floraMaterialField(entry, domain === 'plant' ? '植物分类' : '材料分类') || entry.category || '');
      rows.push({ domain: domain === 'plant' ? 'creature' : 'material', subkind: domain === 'plant' ? 'plant' : undefined,
        entryId: id, displayName: name, name, entry, classification,
        category: normalizeMacroCategory(classification, name, domain === 'plant' ? '奇异植物' : '超凡材料'),
        grade: (entry.grade ?? floraMaterialField(entry, '品质与层级')) || null,
        sourceCreature: source.name, source: source.entry ? { found: true, entryId: floraMaterialEntryId(source.entry, 'creature'), displayName: source.name } : source.name ? { found: false, displayName: source.name } : null,
        baseWeight: base, policyMultiplier, multiplier: impact.multiplier, tier: impact.tier, weight, priority,
        guaranteed, guaranteedEffective: guaranteed && weight > 0, localGatePassed, active: weight > 0,
        nextEligibleSlot: null, gates: { ...gate, source: !sourceBlocked, muted: !muted, exclusive: !exclusiveBlocked },
        reason: !gate.ok ? 'hard-gate' : sourceBlocked ? 'source-creature-unsatisfied' : muted ? 'muted' : exclusiveBlocked ? 'exclusive-locked' : weight > 0 ? null : 'zero-weight' });
    }
  }
  const ordered = rows.filter(row => row.weight > 0).sort((a, b) => a.priority - b.priority || a.entryId.localeCompare(b.entryId));
  const limitValue = Number(policy.maxCandidates ?? policy.displayLimit);
  const limited = Number.isSafeInteger(limitValue) && limitValue >= 0
    ? [...ordered.filter(row => row.guaranteed), ...ordered.filter(row => !row.guaranteed)].filter((row, index, list) => list.indexOf(row) === index).slice(0, Math.max(limitValue, ordered.filter(row => row.guaranteed).length))
    : ordered;
  const selected = limited.sort((a, b) => a.priority - b.priority || a.entryId.localeCompare(b.entryId));
  const plants = selected.filter(row => row.domain === 'plant'), materials = selected.filter(row => row.domain === 'material');
  const totalWeight = ordered.reduce((sum, row) => sum + row.weight, 0);
  const cacheKey = floraMaterialStableSignature({ seed, domain: 'flora-material', regionId: site.regionId, subRegionId: site.subRegionId,
    landmark: site.landmarkTerms, raw: site.raw, tags: [...site.tags].sort(), month: site.month, periodId: site.periodId,
    epochBucket, geoRevision: policy.geoRevision ?? null, catalogRevision: policy.catalogRevision ?? null, impacts: floraMaterialImpactSignature(impacts) });
  return { regionId: site.regionId, subRegionId: site.subRegionId, slot, epochBucket, plants, materials,
    all: selected, candidates: selected, rows, totalWeight, empty: selected.length === 0, reason: selected.length ? null : 'no-eligible-candidates',
    tokenCount: 0, promptText: '', cacheKey };
}

function floraMaterialSummaryText(row) {
  const entry = row?.entry ?? row;
  return floraMaterialDisplayText(entry?.summary || entry?.fields?.['核心定义'] || entry?.appearance || entry?.fields?.['外观特征'] || '');
}
function floraMaterialFormatResourcePromptLine(row, { includeGrade = true, maxChars = 45 } = {}) {
  const name = floraMaterialDisplayText(row?.displayName ?? row?.name ?? row?.entry?.name);
  if (!name) return '';
  const category = floraMaterialDisplayText(row?.category ?? row?.entry?.category ?? row?.entry?.fields?.['植物分类'] ?? row?.entry?.fields?.['材料分类']);
  const grade = floraMaterialDisplayText(row?.grade ?? row?.entry?.grade ?? row?.entry?.fields?.['品质与层级']);
  const visual = floraMaterialSummaryText(row);
  const suffix = visual ? `：${visual}` : '';
  const prefix = `- 【${row?.subkind === 'plant' ? '植物' : '材料'}｜${name}】${category ? `（${category}` : ''}${includeGrade && grade ? `${category ? '；' : '（'}品级:${grade}` : ''}${category || (includeGrade && grade) ? '）' : ''}`;
  const text = `${prefix}${suffix}`;
  return maxChars > 0 && text.length > maxChars ? `${text.slice(0, Math.max(0, maxChars - 1))}…` : text;
}
function floraMaterialBuildResourcePrompt(resources, { intent = false, limit = 6, includeGrade = false, maxChars = 45 } = {}) {
  if (!intent) return '';
  const rows = floraMaterialRows(resources).filter(row => row?.active !== false
    && (row?.subkind === 'plant' || row?.domain === 'material')).slice(0, Math.max(0, Number(limit) || 0));
  return rows.map(row => floraMaterialFormatResourcePromptLine(row, { includeGrade, maxChars })).filter(Boolean).join('\n');
}

module.exports = { createMaterialDomain: floraMaterialCreateDomain, parseW3ResourceEntries: floraMaterialParseW3ResourceEntries,
  buildRegionalResources: floraMaterialBuildRegionalResources, buildResourcePrompt: floraMaterialBuildResourcePrompt,
  formatResourcePromptLine: floraMaterialFormatResourcePromptLine,
  // Exported for focused backend tests; none perform IO or mutate caller state.
  floraMaterialEntryGate, floraMaterialNormalizeSite, floraMaterialParseMonths, floraMaterialParsePeriods,
  floraMaterialTerrainGate, floraMaterialStableSignature };
