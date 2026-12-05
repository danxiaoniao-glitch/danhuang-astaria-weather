const { esc } = require('../host/domUtils');
const { formatLoreSections } = require('../units/loreArticleUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  STUDIO_CODEX_THEMES,
  studioClampNum,
  parseStudioYamlFields,
  studioInspectEntry,
  studioResetAuthoringState,
  studioMarkDirtyPath,
  studioPruneUndefinedRuleLeaves,
  studioComposeContentWithSourceRules,
  studioRenderFormatBarHtml,
  studioBindFormatBarEvents,
  studioRenderRawAndDiagnosticsHtml,
  studioMountDiagnosticsDom,
  studioFocusRawLine,
  studioBindRawEditorAndDiagnostics,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents,
  resolveStudioGeoRevision,
  resolveStudioRegionOptions,
  resolveStudioSubRegionOptions,
  normalizeStudioSubRegionIds,
  resolveSubRegionNamesList,
  parseSubRegionTextToIds,
  xsmYamlMerge,
  xsmYamlGet,
  xsmYamlSet,
  xsmYamlEqual
} = require('./studioShared');
const { renderWeatherIcon } = require('../../icons');
const { REGIONS } = require('../../regions');
const { readLoreDossier, parseMonths } = require('../../loreScanner');
const { buildLoreEntryContent, buildTavernWorldbookEntry, savePhenomenonToWorldbook } = require('../../devEditor');

const WEATHER_STUDIO_MICROTAGS = [
  ['forge', '锻造'],
  ['battlefield', '战场'],
  ['coast', '海岸'],
  ['mountain', '高山'],
  ['forest', '森林'],
  ['swamp', '沼泽'],
  ['citySquare', '城邦广场']
];

const WEATHER_STUDIO_CEL_GATES = [
  ['blueMoon.manaTide', '满月涨潮'],
  ['blueMoon.manaEbb', '新月落潮'],
  ['silverMoon.bowAndWingsWindow', '银月弓翼'],
  ['ringVisible', '星环可见'],
  ['skyClockWindow', '星钟归中'],
  ['cometPeak', '天帷大彗最盛'],
  ['cometDaylight', '大彗白昼可见'],
  ['meteorPeak', '流星雨极盛']
];

const WEATHER_STUDIO_ICON_OPTS = [
  ['auto', '自动推演'],
  ['sun', '晴日'],
  ['moon', '晴夜'],
  ['partly', '间晴'],
  ['cloudy', '阴云'],
  ['celestial', '星穹'],
  ['rain', '降雨'],
  ['thunder', '雷暴'],
  ['snow', '冰雪'],
  ['wind', '风系'],
  ['fog', '雾岚'],
  ['sand_heat', '沙暴'],
  ['magic', '魔力'],
  ['grace', '神恩'],
  ['sovereign', '尊位'],
  ['disaster', '灾厄']
];

const WEATHER_PERIOD_LABELS = {
  morning: '清晨',
  noon: '正午',
  dusk: '黄昏',
  night: '夜晚'
};

const WEATHER_COND_TO_PREMISE = {
  any: '任意',
  clear: '晴朗',
  rain_light: '小雨',
  rain: '下雨',
  storm: '暴雨',
  mist: '起雾',
  wind: '大风',
  cloudy: '多云',
  partly: '间晴',
  snow: '降雪',
  snow_or_cold: '降雪',
  clear_cold: '极寒晴夜'
};

const WEATHER_PREMISE_TO_COND = {
  '任意': 'any',
  '晴朗': 'clear',
  '小雨': 'rain_light',
  '下雨': 'rain',
  '暴雨': 'storm',
  '起雾': 'mist',
  '大风': 'wind',
  '多云': 'cloudy',
  '间晴': 'partly',
  '降雪': 'snow_or_cold',
  '极寒晴夜': 'clear_cold'
};

function weatherFormatPeriodsPhrase(periodId, periodsArr) {
  const list = Array.isArray(periodsArr) && periodsArr.length
    ? periodsArr
    : (periodId && periodId !== 'all' ? String(periodId).split(',').map(s => s.trim()).filter(Boolean) : []);
  if (!list.length || list.length >= 4) return '昼夜皆可';
  if (list.length === 1) {
    const p = list[0];
    if (p === 'morning') return '清晨';
    if (p === 'noon') return '正午白昼';
    if (p === 'dusk') return '黄昏日落';
    if (p === 'night') return '夜晚深夜';
  }
  return list.map(p => WEATHER_PERIOD_LABELS[p] || p).join('、');
}

function weatherParsePeriodIdToArray(periodId) {
  const s = String(periodId || 'all').trim();
  if (!s || s === 'all') return null;
  const parts = s.split(',').map(x => x.trim()).filter(x => ['morning', 'noon', 'dusk', 'night'].includes(x));
  return parts.length ? parts : null;
}

function createWeatherStudioPlugin(deps) {
  const {
    getUI,
    getHost,
    getOpts,
    getCtx,
    getAuthoringMeta,
    isDevEditionAvailable,
    syncSavedEntryToCodex,
    triggerRender
  } = deps;

  function ensureWeatherRuleUi(f) {
    if (!f._ruleUi) {
      f._ruleUi = {
        tempMin: 0,
        tempMax: 100,
        celsiusEnabled: false,
        celsiusMin: -10,
        celsiusMax: 35,
        moistMin: 0,
        moistMax: 100,
        magicMin: 0,
        magicMax: 100,
        microTags: [],
        celGates: [],
        forbidEternalNight: false,
        forbidWhiteNight: false,
        requireJustCleared: false,
        baseGeo: null
      };
    }
    return f._ruleUi;
  }

  function takeWeatherFormSnapshot(f) {
    const r = ensureWeatherRuleUi(f);
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    return {
      name: String(f.name || ''),
      tier: String(f.tier || 'region'),
      icon: String(f.icon || 'auto'),
      allRegions: Boolean(f.allRegions),
      regionIds: Array.isArray(f.regionIds) ? f.regionIds.slice() : [],
      subRegionIds: normalizeStudioSubRegionIds(f.subRegionIds || [], opts),
      monthsText: String(f.monthsText || '全年皆可'),
      periodId: String(f.periodId || 'all'),
      weatherPremise: String(f.weatherPremise || '任意'),
      summary: String(f.summary || ''),
      source: String(f.source || ''),
      imageUrl: String(f.imageUrl || ''),
      quote: String(f.quote || ''),
      scene: String(f.scene || ''),
      hook: String(f.hook || ''),
      weatherCategoryField: String(f.weatherCategoryField || ''),
      travelerNoteLabel: String(f.travelerNoteLabel || ''),
      hookLabel: String(f.hookLabel || ''),
      ruleUi: {
        tempMin: Number(r.tempMin) || 0,
        tempMax: Number(r.tempMax ?? 100),
        moistMin: Number(r.moistMin) || 0,
        moistMax: Number(r.moistMax ?? 100),
        magicMin: Number(r.magicMin) || 0,
        magicMax: Number(r.magicMax ?? 100),
        celsiusEnabled: Boolean(r.celsiusEnabled),
        celsiusMin: Number(r.celsiusMin ?? -10),
        celsiusMax: Number(r.celsiusMax ?? 35),
        microTags: Array.isArray(r.microTags) ? r.microTags.slice() : [],
        celGates: Array.isArray(r.celGates) ? r.celGates.slice() : [],
        forbidEternalNight: Boolean(r.forbidEternalNight),
        forbidWhiteNight: Boolean(r.forbidWhiteNight),
        requireJustCleared: Boolean(r.requireJustCleared)
      }
    };
  }

  function buildWeatherStudioContent(form) {
    const f = form || {};
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    const cleanName = String(f.name || '').trim() || '未命名天象';
    const meta = (tierMeta && (tierMeta[f.tier] || tierMeta.region)) || {
      prefix: '自然天象', label: '大区奇观', cat: '天气', tierName: '大区', quote: '旅人手记', area: '常见地带', season: '时令倾向'
    };
    const periodLabel = weatherFormatPeriodsPhrase(f.periodId, f.periods);
    const condParts = [
      String(f.monthsText || '全年皆可').trim(),
      periodLabel !== '昼夜皆可' ? periodLabel : '',
      f.weatherPremise && f.weatherPremise !== '任意' ? `${f.weatherPremise}条件下显现` : ''
    ].filter(Boolean);
    const regionPhrase = (f.allRegions || !Array.isArray(f.regionIds) || f.regionIds.length === 0)
      ? '全大陆广域皆可见'
      : (f.regionIds.map(id => REGIONS.find(r => r.id === id)).filter(Boolean).map(r => r.shortName).join('、') || '全大陆广域皆可见');

    const lines = [];
    lines.push(`${meta.prefix}-${cleanName}:`);
    if (String(f.weatherCategoryField || '').trim()) {
      lines.push(`  天象分类: ${String(f.weatherCategoryField).trim()}`);
    }
    if (String(f.quote || '').trim()) {
      const q = String(f.quote).trim().replace(/^["“]|["”]$/g, '');
      const noteKey = String(f.travelerNoteLabel || meta.quote || '旅人手记').trim() || '旅人手记';
      lines.push(`  ${noteKey}: "${q}"`);
    }
    lines.push(`  天象层级: ${meta.tierName}`);
    if (f.icon && f.icon !== 'auto') lines.push(`  气象图标: ${f.icon}`);
    const cleanImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    if (/^https?:\/\/[^\s"'<>]+$/i.test(cleanImg)) lines.push(`  图鉴配图: ${cleanImg}`);
    if (String(f.summary || '').trim()) lines.push(`  预报简介: ${String(f.summary).trim()}`);
    if (String(f.source || '').trim()) lines.push(`  源头: ${String(f.source).trim()}`);
    lines.push(`  ${meta.area}: ${regionPhrase}`);
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const subNames = resolveSubRegionNamesList(f.subRegionIds || [], opts);
    if (subNames.length > 0) {
      lines.push(`  适用子区: ${subNames.join('、')}`);
    }
    lines.push(`  ${meta.season}: ${condParts.join('，') || '全年皆可'}`);
    if (String(f.scene || '').trim()) lines.push(`  景象: ${String(f.scene).trim()}`);
    if (String(f.hook || '').trim()) {
      const hookKey = String(f.hookLabel || '旅途钩子').trim() || '旅途钩子';
      lines.push(`  ${hookKey}: ${String(f.hook).trim()}`);
    }
    return lines.join('\n');
  }

  function syncWeatherFormRule(f) {
    const r = ensureWeatherRuleUi(f);
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    const meta = (tierMeta && (tierMeta[f.tier] || tierMeta.region)) || { cat: '天气' };
    if (f.name && (!f.comment || !f.sourceEntry)) {
      f.comment = `[DLC][${meta.cat || '天气'}][${String(f.name).trim()}]`;
    }
    f.periods = weatherParsePeriodIdToArray(f.periodId);

    if (typeof f._rawOverrideContent === 'string') {
      f.content = f._rawOverrideContent;
      f.sourceContent = f._rawOverrideContent;
      const reInspected = studioInspectEntry('weather', { name: f.name, comment: f.comment, content: f._rawOverrideContent }, opts);
      f.rule = reInspected && Object.keys(reInspected.explicitRule || {}).length ? xsmYamlMerge(reInspected.explicitRule) : null;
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
      const isStructSource = f._sourceFormat === 'yaml' || f._sourceFormat === 'ejs' || f._sourceFormat === 'mixed';
      const wantsStruct = isStructSource || (f.ruleFormat && f.ruleFormat !== 'preserve');

      if (r.tempMin !== ru.tempMin || r.tempMax !== ru.tempMax) studioMarkDirtyPath(f, 'axes.temp');
      if (r.moistMin !== ru.moistMin || r.moistMax !== ru.moistMax) studioMarkDirtyPath(f, 'axes.moist');
      if (r.magicMin !== ru.magicMin || r.magicMax !== ru.magicMax) studioMarkDirtyPath(f, 'axes.magic');
      if (r.celsiusEnabled !== ru.celsiusEnabled || (r.celsiusEnabled && (r.celsiusMin !== ru.celsiusMin || r.celsiusMax !== ru.celsiusMax))) {
        studioMarkDirtyPath(f, 'axes.celsius');
      }
      if (!xsmYamlEqual(r.microTags || [], ru.microTags || [])) studioMarkDirtyPath(f, 'geo.requiredMicroTags');
      if (!xsmYamlEqual(r.celGates || [], ru.celGates || [])) studioMarkDirtyPath(f, 'celestial.allOfGates');
      if (Boolean(r.forbidEternalNight) !== ru.forbidEternalNight) studioMarkDirtyPath(f, 'celestial.forbidEternalNight');
      if (Boolean(r.forbidWhiteNight) !== ru.forbidWhiteNight) studioMarkDirtyPath(f, 'celestial.forbidWhiteNight');
      if (Boolean(r.requireJustCleared) !== ru.requireJustCleared) studioMarkDirtyPath(f, 'sky.requireJustCleared');

      if (!xsmYamlEqual(subIds, snap.subRegionIds)) {
        studioMarkDirtyPath(f, 'geo.subRegionIds');
        if (f._sourceFormat === 'plain') studioMarkDirtyPath(f, 'fields.适用子区');
      }
      if (Boolean(f.allRegions) !== snap.allRegions || !xsmYamlEqual(f.regionIds || [], snap.regionIds)) {
        if (sources['geo.regionIds'] || sources['geo.allowedRegions'] || wantsStruct || subIds.length > 0) {
          studioMarkDirtyPath(f, 'geo.regionIds');
        }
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

      if (String(f.name || '') !== snap.name) studioMarkDirtyPath(f, 'fields.名称');
      if (String(f.summary || '') !== snap.summary) studioMarkDirtyPath(f, 'fields.预报简介');
      if (String(f.source || '') !== snap.source) studioMarkDirtyPath(f, 'fields.源头');
      if (String(f.imageUrl || '') !== snap.imageUrl) studioMarkDirtyPath(f, 'fields.图鉴配图');
      if (String(f.quote || '') !== snap.quote) studioMarkDirtyPath(f, 'fields.旅人手记');
      if (String(f.scene || '') !== snap.scene) studioMarkDirtyPath(f, 'fields.景象');
      if (String(f.hook || '') !== snap.hook) studioMarkDirtyPath(f, 'fields.旅途钩子');

      const merged = xsmYamlMerge(f._baselineExplicitRule || {});
      const dirtyRules = (f.dirtyPaths || []).filter(p => !p.startsWith('fields.'));
      const candidatePatch = {
        tier: f.tier,
        icon: f.icon && f.icon !== 'auto' ? f.icon : undefined,
        axes: {
          temp: (r.tempMin > 0 || r.tempMax < 100 || sources['axes.temp']) ? [r.tempMin, r.tempMax] : undefined,
          moist: (r.moistMin > 0 || r.moistMax < 100 || sources['axes.moist']) ? [r.moistMin, r.moistMax] : undefined,
          magic: (r.magicMin > 0 || r.magicMax < 100 || sources['axes.magic']) ? [r.magicMin, r.magicMax] : undefined,
          celsius: r.celsiusEnabled ? [r.celsiusMin, r.celsiusMax] : undefined
        },
        geo: {
          regionIds: (!f.allRegions && Array.isArray(f.regionIds) && f.regionIds.length)
            ? f.regionIds.slice()
            : (sources['geo.regionIds'] ? null : undefined),
          subRegionIds: subIds.length > 0 ? subIds : undefined,
          requiredMicroTags: (Array.isArray(r.microTags) && r.microTags.length) ? r.microTags.slice() : undefined
        },
        time: {
          months: parseMonths(f.monthsText),
          periods: f.periods
        },
        sky: {
          weatherCondition: WEATHER_PREMISE_TO_COND[f.weatherPremise] || 'any',
          allowedBaseKinds: (() => {
            const cond = WEATHER_PREMISE_TO_COND[f.weatherPremise] || 'any';
            if (cond === 'clear_cold' || cond === 'snow_or_cold') return null;
            if (cond === 'any') return null;
            return [cond];
          })(),
          requireJustCleared: r.requireJustCleared ? true : (sources['sky.requireJustCleared'] ? false : undefined)
        },
        celestial: {
          allOfGates: (Array.isArray(r.celGates) && r.celGates.length) ? r.celGates.slice() : undefined,
          forbidEternalNight: r.forbidEternalNight ? true : (sources['celestial.forbidEternalNight'] ? false : undefined),
          forbidWhiteNight: r.forbidWhiteNight ? true : (sources['celestial.forbidWhiteNight'] ? false : undefined)
        }
      };

      for (const p of dirtyRules) {
        const keys = p.split('.');
        const val = xsmYamlGet(candidatePatch, keys);
        xsmYamlSet(merged, keys, val);
      }

      const displayRule = xsmYamlMerge(merged);
      studioPruneUndefinedRuleLeaves(displayRule);
      if (!displayRule.geo && r.baseGeo && Object.keys(r.baseGeo).length && !dirtyRules.includes('geo.subRegionIds')) {
        displayRule.geo = xsmYamlMerge(r.baseGeo);
      }
      f.rule = Object.keys(displayRule).length ? displayRule : (dirtyRules.length ? merged : null);

      const hasNarrativeDirty = (f.dirtyPaths || []).some(p => p.startsWith('fields.'));
      f.content = studioComposeContentWithSourceRules('weather', f.sourceContent, buildWeatherStudioContent(f), hasNarrativeDirty);
      return f.rule;
    }

    // Fresh draft (no sourceContent loaded)
    const rule = {};
    const axes = {};
    if (r.tempMin > 0 || r.tempMax < 100) axes.temp = [r.tempMin, r.tempMax];
    if (r.moistMin > 0 || r.moistMax < 100) axes.moist = [r.moistMin, r.moistMax];
    if (r.magicMin > 0 || r.magicMax < 100) axes.magic = [r.magicMin, r.magicMax];
    if (r.celsiusEnabled) axes.celsius = [r.celsiusMin, r.celsiusMax];
    if (Object.keys(axes).length) rule.axes = axes;

    const geo = {};
    if (!f.allRegions && Array.isArray(f.regionIds) && f.regionIds.length) {
      geo.regionIds = f.regionIds.slice();
    } else if (!f.allRegions && r.baseGeo && Array.isArray(r.baseGeo.regionIds) && r.baseGeo.regionIds.length) {
      geo.regionIds = r.baseGeo.regionIds.slice();
    }
    if (subIds.length > 0) {
      geo.subRegionIds = subIds;
    }
    if (Array.isArray(r.microTags) && r.microTags.length) {
      geo.requiredMicroTags = r.microTags.slice();
    }
    if (Object.keys(geo).length) {
      rule.geo = geo;
    }

    const celestial = {};
    if (Array.isArray(r.celGates) && r.celGates.length) celestial.allOfGates = r.celGates.slice();
    if (r.forbidEternalNight) celestial.forbidEternalNight = true;
    if (r.forbidWhiteNight) celestial.forbidWhiteNight = true;
    if (Object.keys(celestial).length) rule.celestial = celestial;

    if (r.requireJustCleared) {
      rule.sky = { requireJustCleared: true };
    }

    f.rule = Object.keys(rule).length ? rule : null;
    f.content = buildWeatherStudioContent(f);
    return f.rule;
  }

  function hydrateWeatherRuleUi(f, rule, entry, isHydrating = false) {
    const r = ensureWeatherRuleUi(f);
    const src = rule && typeof rule === 'object' ? rule : {};
    const ax = src.axes || {};
    r.tempMin = Array.isArray(ax.temp) ? studioClampNum(ax.temp[0], 0, 100, 0) : 0;
    r.tempMax = Array.isArray(ax.temp) ? studioClampNum(ax.temp[1], 0, 100, 100) : 100;
    r.moistMin = Array.isArray(ax.moist) ? studioClampNum(ax.moist[0], 0, 100, 0) : 0;
    r.moistMax = Array.isArray(ax.moist) ? studioClampNum(ax.moist[1], 0, 100, 100) : 100;
    r.magicMin = Array.isArray(ax.magic) ? studioClampNum(ax.magic[0], 0, 100, 0) : 0;
    r.magicMax = Array.isArray(ax.magic) ? studioClampNum(ax.magic[1], 0, 100, 100) : 100;
    if (Array.isArray(ax.celsius)) {
      r.celsiusEnabled = true;
      r.celsiusMin = studioClampNum(ax.celsius[0], -60, 60, -10);
      r.celsiusMax = studioClampNum(ax.celsius[1], -60, 60, 35);
    } else {
      r.celsiusEnabled = false;
      r.celsiusMin = -10;
      r.celsiusMax = 35;
    }
    const geo = src.geo || {};
    const hasExplicitSub = Object.prototype.hasOwnProperty.call(geo, 'subRegionIds') && Array.isArray(geo.subRegionIds);
    const v2Scope = (entry && entry.v2GeoScope) || null;
    const baseRegIds = Array.isArray(geo.regionIds) && geo.regionIds.length
      ? geo.regionIds.slice()
      : (entry && Array.isArray(entry.regionIds) && entry.regionIds.length
        ? entry.regionIds.slice()
        : (v2Scope && Array.isArray(v2Scope.regionIds) && v2Scope.regionIds.length ? v2Scope.regionIds.slice() : null));
    let baseSubIds = null;
    if (hasExplicitSub) {
      baseSubIds = geo.subRegionIds.slice();
    } else if (entry && Array.isArray(entry.subRegionIds) && entry.subRegionIds.length) {
      baseSubIds = entry.subRegionIds.slice();
    } else if (v2Scope && Array.isArray(v2Scope.subRegionIds) && v2Scope.subRegionIds.length) {
      baseSubIds = v2Scope.subRegionIds.slice();
    } else if (f._parsedSubRegionText) {
      baseSubIds = parseSubRegionTextToIds(f._parsedSubRegionText, typeof getOpts === 'function' ? getOpts() : null);
    }
    f.subRegionIds = Array.isArray(baseSubIds) ? baseSubIds.slice() : [];
    r.baseGeo = (baseRegIds || (baseSubIds && baseSubIds.length))
      ? {
        ...(baseRegIds ? { regionIds: baseRegIds } : {}),
        ...(baseSubIds && baseSubIds.length ? { subRegionIds: baseSubIds } : {})
      }
      : null;
    const mt = geo.requiredMicroTags || src.microTags || [];
    r.microTags = Array.isArray(mt) ? mt.slice() : [];
    const cel = src.celestial || {};
    r.celGates = Array.isArray(cel.allOfGates) ? cel.allOfGates.slice() : [];
    r.forbidEternalNight = Boolean(cel.forbidEternalNight || src.forbidEternalNight);
    r.forbidWhiteNight = Boolean(cel.forbidWhiteNight);
    const sky = src.sky || {};
    r.requireJustCleared = Boolean(sky.requireJustCleared);

    if (isHydrating) {
      const initRule = xsmYamlMerge(f._baselineExplicitRule || {});
      if (r.baseGeo && Object.keys(r.baseGeo).length) {
        if (!initRule.geo) initRule.geo = xsmYamlMerge(r.baseGeo);
        else {
          if ((!Array.isArray(initRule.geo.regionIds) || !initRule.geo.regionIds.length) && Array.isArray(r.baseGeo.regionIds)) {
            initRule.geo.regionIds = r.baseGeo.regionIds.slice();
          }
          if (!Array.isArray(initRule.geo.subRegionIds) && Array.isArray(r.baseGeo.subRegionIds)) {
            initRule.geo.subRegionIds = r.baseGeo.subRegionIds.slice();
          }
        }
      }
      f.rule = Object.keys(initRule).length ? initRule : null;
      if (typeof f.sourceContent === 'string') {
        f.content = f.sourceContent;
      } else {
        f.content = buildWeatherStudioContent(f);
      }
    } else {
      syncWeatherFormRule(f);
    }
  }

  function ensureDraft() {
    const UI = getUI();
    if (!UI.devForm) UI.devForm = getAuthoringMeta().createDefaultDevForm();
    if (!Array.isArray(UI.devForm.subRegionIds)) UI.devForm.subRegionIds = [];
    if (!UI.devForm.ruleFormat) UI.devForm.ruleFormat = 'preserve';
    if (!Array.isArray(UI.devForm.dirtyPaths)) UI.devForm.dirtyPaths = [];
    ensureWeatherRuleUi(UI.devForm);
    return UI.devForm;
  }

  function applyEntryToDraft(entry) {
    const f = ensureDraft();
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    if (!entry) return f;
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) f.targetBook = srcBook;

    f._domain = 'weather';
    const inspected = studioInspectEntry('weather', entry, opts);
    const effEntry = (inspected && inspected.entry) || entry;
    const explicitRule = (inspected && inspected.explicitRule) || {};
    studioResetAuthoringState(f, inspected, entry, opts);

    // Reset all entry-specific fields first so switching entries never retains stale values
    f.name = entry.name || effEntry.name || '';
    const rawTier = explicitRule.tier || effEntry.tier || entry.tier;
    f.tier = (rawTier && tierMeta && tierMeta[rawTier]) ? rawTier : 'region';
    f.icon = explicitRule.icon || effEntry.iconKey || entry.iconKey || 'auto';
    f.comment = (f.sourceEntry && f.sourceEntry.comment) || entry.comment || '';

    const regIds = Array.isArray(explicitRule.geo?.regionIds)
      ? explicitRule.geo.regionIds.slice()
      : (Array.isArray(effEntry.regionIds)
        ? effEntry.regionIds.slice()
        : (Array.isArray(entry.rule?.geo?.regionIds) ? entry.rule.geo.regionIds.slice() : []));
    if (!regIds.length || regIds.length >= REGIONS.length) {
      f.allRegions = true;
      f.regionIds = [];
    } else {
      f.allRegions = false;
      f.regionIds = regIds;
    }

    const months = Array.isArray(explicitRule.time?.months) && explicitRule.time.months.length
      ? explicitRule.time.months
      : (Array.isArray(effEntry.months) && effEntry.months.length
        ? effEntry.months
        : (Array.isArray(entry.rule?.time?.months) && entry.rule.time.months.length ? entry.rule.time.months : null));
    f.monthsText = months ? `${months.join('/')}月` : '全年皆可';

    const periods = Array.isArray(explicitRule.time?.periods) && explicitRule.time.periods.length
      ? explicitRule.time.periods.slice()
      : (Array.isArray(effEntry.periods) && effEntry.periods.length
        ? effEntry.periods.slice()
        : (Array.isArray(entry.rule?.time?.periods) && entry.rule.time.periods.length ? entry.rule.time.periods.slice() : null));
    f.periods = periods && periods.length ? periods.slice() : null;
    if (periods && periods.length === 1 && ['morning', 'noon', 'dusk', 'night'].includes(periods[0])) {
      f.periodId = periods[0];
    } else if (periods && periods.length > 1) {
      f.periodId = periods.filter(p => ['morning', 'noon', 'dusk', 'night'].includes(p)).join(',') || 'all';
    } else {
      f.periodId = 'all';
    }

    const skyRule = explicitRule.sky || effEntry.rule?.sky || entry.rule?.sky || {};
    const rawCond = skyRule.weatherCondition || effEntry.weatherCondition || entry.weatherCondition || 'any';
    if (rawCond === 'any' && Array.isArray(skyRule.allowedBaseKinds) && skyRule.allowedBaseKinds.length === 1) {
      f.weatherPremise = WEATHER_COND_TO_PREMISE[skyRule.allowedBaseKinds[0]] || '任意';
    } else {
      f.weatherPremise = WEATHER_COND_TO_PREMISE[rawCond] || '任意';
    }

    f.summary = effEntry.summary || entry.summary || '';
    f.imageUrl = effEntry.imageUrl || entry.imageUrl || '';
    f.travelerNoteLabel = '';
    f.weatherCategoryField = '';
    f.hookLabel = '';
    f.source = '';
    f.quote = '';
    f.scene = '';
    f.hook = '';
    f.subRegionIds = [];
    f._parsedSubRegionText = '';

    const narrativeSource = (inspected && typeof inspected.narrativeContent === 'string' && inspected.narrativeContent)
      ? inspected.narrativeContent
      : (entry.body || entry.content || '');
    if (narrativeSource || entry.travelerNote != null || entry.travelerNoteLabel != null || effEntry.travelerNote != null) {
      const dossier = narrativeSource
        ? readLoreDossier(narrativeSource, 'weather', f.name)
        : { fields: {}, travelerNoteLabel: '', travelerNote: '' };
      const parsed = parseStudioYamlFields(narrativeSource, 'weather');
      const fd = Object.assign({}, parsed.fields, dossier.fields || {});
      if (fd['天象分类']) f.weatherCategoryField = String(fd['天象分类']).trim();
      if (fd['预报简介']) f.summary = fd['预报简介'];
      if (fd['源头']) f.source = fd['源头'];
      if (fd['适用子区']) f._parsedSubRegionText = String(fd['适用子区']).trim();
      const noteLabel = String(effEntry.travelerNoteLabel || entry.travelerNoteLabel || dossier.travelerNoteLabel || '').trim();
      const rawQuote = (effEntry.travelerNote != null && effEntry.travelerNote !== '')
        ? effEntry.travelerNote
        : ((entry.travelerNote != null && entry.travelerNote !== '')
          ? entry.travelerNote
          : (dossier.travelerNote || fd['旅人手记'] || fd['星象纪要'] || fd['灾厄纪要'] || ''));
      f.travelerNoteLabel = noteLabel;
      f.quote = String(rawQuote).replace(/^["“]|["”]$/g, '');
      if (fd['景象']) f.scene = fd['景象'];
      if (fd['旅途钩子'] != null || fd['叙事钩子'] != null) {
        f.hook = String(fd['旅途钩子'] != null ? fd['旅途钩子'] : fd['叙事钩子']);
        f.hookLabel = (fd['旅途钩子'] == null && fd['叙事钩子'] != null) ? '叙事钩子' : '旅途钩子';
      }
      if (fd['图鉴配图'] && !f.imageUrl) f.imageUrl = fd['图鉴配图'];
    }

    const mergedRuleForUi = xsmYamlMerge(effEntry.rule || entry.rule || {}, explicitRule);
    hydrateWeatherRuleUi(f, Object.keys(mergedRuleForUi).length ? mergedRuleForUi : null, effEntry, true);
    f._hydratedSnapshot = takeWeatherFormSnapshot(f);
    f.dirtyPaths = [];
    return f;
  }

  function buildWeatherSchema(tierMeta, f) {
    const tierOpts = Object.entries(tierMeta || {}).map(([k, v]) => [k, v.label]);
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const periodOpts = [
      ['all', '昼夜皆可'],
      ['morning', '清晨'],
      ['noon', '正午'],
      ['dusk', '黄昏'],
      ['night', '夜晚'],
      ['morning,dusk', '晨暮（清晨+黄昏）'],
      ['noon,dusk', '午暮（正午+黄昏）'],
      ['morning,noon,dusk', '白昼（晨+午+暮）']
    ];
    if (f && f.periodId && !periodOpts.some(o => o[0] === f.periodId)) {
      periodOpts.push([f.periodId, weatherFormatPeriodsPhrase(f.periodId, f.periods)]);
    }
    return [
      {
        type: 'grid',
        columns: '1.2fr 0.9fr 0.9fr',
        fields: [
          { key: 'name', type: 'text', label: '天象名称', placeholder: '如：霜星坠野', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="name" data-aw-dev-field="name"' },
          { key: 'tier', type: 'select', label: '天象层级', options: tierOpts, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-sel="tier" data-aw-dev-field="tier"' },
          { key: 'icon', type: 'select', label: '气象图标', options: WEATHER_STUDIO_ICON_OPTS, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-sel="icon"' }
        ]
      },
      {
        type: 'region-select',
        key: 'regionIds',
        allKey: 'allRegions',
        allLabel: '全大陆',
        allAttrs: 'data-aw-dev="all-regions"',
        chipAttr: 'data-aw-dev-reg',
        extraChipAttr: 'data-aw-dev-region',
        label: '显现大区（点选即同步，不影响自由手写）',
        options: resolveStudioRegionOptions(opts)
      },
      {
        key: 'subRegionIds',
        type: 'multiselect',
        enhancedGroupSearch: true,
        label: '精细子区限定（留空默认所选大区全境）',
        options: resolveStudioSubRegionOptions(opts),
        rowClass: 'aw-dev-row',
        chipAttr: 'data-aw-dev-subreg'
      },
      {
        type: 'grid',
        columns: '1fr 0.9fr 0.9fr',
        fields: [
          { key: 'monthsText', type: 'text', label: '时令/月份', placeholder: '全年皆可 / 4至6月', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="monthsText"' },
          {
            key: 'periodId',
            type: 'select',
            label: '触发时段',
            options: periodOpts,
            rowClass: 'aw-dev-row',
            controlClass: 'aw-dev-sel',
            extraAttrs: 'data-aw-dev-sel="periodId"'
          },
          {
            key: 'weatherPremise',
            type: 'select',
            label: '天色前提',
            options: [
              ['任意', '不限天色'],
              ['晴朗', '晴朗天空'],
              ['小雨', '小雨/微雨'],
              ['下雨', '降雨期间'],
              ['暴雨', '雷暴/暴雨'],
              ['降雪', '寒潮/降雪'],
              ['极寒晴夜', '极寒晴夜'],
              ['起雾', '薄雾/阴湿'],
              ['大风', '大风/扬沙'],
              ['多云', '多云/阴天'],
              ['间晴', '间晴']
            ],
            rowClass: 'aw-dev-row',
            controlClass: 'aw-dev-sel',
            extraAttrs: 'data-aw-dev-sel="weatherPremise"'
          }
        ]
      },
      {
        type: 'details-group',
        open: true,
        summary: '显式规则配置（按所选格式同步写入自然 YAML 或 <%# astaria-rules:v1 %>）',
        fields: [
          { type: 'slider-range', key: 'w_temp', label: '寒暑轴', minKey: '_ruleUi.tempMin', maxKey: '_ruleUi.tempMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="temp"', maxAttrs: 'data-aw-dev-rule-max="temp"' },
          { type: 'slider-range', key: 'w_moist', label: '水汽轴', minKey: '_ruleUi.moistMin', maxKey: '_ruleUi.moistMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="moist"', maxAttrs: 'data-aw-dev-rule-max="moist"' },
          { type: 'slider-range', key: 'w_magic', label: '魔力轴', minKey: '_ruleUi.magicMin', maxKey: '_ruleUi.magicMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="magic"', maxAttrs: 'data-aw-dev-rule-max="magic"' },
          { type: 'slider-range', key: 'w_celsius', label: '摄氏度', unit: '°C', flagKey: '_ruleUi.celsiusEnabled', autoEnableFlagOnSlide: true, flagAttrs: 'data-aw-dev-rule-flag="celsiusEnabled"', minKey: '_ruleUi.celsiusMin', maxKey: '_ruleUi.celsiusMax', min: -60, max: 60, minAttrs: 'data-aw-dev-rule-min="celsius"', maxAttrs: 'data-aw-dev-rule-max="celsius"' },
          { key: '_ruleUi.microTags', type: 'multiselect', label: '微地标要求', options: WEATHER_STUDIO_MICROTAGS, rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-microtag' },
          { key: '_ruleUi.celGates', type: 'multiselect', label: '天文窗口与法则开关', options: WEATHER_STUDIO_CEL_GATES, rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-cel-gate' },
          {
            type: 'checkbox-group',
            items: [
              { key: '_ruleUi.forbidEternalNight', label: '永夜封杀', extraAttrs: 'data-aw-dev-rule-flag="forbidEternalNight"' },
              { key: '_ruleUi.forbidWhiteNight', label: '白夜封杀', extraAttrs: 'data-aw-dev-rule-flag="forbidWhiteNight"' },
              { key: '_ruleUi.requireJustCleared', label: '雨后初晴', extraAttrs: 'data-aw-dev-rule-flag="requireJustCleared"' }
            ]
          }
        ]
      },
      {
        type: 'grid',
        columns: '1fr 1fr',
        fields: [
          { key: 'summary', type: 'text', label: '预报简介（地图与概率条悬停展示，可选）', placeholder: '一句话简述', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="summary"' },
          { key: 'source', type: 'text', label: '形成源头（可选）', placeholder: '如：魔力涌流与霜气交融', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="source"' }
        ]
      },
      { key: 'imageUrl', type: 'text', label: '图鉴配图外链（选填，支持 imgBB 等直链，留空则零占位）', placeholder: 'https://i.ibb.co/...', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-inp="imageUrl"' },
      { key: 'quote', type: 'textarea', label: '旅人手记 / 星象纪要（显示为图鉴引言框）', placeholder: '第一人称旅途见闻…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-ta="quote"' },
      { key: 'scene', type: 'textarea', label: '景象（核心视觉描写，推荐必填）', placeholder: '天空与大地呈现出什么异象…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-ta="scene"' },
      { key: 'hook', type: 'textarea', label: '旅途钩子（角色与玩法互动提示）', placeholder: '旅人、学者或冒险者会有何反应…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-ta="hook"' }
    ];
  }

  function renderPreview(previewEl, form) {
    const f = form || ensureDraft();
    if (!previewEl || !isDevEditionAvailable()) return;
    const UI = getUI();
    const opts = getOpts();
    const { DEV_TIER_META: tierMeta, buildAuthoringGuideText: getGuideText } = getAuthoringMeta();
    syncWeatherFormRule(f);
    const preview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry('weather', f) : null;
    const rawContent = preview ? preview.content : buildLoreEntryContent(f);
    const meta = tierMeta[f.tier] || tierMeta.region;
    const entryTitle = (preview && preview.title) || `[DLC][${meta.cat}][${f.name || '未命名天象'}]`;
    const themeCls = `aw-codex-reader--${UI.codexTheme || 'journal'}`;

    let liveHtml = '';
    let liveDiags = [];
    if (opts.api?.authoring?.evaluateDraftLive) {
      try {
        const cleanName = String(f.name || '').trim();
        const cat = opts.api?.domains?.getCatalog?.('weather');
        const effectiveEvalName = (cleanName && cat?.byName?.[cleanName]) ? cleanName : '__aw_draft_eval__';
        const evalForm = Object.assign({}, f, { name: effectiveEvalName });
        if (!f.sourceContent && typeof f._rawOverrideContent !== 'string') {
          evalForm.content = buildWeatherStudioContent(evalForm);
        }
        const evalSig = JSON.stringify([
          effectiveEvalName, f.tier, f.allRegions, f.regionIds, f.subRegionIds, f.monthsText, f.periodId, f.weatherPremise, f.rule,
          f.ruleFormat, f.dirtyPaths, f.sourceContent, f.content,
          UI.snapshot?.seed, UI.snapshot?.location?.raw, UI.snapshot?.time?.totalSlots, cat?.all?.length, resolveStudioGeoRevision(opts)
        ]);
        if (!UI._devWeatherLiveCache || UI._devWeatherLiveCache.sig !== evalSig) {
          UI._devWeatherLiveCache = {
            sig: evalSig,
            res: opts.api.authoring.evaluateDraftLive('weather', evalForm)
          };
        }
        const live = UI._devWeatherLiveCache.res;
        if (live && Array.isArray(live.diagnostics)) liveDiags = live.diagnostics;
        if (live && live.axes) {
          const ax = live.axes;
          const dims = [ax.temp, ax.moist, ax.magic].filter(Boolean);
          const formulaTxt = live.inCandidatePool
            ? `当前触发率 ${live.probPct}% · 三维契合 ${live.syncPct}%（${live.regionName} · 并发 ${live.poolCount} 项）`
            : `当前触发率 0%（${live.regionName} · ${live.baseLabel || '实时天象'} · 契合 ${live.syncPct}%）`;
          const radarHtml = renderNDimViewHtml({
            renderer: 'polygon-radar',
            theme: UI.codexTheme || 'journal',
            panelAttrs: 'data-aw-dev-live-radar="weather"',
            formula: formulaTxt,
            dimensions: dims,
            gates: live.gates || [],
            colorGates: true,
            tips: live.tips || []
          });
          const hmRows = Array.isArray(live.heatmap) ? live.heatmap : [];
          let hmHtml = '';
          if (hmRows.length) {
            const cellsHtml = hmRows.map(row => {
              const regObj = REGIONS.find(r => r.id === row.regionId);
              const regName = (regObj && regObj.shortName) || row.regionId;
              const cols = (row.seasons || [0, 0, 0, 0]).map((pct, sIdx) => {
                const n = Number(pct) || 0;
                const alpha = n > 0 ? Math.min(0.85, 0.16 + n / 55) : 0.04;
                const cls = n >= 20 ? 'aw-hm-cell aw-hm-cell--hi' : (n > 0 ? 'aw-hm-cell aw-hm-cell--mid' : 'aw-hm-cell');
                return `<span class="${cls}" style="--aw-hm-a:${alpha.toFixed(2)}" title="${esc(regName)} ${['春', '夏', '秋', '冬'][sIdx]}: ${n}%">${n > 0 ? `${n}%` : '·'}</span>`;
              }).join('');
              return `<div class="aw-hm-row"><span class="aw-hm-reg">${esc(regName)}</span>${cols}</div>`;
            }).join('');
            hmHtml = `<div class="aw-dev-heatmap" data-aw-dev-heatmap="15x4">
              <div class="aw-sec-label">全大陆 15 大区 × 四季出率热力矩阵</div>
              <div class="aw-hm-head"><span>大区</span><span>春</span><span>夏</span><span>秋</span><span>冬</span></div>
              <div class="aw-hm-grid">${cellsHtml}</div>
            </div>`;
          }
          liveHtml = `${radarHtml}${hmHtml}`;
        }
      } catch (e) {
        liveHtml = `<div class="aw-note-muted">实时雷达推演暂不可用：${esc(e && e.message)}</div>`;
      }
    }

    const previewDiags = (preview && Array.isArray(preview.diagnostics))
      ? preview.diagnostics
      : (liveDiags.length ? liveDiags : (f._sourceDiagnostics || []));
    const canSave = preview && typeof preview.canSave === 'boolean'
      ? preview.canSave
      : !previewDiags.some(d => d && d.severity === 'error');

    let html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
      <b style="font-size:12px">实时图鉴预览（${esc(STUDIO_CODEX_THEMES.find(x => x[0] === UI.codexTheme)?.[1] || '手札')}）</b>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-dev="copy-raw">复制条目文本</button>
        <button type="button" class="aw-chip" data-aw-dev="copy-guide">复制二创格式规范</button>
      </div>
    </div>`;
    html += liveHtml;
    const cleanPreviewImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    const previewImgHtml = /^https?:\/\/[^\s"'<>]+$/i.test(cleanPreviewImg)
      ? `<div class="aw-codex-img-wrap" style="margin-top:6px"><img class="aw-codex-img" src="${esc(cleanPreviewImg)}" alt="${esc(f.name || '配图预览')}" loading="lazy"></div>`
      : '';
    html += `<div class="aw-lore-sec ${themeCls}" style="border-style:solid">
      <div class="aw-card-title">${renderWeatherIcon(f.icon === 'auto' ? 'celestial' : f.icon, UI.iconMode, 16)}<span>${esc(f.name || '未命名天象')}</span><span class="aw-tag-pill">${esc(meta.label)}</span></div>
      ${previewImgHtml}
      ${formatLoreSections(rawContent, f.name, f.summary, UI.codexTheme, 'weather')}
    </div>`;
    html += studioRenderRawAndDiagnosticsHtml(entryTitle, rawContent, 'weather');
    html += renderStudioExportedJsonBlock(UI);
    previewEl.innerHTML = html;

    const prevImg = previewEl.querySelector('.aw-codex-img');
    if (prevImg) prevImg.onerror = () => { if (prevImg.parentElement) prevImg.parentElement.style.display = 'none'; };

    const updateStatusEl = msg => {
      f.statusMsg = msg;
      const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
      if (stEl) stEl.textContent = msg;
    };

    studioBindRawEditorAndDiagnostics({
      previewEl,
      formDiv: previewEl.parentElement,
      form: f,
      domain: 'weather',
      diagnostics: previewDiags,
      canSave,
      onRawChange: (nextRaw, rawEditorEl) => {
        const reInspected = studioInspectEntry('weather', { name: f.name, comment: entryTitle, content: nextRaw }, opts);
        if (reInspected) {
          f._baselineExplicitRule = xsmYamlMerge(reInspected.explicitRule || {});
          f._sourceFormat = reInspected.sourceFormat || 'plain';
          f._sources = reInspected.sources || {};
          f._sourceDiagnostics = reInspected.diagnostics || [];
        }
        const rawDiv = previewEl.querySelector('[data-aw-dev-raw="1"]');
        const nextPreview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry('weather', f) : { content: nextRaw, diagnostics: reInspected?.diagnostics || [], canSave: !(reInspected?.diagnostics || []).some(d => d.severity === 'error') };
        if (rawDiv) rawDiv.textContent = nextPreview.content || nextRaw;
        const diagBox = previewEl.querySelector('[data-aw-dev-diagnostics="1"]');
        if (diagBox) {
          studioMountDiagnosticsDom(diagBox, nextPreview.diagnostics || [], ln => studioFocusRawLine(previewEl, ln));
        }
        f._lastDiagnostics = nextPreview.diagnostics || [];
        f._lastCanSave = nextPreview.canSave !== false;
        if (rawEditorEl && typeof rawEditorEl.focus === 'function') rawEditorEl.focus();
      }
    });

    const copyRaw = previewEl.querySelector('[data-aw-dev="copy-raw"]');
    if (copyRaw) {
      copyRaw.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(rawContent);
          updateStatusEl('已复制标准条目原文到剪贴板');
        } catch (e) { updateStatusEl('请手动选中下方原文复制'); }
      };
    }
    const copyGuide = previewEl.querySelector('[data-aw-dev="copy-guide"]');
    if (copyGuide) {
      copyGuide.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(getGuideText());
          updateStatusEl('已复制《二创天象兼容格式规范》到剪贴板');
        } catch (e) { updateStatusEl('已生成二创规范'); }
      };
    }
  }

  function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const host = getHost();
    const opts = getOpts();
    const c = getCtx();
    const { DEV_TIER_META: tierMeta, COVENANT_CLAUSES: covClauses, createDefaultDevForm: createForm } = getAuthoringMeta();
    const f = ensureDraft();
    if (!f.targetBook && books.length) f.targetBook = books[0];
    const schema = buildWeatherSchema(tierMeta, f);

    formDiv.innerHTML = `${renderStudioWorldbookSection(f, books)}${studioRenderFormatBarHtml(f)}${renderSchemaFormHtml(schema, f)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev="save" data-aw-dev-save="1">保存并写入所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reset" data-aw-dev-clear="1">清空表单</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reload-page" title="保存并挂载世界书后，刷新网页即可立即重新读取并搜到新增条目">刷新网页生效</button>
      <button type="button" class="aw-chip" style="margin-left:auto" data-aw-dev="rewatch-covenant" data-aw-dev-covenant="1" title="重温共创公约与蛋黄鸟派序言寄语">重温公约与寄语</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(f.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, f);
    syncBooksAsync(f);

    bindStudioWorldbookEvents(formDiv, f, rebuildStudio);
    studioBindFormatBarEvents(formDiv, f, () => {
      renderPreview(previewDiv, f);
    });
    bindSchemaFormEvents(formDiv, schema, f, (_vals, _key, meta) => {
      f._rawOverrideContent = null;
      syncWeatherFormRule(f);
      if (meta && meta.structural) rebuildStudio();
      else renderPreview(previewDiv, f);
    });

    const rewatchBtn = formDiv.querySelector('[data-aw-dev="rewatch-covenant"]');
    if (rewatchBtn) {
      rewatchBtn.onclick = ev => {
        ev.stopPropagation();
        if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
          c.pageRegistry.clearSubviews();
          c.pageRegistry.pushSubview('covenant');
        } else {
          UI.codexDevOpen = false;
          UI.codexCovenantOpen = true;
        }
        UI._covChecks = (covClauses || []).map(() => true);
        triggerRender(true);
      };
    }

    const resetBtn = formDiv.querySelector('[data-aw-dev="reset"]');
    if (resetBtn) {
      resetBtn.onclick = ev => {
        ev.stopPropagation();
        UI.devForm = createForm();
        UI.devForm.bookMode = f.bookMode;
        UI.devForm.targetBook = f.targetBook;
        UI.devForm.newBookName = f.newBookName;
        ensureWeatherRuleUi(UI.devForm);
        studioResetAuthoringState(UI.devForm, null, null);
        UI.devForm._hydratedSnapshot = null;
        rebuildStudio();
      };
    }

    const reloadBtn = formDiv.querySelector('[data-aw-dev="reload-page"]');
    if (reloadBtn) {
      reloadBtn.onclick = ev => {
        ev.stopPropagation();
        try {
          const topW = (host && host.top) || host;
          if (topW && topW.location && typeof topW.location.reload === 'function') topW.location.reload();
        } catch (e) { /* ignore */ }
      };
    }

    const saveBtn = formDiv.querySelector('[data-aw-dev="save"]');
    if (saveBtn) {
      saveBtn.onclick = ev => {
        ev.stopPropagation();
        syncWeatherFormRule(f);
        const useApiSave = Boolean(opts.api?.authoring?.saveEntry);
        if (!useApiSave && (f.ruleFormat === 'yaml' || f._sourceFormat === 'yaml' || f._sourceFormat === 'mixed')) {
          f.statusMsg = '当前环境缺少 authoring.saveEntry 接口，已阻止降级写回以免丢失自然 YAML 声明';
          const stEl = formDiv.querySelector('[data-aw-dev-status]');
          if (stEl) stEl.textContent = f.statusMsg;
          return;
        }
        if (f._lastCanSave === false) {
          const firstErr = (f._lastDiagnostics || []).find(d => d && d.severity === 'error');
          f.statusMsg = `规则校验未通过（${firstErr ? firstErr.message : '存在错误'}），已阻断保存`;
          const stEl = formDiv.querySelector('[data-aw-dev-status]');
          if (stEl) stEl.textContent = f.statusMsg;
          return;
        }
        const saveP = useApiSave
          ? opts.api.authoring.saveEntry('weather', f)
          : savePhenomenonToWorldbook(host, f, (val, uid) => ({
            ...buildTavernWorldbookEntry(val, uid),
            content: val.content || buildWeatherStudioContent(val)
          }));
        Promise.resolve(saveP).then(res => {
          if (!res || !res.ok) {
            if (res && Array.isArray(res.diagnostics) && res.diagnostics.length) {
              f._exportErrorDiagnostics = res.diagnostics;
              renderPreview(previewDiv, f);
            }
            const firstDiag = res && Array.isArray(res.diagnostics) && res.diagnostics.find(d => d && d.severity === 'error');
            f.statusMsg = (res && res.error) || (firstDiag && firstDiag.message) || '写入失败：存在未修正的规则错误';
            const stEl = formDiv.querySelector('[data-aw-dev-status]');
            if (stEl) stEl.textContent = f.statusMsg;
            return;
          }
          const bookName = res.bookName || res.book || '';
          syncSavedEntryToCodex('weather', f.name);
          f.statusMsg = `✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${bookName}（共${res.count}条）` +
            (f.bindGlobal
              ? ' · 已挂载全局世界书！请记得刷新网页（或点击上方「刷新网页生效」），只有刷新网页后脚本才会重新读取世界书，从而搜索到新增条目。'
              : ' · 请记得在启用目标世界书后刷新网页，只有刷新网页后脚本才会重新读取，从而搜索到新增条目。');
          const refreshP = useApiSave
            ? Promise.resolve()
            : (opts.api?.domains?.refreshCatalogs
              ? opts.api.domains.refreshCatalogs(true)
              : (typeof opts.refreshCatalog === 'function' ? opts.refreshCatalog(true) : Promise.resolve()));
          Promise.resolve(refreshP).then(() => {
            const stEl = formDiv.querySelector('[data-aw-dev-status]');
            if (stEl) stEl.textContent = f.statusMsg;
          });
        });
      };
    }
  }

  function buildExportSpec() {
    const f = ensureDraft();
    syncWeatherFormRule(f);
    return { domain: 'weather', entries: [f], manifest: null, fileName: f.name || f.newBookName || 'astaria-weather' };
  }

  return {
    id: 'weather',
    ensureDraft,
    syncWeatherFormRule,
    applyEntryToDraft,
    renderPreview,
    mountPane,
    buildExportSpec
  };
}

module.exports = {
  createWeatherStudioPlugin
};
