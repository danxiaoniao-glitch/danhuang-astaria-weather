const { parseLoreEntries } = require('./loreScanner');
const { SCRIPT_VERSION } = require('./versioning');
// Lightweight 0-100 Three-Axis Weather Engine + Causal Companions + Anti-Spoiler 3-Day Forecast
// Pure module: works identically in Node tests and TavernHelper browser bundle.

const { PERIODS, parseWorldTime, addDays, getCelestialState } = require('./calendar');
const { REGIONS, REGION_BY_ID, mapDisasterToRegions, resolveLocation } = require('./regions');
const { computeRawContinentalEnvironment, sealStandardEnvironmentView, axisTier, simulateRegionAxes, pickBaseWeather, detectEternalNight, buildSubRegionLocInfo, buildRegionSchedule, computeRawSubRegion, buildStandardEnvironment, readEnvironmentTime, readEnvironmentAxes, readEnvironmentWeather } = require('./envKernel');

const { hashStr, rand01 } = require('./poolKernel');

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
function matchEntryCondition(entry, region, dt, base, axes, cel, locInfo, allowAllTags) {
  if (!entry || entry.disabled) return false;

  // Eternal night & arctic white-night guards
  const isWhiteNight = Boolean(
    (cel && cel.arcticWhiteNight) ||
    (!cel.eternalNight && (dt.month === 5 || dt.month === 6) && dt.periodId === 'night' &&
      (region.whiteNightRegion || (locInfo && locInfo.whiteNightPossible)))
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

  const envelope = resolveEntryConditionEnvelope(entry, { region, dt, cel, base, allowAllTags });
  const inRange = (value, [min, max]) => (min === 0 && max === 100) || (value >= min && value <= max);
  if (!inRange(axes.effectiveTemp, envelope.tempRange) || !inRange(axes.effectiveMoist, envelope.moistRange)
      || !inRange(axes.effectiveMagic, envelope.magicRange)) return false;

  // Special explicit lore rules & astrophysical/seasonal/thermal gates
  if (entry.name === '蚀日' && region.id !== 'kemosh') return false;
  if (entry.name === '地动' && region.id !== 'storm_desert' && region.id !== 'beast_steppe') return false;
  if (entry.name === '史莱姆雨' && !(cel.blueMoon.manaTide && (base.kind === 'rain' || base.kind === 'storm') && !/艾瑟嘉德|伯伦斯枢纽/.test(locInfo ? locInfo.raw : ''))) return false;
  if (entry.name === '极光爆发') {
    if (!isDarkSky || base.kind !== 'clear') return false;
    if (region.id === 'bernes_fog' && !(dt.month >= 10 || dt.month <= 2)) return false;
  }
  if (entry.name === '祝圣恩典日' && ((dt.weekdayChar !== '日' && dt.festival !== '神恩日') || base.kind !== 'clear' || cel.eternalNight)) return false;
  if ((entry.name === '霞光' || entry.name === '绚丽霞光') && (cel.eternalNight || !(dt.periodId === 'dusk' || dt.periodId === 'morning') || base.kind === 'snow' || base.kind === 'storm')) return false;
  if (entry.name === '云海与云瀑' && !(base.justCleared || (base.kind === 'clear' && region.tags.includes('mountain')))) return false;
  if (entry.name === '太阳雨' && (cel.eternalNight || !(base.kind === 'rain_light' || (base.kind === 'clear')))) return false;
  if (entry.name === '幻日与日晕' && (cel.eternalNight || !(base.kind === 'clear' && dt.periodId === 'morning'))) return false;
  if (entry.name === '钻石尘' && !(base.kind === 'clear' && dt.periodId === 'morning')) return false;
  if (entry.name === '瞬霜' && !(dt.periodId === 'morning')) return false;
  if (entry.name === '大地骤醒' && !(base.kind === 'rain' || base.kind === 'rain_light')) return false;
  if (entry.name === '铁火云幕群' && !(locInfo && locInfo.microTags.forge)) return false;
  if (entry.name === '血色残阳' && (cel.eternalNight || !(locInfo && locInfo.microTags.battlefield && dt.periodId === 'dusk'))) return false;
  if (entry.name === '冷火雾' && !(base.kind === 'mist' && (region.id === 'wailing_swamp' || (locInfo && (locInfo.microTags.swamp || locInfo.microTags.battlefield))))) return false;
  if (entry.name === '凝露' && !(dt.periodId === 'morning' && base.kind !== 'snow' && (locInfo ? locInfo.microTags.forest : region.tags.includes('forest')))) return false;
  if (entry.name === '游光' && (cel.eternalNight || !(base.kind === 'clear' && (dt.periodId === 'morning' || dt.periodId === 'noon')))) return false;
  if (entry.name === '纱虹' && (cel.eternalNight || !(base.kind === 'clear' && dt.periodId === 'noon' && (locInfo ? locInfo.microTags.citySquare : true)))) return false;
  if (entry.name === '归火石息' && (cel.eternalNight || !(dt.periodId === 'dusk' && base.kind === 'clear'))) return false;
  if (entry.name === '绿闪' && (cel.eternalNight || !((dt.periodId === 'dusk' || dt.periodId === 'morning') && base.kind === 'clear' && (locInfo ? locInfo.microTags.coast : region.tags.includes('coast'))))) return false;
  if (entry.name === '云海光环' && (cel.eternalNight || !(base.kind === 'clear' && (locInfo ? locInfo.microTags.mountain : region.tags.includes('mountain'))))) return false;
  if (entry.name === '彩影之夜' && !(isDarkSky && base.kind === 'clear')) return false;
  if (entry.name === '弓与翼的霜辉' && !(isDarkSky && base.kind === 'clear' && cel.silverMoon.bowAndWingsWindow)) return false;
  if (entry.name === '星环连闪' && !(isDarkSky && base.kind === 'clear' && cel.ringVisible)) return false;
  if (entry.name === '映天' && !(isDarkSky && base.kind === 'clear')) return false;
  if (entry.name === '金丝垂星' && (cel.eternalNight || !(dt.periodId === 'dusk' && base.kind === 'clear'))) return false;
  if (entry.name === '星钟归中' && !(base.kind === 'clear' && cel.skyClockWindow)) return false;
  if (entry.name === '天帷大彗' && !(base.kind === 'clear' && (cel.cometDaylight || isDarkSky))) return false;
  if (entry.name === '夜之眼' && !(isDarkSky && base.kind === 'clear')) return false;
  if (entry.name === '掩映双星之摆' && !(base.kind === 'clear' && (dt.weekdayChar === '日' || dt.weekdayChar === '三' || dt.weekdayChar === '四'))) return false;
  if (entry.name === '流星雨' && !(isDarkSky && base.kind === 'clear')) return false;

  // Thermal, seasonal, and diurnal plausibility guards for macro & fantasy phenomena
  if (entry.name === '干热风' && !(!cel.eternalNight && dt.periodId !== 'night' && base.kind !== 'snow' && base.kind !== 'rain')) return false;
  if (entry.name === '沙尘暴' && !((base.kind === 'wind' || base.kind === 'storm' || region.climateType === 'arid_desert' || region.climateType === 'storm_desert'))) return false;
  if (entry.name === '花瓣雨与落叶暴' && !(base.kind !== 'snow' && !cel.eternalNight)) return false;
  if ((entry.name === '彩鳞风' || entry.name === '蒲公英天') && !(!cel.eternalNight && base.kind !== 'snow' && base.kind !== 'rain' && base.kind !== 'storm')) return false;
  if (entry.name === '兽祖的风息') {
    if (region.id === 'augustium' && !(locInfo && /驰原/.test(locInfo.raw || ''))) return false;
    if (!(base.kind !== 'snow' && base.kind !== 'storm')) return false;
  }
  if (entry.name === '紫梦晚风' && !((base.kind === 'clear' || base.kind === 'cloudy') && (dt.periodId === 'dusk' || dt.periodId === 'night'))) return false;
  if (entry.name === '妖精迷岚' && !(base.kind !== 'snow' && base.kind !== 'storm' && base.kind !== 'rain')) return false;
  if (entry.name === '银叶潮' && !(isDarkSky && base.kind !== 'snow' && base.kind !== 'storm')) return false;
  if (entry.name === '不落黄昏' && (cel.eternalNight || dt.periodId === 'night' || base.kind === 'snow' || base.kind === 'storm')) return false;
  if (entry.name === '垂天' && !(isDarkSky || base.kind === 'cloudy' || base.kind === 'rain' || base.kind === 'storm' || base.kind === 'snow')) return false;

  // General condition check
  if (!allowAllTags) {
    const cond = entry.weatherCondition;
    if (cond === 'clear' && base.kind !== 'clear') return false;
    if (cond === 'clear_cold' && (base.kind !== 'clear')) return false;
    if (cond === 'rain' && base.kind !== 'rain' && base.kind !== 'rain_light' && base.kind !== 'storm') return false;
    if (cond === 'storm' && base.kind !== 'storm') return false;
    if (cond === 'wind' && base.kind !== 'wind' && (base.kind !== 'clear' || axes.effectiveMoist === envelope.moistRange[1])) return false;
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
/**
 * Compute continuous micro-climate subRegions inside a macro-region.
 */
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

  return reg.subRegions.map((sr, index) => {
    const { axes, srLoc, srCel, rawBase } = o.rawRegion?.subRegions[index] || computeRawSubRegion(seed, reg, sr, parsed, eternalNight, regBias, locInfo, o.extension);
    const planBase = o.baseOverride ? { ...rawBase, ...o.baseOverride } : rawBase;
    const macroPlan = buildRegionSpecialPlan(seed, reg, parsed, planBase, axes, srCel, loreCatalog, disasters, chasedSet, blacklistSet, mutedSet, srLoc, globalSet);
    let special = executeWeatherPlan(macroPlan, rand01(`${seed}|${reg.id}|${sr.id}|${parsed.totalSlots}|spec`));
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
    extension,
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
  const rawFrame = computeRawContinentalEnvironment({ seed, time: parsed, location: locInfo, statData, eternalOverride, mageBias: effectiveMageBias, extension });
  const narrativeSync = parseNarrativeWeatherSync(aiTexts, loreCatalog, locInfo.regionId);

  // 1. Compute all 15 macro-regions using sub-region ground truth (active player sub-region for current region, primary capital sub-region otherwise)
  const regions = {};
  let currentLocalPlan = null;
  let localChased = chasedSet;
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
      regBias,
      extension,
      baseOverride: regSync?.baseOverride,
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
    const axes = repSub ? repSub.axes : simulateRegionAxes(seedScope, region, parsed, parsed.totalSlots, { eternalNight, axisBias: combinedBias, extension, worldSeed: seed });
    if (axes.dTemp == null) {
      const prevDayAxes = simulateRegionAxes(seedScope, region, parsed, Math.max(0, parsed.totalSlots - 4), { eternalNight, axisBias: combinedBias, extension, worldSeed: seed });
      axes.dTemp = axes.effectiveTemp - prevDayAxes.effectiveTemp;
      axes.dMoist = axes.effectiveMoist - prevDayAxes.effectiveMoist;
      axes.dMagic = axes.effectiveMagic - prevDayAxes.effectiveMagic;
    }

    const repLoc = subMeta ? buildSubRegionLocInfo(region, subMeta, isCurrentMacro ? locInfo : null) : (isCurrentMacro ? locInfo : null);
    const regCel = getCelestialState(parsed, { isArctic: Boolean((repLoc && repLoc.isArcticSpot) || region.id === 'exile_frozen'), eternalNight });

    const macroPlan = repSub ? null : buildRegionSpecialPlan(seed, region, parsed, { ...pickBaseWeather(seedScope, region, parsed, axes, { eternalNight }), ...regSync?.baseOverride }, axes, regCel, loreCatalog, disasters, effectiveRegChased, blacklistSet, mutedSet, repLoc);
    let special = repSub ? repSub.special : executeWeatherPlan(macroPlan, rand01(`${seed}|${region.id}|${parsed.totalSlots}|spec`));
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

    const macroCandidates = repSub?.macroCandidates || projectWeatherCandidates(macroPlan);
    const localPlan = special?.kind === 'disaster' ? null : buildLocalSurprisePlan(seed,
      isCurrentMacro ? locInfo : repLoc, parsed, base, axes, isCurrentMacro ? cel : regCel,
      loreCatalog, effectiveRegChased, special?.name, blacklistSet, mutedSet);
    if (isCurrentMacro) {
      currentLocalPlan = localPlan;
      localChased = regChased;
    }
    const candidates = sortWeatherCandidates(macroCandidates.concat(projectWeatherCandidates(localPlan)));

    const { forecastNext } = rawRegion.schedule;
    const todayPeriods = rawRegion.schedule.todayPeriods.map(p => p.isCurrent && regSync?.baseOverride ? { ...p, label: regSync.baseOverride.label, icon: regSync.baseOverride.icon } : p);
    const forecast = rawRegion.schedule.forecast.map((p, i) => i ? p : { ...p, dayLabel: base.label, icon: base.icon });
    const schedule = { todayPeriods, forecastNext, forecast };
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
  const localSurprise = executeWeatherPlan(currentLocalPlan, rand01(`${seed}|local|${locInfo.regionId}|${parsed.totalSlots}|surprise`));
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

  const rawRegion = rawFrame.regions[locInfo.regionId];
  const rawView = buildStandardEnvironment({ seed, location: locInfo, time: parsed, celestial: cel, axes: rawRegion.axes, base: rawRegion.base,
    droughtWarn: rawRegion.droughtWarn, forecastNext: rawRegion.schedule.forecastNext, anomalies: rawRegion.axes.anomalies,
    subRegionWeather: Object.fromEntries(rawRegion.subRegions.map(sr => [sr.id, sr.rawBase])) });
  const patch = { weatherOverride: currentSubRegion?.base || curRegState.base,
    hasDisaster: Boolean((currentSubRegion || curRegState).special?.kind === 'disaster'), specialKind: (currentSubRegion || curRegState).special?.kind || null,
    localSurpriseKind: localSurprise?.kind || null, subRegionWeatherOverrides: Object.fromEntries(curRegState.subRegions.map(sr => [sr.id, sr.base])) };
  const sealed = extension?.applyModifiers ? extension.applyModifiers(rawView, patch) : sealStandardEnvironmentView(rawView, [patch]);
  const environment = extension?.projectDimensions(sealed) || sealed;
  curRegState.environment = environment;

  return {
    version: SCRIPT_VERSION,
    seed,
    environment,
    forecastNext: curRegState.forecastNext,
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

  const spec = getEntryAxisTarget(entry, reg, cel, dt);
  const tFit = axisRangeFit(curT, spec.tMin, spec.tMax);
  const wFit = axisRangeFit(curW, spec.wMin, spec.wMax);
  const mFit = axisRangeFit(curM, spec.mMin, spec.mMax);
  const syncPct = Math.round((tFit.score + wFit.score + mFit.score) / 3);

  const cands = (reg && Array.isArray(reg.candidates)) ? reg.candidates : [];
  const cand = cands.find(c => c.name === entry.name) || null;
  const isBlocked = Boolean(o.isBlacklisted || (cand && cand.isBlacklisted));
  const isChased = Boolean((cand && cand.isChased) || (Array.isArray(snap.chasedNames) && snap.chasedNames.includes(entry.name))) && !isBlocked;
  const weight = isBlocked ? BLACKLIST_WEIGHT : (isChased ? 4 : 1);
  const localTier = ['micro', 'grace', 'sovereign'].includes(entry.tier);
  const totalWeight = cands.filter(c => Boolean(c.isLocalOnly) === localTier && (!localTier || (c.tier === 'micro') === (entry.tier === 'micro')))
    .reduce((s, c) => s + (c.isBlacklisted ? BLACKLIST_WEIGHT : (c.isChased ? 4 : 1)), 0);
  const probPct = cand ? cand.probPct : 0;

  const regId = reg && reg.id;
  const regionOk = !entry.regionIds || !entry.regionIds.length || (regId ? entry.regionIds.includes(regId) : false);
  const monthOk = !entry.months || !entry.months.length || (dt.month ? entry.months.includes(dt.month) : false);
  const periodOk = !entry.periods || !entry.periods.length || (dt.periodId ? (entry.periods.includes(dt.periodId) || (snap.eternalNight && entry.periods.includes('night'))) : false);
  const skyOk = Boolean(cand) || !(regionOk && monthOk && periodOk && tFit.ok && wFit.ok && mFit.ok);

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

// B1: one authoritative condition envelope feeds both matching and radar display.
function resolveEntryConditionEnvelope(entry, ctx) {
  const e = entry || {};
  const nm = String(e.name || '');
  const cond = ctx?.allowAllTags ? '' : e.weatherCondition;
  const dt = ctx?.dt || {};
  const kind = ctx?.base?.kind;
  const temperatureLimits = {
    '钻石尘': [0, 18], '幻日与日晕': [0, 24], '瞬霜': [0, 26], '夜之眼': [0, 44],
    '干热风': [52, 100], '沙尘暴': [38, 100], '花瓣雨与落叶暴': [38, 100],
    '彩鳞风': [40, 100], '蒲公英天': [40, 100], '紫梦晚风': [40, 100],
    '兽祖的风息': [36, 100], '妖精迷岚': [34, 100]
  };
  const tempRange = temperatureLimits[nm] || (cond === 'clear_cold' ? [0, 30]
    : cond === 'snow_or_cold' && kind !== 'snow' ? [0, 32] : [0, 100]);
  const moistRange = nm === '干热风' ? [0, 48] : nm === '沙尘暴' ? [0, 42]
    : nm === '圣艾尔摩之火' && kind !== 'storm' ? [80, 100]
      : nm === '太阳雨' && kind !== 'rain_light' ? [45, 100]
        : cond === 'mist' && kind !== 'mist' ? [55, 100]
          : cond === 'wind' && kind !== 'wind' ? [0, 60] : [0, 100];
  const magicRange = nm === '魔力失衡' ? [56, 100]
    : nm === '银叶潮' && dt.month > 3 ? [52, 100] : [0, 100];
  // Lunar and named celestial gates are calendar/sky gates, not invented mana bands.
  return {
    tempRange, moistRange, magicRange,
    allowedWeatherKinds: cond ? [cond] : null,
    requiresManaTide: nm === '史莱姆雨',
    requiresJustCleared: nm === '霞光' || nm === '绚丽霞光' || nm === '云海与云瀑',
    customCheck: null
  };
}

function buildPlanCandidate(entry, probability, channel, blocked, chased) {
  return { entry, probability: Math.max(0, probability), channel, isBlacklisted: blocked, isChased: chased };
}

function planResult(candidate) {
  const e = candidate.entry;
  return { kind: e.tier, name: e.name, summary: e.summary, icon: e.iconKey, entry: e };
}

function appendPlanCandidate(out, entry, probability, channel, chasedSet, blacklistSet, mutedSet) {
  if (!entry || entry.disabled || probability <= 0 || (mutedSet && mutedSet.has(entry.name))) return;
  const blocked = Boolean(blacklistSet && blacklistSet.has(entry.name));
  const chased = Boolean(chasedSet && chasedSet.has(entry.name) && !blocked);
  out.push(buildPlanCandidate(entry, probability, channel, blocked, chased));
}

function buildRegionSpecialPlan(seed, region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfoOpt, globalNames) {
  const empty = { channel: 'macro', candidates: [], disaster: null };
  if (!loreCatalog || !loreCatalog.enabled) return empty;
  const active = (activeDisasters || []).find(d => d.regions.includes(region.id)
    && (d.name !== '火风暴' || region.id !== 'augustium' || locInfoOpt?.subRegionId === 'augustium_chiyuan'));
  if (active) {
    const entry = loreCatalog.byName && loreCatalog.byName[active.name];
    return { channel: 'macro', candidates: [], disaster: { kind: 'disaster', name: active.name, summary: entry ? entry.summary : `${active.name}正在波及${region.shortName}`, icon: 'disaster', entry: entry || null, stage: active.stage || '持续中' } };
  }
  const candidates = [];
  const isBlocked = n => Boolean(blacklistSet && blacklistSet.has(n));
  const isChased = n => Boolean(chasedSet && chasedSet.has(n) && !isBlocked(n) && !(mutedSet && mutedSet.has(n)));
  let remaining = 1;
  const addStep = (entry, odds) => {
    if (!entry || entry.disabled || mutedSet?.has(entry.name) || isManaResonanceConflict(entry, cel, globalNames) || odds <= 0) return;
    const p = remaining * odds;
    appendPlanCandidate(candidates, entry, p, 'macro', chasedSet, blacklistSet, mutedSet);
    remaining *= (1 - odds);
  };
  const byName = loreCatalog.byName || {};
  if (cel && cel.blueMoon && cel.blueMoon.manaTide && byName['魔力涨潮'] && !byName['魔力涨潮'].disabled) {
    const slime = byName['史莱姆雨'];
    if (slime && matchEntryCondition(slime, region, dt, base, axes, cel, locInfoOpt || null, false)) addStep(slime, isBlocked(slime.name) ? 0.03 : 0.45);
  }
  const color = byName['彩影之夜'];
  if (cel?.blueMoon?.manaTide && color && matchEntryCondition(color, region, dt, base, axes, cel, locInfoOpt || null, false)) {
    addStep(color, isBlocked(color.name) ? 0.04 : 0.45);
  }
  const causal = [];
  if (region.id === 'bernes_fog' && (dt.month >= 10 || dt.month <= 2) && (dt.periodId === 'night' || (cel && cel.eternalNight)) && base.kind === 'clear') causal.push(['极光爆发', isChased('极光爆发') ? 0.85 : 0.72]);
  if (!(cel && cel.eternalNight) && dt.periodId === 'dusk' && base.justCleared) causal.push(['霞光', isChased('霞光') ? 0.80 : 0.65]);
  if (region.tags.includes('mountain') && base.justCleared) causal.push(['云海与云瀑', isChased('云海与云瀑') ? 0.78 : 0.60]);
  causal.forEach(([name, odds]) => {
    const entry = byName[name] || (name === '霞光' ? byName['绚丽霞光'] : null);
    if (entry && matchEntryCondition(entry, region, dt, base, axes, cel, locInfoOpt || null, false)) addStep(entry, isBlocked(entry.name) ? 0.03 : odds);
  });
  const independent = new Set(candidates.map(c => c.entry.name));
  const mana = (loreCatalog.enabledByTier.mana || []).filter(e => e.name !== '魔力涨潮' && e.name !== '魔力落潮');
  const pool = (loreCatalog.enabledByTier.region || []).concat(loreCatalog.enabledByTier.celestial || [], mana)
    .filter(e => !independent.has(e.name) && !isManaResonanceConflict(e, cel, globalNames) && matchEntryCondition(e, region, dt, base, axes, cel, locInfoOpt || null, false) && !mutedSet?.has(e.name));
  if (pool.length) {
    const hasChased = pool.some(e => chasedSet && chasedSet.has(e.name) && !isBlocked(e.name));
    const allBlocked = pool.every(e => isBlocked(e.name));
    const gate = allBlocked ? 0.04 : Math.min(0.68, (cel && cel.meteorPeak ? 0.55 : 0.34) + (hasChased ? 0.24 : 0));
    const weights = pool.map(e => getCandidateWeight(e.name, chasedSet, blacklistSet));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    const poolMass = remaining * gate;
    pool.forEach((e, i) => appendPlanCandidate(candidates, e, poolMass * weights[i] / total, 'macro', chasedSet, blacklistSet, mutedSet));
  }
  let cursor = 0;
  candidates.forEach(c => { c.start = cursor; c.end = cursor + c.probability; cursor = c.end; });
  return { channel: 'macro', candidates, disaster: null, totalProbability: cursor };
}

function buildLocalSurprisePlan(seed, locInfo, dt, base, axes, cel, loreCatalog, chasedSet, excludeNames, blacklistSet, mutedSet) {
  const result = { channel: 'local', candidates: [] };
  if (!locInfo || !locInfo.isOutdoor || locInfo.sanctuary || !loreCatalog || !loreCatalog.enabled) return result;
  const excl = excludeNames instanceof Set ? excludeNames : new Set(Array.isArray(excludeNames) ? excludeNames : (excludeNames ? [excludeNames] : []));
  const filt = tier => (loreCatalog.enabledByTier[tier] || []).filter(e => !excl.has(e.name) && !(mutedSet && mutedSet.has(e.name)) && matchEntryCondition(e, locInfo.region, dt, base, axes, cel, locInfo, false));
  const rare = filt('grace').concat(filt('sovereign'));
  const micro = filt('micro');
  const blocked = e => Boolean(blacklistSet && blacklistSet.has(e.name));
  const chased = pool => Boolean(chasedSet && pool.some(e => chasedSet.has(e.name) && !blocked(e)));
  const rareGate = rare.length && rare.every(blocked) ? 0.01 : (chased(rare) ? 0.22 : 0.07);
  const microGate = micro.length && micro.every(blocked) ? 0.03 : (chased(micro) ? 0.62 : 0.38);
  let cursor = 0;
  const addPool = (pool, mass) => { if (!pool.length) return; const weights = pool.map(e => getCandidateWeight(e.name, chasedSet, blacklistSet)); const total = weights.reduce((a, b) => a + b, 0) || 1; pool.forEach((e, i) => { const p = mass * weights[i] / total; appendPlanCandidate(result.candidates, e, p, 'local', chasedSet, blacklistSet, mutedSet); }); };
  addPool(rare, rareGate);
  addPool(micro, (1 - (rare.length ? rareGate : 0)) * microGate);
  result.candidates.forEach(c => { c.start = cursor; c.end = cursor + c.probability; cursor = c.end; });
  result.totalProbability = cursor;
  return result;
}

function executeWeatherPlan(plan, roll) {
  if (!plan) return null;
  if (plan.disaster) return plan.disaster;
  const r = Number(roll) || 0;
  const hit = (plan.candidates || []).find(c => r >= c.start && r < c.end);
  return hit ? planResult(hit) : null;
}

function evaluateRegionSpecial(seed, region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfoOpt) {
  const salt = (locInfoOpt && locInfoOpt.subRegionId) ? `${region.id}|${locInfoOpt.subRegionId}` : region.id;
  return executeWeatherPlan(buildRegionSpecialPlan(seed, region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfoOpt), rand01(`${seed}|${salt}|${dt.totalSlots}|spec`));
}

function evaluateLocalSurprise(seed, locInfo, dt, base, axes, cel, loreCatalog, chasedSet, excludeNames, blacklistSet, mutedSet) {
  return executeWeatherPlan(buildLocalSurprisePlan(seed, locInfo, dt, base, axes, cel, loreCatalog, chasedSet, excludeNames, blacklistSet, mutedSet), rand01(`${seed}|local|${locInfo && locInfo.regionId}|${dt.totalSlots}|surprise`));
}

function projectWeatherCandidates(plan) {
  if (!plan) return [];
  if (plan.disaster) {
    return [{ name: plan.disaster.name, tier: 'disaster', icon: 'disaster', probPct: 100, probability: 1, isHighProb: true, isChased: false, isBlacklisted: false, isLocalOnly: false, summary: plan.disaster.summary }];
  }
  return plan.candidates.map(({ entry, probability, channel, isChased, isBlacklisted }) => {
    const probPct = Math.round(probability * 10000) / 100;
    return { name: entry.name, tier: entry.tier, icon: entry.iconKey, probPct, probability, channel,
      isHighProb: probPct >= 60, isChased, isBlacklisted, isLocalOnly: channel === 'local', summary: entry.summary };
  });
}

function sortWeatherCandidates(rows) {
  return rows.sort((a, b) => b.probability - a.probability || a.name.localeCompare(b.name, 'zh'));
}

function evaluateRegionCandidates(region, dt, base, axes, cel, loreCatalog, activeDisasters, locInfo, chasedSet, blacklistSet, mutedSet, excludeNames) {
  const macro = buildRegionSpecialPlan('', region, dt, base, axes, cel, loreCatalog, activeDisasters, chasedSet, blacklistSet, mutedSet, locInfo);
  const local = macro.disaster ? null : buildLocalSurprisePlan('', locInfo, dt, base, axes, cel, loreCatalog, chasedSet, excludeNames, blacklistSet, mutedSet);
  return sortWeatherCandidates(projectWeatherCandidates(macro).concat(projectWeatherCandidates(local)));
}

function getEntryAxisTarget(entry, reg, cel, dt) {
  const env = resolveEntryConditionEnvelope(entry, { region: reg, dt: dt || {}, cel, base: reg?.base });
  return { tMin: env.tempRange[0], tMax: env.tempRange[1], wMin: env.moistRange[0], wMax: env.moistRange[1], mMin: env.magicRange[0], mMax: env.magicRange[1], cel };
}

function createWeatherDomain() {
  return { id: 'weather', label: '气象', version: 1,
    worldbook: { parseEntries: parseLoreEntries, includeDisabled: true },
    evaluate: ({ envView }) => ({ environment: envView }) };
}

module.exports = { createWeatherDomain,
  hashStr,
  rand01,
  axisTier,
  simulateRegionAxes,
  pickBaseWeather,
  matchEntryCondition,
  extractChasedPhenomena,
  extractAscensionState,
  detectWeatherMageAffinity,
  parseNarrativeWeatherSync,
  evaluateRegionCandidates,
  evaluateEntryRadar,
  detectEternalNight,
  readActiveDisasters,
  resolveDisplayMoistLabel,
  resolvePhenomenonBaseOverride,
  isManaResonanceConflict,
  buildRegionSchedule,
  computeRegionSubRegions,
  computeWorldWeather,
  resolveEntryConditionEnvelope,
  buildRegionSpecialPlan,
  buildLocalSurprisePlan,
  executeWeatherPlan,
  evaluateRegionSpecial,
  evaluateLocalSurprise
};
