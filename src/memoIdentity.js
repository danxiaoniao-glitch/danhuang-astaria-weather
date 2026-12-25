// Identity at the diary boundary. Bind a live catalog reader, not a global catalog:
// runtimes can coexist and a rescan can rename entries without changing chat vars.
const { entryLegacyKeys } = require('./entryIdentity');
const { migrateEntryEvents } = require('./saveMigration');

const memoIdentityHosts = new WeakMap();
const memoIdentityEmpty = Object.freeze([]);

function memoBindCatalogs(host, read) {
  memoIdentityHosts.set(host, { read });
}

function memoIdentityIndex(entries) {
  const keys = new Map();
  const add = (key, entry) => keys.set(key, keys.has(key) && keys.get(key) !== entry ? null : entry);
  for (const entry of entries) {
    if (!entry?.name) continue;
    for (const key of entryLegacyKeys(entry)) add(key, entry);
  }
  // A current name beats an alias; neither can shadow a stable ID.
  for (const entry of entries) if (entry?.name) keys.set(entry.name, entry);
  for (const entry of entries) if (entry?.code && entry.stableId) keys.set(entry.stableId, entry);
  return value => {
    if (keys.has(value)) return keys.get(value);
    if (typeof value !== 'string' || !value.includes('[')) return null;
    const [event] = migrateEntryEvents([{ entryId: value }], entries);
    return keys.get(event.entryId);
  };
}

function memoIdentityFor(host, opts) {
  const state = memoIdentityHosts.get(host) || {};
  const source = state.read?.() || opts || {};
  const weather = source.loreCatalog ?? (state.read ? null : state.weather);
  const phenology = source.phenologyEntries ?? source.phenologyCatalog?.all ?? (state.read ? memoIdentityEmpty : state.phenology || memoIdentityEmpty);
  if (state.index && weather === state.weather && phenology === state.phenology) return state.index;
  const weatherRows = weather?.all || weather?.enabled || Object.values(weather?.byName || {});
  const rows = Object.freeze([...weatherRows, ...phenology]);
  const lookup = memoIdentityIndex(rows);
  const scopes = { weather: memoIdentityIndex(weatherRows), phenology: memoIdentityIndex(phenology) };
  const entry = (value, domain) => (scopes[domain] || lookup)(value);
  const key = (value, domain) => {
    const item = entry(value, domain);
    return item?.code && item.stableId || value;
  };
  const name = (value, domain) => {
    const item = entry(value, domain);
    return item?.code && item.stableId ? item.name : value;
  };
  const index = { entry, key, name };
  if (host && (state.read || weather || phenology.length)) memoIdentityHosts.set(host, { read: state.read, weather, phenology, index });
  return index;
}

function memoWeatherName(host, value) { return memoIdentityFor(host).name(value, 'weather'); }
function memoWeatherKey(host, value) { return memoIdentityFor(host).key(value, 'weather'); }

function memoIdentityMergeUnlock(a, b) {
  const merged = { ...a, ...b };
  const story = row => row.sources ? row.sources.story : !row.syncedFromMemo;
  merged.sources = { story: Boolean(story(a) || story(b)),
    memo: Boolean(a.sources?.memo || a.syncedFromMemo || b.sources?.memo || b.syncedFromMemo),
    manual: Boolean(a.sources?.manual || b.sources?.manual) };
  if (Array.isArray(a.storyFloors) || Array.isArray(b.storyFloors)) {
    merged.storyFloors = [...new Set([...(a.storyFloors || []), ...(b.storyFloors || [])])];
    const history = [...(a.storyHistory || []), ...(b.storyHistory || [])].filter(row => Number.isSafeInteger(row?.floor));
    merged.storyHistory = [...new Map(history.map(row => [row.floor, row])).values()];
  }
  return merged;
}

// Fold duplicate name / W3 / ID rows before applying the floor cutoff. A revoked
// canonical record must win over any stale live alias left by a merge-only host.
function memoIdentityReadUnlocks(source, index, maxFloor) {
  const rows = new Map();
  for (const [old, item] of Object.entries(source)) {
    if (!item || typeof item !== 'object' || item.revoked) continue;
    const key = index.key(old);
    if (key !== old && Object.hasOwn(source, key) && (!source[key] || source[key].revoked)) continue;
    const prior = rows.get(key);
    rows.set(key, prior ? memoIdentityMergeUnlock(prior, item) : item);
  }
  const unlocked = {};
  for (const [key, item] of rows) {
    const valid = floor => Number.isSafeInteger(floor) && (maxFloor == null || floor <= maxFloor);
    const floors = Array.isArray(item.storyFloors) ? item.storyFloors.filter(valid).sort((a, b) => a - b) : null;
    const story = floors ? floors.length > 0 : item.sources ? Boolean(item.sources.story) : !item.syncedFromMemo;
    const memo = Boolean(item.sources?.memo || item.syncedFromMemo);
    const manual = Boolean(item.sources?.manual);
    if (!story && !memo && !manual) continue;
    const history = Array.isArray(item.storyHistory) ? item.storyHistory.filter(row => valid(row?.floor)).sort((a, b) => a.floor - b.floor) : null;
    const first = history?.[0];
    const name = index.entry(key)?.code ? index.name(key) : (item.stableId === key && item.name) || key;
    unlocked[name] = { ...item, ...(key !== name ? { name, stableId: key } : {}),
      ...(floors ? { storyFloors: floors, count: floors.length } : {}), ...(history ? { storyHistory: history } : {}),
      ...(first ? { firstAt: first.firstAt || item.firstAt || '', region: first.region || item.region || '' } : {}),
      sources: { story, memo, manual } };
  }
  return unlocked;
}

// A second staged write replaces the first patch, so carry its tombstones too.
function memoIdentityTombstones(previous, next) {
  for (const old of Object.keys(previous || {})) if (!Object.hasOwn(next, old)) next[old] = null;
  return next;
}

function memoIdentityWriteUnlocks(host, unlocked) {
  const index = memoIdentityFor(host);
  const previous = host.getVariables?.({ type: 'chat' })?.astaria_weather_codex;
  const next = {};
  for (const [name, item] of Object.entries(unlocked)) {
    const key = item?.stableId || index.key(name);
    next[key] = item && key !== name ? { ...item, stableId: key, name, revoked: false } : item;
  }
  for (const [key, row] of Object.entries(previous?.unlocked || {})) {
    if (row?.revoked && !Object.hasOwn(next, key)) next[key] = row;
  }
  memoIdentityTombstones(previous?.unlocked, next);
  host.insertOrAssignVariables({ astaria_weather_codex: { ...previous, unlocked: next } }, { type: 'chat' });
}

function memoIdentityMergePages(a, b) {
  const [other, recent] = (a.updatedAt || 0) > (b.updatedAt || 0) ? [b, a] : [a, b];
  const note = [...new Set([recent.note, other.note].filter(Boolean))].join('\n─── 跨存档记忆 ───\n');
  const origins = [a.originFloor, b.originFloor].filter(Number.isSafeInteger);
  return { ...other, ...recent, note, pinned: Boolean(a.pinned || b.pinned),
    ...(origins.length ? { originFloor: Math.min(...origins) } : {}) };
}

// Page suffixes are diary-local instances, not part of the business ID. Keep
// human names in metadata for exports and saves opened without their worldbook.
function memoIdentityBook(host, book, writing = false, previous) {
  const index = memoIdentityFor(host);
  const entries = {}, torn = {};
  const pageKeys = new Map();
  const page = (value, row) => {
    if (!value) return value;
    const suffix = /(?: · 拾页\d+|（新途）)$/.exec(value)?.[0] || '';
    const base = suffix ? value.slice(0, -suffix.length) : value;
    const id = row?.stableId || index.key(base);
    const name = index.entry(id)?.code ? index.name(id) : (row?.stableId && (row.baseName || row.name)) || base;
    return (writing ? id : name) + suffix;
  };
  for (const [old, row] of Object.entries(book.entries || {})) {
    if (!row || row.revoked || row._torn) continue;
    const key = page(old, row);
    const canonical = index.key(old);
    if (!writing && old !== canonical && Object.hasOwn(book.entries, canonical)) {
      const current = book.entries[canonical];
      if (!current || current.revoked || current._torn) continue;
    }
    pageKeys.set(old, key);
    const name = writing ? old : key;
    const baseName = row.baseName ? index.name(row.baseName) : '';
    const stableId = row.stableId || index.key(baseName || name);
    const mappedBase = baseName && index.entry(stableId)?.code ? index.name(stableId) : baseName;
    const item = { ...row, name, baseName: mappedBase, ...(stableId !== (baseName || name) ? { stableId } : {}) };
    entries[key] = Object.hasOwn(entries, key) ? memoIdentityMergePages(entries[key], item) : item;
  }
  const translate = token => pageKeys.get(token) || page(token);
  const dedup = value => String(value || '').replace(/[^|]+$/, token => translate(token));
  for (const [key, value] of Object.entries(book.torn || {})) {
    if (value && (writing || !Object.hasOwn(book.torn, index.key(key)) || book.torn[index.key(key)])) torn[translate(key)] = true;
  }
  const order = [...new Set((Array.isArray(book.order) ? book.order : Object.keys(book.entries || {})).map(translate).filter(key => entries[key]))];
  const inbox = (Array.isArray(book.inbox) ? book.inbox : []).filter(Boolean).map(row => {
    const id = row.stableId || index.key(row.baseName || row.name);
    const name = index.entry(id)?.code ? index.name(id) : row.name;
    return { ...row, name, baseName: name, ...(id !== name ? { stableId: id } : {}), dedupKey: dedup(row.dedupKey) };
  });
  const stickers = (Array.isArray(book.stickers) ? book.stickers : []).map(row => !row || ['desk', 'jacket'].includes(row.target) ? row : { ...row, target: translate(row.target) });
  const seenInboxKeys = [...new Set((Array.isArray(book.seenInboxKeys) ? book.seenInboxKeys : []).map(dedup))];
  if (writing && previous) {
    memoIdentityTombstones(previous.entries, entries);
    memoIdentityTombstones(previous.torn, torn);
  }
  return { ...book, entries, order, inbox, stickers, torn, seenInboxKeys };
}

module.exports = { memoBindCatalogs, memoIdentityFor, memoWeatherName, memoWeatherKey,
  memoIdentityReadUnlocks, memoIdentityWriteUnlocks, memoIdentityBook };
