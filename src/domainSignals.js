const { REGIONS } = require('./regions');
const { SEASONS, MONTH_NAMES, PERIODS } = require('./calendar');
const { ENVIRONMENT_WEATHER_SEVERITY, environmentSeasonIndex, readPhenologySiteTags } = require('./envKernel');

const DOMAIN_SIGNAL_REGISTRY = Object.create(null);
const domainSignalSpecs = new Map();
const domainSignalKinds = ['range', 'enum-multi', 'flags', 'tag-match', 'keyword-any'];

const { getGeoRevision, effGeoResolveScope, effGeoMatchesScope, getEffectiveGeo } = require('./effectiveGeo');
let domainGeoOptionsRev = -1;
const domainGeoOptions = new Map(), domainTypedOptions = new WeakMap();
function refreshGeoSignalOptions() { domainGeoOptionsRev=-1; domainGeoOptions.clear(); }
function domainReadGeoOptions(id) {
  const revision=getGeoRevision();
  if(revision!==domainGeoOptionsRev){refreshGeoSignalOptions();domainGeoOptionsRev=revision;}
  if(!domainGeoOptions.has(id)){
    const tuples=id==='geo.regions'?REGIONS.map(r=>[r.id,r.shortName]):REGIONS.flatMap(r=>r.subRegions.map(s=>[s.id,s.name,r.id]));
    domainGeoOptions.set(id,Object.freeze(tuples.map(row=>Object.freeze(row))));
  }
  return domainGeoOptions.get(id);
}
const DOMAIN_EMPTY_OPTIONS = Object.freeze([]);
function resolveSignalOptions(sigOrKey) {
  const spec=getDomainSignal(typeof sigOrKey==='string'?sigOrKey:sigOrKey?.id), options=spec?.options;
  if(!options)return DOMAIN_EMPTY_OPTIONS;
  if(!domainTypedOptions.has(options)){
    const geo=spec.id==='geo.subRegions'?getEffectiveGeo():null;
    domainTypedOptions.set(options,Object.freeze(options.map(([value,label,regionId])=>{
      const group=geo?.regionById[regionId]?.shortName;
      return Object.freeze(group?{value,label:`${group} · ${label}`,group,regionId,searchText:[value,label,group,...geo.subRegionById[value].keywords].join(' ')}:{value,label});
    })));
  }
  return domainTypedOptions.get(options);
}
function registerSignal(spec) {
  if (typeof spec?.id !== 'string' || !/^[\w-]+(?:\.[\w-]+)+$/.test(spec.id) || !domainSignalKinds.includes(spec.kind) || typeof spec.read !== 'function') {
    throw new TypeError('Invalid domain signal');
  }
  if (domainSignalSpecs.has(spec.id)) throw new Error(`Duplicate domain signal: ${spec.id}`);
  const value = { ...spec, stage: spec.stage ?? 'runtime',
    ...(spec.options ? { options: Object.freeze(spec.options.map(option => Object.freeze([...option]))) } : {}),
    ...(spec.dependsOnDomains ? { dependsOnDomains: Object.freeze([...spec.dependsOnDomains]) } : {}) };
  if(spec.geoOptions)Object.defineProperty(value,'options',{enumerable:true,get:()=>domainReadGeoOptions(spec.id)});
  Object.freeze(value);
  domainSignalSpecs.set(value.id, value);
  Object.defineProperty(DOMAIN_SIGNAL_REGISTRY, value.id, { configurable: true, enumerable: true, get: () => value });
  return () => {
    if (domainSignalSpecs.get(value.id) !== value) return false;
    domainSignalSpecs.delete(value.id);
    delete DOMAIN_SIGNAL_REGISTRY[value.id];
    return true;
  };
}

function listDomainSignals() { return [...domainSignalSpecs.values()]; }
function getDomainSignal(id) { return domainSignalSpecs.get(id); }
function readSignalValue(id, ctx = {}) { return getDomainSignal(id)?.read(ctx); }

const domainSignalSlotLabels = { heat: '炽暖', cold: '严寒', drought: '旱燥', mana: '魔力', imbalance: '生态失衡' };
const domainSignalEnv = ctx => ctx.envView ?? ctx.blackboard?.base?.environment ?? ctx.snapshot?.environment ?? {};
const domainSignalPhenology = ctx => ctx.phenologyState ?? ctx.phenology ?? ctx.upstream?.phenology;
const domainSignalArray = value => value == null ? [] : Array.isArray(value) ? value : value instanceof Set ? [...value] : [value];
const domainSignalWeatherAliases = { mist: 'fog', wind: 'gale' };
const domainSignalWeatherLabels = { clear:'晴朗', partly:'少云', cloudy:'多云', overcast:'阴天', fog:'雾', gale:'大风', rain_light:'小雨', rain:'雨', storm:'暴风雨', snow:'雪', disaster:'灾厄' };
const domainSignalSkyKind = kind => Object.hasOwn(domainSignalWeatherAliases, kind) ? domainSignalWeatherAliases[kind] : kind;
const domainSignalSiteLabels = { coast:'海岸', forest:'森林', cold:'高寒', desert:'荒漠', swamp:'沼泽', volcanic:'火山', citySquare:'城镇', indoor:'室内', sanctuary:'结界庇护' };
const domainSignalCelestialLabels = { manaTide:'满月涨潮', manaEbb:'新月落潮', meteorPeak:'流星雨峰值', cometPeak:'彗星峰值', ringVisible:'星环可见', eternalNight:'永夜', arcticWhiteNight:'极地白夜' };
const domainSignalValenceLabels = { good:'良性', neutral:'中性', bad:'恶性' };

function domainSignalSiteTags(ctx) {
  const loc = domainSignalEnv(ctx).location;
  if (!loc) return undefined;
  const { tags } = readPhenologySiteTags(loc);
  if (tags.has('volcano')) tags.add('volcanic');
  if (loc.isOutdoor === false) tags.add('indoor');
  if (loc.sanctuary) tags.add('sanctuary');
  return [...tags];
}

function domainSignalWeatherNames(ctx) {
  const state = ctx.weather ?? ctx.upstream?.weather;
  const snap = ctx.snapshot ?? state?.snapshot;
  if (!snap && !state) return undefined;
  const tags = new Set();
  const local = snap?.currentSubRegion ?? snap?.currentRegion;
  for (const event of [local?.special, snap?.localSurprise, ...domainSignalArray(snap?.globalPhenomena),
    ...domainSignalArray(state?.active), ...domainSignalArray(state?.weatherNames)]) {
    if (!event) continue;
    if (typeof event === 'string') tags.add(event);
    else for (const tag of [event.name, event.kind, event.tier, event.tagLabel, event.entry?.tier]) if (tag) tags.add(tag);
  }
  for (const kind of [domainSignalEnv(ctx).specialKind, domainSignalEnv(ctx).localSurpriseKind]) if (kind) tags.add(kind);
  return [...tags];
}

function domainSignalCreatureTags(ctx) {
  const state = ctx.creature ?? ctx.upstream?.creature;
  if (!state) return undefined;
  const tags = new Set();
  const add = item => {
    if (!item) return;
    if (typeof item === 'string') { tags.add(item); tags.add(item.replace(/^creature:/, '')); return; }
    for (const tag of [item.name, item.codexId, item.category, item.classification, item.sourceGroup, item.lifeLevel?.text, ...domainSignalArray(item.tags)]) if (tag) tags.add(tag);
    for (const level of domainSignalArray(item.lifeLevels ?? item.tier)) { tags.add(String(level)); tags.add(`T${level}`); }
  };
  const entries = ctx.creatureCatalog?.all ?? [];
  for (const id of [state.pickedId, state.revealedId, state.scene?.id, state.scene?.codexId, ...domainSignalArray(state.pickedIds)]) {
    if (!id) continue;
    add(id);
    add(ctx.creatureCatalog?.byId?.[id] ?? entries.find(item => (item.codexId ?? item.id) === id));
  }
  for (const item of [...domainSignalArray(state.active), ...domainSignalArray(state.present), ...domainSignalArray(state.tags)]) add(item);
  return [...tags];
}

function domainSignalPhenomena(ctx, field) {
  const state = domainSignalPhenology(ctx);
  if (!state) return undefined;
  const labels = { 良性:'good', 中性:'neutral', 恶性:'bad' };
  return [...new Set(domainSignalArray(state.active).flatMap(entry => {
    if (field === 'name') return typeof entry === 'string' ? [entry] : entry?.name ? [entry.name] : [];
    const label = entry?.valence ?? entry?.rule?.valence ?? entry?.categoryLabel ?? entry?.category;
    if (Object.hasOwn(domainSignalValenceLabels,label)) return [label];
    return Object.hasOwn(labels,label) ? [labels[label]] : [];
  }))];
}

const domainSignalChatLine = line => typeof line === 'string' ? line : line?.message ?? line?.mes ?? line?.text ?? line?.content;
function domainSignalChatKeywords(ctx) {
  const turn = ctx.turnCtx ?? {};
  const source = ctx.recentChatText ?? turn.recentChatText ?? ctx.chatHistory ?? turn.chatHistory ?? turn.chat;
  if (source != null) return domainSignalArray(source).map(domainSignalChatLine).filter(text => typeof text === 'string' && text.trim()).slice(-2).join('\n');
  const fallback = [...domainSignalArray(turn.recentAiTexts).slice(0,1), ...domainSignalArray(turn.recentUserTexts).slice(0,1)];
  return fallback.length ? fallback.join('\n') : undefined;
}

function domainSignalRange(id, label, min, max, read, stage) { registerSignal({ id, label, kind:'range', min, max, read, stage }); }
function domainSignalDiscrete(id, label, kind, options, read) { registerSignal({ id, label, kind, options, read }); }
for (const [id, label, alias] of [['temperature','寒暑轴','temp'],['moisture','水汽轴','moist'],['mana','魔力轴','magic'],['safety','动态安全度'],['intensity','气候剧烈度']]) {
  domainSignalRange(`axis.${id}`,label,0,100,ctx => domainSignalEnv(ctx).axes?.[id] ?? domainSignalEnv(ctx).axes?.[alias]);
}
domainSignalRange('axis.celsius','体感摄氏度',-40,50,ctx => domainSignalEnv(ctx).axes?.celsius);
domainSignalRange('ecology.habitatSafety','魔物有效生境安全度',0,100,ctx => domainSignalEnv(ctx).ecology?.habitatSafety);
for (const [key,label] of Object.entries(domainSignalSlotLabels)) domainSignalRange(`slot.${key}`,`物候槽·${label}`,0,155,ctx => {
  const slot = domainSignalPhenology(ctx)?.slots?.[key];
  return typeof slot === 'number' ? slot : slot?.value ?? ctx.blackboard?.base?.pressure?.[key];
});
registerSignal({id:'geo.regions',label:'适用大区',kind:'enum-multi',geoOptions:true,read:ctx=>domainSignalEnv(ctx).location?.regionId});
registerSignal({id:'geo.subRegions',label:'专属子区',kind:'enum-multi',geoOptions:true,read:ctx=>domainSignalEnv(ctx).location?.subRegionId});
domainSignalDiscrete('geo.siteTags','场所标签','flags',Object.entries(domainSignalSiteLabels),domainSignalSiteTags);
domainSignalDiscrete('geo.gateMode','聚落安全分档','enum-multi',[['wild','荒野'],['city','城邦人居'],['sanctuary','结界庇护']],ctx => domainSignalEnv(ctx).ecology?.gateMode);
domainSignalDiscrete('time.seasons','四季倾向','enum-multi',[...new Set(SEASONS)].map((s,i) => [i,s]),ctx => {
  const time = domainSignalEnv(ctx).time;
  return time ? time.seasonIndex ?? (time.month != null || time.totalSlots != null ? environmentSeasonIndex(time) : undefined) : undefined;
});
domainSignalDiscrete('time.months','适用月份','enum-multi',MONTH_NAMES.map((_,i) => [i+1,`${i+1}月`]),ctx => domainSignalEnv(ctx).time?.month);
domainSignalDiscrete('time.periods','触发时段','enum-multi',PERIODS.map(p => [p.id,p.label]),ctx => domainSignalEnv(ctx).time?.periodId);
domainSignalDiscrete('sky.weatherKinds','基础天色','enum-multi',[...new Set([...Object.keys(ENVIRONMENT_WEATHER_SEVERITY).map(domainSignalSkyKind),'overcast'])].map(k => [k,domainSignalWeatherLabels[k]]),ctx => {
  const weather = domainSignalEnv(ctx).weather;
  return domainSignalSkyKind(typeof weather === 'string' ? weather : weather?.kind);
});
domainSignalDiscrete('celestial.gates','天文与潮汐窗口','flags',Object.entries(domainSignalCelestialLabels),ctx => {
  const sky = domainSignalEnv(ctx).celestial ?? ctx.snapshot?.celestial;
  if (!sky) return undefined;
  return Object.keys(domainSignalCelestialLabels).filter(k => (sky[k] ?? sky.blueMoon?.[k]) === true);
});
domainSignalDiscrete('upstream.weatherNames','激活天象','tag-match',undefined,domainSignalWeatherNames);
domainSignalDiscrete('upstream.creatureTags','在场魔物','tag-match',undefined,domainSignalCreatureTags);
domainSignalDiscrete('upstream.phenomenaValence','现象分类','enum-multi',Object.entries(domainSignalValenceLabels),ctx => domainSignalPhenomena(ctx,'valence'));
domainSignalDiscrete('upstream.phenomenaNames','激活现象','tag-match',undefined,ctx => domainSignalPhenomena(ctx,'name'));
domainSignalDiscrete('context.chatKeywords','正文关键词','keyword-any',undefined,domainSignalChatKeywords);
domainSignalRange('ecology.vitality','生机丰饶度',0,100,ctx => ctx.blackboard?.ecology?.vitality ?? domainSignalEnv(ctx).ecology?.vitality ?? 50,'runtime');
domainSignalRange('ecology.humanActivity','人烟喧嚣度',0,100,ctx => ctx.blackboard?.ecology?.humanActivity ?? domainSignalEnv(ctx).ecology?.humanActivity ?? 50,'runtime');
domainSignalRange('atmosphere.windSpeed','环流风速',0,10,ctx => ctx.blackboard?.atmosphere?.windSpeed ?? domainSignalEnv(ctx).atmosphere?.windSpeed ?? 0,'runtime');

const DOMAIN_SIGNAL_PRESETS = Object.freeze({
  '极简地域时令': Object.freeze(['geo.regions','time.seasons']),
  '气候三轴与晴雨': Object.freeze(['geo.regions','sky.weatherKinds','axis.temperature','axis.moisture','axis.mana']),
  '五槽物候与跨系统伴生': Object.freeze([...Object.keys(domainSignalSlotLabels).map(k => `slot.${k}`),'upstream.weatherNames','upstream.phenomenaNames','context.chatKeywords'])
});

function domainSignalRecord(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function normalizeCustomRule(rawRule) {
  const raw = domainSignalRecord(rawRule);
  const aliases = { temp:'temperature', moist:'moisture', magic:'mana' };
  const ranges = Object.fromEntries(Object.entries(domainSignalRecord(raw.axes)).map(([k,v]) => [`axis.${Object.hasOwn(aliases,k) ? aliases[k] : k}`,v]));
  const upstream = Object.fromEntries(Object.entries(domainSignalRecord(raw.upstream)).map(([k,v]) => [k.includes('.') ? k : k === 'chatKeywords' ? 'context.chatKeywords' : `upstream.${k}`,v]));
  const { axes, signals, ...rest } = raw;
  const legacySub=domainSignalRecord(signals)['geo.subRegions'];
  const weight = (typeof raw.weight === 'number' || typeof raw.weight === 'string') ? Number(raw.weight) : NaN;
  return { ...rest, weight: Number.isFinite(weight) && weight > 0 ? weight : 1,
    ranges: { ...ranges, ...domainSignalRecord(raw.ranges) }, in: { ...(Array.isArray(legacySub)?{'geo.subRegions':legacySub}:{}), ...domainSignalRecord(raw.in) }, flags: { ...domainSignalRecord(raw.flags) }, upstream };
}

function evaluateCustomDomainRule(rawRule, ctx = {}, { onMissingSignal = 'ignore' } = {}) {
  const rule = normalizeCustomRule(rawRule), results = [];
  for (const [group, conditions] of [['ranges',rule.ranges],['in',rule.in],['flags',rule.flags],['upstream',rule.upstream]]) {
    for (const [id, expected] of Object.entries(conditions)) {
      if (expected == null || (Array.isArray(expected) && !expected.length)) continue;
      const spec = getDomainSignal(id);
      const value = spec?.read(ctx);
      const numeric = group === 'ranges' || spec?.kind === 'range';
      const missing = !spec || value == null || (numeric && !Number.isFinite(value));
      let matched;
      if (group==='in' && (id==='geo.regions'||id==='geo.subRegions') && domainSignalEnv(ctx).location?.regionId) {
        const loc=domainSignalEnv(ctx).location, choices=domainSignalArray(expected);
        matched=effGeoMatchesScope(effGeoResolveScope(id==='geo.regions'?{regionIds:choices}:{subRegionIds:choices}),loc.regionId,loc.geoScopeSubRegionId===null?null:loc.subRegionId);
      } else if (missing) matched = onMissingSignal === 'ignore';
      else if (numeric) {
        const [min,max] = Array.isArray(expected) ? expected : [expected.min,expected.max];
        matched = value >= (min ?? -Infinity) && value <= (max ?? Infinity) && (min != null || max != null);
      } else if (spec.kind === 'keyword-any') {
        const text = String(value).normalize('NFKC').toLowerCase();
        matched = domainSignalArray(expected).some(key => typeof key === 'string' && key.trim() && text.includes(key.trim().normalize('NFKC').toLowerCase()));
      } else {
        const normalize = id === 'sky.weatherKinds' ? domainSignalSkyKind : v => v;
        const choices = domainSignalArray(expected).map(normalize);
        matched = domainSignalArray(value).some(item => choices.includes(normalize(item)));
      }
      results.push({ id, group, value, expected, matched, missing });
    }
  }
  return { active: results.every(result => result.matched), weight: rule.weight, results };
}

module.exports = { DOMAIN_SIGNAL_REGISTRY, DOMAIN_SIGNAL_PRESETS, listDomainSignals, getDomainSignal, registerSignal,
  readSignalValue, normalizeCustomRule, evaluateCustomDomainRule, refreshGeoSignalOptions, resolveSignalOptions };
