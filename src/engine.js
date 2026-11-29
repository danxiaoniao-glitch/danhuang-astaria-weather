// Lightweight 0-100 Three-Axis Weather Engine + Causal Companions + Anti-Spoiler 3-Day Forecast
// Pure module: works identically in Node tests and TavernHelper browser bundle.

const { PERIODS, parseWorldTime, addDays, getCelestialState } = require('./calendar');
const { REGIONS, REGION_BY_ID, mapDisasterToRegions, resolveLocation } = require('./regions');

const { hashStr, rand01 } = require('./poolKernel');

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

const { BLACKLIST_WEIGHT, getCandidateWeight, pickWeighted, resolvePoolPolicy } = require('./poolKernel');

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

const ENVIRONMENT_WEATHER_SEVERITY = { clear: 5, partly: 10, cloudy: 18, mist: 27, rain_light: 32, wind: 42, rain: 52, snow: 60, storm: 88, disaster: 100 };
function readEnvironmentSafety(location, region, weather) {
  const settlement = (region.tags || []).some(tag => ['city', 'church', 'academy'].includes(tag));
  const local = location.sanctuary ? 100 : location.isOutdoor === false ? 82 : settlement ? 72 : 48;
  return clamp(local - (ENVIRONMENT_WEATHER_SEVERITY[weather.kind] || 5) * 0.23 - (weather.kind === 'disaster' ? 28 : 0), 0, 100);
}
function readEnvironmentIntensity(weather, axes) {
  const thermal = 2 * Math.abs((axes.effectiveTemp ?? 50) - 50);
  const moisture = 2 * Math.abs((axes.effectiveMoist ?? 50) - 50);
  const severity = ENVIRONMENT_WEATHER_SEVERITY[weather.kind] || 5;
  return clamp(0.35 * thermal + 0.2 * moisture + 0.45 * severity, 0, 100);
}

// Publish the resolved local conditions after all current-weather overrides have been applied.
function buildEnvironmentView(seed, location, time, celestial, region, subRegion) {
  const { raw, regionId, subRegionId, isOutdoor, isMaritime, sanctuary, microTags } = location;
  const weather = readEnvironmentWeather(subRegion?.base || region.base);
  const axes = subRegion?.axes || region.axes;
  const subRegionWeather = Object.fromEntries(region.subRegions.map(row => [row.id, readEnvironmentWeather(row.base)]));
  return Object.freeze({
    schemaVersion: 1,
    seed,
    location: Object.freeze({ raw, regionId, subRegionId, isOutdoor, isMaritime, sanctuary: Boolean(sanctuary), microTags: Object.freeze({ ...microTags }) }),
    time: readEnvironmentTime(time),
    axes: Object.freeze({ ...readEnvironmentAxes(axes), safety: readEnvironmentSafety(location, region, weather), intensity: readEnvironmentIntensity(weather, axes) }),
    weather,
    subRegionWeather: Object.freeze(subRegionWeather),
    hasDisaster: weather.kind === 'disaster' || (subRegion ? subRegion.special : region.special)?.kind === 'disaster',
    celestial: Object.freeze({
      eternalNight: celestial.eternalNight,
      arcticWhiteNight: celestial.arcticWhiteNight,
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

module.exports = {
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
  computeWorldWeather
};
