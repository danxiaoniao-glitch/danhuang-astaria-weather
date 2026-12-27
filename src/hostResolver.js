const { VAR_MAGE_BIAS } = require('./bridge');
const { readNarrativeStoryBody } = require('./dossierParser');
const { parseWorldTime } = require('./calendar');
const { w3NarrativeOnly } = require('./virtualGreenLight');
const { hostIsUserMessage, hostIsCompletedChatMessage, hostIsCompletedAssistant } = require('./chatMessageState');

const SEED_KEY = 'astaria_weather_seed';
const ETERNAL_MODE_KEY = 'astaria_weather_eternal_mode';

const HOST_API_FUNCTIONS = new Set([
  'getVariables', 'insertOrAssignVariables', 'replaceVariables', 'getMessageVar', 'getWorldbook',
  'getWorldbookNames', 'getCharWorldbookNames', 'getChatWorldbookName', 'getGlobalWorldbookNames',
  'createOrReplaceWorldbook', 'rebindGlobalWorldbooks', 'getChatMessages', 'getLastMessageId', 'eventOn',
  'getScriptId', 'getIframeName', 'getScriptTrees', 'updateScriptTreesWith'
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

function hostStatInventorySource(statData) {
  return statData?.主角?.背包 ?? statData?.主角?.物品 ?? statData?.主角?.物品栏
    ?? statData?.背包 ?? statData?.物品 ?? statData?.物品栏;
}

function extractStatInventoryItems(statData) {
  const inventory = hostStatInventorySource(statData);
  const names = new Set();
  const add = text => {
    if (typeof text !== 'string') return;
    const name = text.trim();
    if (name && !/^(?:无|空|暂无|空无|none|null|undefined|\$__META_EXTENSIBLE__\$)$/i.test(name)) names.add(name);
  };
  const present = count => count !== false && count !== 0 && count !== '0' && count !== null;
  const collect = (value, key) => {
    if (!present(value) || value === '' || Array.isArray(value)) return;
    if (value && typeof value === 'object') {
      const count = value.数量 ?? value.count ?? value.quantity;
      if (!present(count)) return;
      add(key);
      add(value.名称);
      add(value.name);
    } else if (key !== undefined) add(key);
    else add(value);
  };
  if (typeof inventory === 'string') inventory.split(/[,，、;；\r\n]+/).forEach(add);
  else if (Array.isArray(inventory)) inventory.forEach(value => collect(value));
  else if (inventory && typeof inventory === 'object') {
    for (const [key, value] of Object.entries(inventory)) {
      if (key !== '$__META_EXTENSIBLE__$') collect(value, key);
    }
  }
  return [...names];
}

function hostReadNativeChat(h) {
  const local = readHostProp(h, 'SillyTavern');
  const top = readHostProp(readHostProp(h, 'top'), 'SillyTavern');
  for (const tavern of new Set([local, top])) {
    const chat = readHostProp(tavern, 'chat');
    if (Array.isArray(chat)) return chat;
    try {
      const contextChat = tavern?.getContext?.()?.chat;
      if (Array.isArray(contextChat)) return contextChat;
    } catch { /* try the other accessible host */ }
  }
  return null;
}

function hostHasLiveChatSource(h) {
  return typeof h.getLastMessageId === 'function' || typeof h.getChatMessages === 'function' || hostReadNativeChat(h) !== null;
}

function createHostReaders(h) {
  // TavernHelper deep-clones every returned message. Keep only a short-lived,
  // immutable request cache and never ask it for the complete chat transcript.
  const sliceCache = new Map();
  const SLICE_WIDTH = 24;
  const SLICE_CACHE_MS = 500;
  const sliceKey = value => value == null ? 'tail' : String(Math.trunc(Number(value)));
  const cloneRows = rows => Array.isArray(rows) ? rows.map(row => row && typeof row === 'object' ? { ...row } : row) : rows;
  function readBoundedSlice(msgId, { start = null, end = null, cache = true } = {}) {
    const latest = getLatestMessageId();
    const upper = end == null ? (msgId == null ? latest : Math.trunc(Number(msgId))) : Math.trunc(Number(end));
    if (!Number.isSafeInteger(upper) || upper < 0) return null;
    const requestedLower = start == null ? Math.max(0, upper - SLICE_WIDTH + 1) : Math.max(0, Math.trunc(Number(start)));
    if (requestedLower > upper) return [];
    // Explicit recent-page callers provide aligned ranges themselves. A direct
    // readChatSlice(msgId) must preserve the exact trailing window, including
    // a non-aligned upper bound such as floor 598.
    const lower = requestedLower;
    const fetchUpper = upper;
    const key = `${lower}-${fetchUpper}`;
    const hit = cache && sliceCache.get(key);
    if (hit && Date.now() - hit.at <= SLICE_CACHE_MS) return cloneRows(hit.rows);
    const trim = list => {
      if (!Array.isArray(list)) return null;
      return list.filter((row, index) => {
        const id = Number(row?.message_id ?? row?.msgId ?? row?.id);
        const fallbackId = lower + index;
        return Number.isSafeInteger(id) ? id >= requestedLower && id <= upper : fallbackId >= requestedLower && fallbackId <= upper;
      });
    };
    try {
      if (typeof h.getChatMessages === 'function') {
        const raw = h.getChatMessages(`${lower}-${fetchUpper}`);
        if (Array.isArray(raw)) {
          const native = hostReadNativeChat(h);
          const list = raw.map(row => {
            const id = Number(row?.message_id ?? row?.msgId ?? row?.id);
            const mirror = Number.isSafeInteger(id) ? native?.[id] : null;
            if (!mirror) return row;
            // TavernHelper can omit native streaming/visibility flags. Never let that omission make a row complete.
            return { ...mirror, ...row, ...(hostIsCompletedChatMessage(mirror) ? {} : { complete: false }) };
          });
          if (cache) sliceCache.set(key, { at: Date.now(), rows: list });
          return cloneRows(trim(list));
        }
      }
    } catch (e) { /* fall through to the local chat mirror */ }
    const chat = hostReadNativeChat(h);
    if (chat) {
      // Native rows use their absolute array index as the floor. Annotate only copies.
      const rows = chat.slice(lower, fetchUpper + 1).map((row, index) => row && { ...row, message_id: lower + index });
      if (cache) sliceCache.set(key, { at: Date.now(), rows });
      return cloneRows(rows);
    }
    return null;
  }
  function getLatestMessageId() {
    try {
      if (typeof h.getLastMessageId === 'function') {
        const id = h.getLastMessageId();
        if (id != null && isFinite(Number(id))) return Number(id);
      }
    } catch (e) { /* ignore */ }
    const chat = hostReadNativeChat(h);
    return chat?.length ? chat.length - 1 : null;
  }

  function readStatData(msgId,{historical=false}={}) {
    const unpack=v=>v?.stat_data ?? v?.variables?.stat_data;
    const record=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:null;
    const read=opts=>{try{return record(unpack(h.getVariables?.(opts)));}catch{return null;}};
    const currentId=msgId ?? (historical?null:getLatestMessageId());
    const ids=currentId!=null?[currentId]:historical?[]:['latest',-1,-2];
    let message=null;
    for(const mid of ids) {
      const data=read({type:'message',message_id:mid});
      if(data&&Object.keys(data).length){message=data;break;}
    }
    if(!message&&!historical&&(msgId==null||Number(msgId)===getLatestMessageId())) {
      try {message=record(h.getMessageVar?.('stat_data'));} catch { /* unsupported host */ }
    }
    if(historical)return {...message, inventoryItems: extractStatInventoryItems(message)};
    const chat=read({type:'chat'});
    // An explicitly empty message inventory is authoritative; only an absent field can use chat fallback.
    const inventoryItems=extractStatInventoryItems(hostStatInventorySource(message) != null ? message : chat);
    if(!chat || !message)return {...(message || chat), inventoryItems};
    const fromMessage=record(message.世界), fromChat=record(chat.世界);
    const world={...fromChat,...Object.fromEntries(Object.entries(fromMessage||{}).filter(([,value])=>value!=null))};
    if(!parseWorldTime(fromMessage?.时间)&&parseWorldTime(fromChat?.时间))world.时间=fromChat.时间;
    if(!(typeof fromMessage?.地点==='string'&&fromMessage.地点.trim())&&fromChat?.地点)world.地点=fromChat.地点;
    return {...chat,...Object.fromEntries(Object.entries(message).filter(([,value])=>value!=null)),...(fromMessage||fromChat?{世界:world}:{}), inventoryItems};
  }

  function getOrCreateSeed({persist=true}={}) {
    try {
      if (typeof h.getVariables === 'function') {
        const cv = h.getVariables({ type: 'chat' }) || {};
        if (cv[SEED_KEY]) return String(cv[SEED_KEY]);
        if(!persist || (typeof h.insertOrAssignVariables!=='function'&&typeof h.replaceVariables!=='function'))return 'astaria-default';
        const fresh = 'ast-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        const result=typeof h.insertOrAssignVariables==='function'?h.insertOrAssignVariables({[SEED_KEY]:fresh},{type:'chat'}):
          h.replaceVariables({...cv,[SEED_KEY]:fresh},{type:'chat'});
        if(result===false)return 'astaria-default';
        // Synchronous host contract: do not announce an unpersisted seed.
        if(result?.then){result.catch(()=>{});return 'astaria-default';}
        return String(h.getVariables({type:'chat'})?.[SEED_KEY] || 'astaria-default');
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
    if (msgId == null) return readBoundedSlice(null, { start: null, end: getLatestMessageId() });
    const id = Number(msgId);
    if (!Number.isSafeInteger(id) || id < 0) return null;
    return readBoundedSlice(id);
  }
  function readRecentSlices(msgId, maxPages = 1) {
    const latest = msgId == null ? getLatestMessageId() : Math.trunc(Number(msgId));
    if (!Number.isSafeInteger(latest) || latest < 0) return [];
    const rows = [], seen = new Set();
    const firstEnd = latest;
    for (let page = 0, end = firstEnd; page < maxPages && end >= 0; page++, end -= SLICE_WIDTH) {
      const start = Math.max(0, end - SLICE_WIDTH + 1);
      const batch = readBoundedSlice(latest, { start, end });
      if (!Array.isArray(batch)) break;
      for (const row of batch) {
        const id = Number(row?.message_id ?? row?.msgId ?? row?.id);
        if (Number.isSafeInteger(id) && id > latest) continue;
        const key = Number.isSafeInteger(id) ? `id:${id}` : row;
        if (!seen.has(key)) { seen.add(key); rows.push(row); }
      }
      if (end < SLICE_WIDTH) break;
    }
    return rows.sort((a, b) => Number(a?.message_id ?? a?.msgId ?? a?.id ?? 0) - Number(b?.message_id ?? b?.msgId ?? b?.id ?? 0));
  }

  function readChatContext(msgId) {
    const rows = readRecentSlices(msgId);
    if (!Array.isArray(rows)) return rows;
    const source = hostReadNativeChat(h);
    if (!source) return rows;
    const bound = Number(msgId ?? getLatestMessageId());
    const totalUsers = source.reduce((count, row, index) => index <= bound && hostIsCompletedChatMessage(row) && hostIsUserMessage(row) ? count + 1 : count, 0);
    const presentUsers = rows.reduce((count, row) => count + (hostIsCompletedChatMessage(row) && hostIsUserMessage(row) ? 1 : 0), 0);
    // creaturePool uses chat.length/filter(user) for its deterministic turn
    // salt. Preserve that count without cloning the historical message bodies.
    const placeholders = Array.from({ length: Math.max(0, totalUsers - presentUsers) }, (_, index) => ({
      message_id: -index - 1, role: 'user', is_user: true, message: ''
    }));
    return placeholders.concat(rows);
  }

  function readOpeningHint(msgId) {
    // Opening metadata is only defined by the first few floors; never scan 0..N.
    const end = Math.min(5, Math.max(0, Number(msgId ?? getLatestMessageId())));
    const fromStart = readBoundedSlice(end, { start: 0, end, cache: false });
    if(!Array.isArray(fromStart))return null;
    const bound=Math.min(Number(msgId ?? getLatestMessageId()), end);
    const rows=fromStart.map((m,i)=>({m,id:Number(m?.message_id??m?.msgId??i)}))
      .filter(({m,id})=>m&&Number.isSafeInteger(id)&&id>=0&&id<=bound&&!m.is_system&&!m.deleted&&m.is_deleted!==true&&
        m.is_selected!==false&&hostIsCompletedChatMessage(m)).sort((a,b)=>a.id-b.id);
    function visible(m) {
      const selected=m.swipes?.[m.swipe_id] ?? m.message ?? m.mes ?? '';
      return readNarrativeStoryBody(String(selected)
        .replace(/```[\s\S]*?(?:```|$)/g,' ')
        .replace(/<(UpdateVariable|weather_current|weather_lore|creature_ecology|injection|blockquote|thinking|reasoning|recorder_thinking|details|tp)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi,' ')
        .replace(/^\s*>.*$/gm,' ').replace(/「[^」\n]*」|『[^』\n]*』|“[^”\n]*”/g,' '))
        .split('\n').filter(line=>!/^\s*(?:\/ooc|[（(]\s*ooc|ooc\s*[:：])/i.test(line)).join('\n').trim();
    }
    let opening,player;
    for(const {m} of rows) {
      if(m.role==='user'||m.is_user===true) {
        if(player==null)player=visible(m)||undefined;
      } else if(!player && opening==null)opening=visible(m);
      if(opening!=null&&player)break;
    }
    const first=hostExtractOpeningHint(opening), second=hostExtractOpeningHint(player);
    if(second?.time)return second;
    if(second&&/(?:不是|并非|不采用|不在)[^。；\n]{0,25}(?:日|日期|月份|季节)/.test(player))return second;
    if(first?.time)return first;
    if(second?.month)return second;
    return first?.month?first:second||first;
  }

  function readWakeWindow(beforeFloor, config = {}) {
    const maxRows = Number.isInteger(config.greenLightScanFloors) ? Math.max(1, config.greenLightScanFloors) : 4;
    const maxChars = Number.isInteger(config.greenLightScanCharsPerFloor) ? Math.max(0, config.greenLightScanCharsPerFloor) : Number.MAX_SAFE_INTEGER;
    const bound = beforeFloor == null ? getLatestMessageId() : Number(beforeFloor) - 1;
    if (!Number.isSafeInteger(bound) || bound < 0) return [];
    const chat = readRecentSlices(bound, maxRows);
    if (!Array.isArray(chat)) return [];
    const rows=[];
    for(let i=chat.length-1;i>=0&&rows.length<maxRows;i--){
      const message=chat[i], floor=Number(message?.message_id??message?.msgId??message?.id??i);
      if(!hostIsCompletedChatMessage(message)||!Number.isSafeInteger(floor)||floor>bound)continue;
      const role=hostIsUserMessage(message)?'user':'assistant';
      const raw=String(message.message??message.mes??'');
      const text=w3NarrativeOnly(raw, role === 'assistant');
      if(!text)continue;
      rows.push(Object.freeze({floor,role,text:maxChars===Number.MAX_SAFE_INTEGER?text:Array.from(text).slice(0,maxChars).join('')}));
    }
    return rows;
  }

  function collectRecentMessages(msgId, limit, predicate, project, maxPages = 4) {
    const out = [], seen = new Set();
    for (let pages = 1; pages <= maxPages && out.length < limit; pages++) {
      const chat = readRecentSlices(msgId, pages);
      if (!Array.isArray(chat)) return out;
      for (let i = chat.length - 1; i >= 0 && out.length < limit; i--) {
        const message = chat[i];
        const id = Number(message?.message_id ?? message?.msgId ?? message?.id);
        const key = Number.isSafeInteger(id) ? `id:${id}` : `page:${pages}:index:${i}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const value = project(message);
        if (predicate(message, value)) out.push(value);
      }
    }
    return out;
  }

  function readRecentUserMessages(msgId, limit) {
    const maxUsers = limit || 2;
    return collectRecentMessages(msgId, maxUsers,
      (message, text) => hostIsCompletedChatMessage(message) && hostIsUserMessage(message) && text && !/^(?:\/ooc|[（(]\s*ooc)/i.test(text),
      message => String(message?.message != null ? message.message : (message?.mes != null ? message.mes : '')).trim().slice(0, 900));
  }

  function readRecentAssistantMessages(msgId, limit) {
    const maxAi = limit || 2;
    return collectRecentMessages(msgId, maxAi,
      (message, text) => hostIsCompletedAssistant(message) && Boolean(text),
      message => String(message?.message != null ? message.message : (message?.mes != null ? message.mes : '')).trim().slice(0, 6000));
  }

  function hasPlayerStartedStory(msgId) {
    const chat = hostReadNativeChat(h);
    if (chat?.length && !chat.some(row => hostIsCompletedChatMessage(row) && hostIsUserMessage(row)) && (msgId === 0 || chat.length <= 1)) return false;
    return true;
  }

  function clearChatCache() { sliceCache.clear(); }
  return { getLatestMessageId, readStatData, getOrCreateSeed, getEternalOverride, setEternalOverride, getMageBias, setMageBias, readChatSlice, readChatContext, readWakeWindow, readRecentUserMessages, readRecentAssistantMessages, readOpeningHint, hasPlayerStartedStory, clearChatCache };
}

function hostExtractOpeningHint(text) {
  const seasonPattern=/^(?:季节\s*[:：]?\s*|时值\s*)?(初春|春季|盛夏|夏季|深秋|金秋|秋季|隆冬|寒冬|冬季|春|夏|秋|冬)(?:时节)?$/;
  let partial=null;
  for(const clause of String(text||'').replace(/(\d日)\s*[，,]\s*(醒来|苏醒)/g,'$1$2').split(/[。！？；;，、\n]/).map(s=>s.trim()).filter(Boolean)) {
    if(/去年|前年|明年|梦见|回忆|并非|不是|假如|若是|如果|曾经|示例/.test(clause))continue;
    const anchored=/^(?:开局(?:日期|时间)?|日期|时间|此刻(?:是)?|时值)\s*[:：]?\s*/.exec(clause);
    const body=anchored?clause.slice(anchored[0].length):clause;
    const wake=/^在\s*(.+?)[，,]?\s*(?:醒来|苏醒)$/.exec(body);
    const parsed=parseWorldTime(wake?.[1]||body);
    if(parsed)return {time:parsed};
    const month=/^(?:月份\s*[:：]\s*)?(\d{1,2})月$/.exec(body);
    if(month&&Number(month[1])>=1&&Number(month[1])<=12)partial={month:Number(month[1])};
    const season=seasonPattern.exec(body);
    if(season&&!partial)partial={season:season[1]};
  }
  return partial;
}

const Z_LAYER = Object.freeze({
  MAP_CANVAS: 99980,
  MAP_HUD: 99990,
  FLOATING_BOOK: 99991,
  FLOATING_BOOK_DRAG: 2147482900,
  MINI_CODEX: 2147482910,
  CODEX_MODAL: 2147482920,
  COMMISSION_POPOVER: 2147482925,
  MEMO_BOOK: 2147482930,
  MEMO_DRAG_PROXY: 2147482935,
  CHANGELOG_MODAL: 2147482940,
  TEXT_POPOVER: 2147482950,
  LIGHTBOX: 2147482960,
  TOAST: 2147482970,
  MEMO_TOAST: 2147482975,
  BOOK_SHOP_TOAST: 2147482976,
  RELOAD_NOTICE: 2147482978,
  CODEX_NOTICE: 2147482980
});

module.exports = { Z_LAYER, getHostTop, readHostProp, logTextFloatDebug, createResolvedHost, createHostReaders, extractStatInventoryItems,
  hostHasLiveChatSource, hostIsUserMessage, hostIsCompletedChatMessage, hostIsCompletedAssistant };
