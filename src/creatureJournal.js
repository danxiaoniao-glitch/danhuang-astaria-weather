// Chat-scoped event history, separate from the bounded weather forecast cache. In particular,
// removing a later reset/toggle must restore earlier lights, not just drop future timestamps.
const CREATURE_JOURNAL_KEY = 'astaria_creature_journal';
const { CREATURE_BASE_FRAGMENT_KEYS } = require('./creatures');

// Normalize pre-v2.1 spellings at both the read and direct replay boundaries.
function normalizeCreatureJournalOp(op) {
  if (op === 'worldAppear') return 'appear';
  if (op === 'booksInfo') return 'books_info';
  return op;
}

function loadCreatureJournal(vars, lastFloor) {
  const saved = vars?.[CREATURE_JOURNAL_KEY];
  // Import pre-fragment cards just once. Legacy cards grant the same initial facts as an encounter.
  const events = Array.isArray(saved) ? saved : Object.entries(vars?.astaria_creature_codex || {})
    .filter(([, card]) => card).map(([id, card]) => ({ op: 'meet', id, floor: Number(card.msgId) || 0 }));
  return events.filter(e => Number.isSafeInteger(e?.floor) && e.floor >= 0 && e.floor <= lastFloor).map(event => {
    const op = normalizeCreatureJournalOp(event.op);
    return op === event.op ? event : { ...event, op };
  });
}

function replayCreatureJournal(events, entries) {
  const fragmentLights = {}, unlocked = {}, encountered = new Set(), woken = new Set();
  const discovered = id => encountered.has(id) || woken.has(id);
  const index = new Map(entries.map(entry => [entry.codexId, entry]));
  let fragmentMode = 'peek', playerTierOverride = null;
  for (const { op: savedOp, id, key, floor, value } of events) {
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
    const entry = index.get(id);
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
  const index = new Map((entries || []).map(entry => [entry.codexId, entry]));
  const state = {};
  for (const event of (events || []).filter(item => Number(item?.floor) <= cutoff).sort((a, b) => Number(a.floor) - Number(b.floor))) {
    const entry = index.get(event.id); if (!entry) continue;
    const card = state[event.id] ||= { unlockedFloor: null, imageUnmaskedFloor: null, sectionFloors: {}, worldAppearFloors: [] };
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
    if (op === 'reset') delete state[event.id];
  }
  return state;
}
function applyDisclosureTagEvents(events, parsed, floor, entries) {
  const index = new Map((entries || []).map(entry => [entry.codexId, entry]));
  const next = [...(events || [])];
  for (const entry of parsed?.worldAppear || []) if (index.has(entry.codexId)) next.push({ op: 'appear', id: entry.codexId, floor });
  for (const item of parsed?.booksInfo || []) if (index.has(item.entry.codexId)) next.push({ op: 'books_info', id: item.entry.codexId, key: item.key, floor,
    imageUnmasked: item.key === 'appearance' });
  return next;
}
module.exports = { CREATURE_JOURNAL_KEY, loadCreatureJournal, replayCreatureJournal, creatureLitKeys, creatureDisclosureState, applyDisclosureTagEvents };
