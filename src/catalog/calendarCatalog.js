// Central calendar and celestial static catalog.
const CALENDAR_OPENING_HOURS = {清晨:7,上午:9,正午:12,午间:13,下午:15,傍晚:18,黄昏:18,夜晚:21,深夜:23,子夜:0};
const CALENDAR_OPENING_SEASONS = [ ['春','春季','初春'],['夏','夏季','盛夏'],['秋','秋季','金秋','深秋'],['冬','冬季','寒冬','隆冬'] ];
const CALENDAR_SEASON_LABELS = Object.freeze(CALENDAR_OPENING_SEASONS.map(([, , label]) => label));
const SEASONS = CALENDAR_SEASON_LABELS.flatMap(label => [label, label, label]);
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

// These projections distinguish point labels, prose aliases and grouped daytime.
const CALENDAR_PERIOD_TERMS = Object.freeze([
  ['morning', '清晨', '', '', ['黎明','破晓','日出','早晨'], ['上午']],
  ['noon', '正午', '白天', '白昼', ['白日'], ['午后']],
  ['dusk', '黄昏', '', '日落', ['傍晚','暮色'], []],
  ['night', '夜晚', '夜间', '深夜', ['夜行','月夜','夜空'], ['入夜','夜幕']]
].map(([id,label,ecology,qualifier,affinity,extra]) => Object.freeze({ id,label,ecology,qualifier,affinity:Object.freeze(affinity),extra:Object.freeze(extra) })));
const CALENDAR_PERIOD_LABELS = Object.freeze(Object.fromEntries(CALENDAR_PERIOD_TERMS.map(({id,label})=>[id,label])));
const CALENDAR_PERIOD_DETAIL_LABELS = Object.freeze(Object.fromEntries(CALENDAR_PERIOD_TERMS.map(({id,label,qualifier})=>[id,label+qualifier])));
const CALENDAR_PERIOD_OPTIONS = Object.freeze(Object.entries(CALENDAR_PERIOD_LABELS).map(Object.freeze));
const CALENDAR_PERIOD_IDS = Object.freeze(CALENDAR_PERIOD_OPTIONS.map(([id])=>id));

const FESTIVALS = {
  '1-1': '创生之日',
  '5-1': '夏至祭',
  '9-1': '慰灵日',
  '12-21': '冬至夜',
  '12-30': '神恩日',
  '12-31': '神恩日'
};


module.exports = { CALENDAR_OPENING_HOURS, CALENDAR_OPENING_SEASONS, CALENDAR_SEASON_LABELS, SEASONS, MONTH_NAMES, WEEKDAYS, PERIODS, CALENDAR_PERIOD_TERMS, CALENDAR_PERIOD_LABELS, CALENDAR_PERIOD_DETAIL_LABELS, CALENDAR_PERIOD_OPTIONS, CALENDAR_PERIOD_IDS, FESTIVALS };
