const { createInjectionRegistry, BRIDGE_BOOK_NAME, BRIDGE_ENTRY_NAME, BOOK_INJECTION_SLOT } = require('./injectionRegistry');
const { worldbookDlcTitle, readWorldbookRowTitle } = require('./lorePack');
// AI Prompt Bridge & Per-Floor Chat Variable Persistence
// Strictly avoids touching MVU stat_data; uses independent chat variables + 1 lightweight EJS worldbook bridge.

const { findBracketedLoreTerms, parseBracketPair, readLoreDossier, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { createChatVarVault, resolveAstariaStorage, getBridgeStorage, loadRealismMode, saveRealismMode, loadWeatherBracket, saveWeatherBracket, loadContinentBrief, saveContinentBrief, loadSubRegionBrief, saveSubRegionBrief, loadPureChassisMode, savePureChassisMode, loadBlacklist, saveBlacklist, toggleBlacklist, clearBlacklist, loadMutedPool, saveMutedPool, toggleMutedPool, clearMutedPool, loadPoolPolicy, savePoolPolicy } = require('./storageAdapter');
const { scanPriorWindow } = require('./poolKernel');
const { evaluatePhenology, environmentOf, CALM_PROJECTION_CUE } = require('./phenology');
const { SANCTUARY_TEXT_DEFAULTS, formatEnvironmentText } = require('./catalog/environmentTextCatalog');
const { PHENO_SLOT_SHORT_LABELS } = require('./catalog/domainSignalCatalog');
const { formatPhenomenonCue } = require('./phenologyRuleEngine');
const { resolveTurnSafety } = require('./envKernel');
const { weatherFixedGlobalVisible } = require('./engine');

const { stripNonNarrativeBlocks, readNarrativeStoryBody, extractNarrativeBodyForCodex, readRecentSignalChat } = require('./dossierParser');
const { normalizeSticker, recordCodexFromSnapshot, normalizeInboxItem, memoStorageLoadCodex, loadMemoBook, persistMemoBook, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker, tearMemoPage, ackMemoTurn, buildTurnKey, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, listMemoVaultSnapshots, saveMemoVaultSnapshot, exportMemoDiaryText, importMemoDiaryText, loadMemoShare, setMemoShare, clearMemoShare } = require('./memoStorage');

const VAR_STATE = 'astaria_weather_state';
const VAR_HISTORY = 'astaria_weather_history';
const VAR_INJECT = 'astaria_weather_inject';
const VAR_CREATURE_INJECT = 'astaria_creature_inject';
const PHENOMENON_DIRECTOR_BOUNDARY = '现象仅提供客观环境氛围与背景动向，勿强行扭转主角与核心在场角色当前的主观情绪或打断主线行动。';
const STORY_YIELD_RULE = '[自由让步] 仅当玩家在当楼最新发言中主动显式改写天气或遭遇时以玩家正文为先；否则天色、气温体感、风湿与当轮天象必须严格以 <weather_current> 为准，严禁沿用旧楼层 <tp> 或自行推演覆盖。';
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

function loadOccultSystemEnabled(host) {
  try {
    const vars = host?.getVariables?.({ type: 'chat' }) || {};
    if (typeof vars[OCCULT_CHAT_KEY] === 'boolean') return vars[OCCULT_CHAT_KEY];
    const value = getBridgeStorage(host)?.getItem(OCCULT_SYSTEM_KEY);
    return value === '1' || value === 'true';
  } catch (e) { return false; }
}
function saveOccultSystemEnabled(host, enabled, { chatOverride = false } = {}) {
  const next = enabled === true;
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
  return worldbookDlcTitle(readWorldbookRowTitle(row)).startsWith('[DLC][神秘学]');
}
function occultHostRowMatchesTarget(row, target) {
  const nextEnabled = target === true;
  const nextDisable = !nextEnabled;
  const hasEnabled = typeof row?.enabled === 'boolean';
  const hasDisable = typeof row?.disable === 'boolean';
  if (!hasEnabled && !hasDisable) return false;
  return (!hasEnabled || row.enabled === nextEnabled) && (!hasDisable || row.disable === nextDisable);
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
  const nextEnabled = target, nextDisable = !target;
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
      if (!occultHostRowMatchesTarget(row, target)) { row.enabled = nextEnabled; row.disable = nextDisable; changed = true; }
    });
    if (!count) continue;
    if (changed) {
      try {
        await h.createOrReplaceWorldbook(bookName, rows);
        const verify = await Promise.resolve(h.getWorldbook(bookName));
        const valid = Array.isArray(verify) && verify.every(row => !occultHostIsManaged(row) || occultHostRowMatchesTarget(row, target));
        if (!valid) { report.push({ book: bookName, status: 'conflict', entries: count }); continue; }
        report.push({ book: bookName, status: 'updated', entries: count });
      } catch (error) { report.push({ book: bookName, status: 'error', entries: count, error: error.message }); }
    } else report.push({ book: bookName, status: 'unchanged', entries: count });
  }
  const failed = report.some(row => ['error', 'conflict'].includes(row.status));
  return { hostStatus: failed ? 'error' : 'ok', changedBooks: report.filter(row => row.status === 'updated').map(row => row.book), entries: report.reduce((sum, row) => sum + (row.entries || 0), 0), report };
}

function bridgeSanctuaryText(sanctuary, key, fields = {}) {
  return formatEnvironmentText(sanctuary?.prompts?.[key] ?? SANCTUARY_TEXT_DEFAULTS[key], {
    name: sanctuary?.name, desc: sanctuary?.desc, ...fields
  });
}

function formatPureChassisPhenologyLine(phenology, location, sanctuary) {
  const labels = PHENO_SLOT_SHORT_LABELS;
  const arrows = { rising: '↑', falling: '↓', steady: '→' };
  const slots = Object.values(phenology.slots).sort((a, b) => b.value - a.value);
  const elevated = slots.filter(slot => slot.value >= 45);
  const cue = phenology.projection.cue;
  const reading = slot => `${Math.round(slot.value)}%${arrows[slot.trend]}`;
  if (location?.sanctuary) {
    if (!elevated.length) return bridgeSanctuaryText(sanctuary, 'phenologyCalmPrompt', { cue });
    const outside = elevated.slice(0, 2).map(slot => `${labels[slot.id]} ${reading(slot)}`).join(' | ');
    return bridgeSanctuaryText(sanctuary, 'phenologyActivePrompt', { outside, cue });
  }
  if (!elevated.length) {
    const [peak] = slots;
    return `现象监测：[诸槽平缓 · 峰值${labels[peak.id]} ${reading(peak)}] ${phenology.projection.tier === 'calm' ? cue ?? CALM_PROJECTION_CUE : CALM_PROJECTION_CUE}。`;
  }
  const top = elevated.slice(0, 3).map(slot => {
    const band = slot.released || (slot.cooldown > 0 && slot.value >= 65) ? '宣泄回落' : slot.value >= 75 ? '盈极' : '蓄势';
    return `${labels[slot.id]}${reading(slot)}·${band}`;
  });
  return `现象监测：[${top.join(' | ')}] ${cue}。`;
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
function buildPureChassisPrompt(snapshot, phenologyInput, projectionText) {
  const landmarkLine=formatCurrentLandmarkNote(snapshot.location);
  const env = environmentOf(snapshot);
  const t = snapshot.time || env.time || {};
  const loc = env.location || snapshot.location || {};
  const reg = snapshot.currentRegion || snapshot.regions?.[loc.regionId] || {};
  const sub = snapshot.currentSubRegion || reg.subRegions?.find(row => row.id === loc.subRegionId) || {};
  const weather = env.weather || sub.base || reg.base || {};
  const { safety, mana, intensity } = env.axes || {};
  const level=safety>=75?0:safety>=45?1:2;
  const sanctuary = snapshot.location?.sanctuary;
  const security=loc.sanctuary?bridgeSanctuaryText(sanctuary, 'securityCue'):(env.ecology?.gateMode==='city'?
    ['聚落防御稳固','街区秩序平稳','聚落警戒趋紧']:['沿途安稳','野外尚可通行','野外风险较高'])[level];
  const pulse = mana < 30 ? '魔力微弱沉寂' : mana < 65 ? '魔力清润流转' : '魔力如潮躁动';
  const futureKind = env.forecastNext?.[0]?.weather?.kind || env.forecastNextKind || '';
  const trend = !futureKind || futureKind === weather.kind ? '天色暂稳' : /snow|cold/.test(futureKind) ? '寒意将深' : /clear/.test(futureKind) ? '晴朗渐开' : '阴云渐合，似有风雨欲来';
  const sky = env.celestial?.eternalNight ? '极夜幽暗无日' : env.celestial?.arcticWhiteNight ? '白夜浅暮，光照不落' : env.celestial?.blueMoon?.manaTide ? '青月潮汐牵动空气与月光' : '三轮明月依时显影';
  const phenology = phenologyInput || evaluatePhenology(snapshot, undefined, undefined, undefined, { projectionText });
  const phenologyMonitorLine = formatPureChassisPhenologyLine(phenology, loc, sanctuary);
  const provisional=bridgeTimeMode(snapshot)==='provisional';
  const date=bridgeTimeLine(snapshot,`${t.era || '当前'}纪元${t.year || ''}年${t.month || ''}月${t.day || ''}日，${t.periodLabel || ''}`,'时空：');
  return `<weather_current>\n[纯底盘留白模式] ${date}；地点：${reg.name || '所在大区'}${sub.name ? ` · ${sub.name}` : ''}。\n${provisional?'参考':''}底色：${weather.label || '基础天色'}，${reg.tempLabel || '冷暖适中'}，${reg.moistLabel || '湿风平缓'}，${sky}。\n${landmarkLine ? `${landmarkLine}\n` : ''}环境感官：${security}，${pulse}，${intensity >= 70 ? '风暴烈势' : intensity >= 40 ? '气候起伏' : '气候平缓'}；${trend}。\n${phenologyMonitorLine}\n[纯底盘留白模式] 仅提供${provisional?'参考':'客观'}时令、天色与现象蓄压监测底色；蓄压读数仅表水土气候演化倾向而非既定剧情事件，未知异变、特殊遭遇与生态反应均由当前剧情自由推演，严禁强行套用外部世界书或图鉴固定词条。\n</weather_current>`;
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
      if (inPhenomenon || value === PHENOMENON_DIRECTOR_BOUNDARY || value.startsWith('现象监测：') || value.startsWith('物候监测：') || value === prototypeSummary) key = 'phenology';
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
  return new Set(scanPriorWindow(history, currentMsgId, 3).flatMap(item => Array.isArray(item.loreFull) ? item.loreFull.filter(Boolean).map(String) : []));
}

function buildPromptResult(snapshot, extraOpts) {
  if (!snapshot || snapshot.awaitingWorldTime === true || snapshot.timeProvisional === true || snapshot.timeSource === 'seed-fallback') {
    return { text: '', fullDeliveredNames: [], phenomenonFull: null, auditItems: [] };
  }
  if (extraOpts?.pureChassisMode) return {
    text: buildPureChassisPrompt(snapshot, extraOpts.phenology, extraOpts.loreCatalog?.environmentText?.phenology), fullDeliveredNames: []
  };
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
    const outside = `${reg.base.label}${reg.special ? `·${reg.special.name}` : ''}`;
    lines.push(bridgeSanctuaryText(loc.sanctuary, 'weatherPrompt', { outside }));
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

  for (const sr of includeSubBrief ? subList : []) {
    const entry = sr.special?.entry;
    if (!entry || sr.isHere || sr.id === loc.subRegionId || triggeredEntries.some(e => e.name === entry.name)) continue;
    triggeredEntries.push(entry);
  }
  if (triggeredEntries.length > 0) {
    lines.push('');
    lines.push('<weather_lore>');
    for (const e of triggeredEntries) {
      const trimmed = formatWeatherLoreForPrompt(e, 'here');
      if (!trimmed) continue;
      lines.push(trimmed);
      fullDeliveredNames.push(e.name);
      if (auditItems) {
        const existing = auditItems.find(row => row.domain === 'weather' && row.name === e.name);
        if (existing) existing.fragments.push(lines.at(-1));
        else auditWeather(e, lines.at(-1), 'here', 'regional_brief');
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
    ...(phenology === opt.phenology?.picked && phenomenonText ? {phenomenonCue: phenomenonText} : {}),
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
      forecastNext: snapshot.environment.forecastNext,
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
      tier: snapshot.localSurprise.tier,
      name: snapshot.localSurprise.name,
      summary: snapshot.localSurprise.summary,
      icon: snapshot.localSurprise.icon,
      effects: snapshot.localSurprise.effects,
      overridesBase: snapshot.localSurprise.overridesBase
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
    currentBase:snapshot?.currentRegion?.base,localSurprise:compact.localSurprise,
    localCandidate:snapshot?.currentRegion?.candidates?.find(row=>row.channel==='local'&&row.picked),
    seed:snapshot?.seed ?? compact.environment?.seed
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
  let history = allHistory.filter(row => (row.generated !== false || row.projectionOnly === true) && (msgId == null || Number(row.msgId) < Number(msgId)));
  const storyHistory = history.filter(row => row.generated !== false);
  const recentLoreNames = collectRecentFullLoreNames(storyHistory, msgId);
  const evaluated = turn?.evaluate(storyHistory, chatVars);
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
    recentPhenomena: new Set(scanPriorWindow(history, msgId, 3).flatMap(item => Array.isArray(item.phenomenonFull) ? item.phenomenonFull.filter(Boolean).map(String) : [])),
    auditInjection: turn?.auditInjection,
    phenology
  });
  const promptText = promptRes.text;

  let pendingFloor;
  if (turn?.persistFloor !== false && msgId != null && isFinite(Number(msgId))) {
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
    pendingFloor = turn?.persistStory === false
      ? { msgId: id, snapshot: floor.snapshot, generated: false, projectionOnly: true }
      : floor;
    history.push(pendingFloor);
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
      weatherAuditItems: promptRes.auditItems,
      phenomenonCue: promptRes.phenomenonCue
    }) : {
      [VAR_INJECT]: injectObj,
      ...(chatVars[BOOK_INJECTION_SLOT.varKey] ? { [BOOK_INJECTION_SLOT.varKey]: { msgId, text: '' } } : {}),
      ...(creature ? { [VAR_CREATURE_INJECT]: { msgId, text: creatureText } } : {})
    };
    if(evaluated){
      reduced = turn.reduce(evaluated,chatVars);
      if(pendingFloor && !pendingFloor.projectionOnly)for(const [domain,row] of Object.entries(reduced?.floors||{})) {
        pendingFloor.domains ||= {};
        pendingFloor.domains[domain] = {...pendingFloor.domains[domain],...row};
      }
    }
    const patch = {
      [VAR_STATE]: compact,
      [VAR_HISTORY]: pendingFloor ? history : allHistory.filter(row => (row.generated !== false || row.projectionOnly === true) && (msgId == null || Number(row.msgId) !== Number(msgId))),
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
  const registry = createInjectionRegistry();
  registry.registerDeliverySlot(BOOK_INJECTION_SLOT);
  return registry.ensureBridgeWorldbookSlots(host || globalThis);
}

function loadCodex(host, opts) {
  return memoStorageLoadCodex(host, opts);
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
  STORY_YIELD_RULE,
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
  memoStorageLoadCodex,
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
