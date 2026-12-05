const { createInjectionRegistry, BRIDGE_BOOK_NAME, BRIDGE_ENTRY_NAME } = require('./injectionRegistry');
// AI Prompt Bridge & Per-Floor Chat Variable Persistence
// Strictly avoids touching MVU stat_data; uses independent chat variables + 1 lightweight EJS worldbook bridge.

const { findBracketedLoreTerms, parseBracketPair, readLoreDossier, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { createChatVarVault, resolveAstariaStorage } = require('./storageAdapter');
const { recentPoolIds } = require('./poolKernel');
const { evaluatePhenology, environmentOf, CALM_PROJECTION_CUE } = require('./phenology');
const { formatPhenomenonCue } = require('./phenologyRuleEngine');
const { resolveTurnSafety } = require('./envKernel');
const { weatherFixedGlobalVisible } = require('./engine');

const VAR_STATE = 'astaria_weather_state';
const VAR_HISTORY = 'astaria_weather_history';
const VAR_INJECT = 'astaria_weather_inject';
const VAR_CREATURE_INJECT = 'astaria_creature_inject';
const PHENOMENON_DIRECTOR_BOUNDARY = '现象仅提供客观环境氛围与背景动向，勿强行扭转主角与核心在场角色当前的主观情绪或打断主线行动。';
const STORY_YIELD_RULE = '[自由让步] 天气与遭遇以玩家正文为先，不强行套用词条。';
const VAR_CREATURE_CODEX = 'astaria_creature_codex';
const { CREATURE_JOURNAL_KEY } = require('./creatureJournal');
const VAR_CODEX = 'astaria_weather_codex';
const VAR_MEMO = 'astaria_weather_memo';
const VAR_MAGE_BIAS = 'astaria_weather_mage_bias';
const VAR_CHASE_PINS = 'astaria_weather_chase_pins';
const VAR_MEMO_SHARE = 'astaria_weather_memo_share';
const REALISM_MODE_KEY = '__astaria_weather_realism_mode__';
const WEATHER_BRACKET_KEY = '__astaria_weather_bracket__';
const CONTINENT_BRIEF_KEY = '__astaria_weather_continent_brief__';
const SUBREGION_BRIEF_KEY = '__astaria_weather_subregion_brief__';
const PURE_CHASSIS_KEY = '__astaria_weather_pure_chassis__';
const OCCULT_SYSTEM_KEY = '__astaria_occult_system_enabled__';
const occultHostOriginalState = new Map();
const OCCULT_CHAT_KEY = 'astaria_occult_system_enabled';
const NEXT_TURN_CUES_KEY = 'astaria_next_turn_cues_v1';

const REALISM_RULE_ATMOSPHERE = '天象规则(氛围感): 仅作氛围与非战斗互动，严禁借天象擅改战斗协议数值或造必死绝境。';
const REALISM_RULE_BETA = '天象规则(最真实演算·测试版): 须真实演算天象与极端气象对剧情、状态、探索及战斗的实质影响（雷雨触电、冰雹/风暴伤与遮蔽视野、烈风致漂流物/探索机遇、极寒暑耗体等）；危局可致真实伤亡或逆转，须因果自洽公正，禁无端秒杀。';

function getBridgeStorage(host) {
  return resolveAstariaStorage(host);
}

function loadRealismMode(host) {
  try {
    const st = getBridgeStorage(host);
    const v = st && st.getItem(REALISM_MODE_KEY);
    return v === 'realism' ? 'realism' : 'atmosphere';
  } catch (e) {
    return 'atmosphere';
  }
}

function saveRealismMode(host, mode) {
  const next = mode === 'realism' ? 'realism' : 'atmosphere';
  try {
    const st = getBridgeStorage(host);
    if (st && typeof st.setItem === 'function') st.setItem(REALISM_MODE_KEY, next);
  } catch (e) { /* ignore */ }
  return next;
}

function loadWeatherBracket(host) {
  try {
    const st = getBridgeStorage(host);
    const v = st && st.getItem(WEATHER_BRACKET_KEY);
    return parseBracketPair(v || DEFAULT_WEATHER_BRACKET).raw;
  } catch (e) {
    return DEFAULT_WEATHER_BRACKET;
  }
}

function saveWeatherBracket(host, spec) {
  const next = parseBracketPair(spec).raw;
  try {
    const st = getBridgeStorage(host);
    if (st && typeof st.setItem === 'function') st.setItem(WEATHER_BRACKET_KEY, next);
  } catch (e) { /* ignore */ }
  return next;
}

function loadContinentBrief(host) {
  try {
    const st = getBridgeStorage(host);
    const v = st && st.getItem(CONTINENT_BRIEF_KEY);
    if (v === '1' || v === 'true') return true;
  } catch (e) { /* ignore */ }
  return false;
}

function saveContinentBrief(host, enabled) {
  const next = enabled !== false;
  try {
    const st = getBridgeStorage(host);
    if (st && typeof st.setItem === 'function') st.setItem(CONTINENT_BRIEF_KEY, next ? '1' : '0');
  } catch (e) { /* ignore */ }
  return next;
}

function loadPureChassisMode(host) {
  try { return getBridgeStorage(host)?.getItem(PURE_CHASSIS_KEY) === '1'; } catch (e) { return false; }
}

function savePureChassisMode(host, enabled) {
  const next = enabled === true;
  try { getBridgeStorage(host)?.setItem(PURE_CHASSIS_KEY, next ? '1' : '0'); } catch (e) { /* ignore */ }
  return next;
}

function loadOccultSystemEnabled(host) {
  try {
    const vars = host?.getVariables?.({ type: 'chat' }) || {};
    if (typeof vars[OCCULT_CHAT_KEY] === 'boolean') return vars[OCCULT_CHAT_KEY];
    return getBridgeStorage(host)?.getItem(OCCULT_SYSTEM_KEY) !== '0';
  } catch (e) { return true; }
}
function saveOccultSystemEnabled(host, enabled, { chatOverride = false } = {}) {
  const next = enabled !== false;
  try {
    if (chatOverride && typeof host?.insertOrAssignVariables === 'function') {
      host.insertOrAssignVariables({ [OCCULT_CHAT_KEY]: next }, { type: 'chat' });
    } else getBridgeStorage(host)?.setItem(OCCULT_SYSTEM_KEY, next ? '1' : '0');
  } catch (e) { /* Keep the current runtime value when persistence is unavailable. */ }
  return next;
}

function occultHostEntryKey(bookName, row, index) {
  return `${bookName}::${row?.uid ?? index}`;
}
function occultHostIsManaged(row) {
  return /^\s*\[DLC\]\[神秘学\]/.test(String(row?.comment || row?.name || ''));
}
async function syncOccultWorldbooks(host, enabled) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.getWorldbook !== 'function' || typeof h.createOrReplaceWorldbook !== 'function') {
    return { hostStatus: 'unsupported', changedBooks: [], entries: 0 };
  }
  let names = [];
  try {
    if (typeof h.getWorldbookNames === 'function') names = await Promise.resolve(h.getWorldbookNames()) || [];
    if (!names.length && typeof h.getChatWorldbookName === 'function') {
      const chatBook = await Promise.resolve(h.getChatWorldbookName());
      if (chatBook) names.push(chatBook);
    }
    if (typeof h.getCharWorldbookNames === 'function') {
      const characterBooks = await Promise.resolve(h.getCharWorldbookNames()) || [];
      names.push(...(Array.isArray(characterBooks) ? characterBooks : []));
    }
    if (typeof h.getGlobalWorldbookNames === 'function') {
      const globalBooks = await Promise.resolve(h.getGlobalWorldbookNames()) || [];
      names.push(...(Array.isArray(globalBooks) ? globalBooks : []));
    }
    names = [...new Set(names.map(String).filter(Boolean))];
  } catch (error) { return { hostStatus: 'error', error: error.message, changedBooks: [], entries: 0 }; }
  const report = [], target = enabled !== false;
  for (const bookName of names) {
    let source;
    try { source = await Promise.resolve(h.getWorldbook(bookName)); }
    catch (error) { report.push({ book: bookName, status: 'error', error: error.message }); continue; }
    if (!Array.isArray(source)) continue;
    const rows = source.map(row => row && typeof row === 'object' ? { ...row } : row);
    let changed = false, count = 0;
    rows.forEach((row, index) => {
      if (!occultHostIsManaged(row)) return;
      count++;
      const key = occultHostEntryKey(bookName, row, index);
      if (!occultHostOriginalState.has(key)) occultHostOriginalState.set(key, { enabled: row.enabled, disable: row.disable });
      const original = occultHostOriginalState.get(key);
      const nextEnabled = target ? (original.enabled ?? true) : false;
      const nextDisable = target ? (original.disable ?? false) : true;
      if (row.enabled !== nextEnabled || row.disable !== nextDisable) { row.enabled = nextEnabled; row.disable = nextDisable; changed = true; }
    });
    if (!count) continue;
    if (changed) {
      try {
        await h.createOrReplaceWorldbook(bookName, rows);
        const verify = await Promise.resolve(h.getWorldbook(bookName));
        const valid = Array.isArray(verify) && verify.every((row, index) => !occultHostIsManaged(row) ||
          (row.enabled === (target ? (occultHostOriginalState.get(occultHostEntryKey(bookName, row, index))?.enabled ?? true) : false) &&
           row.disable === (target ? (occultHostOriginalState.get(occultHostEntryKey(bookName, row, index))?.disable ?? false) : true)));
        if (!valid) { report.push({ book: bookName, status: 'conflict', entries: count }); continue; }
        report.push({ book: bookName, status: 'updated', entries: count });
      } catch (error) { report.push({ book: bookName, status: 'error', entries: count, error: error.message }); }
    } else report.push({ book: bookName, status: 'unchanged', entries: count });
  }
  const failed = report.some(row => ['error', 'conflict'].includes(row.status));
  return { hostStatus: failed ? 'error' : 'ok', changedBooks: report.filter(row => row.status === 'updated').map(row => row.book), entries: report.reduce((sum, row) => sum + (row.entries || 0), 0), report };
}

function formatPureChassisPhenologyLine(phenology, location) {
  const labels = { heat: '炽暖', cold: '严寒', drought: '旱燥', mana: '魔力', imbalance: '失衡' };
  const arrows = { rising: '↑', falling: '↓', steady: '→' };
  const slots = Object.values(phenology.slots).sort((a, b) => b.value - a.value);
  const elevated = slots.filter(slot => slot.value >= 45);
  const cue = phenology.projection.cue;
  const reading = slot => `${Math.round(slot.value)}%${arrows[slot.trend]}`;
  if (location?.sanctuary) {
    if (!elevated.length) return '物候监测：[结界隔绝 · 外域诸槽平缓] 帷幕内外时序安稳，结界内维持恒温常润。';
    const outside = elevated.slice(0, 2).map(slot => `${labels[slot.id]} ${reading(slot)}`).join(' | ');
    return `物候监测：[结界隔绝 · 外域${outside}] ${cue}。`;
  }
  if (!elevated.length) {
    const [peak] = slots;
    return `物候监测：[诸槽平缓 · 峰值${labels[peak.id]} ${reading(peak)}] ${CALM_PROJECTION_CUE}。`;
  }
  const top = elevated.slice(0, 3).map(slot => {
    const band = slot.released || (slot.cooldown > 0 && slot.value >= 65) ? '宣泄回落' : slot.value >= 75 ? '盈极' : '蓄势';
    return `${labels[slot.id]}${reading(slot)}·${band}`;
  });
  return `物候监测：[${top.join(' | ')}] ${cue}。`;
}

function bridgeTimeMode(snapshot) {
  if(snapshot.timeProvisional===true||snapshot.timeSource==='seed-fallback')return 'provisional';
  return snapshot.timeSource==='chat-hint'?'opening':'confirmed';
}
function bridgeTimeLine(snapshot, formatted, normalLabel) {
  const mode=bridgeTimeMode(snapshot);
  return mode==='provisional'?`初始参考时间：${formatted}（若开局设定或玩家已指定日期，以开局设定为准；世界时间确认后，气象下拍自动同步。）`:
    mode==='opening'?`依开场指定时间：${formatted}`:`${normalLabel}${formatted}`;
}

const { EFF_GEO_KINDS } = require('./effectiveGeo');
function formatCurrentLandmarkNote(location) {
  const item=location?.landmark;
  if(!item||item.pinToPrompt===false||!item.notes?.trim()||!Object.hasOwn(EFF_GEO_KINDS,item.kind))return '';
  const prefix=`[当前驻点] ${item.name}（${EFF_GEO_KINDS[item.kind][0]}｜`;
  const notes=[...item.notes.trim()].slice(0,Math.max(1,44-[...prefix].length)).join('');
  return `${prefix}${notes}）`;
}
function buildPureChassisPrompt(snapshot, phenologyInput) {
  const landmarkLine=formatCurrentLandmarkNote(snapshot.location);
  const env = environmentOf(snapshot);
  const t = snapshot.time || env.time || {};
  const loc = env.location || snapshot.location || {};
  const reg = snapshot.currentRegion || snapshot.regions?.[loc.regionId] || {};
  const sub = snapshot.currentSubRegion || reg.subRegions?.find(row => row.id === loc.subRegionId) || {};
  const weather = env.weather || sub.base || reg.base || {};
  const { safety, mana, intensity } = env.axes || {};
  const level=safety>=75?0:safety>=45?1:2;
  const security=loc.sanctuary?'结界内平静':(env.ecology?.gateMode==='city'?
    ['聚落防御稳固','街区秩序平稳','聚落警戒趋紧']:['沿途安稳','野外尚可通行','野外风险较高'])[level];
  const pulse = mana < 30 ? '魔力微弱沉寂' : mana < 65 ? '魔力清润流转' : '魔力如潮躁动';
  const futureKind = env.forecastNext?.[0]?.weather?.kind || env.forecastNextKind || '';
  const trend = !futureKind || futureKind === weather.kind ? '天色暂稳' : /snow|cold/.test(futureKind) ? '寒意将深' : /clear/.test(futureKind) ? '晴朗渐开' : '阴云渐合，似有风雨欲来';
  const sky = env.celestial?.eternalNight ? '极夜幽暗无日' : env.celestial?.arcticWhiteNight ? '白夜浅暮，光照不落' : env.celestial?.blueMoon?.manaTide ? '青月潮汐牵动空气与月光' : '三轮明月依时显影';
  const phenology = phenologyInput || evaluatePhenology(snapshot);
  const phenologyMonitorLine = formatPureChassisPhenologyLine(phenology, loc);
  const provisional=bridgeTimeMode(snapshot)==='provisional';
  const date=bridgeTimeLine(snapshot,`${t.era || '当前'}纪元${t.year || ''}年${t.month || ''}月${t.day || ''}日，${t.periodLabel || ''}`,'时空：');
  return `<weather_current>\n[纯底盘留白模式] ${date}；地点：${reg.name || '所在大区'}${sub.name ? ` · ${sub.name}` : ''}。\n${provisional?'参考':''}底色：${weather.label || '基础天色'}，${reg.tempLabel || '冷暖适中'}，${reg.moistLabel || '湿风平缓'}，${sky}。\n${landmarkLine ? `${landmarkLine}\n` : ''}环境感官：${security}，${pulse}，${intensity >= 70 ? '风暴烈势' : intensity >= 40 ? '气候起伏' : '气候平缓'}；${trend}。\n${phenologyMonitorLine}\n[纯底盘留白模式] 仅提供${provisional?'参考':'客观'}时令、天色与物候蓄压监测底色；蓄压读数仅表水土气候演化倾向而非既定剧情事件，未知异变、特殊遭遇与生态反应均由当前剧情自由推演，严禁强行套用外部世界书或图鉴固定词条。\n</weather_current>`;
}

function loadSubRegionBrief(host) {
  try {
    const st = getBridgeStorage(host);
    const v = st && st.getItem(SUBREGION_BRIEF_KEY);
    if (v === '0' || v === 'false') return false;
  } catch (e) { /* ignore */ }
  return true;
}

function saveSubRegionBrief(host, enabled) {
  const next = enabled !== false;
  try {
    const st = getBridgeStorage(host);
    if (st && typeof st.setItem === 'function') st.setItem(SUBREGION_BRIEF_KEY, next ? '1' : '0');
  } catch (e) { /* ignore */ }
  return next;
}

function estimateTextTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3000 && code <= 0x303f) || (code >= 0xff00 && code <= 0xffef)) {
      cjk += 1;
    } else if (!/\s/.test(s[i])) {
      other += 1;
    }
  }
  return Math.ceil(cjk * 1.15 + other * 0.4);
}

function getRealismTokenStats(snapshot, extraOpts) {
  const atmosChars = REALISM_RULE_ATMOSPHERE.length;
  const atmosTokens = estimateTextTokens(REALISM_RULE_ATMOSPHERE);
  const realismChars = REALISM_RULE_BETA.length;
  const realismTokens = estimateTextTokens(REALISM_RULE_BETA);
  const text = extraOpts?.weatherText ?? (snapshot?.currentRegion ? buildPromptText(snapshot, extraOpts) : '');
  const chunks = { atmosBase: '', weatherLore: '', brief: '', phenology: '', memoShare: '', creature: extraOpts?.creatureText || '', customDomains: '' };
  let section = 'atmosBase';
  const prototypeSummary = extraOpts?.phenology?.picked?.summary ?? (!extraOpts?.phenology?.sampled ? extraOpts?.phenology?.active?.[0]?.summary : undefined);
  let inPhenomenon = false;
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) || []) {
    const value = line.trimEnd();
    if (value === '<weather_lore>') section = 'weatherLore';
    if (value === '<memo_page_shown>') section = 'memoShare';
    // The worldbook fragment is the final block before the story-yield rule in weather_current.
    if (value === STORY_YIELD_RULE) inPhenomenon = false;
    else if (section === 'atmosBase' && /^(?:【现象】|续效：【现象】)/.test(value)) inPhenomenon = true;
    let key = section;
    if (section === 'atmosBase') {
      if (inPhenomenon || value === PHENOMENON_DIRECTOR_BOUNDARY || value.startsWith('物候监测：') || value === prototypeSummary) key = 'phenology';
      else if (/^(本区各子区实况:|全大陆此刻简况\()/.test(value)) key = 'brief';
    }
    chunks[key] += line;
    if (value === '</weather_lore>' || value === '</memo_page_shown>') section = 'atmosBase';
  }
  const stats = { atmosChars, atmosTokens, realismChars, realismTokens,
    deltaChars: Math.max(0, realismChars - atmosChars), deltaTokens: Math.max(0, realismTokens - atmosTokens),
    totalChars: 0, totalTokens: 0, slices: {} };
  for (const [key, chunk] of Object.entries(chunks)) {
    const texts = key === 'customDomains' ? extraOpts?.customTexts || [] : [chunk];
    const chars = texts.reduce((n, t) => n + t.length, 0);
    const tokens = texts.reduce((n, t) => n + estimateTextTokens(t), 0);
    stats.slices[key] = { chars, tokens };
    stats[`${key}Chars`] = chars;
    stats[`${key}Tokens`] = tokens;
    stats.totalChars += chars;
    stats.totalTokens += tokens;
  }
  return stats;
}

function formatWeatherLoreForPrompt(entry, detailLevel = 'here') {
  const raw = String(entry?.content || '').trim();
  if (!raw || raw.includes('<%') || !['here', 'adjacent'].includes(detailLevel)) return '';
  const lines = readLoreDossier(raw, 'weather', entry.name).publicBody.split(/\r?\n/);
  const title = /^\S[^:：]*[:：]\s*$/.test(lines[0]) ? lines.shift() : entry.name;
  const kept = [];
  let collecting = false;
  for (const line of lines) {
    const m = /^\s*([^:：]+?)\s*[:：]\s*(.*)$/.exec(line);
    if (m) {
      collecting = m[1] === '景象' || (m[1] === '旅途钩子' && detailLevel === 'here');
      if (collecting) kept.push(`  ${m[1]}: ${m[2]}`);
    } else if (collecting && line.trim()) kept.push(line);
  }
  return kept.length ? [title, ...kept].filter(Boolean).join('\n') : '';
}

function formatPhenomenonForPrompt(entry, continued, pair) {
  if (!entry) return '';
  // The six built-in fallback prototypes have no book entry; retain their sensory-only contract.
  if (!entry.rule) return entry.summary || '';
  if (continued) return `续效：【现象】${pair.open}${entry.name}${pair.close}仍在持续，沿用前文景象与设定。`;
  return formatPhenomenonCue(entry);
}

function collectRecentFullLoreNames(history, currentMsgId) {
  return recentPoolIds(history, currentMsgId, 'loreFull');
}

function buildPromptResult(snapshot, extraOpts) {
  if (extraOpts?.pureChassisMode) return { text: buildPureChassisPrompt(snapshot, extraOpts.phenology), fullDeliveredNames: [] };
  if (!snapshot || !snapshot.time || !snapshot.location || !snapshot.currentRegion) {
    return { text: '', fullDeliveredNames: [] };
  }
  const t = snapshot.time;
  const loc = snapshot.location;
  const reg = snapshot.currentRegion;
  const cel = snapshot.celestial;
  const opt = extraOpts || {};

  const hiddenSet = new Set(Array.isArray(snapshot.hiddenLoreNames) ? snapshot.hiddenLoreNames.map(String) : []);
  if (Array.isArray(opt.mutedNames)) opt.mutedNames.forEach(n => hiddenSet.add(String(n)));
  const catalogByName = opt.loreCatalog && opt.loreCatalog.byName ? opt.loreCatalog.byName : null;
  const isAstroHidden = nm => Boolean(hiddenSet.has(nm) || (catalogByName && catalogByName[nm] && catalogByName[nm].disabled));

  const lines = [];
  lines.push('<weather_current>');
  const timeMode=bridgeTimeMode(snapshot);
  const provisional=timeMode==='provisional';
  if(timeMode==='confirmed')lines.push('[系统接管声明] 依本栏与 <weather_lore> 描写，严禁推翻重抽。');
  else if(provisional)lines.push('以下由参考日期推算的天色、节日、月相与其他环境变化均为背景参考。');
  const subName = (snapshot.currentSubRegion && snapshot.currentSubRegion.name) || (loc.subRegion && loc.subRegion.name) || '';
  const shortDay = String(t.weekday || '').replace(/^星期/, '周');
  const date=bridgeTimeLine(snapshot,`${t.era}纪元${t.year}年${t.month}月${t.day}日[${t.periodLabel}·${shortDay}]${t.festival ? `·${t.festival}` : ''}`,'时间:');
  lines.push(`${date} | 地:${reg.name}${subName ? ` · ${subName}` : ''}${loc.isOutdoor ? '' : '(室内)'}`);

  if (loc.sanctuary) {
    lines.push(`结界内: 恒温常润(${loc.sanctuary.name}庇护生效中; 城外:${reg.base.label}${reg.special ? `·${reg.special.name}` : ''})`);
  } else {
    const overrideNote = reg.base && reg.base.overriddenFrom ? `(突发覆写,原预报:${reg.base.overriddenFrom})` : '';
    lines.push(`天色:${reg.base.label}${overrideNote} | 体感:${reg.tempLabel} | 湿风:${reg.moistLabel}`);
  }
  const landmarkLine=formatCurrentLandmarkNote(loc);
  if(landmarkLine)lines.push(landmarkLine);
  if (cel.eternalNight) {
    lines.push('全域天象覆写: 【阿斯塔利亚的永夜】降临中，室外无光暗夜（禁日光/夕阳）。');
  }
  if (snapshot.hasMageBias && snapshot.effectiveMageBias) {
    const b = snapshot.effectiveMageBias;
    const fmt = v => (v > 0 ? `+${v}` : `${v}`);
    lines.push(`术法三维扰动: 寒暑${fmt(b.temp)}/水汽${fmt(b.moist)}/魔力${fmt(b.magic)}`);
  }

  const triggeredEntries = [];
  const auditItems = opt.auditInjection ? [] : null;
  const auditWeather = (hit, text, scope, channel = 'random_pool') => {
    if (auditItems) auditItems.push({ domain: 'weather', name: hit.name, channel, scope, fragments: [text] });
  };
  if (!loc.sanctuary) {
    if (reg.special && reg.special.kind !== 'disaster') {
      lines.push(`大区天象: ${reg.special.name}（${reg.special.summary}）`);
      auditWeather(reg.special, lines.at(-1), 'macro');
      if (reg.special.entry && reg.special.entry.content) triggeredEntries.push(reg.special.entry);
    } else if (reg.special && reg.special.kind === 'disaster') {
      lines.push(`大区灾厄: ${reg.special.name}（${reg.special.stage}）`);
      auditWeather(reg.special, lines.at(-1), 'macro', 'disaster_stage');
    }
  }

  const globalList = Array.isArray(snapshot.globalPhenomena) ? snapshot.globalPhenomena : [];
  if (globalList.length) {
    lines.push(`全大陆共鸣: ${globalList.map(g => `${g.name}${g.summary ? `（${g.summary}）` : ''}`).join('；')}`);
    globalList.forEach(g => {
      if (auditItems) auditWeather(g, `${g.name}${g.summary ? `（${g.summary}）` : ''}`, 'global',
        g.entry && weatherFixedGlobalVisible(g.entry, cel) ? 'fixed_cycle' : 'regional_brief');
      if (g && g.entry && g.entry.content && !triggeredEntries.some(e => e.name === g.name)) {
        triggeredEntries.push(g.entry);
      }
    });
  }

  if (snapshot.localSurprise && !loc.sanctuary && (!reg.special || reg.special.name !== snapshot.localSurprise.name)) {
    lines.push(`局部天象: ${snapshot.localSurprise.name}（${snapshot.localSurprise.summary}）`);
    auditWeather(snapshot.localSurprise, lines.at(-1), 'local');
    if (snapshot.localSurprise.entry && snapshot.localSurprise.entry.content && !triggeredEntries.some(e => e.name === snapshot.localSurprise.name)) {
      triggeredEntries.push(snapshot.localSurprise.entry);
    }
  }

  // Notable astronomical lines (filtered against mutedPool / disabled lorebook entries)
  const astroNotes = [];
  if (cel.eternalNight) astroNotes.push('阿斯塔利亚的永夜笼罩中');
  else if (cel.arcticWhiteNight) astroNotes.push('极北白夜浅暮（星穹与极光隐没）');
  else {
    if (cel.blueMoon.manaTide && !globalList.some(g => g.name === '魔力涨潮') && !isAstroHidden('魔力涨潮')) astroNotes.push('青月满月·全大陆魔力涨潮');
    if (cel.blueMoon.manaEbb && !globalList.some(g => g.name === '魔力落潮') && !isAstroHidden('魔力落潮')) astroNotes.push('青月新月·全大陆魔力落潮');
    if (cel.meteorStatus && !isAstroHidden('流星雨')) astroNotes.push(cel.meteorStatus);
    if ((cel.cometPeak || cel.cometDaylight) && !isAstroHidden('天帷大彗')) astroNotes.push(`天帷大彗:${cel.cometStatus}（暗金/琥珀/银蓝三色彗尾）`);
    if (cel.silverMoon.bowAndWingsWindow && t.periodId === 'night' && !isAstroHidden('弓与翼的霜辉')) astroNotes.push('银月弓与翼观测窗口');
    if (t.periodId === 'night' && reg.base.kind === 'clear') astroNotes.push('三轮明月外观:赤月琥珀红、银月霜白、青月冷翠');
    if (cel.skyClockWindow && !isAstroHidden('星钟归中')) astroNotes.push('星钟归中时刻');
    if (loc.ringHidden) astroNotes.push('极北圈内老银星环不可见');
  }
  if (astroNotes.length) {
    if (auditItems) {
      const names = ['魔力涨潮', '魔力落潮', '流星雨', '天帷大彗', '弓与翼的霜辉', '星钟归中'];
      for (const text of astroNotes) {
        const name = names.find(value => text.includes(value)) || (text.startsWith('银月弓与翼') ? '弓与翼的霜辉' : null);
        if (name) auditWeather({ name }, text, 'global', 'fixed_cycle');
      }
    }
    lines.push(`${provisional?'参考':''}星穹节点: ${astroNotes.join('；')}`);
  }

  const includeSubBrief = opt.subRegionBrief !== false;
  const subList = Array.isArray(reg.subRegions) ? reg.subRegions : [];
  if (includeSubBrief && subList.length > 1) {
    const curSubId = (snapshot.currentSubRegion && snapshot.currentSubRegion.id) || (loc && loc.subRegionId) || '';
    const subParts = subList
      .filter(sr => sr && sr.id !== curSubId)
      .map(sr => {
        const sp = sr.special && sr.special.kind !== 'mana' && !sr.special.isGlobalBanner ? `(${sr.special.name})` : '';
        return `${sr.name}:${sr.base ? sr.base.label : ''}${sp}`;
      });
    if (subParts.length) {
      lines.push(`本区各子区实况:${subParts.join('|')}`);
    }
  }

  // Default OFF in v1.5.2 unless player explicitly enables continentBrief
  const includeBrief = opt.continentBrief === true;
  const otherBriefs = includeBrief
    ? Object.values(snapshot.regions || {})
      .filter(r => r && r.id !== reg.id)
      .map(r => {
        const sp = r.special && r.special.kind !== 'mana' && !r.special.isGlobalBanner
          ? `(${r.special.name}${r.special.kind === 'disaster' ? '·灾厄' : ''})`
          : '';
        return `${r.shortName}:${r.base.label}${sp}`;
      })
    : [];
  if (otherBriefs.length) {
    lines.push(`全大陆此刻简况(仅他地传讯/远望参照勿播报):${otherBriefs.join('|')}`);
  }

  const bPair = parseBracketPair(opt.bracketPair);
  if (snapshot.chasedNames && snapshot.chasedNames.length) {
    lines.push(`寻象追寻中: ${snapshot.chasedNames.map(n => `${bPair.open}${n}${bPair.close}`).join('、')}(已加权,禁强降)`);
  }
  const realismMode = (opt.realismMode === 'realism') ? 'realism' : 'atmosphere';
  lines.push(realismMode === 'realism' ? REALISM_RULE_BETA : REALISM_RULE_ATMOSPHERE);
  lines.push(`天象格式: 天象名必须用${bPair.open}精确全名${bPair.close}括起，普通词禁加。`);
  const phenology = opt.phenology?.picked ?? (!opt.phenology?.sampled ? opt.phenology?.active?.[0] : null);
  const continued = opt.recentPhenomena?.has(phenology?.id) || false;
  const phenomenonText = formatPhenomenonForPrompt(phenology, continued, bPair);
  if (phenomenonText) {
    lines.push(phenomenonText, PHENOMENON_DIRECTOR_BOUNDARY);
    auditItems?.push({ domain: 'phenology', name: phenology.name, channel: opt.phenology?.picked ? 'random_pool' : 'phenology_context',
      probability: opt.phenology?.probabilities?.[phenology.id], weight: opt.phenology?.auditPickedWeight,
      text: `${phenomenonText}\n${PHENOMENON_DIRECTOR_BOUNDARY}` });
  }
  if(opt.phenology?.aftermathCue)lines.push(opt.phenology.aftermathCue);
  lines.push(STORY_YIELD_RULE, '</weather_current>');

  const recentLoreSet = opt.recentLoreNames instanceof Set
    ? opt.recentLoreNames
    : new Set(Array.isArray(opt.recentLoreNames) ? opt.recentLoreNames.map(String) : []);
  const fullDeliveredNames = [];

  const adjacent = new Set();
  for (const sr of includeSubBrief ? subList : []) {
    const entry = sr.special?.entry;
    if (!entry || sr.isHere || sr.id === loc.subRegionId || triggeredEntries.some(e => e.name === entry.name)) continue;
    adjacent.add(entry.name);
    triggeredEntries.push(entry);
  }
  if (triggeredEntries.length > 0) {
    lines.push('');
    lines.push('<weather_lore>');
    for (const e of triggeredEntries) {
      const trimmed = formatWeatherLoreForPrompt(e, adjacent.has(e.name) ? 'adjacent' : 'here');
      if (!trimmed) continue;
      if (recentLoreSet.has(e.name)) {
        lines.push(`续效：${bPair.open}${e.name}${bPair.close}仍在持续，沿用前文景象与设定。`);
      } else {
        lines.push(trimmed);
        fullDeliveredNames.push(e.name);
      }
      if (auditItems) {
        const existing = auditItems.find(row => row.domain === 'weather' && row.name === e.name);
        if (existing) existing.fragments.push(lines.at(-1));
        else auditWeather(e, lines.at(-1), 'adjacent', 'regional_brief');
      }
    }
    lines.push('</weather_lore>');
  }

  const ms = opt.memoShare;
  if (ms && ms.active && ms.name) {
    lines.push('');
    lines.push('<memo_page_shown>');
    const stamp = [ms.firstAt, ms.region, ms.groupName].filter(Boolean).join(' · ');
    if (ms.mode === 'image') {
      lines.push(`[旅途手账展示 · 页面快照图+文字对照] 玩家正翻开随身手账本中的「${ms.name}」一页${stamp ? `（${stamp}）` : ''}，并通过随附图片展示手账画面给你看。`);
      const cleanBody = String(ms.noteText || '').trim();
      if (cleanBody) {
        lines.push('手账该页笔迹原文（防贴纸/表情包遮挡补充核对）:');
        lines.push(cleanBody);
      }
      lines.push('[交互指引] 请结合随附手账截图里的贴纸/自制表情包/纸面排版视觉画面，以及上方完整手账文字原文，在故事中与递出手账的玩家自然互动，无需生硬复述系统标签。');
    } else {
      lines.push(`[旅途手账展示 · 纯文本页] 玩家当前正翻开随身手账本中的「${ms.name}」一页递给在场角色阅读${ms.crossSave ? '（跨越过往存档带来的珍贵回忆）' : ''}。`);
      if (stamp) lines.push(`页眉印记: ${stamp}`);
      lines.push('手账笔迹原文:');
      lines.push(String(ms.noteText || '').trim() || '（此页暂留空白，仅记下了该天象名）');
      lines.push('[交互指引] 在场角色若看到了翻开的日记页，请结合其中的年份地点、过往同伴或感触自然接话互动，无需生硬复述系统标签。');
    }
    lines.push('</memo_page_shown>');
    if (auditItems) {
      const start = lines.lastIndexOf('<memo_page_shown>');
      auditItems.push({ domain: 'base', name: ms.name, channel: 'memo_share', text: lines.slice(start).join('\n') });
    }
  }

  return { text: lines.join('\n'), fullDeliveredNames, ...(auditItems && { auditItems }),
    ...(!continued && phenology?.rule && phenomenonText ? {phenomenonFull: [phenology.id]} : {}) };
}

function buildPromptText(snapshot, extraOpts) {
  return buildPromptResult(snapshot, extraOpts).text;
}

function buildCompactSnapshot(snapshot) {
  if (!snapshot) return null;
  const compactRegions = {};
  for (const [id, r] of Object.entries(snapshot.regions || {})) {
    compactRegions[id] = {
      id: r.id,
      name: r.name,
      shortName: r.shortName,
      nx: r.nx,
      ny: r.ny,
      activeSubRegionId: r.activeSubRegionId || '',
      activeSubRegionName: r.activeSubRegionName || '',
      tempLabel: r.tempLabel,
      moistLabel: r.moistLabel,
      magicLabel: r.magicLabel || '平稳',
      axes: {
        tempOff: r.axes.tempOff,
        moistOff: r.axes.moistOff,
        magicOff: r.axes.magicOff,
        tempTier: r.axes.tempTier,
        moistTier: r.axes.moistTier,
        magicTier: r.axes.magicTier,
        effectiveTemp: r.axes.effectiveTemp,
        effectiveMoist: r.axes.effectiveMoist,
        effectiveMagic: r.axes.effectiveMagic,
        dTemp: r.axes.dTemp || 0,
        dMoist: r.axes.dMoist || 0,
        dMagic: r.axes.dMagic || 0
      },
      base: r.base,
      special: r.special ? {
        kind: r.special.kind,
        name: r.special.name,
        summary: r.special.summary,
        icon: r.special.icon,
        stage: r.special.stage || '',
        isGlobalBanner: Boolean(r.special.isGlobalBanner)
      } : null,
      candidates: (r.candidates || []).slice(0, 20),
      hasDisaster: r.hasDisaster,
      droughtWarn: r.droughtWarn,
      subRegions: Array.isArray(r.subRegions) ? r.subRegions.map(sr => ({
        id: sr.id,
        name: sr.name,
        notes: sr.notes || '',
        tempLabel: sr.tempLabel || '',
        moistLabel: sr.moistLabel || '',
        magicLabel: sr.magicLabel || '平稳',
        axes: sr.axes ? {
          effectiveTemp: sr.axes.effectiveTemp,
          effectiveMoist: sr.axes.effectiveMoist,
          effectiveMagic: sr.axes.effectiveMagic
        } : null,
        base: sr.base,
        special: sr.special ? {
          kind: sr.special.kind,
          name: sr.special.name,
          summary: sr.special.summary,
          icon: sr.special.icon || '',
          ...(sr.special.stage ? {stage:sr.special.stage} : {}),
          isGlobalBanner: Boolean(sr.special.isGlobalBanner)
        } : null,
        isHere: Boolean(sr.isHere)
      })) : undefined,
      todayPeriods: r.todayPeriods,
      forecast: r.forecast
    };
  }
  return {
    version: snapshot.version,
    time: snapshot.time,
    timeSource:snapshot.timeSource,
    timeProvisional:snapshot.timeProvisional,
    celestial: snapshot.celestial,
    upcomingCelestial: snapshot.upcomingCelestial,
    hiddenLoreNames: Array.isArray(snapshot.hiddenLoreNames) ? snapshot.hiddenLoreNames : [],
    location: {
      raw: snapshot.location.raw,
      regionId: snapshot.location.regionId,
      regionName: snapshot.location.region.name,
      subRegionId: snapshot.location.subRegionId || '',
      ...(snapshot.location.explicitSubRegionId?{explicitSubRegionId:snapshot.location.explicitSubRegionId}:{}),
      ...(snapshot.location.landmark?{landmark:snapshot.location.landmark,isCustomSettlement:snapshot.location.isCustomSettlement}:{}),
      sanctuary: snapshot.location.sanctuary ? {
        name: snapshot.location.sanctuary.name,
        desc: snapshot.location.sanctuary.desc
      } : null,
      isOutdoor: snapshot.location.isOutdoor,
      isMaritime: snapshot.location.isMaritime,
      ringHidden: snapshot.location.ringHidden,
      microTags: snapshot.location.microTags
    },
    ...(snapshot.environment ? { environment: {
      schemaVersion: snapshot.environment.schemaVersion,
      ecology: snapshot.environment.ecology,
      anomalies: snapshot.environment.anomalies,
      extraAxes: snapshot.environment.extraAxes,
      subRegionWeather: snapshot.environment.subRegionWeather,
      localSurpriseKind: snapshot.environment.localSurpriseKind,
      seed: snapshot.environment.seed,
      location: snapshot.environment.location,
      time: snapshot.environment.time,
      timeSource:snapshot.environment.timeSource,
      timeProvisional:snapshot.environment.timeProvisional,
      axes: snapshot.environment.axes,
      weather: snapshot.environment.weather,
      hasDisaster: snapshot.environment.hasDisaster,
      specialKind: snapshot.environment.specialKind,
      ...(snapshot.environment.disasterStage ? {disasterStage:snapshot.environment.disasterStage} : {}),
      ...(Number.isFinite(snapshot.environment.weatherSafetyDelta) ? {weatherSafetyDelta:snapshot.environment.weatherSafetyDelta} : {}),
      ...(snapshot.environment.weatherEffects?.length ? {weatherEffects:snapshot.environment.weatherEffects} : {}),
      droughtWarn: snapshot.environment.droughtWarn,
      celestial: snapshot.environment.celestial,
      forecastNextKind: snapshot.environment.forecastNext?.[0]?.weather?.kind || snapshot.environment.forecastNextKind || ''
    } } : {}),
    disasters: snapshot.disasters,
    eternalNight: snapshot.eternalNight,
    globalPhenomena: Array.isArray(snapshot.globalPhenomena) ? snapshot.globalPhenomena.map(g => ({ name: g.name, kind: g.kind, icon: g.icon, summary: g.summary, tagLabel: g.tagLabel })) : [],
    ascension: snapshot.ascension || { active: false },
    isWeatherMage: Boolean(snapshot.isWeatherMage),
    hasMageBias: Boolean(snapshot.hasMageBias),
    effectiveMageBias: snapshot.effectiveMageBias || { temp: 0, moist: 0, magic: 0 },
    chasedNames: Array.isArray(snapshot.chasedNames) ? snapshot.chasedNames : [],
    chasePins: Array.isArray(snapshot.chasePins) ? snapshot.chasePins : [],
    localSurprise: snapshot.localSurprise ? {
      kind: snapshot.localSurprise.kind,
      name: snapshot.localSurprise.name,
      summary: snapshot.localSurprise.summary
    } : null,
    regions: compactRegions
  };
}

function buildThinFloorRecord(snapshot, { msgId, phenomenaPicked, creaturePicked, creatureScene, domains, safetyState, encounterBand } = {}) {
  const compact=buildCompactSnapshot(snapshot);
  const sourceEnvironment=compact?.environment||{};
  const environment=Object.fromEntries(['schemaVersion','seed','location','time','timeSource','timeProvisional','axes','ecology','weather','celestial','hasDisaster','specialKind','disasterStage','weatherEffects','weatherSafetyDelta','extraAxes','anomalies','localSurpriseKind','droughtWarn','forecastNextKind']
    .filter(key=>sourceEnvironment[key]!==undefined).map(key=>[key,sourceEnvironment[key]]));
  if(environment.extraAxes)environment.extraAxes=Object.fromEntries(Object.entries(environment.extraAxes).filter(([key])=>!['tempOff','moistOff','magicOff'].includes(key)));
  const thin={ thinVersion:2, msgId, snapshot:compact?{
    version:compact.version,time:compact.time,timeSource:compact.timeSource,timeProvisional:compact.timeProvisional,location:compact.location,environment,
    celestial:compact.celestial,hasDisaster:compact.environment?.hasDisaster,specialKind:compact.environment?.specialKind,
    localSurprise:compact.localSurprise,seed:snapshot?.seed ?? compact.environment?.seed
  }:null };
  const sourceRegion=snapshot?.currentRegion || snapshot?.regions?.[compact?.location?.regionId];
  const special=(snapshot?.currentSubRegion || sourceRegion?.subRegions?.find(row=>row.id===compact?.location?.subRegionId) || sourceRegion)?.special;
  const sp=snapshot?.sp ?? special?.name, ls=snapshot?.ls ?? snapshot?.localSurprise?.name;
  if(typeof sp==='string'&&sp)thin.sp=sp;
  if(typeof ls==='string'&&ls)thin.ls=ls;
  if(phenomenaPicked?.length)thin.phenomenaPicked=[...phenomenaPicked];
  if(creaturePicked?.length)thin.creaturePicked=[...creaturePicked];
  if(creatureScene)thin.creatureScene=creatureScene;
  if(domains)thin.domains=domains;
  if(safetyState)thin.safetyState=safetyState;
  if(Number.isInteger(encounterBand) && encounterBand >= 0 && encounterBand <= 3)thin.encounterBand=encounterBand;
  return thin;
}

function saveWeatherToChat(host, msgId, snapshot, prepareCreature, onPhenology, readSilentCreature, turn) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.getVariables !== 'function' || (typeof h.insertOrAssignVariables !== 'function' && typeof h.replaceVariables !== 'function')) return false;

  const memoShare = loadMemoShare(h);
  const realismMode = loadRealismMode(h);
  const pureChassisMode = loadPureChassisMode(h);
  const bracketPair = loadWeatherBracket(h);
  const continentBrief = loadContinentBrief(h);
  const subRegionBrief = loadSubRegionBrief(h);
  let chatVars = {};
  try { chatVars = h.getVariables({ type: 'chat' }) || {}; } catch (e) { chatVars = {}; }

  // Store new history as a capped array. TavernHelper deep-merges objects, so
  // deleting old object keys (or writing null tombstones) still leaves dead keys
  // growing forever. Arrays are scalar-replaced by the host and remain bounded.
  const allHistory = readWeatherHistory(chatVars);
  const priorSameFloor = msgId == null ? null : allHistory.find(row => Number(row.msgId) === Number(msgId));
  let history = allHistory.filter(row => msgId == null || Number(row.msgId) < Number(msgId));
  const recentLoreNames = collectRecentFullLoreNames(history, msgId);
  const evaluated = turn?.evaluate(history, chatVars);
  const fallbackSafety = evaluated?.resolvedSnapshot ? null : resolveTurnSafety(environmentOf(snapshot),history,msgId == null ? null : Number(msgId));
  snapshot = evaluated?.resolvedSnapshot ?? (fallbackSafety ? {...snapshot,environment:fallbackSafety.view} : snapshot);
  const compact = buildCompactSnapshot(snapshot);
  const safetyState = evaluated?.safetyState ?? fallbackSafety?.state;
  const creature = evaluated ? evaluated.outputs.creature : pureChassisMode
    ? { enabled: true, unlocked: chatVars[VAR_CREATURE_CODEX] || {}, ...readSilentCreature?.(chatVars), promptText: '' }
    : prepareCreature?.(history, chatVars[VAR_CREATURE_CODEX] || {}, chatVars);
  const phenology = evaluated ? evaluated.outputs.phenology
    : evaluatePhenology({...snapshot,encounterBand:creature?.pickedId?creature.encounterBand ?? 0:0},history);
  let reduced;
  const promptRes = buildPromptResult(snapshot, {
    pureChassisMode,
    memoShare,
    realismMode,
    bracketPair,
    continentBrief,
    subRegionBrief,
    recentLoreNames,
    recentPhenomena: recentPoolIds(history, msgId, 'phenomenonFull'),
    auditInjection: turn?.auditInjection,
    phenology
  });
  const promptText = promptRes.text;

  let pendingFloor;
  if (msgId != null && isFinite(Number(msgId))) {
    const id = Number(msgId);
    const prior = history.find(item => Number(item.msgId) === id) || priorSameFloor;
    const sameScene = creature?.scene && creature.scene.key === prior?.creatureScene?.key;
    const creaturePicked = creature?.pickedId ? [creature.pickedId]
      : sameScene || !creature?.enabled ? prior?.creaturePicked || [] : [];
    history = history.filter(item => Number(item.msgId) !== id);
    const floor = { ...buildThinFloorRecord(snapshot, { msgId:id, phenomenaPicked:phenology?.picked?.id?[phenology.picked.id]:[], creaturePicked,
      creatureScene:creature?.scene, safetyState, encounterBand:creature?.encounterBand ?? 0, domains:evaluated?.outputs ? Object.fromEntries(Object.entries(evaluated.outputs).map(([key,value])=>[key,{picked:value?.picked?.id || value?.pickedId || null}])) : undefined }),
      ...(phenology?.crossTickEffects?.length?{crossTickEffects:phenology.crossTickEffects}:{}),
      loreFull:promptRes.fullDeliveredNames };
    if (promptRes.phenomenonFull) floor.phenomenonFull = promptRes.phenomenonFull;
    if (creature?.revealedId) floor.creatureRevealed = creature.revealedId;
    if(prior?.generated){
      floor.generated=true;
      for(const [domain,key] of [['creature','companion'],['material','wake']]){
        const receipt=prior.domains?.[domain]?.[key];
        if(receipt&&floor.domains)floor.domains[domain]={...floor.domains[domain],[key]:receipt};
      }
    }
    pendingFloor = floor;
    history.push(floor);
    history.sort((a, b) => Number(a.msgId) - Number(b.msgId));
    history = history.slice(-120);
  }

  const injectObj = {
    v: snapshot.version,
    at: new Date().toISOString(),
    msgId: msgId,
    text: promptText
  };

  try {
    const creatureText = creature?.promptText ? `${creature.promptText}\n${STORY_YIELD_RULE}` : '';
    const injectionPatch = evaluated ? turn.project(evaluated, {
      weather: { text: promptText, meta: { v: injectObj.v, at: injectObj.at } },
      creature: creatureText,
      material: evaluated?.outputs?.material || { promptText: '' },
      floor:pendingFloor,
      weatherAuditItems: promptRes.auditItems
    }) : {
      [VAR_INJECT]: injectObj,
      ...(creature ? { [VAR_CREATURE_INJECT]: { msgId, text: creatureText } } : {})
    };
    if(evaluated){
      reduced = turn.reduce(evaluated,chatVars);
      if(pendingFloor)for(const [domain,row] of Object.entries(reduced?.floors||{})) {
        pendingFloor.domains ||= {};
        pendingFloor.domains[domain] = {...pendingFloor.domains[domain],...row};
      }
    }
    const patch = {
      [VAR_STATE]: compact,
      [VAR_HISTORY]: history,
      ...(creature ? {
        [VAR_CREATURE_CODEX]: creature.unlocked,
        ...(creature.events ? { [CREATURE_JOURNAL_KEY]: creature.events } : {})
      } : {}),
      ...reduced?.patch,
      ...injectionPatch
    };
    const finalPatch = turn?.finalizePatch?.(patch, msgId);
    if (finalPatch && typeof finalPatch === 'object') Object.assign(patch, finalPatch);
    createChatVarVault(h).host.insertOrAssignVariables(patch, { type: 'chat' });
    turn?.afterCommit?.();
  } catch (e) {
    if (turn) throw e;
    return false;
  }
  if(onPhenology) {
    const notify=()=>onPhenology(phenology);
    if(typeof h.afterAstariaChatCommit==='function')h.afterAstariaChatCommit(notify);
    else notify();
  }
  return true;
}

function readWeatherHistory(chatVars) {
  const history = chatVars?.[VAR_HISTORY];
  if (Array.isArray(history)) return history.filter(item => item && item.snapshot && item.msgId != null);
  if (!history || typeof history !== 'object') return [];
  return Object.entries(history).map(([key, snapshot]) => ({ msgId: Number(key), snapshot }))
    .filter(item => Number.isFinite(item.msgId) && item.snapshot);
}

function readWeatherForFloor(host, msgId) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.getVariables !== 'function') return null;
  try {
    const chatVars = h.getVariables({ type: 'chat' }) || {};
    const history = chatVars[VAR_HISTORY];
    if (msgId != null && Array.isArray(history)) {
      const hit = history.find(item => item && Number(item.msgId) === Number(msgId) && item.snapshot);
      if (hit) return hit.snapshot;
    } else if (msgId != null && history && typeof history === 'object' && history[String(msgId)]) {
      return history[String(msgId)] || null;
    }
    return chatVars[VAR_STATE] || null;
  } catch (e) {
    return null;
  }
}

/**
 * Ensure the constant EJS bridge slots exist in a dedicated lightweight global worldbook,
 * modeled cleanly after 冒险团面板 (party_panel.js) so players only need 1-click import!
 */
async function ensureWeatherBridgeWorldbook(host) {
  return createInjectionRegistry().ensureBridgeWorldbookSlots(host || globalThis);
}

function loadCodex(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    if (typeof h.getVariables === 'function') {
      const cv = h.getVariables({ type: 'chat' }) || {};
      const c = cv[VAR_CODEX];
      if (c && typeof c === 'object' && c.unlocked && typeof c.unlocked === 'object') {
        const unlocked = Object.fromEntries(Object.entries(c.unlocked).filter(([, value]) => value != null));
        return Object.assign({}, c, { unlocked });
      }
    }
  } catch (e) { /* ignore */ }
  return { unlocked: {} };
}

function stripNonNarrativeBlocks(text) {
  return String(text || '')
    .replace(/<(recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|weather_current|weather_lore|details|summary)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    // Streaming responses can end inside a non-narrative block. Drop from
    // the opening tag to EOF rather than allowing hidden CoT to unlock lore.
    .replace(/<(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|weather_current|weather_lore|details|summary)\b[^>]*>[\s\S]*$/i, ' ');
}

function readNarrativeStoryBody(rawText) {
  const raw = String(rawText || '');
  if (!raw) return '';
  const gametxtMatches = [];
  const gmRe = /<gametxt\b[^>]*>([\s\S]*?)<\/gametxt>/gi;
  let gm;
  while ((gm = gmRe.exec(raw)) !== null) {
    if (gm[1]) gametxtMatches.push(gm[1]);
  }
  const source = gametxtMatches.length ? gametxtMatches.join('\n') : raw;
  return stripNonNarrativeBlocks(source).trim();
}

function extractNarrativeBodyForCodex(rawText) {
  return readNarrativeStoryBody(rawText).replace(/(?:没有|未出现|并未|不是|不可能|不会出现|绝不会|禁止出现)[^。！？\n]{0,22}/g, ' ').trim();
}

// Signal matching needs recent story text, not tool/system messages or injected reasoning.
function readRecentSignalChat(source, msgId) {
  const rows = Array.isArray(source) ? source : source == null ? [] : [source];
  return rows.filter(row => {
    if (typeof row === 'string') return true;
    if (!row || row.is_system || (row.role && !['user','assistant'].includes(row.role))) return false;
    const floor = row.message_id ?? row.msgId ?? row.id;
    return floor == null || msgId == null || Number(floor) <= msgId;
  }).slice(-2).map(row => readNarrativeStoryBody(typeof row === 'string' ? row
    : row.message ?? row.mes ?? row.text ?? row.content)).filter(Boolean);
}

function formatSnapshotTimestamp(t) {
  if (!t) return '';
  const eraPart = t.era ? `${t.era}纪元` : '';
  const yearPart = t.year ? `${t.year}年` : '';
  return `${eraPart}${yearPart}${t.month}月${t.day}日 [${t.periodLabel}]`;
}

function parsePresentVal(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0 || v == null) return false;
  const s = String(v).trim();
  if (!s) return null;
  if (/^(?:是|在场|同行|在队|跟随|true|yes|1|在身旁|身旁)$/i.test(s)) return true;
  if (/^(?:否|不在场|不在|离开|离线|缺席|未同行|false|no|0)$/i.test(s)) return false;
  return null;
}

function capturePresentCharacters(statData, aiTexts) {
  const out = [];
  const seen = new Set();
  const pushChar = (name, mood) => {
    const clean = String(name || '').trim();
    if (!clean || clean.length > 22 || /^(?:无|暂无|未知|null|undefined|主角)$/i.test(clean)) return;
    if (seen.has(clean)) return;
    seen.add(clean);
    const cleanMood = String(mood || '').replace(/\s+/g, ' ').trim();
    out.push({ name: clean, mood: cleanMood });
  };

  if (statData && typeof statData === 'object') {
    const world = statData.世界 || {};
    const directList = world.当前在场 || world.在场角色 || statData.当前在场 || statData.在场角色 || statData.同行角色;
    if (Array.isArray(directList)) {
      directList.forEach(it => {
        if (typeof it === 'string') pushChar(it, '');
        else if (it && typeof it === 'object') {
          const nm = it.姓名 || it.名字 || it.名称 || it.name;
          const md = it.心理 || it.心理想法 || it.内心想法 || it.当前想法 || it.想法 || it.心境 || it.感想 || it.情绪 || '';
          pushChar(nm, md);
        }
      });
    } else if (typeof directList === 'string' && directList.trim()) {
      directList.split(/[、，,|｜\s]+/).forEach(x => pushChar(x, ''));
    }

    const SKIP_ROOTS = new Set(['世界', '事件', '新闻', '天气', '主角', '系统', '背包', '物品栏', '技能', '任务']);
    const PRESENCE_KEYS = ['在场', '是否在场', '当前在场', '同行', '在队', '在身边', 'present', 'isPresent', 'inScene'];
    const MOOD_KEYS = ['心理感想', '内心想法', '当前想法', '心理', '想法', '心境', '感想', '情绪', '印象', '对主角想法', '态度', 'thought', 'mood'];

    const scanObj = (obj, keyHint, depth) => {
      if (!obj || typeof obj !== 'object' || depth > 4) return;
      if (Array.isArray(obj)) {
        obj.forEach(item => scanObj(item, '', depth + 1));
        return;
      }
      // Check if this object itself represents a character record
      let presentFlag = null;
      for (const pk of PRESENCE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(obj, pk)) {
          presentFlag = parsePresentVal(obj[pk]);
          break;
        }
      }
      const charName = obj.姓名 || obj.名字 || obj.名称 || (presentFlag !== null ? keyHint : '');
      if (charName && presentFlag === true) {
        let moodVal = '';
        for (const mk of MOOD_KEYS) {
          if (obj[mk] && typeof obj[mk] !== 'object') {
            moodVal = String(obj[mk]);
            break;
          }
        }
        pushChar(charName, moodVal);
        return;
      }
      if (presentFlag === false) return;

      for (const k of Object.keys(obj)) {
        if (depth === 0 && SKIP_ROOTS.has(k)) continue;
        const child = obj[k];
        if (child && typeof child === 'object') {
          scanObj(child, k, depth + 1);
        }
      }
    };
    scanObj(statData, '', 0);
  }

  // Fallback: inspect latest AI <tp> companion hint if present (e.g. "同行: ...")
  if (out.length === 0 && Array.isArray(aiTexts) && aiTexts[0]) {
    const tpM = String(aiTexts[0]).match(/<tp\b[^>]*>([\s\S]*?)<\/tp>/i);
    if (tpM && tpM[1]) {
      const compM = tpM[1].match(/(?:在场|同行(?:角色)?)\s*[:：]\s*([^\n|｜<>]{1,60})/);
      if (compM && compM[1]) {
        compM[1].split(/[、，,]+/).forEach(x => pushChar(x, ''));
      }
    }
  }

  return {
    characters: out,
    summaryText: out.map(c => c.mood ? `${c.name}（${c.mood}）` : c.name).join('、')
  };
}

function extractStorySnippetForMemo(aiTexts, phenomName) {
  const raw = Array.isArray(aiTexts) ? String(aiTexts[0] || '') : String(aiTexts || '');
  if (!raw) return '';
  const body = extractNarrativeBodyForCodex(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (!body) return '';

  const rawSents = body.split(/(?<=[。！？…”」])\s*\n+|\n+/).map(s => s.trim()).filter(s => s.length >= 6);
  const sents = [];
  rawSents.forEach(block => {
    block.split(/(?<=[。！？])/).forEach(s => {
      const clean = s.trim();
      if (clean.length >= 8 && !/^变量更新|^状态栏|^---|^<Update/i.test(clean)) sents.push(clean);
    });
  });
  if (!sents.length) return body.slice(0, 140);

  const picked = [];
  const addUnique = s => { if (s && !picked.includes(s)) picked.push(s); };
  if (phenomName) {
    sents.filter(s => s.includes(phenomName)).slice(0, 2).forEach(addUnique);
  }
  const quotes = sents.filter(s => /[“「].{4,}[”」]/.test(s));
  if (quotes.length) addUnique(quotes[0]);
  if (picked.length < 2) {
    const mid = sents.find(s => s.length >= 16 && s.length <= 120) || sents[0];
    addUnique(mid);
  }
  return picked.slice(0, 3).join('\n');
}

const FAV_MEMES_KEY = '__astaria_weather_fav_memes__';
const MEMO_VAULT_KEY = '__astaria_weather_memo_vault__';
const BLACKLIST_KEY = '__astaria_weather_blacklist__';
const MUTED_POOL_KEY = '__astaria_weather_muted_pool__';
const POOL_POLICY_KEY = '__astaria_weather_pool_policy__';

function getBridgeLocalStorage(host) {
  return resolveAstariaStorage(host);
}

function loadBlacklist(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const st = getBridgeLocalStorage(h);
  try {
    const raw = st ? st.getItem(BLACKLIST_KEY) : null;
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return Array.from(new Set(arr.map(x => String(x || '').trim()).filter(Boolean)));
    }
  } catch (e) { /* ignore */ }
  return Array.isArray(h.__awBlacklistMem) ? h.__awBlacklistMem.slice() : [];
}

function saveBlacklist(host, list) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const clean = Array.from(new Set((Array.isArray(list) ? list : []).map(x => String(x || '').trim()).filter(Boolean))).slice(0, 120);
  h.__awBlacklistMem = clean;
  const st = getBridgeLocalStorage(h);
  if (st) {
    try { st.setItem(BLACKLIST_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ }
  }
  return clean;
}

function toggleBlacklist(host, name) {
  const cleanName = String(name || '').trim();
  const cur = loadBlacklist(host);
  if (!cleanName) return { items: cur, blacklisted: false };
  const exists = cur.includes(cleanName);
  const next = exists ? cur.filter(x => x !== cleanName) : cur.concat(cleanName);
  return { items: saveBlacklist(host, next), blacklisted: !exists };
}

function clearBlacklist(host) {
  return saveBlacklist(host, []);
}

function loadMutedPool(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const st = getBridgeLocalStorage(h);
  try {
    const raw = st ? st.getItem(MUTED_POOL_KEY) : null;
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return Array.from(new Set(arr.map(x => String(x || '').trim()).filter(Boolean)));
    }
  } catch (e) { /* ignore */ }
  return Array.isArray(h.__awMutedPoolMem) ? h.__awMutedPoolMem.slice() : [];
}

function saveMutedPool(host, list) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const clean = Array.from(new Set((Array.isArray(list) ? list : []).map(x => String(x || '').trim()).filter(Boolean))).slice(0, 200);
  h.__awMutedPoolMem = clean;
  const st = getBridgeLocalStorage(h);
  if (st) {
    try { st.setItem(MUTED_POOL_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ }
  }
  return clean;
}

function toggleMutedPool(host, name) {
  const cleanName = String(name || '').trim();
  const cur = loadMutedPool(host);
  if (!cleanName) return { items: cur, muted: false };
  const exists = cur.includes(cleanName);
  const next = exists ? cur.filter(x => x !== cleanName) : cur.concat(cleanName);
  return { items: saveMutedPool(host, next), muted: !exists };
}

function clearMutedPool(host) {
  return saveMutedPool(host, []);
}

function loadPoolPolicy(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const st = getBridgeLocalStorage(h);
  const def = { unlockedMode: 'downweight', hideSeenOnMap: false };
  const normalize = o => ({
    unlockedMode: o.unlockedMode === 'normal' || o.unlockedMode === 'mute' ? o.unlockedMode : def.unlockedMode,
    hideSeenOnMap: Boolean(o.hideSeenOnMap)
  });
  try {
    const raw = st ? st.getItem(POOL_POLICY_KEY) : null;
    if (raw) {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        return normalize(o);
      }
    }
  } catch (e) { /* ignore */ }
  return (h.__awPoolPolicyMem && typeof h.__awPoolPolicyMem === 'object') ? normalize(h.__awPoolPolicyMem) : def;
}

function savePoolPolicy(host, patch) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cur = loadPoolPolicy(h);
  const src = patch && typeof patch === 'object' ? patch : {};
  const next = {
    unlockedMode: (src.unlockedMode === 'downweight' || src.unlockedMode === 'mute' || src.unlockedMode === 'normal') ? src.unlockedMode : cur.unlockedMode,
    hideSeenOnMap: typeof src.hideSeenOnMap === 'boolean' ? src.hideSeenOnMap : cur.hideSeenOnMap
  };
  h.__awPoolPolicyMem = next;
  const st = getBridgeLocalStorage(h);
  if (st) {
    try { st.setItem(POOL_POLICY_KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
  }
  return next;
}

function loadFavoriteMemes(host) {
  const st = getBridgeLocalStorage(host);
  if (!st) return [];
  try {
    const raw = st.getItem(FAV_MEMES_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(x => x && x.id && x.src).map(x => ({
      id: String(x.id),
      src: String(x.src),
      label: String(x.label || '常用表情包').slice(0, 32),
      addedAt: Number(x.addedAt) || 0
    }));
  } catch (e) {
    return [];
  }
}

function addFavoriteMeme(host, dataUrl, label) {
  const st = getBridgeLocalStorage(host);
  const src = String(dataUrl || '').trim();
  if (!st || !src || !/^(?:data:image\/|https?:\/\/|\/)/i.test(src)) return null;
  const cur = loadFavoriteMemes(host);
  const sig = src.slice(0, 120) + ':' + src.length;
  const dup = cur.find(x => (x.src.slice(0, 120) + ':' + x.src.length) === sig);
  if (dup) return dup;
  const item = {
    id: `fav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    src: src.slice(0, 4200000),
    label: String(label || '常用表情包').slice(0, 32),
    addedAt: Date.now()
  };
  const next = [item].concat(cur).slice(0, 36);
  try {
    st.setItem(FAV_MEMES_KEY, JSON.stringify(next));
    return item;
  } catch (e) {
    // If localStorage quota is tight, drop oldest item and retry once
    try {
      st.setItem(FAV_MEMES_KEY, JSON.stringify(next.slice(0, Math.max(1, next.length - 4))));
      return item;
    } catch (e2) {
      return null;
    }
  }
}

function removeFavoriteMeme(host, favId) {
  const st = getBridgeLocalStorage(host);
  const id = String(favId || '').trim();
  if (!st || !id) return [];
  const next = loadFavoriteMemes(host).filter(x => x.id !== id);
  try { st.setItem(FAV_MEMES_KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
  return next;
}

function resolveSaveVaultKey(host, saveLabel) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const lbl = String(saveLabel || '阿斯塔利亚存档').trim() || '阿斯塔利亚存档';
  try {
    const ctx = h.SillyTavern && typeof h.SillyTavern.getContext === 'function' ? h.SillyTavern.getContext() : null;
    if (ctx && ctx.chatId) return `${lbl}::${String(ctx.chatId)}`;
  } catch (e) { /* ignore */ }
  return lbl;
}

function listMemoVaultSnapshots(host) {
  const st = getBridgeLocalStorage(host);
  if (!st) return [];
  try {
    const raw = st.getItem(MEMO_VAULT_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(x => x && x.key && x.data).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch (e) {
    return [];
  }
}

function saveMemoVaultSnapshot(host, saveLabel, memoBook) {
  const st = getBridgeLocalStorage(host);
  if (!st || !memoBook || typeof memoBook !== 'object') return false;
  const entries = memoBook.entries || {};
  const order = Array.isArray(memoBook.order) ? memoBook.order : Object.keys(entries);
  const stickers = Array.isArray(memoBook.stickers) ? memoBook.stickers : [];
  const groups = memoBook.groups || {};
  const noteCount = order.filter(n => entries[n] && String(entries[n].note || '').trim()).length;
  const pinCount = order.filter(n => entries[n] && entries[n].pinned).length;
  if (noteCount === 0 && stickers.length === 0 && pinCount === 0 && Object.keys(groups).length === 0) return false;

  const key = resolveSaveVaultKey(host, saveLabel);
  const lbl = String(saveLabel || '阿斯塔利亚存档').trim() || '阿斯塔利亚存档';
  // Keep lightweight vault copy (strip oversized inline image blobs if favId exists; cap raw image size)
  const liteStickers = stickers.map(s => {
    const ns = normalizeSticker(s);
    if (!ns) return null;
    if (ns.favId) return Object.assign({}, ns, { src: '' });
    return ns;
  }).filter(Boolean);
  const item = {
    key,
    saveLabel: lbl,
    updatedAt: Date.now(),
    entryCount: order.length,
    noteCount,
    stickerCount: liteStickers.length,
    data: { v: 2, title: `《${lbl}的旅程》`, entries, order, groups, stickers: liteStickers }
  };
  const existing = listMemoVaultSnapshots(host).filter(x => x.key !== key);
  const next = [item].concat(existing).slice(0, 12);
  try {
    st.setItem(MEMO_VAULT_KEY, JSON.stringify(next));
    return true;
  } catch (e) {
    try {
      st.setItem(MEMO_VAULT_KEY, JSON.stringify(next.slice(0, 4)));
      return true;
    } catch (e2) { return false; }
  }
}

function normalizeSticker(st) {
  if (!st || typeof st !== 'object') return null;
  const kindRaw = String(st.kind || '').trim();
  const srcRaw = String(st.src || '').trim();
  const favIdRaw = String(st.favId || '').trim();
  const emoji = String(st.emoji || '').trim();
  const hasValidSrc = /^(?:data:image\/|https?:\/\/|\/)/i.test(srcRaw);
  const isImg = (kindRaw === 'image' || (!kindRaw && (hasValidSrc || favIdRaw))) && (hasValidSrc || Boolean(favIdRaw));
  if (isImg) {
    const x = Number(st.xPct);
    const y = Number(st.yPct);
    const sz = Number(st.size);
    const bh = Number(st.boxH);
    const rot = Number(st.rot);
    const zi = Number(st.zIndex);
    return {
      id: String(st.id || (`stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)),
      kind: 'image',
      emoji: String(emoji || '🖼️').slice(0, 24),
      src: hasValidSrc ? srcRaw.slice(0, 4200000) : '',
      favId: favIdRaw.slice(0, 48),
      label: String(st.label || '表情包').slice(0, 32),
      color: '',
      target: String(st.target || 'desk'),
      xPct: isFinite(x) ? Math.max(2, Math.min(96, x)) : 50,
      yPct: isFinite(y) ? Math.max(2, Math.min(96, y)) : 50,
      size: isFinite(sz) ? Math.max(24, Math.min(520, sz)) : 84,
      boxH: isFinite(bh) && bh > 0 ? Math.max(24, Math.min(520, bh)) : 0,
      rot: isFinite(rot) ? Math.max(-180, Math.min(180, rot)) : 0,
      zIndex: isFinite(zi) ? Math.max(1, Math.min(999, Math.round(zi))) : 10
    };
  }
  if (!emoji) return null;
  const x = Number(st.xPct);
  const y = Number(st.yPct);
  const sz = Number(st.size);
  const bw = Number(st.boxW);
  const bh = Number(st.boxH);
  const rot = Number(st.rot);
  const zi = Number(st.zIndex);
  const inferredKind = kindRaw === 'text' ? 'text' : (Array.from(emoji).length > 3 || /[a-zA-Z0-9\u4e00-\u9fa5]/.test(emoji) ? 'text' : 'emoji');
  return {
    id: String(st.id || (`stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)),
    kind: inferredKind,
    emoji: emoji.slice(0, 120),
    src: '',
    favId: '',
    label: String(st.label || '').slice(0, 32),
    color: String(st.color || '').slice(0, 32),
    target: String(st.target || 'desk'),
    xPct: isFinite(x) ? Math.max(2, Math.min(96, x)) : 50,
    yPct: isFinite(y) ? Math.max(2, Math.min(96, y)) : 50,
    size: isFinite(sz) ? Math.max(8, Math.min(160, sz)) : (inferredKind === 'text' ? 18 : 26),
    boxW: isFinite(bw) && bw > 0 ? Math.max(48, Math.min(560, bw)) : 0,
    boxH: isFinite(bh) && bh > 0 ? Math.max(20, Math.min(420, bh)) : 0,
    rot: isFinite(rot) ? Math.max(-180, Math.min(180, rot)) : 0,
    zIndex: isFinite(zi) ? Math.max(1, Math.min(999, Math.round(zi))) : 10
  };
}

function exportMemoDiaryText(memoBook, saveLabel, optsExp) {
  const opts = optsExp || {};
  const includeImgData = opts.includeImages !== false;
  const mb = memoBook || { entries: {}, order: [], groups: {}, stickers: [] };
  const titleLabel = String(saveLabel || '阿斯塔利亚存档').trim() || '阿斯塔利亚存档';
  const order = Array.isArray(mb.order) ? mb.order : Object.keys(mb.entries || {});
  const entries = mb.entries || {};
  const groups = (mb.groups && typeof mb.groups === 'object') ? mb.groups : {};
  const favMap = {};
  if (opts.host) {
    loadFavoriteMemes(opts.host).forEach(f => { favMap[f.id] = f.src; });
  }
  const stickers = (Array.isArray(mb.stickers) ? mb.stickers.map(normalizeSticker).filter(Boolean) : []).map(s => {
    if (s.kind !== 'image') return s;
    const resolvedSrc = s.src || (s.favId && favMap[s.favId]) || '';
    if (!includeImgData && resolvedSrc.startsWith('data:image/')) {
      return Object.assign({}, s, { src: '' });
    }
    if (includeImgData && !s.src && resolvedSrc) {
      return Object.assign({}, s, { src: resolvedSrc });
    }
    return s;
  });
  const annotatedCount = order.filter(n => entries[n] && String(entries[n].note || '').trim()).length;
  const pinnedCount = order.filter(n => entries[n] && entries[n].pinned).length;
  const nowStr = new Date().toISOString().slice(0, 10);

  const lines = [
    '══════════════════════════════════════════════',
    `《${titleLabel}的天象日记》`,
    `阿斯塔利亚 · 旅途天象手札档案`,
    `导出日期：${nowStr} ｜ 收录条目：${order.length} 项 ｜ 已题记感触：${annotatedCount} 篇 ｜ 置顶：${pinnedCount} ｜ 贴纸：${stickers.length} 枚`,
    '提示：本文件可用任意记事本直接阅读，也可在新存档/新对话的天象手札「提取 / 同步」中完整还原（含分区、置顶与贴纸）。',
    '══════════════════════════════════════════════',
    ''
  ];

  order.forEach(name => {
    const e = entries[name];
    if (!e) return;
    const tierTag = e.tier ? ` [${e.tier}]` : '';
    const pinTag = e.pinned ? ' ✦[置顶]' : '';
    const grpName = (e.groupId && groups[e.groupId] && groups[e.groupId].name) ? ` 📂[${groups[e.groupId].name}]` : '';
    const stamp = [e.firstAt, e.region].filter(Boolean).join(' · ');
    lines.push(`━━ 📖 ${name}${tierTag}${pinTag}${grpName} ━━`);
    if (stamp) lines.push(`记录印记：${stamp}`);
    lines.push(String(e.note || '').trim() || '（此页暂留空白，静待落笔）');
    lines.push('');
  });

  if (stickers.length) {
    lines.push(`━━ 🎨 手札贴纸印记（${stickers.length} 枚） ━━`);
    lines.push(stickers.map(s => `${s.kind === 'image' ? `[贴图:${s.label || '表情包'}]` : s.emoji}${s.label && s.kind !== 'image' ? `(${s.label})` : ''}@${s.target === 'desk' || s.target === 'jacket' ? '封壳' : s.target}`).join('  '));
    lines.push('');
  }

  const payload = JSON.stringify({
    v: 2,
    title: `《${titleLabel}的旅程》`,
    entries,
    order,
    groups,
    stickers
  });
  lines.push(`<!-- ASTARIA_DIARY_SYNC_V1:${payload} -->`);
  return lines.join('\n');
}

function importMemoDiaryText(host, rawInput, currentCodex, optsImp) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const opts = optsImp || {};
  const isObjInput = rawInput && typeof rawInput === 'object';
  const raw = isObjInput ? '' : String(rawInput || '').trim();
  if (!isObjInput && !raw) return { imported: 0, importedStickers: 0, memoBook: loadMemoBook(h, currentCodex) };

  let parsed = isObjInput ? rawInput : null;
  let extractedTitle = (isObjInput && rawInput.title) ? String(rawInput.title) : '';
  if (!isObjInput) {
    const titleM = /《([^》\n]{2,48}?)的天象日记》/.exec(raw);
    if (titleM && titleM[1]) {
      extractedTitle = `《${titleM[1].trim()}的旅程》`;
    } else {
      const genTitleM = /《([^》\n]{2,48})》/.exec(raw);
      if (genTitleM && genTitleM[1] && !genTitleM[1].includes('世界天象')) {
        extractedTitle = `《${genTitleM[1].trim()}》`;
      }
    }
  }

  // 1. Check embedded sync block inside readable diary .txt/.md
  const syncM = /<!--\s*ASTARIA_DIARY_SYNC_V1:([\s\S]*?)-->/.exec(raw);
  if (syncM && syncM[1]) {
    try { parsed = JSON.parse(syncM[1].trim()); } catch (e) { /* fallback */ }
  }
  // 2. Check pure JSON format
  if (!parsed && raw.startsWith('{')) {
    try { parsed = JSON.parse(raw); } catch (e) { /* fallback */ }
  }
  // 3. Parse hand-edited human-readable "━━ 📖 天象名 ... ━━" diary sections
  if (!parsed) {
    parsed = { entries: {}, order: [], groups: {}, stickers: [] };
    const secRe = /━━\s*(?:📖\s*)?([^\n\[━]+?)(?:\s*\[[^\]]+\])?(?:\s*[✦⭐]\[置顶\])?(?:\s*📂\[[^\]]+\])?\s*━━\s*\r?\n([\s\S]*?)(?=(?:\r?\n━━\s*|$))/g;
    let m;
    while ((m = secRe.exec(raw)) !== null) {
      const name = m[1].trim();
      if (!name || name.startsWith('🎨')) continue;
      let body = m[2].trim();
      let firstAt = '';
      let region = '';
      const stampM = /^记录印记[:：]\s*([^\n]+)\r?\n?/.exec(body);
      if (stampM && stampM[1]) {
        const parts = stampM[1].split('·').map(x => x.trim());
        firstAt = parts[0] || '';
        region = parts.slice(1).join(' · ');
        body = body.slice(stampM[0].length).trim();
      }
      if (body === '（此页暂留空白，静待落笔）') body = '';
      parsed.entries[name] = { name, firstAt, region, note: body, updatedAt: Date.now() };
      if (!parsed.order.includes(name)) parsed.order.push(name);
    }
  }

  if (!parsed || !parsed.entries || typeof parsed.entries !== 'object') {
    return { imported: 0, importedStickers: 0, memoBook: loadMemoBook(h, currentCodex) };
  }

  const codex = currentCodex || loadCodex(h);
  const curUnlocked = (codex && codex.unlocked) || {};
  const cur = loadMemoBook(h, codex);
  const srcOrder = Array.isArray(parsed.order) ? parsed.order : Object.keys(parsed.entries);
  const groupName = String(opts.groupName || (parsed && parsed.title) || extractedTitle || '跨存档旅途回忆').trim().slice(0, 48);

  let targetGroupId = '';
  const existingGroups = Object.values(cur.groups || {});
  const matchedGrp = existingGroups.find(g => g && g.name === groupName);
  if (matchedGrp) {
    targetGroupId = matchedGrp.id;
  } else {
    targetGroupId = `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    cur.groups[targetGroupId] = {
      id: targetGroupId,
      name: groupName,
      createdAt: Date.now()
    };
  }

  let importedCount = 0;
  srcOrder.forEach(name => {
    const src = parsed.entries[name];
    if (!src || !name) return;
    const incomingNote = String(src.note || '').trim();
    const existing = cur.entries[name];
    const isCrossSave = !curUnlocked[name];
    const srcPinned = Boolean(src.pinned);
    if (!existing) {
      cur.entries[name] = {
        name,
        tier: src.tier || '',
        iconKey: src.iconKey || '',
        firstAt: src.firstAt || '',
        region: src.region || '',
        note: incomingNote,
        pinned: srcPinned,
        groupId: targetGroupId,
        originTitle: src.originTitle || groupName,
        crossSave: isCrossSave,
        updatedAt: src.updatedAt || Date.now()
      };
      if (!cur.order.includes(name)) cur.order.push(name);
      importedCount += 1;
    } else {
      const curNote = String(existing.note || '').trim();
      let touched = false;
      if (!existing.groupId && targetGroupId) {
        existing.groupId = targetGroupId;
        touched = true;
      }
      if (!existing.originTitle && (src.originTitle || groupName)) {
        existing.originTitle = src.originTitle || groupName;
        touched = true;
      }
      if (srcPinned && !existing.pinned) {
        existing.pinned = true;
        touched = true;
      }
      if (incomingNote && !curNote.includes(incomingNote)) {
        existing.note = curNote ? `${curNote}\n─── 跨存档记忆 ───\n${incomingNote}` : incomingNote;
        existing.updatedAt = Date.now();
        if (isCrossSave && !existing.firstAt && src.firstAt) existing.firstAt = src.firstAt;
        touched = true;
      }
      if (touched) importedCount += 1;
    }
  });

  // Merge stickers safely without duplicating identical stickers
  let importedStickers = 0;
  if (Array.isArray(parsed.stickers) && parsed.stickers.length) {
    const existingIds = new Set((cur.stickers || []).map(s => s.id));
    const sigOf = s => `${s.target}|${s.favId || (s.kind === 'image' ? s.src.slice(0, 64) : s.emoji)}|${Math.round(s.xPct)}|${Math.round(s.yPct)}`;
    const existingSigs = new Set((cur.stickers || []).map(sigOf));
    parsed.stickers.forEach(rawSt => {
      const st = normalizeSticker(rawSt);
      if (!st) return;
      const sig = sigOf(st);
      if (existingIds.has(st.id) || existingSigs.has(sig)) return;
      existingIds.add(st.id);
      existingSigs.add(sig);
      cur.stickers.push(st);
      importedStickers += 1;
    });
  }

  if (importedCount > 0 || importedStickers > 0 || !matchedGrp) {
    persistMemoBook(h, cur);
  }

  let finalCodex = codex;
  let finalMemo = cur;
  if (typeof opts.syncCodex === 'boolean') {
    const syncRes = applyMemoCodexSync(h, opts.syncCodex);
    finalMemo = syncRes.memoBook;
    finalCodex = syncRes.codex;
  } else if (cur.syncCodex) {
    const syncRes = applyMemoCodexSync(h, true);
    finalMemo = syncRes.memoBook;
    finalCodex = syncRes.codex;
  }

  return {
    imported: importedCount,
    importedStickers,
    groupId: targetGroupId,
    groupName,
    memoBook: finalMemo,
    codex: finalCodex
  };
}

function normalizeInboxItem(it) {
  if (!it || typeof it !== 'object' || !it.name) return null;
  const name = String(it.name || '').trim();
  if (!name) return null;
  return {
    id: String(it.id || (`inb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)),
    name,
    baseName: String(it.baseName || name).trim(),
    tier: String(it.tier || ''),
    iconKey: String(it.iconKey || 'celestial'),
    firstAt: String(it.firstAt || ''),
    region: String(it.region || ''),
    dedupKey: String(it.dedupKey || ''),
    createdAt: Number(it.createdAt) || Date.now()
  };
}

function loadMemoBook(host, codexOpt) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  let entries = {};
  let order = [];
  let groups = {};
  let stickers = [];
  let inbox = [];
  let torn = {};
  let seenInboxKeys = [];
  let syncCodex = false;
  let manualMode = false;
  let ackedTurnKey = '';
  try {
    if (typeof h.getVariables === 'function') {
      const cv = h.getVariables({ type: 'chat' }) || {};
      const m = cv[VAR_MEMO];
      if (m && typeof m === 'object') {
        if (m.entries && typeof m.entries === 'object') entries = Object.assign({}, m.entries);
        if (Array.isArray(m.order)) order = m.order.map(String).filter(n => n && entries[n]);
        if (m.groups && typeof m.groups === 'object') groups = Object.assign({}, m.groups);
        if (Array.isArray(m.stickers)) stickers = m.stickers.map(normalizeSticker).filter(Boolean);
        if (Array.isArray(m.inbox)) inbox = m.inbox.map(normalizeInboxItem).filter(Boolean).slice(0, 40);
        if (m.torn && typeof m.torn === 'object') {
          Object.keys(m.torn).forEach(k => { if (m.torn[k]) torn[k] = true; });
        }
        if (Array.isArray(m.seenInboxKeys)) seenInboxKeys = m.seenInboxKeys.map(String).slice(-120);
        syncCodex = Boolean(m.syncCodex);
        manualMode = Boolean(m.manualMode);
        ackedTurnKey = m.ackedTurnKey ? String(m.ackedTurnKey) : '';
      }
    }
  } catch (e) { /* ignore */ }

  // Purge any entry already marked torn BEFORE normalizing or repairing order (prevents deep-merge resurrection!)
  Object.keys(entries).forEach(n => {
    const ent = entries[n];
    if (torn[n] || !ent || typeof ent !== 'object' || ent._torn === true) {
      delete entries[n];
      return;
    }
    ent.pinned = Boolean(ent.pinned);
    ent.groupId = ent.groupId ? String(ent.groupId) : '';
    ent.originTitle = ent.originTitle ? String(ent.originTitle) : '';
    ent.baseName = ent.baseName ? String(ent.baseName) : '';
  });
  order = order.filter(n => n && entries[n] && !torn[n]);

  // Ensure previously unlocked Codex entries appear as writable pages ONLY when auto-collect is active (not manualMode)
  if (!manualMode) {
    const codex = codexOpt || loadCodex(h);
    const unlocked = (codex && codex.unlocked) || {};
    Object.keys(unlocked).forEach(name => {
      const info = unlocked[name];
      if (!entries[name] && !torn[name]) {
        entries[name] = {
          name,
          firstAt: (info && info.firstAt) || '',
          region: (info && info.region) || '',
          note: '',
          pinned: false,
          groupId: '',
          updatedAt: 0
        };
      }
      if (entries[name] && !order.includes(name)) order.push(name);
    });
  }
  Object.keys(entries).forEach(name => {
    if (!order.includes(name)) order.push(name);
  });

  return { entries, order, groups, stickers, inbox, torn, seenInboxKeys, syncCodex, manualMode, ackedTurnKey };
}

function persistMemoBook(host, memoBook, saveLabelOpt) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (!memoBook || typeof h.insertOrAssignVariables !== 'function') return memoBook;
  try {
    h.insertOrAssignVariables({
      [VAR_MEMO]: {
        entries: memoBook.entries || {},
        order: Array.isArray(memoBook.order) ? memoBook.order : [],
        groups: (memoBook.groups && typeof memoBook.groups === 'object') ? memoBook.groups : {},
        stickers: Array.isArray(memoBook.stickers) ? memoBook.stickers : [],
        inbox: Array.isArray(memoBook.inbox) ? memoBook.inbox.slice(0, 40) : [],
        torn: (memoBook.torn && typeof memoBook.torn === 'object') ? memoBook.torn : {},
        seenInboxKeys: Array.isArray(memoBook.seenInboxKeys) ? memoBook.seenInboxKeys.slice(-120) : [],
        syncCodex: Boolean(memoBook.syncCodex),
        manualMode: Boolean(memoBook.manualMode),
        ackedTurnKey: memoBook.ackedTurnKey ? String(memoBook.ackedTurnKey) : ''
      }
    }, { type: 'chat' });
    let lbl = saveLabelOpt || '';
    if (!lbl) {
      try {
        const ctx = h.SillyTavern && typeof h.SillyTavern.getContext === 'function' ? h.SillyTavern.getContext() : null;
        if (ctx && ctx.name2) lbl = String(ctx.name2);
      } catch (e) { /* ignore */ }
    }
    const saveVault = () => saveMemoVaultSnapshot(h, lbl, memoBook);
    if (typeof h.afterAstariaChatCommit === 'function') h.afterAstariaChatCommit(saveVault);
    else saveVault();
  } catch (e) { /* ignore */ }
  return memoBook;
}

function saveMemoNote(host, name, noteText, meta) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanName = String(name || '').trim();
  if (!cleanName) return loadMemoBook(h);
  const cur = loadMemoBook(h);
  const prev = cur.entries[cleanName] || {
    name: cleanName,
    firstAt: (meta && meta.firstAt) || '',
    region: (meta && meta.region) || '',
    pinned: false,
    groupId: '',
    note: ''
  };
  cur.entries[cleanName] = Object.assign({}, prev, {
    name: cleanName,
    firstAt: prev.firstAt || (meta && meta.firstAt) || '',
    region: prev.region || (meta && meta.region) || '',
    tier: (meta && meta.tier) || prev.tier || '',
    iconKey: (meta && meta.iconKey) || prev.iconKey || '',
    pinned: Boolean(meta && meta.pinned !== undefined ? meta.pinned : prev.pinned),
    groupId: (meta && meta.groupId !== undefined ? meta.groupId : prev.groupId) || '',
    note: String(noteText == null ? '' : noteText),
    updatedAt: Date.now()
  });
  if (!cur.order.includes(cleanName)) cur.order.push(cleanName);
  return persistMemoBook(h, cur);
}

function toggleMemoPin(host, name) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanName = String(name || '').trim();
  if (!cleanName) return loadMemoBook(h);
  const cur = loadMemoBook(h);
  if (!cur.entries[cleanName]) {
    cur.entries[cleanName] = { name: cleanName, firstAt: '', region: '', note: '', pinned: true, groupId: '', updatedAt: Date.now() };
    if (!cur.order.includes(cleanName)) cur.order.push(cleanName);
  } else {
    cur.entries[cleanName].pinned = !Boolean(cur.entries[cleanName].pinned);
    cur.entries[cleanName].updatedAt = Date.now();
  }
  return persistMemoBook(h, cur);
}

function renameMemoGroup(host, groupId, nextName) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanId = String(groupId || '').trim();
  const cleanTitle = String(nextName || '').trim().slice(0, 48);
  const cur = loadMemoBook(h);
  if (!cleanId || !cleanTitle || !cur.groups[cleanId]) return cur;
  cur.groups[cleanId] = Object.assign({}, cur.groups[cleanId], { name: cleanTitle });
  return persistMemoBook(h, cur);
}

function upsertMemoSticker(host, sticker) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const st = normalizeSticker(sticker);
  const cur = loadMemoBook(h);
  if (!st) return cur;
  const idx = cur.stickers.findIndex(x => x.id === st.id);
  if (idx >= 0) {
    cur.stickers[idx] = st;
  } else {
    cur.stickers.push(st);
  }
  return persistMemoBook(h, cur);
}

function removeMemoSticker(host, stickerId) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanId = String(stickerId || '').trim();
  const cur = loadMemoBook(h);
  if (!cleanId) return cur;
  cur.stickers = (cur.stickers || []).filter(x => x.id !== cleanId);
  return persistMemoBook(h, cur);
}

function buildTurnKey(snapshot, msgId) {
  if (msgId != null && String(msgId) !== '') return String(msgId);
  const when = snapshot && snapshot.time ? formatSnapshotTimestamp(snapshot.time) : '';
  const where = (snapshot && snapshot.currentRegion && snapshot.currentRegion.shortName) || '';
  return `${when}|${where}`;
}

function ackMemoTurn(host, turnKey) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const tk = String(turnKey || '').trim();
  if (!tk) return null;
  const cur = loadMemoBook(h);
  if (cur.ackedTurnKey === tk) return cur;
  cur.ackedTurnKey = tk;
  return persistMemoBook(h, cur);
}

function tearMemoPage(host, pageName, turnKeyOpt) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanName = String(pageName || '').trim();
  const cur = loadMemoBook(h);
  if (!cleanName || !cur.entries[cleanName]) return cur;
  const baseName = String(cur.entries[cleanName].baseName || cleanName).trim();
  delete cur.entries[cleanName];
  cur.order = (cur.order || []).filter(n => n !== cleanName);
  cur.stickers = (cur.stickers || []).filter(s => s && s.target !== cleanName);
  cur.torn = Object.assign({}, cur.torn, { [cleanName]: true });
  const tk = String(turnKeyOpt || '').trim();
  if (tk) {
    cur.ackedTurnKey = tk;
    const seen = new Set(cur.seenInboxKeys || []);
    seen.add(`${tk}|${cleanName}`);
    if (baseName) seen.add(`${tk}|${baseName}`);
    cur.seenInboxKeys = Array.from(seen).slice(-120);
  }
  return persistMemoBook(h, cur);
}

function claimInboxPaper(host, inboxId) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const id = String(inboxId || '').trim();
  const cur = loadMemoBook(h);
  const idx = (cur.inbox || []).findIndex(x => x && x.id === id);
  if (idx < 0) return { pageName: '', memoBook: cur };
  const item = cur.inbox[idx];
  cur.inbox.splice(idx, 1);

  const baseName = item.baseName || item.name;
  let targetName = baseName;
  if (cur.entries[targetName]) {
    let n = 2;
    while (cur.entries[`${baseName} · 拾页${n}`] && n < 99) n += 1;
    targetName = `${baseName} · 拾页${n}`;
  } else if (cur.torn && cur.torn[baseName]) {
    delete cur.torn[baseName];
  }

  cur.entries[targetName] = {
    name: targetName,
    baseName,
    tier: item.tier || '',
    iconKey: item.iconKey || 'celestial',
    firstAt: item.firstAt || '',
    region: item.region || '',
    note: '',
    pinned: false,
    groupId: '',
    originTitle: '',
    updatedAt: Date.now()
  };
  if (!cur.order.includes(targetName)) cur.order.push(targetName);
  const saved = persistMemoBook(h, cur);
  return { pageName: targetName, memoBook: saved };
}

function dismissInboxPaper(host, inboxId) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const id = String(inboxId || '').trim();
  const cur = loadMemoBook(h);
  if (!id) return cur;
  cur.inbox = (cur.inbox || []).filter(x => x && x.id !== id);
  return persistMemoBook(h, cur);
}

function clearInboxPapers(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cur = loadMemoBook(h);
  cur.inbox = [];
  return persistMemoBook(h, cur);
}

function applyMemoCodexSync(host, enableSync) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const codex = loadCodex(h);
  const unlocked = Object.assign({}, codex.unlocked || {});
  const curMemo = loadMemoBook(h, codex);
  const wantSync = Boolean(enableSync);
  curMemo.syncCodex = wantSync;
  let codexChanged = false;

  if (wantSync) {
    curMemo.order.forEach(name => {
      const ent = curMemo.entries[name];
      if (!ent) return;
      if (!unlocked[name]) {
        unlocked[name] = {
          firstAt: ent.firstAt || '',
          region: ent.region || '',
          count: 1,
          syncedFromMemo: true
        };
        codexChanged = true;
      }
    });
  } else {
    Object.keys(unlocked).forEach(name => {
      if (unlocked[name] && unlocked[name].syncedFromMemo) {
        // Null is a scalar overwrite under TavernHelper deep-merge semantics;
        // unlike delete, it cannot resurrect the previous nested object.
        unlocked[name] = null;
        if (curMemo.entries[name]) curMemo.entries[name].crossSave = true;
        codexChanged = true;
      }
    });
  }

  if (codexChanged && typeof h.insertOrAssignVariables === 'function') {
    try {
      h.insertOrAssignVariables({ [VAR_CODEX]: { unlocked } }, { type: 'chat' });
    } catch (e) { /* ignore */ }
  }
  persistMemoBook(h, curMemo);
  return { codex: { unlocked }, memoBook: curMemo, codexChanged };
}

function recordCodexFromSnapshot(host, snapshot, extra) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (!snapshot || typeof h.getVariables !== 'function' || typeof h.insertOrAssignVariables !== 'function') return null;
  if (extra?.pureChassisMode ?? loadPureChassisMode(h)) return null;

  const cur = loadCodex(h);
  const unlocked = Object.assign({}, cur.unlocked);
  const t = snapshot.time;
  const when = formatSnapshotTimestamp(t);
  const where = (snapshot.currentRegion && snapshot.currentRegion.shortName) || '';
  const hasMsgId = extra && extra.msgId != null && String(extra.msgId) !== '';
  const turnKey = buildTurnKey(snapshot, extra && extra.msgId);
  const makeDedupKey = n => (hasMsgId ? `${turnKey}|${n}` : `${turnKey}|${when}|${n}`);
  let changed = false;
  const newlyUnlocked = [];
  const newlyGrantedPages = [];
  const hitList = [];
  const seenTurnNames = new Set();

  const recordHit = (name, regLabel) => {
    if (!name || seenTurnNames.has(name)) return;
    seenTurnNames.add(name);
    hitList.push({ name, region: regLabel || where });
  };

  if (snapshot.currentRegion) {
    if (snapshot.currentRegion.special) recordHit(snapshot.currentRegion.special.name, snapshot.currentRegion.shortName);
    if (snapshot.currentRegion.base?.whiteNight || ['白夜清辉', '极昼浅暮'].includes(snapshot.currentRegion.base?.label)) recordHit('白夜', snapshot.currentRegion.shortName);
  }
  if (snapshot.localSurprise) {
    recordHit(snapshot.localSurprise.name, where);
  }

  // Record simultaneous objective celestial phenomena active in the current snapshot (respecting active blacklist so 天帷大彗 won't spam)
  const cel = snapshot.celestial;
  const curBase = snapshot.currentRegion && snapshot.currentRegion.base;
  const loreCat = extra && extra.loreCatalog;
  const blkSet = new Set(Array.isArray(extra && extra.blacklistNames) ? extra.blacklistNames.map(String) : loadBlacklist(h));
  const muteSet = new Set(Array.isArray(extra && extra.mutedNames) ? extra.mutedNames.map(String) : loadMutedPool(h));
  const isSuppressed = n => blkSet.has(n) || muteSet.has(n);
  const hasEnabled = n => !loreCat || !loreCat.byName || (loreCat.byName[n] && !loreCat.byName[n].disabled);
  if (cel && !cel.eternalNight) {
    const isClear = curBase && curBase.kind === 'clear';
    const isDark = (t && t.periodId === 'night') || cel.eternalNight;
    if (isClear && (cel.cometPeak || cel.cometDaylight) && hasEnabled('天帷大彗') && !isSuppressed('天帷大彗')) recordHit('天帷大彗', where);
    if (isClear && isDark && cel.meteorPeak && hasEnabled('流星雨') && !isSuppressed('流星雨')) recordHit('流星雨', where);
    if (isClear && cel.skyClockWindow && hasEnabled('星钟归中') && !isSuppressed('星钟归中')) recordHit('星钟归中', where);
    if (cel.blueMoon && cel.blueMoon.manaTide && hasEnabled('魔力涨潮') && !isSuppressed('魔力涨潮')) recordHit('魔力涨潮', where);
    if (cel.blueMoon && cel.blueMoon.manaEbb && hasEnabled('魔力落潮') && !isSuppressed('魔力落潮')) recordHit('魔力落潮', where);
  }
  if (Array.isArray(snapshot.globalPhenomena)) {
    snapshot.globalPhenomena.forEach(gp => {
      if (gp && gp.name && hasEnabled(gp.name) && !isSuppressed(gp.name)) {
        recordHit(gp.name, '阿斯塔利亚全境');
      }
    });
  }

  // Also record any enabled lorebook phenomena explicitly enclosed in the configured brackets inside the AI story body
  const aiTexts = extra && Array.isArray(extra.aiTexts) ? extra.aiTexts : [];
  const weatherBracket = (extra && extra.weatherBracket) || loadWeatherBracket(h);
  let narrativeMatchedCount = 0;
  if (aiTexts.length && loreCat && Array.isArray(loreCat.enabled)) {
    const cleanBody = extractNarrativeBodyForCodex(aiTexts[0]);
    const hits = findBracketedLoreTerms(cleanBody, loreCat, weatherBracket);
    narrativeMatchedCount = hits.length;
    for (let i = 0; i < hits.length; i++) {
      recordHit(hits[i].term, where);
    }
  }

  const repeatHits = [];
  hitList.forEach(hit => {
    const { name, region } = hit;
    if (!unlocked[name]) {
      unlocked[name] = { firstAt: when, region: region || where, count: 1 };
      changed = true;
      newlyUnlocked.push(name);
    } else if (unlocked[name].syncedFromMemo) {
      delete unlocked[name].syncedFromMemo;
      if (!unlocked[name].firstAt && when) unlocked[name].firstAt = when;
      if (!unlocked[name].region && (region || where)) unlocked[name].region = region || where;
      changed = true;
    } else {
      repeatHits.push(hit);
    }
  });

  const autoMintMemo = extra && typeof extra.autoMintMemo === 'boolean' ? extra.autoMintMemo : true;
  if (changed) {
    try {
      h.insertOrAssignVariables({ [VAR_CODEX]: { unlocked } }, { type: 'chat' });
    } catch (e) { /* ignore */ }
    // Grant first-time writable pages cleanly ONLY when autoMintMemo is enabled; otherwise keep diary manual & route optional sheets to Inbox
    const memo = loadMemoBook(h, { unlocked });
    let memoDirty = false;
    if (!autoMintMemo) {
      if (!memo.manualMode) {
        memo.manualMode = true;
        memoDirty = true;
      }
      newlyUnlocked.forEach(n => {
        const metaEntry = loreCat && loreCat.byName && loreCat.byName[n];
        if (memo.torn && memo.torn[n]) return;
        const dedupKey = makeDedupKey(n);
        const existingKeys = new Set((memo.seenInboxKeys || []).concat((memo.inbox || []).map(x => x.dedupKey)));
        if (existingKeys.has(dedupKey)) return;
        const sheet = normalizeInboxItem({
          name: n,
          baseName: n,
          tier: (metaEntry && metaEntry.tier) || '',
          iconKey: (metaEntry && metaEntry.iconKey) || 'celestial',
          firstAt: unlocked[n] ? unlocked[n].firstAt : when,
          region: unlocked[n] ? unlocked[n].region : where,
          dedupKey,
          createdAt: Date.now()
        });
        if (sheet) {
          memo.inbox = [sheet].concat(memo.inbox || []).slice(0, 40);
          memo.seenInboxKeys = (memo.seenInboxKeys || []).concat(dedupKey).slice(-120);
          memoDirty = true;
        }
      });
    } else {
      if (memo.manualMode) {
        memo.manualMode = false;
        memoDirty = true;
      }
      const seenKeysSet = new Set(memo.seenInboxKeys || []);
      newlyUnlocked.forEach(n => {
        const metaEntry = loreCat && loreCat.byName && loreCat.byName[n];
        const dk = makeDedupKey(n);
        if (!seenKeysSet.has(dk)) {
          seenKeysSet.add(dk);
          memo.seenInboxKeys = Array.from(seenKeysSet).slice(-120);
          memoDirty = true;
        }
        if (memo.torn && memo.torn[n]) {
          delete memo.torn[n];
          memoDirty = true;
        }
        if (!memo.entries[n]) {
          memo.entries[n] = {
            name: n,
            tier: (metaEntry && metaEntry.tier) || '',
            iconKey: (metaEntry && metaEntry.iconKey) || '',
            firstAt: unlocked[n] ? unlocked[n].firstAt : when,
            region: unlocked[n] ? unlocked[n].region : where,
            note: '',
            updatedAt: 0
          };
          if (!memo.order.includes(n)) memo.order.push(n);
          newlyGrantedPages.push(n);
          memoDirty = true;
        } else if (memo.entries[n].crossSave) {
          // Cross-save stayed in ??? mystery mode: keep old save archive page untouched & grant a fresh paper for THIS journey!
          const freshKey = `${n}（新途）`;
          if (!memo.entries[freshKey]) {
            memo.entries[freshKey] = {
              name: freshKey,
              baseName: n,
              tier: (metaEntry && metaEntry.tier) || memo.entries[n].tier || '',
              iconKey: (metaEntry && metaEntry.iconKey) || memo.entries[n].iconKey || '',
              firstAt: unlocked[n] ? unlocked[n].firstAt : when,
              region: unlocked[n] ? unlocked[n].region : where,
              note: '',
              crossSave: false,
              updatedAt: 0
            };
            if (!memo.order.includes(freshKey)) memo.order.push(freshKey);
            newlyGrantedPages.push(freshKey);
            memoDirty = true;
          }
        }
      });
    }
    if (memoDirty) persistMemoBook(h, memo);
  } else if (!autoMintMemo) {
    const curMemoCheck = loadMemoBook(h, { unlocked });
    if (!curMemoCheck.manualMode) {
      curMemoCheck.manualMode = true;
      persistMemoBook(h, curMemoCheck);
    }
  }

  // Repeat triggers of already-unlocked phenomena go quietly into Paper Inbox instead of minting new pages directly
  const inboxAdded = [];
  if (repeatHits.length) {
    const curMemo = loadMemoBook(h, { unlocked });
    const existingKeys = new Set((curMemo.seenInboxKeys || []).concat((curMemo.inbox || []).map(x => x.dedupKey)));
    let inboxDirty = false;
    repeatHits.forEach(hit => {
      const n = hit.name;
      const dedupKey = makeDedupKey(n);
      if (existingKeys.has(dedupKey)) return;
      if (curMemo.torn && curMemo.torn[n] && curMemo.ackedTurnKey === turnKey) return;
      existingKeys.add(dedupKey);
      const metaEntry = loreCat && loreCat.byName && loreCat.byName[n];
      const sheet = normalizeInboxItem({
        name: n,
        baseName: n,
        tier: (metaEntry && metaEntry.tier) || (curMemo.entries[n] && curMemo.entries[n].tier) || '',
        iconKey: (metaEntry && metaEntry.iconKey) || (curMemo.entries[n] && curMemo.entries[n].iconKey) || 'celestial',
        firstAt: when,
        region: hit.region || where,
        dedupKey,
        createdAt: Date.now()
      });
      if (sheet) {
        curMemo.inbox = [sheet].concat(curMemo.inbox || []).slice(0, 40);
        curMemo.seenInboxKeys = (curMemo.seenInboxKeys || []).concat(dedupKey).slice(-120);
        inboxAdded.push(sheet);
        inboxDirty = true;
      }
    });
    if (inboxDirty) persistMemoBook(h, curMemo);
  }

  return { unlocked, newlyUnlocked, newlyGrantedPages, inboxAdded, narrativeMatchedCount, hitNames: hitList.map(x => x.name) };
}

function loadChasePins(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    if (typeof h.getVariables === 'function') {
      const cv = h.getVariables({ type: 'chat' }) || {};
      const p = cv[VAR_CHASE_PINS];
      if (p && typeof p === 'object' && Array.isArray(p.items)) {
        return {
          items: p.items
            .filter(it => it && it.name && it.regionId)
            .map(it => ({
              name: String(it.name),
              regionId: String(it.regionId),
              activeFromMsgId: isFinite(Number(it.activeFromMsgId)) ? Number(it.activeFromMsgId) : 0
            }))
        };
      }
    }
  } catch (e) { /* ignore */ }
  return { items: [] };
}

function toggleChasePin(host, name, regionId, currentMsgId) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanName = String(name || '').trim();
  const cleanReg = String(regionId || '__all__').trim() || '__all__';
  if (!cleanName) return { items: [], pinned: false };

  const cur = loadChasePins(h);
  const idx = cur.items.findIndex(it => it.name === cleanName && (it.regionId === cleanReg || cleanReg === '__all__' || it.regionId === '__all__'));
  let pinned = false;
  let nextItems;
  if (idx >= 0) {
    nextItems = cur.items.filter(it => !(it.name === cleanName && (cleanReg === '__all__' || it.regionId === cleanReg || it.regionId === '__all__')));
    pinned = false;
  } else {
    const curId = currentMsgId != null && isFinite(Number(currentMsgId)) ? Number(currentMsgId) : 0;
    const baseItems = cleanReg === '__all__' ? cur.items.filter(it => it.name !== cleanName) : cur.items;
    const nextEntry = { name: cleanName, regionId: cleanReg, activeFromMsgId: curId + 1 };
    nextItems = baseItems.slice(-7).concat(nextEntry);
    pinned = true;
  }
  const next = { items: nextItems };
  try {
    if (typeof h.insertOrAssignVariables === 'function') {
      h.insertOrAssignVariables({ [VAR_CHASE_PINS]: next }, { type: 'chat' });
    }
  } catch (e) { /* ignore */ }
  return { items: nextItems, pinned };
}

function loadMemoShare(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    if (typeof h.getVariables === 'function') {
      const cv = h.getVariables({ type: 'chat' }) || {};
      const ms = cv[VAR_MEMO_SHARE];
      if (ms && typeof ms === 'object' && ms.active && ms.name) {
        return {
          active: true,
          mode: ms.mode === 'image' ? 'image' : 'text',
          name: String(ms.name),
          firstAt: String(ms.firstAt || ''),
          region: String(ms.region || ''),
          groupName: String(ms.groupName || ''),
          crossSave: Boolean(ms.crossSave),
          noteText: String(ms.noteText || ''),
          armedAt: Number(ms.armedAt) || 0
        };
      }
    }
  } catch (e) { /* ignore */ }
  return null;
}

function setMemoShare(host, payload) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const p = payload || {};
  const cleanName = String(p.name || '').trim();
  if (!cleanName || typeof h.insertOrAssignVariables !== 'function') return null;
  const obj = {
    active: true,
    mode: p.mode === 'image' ? 'image' : 'text',
    name: cleanName,
    firstAt: String(p.firstAt || ''),
    region: String(p.region || ''),
    groupName: String(p.groupName || ''),
    crossSave: Boolean(p.crossSave),
    noteText: String(p.noteText || '').slice(0, 4000),
    armedAt: Date.now()
  };
  try {
    h.insertOrAssignVariables({ [VAR_MEMO_SHARE]: obj }, { type: 'chat' });
    return obj;
  } catch (e) {
    return null;
  }
}

function clearMemoShare(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.insertOrAssignVariables !== 'function') return false;
  try {
    h.insertOrAssignVariables({ [VAR_MEMO_SHARE]: { active: false } }, { type: 'chat' });
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = {
  formatCurrentLandmarkNote,
  STORY_YIELD_RULE, readRecentSignalChat,
  VAR_STATE,
  VAR_HISTORY,
  VAR_INJECT,
  VAR_CODEX,
  VAR_MEMO,
  VAR_MAGE_BIAS,
  VAR_CHASE_PINS,
  VAR_MEMO_SHARE,
  NEXT_TURN_CUES_KEY,
  OCCULT_CHAT_KEY,
  BRIDGE_BOOK_NAME,
  BRIDGE_ENTRY_NAME,
  formatSnapshotTimestamp,
  capturePresentCharacters,
  extractStorySnippetForMemo,
  exportMemoDiaryText,
  importMemoDiaryText,
  buildPromptText,
  buildPromptResult,
  formatWeatherLoreForPrompt,
  buildCompactSnapshot,
  buildThinFloorRecord,
  readWeatherHistory,
  saveWeatherToChat,
  readWeatherForFloor,
  loadCodex,
  loadMemoBook,
  saveMemoNote,
  toggleMemoPin,
  renameMemoGroup,
  upsertMemoSticker,
  removeMemoSticker,
  tearMemoPage,
  ackMemoTurn,
  buildTurnKey,
  claimInboxPaper,
  dismissInboxPaper,
  clearInboxPapers,
  applyMemoCodexSync,
  loadFavoriteMemes,
  addFavoriteMeme,
  removeFavoriteMeme,
  listMemoVaultSnapshots,
  saveMemoVaultSnapshot,
  loadMemoShare,
  setMemoShare,
  clearMemoShare,
  recordCodexFromSnapshot,
  loadChasePins,
  toggleChasePin,
  loadBlacklist,
  saveBlacklist,
  toggleBlacklist,
  clearBlacklist,
  loadMutedPool,
  saveMutedPool,
  toggleMutedPool,
  clearMutedPool,
  loadPoolPolicy,
  savePoolPolicy,
  loadRealismMode,
  saveRealismMode,
  loadWeatherBracket,
  saveWeatherBracket,
  loadContinentBrief,
  saveContinentBrief,
  loadSubRegionBrief,
  saveSubRegionBrief,
  loadPureChassisMode,
  savePureChassisMode,
  loadOccultSystemEnabled,
  saveOccultSystemEnabled,
  syncOccultWorldbooks,
  estimateTextTokens,
  getRealismTokenStats,
  extractNarrativeBodyForCodex, readNarrativeStoryBody,
  ensureWeatherBridgeWorldbook
};
