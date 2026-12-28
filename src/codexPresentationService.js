const { domainFrozenDto } = require('./domainRegistry');
const { readLoreDossier, parseBracketPair, DEFAULT_WEATHER_BRACKET, findBracketedLoreTerms,
  normalizeMacroCategory } = require('./loreScanner');
const { plantRemoteKey, evaluateCreature } = require('./creatures');
const { getGeoRevision, getEffectiveGeo } = require('./effectiveGeo');
const { creatureSelectRemoteHook, CREATURE_POOL_MODES, buildCreatureRadarView, buildCreatureBluePrompt } = require('./creaturePool');
const { poolModeMultiplier } = require('./poolKernel');
const { loadChasePins, toggleChasePin, estimateTextTokens } = require('./bridge');
const { loadMutedPool, saveMutedPool, saveBlacklist, loadBlacklist, clearBlacklist, clearMutedPool,
  loadWeatherBracket } = require('./storageAdapter');
const { memoStorageLoadCodex } = require('./memoStorage');
const { memoBindCatalogs, memoIdentityFor, memoIdentityWriteUnlocks, memoWeatherKey, memoWeatherName } = require('./memoIdentity');
const { entryReferenceTokens, resolveEntryReference } = require('./entryIdentity');
const { poolAdmParseGeo } = require('./poolAdmission');
const { evaluateEntryRadar, resolveDisplayMoistLabel } = require('./engine');
const { creatureLitKeys } = require('./creatureJournal');
const { w3EntryRef } = require('./virtualGreenLight');
const { COMMISSION_LEDGER_KEY, getActiveCommissionMaterialSet } = require('./commissionLedger');
const { flattenCommissionMaterialDefinition } = require('./commissionPool');

const AW_REGION_DETAIL_VIEW_CACHE = new WeakMap();
function createCodexPresentationService(options, { varsNow, journalFloor, invalidateReads, getApi, effectiveMaxFloor, getChatRevision, occultEnabled,
  commissionEnabled, runtimeReads, policyFor, operations, scheduleNearDomainCleanup, resync, triggerNearInspection,
  revokeNearInspection, getPendingNearInspections, isNearInspectionPending, publishApi,
  getBookShopIntent, queueBookShopIntent, clearBookShopIntent, getFloorBookShelf, resolveFloorBookReadItems,
  changeCreatureJournal, memoApi }) {
  const { domains, chatVars, h, STATE, pools } = options;
  const { getLatestMessageId } = options.readers;
  const CODEX_MANUAL_KEY = 'astaria_codex_manual_v1';
  memoBindCatalogs(h, () => ({ loreCatalog: domains.getCatalog('weather') || STATE.catalog,
    phenologyEntries: domains.getCatalog('phenology')?.all }));
  const visibleEntry = entry => entry?.admission?.channel !== 'ambient_base';
  function policyItemId(domain, value) {
    if (domain === 'weather') return memoWeatherName(h, value);
    if (domain !== 'phenology' || !value) return value;
    const identity = memoIdentityFor(h);
    const entry = identity.entry(value, domain) || identity.entry(`phenology:${value}`, domain);
    return entry?.code && entry.stableId || value;
  }
  let phenologySeenCache;
  function phenologySeen(runtime) {
    const cutoff = journalFloor();
    const identity = memoIdentityFor(h);
    if (phenologySeenCache?.runtime === runtime && phenologySeenCache.cutoff === cutoff && phenologySeenCache.identity === identity) {
      return phenologySeenCache;
    }
    const journal = pools.replay('phenology', pools.readJournal('phenology', runtime.vars, cutoff));
    const keys = new Set(journal?.seen || []);
    for (const [id, value] of Object.entries(journal?.unlocked || {})) if (value) keys.add(id);
    for (const floor of runtime.history || []) {
      if ((floor.msgId ?? floor.floor) > cutoff) continue;
      for (const key of floor.phenomenaPicked || []) keys.add(identity.key(key, 'phenology'));
    }
    phenologySeenCache = { runtime, cutoff, identity, journal, keys };
    return phenologySeenCache;
  }
  function normalizeCodexRef(refOrDomain, maybeEntryId, maybeSubkind) {
    const ref = refOrDomain && typeof refOrDomain === 'object' ? refOrDomain
      : { domain: refOrDomain, entryId: maybeEntryId, subkind: maybeSubkind };
    let domain = String(ref.domain || '').trim();
    let subkind = ref.subkind || null;
    let catalogDomain = domain;
    if (domain === 'plant') { subkind = 'plant'; catalogDomain = 'material'; }
    else if ((domain === 'material' || domain === 'creature') && subkind === 'plant') { domain = 'plant'; catalogDomain = 'material'; }
    const entryId = String(ref.entryId ?? ref.id ?? ref.codexId ?? ref.name ?? '').trim();
    const stableKey = domain === 'weather' ? memoWeatherKey(h, entryId) : policyItemId(domain, entryId);
    const canonicalId = domain === 'phenology' && !memoIdentityFor(h).entry(stableKey, domain)?.code
      ? entryId.replace(/^phenology:/, '') : stableKey;
    return { domain: domain === 'plant' ? 'plant' : domain, subkind, catalogDomain, entryId: canonicalId, canonicalId };
  }
  function manualCodexTable(vars = varsNow()) {
    const raw = vars[CODEX_MANUAL_KEY] || {};
    const table = { ...raw };
    for (const domain of ['weather', 'phenology']) {
      if (!raw[domain]) continue;
      table[domain] = { ...raw[domain] };
      for (const [old, row] of Object.entries(raw[domain])) {
        if (!row) continue;
        const key = domain === 'weather' ? memoWeatherKey(h, old) : policyItemId(domain, old);
        if (key === old) continue;
        if (!Object.hasOwn(raw[domain], key) && (!table[domain][key] || row.floor > table[domain][key].floor)) table[domain][key] = row;
        table[domain][old] = null;
      }
    }
    return table;
  }
  function patchManualCodex(ref, manual) {
    const table = JSON.parse(JSON.stringify(manualCodexTable()));
    const normalized = normalizeCodexRef(ref);
    const key = normalized.domain === 'plant' ? 'plant' : normalized.domain;
    table[key] ||= {};
    const catalog = domains.getCatalog(normalized.catalogDomain) || (normalized.domain === 'plant' ? domains.getCatalog('creature') : null);
    const entry = (catalog?.all || []).find(row => (normalized.domain !== 'plant' || row.subkind === 'plant') && [row.entryId, row.id, row.codexId, row.w3Id, row.name, row.stableId,
      String(row.id || '').replace(/^phenology:/, '')].filter(Boolean).map(String).includes(String(normalized.canonicalId)));
    if (entry && !visibleEntry(entry)) return normalized;
    const ids = entry?.code && entry.stableId && (key === 'weather' || key === 'phenology') ? [entry.stableId] : entry
      ? [normalized.canonicalId, entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name,
        String(entry.id || '').replace(/^phenology:/, '')].filter(Boolean).map(String)
      : normalized.canonicalId ? [normalized.canonicalId] : Object.keys(table[key]).filter(id => table[key][id]);
    for (const id of new Set(ids)) table[key][id] = { ...(table[key][id] || {}), manual: Boolean(manual), firstAt: table[key][id]?.firstAt || new Date().toISOString(), floor: journalFloor() };
    chatVars.run(() => {
      h.insertOrAssignVariables({ [CODEX_MANUAL_KEY]: table }, { type: 'chat' });
      if (key === 'weather') patchWeatherUnlock(normalized.canonicalId, manual);
    });
    chatVars.invalidate?.(); invalidateReads();
    return normalized;
  }
  function patchWeatherUnlock(id, manual) {
    if (manual && !id) return;
    const { unlocked } = memoStorageLoadCodex(h);
    for (const name of id ? [memoWeatherName(h, id)] : Object.keys(unlocked)) {
      const key = Object.keys(unlocked).find(candidate => candidate === name || unlocked[candidate]?.id === name) || name;
      const entry = unlocked[key];
      if (!manual && !entry) continue;
      const sources = { story: Boolean(entry?.sources?.story), memo: Boolean(entry?.sources?.memo), manual };
      unlocked[key] = manual || sources.story || sources.memo
        ? { ...entry, sources, manualUnlocked: manual, syncedFromMemo: false } : null;
    }
    memoIdentityWriteUnlocks(h, unlocked);
  }
  // Keep date-sensitive catalog projections out of the immutable scan cache.
  const publicCatalog = id => {
    const catalog = domains.getCatalog(id);
    const project = domains.getDescriptor?.(id)?.projectCatalog;
    const result = catalog && project ? domainFrozenDto(project({ catalog, snapshot: STATE.lastSnapshot })) : catalog;
    if (id !== 'material' || !result?.all?.some(entry => !visibleEntry(entry))) return result;
    const visible = { ...result };
    for (const field of ['all', 'plants', 'enabled']) if (Array.isArray(result[field])) visible[field] = result[field].filter(visibleEntry);
    if (result.byId) visible.byId = Object.fromEntries(Object.entries(result.byId).filter(([, row]) => visibleEntry(row)));
    return domainFrozenDto(visible);
  };
  function disclosureViewList() {
    return domains.list().flatMap(domain => Array.isArray(domain.codexViews) ? domain.codexViews : []);
  }
  let disclosureIndexCache = null;
  let disclosureIndexRevision = 0;
  function disclosureEntryForView(view, entry, codex, readers, activeCommissionMaterials) {
    const id = entry.entryId ?? entry.id ?? entry.codexId ?? entry.name;
    const ref = { domain: view.domain, entryId: id, ...(view.subkind ? { subkind: view.subkind } : {}) };
    const presentation = readers.getEntryPresentation(ref) || {};
    const aliases = [...new Set([entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name].filter(Boolean).map(String))];
    const unlocked = aliases.some(key => Boolean(codex.unlocked?.[key]));
    const imageUnmasked = aliases.some(key => codex.imageUnmasked?.[key] === true);
    const sectionFloors = {};
    const fragmentLights = {};
    for (const key of aliases) {
      if (codex.sectionFloors?.[key]) sectionFloors[key] = codex.sectionFloors[key];
      if (codex.fragmentLights?.[key]) fragmentLights[key] = codex.fragmentLights[key];
    }
    let brief = '';
    if (unlocked) {
      const dossier = readLoreDossier(entry.content || entry.body || '', view.domain, entry.name);
      brief = dossier.fields.景象 || dossier.fields.外观特征 || dossier.fields.核心定义 || dossier.fields.天象表现
        || dossier.fields.现象表现 || dossier.fields.场景表现 || dossier.fields.预报简介 || dossier.fields.地图简介
        || dossier.fields.特性与用途 || entry.summary || dossier.publicBody || '';
    } else {
      brief = entry.silhouette || (view.kind === 'weather' ? '遭遇后解锁详细档案。' : '遭遇或采集后解锁详细档案。');
    }
    const authoredGeo = presentation.authoredGeo || entry.v2GeoScope?.authoredGeo || entry.geoScope?.authoredGeo || null;
    const scopeParts = authoredGeo
      ? [...(authoredGeo.places || []), ...(authoredGeo.subRegions || []), ...(authoredGeo.regions || []), ...(authoredGeo.macroScopes || [])]
      : [];
    const isCommissionEligibleKind = view.kind === 'material' || view.kind === 'plant';
    const matchedCommission = Boolean(
      isCommissionEligibleKind
      && activeCommissionMaterials
      && activeCommissionMaterials.size > 0
      && [entry.name, ...(Array.isArray(entry.aliases) ? entry.aliases : [])]
          .some(nm => nm && activeCommissionMaterials.has(String(nm).trim()))
    );
    const commissionDefinition = matchedCommission ? flattenCommissionMaterialDefinition(entry, view.kind) : '';
    const commissionPublic = Boolean(matchedCommission && commissionDefinition);
    const fragments = Array.isArray(entry.fragments) ? entry.fragments.map(fragment => ({ key: fragment.key, title: fragment.title || fragment.label || fragment.key })) : [];
    return domainFrozenDto({
      viewId: view.id, pageId: view.pageId || view.id, domain: view.id, catalogDomain: view.domain,
      subkind: view.subkind || null, label: view.label, kind: view.kind, ref,
      entry: view.subkind === 'plant' ? { ...entry, aliases: [...(entry.aliases || []), plantRemoteKey(entry)] } : entry,
      entryId: id == null ? null : String(id), name: entry.name || '', displayName: (unlocked || commissionPublic) ? entry.name : '???',
      unlocked, imageUnmasked, commissionPublic, commissionDefinition, sectionFloors, fragmentLights, fragments,
      hasSectionGate: view.kind === 'creature' || view.kind === 'plant',
      category: presentation.category || entry.category || view.label,
      brief: String(commissionPublic && !unlocked ? commissionDefinition : (brief || '')).trim(), authoredGeo,
      scopeText: scopeParts.length ? scopeParts.join('、') : (view.kind === 'weather' ? '全大陆' : '待探索'),
      regionIds: Array.isArray(entry.regionIds) ? entry.regionIds : [],
      presentation
    });
  }
  function disclosureIndex() {
    // Check the cheap signals before doing any catalog enumeration or DTO work.
    const registryRevision = domains.getDisclosureRevision?.();
    const storageRevision = chatVars.getRevision?.({ refreshSource: true });
    const latestId = getLatestMessageId();
    const maxFloor = effectiveMaxFloor(latestId);
    const creature = STATE.creature;
    const runtime = runtimeReads(maxFloor, storageRevision);
    const allowOccult = occultEnabled(runtime.vars);
    const allowCommission = typeof commissionEnabled === 'function' ? commissionEnabled(runtime.vars) !== false : true;
    const signals = [getChatRevision(), latestId, maxFloor, registryRevision, storageRevision,
      allowOccult, allowCommission, getGeoRevision(), STATE.lastSnapshot,
      creature.entries, creature.rows, creature.companion, creature.unlocked, creature.fragmentLights,
      creature.woken, creature.fragmentMode];
    const canCache = registryRevision !== undefined && storageRevision !== undefined;
    if (canCache && disclosureIndexCache && signals.every((signal, i) => signal === disclosureIndexCache.signals[i])) {
      return disclosureIndexCache.index;
    }
    const activeCommissionMaterials = allowCommission
      ? getActiveCommissionMaterialSet(runtime.vars?.[COMMISSION_LEDGER_KEY], { maxFloor })
      : new Set();
    const matchedStandaloneNames = new Set();
    const views = disclosureViewList();
    const rows = [];
    const readers = presentationBatch(runtime, allowOccult);
    const codexByDomain = new Map();
    for (const view of views) {
      const catalog = domains.getCatalog(view.domain);
      const codexDomain = view.subkind === 'plant' ? 'plant' : view.domain;
      for (const entry of catalog?.all || []) {
        if (!visibleEntry(entry) || (view.subkind && entry.subkind !== view.subkind)) continue;
        if (!codexByDomain.has(codexDomain)) codexByDomain.set(codexDomain, readers.getDomainCodex(codexDomain) || {});
        const projected = disclosureEntryForView(view, entry, codexByDomain.get(codexDomain), readers, activeCommissionMaterials);
        if (projected.commissionPublic && entry.name) matchedStandaloneNames.add(String(entry.name).trim());
        rows.push(projected);
      }
    }
    if (activeCommissionMaterials.size > 0) {
      const creatureCat = domains.getCatalog('creature');
      const creatureEntries = Array.isArray(creatureCat) ? creatureCat : (creatureCat?.all || STATE.creature?.entries || []);
      for (const creatureEntry of creatureEntries) {
        if (!creatureEntry || creatureEntry.disabled || creatureEntry.geoDenied || creatureEntry.subkind === 'plant') continue;
        if (!allowOccult && (creatureEntry.occultExclusive || creatureEntry.w3?.occultExclusive)) continue;
        for (const frag of creatureEntry.fragments || []) {
          if (!frag || frag.group !== 'drop' || !frag.name) continue;
          const dropName = String(frag.name).trim();
          if (!dropName || matchedStandaloneNames.has(dropName) || !activeCommissionMaterials.has(dropName)) continue;
          matchedStandaloneNames.add(dropName);
          const dropDef = flattenCommissionMaterialDefinition({ fields: { 核心定义: frag.text || '' } }, 'material');
          if (!dropDef) continue;
          const syntheticId = `commission_drop:${dropName}`;
          rows.push(domainFrozenDto({
            viewId: 'material', pageId: 'material', domain: 'material', catalogDomain: 'material',
            subkind: null, label: '材料', kind: 'material', ref: { domain: 'material', entryId: syntheticId },
            entry: { id: syntheticId, entryId: syntheticId, name: dropName, category: '生物材料', fields: { 核心定义: dropDef } },
            entryId: syntheticId, name: dropName, displayName: dropName,
            unlocked: false, imageUnmasked: false, commissionPublic: true, commissionDefinition: dropDef,
            sectionFloors: {}, fragmentLights: {}, fragments: [],
            hasSectionGate: false, category: '生物材料', brief: dropDef,
            authoredGeo: null, scopeText: '待探索', regionIds: [], presentation: {}
          }));
        }
      }
    }
    const index = domainFrozenDto({ revision: String(++disclosureIndexRevision), views, rows });
    if (canCache) disclosureIndexCache = { signals, index };
    return index;
  }
  function findDisclosureRow(refOrName, maybeDomain) {
    const index = disclosureIndex();
    const ref = typeof refOrName === 'object' && refOrName ? normalizeCodexRef(refOrName) : null;
    const name = String(ref?.entryId ?? refOrName ?? '');
    const domain = maybeDomain || ref?.domain || '';
    return index.rows.find(row => (!domain || row.domain === domain || row.catalogDomain === domain)
      && [row.entryId, row.name, row.entry?.id, row.entry?.codexId, row.entry?.w3Id, row.entry?.stableId,
        row.catalogDomain === 'phenology' ? row.entry?.id?.replace?.(/^phenology:/, '') : null]
        .some(key => key != null && String(key) === name)) || null;
  }
  function disclosureRemoteAppearance(refOrName, context = {}) {
    const row = findDisclosureRow(refOrName, context.domain);
    if (!row) return null;
    const entry = row.entry;
    const dossier = readLoreDossier(entry.content || entry.body || '', row.catalogDomain, entry.name);
    const authoredRaw = [entry.distantHook, entry.remoteHook, entry.fields?.远景钩子, dossier.fields.远景钩子]
      .find(value => typeof value === 'string' && value.trim()) || '';
    const names = Array.isArray(context.localEventNames) ? context.localEventNames : [];
    const events = new Set(names);
    const phenomena = domains.getCatalog('phenology')?.all || [];
    for (const name of names) {
      const matched = resolveEntryReference(phenomena, name);
      if (matched) for (const token of entryReferenceTokens(matched)) events.add(token);
    }
    const hookContext = { weatherLabel: context.weatherLabel || '', localEventNames: [...events] };
    if (!authoredRaw && !['creature', 'plant'].includes(row.kind)) return domainFrozenDto({ text: '', source: 'none', matched: false });
    const { text, matched } = creatureSelectRemoteHook({ name: entry.name, silhouette: entry.silhouette,
      subkind: row.subkind, distantHook: authoredRaw }, hookContext);
    return domainFrozenDto({ text, source: matched ? 'distantHook' : 'silhouette', matched });
  }
  const namespaces = {
    pool: {
      MODES:Object.freeze(['down','normal','up']), WEIGHTS:Object.freeze({down:poolModeMultiplier('down'),normal:1,up:poolModeMultiplier('up')}),
      scoreDomainCandidates(id, items, opts = {}) {
        const policy = policyFor(id === 'plant' ? 'material' : id);
        return items.map(entry => {
          const key = policyItemId(id, entry.id || entry.name);
          const mode = opts.modes?.[key] || policy.modes[key];
          const blocked = entry.disabled || !visibleEntry(entry) || entry.admission &&
            (!entry.admission.poolEligible || ['codex_only', 'impact_only'].includes(entry.admission.channel));
          return { ...entry, weight: blocked || policy.mutedIds.includes(key) ? 0 : (entry.baseWeight ?? 1) * poolModeMultiplier(mode) };
        });
      },
      isDomainEnabled: id => (id === 'material'
        ? policyFor('material').materialEnabled !== false
        : id === 'plant'
          ? policyFor('material').plantEnabled !== false
          : policyFor(id).enabled),
      async setDomainEnabled(id, enabled) {
        if (id === 'creature') return operations.setCreatureEnabled(enabled);
        if (id === 'plant') {
          pools.patchPolicy('plant', { enabled: Boolean(enabled) });
          if (!enabled) await scheduleNearDomainCleanup('material');
          await resync();
          return;
        }
        if (id === 'material') {
          pools.patchPolicy('material', { materialEnabled: Boolean(enabled) });
          await resync();
          return;
        }
        pools.patchPolicy(id, { enabled: Boolean(enabled) });
        await resync();
      },
      getItemPolicy(id, itemId, { regionId } = {}) {
        const domain = id === 'plant' ? 'material' : id;
        const policy = policyFor(domain);
        itemId = policyItemId(id, itemId);
        const result = { mode: policy.modes[itemId] || 'normal', muted: policy.mutedIds.includes(itemId) };
        if (id === 'weather') {
          const pins = loadChasePins(h).items.filter(row => row.name === itemId && (!regionId || row.regionId === regionId));
          result.regionScope = regionId || null;
          result.pins = pins;
          result.muted ||= loadMutedPool(h).includes(itemId);
        }
        return result;
      },
      async setItemMode(id, itemId, mode, { regionId } = {}) {
        if (!CREATURE_POOL_MODES.has(mode)) throw new TypeError('Invalid pool mode');
        itemId = policyItemId(id, itemId);
        if (id === 'creature') {
          await operations.setCreaturePoolMode(itemId, mode);
          if (STATE.creature.mutedIds.includes(itemId)) await operations.toggleCreatureMuted(itemId);
          return;
        }
        if (id === 'weather') {
          const pins = loadChasePins(h).items.filter(row => row.name === itemId);
          const target = regionId || '__all__';
          if (mode !== 'up') {
            for (const pin of pins) if (!regionId || pin.regionId === target) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
          } else if (!pins.some(pin => pin.regionId === target)) toggleChasePin(h, itemId, target, getLatestMessageId());
          saveMutedPool(h, loadMutedPool(h).filter(name => name !== itemId));
          saveBlacklist(h, [...loadBlacklist(h).filter(name => name !== itemId), ...(mode === 'down' ? [itemId] : [])]);
        } else {
          const domain = id === 'plant' ? 'material' : id;
          const policy = policyFor(domain);
          pools.patchPolicy(domain, { modes: { ...policy.modes, [itemId]: mode }, mutedIds: policy.mutedIds.filter(value => value !== itemId) });
        }
        await resync();
      },
      async toggleItemMuted(id, itemId) {
        itemId = policyItemId(id, itemId);
        if (id === 'plant') id = 'material';
        if (id === 'weather') return (await operations.toggleMutedPool(itemId))?.muted;
        if (id === 'creature') {
          await operations.toggleCreatureMuted(itemId);
          return STATE.creature.mutedIds.includes(itemId);
        }
        const muted = new Set(policyFor(id).mutedIds);
        if (!muted.delete(itemId)) muted.add(itemId);
        pools.patchPolicy(id, { mutedIds: [...muted] });
        await resync();
        return muted.has(itemId);
      },
      getGlobalPolicy: id => policyFor(id).global,
      async setGlobalPolicy(id, patch) {
        if (id === 'weather' || id === 'creature') return operations.setPoolPolicy(patch);
        pools.patchPolicy(id, { global: { ...policyFor(id).global, ...patch } });
        await resync();
      },
      getChasePins: () => loadChasePins(h),
      listDomainPolicies(id) {
        const { modes, mutedIds } = policyFor(id);
        const items = Object.entries(modes);
        return { upIds: items.filter(([, mode]) => mode === 'up').map(([item]) => item),
          downIds: items.filter(([, mode]) => mode === 'down').map(([item]) => item), mutedIds };
      },
      async clearDomainPolicies(id, { up = false, down = false, muted = false } = {}) {
        if (id === 'weather') {
          if (down) clearBlacklist(h);
          if (muted) clearMutedPool(h);
          if (up) for (const pin of loadChasePins(h).items) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
        } else {
          const policy = policyFor(id);
          const modes = Object.fromEntries(Object.entries(policy.modes)
            .filter(([, mode]) => !(up && mode === 'up') && !(down && mode === 'down')));
          pools.patchPolicy(id, { modes, ...(muted ? { mutedIds: [] } : {}) });
        }
        await resync();
      },
      async resetDomainPolicy(id) {
        if (id === 'weather') {
          clearBlacklist(h);
          clearMutedPool(h);
          for (const pin of loadChasePins(h).items) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
        } else if (id === 'creature') {
          pools.patchPolicy('creature', { modes: {}, mutedIds: [] });
        } else pools.patchPolicy(id, { modes: {}, mutedIds: [], global: {} });
        await resync();
      },
      getDomainSummary: id => ({
        enabled: id === 'material'
          ? policyFor('material').materialEnabled !== false
          : id === 'plant'
            ? policyFor('material').plantEnabled !== false
            : policyFor(id).enabled,
        ...(id === 'creature'
          ? STATE.creature.poolSummary
          : domains.getEvaluatedState(id === 'plant' ? 'material' : id)?.summary)
      })
    },
    codex: {
      triggerNearInspection, revokeNearInspection, getPendingNearInspections, isNearInspectionPending,
      getBookShopIntent, queueBookShopIntent, clearBookShopIntent, getFloorBookShelf, resolveFloorBookReadItems,
      normalizeCodexRef,
      manualRecord(ref, meta = {}) {
        const normalized = normalizeCodexRef(ref);
        if (normalized.domain === 'creature' && normalized.subkind !== 'plant') {
          const result = operations.batchFeedCreatures([normalized.canonicalId]);
          return result?.then ? result.then(() => ({ ref: normalized, manual: true })) : { ref: normalized, manual: true };
        }
        patchManualCodex(normalized, true);
        publishApi?.(['codex']);
        resync();
        return { ref: normalized, manual: true, ...meta };
      },
      revokeManualRecord(ref) {
        const normalized = normalizeCodexRef(ref);
        if (normalized.domain === 'creature' && normalized.subkind !== 'plant') return changeCreatureJournal(state => {
          const ids = normalized.canonicalId ? [normalized.canonicalId] : Object.keys(state.fragmentLights || {});
          return ids.filter(id => Object.keys(state.fragmentLights?.[id]?.manual || {}).length)
            .map(id => ({ op: 'manualReset', id }));
        });
        patchManualCodex(normalized, false);
        publishApi?.(['codex']);
        resync(); return { ref: normalized, manual: false };
      },
      resetEntry(ref) {
        const normalized = normalizeCodexRef(ref);
        if (normalized.domain === 'creature' && normalized.subkind !== 'plant') return operations.resetCreatureFragments(normalized.canonicalId || undefined);
        return getApi().codex.revokeManualRecord(normalized);
      },
      getDisclosureIndex: disclosureIndex,
      getDisclosureViews: () => domainFrozenDto(disclosureViewList()),
      getDisclosureEntry: findDisclosureRow,
      getDisclosureBracket: () => domainFrozenDto(parseBracketPair(loadWeatherBracket(h) || DEFAULT_WEATHER_BRACKET)),
      parseBracketPair: raw => domainFrozenDto(parseBracketPair(raw)),
      matchBracketedTerms: (text, bracket, names) => domainFrozenDto(findBracketedLoreTerms(String(text || ''), Array.isArray(names) ? names : [], bracket?.raw || DEFAULT_WEATHER_BRACKET)),
      getRemoteAppearance: disclosureRemoteAppearance,
      getEntryPresentation: ref => presentationBatch().getEntryPresentation(ref),
      getDomainCodex: id => presentationBatch().getDomainCodex(id),
      async dispatchJournalAction(id, action) {
        if (id === 'creature') {
          const handlers = {
            toggleFragment: () => operations.toggleCreatureFragment(action.id, action.key),
            setFragmentMode: () => operations.setCreatureFragmentMode(action.value),
            batchFeed: () => operations.batchFeedCreatures(action.ids),
            resetEntry: () => operations.resetCreatureFragments(action.id),
            resetAll: () => operations.resetCreatureFragments(),
            setPlayerTier: () => operations.setCreaturePlayerTier(action.value)
          };
          if (Object.hasOwn(handlers, action.op)) return handlers[action.op]();
        } else if (domains.getDescriptor(id)?.persistence?.storageMode === 'namespaced' && journalFloor() >= 0) {
          chatVars.run(() => h.insertOrAssignVariables(pools.stageEvents(id, varsNow(), [action], journalFloor()).patch, { type: 'chat' }));
          return resync();
        }
        throw new TypeError('Unsupported journal action');
      },
      estimateCreatureFeedTokens(ids) {
        const requested = new Set(Array.isArray(ids) ? ids : []);
        return STATE.creature.entries.reduce((total, entry) => {
          if (entry.disabled || !requested.has(entry.codexId)) return total;
          return total + estimateTextTokens(buildCreatureBluePrompt(entry, (entry.fragments || []).map(fragment => fragment.key)));
        }, 0);
      },
      memo: memoApi
    },
  };
  // A synchronous projection owns its reads. Never retain a journal or a permission across calls.
  function presentationBatch(runtime, allowOccult) {
    let manualTable;
    const journals = new Map();
    function journalFor(domain) {
      if (!journals.has(domain)) {
        const rows = pools.readJournal(domain, runtime.vars, journalFloor());
        journals.set(domain, pools.replay(domain, rows));
      }
      return journals.get(domain);
    }
    return {
      getEntryPresentation(ref) {
        ref = normalizeCodexRef(ref);
        const domain=ref?.domain;
        const plant=domain==='plant'||((domain==='creature'||domain==='material')&&ref.subkind==='plant');
        const catalogDomain=plant?'material':domain;
        const catalog=domains.getCatalog(catalogDomain) || (plant ? domains.getCatalog('creature') : null);
        const entries=catalog?.all||[];
        const entry=entries.find(row=>(!plant||row.subkind==='plant')&&
          [row.entryId,row.id,row.codexId,row.w3Id,row.name,row.stableId,domain==='phenology'?String(row.id||'').replace(/^phenology:/,''):null]
            .some(id=>id!=null&&String(id)===String(ref?.entryId)));
        if(!entry || !visibleEntry(entry))return null;
        const monster=domain==='creature'&&!plant;
        const state=monster?STATE.creature:domains.getEvaluatedState(catalogDomain);
        const id=entry.entryId??entry.id??entry.codexId;
        const row=state?.rows?.find(item=>monster?item.entry?.codexId===entry.codexId:item.entryId===id);
        const poolSource = monster ? (entry.admission?.poolEligible === false || entry.admission?.channel === 'codex_only'
          ? 'codex_only' : entry.admission?.channel === 'companion' ? 'companion' : 'wild') : null;
        // Never substitute main-pool odds or gates for a companion, even if its rail has no row this turn.
        const companion = poolSource === 'companion' ? state?.companion?.rows?.find(item=>item.ref===entry.codexId) : null;
        const companionStatus = poolSource === 'companion' ? {
          companionEligible: companion?.eligible === true,
          companionWeight: companion?.weight ?? 0,
          companionProbability: companion?.probability ?? 0,
          companionReason: companion ? (companion.reason ?? null) : 'not_evaluated'
        } : {};
        const authoredGeo = (monster || plant) ? entry.v2GeoScope?.authoredGeo ?? entry.geoScope?.authoredGeo
          ?? poolAdmParseGeo(entry.fields, getEffectiveGeo()).authoredGeo : null;
        const pheno=domain==='phenology'?state?.entries?.find(item=>item.id===entry.id):null;
        const radar=domain==='weather'&&STATE.lastSnapshot?evaluateEntryRadar(entry,STATE.lastSnapshot):null;
        runtime ??= runtimeReads();
        const raw = domain === 'weather' || domain === 'phenology' ? runtime.codex.unlocked?.[entry.name] : null;
        let revealed, picked = false;
        if (monster) revealed = Boolean(state?.unlocked?.[entry.codexId]);
        else if (catalogDomain === 'material') {
          const journal = journalFor('material');
          const aliases = [ref.entryId, ref.canonicalId, entry.entryId, entry.id, entry.codexId, entry.w3Id].filter(Boolean).map(String);
          revealed = aliases.some(key => journal.seen?.includes(key) || Boolean(journal.unlocked?.[key]));
        } else if (domain === 'weather' || domain === 'phenology') {
          if (domain === 'phenology') {
            const { keys } = phenologySeen(runtime);
            picked = [entry.stableId, entry.id, entry.name, String(entry.id || '').replace(/^phenology:/, '')].some(key => keys.has(key));
          }
          revealed = Boolean(raw || picked);
        } else {
          const journal = journalFor(domain);
          const aliases = [ref.entryId, ref.canonicalId, entry.entryId, entry.id, entry.codexId, entry.w3Id].filter(Boolean).map(String);
          revealed = aliases.some(key => journal.seen?.includes(key) || Boolean(journal.unlocked?.[key]));
        }
        manualTable ??= manualCodexTable(runtime.vars);
        const manualKey = plant ? 'plant' : domain;
        const manualAliases = [ref.canonicalId, entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name, entry.stableId,
          String(entry.id || '').replace(/^phenology:/, '')].filter(Boolean).map(String);
        const manualUnlocked = Boolean(raw?.sources?.manual) || manualAliases.some(key => manualTable[manualKey]?.[key]?.manual === true);
        revealed ||= manualUnlocked;
        const sources = { story: Boolean(raw?.sources?.story || picked),
          manual: manualUnlocked, memo: Boolean(raw?.sources?.memo || raw?.syncedFromMemo) };
        const naturalUnlocked = sources.story || Boolean(row?.unlocked || state?.unlocked?.[id] || revealed && !manualUnlocked);
        const occultAccess = revealed && (allowOccult ??= occultEnabled(runtime.vars))
          && (!monster || creatureLitKeys(state?.fragmentLights?.[entry.codexId]).includes('occultProperty'));
        const probFrac=poolSource==='codex_only'||entry.admission?.poolEligible===false?null:
          poolSource==='companion'?companionStatus.companionProbability:
          monster?(row?(Object.hasOwn(row,'radarProbability')?row.radarProbability:(row.probability??null)):null):
          row?.probability??
          (domain==='phenology'?state?.probabilities?.[entry.id]:undefined)??(radar?.probPct!=null?radar.probPct/100:0);
        const activeHere = poolSource === 'companion' ? companionStatus.companionEligible
          : poolSource !== 'codex_only' && Boolean(row?.eligibleHere || row?.weight > 0 || pheno?.active || radar?.inCandidatePool);
        return domainFrozenDto({ref:w3EntryRef(entry,domain,ref.subkind)||{domain,entryId:id},catalogIndex:entries.indexOf(entry),
          isRevealed:revealed,naturalUnlocked,manualUnlocked,memoUnlocked:sources.memo,sources,
          displayName:revealed?entry.name:'???',category:normalizeMacroCategory(entry.category, entry.name, '未明'),
          admission:entry.admission||null,scheduleKind:entry.scheduleKind||entry.admission?.scheduleKind||'random',probFrac,
          ...((monster||plant) ? {rarityLabel:entry.rarityLabel??null,rarityLabelSource:entry.rarityLabelSource??null,
            explicitRarityWeight:entry.explicitRarityWeight??null,authoredGeo} : {}),
          ...(monster ? {poolSource,...companionStatus,radarProbabilityReason:row?.radarProbabilityReason??null,radarView:buildCreatureRadarView(entry, {
            snapshot:STATE.lastSnapshot,authoredGeo,poolSource,row:poolSource==='companion'?companion:row
          })} : {}),
          ...(plant ? {poolShare:row?.poolShare??0,wildAppearChance:row?.wildAppearChance??state?.plantPoolSummary?.wildAppearChance??0,
            randomPoolEligible:row?.randomPoolEligible===true,probabilityReason:row?.probabilityReason??'not_in_random_pool',
            terrainAffinity:row?.terrainAffinity??null} : {}),
          activeHere,guaranteedHere:poolSource!=='companion'&&Boolean(row?.guaranteedEffective),
          occultProperty:occultAccess?entry.occultProperty||null:null,
          allowedMonths:entry.allowedMonths||entry.rule?.time?.months||[],excludedMonths:entry.excludedMonths||[],
          allowedPeriods:entry.allowedPeriods||entry.rule?.time?.allowedPeriods||entry.rule?.time?.periods||[],biomeIds:entry.biomeIds||[]});
      },
      getDomainCodex(id) {
        if (id === 'creature') {
          const unlocked = {}, manualUnlocked = {}, naturalUnlocked = {}, sources = {};
          for (const entry of STATE.creature.entries || []) {
            const key = String(entry.codexId);
            if (STATE.creature.unlocked?.[key]) { unlocked[key] = entry; naturalUnlocked[key] = entry; }
            const manual = Boolean(Object.keys(STATE.creature.fragmentLights?.[key]?.manual || {}).length);
            if (STATE.creature.unlocked?.[key] || manual) unlocked[key] = entry;
            if (manual) manualUnlocked[key] = entry;
            sources[key] = { story: Boolean(STATE.creature.woken?.includes(key)
              || Object.keys(STATE.creature.fragmentLights?.[key]?.encounter || {}).length), manual, memo: false };
          }
          const imageUnmasked = Object.fromEntries(Object.entries(STATE.creature.unlocked || {})
            .map(([key, card]) => [key, card.imageUnmasked === true]));
          return domainFrozenDto({ unlocked, manualUnlocked, naturalUnlocked, sources, imageUnmasked,
            fragmentLights: STATE.creature.fragmentLights, fragmentMode: STATE.creature.fragmentMode });
        }
        const domain = id;
        const catalogDomain = domain === 'plant' ? 'material' : domain;
        const catalog = publicCatalog(catalogDomain);
        runtime ??= runtimeReads();
        manualTable ??= manualCodexTable(runtime.vars);
        const state = domains.getEvaluatedState(catalogDomain);
        const journal = catalogDomain === 'material' || domain === 'book' ? journalFor(catalogDomain) : null;
        const phenology = domain === 'phenology' ? phenologySeen(runtime) : null;
        const rawWeatherCodex = domain === 'weather' ? runtime.codex : null;
        const unlocked = rawWeatherCodex?.unlocked ? { ...rawWeatherCodex.unlocked } : {};
        const manualUnlocked = {}, naturalUnlocked = {}, sources = {}, plantImageUnmasked = {};
        const put = (target, key, entry) => {
          if (target === unlocked && rawWeatherCodex && Object.hasOwn(rawWeatherCodex.unlocked || {}, key)) return;
          target[key] = entry;
        };
        for (const entry of catalog?.all || []) {
          if (domain === 'plant' && entry.subkind !== 'plant') continue;
          const entryId = String(entry.entryId ?? entry.id ?? entry.codexId ?? entry.name);
          const idForJournal = String(entry.id ?? entry.entryId ?? entry.codexId ?? entry.name);
          const aliasKeys = [...new Set([entryId, entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name, entry.code && entry.stableId,
            idForJournal.replace(/^phenology:/, '')].filter(Boolean).map(String))];
          const raw = domain === 'weather' || domain === 'phenology' ? runtime.codex.unlocked?.[entry.name] : null;
          const isManual = Boolean(raw?.sources?.manual) || aliasKeys.some(key => manualTable[domain]?.[key]?.manual === true);
          const stateRow = state?.rows?.find(row => row.entryId === entryId || row.entryId === idForJournal);
          const stateUnlocked = Boolean(stateRow?.unlocked || state?.unlocked?.[entryId] || state?.unlocked?.[idForJournal]);
          const picked = phenology && aliasKeys.some(key => phenology.keys.has(key));
          const revealed = isManual || raw || picked || aliasKeys.some(key => journal?.seen?.includes(key) || Boolean(journal?.unlocked?.[key]));
          const natural = domain === 'weather' || domain === 'phenology' || catalogDomain === 'material' || domain === 'book'
            ? Boolean(stateUnlocked || revealed && !isManual || raw?.sources?.story || picked)
            : false;
          if (revealed) for (const key of aliasKeys) put(unlocked, key, entry);
          if (isManual) for (const key of aliasKeys) put(manualUnlocked, key, entry);
          if (natural) for (const key of aliasKeys) put(naturalUnlocked, key, entry);
          if (domain === 'plant') {
            const unmasked = aliasKeys.some(key => Object.hasOwn(journal?.sectionFloors?.[key] || {}, 'appearance'));
            for (const key of aliasKeys) plantImageUnmasked[key] = unmasked;
          }
          const sourceRow = { story: Boolean(raw?.sources?.story || picked || (domain === 'book' && aliasKeys.some(key => Boolean(journal?.unlocked?.[key])))),
            memo: Boolean(raw?.sources?.memo || raw?.syncedFromMemo), manual: isManual };
          for (const key of aliasKeys) sources[key] = sourceRow;
        }
        const project = domains.getDescriptor?.(catalogDomain)?.projectCodex;
        const extra = project?.({ domain, catalog, occultEnabled: allowOccult ??= occultEnabled(runtime.vars) });
        // Domain additions cannot override the shared disclosure ledgers.
        return domainFrozenDto({ ...extra, ...(rawWeatherCodex || {}), unlocked, manualUnlocked, naturalUnlocked, sources,
          ...(domain === 'plant' ? { sectionFloors: journal?.sectionFloors || {}, imageUnmasked: plantImageUnmasked } : {}),
          ...(phenology ? { journal: phenology.journal } : {}) });
      },
    };
  }
  const views = {
    getRegionDetailView(regionId, subRegionId, snapOverride = STATE.lastSnapshot) {
      const row = snapOverride?.regions?.[regionId];
      if (!row) return null;
      // Perf: renderDetailCard / renderSubRegionPop re-request the same view on every
      // refresh. Cache the frozen DTO per (snapshot object, region, subRegion) so the
      // hit path is a WeakMap lookup with zero object assembly and zero DOMAIN_FROZEN_DTO_SET work.
      let byRegion = AW_REGION_DETAIL_VIEW_CACHE.get(snapOverride);
      if (!byRegion) { byRegion = new Map(); AW_REGION_DETAIL_VIEW_CACHE.set(snapOverride, byRegion); }
      const cacheKey = `${String(regionId)}|${String(subRegionId ?? '')}`;
      const memo = byRegion.get(cacheKey);
      if (memo) return memo;
      const subRegions = operations.getRegionSubRegions(regionId, snapOverride);
      const subRegion = subRegions.find(sub => sub.id === subRegionId) || null;
      const site = subRegion || row;
      const schedule = !subRegion || subRegion.id === row.activeSubRegionId ? row : subRegion;
      const isCurrentSite = regionId === snapOverride.location?.regionId && (!subRegionId || subRegion?.id === row.activeSubRegionId);
      const view = domainFrozenDto({ ...row, subRegions, subRegion, base: site.base, moistLabel: resolveDisplayMoistLabel(site.base, site.axes),
        localSurprise: isCurrentSite ? snapOverride.localSurprise ?? null : null,
        candidates: isCurrentSite ? row.candidates : (subRegion?.macroCandidates || row.candidates?.filter(candidate => !candidate.isLocalOnly) || []),
        schedule: { todayPeriods: schedule.todayPeriods || [], forecast: schedule.forecast || [], forecastNext: schedule.forecastNext || [] } });
      byRegion.set(cacheKey, view);
      return view;
    },
    evaluateItemNDim(id, itemId, opts = {}) {
      const snapshot = STATE.lastSnapshot;
      if (!snapshot || snapshot.awaitingWorldTime === true) return null;
      const currentRegion = snapshot.regions?.[opts.regionId] || snapshot.currentRegion;
      if (!currentRegion) return null;
      const currentSubRegion = currentRegion.subRegions?.find(row => row.id === opts.subRegionId);
      if (id === 'weather') return evaluateEntryRadar(STATE.catalog?.byName?.[memoWeatherName(h, itemId)], { ...snapshot, currentRegion }, opts);
      if (id === 'creature') {
        const entry = STATE.creature.entries.find(row => row.codexId === itemId);
        const useOverride = opts.regionId || opts.subRegionId;
        return entry ? evaluateCreature(entry, useOverride ? { ...snapshot, environment: null,
          currentRegion: { ...currentRegion, environment: null }, currentSubRegion,
          location: { regionId: currentRegion.id }, subRegionId: currentSubRegion?.id } : snapshot) : null;
      }
      const entry = domains.getCatalog(id)?.byId?.[itemId];
      return entry ? domains.getDescriptor(id)?.evaluateItemNDim?.(entry, snapshot.environment, domains.getEvaluatedState(id)) || null : null;
    },
  };
  return { namespaces, views, publicCatalog, disclosureIndex, findDisclosureRow,
    invalidateDisclosure() { disclosureIndexCache = null; } };
}

module.exports = { createCodexPresentationService };
