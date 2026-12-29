const { domainFrozenDto } = require('./domainRegistry');
const { entryLegacyKeys, resolveEntryReference } = require('./entryIdentity');
const { getEffectiveGeo } = require('./effectiveGeo');
const { resolveLocation } = require('./regions');
const { addDays } = require('./calendar');
const { normalizeEnvironmentView } = require('./envKernel');
const { creatureLitKeys } = require('./creatureJournal');
const { computeRegionalRumorPool, extractSettlementEntityFromPath } = require('./creaturePool');
const { floraMaterialCommissionAvailable, computeRegionalPlantRumorPool, computeRegionalMaterialCommissionPool } = require('./floraMaterialPool');
const { bookPoolSiteFromSnapshot, bookPoolSelectShopCatalog, selectBookBinding } = require('./bookPool');

// Shared by the turn wire and read-only queries. Fragment bodies never leave the journal.
function turnPublicMaterialNames(entry, litKeys, materials, impacts, creatures) {
  const names = new Set();
  for (const part of entry.fragments || []) {
    if (part.group === 'drop' && litKeys.includes(part.key) && part.name) names.add(part.name);
  }
  for (const item of materials || []) {
    if (!item.name || item.disabled || item.admission?.wikiEligible === false || item.admission?.reason === 'xsm_rule_error'
      || item.occultExclusive || item.w3?.occultExclusive || item.hidden || item.secret || item.public === false) continue;
    const sources = String(item.sourceCreature || item.fields?.['来源生物'] || '').split(/[、，,；;]/).map(name => name.trim());
    if (sources.some(ref => resolveEntryReference(creatures, ref) === entry) || impacts.some(hit => hit.domain === 'material' && hit.sourceDomain === 'creature'
      && (hit.sourceId && hit.sourceId === entry.stableId && hit.entryId === item.stableId || hit.sourceName === entry.name && hit.targetName === item.name))) names.add(item.name);
  }
  return [...names].filter(name => typeof name === 'string' && !/[<>|\n：:]/.test(name) && name.length <= 16).slice(0, 2);
}

const REGIONAL_DIGEST_LIMITS = { materials: [5, 8], plants: [4, 6], creatures: [3, 3], books: [2, 4] };
const REGIONAL_DIGEST_IDLE = domainFrozenDto({ ready: false, schemaVersion: 1, context: null,
  materials: [], plants: [], creatures: [], books: [] });

function regionalDigestContext(snapshot, opts, occult) {
  const raw = typeof opts.locationRaw === 'string' && opts.locationRaw.trim() || snapshot.location.raw;
  const moved = raw !== snapshot.location.raw;
  const location = moved ? resolveLocation(raw) : snapshot.location;
  const { regionId, subRegionId } = location;
  const geo = getEffectiveGeo();
  const region = geo.regionById[regionId], sub = geo.subRegionById[subRegionId];
  const macro = new Set([region?.name, region?.shortName, ...(region?.adminRegions || []), sub?.name]);
  const month = Number.isInteger(opts.month) && opts.month >= 1 && opts.month <= 12 ? opts.month : snapshot.time.month;
  const changedMonth = month !== snapshot.time.month;
  const time = !changedMonth ? snapshot.time : Number.isFinite(snapshot.time.totalDays)
    ? addDays(snapshot.time, (month - snapshot.time.month) * 30)
    : { ...snapshot.time, month, seasonIndex: Math.floor((month - 1) / 3) };
  // Rebuild from the new leaf only: never mix old biomes, landmarks, impact receipts or gateMode into a travel preview.
  const environment = normalizeEnvironmentView(moved ? { location, time } : snapshot);
  const gateMode = environment.ecology.gateMode;
  // Subregion keywords also contain districts and landforms, not just towns.
  const keywords = gateMode === 'wild' ? [] : (sub?.keywords || []).filter(name => !/(?:区|台地|学院|学园|内院|枢纽|街|广场|工坊|省|公国|地城|王国|帝国)$/.test(name));
  // A middle dot can be part of a registered city name, not a path separator.
  const compound = String(raw || '').split(/[-－—>＞/／,，、;；\s]+/).reverse()
    .find(part => part.includes('·') && keywords.includes(part) && !macro.has(part));
  const settlementName = compound || extractSettlementEntityFromPath(raw, macro, keywords);
  const context = { regionId, subRegionId, regionName: region?.name || '', subRegionName: sub?.name || '',
    settlementName, gateMode, month, occultEnabled: occult };
  return { context, live: !moved && !changedMonth, site: { location, time, environment: { ...environment, time, location } } };
}

function regionalDigestAllowed(policy, occult) {
  const muted = new Set(policy.mutedIds || []);
  return entry => entry?.name && !/[<>|\r\n]/.test(entry.name) && !entry.disabled && !entry.hidden && !entry.secret && entry.public !== false
    && entry.admission?.wikiEligible !== false && !['codex_only', 'ambient_base'].includes(entry.admission?.channel)
    && !String(entry.refreshMode || '').includes('仅图鉴') && (entry.infoTier || entry.fields?.信息分级) !== '失传'
    && (occult || !(entry.occultExclusive || entry.w3?.occultExclusive))
    && !entryLegacyKeys(entry).some(key => muted.has(key) || policy.modes?.[key] === 'mute');
}

function regionalDigestId(entry) {
  return entry.stableId || entry.entryId || entry.codexId || entry.id || entry.name;
}

function regionalDigestBrief(text, length = 24) {
  return Array.from(String(text || '').replace(/[<>|\r\n]/g, '').trim()).slice(0, length).join('');
}

function regionalDigestResource({ entry, locationTag }, occult) {
  // Only the public taxonomy and astral correspondences, never usage/growth or the free-form dossier.
  const category = regionalDigestBrief(entry.classification || entry.category);
  const roleHint = category.split(/[-－—]/).at(-1) || category;
  const stars = occult && String(entry.occultProperty || '').match(/[日月火水木金土]曜(?:次级)?·[\p{Script=Han}]{1,8}?(?=与|、|[）)]|$)/gu);
  return { id: regionalDigestId(entry), name: entry.name, category, grade: regionalDigestBrief(entry.grade, 12), locationTag,
    roleHint, ...(stars?.length ? { occultTag: stars.slice(0, 2).join('/') } : {}) };
}

function regionalDigestBooks(catalog, site, policy, occult, limit, seed) {
  if (!limit || !catalog || policy.enabled === false) return [];
  const enabled = (catalog.enabled || catalog.books || []).filter(regionalDigestAllowed(policy, occult));
  const shop = bookPoolSiteFromSnapshot(site, site.environment);
  return bookPoolSelectShopCatalog({ catalog: { enabled }, site: shop, calendarState: site.time,
    minCount: limit, maxCount: limit, seed }).map(({ entry, issueStatus }) => {
    const binding = selectBookBinding(entry, shop);
    return { id: regionalDigestId(entry), name: entry.name, subCategory: entry.subCategory || '', infoTier: entry.infoTier || '',
      binding: binding ? `${binding.name}(${binding.quality})` : '', isPeriodical: Boolean(entry.isPeriodical),
      publishedToday: Boolean(issueStatus?.isPublishedToday), publicHint: regionalDigestBrief(entry.publicSummary) };
  });
}

function createRegionalResourceDigest({ STATE, domains, pools, prefsStore }, { varsNow, journalFloor, occultEnabled }) {
  return function getRegionalResourceDigest(opts = {}) {
    try {
      const snap = STATE.lastSnapshot;
      if (!snap?.location?.regionId || !snap.time?.month || snap.awaitingWorldTime || snap.timeProvisional
          || prefsStore.get('pureChassisMode')) return REGIONAL_DIGEST_IDLE;
      const resources = domains.getCatalog('material'), monsters = domains.getCatalog('creature'), books = domains.getCatalog('book');
      if (!resources && !monsters && !books) return REGIONAL_DIGEST_IDLE;
      const vars = varsNow(), floor = journalFloor();
      const occult = opts.occultMode !== false && occultEnabled(vars) === true;
      const { context, site, live } = regionalDigestContext(snap, opts, occult);
      const seed = String(opts.seed ?? snap.seed ?? 'astaria');
      const limits = {};
      for (const [key, [fallback, cap]] of Object.entries(REGIONAL_DIGEST_LIMITS)) {
        const value = opts.limits?.[key];
        limits[key] = Number.isFinite(value) ? Math.max(0, Math.min(cap, Math.floor(value))) : fallback;
      }
      const recent = new Set(Array.isArray(opts.excludeNames) ? opts.excludeNames : []);
      const policy = pools.getPoolPolicy('material'), creaturePolicy = pools.getPoolPolicy('creature');
      const enabled = policy.enabled !== false;
      const allowed = regionalDigestAllowed(policy, occult);
      const materials = enabled && policy.materialEnabled !== false ? (resources?.materials || []).filter(allowed) : [];
      const plants = enabled && policy.plantEnabled !== false ? (resources?.plants || []).filter(allowed) : [];
      const creatures = monsters?.all || [];
      const current = live && !(STATE.lastSnapshotFloor > floor) ? domains.getEvaluatedState('material') : null;
      const impacts = new Map((current?.rows || []).filter(row => row.localGatePassed).map(row => [row.entryId, row]));
      const guaranteedIds = new Set((current?.guaranteedRefs || []).map(ref => ref.entryId));
      const adjustWeight = ({ entry, weight }) => {
        const id = regionalDigestId(entry);
        const boost = guaranteedIds.has(id) ? 10 : impacts.get(id)?.multiplier ?? 1;
        return Math.pow(weight, 0.65) * boost * (recent.has(entry.name) ? 0.04 : 1);
      };
      const options = { seed, policy, catalogs: { creatures }, adjustWeight, occultEnabled: occult, guaranteedIds, commission: true, requireSky: true };
      const materialRows = computeRegionalMaterialCommissionPool(materials, site, { ...options, limit: limits.materials });
      const plantRows = computeRegionalPlantRumorPool(plants, site, { ...options, limit: limits.plants });
      const tier = Number.isInteger(opts.maxPlayerTier) ? Math.max(1, Math.min(7, opts.maxPlayerTier)) : 7;
      const creatureOn = limits.creatures && creaturePolicy.enabled !== false && creatures.length;
      const lights = creatureOn && pools.replay('creature', pools.readJournal('creature', vars, floor)).fragmentLights;
      const publicSources = materials.filter(item => item.w3 && (item.sourceCreature || item.fields?.来源生物)
        && floraMaterialCommissionAvailable(item, guaranteedIds.has(regionalDigestId(item)))
        && (!item.rule?.skyGroups?.length || impacts.has(regionalDigestId(item))));
      const creatureRows = !creatureOn ? [] : computeRegionalRumorPool({
        entries: creatures.filter(regionalDigestAllowed(creaturePolicy, occult)).filter(e => (e.tier || 1) <= tier),
        snapshot: site, worldSeed: seed, questAssistant: true, poolModes: creaturePolicy.modes,
        frequency: { rumorMax: limits.creatures }, adjustWeight,
        publicMaterials: entry => turnPublicMaterialNames(entry, creatureLitKeys(lights?.[entry.codexId]), publicSources, [], creatures)
      });
      return domainFrozenDto({ ready: true, schemaVersion: 1, context,
        materials: materialRows.map(row => regionalDigestResource(row, occult)),
        plants: plantRows.map(row => regionalDigestResource(row, occult)),
        creatures: creatureRows.map(({ entry, locationTag, publicMaterials }) => ({ id: regionalDigestId(entry), name: entry.name,
          tier: entry.tier || 1, locationTag, traitHint: regionalDigestBrief(entry.classification?.split(/[-－—]/).at(-1)), publicDrops: publicMaterials })),
        books: regionalDigestBooks(books, site, pools.getPoolPolicy('book'), occult, limits.books, seed) });
    } catch {
      // A detached host or a partially mounted catalog is indistinguishable from standby for synchronous readers.
      return REGIONAL_DIGEST_IDLE;
    }
  };
}

module.exports = { createRegionalResourceDigest, turnPublicMaterialNames };
