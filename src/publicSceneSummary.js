const { domainFrozenDto } = require('./domainRegistry');
const { readWeatherHistory } = require('./bridge');
const { entryLegacyKeys, resolveEntryReference } = require('./entryIdentity');
const { bookCatalogContentMode } = require('./bookCatalog');

function publicSceneLabel(value) {
  return typeof value === 'string' && !/[<>\r\n\x00-\x1f]/u.test(value) ? value.trim() || null : null;
}

function publicSceneVisible(entry, occultEnabled) {
  return entry && !entry.disabled && entry.enabled !== false && !entry.hidden && !entry.secret && entry.public !== false && !entry.geoDenied
    && (!entry.role || entry.role === 'entry') && entry.admission?.wikiEligible !== false
    && !['xsm_rule_error', 'invalid_record'].includes(entry.admission?.reason)
    && !['ambient_base', 'codex_only'].includes(entry.admission?.channel)
    && (occultEnabled || !(entry.occultExclusive || entry.w3?.occultExclusive));
}

function publicSceneRows(entries, refs, occultEnabled, project) {
  const selected = new Set();
  const rows = [];
  for (const ref of refs) {
    if (typeof ref !== 'string' || !ref) continue;
    const exact = entries.filter(entry => [entry.stableId, entry.id, entry.codexId, entry.entryId].includes(ref));
    const entry = exact.length ? (exact.length === 1 ? exact[0] : null) : resolveEntryReference(entries, ref);
    if (!publicSceneVisible(entry, occultEnabled) || selected.has(entry)) continue;
    selected.add(entry);
    const id = publicSceneLabel(entry.entryId ?? entry.codexId ?? entry.id ?? entry.stableId);
    const name = publicSceneLabel(entry.name);
    if (!id || !name) continue;
    const extra = project(entry);
    if (extra) rows.push({ id, name, ...extra });
  }
  return rows;
}

function publicSceneCreatures(domains, pools, vars, floor, row, occultEnabled) {
  if (pools.getPoolPolicy('creature').enabled === false) return [];
  const entries = domains.getCatalog('creature')?.all || [];
  const scene = domains.getEvaluatedState('creature');
  const events = pools.readJournal('creature', vars, floor);
  const journal = pools.replay('creature', events);
  const refs = [...(scene?.revealedIds || []), scene?.revealedId,
    ...(scene?.distantEntries || [scene?.distantEntry]).map(entry => entry?.codexId),
    ...(row?.domains?.creature?.companion?.refs || []),
    ...events.filter(event => event.floor === floor && event.op === 'appear').map(event => event.id)];
  // pickedId can be a draw superseded by the near lane. Wake/meet alone is not presence.
  return publicSceneRows(entries, refs, occultEnabled, entry => {
    const card = Object.hasOwn(journal.unlocked, entry.codexId) && journal.unlocked[entry.codexId];
    return card ? { imageUnmasked: card.imageUnmasked === true } : null;
  });
}

function publicSceneResources(domains, pools, vars, floor, occultEnabled) {
  const result = { plants: [], materials: [] };
  const policy = pools.getPoolPolicy('material');
  const catalog = domains.getCatalog('material');
  const scene = domains.getEvaluatedState('material');
  if (policy.enabled === false || !catalog || !scene) return result;
  const journal = pools.replay('material', pools.readJournal('material', vars, floor));
  const seen = new Set(journal.seen || []);
  const disclosed = (entry, keys) => keys.some(key => seen.has(key) || publicSceneManual(vars, entry.subkind === 'plant' ? 'plant' : 'material', key, floor));
  // Reduced deliveredRefs also contains passive wakes and cues. The original
  // receipt kind distinguishes real scene resources; both stages must agree.
  const delivered = new Set((scene.deliveredRefs || []).map(ref => `${ref.domain}/${ref.subkind || ''}/${ref.entryId}`));
  const actual = (scene.virtualGreenLight?.receipts || []).filter(({ kind, ref }) =>
    ref && (kind === 'guaranteed' || kind === 'resource') && delivered.has(`${ref.domain}/${ref.subkind || ''}/${ref.entryId}`));
  if (policy.plantEnabled !== false) {
    const refs = [...(scene.plantNear || []).map(entry => entry.stableId ?? entry.entryId ?? entry.id),
      ...(scene.plantAppearances || []),
      ...actual.filter(({ ref }) => ref.domain === 'creature' && ref.subkind === 'plant').map(({ ref }) => ref.entryId)];
    result.plants = publicSceneRows(catalog.plants || [], refs, occultEnabled, entry => {
      const keys = publicSceneOwnedKeys(entry, catalog.all || []);
      const imageUnmasked = keys.some(key => {
        const at = Object.hasOwn(journal.sectionFloors || {}, key) && journal.sectionFloors[key]?.appearance;
        return Number.isSafeInteger(at) && at <= floor;
      });
      return disclosed(entry, keys) ? { imageUnmasked } : null;
    });
  }
  if (policy.materialEnabled !== false) {
    result.materials = publicSceneRows(catalog.materials || [], actual.filter(({ ref }) => ref.domain === 'material').map(({ ref }) => ref.entryId),
      occultEnabled, entry => disclosed(entry, publicSceneOwnedKeys(entry, catalog.all || [])) ? {} : null);
  }
  return result;
}

function publicSceneOwnedKeys(entry, entries) {
  // An ambiguous legacy alias must not transfer another entry's disclosure.
  const keys = new Set(entryLegacyKeys(entry));
  for (const other of entries) {
    if (other !== entry) for (const key of entryLegacyKeys(other)) keys.delete(key);
  }
  return [...keys];
}

function publicSceneManual(vars, domain, key, floor) {
  const row = vars?.astaria_codex_manual_v1?.[domain]?.[key];
  return row?.manual === true && (!Number.isSafeInteger(row.floor) || row.floor <= floor);
}

function publicSceneBooks(domains, pools, vars, floor, row, occultEnabled) {
  if (pools.getPoolPolicy('book').enabled === false) return [];
  const entries = domains.getCatalog('book')?.books || [];
  const shelfIds = row?.domains?.book?.shelfIds ?? domains.getEvaluatedState('book')?.floorRecord?.shelfIds;
  if (!Array.isArray(shelfIds) || !shelfIds.length) return [];
  const journal = pools.replay('book', pools.readJournal('book', vars, floor));
  const seen = new Set(journal.seen || []);
  return publicSceneRows(entries, shelfIds, occultEnabled, entry => {
    if (!['fixed_canon', 'improvisable'].includes(bookCatalogContentMode(entry))) return null;
    return ['公开', '流通'].includes(entry.infoTier) || publicSceneOwnedKeys(entry, entries).some(key => seen.has(key) || publicSceneManual(vars, 'book', key, floor)) ? {} : null;
  });
}

function publicSceneWeather(snapshot, region, subRegion, occultEnabled, enabled, catalog) {
  const view = snapshot.environment;
  const canShow = enabled && snapshot.specialWeatherEnabled !== false && !snapshot.location?.sanctuary && !view?.location?.sanctuary;
  const special = canShow ? (subRegion || region)?.special : null;
  const local = canShow ? snapshot.localSurprise : null;
  const visibleName = hit => {
    const name = publicSceneLabel(hit?.name);
    const entry = name && Object.hasOwn(catalog?.byName || {}, name) ? catalog.byName[name] : null;
    return name && !snapshot.hiddenLoreNames?.includes(name) && (!entry || publicSceneVisible(entry, occultEnabled))
      && (!hit?.entry || publicSceneVisible(hit.entry, occultEnabled)) ? name : null;
  };
  const specialName = visibleName(special);
  const localName = visibleName(local);
  const stage = publicSceneLabel(special?.stage);
  return {
    weather: { baseLabel: publicSceneLabel(view?.weather?.label ?? (subRegion || region)?.base?.label),
      specialName: special?.kind === 'disaster' ? null : specialName, localSurpriseName: localName !== specialName ? localName : null },
    // snapshot.disasters contains host events for other regions as well. Only the
    // special selected by the weather engine is a local disaster observation.
    disasters: specialName && special?.kind === 'disaster' && stage !== '平息' ? [{ name: specialName, stage }] : []
  };
}

function createPublicSceneSummary({ STATE, domains, pools, isActive }, { readVars, effectiveMaxFloor, getInvalidFloor, isSnapshotCurrent, occultEnabled, pureChassis }) {
  return function getPublicSceneSummary() {
    const snapshot = STATE.lastSnapshot;
    const floor = STATE.lastSnapshotFloor;
    const latest = effectiveMaxFloor();
    const invalid = getInvalidFloor();
    const cutoff = invalid == null ? latest : Math.min(latest ?? Infinity, invalid - 1);
    const active = isActive();
    const currentFloor = Number.isSafeInteger(floor) && floor >= 0 && floor <= (cutoff ?? Infinity) && (latest == null || floor === latest);
    const ready = Boolean(active && currentFloor && isSnapshotCurrent(floor) && snapshot?.time
      && snapshot.awaitingWorldTime !== true && snapshot.timeProvisional !== true && snapshot.timeSource !== 'seed-fallback');
    const vars = active ? readVars() : {};
    const occult = active && occultEnabled(vars) === true;
    const location = { regionId: null, regionName: null, subRegionId: null, subRegionName: null, landmark: null,
      gateMode: null, isOutdoor: false, isMaritime: false };
    const result = { ready, floor: active && currentFloor ? floor : null, occultEnabled: occult, location,
      weather: { baseLabel: null, specialName: null, localSurpriseName: null }, phenology: { activeNames: [] }, disasters: [],
      publicInScene: { creatures: [], plants: [], materials: [], shelfBooks: [] } };
    if (!ready) return domainFrozenDto(result);

    const view = snapshot.environment;
    const loc = snapshot.location;
    const site = view?.location || loc;
    const region = snapshot.currentRegion;
    const subRegion = snapshot.currentSubRegion;
    const landmark = site?.landmark ?? loc?.landmark;
    Object.assign(location, {
      regionId: publicSceneLabel(site?.regionId), regionName: publicSceneLabel(loc?.region?.name ?? region?.name),
      subRegionId: publicSceneLabel(site?.subRegionId), subRegionName: publicSceneLabel(loc?.subRegion?.name ?? subRegion?.name),
      landmark: publicSceneLabel(landmark?.name), gateMode: publicSceneLabel(site && view?.ecology?.gateMode),
      isOutdoor: site?.isOutdoor === true, isMaritime: site?.isMaritime === true
    });
    if (!location.regionId) return domainFrozenDto(result);
    const chassis = pureChassis();
    Object.assign(result, publicSceneWeather(snapshot, region, subRegion, occult,
      !chassis && pools.getPoolPolicy('weather').enabled !== false, domains.getCatalog('weather')));
    if (chassis) return domainFrozenDto(result);

    const row = readWeatherHistory(vars).find(item => Number(item.msgId) === floor && item.generated !== false && item.projectionOnly !== true);
    const picked = STATE.phenology?.picked;
    const phenoName = publicSceneLabel(picked?.name);
    if (pools.getPoolPolicy('phenology').enabled !== false && phenoName && publicSceneVisible(picked, occult)
      && row?.phenomenaPicked?.includes(picked.id)) result.phenology.activeNames.push(phenoName);
    Object.assign(result.publicInScene, publicSceneResources(domains, pools, vars, floor, occult), {
      creatures: publicSceneCreatures(domains, pools, vars, floor, row, occult),
      shelfBooks: publicSceneBooks(domains, pools, vars, floor, row, occult)
    });
    return domainFrozenDto(result);
  };
}

module.exports = { createPublicSceneSummary };
