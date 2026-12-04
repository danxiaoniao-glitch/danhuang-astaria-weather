const CREATURE_ENABLED_KEY = '__astaria_creature_enabled__';
const CREATURE_MODES_KEY = '__astaria_creature_pool_modes__';
const CREATURE_MUTED_KEY = '__astaria_creature_muted__';

// Chat variables are JSON data. Arrays replace whole logs on merge-only hosts.
function vaultRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function vaultDropsKeys(previous, next) {
  return vaultRecord(previous) && vaultRecord(next) && Object.keys(previous).some(key =>
    !Object.hasOwn(next, key) || vaultDropsKeys(previous[key], next[key]));
}

const vaultByHostFacade = new WeakMap();

function createChatVarVault(host) {
  if (vaultByHostFacade.has(host)) return vaultByHostFacade.get(host);
  const scope = { type: 'chat' };
  let active = null;

  function commit(previous, patch) {
    const keys = Object.keys(patch);
    if (!keys.length) return;
    const merge = host.insertOrAssignVariables;
    const replace = host.replaceVariables;
    if (typeof replace === 'function' && (typeof merge !== 'function' || keys.some(key => vaultDropsKeys(previous[key], patch[key])))) {
      replace({ ...previous, ...patch }, scope);
    } else if (typeof merge === 'function') {
      merge(patch, scope);
    } else {
      throw new Error('Chat variables are not writable');
    }
  }

  const chatHost = new Proxy({}, {
    get(_target, key) {
      if (key === 'afterAstariaChatCommit') return fn => active ? active.afterCommit.push(fn) : fn();
      // Route legacy writers through one arbitration point, including replace-only hosts.
      if (key === 'replaceVariables') return undefined;
      if (key === 'getVariables' && typeof host.getVariables === 'function') {
        return options => options?.type === 'chat' && active
          ? vaultClone({ ...active.previous, ...active.patch })
          : host.getVariables(options);
      }
      if (key === 'insertOrAssignVariables' && (typeof host.insertOrAssignVariables === 'function' || typeof host.replaceVariables === 'function')) {
        return (patch, options) => {
          if (options?.type !== 'chat') return host.insertOrAssignVariables?.(patch, options);
          if (active) Object.assign(active.patch, vaultClone(patch));
          else commit(host.getVariables?.(scope) || {}, patch);
        };
      }
      return host[key];
    },
    set(_target, key, value) { return Reflect.set(host, key, value); }
  });

  function run(work) {
    if (active) throw new Error('Chat transactions must not be nested');
    const vars = host.getVariables?.(scope) || {};
    const previous = vaultClone(Object.fromEntries(Object.getOwnPropertyNames(vars).map(key => [key, vars[key]])));
    const tx = { previous, patch: {}, afterCommit: [] };
    let result;
    active = tx;
    try {
      result = work();
      if (typeof result?.then === 'function') throw new Error('Chat transactions must be synchronous');
      commit(tx.previous, tx.patch);
    } finally {
      active = null;
    }
    for (const fn of tx.afterCommit) fn();
    return result;
  }

  function rollbackAfterFloor(cutoff, journalKeys = ['astaria_creature_journal'], options = {}) {
    if(!Array.isArray(journalKeys)){options=journalKeys||{};journalKeys=['astaria_creature_journal'];}
    const {creatureEntries=[],replayCreature}=options;
    if (!active) throw new Error('Floor rollback requires a chat transaction');
    const vars = chatHost.getVariables(scope);
    const raw = vars.astaria_weather_history;
    const history = Array.isArray(raw) ? raw : Object.entries(raw || {}).map(([id, snapshot]) => ({ msgId: Number(id), snapshot }));
    const patch = { astaria_weather_history: history.filter(row => row?.snapshot && row.msgId != null && Number(row.msgId) <= cutoff) };
    for (const key of journalKeys) {
      const rows = vars[key];
      if (Array.isArray(rows)) patch[key] = rows.filter(row => Number.isSafeInteger(row?.floor) && row.floor <= cutoff);
    }
    const pins=vars.astaria_weather_chase_pins;
    if(pins&&Array.isArray(pins.items))patch.astaria_weather_chase_pins={...pins,items:pins.items.filter(item=>Number(item?.activeFromMsgId??0)<=cutoff)};
    const landmarks=vars.astaria_custom_landmarks;
    if(Array.isArray(landmarks?.items)) {
      const items=landmarks.items.filter(l=>l?.pinnedPermanent===true||Number.isSafeInteger(l?.createdAtMsgId)&&l.createdAtMsgId<=cutoff);
      if(items.length!==landmarks.items.length)patch.astaria_custom_landmarks={...landmarks,items};
    }
    if(typeof replayCreature==='function'&&Array.isArray(creatureEntries)&&creatureEntries.length){
      const events=patch.astaria_creature_journal??vars.astaria_creature_journal??[];
      const replayed=replayCreature(events,creatureEntries);
      patch.astaria_creature_codex=Object.fromEntries(Object.entries(replayed?.unlocked||{}).map(([id,value])=>[id,{msgId:value.msgId}]));
    }
    chatHost.insertOrAssignVariables(patch, scope);
  }

  const vault = { host: chatHost, run, rollbackAfterFloor };
  vaultByHostFacade.set(chatHost, vault);
  return vault;
}

function vaultClone(value) {
  // Works in hosts where structuredClone is unavailable, including the bundled VM test host.
  return JSON.parse(JSON.stringify(value));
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
    setItem(key, value) {
      const text = String(value);
      try {
        if (typeof storage?.setItem === 'function') {
          storage.setItem(key, text);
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

const W3_FREQUENCY_KEY = 'aw_freq_regulator_v1';
const W3_FREQUENCY_FIELDS = Object.freeze(['weatherFreqMult','phenologyFreqMult','creatureFreqMult','floraEchoFreqMult']);
const W3_FREQUENCY_PRESETS = Object.freeze({restrained:.5,balanced:1,rich:1.35,dense:1.8});

function vaultFrequencyPreset(preset = 'balanced') {
  return {version:1,preset,...Object.fromEntries(W3_FREQUENCY_FIELDS.map(key=>[key,W3_FREQUENCY_PRESETS[preset]]))};
}

function createSharedPrefsStore(layout, legacy) {
  const key = '__astaria_weather_prefs__';
  const bool = fallback => value => typeof value === 'boolean' ? value : fallback;
  const pick = choices => value => choices.includes(value) ? value : choices[0];
  const number = (fallback, min, max, zero = false) => value => Number.isFinite(value)
    ? (zero && value <= 0 ? 0 : Math.max(min, Math.min(max, Math.round(value)))) : fallback;
  const normalize = {
    modMapView: bool(true), modTextFloat: bool(true), modMemoBook: bool(false), modMemoAutoCollect: bool(false),
    modCodexEntry: bool(true), textFloatFontSize: number(15, 12, 22), iconMode: pick(['svg', 'emoji']),
    codexTheme: pick(['journal', 'parchment', 'archive', 'minimal']), memoWidthPct: number(0, 55, 98, true),
    memoHeightPct: number(0, 40, 94, true)
  };
  const listeners = new Set();
  function readUi() {
    try {
      const saved = JSON.parse(layout.getItem(key) || '{}');
      return vaultRecord(saved) ? saved : {};
    } catch (e) { return {}; }
  }
  function get(name) {
    if (Object.hasOwn(legacy, name)) return legacy[name].read();
    const saved = readUi();
    if (name === 'modMemoBook' && String(saved.prefsVer || '') < '1.5.3' && saved.memoExplicit !== true) return false;
    return Object.hasOwn(normalize, name) ? normalize[name](saved[name]) : undefined;
  }
  function patch(partial) {
    const ui = readUi();
    let changed = false;
    for (const [name, value] of Object.entries(partial)) {
      if (Object.hasOwn(legacy, name)) legacy[name].write(value);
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
    return Object.freeze(Object.fromEntries([...Object.keys(normalize), ...Object.keys(legacy)].map(name => [name, get(name)])));
  }
  let last = snapshot();
  function refresh() {
    const next = snapshot();
    const changed = Object.keys(next).filter(name => next[name] !== last[name]);
    last = next;
    if (changed.length) for (const listener of listeners) listener(next, changed);
  }
  const geoKey='__aw_geo_overlay_local_v1__';
  let triggerFrequency = Object.freeze(vaultFrequencyPreset());
  try {
    const saved = JSON.parse(layout.getItem(W3_FREQUENCY_KEY) || 'null');
    if (saved?.version === 1 && W3_FREQUENCY_FIELDS.every(key=>typeof saved[key] === 'number' && Number.isFinite(saved[key]) && saved[key]>=0 && saved[key]<=2)) {
      triggerFrequency = Object.freeze(Object.hasOwn(W3_FREQUENCY_PRESETS,saved.preset) ? vaultFrequencyPreset(saved.preset) :
        {version:1,preset:'custom',...Object.fromEntries(W3_FREQUENCY_FIELDS.map(key=>[key,saved[key]]))});
    }
  } catch { /* damaged/missing preferences use the balanced preset */ }
  function setTriggerFrequencyConfig(partial) {
    if (!vaultRecord(partial)) throw new TypeError('Expected a frequency settings object');
    if (partial.version !== undefined && partial.version !== 1) throw new RangeError('Unsupported frequency settings version');
    const preset = partial.preset;
    if (preset !== undefined && preset !== 'custom' && !Object.hasOwn(W3_FREQUENCY_PRESETS,preset)) throw new RangeError('Unknown frequency preset');
    const next = preset && preset !== 'custom' ? vaultFrequencyPreset(preset) : {...triggerFrequency};
    for (const key of W3_FREQUENCY_FIELDS) {
      if (!Object.hasOwn(partial,key)) continue;
      const value = partial[key];
      if (!Number.isFinite(value) || value<0 || value>2) throw new RangeError(`Invalid frequency: ${key}`);
      if (preset && preset !== 'custom' && value === next[key]) continue;
      next[key] = Math.round(value*10)/10;
      next.preset = 'custom';
    }
    if (preset === 'custom') next.preset = 'custom';
    if (JSON.stringify(next) === JSON.stringify(triggerFrequency)) return triggerFrequency;
    if (layout.setItem(W3_FREQUENCY_KEY,JSON.stringify(next)) !== true) throw new Error('Could not persist frequency settings');
    return triggerFrequency = Object.freeze(next);
  }
  return { get, patch, refresh, snapshot,
    getTriggerFrequencyConfig: () => triggerFrequency,
    setTriggerFrequencyConfig,
    resetTriggerFrequencyConfig: () => setTriggerFrequencyConfig({preset:'balanced'}),
    getLocalGeoPatch() {try{return JSON.parse(layout.getItem(geoKey)||'null');}catch{return null;}},
    setLocalGeoPatch(value) {return (value===null?layout.removeItem(geoKey):layout.setItem(geoKey,JSON.stringify(value)))===true;},
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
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

module.exports = { createJsonPreferences, CREATURE_ENABLED_KEY, CREATURE_MODES_KEY, CREATURE_MUTED_KEY, createChatVarVault, createSharedPrefsStore, createUiLayoutVault, resolveAstariaStorage };
