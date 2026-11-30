// ============================================================
// 阿斯塔利亚 · 世界 Demo (内核 v1.5.5)
// 创作者 / 原世界书作者：蛋黄鸟派
// 适配《命定之诗与黄昏之歌 v4.3》原版地图与《世界天象拓展》世界书
// 特性：地图天象预报 · 正文天象浮窗 · 图鉴百科 · 手账本 · jsDelivr云端热更
// 卸载：在酒馆助手中停用本脚本（可按需删除全局世界书「阿斯塔利亚天象同步」）
// ============================================================
(() => {
  'use strict';
  const ASTARIA_EDITION = 'player';
  const ASTARIA_BUILD_TOKEN = '1.5.5-player-6d1b6440';

// ---- creatureJournal.js ----
// Chat-scoped event history, separate from the bounded weather forecast cache. In particular,
// removing a later reset/toggle must restore earlier lights, not just drop future timestamps.
const CREATURE_JOURNAL_KEY = 'astaria_creature_journal';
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

// ---- calendar.js ----
// Astaria 360-day calendar & celestial rhythm calculator
// Pure module: works identically in Node tests and TavernHelper browser bundle.

const SEASONS = ['初春', '初春', '初春', '盛夏', '盛夏', '盛夏', '金秋', '金秋', '金秋', '寒冬', '寒冬', '寒冬'];
const MONTH_NAMES = [
  '苏醒之月', '新芽之月', '风信之月',
  '辉光之月', '繁盛之月', '旅人之月',
  '丰收之月', '赤叶之月', '静谧之月',
  '霜降之月', '长夜之月', '星见之月'
];
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

const PERIODS = [
  { id: 'morning', label: '晨', startHour: 5, endHour: 10 },
  { id: 'noon', label: '午', startHour: 11, endHour: 16 },
  { id: 'dusk', label: '暮', startHour: 17, endHour: 19 },
  { id: 'night', label: '夜', startHour: 20, endHour: 4 }
];

const FESTIVALS = {
  '1-1': '创生之日',
  '5-1': '夏至祭',
  '9-1': '慰灵日',
  '12-21': '冬至夜',
  '12-30': '神恩日',
  '12-31': '神恩日'
};

function periodFromHour(hour) {
  const h = ((Number(hour) || 0) % 24 + 24) % 24;
  if (h >= 5 && h <= 10) return 'morning';
  if (h >= 11 && h <= 16) return 'noon';
  if (h >= 17 && h <= 19) return 'dusk';
  return 'night';
}

function periodLabel(periodId) {
  const p = PERIODS.find(x => x.id === periodId);
  return p ? p.label : '午';
}

function periodIndex(periodId) {
  const idx = PERIODS.findIndex(x => x.id === periodId);
  return idx >= 0 ? idx : 1;
}

/**
 * Parse Astaria world time string, e.g. "复兴纪元488年-3月-15日-星期一-14:00".
 * Supports 30-day canonical months and safely clamps/tolerates day=31 if AI writes Gregorian days.
 */
function parseWorldTime(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  const m = /^(.*?)纪元\s*(\d+)年-(\d{1,2})月-(\d{1,2})日-星期([一二三四五六日天])-(\d{1,2})[:：](\d{2})$/.exec(str);
  if (!m) return null;

  const era = m[1].trim() || '复兴';
  const year = Number(m[2]);
  const month = Number(m[3]);
  const rawDay = Number(m[4]);
  const weekdayChar = m[5] === '天' ? '日' : m[5];
  const hour = Number(m[6]);
  const minute = Number(m[7]);

  if (![year, month, rawDay, hour, minute].every(Number.isFinite)) return null;
  if (month < 1 || month > 12 || rawDay < 1 || rawDay > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  // Canonical 30-day calendar index (clamp day 31 onto day 30 slot for 360-day celestial phase alignment)
  const day = Math.min(30, rawDay);
  const dayOfYear = (month - 1) * 30 + (day - 1); // 0..359
  const totalDays = (year - 1) * 360 + dayOfYear;
  const periodId = periodFromHour(hour);
  const pIdx = periodIndex(periodId);
  const totalSlots = totalDays * 4 + pIdx;

  return {
    raw: str,
    era,
    year,
    month,
    day: rawDay,
    canonicalDay: day,
    weekday: '星期' + weekdayChar,
    weekdayChar,
    hour,
    minute,
    periodId,
    periodLabel: periodLabel(periodId),
    periodIndex: pIdx,
    season: SEASONS[month - 1],
    seasonIndex: Math.floor((month - 1) / 3), // 0春 1夏 2秋 3冬
    monthName: MONTH_NAMES[month - 1],
    festival: FESTIVALS[`${month}-${rawDay}`] || '',
    dayOfYear,
    totalDays,
    totalSlots
  };
}

/**
 * Advance a parsed date by `deltaDays` in the 360-day Astaria calendar.
 */
function addDays(parsed, deltaDays) {
  if (!parsed) return null;
  const targetTotalDays = parsed.totalDays + deltaDays;
  const year = Math.floor(targetTotalDays / 360) + 1;
  const rem = ((targetTotalDays % 360) + 360) % 360;
  const month = Math.floor(rem / 30) + 1;
  const day = (rem % 30) + 1;
  const curWdIdx = WEEKDAYS.indexOf(parsed.weekdayChar);
  const nextWdChar = curWdIdx >= 0 ? WEEKDAYS[((curWdIdx + deltaDays) % 7 + 7) % 7] : '一';
  return {
    era: parsed.era,
    year,
    month,
    day,
    canonicalDay: day,
    weekday: '星期' + nextWdChar,
    weekdayChar: nextWdChar,
    hour: parsed.hour,
    minute: parsed.minute,
    periodId: parsed.periodId,
    periodLabel: parsed.periodLabel,
    periodIndex: parsed.periodIndex,
    season: SEASONS[month - 1],
    seasonIndex: Math.floor((month - 1) / 3),
    monthName: MONTH_NAMES[month - 1],
    festival: FESTIVALS[`${month}-${day}`] || '',
    dayOfYear: rem,
    totalDays: targetTotalDays,
    totalSlots: targetTotalDays * 4 + parsed.periodIndex
  };
}

/**
 * Compute moon phases, star ring, Tianwei comet & meteor shower, Double Star pendulum, Sky Clock.
 */
function getCelestialState(parsed, opts) {
  if (!parsed) return null;
  const o = opts || {};
  const isArctic = Boolean(o.isArctic);
  const eternalNight = Boolean(o.eternalNight);
  const { year, month, canonicalDay, rawDay = parsed.day, hour, minute, weekdayChar, totalDays } = parsed;

  // 1. Blue Moon (青月/风月): 30-day cycle; 15-16 full (魔力涨潮), 30 & 1 new (魔力落潮)
  const bluePhase = (canonicalDay - 1) / 30; // 0 = new moon on day 1, 0.5 = full moon on day 16
  let blueLabel = '盈凸月';
  let blueIllum = Math.round((1 - Math.cos(2 * Math.PI * ((canonicalDay - 1) / 29))) * 50);
  const manaTide = canonicalDay === 15 || canonicalDay === 16;
  const manaEbb = canonicalDay === 30 || canonicalDay === 1;
  if (manaEbb) { blueLabel = '新月(朔)'; blueIllum = canonicalDay === 30 ? 3 : 2; }
  else if (canonicalDay >= 2 && canonicalDay <= 6) { blueLabel = '蛾眉月'; }
  else if (canonicalDay >= 7 && canonicalDay <= 9) { blueLabel = '上弦月'; }
  else if (canonicalDay >= 10 && canonicalDay <= 14) { blueLabel = '盈凸月'; }
  else if (manaTide) { blueLabel = '满月(望)'; blueIllum = 100; }
  else if (canonicalDay >= 17 && canonicalDay <= 21) { blueLabel = '亏凸月'; }
  else if (canonicalDay >= 22 && canonicalDay <= 24) { blueLabel = '下弦月'; }
  else { blueLabel = '残月'; }

  // 2. Silver Moon (银月/霜月): 7/3 = 2.3333 day cycle; Bow & Wings on new/crescent/waning crescent
  const silverPeriod = 7 / 3;
  const silverFrac = (((totalDays + 0.35) % silverPeriod) + silverPeriod) % silverPeriod / silverPeriod;
  const silverIllum = Math.round((1 - Math.cos(2 * Math.PI * silverFrac)) * 50);
  const bowAndWingsWindow = silverIllum <= 38; // roughly 3-4 alternating nights per week
  let silverLabel = silverIllum >= 85 ? '满辉' : (silverIllum <= 18 ? '新月隐辉' : (bowAndWingsWindow ? '残/蛾眉(弓与翼)' : '半辉'));

  // 3. Red Moon (赤月/火月): 7/6 = 1.1667 day cycle
  const redPeriod = 7 / 6;
  const redFrac = (((totalDays + 0.1) % redPeriod) + redPeriod) % redPeriod / redPeriod;
  const redIllum = Math.round((1 - Math.cos(2 * Math.PI * redFrac)) * 50);
  const redLabel = redIllum >= 82 ? '盈辉' : (redIllum <= 20 ? '晦暗' : '半辉');

  // 4. White Night in Arctic (5-6月)
  const arcticWhiteNight = isArctic && !eternalNight && (month === 5 || month === 6);

  // 5. Star Ring (老银星环): hidden in Arctic (永冻冰原/白港) & during equinoxes (approx 3/15 & 9/15)
  const nearEquinox = (month === 3 && canonicalDay >= 13 && canonicalDay <= 17) || (month === 9 && canonicalDay >= 13 && canonicalDay <= 17);
  let ringState = '明亮反射期';
  if (isArctic) ringState = '极北圈不可见';
  else if (nearEquinox) ringState = '分点掠射隐没';
  else if (month >= 4 && month <= 8) ringState = '夏期明亮（星闪活跃）';
  else ringState = '冬期透光暗淡';

  // 6. Tianwei Comet (天帷星大彗): 8-year cycle anchored at 488 (8n prelude) & 489 (8n+1 return)
  const mod8 = ((year - 488) % 8 + 8) % 8;
  let cometStatus = '常规潜行（约半长彗尾）';
  let cometDaylight = false;
  let cometPeak = false;
  if (mod8 === 0) {
    // 488 prelude year: Mar-Aug all-day visible, Apr brightest (-8.1 mag)
    if (month >= 3 && month <= 8) {
      cometDaylight = true;
      cometPeak = month === 4;
      cometStatus = month === 4
        ? '回归前奏最盛（白昼可见·三层巨尾横天）'
        : '回归前奏（白昼隐约可见·彗尾绵长）';
    } else {
      cometStatus = '回归前奏期（晴夜明亮巨彗）';
    }
  } else if (mod8 === 1) {
    // 489 return year: Jun-Nov all-day visible, Oct brightest (-8.9 mag)
    if (month >= 6 && month <= 11) {
      cometDaylight = true;
      cometPeak = month === 10;
      cometStatus = month === 10
        ? '大彗回归极盛（白昼耀目·三层巨尾贯穹）'
        : '大彗回归期（白昼可见·彗尾绚烂）';
    } else {
      cometStatus = '大彗回归年（晴夜炽亮巨彗）';
    }
  } else if ((mod8 >= 5 && month === 4) || (mod8 >= 2 && mod8 <= 4 && month === 10)) {
    cometDaylight = true;
    cometStatus = '常规亮期（半长彗尾·晴日亦辨）';
  }

  // 7. Tianwei Meteor Shower: Main 4.1-4.10 (peak 4.2-4.4 & 4.8-4.9), Secondary 9.15-10.15 (peak 9.28-10.7, max 10.2)
  let meteorStatus = '';
  let meteorPeak = false;
  if (month === 4 && rawDay >= 1 && rawDay <= 10) {
    meteorPeak = (rawDay >= 2 && rawDay <= 4) || (rawDay >= 8 && rawDay <= 9);
    meteorStatus = meteorPeak ? '天帷星主季流星雨·极盛暴雨期' : '天帷星主季流星雨';
  } else if ((month === 9 && rawDay >= 15) || (month === 10 && rawDay <= 15)) {
    meteorPeak = (month === 9 && rawDay >= 28) || (month === 10 && rawDay <= 7);
    meteorStatus = meteorPeak ? '天帷星副季流星雨·高峰期' : '天帷星副季流星雨';
  }

  // 8. Double Star Pendulum (掩映双星之摆)
  let doubleStar = '双星并悬';
  if (weekdayChar === '日') doubleStar = '炽炬星遮掩守望星（日间微明·礼拜日）';
  else if (weekdayChar === '一' || weekdayChar === '二') doubleStar = '炽炬星居守望星之东';
  else if (weekdayChar === '三' || weekdayChar === '四') doubleStar = '守望星遮掩炽炬星（蓝红晕彩）';
  else doubleStar = '炽炬星居守望星之西';

  // 9. Sky Clock (星钟归中): 11:30-12:30 or 23:30-00:30
  const minsInDay = hour * 60 + minute;
  const skyClockWindow =
    (minsInDay >= 11 * 60 + 30 && minsInDay <= 12 * 60 + 30) ||
    minsInDay >= 23 * 60 + 30 ||
    minsInDay <= 30;

  return {
    blueMoon: { label: blueLabel, illum: blueIllum, manaTide, manaEbb },
    silverMoon: { label: silverLabel, illum: silverIllum, bowAndWingsWindow },
    redMoon: { label: redLabel, illum: redIllum },
    ringState,
    ringVisible: !isArctic && !nearEquinox && !arcticWhiteNight,
    cometStatus,
    cometDaylight,
    cometPeak,
    meteorStatus,
    meteorPeak,
    doubleStar,
    skyClockWindow,
    arcticWhiteNight,
    eternalNight
  };
}

// ---- regions.js ----
// 15 Astaria Meteorological Macro-Regions, Sanctuary Barriers, Micro-Terrain Tags & 11-to-15 Disaster Mapping
// Pure module: works identically in Node tests and TavernHelper browser bundle.

const REGIONS = [
  {
    id: 'exile_frozen',
    name: '永冻冰原与放逐之地',
    shortName: '永冻冰原',
    adminRegions: ['诺斯加德', '阿斯塔利亚'],
    nx: 0.305,
    ny: 0.275,
    climateType: 'arctic',
    // [spring, summer, autumn, winter] -> [temp, moist, magic] in 0..100
    seasonal: [
      [14, 34, 46],
      [28, 38, 48],
      [16, 42, 47],
      [6, 46, 50]
    ],
    ringHidden: true,
    whiteNightRegion: true,
    coldBias: true,
    tags: ['arctic', 'snowfield', 'exile', 'ancient_ruin'],
    keywords: ['永冻冰原', '放逐之地', '绝东关', '血苔原', '废渣山', '毒麦原', '隐风关', '永冻冰港', '北部冻海', '深海大漩涡', '破冰船', '寒渊海峡'],
    subRegions: [
      { id: 'exile_ice_port', name: '永冻冰港与冻海', axisDelta: { temp: -2, moist: 8, magic: 0 }, tags: ['coast', 'arctic'], keywords: ['永冻冰港', '北部冻海', '深海大漩涡', '破冰船', '外苍白海'], notes: '浮冰与冰海交接的极寒航道。' },
      { id: 'exile_blood_tundra', name: '血苔原与绝东放逐带', axisDelta: { temp: 0, moist: -4, magic: 4 }, tags: ['arctic', 'snowfield', 'exile', 'battlefield'], keywords: ['血苔原', '废渣山', '毒麦原', '绝东关', '放逐之地'], notes: '干寒风雪与古战痕交错的荒原。' },
      { id: 'exile_hidden_wind', name: '隐风关与寒渊海峡', axisDelta: { temp: -4, moist: 2, magic: 2 }, tags: ['mountain', 'arctic', 'coast'], keywords: ['隐风关', '寒渊海峡', '永冻冰原'], notes: '凛风穿峡的冰原前沿关隘。' }
    ],
    notes: '极北酷寒，星环不可见；5至6月白夜整夜浅暮不见星穹与极光；受白霜之潮直接威胁。'
  },
  {
    id: 'nosgard',
    name: '诺斯加德联盟',
    shortName: '诺斯加德',
    adminRegions: ['诺斯加德'],
    nx: 0.635,
    ny: 0.365,
    climateType: 'subarctic_maritime',
    seasonal: [
      [28, 48, 48],
      [44, 52, 50],
      [30, 56, 49],
      [16, 62, 50]
    ],
    ringHiddenAreas: ['白港'],
    whiteNightAreas: ['白港', '长夜之境'],
    tags: ['arctic_edge', 'coast', 'snowfield', 'forest', 'hotspring'],
    keywords: ['诺斯加德', '苍白海', '内苍白海', '外苍白海', '白港', '凛风渡', '霜镜港', '雾凇海岸', '白曜城', '云息盆地', '鎏金沃土', '琥珀加德', '灰岩镇', '霜叶之森', '林歌城', '风切半岛', '风切堡', '龙吼堡垒', '长夜之境', '永夜长垣', '挽歌堡', '凛冬大学', '诸王陵寝', '北境内海船', '热泉坊'],
    subRegions: [
      { id: 'nosgard_whiteport', name: '白港（极北白夜圈）', axisDelta: { temp: -4, moist: 8, magic: 2 }, tags: ['coast', 'arctic_edge', 'city'], keywords: ['白港', '内苍白海', '挽歌堡'], notes: '极北不冻海港，星环不可见且盛夏有白夜。' },
      { id: 'nosgard_frostcoast', name: '霜镜与雾凇海岸', axisDelta: { temp: -2, moist: 6, magic: 0 }, tags: ['coast', 'snowfield', 'hotspring'], keywords: ['凛风渡', '霜镜港', '雾凇海岸', '热泉坊', '北境内海船'], notes: '湿寒多海雾与地热温泉的北境沿岸。' },
      { id: 'nosgard_valleys', name: '鎏金沃土与琥珀谷', axisDelta: { temp: 4, moist: -2, magic: 0 }, tags: ['forest', 'plain', 'hotspring'], keywords: ['鎏金沃土', '琥珀加德', '云息盆地', '灰岩镇', '霜叶之森', '林歌城', '白曜城', '凛冬大学'], notes: '受地热谷地温润调节的诺斯加德内陆。' },
      { id: 'nosgard_windcut', name: '风切半岛与长夜边塞', axisDelta: { temp: -6, moist: 0, magic: 4 }, tags: ['coast', 'mountain', 'snowfield'], keywords: ['风切半岛', '风切堡', '龙吼堡垒', '长夜之境', '永夜长垣', '诸王陵寝', '诺斯加德', '苍白海'], notes: '寒风呼啸、近接长夜幕线的北疆要塞。' }
    ],
    notes: '受苍白海调节较冰原温和，冬季多雪与海浩；白港北段属极北圈，星环不可见且盛夏有白夜。'
  },
  {
    id: 'frost_ridge',
    name: '碎冕冰脊与碧霜寒地',
    shortName: '碎冕·碧霜',
    adminRegions: ['诺斯加德', '奥古斯提姆'],
    nx: 0.510,
    ny: 0.420,
    climateType: 'alpine_cold',
    seasonal: [
      [26, 46, 46],
      [42, 48, 48],
      [28, 50, 47],
      [15, 58, 48]
    ],
    tags: ['mountain', 'snowfield', 'forest', 'cold'],
    keywords: ['碎冕冰脊', '低语针叶林', '碧霜省', '霜临城', '银溪镇', '圣日镇', '冰峨镇', '雪下小屋', '白石镇', '白石修道院'],
    subRegions: [
      { id: 'frost_ridge_spine', name: '碎冕高脊与低语针叶林', axisDelta: { temp: -4, moist: 0, magic: 2 }, tags: ['mountain', 'forest', 'snowfield'], keywords: ['碎冕冰脊', '低语针叶林', '冰峨镇', '雪下小屋'], notes: '高寒针叶林脊线，冬日多钻石尘。' },
      { id: 'frost_ridge_bishops', name: '碧霜省（霜临城/银溪）', axisDelta: { temp: 2, moist: 2, magic: 0 }, tags: ['snowfield', 'cold', 'city'], keywords: ['碧霜省', '霜临城', '银溪镇', '圣日镇'], notes: '碧霜城镇河谷，雪霁常现日晕。' },
      { id: 'frost_ridge_whitestone', name: '白石修道院山道', axisDelta: { temp: -2, moist: -4, magic: 4 }, tags: ['mountain', 'church', 'road'], keywords: ['白石镇', '白石修道院'], notes: '山道冷冽清肃，钟声透雪传远。' }
    ],
    notes: '高寒山脊与针叶林过渡带，干冷多风，冬季常有幻日、钻石尘与暴风雪。'
  },
  {
    id: 'augustium',
    name: '奥古斯提姆帝国腹地',
    shortName: '帝国腹地',
    adminRegions: ['奥古斯提姆'],
    nx: 0.535,
    ny: 0.565,
    climateType: 'temperate_plain',
    seasonal: [
      [50, 48, 50],
      [66, 52, 52],
      [48, 46, 50],
      [32, 44, 48]
    ],
    tags: ['plain', 'city', 'farmland', 'road', 'church', 'forge', 'battlefield'],
    keywords: ['奥古斯提姆', '艾瑟嘉德', '艾瑟尼亚', '辉光台地', '维里迪斯', '金谷城', '红丘省', '暮林城', '风车镇', '索莱尔', '翠庭城', '渡鸦港', '驰原省', '红叶镇', '铁炉堡', '熔铁城', '帝国'],
    subRegions: [
      { id: 'augustium_capital', name: '帝都辉光台地', axisDelta: { temp: 2, moist: 0, magic: 4 }, tags: ['city', 'church', 'plain'], keywords: ['艾瑟嘉德', '艾瑟尼亚', '辉光台地', '维里迪斯', '金谷城'], notes: '中心王都与台地城邦，气候平和繁华。' },
      { id: 'augustium_redhill', name: '红丘农垦与暮林带', axisDelta: { temp: 0, moist: 4, magic: 0 }, tags: ['plain', 'farmland', 'forest'], keywords: ['红丘省', '暮林城', '风车镇'], notes: '多晨露薄雾的丰饶农林丘陵。' },
      { id: 'augustium_chiyuan', name: '驰原商道与索莱尔', axisDelta: { temp: 2, moist: -4, magic: 0 }, tags: ['road', 'plain', 'battlefield'], keywords: ['索莱尔', '索莱尔省', '索莱尔沿海', '翠庭城', '驰原省', '红叶镇'], notes: '开阔官道、秋林古道与索莱尔东南缘沿海地带。' },
      { id: 'augustium_raven', name: '渡鸦港沿海', axisDelta: { temp: 0, moist: 10, magic: 2 }, tags: ['coast', 'port', 'city'], keywords: ['渡鸦港'], notes: '受海风调节、较腹地湿润的帝国商港。' },
      { id: 'augustium_forge', name: '铁炉堡与熔铁矿区', axisDelta: { temp: 8, moist: -8, magic: 2 }, tags: ['forge', 'mountain'], keywords: ['铁炉堡', '熔铁城'], notes: '炉火余温与燥风并存的工匠重镇。' }
    ],
    notes: '四季分明的大陆中心平原，官道与农垦繁盛；沿海渡鸦港偶受海风影响。'
  },
  {
    id: 'bernes_fog',
    name: '伯伦斯法环与雾晶港',
    shortName: '伯伦斯·雾晶',
    adminRegions: ['雾晶港'],
    nx: 0.678,
    ny: 0.558,
    climateType: 'mist_coast',
    seasonal: [
      [42, 66, 62],
      [56, 64, 65],
      [44, 68, 63],
      [30, 52, 66]
    ],
    tags: ['coast', 'port', 'mist', 'arcane', 'academy'],
    keywords: ['雾晶港', '伯伦斯', '伯伦斯法环', '伯伦斯枢纽', '汐潮学园区', '照雾台地', '雾晶学院'],
    subRegions: [
      { id: 'bernes_port', name: '雾晶港湾与照雾台地', axisDelta: { temp: 0, moist: 6, magic: 0 }, tags: ['coast', 'port', 'mist'], keywords: ['雾晶港', '照雾台地', '伯伦斯'], notes: '三色海雾常聚港湾，12月多澄澈极光。' },
      { id: 'bernes_academy', name: '汐潮学园区（雾晶学院）', axisDelta: { temp: 2, moist: 0, magic: 6 }, tags: ['academy', 'arcane', 'mist'], keywords: ['汐潮学园区', '雾晶学院'], notes: '受细雨结界护持的高阶魔导学园。' },
      { id: 'bernes_nexus', name: '伯伦斯法环与高空枢纽', axisDelta: { temp: -4, moist: -10, magic: 10 }, tags: ['arcane', 'mountain', 'holy'], keywords: ['伯伦斯法环', '伯伦斯枢纽'], notes: '公理结界稳定的高空浮枢魔力带。' }
    ],
    notes: '终年多雨雪与三色海雾，唯12月（星见之月）海雾散尽极易见极光；枢纽与雾晶学院受结界庇护。'
  },
  {
    id: 'vania_peaks',
    name: '神迹群山与梵尼亚',
    shortName: '梵尼亚云巅',
    adminRegions: ['梵尼亚'],
    nx: 0.403,
    ny: 0.495,
    climateType: 'high_alpine',
    seasonal: [
      [34, 52, 56],
      [48, 56, 58],
      [36, 50, 56],
      [20, 54, 55]
    ],
    tags: ['mountain', 'high_altitude', 'cliff', 'cloudsea', 'holy'],
    keywords: ['梵尼亚', '翼民圣国', '神迹群山', '圣都', '主峰圣域', '穹顶圣域', '群峰地带', '栖羽城', '净羽台', '光砾坪', '曙峰', '月岭', '浴羽屿', '群山空域', '泣歌云海', '泣空遗迹', '艾琉德雷姆', '山脚聚集地', '风切崖'],
    subRegions: [
      { id: 'vania_sanctum', name: '圣都主峰圣域', axisDelta: { temp: -2, moist: -4, magic: 8 }, tags: ['holy', 'mountain', 'high_altitude'], keywords: ['圣都', '主峰圣域', '穹顶圣域', '梵尼亚', '翼民圣国'], notes: '翼民圣都云顶，魔力圣辉较盛。' },
      { id: 'vania_peaks_high', name: '栖羽曙月群峰', axisDelta: { temp: -6, moist: 4, magic: 2 }, tags: ['mountain', 'high_altitude', 'cloudsea'], keywords: ['群峰地带', '栖羽城', '净羽台', '光砾坪', '曙峰', '月岭', '浴羽屿', '群山空域', '艾琉德雷姆'], notes: '陡峭高空群峰与浮岛，强风与云隙多。' },
      { id: 'vania_cloudsea', name: '泣歌云海与风切崖', axisDelta: { temp: -4, moist: 8, magic: 4 }, tags: ['cliff', 'cloudsea', 'ruin'], keywords: ['泣歌云海', '泣空遗迹', '山脚聚集地', '风切崖', '神迹群山'], notes: '雨后云瀑最易汇聚的山腰与悬崖。' }
    ],
    notes: '高海拔云巅圣域，垂直气候剧烈；雨后破晓黄昏极易生云海云瀑，高空慎防空层错位与乱流。'
  },
  {
    id: 'beast_steppe',
    name: '兽族大草原',
    shortName: '兽族大草原',
    adminRegions: ['兽族联盟'],
    nx: 0.255,
    ny: 0.585,
    climateType: 'steppe',
    seasonal: [
      [48, 42, 48],
      [64, 46, 50],
      [46, 36, 48],
      [26, 38, 46]
    ],
    tags: ['grassland', 'plain', 'wind', 'steppe'],
    keywords: ['兽族联盟', '卡拉什利亚斯', '风语草原', '恒风草原', '月隐谷原', '风痕草原', '风信子城', '石蒜城', '鼠族王国', '比比喇泊', '兽爪湖', '葱茵湖', '鹿鸣峡湾', '风泣雪原', '巨熊城', '天霜王国'],
    subRegions: [
      { id: 'beast_kalash', name: '风语与恒风大草原', axisDelta: { temp: 2, moist: -4, magic: 0 }, tags: ['grassland', 'wind', 'steppe'], keywords: ['卡拉什利亚斯', '风语草原', '恒风草原', '月隐谷原', '风痕草原', '风信子城', '石蒜城', '兽族联盟'], notes: '长风不息的开阔牧场与部落王庭。' },
      { id: 'beast_lakes', name: '河湖峡湾与鼠族谷', axisDelta: { temp: 0, moist: 10, magic: 0 }, tags: ['plain', 'grassland', 'coast'], keywords: ['鼠族王国', '比比喇泊', '兽爪湖', '葱茵湖', '鹿鸣峡湾'], notes: '水系滋养、雾露偏丰的河湖绿谷。' },
      { id: 'beast_frost', name: '风泣雪原与天霜北疆', axisDelta: { temp: -14, moist: 4, magic: 2 }, tags: ['snowfield', 'cold', 'steppe'], keywords: ['风泣雪原', '巨熊城', '天霜王国'], notes: '紧邻寒带的北疆雪原，常比草原更早降雪。' }
    ],
    notes: '风脉辽阔的长风草海，春多绒风、夏秋警惕旱季火风暴、初冬警惕冻灾封原。'
  },
  {
    id: 'storm_desert',
    name: '暴风沙漠',
    shortName: '暴风沙漠',
    adminRegions: ['兽族联盟'],
    nx: 0.239,
    ny: 0.525,
    climateType: 'storm_desert',
    seasonal: [
      [62, 22, 54],
      [78, 24, 55],
      [60, 20, 54],
      [42, 20, 52]
    ],
    fiveDayRainRule: true,
    tags: ['desert', 'wind', 'mineral'],
    keywords: ['暴风沙漠', '巡天王庭', '巡天巨兽', '啸风沙原', '沉沙砾谷', '巨兽背庭', '晶脉荒丘', '匿泉'],
    subRegions: [
      { id: 'storm_desert_sands', name: '啸风沙原与沉沙谷', axisDelta: { temp: 2, moist: -2, magic: 0 }, tags: ['desert', 'wind'], keywords: ['暴风沙漠', '啸风沙原', '沉沙砾谷'], notes: '黄沙与烈风肆虐的核心大漠，五日必雨。' },
      { id: 'storm_desert_behemoth', name: '巡天王庭（巨兽背庭）', axisDelta: { temp: -2, moist: 0, magic: 8 }, tags: ['desert', 'wind', 'holy'], keywords: ['巡天王庭', '巡天巨兽', '巨兽背庭'], notes: '巡天巨兽背甲王庭，易受巨兽地动余波。' },
      { id: 'storm_desert_crystal', name: '晶脉荒丘与匿泉', axisDelta: { temp: -2, moist: 10, magic: 6 }, tags: ['desert', 'mineral', 'oasis'], keywords: ['晶脉荒丘', '匿泉'], notes: '矿晶与地下匿泉润泽的绿洲微区。' }
    ],
    notes: '干燥多烈风与沙尘，严格遵循「每五日必降雨一次」特殊法则；巡天巨兽移步时偶发地动。'
  },
  {
    id: 'dragon_spine',
    name: '龙脊山脉与冬帷林海',
    shortName: '龙脊·冬帷',
    adminRegions: ['兽族联盟'],
    nx: 0.112,
    ny: 0.558,
    climateType: 'volcanic_geothermal',
    seasonal: [
      [54, 62, 56],
      [70, 68, 58],
      [52, 60, 56],
      [34, 58, 55]
    ],
    tags: ['volcano', 'mountain', 'forest', 'hotspring', 'wetland'],
    keywords: ['龙脊山脉', '龙眠之地', '冬帷林海', '冬帷林盘', '蒸云腹林', '烬骨谷', '龙眠余烬', '天镜湖', '龙渊京', '蝾螈王朝', '炽岭'],
    subRegions: [
      { id: 'dragon_winter_forest', name: '冬帷与蒸云腹林', axisDelta: { temp: 2, moist: 8, magic: 0 }, tags: ['forest', 'hotspring', 'wetland'], keywords: ['冬帷林海', '冬帷林盘', '蒸云腹林', '龙脊山脉'], notes: '热泉水汽升腾、四季常见暖雾的密林。' },
      { id: 'dragon_mirror_lake', name: '龙渊京与天镜湖', axisDelta: { temp: 0, moist: 4, magic: 6 }, tags: ['hotspring', 'city', 'mountain'], keywords: ['龙渊京', '天镜湖', '蝾螈王朝', '龙眠之地'], notes: '湖光映空、受古龙眠梦魔力余波浸润。' },
      { id: 'dragon_ember_ridge', name: '烬骨谷与炽岭火山带', axisDelta: { temp: 12, moist: -10, magic: 8 }, tags: ['volcano', 'hotspring', 'ash'], keywords: ['烬骨谷', '龙眠余烬', '炽岭'], notes: '地热炙烤与火山灰气交织的高温荒谷。' }
    ],
    notes: '活火山地热与湿热林海交织，温差大、多蒸汽热雾与暖雪；深处受曜日龙姬眠梦余波影响。'
  },
  {
    id: 'kemosh',
    name: '克摩什大陆',
    shortName: '克摩什大陆',
    adminRegions: ['克摩什大陆'],
    nx: 0.088,
    ny: 0.855,
    climateType: 'dragon_wild',
    seasonal: [
      [64, 46, 66],
      [82, 48, 70],
      [66, 44, 66],
      [48, 42, 64]
    ],
    tags: ['volcano', 'dragon', 'ash', 'ruin'],
    keywords: ['克摩什', '巨龙大陆', '龙头大陆', '绝望之巢', '巨龙之井', '尖刺山'],
    subRegions: [
      { id: 'kemosh_nest', name: '绝望之巢与灰烬荒岭', axisDelta: { temp: 4, moist: -4, magic: 4 }, tags: ['volcano', 'ash', 'dragon'], keywords: ['绝望之巢', '克摩什', '巨龙大陆', '龙头大陆'], notes: '炽灰漫空、巨龙气息盘桓的高热地段。' },
      { id: 'kemosh_well', name: '巨龙之井与尖刺山', axisDelta: { temp: -2, moist: 2, magic: 10 }, tags: ['volcano', 'ruin', 'dragon'], keywords: ['巨龙之井', '尖刺山'], notes: '魔力乱流最为活跃的险峻群峰与深井。' }
    ],
    notes: '极西巨龙盘踞之异土，多火山灰与燥热乱流；全大陆唯有此处可见上位奇观「蚀日」。'
  },
  {
    id: 'elven_court',
    name: '精灵王庭 · 卢森提亚',
    shortName: '精灵王庭',
    adminRegions: ['精灵王庭'],
    nx: 0.205,
    ny: 0.835,
    climateType: 'magical_forest_coast',
    seasonal: [
      [52, 56, 68],
      [66, 60, 70],
      [50, 54, 68],
      [38, 50, 66]
    ],
    tags: ['forest', 'coast', 'arcane', 'fairy', 'cliff'],
    keywords: ['精灵王庭', '卢森提亚', '卢泰西亚', '艾尔文海姆', '眠根谷', '星辰崖', '烁露林间', '白焰港', '星冕港', '暗澜群岛', '沉月城', '黑方舟', '西部海峡', '北部边境带', '东部山林区', '中央平原区', '南部沿海带', '东南山海区', '曙光瞭望'],
    subRegions: [
      { id: 'elven_capital', name: '卢森提亚王城与林间平原', axisDelta: { temp: 0, moist: 0, magic: 6 }, tags: ['forest', 'arcane', 'fairy'], keywords: ['精灵王庭', '卢森提亚', '卢泰西亚', '中央平原区', '烁露林间', '东部山林区'], notes: '世界树根脉拂润的常青古林王都。' },
      { id: 'elven_root_cliff', name: '眠根谷与星辰北崖', axisDelta: { temp: -4, moist: 4, magic: 4 }, tags: ['forest', 'cliff', 'fairy'], keywords: ['艾尔文海姆', '眠根谷', '星辰崖', '北部边境带', '曙光瞭望'], notes: '临崖星风凉爽、易赏夜空星辉的北缘谷地。' },
      { id: 'elven_ports', name: '白焰星冕沿海港带', axisDelta: { temp: 2, moist: 8, magic: 2 }, tags: ['coast', 'port', 'arcane'], keywords: ['白焰港', '星冕港', '南部沿海带', '东南山海区', '西部海峡'], notes: '暖湿海风与港口魔法灯火相映的海岸。' },
      { id: 'elven_dark_isles', name: '暗澜群岛与沉月黑方舟', axisDelta: { temp: -4, moist: 10, magic: 8 }, tags: ['coast', 'island', 'arcane'], keywords: ['暗澜群岛', '沉月城', '黑方舟'], notes: '魔流沉郁、海雾深锁的外海群岛。' }
    ],
    notes: '世界树与海洋滋养的丰沛魔力半岛，德鲁伊元素与星穹天象交融极盛，外海暗澜群岛暗流涌动。'
  },
  {
    id: 'endless_trees',
    name: '无尽树海与瓦伦蒂亚',
    shortName: '无尽树海',
    adminRegions: ['无尽树海', '奥古斯提姆'],
    nx: 0.390,
    ny: 0.770,
    climateType: 'rainforest',
    seasonal: [
      [52, 78, 62],
      [64, 84, 65],
      [52, 76, 62],
      [42, 70, 60]
    ],
    tags: ['rainforest', 'forest', 'river', 'ruin', 'academy'],
    keywords: ['无尽树海', '瓦伦蒂亚', '诺瓦·瓦伦蒂亚', '诺瓦尔河', '诺瓦尔峡谷', '永寂雷林', '永寂密林', '真菌洼地', '埋骨圣所', '第一前哨站', '黑色据点', '白色据点', '文明哨站', '生态瓶', '臭鱼窝', '无尽地城', '辰钟省', '时钟塔', '迷雾村', '边陲之国'],
    subRegions: [
      { id: 'trees_valencia', name: '瓦伦蒂亚与辰钟内城', axisDelta: { temp: 2, moist: -6, magic: 6 }, tags: ['academy', 'city', 'rainforest'], keywords: ['瓦伦蒂亚', '诺瓦·瓦伦蒂亚', '辰钟省', '时钟塔', '无尽地城'], notes: '结界法阵调律温湿的林海枢纽城邦。' },
      { id: 'trees_thunder_rot', name: '永寂雷林与真菌洼地', axisDelta: { temp: -2, moist: 8, magic: 6 }, tags: ['rainforest', 'ruin', 'swamp'], keywords: ['永寂雷林', '永寂密林', '真菌洼地', '埋骨圣所', '无尽树海'], notes: '终年闷湿多雷暴与菌雾的深邃原始雨林。' },
      { id: 'trees_outposts', name: '诺瓦尔河谷与前哨带', axisDelta: { temp: 0, moist: 4, magic: -2 }, tags: ['river', 'road', 'forest'], keywords: ['诺瓦尔河', '诺瓦尔峡谷', '第一前哨站', '黑色据点', '白色据点', '文明哨站', '生态瓶', '臭鱼窝', '迷雾村', '边陲之国'], notes: '河谷湿气与外围边陲营地聚落带。' }
    ],
    notes: '受渊脉龙姬影响终年湿冷多雨的巨型魔法雨林；瓦伦蒂亚内城与时钟塔内城有气候结界护持。'
  },
  {
    id: 'wailing_swamp',
    name: '悲鸣沼泽',
    shortName: '悲鸣沼泽',
    adminRegions: ['悲鸣沼泽'],
    nx: 0.468,
    ny: 0.848,
    climateType: 'necrotic_swamp',
    seasonal: [
      [46, 74, 58],
      [58, 76, 60],
      [44, 72, 58],
      [34, 68, 56]
    ],
    tags: ['swamp', 'undead', 'ruin', 'mist'],
    keywords: ['悲鸣沼泽', '骸响之都', '伯恩·瑞瑟喃斯', '永夜盟约', '诺克瓦罗斯', '黑沼镇', '龙骨丘陵', '亡灵帝国'],
    subRegions: [
      { id: 'swamp_resonance', name: '骸响之都（永夜盟约）', axisDelta: { temp: -2, moist: -4, magic: 6 }, tags: ['city', 'undead', 'swamp'], keywords: ['骸响之都', '伯恩·瑞瑟喃斯', '永夜盟约', '亡灵帝国', '悲鸣沼泽'], notes: '亡灵都会，阴凉魔导暗灯与冷雾交织。' },
      { id: 'swamp_blackmire', name: '黑沼镇与深沼雾区', axisDelta: { temp: 0, moist: 8, magic: 2 }, tags: ['swamp', 'mist'], keywords: ['黑沼镇'], notes: '湿泥重雾弥漫、多鬼火冷光的沼泽低地。' },
      { id: 'swamp_bonehills', name: '龙骨丘陵与诺克瓦罗斯', axisDelta: { temp: -4, moist: 0, magic: 8 }, tags: ['ruin', 'undead', 'swamp'], keywords: ['龙骨丘陵', '诺克瓦罗斯'], notes: '荒丘遗骸遍布、阴寒魔力凝聚之域。' }
    ],
    notes: '亡灵死气与阴冷浓雾终年徘徊的南境绝域，雾夜易生冷火鬼火与死霾。'
  },
  {
    id: 'sahra',
    name: '萨赫拉赤金沙海',
    shortName: '萨赫拉沙海',
    adminRegions: ['萨赫拉'],
    nx: 0.528,
    ny: 0.735,
    climateType: 'arid_desert',
    seasonal: [
      [70, 14, 44],
      [90, 10, 46],
      [74, 16, 45],
      [52, 18, 44]
    ],
    tags: ['desert', 'oasis', 'canyon', 'coast_east'],
    keywords: ['萨赫拉', '赤金沙海', '绿洲城邦区', '阿兹哈尔', '拜特·纳尔', '拜特纳尔', '达尔·苏克', '达尔苏克', '巴哈尔港', '鹰之山脉', '阿勒穆特', '金蚀荒海', '金砂旱坡'],
    subRegions: [
      { id: 'sahra_oasis', name: '阿兹哈尔绿洲城邦', axisDelta: { temp: -4, moist: 12, magic: 0 }, tags: ['oasis', 'city', 'desert'], keywords: ['绿洲城邦区', '阿兹哈尔', '拜特·纳尔', '拜特纳尔', '达尔·苏克', '达尔苏克'], notes: '坎儿井与棕榈荫蔽下的凉爽绿洲聚落。' },
      { id: 'sahra_dunes', name: '赤金与金蚀沙海腹地', axisDelta: { temp: 4, moist: -4, magic: 0 }, tags: ['desert', 'wind'], keywords: ['萨赫拉', '赤金沙海', '金蚀荒海', '金砂旱坡'], notes: '极旱炽日与流沙狂飙的核心荒漠。' },
      { id: 'sahra_coast', name: '巴哈尔港东岸', axisDelta: { temp: -2, moist: 16, magic: 2 }, tags: ['coast', 'port', 'desert'], keywords: ['巴哈尔港'], notes: '面临无尽东海、兼具海汽与热风的港口。' },
      { id: 'sahra_eagle', name: '鹰之山脉岩岭', axisDelta: { temp: -8, moist: -2, magic: 4 }, tags: ['mountain', 'canyon', 'desert'], keywords: ['鹰之山脉', '阿勒穆特'], notes: '高峻风化峡谷，日落后岩壁偶现归火石息。' }
    ],
    notes: '烈日炎烤的赤金汪洋，8月进入沙暴高发季；日落岩壁偶现归火石息，夜空星象澄澈。'
  },
  {
    id: 'solentis',
    name: '索伦蒂斯与碎星群岛',
    shortName: '索伦蒂斯',
    adminRegions: ['索伦蒂斯'],
    nx: 0.695,
    ny: 0.785,
    climateType: 'tropical_marine',
    seasonal: [
      [60, 58, 54],
      [76, 68, 56],
      [62, 60, 55],
      [48, 52, 52]
    ],
    tags: ['coast', 'ocean', 'port', 'island'],
    keywords: ['索伦蒂斯', '潮汐王座', '漂流环礁', '银月湾', '银帆城', '珍珠湾', '风暴堡', '怒涛海峡', '镇海坝', '琉璃镇', '香氛港', '冲积大平原', '赛瑞利亚', '苍籁剧场', '碎星群岛', '蓝泪岛', '星眠之岛', '落星之岛', '龙角港', '外海岛链', '东海航线', '无尽海', '商船', '魔导客船', '魔导战船'],
    subRegions: [
      { id: 'solentis_bay', name: '银月珍珠湾与内陆平原', axisDelta: { temp: 0, moist: 0, magic: 0 }, tags: ['coast', 'port', 'plain'], keywords: ['索伦蒂斯', '银月湾', '银帆城', '珍珠湾', '香氛港', '冲积大平原', '赛瑞利亚', '苍籁剧场', '琉璃镇'], notes: '气候温煦宜人的港湾都会与商贸平原。' },
      { id: 'solentis_throne', name: '潮汐王座与漂流环礁', axisDelta: { temp: -2, moist: 6, magic: 8 }, tags: ['ocean', 'island', 'arcane'], keywords: ['潮汐王座', '漂流环礁'], notes: '魔力涌潮强盛的环礁深海法阵区。' },
      { id: 'solentis_roaring', name: '怒涛海峡与风暴堡', axisDelta: { temp: -4, moist: 8, magic: 2 }, tags: ['ocean', 'coast', 'wind'], keywords: ['风暴堡', '怒涛海峡', '镇海坝'], notes: '风浪奔涌、夏秋多阵风与海涌的海峡前哨。' },
      { id: 'solentis_shattered', name: '碎星外海群岛与航线', axisDelta: { temp: 2, moist: 10, magic: 4 }, tags: ['ocean', 'island'], keywords: ['碎星群岛', '蓝泪岛', '星眠之岛', '落星之岛', '龙角港', '外海岛链', '东海航线', '无尽海', '商船', '魔导客船', '魔导战船'], notes: '星辉海面与零散群岛航道。' }
    ],
    notes: '温暖繁荣的海洋贸易带，盛夏至初秋沿海谨防台风；潮汐王座内环受深海法阵庇护。'
  }
];

const REGION_BY_ID = {};
const SUBREGION_BY_ID = {};
REGIONS.forEach(r => {
  REGION_BY_ID[r.id] = r;
  (r.subRegions || []).forEach(sr => {
    sr.regionId = r.id;
    SUBREGION_BY_ID[sr.id] = sr;
  });
});

function getSubRegionsForRegion(regionId) {
  const reg = REGION_BY_ID[regionId];
  return (reg && Array.isArray(reg.subRegions)) ? reg.subRegions : [];
}

// Five climate barrier sanctuaries defined in [DLC][天气][世界天象总览]
const SANCTUARIES = [
  { name: '雾晶学院结界', pattern: /雾晶学院/, regionId: 'bernes_fog', desc: '学院细雨结界隔绝外界浓毒海雾与严寒暴风' },
  { name: '瓦伦蒂亚内城', pattern: /瓦伦蒂亚(?!.*外环)|诺瓦·瓦伦蒂亚/, regionId: 'endless_trees', desc: '大型气候法阵护持，城内免受极端暴雨与腐雨直袭' },
  { name: '时钟塔内城', pattern: /时钟塔(?!.*外)/, regionId: 'endless_trees', desc: '时钟塔魔导结界稳固城内温湿与晴雨' },
  { name: '潮汐王座内环', pattern: /潮汐王座(?!.*(外环|漂流环礁))/, regionId: 'solentis', desc: '深海潮汐结界庇护内环海域免受狂风巨浪侵袭' },
  { name: '伯伦斯枢纽', pattern: /伯伦斯枢纽|伯伦斯法环(?!.*(雾晶|外))/, regionId: 'bernes_fog', desc: '高空公理结界维持云巅枢纽恒温晴朗' },
  { name: '皇宫内院结界', pattern: /(?:帝国|艾瑟嘉德)?皇宫内院|圣殿内院/, regionId: 'augustium', desc: '恒温常润魔导结界隔绝外界风雨严寒' }
];

// Explicit mapping from uid=105 11 admin regions + disaster name -> exact meteorological region IDs
const ADMIN_TO_REGIONS = {
  '雾晶港': ['bernes_fog'],
  '索伦蒂斯': ['solentis'],
  '萨赫拉': ['sahra'],
  '精灵王庭': ['elven_court'],
  '无尽树海': ['endless_trees'],
  '悲鸣沼泽': ['wailing_swamp'],
  '兽族联盟': ['beast_steppe', 'storm_desert', 'dragon_spine'],
  '诺斯加德': ['nosgard', 'exile_frozen', 'frost_ridge'],
  '梵尼亚': ['vania_peaks'],
  '奥古斯提姆': ['augustium', 'frost_ridge', 'endless_trees'],
  '克摩什大陆': ['kemosh'],
  '阿斯塔利亚': ['augustium']
};

const DISASTER_REGION_OVERRIDES = {
  '火风暴': ['beast_steppe'],
  '黑沙过境': ['sahra'],
  '三色海雾登陆': ['bernes_fog'],
  '咆哮带南移': ['solentis'],
  '蚀界魔力倒灌': ['elven_court'],
  '腐雨': ['endless_trees'],
  '绿瘴': ['endless_trees'],
  '空层错位': ['vania_peaks'],
  '死霾': ['wailing_swamp'],
  '白霜': ['exile_frozen', 'nosgard'],
  '大雪灾': ['nosgard', 'frost_ridge'],
  '冻灾': ['beast_steppe', 'augustium']
};

function mapDisasterToRegions(disasterName, adminRegion, playerLocation) {
  const name = String(disasterName || '').trim();
  const admin = String(adminRegion || '').trim();
  const loc = String(playerLocation || '').trim();

  if (name === '白霜') return ['exile_frozen', 'nosgard'];

  // If disaster is strictly bound to one meteorological zone, do not spill into unrelated sub-zones (e.g. 火风暴 != 暴风沙漠)
  if (DISASTER_REGION_OVERRIDES[name]) {
    const base = DISASTER_REGION_OVERRIDES[name];
    // For multi-zone disasters (like 冻灾 / 大雪灾), narrow by adminRegion when possible
    if (admin === '兽族联盟' && name === '冻灾') return ['beast_steppe'];
    if (admin === '奥古斯提姆' && name === '冻灾') return ['augustium', 'frost_ridge'];
    if (admin === '诺斯加德' && name === '大雪灾') return ['nosgard'];
    if (admin === '奥古斯提姆' && name === '大雪灾') return ['frost_ridge'];
    return base;
  }

  // Generic continental disasters (地震, 海啸, 黑色地狱, 地脉断裂, 陨石坠落, 蝗灾, 大旱, 魔力干涸, 魔力爆鸣)
  if (loc) {
    const resolved = resolveLocation(loc);
    if (resolved && resolved.region) {
      const candidates = ADMIN_TO_REGIONS[admin] || [];
      if (!candidates.length || candidates.includes(resolved.regionId)) {
        return [resolved.regionId];
      }
    }
  }
  const list = ADMIN_TO_REGIONS[admin];
  if (list && list.length) return [list[0]];
  return ['augustium'];
}

function detectMaritimeFallback(loc) {
  if (/苍白海|内苍白海|外苍白海|北境内海船|破冰船/.test(loc)) {
    if (/外苍白海|破冰船/.test(loc)) return 'exile_frozen';
    return 'nosgard';
  }
  if (/西部海峡/.test(loc)) return 'elven_court';
  if (/无尽海|东海航线|远洋|大洋|商船|魔导客船|魔导战船/.test(loc)) {
    if (/巴哈尔/.test(loc)) return 'sahra';
    if (/渡鸦/.test(loc)) return 'augustium';
    if (/白焰|星冕|精灵/.test(loc)) return 'elven_court';
    return 'solentis';
  }
  return null;
}

/**
 * Resolve `stat_data.世界.地点` into a meteorological region + sanctuary + micro-environment tags.
 */
function resolveLocation(rawLocation) {
  const loc = String(Array.isArray(rawLocation) ? rawLocation.join('-') : (rawLocation || '')).trim();
  const segments = loc.split(/[-－—>＞/／,，、;；\s]+/).filter(Boolean);

  // Match from most-specific segment (rightmost) to broadest (leftmost)
  let matchedRegion = null;
  for (let i = segments.length - 1; i >= 0 && !matchedRegion; i--) {
    const seg = segments[i];
    for (const r of REGIONS) {
      if (r.keywords.some(kw => seg.includes(kw) || kw.includes(seg) && seg.length >= 2)) {
        matchedRegion = r;
        break;
      }
    }
  }
  if (!matchedRegion && loc) {
    for (const r of REGIONS) {
      if (r.keywords.some(kw => loc.includes(kw))) {
        matchedRegion = r;
        break;
      }
    }
  }
  if (!matchedRegion && loc) {
    const seaId = detectMaritimeFallback(loc);
    if (seaId) matchedRegion = REGION_BY_ID[seaId];
  }

  const region = matchedRegion || REGION_BY_ID.augustium;

  // Resolve fine-grained subRegion within the matched region
  const subList = region.subRegions || [];
  let matchedSub = null;
  for (let i = segments.length - 1; i >= 0 && !matchedSub; i--) {
    const seg = segments[i];
    for (const sr of subList) {
      if (sr.keywords.some(kw => seg.includes(kw) || (kw.includes(seg) && seg.length >= 2))) {
        matchedSub = sr;
        break;
      }
    }
  }
  if (!matchedSub && loc) {
    for (const sr of subList) {
      if (sr.keywords.some(kw => loc.includes(kw))) {
        matchedSub = sr;
        break;
      }
    }
  }
  const subRegion = matchedSub || subList[0] || null;

  // Sanctuary check
  let sanctuary = null;
  for (const s of SANCTUARIES) {
    if (s.pattern.test(loc)) {
      sanctuary = s;
      break;
    }
  }

  const isIndoor = /(?:室内|屋内|房间|酒馆内|旅馆内|宫殿内|大殿|教堂内|书房|地窖|密室|工坊内|帐篷内|石屋|木屋|地下城|矿坑深处)/.test(loc);
  const isMaritime = /(?:无尽海|苍白海|海峡|远洋|大洋|海面|甲板|商船|客船|战船|破冰船|海船|船上)/.test(loc);
  const isArcticSpot = region.id === 'exile_frozen' ||
    (region.ringHiddenAreas && region.ringHiddenAreas.some(a => loc.includes(a))) ||
    (region.whiteNightAreas && region.whiteNightAreas.some(a => loc.includes(a)));

  const subTags = (subRegion && Array.isArray(subRegion.tags)) ? subRegion.tags : [];
  const microTags = {
    forest: /林|树海|森|花丘|果园|溪谷|营地/.test(loc) || subTags.includes('forest') || subTags.includes('rainforest') || region.tags.includes('forest') || region.tags.includes('rainforest'),
    coast: isMaritime || /港|海|湾|岸|岛|礁|峡湾/.test(loc) || subTags.includes('coast') || subTags.includes('ocean') || region.tags.includes('coast'),
    mountain: /山|崖|峰|谷|脊|圣都|梵尼亚|浮岛/.test(loc) || subTags.includes('mountain') || region.tags.includes('mountain'),
    desert: /沙|绿洲|戈壁|旱坡/.test(loc) || subTags.includes('desert') || region.tags.includes('desert'),
    swamp: /沼泽|湿地|坟|墓|泥/.test(loc) || subTags.includes('swamp') || region.tags.includes('swamp'),
    forge: /熔铁|铁炉|工坊|锻造|炉|矮人/.test(loc) || subTags.includes('forge'),
    battlefield: /古战场|战痕|废墟|残垣|埋骨|裂隙|放逐之地/.test(loc) || subTags.includes('battlefield'),
    church: /教堂|修道院|圣殿|神殿|圣都|梵尼亚|圣日镇/.test(loc) || subTags.includes('church') || subTags.includes('holy'),
    road: /官道|驿道|商道|驿站|大道|石桥|荒野|旷野/.test(loc) || subTags.includes('road'),
    citySquare: /城|镇|广场|喷泉|集市|学院/.test(loc) || subTags.includes('city') || subTags.includes('academy'),
    hotspring: /热泉|温泉|火山|地热|冬帷/.test(loc) || subTags.includes('hotspring') || subTags.includes('volcano')
  };

  return {
    raw: loc,
    regionId: region.id,
    region,
    subRegionId: subRegion ? subRegion.id : '',
    subRegion,
    sanctuary,
    isOutdoor: !isIndoor,
    isMaritime,
    isArcticSpot,
    ringHidden: Boolean(region.ringHidden || (region.ringHiddenAreas && region.ringHiddenAreas.some(a => loc.includes(a)))),
    whiteNightPossible: Boolean(region.whiteNightRegion || (region.whiteNightAreas && region.whiteNightAreas.some(a => loc.includes(a)))),
    microTags
  };
}

// ---- loreScanner.js ----
// Dynamic Worldbook Scanner for Astaria Weather & Celestial DLC
// Scans enabled [DLC][天气][...] & [DLC][灾厄][...] entries from active SillyTavern worldbooks.
// Supports both existing 106-entry lorebook formats AND optional future metadata tags:
//   预报简介 / 天象层级 / 气象图标 / 适用大区 / 触发时段 / 适用月份
const META_SKIP_NAMES = new Set([
  '世界天象总览',
  '交融天象论',
  '随机灾厄调度器',
  '前端天象同步注入'
]);

const MICRO_NAMES = new Set([
  '凝露', '瞬霜', '游光', '纱虹', '归火石息', '大地骤醒',
  '圣艾尔摩之火', '铁火云幕群', '血色残阳', '冷火雾', '紫梦晚风',
  '微灵游火', '绿闪', '云海光环', '太阳雨', '海市蜃楼', '钻石尘'
]);

const SOVEREIGN_NAMES = new Set([
  '不落黄昏', '声浪', '沙寂夜', '垂天', '蚀日',
  '眠霜', '焦梦', '地雨', '地动'
]);

const GRACE_NAMES = new Set([
  '祝圣恩典日', '旅者的金风', '彩绘色天穹', '怜生之慈雨', '裂云之光瀑'
]);

const CELESTIAL_NAMES = new Set([
  '流星雨', '彩影之夜', '火龙吐息之夜', '弓与翼的霜辉',
  '星环连闪', '金丝垂星', '夜之眼', '天帷大彗',
  '星钟归中', '掩映双星之摆', '映天'
]);

const MANA_NAMES = new Set([
  '魔力涨潮', '魔力落潮', '魔力失衡'
]);

function extractField(content, labels) {
  for (const label of labels) {
    const re = new RegExp(`(?:^|\\n)\\s*${label}\\s*[:：]\\s*([^\\n]+)`, 'm');
    const m = re.exec(content);
    if (m && m[1]) return m[1].trim();
  }
  return '';
}

function collectFields(content, labels) {
  const parts = [];
  for (const label of labels) {
    const re = new RegExp(`(?:^|\\n)\\s*${label}\\s*[:：]\\s*([^\\n]+)`, 'm');
    const m = re.exec(content);
    if (m && m[1]) parts.push(m[1].trim());
  }
  return parts.join(' ');
}

function stripWorkshopMeta(raw) {
  return String(raw || '').replace(/<%#[\s\S]*?%>/g, '').trim();
}

function firstSentence(text, maxLen) {
  const clean = String(text || '').replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const cut = clean.split(/[。！？；\n]/)[0].trim();
  const res = cut || clean;
  if (res.length <= maxLen) return res;
  return res.slice(0, maxLen - 1) + '…';
}

function parseMonths(text) {
  const s = String(text || '');
  if (!s) return null;
  const set = new Set();

  // Explicit numeric range like "4至8月" or "10至3月"
  const rangeRe = /(\d{1,2})\s*[至到~-]\s*(\d{1,2})\s*月/g;
  let m;
  while ((m = rangeRe.exec(s)) !== null) {
    const a = Number(m[1]), b = Number(m[2]);
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12) {
      let cur = a;
      for (let i = 0; i < 12; i++) {
        set.add(cur);
        if (cur === b) break;
        cur = cur === 12 ? 1 : cur + 1;
      }
    }
  }

  // Entries explicitly marked "全年 / 不依四季 / 无固定季节" without a numeric month window run all year
  if (set.size === 0 && /全年|四季皆|不依四季|无固定季节/.test(s)) {
    return null;
  }

  // Explicit single months like "12月" or "4月与10月"
  const singleRe = /(?:^|[^\d-])(\d{1,2})\s*月/g;
  while ((m = singleRe.exec(s)) !== null) {
    const num = Number(m[1]);
    if (num >= 1 && num <= 12) set.add(num);
  }

  // Seasonal words if no explicit numeric month found
  if (set.size === 0) {
    if (/初春|早春|暮春|春季|春末|春夏/.test(s)) [1, 2, 3].forEach(x => set.add(x));
    if (/盛夏|夏初|夏季|仲夏|春夏|夏秋/.test(s)) [4, 5, 6].forEach(x => set.add(x));
    if (/金秋|初秋|深秋|秋季|秋初|夏秋/.test(s)) [7, 8, 9].forEach(x => set.add(x));
    if (/寒冬|严冬|初冬|冬季|冬晨|冬夜|秋冬/.test(s)) [10, 11, 12].forEach(x => set.add(x));
  }

  return set.size ? Array.from(set).sort((a, b) => a - b) : null;
}

function parsePeriods(text) {
  const s = String(text || '')
    .replace(/直到入夜[^，。；\n]*/g, '')
    .replace(/入夜[^，。；\n]*(?:散去|消融|歇火|停歇)[^，。；\n]*/g, '')
    .replace(/随夜色[^，。；\n]*(?:散去|消融)[^，。；\n]*/g, '');
  if (!s) return null;
  if (/无关何时|昼夜皆|白天黑夜|白昼亦|昼夜不息/.test(s)) return null;
  const set = new Set();
  if (/清晨|破晓|黎明|日出|上午|晨/.test(s)) set.add('morning');
  if (/午后|正午|白昼|白天|烈日/.test(s)) set.add('noon');
  if (/黄昏|傍晚|日落|斜阳|日没|暮/.test(s)) set.add('dusk');
  if (/夜晚|深夜|入夜|夜空|夜幕|极夜|寒夜|暖夜|夏夜|冬夜|晴夜|夜/.test(s) && !/白夜|昼夜/.test(s)) set.add('night');
  return set.size ? Array.from(set) : null;
}

const EXCL_CLAUSE_RE = /(?:亦不可见|不可见|不会出现|绝不会|不发(?:生)?|罕有|极少波及)/;
const EXAMPLE_PAREN_RE = /[（(](?:如|例如|譬如|比如)[^）)]*[）)]/g;
const RHETORICAL_EXAMPLE_RE = /(?:^|[，。；\s）)])(?:尤以|常以|并以|其中以|而以|以)[^，。；\n]*?最为(?:显著|常见|动人|壮观)/g;
const MACRO_BROAD_ALIASES = {
  augustium: ['帝国', '帝国平原', '帝国腹地', '奥古斯提姆'],
  bernes_fog: ['伯伦斯', '伯伦斯法环', '法环'],
  solentis: ['索伦蒂斯'],
  endless_trees: ['树海', '无尽树海'],
  elven_court: ['精灵', '精灵王庭'],
  beast_steppe: ['兽族', '兽族大草原', '大草原'],
  dragon_spine: ['龙脊'],
  nosgard: ['北境', '诺斯加德']
};

function splitAreaClauses(rawText) {
  const parts = String(rawText || '').split(/[，。；;\n（）()]+/);
  const incl = [];
  const excl = [];
  for (const part of parts) {
    const cl = String(part || '').trim();
    if (!cl) continue;
    if (EXCL_CLAUSE_RE.test(cl)) excl.push(cl);
    else incl.push(cl);
  }
  return { incl, excl };
}

function resolveExcludedSets(exclClauses) {
  const excludedMacro = new Set();
  const excludedSub = new Set();
  for (const cl of exclClauses || []) {
    for (const r of REGIONS) {
      const hasBroadMacro = cl.includes(r.name)
        || cl.includes(r.shortName)
        || (r.adminRegions || []).some(a => cl.includes(a))
        || (MACRO_BROAD_ALIASES[r.id] || []).some(a => cl.includes(a));
      const macroOnlySet = new Set([
        r.name,
        r.shortName,
        ...(r.adminRegions || []),
        ...(MACRO_BROAD_ALIASES[r.id] || [])
      ]);
      const subs = Array.isArray(r.subRegions) ? r.subRegions : [];
      const strictSubHits = subs.filter(sr =>
        cl.includes(sr.name) || (sr.keywords || []).some(kw => !macroOnlySet.has(kw) && cl.includes(kw))
      );
      if (hasBroadMacro && strictSubHits.length === 0) {
        excludedMacro.add(r.id);
      } else if (strictSubHits.length > 0 && strictSubHits.length < subs.length) {
        strictSubHits.forEach(sr => excludedSub.add(sr.id));
      } else if (r.keywords.some(kw => cl.includes(kw))) {
        excludedMacro.add(r.id);
      }
    }
  }
  return { excludedMacro, excludedSub };
}

function parseRegionIds(text, allowAllContinent, allowCelestialFallback) {
  const raw = String(text || '');
  // Split by delimiters (including ; and parens) so trailing exclusion clauses like "；白港亦不可见" are cleanly isolated
  const { incl, excl } = splitAreaClauses(raw);
  const { excludedMacro } = resolveExcludedSets(excl);
  const s = incl.join(' ');
  const filterExcl = ids => ids.filter(id => !excludedMacro.has(id));

  if (!s) {
    if (allowAllContinent || allowCelestialFallback) {
      return filterExcl(REGIONS.map(r => r.id));
    }
    return [];
  }
  if ((/全大陆|大陆任意|各陆地|各地皆|各地常见/.test(s) || allowAllContinent) && !/仅限/.test(s)) {
    return filterExcl(REGIONS.map(r => r.id));
  }
  const matched = new Set();
  const matchedTokens = [];
  for (const r of REGIONS) {
    if (s.includes(r.name)) { matched.add(r.id); matchedTokens.push(r.name); }
    if (s.includes(r.shortName)) { matched.add(r.id); matchedTokens.push(r.shortName); }
    for (const kw of r.keywords) {
      if (s.includes(kw)) {
        matched.add(r.id);
        matchedTokens.push(kw);
      }
    }
  }
  // Remove explicitly matched sub-place names before running generic terrain fallbacks
  // so named spots like "风泣雪原" or "暴风沙漠" don't bleed into unrelated regions via "雪原"/"沙漠".
  let genericProbe = s;
  matchedTokens.sort((a, b) => b.length - a.length);
  for (const tok of matchedTokens) {
    if (tok && genericProbe.includes(tok)) {
      genericProbe = genericProbe.split(tok).join(' ');
    }
  }
  if (/人类诸国|人类城镇|各大城邦|密集城邦|城邦|城市|主城|城镇|聚落|主要官道|村镇|街区|教堂|修道院/.test(genericProbe)) {
    matched.add('augustium');
    matched.add('solentis');
    matched.add('nosgard');
    matched.add('bernes_fog');
    matched.add('frost_ridge');
  }
  if (/极北|冰原|雪原/.test(genericProbe)) {
    matched.add('exile_frozen');
    matched.add('nosgard');
    matched.add('frost_ridge');
  }
  if (/草原/.test(genericProbe)) matched.add('beast_steppe');
  if (/沙漠|沙海/.test(genericProbe)) { matched.add('sahra'); matched.add('storm_desert'); }
  if (/无尽海|远洋|海港|港口|沿海|海岸/.test(genericProbe)) {
    matched.add('solentis');
    matched.add('elven_court');
    matched.add('bernes_fog');
    matched.add('nosgard');
  }
  if (/高山|群山|山巅|断崖/.test(genericProbe)) {
    matched.add('vania_peaks');
    matched.add('frost_ridge');
    matched.add('dragon_spine');
  }
  if (/湿地|沼泽/.test(genericProbe)) {
    matched.add('wailing_swamp');
    matched.add('dragon_spine');
  }
  if (/森林|林地|雨林/.test(genericProbe)) {
    matched.add('elven_court');
    matched.add('endless_trees');
    matched.add('frost_ridge');
  }
  if (matched.size === 0 && (/荒野|废墟|古战场|地脉|各处|各地/.test(s) || (allowCelestialFallback && !/仅限/.test(s)))) {
    return filterExcl(REGIONS.map(r => r.id));
  }
  return filterExcl(Array.from(matched));
}

function parseSubRegionIds(explicitSubText, areaText, regionIds) {
  const allowedReg = new Set(Array.isArray(regionIds) ? regionIds : []);
  const srcExplicit = String(explicitSubText || '').trim();
  if (srcExplicit) {
    const out = new Set();
    Object.values(SUBREGION_BY_ID).forEach(sr => {
      if (!allowedReg.size || allowedReg.has(sr.regionId)) {
        if (srcExplicit.includes(sr.id) || srcExplicit.includes(sr.name) || (sr.keywords || []).some(kw => srcExplicit.includes(kw))) {
          out.add(sr.id);
        }
      }
    });
    return out.size ? Array.from(out) : null;
  }

  const rawArea = String(areaText || '');
  const { excl } = splitAreaClauses(rawArea);
  const { excludedSub } = resolveExcludedSets(excl);
  const cleanedForExamples = rawArea
    .replace(EXAMPLE_PAREN_RE, '')
    .replace(RHETORICAL_EXAMPLE_RE, '');
  const { incl } = splitAreaClauses(cleanedForExamples);
  const area = incl.join(' ').trim();
  if ((!area || /全大陆|大陆任意|各陆地|各地皆|各地常见/.test(area)) && excludedSub.size === 0) return null;

  const narrowed = [];
  for (const r of REGIONS) {
    if (!allowedReg.has(r.id) || !Array.isArray(r.subRegions) || !r.subRegions.length) continue;
    const macroOnlySet = new Set([
      r.name,
      r.shortName,
      ...(r.adminRegions || []),
      ...(MACRO_BROAD_ALIASES[r.id] || [])
    ]);
    const strictSubHits = r.subRegions.filter(sr =>
      !excludedSub.has(sr.id) &&
      (area.includes(sr.name) || (sr.keywords || []).some(kw => !macroOnlySet.has(kw) && area.includes(kw)))
    );
    const mentionsExplicitMacro = area.includes(r.name)
      || area.includes(r.shortName)
      || (r.adminRegions || []).some(a => area.includes(a));
    const mentionsMacroAlias = (MACRO_BROAD_ALIASES[r.id] || []).some(a => area.includes(a));
    const excludedInReg = r.subRegions.filter(sr => excludedSub.has(sr.id));

    if (!mentionsExplicitMacro && strictSubHits.length > 0 && strictSubHits.length < r.subRegions.length) {
      strictSubHits.forEach(sr => narrowed.push(sr.id));
    } else if (excludedInReg.length > 0 && excludedInReg.length < r.subRegions.length) {
      r.subRegions.filter(sr => !excludedSub.has(sr.id)).forEach(sr => narrowed.push(sr.id));
    } else if (mentionsMacroAlias && strictSubHits.length === 0) {
      continue;
    }
  }
  return narrowed.length ? Array.from(new Set(narrowed)) : null;
}

function inferTier(name, categoryTag, content, explicitTier) {
  const t = String(explicitTier || '').trim();
  if (/忽略|meta/i.test(t)) return 'skip';
  if (/灾厄/.test(t) || categoryTag === '灾厄' || /^灾厄天象-/.test(content)) return 'disaster';
  if (/神恩/.test(t) || GRACE_NAMES.has(name) || /^神恩天象-/.test(content)) return 'grace';
  if (/尊位/.test(t) || SOVEREIGN_NAMES.has(name)) return 'sovereign';
  if (/星穹/.test(t) || CELESTIAL_NAMES.has(name) || /^星穹天象-/.test(content)) return 'celestial';
  if (/魔力/.test(t) || MANA_NAMES.has(name) || /^魔力天象-/.test(content)) return 'mana';
  if (/微观/.test(t) || MICRO_NAMES.has(name)) return 'micro';
  if (/大区/.test(t)) return 'region';

  // Future unknown entries: classify via source/body heuristics
  if (/^奇幻天象-/.test(content) && /法则余波|龙眠梦潮|巡天巨兽|吐息/.test(content)) return 'sovereign';
  if (/极短暂片刻|短短片刻|短短几息|一刻钟内|工坊街区/.test(content)) return 'micro';
  return 'region';
}

function inferWeatherCondition(name, content) {
  if (name === '飓风' || name === '云海与云瀑' || name === '裂云之光瀑' || name === '魔力失衡' || name === '地动') return 'any';
  if (name === '海浩') return 'snow_or_cold';
  if (/太阳雨/.test(name)) return 'rain_light';
  if (name === '云海光环' || name === '纱虹' || name === '流星雨' || name === '星钟归中' || name === '天帷大彗' || name === '夜之眼') return 'clear';

  // Collect ALL condition/scene cues (excluding 常见地带/显现地带 so place names like 照雾台地 don't poison mist)
  const rawCue = collectFields(content, ['出现条件', '时令倾向', '触发倾向', '源头', '交融源头', '景象']);
  const text = (name + ' ' + (rawCue || content))
    .replace(/无风无雨|没有半滴水|并未聚集雨云|干燥的雪/g, '');

  if (/暴雨|黑雨|洪涝|雷暴|雷雨|翠雷|冰雹/.test(text)) return 'storm';
  if (/细雨|阵雨|降雨|生之雨|怜生之慈雨|史莱姆雨|地雨|大地骤醒/.test(text)) return 'rain';
  if (/暴风雪|落雪|大雪|暖雪|雪卷|瞬霜|冻雨/.test(text)) return 'snow_or_cold';
  if (/雾天|冷火雾|浓雾|白雾|迷岚|菌群|毒瘴|死霾|黑霾|浊雾|海雾|薄雾/.test(text)) return 'mist';
  if (/台风|龙卷风|沙尘暴|黑沙|蒲公英天|彩鳞风|干热风|兽祖的风息/.test(text)) return 'wind';
  if (/晴朗|晴空|无云|晴夜|清朗|烈日|日光|斜阳/.test(text) && !/暴雨|乌云|黑云|雷暴/.test(name)) {
    if (/幻日|钻石尘|极光|寒夜/.test(text)) return 'clear_cold';
    return 'clear';
  }
  return 'any';
}

function inferIconKey(name, tier, explicitIcon) {
  if (explicitIcon) return explicitIcon;
  if (tier === 'disaster') return 'disaster';
  if (tier === 'grace') return 'grace';
  if (tier === 'sovereign') return 'sovereign';
  if (/雪|霜|冰|冬|白霜/.test(name)) return 'snow';
  if (/雷|电/.test(name)) return 'thunder';
  if (/雨|露|潮|水母|海天/.test(name)) return 'rain';
  if (/雾|瘴|霾|岚|菌|云/.test(name)) return 'fog';
  if (/沙|旱|焦|灰|火/.test(name)) return 'sand_heat';
  if (/风|台|飓|龙卷/.test(name)) return 'wind';
  if (/星|月|彗|极光|幻日|虹|霞|光|日|夜|白夜/.test(name)) return 'celestial';
  return 'magic';
}

/**
 * Parse an array of World Info entries into structured weather definitions.
 */
function parseLoreEntries(rawEntries) {
  const list = Array.isArray(rawEntries) ? rawEntries : Object.values(rawEntries || {});
  const items = [];
  const byName = {};

  for (const raw of list) {
    if (!raw) continue;
    const title = String(raw.comment || raw.name || '').trim();
    const disabled = raw.disable === true || raw.enabled === false;
    const content = stripWorkshopMeta(raw.content || '');
    const m = /\[DLC\]\[(天气|灾厄|气象)\]\[([^\]]+)\]/.exec(title);
    if (!m) continue;

    const categoryTag = m[1];
    const name = m[2].trim();
    if (META_SKIP_NAMES.has(name)) continue;

    const explicitTier = extractField(content, ['天象层级', '气象层级']);
    const tier = inferTier(name, categoryTag, content, explicitTier);
    if (tier === 'skip') continue;

    const explicitSummary = extractField(content, ['预报简介', '地图简介']);
    const sceneText = extractField(content, ['景象', '星象纪要', '旅人手记', '观察手记']);
    const summary = explicitSummary || firstSentence(sceneText, 56) || `${name}已降临`;

    const explicitRegions = extractField(content, ['适用大区', '影响大区']);
    const areaText = explicitRegions || extractField(content, ['常见地带', '显现地带', '出现条件', '触发倾向']);
    const regionIds = parseRegionIds(areaText, /全大陆|大陆任意/.test(areaText), tier === 'celestial');
    const explicitSubRegions = extractField(content, ['适用子区', '专属子区', '精细子区']);
    const subRegionIds = parseSubRegionIds(explicitSubRegions, areaText, regionIds);

    const explicitMonths = extractField(content, ['适用月份']);
    const seasonText = explicitMonths || collectFields(content, ['时令倾向', '出现条件', '触发倾向', '源头与门槛', '源头']);
    const months = parseMonths(seasonText);

    const explicitPeriods = extractField(content, ['触发时段']);
    const periodText = explicitPeriods || collectFields(content, ['时令倾向', '出现条件', '触发倾向', '源头', '景象']);
    const periods = parsePeriods(periodText);

    const explicitIcon = extractField(content, ['气象图标', '图标']);
    const iconKey = inferIconKey(name, tier, explicitIcon);
    const weatherCondition = inferWeatherCondition(name, content);
    const rawImg = extractField(content, ['图鉴配图', '配图', '插图', '图片']).replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    const imageUrl = /^https?:\/\/[^\s"'<>]+$/i.test(rawImg) ? rawImg : '';

    const rec = {
      name,
      title,
      categoryTag,
      tier,
      disabled,
      summary,
      regionIds,
      subRegionIds,
      months,
      periods,
      iconKey,
      explicitIcon,
      imageUrl,
      weatherCondition,
      content,
      sourceWorld: raw.world || raw._world || ''
    };

    // Prefer enabled entry if duplicate names exist across worldbooks
    if (!byName[name] || (byName[name].disabled && !rec.disabled)) {
      byName[name] = rec;
    }
    items.push(rec);
  }

  const enabled = Object.values(byName).filter(x => !x.disabled);
  return {
    all: items,
    byName,
    enabled,
    enabledByTier: {
      region: enabled.filter(x => x.tier === 'region'),
      micro: enabled.filter(x => x.tier === 'micro'),
      celestial: enabled.filter(x => x.tier === 'celestial'),
      mana: enabled.filter(x => x.tier === 'mana'),
      grace: enabled.filter(x => x.tier === 'grace'),
      sovereign: enabled.filter(x => x.tier === 'sovereign'),
      disaster: enabled.filter(x => x.tier === 'disaster')
    }
  };
}

/**
 * Browser/TavernHelper runtime loader: collects all entries across character primary/additional,
 * chat, and global worldbooks using TavernHelper APIs.
 */
async function scanActiveWorldbooks(host, onScanReport, onRawEntries) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const resolve = name => {
    let helper;
    try {
      const fn = h[name];
      if (typeof fn === 'function') return fn.bind(h);
    } catch (e) { /* Try the namespace next. */ }
    try {
      helper = h.TavernHelper;
      const fn = helper?.[name];
      return typeof fn === 'function' ? fn.bind(helper) : null;
    } catch (e) { return null; }
  };
  function report(details) {
    if (typeof onScanReport !== 'function') return;
    try { onScanReport(details); } catch (e) { /* Diagnostics only. */ }
  }
  const getWorldbook = resolve('getWorldbook');
  if (!getWorldbook) {
    report({ status: 'missing_getWorldbook', books: [], totalCount: 0, enabledCount: 0, firstEnabledNames: [] });
    console.warn('[AstariaWeather] 未检测到 getWorldbook API，无法扫描天象世界书。');
    return parseLoreEntries([]);
  }
  const bookNames = new Set();
  try {
    const getCharWorldbookNames = resolve('getCharWorldbookNames');
    if (getCharWorldbookNames) {
      const charBooks = await getCharWorldbookNames('current');
      if (charBooks) {
        if (charBooks.primary) bookNames.add(charBooks.primary);
        if (Array.isArray(charBooks.additional)) charBooks.additional.forEach(n => n && bookNames.add(n));
      }
    }
  } catch (e) { /* ignore */ }
  try {
    const getChatWorldbookName = resolve('getChatWorldbookName');
    if (getChatWorldbookName) {
      const chatBook = await getChatWorldbookName('current');
      if (chatBook) bookNames.add(chatBook);
    }
  } catch (e) { /* ignore */ }
  try {
    const getGlobalWorldbookNames = resolve('getGlobalWorldbookNames');
    if (getGlobalWorldbookNames) {
      const globals = await getGlobalWorldbookNames();
      if (Array.isArray(globals)) globals.forEach(n => n && bookNames.add(n));
    }
  } catch (e) { /* ignore */ }

  const allEntries = [];
  const books = [];
  for (const wbName of bookNames) {
    try {
      const entries = await getWorldbook(wbName);
      books.push({ name: wbName, status: Array.isArray(entries) ? 'read' : 'unexpected_response', entryCount: Array.isArray(entries) ? entries.length : 0 });
      if (Array.isArray(entries)) {
        for (const e of entries) {
          if (e) allEntries.push(Object.assign({ _world: wbName }, e));
        }
      }
    } catch (e) {
      books.push({ name: wbName, status: 'read_failed', error: e?.message });
    }
  }
  const catalog = parseLoreEntries(allEntries);
  if (typeof onRawEntries === 'function') onRawEntries(allEntries);
  report({
    status: 'completed', books, rawEntryCount: allEntries.length, totalCount: catalog.all.length,
    enabledCount: catalog.enabled.length, firstEnabledNames: catalog.enabled.slice(0, 5).map(entry => entry.name)
  });
  if (!catalog.enabled.length) console.warn('[AstariaWeather] 当前世界书未开启天象条目。');
  return catalog;
}

const DEFAULT_WEATHER_BRACKET = '『』';

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseBracketPair(spec) {
  const raw = String(spec == null ? '' : spec).trim();
  if (!raw) return { open: '『', close: '』', raw: DEFAULT_WEATHER_BRACKET };
  const spaceParts = raw.split(/\s+/).filter(Boolean);
  if (spaceParts.length === 2 && Array.from(spaceParts[0]).length <= 4 && Array.from(spaceParts[1]).length <= 4) {
    return { open: spaceParts[0], close: spaceParts[1], raw: `${spaceParts[0]}${spaceParts[1]}` };
  }
  const compact = raw.replace(/\s+/g, '');
  const chars = Array.from(compact);
  if (chars.length === 2) {
    return { open: chars[0], close: chars[1], raw: compact };
  }
  if (chars.length >= 4 && chars.length % 2 === 0 && chars.length <= 8) {
    const half = chars.length / 2;
    return { open: chars.slice(0, half).join(''), close: chars.slice(half).join(''), raw: compact };
  }
  return { open: '『', close: '』', raw: DEFAULT_WEATHER_BRACKET };
}

/**
 * Zero-heuristic deterministic matcher: extracts ONLY phenomena explicitly enclosed
 * in user-selected brackets (default `『精确全名』`, or `「」` / `【】` / `[]` / custom pair)
 * inside AI narrative text. Avoids collisions with preset dialogue protocols like `Prime 1.18`.
 */
function findBracketedLoreTerms(text, namesOrCatalog, bracketSpec) {
  const s = String(text || '');
  const pair = parseBracketPair(bracketSpec);
  if (!s || !s.includes(pair.open) || !s.includes(pair.close)) return [];
  let nameSet;
  if (Array.isArray(namesOrCatalog)) {
    nameSet = new Set(namesOrCatalog.filter(n => typeof n === 'string' && n.length >= 2));
  } else {
    const enabled = (namesOrCatalog && Array.isArray(namesOrCatalog.enabled)) ? namesOrCatalog.enabled : [];
    nameSet = new Set(enabled.map(e => e && e.name).filter(n => typeof n === 'string' && n.length >= 2));
  }
  if (!nameSet.size) return [];

  const winners = [];
  const openEsc = escapeRegExp(pair.open);
  const closeEsc = escapeRegExp(pair.close);
  const singleDifferent = Array.from(pair.open).length === 1 && Array.from(pair.close).length === 1 && pair.open !== pair.close;
  const re = singleDifferent
    ? new RegExp(`${openEsc}([^${openEsc}${closeEsc}\\r\\n]{2,28})${closeEsc}`, 'g')
    : new RegExp(`${openEsc}([^\\r\\n]{2,28}?)${closeEsc}`, 'g');
  let m;
  while ((m = re.exec(s)) !== null) {
    const inner = String(m[1] || '').trim();
    if (!inner || !nameSet.has(inner)) continue;
    const termStart = m.index + pair.open.length + m[1].indexOf(inner);
    winners.push({
      term: inner,
      start: termStart,
      end: termStart + inner.length
    });
  }
  return winners;
}

// ---- poolKernel.js ----
// Domain-independent pool policy, weighted selection and floor history.
const BLACKLIST_WEIGHT = 0.04;
const POOL_BOOST_WEIGHT = 4;

function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function rand01(seedStr) {
  let t = hashStr(seedStr) + 0x6D2B79F5;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function getCandidateWeight(id, boosted, downweighted) {
  if (downweighted?.has(id)) return BLACKLIST_WEIGHT;
  if (boosted?.has(id)) return POOL_BOOST_WEIGHT;
  return 1;
}

function resolvePoolPolicy(options) {
  const { muted, downweighted, unlocked, pinned, isExempt, mode } = options;
  const mutedSet = new Set(muted);
  const blacklistSet = new Set(downweighted);
  if (mode === 'normal') return { mutedSet, blacklistSet };
  for (const id of unlocked) {
    if (isExempt?.(id) || pinned.has(id)) continue;
    if (mode === 'mute') mutedSet.add(id);
    else if (!mutedSet.has(id)) blacklistSet.add(id);
  }
  return { mutedSet, blacklistSet };
}

function pickPoolRow(rows, roll, total) {
  if (!(total > 0)) return null;
  let target = roll * total;
  let last = null;
  for (const row of rows) {
    if (!(row.weight > 0)) continue;
    last = row;
    target -= row.weight;
    if (target < 0) return row;
  }
  return last;
}

function pickWeighted(candidates, rVal, chasedSet, blacklistSet) {
  if (!candidates.length) return null;
  const hasChased = Boolean(chasedSet?.size);
  const hasBlocked = Boolean(blacklistSet?.size && candidates.some(c => blacklistSet.has(c.name)));
  if (!hasChased && !hasBlocked) {
    const idx = Math.min(candidates.length - 1, Math.floor(rVal * candidates.length));
    return candidates[idx];
  }
  let total = 0;
  const rows = candidates.map(entry => {
    const weight = getCandidateWeight(entry.name, chasedSet, blacklistSet);
    total += weight;
    return { entry, weight };
  });
  return pickPoolRow(rows, rVal, total).entry;
}

function recentPoolIds(history, msgId, field, limit = 3) {
  if (!Array.isArray(history) || msgId == null || !Number.isFinite(Number(msgId))) return new Set();
  const recent = history
    .filter(item => item && item.msgId != null && Number.isFinite(Number(item.msgId)) && Number(item.msgId) < Number(msgId))
    .sort((a, b) => Number(b.msgId) - Number(a.msgId))
    .slice(0, limit);
  return new Set(recent.flatMap(item => Array.isArray(item[field]) ? item[field].filter(Boolean).map(String) : []));
}

// ---- engine.js ----
// Lightweight 0-100 Three-Axis Weather Engine + Causal Companions + Anti-Spoiler 3-Day Forecast
// Pure module: works identically in Node tests and TavernHelper browser bundle.
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function axisTier(val) {
  if (val < 20) return -2;
  if (val < 40) return -1;
  if (val < 60) return 0;
  if (val < 80) return 1;
  return 2;
}

const TEMP_LABELS = { '-2': '极寒', '-1': '偏凉', '0': '适中', '1': '偏暖', '2': '酷热' };
const MOIST_LABELS = { '-2': '极燥', '-1': '干爽', '0': '微润', '1': '阴湿', '2': '盛潮' };
const MAGIC_LABELS = { '-2': '枯寂', '-1': '沉静', '0': '平稳', '1': '活跃', '2': '涌潮' };

function dateFromTotalSlots(baseParsed, targetSlot) {
  const targetTotalDays = Math.floor(targetSlot / 4);
  const pIdx = ((targetSlot % 4) + 4) % 4;
  const deltaDays = targetTotalDays - baseParsed.totalDays;
  const d = addDays(baseParsed, deltaDays);
  const p = PERIODS[pIdx] || PERIODS[1];
  return Object.assign({}, d, {
    periodId: p.id,
    periodLabel: p.label,
    periodIndex: pIdx,
    hour: p.startHour + 1,
    minute: 0,
    totalSlots: targetSlot
  });
}

/**
 * Compute continuous 0-100 3-axis state for a region up to `targetSlot` deterministically.
 */
function simulateRegionAxes(seed, region, baseParsed, targetSlot, opts) {
  const eternalNight = Boolean(opts && opts.eternalNight);
  const bias = (opts && opts.axisBias) || null;
  // Deterministic 64-slot epoch with 32-slot warm-up prevents discontinuity across adjacent days
  const epochStart = Math.max(0, Math.floor(targetSlot / 64) * 64 - 32);

  let tempOff = 50;
  let moistOff = 50;
  let magicOff = 50;
  let prevState = null;

  for (let slot = epochStart; slot <= targetSlot; slot++) {
    const dt = dateFromTotalSlots(baseParsed, slot);
    const keyBase = `${seed}|${region.id}|${slot}`;
    const rT = rand01(keyBase + '|T');
    const rW = rand01(keyBase + '|W');
    const rM = rand01(keyBase + '|M');

    // Flood-release / storm discharge ("泄洪回落"): after heavy storm/flood moisture, drain back rapidly
    if (moistOff >= 84) {
      moistOff -= 22 + Math.round(rW * 12);
    }
    if (tempOff <= 16) {
      tempOff += 6;
    } else if (tempOff >= 86) {
      tempOff -= 6;
    }

    // 1. Temp offset (mean reversion + diurnal swing + random ±12)
    const diurnal = dt.periodId === 'noon' ? 5 : (dt.periodId === 'night' ? -6 : (dt.periodId === 'morning' ? -2 : 0));
    const nightPenalty = eternalNight ? -8 : 0;
    const tDelta = (50 - tempOff) * 0.16 + diurnal + nightPenalty + (rT - 0.5) * 24;
    tempOff = clamp(tempOff + tDelta, 0, 100);

    // 2. Moisture/wind offset (inertia + mean reversion + random ±17, giving healthy clear & storm tails)
    let wBias = 0;
    if (region.id === 'bernes_fog' && dt.month === 12) wBias = -10; // 雾晶港12月散雾
    if (eternalNight) wBias -= 3;
    const wDelta = (50 - moistOff) * 0.11 + wBias + (rW - 0.5) * 34;
    moistOff = clamp(moistOff + wDelta, 0, 100);

    // 3. Magic offset (lunar pull on 15/16 & 30/1)
    let mTarget = 50;
    if (dt.canonicalDay === 15 || dt.canonicalDay === 16) mTarget = 90;
    else if (dt.canonicalDay === 30 || dt.canonicalDay === 1) mTarget = 12;
    const mDelta = (mTarget - magicOff) * (mTarget !== 50 ? 0.65 : 0.20) + (rM - 0.5) * 16;
    magicOff = clamp(magicOff + mDelta, 0, 100);

    if (slot === targetSlot - 1) {
      prevState = { tempOff, moistOff, magicOff };
    }
  }

  const targetDt = dateFromTotalSlots(baseParsed, targetSlot);
  const seasonVec = region.seasonal[targetDt.seasonIndex] || [50, 50, 50];
  const biasT = bias ? (Number(bias.temp) || 0) : 0;
  const biasW = bias ? (Number(bias.moist) || 0) : 0;
  const biasM = bias ? (Number(bias.magic) || 0) : 0;
  const effectiveTemp = clamp(seasonVec[0] + (tempOff - 50) * 0.78 + (eternalNight ? -14 : 0) + biasT, 0, 100);
  const effectiveMoist = clamp(seasonVec[1] + (moistOff - 50) * 1.10 + biasW, 0, 100);
  const effectiveMagic = clamp(seasonVec[2] + (magicOff - 50) * 0.85 + biasM, 0, 100);

  return {
    tempOff,
    moistOff,
    magicOff,
    tempTier: axisTier(effectiveTemp),
    moistTier: axisTier(effectiveMoist),
    magicTier: axisTier(effectiveMagic),
    effectiveTemp,
    effectiveMoist,
    effectiveMagic,
    prevMoistOff: prevState ? prevState.moistOff : moistOff,
    prevTempOff: prevState ? prevState.tempOff : tempOff
  };
}

function resolveDisplayMoistLabel(base, axes) {
  const tier = axes ? Number(axes.moistTier) : 0;
  const isWetSky = Boolean(
    base &&
    (base.kind === 'rain' || base.kind === 'rain_light' || base.kind === 'storm' || base.kind === 'snow' || base.kind === 'mist') &&
    !/沙|尘|扬沙|闷热风|干热风/.test(base.label || '')
  );
  const clampedTier = (isWetSky && tier < 0) ? 0 : tier;
  return MOIST_LABELS[String(clampedTier)] || MOIST_LABELS['0'];
}

function isManaResonanceConflict(entry, cel, globalNames) {
  if (!entry) return false;
  const gSet = globalNames instanceof Set ? globalNames : new Set(Array.isArray(globalNames) ? globalNames : []);
  const hasGlobalMana = Boolean((cel && cel.blueMoon && (cel.blueMoon.manaTide || cel.blueMoon.manaEbb)) || gSet.has('魔力涨潮') || gSet.has('魔力落潮'));
  if (!hasGlobalMana) return false;
  if (entry.name === '魔力涨潮' || entry.name === '魔力落潮') return false;
  return entry.tier === 'mana' || /^魔力(?:失衡|干涸|暴走|枯竭|紊乱)$/.test(entry.name);
}

function resolvePhenomenonBaseOverride(special, base, dt, cel) {
  if (!special || !base) return base;
  const nm = String(special.name || '');
  const cond = special.entry ? special.entry.weatherCondition : '';
  const origLabel = base.overriddenFrom || base.label;
  const whiteNight = Boolean(cel && cel.arcticWhiteNight);
  const isNight = !whiteNight && (Boolean(cel && cel.eternalNight) || (dt && dt.periodId === 'night'));
  let next = null;

  if (/暴风雪|大雪灾|极寒雪暴/.test(nm) || (cond === 'snow_or_cold' && /雪|霜/.test(nm))) {
    if (base.kind !== 'snow' && !(base.kind === 'storm' && base.icon === 'snow')) {
      next = /暴风雪|大雪灾/.test(nm)
        ? { label: '暴风雪', kind: 'storm', icon: 'snow' }
        : { label: '漫天大雪', kind: 'snow', icon: 'snow' };
    }
  } else if (/台风|飓风|龙卷风|咆哮带/.test(nm)) {
    if (base.kind !== 'storm') {
      next = /台风|飓风/.test(nm)
        ? { label: '狂风暴雨', kind: 'storm', icon: 'thunder' }
        : { label: '烈风骤卷', kind: 'storm', icon: 'wind' };
    }
  } else if (/沙尘暴|黑沙过境/.test(nm)) {
    if (base.kind !== 'storm' || base.icon !== 'sand_heat') {
      next = { label: '沙暴蔽日', kind: 'storm', icon: 'sand_heat' };
    }
  } else if (nm === '火风暴') {
    if (base.kind !== 'storm' && base.kind !== 'wind') {
      next = { label: '灼风烈焰', kind: 'storm', icon: 'sand_heat' };
    }
  } else if (/海雾|死霾|黑霾|绿瘴|浊雾|毒瘴|浓雾|冷火雾/.test(nm) || cond === 'mist') {
    if (base.kind !== 'mist') {
      next = /死霾|黑霾|绿瘴|浊雾|毒瘴/.test(nm)
        ? { label: '浊雾笼罩', kind: 'mist', icon: 'fog' }
        : { label: '浓雾弥漫', kind: 'mist', icon: 'fog' };
    }
  } else if (/暴雨|腐雨|黑雨|洪涝|史莱姆雨|翠雷/.test(nm) || cond === 'storm') {
    if (base.kind !== 'storm' && base.kind !== 'rain') {
      next = { label: /雷/.test(nm) ? '雷暴' : '暴雨', kind: 'storm', icon: /雷/.test(nm) ? 'thunder' : 'rain' };
    }
  } else if (cond === 'rain' && (base.kind === 'clear' || base.kind === 'wind' || base.icon === 'sand_heat')) {
    next = { label: '阴雨', kind: 'rain', icon: 'rain' };
  } else if ((cond === 'clear' || cond === 'clear_cold') && !/太阳雨|霞光|绚丽霞光|天帷大彗/.test(nm)) {
    if (base.kind !== 'clear') {
      next = whiteNight
        ? { label: '白夜清辉', kind: 'clear', icon: 'celestial' }
        : { label: isNight ? '澄澈星夜' : '晴朗', kind: 'clear', icon: isNight ? 'clear_night' : 'sun' };
    }
  }

  if (!next || next.label === origLabel) return base;
  return Object.assign({}, base, next, {
    overriddenFrom: origLabel,
    overrideBy: nm
  });
}

/**
 * Determine base weather label & icon category from simulated axes, region traits, time, and calendar.
 */
function pickBaseWeather(seed, region, dt, axes, opts) {
  const eternalNight = Boolean(opts && opts.eternalNight);
  const r = rand01(`${seed}|${region.id}|${dt.totalSlots}|base`);
  const whiteNight = !eternalNight && (dt.month === 5 || dt.month === 6) && dt.periodId === 'night' &&
    Boolean((opts && opts.whiteNight) || region.whiteNightRegion || region.id === 'nosgard');
  const isNight = !whiteNight && (dt.periodId === 'night' || eternalNight);

  const wrapEternal = (res) => {
    if (whiteNight) {
      if (res.kind === 'clear') {
        return {
          label: axes.effectiveMoist < 40 ? '白夜清辉' : '极昼浅暮',
          kind: 'clear',
          icon: 'celestial',
          justCleared: Boolean(res.justCleared),
          ruleNote: '极北盛夏白夜浅暮'
        };
      }
      const cleanLbl = String(res.label || '')
        .replace(/晦暗星穹|暗夜星穹|晴朗星夜|清冽星夜|清朗夜空/g, '极昼浅暮')
        .replace(/微风晦夜/g, '浅暮微风')
        .replace(/暗云微风/g, '浅暮微云')
        .replace(/暗云/g, '浅暮薄云');
      return Object.assign({}, res, {
        label: cleanLbl,
        icon: res.icon === 'clear_night' ? 'celestial' : res.icon
      });
    }
    if (!eternalNight) return res;
    const prefix = '永夜·';
    const lbl = res.label.startsWith(prefix) ? res.label : (prefix + res.label);
    const icon = (res.icon === 'sun' || res.icon === 'partly') ? 'clear_night' : res.icon;
    return Object.assign({}, res, { label: lbl, icon });
  };

  // Hard law 1: Storm Desert 5-day guaranteed rain
  if (region.fiveDayRainRule && dt.totalDays % 5 === 4 && (dt.periodId === 'noon' || dt.periodId === 'dusk')) {
    return wrapEternal({
      label: r < 0.5 ? '阵雨' : '细雨',
      kind: 'rain',
      icon: 'rain',
      justCleared: false,
      ruleNote: '暴风沙漠五日一雨律'
    });
  }

  // Hard law 2: Arctic White Night (5-6月)
  if (whiteNight && axes.effectiveMoist < 72) {
    return wrapEternal({
      label: axes.effectiveMoist < 40 ? '白夜清辉' : '极昼浅暮',
      kind: 'clear',
      icon: 'celestial',
      justCleared: false,
      ruleNote: '极北盛夏白夜浅暮'
    });
  }

  const justCleared = axes.prevMoistOff >= 72 && axes.moistOff < 62;
  const coldMode = axes.effectiveTemp <= 24;
  const aridMode = region.climateType === 'arid_desert' || region.climateType === 'storm_desert';
  const m = axes.effectiveMoist;

  if (aridMode) {
    if (m < 24) return wrapEternal({ label: isNight ? (eternalNight ? '晦暗星穹' : '晴朗星夜') : (axes.effectiveTemp >= 78 ? '暴晒' : '碧空'), kind: 'clear', icon: isNight ? 'clear_night' : 'sun', justCleared });
    if (m < 40) return wrapEternal({ label: eternalNight ? '微风暗穹' : (r < 0.5 ? '晴微风' : '少云'), kind: 'clear', icon: isNight ? 'clear_night' : 'partly', justCleared });
    if (m < 56) return wrapEternal({ label: eternalNight ? '冷燥沉云' : '阴燥', kind: 'cloudy', icon: 'cloudy', justCleared });
    if (m < 72) return wrapEternal({ label: eternalNight ? '暗风' : '闷热风', kind: 'wind', icon: 'wind', justCleared });
    if (m < 84) return wrapEternal({ label: '扬沙', kind: 'wind', icon: 'sand_heat', justCleared });
    return wrapEternal({ label: '沙尘暴', kind: 'storm', icon: 'sand_heat', justCleared });
  }

  if (coldMode) {
    if (m < 28) return wrapEternal({ label: isNight ? (eternalNight ? '寒星死寂' : '清冽星夜') : (axes.effectiveTemp <= 12 ? '冷晴' : '晴朗'), kind: 'clear', icon: isNight ? 'clear_night' : 'sun', justCleared });
    if (m < 44) return wrapEternal({ label: eternalNight ? '暗云' : (r < 0.5 ? '少云' : '多云'), kind: 'cloudy', icon: isNight ? 'cloudy' : 'partly', justCleared });
    if (m < 58) return wrapEternal({ label: r < 0.5 ? '阴沉' : '冻雾', kind: 'mist', icon: 'fog', justCleared });
    if (m < 70) return wrapEternal({ label: '凛风', kind: 'wind', icon: 'wind', justCleared });
    if (m < 82) return wrapEternal({ label: r < 0.5 ? '飘雪' : '大雪', kind: 'snow', icon: 'snow', justCleared });
    return wrapEternal({ label: '暴风雪', kind: 'storm', icon: 'snow', justCleared });
  }

  // Temperate / Rainforest / Marine
  if (m < 28) return wrapEternal({ label: isNight ? (eternalNight ? '暗夜星穹' : '清朗夜空') : (r < 0.4 ? '碧空' : '晴朗'), kind: 'clear', icon: isNight ? 'clear_night' : 'sun', justCleared });
  if (m < 42) return wrapEternal({ label: isNight ? (eternalNight ? '微风晦夜' : '晴微风') : (axes.effectiveTemp >= 76 ? '晴暖' : '晴微风'), kind: 'clear', icon: isNight ? 'clear_night' : 'partly', justCleared });
  if (m < 54) return wrapEternal({ label: eternalNight ? '暗云微风' : (r < 0.5 ? '晴间多云' : '多云微风'), kind: 'cloudy', icon: isNight ? 'cloudy' : 'partly', justCleared });
  if (m < 64) return wrapEternal({ label: justCleared ? '阴晴不定' : (r < 0.5 ? '阴天' : '薄雾'), kind: m >= 60 ? 'mist' : 'cloudy', icon: m >= 60 ? 'fog' : 'cloudy', justCleared });
  if (m < 74) return wrapEternal({ label: r < 0.5 ? '起风' : '毛毛雨', kind: r < 0.5 ? 'wind' : 'rain_light', icon: r < 0.5 ? 'wind' : 'rain', justCleared });
  if (m < 84) return wrapEternal({ label: r < 0.5 ? '细雨' : '阵雨', kind: 'rain', icon: 'rain', justCleared });
  if (m < 92) return wrapEternal({ label: '大雨', kind: 'storm', icon: 'rain', justCleared });
  return wrapEternal({ label: r < 0.45 && dt.seasonIndex === 1 ? '雷暴' : '暴雨', kind: 'storm', icon: dt.seasonIndex === 1 ? 'thunder' : 'rain', justCleared });
}

function matchEntryCondition(entry, region, dt, base, axes, cel, locInfo, allowAllTags) {
  if (!entry || entry.disabled) return false;

  // Eternal night & arctic white-night guards
  const isWhiteNight = Boolean(
    (cel && cel.arcticWhiteNight) ||
    (!cel.eternalNight && (dt.month === 5 || dt.month === 6) && dt.periodId === 'night' &&
      (region.whiteNightRegion || region.id === 'nosgard' || (locInfo && locInfo.whiteNightPossible)))
  );
  const isDarkSky = !isWhiteNight && (dt.periodId === 'night' || cel.eternalNight);
  if (cel.eternalNight && /太阳雨|彩绘色天穹|裂云之光瀑|幻日|金丝垂星|霞光|游光|纱虹|绿闪|云海光环/.test(entry.name)) return false;
  if (isWhiteNight && (
    entry.tier === 'celestial' ||
    /极光|彩影之夜|弓与翼的霜辉|星环连闪|映天|夜之眼|流星雨|银叶潮/.test(entry.name) ||
    (entry.periods && entry.periods.length === 1 && entry.periods[0] === 'night')
  )) return false;
  if (locInfo && locInfo.ringHidden && /星环/.test(entry.name)) return false;
  if (region.id === 'exile_frozen' && /星环/.test(entry.name)) return false;

  // Region check
  if (entry.regionIds && entry.regionIds.length > 0) {
    if (!entry.regionIds.includes(region.id)) return false;
  }

  // Sub-region check (when lorebook entry targets specific sub-regions within this macro-region)
  if (entry.subRegionIds && entry.subRegionIds.length > 0 && locInfo && locInfo.subRegionId) {
    const regSubs = (region.subRegions || []).map(sr => sr.id);
    const targetedInReg = entry.subRegionIds.filter(sid => regSubs.includes(sid));
    if (targetedInReg.length > 0 && !targetedInReg.includes(locInfo.subRegionId)) return false;
  }

  // Month check
  if (entry.months && entry.months.length > 0) {
    if (!entry.months.includes(dt.month)) return false;
  }

  // Period check (under Eternal Night, nocturnal wonders may appear in day slots, but morning/noon/dusk-only rules hold)
  if (entry.periods && entry.periods.length > 0 && !entry.periods.includes(dt.periodId)) {
    if (!(cel.eternalNight && entry.periods.includes('night'))) return false;
  }

  // Special explicit lore rules & astrophysical/seasonal/thermal gates
  if (entry.name === '蚀日' && region.id !== 'kemosh') return false;
  if (entry.name === '地动' && region.id !== 'storm_desert' && region.id !== 'beast_steppe') return false;
  if (entry.name === '史莱姆雨' && !(cel.blueMoon.manaTide && (base.kind === 'rain' || base.kind === 'storm') && !/艾瑟嘉德|伯伦斯枢纽/.test(locInfo ? locInfo.raw : ''))) return false;
  if (entry.name === '极光爆发') {
    if (!isDarkSky || base.kind !== 'clear') return false;
    if (region.id === 'bernes_fog' && dt.month !== 12) return false;
  }
  if (entry.name === '祝圣恩典日' && (dt.weekdayChar !== '日' || base.kind !== 'clear' || cel.eternalNight)) return false;
  if ((entry.name === '霞光' || entry.name === '绚丽霞光') && (cel.eternalNight || !(dt.periodId === 'dusk' || dt.periodId === 'morning') || base.kind === 'snow' || base.kind === 'storm')) return false;
  if (entry.name === '云海与云瀑' && !(base.justCleared || (base.kind === 'clear' && region.tags.includes('mountain')))) return false;
  if (entry.name === '太阳雨' && (cel.eternalNight || !(base.kind === 'rain_light' || (base.kind === 'clear' && axes.effectiveMoist >= 45)))) return false;
  if (entry.name === '幻日与日晕' && (cel.eternalNight || !(axes.effectiveTemp <= 24 && base.kind === 'clear' && dt.periodId === 'morning'))) return false;
  if (entry.name === '钻石尘' && !(axes.effectiveTemp <= 18 && base.kind === 'clear' && dt.periodId === 'morning')) return false;
  if (entry.name === '瞬霜' && !(axes.effectiveTemp <= 26 && dt.periodId === 'morning')) return false;
  if (entry.name === '大地骤醒' && !(base.kind === 'rain' || base.kind === 'rain_light')) return false;
  if (entry.name === '圣艾尔摩之火' && !(base.kind === 'storm' || axes.effectiveMoist >= 80)) return false;
  if (entry.name === '铁火云幕群' && !(locInfo && locInfo.microTags.forge)) return false;
  if (entry.name === '血色残阳' && (cel.eternalNight || !(locInfo && locInfo.microTags.battlefield && dt.periodId === 'dusk'))) return false;
  if (entry.name === '冷火雾' && !(base.kind === 'mist' && (region.id === 'wailing_swamp' || (locInfo && (locInfo.microTags.swamp || locInfo.microTags.battlefield))))) return false;
  if (entry.name === '凝露' && !(dt.periodId === 'morning' && base.kind !== 'snow' && (locInfo ? locInfo.microTags.forest : region.tags.includes('forest')))) return false;
  if (entry.name === '游光' && (cel.eternalNight || !(base.kind === 'clear' && (dt.periodId === 'morning' || dt.periodId === 'noon')))) return false;
  if (entry.name === '纱虹' && (cel.eternalNight || !(base.kind === 'clear' && dt.periodId === 'noon' && (locInfo ? locInfo.microTags.citySquare : true)))) return false;
  if (entry.name === '归火石息' && (cel.eternalNight || !(dt.periodId === 'dusk' && base.kind === 'clear'))) return false;
  if (entry.name === '绿闪' && (cel.eternalNight || !((dt.periodId === 'dusk' || dt.periodId === 'morning') && base.kind === 'clear' && (locInfo ? locInfo.microTags.coast : region.tags.includes('coast'))))) return false;
  if (entry.name === '云海光环' && (cel.eternalNight || !(base.kind === 'clear' && (locInfo ? locInfo.microTags.mountain : region.tags.includes('mountain'))))) return false;
  if (entry.name === '彩影之夜' && !(isDarkSky && base.kind === 'clear' && cel.blueMoon.manaTide)) return false;
  if (entry.name === '弓与翼的霜辉' && !(isDarkSky && base.kind === 'clear' && cel.silverMoon.bowAndWingsWindow)) return false;
  if (entry.name === '星环连闪' && !(isDarkSky && base.kind === 'clear' && cel.ringVisible)) return false;
  if (entry.name === '映天' && !(isDarkSky && base.kind === 'clear')) return false;
  if (entry.name === '金丝垂星' && (cel.eternalNight || !(dt.periodId === 'dusk' && base.kind === 'clear'))) return false;
  if (entry.name === '星钟归中' && !(base.kind === 'clear' && cel.skyClockWindow)) return false;
  if (entry.name === '天帷大彗' && !(base.kind === 'clear' && (cel.cometDaylight || isDarkSky))) return false;
  if (entry.name === '夜之眼' && !(isDarkSky && base.kind === 'clear' && axes.effectiveTemp <= 44)) return false;
  if (entry.name === '掩映双星之摆' && !(base.kind === 'clear' && (dt.weekdayChar === '日' || dt.weekdayChar === '三' || dt.weekdayChar === '四'))) return false;
  if (entry.name === '流星雨' && !(isDarkSky && base.kind === 'clear')) return false;

  // Thermal, seasonal, and diurnal plausibility guards for macro & fantasy phenomena
  if (entry.name === '干热风' && !(axes.effectiveTemp >= 52 && axes.effectiveMoist <= 48 && !cel.eternalNight && dt.periodId !== 'night' && base.kind !== 'snow' && base.kind !== 'rain')) return false;
  if (entry.name === '沙尘暴' && !(axes.effectiveTemp >= 38 && axes.effectiveMoist <= 42 && (base.kind === 'wind' || base.kind === 'storm' || region.climateType === 'arid_desert' || region.climateType === 'storm_desert'))) return false;
  if (entry.name === '花瓣雨与落叶暴' && !(axes.effectiveTemp >= 38 && base.kind !== 'snow' && !cel.eternalNight && (dt.month === 3 || dt.month === 8 || dt.month === 9))) return false;
  if ((entry.name === '彩鳞风' || entry.name === '蒲公英天') && !(axes.effectiveTemp >= 40 && !cel.eternalNight && base.kind !== 'snow' && base.kind !== 'rain' && base.kind !== 'storm')) return false;
  if (entry.name === '兽祖的风息') {
    if (region.id === 'augustium' && !(locInfo && /驰原/.test(locInfo.raw || ''))) return false;
    if (!(axes.effectiveTemp >= 36 && base.kind !== 'snow' && base.kind !== 'storm')) return false;
  }
  if (entry.name === '紫梦晚风' && !(axes.effectiveTemp >= 40 && (base.kind === 'clear' || base.kind === 'cloudy') && (dt.periodId === 'dusk' || dt.periodId === 'night'))) return false;
  if (entry.name === '妖精迷岚' && !(axes.effectiveTemp >= 34 && base.kind !== 'snow' && base.kind !== 'storm' && base.kind !== 'rain')) return false;
  if (entry.name === '银叶潮' && !(isDarkSky && base.kind !== 'snow' && base.kind !== 'storm' && (dt.month <= 3 || axes.effectiveMagic >= 52))) return false;
  if (entry.name === '不落黄昏' && (cel.eternalNight || dt.periodId === 'night' || base.kind === 'snow' || base.kind === 'storm')) return false;
  if (entry.name === '垂天' && !(isDarkSky || base.kind === 'cloudy' || base.kind === 'rain' || base.kind === 'storm' || base.kind === 'snow')) return false;

  // General condition check
  if (!allowAllTags) {
    const cond = entry.weatherCondition;
    if (cond === 'clear' && base.kind !== 'clear') return false;
    if (cond === 'clear_cold' && (base.kind !== 'clear' || axes.effectiveTemp > 30)) return false;
    if (cond === 'rain' && base.kind !== 'rain' && base.kind !== 'rain_light' && base.kind !== 'storm') return false;
    if (cond === 'storm' && base.kind !== 'storm') return false;
    if (cond === 'snow_or_cold' && base.kind !== 'snow' && axes.effectiveTemp > 32) return false;
    if (cond === 'mist' && base.kind !== 'mist' && axes.effectiveMoist < 55) return false;
    if (cond === 'wind' && base.kind !== 'wind' && (base.kind !== 'clear' || axes.effectiveMoist >= 60)) return false;
  }

  return true;
}
/**
 * Extract enabled non-disaster, non-mana phenomena that the player actively seeks/mentions in recent input.
 * Excludes negated mentions ("不想/不要/避开/别...") so dodging talk doesn't boost spawn odds.
 */
function extractChasedPhenomena(userTexts, loreCatalog) {
  const texts = Array.isArray(userTexts) ? userTexts : (userTexts ? [String(userTexts)] : []);
  const combined = texts.map(t => String(t || '')).filter(Boolean).join('\n');
  if (!combined || !loreCatalog || !Array.isArray(loreCatalog.enabled)) return [];

  const negBefore = /(?:不想|不要|千万别|可别|但愿别|祈祷别|别遇到|避开|躲开|逃离)[^。！？\n]{0,8}$/;
  const chased = [];
  const seen = new Set();

  const tryAdd = (entryName, matchIdx) => {
    if (seen.has(entryName)) return;
    const prefix = combined.slice(Math.max(0, matchIdx - 14), matchIdx);
    if (negBefore.test(prefix)) return;
    seen.add(entryName);
    chased.push(entryName);
  };

  for (const e of loreCatalog.enabled) {
    if (!e || e.tier === 'disaster' || e.tier === 'mana' || e.tier === 'skip') continue;
    const idx = combined.indexOf(e.name);
    if (idx >= 0) {
      tryAdd(e.name, idx);
      if (chased.length >= 4) break;
    }
  }

  // Short well-known poetic aliases when full lorebook entry name wasn't spelled out
  const aliases = [
    ['极光', '极光爆发'],
    ['天帷彗星', '天帷大彗'],
    ['天帷星', '天帷大彗'],
    ['流星', '流星雨'],
    ['水母潮', '海灯水母潮']
  ];
  for (const [alias, target] of aliases) {
    if (chased.length >= 4) break;
    const e = loreCatalog.byName && loreCatalog.byName[target];
    if (!e || e.disabled || seen.has(target)) continue;
    const idx = combined.indexOf(alias);
    if (idx >= 0) tryAdd(target, idx);
  }
  return chased;
}

/**
 * Evaluate special phenomena for a macro-region at `dt` (for the 15-region map!).
 * Strictly EXCLUDES micro, grace, sovereign (unless player is currently there and only for current turn!).
 */
function evaluateRegionSpecial(seed, region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfoOpt) {
  // 1. Check active disasters first
  const activeDisaster = (activeDisasters || []).find(d => d.regions.includes(region.id));
  if (activeDisaster) {
    const entry = loreCatalog.byName[activeDisaster.name];
    return {
      kind: 'disaster',
      name: activeDisaster.name,
      summary: entry ? entry.summary : `${activeDisaster.name}正在波及${region.shortName}`,
      icon: 'disaster',
      entry: entry || null,
      stage: activeDisaster.stage || '持续中'
    };
  }

  const salt = (locInfoOpt && locInfoOpt.subRegionId) ? `${region.id}|${locInfoOpt.subRegionId}` : region.id;
  const rRoll = rand01(`${seed}|${salt}|${dt.totalSlots}|spec`);
  const rPick = rand01(`${seed}|${salt}|${dt.totalSlots}|pick`);
  const isMuted = name => Boolean(mutedSet && mutedSet.has(name));
  const isBlocked = name => Boolean(blacklistSet && blacklistSet.has(name));
  const isChased = name => Boolean(chasedSet && chasedSet.has(name)) && !isBlocked(name) && !isMuted(name);

  // 2. Lunar mana tide local expressions (史莱姆雨 / 彩影之夜); continent-wide 魔力涨潮/落潮 lift to bottom-left global banners
  if (cel.blueMoon.manaTide && loreCatalog.byName['魔力涨潮'] && !loreCatalog.byName['魔力涨潮'].disabled) {
    const slime = loreCatalog.byName['史莱姆雨'];
    const slimeOdds = slime && isBlocked(slime.name) ? 0.03 : 0.45;
    if (slime && !slime.disabled && !isMuted(slime.name) && (base.kind === 'rain' || base.kind === 'storm') && matchEntryCondition(slime, region, dt, base, axes, cel, locInfoOpt || null, false) && rRoll < slimeOdds) {
      return { kind: slime.tier, name: slime.name, summary: slime.summary, icon: slime.iconKey, entry: slime };
    }
    if ((dt.periodId === 'night' || cel.eternalNight) && base.kind === 'clear' && loreCatalog.byName['彩影之夜'] && !loreCatalog.byName['彩影之夜'].disabled && !isMuted('彩影之夜') && (!isBlocked('彩影之夜') || rRoll < 0.04)) {
      const e = loreCatalog.byName['彩影之夜'];
      return { kind: 'celestial', name: e.name, summary: e.summary, icon: e.iconKey, entry: e };
    }
  }

  // 3. Causal companions (high chance when prerequisites align; player-chased raises odds, blacklisted drops near zero, muted skips)
  // Wujing Port December Aurora boost
  if (region.id === 'bernes_fog' && dt.month === 12 && (dt.periodId === 'night' || cel.eternalNight) && base.kind === 'clear') {
    const au = loreCatalog.byName['极光爆发'];
    if (au && !au.disabled && !isMuted(au.name) && rRoll < (isBlocked(au.name) ? 0.03 : (isChased('极光爆发') ? 0.85 : 0.72))) {
      return { kind: 'region', name: au.name, summary: au.summary, icon: au.iconKey, entry: au };
    }
  }

  // Dusk after heavy rain -> 绚丽霞光
  if (!cel.eternalNight && dt.periodId === 'dusk' && base.justCleared) {
    const xg = loreCatalog.byName['霞光'] || loreCatalog.byName['绚丽霞光'];
    if (xg && !xg.disabled && !isMuted(xg.name) && rRoll < (isBlocked(xg.name) ? 0.03 : (isChased(xg.name) ? 0.80 : 0.65))) {
      return { kind: 'region', name: xg.name, summary: xg.summary, icon: xg.iconKey, entry: xg };
    }
  }

  // Mountain cleared after rain -> 云海与云瀑
  if (region.tags.includes('mountain') && base.justCleared) {
    const yh = loreCatalog.byName['云海与云瀑'];
    if (yh && !yh.disabled && !isMuted(yh.name) && rRoll < (isBlocked(yh.name) ? 0.03 : (isChased('云海与云瀑') ? 0.78 : 0.60))) {
      return { kind: 'region', name: yh.name, summary: yh.summary, icon: yh.iconKey, entry: yh };
    }
  }

  // Regular roll (2nd d20 equivalent: 1..12 base only, 13..20 special if candidates match)
  // Include 魔力失衡 from mana tier when ambient magic axis is restless (>= 56), unless global resonance (魔力涨潮/落潮) is active
  const manaImbalancePool = (loreCatalog.enabledByTier.mana || [])
    .filter(e => e.name === '魔力失衡' && axes.effectiveMagic >= 56 && !isManaResonanceConflict(e, cel));
  const pool = (loreCatalog.enabledByTier.region || [])
    .concat(loreCatalog.enabledByTier.celestial || [])
    .concat(manaImbalancePool)
    .filter(e => !isMuted(e.name) && !isManaResonanceConflict(e, cel) && matchEntryCondition(e, region, dt, base, axes, cel, locInfoOpt || null, false));

  if (!pool.length) return null;
  const hasChased = Boolean(chasedSet && pool.some(e => chasedSet.has(e.name) && !isBlocked(e.name)));
  const allBlocked = pool.length > 0 && pool.every(e => isBlocked(e.name));
  const rollThreshold = allBlocked ? 0.04 : Math.min(0.68, (cel.meteorPeak ? 0.55 : 0.34) + (hasChased ? 0.24 : 0));
  if (rRoll > rollThreshold) return null;

  const picked = pickWeighted(pool, rPick, chasedSet, blacklistSet);
  if (!picked) return null;
  return {
    kind: picked.tier,
    name: picked.name,
    summary: picked.summary,
    icon: picked.iconKey,
    entry: picked
  };
}

/**
 * Evaluate local-only micro / grace / sovereign phenomena for player's active scene.
 * Never rendered on the continent-wide map; only fed to AI & shown in current-location detail card.
 * Player-chased entries boost trigger odds & selection weights; blacklisted entries drop to ~4% weight without removal.
 */
function evaluateLocalSurprise(seed, locInfo, dt, base, axes, cel, loreCatalog, chasedSet, excludeNames, blacklistSet, mutedSet) {
  if (!locInfo || !locInfo.isOutdoor || locInfo.sanctuary) return null;
  const excl = excludeNames instanceof Set
    ? excludeNames
    : new Set(Array.isArray(excludeNames) ? excludeNames : (excludeNames ? [excludeNames] : []));
  const isMuted = name => Boolean(mutedSet && mutedSet.has(name));
  const isBlocked = name => Boolean(blacklistSet && blacklistSet.has(name));

  const microPool = (loreCatalog.enabledByTier.micro || [])
    .filter(e => !excl.has(e.name) && !isMuted(e.name) && matchEntryCondition(e, locInfo.region, dt, base, axes, cel, locInfo, false));
  const rarePool = (loreCatalog.enabledByTier.grace || []).concat(loreCatalog.enabledByTier.sovereign || [])
    .filter(e => !excl.has(e.name) && !isMuted(e.name) && matchEntryCondition(e, locInfo.region, dt, base, axes, cel, locInfo, false));

  const hasChasedRare = Boolean(chasedSet && rarePool.some(e => chasedSet.has(e.name) && !isBlocked(e.name)));
  const hasChasedMicro = Boolean(chasedSet && microPool.some(e => chasedSet.has(e.name) && !isBlocked(e.name)));
  const rareThreshold = (rarePool.length && rarePool.every(e => isBlocked(e.name))) ? 0.01 : (hasChasedRare ? 0.22 : 0.07);
  const surpriseThreshold = (microPool.length && microPool.every(e => isBlocked(e.name))) ? 0.03 : (hasChasedMicro ? 0.62 : 0.38);

  const r = rand01(`${seed}|local|${locInfo.regionId}|${dt.totalSlots}|surprise`);
  const rPick = rand01(`${seed}|local|${locInfo.regionId}|${dt.totalSlots}|surprisePick`);

  if (r < rareThreshold && rarePool.length) {
    const picked = pickWeighted(rarePool, rPick, chasedSet, blacklistSet);
    return { kind: picked.tier, name: picked.name, summary: picked.summary, entry: picked };
  }

  if (r <= surpriseThreshold && microPool.length) {
    const picked = pickWeighted(microPool, rPick, chasedSet, blacklistSet);
    return { kind: picked.tier, name: picked.name, summary: picked.summary, entry: picked };
  }
  return null;
}

/**
 * Detect whether Eternal Night (阿斯塔利亚的永夜) is active via manual override,
 * MVU signals/events, or Astaria Express news (尊位行迹/灾害预警) without misfiring on 永夜盟约/永夜长垣.
 */
function detectEternalNight(statData, eternalOverride) {
  if (eternalOverride === 'on' || eternalOverride === true) return true;
  if (eternalOverride === 'off' || eternalOverride === false) return false;

  const ev = (statData && statData.事件) || {};
  const signals = Array.isArray(ev.信号) ? ev.信号.map(String) : [];
  const doneEvents = Array.isArray(ev.已完成事件) ? ev.已完成事件.map(String) : [];

  const hasEndSig = signals.includes('阿斯塔利亚的永夜_ended')
    || signals.includes('ETERNAL_NIGHT_ended')
    || signals.includes('阿斯塔利亚的永夜结束')
    || doneEvents.some(x => x.includes('阿斯塔利亚的永夜'));
  if (hasEndSig) return false;

  const hasStartSig = signals.includes('阿斯塔利亚的永夜_active')
    || signals.includes('ETERNAL_NIGHT_active')
    || signals.includes('ETERNAL_NIGHT')
    || signals.includes('阿斯塔利亚的永夜');
  if (hasStartSig) return true;

  if (ev.开启 === true && !ev.结束 && /阿斯塔利亚的永夜/.test(String(ev.标题 || '')) && !/结束|消散|解除|终结/.test(String(ev.阶段 || ''))) {
    return true;
  }

  // Fallback: check MVU news / custom world weather text when <event> didn't emit a signal patch
  const express = (statData && statData.新闻 && statData.新闻.阿斯塔利亚快讯) || {};
  const world = (statData && statData.世界) || {};
  const probeRaw = [
    express.尊位行迹,
    express.灾害预警,
    express.势力要闻,
    world.特殊天象,
    world.天象
  ].filter(Boolean).join('\n');

  if (!probeRaw) return false;
  const cleaned = probeRaw.replace(/永夜盟约|永夜长垣|永夜元老院|永夜深海|永夜穹顶|长夜之境/g, '');
  if (/阿斯塔利亚的永夜(?:已|终于)?(?:结束|消散|解除|终结|退散|平息|破除)|永夜(?:已|终于)?(?:结束|消散|解除|终结|退散|平息|破除)|重归(?:白昼|光明|日光)/.test(cleaned)) {
    return false;
  }
  return /阿斯塔利亚的永夜|永夜(?:降临|笼罩|遮天|天幕|降世|吞噬|覆盖|席卷|降下)|(?:发动|降下|开启|召唤|引动|施展)(?:了)?(?:阿斯塔利亚的)?永夜|陷入永夜|化作永夜|白昼(?:消失|终结|坠落)/.test(cleaned);
}

/**
 * Extract active disasters from stat_data.事件
 */
function readActiveDisasters(statData, playerLocation, eternalOverride) {
  const out = [];
  const ev = (statData && statData.事件) || {};
  const eternalNight = detectEternalNight(statData, eternalOverride);

  const randDis = ev.随机灾厄;
  if (randDis && typeof randDis === 'object' && randDis.当前灾厄 && (randDis.状态 === '爆发' || randDis.状态 === '持续中' || randDis.状态 === '平息')) {
    out.push({
      name: String(randDis.当前灾厄),
      stage: String(randDis.状态),
      adminRegion: String(randDis.所属地区 || ''),
      regions: mapDisasterToRegions(randDis.当前灾厄, randDis.所属地区, playerLocation)
    });
  }

  const wf = ev.白霜之潮;
  if (wf && wf.状态 === '持续中') {
    out.push({
      name: '白霜',
      stage: '持续中',
      adminRegion: '诺斯加德',
      regions: ['exile_frozen', 'nosgard']
    });
  }

  return { disasters: out, eternalNight };
}

/**
 * Detect protagonist life-tier ascension (6th/7th tier or 登神长阶开启) from stat_data.主角
 */
function extractAscensionState(statData) {
  const p = (statData && statData.主角) || {};
  const lifeTierRaw = String(p.生命层级 || '').trim();
  const ap = (p.登神长阶 && typeof p.登神长阶 === 'object') ? p.登神长阶 : null;
  const apotheosisOpen = Boolean(ap && ap.是否开启 === true);

  let tierNum = 0;
  const numMap = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
  const m = /第\s*([一二三四五六七八九十\d]+)\s*(?:层级|阶)|^([1-9]\d?)$/.exec(lifeTierRaw);
  if (m) {
    const tok = m[1] || m[2] || '';
    tierNum = numMap[tok] || Number(tok) || 0;
  } else if (/真神|神明|神祇|尊位/.test(lifeTierRaw)) {
    tierNum = 7;
  } else if (/半神|圣域|登神/.test(lifeTierRaw)) {
    tierNum = 6;
  }

  const active = tierNum >= 6 || apotheosisOpen;
  if (!active) {
    return {
      active: false,
      tierNum: tierNum || 1,
      lifeTier: lifeTierRaw,
      tierLabel: '',
      apotheosisOpen: false,
      divineTitle: '',
      laws: [],
      authorities: [],
      kingdomName: ''
    };
  }

  const extractList = (val) => {
    if (!val) return [];
    if (Array.isArray(val)) return val.map(x => String(x || '').trim()).filter(Boolean);
    if (typeof val === 'object') return Object.keys(val).map(k => String(k || '').trim()).filter(Boolean);
    if (typeof val === 'string') return val.split(/[、,，/]+/).map(x => x.trim()).filter(Boolean);
    return [];
  };

  const tierLabel = tierNum >= 7
    ? '第七层级'
    : (tierNum === 6 ? '第六层级' : (lifeTierRaw ? lifeTierRaw.split('/')[0].trim() : '登神长阶'));
  const divineTitle = String((ap && ap.神位) || '').trim();
  const laws = extractList(ap && ap.法则);
  const authorities = extractList(ap && ap.权能);
  const kingdomName = String((ap && ap.神国 && ap.神国.名称) || '').trim();

  return {
    active: true,
    tierNum: tierNum || 6,
    lifeTier: lifeTierRaw,
    tierLabel,
    apotheosisOpen,
    divineTitle,
    laws,
    authorities,
    kingdomName
  };
}

/**
 * Detect whether the protagonist has weather/elemental/sky-mage affinity from stat_data.主角
 */
function detectWeatherMageAffinity(statData) {
  const p = (statData && statData.主角) || {};
  const parts = [];
  if (Array.isArray(p.职业)) parts.push(p.职业.join(' '));
  if (Array.isArray(p.身份)) parts.push(p.身份.join(' '));
  if (p.技能 && typeof p.技能 === 'object') parts.push(Object.keys(p.技能).join(' '));
  if (p.状态效果 && typeof p.状态效果 === 'object') parts.push(Object.keys(p.状态效果).join(' '));
  const txt = parts.join(' ');
  return /天象|气象|风暴|呼风唤雨|御风|唤雷|德鲁伊|元素|司辰|星象|冰霜法|火法|水法|自然法|术士|魔导|祭司|巫师|风雪|观星|占星|塑能/.test(txt);
}

/**
 * Resolve macro-region ID mentioned in narrative/<tp> text, falling back to `defaultRegionId`.
 */
function resolveNarrativeRegionId(text, defaultRegionId) {
  const s = String(text || '');
  if (s) {
    for (const r of REGIONS) {
      if (s.includes(r.name) || s.includes(r.shortName)) return r.id;
    }
    for (const r of REGIONS) {
      if (r.keywords && r.keywords.some(kw => kw.length >= 2 && s.includes(kw))) return r.id;
    }
  }
  return defaultRegionId || 'augustium';
}

function classifyNarrativeBase(rawWeather, allowCreativeFallback) {
  const txt = String(rawWeather || '').trim();
  if (!txt || /\$\{[^}]*\}/.test(txt)) return null;
  const label = txt.replace(/^["“「『【\[]+|["”」』】\]]+$/g, '').split(/[（(，,；;。!！]/)[0].trim().slice(0, 16);
  if (!label) return null;

  if (/雷暴|雷雨|闪电|紫电/.test(txt)) return { label, kind: 'storm', icon: 'thunder', justCleared: false, fromNarrative: true };
  if (/暴风雪|暴雪|大雪|飘雪|降雪|飞雪|冻雨|冰雹|雪/.test(txt)) return { label, kind: /暴/.test(txt) ? 'storm' : 'snow', icon: 'snow', justCleared: false, fromNarrative: true };
  if (/暴雨|狂风骤雨|倾盆|大雨|阵雨|降雨|小雨|细雨|毛毛雨|雨/.test(txt)) {
    const isStorm = /暴雨|大雨|倾盆/.test(txt);
    const isLight = /小雨|细雨|毛毛雨/.test(txt);
    return { label, kind: isStorm ? 'storm' : (isLight ? 'rain_light' : 'rain'), icon: 'rain', justCleared: false, fromNarrative: true };
  }
  if (/沙尘暴|黑沙|扬沙/.test(txt)) return { label, kind: /沙尘暴|黑沙/.test(txt) ? 'storm' : 'wind', icon: 'sand_heat', justCleared: false, fromNarrative: true };
  if (/台风|飓风|龙卷风|狂风|烈风|大风|凛风|微风|和风|风/.test(txt)) {
    return { label, kind: /台风|飓风|龙卷风/.test(txt) ? 'storm' : 'wind', icon: 'wind', justCleared: false, fromNarrative: true };
  }
  if (/浓雾|大雾|迷雾|黑霾|死霾|毒瘴|薄雾|雾/.test(txt)) return { label, kind: 'mist', icon: 'fog', justCleared: false, fromNarrative: true };
  if (/阴沉|阴天|乌云|密云|厚云|多云/.test(txt)) return { label, kind: 'cloudy', icon: 'cloudy', justCleared: false, fromNarrative: true };
  if (/碧空|晴朗|晴空|烈日|艳阳|星夜|清朗|天晴|放晴|晴/.test(txt)) {
    const isNightSky = /夜|星|月/.test(txt);
    return { label, kind: 'clear', icon: isNightSky ? 'clear_night' : 'sun', justCleared: false, fromNarrative: true };
  }
  if (allowCreativeFallback) {
    if (/星|月|光|耀|晖|煌|炽|虹/.test(txt)) return { label, kind: 'clear', icon: 'celestial', justCleared: false, fromNarrative: true };
    if (/暗|夜|蚀|虚|灾|赤|血|渊/.test(txt)) return { label, kind: 'cloudy', icon: 'magic', justCleared: false, fromNarrative: true };
    return { label, kind: 'cloudy', icon: 'cloudy', justCleared: false, fromNarrative: true };
  }
  return null;
}

/**
 * Capture authoritative weather / celestial overrides directly from latest AI <tp> status blocks
 * (Prime-2.1.1 official "<时间> @ <地点> | <天气及特殊气候/现象>") or explicit narrative tags.
 */
function parseNarrativeWeatherSync(aiTexts, loreCatalog, defaultRegionId) {
  const texts = Array.isArray(aiTexts) ? aiTexts : (aiTexts ? [String(aiTexts)] : []);
  const latest = String(texts[0] || '');
  if (!latest) return null;

  let captured = '';
  let source = '';
  let tpFull = '';
  let tpLocHint = '';

  const tpMatch = latest.match(/<tp\b[^>]*>([\s\S]*?)<\/tp>/i);
  if (tpMatch && tpMatch[1]) {
    tpFull = tpMatch[1].trim();
    // 1. Prime-2.1.1 official format: "${时间} @ ${地点层级} | ${天气及特殊气候/现象}"
    const atPipe = tpFull.match(/@([^\n|<]+)\|([^\n<>]+)/);
    if (atPipe && atPipe[2]) {
      tpLocHint = atPipe[1].trim();
      captured = atPipe[2].replace(/^(?:当前)?(?:天气|气象|天象|气候)\s*[:：]\s*/, '').trim();
      source = '<tp>';
    } else {
      // 2. Labeled fallback inside <tp>
      const labeled = tpFull.match(/(?:^|[\n|｜])\s*(?:当前)?(?:天气|气象|天象|气候)\s*[:：]\s*([^\n|｜\]】<>]+)/);
      if (labeled && labeled[1]) {
        captured = labeled[1].trim();
        source = '<tp>';
      } else {
        const parts = tpFull.split(/[\n|｜]+/).map(s => s.trim()).filter(Boolean);
        const enabledNames = (loreCatalog && Array.isArray(loreCatalog.enabled)) ? loreCatalog.enabled.map(e => e.name) : [];
        for (const seg of parts) {
          if (/\d{1,4}\s*年|\d{1,2}\s*月|\d{1,2}:\d{2}|@/.test(seg) && !/天气|气象|天象/.test(seg)) continue;
          const cleanSeg = seg.replace(/^(?:当前)?(?:天气|气象|天象|气候)\s*[:：]\s*/, '').trim();
          if (enabledNames.some(n => cleanSeg.includes(n)) || classifyNarrativeBase(cleanSeg, false)) {
            captured = cleanSeg;
            source = '<tp>';
            break;
          }
        }
      }
    }
  }

  if (!captured) {
    const tagMatch = latest.match(/(?:^|\n)\s*(?:【|\[)\s*(?:天象(?:变化|变更|同步)?|天气(?:变化|变更|同步)?|气候(?:变化|变更)?)\s*(?:[:：]\s*([^\n\]】]{1,48})\s*(?:】|\])|(?:】|\])\s*[:：]?\s*([^\n\]】]{1,48}))/)
      || latest.match(/(?:^|\n)\s*(?:当前天气|当前天象|天象变更|气候变化)\s*[:：]\s*([^\n]{1,48})/);
    if (tagMatch) {
      const val = String(tagMatch[1] || tagMatch[2] || '').trim();
      if (val) {
        captured = val;
        source = '正文标签';
      }
    }
  }

  if (!captured || /\$\{[^}]*\}/.test(captured)) return null;

  const regionId = resolveNarrativeRegionId(captured + '\n' + tpLocHint + '\n' + tpFull, defaultRegionId);
  let specialOverride = null;
  if (loreCatalog && Array.isArray(loreCatalog.enabled)) {
    const sorted = loreCatalog.enabled.slice().sort((a, b) => b.name.length - a.name.length);
    for (const e of sorted) {
      if (e && e.name && captured.includes(e.name)) {
        specialOverride = {
          kind: e.tier,
          name: e.name,
          summary: e.summary,
          icon: e.iconKey,
          entry: e,
          fromNarrative: true
        };
        break;
      }
    }
  }

  const baseOverride = classifyNarrativeBase(captured, source === '<tp>' || source === '正文标签') || (specialOverride ? {
    label: specialOverride.name,
    kind: specialOverride.icon === 'snow' ? 'snow' : (specialOverride.icon === 'rain' ? 'rain' : (specialOverride.icon === 'thunder' ? 'storm' : (specialOverride.icon === 'wind' ? 'wind' : (specialOverride.icon === 'fog' ? 'mist' : 'clear')))),
    icon: specialOverride.icon || 'cloudy',
    justCleared: false,
    fromNarrative: true
  } : null);

  if (!baseOverride && !specialOverride) return null;
  return {
    regionId,
    rawText: captured,
    source,
    baseOverride,
    specialOverride
  };
}

/**
 * Compute exact mathematical candidate probabilities (%) for a region & moment,
 * matching evaluateRegionSpecial & evaluateLocalSurprise weighting truthfully.
 */
function evaluateRegionCandidates(region, dt, base, axes, cel, loreCatalog, activeDisasters, locInfo, chasedSet, blacklistSet, mutedSet) {
  const out = [];
  if (!loreCatalog || !loreCatalog.enabled) return out;
  const isMuted = name => Boolean(mutedSet && mutedSet.has(name));
  const isBlocked = name => Boolean(blacklistSet && blacklistSet.has(name));
  const isChased = name => Boolean(chasedSet && chasedSet.has(name)) && !isBlocked(name) && !isMuted(name);
  const pushCand = (entry, prob, isLocalOnly) => {
    if (!entry || prob <= 0) return;
    const pct = Math.max(1, Math.round(prob * 100));
    out.push({
      name: entry.name,
      tier: entry.tier,
      icon: entry.iconKey,
      probPct: pct,
      isHighProb: pct >= 60,
      isChased: isChased(entry.name),
      isBlacklisted: isBlocked(entry.name),
      isLocalOnly: Boolean(isLocalOnly),
      summary: entry.summary
    });
  };

  // 1. Active Disaster lock
  const activeDisaster = (activeDisasters || []).find(d => d.regions.includes(region.id));
  if (activeDisaster) {
    const entry = loreCatalog.byName[activeDisaster.name];
    out.push({
      name: activeDisaster.name,
      tier: 'disaster',
      icon: 'disaster',
      probPct: 100,
      isHighProb: true,
      isChased: false,
      isLocalOnly: false,
      summary: entry ? entry.summary : `${activeDisaster.name}正在波及${region.shortName}`
    });
    return out;
  }

  // 2. Lunar tides (local expressions only if clear/rain; global tide itself shows in global banner)
  if (cel.blueMoon.manaTide && loreCatalog.byName['魔力涨潮'] && !loreCatalog.byName['魔力涨潮'].disabled) {
    const slime = loreCatalog.byName['史莱姆雨'];
    if (slime && !slime.disabled && !isMuted(slime.name) && (base.kind === 'rain' || base.kind === 'storm') && matchEntryCondition(slime, region, dt, base, axes, cel, null, false)) {
      pushCand(slime, 0.45, false);
    }
    if ((dt.periodId === 'night' || cel.eternalNight) && base.kind === 'clear' && loreCatalog.byName['彩影之夜'] && !loreCatalog.byName['彩影之夜'].disabled && !isMuted('彩影之夜')) {
      pushCand(loreCatalog.byName['彩影之夜'], 0.85, false);
    }
  }

  // 3. Causal companions (Bernes aurora / dusk glow / mountain cloud sea)
  let causalTaken = 0;
  if (region.id === 'bernes_fog' && dt.month === 12 && (dt.periodId === 'night' || cel.eternalNight) && base.kind === 'clear') {
    const au = loreCatalog.byName['极光爆发'];
    if (au && !au.disabled && !isMuted(au.name)) {
      causalTaken = isChased('极光爆发') ? 0.85 : 0.72;
      pushCand(au, causalTaken, false);
    }
  }
  if (!causalTaken && !cel.eternalNight && dt.periodId === 'dusk' && base.justCleared) {
    const xg = loreCatalog.byName['霞光'] || loreCatalog.byName['绚丽霞光'];
    if (xg && !xg.disabled && !isMuted(xg.name)) {
      causalTaken = isChased(xg.name) ? 0.80 : 0.65;
      pushCand(xg, causalTaken, false);
    }
  }
  if (!causalTaken && region.tags.includes('mountain') && base.justCleared) {
    const yh = loreCatalog.byName['云海与云瀑'];
    if (yh && !yh.disabled && !isMuted(yh.name)) {
      causalTaken = isChased('云海与云瀑') ? 0.78 : 0.60;
      pushCand(yh, causalTaken, false);
    }
  }

  const manaImbalancePool = (loreCatalog.enabledByTier.mana || [])
    .filter(e => e.name === '魔力失衡' && axes.effectiveMagic >= 56 && !isManaResonanceConflict(e, cel));
  const pool = (loreCatalog.enabledByTier.region || [])
    .concat(loreCatalog.enabledByTier.celestial || [])
    .concat(manaImbalancePool)
    .filter(e => !isMuted(e.name) && !isManaResonanceConflict(e, cel) && matchEntryCondition(e, region, dt, base, axes, cel, locInfo || null, false));

  if (pool.length) {
    const hasChased = Boolean(chasedSet && pool.some(e => chasedSet.has(e.name) && !isBlocked(e.name)));
    const allBlocked = pool.every(e => isBlocked(e.name));
    const rollThreshold = allBlocked ? 0.04 : Math.min(0.68, (cel.meteorPeak ? 0.55 : 0.34) + (hasChased ? 0.24 : 0));
    const effectivePoolP = Math.max(0, rollThreshold - causalTaken);
    if (effectivePoolP > 0) {
      const weights = pool.map(e => getCandidateWeight(e.name, chasedSet, blacklistSet));
      const totalW = weights.reduce((a, b) => a + b, 0) || 1;
      pool.forEach((e, idx) => {
        if (!out.some(x => x.name === e.name)) {
          pushCand(e, effectivePoolP * (weights[idx] / totalW), false);
        }
      });
    }
  }

  // 4. Local-only micro / grace / sovereign candidates for player's active outdoor scene
  if (locInfo && locInfo.regionId === region.id && locInfo.isOutdoor && !locInfo.sanctuary) {
    const microPool = (loreCatalog.enabledByTier.micro || [])
      .filter(e => !isMuted(e.name) && matchEntryCondition(e, region, dt, base, axes, cel, locInfo, false));
    const rarePool = (loreCatalog.enabledByTier.grace || []).concat(loreCatalog.enabledByTier.sovereign || [])
      .filter(e => !isMuted(e.name) && matchEntryCondition(e, region, dt, base, axes, cel, locInfo, false));

    const hasChasedRare = Boolean(chasedSet && rarePool.some(e => chasedSet.has(e.name) && !isBlocked(e.name)));
    const hasChasedMicro = Boolean(chasedSet && microPool.some(e => chasedSet.has(e.name) && !isBlocked(e.name)));
    const rareThreshold = (rarePool.length && rarePool.every(e => isBlocked(e.name))) ? 0.01 : (hasChasedRare ? 0.22 : 0.07);
    const surpriseThreshold = (microPool.length && microPool.every(e => isBlocked(e.name))) ? 0.03 : (hasChasedMicro ? 0.62 : 0.38);

    if (rarePool.length) {
      const rw = rarePool.map(e => getCandidateWeight(e.name, chasedSet, blacklistSet));
      const rSum = rw.reduce((a, b) => a + b, 0) || 1;
      rarePool.forEach((e, idx) => pushCand(e, rareThreshold * (rw[idx] / rSum), true));
    }
    if (microPool.length) {
      const microP = Math.max(0, surpriseThreshold - (rarePool.length ? rareThreshold : 0));
      const mw = microPool.map(e => getCandidateWeight(e.name, chasedSet, blacklistSet));
      const mSum = mw.reduce((a, b) => a + b, 0) || 1;
      microPool.forEach((e, idx) => pushCand(e, microP * (mw[idx] / mSum), true));
    }
  }

  out.sort((a, b) => (b.probPct - a.probPct) || a.name.localeCompare(b.name, 'zh'));
  return out;
}

/**
 * Compute continuous micro-climate subRegions inside a macro-region.
 */
function buildSubRegionLocInfo(reg, sr, baseLocInfo) {
  const srTags = Array.isArray(sr.tags) ? sr.tags : [];
  const baseRaw = baseLocInfo && baseLocInfo.regionId === reg.id ? baseLocInfo.raw : `${reg.name}-${sr.name}`;
  const isHere = Boolean(baseLocInfo && baseLocInfo.regionId === reg.id && baseLocInfo.subRegionId === sr.id);
  const isArcticSpot = reg.id === 'exile_frozen' || Boolean(reg.whiteNightAreas && sr.keywords.some(k => reg.whiteNightAreas.includes(k)));
  return {
    raw: baseRaw,
    regionId: reg.id,
    region: reg,
    subRegionId: sr.id,
    subRegion: sr,
    sanctuary: isHere && baseLocInfo ? baseLocInfo.sanctuary : null,
    isOutdoor: isHere && baseLocInfo ? baseLocInfo.isOutdoor : true,
    isMaritime: isHere && baseLocInfo ? baseLocInfo.isMaritime : srTags.includes('ocean'),
    isArcticSpot,
    ringHidden: Boolean(reg.ringHidden || (reg.ringHiddenAreas && sr.keywords.some(k => reg.ringHiddenAreas.includes(k)))),
    whiteNightPossible: Boolean(reg.whiteNightRegion || isArcticSpot),
    microTags: {
      forest: srTags.includes('forest') || srTags.includes('rainforest'),
      coast: srTags.includes('coast') || srTags.includes('ocean'),
      mountain: srTags.includes('mountain') || srTags.includes('cliff'),
      desert: srTags.includes('desert'),
      swamp: srTags.includes('swamp'),
      forge: srTags.includes('forge'),
      battlefield: srTags.includes('battlefield'),
      church: srTags.includes('church') || srTags.includes('holy'),
      road: srTags.includes('road'),
      citySquare: srTags.includes('city') || srTags.includes('academy'),
      hotspring: srTags.includes('hotspring') || srTags.includes('volcano')
    }
  };
}

function buildRegionSchedule(opts) {
  const { seedScope, region, parsed, eternalNight, axisBias, regSync, curBase, curCel, subWhiteNight } = opts;
  const dayStartSlot = parsed.totalDays * 4;
  const readSlot = totalSlots => {
    const time = dateFromTotalSlots(parsed, totalSlots);
    const axes = simulateRegionAxes(seedScope, region, parsed, totalSlots, { eternalNight, axisBias });
    const weather = pickBaseWeather(seedScope, region, time, axes, { eternalNight, whiteNight: subWhiteNight });
    return { time, axes, weather };
  };
  const todaySlots = PERIODS.map((_, idx) => readSlot(dayStartSlot + idx));
  const todayPeriods = todaySlots.map(({ time, axes: ax, weather: bw }) => {
    const p = PERIODS[time.periodIndex];
    const isCur = time.periodIndex === parsed.periodIndex;
    return {
      periodId: p.id,
      periodLabel: p.label,
      label: isCur && regSync && regSync.baseOverride ? regSync.baseOverride.label : bw.label,
      icon: isCur && regSync && regSync.baseOverride ? regSync.baseOverride.icon : bw.icon,
      tempTier: ax.tempTier,
      moistTier: ax.moistTier,
      isCurrent: isCur
    };
  });

  const day1Date = addDays(parsed, 1);
  const day1NoonSlot = day1Date.totalDays * 4 + 1;
  const day1NightSlot = day1Date.totalDays * 4 + 3;
  const ax1Day = simulateRegionAxes(seedScope, region, parsed, day1NoonSlot, { eternalNight, axisBias });
  const ax1Night = simulateRegionAxes(seedScope, region, parsed, day1NightSlot, { eternalNight, axisBias });
  const bw1Day = pickBaseWeather(seedScope, region, dateFromTotalSlots(parsed, day1NoonSlot), ax1Day, { eternalNight, whiteNight: subWhiteNight });
  const bw1Night = pickBaseWeather(seedScope, region, dateFromTotalSlots(parsed, day1NightSlot), ax1Night, { eternalNight, whiteNight: subWhiteNight });
  const cel1 = getCelestialState(day1Date, { isArctic: Boolean(subWhiteNight || region.id === 'exile_frozen'), eternalNight });

  const day2Date = addDays(parsed, 2);
  const day2NoonSlot = day2Date.totalDays * 4 + 1;
  const ax2 = simulateRegionAxes(seedScope, region, parsed, day2NoonSlot, { eternalNight, axisBias });
  const bw2 = pickBaseWeather(seedScope, region, dateFromTotalSlots(parsed, day2NoonSlot), ax2, { eternalNight, whiteNight: subWhiteNight });
  const cel2 = getCelestialState(day2Date, { isArctic: Boolean(subWhiteNight || region.id === 'exile_frozen'), eternalNight });

  const day2Outlook = eternalNight ? '永夜笼罩·暗空未知' : (
    bw2.kind === 'storm' ? '水汽偏盛·谨防风雨' :
    bw2.kind === 'rain' || bw2.kind === 'rain_light' ? '湿润多云·间有降水' :
    bw2.kind === 'snow' ? '寒意加深·易见降雪' :
    bw2.kind === 'mist' ? '水汽积聚·多雾偏阴' :
    bw2.kind === 'wind' ? '风势渐强·宜防风沙' :
    '晴朗偏多·天宇清阔'
  );

  const day1Hint = cel1.blueMoon.manaTide ? '满月魔力涨潮' : (cel1.blueMoon.manaEbb ? '新月魔力落潮' : (cel1.meteorPeak ? '流星雨高峰' : ''));
  const day2Hint = cel2.blueMoon.manaTide ? '满月魔力涨潮' : (cel2.blueMoon.manaEbb ? '新月魔力落潮' : (cel2.meteorPeak ? '流星雨高峰' : ''));

  const forecastNext = [1, 2].map(slotOffset => {
    const totalSlots = parsed.totalSlots + slotOffset;
    const { time, axes, weather } = todaySlots[totalSlots - dayStartSlot] || readSlot(totalSlots);
    return Object.freeze({ slotOffset, time: readEnvironmentTime(time), axes: readEnvironmentAxes(axes), weather: readEnvironmentWeather(weather) });
  });
  return {
    todayPeriods,
    forecastNext: Object.freeze(forecastNext),
    forecast: [
      {
        dayOffset: 0,
        dateLabel: `${parsed.month}月${parsed.day}日(今日)`,
        confidence: '实况',
        dayLabel: curBase.label,
        icon: curBase.icon,
        celestialHint: curCel.blueMoon.manaTide ? '满月涨潮' : (curCel.blueMoon.manaEbb ? '新月落潮' : (curCel.meteorStatus ? '流星雨' : ''))
      },
      {
        dayOffset: 1,
        dateLabel: `${day1Date.month}月${day1Date.day}日(明日)`,
        confidence: '高准度趋势',
        dayLabel: bw1Day.label === bw1Night.label ? bw1Day.label : `${bw1Day.label}转${bw1Night.label}`,
        icon: bw1Day.icon,
        celestialHint: day1Hint
      },
      {
        dayOffset: 2,
        dateLabel: `${day2Date.month}月${day2Date.day}日(后日)`,
        confidence: '大势展望',
        dayLabel: day2Outlook,
        icon: bw2.icon,
        celestialHint: day2Hint
      }
    ]
  };
}

/**
 * Evaluate fine-grained sub-regions inside any macro-region deterministically.
 */
function computeRegionSubRegions(regionId, ctx) {
  const reg = REGION_BY_ID[regionId];
  if (!reg || !Array.isArray(reg.subRegions) || !reg.subRegions.length) return [];
  const o = ctx || {};
  const seed = o.seed || 'astaria-default';
  const parsed = o.time || parseWorldTime('复兴纪元488年-3月-15日-星期一-14:00');
  const eternalNight = Boolean(o.eternalNight);
  const disasters = Array.isArray(o.disasters) ? o.disasters : [];
  const loreCatalog = o.loreCatalog || { enabled: [], byName: {}, enabledByTier: {} };
  const chasedSet = o.chasedSet || null;
  const blacklistSet = o.blacklistSet || null;
  const mutedSet = o.mutedSet || null;
  const locInfo = o.locInfo || null;
  const regBias = o.regBias || null;
  const globalSet = new Set(Array.isArray(o.globalNames) ? o.globalNames : []);

  return reg.subRegions.map(sr => {
    const delta = sr.axisDelta || {};
    const combinedBias = {
      temp: (regBias ? (Number(regBias.temp) || 0) : 0) + (Number(delta.temp) || 0),
      moist: (regBias ? (Number(regBias.moist) || 0) : 0) + (Number(delta.moist) || 0),
      magic: (regBias ? (Number(regBias.magic) || 0) : 0) + (Number(delta.magic) || 0)
    };
    const subSeed = `${seed}|${sr.id}`;
    const axes = simulateRegionAxes(subSeed, reg, parsed, parsed.totalSlots, { eternalNight, axisBias: combinedBias });
    const prevDayAxes = simulateRegionAxes(subSeed, reg, parsed, Math.max(0, parsed.totalSlots - 4), { eternalNight, axisBias: combinedBias });
    axes.dTemp = axes.effectiveTemp - prevDayAxes.effectiveTemp;
    axes.dMoist = axes.effectiveMoist - prevDayAxes.effectiveMoist;
    axes.dMagic = axes.effectiveMagic - prevDayAxes.effectiveMagic;

    const srLoc = buildSubRegionLocInfo(reg, sr, locInfo);
    const srCel = getCelestialState(parsed, { isArctic: Boolean(srLoc.isArcticSpot), eternalNight });
    const rawBase = pickBaseWeather(subSeed, reg, parsed, axes, { eternalNight, whiteNight: Boolean(srLoc.whiteNightPossible) });
    let special = evaluateRegionSpecial(seed, reg, parsed, rawBase, axes, srCel, loreCatalog, disasters, chasedSet, blacklistSet, mutedSet, srLoc);
    if (special && isManaResonanceConflict(special.entry || special, srCel, globalSet)) {
      special = null;
    }
    const base = resolvePhenomenonBaseOverride(special, rawBase, parsed, srCel);
    if (special && globalSet.has(special.name)) {
      special = Object.assign({}, special, { isGlobalBanner: true });
    }
    return {
      id: sr.id,
      regionId: reg.id,
      name: sr.name,
      notes: sr.notes || '',
      tags: Array.isArray(sr.tags) ? sr.tags : [],
      axes,
      tempLabel: TEMP_LABELS[String(axes.tempTier)],
      moistLabel: resolveDisplayMoistLabel(base, axes),
      magicLabel: MAGIC_LABELS[String(axes.magicTier)],
      base,
      special,
      isHere: Boolean(locInfo && locInfo.regionId === reg.id && locInfo.subRegionId === sr.id)
    };
  });
}

function readEnvironmentTime(time) {
  const { year, month, day, totalDays, totalSlots, periodId, seasonIndex, season } = time;
  return Object.freeze({ year, month, day, totalDays, totalSlots, periodId, seasonIndex, season });
}

function readEnvironmentAxes({ effectiveTemp, effectiveMoist, effectiveMagic }) {
  return Object.freeze({ temperature: effectiveTemp, moisture: effectiveMoist, mana: effectiveMagic });
}

function readEnvironmentWeather({ kind, label, icon, whiteNight }) {
  return Object.freeze({ kind, label, icon, whiteNight: Boolean(whiteNight) });
}

// Publish the resolved local conditions after all current-weather overrides have been applied.
function buildEnvironmentView(seed, location, time, celestial, region, subRegion) {
  const { raw, regionId, subRegionId, isOutdoor, isMaritime, sanctuary, microTags } = location;
  const weather = readEnvironmentWeather(subRegion?.base || region.base);
  const axes = subRegion?.axes || region.axes;
  const { tags } = readPhenologySiteTags(location);
  const specialKind = (subRegion ? subRegion.special : region.special)?.kind;
  const hasDisaster = weather.kind === 'disaster' || specialKind === 'disaster';
  const subRegionWeather = Object.fromEntries(region.subRegions.map(row => [row.id, readEnvironmentWeather(row.base)]));
  return Object.freeze({
    schemaVersion: 1,
    seed,
    location: Object.freeze({ raw, regionId, subRegionId, isOutdoor, isMaritime, sanctuary: Boolean(sanctuary), microTags: Object.freeze({ ...microTags }) }),
    time: readEnvironmentTime(time),
    axes: Object.freeze({ ...readEnvironmentAxes(axes), safety: readEnvironmentSafety(location, tags, weather, hasDisaster), intensity: readEnvironmentIntensity(weather, axes) }),
    weather,
    subRegionWeather: Object.freeze(subRegionWeather),
    hasDisaster,
    specialKind,
    droughtWarn: region.droughtWarn,
    celestial: Object.freeze({
      eternalNight: celestial.eternalNight,
      arcticWhiteNight: celestial.arcticWhiteNight,
      cometPeak: celestial.cometPeak,
      meteorPeak: celestial.meteorPeak,
      blueMoon: Object.freeze({ manaTide: celestial.blueMoon.manaTide, manaEbb: celestial.blueMoon.manaEbb })
    }),
    forecastNext: region.forecastNext
  });
}

/**
 * Compute full continent weather snapshot + 3-day non-spoiler forecasts for a given message state.
 */
function computeWorldWeather(params) {
  const {
    seed = 'astaria-default',
    worldTime,
    worldLocation,
    statData,
    loreCatalog,
    eternalOverride = 'auto',
    chasedNames = [],
    blacklistedNames = [],
    mutedNames = [],
    unlockedNames = [],
    poolPolicy = null,
    chasePins = [],
    msgId = null,
    mageBias = null,
    aiTexts = []
  } = params || {};

  const parsed = parseWorldTime(worldTime) || parseWorldTime('复兴纪元488年-3月-15日-星期一-14:00');
  const locInfo = resolveLocation(worldLocation);
  const { disasters, eternalNight } = readActiveDisasters(statData, locInfo.raw, eternalOverride);
  const cel = getCelestialState(parsed, { isArctic: locInfo.isArcticSpot, eternalNight });
  const chasedSet = new Set(Array.isArray(chasedNames) ? chasedNames.map(String) : []);
  const curMsgNum = msgId != null && isFinite(Number(msgId)) ? Number(msgId) : null;
  const activePinMap = {};
  const annotatedPins = (Array.isArray(chasePins) ? chasePins : []).map(pin => {
    if (!pin || !pin.name || !pin.regionId) return null;
    const minId = isFinite(Number(pin.activeFromMsgId)) ? Number(pin.activeFromMsgId) : 0;
    const active = curMsgNum == null ? true : curMsgNum >= minId;
    if (active) {
      if (!activePinMap[pin.regionId]) activePinMap[pin.regionId] = new Set();
      activePinMap[pin.regionId].add(String(pin.name));
    }
    return { name: String(pin.name), regionId: String(pin.regionId), activeFromMsgId: minId, active };
  }).filter(Boolean);

  const requestedMode = poolPolicy && poolPolicy.unlockedMode;
  const policyMode = requestedMode === 'normal' || requestedMode === 'mute' ? requestedMode : 'downweight';
  const manualPinnedSet = new Set(chasedSet);
  Object.values(activePinMap).forEach(s => { if (s) s.forEach(n => manualPinnedSet.add(n)); });
  const unlockedSet = new Set(Array.isArray(unlockedNames) ? unlockedNames.map(String) : []);

  const { mutedSet, blacklistSet } = resolvePoolPolicy({
    mode: policyMode,
    muted: Array.isArray(mutedNames) ? mutedNames.map(String) : [],
    downweighted: Array.isArray(blacklistedNames) ? blacklistedNames.map(String) : [],
    unlocked: unlockedSet,
    pinned: manualPinnedSet,
    isExempt: name => loreCatalog?.byName?.[name]?.tier === 'disaster'
  });

  const isWeatherMage = detectWeatherMageAffinity(statData);
  const ascension = extractAscensionState(statData);
  const manualBias = mageBias || {};
  const effectiveMageBias = {
    temp: Math.max(-35, Math.min(35, Number(manualBias.temp) || 0)),
    moist: Math.max(-35, Math.min(35, Number(manualBias.moist) || 0)),
    magic: Math.max(-35, Math.min(35, Number(manualBias.magic) || 0))
  };
  const hasMageBias = effectiveMageBias.temp !== 0 || effectiveMageBias.moist !== 0 || effectiveMageBias.magic !== 0;
  const narrativeSync = parseNarrativeWeatherSync(aiTexts, loreCatalog, locInfo.regionId);

  // 1. Compute all 15 macro-regions using sub-region ground truth (active player sub-region for current region, primary capital sub-region otherwise)
  const regions = {};
  for (const region of REGIONS) {
    const isCurrentMacro = region.id === locInfo.regionId;
    const regBias = isCurrentMacro ? effectiveMageBias : null;
    const regSync = narrativeSync && narrativeSync.regionId === region.id ? narrativeSync : null;
    const regPinSet = activePinMap[region.id];
    const allPinSet = activePinMap['__all__'];
    const regChased = new Set();
    if (isCurrentMacro) chasedSet.forEach(n => regChased.add(n));
    if (allPinSet) allPinSet.forEach(n => regChased.add(n));
    if (regPinSet) regPinSet.forEach(n => regChased.add(n));
    const effectiveRegChased = regChased.size ? regChased : null;

    const subRows = computeRegionSubRegions(region.id, {
      seed,
      time: parsed,
      eternalNight,
      disasters,
      loreCatalog,
      chasedSet: effectiveRegChased,
      blacklistSet,
      mutedSet,
      locInfo: isCurrentMacro ? locInfo : null,
      regBias,
      globalNames: []
    });
    const repSub = (isCurrentMacro && subRows.find(s => s.isHere)) || subRows[0] || null;
    const subMeta = repSub && Array.isArray(region.subRegions) ? (region.subRegions.find(x => x.id === repSub.id) || region.subRegions[0]) : null;
    const subDelta = (subMeta && subMeta.axisDelta) || {};
    const combinedBias = {
      temp: (regBias ? (Number(regBias.temp) || 0) : 0) + (Number(subDelta.temp) || 0),
      moist: (regBias ? (Number(regBias.moist) || 0) : 0) + (Number(subDelta.moist) || 0),
      magic: (regBias ? (Number(regBias.magic) || 0) : 0) + (Number(subDelta.magic) || 0)
    };
    const seedScope = repSub ? `${seed}|${repSub.id}` : seed;
    const axes = repSub ? repSub.axes : simulateRegionAxes(seedScope, region, parsed, parsed.totalSlots, { eternalNight, axisBias: combinedBias });
    if (axes.dTemp == null) {
      const prevDayAxes = simulateRegionAxes(seedScope, region, parsed, Math.max(0, parsed.totalSlots - 4), { eternalNight, axisBias: combinedBias });
      axes.dTemp = axes.effectiveTemp - prevDayAxes.effectiveTemp;
      axes.dMoist = axes.effectiveMoist - prevDayAxes.effectiveMoist;
      axes.dMagic = axes.effectiveMagic - prevDayAxes.effectiveMagic;
    }

    const repLoc = subMeta ? buildSubRegionLocInfo(region, subMeta, isCurrentMacro ? locInfo : null) : (isCurrentMacro ? locInfo : null);
    const regCel = getCelestialState(parsed, { isArctic: Boolean((repLoc && repLoc.isArcticSpot) || region.id === 'exile_frozen'), eternalNight });

    let special = repSub ? repSub.special : evaluateRegionSpecial(seed, region, parsed, pickBaseWeather(seedScope, region, parsed, axes, { eternalNight }), axes, regCel, loreCatalog, disasters, effectiveRegChased, blacklistSet, mutedSet, repLoc);
    if (regSync && regSync.specialOverride && (!special || special.kind !== 'disaster')) {
      special = Object.assign({}, regSync.specialOverride, { fromNarrative: true, source: regSync.source });
    }

    let base = repSub ? repSub.base : pickBaseWeather(seedScope, region, parsed, axes, { eternalNight, whiteNight: Boolean(repLoc && repLoc.whiteNightPossible) });
    if (regSync && regSync.baseOverride) {
      base = Object.assign({}, base, regSync.baseOverride);
    } else if (regSync && regSync.specialOverride && special) {
      base = resolvePhenomenonBaseOverride(special, base, parsed, regCel);
    }

    // Keep synced representative sub-region 100% aligned with narrativeSync if any
    if (repSub) {
      repSub.base = base;
      repSub.special = special;
      repSub.moistLabel = resolveDisplayMoistLabel(base, axes);
    }

    const candidates = evaluateRegionCandidates(
      region, parsed, base, axes, regCel, loreCatalog, disasters,
      repLoc,
      effectiveRegChased,
      blacklistSet,
      mutedSet
    );

    const schedule = buildRegionSchedule({
      seedScope,
      region,
      parsed,
      eternalNight,
      axisBias: combinedBias,
      regSync,
      curBase: base,
      curCel: regCel,
      subWhiteNight: Boolean(repLoc && repLoc.whiteNightPossible)
    });

    // Drought warning (dry hot streak without rain)
    const droughtWarn = !eternalNight && (region.id === 'beast_steppe' || region.id === 'augustium' || region.id === 'sahra') &&
      axes.effectiveTemp >= 72 && axes.effectiveMoist <= 22 && dtSafeMonth(parsed.month);

    regions[region.id] = {
      id: region.id,
      name: region.name,
      shortName: region.shortName,
      nx: region.nx,
      ny: region.ny,
      activeSubRegionId: repSub ? repSub.id : '',
      activeSubRegionName: repSub ? repSub.name : '',
      axes,
      tempLabel: TEMP_LABELS[String(axes.tempTier)],
      moistLabel: resolveDisplayMoistLabel(base, axes),
      magicLabel: MAGIC_LABELS[String(axes.magicTier)],
      base,
      narrativeSync: regSync ? { rawText: regSync.rawText, source: regSync.source } : null,
      special,
      candidates,
      hasDisaster: Boolean(special && special.kind === 'disaster'),
      droughtWarn,
      subRegions: subRows,
      todayPeriods: schedule.todayPeriods,
      forecastNext: schedule.forecastNext,
      forecast: schedule.forecast
    };
  }

  // 2. Player's current local scene evaluation (including sanctuary & micro-phenomena)
  const curRegState = regions[locInfo.regionId];
  const localChased = new Set(chasedSet);
  if (activePinMap['__all__']) activePinMap['__all__'].forEach(n => localChased.add(n));
  if (activePinMap[locInfo.regionId]) activePinMap[locInfo.regionId].forEach(n => localChased.add(n));
  const localExcl = curRegState.special ? [curRegState.special.name] : null;
  let localSurprise = evaluateLocalSurprise(seed, locInfo, parsed, curRegState.base, curRegState.axes, cel, loreCatalog, localChased, localExcl, blacklistSet, mutedSet);
  if (localSurprise && curRegState.special && localSurprise.name === curRegState.special.name) {
    localSurprise = null;
  }
  if (localSurprise && !locInfo.sanctuary && !curRegState.hasDisaster) {
    const localOverridden = resolvePhenomenonBaseOverride(localSurprise, curRegState.base, parsed, cel);
    if (localOverridden !== curRegState.base) {
      curRegState.base = localOverridden;
      curRegState.moistLabel = resolveDisplayMoistLabel(curRegState.base, curRegState.axes);
      if (curRegState.forecast && curRegState.forecast[0]) {
        curRegState.forecast[0].dayLabel = curRegState.base.label;
        curRegState.forecast[0].icon = curRegState.base.icon;
      }
      const hereRow = Array.isArray(curRegState.subRegions) && (curRegState.subRegions.find(s => s.isHere) || curRegState.subRegions[0]);
      if (hereRow) {
        hereRow.base = curRegState.base;
        hereRow.moistLabel = curRegState.moistLabel;
      }
    }
  }

  // 2.5 Continent-wide / all-region phenomena (魔力涨潮, 魔力落潮 & widespread global celestial events -> bottom-left vertical stack!)
  const globalPhenomena = [];
  const addGlobalItem = (entry, fallbackName, fallbackIcon, tagLabel) => {
    const nm = (entry && entry.name) || fallbackName;
    if (!nm || globalPhenomena.some(g => g.name === nm)) return;
    globalPhenomena.push({
      name: nm,
      kind: (entry && entry.tier) || 'celestial',
      icon: (entry && entry.iconKey) || fallbackIcon || 'celestial',
      summary: (entry && entry.summary) || '',
      tagLabel: tagLabel || nm,
      entry: entry || null
    });
  };
  if (cel.blueMoon.manaTide && loreCatalog && loreCatalog.byName && loreCatalog.byName['魔力涨潮'] && !loreCatalog.byName['魔力涨潮'].disabled && !mutedSet.has('魔力涨潮')) {
    addGlobalItem(loreCatalog.byName['魔力涨潮'], '魔力涨潮', 'mana', '满月·魔力涨潮');
  } else if (cel.blueMoon.manaEbb && loreCatalog && loreCatalog.byName && loreCatalog.byName['魔力落潮'] && !loreCatalog.byName['魔力落潮'].disabled && !mutedSet.has('魔力落潮')) {
    addGlobalItem(loreCatalog.byName['魔力落潮'], '魔力落潮', 'mana', '新月·魔力落潮');
  }
  const specSpreadCounts = {};
  Object.values(regions).forEach(r => {
    const sp = r && r.special;
    if (!sp || sp.kind === 'disaster' || sp.fromNarrative) return;
    specSpreadCounts[sp.name] = (specSpreadCounts[sp.name] || 0) + 1;
  });
  Object.keys(specSpreadCounts).forEach(spName => {
    const ent = loreCatalog && loreCatalog.byName && loreCatalog.byName[spName];
    const isContinentScope = Boolean(ent && ((Array.isArray(ent.regionIds) && ent.regionIds.length >= 13) || ent.tier === 'mana' || ent.tier === 'celestial'));
    if (isContinentScope && specSpreadCounts[spName] >= 6) {
      addGlobalItem(ent, spName, (ent && ent.iconKey) || 'celestial', `${spName}·全大陆共见`);
      Object.values(regions).forEach(r => {
        if (r && r.special && r.special.name === spName) {
          r.special = Object.assign({}, r.special, { isGlobalBanner: true });
        }
        if (r && Array.isArray(r.subRegions)) {
          r.subRegions.forEach(sr => {
            if (sr && sr.special && sr.special.name === spName) {
              sr.special = Object.assign({}, sr.special, { isGlobalBanner: true });
            }
          });
        }
      });
    }
  });

  const currentSubRegion = (curRegState && Array.isArray(curRegState.subRegions))
    ? (curRegState.subRegions.find(s => s.isHere) || curRegState.subRegions[0] || null)
    : null;

  const hiddenLoreSet = new Set(Array.from(mutedSet));
  if (loreCatalog && loreCatalog.byName) {
    Object.values(loreCatalog.byName).forEach(e => {
      if (e && e.disabled && e.name) hiddenLoreSet.add(e.name);
    });
  }
  const isAstroNameHidden = nm => hiddenLoreSet.has(nm);

  // Determine 3-day upcoming celestial calendar highlights
  const upcomingCelestial = [];
  for (let dOff = 0; dOff <= 3; dOff++) {
    const dt = dOff === 0 ? parsed : addDays(parsed, dOff);
    const c = getCelestialState(dt, { isArctic: locInfo.isArcticSpot, eternalNight });
    const tags = [];
    if (dt.festival) tags.push(dt.festival);
    if (c.blueMoon.manaTide && !isAstroNameHidden('魔力涨潮')) tags.push('满月·魔力涨潮');
    if (c.blueMoon.manaEbb && !isAstroNameHidden('魔力落潮')) tags.push('新月·魔力落潮');
    if (c.silverMoon.bowAndWingsWindow && !c.arcticWhiteNight && !isAstroNameHidden('弓与翼的霜辉')) tags.push('银月弓与翼窗口');
    if (c.meteorStatus && !c.arcticWhiteNight && !isAstroNameHidden('流星雨')) tags.push(c.meteorStatus);
    if (c.cometPeak && !c.arcticWhiteNight && !isAstroNameHidden('天帷大彗')) tags.push('天帷大彗最盛期');
    if (tags.length) {
      upcomingCelestial.push({
        dayOffset: dOff,
        label: dOff === 0 ? '今日' : (dOff === 1 ? '明日' : (dOff === 2 ? '后日' : '大后日')),
        date: `${dt.month}月${dt.day}日`,
        tags
      });
    }
  }

  const environment = buildEnvironmentView(seed, locInfo, parsed, cel, curRegState, currentSubRegion);
  curRegState.environment = environment;

  return {
    version: '1.5.5',
    seed,
    environment,
    forecastNext: environment.forecastNext,
    time: parsed,
    celestial: cel,
    upcomingCelestial,
    hiddenLoreNames: Array.from(hiddenLoreSet),
    location: locInfo,
    disasters,
    eternalNight,
    globalPhenomena,
    ascension,
    isWeatherMage,
    hasMageBias,
    effectiveMageBias,
    chasedNames: Array.from(localChased),
    chasePins: annotatedPins,
    regions,
    currentRegion: curRegState,
    currentSubRegion,
    localSurprise
  };
}

function axisRangeFit(val, min, max) {
  const v = Number(val);
  const lo = Number(min);
  const hi = Number(max);
  if (!isFinite(v)) return { ok: true, score: 100, delta: 0 };
  if (v < lo) {
    const d = Math.round(lo - v);
    return { ok: false, score: Math.max(0, Math.round(100 - d * 2.2)), delta: d };
  }
  if (v > hi) {
    const d = Math.round(v - hi);
    return { ok: false, score: Math.max(0, Math.round(100 - d * 2.2)), delta: -d };
  }
  return { ok: true, score: 100, delta: 0 };
}

function getEntryAxisTarget(entry, reg, cel) {
  const nm = entry ? entry.name : '';
  const cond = entry ? (entry.weatherCondition || '') : '';
  const arid = Boolean(reg && reg.id && /sahra|storm_desert|kemosh/.test(reg.id));

  let tMin = 0; let tMax = 100;
  let wMin = 0; let wMax = 100;
  let mMin = 0; let mMax = 100;

  // Temperature rules derived from matchEntryCondition
  if (nm === '钻石尘') tMax = 18;
  else if (nm === '幻日与日晕') tMax = 24;
  else if (nm === '瞬霜') tMax = 26;
  else if (cond === 'clear_cold') tMax = 30;
  else if (cond === 'snow_or_cold') tMax = 32;
  else if (nm === '夜之眼') tMax = 44;
  else if (nm === '干热风') tMin = 52;
  else if (nm === '沙尘暴') tMin = 38;
  else if (nm === '花瓣雨与落叶暴' || nm === '彩鳞风' || nm === '蒲公英天' || nm === '紫梦晚风') tMin = 40;
  else if (nm === '兽祖的风息') tMin = 36;
  else if (nm === '妖精迷岚') tMin = 34;

  // Moisture rules derived from pickBaseWeather + matchEntryCondition
  if (nm === '圣艾尔摩之火' || cond === 'storm') { wMin = 80; wMax = 100; }
  else if (cond === 'rain' || nm === '大地骤醒' || nm === '史莱姆雨') { wMin = 64; wMax = 100; }
  else if (nm === '冷火雾' || cond === 'mist') { wMin = 55; wMax = 68; }
  else if (nm === '太阳雨') { wMin = 45; wMax = 83; }
  else if (nm === '干热风') { wMin = 0; wMax = 48; }
  else if (nm === '沙尘暴') { wMin = 0; wMax = 42; }
  else if (cond === 'wind') { wMin = 56; wMax = 83; }
  else if (cond === 'clear' || cond === 'clear_cold' || nm === '极光爆发' || nm === '天帷大彗' || nm === '夜之眼' || nm === '流星雨' || nm === '星钟归中' || nm === '映天' || nm === '彩影之夜' || nm === '弓与翼的霜辉' || nm === '星环连闪' || nm === '绿闪' || nm === '云海光环' || nm === '游光' || nm === '纱虹' || nm === '归火石息' || nm === '金丝垂星' || nm === '祝圣恩典日') {
    wMax = arid ? 39 : 53;
    if (tMin < 25 && tMax > 24 && cond !== 'clear_cold' && nm !== '幻日与日晕' && nm !== '夜之眼') tMin = 25;
  }

  // Magic rules derived from mana tide / celestial / lunar gates
  if (nm === '魔力失衡') mMin = 56;
  else if (nm === '银叶潮') mMin = 52;
  else if (nm === '史莱姆雨' || nm === '彩影之夜' || nm === '魔力涨潮') mMin = 68;
  else if (nm === '魔力落潮') mMax = 30;
  else if (entry && (entry.tier === 'celestial' || entry.tier === 'grace' || entry.tier === 'sovereign')) mMin = 35;

  return { tMin, tMax, wMin, wMax, mMin, mMax, cel };
}

/**
 * Compute dynamic 3D radar & probability engineering breakdown for any Codex entry in current snapshot.
 */
function evaluateEntryRadar(entry, snapshot, opts) {
  if (!entry) return null;
  const o = opts || {};
  const snap = snapshot || {};
  const reg = snap.currentRegion || (snap.regions && snap.location && snap.regions[snap.location.regionId]) || null;
  const ax = (reg && reg.axes) || {};
  const dt = snap.time || {};
  const cel = snap.celestial || {};
  const curT = isFinite(Number(ax.effectiveTemp)) ? Math.round(Number(ax.effectiveTemp)) : 50;
  const curW = isFinite(Number(ax.effectiveMoist)) ? Math.round(Number(ax.effectiveMoist)) : 50;
  const curM = isFinite(Number(ax.effectiveMagic)) ? Math.round(Number(ax.effectiveMagic)) : 50;

  const spec = getEntryAxisTarget(entry, reg, cel);
  const tFit = axisRangeFit(curT, spec.tMin, spec.tMax);
  const wFit = axisRangeFit(curW, spec.wMin, spec.wMax);
  const mFit = axisRangeFit(curM, spec.mMin, spec.mMax);
  const syncPct = Math.round((tFit.score + wFit.score + mFit.score) / 3);

  const cands = (reg && Array.isArray(reg.candidates)) ? reg.candidates : [];
  const cand = cands.find(c => c.name === entry.name) || null;
  const isBlocked = Boolean(o.isBlacklisted || (cand && cand.isBlacklisted));
  const isChased = Boolean((cand && cand.isChased) || (Array.isArray(snap.chasedNames) && snap.chasedNames.includes(entry.name))) && !isBlocked;
  const weight = isBlocked ? BLACKLIST_WEIGHT : (isChased ? 4 : 1);
  const totalWeight = cands.reduce((s, c) => s + (c.isBlacklisted ? BLACKLIST_WEIGHT : (c.isChased ? 4 : 1)), 0);
  const probPct = cand ? cand.probPct : 0;

  const regId = reg && reg.id;
  const regionOk = !entry.regionIds || !entry.regionIds.length || (regId ? entry.regionIds.includes(regId) : false);
  const monthOk = !entry.months || !entry.months.length || (dt.month ? entry.months.includes(dt.month) : false);
  const periodOk = !entry.periods || !entry.periods.length || (dt.periodId ? (entry.periods.includes(dt.periodId) || (snap.eternalNight && entry.periods.includes('night'))) : false);
  const skyOk = Boolean(cand) || (regionOk && monthOk && periodOk && tFit.ok && wFit.ok && mFit.ok);

  const P_MAP = { morning: '晨', noon: '午', dusk: '暮', night: '夜' };
  const periodLabel = (entry.periods && entry.periods.length)
    ? entry.periods.map(p => P_MAP[p] || p).join('/')
    : '全时段';
  const regionNames = (entry.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
  const regionText = regionNames.length >= 13 ? '全大陆广域' : (regionNames.slice(0, 4).join('、') + (regionNames.length > 4 ? ' 等' : '') || '当前海域/荒野');

  const tips = [];
  if (!regionOk) tips.push(`地理门槛：当前位于「${(reg && reg.shortName) || '未知大区'}」，前往 ${regionText} 可进入该大区抽取池。`);
  if (!monthOk && entry.months && entry.months.length) tips.push(`时令门槛：需等待至 ${entry.months.join('/')} 月（当前 ${dt.month || '?'} 月）。`);
  if (!periodOk) tips.push(`时段门槛：仅在「${periodLabel}」显现，随剧情推进或等候对应时段即可。`);
  if (!tFit.ok) tips.push(`寒暑维度：当前 ${curT}，目标区间 ${spec.tMin}–${spec.tMax}（需${tFit.delta > 0 ? '升温 +' + tFit.delta : '降温 ' + tFit.delta}，可在大地图「✦ 术法调律」微调）。`);
  if (!wFit.ok) tips.push(`水汽维度：当前 ${curW}，目标区间 ${spec.wMin}–${spec.wMax}（需${wFit.delta > 0 ? '增湿 +' + wFit.delta : '降湿 ' + wFit.delta} 以切换对应晴/雨/雾基础天色）。`);
  if (!mFit.ok) tips.push(`魔力维度：当前 ${curM}，目标区间 ${spec.mMin}–${spec.mMax}（可借满月潮汐 15–16 日或「✦ 术法调律」抬高魔力）。`);
  if ((entry.tier === 'micro' || entry.tier === 'grace' || entry.tier === 'sovereign') && snap.location && (!snap.location.isOutdoor || snap.location.sanctuary)) {
    tips.push('微观/特殊场景：当前处于室内或结界庇护区，走入对应户外场景才会参与局部判定。');
  }
  if (isBlocked) {
    tips.push('当前已启用「降低权重」(权重 0.04)，在上方点击「已降权(4%)」即可还原 100% 正常权重。');
  } else if (!isChased) {
    tips.push('提升比重：在图鉴顶部点击「提高权重」，或正文主动提及，抽选权重立刻提升至 4 倍！');
  }
  if (!tips.length) {
    tips.push(`三维数值与天穹环境全契合！目前在 ${Math.max(1, cands.length)} 个并发候选中占权重 ${weight}（总权 ${totalWeight.toFixed(1).replace(/\.0$/, '')}），可随时静待显现。`);
  }

  const fmtBand = (lo, hi) => (lo === 0 && hi === 100) ? '全阈' : `${lo}–${hi}`;
  return {
    regionName: (reg && reg.shortName) || '阿斯塔利亚',
    baseLabel: (reg && reg.base && reg.base.label) || '未知',
    probPct,
    syncPct,
    weight,
    totalWeight: Number(totalWeight.toFixed(2)),
    poolCount: cands.length,
    isBlocked,
    isChased,
    inCandidatePool: Boolean(cand),
    axes: {
      temp: { label: '寒暑', current: curT, min: spec.tMin, max: spec.tMax, targetText: fmtBand(spec.tMin, spec.tMax), ok: tFit.ok, score: tFit.score, delta: tFit.delta },
      moist: { label: '水汽', current: curW, min: spec.wMin, max: spec.wMax, targetText: fmtBand(spec.wMin, spec.wMax), ok: wFit.ok, score: wFit.score, delta: wFit.delta },
      magic: { label: '魔力', current: curM, min: spec.mMin, max: spec.mMax, targetText: fmtBand(spec.mMin, spec.mMax), ok: mFit.ok, score: mFit.score, delta: mFit.delta }
    },
    gates: [
      { label: '大区', ok: regionOk },
      { label: '时令', ok: monthOk },
      { label: '时段', ok: periodOk },
      { label: '天象门控', ok: skyOk }
    ],
    tips
  };
}

function dtSafeMonth(m) {
  return m >= 4 && m <= 9;
}

// ---- creatures.js ----
const CREATURE_TITLE = /^(?:\[[^\]]+\]\s*)*?(?:\[(魔物)\]|\[DLC\]\[扩展\]\[(魔兽拓展(?:II|III)?|神兽拓展IV|亚龙拓展V|元素拓展VI|死灵拓展VII|异种拓展VIII)\])/;
const EVENT_TITLE = /^(?:\[[^\]]+\])*\[DLC\]\[事件\]\[(潮陆裂天)\]\[<(神兽拓展IV)\](本体)$/;
const CREATURE_IDENTITY_FIELDS = ['真名', '名称', '生物分类', '生命层级'];
const CREATURE_IMAGE_FIELDS = ['图鉴配图', '配图', '插图', '图片'];
const CREATURE_BASE_FRAGMENT_KEYS = ['appearance', 'size', 'habitat'];
const CREATURE_FRAGMENT_FIELDS = [
  ['definition', '核心定义'], ['nature', '生命本质'], ['appearance', '外形'], ['size', '体型'], ['habitat', '栖息地'],
  ['ecology', '生态与习性'], ['taming', '驯养与用途', '互动与用途']
];
const CREATURE_FRAGMENT_GROUPS = [
  ['ability', '能力'], ['drop', '材料价值', '材料与信物']
];
const DOSSIER_FIELDS = new Set([
  ...CREATURE_IDENTITY_FIELDS, ...CREATURE_IMAGE_FIELDS,
  ...[...CREATURE_FRAGMENT_FIELDS, ...CREATURE_FRAGMENT_GROUPS].flatMap(([, ...labels]) => labels),
  '稀有度', '别名', '别称', '俗称', '又名'
]);
const LEVELS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
const HABITAT_LANDMARKS = {
  storm_desert: ['风蚀荒原'],
  kemosh: ['灼脊火山带']
};

function placeNames(place) {
  return [...new Set([place.name, place.shortName, ...place.keywords].filter(Boolean))];
}

// A macro name reused as a sub-region lookup hint does not indicate a sub-region habitat.
const PLACES = REGIONS.map(region => {
  const macroNames = new Set([region.name, region.shortName, ...region.adminRegions]);
  return {
    id: region.id,
    names: [...placeNames(region), ...(HABITAT_LANDMARKS[region.id] || [])],
    subRegions: region.subRegions.map(sub => ({
      id: sub.id,
      names: placeNames(sub).filter(name => !macroNames.has(name))
    }))
  };
});

function unquote(value) {
  return value.trim().replace(/^(["'])((?:.|\n)*)\1$/, '$2');
}

// Read the dossier's field level, leaving nested abilities and lists in their parent fields.
function parseFields(body) {
  const lines = body.replace(/^```(?:ya?ml)?[ \t]*\r?\n|\r?\n```$/gi, '').split(/\r?\n/)
    .filter(line => !/^(?:---|\.\.\.)\s*$/.test(line));
  const first = lines.findIndex(line => line.trim() && !line.trimStart().startsWith('#'));
  const heading = /^([^\s:：][^:：]*)[:：]\s*$/.exec(lines[first] || '');
  const headingName = heading ? unquote(heading[1]) : '';
  const childIndent = headingName && !DOSSIER_FIELDS.has(headingName)
    && lines.slice(first + 1).find(line => line.trim() && !line.trimStart().startsWith('#'))?.match(/^[ \t]+/)?.[0];
  const fields = {};
  const indent = childIndent || '';
  let key;
  for (const line of lines.slice(first + (childIndent ? 1 : 0))) {
    if (!line.startsWith(indent)) continue;
    const stripped = line.slice(indent.length);
    if (stripped.trimStart().startsWith('#')) continue;
    const field = /^([^\s:：][^:：]*?)\s*[:：]\s*(.*)$/.exec(stripped);
    if (field && !field[1].startsWith('- ')) {
      key = unquote(field[1]);
      if (Object.hasOwn(Object.prototype, key)) {
        key = undefined;
        continue;
      }
      fields[key] = /^[|>][+-]?$/.test(field[2]) ? '' : unquote(field[2]);
    } else if (key && stripped.trim()) {
      fields[key] += `\n${stripped.trimEnd()}`;
    }
  }
  for (const field of Object.keys(fields)) fields[field] = fields[field].replace(/^\n/, '').trimEnd();
  return { name: childIndent ? headingName : '', fields };
}

function parseCreatureFragments(fields) {
  const readText = labels => labels.map(label => fields[label]?.trim()).filter(Boolean).join('\n');
  return [
    ...CREATURE_FRAGMENT_FIELDS.flatMap(([key, label, ...aliases]) => {
      const text = readText([label, ...aliases]);
      return text ? [{ key, label, group: 'field', name: '', text }] : [];
    }),
    ...CREATURE_FRAGMENT_GROUPS.flatMap(([group, label, ...aliases]) =>
      readText([label, ...aliases]).split(/\r?\n/)
        .map(line => line.trim().replace(/^(?:[-*•]|\d+[.)、])\s+/, ''))
        .filter(Boolean)
        .map((line, index) => {
          const item = /^([^:：]+?)\s*[:：]\s*(.*)$/.exec(line);
          const name = item ? unquote(item[1]) : '';
          const text = item ? unquote(item[2]) : unquote(line);
          return { key: `${group}_${index}`, label, group, name, text };
        }))
  ];
}

function parseLevels(text) {
  const [ordinary, ...exceptions] = text.split(/[；;]/);
  const levels = value => Array.from(
    value.matchAll(/(?:第\s*)?([一二三四五六1-6１-６])(?:\s*层级|(?=\s*[至到~～—-]))/g),
    match => LEVELS[match[1]] ?? Number(match[1].normalize('NFKC'))
  );
  const usual = levels(ordinary);
  if (!usual.length) return { min: null, max: null, exceptionalMax: null, text };
  const max = Math.max(...usual);
  return { min: Math.min(...usual), max, exceptionalMax: Math.max(max, ...levels(exceptions.join('；'))), text };
}

function inferGeography(habitat) {
  const regionIds = [];
  const subRegionIds = [];
  for (const region of PLACES) {
    const subs = region.subRegions.filter(sub => sub.names.some(name => habitat.includes(name)));
    if (subs.length || region.names.some(name => habitat.includes(name))) regionIds.push(region.id);
    subRegionIds.push(...subs.map(sub => sub.id));
  }
  return { regionIds, subRegionIds };
}

const SIZE_ORDER = ['tiny', 'medium', 'large', 'colossal'];
const SIZE_LABELS = { tiny: '微小型', medium: '中小型', large: '大型', colossal: '超巨型' };
// The demo defines these by typical occupied space even when the record crosses a threshold.
const SIZE_EXAMPLES = { 霜鳍企鹅: 'medium', 晨辉光灵: 'medium', 熔岩地龙: 'large' };
const LENGTH = /(\d+(?:\.\d+)?)\s*(厘米|公分|米|cm|m)?\s*(?:[-~～—–至到]\s*(\d+(?:\.\d+)?)\s*)?(厘米|公分|米|cm|m)?/gi;

function parseSizeClass(name, text = '') {
  if (Object.hasOwn(SIZE_EXAMPLES, name)) return SIZE_EXAMPLES[name];
  const ordinary = text.normalize('NFKC').split(/[;；。]/, 1)[0];
  const lengths = ordinary.split(/[，,、]/).flatMap(part => {
    if (/影响范围|领域|覆盖|悬浮高度|离地|体重|重量|群体首领|老年个体|稀有个体|外围风场/.test(part)) return [];
    return Array.from(part.matchAll(LENGTH), ([, start, firstUnit, end, lastUnit]) => {
      const unit = firstUnit || lastUnit;
      if (!unit) return 0;
      const metres = (value, suffix) => Number(value) / (/^(厘米|公分|cm)$/i.test(suffix) ? 100 : 1);
      const first = metres(start, unit);
      return end ? (first + metres(end, lastUnit || unit)) / 2 : first;
    });
  });
  const typical = Math.max(0, ...lengths);
  if (typical >= 12 || /压垮山谷|活着的山脉|大如移动岛/.test(ordinary)) return 'colossal';
  if (typical >= 3.5) return 'large';
  if (typical >= 1.2) return 'medium';
  return typical > 0 ? 'tiny' : 'medium';
}

const RARITY_BASE = { 常见: 1, 少见: 0.45, 稀有: 0.16, 传说: 0.05 };

function classifyCreature(classification, sourceGroup, definition) {
  const [kind, subtype = ''] = classification.split(/\s*[-－—]\s*/);
  if (kind === '自然魔物') {
    if (subtype.startsWith('亚龙类')) return '亚龙';
    if (subtype.startsWith('传说级')) return '传说级';
    return '自然';
  }
  const known = { 元素生物: '元素', 不死生物: '不死', 异种魔物: '异种' };
  if (Object.hasOwn(known, kind)) return known[kind];
  if (/普通动物|家养|野兽|生态/.test(kind)) return '自然';
  if (kind) return kind;
  const expansionKind = /^(元素|死灵|异种|亚龙|神兽)拓展/.exec(sourceGroup)?.[1];
  if (expansionKind) return ({ 死灵: '不死', 神兽: '传说级' })[expansionKind] || expansionKind;
  const inferredKind = /元素生物|不死生物|异种魔物/.exec(definition)?.[0];
  return known[inferredKind] || '自然';
}

const ALIAS_SEPARATOR = /[、，,；;／/|\n]+/;
const APPEARANCE_CUE = /身|体|翼|翅|羽|鳞|毛|皮|尾|角|眼|瞳|牙|喙|爪|肢|壳|甲|蹄|须|颈|背|胸|骨|轮廓|质地|透明|光球|光晕|球形|雾团|火团|晶核|颜色/;
const NONVISUAL_CUE = /别称|别名|又名|俗称|栖息|分布|觅食|捕食|为食|狩猎|闻名|传说|用于|能够|具有.{0,8}能力|擅长|影响|干扰|性格|温顺|危险|领地|寿命|层级/;

function buildSilhouette(fields, raw, names) {
  // Literal trigger keys also include alternate names in exported books.
  const aliases = [raw.aliases, raw.key, raw.keysecondary, fields['别名'], fields['别称'], fields['俗称'], fields['又名']];
  const hidden = [...new Set([...names, ...aliases.flatMap(value => Array.isArray(value) ? value : [value])
    .flatMap(value => typeof value === 'string' ? value.split(ALIAS_SEPARATOR) : [])]
    .map(value => unquote(value.trim().replace(/^[\[【「『“、\s-]+|[\]】」』”\s]+$/g, '')).normalize('NFKC'))
    .filter(Boolean))].sort((a, b) => b.length - a.length);
  const stripNames = text => {
    for (const alias of hidden) text = text.replace(new RegExp(alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), '');
    return text;
  };
  const parts = (value, definition) => stripNames((value || '').normalize('NFKC'))
    .split(/[。！？；;，,\n]+/).map(clause => clause.trim().replace(/^\s*(?:[-*]\s+|["“「『])|["”」』]+$/g, ''))
    .filter(clause => clause && !NONVISUAL_CUE.test(clause) && (!definition || APPEARANCE_CUE.test(clause)));
  const appearance = parts(fields['外形'], false);
  const definition = parts(fields['核心定义'], true);
  const clauses = [...new Set([...appearance, ...definition])];
  const glyphs = text => Array.from(text);
  let silhouette = '';
  for (const clause of clauses) {
    const next = silhouette ? `${silhouette}，${clause}` : clause;
    if (glyphs(next).length > 35 && glyphs(silhouette).length >= 20) break;
    silhouette = next;
    if (glyphs(silhouette).length >= 20) break;
  }
  if (glyphs(silhouette).length < 20) {
    const distant = silhouette ? '远看轮廓朦胧' : '远处只隐约显出一团朦胧的轮廓，细部仍难以辨清';
    silhouette = silhouette ? `${silhouette}，${distant}` : distant;
    if (glyphs(silhouette).length < 20) silhouette += '，细部仍难以辨清';
  }
  return glyphs(stripNames(silhouette)).slice(0, 35).join('').replace(/[，、：\s]+$/, '');
}

function inferRarity(group, classification, habitat, level) {
  if (group === '神兽拓展IV' || level.min >= 5 || /传说级/.test(classification)) return '传说';
  if (/稀有|罕见|稀少/.test(classification) || /^(?:极为罕见|极为稀少|罕见|仅见于|仅存于)/.test(habitat)) return '稀有';
  if (/遍布|广布|广泛分布|各地常见/.test(habitat)) return '常见';
  if (level.max >= 4) return '稀有';
  return level.max >= 3 ? '少见' : '常见';
}

const SEASON_NAMES = ['春', '夏', '秋', '冬'];
const PERIOD_LABELS = { morning: '清晨', noon: '白天', dusk: '黄昏', night: '夜间' };
const WATER_TAGS = ['coast', 'ocean', 'coast_east', 'river', 'lake', 'wetland', 'swamp', 'oasis', 'hotspring', 'water', 'maritime'];
const WATER_LOCATION = /黑滩|海岸|海边|海港|港口|海峡|远洋|大洋|海面|甲板|海船|船上|海底|海湾|外海|礁|湖|湿地|沼泽|深潭|河道|河床|暗河|温泉|热泉/;
// Some habitat landmarks are below the resolution of the weather map.
const SITE_LANDMARKS = { sahra: ['古代星宫'] };
// Section 3 also treats the butterfly's low-angle light as a clear-weather cue.
const CLEAR_TWILIGHT_SPECIES = new Set(['霞翼蝶']);
const MACRO_NAMES = new Set(REGIONS.flatMap(region => [region.name, region.shortName, ...region.adminRegions]));
const GENERIC_LOOKUP_HINTS = /^(?:商船|破冰船|魔导客船|魔导战船|北境内海船|圣都|赤金沙海|苍白海|龙脊山脉|神迹群山)$/;
const HABITAT_SUBREGIONS = new Map(REGIONS.map(region => [region.id, region.subRegions.map(sub => ({
  id: sub.id,
  names: placeNames(sub).filter(name => !MACRO_NAMES.has(name) && !GENERIC_LOOKUP_HINTS.test(name))
}))]));

function findSiteLandmarks(text, regionId) {
  const matches = [];
  const places = HABITAT_SUBREGIONS.get(regionId) || [];
  for (const { id, names } of [...places, { id: null, names: SITE_LANDMARKS[regionId] || [] }]) {
    for (const name of names) {
      for (let start = text.indexOf(name); start !== -1; start = text.indexOf(name, start + name.length)) {
        matches.push({ id, name, start, end: start + name.length });
      }
    }
  }
  return matches.filter(hit => !matches.some(other => other.id !== hit.id && (
    // In 驰原省铁炉堡 the province qualifies the more specific landmark.
    (hit.name.endsWith('省') && other.start === hit.end)
    || (other.start <= hit.start && other.end >= hit.end && other.name.length > hit.name.length)
  )));
}

const ECOLOGY_TERRAIN_PATTERNS = {
  forest: /森林|树林|林地|密林|树海|果林|花海|花园|果园|林隙|针叶林|暮林|山林/,
  mountain: /山脉|山地|山道|山路|山坡|山谷|高山|山脚|山麓|高脊|峰|峭壁|风口|岩岭|峡谷|岩柱/,
  coast: /海岸|海边|海港|港口|海峡|远洋|大洋|海面|海湾|外海|沿海|礁|岛|航线/,
  desert: /沙漠|沙海|荒漠|戈壁|沙地|流沙|旱坡|绿洲|匿泉/,
  swamp: /沼泽|湿地|深沼|泥地|菌洼/,
  forge: /铁炉堡|熔铁|锻造|熔炉|矿场|矿区|采石场|矿坑|矿道|矿洞|晶窟|工坊/,
  battlefield: /古战场|战场|战痕|埋骨/,
  church: /教堂|修道院|圣殿|神殿|圣域/,
  road: /官道|军道|商道|驿道|驿站|道路|山路/,
  citySquare: /城区|城内|市区|城镇|广场|集市|学院|王城|王庭|宫殿|古城屋檐/,
  hotspring: /温泉|热泉|地热|暖泉|泉眼|热池/,
  plain: /平原|台地|旷野/,
  grassland: /草原|草地|草甸|草场|牧场|牧区|草坡|草带/,
  farmland: /农田|麦田|田野|农垦|耕地/,
  snowfield: /雪原|冰原|雪地|冻土|冰川|冰脊|积雪/,
  river: /河谷|河道|河床|河滩|河流|暗河/,
  lake: /湖|深潭/,
  ocean: /深海|远洋|远海|大洋|外海深层/,
  oasis: /绿洲|匿泉/,
  volcano: /火山|熔岩|岩浆/,
  ruin: /遗迹|废墟|旧庭|残垣|遗址/,
  cliff: /悬崖|峭壁|高崖/,
  cloudsea: /云海|云层|云巅/,
  mineral: /矿脉|矿道|矿坑|矿洞|矿区|矿场|采石场|晶窟/
};
const WEATHER_AFFINITY_PATTERNS = {
  thunder: /雷暴|雷雨|落雷|闪电|雷云|天雷/,
  storm: /风暴(?!雪)|暴风(?!雨|雪)|台风|飓风/,
  snowstorm: /暴风雪|暴雪/,
  mist: /浓雾|大雾|雾气|雾区|雾带|海雾|云雾|菌雾|薄雾|晨雾/,
  rain: /(?<!雷|风)雨后|雨天|阴雨|降雨|暴雨|雨中/,
  clear: /晴朗|晴天|晴空|晴日|无云/,
  wind: /大风(?!暴)|强风|烈风|海风|高空(?:急流|气流)|顺风/,
  tide: /满月|月相|涨落潮|涨潮|魔力潮汐|潮汐/
};
const PERIOD_AFFINITY_PATTERNS = {
  morning: /清晨|黎明|破晓|日出|早晨/,
  noon: /白天|白昼|正午|白日/,
  dusk: /黄昏|傍晚|日落|暮色/,
  night: /夜晚|夜间|夜行|月夜|夜空|深夜/
};
const LOCALITY_INDOOR = /室内|屋内|房间|酒馆|旅馆|大殿|书房|地窖|密室|石屋|木屋|工坊内|地下城|矿坑深处/;
const LOCALITY_ALLEY = /小巷|窄巷|巷道|街巷/;
const LOCALITY_CHURCH = /教堂|圣殿|神殿|修道院/;
const LOCALITY_CITY = /城区|城内|市区|城镇|广场|集市|学院/;

const AFFINITY_ACTION = /偏好|喜[欢爱食在随乘]|喜借|活跃|最频繁|出没|活动|觅食|捕食|追逐|栖息|迁徙|迁移|迁游|移动|飞舞|漂浮|滑翔|集群|成群|浮现|游猎|巡游|进食|吞饮|才能|后(?:残留|凝聚)|随[^。；]{0,16}(?:移|游)|雷云团内部|巢穴周围常年/;
const AFFINITY_CONTRARY = /不喜欢|不受|无视|并非|不分|休眠|冬眠|蛰伏|低活性|避暑|畏惧|畏光|讨厌|伪装|躲避|驱散|警惕|拖入|卷起|收集到|投射|现身时必然|自身就是/;

function inferAffinities(habitat, definition, habits, schedule) {
  const clauses = `${definition}。${habits}`.split(/[。；，、\n]/)
    .filter(clause => AFFINITY_ACTION.test(clause) && !AFFINITY_CONTRARY.test(clause));
  const habitatWeather = { thunder: /雷暴云|积雨雷云/, mist: WEATHER_AFFINITY_PATTERNS.mist, snowstorm: /暴雪云层/ };
  const weather = Object.entries(WEATHER_AFFINITY_PATTERNS).filter(([kind, pattern]) =>
    habitatWeather[kind]?.test(habitat) || clauses.some(clause => pattern.test(clause))).map(([kind]) => kind);
  const periods = Object.entries(PERIOD_AFFINITY_PATTERNS).filter(([period, pattern]) =>
    (period === 'night' && schedule === 'night') || (period === 'noon' && schedule === 'day')
    || clauses.some(clause => pattern.test(clause))).map(([period]) => period);
  return { weather, periods };
}

function refinePreferences(preferences, lifeLevel, sizeClass, identity, habits, predator, manaDependent) {
  const max = lifeLevel.max ?? 2;
  const mid = ((lifeLevel.min ?? max) + max) / 2;
  const bulk = { tiny: -1, medium: 0, large: 1, colossal: 2 }[sizeClass];
  const gentle = /温顺|温和|草食|食草|采蜜|吸食花蜜/.test(`${identity}。${habits}`);
  const mineral = /矿脉|矿苔|矿盐|矿物|岩缝渗出|导电矿|矿晶|矿渣/.test(`${identity}。${habits}`);
  const safetyShift = (2 - mid) * 4 - bulk * 3 + (gentle ? 5 : 0) - (predator ? 5 : 0);
  const manaShift = (mid - 2) * 4 + (manaDependent ? 5 : 0) + (mineral ? 4 : 0);
  const intensityShift = (mid - 2) * 3 + bulk * 4 + (predator ? 3 : 0) + (mineral ? 5 : 0) - (gentle ? 4 : 0);
  const shifts = { safety: safetyShift, mana: manaShift, intensity: intensityShift };
  const spread = max - mid;
  return Object.fromEntries(Object.entries(preferences).map(([axis, [min, max]]) => [axis, [
    clampCreatureAxis(Math.round(min + shifts[axis] - spread * 2)),
    clampCreatureAxis(Math.round(max + shifts[axis] + spread * 2))
  ]]));
}

function inferEcology(fields, category, lifeLevel, sizeClass) {
  const habitat = fields['栖息地'] || '';
  const classification = fields['生物分类'] || '';
  const definition = fields['核心定义'] || '';
  const habits = [fields['生态与习性'], fields['作息'], fields['活动规律'], definition]
    .filter(Boolean).join('。').split(/[\n。；]/)
    .filter(clause => !/并非|不分昼夜|昼夜皆|不受昼夜|昼夜均|非夜行|非昼行/.test(clause)).join('。');
  const nocturnal = /昼伏夜出|夜出昼伏|夜行(?:性|[，、。\s]|都市|掠食|动物|魔物|猎手|$)/.test(habits);
  const diurnal = /昼出夜伏|夜伏昼出|昼行(?:性|[，、。\s]|动物|魔物|猎手|$)/.test(habits);
  const dormantSeasons = SEASON_NAMES.filter(season => new RegExp(
    `${season}(?:季|日|天|末|初)?[^。；，、]{0,12}(?<!不|未|无需)(?:休眠|冬眠|蛰伏)`
  ).test(habits));
  const identity = `${classification}。${definition}`;
  const coldHabitat = /永冻冰原|极寒|冰川|冰窟|冻土|冰湖|高寒|暴雪云层/.test(habitat);
  const warmHabitat = /火山|地热|温泉|热泉|熔炉|热脉/.test(habitat);
  const extremeCold = /纯冰元素|冰核|极寒.{0,12}(?:凝成|形成|魔兽)|寒地(?:魔兽|巨熊|猛禽)/.test(identity) || (coldHabitat && !warmHabitat);
  const extremeHeat = /熔岩|岩浆|地火|高温火元素|纯火元素/.test(identity)
    && /火山|熔岩|热脉|熔炉/.test(habitat) && !/余火|游离火元素/.test(identity);
  const dryHabitat = /沙漠|沙海|荒漠|戈壁|极旱|沙丘/.test(habitat);
  const amphibious = /海空|云海/.test(identity);
  const deepWater = !amphibious && /深海|深水|远洋/.test(identity) && /深海|深水|海底|外海深层|远海深层|远洋|暗流沟/.test(habitat);
  const marine = deepWater || /海马|海牛|乌贼|水母|海豚|跃豚|海龙|鱼型|巨鳗|巨蚌/.test(identity);
  const aquatic = marine || /水栖/.test(identity);
  const magical = ['元素', '不死', '异种', '传说级'].includes(category) || /星界|星辰|暗影/.test(`${identity}。${habits}`);
  const manaDependent = ['元素', '不死'].includes(category) || /吸收|汲取|依赖|以[^。；]{0,10}魔力为食/.test(identity) && /魔力|元素/.test(identity);
  const tier = lifeLevel.max ?? 2;
  const predator = /掠食|捕食|伏击|猎手|猎食/.test(identity) || /以[^。；]{0,12}(?:魔兽|兽类|旅人|动物)为食/.test(habits);
  const safety = tier >= 5 || ['传说级', '不死', '异种'].includes(category) ? [0, 50]
    : category === '亚龙' || predator || tier >= 3 ? [15, 70] : [45, 100];
  const mana = magical ? [45, 100] : category === '亚龙' ? [30, 80] : [10, 60];
  const intensity = extremeCold || extremeHeat || /风暴|雷暴/.test(identity) ? [45, 100]
    : category === '自然' && tier <= 2 && !predator ? [5, 50] : [20, 80];
  const habitatTerrain = Object.entries(ECOLOGY_TERRAIN_PATTERNS)
    .filter(([, pattern]) => pattern.test(habitat)).map(([terrain]) => terrain);
  const schedule = nocturnal === diurnal ? '' : nocturnal ? 'night' : 'day';
  const affinities = inferAffinities(habitat, definition, habits, schedule);
  return {
    schedule, dormantSeasons, extremeCold, extremeHeat, dryHabitat, deepWater, marine, aquatic, manaDependent,
    habitatTerrain, affinities,
    preferences: refinePreferences({ safety, mana, intensity }, lifeLevel, sizeClass, identity, habits, predator, manaDependent),
    activePeriods: Object.entries({ morning: /清晨|黎明|破晓|日出/, dusk: /黄昏|傍晚|日落/ })
      .filter(([, pattern]) => habits.split('。').some(clause => pattern.test(clause) && /活跃|出没|活动|猎|觅食|聚集|飞舞/.test(clause)))
      .map(([period]) => period)
  };
}

/** Parse a runtime array, ID map, or exported book. Disabled records remain available to the codex. */
function parseCreatureEntries(entries) {
  const source = entries?.entries && typeof entries.entries !== 'function' ? entries.entries : entries;
  const list = Array.isArray(source) ? source : Object.values(source || {});
  const creatures = new Map();
  for (const raw of list) {
    if (!raw) continue;
    const titles = [raw.comment, raw.name].map(value => String(value || '').trim()).filter(Boolean);
    const title = titles.map(value => CREATURE_TITLE.exec(value)).find(Boolean);
    const event = titles.map(value => EVENT_TITLE.exec(value)).find(Boolean);
    if (!event && !title) continue;
    const body = stripWorkshopMeta(raw.content);
    const disabled = Boolean(event) || raw.disable === true || raw.enabled === false;

    // The event wrapper is itself a codex record. Its script is preserved as inert text.
    const parsed = event ? null : parseFields(body);
    const fields = parsed?.fields || {};
    const rawImg = (CREATURE_IMAGE_FIELDS.map(key => fields[key]).find(Boolean) || '').replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    const imageUrl = /^https?:\/\/[^\s"'<>]+$/i.test(rawImg) ? rawImg : '';
    const bareTitles = titles.map(value => value.replace(/^(?:\[[^\]]+\]\s*)+/, '').trim()).filter(Boolean);
    const taggedName = title?.input.replace(/^(?:\[[^\]]+\]\s*)+/, '').trim();
    const name = event ? `${event[1]}·${event[3]}` : fields['真名'] || parsed.name || fields['名称'] || taggedName || bareTitles[0];
    if (!name) continue;
    const sourceGroup = event ? event[2] : title[2] || title[1];
    const previous = creatures.get(name);
    if (previous && (!previous.disabled || disabled)) continue;
    const classification = fields['生物分类'] || '';
    const category = event ? '事件总纲' : classifyCreature(classification, sourceGroup, fields['核心定义'] || '');
    const habitat = fields['栖息地'] || '';
    const lifeLevel = parseLevels(fields['生命层级'] || '');
    const lifeLevels = lifeLevel.min === null ? [] : Array.from(
      { length: lifeLevel.max - lifeLevel.min + 1 }, (_, index) => lifeLevel.min + index
    );
    const definition = fields['核心定义'] || fields['外形'] || (event ? '潮陆裂天事件条目'
      : classification || (!CREATURE_IMAGE_FIELDS.some(key => Object.hasOwn(fields, key)) ? body : ''));
    const sentence = definition.split(/[。！？；\r\n]/, 1)[0];
    const summary = sentence.length > 64 ? `${sentence.slice(0, 63)}…` : sentence;
    const rarity = fields['稀有度'];
    const rarityLabel = Object.hasOwn(RARITY_BASE, rarity) ? rarity : inferRarity(sourceGroup, classification, habitat, lifeLevel);
    const sizeClass = parseSizeClass(name, fields['体型']);
    creatures.set(name, {
      name,
      codexId: `creature:${name}`,
      category,
      sourceGroup,
      fields,
      fragments: parseCreatureFragments(fields),
      tier: lifeLevel.max,
      body,
      summary,
      imageUrl,
      silhouette: event ? '' : buildSilhouette(fields, raw, [name, parsed.name || '', ...bareTitles]),
      subdomain: 'monster',
      disabled,
      classification,
      sourceWorld: raw.world || raw._world || '',
      lifeLevel,
      lifeLevels,
      habitat,
      ecology: fields['生态与习性'] || '',
      geography: inferGeography(habitat),
      habitatLandmarks: REGIONS.flatMap(region => findSiteLandmarks(habitat, region.id)
        .map(({ id, name }) => ({ regionId: region.id, subRegionId: id, name }))),
      sizeClass,
      rarityLabel,
      rarityBase: RARITY_BASE[rarityLabel],
      ecologicalProfile: inferEcology(fields, category, lifeLevel, sizeClass)
    });
  }
  return [...creatures.values()];
}

const REGION_SAFETY = {
  exile_frozen: 22, nosgard: 67, frost_ridge: 55, augustium: 80, bernes_fog: 68,
  vania_peaks: 58, beast_steppe: 57, storm_desert: 34, dragon_spine: 47, kemosh: 25,
  elven_court: 78, endless_trees: 43, wailing_swamp: 27, sahra: 51, solentis: 74
};
const LOCAL_SAFETY = { city: 10, church: 8, road: 5, battlefield: -14, exile: -14, swamp: -10 };
const WEATHER_SEVERITY = { clear: 5, partly: 10, cloudy: 18, mist: 27, rain_light: 32, wind: 42, rain: 52, snow: 60, storm: 88 };
const NARROW_TAGS = ['city', 'church', 'indoor', 'alley', 'academy'];
const OPEN_TAGS = ['mountain', 'coast', 'ocean', 'plain', 'exile', 'battlefield', 'swamp', 'desert', 'volcano', 'grassland', 'steppe', 'snowfield', 'high_altitude', 'cliff', 'cloudsea', 'river', 'wetland', 'island'];
const clampCreatureAxis = value => Math.max(0, Math.min(100, value));

function readCreatureSite(context) {
  const { location, currentRegion, currentSubRegion } = context;
  const regionId = context.regionId || context.region?.id || location?.regionId || currentRegion?.id;
  const region = REGION_BY_ID[regionId];
  const subId = context.subRegionId || location?.subRegionId || currentSubRegion?.id || currentRegion?.activeSubRegionId;
  const sub = SUBREGION_BY_ID[subId];
  const localSub = sub?.regionId === regionId ? sub : null;
  const raw = location?.raw || '';
  // The engine uses the first subregion as a weather representative for macro-only locations.
  const subPlace = localSub && PLACES.find(place => place.id === regionId)?.subRegions.find(place => place.id === localSub.id);
  const explicitSub = context.subRegionId || !location || localSub && (
    localSub !== region.subRegions[0] || subPlace?.names.some(name => raw.includes(name))
  );
  const selectedSub = explicitSub ? localSub : null;
  const tags = new Set([
    ...(selectedSub?.tags || []), ...(context.tags || []), ...(location?.tags || []),
    ...Object.entries(location?.microTags || {}).filter(([, enabled]) => enabled).map(([tag]) => tag)
      .filter(tag => !raw || ['indoor', 'alley', 'river', 'lake', 'water'].includes(tag))
  ]);
  if (tags.has('citySquare') || LOCALITY_CITY.test(raw)) tags.add('city');
  if (location?.isOutdoor === false || LOCALITY_INDOOR.test(raw)) tags.add('indoor');
  if (LOCALITY_ALLEY.test(raw)) tags.add('alley');
  if (LOCALITY_CHURCH.test(raw)) tags.add('church');
  if (/官道|驿道|商道/.test(raw)) tags.add('road');
  if (/古战场|战痕|埋骨/.test(raw)) tags.add('battlefield');
  if (/沼泽|湿地/.test(raw)) tags.add('swamp');
  return { regionId, region, localSub, selectedSub, tags, raw };
}

function readStandardEnvironment(context) {
  return [context, context.environment, context.currentRegion?.environment].find(view => view?.schemaVersion === 1);
}

function getCreaturePoolGateMode(snapshot = {}) {
  const context = readStandardEnvironment(snapshot) || snapshot;
  const location = context.location;
  if (location?.sanctuary) return 'sanctuary';
  const { tags, selectedSub, raw } = readCreatureSite(context);
  const humanSettlement = ['city', 'citySquare', 'academy', 'church', 'indoor'].some(tag => tags.has(tag))
    || (location?.microTags?.citySquare && (selectedSub || !raw || /城|镇|广场|集市|学院/.test(raw)));
  const exposed = ['battlefield', 'swamp', 'exile'].some(tag => tags.has(tag) || location?.microTags?.[tag]);
  return humanSettlement && !exposed ? 'city' : 'wild';
}

function normalizeLegacyAxes(readings) {
  return {
    temperature: readings.effectiveTemp ?? readings.temp,
    moisture: readings.effectiveMoist ?? readings.moist,
    mana: readings.effectiveMagic ?? readings.magic ?? 50
  };
}

function readLegacyWeather(context, regionId, localSub) {
  const { currentRegion, currentSubRegion } = context;
  const regionRow = currentRegion?.id === regionId ? currentRegion : null;
  const subRow = currentSubRegion?.id === localSub?.id ? currentSubRegion : regionRow?.subRegions?.find(row => row.id === localSub?.id);
  const readings = context.axes || subRow?.axes || regionRow?.axes || {};
  const base = context.base || subRow?.base || regionRow?.base;
  return {
    axes: normalizeLegacyAxes(readings),
    weather: base,
    hasDisaster: context.hasDisaster || context.special?.kind === 'disaster'
      || base?.kind === 'disaster' || (subRow ? subRow.special?.kind === 'disaster' : regionRow?.hasDisaster || regionRow?.special?.kind === 'disaster'),
    activityWeather: subRegionId => context.base || regionRow?.subRegions?.find(row => row.id === subRegionId)?.base || base
  };
}

function readEnvironment(context) {
  const standard = readStandardEnvironment(context);
  const scene = standard || context;
  const { location, celestial, time } = scene;
  const { regionId, region, localSub, selectedSub, tags, raw } = readCreatureSite(scene);
  const weatherState = standard || readLegacyWeather(context, regionId, localSub);
  // Legacy callers may pass explicit per-evaluation overrides alongside a full snapshot.
  const overrides = context === standard ? {} : context;
  const { temperature, moisture, mana } = overrides.axes ? normalizeLegacyAxes(overrides.axes) : weatherState.axes;
  const base = overrides.base || weatherState.weather;
  const hasDisaster = weatherState.hasDisaster || base?.kind === 'disaster' || overrides.hasDisaster || overrides.special?.kind === 'disaster';
  const thermalExtremity = Number.isFinite(temperature) ? 2 * Math.abs(clampCreatureAxis(temperature) - 50) : 0;
  const moistureExtremity = Number.isFinite(moisture) ? 2 * Math.abs(clampCreatureAxis(moisture) - 50) : 0;
  const severity = WEATHER_SEVERITY[base?.kind] ?? 5;
  const safety = clampCreatureAxis((REGION_SAFETY[regionId] ?? 50) + Object.entries(LOCAL_SAFETY)
    .reduce((sum, [tag, delta]) => sum + (tags.has(tag) ? delta : 0), 0) - severity * 0.23 - (hasDisaster ? 32 : 0));
  const intensity = clampCreatureAxis(0.35 * thermalExtremity + 0.20 * moistureExtremity + 0.45 * severity + (hasDisaster ? 40 : 0));
  const eternalNight = scene.eternalNight || celestial?.eternalNight;
  const whiteNight = !eternalNight && (base?.whiteNight || celestial?.arcticWhiteNight);
  const period = eternalNight ? 'night' : whiteNight ? 'noon' : scene.periodId || time?.periodId;
  const month = scene.month ?? time?.month;
  const seasonIndex = scene.seasonIndex ?? time?.seasonIndex ?? (month >= 1 && month <= 12 ? Math.floor((month - 1) / 3) : null);
  const season = SEASON_NAMES[seasonIndex] || SEASON_NAMES.find(name => (scene.season || time?.season || '').includes(name));
  // Macro coast tags coexist with inland subregions. Use them only when the site is macro-level.
  const hasWater = location?.isMaritime || WATER_LOCATION.test(raw)
    || WATER_TAGS.some(tag => tags.has(tag) || (!selectedSub && region?.tags.includes(tag)));
  const maxSize = NARROW_TAGS.some(tag => tags.has(tag)) ? 'medium'
    : !selectedSub || OPEN_TAGS.some(tag => tags.has(tag)) ? 'colossal' : 'large';
  const site = readEcologySite(scene, region, raw);
  const activityBase = overrides.base || (standard ? standard.subRegionWeather?.[site.subRegionId] || base : weatherState.activityWeather(site.subRegionId));
  return {
    regionId, region, temperature, moisture, safety, mana: clampCreatureAxis(mana), intensity,
    hasWater, maxSize, period, season, weather: base?.label, activityBase, site, celestial
  };
}

function gate(label, ok, passReason, failReason) {
  return { label, ok, reason: ok ? passReason : failReason };
}

function evaluateGates(creature, profile, env) {
  const inRange = creature.geography.regionIds.includes(env.regionId);
  const sizeFits = SIZE_ORDER.indexOf(creature.sizeClass) <= SIZE_ORDER.indexOf(env.maxSize);
  const sleeping = profile.dormantSeasons.includes(env.season);
  // Dawn and dusk can overlap both activity windows.
  const wrongPeriod = (profile.schedule === 'night' && env.period === 'noon') || (profile.schedule === 'day' && env.period === 'night');
  let climateBlock = '';
  if (profile.extremeCold && env.temperature >= 77 && (env.moisture <= 35 || env.temperature >= 88)) climateBlock = '炎热环境与极寒生境冲突';
  else if (profile.extremeHeat && env.temperature <= 16) climateBlock = '极寒环境无法维持高温生境';
  else if (profile.deepWater && !env.hasWater) climateBlock = '当前地点缺少深水或沿海水域';
  else if (profile.marine && !env.hasWater) climateBlock = '当前地点缺少海岸或可栖水域';
  else if (profile.aquatic && !env.hasWater && env.moisture <= 28) climateBlock = '当前地点干旱且缺少水域';
  else if (profile.dryHabitat && !profile.aquatic && env.moisture >= 94 && env.temperature <= 23) climateBlock = '湿冷极值与干热生境冲突';
  return [
    gate('地貌大区', inRange, '世界书记载此大区有分布', '世界书未记载此大区有分布'),
    gate('体型空间', sizeFits, `空间可容纳${SIZE_LABELS[creature.sizeClass]}生物`, `当地空间最多容纳${SIZE_LABELS[env.maxSize]}生物`),
    gate('时段休眠', !sleeping && !wrongPeriod, '当前时段与季节允许活动', sleeping ? `${env.season}季休眠` : profile.schedule === 'night' ? '当前为白昼，夜行生物未活动' : '当前为夜间，昼行生物未活动'),
    gate('冷暖生境', !climateBlock, '气候与水域条件通过底限', climateBlock)
  ];
}

const TERRAIN_ALIASES = { rainforest: 'forest', port: 'coast', city: 'citySquare', academy: 'citySquare', holy: 'church', steppe: 'grassland', wetland: 'swamp' };
const MACRO_MICRO_TAGS = new Set(['forest', 'coast', 'mountain', 'desert', 'swamp']);
const canonicalTerrain = tag => TERRAIN_ALIASES[tag] || tag;

function readEcologySite(context, region, raw) {
  const { location, currentRegion, currentSubRegion } = context;
  // Rightmost exact match is the most specific component of the location path.
  const landmarks = findSiteLandmarks(raw, region?.id).sort((a, b) => b.end - a.end || b.name.length - a.name.length);
  const namedSub = landmarks.find(hit => hit.id)?.id;
  const requestedId = context.subRegionId || (!location && (currentSubRegion?.id || currentRegion?.activeSubRegionId));
  const sub = SUBREGION_BY_ID[requestedId || namedSub || (!raw && location?.subRegionId)];
  const subRegionId = sub?.regionId === region?.id ? sub?.id : undefined;
  const sameLocation = !requestedId || !location || requestedId === location.subRegionId || requestedId === namedSub;
  const terrain = new Set([
    ...(subRegionId ? sub.tags : []), ...(context.tags || []), ...(sameLocation ? location?.tags || [] : [])
  ].map(canonicalTerrain));
  if (sameLocation) {
    const localityText = [region?.name, region?.shortName, ...(region?.adminRegions || [])]
      .filter(Boolean).reduce((text, name) => text.replaceAll(name, ''), raw);
    const macroTags = new Set((region?.tags || []).map(canonicalTerrain));
    const weatherProxyTags = new Set((SUBREGION_BY_ID[location?.subRegionId]?.tags || []).map(canonicalTerrain));
    for (const [tag, enabled] of Object.entries(location?.microTags || {})) {
      if (!enabled) continue;
      const canonical = canonicalTerrain(tag);
      // resolveLocation mixes explicit tags with macro and weather-proxy defaults.
      const inherited = (MACRO_MICRO_TAGS.has(canonical) && macroTags.has(canonical)) || weatherProxyTags.has(canonical)
        || (canonical === 'coast' && weatherProxyTags.has('ocean'))
        || (canonical === 'hotspring' && weatherProxyTags.has('volcano'));
      if (!inherited || ECOLOGY_TERRAIN_PATTERNS[canonical]?.test(localityText)) terrain.add(canonical);
    }
    if (location?.isMaritime) terrain.add('coast');
    for (const [tag, pattern] of Object.entries(ECOLOGY_TERRAIN_PATTERNS)) {
      if (pattern.test(localityText)) terrain.add(canonicalTerrain(tag));
    }
  }
  return {
    subRegionId,
    landmarks: sameLocation ? landmarks.filter(hit => !hit.id).map(hit => hit.name) : [],
    terrain: [...terrain].filter(tag => Object.hasOwn(ECOLOGY_TERRAIN_PATTERNS, tag))
  };
}

function readWeatherCues(base) {
  const { kind, label = '', icon } = base || {};
  if (/雷暴|雷雨|闪电|紫电/.test(label) || (!label && icon === 'thunder')) return ['thunder', 'rain', 'storm'];
  if (kind === 'storm') {
    if (/雪/.test(label) || icon === 'snow') return ['snowstorm'];
    if (/雨/.test(label) || icon === 'rain') return ['rain', 'storm'];
    if (/沙/.test(label) || icon === 'sand_heat') return ['wind'];
    if (/风/.test(label) || icon === 'wind') return ['wind', 'storm'];
    return label ? ['storm'] : ['thunder', 'storm'];
  }
  if (kind === 'rain_light') return ['rain'];
  return kind ? [kind] : [];
}

function evaluateEcologicalFit(creature, profile, env) {
  const { site } = env;
  const landmark = (creature.habitatLandmarks || []).find(hit => hit.regionId === env.regionId
    && (hit.subRegionId ? hit.subRegionId === site.subRegionId : site.landmarks.includes(hit.name)))?.name || null;
  const terrainMatches = site.terrain.filter(tag => profile.habitatTerrain?.includes(tag));
  // Keep even three terrain matches below a named habitat (1.28^3 < 2.2).
  const habitatMultiplier = landmark ? 2.2 : terrainMatches.length ? 1.28 ** Math.min(terrainMatches.length, 3)
    : site.terrain.length ? 0.78 : 1;

  const { weather = [], periods = [] } = profile.affinities || {};
  const twilightLight = CLEAR_TWILIGHT_SPECIES.has(creature.name) && (env.period === 'morning' || env.period === 'dusk');
  const weatherMatches = readWeatherCues(env.activityBase).filter(kind => weather.includes(kind) || (kind === 'clear' && twilightLight));
  const tideMatch = weather.includes('tide') && Boolean(env.celestial?.blueMoon?.manaTide);
  const periodMatch = periods.includes(env.period) ? env.period : null;
  const activityMultiplier = weatherMatches.length || tideMatch || periodMatch ? 1.55 : 1;
  return {
    subRegionId: site.subRegionId || null, landmark, siteTerrain: site.terrain, terrainMatches,
    weatherKind: env.activityBase?.kind || null, weatherLabel: env.activityBase?.label || null,
    weatherMatches, tideMatch, periodMatch, habitatMultiplier, activityMultiplier
  };
}

function describeTips(creature, profile, axes, gates) {
  if (creature.disabled) return ['原世界书已停用此条目。'];
  const tips = [];
  const regions = creature.geography.regionIds.map(id => REGION_BY_ID[id]?.name).filter(Boolean);
  if (!gates[0].ok && regions.length) tips.push(`前往有分布记载的地区：${regions.join('、')}。`);
  if (!gates[1].ok) tips.push('移步山野、海岸或其他开阔地，再寻找大型生物。');
  if (profile.schedule) tips.push(`在${profile.schedule === 'night' ? '夜间' : '白天'}探索，避开相反时段。`);
  else if (profile.activePeriods.length) tips.push(`优先在${profile.activePeriods.map(id => PERIOD_LABELS[id]).join('或')}探索。`);
  if (profile.dormantSeasons.length) tips.push(`避开${profile.dormantSeasons.join('、')}季休眠期。`);
  if (!gates[3].ok) {
    if (profile.deepWater || profile.aquatic) tips.push('到沿海或确有水域的地点探索。');
    else if (profile.extremeCold) tips.push('等待寒冷天气，或移步高山冰原。');
    else if (profile.extremeHeat) tips.push('避开寒潮，到火山或地热地带探索。');
    else tips.push('避开极端湿冷天气，前往较温暖干燥的地带。');
  }
  const axisTips = {
    safety: ['优先前往治安更好的城郊或官道。', '移步较少受保护的荒野或遗迹。'],
    mana: ['在当地魔力回升时再探索。', '等当地魔力回落再探索。'],
    intensity: ['等天气转剧，或探索气候更严酷的地貌。', '等天气平稳，或移步气候较温和的地貌。']
  };
  for (const [key, axis] of Object.entries(axes)) {
    if (!axis.ok) tips.push(axisTips[key][Number(axis.current > axis.max)]);
  }
  if (!tips.length) tips.push('当前环境符合生态偏好，可在记载栖息地继续探索。');
  return tips;
}

/** Evaluate before pool policy is applied. Fit is percentage-scale and does not include gates or rarity. */
function evaluateCreature(creature, context = {}) {
  const env = readEnvironment(context);
  const profile = creature.ecologicalProfile;
  const gates = evaluateGates(creature, profile, env);
  const axes = {};
  let fitFactor = 1;
  for (const [key, [min, max]] of Object.entries(profile.preferences)) {
    const current = Math.round(env[key]);
    const distance = Math.max(0, min - current, current - max);
    axes[key] = { current, min, max, ok: distance === 0 };
    const scale = key === 'mana' && profile.manaDependent && current < min ? 17 : 42;
    const halfWidth = Math.max(1, (max - min) / 2);
    const offset = Math.abs(current - (min + max) / 2) / halfWidth;
    const axisFit = distance > 0 ? 0.38 * Math.exp(-distance / scale)
      : min === 0 && max === 100 ? 1 - 0.10 * offset ** 2
        : 0.38 + 0.62 * Math.cos(offset * Math.PI / 2);
    fitFactor *= axisFit;
  }
  const ecology = evaluateEcologicalFit(creature, profile, env);
  return {
    weight: !creature.disabled && gates.every(item => item.ok)
      ? fitFactor * creature.rarityBase * ecology.habitatMultiplier * ecology.activityMultiplier : 0,
    fit: Math.round(fitFactor * 100),
    ecology,
    axes,
    gates,
    environment: { regionName: env.region?.name || '区域未知', weather: env.weather },
    tips: describeTips(creature, profile, axes, gates)
  };
}

// ---- creaturePool.js ----
const CREATURE_POOL_GATES = {
  sanctuary: { limit: 0, label: '结界庇护' },
  city: { limit: 0.04, label: '城镇压制' },
  wild: { limit: 0.34, label: '荒野常率' }
};
const CREATURE_RECENT_WEIGHT = 0.15;
const CREATURE_POOL_MODES = new Set(['up', 'normal', 'down']);

const COOLDOWN_TURNS = 5;

function creatureSceneKey(snapshot) {
  const view = snapshot?.environment || snapshot;
  const { location, time } = view || {};
  const seed = snapshot?.seed ?? view?.seed;
  if (!location?.regionId || !time?.periodId) return null;
  const day = time.totalDays ?? [time.year, time.month, time.day].join('-');
  return JSON.stringify([seed, location.regionId, location.subRegionId || '', day, time.periodId]);
}

function creatureResidence(history, msgId, turn, sceneKey) {
  const floors = (Array.isArray(history) ? history : []).filter(floor => floor?.msgId != null && Number(floor.msgId) <= Number(msgId));
  const latest = floors.reduce((last, floor) => !last || Number(floor.msgId) > Number(last.msgId) ? floor : last, null);
  if (!sceneKey || !latest) return null;
  const scene = latest.creatureScene;
  if (scene) return scene.key === sceneKey ? scene : null;
  // Histories from the previous release did not persist a scene record.
  const legacy = floors.filter(floor => floor.creaturePicked?.length && creatureSceneKey(floor.snapshot) === sceneKey)
    .sort((a, b) => Number(b.msgId) - Number(a.msgId))[0];
  if (!legacy || creatureSceneKey(latest.snapshot) !== sceneKey) return null;
  return { key: sceneKey, turn: turn - (Number(msgId) - Number(legacy.msgId)), msgId: Number(legacy.msgId), id: legacy.creaturePicked[0] };
}

function computeCreaturePool(entries, snapshot, { enabled, msgId, turnIndex, history, unlocked, poolModes, mutedIds, unlockedMode } = {}) {
  const modes = Object.entries(poolModes || {});
  const boosted = new Set(modes.filter(([, mode]) => mode === 'up').map(([id]) => id));
  const explicit = new Set(modes.filter(([, mode]) => CREATURE_POOL_MODES.has(mode)).map(([id]) => id));
  const { mutedSet, blacklistSet } = resolvePoolPolicy({
    mode: unlockedMode,
    muted: mutedIds,
    downweighted: modes.filter(([, mode]) => mode === 'down').map(([id]) => id),
    unlocked: Object.keys(unlocked || {}),
    pinned: explicit
  });
  const recent = recentPoolIds(history, msgId, 'creaturePicked');
  const poolGateMode = getCreaturePoolGateMode(snapshot || {});
  const { limit, label } = CREATURE_POOL_GATES[poolGateMode];
  let total = 0;
  const rows = entries.map(entry => {
    const assessment = evaluateCreature(entry, snapshot || {});
    const { codexId } = entry;
    const isMuted = mutedSet.has(codexId);
    const isRecent = recent.has(codexId);
    const basePoolMode = blacklistSet.has(codexId) ? 'down' : boosted.has(codexId) ? 'up' : 'normal';
    const poolMode = isMuted ? 'mute' : basePoolMode;
    const poolBlock = !enabled ? '生物 Demo 已关闭'
      : !snapshot ? '环境待演算'
        : poolGateMode === 'sanctuary' ? '结界庇护总率 0%'
          : entry.disabled ? '原世界书已停用'
            : isMuted ? '已暂退随机池' : '';
    const policyMultiplier = getCandidateWeight(codexId, boosted, blacklistSet);
    const historyMultiplier = isRecent ? CREATURE_RECENT_WEIGHT : 1;
    const poolMultiplier = poolBlock ? 0 : policyMultiplier * historyMultiplier;
    const weight = assessment.weight * poolMultiplier;
    total += weight;
    return { ...assessment, entry, weight, poolBlock, poolMode, basePoolMode, poolMultiplier, policyMultiplier, historyMultiplier };
  });
  const candidates = rows.filter(row => row.weight > 0);
  const passCount = candidates.length;
  const allDownweighted = passCount > 0 && candidates.every(row => row.poolMode === 'down');
  const chance = !passCount ? 0 : allDownweighted ? Math.min(limit, BLACKLIST_WEIGHT) : limit;
  const poolSummary = { poolGateMode, poolGatePct: Math.round(chance * 100), poolGateLabel: poolGateMode === 'wild' && allDownweighted ? '全池降权' : label, passCount };
  for (const row of rows) {
    Object.assign(row, poolSummary, { totalWeight: total });
    row.poolShare = total > 0 ? row.weight / total : 0;
    row.probability = chance * row.poolShare;
  }
  const key = creatureSceneKey(snapshot);
  const turn = Number.isFinite(turnIndex) ? turnIndex : Number(msgId) || 0;
  const residence = creatureResidence(history, msgId, turn, key);
  const cycle = Math.floor(turn / COOLDOWN_TURNS);
  const locked = residence?.turn != null && turn >= residence.turn && (residence.id
    ? turn - residence.turn <= COOLDOWN_TURNS
    : Math.floor(residence.turn / COOLDOWN_TURNS) === cycle);
  const cooldownActive = Boolean(enabled && locked && residence.id);
  const resident = cooldownActive ? candidates.find(row => row.entry.codexId === residence.id)?.entry || null : null;
  const rollKey = `creature:${key}:${cycle}`;
  const canRoll = chance > 0 && key && !locked;
  const selected = canRoll && rand01(`${rollKey}:gate`) < chance
    ? pickPoolRow(rows, rand01(`${rollKey}:pick`), total)?.entry || null : null;
  const scene = key && (locked ? residence : canRoll ? { key, turn, msgId: Number(msgId), id: selected?.codexId || null } : { key });
  return { rows, selected, resident, scene, cooldownActive, ...poolSummary };
}

function hasCreatureApproachIntent(text) {
  const input = String(text || '').trim();
  if (/^(?:\/|[（(]\s*ooc)/i.test(input)) return false;
  const action = '靠近|接近|走近|凑近|追踪|追查|跟踪|仔细观察|上前查看|近处看看|观察|互动|交涉|交战|攻击它|揭晓';
  const positive = new RegExp(action);
  const negative = new RegExp(`(?:不是|不会|不想|不要|不去|不再|不敢|不打算|不必|不能|不宜|不|别|勿|避免|拒绝)(?:再|继续|贸然|跟它|与它|和它)?(?:${action})`);
  return input.split(/[。！？；\n，]/).some(clause => {
    if (/^(?:\/|[（(]\s*ooc)/i.test(clause.trim()) || negative.test(clause)) return false;
    return positive.test(clause);
  });
}

const CREATURE_PROMPT_RULE = '【生态认知与防超游铁律】以下为当前场景生灵的图鉴解锁态。严禁在<gametxt>与NPC台词中剧透未解锁(???)设定或照抄后台底稿。';
const CREATURE_BLUE_RULE = '[规则: 仅使用已列情报；角色/图鉴面板遇 ??? 字段原样填 ???，正文被问及须表现未知，严禁脑补]';
const CREATURE_COMPACT_LABELS = { definition: '定位', habitat: '栖息', ecology: '习性', taming: '驯养' };
const CREATURE_COMPACT_GROUPS = [['ability', '能力', '项'], ['drop', '材料', '种']];

function compactCreatureText(text) {
  return String(text ?? '').trim().replace(/\s*\r?\n\s*/g, '；');
}

function formatFragmentGroup(fragments, group, include, unit) {
  const items = fragments.filter(fragment => fragment.group === group);
  const known = items.filter(include);
  const parts = known.map(({ name, text }) => [name ? `[${name}]` : '', compactCreatureText(text)].filter(Boolean).join(' '));
  if (known.length < items.length) parts.push(`???(余${items.length - known.length}${unit})`);
  return parts.join(' | ');
}

function buildNearCreaturePrompt(entry, pair, litKeys) {
  const fragments = entry.fragments || [];
  const lit = new Set(litKeys ?? CREATURE_BASE_FRAGMENT_KEYS);
  const base = new Set(CREATURE_BASE_FRAGMENT_KEYS);
  const find = key => compactCreatureText(fragments.find(fragment => fragment.key === key)?.text) || '???';
  const visible = key => lit.has(key) ? find(key) : '???';
  const known = fragments.filter(item => item.group === 'field' && !base.has(item.key) && lit.has(item.key))
    .map(item => `${item.label}：${compactCreatureText(item.text)}`);
  const hidden = fragments.filter(item => item.group === 'field' && !lit.has(item.key)).map(item => item.label);
  for (const [group, label, unit] of CREATURE_COMPACT_GROUPS) {
    const items = fragments.filter(item => item.group === group);
    if (items.some(item => lit.has(item.key))) known.push(`${label}：${formatFragmentGroup(items, group, item => lit.has(item.key), unit)}`);
    const remaining = items.filter(item => !lit.has(item.key)).length;
    if (remaining) hidden.push(`${label === '材料' ? '材料价值' : label}(余${remaining}${unit})`);
  }
  const backend = ['nature', 'definition', 'ecology'].map(find).concat(
    CREATURE_COMPACT_GROUPS.map(([group, , unit]) => formatFragmentGroup(fragments, group, () => true, unit) || '???')
  ).join('｜');
  return [
    `[生灵：${pair.open}${entry.name}${pair.close}（近距遭遇）]`,
    '【前台可见事实】（图鉴当前仅点亮以下项，正文叙事仅限在此范围内表现）：',
    `- 基础：${entry.classification || entry.category} · ${entry.lifeLevel?.text || '???'} | 体型：${visible('size')} | 栖息地：${visible('habitat')}`,
    `- 外形：${visible('appearance')}`,
    `- 已明维度：${known.join(' | ') || '无'}`,
    `- 未明遮罩：${hidden.length ? `${hidden.join('/')}均为 ???（严禁脑补或提前道破）` : '无'}`,
    `【后台建模参考】（内部隐性底稿：${backend}）：`,
    '- 死命令①：若本轮按<角色生成>首次构建<char_info>，须参考此底稿换算匹配其五维、体长、技能与倾向；但严禁在面板或<gametxt>照抄词条原话，严禁泄露未交手/未解锁的弱点攻略、生态秘密与可拆解掉落材料表！',
    '- 死命令②：若本轮不生成<char_info>，彻底忽略本段，正文对 ??? 项严格保持未知。',
    '- 死命令③：无论是否生成面板，图鉴解锁进度只认【前台可见事实】。'
  ].join('\n');
}

function buildCreatureBluePrompt(entry, litKeys) {
  const fragments = entry.fragments || [];
  const lit = new Set(litKeys);
  const full = fragments.length > 0 && fragments.filter(item => lit.has(item.key)).length * 5 >= fragments.length * 4;
  const include = item => full || lit.has(item.key);
  const fields = new Map(fragments.filter(item => item.group === 'field').map(item => [item.key, item]));
  const labelOf = item => CREATURE_COMPACT_LABELS[item.key] || item.label;
  const orderedFields = [['definition', 'nature', 'size', 'habitat'], ['appearance'], ['ecology', 'taming']];
  const lines = [
    `■ ${entry.name} | ${entry.classification || entry.category} | Tier ${entry.tier ?? '???'}${full ? ' [已摸透]' : ''}`,
    ...orderedFields.map(keys => keys.map(key => fields.get(key)).filter(item => item && include(item))
      .map(item => `${labelOf(item)}: ${compactCreatureText(item.text)}`).join(' | ')).filter(Boolean)
  ];
  for (const [group, label, unit] of CREATURE_COMPACT_GROUPS) {
    const value = formatFragmentGroup(fragments, group, include, unit);
    if (value) lines.push(`${label}: ${value}`);
  }
  const hidden = [...fields.values()].filter(item => !include(item)).map(labelOf);
  if (!hidden.length) {
    for (const [group, label] of CREATURE_COMPACT_GROUPS) {
      if (fragments.some(item => item.group === group && !include(item))) hidden.push(label);
    }
  }
  if (hidden.length) lines.push(`未知=???(${hidden.join('/')})`);
  return [
    `[生灵：${entry.name}（${full ? '全量解析≥80%' : '传闻局部认知'}）]`,
    '- 前台可用设定：',
    ...lines,
    `- 叙事许可：${full ? '已掌握生态全貌，允许在叙事、战术博弈与驯养拆解中自然调用' : '未列明项仍为 ???，不可越界'}`
  ].join('\n');
}

const CREATURE_QUERY_INTENT = /有哪些|名录|图鉴|查询|检索|打听|查一下|盘点|列表|列出/;
const CREATURE_QUERY_CATEGORY = /传说级|自然|元素|亚龙|不死|异种/g;
const CREATURE_QUERY_LEVEL = /第\s*([一二三四五六1-6])\s*层级/g;

function buildCreatureDirectory(entries, rows, text, playerTier, seed) {
  const input = String(text || '').normalize('NFKC');
  if (!CREATURE_QUERY_INTENT.test(input)) return '';
  // Looking up one named creature is not a category query merely because its name contains 亚龙 or 元素.
  const scope = (entries || []).map(entry => entry?.name?.normalize('NFKC')).filter(Boolean)
    .sort((a, b) => b.length - a.length).reduce((query, name) => query.replaceAll(name, ' '), input);
  const categories = new Set(scope.match(CREATURE_QUERY_CATEGORY));
  const levels = new Set(Array.from(scope.matchAll(CREATURE_QUERY_LEVEL), ([, level]) => '一二三四五六'.includes(level)
    ? '一二三四五六'.indexOf(level) + 1 : Number(level)));
  if (!categories.size && !levels.size) return '';
  const player = Number(playerTier);
  const cap = Math.min(6, (Number.isFinite(player) && player >= 1 ? Math.floor(player) : 2) + 1);
  const allowed = [...levels].filter(level => level <= cap).sort((a, b) => a - b);
  if (levels.size && !allowed.length) return '';
  const destined = input.includes('命定核心');
  const source = destined ? entries || [] : (rows || [])
    .filter(row => row.weight > 0 && (!row.gates || row.gates.every(gate => gate.ok))).map(row => row.entry);
  const candidates = [...new Map(source.filter(entry => entry?.name && !entry.disabled && Number.isInteger(entry.tier)
    && entry.tier >= 1 && entry.tier <= cap && (!levels.size || levels.has(entry.tier))
    && (!categories.size || categories.has(entry.category))).map(entry => [entry.name, entry])).values()];
  const compare = (a, b) => a.tier - b.tier || (a.name < b.name ? -1 : Number(a.name > b.name));
  candidates.sort(compare);
  if (!candidates.length) return '';
  const category = [...categories].join('/') || '生物';
  const tierRange = allowed.length ? allowed.join('/') : `1~${cap}`;
  if (destined) {
    const byTier = new Map();
    for (const { name, tier } of candidates) {
      if (!byTier.has(tier)) byTier.set(tier, []);
      byTier.get(tier).push(name);
    }
    const lines = [`[命定名录·${category}(Tier ${tierRange}全集) | 仅亮真名与阶位，未解锁详情禁剧透]:`,
      ...Array.from(byTier, ([tier, names]) => `T${tier}: ${names.join('、')}`)];
    // A catalogue request alone does not confer protection on any of its members.
    const coreName = '(?:『([^』]+)』|「([^」]+)」|【([^】]+)】|([^\\s，。；！？,;!?、:『』「」【】]+?))';
    const corePatterns = [
      new RegExp(`命定核心\\s*:?\\s*${coreName}(?=$|[\\s，。；！？,;!?、]|和命定核心)`, 'g'),
      new RegExp(`${coreName}\\s*(?:是|为|是否为)\\s*命定核心`, 'g')
    ];
    const explicitNames = new Set(corePatterns.flatMap(pattern => Array.from(input.matchAll(pattern),
      match => match[1] ?? match[2] ?? match[3] ?? match[4])));
    const identified = candidates.filter(({ name }) => explicitNames.has(name.normalize('NFKC')));
    if (identified.length === 1) {
      lines.push(`[核心锁定：${identified[0].name}（命定生态锚点·三道锁激活）]`,
        '- 铁律：此个体受世界线核心保护。前台仅暴露[真名/生命层级]；严禁私自覆写其生命层级与本质，未满足剧情前置条件前，严禁强行完杀、驯化或爆出核心材料。');
    }
    return lines.join('\n');
  }
  const key = JSON.stringify(['creature-directory', seed, input]);
  const limit = Math.min(candidates.length, 3 + Math.floor(rand01(`${key}:count`) * 4));
  // Partial Fisher–Yates selects unique local candidates, independently of the encounter roll.
  for (let index = 0; index < limit; index++) {
    const pick = index + Math.floor(rand01(`${key}:${index}`) * (candidates.length - index));
    [candidates[index], candidates[pick]] = [candidates[pick], candidates[index]];
  }
  const names = candidates.slice(0, limit).sort(compare).map(({ name, tier }) => `${name}(T${tier})`);
  return `[检索小抄·${category}(Tier ${tierRange}抽样) | 仅作传闻/目录提及，无蓝灯档案者禁编造生态与能力细节]:\n${names.join(' / ')}`;
}

function buildCreaturePrompt(entry, bracketPair, opts = {}) {
  const sections = [];
  const revealed = entry && (opts.phase === 'revealed' || opts.revealed === true || hasCreatureApproachIntent(opts.userText));
  if (revealed) sections.push(buildNearCreaturePrompt(entry, bracketPair || { open: '『', close: '』' }, opts.litKeys));
  else if (entry) sections.push([
    '[生灵：???（远景掠影）]',
    `- 前台可见：外形(${entry.silhouette || '远处有一道轮廓模糊的身影在视野边缘缓缓移动'}) | 体型(远处难以判明) | 栖息地(仅见当前地点痕迹)`,
    '- 认知限制：真名与其余维度全未知(???)。仅可描写视觉轮廓、动静与环境痕迹，严禁点破真名、能力或触发<char_info>。'
  ].join('\n'));
  const seen = new Set(revealed ? [entry.name] : []);
  const blues = [];
  for (const mention of opts.mentions || []) {
    const known = mention?.entry;
    if (!known?.name || known.disabled || seen.has(known.name)) continue;
    seen.add(known.name);
    blues.push(buildCreatureBluePrompt(known, mention.litKeys));
  }
  if (blues.length) sections.push([CREATURE_BLUE_RULE, ...blues].join('\n'));
  if (opts.query) sections.push(opts.query);
  return sections.length ? `<creature_ecology>\n${[CREATURE_PROMPT_RULE, ...sections].join('\n')}\n</creature_ecology>` : '';
}

// ---- phenology.js ----
const SLOTS_PER_DAY = 4;
const DAYS_PER_SEASON = 90;
const HISTORY_SLOTS = 12;
const MAX_REPLAY_SLOTS = 36;
const COOLDOWN_SLOTS = 2;
const PRESSURE_CAP = 138;
const BASE_DECAY = 0.095;
const DRIVE_GAIN = 23;
const RELIEF_GAIN = 0.22;
const MIN_RETENTION = 0.55;
const MAX_DRIVE = 1.65;
const RELEASE_THRESHOLD = 88;
const COOLDOWN_DECAY = 0.84;
const SLOT_CONFIG = {
  heat: { label: '炽暖蓄压', threshold: 80 },
  cold: { label: '严寒蓄压', threshold: 78 },
  drought: { label: '旱燥蓄压', threshold: 75 },
  mana: { label: '魔力蓄压', threshold: 80 },
  imbalance: { label: '生态失衡', threshold: 82 }
};
const SLOT_IDS = Object.keys(SLOT_CONFIG);
const CLIMATE_AXES = ['temperature', 'moisture', 'mana'];
const CLIMATE_DELTAS = ['temp', 'moist', 'magic'];
const HIGH_COLD_TAGS = ['arctic', 'arctic_edge', 'snowfield', 'cold', 'high_altitude'];
const MIGRATION_CLIMATES = ['temperate_plain', 'steppe', 'magical_forest_coast', 'mist_coast', 'rainforest', 'subarctic_maritime'];
const INHERITABLE_REGION_TAGS = new Set([
  'arctic', 'arctic_edge', 'cold', 'high_altitude',
  'plain', 'steppe', 'grassland', 'forest', 'rainforest', 'desert',
  'volcano', 'dragon', 'ash', 'arcane', 'fairy', 'mist', 'wind', 'mineral', 'undead', 'exile'
]);
const SETTLED_SITE_TAGS = ['city', 'church', 'academy', 'port', 'citySquare'];
const HAZARDOUS_SITE_TAGS = ['swamp', 'battlefield', 'ash', 'undead', 'exile'];
const ENVIRONMENT_WEATHER_SEVERITY = Object.freeze({ clear: 5, partly: 10, cloudy: 18, mist: 27, rain_light: 32, wind: 42, rain: 52, snow: 60, storm: 88, disaster: 100 });
const CALM_PROJECTION_CUE = '时序与水土气机平顺，暂无显著蓄压异动倾向';
const CLIMATE_FAMILY_BY_TYPE = Object.freeze({
  arctic: 'cryo_alpine', subarctic_maritime: 'cryo_alpine', alpine_cold: 'cryo_alpine', high_alpine: 'cryo_alpine',
  storm_desert: 'arid_sand', arid_desert: 'arid_sand',
  volcanic_geothermal: 'geothermal_ash', dragon_wild: 'geothermal_ash',
  mist_coast: 'arcane_mist', magical_forest_coast: 'arcane_mist',
  rainforest: 'humid_mire', necrotic_swamp: 'humid_mire',
  tropical_marine: 'marine_archipelago',
  temperate_plain: 'temperate_open', steppe: 'temperate_open'
});
const THERMAL_INERTIA_BY_FAMILY = Object.freeze({
  marine_archipelago: 0.35, humid_mire: 0.40, arcane_mist: 0.48, temperate_open: 0.58,
  geothermal_ash: 0.60, cryo_alpine: 0.65, arid_sand: 0.75
});
const CELSIUS_SPLINE_KNOTS = [[0, -36], [12, -16], [20, -5], [24, 0], [40, 10], [60, 22], [80, 35], [100, 46]];
const COMPOUND_PROJECTION_RULES = Object.freeze({
  'drought+heat': '燥热彼此叠压，水汽消散尤快',
  'cold+imbalance': '寒潮伴随乱流，风雪侵袭更显凛冽',
  'heat+mana': '暖意牵引魔力活跃上浮',
  'cold+mana': '低温令游离魔力趋于凝练沉降',
  'imbalance+mana': '充沛魔力受乱流扰动而起伏不稳',
  'drought+imbalance': '久燥水土在乱风下愈发脆弱易扬'
});

const ZERO_PULSE = Object.freeze({});
const WEATHER_PRESSURE_TABLE = Object.freeze({
  'clear:sun':         Object.freeze({ heat: +0.12, cold: -0.08, drought: +0.08 }),
  'clear:partly':      Object.freeze({ heat: +0.06, cold: -0.04, drought: +0.04 }),
  'clear:clear_night': Object.freeze({ heat: -0.06, cold: +0.08, drought: +0.03 }),
  'clear:celestial':   Object.freeze({ heat: +0.04, cold: +0.03, mana: +0.06 }),
  'clear:*':           Object.freeze({ heat: +0.05, drought: +0.04 }),
  'partly:*':          Object.freeze({ drought: -0.02 }),
  'cloudy:*':          Object.freeze({ heat: -0.02, drought: -0.03 }),
  'mist:*':            Object.freeze({ heat: -0.04, drought: -0.14, mana: +0.04, imbalance: +0.04 }),
  'rain_light:*':      Object.freeze({ heat: -0.06, cold: +0.03, drought: -0.18 }),
  'rain:*':            Object.freeze({ heat: -0.10, cold: +0.05, drought: -0.30, imbalance: +0.05 }),
  'wind:sand_heat':    Object.freeze({ heat: +0.12, cold: -0.08, drought: +0.26, imbalance: +0.16 }),
  'wind:*':            Object.freeze({ cold: +0.06, drought: +0.14, imbalance: +0.06 }),
  'snow:*':            Object.freeze({ heat: -0.18, cold: +0.24, drought: -0.12, imbalance: +0.08 }),
  'storm:snow':        Object.freeze({ heat: -0.28, cold: +0.38, drought: -0.10, imbalance: +0.26 }),
  'storm:sand_heat':   Object.freeze({ heat: +0.22, cold: -0.14, drought: +0.36, imbalance: +0.30 }),
  'storm:wind':        Object.freeze({ cold: +0.08, drought: +0.16, imbalance: +0.26 }),
  'storm:thunder':     Object.freeze({ heat: -0.12, drought: -0.36, mana: +0.10, imbalance: +0.24 }),
  'storm:rain':        Object.freeze({ heat: -0.12, cold: +0.06, drought: -0.34, imbalance: +0.20 }),
  'storm:*':           Object.freeze({ heat: -0.08, drought: -0.20, imbalance: +0.22 })
});

const EVENT_PULSE_TABLE = Object.freeze({
  mana_tide:          Object.freeze({ mana: +0.28, imbalance: +0.06 }),
  mana_ebb:           Object.freeze({ mana: -0.18 }),
  eternal_night:      Object.freeze({ heat: -0.20, cold: +0.22, mana: +0.12, imbalance: +0.18 }),
  white_night:        Object.freeze({ heat: +0.06, cold: -0.04, mana: +0.06 }),
  disaster:           Object.freeze({ mana: +0.12, imbalance: +0.38 }),
  special_mana:       Object.freeze({ mana: +0.20, imbalance: +0.12 }),
  special_celestial:  Object.freeze({ mana: +0.12 }),
  local_sovereign:    Object.freeze({ mana: +0.14, imbalance: +0.10 }),
  local_grace:        Object.freeze({ mana: +0.08, imbalance: -0.08 }),
  creature_encounter: Object.freeze({ imbalance: +0.16 }),
  drought_warn:       Object.freeze({ heat: +0.08, drought: +0.14, imbalance: +0.10 })
});

const CLIMATE_PROJECTION_MATRIX = Object.freeze({
  cryo_alpine: Object.freeze({
    heat:      { elevated: '高寒积雪表层微融，冻土边缘渗出细碎冰水', critical: '积冰成片松动消融，山涧融水骤涨，雪坡暗藏滑塌' },
    cold:      { elevated: '霜气凝重贴地不散，露水与浅滩渐次结冰', critical: '酷寒彻骨封冻水脉，风雪所经处岩木覆满硬霜' },
    drought:   { elevated: '寒风干冽少雪，冻原表层浮冰风化起屑', critical: '空气干冷刺喉，背风坡积雪消瘦，冰裂声频传' },
    mana:      { elevated: '冰晶与高空云层折射微弱奥术辉光，气感清冽', critical: '寒地魔力高度凝滞回荡，金属与冰棱边缘隐现微芒' },
    imbalance: { elevated: '山地风向与气压起伏不定，林雪间静谧反常', critical: '高寒气流剧烈冲撞，冰谷回声紊乱，野外久留易耗体神' }
  }),
  arid_sand: Object.freeze({
    heat:      { elevated: '沙海蓄热不散，午后地气蒸腾使远景微晃', critical: '酷暑炙烤岩沙，日照下热浪灼喉，昼间露天难久留' },
    cold:      { elevated: '荒漠昼夜热量骤散，背阴岩隙透出干冷寒意', critical: '戈壁寒流贴地疾掠，浮沙凝霜，夜间寒气逼人' },
    drought:   { elevated: '地表水汽久匮，浮沙松散易扬，浅滩水线微敛', critical: '赤地燥烈生烟，风过处砂砾割面，浅层湿气近乎涸绝' },
    mana:      { elevated: '晶矿与沙丘表层游离魔力微振，干燥空气偶生静电', critical: '地脉魔力在矿砂间躁动汇聚，风沙摩擦隐带奥术微光' },
    imbalance: { elevated: '沙脊风向频变，流沙与乱流令旧路痕迹难辨', critical: '狂沙与乱压席卷荒原，地貌移易不定，野外行止险急' }
  }),
  geothermal_ash: Object.freeze({
    heat:      { elevated: '地脉余温上涌，岩缝与林间蒸起温热白气', critical: '地热炽盛烘烤地表，焦岩烫手，低洼处热气郁结' },
    cold:      { elevated: '高坡寒流压抑地热，温泉与裂隙白雾低垂凝霜', critical: '严寒封压外围山林，冷风与地脉余热交界处冰雾弥漫' },
    drought:   { elevated: '温燥山风加速水汽蒸发，灰壤干结起尘', critical: '焦土久旱龟裂，浮灰随热风翻卷，地表溪涧显著瘦减' },
    mana:      { elevated: '火山地脉与游离魔力共振，温热气流中灵气活跃', critical: '深层魔力随地热奔涌翻腾，岩脉裂隙间奥术波动剧烈' },
    imbalance: { elevated: '地气起伏不匀，温差与山风交错令周遭气场紧绷', critical: '地热、灰尘与乱流剧烈冲撞，山野震颤感与压迫感倍增' }
  }),
  arcane_mist: Object.freeze({
    heat:      { elevated: '海雾与林冠拢住暖意，潮湿空气略显温闷', critical: '暖湿热气滞留海湾与林间，雾气蒸腾久聚不散' },
    cold:      { elevated: '寒意渗入沿海浓雾，石阶与枝叶凝出冷露薄霜', critical: '冻雾锁住港湾与密林，湿冷寒气直透衣甲' },
    drought:   { elevated: '海风偏干吹散常雾，林表落叶与石岸渐趋干爽', critical: '常年水雾罕见消退，空气干涩，苔痕与浅溪明显萎缩' },
    mana:      { elevated: '雾晶与林间魔力充盈流转，潮声与叶影间气感敏锐', critical: '高浓魔力浸润海雾与树冠，空气凝重如带微弱共鸣' },
    imbalance: { elevated: '潮汐、雾流与魔力节律偶有错拍，视野深浅不定', critical: '乱流搅动浓雾与魔潮，方向感易失，周遭气机紊乱' }
  }),
  humid_mire: Object.freeze({
    heat:      { elevated: '密林与泽地湿热郁蒸，腐殖层散出温热潮气', critical: '暑湿闷热笼罩低地，水汽滚烫滞重，呼吸略感窒闷' },
    cold:      { elevated: '阴冷湿气贴附水面与树根，晨昏白雾寒凉', critical: '寒潮侵入沼泽与密林，泥水半凝，阴寒蚀骨' },
    drought:   { elevated: '雨势暂歇使表层泥沼收干，林间落叶微脆', critical: '湿地水位大幅回落，干裂泥滩裸露，林间水汽反常稀薄' },
    mana:      { elevated: '丰沛水汽吸纳游离魔力，古木与潭水间灵韵微漾', critical: '浓郁魔力淤积于林海深潭，湿雾中隐现微光与低鸣' },
    imbalance: { elevated: '林泽气压低沉，水文涨落与风声透出躁动不安', critical: '浊气、乱风与暴涨水脉交织翻涌，密林泽国步步暗藏险阻' }
  }),
  marine_archipelago: Object.freeze({
    heat:      { elevated: '洋面暖意蒸腾，海风温热湿润，礁石蓄温不退', critical: '烈日炙烤群岛浅海，热浪随潮风扑面，甲板与沙岸滚烫' },
    cold:      { elevated: '偏北冷流掠过海面，浪沫与夜风透出清寒', critical: '罕见寒潮南下压低海温，冷风急浪拍岸，水汽凄冷' },
    drought:   { elevated: '信风干爽少雨，岛礁表土风干，空气盐粒感明显', critical: '群岛久晴少云，淡水溪涧缩减，干热海风吹裂木石' },
    mana:      { elevated: '洋流与潮汐牵引水下魔力，夜海浪花偶泛微光', critical: '远洋魔潮随大浪翻涌汇聚，海天交界处奥术气感浩荡' },
    imbalance: { elevated: '近海风浪节律紊乱，潮位涨落失常，暗流渐急', critical: '狂浪、乱风与旋流在岛链间激烈冲撞，航道与海岸水文险急' }
  }),
  temperate_open: Object.freeze({
    heat:      { elevated: '旷野日照蓄足暖意，午后暖风拂过原野与城郭', critical: '盛暑热浪笼罩平原草场，地面热气升腾，旅途易生困乏' },
    cold:      { elevated: '原野北风转峭，晨昏草叶与屋瓦覆上白霜', critical: '凛冽寒潮横扫旷野，土脉冻硬，浅水河湾结起厚冰' },
    drought:   { elevated: '晴风连日带走表土湿气，官道起尘，草尖微黄', critical: '旷野久旱少雨，田畴与草场干裂扬尘，浅井溪流显著见底' },
    mana:      { elevated: '开阔天穹下地脉魔力平顺渐涨，风中气感清朗活跃', critical: '原野上空魔力潮汐奔涌充沛，旷野远眺可见微弱灵光流转' },
    imbalance: { elevated: '旷野气压与风向频频骤变，天际云势翻涌不定', critical: '强风与剧烈冷暖锋面在原野拉锯，水土气机紊乱动荡' }
  })
});

function isColdSite(region, tags) {
  return Boolean(region?.coldBias || CLIMATE_FAMILY_BY_TYPE[region?.climateType] === 'cryo_alpine'
    || HIGH_COLD_TAGS.some(tag => tags.has(tag)));
}

function prototype(id, name, category, summary, requirements, worldTags, matchesSite = () => true) {
  return Object.freeze({
    id, name, category, summary,
    requirements: Object.freeze(requirements.map(Object.freeze)),
    worldTags: Object.freeze(worldTags),
    matchesSite
  });
}

const PHENOLOGY_PROTOTYPES = Object.freeze([
  prototype('glacier_thaw', '冰川消融', '季节流转', '反常暖意浸入冻土，冰缘渗出融水，河床开始涨潮。',
    [{ slot: 'heat', min: 38 }, { slot: 'cold', max: 62 }], ['glacier_thaw'],
    ({ region, tags }) => isColdSite(region, tags)),
  prototype('deep_freeze', '寒渊封冻', '季节流转', '严霜封住水道，兽群向背风处退去，渐入冬眠。',
    [{ slot: 'cold', min: 70 }], ['waterways_frozen', 'wildlife_dormancy']),
  prototype('rainbow_scale_migration', '彩鳞大迁徙', '季节流转', '温润的林缘与草场蓄足暖意，彩鳞蝶群循风迁徙。',
    [{ slot: 'heat', min: 40 }, { slot: 'imbalance', max: 54 }, { slot: 'cold', max: 35 }], ['butterfly_migration', 'butterfly_favorable'],
    ({ region, tags, season }) => season < 2 && MIGRATION_CLIMATES.includes(region?.climateType)
      && ['forest', 'rainforest', 'grassland', 'steppe', 'plain', 'mist'].some(tag => tags.has(tag))),
  prototype('leyline_resentment', '地脉灵怨滞留', '地脉潮汛', '紊乱的地脉留住怨息，微灵与死灵渐趋活跃。',
    [{ slot: 'mana', min: 56 }, { slot: 'imbalance', min: 50 }], ['lesser_spirits_active', 'undead_active'],
    ({ tags, safety }) => !(tags.has('holy') && !tags.has('ruin'))
      && (['battlefield', 'swamp', 'ruin', 'ancient_ruin', 'undead', 'ash'].some(tag => tags.has(tag)) || safety <= 24)),
  prototype('ocean_warm_current_shift', '远洋暖流异动', '地脉潮汛', '魔潮与暖流交汇，群岛间的洋流开始偏离旧航路。',
    [{ slot: 'heat', min: 48 }, { slot: 'mana', min: 38 }], ['warm_current_shift'],
    ({ region, tags, location }) => (location.isMaritime || ['coast', 'coast_east', 'ocean', 'island', 'port'].some(tag => tags.has(tag)))
      && !tags.has('lake') && region?.id !== 'beast_steppe'),
  prototype('wilderness_pestilence', '荒野疫病流窜', '生态失衡', '旱风掠过失序的荒野，疫病在群落间蔓延，兽群避开旧水源。',
    [{ slot: 'imbalance', min: 52 }, { slot: 'drought', min: 56 }, { slot: 'cold', max: 45 }], ['wildlife_pestilence', 'wildlife_avoidance'],
    ({ region, tags, location }) => !location.sanctuary && location.isOutdoor !== false && !tags.has('holy') && !region?.coldBias && !tags.has('arctic'))
]);

const clampPhenology = (value, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const fraction = value => clampPhenology(value, 0, 1);
const mod = (value, size) => ((value % size) + size) % size;
const slotSeason = slot => Math.floor(mod(Math.floor(slot / SLOTS_PER_DAY), DAYS_PER_SEASON * 4) / DAYS_PER_SEASON);

function phenologyShelterBase(location, tags) {
  return location.sanctuary ? 100 : location.isOutdoor === false ? 82
    : SETTLED_SITE_TAGS.some(tag => tags.has(tag)) ? 72
      : HAZARDOUS_SITE_TAGS.some(tag => tags.has(tag)) ? 40 : 48;
}

function readEnvironmentSafety(location, tags, weather, hasDisaster) {
  const severity = ENVIRONMENT_WEATHER_SEVERITY[weather.kind] || 5;
  return clampPhenology(phenologyShelterBase(location, tags) - 0.23 * severity - (hasDisaster ? 28 : 0));
}

function readEnvironmentIntensity(weather, axes) {
  const thermal = 2 * Math.abs((axes.effectiveTemp ?? 50) - 50);
  const moisture = 2 * Math.abs((axes.effectiveMoist ?? 50) - 50);
  const severity = ENVIRONMENT_WEATHER_SEVERITY[weather.kind] || 5;
  return clampPhenology(0.35 * thermal + 0.2 * moisture + 0.45 * severity);
}

function environmentOf(input = {}) {
  const view = input.environment || input.currentRegion?.environment;
  const location = view?.location || input.location || {};
  const region = input.currentRegion || input.regions?.[location.regionId];
  const subRegion = input.currentSubRegion || region?.subRegions?.find(row => row.id === location.subRegionId);
  const local = subRegion || region;
  if (!view && !local) return input;
  const axes = local?.axes || {};
  const weather = view?.weather || local?.base || {};
  const specialKind = view?.specialKind ?? local?.special?.kind ?? input.specialKind;
  const hasDisaster = view?.hasDisaster ?? Boolean(input.hasDisaster || weather.kind === 'disaster' || specialKind === 'disaster'
    || (!subRegion && region?.hasDisaster));
  const resolvedAxes = view?.axes || {};
  const temperature = resolvedAxes.temperature ?? axes.effectiveTemp;
  const moisture = resolvedAxes.moisture ?? axes.effectiveMoist;
  return {
    ...view,
    seed: view?.seed ?? input.seed,
    location,
    time: view?.time || input.time,
    axes: {
      temperature, moisture, mana: resolvedAxes.mana ?? axes.effectiveMagic,
      safety: resolvedAxes.safety ?? readEnvironmentSafety(location, readPhenologySiteTags(location).tags, weather, hasDisaster),
      intensity: resolvedAxes.intensity ?? readEnvironmentIntensity(weather, { effectiveTemp: temperature, effectiveMoist: moisture })
    },
    weather,
    hasDisaster,
    specialKind,
    droughtWarn: view?.droughtWarn ?? region?.droughtWarn ?? input.droughtWarn,
    localSurprise: input.localSurprise || view?.localSurprise,
    celestial: { ...input.celestial, ...view?.celestial },
    forecastNext: view?.forecastNext || input.forecastNext || region?.forecastNext
  };
}

function readPhenologySiteTags(location) {
  const region = REGION_BY_ID[location.regionId];
  const candidate = SUBREGION_BY_ID[location.subRegionId];
  const subRegion = candidate?.regionId === region?.id ? candidate : undefined;
  const regionTags = region?.tags || [];
  const tags = new Set(subRegion ? [...regionTags.filter(tag => INHERITABLE_REGION_TAGS.has(tag)), ...subRegion.tags] : regionTags);
  for (const [tag, present] of Object.entries(location.microTags || {})) {
    if (!present) continue;
    // These flags also inherit macro-region tags. A resolved inland site uses local tags.
    if (subRegion && (tag === 'forest' || tag === 'coast' || tag === 'swamp')) continue;
    tags.add(tag);
  }
  const leafRaw = String(location.raw || '').split(/[-·]/).pop() || '';
  if (/港|海岸|沿海|海湾|群岛|环礁/.test(leafRaw)) tags.add('coast');
  if (/沼泽|湿地/.test(leafRaw)) tags.add('swamp');
  return { region, subRegion, tags };
}

function readSite(snapshot) {
  const view = environmentOf(snapshot);
  const location = view.location || {};
  const { region, subRegion, tags } = readPhenologySiteTags(location);
  const time = view.time || {};
  const season = Number.isInteger(time.seasonIndex) ? clampPhenology(time.seasonIndex, 0, 3)
    : time.month >= 1 && time.month <= 12 ? Math.floor((time.month - 1) / 3)
      : Number.isSafeInteger(time.totalSlots) ? slotSeason(time.totalSlots) : 0;
  const dayInSeason = time.month >= 1 && time.month <= 12
    ? mod(time.month - 1, 3) * 30 + clampPhenology(time.day || 1, 1, 30) - 1 : HISTORY_SLOTS;
  const totalSlots = Number.isSafeInteger(time.totalSlots) ? time.totalSlots
    : (season * DAYS_PER_SEASON + dayInSeason) * SLOTS_PER_DAY;
  return { view, location, region, subRegion, tags, season, totalSlots,
    coldSite: isColdSite(region, tags), climateFamily: CLIMATE_FAMILY_BY_TYPE[region?.climateType] || 'temperate_open',
    seed: view.seed ?? snapshot.seed ?? 'astaria-default' };
}

function normalAxes(site, season) {
  const base = site.region?.seasonal[season] || [50, 50, 50];
  return Object.fromEntries(CLIMATE_AXES.map((axis, index) => [axis,
    clampPhenology(base[index] + (site.subRegion?.axisDelta?.[CLIMATE_DELTAS[index]] || 0))
  ]));
}

function estimateSlot(site, slot, normal) {
  const day = Math.floor(slot / SLOTS_PER_DAY);
  const key = `phenology|${site.seed}|${site.region?.id || ''}|${site.subRegion?.id || ''}|${day}`;
  const jitter = (axis, spread) => (2 * rand01(`${key}|${axis}`) - 1) * spread;
  // The canonical calendar has 30-day months. The blue moon is full on days 15 and 16.
  const dayOfMonth = mod(day, 30) + 1;
  const manaTide = dayOfMonth === 15 || dayOfMonth === 16;
  const temperature = clampPhenology(normal.temperature + jitter('temperature', 9) + [0, 5, 1, -5][mod(slot, SLOTS_PER_DAY)]);
  const moisture = clampPhenology(normal.moisture + jitter('moisture', 9));
  const mana = clampPhenology(normal.mana + jitter('mana', 7) + (manaTide ? 12 : 0));
  const intensity = clampPhenology(0.7 * Math.abs(temperature - 50) + 0.4 * Math.abs(moisture - 50) + jitter('intensity', 5));
  const shelter = phenologyShelterBase(site.location, site.tags);
  return { temperature, moisture, mana, intensity, safety: clampPhenology(shelter - 0.15 * intensity),
    manaTide, manaEbb: dayOfMonth === 30 || dayOfMonth === 1 };
}

function overlayReadings(estimate, view, creaturePicked) {
  const axes = view.axes || view;
  const readings = { ...estimate };
  for (const axis of [...CLIMATE_AXES, 'safety', 'intensity']) {
    if (Number.isFinite(axes[axis])) readings[axis] = clampPhenology(axes[axis]);
  }
  readings.weatherKind = typeof view.weather === 'string' ? view.weather : view.weather?.kind;
  readings.weatherIcon = view.weather?.icon;
  readings.manaTide = view.celestial?.blueMoon?.manaTide ?? view.manaTide ?? estimate.manaTide;
  readings.manaEbb = view.celestial?.blueMoon?.manaEbb ?? view.manaEbb ?? estimate.manaEbb;
  readings.eternalNight = view.celestial?.eternalNight ?? view.eternalNight;
  readings.whiteNight = view.weather?.whiteNight || (view.celestial?.arcticWhiteNight ?? view.whiteNight);
  readings.celestialPeak = view.celestial?.cometPeak || view.celestial?.meteorPeak;
  readings.specialKind = view.specialKind ?? view.special?.kind;
  readings.disaster = Boolean(view.hasDisaster || readings.weatherKind === 'disaster' || readings.specialKind === 'disaster');
  readings.localKind = view.localSurprise?.kind;
  readings.encounter = Boolean((creaturePicked ?? view.creaturePicked)?.length);
  readings.droughtWarn = view.droughtWarn;
  return readings;
}

function resolveWeatherPulse(kind = 'cloudy', icon) {
  const k = kind || 'cloudy';
  return WEATHER_PRESSURE_TABLE[`${k}:${icon || '*'}`] || WEATHER_PRESSURE_TABLE[`${k}:*`] || ZERO_PULSE;
}

function collectEventKeys(readings) {
  return [
    readings.manaTide && 'mana_tide',
    readings.manaEbb && 'mana_ebb',
    readings.eternalNight && 'eternal_night',
    readings.whiteNight && 'white_night',
    readings.disaster && 'disaster',
    readings.specialKind === 'mana' && 'special_mana',
    (readings.specialKind === 'celestial' || readings.celestialPeak) && 'special_celestial',
    readings.localKind === 'sovereign' && 'local_sovereign',
    readings.localKind === 'grace' && 'local_grace',
    readings.encounter && 'creature_encounter',
    readings.droughtWarn && 'drought_warn'
  ].filter(Boolean);
}

function pressureDrivers({ temperature, moisture, mana, intensity, safety }, normal, coldSite) {
  const thermalAnomaly = temperature - normal.temperature;
  const absHeat = fraction((temperature - 44) / 36);
  const anomHeat = fraction((thermalAnomaly - 7) / 20) * fraction((temperature - 24) / 20);
  const coldThaw = Number(coldSite) * 0.52 * fraction((temperature - Math.max(28, normal.temperature + 6)) / 20);
  const cold = fraction((36 - temperature) / 28);
  const drought = fraction((46 - moisture) / 32);
  const extreme = Math.max(0.7 * drought + 0.3 * absHeat, 0.6 * cold);
  return {
    heat: clampPhenology(Math.max(absHeat, anomHeat, coldThaw) + 0.35 * fraction((thermalAnomaly - 16) / 28), 0, 1.25),
    cold,
    drought,
    mana: fraction((mana - 44) / 34),
    imbalance: clampPhenology(0.50 * fraction((intensity - 22) / 50) + 0.42 * fraction((62 - safety) / 40)
      + 0.22 * fraction((extreme - 0.52) / 0.42), 0, 1.15)
  };
}

function advancePressure(state, base, pulse) {
  const previous = state.value;
  if (state.cooldown > 0) {
    state.value *= COOLDOWN_DECAY;
    state.cooldown--;
    state.released = false;
  } else {
    const drive = clampPhenology(base + Math.max(0, pulse), 0, MAX_DRIVE);
    const retention = Math.max(MIN_RETENTION, 1 - BASE_DECAY - RELIEF_GAIN * Math.max(0, -pulse));
    state.value = clampPhenology(previous * retention + DRIVE_GAIN * drive * Math.max(0, 1 - previous / PRESSURE_CAP));
    state.released = state.value >= RELEASE_THRESHOLD;
    if (state.released) state.cooldown = COOLDOWN_SLOTS;
  }
  const change = state.value - previous;
  state.trend = change >= 0.5 ? 'rising' : change <= -0.5 ? 'falling' : 'steady';
}

// Historical samples can be flat readings, environment views, or floor records with a snapshot.
// Timestamped samples use their actual slot. Undated sequences are ordered oldest to newest.
function historyBySlot(history, site) {
  const bySlot = new Map();
  if (!Array.isArray(history)) return bySlot;
  history.forEach((row, index) => {
    if (!row) return;
    const view = environmentOf(row.snapshot || row);
    const location = view.location;
    if (location?.regionId && location.regionId !== site.location.regionId) return;
    if (location?.subRegionId && location.subRegionId !== site.location.subRegionId) return;
    const slot = view.time?.totalSlots ?? view.totalSlots ?? row.totalSlots ?? (site.totalSlots - history.length + index);
    if (!Number.isSafeInteger(slot) || slot < site.totalSlots - MAX_REPLAY_SLOTS || slot > site.totalSlots) return;
    const creaturePicked = row.creaturePicked?.length ? row.creaturePicked : bySlot.get(slot)?.creaturePicked;
    bySlot.set(slot, { view, creaturePicked });
  });
  return bySlot;
}

function replayPressure(snapshot, site, history) {
  const bySlot = historyBySlot(history, site);
  const slots = Object.fromEntries(SLOT_IDS.map(id => [id, {
    id, ...SLOT_CONFIG[id], releaseThreshold: RELEASE_THRESHOLD, value: 0, trend: 'steady', cooldown: 0, released: false
  }]));
  const oldest = [...bySlot.keys()].reduce((start, slot) => Math.min(start, slot), site.totalSlots - HISTORY_SLOTS);
  let current;
  for (let offset = oldest - site.totalSlots; offset <= 0; offset++) {
    const slot = site.totalSlots + offset;
    const isCurrent = offset === 0;
    const normal = normalAxes(site, isCurrent ? site.season : slotSeason(slot));
    const sample = bySlot.get(slot);
    const estimate = estimateSlot(site, slot, normal);
    const view = isCurrent ? site.view : sample?.view || {};
    const creaturePicked = isCurrent ? snapshot.creaturePicked ?? sample?.creaturePicked : sample?.creaturePicked;
    const readings = overlayReadings(estimate, view, creaturePicked);
    const drivers = pressureDrivers(readings, normal, site.coldSite);
    const weatherPulse = resolveWeatherPulse(readings.weatherKind, readings.weatherIcon);
    const eventPulses = collectEventKeys(readings).map(key => EVENT_PULSE_TABLE[key]);
    if (isCurrent) current = readings;
    for (const id of SLOT_IDS) {
      const pulse = eventPulses.reduce((sum, event) => sum + (event[id] ?? 0), weatherPulse[id] ?? 0);
      advancePressure(slots[id], drivers[id], pulse);
    }
  }
  return { slots, current };
}

// Both public evaluators accept a world snapshot or its environment view and optional prior samples.
function computePressureSlots(snapshot = {}, history) {
  return replayPressure(snapshot, readSite(snapshot), history).slots;
}

function evaluatePhenology(snapshot = {}, history) {
  const site = readSite(snapshot);
  const { slots, current } = replayPressure(snapshot, site, history);
  const entries = PHENOLOGY_PROTOTYPES.map(({ matchesSite, requirements: bounds, ...entry }) => {
    const requirements = bounds.map(bound => {
      const { value } = slots[bound.slot];
      const met = bound.min != null ? value >= bound.min : value <= bound.max;
      const ratio = met ? 1 : bound.min != null ? value / bound.min : bound.max / value;
      return { ...bound, value, ratio, met };
    });
    const siteMatches = Boolean(matchesSite({ ...site, safety: current.safety }));
    return { ...entry, requirements, siteMatches, active: siteMatches && requirements.every(requirement => requirement.met) };
  });
  const active = entries.filter(entry => entry.active);
  const worldTags = [...new Set(active.flatMap(entry => entry.worldTags))];
  return { slots, entries, active, worldTags, projection: projectPhenology(site, slots) };
}

function projectPhenology({ climateFamily, location }, slots) {
  const dominantSlots = Object.values(slots).filter(slot => slot.value >= 45)
    .sort((a, b) => b.value - a.value).slice(0, 3);
  const [lead, second] = dominantSlots;
  if (!lead) return { climateFamily, tier: 'calm', dominantSlots, cue: CALM_PROJECTION_CUE };
  const tier = lead.released ? 'releasing' : lead.value >= 75 ? 'critical' : 'elevated';
  const cell = CLIMATE_PROJECTION_MATRIX[climateFamily][lead.id];
  const suffix = second?.value >= 55 ? COMPOUND_PROJECTION_RULES[[lead.id, second.id].sort().join('+')] : '';
  const baseCue = (tier === 'elevated' ? cell.elevated : cell.critical) + (suffix ? `；${suffix}` : '');
  const cue = location.sanctuary ? `结界外${baseCue}，帷幕内仍维持恒温静谧` : baseCue;
  return { climateFamily, tier, dominantSlots, cue };
}

function projectPhysicalTempC(snapshot = {}) {
  const site = readSite(snapshot);
  const base = normalAxes(site, site.season).temperature;
  const effective = (site.view.axes || site.view).temperature;
  // The sanctuary reference is 21°C, inside the 40–60 spline segment.
  const calibratedAxis = site.location.sanctuary ? 40 + (21 - 10) * (60 - 40) / (22 - 10)
    : clampPhenology(base + THERMAL_INERTIA_BY_FAMILY[site.climateFamily] * ((Number.isFinite(effective) ? effective : base) - base));
  const upper = CELSIUS_SPLINE_KNOTS.findIndex(([x], index) => index > 0 && calibratedAxis <= x);
  const [x0, y0] = CELSIUS_SPLINE_KNOTS[upper - 1];
  const [x1, y1] = CELSIUS_SPLINE_KNOTS[upper];
  const c = site.location.sanctuary ? 21 : y0 + (y1 - y0) * (calibratedAxis - x0) / (x1 - x0);
  // A positive sub-tenth reading must not round back onto the freezing boundary.
  const celsius = calibratedAxis > 24 ? Math.max(0.1, Math.round(c * 10) / 10) : Math.round(c * 10) / 10 + 0;
  return { celsius, display: `${Math.round(c)}°C`, calibratedAxis };
}

// ---- icons.js ----
// Custom parchment/engrave-style monochrome & tinted SVG weather icons + Emoji fallback + Moon phase SVG

const EMOJI_MAP = {
  sun: '☀️',
  clear_night: '🌙',
  partly: '⛅',
  cloudy: '☁️',
  fog: '🌫️',
  wind: '💨',
  rain: '🌧️',
  thunder: '⛈️',
  snow: '❄️',
  sand_heat: '🏜️',
  celestial: '✨',
  magic: '🔮',
  grace: '🕊️',
  sovereign: '👑',
  disaster: '⚠️'
};

const SVG_PATHS = {
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/>',
  clear_night: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z"/><path d="M17 5v2M16 6h2"/>',
  partly: '<path d="M10 6.5a3.2 3.2 0 0 1 4.2 3"/><path d="M11 3v1.5M6.3 5.2l1 1M15.7 5.2l-1 1"/><path d="M7.5 18.5h9a3.5 3.5 0 0 0 .5-6.95A4.8 4.8 0 0 0 7.7 10.7a3.8 3.8 0 0 0-.2 7.8Z"/>',
  cloudy: '<path d="M7 18.5h10a4 4 0 0 0 .6-7.95A5.2 5.2 0 0 0 7.5 9.6a4.2 4.2 0 0 0-.5 8.9Z"/>',
  fog: '<path d="M6.5 11.5h11a3.2 3.2 0 0 0 .4-6.35A4.4 4.4 0 0 0 9.4 4.3a3.6 3.6 0 0 0-2.9 7.2Z"/><path d="M4 15h16M6 18.5h12"/>',
  wind: '<path d="M3.5 9.5h12a2.5 2.5 0 1 0-2.5-2.5M3.5 14h15a2.5 2.5 0 1 1-2.5 2.5M3.5 17.5h7.5"/>',
  rain: '<path d="M7 14.5h10a3.5 3.5 0 0 0 .5-6.95A4.8 4.8 0 0 0 8.2 6.7a3.8 3.8 0 0 0-1.2 7.8Z"/><path d="M8.5 17.5l-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3"/>',
  thunder: '<path d="M7 14h10a3.5 3.5 0 0 0 .5-6.95A4.8 4.8 0 0 0 8.2 6.2a3.8 3.8 0 0 0-1.2 7.8Z"/><path d="M13 14l-2.5 4h3l-2 4.5"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/><path d="m10 5 2 2 2-2M10 19l2-2 2 2"/>',
  sand_heat: '<path d="M3 16.5c3-2.5 6-2.5 9 0s6 2.5 9 0M4 12h13a2.2 2.2 0 1 0-2.2-2.2"/><circle cx="17.5" cy="6.5" r="2.2"/>',
  celestial: '<path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9-1.9 5.6-1.9-5.6-5.6-1.9 5.6-1.9Z"/><circle cx="18.5" cy="17.5" r="1.3"/>',
  magic: '<path d="M12 3l3.2 5.8L21 12l-5.8 3.2L12 21l-3.2-5.8L3 12l5.8-3.2Z"/><circle cx="12" cy="12" r="2.2"/>',
  grace: '<path d="M12 3.5c-1.5 3-4.5 5-7 5.5 1 3.5 3.8 6 7 6s6-2.5 7-6c-2.5-.5-5.5-2.5-7-5.5Z"/><path d="M12 15v5.5M9 18.5h6"/>',
  sovereign: '<path d="M4 17l2-9 6 4 6-4 2 9H4Z"/><path d="M5 20h14"/>',
  disaster: '<path d="M12 3.5 2.8 19.5h18.4L12 3.5Z"/><path d="M12 10v4.5M12 17.2h.01"/>'
};

const ICON_COLORS = {
  sun: '#d97706',
  clear_night: '#6366f1',
  partly: '#ca8a04',
  cloudy: '#64748b',
  fog: '#94a3b8',
  wind: '#0891b2',
  rain: '#2563eb',
  thunder: '#7c3aed',
  snow: '#38bdf8',
  sand_heat: '#d97706',
  celestial: '#a855f7',
  magic: '#14b8a6',
  grace: '#eab308',
  sovereign: '#ec4899',
  disaster: '#dc2626'
};

function renderWeatherIcon(key, mode, size) {
  const sz = size || 16;
  const k = SVG_PATHS[key] ? key : 'magic';
  if (mode === 'emoji') {
    const em = EMOJI_MAP[k] || '✨';
    return `<span class="aw-icon-emoji" style="font-size:${Math.round(sz * 0.92)}px;line-height:1">${em}</span>`;
  }
  const color = ICON_COLORS[k] || 'currentColor';
  return `<svg class="aw-icon-svg" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG_PATHS[k]}</svg>`;
}

function renderMoonDot(illum, tint) {
  const pct = Math.max(0, Math.min(100, Number(illum) || 0));
  const op = (0.25 + 0.75 * (pct / 100)).toFixed(2);
  return `<span class="aw-moon-orb" style="--moon-tint:${tint};opacity:${op};box-shadow:0 0 ${Math.round(pct / 14)}px ${tint}"></span>`;
}

// ---- bridge.js ----
// AI Prompt Bridge & Per-Floor Chat Variable Persistence
// Strictly avoids touching MVU stat_data; uses independent chat variables + 1 lightweight EJS worldbook bridge.
const VAR_STATE = 'astaria_weather_state';
const VAR_HISTORY = 'astaria_weather_history';
const VAR_INJECT = 'astaria_weather_inject';
const VAR_CREATURE_INJECT = 'astaria_creature_inject';
const STORY_YIELD_RULE = '[自由让步] 天气与遭遇以玩家正文为先，不强行套用词条。';
const VAR_CREATURE_CODEX = 'astaria_creature_codex';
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

const REALISM_RULE_ATMOSPHERE = '天象规则(氛围感): 仅作氛围与非战斗互动，严禁借天象擅改战斗协议数值或造必死绝境。';
const REALISM_RULE_BETA = '天象规则(最真实演算·测试版): 须真实演算天象与极端气象对剧情、状态、探索及战斗的实质影响（雷雨触电、冰雹/风暴伤与遮蔽视野、烈风致漂流物/探索机遇、极寒暑耗体等）；危局可致真实伤亡或逆转，须因果自洽公正，禁无端秒杀。';

function getBridgeStorage(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    if (h.top && h.top.localStorage && typeof h.top.localStorage.getItem === 'function') return h.top.localStorage;
  } catch (e) { /* ignore */ }
  try {
    if (h.localStorage && typeof h.localStorage.getItem === 'function') return h.localStorage;
  } catch (e) { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') return localStorage;
  } catch (e) { /* ignore */ }
  return null;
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

function buildPureChassisPrompt(snapshot, phenologyInput) {
  const env = environmentOf(snapshot);
  const t = snapshot.time || env.time || {};
  const loc = env.location || snapshot.location || {};
  const reg = snapshot.currentRegion || snapshot.regions?.[loc.regionId] || {};
  const sub = snapshot.currentSubRegion || reg.subRegions?.find(row => row.id === loc.subRegionId) || {};
  const weather = env.weather || sub.base || reg.base || {};
  const { safety, mana, intensity } = env.axes || {};
  const { tags } = readPhenologySiteTags(loc);
  const settled = ['city', 'church', 'academy', 'port', 'citySquare'].some(tag => tags.has(tag));
  const security = loc.sanctuary ? '结界内安宁隔绝' : safety >= 75 || (settled && safety >= 62) ? '城垣安宁平稳' : safety >= 45 ? '乡野平缓' : '荒野暗藏杀机';
  const pulse = mana < 30 ? '魔力微弱沉寂' : mana < 65 ? '魔力清润流转' : '魔力如潮躁动';
  const futureKind = env.forecastNext?.[0]?.weather?.kind || env.forecastNextKind || '';
  const trend = !futureKind || futureKind === weather.kind ? '天色暂稳' : /snow|cold/.test(futureKind) ? '寒意将深' : /clear/.test(futureKind) ? '晴朗渐开' : '阴云渐合，似有风雨欲来';
  const sky = env.celestial?.eternalNight ? '极夜幽暗无日' : env.celestial?.arcticWhiteNight ? '白夜浅暮，光照不落' : env.celestial?.blueMoon?.manaTide ? '青月潮汐牵动空气与月光' : '三轮明月依时显影';
  const phenology = phenologyInput || evaluatePhenology(snapshot);
  const phenologyMonitorLine = formatPureChassisPhenologyLine(phenology, loc);
  return `<weather_current>\n[纯底盘留白模式] 时空：${t.era || '当前'}纪元${t.year || ''}年${t.month || ''}月${t.day || ''}日，${t.periodLabel || ''}；地点：${reg.name || '所在大区'}${sub.name ? ` · ${sub.name}` : ''}。\n底色：${weather.label || '基础天色'}，${reg.tempLabel || '冷暖适中'}，${reg.moistLabel || '湿风平缓'}，${sky}。\n环境感官：${security}，${pulse}，${intensity >= 70 ? '风暴烈势' : intensity >= 40 ? '气候起伏' : '气候平缓'}；${trend}。\n${phenologyMonitorLine}\n[纯底盘留白模式] 仅提供客观时令、天色与物候蓄压监测底色；蓄压读数仅表水土气候演化倾向而非既定剧情事件，未知异变、特殊遭遇与生态反应均由当前剧情自由推演，严禁强行套用外部世界书或图鉴固定词条。\n</weather_current>`;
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
  let totalChars = 0;
  let totalTokens = 0;
  let atmosBaseChars = 0;
  let atmosBaseTokens = 0;
  let weatherLoreChars = 0;
  let weatherLoreTokens = 0;
  let briefChars = 0;
  let briefTokens = 0;
  let phenologyChars = 0;
  let phenologyTokens = 0;
  if (snapshot && snapshot.time && snapshot.location && snapshot.currentRegion) {
    const fullTxt = buildPromptText(snapshot, extraOpts);
    totalChars = fullTxt.length;
    totalTokens = estimateTextTokens(fullTxt);

    const loreMatch = fullTxt.match(/<weather_lore>[\s\S]*?<\/weather_lore>/);
    const loreTxt = loreMatch ? loreMatch[0] : '';
    weatherLoreChars = loreTxt.length;
    weatherLoreTokens = estimateTextTokens(loreTxt);

    const currentMatch = fullTxt.match(/<weather_current>[\s\S]*?<\/weather_current>/);
    const currentTxt = currentMatch ? currentMatch[0] : fullTxt;
    const currentLines = currentTxt.split('\n');
    const briefLines = [];
    const phenoLines = [];
    const baseLines = [];
    const activePhenoSummary = extraOpts?.phenology?.active?.[0]?.summary || '';
    for (const line of currentLines) {
      if (line.startsWith('本区各子区实况:') || line.startsWith('全大陆此刻简况(')) {
        briefLines.push(line);
      } else if (line.startsWith('物候监测：') || (activePhenoSummary && line === activePhenoSummary)) {
        phenoLines.push(line);
      } else {
        baseLines.push(line);
      }
    }
    const briefTxt = briefLines.join('\n');
    briefChars = briefTxt.length;
    briefTokens = estimateTextTokens(briefTxt);

    const phenoTxt = phenoLines.join('\n');
    phenologyChars = phenoTxt.length;
    phenologyTokens = estimateTextTokens(phenoTxt);

    const baseTxt = baseLines.join('\n');
    atmosBaseChars = baseTxt.length;
    atmosBaseTokens = estimateTextTokens(baseTxt);
  }
  const creatureText = extraOpts?.creatureText || '';
  const creatureChars = creatureText.length;
  const creatureTokens = estimateTextTokens(creatureText);
  return {
    atmosChars,
    atmosTokens,
    realismChars,
    realismTokens,
    deltaChars: Math.max(0, realismChars - atmosChars),
    deltaTokens: Math.max(0, realismTokens - atmosTokens),
    atmosBaseChars,
    atmosBaseTokens,
    weatherLoreChars,
    weatherLoreTokens,
    briefChars,
    briefTokens,
    phenologyChars,
    phenologyTokens,
    creatureChars,
    creatureTokens,
    totalChars: totalChars + creatureChars,
    totalTokens: totalTokens + creatureTokens
  };
}

const BRIDGE_BOOK_NAME = '阿斯塔利亚天象同步';
const BRIDGE_ENTRY_NAME = '[DLC][天气][前端天象同步注入]';

const LORE_KEEP_FIELDS = new Set(['旅人手记', '星象纪要', '观察手记', '景象', '旅途钩子']);
const LORE_SHORT_GATE_FIELDS = new Set(['源头', '交融源头', '核心门槛']);
const LORE_STRIP_FIELDS = new Set([
  '天象层级', '气象层级', '预报简介', '地图简介', '适用大区', '影响大区',
  '适用子区', '专属子区', '精细子区', '触发时段', '适用月份', '气象图标',
  '图标', '图鉴配图', '配图', '插图', '图片', '常见地带', '显现地带',
  '出现条件', '触发倾向', '时令倾向', '影响提示'
]);

function formatWeatherLoreForPrompt(entry) {
  const raw = String((entry && entry.content) || '').trim();
  if (!raw) return '';
  const lines = raw.split(/\r?\n/);
  const head = (lines[0] && /:/.test(lines[0]) && !/^\s/.test(lines[0])) ? lines[0].trim() : '';
  const bodyLines = head ? lines.slice(1) : lines;

  const parsedFields = [];
  let curField = '';
  let curBuf = [];
  const flushField = () => {
    if (!curField && !curBuf.length) return;
    parsedFields.push({ field: curField, text: curBuf.join(' ').trim() });
    curField = '';
    curBuf = [];
  };

  for (const ln of bodyLines) {
    const m = /^\s*([^:\n：]{1,18})\s*[:：]\s*(.*)$/.exec(ln);
    if (m) {
      flushField();
      curField = m[1].trim();
      if (m[2].trim()) curBuf.push(m[2].trim());
    } else if (ln.trim()) {
      curBuf.push(ln.trim());
    }
  }
  flushField();

  if (!parsedFields.some(f => f.field)) {
    return raw;
  }

  const kept = [];
  for (const f of parsedFields) {
    if (!f.field) continue;
    if (LORE_STRIP_FIELDS.has(f.field)) continue;
    if (LORE_KEEP_FIELDS.has(f.field)) {
      if (f.text) kept.push(`  ${f.field}: ${f.text}`);
    } else if (LORE_SHORT_GATE_FIELDS.has(f.field) && f.text) {
      const compactGate = f.text.length > 65 ? `${f.text.slice(0, 62)}…` : f.text;
      kept.push(`  ${f.field}: ${compactGate}`);
    }
  }

  if (!kept.length) return raw;
  return (head ? [head, ...kept] : kept).join('\n');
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
  lines.push('[系统接管声明] 依本栏与 <weather_lore> 描写，严禁推翻重抽。');
  const subName = (snapshot.currentSubRegion && snapshot.currentSubRegion.name) || (loc.subRegion && loc.subRegion.name) || '';
  const shortDay = String(t.weekday || '').replace(/^星期/, '周');
  lines.push(`时间:${t.era}纪元${t.year}年${t.month}月${t.day}日[${t.periodLabel}·${shortDay}]${t.festival ? `·${t.festival}` : ''} | 地:${reg.name}${subName ? ` · ${subName}` : ''}${loc.isOutdoor ? '' : '(室内)'}`);

  if (loc.sanctuary) {
    lines.push(`结界内: 恒温常润(${loc.sanctuary.name}庇护生效中; 城外:${reg.base.label}${reg.special ? `·${reg.special.name}` : ''})`);
  } else {
    const overrideNote = reg.base && reg.base.overriddenFrom ? `(突发覆写,原预报:${reg.base.overriddenFrom})` : '';
    lines.push(`天色:${reg.base.label}${overrideNote} | 体感:${reg.tempLabel} | 湿风:${reg.moistLabel}`);
  }
  if (reg.narrativeSync && reg.narrativeSync.rawText) {
    lines.push(`正文/${reg.narrativeSync.source}同步: 已捕获「${reg.narrativeSync.rawText}」，实况已覆写。`);
  }
  if (cel.eternalNight) {
    lines.push('全域天象覆写: 【阿斯塔利亚的永夜】降临中，室外无光暗夜（禁日光/夕阳）。');
  }
  if (snapshot.hasMageBias && snapshot.effectiveMageBias) {
    const b = snapshot.effectiveMageBias;
    const fmt = v => (v > 0 ? `+${v}` : `${v}`);
    lines.push(`术法三维扰动: 寒暑${fmt(b.temp)}/水汽${fmt(b.moist)}/魔力${fmt(b.magic)}`);
  }

  const triggeredEntries = [];
  if (!loc.sanctuary) {
    if (reg.special && reg.special.kind !== 'disaster') {
      lines.push(`大区天象: ${reg.special.name}（${reg.special.summary}）`);
      if (reg.special.entry && reg.special.entry.content) triggeredEntries.push(reg.special.entry);
    } else if (reg.special && reg.special.kind === 'disaster') {
      lines.push(`大区灾厄: ${reg.special.name}（${reg.special.stage}）`);
    }
  }

  const globalList = Array.isArray(snapshot.globalPhenomena) ? snapshot.globalPhenomena : [];
  if (globalList.length) {
    lines.push(`全大陆共鸣: ${globalList.map(g => `${g.name}${g.summary ? `（${g.summary}）` : ''}`).join('；')}`);
    globalList.forEach(g => {
      if (g && g.entry && g.entry.content && !triggeredEntries.some(e => e.name === g.name)) {
        triggeredEntries.push(g.entry);
      }
    });
  }

  if (snapshot.localSurprise && !loc.sanctuary && (!reg.special || reg.special.name !== snapshot.localSurprise.name)) {
    lines.push(`局部天象: ${snapshot.localSurprise.name}（${snapshot.localSurprise.summary}）`);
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
    lines.push(`星穹节点: ${astroNotes.join('；')}`);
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
  const phenology = opt.phenology?.active?.[0];
  if (phenology) lines.push(phenology.summary);
  lines.push(STORY_YIELD_RULE, '</weather_current>');

  const recentLoreSet = opt.recentLoreNames instanceof Set
    ? opt.recentLoreNames
    : new Set(Array.isArray(opt.recentLoreNames) ? opt.recentLoreNames.map(String) : []);
  const fullDeliveredNames = [];

  if (triggeredEntries.length > 0) {
    lines.push('');
    lines.push('<weather_lore>');
    for (const e of triggeredEntries.slice(0, 2)) {
      if (recentLoreSet.has(e.name)) {
        lines.push(`续效：${bPair.open}${e.name}${bPair.close}仍在持续，沿用前文景象与设定。`);
      } else {
        const trimmed = formatWeatherLoreForPrompt(e);
        if (trimmed) {
          lines.push(trimmed);
          fullDeliveredNames.push(e.name);
        }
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
  }

  return { text: lines.join('\n'), fullDeliveredNames };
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
      narrativeSync: r.narrativeSync || null,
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
    celestial: snapshot.celestial,
    upcomingCelestial: snapshot.upcomingCelestial,
    hiddenLoreNames: Array.isArray(snapshot.hiddenLoreNames) ? snapshot.hiddenLoreNames : [],
    location: {
      raw: snapshot.location.raw,
      regionId: snapshot.location.regionId,
      regionName: snapshot.location.region.name,
      subRegionId: snapshot.location.subRegionId || '',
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
      seed: snapshot.environment.seed,
      location: snapshot.environment.location,
      time: snapshot.environment.time,
      axes: snapshot.environment.axes,
      weather: snapshot.environment.weather,
      hasDisaster: snapshot.environment.hasDisaster,
      specialKind: snapshot.environment.specialKind,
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

function saveWeatherToChat(host, msgId, snapshot, prepareCreature, onPhenology, readSilentCreature) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.getVariables !== 'function' || typeof h.insertOrAssignVariables !== 'function') return false;

  const compact = buildCompactSnapshot(snapshot);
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
  let history = readWeatherHistory(chatVars).filter(row => msgId == null || Number(row.msgId) <= Number(msgId));
  const recentLoreNames = collectRecentFullLoreNames(history, msgId);
  const creature = pureChassisMode
    ? { enabled: true, unlocked: chatVars[VAR_CREATURE_CODEX] || {}, ...readSilentCreature?.(chatVars), promptText: '' }
    : prepareCreature?.(history, chatVars[VAR_CREATURE_CODEX] || {}, chatVars);
  const phenology = evaluatePhenology(creature?.pickedId ? { ...snapshot, creaturePicked: [creature.pickedId] } : snapshot, history);
  onPhenology?.(phenology);
  const promptRes = buildPromptResult(snapshot, {
    pureChassisMode,
    memoShare,
    realismMode,
    bracketPair,
    continentBrief,
    subRegionBrief,
    recentLoreNames,
    phenology
  });
  const promptText = promptRes.text;

  if (msgId != null && isFinite(Number(msgId))) {
    const id = Number(msgId);
    const prior = history.find(item => Number(item.msgId) === id);
    const sameScene = creature?.scene && creature.scene.key === prior?.creatureScene?.key;
    const creaturePicked = creature?.pickedId ? [creature.pickedId]
      : sameScene || !creature?.enabled ? prior?.creaturePicked || [] : [];
    history = history.filter(item => Number(item.msgId) !== id);
    const floor = { msgId: id, snapshot: compact, loreFull: promptRes.fullDeliveredNames };
    if (creaturePicked.length) floor.creaturePicked = creaturePicked;
    if (creature?.scene) floor.creatureScene = creature.scene;
    if (creature?.revealedId) floor.creatureRevealed = creature.revealedId;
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
    const patch = {
      [VAR_STATE]: compact,
      [VAR_HISTORY]: history,
      [VAR_INJECT]: injectObj,
      ...(creature ? {
        [VAR_CREATURE_INJECT]: {
          msgId,
          text: creature.promptText ? `${creature.promptText}\n${STORY_YIELD_RULE}` : ''
        },
        [VAR_CREATURE_CODEX]: creature.unlocked,
        ...(creature.events ? { [CREATURE_JOURNAL_KEY]: creature.events } : {})
      } : {})
    };
    // Ordinary writes may deep-merge nested objects. Replace the codex projection on removals;
    // the array journal remains authoritative even on hosts exposing only the merge API.
    if (creature?.events && typeof h.replaceVariables === 'function' &&
        Object.keys(chatVars[VAR_CREATURE_CODEX] || {}).some(id => !creature.unlocked[id])) {
      h.replaceVariables({ ...chatVars, ...patch }, { type: 'chat' });
    } else h.insertOrAssignVariables(patch, { type: 'chat' });
    return true;
  } catch (e) {
    return false;
  }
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
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.getWorldbook !== 'function' || typeof h.createOrReplaceWorldbook !== 'function') {
    return { ok: false, reason: 'no_api' };
  }

  const ENTRY = {
    uid: 0,
    name: BRIDGE_ENTRY_NAME,
    enabled: true,
    strategy: {
      type: 'constant',
      keys: [],
      keys_secondary: { logic: 'and_any', keys: [] },
      scan_depth: 'same_as_global'
    },
    position: {
      type: 'at_depth',
      role: 'system',
      depth: 2,
      order: 504
    },
    content: [
      '<%- (function () {',
      "  const w = getLocalVar('astaria_weather_inject', { defaults: {} }) || {};",
      "  if (!w || !w.text) return '';",
      '  return w.text;',
      '})() _%>'
    ].join('\n'),
    probability: 100,
    recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
    effect: { sticky: null, cooldown: null, delay: null },
    extra: { source: 'astaria-weather', version: '1.3.2' }
  };

  const creatureEntry = {
    ...ENTRY,
    uid: 1,
    name: '[DLC][生物][前端生物生态注入]',
    position: { type: 'at_depth', role: 'system', depth: 0, order: 505 },
    content: ENTRY.content.replace(VAR_INJECT, VAR_CREATURE_INJECT)
  };
  const slots = [ENTRY, creatureEntry];
  try {
    let existing = [];
    try { existing = await h.getWorldbook(BRIDGE_BOOK_NAME); } catch (e) { existing = []; }
    if (slots.some(slot => {
      const current = Array.isArray(existing) && existing.find(e => e && e.name === slot.name);
      return !current || current.content !== slot.content || current.enabled !== true;
    })) {
      await h.createOrReplaceWorldbook(BRIDGE_BOOK_NAME, slots);
    }
    if (typeof h.getGlobalWorldbookNames === 'function' && typeof h.rebindGlobalWorldbooks === 'function') {
      const globals = await h.getGlobalWorldbookNames() || [];
      if (!globals.includes(BRIDGE_BOOK_NAME)) {
        await h.rebindGlobalWorldbooks(globals.concat(BRIDGE_BOOK_NAME));
      }
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e && e.message };
  }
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

function extractNarrativeBodyForCodex(rawText) {
  const raw = String(rawText || '');
  if (!raw) return '';
  const gametxtMatches = [];
  const gmRe = /<gametxt\b[^>]*>([\s\S]*?)<\/gametxt>/gi;
  let gm;
  while ((gm = gmRe.exec(raw)) !== null) {
    if (gm[1]) gametxtMatches.push(gm[1]);
  }
  const source = gametxtMatches.length ? gametxtMatches.join('\n') : raw;
  const body = stripNonNarrativeBlocks(source);
  return body.replace(/(?:没有|未出现|并未|不是|不可能|不会出现|绝不会|禁止出现)[^。！？\n]{0,22}/g, ' ').trim();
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
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    if (h.top && h.top.localStorage && typeof h.top.localStorage.getItem === 'function') return h.top.localStorage;
  } catch (e) { /* ignore */ }
  try {
    if (h.localStorage && typeof h.localStorage.getItem === 'function') return h.localStorage;
  } catch (e) { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') return localStorage;
  } catch (e) { /* ignore */ }
  return null;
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
    const pinTag = e.pinned ? ' ⭐[置顶]' : '';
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
    const secRe = /━━\s*(?:📖\s*)?([^\n\[━]+?)(?:\s*\[[^\]]+\])?(?:\s*⭐\[置顶\])?(?:\s*📂\[[^\]]+\])?\s*━━\s*\r?\n([\s\S]*?)(?=(?:\r?\n━━\s*|$))/g;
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
    saveMemoVaultSnapshot(h, lbl, memoBook);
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
    if (snapshot.currentRegion.base && snapshot.currentRegion.base.label === '白夜') recordHit('白夜', snapshot.currentRegion.shortName);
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

// ---- devEditor.js ----
// Astaria Weather Creator Workbench (included in both Official & Dev editions)
// Official edition gates entry behind the Co-Creation Covenant & Curtain Dedication ritual.
// Lets authors create/edit phenomena with instant beautified preview & save to any existing or brand-new worldbook
// without forcing character/chat binding.
const COVENANT_CLAUSES = [
  {
    title: '尊重原著与原作者「蛋黄鸟派」署名',
    desc: '尊重《命定之诗与黄昏之歌》原卡与《世界天象拓展》原作者「蛋黄鸟派」的设定心血；公开分享二创世界书或条目时，清晰保留并标注原作者与二创衍生出处。'
  },
  {
    title: '恪守纯粹人工创作与热爱初心',
    desc: '本工作台仅用于人工灵感书写与社区交流分享，绝不用于恶意拆解、洗稿套壳或任何形式的商业倒卖牟利。'
  },
  {
    title: '遵守世界观与红线礼仪',
    desc: '新设天象仅用于营造环境氛围、风物叙事与非战斗旅途互动钩子，不借天象擅改核心战斗协议数值或强控角色命运。'
  },
  {
    title: '共护同人社区的温柔与边界',
    desc: '以善意和敬意对待每一位创作者的审美边界与表达自由，珍惜属于同人创作者的共同舞台。'
  }
];

const AUTHOR_DEDICATION = {
  line1: '你已经可以在天象的设计留下你的脚印，这里是你的第一个舞台。',
  line2: '请带着爱去创作吧。',
  author: '蛋黄鸟派'
};

const COVENANT_AUTHOR_TIP = 'Tip：要是让我发现任何侮辱或未授权盗用、商用类似事件，本天象相关内容将不再更新，并视严重情况直接删除所有内容跑路。请为你的游玩体验以及他人还有创作者着想，需要授权请来问我。';

const DEV_TIER_META = {
  region: { prefix: '自然天象', label: '大区奇观', cat: '天气', tierName: '大区', quote: '旅人手记', area: '常见地带', season: '时令倾向' },
  celestial: { prefix: '星穹天象', label: '星穹', cat: '天气', tierName: '星穹', quote: '星象纪要', area: '显现地带', season: '出现条件' },
  micro: { prefix: '奇幻天象', label: '微观瞬间', cat: '天气', tierName: '微观', quote: '旅人手记', area: '显现地带', season: '触发倾向' },
  mana: { prefix: '魔力天象', label: '魔力', cat: '天气', tierName: '魔力', quote: '星象纪要', area: '显现地带', season: '触发倾向' },
  grace: { prefix: '神恩天象', label: '神恩', cat: '天气', tierName: '神恩', quote: '旅人手记', area: '显现地带', season: '触发倾向' },
  sovereign: { prefix: '奇幻天象', label: '尊位余波', cat: '天气', tierName: '尊位', quote: '旅人手记', area: '显现地带', season: '出现条件' },
  disaster: { prefix: '灾厄天象', label: '灾厄', cat: '灾厄', tierName: '灾厄', quote: '灾厄纪要', area: '常见地带', season: '灾厄门槛' }
};

function createDefaultDevForm() {
  return {
    bookMode: 'existing', // 'existing' | 'new'
    targetBook: '',
    newBookName: '《世界天象自定义拓展》',
    bindGlobal: false,
    name: '',
    tier: 'region',
    icon: 'auto',
    allRegions: true,
    regionIds: [],
    monthsText: '全年皆可',
    periodId: 'all', // 'all' | 'morning' | 'noon' | 'dusk' | 'night'
    weatherPremise: '晴朗',
    icon: 'auto',
    imageUrl: '',
    summary: '',
    quote: '',
    source: '',
    scene: '',
    hook: '',
    statusMsg: ''
  };
}

function resolveRegionPhrase(form) {
  if (form.allRegions || !Array.isArray(form.regionIds) || form.regionIds.length === 0) {
    return '全大陆广域皆可见';
  }
  const names = form.regionIds
    .map(id => REGIONS.find(r => r.id === id))
    .filter(Boolean)
    .map(r => r.shortName);
  return names.join('、') || '全大陆广域皆可见';
}

function buildLoreEntryContent(form) {
  const f = form || {};
  const cleanName = String(f.name || '').trim() || '未命名天象';
  const meta = DEV_TIER_META[f.tier] || DEV_TIER_META.region;
  const periodLabel = f.periodId === 'morning' ? '清晨' : (f.periodId === 'noon' ? '正午白昼' : (f.periodId === 'dusk' ? '黄昏日落' : (f.periodId === 'night' ? '夜晚深夜' : '昼夜皆可')));
  const condParts = [
    String(f.monthsText || '全年皆可').trim(),
    periodLabel !== '昼夜皆可' ? periodLabel : '',
    f.weatherPremise && f.weatherPremise !== '任意' ? `${f.weatherPremise}条件下显现` : ''
  ].filter(Boolean);

  const lines = [];
  lines.push(`${meta.prefix}-${cleanName}:`);
  lines.push(`  天象层级: ${meta.tierName}`);
  if (f.icon && f.icon !== 'auto') lines.push(`  气象图标: ${f.icon}`);
  const cleanImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
  if (/^https?:\/\/[^\s"'<>]+$/i.test(cleanImg)) lines.push(`  图鉴配图: ${cleanImg}`);
  if (String(f.summary || '').trim()) lines.push(`  预报简介: ${String(f.summary).trim()}`);
  if (String(f.quote || '').trim()) {
    const q = String(f.quote).trim().replace(/^["“]|["”]$/g, '');
    lines.push(`  ${meta.quote}: "${q}"`);
  }
  if (String(f.source || '').trim()) lines.push(`  源头: ${String(f.source).trim()}`);
  lines.push(`  ${meta.area}: ${resolveRegionPhrase(f)}`);
  lines.push(`  ${meta.season}: ${condParts.join('，') || '全年皆可'}`);
  if (String(f.scene || '').trim()) lines.push(`  景象: ${String(f.scene).trim()}`);
  if (String(f.hook || '').trim()) lines.push(`  旅途钩子: ${String(f.hook).trim()}`);
  return lines.join('\n');
}

function buildTavernWorldbookEntry(form, uid) {
  const f = form || {};
  const cleanName = String(f.name || '').trim() || '未命名天象';
  const meta = DEV_TIER_META[f.tier] || DEV_TIER_META.region;
  const entryTitle = `[DLC][${meta.cat}][${cleanName}]`;
  const content = buildLoreEntryContent(f);
  return {
    uid: typeof uid === 'number' && isFinite(uid) ? uid : 0,
    name: entryTitle,
    comment: entryTitle,
    enabled: true,
    disable: false,
    strategy: {
      type: 'selective',
      keys: [cleanName, '蛋黄鸟派脚本托管中'],
      keys_secondary: { logic: 'and_any', keys: [] },
      scan_depth: 'same_as_global'
    },
    position: {
      type: 'at_depth',
      role: 'system',
      depth: 4,
      order: 506
    },
    content,
    probability: 100,
    recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
    effect: { sticky: null, cooldown: null, delay: null },
    extra: { source: 'astaria-weather-dev', createdAt: new Date().toISOString() }
  };
}

function listAvailableWorldbooks(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const set = new Set();
  try {
    if (typeof h.getWorldbookNames === 'function') {
      const list = h.getWorldbookNames();
      if (Array.isArray(list)) list.forEach(n => n && set.add(String(n)));
    }
  } catch (e) { /* ignore */ }
  try {
    if (typeof h.getCharWorldbookNames === 'function') {
      const cb = h.getCharWorldbookNames('current');
      if (cb) {
        if (cb.primary) set.add(String(cb.primary));
        if (Array.isArray(cb.additional)) cb.additional.forEach(n => n && set.add(String(n)));
      }
    }
  } catch (e) { /* ignore */ }
  try {
    if (typeof h.getChatWorldbookName === 'function') {
      const chatB = h.getChatWorldbookName('current');
      if (chatB) set.add(String(chatB));
    }
  } catch (e) { /* ignore */ }
  try {
    if (typeof h.getGlobalWorldbookNames === 'function') {
      const gb = h.getGlobalWorldbookNames();
      if (Array.isArray(gb)) gb.forEach(n => n && set.add(String(n)));
    }
  } catch (e) { /* ignore */ }
  set.delete('阿斯塔利亚天象同步');
  return Array.from(set);
}

async function savePhenomenonToWorldbook(host, form) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.getWorldbook !== 'function' || typeof h.createOrReplaceWorldbook !== 'function') {
    return { ok: false, error: '当前环境缺少酒馆助手世界书写入接口 (createOrReplaceWorldbook)' };
  }
  const cleanName = String(form && form.name || '').trim();
  if (!cleanName) return { ok: false, error: '请填写天象名称' };
  const targetBook = form.bookMode === 'new'
    ? String(form.newBookName || '').trim()
    : String(form.targetBook || '').trim();
  if (!targetBook) return { ok: false, error: '请选择或输入目标世界书名称' };

  let existing = [];
  try {
    const got = await h.getWorldbook(targetBook);
    if (Array.isArray(got)) existing = got.slice();
  } catch (e) { existing = []; }

  const probeEntry = buildTavernWorldbookEntry(form, 0);
  const idx = existing.findIndex(e => e && (e.name === probeEntry.name || e.comment === probeEntry.name));
  let replaced = false;
  if (idx >= 0) {
    const keepUid = existing[idx].uid != null ? existing[idx].uid : idx;
    existing[idx] = buildTavernWorldbookEntry(form, keepUid);
    replaced = true;
  } else {
    const maxUid = existing.reduce((mx, e) => Math.max(mx, Number(e && e.uid) || 0), -1);
    existing.push(buildTavernWorldbookEntry(form, maxUid + 1));
  }

  await h.createOrReplaceWorldbook(targetBook, existing);

  if (form.bindGlobal && typeof h.getGlobalWorldbookNames === 'function' && typeof h.rebindGlobalWorldbooks === 'function') {
    const globals = h.getGlobalWorldbookNames() || [];
    if (!globals.includes(targetBook)) {
      await h.rebindGlobalWorldbooks(globals.concat(targetBook));
    }
  }

  return { ok: true, book: targetBook, entryName: probeEntry.name, replaced, count: existing.length };
}

function buildAuthoringGuideText() {
  return [
    '【阿斯塔利亚天象拓展 · 二创条目兼容规范】',
    '1. 标题格式：[DLC][天气][你的天象名]（灾厄类用 [DLC][灾厄][你的灾厄名]）',
    '2. 正文推荐字段（任意增删均可，前端会自动排版美化）：',
    '自然天象-示例名:',
    '  天象层级: 大区 / 星穹 / 微观 / 魔力 / 神恩 / 尊位 / 灾厄',
    '  图鉴配图: https://i.ibb.co/...（可选外链图床直链，留空则不占排版空间）',
    '  预报简介: 地图提示用一句话简述（可选）',
    '  旅人手记: "第一人称见闻引号引言……"',
    '  源头: 形成原因或魔力来源（可选）',
    '  常见地带: 全大陆 / 精灵王庭 / 暴风沙漠……（决定大区匹配）',
    '  时令倾向: 全年 / 4月 / 春夏 / 黄昏 / 晴朗（决定季节时段与天气前提）',
    '  景象: 核心视觉描写',
    '  旅途钩子: 与旅人和角色互动的玩法提示'
  ].join('\n');
}

// ---- memoBook.js ----
// Sky Phenomenon Travelogue & Physical Open-Book Memo Controller (v1.3.2)
// Zero AI prompt token overhead: persists purely in TavernHelper chat variables (astaria_weather_memo).
// Features pure physical hardcover book (collapsible corner utility panel), paper inbox for repeat triggers & tear-page support,
// selectable fonts/font-size/rulings/custom imports, panel-safe sticker placement & auto-ghost drag mode.
const MB_STYLE_VER = '1.3.13';
const MB_THEME_CACHE_KEY = '__astaria_weather_theme_cache__';
const MB_PREFS_KEY = '__astaria_weather_mb_prefs__';
const MB_TOAST_POS_KEY = '__astaria_weather_mb_toast_pos__';
const MB_POS_KEY = '__astaria_weather_mb_pos__';

const MB_RULINGS = {
  dashed: { id: 'dashed', label: '虚线纸页' },
  blank: { id: 'blank', label: '空白纸页' },
  solid: { id: 'solid', label: '横线纸页' },
  grid: { id: 'grid', label: '方格手账' },
  dots: { id: 'dots', label: '点阵纸页' }
};

const MB_TIER_LABELS = {
  region: '大区',
  celestial: '星穹',
  micro: '微观',
  mana: '魔力',
  grace: '神恩',
  sovereign: '尊位',
  disaster: '灾厄'
};

const MB_FONTS = {
  serif: {
    id: 'serif',
    label: '典雅宋体',
    stack: '"Songti SC", "SimSun", "Noto Serif SC", "STSong", Georgia, serif'
  },
  kaiti: {
    id: 'kaiti',
    label: '手写楷体',
    stack: '"KaiTi", "STKaiti", "BiauKai", "Kaiti SC", "FangSong", serif'
  },
  fangsong: {
    id: 'fangsong',
    label: '古籍仿宋',
    stack: '"FangSong", "STFangsong", "Noto Serif SC", "SimSun", serif'
  },
  sans: {
    id: 'sans',
    label: '清雅黑体',
    stack: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif'
  },
  round: {
    id: 'round',
    label: '温柔圆体',
    stack: '"YouYuan", "STYuanti", "PingFang SC", "Microsoft YaHei", ui-rounded, sans-serif'
  }
};

const MB_TEXTURES = {
  rough_parchment: {
    id: 'rough_parchment',
    label: '粗粝羊皮纸',
    pageBg: '#f3e5c7',
    ink: '#2d2013',
    muted: '#70583d',
    accent: '#8f652c',
    border: 'rgba(130, 96, 52, 0.45)',
    lineStroke: '%23856842',
    dark: false
  },
  eye_cream: {
    id: 'eye_cream',
    label: '护眼米黄',
    pageBg: '#f7f0dd',
    ink: '#2b2217',
    muted: '#72624d',
    accent: '#8d6b38',
    border: 'rgba(145, 118, 76, 0.40)',
    lineStroke: '%238c7656',
    dark: false
  },
  linen_ivory: {
    id: 'linen_ivory',
    label: '素雅棉麻',
    pageBg: '#f3efe4',
    ink: '#252320',
    muted: '#6c665d',
    accent: '#7a6345',
    border: 'rgba(128, 118, 100, 0.42)',
    lineStroke: '%23847b6c',
    dark: false
  },
  night_ink: {
    id: 'night_ink',
    label: '夜灯柔棕',
    pageBg: '#2b241d',
    ink: '#ebd9be',
    muted: '#b59f80',
    accent: '#d8ab62',
    border: 'rgba(210, 174, 114, 0.36)',
    lineStroke: '%23b89b72',
    dark: true
  }
};

const MB_TEXT_COLORS = [
  { id: '#2d2013', label: '墨黑' },
  { id: '#9e2f2b', label: '绯红' },
  { id: '#2d4f7c', label: '靛青' },
  { id: '#8f652c', label: '鎏金' },
  { id: '#f6ead2', label: '奶白' }
];

const MB_STICKER_PACKS = {
  wiki: {
    label: 'Wiki天象',
    items: [
      { emoji: '☄️', label: '彗星' },
      { emoji: '🌟', label: '流星' },
      { emoji: '🌙', label: '蓝月' },
      { emoji: '☀️', label: '白夜' },
      { emoji: '🌌', label: '星穹' },
      { emoji: '⛈️', label: '雷暴' },
      { emoji: '❄️', label: '霜雪' },
      { emoji: '🕯️', label: '圣光' },
      { emoji: '👑', label: '冠冕' },
      { emoji: '📜', label: '卷轴' },
      { emoji: '🧭', label: '星盘' },
      { emoji: '🔮', label: '魔潮' }
    ]
  },
  mood: {
    label: '心情情绪',
    items: [
      { emoji: '😊', label: '开心' },
      { emoji: '🥰', label: '欣喜' },
      { emoji: '😢', label: '难过' },
      { emoji: '😭', label: '悲伤' },
      { emoji: '😌', label: '安心' },
      { emoji: '🥺', label: '动容' },
      { emoji: '😠', label: '生气' },
      { emoji: '😴', label: '困倦' },
      { emoji: '🤔', label: '沉思' },
      { emoji: '✨', label: '惊艳' },
      { emoji: '💕', label: '心动' },
      { emoji: '🫂', label: '陪伴' }
    ]
  },
  travel: {
    label: '旅途小物',
    items: [
      { emoji: '🌸', label: '花瓣' },
      { emoji: '🍀', label: '四叶草' },
      { emoji: '☕', label: '热茶' },
      { emoji: '🔥', label: '篝火' },
      { emoji: '🪶', label: '羽毛笔' },
      { emoji: '🎵', label: '吟游琴' },
      { emoji: '🗡️', label: '佩剑' },
      { emoji: '💌', label: '信笺' },
      { emoji: '🦋', label: '蝶影' },
      { emoji: '🐾', label: '足迹' },
      { emoji: '🎀', label: '缎带' },
      { emoji: '⭐', label: '星标' }
    ]
  }
};

function makePageRulingBg(rulingId, strokeHexEncoded, lineH) {
  const lh = Math.max(20, Math.min(56, Math.round(Number(lineH) || 28)));
  const stroke = strokeHexEncoded || '%23856842';
  if (rulingId === 'blank') return 'none';
  if (rulingId === 'solid') {
    return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='${lh}'%3E%3Cline x1='0' y1='${lh - 1}' x2='12' y2='${lh - 1}' stroke='${stroke}' stroke-opacity='0.28' stroke-width='1'/%3E%3C/svg%3E")`;
  }
  if (rulingId === 'grid') {
    const g = Math.max(18, Math.round(lh * 0.85));
    return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${g}' height='${g}'%3E%3Cpath d='M ${g} 0 L 0 0 0 ${g}' fill='none' stroke='${stroke}' stroke-opacity='0.18' stroke-width='1'/%3E%3C/svg%3E")`;
  }
  if (rulingId === 'dots') {
    const g = Math.max(16, Math.round(lh * 0.72));
    return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${g}' height='${g}'%3E%3Ccircle cx='2' cy='${g - 2}' r='1.15' fill='${stroke}' fill-opacity='0.34'/%3E%3C/svg%3E")`;
  }
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='${lh}'%3E%3Cline x1='0' y1='${lh - 1}' x2='12' y2='${lh - 1}' stroke='${stroke}' stroke-opacity='0.36' stroke-width='1' stroke-dasharray='4,4'/%3E%3C/svg%3E")`;
}

function makeDashedLineBg(strokeHexEncoded) {
  return makePageRulingBg('dashed', strokeHexEncoded, 28);
}

const PARCHMENT_GRAIN_BG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.065'/%3E%3C/svg%3E\")";
const LINEN_WEAVE_BG = "repeating-linear-gradient(0deg,rgba(120,108,88,0.03) 0 1px,transparent 1px 6px),repeating-linear-gradient(90deg,rgba(120,108,88,0.03) 0 1px,transparent 1px 6px)";

function escMb(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function sanitizeFilename(s) {
  return String(s || '阿斯塔利亚存档').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim() || '阿斯塔利亚存档';
}

function compressImageFileToDataUrl(doc, file, cb, maxDimOpt) {
  if (!file || typeof FileReader === 'undefined') { cb(''); return; }
  void doc;
  void maxDimOpt;
  const fr = new FileReader();
  fr.onload = () => {
    const rawUrl = String(fr.result || '');
    cb(rawUrl || '');
  };
  fr.onerror = () => cb('');
  fr.readAsDataURL(file);
}

function ensureMemoBookStyles(doc) {
  if (!doc) return;
  const prev = doc.getElementById('__astaria_memo_book_css__');
  if (prev && prev.getAttribute && prev.getAttribute('data-aw-mb-ver') === MB_STYLE_VER) return;
  const st = prev || doc.createElement('style');
  st.id = '__astaria_memo_book_css__';
  if (typeof st.setAttribute === 'function') st.setAttribute('data-aw-mb-ver', MB_STYLE_VER);
  st.textContent = `
    .aw-ext-memo-item {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 6px 10px; border-radius: 6px; cursor: pointer;
      color: var(--SmartThemeBodyColor, var(--theme-text-primary, inherit));
      font-size: 13px; line-height: 1.35;
      transition: background 0.16s ease, color 0.16s ease;
    }
    .aw-ext-memo-item:hover {
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 14%, transparent);
    }
    .aw-ext-memo-tag {
      font-size: 11px; padding: 1px 7px; border-radius: 999px;
      border: 1px solid rgba(214, 158, 62, 0.72);
      color: #b77718; font-weight: 700;
    }
    .aw-ext-memo-tag--new {
      border-color: rgba(139, 92, 246, 0.72);
      color: #7c3aed;
    }
    #__aw_memo_toast__ {
      position: fixed; bottom: 72px; right: 18px; z-index: 99986;
      display: none; flex-direction: column; align-items: stretch; gap: 6px;
      max-width: min(372px, calc(100vw - 24px));
      padding: 8px 11px; border-radius: 10px;
      border: 1.5px solid var(--theme-card-border, rgba(165, 122, 54, 0.65));
      background: var(--theme-card-bg, rgba(248, 241, 226, 0.98));
      color: var(--theme-text-primary, #2b2015);
      font-family: var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", sans-serif);
      font-size: 11.5px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24);
      backdrop-filter: blur(6px);
      touch-action: none;
    }
    .aw-mb-toast-drag {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      cursor: grab; user-select: none; font-size: 10px; opacity: 0.72;
      padding-bottom: 3px;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, rgba(145, 114, 70, 0.45)) 70%, transparent);
    }
    .aw-mb-toast-drag:active { cursor: grabbing; }
    .aw-mb-toast-body {
      display: flex; align-items: flex-start; gap: 8px;
    }
    .aw-mb-toast-actions {
      display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap;
    }
    #__aw_memo_book__ {
      position: fixed; inset: 0; z-index: 99994;
      width: 100%; height: 100vh; height: 100dvh; max-height: 100dvh;
      box-sizing: border-box;
      display: none; align-items: center; justify-content: center;
      padding: max(12px, env(safe-area-inset-top, 12px)) 16px max(18px, env(safe-area-inset-bottom, 18px));
      background: rgba(14, 11, 8, 0.24);
      font-family: var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif);
      pointer-events: auto;
      overflow: hidden;
    }
    /* Transparent outer wrapper (no ugly dark workbench bars!) holding the pure physical book */
    .aw-mb-desk {
      position: relative;
      width: var(--aw-mb-desk-w, min(868px, 92vw));
      max-width: calc(100vw - 20px);
      height: var(--aw-mb-desk-h, min(552px, 84vh));
      max-height: calc(100vh - 28px);
      max-height: calc(100dvh - 34px);
      display: flex; flex-direction: column;
      background: transparent; border: none; box-shadow: none; padding: 0;
      box-sizing: border-box;
      overflow: visible;
      will-change: transform;
    }
    .aw-mb-desk--dragging,
    .aw-mb-desk--dragging * {
      user-select: none; -webkit-user-select: none;
    }
    /* Discreet corner tabs clipped to upper-right of the leather book cover */
    .aw-mb-corner-tabs {
      position: absolute; top: -15px; right: 14px; z-index: 12;
      display: inline-flex; align-items: center; gap: 6px;
    }
    .aw-mb-corner-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      height: 26px; padding: 0 9px; border-radius: 999px; cursor: pointer; font-family: inherit; font-size: 11px;
      border: 1px solid rgba(218, 178, 108, 0.48);
      background: rgba(58, 38, 22, 0.84);
      color: #f7e7c8;
      opacity: 0.72;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
      transition: opacity 0.16s ease, transform 0.14s ease, background 0.16s ease;
    }
    .aw-mb-corner-btn:hover, .aw-mb-corner-btn--on {
      opacity: 1; background: rgba(74, 48, 28, 0.96); color: #fffaf0;
    }
    /* Floating auto-tuck utility drawer popped only when requested */
    .aw-mb-float-panel {
      position: absolute; top: 18px; right: 12px; z-index: 15;
      width: min(640px, calc(100vw - 44px));
      max-height: min(72vh, 460px);
      overflow-y: auto; overscroll-behavior: contain;
      display: flex; flex-direction: column; gap: 7px;
      padding: 9px 11px; border-radius: 11px;
      background: rgba(34, 24, 16, 0.96);
      border: 1px solid rgba(214, 178, 114, 0.45);
      color: #f6e7cb; font-size: 11px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42);
      transition: opacity 0.14s ease;
    }
    .aw-mb-float-panel--style {
      box-sizing: border-box; max-width: calc(100% - 12px);
    }
    .aw-mb-float-panel--ghost {
      opacity: 0.12 !important;
      transition: none !important;
      pointer-events: none !important;
      box-shadow: none !important;
      filter: none !important;
      backdrop-filter: none !important;
    }
    .aw-mb-drawer-row {
      display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
    }
    .aw-mb-top-btn {
      padding: 3px 9px; border-radius: 999px; font-size: 10.5px; cursor: pointer; font-family: inherit;
      border: 1px solid rgba(214, 178, 114, 0.42);
      background: rgba(255, 245, 224, 0.08); color: #f6e7cb;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .aw-mb-top-btn:hover { background: rgba(214, 178, 114, 0.22); }
    .aw-mb-top-btn--on {
      background: rgba(214, 178, 114, 0.34); border-color: #fde6ba; color: #fffaf0; font-weight: 700;
    }
    .aw-mb-chip {
      padding: 2px 8px; border-radius: 999px; font-size: 10.5px; cursor: pointer; font-family: inherit;
      border: 1px solid rgba(214, 178, 114, 0.34);
      background: rgba(255, 248, 232, 0.06); color: #ebd8b7;
    }
    .aw-mb-chip:hover { background: rgba(214, 178, 114, 0.22); }
    .aw-mb-chip--on {
      border-color: #fde4af; background: rgba(214, 178, 114, 0.32); color: #fffaf0; font-weight: 700;
    }
    .aw-mb-style-row {
      display: flex; flex-wrap: nowrap; align-items: center; gap: 5px; min-width: 0;
      overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: thin;
      scrollbar-color: rgba(214, 178, 114, 0.45) transparent;
      padding: 2px; white-space: nowrap;
    }
    .aw-mb-style-row > * { flex: none; }
    .aw-mb-style-stepper {
      display: inline-flex; align-items: center; min-height: 26px; border-radius: 7px;
      border: 1px solid rgba(214, 178, 114, 0.34);
      background: linear-gradient(180deg, #faedce, #eedaba); color: #503923;
    }
    .aw-mb-style-stepper button {
      flex: none; width: 21px; min-height: 26px; padding: 0; margin: 0; border: 0;
      border-radius: 6px; background: transparent; color: #705135; cursor: pointer;
      font: inherit; font-size: 17px; line-height: 1;
    }
    .aw-mb-style-stepper button:hover { background: rgba(143, 101, 44, 0.16); }
    .aw-mb-style-stepper button:focus-visible { outline: 1px solid #8f652c; outline-offset: -2px; }
    .aw-mb-style-value {
      min-width: var(--aw-mb-style-value-width); max-width: var(--aw-mb-style-value-width);
      overflow: hidden; text-overflow: ellipsis; text-align: center; font-weight: 700;
    }
    .aw-mb-style-row > .aw-mb-chip { min-height: 28px; margin: 0; }
    .aw-mb-style-import {
      padding: 5px 7px; border-radius: 7px; border: 1px solid rgba(214, 178, 114, 0.28);
      background: rgba(255, 248, 232, 0.05);
    }
    .aw-mb-style-import[hidden] { display: none !important; }
    .aw-mb-style-import .aw-mb-drawer-row + .aw-mb-drawer-row { margin-top: 4px; }
    .aw-mb-stk-btn {
      display: inline-flex; align-items: center; justify-content: center;
      width: 28px; height: 28px; padding: 0; border-radius: 7px; cursor: grab; font-size: 16px;
      border: 1px solid rgba(214, 178, 114, 0.26);
      background: rgba(255, 248, 232, 0.08);
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      touch-action: none; -webkit-tap-highlight-color: transparent;
    }
    .aw-mb-stk-btn:hover { background: rgba(214, 178, 114, 0.24); border-color: #fde4af; transform: scale(1.08); }
    .aw-mb-fav-wrap {
      position: relative; display: inline-flex; align-items: center; justify-content: center;
      width: 34px; height: 34px; border-radius: 7px; padding: 2px;
      border: 1px solid rgba(214, 178, 114, 0.32); background: rgba(255, 248, 232, 0.08);
      cursor: grab;
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      touch-action: none; -webkit-tap-highlight-color: transparent;
    }
    .aw-mb-fav-wrap:hover { border-color: #fde4af; transform: scale(1.06); }
    .aw-mb-fav-img { width: 100%; height: 100%; object-fit: contain; border-radius: 4px; pointer-events: none; -webkit-user-drag: none; }
    #__aw_mb_drag_proxy__ {
      position: fixed; z-index: 999999; pointer-events: none;
      transform: translate(-50%, -50%);
      opacity: 1 !important; filter: none !important; backdrop-filter: none !important;
      background: transparent !important; mix-blend-mode: normal !important;
      box-shadow: none !important;
    }
    .aw-mb-fav-del {
      position: absolute; top: -5px; right: -5px; width: 14px; height: 14px; padding: 0; border-radius: 50%;
      border: 1px solid rgba(214, 178, 114, 0.6); background: rgba(28, 20, 14, 0.92); color: #fde6ba;
      font-size: 9px; line-height: 1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
    }
    .aw-mb-fav-del:hover { background: #a2322d; color: #fff; }
    .aw-mb-custom-emoji {
      flex: 1; min-width: 140px; padding: 3px 8px; border-radius: 7px; font-size: 11px; font-family: inherit;
      border: 1px solid rgba(214, 178, 114, 0.4);
      background: rgba(255, 250, 240, 0.10); color: #fff8ea; outline: none;
    }
    .aw-mb-colordot {
      width: 14px; height: 14px; border-radius: 50%; cursor: pointer; padding: 0;
      border: 1.5px solid rgba(255, 255, 255, 0.45);
    }
    .aw-mb-colordot--on {
      border-color: #fde6ba; transform: scale(1.2); box-shadow: 0 0 0 1px #fde6ba;
    }
    /* Hardcover Stitched Leather Book Jacket */
    .aw-mb-jacket {
      position: relative; flex: 1; min-height: 0;
      display: flex; flex-direction: column;
      padding: 10px 12px 11px;
      border-radius: 12px;
      background: linear-gradient(148deg, #64422a, #472e1c 52%, #593923);
      border: 1.5px solid rgba(214, 172, 102, 0.56);
      box-shadow:
        0 20px 50px rgba(0, 0, 0, 0.46),
        inset 0 0 0 1px rgba(255, 232, 186, 0.14);
      box-sizing: border-box;
    }
    .aw-mb-jacket::before {
      content: ""; position: absolute; inset: 4px; border-radius: 9px;
      border: 1px dashed rgba(232, 194, 128, 0.34);
      pointer-events: none;
    }
    .aw-mb-ribbon {
      position: absolute; bottom: -14px; left: calc(50% - 11px); width: 22px; height: 26px; z-index: 8;
      background: linear-gradient(180deg, #a83530, #6c1f1c);
      clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%);
      box-shadow: 0 3px 8px rgba(0, 0, 0, 0.42);
      pointer-events: auto;
      cursor: grab;
      touch-action: none;
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      -webkit-tap-highlight-color: transparent;
    }
    .aw-mb-ribbon::before {
      content: ""; position: absolute; top: 5px; left: 5px; right: 5px; height: 2px;
      border-radius: 2px;
      background: rgba(255, 226, 172, 0.72);
      box-shadow: 0 4px 0 rgba(255, 226, 172, 0.55);
      pointer-events: none;
    }
    .aw-mb-ribbon::after {
      content: ""; position: absolute; inset: -14px -20px;
      pointer-events: auto;
    }
    .aw-mb-ribbon:active,
    .aw-mb-desk--dragging .aw-mb-ribbon {
      cursor: grabbing;
    }
    /* Dual-Page Stacked Paper Spread */
    .aw-mb-spread {
      position: relative; z-index: 2; flex: 1; min-height: 0;
      display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      border-radius: 6px; overflow: hidden;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif));
      background: var(--aw-mb-page-bg, #f3e5c7);
      color: var(--aw-mb-ink, #2d2013);
      border: 1px solid rgba(90, 62, 32, 0.42);
      box-shadow:
        -4px 0 0 -1px rgba(232, 218, 190, 0.92),
        -7px 1px 0 -2px rgba(204, 186, 152, 0.85),
        4px 0 0 -1px rgba(232, 218, 190, 0.92),
        7px 1px 0 -2px rgba(204, 186, 152, 0.85),
        0 4px 14px rgba(0, 0, 0, 0.25);
    }
    .aw-mb-spine {
      position: absolute; top: 0; bottom: 0; left: 50%; width: 24px; transform: translateX(-50%);
      pointer-events: none; z-index: 3;
      background: linear-gradient(90deg, rgba(45, 28, 14, 0), rgba(38, 22, 10, 0.14) 44%, rgba(20, 11, 4, 0.24) 50%, rgba(38, 22, 10, 0.12) 56%, rgba(45, 28, 14, 0));
    }
    .aw-mb-page {
      position: relative; min-height: 0; display: flex; flex-direction: column;
      padding: 15px 20px 28px; overflow: hidden; box-sizing: border-box;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif));
      background-color: var(--aw-mb-page-bg, #f3e5c7);
      color: var(--aw-mb-ink, #2d2013);
    }
    .aw-mb-tex--rough_parchment .aw-mb-page, .aw-mb-page.aw-mb-tex--rough_parchment {
      background-image: ${PARCHMENT_GRAIN_BG}, radial-gradient(ellipse at center, transparent 58%, rgba(154, 112, 58, 0.12) 100%);
    }
    .aw-mb-tex--eye_cream .aw-mb-page, .aw-mb-page.aw-mb-tex--eye_cream {
      background-image: none;
    }
    .aw-mb-tex--linen_ivory .aw-mb-page, .aw-mb-page.aw-mb-tex--linen_ivory {
      background-image: ${LINEN_WEAVE_BG};
    }
    .aw-mb-tex--night_ink .aw-mb-page, .aw-mb-page.aw-mb-tex--night_ink {
      background-image: radial-gradient(ellipse at center, rgba(255, 220, 165, 0.03), rgba(0, 0, 0, 0.14) 100%);
    }
    .aw-mb-page--left { padding-right: 22px; }
    .aw-mb-page--right { padding-left: 22px; }
    .aw-mb-page-origin {
      position: relative; z-index: 2;
      display: inline-flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      margin-bottom: 4px; padding: 2px 7px; border-radius: 6px;
      font-size: 10.5px; font-weight: 700;
      color: var(--aw-mb-accent, #8f652c);
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 11%, transparent);
      border-left: 2.5px solid var(--aw-mb-accent, #8f652c);
    }
    .aw-mb-inbox-drawer {
      position: relative; z-index: 4;
      margin-top: 6px; padding: 6px 8px; border-radius: 7px;
      border: 1px dashed var(--aw-mb-accent, #8f652c);
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 8%, var(--aw-mb-page-bg, #f7eed6));
      max-height: 155px; overflow-y: auto;
      display: flex; flex-direction: column; gap: 4px; font-size: 10.5px;
    }
    .aw-mb-inbox-item {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding: 3px 2px;
      border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-border, rgba(130, 96, 52, 0.35)) 60%, transparent);
    }
    .aw-mb-page-head {
      position: relative; z-index: 2;
      display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      padding-bottom: 5px;
      border-bottom: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.42));
    }
    .aw-mb-page-title {
      display: inline-flex; align-items: center; gap: 6px; font-weight: 800; font-size: 13.5px;
      color: var(--aw-mb-ink, #2d2013);
    }
    .aw-mb-pill {
      padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 700;
      color: var(--aw-mb-accent, #8f652c);
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 12%, transparent);
    }
    .aw-mb-stamp {
      position: relative; z-index: 2;
      margin-top: 5px; display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      font-size: 10.5px; color: var(--aw-mb-muted, #70583d);
    }
    .aw-mb-tools {
      position: relative; z-index: 2;
      margin-top: 5px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
    }
    .aw-mb-action-link {
      padding: 1px 6px; border-radius: 4px; font-size: 10px; cursor: pointer; font-family: inherit;
      border: none; border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-accent, #8f652c) 60%, transparent);
      background: transparent;
      color: var(--aw-mb-accent, #8f652c);
    }
    .aw-mb-action-link:hover {
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 12%, transparent);
    }
    .aw-mb-action-link--share {
      font-weight: 700;
      border-bottom-color: var(--aw-mb-accent, #8f652c);
    }
    .aw-mb-action-link--armed {
      background: var(--aw-mb-accent, #8f652c);
      color: #fffaf0;
      border-bottom: none;
      border-radius: 999px;
      padding: 2px 8px;
      font-weight: 700;
    }
    .aw-mb-action-link--armed:hover {
      background: var(--aw-mb-accent, #8f652c);
      opacity: 0.92;
    }
    .aw-mb-share-box {
      position: relative; z-index: 25;
      margin-top: 6px; padding: 9px 10px; border-radius: 8px;
      border: 1.5px solid var(--aw-mb-accent, #8f652c);
      background: var(--aw-mb-page-bg, #f7eed6);
      box-shadow: 0 10px 26px rgba(24, 16, 8, 0.28);
      display: flex; flex-direction: column; gap: 6px;
    }
    .aw-mb-share-armed-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      padding: 4px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 700;
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 15%, transparent);
      color: var(--aw-mb-ink, #2d2013);
    }
    .aw-mb-share-btns {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
    }
    .aw-mb-share-note {
      font-size: 10px; line-height: 1.5;
      color: var(--aw-mb-muted, #70583d);
    }
    /* Strict borderless dashed textarea overriding all SillyTavern defaults */
    #__aw_memo_book__ textarea.aw-mb-paper,
    #__aw_memo_book__ textarea.aw-mb-paper:hover,
    #__aw_memo_book__ textarea.aw-mb-paper:focus,
    #__aw_memo_book__ textarea.aw-mb-paper:focus-visible {
      position: relative; z-index: 2;
      flex: 1; min-height: 0; width: 100%; margin-top: 4px; padding: 0 2px !important;
      border: none !important; border-width: 0 !important; border-radius: 0 !important;
      outline: none !important; box-shadow: none !important; resize: none !important;
      -webkit-appearance: none !important; appearance: none !important;
      box-sizing: border-box;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif)) !important;
      font-size: var(--aw-mb-font-size, 14px) !important; line-height: var(--aw-mb-line-h, 28px) !important;
      color: var(--aw-mb-ink, #2d2013) !important;
      background-color: transparent !important;
      background-image: var(--aw-mb-line-bg, ${makeDashedLineBg('%23856842')});
      background-attachment: local;
      overflow-y: auto;
    }
    #__aw_memo_book__ textarea.aw-mb-paper::placeholder {
      color: var(--aw-mb-muted, #70583d);
      opacity: 0.78;
    }
    .aw-mb-index-scroll {
      position: relative; z-index: 2;
      flex: 1; min-height: 0; overflow-y: auto; margin-top: 6px; padding-right: 4px;
      display: flex; flex-direction: column; gap: 2px;
    }
    .aw-mb-group-hdr {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      margin-top: 7px; padding: 3px 4px;
      font-size: 10.5px; font-weight: 800; color: var(--aw-mb-accent, #8f652c);
      border-bottom: 1px solid color-mix(in srgb, var(--aw-mb-accent, #8f652c) 26%, transparent);
    }
    .aw-mb-group-rename-inp {
      flex: 1; min-width: 80px; padding: 1px 6px; font-size: 10.5px; font-family: inherit;
      border: none; border-bottom: 1px dashed var(--aw-mb-accent, #8f652c);
      background: transparent; color: var(--aw-mb-ink, #2d2013); outline: none;
    }
    .aw-mb-index-item {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding: 4px 4px; cursor: pointer; text-align: left; font-family: inherit;
      border: none; border-bottom: 1px dashed color-mix(in srgb, var(--aw-mb-border, rgba(130, 96, 52, 0.35)) 70%, transparent);
      background: transparent;
      color: var(--aw-mb-ink, #2d2013); font-size: 11.5px;
    }
    .aw-mb-index-item:hover {
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 8%, transparent);
    }
    .aw-mb-pin-mini {
      background: transparent; border: none; padding: 0 3px; cursor: pointer;
      font-size: 11px; line-height: 1; color: var(--aw-mb-accent, #8f652c); opacity: 0.72;
    }
    .aw-mb-pin-mini--on { opacity: 1; }
    .aw-mb-turn-ear {
      position: absolute; bottom: 6px; z-index: 4;
      padding: 2px 8px; border-radius: 999px; font-size: 10.5px; cursor: pointer; font-family: inherit;
      border: none; border-bottom: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.5));
      background: transparent; color: var(--aw-mb-muted, #70583d);
    }
    .aw-mb-turn-ear:hover { color: var(--aw-mb-accent, #8f652c); }
    .aw-mb-turn-ear--prev { left: 14px; }
    .aw-mb-turn-ear--next { right: 14px; }
    .aw-mb-turn-ear[disabled] { opacity: 0.25; cursor: default; pointer-events: none; }
    .aw-mb-pagenum {
      position: absolute; bottom: 8px; z-index: 4; font-size: 10px; opacity: 0.55; pointer-events: none;
    }
    .aw-mb-page--left .aw-mb-pagenum { right: 18px; }
    .aw-mb-page--right .aw-mb-pagenum { left: 18px; }
    .aw-mb-arch-box {
      position: relative; z-index: 2;
      flex: 1; min-height: 0; width: 100%; margin-top: 6px; padding: 6px 8px;
      border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.45));
      border-radius: 6px; outline: none; resize: none; box-sizing: border-box;
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 6%, transparent);
      color: var(--aw-mb-ink, #2d2013);
      font-family: inherit; font-size: 11px; line-height: 1.55;
    }
    .aw-mb-fname {
      flex: 1; min-width: 110px; padding: 3px 7px; border-radius: 5px; font-size: 11px; font-family: inherit;
      border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.5));
      background: transparent; color: var(--aw-mb-ink, #2d2013); outline: none;
    }
    .aw-mb-btn-solid {
      padding: 4px 10px; border-radius: 999px; font-size: 10.5px; font-weight: 700; cursor: pointer; font-family: inherit;
      border: 1px solid var(--aw-mb-accent, #8f652c);
      background: var(--aw-mb-accent, #8f652c); color: #fffaf0;
    }
    .aw-mb-sync-box {
      margin-top: 6px; padding: 6px 8px; border-radius: 7px; font-size: 10.5px; line-height: 1.5;
      border: 1px dashed var(--aw-mb-border, rgba(130, 96, 52, 0.45));
      background: color-mix(in srgb, var(--aw-mb-accent, #8f652c) 7%, transparent);
    }
    /* Stickers & Intuitive Transform Handles (Free Rotate + Corner Resize + Single Remove X) */
    .aw-mb-sticker-layer {
      position: absolute; inset: 0; pointer-events: none; z-index: 6; overflow: visible;
    }
    .aw-mb-sticker {
      position: absolute; transform-origin: center center; pointer-events: auto;
      display: inline-flex; align-items: center; justify-content: center;
      width: max-content; max-width: none; box-sizing: border-box;
      cursor: grab; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      touch-action: none; -webkit-tap-highlight-color: transparent;
      padding: 4px 8px;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif));
    }
    .aw-mb-stk-txt {
      display: block; width: 100%; max-width: 100%; white-space: pre-wrap; word-break: break-word;
      line-height: 1.28; text-align: center; font-weight: 600;
    }
    .aw-mb-sticker img.aw-mb-stk-img {
      display: block; width: 100%; height: 100%; object-fit: fill; pointer-events: none;
      opacity: 1; mix-blend-mode: normal; background: transparent;
      -webkit-user-drag: none; user-select: none; -webkit-user-select: none;
    }
    .aw-mb-stk-ctrlwrap {
      position: absolute; transform-origin: center center; pointer-events: none;
      z-index: 9500 !important;
      display: inline-flex; align-items: center; justify-content: center;
      width: max-content; max-width: none; box-sizing: border-box;
      padding: 4px 8px;
      outline: 1.5px dashed var(--aw-mb-accent, #d8ab62);
      border-radius: 7px;
      background: transparent;
      touch-action: none; -webkit-tap-highlight-color: transparent;
      font-family: var(--aw-mb-font, var(--aw-chat-font, "PingFang SC", "Microsoft YaHei", serif));
    }
    .aw-mb-stk-mirror {
      visibility: hidden; pointer-events: none;
      display: inline-flex; align-items: center; justify-content: center;
      width: 100%; height: 100%;
    }
    .aw-mb-stk-ctrlwrap .aw-mb-stk-rot-knob,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-del-x,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-resize-grip,
    .aw-mb-stk-ctrlwrap .aw-mb-stk-bar {
      pointer-events: auto;
    }
    .aw-mb-stk-rot-stem {
      position: absolute; top: -15px; left: 50%; width: 1.5px; height: 15px; transform: translateX(-50%);
      background: var(--aw-mb-accent, #d8ab62); pointer-events: none;
    }
    .aw-mb-stk-rot-knob {
      position: absolute; top: -25px; left: 50%; width: 12px; height: 12px; transform: translateX(-50%);
      border-radius: 50%; cursor: grab;
      background: #fff8ea; border: 2px solid var(--aw-mb-accent, #8f652c);
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
    }
    .aw-mb-stk-del-x {
      position: absolute; top: -9px; right: -9px; width: 17px; height: 17px; padding: 0;
      border-radius: 50%; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
      font-size: 10px; line-height: 1; font-weight: 800;
      background: rgba(34, 24, 16, 0.92); color: #fde6ba;
      border: 1px solid rgba(214, 178, 114, 0.65);
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
    }
    .aw-mb-stk-del-x:hover { background: #a2322d; color: #fff; }
    .aw-mb-stk-resize-grip {
      position: absolute; bottom: -8px; right: -8px; width: 16px; height: 16px;
      border-radius: 4px; cursor: nwse-resize; display: inline-flex; align-items: center; justify-content: center;
      font-size: 11px; line-height: 1; font-weight: 700;
      background: rgba(34, 24, 16, 0.88); color: #fde6ba;
      border: 1px solid rgba(214, 178, 114, 0.55);
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.32);
    }
    .aw-mb-stk-bar {
      position: absolute; top: calc(100% + 12px); left: 50%; transform: translateX(-50%); z-index: 12;
      display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border-radius: 999px;
      background: rgba(34, 24, 16, 0.94); border: 1px solid rgba(214, 178, 114, 0.52);
      color: #fde6ba; font-size: 10px; white-space: nowrap; box-shadow: 0 6px 16px rgba(0, 0, 0, 0.38);
    }
    .aw-mb-stk-bar button {
      background: rgba(255, 248, 224, 0.12); color: #fde6ba; border: none; border-radius: 4px;
      padding: 1px 5px; font-size: 10px; font-weight: 700; cursor: pointer; font-family: inherit;
    }
    .aw-mb-stk-bar button:hover { background: rgba(214, 178, 114, 0.32); }
    .aw-mb-stk-fsinp {
      width: 34px; padding: 1px 2px; border-radius: 4px; text-align: center;
      border: 1px solid rgba(214, 178, 114, 0.45);
      background: rgba(255, 250, 240, 0.12); color: #fde6ba;
      font-size: 10px; font-weight: 700; font-family: inherit; outline: none;
    }
    .aw-mb-stk-fsinp::-webkit-outer-spin-button,
    .aw-mb-stk-fsinp::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
    @media (max-width: 640px) {
      #__aw_memo_book__ { padding: max(10px, env(safe-area-inset-top, 10px)) 10px max(18px, env(safe-area-inset-bottom, 18px)); }
      .aw-mb-desk { width: var(--aw-mb-desk-w, 86vw); height: var(--aw-mb-desk-h, 62vh); max-height: 560px; max-height: calc(100dvh - 36px); max-width: calc(100vw - 20px); }
      .aw-mb-jacket { padding: 7px; }
      .aw-mb-page { padding: 11px 12px 26px; }
      .aw-mb-spread { grid-template-columns: minmax(0, 1fr); }
      .aw-mb-spine { display: none; }
      .aw-mb-page--hidden-sm { display: none; }
      .aw-mb-float-panel { right: 6px; width: calc(100vw - 36px); max-height: min(64vh, 420px); }
      .aw-mb-stk-bar { max-width: calc(100vw - 28px); flex-wrap: wrap; justify-content: center; }
    }
  `;
  if (!prev) (doc.head || doc.documentElement).appendChild(st);
}

function createMemoBookController(host, options) {
  const opts = options || {};
  const MB = {
    doc: null,
    chatBtn: null,
    bookModal: null,
    toastEl: null,
    toastTimer: null,
    open: false,
    panelOpen: false, // Clean pure book by default; corner toggle opens quick settings/stickers
    archiveMode: false,
    archiveMsg: '',
    drawerTab: 'stickers', // 'style' | 'stickers' inside collapsible panel
    stickerCat: 'wiki',
    stickerTargetPref: 'auto', // 'auto' | 'left' | 'right' | 'desk'
    customTextColor: '#2d2013',
    selectedStickerId: '',
    exportIncludeImages: false,
    importGroupDraft: '',
    importSyncChoice: null,
    editingGroupId: '',
    fontId: 'serif',
    textureId: 'rough_parchment',
    rulingId: 'dashed',
    fontSize: 14,
    customFontName: '',
    customFontSrc: '',
    customBgSrc: '',
    customBgMode: 'veil', // 'veil' | 'clear' | 'tile'
    styleScope: 'current', // 'current' | 'left' | 'right' | 'global'
    pageStyles: {},
    prefsLoaded: false,
    spreadIdx: 0,
    mobilePageOffset: 0,
    focusTermName: '',
    onlyAnnotated: false,
    inboxOpen: false,
    confirmTearTerm: '',
    shareMenuTerm: '',
    hasPurpleGlow: false,
    _dragGuardUntil: 0,
    deskOffset: null,
    toastKind: '', // '' | 'unlock' | 'share'
    toastDismissed: false,
    lastSharePreviewUrl: '',
    lastShareDownloadName: '',
    lastShareBlob: null,
    saveTimer: null,
    destroyed: false,
    pollTimer: null
  };

  function estimateShareTextStats(noteText, name, stamp) {
    const body = String(noteText || '').trim();
    const visible = body.replace(/\s+/g, '');
    const charCount = Array.from(visible).length;
    const headerSample = `${String(name || '')}${String(stamp || '')}${body}`;
    let cjk = 0;
    let other = 0;
    for (const ch of Array.from(headerSample)) {
      if (/[\u3000-\u9fff\uff00-\uffef]/.test(ch)) cjk += 1;
      else if (!/\s/.test(ch)) other += 1;
    }
    const textBodyTokens = Math.max(12, Math.ceil(cjk * 1.6 + other * 0.45));
    const totalTextModeTokens = 42 + textBodyTokens;
    const totalImgCompanionTokens = 52 + (body ? textBodyTokens : 0);
    return {
      charCount,
      textBodyTokens,
      totalTextModeTokens,
      totalImgCompanionTokens
    };
  }

  function isEnabled() {
    return typeof opts.getEnabled === 'function' ? Boolean(opts.getEnabled()) : true;
  }

  function getStorage(doc) {
    const win = doc && doc.defaultView;
    try {
      return (host && host.localStorage) || (win && win.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
    } catch (e) {
      return null;
    }
  }

  function normalizePageStyleObj(p) {
    if (!p || typeof p !== 'object') return {};
    const out = {};
    if (MB_FONTS[p.fontId]) out.fontId = p.fontId;
    if (MB_TEXTURES[p.textureId]) out.textureId = p.textureId;
    if (MB_RULINGS[p.rulingId]) out.rulingId = p.rulingId;
    if (isFinite(Number(p.fontSize))) out.fontSize = Math.max(11, Math.min(26, Math.round(Number(p.fontSize))));
    if (typeof p.customFontName === 'string') out.customFontName = p.customFontName.slice(0, 80);
    if (typeof p.customFontSrc === 'string') out.customFontSrc = p.customFontSrc.slice(0, 1800000);
    if (typeof p.customBgSrc === 'string') out.customBgSrc = p.customBgSrc.slice(0, 600000);
    if (p.customBgMode === 'veil' || p.customBgMode === 'clear' || p.customBgMode === 'tile') out.customBgMode = p.customBgMode;
    return out;
  }

  function loadBookPrefs(doc) {
    if (MB.prefsLoaded) return;
    MB.prefsLoaded = true;
    const st = getStorage(doc);
    if (!st) return;
    try {
      const raw = st.getItem(MB_PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && MB_FONTS[p.fontId]) MB.fontId = p.fontId;
        if (p && MB_TEXTURES[p.textureId]) MB.textureId = p.textureId;
        if (p && MB_RULINGS[p.rulingId]) MB.rulingId = p.rulingId;
        if (p && isFinite(Number(p.fontSize))) MB.fontSize = Math.max(11, Math.min(26, Math.round(Number(p.fontSize))));
        if (p && typeof p.customFontName === 'string') MB.customFontName = p.customFontName.slice(0, 80);
        if (p && typeof p.customFontSrc === 'string') MB.customFontSrc = p.customFontSrc.slice(0, 1800000);
        if (p && typeof p.customBgSrc === 'string') MB.customBgSrc = p.customBgSrc.slice(0, 600000);
        if (p && (p.customBgMode === 'veil' || p.customBgMode === 'clear' || p.customBgMode === 'tile')) MB.customBgMode = p.customBgMode;
        if (p && p.pageStyles && typeof p.pageStyles === 'object') {
          const ps = {};
          Object.keys(p.pageStyles).forEach(k => {
            const norm = normalizePageStyleObj(p.pageStyles[k]);
            if (Object.keys(norm).length) ps[k] = norm;
          });
          MB.pageStyles = ps;
        }
      }
    } catch (e) { /* ignore */ }
  }

  function saveBookPrefs(doc) {
    const st = getStorage(doc);
    if (!st) return;
    const payload = {
      fontId: MB.fontId,
      textureId: MB.textureId,
      rulingId: MB.rulingId,
      fontSize: MB.fontSize,
      customFontName: MB.customFontName,
      customFontSrc: MB.customFontSrc,
      customBgSrc: MB.customBgSrc,
      customBgMode: MB.customBgMode,
      pageStyles: MB.pageStyles || {}
    };
    try {
      st.setItem(MB_PREFS_KEY, JSON.stringify(payload));
    } catch (e) {
      try {
        st.setItem(MB_PREFS_KEY, JSON.stringify(Object.assign({}, payload, {
          customFontSrc: payload.customFontSrc.startsWith('data:') ? '' : payload.customFontSrc,
          customBgSrc: payload.customBgSrc.length > 180000 ? '' : payload.customBgSrc
        })));
      } catch (e2) { /* ignore */ }
    }
  }

  function getGlobalStyleObj() {
    return {
      fontId: MB.fontId,
      textureId: MB.textureId,
      rulingId: MB.rulingId,
      fontSize: MB.fontSize,
      customFontName: MB.customFontName,
      customFontSrc: MB.customFontSrc,
      customBgSrc: MB.customBgSrc,
      customBgMode: MB.customBgMode
    };
  }

  function resolvePageStyle(pageKey) {
    const base = getGlobalStyleObj();
    const ov = (pageKey && pageKey !== '__global__' && MB.pageStyles && MB.pageStyles[pageKey]) || null;
    if (!ov) return Object.assign(base, { hasCustom: false });
    return Object.assign(base, ov, { hasCustom: Object.keys(ov).length > 0 });
  }

  function getStyleScopeContext(leftPage, rightPage, doc) {
    const leftKey = leftPage ? (leftPage.kind === 'index' ? '__index__' : leftPage.name) : '__blank_left__';
    const leftLabel = leftPage ? (leftPage.kind === 'index' ? '扉页' : leftPage.name) : '左留白页';
    const rightKey = rightPage ? rightPage.name : '__blank_right__';
    const rightLabel = rightPage ? rightPage.name : '右留白页';
    const Win = (doc && doc.defaultView) || host;
    const isNarrow = Boolean(Win && Win.innerWidth && Win.innerWidth <= 640);

    let activeSide = MB.styleScope;
    if (activeSide === 'current') {
      if (isNarrow) activeSide = MB.mobilePageOffset === 0 ? 'left' : 'right';
      else if (MB.focusTermName && MB.focusTermName === leftKey) activeSide = 'left';
      else activeSide = rightPage ? 'right' : 'left';
    }
    const targetKey = activeSide === 'global' ? '__global__' : (activeSide === 'left' ? leftKey : rightKey);
    const targetLabel = activeSide === 'global' ? '全本通用' : (activeSide === 'left' ? leftLabel : rightLabel);
    return {
      scope: MB.styleScope,
      activeSide,
      targetKey,
      targetLabel,
      leftKey,
      leftLabel,
      rightKey,
      rightLabel,
      style: resolvePageStyle(targetKey)
    };
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{6}$/i.test(clean)) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return `rgba(243, 229, 199, ${alpha})`;
  }

  function getActiveFontStack(stOpt) {
    const st = stOpt || getGlobalStyleObj();
    const base = (MB_FONTS[st.fontId] || MB_FONTS.serif).stack;
    if (st.customFontName) {
      const safeName = st.customFontName.replace(/["'\\;]/g, '');
      return `"${safeName}", ${base}`;
    }
    return base;
  }

  function syncCustomFontTag(doc, styleListOpt) {
    if (!doc || !doc.head) return;
    const list = Array.isArray(styleListOpt) && styleListOpt.length ? styleListOpt : [getGlobalStyleObj()];
    const cssLinks = [];
    const faceRules = [];
    const seen = new Set();
    list.forEach(st => {
      if (!st || !st.customFontSrc) return;
      const sig = `${st.customFontName}|${st.customFontSrc}`;
      if (seen.has(sig)) return;
      seen.add(sig);
      if (/^https?:\/\/.+\.css/i.test(st.customFontSrc)) {
        cssLinks.push(st.customFontSrc);
      } else if (st.customFontName && /^(?:data:|https?:\/\/|\/)/i.test(st.customFontSrc)) {
        const safeFam = st.customFontName.replace(/["'\\;]/g, '');
        const safeUrl = st.customFontSrc.replace(/["'\\]/g, '');
        faceRules.push(`@font-face { font-family: "${safeFam}"; src: url("${safeUrl}"); font-display: swap; }`);
      }
    });

    const oldStyle = doc.getElementById('__aw_mb_custom_font__');
    const oldLink = doc.getElementById('__aw_mb_custom_font_css__');
    if (cssLinks.length) {
      const lnk = oldLink || doc.createElement('link');
      lnk.id = '__aw_mb_custom_font_css__';
      lnk.rel = 'stylesheet';
      lnk.href = cssLinks[0];
      if (!oldLink) doc.head.appendChild(lnk);
    } else if (oldLink && oldLink.remove) {
      oldLink.remove();
    }
    if (faceRules.length) {
      const stEl = oldStyle || doc.createElement('style');
      stEl.id = '__aw_mb_custom_font__';
      stEl.textContent = faceRules.join('\n');
      if (!oldStyle) doc.head.appendChild(stEl);
    } else if (oldStyle && oldStyle.remove) {
      oldStyle.remove();
    }
  }

  function findHostDoc() {
    const wins = [];
    const seen = new Set();
    const pushW = w => { try { if (w && !seen.has(w)) { seen.add(w); wins.push(w); } } catch (e) { /* ignore */ } };
    try { if (host.top) pushW(host.top); } catch (e) { /* ignore */ }
    pushW(host);
    for (let i = 0; i < wins.length && i < 20; i++) {
      let fr = null;
      try { fr = wins[i].frames; } catch (e) { continue; }
      if (!fr) continue;
      for (let k = 0; k < fr.length && k < 20; k++) pushW(fr[k]);
    }
    for (const w of wins) {
      let d = null;
      try { d = w.document; } catch (e) { continue; }
      if (!d) continue;
      try {
        if (d.querySelector('#leftSendForm') || d.querySelector('#rightSendForm') || d.querySelector('#chat')) {
          return d;
        }
      } catch (e) { /* ignore */ }
    }
    for (const w of wins) {
      try { if (w.document && w.document.body) return w.document; } catch (e) { /* ignore */ }
    }
    return host.document || null;
  }

  function syncThemeTo(el, doc) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function' || !doc) return;
    const vars = [
      '--theme-card-bg', '--theme-card-border', '--theme-text-primary',
      '--theme-text-secondary', '--theme-text-muted', '--theme-primary-bg',
      '--theme-primary-text', '--theme-surface-muted', '--theme-window-bg'
    ];
    try {
      const win = doc.defaultView;
      if (win && typeof win.getComputedStyle === 'function' && doc.body) {
        const cf = win.getComputedStyle(doc.body).fontFamily;
        if (cf && String(cf).trim()) el.style.setProperty('--aw-chat-font', String(cf).trim());
      }
      const st = getStorage(doc);
      if (st) {
        const rawC = st.getItem(MB_THEME_CACHE_KEY);
        if (rawC) {
          const cached = JSON.parse(rawC);
          if (cached && typeof cached === 'object') {
            vars.forEach(v => { if (cached[v]) el.style.setProperty(v, String(cached[v])); });
          }
        }
      }
      const srcDoc = typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : null;
      const srcWin = srcDoc && srcDoc.defaultView;
      const srcEl = srcDoc && ((srcDoc.querySelector && srcDoc.querySelector('[data-page="map"]')) || srcDoc.body);
      if (srcEl && srcWin && typeof srcWin.getComputedStyle === 'function') {
        const cs = srcWin.getComputedStyle(srcEl);
        vars.forEach(v => {
          const val = cs.getPropertyValue(v).trim();
          if (val) el.style.setProperty(v, val);
        });
      }
    } catch (e) { /* ignore */ }
  }

  function applyBookTypographyAndPaper(el, doc, styleOpt, allStylesOpt) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
    const st = styleOpt || getGlobalStyleObj();
    syncCustomFontTag(doc || MB.doc, allStylesOpt || [st]);
    const t = MB_TEXTURES[st.textureId] || MB_TEXTURES.rough_parchment;
    const fs = Math.max(11, Math.min(26, Math.round(Number(st.fontSize) || 14)));
    const lh = Math.max(22, Math.round(fs * 2));
    el.style.setProperty('--aw-mb-font', getActiveFontStack(st));
    el.style.setProperty('--aw-mb-font-size', `${fs}px`);
    el.style.setProperty('--aw-mb-line-h', `${lh}px`);
    el.style.setProperty('--aw-mb-page-bg', t.pageBg);
    el.style.setProperty('--aw-mb-ink', t.ink);
    el.style.setProperty('--aw-mb-muted', t.muted);
    el.style.setProperty('--aw-mb-accent', t.accent);
    el.style.setProperty('--aw-mb-border', t.border);
    el.style.setProperty('--aw-mb-line-bg', makePageRulingBg(st.rulingId || 'dashed', t.lineStroke, lh));
  }

  function buildPageInlineStyle(pageKey) {
    const st = resolvePageStyle(pageKey);
    const t = MB_TEXTURES[st.textureId] || MB_TEXTURES.rough_parchment;
    const fs = Math.max(11, Math.min(26, Math.round(Number(st.fontSize) || 14)));
    const lh = Math.max(22, Math.round(fs * 2));
    const vars = [
      `--aw-mb-font:${getActiveFontStack(st)}`,
      `--aw-mb-font-size:${fs}px`,
      `--aw-mb-line-h:${lh}px`,
      `--aw-mb-page-bg:${t.pageBg}`,
      `--aw-mb-ink:${t.ink}`,
      `--aw-mb-muted:${t.muted}`,
      `--aw-mb-accent:${t.accent}`,
      `--aw-mb-border:${t.border}`,
      `--aw-mb-line-bg:${makePageRulingBg(st.rulingId || 'dashed', t.lineStroke, lh)}`
    ];
    if (st.customBgSrc) {
      const safeBg = String(st.customBgSrc).replace(/["'\\]/g, '');
      const alpha = st.customBgMode === 'clear' ? 0.56 : (st.customBgMode === 'tile' ? 0.62 : 0.80);
      const veil = hexToRgba(t.pageBg, alpha);
      vars.push(`background-image:linear-gradient(to bottom,${veil},${veil}),url("${safeBg}")`);
      if (st.customBgMode === 'tile') {
        vars.push('background-repeat:repeat', 'background-size:220px auto', 'background-position:top left');
      } else {
        vars.push('background-repeat:no-repeat', 'background-size:cover', 'background-position:center center');
      }
    }
    return { st, texCls: `aw-mb-tex--${t.id}`, styleAttr: vars.join(';') };
  }

  function syncChatBarShareBadge(btn) {
    if (!btn) return;
    const active = loadMemoShare(host);
    const armed = Boolean(active && active.active && active.name);
    const purple = !armed && Boolean(MB.hasPurpleGlow);
    const st = armed ? 'armed' : (purple ? 'purple' : 'idle');
    const cls = armed
      ? 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item aw-ext-memo-item--armed'
      : (purple ? 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item aw-ext-memo-item--purple' : 'list-group-item flex-container flexGap5 interactable aw-ext-memo-item');
    if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('class', cls);
      btn.setAttribute('data-aw-state', st);
      btn.setAttribute(
        'title',
        armed
          ? `已启用下轮递送手账：「${active.name}」（${active.mode === 'image' ? '快照+文字' : '纯文字'}），点此打开或收起`
          : (purple
            ? '本轮天象已显露（可点击打开手账本拾取新纸页或写下此刻）'
            : '打开或收起阿斯塔利亚手账本（记录旅途天象与同伴记忆 · 零Token）')
      );
    }
    const tagHtml = armed
      ? '<span class="aw-ext-memo-tag">待递送</span>'
      : (purple ? '<span class="aw-ext-memo-tag aw-ext-memo-tag--new">新纸页</span>' : '');
    btn.innerHTML = `<span>手账本</span>${tagHtml}`;
  }

  function ensureChatBarBtn() {
    const doc = MB.doc;
    if (!doc) return;
    const extMenu = doc.querySelector ? doc.querySelector('#extensionsMenu') : null;
    let btn = MB.chatBtn && MB.chatBtn.isConnected ? MB.chatBtn : doc.getElementById('__aw_chat_memo_btn__');
    // Always remove legacy leftSendForm / rightSendForm button so mobile muscle memory stays clean
    if (btn && extMenu && btn.parentElement && btn.parentElement !== extMenu) {
      try { if (typeof btn.remove === 'function') btn.remove(); } catch (e) { /* ignore */ }
      btn = null;
      MB.chatBtn = null;
    }
    if (!isEnabled() || !extMenu) {
      if (btn && btn.style) btn.style.display = 'none';
      return;
    }
    if (!btn) {
      btn = doc.createElement('div');
      btn.id = '__aw_chat_memo_btn__';
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.setAttribute('data-aw-ignore', '1');
      }
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        try {
          if (extMenu.style) extMenu.style.display = 'none';
          const wandBtn = doc.querySelector && doc.querySelector('#extensionsMenuButton');
          if (wandBtn && wandBtn.classList && wandBtn.classList.contains('active') && typeof wandBtn.click === 'function') {
            wandBtn.click();
          }
        } catch (e) { /* ignore */ }
        if (MB.open) {
          closeBook();
          return;
        }
        const active = loadMemoShare(host);
        openBook(active && active.active && active.name ? active.name : '');
      };
      extMenu.appendChild(btn);
    }
    syncChatBarShareBadge(btn);
    if (btn.style) btn.style.display = 'flex';
    MB.chatBtn = btn;
  }

  function getBookPages() {
    const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
    const memo = loadMemoBook(host, codex);
    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    const byName = (cat && cat.byName) || {};

    const names = memo.order.slice();
    if (MB.focusTermName && !names.includes(MB.focusTermName)) {
      names.push(MB.focusTermName);
    }

    const pages = names.map(name => {
      const rec = memo.entries[name] || { name, firstAt: '', region: '', note: '', pinned: false, groupId: '' };
      const catEntry = byName[name] || null;
      const originTitle = (memo.groups && rec.groupId && memo.groups[rec.groupId] && memo.groups[rec.groupId].name)
        || rec.originTitle
        || '';
      return {
        kind: 'entry',
        name,
        baseName: rec.baseName || '',
        tier: (catEntry && catEntry.tier) || rec.tier || '',
        iconKey: (catEntry && catEntry.iconKey) || rec.iconKey || 'celestial',
        firstAt: rec.firstAt || '',
        region: rec.region || '',
        note: rec.note || '',
        pinned: Boolean(rec.pinned),
        groupId: rec.groupId || '',
        originTitle,
        crossSave: Boolean(rec.crossSave) && !(codex.unlocked && codex.unlocked[name]),
        updatedAt: rec.updatedAt || 0
      };
    });

    const filteredIdx = pages.filter(p => !MB.onlyAnnotated || Boolean(String(p.note || '').trim()));
    return {
      memo,
      allPages: pages,
      indexEntries: filteredIdx,
      inbox: Array.isArray(memo.inbox) ? memo.inbox : [],
      totalCollected: pages.length,
      totalAnnotated: pages.filter(p => String(p.note || '').trim().length > 0).length
    };
  }

  function flushPendingSaves() {
    if (MB.saveTimer) {
      clearTimeout(MB.saveTimer);
      MB.saveTimer = null;
    }
    if (!MB.bookModal) return;
    const areas = MB.bookModal.querySelectorAll ? MB.bookModal.querySelectorAll('textarea[data-aw-mb-name]') : [];
    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    const snap = typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null;
    const fallbackWhen = snap && snap.time ? formatSnapshotTimestamp(snap.time) : '';
    const fallbackReg = (snap && snap.currentRegion && snap.currentRegion.shortName) || '';
    areas.forEach(ta => {
      const nm = ta.getAttribute('data-aw-mb-name');
      if (!nm || ta._awDirty !== true) return;
      ta._awDirty = false;
      const catEntry = cat && cat.byName && cat.byName[nm];
      saveMemoNote(host, nm, ta.value || '', {
        tier: (catEntry && catEntry.tier) || '',
        iconKey: (catEntry && catEntry.iconKey) || 'celestial',
        firstAt: fallbackWhen,
        region: fallbackReg
      });
    });
    const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '';
    if (saveLbl) saveMemoVaultSnapshot(host, saveLbl, loadMemoBook(host));
  }

  function buildSceneDraft(phenomName, kind) {
    const snap = typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null;
    const statData = typeof opts.getStatData === 'function' ? opts.getStatData() : {};
    const aiTexts = typeof opts.getAiTexts === 'function' ? opts.getAiTexts() : [];

    const when = snap && snap.time ? formatSnapshotTimestamp(snap.time) : '';
    const where = (snap && snap.currentRegion && snap.currentRegion.shortName) || '阿斯塔利亚';
    const chars = capturePresentCharacters(statData, aiTexts);
    const snippet = extractStorySnippetForMemo(aiTexts, phenomName);

    if (kind === 'chars') {
      return chars.summaryText
        ? `在场：${chars.summaryText}`
        : `在场：（暂未从角色管理器识别到同行人物，可手动补记）`;
    }
    if (kind === 'snippet') {
      return snippet ? `「${snippet.replace(/^[「“]+|[」”]+$/g, '')}」` : '';
    }
    if (kind === 'stamp') {
      return `—— 记于 ${[when, where].filter(Boolean).join(' · ') || where}`;
    }
    const lines = [];
    lines.push(`日期：${[when, where].filter(Boolean).join(' · ') || where}`);
    if (chars.summaryText) lines.push(`在场：${chars.summaryText}`);
    else lines.push('在场：');
    if (snippet) lines.push(snippet);
    else lines.push('');
    lines.push(`—— 记于 ${where}`);
    return lines.join('\n');
  }

  function renderStickersForTarget(stickers, targetKey, favMapOpt) {
    const list = (stickers || []).filter(s => s && s.target === targetKey)
      .slice()
      .sort((a, b) => (Number(a.zIndex) || 10) - (Number(b.zIndex) || 10));
    if (!list.length) return '';
    const favMap = favMapOpt || {};
    let selCtrlHtml = '';
    const itemsHtml = list.map(s => {
      const isSel = MB.selectedStickerId === s.id;
      const resolvedSrc = s.src || (s.favId && favMap[s.favId]) || '';
      const isImg = s.kind === 'image' && Boolean(resolvedSrc);
      const isText = s.kind === 'text';
      const hasBoxW = isFinite(Number(s.boxW)) && Number(s.boxW) > 0;
      const hasBoxH = isFinite(Number(s.boxH)) && Number(s.boxH) > 0;
      const baseZ = isFinite(Number(s.zIndex)) ? Number(s.zIndex) : 10;
      let dimStyle = '';
      if (isImg) {
        dimStyle = `width:${s.size}px;${hasBoxH ? `height:${s.boxH}px;` : ''}`;
      } else {
        const wCss = hasBoxW ? `width:${s.boxW}px;` : 'max-width:440px;';
        const hCss = hasBoxH ? `min-height:${s.boxH}px;` : '';
        dimStyle = `${wCss}${hCss}font-size:${s.size}px;${s.color ? `color:${escMb(s.color)};` : ''}`;
      }
      const posTrans = `left:${s.xPct}%;top:${s.yPct}%;${dimStyle}transform:translate(-50%,-50%) rotate(${s.rot}deg);`;
      // Keep the sticker content strictly at its true user zIndex (never pull selected content above foreground layers!)
      const styleStr = `${posTrans}z-index:${baseZ};`;
      const bodyHtml = isImg
        ? `<img class="aw-mb-stk-img" src="${escMb(resolvedSrc)}" alt="${escMb(s.label || '贴图')}" draggable="false">`
        : (isText ? `<span class="aw-mb-stk-txt">${escMb(s.emoji)}</span>` : escMb(s.emoji));
      if (isSel) {
        const colorBtns = isText
          ? MB_TEXT_COLORS.map(c => `<button type="button" class="aw-mb-colordot${s.color === c.id ? ' aw-mb-colordot--on' : ''}" style="background:${c.id}" data-aw-mb-stkrecolor="${escMb(s.id)}:${c.id}" title="直接换色：${c.label}"></button>`).join('') +
            `<input type="color" value="${escMb(/^#[0-9a-f]{6}$/i.test(String(s.color || '')) ? s.color : '#2d2013')}" data-aw-mb-stkcolpick="${escMb(s.id)}" title="自选任意字体颜色" style="width:18px;height:16px;padding:0;border:none;background:transparent;cursor:pointer">`
          : '';
        const stepVal = isImg ? 12 : 2;
        const resetBtn = (hasBoxW || hasBoxH)
          ? `<button type="button" data-aw-mb-stkreset="${escMb(s.id)}" title="还原默认自适应宽高">↺</button>`
          : '';
        const layerBtns = `<button type="button" data-aw-mb-stklayerbtn="${escMb(s.id)}:top" title="置顶到最上层">顶</button><button type="button" data-aw-mb-stklayerbtn="${escMb(s.id)}:up" title="上移一层">▲</button><button type="button" data-aw-mb-stklayerbtn="${escMb(s.id)}:down" title="下移一层">▼</button><button type="button" data-aw-mb-stklayerbtn="${escMb(s.id)}:bottom" title="置底到最下层">底</button>`;
        const selBar = `<span class="aw-mb-stk-bar" data-aw-mb-stkbar="1">${colorBtns}<button type="button" data-aw-mb-stkfs="${escMb(s.id)}:-${stepVal}" title="缩小字号/尺寸">${isImg ? '小-' : 'A-'}</button><input type="number" class="aw-mb-stk-fsinp" min="${isImg ? 24 : 8}" max="${isImg ? 520 : 160}" value="${s.size}" data-aw-mb-stkfsinp="${escMb(s.id)}" title="直接输入数字修改字号/大小"><button type="button" data-aw-mb-stkfs="${escMb(s.id)}:${stepVal}" title="放大字号/尺寸">${isImg ? '大+' : 'A+'}</button>${layerBtns}${resetBtn}</span>`;
        const handles = `<span class="aw-mb-stk-rot-stem"></span><span class="aw-mb-stk-rot-knob" data-aw-mb-stkrot="${escMb(s.id)}" title="按住围绕中心自由旋转（支持倒转）"></span><button type="button" class="aw-mb-stk-del-x" data-aw-mb-stkdel="${escMb(s.id)}" title="撕下贴纸">✕</button><span class="aw-mb-stk-resize-grip" data-aw-mb-stksize="${escMb(s.id)}" title="按住单角自由拉宽、拉高与缩放">↘</span>`;
        const mirrorHtml = isImg
          ? `<span class="aw-mb-stk-mirror"><span style="display:block;width:${s.size}px;${hasBoxH ? `height:${s.boxH}px;` : `height:${s.size}px;`}"></span></span>`
          : `<span class="aw-mb-stk-mirror">${isText ? escMb(s.emoji) : escMb(s.emoji)}</span>`;
        selCtrlHtml = `<span class="aw-mb-stk-ctrlwrap" data-aw-mb-ctrlfor="${escMb(s.id)}" style="${posTrans}z-index:9500;">${handles}${mirrorHtml}${selBar}</span>`;
      }
      const cls = `aw-mb-sticker${isText ? ' aw-mb-sticker--text' : ''}${isSel ? ' aw-mb-sticker--sel' : ''}`;
      return `<span class="${cls}" data-aw-mb-stkid="${escMb(s.id)}" style="${styleStr}" title="拖拽移动 · 点选后可调图层/旋转/大小">${bodyHtml}</span>`;
    }).join('');
    return `<div class="aw-mb-sticker-layer" data-aw-mb-stklayer="${escMb(targetKey)}">` + itemsHtml + selCtrlHtml + '</div>';
  }

  function renderStyleStepper(key, label, value, width, title = value) {
    const arrow = (direction, glyph, verb) => `<button type="button" data-aw-mb-style-step="${key}:${direction}" aria-label="${verb}${label}" title="${verb}${label}">${glyph}</button>`;
    return `<span class="aw-mb-style-stepper" data-aw-mb-stepper="${key}" role="group" aria-label="${label}" style="--aw-mb-style-value-width:${width}">
      ${arrow(-1, '‹', '上一项')}
      <span class="aw-mb-style-value" title="${escMb(title)}">${escMb(value)}</span>
      ${arrow(1, '›', '下一项')}
    </span>`;
  }

  function renderFloatingPanelHtml(curPhenom, spreadIdx, maxSpread, favList, scopeCtx, importOpen) {
    if (!MB.panelOpen) return '';
    const sc = scopeCtx || { activeSide: 'global', targetKey: '__global__', targetLabel: '全本通用', leftLabel: '左页', rightLabel: '右页', style: getGlobalStyleObj() };
    const st = sc.style || getGlobalStyleObj();
    let tabBody = '';
    if (MB.drawerTab === 'style') {
      const scopeLabel = { left: '左页', right: '右页', global: '全本' }[sc.activeSide];
      const fontLabel = st.customFontName || MB_FONTS[st.fontId].label;
      const customFontUrl = st.customFontSrc || st.customFontName || '';
      const bgModeChips = st.customBgSrc ? [
        { id: 'veil', label: '淡雅垫底' },
        { id: 'clear', label: '轻纱透图' },
        { id: 'tile', label: '平铺纸纹' }
      ].map(m =>
        `<button type="button" class="aw-mb-chip${st.customBgMode === m.id ? ' aw-mb-chip--on' : ''}" data-aw-mb-bgmode="${m.id}">${m.label}</button>`
      ).join('') : '';

      tabBody = `<div class="aw-mb-style-row" data-aw-mb-style-row="1">
          ${renderStyleStepper('scope', '生效范围', scopeLabel, '24px', sc.targetLabel)}
          ${renderStyleStepper('font', '字体', fontLabel, '48px')}
          ${renderStyleStepper('size', '字号', `${st.fontSize}px`, '28px')}
          ${renderStyleStepper('ruling', '纸页格式', MB_RULINGS[st.rulingId].label, '48px')}
          ${renderStyleStepper('texture', '纸纹配色', MB_TEXTURES[st.textureId].label, '58px')}
          <button type="button" class="aw-mb-chip" data-aw-mb-act="toggle-style-import" aria-controls="__aw_mb_style_import__" aria-expanded="${Boolean(importOpen)}">导入 ${importOpen ? '▴' : '▾'}</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="style-apply-all" title="将此刻选定样式一键应用到全本所有纸页">同步全本</button>
          ${(sc.targetKey !== '__global__' && st.hasCustom) ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="style-reset-page" title="清除本页独立样式，恢复跟随全本默认">重置本页</button>' : ''}
        </div>
        <div class="aw-mb-style-import" id="__aw_mb_style_import__" data-aw-mb-style-import="1"${importOpen ? '' : ' hidden'}>
          <div class="aw-mb-drawer-row">
            <input type="text" class="aw-mb-custom-emoji" data-aw-mb-cfont-inp="1" aria-label="字体名称或 CSS 链接" value="${escMb(customFontUrl)}" placeholder="系统字体名或字体 CSS 链接…">
            <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="apply-cfont">套用字体</button>
            <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-cfont-file" title="导入本地 .ttf / .otf / .woff2 字体文件">上传字体</button>
            ${customFontUrl ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="clear-cfont">↺ 还原字体</button>' : ''}
          </div>
          <div class="aw-mb-drawer-row">
            <input type="text" class="aw-mb-custom-emoji" data-aw-mb-cbg-inp="1" aria-label="底图或纸纹链接" value="${escMb(st.customBgSrc && !st.customBgSrc.startsWith('data:') ? st.customBgSrc : '')}" placeholder="底图或平铺纸纹 URL…">
            <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="apply-cbg">套用底图</button>
            <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-cbg-file">上传图片</button>
            ${bgModeChips}
            ${st.customBgSrc ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="clear-cbg">✕ 清除底图</button>' : ''}
          </div>
        </div>`;
    } else if (MB.drawerTab === 'stickers') {
      const cats = Object.keys(MB_STICKER_PACKS);
      const favCount = (favList && favList.length) || 0;
      const catTabs = cats.map(k =>
        `<button type="button" class="aw-mb-chip${MB.stickerCat === k ? ' aw-mb-chip--on' : ''}" data-aw-mb-stkcat="${escMb(k)}">${escMb(MB_STICKER_PACKS[k].label)}</button>`
      ).join('') + `<button type="button" class="aw-mb-chip${MB.stickerCat === 'fav' ? ' aw-mb-chip--on' : ''}" data-aw-mb-stkcat="fav">常用表情(${favCount})</button>`;
      const targets = [
        { id: 'auto', label: '当前页' },
        { id: 'left', label: '左页' },
        { id: 'right', label: '右页' },
        { id: 'desk', label: '皮壳边' }
      ].map(tg =>
        `<button type="button" class="aw-mb-chip${MB.stickerTargetPref === tg.id ? ' aw-mb-chip--on' : ''}" data-aw-mb-stktgt="${tg.id}">${tg.label}</button>`
      ).join('');

      let itemsHtml = '';
      if (MB.stickerCat === 'fav') {
        itemsHtml = favCount
          ? favList.map(fv => `<span class="aw-mb-fav-wrap" data-aw-mb-usefav="${escMb(fv.id)}" title="${escMb(fv.label)}（点击或按住拖进书页）"><img class="aw-mb-fav-img" draggable="false" style="pointer-events:none" src="${escMb(fv.src)}" alt="${escMb(fv.label)}"><button type="button" class="aw-mb-fav-del" data-aw-mb-delfav="${escMb(fv.id)}" title="从常用库移除">×</button></span>`).join('')
          : '<span style="opacity:0.72;font-size:10.5px">尚未收藏常用表情：点下方「上传常用表情」可跨存档永久收藏；只需贴一次请点「上传临时贴图」或直接 Ctrl+V。</span>';
      } else {
        const curCat = MB_STICKER_PACKS[MB.stickerCat] || MB_STICKER_PACKS.wiki;
        itemsHtml = curCat.items.map(it =>
          `<button type="button" class="aw-mb-stk-btn" data-aw-mb-addstk="${escMb(it.emoji)}:${escMb(it.label)}" title="${escMb(it.label)}（点击贴上或直接按住拖到书页）">${escMb(it.emoji)}</button>`
        ).join('');
      }

      const colorDots = MB_TEXT_COLORS.map(c =>
        `<button type="button" class="aw-mb-colordot${MB.customTextColor === c.id ? ' aw-mb-colordot--on' : ''}" style="background:${c.id}" data-aw-mb-txtcol="${c.id}" title="手写便签字色：${c.label}"></button>`
      ).join('');
      tabBody = `<div class="aw-mb-drawer-row" style="justify-content:space-between">
          <span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap">${catTabs}</span>
          <span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap"><span style="opacity:0.75">贴至：</span>${targets}</span>
        </div>
        <div class="aw-mb-drawer-row">${itemsHtml}</div>
        <div class="aw-mb-drawer-row">
          <input type="text" class="aw-mb-custom-emoji" data-aw-mb-customemoji="1" placeholder="写短句/颜文字，或 Ctrl+V 临时贴图/贴图网址…">
          <span style="display:inline-flex;align-items:center;gap:4px">${colorDots}</span>
          <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="add-custom-emoji">＋ 贴上</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-temp-img" title="从手机相册或电脑选取图片作为一次性临时贴图贴到当前页（不加入常用库）">📷 相册/上传临时贴图</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-stk-img" title="从手机相册或电脑选取图片并永久加入「常用表情」库，跨存档全局可用">🖼 相册/上传常用表情</button>
        </div>
        <div style="font-size:10px;opacity:0.74;line-height:1.4">提示：手机端可直接在弹出面板点选「图库/相册」选图；点选或上传后自动贴在空白书页区，按住贴纸或拖曳入页时工具栏会半透明让路。</div>`;
    }

    return `<div class="aw-mb-float-panel${MB.drawerTab === 'style' && !MB.archiveMode ? ' aw-mb-float-panel--style' : ''}" data-aw-mb-panel="1">
      <div class="aw-mb-drawer-row" style="justify-content:space-between">
        <span style="font-weight:700;color:#fde6ba">✦ 手账随身工具 · 第 ${spreadIdx + 1}/${maxSpread + 1} 跨页</span>
        <span style="display:inline-flex;gap:5px;flex-wrap:wrap">
          ${curPhenom ? `<button type="button" class="aw-mb-top-btn" data-aw-mb-act="add-cur">＋ 记「${escMb(curPhenom)}」</button>` : ''}
          <button type="button" class="aw-mb-top-btn ${MB.drawerTab === 'stickers' && !MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="tab-stickers">贴纸/插图</button>
          <button type="button" class="aw-mb-top-btn ${MB.drawerTab === 'style' && !MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="tab-style">Aa 字体/纸纹</button>
          <button type="button" class="aw-mb-top-btn ${MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="toggle-archive">提取/同步</button>
          <button type="button" class="aw-mb-top-btn" data-aw-mb-act="go-index">扉页</button>
          <button type="button" class="aw-mb-top-btn" data-aw-mb-act="tuck-panel">收起 ▴</button>
        </span>
      </div>
      ${MB.archiveMode ? '' : tabBody}
    </div>`;
  }

  function renderArchiveSpreadHtml(memo) {
    const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '阿斯塔利亚存档';
    const defaultFname = `${sanitizeFilename(saveLbl)}的天象日记.txt`;
    const exportedText = exportMemoDiaryText(memo, saveLbl, { host, includeImages: MB.exportIncludeImages });
    const syncVal = MB.importSyncChoice === null ? Boolean(memo.syncCodex) : Boolean(MB.importSyncChoice);
    const vaults = listMemoVaultSnapshots(host).slice(0, 4);
    const vaultRows = vaults.map((v, idx) => {
      const dt = v.updatedAt ? new Date(v.updatedAt).toISOString().slice(5, 16).replace('T', ' ') : '';
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px;font-size:10px">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">▪ ${escMb(v.saveLabel)}（${v.noteCount}篇/${v.stickerCount}贴 · ${dt}）</span>
        <button type="button" class="aw-mb-action-link" data-aw-mb-vault="${idx}">一键捞回</button>
      </div>`;
    }).join('');

    const leftHtml = `<div class="aw-mb-page aw-mb-page--left">
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">✦ 提取本存档《天象日记》</span>
        <span class="aw-mb-pill">${memo.order.length} 页 · ${(memo.stickers || []).length} 贴纸</span>
      </div>
      <div style="margin-top:6px;display:flex;align-items:center;gap:6px;font-size:10.5px">
        <span style="opacity:0.75;flex-shrink:0">文件名：</span>
        <input type="text" class="aw-mb-fname" data-aw-mb-fname="1" value="${escMb(defaultFname)}">
      </div>
      <label style="margin-top:5px;display:inline-flex;align-items:center;gap:5px;font-size:10px;opacity:0.84;cursor:pointer">
        <input type="checkbox" ${MB.exportIncludeImages ? 'checked' : ''} data-aw-mb-expimg="1">
        <span>内嵌表情包图片编码（跨设备备份时勾选；同机换档可不勾，文本干净无乱码）</span>
      </label>
      <textarea class="aw-mb-arch-box" readonly data-aw-mb-exp="1">${escMb(exportedText)}</textarea>
      <div style="margin-top:7px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <button type="button" class="aw-mb-btn-solid" data-aw-mb-act="dl-txt">导出日记文档 (.txt)</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="copy-txt">复制全文</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="go-index">‹ 返回手札</button>
      </div>
      ${MB.archiveMsg ? `<div style="margin-top:4px;font-size:10.5px;color:var(--aw-mb-accent,#8f652c)">${escMb(MB.archiveMsg)}</div>` : ''}
    </div>`;

    const rightHtml = `<div class="aw-mb-page aw-mb-page--right">
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">✦ 跨存档同步导入 / 防炸档保险箱</span>
        <span class="aw-mb-pill">自动归入分区</span>
      </div>
      <div style="margin-top:5px;display:flex;align-items:center;gap:6px;font-size:10.5px">
        <span style="opacity:0.78;flex-shrink:0">导入分区名：</span>
        <input type="text" class="aw-mb-fname" data-aw-mb-impgrp="1" value="${escMb(MB.importGroupDraft)}" placeholder="自动读取档案名，例如《我的吟游诗人的旅程》">
      </div>
      <div class="aw-mb-sync-box">
        <div style="font-weight:700;margin-bottom:2px">✦ 导入后，如何判定大图鉴收录状态？</div>
        <label style="display:flex;align-items:center;gap:5px;cursor:pointer">
          <input type="radio" name="aw_mb_imp_sync" value="keep" ${!syncVal ? 'checked' : ''} data-aw-mb-impsync="false">
          <span><b>保持新旅程神秘感（??? 未收录）</b>：仅留在手札回味</span>
        </label>
        <label style="display:flex;align-items:center;gap:5px;cursor:pointer;margin-top:2px">
          <input type="radio" name="aw_mb_imp_sync" value="sync" ${syncVal ? 'checked' : ''} data-aw-mb-impsync="true">
          <span><b>同步点亮图鉴（判定已收录）</b>：直接点亮手札条目</span>
        </label>
      </div>
      <textarea class="aw-mb-arch-box" data-aw-mb-imp="1" placeholder="粘贴此前导出的天象日记全文（支持 .txt / .md / .json，或在下方选择文件）…"></textarea>
      <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <button type="button" class="aw-mb-btn-solid" data-aw-mb-act="run-import">✦ 合并同步至当前手札</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="pick-file">选择文件导入</button>
      </div>
      ${vaultRows ? `<div class="aw-mb-sync-box" style="margin-top:6px"><div style="font-weight:700">✦ 本机防炸档保险箱（旧档炸了也能直接捞回）：</div>${vaultRows}</div>` : ''}
    </div>`;

    return leftHtml + rightHtml;
  }

  function renderIndexItemRow(it, iconMode) {
    const hasNote = Boolean(String(it.note || '').trim());
    const crossTag = it.crossSave ? '<span style="font-size:9.5px;opacity:0.72;margin-left:4px">[跨档]</span>' : '';
    return `<div class="aw-mb-index-item" data-aw-mb-row="${escMb(it.name)}">
      <button type="button" style="flex:1;min-width:0;display:inline-flex;align-items:center;gap:5px;background:transparent;border:none;padding:0;color:inherit;font-family:inherit;font-size:inherit;cursor:pointer;text-align:left;overflow:hidden" data-aw-mb-jump="${escMb(it.name)}">
        ${renderWeatherIcon(it.iconKey, iconMode, 13)}
        <b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escMb(it.name)}</b>${crossTag}
      </button>
      <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">
        <span style="font-size:10px;opacity:0.72">${hasNote ? '✎ 已题' : '· 留白'}</span>
        <button type="button" class="aw-mb-pin-mini${it.pinned ? ' aw-mb-pin-mini--on' : ''}" data-aw-mb-pin="${escMb(it.name)}" title="${it.pinned ? '取消置顶' : '置顶此条记忆'}">${it.pinned ? '⭐' : '☆'}</button>
      </span>
    </div>`;
  }

  function renderPageHtml(page, side, pageNum, optsPage) {
    const iconMode = typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
    const isLeft = side === 'left';
    const canPrev = optsPage.spreadIdx > 0;
    const canNext = optsPage.spreadIdx < optsPage.maxSpread;
    const smHidden = optsPage.isMobileActive ? '' : ' aw-mb-page--hidden-sm';
    const stickers = optsPage.stickers || [];

    if (!page) {
      const blankKey = `__blank_${side}__`;
      const blankMeta = buildPageInlineStyle(blankKey);
      return `<div class="aw-mb-page aw-mb-page--${side} ${blankMeta.texCls}${smHidden}" style="${escMb(blankMeta.styleAttr)}" data-aw-mb-drop="${blankKey}">
        ${renderStickersForTarget(stickers, blankKey, optsPage.favMap)}
        <div class="aw-mb-page-head"><span class="aw-mb-page-title" style="opacity:0.58">✦ 留白日记页</span></div>
        <div style="flex:1;display:flex;align-items:center;justify-content:center;text-align:center;opacity:0.55;font-size:11.5px;padding:18px;line-height:1.9">
          故事的书页仍敞开着，<br>下一次遇见新天象或导入过往记忆时，<br>这一页会为你写满回忆。
        </div>
        ${!isLeft ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--next" data-aw-mb-nav="next" ${canNext ? '' : 'disabled'}>下一页 ›</button>` : ''}
        <span class="aw-mb-pagenum">P.${pageNum}</span>
      </div>`;
    }

    if (page.kind === 'index') {
      const idxMeta = buildPageInlineStyle('__index__');
      const groups = (page.memo && page.memo.groups) || {};
      const entries = page.indexEntries || [];
      const pinnedList = entries.filter(e => e.pinned);
      const localList = entries.filter(e => !e.groupId || !groups[e.groupId]);
      const groupedMap = {};
      entries.forEach(e => {
        if (e.groupId && groups[e.groupId]) {
          if (!groupedMap[e.groupId]) groupedMap[e.groupId] = [];
          groupedMap[e.groupId].push(e);
        }
      });

      const sections = [];
      if (pinnedList.length) {
        sections.push(`<div class="aw-mb-group-hdr"><span>⭐ 置顶珍藏 (${pinnedList.length})</span></div>`);
        sections.push(pinnedList.map(it => renderIndexItemRow(it, iconMode)).join(''));
      }
      if (localList.length) {
        if (pinnedList.length || Object.keys(groupedMap).length) {
          sections.push(`<div class="aw-mb-group-hdr"><span>📖 本档见闻 (${localList.length})</span></div>`);
        }
        sections.push(localList.map(it => renderIndexItemRow(it, iconMode)).join(''));
      }
      Object.keys(groupedMap).forEach(gid => {
        const grp = groups[gid];
        const items = groupedMap[gid];
        if (MB.editingGroupId === gid) {
          sections.push(`<div class="aw-mb-group-hdr">
            <span>📂</span>
            <input type="text" class="aw-mb-group-rename-inp" data-aw-mb-grpnameinp="${escMb(gid)}" value="${escMb(grp.name)}">
            <button type="button" class="aw-mb-action-link" data-aw-mb-grpsave="${escMb(gid)}">保存</button>
          </div>`);
        } else {
          sections.push(`<div class="aw-mb-group-hdr">
            <span>📂 ${escMb(grp.name)} (${items.length})</span>
            <button type="button" class="aw-mb-action-link" data-aw-mb-grpedit="${escMb(gid)}" title="自定义分区名称">✎ 改名</button>
          </div>`);
        }
        sections.push(items.map(it => renderIndexItemRow(it, iconMode)).join(''));
      });

      const rowsHtml = sections.join('') || '<div style="opacity:0.6;font-size:11px;padding:12px">尚无记录。剧情遇见天象会自动生成专属页，也可以点右上角「⚙ 工具」新增天象页或同步旧存档～</div>';
      const syncOn = Boolean(page.memo && page.memo.syncCodex);
      const anyShare = optsPage.activeShare && optsPage.activeShare.active ? optsPage.activeShare : null;
      const inboxList = Array.isArray(page.memo && page.memo.inbox) ? page.memo.inbox : [];
      const inboxHtml = (MB.inboxOpen)
        ? `<div class="aw-mb-inbox-drawer" data-aw-mb-inboxdrawer="1">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:700">
              <span>重复触发纸页收容筐（图鉴已有条目不直接发页）</span>
              ${inboxList.length ? '<button type="button" class="aw-mb-action-link" data-aw-mb-act="clear-inbox" title="一键销毁所有囤积空白纸页">清空纸库</button>' : ''}
            </div>
            ${inboxList.length
              ? inboxList.map(ib => `<div class="aw-mb-inbox-item" data-aw-mb-inboxid="${escMb(ib.id)}">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${escMb(ib.name)}</b> <span style="opacity:0.72">(${escMb([ib.firstAt, ib.region].filter(Boolean).join(' · ') || '重复邂逅')})</span></span>
                  <span style="display:inline-flex;gap:5px;flex-shrink:0">
                    <button type="button" class="aw-mb-action-link" data-aw-mb-claiminbox="${escMb(ib.id)}" title="取一张写进手账">取页</button>
                    <button type="button" class="aw-mb-action-link" data-aw-mb-dropinbox="${escMb(ib.id)}" title="撕毁这张重复触发纸页">销毁</button>
                  </span>
                </div>`).join('')
              : '<div style="opacity:0.68;padding:3px 0">当前没有待领取的重复天象纸页。</div>'}
          </div>`
        : '';

      return `<div class="aw-mb-page aw-mb-page--left ${idxMeta.texCls}${smHidden}" style="${escMb(idxMeta.styleAttr)}" data-aw-mb-drop="__index__">
        ${renderStickersForTarget(stickers, '__index__', optsPage.favMap)}
        <div class="aw-mb-page-head">
          <span class="aw-mb-page-title">✦ 扉页 · 天象回忆录</span>
          <span class="aw-mb-pill">已写 ${page.totalAnnotated}/${page.totalCollected}</span>
        </div>
        <div class="aw-mb-stamp">
          <button type="button" class="aw-mb-action-link" data-aw-mb-act="toggle-codex-sync" title="切换是否将手札记录同步点亮到大图鉴">
            ${syncOn ? '图鉴联动：已同步点亮' : '图鉴联动：保持未收录'}
          </button>
          <span style="display:inline-flex;align-items:center;gap:6px">
            <button type="button" class="aw-mb-action-link ${inboxList.length ? 'aw-mb-action-link--share' : ''}" data-aw-mb-act="toggle-inbox" title="查看已收录天象再次触发时收容进来的纸页，可自由取页或销毁">纸页收容(${inboxList.length})</button>
            <button type="button" class="aw-mb-action-link" data-aw-mb-act="toggle-filter">${MB.onlyAnnotated ? '查看全部' : '仅看已写'}</button>
          </span>
        </div>
        ${inboxHtml}
        ${anyShare ? `<div class="aw-mb-share-armed-bar" style="margin-top:5px" data-aw-mb-idxshare="1">
          <span>✓ 下轮递出：「${escMb(anyShare.name)}」（${anyShare.mode === 'image' ? '快照+文字' : '纯文字'}）</span>
          <span style="display:inline-flex;gap:5px">
            <button type="button" class="aw-mb-action-link" data-aw-mb-jump="${escMb(anyShare.name)}">查看页</button>
            <button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${escMb(anyShare.name)}">取消启用</button>
          </span>
        </div>` : ''}
        <div class="aw-mb-index-scroll">${rowsHtml}</div>
        ${canPrev ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--prev" data-aw-mb-nav="prev">‹ 上一页</button>` : ''}
        <span class="aw-mb-pagenum">扉页</span>
      </div>`;
    }

    const pageMeta = buildPageInlineStyle(page.name);
    const tierLbl = MB_TIER_LABELS[page.tier] || '天象';
    const stampText = [page.firstAt || '旅途拾遗', page.region].filter(Boolean).join(' · ');
    const savedMark = String(page.note || '').trim() ? '✓ 已留存' : '✎ 轻点虚线记下此刻';
    const activeShare = optsPage.activeShare && optsPage.activeShare.active && optsPage.activeShare.name === page.name
      ? optsPage.activeShare
      : null;
    const isShareMenuOpen = MB.shareMenuTerm === page.name;
    const isConfirmTear = MB.confirmTearTerm === page.name;
    const shareStats = estimateShareTextStats(page.note, page.name, stampText);
    const tearCtrlHtml = isConfirmTear
      ? `<span style="display:inline-flex;align-items:center;gap:4px" data-aw-mb-tearbox="${escMb(page.name)}"><button type="button" class="aw-mb-action-link aw-mb-action-link--armed" data-aw-mb-tearconfirm="${escMb(page.name)}">确认撕毁</button><button type="button" class="aw-mb-action-link" data-aw-mb-tearcancel="1">取消</button></span>`
      : `<button type="button" class="aw-mb-action-link" data-aw-mb-tear="${escMb(page.name)}" title="从手账中撕掉并销毁这一页（不会删除大图鉴收录记录）">撕页</button>`;
    return `<div class="aw-mb-page aw-mb-page--${side} ${pageMeta.texCls}${smHidden}" style="${escMb(pageMeta.styleAttr)}" data-aw-mb-drop="${escMb(page.name)}">
      ${renderStickersForTarget(stickers, page.name, optsPage.favMap)}
      ${page.originTitle ? `<div class="aw-mb-page-origin" data-aw-mb-origin="${escMb(page.name)}"><span>溯源 · ${escMb(page.originTitle)}</span>${page.crossSave ? '<span class="aw-mb-pill">跨档回忆</span>' : ''}</div>` : ''}
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">${renderWeatherIcon(page.iconKey, iconMode, 15)}<span>${escMb(page.name)}</span>${(!page.originTitle && page.crossSave) ? '<span class="aw-mb-pill">跨档回忆</span>' : ''}</span>
        <span style="display:inline-flex;align-items:center;gap:4px">
          <button type="button" class="aw-mb-action-link" data-aw-mb-pin="${escMb(page.name)}" title="${page.pinned ? '从置顶区移出' : '置顶到扉页收藏区'}">${page.pinned ? '★ 已置顶' : '☆ 置顶'}</button>
          ${tearCtrlHtml}
          <span class="aw-mb-pill">${escMb(tierLbl)}</span>
        </span>
      </div>
      <div class="aw-mb-stamp">
        <span>★ ${escMb(stampText)}${pageMeta.st.hasCustom ? ' <span class="aw-mb-pill" title="该页拥有独立纸页/字体/底图设置">✦ 独立纸页</span>' : ''}</span>
        <span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">
          ${activeShare ? `<span class="aw-mb-pill" data-aw-mb-sharestatus="${escMb(page.name)}">✓ 已启用递送(${activeShare.mode === 'image' ? '快照+文字' : '纯文字'})</span><button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${escMb(page.name)}">取消启用</button>` : ''}
          <span data-aw-mb-saved="${escMb(page.name)}" style="opacity:0.74">${savedMark}</span>
        </span>
      </div>
      <div class="aw-mb-tools">
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="draft:${escMb(page.name)}" title="一键生成含日期、在场人物与正文摘录的日记模板">✦ 一键拾取本轮记忆</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="chars:${escMb(page.name)}" title="从角色管理器导入此刻在场角色与心绪">＋ 在场人物</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="snippet:${escMb(page.name)}" title="摘录当前正文里的对话或环境独白">＋ 正文独白</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="stamp:${escMb(page.name)}" title="在文末落款当前年份日期与地点">＋ 落款</button>
        <button type="button" class="aw-mb-action-link ${activeShare ? 'aw-mb-action-link--armed' : 'aw-mb-action-link--share'}" data-aw-mb-sharemenu="${escMb(page.name)}" title="${activeShare ? '当前已启用下轮递送，点击可切换模式或取消启用' : '将这一页手账在下一轮对话递给正文角色看'}">${activeShare ? `✓ 已启用(${activeShare.mode === 'image' ? '快照+文字' : '纯文字'})` : '✦ 递给角色看'}</button>
      </div>
      ${isShareMenuOpen ? `<div class="aw-mb-share-box" data-aw-mb-sharebox="${escMb(page.name)}">
        ${activeShare ? `<div class="aw-mb-share-armed-bar">
          <span>✓ 本页已启用下轮递送（${activeShare.mode === 'image' ? '快照+文字对照' : '纯文字'}，重复点只覆盖不叠加）</span>
          <button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${escMb(page.name)}">✕ 取消启用</button>
        </div>` : ''}
        <div class="aw-mb-share-btns">
          <button type="button" class="aw-mb-btn-solid" data-aw-mb-sharetext="${escMb(page.name)}">${activeShare && activeShare.mode === 'text' ? '更新文字递送' : '仅传这页文字'}（${shareStats.charCount}字 · 约${shareStats.totalTextModeTokens} Tokens）</button>
          <button type="button" class="aw-mb-action-link aw-mb-action-link--share" data-aw-mb-shareimg="${escMb(page.name)}">${activeShare && activeShare.mode === 'image' ? '重拍快照+文字' : '拍这页快照+文字给AI看'}</button>
          <button type="button" class="aw-mb-action-link" data-aw-mb-shareclose="1">收起</button>
        </div>
        <div class="aw-mb-share-note">动态估算：本页手写共 <b>${shareStats.charCount} 字</b> — <b>纯文字</b>本轮约耗 <b>${shareStats.totalTextModeTokens} Tokens</b>（静默后置，不占输入框）；<b>拍快照+附文字</b>会同时把整页表情拼贴截成 PNG 挂进发图栏（图片约 260~990 Tokens）并附带文字原文（+${shareStats.totalImgCompanionTokens} Tokens，防止贴图/贴纸挡住文字让 AI 看不清）；两者发完本轮均自动卸下。<br><i>（记得在故事里铺垫一下翻开手账递过去哦~）</i></div>
      </div>` : ''}
      <textarea class="aw-mb-paper" data-aw-mb-name="${escMb(page.name)}" placeholder="第一行可写日期与在场同行，慢慢写下这一刻的故事、心事或拾取本轮剧情……">${escMb(page.note)}</textarea>
      ${isLeft
        ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--prev" data-aw-mb-nav="prev" ${canPrev ? '' : 'disabled'}>‹ 上一页</button>`
        : `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--next" data-aw-mb-nav="next" ${canNext ? '' : 'disabled'}>下一页 ›</button>`}
      <span class="aw-mb-pagenum">P.${pageNum}</span>
    </div>`;
  }

  function triggerDownloadFile(filename, content, mimeType) {
    const doc = MB.doc;
    if (!doc || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return false;
    }
    try {
      const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename || '天象日记.txt';
      a.style.display = 'none';
      (doc.body || doc.documentElement).appendChild(a);
      if (typeof a.click === 'function') a.click();
      setTimeout(() => {
        try { if (a.remove) a.remove(); URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
      }, 400);
      return true;
    } catch (e) {
      return false;
    }
  }

  function wrapCanvasLines(ctx, text, maxWidth) {
    const out = [];
    const paras = String(text || '').replace(/\r\n/g, '\n').split('\n');
    for (const para of paras) {
      if (!para) { out.push(''); continue; }
      let line = '';
      for (const ch of Array.from(para)) {
        const next = line + ch;
        if (line && ctx.measureText(next).width > maxWidth) {
          out.push(line);
          line = ch;
        } else {
          line = next;
        }
      }
      if (line) out.push(line);
    }
    return out;
  }

  function loadCanvasStickerImage(doc, src) {
    return new Promise(resolve => {
      const Win = (doc && doc.defaultView) || host;
      const ImgCtor = (Win && Win.Image) || (typeof Image !== 'undefined' ? Image : null);
      if (!src || !ImgCtor) { resolve(null); return; }
      let done = false;
      const finish = val => { if (!done) { done = true; resolve(val || null); } };
      const timer = setTimeout(() => finish(null), 1800);
      try {
        const img = new ImgCtor();
        if (!/^data:/i.test(src)) img.crossOrigin = 'anonymous';
        img.onload = () => { clearTimeout(timer); finish(img); };
        img.onerror = () => { clearTimeout(timer); finish(null); };
        img.src = src;
      } catch (e) {
        clearTimeout(timer);
        finish(null);
      }
    });
  }

  function renderMemoPageSnapshotBlob(doc, page, pageStickers, favMap, optsSnap) {
    if (!doc || typeof doc.createElement !== 'function') return Promise.resolve(null);
    let canvas = null;
    try { canvas = doc.createElement('canvas'); } catch (e) { canvas = null; }
    if (!canvas || typeof canvas.getContext !== 'function') return Promise.resolve(null);
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);

    const W = 760;
    const H = 980;
    canvas.width = W;
    canvas.height = H;

    const fontStack = (optsSnap && optsSnap.customFontStack) || (MB_FONTS[(optsSnap && optsSnap.fontId) || MB.fontId] || MB_FONTS.serif).stack;
    const texSpec = MB_TEXTURES[(optsSnap && optsSnap.textureId) || MB.textureId] || MB_TEXTURES.rough_parchment;
    const rulingId = (optsSnap && optsSnap.rulingId) || MB.rulingId || 'dashed';
    const baseFs = Math.max(11, Math.min(26, Math.round(Number((optsSnap && optsSnap.fontSize) || MB.fontSize) || 14)));
    const canvasFs = Math.round(baseFs * 1.72);
    const pageBg = texSpec.pageBg || '#f5ead1';
    const ink = texSpec.ink || '#2d2013';
    const muted = texSpec.muted || '#70583d';
    const accent = texSpec.accent || '#8f652c';
    const bgSrc = (optsSnap && optsSnap.customBgSrc) || MB.customBgSrc || '';
    const bgMode = (optsSnap && optsSnap.customBgMode) || MB.customBgMode || 'veil';

    return loadCanvasStickerImage(doc, bgSrc).then(bgImg => {
      // 1. Paper backdrop + optional custom background/texture image + stitched journal margin
      ctx.fillStyle = pageBg;
      ctx.fillRect(0, 0, W, H);
      if (bgImg && bgImg.width && bgImg.height) {
        try {
          if (bgMode === 'tile') {
            const tw = Math.min(320, bgImg.width);
            const th = Math.round(tw * (bgImg.height / bgImg.width));
            for (let tx = 0; tx < W; tx += tw) {
              for (let ty = 0; ty < H; ty += th) ctx.drawImage(bgImg, tx, ty, tw, th);
            }
          } else {
            const ratio = Math.max(W / bgImg.width, H / bgImg.height);
            const dw = bgImg.width * ratio;
            const dh = bgImg.height * ratio;
            ctx.drawImage(bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
          }
          ctx.fillStyle = hexToRgba(pageBg, bgMode === 'clear' ? 0.56 : (bgMode === 'tile' ? 0.62 : 0.80));
          ctx.fillRect(0, 0, W, H);
        } catch (e) { /* ignore tainted */ }
      }
      ctx.strokeStyle = texSpec.border || 'rgba(130, 96, 52, 0.38)';
      ctx.lineWidth = 2;
      ctx.strokeRect(16, 16, W - 32, H - 32);

      // 2. Page Header
      ctx.fillStyle = ink;
      ctx.font = `700 28px ${fontStack}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      const titleStr = page.originTitle ? `📖 ${page.originTitle} · ${page.name || ''}` : `天象手札 · ${page.name || ''}`;
      ctx.fillText(titleStr, 44, 38);

      const tierLbl = MB_TIER_LABELS[page.tier] || '天象';
      const tagStr = page.crossSave ? `${tierLbl} · 跨档回忆` : tierLbl;
      ctx.fillStyle = accent;
      ctx.font = `700 18px ${fontStack}`;
      ctx.textAlign = 'right';
      ctx.fillText(tagStr, W - 44, 44);

      // Sub-stamp row + header divider
      const stampText = [page.firstAt || '旅途拾遗', page.region].filter(Boolean).join(' · ');
      ctx.fillStyle = muted;
      ctx.font = `18px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.fillText(`★ ${stampText}`, 44, 82);

      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(44, 118);
      ctx.lineTo(W - 44, 118);
      ctx.stroke();
      ctx.restore();

      // 3. Ruling lines (blank / dashed / solid / grid / dots) + wrapped diary text
      const startY = 142;
      const lineH = Math.max(36, Math.round(canvasFs * 1.85));
      const maxLines = Math.floor((H - 80 - startY) / lineH);
      if (rulingId !== 'blank') {
        ctx.save();
        ctx.strokeStyle = muted;
        ctx.fillStyle = muted;
        ctx.lineWidth = 1;
        if (rulingId === 'grid') {
          const step = Math.max(28, Math.round(lineH * 0.85));
          ctx.globalAlpha = 0.18;
          for (let gx = 44; gx <= W - 44; gx += step) {
            ctx.beginPath(); ctx.moveTo(gx, startY); ctx.lineTo(gx, H - 64); ctx.stroke();
          }
          for (let gy = startY; gy <= H - 64; gy += step) {
            ctx.beginPath(); ctx.moveTo(44, gy); ctx.lineTo(W - 44, gy); ctx.stroke();
          }
        } else if (rulingId === 'dots') {
          const step = Math.max(24, Math.round(lineH * 0.72));
          ctx.globalAlpha = 0.34;
          for (let gx = 48; gx <= W - 44; gx += step) {
            for (let gy = startY + 14; gy <= H - 64; gy += step) {
              ctx.fillRect(gx, gy, 2, 2);
            }
          }
        } else {
          if (rulingId === 'dashed') ctx.setLineDash([6, 6]);
          ctx.globalAlpha = rulingId === 'solid' ? 0.26 : 0.34;
          for (let i = 0; i < maxLines; i++) {
            const ly = startY + (i + 1) * lineH - 6;
            ctx.beginPath();
            ctx.moveTo(44, ly);
            ctx.lineTo(W - 44, ly);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      ctx.fillStyle = ink;
      ctx.font = `${canvasFs}px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      const noteBody = String(page.note || '').trim() || '（本页尚留白，唯将这页手账递于眼前。）';
      const lines = wrapCanvasLines(ctx, noteBody, W - 92);
      for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
        ctx.fillText(lines[i], 46, startY + (i + 1) * lineH - Math.round(lineH * 0.28));
      }

      // 4. Footer
      ctx.fillStyle = muted;
      ctx.font = `16px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.fillText(`阿斯塔利亚 · 旅途手账快照 · P.${(optsSnap && optsSnap.pageNum) || 1}`, 44, H - 36);

      // 5. Render Stickers / Memes on this page in zIndex layer order
      const list = (pageStickers || []).filter(s => s && s.target === page.name)
        .slice()
        .sort((a, b) => (Number(a.zIndex) || 10) - (Number(b.zIndex) || 10));
      return Promise.all(list.map(s => {
        if (s.kind !== 'image') return Promise.resolve(null);
        const src = s.src || (s.favId && favMap && favMap[s.favId]) || '';
        return loadCanvasStickerImage(doc, src);
      })).then(imgs => {
        const scale = W / 440;
        list.forEach((s, idx) => {
          ctx.save();
          ctx.translate(((Number(s.xPct) || 50) / 100) * W, ((Number(s.yPct) || 50) / 100) * H);
          ctx.rotate(((Number(s.rot) || 0) * Math.PI) / 180);
          if (s.kind === 'image') {
            const img = imgs[idx];
            if (img) {
              const dw = Math.max(32, Math.round((Number(s.size) || 88) * scale));
              const dh = (isFinite(Number(s.boxH)) && Number(s.boxH) > 0)
                ? Math.round(Number(s.boxH) * scale)
                : (img.width ? Math.round(dw * ((img.height || dw) / img.width)) : dw);
              try { ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh); } catch (e) { /* ignore tainted */ }
            }
          } else if (s.kind === 'text') {
            const fsz = Math.max(14, Math.round((Number(s.size) || 20) * scale));
            ctx.font = `600 ${fsz}px ${fontStack}`;
            ctx.fillStyle = s.color || ink;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const wrapW = (isFinite(Number(s.boxW)) && Number(s.boxW) > 0 ? Number(s.boxW) : 360) * scale;
            const tLines = wrapCanvasLines(ctx, String(s.emoji || ''), wrapW);
            const tLh = Math.round(fsz * 1.28);
            const offsetTop = -((tLines.length - 1) * tLh) / 2;
            tLines.forEach((tl, ti) => ctx.fillText(tl, 0, offsetTop + ti * tLh));
          } else {
            const emSz = Math.max(20, Math.round((Number(s.size) || 46) * scale));
            ctx.font = `${emSz}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(s.emoji || ''), 0, 0);
          }
          ctx.restore();
        });

        return new Promise(resolve => {
          try {
            if (typeof canvas.toBlob === 'function') {
              canvas.toBlob(b => resolve(b || null), 'image/png');
            } else {
              resolve(null);
            }
          } catch (e) {
            resolve(null);
          }
        });
      });
    });
  }

  function attachImageBlobToSillyTavern(doc, blob, filename) {
    if (!doc || !blob) return { attachedVia: '', previewUrl: '' };
    const Win = doc.defaultView || host;
    let previewUrl = '';
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(blob);
      }
    } catch (e) { /* ignore */ }

    let attachedVia = '';
    try {
      const FileCtor = (Win && Win.File) || (typeof File !== 'undefined' ? File : null);
      const DtCtor = (Win && Win.DataTransfer) || (typeof DataTransfer !== 'undefined' ? DataTransfer : null);
      if (FileCtor && DtCtor) {
        const file = new FileCtor([blob], filename || 'astaria-memo-page.png', { type: 'image/png' });
        const dt = new DtCtor();
        dt.items.add(file);

        const fileInp = doc.querySelector && doc.querySelector('#file_form_input');
        if (fileInp) {
          try {
            fileInp.files = dt.files;
            const EvCtor = (Win && Win.Event) || (typeof Event !== 'undefined' ? Event : null);
            if (EvCtor && typeof fileInp.dispatchEvent === 'function') {
              fileInp.dispatchEvent(new EvCtor('change', { bubbles: true }));
              attachedVia = 'file_input';
            }
          } catch (e) { /* fallback next */ }
        }

        if (!attachedVia) {
          const sendTa = doc.querySelector && doc.querySelector('#send_textarea');
          const ClipCtor = (Win && Win.ClipboardEvent) || (typeof ClipboardEvent !== 'undefined' ? ClipboardEvent : null);
          if (sendTa && ClipCtor && typeof sendTa.dispatchEvent === 'function') {
            try {
              const pasteEv = new ClipCtor('paste', { bubbles: true, cancelable: true, clipboardData: dt });
              sendTa.dispatchEvent(pasteEv);
              attachedVia = 'textarea_paste';
            } catch (e) { /* ignore */ }
          }
        }
      }
    } catch (e) { /* ignore */ }

    try {
      const nav = (Win && Win.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
      const ClipItemCtor = (Win && Win.ClipboardItem) || (typeof ClipboardItem !== 'undefined' ? ClipboardItem : null);
      if (nav && nav.clipboard && typeof nav.clipboard.write === 'function' && ClipItemCtor) {
        nav.clipboard.write([new ClipItemCtor({ 'image/png': blob })]).catch(() => {});
      }
    } catch (e) { /* ignore */ }

    return { attachedVia, previewUrl };
  }

  function resolveTargetKey(leftPage, rightPage, dropTargetKey) {
    if (dropTargetKey) return dropTargetKey;
    if (MB.stickerTargetPref === 'desk') return 'desk';
    if (MB.stickerTargetPref === 'left') {
      return leftPage ? (leftPage.kind === 'index' ? '__index__' : leftPage.name) : 'desk';
    }
    if (MB.stickerTargetPref === 'right') {
      return rightPage ? rightPage.name : '__blank_right__';
    }
    if (rightPage && rightPage.name) return rightPage.name;
    if (leftPage && leftPage.name) return leftPage.name;
    return '__index__';
  }

  function buildStickerObject(rawInput, optsStk) {
    const o = optsStk || {};
    const targetKey = o.target || '__index__';
    const xPct = isFinite(Number(o.xPct)) ? Number(o.xPct) : 76;
    const yPct = isFinite(Number(o.yPct)) ? Number(o.yPct) : 22;
    const rot = isFinite(Number(o.rot)) ? Number(o.rot) : 0;
    const id = `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    if (o.favId || o.src || /^(?:data:image\/|https?:\/\/)/i.test(String(rawInput || '').trim())) {
      const srcVal = String(o.src || (o.favId ? '' : rawInput) || '').trim();
      return {
        id,
        kind: 'image',
        emoji: '🖼️',
        src: srcVal,
        favId: String(o.favId || ''),
        label: String(o.label || '表情包'),
        color: '',
        target: targetKey,
        xPct,
        yPct,
        size: isFinite(Number(o.size)) ? Number(o.size) : 88,
        rot
      };
    }
    const cleanTxt = String(rawInput || '').trim();
    const isText = Array.from(cleanTxt).length > 3 || /[a-zA-Z0-9\u4e00-\u9fa5]/.test(cleanTxt);
    return {
      id,
      kind: isText ? 'text' : 'emoji',
      emoji: cleanTxt,
      src: '',
      label: String(o.label || ''),
      color: isText ? (o.color || MB.customTextColor || '#2d2013') : '',
      target: targetKey,
      xPct,
      yPct,
      size: isFinite(Number(o.size)) ? Number(o.size) : (isText ? 18 : 28),
      rot
    };
  }

  function setPanelDragGhost(modal, active) {
    const doc = MB.doc;
    const win = (doc && doc.defaultView) || host;
    const fp = modal && modal.querySelector ? modal.querySelector('[data-aw-mb-panel]') : null;
    if (MB._clearGhostCleanup) {
      try { MB._clearGhostCleanup(); } catch (e) { /* ignore */ }
      MB._clearGhostCleanup = null;
    }
    if (!fp || !fp.classList) return;
    if (!active) {
      fp.classList.remove('aw-mb-float-panel--ghost');
      return;
    }
    fp.classList.add('aw-mb-float-panel--ghost');
    const clearNow = () => setPanelDragGhost(modal, false);
    const evs = ['dragend', 'drop', 'mouseup', 'touchend', 'touchcancel', 'pointerup', 'pointercancel'];
    if (doc && typeof doc.addEventListener === 'function') {
      evs.forEach(t => doc.addEventListener(t, clearNow, true));
    }
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('blur', clearNow);
    }
    MB._clearGhostCleanup = () => {
      if (doc && typeof doc.removeEventListener === 'function') {
        evs.forEach(t => doc.removeEventListener(t, clearNow, true));
      }
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('blur', clearNow);
      }
    };
  }

  function pickPanelSafeSpawnCoords(modal, targetKey, stickersList) {
    const sameList = (stickersList || []).filter(s => s && s.target === targetKey);
    const n = sameList.length;
    let minSafeY = MB.panelOpen ? 62 : 24;
    if (MB.panelOpen && modal && modal.querySelector) {
      try {
        const panelEl = modal.querySelector('[data-aw-mb-panel]');
        const dropEl = modal.querySelector(`[data-aw-mb-drop="${targetKey}"]`);
        const pRect = panelEl && typeof panelEl.getBoundingClientRect === 'function' ? panelEl.getBoundingClientRect() : null;
        const hRect = dropEl && typeof dropEl.getBoundingClientRect === 'function' ? dropEl.getBoundingClientRect() : null;
        if (pRect && hRect && hRect.height > 40 && pRect.bottom > hRect.top) {
          const pct = Math.ceil(((pRect.bottom - hRect.top) / hRect.height) * 100) + 8;
          minSafeY = Math.max(58, Math.min(84, pct));
        }
      } catch (e) { /* ignore */ }
    }
    return {
      xPct: Math.max(16, Math.min(84, 74 - (n % 4) * 16)),
      yPct: Math.min(86, minSafeY + Math.floor(n / 4) * 13)
    };
  }

  function wireStickerInteractions(modal, doc) {
    const getPoint = ev => (ev && ev.touches && ev.touches[0]) || ev || {};
    const findStEl = stId => modal.querySelector(`[data-aw-mb-stkid="${stId}"]`);
    const findCtrlEl = stId => modal.querySelector(`[data-aw-mb-ctrlfor="${stId}"]`);

    // 1. Free 360° Rotation Handle (supports upside-down -180°..180°; syncs real sticker + floating control frame)
    modal.querySelectorAll('[data-aw-mb-stkrot]').forEach(knob => {
      const startRot = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.preventDefault) ev.preventDefault();
        const stId = knob.getAttribute('data-aw-mb-stkrot');
        const ctrlEl = findCtrlEl(stId) || knob.parentElement;
        const stEl = findStEl(stId) || ctrlEl;
        if (!stId || !stEl) return;
        const rect = typeof stEl.getBoundingClientRect === 'function' ? stEl.getBoundingClientRect() : null;
        const cx = rect ? rect.left + rect.width / 2 : 0;
        const cy = rect ? rect.top + rect.height / 2 : 0;
        const curMemo = loadMemoBook(host);
        const found = (curMemo.stickers || []).find(x => x.id === stId);
        let latestRot = found ? (found.rot || 0) : 0;

        const onMove = mv => {
          const pt = getPoint(mv);
          if (!isFinite(pt.clientX) || !isFinite(pt.clientY)) return;
          const deg = Math.round((Math.atan2(pt.clientY - cy, pt.clientX - cx) * 180) / Math.PI + 90);
          const norm = ((deg + 540) % 360) - 180;
          latestRot = norm;
          const tf = `translate(-50%,-50%) rotate(${latestRot}deg)`;
          stEl.style.transform = tf;
          if (ctrlEl && ctrlEl !== stEl) ctrlEl.style.transform = tf;
        };
        const onUp = () => {
          if (typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onUp);
          }
          if (found) upsertMemoSticker(host, Object.assign({}, found, { rot: latestRot }));
          renderBook();
        };
        if (typeof doc.addEventListener === 'function') {
          doc.addEventListener('mousemove', onMove);
          doc.addEventListener('mouseup', onUp);
          doc.addEventListener('touchmove', onMove);
          doc.addEventListener('touchend', onUp);
        }
      };
      knob.onmousedown = startRot;
      knob.ontouchstart = startRot;
    });

    // 2. Unified Single Corner Resize Handle (↘): stretches width (dx), height (dy), or diagonal scale together
    modal.querySelectorAll('[data-aw-mb-stksize]').forEach(grip => {
      const startResize = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.preventDefault) ev.preventDefault();
        const stId = grip.getAttribute('data-aw-mb-stksize');
        const ctrlEl = findCtrlEl(stId) || grip.parentElement;
        const stEl = findStEl(stId) || ctrlEl;
        if (!stId || !stEl) return;
        const curMemo = loadMemoBook(host);
        const found = (curMemo.stickers || []).find(x => x.id === stId);
        if (!found) return;
        const pt0 = getPoint(ev);
        const sx = Number(pt0.clientX) || 0;
        const sy = Number(pt0.clientY) || 0;
        const rect = typeof stEl.getBoundingClientRect === 'function' ? stEl.getBoundingClientRect() : null;
        const isImg = found.kind === 'image';
        const isTxt = found.kind === 'text';
        const baseSz = found.size || (isImg ? 88 : 28);
        const baseW = isImg ? (found.size || 88) : (found.boxW > 0 ? found.boxW : Math.round((rect && rect.width) || 180));
        const baseH = found.boxH > 0 ? found.boxH : Math.round((rect && rect.height) || (isImg ? 88 : 54));
        let latestSz = baseSz;
        let latestW = baseW;
        let latestH = baseH;

        const onMove = mv => {
          const pt = getPoint(mv);
          const dx = (Number(pt.clientX) || sx) - sx;
          const dy = (Number(pt.clientY) || sy) - sy;
          if (isImg) {
            latestW = Math.max(24, Math.min(520, Math.round(baseW + dx * 1.8)));
            latestH = Math.max(24, Math.min(520, Math.round(baseH + dy * 1.8)));
            stEl.style.width = `${latestW}px`;
            stEl.style.height = `${latestH}px`;
            if (ctrlEl && ctrlEl !== stEl) {
              ctrlEl.style.width = `${latestW}px`;
              ctrlEl.style.height = `${latestH}px`;
            }
          } else if (isTxt) {
            latestW = Math.max(48, Math.min(560, Math.round(baseW + dx * 1.8)));
            latestH = Math.max(20, Math.min(420, Math.round(baseH + dy * 1.8)));
            stEl.style.width = `${latestW}px`;
            stEl.style.minHeight = `${latestH}px`;
            if (ctrlEl && ctrlEl !== stEl) {
              ctrlEl.style.width = `${latestW}px`;
              ctrlEl.style.minHeight = `${latestH}px`;
            }
          } else {
            latestSz = Math.max(8, Math.min(160, Math.round(baseSz + (dx + dy) * 0.42)));
            stEl.style.fontSize = `${latestSz}px`;
            if (ctrlEl && ctrlEl !== stEl) ctrlEl.style.fontSize = `${latestSz}px`;
          }
        };
        const onUp = () => {
          if (typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onUp);
          }
          const patch = isImg
            ? { size: latestW, boxH: latestH }
            : (isTxt ? { boxW: latestW, boxH: latestH } : { size: latestSz });
          upsertMemoSticker(host, Object.assign({}, found, patch));
          renderBook();
        };
        if (typeof doc.addEventListener === 'function') {
          doc.addEventListener('mousemove', onMove);
          doc.addEventListener('mouseup', onUp);
          doc.addEventListener('touchmove', onMove);
          doc.addEventListener('touchend', onUp);
        }
      };
      grip.onmousedown = startResize;
      grip.ontouchstart = startResize;
    });

    // 2d. Direct Mini-Toolbar actions for selected sticker (Instant Recolor + A-/A+/Input + Reset)
    modal.querySelectorAll('[data-aw-mb-stkrecolor]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const spec = String(btn.getAttribute('data-aw-mb-stkrecolor') || '');
        const sep = spec.indexOf(':');
        if (sep < 0) return;
        const stId = spec.slice(0, sep);
        const col = spec.slice(sep + 1);
        const found = (loadMemoBook(host).stickers || []).find(x => x.id === stId);
        if (found) {
          upsertMemoSticker(host, Object.assign({}, found, { color: col }));
          MB.customTextColor = col;
          renderBook();
        }
      };
    });
    modal.querySelectorAll('[data-aw-mb-stkcolpick]').forEach(inp => {
      inp.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
      inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stId = inp.getAttribute('data-aw-mb-stkcolpick');
        const col = inp.value || '';
        const found = (loadMemoBook(host).stickers || []).find(x => x.id === stId);
        if (found && col) {
          upsertMemoSticker(host, Object.assign({}, found, { color: col }));
          renderBook();
        }
      };
    });
    modal.querySelectorAll('[data-aw-mb-stkfs]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const spec = String(btn.getAttribute('data-aw-mb-stkfs') || '');
        const sep = spec.lastIndexOf(':');
        if (sep < 0) return;
        const stId = spec.slice(0, sep);
        const delta = Number(spec.slice(sep + 1)) || 0;
        const found = (loadMemoBook(host).stickers || []).find(x => x.id === stId);
        if (found && delta) {
          const minSz = found.kind === 'image' ? 24 : 8;
          const maxSz = found.kind === 'image' ? 520 : 160;
          const nextSz = Math.max(minSz, Math.min(maxSz, Math.round((found.size || 20) + delta)));
          upsertMemoSticker(host, Object.assign({}, found, { size: nextSz }));
          renderBook();
        }
      };
    });
    modal.querySelectorAll('[data-aw-mb-stkfsinp]').forEach(inp => {
      inp.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
      inp.onmousedown = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
      const applyTypedSize = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stId = inp.getAttribute('data-aw-mb-stkfsinp');
        const raw = Number(inp.value);
        const found = (loadMemoBook(host).stickers || []).find(x => x.id === stId);
        if (found && isFinite(raw) && raw > 0) {
          const minSz = found.kind === 'image' ? 24 : 8;
          const maxSz = found.kind === 'image' ? 520 : 160;
          const nextSz = Math.max(minSz, Math.min(maxSz, Math.round(raw)));
          upsertMemoSticker(host, Object.assign({}, found, { size: nextSz }));
          renderBook();
        }
      };
      inp.onchange = applyTypedSize;
      inp.onkeydown = ev => {
        if (ev && ev.key === 'Enter') {
          if (ev.preventDefault) ev.preventDefault();
          applyTypedSize(ev);
        }
      };
    });
    modal.querySelectorAll('[data-aw-mb-stkreset]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stId = btn.getAttribute('data-aw-mb-stkreset');
        const found = (loadMemoBook(host).stickers || []).find(x => x.id === stId);
        if (found) {
          upsertMemoSticker(host, Object.assign({}, found, { boxW: 0, boxH: 0 }));
          renderBook();
        }
      };
    });

    // 2e. Sticker z-index Layer Ordering (top / up / down / bottom) — always crosses nearest sibling layer!
    modal.querySelectorAll('[data-aw-mb-stklayerbtn]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const spec = String(btn.getAttribute('data-aw-mb-stklayerbtn') || '');
        const sep = spec.lastIndexOf(':');
        if (sep < 0) return;
        const stId = spec.slice(0, sep);
        const dir = spec.slice(sep + 1);
        const allStks = loadMemoBook(host).stickers || [];
        const found = allStks.find(x => x.id === stId);
        if (!found) return;
        const others = allStks.filter(x => x && x.target === found.target && x.id !== found.id);
        const zVals = others.map(x => Number(x.zIndex) || 10);
        const curZ = Number(found.zIndex) || 10;
        let nextZ = curZ;
        if (dir === 'top') {
          const maxZ = zVals.length ? Math.max(...zVals) : curZ;
          nextZ = Math.min(999, Math.max(curZ + 1, maxZ + 1));
        } else if (dir === 'bottom') {
          const minZ = zVals.length ? Math.min(...zVals) : curZ;
          nextZ = Math.max(1, Math.min(curZ - 1, minZ - 1));
          if (nextZ === 1 && minZ <= 1) {
            others.filter(o => (Number(o.zIndex) || 10) <= 1).forEach(o => {
              upsertMemoSticker(host, Object.assign({}, o, { zIndex: 2 }));
            });
          }
        } else if (dir === 'up') {
          const higher = zVals.filter(z => z > curZ).sort((a, b) => a - b);
          const equal = zVals.some(z => z === curZ);
          nextZ = equal ? curZ + 1 : (higher.length ? Math.min(999, higher[0] + 1) : curZ + 1);
        } else if (dir === 'down') {
          const lower = zVals.filter(z => z < curZ).sort((a, b) => b - a);
          const equal = zVals.some(z => z === curZ);
          if (equal) {
            if (curZ <= 1) {
              others.filter(o => (Number(o.zIndex) || 10) <= 1).forEach(o => {
                upsertMemoSticker(host, Object.assign({}, o, { zIndex: 2 }));
              });
              nextZ = 1;
            } else {
              nextZ = curZ - 1;
            }
          } else if (lower.length) {
            nextZ = Math.max(1, lower[0] - 1);
          } else {
            nextZ = Math.max(1, curZ - 1);
          }
        }
        upsertMemoSticker(host, Object.assign({}, found, { zIndex: nextZ }));
        renderBook();
      };
    });

    // 3. Single Remove X button
    modal.querySelectorAll('[data-aw-mb-stkdel]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stId = btn.getAttribute('data-aw-mb-stkdel');
        if (stId) {
          removeMemoSticker(host, stId);
          if (MB.selectedStickerId === stId) MB.selectedStickerId = '';
          renderBook();
        }
      };
    });

    // 4. Body drag repositioning (delta-based so edges NEVER teleport/snap back) & click selection
    modal.querySelectorAll('[data-aw-mb-stkid]').forEach(stEl => {
      const startDrag = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.target && ((ev.target.closest && ev.target.closest('[data-aw-mb-stkbar]')) || (ev.target.getAttribute && (ev.target.getAttribute('data-aw-mb-stkrot') || ev.target.getAttribute('data-aw-mb-stksize') || ev.target.getAttribute('data-aw-mb-stkdel'))))) return;
        const stId = stEl.getAttribute('data-aw-mb-stkid');
        if (!stId) return;
        const ctrlEl = findCtrlEl(stId);
        const layer = stEl.parentElement;
        const hostBox = layer && layer.parentElement;
        const rect = hostBox && typeof hostBox.getBoundingClientRect === 'function' ? hostBox.getBoundingClientRect() : null;
        if (!rect || !rect.width || !rect.height) {
          MB.selectedStickerId = MB.selectedStickerId === stId ? '' : stId;
          renderBook();
          return;
        }
        const foundNow = (loadMemoBook(host).stickers || []).find(x => x.id === stId);
        const origX = foundNow && isFinite(Number(foundNow.xPct)) ? Number(foundNow.xPct) : (parseFloat(stEl.style.left) || 50);
        const origY = foundNow && isFinite(Number(foundNow.yPct)) ? Number(foundNow.yPct) : (parseFloat(stEl.style.top) || 50);
        const pt0 = getPoint(ev);
        const startX = Number(pt0.clientX) || 0;
        const startY = Number(pt0.clientY) || 0;
        let moved = false;
        let latestX = origX;
        let latestY = origY;

        const onMove = mv => {
          const pt = getPoint(mv);
          const dx = (Number(pt.clientX) || startX) - startX;
          const dy = (Number(pt.clientY) || startY) - startY;
          if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
          if (mv && mv.preventDefault) mv.preventDefault();
          if (!moved && MB.panelOpen) {
            setPanelDragGhost(modal, true);
          }
          moved = true;
          latestX = Math.max(2, Math.min(96, origX + (dx / rect.width) * 100));
          latestY = Math.max(2, Math.min(96, origY + (dy / rect.height) * 100));
          stEl.style.left = `${latestX.toFixed(1)}%`;
          stEl.style.top = `${latestY.toFixed(1)}%`;
          if (ctrlEl) {
            ctrlEl.style.left = `${latestX.toFixed(1)}%`;
            ctrlEl.style.top = `${latestY.toFixed(1)}%`;
          }
        };
        const onUp = () => {
          setPanelDragGhost(modal, false);
          if (typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onUp);
            doc.removeEventListener('touchcancel', onUp);
            doc.removeEventListener('pointercancel', onUp);
          }
          if (moved) {
            MB._dragGuardUntil = Date.now() + 180;
            const curMemo = loadMemoBook(host);
            const found = (curMemo.stickers || []).find(x => x.id === stId);
            if (found) {
              upsertMemoSticker(host, Object.assign({}, found, { xPct: Number(latestX.toFixed(1)), yPct: Number(latestY.toFixed(1)) }));
            }
            MB.selectedStickerId = stId;
          } else {
            MB.selectedStickerId = MB.selectedStickerId === stId ? '' : stId;
          }
          renderBook();
        };
        if (typeof doc.addEventListener === 'function') {
          doc.addEventListener('mousemove', onMove);
          doc.addEventListener('mouseup', onUp);
          doc.addEventListener('touchmove', onMove, { passive: false });
          doc.addEventListener('touchend', onUp);
          doc.addEventListener('touchcancel', onUp);
          doc.addEventListener('pointercancel', onUp);
        }
      };
      stEl.onmousedown = startDrag;
      stEl.ontouchstart = startDrag;
    });

    // 5. Opaque Custom Pointer Drag-and-Drop from sticker / favorite meme drawer (eliminates Chromium native translucent washout!)
    const removeDragProxy = () => {
      if (!doc || typeof doc.getElementById !== 'function') return;
      const old = doc.getElementById('__aw_mb_drag_proxy__');
      if (old && typeof old.remove === 'function') old.remove();
    };
    const resolveDropTargetAtPoint = (cx, cy) => {
      const zones = Array.from(modal.querySelectorAll('[data-aw-mb-drop]') || []);
      let best = null;
      zones.forEach(z => {
        const zk = z.getAttribute('data-aw-mb-drop') || 'desk';
        const r = typeof z.getBoundingClientRect === 'function' ? z.getBoundingClientRect() : null;
        if (!r || !r.width || !r.height) return;
        if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
          // Prefer inner book pages over outer desk cover
          if (!best || (best.key === 'desk' && zk !== 'desk')) {
            best = { key: zk, rect: r };
          }
        }
      });
      return best;
    };
    const wireDrawerPointerDrag = (btn, kind) => {
      const startDrawerDrag = ev => {
        if (ev && ev.button != null && ev.button !== 0) return;
        if (ev && ev.target && ev.target.getAttribute && ev.target.getAttribute('data-aw-mb-delfav')) return;
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const pt0 = getPoint(ev);
        const startX = Number(pt0.clientX) || 0;
        const startY = Number(pt0.clientY) || 0;
        let moved = false;
        let proxy = null;
        let lastX = startX;
        let lastY = startY;

        const onMove = mv => {
          const pt = getPoint(mv);
          lastX = Number(pt.clientX) || lastX;
          lastY = Number(pt.clientY) || lastY;
          if (!moved && Math.abs(lastX - startX) + Math.abs(lastY - startY) < 5) return;
          if (mv && mv.preventDefault) mv.preventDefault();
          if (!moved) {
            moved = true;
            setPanelDragGhost(modal, true);
            removeDragProxy();
            proxy = doc.createElement('div');
            proxy.id = '__aw_mb_drag_proxy__';
            if (kind === 'fav') {
              const favId = btn.getAttribute('data-aw-mb-usefav') || '';
              const fv = loadFavoriteMemes(host).find(x => x.id === favId);
              if (fv && fv.src) {
                const im = doc.createElement('img');
                im.src = fv.src;
                im.alt = fv.label || '';
                im.style.cssText = 'display:block;width:68px;height:68px;object-fit:contain;opacity:1;filter:none;mix-blend-mode:normal;background:transparent;';
                proxy.appendChild(im);
              }
            } else {
              const spec = String(btn.getAttribute('data-aw-mb-addstk') || '');
              const emoji = spec.includes(':') ? spec.slice(0, spec.indexOf(':')) : spec;
              proxy.textContent = emoji;
              proxy.style.fontSize = '30px';
              proxy.style.lineHeight = '1';
            }
            (doc.body || modal).appendChild(proxy);
          }
          if (proxy) {
            proxy.style.left = `${Math.round(lastX)}px`;
            proxy.style.top = `${Math.round(lastY)}px`;
          }
        };
        const onUp = upEv => {
          const ptEnd = getPoint(upEv);
          const endX = isFinite(Number(ptEnd.clientX)) ? Number(ptEnd.clientX) : lastX;
          const endY = isFinite(Number(ptEnd.clientY)) ? Number(ptEnd.clientY) : lastY;
          removeDragProxy();
          setPanelDragGhost(modal, false);
          if (typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onUp);
            doc.removeEventListener('touchcancel', onUp);
            doc.removeEventListener('pointercancel', onUp);
          }
          if (!moved) return;
          MB._dragGuardUntil = Date.now() + 260;
          const hit = resolveDropTargetAtPoint(endX, endY);
          if (!hit) return;
          const xPct = Math.max(5, Math.min(92, Number((((endX - hit.rect.left) / hit.rect.width) * 100).toFixed(1))));
          const yPct = Math.max(5, Math.min(92, Number((((endY - hit.rect.top) / hit.rect.height) * 100).toFixed(1))));
          let st = null;
          if (kind === 'fav') {
            const favId = btn.getAttribute('data-aw-mb-usefav') || '';
            const fv = loadFavoriteMemes(host).find(x => x.id === favId);
            if (fv) st = buildStickerObject('', { favId: fv.id, label: fv.label, target: hit.key, xPct, yPct });
          } else {
            const spec = String(btn.getAttribute('data-aw-mb-addstk') || '');
            const sep = spec.indexOf(':');
            const emoji = sep >= 0 ? spec.slice(0, sep) : spec;
            const label = sep >= 0 ? spec.slice(sep + 1) : '';
            st = buildStickerObject(emoji, { label, target: hit.key, xPct, yPct });
          }
          if (st) {
            upsertMemoSticker(host, st);
            MB.selectedStickerId = st.id;
            renderBook();
          }
        };
        if (typeof doc.addEventListener === 'function') {
          doc.addEventListener('mousemove', onMove);
          doc.addEventListener('mouseup', onUp);
          doc.addEventListener('touchmove', onMove, { passive: false });
          doc.addEventListener('touchend', onUp);
          doc.addEventListener('touchcancel', onUp);
          doc.addEventListener('pointercancel', onUp);
        }
      };
      btn.onmousedown = startDrawerDrag;
      btn.ontouchstart = startDrawerDrag;
    };

    modal.querySelectorAll('[data-aw-mb-addstk]').forEach(btn => {
      wireDrawerPointerDrag(btn, 'stk');
      btn.ondragstart = ev => {
        setPanelDragGhost(modal, true);
        if (ev && ev.dataTransfer) {
          ev.dataTransfer.setData('text/plain', 'stk:' + (btn.getAttribute('data-aw-mb-addstk') || ''));
        }
      };
      btn.ondragend = () => setPanelDragGhost(modal, false);
    });
    modal.querySelectorAll('[data-aw-mb-usefav]').forEach(btn => {
      wireDrawerPointerDrag(btn, 'fav');
      btn.ondragstart = ev => {
        setPanelDragGhost(modal, true);
        if (ev && ev.dataTransfer) {
          ev.dataTransfer.setData('text/plain', 'fav:' + (btn.getAttribute('data-aw-mb-usefav') || ''));
        }
      };
      btn.ondragend = () => setPanelDragGhost(modal, false);
    });
    modal.querySelectorAll('[data-aw-mb-drop]').forEach(zone => {
      zone.ondragover = ev => {
        if (ev && ev.preventDefault) ev.preventDefault();
      };
      zone.ondrop = ev => {
        setPanelDragGhost(modal, false);
        if (!ev || !ev.dataTransfer) return;
        const payload = String(ev.dataTransfer.getData('text/plain') || '');
        if (!payload) return;
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        const targetKey = zone.getAttribute('data-aw-mb-drop') || 'desk';
        const rect = typeof zone.getBoundingClientRect === 'function' ? zone.getBoundingClientRect() : null;
        let xPct = 78;
        let yPct = 22;
        if (rect && rect.width && rect.height && isFinite(ev.clientX) && isFinite(ev.clientY)) {
          xPct = Math.max(5, Math.min(92, Number((((ev.clientX - rect.left) / rect.width) * 100).toFixed(1))));
          yPct = Math.max(5, Math.min(92, Number((((ev.clientY - rect.top) / rect.height) * 100).toFixed(1))));
        }
        let st = null;
        if (payload.startsWith('fav:')) {
          const favId = payload.slice(4);
          const fv = loadFavoriteMemes(host).find(x => x.id === favId);
          if (fv) st = buildStickerObject('', { favId: fv.id, label: fv.label, target: targetKey, xPct, yPct });
        } else {
          const raw = payload.startsWith('stk:') ? payload.slice(4) : payload;
          const sep = raw.indexOf(':');
          const emoji = sep >= 0 ? raw.slice(0, sep) : raw;
          const label = sep >= 0 ? raw.slice(sep + 1) : '';
          st = buildStickerObject(emoji, { label, target: targetKey, xPct, yPct });
        }
        if (st) {
          upsertMemoSticker(host, st);
          MB.selectedStickerId = st.id;
          renderBook();
        }
      };
    });
  }

  function renderBook() {
    const doc = MB.doc;
    if (!doc) return;
    if (!isEnabled() || !MB.open) {
      setPanelDragGhost(MB.bookModal, false);
      if (MB.bookModal) MB.bookModal.style.display = 'none';
      return;
    }
    loadBookPrefs(doc);
    ensureMemoBookStyles(doc);
    let modal = MB.bookModal && MB.bookModal.isConnected ? MB.bookModal : doc.getElementById('__aw_memo_book__');
    if (modal) setPanelDragGhost(modal, false);
    if (!modal) {
      modal = doc.createElement('div');
      modal.id = '__aw_memo_book__';
      modal.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(modal);
      modal.onclick = ev => {
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return;
        const t = ev && ev.target;
        const isOutside = !t || t === modal || (t.getAttribute && t.getAttribute('data-aw-mb-desk') === '1');
        if (isOutside) closeBook();
      };
    }
    MB.bookModal = modal;
    syncThemeTo(modal, doc);
    if (typeof opts.getBookSize === 'function' && modal.style && typeof modal.style.setProperty === 'function') {
      const sz = opts.getBookSize() || {};
      if (sz.widthPct > 0) modal.style.setProperty('--aw-mb-desk-w', `${Math.max(55, Math.min(98, Number(sz.widthPct)))}vw`);
      else if (typeof modal.style.removeProperty === 'function') modal.style.removeProperty('--aw-mb-desk-w');
      if (sz.heightPct > 0) modal.style.setProperty('--aw-mb-desk-h', `${Math.max(40, Math.min(94, Number(sz.heightPct)))}vh`);
      else if (typeof modal.style.removeProperty === 'function') modal.style.removeProperty('--aw-mb-desk-h');
    }

    const data = getBookPages();
    const flatPages = [
      { kind: 'index', memo: data.memo, indexEntries: data.indexEntries, totalCollected: data.totalCollected, totalAnnotated: data.totalAnnotated },
      ...data.allPages
    ];
    const maxSpread = Math.max(0, Math.ceil(flatPages.length / 2) - 1);
    if (MB.spreadIdx > maxSpread) MB.spreadIdx = maxSpread;
    if (MB.spreadIdx < 0) MB.spreadIdx = 0;

    const leftIdx = MB.spreadIdx * 2;
    const rightIdx = leftIdx + 1;
    const leftPage = flatPages[leftIdx] || null;
    const rightPage = flatPages[rightIdx] || null;
    const scopeCtx = getStyleScopeContext(leftPage, rightPage, doc);
    applyBookTypographyAndPaper(modal, doc, scopeCtx.style, [
      getGlobalStyleObj(),
      resolvePageStyle(scopeCtx.leftKey),
      resolvePageStyle(scopeCtx.rightKey)
    ]);

    const snap = typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null;
    const curReg = snap && snap.currentRegion;
    const curPhenom = (curReg && curReg.special && curReg.special.name)
      || (snap && snap.localSurprise && snap.localSurprise.name)
      || (curReg && curReg.base && curReg.base.label)
      || '';

    const texClass = `aw-mb-tex--${MB.textureId}`;
    const stickers = (data.memo && data.memo.stickers) || [];
    const favList = loadFavoriteMemes(host);
    const favMap = {};
    favList.forEach(f => { favMap[f.id] = f.src; });
    const activeShare = loadMemoShare(host);

    const previousPanel = modal.querySelector('[data-aw-mb-panel]');
    const keepStyleUi = previousPanel && previousPanel.style.display !== 'none' && modal.style.display !== 'none';
    const previousStyleRow = keepStyleUi && modal.querySelector('[data-aw-mb-style-row]');
    const previousImport = keepStyleUi && modal.querySelector('[data-aw-mb-style-import]');
    const importOpen = Boolean(previousImport && previousImport.hidden === false);
    const styleScrollLeft = previousStyleRow ? previousStyleRow.scrollLeft : 0;
    const focusedStepper = previousStyleRow && doc.activeElement && previousStyleRow.contains(doc.activeElement)
      ? doc.activeElement.getAttribute('data-aw-mb-style-step') : '';

    modal.innerHTML = `<div class="aw-mb-desk ${texClass}" data-aw-mb-desk="1" data-aw-mb-drop="desk">
      ${renderStickersForTarget(stickers, 'desk', favMap)}
      <div class="aw-mb-corner-tabs">
        <button type="button" class="aw-mb-corner-btn ${MB.panelOpen ? 'aw-mb-corner-btn--on' : ''}" data-aw-mb-act="toggle-panel" title="展开/收起手札工具盒（字体/纸纹/贴纸贴图/跨存档同步）">⚙ 工具</button>
        <button type="button" class="aw-mb-corner-btn" data-aw-mb-act="close" title="合上手札">✕</button>
      </div>
      ${renderFloatingPanelHtml(curPhenom, MB.spreadIdx, maxSpread, favList, scopeCtx, importOpen)}
      <div class="aw-mb-jacket" data-aw-mb-jacket="1">
        <div class="aw-mb-ribbon" data-aw-mb-dragbook="1" title="按住红色书签或书皮边缘可拖动移动手札位置（双击复位）"></div>
        <div class="aw-mb-spread">
          <div class="aw-mb-spine"></div>
          ${MB.archiveMode
            ? renderArchiveSpreadHtml(data.memo)
            : renderPageHtml(leftPage, 'left', leftIdx + 1, { spreadIdx: MB.spreadIdx, maxSpread, isMobileActive: MB.mobilePageOffset === 0, stickers, favMap, activeShare }) +
              renderPageHtml(rightPage, 'right', rightIdx + 1, { spreadIdx: MB.spreadIdx, maxSpread, isMobileActive: MB.mobilePageOffset === 1, stickers, favMap, activeShare })}
        </div>
      </div>
    </div>`;
    modal.style.display = 'flex';

    const styleRow = modal.querySelector('[data-aw-mb-style-row]');
    if (styleRow) {
      if (focusedStepper) {
        const step = styleRow.querySelector(`[data-aw-mb-style-step="${focusedStepper}"]`);
        if (step && typeof step.focus === 'function') step.focus({ preventScroll: true });
      }
      styleRow.scrollLeft = styleScrollLeft;
    }

    const deskEl = modal.querySelector('[data-aw-mb-desk]');
    if (deskEl) {
      applySavedDeskOffset(deskEl, doc);
      wireBookDeskDrag(
        deskEl,
        modal.querySelector('[data-aw-mb-dragbook="1"]'),
        modal.querySelector('[data-aw-mb-jacket="1"]'),
        doc
      );
      deskEl.onclick = ev => {
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return;
        if (ev && ev.target === deskEl) {
          closeBook();
          return;
        }
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const hitPanel = ev.target && ev.target.closest && (ev.target.closest('[data-aw-mb-panel]') || ev.target.closest('[data-aw-mb-act="toggle-panel"]'));
        const hitStk = ev.target && ev.target.closest && ev.target.closest('[data-aw-mb-stkid]');
        const hitInteractive = ev.target && ev.target.closest && ev.target.closest('textarea, input, button, label');
        if (MB.panelOpen && !hitPanel && !hitStk) {
          MB.panelOpen = false;
          if (hitInteractive) {
            const fp = modal.querySelector('[data-aw-mb-panel]');
            if (fp && fp.style) fp.style.display = 'none';
            const tb = modal.querySelector('[data-aw-mb-act="toggle-panel"]');
            if (tb && tb.classList) tb.classList.remove('aw-mb-corner-btn--on');
          } else {
            MB.selectedStickerId = '';
            renderBook();
            return;
          }
        }
        if (MB.selectedStickerId && !hitStk && !hitPanel && !hitInteractive) {
          MB.selectedStickerId = '';
          renderBook();
        }
      };
    }

    // Helper to insert sticker directly onto active target
    const placeStickerObj = st => {
      if (!st) return;
      const savedMb = upsertMemoSticker(host, st);
      const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '';
      if (saveLbl) saveMemoVaultSnapshot(host, saveLbl, savedMb);
      MB.selectedStickerId = st.id;
      renderBook();
    };

    const placeFromInput = (rawVal, labelHint) => {
      const val = String(rawVal || '').trim();
      if (!val) return;
      const targetKey = resolveTargetKey(leftPage, rightPage);
      const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers);
      const st = buildStickerObject(val, {
        label: labelHint,
        target: targetKey,
        color: MB.customTextColor,
        xPct: pos.xPct,
        yPct: pos.yPct,
        rot: 0
      });
      placeStickerObj(st);
    };

    // Global clipboard image paste support inside book (Ctrl+V pasted meme/image!)
    deskEl.onpaste = ev => {
      const cd = ev && ev.clipboardData;
      if (!cd || !cd.items) return;
      for (let i = 0; i < cd.items.length; i++) {
        const it = cd.items[i];
        if (it && it.type && it.type.indexOf('image/') === 0 && typeof it.getAsFile === 'function') {
          const file = it.getAsFile();
          if (file) {
            if (ev.preventDefault) ev.preventDefault();
            compressImageFileToDataUrl(doc, file, dataUrl => {
              if (!dataUrl) return;
              const targetKey = resolveTargetKey(leftPage, rightPage);
              const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers);
              placeStickerObj(buildStickerObject('', { src: dataUrl, label: '粘贴表情包', target: targetKey, xPct: pos.xPct, yPct: pos.yPct }));
            });
            return;
          }
        }
      }
    };

    const closeBtn = modal.querySelector('[data-aw-mb-act="close"]');
    if (closeBtn) closeBtn.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeBook(); };

    const togglePanelBtn = modal.querySelector('[data-aw-mb-act="toggle-panel"]');
    if (togglePanelBtn) {
      togglePanelBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.panelOpen = !MB.panelOpen;
        renderBook();
      };
    }

    const tuckBtn = modal.querySelector('[data-aw-mb-act="tuck-panel"]');
    if (tuckBtn) {
      tuckBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.panelOpen = false;
        renderBook();
      };
    }

    const tabStyleBtn = modal.querySelector('[data-aw-mb-act="tab-style"]');
    if (tabStyleBtn) {
      tabStyleBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.archiveMode = false;
        MB.drawerTab = 'style';
        MB.panelOpen = true;
        renderBook();
      };
    }

    const tabStickersBtn = modal.querySelector('[data-aw-mb-act="tab-stickers"]');
    if (tabStickersBtn) {
      tabStickersBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.archiveMode = false;
        MB.drawerTab = 'stickers';
        MB.panelOpen = true;
        renderBook();
      };
    }

    const toggleStyleImport = modal.querySelector('[data-aw-mb-act="toggle-style-import"]');
    const styleImport = modal.querySelector('[data-aw-mb-style-import]');
    if (toggleStyleImport && styleImport) {
      const setImportOpen = open => {
        styleImport.hidden = !open;
        toggleStyleImport.setAttribute('aria-expanded', String(open));
        toggleStyleImport.textContent = open ? '导入 ▴' : '导入 ▾';
      };
      setImportOpen(importOpen);
      toggleStyleImport.onclick = () => setImportOpen(styleImport.hidden);
    }

    const updateScopedStyle = patch => {
      if (scopeCtx.targetKey === '__global__') {
        Object.assign(MB, patch);
      } else {
        if (!MB.pageStyles || typeof MB.pageStyles !== 'object') MB.pageStyles = {};
        const curOv = Object.assign({}, MB.pageStyles[scopeCtx.targetKey] || {}, patch);
        MB.pageStyles[scopeCtx.targetKey] = curOv;
      }
      saveBookPrefs(doc);
      renderBook();
    };

    modal.querySelectorAll('[data-aw-mb-style-step]').forEach(button => {
      button.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const [key, offset] = button.getAttribute('data-aw-mb-style-step').split(':');
        const direction = Number(offset);
        const wrap = (index, length) => (index + direction + length) % length;
        const cycle = (values, current) => values[wrap(values.indexOf(current), values.length)];
        const st = scopeCtx.style;
        switch (key) {
          case 'scope': {
            const next = cycle(['left', 'right', 'global'], scopeCtx.activeSide);
            MB.styleScope = next;
            const win = doc.defaultView || host;
            if (win && win.innerWidth <= 640 && next !== 'global') MB.mobilePageOffset = next === 'left' ? 0 : 1;
            renderBook();
            break;
          }
          case 'font': {
            const fonts = Object.keys(MB_FONTS);
            const fontId = st.customFontName ? fonts[direction < 0 ? fonts.length - 1 : 0] : cycle(fonts, st.fontId);
            updateScopedStyle({ fontId, customFontName: '', customFontSrc: '' });
            break;
          }
          case 'size':
            updateScopedStyle({ fontSize: 11 + wrap(st.fontSize - 11, 16) });
            break;
          case 'ruling':
            updateScopedStyle({ rulingId: cycle(Object.keys(MB_RULINGS), st.rulingId) });
            break;
          case 'texture':
            updateScopedStyle({ textureId: cycle(Object.keys(MB_TEXTURES), st.textureId) });
            break;
        }
      };
    });

    const applyAllBtn = modal.querySelector('[data-aw-mb-act="style-apply-all"]');
    if (applyAllBtn) {
      applyAllBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const stNow = resolvePageStyle(scopeCtx.targetKey);
        MB.fontId = stNow.fontId;
        MB.textureId = stNow.textureId;
        MB.rulingId = stNow.rulingId;
        MB.fontSize = stNow.fontSize;
        MB.customFontName = stNow.customFontName || '';
        MB.customFontSrc = stNow.customFontSrc || '';
        MB.customBgSrc = stNow.customBgSrc || '';
        MB.customBgMode = stNow.customBgMode || 'veil';
        MB.pageStyles = {};
        MB.styleScope = 'global';
        saveBookPrefs(doc);
        renderBook();
      };
    }

    const resetPageBtn = modal.querySelector('[data-aw-mb-act="style-reset-page"]');
    if (resetPageBtn) {
      resetPageBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (MB.pageStyles && scopeCtx.targetKey && MB.pageStyles[scopeCtx.targetKey]) {
          delete MB.pageStyles[scopeCtx.targetKey];
          saveBookPrefs(doc);
        }
        renderBook();
      };
    }

    const applyCfontBtn = modal.querySelector('[data-aw-mb-act="apply-cfont"]');
    const cfontInp = modal.querySelector('[data-aw-mb-cfont-inp]');
    if (applyCfontBtn && cfontInp) {
      applyCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const raw = String(cfontInp.value || '').trim();
        if (!raw) return;
        if (/^https?:\/\//i.test(raw)) {
          const famMatch = raw.match(/[?&]family=([^:&]+)/i);
          const curName = (scopeCtx.style && scopeCtx.style.customFontName) || '';
          updateScopedStyle({
            customFontSrc: raw,
            customFontName: curName || (famMatch ? decodeURIComponent(famMatch[1]).replace(/\+/g, ' ') : 'AstariaCustomFont')
          });
        } else {
          updateScopedStyle({ customFontName: raw.slice(0, 80), customFontSrc: '' });
        }
      };
    }
    const pickCfontBtn = modal.querySelector('[data-aw-mb-act="pick-cfont-file"]');
    if (pickCfontBtn) {
      pickCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const inp = doc.createElement('input');
        inp.type = 'file';
        inp.accept = '.ttf,.otf,.woff,.woff2,font/*';
        inp.style.display = 'none';
        inp.onchange = () => {
          const file = inp.files && inp.files[0];
          if (!file || typeof FileReader === 'undefined') return;
          const fr = new FileReader();
          fr.onload = () => {
            const dataUrl = String(fr.result || '');
            if (!dataUrl) return;
            const fam = (file.name ? file.name.replace(/\.[^.]+$/, '') : 'ImportedFont').slice(0, 40) || 'ImportedFont';
            updateScopedStyle({ customFontName: fam, customFontSrc: dataUrl });
          };
          fr.readAsDataURL(file);
        };
        (doc.body || doc.documentElement).appendChild(inp);
        if (typeof inp.click === 'function') inp.click();
        setTimeout(() => { try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ } }, 1200);
      };
    }
    const clearCfontBtn = modal.querySelector('[data-aw-mb-act="clear-cfont"]');
    if (clearCfontBtn) {
      clearCfontBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        updateScopedStyle({ customFontName: '', customFontSrc: '' });
      };
    }

    const applyCbgBtn = modal.querySelector('[data-aw-mb-act="apply-cbg"]');
    const cbgInp = modal.querySelector('[data-aw-mb-cbg-inp]');
    if (applyCbgBtn && cbgInp) {
      applyCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const raw = String(cbgInp.value || '').trim();
        if (/^(?:data:image\/|https?:\/\/|\/)/i.test(raw)) {
          updateScopedStyle({ customBgSrc: raw.slice(0, 600000) });
        }
      };
    }
    const openImageAlbumPicker = (onFile) => {
      const inp = doc.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*';
      // Keep offscreen (not display:none) & stay alive long enough for mobile photo gallery selection
      inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ }
      };
      inp.onchange = () => {
        const file = inp.files && inp.files[0];
        cleanup();
        if (file && typeof onFile === 'function') onFile(file);
      };
      inp.oncancel = cleanup;
      (doc.body || doc.documentElement).appendChild(inp);
      if (typeof inp.click === 'function') inp.click();
      setTimeout(cleanup, 120000);
    };

    const pickCbgBtn = modal.querySelector('[data-aw-mb-act="pick-cbg-file"]');
    if (pickCbgBtn) {
      pickCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        openImageAlbumPicker(file => {
          compressImageFileToDataUrl(doc, file, dataUrl => {
            if (!dataUrl) return;
            updateScopedStyle({ customBgSrc: dataUrl });
          }, 960);
        });
      };
    }
    modal.querySelectorAll('[data-aw-mb-bgmode]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const mode = b.getAttribute('data-aw-mb-bgmode');
        if (mode === 'veil' || mode === 'clear' || mode === 'tile') {
          updateScopedStyle({ customBgMode: mode });
        }
      };
    });
    const clearCbgBtn = modal.querySelector('[data-aw-mb-act="clear-cbg"]');
    if (clearCbgBtn) {
      clearCbgBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        updateScopedStyle({ customBgSrc: '' });
      };
    }

    modal.querySelectorAll('[data-aw-mb-stkcat]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.stickerCat = b.getAttribute('data-aw-mb-stkcat') || 'wiki';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-stktgt]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.stickerTargetPref = b.getAttribute('data-aw-mb-stktgt') || 'auto';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-txtcol]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.customTextColor = b.getAttribute('data-aw-mb-txtcol') || '#2d2013';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-addstk]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return;
        const spec = String(b.getAttribute('data-aw-mb-addstk') || '');
        const sep = spec.indexOf(':');
        const emoji = sep >= 0 ? spec.slice(0, sep) : spec;
        const label = sep >= 0 ? spec.slice(sep + 1) : '';
        placeFromInput(emoji, label);
      };
    });

    const addCustomBtn = modal.querySelector('[data-aw-mb-act="add-custom-emoji"]');
    const customEmojiInp = modal.querySelector('[data-aw-mb-customemoji]');
    if (addCustomBtn && customEmojiInp) {
      addCustomBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (customEmojiInp.value && customEmojiInp.value.trim()) {
          placeFromInput(customEmojiInp.value.trim(), '自选');
        }
      };
    }

    const wireUploadStickerBtn = (btnSel, saveToFav) => {
      const btn = modal.querySelector(btnSel);
      if (!btn) return;
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        openImageAlbumPicker(file => {
          compressImageFileToDataUrl(doc, file, dataUrl => {
            if (!dataUrl) return;
            const lbl = file.name ? file.name.replace(/\.[^.]+$/, '').slice(0, 18) : (saveToFav ? '常用表情' : '临时贴图');
            const targetKey = resolveTargetKey(leftPage, rightPage);
            const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers);
            if (saveToFav) {
              const savedFav = addFavoriteMeme(host, dataUrl, lbl);
              MB.stickerCat = 'fav';
              if (savedFav) {
                placeStickerObj(buildStickerObject('', { favId: savedFav.id, label: savedFav.label, target: targetKey, xPct: pos.xPct, yPct: pos.yPct }));
                return;
              }
            }
            placeStickerObj(buildStickerObject('', { src: dataUrl, label: lbl, target: targetKey, xPct: pos.xPct, yPct: pos.yPct }));
          });
        });
      };
    };
    wireUploadStickerBtn('[data-aw-mb-act="pick-temp-img"]', false);
    wireUploadStickerBtn('[data-aw-mb-act="pick-stk-img"]', true);

    modal.querySelectorAll('[data-aw-mb-delfav]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const fid = b.getAttribute('data-aw-mb-delfav');
        if (fid) {
          removeFavoriteMeme(host, fid);
          renderBook();
        }
      };
    });

    modal.querySelectorAll('[data-aw-mb-usefav]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (MB._dragGuardUntil && Date.now() < MB._dragGuardUntil) return;
        if (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-aw-mb-delfav')) return;
        const fid = b.getAttribute('data-aw-mb-usefav');
        const fv = loadFavoriteMemes(host).find(x => x.id === fid);
        if (!fv) return;
        const targetKey = resolveTargetKey(leftPage, rightPage);
        const pos = pickPanelSafeSpawnCoords(modal, targetKey, stickers);
        placeStickerObj(buildStickerObject('', {
          favId: fv.id,
          label: fv.label,
          target: targetKey,
          xPct: pos.xPct,
          yPct: pos.yPct
        }));
      };
    });

    wireStickerInteractions(modal, doc);

    const archBtn = modal.querySelector('[data-aw-mb-act="toggle-archive"]');
    if (archBtn) {
      archBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        MB.archiveMode = !MB.archiveMode;
        MB.archiveMsg = '';
        if (MB.archiveMode) MB.panelOpen = false;
        renderBook();
      };
    }

    modal.querySelectorAll('[data-aw-mb-act="go-index"]').forEach(goIdxBtn => {
      goIdxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        MB.archiveMode = false;
        MB.panelOpen = false;
        MB.spreadIdx = 0;
        MB.mobilePageOffset = 0;
        renderBook();
      };
    });

    const addCurBtn = modal.querySelector('[data-aw-mb-act="add-cur"]');
    if (addCurBtn && curPhenom) {
      addCurBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        MB.archiveMode = false;
        MB.panelOpen = false;
        openBook(curPhenom);
      };
    }

    if (MB.archiveMode) {
      const expArea = modal.querySelector('[data-aw-mb-exp]');
      const fnameInp = modal.querySelector('[data-aw-mb-fname]');
      const impArea = modal.querySelector('[data-aw-mb-imp]');
      const impGrpInp = modal.querySelector('[data-aw-mb-impgrp]');
      if (impGrpInp) {
        impGrpInp.oninput = () => { MB.importGroupDraft = impGrpInp.value || ''; };
      }
      modal.querySelectorAll('[data-aw-mb-impsync]').forEach(rd => {
        rd.onchange = () => {
          MB.importSyncChoice = rd.getAttribute('data-aw-mb-impsync') === 'true';
        };
      });
      const expImgCb = modal.querySelector('[data-aw-mb-expimg]');
      if (expImgCb) {
        expImgCb.onchange = () => {
          MB.exportIncludeImages = Boolean(expImgCb.checked);
          renderBook();
        };
      }
      modal.querySelectorAll('[data-aw-mb-vault]').forEach(vb => {
        vb.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const idx = Number(vb.getAttribute('data-aw-mb-vault'));
          const vaults = listMemoVaultSnapshots(host);
          const picked = vaults[idx];
          if (!picked || !picked.data) return;
          const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
          const syncChoice = MB.importSyncChoice === null ? Boolean(data.memo && data.memo.syncCodex) : Boolean(MB.importSyncChoice);
          const grpVal = impGrpInp && impGrpInp.value ? impGrpInp.value.trim() : MB.importGroupDraft.trim();
          const res = importMemoDiaryText(host, picked.data, codex, {
            groupName: grpVal || undefined,
            syncCodex: syncChoice
          });
          MB.archiveMsg = `🛡️ 已从防炸档保险箱捞回「${picked.saveLabel}」的 ${res.imported} 项记忆与 ${res.importedStickers} 枚贴纸至分区「${res.groupName}」！`;
          if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged();
          renderBook();
        };
      });

      const dlBtn = modal.querySelector('[data-aw-mb-act="dl-txt"]');
      if (dlBtn && expArea) {
        dlBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const fn = sanitizeFilename(fnameInp && fnameInp.value ? fnameInp.value : '阿斯塔利亚天象日记.txt');
          const ok = triggerDownloadFile(fn, expArea.value || '');
          MB.archiveMsg = ok ? `已触发下载：${fn}` : '当前环境不支持自动下载，请点「复制全文」手动保存～';
          renderBook();
        };
      }
      const cpBtn = modal.querySelector('[data-aw-mb-act="copy-txt"]');
      if (cpBtn && expArea) {
        cpBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const txt = expArea.value || '';
          const Win = doc.defaultView || host;
          if (Win && Win.navigator && Win.navigator.clipboard && typeof Win.navigator.clipboard.writeText === 'function') {
            Win.navigator.clipboard.writeText(txt).then(() => {
              MB.archiveMsg = '已复制全部《天象日记》文本到剪贴板 ✓';
              renderBook();
            }).catch(() => {
              MB.archiveMsg = '请全选上方文本框手动 Ctrl+C 复制';
              renderBook();
            });
          } else {
            if (typeof expArea.select === 'function') expArea.select();
            MB.archiveMsg = '已选中全文，请直接 Ctrl+C 复制保存';
            renderBook();
          }
        };
      }
      const runImp = rawText => {
        const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
        const syncChoice = MB.importSyncChoice === null ? Boolean(data.memo && data.memo.syncCodex) : Boolean(MB.importSyncChoice);
        const grpVal = impGrpInp && impGrpInp.value ? impGrpInp.value.trim() : MB.importGroupDraft.trim();
        const res = importMemoDiaryText(host, rawText, codex, {
          groupName: grpVal || undefined,
          syncCodex: syncChoice
        });
        const totalImp = (res.imported || 0) + (res.importedStickers || 0);
        MB.archiveMsg = totalImp > 0
          ? `✦ 已将 ${res.imported} 项记忆${res.importedStickers ? `与 ${res.importedStickers} 枚贴纸` : ''}归入分区「${res.groupName}」（图鉴：${syncChoice ? '已点亮收录' : '保持未收录'}）！`
          : '未检测到可识别的日记条目（可粘贴导出全文或带「━━ 📖 天象名 ━━」的段落）';
        if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged();
        renderBook();
      };
      const impBtn = modal.querySelector('[data-aw-mb-act="run-import"]');
      if (impBtn && impArea) {
        impBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          runImp(impArea.value || '');
        };
      }
      const pickFileBtn = modal.querySelector('[data-aw-mb-act="pick-file"]');
      if (pickFileBtn) {
        pickFileBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const inp = doc.createElement('input');
          inp.type = 'file';
          inp.accept = '.txt,.md,.json';
          inp.style.display = 'none';
          inp.onchange = () => {
            const file = inp.files && inp.files[0];
            if (!file || typeof FileReader === 'undefined') return;
            const fr = new FileReader();
            fr.onload = () => {
              if (impArea) impArea.value = String(fr.result || '');
              runImp(String(fr.result || ''));
            };
            fr.readAsText(file, 'utf-8');
          };
          (doc.body || doc.documentElement).appendChild(inp);
          if (typeof inp.click === 'function') inp.click();
          setTimeout(() => { try { if (inp.remove) inp.remove(); } catch (e) { /* ignore */ } }, 1000);
        };
      }
      return;
    }

    const codexSyncBtn = modal.querySelector('[data-aw-mb-act="toggle-codex-sync"]');
    if (codexSyncBtn) {
      codexSyncBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const curSync = Boolean(data.memo && data.memo.syncCodex);
        applyMemoCodexSync(host, !curSync);
        if (typeof opts.onCodexChanged === 'function') opts.onCodexChanged();
        renderBook();
      };
    }

    const filterBtn = modal.querySelector('[data-aw-mb-act="toggle-filter"]');
    if (filterBtn) {
      filterBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.onlyAnnotated = !MB.onlyAnnotated;
        renderBook();
      };
    }

    const inboxBtn = modal.querySelector('[data-aw-mb-act="toggle-inbox"]');
    if (inboxBtn) {
      inboxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.inboxOpen = !MB.inboxOpen;
        renderBook();
      };
    }

    const ackTurn = () => {
      MB.hasPurpleGlow = false;
      syncChatBarShareBadge(MB.chatBtn);
      if (typeof opts.onAcknowledgeTurn === 'function') opts.onAcknowledgeTurn();
    };

    const clearInboxBtn = modal.querySelector('[data-aw-mb-act="clear-inbox"]');
    if (clearInboxBtn) {
      clearInboxBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        clearInboxPapers(host);
        ackTurn();
        renderBook();
      };
    }

    modal.querySelectorAll('[data-aw-mb-claiminbox]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const id = b.getAttribute('data-aw-mb-claiminbox') || '';
        const res = claimInboxPaper(host, id);
        ackTurn();
        if (res && res.pageName) {
          jumpToTerm(res.pageName);
        } else {
          renderBook();
        }
      };
    });

    modal.querySelectorAll('[data-aw-mb-dropinbox]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const id = b.getAttribute('data-aw-mb-dropinbox') || '';
        dismissInboxPaper(host, id);
        ackTurn();
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-tear]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.confirmTearTerm = b.getAttribute('data-aw-mb-tear') || '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-tearcancel]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.confirmTearTerm = '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-tearconfirm]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nm = b.getAttribute('data-aw-mb-tearconfirm') || '';
        MB.confirmTearTerm = '';
        if (nm) {
          if (MB.saveTimer) {
            clearTimeout(MB.saveTimer);
            MB.saveTimer = null;
          }
          modal.querySelectorAll('textarea[data-aw-mb-name]').forEach(ta => {
            if (ta.getAttribute('data-aw-mb-name') === nm) ta._awDirty = false;
          });
          const shareNow = loadMemoShare(host);
          if (shareNow && shareNow.active && shareNow.name === nm) {
            clearMemoShare(host);
            if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
            syncShareToast();
            syncChatBarShareBadge(MB.chatBtn);
          }
          const tk = typeof opts.getCurrentTurnKey === 'function' ? opts.getCurrentTurnKey() : '';
          tearMemoPage(host, nm, tk);
          if (MB.focusTermName === nm) MB.focusTermName = '';
          ackTurn();
        }
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-grpedit]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.editingGroupId = b.getAttribute('data-aw-mb-grpedit') || '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-grpsave]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const gid = b.getAttribute('data-aw-mb-grpsave') || '';
        const inp = modal.querySelector(`[data-aw-mb-grpnameinp="${gid}"]`);
        if (gid && inp && inp.value.trim()) {
          renameMemoGroup(host, gid, inp.value.trim());
        }
        MB.editingGroupId = '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-pin]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        const nm = b.getAttribute('data-aw-mb-pin') || '';
        if (nm) {
          toggleMemoPin(host, nm);
          renderBook();
        }
      };
    });

    const turnSpread = dir => {
      flushPendingSaves();
      const Win = doc.defaultView || host;
      const isNarrow = Win && Win.innerWidth && Win.innerWidth <= 640;
      if (isNarrow) {
        if (dir === 'next') {
          if (MB.mobilePageOffset === 0 && rightPage) { MB.mobilePageOffset = 1; renderBook(); return; }
          if (MB.spreadIdx < maxSpread) { MB.spreadIdx += 1; MB.mobilePageOffset = 0; renderBook(); }
        } else {
          if (MB.mobilePageOffset === 1) { MB.mobilePageOffset = 0; renderBook(); return; }
          if (MB.spreadIdx > 0) { MB.spreadIdx -= 1; MB.mobilePageOffset = 1; renderBook(); }
        }
        return;
      }
      if (dir === 'next' && MB.spreadIdx < maxSpread) {
        MB.spreadIdx += 1;
        renderBook();
      } else if (dir === 'prev' && MB.spreadIdx > 0) {
        MB.spreadIdx -= 1;
        renderBook();
      }
    };

    modal.querySelectorAll('[data-aw-mb-nav="prev"]').forEach(b => {
      b.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); turnSpread('prev'); };
    });
    modal.querySelectorAll('[data-aw-mb-nav="next"]').forEach(b => {
      b.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); turnSpread('next'); };
    });

    modal.querySelectorAll('[data-aw-mb-jump]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nm = btn.getAttribute('data-aw-mb-jump');
        if (nm) {
          flushPendingSaves();
          jumpToTerm(nm);
        }
      };
    });

    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    modal.querySelectorAll('textarea[data-aw-mb-name]').forEach(ta => {
      const nm = ta.getAttribute('data-aw-mb-name');
      const savedLbl = modal.querySelector(`[data-aw-mb-saved="${nm}"]`);
      const commitNow = () => {
        ta._awDirty = false;
        const memoNow = loadMemoBook(host);
        if (memoNow && memoNow.torn && memoNow.torn[nm]) return;
        const catEntry = cat && cat.byName && cat.byName[nm];
        const fallbackWhen = snap && snap.time ? formatSnapshotTimestamp(snap.time) : '';
        const fallbackReg = (snap && snap.currentRegion && snap.currentRegion.shortName) || '';
        const savedMb = saveMemoNote(host, nm, ta.value || '', {
          tier: (catEntry && catEntry.tier) || '',
          iconKey: (catEntry && catEntry.iconKey) || 'celestial',
          firstAt: fallbackWhen,
          region: fallbackReg
        });
        const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '';
        if (saveLbl) saveMemoVaultSnapshot(host, saveLbl, savedMb);
        if (savedLbl) savedLbl.textContent = String(ta.value || '').trim() ? '✓ 已留存' : '✎ 轻点虚线记下此刻';
      };

      let composing = false;
      ta.addEventListener('compositionstart', () => { composing = true; });
      ta.addEventListener('compositionend', () => {
        composing = false;
        ta._awDirty = true;
        if (savedLbl) savedLbl.textContent = '落笔中…';
        if (MB.saveTimer) clearTimeout(MB.saveTimer);
        MB.saveTimer = setTimeout(commitNow, 220);
      });
      ta.oninput = () => {
        ta._awDirty = true;
        if (composing) return;
        if (savedLbl) savedLbl.textContent = '落笔中…';
        if (MB.saveTimer) clearTimeout(MB.saveTimer);
        MB.saveTimer = setTimeout(commitNow, 220);
      };
      ta.onblur = () => {
        if (ta._awDirty) commitNow();
      };
    });

    modal.querySelectorAll('[data-aw-mb-cap]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const spec = String(btn.getAttribute('data-aw-mb-cap') || '');
        const sep = spec.indexOf(':');
        if (sep < 0) return;
        const kind = spec.slice(0, sep);
        const nm = spec.slice(sep + 1);
        const ta = nm && modal.querySelector(`textarea[data-aw-mb-name="${nm}"]`);
        if (!ta) return;
        const insertTxt = buildSceneDraft(nm, kind);
        if (!insertTxt) return;
        const curVal = String(ta.value || '');
        if (kind === 'draft' && !curVal.trim()) {
          ta.value = insertTxt;
        } else {
          ta.value = curVal ? `${curVal.replace(/\s+$/, '')}\n${insertTxt}` : insertTxt;
        }
        ta._awDirty = true;
        if (typeof ta.oninput === 'function') ta.oninput();
        if (typeof ta.focus === 'function') ta.focus();
      };
    });

    modal.querySelectorAll('[data-aw-mb-sharemenu]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        const nm = btn.getAttribute('data-aw-mb-sharemenu') || '';
        MB.shareMenuTerm = MB.shareMenuTerm === nm ? '' : nm;
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-shareclose]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        MB.shareMenuTerm = '';
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-sharecancel]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        flushPendingSaves();
        clearMemoShare(host);
        MB.shareMenuTerm = '';
        MB.toastDismissed = false;
        MB.lastSharePreviewUrl = '';
        MB.lastShareBlob = null;
        if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
        syncShareToast();
        syncChatBarShareBadge(MB.chatBtn);
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-sharetext]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nm = btn.getAttribute('data-aw-mb-sharetext') || '';
        if (!nm) return;
        flushPendingSaves();
        const curMemo = loadMemoBook(host);
        const entry = (curMemo.entries && curMemo.entries[nm]) || {};
        const groupName = (curMemo.groups && entry.groupId && curMemo.groups[entry.groupId] && curMemo.groups[entry.groupId].name) || '';
        setMemoShare(host, {
          mode: 'text',
          name: nm,
          firstAt: entry.firstAt || '',
          region: entry.region || '',
          groupName,
          crossSave: Boolean(entry.crossSave),
          noteText: entry.note || ''
        });
        MB.shareMenuTerm = '';
        MB.toastDismissed = false;
        MB.lastSharePreviewUrl = '';
        MB.lastShareDownloadName = '';
        MB.lastShareBlob = null;
        if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
        syncChatBarShareBadge(MB.chatBtn);
        syncShareToast();
        renderBook();
      };
    });

    modal.querySelectorAll('[data-aw-mb-shareimg]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const nm = btn.getAttribute('data-aw-mb-shareimg') || '';
        if (!nm) return;
        flushPendingSaves();
        btn.textContent = '📸 生成快照中…';
        btn.disabled = true;
        const freshData = getBookPages();
        const pageObj = freshData.allPages.find(p => p.name === nm) || { kind: 'entry', name: nm, firstAt: '', region: '', note: '' };
        const pageNum = Math.max(2, freshData.allPages.findIndex(p => p.name === nm) + 2);
        const curMemo = freshData.memo;
        const entry = (curMemo.entries && curMemo.entries[nm]) || {};
        const groupName = (curMemo.groups && entry.groupId && curMemo.groups[entry.groupId] && curMemo.groups[entry.groupId].name) || '';
        const freshFavMap = {};
        loadFavoriteMemes(host).forEach(f => { freshFavMap[f.id] = f.src; });
        const snapName = `${sanitizeFilename(nm)}_手账快照.png`;

        const pageSt = resolvePageStyle(nm);
        renderMemoPageSnapshotBlob(doc, pageObj, curMemo.stickers || [], freshFavMap, {
          fontId: pageSt.fontId,
          textureId: pageSt.textureId,
          rulingId: pageSt.rulingId,
          fontSize: pageSt.fontSize,
          customFontStack: getActiveFontStack(pageSt),
          customBgSrc: pageSt.customBgSrc,
          customBgMode: pageSt.customBgMode,
          pageNum
        }).then(blob => {
          setMemoShare(host, {
            mode: 'image',
            name: nm,
            firstAt: pageObj.firstAt || '',
            region: pageObj.region || '',
            groupName,
            crossSave: Boolean(pageObj.crossSave),
            noteText: pageObj.note || ''
          });
          MB.shareMenuTerm = '';
          MB.toastDismissed = false;
          if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
          const res = attachImageBlobToSillyTavern(doc, blob, snapName);
          MB.lastSharePreviewUrl = res.previewUrl || '';
          MB.lastShareDownloadName = snapName;
          MB.lastShareBlob = blob || null;
          syncChatBarShareBadge(MB.chatBtn);
          closeBook();
          syncShareToast(Boolean(res.attachedVia));
        }).catch(() => {
          btn.textContent = '📸 拍这页快照+文字给AI看';
          btn.disabled = false;
        });
      };
    });
  }

  function jumpToTerm(termName) {
    const name = String(termName || '').trim();
    if (!name) return;
    MB.archiveMode = false;
    MB.focusTermName = name;
    const data = getBookPages();
    const pos = data.allPages.findIndex(p => p.name === name);
    const flatIdx = pos >= 0 ? pos + 1 : 0;
    MB.spreadIdx = Math.floor(flatIdx / 2);
    MB.mobilePageOffset = flatIdx % 2;
    renderBook();
  }

  function openBook(termName, optsOpen) {
    if (!isEnabled()) return false;
    MB.doc = MB.doc || findHostDoc();
    if (!MB.doc) return false;
    if (!MB.open && typeof opts.onOpen === 'function') opts.onOpen();
    MB.open = true;
    MB.archiveMode = Boolean(optsOpen && optsOpen.archiveMode);
    MB.archiveMsg = '';
    const cleanName = String(termName || '').trim();
    MB.hasPurpleGlow = false;
    syncChatBarShareBadge(MB.chatBtn);
    if (typeof opts.onAcknowledgeTurn === 'function') opts.onAcknowledgeTurn();
    if (cleanName) {
      const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
      const catEntry = cat && cat.byName && cat.byName[cleanName];
      const snap = typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null;
      const memo = loadMemoBook(host);
      if (!memo.entries[cleanName]) {
        saveMemoNote(host, cleanName, '', {
          tier: (catEntry && catEntry.tier) || '',
          iconKey: (catEntry && catEntry.iconKey) || 'celestial',
          firstAt: snap && snap.time ? formatSnapshotTimestamp(snap.time) : '',
          region: (snap && snap.currentRegion && snap.currentRegion.shortName) || ''
        });
      }
      jumpToTerm(cleanName);
    } else {
      MB.focusTermName = '';
      renderBook();
    }
    return true;
  }

  function closeBook() {
    flushPendingSaves();
    MB.open = false;
    MB.panelOpen = false;
    MB.archiveMode = false;
    MB.selectedStickerId = '';
    MB.shareMenuTerm = '';
    if (MB.bookModal) MB.bookModal.style.display = 'none';
  }

  function getBookViewportBox(doc) {
    const Win = (doc && doc.defaultView) || host;
    const vv = Win && Win.visualViewport;
    const iw = (Win && Number(Win.innerWidth)) || 0;
    const ih = (Win && Number(Win.innerHeight)) || 0;
    const vvw = (vv && Number(vv.width)) || 0;
    const vvh = (vv && Number(vv.height)) || 0;
    const vw = (iw && vvw ? Math.min(iw, vvw) : (vvw || iw)) || 1024;
    const vh = (ih && vvh ? Math.min(ih, vvh) : (vvh || ih)) || 768;
    const offTop = (vv && Number(vv.offsetTop)) || 0;
    const offLeft = (vv && Number(vv.offsetLeft)) || 0;
    return { vw, vh, offTop, offLeft };
  }

  function loadBookDeskPos(doc) {
    if (MB.deskOffset && isFinite(Number(MB.deskOffset.dx)) && isFinite(Number(MB.deskOffset.dy))) {
      return MB.deskOffset;
    }
    const st = getStorage(doc);
    if (st) {
      try {
        const raw = st.getItem(MB_POS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && isFinite(Number(parsed.dx)) && isFinite(Number(parsed.dy))) {
            MB.deskOffset = { dx: Math.round(Number(parsed.dx)), dy: Math.round(Number(parsed.dy)) };
            return MB.deskOffset;
          }
        }
      } catch (e) { /* ignore */ }
    }
    MB.deskOffset = { dx: 0, dy: 0 };
    return MB.deskOffset;
  }

  function saveBookDeskPos(doc, pos) {
    const clean = {
      dx: Math.round(Number(pos && pos.dx) || 0),
      dy: Math.round(Number(pos && pos.dy) || 0)
    };
    MB.deskOffset = clean;
    const st = getStorage(doc);
    if (st) {
      try { st.setItem(MB_POS_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ }
    }
    return clean;
  }

  function setDeskTransform(deskEl, dx, dy) {
    if (!deskEl || !deskEl.style) return;
    const x = Math.round(Number(dx) || 0);
    const y = Math.round(Number(dy) || 0);
    deskEl.style.transform = (x === 0 && y === 0) ? '' : `translate3d(${x}px, ${y}px, 0)`;
  }

  function clampDeskOffsetForRect(rect, doc, candDx, candDy, appliedDx, appliedDy) {
    const { vw, vh, offLeft, offTop } = getBookViewportBox(doc);
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
      return { dx: Math.round(Number(candDx) || 0), dy: Math.round(Number(candDy) || 0) };
    }
    const baseLeft = rect.left - (Number(appliedDx) || 0);
    const baseTop = rect.top - (Number(appliedDy) || 0);
    const marginX = 8;
    const topSafe = offTop + 8;
    const bottomSafe = offTop + vh - 18; // leave space so the bottom ribbon grip stays visible
    const minLeft = rect.width <= vw - marginX * 2 ? offLeft + marginX : offLeft + vw - rect.width - marginX;
    const maxLeft = rect.width <= vw - marginX * 2 ? offLeft + vw - rect.width - marginX : offLeft + marginX;
    const availH = bottomSafe - topSafe;
    const minTop = rect.height <= availH ? topSafe : bottomSafe - rect.height;
    const maxTop = rect.height <= availH ? bottomSafe - rect.height : topSafe;
    const clampedLeft = Math.max(minLeft, Math.min(maxLeft, baseLeft + (Number(candDx) || 0)));
    const clampedTop = Math.max(minTop, Math.min(maxTop, baseTop + (Number(candDy) || 0)));
    return {
      dx: Math.round(clampedLeft - baseLeft),
      dy: Math.round(clampedTop - baseTop)
    };
  }

  function applySavedDeskOffset(deskEl, doc) {
    if (!deskEl || !doc) return;
    const saved = loadBookDeskPos(doc);
    let dx = Number(saved.dx) || 0;
    let dy = Number(saved.dy) || 0;
    setDeskTransform(deskEl, dx, dy);
    if (typeof deskEl.getBoundingClientRect === 'function') {
      const rect = deskEl.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        const clamped = clampDeskOffsetForRect(rect, doc, dx, dy, dx, dy);
        if (clamped.dx !== dx || clamped.dy !== dy) {
          dx = clamped.dx;
          dy = clamped.dy;
          setDeskTransform(deskEl, dx, dy);
          MB.deskOffset = { dx, dy };
        }
      }
    }
  }

  function wireBookDeskDrag(deskEl, ribbonEl, jacketEl, doc) {
    if (!deskEl || !doc) return;
    const getPt = e => (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]) || e || {};
    const onDragStart = (ev, requireRimHit) => {
      if (ev && ev.button && ev.button !== 0) return;
      const t = ev && ev.target;
      if (requireRimHit) {
        if (!t) return;
        const hitControl = t.closest && (
          t.closest('.aw-mb-spread')
          || t.closest('button, textarea, input, select, a, label')
          || t.closest('[data-aw-mb-stkid]')
          || t.closest('[data-aw-mb-panel]')
        );
        if (hitControl) return;
      }
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.cancelable && typeof ev.preventDefault === 'function') ev.preventDefault();
      const pt0 = getPt(ev);
      const sx = Number(pt0.clientX) || 0;
      const sy = Number(pt0.clientY) || 0;
      const startOffset = loadBookDeskPos(doc);
      let latest = { dx: Number(startOffset.dx) || 0, dy: Number(startOffset.dy) || 0 };
      const rect0 = typeof deskEl.getBoundingClientRect === 'function' ? deskEl.getBoundingClientRect() : null;
      let moved = false;
      if (deskEl.classList) deskEl.classList.add('aw-mb-desk--dragging');

      const onMove = mv => {
        const pt = getPt(mv);
        const mx = (Number(pt.clientX) || sx) - sx;
        const my = (Number(pt.clientY) || sy) - sy;
        if (!moved && (Math.abs(mx) > 3 || Math.abs(my) > 3)) {
          moved = true;
          MB._dragGuardUntil = Date.now() + 280;
        }
        if (mv && mv.cancelable && typeof mv.preventDefault === 'function') mv.preventDefault();
        const candDx = (Number(startOffset.dx) || 0) + mx;
        const candDy = (Number(startOffset.dy) || 0) + my;
        latest = rect0 && rect0.width > 0 && rect0.height > 0
          ? clampDeskOffsetForRect(rect0, doc, candDx, candDy, startOffset.dx, startOffset.dy)
          : { dx: Math.round(candDx), dy: Math.round(candDy) };
        setDeskTransform(deskEl, latest.dx, latest.dy);
      };

      const onUp = () => {
        if (typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('mousemove', onMove);
          doc.removeEventListener('mouseup', onUp);
          doc.removeEventListener('touchmove', onMove, { passive: false });
          doc.removeEventListener('touchend', onUp);
          doc.removeEventListener('touchcancel', onUp);
        }
        if (deskEl.classList) deskEl.classList.remove('aw-mb-desk--dragging');
        if (moved) {
          MB._dragGuardUntil = Date.now() + 280;
          saveBookDeskPos(doc, latest);
        }
      };

      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('mousemove', onMove);
        doc.addEventListener('mouseup', onUp);
        doc.addEventListener('touchmove', onMove, { passive: false });
        doc.addEventListener('touchend', onUp);
        doc.addEventListener('touchcancel', onUp);
      }
    };

    if (ribbonEl) {
      ribbonEl.onmousedown = ev => onDragStart(ev, false);
      ribbonEl.ontouchstart = ev => onDragStart(ev, false);
      ribbonEl.ondblclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const resetPos = saveBookDeskPos(doc, { dx: 0, dy: 0 });
        setDeskTransform(deskEl, resetPos.dx, resetPos.dy);
        applySavedDeskOffset(deskEl, doc);
      };
    }
    if (jacketEl) {
      jacketEl.onmousedown = ev => onDragStart(ev, true);
      jacketEl.ontouchstart = ev => onDragStart(ev, true);
    }
  }

  function applySavedToastPosition(toast, doc) {
    if (!toast || !doc) return;
    const st = getStorage(doc);
    if (!st) return;
    try {
      const raw = st.getItem(MB_TOAST_POS_KEY);
      if (!raw) return;
      const pos = JSON.parse(raw);
      const Win = doc.defaultView || host;
      const vw = (Win && Number(Win.innerWidth)) || 1024;
      const vh = (Win && Number(Win.innerHeight)) || 768;
      if (pos && isFinite(Number(pos.left)) && isFinite(Number(pos.top))) {
        const left = Math.max(8, Math.min(Math.max(8, vw - 220), Number(pos.left)));
        const top = Math.max(8, Math.min(Math.max(8, vh - 96), Number(pos.top)));
        toast.style.left = `${Math.round(left)}px`;
        toast.style.top = `${Math.round(top)}px`;
        toast.style.right = 'auto';
        toast.style.bottom = 'auto';
      }
    } catch (e) { /* ignore */ }
  }

  function wireToastDrag(toast, handle, doc) {
    if (!toast || !handle || !doc) return;
    const getPt = e => (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]) || e || {};
    const onStart = ev => {
      if (ev && ev.target && ev.target.closest && ev.target.closest('button')) return;
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const rect = typeof toast.getBoundingClientRect === 'function' ? toast.getBoundingClientRect() : null;
      if (!rect) return;
      const pt0 = getPt(ev);
      const sx = Number(pt0.clientX) || 0;
      const sy = Number(pt0.clientY) || 0;
      const origLeft = rect.left;
      const origTop = rect.top;
      let latestLeft = origLeft;
      let latestTop = origTop;
      const Win = doc.defaultView || host;
      const vw = (Win && Number(Win.innerWidth)) || 1024;
      const vh = (Win && Number(Win.innerHeight)) || 768;
      const maxLeft = Math.max(8, vw - Math.max(200, rect.width || 280) - 8);
      const maxTop = Math.max(8, vh - Math.max(70, rect.height || 90) - 8);
      const onMove = mv => {
        const pt = getPt(mv);
        latestLeft = Math.max(8, Math.min(maxLeft, origLeft + ((Number(pt.clientX) || sx) - sx)));
        latestTop = Math.max(8, Math.min(maxTop, origTop + ((Number(pt.clientY) || sy) - sy)));
        toast.style.left = `${Math.round(latestLeft)}px`;
        toast.style.top = `${Math.round(latestTop)}px`;
        toast.style.right = 'auto';
        toast.style.bottom = 'auto';
      };
      const onUp = () => {
        if (typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('mousemove', onMove);
          doc.removeEventListener('mouseup', onUp);
          doc.removeEventListener('touchmove', onMove);
          doc.removeEventListener('touchend', onUp);
        }
        const st = getStorage(doc);
        if (st) {
          try { st.setItem(MB_TOAST_POS_KEY, JSON.stringify({ left: Math.round(latestLeft), top: Math.round(latestTop) })); } catch (e) { /* ignore */ }
        }
      };
      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('mousemove', onMove);
        doc.addEventListener('mouseup', onUp);
        doc.addEventListener('touchmove', onMove);
        doc.addEventListener('touchend', onUp);
      }
    };
    handle.onmousedown = onStart;
    handle.ontouchstart = onStart;
  }

  function syncShareToast(attachedViaFlag) {
    const doc = MB.doc || findHostDoc();
    if (!doc) return;
    MB.doc = doc;
    ensureMemoBookStyles(doc);
    syncChatBarShareBadge(MB.chatBtn);

    const active = loadMemoShare(host);
    const existingToast = (MB.toastEl && MB.toastEl.isConnected) ? MB.toastEl : doc.getElementById('__aw_memo_toast__');

    if (!active || !active.active || !active.name) {
      MB.toastDismissed = false;
      MB.lastShareBlob = null;
      MB.lastSharePreviewUrl = '';
      MB.lastShareDownloadName = '';
      if (existingToast && MB.toastKind === 'share') {
        existingToast.style.display = 'none';
        MB.toastKind = '';
      }
      return;
    }

    if (MB.toastDismissed) {
      if (existingToast && MB.toastKind === 'share') existingToast.style.display = 'none';
      return;
    }

    let toast = existingToast;
    if (!toast) {
      toast = doc.createElement('div');
      toast.id = '__aw_memo_toast__';
      toast.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(toast);
    }
    MB.toastEl = toast;
    MB.toastKind = 'share';
    if (MB.toastTimer) {
      clearTimeout(MB.toastTimer);
      MB.toastTimer = null;
    }
    syncThemeTo(toast, doc);
    applySavedToastPosition(toast, doc);

    const isImg = active.mode === 'image';
    const stamp = [active.firstAt, active.region, active.groupName].filter(Boolean).join(' · ');
    const stats = estimateShareTextStats(active.noteText, active.name, stamp);
    const msg = isImg
      ? (attachedViaFlag === false
        ? `📸 已启用「${active.name}」（快照+防遮挡文字，约260~990 + ${stats.totalImgCompanionTokens} Tokens），若未自动上栏可点💾手动挂入`
        : `📸 已启用「${active.name}」（快照+完整文字 · 图片约260~990 + 文字${stats.totalImgCompanionTokens} Tokens），下轮发消息自动递给角色看`)
      : `📨 已启用「${active.name}」（纯文字 ${stats.charCount}字 · 约${stats.totalTextModeTokens} Tokens），下轮发消息自动递给角色看`;
    const thumbHtml = isImg && MB.lastSharePreviewUrl
      ? `<img src="${escMb(MB.lastSharePreviewUrl)}" alt="快照预览" style="width:34px;height:44px;object-fit:cover;border-radius:4px;border:1px solid rgba(255,255,255,0.28);flex-shrink:0">`
      : '';
    const dlHtml = isImg && MB.lastShareBlob
      ? `<button type="button" class="aw-mb-action-link" data-aw-mt-dl="1">💾 保存快照</button>`
      : '';

    toast.innerHTML = `<div class="aw-mb-toast-drag" data-aw-mt-drag="1" title="按住此处自由拖动悬浮窗，避免遮挡输入栏">
        <span>⋮⋮ 拖动位置 · 下轮手账递送常驻提醒</span>
        <button type="button" style="background:transparent;border:none;cursor:pointer;opacity:0.7;color:inherit;font-size:12px;padding:0 2px" data-aw-mt-close="1" title="仅收起此提示窗（仍保持已启用，点📓✦可随时查看）">✕</button>
      </div>
      <div class="aw-mb-toast-body">
        ${thumbHtml}
        <span style="line-height:1.45">${escMb(msg)}<br><i style="opacity:0.78">（记得在故事里铺垫一下翻开手账递过去哦~）</i></span>
      </div>
      <div class="aw-mb-toast-actions">
        ${dlHtml}
        <button type="button" class="aw-mb-action-link" data-aw-mt-reopen="1">回手账</button>
        <button type="button" class="aw-mb-action-link aw-mb-action-link--share" data-aw-mt-cancel="1" title="彻底关闭本轮手账递送，不向AI发送此页">取消启用</button>
      </div>`;
    toast.style.display = 'flex';

    wireToastDrag(toast, toast.querySelector('[data-aw-mt-drag]'), doc);
    const dlBtn = toast.querySelector('[data-aw-mt-dl]');
    if (dlBtn && MB.lastShareBlob) {
      dlBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        triggerDownloadFile(MB.lastShareDownloadName || '手账快照.png', MB.lastShareBlob, 'image/png');
      };
    }
    const reopenBtn = toast.querySelector('[data-aw-mt-reopen]');
    if (reopenBtn) {
      reopenBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        openBook(active.name);
      };
    }
    const cancelBtn = toast.querySelector('[data-aw-mt-cancel]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        clearMemoShare(host);
        MB.toastDismissed = false;
        if (typeof opts.onMemoShareChanged === 'function') opts.onMemoShareChanged();
        syncShareToast();
        if (MB.open) renderBook();
      };
    }
    const closeBtn = toast.querySelector('[data-aw-mt-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        MB.toastDismissed = true;
        toast.style.display = 'none';
      };
    }
  }

  function setPurpleGlow(on) {
    MB.hasPurpleGlow = Boolean(on);
    syncChatBarShareBadge(MB.chatBtn);
  }

  function notifyNewUnlock(names, grantedPages) {
    if (!isEnabled()) return;
    const hasHits = Array.isArray(names) && names.length > 0;
    const hasPages = Array.isArray(grantedPages) && grantedPages.length > 0;
    if (!hasHits && !hasPages) return;
    // Never auto-open the diary or pop blocking unlock toasts; calmly light up the bottom-left purple peeking-paper icon!
    setPurpleGlow(true);
  }

  function refresh() {
    MB.doc = MB.doc || findHostDoc();
    if (!MB.doc) return;
    ensureMemoBookStyles(MB.doc);
    ensureChatBarBtn();
    if (!isEnabled()) {
      closeBook();
      if (MB.toastEl) MB.toastEl.style.display = 'none';
    } else {
      syncShareToast();
      if (MB.open) renderBook();
    }
  }

  function start() {
    refresh();
    const tick = () => {
      if (MB.destroyed) return;
      if (isEnabled() && (!MB.chatBtn || !MB.chatBtn.isConnected)) {
        MB.doc = findHostDoc();
        ensureChatBarBtn();
      }
      MB.pollTimer = setTimeout(tick, 1800);
    };
    MB.pollTimer = setTimeout(tick, 1800);
  }

  function destroy() {
    MB.destroyed = true;
    if (MB.pollTimer) clearTimeout(MB.pollTimer);
    if (MB.toastTimer) clearTimeout(MB.toastTimer);
    closeBook();
    if (MB.chatBtn && typeof MB.chatBtn.remove === 'function') MB.chatBtn.remove();
  }

  return {
    MB,
    start,
    refresh,
    openBook,
    closeBook,
    notifyNewUnlock,
    setPurpleGlow,
    destroy
  };
}

// ---- textFloat.js ----
// Chat Message Lore Highlighter, Daoyuan-Style Instant Popover & Centered HD Lightbox
// DOM-safe TreeWalker highlighting inside visible AI .mes_text nodes without regex collisions.
const TF_STYLE_VER = '1.5.6-creature-polish-v2' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');
const TF_STYLE_ID = '__astaria_text_float_css__';
const TF_DEBUG_PREFIX = '[AstariaWeather][TF-DBG]';
const TF_DEBUG_INTERVAL = 4000;
const TF_DEBUG_DOC_LIMIT = 30;
const TF_DEBUG_SHADOW_LIMIT = 2000;
const TF_DEBUG_TERMS = ['魔力涨潮', '彩影之夜'];
const TF_PREFS_KEY = '__astaria_weather_tf_prefs__';
const TF_THEME_CACHE_KEY = '__astaria_weather_theme_cache__';

const TF_TIER_LABELS = {
  region: '大区',
  celestial: '星穹',
  micro: '微观',
  mana: '魔力',
  grace: '神恩',
  sovereign: '尊位',
  disaster: '灾厄'
};

const SKIP_TAGS = new Set([
  'CODE', 'PRE', 'DETAILS', 'SUMMARY', 'SCRIPT', 'STYLE', 'NOSCRIPT',
  'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'BUTTON', 'A', 'SVG', 'CANVAS', 'IMG'
]);
const SKIP_CLASSES = new Set([
  'mes_reasoning', 'mes_reasoning_edit', 'reasoning', 'cot', 'cot-box',
  'thought', 'thoughts', 'thinking', 'analysis', 'analysis-box'
]);
const INLINE_TEXT_TAGS = new Set([
  'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I',
  'INS', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP',
  'TIME', 'U', 'VAR'
]);

function escTf(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function distillBrief(entry) {
  if (!entry) return '';
  const content = String(entry.content || '');
  const mScene = /(?:^|\n)\s*景象\s*[:：]\s*([\s\S]*?)(?=\n\s*[^\s：:]{2,12}\s*[:：]|$)/m.exec(content);
  const sceneText = mScene && mScene[1] ? mScene[1].trim().replace(/^["“]|["”]$/g, '') : '';
  if (sceneText) return sceneText;
  const mQuote = /(?:^|\n)\s*(?:旅人手记|星象纪要|灾厄纪要|预报简介|地图简介)\s*[:：]\s*([\s\S]*?)(?=\n\s*[^\s：:]{2,12}\s*[:：]|$)/m.exec(content);
  const quoteText = mQuote && mQuote[1] ? mQuote[1].trim().replace(/^["“]|["”]$/g, '') : '';
  if (quoteText) return quoteText;
  if (entry.summary && !String(entry.summary).endsWith('…')) return String(entry.summary).trim();
  return content.trim() || String(entry.summary || `${entry.name}已显现。`);
}

function formatLoreJournalHtml(entry, themeId) {
  if (!entry) return '';
  const theme = themeId || 'journal';
  const raw = String(entry.content || '').replace(/<%#[\s\S]*?%>/g, '').trim();
  if (theme === 'minimal') {
    return `<div class="aw-mj-para">${escTf(raw || distillBrief(entry) || '暂无详细记述。')}</div>`;
  }
  const sections = [];
  let cur = null;
  raw.split(/\r?\n/).forEach((orig, idx) => {
    const line = orig.trim();
    if (!line) return;
    if (idx === 0 && /^[^：:]{2,18}[-—][^：:]{1,24}[：:]\s*$/.test(line)) return;
    if (idx === 0 && entry.name && line.replace(/[：:]\s*$/, '').endsWith(entry.name)) return;
    const kv = /^([^\s：:]{2,12})[：:]\s*(.*)$/.exec(line);
    if (kv) {
      cur = { key: kv[1].trim(), lines: kv[2] ? [kv[2]] : [] };
      sections.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    } else {
      cur = { key: '', lines: [line] };
      sections.push(cur);
    }
  });

  if (!sections.length) {
    return `<div class="aw-mj-sec"><div class="aw-mj-lbl">☀ 景象</div><div style="white-space:pre-wrap">${escTf(distillBrief(entry) || '暂无详细记述。')}</div></div>`;
  }

  const QUOTE_KEYS = /^(?:旅人手记|星象纪要|灾厄纪要|纪要|手记)$/;
  const META_KEYS = /^(?:天象层级|气象层级|气象图标|图标|预报简介|地图简介|常见地带|显现地带|时令倾向|出现条件|触发倾向|源头|交融源头|触发与门槛|灾厄门槛|门槛)$/;
  const HOOK_KEYS = /^(?:旅途钩子|观测影响|余韵|交互提示)$/;
  let h = theme === 'parchment' ? '<div class="aw-mj-scroll-div">══ ✦ ══</div>' : '';
  const metaRows = [];
  const flushMeta = () => {
    if (!metaRows.length) return;
    if (theme === 'archive') {
      h += '<table class="aw-mj-table">';
      metaRows.forEach(m => {
        h += `<tr><th>${escTf(m.key)}</th><td style="white-space:pre-wrap">${escTf(m.text)}</td></tr>`;
      });
      h += '</table>';
    } else {
      h += '<div class="aw-mj-meta">';
      metaRows.forEach(m => {
        h += `<div><span class="aw-mj-chip">${escTf(m.key)}</span><span style="white-space:pre-wrap">${escTf(m.text)}</span></div>`;
      });
      h += '</div>';
    }
    metaRows.length = 0;
  };

  sections.forEach(sec => {
    if (/^(?:图鉴配图|配图|插图|图片|气象图标|图标)$/.test(sec.key)) return;
    const text = sec.lines.join('\n').trim();
    if (!text && !sec.key) return;
    if (META_KEYS.test(sec.key)) {
      metaRows.push({ key: sec.key, text });
      return;
    }
    flushMeta();
    if (QUOTE_KEYS.test(sec.key)) {
      h += `<div class="aw-mj-quote"><div class="aw-mj-lbl">✦ ${escTf(sec.key)}</div><div style="white-space:pre-wrap">${escTf(text)}</div></div>`;
    } else if (HOOK_KEYS.test(sec.key)) {
      h += `<div class="aw-mj-hook"><div class="aw-mj-lbl">⚑ ${escTf(sec.key)}</div><div style="white-space:pre-wrap">${escTf(text)}</div></div>`;
    } else if (sec.key) {
      const icon = sec.key === '景象' ? '☀ ' : '◈ ';
      h += `<div class="aw-mj-sec"><div class="aw-mj-lbl">${icon}${escTf(sec.key)}</div><div style="white-space:pre-wrap">${escTf(text)}</div></div>`;
    } else {
      h += `<div class="aw-mj-sec" style="white-space:pre-wrap">${escTf(text)}</div>`;
    }
  });
  flushMeta();
  return h;
}

function isNodeSkipped(node, stopRoot) {
  let cur = node;
  let guard = 0;
  // The message wrapper may carry a reasoning state class even when its prose should be scanned.
  while (cur && cur !== stopRoot && guard++ < 24) {
    if (cur.nodeType === 1) {
      const tag = String(cur.tagName || '').toUpperCase();
      if (SKIP_TAGS.has(tag)) return true;
      if (cur.id === '__aw_text_popover__' || cur.id === '__aw_mini_codex__' || cur.id === '__aw_lightbox__') return true;
      if (cur.classList && typeof cur.classList.contains === 'function' &&
        (cur.classList.contains('aw-lore-term') || Array.from(SKIP_CLASSES).some(c => cur.classList.contains(c)))) return true;
      if (typeof cur.getAttribute === 'function' && cur.getAttribute('data-aw-ignore') != null) return true;
    }
    cur = cur.parentElement || cur.parentNode;
  }
  return false;
}

function collectTextNodes(root, doc) {
  const out = [];
  if (!root) return out;
  if (doc && typeof doc.createTreeWalker === 'function') {
    try {
      const SHOW_TEXT = (doc.defaultView && doc.defaultView.NodeFilter && doc.defaultView.NodeFilter.SHOW_TEXT) || 4;
      const walker = doc.createTreeWalker(root, SHOW_TEXT, null);
      let n;
      while ((n = walker.nextNode())) {
        if (n.nodeValue && n.nodeValue.trim() && !isNodeSkipped(n.parentNode || n.parentElement, root)) {
          out.push(n);
        }
      }
      return out;
    } catch (e) { /* fallback to recursive walk */ }
  }
  const walk = (el) => {
    if (!el) return;
    if (el.nodeType === 3) {
      if (el.nodeValue && el.nodeValue.trim()) out.push(el);
      return;
    }
    if (el !== root && el.nodeType === 1 && isNodeSkipped(el, root)) return;
    const ch = el.childNodes || el.children || [];
    for (let i = 0; i < ch.length; i++) walk(ch[i]);
  };
  walk(root);
  return out;
}

function scanInlineRuns(root, names, pair, choose) {
  let text = '';
  const nodes = [];

  const flush = () => {
    if (nodes.length > 1 && text.includes(pair.open) && text.includes(pair.close)) {
      let index = 0;
      for (const match of findBracketedLoreTerms(text, names, pair.raw)) {
        const { term, start, end } = match;
        const bracketStart = start - pair.open.length;
        const bracketEnd = end + pair.close.length;
        // The fallback only matches the exact enclosure and wraps terms contained in one node.
        if (bracketStart < 0 || !text.startsWith(pair.open, bracketStart) || !text.startsWith(pair.close, end)) continue;
        while (index < nodes.length && start >= nodes[index].end) index++;
        const part = nodes[index];
        if (!part || end > part.end || (bracketStart >= part.start && bracketEnd <= part.end)) continue;
        choose(part.node, { term, start: start - part.start, end: end - part.start });
      }
    }
    text = '';
    nodes.length = 0;
  };

  const walk = (node) => {
    if (node.nodeType === 3 && node.nodeValue) {
      const start = text.length;
      text += node.nodeValue;
      nodes.push({ node, start, end: text.length });
    } else if (node.nodeType === 1) {
      if (node !== root && isNodeSkipped(node, root)) {
        flush();
        return;
      }
      const boundary = !INLINE_TEXT_TAGS.has(String(node.tagName || '').toUpperCase());
      if (boundary) flush();
      for (const child of (node.childNodes || [])) walk(child);
      if (boundary) flush();
    }
  };

  walk(root);
  flush();
}

function ensureTextFloatStyles(doc) {
  if (!doc) return;
  const prev = doc.getElementById(TF_STYLE_ID);
  if (prev && prev.getAttribute && prev.getAttribute('data-aw-tf-ver') === TF_STYLE_VER) return 'reused';
  const st = prev || doc.createElement('style');
  st.id = TF_STYLE_ID;
  if (typeof st.setAttribute === 'function') st.setAttribute('data-aw-tf-ver', TF_STYLE_VER);
  st.textContent = `
    .aw-lore-term {
      border-bottom: 1.5px dashed color-mix(in srgb, var(--theme-primary-bg, #b45309) 72%, transparent);
      text-decoration: none;
      cursor: pointer;
      border-radius: 2px;
      padding: 0 1px;
      background: color-mix(in srgb, var(--theme-primary-bg, #d97706) 8%, transparent);
      box-shadow: 0 1px 0 color-mix(in srgb, var(--theme-primary-bg, #d97706) 22%, transparent);
      transition: background 0.16s ease, border-color 0.16s ease;
    }
    .aw-lore-term:hover, .aw-lore-term:focus-visible {
      background: color-mix(in srgb, var(--theme-primary-bg, #d97706) 17%, transparent);
      border-bottom-style: solid;
      outline: none;
    }
    #__aw_text_popover__ {
      position: fixed;
      z-index: 99990;
      --aw-float-fs: 15px;
      width: min(var(--aw-pop-w, 268px), calc(100vw - 20px));
      max-height: min(var(--aw-pop-mh, 300px), calc(100vh - 24px));
      overflow-y: auto;
      pointer-events: auto;
      display: none;
      border-radius: 10px;
      padding: 11px 13px 15px;
      border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.55));
      background: var(--theme-card-bg, rgba(248, 241, 226, 0.97));
      color: var(--theme-text-primary, #2b2015);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif));
      font-size: var(--aw-float-fs, 15px);
      line-height: 1.65;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      backdrop-filter: blur(8px);
      box-sizing: border-box;
    }
    #__aw_text_popover__.aw-tf--resizing, #__aw_mini_codex__.aw-tf--resizing {
      user-select: none;
    }
    #__aw_text_popover__ *, #__aw_mini_codex__ * {
      font-family: inherit;
    }
    .aw-tf-resize-grip {
      position: sticky;
      float: right;
      bottom: 2px;
      width: 15px;
      height: 15px;
      margin-top: 2px;
      margin-right: -4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: nwse-resize;
      font-size: 10px;
      line-height: 1;
      opacity: 0.55;
      color: var(--theme-text-muted, #7d6b56);
      border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      border-bottom-right-radius: 4px;
      touch-action: none;
      user-select: none;
    }
    .aw-tf-resize-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #967238); }
    .aw-pop-head {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding-bottom: 6px; margin-bottom: 6px;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
    }
    .aw-pop-title {
      display: inline-flex; align-items: center; gap: 5px;
      font-weight: 800; font-size: calc(var(--aw-float-fs, 15px) + 1px); min-width: 0;
      color: var(--theme-text-primary, #2b2015);
    }
    .aw-pop-pills {
      display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0;
    }
    .aw-pop-pill {
      padding: 2px 7px; border-radius: 999px; font-size: calc(var(--aw-float-fs, 15px) - 3.5px); font-weight: 700;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
      background: var(--theme-surface-muted, rgba(160, 130, 90, 0.14));
      color: var(--theme-text-secondary, #5a4632);
      white-space: nowrap;
    }
    .aw-pop-pill--unlocked {
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 14%, transparent);
      border-color: color-mix(in srgb, var(--theme-primary-bg, #967238) 42%, transparent);
      color: var(--theme-primary-bg, #967238);
    }
    .aw-pop-pill--jump { cursor: pointer; }
    .aw-pop-pill--jump:hover { filter: brightness(1.08); }
    .aw-pop-body {
      font-size: var(--aw-float-fs, 15px); line-height: 1.65; white-space: pre-wrap;
      color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-pop-img-wrap {
      margin-top: 7px; border-radius: 7px; overflow: hidden; position: relative;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
      background: var(--theme-surface-muted, rgba(0, 0, 0, 0.08));
      cursor: pointer;
    }
    .aw-pop-img {
      display: block; width: 100%; max-height: 128px; object-fit: cover;
      transition: transform 0.22s ease;
    }
    .aw-pop-img-wrap:not(.aw-pop-img-wrap--creature):hover .aw-pop-img { transform: scale(1.03); }
    .aw-pop-img-wrap--creature { background: #f3ead9; }
    .aw-pop-img-wrap--creature .aw-pop-img--contain { object-fit: contain; max-height: 148px; transform: none; }
    .aw-pop-img-wrap--silhouette { cursor: default; }
    .aw-pop-img--silhouette { filter: brightness(0) drop-shadow(0 1px 2px rgba(255,255,255,0.22)); }
    .aw-pop-img-hint {
      position: absolute; right: 5px; bottom: 4px;
      padding: 1px 6px; border-radius: 999px; font-size: 9.5px;
      background: rgba(15, 18, 28, 0.68); color: #f8fafc;
      pointer-events: none;
    }
    .aw-pop-close {
      background: transparent; border: none; padding: 0 4px; cursor: pointer;
      color: var(--theme-text-muted, #7d6b56); font-size: 14px; line-height: 1;
    }
    #__aw_mini_codex__ {
      position: fixed;
      z-index: 99992;
      --aw-float-fs: 15px;
      width: min(var(--aw-mini-w, 460px), calc(100vw - 20px));
      height: min(var(--aw-mini-h, 360px), calc(100vh - 24px));
      display: none;
      flex-direction: column;
      border-radius: 11px;
      border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.58));
      background: var(--theme-card-bg, rgba(248, 241, 226, 0.98));
      color: var(--theme-text-primary, #2b2015);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif));
      font-size: calc(var(--aw-float-fs, 15px) - 1px);
      line-height: 1.6;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.36);
      backdrop-filter: blur(8px);
      overflow: hidden;
      box-sizing: border-box;
      pointer-events: auto;
    }
    .aw-mini-head {
      display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      padding: 7px 10px;
      border-bottom: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 70%, transparent);
    }
    .aw-mini-filters {
      display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
      padding: 6px 10px;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
    }
    .aw-mini-search {
      min-width: 110px; width: 130px; padding: 3px 7px; border-radius: 999px; font-size: 11px;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      background: var(--theme-window-bg, rgba(255,255,255,0.65));
      color: var(--theme-text-primary, #2b2015);
      outline: none;
    }
    .aw-mini-chip {
      padding: 2px 7px; border-radius: 999px; font-size: 10px; cursor: pointer;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
      background: transparent; color: var(--theme-text-secondary, #5a4632);
    }
    .aw-mini-chip--on {
      background: var(--theme-primary-bg, #967238); color: var(--theme-primary-text, #fffaf0);
      border-color: var(--theme-primary-bg, #967238); font-weight: 700;
    }
    .aw-mini-body {
      flex: 1; min-height: 0; display: flex; position: relative;
    }
    .aw-mini-body--stack { flex-direction: column; }
    .aw-mini-list {
      width: 38%; min-width: 124px; overflow-y: auto; padding: 6px;
      border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
    }
    .aw-mini-body--stack .aw-mini-list {
      width: 100%; max-height: 112px; border-right: none;
      border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
    }
    .aw-mini-item {
      display: flex; align-items: center; justify-content: space-between; gap: 5px;
      padding: 5px 7px; margin-bottom: 4px; border-radius: 7px; cursor: pointer;
      font-size: 11px; color: var(--theme-text-primary, #2b2015);
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.08)) 60%, transparent);
    }
    .aw-mini-item:hover { background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.16)) 75%, transparent); }
    .aw-mini-item--sel {
      border-color: var(--theme-primary-bg, #967238);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--theme-primary-bg, #967238) 36%, transparent);
      font-weight: 700;
    }
    .aw-mini-item--locked { opacity: 0.72; }
    .aw-mini-detail {
      flex: 1; min-width: 0; overflow-y: auto; padding: 9px 12px 18px;
    }
    .aw-mj-meta {
      margin-top: 7px; padding: 6px 8px; border-radius: 8px; display: flex; flex-direction: column; gap: 3px;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.06)) 65%, transparent);
      font-size: 10.5px; line-height: 1.5; color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-mj-chip {
      display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 9.5px; font-weight: 700; margin-right: 4px;
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 13%, transparent);
      color: var(--theme-primary-bg, #967238);
    }
    .aw-mj-quote {
      margin-top: 7px; padding: 7px 9px; border-radius: 8px; font-style: italic; font-size: 11px; line-height: 1.6;
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.12)) 80%, transparent);
      border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #967238) 70%, transparent);
      color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-mj-sec {
      margin-top: 7px; padding: 6px 8px; border-radius: 8px; font-size: 11px; line-height: 1.62;
      border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-mj-hook {
      margin-top: 7px; padding: 6px 8px; border-radius: 8px; font-size: 10.8px; line-height: 1.58;
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 8%, transparent);
      border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #967238) 24%, transparent);
      color: var(--theme-text-secondary, #4b3a28);
    }
    .aw-mj-lbl {
      font-size: 10px; font-weight: 800; letter-spacing: 0.4px;
      color: var(--theme-primary-bg, #967238); margin-bottom: 2px;
    }
    .aw-mini-detail--parchment {
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(190, 155, 100, 0.12)) 55%, transparent);
    }
    .aw-mini-detail--parchment .aw-mj-quote {
      border-left: 2px double var(--theme-primary-bg, #967238);
      border-right: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      border-radius: 2px; font-style: normal;
    }
    .aw-mini-detail--parchment .aw-mj-sec, .aw-mini-detail--parchment .aw-mj-meta {
      border-style: double; border-width: 3px; border-radius: 4px;
    }
    .aw-mj-scroll-div {
      text-align: center; font-size: 10px; letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0;
    }
    .aw-mj-table {
      width: 100%; border-collapse: collapse; margin-top: 7px; font-size: 10.5px;
      border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
    }
    .aw-mj-table th, .aw-mj-table td {
      padding: 4px 6px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
      vertical-align: top; text-align: left;
    }
    .aw-mj-table th {
      width: 68px; font-weight: 700; color: var(--theme-primary-bg, #967238);
      background: color-mix(in srgb, var(--theme-primary-bg, #967238) 8%, transparent);
    }
    .aw-mj-para {
      white-space: pre-wrap; line-height: 1.68; font-size: 11px; margin-top: 6px;
      padding: 7px 9px; border-radius: 6px;
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(160, 130, 90, 0.08)) 65%, transparent);
    }
    .aw-mini-foot-grip {
      position: absolute; right: 5px; bottom: 5px; z-index: 3;
      width: 15px; height: 15px; display: flex; align-items: center; justify-content: center;
      cursor: nwse-resize; font-size: 10px; line-height: 1; opacity: 0.6;
      color: var(--theme-text-muted, #7d6b56);
      border-right: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      border-bottom: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      border-bottom-right-radius: 4px; touch-action: none; user-select: none;
    }
    .aw-mini-foot-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #967238); }
    #__aw_lightbox__ {
      position: fixed; inset: 0; z-index: 99998;
      display: none; align-items: center; justify-content: center; flex-direction: column; gap: 10px;
      padding: 18px;
      background: rgba(8, 10, 18, 0.80);
      backdrop-filter: blur(5px);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif));
      pointer-events: auto;
    }
    .aw-lb-card {
      position: relative; max-width: min(92vw, 880px); max-height: 88vh;
      display: flex; flex-direction: column; align-items: center; gap: 8px;
      padding: 10px; border-radius: 12px;
      border: 1px solid var(--theme-card-border, rgba(214, 178, 114, 0.45));
      background: var(--theme-window-bg, var(--theme-card-bg, rgba(24, 22, 20, 0.94)));
      color: var(--theme-text-primary, #f5efe4);
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
    }
    .aw-lb-img {
      max-width: 100%; max-height: 76vh; object-fit: contain; border-radius: 8px; display: block;
    }
    .aw-lb-cap {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%;
      font-size: 12px; font-weight: 700; padding: 2px 4px;
    }
    .aw-lb-close {
      padding: 3px 9px; border-radius: 6px; cursor: pointer; font-size: 11.5px;
      border: 1px solid var(--theme-card-border, rgba(214, 178, 114, 0.45));
      background: transparent; color: var(--theme-text-primary, #f5efe4);
    }
  `;
  if (!prev) (doc.head || doc.documentElement).appendChild(st);
  return prev ? 'updated' : 'injected';
}

function debugDescribeElement(el) {
  return el ? {
    tag: String(el.tagName || '').slice(0, 80),
    id: String(el.id || '').slice(0, 100),
    class: String((typeof el.getAttribute === 'function' && el.getAttribute('class')) || '').slice(0, 160)
  } : null;
}

function debugDocHref(doc) {
  try { return String(doc.URL || (doc.location && doc.location.href) || '').slice(0, 512); }
  catch (e) { return ''; }
}

function debugSelectorCount(scope, selector) {
  if (!scope) return null;
  try { return scope.querySelectorAll(selector).length; }
  catch (e) { return null; }
}

function debugAlternativeStructures(doc) {
  const selectors = ['[mesid]', '.mes', '.chat-message', '[role="log"]', 'iframe', 'iframe:not([src]), iframe[srcdoc]'];
  const counts = Object.fromEntries(selectors.map(selector => [selector, debugSelectorCount(doc, selector)]));
  const shadow = { visitedElements: 0, openRoots: 0, mesTextCount: 0, samples: [], truncated: false };
  // Follow open roots and cap the walk independently of the size of the chat.
  const pending = [];
  let el = doc.documentElement;
  while (el && shadow.visitedElements < TF_DEBUG_SHADOW_LIMIT) {
    shadow.visitedElements++;
    const root = el.shadowRoot;
    if (root) {
      const mesTextCount = debugSelectorCount(root, '.mes_text');
      shadow.openRoots++;
      shadow.mesTextCount += mesTextCount || 0;
      if (shadow.samples.length < 5) shadow.samples.push({ host: debugDescribeElement(el), mesTextCount });
    }
    if (el.nextElementSibling) pending.push(el.nextElementSibling);
    if (root && root.firstElementChild) pending.push(root.firstElementChild);
    el = el.firstElementChild || pending.pop();
  }
  shadow.truncated = Boolean(el);
  return { href: debugDocHref(doc), selectors: counts, shadow };
}

function formatCreatureImage(entry, concealed, surface) {
  if (!entry.imageUrl) return '';
  const css = surface === 'popover' ? 'aw-pop-img' : 'aw-codex-img';
  return `<div class="${css}-wrap ${css}-wrap--creature${concealed ? ` ${css}-wrap--silhouette` : ''}" data-aw-creature-image="1"${concealed ? '' : ' data-aw-creature-image-zoom="1" title="点击查看大图"'}>
    <img class="${css} ${css}--contain${concealed ? ` ${css}--silhouette` : ''}" src="${escTf(entry.imageUrl)}" alt="${concealed ? '' : escTf(entry.name)}"${concealed ? ' aria-hidden="true"' : ''} loading="lazy">${!concealed && surface === 'popover' ? '<span class="aw-pop-img-hint">点击看大图</span>' : ''}
  </div>`;
}

function bindCreatureImage(container, entry, doc, subtitle, onLightbox) {
  const wrap = container.querySelector('[data-aw-creature-image]');
  const img = container.querySelector('.aw-pop-img--contain, .aw-codex-img--contain');
  if (!wrap || !img) return;
  img.onerror = () => wrap.remove();
  if (img.complete && img.naturalWidth === 0) {
    img.onerror();
    return;
  }
  if (wrap.getAttribute('data-aw-creature-image-zoom') === '1') {
    wrap.onclick = ev => {
      ev.stopPropagation();
      const lightbox = openImageLightbox(doc, entry.imageUrl, entry.name, subtitle);
      lightbox?.setAttribute?.('data-aw-creature-lightbox', entry.codexId);
      onLightbox?.(lightbox);
    };
  }
}

function openImageLightbox(doc, imageUrl, title, subtitle) {
  if (!doc || !imageUrl) return null;
  ensureTextFloatStyles(doc);
  let lb = doc.getElementById('__aw_lightbox__');
  if (!lb) {
    lb = doc.createElement('div');
    lb.id = '__aw_lightbox__';
    (doc.body || doc.documentElement).appendChild(lb);
  }
  lb.removeAttribute?.('data-aw-creature-lightbox');
  lb.innerHTML = `<div class="aw-lb-card" data-aw-lb-card="1">
    <img class="aw-lb-img" src="${escTf(imageUrl)}" alt="${escTf(title || '天象配图')}">
    <div class="aw-lb-cap">
      <span>${escTf(title || '')}${subtitle ? ` · <span style="opacity:0.75;font-weight:500">${escTf(subtitle)}</span>` : ''}</span>
      <button type="button" class="aw-lb-close" data-aw-lb-close="1">关闭 ✕</button>
    </div>
  </div>`;
  lb.style.display = 'flex';

  const close = () => {
    lb.style.display = 'none';
    lb.innerHTML = '';
  };
  lb.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const tgt = ev && ev.target;
    if (tgt === lb || (tgt && tgt.getAttribute && tgt.getAttribute('data-aw-lb-close'))) {
      close();
    }
  };
  const img = lb.querySelector('.aw-lb-img');
  if (img) {
    img.onerror = () => {
      close();
    };
  }
  const btn = lb.querySelector('[data-aw-lb-close]');
  if (btn) {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      close();
    };
  }
  const card = lb.querySelector('[data-aw-lb-card]');
  if (card) {
    card.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    };
  }
  return lb;
}

function createTextFloatController(host, options) {
  const opts = options || {};
  const TF = {
    doc: null,
    chatRoot: null,
    observer: null,
    popover: null,
    miniCodex: null,
    miniOpen: false,
    miniSelectedName: '',
    miniUnlockHintName: '',
    miniFilterTier: 'all',
    miniFilterStatus: 'all',
    miniSearch: '',
    miniBrowseAll: false,
    activeTermEl: null,
    activeName: '',
    activeFromClick: false,
    activeCreatureProgress: null,
    creatureLightbox: null,
    closeTimer: null,
    scanTimer: null,
    pollTimer: null,
    mutating: false,
    resizing: false,
    destroyed: false,
    lastCatSig: '',
    compiledNames: [],
    docBound: false,
    prefs: {
      popWidth: 268,
      popMaxHeight: 0,
      miniWidth: 460,
      miniHeight: 360,
      fontSize: 15
    }
  };

  const debug = { discovery: null, style: null, observer: null, scan: null, click: null };
  let debugDiscoveryKey = '';
  let debugHadTarget = false;
  let debugMatcherVersion = 0;
  let debugLastScanState = '';
  let debugLastScanDetail = '';
  let debugLastScanLogAt = 0;
  let debugPopoverPosition = null;

  function debugLog(event, value, level = 'debug') {
    if (typeof console === 'undefined') return;
    const log = console[level] || console.log;
    if (typeof log === 'function') log.call(console, TF_DEBUG_PREFIX, event, value);
  }

  function getDebugReport() {
    return JSON.parse(JSON.stringify(debug));
  }

  function ensureStyle(targetChanged = false) {
    const doc = TF.doc;
    const action = ensureTextFloatStyles(doc);
    const style = doc.getElementById(TF_STYLE_ID);
    const parent = style && (style.parentElement || style.parentNode);
    const previous = debug.style;
    const snapshot = {
      id: TF_STYLE_ID,
      version: TF_STYLE_VER,
      href: debugDocHref(doc),
      isSameAsScriptDoc: typeof document !== 'undefined' && doc === document,
      parent: debugDescribeElement(parent),
      inHead: Boolean(parent && parent === doc.head)
    };
    if (targetChanged || action !== 'reused' || !previous ||
        Object.keys(snapshot).some(key => JSON.stringify(snapshot[key]) !== JSON.stringify(previous[key]))) {
      debug.style = { ...snapshot, action };
      debugLog('ensureStyle', debug.style);
    }
  }

  function getTfStorage() {
    try {
      if (host && host.localStorage && typeof host.localStorage.getItem === 'function') return host.localStorage;
      if (TF.doc && TF.doc.defaultView && TF.doc.defaultView.localStorage) return TF.doc.defaultView.localStorage;
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (e) { /* ignore */ }
    return null;
  }

  function clampFontSize(v) {
    const n = Number(v);
    if (!isFinite(n)) return 15;
    return Math.max(12, Math.min(22, Math.round(n)));
  }

  function resolveFontSize() {
    if (typeof opts.getFontSize === 'function') {
      const ext = opts.getFontSize();
      if (ext != null && isFinite(Number(ext))) return clampFontSize(ext);
    }
    return clampFontSize(TF.prefs.fontSize || 15);
  }

  function loadTfPrefs() {
    try {
      const st = getTfStorage();
      if (!st) return;
      const uiRaw = st.getItem('__astaria_weather_prefs__');
      if (uiRaw) {
        try {
          const uo = JSON.parse(uiRaw);
          if (uo && typeof uo.textFloatFontSize === 'number' && isFinite(uo.textFloatFontSize)) {
            TF.prefs.fontSize = clampFontSize(uo.textFloatFontSize);
          }
        } catch (e) { /* ignore */ }
      }
      const raw = st.getItem(TF_PREFS_KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (!o || typeof o !== 'object') return;
      if (typeof o.popWidth === 'number' && isFinite(o.popWidth)) {
        TF.prefs.popWidth = Math.max(210, Math.min(560, Math.round(o.popWidth)));
      }
      if (typeof o.popMaxHeight === 'number' && isFinite(o.popMaxHeight)) {
        TF.prefs.popMaxHeight = o.popMaxHeight <= 0 ? 0 : Math.max(120, Math.min(560, Math.round(o.popMaxHeight)));
      }
      if (typeof o.miniWidth === 'number' && isFinite(o.miniWidth)) {
        TF.prefs.miniWidth = Math.max(280, Math.min(760, Math.round(o.miniWidth)));
      }
      if (typeof o.miniHeight === 'number' && isFinite(o.miniHeight)) {
        TF.prefs.miniHeight = Math.max(220, Math.min(620, Math.round(o.miniHeight)));
      }
      if (typeof o.fontSize === 'number' && isFinite(o.fontSize)) {
        TF.prefs.fontSize = clampFontSize(o.fontSize);
      }
    } catch (e) { /* ignore */ }
  }

  function saveTfPrefs() {
    try {
      const st = getTfStorage();
      if (!st) return;
      st.setItem(TF_PREFS_KEY, JSON.stringify(TF.prefs));
    } catch (e) { /* ignore */ }
  }

  function applySizeVars(el, kind) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
    const fs = resolveFontSize();
    el.style.setProperty('--aw-float-fs', fs + 'px');
    if (kind === 'pop') {
      el.style.setProperty('--aw-pop-w', TF.prefs.popWidth + 'px');
      el.style.setProperty('--aw-pop-mh', TF.prefs.popMaxHeight > 0 ? TF.prefs.popMaxHeight + 'px' : '300px');
    } else if (kind === 'mini') {
      el.style.setProperty('--aw-mini-w', TF.prefs.miniWidth + 'px');
      el.style.setProperty('--aw-mini-h', TF.prefs.miniHeight + 'px');
    }
  }

  function setFontSize(nextFs) {
    TF.prefs.fontSize = clampFontSize(nextFs);
    saveTfPrefs();
    if (TF.popover) applySizeVars(TF.popover, 'pop');
    if (TF.miniCodex) applySizeVars(TF.miniCodex, 'mini');
    return TF.prefs.fontSize;
  }

  function wireCornerResize(gripEl, boxEl, kind) {
    if (!gripEl || !boxEl || !TF.doc) return;
    const doc = TF.doc;
    const startDrag = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.preventDefault) ev.preventDefault();
      cancelCloseTimer();
      TF.resizing = true;
      const pt = (ev && ev.touches && ev.touches[0]) || ev || {};
      const startX = Number(pt.clientX) || 0;
      const startY = Number(pt.clientY) || 0;
      const Win = doc.defaultView || host;
      const vw = (Win && Win.innerWidth) || 960;
      const vh = (Win && Win.innerHeight) || 720;
      const startW = (boxEl.offsetWidth && boxEl.offsetWidth > 60)
        ? boxEl.offsetWidth
        : (kind === 'mini' ? TF.prefs.miniWidth : TF.prefs.popWidth);
      const startH = (boxEl.offsetHeight && boxEl.offsetHeight > 60)
        ? boxEl.offsetHeight
        : (kind === 'mini' ? TF.prefs.miniHeight : (TF.prefs.popMaxHeight || 180));

      if (boxEl.classList && typeof boxEl.classList.add === 'function') {
        boxEl.classList.add('aw-tf--resizing');
      }

      const onMove = mv => {
        const mp = (mv && mv.touches && mv.touches[0]) || mv || {};
        const dx = (Number(mp.clientX) || startX) - startX;
        const dy = (Number(mp.clientY) || startY) - startY;
        if (kind === 'pop') {
          TF.prefs.popWidth = Math.max(210, Math.min(Math.min(560, vw - 20), Math.round(startW + dx)));
          TF.prefs.popMaxHeight = Math.max(120, Math.min(Math.min(560, vh - 24), Math.round(startH + dy)));
        } else {
          TF.prefs.miniWidth = Math.max(280, Math.min(Math.min(760, vw - 20), Math.round(startW + dx)));
          TF.prefs.miniHeight = Math.max(220, Math.min(Math.min(620, vh - 24), Math.round(startH + dy)));
          const bodyEl = boxEl.querySelector ? boxEl.querySelector('.aw-mini-body') : null;
          if (bodyEl && bodyEl.classList) {
            if (TF.prefs.miniWidth < 370) bodyEl.classList.add('aw-mini-body--stack');
            else bodyEl.classList.remove('aw-mini-body--stack');
          }
        }
        applySizeVars(boxEl, kind);
      };

      const onUp = () => {
        TF.resizing = false;
        if (boxEl.classList && typeof boxEl.classList.remove === 'function') {
          boxEl.classList.remove('aw-tf--resizing');
        }
        if (typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('mousemove', onMove);
          doc.removeEventListener('mouseup', onUp);
          doc.removeEventListener('touchmove', onMove);
          doc.removeEventListener('touchend', onUp);
        }
        saveTfPrefs();
      };

      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('mousemove', onMove);
        doc.addEventListener('mouseup', onUp);
        doc.addEventListener('touchmove', onMove);
        doc.addEventListener('touchend', onUp);
      }
    };

    gripEl.onmousedown = startDrag;
    gripEl.ontouchstart = startDrag;
  }

  function isEnabled() {
    return typeof opts.getEnabled === 'function' ? Boolean(opts.getEnabled()) : true;
  }

  function findChatDoc() {
    const wins = [];
    const seen = new Set();
    const skipped = new Set();
    let readableDocCount = 0;
    let found = null;
    const documents = [];
    const probeDocs = [];
    const pushW = w => {
      if (w && !seen.has(w)) {
        seen.add(w);
        wins.push(w);
      }
    };
    try { if (host.top) pushW(host.top); } catch (e) { skipped.add(host); }
    pushW(host);
    for (let i = 0; i < wins.length && i < 30; i++) {
      const w = wins[i];
      try {
        const fr = w.frames;
        if (!fr) continue;
        for (let k = 0; k < fr.length && k < 30; k++) pushW(fr[k]);
      } catch (e) { skipped.add(w); }
    }
    const scriptDoc = typeof document !== 'undefined' ? document : null;
    let selectedDoc = null;
    for (const w of wins) {
      try {
        const doc = w.document;
        if (!doc) continue;
        const chatEl = doc.querySelector('#chat');
        const mesEl = !found && !chatEl && doc.querySelector('.mes_text');
        readableDocCount++;
        const isSelected = !found && Boolean(chatEl || mesEl);
        const capture = documents.length < TF_DEBUG_DOC_LIMIT;
        const info = capture || isSelected ? {
          href: debugDocHref(doc),
          hasChatEl: Boolean(chatEl),
          mesTextCount: debugSelectorCount(doc, '.mes_text'),
          isSameAsScriptDoc: doc === scriptDoc
        } : null;
        if (capture) documents.push(info);
        if (probeDocs.length < 3 && !probeDocs.includes(doc)) probeDocs.push(doc);
        if (isSelected) {
          found = { doc, root: chatEl || doc.body || doc.documentElement };
          selectedDoc = info;
        }
      } catch (e) { skipped.add(w); }
    }
    const snapshot = {
      windowCount: wins.length,
      skippedWindowCount: skipped.size,
      readableDocCount,
      omittedDocCount: readableDocCount - documents.length,
      documents,
      selectedDoc,
      chatRoot: debugDescribeElement(found && found.root),
      error: found ? null : '未能定位到任何 #chat 或 .mes_text'
    };
    if (!found) {
      if (scriptDoc && !probeDocs.includes(scriptDoc)) probeDocs[2] = scriptDoc;
      snapshot.alternatives = probeDocs.filter(Boolean).map(debugAlternativeStructures);
    }
    const key = JSON.stringify(snapshot);
    const targetChanged = found && (!debugHadTarget || TF.doc !== found.doc || TF.chatRoot !== found.root);
    if (targetChanged || (!found && debugDiscoveryKey !== key)) {
      debugLog('findChatDoc', snapshot, found ? 'debug' : 'error');
    }
    debug.discovery = snapshot;
    debugDiscoveryKey = key;
    debugHadTarget = Boolean(found);
    return found;
  }

  function getEnabledCreatureState() {
    const state = typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null;
    return state && state.enabled ? state : null;
  }

  function buildCatalogMatcher() {
    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    const enabled = (cat && Array.isArray(cat.enabled)) ? cat.enabled : [];
    const creatures = getEnabledCreatureState();
    const creatureEntries = Array.isArray(creatures?.entries) ? creatures.entries : [];
    const bracketRaw = typeof opts.getWeatherBracket === 'function'
      ? (opts.getWeatherBracket() || DEFAULT_WEATHER_BRACKET)
      : DEFAULT_WEATHER_BRACKET;
    const bracket = parseBracketPair(bracketRaw);
    const validName = name => typeof name === 'string' && name.length >= 2;
    const weatherNames = new Set(enabled.map(e => e && e.name).filter(validName));
    const creatureNames = new Set(creatureEntries.filter(e => e && !e.disabled).map(e => e.name).filter(validName));
    // The same brackets mark both domains. Keep weather precedence for names already recognized there.
    for (const name of weatherNames) creatureNames.delete(name);
    const names = [...weatherNames, ...creatureNames].sort((a, b) => b.length - a.length);
    const sig = JSON.stringify([bracket.raw, names, [...creatureNames]]);
    const changed = sig !== TF.lastCatSig;
    if (changed) {
      TF.lastCatSig = sig;
      TF.compiledNames = names;
      debugMatcherVersion++;
    }
    return { sig, changed, names: TF.compiledNames, creatureNames, bracket, enabledCount: enabled.length };
  }

  function unwrapContainer(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const spans = Array.from(root.querySelectorAll('.aw-lore-term'));
    if (!spans.length) return;
    const doc = root.ownerDocument || TF.doc;
    TF.mutating = true;
    try {
      for (const sp of spans) {
        const parent = sp.parentNode || sp.parentElement;
        if (!parent || !doc || typeof doc.createTextNode !== 'function') continue;
        const txt = doc.createTextNode(sp.textContent || '');
        if (typeof parent.replaceChild === 'function') {
          parent.replaceChild(txt, sp);
        } else if (typeof sp.remove === 'function') {
          parent.insertBefore(txt, sp);
          sp.remove();
        }
        if (typeof parent.normalize === 'function') parent.normalize();
      }
    } finally {
      TF.mutating = false;
    }
  }

  function closeMiniCodex() {
    TF.miniOpen = false;
    if (TF.miniCodex) TF.miniCodex.style.display = 'none';
  }

  function clearAllHighlights() {
    const messages = new Set();
    for (const scope of [TF.chatRoot, TF.doc]) {
      if (!scope || typeof scope.querySelectorAll !== 'function') continue;
      for (const el of scope.querySelectorAll('.mes_text')) messages.add(el);
    }
    for (const el of messages) {
      delete el._awLoreSig;
      unwrapContainer(el);
    }
    closeMiniCodex();
    hidePopover(true);
    if (TF.doc) {
      const lb = TF.doc.getElementById('__aw_lightbox__');
      if (lb) lb.style.display = 'none';
    }
  }

  function cancelCloseTimer() {
    if (TF.closeTimer) {
      clearTimeout(TF.closeTimer);
      TF.closeTimer = null;
    }
  }

  function scheduleClosePopover() {
    if (TF.resizing || TF.miniOpen) return;
    cancelCloseTimer();
    TF.closeTimer = setTimeout(() => {
      if (TF.resizing || TF.miniOpen) return;
      hidePopover(true);
    }, 180);
  }

  function hidePopover(immediate) {
    if (!immediate) {
      scheduleClosePopover();
      return;
    }
    cancelCloseTimer();
    if (TF.popover) {
      TF.popover.style.display = 'none';
      if (TF.activeCreatureProgress) TF.popover.innerHTML = '';
    }
    TF.activeTermEl = null;
    TF.activeName = '';
    TF.activeFromClick = false;
    TF.activeCreatureProgress = null;
  }

  function positionPopover(termEl) {
    const pop = TF.popover;
    const doc = TF.doc;
    if (!pop || !termEl || !doc) return;
    const Win = doc.defaultView || host;
    const vw = (Win && Win.innerWidth) || 960;
    const vh = (Win && Win.innerHeight) || 720;
    const rect = typeof termEl.getBoundingClientRect === 'function'
      ? termEl.getBoundingClientRect()
      : { left: 100, top: 100, right: 160, bottom: 120, width: 60, height: 20 };

    const popW = Math.min(TF.prefs.popWidth || 268, vw - 20);
    const popH = (pop.offsetHeight && pop.offsetHeight > 20) ? pop.offsetHeight : 140;

    let left = rect.left;
    if (left + popW > vw - 10) left = Math.max(10, vw - popW - 10);
    if (left < 10) left = 10;

    let top = rect.bottom + 6;
    if (top + popH > vh - 10 && rect.top - popH - 6 >= 10) {
      top = rect.top - popH - 6;
    } else if (top + popH > vh - 10) {
      top = Math.max(10, vh - popH - 10);
    }

    const roundedLeft = Math.round(left);
    const roundedTop = Math.round(top);
    pop.style.left = roundedLeft + 'px';
    pop.style.top = roundedTop + 'px';
    debugPopoverPosition = {
      left: roundedLeft,
      top: roundedTop,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
    };
  }

  function positionMiniCodex(anchorEl) {
    const mc = TF.miniCodex;
    const doc = TF.doc;
    if (!mc || !doc) return;
    const Win = doc.defaultView || host;
    const vw = (Win && Win.innerWidth) || 960;
    const vh = (Win && Win.innerHeight) || 720;
    const mcW = Math.min(TF.prefs.miniWidth || 460, vw - 20);
    const mcH = Math.min(TF.prefs.miniHeight || 360, vh - 24);
    const refEl = (TF.popover && TF.popover.style.display === 'block' && TF.popover) || anchorEl;
    const rect = (refEl && typeof refEl.getBoundingClientRect === 'function')
      ? refEl.getBoundingClientRect()
      : { left: 40, right: 300, top: 80, bottom: 200 };

    let left = rect.right + 10;
    if (left + mcW > vw - 10) {
      left = rect.left - mcW - 10;
    }
    if (left < 10) {
      left = Math.max(10, Math.round((vw - mcW) / 2));
    }

    let top = rect.top;
    if (top + mcH > vh - 12) top = Math.max(12, vh - mcH - 12);
    if (top < 12) top = 12;

    mc.style.left = Math.round(left) + 'px';
    mc.style.top = Math.round(top) + 'px';
  }

  function getActiveCodexTheme() {
    try {
      if (typeof opts.getCodexTheme === 'function') {
        const t = opts.getCodexTheme();
        if (t === 'journal' || t === 'parchment' || t === 'archive' || t === 'minimal') return t;
      }
      const st = getTfStorage();
      if (st) {
        const raw = st.getItem('__astaria_weather_prefs__');
        if (raw) {
          const p = JSON.parse(raw);
          if (p && (p.codexTheme === 'journal' || p.codexTheme === 'parchment' || p.codexTheme === 'archive' || p.codexTheme === 'minimal')) {
            return p.codexTheme;
          }
        }
      }
    } catch (e) { /* ignore */ }
    return 'journal';
  }

  function findThemeSourceEl() {
    const tryDoc = d => {
      try {
        if (!d || !d.defaultView || typeof d.defaultView.getComputedStyle !== 'function') return null;
        const m = d.querySelector && d.querySelector('[data-page="map"]');
        if (m) return { win: d.defaultView, el: m };
        const cand = d.body || d.documentElement;
        if (cand && d.defaultView.getComputedStyle(cand).getPropertyValue('--theme-primary-bg').trim()) {
          return { win: d.defaultView, el: cand };
        }
      } catch (e) { /* ignore */ }
      return null;
    };
    const explicitDoc = typeof opts.getThemeDoc === 'function' ? opts.getThemeDoc() : null;
    const hit1 = tryDoc(explicitDoc);
    if (hit1) return hit1;
    try {
      const topW = host.top || host;
      const hitTop = tryDoc(topW && topW.document);
      if (hitTop) return hitTop;
      const fr = topW && topW.frames;
      if (fr) {
        for (let i = 0; i < fr.length && i < 30; i++) {
          const hitFr = tryDoc(fr[i] && fr[i].document);
          if (hitFr) return hitFr;
        }
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function syncThemeVarsTo(el) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
    const vars = [
      '--theme-card-bg', '--theme-card-border', '--theme-text-primary',
      '--theme-text-secondary', '--theme-text-muted', '--theme-primary-bg',
      '--theme-primary-text', '--theme-surface-muted', '--theme-window-bg'
    ];
    try {
      const tfWin = TF.doc && TF.doc.defaultView;
      if (tfWin && typeof tfWin.getComputedStyle === 'function') {
        const fontSrc = TF.chatRoot || TF.doc.body || TF.doc.documentElement;
        if (fontSrc) {
          const cf = tfWin.getComputedStyle(fontSrc).fontFamily;
          if (cf && String(cf).trim()) {
            el.style.setProperty('--aw-chat-font', String(cf).trim());
          }
        }
      }

      // 1. Apply cached card theme immediately so there is zero red/default flash on first paint
      const st = getTfStorage();
      if (st) {
        try {
          const rawC = st.getItem(TF_THEME_CACHE_KEY);
          if (rawC) {
            const cached = JSON.parse(rawC);
            if (cached && typeof cached === 'object') {
              for (const v of vars) {
                if (cached[v]) el.style.setProperty(v, String(cached[v]));
              }
            }
          }
        } catch (e) { /* ignore */ }
      }

      // 2. Read live card theme variables from [data-page="map"] or status iframe and refresh cache
      const src = findThemeSourceEl();
      if (src) {
        const cs = src.win.getComputedStyle(src.el);
        const captured = {};
        for (const v of vars) {
          const val = cs.getPropertyValue(v).trim();
          if (val) {
            el.style.setProperty(v, val);
            captured[v] = val;
          }
        }
        if (st && Object.keys(captured).length) {
          try { st.setItem(TF_THEME_CACHE_KEY, JSON.stringify(captured)); } catch (e) { /* ignore */ }
        }
        return;
      }

      // 3. Fallback to SillyTavern's native frontend theme CSS vars (--SmartTheme*) if no status card exists
      if (tfWin && typeof tfWin.getComputedStyle === 'function' && (TF.doc.body || TF.doc.documentElement)) {
        const rootCs = tfWin.getComputedStyle(TF.doc.documentElement || TF.doc.body);
        const pairs = [
          ['--theme-card-bg', '--SmartThemeBlurTintColor'],
          ['--theme-text-primary', '--SmartThemeBodyColor'],
          ['--theme-text-secondary', '--SmartThemeBodyColor'],
          ['--theme-card-border', '--SmartThemeBorderColor'],
          ['--theme-primary-bg', '--SmartThemeEmColor'],
          ['--theme-window-bg', '--SmartThemeBlurTintColor']
        ];
        for (const [dstV, srcV] of pairs) {
          if (rootCs.getPropertyValue(dstV).trim()) continue;
          const sv = rootCs.getPropertyValue(srcV).trim();
          if (sv) el.style.setProperty(dstV, sv);
        }
      }
    } catch (e) { /* ignore */ }
  }

  function ensurePopover() {
    const doc = TF.doc;
    if (!doc) return null;
    if (TF.popover && TF.popover.isConnected) return TF.popover;
    let pop = doc.getElementById('__aw_text_popover__');
    if (!pop) {
      pop = doc.createElement('div');
      pop.id = '__aw_text_popover__';
      pop.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(pop);
    }
    pop.onmouseenter = () => cancelCloseTimer();
    pop.onmouseleave = () => scheduleClosePopover();
    pop.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    };
    TF.popover = pop;
    return pop;
  }

  function formatMiniDetailHtml(entry, unlockedObj, isRevealed, iconMode) {
    if (!entry) return '<div style="opacity:0.7">未找到匹配的天象条目。</div>';
    const tierLbl = TF_TIER_LABELS[entry.tier] || '天象';
    const isUnl = Boolean(unlockedObj);
    const regNames = (entry.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
    const regionHint = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '') || '待探索');
    const monthHint = entry.months && entry.months.length ? `${entry.months.join('/')}月` : '全年皆可';

    if (!isRevealed) {
      let mh = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        ${renderWeatherIcon('cloudy', iconMode, 16)}
        <b style="font-size:12.5px">??? · 未知${escTf(tierLbl)}</b>
        <span class="aw-pop-pill">？ 未遇见</span>
      </div>`;
      mh += `<div class="aw-mj-meta">
        <div><span class="aw-mj-chip">出没大区</span><span>${escTf(regionHint)}</span></div>
        <div><span class="aw-mj-chip">时令窗口</span><span>${escTf(monthHint)}</span></div>
      </div>`;
      mh += `<div class="aw-mj-hook"><div class="aw-mj-lbl">探索提示</div><div>在对应地带满足气象与时令条件即可点亮收录；点右上「隐藏」切至「全览」查阅。</div></div>`;
      return mh;
    }

    let h = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      ${renderWeatherIcon(entry.iconKey, iconMode, 16)}
      <b style="font-size:13.5px">${escTf(entry.name)}</b>
      <span class="aw-pop-pill">${escTf(tierLbl)}</span>
      <span class="aw-pop-pill ${isUnl ? 'aw-pop-pill--unlocked' : ''}">${isUnl ? '已收录' : '未遇见'}</span>
    </div>`;
    if (isUnl && (unlockedObj.firstAt || unlockedObj.region)) {
      h += `<div style="font-size:10px;opacity:0.75;margin-top:4px">★ 首次收录：${escTf(unlockedObj.region || '阿斯塔利亚')} · ${escTf(unlockedObj.firstAt || '')}</div>`;
    }
    h += `<div style="font-size:10px;opacity:0.75;margin-top:4px">收录范围：${escTf(regionHint)} ｜ 时令窗口：${escTf(monthHint)}</div>`;

    if (entry.imageUrl) {
      h += `<div class="aw-pop-img-wrap" data-aw-mc-zoom="1" title="点击查看大图">
        <img class="aw-pop-img" src="${escTf(entry.imageUrl)}" alt="${escTf(entry.name)}" loading="lazy">
      </div>`;
    }

    // Complete untruncated formatting synced to Map Codex active theme
    h += formatLoreJournalHtml(entry, getActiveCodexTheme());
    return h;
  }

  function ensureMiniCodexShell(doc) {
    let mc = TF.miniCodex && TF.miniCodex.isConnected ? TF.miniCodex : doc.getElementById('__aw_mini_codex__');
    if (!mc) {
      mc = doc.createElement('div');
      mc.id = '__aw_mini_codex__';
      mc.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(mc);
    }
    TF.miniCodex = mc;
    if (mc._awShell) return mc._awShell;

    mc.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    };

    const headDiv = doc.createElement('div');
    headDiv.setAttribute('class', 'aw-mini-head');

    const filtersDiv = doc.createElement('div');
    filtersDiv.setAttribute('class', 'aw-mini-filters');

    const filterBtnsSpan = doc.createElement('div');
    filterBtnsSpan.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;flex:1;min-width:120px;align-items:center;';

    const searchInp = doc.createElement('input');
    searchInp.type = 'text';
    searchInp.setAttribute('class', 'aw-mini-search');
    searchInp.setAttribute('placeholder', '搜天象…');
    searchInp.setAttribute('data-aw-mc-search', '1');

    let composing = false;
    searchInp.addEventListener('compositionstart', () => { composing = true; });
    searchInp.addEventListener('compositionend', () => {
      composing = false;
      TF.miniSearch = searchInp.value || '';
      renderMiniCodex();
    });
    searchInp.oninput = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (composing || (ev && ev.isComposing)) return;
      TF.miniSearch = searchInp.value || '';
      renderMiniCodex();
    };
    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt =>
      searchInp.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); })
    );

    filtersDiv.appendChild(filterBtnsSpan);
    filtersDiv.appendChild(searchInp);

    const bodyDiv = doc.createElement('div');
    bodyDiv.setAttribute('class', 'aw-mini-body');
    const listDiv = doc.createElement('div');
    listDiv.setAttribute('class', 'aw-mini-list');
    const detailDiv = doc.createElement('div');
    detailDiv.setAttribute('class', 'aw-mini-detail');
    bodyDiv.appendChild(listDiv);
    bodyDiv.appendChild(detailDiv);

    const gripDiv = doc.createElement('div');
    gripDiv.setAttribute('class', 'aw-mini-foot-grip');
    gripDiv.setAttribute('data-aw-tf-resize', 'mini');
    gripDiv.setAttribute('title', '按住斜拉调整图鉴小窗宽高（自动记住大小）');
    gripDiv.textContent = '↘';
    wireCornerResize(gripDiv, mc, 'mini');

    mc.appendChild(headDiv);
    mc.appendChild(filtersDiv);
    mc.appendChild(bodyDiv);
    mc.appendChild(gripDiv);

    mc._awShell = { headDiv, filtersDiv, filterBtnsSpan, searchInp, bodyDiv, listDiv, detailDiv, isComposing: () => composing };
    return mc._awShell;
  }

  function renderMiniCodex() {
    const doc = TF.doc;
    if (!doc) return;
    if (!TF.miniOpen) {
      if (TF.miniCodex) TF.miniCodex.style.display = 'none';
      return;
    }
    ensureStyle();
    const shell = ensureMiniCodexShell(doc);
    const mc = TF.miniCodex;
    syncThemeVarsTo(mc);
    applySizeVars(mc, 'mini');
    if (shell.bodyDiv.classList) {
      if (TF.prefs.miniWidth < 370) shell.bodyDiv.classList.add('aw-mini-body--stack');
      else shell.bodyDiv.classList.remove('aw-mini-body--stack');
    }
    mc.style.display = 'flex';

    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    const entries = (cat && Array.isArray(cat.enabled)) ? cat.enabled : [];
    const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
    const unlocked = codex.unlocked || {};
    const iconMode = typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
    const unlockedCount = entries.filter(e => Boolean(unlocked[e.name])).length;

    if (!shell.isComposing() && shell.searchInp.value !== (TF.miniSearch || '')) {
      shell.searchInp.value = TF.miniSearch || '';
    }

    const searchLow = String(TF.miniSearch || '').trim().toLowerCase();
    const filtered = entries.filter(e => {
      if (TF.miniFilterTier !== 'all' && e.tier !== TF.miniFilterTier) return false;
      const isUnl = Boolean(unlocked[e.name]);
      if (TF.miniFilterStatus === 'unlocked' && !isUnl) return false;
      if (searchLow) {
        const revealed = isUnl || TF.miniBrowseAll;
        const hay = revealed ? `${e.name} ${e.summary} ${e.content}`.toLowerCase() : (TF_TIER_LABELS[e.tier] || '').toLowerCase();
        if (!hay.includes(searchLow)) return false;
      }
      return true;
    }).sort((a, b) => {
      const ua = unlocked[a.name] ? 1 : 0;
      const ub = unlocked[b.name] ? 1 : 0;
      if (ub !== ua) return ub - ua;
      return a.name.localeCompare(b.name, 'zh');
    });

    const selected = filtered.find(e => e.name === TF.miniSelectedName)
      || entries.find(e => e.name === TF.miniSelectedName)
      || filtered[0]
      || null;
    if (selected && !TF.miniSelectedName) TF.miniSelectedName = selected.name;

    shell.headDiv.innerHTML = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:800;font-size:12.5px">
        <span>天象图鉴</span>
        <span class="aw-pop-pill">已收录 ${unlockedCount}/${entries.length}</span>
      </div>
      <div style="display:flex;align-items:center;gap:5px">
        <button type="button" class="aw-mini-chip ${TF.miniBrowseAll ? 'aw-mini-chip--on' : ''}" data-aw-mc-act="toggle-all">${TF.miniBrowseAll ? '全览' : '隐藏'}</button>
        <button type="button" class="aw-pop-close" data-aw-mc-act="close" title="关闭图鉴小窗">×</button>
      </div>`;
    const closeBtn = shell.headDiv.querySelector('[data-aw-mc-act="close"]');
    if (closeBtn) closeBtn.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeMiniCodex(); };
    const togAllBtn = shell.headDiv.querySelector('[data-aw-mc-act="toggle-all"]');
    if (togAllBtn) {
      togAllBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        TF.miniBrowseAll = !TF.miniBrowseAll;
        renderMiniCodex();
      };
    }

    let fHtml = '';
    [['all', '全部'], ['unlocked', '已收录']].forEach(([sid, lbl]) => {
      fHtml += `<button type="button" class="aw-mini-chip ${TF.miniFilterStatus === sid ? 'aw-mini-chip--on' : ''}" data-aw-mc-st="${sid}">${lbl}</button>`;
    });
    [['all', '全层级'], ['region', '大区'], ['celestial', '星穹'], ['micro', '微观'], ['mana', '魔力'], ['grace', '神恩'], ['sovereign', '尊位'], ['disaster', '灾厄']].forEach(([tid, lbl]) => {
      fHtml += `<button type="button" class="aw-mini-chip ${TF.miniFilterTier === tid ? 'aw-mini-chip--on' : ''}" data-aw-mc-tr="${tid}">${lbl}</button>`;
    });
    shell.filterBtnsSpan.innerHTML = fHtml;
    shell.filterBtnsSpan.querySelectorAll('[data-aw-mc-st]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        TF.miniFilterStatus = b.getAttribute('data-aw-mc-st') || 'all';
        renderMiniCodex();
      };
    });
    shell.filterBtnsSpan.querySelectorAll('[data-aw-mc-tr]').forEach(b => {
      b.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        TF.miniFilterTier = b.getAttribute('data-aw-mc-tr') || 'all';
        renderMiniCodex();
      };
    });

    const prevMiniScroll = shell.listDiv.scrollTop || 0;
    const miniFilterSig = `${TF.miniBrowseAll}|${TF.miniFilterStatus}|${TF.miniFilterTier}|${TF.miniSearch}`;
    const keepMiniScroll = TF._lastMiniFilterSig === miniFilterSig;
    TF._lastMiniFilterSig = miniFilterSig;

    shell.listDiv.innerHTML = filtered.map((e, idx) => {
      const isSel = selected && selected.name === e.name;
      const isUnl = Boolean(unlocked[e.name]);
      const revealed = isUnl || TF.miniBrowseAll;
      const tierLbl = TF_TIER_LABELS[e.tier] || '天象';
      const displayName = revealed ? e.name : `??? · 未知${tierLbl}`;
      return `<div class="aw-mini-item ${isSel ? 'aw-mini-item--sel' : ''} ${revealed ? '' : 'aw-mini-item--locked'}" data-aw-mc-pick="${idx}">
        <span style="display:inline-flex;align-items:center;gap:4px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${renderWeatherIcon(revealed ? e.iconKey : 'cloudy', iconMode, 12)}<span>${escTf(displayName)}</span></span>
        <span style="font-size:10px;opacity:0.75;flex-shrink:0">${isUnl ? '★' : '？'}</span>
      </div>`;
    }).join('') || '<div style="padding:8px;opacity:0.65;font-size:11px">无匹配条目</div>';
    if (keepMiniScroll && prevMiniScroll > 0) shell.listDiv.scrollTop = prevMiniScroll;

    shell.listDiv.querySelectorAll('[data-aw-mc-pick]').forEach(it => {
      it.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const picked = filtered[Number(it.getAttribute('data-aw-mc-pick'))];
        if (picked && picked.name) {
          TF.miniSelectedName = picked.name;
          renderMiniCodex();
        }
      };
    });

    const isRevealed = Boolean(selected && (unlocked[selected.name] || TF.miniBrowseAll));
    const activeTheme = getActiveCodexTheme();
    shell.detailDiv.setAttribute('class', `aw-mini-detail aw-mini-detail--${activeTheme}`);
    shell.detailDiv.innerHTML = formatMiniDetailHtml(selected, selected ? unlocked[selected.name] : null, isRevealed, iconMode);
    const mcZoom = shell.detailDiv.querySelector('[data-aw-mc-zoom]');
    if (mcZoom && selected && selected.imageUrl) {
      mcZoom.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const lb = openImageLightbox(doc, selected.imageUrl, selected.name, TF_TIER_LABELS[selected.tier] || '天象');
        syncThemeVarsTo(lb);
      };
    }
  }

  function openMiniCodex(termName, anchorEl) {
    if (!TF.doc) return false;
    TF.miniOpen = true;
    TF.miniSelectedName = String(termName || '');
    TF.miniUnlockHintName = String(termName || '');
    TF.miniFilterStatus = 'all';
    TF.miniFilterTier = 'all';
    renderMiniCodex();
    positionMiniCodex(anchorEl || TF.activeTermEl);
    return true;
  }

  function findCatalogEntry(name) {
    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    return cat && cat.byName && cat.byName[name];
  }

  function findTermEntry(name, isCreature) {
    if (!isCreature) return { entry: findCatalogEntry(name), row: null };
    const state = getEnabledCreatureState();
    const entry = state?.entries?.find(e => e?.name === name && !e.disabled);
    const row = entry && state.rows?.find(r => r?.entry?.codexId === entry.codexId && r?.entry?.name === name);
    return { entry, row, state };
  }

  function creaturePopoverProgress(entry, state) {
    const id = entry.codexId;
    const unlocked = Boolean(state.unlocked?.[id]);
    const light = state.fragmentLights?.[id];
    const visible = unlocked ? (entry.fragments || []).filter(item =>
      Object.hasOwn(light?.manual || {}, item.key) || Object.hasOwn(light?.encounter || {}, item.key)) : [];
    const brief = visible.find(item => item.key === 'definition')?.text
      || visible.find(item => item.key === 'appearance')?.text
      || (unlocked ? '其余档案尚未点亮。' : entry.silhouette || '遭遇后解锁详细档案。');
    return {
      unlocked,
      brief,
      signature: JSON.stringify([state.chatRevision || 0, id, unlocked, visible.map(item => item.key), brief, entry.imageUrl])
    };
  }

  function revalidateCreaturePopover({ close = false } = {}) {
    if (TF.activeCreatureProgress) {
      const { entry, state } = findTermEntry(TF.activeName, true);
      if (close || TF.activeTermEl?.isConnected === false || !entry ||
          creaturePopoverProgress(entry, state).signature !== TF.activeCreatureProgress) hidePopover(true);
    }
    const image = TF.creatureLightbox;
    if (!image) return;
    const state = getEnabledCreatureState();
    if (close || !state?.unlocked?.[image.id] || (state.chatRevision || 0) !== image.revision) {
      if (image.element.getAttribute('data-aw-creature-lightbox') === image.id) {
        image.element.style.display = 'none';
        image.element.innerHTML = '';
        image.element.removeAttribute?.('data-aw-creature-lightbox');
      }
      TF.creatureLightbox = null;
    }
  }

  function showPopoverForTerm(termEl, name, click) {
    if (!isEnabled() || !TF.doc || !termEl || !name) {
      if (click) click.reason = 'precondition';
      return;
    }
    const isCreature = termEl.getAttribute?.('data-aw-domain') === 'creature';
    const { entry, row, state } = findTermEntry(name, isCreature);
    if (click) click.catalogHit = Boolean(entry);
    if (!entry || entry.disabled) {
      if (click) click.reason = entry ? 'entry-disabled' : 'entry-missing';
      return;
    }

    cancelCloseTimer();
    ensureStyle();
    const pop = ensurePopover();
    if (!pop) {
      if (click) click.reason = 'popover-unavailable';
      return;
    }
    syncThemeVarsTo(pop);
    applySizeVars(pop, 'pop');

    const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
    const progress = isCreature ? creaturePopoverProgress(entry, state) : null;
    const unlocked = progress ? progress.unlocked : Boolean(codex.unlocked?.[name]);
    const iconMode = typeof opts.getIconMode === 'function' ? opts.getIconMode() : 'svg';
    const codexEnabled = typeof opts.getCodexEnabled === 'function' ? Boolean(opts.getCodexEnabled()) : true;
    const concealed = isCreature && !unlocked;
    const canJump = codexEnabled && (!isCreature || (!concealed && typeof opts.onOpenCodex === 'function'));
    const title = concealed ? `??? · 未知${entry.category || '魔物'}生物` : entry.name;
    const jumpTitle = isCreature ? '点击查看生物图鉴详情' : '点击在旁边展开图鉴目录详情';
    const tierLbl = isCreature
      ? (entry.subdomain === 'monster' ? '魔物' : '普通生态')
      : (TF_TIER_LABELS[entry.tier] || '天象');
    const brief = progress ? progress.brief : distillBrief(entry);
    const icon = isCreature ? '' : renderWeatherIcon(entry.iconKey, iconMode, 15);

    let html = `<div class="aw-pop-head">
      <div class="aw-pop-title">${icon}<span>${escTf(title)}</span></div>
      <div class="aw-pop-pills">
        <span class="aw-pop-pill">${escTf(tierLbl)}</span>
        <span class="aw-pop-pill ${unlocked ? 'aw-pop-pill--unlocked' : ''} ${canJump ? 'aw-pop-pill--jump' : ''}" ${canJump ? `data-aw-pop-jump="1" title="${jumpTitle}"` : ''}>${unlocked ? '已收录' : '未收录'}</span>
        <button type="button" class="aw-pop-close" data-aw-pop-close="1" title="收起">×</button>
      </div>
    </div>`;
    if (isCreature && !concealed) {
      const { min, max } = entry.lifeLevel || {};
      const fields = [
        ['分类', entry.classification || entry.category],
        ['生命层级', min == null ? '' : min === max ? `第${min}层级` : `第${min}–${max}层级`],
        ['稀有度', entry.rarityLabel],
        ['生态契合', Number.isFinite(row?.fit) ? `${row.fit}%` : ''],
        ['当前出没', row && (row.weight > 0 ? '可参与抽样' : '本区静默')]
      ];
      const rows = fields.filter(([, value]) => value != null && value !== '').map(([label, value]) =>
        `<div><span class="aw-mj-chip">${label}</span><span>${escTf(value)}</span></div>`);
      if (rows.length) html += `<div class="aw-mj-meta">${rows.join('')}</div>`;
    }
    html += `<div class="aw-pop-body">${escTf(brief)}</div>`;

    if (isCreature) {
      html += formatCreatureImage(entry, concealed, 'popover');
    } else if (entry.imageUrl) {
      html += `<div class="aw-pop-img-wrap" data-aw-pop-zoom="1" title="点击查看高清大图">
        <img class="aw-pop-img" src="${escTf(entry.imageUrl)}" alt="${escTf(entry.name)}" loading="lazy">
        <span class="aw-pop-img-hint">🔍 点击看大图</span>
      </div>`;
    }
    html += '<div class="aw-tf-resize-grip" data-aw-tf-resize="pop" title="按住斜拉调整浮窗宽高（自动记住大小）">↘</div>';

    pop.innerHTML = html;
    pop.style.display = 'block';
    TF.activeTermEl = termEl;
    TF.activeName = name;
    TF.activeFromClick = Boolean(click);
    TF.activeCreatureProgress = progress?.signature || null;
    positionPopover(termEl);
    if (click) click.reason = 'shown';

    const popGrip = pop.querySelector('[data-aw-tf-resize="pop"]');
    if (popGrip) wireCornerResize(popGrip, pop, 'pop');

    const closeBtn = pop.querySelector('[data-aw-pop-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        closeMiniCodex();
        hidePopover(true);
      };
    }

    const jumpBtn = pop.querySelector('[data-aw-pop-jump]');
    if (jumpBtn) {
      jumpBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (isCreature) {
          closeMiniCodex();
          hidePopover(true);
          opts.onOpenCodex(name, 'creature');
        } else {
          if (typeof opts.onJumpToCodex === 'function') opts.onJumpToCodex(name);
          openMiniCodex(name, termEl);
        }
      };
    }

    if (isCreature) {
      bindCreatureImage(pop, entry, TF.doc, tierLbl, lightbox => {
        if (!lightbox) return;
        syncThemeVarsTo(lightbox);
        TF.creatureLightbox = { id: entry.codexId, revision: state.chatRevision || 0, element: lightbox };
        revalidateCreaturePopover();
      });
      return;
    }
    const imgWrap = pop.querySelector('[data-aw-pop-zoom]');
    const imgEl = pop.querySelector('.aw-pop-img');
    if (imgEl) {
      imgEl.onerror = () => {
        if (imgWrap && typeof imgWrap.remove === 'function') imgWrap.remove();
        else if (imgWrap && imgWrap.style) imgWrap.style.display = 'none';
      };
    }
    if (imgWrap && entry.imageUrl) {
      imgWrap.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const lb = openImageLightbox(TF.doc, entry.imageUrl, entry.name, tierLbl);
        syncThemeVarsTo(lb);
      };
    }
  }

  function highlightMesText(mesText, matcher, detail, blockedReason) {
    if (!mesText || (!detail && !TF.doc)) return;
    const mesWrap = typeof mesText.closest === 'function' ? mesText.closest('.mes') : null;
    const isUser = Boolean(mesWrap && mesWrap.getAttribute && mesWrap.getAttribute('is_user') === 'true');
    if (isUser && !detail) return;

    const bPair = matcher.bracket || parseBracketPair(DEFAULT_WEATHER_BRACKET);
    const rawTxt = mesText.textContent || '';
    const hasOpenBracket = rawTxt.includes(bPair.open);
    const hasCloseBracket = rawTxt.includes(bPair.close);
    const hasBrackets = hasOpenBracket && hasCloseBracket;
    // Use the full text so same-length edits in the middle of a streamed message invalidate the cache.
    const sig = `${matcher.sig}|${rawTxt}`;
    const sigMatch = mesText._awLoreSig === sig;
    if (detail) {
      const idWrap = typeof mesText.closest === 'function' ? mesText.closest('[mesid]') || mesWrap : mesWrap;
      const mesid = idWrap && idWrap.getAttribute && idWrap.getAttribute('mesid');
      Object.assign(detail, {
        mesid: mesid == null ? null : String(mesid).slice(0, 80),
        mesClasses: debugDescribeElement(mesWrap)?.class ?? null,
        isUser,
        textLen: rawTxt.length,
        preview40: rawTxt.slice(0, 40),
        sigMatch,
        hasOpenBracket,
        hasCloseBracket,
        singleNodeHits: 0,
        crossNodeHits: 0,
        existingSpanCount: debugSelectorCount(mesText, '.aw-lore-term')
      });
    }
    const skipReason = blockedReason || (!matcher.names.length ? 'no-matcher-names' :
      isUser ? 'user-message' : sigMatch && (!hasBrackets || mesText.querySelector('.aw-lore-term')) ? 'signature-cache' : null);
    if (skipReason) {
      if (skipReason === 'no-matcher-names' && matcher.changed) unwrapContainer(mesText);
      if (detail) detail.skipReason = skipReason;
      return;
    }

    unwrapContainer(mesText);
    if (!hasBrackets) {
      mesText._awLoreSig = sig;
      if (detail) detail.skipReason = 'missing-brackets';
      return;
    }

    const seenInMsg = new Set();
    const chosenByNode = new Map();
    const choose = (node, match, path) => {
      if (detail) detail[path]++;
      if (seenInMsg.has(match.term)) return;
      seenInMsg.add(match.term);
      if (!chosenByNode.has(node)) chosenByNode.set(node, []);
      chosenByNode.get(node).push(match);
    };

    // Keep the single-text-node fast path and its existing match order.
    for (const tn of collectTextNodes(mesText, TF.doc)) {
      const val = tn.nodeValue;
      if (!val || !val.includes(bPair.open) || !val.includes(bPair.close)) continue;
      for (const match of findBracketedLoreTerms(val, matcher.names, bPair.raw)) choose(tn, match, 'singleNodeHits');
    }

    if (seenInMsg.size < matcher.names.length) {
      scanInlineRuns(mesText, matcher.names, bPair, (node, match) => choose(node, match, 'crossNodeHits'));
    }
    if (detail) detail.skipReason = chosenByNode.size ? null : 'no-term-match';

    TF.mutating = true;
    try {
      for (const [tn, chosen] of chosenByNode) {
        const val = tn.nodeValue;
        chosen.sort((a, b) => a.start - b.start);
        const frag = typeof TF.doc.createDocumentFragment === 'function'
          ? TF.doc.createDocumentFragment()
          : TF.doc.createElement('span');
        let lastIdx = 0;
        for (const w of chosen) {
          if (w.start > lastIdx) {
            frag.appendChild(TF.doc.createTextNode(val.slice(lastIdx, w.start)));
          }
          const span = TF.doc.createElement('span');
          span.setAttribute('class', 'aw-lore-term');
          span.setAttribute('data-aw-term', w.term);
          span.setAttribute('tabindex', '0');
          span.textContent = w.term;
          const isCreature = matcher.creatureNames.has(w.term);
          if (isCreature) span.setAttribute('data-aw-domain', 'creature');
          bindTermEvents(span, w.term, isCreature);
          frag.appendChild(span);
          lastIdx = w.end;
        }
        if (lastIdx < val.length) {
          frag.appendChild(TF.doc.createTextNode(val.slice(lastIdx)));
        }
        const parent = tn.parentNode || tn.parentElement;
        if (parent) {
          if (typeof parent.replaceChild === 'function') {
            parent.replaceChild(frag, tn);
          } else {
            parent.insertBefore(frag, tn);
            if (typeof tn.remove === 'function') tn.remove();
          }
        }
      }
      mesText._awLoreSig = sig;
    } finally {
      TF.mutating = false;
    }
  }

  function bindTermEvents(span, term, isCreature) {
    span.onmouseenter = () => showPopoverForTerm(span, term);
    span.onmouseleave = () => scheduleClosePopover();
    span.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const click = { term: String(term).slice(0, 120), catalogHit: null, reason: null };
      if (TF.activeTermEl === span && TF.popover?.style.display === 'block' && (!isCreature || TF.activeFromClick)) {
        hidePopover(true);
        click.reason = 'toggled-closed';
      } else {
        showPopoverForTerm(span, term, click);
      }
      if (click.catalogHit === null) {
        try { click.catalogHit = Boolean(findTermEntry(term, isCreature).entry); } catch (e) { /* diagnostic lookup only */ }
      }
      click.display = TF.popover ? TF.popover.style.display : null;
      click.position = click.reason === 'shown' || click.reason === 'toggled-closed' ? debugPopoverPosition : null;
      debug.click = click;
      debugLog('term click', click);
    };
  }

  function bindDocListeners(doc) {
    if (!doc || TF.docBound) return;
    TF.docBound = true;
    doc.addEventListener('click', ev => {
      const tgt = ev && ev.target;
      const insidePop = TF.popover && (TF.popover === tgt || (typeof TF.popover.contains === 'function' && TF.popover.contains(tgt)));
      const insideMini = TF.miniCodex && (TF.miniCodex === tgt || (typeof TF.miniCodex.contains === 'function' && TF.miniCodex.contains(tgt)));
      const isTerm = tgt && tgt.classList && typeof tgt.classList.contains === 'function' && tgt.classList.contains('aw-lore-term');
      if (TF.miniOpen && !insideMini && !insidePop && !isTerm) {
        closeMiniCodex();
      }
      if (TF.popover && TF.popover.style.display === 'block' && !insidePop && !insideMini && !isTerm) {
        hidePopover(true);
      }
    });
    doc.addEventListener('keydown', ev => {
      if (ev && ev.key === 'Escape') {
        closeMiniCodex();
        hidePopover(true);
        const lb = doc.getElementById('__aw_lightbox__');
        if (lb && lb.style.display !== 'none') lb.style.display = 'none';
      }
    });
  }

  function attachObserver() {
    if (TF.observer) {
      try { TF.observer.disconnect(); } catch (e) { /* ignore */ }
      TF.observer = null;
    }
    const doc = TF.doc;
    const root = TF.chatRoot || (doc && (doc.body || doc.documentElement));
    const Win = doc && doc.defaultView;
    const activity = {
      status: 'unavailable',
      href: doc ? debugDocHref(doc) : '',
      root: debugDescribeElement(root),
      callbacks: 0,
      scheduled: 0,
      skipped: 0,
      lastRecordCount: 0
    };
    debug.observer = activity;
    if (root && Win && Win.MutationObserver) {
      TF.observer = new Win.MutationObserver(records => {
        activity.callbacks++;
        activity.lastRecordCount = records ? records.length : 0;
        if (TF.mutating || !isEnabled()) {
          activity.skipped++;
          return;
        }
        activity.scheduled++;
        scheduleScan(220, 'mutation');
      });
      try {
        TF.observer.observe(root, { childList: true, subtree: true, characterData: true });
        activity.status = 'observing';
      } catch (e) { activity.status = 'observe-failed'; }
    }
    debugLog('MutationObserver', { ...activity });
  }

  function reportScan(state, detail, source, targetChanged) {
    debug.scan = { ...state, ...detail, source };
    const stateKey = JSON.stringify(state);
    const detailKey = JSON.stringify(detail);
    const now = Date.now();
    if (source === 'start' || targetChanged || stateKey !== debugLastScanState ||
        (detailKey !== debugLastScanDetail && now - debugLastScanLogAt >= TF_DEBUG_INTERVAL)) {
      debugLastScanState = stateKey;
      debugLastScanDetail = detailKey;
      debugLastScanLogAt = now;
      debugLog('scanNow', { ...debug.scan, observer: debug.observer && { ...debug.observer } });
    }
  }

  function scanNow(source = 'manual') {
    if (TF.destroyed) return;
    const enabled = isEnabled();
    const found = enabled ? findChatDoc() : null;
    const targetChanged = Boolean(found && (TF.doc !== found.doc || TF.chatRoot !== found.root));
    revalidateCreaturePopover({ close: !found || targetChanged });
    if (!enabled) {
      clearAllHighlights();
    } else if (targetChanged) {
      TF.doc = found.doc;
      TF.chatRoot = found.root;
      TF.docBound = false;
      ensureStyle(true);
      bindDocListeners(TF.doc);
      attachObserver();
    } else if (found) {
      ensureStyle();
    }

    let matcher;
    if (enabled && found) {
      matcher = buildCatalogMatcher();
    } else {
      // These paths previously returned before reading the catalog. Keep debug-only failures isolated.
      try { matcher = buildCatalogMatcher(); } catch (e) {
        matcher = { bracket: parseBracketPair(DEFAULT_WEATHER_BRACKET), enabledCount: null, names: [], sig: '' };
      }
    }
    const doc = enabled ? found && found.doc : TF.doc;
    const root = enabled ? found && (found.root || found.doc) : TF.chatRoot || doc;
    let nodes = null;
    try { if (root) nodes = Array.from(root.querySelectorAll('.mes_text')); } catch (e) { /* report below */ }
    const docMesTextCount = doc && doc === root ? (nodes && nodes.length) : debugSelectorCount(doc, '.mes_text');
    const reason = !enabled ? 'disabled' : !found ? 'chat-document-missing' : !nodes ? 'message-query-failed' : null;
    const state = {
      enabled,
      reason,
      bracketPair: { open: matcher.bracket.open, close: matcher.bracket.close, raw: matcher.bracket.raw.slice(0, 80) },
      catalogEnabledCount: matcher.enabledCount,
      matcherVersion: debugMatcherVersion,
      matcherNamesCount: matcher.names.length,
      matcherNamesPreview: matcher.names.slice(0, 5).map(name => name.slice(0, 120)),
      watchedTerms: Object.fromEntries(TF_DEBUG_TERMS.map(term => [term, matcher.names.includes(term)])),
      rootMesTextCount: nodes ? nodes.length : null,
      docMesTextCount
    };
    const detail = { messages: [] };
    if (docMesTextCount === 0) detail.alternatives = debugAlternativeStructures(doc);
    if (nodes) {
      const firstSample = Math.max(0, nodes.length - 3);
      const startIndex = reason || (!matcher.names.length && !matcher.changed) ? firstSample : 0;
      for (let idx = startIndex; idx < nodes.length; idx++) {
        const sample = idx >= firstSample ? { idx } : null;
        highlightMesText(nodes[idx], matcher, sample, reason);
        if (sample) detail.messages.push(sample);
      }
    }
    reportScan(state, detail, source, targetChanged);
  }

  function scheduleScan(delayMs, source = 'scheduled') {
    if (TF.destroyed) return;
    if (TF.scanTimer) clearTimeout(TF.scanTimer);
    TF.scanTimer = setTimeout(() => {
      TF.scanTimer = null;
      scanNow(source);
    }, typeof delayMs === 'number' ? delayMs : 120);
  }

  function start() {
    loadTfPrefs();
    scanNow('start');
    const tickChat = () => {
      if (TF.destroyed) return;
      if (isEnabled() && (!TF.doc || !TF.chatRoot || !TF.chatRoot.isConnected)) {
        scanNow('poll');
      }
      TF.pollTimer = setTimeout(tickChat, 1600);
    };
    TF.pollTimer = setTimeout(tickChat, 1600);
  }

  function refresh() {
    loadTfPrefs();
    if (TF.popover) applySizeVars(TF.popover, 'pop');
    if (TF.miniCodex) applySizeVars(TF.miniCodex, 'mini');
    scanNow('refresh');
  }

  function destroy() {
    TF.destroyed = true;
    if (TF.scanTimer) clearTimeout(TF.scanTimer);
    if (TF.pollTimer) clearTimeout(TF.pollTimer);
    cancelCloseTimer();
    if (TF.observer) {
      try { TF.observer.disconnect(); } catch (e) { /* ignore */ }
      TF.observer = null;
      if (debug.observer) debug.observer.status = 'disconnected';
    }
    revalidateCreaturePopover({ close: true });
    clearAllHighlights();
  }

  return {
    TF,
    getDebugReport,
    start,
    scanNow,
    scheduleScan,
    refresh,
    setFontSize,
    showPopoverForTerm,
    hidePopover,
    openMiniCodex,
    closeMiniCodex,
    destroy
  };
}

// ---- ui.js ----
// OpenSeadragon Map Overlay & Native-Theme Weather Forecast UI
// Integrates cleanly onto data-page="map" without floating balls or clashing with map-r14.
const IMG_W = 4864;
const IMG_H = 2774;
const PREFS_KEY = '__astaria_weather_prefs__';
const DEFAULT_GH_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';
const AUTHOR_DISCORD_URL = 'https://discord.com/channels/@danhuangniaopai';
const AW_CHANGELOG_CUR_KEY = '__astaria_weather_changelog_cur__';
const AW_CHANGELOG_PREV_KEY = '__astaria_weather_changelog_prev__';
const AW_CHANGELOG_BUILT_VER_KEY = '__astaria_weather_changelog_built_ver__';
// If author deploys a FormSubmit anonymous token ID or Worker URL, paste here without exposing personal email in plaintext:
const FEEDBACK_ENDPOINT = '';

const BUILT_IN_CHANGELOG_MD = [
  '# 【版本安装须知】',
  '> 本拓展的所有前端视觉与交互模块均采用**独立解绑设计**：你可以随时在右上角「前端模块总控」关闭任意或全部前端界面（地图天象预报、正文天象浮窗、图鉴百科、手账本）。',
  '> 关闭视觉界面**不会影响**世界书注入、底层天气演算、`<weather_current>` 同步与剧情运行——即便全部关掉，**后台也会照常运转一切必要内容**。请根据自己设备的性能与个人阅读习惯**量力而行、按需开启**。',
  '',
  '---',
  '# 现在使用这个拓展+脚本，我（玩家）能拥有什么？',
  '1. **无额外API调用** | **日常Token不足1000**（单脚本仅约 236–393 Tokens，配世界书总览日常合计约 580–680 Tokens） | 独立前端 | 基于随机和动态三维权重抽取的**海量天气池**',
  '2. **持续更新**的世界书天气池条目，涵盖整个阿斯塔利亚大陆。不管你在哪里，本内容都可以适配',
  '3. **四大前端**内容：分别为 **地图天象预报 / 正文天象浮窗 / 图鉴百科 / 手账本**',
  '> 以下简略介绍，请自行体验探索更多。',
  '- **地图天象预报**：前端显示15个气象大区与细分微气候子区天气，全域兼容，告别单一天气。',
  '- **图鉴百科**：连接标准格式(`[DLC][天气/灾厄][xx天象]`)的前端图鉴百科，不用再去翻冗杂的世界书。',
  '- **手账本**：默认关闭，按需在酒馆魔棒菜单开启，记录旅途天象经历并支持跨存档同步。',
  '- **正文天象浮窗**：在正文触发天象条目之后，触发可读字号随文浮窗，并可跳转查看图鉴详情。',
  '### Q：哇，好多呀，但是我手机/其他设备不适配其中几个或者全部内容怎么办呢？这个天象拓展还能用吗？',
  'A：当然可以，抬头看一眼【版本安装须知】，所有的前端内容都是给玩家增加的本脚本真正效果的**视觉适配**，即便全关了，**后台也会运转一切必要内容**。',
  '### Q：哇，那...',
  'A：其他问题就留给以下**更新内容**解答吧，以下内容更新日报为脚本 **v1.2 ~ v1.5.x** 系列的所有更新内容，更早的就不贴了，看完这些再想想还有什么问题吧。',
  '> 不管是好奇，还是在游玩的过程中有了一些新问题，或许更新内容中藏着答案。',
  '',
  '---',
  '## v1.5.5 正文浮窗与宿主兼容修复',
  '- **宿主兼容**：支持通过 `await import` 加载时解析 `TavernHelper` 命名空间，并隔离初始化各环节的异常。',
  '- **正文天象浮窗**：重新开启即恢复高亮，支持跨加粗等内联标签识别，并自动补扫流式文本。',
  '',
  '## v1.5.4 自定义布局回归',
  '- **界面布局**：在总控进入自定义布局，拖移工具栏、星穹条和详情卡，缩放各区块；右上三窗跟随工具栏并独立记忆大小，一键重置。',
  '- **总控常驻公示**：打开即可查看 Token 消耗估算；已收录天象默认按原权重的 4% 参与随机池。',
  '',
  '## v1.5.3 极简回归重构（2026-11-30）',
  '- **回归三大支柱与前端模块收口**：总控集中管理 **地图天象预报 / 正文天象浮窗 / 手账本**，图鉴由地图工具栏直接打开；「手账本」默认关闭并仅保留酒馆魔棒菜单（`#extensionsMenu`）唯一入口；取消顶部尊位长横幅与独立开关，迁入左下角共鸣小条且仅在第六层级以上单行紧凑显现。',
  '- **地图右上角总收纳开关**：新增持久化总收纳按钮（默认收起），桌面与移动端（`<= 720px`）清爽不挡地图，点击一键展开图鉴、子区、调节与总控。',
  '- **正文天象浮窗放大与字号自定义**：默认正文字号提升至 `15px`（标题 `16px` / 行高 `1.65`），支持在前端模块总控内实时调节字号并持久保存，清理浮窗冗余按钮。',
  '- **右上角小窗口适配**：子区、调节、总控统一在工具栏下方互斥展开；左下角 `↙` 拖拉缩放（`70%~145%`）并分别记忆，双击拉手或在总控重置。取消全地图布局编辑，不再因布局设置移动地图元素或隐藏原版标点。',
  '- **手账外观单行切换**：作用范围、字体、字号、纸页、配色合为一排左右切换器；导入按需展开，小屏可横向滚动。',
  '- **天象图鉴极简减负**：全面去 Emoji，风格收进 `样式 ▾`、探索切换精简为两字 `隐藏 / 全览`、主筛选两字化（`全部 / 本区 / 已录 / 增权 / 降权 / 暂退`）、层级与全局池规则分别折叠收进 `层级 ▾` 与 `偏好 ▾`，详情页权重与暂退合并为紧凑分段控件。',
  '',
  '## v1.5.2 子区真值一统 · 突发覆写 · 五处自洽修复 · Token 深度瘦身与低饱和莫兰迪视觉（2026-11-29）',
  '- **子区实况为唯一真值 + 突发覆写**：取消大区与当前子区两张皮，当前大区与 `<weather_current>` 直接同步当前所在子区；若突发强天象/灾厄与基础天色冲突，强制覆写当前天色并标注「突发覆写 · 原预报」，详卡并入本大区各子区极简实况且支持点选子区联动未来三日与四时段预报。',
  '- **五处气象与地理逻辑自洽修复**：极北白夜全面禁用「星夜/夜空」文案并屏蔽纯夜天象；雨雪/浓雾展示湿度至少托底「微润」；结界内改以「恒温常润（庇护生效中）」为主条并将城外雪暴退为灰色副注；全大陆魔力涨/落潮期间避让局部魔力异象；移除帝都残余宽泛别名、对齐「地动」跨风语草原设定并修正「祝圣恩典日」举例锁死。',
  '- **大幅压缩日常 Token**：`<weather_lore>` 仅按第一视角手记+景象+旅途钩子白名单投递并剥除本地条件字段，同天象连续 2～3 回合仅投递 25 字续效提醒（支持删楼/重 roll 回溯重算）；`<weather_current>` 精简单行键值，「全大陆14区简况」默认关闭（可按需自选）；星穹节点同步遵循暂退随机池与禁用状态。',
  '- **莫兰迪低饱和度纯色三维条**：统一大区详卡与子区列表的寒暑（暖陶赭 `#c4885a`）、水汽（莫兰迪灰蓝 `#688fad`）、魔力（莫兰迪灰紫 `#8c80ab`）极简低饱和纯色视觉。',
  '',
  '## v1.5.1 专项深度审计修复 · 子区视图重构 · 布局拖拽与全窗缩放（2026-11-29）',
  '- **子区排除与子区误锁修正**：`parseSubRegionIds` 过滤「帝国」等大区泛指词及 `（如…）` 示例清单，消除「台风」「太阳雨」等天象误锁入帝都等内陆子区的问题；对齐「索莱尔沿海」地理描述，并修复分号/括号后排除子句（如 `亦不可见`）被截断漏剔与白港等局部子区排除失效问题。',
  '- **霞光闸门与叙事清洗加固**：兼容世界书词条名 `霞光` / `绚丽霞光`，恢复晨昏与非雪非暴风条件限制；`<gametxt>` 正文提取后强制同步剥离嵌套 `<thinking>` / `<thought>` / `<cot>` / `<reasoning>` / `<analysis>` / `<details>` 等思考块，防止误解锁图鉴。',
  '- **同级浮窗互斥 + 子区竖版抽屉重构**：统一收拢 `closeOtherPanels` 互斥切换（解决先点子区再点大区或图鉴叠窗）；修复顶部大区 Tab 被 Flex 压缩裁剪及本大区子区气候注释缺失问题；新增大区气候渐变页眉、特殊天象左高亮边线、紧凑三维微条与像素级右下角斜拉宽高。',
  '- **修复 HUD 布局编辑拖拽并扩展四大主窗独立缩放**：补齐 `.aw-hud-editable` 触控拦截屏蔽与 `transformOrigin` 对齐（电脑鼠标与手机触屏皆可拖移工具栏/星穹栏/尊位条），并在「布局编辑模式」新增 **图鉴窗 / 手札窗 / 子区窗 / 调节窗** 四大主窗独立缩放与重置。',
  '',
  '## v1.5.0 气象子区竖版预报 · 魔棒手账入口 · 去Emoji与布局自定义（2026-11-29）',
  '- **15 大区细分气象子区 + 竖版气象预报**：依据阿斯塔利亚真实地理将 15 大区细分为 50 余处微气候子区（支持世界书按具体地名或 `适用子区:` 精准生效）；工具栏与详卡新增 **「子区预报」** 竖版可滑动列表，总控新增 **「附带本大区子区实况」** 与 **「全大陆14区简况」** 自由搭配省流。',
  '- **天象手账本迁入右侧魔棒菜单（`#extensionsMenu`）**：移除输入栏左下角易误触的图标，改为魔棒扩展菜单内的纯文字 **`天象手账本`** 入口，归还聊天输入栏原生肌肉记忆。',
  '- **全界面去 Emoji + 界面布局自定义编辑**：清理图鉴、手札、调节及权重按钮的多余 Emoji；手机端工具栏右对齐防重叠；总控新增 **「界面布局编辑」**，可独立显隐顶部快捷按钮、按住任意拖动工具条/星穹栏/尊位条并单独缩放大小且持久记忆。',
  '',
  '---',
  '## v1.4.3 权重控制迁入图鉴 · 全域竖排横幅 · 手账撕页/相册修复（2026-11-29）',
  '- **权重控制全面迁入图鉴**：移除地图预报详卡内易误触的手机端长按/右键加权，将 **「🎯 提高权重」「⏬ 降低权重(4%)」「🚫 暂退随机池」** 全部统一收纳到 **「📖 图鉴」** 顶栏按钮中，一键开启/取消且互斥防冲突。',
  '- **图鉴防看腻与随机池调度拓展**：图鉴与总控新增 **「已收录自动避让（正常 / 自动降权 4% / 自动暂退随机池）」** 与 **「防看腻：预报隐藏已收录天象」** 开关，已解锁条目完整保留在图鉴中随时可查阅或恢复。',
  '- **全域通用天象（如魔力涨潮/魔力落潮）左下角竖排并列**：全大陆同期通用的星穹/魔力潮汐不再重复刷屏挂满 14 个地区气泡，而是与 **「☾ 永夜」** 统一收纳在地图左下角 **竖向并列小横幅区**，同时触发时上下整齐并列，点击横幅直达图鉴。',
  '- **手账本撕页与手机端相册选图修复**：修复酒馆变量深度合并导致的「撕掉的纸页复活到排序末尾」Bug；优化移动端相册触发器寿命与离屏挂载，手机端选择图片可正常拉起系统相册/图库并完成贴纸/自定义纸页。',
  '',
  '---',
  '## v1.4.2 手机端手札红色书签拖动与位置记忆（2026-11-29）',
  '- **手札新增底部红丝带/外框拖动与记忆**：按住手札底部的 **红色书签丝带（或手札外圈皮革边缘）** 即可自由拖动整本手札，松手自动 **记忆位置** 并在下次打开时恢复；**双击红色书签** 可一键居中复位。',
  '- **手机端防顶部裁切夹紧**：手札容器改用动态视口高度（`100dvh`）并结合可视区域边界夹紧，打开或重绘时自动把越界偏移拉回可见屏幕内，避免手札上移只露下半截。',
  '',
  '---',
  '## v1.4.1 尊位冠冕折叠与总控开关修复（2026-11-29）',
  '- **解决手机端「尊位冠冕」长文本霸屏**：若存档 `神位/法则` 字段写有整段战斗技能说明书，顶部尊位横幅默认自动收敛为单行短标题胶囊（不再撑成半屏椭圆大块）；如有完整全文，可点横幅上的 **`详情 ▾`** 在限高可滑动浮层内查看或收起。',
  '- **新增随时关闭入口**：横幅右上角新增 **`×`** 一键隐藏按钮，同时在 **「⚙ 前端模块总控」** 内新增 **`尊位冠冕横幅`** 独立开关（默认开启，可随时一键关闭）。',
  '',
  '---',
  '## v1.4.0 稳定正式版（2026-11-29）',
  '### 1. 「⚙ 前端模块总控」瘦身 + 折叠说明 + 左下角缩放小抓手',
  '- **默认不霸屏**：为「⚙ 前端模块总控」收紧默认高度并补齐与「天象视图调节」一致的左下角缩放小抓手（`↙` 拖拽调宽高并记忆）。',
  '- **解释全部收进折叠区**：将「天象交互演算强度」「附带全大陆14区简况」「正文天象识别框」下方的大段规则解释与 Token 实算明细收进可点开折叠栏，默认只保留清晰的标题、按钮与核心切换项。',
  '### 2. 问题反馈窗口移除无效的「上传截图」按钮',
  '- 去掉了此前无法随剪贴板/跳转带走的「上传截图(0/4)」按钮，简化为：填写报告后点「复制规范报告」，再到作者 Discord / GitHub 主页粘贴并直接附上截图即可。',
  '### 3. 世界书 1.0.2（11 版）全条目扫描与双区兼容性加固',
  '- 全量核验《世界天象拓展 1.0.2》106 条目，补全 `星环连闪`（星穹全域排极北）与 `黑色地狱`（城邦/村镇/街区/港口）的大区映射，确保 103 条启用条目 100% 正常触发与入鉴。',
  '',
  '---',
  '## v1.3.9 常驻命名去版本号优化（2026-11-29）',
  '- **脚本名称去除版本号后缀**：导出脚本正式统一命名为 **`阿斯塔利亚 · 世界天象预报`**（开发版为 **`阿斯塔利亚 · 世界天象预报 [开发版]`**），保留原脚本唯一 `id` 以便玩家覆盖升级；从此使用「⚙ 前端模块总控 → 云端热更新」升版时，不再出现酒馆列表名仍停留在旧版本号（如 `v1.3.4`）的视觉错位，实际运行内核版本直接在「⚙ 前端模块总控」标题栏实时显示。',
  '',
  '---',
  '## v1.3.8 贴图去框与热更不掉线修复（2026-11-29）',
  '### 1. 移除手札 PNG / 自导表情图片周围的圆角软阴影框',
  '- 移除 `.aw-mb-stk-img` 上残留的 `box-shadow` 与 `border-radius`（`MB_STYLE_VER` 同步升至 `1.3.10` 自动热刷新样式），上传透明底 PNG 贴纸与表情包恢复 100% 干净贴合纸面，不再多出一圈圆角阴影卡片底。',
  '### 2. 修复更新/热更脚本时被强制整页刷新踢回主页或空白聊天窗口',
  '- 取消老版本在每次升级版本或云端热更后 5 秒强行执行整页刷新（`location.reload()`）的机制：仅在**真正首次安装**（从未初始化过）时才提示一次刷新；后续所有版本覆盖导入或 jsDelivr 云端热更均原地无缝接管，不再把你踢回酒馆主页或空白新窗口。',
  '',
  '---',
  '## v1.3.7 极限压缩 & 口径同步更新（2026-11-29）',
  '### 1. 进一步压缩 `<weather_current>` + 新增「附带全大陆14区简况」省流开关',
  '- 再次瘦身 `<weather_current>` 固定指令（去除与蓝灯重复的表述，并校准为更贴近主流模型的中文 Token 估算系数）：开启 14 区简况时日常回合仅 **`446 字 / 约 393 Tokens`**；在「⚙ 前端模块总控」关闭 **「附带全大陆14区简况」** 后，单轮 `<weather_current>` 直接降至 **`282 字 / 约 236 Tokens`**！',
  '### 2. 全站宣传口径诚实同步为「日常Token不足1000」',
  '- 将原先「日常Token不足400」统一更新为 **「日常Token不足1000」**（完整计入世界书蓝灯总览约 `194–290 Tokens` 与全大陆 14 区简况约 `157 Tokens`）：世界书 `(9)` + 脚本日常普通回合合计约 **`683 Tokens`**（若同步采用极简版世界书总览并关闭 14 区简况，可压低至约 **`430 Tokens`**）；触发特殊天象时动态内联 `<weather_lore>` 正文（普通晴雨天 **0 Token**），合计约 **`1,100–1,600 Tokens`**。',
  '',
  '---',
  '## v1.3.6 稳定更新公告（2026-11-29）',
  '### 1. 热更版本号指引 & 脚本内置公告自动同步',
  '- **热更版本号请以「鸽子乐园」为准**：在「⚙ 前端模块总控 → 云端热更新与公告」填写目标版本号时，**请输入创意工坊目前最新脚本版本号，或以鸽子乐园置顶最新版本号为主（最快同步显示为鸽子乐园）**。',
  '- **内置公告跨版本自动同步**：修复升级新版脚本后本地旧公告缓存可能遮盖新版日志的问题；每次脚本升级都将自动同步展示最新内置公告（旧自定义备注仍会自动备份至「还原上一次公告」）。',
  '### 2. 提交给思维链/正文的格式说明',
  '- 通过全局轻量桥梁世界书 `阿斯塔利亚天象同步`（`at_depth` 深度 `2` / `system` 角色，思维链与正文均可直接读取）向上下文末尾注入纯文本 XML 标签：',
  '  1. `<weather_current>...</weather_current>`（每轮必发）：包含 `[系统接管声明]`、当前时间节点、所属气象区、天色/结界/星穹/特殊天象、可选的其余 14 大区简况、演算规则行与正文识别框指令。',
  '  2. `<weather_lore>...</weather_lore>`（仅当本轮触发大区特殊天象或局部偶遇天象时动态内联当轮 1~2 条完整设定正文；普通晴雨天 **0 Token**）。',
  '- 世界书 `[DLC][灾厄][随机灾厄调度器]` 为本地 EJS 脚本，平时无灾厄时渲染输出 **0 Tokens**。',
  '',
  '---',
  '## v1.3.5 稳定优化版（2026-11-29）',
  '### 1. 前后端 Token 联合极简瘦身（完整保留全部设定）',
  '- 与《世界天象总览 1.0.2》全面对准：精简 `<weather_current>` 冗余表述与重复规则（移除旧版双 d20 骰过时提示、合并重复红线、明确识别框以当前开关为准），单轮固定指令字数显著下降约 **32%–35%**，同时 100% 保留全部规则、叙事红线与「最真实演算 [测试版]」探索机遇等机制。',
  '### 2. 修复手札同轮重复塞纸 & 撕页后紫色漏纸角标反复亮起',
  '- **根治同轮多塞纸页**：收口消息发送前事件（`MESSAGE_SENT`）与 AI 回复后 `350ms` MVU 延迟同步的时间戳去重键，同时在开启「手札自动收录」首获成页时同步记录去重键，杜绝同一轮正文中同一天象被重复塞进多张纸页。',
  '- **修复撕页/查看后角标同轮反复提醒**：打开手札、撕毁纸页或处理收容筐后立即锁定当前回合已阅状态（跨同轮刷新/编辑/设置改动均保持静默），直到推入下一轮新正文或重抽（Swipe）出现新天象时才再次轻提醒。',
  '',
  '---',
  '## v1.3.4 稳定版更新公告（2026-11-29）',
  '### 1. 新增「天象雷达」：三维数学演算可视化（默认折叠 · 严格保密未收录条目）',
  '- 打开图鉴（无论探索模式或全览模式）任意条目时，顶部先呈现极简不占画面的「天象雷达」摘要行（动态实时算出当前大区的触发概率 % 与寒暑/水汽/魔力三维契合度 %）。',
  '- 点击后逐步展开等边三角工程雷达图、权重公式拆解（`P ≈ 池门控 × 权重 / 总权`）与「如何提高触发概率」实操指南（指导跨区移动、时令时段、三维数值调律方向）；**未收录的 `???` 条目严格隐藏原名**，只提示「设本天象为寻象追寻」，完整守护探索惊喜。',
  '### 2. 新增「最真实演算 [测试版] / 氛围感渲染」切换开关（Token 消耗全透明公示）',
  '- **【测试版】免责与反馈说明**：目前 **最真实演算仍处于测试阶段，作者本人尚未实机全量长测**，后续将持续根据大家的实际体验打磨成正式版。游玩中若遇到过强判定、误判或玩法建议，请务必通过右上角 **「⚙ 前端模块总控 → 问题反馈与交流窗口」** 按规范模板投递或附带截图联系作者！',
  '- **底层运作与 Token 上传全透明公示**（本开关**不会**改变任何后台天气概率与三维气候模拟，只切换 `<weather_current>` 注入给正文 AI 的规则行；前端面板实时核算当前整段 Token）：',
  '  - **氛围感渲染（默认安全 · 规则行 51 字 / 约 75 Tokens）**：下发红线约束——天象主要渲染生态景致与非战斗互动，严禁 AI 借天象擅改战斗协议数值或凭空制造必死绝境。',
  '  - **最真实演算（测试版 · 规则行 137 字 / 约 196 Tokens，比默认仅多 +86 字 / 约 +121 Tokens）**：解除非战斗红线——要求 AI 依照真实物理/生态因果演算当前天象与极端灾厄对人体、探索与战斗的实质影响（如雷雨触电、冰雹砸伤扣血、狂风暴雨带来意外探索机遇或真实生死危机，但仍要求公正自洽、禁止无端脱离实况秒杀）。',
  '### 3. 新增「正文天象识别框」自定义窗口（兼容 `can改预设` 等对白协议）',
  '- 为解决热门 `can改预设` 等把人物台词框在 `「…」` 里、与旧版 `「天象名」` 引号嵌套撞车导致角色说话截断/小词条失效的问题，在 **「⚙ 前端模块总控」** 开放动态框符号配置：默认推荐 **`『』`**，并支持一键切换 **`『』` / `「」` / `【】` / `[]` / `《》`** 或输入自定义成对符号（如 `〔〕`、`<< >>`）。',
  '- 脚本仅按玩家选定的框符号提取正文天象名并高亮收录，同时同步写入 `<weather_current>` 通知 AI 照此括号输出（之后也会同步配合世界书做对齐），彻底规避对白引号碰撞。',
  '### 4. 移动端彻底兼容收口 + 创意工坊杂码清理 + 常用表情与 PNG 拖拽发白修复',
  '- **手机端彻底适配**：手账本默认非全屏（`86vw × 62vh` 兼顾屏幕上限），轻点书外暗底即关；支持在「前端模块总控」手动微调手账本宽高；小屏工具抽屉新增滚动限高、贴纸底栏自动换行限宽，防溢出手机屏幕（`v1.3.1` 老版本曾有的“正文后自动跳手账窗”也已从 `v1.3.3` 起永久取消）。',
  '- **清除创意工坊透传源码块**：自动剥离世界书条目里携带的 `<%# poem-workshop-meta... %>` 隐藏注释（包括旧工坊 `V1.3.1` 提示文字），图鉴与手札阅读清爽无乱码。',
  '- **彻底根治常用表情与自导 PNG 拖拽发白**：强刷新版样式表（`MB_STYLE_VER 1.3.9` / `STYLE_VER 1.3.4`），取消会导致浏览器半透明发白拖影的原生 HTML5 拖拽，改为 100% 不透明实时贴图代理拖拽（电脑鼠标与手机触屏均可用），同时去掉选中框白雾遮罩与移动端长按泛白高亮。',
  '',
  '---',
  '## v1.3.3 完整更新内容（2026-11-28 · 未公开发布版汇总）',
  '### 1. 免 Tag 云端热更 & 内置更新公告弹窗',
  '- 永久挂载官方仓库 `danxiaoniao-glitch/danhuang-astaria-weather`，无需玩家自填网址，在「⚙ 前端模块总控」输入目标版本号即可拉取新版（兼容 `@main` 直传 JSON 与 `dist` 打包脚本）。',
  '- 总控内直接弹出可滑动 Markdown **内置更新公告窗口**，并支持点击「编辑公告」保存个人备注或「还原上一次公告」。',
  '### 2. 图鉴「权重降低」极低频过滤（保留图鉴阅读）',
  '- 针对“天帷大彗”等高频天象支持在总图鉴一键按下 **权重降低**（降至约 4% 极低随机权重，不再刷屏，但仍保留完整图鉴阅读；顶栏支持筛选 `已降权(N)` 与 `全部恢复权重`）。',
  '### 3. 天象手札真图层分离 & 无损原图 & 双上传',
  '- 选中贴纸的控制框与底部工具栏独立悬浮在最高层，不再破坏真实前后叠放顺序；`顶 / ▲ / ▼ / 底` 支持清晰调序；上传与拖拽保留无损原图不模糊，且区分 **上传临时贴图**（仅当页有效）与 **上传常用表情**（全存档复用）。',
  '- 永久取消 AI 回复后自动弹窗与开局强行写页，「手札自动收录」默认关闭，新收风物仅以左下角紫色漏纸角标静默轻提醒。',
  '### 4. 界面视觉统一 & 多分区问题反馈窗口',
  '- 统一「前端模块总控」与天象视图的美术风格；底部折叠式反馈箱支持 `使用 Bug / 优化建议 / 天象灵感 / 授权联系 / 其他反馈`，一键复制规范报告、附带截图或直达作者 Discord / GitHub 提交。',
  '',
  '---',
  '## v1.3.2 完整更新公告（2026-11-28 · 未公开发布版汇总）',
  '### 1. 「递给角色看」：让正文里的 NPC 亲手翻看你的手账',
  '- **仅传这页文字（实时算字数与 Token）**：打开菜单按此刻正文实算字数与预估 Token；启用后下轮静默附上本页年份、地区、跨档来源与日记全文，发完自动卸下，后续轮次恢复 **0 Token**。',
  '- **拍这页快照 + 文字给 AI 看**：本地生成一整页带纸纹、排版、贴纸与自制表情包的 PNG 快照，直接塞进酒馆发图栏，并在后台同步附带文字原文（**防止贴纸或大表情遮住文字让 AI 看不清**）。',
  '- **常驻可拖动提醒条 & 全界面状态同步**：启用后右下角出现可拖动提醒窗，点 `✕` 仅收起窗口不会取消递送，随时点 **取消启用** 即可撤回。',
  '### 2. 纸页防泛滥机制：「纸页收容筐」与「撕页销毁」',
  '- **首次遇见直发，后续重复进筐**：图鉴尚未收录某天象时触发即直发空白专属纸页；已有收录后重复撞见则静默折叠进扉页 **`纸页收容(N)`**；跨档开启 `???` 神秘模式时，新档首次真遇见会另发一张 **（新途）** 专属空白纸页。',
  '- 支持在收容筐随时 **取页 / 销毁 / 清空纸库**，每页右上支持 **撕页 → 确认撕毁**（只移出手账与该页贴纸，不抹掉大图鉴收录履历）。',
  '### 3. 跨存档专属溯源标题：铭记每一段旅程的来处',
  '- 导入过往日记或通过防炸档保险箱捞回旧忆时，老纸页顶部会专门亮出 `溯源 · 《旅程名》` 眉标（改名及快照页眉实时同步）。',
  '### 4. 「Aa 字体/纸纹」大扩展：每页独立定制 + 一键全本 + 自由导入',
  '- 支持单页独立切换 **左页 / 右页 / 全本通用**（附 `一键全本兼容` 与 `本页恢复全本`）、`11px – 26px` 字号与 5 种纸页格式（虚线/空白/横线/方格/点阵）；支持填写字体名、CSS 链接或本地上传 `.ttf / .otf / .woff2`，以及导入书页底图/平铺纸纹（淡雅垫底 / 轻纱透图 / 平铺纸纹）。',
  '### 5. 手账拼贴手感全面减负',
  '- 开启工具栏点击表情/短句/上传图片时生成位置自动避让上方工具面板；拖曳表情或移动贴纸时工具栏自动半透明隐身；选中后仅保留右下角单柄三向调宽/高/比例，配合下方微型条直接输入字号与原地改色。',
  '',
  '---',
  '## v1.3.1 既往版本回顾（2026-11-27 · v1.2.0 ~ v1.3.1）',
  '- **正文天象浮窗 & 迷你图鉴**：正文出现天象词条高亮标注，悬停/点击弹出极简浮窗与插图高清大图预览，并可跳转迷你图鉴。',
  '- **四大模块自由总控 & 天象创作台**：可随时独立开关各视觉模块；签订《天象共创公约》后可自制新天象写入世界书。',
  '- **尊位高光提醒 & 跨存档实体手账本**：触发第六层级「尊位」顶部金色氛围横幅；零 Token 随身手账支持一键拾取本轮记忆、手写便签与贴纸表情、`.txt` 跨档导入导出与「防炸档保险箱」。'
].join('\n');

function renderMiniMarkdown(md) {
  const inlineFmt = raw => {
    let s = esc(raw);
    s = s.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
    s = s.replace(/\*\*([^*]+)\*\*/g, (_, b) => `<strong>${b}</strong>`);
    return s;
  };
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inUl = false;
  const closeUl = () => { if (inUl) { out.push('</ul>'); inUl = false; } };
  for (const line of lines) {
    const t = line.trim();
    if (!t) { closeUl(); continue; }
    if (/^---+$/.test(t)) { closeUl(); out.push('<hr>'); continue; }
    if (t.startsWith('### ')) { closeUl(); out.push(`<h3>${inlineFmt(t.slice(4))}</h3>`); continue; }
    if (t.startsWith('## ')) { closeUl(); out.push(`<h2>${inlineFmt(t.slice(3))}</h2>`); continue; }
    if (t.startsWith('# ')) { closeUl(); out.push(`<h1>${inlineFmt(t.slice(2))}</h1>`); continue; }
    if (t.startsWith('> ')) { closeUl(); out.push(`<blockquote>${inlineFmt(t.slice(2))}</blockquote>`); continue; }
    if (t.startsWith('- ') || t.startsWith('* ')) {
      if (!inUl) { out.push('<ul>'); inUl = true; }
      out.push(`<li>${inlineFmt(t.slice(2))}</li>`);
      continue;
    }
    closeUl();
    out.push(`<p>${inlineFmt(t)}</p>`);
  }
  closeUl();
  return out.join('');
}

const BUILT_IN_CHANGELOGS = [
  {
    version: 'v1.3.3',
    date: '2026-11-28',
    title: '体验大修、黑名单降频、手札无损原图与云端热更常态化',
    items: [
      '「云端版本热更」永久挂载官方仓库（danxiaoniao-glitch/danhuang-astaria-weather），玩家无需手填链接，在「⚙ 模块总控」里改版本号即可拉取新版。',
      '「📜 内置更新公告弹窗」：在「⚙ 前端模块总控」直接点击即可上下滑动查看当前版本更新日志。',
      '「🚫 主动拉黑（极低频保留图鉴）」：针对“天帷大彗”等高频天象，可在总图鉴内一键主动拉黑（降至约 4% 极低权重，图鉴仍完整显示，并支持“一键全部放出”）。',
      '「手札无损原图 & 图层优先级 & 零闪回拖拽」：上传/粘贴图片保留原图画质不模糊；选中贴纸面板永远置于最上层不被遮挡；新增 顶/▲/▼/底 图层控制；修复拖拽贴纸边缘时突然闪回偏移的 bug。',
      '「📱 手机端防占满 & 空白关闭 & 紫色手札提示」：在「⚙ 模块总控」支持自由拖动调节手札本宽高；手机默认不再铺满全屏，轻点手札外空白即可直接关闭；取消正文结束自动弹日记与强制自动写入，仅在左下角点亮紫色带漏纸角标手札图标。',
      '「📬 折叠式问题反馈窗口」：在「⚙ 模块总控」底部集成带分区与固定格式模板的反馈箱，支持选传多张截图、一键复制规范格式报告或直投仓库追踪。'
    ]
  },
  {
    version: 'v1.3.2',
    date: '2026-11-27',
    title: '递给角色看、纸页收容筐、撕页销毁与单角三向排版',
    items: [
      '新增手账「递给角色看」（纯文字估算 Token / 整页快照+防遮挡文字双模）、重复触发纸页收容筐、撕页销毁与「???」跨档新途纸页。',
      '新增「Aa 字体/纸纹」单页独立定制、5 种纸页格式、自定义导入字体/底图、工具栏去杂乱表情与右下角单柄三向拉伸 + 字号直输。'
    ]
  }
];

const VEIL_PALETTE = {
  snow: 'rgba(125, 211, 252, 0.20)',
  rain: 'rgba(59, 130, 246, 0.18)',
  thunder: 'rgba(139, 92, 246, 0.22)',
  fog: 'rgba(148, 163, 184, 0.22)',
  sand_heat: 'rgba(245, 158, 11, 0.18)',
  wind: 'rgba(45, 212, 191, 0.15)',
  celestial: 'rgba(192, 132, 252, 0.16)',
  magic: 'rgba(20, 184, 166, 0.16)',
  disaster: 'rgba(220, 38, 38, 0.30)',
  sun: 'rgba(251, 191, 36, 0.08)',
  clear_night: 'rgba(99, 102, 241, 0.12)',
  partly: 'rgba(251, 191, 36, 0.06)',
  cloudy: 'rgba(148, 163, 184, 0.10)'
};

function norm(s) {
  return String(s == null ? '' : s).trim().toLowerCase()
    .replace(/（/g, '(').replace(/）/g, ')')
    .replace(/[\s\u3000]+/g, '');
}

function stripParen(s) {
  return String(s == null ? '' : s).replace(/[（(][^）)]*[）)]/g, '').trim();
}

function num(v) {
  const n = parseFloat(v);
  return isFinite(n) ? n : null;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function formatCreatureSections(entry, themeId, { mode = 'peek', canReveal = false, manual = {}, encounter = {}, peek = new Set(), browseAll = false } = {}) {
  const theme = ['journal', 'parchment', 'archive', 'minimal'].includes(themeId) ? themeId : 'journal';
  const treatments = {
    核心定义: ['aw-lore-quote aw-creature-definition', '✦'],
    生态与习性: ['aw-lore-sec aw-creature-ecology', '◈'],
    能力: ['aw-creature-abilities', '✧'],
    驯养与用途: ['aw-creature-taming', '⚒'],
    互动与用途: ['aw-creature-taming', '⚒'],
    材料价值: ['aw-lore-hook aw-creature-materials', '⚑']
  };
  const groups = new Map();
  for (const fragment of entry?.fragments || []) {
    const { key, label, group, name, text } = fragment;
    const heading = group === 'ability' ? '能力' : group === 'drop' ? '材料价值' : label;
    if (!groups.has(heading)) groups.set(heading, []);
    const items = groups.get(heading);
    const isEncounter = Object.hasOwn(encounter, key);
    const isManual = Object.hasOwn(manual, key);
    const isPeek = !isEncounter && !isManual && mode === 'peek' && peek.has(key);
    const isBrowse = !isEncounter && !isManual && !isPeek && browseAll;
    const itemLabel = group === 'field' ? label : `${heading} ${items.length + 1}`;
    const state = isEncounter ? 'encounter' : isManual ? 'manual' : (isPeek || isBrowse) ? 'peek' : 'hidden';
    const attrs = `data-aw-creature-fragment="${esc(key)}" data-aw-creature-fragment-state="${state}"`;
    const clickable = canReveal && !isEncounter && (!isManual || mode === 'story') && !isBrowse;
    if (state === 'hidden') {
      // Only coarse size buckets reach the DOM. Neither child name nor text is present in a covered row.
      const length = Array.from(`${name || ''}${text || ''}`.replace(/\s/g, '')).length;
      const width = Math.max(6, Math.min(28, 4 + Math.ceil(length / 4) * 2));
      const lines = Math.max(1, Math.min(4, Math.ceil(length / 45)));
      const mask = `<span class="aw-creature-mask" aria-hidden="true" style="--aw-mask-width:${width}em;--aw-mask-lines:${lines}"></span>`;
      const actionDesc = mode === 'story' ? '告诉故事正文' : '临时偷看';
      items.push(clickable
        ? `<button type="button" class="aw-creature-fragment" ${attrs} aria-pressed="false" aria-label="${esc(itemLabel)}：${actionDesc}" title="点击翻开（${actionDesc}）">${mask}</button>`
        : `<div class="aw-creature-fragment" ${attrs}>${mask}</div>`);
      continue;
    }
    const content = `<div class="aw-creature-child">${group !== 'field' && name ? `<strong class="aw-lore-chip aw-creature-child-name">${esc(name)}</strong>` : ''}<div class="aw-lore-txt">${esc(text)}</div></div>`;
    const titleHint = isPeek ? '仅临时偷看 · 点击盖回遮罩' : isManual ? '已告诉故事正文 · 点击盖回遮罩' : '';
    items.push(clickable
      ? `<button type="button" class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs} aria-pressed="true" aria-label="${esc(itemLabel)}：${isPeek ? '盖回遮罩' : '收回手动点亮'}" title="${esc(titleHint)}">${content}</button>`
      : `<div class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs}${titleHint ? ` title="${esc(titleHint)}"` : ''}>${content}</div>`);
  }
  const sections = [];
  if (theme === 'parchment') sections.push('<div class="aw-lore-scroll-div" aria-hidden="true">══ ✦ ══</div>');
  for (const [label, items] of groups) {
    const [style, icon] = Object.hasOwn(treatments, label) ? treatments[label] : ['aw-lore-sec', ''];
    sections.push(`<section class="${style}" data-aw-creature-section="${esc(label)}">
      <h3 class="aw-lore-lbl aw-creature-heading">${icon ? `<span aria-hidden="true">${icon}</span> ` : ''}${esc(label)}</h3>
      <div class="aw-creature-items">${items.join('')}</div>
    </section>`);
  }
  if (!groups.size) sections.push('<div class="aw-lore-para">暂无可点亮的档案字段。</div>');
  return `<div class="aw-creature-dossier" data-aw-creature-theme="${theme}">${sections.join('')}</div>`;
}

function createMapUiController(host, options) {
  const opts = options || {};
  const UI = {
    doc: null,
    canvas: null,
    overlayHost: null,
    svg: null,
    eternalVeil: null,
    fxCanvas: null,
    badgesHost: null,
    toolbar: null,
    settingsPop: null,
    modulesPop: null,
    astroBar: null,
    detailCard: null,
    codexModal: null,
    subRegPop: null,
    refEls: [],
    markerById: {},
    markerIdx: {},
    placeNamesById: {},
    k: 0,
    ox: 0,
    oy: 0,
    estimated: false,
    estSize: null,
    msgId: null,
    snapshot: null,
    selectedRegionId: null,
    forecastMode: false,
    settingsOpen: false,
    modulesOpen: false,
    subRegOpen: false,
    subRegRegionId: '',
    detailSubRegionMap: {},
    toolbarCollapsed: true,
    windowScales: { subreg: 1, settings: 1, modules: 1 },
    hudPos: {},
    hudEditMode: false,
    hudEditTarget: 'toolbar',
    hudEditor: null,
    codexOpen: false,
    codexDomain: 'weather',
    creatureCodex: {
      category: 'all', level: 'all', status: 'all', search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 0, peekEntry: '', peekFields: new Set(), confirmDialog: null, lightbox: null, pending: false
    },
    codexBrowseAll: false,
    codexFilterStatus: 'all', // 'all' | 'here' | 'unlocked' | 'chased' | 'blacklisted' | 'muted'
    codexFilterTier: 'all',
    codexSearch: '',
    codexSelectedName: '',
    phenologySelectedId: '',
    codexRadarExpanded: false,
    codexTheme: 'journal', // 'journal' | 'parchment' | 'archive' | 'minimal'
    codexStyleMenuOpen: false,
    codexTierMenuOpen: false,
    codexPrefMenuOpen: false,
    codexDevOpen: false,
    codexCovenantOpen: false,
    _covChecks: [false, false, false, false],
    covenantSigned: false,
    modMapView: true,
    modTextFloat: true,
    modMemoBook: false,
    memoExplicit: false,
    modMemoAutoCollect: false,
    textFloatFontSize: 15,
    realismMode: 'atmosphere', // 'atmosphere' | 'realism' (beta)
    weatherBracket: DEFAULT_WEATHER_BRACKET,
    bracketDraft: DEFAULT_WEATHER_BRACKET,
    memoWidthPct: 0,
    memoHeightPct: 0,
    cdnStatusMsg: '',
    changelogOpen: false,
    changelogModal: null,
    changelogEditMode: false,
    changelogDraft: '',
    changelogStatusMsg: '',
    feedbackOpen: false,
    feedbackCategory: 'bug',
    feedbackBody: '',
    feedbackExpect: '',
    feedbackContact: '',
    feedbackStatusMsg: '',
    _lastCxFilterSig: '',
    devForm: null,
    showMageTuner: false,
    iconMode: 'svg', // 'svg' | 'emoji'
    fxLevel: 'dynamic', // 'off' | 'veil' | 'dynamic'
    showVeil: true,
    markerOpacity: 0, // 0..100 (0 = hide native city markers cleanly in Forecast Mode)
    cardWidth: 350, // 240..520 px
    cardMaxHeightPct: 76, // 45..92 %
    fontScale: 1, // 0.9 | 1 | 1.15
    badgeScale: 1, // 0.65..1.30
    badgeTheme: 'serif', // 'serif' | 'scroll' | 'glass' | 'clean'
    candsCollapsed: true,
    astroCollapsed: false,
    showCornerBadge: true,
    observer: null,
    badgeMap: {},
    veilMap: {},
    ringMap: {},
    gradMap: {},
    rafId: null,
    fxLastTs: 0,
    fxParticles: null,
    dragCleanup: null,
    mountedTimer: null,
    destroyed: false
  };

  function loadPrefs() {
    try {
      const raw = (host.localStorage || localStorage).getItem(PREFS_KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (o.iconMode === 'svg' || o.iconMode === 'emoji') UI.iconMode = o.iconMode;
      if (o.fxLevel === 'off' || o.fxLevel === 'veil' || o.fxLevel === 'dynamic') {
        UI.fxLevel = o.fxLevel;
      } else if (typeof o.showVeil === 'boolean') {
        UI.fxLevel = o.showVeil ? 'dynamic' : 'off';
      }
      UI.showVeil = UI.fxLevel !== 'off';
      if (typeof o.astroCollapsed === 'boolean') UI.astroCollapsed = o.astroCollapsed;
      if (typeof o.candsCollapsed === 'boolean') UI.candsCollapsed = o.candsCollapsed;
      if (typeof o.showCornerBadge === 'boolean') UI.showCornerBadge = o.showCornerBadge;
      if (typeof o.markerOpacity === 'number' && isFinite(o.markerOpacity)) {
        UI.markerOpacity = Math.max(0, Math.min(100, Math.round(o.markerOpacity)));
      }
      if (typeof o.cardWidth === 'number' && isFinite(o.cardWidth)) {
        UI.cardWidth = Math.max(240, Math.min(540, Math.round(o.cardWidth)));
      }
      if (typeof o.cardMaxHeightPct === 'number' && isFinite(o.cardMaxHeightPct)) {
        UI.cardMaxHeightPct = Math.max(40, Math.min(92, Math.round(o.cardMaxHeightPct)));
      }
      if (typeof o.fontScale === 'number' && isFinite(o.fontScale)) {
        UI.fontScale = Math.max(0.85, Math.min(1.25, o.fontScale));
      }
      if (typeof o.badgeScale === 'number' && isFinite(o.badgeScale)) {
        UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(o.badgeScale.toFixed(2))));
      }
      if (o.badgeTheme === 'serif' || o.badgeTheme === 'scroll' || o.badgeTheme === 'glass' || o.badgeTheme === 'clean') {
        UI.badgeTheme = o.badgeTheme;
      }
      if (o.codexTheme === 'journal' || o.codexTheme === 'parchment' || o.codexTheme === 'archive' || o.codexTheme === 'minimal') {
        UI.codexTheme = o.codexTheme;
      }
      if (typeof o.modMapView === 'boolean') UI.modMapView = o.modMapView;
      if (typeof o.modTextFloat === 'boolean') UI.modTextFloat = o.modTextFloat;
      if ((o.prefsVer && String(o.prefsVer) >= '1.5.3') || o.memoExplicit === true) {
        if (typeof o.modMemoBook === 'boolean') UI.modMemoBook = o.modMemoBook;
        UI.memoExplicit = Boolean(o.memoExplicit);
      } else {
        UI.modMemoBook = false;
        UI.memoExplicit = false;
      }
      if (typeof o.modMemoAutoCollect === 'boolean') UI.modMemoAutoCollect = o.modMemoAutoCollect;
      if (typeof o.toolbarCollapsed === 'boolean') UI.toolbarCollapsed = o.toolbarCollapsed;
      if (typeof o.textFloatFontSize === 'number' && isFinite(o.textFloatFontSize)) {
        UI.textFloatFontSize = Math.max(12, Math.min(22, Math.round(o.textFloatFontSize)));
      }
      if (o.realismMode === 'realism' || o.realismMode === 'atmosphere') UI.realismMode = o.realismMode;
      if (typeof o.weatherBracket === 'string' && o.weatherBracket.trim()) {
        UI.weatherBracket = parseBracketPair(o.weatherBracket).raw;
        UI.bracketDraft = UI.weatherBracket;
      }
      if (typeof o.memoWidthPct === 'number' && isFinite(o.memoWidthPct)) {
        UI.memoWidthPct = o.memoWidthPct <= 0 ? 0 : Math.max(55, Math.min(98, Math.round(o.memoWidthPct)));
      }
      if (typeof o.memoHeightPct === 'number' && isFinite(o.memoHeightPct)) {
        UI.memoHeightPct = o.memoHeightPct <= 0 ? 0 : Math.max(40, Math.min(94, Math.round(o.memoHeightPct)));
      }
      if (typeof o.covenantSigned === 'boolean') UI.covenantSigned = o.covenantSigned;
      // Older hudPos records included implicit coordinates. Only load explicit v1.5.4 layout edits.
      for (const key of ['toolbar', 'astro', 'detail']) {
        const pos = o.hudLayout && o.hudLayout[key];
        if (!pos || typeof pos !== 'object') continue;
        const clean = {};
        if (Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
          clean.x = clampUnit(pos.x);
          clean.y = clampUnit(pos.y);
        }
        if (Number.isFinite(pos.scale)) clean.scale = clampWindowScale(pos.scale);
        UI.hudPos[key] = clean;
      }
      for (const key of Object.keys(UI.windowScales)) {
        const scale = o.windowScales && o.windowScales[key];
        if (Number.isFinite(scale)) UI.windowScales[key] = clampWindowScale(scale);
      }
    } catch (e) { /* ignore */ }
  }

  function savePrefs() {
    try {
      (host.localStorage || localStorage).setItem(PREFS_KEY, JSON.stringify({
        prefsVer: '1.5.5',
        iconMode: UI.iconMode,
        fxLevel: UI.fxLevel,
        showVeil: UI.fxLevel !== 'off',
        astroCollapsed: UI.astroCollapsed,
        candsCollapsed: UI.candsCollapsed,
        showCornerBadge: UI.showCornerBadge,
        markerOpacity: UI.markerOpacity,
        cardWidth: UI.cardWidth,
        cardMaxHeightPct: UI.cardMaxHeightPct,
        fontScale: UI.fontScale,
        badgeScale: UI.badgeScale,
        badgeTheme: UI.badgeTheme,
        codexTheme: UI.codexTheme,
        modMapView: UI.modMapView,
        modTextFloat: UI.modTextFloat,
        modMemoBook: UI.modMemoBook,
        memoExplicit: UI.memoExplicit,
        modMemoAutoCollect: UI.modMemoAutoCollect,
        toolbarCollapsed: UI.toolbarCollapsed,
        textFloatFontSize: UI.textFloatFontSize,
        realismMode: UI.realismMode,
        weatherBracket: UI.weatherBracket,
        memoWidthPct: UI.memoWidthPct,
        memoHeightPct: UI.memoHeightPct,
        covenantSigned: UI.covenantSigned,
        windowScales: UI.windowScales,
        hudLayout: UI.hudPos
      }));
    } catch (e) { /* ignore */ }
  }

  function rectInTop(win, rect) {
    let x = rect.left, y = rect.top, w = win, guard = 0;
    const topW = host.top || host;
    while (w && w !== topW && guard++ < 12) {
      let fe = null;
      try { fe = w.frameElement; } catch (e) { break; }
      if (!fe) break;
      let r = null;
      try { r = fe.getBoundingClientRect(); } catch (e) { break; }
      x += r.left;
      y += r.top;
      let pd = null;
      try { pd = fe.ownerDocument; } catch (e) { break; }
      w = pd && pd.defaultView;
    }
    return { x, y, w: rect.width, h: rect.height };
  }

  function visibleAreaInTop(win, rect) {
    let r = null;
    try { r = rectInTop(win, rect); } catch (e) { return 0; }
    let vw = 0, vh = 0;
    try {
      const t = host.top || host;
      vw = t.innerWidth || 0;
      vh = t.innerHeight || 0;
    } catch (e) {
      vw = host.innerWidth || 0;
      vh = host.innerHeight || 0;
    }
    if (!vw || !vh) return r.w * r.h;
    const ix = Math.max(0, Math.min(r.x + r.w, vw) - Math.max(r.x, 0));
    const iy = Math.max(0, Math.min(r.y + r.h, vh) - Math.max(r.y, 0));
    return ix * iy;
  }

  function classifyMapPage(canvas) {
    let el = canvas, depth = 0, isStatus = false, isOther = false;
    while (el && depth++ < 16) {
      try {
        const page = el.getAttribute && el.getAttribute('data-page');
        if (page) {
          if (page === 'map') isStatus = true;
          else isOther = true;
        }
        const cls = el.classList;
        if (cls && (cls.contains('creator-app') || cls.contains('location-map'))) isOther = true;
      } catch (e) { /* ignore */ }
      el = el.parentElement;
    }
    return { isStatus, isOther };
  }

  function findMap() {
    const wins = [], docs = [];
    const seenW = new Set(), seenD = new Set();
    const pushW = (w) => { try { if (w && !seenW.has(w)) { seenW.add(w); wins.push(w); } } catch (e) { /* ignore */ } };
    let topW = host;
    try { if (host.top) topW = host.top; } catch (e) { /* ignore */ }
    pushW(topW);
    pushW(host);
    for (let i = 0; i < wins.length && i < 40; i++) {
      let fr = null;
      try { fr = wins[i].frames; } catch (e) { continue; }
      if (!fr) continue;
      for (let k = 0; k < fr.length && k < 40; k++) pushW(fr[k]);
    }
    wins.forEach(w => {
      let d = null;
      try { d = w.document; } catch (e) { /* ignore */ }
      if (d && !seenD.has(d)) { seenD.add(d); docs.push(d); }
    });

    const cands = [];
    const seenCanvas = new Set();
    docs.forEach((d, di) => {
      let list = [];
      try { list = Array.from(d.querySelectorAll('.openseadragon-canvas')); } catch (e) { return; }
      for (const canvas of list) {
        if (seenCanvas.has(canvas) || !canvas.isConnected) continue;
        seenCanvas.add(canvas);
        let anc = canvas.parentElement, isNav = false, g = 0;
        while (anc && g++ < 6) {
          if (anc.classList && anc.classList.contains('openseadragon-navigator')) { isNav = true; break; }
          anc = anc.parentElement;
        }
        if (isNav) continue;
        const page = classifyMapPage(canvas);
        if (!page.isStatus && page.isOther) continue;
        if (!canvas.parentElement) continue;
        let r = null;
        try { r = canvas.getBoundingClientRect(); } catch (e) { /* ignore */ }
        if (!r || r.width * r.height <= 0) continue;
        let overlayHost = null;
        try {
          const wrap = canvas.querySelector('.openseadragon-overlay-wrapper');
          if (wrap && wrap.parentElement) overlayHost = wrap.parentElement;
        } catch (e) { /* ignore */ }
        let Win = null;
        try { Win = d.defaultView; } catch (e) { /* ignore */ }
        cands.push({
          doc: d,
          canvas,
          overlayHost,
          area: r.width * r.height,
          vis: visibleAreaInTop(Win, r),
          docIndex: di
        });
      }
    });
    if (!cands.length) return null;
    cands.sort((a, b) => (b.vis - a.vis) || (b.docIndex - a.docIndex) || (b.area - a.area));
    let best = cands[0];
    const cur = UI.canvas ? cands.find(c => c.canvas === UI.canvas) : null;
    if (cur && cur.canvas && cur.canvas.isConnected && best.canvas !== cur.canvas) {
      if (cur.vis === 0 && best.vis === 0) best = cur;
      else if (cur.vis > 0 && best.vis < cur.vis * 1.4) best = cur;
    }
    return best;
  }

  function refreshMarkerIndex() {
    let markers = [];
    try {
      const chr = typeof host.getVariables === 'function' ? host.getVariables({ type: 'character' }) : null;
      if (chr && Array.isArray(chr.map_markers)) markers = chr.map_markers;
    } catch (e) { markers = []; }

    const byName = {}, byId = {};
    for (const m of markers) {
      if (!m || !m.name || !m.position) continue;
      const nx = num(m.position.nx), ny = num(m.position.ny);
      if (nx == null || ny == null) continue;
      const rec = { nx, ny, id: m.id ? String(m.id) : '', name: String(m.name), group: String(m.group || '') };
      const k = norm(m.name);
      if (k && !byName[k]) byName[k] = rec;
      const stem = norm(stripParen(m.name));
      if (stem && !byName[stem]) byName[stem] = rec;
      if (rec.id) byId[rec.id] = rec;
    }
    UI.markerIdx = byName;
    UI.markerById = byId;
  }

  function markerIdOf(el) {
    try {
      if (el.dataset && el.dataset.markerId) return String(el.dataset.markerId);
      const inner = el.querySelector ? el.querySelector('[data-marker-id]') : null;
      if (inner && inner.dataset && inner.dataset.markerId) return String(inner.dataset.markerId);
    } catch (e) { /* ignore */ }
    return '';
  }

  function setupRefs() {
    const hostEl = UI.overlayHost, doc = UI.doc;
    if (!hostEl || !doc) return [];
    refreshMarkerIndex();
    const wraps = Array.from(hostEl.querySelectorAll('.openseadragon-overlay-wrapper'));
    const all = [];
    for (const el of wraps) {
      const name = (el.textContent || '').trim();
      const mid = markerIdOf(el);
      const m = (mid && UI.markerById[mid]) || UI.markerIdx[norm(name)] || UI.markerIdx[norm(stripParen(name))];
      if (!m) continue;
      all.push({
        el,
        name: m.name,
        nx: m.nx,
        ny: m.ny,
        hw: (el.offsetWidth || 18) / 2,
        hh: (el.offsetHeight || 18) / 2
      });
    }
    if (all.length < 2) {
      UI.refEls = all;
      return all;
    }
    const pick = new Set();
    const byNx = all.slice().sort((a, b) => a.nx - b.nx);
    const byNy = all.slice().sort((a, b) => a.ny - b.ny);
    pick.add(byNx[0]);
    pick.add(byNx[byNx.length - 1]);
    pick.add(byNy[0]);
    pick.add(byNy[byNy.length - 1]);
    UI.refEls = Array.from(pick);
    return UI.refEls;
  }

  function collectRefs() {
    if (UI.refEls.some(r => !r.el.isConnected)) {
      UI.refEls = [];
      return [];
    }
    return UI.refEls.map(r => {
      r.left = num(r.el.style.left);
      r.top = num(r.el.style.top);
      return r;
    }).filter(r => r.left != null && r.top != null);
  }

  function solveTransform(refs) {
    if (!refs || refs.length < 2) return false;
    const pts = refs.map(r => ({
      u: r.nx * IMG_W,
      v: r.ny * IMG_H,
      X: r.left + r.hw,
      Y: r.top + r.hh
    }));
    const n = pts.length;
    const mu = pts.reduce((s, p) => s + p.u, 0) / n;
    const mv = pts.reduce((s, p) => s + p.v, 0) / n;
    const mX = pts.reduce((s, p) => s + p.X, 0) / n;
    const mY = pts.reduce((s, p) => s + p.Y, 0) / n;
    let nu = 0, de = 0;
    for (const p of pts) {
      nu += (p.u - mu) * (p.X - mX) + (p.v - mv) * (p.Y - mY);
      de += (p.u - mu) * (p.u - mu) + (p.v - mv) * (p.v - mv);
    }
    if (!de) return false;
    const k = nu / de;
    if (!isFinite(k) || Math.abs(k) < 1e-9) return false;
    UI.k = k;
    UI.ox = mX - k * mu;
    UI.oy = mY - k * mv;
    return true;
  }

  function estimateTransform() {
    const canvas = UI.canvas;
    if (!canvas) return false;
    const W = canvas.clientWidth || canvas.offsetWidth || 0;
    const H = canvas.clientHeight || canvas.offsetHeight || 0;
    if (!W || !H) return false;
    if (UI.estimated && UI.estSize && UI.estSize.w === W && UI.estSize.h === H) return true;
    const aspect = IMG_W / IMG_H;
    const fitW = Math.min(W, H * aspect);
    const fitH = fitW / aspect;
    const k = fitW / IMG_W;
    if (!isFinite(k) || k <= 0) return false;
    UI.k = k;
    UI.ox = (W - fitW) / 2;
    UI.oy = (H - fitH) / 2;
    UI.estSize = { w: W, h: H };
    return true;
  }

  function toCanvasPx(nx, ny) {
    return [
      UI.k * (nx * IMG_W) + UI.ox,
      UI.k * (ny * IMG_H) + UI.oy
    ];
  }

  function detectMessageId(doc) {
    if (!doc) return null;
    const win = doc.defaultView;
    try {
      if (win && typeof win.getCurrentMessageId === 'function') {
        const id = win.getCurrentMessageId();
        if (typeof id === 'number' && id >= 0) return id;
      }
    } catch (e) { /* ignore */ }
    try {
      let el = win && win.frameElement;
      for (let i = 0; el && i < 14; i++) {
        const v = el.getAttribute && el.getAttribute('mesid');
        if (v != null && v !== '' && isFinite(Number(v))) return Number(v);
        el = el.parentElement;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  const STYLE_VER = '1.5.6-creature-polish-v2' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');

  function ensureStyles(doc) {
    if (!doc) return;
    const prev = doc.getElementById('__astaria_weather_css__');
    if (prev && prev.getAttribute && prev.getAttribute('data-aw-style-ver') === STYLE_VER) return;
    const st = prev || doc.createElement('style');
    st.id = '__astaria_weather_css__';
    if (typeof st.setAttribute === 'function') st.setAttribute('data-aw-style-ver', STYLE_VER);
    st.textContent = `
      @keyframes awPulseDisaster {
        0%, 100% { transform: translate(-50%, -50%) scale(var(--aw-badge-scale, 1)); box-shadow: 0 0 0 0 rgba(220,38,38,0.45); }
        50% { transform: translate(-50%, -50%) scale(calc(var(--aw-badge-scale, 1) * 1.04)); box-shadow: 0 0 0 7px rgba(220,38,38,0); }
      }
      @keyframes awHereRing {
        0% { transform: rotate(45deg) scale(0.85); opacity: 0.72; }
        75% { transform: rotate(45deg) scale(2.05); opacity: 0; }
        100% { transform: rotate(45deg) scale(2.05); opacity: 0; }
      }
      @keyframes awHereDot {
        0%, 100% { transform: rotate(45deg) scale(0.92); opacity: 0.88; }
        50% { transform: rotate(45deg) scale(1.16); opacity: 1; }
      }
      #__aw_toolbar__ {
        position: absolute; top: 10px; right: 10px; z-index: 8920;
        max-width: calc(100% - 20px);
        display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex-wrap: wrap;
        font-family: "Noto Serif SC", "Microsoft YaHei", serif;
        pointer-events: auto; user-select: none;
        transform-origin: top right;
      }
      .aw-corner-pop {
        --aw-window-right: 10px;
        --aw-window-max-height: min(var(--aw-window-height), calc((var(--aw-window-room-y, 100% - 62px)) / var(--aw-window-scale, 1)));
        position: absolute; top: 44px; right: var(--aw-window-right); box-sizing: border-box;
        width: min(var(--aw-window-width), calc((var(--aw-window-room-x, 100% - 20px)) / var(--aw-window-scale, 1)));
        max-height: var(--aw-window-max-height);
        display: none; flex-direction: column; overflow: hidden;
        transform-origin: top right; transform: scale(var(--aw-window-scale, 1));
      }
      .aw-corner-scroll {
        min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch; padding: 8px 10px 38px;
      }
      #__aw_subreg_pop__ {
        z-index: 8932; --aw-window-width: 340px;
        --aw-window-height: 420px;
        height: var(--aw-window-max-height);
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11.5px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 10px 28px rgba(0,0,0,0.34);
        backdrop-filter: blur(6px);
        pointer-events: auto; overflow: hidden;
      }
      #__aw_subreg_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-subreg-head {
        flex-shrink: 0;
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 9px 11px 7px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
        background: var(--aw-sub-head-bg, transparent);
      }
      .aw-subreg-tabs {
        flex-shrink: 0; min-height: 36px; align-items: center;
        display: flex; gap: 5px; overflow-x: auto; padding: 6px 10px; scrollbar-width: thin;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
      }
      .aw-subreg-tabs .aw-chip { flex-shrink: 0; line-height: 1.35; white-space: nowrap; }
      .aw-subreg-list {
        flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch; padding: 7px 10px 30px;
        display: flex; flex-direction: column; gap: 6px;
      }
      .aw-corner-pop > .aw-resize-grip {
        position: absolute; left: 5px; bottom: 5px; margin: 0; float: none; z-index: 4;
      }
      .aw-subreg-row {
        display: flex; flex-direction: column; gap: 4px; padding: 7px 9px; border-radius: 8px; min-width: 0;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(180,150,100,0.08)) 65%, transparent);
      }
      .aw-subreg-row--special {
        border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #b45309) 85%, #d97706);
      }
      .aw-subreg-row--here {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-subreg-bars {
        display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center;
        font-size: 9.5px; color: var(--theme-text-muted, #7d6b56);
      }
      .aw-subreg-bar-item { display: inline-flex; align-items: center; gap: 4px; }
      .aw-subreg-bar-track {
        width: 32px; height: 4px; border-radius: 999px; overflow: hidden;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 24%, transparent);
      }
      .aw-subreg-bar-fill { display: block; height: 100%; border-radius: 999px; }
      .aw-btn {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 5px 11px; border-radius: 999px; cursor: pointer;
        font-size: 11.5px; font-weight: 600; letter-spacing: 0.3px;
        border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.45));
        background: var(--theme-card-bg, rgba(246, 238, 220, 0.92));
        color: var(--theme-text-primary, #2e2216);
        box-shadow: 0 2px 10px rgba(0,0,0,0.22);
        backdrop-filter: blur(4px);
        transition: all 0.16s ease;
      }
      .aw-btn:hover { filter: brightness(1.05); transform: translateY(-1px); }
      .aw-btn--active {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-btn--mini { padding: 4px 8px; font-size: 10.5px; font-weight: 500; }
      .aw-corner-pill {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 4px 10px; border-radius: 999px; font-size: 11px;
        border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.35));
        background: var(--theme-card-bg, rgba(246, 238, 220, 0.88));
        color: var(--theme-text-secondary, #5a4632);
        box-shadow: 0 2px 8px rgba(0,0,0,0.16);
        cursor: pointer;
      }
      #__aw_badges__ {
        position: absolute; inset: 0; pointer-events: none; z-index: 8820; overflow: hidden;
      }
      .aw-region-badge {
        position: absolute; transform: translate(-50%, -50%) scale(var(--aw-badge-scale, 1));
        pointer-events: auto; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
        padding: 3px 9px; border-radius: 999px;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.52));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.94)) 92%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: 11px/1.3 "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, serif;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 2px 9px rgba(24,16,8,0.30);
        backdrop-filter: blur(4px);
        white-space: nowrap;
        transition: transform 0.14s ease, border-color 0.14s ease;
      }
      .aw-badges--serif .aw-badge-name { letter-spacing: 0.6px; font-size: 11px; }
      .aw-badges--scroll .aw-region-badge {
        border-radius: 7px;
        border-color: rgba(152, 115, 62, 0.72);
        background: linear-gradient(180deg, rgba(249, 240, 218, 0.96), rgba(235, 218, 184, 0.94));
        color: #352514;
        box-shadow: inset 0 0 0 1px rgba(176, 138, 80, 0.25), 0 3px 10px rgba(24, 15, 6, 0.34);
      }
      .aw-badges--scroll .aw-badge-name { letter-spacing: 0.75px; font-size: 11px; }
      .aw-badges--scroll .aw-badge-spec { color: #a14912; }
      .aw-badges--glass .aw-region-badge {
        background: rgba(20, 24, 36, 0.84);
        border-color: rgba(214, 178, 114, 0.45);
        color: #f3ece0;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 3px 12px rgba(0,0,0,0.42);
      }
      .aw-badges--glass .aw-badge-spec { color: #fbbf24; }
      .aw-badges--clean .aw-region-badge {
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 2px 8px rgba(0,0,0,0.26);
      }
      .aw-badges--clean .aw-badge-name { letter-spacing: 0.2px; font-size: 10.5px; }
      .aw-region-badge:hover {
        transform: translate(-50%, -54%) scale(calc(var(--aw-badge-scale, 1) * 1.05));
        z-index: 8850;
      }
      .aw-region-badge--selected {
        border-color: var(--theme-primary-bg, #9a3f2e);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #9a3f2e) 35%, transparent), 0 4px 12px rgba(0,0,0,0.32);
        z-index: 8851;
      }
      .aw-region-badge--here {
        border-color: rgba(217, 119, 6, 0.82);
        box-shadow: 0 0 0 1.5px rgba(217, 119, 6, 0.24), 0 3px 10px rgba(0,0,0,0.3);
      }
      .aw-region-badge.aw-region-badge--disaster {
        border-color: #dc2626;
        background: rgba(65, 16, 16, 0.92);
        color: #fee2e2;
        animation: awPulseDisaster 2.2s ease-in-out infinite;
      }
      .aw-here-beacon {
        position: relative; display: inline-flex; align-items: center; justify-content: center;
        width: 10px; height: 10px; margin-left: 4px; vertical-align: middle; flex-shrink: 0;
      }
      .aw-here-pulse {
        position: absolute; inset: 2px; border-radius: 1.5px;
        border: 1.3px solid #d97706;
        animation: awHereRing 2.4s ease-out infinite;
      }
      .aw-here-dot {
        width: 5.5px; height: 5.5px; border-radius: 1px;
        background: #d97706;
        box-shadow: 0 0 4px rgba(217, 119, 6, 0.65);
        animation: awHereDot 2.4s ease-in-out infinite;
      }
      html:not([data-theme-mode="light"]) .aw-here-dot, .aw-badges--glass .aw-here-dot { background: #fbbf24; }
      html:not([data-theme-mode="light"]) .aw-here-pulse, .aw-badges--glass .aw-here-pulse { border-color: #fbbf24; }
      .aw-badge-text { display: flex; flex-direction: column; line-height: 1.24; }
      .aw-badge-name { font-weight: 700; font-size: 11px; opacity: 0.94; display: inline-flex; align-items: center; }
      .aw-badge-weather { font-size: 10px; opacity: 0.86; }
      .aw-badge-spec { font-size: 9.5px; color: #b45309; font-weight: 700; }
      .aw-region-badge--disaster .aw-badge-spec { color: #fca5a5; }
      html:not([data-theme-mode="light"]) .aw-badge-spec { color: #fbbf24; }
      #__aw_astro_bar__ {
        position: absolute; left: 10px; bottom: 10px; z-index: 8910;
        max-width: min(560px, calc(100% - 290px));
        display: flex; flex-direction: column; align-items: flex-start; gap: 5px;
        background: transparent; border: none; box-shadow: none; padding: 0;
        font: 11px/1.55 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        pointer-events: none;
      }
      .aw-global-stack {
        display: flex; flex-direction: column; align-items: flex-start; gap: 4px;
        max-width: 100%; pointer-events: none;
      }
      .aw-global-banner {
        display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap;
        max-width: 100%; padding: 3px 9px; border-radius: 999px;
        font-size: 10.5px; font-weight: 700; line-height: 1.35;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.5));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.94)) 92%, transparent);
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 3px 12px rgba(0,0,0,0.24);
        backdrop-filter: blur(5px);
        pointer-events: auto; cursor: pointer;
      }
      .aw-global-banner--warn {
        background: rgba(127, 29, 29, 0.88);
        border-color: rgba(248, 113, 113, 0.6);
        color: #fee2e2;
      }
      .aw-global-banner--mana {
        background: color-mix(in srgb, #065f46 22%, var(--theme-card-bg, rgba(247, 239, 222, 0.95)));
        border-color: rgba(16, 185, 129, 0.55);
        color: var(--theme-text-primary, #064e3b);
      }
      .aw-global-banner--sovereign {
        flex-wrap: nowrap; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        background: color-mix(in srgb, #92400e 16%, var(--theme-card-bg, rgba(247, 239, 222, 0.96)));
        border-color: rgba(180, 130, 56, 0.62);
        color: var(--theme-text-primary, #5c3a16);
      }
      .aw-astro-card {
        width: 100%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.45));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.95)) 94%, transparent);
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 4px 18px rgba(0,0,0,0.28);
        backdrop-filter: blur(5px);
        pointer-events: auto;
      }
      .aw-astro-head {
        display: flex; align-items: center; gap: 8px; padding: 6px 10px; cursor: pointer;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, rgba(130,100,62,0.3)) 70%, transparent);
      }
      .aw-astro-head--collapsed { border-bottom: none; }
      .aw-astro-title { font-weight: 700; font-size: 11.5px; letter-spacing: 0.4px; }
      .aw-astro-body { padding: 7px 10px; display: flex; flex-direction: column; gap: 5px; }
      .aw-moons-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
      .aw-moon-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; }
      .aw-moon-orb {
        display: inline-block; width: 10px; height: 10px; border-radius: 50%;
        background: var(--moon-tint, #e2e8f0); border: 1px solid rgba(0,0,0,0.25);
      }
      .aw-astro-meta { font-size: 10.5px; color: var(--theme-text-secondary, #5c4935); display: flex; flex-wrap: wrap; gap: 4px 10px; }
      .aw-astro-upcoming { display: flex; flex-wrap: wrap; gap: 4px; }
      .aw-tag-pill {
        padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 600;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 12%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 35%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-tag-pill--warn { background: rgba(220,38,38,0.14); border-color: rgba(220,38,38,0.45); color: #dc2626; }
      #__aw_settings_pop__ {
        z-index: 8925; --aw-window-width: 256px;
        --aw-window-height: 62%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 8px 26px rgba(0,0,0,0.34);
        backdrop-filter: blur(6px);
        pointer-events: auto;
      }
      #__aw_settings_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-set-row { display: flex; flex-direction: column; gap: 3px; padding: 5px 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent); }
      .aw-set-row:first-of-type { border-top: none; padding-top: 2px; }
      .aw-set-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 700; font-size: 11px; }
      .aw-set-val { font-weight: 600; font-size: 10.5px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-slider { width: 100%; accent-color: var(--theme-primary-bg, #8b3a2b); cursor: pointer; height: 18px; touch-action: pan-x; }
      .aw-markers-locked .openseadragon-overlay-wrapper,
      .aw-markers-locked .openseadragon-overlay-wrapper * {
        pointer-events: none !important;
      }
      .aw-markers-hidden .openseadragon-overlay-wrapper,
      .aw-markers-hidden .openseadragon-overlay-wrapper * {
        visibility: hidden !important;
        pointer-events: none !important;
      }
      .aw-chip-row { display: flex; flex-wrap: wrap; gap: 4px; }
      .aw-chip {
        padding: 2px 7px; border-radius: 999px; font-size: 10px; cursor: pointer;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.45));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-chip--on {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      #__aw_detail_card__ {
        position: absolute; top: 48px; right: 10px; z-index: 8930;
        width: min(var(--aw-card-w, 350px), calc(100% - 20px));
        max-height: min(var(--aw-card-mh, 76%), calc(100% - 62px));
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11.5px * var(--aw-font-scale, 1))/1.6 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 8px 26px rgba(0,0,0,0.36);
        backdrop-filter: blur(6px);
        pointer-events: auto;
        padding: 10px 12px 14px 12px;
      }
      #__aw_detail_card__::-webkit-scrollbar, .aw-corner-scroll::-webkit-scrollbar, .aw-subreg-list::-webkit-scrollbar { width: 5px; }
      #__aw_detail_card__::-webkit-scrollbar-thumb, .aw-corner-scroll::-webkit-scrollbar-thumb, .aw-subreg-list::-webkit-scrollbar-thumb {
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 55%, transparent);
        border-radius: 999px;
      }
      .aw-resize-grip {
        position: sticky; bottom: -10px; float: left; margin: 4px 8px -8px -6px;
        width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
        border-radius: 7px; cursor: nesw-resize; touch-action: none; user-select: none;
        font-size: 13px; font-weight: 700; opacity: 0.82;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248,241,226,0.96)) 92%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 65%, transparent);
        color: var(--theme-text-secondary, #5c4935);
        box-shadow: 0 2px 6px rgba(0,0,0,0.16);
      }
      .aw-resize-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #8b3a2b); }
      #__aw_detail_card__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
      .aw-card-title { font-size: calc(13px * var(--aw-font-scale, 1)); font-weight: 800; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .aw-close-btn {
        background: transparent; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 60%, transparent);
        color: var(--theme-text-secondary, #5c4935); border-radius: 6px; cursor: pointer; padding: 1px 7px; font-size: 11px; flex-shrink: 0;
      }
      .aw-card-sec { margin-top: 8px; padding-top: 7px; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); }
      .aw-sec-label { font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-text-secondary, #6b543c); margin-bottom: 4px; }
      .aw-periods-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
      .aw-period-cell {
        display: flex; flex-direction: column; align-items: center; gap: 2px;
        padding: 4px 3px; border-radius: 6px; text-align: center; font-size: calc(10px * var(--aw-font-scale, 1));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 70%, transparent);
        border: 1px solid transparent;
      }
      .aw-period-cell--now {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent);
        font-weight: 700;
      }
      .aw-forecast-row {
        display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 6px; padding: 3px 0; font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-special-box {
        padding: 7px 9px; border-radius: 7px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.6;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
        border-left: 3px solid var(--theme-primary-bg, #8b3a2b);
      }
      .aw-special-box--disaster { background: rgba(220, 38, 38, 0.12); border-left-color: #dc2626; }
      .aw-note-muted { font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7d6b56); }
      .aw-axes-box { display: flex; flex-direction: column; gap: 5px; margin-top: 4px; }
      .aw-axis-row { display: grid; grid-template-columns: 54px minmax(0, 1fr) 74px; align-items: center; gap: 6px; font-size: calc(10.5px * var(--aw-font-scale, 1)); }
      .aw-axis-track {
        height: 7px; border-radius: 999px; overflow: hidden;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 22%, transparent);
      }
      .aw-axis-fill { height: 100%; border-radius: 999px; transition: width 0.25s ease; }
      .aw-axis-fill--temp { background: #c4885a; }
      .aw-axis-fill--moist { background: #688fad; }
      .aw-axis-fill--magic { background: #8c80ab; }
      .aw-subreg-bar-fill--temp { background: #c4885a; }
      .aw-subreg-bar-fill--moist { background: #688fad; }
      .aw-subreg-bar-fill--magic { background: #8c80ab; }
      .aw-sanctuary-out-note {
        padding: 6px 8px; border-radius: 7px; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.5;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(135,125,110,0.10)) 72%, transparent);
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
        color: var(--theme-text-muted, #7d6b56);
      }
      .aw-card-subs-grid { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
      .aw-card-sub-chip {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        width: 100%; text-align: left; cursor: pointer;
        padding: 5px 8px; border-radius: 7px;
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(180,150,100,0.08)) 60%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-card-sub-chip--active {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-mage-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; align-items: center; }
      .aw-mage-grp { display: inline-flex; align-items: center; gap: 2px; font-size: 10px; padding: 2px 5px; border-radius: 6px; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent); }
      .aw-mini-step {
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: transparent; color: var(--theme-text-primary, #2b2015);
        border-radius: 4px; cursor: pointer; font-size: 10px; padding: 0 4px; line-height: 1.4;
      }
      .aw-cands-toggle {
        width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        background: transparent; border: none; padding: 0; margin: 0; cursor: pointer;
        font: inherit; color: var(--theme-text-muted, #7d6b56); text-align: left;
      }
      .aw-cands-toggle:hover { color: var(--theme-text-primary, #2b2015); }
      .aw-cand-wrap {
        display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px;
        max-height: 108px; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        padding-right: 2px;
      }
      .aw-cand-pill {
        display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px;
        font-size: calc(10px * var(--aw-font-scale, 1)); cursor: pointer; transition: filter 0.14s ease;
        border: 1px solid rgba(77, 124, 91, 0.36); background: rgba(77, 124, 91, 0.10); color: #2f6f4e;
      }
      .aw-cand-pill:hover { filter: brightness(1.06); }
      .aw-cand-pill--high {
        border-color: rgba(180, 83, 9, 0.45); background: rgba(217, 119, 6, 0.13); color: #9a4a0c; font-weight: 600;
      }
      .aw-cand-pill--disaster { border-color: rgba(220,38,38,0.45); background: rgba(220,38,38,0.12); color: #dc2626; font-weight: 700; }
      .aw-cand-pill--chased {
        border-color: #9333ea !important; box-shadow: 0 0 0 1px rgba(147, 51, 234, 0.25); font-weight: 700;
      }
      .aw-chase-bar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 5px;
        padding: 4px 6px; border-radius: 6px; font-size: calc(10px * var(--aw-font-scale, 1));
        background: rgba(147, 51, 234, 0.08); border: 1px dashed rgba(147, 51, 234, 0.36);
      }
      html:not([data-theme-mode="light"]) .aw-cand-pill { color: #86efac; border-color: rgba(110, 231, 183, 0.32); background: rgba(16, 185, 129, 0.12); }
      html:not([data-theme-mode="light"]) .aw-cand-pill--high { color: #fcd34d; border-color: rgba(251, 191, 36, 0.42); background: rgba(245, 158, 11, 0.16); }
      html:not([data-theme-mode="light"]) .aw-cand-pill--chased { border-color: #c084fc !important; box-shadow: 0 0 0 1px rgba(192, 132, 252, 0.32); }
      #__aw_codex_modal__ {
        position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 8945;
        width: min(760px, calc(100% - 20px)); height: min(540px, calc(100% - 24px));
        display: flex; flex-direction: column; overflow: hidden;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.6));
        border-radius: 12px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.98)) 98%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: 11.5px/1.55 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 14px 40px rgba(0,0,0,0.44);
        backdrop-filter: blur(8px);
        pointer-events: auto;
      }
      .aw-codex-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        padding: 9px 12px; border-bottom: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      }
      .aw-codex-filters {
        display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center;
        padding: 7px 12px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-codex-search {
        margin-left: auto; width: 144px; max-width: 100%; padding: 3px 9px; border-radius: 999px; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
        color: var(--theme-text-primary, #2b2015);
        outline: none;
      }
      .aw-codex-search:focus { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-codex-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.25fr); }
      .aw-codex-list {
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 8px;
        border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        display: flex; flex-direction: column; gap: 5px;
      }
      .aw-codex-reader {
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 11px 13px;
      }
      .aw-codex-item {
        display: flex; align-items: center; gap: 7px; padding: 6px 8px; border-radius: 8px; cursor: pointer; text-align: left;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 60%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-codex-item--sel { border-color: var(--theme-primary-bg, #8b3a2b); box-shadow: 0 0 0 1px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 40%, transparent); }
      .aw-codex-item--high { border-color: rgba(180, 83, 9, 0.48); background: rgba(217, 119, 6, 0.10); }
      .aw-codex-item--ok { border-color: rgba(77, 124, 91, 0.42); background: rgba(77, 124, 91, 0.09); }
      .aw-codex-item--locked { opacity: 0.72; }
      .aw-lore-quote {
        margin-top: 8px; padding: 8px 10px; border-radius: 8px; font-style: italic; line-height: 1.68; font-size: 11.5px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 80%, transparent);
        border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 70%, transparent);
      }
      .aw-lore-meta {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px; display: flex; flex-direction: column; gap: 4px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 65%, transparent);
        font-size: 11px; line-height: 1.55;
      }
      .aw-lore-chip {
        display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; margin-right: 5px;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 13%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-lore-sec {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        font-size: 11.5px; line-height: 1.68;
      }
      .aw-lore-hook {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 8%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 24%, transparent);
        font-size: 11.2px; line-height: 1.64;
      }
      .aw-radar-toggle {
        margin-top: 7px; width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 5px 9px; border-radius: 7px; cursor: pointer; font: inherit; font-size: 11px; text-align: left;
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-radar-toggle:hover {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent);
      }
      .aw-radar-panel {
        margin-top: 6px; padding: 9px 10px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
        display: flex; flex-direction: column; gap: 7px; font-size: 10.8px;
      }
      .aw-radar-grid {
        display: grid; grid-template-columns: 126px minmax(0, 1fr); gap: 10px; align-items: center;
      }
      @media (max-width: 540px) { .aw-radar-grid { grid-template-columns: 1fr; } }
      [data-aw-creature-radar-panel] { container-type: inline-size; }
      #__aw_codex_modal__[data-aw-codex-domain="creature"] {
        color: var(--theme-text-primary, #2b2015);
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      #__aw_codex_modal__ :is(.aw-card-title, .aw-mod-token-stats, button, select, input, label) {
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      #__aw_codex_modal__ .aw-codex-reader--parchment button.aw-creature-fragment {
        font-family: inherit;
      }
      [data-aw-creature-radar-panel] .aw-radar-formula {
        font-family: inherit; font-size: 11px; white-space: normal; overflow-x: visible; overflow-wrap: anywhere;
      }
      .aw-creature-pool-summary {
        flex: none; margin: 0 0 5px; padding: 4px 6px; font-size: 11px; line-height: 1.45;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
        border-radius: 6px; overflow-wrap: anywhere; min-width: 0;
      }
      .aw-creature-pool-summary--journal { background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 7%, transparent); }
      .aw-creature-pool-summary--parchment { background: color-mix(in srgb, #ad854c 12%, transparent); }
      .aw-creature-pool-summary--minimal { border-width: 0 0 1px; border-radius: 0; }
      [data-aw-codex-domain="phenology"] .aw-codex-body { display:block; overflow:auto; overscroll-behavior:contain; }
      .aw-phenology-layout { display:grid; grid-template-columns:minmax(0,.72fr) minmax(0,1.28fr); gap:10px; min-width:0; padding:8px; }
      .aw-phenology-list, .aw-phenology-reader, .aw-phenology-panel { min-width:0; }
      .aw-phenology-list .aw-codex-item { min-width:0; }
      .aw-phenology-item-label { flex:1; min-width:0; overflow-wrap:anywhere; }
      .aw-phenology-columns { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); align-items:end; gap:6px; padding:8px 4px 4px; }
      .aw-phenology-column { display:grid; justify-items:center; gap:4px; color:var(--theme-text-secondary,#765f48); font-size:10px; }
      .aw-phenology-column strong { color:var(--theme-text-primary,#2b2015); font-size:11px; }
      .aw-phenology-column--focus { color:var(--theme-primary-bg,#8b3a2b); font-weight:700; }
      .aw-phenology-track { position:relative; box-sizing:border-box; width:min(100%,40px); height:125px; border:1px solid color-mix(in srgb,var(--theme-card-border,#8b7355) 60%,transparent); border-radius:5px; background:color-mix(in srgb,var(--theme-surface-muted,#e9dbbd) 55%,transparent); overflow:hidden; }
      .aw-phenology-column--focus .aw-phenology-track { border-color:var(--theme-primary-bg,#8b3a2b); outline:1px solid var(--theme-primary-bg,#8b3a2b); }
      .aw-phenology-track i { position:absolute; inset:auto 0 0; }
      .aw-phenology-track b { position:absolute; left:0; right:0; border-top:2px dashed #8d2f2f; filter:drop-shadow(0 1px #fff8e9); }
      .aw-phenology-detail { margin-top:8px; }
      @media (max-width:520px) { .aw-phenology-layout { grid-template-columns:minmax(0,1fr); } .aw-phenology-list { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); } .aw-phenology-columns { gap:3px; } }
      [data-aw-creature-radar-panel] .aw-radar-ax { grid-template-columns: 44px minmax(0, 1fr) auto; }
      [data-aw-creature-radar-panel] .aw-radar-ax > span,
      [data-aw-creature-radar-panel] .aw-lore-chip { white-space: nowrap; }
      @container (max-width: 268px) {
        [data-aw-creature-radar-panel] .aw-radar-grid { grid-template-columns: minmax(0, 1fr); }
      }
      .aw-radar-formula {
        font-family: Consolas, "Noto Sans SC", monospace; font-size: 10px; padding: 4px 7px; border-radius: 5px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 65%, transparent);
      }
      .aw-radar-ax {
        display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; align-items: center; gap: 6px; font-size: 10.5px;
      }
      .aw-radar-tips {
        margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 2px; font-size: 10.5px; line-height: 1.5;
      }
      .aw-lore-lbl { font-size: 10.5px; font-weight: 800; letter-spacing: 0.4px; color: var(--theme-primary-bg, #8b3a2b); margin-bottom: 3px; }
      .aw-lore-txt { white-space: pre-wrap; }
      .aw-lore-para { white-space: pre-wrap; line-height: 1.7; font-size: 11.5px; margin-top: 6px; }
      .aw-creature-dossier { overflow-wrap: anywhere; }
      .aw-creature-heading { margin: 0 0 5px; font-style: normal; }
      #__aw_codex_modal__ .aw-creature-definition {
        border-width: 0 0 0 3px; border-left-style: solid; border-radius: 0;
        font-style: italic; background: transparent;
      }
      .aw-creature-child { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 7px; }
      .aw-creature-child > .aw-lore-txt { flex: 1 1 85px; min-width: 0; margin: 0; }
      .aw-creature-child-name { max-width: 100%; margin: 0; }
      .aw-creature-items { display: grid; gap: 4px; }
      #__aw_codex_modal__ .aw-creature-ecology {
        border: 0; background: color-mix(in srgb, var(--theme-surface-muted, #e9dbbd) 65%, transparent);
      }
      .aw-creature-abilities {
        margin-top: 9px; padding: 2px 0 2px 8px; font-size: 11.5px;
        border-left: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      }
      .aw-creature-taming {
        margin-top: 9px; padding: 4px 8px; font-size: 11px;
        border-block: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent);
      }
      .aw-creature-materials { border-style: dashed; }
      .aw-creature-fragment { min-width: 0; text-align: start; }
      button.aw-creature-fragment {
        font: inherit; color: inherit; border: 0; padding: 4px 2px; width: 100%;
        background: none; cursor: pointer; border-radius: 4px; transition: background-color 0.14s ease;
      }
      .aw-creature-mask {
        display: block; box-sizing: border-box; width: min(100%, var(--aw-mask-width));
        height: calc(var(--aw-mask-lines) * 0.85em); min-height: 12px;
        border-radius: 3px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #ab8758) 30%, transparent);
        background: repeating-linear-gradient(-25deg, transparent 0 4px, color-mix(in srgb, var(--theme-text-primary, #725130) 6%, transparent) 4px 5px),
          color-mix(in srgb, var(--theme-card-bg, #fff2da) 79%, var(--theme-card-border, #ab8758));
        box-shadow: inset 0 1px color-mix(in srgb, #fff7e5 28%, transparent);
      }
      button.aw-creature-fragment:hover .aw-creature-mask { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-creature-fragment--peek {
        padding: 3px 6px; border-inline-start: 2px dotted var(--theme-card-border, #8b7355);
        background: color-mix(in srgb, var(--theme-card-border, #ab8758) 8%, transparent);
      }
      button.aw-creature-fragment:is(.aw-creature-fragment--peek, .aw-creature-fragment--manual):hover {
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-creature-fragment-note { font-size: 10px; color: var(--theme-text-muted, #7d6b56); font-style: normal; }
      .aw-creature-fragment-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
      .aw-creature-title-mask {
        display: inline-flex; align-items: center; width: auto; max-width: 100%; padding: 2px 0;
      }
      .aw-creature-title-mask .aw-creature-mask {
        display: inline-block;
        min-width: 10.5em; width: 11.5em; height: 1.55em; min-height: 22px;
      }
      button.aw-creature-fragment.aw-creature-title-btn {
        display: inline-flex; align-items: center; width: auto; max-width: 100%;
        padding: 1px 6px; border-radius: 5px;
      }
      .aw-creature-confirm-overlay {
        position: absolute; inset: 0; z-index: 95;
        display: flex; align-items: center; justify-content: center;
        padding: 16px; box-sizing: border-box;
        background: rgba(18, 13, 8, 0.48);
        backdrop-filter: blur(2px);
        pointer-events: auto;
      }
      .aw-creature-confirm {
        box-sizing: border-box; width: min(360px, calc(100% - 24px)); padding: 14px 16px;
        border: 1px solid var(--theme-card-border, #ab8758); border-radius: 10px;
        background: var(--theme-card-bg, #faf2df); color: var(--theme-text-primary, #2b2015);
        font: inherit; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
      }
      .aw-creature-confirm p { margin: 0 0 10px; line-height: 1.55; }
      .aw-creature-confirm-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
      [data-aw-creature-theme="minimal"] :is(.aw-lore-sec:not(.aw-creature-ecology), .aw-lore-meta) {
        background: none; border: 0; padding-inline: 0;
      }
      .aw-codex-themes { display: inline-flex; align-items: center; gap: 3px; flex-wrap: wrap; }
      .aw-codex-pop-wrap { position: relative; display: inline-flex; align-items: center; }
      .aw-codex-pop-menu {
        position: absolute; top: calc(100% + 5px); right: 0; z-index: 30;
        display: flex; align-items: center; gap: 4px; padding: 5px 7px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 55%, transparent);
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.99));
        box-shadow: 0 8px 22px rgba(0,0,0,0.28); white-space: nowrap;
      }
      .aw-codex-subdrawer {
        width: 100%; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px;
        margin-top: 3px; padding-top: 5px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
      }
      .aw-cx-cnt {
        margin-left: 2px; font-size: 9px; opacity: 0.78; font-weight: 600;
      }
      .aw-weight-seg {
        display: inline-flex; align-items: center; border-radius: 999px; overflow: hidden;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 50%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
      }
      .aw-seg-btn {
        border: none; background: transparent; cursor: pointer; font: inherit;
        padding: 2px 7px; font-size: 10px; line-height: 1.35;
        color: var(--theme-text-secondary, #5c4935); white-space: nowrap;
      }
      .aw-seg-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent); }
      .aw-seg-btn:disabled {
        opacity: 0.42; cursor: not-allowed;
      }
      .aw-seg-btn--on {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        font-weight: 700;
      }
      .aw-seg-btn--mute-on {
        background: color-mix(in srgb, #64748b 82%, #334155);
        color: #f8fafc;
        font-weight: 700;
      }
      .aw-seg-div {
        width: 1px; height: 12px; flex-shrink: 0;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
      }
      .aw-codex-reader--parchment {
        font-family: "Noto Serif SC", "Songti SC", serif;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(190,155,100,0.12)) 55%, transparent);
      }
      .aw-codex-reader--parchment .aw-lore-quote {
        border-left: 2px double var(--theme-primary-bg, #8b3a2b);
        border-right: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        border-radius: 2px; font-style: normal;
      }
      .aw-codex-reader--parchment .aw-lore-sec, .aw-codex-reader--parchment .aw-lore-meta {
        border-style: double; border-width: 3px; border-radius: 4px;
      }
      .aw-lore-scroll-div {
        text-align: center; font-size: 10px; letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0;
      }
      .aw-codex-reader--archive .aw-lore-table {
        width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
      }
      .aw-lore-table th, .aw-lore-table td {
        padding: 5px 7px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        vertical-align: top; text-align: left;
      }
      .aw-lore-table th {
        width: 74px; font-weight: 700; color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 7%, transparent);
      }
      .aw-codex-reader--minimal .aw-lore-para {
        font-family: "Consolas", "Noto Sans SC", monospace; font-size: 11px;
        padding: 8px 10px; border-radius: 6px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
      }
      .aw-dev-wrap { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }
      .aw-dev-form { overflow-y: auto; overscroll-behavior: contain; padding: 10px 12px; display: flex; flex-direction: column; gap: 7px; border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
      .aw-dev-preview { overflow-y: auto; overscroll-behavior: contain; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
      .aw-dev-row { display: flex; flex-direction: column; gap: 3px; }
      .aw-dev-row label { font-size: 10.5px; font-weight: 700; color: var(--theme-text-secondary, #5c4935); }
      .aw-dev-inp, .aw-dev-sel, .aw-dev-ta {
        width: 100%; box-sizing: border-box; padding: 4px 7px; border-radius: 6px; font: inherit; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 48%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 80%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dev-ta { min-height: 52px; resize: vertical; line-height: 1.5; }
      .aw-dev-raw {
        white-space: pre-wrap; font-family: "Consolas", "Noto Sans SC", monospace; font-size: 10px; line-height: 1.5;
        padding: 7px 9px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
      }
      @media (max-width: 720px) {
        #__aw_toolbar__ { top: 8px; right: 8px; gap: 4px; max-width: calc(100% - 20px); }
        #__aw_toolbar__ .aw-btn { padding: 3px 8px; font-size: 10.5px; }
        #__aw_toolbar__ .aw-btn--mini { padding: 3px 7px; font-size: 10px; }
        .aw-corner-pop { --aw-window-right: 8px; }
        #__aw_astro_bar__ { max-width: calc(100% - 20px); }
        #__aw_detail_card__ { top: 46px; right: 8px; }
        .aw-codex-body { grid-template-columns: 1fr; grid-template-rows: 46% 54%; }
        .aw-codex-list { border-right: none; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
        .aw-dev-wrap { grid-template-columns: 1fr; grid-template-rows: 56% 44%; }
        .aw-dev-form { border-right: none; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
      }
      .aw-btn--master {
        padding: 4px 8px; min-width: 28px; justify-content: center;
        font-size: 10.5px; opacity: 0.92;
      }
      .aw-btn--fold {
        padding: 4px 9px; font-size: 10.5px; font-weight: 600;
      }
      #__aw_modules_pop__ {
        z-index: 8940; --aw-window-width: 304px;
        --aw-window-height: 58%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.58));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.98)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 10px 28px rgba(0,0,0,0.36);
        backdrop-filter: blur(7px);
        pointer-events: auto;
      }
      #__aw_modules_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      #__aw_hud_editor__ { position: absolute; inset: 0; z-index: 8960; touch-action: none; }
      #__aw_hud_edit_bar__ {
        position: absolute; top: 6px; left: 50%; transform: translateX(-50%);
        width: max-content; max-width: calc(100% - 12px); box-sizing: border-box;
        display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 7px;
        padding: 5px 8px; border-radius: 8px; z-index: 1;
      }
      #__aw_hud_edit_bar__, .aw-layout-handle {
        background: var(--theme-card-bg, #f8f1e2); color: var(--theme-text-primary, #2b2015);
        border: 1px solid var(--theme-card-border, #ae9879); font: 10.5px/1.4 "Microsoft YaHei", sans-serif;
        box-shadow: 0 2px 9px rgba(58, 39, 24, .16);
      }
      .aw-layout-outline {
        position: absolute; box-sizing: border-box; border: 1.5px dashed var(--theme-card-border, #9d7855);
        border-radius: 8px; cursor: grab;
      }
      .aw-layout-handle { position: absolute; bottom: 3px; width: 28px; height: 28px; border-radius: 7px; touch-action: none; }
      [data-aw-layout-move] { cursor: grab; left: 3px; }
      [data-aw-layout-scale] { cursor: nwse-resize; right: 3px; }
      .aw-layout-outline--corner [data-aw-layout-move] { left: auto; right: 3px; }
      [data-aw-layout-scale][data-direction="sw"] { right: auto; left: 3px; cursor: nesw-resize; }
      [data-aw-layout-scale][data-direction="ne"] { bottom: auto; top: 3px; cursor: nesw-resize; }
      .aw-mod-token-stats {
        margin: 0 0 4px; padding: 4px 7px; border-radius: 6px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 70%, transparent);
        color: var(--theme-text-secondary, #5a4632); font-size: 10px; line-height: 1.45;
      }
      .aw-token-details > summary {
        cursor: pointer; user-select: none; list-style: none;
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      }
      .aw-token-details > summary::-webkit-details-marker { display: none; }
      .aw-token-summary-hint {
        color: var(--theme-primary-bg, #8b3a2b); font-weight: 600; font-size: 9.8px;
      }
      .aw-token-breakdown {
        margin-top: 5px; padding-top: 5px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        display: flex; flex-direction: column; gap: 3px;
      }
      .aw-token-row {
        display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      }
      .aw-token-row--sub {
        font-size: 9.5px; color: var(--theme-text-muted, #7d6b56); padding-left: 8px;
      }
      .aw-token-row--total {
        margin-top: 2px; padding-top: 3px;
        border-top: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-codex-token-bar {
        padding: 4px 12px 0;
      }
      .aw-codex-token-bar .aw-mod-token-stats {
        margin: 0;
      }
      .aw-mod-details {
        font-size: 10px; line-height: 1.5;
        color: var(--theme-text-secondary, #5a4632);
      }
      .aw-mod-details > summary {
        cursor: pointer; user-select: none; opacity: 0.85;
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-mod-details > div {
        margin-top: 3px; padding: 4px 6px; border-radius: 6px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 75%, transparent);
      }
      #__aw_changelog_modal__ {
        position: fixed; inset: 0; z-index: 99993; display: none; align-items: center; justify-content: center;
        padding: 16px; background: rgba(14, 11, 8, 0.34); backdrop-filter: blur(2px);
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      .aw-changelog-card {
        width: min(560px, 92vw); max-height: min(76vh, 580px); display: flex; flex-direction: column;
        border-radius: 12px; border: 1.5px solid var(--theme-card-border, rgba(130, 100, 62, 0.65));
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.98));
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 18px 46px rgba(0, 0, 0, 0.38); overflow: hidden;
      }
      .aw-changelog-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 10px 14px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      }
      .aw-changelog-body {
        flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 12px 15px; font-size: 11.5px; line-height: 1.68;
      }
      .aw-notice-pin {
        margin-bottom: 12px; padding: 9px 12px; border-radius: 8px;
        border: 1.5px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 45%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-md-view h1 { font-size: 16.5px; font-weight: 900; letter-spacing: 0.6px; margin: 4px 0 6px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-md-view h2 { font-size: 13.5px; margin: 10px 0 5px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-md-view h3 { font-size: 12px; margin: 8px 0 4px; color: var(--theme-text-primary, #2b2015); }
      .aw-md-view p { margin: 4px 0; }
      .aw-md-view ul { margin: 4px 0 8px; padding-left: 18px; }
      .aw-md-view li { margin-bottom: 4px; }
      .aw-md-view blockquote {
        margin: 4px 0; padding: 4px 9px; border-left: 3px solid var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 70%, transparent);
        border-radius: 4px; font-size: 11px;
      }
      .aw-md-view code {
        padding: 1px 4px; border-radius: 4px; font-family: Consolas, monospace; font-size: 10.5px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.14)) 85%, transparent);
      }
      .aw-md-view hr { border: none; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); margin: 10px 0; }
      .aw-changelog-foot {
        display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 8px 14px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 80%, transparent);
      }
      .aw-fb-box {
        display: flex; flex-direction: column; gap: 5px; margin-top: 4px; padding: 7px 8px; border-radius: 8px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 70%, transparent);
      }
      .aw-fb-ta {
        width: 100%; min-height: 54px; resize: vertical; box-sizing: border-box; padding: 4px 6px; border-radius: 6px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 84%, transparent);
        color: var(--theme-text-primary, #2b2015); font: inherit; font-size: 10.5px;
      }
      .aw-mod-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 6px 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-mod-row:first-of-type { border-top: none; }
      .aw-mod-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .aw-mod-name { font-weight: 700; font-size: 11.5px; }
      .aw-mod-desc { font-size: 10px; color: var(--theme-text-muted, #7d6b56); }
      .aw-mod-toggle {
        padding: 3px 9px; border-radius: 999px; font-size: 10.5px; font-weight: 700; cursor: pointer; flex-shrink: 0;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.48));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-mod-toggle--on {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-set-row--subtle { opacity: 0.84; }
      .aw-codex-img-wrap {
        margin-top: 8px; border-radius: 9px; overflow: hidden; position: relative;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(0,0,0,0.08)) 65%, transparent);
        cursor: pointer;
      }
      .aw-codex-img {
        display: block; width: 100%; max-height: 170px; object-fit: cover;
        transition: transform 0.24s ease;
      }
      .aw-codex-img-wrap:not(.aw-codex-img-wrap--creature):hover .aw-codex-img { transform: scale(1.02); }
      .aw-codex-img-wrap--creature { background: #f3ead9; }
      .aw-codex-img-wrap--creature .aw-codex-img--contain { object-fit: contain; max-height: 240px; transform: none; }
      .aw-codex-img-wrap--silhouette { cursor: default; }
      .aw-codex-img--silhouette { filter: brightness(0) drop-shadow(0 1px 2px rgba(255,255,255,0.22)); }
      .aw-covenant-wrap {
        flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px;
        display: flex; flex-direction: column; align-items: center;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(190,155,100,0.10)) 55%, transparent);
      }
      .aw-covenant-scroll {
        width: min(560px, 100%); padding: 16px 18px; border-radius: 10px;
        border: 2px double color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 55%, var(--theme-card-border, #8b7355));
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.96));
        box-shadow: 0 6px 24px rgba(0,0,0,0.16);
        font-family: "Noto Serif SC", "Songti SC", Georgia, serif;
      }
      .aw-covenant-title {
        text-align: center; font-size: 15px; font-weight: 800; letter-spacing: 1px;
        color: var(--theme-primary-bg, #8b3a2b); margin-bottom: 6px;
      }
      .aw-covenant-sub {
        text-align: center; font-size: 11px; color: var(--theme-text-muted, #7d6b56);
        margin-bottom: 5px;
      }
      .aw-covenant-heart {
        text-align: center; font-size: clamp(9.5px, 2.3vw, 11.5px); font-weight: 700;
        color: var(--theme-primary-bg, #8b3a2b);
        margin-bottom: 12px; padding-bottom: 8px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .aw-cov-clause {
        display: flex; align-items: flex-start; gap: 8px; padding: 7px 9px; margin-bottom: 7px;
        border-radius: 7px; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 60%, transparent);
      }
      .aw-cov-clause:hover { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-cov-clause input { margin-top: 3px; flex-shrink: 0; accent-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-cov-actions {
        display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 12px; flex-wrap: wrap;
      }
      .aw-cov-tip {
        margin-top: 11px; padding: 6px 9px; border-radius: 6px;
        font-size: 10.5px; line-height: 1.5; text-align: right;
        color: var(--theme-text-muted, #7d6b56);
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 45%, transparent);
        opacity: 0.92;
      }
      .aw-btn--disabled { opacity: 0.42; cursor: not-allowed; filter: grayscale(0.5); }
      .aw-curtain-stage {
        position: absolute; inset: 0; z-index: 8960; overflow: hidden;
        display: flex; align-items: center; justify-content: center;
        background: radial-gradient(circle at center, rgba(28, 22, 16, 0.94), rgba(12, 10, 10, 0.98));
        transition: opacity 0.55s ease;
      }
      .aw-curtain-panel {
        position: absolute; top: 0; bottom: 0; width: 52%;
        background: linear-gradient(90deg, #2b1414, #4a1c1c 60%, #2a1010);
        border-right: 2px solid rgba(214, 178, 114, 0.55);
        box-shadow: inset 0 0 36px rgba(0, 0, 0, 0.65);
        transition: transform 1.25s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .aw-curtain-left { left: 0; }
      .aw-curtain-right { right: 0; border-right: none; border-left: 2px solid rgba(214, 178, 114, 0.55); }
      .aw-curtain-stage--open .aw-curtain-left { transform: translateX(-96%); }
      .aw-curtain-stage--open .aw-curtain-right { transform: translateX(96%); }
      .aw-curtain-msg {
        position: relative; z-index: 2; max-width: 82%; text-align: center; padding: 18px 22px;
        font-family: "Noto Serif SC", "Songti SC", Georgia, serif;
        color: #f8ecd4; line-height: 1.95; font-size: 14px; letter-spacing: 0.8px;
        text-shadow: 0 2px 14px rgba(217, 155, 48, 0.35);
        opacity: 0; transform: translateY(8px);
        transition: opacity 0.85s ease, transform 0.85s ease;
      }
      .aw-curtain-stage--open .aw-curtain-msg { opacity: 1; transform: translateY(0); }
      .aw-curtain-skip {
        margin-top: 14px; font-size: 10.5px; color: rgba(248, 236, 212, 0.62); cursor: pointer;
      }
    `;
    if (!prev) (doc.head || doc.documentElement).appendChild(st);
  }

  function applyForecastMarkerFade() {
    const scope = UI.canvas || UI.overlayHost;
    if (!scope) return;
    const hide = UI.modMapView && UI.forecastMode;
    const targetOp = Math.max(0, Math.min(1, UI.markerOpacity / 100));
    const lockClicks = hide && targetOp <= 0.45;
    const hardHide = hide && targetOp === 0;

    if (UI.canvas && UI.canvas.classList) {
      if (lockClicks) UI.canvas.classList.add('aw-markers-locked');
      else UI.canvas.classList.remove('aw-markers-locked');
      if (hardHide) UI.canvas.classList.add('aw-markers-hidden');
      else UI.canvas.classList.remove('aw-markers-hidden');
    }
    if (UI.overlayHost && UI.overlayHost.style) {
      UI.overlayHost.style.pointerEvents = lockClicks ? 'none' : '';
    }

    let els = [];
    try { els = Array.from(scope.querySelectorAll('.openseadragon-overlay-wrapper')); } catch (e) { return; }
    const fadeKey = `${hide ? '1' : '0'}|${targetOp}|${els.length}`;
    if (scope._awLastFadeKey === fadeKey) return;
    scope._awLastFadeKey = fadeKey;
    for (const el of els) {
      if (hide) {
        if (el.dataset.awPrevOp === undefined) {
          el.dataset.awPrevOp = el.style.opacity || '';
          el.dataset.awPrevPe = el.style.pointerEvents || '';
          el.dataset.awPrevVis = el.style.visibility || '';
        }
        el.style.opacity = String(targetOp);
        el.style.visibility = hardHide ? 'hidden' : (el.dataset.awPrevVis || '');
        el.style.pointerEvents = lockClicks ? 'none' : (el.dataset.awPrevPe || '');
      } else if (el.dataset.awPrevOp !== undefined) {
        el.style.opacity = el.dataset.awPrevOp;
        el.style.pointerEvents = el.dataset.awPrevPe || '';
        el.style.visibility = el.dataset.awPrevVis || '';
        delete el.dataset.awPrevOp;
        delete el.dataset.awPrevPe;
        delete el.dataset.awPrevVis;
      }
    }
  }

  function applyBadgeScale() {
    const bh = UI.badgesHost;
    if (!bh) return;
    if (bh.style && typeof bh.style.setProperty === 'function') {
      bh.style.setProperty('--aw-badge-scale', String(UI.badgeScale));
    }
    const theme = UI.badgeTheme || 'serif';
    if (typeof bh.setAttribute === 'function') {
      bh.setAttribute('class', `aw-badges--${theme}`);
    } else if (bh.className !== undefined) {
      bh.className = `aw-badges--${theme}`;
    }
  }

  function closeOtherPanels(keepKey) {
    stopHudEdit();
    if (UI.dragCleanup) UI.dragCleanup();
    if (keepKey !== 'changelog' && UI.changelogOpen) {
      UI.changelogOpen = false;
      UI.changelogEditMode = false;
      renderChangelogModal();
    }
    if (keepKey !== 'detail') UI.selectedRegionId = null;
    if (keepKey !== 'subreg') UI.subRegOpen = false;
    if (keepKey !== 'settings') UI.settingsOpen = false;
    if (keepKey !== 'modules') UI.modulesOpen = false;
    if (keepKey !== 'codex') {
      UI.codexOpen = false;
      UI.codexDevOpen = false;
      UI.codexCovenantOpen = false;
    }
    if (keepKey !== 'memo' && typeof opts.onCloseMemoBook === 'function') {
      opts.onCloseMemoBook();
    }
  }

  function applyCardSizing() {
    applyBadgeScale();
    const dc = UI.detailCard;
    if (dc && dc.style) {
      if (typeof dc.style.setProperty === 'function') {
        dc.style.setProperty('--aw-card-w', UI.cardWidth + 'px');
        dc.style.setProperty('--aw-card-mh', UI.cardMaxHeightPct + '%');
        dc.style.setProperty('--aw-font-scale', String(UI.fontScale));
      } else {
        dc.style.width = UI.cardWidth + 'px';
        dc.style.maxHeight = UI.cardMaxHeightPct + '%';
      }
    }
    for (const [key, el] of [['subreg', UI.subRegPop], ['settings', UI.settingsPop], ['modules', UI.modulesPop]]) {
      if (el && el.style && typeof el.style.setProperty === 'function') {
        el.style.setProperty('--aw-font-scale', String(UI.fontScale));
        el.style.setProperty('--aw-window-scale', String(UI.windowScales[key]));
      }
    }
  }

  function ensureLayers() {
    const doc = UI.doc, canvas = UI.canvas;
    if (!doc || !canvas || !canvas.parentElement) return false;
    const anchor = canvas.parentElement;
    ensureStyles(doc);

    const w = canvas.clientWidth || canvas.offsetWidth || 1;
    const h = canvas.clientHeight || canvas.offsetHeight || 1;

    // 1. SVG Climate Veil inside canvas (underneath markers, matching map-r14's layering)
    if (!UI.svg || UI.svg.parentElement !== canvas) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = '__aw_veil_svg__';
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
      const ov = UI.overlayHost;
      if (ov && ov.parentElement === canvas) canvas.insertBefore(svg, ov);
      else canvas.appendChild(svg);
      UI.svg = svg;
      UI.eternalVeil = null;
      UI.veilMap = {};
      UI.ringMap = {};
      UI.gradMap = {};
    } else if (+UI.svg.getAttribute('width') !== w || +UI.svg.getAttribute('height') !== h) {
      UI.svg.setAttribute('width', w);
      UI.svg.setAttribute('height', h);
      UI.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }

    // 1b. Dynamic animated weather FX canvas inside canvas (above SVG veil, below region badges)
    if (!UI.fxCanvas || UI.fxCanvas.parentElement !== canvas) {
      const fx = doc.createElement('canvas');
      fx.id = '__aw_fx_canvas__';
      fx.width = w;
      fx.height = h;
      fx.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
      const ov = UI.overlayHost;
      if (ov && ov.parentElement === canvas) canvas.insertBefore(fx, ov);
      else canvas.appendChild(fx);
      UI.fxCanvas = fx;
    } else if (UI.fxCanvas.width !== w || UI.fxCanvas.height !== h) {
      UI.fxCanvas.width = w;
      UI.fxCanvas.height = h;
    }

    // 2. Region Badges container inside anchor
    if (!UI.badgesHost || UI.badgesHost.parentElement !== anchor) {
      const bh = doc.createElement('div');
      bh.id = '__aw_badges__';
      anchor.appendChild(bh);
      UI.badgesHost = bh;
      UI.badgeMap = {};
    }
    applyBadgeScale();

    // 3. Top-right minimal toolbar & collapsible Settings Popover
    if (!UI.toolbar || UI.toolbar.parentElement !== anchor) {
      const tb = doc.createElement('div');
      tb.id = '__aw_toolbar__';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick'].forEach(t =>
        tb.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(tb);
      UI.toolbar = tb;
    }

    if (!UI.settingsPop || UI.settingsPop.parentElement !== anchor) {
      const sp = doc.createElement('div');
      sp.id = '__aw_settings_pop__';
      sp.className = 'aw-corner-pop';
      sp.style.display = 'none';
      // Stop bubbling to OpenSeadragon WITHOUT capturing, so child range sliders drag smoothly
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        sp.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(sp);
      UI.settingsPop = sp;
    }

    if (!UI.modulesPop || UI.modulesPop.parentElement !== anchor) {
      const mp = doc.createElement('div');
      mp.id = '__aw_modules_pop__';
      mp.className = 'aw-corner-pop';
      mp.style.display = 'none';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        mp.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(mp);
      UI.modulesPop = mp;
    }

    // 4. Bottom-left Astaria Celestial & Resonance Bar
    if (!UI.astroBar || UI.astroBar.parentElement !== anchor) {
      const ab = doc.createElement('div');
      ab.id = '__aw_astro_bar__';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        ab.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(ab);
      UI.astroBar = ab;
    }

    // 5. Region Detail Card
    if (!UI.detailCard || UI.detailCard.parentElement !== anchor) {
      const dc = doc.createElement('div');
      dc.id = '__aw_detail_card__';
      dc.style.display = 'none';
      // Bubble-phase stopPropagation lets child resize grip & scrollable text work normally
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        dc.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(dc);
      UI.detailCard = dc;
    }

    // 6. Weather Codex Wiki Modal
    if (!UI.codexModal || UI.codexModal.parentElement !== anchor) {
      const cm = doc.createElement('div');
      cm.id = '__aw_codex_modal__';
      cm.style.display = 'none';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        cm.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(cm);
      UI.codexModal = cm;
    }

    // 7. Vertical Scrollable Sub-Region Weather Report Drawer
    if (!UI.subRegPop || UI.subRegPop.parentElement !== anchor) {
      const srp = doc.createElement('div');
      srp.id = '__aw_subreg_pop__';
      srp.className = 'aw-corner-pop';
      srp.style.display = 'none';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        srp.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(srp);
      UI.subRegPop = srp;
    }

    return true;
  }

  function shortSovText(raw, maxLen) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const first = s.split(/[\r\n。！？；（(]|(?:\s+\d+\.\s)/)[0].trim() || s;
    if (first.length <= maxLen) return first;
    return first.slice(0, Math.max(4, maxLen - 1)) + '…';
  }

  function getChangelogStorage() {
    try {
      return (host && host.localStorage) || (UI.doc && UI.doc.defaultView && UI.doc.defaultView.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
    } catch (e) { return null; }
  }

  function syncChangelogVersion(curVer) {
    try {
      const st = getChangelogStorage();
      if (!st || typeof st.getItem !== 'function' || typeof st.setItem !== 'function') return;
      const v = String(curVer || '').trim();
      if (!v) return;
      const prevBuiltVer = st.getItem(AW_CHANGELOG_BUILT_VER_KEY);
      if (prevBuiltVer === v) return;
      const oldCur = st.getItem(AW_CHANGELOG_CUR_KEY);
      if (oldCur && String(oldCur).trim() && String(oldCur) !== BUILT_IN_CHANGELOG_MD) {
        st.setItem(AW_CHANGELOG_PREV_KEY, String(oldCur));
      }
      if (typeof st.removeItem === 'function') st.removeItem(AW_CHANGELOG_CUR_KEY);
      else st.setItem(AW_CHANGELOG_CUR_KEY, '');
      st.setItem(AW_CHANGELOG_BUILT_VER_KEY, v);
    } catch (e) { /* ignore */ }
  }

  function readChangelogStore(key, fallback) {
    try {
      const st = getChangelogStorage();
      const v = st && st.getItem(key);
      return v && String(v).trim() ? String(v) : fallback;
    } catch (e) { return fallback; }
  }

  function writeChangelogStore(key, val) {
    try {
      const st = getChangelogStorage();
      if (st && typeof st.setItem === 'function') st.setItem(key, String(val));
    } catch (e) { /* ignore */ }
  }

  function formatFeedbackMarkdown(curVer) {
    const catLabels = {
      bug: '使用 Bug 反馈',
      opt: '功能优化建议',
      idea: '天象灵感投递',
      auth: '授权 / 合作联系',
      other: '其他综合反馈'
    };
    const catText = catLabels[UI.feedbackCategory] || '问题反馈';
    const Win = (UI.doc && UI.doc.defaultView) || host;
    const vw = (Win && Win.innerWidth) || 0;
    const devSide = vw && vw <= 640 ? `手机端 (${vw}px)` : `桌面端 (${vw || '?'}px)`;
    const lines = [
      `## [${catText}] 《阿斯塔利亚 · 世界天象预报》 v${curVer}`,
      `- 运行环境：${devSide}`,
      `- 反馈分区：${catText}`,
      UI.feedbackContact ? `- 反馈称呼/联系：${UI.feedbackContact}` : '',
      `- 现象 / 内容描述：\n${UI.feedbackBody || '（未填写）'}`,
      UI.feedbackExpect ? `- 补充说明 / 期待效果：\n${UI.feedbackExpect}` : ''
    ].filter(Boolean);
    return lines.join('\n');
  }

  function renderChangelogModal() {
    const doc = UI.doc;
    if (!doc) return;
    let cm = UI.changelogModal && UI.changelogModal.isConnected ? UI.changelogModal : doc.getElementById('__aw_changelog_modal__');
    if (!UI.changelogOpen) {
      if (cm && cm.style) cm.style.display = 'none';
      return;
    }
    if (!cm) {
      cm = doc.createElement('div');
      cm.id = '__aw_changelog_modal__';
      cm.setAttribute('data-aw-ignore', '1');
      (doc.body || doc.documentElement).appendChild(cm);
      cm.onclick = ev => {
        if (ev && ev.target === cm) {
          UI.changelogOpen = false;
          UI.changelogEditMode = false;
          renderChangelogModal();
        }
      };
    }
    UI.changelogModal = cm;
    syncChangelogVersion(opts.scriptVersion || '1.5.0');
    const curMd = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
    const prevMd = readChangelogStore(AW_CHANGELOG_PREV_KEY, '');
    const trimmedCur = curMd.trim();
    const firstHr = trimmedCur.search(/\n---+\s*\n/);
    let pinMd = '';
    let bodyMd = trimmedCur;
    if (firstHr > 0 && /^#\s*【?版本安装须知/.test(trimmedCur)) {
      pinMd = trimmedCur.slice(0, firstHr).trim();
      bodyMd = trimmedCur.slice(firstHr).replace(/^\n---+\s*\n/, '').trim();
    }
    const pinHtml = pinMd ? `<div class="aw-notice-pin aw-md-view">${renderMiniMarkdown(pinMd)}</div>` : '';
    const contentHtml = UI.changelogEditMode
      ? `<textarea class="aw-fb-ta" data-aw-cl-editor="1" style="width:100%;box-sizing:border-box;min-height:240px;font-family:Consolas,'Noto Sans SC',monospace" placeholder="支持标准 Markdown 语法（# 【版本安装须知】、## 标题、- 列表、**加粗**、> 引用，可用 --- 分割顶部须知与正文）">${esc(UI.changelogDraft)}</textarea>`
      : `<div class="aw-md-view" data-aw-cl-rendered="1">${renderMiniMarkdown(bodyMd)}</div>`;
    const footBtns = UI.changelogEditMode
      ? '<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cl-save="1">确定并设为当前公告母版</button><button type="button" class="aw-chip" data-aw-cl-cancel="1">取消</button>'
      : `<button type="button" class="aw-chip" data-aw-cl-edit="1">编辑公告</button>${prevMd ? '<button type="button" class="aw-chip" data-aw-cl-restore="1">还原上一次公告</button>' : ''}<button type="button" class="aw-chip" data-aw-cl-copy="1">复制公告 Markdown</button>`;
    cm.innerHTML = `<div class="aw-changelog-card" data-aw-cl-card="1">
      <div class="aw-changelog-head">
        <span style="font-weight:800;font-size:13px">版本更新公告</span>
        <button type="button" class="aw-close-btn" data-aw-cl-close="1">✕</button>
      </div>
      <div class="aw-changelog-body">${pinHtml}${contentHtml}</div>
      <div class="aw-changelog-foot">${footBtns}${UI.changelogStatusMsg ? `<span class="aw-note-muted" style="margin-left:auto">${esc(UI.changelogStatusMsg)}</span>` : ''}</div>
    </div>`;
    cm.style.display = 'flex';
    const cBtn = cm.querySelector('[data-aw-cl-close]');
    if (cBtn) {
      cBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogOpen = false;
        UI.changelogEditMode = false;
        renderChangelogModal();
      };
    }
    const edTa = cm.querySelector('[data-aw-cl-editor]');
    if (edTa) {
      edTa.onclick = ev => ev.stopPropagation();
      edTa.oninput = () => { UI.changelogDraft = edTa.value; };
    }
    const edBtn = cm.querySelector('[data-aw-cl-edit]');
    if (edBtn) {
      edBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogDraft = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
        UI.changelogEditMode = true;
        UI.changelogStatusMsg = '';
        renderChangelogModal();
      };
    }
    const cancelBtn = cm.querySelector('[data-aw-cl-cancel]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogEditMode = false;
        UI.changelogStatusMsg = '';
        renderChangelogModal();
      };
    }
    const saveBtn = cm.querySelector('[data-aw-cl-save]');
    if (saveBtn) {
      saveBtn.onclick = ev => {
        ev.stopPropagation();
        const nextMd = String(UI.changelogDraft || '').trim();
        if (!nextMd) {
          UI.changelogStatusMsg = '公告内容不能为空';
          renderChangelogModal();
          return;
        }
        const beforeMd = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
        if (beforeMd !== nextMd) writeChangelogStore(AW_CHANGELOG_PREV_KEY, beforeMd);
        writeChangelogStore(AW_CHANGELOG_CUR_KEY, nextMd);
        UI.changelogEditMode = false;
        UI.changelogStatusMsg = '已保存并设为当前公告母版';
        renderChangelogModal();
      };
    }
    const restoreBtn = cm.querySelector('[data-aw-cl-restore]');
    if (restoreBtn) {
      restoreBtn.onclick = ev => {
        ev.stopPropagation();
        const backup = readChangelogStore(AW_CHANGELOG_PREV_KEY, '');
        if (!backup) return;
        const current = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
        writeChangelogStore(AW_CHANGELOG_CUR_KEY, backup);
        writeChangelogStore(AW_CHANGELOG_PREV_KEY, current);
        UI.changelogStatusMsg = '已还原为上一次保存的公告版本';
        renderChangelogModal();
      };
    }
    const copyBtn = cm.querySelector('[data-aw-cl-copy]');
    if (copyBtn) {
      copyBtn.onclick = ev => {
        ev.stopPropagation();
        const mdTxt = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
            nav.clipboard.writeText(mdTxt);
            UI.changelogStatusMsg = '已复制当前公告 Markdown';
          } else {
            UI.changelogStatusMsg = '可点击「编辑公告」全选复制源码';
          }
        } catch (e) { UI.changelogStatusMsg = '可点击「编辑公告」全选复制源码'; }
        renderChangelogModal();
      };
    }
  }

  function readUiPoolPolicy() {
    const policy = typeof opts.getPoolPolicy === 'function' ? opts.getPoolPolicy() : null;
    const mode = policy && policy.unlockedMode;
    return {
      unlockedMode: mode === 'normal' || mode === 'mute' ? mode : 'downweight',
      hideSeenOnMap: Boolean(policy && policy.hideSeenOnMap)
    };
  }

  function computeCurrentTokenStats() {
    const rMode = typeof opts.getRealismMode === 'function' ? (opts.getRealismMode() || UI.realismMode) : UI.realismMode;
    const pureChassis = typeof opts.getPureChassisMode === 'function' ? Boolean(opts.getPureChassisMode()) : false;
    const bRaw = typeof opts.getWeatherBracket === 'function' ? (opts.getWeatherBracket() || UI.weatherBracket) : UI.weatherBracket;
    const bPair = parseBracketPair(bRaw);
    const cBrief = typeof opts.getContinentBrief === 'function' ? opts.getContinentBrief() !== false : true;
    const srBrief = typeof opts.getSubRegionBrief === 'function' ? opts.getSubRegionBrief() !== false : true;
    const tStats = typeof opts.getTokenStats === 'function'
      ? opts.getTokenStats(rMode, bPair.raw, cBrief, srBrief)
      : getRealismTokenStats(UI.snapshot, { realismMode: rMode, bracketPair: bPair.raw, continentBrief: cBrief, subRegionBrief: srBrief, pureChassisMode: pureChassis });
    const hasCreature = typeof opts.getCreatureState === 'function';
    const creatureEnabled = hasCreature && (typeof opts.getCreatureEnabled === 'function'
      ? Boolean(opts.getCreatureEnabled()) : Boolean(opts.getCreatureState()?.enabled));
    return { tStats, rMode, pureChassis, bPair, cBrief, srBrief, hasCreature, creatureEnabled };
  }

  function buildCollapsibleTokenStatsHtml(info, isOpen, extraAttr = '') {
    const { tStats, rMode, pureChassis, cBrief, srBrief, hasCreature, creatureEnabled } = info;
    const totalTokens = tStats.totalTokens || 0;
    const totalChars = tStats.totalChars || 0;
    const atmosBaseChars = tStats.atmosBaseChars ?? 0;
    const atmosBaseTokens = tStats.atmosBaseTokens ?? 0;
    const weatherLoreChars = tStats.weatherLoreChars ?? 0;
    const weatherLoreTokens = tStats.weatherLoreTokens ?? 0;
    const briefChars = tStats.briefChars ?? 0;
    const briefTokens = tStats.briefTokens ?? 0;
    const phenologyChars = tStats.phenologyChars ?? 0;
    const phenologyTokens = tStats.phenologyTokens ?? 0;
    const creatureChars = tStats.creatureChars || 0;
    const creatureTokens = tStats.creatureTokens || 0;
    const ruleSummary = `氛围感 ${tStats.atmosChars} 字（约 ${tStats.atmosTokens} Tokens）｜真实演算 ${tStats.realismChars} 字（约 ${tStats.realismTokens} Tokens，净增 +${tStats.deltaTokens} Tokens）`;
    const creatureStatus = !hasCreature ? '未接入' : !creatureEnabled ? '当前已关闭 · 按回合触发' : creatureTokens > 0 ? '本轮已触发注入' : '本轮未触发（0 字） · 按回合动态触发';
    return `<details class="aw-mod-token-stats aw-token-details" data-aw-token-stats="1"${extraAttr ? ` ${extraAttr}` : ''}${isOpen ? ' open' : ''}>
      <summary class="aw-token-summary" data-aw-token-summary="1">
        <span>Token 公示：本轮实算约 <b>${totalTokens}</b> Tokens（${totalChars} 字）</span>
        <span class="aw-token-summary-hint">含天象/物候/生物动态明细 ▾</span>
      </summary>
      <div class="aw-token-breakdown" data-aw-token-breakdown="1">
        <div class="aw-token-row">
          <span><b>天象底盘</b>（时间/地点/气候基线/星穹/${pureChassis ? '纯底盘留白' : (rMode === 'realism' ? '最真实演算' : '氛围感规则')}）</span>
          <span>${atmosBaseChars} 字 · 约 ${atmosBaseTokens} Tokens</span>
        </div>
        <div class="aw-token-row aw-token-row--sub">
          <span>规则条对比：${esc(ruleSummary)}</span>
        </div>
        <div class="aw-token-row">
          <span><b>特殊天象词条</b>（<code>&lt;weather_lore&gt;</code> · 仅本轮有特殊天象触发时计入）</span>
          <span>${weatherLoreChars} 字 · 约 ${weatherLoreTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>实况与大陆简况</b>（本区子区实况${srBrief ? '开' : '关'} + 全大陆14区简况${cBrief ? '开' : '关'}）</span>
          <span>${briefChars} 字 · 约 ${briefTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>物候引擎</b>（本轮激活时计入）</span>
          <span>${phenologyChars} 字 · 约 ${phenologyTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>生物引擎</b>（${esc(creatureStatus)}）</span>
          <span>生物 ${creatureChars} 字 · 约 ${creatureTokens} Tokens</span>
        </div>
        <div class="aw-token-row aw-token-row--total">
          <span><b>本轮实际合计</b>（以上各子引擎当轮实发总和）</span>
          <span><b>${totalChars} 字 · 约 ${totalTokens} Tokens</b></span>
        </div>
      </div>
    </details>`;
  }

  function renderModulesPop(forceRebuild) {
    const mp = UI.modulesPop;
    if (!mp) return;
    if (!UI.modulesOpen && !editingTarget('modules')) {
      mp.style.display = 'none';
      return;
    }
    mp.style.display = 'flex';
    applyCardSizing();
    const defaultRepo = String(opts.defaultCdnRepo || DEFAULT_GH_REPO);
    const cdnCfg = typeof opts.getCdnConfig === 'function'
      ? opts.getCdnConfig()
      : { enabled: false, repo: defaultRepo, targetVersion: opts.scriptVersion || '1.5.5', activeVersion: opts.scriptVersion || '1.5.5' };
    const curVer = String(opts.scriptVersion || (cdnCfg && cdnCfg.activeVersion) || '1.5.5');
    const tokenInfo = computeCurrentTokenStats();
    const { tStats, rMode, pureChassis, bPair, cBrief, srBrief, hasCreature, creatureEnabled } = tokenInfo;
    const poolPolicy = readUiPoolPolicy();
    const key = `${UI.modMapView}|${UI.modTextFloat}|${UI.textFloatFontSize}|${UI.modMemoBook}|${UI.modMemoAutoCollect}|${rMode}|${cBrief}|${srBrief}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${bPair.raw}|${UI.bracketDraft}|${UI.memoWidthPct}|${UI.memoHeightPct}|${cdnCfg.enabled}|${cdnCfg.repo}|${cdnCfg.targetVersion}|${UI.cdnStatusMsg}|${UI.feedbackOpen}|${UI.feedbackCategory}|${UI.feedbackStatusMsg}|${creatureEnabled}|${pureChassis}`;
    const tokenSig = JSON.stringify([tStats, rMode, pureChassis, cBrief, srBrief, hasCreature, creatureEnabled]);
    const tokenHtml = buildCollapsibleTokenStatsHtml(tokenInfo, Boolean(UI.modTokenDetailsOpen), 'data-aw-mod-token-stats="1"');
    if (!forceRebuild && mp._awKey === key) {
      if (mp._awTokenSig !== tokenSig) {
        mp._awTokenSig = tokenSig;
        const statsEl = mp.querySelector('[data-aw-token-stats]');
        if (statsEl) {
          const wasOpen = Boolean(statsEl.open);
          UI.modTokenDetailsOpen = wasOpen;
          statsEl.outerHTML = buildCollapsibleTokenStatsHtml(tokenInfo, wasOpen, 'data-aw-mod-token-stats="1"');
          const nextEl = mp.querySelector('[data-aw-token-stats]');
          if (nextEl) nextEl.ontoggle = () => { UI.modTokenDetailsOpen = Boolean(nextEl.open); };
        }
      }
      return;
    }
    mp._awKey = key;
    mp._awTokenSig = tokenSig;

    const rows = [
      ['map', '地图天象预报', '大区气象、子区实况、星穹共鸣与三日预报', UI.modMapView],
      ['text', '正文天象浮窗', '正文专有天象词条高亮与随文解释浮窗', UI.modTextFloat],
      ['memo', '手账本', '默认关闭；开启后从酒馆魔棒菜单打开（已写内容永久保留）', UI.modMemoBook]
    ];
    if (hasCreature && typeof opts.setCreatureEnabled === 'function') {
      rows.push(['creature', '生物生态 Demo', '启用生物随机池、尾部注入与正文生物词条浮窗', creatureEnabled]);
    }

    let html = `<div class="aw-card-head"><span style="font-weight:800;font-size:12px">阿斯塔利亚 · 世界 Demo <span class="aw-tag-pill">前端模块总控 · 运行 v${esc(curVer)}</span></span><button type="button" class="aw-close-btn" data-aw-mod-close="1">×</button></div>`;
    html += tokenHtml;
    rows.forEach(([id, title, desc, on]) => {
      const fsCtrlHtml = id === 'text'
        ? `<div style="display:flex;align-items:center;gap:5px;margin-top:4px;font-size:10px;color:var(--theme-text-secondary,#5c4935)">
            <span>浮窗字号</span>
            <button type="button" class="aw-mini-step" data-aw-float-fs="-1" title="减小浮窗字号">-</button>
            <button type="button" class="aw-chip" data-aw-float-fs-reset="1" title="点击恢复默认 15px" style="padding:1px 6px">${UI.textFloatFontSize}px</button>
            <button type="button" class="aw-mini-step" data-aw-float-fs="+1" title="增大浮窗字号">+</button>
          </div>`
        : '';
      html += `<div class="aw-mod-row">
        <div class="aw-mod-info"><span class="aw-mod-name">${esc(title)}</span><span class="aw-mod-desc">${esc(desc)}</span>${fsCtrlHtml}</div>
        <button type="button" class="aw-mod-toggle ${on ? 'aw-mod-toggle--on' : ''}" data-aw-mod="${id}">${on ? '已开启' : '已关闭'}</button>
      </div>`;
    });

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-name">附带本大区子区实况</span>
        <button type="button" class="aw-mod-toggle ${srBrief ? 'aw-mod-toggle--on' : ''}" data-aw-srbrief="1">${srBrief ? '已开启' : '已关闭'}</button>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-name">附带全大陆14区简况</span>
        <button type="button" class="aw-mod-toggle ${cBrief ? 'aw-mod-toggle--on' : ''}" data-aw-cbrief="1">${cBrief ? '已开启' : '已关闭'}</button>
      </div>
    </div>`;

    html += `<div class="aw-mod-row">
      <span class="aw-mod-name">界面布局编辑</span>
      <span class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-hud-edit="1">自定义布局</button>
        <button type="button" class="aw-chip" data-aw-window-reset="1">重置</button>
      </span>
    </div>`;

    const bracketPresets = [
      ['『』', '『』推荐'],
      ['「」', '「」原版'],
      ['【】', '【】'],
      ['[]', '[]'],
      ['《》', '《》']
    ];
    const wDisp = UI.memoWidthPct > 0 ? `${UI.memoWidthPct}%` : '默认';
    const hDisp = UI.memoHeightPct > 0 ? `${UI.memoHeightPct}%` : '默认';
    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-info"><span class="aw-mod-name">纯底盘推演（自由留白）</span><span class="aw-mod-desc">开启后停用预设图鉴抽卡，只给 AI 基本天色、气候和环境感受，剧情怎么演由你决定。</span></span>
        <button type="button" class="aw-mod-toggle ${pureChassis ? 'aw-mod-toggle--on' : ''}" data-aw-pure-chassis="1">${pureChassis ? '已开启' : '已关闭'}</button>
      </div>
    </div>`;

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <details class="aw-mod-details">
        <summary>高级偏好（随机池避让 / 演算强度 / 识别框 / 手账参数）</summary>
        <div style="display:flex;flex-direction:column;gap:7px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="aw-mod-name">防看腻：预报隐藏已收录天象</span>
            <button type="button" class="aw-mod-toggle ${poolPolicy.hideSeenOnMap ? 'aw-mod-toggle--on' : ''}" data-aw-hideseen="1">${poolPolicy.hideSeenOnMap ? '已开启' : '已关闭'}</button>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span class="aw-mod-name">已收录自动避让</span>
            <span style="display:inline-flex;gap:4px;flex-wrap:wrap">
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'normal' ? 'aw-chip--on' : ''}" data-aw-unlmode="normal">正常</button>
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'downweight' ? 'aw-chip--on' : ''}" data-aw-unlmode="downweight">自动降权4%</button>
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'mute' ? 'aw-chip--on' : ''}" data-aw-unlmode="mute">暂退随机池</button>
            </span>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span class="aw-mod-name">天象交互演算强度</span>
            <span style="display:inline-flex;gap:4px">
              <button type="button" class="aw-chip ${rMode !== 'realism' ? 'aw-chip--on' : ''}" data-aw-realism="atmosphere">氛围感渲染</button>
              <button type="button" class="aw-chip ${rMode === 'realism' ? 'aw-chip--on' : ''}" data-aw-realism="realism">最真实演算(测试版)</button>
            </span>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
              <span class="aw-mod-name">正文天象识别框</span>
              <span style="font-size:10px;opacity:0.82">当前：<b>${esc(bPair.open)}天象名${esc(bPair.close)}</b></span>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap">
              ${bracketPresets.map(([val, lbl]) => `<button type="button" class="aw-chip ${bPair.raw === val ? 'aw-chip--on' : ''}" data-aw-bracket="${esc(val)}">${esc(lbl)}</button>`).join('')}
            </div>
            <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
              <input type="text" class="aw-codex-search" style="flex:1;min-width:92px;padding:2px 6px;font-size:10.5px" data-aw-bracket-input="1" value="${esc(UI.bracketDraft || bPair.raw)}" placeholder="自定义成对框如 〔〕">
              <button type="button" class="aw-chip" data-aw-bracket-apply="1">应用自定义</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="aw-mod-name">手账自动收录</span>
            <button type="button" class="aw-mod-toggle ${UI.modMemoAutoCollect ? 'aw-mod-toggle--on' : ''}" data-aw-mod="memoAuto">${UI.modMemoAutoCollect ? '已开启' : '已关闭'}</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:3px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <span class="aw-mod-name">手账窗口大小</span>
              <button type="button" class="aw-chip" data-aw-mbsize-reset="1">恢复默认</button>
            </div>
            <div class="aw-set-head"><span>宽度</span><span class="aw-set-val">${esc(wDisp)}</span></div>
            <input type="range" class="aw-slider" min="55" max="98" step="2" value="${UI.memoWidthPct > 0 ? UI.memoWidthPct : 86}" data-aw-mbsize-w="1">
            <div class="aw-set-head"><span>高度</span><span class="aw-set-val">${esc(hDisp)}</span></div>
            <input type="range" class="aw-slider" min="40" max="94" step="2" value="${UI.memoHeightPct > 0 ? UI.memoHeightPct : 62}" data-aw-mbsize-h="1">
          </div>
        </div>
      </details>
    </div>`;

    // Version Changelog + jsDelivr One-Click Version Updater (Repo built-in by default!)
    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px;margin-top:2px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <span class="aw-mod-name">云端热更新与公告</span>
        <button type="button" class="aw-chip" data-aw-open-changelog="1">查看更新公告</button>
      </div>
      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
        <label style="font-size:10px;opacity:0.8">目标版本</label>
        <input type="text" class="aw-codex-search" style="width:76px;flex:0 0 auto;padding:2px 6px;font-size:10.5px" data-aw-cdn-ver="1" value="${esc(cdnCfg.targetVersion || curVer)}" placeholder="${esc(curVer)}">
        <button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cdn-apply="1">拉取更新</button>
        <button type="button" class="aw-mod-toggle" data-aw-cdn-local="1">${cdnCfg.enabled ? '切回本地' : '当前:内置'}</button>
      </div>
      <details style="font-size:10px;opacity:0.78">
        <summary style="cursor:pointer;user-select:none">官方源：${esc(cdnCfg.repo || defaultRepo)}（展开可改） · 当前内核 v${esc(curVer)}</summary>
        <div style="display:flex;gap:4px;margin-top:4px">
          <input type="text" class="aw-codex-search" style="flex:1;min-width:0;padding:2px 6px;font-size:10px" data-aw-cdn-repo="1" value="${esc(cdnCfg.repo || defaultRepo)}" placeholder="用户名/仓库名">
          <button type="button" class="aw-chip" data-aw-cdn-resetrepo="1">恢复官方源</button>
        </div>
      </details>
      <div class="aw-mod-desc" data-aw-cdn-status="1">${esc(UI.cdnStatusMsg || '输入创意工坊目前最新脚本版本号，或以鸽子乐园置顶最新版本号为主（最快同步显示为鸽子乐园）；当前 v' + curVer)}</div>
    </div>`;

    // Collapsible Player Feedback Drawer
    const fbCats = [
      ['bug', '使用 Bug'],
      ['opt', '优化建议'],
      ['idea', '天象灵感'],
      ['auth', '授权联系'],
      ['other', '其他反馈']
    ].map(([id, lbl]) => `<button type="button" class="aw-chip ${UI.feedbackCategory === id ? 'aw-chip--on' : ''}" data-aw-fb-cat="${id}">${lbl}</button>`).join('');

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px">
      <button type="button" class="aw-cands-toggle" data-aw-fb-toggle="1">
        <span class="aw-mod-name">问题反馈与交流窗口</span>
        <span style="font-size:10px;opacity:0.75">${UI.feedbackOpen ? '收起 ▾' : '展开 ▸'}</span>
      </button>
      ${UI.feedbackOpen ? `<div class="aw-fb-box" data-aw-fb-panel="1">
        <div style="display:flex;gap:4px;flex-wrap:wrap">${fbCats}</div>
        <textarea class="aw-fb-ta" data-aw-fb-body="1" placeholder="【必填】描述遇到的问题、优化建议、天象灵感投稿或授权联系说明…">${esc(UI.feedbackBody)}</textarea>
        <input type="text" class="aw-codex-search" style="width:100%;box-sizing:border-box;padding:3px 6px;font-size:10px" data-aw-fb-expect="1" value="${esc(UI.feedbackExpect)}" placeholder="期待修复后效果 / 灵感补充设定（选填）">
        <input type="text" class="aw-codex-search" style="width:100%;box-sizing:border-box;padding:3px 6px;font-size:10px" data-aw-fb-contact="1" value="${esc(UI.feedbackContact)}" placeholder="你的称呼 / Discord 或 QQ 备注（选填）">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          <button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-fb-dc="1">前往作者 Discord</button>
          ${FEEDBACK_ENDPOINT ? '<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-fb-send="1">直达投递</button>' : ''}
          <button type="button" class="aw-mod-toggle" data-aw-fb-copy="1">复制规范报告</button>
          <button type="button" class="aw-mod-toggle" data-aw-fb-gh="1">提交到 GitHub</button>
        </div>
        ${UI.feedbackStatusMsg ? `<div class="aw-mod-desc" style="color:var(--theme-primary-bg, #8b3a2b)">${esc(UI.feedbackStatusMsg)}</div>` : ''}
        <div class="aw-mod-desc" style="font-size:9.5px;opacity:0.78">提示：填写上方内容后点「复制规范报告」，直达作者 Discord 或 GitHub 主页粘贴并附上截图发送即可；恶意辱骂将直接屏蔽。</div>
      </div>` : ''}
    </div>`;

    html += '<div class="aw-note-muted" style="margin-top:6px;padding-top:5px;border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);font-size:10px">✦ 底层天气演算、&lt;weather_current&gt; 注入与 &lt;tp&gt; 同步永久静默运行，不受界面开关影响。</div>';
    mp.innerHTML = `<div class="aw-corner-scroll">${html}</div>${cornerGripHtml('modules')}`;
    const modTokenStats = mp.querySelector('[data-aw-token-stats]');
    if (modTokenStats) {
      modTokenStats.ontoggle = () => { UI.modTokenDetailsOpen = Boolean(modTokenStats.open); };
    }
    bindWindowScaleGrip(mp, 'modules');
    const editLayout = mp.querySelector('[data-aw-hud-edit]');
    if (editLayout) editLayout.onclick = startHudEdit;
    const resetWindows = mp.querySelector('[data-aw-window-reset]');
    if (resetWindows) resetWindows.onclick = resetHudLayout;

    const closeBtn = mp.querySelector('[data-aw-mod-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.modulesOpen = false;
        renderToolbar();
        renderModulesPop(true);
      };
    }
    const clBtn = mp.querySelector('[data-aw-open-changelog]');
    if (clBtn) {
      clBtn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('changelog');
        UI.changelogOpen = true;
        renderAll();
        renderChangelogModal();
      };
    }
    const mbWInp = mp.querySelector('[data-aw-mbsize-w]');
    const mbHInp = mp.querySelector('[data-aw-mbsize-h]');
    const mbReset = mp.querySelector('[data-aw-mbsize-reset]');
    if (mbWInp) {
      mbWInp.onclick = ev => ev.stopPropagation();
      mbWInp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.memoWidthPct = Math.max(55, Math.min(98, Math.round(Number(mbWInp.value) || 86)));
        savePrefs();
        if (typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderModulesPop(true);
      };
    }
    if (mbHInp) {
      mbHInp.onclick = ev => ev.stopPropagation();
      mbHInp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.memoHeightPct = Math.max(40, Math.min(94, Math.round(Number(mbHInp.value) || 62)));
        savePrefs();
        if (typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderModulesPop(true);
      };
    }
    if (mbReset) {
      mbReset.onclick = ev => {
        ev.stopPropagation();
        UI.memoWidthPct = 0;
        UI.memoHeightPct = 0;
        savePrefs();
        if (typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderModulesPop(true);
      };
    }

    const verInp = mp.querySelector('[data-aw-cdn-ver]');
    const repoInp = mp.querySelector('[data-aw-cdn-repo]');
    const resetRepoBtn = mp.querySelector('[data-aw-cdn-resetrepo]');
    if (verInp) verInp.onclick = ev => ev.stopPropagation();
    if (repoInp) repoInp.onclick = ev => ev.stopPropagation();
    if (resetRepoBtn) {
      resetRepoBtn.onclick = ev => {
        ev.stopPropagation();
        if (repoInp) repoInp.value = defaultRepo;
        if (typeof opts.applyCdnUpdate === 'function') {
          UI.cdnStatusMsg = '已重置为官方源：' + defaultRepo;
        }
        renderModulesPop(true);
      };
    }
    const applyCdnBtn = mp.querySelector('[data-aw-cdn-apply]');
    if (applyCdnBtn) {
      applyCdnBtn.onclick = async ev => {
        ev.stopPropagation();
        const ver = verInp ? String(verInp.value || '').trim() : curVer;
        const repo = (repoInp ? String(repoInp.value || '').trim() : '') || String(cdnCfg.repo || defaultRepo);
        UI.cdnStatusMsg = `正在从 jsDelivr 拉取 ${ver || curVer}...`;
        renderModulesPop(true);
        if (typeof opts.applyCdnUpdate === 'function') {
          try {
            const res = await opts.applyCdnUpdate({ enabled: true, repo, targetVersion: ver || curVer });
            UI.cdnStatusMsg = (res && res.message) ? res.message : '已完成热更新检查';
          } catch (e) {
            UI.cdnStatusMsg = '拉取失败：' + (e && e.message ? e.message : '网络或版本号有误');
          }
          renderModulesPop(true);
        }
      };
    }
    const localCdnBtn = mp.querySelector('[data-aw-cdn-local]');
    if (localCdnBtn) {
      localCdnBtn.onclick = ev => {
        ev.stopPropagation();
        if (typeof opts.disableCdnUpdate === 'function') {
          opts.disableCdnUpdate();
        }
        UI.cdnStatusMsg = '已切回本地内置脚本（刷新后不再联网检测）';
        renderModulesPop(true);
      };
    }
    const fbToggle = mp.querySelector('[data-aw-fb-toggle]');
    if (fbToggle) {
      fbToggle.onclick = ev => {
        ev.stopPropagation();
        UI.feedbackOpen = !UI.feedbackOpen;
        renderModulesPop(true);
      };
    }
    if (UI.feedbackOpen) {
      mp.querySelectorAll('[data-aw-fb-cat]').forEach(cb => {
        cb.onclick = ev => {
          ev.stopPropagation();
          UI.feedbackCategory = cb.getAttribute('data-aw-fb-cat') || 'bug';
          renderModulesPop(true);
        };
      });
      const fbBodyInp = mp.querySelector('[data-aw-fb-body]');
      const fbExpInp = mp.querySelector('[data-aw-fb-expect]');
      const fbConInp = mp.querySelector('[data-aw-fb-contact]');
      if (fbBodyInp) {
        fbBodyInp.onclick = ev => ev.stopPropagation();
        fbBodyInp.oninput = () => { UI.feedbackBody = fbBodyInp.value || ''; };
      }
      if (fbExpInp) {
        fbExpInp.onclick = ev => ev.stopPropagation();
        fbExpInp.oninput = () => { UI.feedbackExpect = fbExpInp.value || ''; };
      }
      if (fbConInp) {
        fbConInp.onclick = ev => ev.stopPropagation();
        fbConInp.oninput = () => { UI.feedbackContact = fbConInp.value || ''; };
      }
      const fbCopy = mp.querySelector('[data-aw-fb-copy]');
      if (fbCopy) {
        fbCopy.onclick = ev => {
          ev.stopPropagation();
          const md = formatFeedbackMarkdown(curVer);
          try {
            const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
            if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
              nav.clipboard.writeText(md);
              UI.feedbackStatusMsg = '已复制规范反馈模板，可直接粘贴发给作者 ✓';
            } else {
              UI.feedbackStatusMsg = '已生成规范文本：请在开发工具或文本区复制';
            }
          } catch (e) {
            UI.feedbackStatusMsg = '请手动复制内容';
          }
          renderModulesPop(true);
        };
      }
      const fbDc = mp.querySelector('[data-aw-fb-dc]');
      if (fbDc) {
        fbDc.onclick = ev => {
          ev.stopPropagation();
          try {
            const Win = (UI.doc && UI.doc.defaultView) || host;
            if (Win && typeof Win.open === 'function') Win.open(AUTHOR_DISCORD_URL, '_blank', 'noopener');
            UI.feedbackStatusMsg = '已打开作者 Discord 页面（可点击「复制规范报告」粘贴发送）';
          } catch (e) {
            UI.feedbackStatusMsg = '请前往 Discord：' + AUTHOR_DISCORD_URL;
          }
          renderModulesPop(true);
        };
      }
      const fbGh = mp.querySelector('[data-aw-fb-gh]');
      if (fbGh) {
        fbGh.onclick = ev => {
          ev.stopPropagation();
          const repoSlug = (cdnCfg && cdnCfg.repo) || defaultRepo;
          const title = encodeURIComponent(`[${UI.feedbackCategory}] ${(UI.feedbackBody || '反馈').slice(0, 36)}`);
          const body = encodeURIComponent(formatFeedbackMarkdown(curVer));
          const issueUrl = `https://github.com/${repoSlug}/issues/new?title=${title}&body=${body}`;
          try {
            const Win = (UI.doc && UI.doc.defaultView) || host;
            if (Win && typeof Win.open === 'function') Win.open(issueUrl, '_blank', 'noopener');
            UI.feedbackStatusMsg = '已打开反馈提交页（如有截图请在页面直接粘贴）✓';
          } catch (e) {
            UI.feedbackStatusMsg = '请访问：' + issueUrl;
          }
          renderModulesPop(true);
        };
      }
      const fbSend = mp.querySelector('[data-aw-fb-send]');
      if (fbSend && FEEDBACK_ENDPOINT) {
        fbSend.onclick = async ev => {
          ev.stopPropagation();
          UI.feedbackStatusMsg = '正在投递反馈...';
          renderModulesPop(true);
          try {
            const fd = new FormData();
            fd.append('category', UI.feedbackCategory);
            fd.append('message', formatFeedbackMarkdown(curVer));
            const ffn = (host && host.fetch) || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
            const r = ffn ? await ffn(FEEDBACK_ENDPOINT, { method: 'POST', body: fd }) : null;
            UI.feedbackStatusMsg = r && r.ok ? '已成功投递至开发者反馈箱，感谢建议！' : '投递未成功，可点「复制规范报告」或前往 GitHub 提交';
          } catch (e) {
            UI.feedbackStatusMsg = '网络异常，可点「复制规范报告」或前往 GitHub 提交';
          }
          renderModulesPop(true);
        };
      }
    }
    const pureBtn = mp.querySelector('[data-aw-pure-chassis]');
    if (pureBtn) pureBtn.onclick = () => {
      if (typeof opts.setPureChassisMode !== 'function') return;
      Promise.resolve(opts.setPureChassisMode(!pureChassis)).then(() => renderModulesPop(true));
    };
    mp.querySelectorAll('[data-aw-realism]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const nextMode = btn.getAttribute('data-aw-realism') === 'realism' ? 'realism' : 'atmosphere';
        UI.realismMode = nextMode;
        savePrefs();
        if (typeof opts.setRealismMode === 'function') {
          Promise.resolve(opts.setRealismMode(nextMode)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
        }
      };
    });
    const cbBtn = mp.querySelector('[data-aw-cbrief]');
    if (cbBtn) {
      cbBtn.onclick = ev => {
        ev.stopPropagation();
        const nextBrief = !cBrief;
        if (typeof opts.setContinentBrief === 'function') {
          Promise.resolve(opts.setContinentBrief(nextBrief)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
        }
      };
    }
    const applyBracketSpec = rawSpec => {
      const nextPair = parseBracketPair(rawSpec);
      UI.weatherBracket = nextPair.raw;
      UI.bracketDraft = nextPair.raw;
      savePrefs();
      if (typeof opts.setWeatherBracket === 'function') {
        Promise.resolve(opts.setWeatherBracket(nextPair.raw)).then(() => { renderModulesPop(true); });
      } else {
        renderModulesPop(true);
      }
    };
    const srBriefBtn = mp.querySelector('[data-aw-srbrief]');
    if (srBriefBtn) {
      srBriefBtn.onclick = ev => {
        ev.stopPropagation();
        const nextSr = !srBrief;
        if (typeof opts.setSubRegionBrief === 'function') {
          Promise.resolve(opts.setSubRegionBrief(nextSr)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
        }
      };
    }
    mp.querySelectorAll('[data-aw-float-fs]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const d = Number(btn.getAttribute('data-aw-float-fs')) || 0;
        UI.textFloatFontSize = Math.max(12, Math.min(22, Math.round((UI.textFloatFontSize || 15) + d)));
        savePrefs();
        if (typeof opts.onTextFloatFontSizeChanged === 'function') opts.onTextFloatFontSizeChanged(UI.textFloatFontSize);
        renderModulesPop(true);
      };
    });
    const fsResetBtn = mp.querySelector('[data-aw-float-fs-reset]');
    if (fsResetBtn) {
      fsResetBtn.onclick = ev => {
        ev.stopPropagation();
        UI.textFloatFontSize = 15;
        savePrefs();
        if (typeof opts.onTextFloatFontSizeChanged === 'function') opts.onTextFloatFontSizeChanged(UI.textFloatFontSize);
        renderModulesPop(true);
      };
    }
    const hideSeenBtn = mp.querySelector('[data-aw-hideseen]');
    if (hideSeenBtn) {
      hideSeenBtn.onclick = ev => {
        ev.stopPropagation();
        const nextHide = !poolPolicy.hideSeenOnMap;
        if (typeof opts.setPoolPolicy === 'function') {
          Promise.resolve(opts.setPoolPolicy({ hideSeenOnMap: nextHide })).then(() => { renderAll(true); });
        } else {
          renderAll(true);
        }
      };
    }
    mp.querySelectorAll('[data-aw-unlmode]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const mode = btn.getAttribute('data-aw-unlmode') || 'downweight';
        if (typeof opts.setPoolPolicy === 'function') {
          Promise.resolve(opts.setPoolPolicy({ unlockedMode: mode })).then(() => { renderAll(true); });
        } else {
          renderAll(true);
        }
      };
    });
    mp.querySelectorAll('[data-aw-bracket]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        applyBracketSpec(btn.getAttribute('data-aw-bracket'));
      };
    });
    const brInput = mp.querySelector('[data-aw-bracket-input]');
    if (brInput) {
      brInput.onclick = ev => ev.stopPropagation();
      brInput.oninput = () => { UI.bracketDraft = brInput.value; };
      brInput.onkeydown = ev => {
        if (ev && ev.key === 'Enter') {
          ev.stopPropagation();
          applyBracketSpec(brInput.value);
        }
      };
    }
    const brApply = mp.querySelector('[data-aw-bracket-apply]');
    if (brApply) {
      brApply.onclick = ev => {
        ev.stopPropagation();
        applyBracketSpec(brInput ? brInput.value : UI.bracketDraft);
      };
    }
    mp.querySelectorAll('[data-aw-mod]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const k = btn.getAttribute('data-aw-mod');
        if (k === 'creature') {
          btn.disabled = true;
          Promise.resolve(opts.setCreatureEnabled(!creatureEnabled)).then(() => renderAll(true)).finally(() => {
            btn.disabled = false;
          });
          return;
        }
        if (k === 'map') {
          UI.modMapView = !UI.modMapView;
          if (!UI.modMapView) {
            UI.forecastMode = false;
            UI.selectedRegionId = null;
            UI.settingsOpen = false;
          }
        } else if (k === 'text') {
          UI.modTextFloat = !UI.modTextFloat;
        } else if (k === 'memo') {
          UI.modMemoBook = !UI.modMemoBook;
          UI.memoExplicit = true;
        } else if (k === 'memoAuto') {
          UI.modMemoAutoCollect = !UI.modMemoAutoCollect;
        }
        savePrefs();
        if (typeof opts.onModulePrefsChanged === 'function') {
          opts.onModulePrefsChanged({
            modMapView: UI.modMapView,
            modTextFloat: UI.modTextFloat,
            modMemoBook: UI.modMemoBook,
            modMemoAutoCollect: UI.modMemoAutoCollect
          });
        }
        renderAll(true);
      };
    });
  }

  function renderToolbar() {
    const tb = UI.toolbar;
    if (!tb) return;
    const snap = UI.snapshot;
    if (!UI.modMapView) {
      UI.forecastMode = false;
      UI.selectedRegionId = null;
      UI.settingsOpen = false;
    }
    const isCollapsed = Boolean(UI.toolbarCollapsed);
    let html = '';

    if (UI.modMapView && !UI.forecastMode && UI.showCornerBadge && snap && snap.location) {
      const reg = snap.regions && snap.regions[snap.location.regionId];
      if (reg) {
        const label = snap.location.sanctuary ? '结界恒温常润' : reg.base.label;
        const iconKey = snap.location.sanctuary ? 'grace' : (reg.special ? reg.special.icon : reg.base.icon);
        html += `<div class="aw-corner-pill" data-aw-act="open-cur" title="点击查看当前地区天象详情">${renderWeatherIcon(iconKey, UI.iconMode, 14)}<span>${esc(reg.shortName)} · ${esc(label)}</span></div>`;
      }
    }

    if (!isCollapsed) {
      if (UI.modMapView && UI.forecastMode) {
        const em = typeof opts.getEternalOverride === 'function' ? opts.getEternalOverride() : 'auto';
        const showEternalPill = Boolean(snap && snap.eternalNight) || em === 'on';
        if (showEternalPill) {
          const emText = em === 'on' ? '永夜:开' : '永夜中';
          html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--active" data-aw-act="cycle-eternal" title="当前处于阿斯塔利亚的永夜；点击可切换 自动/开/关">${emText}</button>`;
        }
      }

      html += `<button type="button" class="aw-btn aw-btn--mini ${UI.codexOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-codex" title="打开阿斯塔利亚天象图鉴">图鉴</button>`;

      if (UI.modMapView) {
        html += `<button type="button" class="aw-btn aw-btn--mini ${UI.subRegOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-subreg" title="展开当前或任意大区的极简竖版子区天气预报">子区</button>`;
        html += `<button type="button" class="aw-btn aw-btn--mini ${UI.settingsOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-settings" title="调节城市地标显示、窗口宽窄、字号与渲染档位">调节</button>`;
      }

      html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--master ${UI.modulesOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-modules" title="前端模块总控">总控</button>`;
    }

    if (UI.modMapView) {
      html += `<button type="button" class="aw-btn ${UI.forecastMode ? 'aw-btn--active' : ''}" data-aw-act="toggle-mode"><span>${UI.forecastMode ? '返回地图' : '天象预报'}</span></button>`;
    }

    html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--fold ${!isCollapsed ? 'aw-btn--active' : ''}" data-aw-act="toggle-tb-fold" title="${isCollapsed ? '展开图鉴、子区、调节与总控' : '收起右上角工具栏'}">${isCollapsed ? '天象 ▾' : '收起 ▴'}</button>`;

    if (tb._awLastHtml === html) return;
    tb._awLastHtml = html;
    tb.innerHTML = html;

    tb.querySelectorAll('[data-aw-act]').forEach(el => {
      el.onclick = ev => {
        ev.stopPropagation();
        const act = el.getAttribute('data-aw-act');
        if (act === 'toggle-tb-fold') {
          UI.toolbarCollapsed = !UI.toolbarCollapsed;
          savePrefs();
          renderAll(true);
        } else if (act === 'toggle-modules') {
          const nextOpen = !UI.modulesOpen;
          if (nextOpen) closeOtherPanels('modules');
          UI.modulesOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-mode') {
          UI.forecastMode = !UI.forecastMode;
          UI.modulesOpen = false;
          if (!UI.forecastMode) closeOtherPanels('none');
          renderAll();
        } else if (act === 'toggle-codex') {
          const nextOpen = !UI.codexOpen;
          if (nextOpen) closeOtherPanels('codex');
          UI.codexOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-subreg') {
          const nextOpen = !UI.subRegOpen;
          if (nextOpen) {
            closeOtherPanels('subreg');
            UI.forecastMode = true;
          }
          UI.subRegOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-settings') {
          const nextOpen = !UI.settingsOpen;
          if (nextOpen) {
            closeOtherPanels('settings');
            UI.forecastMode = true;
          }
          UI.settingsOpen = nextOpen;
          renderAll(true);
        } else if (act === 'cycle-eternal') {
          const cur = typeof opts.getEternalOverride === 'function' ? opts.getEternalOverride() : 'auto';
          const next = cur === 'auto' ? 'on' : (cur === 'on' ? 'off' : 'auto');
          if (typeof opts.setEternalOverride === 'function') {
            Promise.resolve(opts.setEternalOverride(next)).then(() => {
              renderAll(true);
            });
          }
        } else if (act === 'open-cur' && snap && snap.location && UI.modMapView) {
          closeOtherPanels('detail');
          UI.forecastMode = true;
          UI.selectedRegionId = snap.location.regionId;
          renderAll(true);
        }
      };
    });
  }

  function renderSettingsPop(forceRebuild) {
    const sp = UI.settingsPop;
    if (!sp) return;
    if (!editingTarget('settings') && (!UI.modMapView || !UI.forecastMode || !UI.settingsOpen)) {
      sp.style.display = 'none';
      return;
    }
    applyCardSizing();
    sp.style.display = 'flex';
    const em = typeof opts.getEternalOverride === 'function' ? opts.getEternalOverride() : 'auto';
    const badgePct = Math.round(UI.badgeScale * 100);
    const BADGE_THEMES = { serif: '典雅衬线', scroll: '古籍手卷', glass: '琉璃夜影', clean: '极简清晰' };
    const stateKey = `${UI.markerOpacity}|${UI.fontScale}|${UI.badgeScale}|${UI.badgeTheme}|${UI.fxLevel}|${UI.iconMode}|${em}`;
    if (!forceRebuild && sp._awKey === stateKey) return;
    sp._awKey = stateKey;

    const opText = UI.markerOpacity === 0 ? '已隐藏 (防误触)' : `${UI.markerOpacity}%`;
    const fontText = UI.fontScale < 0.95 ? '小' : (UI.fontScale > 1.05 ? '大' : '适中');
    let html = '<div class="aw-card-head"><span style="font-weight:800;font-size:12px">天象视图调节</span><button type="button" class="aw-close-btn" data-aw-act="close-settings">×</button></div>';

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>原版城市地标显隐</span><span class="aw-set-val" data-aw-val="marker">${opText}</span></div>
      <input type="range" class="aw-slider" min="0" max="100" step="5" value="${UI.markerOpacity}" data-aw-range="markerOpacity">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.markerOpacity === 0 ? 'aw-chip--on' : ''}" data-aw-act="marker-0">全隐(防误触)</button>
        <button type="button" class="aw-chip ${UI.markerOpacity === 20 ? 'aw-chip--on' : ''}" data-aw-act="marker-20">淡淡透底</button>
        <button type="button" class="aw-chip ${UI.markerOpacity === 100 ? 'aw-chip--on' : ''}" data-aw-act="marker-100">全显</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>大区天气标签大小</span><span class="aw-set-val" data-aw-val="bs">${badgePct}%</span></div>
      <input type="range" class="aw-slider" min="0.65" max="1.30" step="0.05" value="${UI.badgeScale}" data-aw-range="badgeScale">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${badgePct <= 78 ? 'aw-chip--on' : ''}" data-aw-act="badge-0.75">紧凑 75%</button>
        <button type="button" class="aw-chip ${badgePct >= 95 && badgePct <= 105 ? 'aw-chip--on' : ''}" data-aw-act="badge-1">标准 100%</button>
        <button type="button" class="aw-chip ${badgePct >= 115 ? 'aw-chip--on' : ''}" data-aw-act="badge-1.2">大号 120%</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>大区标签字体与风格</span><span class="aw-set-val">${BADGE_THEMES[UI.badgeTheme] || '典雅衬线'}</span></div>
      <div class="aw-chip-row">
        ${Object.entries(BADGE_THEMES).map(([k, lbl]) => `<button type="button" class="aw-chip ${UI.badgeTheme === k ? 'aw-chip--on' : ''}" data-aw-act="btheme-${k}">${lbl}</button>`).join('')}
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>窗口文字大小</span><span class="aw-set-val">${fontText}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.fontScale < 0.95 ? 'aw-chip--on' : ''}" data-aw-act="font-0.9">小</button>
        <button type="button" class="aw-chip ${UI.fontScale >= 0.95 && UI.fontScale <= 1.05 ? 'aw-chip--on' : ''}" data-aw-act="font-1">适中</button>
        <button type="button" class="aw-chip ${UI.fontScale > 1.05 ? 'aw-chip--on' : ''}" data-aw-act="font-1.15">大</button>
      </div>
    </div>`;

    const fxText = UI.fxLevel === 'off' ? '零渲染(极简省电)' : (UI.fxLevel === 'veil' ? '静态薄雾(v1省电)' : '动态云层(特效)');
    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>气象渲染档位 (防卡顿分层)</span><span class="aw-set-val">${fxText}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.fxLevel === 'off' ? 'aw-chip--on' : ''}" data-aw-act="fx-off">全关(零负载)</button>
        <button type="button" class="aw-chip ${UI.fxLevel === 'veil' ? 'aw-chip--on' : ''}" data-aw-act="fx-veil">静态薄雾(v1)</button>
        <button type="button" class="aw-chip ${UI.fxLevel === 'dynamic' ? 'aw-chip--on' : ''}" data-aw-act="fx-dynamic">动态云层</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>天气图标风格</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-act="toggle-icon">${UI.iconMode === 'svg' ? '当前:矢量SVG (点击切Emoji)' : '当前:Emoji (点击切矢量)'}</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row aw-set-row--subtle">
      <div class="aw-set-head"><span>永夜试演覆写</span><span class="aw-set-val">${em === 'on' ? '强制开' : (em === 'off' ? '强制关' : '自动识别')}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${em === 'auto' ? 'aw-chip--on' : ''}" data-aw-act="eternal-auto">自动</button>
        <button type="button" class="aw-chip ${em === 'on' ? 'aw-chip--on' : ''}" data-aw-act="eternal-on">开</button>
        <button type="button" class="aw-chip ${em === 'off' ? 'aw-chip--on' : ''}" data-aw-act="eternal-off">关</button>
      </div>
    </div>`;

    sp.innerHTML = `<div class="aw-corner-scroll">${html}</div>${cornerGripHtml('settings')}`;
    bindWindowScaleGrip(sp, 'settings');

    sp.querySelectorAll('[data-aw-range]').forEach(inp => {
      inp.oninput = ev => {
        ev.stopPropagation();
        const key = inp.getAttribute('data-aw-range');
        const val = Number(inp.value);
        if (!isFinite(val)) return;
        if (key === 'markerOpacity') {
          UI.markerOpacity = val;
          const lbl = sp.querySelector('[data-aw-val="marker"]');
          if (lbl) lbl.textContent = val === 0 ? '已隐藏 (防误触)' : `${val}%`;
          applyForecastMarkerFade();
        } else if (key === 'badgeScale') {
          UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(val.toFixed(2))));
          const lbl = sp.querySelector('[data-aw-val="bs"]');
          if (lbl) lbl.textContent = `${Math.round(UI.badgeScale * 100)}%`;
          applyBadgeScale();
        }
        savePrefs();
      };
      inp.onchange = () => {
        renderSettingsPop(true);
      };
    });

    sp.querySelectorAll('[data-aw-act]').forEach(el => {
      el.onclick = ev => {
        ev.stopPropagation();
        const act = el.getAttribute('data-aw-act');
        if (act === 'close-settings') {
          UI.settingsOpen = false;
          renderToolbar();
          renderSettingsPop(true);
        } else if (act.startsWith('marker-')) {
          UI.markerOpacity = Number(act.slice(7)) || 0;
          savePrefs();
          applyForecastMarkerFade();
          renderSettingsPop(true);
        } else if (act.startsWith('badge-')) {
          UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(act.slice(6)) || 1));
          savePrefs();
          applyBadgeScale();
          renderSettingsPop(true);
        } else if (act.startsWith('btheme-')) {
          const bt = act.slice(7);
          if (bt === 'serif' || bt === 'scroll' || bt === 'glass' || bt === 'clean') {
            UI.badgeTheme = bt;
            savePrefs();
            applyBadgeScale();
            renderSettingsPop(true);
          }
        } else if (act.startsWith('font-')) {
          UI.fontScale = Number(act.slice(5)) || 1;
          savePrefs();
          applyCardSizing();
          renderSettingsPop(true);
        } else if (act === 'fx-off' || act === 'fx-veil' || act === 'fx-dynamic') {
          UI.fxLevel = act.slice(3);
          UI.showVeil = UI.fxLevel !== 'off';
          savePrefs();
          renderVeilAndBadges();
          renderSettingsPop(true);
        } else if (act === 'toggle-veil') {
          UI.fxLevel = UI.fxLevel === 'off' ? 'dynamic' : 'off';
          UI.showVeil = UI.fxLevel !== 'off';
          savePrefs();
          renderVeilAndBadges();
          renderSettingsPop(true);
        } else if (act === 'toggle-icon') {
          UI.iconMode = UI.iconMode === 'svg' ? 'emoji' : 'svg';
          savePrefs();
          renderAll(true);
        } else if (act === 'eternal-auto' || act === 'eternal-on' || act === 'eternal-off') {
          const mode = act.slice(8);
          if (typeof opts.setEternalOverride === 'function') {
            Promise.resolve(opts.setEternalOverride(mode)).then(() => {
              renderAll(true);
            });
          }
        } else if (act === 'cycle-eternal') {
          const next = em === 'auto' ? 'on' : (em === 'on' ? 'off' : 'auto');
          if (typeof opts.setEternalOverride === 'function') {
            Promise.resolve(opts.setEternalOverride(next)).then(() => {
              renderAll(true);
            });
          }
        }
      };
    });
  }

  function stopFxLoop() {
    if (UI.rafId) {
      try {
        const Win = (UI.doc && UI.doc.defaultView) || host;
        if (Win && typeof Win.cancelAnimationFrame === 'function') Win.cancelAnimationFrame(UI.rafId);
        else clearTimeout(UI.rafId);
      } catch (e) { /* ignore */ }
      UI.rafId = null;
    }
  }

  function ensureFxParticles() {
    if (UI.fxParticles) return UI.fxParticles;
    const list = [];
    for (let i = 0; i < 12; i++) {
      list.push({
        u: (i * 0.6180339887) % 1,
        v: ((i * 0.381966 + 0.17) % 1),
        s: 0.55 + ((i * 7) % 5) * 0.18,
        ph: i * 1.37
      });
    }
    UI.fxParticles = list;
    return list;
  }

  function drawFxFrame(ts) {
    UI.rafId = null;
    const cvs = UI.fxCanvas;
    const snap = UI.snapshot;
    if (UI.destroyed || !UI.forecastMode || UI.fxLevel !== 'dynamic' || !cvs || !snap || !snap.regions) return;
    if (typeof cvs.getContext !== 'function') return;

    const Win = (UI.doc && UI.doc.defaultView) || host;
    const nowTs = ts || Date.now();
    // Cap FX canvas at ~30fps so map panning/zooming and startup stay snappy and light
    if (UI.fxLastTs && nowTs - UI.fxLastTs < 32) {
      if (Win && typeof Win.requestAnimationFrame === 'function') {
        UI.rafId = Win.requestAnimationFrame(drawFxFrame);
      }
      return;
    }
    UI.fxLastTs = nowTs;

    const ctx = cvs.getContext('2d');
    if (!ctx) return;

    const w = cvs.width || 0, h = cvs.height || 0;
    if (!w || !h) return;
    const sec = nowTs / 1000;
    ctx.clearRect(0, 0, w, h);

    const pts = ensureFxParticles();
    const radiusPx = Math.max(46, Math.min(150, 350 * (UI.k || 0.25)));

    // Normalized [0..1) global drifting starlight dust during Eternal Night (zero modulo jump on resize)
    if (snap.eternalNight) {
      ctx.save();
      for (let i = 0; i < 24; i++) {
        const pxNorm = ((i * 0.6180339 + sec * 0.006) % 1 + 1) % 1;
        const pyNorm = ((i * 0.381966 + 0.13) % 1);
        const sx = pxNorm * w;
        const sy = pyNorm * h + Math.sin(sec * 0.5 + i) * 4;
        const tw = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(sec * 1.9 + i * 1.7));
        ctx.fillStyle = `rgba(199, 210, 254, ${tw.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, (i % 3 === 0) ? 1.6 : 1.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const [rid, reg] of Object.entries(snap.regions)) {
      const [px, py] = toCanvasPx(reg.nx, reg.ny);
      const R = reg.hasDisaster ? radiusPx * 1.15 : radiusPx;
      if (px < -R || py < -R || px > w + R || py > h + R) continue;
      const iconKey = reg.special ? reg.special.icon : reg.base.icon;

      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, R * 0.92, 0, Math.PI * 2);
      ctx.clip();

      if (iconKey === 'sun') {
        const pulse = 0.5 + 0.5 * Math.sin(sec * 1.2 + reg.nx * 10);
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.08 + 0.05 * pulse).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, R * (0.34 + 0.06 * pulse), 0, Math.PI * 2);
        ctx.fill();
      } else if (iconKey === 'clear_night') {
        for (let i = 0; i < 5; i++) {
          const p = pts[i];
          const tw = 0.24 + 0.52 * (0.5 + 0.5 * Math.sin(sec * 2.2 + p.ph + reg.ny * 8));
          ctx.fillStyle = `rgba(224, 231, 255, ${tw.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(px + (p.u - 0.5) * R * 1.05, py + (p.v - 0.5) * R * 0.9, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (iconKey === 'cloudy' || iconKey === 'partly' || iconKey === 'fog' || iconKey === 'rain' || iconKey === 'thunder') {
        // Normalized 0..1 drifting cloud / mist phase -> scaling R during wheel zoom NEVER causes jumps!
        const darkCloud = iconKey === 'rain' || iconKey === 'thunder';
        const isFog = iconKey === 'fog';
        ctx.fillStyle = darkCloud ? 'rgba(51, 65, 85, 0.24)' : (isFog ? 'rgba(226, 232, 240, 0.26)' : 'rgba(255, 255, 255, 0.24)');
        for (let ci = 0; ci < 3; ci++) {
          const prog = (sec * (0.045 + ci * 0.015) + ci * 0.33 + reg.nx * 0.7) % 1;
          const dx = (prog - 0.5) * R * 1.9;
          const cy = py + (ci - 1) * R * 0.26;
          ctx.beginPath();
          ctx.ellipse(px + dx, cy, R * (isFog ? 0.42 : 0.32 + ci * 0.04), R * (isFog ? 0.10 : 0.14), 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (iconKey === 'rain' || iconKey === 'thunder') {
        const isThunder = iconKey === 'thunder';
        const emerald = isThunder && reg.special && /翠雷/.test(reg.special.name);
        ctx.strokeStyle = emerald ? 'rgba(110, 231, 183, 0.55)' : (isThunder ? 'rgba(196, 181, 253, 0.55)' : 'rgba(147, 197, 253, 0.52)');
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 8; i++) {
          const p = pts[i];
          const prog = (sec * (1.15 + p.s * 0.35) + p.v) % 1;
          const rx = px + (p.u - 0.5) * R * 1.3 - prog * R * 0.12;
          const ry = py - R * 0.65 + prog * R * 1.3;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 4, ry + 10);
          ctx.stroke();
        }
        if (isThunder && Math.sin(sec * 6.3 + reg.nx * 31) > 0.92) {
          ctx.fillStyle = emerald ? 'rgba(167, 243, 208, 0.20)' : 'rgba(233, 213, 255, 0.20)';
          ctx.fillRect(px - R, py - R, R * 2, R * 2);
        }
      } else if (iconKey === 'snow') {
        ctx.fillStyle = 'rgba(240, 249, 255, 0.78)';
        for (let i = 0; i < 9; i++) {
          const p = pts[i];
          const prog = (sec * (0.40 + p.s * 0.18) + p.v) % 1;
          const sx = px + (p.u - 0.5) * R * 1.3 + Math.sin(sec * 2.0 + p.ph) * 7;
          const sy = py - R * 0.65 + prog * R * 1.3;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.3 + (i % 2) * 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (iconKey === 'wind' || iconKey === 'sand_heat') {
        const isSand = iconKey === 'sand_heat';
        ctx.strokeStyle = isSand ? 'rgba(251, 191, 36, 0.50)' : 'rgba(153, 246, 228, 0.50)';
        ctx.lineWidth = 1.4;
        for (let wi = 0; wi < 3; wi++) {
          // Normalized 0..1 wind phase -> completely immune to zoom wheel jitter!
          const prog = (sec * (0.34 + wi * 0.06) + wi * 0.33 + reg.ny * 0.5) % 1;
          const shift = (prog - 0.5) * R * 1.7;
          const wy = py + (wi - 1) * R * 0.25;
          ctx.beginPath();
          ctx.moveTo(px + shift - R * 0.26, wy);
          ctx.quadraticCurveTo(px + shift, wy - R * 0.08 * Math.sin(sec * 2.4 + wi), px + shift + R * 0.28, wy);
          ctx.stroke();
        }
        if (isSand) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.45)';
          for (let i = 0; i < 6; i++) {
            const p = pts[i];
            const prog = (sec * (0.28 + p.s * 0.08) + p.u) % 1;
            const gx = px + (prog - 0.5) * R * 1.4;
            const gy = py + (p.v - 0.5) * R * 0.85;
            ctx.beginPath();
            ctx.arc(gx, gy, 1.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (iconKey === 'celestial' || iconKey === 'grace' || iconKey === 'sovereign' || iconKey === 'magic') {
        const c1 = iconKey === 'grace' ? 'rgba(253, 224, 71, ' : (iconKey === 'magic' ? 'rgba(45, 212, 191, ' : (iconKey === 'sovereign' ? 'rgba(251, 146, 60, ' : 'rgba(192, 132, 252, '));
        ctx.strokeStyle = c1 + '0.35)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(px - R * 0.62, py - R * 0.20 + Math.sin(sec * 1.3) * 5);
        ctx.quadraticCurveTo(px, py - R * 0.44 + Math.cos(sec * 1.1) * 7, px + R * 0.62, py - R * 0.16 + Math.sin(sec * 1.5 + 1) * 5);
        ctx.stroke();
        for (let i = 0; i < 5; i++) {
          const p = pts[i];
          const tw = 0.25 + 0.60 * (0.5 + 0.5 * Math.sin(sec * 2.6 + p.ph));
          ctx.fillStyle = c1 + tw.toFixed(2) + ')';
          ctx.beginPath();
          ctx.arc(px + (p.u - 0.5) * R * 1.1, py + (p.v - 0.5) * R * 0.9, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (iconKey === 'disaster') {
        const pulse = 0.5 + 0.5 * Math.sin(sec * 3.6);
        ctx.strokeStyle = `rgba(248, 113, 113, ${(0.28 + 0.36 * pulse).toFixed(2)})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(px, py, R * (0.44 + 0.32 * pulse), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (Win && typeof Win.requestAnimationFrame === 'function') {
      UI.rafId = Win.requestAnimationFrame(drawFxFrame);
    }
  }

  function startFxLoop() {
    if (UI.rafId || UI.destroyed || !UI.forecastMode || UI.fxLevel !== 'dynamic' || !UI.fxCanvas) return;
    if (typeof UI.fxCanvas.getContext !== 'function') return;
    const Win = (UI.doc && UI.doc.defaultView) || host;
    if (Win && typeof Win.requestAnimationFrame === 'function') {
      UI.rafId = Win.requestAnimationFrame(drawFxFrame);
    }
  }

  function rgbaWithAlpha(rgbaStr, newAlpha) {
    const m = /rgba?\(([^)]+)\)/.exec(String(rgbaStr || ''));
    if (!m) return `rgba(148, 163, 184, ${newAlpha})`;
    const parts = m[1].split(',').map(x => x.trim());
    return `rgba(${parts[0] || 148}, ${parts[1] || 163}, ${parts[2] || 184}, ${newAlpha})`;
  }

  function ensureVeilGradient(doc, defs, iconKey) {
    if (UI.gradMap[iconKey]) return UI.gradMap[iconKey];
    const baseCol = VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy;
    const gid = `__aw_rg_${iconKey}__`;
    const rg = doc.createElementNS('http://www.w3.org/2000/svg', 'radialGradient');
    rg.id = gid;
    rg.setAttribute('id', gid);
    const s1 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s1.setAttribute('offset', '0%');
    s1.setAttribute('stop-color', rgbaWithAlpha(baseCol, iconKey === 'disaster' ? 0.50 : 0.46));
    const s2 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s2.setAttribute('offset', '58%');
    s2.setAttribute('stop-color', rgbaWithAlpha(baseCol, iconKey === 'disaster' ? 0.26 : 0.22));
    const s3 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s3.setAttribute('offset', '100%');
    s3.setAttribute('stop-color', rgbaWithAlpha(baseCol, 0));
    rg.appendChild(s1);
    rg.appendChild(s2);
    rg.appendChild(s3);
    defs.appendChild(rg);
    UI.gradMap[iconKey] = `url(#${gid})`;
    return UI.gradMap[iconKey];
  }

  function renderVeilAndBadges() {
    const snap = UI.snapshot;
    if (!UI.svg || !UI.badgesHost) return;

    const show = UI.modMapView && UI.forecastMode && snap && snap.regions;
    const showSvg = show && UI.fxLevel !== 'off';
    const showFx = show && UI.fxLevel === 'dynamic';
    UI.svg.style.display = showSvg ? 'block' : 'none';
    if (UI.fxCanvas) UI.fxCanvas.style.display = showFx ? 'block' : 'none';
    UI.badgesHost.style.display = show ? 'block' : 'none';
    if (!show) {
      stopFxLoop();
      return;
    }

    const doc = UI.doc;
    // Build or update full-map Eternal Night wash + soft radial-gradient climate clouds
    if (!UI.eternalVeil && UI.svg) {
      const ev = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
      ev.id = '__aw_eternal_veil__';
      ev.setAttribute('x', '0');
      ev.setAttribute('y', '0');
      ev.setAttribute('width', '100%');
      ev.setAttribute('height', '100%');
      ev.setAttribute('fill', 'rgba(10, 14, 42, 0.40)');
      ev.setAttribute('pointer-events', 'none');
      ev.style.display = 'none';
      UI.svg.appendChild(ev);
      UI.eternalVeil = ev;
    }
    if (UI.eternalVeil) {
      UI.eternalVeil.style.display = snap.eternalNight ? 'block' : 'none';
    }

    let defs = UI.svg.querySelector ? UI.svg.querySelector('defs') : null;
    if (!defs) {
      defs = doc.createElementNS('http://www.w3.org/2000/svg', 'defs');
      UI.svg.appendChild(defs);
    }

    if (Object.keys(UI.veilMap).length === 0) {
      for (const rid of Object.keys(snap.regions)) {
        const c = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('pointer-events', 'none');
        UI.svg.appendChild(c);
        UI.veilMap[rid] = c;

        const ring = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        ring.setAttribute('pointer-events', 'none');
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke-dasharray', '4 5');
        ring.setAttribute('stroke-width', '1.2');
        UI.svg.appendChild(ring);
        UI.ringMap[rid] = ring;
      }
    }

    // Build badges if missing
    if (Object.keys(UI.badgeMap).length === 0) {
      for (const rid of Object.keys(snap.regions)) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'aw-region-badge';
        btn.dataset.regionId = rid;
        btn.onclick = ev => {
          ev.stopPropagation();
          const nextRid = UI.selectedRegionId === rid ? null : rid;
          if (nextRid) closeOtherPanels('detail');
          UI.selectedRegionId = nextRid;
          renderAll(true);
        };
        ['pointerdown', 'mousedown', 'touchstart'].forEach(t =>
          btn.addEventListener(t, ev => ev.stopPropagation(), { capture: true })
        );
        UI.badgesHost.appendChild(btn);
        UI.badgeMap[rid] = btn;
      }
    }

    renderBadgesContent(defs);
    positionOverlayElements();
    if (UI.fxLevel === 'dynamic') startFxLoop();
    else stopFxLoop();
  }

  function renderBadgesContent(defs) {
    const snap = UI.snapshot;
    if (!snap || !snap.regions) return;
    const hereId = snap.location ? snap.location.regionId : '';
    const svgDefs = defs || (UI.svg && UI.svg.querySelector ? UI.svg.querySelector('defs') : null);
    const poolPolicy = typeof opts.getPoolPolicy === 'function' ? (opts.getPoolPolicy() || {}) : {};
    const hideSeen = Boolean(poolPolicy.hideSeenOnMap);
    const codexData = hideSeen && typeof opts.getCodex === 'function' ? (opts.getCodex() || {}) : {};
    const unlockedMap = codexData.unlocked || {};

    for (const [rid, reg] of Object.entries(snap.regions)) {
      const el = UI.badgeMap[rid];
      const veil = UI.veilMap[rid];
      const ring = UI.ringMap[rid];
      const iconKey = reg.special ? reg.special.icon : reg.base.icon;

      if (veil) {
        const fill = svgDefs ? ensureVeilGradient(UI.doc, svgDefs, iconKey) : (VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy);
        veil.setAttribute('fill', fill);
        veil.setAttribute('opacity', reg.hasDisaster ? '1' : '0.92');
      }
      if (ring) {
        const showRing = reg.hasDisaster || iconKey === 'rain' || iconKey === 'thunder' || iconKey === 'snow' || iconKey === 'wind' || iconKey === 'sand_heat' || Boolean(reg.special);
        ring.style.display = showRing ? 'block' : 'none';
        if (showRing) {
          const strokeCol = reg.hasDisaster ? 'rgba(239, 68, 68, 0.55)' : rgbaWithAlpha(VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy, 0.36);
          ring.setAttribute('stroke', strokeCol);
        }
      }

      if (el) {
        el.className = 'aw-region-badge' +
          (UI.selectedRegionId === rid ? ' aw-region-badge--selected' : '') +
          (hereId === rid ? ' aw-region-badge--here' : '') +
          (reg.hasDisaster ? ' aw-region-badge--disaster' : '');
        const hideSpec = Boolean(reg.special && (reg.special.isGlobalBanner || (hideSeen && reg.special.kind !== 'disaster' && unlockedMap[reg.special.name])));
        const specTxt = (reg.special && !hideSpec) ? `<span class="aw-badge-spec">· ${esc(reg.special.name)}</span>` : '';
        const hereDot = hereId === rid ? '<span class="aw-here-beacon" title="当前所在大区"><span class="aw-here-pulse"></span><span class="aw-here-dot"></span></span>' : '';
        const nextHtml = `${renderWeatherIcon(iconKey, UI.iconMode, 15)}<span class="aw-badge-text"><span class="aw-badge-name">${esc(reg.shortName)}${hereDot}</span><span class="aw-badge-weather">${esc(reg.base.label)} ${specTxt}</span></span>`;
        if (el._awLastHtml !== nextHtml) {
          el._awLastHtml = nextHtml;
          el.innerHTML = nextHtml;
        }
      }
    }
  }

  function positionOverlayElements() {
    const snap = UI.snapshot;
    if (!UI.forecastMode || !snap || !snap.regions) return;
    const radiusPx = Math.max(46, Math.min(150, 350 * (UI.k || 0.25)));

    for (const [rid, reg] of Object.entries(snap.regions)) {
      const [px, py] = toCanvasPx(reg.nx, reg.ny);
      const r = reg.hasDisaster ? radiusPx * 1.15 : radiusPx;
      const veil = UI.veilMap[rid];
      if (veil) {
        veil.setAttribute('cx', px.toFixed(1));
        veil.setAttribute('cy', py.toFixed(1));
        veil.setAttribute('r', r.toFixed(1));
      }
      const ring = UI.ringMap[rid];
      if (ring) {
        ring.setAttribute('cx', px.toFixed(1));
        ring.setAttribute('cy', py.toFixed(1));
        ring.setAttribute('r', (r * 0.72).toFixed(1));
      }
      const badge = UI.badgeMap[rid];
      if (badge) {
        badge.style.left = px.toFixed(1) + 'px';
        badge.style.top = py.toFixed(1) + 'px';
      }
    }
  }

  function renderAstroBar() {
    const ab = UI.astroBar;
    const snap = UI.snapshot;
    if (!ab) return;
    if ((!editingTarget('astro') && (!UI.modMapView || !UI.forecastMode)) || !snap || !snap.time || !snap.celestial) {
      ab.style.display = 'none';
      return;
    }
    ab.style.display = 'flex';
    const t = snap.time;
    const cel = snap.celestial;
    const globalList = Array.isArray(snap.globalPhenomena) ? snap.globalPhenomena : [];
    const asc = snap.ascension;
    const showSovereign = Boolean(asc && asc.active);

    let html = '';
    if (snap.eternalNight || globalList.length || showSovereign) {
      html += '<div class="aw-global-stack" data-aw-global-stack="1">';
      if (showSovereign) {
        const sovTier = asc.tierLabel || '第六层级';
        const sovTitle = shortSovText(asc.divineTitle, 12);
        const sovLine = `尊位 · ${sovTier}${sovTitle ? ` · ${sovTitle}` : ''}`;
        html += `<button type="button" class="aw-global-banner aw-global-banner--sovereign" data-aw-sovereign-pill="1" title="尊位共鸣生效中（点击查看图鉴尊位层级）"><span>${esc(sovLine)}</span></button>`;
      }
      if (snap.eternalNight) {
        html += `<span class="aw-global-banner aw-global-banner--warn" title="全大陆进入永夜状态；可在右上状态条点击切换">阿斯塔利亚的永夜笼罩中</span>`;
      }
      globalList.forEach(gp => {
        const cls = gp.kind === 'disaster' ? 'aw-global-banner aw-global-banner--warn' : 'aw-global-banner aw-global-banner--mana';
        html += `<button type="button" class="${cls}" data-aw-global-jump="${esc(gp.name)}" title="${esc(gp.summary || gp.name)}（全大陆共见天象 · 点击查看图鉴）">${renderWeatherIcon(gp.icon || 'celestial', UI.iconMode, 13)}<span>${esc(gp.tagLabel || gp.name)} · 全域生效</span></button>`;
      });
      html += '</div>';
    }

    html += '<div class="aw-astro-card">';
    html += `<div class="aw-astro-head ${UI.astroCollapsed ? 'aw-astro-head--collapsed' : ''}" data-aw-astro-toggle="1">`;
    html += `<span class="aw-astro-title">${esc(t.era)}纪元${t.year}年 ${t.month}月${t.day}日 (${esc(t.season)}·${esc(t.monthName)}) · ${esc(t.weekday)} [${esc(t.periodLabel)}]</span>`;
    if (t.festival) html += `<span class="aw-tag-pill">${esc(t.festival)}</span>`;
    (snap.disasters || []).forEach(d => {
      html += `<span class="aw-tag-pill aw-tag-pill--warn">⚠ ${esc(d.name)}·${esc(d.stage)}</span>`;
    });
    html += `<span style="margin-left:auto;font-size:10px;opacity:0.75">${UI.astroCollapsed ? '展开 ▴' : '收起 ▾'}</span></div>`;

    if (!UI.astroCollapsed) {
      html += '<div class="aw-astro-body">';
      const rm = cel.redMoon || {};
      const sm = cel.silverMoon || {};
      const bm = cel.blueMoon || {};
      html += '<div class="aw-moons-row">';
      html += `<span class="aw-moon-chip">${renderMoonDot(rm.illum || 0, '#f97316')} 赤月:${esc(rm.label || '-')}</span>`;
      html += `<span class="aw-moon-chip">${renderMoonDot(sm.illum || 0, '#e2e8f0')} 银月:${esc(sm.label || '-')}</span>`;
      html += `<span class="aw-moon-chip">${renderMoonDot(bm.illum || 0, '#34d399')} 青月:${esc(bm.label || '-')}</span>`;
      html += '</div>';

      html += '<div class="aw-astro-meta">';
      html += `<span>星环: ${esc(cel.ringState)}</span>`;
      html += `<span>双星: ${esc(cel.doubleStar)}</span>`;
      html += `<span>天帷彗星: ${esc(cel.cometStatus)}</span>`;
      if (cel.skyClockWindow) html += `<span style="color:#0284c7;font-weight:700">星钟归中时刻</span>`;
      html += '</div>';

      if (snap.upcomingCelestial && snap.upcomingCelestial.length) {
        html += '<div class="aw-astro-upcoming">';
        snap.upcomingCelestial.forEach(item => {
          html += `<span class="aw-tag-pill">${esc(item.label)}(${esc(item.date)}): ${esc(item.tags.join('·'))}</span>`;
        });
        html += '</div>';
      }
      html += '</div>';
    }
    html += '</div>';

    ab.innerHTML = html;
    const sovPill = ab.querySelector('[data-aw-sovereign-pill]');
    if (sovPill) {
      sovPill.onclick = ev => {
        ev.stopPropagation();
        UI.codexFilterTier = 'sovereign';
        UI.codexDomain = 'weather';
        closeOtherPanels('codex');
        UI.codexOpen = true;
        renderAll(true);
      };
    }
    ab.querySelectorAll('[data-aw-global-jump]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('codex');
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-global-jump') || '';
        UI.codexOpen = true;
        renderAll(true);
      };
    });
    const head = ab.querySelector('[data-aw-astro-toggle]');
    if (head) {
      head.onclick = ev => {
        ev.stopPropagation();
        UI.astroCollapsed = !UI.astroCollapsed;
        savePrefs();
        renderAstroBar();
      };
    }
  }

  function clampWindowScale(scale) {
    return Math.max(0.7, Math.min(1.45, scale));
  }

  function cornerGripHtml(key) {
    return `<div class="aw-resize-grip" data-aw-resize="${key}" title="向左下拖动放大 · 双击恢复原始大小">↙</div>`;
  }

  function bindWindowScaleGrip(box, key) {
    const grip = box.querySelector('[data-aw-resize]');
    const doc = UI.doc;
    if (!grip || !doc) return;

    const setScale = scale => {
      UI.windowScales[key] = clampWindowScale(scale);
      applyCardSizing();
    };
    grip.ondblclick = ev => {
      ev.stopPropagation();
      if (UI.dragCleanup) UI.dragCleanup();
      setScale(1);
      savePrefs();
    };
    grip.onpointerdown = ev => {
      if (ev.isPrimary === false || (ev.button != null && ev.button !== 0)) return;
      ev.stopPropagation();
      if (ev.preventDefault) ev.preventDefault();
      if (UI.dragCleanup) UI.dragCleanup();

      const { clientX: x, clientY: y, pointerId } = ev;
      const startScale = UI.windowScales[key];
      const onMove = mv => {
        if (mv.pointerId !== pointerId) return;
        mv.stopPropagation();
        setScale(startScale + ((x - mv.clientX) + (mv.clientY - y)) / 440);
      };
      const onEnd = end => {
        if (end.pointerId === pointerId) cleanup();
      };
      const cleanup = () => {
        doc.removeEventListener('pointermove', onMove, true);
        doc.removeEventListener('pointerup', onEnd, true);
        doc.removeEventListener('pointercancel', onEnd, true);
        box.classList.remove('aw-card--resizing');
        UI.dragCleanup = null;
        savePrefs();
      };
      UI.dragCleanup = cleanup;
      box.classList.add('aw-card--resizing');
      try {
        if (pointerId != null && grip.setPointerCapture) grip.setPointerCapture(pointerId);
      } catch (e) { /* Track on the document even without capture. */ }
      doc.addEventListener('pointermove', onMove, true);
      doc.addEventListener('pointerup', onEnd, true);
      doc.addEventListener('pointercancel', onEnd, true);
    };
  }

  function bindCornerResizeGrip(boxEl, cfg) {
    const grip = boxEl && boxEl.querySelector ? boxEl.querySelector('[data-aw-resize]') : null;
    const doc = UI.doc;
    if (!grip || !doc || !cfg) return;
    const Win = doc.defaultView || host;

    const getPt = ev => {
      if (ev.touches && ev.touches[0]) return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
      if (ev.changedTouches && ev.changedTouches[0]) return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
      return { x: ev.clientX || 0, y: ev.clientY || 0 };
    };

    const startDrag = ev => {
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.preventDefault) ev.preventDefault();
      if (UI.dragCleanup) UI.dragCleanup();

      const p0 = getPt(ev);
      const startW = cfg.getW();
      const startPct = cfg.getH();
      const hostH = (UI.canvas && (UI.canvas.clientHeight || UI.canvas.offsetHeight)) || 600;
      if (boxEl.classList && typeof boxEl.classList.add === 'function') boxEl.classList.add('aw-card--resizing');
      try {
        if (ev.pointerId != null && typeof grip.setPointerCapture === 'function') {
          grip.setPointerCapture(ev.pointerId);
        }
      } catch (e) { /* ignore */ }

      const onMove = mv => {
        if (mv.stopPropagation) mv.stopPropagation();
        if (mv.preventDefault) mv.preventDefault();
        const p1 = getPt(mv);
        cfg.setW(Math.max(cfg.minW, Math.min(cfg.maxW, Math.round(startW + (p0.x - p1.x)))));
        if (cfg.unit === 'px') {
          cfg.setH(Math.max(cfg.minH, Math.min(cfg.maxH, Math.round(startPct + (p1.y - p0.y)))));
        } else {
          const deltaPct = ((p1.y - p0.y) / Math.max(240, hostH)) * 100;
          cfg.setH(Math.max(cfg.minH, Math.min(cfg.maxH, Math.round(startPct + deltaPct))));
        }
        applyCardSizing();
      };

      const targets = [doc];
      if (Win && Win !== doc && typeof Win.addEventListener === 'function') targets.push(Win);

      const cleanup = () => {
        targets.forEach(tgt => {
          if (!tgt || typeof tgt.removeEventListener !== 'function') return;
          tgt.removeEventListener('pointermove', onMove, true);
          tgt.removeEventListener('mousemove', onMove, true);
          tgt.removeEventListener('touchmove', onMove, true);
          tgt.removeEventListener('pointerup', cleanup, true);
          tgt.removeEventListener('mouseup', cleanup, true);
          tgt.removeEventListener('touchend', cleanup, true);
          tgt.removeEventListener('touchcancel', cleanup, true);
        });
        if (boxEl.classList && typeof boxEl.classList.remove === 'function') boxEl.classList.remove('aw-card--resizing');
        UI.dragCleanup = null;
        savePrefs();
      };

      UI.dragCleanup = cleanup;
      targets.forEach(tgt => {
        if (!tgt || typeof tgt.addEventListener !== 'function') return;
        tgt.addEventListener('pointermove', onMove, true);
        tgt.addEventListener('mousemove', onMove, true);
        tgt.addEventListener('touchmove', onMove, { capture: true, passive: false });
        tgt.addEventListener('pointerup', cleanup, true);
        tgt.addEventListener('mouseup', cleanup, true);
        tgt.addEventListener('touchend', cleanup, true);
        tgt.addEventListener('touchcancel', cleanup, true);
      });
    };

    grip.onpointerdown = startDrag;
    grip.onmousedown = startDrag;
    grip.ontouchstart = startDrag;
  }

  const TIER_NAMES = {
    region: '大区奇观',
    celestial: '星穹',
    micro: '微观瞬间',
    mana: '魔力',
    grace: '神恩',
    sovereign: '尊位余波',
    disaster: '灾厄'
  };

  function formatArrow(delta) {
    if (delta >= 4) return ' ↗';
    if (delta <= -4) return ' ↘';
    return '';
  }

  function renderDetailCard(forceRebuild) {
    const dc = UI.detailCard;
    const snap = UI.snapshot;
    if (!dc) return;
    const preview = editingTarget('detail');
    const rid = preview && snap?.regions ? (snap.location?.regionId || Object.keys(snap.regions)[0]) : UI.selectedRegionId;
    if ((!preview && (!UI.modMapView || !UI.forecastMode)) || !rid || !snap || !snap.regions || !snap.regions[rid]) {
      dc.style.display = 'none';
      return;
    }

    applyCardSizing();
    const reg = snap.regions[rid];
    const isHere = snap.location && snap.location.regionId === rid;
    const meta = REGION_BY_ID[rid];
    const ax = reg.axes || {};
    const curBias = (typeof opts.getMageBias === 'function' ? opts.getMageBias() : null) || { temp: 0, moist: 0, magic: 0 };
    const pinsAll = (typeof opts.getChasePins === 'function' ? opts.getChasePins() : null) || { items: [] };
    const pinsHere = (pinsAll.items || []).filter(it => it.regionId === rid || it.regionId === '__all__');
    const pinSig = pinsHere.map(p => `${p.name}@${p.activeFromMsgId}`).join(',');
    const globalListCard = Array.isArray(snap.globalPhenomena) ? snap.globalPhenomena : [];
    const globalSig = globalListCard.map(g => g.name).join(',');
    const syncRaw = reg.narrativeSync ? reg.narrativeSync.rawText : '';

    const curSubId = UI.detailSubRegionMap[rid] || (isHere
      ? ((snap.currentSubRegion && snap.currentSubRegion.id) || (snap.location && snap.location.subRegionId) || reg.activeSubRegionId || '')
      : (reg.activeSubRegionId || ''));
    const cardSubs = (Array.isArray(reg.subRegions) && reg.subRegions.length)
      ? reg.subRegions
      : (typeof opts.getRegionSubRegions === 'function' ? (opts.getRegionSubRegions(rid, snap) || []) : []);
    const activeSubRow = cardSubs.find(s => s && s.id === curSubId) || cardSubs[0] || null;
    const isSanctuaryHere = Boolean(isHere && snap.location && snap.location.sanctuary);
    const displaySubId = activeSubRow ? activeSubRow.id : curSubId;

    const effT = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveTemp != null) ? activeSubRow.axes.effectiveTemp : (ax.effectiveTemp != null ? ax.effectiveTemp : 50);
    const effW = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveMoist != null) ? activeSubRow.axes.effectiveMoist : (ax.effectiveMoist != null ? ax.effectiveMoist : 50);
    const effM = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveMagic != null) ? activeSubRow.axes.effectiveMagic : (ax.effectiveMagic != null ? ax.effectiveMagic : 50);
    const dispBase = (activeSubRow && activeSubRow.base) || reg.base;
    const dispTempLabel = (activeSubRow && activeSubRow.tempLabel) || reg.tempLabel;
    const dispMoistLabel = (activeSubRow && activeSubRow.moistLabel) || resolveDisplayMoistLabel(dispBase, activeSubRow ? activeSubRow.axes : ax);
    const dispMagicLabel = (activeSubRow && activeSubRow.magicLabel) || reg.magicLabel || '平稳';
    const dispSpecial = isSanctuaryHere ? null : ((activeSubRow && activeSubRow.special !== undefined) ? activeSubRow.special : reg.special);

    let viewTodayPeriods = reg.todayPeriods || [];
    let viewForecast = reg.forecast || [];
    const parsedTime = (snap && snap.time && snap.time.totalDays != null) ? snap.time : null;
    if (activeSubRow && activeSubRow.id && activeSubRow.id !== reg.activeSubRegionId && meta && Array.isArray(meta.subRegions) && parsedTime) {
      const subMetaObj = meta.subRegions.find(s => s.id === activeSubRow.id);
      if (subMetaObj) {
        const subDelta = subMetaObj.axisDelta || {};
        const subBias = {
          temp: (isHere ? curBias.temp : 0) + (Number(subDelta.temp) || 0),
          moist: (isHere ? curBias.moist : 0) + (Number(subDelta.moist) || 0),
          magic: (isHere ? curBias.magic : 0) + (Number(subDelta.magic) || 0)
        };
        const subSched = buildRegionSchedule({
          seedScope: `${snap.seed || 'astaria-default'}|${subMetaObj.id}`,
          region: meta,
          parsed: parsedTime,
          eternalNight: Boolean(snap.eternalNight),
          axisBias: subBias,
          regSync: null,
          curBase: dispBase,
          curCel: snap.celestial || {},
          subWhiteNight: Boolean(meta.whiteNightRegion || meta.id === 'nosgard')
        });
        viewTodayPeriods = subSched.todayPeriods;
        viewForecast = subSched.forecast;
      }
    }

    const cardKey = `${UI.msgId}|${rid}|${displaySubId}|${isSanctuaryHere}|${UI.iconMode}|${dispBase.label}|${dispSpecial && dispSpecial.name}|${isHere && snap.localSurprise && snap.localSurprise.name}|${snap.eternalNight}|${globalSig}|${effT}|${effW}|${effM}|${UI.showMageTuner}|${UI.candsCollapsed}|${syncRaw}|${pinSig}|${curBias.temp},${curBias.moist},${curBias.magic}`;
    const wasVisible = dc.style.display === 'block';
    dc.style.display = 'block';
    if (!forceRebuild && wasVisible && dc._awKey === cardKey) return;
    dc._awKey = cardKey;

    let html = '<div class="aw-card-head">';
    const headIcon = isSanctuaryHere ? 'grace' : (dispSpecial ? dispSpecial.icon : dispBase.icon);
    const subTagName = activeSubRow ? activeSubRow.name : ((isHere && snap.currentSubRegion) ? snap.currentSubRegion.name : '');
    html += `<div class="aw-card-title">${renderWeatherIcon(headIcon, UI.iconMode, 18)}<span>${esc(reg.name)}</span>${isHere ? '<span class="aw-tag-pill">当前所在</span>' : ''}${subTagName ? `<span class="aw-tag-pill">${esc(subTagName)}</span>` : ''}${isHere && snap.ascension && snap.ascension.active ? `<span class="aw-tag-pill" title="尊位冠冕共鸣">${esc(snap.ascension.tierLabel)}</span>` : ''}${reg.narrativeSync ? `<span class="aw-tag-pill" title="已自动从正文${esc(reg.narrativeSync.source)}同步最新气象">${esc(reg.narrativeSync.source)}同步</span>` : ''}</div>`;
    html += `<span style="display:inline-flex;align-items:center;gap:4px"><button type="button" class="aw-chip" data-aw-open-subreg="${esc(rid)}" title="查看全大陆15大区竖版子区天气预报">子区实况</button><button type="button" class="aw-close-btn" data-aw-close="1">✕</button></span>`;
    html += '</div>';

    if (isSanctuaryHere) {
      html += `<div class="aw-note-muted">实况：<b>结界内：恒温常润（庇护生效中）</b></div>`;
      html += `<div class="aw-special-box" style="margin-top:6px"><b>结界庇护 · ${esc(snap.location.sanctuary.name)}</b><br>${esc(snap.location.sanctuary.desc)}</div>`;
      html += `<div class="aw-card-sec"><div class="aw-sanctuary-out-note">城外天候（已被结界隔绝）：${esc(dispBase.label)} ｜ 体感：${esc(dispTempLabel)} ｜ 湿风：${esc(dispMoistLabel)}${reg.special ? ` ｜ 城外异象：${esc(reg.special.name)}（${esc(reg.special.stage || reg.special.summary || '隔离中')}）` : ''}</div></div>`;
    } else {
      const overridePill = dispBase && dispBase.overriddenFrom
        ? ` <span class="aw-tag-pill" title="受突发强天象/灾厄影响已实时覆写天色">突发覆写 · 原预报：${esc(dispBase.overriddenFrom)}</span>`
        : '';
      html += `<div class="aw-note-muted">实况：<b>${esc(dispBase.label)}</b>${overridePill} ｜ 体感：${esc(dispTempLabel)} ｜ 湿风：${esc(dispMoistLabel)}${reg.droughtWarn ? ' ｜ <span style="color:#b45309;font-weight:700">旱情积累警戒</span>' : ''}</div>`;
    }

    // Three-axis meteorological state bars (寒暑 / 水汽 / 魔力浓度) — Unified low-saturation Morandi palette
    html += '<div class="aw-card-sec"><div class="aw-sec-label" style="display:flex;align-items:center;justify-content:space-between"><span>天地三维实况</span>';
    if (isHere) {
      html += `<button type="button" class="aw-chip ${UI.showMageTuner || snap.isWeatherMage || snap.hasMageBias ? 'aw-chip--on' : ''}" data-aw-card-act="toggle-mage" title="天象术师/外力三维调律">${snap.hasMageBias ? '✦ 术法扰动中' : '✦ 术法调律'}</button>`;
    }
    html += '</div><div class="aw-axes-box">';
    html += `<div class="aw-axis-row"><span>寒暑</span><div class="aw-axis-track"><div class="aw-axis-fill aw-axis-fill--temp" style="width:${effT}%"></div></div><span class="aw-note-muted">${effT}·${esc(dispTempLabel)}${formatArrow(ax.dTemp || 0)}</span></div>`;
    html += `<div class="aw-axis-row"><span>水汽</span><div class="aw-axis-track"><div class="aw-axis-fill aw-axis-fill--moist" style="width:${effW}%"></div></div><span class="aw-note-muted">${effW}·${esc(dispMoistLabel)}${formatArrow(ax.dMoist || 0)}</span></div>`;
    html += `<div class="aw-axis-row"><span>魔力</span><div class="aw-axis-track"><div class="aw-axis-fill aw-axis-fill--magic" style="width:${effM}%"></div></div><span class="aw-note-muted">${effM}·${esc(dispMagicLabel)}${formatArrow(ax.dMagic || 0)}</span></div>`;
    html += '</div>';

    if (isHere && (snap.isWeatherMage || UI.showMageTuner)) {
      const fmtB = v => (v > 0 ? `+${v}` : `${v}`);
      html += `<div class="aw-mage-row">
        <span class="aw-mage-grp">寒暑 ${fmtB(curBias.temp)} <button type="button" class="aw-mini-step" data-aw-mage="temp:-10">-</button><button type="button" class="aw-mini-step" data-aw-mage="temp:+10">+</button></span>
        <span class="aw-mage-grp">水汽 ${fmtB(curBias.moist)} <button type="button" class="aw-mini-step" data-aw-mage="moist:-10">-</button><button type="button" class="aw-mini-step" data-aw-mage="moist:+10">+</button></span>
        <span class="aw-mage-grp">魔力 ${fmtB(curBias.magic)} <button type="button" class="aw-mini-step" data-aw-mage="magic:-10">-</button><button type="button" class="aw-mini-step" data-aw-mage="magic:+10">+</button></span>
        <button type="button" class="aw-mini-step" data-aw-mage="reset:0">复原</button>
      </div>`;
    }
    html += '</div>';

    if (!isSanctuaryHere && dispSpecial) {
      html += `<div class="aw-card-sec"><div class="aw-special-box ${reg.hasDisaster || dispSpecial.kind === 'disaster' ? 'aw-special-box--disaster' : ''}"><b>${reg.hasDisaster || dispSpecial.kind === 'disaster' ? '⚠ 灾厄警报' : '✦ 正在显现'}：${esc(dispSpecial.name)}</b><br>${esc(dispSpecial.summary)}</div></div>`;
    }

    if (globalListCard.length) {
      html += `<div class="aw-card-sec"><div class="aw-special-box"><b>全大陆共鸣天象</b>：${globalListCard.map(g => `<button type="button" class="aw-chip" style="margin:2px 4px 0 0" data-aw-codex-jump="${esc(g.name)}">${esc(g.name)}</button>`).join('')}</div></div>`;
    }

    if (!isSanctuaryHere && isHere && snap.localSurprise && (!dispSpecial || dispSpecial.name !== snap.localSurprise.name)) {
      html += `<div class="aw-card-sec"><div class="aw-special-box"><b>✧ 局部偶遇天象：${esc(snap.localSurprise.name)}</b><br>${esc(snap.localSurprise.summary)}</div></div>`;
    }

    if (cardSubs.length > 0) {
      html += `<div class="aw-card-sec"><div class="aw-sec-label">辖境各子区实况（点选切换下方预报视角）</div><div class="aw-card-subs-grid">`;
      cardSubs.forEach((sr, idx) => {
        const isSel = sr.id === displaySubId;
        const srSp = sr.special && !sr.special.isGlobalBanner ? ` · ${sr.special.name}` : '';
        const srOvr = sr.base && sr.base.overriddenFrom ? ' [覆写]' : '';
        const srBadge = sr.isHere ? '<span class="aw-tag-pill">当前</span>' : (idx === 0 ? '<span class="aw-tag-pill">首府</span>' : '');
        const srIcon = (sr.special && !sr.special.isGlobalBanner && sr.special.icon) || (sr.base ? sr.base.icon : 'partly');
        html += `<button type="button" class="aw-card-sub-chip ${isSel ? 'aw-card-sub-chip--active' : ''}" data-aw-card-sub="${esc(sr.id)}">
          <span style="display:inline-flex;align-items:center;gap:5px;min-width:0">${renderWeatherIcon(srIcon, UI.iconMode, 13)}<span>${esc(sr.name)}</span>${srBadge}</span>
          <span style="flex-shrink:0;font-weight:700">${esc(sr.base ? sr.base.label : '')}${esc(srSp)}${esc(srOvr)}</span>
        </button>`;
      });
      html += '</div></div>';
    }

    // Live candidate trigger probabilities from active Worldbook entries (click opens Codex where weight controls live)
    const cands = Array.isArray(reg.candidates) ? reg.candidates : [];
    const pinMapHere = {};
    pinsHere.forEach(p => { pinMapHere[p.name] = p; });
    if (cands.length > 0 || pinsHere.length > 0) {
      const topC = cands[0];
      const topHint = topC ? ` · 最高 ${esc(topC.name)} ${topC.probPct}%` : '';
      const chaseHint = pinsHere.length ? ` · ✦追寻${pinsHere.length}项` : '';
      html += `<div class="aw-card-sec">
        <button type="button" class="aw-cands-toggle" data-aw-card-act="toggle-cands" title="点击展开或收起当前气候条件下可能显现的天象概率">
          <span>此刻可遇天象概率 (${cands.length})${esc(chaseHint)}${UI.candsCollapsed ? esc(topHint) : ''}</span>
          <span>${UI.candsCollapsed ? '展开 ▸' : '收起 ▾'}</span>
        </button>`;
      if (pinsHere.length > 0) {
        const curNum = UI.msgId != null && isFinite(Number(UI.msgId)) ? Number(UI.msgId) : 0;
        html += '<div class="aw-chase-bar"><span>✦ 寻象加权：</span>';
        pinsHere.forEach(p => {
          const isAct = curNum >= (Number(p.activeFromMsgId) || 0);
          html += `<button type="button" class="aw-chip aw-chip--on" data-aw-unpin="${esc(p.name)}" data-aw-unpin-reg="${esc(p.regionId)}" title="点击取消对「${esc(p.name)}」的寻象追寻">${esc(p.name)}·${isAct ? '加权中' : '下轮生效'} ✕</button>`;
        });
        html += '</div>';
      }
      if (!UI.candsCollapsed && cands.length > 0) {
        html += '<div class="aw-note-muted" style="margin-top:3px;font-size:10px">点击条目直达图鉴｜权重与暂退请前往「图鉴」统一调节</div>';
        html += '<div class="aw-cand-wrap">';
        cands.slice(0, 24).forEach(c => {
          const pin = pinMapHere[c.name];
          const isPinned = Boolean(pin);
          const isChasedNow = Boolean(c.isChased || isPinned);
          const cls = (c.tier === 'disaster' ? 'aw-cand-pill aw-cand-pill--disaster' : (c.isHighProb ? 'aw-cand-pill aw-cand-pill--high' : 'aw-cand-pill')) +
            (isChasedNow ? ' aw-cand-pill--chased' : '');
          const mark = c.tier === 'disaster' ? '⚠' : (c.isHighProb ? '◎' : '◌');
          const tip = `${c.summary || c.name}（点击在图鉴查看详情与权重开关）`;
          html += `<button type="button" class="${cls}" data-aw-codex-jump="${esc(c.name)}" title="${esc(tip)}">${mark} ${esc(c.name)} ${c.probPct}%${isChasedNow ? ' ✦' : ''}</button>`;
        });
        html += '</div>';
      }
      html += '</div>';
    }

    html += '<div class="aw-card-sec"><div class="aw-sec-label">今日四时段推演</div><div class="aw-periods-grid">';
    viewTodayPeriods.forEach(p => {
      html += `<div class="aw-period-cell ${p.isCurrent ? 'aw-period-cell--now' : ''}"><span>${esc(p.periodLabel)}</span>${renderWeatherIcon(p.icon, UI.iconMode, 14)}<span>${esc(p.label)}</span></div>`;
    });
    html += '</div></div>';

    html += '<div class="aw-card-sec"><div class="aw-sec-label">未来三日气象与星穹趋势</div>';
    viewForecast.forEach(f => {
      html += `<div class="aw-forecast-row"><span class="aw-note-muted">${esc(f.dateLabel)}</span><span>${renderWeatherIcon(f.icon, UI.iconMode, 12)} <b>${esc(f.dayLabel)}</b>${f.celestialHint ? ` <span class="aw-tag-pill">${esc(f.celestialHint)}</span>` : ''}</span></div>`;
    });
    html += '</div>';

    if (meta && meta.notes) {
      html += `<div class="aw-card-sec aw-note-muted">区域气候志：${esc(meta.notes)}</div>`;
    }
    html += '<div class="aw-resize-grip" data-aw-resize="1" title="按住斜拉调整天象详情窗口宽高">↙</div>';

    dc.innerHTML = html;
    bindCornerResizeGrip(dc, {
      getW: () => UI.cardWidth,
      setW: v => { UI.cardWidth = v; },
      getH: () => UI.cardMaxHeightPct,
      setH: v => { UI.cardMaxHeightPct = v; },
      minW: 240, maxW: 540, minH: 40, maxH: 92
    });
    const closeBtn = dc.querySelector('[data-aw-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.selectedRegionId = null;
        renderBadgesContent();
        renderDetailCard();
      };
    }
    const subRegCardBtn = dc.querySelector('[data-aw-open-subreg]');
    if (subRegCardBtn) {
      subRegCardBtn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegRegionId = subRegCardBtn.getAttribute('data-aw-open-subreg') || rid;
        closeOtherPanels('subreg');
        UI.subRegOpen = true;
        renderAll(true);
      };
    }
    const mageToggle = dc.querySelector('[data-aw-card-act="toggle-mage"]');
    if (mageToggle) {
      mageToggle.onclick = ev => {
        ev.stopPropagation();
        UI.showMageTuner = !UI.showMageTuner;
        renderDetailCard(true);
      };
    }
    const candsToggle = dc.querySelector('[data-aw-card-act="toggle-cands"]');
    if (candsToggle) {
      candsToggle.onclick = ev => {
        ev.stopPropagation();
        UI.candsCollapsed = !UI.candsCollapsed;
        savePrefs();
        renderDetailCard(true);
      };
    }
    dc.querySelectorAll('[data-aw-mage]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const [k, deltaStr] = btn.getAttribute('data-aw-mage').split(':');
        if (typeof opts.setMageBias !== 'function') return;
        const next = k === 'reset'
          ? { temp: 0, moist: 0, magic: 0 }
          : Object.assign({}, curBias, { [k]: (curBias[k] || 0) + Number(deltaStr || 0) });
        Promise.resolve(opts.setMageBias(next)).then(() => {
          renderAll(true);
        });
      };
    });
    dc.querySelectorAll('[data-aw-unpin]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const cname = btn.getAttribute('data-aw-unpin') || '';
        const pinReg = btn.getAttribute('data-aw-unpin-reg') || rid;
        if (cname && typeof opts.toggleChasePin === 'function') {
          Promise.resolve(opts.toggleChasePin(cname, pinReg)).then(() => {
            renderDetailCard(true);
          });
        }
      };
    });
    dc.querySelectorAll('[data-aw-card-sub]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.detailSubRegionMap[rid] = btn.getAttribute('data-aw-card-sub') || '';
        renderDetailCard(true);
      };
    });
    dc.querySelectorAll('[data-aw-codex-jump]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('codex');
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-codex-jump') || '';
        UI.codexOpen = true;
        renderAll(true);
      };
    });
  }

  const CODEX_THEMES = [
    ['journal', '手札'],
    ['parchment', '卷轴'],
    ['archive', '星穹'],
    ['minimal', '纯文']
  ];

  const TIER_SHORT = {
    region: '大区',
    celestial: '星穹',
    micro: '微观',
    mana: '魔力',
    grace: '神恩',
    sovereign: '尊位',
    disaster: '灾厄'
  };

  function isDevEditionAvailable() {
    return typeof buildTavernWorldbookEntry === 'function';
  }

  function isPlayerEdition() {
    return typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player';
  }

  function formatLoreSections(rawContent, entryName, fallbackSummary, themeId) {
    const theme = themeId || UI.codexTheme || 'journal';
    const raw = String(rawContent || '').replace(/<%#[\s\S]*?%>/g, '').trim();
    if (!raw) return `<div class="aw-lore-para">${esc(fallbackSummary || '暂无详细记述。')}</div>`;
    if (theme === 'minimal') {
      return `<div class="aw-lore-para">${esc(raw)}</div>`;
    }

    const lines = raw.split(/\r?\n/);
    const sections = [];
    let cur = null;

    lines.forEach((orig, idx) => {
      const line = orig.trim();
      if (!line) return;
      // Strip redundant top entry title like "星穹天象-夜之眼:" or "自然天象-流星雨："
      if (idx === 0 && /^[^：:]{2,18}[-—][^：:]{1,24}[：:]\s*$/.test(line)) return;
      if (idx === 0 && entryName && line.replace(/[：:]\s*$/, '').endsWith(entryName)) return;

      const kv = line.match(/^([^\s：:]{2,12})[：:]\s*(.*)$/);
      if (kv) {
        cur = { key: kv[1], lines: kv[2] ? [kv[2]] : [] };
        sections.push(cur);
      } else if (cur) {
        cur.lines.push(line);
      } else {
        cur = { key: '', lines: [line] };
        sections.push(cur);
      }
    });

    if (!sections.length) {
      return `<div class="aw-lore-para">${esc(fallbackSummary || raw)}</div>`;
    }

    const QUOTE_KEYS = /^(?:旅人手记|星象纪要|灾厄纪要|纪要|手记)$/;
    const META_KEYS = /^(?:天象层级|气象层级|气象图标|图标|预报简介|地图简介|常见地带|显现地带|时令倾向|出现条件|触发倾向|源头|交融源头|触发与门槛|灾厄门槛|门槛)$/;
    const HOOK_KEYS = /^(?:旅途钩子|观测影响|余韵|交互提示)$/;

    let out = theme === 'parchment' ? '<div class="aw-lore-scroll-div">══ ✦ ══</div>' : '';
    const metaRows = [];
    const flushMeta = () => {
      if (!metaRows.length) return;
      if (theme === 'archive') {
        out += '<table class="aw-lore-table">';
        metaRows.forEach(m => {
          out += `<tr><th>${esc(m.key)}</th><td>${esc(m.text)}</td></tr>`;
        });
        out += '</table>';
      } else {
        out += '<div class="aw-lore-meta">';
        metaRows.forEach(m => {
          out += `<div><span class="aw-lore-chip">${esc(m.key)}</span><span>${esc(m.text)}</span></div>`;
        });
        out += '</div>';
      }
      metaRows.length = 0;
    };

    sections.forEach(sec => {
      if (/^(?:图鉴配图|配图|插图|图片)$/.test(sec.key)) return;
      const text = sec.lines.join('\n').trim();
      if (!text && !sec.key) return;
      if (META_KEYS.test(sec.key)) {
        metaRows.push({ key: sec.key, text });
        return;
      }
      flushMeta();
      if (QUOTE_KEYS.test(sec.key)) {
        out += `<div class="aw-lore-quote"><div class="aw-lore-lbl">✦ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
      } else if (HOOK_KEYS.test(sec.key)) {
        out += `<div class="aw-lore-hook"><div class="aw-lore-lbl">⚑ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
      } else if (sec.key) {
        const icon = sec.key === '景象' ? '☀ ' : '◈ ';
        out += `<div class="aw-lore-sec"><div class="aw-lore-lbl">${icon}${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
      } else {
        out += `<div class="aw-lore-para">${esc(text)}</div>`;
      }
    });
    flushMeta();
    return out;
  }

  function renderDevPreviewOnly(previewEl, f) {
    if (!previewEl || !isDevEditionAvailable()) return;
    const rawContent = buildLoreEntryContent(f);
    const meta = DEV_TIER_META[f.tier] || DEV_TIER_META.region;
    const themeCls = `aw-codex-reader--${UI.codexTheme || 'journal'}`;
    let html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
      <b style="font-size:12px">实时图鉴预览（${esc(CODEX_THEMES.find(x => x[0] === UI.codexTheme)?.[1] || '手札')}）</b>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-dev="copy-raw">复制条目文本</button>
        <button type="button" class="aw-chip" data-aw-dev="copy-guide">复制二创格式规范</button>
      </div>
    </div>`;
    const cleanPreviewImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    const previewImgHtml = /^https?:\/\/[^\s"'<>]+$/i.test(cleanPreviewImg)
      ? `<div class="aw-codex-img-wrap" style="margin-top:6px"><img class="aw-codex-img" src="${esc(cleanPreviewImg)}" alt="${esc(f.name || '配图预览')}" loading="lazy"></div>`
      : '';
    html += `<div class="aw-lore-sec ${themeCls}" style="border-style:solid">
      <div class="aw-card-title">${renderWeatherIcon(f.icon === 'auto' ? 'celestial' : f.icon, UI.iconMode, 16)}<span>${esc(f.name || '未命名天象')}</span><span class="aw-tag-pill">${esc(meta.label)}</span></div>
      ${previewImgHtml}
      ${formatLoreSections(rawContent, f.name, f.summary, UI.codexTheme)}
    </div>`;
    html += `<div><div class="aw-sec-label">即将写入世界书的标准原文（标题: [DLC][${esc(meta.cat)}][${esc(f.name || '未命名天象')}]）</div><div class="aw-dev-raw">${esc(rawContent)}</div></div>`;
    previewEl.innerHTML = html;
    const prevImg = previewEl.querySelector('.aw-codex-img');
    if (prevImg) {
      prevImg.onerror = () => {
        if (prevImg.parentElement) prevImg.parentElement.style.display = 'none';
      };
    }

    const copyRaw = previewEl.querySelector('[data-aw-dev="copy-raw"]');
    if (copyRaw) {
      copyRaw.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(rawContent);
          f.statusMsg = '已复制标准条目原文到剪贴板';
        } catch (e) { f.statusMsg = '请手动选中下方原文复制'; }
        const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
        if (stEl) stEl.textContent = f.statusMsg;
      };
    }
    const copyGuide = previewEl.querySelector('[data-aw-dev="copy-guide"]');
    if (copyGuide) {
      copyGuide.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(buildAuthoringGuideText());
          f.statusMsg = '已复制《二创天象兼容格式规范》到剪贴板';
        } catch (e) { f.statusMsg = '已生成二创规范'; }
        const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
        if (stEl) stEl.textContent = f.statusMsg;
      };
    }
  }

  function renderDevStudioPane(shell) {
    if (!isDevEditionAvailable()) return;
    if (!UI.devForm) UI.devForm = createDefaultDevForm();
    const f = UI.devForm;
    const books = listAvailableWorldbooks(host);
    if (!f.targetBook && books.length) f.targetBook = books[0];

    shell.bodyDiv.setAttribute('class', 'aw-dev-wrap');
    shell.bodyDiv.innerHTML = '';

    const doc = UI.doc;
    const formDiv = doc.createElement('div');
    formDiv.setAttribute('class', 'aw-dev-form');
    const previewDiv = doc.createElement('div');
    previewDiv.setAttribute('class', 'aw-dev-preview');

    let fh = `<div class="aw-dev-row"><label>目标世界书（自由选择已有或新建，不绑定角色/对话）</label>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${f.bookMode === 'existing' ? 'aw-chip--on' : ''}" data-aw-dev="mode-existing">选择已有世界书</button>
        <button type="button" class="aw-chip ${f.bookMode === 'new' ? 'aw-chip--on' : ''}" data-aw-dev="mode-new">+ 新建世界书</button>
      </div>`;
    if (f.bookMode === 'new') {
      fh += `<input type="text" class="aw-dev-inp" placeholder="输入新世界书名称…" value="${esc(f.newBookName)}" data-aw-dev-inp="newBookName">`;
    } else {
      fh += `<select class="aw-dev-sel" data-aw-dev-sel="targetBook">`;
      if (!books.length) fh += '<option value="">(暂未发现已有世界书，可切到新建)</option>';
      books.forEach(b => { fh += `<option value="${esc(b)}" ${f.targetBook === b ? 'selected' : ''}>${esc(b)}</option>`; });
      fh += '</select>';
    }
    fh += `<label style="display:flex;align-items:center;gap:5px;font-weight:500;cursor:pointer"><input type="checkbox" ${f.bindGlobal ? 'checked' : ''} data-aw-dev="bind-global"> 保存后顺便挂载为全局启用（不勾则仅静默写入书库）</label></div>`;

    fh += `<div style="display:grid;grid-template-columns:1.2fr 0.9fr 0.9fr;gap:6px">
      <div class="aw-dev-row"><label>天象名称</label><input type="text" class="aw-dev-inp" placeholder="如：霜星坠野" value="${esc(f.name)}" data-aw-dev-inp="name"></div>
      <div class="aw-dev-row"><label>天象层级</label><select class="aw-dev-sel" data-aw-dev-sel="tier">
        ${Object.entries(DEV_TIER_META).map(([k, v]) => `<option value="${k}" ${f.tier === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
      </select></div>
      <div class="aw-dev-row"><label>气象图标</label><select class="aw-dev-sel" data-aw-dev-sel="icon">
        <option value="auto" ${f.icon === 'auto' ? 'selected' : ''}>自动推演</option>
        <option value="sun" ${f.icon === 'sun' ? 'selected' : ''}>☀ 晴朗</option>
        <option value="celestial" ${f.icon === 'celestial' ? 'selected' : ''}>✨ 星穹</option>
        <option value="rain" ${f.icon === 'rain' ? 'selected' : ''}>🌧 降雨</option>
        <option value="thunder" ${f.icon === 'thunder' ? 'selected' : ''}>⚡ 雷暴</option>
        <option value="snow" ${f.icon === 'snow' ? 'selected' : ''}>❄ 冰雪</option>
        <option value="wind" ${f.icon === 'wind' ? 'selected' : ''}>🌪 风系</option>
        <option value="fog" ${f.icon === 'fog' ? 'selected' : ''}>🌫 雾岚</option>
        <option value="magic" ${f.icon === 'magic' ? 'selected' : ''}>💠 魔力</option>
        <option value="grace" ${f.icon === 'grace' ? 'selected' : ''}>🕊 神恩</option>
        <option value="disaster" ${f.icon === 'disaster' ? 'selected' : ''}>⚠ 灾厄</option>
      </select></div>
    </div>`;

    fh += `<div class="aw-dev-row"><label>显现大区（点选即同步，不影响自由手写）</label>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${f.allRegions ? 'aw-chip--on' : ''}" data-aw-dev="all-regions">全大陆</button>
        ${REGIONS.map(r => `<button type="button" class="aw-chip ${!f.allRegions && f.regionIds.includes(r.id) ? 'aw-chip--on' : ''}" data-aw-dev-reg="${r.id}">${esc(r.shortName)}</button>`).join('')}
      </div>
    </div>`;

    fh += `<div style="display:grid;grid-template-columns:1fr 0.9fr 0.9fr;gap:6px">
      <div class="aw-dev-row"><label>时令/月份</label><input type="text" class="aw-dev-inp" value="${esc(f.monthsText)}" placeholder="全年皆可 / 4至6月" data-aw-dev-inp="monthsText"></div>
      <div class="aw-dev-row"><label>触发时段</label><select class="aw-dev-sel" data-aw-dev-sel="periodId">
        <option value="all" ${f.periodId === 'all' ? 'selected' : ''}>昼夜皆可</option>
        <option value="morning" ${f.periodId === 'morning' ? 'selected' : ''}>清晨</option>
        <option value="noon" ${f.periodId === 'noon' ? 'selected' : ''}>正午</option>
        <option value="dusk" ${f.periodId === 'dusk' ? 'selected' : ''}>黄昏</option>
        <option value="night" ${f.periodId === 'night' ? 'selected' : ''}>夜晚</option>
      </select></div>
      <div class="aw-dev-row"><label>天色前提</label><select class="aw-dev-sel" data-aw-dev-sel="weatherPremise">
        <option value="晴朗" ${f.weatherPremise === '晴朗' ? 'selected' : ''}>晴朗天空</option>
        <option value="降雨" ${f.weatherPremise === '降雨' ? 'selected' : ''}>降雨期间</option>
        <option value="暴雪" ${f.weatherPremise === '暴雪' ? 'selected' : ''}>寒潮/雪天</option>
        <option value="起雾" ${f.weatherPremise === '起雾' ? 'selected' : ''}>薄雾/阴湿</option>
        <option value="大风" ${f.weatherPremise === '大风' ? 'selected' : ''}>大风/扬沙</option>
        <option value="任意" ${f.weatherPremise === '任意' ? 'selected' : ''}>不限天色</option>
      </select></div>
    </div>`;

    fh += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
      <div class="aw-dev-row"><label>预报简介（地图与概率条悬停展示，可选）</label><input type="text" class="aw-dev-inp" value="${esc(f.summary)}" placeholder="一句话简述" data-aw-dev-inp="summary"></div>
      <div class="aw-dev-row"><label>形成源头（可选）</label><input type="text" class="aw-dev-inp" value="${esc(f.source)}" placeholder="如：魔力涌流与霜气交融" data-aw-dev-inp="source"></div>
    </div>`;
    fh += `<div class="aw-dev-row"><label>图鉴配图外链（选填，支持 imgBB 等直链，留空则零占位）</label><input type="text" class="aw-dev-inp" value="${esc(f.imageUrl || '')}" placeholder="https://i.ibb.co/..." data-aw-dev-inp="imageUrl"></div>`;

    fh += `<div class="aw-dev-row"><label>旅人手记 / 星象纪要（显示为图鉴引言框）</label><textarea class="aw-dev-ta" placeholder="第一人称旅途见闻…" data-aw-dev-ta="quote">${esc(f.quote)}</textarea></div>`;
    fh += `<div class="aw-dev-row"><label>景象（核心视觉描写，推荐必填）</label><textarea class="aw-dev-ta" placeholder="天空与大地呈现出什么异象…" data-aw-dev-ta="scene">${esc(f.scene)}</textarea></div>`;
    fh += `<div class="aw-dev-row"><label>旅途钩子（角色与玩法互动提示）</label><textarea class="aw-dev-ta" placeholder="旅人、学者或冒险者会有何反应…" data-aw-dev-ta="hook">${esc(f.hook)}</textarea></div>`;

    fh += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev="save">💾 保存并写入所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reset">清空表单</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reload-page" title="保存并挂载世界书后，刷新网页即可立即重新读取并搜到新增条目">🔄 刷新网页生效</button>
      <button type="button" class="aw-chip" style="margin-left:auto" data-aw-dev="rewatch-covenant" title="重温共创公约与蛋黄鸟派序言寄语">📜 重温公约与寄语</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(f.statusMsg || '')}</span>
    </div>`;

    formDiv.innerHTML = fh;
    shell.bodyDiv.appendChild(formDiv);
    shell.bodyDiv.appendChild(previewDiv);
    renderDevPreviewOnly(previewDiv, f);

    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt => {
      formDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    });

    formDiv.querySelectorAll('[data-aw-dev-inp],[data-aw-dev-ta]').forEach(el => {
      el.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = el.getAttribute('data-aw-dev-inp') || el.getAttribute('data-aw-dev-ta');
        if (k) f[k] = el.value || '';
        renderDevPreviewOnly(previewDiv, f);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-sel]').forEach(el => {
      el.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = el.getAttribute('data-aw-dev-sel');
        if (k) f[k] = el.value || '';
        renderDevPreviewOnly(previewDiv, f);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-reg]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const rid = btn.getAttribute('data-aw-dev-reg');
        f.allRegions = false;
        const ix = f.regionIds.indexOf(rid);
        if (ix >= 0) f.regionIds.splice(ix, 1);
        else f.regionIds.push(rid);
        if (f.regionIds.length === 0) f.allRegions = true;
        renderDevStudioPane(shell);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev]').forEach(el => {
      const act = el.getAttribute('data-aw-dev');
      if (act === 'bind-global') {
        el.onchange = ev => { ev.stopPropagation(); f.bindGlobal = Boolean(el.checked); };
        return;
      }
      el.onclick = ev => {
        ev.stopPropagation();
        if (act === 'mode-existing') { f.bookMode = 'existing'; renderDevStudioPane(shell); }
        else if (act === 'mode-new') { f.bookMode = 'new'; renderDevStudioPane(shell); }
        else if (act === 'all-regions') { f.allRegions = true; f.regionIds = []; renderDevStudioPane(shell); }
        else if (act === 'rewatch-covenant') {
          UI.codexDevOpen = false;
          UI.codexCovenantOpen = true;
          UI._covChecks = COVENANT_CLAUSES.map(() => true);
          renderCodexModal(true);
        } else if (act === 'reset') {
          UI.devForm = createDefaultDevForm();
          UI.devForm.bookMode = f.bookMode;
          UI.devForm.targetBook = f.targetBook;
          UI.devForm.newBookName = f.newBookName;
          renderDevStudioPane(shell);
        } else if (act === 'reload-page') {
          try {
            const topW = (host && host.top) || host;
            if (topW && topW.location && typeof topW.location.reload === 'function') {
              topW.location.reload();
            }
          } catch (e) { /* ignore */ }
        } else if (act === 'save') {
          Promise.resolve(savePhenomenonToWorldbook(host, f)).then(res => {
            if (!res || !res.ok) {
              f.statusMsg = (res && res.error) || '写入失败';
              const stEl = formDiv.querySelector('[data-aw-dev-status]');
              if (stEl) stEl.textContent = f.statusMsg;
              return;
            }
            f.statusMsg = `✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${res.book}（共${res.count}条）` +
              (f.bindGlobal
                ? ' · 已挂载全局世界书！请记得刷新网页（或点击上方「🔄 刷新网页生效」），只有刷新网页后脚本才会重新读取世界书，从而搜索到新增条目。'
                : ' · 请记得在启用目标世界书后刷新网页，只有刷新网页后脚本才会重新读取，从而搜索到新增条目。');
            const refreshP = typeof opts.refreshCatalog === 'function' ? opts.refreshCatalog() : Promise.resolve();
            Promise.resolve(refreshP).then(() => {
              const stEl = formDiv.querySelector('[data-aw-dev-status]');
              if (stEl) stEl.textContent = f.statusMsg;
            });
          });
        }
      };
    });
  }

  function ensureCodexShell(cm, doc) {
    if (cm._awShell && cm._awShell.searchInp && cm._awShell.bodyDiv && cm._awShell.headDiv && cm._awShell.filterBtnsSpan) {
      return cm._awShell;
    }
    cm.innerHTML = '';
    const headDiv = doc.createElement('div');
    headDiv.setAttribute('class', 'aw-codex-head');

    const filtersDiv = doc.createElement('div');
    filtersDiv.setAttribute('class', 'aw-codex-filters');

    const filterBtnsSpan = doc.createElement('div');
    filterBtnsSpan.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 6px;flex:1;min-width:180px;align-items:center;';

    const searchInp = doc.createElement('input');
    searchInp.type = 'text';
    searchInp.setAttribute('class', 'aw-codex-search');
    searchInp.setAttribute('placeholder', '搜天象/关键词…');
    searchInp.setAttribute('data-aw-cx-search', '1');

    const domainTabs = doc.createElement('div');
    domainTabs.setAttribute('class', 'aw-codex-filters');
    if (typeof opts.getCreatureState === 'function') {
      domainTabs.setAttribute('aria-label', '图鉴主区');
      domainTabs.innerHTML = `<button type="button" class="aw-chip" data-aw-cx-domain="weather">天象</button>
        <button type="button" class="aw-chip" data-aw-cx-domain="creature">生物</button>
        <button type="button" class="aw-chip" data-aw-cx-domain="phenology">物候 (Demo)</button>`;
      domainTabs.querySelectorAll('[data-aw-cx-domain]').forEach(button => {
        button.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog) return;
          const domain = button.getAttribute('data-aw-cx-domain');
          if (UI.codexDomain === domain) return;
          UI.codexDomain = domain;
          renderCodexModal(true);
        };
      });
      cm.appendChild(domainTabs);
    }

    const tokenBarDiv = doc.createElement('div');
    tokenBarDiv.setAttribute('class', 'aw-codex-token-bar');
    tokenBarDiv.setAttribute('data-aw-codex-token-bar', '1');

    // Keep <input> alive across live updates so CJK IME composition boxes never break
    function saveSearch() {
      if (UI.creatureCodex.confirmDialog) return;
      if (UI.codexDomain === 'creature') UI.creatureCodex.search = searchInp.value || '';
      else UI.codexSearch = searchInp.value || '';
      renderCodexModal(true);
    }
    let composing = false;
    searchInp.addEventListener('compositionstart', () => {
      composing = true;
    });
    searchInp.addEventListener('compositionend', () => {
      composing = false;
      saveSearch();
    });
    searchInp.oninput = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (composing || (ev && ev.isComposing)) return;
      saveSearch();
    };
    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt =>
      searchInp.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); })
    );

    filtersDiv.appendChild(filterBtnsSpan);
    filtersDiv.appendChild(searchInp);

    const bodyDiv = doc.createElement('div');
    bodyDiv.setAttribute('class', 'aw-codex-body');

    cm.appendChild(headDiv);
    cm.appendChild(tokenBarDiv);
    cm.appendChild(filtersDiv);
    cm.appendChild(bodyDiv);

    cm._awShell = { domainTabs, headDiv, tokenBarDiv, filtersDiv, filterBtnsSpan, searchInp, bodyDiv, isComposing: () => composing };
    return cm._awShell;
  }

  function playCurtainReveal(cm, onDone) {
    const doc = UI.doc;
    if (!cm || !doc) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    const prev = cm.querySelector('.aw-curtain-stage');
    if (prev && typeof prev.remove === 'function') prev.remove();

    const stage = doc.createElement('div');
    stage.setAttribute('class', 'aw-curtain-stage');
    stage.innerHTML = `
      <div class="aw-curtain-panel aw-curtain-left"></div>
      <div class="aw-curtain-panel aw-curtain-right"></div>
      <div class="aw-curtain-msg">
        <div>“${esc(AUTHOR_DEDICATION.line1)}”<br>“${esc(AUTHOR_DEDICATION.line2)}”</div>
        <div style="margin-top:8px;font-size:12px;letter-spacing:1.2px;color:#fde68a;opacity:0.92">—— ${esc(AUTHOR_DEDICATION.author || '蛋黄鸟派')}</div>
        <div class="aw-curtain-skip" data-aw-curtain-skip="1">轻点此处即可步入舞台 ✦</div>
      </div>
    `;
    cm.appendChild(stage);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      stage.style.opacity = '0';
      setTimeout(() => {
        if (typeof stage.remove === 'function') stage.remove();
        if (typeof onDone === 'function') onDone();
      }, 280);
    };

    setTimeout(() => {
      if (stage.classList && typeof stage.classList.add === 'function') {
        stage.classList.add('aw-curtain-stage--open');
      } else {
        stage.className = 'aw-curtain-stage aw-curtain-stage--open';
      }
    }, 30);

    stage.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      finish();
    };
  }

  function renderCovenantScrollPane(shell) {
    shell.bodyDiv.setAttribute('class', 'aw-covenant-wrap');
    const clauses = Array.isArray(COVENANT_CLAUSES) ? COVENANT_CLAUSES : [];
    if (!Array.isArray(UI._covChecks) || UI._covChecks.length !== clauses.length) {
      UI._covChecks = clauses.map(() => Boolean(UI.covenantSigned));
    }
    const allChecked = clauses.length > 0 && UI._covChecks.every(Boolean);

    let html = `<div class="aw-covenant-scroll">
      <div class="aw-covenant-title">📜 《阿斯塔利亚 · 天象共创公约》</div>
      <div class="aw-covenant-sub">原作者 / 共创发起：<b>蛋黄鸟派</b> ｜ 在推开天象创作台的幕布前，请逐项确认并共护这份约定</div>
      <div class="aw-covenant-heart">喜欢这份内容的话，记得给我的帖子和创意工坊版本点个心！这很重要！</div>`;

    clauses.forEach((c, idx) => {
      const ck = Boolean(UI._covChecks[idx]);
      html += `<label class="aw-cov-clause">
        <input type="checkbox" ${ck ? 'checked' : ''} data-aw-cov-chk="${idx}">
        <div><div style="font-weight:700;font-size:12px">${idx + 1}. ${esc(c.title)}</div><div class="aw-note-muted" style="margin-top:2px;line-height:1.55">${esc(c.desc)}</div></div>
      </label>`;
    });

    html += `<div class="aw-cov-actions">
      <button type="button" class="aw-btn aw-btn--mini" data-aw-cov-act="cancel">暂不签署，返回图鉴</button>
      <button type="button" class="aw-btn aw-btn--active ${allChecked ? '' : 'aw-btn--disabled'}" ${allChecked ? '' : 'disabled'} data-aw-cov-act="sign">${UI.covenantSigned ? '✦ 重温帷幕寄语并步入舞台' : '✦ 签署公约，步入舞台'}</button>
    </div>
    <div class="aw-cov-tip">${esc(COVENANT_AUTHOR_TIP)}</div>
    </div>`;

    shell.bodyDiv.innerHTML = html;
    shell.bodyDiv.querySelectorAll('[data-aw-cov-chk]').forEach(inp => {
      inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const i = Number(inp.getAttribute('data-aw-cov-chk'));
        if (isFinite(i)) {
          UI._covChecks[i] = Boolean(inp.checked);
          renderCovenantScrollPane(shell);
        }
      };
    });

    const cancelBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="cancel"]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        ev.stopPropagation();
        UI.codexCovenantOpen = false;
        renderCodexModal(true);
      };
    }
    const signBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="sign"]');
    if (signBtn) {
      signBtn.onclick = ev => {
        ev.stopPropagation();
        if (!UI._covChecks.every(Boolean)) return;
        UI.covenantSigned = true;
        savePrefs();
        UI.codexCovenantOpen = false;
        playCurtainReveal(UI.codexModal, () => {
          UI.codexDevOpen = true;
          renderCodexModal(true);
        });
      };
    }
  }

  function formatEncounterPercent(fraction) {
    const pct = fraction * 100;
    return `${pct > 0 && pct < 0.01 ? '<0.01' : Number(pct.toFixed(2))}%`;
  }

  function creatureProbabilityLabel(row) {
    if (!Number.isFinite(row?.probability)) return '本区概率待演算';
    return `本区概率 ${formatEncounterPercent(row.probability)}`;
  }

  function creaturePoolExplanation(enabled, pool) {
    if (!enabled) return '生物 Demo 暂未开启 · 随机池数量: 0';
    if (!pool) return '遭遇总概率待演算';
    const { poolGateMode, poolGatePct, passCount } = pool;
    if (poolGateMode === 'sanctuary') return '遭遇总概率 0% · 结界庇护（魔物不刷新）';
    return `遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}${passCount ? '（以下按概率抽取）' : ''}`;
  }

  function renderCreatureRadarPanel({ axes, gates, tips, formula }) {
    const angles = [-Math.PI / 2, Math.PI / 6, 5 * Math.PI / 6];
    const point = (index, value) => {
      const radius = 42 * Math.max(0.08, Math.min(1, value / 100));
      return [(62 + Math.cos(angles[index]) * radius).toFixed(1), (62 + Math.sin(angles[index]) * radius).toFixed(1)];
    };
    const points = values => values.map((value, index) => point(index, value).join(',')).join(' ');
    const rings = [25, 50, 75, 100].map(value => `<polygon points="${points([value, value, value])}" fill="none" stroke="currentColor" stroke-opacity="0.18" stroke-dasharray="${value < 100 ? '2,2' : ''}"/>`).join('');
    const rays = angles.map((_, index) => {
      const [x, y] = point(index, 100);
      return `<line x1="62" y1="62" x2="${x}" y2="${y}" stroke="currentColor" stroke-opacity="0.22"/>`;
    }).join('');
    const statusColor = ok => ok ? '#2f6f4e' : '#b45309';
    const dots = axes.map((axis, index) => {
      const [x, y] = point(index, axis.current);
      return `<circle cx="${x}" cy="${y}" r="2.7" fill="${statusColor(axis.ok)}"/>`;
    }).join('');
    const captions = axes.map((axis, index) => {
      const [x, y, anchor] = [[62, 13, 'middle'], [123, 96, 'end'], [1, 96, 'start']][index];
      return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="9" fill="currentColor">${esc(axis.label)} ${axis.current}</text>`;
    }).join('');
    const rows = [0, 2, 1].map(index => {
      const axis = axes[index];
      return `<div class="aw-radar-ax"><span>${esc(axis.label)}</span><div class="aw-axis-track"><div class="aw-axis-fill" style="width:${axis.current}%;background:${statusColor(axis.ok)}"></div></div><span class="aw-note-muted">${axis.current} / ${esc(axis.status)}</span></div>`;
    }).join('');
    const lights = gates.map(gate => `<span class="aw-lore-chip" style="opacity:${gate.ok ? '1' : '0.55'};color:${statusColor(gate.ok)}">${gate.ok ? '✓' : '✕'} ${esc(gate.label)}</span>`).join('');
    return `<div class="aw-radar-panel aw-radar-panel--${esc(UI.codexTheme || 'journal')}" data-aw-creature-radar-panel="1">
      <div class="aw-radar-formula">${esc(formula)}</div>
      <div class="aw-radar-grid">
        <div style="display:flex;flex-direction:column;align-items:center;gap:2px">
          <svg viewBox="0 0 124 124" width="120" height="120" role="img" aria-label="${esc(axes.map(axis => axis.label).join('、'))}" style="display:block;color:var(--theme-text-primary,#2b2015)">
            ${rings}${rays}
            <polygon points="${points(axes.map(axis => axis.reference))}" fill="none" stroke="#2f6f4e" stroke-dasharray="3,2" stroke-width="1.2"/>
            <polygon points="${points(axes.map(axis => axis.current))}" fill="var(--theme-primary-bg, #8b3a2b)" fill-opacity="0.22" stroke="var(--theme-primary-bg, #8b3a2b)" stroke-width="1.6"/>
            ${dots}${captions}
          </svg><span class="aw-note-muted" style="font-size:9.5px;white-space:nowrap">实线=当前 · 虚线=目标中值</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px"><div>${lights}</div>${rows}</div>
      </div>
      <div style="border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);padding-top:5px">
        <div class="aw-lore-lbl" style="margin-bottom:2px">如何提高遇见概率</div>
        <ul class="aw-radar-tips">${tips.map(tip => `<li>${esc(tip)}</li>`).join('')}</ul>
      </div>
    </div>`;
  }

  function formatCreatureRadar(row, open) {
    if (!row) return '';
    const { tips, gates, poolGatePct, passCount } = row;
    const { regionName } = row.environment;
    const probPct = formatEncounterPercent(row.probability);
    const summary = `<button type="button" class="aw-radar-toggle" data-aw-creature-radar-toggle="1" aria-expanded="${open}">
      <span><b>◎ 生物雷达</b> · ${esc(regionName)} · 本项 ${esc(probPct)}</span>
      <span class="aw-note-muted">${open ? '收起雷达 ▾' : '展开三维演算 ▸'}</span>
    </button>`;
    if (!open) return summary;
    const labels = { safety: '环境安全', intensity: '气候烈度', mana: '魔力浓度' };
    const axes = ['safety', 'intensity', 'mana'].map(key => {
      const { current, min, max, ok } = row.axes[key];
      return { label: labels[key], current, reference: (min + max) / 2, ok, status: `${min}–${max} ${ok ? '✓' : '△'}` };
    });
    const blockedGates = gates.filter(gate => !gate.ok).map(gate => gate.label);
    const reason = row.poolBlock || (blockedGates.length ? `${blockedGates.join('、')}未放行` : '当前环境安宁 · 本区静默');
    const formula = row.weight > 0 && row.totalWeight > 0
      ? `P = ${probPct}（遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}）`
      : `P = 0%（${reason}）`;
    return summary + renderCreatureRadarPanel({ axes, gates, tips, formula });
  }

  function clearCreaturePeek() {
    UI.creatureCodex.peekEntry = '';
    UI.creatureCodex.peekFields.clear();
  }

  function dismissCreatureFragmentConfirm() {
    UI.creatureCodex.confirmDialog?.remove();
    UI.creatureCodex.confirmDialog = null;
  }

  function openCreatureConfirmDialog({ message, acceptLabel, onAccept, focusSelector }) {
    if (UI.creatureCodex.confirmDialog || !UI.codexModal) return;
    const overlay = UI.doc.createElement('div');
    overlay.className = 'aw-creature-confirm-overlay';
    overlay.setAttribute('data-aw-creature-confirm-overlay', '1');
    overlay.innerHTML = `<div id="__aw_creature_confirm__" class="aw-creature-confirm" role="dialog" aria-modal="true" aria-labelledby="__aw_creature_confirm_message__" tabindex="-1">
      <p id="__aw_creature_confirm_message__">${esc(message)}</p>
      <div class="aw-creature-confirm-actions">
        <button type="button" class="aw-chip" data-aw-creature-fragment-confirm="cancel">取消</button>
        <button type="button" class="aw-chip aw-chip--on" data-aw-creature-fragment-confirm="accept">${esc(acceptLabel)}</button>
      </div>
    </div>`;
    const cancel = () => {
      dismissCreatureFragmentConfirm();
      if (focusSelector) UI.codexModal?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
    };
    ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(evt => {
      overlay.addEventListener(evt, ev => {
        ev.stopPropagation();
      });
    });
    overlay.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        cancel();
      }
    });
    const cancelBtn = overlay.querySelector('[data-aw-creature-fragment-confirm="cancel"]');
    const acceptBtn = overlay.querySelector('[data-aw-creature-fragment-confirm="accept"]');
    cancelBtn.onclick = ev => {
      ev.stopPropagation();
      cancel();
    };
    acceptBtn.onclick = ev => {
      ev.stopPropagation();
      dismissCreatureFragmentConfirm();
      onAccept();
    };
    UI.creatureCodex.confirmDialog = overlay;
    UI.codexModal.appendChild(overlay);
    cancelBtn.focus?.({ preventScroll: true });
  }

  function confirmCreatureFragmentMode(onAccept) {
    openCreatureConfirmDialog({
      message: '切回偷看模式将重置本次手动喂给故事正文的遮罩进度，是否继续？',
      acceptLabel: '清除手动点亮并切换',
      onAccept,
      focusSelector: '[data-aw-creature-fragment-mode="peek"]'
    });
  }

  function renderCreatureCodex(shell, state, domainChanged) {
    const { headDiv, filtersDiv, filterBtnsSpan, searchInp, bodyDiv } = shell;
    const view = UI.creatureCodex;
    const entries = (state.entries || []).filter(entry => entry.subdomain === 'monster');
    const unlocked = state.unlocked || {};
    const modes = state.poolModes || {};
    const mutedIds = new Set(state.mutedIds || []);
    const lights = state.fragmentLights || {};
    const fragmentMode = state.fragmentMode === 'story' ? 'story' : 'peek';
    const chatRevision = state.chatRevision || 0;
    if (view.chatRevision !== chatRevision) {
      view.chatRevision = chatRevision;
      clearCreaturePeek();
      dismissCreatureFragmentConfirm();
    }
    const canSetMode = typeof opts.setCreatureFragmentMode === 'function';
    const canReset = typeof opts.resetCreatureFragments === 'function';
    const canBatchFeed = typeof opts.batchFeedCreatures === 'function';
    const updateFragments = async (action, focusSelector) => {
      if (view.pending || UI.creatureCodex.confirmDialog || (opts.getCreatureState()?.chatRevision || 0) !== chatRevision) return;
      view.pending = true;
      try {
        const res = action();
        if (res && typeof res.then === 'function') await res;
        renderCodexModal(true);
        if (UI.codexOpen && UI.codexDomain === 'creature' && focusSelector && view.chatRevision === chatRevision) {
          UI.codexModal?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
        }
      } finally {
        view.pending = false;
      }
    };
    const rows = new Map((state.rows || []).map(row => [row.entry.codexId, row]));
    const categories = ['自然', '元素', '亚龙', '不死', '异种', '传说级', '事件总纲'];
    const badge = entry => ({ 传说级: '传说', 事件总纲: '总纲' })[entry.category] || entry.category;
    const hidden = entry => !view.browseAll && !unlocked[entry.codexId];
    const pickKeys = new Map(entries.map((entry, index) => [entry, unlocked[entry.codexId] ? entry.codexId : `unknown-${index}`]));
    const collected = entries.filter(entry => Boolean(unlocked[entry.codexId])).length;
    const needle = view.search.trim().toLowerCase();
    const filtered = entries.filter(entry => {
      if (view.category !== 'all' && entry.category !== view.category) return false;
      if (view.level !== 'all' && !entry.lifeLevels.includes(Number(view.level))) return false;
      if (view.status !== 'all' && Boolean(unlocked[entry.codexId]) !== (view.status === 'unlocked')) return false;
      if (!needle) return true;
      const light = lights[entry.codexId];
      const visibleFragments = view.browseAll
        ? (entry.fragments || [])
        : unlocked[entry.codexId] ? (entry.fragments || []).filter(fragment =>
          Object.hasOwn(light?.manual || {}, fragment.key) || Object.hasOwn(light?.encounter || {}, fragment.key)) : [];
      const haystack = hidden(entry) ? entry.category : [entry.name, entry.category, ...visibleFragments.map(item => `${item.name || ''} ${item.text || ''}`)].join(' ');
      return haystack.toLowerCase().includes(needle);
    });
    filtered.sort((a, b) => (rows.get(b.codexId)?.probability || 0) - (rows.get(a.codexId)?.probability || 0)
      || (hidden(a) || hidden(b) ? 0 : a.name.localeCompare(b.name, 'zh')));

    const setupKey = JSON.stringify([view.category, view.level, view.status, state.enabled, collected, entries.length, view.browseAll, fragmentMode, chatRevision, filtered.length]);
    if (domainChanged || shell.creatureSetupKey !== setupKey) {
      shell.creatureSetupKey = setupKey;
      headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">生物图鉴</span> <span class="aw-tag-pill">已收录 ${collected}/${entries.length}</span>${state.enabled ? '' : ' <span class="aw-tag-pill">Demo 已关闭</span>'}</div>
        <div class="aw-creature-fragment-controls">
          ${canSetMode ? `<span class="aw-creature-fragment-controls" role="group" aria-label="图鉴遮罩模式">
            <button type="button" class="aw-chip${fragmentMode === 'story' ? ' aw-chip--on' : ''}" data-aw-creature-fragment-mode="story" aria-pressed="${fragmentMode === 'story'}" title="将手动翻开的条目与字段写入记录并喂给故事正文">告诉正文</button>
            <button type="button" class="aw-chip${fragmentMode === 'peek' ? ' aw-chip--on' : ''}" data-aw-creature-fragment-mode="peek" aria-pressed="${fragmentMode === 'peek'}" title="仅在本地临时翻开遮罩查看，不写入聊天变量或故事正文">偷偷看</button>
          </span>` : ''}
          ${canReset ? '<button type="button" class="aw-chip" data-aw-creature-fragment-reset="all" title="清除全部字段点亮与临时偷看；保留遭遇建卡，移除仅手动建卡的条目">全部重置</button>' : ''}
          <button type="button" class="aw-chip${view.browseAll ? ' aw-chip--on' : ''}" data-aw-creature-explore="1" aria-pressed="${view.browseAll}" title="默认以手账遮罩探索；开启全览后拉开全部遮罩完整查阅资料，不写入聊天变量或故事正文">全览</button>
          <button type="button" class="aw-close-btn" data-aw-cx="close" aria-label="关闭生物图鉴">×</button>
        </div>`;
      headDiv.querySelectorAll('[data-aw-creature-fragment-mode]').forEach(button => {
        button.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog) return;
          const next = button.getAttribute('data-aw-creature-fragment-mode');
          const current = opts.getCreatureState() || {};
          if (view.pending || next === (current.fragmentMode === 'story' ? 'story' : 'peek')) return;
          const change = () => updateFragments(() => {
            clearCreaturePeek();
            return opts.setCreatureFragmentMode(next);
          }, `[data-aw-creature-fragment-mode="${next}"]`);
          if (next === 'peek' && Object.values(current.fragmentLights || {}).some(light => Object.keys(light?.manual || {}).length)) {
            confirmCreatureFragmentMode(change);
          } else change();
        };
      });
      const resetAll = headDiv.querySelector('[data-aw-creature-fragment-reset="all"]');
      if (resetAll) resetAll.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        updateFragments(() => { clearCreaturePeek(); return opts.resetCreatureFragments(); }, '[data-aw-creature-fragment-reset="all"]');
      };
      headDiv.querySelector('[data-aw-creature-explore]').onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        clearCreaturePeek();
        view.browseAll = !view.browseAll;
        view.search = '';
        renderCodexModal(true);
        headDiv.querySelector('[data-aw-creature-explore]')?.focus?.({ preventScroll: true });
      };
      headDiv.querySelector('[data-aw-cx="close"]').onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        UI.codexOpen = false;
        renderToolbar();
        renderCodexModal(false);
      };
      const filter = (key, label, choices) => `<label>${label} <select class="aw-chip" data-aw-creature-filter="${key}" aria-label="${label}">${choices.map(([value, text]) =>
        `<option value="${esc(value)}"${view[key] === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
      const batchDisabled = !canBatchFeed || !filtered.length;
      const batchTitle = !filtered.length
        ? '当前筛选条件下暂无可喂给正文的生物条目'
        : fragmentMode === 'story'
          ? '将当前筛选出的生物条目全部点亮并授权喂给故事正文（弹窗预报 Token 后确认）'
          : '点击后将切至「告诉正文」并把当前筛选出的生物全部点亮（弹窗预报 Token 后确认）';
      filterBtnsSpan.innerHTML = `<button type="button" class="aw-chip aw-chip--on" aria-pressed="true">魔物</button>
        <button type="button" class="aw-chip" disabled title="普通生态子区尚无条目">普通生态</button>
        ${filter('category', '大类', [['all', '全部'], ...categories.map(category => [category, category])])}
        ${filter('level', '生命层级', [['all', '全部'], ...[1, 2, 3, 4, 5, 6].map(level => [String(level), `${level} 级`])])}
        ${filter('status', '收录状态', [['all', '全部'], ['unlocked', '已收录'], ['locked', '未收录']])}
        ${canBatchFeed ? `<button type="button" class="aw-chip" data-aw-creature-batch-feed="1"${batchDisabled ? ' disabled' : ''} title="${esc(batchTitle)}">按当前筛选喂给正文</button>` : ''}`;
      filterBtnsSpan.querySelectorAll('[data-aw-creature-filter]').forEach(select => {
        select.onchange = () => {
          if (UI.creatureCodex.confirmDialog) return;
          view[select.getAttribute('data-aw-creature-filter')] = select.value;
          renderCodexModal(true);
        };
      });
    }
    const batchFeedBtn = filterBtnsSpan.querySelector('[data-aw-creature-batch-feed]');
    if (batchFeedBtn) {
      batchFeedBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || view.pending || !filtered.length) return;
        const current = opts.getCreatureState() || {};
        const curLights = current.fragmentLights || {};
        const curUnlocked = current.unlocked || {};
        let unlitCount = 0;
        let totalBatchTokens = 0;
        for (const entry of filtered) {
          const frags = entry.fragments || [];
          const lit = new Set([
            ...Object.keys(curLights[entry.codexId]?.encounter || {}),
            ...Object.keys(curLights[entry.codexId]?.manual || {})
          ]);
          const isFullyLit = Boolean(curUnlocked[entry.codexId]) && frags.every(f => lit.has(f.key));
          if (!isFullyLit) unlitCount += 1;
          const fullPrompt = buildCreatureBluePrompt(entry, frags.map(f => f.key));
          totalBatchTokens += estimateTextTokens(fullPrompt);
        }
        const totalCount = filtered.length;
        const avgTokens = totalCount > 0 ? Math.round(totalBatchTokens / totalCount) : 0;
        const targetIds = filtered.map(e => e.codexId);
        openCreatureConfirmDialog({
          message: `将把当前筛选出的 ${totalCount} 条生物（${unlitCount} 条未全亮）全部点亮并设为可喂给正文，预计单轮触发全档案时每条约 ${avgTokens} Tokens，整批合计约 ${totalBatchTokens} Tokens，是否继续？`,
          acceptLabel: '确认喂给正文',
          focusSelector: '[data-aw-creature-batch-feed]',
          onAccept: () => updateFragments(() => {
            clearCreaturePeek();
            return opts.batchFeedCreatures(targetIds);
          }, '[data-aw-creature-batch-feed]')
        });
      };
    }
    filtersDiv.style.display = 'flex';
    searchInp.setAttribute('placeholder', '搜生物/关键词…');
    if (!shell.isComposing() && searchInp.value !== view.search) searchInp.value = view.search;
    bodyDiv.setAttribute('class', 'aw-codex-body');

    const selected = filtered.find(entry => entry.codexId === view.selected || entry.name === view.selected) || filtered[0];
    view.selected = selected?.codexId || '';
    if (view.peekEntry !== view.selected || fragmentMode !== 'peek') clearCreaturePeek();
    const tierLabel = entry => {
      const { min, max } = entry.lifeLevel;
      return min == null ? '层级未标注' : min === max ? `第${min}层级` : `第${min}–${max}层级`;
    };
    const statusLabel = entry => unlocked[entry.codexId] ? '已收录' : '未收录';
    const listHtml = filtered.map(entry => `<button type="button" class="aw-codex-item${entry === selected ? ' aw-codex-item--sel' : ''}" data-aw-creature-pick="${esc(pickKeys.get(entry))}">
        <span style="flex:1;min-width:0"><b>${hidden(entry) ? `??? · 未知${esc(entry.category)}` : esc(entry.name)}</b> <span class="aw-note-muted">[${esc(badge(entry))}] · ${esc(tierLabel(entry))}</span></span>
        <span class="aw-tag-pill">${esc(creatureProbabilityLabel(rows.get(entry.codexId)))}</span>
      </button>`).join('');
    let detailHtml = '<div class="aw-note-muted">当前筛选条件下暂无魔物条目。</div>';
    if (selected) {
      const row = rows.get(selected.codexId);
      const mode = modes[selected.codexId] || row?.basePoolMode || 'normal';
      const muted = mutedIds.has(selected.codexId);
      const modeButton = (id, label, active, style = 'aw-seg-btn--on') => `<button type="button" class="aw-seg-btn${active ? ` ${style}` : ''}" data-aw-creature-pool="${id}" aria-pressed="${active}">${label}</button>`;
      const weights = typeof opts.setCreaturePoolMode === 'function'
        ? `${modeButton('down', '降权', mode === 'down')}${modeButton('normal', '常态', mode === 'normal')}${modeButton('up', '增权', mode === 'up')}` : '';
      const muteToggle = typeof opts.toggleCreatureMuted === 'function'
        ? modeButton('mute', muted ? '已退' : '暂退', muted, 'aw-seg-btn--mute-on') : '';
      const entryLights = lights[selected.codexId] || {};
      const hasEntryPeek = fragmentMode === 'peek' && view.peekEntry === selected.codexId && view.peekFields.size > 0;
      const hasEntryRecord = Boolean(
        hasEntryPeek ||
        unlocked[selected.codexId] ||
        Object.keys(entryLights.manual || {}).length ||
        Object.keys(entryLights.encounter || {}).length
      );
      const canResetEntry = Boolean((canReset || hasEntryPeek) && hasEntryRecord);
      const resetTitle = canResetEntry
        ? '清除本条目字段点亮与临时偷看；若仅手动建卡则退回未收录'
        : '当前条目尚无收录或点亮记录可重置';
      const reset = `<button type="button" class="aw-seg-btn" data-aw-creature-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${esc(resetTitle)}">重置</button>`;
      const controls = `<span class="aw-weight-seg" data-aw-weight-ctrl="1" aria-label="生物随机池与档案">${weights}${weights && muteToggle ? '<span class="aw-seg-div"></span>' : ''}${muteToggle}${(weights || muteToggle) && reset ? '<span class="aw-seg-div"></span>' : ''}${reset}</span>`;
      const concealed = !unlocked[selected.codexId];
      const titlePeeked = concealed && !view.browseAll && fragmentMode === 'peek' && view.peekEntry === selected.codexId && view.peekFields.has('__title__');
      const showTrueTitle = !concealed || view.browseAll || titlePeeked;
      const showTrueVisual = !concealed || view.browseAll;
      const { manual = {}, encounter = {} } = concealed ? {} : entryLights;
      const canReveal = !view.browseAll && (fragmentMode === 'peek' || typeof opts.toggleCreatureFragment === 'function');
      const regionHints = (selected.geography?.regionIds || []).slice(0, 3).map(id => REGION_BY_ID[id]?.name).filter(Boolean);
      const exploration = `<div class="aw-lore-sec" data-aw-creature-clue="1">
        <div class="aw-lore-lbl">出没线索</div>
        <div>${regionHints.length ? `可在 ${esc(regionHints.join('、'))} 一带寻找。` : '暂无可确认的出没地貌。'}</div>
        <div class="aw-note-muted">近距遭遇后建卡，首次只点亮可观察到的档案字段。</div>
      </div>`;
      let titleHtml;
      if (!concealed || view.browseAll) {
        const canRetractTitle = !concealed && !view.browseAll && !state.encountered?.has(selected.codexId) && Object.keys(manual).length > 0 && fragmentMode === 'story' && typeof opts.toggleCreatureFragment === 'function';
        titleHtml = canRetractTitle
          ? `<div class="aw-card-title" data-aw-creature-title="unlocked"><button type="button" class="aw-creature-fragment aw-creature-fragment--manual aw-creature-title-btn" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="manual" aria-pressed="true" aria-label="生物真名：收回手动建卡" title="已手动点亮建卡 · 点击盖回遮罩">${esc(selected.name)}</button></div>`
          : `<div class="aw-card-title" data-aw-creature-title="${view.browseAll && concealed ? 'browse' : 'unlocked'}">${esc(selected.name)}</div>`;
      } else if (titlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="peek"><button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" aria-label="生物真名：盖回遮罩" title="仅临时偷看 · 点击盖回遮罩">${esc(selected.name)}</button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title"><button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="未知${esc(selected.category)}生物真名：${fragmentMode === 'story' ? '建卡并点亮真名' : '临时偷看真名'}" title="${fragmentMode === 'story' ? '点击建卡并点亮真名（告诉故事正文）' : '点击临时翻开真名偷看一眼'}"><span class="aw-creature-mask" aria-hidden="true"></span></button></div>`;
      }
      detailHtml = `${titleHtml}
        <div class="aw-chip-row"><span class="aw-tag-pill">${esc(showTrueTitle ? (selected.classification || selected.category) : selected.category)}</span><span class="aw-tag-pill">${esc(tierLabel(selected))}</span><span class="aw-tag-pill">${statusLabel(selected)}</span>${selected.rarityLabel ? `<span class="aw-tag-pill" data-aw-creature-rarity="1">${esc(selected.rarityLabel)}</span>` : ''}${controls}</div>
        ${formatCreatureImage(selected, !showTrueVisual, 'codex')}
        ${formatCreatureRadar(row, view.radarOpen)}
        ${concealed && !view.browseAll ? exploration : ''}
        ${formatCreatureSections(selected, UI.codexTheme, { mode: fragmentMode, canReveal, manual, encounter, peek: view.peekFields, browseAll: view.browseAll })}`;
    }

    const theme = esc(UI.codexTheme || 'journal');
    const explanation = creaturePoolExplanation(state.enabled, state.poolSummary);
    const poolBanner = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-creature-pool-summary="1">${esc(explanation)}</div>`;
    const html = `<div class="aw-codex-list">${poolBanner}${listHtml}</div><div class="aw-codex-reader aw-codex-reader--${theme}">${detailHtml}</div>`;
    const filterKey = JSON.stringify([view.category, view.level, view.status, view.search, view.browseAll, chatRevision]);
    if (!domainChanged && shell.creatureBodyHtml === html && shell.creatureFilterKey === filterKey) return;
    const keepList = !domainChanged && shell.creatureFilterKey === filterKey;
    const keepReader = !domainChanged && shell.creatureSelected === view.selected;
    const listScroll = keepList ? bodyDiv.querySelector('.aw-codex-list')?.scrollTop : 0;
    const readerScroll = keepReader ? bodyDiv.querySelector('.aw-codex-reader')?.scrollTop : 0;
    shell.creatureBodyHtml = html;
    shell.creatureFilterKey = filterKey;
    shell.creatureSelected = view.selected;
    bodyDiv.innerHTML = html;
    if (listScroll) bodyDiv.querySelector('.aw-codex-list').scrollTop = listScroll;
    if (readerScroll) bodyDiv.querySelector('.aw-codex-reader').scrollTop = readerScroll;
    bodyDiv.querySelectorAll('[data-aw-creature-pick]').forEach(button => {
      button.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        const key = button.getAttribute('data-aw-creature-pick');
        view.selected = filtered.find(entry => pickKeys.get(entry) === key)?.codexId || '';
        renderCodexModal(true);
      };
    });
    if (selected) bindCreatureImage(bodyDiv, selected, UI.doc, selected.category, element => {
      if (!element) return;
      view.lightbox = { id: selected.codexId, chatRevision, element };
      revalidateCreatureCodexLightbox(opts.getCreatureState());
    });
    const resetEntry = bodyDiv.querySelector('[data-aw-creature-fragment-reset="entry"]');
    if (resetEntry) resetEntry.onclick = ev => {
      ev.stopPropagation();
      if (UI.creatureCodex.confirmDialog || resetEntry.disabled || resetEntry.hasAttribute?.('disabled')) return;
      updateFragments(() => {
        clearCreaturePeek();
        return canReset ? opts.resetCreatureFragments(selected.codexId) : undefined;
      }, '[data-aw-creature-fragment-reset="entry"]');
    };
    const titleMaskBtn = bodyDiv.querySelector('[data-aw-creature-title-mask]');
    if (titleMaskBtn && selected) {
      titleMaskBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || (opts.getCreatureState()?.chatRevision || 0) !== chatRevision) return;
        const focusTitle = () => bodyDiv.querySelector('[data-aw-creature-title-mask]')?.focus?.({ preventScroll: true });
        if (fragmentMode === 'story') {
          updateFragments(() => opts.toggleCreatureFragment(selected.codexId, '__title__')).then(() => {
            if (UI.codexOpen && UI.codexDomain === 'creature' && view.chatRevision === chatRevision) focusTitle();
          });
        } else {
          view.peekEntry = selected.codexId;
          if (view.peekFields.has('__title__')) view.peekFields.delete('__title__');
          else view.peekFields.add('__title__');
          renderCodexModal(true);
          focusTitle();
        }
      };
    }
    bodyDiv.querySelectorAll('[data-aw-creature-fragment]').forEach(button => {
      if (String(button.tagName || '').toLowerCase() !== 'button') return;
      button.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || (opts.getCreatureState()?.chatRevision || 0) !== chatRevision) return;
        const key = button.getAttribute('data-aw-creature-fragment');
        const focus = () => Array.from(bodyDiv.querySelectorAll('[data-aw-creature-fragment]'))
          .find(control => String(control.tagName || '').toLowerCase() === 'button' && control.getAttribute('data-aw-creature-fragment') === key)?.focus?.({ preventScroll: true });
        if (fragmentMode === 'story') {
          updateFragments(() => opts.toggleCreatureFragment(selected.codexId, key)).then(() => {
            if (UI.codexOpen && UI.codexDomain === 'creature' && view.chatRevision === chatRevision) focus();
          });
        } else {
          view.peekEntry = selected.codexId;
          if (view.peekFields.has(key)) view.peekFields.delete(key);
          else view.peekFields.add(key);
          renderCodexModal(true);
          focus();
        }
      };
    });
    const radarToggle = bodyDiv.querySelector('[data-aw-creature-radar-toggle]');
    if (radarToggle) radarToggle.onclick = () => {
      if (UI.creatureCodex.confirmDialog) return;
      view.radarOpen = !view.radarOpen;
      renderCodexModal(true);
      bodyDiv.querySelector('[data-aw-creature-radar-toggle]')?.focus?.({ preventScroll: true });
    };
    const poolButtons = bodyDiv.querySelectorAll('[data-aw-creature-pool]');
    poolButtons.forEach(button => {
      button.onclick = async ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        const choice = button.getAttribute('data-aw-creature-pool');
        poolButtons.forEach(control => { control.disabled = true; });
        try {
          if (choice === 'mute') await opts.toggleCreatureMuted(selected.codexId);
          else await opts.setCreaturePoolMode(selected.codexId, choice);
          renderCodexModal(true);
        } finally {
          poolButtons.forEach(control => { control.disabled = false; });
        }
      };
    });
  }

  function renderPhenologyCodex(shell, state) {
    const result = state || {};
    const gauges = result.slots || {};
    const entries = result.entries || [];
    const active = result.active || [];
    const slots = ['heat', 'cold', 'drought', 'mana', 'imbalance'];
    const labels = { heat: '炽暖', cold: '严寒', drought: '旱燥', mana: '魔力', imbalance: '失衡' };
    const selected = entries.find(entry => entry.id === UI.phenologySelectedId) || entries[0];
    const activeIds = new Set(selected?.requirements?.map(requirement => requirement.slot) || []);
    const slotColor = value => value >= 75 ? '#8d2f2f' : value >= 45 ? '#ad7134' : '#2f6f4e';
    shell.filtersDiv.style.display = 'none';
    shell.headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">物候原型</span> <span class="aw-tag-pill">${active.length ? `已激活 ${active.length}` : '压力监测'}</span></div><button type="button" class="aw-close-btn" data-aw-cx="close">×</button>`;
    const list = entries.map(entry => {
      const progress = Math.round(Math.min(1, ...(entry.requirements || []).map(requirement => requirement.ratio)) * 100);
      return `<button type="button" class="aw-codex-item${entry === selected ? ' aw-codex-item--sel' : ''}" data-aw-phenology-pick="${esc(entry.id)}" aria-pressed="${entry === selected}">
        <span class="aw-phenology-item-label"><b>${esc(entry.name)}</b> <span class="aw-note-muted">[${esc(entry.category)}]</span></span>
        <span class="aw-tag-pill">${entry.active ? '已激活' : `蓄压 ${progress}%`}</span>
      </button>`;
    }).join('');
    const columns = slots.map(id => {
      const slot = gauges[id] || {};
      const value = Number(slot.value || 0);
      const marked = activeIds.has(id);
      const trend = slot.trend === 'rising' ? '↑' : slot.trend === 'falling' ? '↓' : '→';
      const requirement = selected?.requirements?.find(bound => bound.slot === id);
      const threshold = requirement?.min ?? requirement?.max ?? slot.threshold ?? 75;
      return `<div class="aw-phenology-column ${marked ? 'aw-phenology-column--focus' : ''}" data-aw-pressure-slot="${id}"><strong>${Math.round(value)}%</strong><div class="aw-phenology-track" data-aw-pressure-track="${id}" title="阈值 ${threshold}%"><i style="height:${value}%;background:${slotColor(value)}"></i><b style="bottom:${threshold}%"></b></div><span>${labels[id]}</span><small aria-label="趋势">${trend}</small></div>`;
    }).join('');
    const requirements = (selected?.requirements || []).map(requirement => {
      const threshold = requirement.min != null ? `≥${requirement.min}%` : `≤${requirement.max}%`;
      return `<div>${esc(labels[requirement.slot])} ${esc(threshold)} · ${requirement.met ? '已达成' : '未达成'}</div>`;
    }).join('');
    const detail = selected ? `<section class="aw-lore-sec aw-phenology-detail" data-aw-phenology-detail="1">
      <div class="aw-card-title">${esc(selected.name)}</div>
      <div class="aw-chip-row"><span class="aw-tag-pill">${esc(selected.category)}</span></div>
      <div class="aw-note-muted">原型占位，待接入实际 [物候] 世界书条目。</div>
      <div class="aw-lore-meta"><div class="aw-lore-lbl">蓄压达成条件</div>${requirements}</div>
      <div class="aw-lore-quote"><div class="aw-lore-lbl">感官表现</div><div>${esc(selected.summary)}</div></div>
    </section>` : '';
    const theme = esc(UI.codexTheme || 'journal');
    shell.bodyDiv.innerHTML = `<div class="aw-phenology-layout aw-phenology-layout--${theme}">
      <div class="aw-codex-list aw-phenology-list" data-aw-phenology-list="1">${list}</div>
      <div class="aw-codex-reader aw-phenology-reader aw-codex-reader--${theme}">
        <section class="aw-radar-panel aw-phenology-panel" data-aw-phenology-panel="1">
          <h3>◎ 物候蓄压监测台</h3><div class="aw-phenology-columns">${columns}</div>
          ${result.projection?.cue ? `<div class="aw-note-muted" data-aw-phenology-cue>${esc(result.projection.cue)}</div>` : ''}
        </section>
        ${detail}
      </div>
    </div>`;
    shell.bodyDiv.querySelectorAll('[data-aw-phenology-pick]').forEach(button => {
      button.onclick = () => { UI.phenologySelectedId = button.getAttribute('data-aw-phenology-pick'); renderCodexModal(true); };
    });
    shell.headDiv.querySelector('[data-aw-cx="close"]').onclick = ev => {
      ev.stopPropagation();
      UI.codexOpen = false;
      renderToolbar();
      renderCodexModal(false);
    };
  }

  function revalidateCreatureCodexLightbox(state, close = false) {
    const image = UI.creatureCodex.lightbox;
    if (!image) return;
    if (close || !state?.unlocked?.[image.id] || (state.chatRevision || 0) !== image.chatRevision) {
      if (image.element.getAttribute('data-aw-creature-lightbox') === image.id) {
        image.element.style.display = 'none';
        image.element.innerHTML = '';
        image.element.removeAttribute?.('data-aw-creature-lightbox');
      }
      UI.creatureCodex.lightbox = null;
    }
  }

  function renderCodexModal(forceRebuild) {
    const cm = UI.codexModal;
    const creatureState = opts.getCreatureState?.();
    revalidateCreatureCodexLightbox(creatureState);
    const snap = UI.snapshot;
    if (!cm) return;
    if (!UI.codexOpen || UI.codexDomain !== 'creature') {
      clearCreaturePeek();
      dismissCreatureFragmentConfirm();
    }
    if (!UI.codexOpen) {
      const shell = cm._awShell;
      if (shell?.domain === 'creature') {
        shell.bodyDiv.innerHTML = '';
        shell.creatureBodyHtml = null;
      }
      cm.style.display = 'none';
      return;
    }
    cm.style.display = 'flex';
    const shell = ensureCodexShell(cm, UI.doc);
    if (shell.tokenBarDiv) {
      const tokenInfo = computeCurrentTokenStats();
      const tokenSig = JSON.stringify([tokenInfo.tStats, tokenInfo.rMode, tokenInfo.pureChassis, tokenInfo.cBrief, tokenInfo.srBrief, tokenInfo.hasCreature, tokenInfo.creatureEnabled]);
      if (shell.tokenBarDiv._awTokenSig !== tokenSig) {
        shell.tokenBarDiv._awTokenSig = tokenSig;
        const curDetails = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
        const isOpen = curDetails ? Boolean(curDetails.open) : Boolean(UI.codexTokenDetailsOpen);
        UI.codexTokenDetailsOpen = isOpen;
        shell.tokenBarDiv.innerHTML = buildCollapsibleTokenStatsHtml(tokenInfo, isOpen, 'data-aw-codex-token-stats="1"');
        const nextDetails = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
        if (nextDetails) nextDetails.ontoggle = () => { UI.codexTokenDetailsOpen = Boolean(nextDetails.open); };
      }
    }
    const domainChanged = shell.domain !== UI.codexDomain;
    if (domainChanged) {
      if (shell.domain === 'creature') {
        shell.bodyDiv.innerHTML = '';
        shell.creatureBodyHtml = null;
      }
      shell.domain = UI.codexDomain;
      cm.setAttribute('data-aw-codex-domain', shell.domain);
      cm._awKey = null;
      shell.headDiv._awKey = null;
      shell.filterBtnsSpan._awKey = null;
      UI._lastCxFilterSig = null;
      shell.domainTabs.querySelectorAll('[data-aw-cx-domain]').forEach(button => {
        const active = button.getAttribute('data-aw-cx-domain') === shell.domain;
        button.className = `aw-chip${active ? ' aw-chip--on' : ''}`;
        button.setAttribute('aria-pressed', String(active));
      });
    }
    if (UI.codexDomain === 'creature') {
      renderCreatureCodex(shell, creatureState || {}, domainChanged);
      return;
    }
    if (UI.codexDomain === 'phenology') {
      renderPhenologyCodex(shell, typeof opts.getPhenology === 'function' ? opts.getPhenology() : null);
      return;
    }
    shell.searchInp.setAttribute('placeholder', '搜天象/关键词…');

    const isDev = isDevEditionAvailable();
    if (!isDev) {
      UI.codexDevOpen = false;
      UI.codexCovenantOpen = false;
    }
    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    const entries = (cat && Array.isArray(cat.enabled)) ? cat.enabled : [];
    const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
    const unlocked = codex.unlocked || {};
    const blacklistArr = typeof opts.getBlacklist === 'function' ? (opts.getBlacklist() || []) : [];
    const blacklistSet = new Set(blacklistArr);
    const mutedArr = typeof opts.getMutedPool === 'function' ? (opts.getMutedPool() || []) : [];
    const mutedSet = new Set(mutedArr);
    const pinsAll = (typeof opts.getChasePins === 'function' ? opts.getChasePins() : null) || { items: [] };
    const chasedArr = Array.from(new Set((pinsAll.items || []).map(it => it && it.name).filter(Boolean)));
    const chasedSet = new Set(chasedArr);
    const poolPolicy = readUiPoolPolicy();
    const curReg = snap && snap.currentRegion;
    const candMap = {};
    ((curReg && curReg.candidates) || []).forEach(c => { candMap[c.name] = c; });

    const stateKey = `${entries.length}|${Object.keys(unlocked).length}|${blacklistArr.join(',')}|${mutedArr.join(',')}|${chasedArr.join(',')}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${curReg ? curReg.id : ''}|${((curReg && curReg.candidates) || []).length}|${UI.codexBrowseAll}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}|${UI.codexSelectedName}|${UI.codexRadarExpanded}|${UI.codexTheme}|${UI.codexStyleMenuOpen}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${UI.codexDevOpen}|${UI.codexCovenantOpen}|${UI.iconMode}`;
    if (!forceRebuild && cm._awKey === stateKey) return;
    cm._awKey = stateKey;

    if (!shell.isComposing() && shell.searchInp.value !== (UI.codexSearch || '')) {
      shell.searchInp.value = UI.codexSearch || '';
    }
    shell.filtersDiv.style.display = (UI.codexDevOpen || UI.codexCovenantOpen) ? 'none' : 'flex';

    const searchLow = String(UI.codexSearch || '').trim().toLowerCase();
    const totalCount = entries.length;
    const unlockedCount = entries.filter(e => Boolean(unlocked[e.name])).length;
    const senseCount = entries.filter(e => Boolean(candMap[e.name])).length;

    const filtered = entries.filter(e => {
      if (UI.codexFilterTier !== 'all' && e.tier !== UI.codexFilterTier) return false;
      const isUnl = Boolean(unlocked[e.name]);
      const cand = candMap[e.name];
      if (UI.codexFilterStatus === 'unlocked' && !isUnl) return false;
      if (UI.codexFilterStatus === 'here' && !cand) return false;
      if (UI.codexFilterStatus === 'chased' && !chasedSet.has(e.name)) return false;
      if (UI.codexFilterStatus === 'blacklisted' && !blacklistSet.has(e.name)) return false;
      if (UI.codexFilterStatus === 'muted' && !mutedSet.has(e.name)) return false;
      if (searchLow) {
        const revealed = isUnl || Boolean(cand) || UI.codexBrowseAll;
        const hay = revealed ? `${e.name} ${e.summary} ${e.content}`.toLowerCase() : `${TIER_NAMES[e.tier] || ''} ${(e.regionIds || []).join(' ')}`.toLowerCase();
        if (!hay.includes(searchLow)) return false;
      }
      return true;
    });

    // Sort: current-region high prob -> current-region eligible -> unlocked -> others
    filtered.sort((a, b) => {
      const ca = candMap[a.name] ? candMap[a.name].probPct : -1;
      const cb = candMap[b.name] ? candMap[b.name].probPct : -1;
      if (cb !== ca) return cb - ca;
      const ua = unlocked[a.name] ? 1 : 0;
      const ub = unlocked[b.name] ? 1 : 0;
      if (ub !== ua) return ub - ua;
      return a.name.localeCompare(b.name, 'zh');
    });

    let selected = filtered.find(e => e.name === UI.codexSelectedName) || entries.find(e => e.name === UI.codexSelectedName) || filtered[0] || null;
    if (selected && !UI.codexSelectedName) UI.codexSelectedName = selected.name;

    // 1. Update Minimalist Header (emoji-free, collapsible 样式 ▾ menu, 2-char 隐藏/全览 toggle)
    const inStudio = UI.codexDevOpen || UI.codexCovenantOpen;
    const headKey = `${unlockedCount}|${totalCount}|${senseCount}|${UI.codexBrowseAll}|${UI.codexTheme}|${UI.codexStyleMenuOpen}|${inStudio}|${isDev}`;
    if (shell.headDiv._awKey !== headKey) {
      shell.headDiv._awKey = headKey;
      const themeChips = CODEX_THEMES.map(([tid, lbl]) =>
        `<button type="button" class="aw-chip ${UI.codexTheme === tid ? 'aw-chip--on' : ''}" data-aw-cx="theme-${tid}">${lbl}</button>`
      ).join('');
      const styleMenuHtml = `<div class="aw-codex-pop-wrap">
          <button type="button" class="aw-chip ${UI.codexStyleMenuOpen ? 'aw-chip--on' : ''}" data-aw-cx="toggle-style-menu" title="切换图鉴排版风格">样式 ▾</button>
          ${UI.codexStyleMenuOpen ? `<div class="aw-codex-pop-menu" data-aw-cx-style-menu="1">${themeChips}</div>` : ''}
        </div>`;
      const devBtn = isDev
        ? `<button type="button" class="aw-chip ${inStudio ? 'aw-chip--on' : ''}" data-aw-cx="toggle-dev" title="天象创作台：人工书写自定义天象并写入世界书">${inStudio ? '返回图鉴' : '天象创作台'}</button>`
        : '';

      shell.headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">天象图鉴</span> <span class="aw-note-muted" style="font-size:10px;font-weight:500">原案·蛋黄鸟派</span> <span class="aw-tag-pill">已收录 ${unlockedCount}/${totalCount}</span>${senseCount ? `<span class="aw-tag-pill">本区 ${senseCount}</span>` : ''}</div>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          ${devBtn}
          ${styleMenuHtml}
          <button type="button" class="aw-chip ${UI.codexBrowseAll ? 'aw-chip--on' : ''}" data-aw-cx="toggle-all" title="隐藏：保留未遇见天象剪影；全览：直接查阅全部已启用天象">${UI.codexBrowseAll ? '全览' : '隐藏'}</button>
          <button type="button" class="aw-close-btn" data-aw-cx="close">×</button>
        </div>`;

      const closeCx = shell.headDiv.querySelector('[data-aw-cx="close"]');
      if (closeCx) {
        closeCx.onclick = ev => {
          ev.stopPropagation();
          UI.codexOpen = false;
          UI.codexStyleMenuOpen = false;
          UI.codexTierMenuOpen = false;
          UI.codexPrefMenuOpen = false;
          renderToolbar();
          renderCodexModal(false);
        };
      }
      const togStyle = shell.headDiv.querySelector('[data-aw-cx="toggle-style-menu"]');
      if (togStyle) {
        togStyle.onclick = ev => {
          ev.stopPropagation();
          UI.codexStyleMenuOpen = !UI.codexStyleMenuOpen;
          renderCodexModal(true);
        };
      }
      const togAll = shell.headDiv.querySelector('[data-aw-cx="toggle-all"]');
      if (togAll) {
        togAll.onclick = ev => {
          ev.stopPropagation();
          UI.codexBrowseAll = !UI.codexBrowseAll;
          UI.codexDevOpen = false;
          UI.codexCovenantOpen = false;
          renderCodexModal(true);
        };
      }
      const togDev = shell.headDiv.querySelector('[data-aw-cx="toggle-dev"]');
      if (togDev) {
        togDev.onclick = ev => {
          ev.stopPropagation();
          UI.codexStyleMenuOpen = false;
          if (UI.codexDevOpen || UI.codexCovenantOpen) {
            UI.codexDevOpen = false;
            UI.codexCovenantOpen = false;
          } else if (isPlayerEdition() && !UI.covenantSigned) {
            UI._covChecks = (COVENANT_CLAUSES || []).map(() => false);
            UI.codexCovenantOpen = true;
          } else {
            UI.codexDevOpen = true;
          }
          renderCodexModal(true);
        };
      }
      shell.headDiv.querySelectorAll('[data-aw-cx^="theme-"]').forEach(tb => {
        tb.onclick = ev => {
          ev.stopPropagation();
          const tid = tb.getAttribute('data-aw-cx').slice(6);
          if (tid) {
            UI.codexTheme = tid;
            UI.codexStyleMenuOpen = false;
            savePrefs();
            renderCodexModal(true);
          }
        };
      });
    }

    if (UI.codexCovenantOpen && isDev) {
      renderCovenantScrollPane(shell);
      return;
    }

    if (UI.codexDevOpen && isDev) {
      renderDevStudioPane(shell);
      return;
    }

    shell.bodyDiv.setAttribute('class', 'aw-codex-body');

    // 2. Update Minimalist 2-Char Filter Chips + Collapsible 层级 ▾ & 偏好 ▾ Drawers
    const filterKey = `${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${blacklistArr.length}|${mutedArr.length}|${chasedArr.length}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}`;
    if (shell.filterBtnsSpan._awKey !== filterKey) {
      shell.filterBtnsSpan._awKey = filterKey;
      let fHtml = '';
      const cntTag = n => (n > 0 ? `<sup class="aw-cx-cnt">${n}</sup>` : '');
      [
        ['all', '全部', 0],
        ['here', '本区', 0],
        ['unlocked', '已录', 0],
        ['chased', '增权', chasedArr.length],
        ['blacklisted', '降权', blacklistArr.length],
        ['muted', '暂退', mutedArr.length]
      ].forEach(([id, lbl, cnt]) => {
        fHtml += `<button type="button" class="aw-chip ${UI.codexFilterStatus === id ? 'aw-chip--on' : ''}" data-aw-cx-st="${id}">${lbl}${cntTag(cnt)}</button>`;
      });

      const activeTierShort = UI.codexFilterTier !== 'all' ? (TIER_SHORT[UI.codexFilterTier] || '') : '';
      const tierBtnLbl = activeTierShort ? `层级:${activeTierShort} ▾` : '层级 ▾';
      fHtml += `<button type="button" class="aw-chip ${(UI.codexFilterTier !== 'all' || UI.codexTierMenuOpen) ? 'aw-chip--on' : ''}" data-aw-cx-menu="tier" title="按天象层级筛选">${esc(tierBtnLbl)}</button>`;

      const um = poolPolicy.unlockedMode;
      const hasPrefActive = um !== 'normal' || Boolean(poolPolicy.hideSeenOnMap);
      fHtml += `<button type="button" class="aw-chip ${(hasPrefActive || UI.codexPrefMenuOpen) ? 'aw-chip--on' : ''}" data-aw-cx-menu="pref" title="展开随机池避让与预报显隐偏好">偏好 ▾</button>`;

      if (UI.codexTierMenuOpen) {
        fHtml += '<div class="aw-codex-subdrawer" data-aw-cx-drawer="tier">';
        [['all', '全部'], ['region', '大区'], ['celestial', '星穹'], ['micro', '微观'], ['mana', '魔力'], ['grace', '神恩'], ['sovereign', '尊位'], ['disaster', '灾厄']].forEach(([id, lbl]) => {
          fHtml += `<button type="button" class="aw-chip ${UI.codexFilterTier === id ? 'aw-chip--on' : ''}" data-aw-cx-tr="${id}">${lbl}</button>`;
        });
        fHtml += '</div>';
      }

      if (UI.codexPrefMenuOpen) {
        fHtml += '<div class="aw-codex-subdrawer" data-aw-cx-drawer="pref">';
        if (typeof opts.setPoolPolicy === 'function') {
          const nextUm = um === 'normal' ? 'downweight' : (um === 'downweight' ? 'mute' : 'normal');
          const umLabel = um === 'mute' ? '已录池:暂退' : (um === 'downweight' ? '已录池:降权4%' : '已录池:常态');
          fHtml += `<button type="button" class="aw-chip ${um !== 'normal' ? 'aw-chip--on' : ''}" data-aw-cx-unlmode="${nextUm}" title="点击切换已收录天象的随机池策略（常态 → 降权4% → 暂退）">${umLabel}</button>`;
          fHtml += `<button type="button" class="aw-chip ${poolPolicy.hideSeenOnMap ? 'aw-chip--on' : ''}" data-aw-cx-hideseen="1" title="开启后地图大区气泡不再显示已收录的非灾厄天象">${poolPolicy.hideSeenOnMap ? '预报隐已录:开' : '预报隐已录:关'}</button>`;
        }
        if ((blacklistArr.length > 0 || mutedArr.length > 0) && (typeof opts.clearBlacklist === 'function' || typeof opts.clearMutedPool === 'function')) {
          fHtml += '<button type="button" class="aw-chip" data-aw-cx-unblockall="1" title="恢复所有降权/暂退天象的正常随机权重">恢复权重</button>';
        }
        fHtml += '</div>';
      }

      shell.filterBtnsSpan.innerHTML = fHtml;

      shell.filterBtnsSpan.querySelectorAll('[data-aw-cx-st]').forEach(b => {
        b.onclick = ev => {
          ev.stopPropagation();
          UI.codexFilterStatus = b.getAttribute('data-aw-cx-st') || 'all';
          renderCodexModal(true);
        };
      });
      shell.filterBtnsSpan.querySelectorAll('[data-aw-cx-menu]').forEach(b => {
        b.onclick = ev => {
          ev.stopPropagation();
          const m = b.getAttribute('data-aw-cx-menu');
          if (m === 'tier') {
            UI.codexTierMenuOpen = !UI.codexTierMenuOpen;
            if (UI.codexTierMenuOpen) UI.codexPrefMenuOpen = false;
          } else if (m === 'pref') {
            UI.codexPrefMenuOpen = !UI.codexPrefMenuOpen;
            if (UI.codexPrefMenuOpen) UI.codexTierMenuOpen = false;
          }
          renderCodexModal(true);
        };
      });
      const unblockAllBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-unblockall]');
      if (unblockAllBtn) {
        unblockAllBtn.onclick = ev => {
          ev.stopPropagation();
          Promise.all([
            typeof opts.clearBlacklist === 'function' ? Promise.resolve(opts.clearBlacklist()) : Promise.resolve(),
            typeof opts.clearMutedPool === 'function' ? Promise.resolve(opts.clearMutedPool()) : Promise.resolve()
          ]).then(() => { renderCodexModal(true); });
        };
      }
      const cxUnlBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-unlmode]');
      if (cxUnlBtn && typeof opts.setPoolPolicy === 'function') {
        cxUnlBtn.onclick = ev => {
          ev.stopPropagation();
          const nextMode = cxUnlBtn.getAttribute('data-aw-cx-unlmode') || 'normal';
          Promise.resolve(opts.setPoolPolicy({ unlockedMode: nextMode })).then(() => { renderCodexModal(true); });
        };
      }
      const cxHideBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-hideseen]');
      if (cxHideBtn && typeof opts.setPoolPolicy === 'function') {
        cxHideBtn.onclick = ev => {
          ev.stopPropagation();
          Promise.resolve(opts.setPoolPolicy({ hideSeenOnMap: !poolPolicy.hideSeenOnMap })).then(() => { renderCodexModal(true); });
        };
      }
      shell.filterBtnsSpan.querySelectorAll('[data-aw-cx-tr]').forEach(b => {
        b.onclick = ev => {
          ev.stopPropagation();
          UI.codexFilterTier = b.getAttribute('data-aw-cx-tr') || 'all';
          UI.codexTierMenuOpen = false;
          renderCodexModal(true);
        };
      });
    }

    const prevListEl = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-codex-list') : null;
    const prevListScroll = prevListEl ? (prevListEl.scrollTop || 0) : 0;
    const curFilterSig = `${UI.codexBrowseAll}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}`;
    const shouldKeepListScroll = UI._lastCxFilterSig === curFilterSig;
    UI._lastCxFilterSig = curFilterSig;

    // 3. Update Body List + Formatted Pokedex Reader
    let bHtml = '<div class="aw-codex-list">';
    if (!filtered.length) {
      bHtml += '<div class="aw-note-muted" style="padding:12px">当前筛选条件下暂无天象条目（未启用/灰灯条目会自动隐去）。</div>';
    } else {
      filtered.forEach(e => {
        const unl = unlocked[e.name];
        const cand = candMap[e.name];
        const isBlk = blacklistSet.has(e.name);
        const isMuted = mutedSet.has(e.name);
        const isChased = chasedSet.has(e.name);
        const revealed = Boolean(unl || cand || UI.codexBrowseAll);
        const isSel = selected && selected.name === e.name;
        const itemCls = 'aw-codex-item' +
          (isSel ? ' aw-codex-item--sel' : '') +
          (cand ? (cand.isHighProb ? ' aw-codex-item--high' : ' aw-codex-item--ok') : '') +
          (!revealed ? ' aw-codex-item--locked' : '');

        const statusBadge = isMuted
          ? '<span class="aw-tag-pill" style="opacity:0.78">暂退池</span>'
          : (isBlk
            ? '<span class="aw-tag-pill" style="opacity:0.78">降权</span>'
            : (isChased
              ? '<span class="aw-tag-pill" style="border-color:rgba(217,119,6,0.55)">增权</span>'
              : (unl
                ? '<span class="aw-tag-pill">已收录</span>'
                : (cand ? `<span class="${cand.isHighProb ? 'aw-cand-pill aw-cand-pill--high' : 'aw-cand-pill'}">${cand.isHighProb ? '高概率' : '可遇'} ${cand.probPct}%</span>` : '<span class="aw-note-muted">未遇见</span>'))));
        const displayName = revealed ? e.name : `??? · 未知${TIER_NAMES[e.tier] || '天象'}`;
        bHtml += `<button type="button" class="${itemCls}" data-aw-cx-pick="${esc(e.name)}">${renderWeatherIcon(revealed ? e.iconKey : 'cloudy', UI.iconMode, 15)}<span style="flex:1;min-width:0"><b>${esc(displayName)}</b> <span class="aw-note-muted">[${esc(TIER_NAMES[e.tier] || e.tier)}]</span></span>${statusBadge}</button>`;
      });
    }
    bHtml += `</div><div class="aw-codex-reader aw-codex-reader--${esc(UI.codexTheme || 'journal')}">`;

    if (!selected) {
      bHtml += '<div class="aw-note-muted">点击左侧条目查看风物纪要与触发线索。</div>';
    } else {
      const unl = unlocked[selected.name];
      const cand = candMap[selected.name];
      const isBlkSel = blacklistSet.has(selected.name);
      const isMutedSel = mutedSet.has(selected.name);
      const isChasedSel = chasedSet.has(selected.name);
      const revealed = Boolean(unl || cand || UI.codexBrowseAll);
      const regNames = (selected.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
      const regionHint = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '') || '待探索');
      const monthHint = selected.months && selected.months.length ? `${selected.months.join('/')}月` : '全年皆可';

      const isDisasterEntry = selected.tier === 'disaster';
      const canWeightCtrl = !isDisasterEntry && (typeof opts.toggleChasePin === 'function' || typeof opts.toggleBlacklist === 'function' || typeof opts.toggleMutedPool === 'function');
      const isNormSel = !isChasedSel && !isBlkSel && !isMutedSel;
      const weightGroupHtml = canWeightCtrl
        ? `<span class="aw-weight-seg" data-aw-weight-ctrl="1">` +
            (typeof opts.toggleBlacklist === 'function' ? `<button type="button" class="aw-seg-btn ${isBlkSel ? 'aw-seg-btn--on' : ''}" data-aw-cx-blk="${esc(selected.name)}" title="压低随机权重至极低频（约 4%）">降权</button>` : '') +
            `<button type="button" class="aw-seg-btn ${isNormSel ? 'aw-seg-btn--on' : ''}" data-aw-cx-norm="${esc(selected.name)}" title="恢复默认随机权重与随机池状态">常态</button>` +
            (typeof opts.toggleChasePin === 'function' ? `<button type="button" class="aw-seg-btn ${isChasedSel ? 'aw-seg-btn--on' : ''}" data-aw-cx-chase="${esc(selected.name)}" title="提高此天象随机权重（4倍权重）">增权</button>` : '') +
            (typeof opts.toggleMutedPool === 'function' ? `<span class="aw-seg-div"></span><button type="button" class="aw-seg-btn ${isMutedSel ? 'aw-seg-btn--mute-on' : ''}" data-aw-cx-mute="${esc(selected.name)}" title="暂时退出随机池（图鉴仍完整保留）">${isMutedSel ? '已退' : '暂退'}</button>` : '') +
          `</span>`
        : '';

      const radar = evaluateEntryRadar(selected, snap, { isBlacklisted: isBlkSel });
      let radarHtml = '';
      if (radar) {
        const axList = [radar.axes.temp, radar.axes.moist, radar.axes.magic];
        const compactProb = radar.probPct > 0 ? `概率 ${radar.probPct}%` : '暂未就绪 (0%)';
        radarHtml += `<button type="button" class="aw-radar-toggle" data-aw-cx-radartog="1" title="点击展开/收起实时三维天气运算与概率提升建议">
          <span><b>◎ 天象雷达</b> · ${esc(radar.regionName)} · ${esc(compactProb)} · 三维契合 ${radar.syncPct}%</span>
          <span class="aw-note-muted">${UI.codexRadarExpanded ? '收起雷达 ▾' : '展开三维演算 ▸'}</span>
        </button>`;
        if (UI.codexRadarExpanded) {
          // Precision 3-axis equilateral radar SVG (top: 寒暑, bottom-right: 水汽, bottom-left: 魔力)
          const cx = 62; const cy = 62; const R = 42;
          const angs = [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6];
          const ptAt = (idx, ratio) => {
            const rr = R * Math.max(0.08, Math.min(1, ratio));
            return `${(cx + Math.cos(angs[idx]) * rr).toFixed(1)},${(cy + Math.sin(angs[idx]) * rr).toFixed(1)}`;
          };
          const rings = [0.25, 0.5, 0.75, 1].map(k =>
            `<polygon points="${angs.map((_, i) => ptAt(i, k)).join(' ')}" fill="none" stroke="currentColor" stroke-opacity="0.18" stroke-dasharray="${k < 1 ? '2,2' : ''}" stroke-width="1"/>`
          ).join('');
          const axisLines = angs.map((_, i) =>
            `<line x1="${cx}" y1="${cy}" x2="${ptAt(i, 1).split(',')[0]}" y2="${ptAt(i, 1).split(',')[1]}" stroke="currentColor" stroke-opacity="0.22" stroke-width="1"/>`
          ).join('');
          const curPoly = `<polygon points="${axList.map((a, i) => ptAt(i, (a.current || 0) / 100)).join(' ')}" fill="var(--theme-primary-bg, #8b3a2b)" fill-opacity="0.22" stroke="var(--theme-primary-bg, #8b3a2b)" stroke-width="1.6"/>`;
          const tgtPoly = `<polygon points="${axList.map((a, i) => ptAt(i, ((a.min + a.max) / 2) / 100)).join(' ')}" fill="none" stroke="#2f6f4e" stroke-dasharray="3,2" stroke-width="1.2"/>`;
          const curDots = axList.map((a, i) => {
            const [px, py] = ptAt(i, (a.current || 0) / 100).split(',');
            return `<circle cx="${px}" cy="${py}" r="2.7" fill="${a.ok ? '#2f6f4e' : '#b45309'}"/>`;
          }).join('');
          const radarSvg = `<svg viewBox="0 0 124 124" width="120" height="120" style="display:block;color:var(--theme-text-primary,#2b2015)">
            ${rings}${axisLines}${tgtPoly}${curPoly}${curDots}
            <text x="62" y="13" text-anchor="middle" font-size="9" fill="currentColor">寒暑 ${radar.axes.temp.current}</text>
            <text x="108" y="96" text-anchor="middle" font-size="9" fill="currentColor">水汽 ${radar.axes.moist.current}</text>
            <text x="16" y="96" text-anchor="middle" font-size="9" fill="currentColor">魔力 ${radar.axes.magic.current}</text>
          </svg>`;

          const axRows = axList.map(a =>
            `<div class="aw-radar-ax">
              <span>${esc(a.label)}</span>
              <div class="aw-axis-track"><div class="aw-axis-fill" style="width:${a.current}%;background:${a.ok ? '#2f6f4e' : '#b45309'}"></div></div>
              <span class="aw-note-muted">${a.current} / ${esc(a.targetText)} ${a.ok ? '✓' : '△'}</span>
            </div>`
          ).join('');
          const gatePills = radar.gates.map(g =>
            `<span class="aw-lore-chip" style="opacity:${g.ok ? '1' : '0.55'}">${g.ok ? '✓' : '✕'} ${esc(g.label)}</span>`
          ).join('');
          const tipsHtml = radar.tips.map(tp => `<li>${esc(tp)}</li>`).join('');
          const formulaTxt = radar.inCandidatePool
            ? `P ≈ 池门控 × (权重 ${radar.weight} / 池总权 ${radar.totalWeight}) = ${radar.probPct}%（并发 ${radar.poolCount} 项）`
            : `P = 0%（实时天象：${radar.baseLabel} · 需先满足下方绿灯门槛与三维区间）`;

          radarHtml += `<div class="aw-radar-panel aw-radar-panel--${esc(UI.codexTheme || 'journal')}" data-aw-cx-radarpanel="1">
            <div class="aw-radar-formula">${esc(formulaTxt)}</div>
            <div class="aw-radar-grid">
              <div style="display:flex;flex-direction:column;align-items:center;gap:2px">${radarSvg}<span class="aw-note-muted" style="font-size:9.5px">实线=当前 · 虚线=目标中值</span></div>
              <div style="display:flex;flex-direction:column;gap:5px">
                <div>${gatePills}</div>
                ${axRows}
              </div>
            </div>
            <div style="border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);padding-top:5px">
              <div class="aw-lore-lbl" style="margin-bottom:2px">如何提高触发概率</div>
              <ul class="aw-radar-tips">${tipsHtml}</ul>
            </div>
          </div>`;
        }
      }

      if (!revealed) {
        bHtml += `<div class="aw-card-title">${renderWeatherIcon('cloudy', UI.iconMode, 18)}<span>??? · 未知${esc(TIER_NAMES[selected.tier] || '天象')}</span><span style="margin-left:auto">${weightGroupHtml}</span></div>`;
        bHtml += radarHtml;
        bHtml += `<div class="aw-lore-meta">
          <div><span class="aw-lore-chip">出没大区</span><span>${esc(regionHint)}</span></div>
          <div><span class="aw-lore-chip">时令窗口</span><span>${esc(monthHint)}</span></div>
        </div>`;
        bHtml += '<div class="aw-lore-hook"><div class="aw-lore-lbl">探索提示</div><div class="aw-lore-txt">在对应地带满足气象与时令条件、或身处高概率感应区即可自然点亮并收录本条目；也可点右上「隐藏」切至「全览」直接查阅。</div></div>';
      } else {
        bHtml += `<div class="aw-card-title">${renderWeatherIcon(selected.iconKey, UI.iconMode, 18)}<span>${esc(selected.name)}</span><span class="aw-tag-pill">${esc(TIER_NAMES[selected.tier] || selected.tier)}</span><span style="margin-left:auto;display:inline-flex;gap:5px;flex-wrap:wrap">${weightGroupHtml}</span></div>`;
        if (unl) {
          bHtml += `<div class="aw-note-muted" style="margin-top:4px">★ 首次收录：${esc(unl.firstAt || '本存档')} · ${esc(unl.region || '阿斯塔利亚')}</div>`;
        } else if (cand) {
          bHtml += `<div class="aw-special-box" style="margin-top:6px"><b>${cand.isHighProb ? '◎ 高概率感应就绪' : '◌ 当前地区可触发'}</b>：此刻在「${esc(curReg.shortName)}」的数学触发概率约为 <b>${cand.probPct}%</b>${cand.isChased ? '（✦ 含你的主动寻象共鸣加成）' : ''}。</div>`;
        }
        bHtml += radarHtml;
        bHtml += `<div class="aw-note-muted" style="margin-top:6px">收录范围：${esc(regionHint)} ｜ 时令窗口：${esc(monthHint)}</div>`;
        if (selected.imageUrl) {
          bHtml += `<div class="aw-codex-img-wrap" data-aw-cx-img-wrap="1" title="点击查看大图"><img class="aw-codex-img" src="${esc(selected.imageUrl)}" alt="${esc(selected.name)}" loading="lazy" data-aw-cx-img="1"></div>`;
        }
        bHtml += formatLoreSections(selected.content, selected.name, selected.summary, UI.codexTheme);
      }
    }
    bHtml += '</div>';

    shell.bodyDiv.innerHTML = bHtml;
    const nextListEl = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-codex-list') : null;
    if (nextListEl && shouldKeepListScroll && prevListScroll > 0) {
      nextListEl.scrollTop = prevListScroll;
    }
    const chaseBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-chase]') : null;
    if (chaseBtn && typeof opts.toggleChasePin === 'function') {
      chaseBtn.onclick = ev => {
        ev.stopPropagation();
        const nm = chaseBtn.getAttribute('data-aw-cx-chase') || '';
        if (nm) Promise.resolve(opts.toggleChasePin(nm, '__all__')).then(() => { renderCodexModal(true); });
      };
    }
    const blkBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-blk]') : null;
    if (blkBtn && typeof opts.toggleBlacklist === 'function') {
      blkBtn.onclick = ev => {
        ev.stopPropagation();
        const nm = blkBtn.getAttribute('data-aw-cx-blk') || '';
        if (!nm) return;
        const tasks = [Promise.resolve(opts.toggleBlacklist(nm))];
        if (selected && chasedSet.has(nm) && !blacklistSet.has(nm) && typeof opts.toggleChasePin === 'function') {
          tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
        }
        Promise.all(tasks).then(() => { renderCodexModal(true); });
      };
    }
    const normBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-norm]') : null;
    if (normBtn) {
      normBtn.onclick = ev => {
        ev.stopPropagation();
        const nm = normBtn.getAttribute('data-aw-cx-norm') || '';
        if (!nm) return;
        const tasks = [];
        if (chasedSet.has(nm) && typeof opts.toggleChasePin === 'function') tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
        if (blacklistSet.has(nm) && typeof opts.toggleBlacklist === 'function') tasks.push(Promise.resolve(opts.toggleBlacklist(nm)));
        if (mutedSet.has(nm) && typeof opts.toggleMutedPool === 'function') tasks.push(Promise.resolve(opts.toggleMutedPool(nm)));
        if (tasks.length) Promise.all(tasks).then(() => { renderCodexModal(true); });
      };
    }
    const muteBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-mute]') : null;
    if (muteBtn && typeof opts.toggleMutedPool === 'function') {
      muteBtn.onclick = ev => {
        ev.stopPropagation();
        const nm = muteBtn.getAttribute('data-aw-cx-mute') || '';
        if (!nm) return;
        const tasks = [Promise.resolve(opts.toggleMutedPool(nm))];
        if (selected && chasedSet.has(nm) && !mutedSet.has(nm) && typeof opts.toggleChasePin === 'function') {
          tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
        }
        Promise.all(tasks).then(() => { renderCodexModal(true); });
      };
    }
    const radarTogBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-radartog]') : null;
    if (radarTogBtn) {
      radarTogBtn.onclick = ev => {
        ev.stopPropagation();
        UI.codexRadarExpanded = !UI.codexRadarExpanded;
        renderCodexModal(true);
      };
    }
    const cxImg = shell.bodyDiv.querySelector('[data-aw-cx-img]');
    const cxImgWrap = shell.bodyDiv.querySelector('[data-aw-cx-img-wrap]');
    if (cxImg) {
      cxImg.onerror = () => {
        if (cxImgWrap && typeof cxImgWrap.remove === 'function') cxImgWrap.remove();
        else if (cxImgWrap && cxImgWrap.style) cxImgWrap.style.display = 'none';
      };
    }
    if (cxImgWrap && selected && selected.imageUrl) {
      cxImgWrap.onclick = ev => {
        ev.stopPropagation();
        openImageLightbox(UI.doc, selected.imageUrl, selected.name, TIER_NAMES[selected.tier] || selected.tier);
      };
    }
    shell.bodyDiv.querySelectorAll('[data-aw-cx-pick]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        UI.codexSelectedName = b.getAttribute('data-aw-cx-pick') || '';
        renderCodexModal(true);
      };
    });
  }

  const SUBREG_CLIMATE_TINT = {
    clear: 'linear-gradient(135deg, rgba(245, 158, 11, 0.14), transparent 72%)',
    partly: 'linear-gradient(135deg, rgba(217, 119, 6, 0.10), transparent 72%)',
    cloudy: 'linear-gradient(135deg, rgba(100, 116, 139, 0.14), transparent 72%)',
    rain: 'linear-gradient(135deg, rgba(59, 130, 246, 0.15), transparent 72%)',
    thunder: 'linear-gradient(135deg, rgba(99, 102, 241, 0.17), transparent 72%)',
    snow: 'linear-gradient(135deg, rgba(147, 197, 253, 0.18), transparent 72%)',
    mist: 'linear-gradient(135deg, rgba(45, 212, 191, 0.13), transparent 72%)',
    wind: 'linear-gradient(135deg, rgba(16, 185, 129, 0.13), transparent 72%)',
    sand_heat: 'linear-gradient(135deg, rgba(234, 88, 12, 0.16), transparent 72%)'
  };

  function renderSubRegionPop(forceRebuild) {
    const pop = UI.subRegPop;
    const snap = UI.snapshot;
    if (!pop) return;
    if ((!editingTarget('subreg') && (!UI.modMapView || !UI.forecastMode || !UI.subRegOpen)) || !snap || !snap.regions) {
      pop.style.display = 'none';
      return;
    }
    pop.style.display = 'flex';
    applyCardSizing();
    const targetRid = (UI.subRegRegionId && snap.regions[UI.subRegRegionId])
      ? UI.subRegRegionId
      : ((snap.location && snap.location.regionId) || 'augustium');
    UI.subRegRegionId = targetRid;
    const regObj = snap.regions[targetRid] || snap.currentRegion;
    const computedFallback = typeof opts.getRegionSubRegions === 'function'
      ? (opts.getRegionSubRegions(targetRid, snap) || [])
      : computeRegionSubRegions(targetRid, {
        seed: snap.seed || 'astaria-default',
        time: snap.time,
        eternalNight: snap.eternalNight,
        disasters: snap.disasters,
        loreCatalog: typeof opts.getCatalog === 'function' ? opts.getCatalog() : { enabled: [], byName: {}, enabledByTier: {} },
        locInfo: snap.location,
        globalNames: (snap.globalPhenomena || []).map(g => g.name)
      });
    const fallbackById = {};
    computedFallback.forEach(s => { if (s && s.id) fallbackById[s.id] = s; });

    const subRows = (regObj && Array.isArray(regObj.subRegions) && regObj.subRegions.length)
      ? regObj.subRegions.map(sr => {
        const fb = fallbackById[sr.id] || {};
        return Object.assign({}, fb, sr, {
          notes: sr.notes || fb.notes || '',
          tempLabel: sr.tempLabel || fb.tempLabel || '',
          moistLabel: sr.moistLabel || fb.moistLabel || '',
          magicLabel: sr.magicLabel || fb.magicLabel || '平稳',
          axes: sr.axes || fb.axes || null
        });
      })
      : computedFallback;

    const headIconKey = regObj ? ((regObj.special && !regObj.special.isGlobalBanner) ? regObj.special.icon : (regObj.base ? regObj.base.icon : 'partly')) : 'partly';
    if (pop.style && typeof pop.style.setProperty === 'function') {
      pop.style.setProperty('--aw-sub-head-bg', SUBREG_CLIMATE_TINT[headIconKey] || SUBREG_CLIMATE_TINT.partly);
    }

    const key = `${targetRid}|${UI.msgId}|${UI.iconMode}|${subRows.map(s => `${s.id}:${s.base && s.base.label}:${s.special && s.special.name}:${s.isHere}:${Boolean(s.notes)}`).join(',')}`;
    if (!forceRebuild && pop._awKey === key) return;
    pop._awKey = key;

    const tabsHtml = REGIONS.map(r =>
      `<button type="button" class="aw-chip ${r.id === targetRid ? 'aw-chip--on' : ''}" data-aw-sr-tab="${esc(r.id)}">${esc(r.shortName)}</button>`
    ).join('');

    const rowsHtml = subRows.length
      ? subRows.map(sr => {
        const hasSp = sr.special && !sr.special.isGlobalBanner;
        const iconKey = hasSp ? (sr.special.icon || (sr.base ? sr.base.icon : 'partly')) : (sr.base ? sr.base.icon : 'partly');
        const spPill = hasSp
          ? `<button type="button" class="aw-chip aw-chip--on" data-aw-sr-codex="${esc(sr.special.name)}" style="font-size:10px;padding:1px 6px">${esc(sr.special.name)}</button>`
          : '';
        const tVal = sr.axes && isFinite(Number(sr.axes.effectiveTemp)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveTemp))) : null;
        const mVal = sr.axes && isFinite(Number(sr.axes.effectiveMoist)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveMoist))) : null;
        const aVal = sr.axes && isFinite(Number(sr.axes.effectiveMagic)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveMagic))) : null;
        const barsHtml = (tVal != null && mVal != null && aVal != null)
          ? `<div class="aw-subreg-bars">
              <span class="aw-subreg-bar-item"><span>寒暑 ${esc(sr.tempLabel || tVal)}</span><span class="aw-subreg-bar-track"><span class="aw-subreg-bar-fill aw-subreg-bar-fill--temp" style="width:${tVal}%"></span></span></span>
              <span class="aw-subreg-bar-item"><span>水汽 ${esc(sr.moistLabel || mVal)}</span><span class="aw-subreg-bar-track"><span class="aw-subreg-bar-fill aw-subreg-bar-fill--moist" style="width:${mVal}%"></span></span></span>
              <span class="aw-subreg-bar-item"><span>魔力 ${esc(sr.magicLabel || aVal)}</span><span class="aw-subreg-bar-track"><span class="aw-subreg-bar-fill aw-subreg-bar-fill--magic" style="width:${aVal}%"></span></span></span>
            </div>`
          : `<div class="aw-subreg-bars"><span>${esc([sr.tempLabel, sr.moistLabel].filter(Boolean).join(' · ') || '常态气象')}</span></div>`;
        return `<div class="aw-subreg-row ${hasSp ? 'aw-subreg-row--special' : ''} ${sr.isHere ? 'aw-subreg-row--here' : ''}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span style="display:inline-flex;align-items:center;gap:5px;font-weight:700;min-width:0">${renderWeatherIcon(iconKey, UI.iconMode, 14)}<span>${esc(sr.name)}</span>${sr.isHere ? '<span class="aw-tag-pill">当前</span>' : ''}</span>
            <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">${spPill}<span style="font-weight:700">${esc(sr.base ? sr.base.label : '')}</span></span>
          </div>
          ${sr.notes ? `<div class="aw-note-muted" style="font-size:10px;line-height:1.42">${esc(sr.notes)}</div>` : ''}
          ${barsHtml}
        </div>`;
      }).join('')
      : '<div class="aw-note-muted" style="padding:10px">暂无子区数据</div>';

    pop.innerHTML = `<div class="aw-subreg-head">
        <span style="display:inline-flex;align-items:center;gap:5px;font-weight:800;font-size:12px">${renderWeatherIcon(headIconKey, UI.iconMode, 15)}<span>子区天气预报 · ${esc((regObj && regObj.shortName) || '')}</span></span>
        <button type="button" class="aw-close-btn" data-aw-sr-close="1">×</button>
      </div>
      <div class="aw-subreg-tabs">${tabsHtml}</div>
      <div class="aw-subreg-list">${rowsHtml}</div>
      ${cornerGripHtml('subreg')}`;
    bindWindowScaleGrip(pop, 'subreg');
    const closeBtn = pop.querySelector('[data-aw-sr-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegOpen = false;
        renderAll(true);
      };
    }
    pop.querySelectorAll('[data-aw-sr-tab]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegRegionId = btn.getAttribute('data-aw-sr-tab') || targetRid;
        renderSubRegionPop(true);
      };
    });
    pop.querySelectorAll('[data-aw-sr-codex]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-sr-codex') || '';
        closeOtherPanels('codex');
        UI.codexOpen = true;
        renderAll(true);
      };
    });
  }

  const layoutTargets = {
    toolbar: ['toolbar', '工具栏'], astro: ['astroBar', '星穹 / 共鸣'], detail: ['detailCard', '地区详情'],
    subreg: ['subRegPop', '子区'], settings: ['settingsPop', '调节'], modules: ['modulesPop', '总控']
  };

  function clampUnit(value) {
    return Math.max(0, Math.min(1, value));
  }

  function editingTarget(key) {
    return UI.hudEditMode && UI.hudEditTarget === key;
  }

  function localRect(el, anchor) {
    const rect = el.getBoundingClientRect();
    const parent = anchor.getBoundingClientRect();
    const xScale = parent.width / anchor.offsetWidth || 1;
    const yScale = parent.height / anchor.offsetHeight || 1;
    return {
      x: (rect.left - parent.left) / xScale - (anchor.clientLeft || 0),
      y: (rect.top - parent.top) / yScale - (anchor.clientTop || 0),
      w: rect.width / xScale, h: rect.height / yScale, xScale, yScale
    };
  }

  function applyHudLayout() {
    const anchor = UI.toolbar && UI.toolbar.parentElement;
    if (!anchor || !anchor.getBoundingClientRect) return;
    for (const key of ['toolbar', 'astro', 'detail']) {
      const el = UI[layoutTargets[key][0]];
      if (!el) continue;
      const pos = UI.hudPos[key];
      const moved = pos && Number.isFinite(pos.x);
      const preferredScale = pos && pos.scale || 1;
      let scale = preferredScale;
      if (preferredScale > 1 && el.offsetWidth && el.offsetHeight && anchor.clientWidth && anchor.clientHeight) {
        scale = Math.min(preferredScale, Math.max(1, Math.min(
          (anchor.clientWidth - 20) / el.offsetWidth, (anchor.clientHeight - 20) / el.offsetHeight
        )));
      }
      el.style.transform = scale === 1 ? '' : `scale(${scale})`;
      el.style.transformOrigin = moved ? 'top left' : key === 'astro' ? 'bottom left' : 'top right';
      el.style.left = el.style.top = el.style.right = el.style.bottom = '';
      if (key !== 'detail') el.style.width = moved ? 'max-content' : '';
      if (moved && el.getBoundingClientRect) {
        el.style.right = el.style.bottom = 'auto';
        el.style.left = el.style.top = '0px';
        const rect = localRect(el, anchor);
        el.style.left = `${pos.x * Math.max(0, anchor.clientWidth - rect.w)}px`;
        el.style.top = `${pos.y * layoutTravelY(anchor, key, rect.h)}px`;
      }
    }
    const toolbar = UI.hudPos.toolbar;
    const customToolbar = toolbar && (Number.isFinite(toolbar.x) || toolbar.scale !== undefined && toolbar.scale !== 1);
    const rect = customToolbar ? localRect(UI.toolbar, anchor) : null;
    for (const key of ['subreg', 'settings', 'modules']) {
      const el = UI[layoutTargets[key][0]];
      if (!el) continue;
      const width = anchor.clientWidth;
      const height = anchor.clientHeight;
      const below = rect && rect.y + rect.h + 5;
      const rightEdge = rect && Math.max(Math.min(160, width - 8), Math.min(width - 8, rect.x + rect.w));
      el.style.right = rect ? `${width - rightEdge}px` : '';
      el.style.top = rect ? `${below}px` : '';
      if (el.style.setProperty) {
        el.style.setProperty('--aw-window-room-x', rect ? `${Math.max(0, rightEdge - 5)}px` : '');
        el.style.setProperty('--aw-window-room-y', rect ? `${Math.max(0, height - below - 5)}px` : '');
      }
    }
  }

  function layoutTravelY(anchor, key, height) {
    const reserve = key === 'toolbar' ? Math.min(165, anchor.clientHeight * 0.48) : 0;
    return Math.max(0, anchor.clientHeight - height - reserve);
  }

  function resetHudLayout(ev) {
    ev.stopPropagation();
    if (UI.dragCleanup) UI.dragCleanup();
    UI.hudPos = {};
    for (const key of Object.keys(UI.windowScales)) UI.windowScales[key] = 1;
    UI.cardWidth = 350;
    UI.cardMaxHeightPct = 76;
    savePrefs();
    applyCardSizing();
    applyHudLayout();
    updateHudOutline();
  }

  function startHudEdit(ev) {
    ev.stopPropagation();
    if (!UI.toolbar || !UI.toolbar.parentElement || !UI.doc) return;
    closeOtherPanels('none');
    UI.hudEditMode = true;
    UI.hudEditTarget = 'toolbar';
    renderAll(true);
  }

  function updateHudOutline() {
    const editor = UI.hudEditor;
    if (!editor) return;
    const outline = editor.querySelector('.aw-layout-outline');
    const el = UI[layoutTargets[UI.hudEditTarget][0]];
    const anchor = editor.parentElement;
    if (!outline || !el || !anchor || !el.getBoundingClientRect) return;
    const rect = localRect(el, anchor);
    const target = UI.hudEditTarget;
    const moved = Number.isFinite(UI.hudPos[target]?.x);
    const direction = target in UI.windowScales || (!moved && target !== 'astro') ? 'sw' : moved ? 'se' : 'ne';
    const handle = editor.querySelector('[data-aw-layout-scale]');
    if (handle) {
      handle.setAttribute('data-direction', direction);
      handle.textContent = {sw: '↙', se: '↘', ne: '↗'}[direction];
    }
    const bar = editor.querySelector('#__aw_hud_edit_bar__');
    if (bar) {
      const dockBottom = rect.y < (bar.offsetHeight || 60) + 10;
      bar.style.top = dockBottom ? 'auto' : '';
      bar.style.bottom = dockBottom ? '6px' : '';
    }
    outline.style.left = `${rect.w ? rect.x : 12}px`;
    outline.style.top = `${rect.h ? rect.y : 70}px`;
    outline.style.width = `${rect.w || 130}px`;
    outline.style.height = `${rect.h || 38}px`;
  }

  function beginHudGesture(ev, resize) {
    if (ev.isPrimary === false || (ev.button != null && ev.button !== 0)) return;
    ev.stopPropagation();
    if (ev.preventDefault) ev.preventDefault();
    if (UI.dragCleanup) UI.dragCleanup();
    const doc = UI.doc;
    const target = UI.hudEditTarget;
    const corner = target in UI.windowScales;
    const key = corner && !resize ? 'toolbar' : target;
    const el = UI[layoutTargets[key][0]];
    const anchor = UI.hudEditor.parentElement;
    if (!el || !anchor || !el.getBoundingClientRect) return;
    let rect = localRect(el, anchor);
    if (!rect.w || !rect.h) {
      const outline = UI.hudEditor.querySelector('.aw-layout-outline');
      if (outline?.getBoundingClientRect) rect = localRect(outline, anchor);
    }
    const scale = corner && resize ? UI.windowScales[target] : UI.hudPos[key]?.scale || 1;
    const { clientX, clientY, pointerId } = ev;
    const onMove = move => {
      if (move.pointerId !== pointerId) return;
      move.stopPropagation();
      const dx = (move.clientX - clientX) / rect.xScale;
      const dy = (move.clientY - clientY) / rect.yScale;
      if (Math.abs(dx) + Math.abs(dy) < 2 && !changed) return;
      changed = true;
      if (resize) {
        const positioned = Number.isFinite(UI.hudPos[key]?.x);
        const growX = corner || (!positioned && key !== 'astro') ? -dx : dx;
        const growY = !positioned && key === 'astro' ? -dy : dy;
        const next = clampWindowScale(scale + (growX + growY) / 440);
        if (corner) UI.windowScales[target] = next;
        else UI.hudPos[key] = { ...UI.hudPos[key], scale: next };
      } else {
        UI.hudPos[key] = {
          ...UI.hudPos[key],
          x: clampUnit((rect.x + dx) / Math.max(1, anchor.clientWidth - rect.w)),
          y: clampUnit((rect.y + dy) / Math.max(1, layoutTravelY(anchor, key, rect.h)))
        };
      }
      applyCardSizing();
      applyHudLayout();
      updateHudOutline();
    };
    let changed = false;
    const onEnd = end => { if (end.pointerId === pointerId) cleanup(); };
    const cleanup = () => {
      doc.removeEventListener('pointermove', onMove, true);
      doc.removeEventListener('pointerup', onEnd, true);
      doc.removeEventListener('pointercancel', onEnd, true);
      UI.dragCleanup = null;
      if (changed) savePrefs();
    };
    UI.dragCleanup = cleanup;
    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('pointerup', onEnd, true);
    doc.addEventListener('pointercancel', onEnd, true);
    try { ev.target?.setPointerCapture?.(pointerId); } catch (e) { /* Document listeners track the drag. */ }
  }

  function renderHudEditor() {
    if (!UI.hudEditMode) return;
    const anchor = UI.toolbar && UI.toolbar.parentElement;
    if (!anchor) return;
    if (!UI.hudEditor) {
      const editor = UI.doc.createElement('div');
      editor.id = '__aw_hud_editor__';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'click', 'dblclick'].forEach(type =>
        editor.addEventListener(type, ev => ev.stopPropagation())
      );
      anchor.appendChild(editor);
      UI.hudEditor = editor;
    }
    const editor = UI.hudEditor;
    const target = UI.hudEditTarget;
    const corner = target in UI.windowScales;
    if (editor._awTarget !== target) {
      editor._awTarget = target;
      editor.innerHTML = `<div id="__aw_hud_edit_bar__">
        ${Object.entries(layoutTargets).map(([key, [, label]]) => `<button type="button" class="aw-chip${key === target ? ' aw-chip--on' : ''}" data-aw-layout-target="${key}" aria-pressed="${key === target}">${label}</button>`).join('')}
        <span>${corner ? '拖移三窗共用锚点' : '拖框移位'} · 拖角缩放</span>
        <button type="button" class="aw-chip" data-aw-layout-reset="1">重置布局</button>
        <button type="button" class="aw-chip aw-chip--on" data-aw-layout-done="1">完成编辑</button>
      </div><div class="aw-layout-outline${corner ? ' aw-layout-outline--corner' : ''}">
        <button type="button" class="aw-layout-handle" data-aw-layout-move="1" aria-label="拖移">✥</button>
        <button type="button" class="aw-layout-handle" data-aw-layout-scale="1" aria-label="拖角缩放">${corner ? '↙' : '↘'}</button>
      </div>`;
      for (const btn of editor.querySelectorAll('[data-aw-layout-target]')) {
        btn.onclick = () => {
          if (UI.dragCleanup) UI.dragCleanup();
          UI.hudEditTarget = btn.getAttribute('data-aw-layout-target');
          renderAll(true);
        };
      }
      editor.querySelector('[data-aw-layout-reset]').onclick = resetHudLayout;
      editor.querySelector('[data-aw-layout-done]').onclick = () => {
        stopHudEdit();
        renderAll(true);
      };
      editor.querySelector('.aw-layout-outline').onpointerdown = ev => beginHudGesture(ev, false);
      editor.querySelector('[data-aw-layout-scale]').onpointerdown = ev => beginHudGesture(ev, true);
    }
    updateHudOutline();
  }

  function stopHudEdit() {
    if (!UI.hudEditMode) return;
    if (UI.dragCleanup) UI.dragCleanup();
    UI.hudEditMode = false;
    if (UI.hudEditor) UI.hudEditor.remove();
    UI.hudEditor = null;
  }

  function renderAll(forceRebuild) {
    applyForecastMarkerFade();
    renderToolbar();
    renderModulesPop(Boolean(forceRebuild));
    renderSettingsPop(Boolean(forceRebuild));
    renderSubRegionPop(Boolean(forceRebuild));
    renderVeilAndBadges();
    renderAstroBar();
    renderDetailCard(Boolean(forceRebuild));
    renderCodexModal(Boolean(forceRebuild));
    applyCardSizing();
    applyHudLayout();
    renderHudEditor();
  }

  function syncNow() {
    if (!UI.doc || !UI.canvas || !UI.forecastMode) return;
    const rs = collectRefs();
    if (rs.length >= 2 && solveTransform(rs)) {
      UI.estimated = false;
      positionOverlayElements();
    } else if (estimateTransform()) {
      UI.estimated = true;
      positionOverlayElements();
    }
  }

  function attachObserver() {
    if (UI.observer) {
      try { UI.observer.disconnect(); } catch (e) { /* ignore */ }
      UI.observer = null;
    }
    const ov = UI.overlayHost, Win = UI.doc && UI.doc.defaultView;
    if (!ov || !Win || !Win.MutationObserver) return;
    UI.observer = new Win.MutationObserver(() => syncNow());
    for (const r of UI.refEls) {
      try { UI.observer.observe(r.el, { attributes: true, attributeFilter: ['style'] }); } catch (e) { /* ignore */ }
    }
    try { UI.observer.observe(ov, { childList: true }); } catch (e) { /* ignore */ }
  }

  function unmountFrom(canvas) {
    stopHudEdit();
    if (!canvas) return;
    stopFxLoop();
    if (UI.dragCleanup) UI.dragCleanup();
    try {
      canvas.querySelectorAll('#__aw_veil_svg__, #__aw_fx_canvas__').forEach(el => el.remove());
      const par = canvas.parentElement;
      if (par) {
        par.querySelectorAll('#__aw_badges__, #__aw_toolbar__, #__aw_settings_pop__, #__aw_modules_pop__, #__aw_astro_bar__, #__aw_detail_card__, #__aw_codex_modal__, #__aw_subreg_pop__').forEach(el => el.remove());
      }
      if (canvas.classList) {
        canvas.classList.remove('aw-markers-locked');
        canvas.classList.remove('aw-markers-hidden');
      }
      if (UI.overlayHost && UI.overlayHost.style) UI.overlayHost.style.pointerEvents = '';
      canvas.querySelectorAll('.openseadragon-overlay-wrapper').forEach(el => {
        if (el.dataset.awPrevOp !== undefined) {
          el.style.opacity = el.dataset.awPrevOp;
          el.style.pointerEvents = el.dataset.awPrevPe || '';
          el.style.visibility = el.dataset.awPrevVis || '';
          delete el.dataset.awPrevOp;
          delete el.dataset.awPrevPe;
          delete el.dataset.awPrevVis;
        }
      });
    } catch (e) { /* ignore */ }
  }

  function resetMap() {
    stopFxLoop();
    if (UI.observer) {
      try { UI.observer.disconnect(); } catch (e) { /* ignore */ }
      UI.observer = null;
    }
    unmountFrom(UI.canvas);
    UI.doc = null;
    UI.canvas = null;
    UI.overlayHost = null;
    UI.svg = null;
    UI.eternalVeil = null;
    UI.fxCanvas = null;
    UI.badgesHost = null;
    UI.toolbar = null;
    UI.settingsPop = null;
    UI.modulesPop = null;
    UI.astroBar = null;
    UI.detailCard = null;
    UI.codexModal = null;
    UI.subRegPop = null;
    UI.refEls = [];
    UI.badgeMap = {};
    UI.veilMap = {};
    UI.ringMap = {};
    UI.gradMap = {};
  }

  function refreshSnapshot() {
    const msgId = detectMessageId(UI.doc);
    UI.msgId = msgId;
    let snap = readWeatherForFloor(host, msgId);
    if (!snap && typeof opts.computeFallback === 'function') {
      snap = opts.computeFallback(msgId);
    }
    UI.snapshot = snap;
  }

  function tick() {
    if (UI.destroyed) return;
    try {
      if (UI.canvas && !UI.canvas.isConnected) resetMap();
      else if (UI.overlayHost && !UI.overlayHost.isConnected) resetMap();

      const m = findMap();
      if (m) {
        const remount = !UI.canvas || !UI.toolbar || m.doc !== UI.doc || m.canvas !== UI.canvas || m.overlayHost !== UI.overlayHost;
        if (remount) {
          if (m.doc !== UI.doc || m.canvas !== UI.canvas) {
            unmountFrom(UI.canvas);
            UI.svg = null;
            UI.eternalVeil = null;
            UI.fxCanvas = null;
            UI.badgesHost = null;
            UI.toolbar = null;
            UI.settingsPop = null;
            UI.modulesPop = null;
            UI.astroBar = null;
            UI.detailCard = null;
            UI.codexModal = null;
            UI.badgeMap = {};
            UI.veilMap = {};
            UI.ringMap = {};
            UI.gradMap = {};
            UI.refEls = [];
          } else if (m.overlayHost !== UI.overlayHost) {
            UI.refEls = [];
          }
          UI.doc = m.doc;
          UI.canvas = m.canvas;
          UI.overlayHost = m.overlayHost;
          refreshSnapshot();
        }
      }

      if (UI.doc && UI.canvas) {
        if (!UI.snapshot) refreshSnapshot();
        if (ensureLayers()) {
          if (!UI.refEls.length && UI.overlayHost) {
            setupRefs();
            if (UI.refEls.length >= 2) attachObserver();
          }
          const rs = collectRefs();
          if (rs.length >= 2 && solveTransform(rs)) {
            UI.estimated = false;
          } else {
            estimateTransform();
            UI.estimated = true;
          }
          renderAll(false);
        }
      }
    } catch (e) {
      if (typeof opts.onWarn === 'function') opts.onWarn(e);
    }
    UI.mountedTimer = setTimeout(tick, UI.forecastMode && !UI.refEls.length ? 300 : 850);
  }

  function start() {
    loadPrefs();
    tick();
  }

  function notifyUpdated() {
    if (UI.doc && UI.canvas) {
      refreshSnapshot();
      renderAll(true);
    }
  }

  function destroy() {
    UI.destroyed = true;
    clearCreaturePeek();
    dismissCreatureFragmentConfirm();
    revalidateCreatureCodexLightbox(null, true);
    stopFxLoop();
    if (UI.mountedTimer) clearTimeout(UI.mountedTimer);
    if (UI.changelogModal && typeof UI.changelogModal.remove === 'function') UI.changelogModal.remove();
    UI.changelogModal = null;
    resetMap();
  }

  function openCodexForTerm(termName, domain) {
    closeOtherPanels('codex');
    const name = String(termName || '');
    UI.codexDomain = domain === 'creature' && typeof opts.getCreatureState === 'function' ? 'creature' : 'weather';
    if (UI.codexDomain === 'creature') {
      Object.assign(UI.creatureCodex, { category: 'all', level: 'all', status: 'all', search: '', selected: name });
    } else {
      UI.codexSelectedName = name;
    }
    UI.codexOpen = true;
    UI.codexDevOpen = false;
    UI.codexCovenantOpen = false;
    renderAll(true);
    return true;
  }

  return {
    UI,
    start,
    notifyUpdated,
    renderModulesPop,
    renderAstroBar,
    renderAll,
    openCodexForTerm,
    closePanelsForMemo() {
      closeOtherPanels('memo');
      renderAll();
    },
    destroy,
    findMap,
    detectMessageId
  };
}

// ---- main.js ----
// Main TavernHelper Orchestrator for Astaria World Weather & Celestial Forecast
const SEED_KEY = 'astaria_weather_seed';
const CREATURE_ENABLED_KEY = '__astaria_creature_enabled__';
const CREATURE_MODES_KEY = '__astaria_creature_pool_modes__';
const CREATURE_MUTED_KEY = '__astaria_creature_muted__';
const ETERNAL_MODE_KEY = 'astaria_weather_eternal_mode';
const AUTO_RELOAD_VER_KEY = '__astaria_weather_auto_reloaded_ver__';
const CDN_CFG_KEY = '__astaria_weather_cdn_cfg__';
const SCRIPT_VERSION = '1.5.5';
const DEFAULT_CDN_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';
const JSDELIVR_HOSTS = ['cdn.jsdelivr.net', 'testingcf.jsdelivr.net'];
const EXTENDED_JSDELIVR_HOSTS = ['testingcf.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'cdn.jsdelivr.net'];

function getStorageSafe(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    if (h.top && h.top.localStorage && typeof h.top.localStorage.getItem === 'function') return h.top.localStorage;
  } catch (e) { /* ignore */ }
  try {
    if (h.localStorage && typeof h.localStorage.getItem === 'function') return h.localStorage;
  } catch (e) { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') return localStorage;
  } catch (e) { /* ignore */ }
  return null;
}

function getDefaultBundleFile() {
  return (typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev')
    ? 'dist/astaria-weather.dev.bundle.js'
    : 'dist/astaria-weather.bundle.js';
}

function normalizeCdnRepo(raw) {
  let s = String(raw || '').trim()
    .replace(/^https?:\/\/(?:github\.com|raw\.githubusercontent\.com|cdn\.jsdelivr\.net\/gh|testingcf\.jsdelivr\.net\/gh|fastly\.jsdelivr\.net\/gh|gcore\.jsdelivr\.net\/gh)\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .split('@')[0]
    .split(/[?#]/)[0];
  const parts = s.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return parts[0] + '/' + parts[1].replace(/\.git$/i, '');
  }
  return s;
}

function normalizeCdnRef(ver) {
  const v = String(ver || '').trim();
  if (!v) return 'v' + SCRIPT_VERSION;
  if (/^(main|master|latest)$/i.test(v)) return v.toLowerCase() === 'latest' ? 'main' : v;
  return v.startsWith('v') ? v : ('v' + v);
}

function loadCdnConfig(host) {
  const def = {
    enabled: false,
    repo: (host && host.__ASTARIA_DEFAULT_CDN_REPO__) ? normalizeCdnRepo(host.__ASTARIA_DEFAULT_CDN_REPO__) : DEFAULT_CDN_REPO,
    targetVersion: SCRIPT_VERSION,
    filePath: getDefaultBundleFile()
  };
  try {
    const st = getStorageSafe(host);
    if (!st) return def;
    const raw = st.getItem(CDN_CFG_KEY);
    if (!raw) return def;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return def;
    return {
      enabled: Boolean(obj.enabled),
      repo: obj.customRepo ? (normalizeCdnRepo(obj.repo || def.repo) || DEFAULT_CDN_REPO) : DEFAULT_CDN_REPO,
      customRepo: Boolean(obj.customRepo),
      targetVersion: String(obj.targetVersion || def.targetVersion).trim() || def.targetVersion,
      filePath: String(obj.filePath || def.filePath).replace(/^\/+/, '') || def.filePath
    };
  } catch (e) {
    return def;
  }
}

function saveCdnConfig(host, patch) {
  const prev = loadCdnConfig(host);
  const next = Object.assign({}, prev, patch || {});
  next.repo = normalizeCdnRepo(next.repo || DEFAULT_CDN_REPO) || DEFAULT_CDN_REPO;
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'repo')) {
    next.customRepo = next.repo !== DEFAULT_CDN_REPO;
  } else {
    next.customRepo = Boolean(prev.customRepo && next.repo !== DEFAULT_CDN_REPO);
  }
  next.targetVersion = String(next.targetVersion || SCRIPT_VERSION).trim() || SCRIPT_VERSION;
  next.filePath = String(next.filePath || getDefaultBundleFile()).replace(/^\/+/, '');
  try {
    const st = getStorageSafe(host);
    if (st && typeof st.setItem === 'function') {
      st.setItem(CDN_CFG_KEY, JSON.stringify(next));
    }
  } catch (e) { /* ignore */ }
  return next;
}

function buildJsdelivrUrls(cfg) {
  const repo = normalizeCdnRepo((cfg && cfg.repo) || DEFAULT_CDN_REPO);
  if (!repo || !repo.includes('/')) return [];
  const ref = normalizeCdnRef(cfg && cfg.targetVersion);
  const filePath = String((cfg && cfg.filePath) || getDefaultBundleFile()).replace(/^\/+/, '');
  return JSDELIVR_HOSTS.map(domain => `https://${domain}/gh/${repo}@${ref}/${filePath}`);
}

async function fetchAndRunCdnBundle(host, cfg, opts) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const TOP = (() => { try { return h.top || h; } catch (e) { return h; } })();
  const o = opts || {};
  const urls = buildJsdelivrUrls(cfg);
  if (!urls.length) return { ok: false, reason: 'invalid_repo', message: '未配置有效的 GitHub 仓库（格式：用户名/仓库名）' };

  const fetcher = o.fetcher || h.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (typeof fetcher !== 'function') return { ok: false, reason: 'no_fetch', message: '当前环境不支持 fetch 网络请求' };

  // Build candidate URLs: primary Tag dist/*.bundle.js first, then main branch bundle / root JSON exports
  const repo = normalizeCdnRepo((cfg && cfg.repo) || DEFAULT_CDN_REPO);
  const rawVer = String((cfg && cfg.targetVersion) || SCRIPT_VERSION).trim();
  const cleanVer = rawVer.replace(/^v/i, '');
  const dottedVer = /^\d+\.\d+$/.test(cleanVer) ? (cleanVer + '.0') : '';
  const verVariants = Array.from(new Set([cleanVer, dottedVer].filter(Boolean)));
  const baseName = getDefaultBundleFile().replace(/^dist\//, '');
  const isDevEd = typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev';
  const edTag = isDevEd ? ' [开发版]' : '';
  const tryUrls = urls.slice();
  if (!o.fetcher && repo) {
    const altRefs = Array.from(new Set(
      [normalizeCdnRef(rawVer)]
        .concat(verVariants.flatMap(v => ['v' + v, v]))
        .concat(['main'])
        .filter(Boolean)
    ));
    const altPaths = [getDefaultBundleFile(), baseName];
    altRefs.forEach(rf => {
      altPaths.forEach(fp => {
        EXTENDED_JSDELIVR_HOSTS.forEach(dom => {
          const u = `https://${dom}/gh/${repo}@${rf}/${fp}`;
          if (!tryUrls.includes(u)) tryUrls.push(u);
        });
      });
    });
    if (cleanVer && !/^(main|master)$/i.test(cleanVer)) {
      const jsonCandidates = [
        `阿斯塔利亚 · 世界天象预报${edTag}.json`,
        '阿斯塔利亚 · 世界天象预报.json'
      ].concat(verVariants.flatMap(v => [
        `阿斯塔利亚 · 世界天象预报${edTag} v${v}.json`,
        `阿斯塔利亚 · 世界天象预报${edTag}v${v}.json`,
        `阿斯塔利亚 · 世界天象预报 v${v}.json`,
        `阿斯塔利亚 · 世界天象预报v${v}.json`
      ]));
      jsonCandidates.forEach(fname => {
        const encName = encodeURIComponent(fname);
        EXTENDED_JSDELIVR_HOSTS.forEach(dom => {
          const u = `https://${dom}/gh/${repo}@main/${encName}`;
          if (!tryUrls.includes(u)) tryUrls.push(u);
        });
      });
    }
  }

  logTextFloatDebug('CDN fetch', { status: 'starting', repo, targetRef: normalizeCdnRef(rawVer), candidateCount: tryUrls.length });
  let lastErr = '';
  let fetchedCode = '';
  let fetchedFrom = '';
  for (const url of tryUrls) {
    try {
      const fetchOpts = { cache: 'no-store' };
      if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        fetchOpts.signal = AbortSignal.timeout(10000);
      }
      const res = await fetcher(url, fetchOpts);
      if (!res || !res.ok) {
        lastErr = `HTTP ${(res && res.status) || 'ERR'}`;
        continue;
      }
      const ct = (res.headers && typeof res.headers.get === 'function') ? String(res.headers.get('content-type') || '') : '';
      if (ct && !/^(application|text)\/(x-)?javascript|application\/json|text\/plain/i.test(ct)) {
        lastErr = `MIME 异常(${ct})`;
        continue;
      }
      let txt = typeof res.text === 'function' ? await res.text() : '';
      if (txt && txt.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(txt);
          if (parsed && typeof parsed.content === 'string') txt = parsed.content;
        } catch (e) { /* keep raw */ }
      }
      if (!txt || txt.length < 80 || /^\s*</.test(txt)) {
        lastErr = '返回内容非有效 JS 脚本';
        continue;
      }
      fetchedCode = txt;
      fetchedFrom = url;
      break;
    } catch (e) {
      lastErr = (e && e.message) ? e.message : '网络请求失败';
    }
  }

  if (!fetchedCode) {
    logTextFloatDebug('CDN fetch', { status: 'failed', lastError: lastErr });
    return { ok: false, reason: 'fetch_failed', message: `CDN 节点拉取失败（${lastErr || '请检查仓库名与版本标签'} · ${repo}@${normalizeCdnRef(rawVer)}）` };
  }

  if (o.dryRunExecutor) {
    if (typeof TOP.__astariaWeatherTeardown === 'function') {
      try { TOP.__astariaWeatherTeardown(); } catch (e) { /* ignore */ }
    }
    TOP.__ASTARIA_CDN_BOOT_GUARD__ = normalizeCdnRef(cfg && cfg.targetVersion);
    await o.dryRunExecutor(fetchedCode, fetchedFrom);
    return { ok: true, url: fetchedFrom, message: `已热更加载 ${normalizeCdnRef(cfg && cfg.targetVersion)}（${fetchedFrom.split('/')[2]}）` };
  }

  try {
    TOP.__ASTARIA_CDN_BOOT_GUARD__ = normalizeCdnRef(cfg && cfg.targetVersion);
    if (typeof TOP.__astariaWeatherTeardown === 'function') {
      try { TOP.__astariaWeatherTeardown(); } catch (e) { /* ignore */ }
    }
    logTextFloatDebug('CDN execute', { status: 'starting', url: fetchedFrom, targetRef: TOP.__ASTARIA_CDN_BOOT_GUARD__ });
    const blob = new Blob([fetchedCode], { type: 'application/javascript;charset=utf-8' });
    const moduleUrl = URL.createObjectURL(blob);
    try {
      await import(moduleUrl);
    } catch (impErr) {
      // Fallback for WebViews whose CSP restricts blob: module imports
      logTextFloatDebug('CDN execute', { status: 'blob_import_failed_try_eval', error: impErr?.message });
      (0, eval)(fetchedCode);
    } finally {
      try { URL.revokeObjectURL(moduleUrl); } catch (e) { /* ignore */ }
    }
    logTextFloatDebug('CDN execute', { status: 'remote_script_executed', url: fetchedFrom });
    return { ok: true, url: fetchedFrom, message: `已从 jsDelivr 热更载入 ${normalizeCdnRef(cfg && cfg.targetVersion)}，无需重导脚本` };
  } catch (e) {
    TOP.__ASTARIA_CDN_BOOT_GUARD__ = '';
    logTextFloatDebug('CDN execute', { status: 'failed', url: fetchedFrom, error: e?.message });
    return { ok: false, reason: 'exec_failed', message: `脚本执行失败：${(e && e.message) || '未知错误'}` };
  }
}

function scheduleInitialAutoReload(host, opts) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const o = opts || {};
  let topW = h;
  try { if (h.top) topW = h.top; } catch (e) { topW = h; }
  const loc = (topW && topW.location) || h.location;
  if (!loc || typeof loc.reload !== 'function') {
    return { scheduled: false, reason: 'no_reload_api' };
  }
  const storage = (topW && topW.localStorage) || h.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    return { scheduled: false, reason: 'no_storage' };
  }
  const buildToken = (o.buildToken != null && String(o.buildToken))
    ? String(o.buildToken)
    : ((typeof ASTARIA_BUILD_TOKEN !== 'undefined' && ASTARIA_BUILD_TOKEN) ? String(ASTARIA_BUILD_TOKEN) : SCRIPT_VERSION);

  try {
    if (topW && topW.__ASTARIA_CDN_BOOT_GUARD__) {
      storage.setItem(AUTO_RELOAD_VER_KEY, buildToken);
      return { scheduled: false, reason: 'cdn_hot_update_in_place' };
    }
    const prevToken = storage.getItem(AUTO_RELOAD_VER_KEY);
    if (prevToken && String(prevToken).trim()) {
      if (prevToken !== buildToken) storage.setItem(AUTO_RELOAD_VER_KEY, buildToken);
      return { scheduled: false, reason: prevToken === buildToken ? 'already_reloaded' : 'in_place_upgrade' };
    }
  } catch (e) {
    return { scheduled: false, reason: 'storage_error' };
  }

  const totalSec = typeof o.seconds === 'number' && isFinite(o.seconds) ? Math.max(1, Math.round(o.seconds)) : 5;
  const stepMs = typeof o.stepMs === 'number' && isFinite(o.stepMs) ? Math.max(5, Math.round(o.stepMs)) : 1000;
  let rem = totalSec;
  let timer = null;
  let notice = null;

  const doc = (topW && topW.document) || h.document;
  const renderNotice = () => {
    if (!doc || !doc.body || typeof doc.createElement !== 'function') return;
    if (!notice) {
      notice = doc.getElementById('__aw_reload_notice__') || doc.createElement('div');
      notice.id = '__aw_reload_notice__';
      notice.style.cssText = [
        'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99995;',
        'max-width:min(520px,calc(100vw - 24px));padding:9px 14px;border-radius:10px;',
        'display:flex;align-items:center;gap:8px;flex-wrap:wrap;',
        'border:1px solid var(--theme-card-border,rgba(145,114,70,0.58));',
        'background:var(--theme-card-bg,rgba(248,241,226,0.97));',
        'color:var(--theme-text-primary,#2b2015);',
        'font:12px/1.55 "Noto Serif SC","Noto Sans SC","Microsoft YaHei",serif;',
        'box-shadow:0 10px 28px rgba(0,0,0,0.34);backdrop-filter:blur(6px);'
      ].join('');
      if (!notice.parentElement) doc.body.appendChild(notice);
    }
    notice.innerHTML = `<span style="flex:1;min-width:190px">✦ 《阿斯塔利亚 · 世界天象预报 v${SCRIPT_VERSION}》（创作者：<b>蛋黄鸟派</b>）已启用，<b>${rem} 秒</b>后将自动刷新网页以确保世界书与天象完整载入…</span>` +
      '<button type="button" data-aw-rld="now" style="padding:3px 9px;border-radius:999px;cursor:pointer;font-size:11px;font-weight:700;border:1px solid var(--theme-primary-bg,#8b3a2b);background:var(--theme-primary-bg,#8b3a2b);color:var(--theme-primary-text,#fffaf0)">立即刷新</button>' +
      '<button type="button" data-aw-rld="cancel" style="padding:3px 8px;border-radius:999px;cursor:pointer;font-size:11px;border:1px solid var(--theme-card-border,rgba(145,114,70,0.5));background:transparent;color:var(--theme-text-secondary,#5a4632)">暂不刷新</button>';
    const nowBtn = notice.querySelector ? notice.querySelector('[data-aw-rld="now"]') : null;
    if (nowBtn) nowBtn.onclick = () => doReload();
    const cancelBtn = notice.querySelector ? notice.querySelector('[data-aw-rld="cancel"]') : null;
    if (cancelBtn) cancelBtn.onclick = () => cancel();
  };

  const cleanup = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (notice && typeof notice.remove === 'function') notice.remove();
    notice = null;
  };

  const markDone = () => {
    try { storage.setItem(AUTO_RELOAD_VER_KEY, buildToken); } catch (e) { /* ignore */ }
    try { if (topW && topW !== h) topW.__awStoppedInSameTab = false; } catch (e) { /* ignore */ }
  };

  const doReload = () => {
    cleanup();
    markDone();
    try { loc.reload(); } catch (e) { /* ignore */ }
  };

  const cancel = () => {
    cleanup();
    markDone();
  };

  const tick = () => {
    rem -= 1;
    if (rem <= 0) {
      doReload();
      return;
    }
    renderNotice();
    timer = setTimeout(tick, stepMs);
  };

  renderNotice();
  timer = setTimeout(tick, stepMs);
  return { scheduled: true, seconds: totalSec, cancel, doReload };
}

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

function bootAstariaWeather(host) {
  const rawHost = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const TOP = getHostTop(rawHost);
  const { apiHost: h, getApiSources } = createResolvedHost(rawHost, TOP);
  const executionWindow = typeof window === 'undefined' ? rawHost : window;
  const executionTop = readHostProp(executionWindow, 'top');
  logTextFloatDebug('bootAstariaWeather', {
    href: readHostProp(readHostProp(executionWindow, 'location'), 'href') ?? null,
    isTopWindow: executionWindow === executionTop,
    scriptVersion: SCRIPT_VERSION,
    buildToken: typeof ASTARIA_BUILD_TOKEN === 'undefined' ? null : ASTARIA_BUILD_TOKEN,
    apiSources: getApiSources()
  });
  TOP.__astariaBootWithHost = bootAstariaWeather;
  const instanceToken = {};

  if (typeof TOP.__astariaWeatherTeardown === 'function') {
    try { TOP.__astariaWeatherTeardown(); } catch (e) { /* ignore */ }
  }
  TOP.__astariaActiveToken = instanceToken;

  function readCreaturePreference(key, fallback) {
    try { return JSON.parse(getStorageSafe(h)?.getItem(key) || 'null') ?? fallback; }
    catch (e) { return fallback; }
  }

  function writeCreaturePreference(key, value) {
    try { getStorageSafe(h)?.setItem(key, JSON.stringify(value)); } catch (e) { /* Session state stays active. */ }
  }

  const STATE = {
    catalog: parseLoreEntries([]),
    creature: {
      enabled: readCreaturePreference(CREATURE_ENABLED_KEY, false) === true,
      poolModes: readCreaturePreference(CREATURE_MODES_KEY, {}),
      mutedIds: readCreaturePreference(CREATURE_MUTED_KEY, []),
      entries: [], rows: [], unlocked: {}, fragmentLights: {}, fragmentMode: 'peek', playerTierOverride: null, promptText: ''
    },
    lastScanAt: 0,
    lastSnapshot: null,
    phenology: null,
    uiCtrl: null,
    textFloatCtrl: null,
    memoBookCtrl: null,
    booted: false,
    lastSlotKey: '',
    creatureFloorStamp: null,
    ackedPurpleTurnKey: '',
    pendingPurpleGlow: false,
    busy: false,
    queuedSync: null
  };
  let worldbookReport = null;
  let lastWorldbookLog = '';
  let cdnReport = null;
  let textFloatStartStatus = 'pending';
  publishDiagnostics();

  function reportWorldbooks(report) {
    worldbookReport = report;
    const signature = JSON.stringify(report);
    if (signature === lastWorldbookLog) return;
    lastWorldbookLog = signature;
    logTextFloatDebug('scanActiveWorldbooks', report);
  }

  function reportCdn(report) {
    cdnReport = report;
    logTextFloatDebug('CDN', report);
  }

  TOP.__astariaWeatherTeardown = () => {
    try {
      if (STATE.uiCtrl && typeof STATE.uiCtrl.destroy === 'function') STATE.uiCtrl.destroy();
      if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.destroy === 'function') STATE.textFloatCtrl.destroy();
      if (STATE.memoBookCtrl && typeof STATE.memoBookCtrl.destroy === 'function') STATE.memoBookCtrl.destroy();
    } catch (e) { /* ignore */ }
  };

  function log(...a) {
    try { console.log('%c[AstariaWeather]', 'color:#d97706;font-weight:bold', ...a); } catch (e) { /* ignore */ }
  }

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

  async function refreshCatalog(force) {
    const now = Date.now();
    if (!force && STATE.lastScanAt && now - STATE.lastScanAt < 8000) return STATE.catalog;
    try {
      let creatureEntries = [];
      STATE.catalog = await scanActiveWorldbooks(h, reportWorldbooks, rawEntries => {
        creatureEntries = parseCreatureEntries(rawEntries);
      });
      STATE.creature.entries = creatureEntries;
      STATE.lastScanAt = now;
    } catch (e) { /* keep previous */ }
    return STATE.catalog;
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

  function computeForMessage(msgId) {
    const statData = readStatData(msgId);
    const world = (statData && statData.世界) || {};
    const worldTime = world.时间 || '';
    const worldLocation = world.地点 || '';
    const seed = getOrCreateSeed();
    const userTexts = readRecentUserMessages(msgId, 2);
    const aiTexts = readRecentAssistantMessages(msgId, 2);
    const chasedNames = extractChasedPhenomena(userTexts, STATE.catalog);
    const pins = loadChasePins(h);
    const blacklistNames = loadBlacklist(h);
    const mutedNames = loadMutedPool(h);
    const poolPolicy = loadPoolPolicy(h);
    const codexData = loadCodex(h);
    const unlockedNames = Object.keys((codexData && codexData.unlocked) || {});
    return computeWorldWeather({
      seed,
      worldTime,
      worldLocation,
      statData,
      loreCatalog: STATE.catalog,
      eternalOverride: getEternalOverride(),
      chasedNames,
      blacklistedNames: blacklistNames,
      mutedNames,
      unlockedNames,
      poolPolicy,
      chasePins: pins.items,
      msgId,
      mageBias: getMageBias(),
      aiTexts
    });
  }

  function journalFloor() {
    const id = getLatestMessageId();
    return Number.isSafeInteger(id) ? id : -1;
  }

  function changeCreatureJournal(makeEvents) {
    const floor = journalFloor();
    if (floor < 0) return;
    const vars = h.getVariables({ type: 'chat' }) || {};
    const events = loadCreatureJournal(vars, floor);
    const state = replayCreatureJournal(events, STATE.creature.entries);
    const additions = makeEvents(state);
    if (!additions.length) return;
    events.push(...additions.map(e => ({ ...e, floor })));
    h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: events }, { type: 'chat' });
    Object.assign(STATE.creature, replayCreatureJournal(events, STATE.creature.entries));
    return syncLatest(false, { skipCodex: true });
  }

  function invalidateCreatureFloor(firstInvalid) {
    STATE.creatureFloorStamp = null;
    const vars = h.getVariables({ type: 'chat' }) || {};
    const events = loadCreatureJournal(vars, firstInvalid - 1);
    const history = readWeatherHistory(vars).filter(row => Number(row.msgId) < firstInvalid);
    h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: events, astaria_weather_history: history }, { type: 'chat' });
  }

  function prepareCreatureForFloor(snapshot, msgId, history, vars, collect) {
    const state = STATE.creature;
    const events = loadCreatureJournal(vars, msgId ?? -1);
    let journal = replayCreatureJournal(events, state.entries);
    const meet = entry => {
      if (!Number.isSafeInteger(msgId) || msgId < 0 || journal.encountered.has(entry.codexId)) return;
      events.push({ op: 'meet', id: entry.codexId, floor: msgId });
      journal = replayCreatureJournal(events, state.entries);
    };
    const bracketSpec = loadWeatherBracket(h);
    const chat = readChatSlice(msgId) || [];
    const isUser = message => message?.is_user === true || message?.role === 'user';
    const turnIndex = chat.length ? chat.filter(isUser).length : undefined;
    const latest = chat.at(-1);
    const userText = isUser(latest) ? latest.message ?? latest.mes ?? '' : '';
    const assistant = [...chat].reverse().find(m => m && !isUser(m) && m.role !== 'system');
    const raw = String(assistant?.message ?? assistant?.mes ?? '').replace(/<(char_info|creature_ecology|thinking|reasoning|recorder_thinking|details)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, ' ');
    const prose = extractNarrativeBodyForCodex(raw);
    if (state.enabled && collect && latest === assistant && /<gametxt\b[^>]*>[\s\S]*?<\/gametxt>/i.test(raw)) {
      const index = new Map(state.entries.filter(entry => !entry.disabled).map(entry => [entry.name, entry]));
      for (const { term } of findBracketedLoreTerms(prose, [...index.keys()], '『』')) meet(index.get(term));
    }
    const { rows, selected, resident, scene, cooldownActive, ...poolSummary } = computeCreaturePool(state.entries, snapshot, {
      enabled: state.enabled, msgId, turnIndex, history, unlocked: journal.unlocked,
      poolModes: state.poolModes, mutedIds: state.mutedIds, unlockedMode: loadPoolPolicy(h).unlockedMode
    });
    const revealing = resident && !scene.revealed && hasCreatureApproachIntent(userText);
    const replayReveal = resident && scene.revealedAt === Number(msgId);
    const reveal = Boolean(revealing || replayReveal);
    const distant = selected || (resident && scene.msgId === Number(msgId) && !scene.revealed ? resident : null);
    if (reveal) meet(resident);
    const lit = entry => creatureLitKeys(journal.fragmentLights[entry?.codexId]);
    const mentions = state.enabled ? state.entries.filter(entry => !entry.disabled && journal.unlocked[entry.codexId]
      && (userText.includes(entry.name) || prose.includes(entry.name))).map(entry => ({ entry, litKeys: lit(entry) })) : [];
    const asc = snapshot.ascension;
    const inferredTier = asc?.active || /第\s*[一二三四五六七八九十\d]+\s*(?:层级|阶)|^[1-9]\d?$/.test(asc?.lifeTier || '') ? asc.tierNum : 2;
    const tier = journal.playerTierOverride ?? inferredTier;
    const lookup = text => buildCreatureDirectory(state.entries, rows, text, tier, `${snapshot.seed}|${msgId}|${text}`);
    const query = state.enabled ? lookup(userText) || lookup(prose.slice(-500)) : '';
    const promptText = buildCreaturePrompt(reveal ? resident : distant, parseBracketPair(bracketSpec), {
      revealed: reveal, litKeys: lit(resident), mentions, query
    });
    const nextScene = revealing ? { ...scene, revealed: true, revealedAt: Number(msgId) } : scene;
    Object.assign(state, journal, { rows, promptText, poolSummary, cooldownActive, playerTier: tier });
    return { enabled: state.enabled, promptText, unlocked: journal.unlocked, events, scene: nextScene, pickedId: selected?.codexId, revealedId: reveal ? resident.codexId : null };
  }

  async function syncLatest(forceCatalog, syncOpts) {
    if (STATE.busy) {
      const next = STATE.queuedSync || { forceCatalog: false, skipCodex: false };
      next.forceCatalog = Boolean(next.forceCatalog || forceCatalog);
      // Any ordinary sync must win over a coalesced fire-and-forget sync;
      // only an all-skip queue may remain skipCodex=true.
      next.skipCodex = Boolean(next.skipCodex && Boolean(syncOpts && syncOpts.skipCodex));
      STATE.queuedSync = next;
      return STATE.lastSnapshot;
    }
    STATE.busy = true;
    const skipCodex = Boolean(syncOpts && syncOpts.skipCodex);
    try {
      await refreshCatalog(Boolean(forceCatalog));
      const msgId = getLatestMessageId();
      const message = readChatSlice(msgId)?.at(-1);
      // Some hosts regenerate via MESSAGE_RECEIVED/UPDATED without emitting MESSAGE_SWIPED.
      // Ordinary refreshes on the same floor are not a regeneration.
      const stamp = message && { id: msgId, hash: hashStr(JSON.stringify([message.swipe_id, message.is_user, message.role, message.message ?? message.mes])) };
      if (stamp && STATE.creatureFloorStamp?.id === msgId && STATE.creatureFloorStamp.hash !== stamp.hash) invalidateCreatureFloor(msgId);
      STATE.creatureFloorStamp = stamp;
      const snap = computeForMessage(msgId);
      const aiTexts = readRecentAssistantMessages(msgId, 1);
      STATE.lastSnapshot = snap;
      const collect = !skipCodex && hasPlayerStartedStory(msgId);
      saveWeatherToChat(h, msgId, snap,
        (history, _codex, vars) => prepareCreatureForFloor(snap, msgId, history, vars, collect),
        phenology => { STATE.phenology = phenology; },
        vars => {
          const events = loadCreatureJournal(vars, msgId ?? -1);
          const journal = replayCreatureJournal(events, STATE.creature.entries);
          Object.assign(STATE.creature, journal, { promptText: '' });
          return { events, unlocked: journal.unlocked };
        });
      if (collect) {
        const autoMintMemo = STATE.uiCtrl ? Boolean(STATE.uiCtrl.UI.modMemoAutoCollect) : false;
        const codexRes = recordCodexFromSnapshot(h, snap, {
          aiTexts,
          loreCatalog: STATE.catalog,
          msgId,
          blacklistNames: loadBlacklist(h),
          mutedNames: loadMutedPool(h),
          autoMintMemo
        });
        const curTurnKey = buildTurnKey(snap, msgId);
        const memoNow = loadMemoBook(h);
        const isTurnAcked = Boolean(
          curTurnKey && (
            STATE.ackedPurpleTurnKey === curTurnKey ||
            (memoNow && memoNow.ackedTurnKey === curTurnKey)
          )
        );
        const hasNewGrant = Boolean(
          codexRes && (
            (Array.isArray(codexRes.newlyUnlocked) && codexRes.newlyUnlocked.length) ||
            (Array.isArray(codexRes.inboxAdded) && codexRes.inboxAdded.length)
          )
        );
        const hasActivePhenom = Boolean(
          (codexRes && codexRes.narrativeMatchedCount > 0) ||
          (snap && snap.currentRegion && snap.currentRegion.special) ||
          (snap && snap.localSurprise)
        );
        const shouldLight = hasNewGrant || (!isTurnAcked && hasActivePhenom);
        if (STATE.memoBookCtrl) {
          if (shouldLight) {
            STATE.memoBookCtrl.setPurpleGlow(true);
          } else if (isTurnAcked) {
            STATE.memoBookCtrl.setPurpleGlow(false);
          }
        } else {
          STATE.pendingPurpleGlow = shouldLight;
        }
      }
      if (STATE.uiCtrl) STATE.uiCtrl.notifyUpdated();
      if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(120);
      if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      return snap;
    } finally {
      const queued = STATE.queuedSync;
      STATE.queuedSync = null;
      STATE.busy = false;
      if (queued) await syncLatest(queued.forceCatalog, { skipCodex: queued.skipCodex });
    }
  }

  function wireEvents() {
    if (typeof h.eventOn === 'function' && typeof h.tavern_events !== 'undefined') {
      const EV = h.tavern_events;
      if (EV.CHAT_CHANGED) {
        try {
          h.eventOn(EV.CHAT_CHANGED, () => {
            if (TOP.__astariaActiveToken !== instanceToken) return;
            STATE.ackedPurpleTurnKey = '';
            STATE.creatureFloorStamp = null;
            STATE.creature.chatRevision = (STATE.creature.chatRevision || 0) + 1;
            setTimeout(() => { syncLatest(true); }, 80);
            if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(300);
          });
        } catch (e) { /* ignore */ }
      }
      ['MESSAGE_RECEIVED', 'MESSAGE_DELETED'].forEach(k => {
        if (EV[k]) {
          try {
            h.eventOn(EV[k], () => {
              if (TOP.__astariaActiveToken !== instanceToken) return;
              if (k === 'MESSAGE_DELETED') invalidateCreatureFloor(journalFloor() + 1);
              if (k === 'MESSAGE_RECEIVED') {
                STATE.ackedPurpleTurnKey = '';
                if (loadMemoShare(h)) clearMemoShare(h);
              }
              syncLatest(false);
              if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(260);
              if (k === 'MESSAGE_RECEIVED') {
                setTimeout(() => { syncLatest(false); }, 350);
              }
            });
          } catch (e) { /* ignore */ }
        }
      });
      ['MESSAGE_EDITED', 'MESSAGE_UPDATED', 'MESSAGE_SWIPED'].forEach(k => {
        if (EV[k]) {
          try {
            h.eventOn(EV[k], id => {
              if (TOP.__astariaActiveToken !== instanceToken) return;
              if (k === 'MESSAGE_SWIPED' || k === 'MESSAGE_EDITED') {
                const floor = Number.isInteger(id) && id >= 0 ? id : journalFloor();
                invalidateCreatureFloor(floor);
                STATE.ackedPurpleTurnKey = '';
              }
              setTimeout(() => { syncLatest(false); }, 60);
              if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(240);
            });
          } catch (e) { /* ignore */ }
        }
      });
      const evSent = EV.MESSAGE_SENT || EV.GENERATION_AFTER_COMMANDS;
      if (evSent) {
        try {
          h.eventOn(evSent, () => {
            if (TOP.__astariaActiveToken !== instanceToken) return;
            syncLatest(true, { skipCodex: true });
          });
        } catch (e) { /* ignore */ }
      }
    }
  }

  async function init() {
    try { await ensureWeatherBridgeWorldbook(h); } catch (e) { log('初始化 ensureWeatherBridgeWorldbook 失败：', e); }
    if (TOP.__astariaActiveToken !== instanceToken) return;
    try { await syncLatest(true); } catch (e) { log('初始化 syncLatest 失败：', e); }
    if (TOP.__astariaActiveToken !== instanceToken) return;
    try { wireEvents(); } catch (e) { log('初始化 wireEvents 失败：', e); }

    try { startMap(); } catch (e) { log('初始化 uiCtrl.start 失败：', e); }
    try { startMemo(); } catch (e) { log('初始化 memoBookCtrl.start 失败：', e); }
    textFloatStartStatus = 'starting';
    logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus });
    try {
      startTextFloat();
      textFloatStartStatus = STATE.textFloatCtrl?.TF.doc ? 'started_with_document' : 'started_waiting_for_document';
      logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus });
    } catch (e) {
      textFloatStartStatus = 'failed';
      logTextFloatDebug('textFloatCtrl.start', { status: textFloatStartStatus, error: e?.message });
      log('初始化 textFloatCtrl.start 失败：', e);
    }
    STATE.booted = true;

    const editionLabel = (typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'dev') ? ' [开发版]' : '';
    log(`阿斯塔利亚 · 世界天象预报${editionLabel} v${SCRIPT_VERSION}（作者：蛋黄鸟派）已启动，已扫描启用天象条目：` + STATE.catalog.enabled.length);
    scheduleInitialAutoReload(h);
  }

  function startMap() {
    STATE.uiCtrl = createMapUiController(h, {
      computeFallback: (msgId) => computeForMessage(msgId),
      getEternalOverride,
      setEternalOverride: async (mode) => {
        setEternalOverride(mode);
        await syncLatest(false);
      },
      getMageBias,
      setMageBias: async (bias) => {
        setMageBias(bias);
        await syncLatest(false);
      },
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getCreatureState: () => STATE.creature,
      getCreatureEnabled: () => STATE.creature.enabled,
      setCreatureFragmentMode: mode => changeCreatureJournal(state => {
        if (!['story', 'peek'].includes(mode) || mode === state.fragmentMode) return [];
        return [...(mode === 'peek' ? [{ op: 'manualReset' }] : []), { op: 'mode', value: mode }];
      }),
      toggleCreatureFragment: (id, key) => changeCreatureJournal(state => {
        const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
        if (state.fragmentMode !== 'story' || !entry || (key !== '__title__' && !entry.fragments.some(f => f.key === key))) return [];
        const lights = state.fragmentLights[id];
        if (key === '__title__') {
          if (state.encountered?.has(id)) return [];
          const manualKeys = Object.keys(lights?.manual || {});
          if (manualKeys.length) return manualKeys.map(k => ({ op: 'off', id, key: k }));
          return [{ op: 'on', id, key: '__title__' }];
        }
        if (Object.hasOwn(lights?.encounter || {}, key)) return [];
        return [{ op: Object.hasOwn(lights?.manual || {}, key) ? 'off' : 'on', id, key }];
      }),
      batchFeedCreatures: ids => changeCreatureJournal(state => {
        const targetIds = Array.isArray(ids) ? ids : [];
        const additions = [];
        if (state.fragmentMode !== 'story') {
          additions.push({ op: 'mode', value: 'story' });
        }
        for (const id of targetIds) {
          const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
          if (!entry) continue;
          const lights = state.fragmentLights[id];
          const encounter = lights?.encounter || {};
          const manual = lights?.manual || {};
          const fragments = entry.fragments || [];
          if (!fragments.length) {
            if (!state.unlocked?.[id]) additions.push({ op: 'on', id, key: '__title__' });
            continue;
          }
          for (const frag of fragments) {
            if (!Object.hasOwn(encounter, frag.key) && !Object.hasOwn(manual, frag.key)) {
              additions.push({ op: 'on', id, key: frag.key });
            }
          }
        }
        return additions;
      }),
      resetCreatureFragments: id => changeCreatureJournal(state => {
        if (id) {
          const entryLights = state.fragmentLights?.[id];
          const hasLights = Boolean(Object.keys(entryLights?.manual || {}).length || Object.keys(entryLights?.encounter || {}).length);
          const hasManualCard = Boolean(state.unlocked?.[id] && !state.encountered?.has(id));
          return (hasLights || hasManualCard) ? [{ op: 'reset', id }] : [];
        }
        const hasAny = Object.entries(state.fragmentLights || {}).some(([card, l]) =>
          Object.keys(l?.manual || {}).length || Object.keys(l?.encounter || {}).length || (state.unlocked?.[card] && !state.encountered?.has(card))
        );
        return hasAny ? [{ op: 'reset', id }] : [];
      }),
      setCreaturePlayerTier: value => changeCreatureJournal(() => value == null || (Number.isInteger(Number(value)) && value >= 1 && value <= 6)
        ? [{ op: 'tier', value: value == null ? null : Number(value) }] : []),
      setCreatureEnabled: async (enabled) => {
        STATE.creature.enabled = enabled === true;
        writeCreaturePreference(CREATURE_ENABLED_KEY, STATE.creature.enabled);
        STATE.textFloatCtrl?.refresh();
        await syncLatest(false, { skipCodex: true });
        return STATE.creature.enabled;
      },
      setCreaturePoolMode: async (id, mode) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id) || !CREATURE_POOL_MODES.has(mode)) return;
        STATE.creature.poolModes = { ...STATE.creature.poolModes, [id]: mode };
        writeCreaturePreference(CREATURE_MODES_KEY, STATE.creature.poolModes);
        await syncLatest(false, { skipCodex: true });
      },
      toggleCreatureMuted: async (id) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id)) return;
        const muted = new Set(STATE.creature.mutedIds);
        if (!muted.delete(id)) muted.add(id);
        STATE.creature.mutedIds = [...muted];
        writeCreaturePreference(CREATURE_MUTED_KEY, STATE.creature.mutedIds);
        await syncLatest(false, { skipCodex: true });
      },
      getChasePins: () => loadChasePins(h),
      toggleChasePin: async (name, regionId) => {
        const curMsgId = getLatestMessageId();
        const res = toggleChasePin(h, name, regionId || '__all__', curMsgId);
        if (res && res.pinned && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
        }
        await syncLatest(false);
        return res;
      },
      getBlacklist: () => loadBlacklist(h),
      toggleBlacklist: async (name) => {
        const res = toggleBlacklist(h, name);
        if (res && res.blacklisted && name) {
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearBlacklist: async () => {
        const res = clearBlacklist(h);
        await syncLatest(false);
        return res;
      },
      getMutedPool: () => loadMutedPool(h),
      toggleMutedPool: async (name) => {
        const res = toggleMutedPool(h, name);
        if (res && res.muted && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearMutedPool: async () => {
        const res = clearMutedPool(h);
        await syncLatest(false);
        return res;
      },
      getPoolPolicy: () => loadPoolPolicy(h),
      setPoolPolicy: async (patch) => {
        const res = savePoolPolicy(h, patch);
        await syncLatest(false);
        return res;
      },
      getRealismMode: () => loadRealismMode(h),
      setRealismMode: async (mode) => {
        saveRealismMode(h, mode);
        await syncLatest(false);
      },
      getWeatherBracket: () => loadWeatherBracket(h),
      setWeatherBracket: async (spec) => {
        const next = saveWeatherBracket(h, spec);
        await syncLatest(false);
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        return next;
      },
      getContinentBrief: () => loadContinentBrief(h),
      setContinentBrief: async (on) => {
        const next = saveContinentBrief(h, on);
        await syncLatest(false);
        return next;
      },
      getSubRegionBrief: () => loadSubRegionBrief(h),
      getPureChassisMode: () => loadPureChassisMode(h),
      getPhenology: () => {
        if (STATE.phenology) return STATE.phenology;
        let history = [];
        try { history = readWeatherHistory(h.getVariables?.({ type: 'chat' })); } catch (e) { /* Host not ready. */ }
        return evaluatePhenology(STATE.lastSnapshot || history.at(-1)?.snapshot || {}, history);
      },
      setPureChassisMode: async (on) => {
        const next = savePureChassisMode(h, on);
        await syncLatest(false);
        return next;
      },
      setSubRegionBrief: async (on) => {
        const next = saveSubRegionBrief(h, on);
        await syncLatest(false);
        return next;
      },
      getRegionSubRegions: (rid, snapRef) => {
        const s = snapRef || STATE.lastSnapshot;
        if (!s) return [];
        const pins = loadChasePins(h);
        const chasedSet = new Set(s.chasedNames || []);
        (pins.items || []).forEach(p => {
          if (p && p.name && (p.regionId === '__all__' || p.regionId === rid)) chasedSet.add(p.name);
        });
        return computeRegionSubRegions(rid, {
          seed: s.seed || getOrCreateSeed(),
          time: s.time,
          eternalNight: s.eternalNight,
          disasters: s.disasters,
          loreCatalog: STATE.catalog,
          chasedSet,
          blacklistSet: new Set(loadBlacklist(h)),
          mutedSet: new Set(loadMutedPool(h)),
          locInfo: s.location,
          regBias: s.location && s.location.regionId === rid ? s.effectiveMageBias : null,
          globalNames: (s.globalPhenomena || []).map(g => g.name)
        });
      },
      getTokenStats: (modeOverride, bracketOverride, briefOverride, subBriefOverride) => getRealismTokenStats(STATE.lastSnapshot, {
        realismMode: modeOverride || loadRealismMode(h),
        bracketPair: bracketOverride || loadWeatherBracket(h),
        continentBrief: typeof briefOverride === 'boolean' ? briefOverride : loadContinentBrief(h),
        subRegionBrief: typeof subBriefOverride === 'boolean' ? subBriefOverride : loadSubRegionBrief(h),
        pureChassisMode: loadPureChassisMode(h),
        phenology: STATE.phenology,
        creatureText: STATE.creature.enabled && !loadPureChassisMode(h) ? STATE.creature.promptText : ''
      }),
      onModulePrefsChanged: () => {
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onMemoSizeChanged: () => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onTextFloatFontSizeChanged: (fs) => {
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.setFontSize === 'function') {
          STATE.textFloatCtrl.setFontSize(fs);
        } else if (STATE.textFloatCtrl) {
          STATE.textFloatCtrl.refresh();
        }
      },
      onOpenMemoBook: (termName) => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(termName);
      },
      onCloseMemoBook: () => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.closeBook();
      },
      scriptVersion: SCRIPT_VERSION,
      defaultCdnRepo: DEFAULT_CDN_REPO,
      getCdnConfig: () => loadCdnConfig(h),
      applyCdnUpdate: async (patch) => {
        const nextCfg = saveCdnConfig(h, patch);
        return fetchAndRunCdnBundle(h, nextCfg);
      },
      disableCdnUpdate: () => saveCdnConfig(h, { enabled: false }),
      refreshCatalog: () => syncLatest(true),
      onWarn: (e) => log('UI warning:', e && e.message)
    });
    STATE.uiCtrl.start();
  }

  function startMemo() {
    STATE.memoBookCtrl = createMemoBookController(h, {
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getSnapshot: () => STATE.lastSnapshot,
      getStatData: () => readStatData(getLatestMessageId()),
      getAiTexts: () => readRecentAssistantMessages(getLatestMessageId(), 1),
      getSaveLabel: () => {
        try {
          const ctx = h.SillyTavern && typeof h.SillyTavern.getContext === 'function' ? h.SillyTavern.getContext() : null;
          if (ctx && ctx.name2) return String(ctx.name2);
          const sd = readStatData(getLatestMessageId());
          if (sd && sd.主角 && (sd.主角.姓名 || sd.主角.名字)) return String(sd.主角.姓名 || sd.主角.名字);
        } catch (e) { /* ignore */ }
        return '阿斯塔利亚存档';
      },
      getEnabled: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.modMemoBook : false),
      onOpen: () => { if (STATE.uiCtrl) STATE.uiCtrl.closePanelsForMemo(); },
      getBookSize: () => (STATE.uiCtrl ? { widthPct: STATE.uiCtrl.UI.memoWidthPct, heightPct: STATE.uiCtrl.UI.memoHeightPct } : { widthPct: 0, heightPct: 0 }),
      getIconMode: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.iconMode : 'svg'),
      getThemeDoc: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.doc : null),
      onCodexChanged: () => {
        if (STATE.uiCtrl && typeof STATE.uiCtrl.notifyUpdated === 'function') STATE.uiCtrl.notifyUpdated();
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.scheduleScan === 'function') STATE.textFloatCtrl.scheduleScan(60);
      },
      onMemoShareChanged: () => {
        syncLatest(false);
      },
      getCurrentTurnKey: () => buildTurnKey(STATE.lastSnapshot, getLatestMessageId()),
      onAcknowledgeTurn: () => {
        const tk = buildTurnKey(STATE.lastSnapshot, getLatestMessageId());
        if (tk) {
          STATE.ackedPurpleTurnKey = tk;
          ackMemoTurn(h, tk);
        }
      }
    });
    STATE.memoBookCtrl.start();
    if (STATE.pendingPurpleGlow) {
      STATE.memoBookCtrl.setPurpleGlow(true);
      STATE.pendingPurpleGlow = false;
    }
  }

  function startTextFloat() {
    STATE.textFloatCtrl = createTextFloatController(h, {
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h),
      getCreatureState: () => STATE.creature,
      onOpenCodex: (termName, domain) => STATE.uiCtrl?.openCodexForTerm(termName, domain),
      getEnabled: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.modTextFloat : true),
      getCodexEnabled: () => STATE.uiCtrl?.UI.modCodexEntry ?? true,
      getMemoEnabled: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.modMemoBook : false),
      getFontSize: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.textFloatFontSize : 15),
      getIconMode: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.iconMode : 'svg'),
      getCodexTheme: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.codexTheme : 'journal'),
      getWeatherBracket: () => loadWeatherBracket(h),
      getThemeDoc: () => (STATE.uiCtrl ? STATE.uiCtrl.UI.doc : null),
      onOpenMemo: (termName) => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(termName);
      },
      onWarn: (e) => log('TextFloat warning:', e && e.message)
    });
    STATE.textFloatCtrl.start();
  }

  function publishDiagnostics() {
    try {
      TOP.__astariaWeatherDiag = () => ({
        version: SCRIPT_VERSION,
        buildToken: typeof ASTARIA_BUILD_TOKEN === 'string' ? ASTARIA_BUILD_TOKEN : null,
        apiSources: getApiSources(),
        worldbookScan: worldbookReport,
        cdn: cdnReport,
        textFloatStartStatus,
        textFloatDebug: STATE.textFloatCtrl?.getDebugReport?.() ?? null,
        loreEntriesTotal: STATE.catalog.all.length,
        loreEntriesEnabled: STATE.catalog.enabled.length,
        creatureCooldownActive: Boolean(STATE.creature.cooldownActive),
        creatureEntriesTotal: STATE.creature.entries.length,
        creatureEntriesEnabled: STATE.creature.entries.filter(entry => !entry.disabled).length,
        modCreature: STATE.creature.enabled,
        modTextFloat: STATE.uiCtrl?.UI.modTextFloat ?? true,
        weatherBracket: loadWeatherBracket(h),
        textFloatDocFound: Boolean(STATE.textFloatCtrl?.TF.doc),
        hasGetWorldbook: typeof h.getWorldbook === 'function',
        latestMsgId: getLatestMessageId(),
        currentRegion: STATE.lastSnapshot && STATE.lastSnapshot.location,
        time: STATE.lastSnapshot && STATE.lastSnapshot.time,
        disasters: STATE.lastSnapshot && STATE.lastSnapshot.disasters,
        ascension: STATE.lastSnapshot && STATE.lastSnapshot.ascension,
        uiMounted: Boolean(STATE.uiCtrl && STATE.uiCtrl.UI.canvas && STATE.uiCtrl.UI.canvas.isConnected)
      });
    } catch (e) { /* ignore */ }
  }

  // Wait until TavernHelper APIs are ready, then honor remote jsDelivr version override if configured
  (function waitEnv(retries) {
    if (TOP.__astariaActiveToken !== instanceToken) return;
    if (typeof h.getVariables !== 'function') {
      if (retries > 0) return setTimeout(() => waitEnv(retries - 1), 400);
      logTextFloatDebug('waitEnv', { status: 'missing_getVariables', apiSources: getApiSources() });
      log('getVariables 不可用：请在酒馆助手环境中启用本脚本');
      return;
    }
    const cdnCfg = loadCdnConfig(h);
    const wantRef = normalizeCdnRef(cdnCfg.targetVersion);
    const curRef = normalizeCdnRef(SCRIPT_VERSION);
    const guard = TOP.__ASTARIA_CDN_BOOT_GUARD__ || '';
    const decision = !cdnCfg.enabled ? 'disabled' : !cdnCfg.repo ? 'missing_repo'
      : wantRef === curRef ? 'same_version' : guard === wantRef ? 'already_loading_target' : 'attempt_remote_takeover';
    const check = { enabled: cdnCfg.enabled, repo: cdnCfg.repo, targetRef: wantRef, localRef: curRef, guard, decision };
    reportCdn({ ...check, status: 'checked' });
    if (decision === 'attempt_remote_takeover') {
      fetchAndRunCdnBundle(h, cdnCfg).then(res => {
        if (res?.ok) {
          reportCdn({ ...check, status: 'remote_script_executed', url: res.url });
        } else {
          reportCdn({ ...check, status: 'fallback_to_local', reason: res?.reason, message: res?.message });
          log('云端版本热更回退内置版：', res && res.message);
          init();
        }
      }).catch(e => {
        reportCdn({ ...check, status: 'fallback_to_local', message: e?.message });
        init();
      });
      return;
    }
    init();
  })(25);

  return STATE;
}

if (typeof window !== 'undefined' && typeof globalThis !== 'undefined' && !globalThis.__ASTARIA_WEATHER_TEST__) {
  getHostTop(globalThis).__astariaBootWithHost = bootAstariaWeather;
  bootAstariaWeather(globalThis);
}

})();