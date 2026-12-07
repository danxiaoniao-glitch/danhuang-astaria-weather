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

function creatureDisclosureState(events, entries, cutoff = Infinity) {
  const index = new Map((entries || []).map(entry => [entry.codexId, entry]));
  const state = {};
  for (const event of (events || []).filter(item => Number(item?.floor) <= cutoff).sort((a, b) => Number(a.floor) - Number(b.floor))) {
    const entry = index.get(event.id); if (!entry) continue;
    const card = state[event.id] ||= { unlockedFloor: null, imageUnmaskedFloor: null, sectionFloors: {}, worldAppearFloors: [] };
    const floor = Number(event.floor);
    if (event.op === 'worldAppear') card.worldAppearFloors.push(floor);
    if (event.op === 'near' || event.op === 'meet') card.unlockedFloor ??= floor;
    if (event.op === 'booksInfo' || event.op === 'on') {
      card.unlockedFloor ??= floor;
      if (event.key) card.sectionFloors[event.key] ??= floor;
      if (event.imageUnmasked) card.imageUnmaskedFloor ??= floor;
    }
    if (event.op === 'imageUnmask') card.imageUnmaskedFloor ??= floor;
    if (event.op === 'reset') delete state[event.id];
  }
  return state;
}
function applyDisclosureTagEvents(events, parsed, floor, entries) {
  const index = new Map((entries || []).map(entry => [entry.codexId, entry]));
  const next = [...(events || [])];
  for (const entry of parsed?.worldAppear || []) if (index.has(entry.codexId)) next.push({ op: 'worldAppear', id: entry.codexId, floor });
  for (const item of parsed?.booksInfo || []) if (index.has(item.entry.codexId)) next.push({ op: 'booksInfo', id: item.entry.codexId, key: item.key, floor,
    imageUnmasked: /外观|外形|景象/.test(item.title) });
  return next;
}
module.exports = { CREATURE_JOURNAL_KEY, loadCreatureJournal, replayCreatureJournal, creatureLitKeys, creatureDisclosureState, applyDisclosureTagEvents };
