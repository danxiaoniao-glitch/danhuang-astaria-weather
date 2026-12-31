const { weatherLegacyPresets, WEATHER_HOST_DISASTER_EVENTS, WEATHER_CELESTIAL_HIGHLIGHTS } = require('./catalog/weatherLoreCatalog');
const { poolAdmMatchGeo } = require('./poolAdmission');
const { biomeLexScan, biomeLexAffinity } = require('./catalog/geoCatalog');
const { matchWeatherRule, normalizeWeatherEffects } = require('./weatherRuleEngine');
const { entryReferenceTokens, resolveEntryReference } = require('./entryIdentity');
const { parseLoreEntries } = require('./loreScanner');
const { SCRIPT_VERSION } = require('./versioning');
// Lightweight 0-100 Three-Axis Weather Engine + Causal Companions + Anti-Spoiler 3-Day Forecast
// Pure module: works identically in Node tests and TavernHelper browser bundle.

const { PERIODS, resolveOpeningTime, addDays, getCelestialState } = require('./calendar');
const { REGIONS, REGION_BY_ID, mapDisasterToRegions, resolveLocation, applySanctuaryText } = require('./regions');
const { effGeoMatchesScope, effGeoResolveScope, effGeoScopeParents, effGeoRegionForSite, effGeoDisasterScope, getEffectiveGeo } = require('./effectiveGeo');
const { envSiteCelestialOpts, environmentCelsius, computeRawContinentalEnvironment, sealStandardEnvironmentView, axisTier, simulateRegionAxes, pickBaseWeather, detectEternalNight, buildSubRegionLocInfo, buildRegionSchedule, computeRawSubRegion, buildStandardEnvironment, readEnvironmentTime, readEnvironmentAxes, readEnvironmentWeather } = require('./envKernel');

const { hashStr, rand01, poolAdmissionAllows, POOL_BOOST_WEIGHT } = require('./poolKernel');
const { matchMonthSet, matchPeriodSet, matchClosedRange } = require('./rulePredicates');

const TEMP_LABELS = { '-2': '极寒', '-1': '偏凉', '0': '适中', '1': '偏暖', '2': '酷热' };
const MOIST_LABELS = { '-2': '极燥', '-1': '干爽', '0': '微润', '1': '阴湿', '2': '盛潮' };
const MAGIC_LABELS = { '-2': '枯寂', '-1': '沉静', '0': '平稳', '1': '活跃', '2': '涌潮' };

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

function weatherSpecOf(e) { return e?.rule || weatherLegacyPresets[e?.name] || {}; }
function weatherCanActivate(entry) {
  return poolAdmissionAllows(entry) && weatherSpecOf(entry).pool?.randomEligible !== false;
}
function weatherCanSample(entry, catalog) {
  if (!entry || !weatherCanActivate(entry)) return false;
  const pool = weatherSpecOf(entry).pool;
  if (pool?.channel === 'global_fixed') return false;
  // Check dependencies when building plans, before a rejected step can re-enter the weighted pool.
  const ref = pool?.priorityStep?.requiresEnabled;
  if (!catalog || ref == null || ref === '') return true;
  const target = resolveEntryReference(catalog.all || Object.values(catalog.byName || {}), ref);
  return Boolean(target && !target.disabled && target.enabled !== false);
}

// Resolve against the entire catalog: an active alias must not shadow an inactive card's ID.
function weatherBindHitReferences(hits, catalog) {
  const entries = catalog?.all || Object.values(catalog?.byName || {});
  for (const hit of hits) {
    if (!hit?.entry) continue;
    hit.referenceTokens = entryReferenceTokens(hit.entry).filter(token => {
      const target = resolveEntryReference(entries, token);
      return target && target.name === hit.name && target.stableId === hit.entry.stableId;
    });
  }
}
function weatherBiomeWeight(entry, region, site) {
  return biomeLexAffinity(entry.biomeIds, biomeLexScan(site?.raw, site?.subRegion?.tags || region.tags));
}
function weatherSignal(cel,path) {return path.split('.').reduce((v,k)=>v?.[k],cel);}
function weatherFixedGlobalVisible(entry, celestial, context) {
  const rule = weatherSpecOf(entry);
  if (!weatherCanActivate(entry) || rule.effects?.globalScope !== 'always' ||
      rule.celestial?.allOfGates?.some(key => !weatherSignal(celestial,key)) ||
      (rule.celestial?.anyOfGates && !rule.celestial.anyOfGates.some(key => weatherSignal(celestial,key)))) return false;
  if (!context) return true;
  const { time = {}, location = {} } = context;
  const rid = location.regionId, sid = location.explicitSubRegionId;
  const t = rule.time || {};
  const globalFixed = rule.pool?.channel === 'global_fixed';
  return !location.isolatedSky && (globalFixed || (effGeoMatchesScope(entry.geoScope,rid,sid) &&
    (!entry.v2GeoScope || poolAdmMatchGeo(entry.v2GeoScope, {...location, geoScopeSubRegionId:sid})) &&
    (!rule.geo?.allowedRegions || rule.geo.allowedRegions.includes(rid)) &&
    t.monthsValid !== false && t.periodsValid !== false && !t.excludedMonths?.includes(time.month) &&
    matchMonthSet(time.month,t.regionMonthOverrides?.[rid] ?? t.months) &&
    matchPeriodSet(time.periodId,t.periods ?? t.allowedPeriods,{eternalNight: Boolean(celestial?.eternalNight)})));
}
function isWeatherGlobalFixedActive(entry, snapshot) {
  if (!entry || !snapshot || !weatherCanActivate(entry)) return false;
  if (Array.isArray(snapshot.globalPhenomena) && snapshot.globalPhenomena.some(g => g?.name === entry.name && weatherSpecOf(entry).effects?.globalScope === 'always')) return true;
  return Boolean(snapshot.celestial && weatherFixedGlobalVisible(entry, snapshot.celestial, snapshot));
}
function isManaResonanceConflict(entry, cel, globalNames) {
  if (!entry) return false;
  const gSet = globalNames instanceof Set ? globalNames : new Set(Array.isArray(globalNames) ? globalNames : []);
  const hasGlobalMana = Boolean((cel && cel.blueMoon && (cel.blueMoon.manaTide || cel.blueMoon.manaEbb)) || [...gSet].some(name=>weatherSpecOf({name}).pool?.channel==='global_fixed'));
  if (!hasGlobalMana) return false;
  const pool=weatherSpecOf(entry).pool;
  return pool?.channel!=='global_fixed' && (pool?.conflictWithGlobalMana ?? entry.tier==='mana');
}

function weatherIsActiveDisaster(special) {
  return special?.kind==='disaster' && special.stage!=='平息';
}

function weatherEffectOf(special) {
  if(!special?.name || special.stage==='平息')return null;
  const source = special.entry?.rule ? special.entry : { ...special.entry, name: special.entry?.name || special.name };
  return normalizeWeatherEffects(weatherSpecOf(source).effects);
}

function weatherBuildImpact(special, local, globalPhenomena, cel, inspection) {
  const axisDeltas={}, weatherEffects=[];
  let weatherSafetyDelta=0;
  const seen=new Set();
  for(const hit of [special,local,...globalPhenomena.filter(row=>row.entry&&weatherFixedGlobalVisible(row.entry,cel))]){
    if(!hit?.name||seen.has(hit.name))continue;
    seen.add(hit.name);
    if(hit.stage==='平息')continue;
    const effect=weatherEffectOf(hit)||{};
    const disasterTier=effect.disasterTier??(weatherIsActiveDisaster(hit)?'L2':undefined);
    const fallback={L1:-10,L2:-22,L3:-38}[disasterTier];
    const safety = effect.safetyDelta ?? fallback ?? (hit.kind === 'grace' ? 8 : 0);
    weatherSafetyDelta += safety;
    if (inspection) inspection.impacts.push({ source: hit === special ? 'macro' : hit === local ? 'local' : 'global',
      disasterTier, safety, delta: effect.axisDeltas, pulses: effect.slotPulses });
      for(const [key,axis] of [['temp','temperature'],['moist','moisture'],['magic','mana']]){
      const delta=effect.axisDeltas?.[key];
      if(Number.isFinite(delta))axisDeltas[axis]=(axisDeltas[axis]||0)+delta;
    }
    if(disasterTier||effect.slotPulses)weatherEffects.push({name:hit.name,kind:hit.kind,
      ...(disasterTier?{disasterTier}:{}),...(effect.slotPulses?{slotPulses:effect.slotPulses}:{}),
      ...(effect.replacesCelestialPulse?{replacesCelestialPulse:effect.replacesCelestialPulse}:{})});
  }
  return {axisDeltas,weatherEffects,...(special||local||weatherSafetyDelta?{weatherSafetyDelta}:{})};
}

function resolvePhenomenonBaseOverride(special, base, dt, cel) {
  if (!special || !base || special.stage==='平息') return base;
  const nm = String(special.name || '');
  const cond = special.entry ? special.entry.weatherCondition : '';
  const origLabel = base.overriddenFrom || base.label;
  const whiteNight = Boolean(cel && cel.arcticWhiteNight);
  const isNight = !whiteNight && (Boolean(cel && cel.eternalNight) || (dt && dt.periodId === 'night'));
  let next = null;

  const effects = weatherEffectOf(special) || {};
  if(effects.suppressBaseOverride && !effects.baseOverride)return base;
  const override = effects.baseOverride;
  if (override) {
    if ((!override.onlyWhenBaseKindsIn || override.onlyWhenBaseKindsIn.includes(base.kind)) && !override.skipKinds?.includes(base.kind)
        && !(override.skipSameIcon && base.kind==='storm' && base.icon===override.icon)) next = { label:override.label, kind:override.kind, icon:override.icon };
  } else if (special.kind==='disaster') return base;
  else if (cond==='storm' && !['rain','storm'].includes(base.kind)) next = {label:'暴雨',kind:'storm',icon:'rain'};
  else if(cond==='mist' && base.kind!=='mist') next = {label:'浓雾弥漫',kind:'mist',icon:'fog'};
  else if (cond === 'rain' && (base.kind === 'clear' || base.kind === 'wind' || base.icon === 'sand_heat')) {
    next = { label: '阴雨', kind: 'rain', icon: 'rain' };
  } else if (cond === 'snow_or_cold' && base.kind !== 'snow' && base.kind !== 'disaster') {
    next = { label: '暴风雪', kind: 'storm', icon: 'snow' };
  } else if ((cond === 'clear' || cond === 'clear_cold') && !effects.exemptClearOverride) {
    if (base.kind !== 'clear') {
      next = whiteNight
        ? { label: '白夜清辉', kind: 'clear', icon: 'celestial' }
        : { label: isNight ? '澄澈星夜' : '晴朗', kind: 'clear', icon: isNight ? 'clear_night' : 'sun' };
    }
  }

  if (!next || (next.label===base.label && next.kind===base.kind && next.icon===base.icon)) return base;
  return Object.assign({}, base, next, {
    overriddenFrom: origLabel,
    overrideBy: nm
  });
}

/**
 * Determine base weather label & icon category from simulated axes, region traits, time, and calendar.
 */
function matchEntryCondition(entry, region, dt, base, axes, cel, locInfo, allowAllTags, failures) {
  if (!entry || entry.disabled || locInfo?.isolatedSky) return weatherPlanReject(failures, 'conditions');

  // Eternal night & arctic white-night guards
  const isWhiteNight = Boolean(
    (cel && cel.arcticWhiteNight) ||
    (!cel.eternalNight && (dt.month === 5 || dt.month === 6) && dt.periodId === 'night' &&
      (locInfo?.subRegion?.whiteNightOverride ?? (region.whiteNightRegion || locInfo?.whiteNightPossible)))
  );
  const isDarkSky = !isWhiteNight && (dt.periodId === 'night' || cel.eternalNight);
  const rule = weatherSpecOf(entry);
  if (isWhiteNight && (entry.tier === 'celestial' || entry.periods?.join(',') === 'night' || rule.time?.periods?.join(',') === 'night')) return weatherPlanReject(failures, 'sky');
  const globalFixed = rule.pool?.channel === 'global_fixed';
  const sid=locInfo?.geoScopeSubRegionId !== undefined ? locInfo.geoScopeSubRegionId : locInfo?.subRegionId;
  const disjointGeo=Boolean(entry.v2GeoScope);
  if (!globalFixed && (disjointGeo ? !poolAdmMatchGeo(entry.v2GeoScope,{...locInfo,regionId:region.id,subRegionId:sid}) : !effGeoMatchesScope(entry.geoScope,region.id,sid))) return weatherPlanReject(failures, 'geo');
  const legacy=getEffectiveGeo().legacyGeoRedirects,geo=rule.geo;
  const hasLegacy=ids=>ids?.some(id=>Object.hasOwn(legacy,id));
  const patchedGeo=geo&&(hasLegacy(geo.allowedRegions)||hasLegacy(geo.regionOrMicroTags?.regionIds))?{...geo,
    ...(hasLegacy(geo.allowedRegions)?{allowedRegions:effGeoMatchesScope(effGeoResolveScope({regionIds:geo.allowedRegions}),region.id,sid)?[region.id]:[]}:{}),
    ...(hasLegacy(geo.regionOrMicroTags?.regionIds)?{regionOrMicroTags:{...geo.regionOrMicroTags,regionIds:effGeoMatchesScope(effGeoResolveScope({regionIds:geo.regionOrMicroTags.regionIds}),region.id,sid)?[region.id]:[]}}:{})}:geo;
  if (!globalFixed && !matchWeatherRule(patchedGeo!==geo?{...rule,geo:patchedGeo}:rule, { region:effGeoRegionForSite(region,locInfo?.subRegion),dt,base,axes,cel,locInfo,white:isWhiteNight,dark:isDarkSky,disjointGeo,
    celsius:rule.axes?.celsius ? environmentCelsius({temperature:axes.effectiveTemp},locInfo || {regionId:region.id},dt).celsius : undefined })) return weatherPlanReject(failures, 'conditions');
  if (globalFixed) return true;

  // Region check
  if (!disjointGeo && entry.regionIds && entry.regionIds.length > 0) {
    if (!entry.regionIds.includes(region.id)) return weatherPlanReject(failures, 'geo');
  }

  // Sub-region check (when lorebook entry targets specific sub-regions within this macro-region)
  if (!disjointGeo && !entry.geoScope && entry.subRegionIds && entry.subRegionIds.length > 0 && locInfo && locInfo.subRegionId) {
    const regSubs = (region.subRegions || []).map(sr => sr.id);
    const targetedInReg = entry.subRegionIds.filter(sid => regSubs.includes(sid));
    if (targetedInReg.length > 0 && !targetedInReg.includes(locInfo.subRegionId)) return weatherPlanReject(failures, 'geo');
  }

  // Month check
  const months = rule.time?.regionMonthOverrides?.[region.id] ?? entry.months;
  if (!matchMonthSet(dt.month, months)) return weatherPlanReject(failures, 'time');

  // Eternal night does not make daytime-only entries valid; it only keeps night-window entries eligible.
  const periods = rule.time?.periods ?? rule.time?.allowedPeriods ?? entry.periods;
  if (cel.eternalNight && Array.isArray(periods) && periods.length && !periods.includes('all') && !periods.includes('night')) return weatherPlanReject(failures, 'time');
  if (!matchPeriodSet(dt.periodId, periods, { eternalNight: Boolean(cel.eternalNight) && !Object.hasOwn(rule.time || {}, 'allowedPeriods') })) return weatherPlanReject(failures, 'time');

  const envelope = resolveEntryConditionEnvelope(entry, { region, dt, cel, base, allowAllTags });
  if (!matchClosedRange(axes.effectiveTemp, envelope.tempRange)
      || !matchClosedRange(axes.effectiveMoist, envelope.moistRange)
      || !matchClosedRange(axes.effectiveMagic, envelope.magicRange)) return weatherPlanReject(failures, 'axes');

  // General condition check
  if (!allowAllTags) {
    const cond = entry.weatherCondition;
    if (cond === 'clear' && base.kind !== 'clear') return weatherPlanReject(failures, 'base');
    if (cond === 'clear_cold' && (base.kind !== 'clear')) return weatherPlanReject(failures, 'base');
    if (cond === 'rain' && base.kind !== 'rain' && base.kind !== 'rain_light' && base.kind !== 'storm') return weatherPlanReject(failures, 'base');
    if (cond === 'storm' && base.kind !== 'storm') return weatherPlanReject(failures, 'base');
    if (cond === 'wind' && base.kind !== 'wind' && (base.kind !== 'clear' || axes.effectiveMoist === envelope.moistRange[1])) return weatherPlanReject(failures, 'base');
  }

  return true;
}

const { BLACKLIST_WEIGHT, getCandidateWeight, resolvePoolPolicy } = require('./poolKernel');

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
    if (!e || !weatherCanSample(e) || e.tier === 'disaster' || e.tier === 'mana' || e.tier === 'skip') continue;
    const idx = combined.indexOf(e.name);
    if (idx >= 0) {
      tryAdd(e.name, idx);
      if (chased.length >= 4) break;
    }
  }

  // Authored aliases and legacy poetic aliases can both name a chase target.
  const aliases = Object.values(loreCatalog.byName || {}).flatMap(e=>[...new Set([...(e.aliases || []), ...(weatherSpecOf(e).chaseAliases || [])])].map(a=>[a,e.name]));
  for (const [alias, target] of aliases) {
    if (chased.length >= 4) break;
    const e = loreCatalog.byName && loreCatalog.byName[target];
    if (!weatherCanSample(e) || ['disaster', 'mana', 'skip'].includes(e.tier) || seen.has(target)) continue;
    const idx = combined.indexOf(alias);
    if (idx >= 0) tryAdd(target, idx);
  }
  return chased;
}

/**
 * Evaluate special phenomena for a macro-region at `dt` (for the 15-region map!).
 * Strictly EXCLUDES micro, grace, sovereign (unless player is currently there and only for current turn!).
 */
/**
 * Evaluate local-only micro / grace / sovereign phenomena for player's active scene.
 * Never rendered on the continent-wide map; only fed to AI & shown in current-location detail card.
 * Player-chased entries boost trigger odds & selection weights; blacklisted entries drop to ~4% weight without removal.
 */
/**
 * Detect whether Eternal Night (阿斯塔利亚的永夜) is active via manual override,
 * MVU signals/events, or Astaria Express news (尊位行迹/灾害预警) without misfiring on 永夜盟约/永夜长垣.
 */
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
      regions: mapDisasterToRegions(randDis.当前灾厄, randDis.所属地区, playerLocation, {rawIds:true})
    });
  }

  for (const { key, stages, name, adminRegion, regions } of WEATHER_HOST_DISASTER_EVENTS) {
    const stage = ev[key]?.状态;
    if (stages.includes(stage)) out.push({ name, stage, adminRegion, regions });
  }

  return {disasters:out.map(d=>{
    const geoScope=effGeoDisasterScope(d.regions);
    return {...d,regions:effGeoScopeParents(geoScope),geoScope};
  }),eternalNight};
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

function weatherSyncCurrentSchedule(schedule, base, syncPeriod) {
  const { kind, label, icon, overrideBy, overriddenFrom } = base;
  const display = { type: kind, label, icon,
    ...(overrideBy ? { overrideBy, overriddenFrom } : {}),
    ...(base.localSurpriseName ? { localSurpriseName: base.localSurpriseName, localSurpriseTier: base.localSurpriseTier } : {}) };
  return {
    forecast: schedule.forecast.map((row, i) => i === 0 ? { ...row, ...display, dayLabel: base.label } : row),
    todayPeriods: syncPeriod ? schedule.todayPeriods.map(row => row.isCurrent ? { ...row, ...display } : row) : schedule.todayPeriods,
    forecastNext: schedule.forecastNext
  };
}

// Project a single site observation without rerolling weather or touching other sites.
function weatherProjectCurrentObservation(region, base, localSurprise, savedLocalCandidate) {
  const currentWeather = { ...weatherSyncCurrentSchedule(region, base, true), base,
    moistLabel: resolveDisplayMoistLabel(base, region.axes), localSurprise };
  const subRegions = region.subRegions.map(sub => sub.id === region.activeSubRegionId ? { ...sub, ...currentWeather } : sub);
  const candidates = region.candidates.map(candidate => {
    if (candidate.channel !== 'local') return candidate;
    const { picked, effects, overridesBase, ...unpicked } = candidate;
    return candidate.name === localSurprise?.name
      ? { ...unpicked, picked: true, effects: localSurprise.effects, overridesBase: localSurprise.overridesBase } : unpicked;
  });
  if (localSurprise && savedLocalCandidate?.name === localSurprise.name) {
    const index = candidates.findIndex(candidate => candidate.channel === 'local' && candidate.name === localSurprise.name);
    if (index < 0) candidates.push(savedLocalCandidate);
    else candidates[index] = savedLocalCandidate;
    sortWeatherCandidates(candidates);
  }
  return { ...region, ...currentWeather, subRegions, candidates };
}

function weatherProjectForecastSchedule(schedule, { seed, region, locInfo, localLocInfo = locInfo, eternalNight, loreCatalog, disasters, chasedSet, blacklistSet, mutedSet, globalNames = [], planOpts }) {
  if (!schedule?.forecastNext?.length || !locInfo || locInfo.isolatedSky) return schedule;
  const forecastNext = schedule.forecastNext.map(row => {
    const dt = row.time;
    const siteLoc = { ...locInfo, ...envSiteCelestialOpts(locInfo, eternalNight) };
    const cel = getCelestialState(dt, envSiteCelestialOpts(siteLoc, eternalNight));
    const axes = { effectiveTemp: row.axes.temperature, effectiveMoist: row.axes.moisture, effectiveMagic: row.axes.mana,
      tempTier: axisTier(row.axes.temperature), moistTier: axisTier(row.axes.moisture), magicTier: axisTier(row.axes.mana),
      celsius: environmentCelsius({ temperature: row.axes.temperature }, locInfo, dt).celsius };
    const rawBase = row.weather;
    const plan = buildRegionSpecialPlan(seed, region, dt, rawBase, axes, cel, loreCatalog, disasters, chasedSet, blacklistSet, mutedSet, locInfo, globalNames, planOpts);
    const special = executeWeatherPlan(plan, rand01(`${seed}|${region.id}|${locInfo.subRegionId}|${dt.totalSlots}|spec`));
    let base = resolvePhenomenonBaseOverride(special, rawBase, dt, cel);
    let local = null;
    if (!weatherIsActiveDisaster(special) && locInfo.isOutdoor && !locInfo.sanctuary) {
      const localPlan = buildLocalSurprisePlan(seed, localLocInfo, dt, base, axes, cel, loreCatalog, chasedSet, special?.name, blacklistSet, mutedSet, false, planOpts);
      local = executeWeatherPlan(localPlan, rand01(`${seed}|local|${localLocInfo.regionId}|${dt.totalSlots}|surprise`));
      if (local) base = resolvePhenomenonBaseOverride(local, base, dt, cel);
    }
    return Object.freeze({ ...row, forecastMode: 'deterministic-known-inputs', weather: readEnvironmentWeather(base), ...(special ? { special: Object.freeze({ kind: special.kind, name: special.name,
      summary: special.summary, icon: special.icon, ...(special.stage ? { stage: special.stage } : {}) }) } : {}), ...(local ? { localSurprise: Object.freeze({ kind: local.kind, name: local.name,
      summary: local.summary, icon: local.icon }) } : {}) });
  });
  return { ...schedule, forecastNext: Object.freeze(forecastNext) };
}

/** Evaluate fine-grained sub-regions inside a macro-region deterministically. */
function computeRegionSubRegions(regionId, ctx) {
  const reg = REGION_BY_ID[regionId];
  if (!reg || !Array.isArray(reg.subRegions) || !reg.subRegions.length) return [];
  const o = ctx || {};
  const seed = o.seed || 'astaria-default';
  const parsed = o.time || resolveOpeningTime({seed,worldTime:o.worldTime ?? o.statData?.世界?.时间,hint:o.openingHint}).time;
  const eternalNight = Boolean(o.eternalNight);
  const disasters = Array.isArray(o.disasters) ? o.disasters : [];
  const loreCatalog = o.loreCatalog || { enabled: [], byName: {}, enabledByTier: {} };
  const chasedSet = o.chasedSet || null;
  const blacklistSet = o.blacklistSet || null;
  const mutedSet = o.mutedSet || null;
  const locInfo = o.locInfo || null;
  const regBias = o.regBias || null;
  const globalSet = new Set(Array.isArray(o.globalNames) ? o.globalNames : []);
  const specialWeatherEnabled = weatherSpecialsEnabled(o);
  // Only the current site inherits the player's transition and floor history.
  const planOpts = { frequency: o.frequency ?? o.turnCtx?.frequency };
  const playerPlanOpts = { ...planOpts, ...o.playerPlanOpts };

  const scheduleSubId = reg.subRegions.find(sr => sr.id === locInfo?.subRegionId)?.id || reg.subRegions[0].id;
  return reg.subRegions.map((sr, index) => {
    const { axes, srLoc, srCel, rawBase, combinedBias } = o.rawRegion?.subRegions[index] || computeRawSubRegion(seed, reg, sr, parsed, eternalNight, regBias, locInfo, o.extension);
    const isPlayerHere = Boolean(locInfo && locInfo.regionId === reg.id && locInfo.subRegionId === sr.id);
    const macroPlan = (!specialWeatherEnabled || srLoc.isolatedSky) ? null : buildRegionSpecialPlan(seed, reg, parsed, rawBase, axes, srCel, loreCatalog, disasters, chasedSet, blacklistSet, mutedSet, srLoc, globalSet, isPlayerHere ? playerPlanOpts : planOpts);
    let special = executeWeatherPlan(macroPlan, rand01(`${seed}|${reg.id}|${sr.id}|${parsed.totalSlots}|spec`),
      o.auditDraws, { channel: 'macro', regionId, subRegionId: sr.id });
    const base = resolvePhenomenonBaseOverride(special, rawBase, parsed, srCel);
    const overridden = base !== rawBase;
    // The raw frame keeps only the representative schedule. Other subregions need
    // a schedule here only when an actual special changes their weather.
    const rawSchedule = (sr.id === scheduleSubId && o.rawRegion?.schedule) || (overridden && buildRegionSchedule({
      seedScope: `${seed}|${sr.id}`, region: effGeoRegionForSite(reg, sr), parsed, eternalNight, axisBias: combinedBias,
      extension: o.extension, worldSeed: seed, subRegionId: sr.id, curBase: rawBase, curCel: srCel,
      subWhiteNight: srLoc.whiteNightPossible, isolatedSky: srLoc.isolatedSky, siteCelestial: envSiteCelestialOpts(srLoc, eternalNight)
    }));
    const forecastSchedule = specialWeatherEnabled && sr.id === locInfo?.subRegionId && rawSchedule?.forecastNext?.length
      ? weatherProjectForecastSchedule(rawSchedule, { seed, region: effGeoRegionForSite(reg, sr), locInfo: srLoc,
        localLocInfo: sr.id === locInfo?.subRegionId ? (locInfo.explicitSubRegionId ? locInfo : { ...locInfo, geoScopeSubRegionId: null }) : srLoc, eternalNight,
        loreCatalog, disasters, chasedSet, blacklistSet, mutedSet, globalNames: [], planOpts }) : rawSchedule;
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
      ...(forecastSchedule && weatherSyncCurrentSchedule(forecastSchedule, base, overridden)),
      macroCandidates: projectWeatherCandidates(macroPlan),
      isHere: Boolean(locInfo && locInfo.regionId === reg.id && locInfo.subRegionId === sr.id)
    };
  });
}

/**
 * Compute full continent weather snapshot + 3-day non-spoiler forecasts for a given message state.
 */
function computeWorldWeather(params) {
  const {
    seed = 'astaria-default',
    worldTime,
    time, timeSource, timeProvisional, openingHint, confirmedTime,
    worldLocation,
    location, previousLocation = null, recentWeatherFloors = null, customLandmarks,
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
    extension, inspection, auditInjection = false
  } = params || {};
  const specialEnabled = weatherSpecialsEnabled(params);
  const planOpts = { frequency: params?.frequency ?? params?.turnCtx?.frequency };

  const timing=time?{time,timeSource,timeProvisional}:resolveOpeningTime({seed,worldTime:worldTime ?? statData?.世界?.时间,hint:openingHint,confirmed:confirmedTime});
  const parsed=timing.time;
  const sanctuaryConfig = extension?.getEnvironmentText?.()?.sanctuary ?? loreCatalog?.environmentText?.sanctuary;
  const locInfo = location ? (location.sanctuary && sanctuaryConfig ? { ...location, sanctuary: applySanctuaryText(location.sanctuary, sanctuaryConfig) } : location)
    : resolveLocation(worldLocation, { customLandmarks, sanctuaryConfig, inspection });
  const currentRuleLocation = locInfo.explicitSubRegionId ? locInfo : {...locInfo,geoScopeSubRegionId:null};
  const normPrevLocation = weatherNormalizeTransitionSite(previousLocation, customLandmarks, sanctuaryConfig);
  const playerPlanOpts = { ...planOpts, previousLocation: normPrevLocation, currentLocation: locInfo, recentWeatherFloors, inspection };
  const { disasters, eternalNight } = readActiveDisasters(statData, locInfo.raw, eternalOverride);
  const cel = getCelestialState(parsed, envSiteCelestialOpts(locInfo,eternalNight));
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
    isExempt: name => {
      const entry = loreCatalog?.byName?.[name];
      return entry?.tier === 'disaster'
        || entry?.admission?.scheduleKind === 'guaranteed_scene'
        || entry?.scheduleKind === 'guaranteed_scene'
        || Boolean(weatherSpecOf(entry).pool?.transitionGuarantee);
    }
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
  const rawFrame = computeRawContinentalEnvironment({ seed, ...timing, location: locInfo, statData, eternalOverride, mageBias: effectiveMageBias, extension, inspection });

  // 1. Compute all effective macro-regions using sub-region ground truth (active player sub-region for current region, primary capital sub-region otherwise)
  const regions = {};
  const auditDraws = auditInjection ? [] : undefined;
  let currentLocalPlan = null;
  let localChased = chasedSet;
  for (const region of REGIONS) {
    const isCurrentMacro = region.id === locInfo.regionId;
    const regBias = isCurrentMacro ? effectiveMageBias : null;
    const regPinSet = activePinMap[region.id];
    const allPinSet = activePinMap['__all__'];
    const regChased = new Set();
    if (isCurrentMacro) chasedSet.forEach(n => regChased.add(n));
    if (allPinSet) allPinSet.forEach(n => regChased.add(n));
    if (regPinSet) regPinSet.forEach(n => regChased.add(n));
    const effectiveRegChased = regChased.size ? regChased : null;

    const rawRegion = rawFrame.regions[region.id];
    const subRows = computeRegionSubRegions(region.id, {
      rawRegion,
      seed,
      time: parsed,
      eternalNight,
      disasters,
      loreCatalog,
      chasedSet: effectiveRegChased,
      blacklistSet,
      mutedSet,
      locInfo: isCurrentMacro ? locInfo : null,
      frequency: planOpts.frequency,
      playerPlanOpts: isCurrentMacro ? playerPlanOpts : null,
      auditDraws,
      regBias,
      extension,
      globalNames: [],
      specialWeatherEnabled: specialEnabled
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
    const axes = repSub ? repSub.axes : simulateRegionAxes(seedScope, region, parsed, parsed.totalSlots, { eternalNight, axisBias: combinedBias, extension, worldSeed: seed });
    if (axes.dTemp == null) {
      const prevSlot = parsed.totalSlots < 0 ? parsed.totalSlots - 4 : Math.max(0, parsed.totalSlots - 4);
      const prevDayAxes = simulateRegionAxes(seedScope, region, parsed, prevSlot, { eternalNight, axisBias: combinedBias, extension, worldSeed: seed });
      axes.dTemp = axes.effectiveTemp - prevDayAxes.effectiveTemp;
      axes.dMoist = axes.effectiveMoist - prevDayAxes.effectiveMoist;
      axes.dMagic = axes.effectiveMagic - prevDayAxes.effectiveMagic;
    }

    const repLoc = subMeta ? buildSubRegionLocInfo(region, subMeta, isCurrentMacro ? locInfo : null) : (isCurrentMacro ? locInfo : null);
    const regCel = getCelestialState(parsed, { isArctic: Boolean((repLoc && repLoc.isArcticSpot) || region.id === 'exile_frozen'), eternalNight, ...envSiteCelestialOpts(repLoc||{isArcticSpot:region.id==='exile_frozen'},eternalNight) });

    const macroBase = repSub ? null : pickBaseWeather(seedScope, region, parsed, axes, { eternalNight, whiteNight: Boolean(repLoc?.whiteNightPossible) });
    const macroPlan = (repSub || !specialEnabled) ? null : buildRegionSpecialPlan(seed, region, parsed, macroBase, axes, regCel, loreCatalog, disasters, effectiveRegChased, blacklistSet, mutedSet, repLoc, null, isCurrentMacro ? playerPlanOpts : planOpts);
    const special = repSub ? repSub.special : executeWeatherPlan(macroPlan, rand01(`${seed}|${region.id}|${parsed.totalSlots}|spec`),
      auditDraws, { channel: 'macro', regionId: region.id, subRegionId: null });
    const base = repSub ? repSub.base : resolvePhenomenonBaseOverride(special, macroBase, parsed, regCel);

    const macroCandidates = repSub?.macroCandidates || projectWeatherCandidates(macroPlan);
    const localPlan = (!specialEnabled || weatherIsActiveDisaster(special) || (isCurrentMacro && locInfo.isolatedSky)) ? null : buildLocalSurprisePlan(seed,
      isCurrentMacro ? currentRuleLocation : repLoc, parsed, base, axes, isCurrentMacro ? cel : regCel,
      loreCatalog, effectiveRegChased, special?.name, blacklistSet, mutedSet, Boolean(auditDraws && isCurrentMacro), isCurrentMacro ? playerPlanOpts : planOpts);
    if (isCurrentMacro) {
      currentLocalPlan = localPlan;
      localChased = regChased;
    }
    const candidates = sortWeatherCandidates(macroCandidates.concat(projectWeatherCandidates(localPlan)));

    const schedule = repSub?.forecast ? repSub : weatherSyncCurrentSchedule(rawRegion.schedule, base, base !== macroBase);
    const droughtWarn = rawRegion.droughtWarn;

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
      special,
      candidates,
      hasDisaster: weatherIsActiveDisaster(special),
      droughtWarn,
      subRegions: subRows,
      todayPeriods: schedule.todayPeriods,
      forecastNext: schedule.forecastNext,
      forecast: schedule.forecast
    };
  }

  // 2. Player's current local scene evaluation (including sanctuary & micro-phenomena)
  const currentRegion = regions[locInfo.regionId];
  const hit = executeWeatherPlan(currentLocalPlan, rand01(`${seed}|local|${locInfo.regionId}|${parsed.totalSlots}|surprise`),
    auditDraws, { channel: 'local', regionId: locInfo.regionId, subRegionId: locInfo.subRegionId });
  const localBase = resolvePhenomenonBaseOverride(hit, currentRegion.base, parsed, cel);
  const localSurprise = hit && { ...hit, tier: hit.kind, effects: weatherEffectOf(hit),
    overridesBase: localBase !== currentRegion.base };
  const base = localSurprise ? { ...localBase, localSurpriseName: hit.name, localSurpriseTier: hit.kind } : localBase;
  const curRegState = regions[locInfo.regionId] = weatherProjectCurrentObservation(currentRegion, base, localSurprise);
  const currentSubRegion = curRegState.subRegions.find(s => s.id === curRegState.activeSubRegionId) || null;

  // 2.5 Fixed-cycle and widespread phenomena, shown in the global banner.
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
  if (specialEnabled) {
    for (const e of locInfo.isolatedSky?[]:Object.values(loreCatalog?.byName || {})) {
      const r=weatherSpecOf(e);
      if (!mutedSet.has(e.name) && weatherFixedGlobalVisible(e,cel,{time:parsed,location:locInfo})) addGlobalItem(e,e.name,e.iconKey||'mana',r.effects.astroBannerNote||e.name);
    }
    const specSpreadCounts = {};
    Object.values(regions).forEach(r => {
      const sp = r && r.special;
      if (!sp || sp.kind === 'disaster') return;
      specSpreadCounts[sp.name] = (specSpreadCounts[sp.name] || 0) + 1;
    });
    (locInfo.isolatedSky?[]:Object.keys(specSpreadCounts)).forEach(spName => {
      const ent = loreCatalog && loreCatalog.byName && loreCatalog.byName[spName];
      const isContinentScope = Boolean(ent && ((Array.isArray(ent.regionIds) && ent.regionIds.length >= Math.min(13,REGIONS.length)) || ent.tier === 'mana' || ent.tier === 'celestial'));
      if (isContinentScope && !ent.geoScope?.subRegionIds.length && specSpreadCounts[spName] >= 6) {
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
  }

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
    const c = getCelestialState(dt, envSiteCelestialOpts(locInfo,eternalNight));
    const tags = [];
    if (dt.festival) tags.push(dt.festival);
    if (specialEnabled) {
      for (const { name, gate, label, requiresDarkSeason } of WEATHER_CELESTIAL_HIGHLIGHTS) {
        const signal = weatherSignal(c,gate);
        if (signal && !(requiresDarkSeason && c.arcticWhiteNight) && !isAstroNameHidden(name)) tags.push(label || signal);
      }
    }
    if (tags.length) {
      upcomingCelestial.push({
        dayOffset: dOff,
        label: dOff === 0 ? '今日' : (dOff === 1 ? '明日' : (dOff === 2 ? '后日' : '大后日')),
        date: `${dt.month}月${dt.day}日`,
        tags
      });
    }
  }

  const rawRegion = rawFrame.regions[locInfo.regionId];
  const rawView = buildStandardEnvironment({ seed, location: locInfo, ...timing, celestial: cel, axes: rawRegion.axes, base: rawRegion.base,
    droughtWarn: rawRegion.droughtWarn, forecastNext: curRegState.forecastNext, anomalies: rawRegion.axes.anomalies,
    subRegionWeather: Object.fromEntries(rawRegion.subRegions.map(sr => [sr.id, sr.rawBase])) });
  const special=(currentSubRegion||curRegState).special;
  weatherBindHitReferences([special, localSurprise, ...globalPhenomena], loreCatalog);
  if (inspection) {
    inspection.base = rawView.weather?.kind;
    inspection.macroKind = special?.kind;
    inspection.localKind = hit?.kind;
    inspection.macroBase = currentRegion.base?.kind;
    inspection.localOverride = localSurprise?.overridesBase;
    inspection.localBlocked = weatherIsActiveDisaster(special) ? '灾厄占位' : locInfo.isolatedSky ? '独立天幕'
      : locInfo.sanctuary ? '结界庇护' : !locInfo.isOutdoor ? '室内' : !weatherPlanMultiplier(playerPlanOpts, special ? 1 : 0) ? '频率或名额关闭' : null;
  }
  const impact=weatherBuildImpact(special,localSurprise,globalPhenomena,cel,inspection);
  const patch = { weatherOverride: currentSubRegion?.base || curRegState.base,
    hasDisaster:weatherIsActiveDisaster(special), specialKind:special?.kind||null,
    ...(special?.stage?{disasterStage:special.stage}:{}), ...impact,
    localSurpriseKind: localSurprise?.kind || null, subRegionWeatherOverrides: Object.fromEntries(curRegState.subRegions.map(sr => [sr.id, sr.base])) };
  const sealed = extension?.applyModifiers ? extension.applyModifiers(rawView, patch, inspection) : sealStandardEnvironmentView(rawView, [patch], inspection);
  const environment = extension?.projectDimensions(sealed) || sealed;
  curRegState.environment = environment;

  return {
    version: SCRIPT_VERSION,
    seed,
    environment,
    forecastNext: curRegState.forecastNext,
    ...timing,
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
    chasedNames: specialEnabled ? Array.from(localChased) : [],
    chasePins: specialEnabled ? annotatedPins : [],
    specialWeatherEnabled: specialEnabled,
    regions,
    currentRegion: curRegState,
    currentSubRegion,
    localSurprise,
    ...(auditDraws && { auditDraws })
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

/**
 * Compute dynamic 3D radar & probability engineering breakdown for any Codex entry in current snapshot.
 */
function evaluateEntryRadar(entry, snapshot, opts) {
  if (!entry) return null;
  if (!weatherCanActivate(entry)) {
    return {probPct:null,inCandidatePool:false,tips:[entry.admission?.badgeText || '仅图鉴 · 不随机刷新']};
  }
  const o = opts || {};
  const snap = snapshot || {};
  const reg = snap.currentRegion || (snap.regions && snap.location && snap.regions[snap.location.regionId]) || null;
  const ax = (reg && reg.axes) || {};
  const dt = snap.time || {};
  const cel = snap.celestial || {};
  const curT = isFinite(Number(ax.effectiveTemp)) ? Math.round(Number(ax.effectiveTemp)) : 50;
  const curW = isFinite(Number(ax.effectiveMoist)) ? Math.round(Number(ax.effectiveMoist)) : 50;
  const curM = isFinite(Number(ax.effectiveMagic)) ? Math.round(Number(ax.effectiveMagic)) : 50;

  const spec = getEntryAxisTarget(entry, reg, cel, dt);
  const tFit = axisRangeFit(curT, spec.tMin, spec.tMax);
  const wFit = axisRangeFit(curW, spec.wMin, spec.wMax);
  const mFit = axisRangeFit(curM, spec.mMin, spec.mMax);
  const syncPct = Math.round((tFit.score + wFit.score + mFit.score) / 3);

  const cands = (reg && Array.isArray(reg.candidates)) ? reg.candidates : [];
  const globalFixedVisible = isWeatherGlobalFixedActive(entry, snap);
  const sid = o.subRegionId ?? (reg?.id && snap.location?.regionId === reg.id ? snap.location?.explicitSubRegionId : reg?.activeSubRegionId);
  const scopeAllows = entry.v2GeoScope
    ? poolAdmMatchGeo(entry.v2GeoScope, { ...(snap.location || {}), regionId: reg?.id, subRegionId: sid, geoScopeSubRegionId: sid ?? null })
    : effGeoMatchesScope(entry.geoScope, reg?.id, sid);
  const activeHereNow = reg?.special?.name === entry.name || snap.localSurprise?.name === entry.name;
  const cand = (scopeAllows || activeHereNow) ? cands.find(c => c.name === entry.name) || null : null;
  const isBlocked = Boolean(o.isBlacklisted || (cand && cand.isBlacklisted));
  const isChased = Boolean((cand && cand.isChased) || (Array.isArray(snap.chasedNames) && snap.chasedNames.includes(entry.name))) && !isBlocked;
  const weight = isBlocked ? BLACKLIST_WEIGHT : (isChased ? POOL_BOOST_WEIGHT : 1);
  const localTier = ['micro', 'grace', 'sovereign'].includes(entry.tier);
  const totalWeight = cands.filter(c => Boolean(c.isLocalOnly) === localTier && (!localTier || (c.tier === 'micro') === (entry.tier === 'micro')))
    .reduce((s, c) => s + (c.isBlacklisted ? BLACKLIST_WEIGHT : (c.isChased ? POOL_BOOST_WEIGHT : 1)), 0);
  const probPct = globalFixedVisible ? 100 : (cand ? cand.probPct : 0);

  const regId = reg && reg.id;
  const regionOk = globalFixedVisible || (scopeAllows && (!entry.regionIds || !entry.regionIds.length || (regId ? entry.regionIds.includes(regId) : false)));
  const monthOk = globalFixedVisible || !entry.months || !entry.months.length || (dt.month ? entry.months.includes(dt.month) : false);
  const periodOk = globalFixedVisible || !entry.periods || !entry.periods.length || (dt.periodId ? (entry.periods.includes(dt.periodId) || (snap.eternalNight && entry.periods.includes('night'))) : false);
  const skyOk = globalFixedVisible || Boolean(cand) || !(regionOk && monthOk && periodOk && tFit.ok && wFit.ok && mFit.ok);

  const P_MAP = { morning: '晨', noon: '午', dusk: '暮', night: '夜' };
  const periodLabel = (entry.periods && entry.periods.length)
    ? entry.periods.map(p => P_MAP[p] || p).join('/')
    : '全时段';
  const regionNames = (entry.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
  const regionText = regionNames.length >= 13 ? '全大陆广域' : (regionNames.slice(0, 4).join('、') + (regionNames.length > 4 ? ' 等' : '') || '当前海域/荒野');

  const tips = [];
  if (globalFixedVisible) tips.push(`周期显现：${weatherSpecOf(entry).effects?.astroBannerNote || entry.name}正处于固定显现中。`);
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
    tips.push('当前已启用「降权」(权重 0.04)，在上方点击「常态」即可还原正常权重。');
  } else if (!isChased) {
    tips.push('提升比重：在图鉴顶部点击「增权」，或正文主动提及，抽选权重立刻提升至 4 倍！');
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
    inCandidatePool: globalFixedVisible || Boolean(cand),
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

// B1: one authoritative condition envelope feeds both matching and radar display.
function resolveEntryConditionEnvelope(entry, ctx) {
  const e = entry || {};
  const nm = String(e.name || '');
  const rule = weatherSpecOf(e);
  const cond = ctx?.allowAllTags ? '' : e.weatherCondition;
  const dt = ctx?.dt || {};
  const kind = ctx?.base?.kind;
  const ranges = { ...rule.axes };
  for (const c of ranges.conditionalOverrides || []) {
    if (c.whenNotBaseKinds?.includes(kind) || c.whenMonths && !c.whenMonths.includes(dt.month)) continue;
    Object.assign(ranges,c);
  }
  const tempRange = ranges.temp || (cond === 'clear_cold' ? [0,30] : cond === 'snow_or_cold' && kind !== 'snow' ? [0,32] : [0,100]);
  const moistRange = ranges.moist || (cond === 'mist' && kind !== 'mist' ? [55,100] : cond === 'wind' && kind !== 'wind' ? [0,60] : [0,100]);
  const magicRange = ranges.magic || [0,100];
  // Lunar and named celestial gates are calendar/sky gates, not invented mana bands.
  return {
    tempRange, moistRange, magicRange,
    allowedWeatherKinds: cond ? [cond] : null,
    requiresManaTide: rule.celestial?.allOfGates?.includes('blueMoon.manaTide') || false,
    requiresJustCleared: Boolean(rule.sky?.requireJustCleared || rule.pool?.priorityStep?.requireJustCleared),
    customCheck: null
  };
}

function weatherNormalizeTransitionSite(loc, customLandmarks, sanctuaryConfig) {
  if (!loc) return null;
  if (typeof loc === 'string') {
    const clean = loc.trim();
    if (!clean) return null;
    return resolveLocation(clean, { customLandmarks, sanctuaryConfig });
  }
  if (typeof loc !== 'object') return null;
  if (!loc.regionId && !loc.subRegionId && !loc.raw) return null;
  if (!loc.regionId && loc.raw) {
    return resolveLocation(loc.raw, { customLandmarks, sanctuaryConfig });
  }
  return {
    ...loc,
    regionId: loc.regionId || '',
    subRegionId: loc.subRegionId || loc.explicitSubRegionId || '',
    raw: loc.raw || ''
  };
}

function weatherMatchesEntryGeoScope(entry, site) {
  if (!entry || !site) return false;
  const sid = site.subRegionId || site.explicitSubRegionId || null;
  if (entry.v2GeoScope) {
    return poolAdmMatchGeo(entry.v2GeoScope, { ...site, subRegionId: sid || '', geoScopeSubRegionId: sid });
  }
  if (entry.geoScope) return effGeoMatchesScope(entry.geoScope, site.regionId, sid);
  const ruleGeo = weatherSpecOf(entry).geo;
  const allowedRegs = ruleGeo?.allowedRegions || entry.regionIds;
  if (Array.isArray(allowedRegs) && allowedRegs.length && !allowedRegs.includes(site.regionId)) return false;
  const allowedSubs = entry.subRegionIds;
  if (Array.isArray(allowedSubs) && allowedSubs.length && (!sid || !allowedSubs.includes(sid))) return false;
  return Boolean((Array.isArray(allowedRegs) && allowedRegs.length) || (Array.isArray(allowedSubs) && allowedSubs.length));
}

function weatherMatchesTransitionGuarantee(entry, prevSite, currSite) {
  const tg = weatherSpecOf(entry).pool?.transitionGuarantee;
  if (!tg || (!tg.enter && !tg.leave) || !prevSite || !currSite) return false;
  const prevIn = weatherMatchesEntryGeoScope(entry, prevSite);
  const currIn = weatherMatchesEntryGeoScope(entry, currSite);
  return Boolean((tg.enter && !prevIn && currIn) || (tg.leave && prevIn && !currIn));
}

function weatherIsBlockedByUniqueWindow(entry, recentWeatherFloors) {
  const win = Number(entry?.uniqueWindowFloors ?? weatherSpecOf(entry).pool?.uniqueWindowFloors ?? entry?.admission?.uniqueWindowFloors ?? 0);
  if (!(win > 0) || !Array.isArray(recentWeatherFloors) || !recentWeatherFloors.length) return false;
  const slice = recentWeatherFloors.slice(0, win);
  return slice.some(f => f && (f.sp === entry.name || f.ls === entry.name || (Array.isArray(f.loreFull) && f.loreFull.includes(entry.name))));
}

function buildPlanCandidate(entry, probability, channel, blocked, chased, weight) {
  return { entry, probability: Math.max(0, probability), channel, isBlacklisted: blocked, isChased: chased, weight };
}

function planResult(candidate) {
  const e = candidate.entry;
  return { kind: e.tier, name: e.name, summary: e.summary, icon: e.iconKey, entry: e };
}

function appendPlanCandidate(out, entry, probability, channel, chasedSet, blacklistSet, mutedSet, weight) {
  if (!weatherCanSample(entry) || probability <= 0 || (mutedSet && mutedSet.has(entry.name))) return;
  const blocked = Boolean(blacklistSet && blacklistSet.has(entry.name));
  const chased = Boolean(chasedSet && chasedSet.has(entry.name) && !blocked);
  out.push(buildPlanCandidate(entry, probability, channel, blocked, chased, weight));
}

function weatherSpecialsEnabled(options) {
  return options?.specialWeatherEnabled !== false && !options?.pureChassisMode && !options?.turnCtx?.pureChassisMode;
}

function weatherPlanMultiplier(options, occupied = 0) {
  const { weatherFreqMult, weatherMax } = options?.frequency ?? options?.turnCtx?.frequency ?? {};
  if (Number.isFinite(weatherMax) && weatherMax < occupied + 1) return 0;
  return Number.isFinite(weatherFreqMult) ? Math.max(0, Math.min(2, weatherFreqMult)) : 1;
}

// Scale the chance of any hit, not the relative shares of priority/weighted rows.
// Finalize once so picks, audit and public odds all use the same intervals.
function weatherFinalizePlan(plan, multiplier = 1) {
  const rows = plan.candidates;
  const mass = multiplier === 1 ? 0 : rows.reduce((sum, row) => sum + row.probability, 0);
  const saturated = mass * multiplier >= 1;
  const scale = saturated ? 1 / mass : multiplier;
  let cursor = 0;
  for (const row of rows) {
    if (multiplier !== 1) {
      const p = row === rows[rows.length - 1] && saturated ? 1 - cursor : row.probability * scale;
      row.probability = Math.min(p, 1 - cursor);
    }
    row.start = cursor;
    row.end = cursor + row.probability;
    cursor = row.end;
  }
  plan.totalProbability = cursor;
  return plan;
}

// Count first failures in the actual weighted filters, never rerun rules for the inspector.
function weatherPlanReject(counts, key) {
  if (counts) counts[key] = (counts[key] || 0) + 1;
  return false;
}

function buildRegionSpecialPlan(seed, region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfoOpt, globalNames, planOpts) {
  const plan = { channel: 'macro', candidates: [], disaster: null };
  if (!weatherSpecialsEnabled(planOpts)) return plan;
  const applies=d=>{
    const entry=loreCatalog?.byName?.[d.name];
    if(entry&&!weatherCanSample(entry))return false;
    if(entry?.v2GeoScope)return matchEntryCondition(entry,region,dt,base,axes,cel,locInfoOpt,false);
    if(!d.regions.includes(region.id)||!effGeoMatchesScope(d.geoScope,region.id,locInfoOpt?.subRegionId))return false;
    const geo = weatherSpecOf(entry||d).geo;
    const sid = locInfoOpt?.subRegionId, sub = geo?.subRegionByRegion?.[region.id];
    return !geo?.excludedSubRegionIds?.includes(sid) && effGeoMatchesScope(entry?.geoScope,region.id,sid) && (!sub||sid===sub);
  };
  const disasters=activeDisasters||[];
  const active=disasters.find(d=>d.stage!=='平息'&&applies(d)) || disasters.find(applies);
  if (active) {
    const entry = loreCatalog?.byName?.[active.name];
    return { channel: 'macro', candidates: [], disaster: { kind: 'disaster', name: active.name,
      summary: entry ? entry.summary : `${active.name}${active.stage==='平息'?'已平息':`正在波及${region.shortName}`}`,
      icon: 'disaster', entry: entry || null, stage: active.stage || '持续中' } };
  }
  // Host disasters are observations, not random draws.
  const multiplier = weatherPlanMultiplier(planOpts);
  if (!multiplier) return weatherFinalizePlan(plan);
  if (!loreCatalog?.enabled) return plan;
  const { candidates } = plan;
  const isBlocked = n => Boolean(blacklistSet && blacklistSet.has(n));
  const isChased = n => Boolean(chasedSet && chasedSet.has(n) && !isBlocked(n) && !(mutedSet && mutedSet.has(n)));
  const recentFloors = planOpts?.recentWeatherFloors || null;
  let remaining = 1;
  const addStep = (entry, odds) => {
    if (!entry || !weatherCanSample(entry) || mutedSet?.has(entry.name) || isManaResonanceConflict(entry, cel, globalNames) || odds <= 0) return;
    const p = remaining * odds;
    appendPlanCandidate(candidates, entry, p, 'macro', chasedSet, blacklistSet, mutedSet);
    remaining *= (1 - odds);
  };
  const byName = loreCatalog.byName || {};
  if (planOpts?.previousLocation && planOpts?.currentLocation) {
    for (const e of Object.values(byName)) {
      if (remaining <= 0) break;
      if (!e || e.disabled || !weatherCanSample(e, loreCatalog) || mutedSet?.has(e.name) || weatherIsBlockedByUniqueWindow(e, recentFloors)) continue;
      const channel = weatherSpecOf(e).pool?.channel;
      const isMacroChannel = channel === 'macro' || ((!channel || channel === 'auto') && ['region', 'celestial', 'mana'].includes(e.tier));
      if (!isMacroChannel || isManaResonanceConflict(e, cel, globalNames)) continue;
      if (weatherMatchesTransitionGuarantee(e, planOpts.previousLocation, planOpts.currentLocation)) {
        appendPlanCandidate(candidates, e, remaining, 'macro', chasedSet, blacklistSet, mutedSet);
        return weatherFinalizePlan(plan);
      }
    }
  }
  const steps = Object.values(byName).filter(e => weatherCanSample(e, loreCatalog) && !weatherIsBlockedByUniqueWindow(e, recentFloors)).map(e=>[e,weatherSpecOf(e).pool?.priorityStep]).filter(([,step])=>step).sort((a,b)=>a[1].order-b[1].order);
  for(const [e,step] of steps){
    if(remaining<=0)break;
    if(candidates.some(c=>c.entry.name===e.name))continue;
    if(step.whenCelestialGates?.some(k=>!weatherSignal(cel,k)) || step.whenRegionIds&&!(step.whenRegionIds.some(id=>Object.hasOwn(getEffectiveGeo().legacyGeoRedirects,id))?effGeoMatchesScope(effGeoResolveScope({regionIds:step.whenRegionIds}),region.id,locInfoOpt?.subRegionId):step.whenRegionIds.includes(region.id))
      || step.whenSiteTags?.some(k=>!region.tags.includes(k)) || step.whenPeriods&&!step.whenPeriods.includes(dt.periodId)
      || step.requireJustCleared&&!base.justCleared) continue;
    if(matchEntryCondition(e,region,dt,base,axes,cel,locInfoOpt,false)){
      const guaranteed=Boolean(weatherSpecOf(e).pool?.guaranteedScene || e.scheduleKind==='guaranteed_scene' || e.admission?.scheduleKind==='guaranteed_scene');
      if(guaranteed && remaining>0 && !mutedSet?.has(e.name)){
        appendPlanCandidate(candidates, e, remaining, 'macro', chasedSet, blacklistSet, mutedSet);
        return weatherFinalizePlan(plan);
      }
      addStep(e,isBlocked(e.name)?step.blockedOdds:isChased(e.name)?step.chasedOdds??step.baseOdds:step.baseOdds);
    }
  }
  const independent = new Set(candidates.map(c => c.entry.name));
  const tiers = loreCatalog.enabledByTier;
  const rejected = planOpts?.inspection && (planOpts.inspection.macro = {});
  const pool = (tiers.region || []).concat(tiers.celestial || [], tiers.mana || [], tiers.micro || [], tiers.grace || [], tiers.sovereign || [])
    .filter(e => {
      const channel = weatherSpecOf(e).pool?.channel;
      return channel === 'macro' || ((!channel || channel === 'auto') && ['region', 'celestial', 'mana'].includes(e.tier));
    })
    .filter(e => {
      if (!weatherCanSample(e, loreCatalog)) return weatherPlanReject(rejected, 'admission');
      if (weatherIsBlockedByUniqueWindow(e, recentFloors)) return weatherPlanReject(rejected, 'unique');
      if (independent.has(e.name)) return weatherPlanReject(rejected, 'priority');
      if (isManaResonanceConflict(e, cel, globalNames)) return weatherPlanReject(rejected, 'conflict');
      if (!matchEntryCondition(e, region, dt, base, axes, cel, locInfoOpt || null, false, rejected)) return false;
      return !mutedSet?.has(e.name) || weatherPlanReject(rejected, 'muted');
    });
  if (pool.length) {
    const hasChased = pool.some(e => chasedSet && chasedSet.has(e.name) && !isBlocked(e.name));
    const allBlocked = pool.every(e => isBlocked(e.name));
    const baseGate = pool.reduce((gate, entry) => {
      const boost = weatherSpecOf(entry).pool?.boostMacroGateOn;
      return boost && weatherSignal(cel, boost.celestialGate) && Number.isFinite(boost.gateProb)
        ? Math.max(gate, boost.gateProb) : gate;
    }, 0.34);
    const gate = allBlocked ? 0.04 : Math.min(1, Math.max(Math.min(0.68, baseGate + (hasChased ? 0.24 : 0)), baseGate));
    const weights = pool.map(e => getCandidateWeight(e.name, chasedSet, blacklistSet) * (weatherSpecOf(e).pool?.weightMultiplier ?? 1) * weatherBiomeWeight(e,region,locInfoOpt));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    const poolMass = remaining * gate;
    pool.forEach((e, i) => appendPlanCandidate(candidates, e, poolMass * weights[i] / total, 'macro', chasedSet, blacklistSet, mutedSet, weights[i]));
  }
  return weatherFinalizePlan(plan, multiplier);
}

function buildLocalSurprisePlan(seed, locInfo, dt, base, axes, cel, loreCatalog, chasedSet, excludeNames, blacklistSet, mutedSet, audit = false, planOpts = null) {
  const result = { channel: 'local', candidates: [] };
  if (!weatherSpecialsEnabled(planOpts) || !locInfo || !locInfo.isOutdoor || locInfo.sanctuary || !loreCatalog || !loreCatalog.enabled) return result;
  const excl = excludeNames instanceof Set ? excludeNames : new Set(Array.isArray(excludeNames) ? excludeNames : (excludeNames ? [excludeNames] : []));
  // The macro hit already excluded from the local draw also occupies one slot.
  const multiplier = weatherPlanMultiplier(planOpts, excl.size ? 1 : 0);
  if (!multiplier) return weatherFinalizePlan(result);
  const recentFloors = planOpts?.recentWeatherFloors || null;
  const tiers = loreCatalog.enabledByTier;
  const entries = (tiers.grace || []).concat(tiers.sovereign || [], tiers.micro || [], tiers.region || [], tiers.celestial || [], tiers.mana || []);
  const channelOf = entry => {
    const channel = weatherSpecOf(entry).pool?.channel;
    if (channel && channel !== 'auto') return channel;
    return entry.tier === 'micro' ? 'local_micro' : ['grace', 'sovereign'].includes(entry.tier) ? 'local_rare' : 'macro';
  };
  if (planOpts?.previousLocation && planOpts?.currentLocation) {
    const transitionLocal = entries.find(e => !e.disabled && weatherCanSample(e, loreCatalog) && !excl.has(e.name) && !mutedSet?.has(e.name)
      && !weatherIsBlockedByUniqueWindow(e, recentFloors)
      && ['local_rare', 'local_micro'].includes(channelOf(e))
      && weatherMatchesTransitionGuarantee(e, planOpts.previousLocation, planOpts.currentLocation));
    if (transitionLocal) {
      appendPlanCandidate(result.candidates, transitionLocal, 1, 'local', chasedSet, blacklistSet, mutedSet, 1);
      return weatherFinalizePlan(result);
    }
  }
  const rejected = planOpts?.inspection && (planOpts.inspection.local = {});
  const eligible = entries.filter(e => {
    const counts = rejected && ['local_rare', 'local_micro'].includes(channelOf(e)) ? rejected : null;
    if (!weatherCanSample(e, loreCatalog)) return weatherPlanReject(counts, 'admission');
    if (weatherIsBlockedByUniqueWindow(e, recentFloors)) return weatherPlanReject(counts, 'unique');
    if (excl.has(e.name)) return weatherPlanReject(counts, 'occupied');
    if (mutedSet?.has(e.name)) return weatherPlanReject(counts, 'muted');
    return matchEntryCondition(e, locInfo.region, dt, base, axes, cel, locInfo, false, counts);
  });
  if (audit) result.excluded = entries.filter(entry => excl.has(entry.name) && weatherCanSample(entry, loreCatalog) && !mutedSet?.has(entry.name)
    && ['local_rare', 'local_micro'].includes(channelOf(entry)) && matchEntryCondition(entry, locInfo.region, dt, base, axes, cel, locInfo, false))
    .map(entry => ({ id: entry.entryId ?? entry.name, name: entry.name, reason: '已由大区天象抽中（局部池防重抽）' }));
  const rare = eligible.filter(e => channelOf(e) === 'local_rare' && !(weatherSpecOf(e).pool?.guaranteedScene || e.scheduleKind === 'guaranteed_scene' || e.admission?.scheduleKind === 'guaranteed_scene'));
  const micro = eligible.filter(e => channelOf(e) === 'local_micro' && !(weatherSpecOf(e).pool?.guaranteedScene || e.scheduleKind === 'guaranteed_scene' || e.admission?.scheduleKind === 'guaranteed_scene'));
  const guaranteedLocal = eligible.filter(e => (weatherSpecOf(e).pool?.guaranteedScene || e.scheduleKind === 'guaranteed_scene' || e.admission?.scheduleKind === 'guaranteed_scene') && ['local_rare', 'local_micro'].includes(channelOf(e)));
  if (guaranteedLocal.length) {
    appendPlanCandidate(result.candidates, guaranteedLocal[0], 1, 'local', chasedSet, blacklistSet, mutedSet, 1);
    return weatherFinalizePlan(result);
  }
  const blocked = e => Boolean(blacklistSet && blacklistSet.has(e.name));
  const chased = pool => Boolean(chasedSet && pool.some(e => chasedSet.has(e.name) && !blocked(e)));
  const rareGate = rare.length && rare.every(blocked) ? 0.01 : (chased(rare) ? 0.22 : 0.07);
  const microGate = (micro.length && micro.every(blocked) ? 0.03 : (chased(micro) ? 0.62 : 0.38)) * Math.min(1,micro.length/2.5);
  const addPool = (pool, mass) => { if (!pool.length) return; const weights = pool.map(e => getCandidateWeight(e.name, chasedSet, blacklistSet) * (weatherSpecOf(e).pool?.weightMultiplier ?? 1) * weatherBiomeWeight(e,locInfo.region,locInfo)); const total = weights.reduce((a, b) => a + b, 0) || 1; pool.forEach((e, i) => { const p = mass * weights[i] / total; appendPlanCandidate(result.candidates, e, p, 'local', chasedSet, blacklistSet, mutedSet, weights[i]); }); };
  addPool(rare, rareGate);
  addPool(micro, (1 - (rare.length ? rareGate : 0)) * microGate);
  return weatherFinalizePlan(result, multiplier);
}

function executeWeatherPlan(plan, roll, auditDraws, scope) {
  const candidates = plan?.candidates?.filter(candidate => weatherCanSample(candidate.entry)) || [];
  const disaster = plan?.disaster?.entry && !weatherCanSample(plan.disaster.entry) ? null : plan?.disaster;
  const r = Number(roll) || 0;
  const hit = candidates.find(candidate => r >= candidate.start && r < candidate.end);
  if (auditDraws) {
    const outcome = disaster ? 'disaster_override' : !plan ? 'blocked' : hit ? 'picked' : candidates.length ? 'miss' : 'empty';
    auditDraws.push({ domain: 'weather', ...scope, outcome, roll: plan && !disaster ? r : null,
      emptyProbability: plan && !disaster ? Math.max(0, 1 - candidates.reduce((sum, row) => sum + row.probability, 0)) : null,
      ...(plan?.excluded?.length && { excluded: plan.excluded }),
      picked: disaster ? [disaster.entry?.entryId ?? disaster.name] : hit ? [hit.entry.entryId ?? hit.entry.name] : [],
      reason: { disaster_override: '灾厄调度占用本次抽选', blocked: '当前场景未开放此池', picked: '命中候选概率区间', miss: '随机抽签落在空签区间', empty: '无符合条件的候选' }[outcome],
      candidates: candidates.map(candidate => ({ id: candidate.entry.entryId ?? candidate.entry.name, name: candidate.entry.name,
        weight: candidate.weight ?? null, probability: candidate.probability, picked: candidate === hit,
        probabilityBasis: candidate.weight == null ? 'priority_step' : 'weighted_pool', start: candidate.start, end: candidate.end,
        reason: candidate === hit ? '命中候选概率区间' : hit ? '权重竞争落选' : '随机抽签未中（空签）' })) });
  }
  return disaster || (hit ? planResult(hit) : null);
}

function evaluateRegionSpecial(seed, region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfoOpt, planOpts) {
  const salt = (locInfoOpt && locInfoOpt.subRegionId) ? `${region.id}|${locInfoOpt.subRegionId}` : region.id;
  return executeWeatherPlan(buildRegionSpecialPlan(seed, region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfoOpt, null, planOpts), rand01(`${seed}|${salt}|${dt.totalSlots}|spec`));
}

function projectWeatherCandidates(plan) {
  if (!plan) return [];
  if (plan.disaster) {
    if (plan.disaster.entry && !weatherCanSample(plan.disaster.entry)) return [];
    return [{ name: plan.disaster.name, tier: 'disaster', icon: 'disaster', probPct: 100, probability: 1, isHighProb: true, isChased: false, isBlacklisted: false, isLocalOnly: false, summary: plan.disaster.summary }];
  }
  return plan.candidates.filter(({ entry }) => weatherCanSample(entry)).map(({ entry, probability, channel, isChased, isBlacklisted }) => {
    const probPct = Math.round(probability * 10000) / 100;
    return { name: entry.name, tier: entry.tier, icon: entry.iconKey, probPct, probability, channel,
      isHighProb: probPct >= 60, isChased, isBlacklisted, isLocalOnly: channel === 'local', summary: entry.summary };
  });
}

function sortWeatherCandidates(rows) {
  return rows.sort((a, b) => b.probability - a.probability || a.name.localeCompare(b.name, 'zh'));
}

function evaluateRegionCandidates(region, dt, base, axes, cel, loreCatalog, activeDisasters, locInfo, chasedSet, blacklistSet, mutedSet, excludeNames, planOpts) {
  const macro = buildRegionSpecialPlan('', region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfo, null, planOpts);
  const full = (macro.disaster || macro.totalProbability >= 1) && !weatherPlanMultiplier(planOpts, 1);
  const local = full || weatherIsActiveDisaster(macro.disaster) ? null : buildLocalSurprisePlan('', locInfo, dt, base, axes, cel, loreCatalog, chasedSet, excludeNames, blacklistSet, mutedSet, false, planOpts);
  return sortWeatherCandidates(projectWeatherCandidates(macro).concat(projectWeatherCandidates(local)));
}

function getEntryAxisTarget(entry, reg, cel, dt) {
  const env = resolveEntryConditionEnvelope(entry, { region: reg, dt: dt || {}, cel, base: reg?.base });
  return { tMin: env.tempRange[0], tMax: env.tempRange[1], wMin: env.moistRange[0], wMax: env.moistRange[1], mMin: env.magicRange[0], mMax: env.magicRange[1], cel };
}

function createWeatherDomain() {
  return { id: 'weather', label: '气象', version: 1, capabilities: ['wakeCatalog','weatherImpactSource'],
    injectionSlot: { allowWhenDomainDisabled: true },
    codexViews: [{ id: 'weather', domain: 'weather', label: '天象', kind: 'weather', capabilities: ['codex','search','prewarm'] }],
    impactSources({ snapshot, catalog }) {
      const local = snapshot.currentSubRegion || snapshot.currentRegion;
      const fixed = (snapshot.globalPhenomena || []).filter(hit => hit.entry && weatherFixedGlobalVisible(hit.entry, snapshot.celestial));
      return [local?.special, snapshot.localSurprise, ...fixed]
        .filter(hit => hit?.name && !(hit.kind === 'disaster' && hit.stage === '平息'))
        .map(hit => catalog?.byName?.[hit.name]).filter(Boolean);
    },
    worldbook: { parseEntries: parseLoreEntries, includeDisabled: true },
    evaluate: ({ envView }) => ({ environment: envView, specialWeatherEnabled: true }),
    evaluateSilent: ({ envView }) => ({ environment: envView, specialWeatherEnabled: false }) };
}

module.exports = { createWeatherDomain, weatherFixedGlobalVisible, isWeatherGlobalFixedActive,
  hashStr,
  rand01,
  axisTier,
  simulateRegionAxes,
  pickBaseWeather,
  matchEntryCondition,
  extractChasedPhenomena,
  extractAscensionState,
  detectWeatherMageAffinity,
  evaluateRegionCandidates,
  evaluateEntryRadar,
  detectEternalNight,
  readActiveDisasters,
  resolveDisplayMoistLabel,
  resolvePhenomenonBaseOverride,
  isManaResonanceConflict,
  buildRegionSchedule,
  computeRegionSubRegions,
  weatherProjectCurrentObservation,
  computeWorldWeather,
  resolveEntryConditionEnvelope,
  buildRegionSpecialPlan,
  buildLocalSurprisePlan,
  executeWeatherPlan,
  evaluateRegionSpecial
};
