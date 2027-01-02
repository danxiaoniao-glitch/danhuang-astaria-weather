'use strict';

const { classifyWorldbookEntry, w3ReadDossier, w3ReadEntity, rememberLoreCompilation, normalizeMacroCategory, expandWorldbookPackRows } = require('./loreScanner');
const { memoStorageBracketedLoreEntries, memoStorageExtractNarrativeBody } = require('./memoStorage');
const { parseWorldAppearAndBooksInfoTags, ecologyPublicFeature } = require('./creatures');
const { readVisibleDossierText, extractAcquiredItemsFromMessage, matchAcquiredLoreEntries } = require('./dossierParser');
const { hostIsUserMessage, hostIsCompletedChatMessage, hostIsCompletedAssistant } = require('./chatMessageState');

// Resource gates and deterministic outdoor plant sampling; prompt rendering stays in the coordinator.
const { GEO_BIOME_LABELS, biomeLexResolve, GEO_COMMISSION_RANGES } = require('./catalog/geoCatalog');
const { FLORA_MATERIAL_TERRAIN_ALIASES, FLORA_MATERIAL_TERRAIN_CANONICAL, averageGradeWeight, ECOLOGY_FREQUENCY_BASE, inferRarityLabelFromWeight, normalizeCreatureRarity, PLANT_WILD_SIGHTING_SLICES } = require('./catalog/creatureEcologyCatalog');
const { createW3ResourcePersistence } = require('./domainPersistence');
const { rand01, pickPoolRow, poolModeMultiplier, drawWithoutReplacement, scanPriorWindow } = require('./poolKernel');
const { w3CompileRules, compileXsmNaturalYaml, mergeThreeLayerRules, xsmFailClosedAdmission } = require('./xsmYamlCompiler');
const { readAstariaRuleBlock } = require('./weatherRuleEngine');
const { getEffectiveGeo } = require('./effectiveGeo');
const { entryLooksLikeId, entryReferenceToken, entryLegacyKeys, resolveEntryReference } = require('./entryIdentity');
const { ambientFloraRole, ambientFloraTerrainGate, ambientFloraProjection, ambientFloraAffinity } = require('./ambientFloraPool');
const FLORA_MATERIAL_WILD_APPEAR_CHANCE = .34;

function floraMaterialEchoMultiplier(frequency) {
  const value = frequency?.floraEchoFreqMult;
  return Number.isFinite(value) ? Math.max(0, Math.min(2, value)) : 1;
}

function floraMaterialPlantLimit(value, max) {
  return Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : max;
}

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
  return String(entry?.stableId ?? entry?.entryId ?? entry?.w3Id ?? entry?.id ?? entry?.codexId ?? entry?.sourceKey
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
  if (direct.length || (Array.isArray(source.ambientPlants) && !Array.isArray(source.all))) return direct;
  if (Array.isArray(source)) return source.filter(entry => floraMaterialDomain(entry) === domain);
  return floraMaterialRows(source).filter(entry => floraMaterialDomain(entry) === domain);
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
  ].filter(Boolean).map(floraMaterialDisplayText);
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
    geoScopeSubRegionId: location.geoScopeSubRegionId,
    ambiguousLocation: location.ambiguousLocation,
    axes: { ...environment.axes, habitatSafety: environment.ecology?.habitatSafety ?? environment.axes?.habitatSafety },
    weather: environment.weather ?? site.weather,
    landmarkTerms: [...new Set(landmarkTerms)], tags,
    month: Number(time.month ?? site.month),
    periodId: time.periodId ?? site.periodId ?? null,
    totalSlots: Number(time.totalSlots ?? site.totalSlots),
    outdoor: site.isOutdoor ?? location.isOutdoor ?? location.outdoor,
    gateMode: environment.ecology?.gateMode ?? site.gateMode ?? null,
    raw: location.raw ?? site.raw ?? location.siteName ?? site.siteName ?? '',
  };
}
function floraMaterialGeoFields(entry) {
  const fields = { ...floraMaterialFields(entry) }, rule = entry.rule || {};
  // Explicit include tiers replace the dossier fallback, while exclusions survive.
  if (['regionIds','wholeRegionIds','subRegionIds','locationInRegion'].some(key => Object.hasOwn(rule,key))) {
    for (const label of ['出现大区','适用大区','出现子区','适用子区','出现城市/区域','常见地带','显现地带']) delete fields[label];
  }
  for (const [key,label] of [['regionIds','出现大区'],['subRegionIds','出现子区'],['locationInRegion','出现城市/区域'],
    ['excludedRegionIds','排除大区'],['excludedSubRegionIds','排除子区']]) {
    if (Object.hasOwn(rule,key)) fields[label] = rule[key];
  }
  if (rule.wholeRegionIds?.length) fields['出现大区'] = [...floraMaterialArray(fields['出现大区']), ...rule.wholeRegionIds];
  return fields;
}
function floraMaterialGeoGate(entry, site, v2) {
  const geo = getEffectiveGeo();
  if (v2) {
    const fields = floraMaterialGeoFields(entry);
    const parsed = poolAdmParseGeo(fields, geo);
    // Synthetic callers may supply only a scope. Parsed dossiers are rebound to
    // the live geography on every evaluation, including changed place parents.
    const scope = parsed.declared ? parsed : entry.geoScope;
    return { regionOk: true, subOk: true, placeOk: true,
      scopeOk: !scope.unresolved?.length && poolAdmMatchGeo(scope, site) };
  }
  const directRegion = floraMaterialArray(entry.regionIds ?? entry.geography?.regionIds ?? entry.geo?.regionIds);
  const directSub = floraMaterialArray(entry.subRegionIds ?? entry.geography?.subRegionIds ?? entry.geo?.subRegionIds);
  const tiers = [
    ['出现大区', directRegion.length ? directRegion : floraMaterialField(entry, '出现大区', '适用大区', 'regionIds')],
    ['出现子区', directSub.length ? directSub : floraMaterialField(entry, '出现子区', '适用子区', 'subRegionIds')],
    ['出现城市/区域', floraMaterialField(entry, '出现城市/区域', '常见地带', '显现地带', 'locationInRegion')]
  ].map(([label,value]) => poolAdmParseGeo({ [label]: floraMaterialSplit(floraMaterialArray(value).join('、')).filter(token => !floraMaterialIsNone(token)) }, geo));
  const [region,sub,place] = tiers;
  const match = scope => !scope.unresolved.length && poolAdmMatchGeo(scope, site);
  const exclusions = poolAdmParseGeo(Object.fromEntries(['排除大区','排除子区','排除城市/区域','排除地点']
    .map(label => [label, floraMaterialField(entry,label)])), geo);
  const scope = entry.geoScope;
  // Legacy include tiers intersect; the old resolved scope remains an additional hard gate.
  const scopeOk = poolAdmMatchGeo(exclusions,site) && (!scope || (!scope.unresolved?.length
    && (!scope.restricted || scope.wholeRegionIds?.includes(site.regionId) || scope.subRegionIds?.includes(site.subRegionId))
    && !scope.excludedRegionIds?.includes(site.regionId) && !scope.excludedSubRegionIds?.includes(site.subRegionId)));
  return { regionOk: match(region), subOk: match(sub), placeOk: match(place), scopeOk,
    restrictedRegion: !region.unrestricted, restrictedSub: !sub.unrestricted, restrictedPlace: !place.unrestricted,
    regionIds: region.regionIds, subRegionIds: sub.subRegionIds, placeTokens: place.places.map(row => row.term), fields: floraMaterialFields(entry) };
}
function floraMaterialTerrainGate(entry, site) {
  const value = floraMaterialField(entry, '出现地貌', '栖息地貌', '栖息地', '常见地带', 'terrain', 'siteTags');
  const direct = floraMaterialArray(entry.terrainTags ?? entry.siteTags);
  const requested = direct.length ? direct.flatMap(tag => [String(tag)]) : floraMaterialSplit(value);
  if (!requested.length || requested.every(floraMaterialIsNone)) return { ok: true, requested: [] };
  const required = new Set(), unresolved = [];
  for (const token of requested) {
    if (floraMaterialIsNone(token)) continue;
    const aliases = Object.hasOwn(FLORA_MATERIAL_TERRAIN_ALIASES, token) ? FLORA_MATERIAL_TERRAIN_ALIASES[token] : null;
    if (!aliases) { const canonical = Object.hasOwn(FLORA_MATERIAL_TERRAIN_CANONICAL, token) ? FLORA_MATERIAL_TERRAIN_CANONICAL[token] : token;
      if (site.tags.has(canonical)) required.add(canonical); else unresolved.push(token); }
    else aliases.forEach(alias => required.add(FLORA_MATERIAL_TERRAIN_CANONICAL[alias] || alias));
  }
  const ok = !unresolved.length && [...required].some(tag => site.tags.has(tag));
  return { ok, requested, required: [...required], unresolved };
}
function floraMaterialEntryGate(entry, site, { plant = entry.subkind === 'plant' || entry.domain === 'plant', localNames = [], ambientBiomes } = {}) {
  const normalizedSite = floraMaterialNormalizeSite(site);
  const v2 = entry.geoScope?.declared;
  const geo = floraMaterialGeoGate(entry, normalizedSite, v2);
  const authored = plant && !entry.rule?.plantAxisGate
    ? { ...w3CompileRules({ fields: floraMaterialFields(entry) }, 'plant').patch, ...entry.rule }
    : entry.rule || {};
  const monthValue = Object.hasOwn(authored, 'months') ? authored.months : entry.months ?? entry.monthsAllowed ?? floraMaterialField(entry, '时令', '适用月份', '适用月份范围', 'monthsText');
  const monthSpec = poolAdmMonths(monthValue, { legacy: !v2 && !plant });
  const monthGate = { restricted: !!monthSpec.allowedMonths.length, values: new Set(monthSpec.allowedMonths), valid: monthSpec.valid };
  const periodValue = Object.hasOwn(authored, 'periods') ? authored.periods : entry.periods ?? entry.periodIds ?? floraMaterialField(entry, '出现时段', '触发时段', '活动时段', '时段', 'periods');
  const periodSpec = !Object.hasOwn(authored, 'periods') && authored.periodSpec?.declared ? authored.periodSpec
    : poolAdmPeriods(periodValue, { legacy: !plant && !v2 && !Object.hasOwn(authored,'periods') });
  const periodGate = { restricted: !!periodSpec.allowedPeriods.length, values: new Set(periodSpec.allowedPeriods), valid: periodSpec.valid };
  const ambient = Boolean(ambientBiomes) || entry.admission?.channel === 'ambient_base';
  const rawTerrain = ambient ? ambientFloraTerrainGate(entry, site, ambientBiomes) : floraMaterialTerrainGate(entry, normalizedSite);
  const softTerrain = !ambient && (plant || v2);
  const terrain = { ...rawTerrain, ok: softTerrain || rawTerrain.ok, affinityMatched: rawTerrain.ok, hardGate: !softTerrain };
  const sky = authored.skyGroups;
  const skyOk = sky == null || (Array.isArray(sky) && sky.every(group => Array.isArray(group) && group.every(atom => atom && typeof atom.value === 'string'))
    && poolAdmMatchSky(sky, { base: normalizedSite.weather, periodId: normalizedSite.periodId, localNames }));
  const axesOk = authored.plantAxisGate?.valid !== false && Object.entries(authored.plantAxisGate?.axes || {}).every(([axis,range]) => {
    const value = normalizedSite.axes[axis];
    return Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) && Number.isFinite(value) && value >= range[0] && value <= range[1];
  });
  const monthOk = !monthSpec.excludedMonths.includes(normalizedSite.month) && (!monthGate.restricted || monthGate.values.has(normalizedSite.month));
  const periodOk = !periodGate.restricted || (normalizedSite.periodId != null && periodGate.values.has(normalizedSite.periodId));
  if (entry.geoDenied) geo.scopeOk = false;
  return { ok: geo.regionOk && geo.subOk && geo.placeOk && geo.scopeOk && terrain.ok && monthGate.valid && monthOk && periodGate.valid && periodOk && skyOk && axesOk,
    geography: geo, terrain, sky: { ok: skyOk }, axes: { ok: axesOk }, month: { ...monthGate, current: normalizedSite.month, ok: monthOk }, period: { ...periodGate, current: normalizedSite.periodId, ok: periodOk } };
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
  if (allowed.has(sourceId) || allowed.has(sourceName) || (source.code && allowed.has(source.code)) || entryLegacyKeys(source).some(key => allowed.has(key))) return true;
  for (const key of ['sourceCreatureSatisfied', 'isSourceCreatureSatisfied', 'sourceUnlocked']) {
    if (typeof policy?.[key] === 'function' && policy[key](source, entry) === true) return true;
  }
  return false;
}
function floraMaterialResolveSource(entry, catalogs, policy) {
  const refs = floraMaterialSplit(entry?.sourceCreature || floraMaterialField(entry, '来源生物'))
    .map(entryReferenceToken).filter(token => !floraMaterialIsNone(token));
  if (!refs.length) return { name: null, entry: null, blocked: false };
  const creatures = [...new Set([catalogs?.creatures, catalogs?.creature, catalogs?.monsters].flatMap(floraMaterialRows))]
    .filter(candidate => candidate && candidate.subkind !== 'plant');
  let first;
  for (const ref of refs) {
    const source = resolveEntryReference(creatures, ref);
    const name = source ? floraMaterialEntryName(source) : ref;
    // A legacy name can still be satisfied by policy without an installed
    // creature catalog. A missing/ambiguous numbered target cannot.
    const blocked = (!source && entryLooksLikeId(ref)) || !floraMaterialPolicyAllowsSource(entry, policy, source || { name });
    if (!blocked) return { name, entry: source, blocked };
    first ??= { name, entry: source, blocked };
  }
  return first;
}

function floraMaterialLocalAdmission(entry, domain, { catalogs, site, policy, localNames, mutedSet }, ambientBiomes) {
  const id = floraMaterialEntryId(entry, domain);
  const source = floraMaterialResolveSource(entry, catalogs, policy);
  const keys = [id, ...entryLegacyKeys(entry)];
  const mode = keys.map(key => policy.modes?.[key]).find(value => value != null);
  const muted = mode === 'mute' || keys.some(key => mutedSet.has(key));
  const directExclusive = entry.exclusive === true || /^(?:是|true|专属)/i.test(floraMaterialDisplayText(floraMaterialField(entry, '专属')));
  const exclusiveBlocked = directExclusive && policy.allowExclusive !== true && !floraMaterialPolicySet(policy, 'unlockedIds', 'unlockedEntries').has(id);
  const gate = floraMaterialEntryGate(entry, site, { plant: domain === 'plant', localNames, ambientBiomes });
  const policyMultiplier = floraMaterialPolicyValue(policy, entry, domain) * poolModeMultiplier(mode);
  const localGatePassed = entry.admission?.channel !== 'codex_only' && entry.admission?.reason !== 'xsm_rule_error'
    && gate.ok && !source.blocked && !muted && !exclusiveBlocked && policyMultiplier > 0;
  return { id, source, sourceBlocked: source.blocked, muted, exclusiveBlocked, gate, policyMultiplier, localGatePassed };
}
function floraMaterialImpactRows(impacts, entry, domain) {
  const id = floraMaterialEntryId(entry, domain), name = floraMaterialEntryName(entry);
  return floraMaterialArray(impacts).filter(row => {
    if (!row || !['material', 'plant', 'creature'].includes(row.domain)) return false;
    const rowDomain = row.subkind === 'plant' || row.domain === 'plant' ? 'plant' : row.domain;
    if (rowDomain !== domain) return false;
    if (row.entryId != null) return row.entryId === id || row.entryId === entry.legacyW3Id;
    return row.targetName === name || row.name === name;
  });
}
const { poolAdmParseGeo, poolAdmMatchGeo, poolAdmMonths, poolAdmPeriods, poolAdmParseSky, poolAdmMatchSky, poolAdmResourceWeight } = require('./poolAdmission');
const { impactSiteKey, combineImpactWeights } = require('./impactBridge');

function floraMaterialPlantRarity(entry, authoredRule = entry.rule) {
  const authored = [authoredRule?.rarityLabel, entry.frequency, floraMaterialField(entry, '生态频率', '生态频度', '罕见度', '稀有度')]
    .map(normalizeCreatureRarity).find(Boolean);
  const explicitRarityWeight = [authoredRule?.baseWeight, authoredRule?.['稀有权重'], entry.explicitRarityWeight, entry.baseWeight, entry.weight,
    floraMaterialField(entry, '稀有权重', '基础权重', '权重')].map(poolAdmResourceWeight).find(weight => weight !== undefined);
  const baseWeight = explicitRarityWeight ?? ECOLOGY_FREQUENCY_BASE[authored] ??
    averageGradeWeight(entry.grade ?? floraMaterialField(entry, '品质与层级')) ?? 1;
  const weighted = inferRarityLabelFromWeight(explicitRarityWeight);
  return { rarityLabel: authored ?? weighted ?? inferRarityLabelFromWeight(baseWeight || 1),
    rarityLabelSource: authored ? 'authored' : weighted ? 'weight' : 'inferred', explicitRarityWeight, baseWeight };
}

function floraMaterialResolvePlantTraits(entry) {
  const text = floraMaterialDisplayText([
    entry?.ecologyFamily, entry?.classification, entry?.category, entry?.plantType,
    floraMaterialField(entry, '植物分类', '性质与神秘学定性', '核心定义', '外观特征', '特性与用途', '获取与生长环境')
  ].filter(Boolean).join(' '));
  const explicit = floraMaterialArray(entry?.ecologicalTraits ?? entry?.plantTraits ?? entry?.rule?.plantTraits)
    .map(value => String(value).trim()).filter(Boolean);
  const traits = new Set(explicit);
  if (/毒|腐化|致幻|食肉|刺藤|有害|危险/.test(text)) traits.add('toxic_corrupted');
  if (/旱|荒漠|沙漠|火山|耐旱|耐热|仙人掌|多肉/.test(text)) traits.add('xerophytic_volcanic');
  if (/夜绽|夜开|夜间|月光|黄昏|昼夜敏感|环境敏感/.test(text)) traits.add('environment_sensitive');
  if (/稀有|罕见|奇珍|珍稀/.test(text)) traits.add('rare');
  return { traits, text };
}

function buildPlantEcologySlice(entry, snapshot = {}, seed = '') {
  const table = PLANT_WILD_SIGHTING_SLICES && typeof PLANT_WILD_SIGHTING_SLICES === 'object' ? PLANT_WILD_SIGHTING_SLICES : {};
  const traits = floraMaterialResolvePlantTraits(entry).traits;
  const rock = /残垣|遗迹|废墟|断墙|石壁|岩|山地|高山|火山|洞窟|墓地|山崖|峭壁|石缝|ruins|mountain|cave|volcanic|rock/i;
  const habitat = [entry.fields?.['出现地貌'], entry.fields?.['栖息地貌'], entry.fields?.['核心定义'], entry.biomeIds, entry.terrainTags].join(' ');
  const location = snapshot.environment?.location || snapshot.location || {};
  const surroundings = [location.raw, location.biomes, location.siteTags, location.landmark?.name].join(' ');
  const keys = Object.keys(table).filter(key => {
    if (table[key].avoid && traits.has(table[key].avoid)) return false;
    if (key === 'substrate_frame') return rock.test(surroundings) || (rock.test(habitat) && !/农田|麦田|草地|草原|farmland|grassland/.test(surroundings));
    return true;
  });
  if (!keys.length) return { key: null, label: '', toxicLabel: '' };
  const key = keys[Math.floor(rand01(`${seed}|plant-slice|${floraMaterialEntryId(entry, 'plant')}`) * keys.length) % keys.length];
  const slice = table[key] || {};
  const toxic = traits.has('toxic_corrupted') && key === 'fauna_reaction';
  return { key, label: floraMaterialDisplayText(slice.label), toxicLabel: toxic ? floraMaterialDisplayText(slice.toxicLabel) : '' };
}

function floraMaterialMatchCommissionOutskirts(entry, site, commissionRange, { plant = true, localNames = [] } = {}) {
  if (!commissionRange) return null;
  const placeField = floraMaterialField(entry, '出现城市/区域', '常见地带', '显现地带', 'locationInRegion');
  if (placeField && !floraMaterialIsNone(placeField)) return null;
  const geo = getEffectiveGeo();
  for (const wildSubId of commissionRange.wildSubRegionIds || []) {
    const subMeta = geo.subRegionById?.[wildSubId];
    if (!subMeta || subMeta.regionId !== site.regionId) continue;
    const wildSite = { ...site, subRegionId: wildSubId, siteName: subMeta.name, environment: { ...(site.environment || {}), location: { ...(site.environment?.location || {}), regionId: site.regionId, subRegionId: wildSubId, explicitSubRegionId: wildSubId, raw: subMeta.name } } };
    const gate = floraMaterialEntryGate(entry, wildSite, { plant, localNames });
    if (gate.geography?.regionOk && gate.geography?.subOk && gate.geography?.placeOk && gate.geography?.scopeOk && gate.month?.valid !== false && gate.month?.ok !== false) {
      return `城外·${subMeta.name}`;
    }
  }
  return null;
}

function computeRegionalPlantRumorPool(entries = [], snapshot = {}, options = {}) {
  const view = snapshot?.environment || snapshot || {};
  const site = { environment: view, regionId: view.location?.regionId || snapshot?.regionId,
    subRegionId: view.location?.subRegionId || snapshot?.subRegionId, siteName: view.location?.landmark?.name || view.location?.raw,
    siteTags: view.location?.siteTags || view.location?.tags, isOutdoor: view.location?.isOutdoor,
    month: view.time?.month, periodId: view.time?.periodId, totalSlots: view.time?.totalSlots };
  const catalogs = options.catalogs || {};
  const policy = options.policy || {};
  const commission = options.commission === true;
  const rotation = Math.floor((view.time?.totalDays ?? snapshot.totalDays ?? 0) / 2);
  const seed = `${options.seed || view.seed || snapshot.seed || 'astaria'}|plant-rumor|${site.regionId}|${site.subRegionId}|${rotation}`;
  // Below 1x skip whole lists per two-day window. Above 1x only daily lists have spare room.
  const mult = floraMaterialEchoMultiplier(options.frequency);
  const cap = floraMaterialPlantLimit(options.frequency?.plantRumorMax, 2);
  if (!cap || (mult < 1 && rand01(`${seed}|frequency`) >= mult)) return [];
  const extra = mult > 1 && rand01(`${seed}|extra`) < mult - 1;
  const drawLimit = options.limit ?? Math.min(cap, commission || options.broad || extra ? 2 : 1);
  const commissionRange = commission && GEO_COMMISSION_RANGES.find(range =>
    range.regionId === site.regionId && range.subRegionId === site.subRegionId);
  const muted = new Set(floraMaterialArray(options.mutedIds || policy.mutedIds).map(String));
  const excluded = options.excluded || new Set();
  const rows = [];
  for (const entry of floraMaterialRows(entries)) {
    if (!entry || entry.ambientRole === 'pure' || entry.admission?.channel === 'ambient_base' || entry.disabled || entry.geoDenied || (entry.role && entry.role !== 'entry') || (entry.subkind && entry.subkind !== 'plant')
      || entry.admission?.wikiEligible === false || entry.admission?.reason === 'xsm_rule_error'
      || (!options.occultEnabled && (entry.occultExclusive || entry.w3?.occultExclusive))) continue;
    const id = floraMaterialEntryId(entry, 'plant');
    const name = floraMaterialEntryName(entry);
    if (!name || muted.has(id) || muted.has(name) || excluded.has(id) || excluded.has(name)) continue;
    const gate = floraMaterialEntryGate(entry, site, { plant: true, localNames: options.localNames || [] });
    // Rumors are regional/seasonal background material: momentary period, sky and axis
    // gates belong to disclosure/encounter sampling, not to this non-consuming pool.
    const regionalGate = Boolean(gate.geography?.regionOk && gate.geography?.subOk && gate.geography?.placeOk
      && gate.geography?.scopeOk && gate.month?.valid !== false && gate.month?.ok !== false);
    const outskirtsTag = !regionalGate && commissionRange
      ? floraMaterialMatchCommissionOutskirts(entry, site, commissionRange, { plant: true, localNames: options.localNames || [] })
      : null;
    const source = floraMaterialResolveSource(entry, catalogs, policy);
    const sourceBlocked = typeof options.sourceBlocked === 'function' ? options.sourceBlocked(entry, source) : source.blocked;
    if ((!regionalGate && !outskirtsTag) || sourceBlocked) continue;
    const rarity = floraMaterialPlantRarity(entry);
    const multiplier = Number(options.weightMultiplier?.[id] ?? options.weightMultiplier ?? 1);
    const weight = Number(rarity.baseWeight) * (Number.isFinite(multiplier) ? multiplier : 1)
      * poolModeMultiplier(policy.modes?.[id] || policy.modes?.[name]);
    if (weight > 0 && !rows.some(row => row.entry.name === name)) rows.push({ entry, entryId: id, weight, kind: 'plant', locationTag: outskirtsTag || '本地' });
  }
  return floraMaterialDrawPlantRumorWithRecentDedup(rows, drawLimit, seed, options)
    .map(row => ({ ...row, appearance: ecologyPublicFeature(row.entry, { compact: commission }) }));
}

function floraMaterialDrawPlantRumorWithRecentDedup(rows, limit, seed, options = {}) {
  if (!rows.length || limit <= 0) return [];
  const windowFloors = Number.isInteger(options.recentWindowFloors) ? Math.max(0, options.recentWindowFloors) : 3;
  const recentSets = windowFloors > 0 && Array.isArray(options.history)
    ? scanPriorWindow(options.history, options.msgId, windowFloors)
        .map(floor => floor?.domains?.material?.plantRumorIds)
        .filter(ids => Array.isArray(ids) && ids.length > 0)
    : [];
  if (!recentSets.length) return floraMaterialRegionalDraw(rows, limit, seed, options.adjustWeight);
  const picked = [];
  const pickedIds = new Set();
  for (let span = recentSets.length; span >= 0 && picked.length < limit; span--) {
    const recentBlocked = new Set(recentSets.slice(0, span).flat().map(String));
    const available = rows.filter(row => !pickedIds.has(row.entryId)
      && !recentBlocked.has(row.entryId) && !recentBlocked.has(row.entry.name));
    const need = limit - picked.length;
    if (!available.length || (!picked.length && span > 0 && available.length < need && limit === 1)) continue;
    const drawSeed = !picked.length ? seed : `${seed}|fallback|${span}`;
    const drawn = floraMaterialRegionalDraw(available.map(row => ({ ...row })), Math.min(need, available.length), drawSeed, options.adjustWeight);
    for (const hit of drawn) {
      picked.push(hit);
      pickedIds.add(hit.entryId);
    }
  }
  return picked;
}

function floraMaterialRegionalDraw(rows, limit, seed, adjustWeight) {
  if (adjustWeight) for (const row of rows) row.weight = adjustWeight(row);
  return drawWithoutReplacement(rows, limit, i => rand01(`${seed}|${i}`)).draws;
}

function floraMaterialCommissionAvailable(entry, guaranteed) {
  const grade = String(entry.grade || floraMaterialField(entry, '品质与层级') || '').trim();
  if (floraMaterialField(entry, '信息分级') === '失传' || (grade && !/普通|优良|稀有/u.test(grade)) || /传说|神话|唯一/u.test(grade)) return false;
  const acquisition = String(floraMaterialField(entry, '获取与保存方式') || '');
  const definition = String(floraMaterialField(entry, '核心定义') || '');
  // A required atmospheric collection window is not a bonus yield. Routine harvesting followed
  // by an optional weather boost (or a storage instruction) must stay available.
  const weatherWindow = /需在[^，。；]*?(?:降下|垂落|极端酷热)[^，。；]*?时|在[^，。；]*?降下[^，。；]*?雨时[皆都]可收集/u;
  return guaranteed || !(weatherWindow.test(acquisition)
    || /仅在.+?(?:期间|显现之[夜日时]|发生时)|唯有在.+?异变后/u.test(acquisition) || /在.+?天象下[、，]/u.test(definition));
}

function computeRegionalMaterialCommissionPool(entries = [], snapshot = {}, options = {}) {
  const view = snapshot?.environment || snapshot || {};
  const site = { environment: view, regionId: view.location?.regionId || snapshot?.regionId,
    subRegionId: view.location?.subRegionId || snapshot?.subRegionId, siteName: view.location?.landmark?.name || view.location?.raw,
    siteTags: view.location?.siteTags || view.location?.tags, isOutdoor: view.location?.isOutdoor,
    month: view.time?.month, periodId: view.time?.periodId, totalSlots: view.time?.totalSlots };
  const catalogs = options.catalogs || {};
  const policy = options.policy || {};
  const commissionRange = GEO_COMMISSION_RANGES.find(range =>
    range.regionId === site.regionId && range.subRegionId === site.subRegionId);
  const muted = new Set(floraMaterialArray(options.mutedIds || policy.mutedIds).map(String));
  const excluded = options.excluded || new Set();
  const guaranteedIds = options.guaranteedIds instanceof Set ? options.guaranteedIds : new Set();
  const rows = [];
  for (const entry of floraMaterialRows(entries)) {
    if (!entry || entry.disabled || entry.geoDenied || (entry.role && entry.role !== 'entry')
      || floraMaterialDomain(entry, 'material') !== 'material'
      || entry.admission?.wikiEligible === false || entry.admission?.channel === 'codex_only' || entry.admission?.reason === 'xsm_rule_error'
      || (!options.occultEnabled && (entry.occultExclusive || entry.w3?.occultExclusive))) continue;
    const id = floraMaterialEntryId(entry, 'material');
    const name = floraMaterialEntryName(entry);
    if (!name || muted.has(id) || muted.has(name) || excluded.has(id) || excluded.has(name)) continue;
    if (!floraMaterialCommissionAvailable(entry, guaranteedIds.has(id))) continue;
    const grade = String(entry.grade || floraMaterialField(entry, '品质与层级') || '').trim();
    if (floraMaterialResolveSource(entry, catalogs, policy).blocked) continue;
    const gate = floraMaterialEntryGate(entry, site, { plant: false, localNames: options.localNames || [] });
    if (options.requireSky && !gate.sky.ok) continue;
    const regionalGate = Boolean(gate.geography?.regionOk && gate.geography?.subOk && gate.geography?.placeOk
      && gate.geography?.scopeOk && gate.month?.valid !== false && gate.month?.ok !== false);
    const outskirtsTag = !regionalGate && commissionRange
      ? floraMaterialMatchCommissionOutskirts(entry, site, commissionRange, { plant: false, localNames: options.localNames || [] })
      : null;
    if (!regionalGate && !outskirtsTag) continue;
    const base = [entry.baseWeight, entry.weight, entry.rule?.baseWeight, floraMaterialField(entry, '稀有权重', '基础权重', '权重')]
      .map(poolAdmResourceWeight).find(w => w !== undefined)
      ?? averageGradeWeight(grade) ?? 1;
    const weight = Number(base) * poolModeMultiplier(policy.modes?.[id] || policy.modes?.[name]);
    if (weight > 0 && !rows.some(row => row.entry.name === name)) rows.push({ entry, weight, kind: 'material', locationTag: outskirtsTag || '本地' });
  }
  const rotation = Math.floor((view.time?.totalDays ?? snapshot.totalDays ?? 0) / 2);
  const seed = `${options.seed || view.seed || snapshot.seed || 'astaria'}|material-commission|${site.regionId}|${site.subRegionId}|${rotation}`;
  return floraMaterialRegionalDraw(rows, options.limit ?? 2, seed, options.adjustWeight)
    .map(row => ({ ...row, appearance: ecologyPublicFeature(row.entry, { compact: true }) }));
}

function parseW3ResourceEntries(rows) {
  const source = rows?.entries && typeof rows.entries !== 'function' ? rows.entries : rows;
  const list = expandWorldbookPackRows(Object.values(source || {}));
  const plants = [], materials = [], ambientPlants = [];
  for (const raw of list) {
    const classification = classifyWorldbookEntry(raw);
    const domain = classification?.subkind === 'plant' ? 'plant' : classification?.domain;
    if (classification?.role !== 'entry' || (domain !== 'plant' && domain !== 'material')) continue;
    const geo = getEffectiveGeo();
    const natural = compileXsmNaturalYaml(raw.content, domain, geo);
    const legacy = readAstariaRuleBlock(raw.content, `${domain}-rules`);
    // Explicit resource protocols need not duplicate their gates as W3 dossier lines.
    const dossier = w3ReadDossier(raw);
    const explicit = natural.split.hasNatural || Object.keys(legacy).length > 0;
    if (!dossier.w3 && !explicit && !(domain === 'plant' && ambientFloraRole(dossier))) continue;
    const entry = w3ReadEntity(raw, classification, dossier.w3 ? dossier : { ...dossier, w3: true });
    entry.id = entry.entryId = entry.stableId;
    const legacyWeight = poolAdmResourceWeight(legacy.baseWeight) ?? poolAdmResourceWeight(legacy['稀有权重']);
    const authored = mergeThreeLayerRules(entry.rule, { ...legacy, ...(legacyWeight !== undefined ? { baseWeight: legacyWeight } : {}) }, natural);
    const rule = authored.rule;
    entry.rule = rule;
    rememberLoreCompilation(raw, domain, entry.xsm, legacy, natural, authored.diagnostics);
    entry.diagnostics.push(...authored.diagnostics);
    entry.geoDenied = natural.geoDenied || entry.geoDenied || entry.xsm?.geoDenied;
    if(natural.hasErrors||entry.xsm?.hasErrors||entry.geoDenied)entry.admission=xsmFailClosedAdmission(entry.admission);
    entry.geoScope = poolAdmParseGeo(floraMaterialGeoFields(entry), geo);
    if (Object.hasOwn(legacy,'periodsText') && !Object.hasOwn(rule, 'periods')) rule.periods = legacy.periodsText;
    if (Object.hasOwn(rule, 'skyText')) rule.skyGroups = poolAdmParseSky(rule.skyText);
    // Plain W3 materials historically only use their time, terrain, source and geography gates.
    if (domain === 'material' && !Object.hasOwn(legacy,'skyGroups') && !Object.hasOwn(rule,'skyText')) delete rule.skyGroups;
    if (Object.hasOwn(rule, 'months')) { entry.allowedMonths = rule.months || []; entry.excludedMonths = []; }
    if (Object.hasOwn(rule, 'periods')) entry.allowedPeriods = poolAdmPeriods(rule.periods).allowedPeriods;
    for (const key of ['grade','sourceCreature','impactText','terrainTags']) if (Object.hasOwn(rule,key)) entry[key] = rule[key];
    if (rule.category) {
      entry.classification = rule.category;
      entry.category = normalizeMacroCategory(rule.category, entry.name, domain === 'plant' ? '奇异植物' : '超凡材料');
    }
    const usage = entry.usage ? [{ key: 'usage', label: '特性与用途', text: entry.usage }] : [];
    if (domain === 'plant') {
      const fragments = [['definition', '核心定义'], ['appearance', '外观特征'], ['growth', '获取与生长环境']]
        .flatMap(([key, label]) => entry.fields[label] ? [{ key, label, text: entry.fields[label] }] : []);
      Object.assign(entry, floraMaterialPlantRarity(entry, rule), { fragments: [...fragments, ...usage] });
      const role = ambientFloraRole(entry);
      if (role) {
        entry.ambientRole = role;
        ambientPlants.push(entry);
      }
      if (role !== 'pure') plants.push(entry);
    } else if (entry.domain === 'material') {
      if (usage.length) entry.fragments = usage;
      materials.push(entry);
    }
  }
  const all = [...plants, ...materials];
  return { all, plants, materials, ambientPlants, enabled: all.filter(entry => !entry.disabled),
    byId: Object.fromEntries(all.map(entry => [entry.id, entry])) };
}

const FLORA_PLANT_APPROACH_VERB_RE = /靠近|接近|走近|凑近|上前|近前|细看|仔细(?:查看|观察|辨认|打量)|查看|观察|辨认|拨开|采摘|采集|采下|采收|摘下|摘取|摘走|去摘|伸手摘|拔起|拔下|挖出|挖取|折下|剪取|剪下|收入囊中|收进(?:背包|行囊)/u;
const FLORA_PLANT_APPROACH_NEG_RE = /(?:不是|不会|不想|不要|不去|不再|不敢|不打算|不必|不能|不宜|不|别|勿|避免|拒绝|绕开|避开|放弃)(?:再|继续|贸然|去|上前|伸手)?(?:靠近|接近|走近|凑近|上前|近前|细看|查看|观察|辨认|拨开|采摘|采集|采下|采收|摘|拔|挖|折|剪|收)/u;
const FLORA_PLANT_TARGET_NOUN_RE = /植物|植株|草药|药草|奇花|异草|花草|野草|小草|蕨草|小蕨|蕨类|蕨叶|藤蔓|苦藤|苔藓|菌菇|幻菌|蘑菇|浆果|花朵|花苞|叶片|嫩叶|根茎|药材|(?:那|这|远处|石缝|岩缝|石壁|水边|林间|地上|崖边)[^。！？；\n，]{0,10}(?:株|丛|簇|朵|棵|片)/u;
const FLORA_PLANT_FALSE_TARGET_RE = /草帽|草鞋|草席|草垛|草稿|草率|草案|草图|火花|水花|浪花|雪花|泪花|眼花|花钱|花费/u;

function floraMaterialHasPlantApproachIntent(text, entry) {
  const input = String(text || '').trim();
  if (!input || /^(?:\/|[（(]\s*ooc)/iu.test(input)) return false;
  const names = [entry?.name, ...(Array.isArray(entry?.aliases) ? entry.aliases : [])]
    .map(v => String(v || '').trim()).filter(Boolean);
  return input.split(/[。！？；\n，,]+/).some(clause => {
    const trimmed = clause.trim();
    if (!trimmed || /^(?:\/|[（(]\s*ooc)/iu.test(trimmed) || FLORA_PLANT_APPROACH_NEG_RE.test(trimmed)) return false;
    if (!FLORA_PLANT_APPROACH_VERB_RE.test(trimmed)) return false;
    if (names.some(n => trimmed.includes(n))) return true;
    const cleaned = trimmed.replace(FLORA_PLANT_FALSE_TARGET_RE, '');
    return FLORA_PLANT_TARGET_NOUN_RE.test(cleaned);
  });
}

function floraMaterialResolveTurnUserContext(turnCtx) {
  const chat = Array.isArray(turnCtx?.chat) ? turnCtx.chat : [];
  const latest = chat.at(-1);
  if (latest && hostIsCompletedChatMessage(latest) && hostIsUserMessage(latest)) {
    const floor = Number(latest.message_id ?? latest.msgId ?? latest.id ?? turnCtx?.msgId);
    return {
      floor: Number.isSafeInteger(floor) ? floor : 0,
      text: String(latest.message ?? latest.mes ?? turnCtx?.userText ?? turnCtx?.recentUserTexts?.[0] ?? '')
    };
  }
  if (latest && hostIsCompletedAssistant(latest)) {
    for (let i = chat.length - 2; i >= 0; i--) {
      const row = chat[i];
      if (!row || !hostIsCompletedChatMessage(row)) continue;
      if (hostIsCompletedAssistant(row)) return null;
      if (hostIsUserMessage(row)) {
        const rawFloor = Number(row.message_id ?? row.msgId ?? row.id);
        const fallbackFloor = Number.isSafeInteger(turnCtx?.msgId) ? turnCtx.msgId - 1 : -1;
        return {
          floor: Number.isSafeInteger(rawFloor) && rawFloor >= 0 ? rawFloor : fallbackFloor,
          text: String(row.message ?? row.mes ?? '')
        };
      }
    }
    return null;
  }
  const direct = String(turnCtx?.userText || turnCtx?.recentUserText || turnCtx?.recentUserTexts?.[0] || '');
  if (!direct) return null;
  return { floor: Number.isSafeInteger(turnCtx?.msgId) ? turnCtx.msgId : 0, text: direct };
}

function createMaterialDomain() {
  const persistence = createW3ResourcePersistence('material', 'seen');
  const replaySeen = persistence.journalReducer;
  persistence.journalReducer = (state, event) => {
    // A distant appearance is logged without unlocking the plant or its appearance.
    if (event?.op === 'worldAppear') return state;
    const seen = replaySeen(state, event);
    if (event?.domain !== 'material' || !event.entryId || !Number.isSafeInteger(event.floor)) return seen;
    const keys = (event.op === 'near' || event.op === 'acquire') ? ['appearance', 'growth']
      : event.op === 'booksInfo' && event.key ? [event.key] : [];
    const sections = { ...state.sectionFloors?.[event.entryId] };
    const missing = keys.filter(key => !Object.hasOwn(sections, key));
    if (!missing.length) return seen;
    for (const key of missing) sections[key] = event.floor;
    return { ...seen, sectionFloors: { ...state.sectionFloors, [event.entryId]: sections } };
  };
  return { id: 'material', label: '植物与材料', version: 1, optionalConsumes: ['weather','creature','phenology'], capabilities: ['wakeCatalog','resourceDisclosure','impactConsumer'],
    signalMappings: { phenomenon: 'phenology.picked' },
    signalAliases: { activeImpacts: '$impacts' },
    impactTargets: [
      { label: '植物', domain: 'creature', subkind: 'plant', getEntries: catalogs => catalogs.material?.plants },
      { label: '材料', domain: 'material', getEntries: catalogs => catalogs.material }
    ],
    codexViews: [
      { id: 'plant', pageId: 'creature', domain: 'material', subkind: 'plant', label: '植物', kind: 'plant', capabilities: ['codex','search','prewarm'] },
      { id: 'material', domain: 'material', label: '材料', kind: 'material', capabilities: ['codex','search','prewarm'] }
    ],
    skipSamplingInPureChassis: true,
    worldbook: { parseEntries: parseW3ResourceEntries, includeDisabled: true },
    persistence,
    wakeCatalogRows({ catalog, poolPolicy = {} }) {
      const rows = [];
      if (poolPolicy.plantEnabled !== false) {
        for (const entry of catalog?.plants || []) rows.push({ entry, domain: 'creature', subkind: 'plant' });
      }
      if (poolPolicy.materialEnabled !== false) {
        for (const entry of catalog?.materials || []) rows.push({ entry, domain: 'material' });
      }
      return rows;
    },
    collectTurnEvents({ turnCtx, evalResult, catalog, journalState, commitDelivery, poolPolicy = {} }) {
      if (!Number.isSafeInteger(turnCtx?.msgId)) return [];
      const invOnly = turnCtx?.allowCollect === false && Boolean(turnCtx?.allowInventoryCollect);
      if (turnCtx?.allowCollect === false && !invOnly) return [];
      const plantOn = poolPolicy.plantEnabled !== false, materialOn = poolPolicy.materialEnabled !== false;
      if (!plantOn && !materialOn) return [];
      const rows = !invOnly && Array.isArray(evalResult?.pickedIds) ? evalResult.pickedIds :
        (!invOnly && Array.isArray(evalResult?.all) ? evalResult.all.filter(row => row?.picked || row?.selected).map(row => row.id) : []);
      const entries = (catalog?.all || []).filter(entry => (entry?.subkind === 'plant' ? plantOn : materialOn));
      const plantIdSet = new Set((catalog?.plants || []).map(entry => floraMaterialEntryId(entry, 'plant')));
      const latest = invOnly ? null : turnCtx.chat?.at(-1);
      const rawLatest = hostIsCompletedAssistant(latest) ? String(latest.message ?? latest.mes ?? '') : '';
      const cardItems = rawLatest ? extractAcquiredItemsFromMessage(rawLatest) : [];
      const held = matchAcquiredLoreEntries([...(turnCtx.statData?.inventoryItems || []), ...cardItems], entries, { exactCatalogNames: turnCtx.exactCatalogNames });
      const prose = rawLatest ? memoStorageExtractNarrativeBody(rawLatest) : '';
      const mentioned = invOnly ? [] : memoStorageBracketedLoreEntries(prose, entries, turnCtx.prefs?.weatherBracket);
      const known = new Set(journalState?.seen || []);
      const hasPlantAppearance = id => Object.hasOwn(journalState?.sectionFloors?.[id] || {}, 'appearance');
      const delivered = (invOnly || commitDelivery === false) ? [] : rows;
      const primaryOps = new Map();
      for (const id of delivered) {
        if (typeof id === 'string' && id) primaryOps.set(id, null);
      }
      for (const entry of mentioned) {
        const id = floraMaterialEntryId(entry, entry.subkind || entry.domain);
        if (typeof id === 'string' && id && !known.has(id) && !primaryOps.has(id)) primaryOps.set(id, null);
      }
      for (const entry of held) {
        const id = floraMaterialEntryId(entry, entry.subkind || entry.domain);
        if (typeof id !== 'string' || !id) continue;
        if (plantIdSet.has(id)) {
          if (!known.has(id) || !hasPlantAppearance(id)) primaryOps.set(id, 'acquire');
        } else if (!known.has(id)) {
          if (!primaryOps.has(id)) primaryOps.set(id, null);
        }
      }
      if (!invOnly && plantOn) {
        for (const id of (evalResult?.autoNearPlantIds || [])) {
          if (typeof id === 'string' && id && !hasPlantAppearance(id)) primaryOps.set(id, 'near');
        }
      }
      const record = (entryId, op) => ({
        domain: 'material',
        entryId,
        slot: Number.isSafeInteger(turnCtx.slot) ? turnCtx.slot : null,
        siteKey: typeof turnCtx.siteKey === 'string' ? turnCtx.siteKey : null,
        originFloor: turnCtx.msgId,
        ...(op ? { op, ...(op === 'near' ? { imageUnmasked: true } : {}) } : {})
      });
      return [...Array.from(primaryOps, ([id, op]) => record(id, op)),
        ...(!invOnly && plantOn ? (evalResult?.plantAppearances || []).map(entryId => ({ ...record(entryId), op: 'worldAppear' })) : []),
        ...(!invOnly && plantOn ? (evalResult?.plantDisclosures || []).flatMap(({ entryId, key }) =>
          Object.hasOwn(journalState?.sectionFloors?.[entryId] || {}, key) ? [] : [{ ...record(entryId), op: 'booksInfo', key }]) : [])];
    },
    evaluate({ envView, catalog, poolPolicy = {}, turnCtx, signalCtx, snapshot, journalState, journalEvents = [], history = [], upstream = {} }) {
      const plantOn = poolPolicy.plantEnabled !== false;
      const materialOn = poolPolicy.materialEnabled !== false;
      const site = { environment: envView, regionId: envView.location?.regionId, subRegionId: envView.location?.subRegionId,
        siteName: envView.location?.landmark?.name || envView.location?.raw, siteTags: envView.location?.siteTags || envView.location?.tags,
        isOutdoor: envView.location?.isOutdoor, month: envView.time?.month, periodId: envView.time?.periodId,
        totalSlots: envView.time?.totalSlots };
      const text = String(turnCtx?.userText || turnCtx?.recentUserText || turnCtx?.recentUserTexts?.[0] || '');
      const intent = /采集|采摘|勘探|(?:寻找|调查).{0,24}(?:材料|植物|药草|矿石)/.test(text);
      const nearIds = plantOn ? new Set(journalEvents.filter(event => event.op === 'near' && !history.some(row =>
        row.generated === true && row.msgId > event.floor && row.msgId < turnCtx?.msgId)).map(event => event.entryId)) : new Set();
      const autoNearIds = new Set();
      if (plantOn) {
        const userCtx = floraMaterialResolveTurnUserContext(turnCtx);
        const curRegion = String(impactSiteKey(envView.location) || '').split('/')[0] || '';
        if (userCtx && userCtx.text && Number.isSafeInteger(userCtx.floor)) {
          for (const ev of journalEvents) {
            if (ev?.op !== 'worldAppear' || !ev.entryId || nearIds.has(ev.entryId)) continue;
            if (!Number.isSafeInteger(ev.floor) || userCtx.floor <= ev.floor || userCtx.floor - ev.floor > 4) continue;
            if (Object.hasOwn(journalState?.sectionFloors?.[ev.entryId] || {}, 'appearance')) continue;
            const evRegion = typeof ev.siteKey === 'string' ? ev.siteKey.split('/')[0] : '';
            if (curRegion && evRegion && curRegion !== evRegion) continue;
            const candidatePlant = (catalog?.plants || []).find(item => !item.disabled && floraMaterialEntryId(item, 'plant') === ev.entryId);
            if (candidatePlant && floraMaterialHasPlantApproachIntent(userCtx.text, candidatePlant)) {
              nearIds.add(ev.entryId);
              autoNearIds.add(ev.entryId);
            }
          }
        }
      }
      const creatureOutput = upstream.creature || {};
      const creatureCatalog = floraMaterialRows(upstream.creature?.catalog || signalCtx?.creatureCatalog || catalog?.creatures);
      const pickedCreatureIds = [creatureOutput.pickedId, creatureOutput.revealedId, ...(creatureOutput.revealedIds || []), ...(signalCtx?.creaturePickedIds || [])].filter(Boolean);
      const upstreamKnown = pickedCreatureIds.flatMap(id => {
        const row = resolveEntryReference(creatureCatalog, id);
        return row ? [floraMaterialEntryId(row, 'creature')] : [String(id)];
      });
      const current = snapshot || signalCtx?.snapshot;
      const special = (current?.currentSubRegion || current?.currentRegion)?.special ?? envView.special;
      const resources = buildRegionalResources({ catalogs: { ...(catalog || {}), creatures: creatureCatalog }, site,
        special, history, msgId: turnCtx?.msgId, seed: envView.seed || turnCtx?.seed, frequency: turnCtx?.frequency,
        userText: text, cues: signalCtx?.nextTurnCues ?? turnCtx?.preparedCues,
        resourceIntent: intent, nearIds, seenIds: journalState?.seen, occultEnabled: signalCtx?.occultSystemEnabled === true,
        totalSlots: envView.time?.totalSlots ?? 0, impacts: signalCtx?.activeImpacts || [],
        policy: { ...poolPolicy, plantEnabled: plantOn, materialEnabled: materialOn,
          satisfiedSourceCreatures: [...floraMaterialPolicySet(poolPolicy, 'satisfiedSourceCreatures', 'sourceCreatureIds', 'unlockedCreatureIds', 'unlockedSources', 'knownCreatures'), ...upstreamKnown] },
        localNames: [envView.weather?.specialName, special?.stage !== '平息' && special?.name,
          ...(!special && envView.disasterStage !== '平息' ? (envView.weatherEffects || []).filter(hit => hit.kind === 'disaster').map(hit => hit.name) : []),
          signalCtx?.signals?.phenomenon?.name,
          ...(signalCtx?.activeImpacts || []).map(item=>item.sourceName)].filter(Boolean) });
      const regionalMaterialCapsule = materialOn
        ? floraMaterialBuildRegionalMaterialCapsule(catalog, site)
        : floraMaterialBuildRegionalMaterialCapsule({}, site);
      // Materials are static encyclopedia entries in 2.1 unless explicitly linked via guaranteed `影响：` hyperlinks.
      resources.materials = materialOn ? (resources.materials || []).filter(row => row.guaranteedEffective) : [];
      resources.all = (resources.all || []).filter(row => (row.subkind === 'plant' ? plantOn : (materialOn && row.guaranteedEffective)));
      resources.candidates = resources.all;
      const pickedIds = resources.all.filter(row => row.guaranteedEffective).map(row => row.entryId || row.id).filter(Boolean);
      resources.pickedIds = pickedIds;
      resources.regionalMaterialCapsule = regionalMaterialCapsule;
      const latest = turnCtx?.chat?.at(-1);
      const source = plantOn && turnCtx?.allowCollect && hostIsCompletedAssistant(latest)
        ? readVisibleDossierText(latest.message ?? latest.mes ?? '', false, { preserveDisclosureTags: true }) : '';
      const disclosure = plantOn ? parseWorldAppearAndBooksInfoTags(source, catalog?.plants || []) : { worldAppear: [], booksInfo: [] };
      const plantAppearances = plantOn ? disclosure.worldAppear.map(entry => floraMaterialEntryId(entry, 'plant')) : [];
      const plantDisclosures = plantOn ? disclosure.booksInfo.map(({ entry, key }) => ({ entryId: floraMaterialEntryId(entry, 'plant'), key })) : [];
      const sectionFloors = { ...journalState?.sectionFloors };
      for (const nearId of autoNearIds) {
        const floorVal = Number.isSafeInteger(turnCtx?.msgId) ? turnCtx.msgId : 0;
        sectionFloors[nearId] = { appearance: floorVal, growth: floorVal, ...sectionFloors[nearId] };
      }
      for (const { entryId, key } of plantDisclosures) {
        sectionFloors[entryId] = { ...sectionFloors[entryId], [key]: sectionFloors[entryId]?.[key] ?? turnCtx.msgId };
      }
      const plantNear = plantOn ? (catalog?.plants || []).filter(entry => !entry.disabled && nearIds.has(floraMaterialEntryId(entry, 'plant'))) : [];
      const farRows = plantOn ? resources.plants.filter(row => row.randomPoolEligible) : [];
      const rerollSalt = turnCtx?.rerollHash !== undefined ? turnCtx.rerollHash : turnCtx?.messageHash;
      const rollKey = `${envView.seed || turnCtx?.seed || 'astaria-default'}|${impactSiteKey(envView.location)}|${resources.slot}|${turnCtx?.msgId}${rerollSalt ? `|${rerollSalt}` : ''}|plant-far`;
      const { wildAppearChance, totalWeight } = resources.plantPoolSummary;
      const plantFar = plantOn && rand01(rollKey) < wildAppearChance
        ? pickPoolRow(farRows, rand01(`${rollKey}|pick`), totalWeight)?.entry : null;
      return {...resources, pickedIds, resourceIntent:intent, plantAppearances, plantDisclosures, sectionFloors, plantNear, plantFar, autoNearPlantIds: [...autoNearIds]};
    },
    evaluateSilent: () => buildRegionalResources({ policy: { enabled: false } })
  };
}

function floraMaterialBuildRegionalMaterialCapsule(catalogs = {}, site = {}) {
  const region = getEffectiveGeo().regionById[site.regionId];
  const rows = floraMaterialCatalogRows(catalogs, 'material').filter(entry => !entry?.disabled && entry?.role === 'entry');
  const items = rows.slice(0, 12).map(entry => ({ name: floraMaterialEntryName(entry), grade: entry.grade || floraMaterialField(entry, '品质与层级') || '未明', brief: floraMaterialDisplayText(entry.summary || entry.brief || floraMaterialField(entry, '外观特征', '外形', '特性与用途')) || '地域物产条目' }));
  return { regionId: site.regionId || null, regionName: region?.name || region?.shortName || site.regionId || '未知地域', items, collapsedDefault: true };
}
function buildRegionalResources({ catalogs = {}, site: rawSite = {}, totalSlots = 0, impacts = [], policy = {}, localNames = [],
  nearIds = [], seenIds = [], resourceIntent = false, occultEnabled = false, seed, history, msgId, special,
  frequency, userText = '', cues = [] } = {}) {
  const site = floraMaterialNormalizeSite(rawSite);
  const slot = Number.isSafeInteger(Number(totalSlots)) ? Number(totalSlots) : Number.isSafeInteger(site.totalSlots) ? site.totalSlots : null;
  const siteKey = impactSiteKey(rawSite.environment?.location || rawSite);
  const empty = (reason = null) => ({ regionId:site.regionId, subRegionId:site.subRegionId, slot,
    plants:[], materials:[], all:[], candidates:[], rows:[], eligibleCounts:{plant:0,material:0}, guaranteedRefs:[], deliveredRefs:[],
    totalWeight:0, plantPoolSummary:{ randomPoolCount:0, totalWeight:0, wildAppearChance:0, eligibleCount:0, guaranteedCount:0 },
    empty:true, reason, tokenCount:0, promptText:'', ambientText:'' });
  const plantOn = policy.plantEnabled !== false;
  const materialOn = policy.materialEnabled !== false;
  if (policy.enabled === false || policy.resourcesEnabled === false || (!plantOn && !materialOn)) return empty('disabled');
  if (!site.regionId) return empty('location-missing');
  const rows = [], nearSet = new Set(nearIds), seenSet = new Set(seenIds), withheld = new Set([...nearSet, ...seenSet]);
  const admission = { catalogs, site: rawSite, policy, localNames,
    mutedSet: floraMaterialPolicySet(policy, 'muted', 'mutedIds', 'excluded', 'excludedIds') };
  const ambient = ambientFloraProjection(plantOn && catalogs.ambientPlants, rawSite, {
    seed, history, msgId, special,
    weightFor(entry, biomes) {
      if (!occultEnabled && (entry.occultExclusive || entry.w3?.occultExclusive)) return 0;
      const { localGatePassed, policyMultiplier } = floraMaterialLocalAdmission(entry, 'plant', admission, biomes);
      return localGatePassed ? (entry.baseWeight ?? floraMaterialPlantRarity(entry).baseWeight) * policyMultiplier : 0;
    }
  });
  // plantFar is one entry, not a list. Scale its gate, not the weights or the guaranteed channel.
  const mult = floraMaterialEchoMultiplier(frequency);
  const wildAppearChance = plantOn && site.outdoor === true && site.gateMode === 'wild' && !resourceIntent
    && floraMaterialPlantLimit(frequency?.plantMax, 1) ? FLORA_MATERIAL_WILD_APPEAR_CHANCE * mult : 0;
  // A boosted distant sighting must not newly occupy a directly requested plant before VGL.
  const boosted = wildAppearChance > FLORA_MATERIAL_WILD_APPEAR_CHANCE;
  const requestedText = boosted && userText ? floraMaterialText(readVisibleDossierText(userText, false)) : '';
  if (boosted) for (const cue of cues) if (cue?.subkind === 'plant') withheld.add(cue.entryId);
  for (const domain of ['plant', 'material']) {
    if (domain === 'plant' && !plantOn) continue;
    if (domain === 'material' && !materialOn) continue;
    for (const entry of floraMaterialCatalogRows(catalogs, domain)) {
      if (!entry || entry.role && entry.role !== 'entry' || entry.disabled || entry.meta || entry.role === 'meta' || entry.role === 'occultMeta') continue;
      if (entry.ambientRole === 'pure' || entry.admission?.channel === 'ambient_base') continue;
      const name = floraMaterialEntryName(entry); if (!name) continue;
      const { id, source, sourceBlocked, muted, exclusiveBlocked, gate, policyMultiplier, localGatePassed } =
        floraMaterialLocalAdmission(entry, domain, admission);
      const impactRows = floraMaterialImpactRows(impacts, entry, domain).filter(row =>
        row.siteKey === siteKey && row.appliesAtSlot === slot && row.localGatePassed !== false);
      const plant = domain === 'plant';
      const rarity = plant ? (entry.rarityLabelSource ? { rarityLabel: entry.rarityLabel, rarityLabelSource: entry.rarityLabelSource,
        explicitRarityWeight: entry.explicitRarityWeight, baseWeight: entry.baseWeight } : floraMaterialPlantRarity(entry)) : null;
      const base = rarity?.baseWeight ?? [entry.baseWeight, entry.weight, entry.rule?.baseWeight, floraMaterialField(entry, '稀有权重', '基础权重', '权重')]
        .map(poolAdmResourceWeight).find(weight => weight !== undefined)
        ?? ECOLOGY_FREQUENCY_BASE[normalizeCreatureRarity(entry.frequency ?? floraMaterialField(entry, '生态频率'))]
        ?? averageGradeWeight(entry.grade ?? floraMaterialField(entry, '品质与层级')) ?? 1;
      const impact = combineImpactWeights(impactRows, { baseWeight: base, localGatePassed });
      const { requested = [], required = [], unresolved = [], affinityMatched: matched, hardGate } = gate.terrain;
      // Same weights as biomeLexAffinity, using the resource terrain matcher (which also knows resource-only tags).
      const requiredLabels = [...new Set(required.map(tag => GEO_BIOME_LABELS[biomeLexResolve(tag)]).filter(Boolean))];
      const terrainAffinity = { matched, requested, required, requiredLabels, unresolved,
        multiplier: hardGate || !requested.length ? 1 : matched ? 1.5 : .75 };
      const localWeight = localGatePassed ? impact.weight * policyMultiplier * terrainAffinity.multiplier : 0;
      const sources = impactRows.filter(row => row.guaranteed && row.sourceName && row.sourceId)
        .map(({sourceName,sourceId})=>({sourceName,sourceId}));
      const channel = entry.admission?.channel ?? (plant ? 'plant_pool' : 'impact_only');
      const guaranteed = (channel === 'impact_only' || plant && channel === 'plant_pool') && sources.length > 0;
      const occultAllowed = occultEnabled || !(entry.occultExclusive || entry.w3?.occultExclusive);
      const guaranteedEffective = guaranteed && localWeight > 0 && (!plant || occultAllowed);
      if (plant && requestedText && [name, ...floraMaterialArray(entry.aliases)].map(floraMaterialText)
        .some(term => term && requestedText.includes(term))) withheld.add(id);
      const randomPoolEligible = plant && channel === 'plant_pool' && entry.admission?.poolEligible !== false
        && localWeight > 0 && !guaranteedEffective && !withheld.has(id) && occultAllowed;
      const kinAffinity = randomPoolEligible ? ambientFloraAffinity(entry, ambient.projected) : 1;
      const weight = localWeight * kinAffinity;
      const ref = {domain:domain==='plant'?'creature':'material',...(domain==='plant'?{subkind:'plant'}:{}),entryId:id};
      const classification = entry.classification ?? (floraMaterialField(entry, domain === 'plant' ? '植物分类' : '材料分类') || entry.category || '');
      rows.push({ domain: domain === 'plant' ? 'creature' : 'material', subkind: domain === 'plant' ? 'plant' : undefined,
        entryId: id, displayName: name, name, entry, classification,
        category: normalizeMacroCategory(classification, name, domain === 'plant' ? '奇异植物' : '超凡材料'),
        grade: (entry.grade ?? floraMaterialField(entry, '品质与层级')) || null,
        sourceCreature: source.name, source: source.entry ? { found: true, entryId: floraMaterialEntryId(source.entry, 'creature'), displayName: source.name } : source.name ? { found: false, displayName: source.name } : null,
        baseWeight: base, policyMultiplier, terrainAffinity, multiplier: impact.multiplier, tier: impact.tier, ref, sources,
        distantHook: [entry.distantHook, floraMaterialField(entry, '远景钩子')].map(floraMaterialDisplayText).find(Boolean) || '',
        weight, siteMatched:gate.geography.scopeOk, seasonMatched:gate.month.ok&&gate.period.ok, eligibleHere:localGatePassed,
        ...rarity,
        ...(plant ? (() => {
          const regionalGeoOk = Boolean(gate.geography?.regionOk && gate.geography?.subOk && gate.geography?.placeOk && gate.geography?.scopeOk);
          const seasonMonthOk = Boolean(gate.month?.valid !== false && gate.month?.ok !== false);
          const rumorGateOk = channel !== 'codex_only' && channel !== 'ambient_base'
            && !muted && policyMultiplier > 0 && !sourceBlocked && !exclusiveBlocked && occultAllowed
            && regionalGeoOk && seasonMonthOk && base > 0;
          const probabilityReason = guaranteedEffective ? 'impact_guaranteed'
            : randomPoolEligible ? (wildAppearChance > 0 ? 'wild_random' : 'wild_gate_closed')
            : (muted || policyMultiplier <= 0) ? 'muted'
            : (!occultAllowed || exclusiveBlocked) ? 'occult_locked'
            : sourceBlocked ? 'source_blocked'
            : !regionalGeoOk ? 'geography'
            : !seasonMonthOk ? 'season'
            : rumorGateOk ? (nearSet.has(id) ? 'near_active' : seenSet.has(id) ? 'collected_rumor' : 'rumor_only')
            : 'not_in_random_pool';
          return { randomPoolEligible, kinAffinity, wildAppearChance, poolShare: 0, probability: 0, probabilityReason };
        })() : {}),
        guaranteed, guaranteedEffective, localGatePassed, active: weight > 0,
        nextEligibleSlot: null, gates: { ...gate, source: !sourceBlocked, muted: !muted, exclusive: !exclusiveBlocked },
        reason: !gate.ok ? 'hard-gate' : sourceBlocked ? 'source-creature-unsatisfied' : muted ? 'muted' : exclusiveBlocked ? 'exclusive-locked' : weight > 0 ? null : 'zero-weight' });
    }
  }
  const selected = rows.filter(row => row.active).sort((a,b)=>Number(b.guaranteedEffective)-Number(a.guaranteedEffective)||b.weight-a.weight);
  const plants = selected.filter(row => row.subkind === 'plant'), materials = selected.filter(row => row.domain === 'material');
  const eligibleRows = rows.filter(row => row.localGatePassed && row.active);
  const guaranteedRefs = selected.filter(row => row.guaranteedEffective).map(row => row.ref);
  const eligibleCounts = { plant: eligibleRows.filter(row => row.subkind === 'plant').length, material: eligibleRows.filter(row => row.domain === 'material').length };
  const randomPool = plants.filter(row => row.randomPoolEligible);
  const poolTotalWeight = randomPool.reduce((sum,row)=>sum+row.weight,0);
  for (const row of randomPool) {
    row.poolShare = row.weight / poolTotalWeight;
    row.probability = row.wildAppearChance * row.poolShare;
  }
  const plantPoolSummary = { randomPoolCount:randomPool.length, totalWeight:poolTotalWeight, wildAppearChance,
    eligibleCount:eligibleCounts.plant, guaranteedCount:plants.filter(row => row.probabilityReason === 'impact_guaranteed').length };
  const totalWeight = selected.reduce((sum,row)=>sum+row.weight,0);
  return { regionId:site.regionId, subRegionId:site.subRegionId, slot, plants, materials,
    all:selected, candidates:selected, rows, eligibleCounts, guaranteedRefs, deliveredRefs:[], totalWeight, plantPoolSummary,
    empty:!selected.length, reason:selected.length?null:'no-eligible-candidates', tokenCount:0, promptText:'', ambientText: ambient.text };
}

module.exports = { createMaterialDomain, parseW3ResourceEntries, buildRegionalResources,
  floraMaterialEntryGate, floraMaterialCommissionAvailable, computeRegionalPlantRumorPool, computeRegionalMaterialCommissionPool, buildPlantEcologySlice };
