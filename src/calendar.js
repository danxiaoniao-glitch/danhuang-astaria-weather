// Astaria 360-day calendar & celestial rhythm calculator
// Pure module: works identically in Node tests and TavernHelper browser bundle.

const { rand01 } = require('./poolKernel');

const { CALENDAR_OPENING_HOURS, CALENDAR_OPENING_SEASONS, SEASONS, MONTH_NAMES, WEEKDAYS, PERIODS, FESTIVALS } = require('./catalog/calendarCatalog');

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

function calendarTotalSlots(totalDays, hour, pIdx) {
  const slotDays = Number.isFinite(hour) && hour < 5 ? totalDays - 1 : totalDays;
  return slotDays * 4 + pIdx;
}

/**
 * Parse Astaria world time string, e.g. "复兴纪元488年-3月-15日-星期一-14:00".
 * Supports 30-day canonical months and safely clamps/tolerates day=31 if AI writes Gregorian days.
 */
function parseWorldTime(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  let body=str;
  while(/[)）]$/.test(body)) {
    const closers=[];
    let start=-1;
    for(let i=body.length-1;i>=0;i--) {
      const c=body[i];
      if(c===')'||c==='）')closers.push(c);
      else if(c==='('||c==='（') {
        if(closers.pop()!==(c==='('?')':'）'))return null;
        if(!closers.length){start=i;break;}
      }
    }
    if(start<0)return null;
    body=body.slice(0,start).trimEnd();
  }
  const eraMatch=/^([\p{Script=Han}A-Za-z]{1,8})纪元\s*/u.exec(body);
  const era=eraMatch?.[1] || '复兴';
  if(eraMatch)body=body.slice(eraMatch[0].length);
  const chinese=/^(?:(\d+)\s*年\s*(?:[-–—－/.·]\s*)?)?(\d{1,2})\s*月\s*(?:[-–—－/.·]\s*)?(\d{1,2})\s*日/.exec(body);
  const digits=!chinese&&/^(\d+)(?:\s*([-/.·])\s*(\d{1,2})\s*\2\s*(\d{1,2})|\s+(\d{1,2})\s+(\d{1,2}))(?!\d)/.exec(body);
  if(!chinese&&!digits)return null;
  const year=Number(chinese?chinese[1]||488:digits[1]);
  const month=Number(chinese?chinese[2]:digits[3]||digits[5]);
  const rawDay=Number(chinese?chinese[3]:digits[4]||digits[6]);
  const tail=body.slice((chinese||digits)[0].length);
  const clock=/^\s*(?:[-–—－/.·]\s*)?(?:(?:星期|周)([一二三四五六日天])\s*(?:[-–—－/.·]\s*)?)?(?:(\d{1,2})[:：](\d{2})|([\u4e00-\u9fff]+))?$/.exec(tail);
  if(!clock || (clock[4] && !Object.hasOwn(CALENDAR_OPENING_HOURS, clock[4])) || /[-–—－/.·]\s*$/.test(tail))return null;
  const hasExplicitClock = clock[2] != null;
  const hour=hasExplicitClock?Number(clock[2]):CALENDAR_OPENING_HOURS[clock[4]]??13;
  const minute=Number(clock[3]||0);
  if(!Number.isSafeInteger(year)||year<1)return null;
  if (month < 1 || month > 12 || rawDay < 1 || rawDay > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  // Canonical 30-day calendar index (clamp day 31 onto day 30 slot for 360-day celestial phase alignment)
  const day = Math.min(30, rawDay);
  const dayOfYear = (month - 1) * 30 + (day - 1); // 0..359
  const totalDays = (year - 1) * 360 + dayOfYear;
  const periodId = periodFromHour(hour);
  const pIdx = periodIndex(periodId);
  const totalSlots = calendarTotalSlots(totalDays, hour, pIdx);
  if(!Number.isSafeInteger(totalSlots))return null;
  const weekdayChar=clock[1]==='天'?'日':clock[1]||WEEKDAYS[totalDays % 7];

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
    hasExplicitClock,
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

function deriveSeededOpeningTime(seed, seasonHint) {
  const u=key=>rand01(`opening:v1|${String(seed || 'astaria-default')}|${key}`);
  const season=CALENDAR_OPENING_SEASONS.findIndex(names=>names.includes(seasonHint));
  const month=Number.isInteger(seasonHint)&&seasonHint>=1&&seasonHint<=12?seasonHint:season>=0?1+season*3+Math.floor(u('month')*3):1+Math.floor(u('month')*12);
  const p=u('period');
  const time=p<.35?'08:00':p<.65?'13:00':p<.85?'17:30':'20:30';
  return parseWorldTime(`复兴纪元488年-${month}月-${1+Math.floor(u('day')*30)}日-${time}`);
}

function resolveOpeningTime({seed,worldTime,statTime,hint,confirmed} = {}) {
  const fromStat=statTime ?? parseWorldTime(worldTime);
  if(fromStat)return {time:fromStat,timeSource:'stat-data',timeProvisional:false};
  if(confirmed?.time&&confirmed.timeProvisional!==true&&confirmed.timeSource!=='seed-fallback')return {
    time:confirmed.time,timeSource:confirmed.timeSource,timeProvisional:confirmed.timeProvisional
  };
  if(hint?.time)return {time:hint.time,timeSource:'chat-hint',timeProvisional:false};
  const seasonHint=hint?.month ?? hint?.season;
  return {time:deriveSeededOpeningTime(seed,seasonHint),timeSource:seasonHint==null?'seed-fallback':'chat-hint',timeProvisional:true};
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
    hasExplicitClock: parsed.hasExplicitClock === true,
    periodId: parsed.periodId,
    periodLabel: parsed.periodLabel,
    periodIndex: parsed.periodIndex,
    season: SEASONS[month - 1],
    seasonIndex: Math.floor((month - 1) / 3),
    monthName: MONTH_NAMES[month - 1],
    festival: FESTIVALS[`${month}-${day}`] || '',
    dayOfYear: rem,
    totalDays: targetTotalDays,
    totalSlots: calendarTotalSlots(targetTotalDays, parsed.hour, parsed.periodIndex)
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
  const arcticWhiteNight = (o.whiteNightPossible ?? isArctic) && !eternalNight && (month === 5 || month === 6);

  // 5. Star Ring (老银星环): hidden in Arctic (永冻冰原/白港) & during equinoxes (approx 3/15 & 9/15)
  const nearEquinox = (month === 3 && canonicalDay >= 13 && canonicalDay <= 17) || (month === 9 && canonicalDay >= 13 && canonicalDay <= 17);
  let ringState = '明亮反射期';
  const ringHidden = o.ringHidden ?? isArctic;
  if (ringHidden) ringState = '极北圈不可见';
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
  let doubleStar;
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
    ringVisible: !ringHidden && !nearEquinox && (o.ringHidden === false || !arcticWhiteNight),
    cometVisible: cometDaylight || (!arcticWhiteNight && (eternalNight || parsed.periodId === 'night')),
    doubleStarAlign: ['日', '三', '四'].includes(weekdayChar),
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

const CALENDAR_PERIOD_MINUTE_RANGES = Object.freeze({
  morning: [[5 * 60, 10 * 60 + 59]],
  noon: [[11 * 60, 16 * 60 + 59]],
  dusk: [[17 * 60, 19 * 60 + 59]],
  night: [[20 * 60, 23 * 60 + 59], [0, 4 * 60 + 59]]
});

const CALENDAR_UNRESTRICTED_RE = /^(?:不限|全年|全天|全周|每天|每日|无|none|[-—–])$/i;
const CALENDAR_DAY_SEP_SRC = '(?:[-–—－/.·]\\s*)?';

function calendarNormalizeScheduleInput(rawText) {
  return String(rawText ?? '')
    .trim()
    .replace(/［/g, '[')
    .replace(/］/g, ']')
    .replace(/：/g, ':')
    .replace(/，/g, ',')
    .replace(/～/g, '~')
    .replace(/－/g, '-');
}

function calendarSplitScheduleWindows(text) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '[') depth++;
    else if (ch === ']' && depth > 0) depth--;
    else if (depth === 0 && (ch === '、' || ch === ';' || ch === '；')) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

function parseCalendarClockWindow(rawText) {
  const raw = String(rawText ?? '').trim();
  if (!raw) return null;
  if (CALENDAR_UNRESTRICTED_RE.test(raw)) {
    return { valid: true, hasConstraint: false, raw };
  }
  const normalized = calendarNormalizeScheduleInput(raw);
  const chunks = calendarSplitScheduleWindows(normalized);
  if (!chunks.length) {
    return { valid: false, error: '时刻区间格式须为 [HH:MM, HH:MM] 或 HH:MM-HH:MM', raw };
  }
  const windows = [];
  for (const chunk of chunks) {
    const bracketed = /^\[\s*([^\]]*)\s*\]$/.exec(chunk);
    if (!bracketed && /[\[\]]/.test(chunk)) {
      return { valid: false, error: '时刻区间方括号必须成对闭合', raw };
    }
    const inner = bracketed ? bracketed[1].trim() : chunk;
    const match = /^(\d{1,2}):(\d{2})\s*(?:,|[-–—~至到])\s*(\d{1,2}):(\d{2})$/.exec(inner);
    if (!match) {
      return { valid: false, error: '时刻区间格式须为 [HH:MM, HH:MM] 或 HH:MM-HH:MM', raw };
    }
    const sh = Number(match[1]), sm = Number(match[2]);
    const eh = Number(match[3]), em = Number(match[4]);
    if (sh < 0 || sh > 23 || sm < 0 || sm > 59 || eh < 0 || eh > 23 || em < 0 || em > 59) {
      return { valid: false, error: '时刻超出 00:00–23:59 合法范围', raw };
    }
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    windows.push({ startMin, endMin, overnight: startMin > endMin });
  }
  return {
    valid: true,
    hasConstraint: true,
    clockWindow: windows[0],
    clockWindows: windows,
    raw
  };
}

function parseCalendarWeekdayExpr(rawText) {
  const raw = String(rawText ?? '').trim();
  if (!raw) return null;
  if (CALENDAR_UNRESTRICTED_RE.test(raw)) {
    return { valid: true, hasConstraint: false, raw };
  }
  const normalized = calendarNormalizeScheduleInput(raw);
  if (/[\[\]]/.test(normalized)) {
    return { valid: false, error: '星期字段不可包含时刻区间，请填写在「时刻」字段', raw };
  }
  const tokens = normalized.split(/[、,;；/／\s]+/).map(s => s.trim()).filter(Boolean);
  if (!tokens.length) {
    return { valid: false, error: '星期字段内容为空', raw };
  }
  const weekdays = new Set();
  const normDay = ch => (ch === '天' ? '日' : ch);
  for (const token of tokens) {
    const rangeMatch = /^(?:星期|周|礼拜)([一二三四五六日天])\s*[~至到\-–—]\s*(?:星期|周|礼拜)?([一二三四五六日天])$/.exec(token);
    if (rangeMatch) {
      const startIdx = WEEKDAYS.indexOf(normDay(rangeMatch[1]));
      const endIdx = WEEKDAYS.indexOf(normDay(rangeMatch[2]));
      if (startIdx < 0 || endIdx < 0) {
        return { valid: false, error: `无法解析星期范围：${token}`, raw };
      }
      let idx = startIdx;
      for (let step = 0; step < 7; step++) {
        weekdays.add(WEEKDAYS[idx]);
        if (idx === endIdx) break;
        idx = (idx + 1) % 7;
      }
      continue;
    }
    const singleMatch = /^(?:星期|周|礼拜)([一二三四五六日天])$/.exec(token);
    if (singleMatch) {
      weekdays.add(normDay(singleMatch[1]));
      continue;
    }
    return { valid: false, error: `无法解析星期片段：${token}`, raw };
  }
  if (!weekdays.size) {
    return { valid: false, error: '星期字段未解析出有效星期条件', raw };
  }
  return {
    valid: true,
    hasConstraint: true,
    weekdays: [...weekdays],
    raw
  };
}

function parseCalendarAppearDateExpr(rawText) {
  const raw = String(rawText ?? '').trim();
  if (!raw) return null;
  if (CALENDAR_UNRESTRICTED_RE.test(raw)) {
    return { valid: true, hasConstraint: false, raw };
  }
  const normalized = calendarNormalizeScheduleInput(raw);
  if (/[\[\]]/.test(normalized)) {
    return { valid: false, error: '出现日期不可包含时刻区间，请填写在「时刻」字段', raw };
  }
  const tokens = normalized.split(/[、,;；]+/).map(s => s.trim()).filter(Boolean);
  if (!tokens.length) {
    return { valid: false, error: '出现日期内容为空', raw };
  }
  const months = new Set();
  const monthDays = [];
  const monthDayKeys = new Set();
  const daysOfMonth = new Set();

  const addMonthDay = (m, d) => {
    const key = `${m}-${d}`;
    if (!monthDayKeys.has(key)) {
      monthDayKeys.add(key);
      monthDays.push({ month: m, day: d });
    }
  };

  const monthRangeRe = /^(\d{1,2})\s*月?\s*[~至到\-–—]\s*(\d{1,2})\s*月$/;
  const crossMonthDayRangeRe = new RegExp(`^(\\d{1,2})\\s*月\\s*${CALENDAR_DAY_SEP_SRC}(\\d{1,2})\\s*[日号]\\s*[~至到\\-–—]\\s*(\\d{1,2})\\s*月\\s*${CALENDAR_DAY_SEP_SRC}(\\d{1,2})\\s*[日号]$`);
  const sameMonthDayRangeRe = new RegExp(`^(\\d{1,2})\\s*月\\s*${CALENDAR_DAY_SEP_SRC}(\\d{1,2})(?:\\s*[日号]\\s*[~至到\\-–—]|\\s*[~至到])\\s*(\\d{1,2})\\s*[日号]$`);
  const singleMonthDayRe = new RegExp(`^(\\d{1,2})\\s*月\\s*${CALENDAR_DAY_SEP_SRC}(\\d{1,2})\\s*[日号]$`);
  const monthlyDayRangeRe = new RegExp(`^每月\\s*${CALENDAR_DAY_SEP_SRC}(\\d{1,2})(?:\\s*[日号]\\s*[~至到\\-–—]|\\s*[~至到])\\s*(\\d{1,2})\\s*[日号]$`);
  const monthlyDayRe = new RegExp(`^每月\\s*${CALENDAR_DAY_SEP_SRC}(\\d{1,2})\\s*[日号]$`);
  const singleMonthRe = /^(\d{1,2})\s*月$/;

  for (const token of tokens) {
    if (/^(?:星期|周|礼拜)[一二三四五六日天]/.test(token)) {
      return { valid: false, error: '出现日期仅填写月份或日期，星期请填写在「星期」字段', raw };
    }
    const mr = monthRangeRe.exec(token);
    if (mr) {
      const a = Number(mr[1]), b = Number(mr[2]);
      if (a < 1 || a > 12 || b < 1 || b > 12) {
        return { valid: false, error: '出现日期月份必须在 1–12 之间', raw };
      }
      let cur = a;
      for (let step = 0; step < 12; step++) {
        months.add(cur);
        if (cur === b) break;
        cur = (cur % 12) + 1;
      }
      continue;
    }
    const cmdr = crossMonthDayRangeRe.exec(token);
    if (cmdr) {
      const m1 = Number(cmdr[1]), d1 = Number(cmdr[2]), m2 = Number(cmdr[3]), d2 = Number(cmdr[4]);
      if (m1 < 1 || m1 > 12 || m2 < 1 || m2 > 12) {
        return { valid: false, error: '出现日期月份必须在 1–12 之间', raw };
      }
      if (d1 < 1 || d1 > 30 || d2 < 1 || d2 > 30) {
        return { valid: false, error: '出现日期日号必须在 1–30 之间（阿斯塔利亚历法每月30日）', raw };
      }
      const startIdx = (m1 - 1) * 30 + (d1 - 1);
      const endIdx = (m2 - 1) * 30 + (d2 - 1);
      let cur = startIdx;
      for (let step = 0; step < 360; step++) {
        addMonthDay(Math.floor(cur / 30) + 1, (cur % 30) + 1);
        if (cur === endIdx) break;
        cur = (cur + 1) % 360;
      }
      continue;
    }
    const smdr = sameMonthDayRangeRe.exec(token);
    if (smdr) {
      const m = Number(smdr[1]), d1 = Number(smdr[2]), d2 = Number(smdr[3]);
      if (m < 1 || m > 12) {
        return { valid: false, error: '出现日期月份必须在 1–12 之间', raw };
      }
      if (d1 < 1 || d1 > 30 || d2 < 1 || d2 > 30 || d1 > d2) {
        return { valid: false, error: '出现日期日号必须在 1–30 之间（阿斯塔利亚历法每月30日）', raw };
      }
      for (let d = d1; d <= d2; d++) addMonthDay(m, d);
      continue;
    }
    const md = singleMonthDayRe.exec(token);
    if (md) {
      const m = Number(md[1]), d = Number(md[2]);
      if (m < 1 || m > 12) {
        return { valid: false, error: '出现日期月份必须在 1–12 之间', raw };
      }
      if (d < 1 || d > 30) {
        return { valid: false, error: '出现日期日号必须在 1–30 之间（阿斯塔利亚历法每月30日）', raw };
      }
      addMonthDay(m, d);
      continue;
    }
    const mdr = monthlyDayRangeRe.exec(token);
    if (mdr) {
      const d1 = Number(mdr[1]), d2 = Number(mdr[2]);
      if (d1 < 1 || d1 > 30 || d2 < 1 || d2 > 30 || d1 > d2) {
        return { valid: false, error: '出现日期日号必须在 1–30 之间（阿斯塔利亚历法每月30日）', raw };
      }
      for (let d = d1; d <= d2; d++) daysOfMonth.add(d);
      continue;
    }
    const dm = monthlyDayRe.exec(token);
    if (dm) {
      const d = Number(dm[1]);
      if (d < 1 || d > 30) {
        return { valid: false, error: '出现日期日号必须在 1–30 之间（阿斯塔利亚历法每月30日）', raw };
      }
      daysOfMonth.add(d);
      continue;
    }
    const mo = singleMonthRe.exec(token);
    if (mo) {
      const m = Number(mo[1]);
      if (m < 1 || m > 12) {
        return { valid: false, error: '出现日期月份必须在 1–12 之间', raw };
      }
      months.add(m);
      continue;
    }
    return { valid: false, error: `无法解析出现日期片段：${token}`, raw };
  }

  if (monthDays.length && daysOfMonth.size) {
    return { valid: false, error: '出现日期不可同时混写具体月日与每月几日', raw };
  }
  const hasConstraint = Boolean(months.size || monthDays.length || daysOfMonth.size);
  if (!hasConstraint) {
    return { valid: false, error: '出现日期未解析出有效日期条件', raw };
  }
  return {
    valid: true,
    hasConstraint: true,
    ...(months.size ? { months: [...months] } : {}),
    ...(monthDays.length ? { monthDays } : {}),
    ...(daysOfMonth.size ? { daysOfMonth: [...daysOfMonth].sort((a, b) => a - b) } : {}),
    raw
  };
}

function parseCalendarAppearTimeLegacy(rawText) {
  const raw = String(rawText ?? '').trim();
  if (!raw) return null;
  const normalized = calendarNormalizeScheduleInput(raw);
  let clockWindow = null;
  let clockWindows = null;
  let datePart = normalized;
  const bracketMatch = /\[([^\]]*)\]\s*$/.exec(normalized);
  if (bracketMatch) {
    const parsedClock = parseCalendarClockWindow(`[${bracketMatch[1]}]`);
    if (!parsedClock || !parsedClock.valid) {
      return { valid: false, error: parsedClock?.error || '出现时间时刻区间格式须为 [HH:MM, HH:MM]', raw };
    }
    clockWindow = parsedClock.clockWindow;
    clockWindows = parsedClock.clockWindows;
    datePart = normalized.slice(0, bracketMatch.index).trim();
  }
  if (/[\[\]]/.test(datePart)) {
    return { valid: false, error: '出现时间时刻区间仅可置于末尾且须成对闭合（多段请拆分为「出现日期」与「时刻」字段）', raw };
  }
  let dateResult = null;
  let weekdayResult = null;
  if (datePart) {
    const tokens = datePart.split(/[、,;；]+/).map(s => s.trim()).filter(Boolean);
    const hasWeekday = tokens.some(t => /^(?:星期|周|礼拜)[一二三四五六日天]/.test(t));
    const hasDate = tokens.some(t => !/^(?:星期|周|礼拜)[一二三四五六日天]/.test(t));
    if (hasWeekday && hasDate) {
      const monthOnly = tokens.filter(t => !/^(?:星期|周|礼拜)[一二三四五六日天]/.test(t));
      const weekOnly = tokens.filter(t => /^(?:星期|周|礼拜)[一二三四五六日天]/.test(t));
      const parsedDate = parseCalendarAppearDateExpr(monthOnly.join('、'));
      if (!parsedDate?.valid) return { valid: false, error: parsedDate?.error || '出现时间日期片段无效', raw };
      if (parsedDate.monthDays?.length || parsedDate.daysOfMonth?.length) {
        return { valid: false, error: '出现时间第二层不可同时混写日期与周几', raw };
      }
      const parsedWk = parseCalendarWeekdayExpr(weekOnly.join('、'));
      if (!parsedWk?.valid) return { valid: false, error: parsedWk?.error || '出现时间星期片段无效', raw };
      dateResult = parsedDate;
      weekdayResult = parsedWk;
    } else if (hasWeekday) {
      weekdayResult = parseCalendarWeekdayExpr(datePart);
      if (!weekdayResult?.valid) return { valid: false, error: weekdayResult?.error || '出现时间星期片段无效', raw };
    } else {
      dateResult = parseCalendarAppearDateExpr(datePart);
      if (!dateResult?.valid) return { valid: false, error: dateResult?.error || '出现时间日期片段无效', raw };
    }
  }
  const hasConstraint = Boolean(
    dateResult?.months?.length || dateResult?.monthDays?.length || dateResult?.daysOfMonth?.length ||
    weekdayResult?.weekdays?.length || clockWindow
  );
  if (!hasConstraint) {
    return { valid: false, error: '出现时间未解析出有效时间条件', raw };
  }
  return {
    valid: true,
    hasConstraint: true,
    ...(dateResult?.months?.length ? { months: dateResult.months } : {}),
    ...(dateResult?.monthDays?.length ? { monthDays: dateResult.monthDays } : {}),
    ...(dateResult?.daysOfMonth?.length ? { daysOfMonth: dateResult.daysOfMonth } : {}),
    ...(weekdayResult?.weekdays?.length ? { weekdays: weekdayResult.weekdays } : {}),
    ...(clockWindow ? { clockWindow, clockWindows } : {}),
    raw
  };
}

function compileCalendarSchedule({ dateText = '', weekdayText = '', clockText = '', legacyText = '' } = {}) {
  const cleanDate = String(dateText ?? '').trim();
  const cleanWeekday = String(weekdayText ?? '').trim();
  const cleanClock = String(clockText ?? '').trim();
  const cleanLegacy = String(legacyText ?? '').trim();
  if (!cleanDate && !cleanWeekday && !cleanClock && !cleanLegacy) return null;

  const errors = [];
  let base = null;
  if (cleanLegacy) {
    base = parseCalendarAppearTimeLegacy(cleanLegacy);
    if (base && !base.valid) errors.push({ fieldPath: '出现时间', error: base.error });
  }
  let parsedDate = null;
  if (cleanDate) {
    parsedDate = parseCalendarAppearDateExpr(cleanDate);
    if (parsedDate && !parsedDate.valid) errors.push({ fieldPath: '出现日期', error: parsedDate.error });
  }
  let parsedWeekday = null;
  if (cleanWeekday) {
    parsedWeekday = parseCalendarWeekdayExpr(cleanWeekday);
    if (parsedWeekday && !parsedWeekday.valid) errors.push({ fieldPath: '星期', error: parsedWeekday.error });
  }
  let parsedClock = null;
  if (cleanClock) {
    parsedClock = parseCalendarClockWindow(cleanClock);
    if (parsedClock && !parsedClock.valid) errors.push({ fieldPath: '时刻', error: parsedClock.error });
  }
  if (errors.length) {
    return {
      valid: false,
      error: errors[0].error,
      fieldPath: errors[0].fieldPath,
      errors,
      raw: [cleanDate, cleanWeekday, cleanClock, cleanLegacy].filter(Boolean).join(' | ')
    };
  }

  const months = parsedDate?.hasConstraint ? parsedDate.months : (!cleanDate ? base?.months : undefined);
  const monthDays = parsedDate?.hasConstraint ? parsedDate.monthDays : (!cleanDate ? base?.monthDays : undefined);
  const daysOfMonth = parsedDate?.hasConstraint ? parsedDate.daysOfMonth : (!cleanDate ? base?.daysOfMonth : undefined);
  const weekdays = parsedWeekday?.hasConstraint ? parsedWeekday.weekdays : (!cleanWeekday ? base?.weekdays : undefined);
  const clockWindows = parsedClock?.hasConstraint ? parsedClock.clockWindows : (!cleanClock ? base?.clockWindows : undefined);
  const clockWindow = clockWindows?.[0] || (!cleanClock ? base?.clockWindow : undefined);
  const hasConstraint = Boolean(months?.length || monthDays?.length || daysOfMonth?.length || weekdays?.length || clockWindow);

  return {
    valid: true,
    hasConstraint,
    ...(months?.length ? { months } : {}),
    ...(monthDays?.length ? { monthDays } : {}),
    ...(daysOfMonth?.length ? { daysOfMonth } : {}),
    ...(weekdays?.length ? { weekdays } : {}),
    ...(clockWindow ? { clockWindow, ...(clockWindows?.length ? { clockWindows } : {}) } : {}),
    ...(cleanDate ? { appearDateText: cleanDate } : {}),
    ...(cleanWeekday ? { appearWeekdayText: cleanWeekday } : {}),
    ...(cleanClock ? { appearClockText: cleanClock } : {}),
    raw: [cleanDate, cleanWeekday, cleanClock, cleanLegacy].filter(Boolean).join(' | ')
  };
}

function calendarClockWindowMatches(win, time) {
  if (!win || !time) return true;
  const { startMin, endMin, overnight } = win;
  if (time.hasExplicitClock === true && Number.isFinite(Number(time.hour))) {
    const curMin = Number(time.hour) * 60 + (Number.isFinite(Number(time.minute)) ? Number(time.minute) : 0);
    return overnight ? (curMin >= startMin || curMin <= endMin) : (curMin >= startMin && curMin <= endMin);
  }
  const periodRanges = CALENDAR_PERIOD_MINUTE_RANGES[time.periodId] || [];
  const winRanges = overnight ? [[startMin, 1439], [0, endMin]] : [[startMin, endMin]];
  return periodRanges.some(([ps, pe]) => winRanges.some(([ws, we]) => Math.max(ps, ws) <= Math.min(pe, we)));
}

function evaluateCalendarSchedule(schedule, view) {
  if (!schedule) return true;
  if (!schedule.valid) return false;
  if (schedule.hasConstraint === false) return true;
  if (view?.timeProvisional === true) return false;
  const t = view?.time;
  if (!t) return false;
  const month = Number(t.month);
  // Use raw day for fixed-date matching so Gregorian day=31 does not duplicate day=30 fixed phenology.
  const exactDay = t.day != null ? Number(t.day) : (t.canonicalDay != null ? Number(t.canonicalDay) : null);
  const weekdayChar = t.weekdayChar || '';

  if (schedule.months?.length && !schedule.months.includes(month)) return false;
  if (schedule.monthDays?.length) {
    if (exactDay == null || !schedule.monthDays.some(md => md.month === month && md.day === exactDay)) return false;
  }
  if (schedule.daysOfMonth?.length) {
    if (exactDay == null || !schedule.daysOfMonth.includes(exactDay)) return false;
  }
  if (schedule.weekdays?.length) {
    if (!weekdayChar || !schedule.weekdays.includes(weekdayChar)) return false;
  }
  const windows = Array.isArray(schedule.clockWindows) && schedule.clockWindows.length
    ? schedule.clockWindows
    : (schedule.clockWindow ? [schedule.clockWindow] : []);
  if (windows.length && !windows.some(win => calendarClockWindowMatches(win, t))) {
    return false;
  }
  return true;
}

module.exports = { deriveSeededOpeningTime, resolveOpeningTime,
  SEASONS,
  MONTH_NAMES,
  WEEKDAYS,
  PERIODS,
  FESTIVALS,
  periodLabel,
  periodIndex,
  parseWorldTime,
  addDays,
  getCelestialState,
  parseCalendarClockWindow,
  parseCalendarWeekdayExpr,
  parseCalendarAppearDateExpr,
  parseCalendarAppearTimeLegacy,
  compileCalendarSchedule,
  evaluateCalendarSchedule
};
