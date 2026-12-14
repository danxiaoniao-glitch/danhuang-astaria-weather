const {
  studioClampNum, studioReadEntryFields, studioInspectEntry,
  studioResetAuthoringState, studioMarkDirtyPath,
  studioPruneUndefinedRuleLeaves, studioComposeContentWithSourceRules,
  studioIsStructuredWorldbookTitle, studioReadSourceWorldbookTitle,
  studioResolveHydratedName, studioBuildEntryTitle,
  normalizeStudioSubRegionIds, resolveSubRegionNamesList,
  parseSubRegionTextToIds, xsmRuleDtoMerge, xsmRuleDtoGet, xsmRuleDtoSet, xsmRuleDtoEqual
} = require('./studioShared');
const { REGIONS } = require('../../catalog/geoCatalog');
const { CALENDAR_PERIOD_LABELS, CALENDAR_PERIOD_DETAIL_LABELS } = require('../../catalog/calendarCatalog');
const { SKY_AUTHORING_LABELS, SKY_AUTHORING_CODES } = require('../../catalog/domainSignalCatalog');
const { WEATHER_AUTHORING_MICROTAGS, WEATHER_AUTHORING_CELESTIAL_OPTIONS, WEATHER_AUTHORING_ICON_OPTIONS } = require('../../catalog/authoringCatalog');

const weatherAuthoringMicrotags = WEATHER_AUTHORING_MICROTAGS;
const weatherAuthoringCelGates = WEATHER_AUTHORING_CELESTIAL_OPTIONS;
const weatherAuthoringIconOpts = WEATHER_AUTHORING_ICON_OPTIONS;
const weatherAuthoringCondToPremise = SKY_AUTHORING_LABELS;
const weatherAuthoringPremiseToCond = SKY_AUTHORING_CODES;

function weatherAuthoringFormatPeriods(periodId, periodsArr) {
  const list = Array.isArray(periodsArr) && periodsArr.length ? periodsArr : (periodId && periodId !== 'all' ? String(periodId).split(',').map(s => s.trim()).filter(Boolean) : []);
  if (!list.length || list.length >= 4) return '昼夜皆可';
  if (list.length === 1) {
    if (CALENDAR_PERIOD_DETAIL_LABELS[list[0]]) return CALENDAR_PERIOD_DETAIL_LABELS[list[0]];
  }
  return list.map(p => CALENDAR_PERIOD_LABELS[p] || p).join('、');
}

function weatherAuthoringParsePeriods(periodId) {
  const s = String(periodId || 'all').trim();
  if (!s || s === 'all') return null;
  const parts = s.split(',').map(x => x.trim()).filter(x => Object.hasOwn(CALENDAR_PERIOD_LABELS,x));
  return parts.length ? parts : null;
}

function weatherAuthoringEnsureRuleUi(f) {
  if (!f._ruleUi) f._ruleUi = {
    tempMin: 0, tempMax: 100, celsiusEnabled: false, celsiusMin: -10, celsiusMax: 35,
    moistMin: 0, moistMax: 100, magicMin: 0, magicMax: 100,
    microTags: [], celGates: [], forbidEternalNight: false, forbidWhiteNight: false,
    requireJustCleared: false, baseGeo: null
  };
  return f._ruleUi;
}

function createWeatherAuthoringAdapter(deps) {
  const { getOpts, getAuthoringMeta, ensureDraft } = deps;
  const weatherAuthoringOpts = () => typeof getOpts === 'function' ? getOpts() : null;

  function takeWeatherFormSnapshot(f) {
    const r = weatherAuthoringEnsureRuleUi(f);
    const opts = weatherAuthoringOpts();
    return {
      name: String(f.name || ''), tier: String(f.tier || 'region'), icon: String(f.icon || 'auto'),
      allRegions: Boolean(f.allRegions), regionIds: Array.isArray(f.regionIds) ? f.regionIds.slice() : [],
      subRegionIds: normalizeStudioSubRegionIds(f.subRegionIds || [], opts),
      monthsText: String(f.monthsText || '全年皆可'), periodId: String(f.periodId || 'all'),
      weatherPremise: String(f.weatherPremise || '任意'), summary: String(f.summary || ''),
      source: String(f.source || ''), imageUrl: String(f.imageUrl || ''), quote: String(f.quote || ''),
      scene: String(f.scene || ''), hook: String(f.hook || ''), weatherCategoryField: String(f.weatherCategoryField || ''),
      travelerNoteLabel: String(f.travelerNoteLabel || ''), hookLabel: String(f.hookLabel || ''),
      ruleUi: {
        tempMin: Number(r.tempMin) || 0, tempMax: Number(r.tempMax ?? 100), moistMin: Number(r.moistMin) || 0,
        moistMax: Number(r.moistMax ?? 100), magicMin: Number(r.magicMin) || 0, magicMax: Number(r.magicMax ?? 100),
        celsiusEnabled: Boolean(r.celsiusEnabled), celsiusMin: Number(r.celsiusMin ?? -10), celsiusMax: Number(r.celsiusMax ?? 35),
        microTags: Array.isArray(r.microTags) ? r.microTags.slice() : [], celGates: Array.isArray(r.celGates) ? r.celGates.slice() : [],
        forbidEternalNight: Boolean(r.forbidEternalNight), forbidWhiteNight: Boolean(r.forbidWhiteNight), requireJustCleared: Boolean(r.requireJustCleared)
      }
    };
  }

  function buildWeatherStudioContent(form) {
    const f = form || {};
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    const cleanName = String(f.name || '').trim() || '未命名天象';
    const meta = (tierMeta && (tierMeta[f.tier] || tierMeta.region)) || { prefix: '自然天象', label: '大区奇观', cat: '天气', tierName: '大区', quote: '旅人手记', area: '常见地带', season: '时令倾向' };
    const periodLabel = weatherAuthoringFormatPeriods(f.periodId, f.periods);
    const condParts = [String(f.monthsText || '全年皆可').trim(), periodLabel !== '昼夜皆可' ? periodLabel : '', f.weatherPremise && f.weatherPremise !== '任意' ? `${f.weatherPremise}条件下显现` : ''].filter(Boolean);
    const regionPhrase = (f.allRegions || !Array.isArray(f.regionIds) || f.regionIds.length === 0) ? '全大陆广域皆可见' : (f.regionIds.map(id => REGIONS.find(r => r.id === id)).filter(Boolean).map(r => r.shortName).join('、') || '全大陆广域皆可见');
    const lines = [`${meta.prefix}-${cleanName}:`];
    if (String(f.weatherCategoryField || '').trim()) lines.push(`  天象分类: ${String(f.weatherCategoryField).trim()}`);
    if (String(f.quote || '').trim()) {
      const q = String(f.quote).trim().replace(/^["“]|["”]$/g, '');
      lines.push(`  ${String(f.travelerNoteLabel || meta.quote || '旅人手记').trim() || '旅人手记'}: "${q}"`);
    }
    lines.push(`  天象层级: ${meta.tierName}`);
    if (f.icon && f.icon !== 'auto') lines.push(`  气象图标: ${f.icon}`);
    const cleanImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    if (/^https?:\/\/[^\s"'<>]+$/i.test(cleanImg)) lines.push(`  图鉴配图: ${cleanImg}`);
    if (String(f.summary || '').trim()) lines.push(`  预报简介: ${String(f.summary).trim()}`);
    if (String(f.source || '').trim()) lines.push(`  源头: ${String(f.source).trim()}`);
    lines.push(`  ${meta.area}: ${regionPhrase}`);
    const subNames = resolveSubRegionNamesList(f.subRegionIds || [], weatherAuthoringOpts());
    if (subNames.length > 0) lines.push(`  适用子区: ${subNames.join('、')}`);
    lines.push(`  ${meta.season}: ${condParts.join('，') || '全年皆可'}`);
    if (String(f.scene || '').trim()) lines.push(`  景象: ${String(f.scene).trim()}`);
    if (String(f.hook || '').trim()) lines.push(`  ${String(f.hookLabel || '旅途钩子').trim() || '旅途钩子'}: ${String(f.hook).trim()}`);
    return lines.join('\n');
  }

  function syncWeatherFormRule(f) {
    const r = weatherAuthoringEnsureRuleUi(f);
    const opts = weatherAuthoringOpts();
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    const meta = (tierMeta && (tierMeta[f.tier] || tierMeta.region)) || { cat: '天气' };
    const catTag = meta.cat || '天气';
    const targetPrefix = `[DLC][${catTag}]`;
    const allowedPrefixes = catTag === '灾厄' ? ['[DLC][灾厄]'] : ['[DLC][天气]', '[DLC][气象]'];
    const cleanName = String(f.name || '').trim();
    const hasSourceTitle = Boolean(
      studioReadSourceWorldbookTitle(f.sourceEntry || f.rawEntry, false) || studioIsStructuredWorldbookTitle(f.comment)
    );
    if (cleanName || hasSourceTitle) {
      f.comment = studioBuildEntryTitle({
        sourceEntry: f.sourceEntry,
        rawEntry: f.rawEntry,
        fallbackTitle: f.comment,
        hydratedName: f._hydratedSnapshot ? f._hydratedSnapshot.name : '',
        entryPrefix: targetPrefix,
        allowedPrefixes,
        strictCategory: true,
        name: cleanName,
        placeholder: '未命名天象'
      });
    }
    f.periods = weatherAuthoringParsePeriods(f.periodId);
    if (typeof f._rawOverrideContent === 'string') {
      f.content = f._rawOverrideContent;
      f.sourceContent = f._rawOverrideContent;
      const inspected = studioInspectEntry('weather', { name: f.name, comment: f.comment, content: f._rawOverrideContent }, opts);
      f.rule = inspected && Object.keys(inspected.explicitRule || {}).length ? xsmRuleDtoMerge(inspected.explicitRule) : null;
      return f.rule;
    }
    const subIds = normalizeStudioSubRegionIds(f.subRegionIds || [], opts);
    if (subIds.length === 0 && r.baseGeo && typeof r.baseGeo === 'object') {
      delete r.baseGeo.subRegionIds;
      if (!Object.keys(r.baseGeo).length) r.baseGeo = null;
    }
    const snap = f._hydratedSnapshot;
    if (snap && typeof f.sourceContent === 'string') {
      const ru = snap.ruleUi;
      const sources = f._sources || {};
      const isStructSource = ['yaml', 'ejs', 'mixed'].includes(f._sourceFormat);
      const wantsStruct = isStructSource || (f.ruleFormat && f.ruleFormat !== 'preserve');
      const changed = (a, b) => !xsmRuleDtoEqual(a, b);
      if (r.tempMin !== ru.tempMin || r.tempMax !== ru.tempMax) studioMarkDirtyPath(f, 'axes.temp');
      if (r.moistMin !== ru.moistMin || r.moistMax !== ru.moistMax) studioMarkDirtyPath(f, 'axes.moist');
      if (r.magicMin !== ru.magicMin || r.magicMax !== ru.magicMax) studioMarkDirtyPath(f, 'axes.magic');
      if (r.celsiusEnabled !== ru.celsiusEnabled || (r.celsiusEnabled && (r.celsiusMin !== ru.celsiusMin || r.celsiusMax !== ru.celsiusMax))) studioMarkDirtyPath(f, 'axes.celsius');
      if (changed(r.microTags || [], ru.microTags || [])) studioMarkDirtyPath(f, 'geo.requiredMicroTags');
      if (changed(r.celGates || [], ru.celGates || [])) studioMarkDirtyPath(f, 'celestial.allOfGates');
      if (Boolean(r.forbidEternalNight) !== ru.forbidEternalNight) studioMarkDirtyPath(f, 'celestial.forbidEternalNight');
      if (Boolean(r.forbidWhiteNight) !== ru.forbidWhiteNight) studioMarkDirtyPath(f, 'celestial.forbidWhiteNight');
      if (Boolean(r.requireJustCleared) !== ru.requireJustCleared) studioMarkDirtyPath(f, 'sky.requireJustCleared');
      if (changed(subIds, snap.subRegionIds)) {
        studioMarkDirtyPath(f, 'geo.subRegionIds');
        if (f._sourceFormat === 'plain') studioMarkDirtyPath(f, 'fields.适用子区');
      }
      if (Boolean(f.allRegions) !== snap.allRegions || changed(f.regionIds || [], snap.regionIds)) {
        if (sources['geo.regionIds'] || sources['geo.allowedRegions'] || wantsStruct || subIds.length > 0) studioMarkDirtyPath(f, 'geo.regionIds');
        if (f._sourceFormat === 'plain') studioMarkDirtyPath(f, 'fields.常见地带');
      }
      if (String(f.monthsText || '') !== snap.monthsText) {
        if (sources['time.months'] || wantsStruct) studioMarkDirtyPath(f, 'time.months');
        if (f._sourceFormat === 'plain') studioMarkDirtyPath(f, 'fields.时令倾向');
      }
      if (String(f.periodId || 'all') !== snap.periodId) {
        if (sources['time.periods'] || sources['time.allowedPeriods'] || wantsStruct) studioMarkDirtyPath(f, 'time.periods');
        if (f._sourceFormat === 'plain') studioMarkDirtyPath(f, 'fields.触发时段');
      }
      if (String(f.weatherPremise || '任意') !== snap.weatherPremise) {
        if (sources['sky.weatherCondition'] || sources['sky.allowedBaseKinds'] || wantsStruct) {
          studioMarkDirtyPath(f, 'sky.weatherCondition');
          if (sources['sky.allowedBaseKinds']) studioMarkDirtyPath(f, 'sky.allowedBaseKinds');
        }
        if (f._sourceFormat === 'plain') studioMarkDirtyPath(f, 'fields.天色前提');
      }
      if (String(f.tier || '') !== snap.tier) {
        if (sources.tier || wantsStruct) studioMarkDirtyPath(f, 'tier');
        if (f._sourceFormat === 'plain') studioMarkDirtyPath(f, 'fields.天象层级');
      }
      if (String(f.icon || 'auto') !== snap.icon) {
        if (sources.icon || wantsStruct) studioMarkDirtyPath(f, 'icon');
        if (f._sourceFormat === 'plain') studioMarkDirtyPath(f, 'fields.气象图标');
      }
      const fieldDirty = [['name', '名称'], ['summary', '预报简介'], ['source', '源头'], ['imageUrl', '图鉴配图'], ['quote', '旅人手记'], ['scene', '景象'], ['hook', '旅途钩子']];
      for (const [key, label] of fieldDirty) if (String(f[key] || '') !== snap[key]) studioMarkDirtyPath(f, `fields.${label}`);
      const merged = xsmRuleDtoMerge(f._baselineExplicitRule || {});
      const dirtyRules = (f.dirtyPaths || []).filter(p => !p.startsWith('fields.'));
      const cond = weatherAuthoringPremiseToCond[f.weatherPremise] || 'any';
      const candidatePatch = {
        tier: f.tier, icon: f.icon && f.icon !== 'auto' ? f.icon : undefined,
        axes: {
          temp: (r.tempMin > 0 || r.tempMax < 100 || sources['axes.temp']) ? [r.tempMin, r.tempMax] : undefined,
          moist: (r.moistMin > 0 || r.moistMax < 100 || sources['axes.moist']) ? [r.moistMin, r.moistMax] : undefined,
          magic: (r.magicMin > 0 || r.magicMax < 100 || sources['axes.magic']) ? [r.magicMin, r.magicMax] : undefined,
          celsius: r.celsiusEnabled ? [r.celsiusMin, r.celsiusMax] : undefined
        },
        geo: {
          regionIds: (!f.allRegions && Array.isArray(f.regionIds) && f.regionIds.length) ? f.regionIds.slice() : (sources['geo.regionIds'] ? null : undefined),
          subRegionIds: subIds.length > 0 ? subIds : undefined,
          requiredMicroTags: r.microTags.length ? r.microTags.slice() : undefined
        },
        time: { months: weatherAuthoringOpts().api?.authoring?.parseMonths?.(f.monthsText) || null, periods: f.periods },
        sky: { weatherCondition: cond, allowedBaseKinds: ['clear_cold', 'snow_or_cold'].includes(cond) ? null : (cond === 'any' ? null : [cond]), requireJustCleared: r.requireJustCleared ? true : (sources['sky.requireJustCleared'] ? false : undefined) },
        celestial: {
          allOfGates: r.celGates.length ? r.celGates.slice() : undefined,
          forbidEternalNight: r.forbidEternalNight ? true : (sources['celestial.forbidEternalNight'] ? false : undefined),
          forbidWhiteNight: r.forbidWhiteNight ? true : (sources['celestial.forbidWhiteNight'] ? false : undefined)
        }
      };
      for (const p of dirtyRules) xsmRuleDtoSet(merged, p.split('.'), xsmRuleDtoGet(candidatePatch, p.split('.')));
      const displayRule = xsmRuleDtoMerge(merged);
      studioPruneUndefinedRuleLeaves(displayRule);
      if (!displayRule.geo && r.baseGeo && Object.keys(r.baseGeo).length && !dirtyRules.includes('geo.subRegionIds')) displayRule.geo = xsmRuleDtoMerge(r.baseGeo);
      f.rule = Object.keys(displayRule).length ? displayRule : (dirtyRules.length ? merged : null);
      const hasNarrativeDirty = (f.dirtyPaths || []).some(p => p.startsWith('fields.'));
      f.content = studioComposeContentWithSourceRules('weather', f.sourceContent, buildWeatherStudioContent(f), hasNarrativeDirty, getOpts().api);
      return f.rule;
    }
    const rule = {};
    const axes = {};
    if (r.tempMin > 0 || r.tempMax < 100) axes.temp = [r.tempMin, r.tempMax];
    if (r.moistMin > 0 || r.moistMax < 100) axes.moist = [r.moistMin, r.moistMax];
    if (r.magicMin > 0 || r.magicMax < 100) axes.magic = [r.magicMin, r.magicMax];
    if (r.celsiusEnabled) axes.celsius = [r.celsiusMin, r.celsiusMax];
    if (Object.keys(axes).length) rule.axes = axes;
    const geo = {};
    if (!f.allRegions && Array.isArray(f.regionIds) && f.regionIds.length) geo.regionIds = f.regionIds.slice();
    else if (!f.allRegions && r.baseGeo && Array.isArray(r.baseGeo.regionIds) && r.baseGeo.regionIds.length) geo.regionIds = r.baseGeo.regionIds.slice();
    if (subIds.length > 0) geo.subRegionIds = subIds;
    if (r.microTags.length) geo.requiredMicroTags = r.microTags.slice();
    if (Object.keys(geo).length) rule.geo = geo;
    const celestial = {};
    if (r.celGates.length) celestial.allOfGates = r.celGates.slice();
    if (r.forbidEternalNight) celestial.forbidEternalNight = true;
    if (r.forbidWhiteNight) celestial.forbidWhiteNight = true;
    if (Object.keys(celestial).length) rule.celestial = celestial;
    if (r.requireJustCleared) rule.sky = { requireJustCleared: true };
    f.rule = Object.keys(rule).length ? rule : null;
    f.content = buildWeatherStudioContent(f);
    return f.rule;
  }

  function hydrateWeatherRuleUi(f, rule, entry, isHydrating = false) {
    const r = weatherAuthoringEnsureRuleUi(f);
    const src = rule && typeof rule === 'object' ? rule : {};
    const ax = src.axes || {};
    r.tempMin = Array.isArray(ax.temp) ? studioClampNum(ax.temp[0], 0, 100, 0) : 0;
    r.tempMax = Array.isArray(ax.temp) ? studioClampNum(ax.temp[1], 0, 100, 100) : 100;
    r.moistMin = Array.isArray(ax.moist) ? studioClampNum(ax.moist[0], 0, 100, 0) : 0;
    r.moistMax = Array.isArray(ax.moist) ? studioClampNum(ax.moist[1], 0, 100, 100) : 100;
    r.magicMin = Array.isArray(ax.magic) ? studioClampNum(ax.magic[0], 0, 100, 0) : 0;
    r.magicMax = Array.isArray(ax.magic) ? studioClampNum(ax.magic[1], 0, 100, 100) : 100;
    r.celsiusEnabled = Array.isArray(ax.celsius);
    r.celsiusMin = r.celsiusEnabled ? studioClampNum(ax.celsius[0], -60, 60, -10) : -10;
    r.celsiusMax = r.celsiusEnabled ? studioClampNum(ax.celsius[1], -60, 60, 35) : 35;
    const geo = src.geo || {};
    const hasExplicitSub = Object.prototype.hasOwnProperty.call(geo, 'subRegionIds') && Array.isArray(geo.subRegionIds);
    const v2Scope = (entry && entry.v2GeoScope) || null;
    const baseRegIds = Array.isArray(geo.regionIds) && geo.regionIds.length ? geo.regionIds.slice() : (entry && Array.isArray(entry.regionIds) && entry.regionIds.length ? entry.regionIds.slice() : (v2Scope && Array.isArray(v2Scope.regionIds) && v2Scope.regionIds.length ? v2Scope.regionIds.slice() : null));
    let baseSubIds = null;
    if (hasExplicitSub) baseSubIds = geo.subRegionIds.slice();
    else if (entry && Array.isArray(entry.subRegionIds) && entry.subRegionIds.length) baseSubIds = entry.subRegionIds.slice();
    else if (v2Scope && Array.isArray(v2Scope.subRegionIds) && v2Scope.subRegionIds.length) baseSubIds = v2Scope.subRegionIds.slice();
    else if (f._parsedSubRegionText) baseSubIds = parseSubRegionTextToIds(f._parsedSubRegionText, weatherAuthoringOpts());
    f.subRegionIds = Array.isArray(baseSubIds) ? baseSubIds.slice() : [];
    r.baseGeo = (baseRegIds || (baseSubIds && baseSubIds.length)) ? { ...(baseRegIds ? { regionIds: baseRegIds } : {}), ...(baseSubIds && baseSubIds.length ? { subRegionIds: baseSubIds } : {}) } : null;
    const mt = geo.requiredMicroTags || src.microTags || [];
    r.microTags = Array.isArray(mt) ? mt.slice() : [];
    const cel = src.celestial || {};
    r.celGates = Array.isArray(cel.allOfGates) ? cel.allOfGates.slice() : [];
    r.forbidEternalNight = Boolean(cel.forbidEternalNight || src.forbidEternalNight);
    r.forbidWhiteNight = Boolean(cel.forbidWhiteNight);
    r.requireJustCleared = Boolean((src.sky || {}).requireJustCleared);
    if (isHydrating) {
      const initRule = xsmRuleDtoMerge(f._baselineExplicitRule || {});
      if (r.baseGeo && Object.keys(r.baseGeo).length) {
        if (!initRule.geo) initRule.geo = xsmRuleDtoMerge(r.baseGeo);
        else {
          if ((!Array.isArray(initRule.geo.regionIds) || !initRule.geo.regionIds.length) && Array.isArray(r.baseGeo.regionIds)) initRule.geo.regionIds = r.baseGeo.regionIds.slice();
          if (!Array.isArray(initRule.geo.subRegionIds) && Array.isArray(r.baseGeo.subRegionIds)) initRule.geo.subRegionIds = r.baseGeo.subRegionIds.slice();
        }
      }
      f.rule = Object.keys(initRule).length ? initRule : null;
      f.content = typeof f.sourceContent === 'string' ? f.sourceContent : buildWeatherStudioContent(f);
    } else syncWeatherFormRule(f);
  }

  function applyEntryToDraft(entry) {
    const f = ensureDraft();
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    if (!entry) return f;
    const opts = weatherAuthoringOpts();
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) f.targetBook = srcBook;
    f._domain = 'weather';
    const inspected = studioInspectEntry('weather', entry, opts);
    const effEntry = (inspected && inspected.entry) || entry;
    const explicitRule = (inspected && inspected.explicitRule) || {};
    studioResetAuthoringState(f, inspected, entry, opts);
    f.name = studioResolveHydratedName(entry, effEntry, '[DLC][天气]');
    const rawTier = explicitRule.tier || effEntry.tier || entry.tier;
    f.tier = (rawTier && tierMeta && tierMeta[rawTier]) ? rawTier : 'region';
    f.icon = explicitRule.icon || effEntry.iconKey || entry.iconKey || 'auto';
    f.comment = studioReadSourceWorldbookTitle(f.sourceEntry || entry, false)
      || (studioIsStructuredWorldbookTitle(entry.title) ? String(entry.title).trim() : '');
    const regIds = Array.isArray(explicitRule.geo?.regionIds) ? explicitRule.geo.regionIds.slice() : (Array.isArray(effEntry.regionIds) ? effEntry.regionIds.slice() : (Array.isArray(entry.rule?.geo?.regionIds) ? entry.rule.geo.regionIds.slice() : []));
    f.allRegions = !regIds.length || regIds.length >= REGIONS.length;
    f.regionIds = f.allRegions ? [] : regIds;
    const months = Array.isArray(explicitRule.time?.months) && explicitRule.time.months.length ? explicitRule.time.months : (Array.isArray(effEntry.months) && effEntry.months.length ? effEntry.months : (Array.isArray(entry.rule?.time?.months) && entry.rule.time.months.length ? entry.rule.time.months : null));
    f.monthsText = months ? `${months.join('/')}月` : '全年皆可';
    const periods = Array.isArray(explicitRule.time?.periods) && explicitRule.time.periods.length ? explicitRule.time.periods.slice() : (Array.isArray(effEntry.periods) && effEntry.periods.length ? effEntry.periods.slice() : (Array.isArray(entry.rule?.time?.periods) && entry.rule.time.periods.length ? entry.rule.time.periods.slice() : null));
    f.periods = periods && periods.length ? periods.slice() : null;
    if (periods && periods.length === 1 && ['morning', 'noon', 'dusk', 'night'].includes(periods[0])) f.periodId = periods[0];
    else if (periods && periods.length > 1) f.periodId = periods.filter(p => ['morning', 'noon', 'dusk', 'night'].includes(p)).join(',') || 'all';
    else f.periodId = 'all';
    const skyRule = explicitRule.sky || effEntry.rule?.sky || entry.rule?.sky || {};
    const rawCond = skyRule.weatherCondition || effEntry.weatherCondition || entry.weatherCondition || 'any';
    f.weatherPremise = rawCond === 'any' && Array.isArray(skyRule.allowedBaseKinds) && skyRule.allowedBaseKinds.length === 1 ? (weatherAuthoringCondToPremise[skyRule.allowedBaseKinds[0]] || '任意') : (weatherAuthoringCondToPremise[rawCond] || '任意');
    f.summary = effEntry.summary || entry.summary || '';
    f.imageUrl = effEntry.imageUrl || entry.imageUrl || '';
    f.travelerNoteLabel = ''; f.weatherCategoryField = ''; f.hookLabel = ''; f.source = ''; f.quote = ''; f.scene = ''; f.hook = ''; f.subRegionIds = []; f._parsedSubRegionText = '';
    const narrativeSource = inspected && typeof inspected.narrativeContent === 'string' && inspected.narrativeContent ? inspected.narrativeContent : (entry.body || entry.content || '');
    if (narrativeSource || entry.travelerNote != null || entry.travelerNoteLabel != null || effEntry.travelerNote != null) {
      const parsed = studioReadEntryFields(opts?.api, 'weather', narrativeSource, f.name);
      const dossier = parsed.dossier || { fields: {}, travelerNoteLabel: '', travelerNote: '' };
      const fd = Object.assign({}, parsed.fields, dossier.fields || {});
      if (fd['天象分类']) f.weatherCategoryField = String(fd['天象分类']).trim();
      if (fd['预报简介']) f.summary = fd['预报简介'];
      if (fd['源头']) f.source = fd['源头'];
      if (fd['适用子区']) f._parsedSubRegionText = String(fd['适用子区']).trim();
      f.travelerNoteLabel = String(effEntry.travelerNoteLabel || entry.travelerNoteLabel || dossier.travelerNoteLabel || '').trim();
      const rawQuote = effEntry.travelerNote != null && effEntry.travelerNote !== '' ? effEntry.travelerNote : (entry.travelerNote != null && entry.travelerNote !== '' ? entry.travelerNote : (dossier.travelerNote || fd['旅人手记'] || fd['星象纪要'] || fd['灾厄纪要'] || ''));
      f.quote = String(rawQuote).replace(/^["“]|["”]$/g, '');
      if (fd['景象']) f.scene = fd['景象'];
      if (fd['旅途钩子'] != null || fd['叙事钩子'] != null) {
        f.hook = String(fd['旅途钩子'] != null ? fd['旅途钩子'] : fd['叙事钩子']);
        f.hookLabel = fd['旅途钩子'] == null && fd['叙事钩子'] != null ? '叙事钩子' : '旅途钩子';
      }
      if (fd['图鉴配图'] && !f.imageUrl) f.imageUrl = fd['图鉴配图'];
    }
    const mergedRuleForUi = xsmRuleDtoMerge(effEntry.rule || entry.rule || {}, explicitRule);
    hydrateWeatherRuleUi(f, Object.keys(mergedRuleForUi).length ? mergedRuleForUi : null, effEntry, true);
    f._hydratedSnapshot = takeWeatherFormSnapshot(f);
    f.dirtyPaths = [];
    return f;
  }

  return { ensureWeatherRuleUi: weatherAuthoringEnsureRuleUi, takeWeatherFormSnapshot, buildWeatherStudioContent, syncWeatherFormRule, hydrateWeatherRuleUi, applyEntryToDraft };
}

module.exports = {
  createWeatherAuthoringAdapter,
  weatherAuthoringFormatPeriods,
  weatherAuthoringMicrotags,
  weatherAuthoringCelGates,
  weatherAuthoringIconOpts
};
