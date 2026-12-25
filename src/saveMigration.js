'use strict';

// One-shot normalization for chat-save compatibility. This module only converts
// persisted data; it never reads stat_data and never writes to the host itself.
function saveMigrationFiniteFloor(value, fallback = null) {
  if (value == null || value === '') return fallback;
  const floor = Number(value);
  return Number.isSafeInteger(floor) ? floor : fallback;
}

function saveMigrationSceneKey(snapshot) {
  const view = snapshot?.environment || snapshot;
  const { location, time } = view || {};
  const seed = snapshot?.seed ?? view?.seed;
  if (!location?.regionId || !time?.periodId) return null;
  const day = time.totalDays ?? [time.year, time.month, time.day].join('-');
  return JSON.stringify([seed, location.regionId, location.subRegionId || '', day, time.periodId]);
}

function saveMigrationHistory(raw) {
  if (Array.isArray(raw)) {
    let previous = -Infinity;
    let canonical = true;
    for (const row of raw) {
      if (!row || typeof row !== 'object' || !Object.hasOwn(row, 'snapshot') || !Number.isSafeInteger(row.msgId) || row.msgId <= previous
        || (row.creatureScene === undefined && Array.isArray(row.creaturePicked) && row.creaturePicked.length > 0)) { canonical = false; break; }
      previous = row.msgId;
    }
    if (canonical) return raw;
  }
  const rows = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.entries(raw).map(([msgId, value]) => ({ msgId: saveMigrationFiniteFloor(msgId), ...(value && typeof value === 'object' && !Array.isArray(value) ? value : { snapshot: value }) }))
      : [];
  const normalized = rows
    .map((row, index) => {
      if (!row || typeof row !== 'object') return null;
      const hasFloor = row.msgId != null || row.messageId != null || row.id != null;
      const msgId = saveMigrationFiniteFloor(row.msgId ?? row.messageId ?? row.id, Array.isArray(raw) && !hasFloor ? index : null);
      const snapshot = row.snapshot ?? row.weather ?? row.state ?? row;
      if (!Number.isSafeInteger(msgId)) return null;
      return { ...row, msgId, snapshot };
    })
    .filter(Boolean)
    .sort((a, b) => a.msgId - b.msgId);
  const byFloor = new Map();
  normalized.forEach(row => byFloor.set(row.msgId, row));
  return [...byFloor.values()];
}

function saveMigrationCreatureJournal(raw) {
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
  if (Array.isArray(raw)) {
    let previous = -Infinity;
    let canonical = true;
    for (const row of rows) {
      if (!row || typeof row !== 'object' || !Number.isSafeInteger(row.floor) || row.floor <= previous || !Number.isSafeInteger(row.msgId)) { canonical = false; break; }
      previous = row.floor;
    }
    if (canonical) return raw;
  }
  return rows.map(row => {
    if (!row || typeof row !== 'object') return null;
    const floor = saveMigrationFiniteFloor(row.floor ?? row.msgId ?? row.messageId);
    if (floor == null) return null;
    return { ...row, floor, msgId: saveMigrationFiniteFloor(row.msgId ?? row.messageId, floor) };
  }).filter(Boolean);
}

function saveMigrationCreatureScene(row) {
  if (!row || typeof row !== 'object' || row.creatureScene !== undefined || !Array.isArray(row.creaturePicked) || !row.creaturePicked.length) return row;
  const key = saveMigrationSceneKey(row.snapshot);
  return key ? { ...row, creatureScene: { key, turn: 0, msgId: row.msgId, id: row.creaturePicked[0] } } : row;
}

function saveMigrationFloorLedger(vars) {
  const source = vars && typeof vars === 'object' ? vars : {};
  const migrated = { ...source };
  const changedKeys = [];
  if (Object.hasOwn(source, 'astaria_weather_history')) {
    const rows = saveMigrationHistory(source.astaria_weather_history);
    let value = rows;
    for (let index = 0; index < rows.length; index++) {
      const migratedRow = saveMigrationCreatureScene(rows[index]);
      if (migratedRow !== rows[index]) {
        value = rows.slice();
        value[index] = migratedRow;
        for (let next = index + 1; next < rows.length; next++) value[next] = saveMigrationCreatureScene(rows[next]);
        break;
      }
    }
    if (value !== source.astaria_weather_history) { migrated.astaria_weather_history = value; changedKeys.push('astaria_weather_history'); }
  }
  if (Object.hasOwn(source, 'astaria_creature_journal')) {
    const value = saveMigrationCreatureJournal(source.astaria_creature_journal);
    if (value !== source.astaria_creature_journal) { migrated.astaria_creature_journal = value; changedKeys.push('astaria_creature_journal'); }
  }
  return { vars: migrated, changedKeys };
}

function migrateChatVarsOnce(vars) {
  const source = vars && typeof vars === 'object' ? vars : {};
  const migration = saveMigrationFloorLedger(source);
  return { vars: migration.vars, changedKeys: migration.changedKeys, changed: migration.changedKeys.length > 0 };
}

const { entryLegacyKeys } = require('./entryIdentity');
const saveMigrationCatalogCache = new WeakMap();

// An unqualified old alias may belong to multiple entries. Never migrate it arbitrarily.
function saveMigrationEntryIndex(entries) {
  if (saveMigrationCatalogCache.has(entries)) return saveMigrationCatalogCache.get(entries);
  const keys = new Map();
  const add = (key, id) => keys.set(key, keys.has(key) && keys.get(key) !== id ? null : id);
  for (const entry of entries) {
    if (!entry?.stableId) continue;
    for (const key of entryLegacyKeys(entry)) add(key, entry.code ? entry.stableId : null);
    // Packed legacy IDs may carry the *old* book filename. Resolve the exact title separately.
    const legacy = entry.legacyW3Id || '';
    const pos = legacy.indexOf('[');
    if (pos < 0) continue;
    const pair = saveMigrationSourcePair(legacy.slice(pos));
    if (!pair) continue;
    for (const name of [entry.name, ...(entry.aliases || [])]) {
      const title = pair[1].replace(`[${entry.name}]`, `[${name}]`);
      const id = entry.code ? entry.stableId : null;
      add(legacy.slice(0, pos) + title, id);
      add(title, id);
    }
  }
  for (const entry of entries) if (entry?.code && entry.stableId) keys.set(entry.stableId, entry.stableId);
  if (Object.isFrozen(entries)) saveMigrationCatalogCache.set(entries, keys);
  return keys;
}

function saveMigrationSourcePair(text) {
  try {
    const pair = JSON.parse(text);
    return Array.isArray(pair) && pair.length === 2 && typeof pair[1] === 'string' && pair[1].includes('[DLC]') ? pair : null;
  } catch { return null; }
}

function migrationEntryKey(id, entries) {
  if (!entries?.length || typeof id !== 'string') return id;
  const index = saveMigrationEntryIndex(entries);
  if (index.has(id)) return index.get(id) || id;
  const pos = id.indexOf('[');
  const pair = pos >= 0 && saveMigrationSourcePair(id.slice(pos));
  return (pair && index.get(id.slice(0, pos) + pair[1])) || id;
}

function migrateEntryEvents(events, entries) {
  if (!events?.length || !entries?.length) return events;
  return events.map(event => {
    const entryId = migrationEntryKey(event?.stableId || event?.entryId, entries);
    return entryId && entryId !== event.entryId ? { ...event, entryId } : event;
  });
}

module.exports = { migrateChatVarsOnce, migrateEntryEvents, migrationEntryKey };
