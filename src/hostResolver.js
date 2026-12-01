const { VAR_MAGE_BIAS } = require('./bridge');

const SEED_KEY = 'astaria_weather_seed';
const ETERNAL_MODE_KEY = 'astaria_weather_eternal_mode';

const HOST_API_FUNCTIONS = new Set([
  'getVariables', 'insertOrAssignVariables', 'replaceVariables', 'getMessageVar', 'getWorldbook',
  'getCharWorldbookNames', 'getChatWorldbookName', 'getGlobalWorldbookNames',
  'createOrReplaceWorldbook', 'rebindGlobalWorldbooks', 'getChatMessages', 'getLastMessageId', 'eventOn'
]);
const HOST_API_OBJECTS = new Set(['tavern_events', 'SillyTavern', 'TavernHelper']);

function readHostProp(owner, key) {
  try { return owner?.[key]; } catch (e) { return undefined; }
}

function getHostTop(rawHost) {
  const localWindow = typeof window === 'undefined' ? rawHost : window;
  const top = readHostProp(rawHost, 'top') || readHostProp(localWindow, 'top') || localWindow;
  if (top && top !== rawHost) {
    try {
      // Reading WindowProxy.top can succeed even when accessing the parent is forbidden.
      void top.document;
      return top;
    } catch (e) { /* Keep lifecycle state on the accessible host. */ }
  }
  return rawHost;
}

function logTextFloatDebug(stage, details) {
  try { console.log('[AstariaWeather][TF-DBG]', stage, details); } catch (e) { /* Diagnostics only. */ }
}

function createResolvedHost(rawHost, topWin = getHostTop(rawHost)) {
  function resolveApi(key) {
    const isFunction = HOST_API_FUNCTIONS.has(key);
    const scopes = topWin === rawHost ? [[rawHost, 'rawHost']] : [[rawHost, 'rawHost'], [topWin, 'top']];
    for (const [scope, source] of scopes) {
      const direct = readHostProp(scope, key);
      if (isFunction ? typeof direct === 'function' : direct != null) {
        return { value: direct, owner: scope, source };
      }
      const helper = readHostProp(scope, 'TavernHelper');
      const nested = readHostProp(helper, key);
      if (isFunction ? typeof nested === 'function' : nested != null) {
        return { value: nested, owner: helper, source: `${source}.TavernHelper` };
      }
    }
    return { source: 'missing' };
  }

  const apiHost = new Proxy({}, {
    get(_target, key) {
      if (HOST_API_FUNCTIONS.has(key) || HOST_API_OBJECTS.has(key)) {
        const { value, owner } = resolveApi(key);
        return HOST_API_FUNCTIONS.has(key) && typeof value === 'function' ? value.bind(owner) : value;
      }
      if (key === 'top') return topWin;
      const value = readHostProp(rawHost, key);
      if (value !== undefined || rawHost === topWin || (typeof key === 'string' && key.startsWith('__aw'))) {
        return typeof value === 'function' ? value.bind(rawHost) : value;
      }
      const fallback = readHostProp(topWin, key);
      return typeof fallback === 'function' ? fallback.bind(topWin) : fallback;
    },
    set(_target, key, value) {
      return Reflect.set(rawHost, key, value);
    }
  });
  return {
    apiHost,
    getApiSources: () => Object.fromEntries(
      [...HOST_API_FUNCTIONS, ...HOST_API_OBJECTS].map(key => [key, resolveApi(key).source])
    )
  };
}

function createHostReaders(h) {
  function getLatestMessageId() {
    try {
      if (typeof h.getLastMessageId === 'function') {
        const id = h.getLastMessageId();
        if (id != null && isFinite(Number(id))) return Number(id);
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof h.SillyTavern !== 'undefined' && Array.isArray(h.SillyTavern.chat) && h.SillyTavern.chat.length) {
        return h.SillyTavern.chat.length - 1;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function readStatData(msgId) {
    const idsToTry = msgId != null ? [msgId] : ['latest', -1, -2];
    for (const mid of idsToTry) {
      try {
        if (typeof h.getVariables === 'function') {
          const mv = h.getVariables({ type: 'message', message_id: mid }) || {};
          const root = mv.stat_data ? mv : (mv.variables || mv);
          if (root && root.stat_data) return root.stat_data;
        }
      } catch (e) { /* ignore */ }
    }
    try {
      if (typeof h.getMessageVar === 'function') {
        const sd = h.getMessageVar('stat_data');
        if (sd && typeof sd === 'object') return sd;
      }
    } catch (e) { /* ignore */ }
    return {};
  }

  function getOrCreateSeed() {
    try {
      if (typeof h.getVariables === 'function') {
        const cv = h.getVariables({ type: 'chat' }) || {};
        if (cv[SEED_KEY]) return String(cv[SEED_KEY]);
        const fresh = 'ast-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        if (typeof h.insertOrAssignVariables === 'function') {
          h.insertOrAssignVariables({ [SEED_KEY]: fresh }, { type: 'chat' });
        }
        return fresh;
      }
    } catch (e) { /* ignore */ }
    return 'astaria-default';
  }

  function getEternalOverride() {
    try {
      if (typeof h.getVariables === 'function') {
        const cv = h.getVariables({ type: 'chat' }) || {};
        const v = cv[ETERNAL_MODE_KEY];
        if (v === 'on' || v === 'off' || v === 'auto') return v;
      }
    } catch (e) { /* ignore */ }
    return 'auto';
  }

  function setEternalOverride(mode) {
    const next = (mode === 'on' || mode === 'off') ? mode : 'auto';
    try {
      if (typeof h.insertOrAssignVariables === 'function') {
        h.insertOrAssignVariables({ [ETERNAL_MODE_KEY]: next }, { type: 'chat' });
      }
    } catch (e) { /* ignore */ }
    return next;
  }

  function getMageBias() {
    try {
      if (typeof h.getVariables === 'function') {
        const cv = h.getVariables({ type: 'chat' }) || {};
        const b = cv[VAR_MAGE_BIAS];
        if (b && typeof b === 'object') {
          return {
            temp: Math.max(-35, Math.min(35, Number(b.temp) || 0)),
            moist: Math.max(-35, Math.min(35, Number(b.moist) || 0)),
            magic: Math.max(-35, Math.min(35, Number(b.magic) || 0))
          };
        }
      }
    } catch (e) { /* ignore */ }
    return { temp: 0, moist: 0, magic: 0 };
  }

  function setMageBias(nextBias) {
    const clean = {
      temp: Math.max(-35, Math.min(35, Math.round(Number(nextBias && nextBias.temp) || 0))),
      moist: Math.max(-35, Math.min(35, Math.round(Number(nextBias && nextBias.moist) || 0))),
      magic: Math.max(-35, Math.min(35, Math.round(Number(nextBias && nextBias.magic) || 0)))
    };
    try {
      if (typeof h.insertOrAssignVariables === 'function') {
        h.insertOrAssignVariables({ [VAR_MAGE_BIAS]: clean }, { type: 'chat' });
      }
    } catch (e) { /* ignore */ }
    return clean;
  }

  function readChatSlice(msgId) {
    try {
      if (typeof h.getChatMessages === 'function') {
        const range = msgId != null ? `0-${Math.max(0, Number(msgId))}` : -8;
        const list = h.getChatMessages(range);
        if (Array.isArray(list)) return list;
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof h.SillyTavern !== 'undefined' && Array.isArray(h.SillyTavern.chat)) {
        return msgId != null ? h.SillyTavern.chat.slice(0, Number(msgId) + 1) : h.SillyTavern.chat;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function readRecentUserMessages(msgId, limit) {
    const maxUsers = limit || 2;
    const out = [];
    const chat = readChatSlice(msgId);
    if (!Array.isArray(chat)) return out;

    for (let i = chat.length - 1; i >= 0 && out.length < maxUsers; i--) {
      const m = chat[i];
      if (!m) continue;
      const isUser = m.is_user === true || m.role === 'user';
      if (!isUser) continue;
      const txt = String(m.message != null ? m.message : (m.mes != null ? m.mes : '')).trim();
      if (!txt || /^(?:\/ooc|[（(]\s*ooc)/i.test(txt)) continue;
      out.push(txt.slice(0, 900));
    }
    return out;
  }

  function readRecentAssistantMessages(msgId, limit) {
    const maxAi = limit || 2;
    const out = [];
    const chat = readChatSlice(msgId);
    if (!Array.isArray(chat)) return out;

    for (let i = chat.length - 1; i >= 0 && out.length < maxAi; i--) {
      const m = chat[i];
      if (!m) continue;
      const isUser = m.is_user === true || m.role === 'user';
      if (isUser || m.role === 'system') continue;
      const txt = String(m.message != null ? m.message : (m.mes != null ? m.mes : '')).trim();
      if (!txt) continue;
      out.push(txt.slice(0, 6000));
    }
    return out;
  }

  function hasPlayerStartedStory(msgId) {
    try {
      const chat = h.SillyTavern && Array.isArray(h.SillyTavern.chat) ? h.SillyTavern.chat : null;
      if (chat && chat.length > 0) {
        const hasUser = chat.some(m => m && (m.is_user === true || m.role === 'user'));
        if (!hasUser && (msgId === 0 || chat.length <= 1)) return false;
      }
    } catch (e) { /* ignore */ }
    return true;
  }

  return { getLatestMessageId, readStatData, getOrCreateSeed, getEternalOverride, setEternalOverride, getMageBias, setMageBias, readChatSlice, readRecentUserMessages, readRecentAssistantMessages, hasPlayerStartedStory };
}

module.exports = { getHostTop, readHostProp, logTextFloatDebug, createResolvedHost, createHostReaders };
