// Chat-scoped event history, separate from the bounded weather forecast cache. In particular,
// removing a later reset/toggle must restore earlier lights, not just drop future timestamps.
const CREATURE_JOURNAL_KEY = 'astaria_creature_journal';
const { CREATURE_BASE_FRAGMENT_KEYS } = require('./creatures');
const { entryLegacyKeys } = require('./entryIdentity');
const { migrateEntryEvents } = require('./saveMigration');

// The catalog is immutable in production. Reuse one index across replay, policy and scene history.
const creatureJournalIndexes = new WeakMap();
function creatureJournalIndex(entries = []) {
  if (creatureJournalIndexes.has(entries)) return creatureJournalIndexes.get(entries);
  const index = new Map();
  for (const entry of entries) {
    for (const key of entryLegacyKeys(entry)) {
      index.set(key, index.has(key) && index.get(key) !== entry ? null : entry);
    }
  }
  for (const entry of entries) {
    if (!entry.name) continue;
    index.set(entry.name, entry);
    index.set(`creature:${entry.name}`, entry);
  }
  for (const entry of entries) if (entry.codexId) index.set(entry.codexId, entry);
  // Old packed W3 keys include the former worldbook filename. Only misses need title recovery.
  const lookup = Object.freeze({ get(id) {
    if (index.has(id) || typeof id !== 'string' || !id.includes('[')) return index.get(id);
    const [resolved] = migrateEntryEvents([{ entryId: id }], entries);
    return index.get(resolved.entryId);
  } });
  if (Object.isFrozen(entries)) creatureJournalIndexes.set(entries, lookup);
  return lookup;
}

// Normalize pre-v2.1 spellings at both the read and direct replay boundaries.
function normalizeCreatureJournalOp(op) {
  if (op === 'worldAppear') return 'appear';
  if (op === 'booksInfo') return 'books_info';
  return op;
}

function normalizeCreatureJournalEvents(events, entries) {
  const index = entries?.length && events.length ? creatureJournalIndex(entries) : null;
  return events.map(event => {
    const op = normalizeCreatureJournalOp(event.op);
    const id = index?.get(event.id)?.codexId || event.id;
    return op === event.op && id === event.id ? event : { ...event, op, ...(id && { id }) };
  });
}

function loadCreatureJournal(vars, lastFloor = Infinity, entries) {
  const saved = vars?.[CREATURE_JOURNAL_KEY];
  // Import pre-fragment cards just once. Legacy cards grant the same initial facts as an encounter.
  const events = Array.isArray(saved) ? saved : Object.entries(vars?.astaria_creature_codex || {})
    .filter(([, card]) => card).map(([id, card]) => ({ op: 'meet', id, floor: Number(card.msgId) || 0 }));
  return normalizeCreatureJournalEvents(events.filter(e => Number.isSafeInteger(e?.floor) && e.floor >= 0 && e.floor <= lastFloor), entries);
}

function replayCreatureJournal(events, entries) {
  const fragmentLights = {}, unlocked = {}, encountered = new Set(), woken = new Set();
  const discovered = id => encountered.has(id) || woken.has(id);
  const index = creatureJournalIndex(entries);
  let fragmentMode = 'peek', playerTierOverride = null;
  for (const { op: savedOp, id: savedId, key, floor, value } of events) {
    const entry = index.get(savedId);
    const id = entry?.codexId || savedId;
    const op = normalizeCreatureJournalOp(savedOp);
    if (op === 'tier') { playerTierOverride = value; continue; }
    if (op === 'mode') { fragmentMode = value; continue; }
    if (op === 'manualReset' || op === 'reset') {
      for (const [card, lights] of Object.entries(fragmentLights)) {
        if (id && card !== id) continue;
        lights.manual = {};
        if (op === 'reset') lights.encounter = {};
        if (!discovered(card)) { delete unlocked[card]; delete fragmentLights[card]; }
      }
      continue;
    }
    if (!entry || !['wake', 'near', 'meet', 'acquire', 'books_info', 'on', 'off'].includes(op)) continue;
    if (op === 'books_info' && !entry.fragments.some(fragment => fragment.key === key)) continue;
    const lights = fragmentLights[id] ||= { manual: {}, encounter: {} };
    if (op === 'near' || op === 'meet') {
      if (op === 'meet' && encountered.has(id)) continue;
      encountered.add(id);
      for (const { key: field } of entry.fragments) {
        if (CREATURE_BASE_FRAGMENT_KEYS.includes(field)) lights.encounter[field] ??= floor;
      }
    } else if (op === 'acquire') {
      woken.add(id);
      if (!Array.isArray(entry.fragments) || !entry.fragments.length || entry.fragments.some(fragment => fragment.key === 'appearance')) {
        lights.encounter.appearance ??= floor;
      }
    } else if (op === 'wake') {
      woken.add(id);
    } else if (op === 'books_info') {
      woken.add(id);
      lights.encounter[key] ??= floor;
    } else if (op === 'off') {
      delete lights.manual[key];
      if (!discovered(id) && !Object.keys(lights.manual).length) { delete unlocked[id]; delete fragmentLights[id]; }
      else if (key === 'appearance' && unlocked[id] && !encountered.has(id) && !lights.encounter.appearance) unlocked[id].imageUnmasked = false;
      continue;
    } else {
      lights.manual[key] ??= floor;
    }
    const card = unlocked[id] ||= { msgId: floor, imageUnmasked: false };
    if (op === 'near' || op === 'meet' || op === 'acquire' || ((op === 'books_info' || op === 'on') && key === 'appearance')) card.imageUnmasked = true;
  }
  return { fragmentLights, unlocked, encountered, woken: [...woken], fragmentMode, playerTierOverride };
}

function creatureLitKeys(lights) {
  return Object.keys({ ...lights?.encounter, ...lights?.manual }).filter(key => key !== '__title__');
}

function creatureDisclosureState(events, entries, cutoff = Infinity) {
  const index = creatureJournalIndex(entries || []);
  const state = {};
  for (const event of (events || []).filter(item => Number(item?.floor) <= cutoff).sort((a, b) => Number(a.floor) - Number(b.floor))) {
    const entry = index.get(event.id); if (!entry) continue;
    const card = state[entry.codexId] ||= { unlockedFloor: null, imageUnmaskedFloor: null, sectionFloors: {}, worldAppearFloors: [] };
    const floor = Number(event.floor);
    const op = normalizeCreatureJournalOp(event.op);
    if (op === 'appear') card.worldAppearFloors.push(floor);
    if (['wake', 'near', 'meet', 'acquire'].includes(op)) card.unlockedFloor ??= floor;
    if (op === 'acquire') {
      card.imageUnmaskedFloor ??= floor;
      if (!Array.isArray(entry.fragments) || !entry.fragments.length || entry.fragments.some(fragment => fragment.key === 'appearance')) {
        card.sectionFloors.appearance ??= floor;
      }
    }
    if (op === 'near' || op === 'meet') {
      card.imageUnmaskedFloor ??= floor;
      for (const fragment of entry.fragments || []) {
        if (CREATURE_BASE_FRAGMENT_KEYS.includes(fragment.key)) card.sectionFloors[fragment.key] ??= floor;
      }
    }
    if (op === 'books_info' || op === 'on') {
      card.unlockedFloor ??= floor;
      if (event.key) card.sectionFloors[event.key] ??= floor;
      if (event.key === 'appearance') card.imageUnmaskedFloor ??= floor;
    }
    if (op === 'imageUnmask') card.imageUnmaskedFloor ??= floor;
    if (op === 'reset') delete state[entry.codexId];
  }
  return state;
}
function applyDisclosureTagEvents(events, parsed, floor, entries) {
  const index = creatureJournalIndex(entries || []);
  const next = normalizeCreatureJournalEvents(events || [], entries);
  for (const entry of parsed?.worldAppear || []) {
    const id = index.get(entry.codexId)?.codexId;
    if (id) next.push({ op: 'appear', id, floor });
  }
  for (const item of parsed?.booksInfo || []) {
    const id = index.get(item.entry.codexId)?.codexId;
    if (id) next.push({ op: 'books_info', id, key: item.key, floor, imageUnmasked: item.key === 'appearance' });
  }
  return next;
}
module.exports = { CREATURE_JOURNAL_KEY, creatureJournalIndex, normalizeCreatureJournalEvents, loadCreatureJournal, replayCreatureJournal, creatureLitKeys, creatureDisclosureState, applyDisclosureTagEvents };
