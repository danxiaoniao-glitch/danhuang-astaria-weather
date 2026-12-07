// Shared rule ids, labels and author-protocol projections. Similar labels in
// different protocols are not interchangeable (e.g. XSM 雷暴 vs dossier 雷暴).
const catalogSignalEnum = (rows, names = 'names') => Object.freeze(Object.fromEntries(rows.flatMap(row =>
  row[names].split('|').map(label => [label, row.id]))));
const catalogSignalLabels = rows => Object.freeze(Object.fromEntries(rows.map(({id,label})=>[id,label])));
const catalogSignalDisplay = (labels, codes) => Object.freeze({...labels,...Object.fromEntries(Object.entries(codes).map(([label,id])=>[label,labels[id]]))});

const PHENO_SEVERITY_ROWS = Object.freeze([
  ['trace','极轻度',1.25], ['light','轻度',1], ['moderate','中度',.75], ['severe','剧烈',.45], ['extreme','极端剧烈|极度剧烈',.08]
].map(([id,names,weight])=>Object.freeze({id,names,label:names.split('|')[0],weight})));
const PHENO_SEVERITY_CODES = catalogSignalEnum(PHENO_SEVERITY_ROWS);
const PHENO_SEVERITY_LABELS = catalogSignalLabels(PHENO_SEVERITY_ROWS);
const PHENO_SEVERITY_DISPLAY = catalogSignalDisplay(PHENO_SEVERITY_LABELS, PHENO_SEVERITY_CODES);
const PHENO_SEVERITIES = Object.freeze(PHENO_SEVERITY_ROWS.map(({label,id,weight})=>Object.freeze([label,id,weight])));
const PHENO_SEVERITY_WEIGHTS = Object.freeze(Object.fromEntries(Object.entries(PHENO_SEVERITY_CODES).map(([label,id])=>[label,PHENO_SEVERITY_ROWS.find(row=>row.id===id).weight])));

const PHENO_VALENCE_ROWS = Object.freeze([
  ['good','良性|好','祥瑞/宜人'], ['neutral','中性','时序风物'], ['bad','恶性|坏','灾兆/严酷']
].map(([id,names,hint])=>Object.freeze({id,names,label:names.split('|')[0],hint})));
const PHENO_VALENCE_LABELS = catalogSignalLabels(PHENO_VALENCE_ROWS);
const PHENO_VALENCE_CODES = Object.freeze({...catalogSignalEnum(PHENO_VALENCE_ROWS), 中:'neutral'});
const PHENO_VALENCE_DISPLAY = catalogSignalDisplay(PHENO_VALENCE_LABELS, PHENO_VALENCE_CODES);
const PHENO_VALENCE_OPTIONS = Object.freeze(PHENO_VALENCE_ROWS.map(({label,hint})=>Object.freeze([label,`${label}（${hint}）`])));

const PHENO_SLOT_ROWS = Object.freeze([
  ['heat','炽暖','炽暖','炽暖槽|热量槽|暑气槽|炽暖蓄压','热量','热'],
  ['cold','严寒','严寒','严寒槽|寒意槽|凛冬槽|严寒蓄压','寒意','寒'],
  ['drought','旱燥','旱燥','旱燥槽|干旱槽|燥气槽|旱燥蓄压','干旱','干旱'],
  ['mana','魔力','魔力','魔力槽|魔潮槽|魔力蓄压','',''],
  ['imbalance','失衡','生态失衡','失衡槽|紊乱槽|异变槽|失衡蓄压','','']
].map(([id,short,label,xsm,dossier,aftermath])=>Object.freeze({id,short,label,xsm,dossier,aftermath})));
const PHENO_SLOT_IDS = Object.freeze(PHENO_SLOT_ROWS.map(({id})=>id));
const PHENO_SLOT_OPTIONS = Object.freeze(PHENO_SLOT_ROWS.map(({id,label})=>Object.freeze([id,label])));
const PHENO_SLOT_LABELS = catalogSignalLabels(PHENO_SLOT_ROWS);
const PHENO_SLOT_SHORT_LABELS = Object.freeze(Object.fromEntries(PHENO_SLOT_ROWS.map(({id,short})=>[id,short])));
const PHENO_DRIVERS = Object.freeze(Object.fromEntries(PHENO_SLOT_ROWS.flatMap(({id,short,label})=>[[short,id],[label,id]])));
const PHENO_SLOT_DOSSIER_CODES = Object.freeze(Object.fromEntries(PHENO_SLOT_ROWS.flatMap(({id,short,label,xsm,dossier})=>
  [short,label,...(id==='imbalance'?[]:[xsm.split('|')[0]]),dossier].filter(Boolean).map(name=>[name,id]))));
const PHENO_AFTERMATH_SLOT_CODES = Object.freeze({...PHENO_DRIVERS,...Object.fromEntries(PHENO_SLOT_ROWS.filter(row=>row.aftermath).map(({id,aftermath})=>[aftermath,id])), 安全度:'safety'});

const WEATHER_TIER_ROWS = Object.freeze([
  ['region','大区|区域','大区奇观'], ['celestial','星穹|星象','星穹'], ['micro','微观|局部','微观瞬间'],
  ['mana','魔力','魔力'], ['grace','神恩','神恩'], ['sovereign','尊位','尊位余波'], ['disaster','灾厄','灾厄']
].map(([id,names,title])=>Object.freeze({id,names,label:names.split('|')[0],title})));
const WEATHER_TIER_LABELS = catalogSignalLabels(WEATHER_TIER_ROWS);
const WEATHER_TIER_CODES = catalogSignalEnum(WEATHER_TIER_ROWS);
const WEATHER_TIER_TITLES = Object.freeze(Object.fromEntries(WEATHER_TIER_ROWS.map(({id,title})=>[id,title])));

const SKY_JUST_CLEARED_LABEL = '雨后初晴';
const SKY_WEATHER_ROWS = Object.freeze([
  ['clear','晴朗|晴','晴朗','晴朗|晴'], ['rain_light','小雨|微雨','小雨','小雨'], ['rain','雨|阴雨|降雨','下雨','雨|降水'],
  ['storm','暴雨|风暴|雷暴','暴雨','暴风'], ['snow','降雪|雪','降雪','雪|降雪'], ['mist','起雾|雾|浓雾','起雾','雾|起雾'],
  ['wind','大风|风|狂风','大风','风|起风'], ['cloudy','多云|阴','多云','多云|阴'], ['partly','间晴','间晴',''],
  ['storm:snow','暴风雪|暴雪','',''], ['storm:sand_heat','沙暴|沙尘暴','','沙暴'], ['storm:rain','','','暴雨'],
  ['storm:thunder','','','雷暴'], ['sand','','','风沙'], ['any','','任意',''], ['snow_or_cold','','降雪',''], ['clear_cold','','极寒晴夜','']
].map(([id,names,label,dossier])=>Object.freeze({id,names,label,dossier})));
const SKY_DOSSIER_WEATHER_CODES = catalogSignalEnum(SKY_WEATHER_ROWS.filter(row=>row.dossier),'dossier');
// The old phenology narrative parser treats only this subset as base weather;
// anything else can still be a named entry. Do not widen that recognition here.
const PHENO_WEATHER_PREDICATES = Object.freeze({
  ...Object.fromEntries(['暴风','暴雨','雷暴','起风','风沙','沙暴','雨','降水','雪'].map(label=>[label,SKY_DOSSIER_WEATHER_CODES[label]])),
  风暴:'storm',暴雪:'storm:snow',强风:'wind',扬沙:'sand',沙尘暴:'storm:sand_heat',太阳雨:'name:太阳雨'
});
const SKY_AUTHORING_LABELS = catalogSignalLabels(SKY_WEATHER_ROWS.filter(row=>row.label));
const SKY_AUTHORING_CODES = Object.freeze(Object.fromEntries(SKY_WEATHER_ROWS.filter(row=>row.label).map(({id,label})=>[label,id])));
const SKY_SIGNAL_ALIASES = Object.freeze({mist:'fog',wind:'gale'});
const SKY_SIGNAL_LABELS = Object.freeze({clear:SKY_AUTHORING_LABELS.clear,partly:'少云',cloudy:SKY_AUTHORING_LABELS.cloudy,overcast:'阴天',fog:'雾',gale:SKY_AUTHORING_LABELS.wind,rain_light:SKY_AUTHORING_LABELS.rain_light,rain:'雨',storm:'暴风雨',snow:'雪',disaster:WEATHER_TIER_LABELS.disaster});
const CELESTIAL_SIGNAL_LABELS = Object.freeze({manaTide:'满月涨潮',manaEbb:'新月落潮',meteorPeak:'流星雨峰值',cometPeak:'彗星峰值',ringVisible:'星环可见',eternalNight:'永夜',arcticWhiteNight:'极地白夜'});

module.exports = { PHENO_SEVERITY_ROWS, PHENO_SEVERITY_CODES, PHENO_SEVERITY_LABELS, PHENO_SEVERITY_DISPLAY, PHENO_SEVERITIES, PHENO_SEVERITY_WEIGHTS,
  PHENO_VALENCE_ROWS, PHENO_VALENCE_LABELS, PHENO_VALENCE_CODES, PHENO_VALENCE_DISPLAY, PHENO_VALENCE_OPTIONS,
  PHENO_SLOT_ROWS, PHENO_SLOT_IDS, PHENO_SLOT_OPTIONS, PHENO_SLOT_LABELS, PHENO_SLOT_SHORT_LABELS, PHENO_DRIVERS, PHENO_SLOT_DOSSIER_CODES, PHENO_AFTERMATH_SLOT_CODES,
  WEATHER_TIER_ROWS, WEATHER_TIER_LABELS, WEATHER_TIER_CODES, WEATHER_TIER_TITLES,
  SKY_JUST_CLEARED_LABEL, SKY_WEATHER_ROWS, SKY_DOSSIER_WEATHER_CODES, PHENO_WEATHER_PREDICATES, SKY_AUTHORING_LABELS, SKY_AUTHORING_CODES, SKY_SIGNAL_ALIASES, SKY_SIGNAL_LABELS, CELESTIAL_SIGNAL_LABELS };
