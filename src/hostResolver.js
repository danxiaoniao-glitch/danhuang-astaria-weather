const { VAR_MAGE_BIAS, readNarrativeStoryBody } = require('./bridge');
const { parseWorldTime } = require('./calendar');
const { w3NarrativeOnly } = require('./virtualGreenLight');

const SEED_KEY = 'astaria_weather_seed';
const ETERNAL_MODE_KEY = 'astaria_weather_eternal_mode';

const HOST_API_FUNCTIONS = new Set([
  'getVariables', 'insertOrAssignVariables', 'replaceVariables', 'getMessageVar', 'getWorldbook',
  'getWorldbookNames', 'getCharWorldbookNames', 'getChatWorldbookName', 'getGlobalWorldbookNames',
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
    if(historical)return message||{};
    const chat=read({type:'chat'});
    if(!chat)return message||{};
    if(!message)return chat;
    const fromMessage=record(message.世界), fromChat=record(chat.世界);
    const world={...fromChat,...Object.fromEntries(Object.entries(fromMessage||{}).filter(([,value])=>value!=null))};
    if(!parseWorldTime(fromMessage?.时间)&&parseWorldTime(fromChat?.时间))world.时间=fromChat.时间;
    if(!(typeof fromMessage?.地点==='string'&&fromMessage.地点.trim())&&fromChat?.地点)world.地点=fromChat.地点;
    return {...chat,...Object.fromEntries(Object.entries(message).filter(([,value])=>value!=null)),...(fromMessage||fromChat?{世界:world}:{})};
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

  function readOpeningHint(msgId) {
    const end=msgId ?? getLatestMessageId();
    const hasBound=Number.isSafeInteger(end)&&end>=0;
    const fromStart=hasBound?readChatSlice(end):h.SillyTavern?.chat;
    if(!Array.isArray(fromStart))return null;
    const bound=hasBound?end:fromStart.length-1;
    const rows=fromStart.map((m,i)=>({m,id:Number(m?.message_id??m?.msgId??m?.id??i)}))
      .filter(({m,id})=>m&&Number.isSafeInteger(id)&&id>=0&&id<=bound&&!m.is_system&&!m.deleted&&m.is_deleted!==true&&
        m.is_selected!==false&&m.role!=='system'&&(!m.role||['user','assistant','character'].includes(m.role))).sort((a,b)=>a.id-b.id);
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
    const maxChars = Number.isInteger(config.greenLightScanCharsPerFloor) ? Math.max(0, config.greenLightScanCharsPerFloor) : 3000;
    const bound = beforeFloor == null ? getLatestMessageId() : Number(beforeFloor) - 1;
    const chat = readChatSlice(Number.isSafeInteger(bound) && bound >= 0 ? bound : undefined);
    if (!Array.isArray(chat)) return [];
    const rows=[];
    for(let i=chat.length-1;i>=0&&rows.length<maxRows;i--){
      const message=chat[i], floor=Number(message?.message_id??message?.msgId??message?.id??i);
      if(!message||!Number.isSafeInteger(floor)||floor>bound||message.is_system||message.deleted||message.is_deleted===true||message.is_hidden===true||message.hidden===true||message.pending||message.streaming||message.complete===false||message.role==='system')continue;
      const role=message.is_user===true||message.role==='user'?'user':message.is_user===false||message.role==='assistant'||message.role==='character'?'assistant':null;
      if(!role)continue;
      const raw=String(message.message??message.mes??'');
      const text=w3NarrativeOnly(raw);
      if(!text)continue;
      rows.push(Object.freeze({floor,role,text:maxChars?Array.from(text).slice(0,maxChars).join(''):text}));
    }
    return rows;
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

  return { getLatestMessageId, readStatData, readOpeningHint, getOrCreateSeed, getEternalOverride, setEternalOverride, getMageBias, setMageBias, readChatSlice, readWakeWindow, readRecentUserMessages, readRecentAssistantMessages, hasPlayerStartedStory };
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

module.exports = { getHostTop, readHostProp, logTextFloatDebug, createResolvedHost, createHostReaders };
