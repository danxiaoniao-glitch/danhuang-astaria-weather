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

module.exports = {
  SEASONS,
  MONTH_NAMES,
  WEEKDAYS,
  PERIODS,
  FESTIVALS,
  periodFromHour,
  periodLabel,
  periodIndex,
  parseWorldTime,
  addDays,
  getCelestialState
};
