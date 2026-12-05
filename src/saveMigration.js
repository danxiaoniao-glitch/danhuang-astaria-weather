'use strict';

// One-shot normalization for chat-save compatibility. This module only converts
// persisted data; it never reads stat_data and never writes to the host itself.
function saveMigrationFiniteFloor(value, fallback = null) {
  const floor = Number(value);
  return Number.isSafeInteger(floor) ? floor : fallback;
}

function saveMigrationHistory(raw) {
  const rows = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.entries(raw).map(([msgId, value]) => ({ msgId: saveMigrationFiniteFloor(msgId), ...(value && typeof value === 'object' && !Array.isArray(value) ? value : { snapshot: value }) }))
      : [];
  const normalized = rows
    .map((row, index) => {
      if (!row || typeof row !== 'object') return null;
      const msgId = saveMigrationFiniteFloor(row.msgId ?? row.messageId ?? row.id, index);
      const snapshot = row.snapshot ?? row.weather ?? row.state ?? row;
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
  return rows.map(row => {
    if (!row || typeof row !== 'object') return null;
    const floor = saveMigrationFiniteFloor(row.floor ?? row.msgId ?? row.messageId);
    if (floor == null) return null;
    return { ...row, floor, msgId: saveMigrationFiniteFloor(row.msgId ?? row.messageId, floor) };
  }).filter(Boolean);
}

function saveMigrationCreatureScene(row) {
  if (!row || typeof row !== 'object') return row;
  if (row.creatureScene || !row.creaturePicked) return row;
  return { ...row, creatureScene: row.creaturePicked };
}

function saveMigrationFloorLedger(vars) {
  const source = vars && typeof vars === 'object' ? vars : {};
  const migrated = { ...source };
  if (Object.hasOwn(source, 'astaria_weather_history')) {
    migrated.astaria_weather_history = saveMigrationHistory(source.astaria_weather_history).map(saveMigrationCreatureScene);
  }
  if (Object.hasOwn(source, 'astaria_creature_journal')) {
    migrated.astaria_creature_journal = saveMigrationCreatureJournal(source.astaria_creature_journal);
  }
  return migrated;
}

function migrateChatVarsOnce(vars) {
  const source = vars && typeof vars === 'object' ? vars : {};
  const migrated = saveMigrationFloorLedger(source);
  const changed = ['astaria_weather_history', 'astaria_creature_journal'].some(key =>
    Object.hasOwn(source, key) && JSON.stringify(migrated[key]) !== JSON.stringify(source[key]));
  return { vars: migrated, changed };
}

module.exports = { migrateChatVarsOnce, saveMigrationHistory, saveMigrationCreatureJournal, saveMigrationFloorLedger };
