const CREATURE_ENABLED_KEY = '__astaria_creature_enabled__';
const CREATURE_MODES_KEY = '__astaria_creature_pool_modes__';
const CREATURE_MUTED_KEY = '__astaria_creature_muted__';
const { memoWeatherName, memoWeatherKey } = require('./memoIdentity');
const { migrateChatVarsOnce } = require('./saveMigration');
const { DEFAULT_WEATHER_BRACKET, resolveWeatherBracket } = require('./catalog/weatherLoreCatalog');

// Chat variables are JSON data. Arrays replace whole logs on merge-only hosts.
function vaultRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

// Storage declarations are the single registration boundary for domain journals
// and preference schemas. Existing physical keys remain the compatibility layer;
// declarations only supply their authoritative key/schema metadata.
const vaultDomainStorageRegistry = new Map();
const vaultBuiltinStorageRegistry = new Map();
const vaultStorageSchemaRegistry = new Map();

// Explicit process-level declarations remain defaults; runtime claims belong to the pool only.
function createDomainStorageRegistry() {
  return new Map(Array.from(vaultDomainStorageRegistry, ([id, entries]) => [id, entries.slice()]));
}

const vaultCreatureJournalKey = 'astaria_creature_journal';
const vaultCreatureCodexKey = 'astaria_creature_codex';
const vaultWeatherHistoryKey = 'astaria_weather_history';
const vaultWeatherCodexKey = 'astaria_weather_codex';
const vaultWeatherMemoKey = 'astaria_weather_memo';
const vaultChasePinsKey = 'astaria_weather_chase_pins';
const vaultLandmarksKey = 'astaria_custom_landmarks';
const vaultNextTurnCuesKey = 'astaria_next_turn_cues_v1';
const PENDING_NEAR_INSPECTIONS_KEY = 'astaria_pending_near_v1';
const BOOK_SHOP_INTENT_KEY = 'astaria_book_shop_intent';
const vaultReservedJournalKeys = new Set([
  ...Object.getOwnPropertyNames(Object.prototype).map(key => key.toLowerCase()),
  'prototype', 'stat_data', 'display_data', 'delta_data', 'schema_data', 'initialized_lorebooks', 'variables',
  PENDING_NEAR_INSPECTIONS_KEY, BOOK_SHOP_INTENT_KEY, vaultCreatureCodexKey, vaultWeatherHistoryKey, vaultWeatherCodexKey, vaultWeatherMemoKey,
  vaultChasePinsKey, vaultLandmarksKey, vaultNextTurnCuesKey,
  'astaria_book_inject', 'astaria_book_shop_inject', 'astaria_codex_manual_v1', 'astaria_creature_inject', 'astaria_material_inject',
  'astaria_occult_system_enabled', 'astaria_phenology_inject', 'astaria_weather_eternal_mode',
  'astaria_weather_inject', 'astaria_weather_mage_bias',
  'astaria_weather_memo_share', 'astaria_weather_seed', 'astaria_weather_state'
]);

function validateDomainJournalKey(key, id) {
  // Accept only a flat, literal key. Do not coerce or normalize the stored spelling.
  if (typeof key !== 'string' || !/^[a-z0-9_-]+$/i.test(key) || key !== key.trim()) {
    throw new TypeError('Invalid journal key: expected a flat, non-empty string key');
  }
  const name = key.toLowerCase();
  if (vaultReservedJournalKeys.has(name) || /^(?:__astaria|__aw_|aw_|astaria_inject_)/.test(name)
      || (name === vaultCreatureJournalKey && !(id === 'creature' && key === vaultCreatureJournalKey))) {
    throw new TypeError(`Reserved journal key: ${key}`);
  }
  return key;
}

function resolveDomainJournalKey(id, persistence) {
  const declared = persistence?.journalKey;
  if (declared !== undefined) validateDomainJournalKey(declared, id);
  if (id === 'creature') {
    if (declared !== undefined && declared !== vaultCreatureJournalKey) {
      throw new TypeError(`Creature journal key must be ${vaultCreatureJournalKey}`);
    }
    return vaultCreatureJournalKey;
  }
  return declared ?? (persistence?.storageMode === 'namespaced'
    ? validateDomainJournalKey(`astaria_domain_${id}_journal`, id) : undefined);
}

function assertDomainJournalKeyOwner(owners, key, id) {
  const name = key.toLowerCase();
  const owner = owners.get(name);
  if (owner !== undefined && owner !== id) {
    throw new Error(`Duplicate journal key ${key}: owned by ${owner}, not ${id}`);
  }
  owners.set(name, id);
}

function registerDomainStorage(descriptor, scope = vaultDomainStorageRegistry) {
  if (!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)) {
    throw new TypeError('Invalid domain storage descriptor');
  }
  const id = String(descriptor.id || '').trim();
  if (!/^[a-z][a-z0-9_]*$/.test(id)) throw new TypeError('Invalid domain storage id');
  const storageMode = descriptor.storageMode || descriptor.persistence?.storageMode || 'namespaced';
  const journalKey = [descriptor.journalKey, descriptor.journal?.key, descriptor.persistence?.journalKey]
    .find(key => key !== undefined);
  // Only the private core registry can declare reserved physical keys.
  const key = scope === vaultBuiltinStorageRegistry ? journalKey : resolveDomainJournalKey(id, { storageMode: 'namespaced', journalKey });
  const rollback = descriptor.rollback === undefined ? descriptor.persistence?.rollback : descriptor.rollback;
  if (rollback !== undefined && typeof rollback !== 'function') throw new TypeError(`Invalid storage rollback hook for ${id}`);
  // Keep prior, restorable registrations reserved as well as the active ones.
  const owners = new Map();
  for (const registrations of scope.values()) {
    for (const entry of registrations) {
      if (entry.journalKey.toLowerCase() === key.toLowerCase()) {
        assertDomainJournalKeyOwner(owners, entry.journalKey, entry.id);
      }
    }
  }
  assertDomainJournalKeyOwner(owners, key, id);
  const normalized = Object.freeze({ ...descriptor, id, journalKey: key, storageMode, rollback });
  const registrations = scope.get(id) || [];
  registrations.push(normalized);
  scope.set(id, registrations);
  return () => {
    const index = registrations.indexOf(normalized);
    if (index < 0) return false;
    registrations.splice(index, 1);
    if (!registrations.length) scope.delete(id);
    return true;
  };
}

function listDomainStorageDescriptors(scope = vaultDomainStorageRegistry) {
  return Object.freeze([...scope.values()].map(registrations => registrations.at(-1)));
}

function domainStorageJournalKeys(scope = vaultDomainStorageRegistry) {
  return [...new Set(listDomainStorageDescriptors(scope).map(descriptor => descriptor.journalKey))];
}

function vaultFreezeStorageSchema(value) {
  if (!value || typeof value !== 'object') return value;
  for (const child of Object.values(value)) vaultFreezeStorageSchema(child);
  return Object.isFrozen(value) ? value : Object.freeze(value);
}

function registerStorageSchema(kind, schema) {
  const name = String(kind || '').trim();
  if (!name || !schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new TypeError('Invalid storage schema');
  }
  const normalized = vaultFreezeStorageSchema({ ...schema, kind: name });
  vaultStorageSchemaRegistry.set(name, normalized);
  return normalized;
}

function getStorageSchema(kind) {
  return vaultStorageSchemaRegistry.get(String(kind || '').trim()) || null;
}

function vaultRollbackHistory(raw, cutoff) {
  const rows = Array.isArray(raw) ? raw : Object.entries(raw || {}).map(([id, snapshot]) => ({ msgId: Number(id), snapshot }));
  return rows.filter(row => row?.snapshot && row.msgId != null && Number(row.msgId) <= cutoff);
}

function vaultRollbackWeatherCodex(codex, cutoff) {
  if (!vaultRecord(codex?.unlocked)) return;
  let changed = false;
  const unlocked = Object.fromEntries(Object.entries(codex.unlocked).map(([name, val]) => {
    if (!Array.isArray(val?.storyFloors) || !val.storyFloors.some(floor => Number(floor) > cutoff)) return [name, val];
    changed = true;
    const storyFloors = val.storyFloors.filter(floor => Number.isSafeInteger(floor) && floor <= cutoff);
    const storyHistory = (Array.isArray(val.storyHistory) ? val.storyHistory : []).filter(row => Number.isSafeInteger(row?.floor) && row.floor <= cutoff);
    const earliest = storyHistory.reduce((first, row) => !first || row.floor < first.floor ? row : first, null);
    const sources = { ...val.sources, story: storyFloors.length > 0, memo: Boolean(val.sources?.memo || val.syncedFromMemo), manual: Boolean(val.sources?.manual) };
    return [name, { ...val, storyFloors, storyHistory, count: storyFloors.length,
      firstAt: earliest?.firstAt || (sources.story ? val.firstAt : ''), region: earliest?.region || (sources.story ? val.region : ''),
      sources, revoked: !sources.story && !sources.memo && !sources.manual }];
  }));
  if (changed) return { ...codex, unlocked };
}

function vaultRollbackWeatherMemo(memo, cutoff) {
  if (!vaultRecord(memo)) return;
  const entries = { ...memo.entries };
  let changed = false;
  const isFuture = entry => entry?.originFloor != null && Number(entry.originFloor) > cutoff;
  const isFutureKey = key => {
    const floor = /^(-?\d+)\|/.exec(String(key));
    return floor && Number(floor[1]) > cutoff;
  };
  const removedInboxKeys = new Set();
  for (const [key, entry] of Object.entries(entries)) {
    if (isFuture(entry) && !entry.note && !entry.updatedAt && !entry.crossSave) {
      entries[key] = null;
      changed = true;
    }
  }
  const next = { ...memo, entries };
  if (Array.isArray(memo.inbox)) {
    next.inbox = memo.inbox.filter(item => {
      // Older repeat slips only carry their floor in the dedup key.
      if (!isFuture(item) && !(item?.originFloor == null && isFutureKey(item?.dedupKey))) return true;
      if (item.dedupKey) removedInboxKeys.add(item.dedupKey);
      changed = true;
      return false;
    });
  }
  if (Array.isArray(memo.seenInboxKeys)) {
    // A regeneration may rediscover the same weather on the same floor. Drop
    // only fingerprints newer than the cutoff, not older acknowledgements.
    next.seenInboxKeys = memo.seenInboxKeys.filter(key => !removedInboxKeys.has(key) && !isFutureKey(key));
    changed ||= next.seenInboxKeys.length !== memo.seenInboxKeys.length;
  }
  if (/^-?\d+$/.test(String(memo.ackedTurnKey ?? '')) && Number(memo.ackedTurnKey) > cutoff) {
    next.ackedTurnKey = '';
    changed = true;
  }
  if (changed) {
    if (Array.isArray(memo.order)) next.order = memo.order.filter(key => entries[key] != null);
    return next;
  }
}

function vaultRollbackPendingNear(rows, cutoff) {
  if (!Array.isArray(rows) || !rows.some(row => row?.requestedAtFloor > cutoff || row?.resolvedAtFloor > cutoff)) return;
  return rows.filter(row => row?.requestedAtFloor <= cutoff).map(row => {
    if (!(row.resolvedAtFloor > cutoff)) return row;
    const { resolvedAtFloor, status, ...pending } = row;
    return { ...pending, status: 'pendingNear' };
  });
}

function vaultRollbackCues(rows, cutoff) {
  const isFuture = row => row?.status === 'consumed' && row.consumedAtMsgId > cutoff;
  if (!Array.isArray(rows) || !rows.some(isFuture)) return;
  return rows.map(row => {
    if (!isFuture(row)) return row;
    const { consumedAtMsgId, deliveryId, ...queued } = row;
    return { ...queued, status: 'queued' };
  });
}

function vaultRollbackChasePins(pins, cutoff) {
  if (Array.isArray(pins?.items)) return { ...pins, items: pins.items.filter(item => Number(item?.activeFromMsgId ?? 0) <= cutoff) };
}

function vaultRollbackLandmarks(landmarks, cutoff) {
  if (!Array.isArray(landmarks?.items)) return;
  const items = landmarks.items.filter(row => row?.pinnedPermanent === true || Number.isSafeInteger(row?.createdAtMsgId) && row.createdAtMsgId <= cutoff);
  if (items.length !== landmarks.items.length) return { ...landmarks, items };
}

function vaultRollbackCreatureCodex(prior, cutoff, { read, creatureEntries, replayCreature }) {
  if (typeof replayCreature !== 'function' || !Array.isArray(creatureEntries) || !creatureEntries.length) return;
  const events = read(vaultCreatureJournalKey);
  const unlocked = replayCreature(vaultRollbackJournal(events, cutoff) ?? [], creatureEntries)?.unlocked ?? {};
  // Tombstone retired card IDs on merge-only hosts, not the legacy `unlocked` container.
  const cards = vaultRecord(prior?.unlocked) && !Object.hasOwn(prior.unlocked, 'msgId') ? prior.unlocked : prior;
  return Object.fromEntries([
    ...Object.keys(cards || {}).filter(id => !Object.hasOwn(unlocked, id)).map(id => [id, null]),
    ...Object.entries(unlocked).map(([id, value]) => [id, {
      msgId: value.msgId,
      ...(typeof value.imageUnmasked === 'boolean' || typeof cards?.[id]?.imageUnmasked === 'boolean'
        ? { imageUnmasked: value.imageUnmasked === true } : {})
    }])
  ]);
}

function vaultRollbackJournal(rows, cutoff) {
  if (Array.isArray(rows)) return rows.filter(row => Number.isSafeInteger(row?.floor) && row.floor <= cutoff);
}

function vaultEmptyBookShopIntent() {
  return { active: false, mode: '', entryId: '', id: '', codexId: '', name: '', requestedAtFloor: -1, consumedAtFloor: null, at: 0 };
}

function normalizeBookShopIntent(raw, options = {}) {
  if (!vaultRecord(raw)) return null;
  const includeConsumed = Boolean(options?.includeConsumed);
  const rawConsumed = raw.consumedAtFloor;
  const consumedAtFloor = (
    rawConsumed !== null && rawConsumed !== undefined && rawConsumed !== '' &&
    Number.isSafeInteger(Number(rawConsumed)) && Number(rawConsumed) >= 0
  ) ? Number(rawConsumed) : null;
  if (raw.active !== true) {
    if (!includeConsumed || consumedAtFloor == null) return null;
  }
  const mode = raw.mode === 'latest' ? 'latest' : (raw.mode === 'pickup' ? 'pickup' : (raw.mode === 'buy' ? 'buy' : ''));
  const entryId = String(raw.entryId ?? raw.id ?? raw.codexId ?? '').trim();
  const id = String(raw.id ?? '').trim();
  const codexId = String(raw.codexId ?? '').trim();
  const name = String(raw.name ?? '').trim();
  if (!mode || (!entryId && !id && !codexId && !name)) return null;
  const requestedAtFloor = Number.isSafeInteger(Number(raw.requestedAtFloor)) ? Number(raw.requestedAtFloor) : -1;
  const at = Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0;
  return {
    active: raw.active === true && consumedAtFloor == null,
    mode,
    entryId: entryId || id || codexId || name,
    id,
    codexId,
    name,
    requestedAtFloor,
    consumedAtFloor,
    at
  };
}

function loadBookShopIntent(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    const vars = typeof h.getVariables === 'function' ? (h.getVariables({ type: 'chat' }) || {}) : (vaultRecord(h) ? h : {});
    return normalizeBookShopIntent(vars[BOOK_SHOP_INTENT_KEY]);
  } catch { return null; }
}

function saveBookShopIntent(host, payload) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const next = normalizeBookShopIntent({ ...payload, active: true, consumedAtFloor: null, at: Number.isFinite(Number(payload?.at)) ? Number(payload.at) : Date.now() });
  if (!next) return null;
  if (typeof h.insertOrAssignVariables === 'function') {
    h.insertOrAssignVariables({ [BOOK_SHOP_INTENT_KEY]: next }, { type: 'chat' });
  }
  return next;
}

function clearBookShopIntent(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const empty = vaultEmptyBookShopIntent();
  if (typeof h.insertOrAssignVariables === 'function') {
    h.insertOrAssignVariables({ [BOOK_SHOP_INTENT_KEY]: empty }, { type: 'chat' });
  }
  return empty;
}

function vaultRollbackBookShopIntent(raw, cutoff) {
  const record = normalizeBookShopIntent(raw, { includeConsumed: true });
  if (!record) return undefined;
  if (Number.isSafeInteger(record.requestedAtFloor) && record.requestedAtFloor > cutoff) {
    return vaultEmptyBookShopIntent();
  }
  if (record.consumedAtFloor != null && record.consumedAtFloor > cutoff) {
    return { ...record, active: true, consumedAtFloor: null };
  }
}

// Built-in manual records are permanent. Only custom_* pages bind manual disclosure to a floor.
// Return nothing when current so offline truncation and explicit rollback share the same boundary.
function vaultRollbackManualCodex(table, cutoff) {
  if (!vaultRecord(table)) return;
  let next;
  for (const [domain, rows] of Object.entries(table)) {
    if (!domain.startsWith('custom_') || !vaultRecord(rows)) continue;
    for (const [id, row] of Object.entries(rows)) {
      if (!Number.isSafeInteger(row?.floor) || row.floor <= cutoff) continue;
      next ??= { ...table };
      if (next[domain] === rows) next[domain] = { ...rows };
      next[domain][id] = null; // Omission would revive the old key on deep-merge hosts.
    }
  }
  return next;
}

for (const [id, journalKey, rollback] of [
  ['weather_history', vaultWeatherHistoryKey, vaultRollbackHistory],
  ['manual_codex', 'astaria_codex_manual_v1', vaultRollbackManualCodex],
  ['weather_codex', vaultWeatherCodexKey, vaultRollbackWeatherCodex],
  ['weather_memo', vaultWeatherMemoKey, vaultRollbackWeatherMemo],
  ['pending_near', PENDING_NEAR_INSPECTIONS_KEY, vaultRollbackPendingNear],
  ['book_shop_intent', BOOK_SHOP_INTENT_KEY, vaultRollbackBookShopIntent],
  ['next_turn_cues', vaultNextTurnCuesKey, vaultRollbackCues],
  ['weather_chase', vaultChasePinsKey, vaultRollbackChasePins],
  ['landmarks', vaultLandmarksKey, vaultRollbackLandmarks],
  ['creature_codex', vaultCreatureCodexKey, vaultRollbackCreatureCodex]
]) registerDomainStorage({ id, journalKey, rollback, storageMode: 'legacy-adapter' }, vaultBuiltinStorageRegistry);

function vaultDropsKeys(previous, next) {
  return vaultRecord(previous) && vaultRecord(next) && Object.keys(previous).some(key =>
    !Object.hasOwn(next, key) || vaultDropsKeys(previous[key], next[key]));
}

const vaultByHostFacade = new WeakMap();

function createChatVarVault(host) {
  if (vaultByHostFacade.has(host)) return vaultByHostFacade.get(host);
  const scope = { type: 'chat' };
  let active = null;
  let chatReadCache = null;
  let chatReadSource = null;
  let chatReadSourceValues = null;
  let chatReadRevision = 0;

  function invalidateChatReadCache() {
    chatReadCache = null;
    chatReadSource = null;
    chatReadSourceValues = null;
    chatReadRevision++;
  }
  function rememberChatRead(raw) {
    chatReadCache = vaultCacheSnapshot(raw);
    chatReadSource = raw;
    chatReadSourceValues = vaultCacheSourceValues(raw);
  }
  function syncChatReadSource() {
    if (!chatReadCache || !chatReadSource || !chatReadSourceValues) return;
    let changed = false;
    const present = new Set(Object.getOwnPropertyNames(chatReadSource));
    for (const key of Object.keys(chatReadCache)) {
      if (!present.has(key)) { delete chatReadCache[key]; changed = true; }
    }
    for (const key of present) {
      let value;
      try { value = chatReadSource[key]; } catch { continue; }
      if (vaultCacheOwnedKey(key)) {
        if (chatReadSourceValues[key] !== value) { chatReadCache[key] = vaultCacheClone(value); changed = true; }
      } else if (chatReadCache[key] !== value) {
        chatReadCache[key] = value; changed = true;
      }
      chatReadSourceValues[key] = value;
    }
    if (changed) chatReadRevision++;
  }
  function cachedChatVariables() {
    if (chatReadCache) {
      syncChatReadSource();
      return vaultCloneChatView(chatReadCache);
    }
    const raw = host.getVariables?.(scope) || {};
    rememberChatRead(raw);
    return vaultCloneChatView(chatReadCache);
  }
  function commit(previous, patch, replaceAll = false) {
    const keys = Object.keys(patch);
    if (!keys.length) return;
    const merge = host.insertOrAssignVariables;
    const replace = host.replaceVariables;
    const useReplace = typeof replace === 'function'
      && (typeof merge !== 'function' || keys.some(key => vaultDropsKeys(previous[key], patch[key])));
    const next = replaceAll ? { ...patch } : useReplace ? { ...previous, ...patch } : vaultMergePatch(previous, patch);
    if (useReplace) {
      replace(next, scope);
    } else if (typeof merge === 'function') {
      merge(patch, scope);
    } else {
      throw new Error('Chat variables are not writable');
    }
    // Do not re-read the host after a successful write: getVariables() may klona
    // a large stat_data tree. The write argument is the authoritative local view.
    if (useReplace || replaceAll) {
      chatReadSource = next;
    } else if (chatReadSource) {
      for (const key of keys) {
        try { chatReadSource[key] = vaultMergeValue(chatReadSource[key], patch[key]); } catch { /* getter-only host field */ }
      }
    } else {
      chatReadSource = next;
    }
    chatReadCache = vaultCacheSnapshot(next);
    chatReadSourceValues = vaultCacheSourceValues(chatReadSource);
    chatReadRevision++;
  }

  const chatHost = new Proxy({}, {
    get(_target, key) {
      if (key === 'afterAstariaChatCommit') return fn => active ? active.afterCommit.push(fn) : fn();
      // Route legacy writers through one arbitration point, including replace-only hosts.
      if (key === 'replaceVariables' && typeof host.replaceVariables === 'function') {
        return (next, options) => {
          if (options?.type !== 'chat') return host.replaceVariables(next, options);
          if (active) {
            active.patch = vaultCacheSnapshot(next || {});
            active.replace = true;
            active.view = null;
          } else commit(cachedChatVariables(), next || {}, true);
        };
      }
      if (key === 'getVariables' && typeof host.getVariables === 'function') {
        return options => {
          if (options?.type !== 'chat') return host.getVariables(options);
          if (!active) return cachedChatVariables();
          if (!active.view) active.view = active.replace ? { ...active.patch } : { ...active.previous, ...active.patch };
          // Callers historically receive an isolated clone and may mutate nested
          // arrays (journals/landmarks) before staging a replacement.
          return vaultCloneChatView(active.view);
        };
      }
      if (key === 'insertOrAssignVariables' && (typeof host.insertOrAssignVariables === 'function' || typeof host.replaceVariables === 'function')) {
        return (patch, options) => {
          if (options?.type !== 'chat') return host.insertOrAssignVariables?.(patch, options);
          if (active) {
            Object.assign(active.patch, vaultCacheSnapshot(patch));
            active.view = null;
          } else commit(cachedChatVariables(), patch);
        };
      }
      if (key === 'clearChatCache') return invalidateChatReadCache;
      return host[key];
    },
    set(_target, key, value) { return Reflect.set(host, key, value); }
  });

  function run(work) {
    if (active) throw new Error('Chat transactions must not be nested');
    const previous = cachedChatVariables();
    const migration = migrateChatVarsOnce(previous);
    const migrationPatch = {};
    for (const key of migration.changedKeys) migrationPatch[key] = migration.vars[key];
    const tx = { previous, patch: migrationPatch, replace: false, view: null, afterCommit: [] };
    let result;
    active = tx;
    try {
      result = work();
      if (typeof result?.then === 'function') throw new Error('Chat transactions must be synchronous');
      commit(tx.previous, tx.patch, tx.replace);
    } finally {
      active = null;
    }
    for (const fn of tx.afterCommit) fn();
    return result;
  }

  function rollbackAfterFloor(cutoff, keysOrOptions, options) {
    if (!active) throw new Error('Floor rollback requires a chat transaction');
    const explicitKeys = Array.isArray(keysOrOptions) ? keysOrOptions : null;
    const opts = (explicitKeys ? options : keysOrOptions ?? options) || {};
    // Older callers pass a list of journal keys; an empty list skips custom
    // journals but always rewinds the independently registered core ledgers.
    const descriptors = listDomainStorageDescriptors(opts.storageRegistry);
    const hooks = new Map(descriptors.map(({ journalKey, rollback }) => [journalKey, rollback]));
    const keys = new Set(explicitKeys ?? [vaultCreatureJournalKey, ...hooks.keys()]);
    for (const key of keys) validateDomainJournalKey(key, key === vaultCreatureJournalKey ? 'creature' : undefined);

    const vars = chatHost.getVariables(scope);
    const patch = {};
    function stage(key, next) {
      if (typeof next?.then === 'function') {
        // A rejected promise must not escape as an unhandled rejection.
        Promise.resolve(next).catch(() => {});
        throw new TypeError(`Storage rollback hook for ${key} must be synchronous`);
      }
      if (next !== undefined) patch[key] = next;
    }
    for (const key of keys) {
      const rollback = hooks.get(key);
      // Some registered journals use custom names not tracked by the chat cache.
      stage(key, rollback ? rollback(vaultCacheClone(vars[key]), cutoff) : vaultRollbackJournal(vars[key], cutoff));
    }
    const context = { creatureEntries: opts.creatureEntries, replayCreature: opts.replayCreature,
      read: key => Object.hasOwn(patch, key) ? patch[key] : vars[key] };
    for (const { journalKey, rollback } of listDomainStorageDescriptors(vaultBuiltinStorageRegistry)) {
      stage(journalKey, rollback(vars[journalKey], cutoff, context));
    }
    chatHost.insertOrAssignVariables(patch, scope);
  }

  const vault = {
    host: chatHost,
    run,
    rollbackAfterFloor,
    invalidate: invalidateChatReadCache,
    getSnapshot: () => chatHost.getVariables({ type: 'chat' }),
    getStagedView: () => active ? chatHost.getVariables({ type: 'chat' }) : cachedChatVariables(),
    getRevision({ refreshSource = false } = {}) {
      // Check tracked top-level replacements without cloning the chat snapshot.
      if (refreshSource && !active) syncChatReadSource();
      return chatReadRevision;
    }
  };
  vaultByHostFacade.set(chatHost, vault);
  return vault;
}

function vaultCacheOwnedKey(key) {
  return key.startsWith('astaria_') || key.startsWith('aw_') || key.startsWith('__astaria');
}
function vaultCacheClone(value) {
  if (Array.isArray(value)) return value.map(vaultCacheClone);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const key of Object.keys(value)) out[key] = vaultCacheClone(value[key]);
  return out;
}
function vaultMergeValue(previous, patch) {
  if (!vaultRecord(previous) || !vaultRecord(patch)) return vaultCacheClone(patch);
  const out = vaultCacheClone(previous);
  for (const key of Object.keys(patch)) out[key] = vaultMergeValue(previous[key], patch[key]);
  return out;
}
function vaultMergePatch(previous, patch) {
  const out = vaultCacheClone(previous || {});
  for (const key of Object.keys(patch || {})) out[key] = vaultMergeValue(previous?.[key], patch[key]);
  return out;
}
function vaultCacheSnapshot(value) {
  const out = {};
  for (const key of Object.getOwnPropertyNames(value || {})) {
    try {
      // Host-owned MVU/stat_data stays by reference; only plugin-owned state is cloned.
      out[key] = vaultCacheOwnedKey(key) ? vaultCacheClone(value[key]) : value[key];
    } catch {
      // A host getter can deliberately fail during an in-flight generation.
      // Do not turn that read failure into a cache/write failure.
    }
  }
  return out;
}
function vaultCacheSourceValues(value) {
  const out = {};
  for (const key of Object.getOwnPropertyNames(value || {})) {
    try { out[key] = value[key]; } catch { /* transient getter failure */ }
  }
  return out;
}
function vaultCloneChatView(value) {
  const out = { ...value };
  for (const key of Object.keys(out)) if (vaultCacheOwnedKey(key)) out[key] = vaultCacheClone(out[key]);
  return out;
}
// Keep existing physical keys intact. UI reads local storage before top storage;
// backend settings historically do the reverse.
function resolveAstariaStorage(host, localFirst = false) {
  if (!localFirst && typeof host?.getAstariaBackendStorage === 'function') return host.getAstariaBackendStorage();
  const local = () => host?.localStorage;
  const top = () => host?.top?.localStorage;
  const candidates = localFirst ? [local, top] : [top, local];
  candidates.push(() => typeof localStorage === 'undefined' ? null : localStorage);
  for (const getStorage of candidates) {
    try {
      const storage = getStorage();
      if (typeof storage?.getItem === 'function' && (!localFirst || typeof storage.setItem === 'function')) return storage;
    } catch (e) { /* A parent window can be cross-origin. */ }
  }
  return null;
}

function createUiLayoutVault(storage) {
  const fallback = new Map();
  return {
    getItem(key) {
      if (fallback.has(key)) return fallback.get(key);
      try { return storage?.getItem(key) ?? null; } catch (e) { return null; }
    },
    setPersistentItem(key,value) {
      try {
        if(typeof storage?.setItem!=='function')return false;
        if (storage.setItem(key, String(value)) === false) return false;
        fallback.delete(key);
        return true;
      } catch { return false; }
    },
    setItem(key, value) {
      const text = String(value);
      try {
        if (typeof storage?.setItem === 'function') {
          if (storage.setItem(key, text) === false) return false;
          fallback.delete(key);
          return true;
        }
      } catch (e) { /* Keep the session preference when persistence is unavailable. */ }
      fallback.set(key, text);
      return false;
    },
    removeItem(key) {
      try {
        if (typeof storage?.removeItem === 'function') {
          storage.removeItem(key);
          fallback.delete(key);
          return true;
        }
      } catch (e) { /* Keep the session deletion. */ }
      fallback.set(key, null);
      return false;
    }
  };
}

const W3_WAKE_QUOTA_SCHEMA = registerStorageSchema('wakeQuota', {
  key: 'aw_wake_quota_v1', version: 1,
  fields: Object.freeze({
    greenLightScanFloors: [4, 1, 10], greenLightScanCharsPerFloor: [3000, 500, 12000],
    greenLightCooldownTurns: [2, 0, 8], greenLightMaxTotal: [4, 1, 10], greenLightTokenBudget: [800, 200, 4000],
    capPlant: [2, 0, 5], capMaterial: [2, 0, 5], capBook: [2, 0, 2], companionMaxPerTurn: [2, 0, 3], capMonsterBlue: [2, 0, 3], capWeatherPheno: [1, 0, 3]
  }),
  defaults: Object.freeze({version:1,revision:0,greenLightScanFloors:4,greenLightScanCharsPerFloor:3000,greenLightCooldownTurns:2,greenLightAllowAliases:true,greenLightMaxTotal:4,greenLightTokenBudget:800,capPlant:2,capMaterial:2,capBook:2,companionMaxPerTurn:2,capMonsterBlue:2,capWeatherPheno:1}),
  aliases: Object.freeze({scanFloors:'greenLightScanFloors',scanCharsPerFloor:'greenLightScanCharsPerFloor',cooldownTurns:'greenLightCooldownTurns',allowAliases:'greenLightAllowAliases',maxTotalItems:'greenLightMaxTotal',tokenBudget:'greenLightTokenBudget'})
});
const W3_WAKE_QUOTA_KEY = W3_WAKE_QUOTA_SCHEMA.key;
const W3_WAKE_QUOTA_FIELDS = W3_WAKE_QUOTA_SCHEMA.fields;
const W3_WAKE_QUOTA_DEFAULT = W3_WAKE_QUOTA_SCHEMA.defaults;
const W3_WAKE_QUOTA_ALIASES = W3_WAKE_QUOTA_SCHEMA.aliases;
let w3WakeWriteQueue = Promise.resolve();
function w3WakeQuotaValid(key, value) {
  if (key === 'greenLightAllowAliases') return typeof value === 'boolean';
  const limits = W3_WAKE_QUOTA_FIELDS[key];
  return Number.isInteger(value) && Boolean(limits)
    && ((key === 'greenLightScanCharsPerFloor' && value === 0) || (value >= limits[1] && value <= limits[2]));
}

function w3WakeQuotaNormalize(raw) {
  const out = { ...W3_WAKE_QUOTA_DEFAULT };
  if (!vaultRecord(raw) || (raw.version != null && raw.version !== 1)) return Object.freeze(out);
  for (const [oldKey, key] of Object.entries(W3_WAKE_QUOTA_ALIASES)) {
    if (w3WakeQuotaValid(key, raw[oldKey])) out[key] = raw[oldKey];
  }
  for (const key of ['plant', 'material', 'book', 'companion', 'monsterBlue', 'weatherPheno']) {
    const field = key === 'companion' ? 'companionMaxPerTurn' : `cap${key[0].toUpperCase()}${key.slice(1)}`;
    const value = raw.perDomainCap?.[key];
    if (w3WakeQuotaValid(field, value)) out[field] = value;
  }
  for (const key of [...Object.keys(W3_WAKE_QUOTA_FIELDS), 'greenLightAllowAliases']) {
    if (w3WakeQuotaValid(key, raw[key])) out[key] = raw[key];
  }
  if (Number.isSafeInteger(raw.revision) && raw.revision >= 0) out.revision = raw.revision;
  return Object.freeze(out);
}

const W3_FREQUENCY_SCHEMA = registerStorageSchema('frequency', {
  key: 'aw_freq_regulator_v1', version: 1,
  // Keep the four mandatory v1 fields: optional fields are backfilled on read, never written on boot.
  fields: Object.freeze(['weatherFreqMult','phenologyFreqMult','creatureFreqMult','floraEchoFreqMult']),
  extraFields: ['bookFreqMult', 'greenLightFreqMult', 'rumorFreqMult'],
  // [default, upper bound]; a cap of zero disables just that random track.
  caps: { weatherMax: [2, 2], phenologyMax: [1, 1], creatureMax: [1, 3], rumorMax: [3, 3],
    plantMax: [1, 1], plantRumorMax: [2, 2], bookMax: [5, 8], bookWildMax: [2, 4] },
  min: 0, max: 2, precision: 1,
  presets: Object.freeze({restrained:.5,balanced:1,rich:1.35,dense:1.8})
});
const W3_FREQUENCY_KEY = W3_FREQUENCY_SCHEMA.key;
const W3_FREQUENCY_FIELDS = [...W3_FREQUENCY_SCHEMA.fields, ...W3_FREQUENCY_SCHEMA.extraFields];
const W3_FREQUENCY_PRESETS = W3_FREQUENCY_SCHEMA.presets;

function vaultFrequencyPreset(preset = 'balanced') {
  return { version: 1, preset, ...Object.fromEntries(W3_FREQUENCY_FIELDS.map(key => [key, W3_FREQUENCY_PRESETS[preset]])),
    ...Object.fromEntries(Object.entries(W3_FREQUENCY_SCHEMA.caps).map(([key, [value]]) => [key, value])) };
}

function vaultFrequencyChange(current, partial) {
  const { presets, caps, min, max, precision } = W3_FREQUENCY_SCHEMA;
  const preset = partial.preset;
  const named = preset !== undefined && preset !== 'custom';
  if (named && !Object.hasOwn(presets, preset)) throw new RangeError('Unknown frequency preset');
  const next = named ? vaultFrequencyPreset(preset) : { ...current };
  // Changing density must not undo independently set quantity limits.
  for (const [key, [, bound]] of Object.entries(caps)) {
    const value = Object.hasOwn(partial, key) ? partial[key] : current[key];
    if (!Number.isInteger(value) || value < 0 || value > bound) throw new RangeError(`Invalid cap: ${key}`);
    next[key] = value;
  }
  for (const key of W3_FREQUENCY_FIELDS) {
    if (!Object.hasOwn(partial, key)) continue;
    const value = partial[key];
    if (!Number.isFinite(value) || value < min || value > max) throw new RangeError(`Invalid frequency: ${key}`);
    if (value === next[key]) continue;
    // Rich is exactly 1.35 even when changing just one track on a rich profile.
    next[key] = value === presets.rich ? value : Math.round(value * 10 ** precision) / 10 ** precision;
    next.preset = 'custom';
  }
  if (preset === 'custom') next.preset = 'custom';
  return next;
}

function createSharedPrefsStore(layout, legacy, {wakeLock, requireWakeLock=false} = {}) {
  const key = '__astaria_weather_prefs__';
  const sharedKey = 'aw_prefs_v1';
  const bool = fallback => value => typeof value === 'boolean' ? value : fallback;
  const pick = choices => value => choices.includes(value) ? value : choices[0];
  const number = (fallback, min, max, zero = false) => value => Number.isFinite(value)
    ? (zero && value <= 0 ? 0 : Math.max(min, Math.min(max, Math.round(value)))) : fallback;
  const normalize = {
    modMapView: bool(true), modTextFloat: bool(true), modMemoBook: bool(false), modMemoAutoCollect: bool(false),
    disabledCustomPages: ids => Object.freeze(Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string' && id.trim()))] : []),
    disabledWorldPacks: ids => Object.freeze(Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string' && id.trim() && id.trim() !== 'world'))] : []),
    codexSkinPref: val => (typeof val === 'string' && /^(?:follow_pack|native_host|preset:[a-z0-9_-]+|pack:[a-z0-9_-]+)$/i.test(val.trim()) ? val.trim() : 'follow_pack'),
    disclosureCardsEnabled: bool(true), disclosureCardsMax: number(2, 1, 6),
    modCodexEntry: bool(true), textFloatFontSize: number(15, 12, 22), iconMode: pick(['svg', 'emoji']),
    codexTheme: pick(['journal', 'parchment', 'archive', 'minimal']), memoWidthPct: number(0, 55, 98, true),
    memoHeightPct: number(0, 40, 94, true)
  };
  const listeners = new Set();
  const wakeQuotaListeners = new Set();
  function readUi() {
    try {
      const saved = JSON.parse(layout.getItem(key) || '{}');
      return vaultRecord(saved) ? saved : {};
    } catch (e) { return {}; }
  }
  function readShared() {
    try {
      const saved = JSON.parse(layout.getItem(sharedKey) || '{}');
      return vaultRecord(saved) ? saved : {};
    } catch { return {}; }
  }
  function get(name) {
    if (name === 'debugInjectionLog') return readShared().debugInjectionLog === true;
    if (Object.hasOwn(legacy, name)) return legacy[name].read();
    const saved = readUi();
    if (name === 'modMemoBook' && String(saved.prefsVer || '') < '1.5.3' && saved.memoExplicit !== true) return false;
    return Object.hasOwn(normalize, name) ? normalize[name](saved[name]) : undefined;
  }
  function patch(partial) {
    const ui = readUi();
    let changed = false;
    for (const [name, value] of Object.entries(partial)) {
      if (name === 'debugInjectionLog') {
        layout.setItem(sharedKey, JSON.stringify({ ...readShared(), debugInjectionLog: value === true }));
      } else if (Object.hasOwn(legacy, name)) legacy[name].write(value);
      else if (Object.hasOwn(normalize, name)) {
        ui[name] = normalize[name](value);
        if (name === 'modMemoBook') ui.memoExplicit = true;
        changed = true;
      }
    }
    if (changed) layout.setItem(key, JSON.stringify(ui));
    refresh();
  }
  function snapshot() {
    return Object.freeze(Object.fromEntries([...new Set([...Object.keys(normalize), ...Object.keys(legacy), 'debugInjectionLog'])].map(name => [name, get(name)])));
  }
  let last = snapshot();
  function refresh() {
    const next = snapshot();
    const changed = Object.keys(next).filter(name => (name === 'disabledCustomPages' || name === 'disabledWorldPacks')
      ? JSON.stringify(next[name]) !== JSON.stringify(last[name]) : next[name] !== last[name]);
    last = next;
    if (changed.length) for (const listener of listeners) listener(next, changed);
  }
  const geoKey='__aw_geo_overlay_local_v1__';
  let triggerFrequency = Object.freeze(vaultFrequencyPreset());
  let wakeQuota;
  try { wakeQuota = w3WakeQuotaNormalize(JSON.parse(layout.getItem(W3_WAKE_QUOTA_KEY) || 'null')); } catch { wakeQuota = W3_WAKE_QUOTA_DEFAULT; }
  function getWakeQuotaConfig() { return w3WakeQuotaNormalize(wakeQuota); }
  function setWakeQuotaConfig(patch={}, opts={}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return Promise.reject(new TypeError('Invalid wake quota patch'));
    const expected = opts.expectedRevision;
    const changes = Object.entries(patch);
    const write = () => {
      let saved;
      try { saved = JSON.parse(layout.getItem(W3_WAKE_QUOTA_KEY)||'null'); } catch { saved=null; }
      if(saved?.version!=null&&saved.version!==1)throw Object.assign(new Error('Unsupported wake quota version'),{code:'WAKE_QUOTA_VERSION'});
      const current = w3WakeQuotaNormalize(saved);
      if (expected !== undefined && expected !== current.revision) { const error = new Error('WAKE_QUOTA_CONFLICT'); error.code='WAKE_QUOTA_CONFLICT'; error.current=current; throw error; }
      const nextRaw = {...current};
      for (const [key, value] of changes) {
        if (!Object.hasOwn(W3_WAKE_QUOTA_FIELDS, key) && key !== 'greenLightAllowAliases') throw new RangeError(`Unknown wake quota key: ${key}`);
        if (!w3WakeQuotaValid(key, value)) throw new RangeError(`Invalid wake quota: ${key}`);
        nextRaw[key] = value;
      }
      const candidate=w3WakeQuotaNormalize(nextRaw);
      if (Object.keys(W3_WAKE_QUOTA_DEFAULT).every(key => candidate[key] === current[key])) return current;
      if (current.revision === Number.MAX_SAFE_INTEGER) throw new RangeError('Wake quota revision exhausted');
      const next=w3WakeQuotaNormalize({...nextRaw,revision:current.revision+1});
      const persist=layout.setPersistentItem||layout.setItem;
      if (persist.call(layout,W3_WAKE_QUOTA_KEY,JSON.stringify(next))!==true) throw new Error('Could not persist wake quota');
      wakeQuota=next; refresh();
      for (const listener of wakeQuotaListeners) { try { listener(next); } catch {} }
      return next;
    };
    if(wakeLock)return Promise.resolve().then(()=>wakeLock(W3_WAKE_QUOTA_KEY,write));
    if(requireWakeLock)return Promise.reject(Object.assign(new Error('WAKE_QUOTA_LOCK_UNAVAILABLE'),{code:'WAKE_QUOTA_LOCK_UNAVAILABLE'}));
    return (w3WakeWriteQueue=w3WakeWriteQueue.catch(()=>undefined).then(write));
  }
  function refreshWakeQuota() {
    let saved;
    try { saved=JSON.parse(layout.getItem(W3_WAKE_QUOTA_KEY)||'null'); } catch { return; }
    if(saved?.version!==1||!Number.isSafeInteger(saved.revision)||saved.revision<=wakeQuota.revision)return;
    wakeQuota=w3WakeQuotaNormalize(saved);
    for(const listener of wakeQuotaListeners){try{listener(wakeQuota);}catch{}}
  }
  function resetWakeQuotaConfig(opts={}) { const patch=Object.fromEntries(Object.keys(W3_WAKE_QUOTA_FIELDS).map(key=>[key,W3_WAKE_QUOTA_DEFAULT[key]])); patch.greenLightAllowAliases=true; return setWakeQuotaConfig(patch,opts); }
  try {
    const saved = JSON.parse(layout.getItem(W3_FREQUENCY_KEY) || 'null');
    if (saved?.version === W3_FREQUENCY_SCHEMA.version && W3_FREQUENCY_SCHEMA.fields.every(key => Object.hasOwn(saved, key))) {
      triggerFrequency = Object.freeze(vaultFrequencyChange(triggerFrequency, saved));
    }
  } catch { /* damaged/missing preferences use the balanced preset */ }
  function setTriggerFrequencyConfig(partial) {
    if (!vaultRecord(partial)) throw new TypeError('Expected a frequency settings object');
    if (partial.version !== undefined && partial.version !== W3_FREQUENCY_SCHEMA.version) throw new RangeError('Unsupported frequency settings version');
    const next = vaultFrequencyChange(triggerFrequency, partial);
    if (JSON.stringify(next) === JSON.stringify(triggerFrequency)) return triggerFrequency;
    if (layout.setItem(W3_FREQUENCY_KEY,JSON.stringify(next)) !== true) throw new Error('Could not persist frequency settings');
    return triggerFrequency = Object.freeze(next);
  }
  return { get, patch, refresh, snapshot,
    getWakeQuotaConfig, setWakeQuotaConfig, resetWakeQuotaConfig, refreshWakeQuota,
    getTriggerFrequencyConfig: () => triggerFrequency,
    setTriggerFrequencyConfig,
    resetTriggerFrequencyConfig: () => setTriggerFrequencyConfig(vaultFrequencyPreset()),
    getLocalGeoPatch() {try{return JSON.parse(layout.getItem(geoKey)||'null');}catch{return null;}},
    setLocalGeoPatch(value) {return (value===null?layout.removeItem(geoKey):layout.setItem(geoKey,JSON.stringify(value)))===true;},
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    subscribeWakeQuota(listener) { if (typeof listener !== 'function') throw new TypeError('Invalid wake quota subscriber'); wakeQuotaListeners.add(listener); return () => wakeQuotaListeners.delete(listener); } };
}

function createJsonPreferences(storage) {
  return {
    read(key, fallback) {
      try { return JSON.parse(storage?.getItem(key) || 'null') ?? fallback; }
      catch { return fallback; }
    },
    write(key, value) {
      try { storage?.setItem(key, JSON.stringify(value)); } catch { /* Session state stays active. */ }
    }
  };
}

// Legacy preference keys and persisted formats stay unchanged.
const STORAGE_REALISM_MODE_KEY = '__astaria_weather_realism_mode__';
const STORAGE_WEATHER_BRACKET_KEY = '__astaria_weather_bracket__';
const STORAGE_CONTINENT_BRIEF_KEY = '__astaria_weather_continent_brief__';
const STORAGE_SUBREGION_BRIEF_KEY = '__astaria_weather_subregion_brief__';
const STORAGE_PURE_CHASSIS_KEY = '__astaria_weather_pure_chassis__';
const STORAGE_BLACKLIST_KEY = '__astaria_weather_blacklist__';
const STORAGE_MUTED_POOL_KEY = '__astaria_weather_muted_pool__';
const STORAGE_POOL_POLICY_KEY = '__astaria_weather_pool_policy__';
const WEATHER_ENABLED_KEY = '__astaria_weather_enabled__';
function getBridgeStorage(host) { return resolveAstariaStorage(host); }
function storageAdapterReadJsonArray(host, key, memoryKey, limit) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {}), st = getBridgeStorage(h);
  try { const raw = st && st.getItem(key), value = raw ? JSON.parse(raw) : null;
    if (Array.isArray(value)) return Array.from(new Set(value.map(item => String(item || '').trim()).filter(Boolean))).slice(0, limit);
  } catch (e) {}
  return Array.isArray(h[memoryKey]) ? h[memoryKey].slice(0, limit) : [];
}
function storageAdapterWriteJson(host, key, memoryKey, value, limit) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const clean = Array.from(new Set((Array.isArray(value) ? value : []).map(item => String(item || '').trim()).filter(Boolean))).slice(0, limit);
  h[memoryKey] = clean;
  try { const st = getBridgeStorage(h); if (st && typeof st.setItem === 'function') st.setItem(key, JSON.stringify(clean)); } catch (e) {}
  return clean;
}
function storageAdapterWeatherBracket(value) {
  const raw = String(value || '').replace(/\s+/g, '');
  // Persisted preferences historically accept exactly two characters.
  return Array.from(raw).length === 2 ? resolveWeatherBracket(raw).raw : DEFAULT_WEATHER_BRACKET;
}
function loadRealismMode(host) { try { return getBridgeStorage(host)?.getItem(STORAGE_REALISM_MODE_KEY) === 'realism' ? 'realism' : 'atmosphere'; } catch (e) { return 'atmosphere'; } }
function saveRealismMode(host, mode) { const next = mode === 'realism' ? 'realism' : 'atmosphere'; try { getBridgeStorage(host)?.setItem(STORAGE_REALISM_MODE_KEY, next); } catch (e) {} return next; }
function loadWeatherBracket(host) { try { return storageAdapterWeatherBracket(getBridgeStorage(host)?.getItem(STORAGE_WEATHER_BRACKET_KEY)); } catch { return DEFAULT_WEATHER_BRACKET; } }
function saveWeatherBracket(host, spec) { const next = storageAdapterWeatherBracket(spec); try { getBridgeStorage(host)?.setItem(STORAGE_WEATHER_BRACKET_KEY, next); } catch {} return next; }
function loadContinentBrief(host) { try { const v = getBridgeStorage(host)?.getItem(STORAGE_CONTINENT_BRIEF_KEY); return v === '1' || v === 'true'; } catch (e) { return false; } }
function saveContinentBrief(host, enabled) { const next = enabled !== false; try { getBridgeStorage(host)?.setItem(STORAGE_CONTINENT_BRIEF_KEY, next ? '1' : '0'); } catch (e) {} return next; }
function loadSubRegionBrief(host) { try { const v = getBridgeStorage(host)?.getItem(STORAGE_SUBREGION_BRIEF_KEY); return v !== '0' && v !== 'false'; } catch (e) { return true; } }
function saveSubRegionBrief(host, enabled) { const next = enabled !== false; try { getBridgeStorage(host)?.setItem(STORAGE_SUBREGION_BRIEF_KEY, next ? '1' : '0'); } catch (e) {} return next; }
function loadPureChassisMode(host) { try { return getBridgeStorage(host)?.getItem(STORAGE_PURE_CHASSIS_KEY) === '1'; } catch (e) { return false; } }
function savePureChassisMode(host, enabled) { const next = enabled === true; try { getBridgeStorage(host)?.setItem(STORAGE_PURE_CHASSIS_KEY, next ? '1' : '0'); } catch (e) {} return next; }
function storageWeatherNames(host, items) { return [...new Set(items.map(key => memoWeatherName(host, key)))]; }
function storageWeatherKeys(host, items) { return Array.isArray(items) ? items.map(name => memoWeatherKey(host, name)) : []; }
function loadBlacklist(host) { return storageWeatherNames(host, storageAdapterReadJsonArray(host, STORAGE_BLACKLIST_KEY, '__awBlacklistMem', 120)); }
function saveBlacklist(host, list) { return storageWeatherNames(host, storageAdapterWriteJson(host, STORAGE_BLACKLIST_KEY, '__awBlacklistMem', storageWeatherKeys(host, list), 120)); }
function toggleBlacklist(host, name) { const clean = String(name || '').trim(), cur = loadBlacklist(host); if (!clean) return { items: cur, blacklisted: false }; const exists = cur.includes(clean); return { items: saveBlacklist(host, exists ? cur.filter(x => x !== clean) : cur.concat(clean)), blacklisted: !exists }; }
function clearBlacklist(host) { return saveBlacklist(host, []); }
function loadMutedPool(host) { return storageWeatherNames(host, storageAdapterReadJsonArray(host, STORAGE_MUTED_POOL_KEY, '__awMutedPoolMem', 200)); }
function saveMutedPool(host, list) { return storageWeatherNames(host, storageAdapterWriteJson(host, STORAGE_MUTED_POOL_KEY, '__awMutedPoolMem', storageWeatherKeys(host, list), 200)); }
function toggleMutedPool(host, name) { const clean = String(name || '').trim(), cur = loadMutedPool(host); if (!clean) return { items: cur, muted: false }; const exists = cur.includes(clean); return { items: saveMutedPool(host, exists ? cur.filter(x => x !== clean) : cur.concat(clean)), muted: !exists }; }
function clearMutedPool(host) { return saveMutedPool(host, []); }
function loadWeatherEnabled(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    const raw = getBridgeStorage(h)?.getItem(WEATHER_ENABLED_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch (e) {}
  return typeof h.__awWeatherEnabledMem === 'boolean' ? h.__awWeatherEnabledMem : true;
}
function saveWeatherEnabled(host, enabled) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const next = enabled !== false;
  h.__awWeatherEnabledMem = next;
  try { getBridgeStorage(h)?.setItem(WEATHER_ENABLED_KEY, next ? 'true' : 'false'); } catch (e) {}
  return next;
}
function loadPoolPolicy(host) { const def = { unlockedMode: 'downweight', hideSeenOnMap: false }; try { const raw = getBridgeStorage(host)?.getItem(STORAGE_POOL_POLICY_KEY), value = raw ? JSON.parse(raw) : null; if (value && typeof value === 'object') return { unlockedMode: ['normal','mute'].includes(value.unlockedMode) ? value.unlockedMode : def.unlockedMode, hideSeenOnMap: Boolean(value.hideSeenOnMap) }; } catch (e) {} const h = host || {}; return h.__awPoolPolicyMem && typeof h.__awPoolPolicyMem === 'object' ? { unlockedMode: ['normal','mute'].includes(h.__awPoolPolicyMem.unlockedMode) ? h.__awPoolPolicyMem.unlockedMode : def.unlockedMode, hideSeenOnMap: Boolean(h.__awPoolPolicyMem.hideSeenOnMap) } : def; }
function savePoolPolicy(host, patch) { const cur = loadPoolPolicy(host), src = patch && typeof patch === 'object' ? patch : {}, next = { unlockedMode: ['downweight','mute','normal'].includes(src.unlockedMode) ? src.unlockedMode : cur.unlockedMode, hideSeenOnMap: typeof src.hideSeenOnMap === 'boolean' ? src.hideSeenOnMap : cur.hideSeenOnMap }; const h = host || {}; h.__awPoolPolicyMem = next; try { getBridgeStorage(h)?.setItem(STORAGE_POOL_POLICY_KEY, JSON.stringify(next)); } catch (e) {} return next; }

module.exports = { vaultRollbackManualCodex, PENDING_NEAR_INSPECTIONS_KEY, BOOK_SHOP_INTENT_KEY, normalizeBookShopIntent, loadBookShopIntent, saveBookShopIntent, clearBookShopIntent, W3_WAKE_QUOTA_KEY, createDomainStorageRegistry, createJsonPreferences, CREATURE_ENABLED_KEY, CREATURE_MODES_KEY, CREATURE_MUTED_KEY, WEATHER_ENABLED_KEY, createChatVarVault, createSharedPrefsStore, createUiLayoutVault, resolveAstariaStorage, getBridgeStorage, validateDomainJournalKey, resolveDomainJournalKey, assertDomainJournalKeyOwner, registerDomainStorage, listDomainStorageDescriptors, domainStorageJournalKeys, getStorageSchema, loadRealismMode, saveRealismMode, loadWeatherBracket, saveWeatherBracket, loadContinentBrief, saveContinentBrief, loadSubRegionBrief, saveSubRegionBrief, loadPureChassisMode, savePureChassisMode, loadWeatherEnabled, saveWeatherEnabled, loadBlacklist, saveBlacklist, toggleBlacklist, clearBlacklist, loadMutedPool, saveMutedPool, toggleMutedPool, clearMutedPool, loadPoolPolicy, savePoolPolicy };