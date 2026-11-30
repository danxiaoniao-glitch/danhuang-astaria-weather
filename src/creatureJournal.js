// Chat-scoped event history, separate from the bounded weather forecast cache. In particular,
// removing a later reset/toggle must restore earlier lights, not just drop future timestamps.
const CREATURE_JOURNAL_KEY = 'astaria_creature_journal';
const { CREATURE_BASE_FRAGMENT_KEYS } = require('./creatures');

function loadCreatureJournal(vars, lastFloor) {
  const saved = vars?.[CREATURE_JOURNAL_KEY];
  // Import pre-fragment cards just once. Legacy cards grant the same initial facts as an encounter.
  const events = Array.isArray(saved) ? saved : Object.entries(vars?.astaria_creature_codex || {})
    .filter(([, card]) => card).map(([id, card]) => ({ op: 'meet', id, floor: Number(card.msgId) || 0 }));
  return events.filter(e => Number.isSafeInteger(e?.floor) && e.floor >= 0 && e.floor <= lastFloor);
}

function replayCreatureJournal(events, entries) {
  const fragmentLights = {}, unlocked = {}, encountered = new Set();
  const index = new Map(entries.map(entry => [entry.codexId, entry]));
  let fragmentMode = 'peek', playerTierOverride = null;
  for (const { op, id, key, floor, value } of events) {
    if (op === 'tier') { playerTierOverride = value; continue; }
    if (op === 'mode') { fragmentMode = value; continue; }
    if (op === 'manualReset' || op === 'reset') {
      for (const [card, lights] of Object.entries(fragmentLights)) {
        if (id && card !== id) continue;
        lights.manual = {};
        if (op === 'reset') lights.encounter = {};
        if (!encountered.has(card)) { delete unlocked[card]; delete fragmentLights[card]; }
      }
      continue;
    }
    const entry = index.get(id);
    if (!entry || !['meet', 'on', 'off'].includes(op)) continue;
    const lights = fragmentLights[id] ||= { manual: {}, encounter: {} };
    if (op === 'meet') {
      if (encountered.has(id)) continue;
      encountered.add(id);
      for (const { key: field } of entry.fragments) {
        if (CREATURE_BASE_FRAGMENT_KEYS.includes(field)) lights.encounter[field] = floor;
      }
    } else if (op === 'off') {
      delete lights.manual[key];
      if (!encountered.has(id) && !Object.keys(lights.manual).length) { delete unlocked[id]; delete fragmentLights[id]; }
      continue;
    } else {
      lights.manual[key] ??= floor;
    }
    unlocked[id] ||= { msgId: floor };
  }
  return { fragmentLights, unlocked, encountered, fragmentMode, playerTierOverride };
}

function creatureLitKeys(lights) {
  return Object.keys({ ...lights?.encounter, ...lights?.manual }).filter(key => key !== '__title__');
}

module.exports = { CREATURE_JOURNAL_KEY, loadCreatureJournal, replayCreatureJournal, creatureLitKeys };
