const { esc } = require('../host/domUtils');
const { formatLoreSections } = require('../units/loreArticleUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  STUDIO_CODEX_THEMES,
  studioClampNum,
  parseStudioYamlFields,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents,
  resolveStudioGeoRevision,
  resolveStudioRegionOptions,
  resolveStudioSubRegionOptions,
  normalizeStudioSubRegionIds,
  resolveSubRegionNamesList,
  parseSubRegionTextToIds
} = require('./studioShared');
const { renderWeatherIcon } = require('../../icons');
const { REGIONS } = require('../../regions');
const { readLoreDossier } = require('../../loreScanner');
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
  ['cometVisible', '天帷大彗'],
  ['meteorPeak', '流星雨极盛'],
  ['doubleStarAlign', '双星之摆']
];

const WEATHER_STUDIO_ICON_OPTS = [
  ['auto', '自动推演'],
  ['sun', '☀ 晴朗'],
  ['celestial', '✨ 星穹'],
  ['rain', '🌧 降雨'],
  ['thunder', '⚡ 雷暴'],
  ['snow', '❄ 冰雪'],
  ['wind', '🌪 风系'],
  ['fog', '🌫 雾岚'],
  ['magic', '💠 魔力'],
  ['grace', '🕊 神恩'],
  ['disaster', '⚠ 灾厄']
];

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

  function syncWeatherFormRule(f) {
    const r = ensureWeatherRuleUi(f);
    const rule = {};
    const axes = {};
    if (r.tempMin > 0 || r.tempMax < 100) axes.temp = [r.tempMin, r.tempMax];
    if (r.moistMin > 0 || r.moistMax < 100) axes.moist = [r.moistMin, r.moistMax];
    if (r.magicMin > 0 || r.magicMax < 100) axes.magic = [r.magicMin, r.magicMax];
    if (r.celsiusEnabled) axes.celsius = [r.celsiusMin, r.celsiusMax];
    if (Object.keys(axes).length) rule.axes = axes;

    const geo = {};
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const subIds = normalizeStudioSubRegionIds(f.subRegionIds || [], opts);
    if (subIds.length === 0 && r.baseGeo && typeof r.baseGeo === 'object') {
      delete r.baseGeo.subRegionIds;
      if (!Object.keys(r.baseGeo).length) r.baseGeo = null;
    }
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

  function buildWeatherStudioContent(form) {
    const f = form || {};
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    const cleanName = String(f.name || '').trim() || '未命名天象';
    const meta = (tierMeta && (tierMeta[f.tier] || tierMeta.region)) || {
      prefix: '自然天象', label: '大区奇观', cat: '天气', tierName: '大区', quote: '旅人手记', area: '常见地带', season: '时令倾向'
    };
    const periodLabel = f.periodId === 'morning'
      ? '清晨'
      : (f.periodId === 'noon'
        ? '正午白昼'
        : (f.periodId === 'dusk' ? '黄昏日落' : (f.periodId === 'night' ? '夜晚深夜' : '昼夜皆可')));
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

  function hydrateWeatherRuleUi(f, rule, entry) {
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
      r.celsiusMin = studioClampNum(ax.celsius[0], -38, 46, -10);
      r.celsiusMax = studioClampNum(ax.celsius[1], -38, 46, 35);
    } else {
      r.celsiusEnabled = false;
      r.celsiusMin = -10;
      r.celsiusMax = 35;
    }
    const geo = src.geo || {};
    const hasExplicitSub = Object.prototype.hasOwnProperty.call(geo, 'subRegionIds') && Array.isArray(geo.subRegionIds);
    const baseRegIds = Array.isArray(geo.regionIds) && geo.regionIds.length
      ? geo.regionIds.slice()
      : (entry && Array.isArray(entry.regionIds) && entry.regionIds.length ? entry.regionIds.slice() : null);
    let baseSubIds = null;
    if (hasExplicitSub) {
      baseSubIds = geo.subRegionIds.slice();
    } else if (entry && Array.isArray(entry.subRegionIds) && entry.subRegionIds.length) {
      baseSubIds = entry.subRegionIds.slice();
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
    syncWeatherFormRule(f);
  }

  function ensureDraft() {
    const UI = getUI();
    if (!UI.devForm) UI.devForm = getAuthoringMeta().createDefaultDevForm();
    if (!Array.isArray(UI.devForm.subRegionIds)) UI.devForm.subRegionIds = [];
    ensureWeatherRuleUi(UI.devForm);
    return UI.devForm;
  }

  function applyEntryToDraft(entry) {
    const f = ensureDraft();
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    if (!entry) return f;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) f.targetBook = srcBook;

    // Reset all entry-specific fields first so switching entries never retains stale values
    f.name = entry.name || '';
    f.tier = (entry.tier && tierMeta && tierMeta[entry.tier]) ? entry.tier : 'region';
    f.icon = entry.iconKey || 'auto';
    const regIds = Array.isArray(entry.regionIds)
      ? entry.regionIds.slice()
      : (Array.isArray(entry.rule?.geo?.regionIds) ? entry.rule.geo.regionIds.slice() : []);
    if (!regIds.length || regIds.length >= REGIONS.length) {
      f.allRegions = true;
      f.regionIds = [];
    } else {
      f.allRegions = false;
      f.regionIds = regIds;
    }

    const months = Array.isArray(entry.months) && entry.months.length
      ? entry.months
      : (Array.isArray(entry.rule?.time?.months) && entry.rule.time.months.length ? entry.rule.time.months : null);
    f.monthsText = months ? `${months.join('/')}月` : '全年皆可';

    const periods = Array.isArray(entry.periods) && entry.periods.length
      ? entry.periods
      : (Array.isArray(entry.rule?.time?.periods) && entry.rule.time.periods.length ? entry.rule.time.periods : null);
    f.periodId = (periods && periods.length === 1 && ['morning', 'noon', 'dusk', 'night'].includes(periods[0]))
      ? periods[0]
      : 'all';

    const condMap = {
      any: '任意',
      clear: '晴朗',
      rain: '下雨',
      rain_light: '下雨',
      storm: '暴雨',
      mist: '起雾',
      wind: '大风',
      snow_or_cold: '降雪',
      clear_cold: '极寒晴夜'
    };
    const rawCond = entry.weatherCondition || entry.rule?.sky?.weatherCondition || 'any';
    f.weatherPremise = condMap[rawCond] || '任意';

    f.summary = entry.summary || '';
    f.imageUrl = entry.imageUrl || '';
    f.travelerNoteLabel = '';
    f.weatherCategoryField = '';
    f.hookLabel = '';
    f.source = '';
    f.quote = '';
    f.scene = '';
    f.hook = '';
    f.subRegionIds = [];
    f._parsedSubRegionText = '';

    const rawBody = entry.body || entry.content || '';
    if (rawBody || entry.travelerNote != null || entry.travelerNoteLabel != null) {
      const dossier = rawBody
        ? readLoreDossier(rawBody, 'weather', entry.name)
        : { fields: {}, travelerNoteLabel: '', travelerNote: '' };
      const parsed = parseStudioYamlFields(rawBody);
      const fd = Object.assign({}, parsed.fields, dossier.fields || {});
      if (fd['天象分类']) f.weatherCategoryField = String(fd['天象分类']).trim();
      if (fd['预报简介'] && !f.summary) f.summary = fd['预报简介'];
      if (fd['源头']) f.source = fd['源头'];
      if (fd['适用子区']) f._parsedSubRegionText = String(fd['适用子区']).trim();
      const noteLabel = String(entry.travelerNoteLabel || dossier.travelerNoteLabel || '').trim();
      const rawQuote = (entry.travelerNote != null && entry.travelerNote !== '')
        ? entry.travelerNote
        : (dossier.travelerNote || fd['旅人手记'] || fd['星象纪要'] || fd['灾厄纪要'] || '');
      f.travelerNoteLabel = noteLabel;
      f.quote = String(rawQuote).replace(/^["“]|["”]$/g, '');
      if (fd['景象']) f.scene = fd['景象'];
      if (fd['旅途钩子'] != null || fd['叙事钩子'] != null) {
        f.hook = String(fd['旅途钩子'] != null ? fd['旅途钩子'] : fd['叙事钩子']);
        f.hookLabel = (fd['旅途钩子'] == null && fd['叙事钩子'] != null) ? '叙事钩子' : '旅途钩子';
      }
      if (fd['图鉴配图'] && !f.imageUrl) f.imageUrl = fd['图鉴配图'];
    }
    hydrateWeatherRuleUi(f, entry.rule || null, entry);
    return f;
  }

  function buildWeatherSchema(tierMeta) {
    const tierOpts = Object.entries(tierMeta || {}).map(([k, v]) => [k, v.label]);
    const opts = typeof getOpts === 'function' ? getOpts() : null;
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
            options: [['all', '昼夜皆可'], ['morning', '清晨'], ['noon', '正午'], ['dusk', '黄昏'], ['night', '夜晚']],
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
              ['下雨', '降雨期间'],
              ['暴雨', '雷暴/暴雨'],
              ['降雪', '寒潮/降雪'],
              ['极寒晴夜', '极寒晴夜'],
              ['起雾', '薄雾/阴湿'],
              ['大风', '大风/扬沙']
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
        summary: '⚙ 显式规则配置（实时同步写入 <%# astaria-rules:v1 %>）',
        fields: [
          { type: 'slider-range', key: 'w_temp', label: '寒暑轴', minKey: '_ruleUi.tempMin', maxKey: '_ruleUi.tempMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="temp"', maxAttrs: 'data-aw-dev-rule-max="temp"' },
          { type: 'slider-range', key: 'w_moist', label: '水汽轴', minKey: '_ruleUi.moistMin', maxKey: '_ruleUi.moistMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="moist"', maxAttrs: 'data-aw-dev-rule-max="moist"' },
          { type: 'slider-range', key: 'w_magic', label: '魔力轴', minKey: '_ruleUi.magicMin', maxKey: '_ruleUi.magicMax', min: 0, max: 100, minAttrs: 'data-aw-dev-rule-min="magic"', maxAttrs: 'data-aw-dev-rule-max="magic"' },
          { type: 'slider-range', key: 'w_celsius', label: '摄氏度', unit: '°C', flagKey: '_ruleUi.celsiusEnabled', autoEnableFlagOnSlide: true, flagAttrs: 'data-aw-dev-rule-flag="celsiusEnabled"', minKey: '_ruleUi.celsiusMin', maxKey: '_ruleUi.celsiusMax', min: -38, max: 46, minAttrs: 'data-aw-dev-rule-min="celsius"', maxAttrs: 'data-aw-dev-rule-max="celsius"' },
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
    if (opts.api?.authoring?.evaluateDraftLive) {
      try {
        const cleanName = String(f.name || '').trim();
        const cat = opts.api?.domains?.getCatalog?.('weather');
        const effectiveEvalName = (cleanName && cat?.byName?.[cleanName]) ? cleanName : '__aw_draft_eval__';
        const evalForm = Object.assign({}, f, { name: effectiveEvalName });
        evalForm.content = buildWeatherStudioContent(evalForm);
        const evalSig = JSON.stringify([
          effectiveEvalName, f.tier, f.allRegions, f.regionIds, f.subRegionIds, f.monthsText, f.periodId, f.weatherPremise, f.rule,
          UI.snapshot?.seed, UI.snapshot?.location?.raw, UI.snapshot?.time?.totalSlots, cat?.all?.length, resolveStudioGeoRevision(opts)
        ]);
        if (!UI._devWeatherLiveCache || UI._devWeatherLiveCache.sig !== evalSig) {
          UI._devWeatherLiveCache = {
            sig: evalSig,
            res: opts.api.authoring.evaluateDraftLive('weather', evalForm)
          };
        }
        const live = UI._devWeatherLiveCache.res;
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
      ${formatLoreSections(rawContent, f.name, f.summary, UI.codexTheme)}
    </div>`;
    html += `<div><div class="aw-sec-label">即将写入世界书的标准原文（标题: ${esc(entryTitle)}）</div><div class="aw-dev-raw">${esc(rawContent)}</div></div>`;
    html += renderStudioExportedJsonBlock(UI);
    previewEl.innerHTML = html;

    const prevImg = previewEl.querySelector('.aw-codex-img');
    if (prevImg) prevImg.onerror = () => { if (prevImg.parentElement) prevImg.parentElement.style.display = 'none'; };

    const updateStatusEl = msg => {
      f.statusMsg = msg;
      const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
      if (stEl) stEl.textContent = msg;
    };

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
    const schema = buildWeatherSchema(tierMeta);

    formDiv.innerHTML = `${renderStudioWorldbookSection(f, books)}${renderSchemaFormHtml(schema, f)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev="save" data-aw-dev-save="1">💾 保存并写入所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reset" data-aw-dev-clear="1">清空表单</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reload-page" title="保存并挂载世界书后，刷新网页即可立即重新读取并搜到新增条目">🔄 刷新网页生效</button>
      <button type="button" class="aw-chip" style="margin-left:auto" data-aw-dev="rewatch-covenant" data-aw-dev-covenant="1" title="重温共创公约与蛋黄鸟派序言寄语">📜 重温公约与寄语</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(f.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, f);
    syncBooksAsync(f);

    bindStudioWorldbookEvents(formDiv, f, rebuildStudio);
    bindSchemaFormEvents(formDiv, schema, f, (_vals, _key, meta) => {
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
        const saveP = useApiSave
          ? opts.api.authoring.saveEntry('weather', f)
          : savePhenomenonToWorldbook(host, f, (val, uid) => ({
            ...buildTavernWorldbookEntry(val, uid),
            content: val.content || buildWeatherStudioContent(val)
          }));
        Promise.resolve(saveP).then(res => {
          if (!res || !res.ok) {
            f.statusMsg = (res && res.error) || '写入失败';
            const stEl = formDiv.querySelector('[data-aw-dev-status]');
            if (stEl) stEl.textContent = f.statusMsg;
            return;
          }
          const bookName = res.bookName || res.book || '';
          syncSavedEntryToCodex('weather', f.name);
          f.statusMsg = `✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${bookName}（共${res.count}条）` +
            (f.bindGlobal
              ? ' · 已挂载全局世界书！请记得刷新网页（或点击上方「🔄 刷新网页生效」），只有刷新网页后脚本才会重新读取世界书，从而搜索到新增条目。'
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
