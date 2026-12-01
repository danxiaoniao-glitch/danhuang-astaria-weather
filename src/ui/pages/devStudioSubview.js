const { esc } = require('../host/domUtils');
const { formatLoreSections } = require('../units/loreArticleUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const { renderWeatherIcon } = require('../../icons');
const { REGIONS } = require('../../regions');
const {
  DEV_TIER_META,
  COVENANT_CLAUSES,
  AUTHOR_DEDICATION,
  COVENANT_AUTHOR_TIP,
  createDefaultDevForm,
  buildLoreEntryContent,
  buildTavernWorldbookEntry,
  listAvailableWorldbooks,
  savePhenomenonToWorldbook,
  buildAuthoringGuideText
} = require('../../devEditor');

function createDevStudioController(ctx) {
  const c = ctx || {};
  const CODEX_THEMES = [
    ['journal', '手札'],
    ['parchment', '卷轴'],
    ['archive', '星穹'],
    ['minimal', '纯文']
  ];

  const WEATHER_MICROTAGS = [
    ['forge', '锻造'],
    ['battlefield', '战场'],
    ['coast', '海岸'],
    ['mountain', '高山'],
    ['forest', '森林'],
    ['swamp', '沼泽'],
    ['citySquare', '城邦广场']
  ];

  const WEATHER_CELESTIAL_GATES = [
    ['blueMoon.manaTide', '满月涨潮'],
    ['blueMoon.manaEbb', '新月落潮'],
    ['silverMoon.bowAndWingsWindow', '银月弓翼'],
    ['ringVisible', '星环可见'],
    ['skyClockWindow', '星钟归中'],
    ['cometVisible', '天帷大彗'],
    ['meteorPeak', '流星雨极盛'],
    ['doubleStarAlign', '双星之摆']
  ];

  const CREATURE_CATEGORIES = [
    '自然魔物',
    '自然魔物-亚龙类',
    '元素生物',
    '不死生物',
    '异种魔物',
    '自然魔物-传说级'
  ];

  const CREATURE_LIFE_LEVELS = [
    '第一层级',
    '第二层级',
    '第三层级',
    '第四层级',
    '第五层级',
    '第六层级'
  ];

  const CREATURE_RARITIES = ['常见', '少见', '稀有', '传说'];

  const CREATURE_SIZE_CLASSES = [
    ['tiny', '微小型 (<1.2m)'],
    ['medium', '中小型 (1.2-3.5m)'],
    ['large', '大型 (3.5-12m · 禁入城镇)'],
    ['colossal', '超巨型 (>=12m · 仅限开阔荒野)']
  ];

  const CREATURE_TERRAINS = [
    '森林', '山地', '海岸', '沙漠', '沼泽', '火山', '遗迹', '雪原', '草原', '河湖'
  ];

  const PHENO_SEASONS = ['初春', '盛夏', '金秋', '寒冬', '全年'];
  const PHENO_VALENCES = [
    ['好', '好（祥瑞/宜人）'],
    ['中', '中（时序风物）'],
    ['坏', '坏（灾兆/严酷）']
  ];
  const PHENO_SLOTS = [
    ['heat', '炽暖'],
    ['cold', '严寒'],
    ['drought', '旱燥'],
    ['mana', '魔力'],
    ['imbalance', '生态失衡']
  ];
  const PHENO_STAGES = [
    ['低', '低 [45..64 初显]'],
    ['中', '中 [65..87 盈盛]'],
    ['高', '高 [>=88 宣泄]']
  ];
  const PHENO_SEVERITIES = ['极轻度', '轻度', '中度', '剧烈', '极度剧烈'];

  const getUI = () => c.UI || {};
  const getHost = () => c.host;
  const getOpts = () => c.opts || {};

  function triggerRender(force = true) {
    if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
    else if (typeof c.requestRender === 'function') c.requestRender(force);
  }

  function clampNum(v, lo, hi, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }

  function getAuthoringMeta() {
    const apiMeta = getOpts().api?.authoring?.getDomainMeta?.('weather');
    return {
      DEV_TIER_META: (apiMeta && apiMeta.DEV_TIER_META) || DEV_TIER_META,
      COVENANT_CLAUSES: (apiMeta && apiMeta.COVENANT_CLAUSES) || COVENANT_CLAUSES,
      createDefaultDevForm: (apiMeta && apiMeta.createDefaultDevForm) || createDefaultDevForm,
      buildAuthoringGuideText: (apiMeta && apiMeta.buildAuthoringGuideText) || buildAuthoringGuideText
    };
  }

  function isDevEditionAvailable() {
    return Boolean(getOpts().api?.authoring?.previewEntry) || typeof buildTavernWorldbookEntry === 'function';
  }

  function isPlayerEdition() {
    return typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player';
  }

  function getActiveDomain() {
    const UI = getUI();
    if (!UI.devActiveDomain) UI.devActiveDomain = 'weather';
    return UI.devActiveDomain;
  }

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
        requireJustCleared: false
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

    if (Array.isArray(r.microTags) && r.microTags.length) {
      rule.geo = { requiredMicroTags: r.microTags.slice() };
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
    return f.rule;
  }

  function hydrateWeatherRuleUi(f, rule) {
    const r = ensureWeatherRuleUi(f);
    const src = rule && typeof rule === 'object' ? rule : {};
    const ax = src.axes || {};
    r.tempMin = Array.isArray(ax.temp) ? clampNum(ax.temp[0], 0, 100, 0) : 0;
    r.tempMax = Array.isArray(ax.temp) ? clampNum(ax.temp[1], 0, 100, 100) : 100;
    r.moistMin = Array.isArray(ax.moist) ? clampNum(ax.moist[0], 0, 100, 0) : 0;
    r.moistMax = Array.isArray(ax.moist) ? clampNum(ax.moist[1], 0, 100, 100) : 100;
    r.magicMin = Array.isArray(ax.magic) ? clampNum(ax.magic[0], 0, 100, 0) : 0;
    r.magicMax = Array.isArray(ax.magic) ? clampNum(ax.magic[1], 0, 100, 100) : 100;
    if (Array.isArray(ax.celsius)) {
      r.celsiusEnabled = true;
      r.celsiusMin = clampNum(ax.celsius[0], -38, 46, -10);
      r.celsiusMax = clampNum(ax.celsius[1], -38, 46, 35);
    } else {
      r.celsiusEnabled = false;
      r.celsiusMin = -10;
      r.celsiusMax = 35;
    }
    const geo = src.geo || {};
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

  function ensureDevDraft() {
    const UI = getUI();
    if (!UI.devForm) UI.devForm = getAuthoringMeta().createDefaultDevForm();
    ensureWeatherRuleUi(UI.devForm);
    return UI.devForm;
  }

  function createDefaultCreatureForm(baseBook) {
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'existing',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: (baseBook && baseBook.newBookName) || '《阿斯塔利亚魔物二创拓展》',
      bindGlobal: Boolean(baseBook && baseBook.bindGlobal),
      name: '',
      category: '自然魔物',
      lifeLevel: '第二层级',
      rarity: '少见',
      sizeClass: 'medium',
      imageUrl: '',
      regionIds: [],
      terrains: ['森林'],
      schedule: '全天',
      safetyMin: 25,
      safetyMax: 85,
      manaMin: 20,
      manaMax: 85,
      intensityMin: 15,
      intensityMax: 80,
      fields: {
        '核心定义': '',
        '生命本质': '',
        '外形': '',
        '体型': '约 2.2 米，矫健修长',
        '栖息地': '',
        '生态与习性': '',
        '驯养与用途': ''
      },
      abilities: [{ name: '幽影突袭', desc: '在林冠或雾气掩护下发动无声扑击。' }],
      drops: [{ name: '月纹绒羽', desc: '可用于织造抗寒披风或炼金引媒。' }],
      statusMsg: ''
    };
  }

  function ensureCreatureDraft() {
    const UI = getUI();
    if (!UI.devCreatureForm) UI.devCreatureForm = createDefaultCreatureForm(UI.devForm);
    return UI.devCreatureForm;
  }

  function createDefaultPhenologyForm(baseBook) {
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'existing',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: (baseBook && baseBook.newBookName) || '《阿斯塔利亚世界现象拓展》',
      bindGlobal: Boolean(baseBook && baseBook.bindGlobal),
      name: '',
      allRegions: true,
      regionIds: [],
      season: '初春',
      valence: '中',
      slotLabel: '魔力',
      stage: '低',
      severity: '中度',
      scene: '',
      hook: '',
      statusMsg: ''
    };
  }

  function ensurePhenologyDraft() {
    const UI = getUI();
    if (!UI.devPhenologyForm) UI.devPhenologyForm = createDefaultPhenologyForm(UI.devForm);
    if (!UI.devPhenoSimSlots) {
      UI.devPhenoSimSlots = { heat: 52, cold: 30, drought: 25, mana: 55, imbalance: 20 };
    }
    return UI.devPhenologyForm;
  }

  function createDefaultManifestForm(baseBook) {
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'new',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: (baseBook && baseBook.newBookName) || '《阿斯塔利亚植物风物拓展》',
      bindGlobal: true,
      id: 'custom_flora',
      label: '植物',
      tabIcon: '🌿',
      entryPrefix: '[DLC][植物]',
      maxItemsPerTurn: 1,
      promptHeader: '当地可见植物风物',
      fields: [
        { key: '分类', label: '分类', type: 'select', options: ['草本', '木本', '菌菇', '水生'], injectOnHere: false },
        { key: '分布地带', label: '分布地带', type: 'text', options: [], injectOnHere: false },
        { key: '外观特征', label: '外观特征', type: 'textarea', options: [], injectOnHere: true },
        { key: '采摘与用途', label: '采摘与用途', type: 'textarea', options: [], injectOnHere: true }
      ],
      statusMsg: ''
    };
  }

  function ensureManifestDraft() {
    const UI = getUI();
    if (!UI.devManifestForm) UI.devManifestForm = createDefaultManifestForm(UI.devForm);
    return UI.devManifestForm;
  }

  function ensureCustomDomainDraft(domainId, meta) {
    const UI = getUI();
    if (!UI.devCustomForms) UI.devCustomForms = {};
    if (!UI.devCustomForms[domainId]) {
      const baseBook = UI.devForm || {};
      const fieldMap = {};
      ((meta && meta.fields) || []).forEach(fd => {
        fieldMap[fd.key] = fd.type === 'select' && Array.isArray(fd.options) && fd.options.length ? fd.options[0] : '';
      });
      UI.devCustomForms[domainId] = {
        bookMode: baseBook.bookMode || 'existing',
        targetBook: baseBook.targetBook || (meta && meta.book) || '',
        newBookName: `《阿斯塔利亚${(meta && meta.label) || domainId}拓展》`,
        bindGlobal: Boolean(baseBook.bindGlobal),
        name: '',
        fields: fieldMap,
        tempMin: 0,
        tempMax: 100,
        moistMin: 0,
        moistMax: 100,
        magicMin: 0,
        magicMax: 100,
        statusMsg: ''
      };
    }
    return UI.devCustomForms[domainId];
  }

  function buildCreaturePayload(cf, forEval) {
    const cleanName = String(cf.name || '').trim() || (forEval ? '示例魔物' : '');
    const regionNames = (cf.regionIds || [])
      .map(id => REGIONS.find(r => r.id === id))
      .filter(Boolean)
      .map(r => r.shortName);
    const autoHabitatParts = [
      regionNames.length ? regionNames.join('、') : '',
      (cf.terrains || []).length ? cf.terrains.join('、') : ''
    ].filter(Boolean);
    const habitatText = String(cf.fields['栖息地'] || '').trim() || autoHabitatParts.join('的') || '全大陆荒野';
    const schedNote = cf.schedule === '昼行' ? '昼行活跃' : (cf.schedule === '夜行' ? '夜行活跃' : '');
    const habitsText = [String(cf.fields['生态与习性'] || '').trim(), schedNote].filter(Boolean).join('；');

    const lines = [`${cleanName || '未命名魔物'}:`];
    lines.push(`  生物分类: ${cf.category || '自然魔物'}`);
    lines.push(`  生命层级: ${cf.lifeLevel || '第二层级'}`);
    lines.push(`  稀有度: ${cf.rarity || '少见'}`);
    const cleanImg = String(cf.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    if (/^https?:\/\/[^\s"'<>]+$/i.test(cleanImg)) lines.push(`  图鉴配图: ${cleanImg}`);
    if (String(cf.fields['核心定义'] || '').trim()) lines.push(`  核心定义: ${String(cf.fields['核心定义']).trim()}`);
    if (String(cf.fields['生命本质'] || '').trim()) lines.push(`  生命本质: ${String(cf.fields['生命本质']).trim()}`);
    if (String(cf.fields['外形'] || '').trim()) lines.push(`  外形: ${String(cf.fields['外形']).trim()}`);
    if (String(cf.fields['体型'] || '').trim()) lines.push(`  体型: ${String(cf.fields['体型']).trim()}`);
    lines.push(`  栖息地: ${habitatText}`);
    if (habitsText) lines.push(`  生态与习性: ${habitsText}`);
    const validAbilities = (cf.abilities || []).filter(a => a && (String(a.name || '').trim() || String(a.desc || '').trim()));
    if (validAbilities.length) {
      lines.push('  能力:');
      validAbilities.forEach((a, i) => {
        const k = String(a.name || `能力${i + 1}`).trim();
        const v = String(a.desc || '').trim();
        lines.push(`    ${k}: ${v}`);
      });
    }
    if (String(cf.fields['驯养与用途'] || '').trim()) lines.push(`  驯养与用途: ${String(cf.fields['驯养与用途']).trim()}`);
    const validDrops = (cf.drops || []).filter(d => d && (String(d.name || '').trim() || String(d.desc || '').trim()));
    if (validDrops.length) {
      lines.push('  材料价值:');
      validDrops.forEach((d, i) => {
        const k = String(d.name || `材料${i + 1}`).trim();
        const v = String(d.desc || '').trim();
        lines.push(`    ${k}: ${v}`);
      });
    }

    const prefs = {
      safety: [clampNum(cf.safetyMin, 0, 100, 0), clampNum(cf.safetyMax, 0, 100, 100)],
      mana: [clampNum(cf.manaMin, 0, 100, 0), clampNum(cf.manaMax, 0, 100, 100)],
      intensity: [clampNum(cf.intensityMin, 0, 100, 0), clampNum(cf.intensityMax, 0, 100, 100)]
    };

    return {
      bookMode: cf.bookMode,
      targetBook: cf.targetBook,
      newBookName: cf.newBookName,
      bindGlobal: cf.bindGlobal,
      name: cleanName,
      comment: `[DLC][魔物][${cleanName || '未命名魔物'}]`,
      content: lines.join('\n'),
      rule: {
        sizeClass: cf.sizeClass || 'medium',
        preferences: prefs,
        ecologicalProfile: { preferences: prefs }
      }
    };
  }

  function buildPhenologyPayload(pf, forEval) {
    const cleanName = String(pf.name || '').trim() || (forEval ? '示例现象' : '');
    const regionText = (pf.allRegions || !pf.regionIds || !pf.regionIds.length)
      ? '全大陆广域'
      : pf.regionIds.map(id => (REGIONS.find(r => r.id === id) || {}).shortName).filter(Boolean).join('、') || '全大陆广域';
    const fields = {
      '现象性质': pf.valence || '中',
      '显现时机': `${pf.slotLabel || '魔力'}-${pf.stage || '低'}`,
      '现象烈度': pf.severity || '中度',
      '常见地带': regionText,
      '时令': pf.season || '全年',
      '景象': String(pf.scene || '').trim() || (forEval ? '微光浮尘在风口缓缓盘旋，草叶凝出细碎露珠。' : ''),
      '旅途钩子': String(pf.hook || '').trim()
    };
    return {
      bookMode: pf.bookMode,
      targetBook: pf.targetBook,
      newBookName: pf.newBookName,
      bindGlobal: pf.bindGlobal,
      name: cleanName,
      comment: `[DLC][现象][${cleanName || '未命名现象'}]`,
      fields
    };
  }

  function buildCleanManifest(mf) {
    const id = String(mf.id || '').trim();
    const label = String(mf.label || '').trim() || '自定义域';
    const tabIcon = String(mf.tabIcon || '🧩').trim() || '🧩';
    const entryPrefix = String(mf.entryPrefix || `[DLC][${label}]`).trim();
    const maxItemsPerTurn = Math.min(2, Math.max(1, Number(mf.maxItemsPerTurn) || 1));
    const promptHeader = String(mf.promptHeader || `当地可见${label}`).trim();
    const fields = (Array.isArray(mf.fields) ? mf.fields : [])
      .filter(fd => fd && String(fd.key || '').trim())
      .map(fd => {
        const type = ['text', 'textarea', 'select', 'number'].includes(fd.type) ? fd.type : 'text';
        const out = {
          key: String(fd.key).trim(),
          label: String(fd.label || fd.key).trim(),
          type,
          injectOnHere: Boolean(fd.injectOnHere)
        };
        if (type === 'select') {
          out.options = Array.isArray(fd.options)
            ? fd.options.map(s => String(s).trim()).filter(Boolean)
            : String(fd.options || '').split(/[,，/\n]/).map(s => s.trim()).filter(Boolean);
        }
        return out;
      });
    return { id, label, tabIcon, entryPrefix, maxItemsPerTurn, promptHeader, fields };
  }

  function buildCustomDomainPayload(domainId, xf, meta, forEval) {
    const cleanName = String(xf.name || '').trim() || (forEval ? `示例${(meta && meta.label) || '词条'}` : '');
    const axes = {};
    if (xf.tempMin > 0 || xf.tempMax < 100) axes.temp = [xf.tempMin, xf.tempMax];
    if (xf.moistMin > 0 || xf.moistMax < 100) axes.moist = [xf.moistMin, xf.moistMax];
    if (xf.magicMin > 0 || xf.magicMax < 100) axes.magic = [xf.magicMin, xf.magicMax];
    const prefix = (meta && meta.entryPrefix) || `[DLC][${(meta && meta.label) || domainId}]`;
    return {
      bookMode: xf.bookMode,
      targetBook: xf.targetBook,
      newBookName: xf.newBookName,
      bindGlobal: xf.bindGlobal,
      name: cleanName,
      comment: `${prefix}[${cleanName || '未命名词条'}]`,
      fields: Object.assign({}, xf.fields || {}),
      rule: Object.keys(axes).length ? { axes } : null
    };
  }

  function renderSchemaForm(fields, values) {
    return renderSchemaFormHtml(fields, values);
  }

  function triggerJsonDownload(filename, jsonStr) {
    const UI = getUI();
    const doc = UI.doc || (typeof document !== 'undefined' ? document : null);
    const win = (doc && doc.defaultView) || getHost() || (typeof globalThis !== 'undefined' ? globalThis : null);
    try {
      if (!doc || !win || typeof Blob === 'undefined' || !win.URL || typeof win.URL.createObjectURL !== 'function') return false;
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = win.URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename.endsWith('.json') ? filename : `${filename}.json`;
      if (doc.body && typeof doc.body.appendChild === 'function') {
        doc.body.appendChild(a);
        if (typeof a.click === 'function') a.click();
        if (typeof a.remove === 'function') a.remove();
      }
      setTimeout(() => {
        try { win.URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
      }, 1000);
      return true;
    } catch (e) {
      return false;
    }
  }

  function parseSimpleYamlFields(text) {
    const out = {};
    const lines = String(text || '').split(/\r?\n/);
    let curSection = '';
    const nested = {};
    for (const raw of lines) {
      const m2 = /^  ([^:\s][^:]*):\s*(.*)$/.exec(raw);
      if (m2) {
        const k = m2[1].trim();
        const v = m2[2].trim();
        if (v) {
          out[k] = v.replace(/^["“]|["”]$/g, '');
          curSection = '';
        } else {
          curSection = k;
          nested[curSection] = [];
        }
        continue;
      }
      const m4 = /^    ([^:\s][^:]*):\s*(.*)$/.exec(raw);
      if (m4 && curSection) {
        nested[curSection].push({ name: m4[1].trim(), desc: m4[2].trim() });
      }
    }
    return { fields: out, nested };
  }

  function applyEntryToDevDraft(entry) {
    const f = ensureDevDraft();
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    if (!entry) return f;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) f.targetBook = srcBook;
    f.name = entry.name || '';
    if (entry.tier && tierMeta && tierMeta[entry.tier]) {
      f.tier = entry.tier;
    }
    if (entry.iconKey) f.icon = entry.iconKey;
    const regIds = Array.isArray(entry.regionIds) ? entry.regionIds.slice() : [];
    if (!regIds.length || regIds.length >= REGIONS.length) {
      f.allRegions = true;
      f.regionIds = [];
    } else {
      f.allRegions = false;
      f.regionIds = regIds;
    }
    if (Array.isArray(entry.months) && entry.months.length) {
      f.monthsText = `${entry.months.join('/')}月`;
    }
    if (entry.summary) f.summary = entry.summary;
    if (entry.imageUrl) f.imageUrl = entry.imageUrl;
    if (entry.body || entry.content) {
      const parsed = parseSimpleYamlFields(entry.body || entry.content);
      const fd = parsed.fields;
      if (fd['预报简介'] && !f.summary) f.summary = fd['预报简介'];
      if (fd['源头']) f.source = fd['源头'];
      if (fd['旅人手记'] || fd['星象纪要'] || fd['灾厄纪要']) {
        f.quote = fd['旅人手记'] || fd['星象纪要'] || fd['灾厄纪要'];
      }
      if (fd['景象']) f.scene = fd['景象'];
      if (fd['旅途钩子']) f.hook = fd['旅途钩子'];
      if (fd['图鉴配图'] && !f.imageUrl) f.imageUrl = fd['图鉴配图'];
    }
    if (entry.rule && typeof entry.rule === 'object') {
      hydrateWeatherRuleUi(f, entry.rule);
    }
    return f;
  }

  function applyEntryToCreatureDraft(entry) {
    const cf = ensureCreatureDraft();
    if (!entry) return cf;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) cf.targetBook = srcBook;
    cf.name = entry.name || '';
    const parsed = parseSimpleYamlFields(entry.body || entry.content || '');
    const fd = Object.assign({}, parsed.fields, entry.fields || {});
    if (entry.classification || entry.category || fd['生物分类']) {
      const rawCat = fd['生物分类'] || entry.classification || entry.category || cf.category;
      const matchedCat = CREATURE_CATEGORIES.find(c => c === rawCat || c.includes(rawCat) || rawCat.includes(c));
      cf.category = matchedCat || rawCat;
    }
    if (fd['生命层级']) {
      cf.lifeLevel = fd['生命层级'];
    } else if (entry.lifeLevel && Number.isFinite(entry.lifeLevel.min)) {
      const lvIdx = Math.max(1, Math.min(6, Number(entry.lifeLevel.min))) - 1;
      if (CREATURE_LIFE_LEVELS[lvIdx]) cf.lifeLevel = CREATURE_LIFE_LEVELS[lvIdx];
    }
    if (entry.rarityLabel || fd['稀有度']) cf.rarity = fd['稀有度'] || entry.rarityLabel || cf.rarity;
    if (entry.sizeClass) cf.sizeClass = entry.sizeClass;
    if (entry.imageUrl || fd['图鉴配图']) cf.imageUrl = entry.imageUrl || fd['图鉴配图'] || '';
    if (entry.geography && Array.isArray(entry.geography.regionIds) && entry.geography.regionIds.length) {
      cf.regionIds = entry.geography.regionIds.slice();
    }
    if (Array.isArray(entry.fragments) && entry.fragments.length) {
      const abFromFrags = [];
      const drFromFrags = [];
      entry.fragments.forEach(fr => {
        if (!fr || !fr.key) return;
        if (['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性'].includes(fr.key) && fr.text) {
          cf.fields[fr.key] = String(fr.text);
        } else if ((fr.key === '驯养与用途' || fr.key === '互动与用途') && fr.text) {
          cf.fields['驯养与用途'] = String(fr.text);
        } else if (fr.key.startsWith('ability_') && (fr.name || fr.text)) {
          abFromFrags.push({ name: String(fr.name || ''), desc: String(fr.text || '') });
        } else if (fr.key.startsWith('drop_') && (fr.name || fr.text)) {
          drFromFrags.push({ name: String(fr.name || ''), desc: String(fr.text || '') });
        }
      });
      if (abFromFrags.length) cf.abilities = abFromFrags;
      if (drFromFrags.length) cf.drops = drFromFrags;
    }
    ['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性'].forEach(k => {
      if (fd[k] != null) cf.fields[k] = String(fd[k]);
    });
    if (fd['驯养与用途'] != null || fd['互动与用途'] != null) {
      cf.fields['驯养与用途'] = String(fd['驯养与用途'] != null ? fd['驯养与用途'] : fd['互动与用途']);
    }
    if (parsed.nested['能力'] && parsed.nested['能力'].length) {
      cf.abilities = parsed.nested['能力'].slice();
    }
    if (parsed.nested['材料价值'] && parsed.nested['材料价值'].length) {
      cf.drops = parsed.nested['材料价值'].slice();
    }
    const prefs = (entry.rule && (entry.rule.preferences || (entry.rule.ecologicalProfile && entry.rule.ecologicalProfile.preferences)))
      || (entry.ecologicalProfile && entry.ecologicalProfile.preferences) || null;
    if (prefs) {
      if (Array.isArray(prefs.safety)) { cf.safetyMin = clampNum(prefs.safety[0], 0, 100, 0); cf.safetyMax = clampNum(prefs.safety[1], 0, 100, 100); }
      if (Array.isArray(prefs.mana)) { cf.manaMin = clampNum(prefs.mana[0], 0, 100, 0); cf.manaMax = clampNum(prefs.mana[1], 0, 100, 100); }
      if (Array.isArray(prefs.intensity)) { cf.intensityMin = clampNum(prefs.intensity[0], 0, 100, 0); cf.intensityMax = clampNum(prefs.intensity[1], 0, 100, 100); }
    }
    if (entry.rule && entry.rule.sizeClass) cf.sizeClass = entry.rule.sizeClass;
    return cf;
  }

  function applyEntryToPhenologyDraft(entry) {
    const pf = ensurePhenologyDraft();
    if (!entry) return pf;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) pf.targetBook = srcBook;
    pf.name = entry.name || '';
    const parsed = parseSimpleYamlFields(entry.body || entry.content || '');
    const fd = Object.assign({}, parsed.fields, entry.fields || {});
    const valenceMap = { good: '好', neutral: '中', bad: '坏' };
    const severityMap = { trace: '极轻度', light: '轻度', moderate: '中度', severe: '剧烈', extreme: '极度剧烈' };
    const stageMap = { low: '低', mid: '中', high: '高' };
    if (fd['现象性质']) {
      pf.valence = fd['现象性质'];
    } else if (entry.rule && valenceMap[entry.rule.valence]) {
      pf.valence = valenceMap[entry.rule.valence];
    } else if (entry.category && ['好', '中', '坏'].includes(entry.category)) {
      pf.valence = entry.category;
    }
    if (fd['现象烈度']) {
      pf.severity = fd['现象烈度'];
    } else if (entry.rule && severityMap[entry.rule.severity]) {
      pf.severity = severityMap[entry.rule.severity];
    }
    if (fd['时令']) {
      pf.season = PHENO_SEASONS.find(s => fd['时令'].includes(s)) || pf.season;
    } else if (entry.rule && Array.isArray(entry.rule.seasons) && entry.rule.seasons.length === 1) {
      const sMap = ['初春', '盛夏', '金秋', '寒冬'];
      if (sMap[entry.rule.seasons[0]]) pf.season = sMap[entry.rule.seasons[0]];
    }
    if (fd['显现时机']) {
      const slotFound = PHENO_SLOTS.find(([, lbl]) => fd['显现时机'].includes(lbl) || (lbl === '生态失衡' && fd['显现时机'].includes('失衡')));
      if (slotFound) pf.slotLabel = slotFound[1];
      if (fd['显现时机'].includes('高')) pf.stage = '高';
      else if (fd['显现时机'].includes('中')) pf.stage = '中';
      else pf.stage = '低';
    } else if (entry.rule && Array.isArray(entry.rule.slotGates) && entry.rule.slotGates[0]) {
      const gate = entry.rule.slotGates[0];
      const slotFound = PHENO_SLOTS.find(([sid]) => sid === gate.slot);
      if (slotFound) pf.slotLabel = slotFound[1];
      if (stageMap[gate.stage]) pf.stage = stageMap[gate.stage];
    } else if (Array.isArray(entry.requirements) && entry.requirements[0]) {
      const req = entry.requirements[0];
      const slotFound = PHENO_SLOTS.find(([sid]) => sid === req.slot);
      if (slotFound) pf.slotLabel = slotFound[1];
      const minVal = Number(req.min || 0);
      pf.stage = minVal >= 88 ? '高' : (minVal >= 65 ? '中' : '低');
    }
    if (fd['景象']) pf.scene = fd['景象'];
    else if (entry.summary) pf.scene = entry.summary;
    if (fd['旅途钩子']) pf.hook = fd['旅途钩子'];
    const regIds = (entry.rule && Array.isArray(entry.rule.regions)) ? entry.rule.regions : [];
    if (!regIds.length) {
      pf.allRegions = true;
      pf.regionIds = [];
    } else {
      pf.allRegions = false;
      pf.regionIds = regIds.slice();
    }
    return pf;
  }

  function applyEntryToCustomDraft(domainId, entry, meta) {
    const xf = ensureCustomDomainDraft(domainId, meta);
    if (!entry) return xf;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) xf.targetBook = srcBook;
    xf.name = entry.name || '';
    const parsed = parseSimpleYamlFields(entry.body || entry.content || '');
    const srcFields = Object.assign({}, parsed.fields, entry.fields || {});
    ((meta && meta.fields) || []).forEach(fd => {
      if (srcFields[fd.key] != null) xf.fields[fd.key] = String(srcFields[fd.key]);
    });
    const ax = (entry.rule && entry.rule.axes) || (entry.rules && entry.rules.axes) || {};
    xf.tempMin = Array.isArray(ax.temp) ? clampNum(ax.temp[0], 0, 100, 0) : 0;
    xf.tempMax = Array.isArray(ax.temp) ? clampNum(ax.temp[1], 0, 100, 100) : 100;
    xf.moistMin = Array.isArray(ax.moist) ? clampNum(ax.moist[0], 0, 100, 0) : 0;
    xf.moistMax = Array.isArray(ax.moist) ? clampNum(ax.moist[1], 0, 100, 100) : 100;
    xf.magicMin = Array.isArray(ax.magic) ? clampNum(ax.magic[0], 0, 100, 0) : 0;
    xf.magicMax = Array.isArray(ax.magic) ? clampNum(ax.magic[1], 0, 100, 100) : 100;
    return xf;
  }

  function renderExportedJsonBlock() {
    const UI = getUI();
    if (!UI.devLastExportedJson) return '';
    return `<div class="aw-dev-export-box">
      <div class="aw-sec-label">最近导出的标准世界书 JSON</div>
      <textarea class="aw-dev-ta aw-dev-json-ta" readonly data-aw-dev-exported-json="1">${esc(UI.devLastExportedJson)}</textarea>
    </div>`;
  }

  function renderWorldbookTargetSection(form, rawBooks) {
    const books = (Array.isArray(rawBooks) ? rawBooks : []).filter(b => typeof b === 'string' && b && !b.includes('[object Promise]'));
    let fh = `<div class="aw-dev-row"><label>目标世界书（自由选择已有或新建，不绑定角色/对话）</label>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${form.bookMode === 'existing' ? 'aw-chip--on' : ''}" data-aw-dev="mode-existing" data-aw-dev-book-mode="existing">选择已有世界书</button>
        <button type="button" class="aw-chip ${form.bookMode === 'new' ? 'aw-chip--on' : ''}" data-aw-dev="mode-new" data-aw-dev-book-mode="new">+ 新建世界书</button>
      </div>`;
    if (form.bookMode === 'new') {
      fh += `<input type="text" class="aw-dev-inp" placeholder="输入新世界书名称…" value="${esc(form.newBookName || '')}" data-aw-dev-inp="newBookName">`;
    } else {
      fh += '<select class="aw-dev-sel" data-aw-dev-sel="targetBook">';
      if (!books.length) fh += '<option value="">(暂未发现已有世界书，可切到新建)</option>';
      books.forEach(b => { fh += `<option value="${esc(b)}" ${form.targetBook === b ? 'selected' : ''}>${esc(b)}</option>`; });
      fh += '</select>';
    }
    fh += `<label style="display:flex;align-items:center;gap:5px;font-weight:500;cursor:pointer"><input type="checkbox" ${form.bindGlobal ? 'checked' : ''} data-aw-dev="bind-global"> 保存后顺便挂载为全局启用（不勾则仅静默写入书库）</label></div>`;
    return fh;
  }

  function renderDevPreviewOnly(previewEl, f) {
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
        const evalSig = JSON.stringify([
          effectiveEvalName, f.tier, f.allRegions, f.regionIds, f.monthsText, f.periodId, f.weatherPremise, f.rule,
          UI.snapshot?.seed, UI.snapshot?.location?.raw, UI.snapshot?.time?.totalSlots, cat?.all?.length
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
      <b style="font-size:12px">实时图鉴预览（${esc(CODEX_THEMES.find(x => x[0] === UI.codexTheme)?.[1] || '手札')}）</b>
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
    html += renderExportedJsonBlock();
    previewEl.innerHTML = html;

    const prevImg = previewEl.querySelector('.aw-codex-img');
    if (prevImg) {
      prevImg.onerror = () => {
        if (prevImg.parentElement) prevImg.parentElement.style.display = 'none';
      };
    }

    const copyRaw = previewEl.querySelector('[data-aw-dev="copy-raw"]');
    if (copyRaw) {
      copyRaw.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(rawContent);
          f.statusMsg = '已复制标准条目原文到剪贴板';
        } catch (e) { f.statusMsg = '请手动选中下方原文复制'; }
        const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
        if (stEl) stEl.textContent = f.statusMsg;
      };
    }
    const copyGuide = previewEl.querySelector('[data-aw-dev="copy-guide"]');
    if (copyGuide) {
      copyGuide.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(getGuideText());
          f.statusMsg = '已复制《二创天象兼容格式规范》到剪贴板';
        } catch (e) { f.statusMsg = '已生成二创规范'; }
        const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
        if (stEl) stEl.textContent = f.statusMsg;
      };
    }
  }

  function renderCreaturePreview(previewEl, cf) {
    if (!previewEl) return;
    const UI = getUI();
    const opts = getOpts();
    const payload = buildCreaturePayload(cf, true);
    const preview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry('creature', payload) : { title: payload.comment, content: payload.content };
    const masked = Boolean(UI.devCreatureMaskPreview);

    let radarHtml = '';
    if (opts.api?.authoring?.evaluateDraftLive) {
      try {
        const live = opts.api.authoring.evaluateDraftLive('creature', payload);
        const r = live && live.radar;
        if (r && r.axes) {
          const dims = [
            { label: '生境安全', current: r.axes.safety?.current ?? 50, min: r.axes.safety?.min ?? 0, max: r.axes.safety?.max ?? 100, ok: r.axes.safety?.ok !== false },
            { label: '魔力浓度', current: r.axes.mana?.current ?? 50, min: r.axes.mana?.min ?? 0, max: r.axes.mana?.max ?? 100, ok: r.axes.mana?.ok !== false },
            { label: '气候剧烈', current: r.axes.intensity?.current ?? 50, min: r.axes.intensity?.min ?? 0, max: r.axes.intensity?.max ?? 100, ok: r.axes.intensity?.ok !== false }
          ];
          radarHtml = renderNDimViewHtml({
            renderer: 'polygon-radar',
            theme: UI.codexTheme || 'journal',
            panelAttrs: 'data-aw-dev-live-radar="creature"',
            vertexOrder: [0, 2, 1],
            formula: `生态契合 ${r.fit}% · 池权重 ${Number(r.weight || 0).toFixed(2)}（${(r.environment && r.environment.regionName) || '当前区域'}）`,
            dimensions: dims,
            gates: r.gates || [],
            colorGates: true,
            tips: r.tips || []
          });
        }
      } catch (e) {
        radarHtml = `<div class="aw-note-muted">生态雷达推演失败：${esc(e && e.message)}</div>`;
      }
    }

    const cleanImg = String(cf.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    const imgHtml = /^https?:\/\/[^\s"'<>]+$/i.test(cleanImg)
      ? (masked
        ? `<div class="aw-codex-img-wrap aw-codex-img-wrap--creature aw-codex-img-wrap--silhouette" style="margin-top:6px"><img class="aw-codex-img aw-codex-img--contain aw-codex-img--silhouette" src="${esc(cleanImg)}" alt="" aria-hidden="true" loading="lazy"><div class="aw-note-muted" style="text-align:center;padding:3px 6px">首遇遮罩态 · 尚未收录轮廓剪影</div></div>`
        : `<div class="aw-codex-img-wrap aw-codex-img-wrap--creature" style="margin-top:6px"><img class="aw-codex-img aw-codex-img--contain" src="${esc(cleanImg)}" alt="${esc(cf.name || '魔物配图')}" loading="lazy"></div>`)
      : '';

    const maskVal = (val, placeholder) => masked ? `<span class="aw-dev-masked">${esc(placeholder || '???（首遇未解锁）')}</span>` : esc(val || '（未填）');
    const abHtml = (cf.abilities || []).filter(a => a && (a.name || a.desc)).map((a, i) =>
      masked
        ? `<li><span class="aw-dev-masked">ability_${i}: ???</span></li>`
        : `<li><b>${esc(a.name || `能力${i + 1}`)}</b>：${esc(a.desc || '')}</li>`
    ).join('');
    const drHtml = (cf.drops || []).filter(d => d && (d.name || d.desc)).map((d, i) =>
      masked
        ? `<li><span class="aw-dev-masked">drop_${i}: ???</span></li>`
        : `<li><b>${esc(d.name || `材料${i + 1}`)}</b>：${esc(d.desc || '')}</li>`
    ).join('');

    previewEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <b style="font-size:12px">魔物生态沙盘与双态图鉴预览</b>
        <button type="button" class="aw-chip ${masked ? 'aw-chip--on' : ''}" data-aw-dev-c-mask-toggle="1">${masked ? '🔒 首遇近距遮罩态（点此切全解锁）' : '🔓 全解锁态（点此预览首遇遮罩）'}</button>
      </div>
      ${radarHtml}
      <div class="aw-lore-sec aw-codex-reader--${esc(UI.codexTheme || 'journal')}" style="border-style:solid">
        <div class="aw-card-title"><span>🐾 ${esc(cf.name || '未命名魔物')}</span><span class="aw-tag-pill">${esc(cf.category)}</span><span class="aw-tag-pill">${esc(cf.lifeLevel)}</span><span class="aw-tag-pill">${esc(cf.rarity)}</span></div>
        ${imgHtml}
        <div class="aw-dev-preview-kv">
          <div><b>外形：</b>${esc(cf.fields['外形'] || '（未填）')}</div>
          <div><b>体型：</b>${esc(cf.fields['体型'] || '（未填）')} (${esc(cf.sizeClass)})</div>
          <div><b>栖息地：</b>${esc(cf.fields['栖息地'] || '（按大区与地貌自动拼合）')}</div>
          <div><b>核心定义：</b>${maskVal(cf.fields['核心定义'])}</div>
          <div><b>生命本质：</b>${maskVal(cf.fields['生命本质'])}</div>
          <div><b>生态与习性：</b>${maskVal(cf.fields['生态与习性'])}</div>
          <div><b>驯养与用途：</b>${maskVal(cf.fields['驯养与用途'])}</div>
          ${abHtml ? `<div><b>能力：</b><ul class="aw-dev-mini-ul">${abHtml}</ul></div>` : ''}
          ${drHtml ? `<div><b>材料价值：</b><ul class="aw-dev-mini-ul">${drHtml}</ul></div>` : ''}
        </div>
      </div>
      <div><div class="aw-sec-label">即将写入世界书的标准原文（标题: ${esc(preview.title || payload.comment)}）</div><div class="aw-dev-raw">${esc(preview.content || payload.content)}</div></div>
      ${renderExportedJsonBlock()}
    `;

    const img = previewEl.querySelector('.aw-codex-img');
    if (img) {
      img.onerror = () => { if (img.parentElement) img.parentElement.style.display = 'none'; };
    }
    const maskBtn = previewEl.querySelector('[data-aw-dev-c-mask-toggle="1"]');
    if (maskBtn) {
      maskBtn.onclick = ev => {
        ev.stopPropagation();
        UI.devCreatureMaskPreview = !UI.devCreatureMaskPreview;
        renderCreaturePreview(previewEl, cf);
      };
    }
  }

  function renderPhenologyPreview(previewEl, pf, onlyDynamic) {
    if (!previewEl) return;
    const UI = getUI();
    const opts = getOpts();
    if (!UI.devPhenoSimSlots) {
      UI.devPhenoSimSlots = { heat: 52, cold: 30, drought: 25, mana: 55, imbalance: 20 };
    }
    const slots = UI.devPhenoSimSlots;
    const payload = buildPhenologyPayload(pf, true);
    const preview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry('phenology', payload) : { title: payload.comment, content: '' };

    let live = null;
    if (opts.api?.authoring?.evaluateDraftLive) {
      try {
        live = opts.api.authoring.evaluateDraftLive('phenology', payload, { slots });
      } catch (e) { live = null; }
    }

    const reqSlots = new Set(((live && live.requirements) || []).map(r => r.slot));
    const gaugeDims = PHENO_SLOTS.map(([id, label]) => {
      const rawV = clampNum(slots[id], 0, 120, 0);
      return {
        id,
        label,
        value: Math.min(100, rawV),
        threshold: 88,
        focused: reqSlots.has(id),
        color: rawV >= 88 ? '#b91c1c' : (rawV >= 65 ? '#d97706' : (rawV >= 45 ? '#2f6f4e' : '#64748b')),
        trend: rawV >= 88 ? '宣泄' : (rawV >= 65 ? '盈盛' : (rawV >= 45 ? '初显' : '静默'))
      };
    });

    const gaugesHtml = renderNDimViewHtml({
      renderer: 'vertical-gauges',
      theme: UI.codexTheme || 'journal',
      panelAttrs: 'data-aw-dev-live-radar="phenology"',
      title: '◎ 现象五槽蓄压推演（45 初显 · 65 盈盛 · 88 宣泄红线）',
      dimensions: gaugeDims,
      cue: (live && live.cue) || ''
    });

    const isActive = Boolean(live && live.active);
    const reqsHtml = ((live && live.requirements) || []).map(req => {
      const slotName = (PHENO_SLOTS.find(x => x[0] === req.slot) || [req.slot, req.slot])[1];
      const maxStr = req.max === Infinity ? '120+' : String(req.max);
      return `<span class="aw-lore-chip" style="color:${req.met ? '#2f6f4e' : '#b45309'}">${req.met ? '✓' : '✕'} ${esc(slotName)} ${req.value} ∈ [${req.min}..${maxStr})</span>`;
    }).join('');

    const topHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <b style="font-size:12px">现象五槽实时激活沙盘</b>
        <span class="aw-dev-active-badge ${isActive ? 'is-active' : ''}" data-aw-dev-pheno-active="${isActive ? '1' : '0'}">${isActive ? '✓ 当前槽位下已亮起激活' : '○ 当前槽位未达触发门槛'}</span>
      </div>
      ${gaugesHtml}
    `;

    const bottomHtml = `
      ${live ? `<div class="aw-lore-sec" style="border-style:solid;padding:7px 9px;font-size:11px;margin-bottom:8px">
        <div class="aw-chip-row" style="margin-bottom:5px">${reqsHtml}</div>
        <div class="aw-note-muted">基础权重：<b>${esc(String(live.baseWeight ?? ''))}</b> ｜ 产出标签：<b>${esc((live.worldTags || []).join(', '))}</b> ｜ 环境契合：<b>${live.siteMatches ? '✓ 满足' : '✕ 未满'}</b></div>
        <div style="margin-top:4px"><b>提示词预览：</b>${esc(live.cue || '')}</div>
      </div>` : ''}
      <div><div class="aw-sec-label">即将写入世界书的标准原文（标题: ${esc(preview.title || payload.comment)}）</div><div class="aw-dev-raw">${esc(preview.content || '')}</div></div>
      ${renderExportedJsonBlock()}
    `;

    const topZone = onlyDynamic && previewEl.querySelector ? previewEl.querySelector('[data-aw-dev-pheno-top="1"]') : null;
    const bottomZone = onlyDynamic && previewEl.querySelector ? previewEl.querySelector('[data-aw-dev-pheno-bottom="1"]') : null;
    if (topZone && bottomZone) {
      topZone.innerHTML = topHtml;
      bottomZone.innerHTML = bottomHtml;
      return;
    }

    const simSlidersHtml = PHENO_SLOTS.map(([id, label]) => {
      const v = clampNum(slots[id], 0, 120, 0);
      return `<div class="aw-dev-sim-row">
        <span>${esc(label)}</span>
        <input type="range" class="aw-slider" min="0" max="120" value="${v}" data-aw-dev-sim-slot="${id}">
        <b class="aw-dev-sim-val" data-aw-dev-sim-val="${id}">${v}</b>
      </div>`;
    }).join('');

    previewEl.innerHTML = `
      <div data-aw-dev-pheno-top="1">${topHtml}</div>
      <div class="aw-dev-sim-box">
        <div class="aw-sec-label" style="margin-bottom:2px">模拟调节五槽蓄压值（拖动滑块实时验算）</div>
        ${simSlidersHtml}
      </div>
      <div data-aw-dev-pheno-bottom="1">${bottomHtml}</div>
    `;

    previewEl.querySelectorAll('[data-aw-dev-sim-slot]').forEach(inp => {
      inp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = inp.getAttribute('data-aw-dev-sim-slot');
        if (k) {
          const nextV = clampNum(inp.value, 0, 120, 0);
          UI.devPhenoSimSlots[k] = nextV;
          const valEl = previewEl.querySelector(`[data-aw-dev-sim-val="${k}"]`);
          if (valEl) valEl.textContent = String(nextV);
          renderPhenologyPreview(previewEl, pf, true);
        }
      };
    });
  }

  function renderManifestPreview(previewEl, mf) {
    if (!previewEl) return;
    const clean = buildCleanManifest(mf);
    const idOk = /^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id);
    const entryTitle = `[DLC][系统定义][${clean.label}]`;
    const rawContent = `<%# astaria-domain-manifest:v1\n${JSON.stringify(clean, null, 2)}\n%>`;
    const sampleVals = Object.fromEntries(clean.fields.map(fd => [fd.key, fd.type === 'select' ? ((fd.options || [])[0] || '') : '']));

    previewEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <b style="font-size:12px">第 0 号元词条实时预览</b>
        <span class="aw-tag-pill ${idOk ? '' : 'aw-tag-pill--warn'}">${idOk ? `✓ 域ID合法: ${esc(clean.id)}` : '✕ 域ID须以 custom_ 开头'}</span>
      </div>
      <div class="aw-dev-guard-card">
        <div style="font-weight:700;margin-bottom:3px">🛡 有边界开放 · 四道 Prompt 硬护栏说明</div>
        <ul class="aw-dev-mini-ul">
          <li><b>共享唯一扩展汇总槽</b>：所有自建域仅汇入 <code>[DLC][扩展][前端自定义域汇总注入]</code>，不污染主天象/魔物/现象槽位。</li>
          <li><b>单域硬上限 &lt;= 200 Tokens</b>：超出部分在引擎汇编层自动截断，防止单域刷屏。</li>
          <li><b>全部自建域汇总 &lt;= 450 Tokens 熔断</b>：全局总预算硬熔断，守护上下文窗口。</li>
          <li><b>纯底盘留白总闸统管</b>：所有自建域默认 <code>skipSamplingInPureChassis: true</code>，纯底盘模式下自动静默。</li>
        </ul>
      </div>
      <div class="aw-lore-sec" style="border-style:solid;padding:8px 10px">
        <div class="aw-sec-label">生成的词条表单预览（${esc(clean.tabIcon)} ${esc(clean.label)}二创）</div>
        <div style="pointer-events:none;opacity:0.88">${renderSchemaForm(clean.fields, sampleVals)}</div>
      </div>
      <div><div class="aw-sec-label">即将写入世界书的 uid: 0 元词条（标题: ${esc(entryTitle)}）</div><div class="aw-dev-raw">${esc(rawContent)}</div></div>
      ${renderExportedJsonBlock()}
    `;
  }

  function renderCustomDomainPreview(previewEl, domainId, xf, meta) {
    if (!previewEl) return;
    const UI = getUI();
    const opts = getOpts();
    const payload = buildCustomDomainPayload(domainId, xf, meta, true);
    const preview = opts.api?.authoring?.previewEntry
      ? opts.api.authoring.previewEntry(domainId, payload)
      : { title: payload.comment, content: '' };

    const fieldsHtml = ((meta && meta.fields) || []).map(fd =>
      `<div><b>${esc(fd.label || fd.key)}：</b>${esc(xf.fields[fd.key] || '（未填）')}</div>`
    ).join('');

    previewEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <b style="font-size:12px">${esc((meta && meta.tabIcon) || '🧩')} ${esc((meta && meta.label) || domainId)} 词条实时预览</b>
        <span class="aw-tag-pill">${esc(domainId)}</span>
      </div>
      <div class="aw-lore-sec aw-codex-reader--${esc(UI.codexTheme || 'journal')}" style="border-style:solid">
        <div class="aw-card-title"><span>${esc((meta && meta.tabIcon) || '🧩')} ${esc(xf.name || '未命名词条')}</span></div>
        <div class="aw-dev-preview-kv">${fieldsHtml}</div>
      </div>
      <div><div class="aw-sec-label">即将写入世界书的标准原文（标题: ${esc(preview.title || payload.comment)}）</div><div class="aw-dev-raw">${esc(preview.content || '')}</div></div>
      ${renderExportedJsonBlock()}
    `;
  }

  function listCatalogEntriesForDomain(domainId) {
    const opts = getOpts();
    const domains = opts.api && opts.api.domains;
    if (domainId === 'weather') {
      const cat = (domains && domains.getCatalog && domains.getCatalog('weather'))
        || (typeof opts.getCatalog === 'function' ? opts.getCatalog() : null);
      return (cat && (cat.enabled || cat.all)) || [];
    }
    if (domainId === 'creature') {
      const ev = domains && domains.getEvaluatedState && domains.getEvaluatedState('creature');
      if (ev && Array.isArray(ev.entries) && ev.entries.length) return ev.entries;
      const cat = domains && domains.getCatalog && domains.getCatalog('creature');
      if (cat && (cat.entries || cat.all)) return cat.entries || cat.all;
      const st = typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null;
      return (st && st.entries) || [];
    }
    if (domainId === 'phenology') {
      const ev = (domains && domains.getEvaluatedState && domains.getEvaluatedState('phenology'))
        || (typeof opts.getPhenology === 'function' ? opts.getPhenology() : null);
      if (ev && Array.isArray(ev.entries) && ev.entries.length) return ev.entries;
      const cat = domains && domains.getCatalog && domains.getCatalog('phenology');
      return (cat && cat.all) || [];
    }
    if (domainId === '__manifest__') {
      const list = (domains && domains.list && domains.list()) || [];
      return list.filter(d => d && typeof d.id === 'string' && d.id.startsWith('custom_')).map(d => {
        const m = opts.api?.authoring?.getDomainMeta?.(d.id) || {};
        return { name: `${m.label || d.label || d.id} (${d.id})`, _manifest: m };
      });
    }
    if (typeof domainId === 'string' && domainId.startsWith('custom_')) {
      const cat = domains && domains.getCatalog && domains.getCatalog(domainId);
      return (cat && cat.all) || [];
    }
    return [];
  }

  function syncSavedEntryToCodex(domainId, entryName) {
    const UI = getUI();
    const clean = String(entryName || '').trim();
    if (!clean) return;
    if (domainId === 'weather') {
      UI.codexSelectedName = clean;
    } else if (domainId === 'creature') {
      if (UI.creatureCodex) UI.creatureCodex.selected = clean;
    } else if (domainId === 'phenology') {
      UI.phenologySelectedId = clean;
    }
    if (c.pageRegistry && typeof c.pageRegistry.getPageState === 'function') {
      const st = c.pageRegistry.getPageState(domainId);
      if (st) st.selectedId = clean;
    }
    if (UI.codexModal) {
      UI.codexModal._awKey = null;
      if (UI.codexModal._awShell) {
        UI.codexModal._awShell.creatureBodyHtml = null;
        UI.codexModal._awShell.creatureSetupKey = null;
      }
    }
  }

  function openAndLoadEntry(domainId, entryOrId) {
    if (!isDevEditionAvailable()) return false;
    const UI = getUI();
    const opts = getOpts();
    const targetDomain = domainId === 'phenomena' ? 'phenology' : String(domainId || UI.codexDomain || 'weather');
    UI.devActiveDomain = targetDomain;
    UI.codexStyleMenuOpen = false;

    const list = listCatalogEntriesForDomain(targetDomain);
    let targetEntry = null;
    if (entryOrId && typeof entryOrId === 'object') {
      const key = String(entryOrId.id || entryOrId.codexId || entryOrId.name || '');
      const matched = list.find(en =>
        en && (en === entryOrId || en.id === key || en.codexId === key || en.name === entryOrId.name)
      );
      targetEntry = matched ? Object.assign({}, matched, entryOrId) : entryOrId;
    } else if (entryOrId != null && String(entryOrId)) {
      const key = String(entryOrId);
      targetEntry = list.find(en =>
        en && (en.id === key || en.codexId === key || en.name === key || `phenology:${en.name}` === key)
      ) || null;
    }

    if (targetEntry) {
      UI._devLoadedEntryKey = String(targetEntry.id || targetEntry.codexId || targetEntry.name || '');
      if (targetDomain === 'weather') {
        applyEntryToDevDraft(targetEntry);
        ensureDevDraft().statusMsg = `✓ 已载入天象「${targetEntry.name}」`;
      } else if (targetDomain === 'creature') {
        applyEntryToCreatureDraft(targetEntry);
        ensureCreatureDraft().statusMsg = `✓ 已载入魔物「${targetEntry.name}」`;
      } else if (targetDomain === 'phenology') {
        applyEntryToPhenologyDraft(targetEntry);
        ensurePhenologyDraft().statusMsg = `✓ 已载入现象「${targetEntry.name}」`;
      } else if (targetDomain.startsWith('custom_')) {
        let meta = {};
        try { meta = opts.api?.authoring?.getDomainMeta?.(targetDomain) || {}; } catch (e) { meta = {}; }
        applyEntryToCustomDraft(targetDomain, targetEntry, meta);
        ensureCustomDomainDraft(targetDomain, meta).statusMsg = `✓ 已载入词条「${targetEntry.name}」`;
      }
    }

    UI._devForceRebuildNext = true;
    const { COVENANT_CLAUSES: covClauses } = getAuthoringMeta();
    if (isPlayerEdition() && !UI.covenantSigned) {
      UI._covChecks = (covClauses || []).map(() => false);
      if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
        c.pageRegistry.pushSubview('covenant');
      } else {
        UI.codexCovenantOpen = true;
      }
    } else if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
      c.pageRegistry.pushSubview('devStudio');
    } else {
      UI.codexDevOpen = true;
    }
    triggerRender(true);
    return true;
  }

  function playCurtainReveal(cm, onDone) {
    const UI = getUI();
    const doc = UI.doc || (cm && cm.ownerDocument);
    if (!cm || !doc) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    const prev = cm.querySelector('.aw-curtain-stage');
    if (prev && typeof prev.remove === 'function') prev.remove();

    const stage = doc.createElement('div');
    stage.setAttribute('class', 'aw-curtain-stage');
    stage.innerHTML = `
      <div class="aw-curtain-panel aw-curtain-left"></div>
      <div class="aw-curtain-panel aw-curtain-right"></div>
      <div class="aw-curtain-msg">
        <div>“${esc(AUTHOR_DEDICATION.line1)}”<br>“${esc(AUTHOR_DEDICATION.line2)}”</div>
        <div style="margin-top:8px;font-size:12px;letter-spacing:1.2px;color:#fde68a;opacity:0.92">—— ${esc(AUTHOR_DEDICATION.author || '蛋黄鸟派')}</div>
        <div class="aw-curtain-skip" data-aw-curtain-skip="1">轻点此处即可步入舞台 ✦</div>
      </div>
    `;
    cm.appendChild(stage);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      stage.style.opacity = '0';
      setTimeout(() => {
        if (typeof stage.remove === 'function') stage.remove();
        if (typeof onDone === 'function') onDone();
      }, 280);
    };

    setTimeout(() => {
      if (stage.classList && typeof stage.classList.add === 'function') {
        stage.classList.add('aw-curtain-stage--open');
      } else {
        stage.className = 'aw-curtain-stage aw-curtain-stage--open';
      }
    }, 30);

    stage.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      finish();
    };
  }

  function renderDevStudioPane(modalOrShell, maybeShell, renderOpts) {
    const shell = maybeShell || modalOrShell;
    if (!shell || !isDevEditionAvailable()) return;
    const UI = getUI();
    const host = getHost();
    const opts = getOpts();
    const { DEV_TIER_META: tierMeta, COVENANT_CLAUSES: covClauses, createDefaultDevForm: createForm } = getAuthoringMeta();

    const rawBooks = Array.isArray(UI._devBooksCache) && UI._devBooksCache.length
      ? UI._devBooksCache
      : listAvailableWorldbooks(host);
    const books = (Array.isArray(rawBooks) ? rawBooks : []).filter(b => typeof b === 'string' && b && b !== '[object Promise]');

    const customDomains = ((opts.api && opts.api.domains && opts.api.domains.list && opts.api.domains.list()) || [])
      .filter(d => d && typeof d.id === 'string' && d.id.startsWith('custom_'));

    const builtinDomains = new Set(['weather', 'creature', 'phenology', '__manifest__']);
    let activeDomain = getActiveDomain();
    if (!builtinDomains.has(activeDomain) && !customDomains.some(d => d.id === activeDomain)) {
      activeDomain = 'weather';
      UI.devActiveDomain = 'weather';
    }

    const studioShellSig = `${activeDomain}|${Boolean(UI.devImportOpen)}|${customDomains.map(d => `${d.id}:${d.label || ''}`).join(',')}|${UI.codexTheme || 'journal'}`;
    const existingFormEl = shell.bodyDiv && shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-dev-form') : null;
    const existingPreviewEl = shell.bodyDiv && shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-dev-preview') : null;
    const forceStudioRebuild = Boolean(UI._devForceRebuildNext);
    if (forceStudioRebuild) UI._devForceRebuildNext = false;
    if (!forceStudioRebuild && renderOpts && renderOpts.fromPageRender && existingFormEl && existingPreviewEl && shell.bodyDiv._awStudioShellSig === studioShellSig) {
      const envSig = `${UI.snapshot?.seed || ''}|${UI.snapshot?.location?.raw || ''}|${UI.snapshot?.time?.totalSlots || ''}`;
      if (shell.bodyDiv._awStudioEnvSig !== envSig) {
        shell.bodyDiv._awStudioEnvSig = envSig;
        if (activeDomain === 'weather') renderDevPreviewOnly(existingPreviewEl, ensureDevDraft());
        else if (activeDomain === 'creature') renderCreaturePreview(existingPreviewEl, ensureCreatureDraft());
        else if (activeDomain === 'phenology') renderPhenologyPreview(existingPreviewEl, ensurePhenologyDraft());
      }
      return;
    }

    const savedFormScroll = existingFormEl ? (Number(existingFormEl.scrollTop) || 0) : (Number(UI._devFormScrollTop) || 0);
    const savedPreviewScroll = existingPreviewEl ? (Number(existingPreviewEl.scrollTop) || 0) : (Number(UI._devPreviewScrollTop) || 0);
    const savedBodyScroll = shell.bodyDiv ? (Number(shell.bodyDiv.scrollTop) || 0) : 0;

    shell.bodyDiv._awStudioShellSig = studioShellSig;
    shell.bodyDiv._awStudioEnvSig = `${UI.snapshot?.seed || ''}|${UI.snapshot?.location?.raw || ''}|${UI.snapshot?.time?.totalSlots || ''}`;
    shell.bodyDiv.setAttribute('class', 'aw-dev-shell');
    shell.bodyDiv.setAttribute('data-aw-codex-body', '1');
    shell.bodyDiv.innerHTML = '';

    const doc = UI.doc || (shell.bodyDiv && shell.bodyDiv.ownerDocument);

    // 1. Topbar: domain tabs + 3-way JSON toolbar
    const topbarDiv = doc.createElement('div');
    topbarDiv.setAttribute('class', 'aw-dev-topbar');

    const loadEntries = listCatalogEntriesForDomain(activeDomain);
    const activeDraftName = activeDomain === 'weather'
      ? (UI.devForm && UI.devForm.name)
      : (activeDomain === 'creature'
        ? (UI.devCreatureForm && UI.devCreatureForm.name)
        : (activeDomain === 'phenology'
          ? (UI.devPhenologyForm && UI.devPhenologyForm.name)
          : (UI.devCustomForms && UI.devCustomForms[activeDomain] && UI.devCustomForms[activeDomain].name))) || '';
    const loadOptsHtml = `<option value="">从现有图鉴词条载入回填 ▾</option>` +
      loadEntries.map((en, idx) => {
        const isSel = Boolean(
          (activeDraftName && en.name === activeDraftName) ||
          (UI._devLoadedEntryKey && (en.id === UI._devLoadedEntryKey || en.codexId === UI._devLoadedEntryKey || en.name === UI._devLoadedEntryKey))
        );
        return `<option value="${idx}"${isSel ? ' selected' : ''}>${esc(en.name || en.id || `#${idx}`)}</option>`;
      }).join('');

    const customTabsHtml = customDomains.map(d => {
      let meta = {};
      try { meta = opts.api?.authoring?.getDomainMeta?.(d.id) || {}; } catch (e) { meta = {}; }
      const icon = meta.tabIcon || '🧩';
      const lbl = meta.label || d.label || d.id;
      return `<button type="button" class="aw-chip ${activeDomain === d.id ? 'aw-chip--on' : ''}" data-aw-dev-domain="${esc(d.id)}">${esc(icon)} ${esc(lbl)}二创</button>`;
    }).join('');

    topbarDiv.innerHTML = `
      <div class="aw-dev-domain-tabs">
        <button type="button" class="aw-chip ${activeDomain === 'weather' ? 'aw-chip--on' : ''}" data-aw-dev-domain="weather">☀ 天象二创</button>
        <button type="button" class="aw-chip ${activeDomain === 'creature' ? 'aw-chip--on' : ''}" data-aw-dev-domain="creature">🐾 魔物二创</button>
        <button type="button" class="aw-chip ${activeDomain === 'phenology' ? 'aw-chip--on' : ''}" data-aw-dev-domain="phenology">🌾 现象二创</button>
        ${customTabsHtml}
        <button type="button" class="aw-chip ${activeDomain === '__manifest__' ? 'aw-chip--on' : ''}" data-aw-dev-domain="__manifest__">＋ 新建/管理图鉴域</button>
      </div>
      <div class="aw-dev-json-bar">
        <select class="aw-dev-sel aw-dev-load-sel" data-aw-dev-load-entry="1">${loadOptsHtml}</select>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-export-json="1">📤 一键导出标准世界书 .json</button>
        <button type="button" class="aw-btn aw-btn--mini ${UI.devImportOpen ? 'aw-btn--active' : ''}" data-aw-dev-import-toggle="1">📥 导入世界书 JSON 回填</button>
      </div>
      ${UI.devImportOpen ? `<div class="aw-dev-import-panel">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <input type="file" accept=".json" data-aw-dev-import-file="1" style="font-size:10.5px">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-import-apply="1">解析并回填表单</button>
        </div>
        <textarea class="aw-dev-ta" data-aw-dev-import-text="1" placeholder="粘贴标准 SillyTavern 世界书 JSON 或单条内容...">${esc(UI.devImportText || '')}</textarea>
      </div>` : ''}
    `;

    const wrapDiv = doc.createElement('div');
    wrapDiv.setAttribute('class', 'aw-dev-wrap');
    const formDiv = doc.createElement('div');
    formDiv.setAttribute('class', 'aw-dev-form');
    const previewDiv = doc.createElement('div');
    previewDiv.setAttribute('class', 'aw-dev-preview');

    wrapDiv.appendChild(formDiv);
    wrapDiv.appendChild(previewDiv);
    shell.bodyDiv.appendChild(topbarDiv);
    shell.bodyDiv.appendChild(wrapDiv);

    const restoreStudioScroll = () => {
      if (savedFormScroll > 0) formDiv.scrollTop = savedFormScroll;
      if (savedPreviewScroll > 0) previewDiv.scrollTop = savedPreviewScroll;
      if (savedBodyScroll > 0) shell.bodyDiv.scrollTop = savedBodyScroll;
    };
    formDiv.addEventListener('scroll', () => { UI._devFormScrollTop = formDiv.scrollTop; }, { passive: true });
    previewDiv.addEventListener('scroll', () => { UI._devPreviewScrollTop = previewDiv.scrollTop; }, { passive: true });

    const setActiveStatus = msg => {
      if (activeDomain === 'weather') ensureDevDraft().statusMsg = msg;
      else if (activeDomain === 'creature') ensureCreatureDraft().statusMsg = msg;
      else if (activeDomain === 'phenology') ensurePhenologyDraft().statusMsg = msg;
      else if (activeDomain === '__manifest__') ensureManifestDraft().statusMsg = msg;
      else if (activeDomain.startsWith('custom_')) {
        let m = {};
        try { m = opts.api?.authoring?.getDomainMeta?.(activeDomain) || {}; } catch (e) { m = {}; }
        ensureCustomDomainDraft(activeDomain, m).statusMsg = msg;
      }
      const stEl = formDiv.querySelector('[data-aw-dev-status]');
      if (stEl) stEl.textContent = msg;
    };

    // Bind topbar events
    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt => {
      topbarDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
      formDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    });

    topbarDiv.querySelectorAll('[data-aw-dev-domain]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const nextDomain = btn.getAttribute('data-aw-dev-domain');
        if (nextDomain) {
          UI.devActiveDomain = nextDomain;
          renderDevStudioPane(modalOrShell, maybeShell);
        }
      };
    });

    const loadSel = topbarDiv.querySelector('[data-aw-dev-load-entry="1"]');
    if (loadSel) {
      loadSel.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const idx = Number(loadSel.value);
        if (!Number.isFinite(idx) || idx < 0 || idx >= loadEntries.length) return;
        const entry = loadEntries[idx];
        if (activeDomain === 'weather') {
          applyEntryToDevDraft(entry);
          ensureDevDraft().statusMsg = `✓ 已载入天象「${entry.name}」`;
        } else if (activeDomain === 'creature') {
          applyEntryToCreatureDraft(entry);
          ensureCreatureDraft().statusMsg = `✓ 已载入魔物「${entry.name}」`;
        } else if (activeDomain === 'phenology') {
          applyEntryToPhenologyDraft(entry);
          ensurePhenologyDraft().statusMsg = `✓ 已载入现象「${entry.name}」`;
        } else if (activeDomain === '__manifest__' && entry._manifest) {
          const mf = ensureManifestDraft();
          Object.assign(mf, entry._manifest, { statusMsg: `✓ 已载入域定义「${entry._manifest.label || entry._manifest.id}」` });
        } else if (activeDomain.startsWith('custom_')) {
          let meta = {};
          try { meta = opts.api?.authoring?.getDomainMeta?.(activeDomain) || {}; } catch (e) { meta = {}; }
          applyEntryToCustomDraft(activeDomain, entry, meta);
          ensureCustomDomainDraft(activeDomain, meta).statusMsg = `✓ 已载入词条「${entry.name}」`;
        }
        renderDevStudioPane(modalOrShell, maybeShell);
      };
    }

    const exportBtn = topbarDiv.querySelector('[data-aw-dev-export-json="1"]');
    if (exportBtn) {
      exportBtn.onclick = ev => {
        ev.stopPropagation();
        if (!opts.api?.authoring?.exportWorldbook) {
          setActiveStatus('当前环境缺少 exportWorldbook 接口');
          return;
        }
        try {
          let wbObj;
          let fileName = 'astaria-worldbook';
          if (activeDomain === 'weather') {
            const f = ensureDevDraft();
            syncWeatherFormRule(f);
            wbObj = opts.api.authoring.exportWorldbook('weather', [f], null);
            fileName = f.name || f.newBookName || 'astaria-weather';
          } else if (activeDomain === 'creature') {
            const cf = ensureCreatureDraft();
            wbObj = opts.api.authoring.exportWorldbook('creature', [buildCreaturePayload(cf, true)], null);
            fileName = cf.name || cf.newBookName || 'astaria-creature';
          } else if (activeDomain === 'phenology') {
            const pf = ensurePhenologyDraft();
            wbObj = opts.api.authoring.exportWorldbook('phenology', [buildPhenologyPayload(pf, true)], null);
            fileName = pf.name || pf.newBookName || 'astaria-phenology';
          } else if (activeDomain === '__manifest__') {
            const mf = ensureManifestDraft();
            const clean = buildCleanManifest(mf);
            wbObj = opts.api.authoring.exportWorldbook('weather', [], clean);
            fileName = clean.id || 'astaria-domain-manifest';
          } else {
            let meta = null;
            try { meta = opts.api.authoring.getDomainMeta(activeDomain); } catch (e) { meta = null; }
            const xf = ensureCustomDomainDraft(activeDomain, meta);
            wbObj = opts.api.authoring.exportWorldbook(activeDomain, [buildCustomDomainPayload(activeDomain, xf, meta, true)], meta);
            fileName = xf.name || activeDomain;
          }
          const jsonStr = JSON.stringify(wbObj, null, 2);
          UI.devLastExportedJson = jsonStr;
          triggerJsonDownload(String(fileName).replace(/[\\/:*?"<>|]/g, '_'), jsonStr);
          setActiveStatus('✓ 已导出标准世界书 JSON');
          renderDevStudioPane(modalOrShell, maybeShell);
        } catch (e) {
          setActiveStatus(`导出失败：${(e && e.message) || e}`);
        }
      };
    }

    const importToggle = topbarDiv.querySelector('[data-aw-dev-import-toggle="1"]');
    if (importToggle) {
      importToggle.onclick = ev => {
        ev.stopPropagation();
        UI.devImportOpen = !UI.devImportOpen;
        renderDevStudioPane(modalOrShell, maybeShell);
      };
    }

    const importTa = topbarDiv.querySelector('[data-aw-dev-import-text="1"]');
    if (importTa) {
      importTa.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.devImportText = importTa.value || '';
      };
    }

    const importFile = topbarDiv.querySelector('[data-aw-dev-import-file="1"]');
    if (importFile) {
      importFile.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const file = importFile.files && importFile.files[0];
        if (!file || typeof FileReader === 'undefined') return;
        const reader = new FileReader();
        reader.onload = () => {
          UI.devImportText = String(reader.result || '');
          if (importTa) importTa.value = UI.devImportText;
        };
        reader.readAsText(file);
      };
    }

    const importApply = topbarDiv.querySelector('[data-aw-dev-import-apply="1"]');
    if (importApply) {
      importApply.onclick = ev => {
        ev.stopPropagation();
        const rawJson = String((importTa && importTa.value) || UI.devImportText || '').trim();
        if (!rawJson) {
          setActiveStatus('请先粘贴或选择标准世界书 JSON');
          return;
        }
        if (!opts.api?.authoring?.importWorldbook) {
          setActiveStatus('当前环境缺少 importWorldbook 接口');
          return;
        }
        try {
          const importDomain = activeDomain === '__manifest__' ? 'weather' : activeDomain;
          const imported = opts.api.authoring.importWorldbook(importDomain, rawJson);
          let statusParts = [];
          if (imported && imported.manifest) {
            const mf = ensureManifestDraft();
            Object.assign(mf, imported.manifest);
            statusParts.push(`域定义「${imported.manifest.label || imported.manifest.id}」`);
          }
          if (imported && Array.isArray(imported.entries) && imported.entries.length > 0) {
            const first = imported.entries[0];
            if (activeDomain === 'weather') {
              applyEntryToDevDraft(first);
            } else if (activeDomain === 'creature') {
              applyEntryToCreatureDraft(first);
            } else if (activeDomain === 'phenology') {
              applyEntryToPhenologyDraft(first);
            } else if (activeDomain.startsWith('custom_')) {
              let meta = {};
              try { meta = opts.api?.authoring?.getDomainMeta?.(activeDomain) || {}; } catch (e) { meta = {}; }
              applyEntryToCustomDraft(activeDomain, first, meta);
            }
            statusParts.push(`词条「${first.name || first.comment || '未命名'}」`);
          }
          const msg = statusParts.length
            ? `✓ 已反向导入并回填${statusParts.join('与')}`
            : '未在 JSON 中找到可导入的条目或域定义';
          setActiveStatus(msg);
          renderDevStudioPane(modalOrShell, maybeShell);
        } catch (e) {
          setActiveStatus(`JSON 解析失败：${(e && e.message) || e}`);
        }
      };
    }

    // Async refresh writable worldbooks list
    const syncBooksAsync = targetForm => {
      restoreStudioScroll();
      if (!opts.api?.authoring?.listWritableBooks) return;
      Promise.resolve(opts.api.authoring.listWritableBooks()).then(rawNextBooks => {
        if (!Array.isArray(rawNextBooks)) return;
        const nextBooks = rawNextBooks.filter(b => typeof b === 'string' && b && !b.includes('[object Promise]'));
        const prevSig = books.join('\n');
        const nextSig = nextBooks.join('\n');
        UI._devBooksCache = nextBooks.slice();
        if (prevSig === nextSig) return;
        if (targetForm && !targetForm.targetBook && nextBooks.length) targetForm.targetBook = nextBooks[0];
        const sel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
        if (sel && (!doc || doc.activeElement !== sel)) {
          const curVal = sel.value || (targetForm && targetForm.targetBook) || '';
          let optHtml = '';
          if (!nextBooks.length) optHtml = '<option value="">(暂未发现已有世界书，可切到新建)</option>';
          else nextBooks.forEach(b => { optHtml += `<option value="${esc(b)}" ${curVal === b ? 'selected' : ''}>${esc(b)}</option>`; });
          sel.innerHTML = optHtml;
        }
      }).catch(() => {});
    };

    // =========================================================================
    // MODE 1: WEATHER
    // =========================================================================
    if (activeDomain === 'weather') {
      const f = ensureDevDraft();
      const ru = ensureWeatherRuleUi(f);
      if (!f.targetBook && books.length) f.targetBook = books[0];

      let fh = renderWorldbookTargetSection(f, books);

      fh += `<div style="display:grid;grid-template-columns:1.2fr 0.9fr 0.9fr;gap:6px">
        <div class="aw-dev-row"><label>天象名称</label><input type="text" class="aw-dev-inp" placeholder="如：霜星坠野" value="${esc(f.name)}" data-aw-dev-inp="name" data-aw-dev-field="name"></div>
        <div class="aw-dev-row"><label>天象层级</label><select class="aw-dev-sel" data-aw-dev-sel="tier" data-aw-dev-field="tier">
          ${Object.entries(tierMeta).map(([k, v]) => `<option value="${k}" ${f.tier === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
        </select></div>
        <div class="aw-dev-row"><label>气象图标</label><select class="aw-dev-sel" data-aw-dev-sel="icon">
          <option value="auto" ${f.icon === 'auto' ? 'selected' : ''}>自动推演</option>
          <option value="sun" ${f.icon === 'sun' ? 'selected' : ''}>☀ 晴朗</option>
          <option value="celestial" ${f.icon === 'celestial' ? 'selected' : ''}>✨ 星穹</option>
          <option value="rain" ${f.icon === 'rain' ? 'selected' : ''}>🌧 降雨</option>
          <option value="thunder" ${f.icon === 'thunder' ? 'selected' : ''}>⚡ 雷暴</option>
          <option value="snow" ${f.icon === 'snow' ? 'selected' : ''}>❄ 冰雪</option>
          <option value="wind" ${f.icon === 'wind' ? 'selected' : ''}>🌪 风系</option>
          <option value="fog" ${f.icon === 'fog' ? 'selected' : ''}>🌫 雾岚</option>
          <option value="magic" ${f.icon === 'magic' ? 'selected' : ''}>💠 魔力</option>
          <option value="grace" ${f.icon === 'grace' ? 'selected' : ''}>🕊 神恩</option>
          <option value="disaster" ${f.icon === 'disaster' ? 'selected' : ''}>⚠ 灾厄</option>
        </select></div>
      </div>`;

      fh += `<div class="aw-dev-row"><label>显现大区（点选即同步，不影响自由手写）</label>
        <div class="aw-chip-row">
          <button type="button" class="aw-chip ${f.allRegions ? 'aw-chip--on' : ''}" data-aw-dev="all-regions">全大陆</button>
          ${REGIONS.map(r => `<button type="button" class="aw-chip ${!f.allRegions && f.regionIds.includes(r.id) ? 'aw-chip--on' : ''}" data-aw-dev-reg="${r.id}" data-aw-dev-region="${r.id}">${esc(r.shortName)}</button>`).join('')}
        </div>
      </div>`;

      fh += `<div style="display:grid;grid-template-columns:1fr 0.9fr 0.9fr;gap:6px">
        <div class="aw-dev-row"><label>时令/月份</label><input type="text" class="aw-dev-inp" value="${esc(f.monthsText)}" placeholder="全年皆可 / 4至6月" data-aw-dev-inp="monthsText"></div>
        <div class="aw-dev-row"><label>触发时段</label><select class="aw-dev-sel" data-aw-dev-sel="periodId">
          <option value="all" ${f.periodId === 'all' ? 'selected' : ''}>昼夜皆可</option>
          <option value="morning" ${f.periodId === 'morning' ? 'selected' : ''}>清晨</option>
          <option value="noon" ${f.periodId === 'noon' ? 'selected' : ''}>正午</option>
          <option value="dusk" ${f.periodId === 'dusk' ? 'selected' : ''}>黄昏</option>
          <option value="night" ${f.periodId === 'night' ? 'selected' : ''}>夜晚</option>
        </select></div>
        <div class="aw-dev-row"><label>天色前提</label><select class="aw-dev-sel" data-aw-dev-sel="weatherPremise">
          <option value="晴朗" ${f.weatherPremise === '晴朗' ? 'selected' : ''}>晴朗天空</option>
          <option value="降雨" ${f.weatherPremise === '降雨' ? 'selected' : ''}>降雨期间</option>
          <option value="暴雪" ${f.weatherPremise === '暴雪' ? 'selected' : ''}>寒潮/雪天</option>
          <option value="起雾" ${f.weatherPremise === '起雾' ? 'selected' : ''}>薄雾/阴湿</option>
          <option value="大风" ${f.weatherPremise === '大风' ? 'selected' : ''}>大风/扬沙</option>
          <option value="任意" ${f.weatherPremise === '任意' ? 'selected' : ''}>不限天色</option>
        </select></div>
      </div>`;

      // Explicit Rule Visual Panel
      fh += `<details class="aw-dev-rule-box" open>
        <summary>⚙ 显式规则配置（实时同步写入 &lt;%# astaria-rules:v1 %&gt;）</summary>
        <div class="aw-dev-rule-body">
          <div class="aw-dev-range-grid">
            <div class="aw-dev-range-row">
              <span>寒暑轴 [${ru.tempMin}–${ru.tempMax}]</span>
              <input type="range" class="aw-slider" min="0" max="100" value="${ru.tempMin}" data-aw-dev-rule-min="temp">
              <input type="range" class="aw-slider" min="0" max="100" value="${ru.tempMax}" data-aw-dev-rule-max="temp">
            </div>
            <div class="aw-dev-range-row">
              <span>水汽轴 [${ru.moistMin}–${ru.moistMax}]</span>
              <input type="range" class="aw-slider" min="0" max="100" value="${ru.moistMin}" data-aw-dev-rule-min="moist">
              <input type="range" class="aw-slider" min="0" max="100" value="${ru.moistMax}" data-aw-dev-rule-max="moist">
            </div>
            <div class="aw-dev-range-row">
              <span>魔力轴 [${ru.magicMin}–${ru.magicMax}]</span>
              <input type="range" class="aw-slider" min="0" max="100" value="${ru.magicMin}" data-aw-dev-rule-min="magic">
              <input type="range" class="aw-slider" min="0" max="100" value="${ru.magicMax}" data-aw-dev-rule-max="magic">
            </div>
            <div class="aw-dev-range-row">
              <label style="display:inline-flex;align-items:center;gap:4px;font-weight:600;cursor:pointer">
                <input type="checkbox" ${ru.celsiusEnabled ? 'checked' : ''} data-aw-dev-rule-flag="celsiusEnabled">
                摄氏度 [${ru.celsiusMin}°C–${ru.celsiusMax}°C]
              </label>
              <input type="range" class="aw-slider" min="-38" max="46" value="${ru.celsiusMin}" data-aw-dev-rule-min="celsius">
              <input type="range" class="aw-slider" min="-38" max="46" value="${ru.celsiusMax}" data-aw-dev-rule-max="celsius">
            </div>
          </div>
          <div class="aw-dev-row"><label>微地标要求</label>
            <div class="aw-chip-row">
              ${WEATHER_MICROTAGS.map(([k, lbl]) => `<button type="button" class="aw-chip ${ru.microTags.includes(k) ? 'aw-chip--on' : ''}" data-aw-dev-microtag="${k}">${esc(lbl)}</button>`).join('')}
            </div>
          </div>
          <div class="aw-dev-row"><label>天文窗口与法则开关</label>
            <div class="aw-chip-row">
              ${WEATHER_CELESTIAL_GATES.map(([k, lbl]) => `<button type="button" class="aw-chip ${ru.celGates.includes(k) ? 'aw-chip--on' : ''}" data-aw-dev-cel-gate="${k}">${esc(lbl)}</button>`).join('')}
            </div>
            <div class="aw-chip-row" style="margin-top:4px;gap:10px">
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" ${ru.forbidEternalNight ? 'checked' : ''} data-aw-dev-rule-flag="forbidEternalNight"> 永夜封杀</label>
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" ${ru.forbidWhiteNight ? 'checked' : ''} data-aw-dev-rule-flag="forbidWhiteNight"> 白夜封杀</label>
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" ${ru.requireJustCleared ? 'checked' : ''} data-aw-dev-rule-flag="requireJustCleared"> 雨后初晴</label>
            </div>
          </div>
        </div>
      </details>`;

      fh += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
        <div class="aw-dev-row"><label>预报简介（地图与概率条悬停展示，可选）</label><input type="text" class="aw-dev-inp" value="${esc(f.summary)}" placeholder="一句话简述" data-aw-dev-inp="summary"></div>
        <div class="aw-dev-row"><label>形成源头（可选）</label><input type="text" class="aw-dev-inp" value="${esc(f.source)}" placeholder="如：魔力涌流与霜气交融" data-aw-dev-inp="source"></div>
      </div>`;
      fh += `<div class="aw-dev-row"><label>图鉴配图外链（选填，支持 imgBB 等直链，留空则零占位）</label><input type="text" class="aw-dev-inp" value="${esc(f.imageUrl || '')}" placeholder="https://i.ibb.co/..." data-aw-dev-inp="imageUrl"></div>`;
      fh += `<div class="aw-dev-row"><label>旅人手记 / 星象纪要（显示为图鉴引言框）</label><textarea class="aw-dev-ta" placeholder="第一人称旅途见闻…" data-aw-dev-ta="quote">${esc(f.quote)}</textarea></div>`;
      fh += `<div class="aw-dev-row"><label>景象（核心视觉描写，推荐必填）</label><textarea class="aw-dev-ta" placeholder="天空与大地呈现出什么异象…" data-aw-dev-ta="scene">${esc(f.scene)}</textarea></div>`;
      fh += `<div class="aw-dev-row"><label>旅途钩子（角色与玩法互动提示）</label><textarea class="aw-dev-ta" placeholder="旅人、学者或冒险者会有何反应…" data-aw-dev-ta="hook">${esc(f.hook)}</textarea></div>`;

      fh += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
        <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev="save" data-aw-dev-save="1">💾 保存并写入所选世界书</button>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reset" data-aw-dev-clear="1">清空表单</button>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reload-page" title="保存并挂载世界书后，刷新网页即可立即重新读取并搜到新增条目">🔄 刷新网页生效</button>
        <button type="button" class="aw-chip" style="margin-left:auto" data-aw-dev="rewatch-covenant" data-aw-dev-covenant="1" title="重温共创公约与蛋黄鸟派序言寄语">📜 重温公约与寄语</button>
        <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(f.statusMsg || '')}</span>
      </div>`;

      formDiv.innerHTML = fh;
      renderDevPreviewOnly(previewDiv, f);
      syncBooksAsync(f);

      formDiv.querySelectorAll('[data-aw-dev-inp],[data-aw-dev-ta]').forEach(el => {
        el.oninput = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const k = el.getAttribute('data-aw-dev-inp') || el.getAttribute('data-aw-dev-ta');
          if (k) f[k] = el.value || '';
          renderDevPreviewOnly(previewDiv, f);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-sel]').forEach(el => {
        el.onchange = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const k = el.getAttribute('data-aw-dev-sel');
          if (k) f[k] = el.value || '';
          renderDevPreviewOnly(previewDiv, f);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-reg]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          const rid = btn.getAttribute('data-aw-dev-reg');
          f.allRegions = false;
          const ix = f.regionIds.indexOf(rid);
          if (ix >= 0) f.regionIds.splice(ix, 1);
          else f.regionIds.push(rid);
          if (f.regionIds.length === 0) f.allRegions = true;
          const allBtn = formDiv.querySelector('[data-aw-dev="all-regions"]');
          if (allBtn) allBtn.className = `aw-chip ${f.allRegions ? 'aw-chip--on' : ''}`;
          formDiv.querySelectorAll('[data-aw-dev-reg]').forEach(rb => {
            const id = rb.getAttribute('data-aw-dev-reg');
            rb.className = `aw-chip ${!f.allRegions && f.regionIds.includes(id) ? 'aw-chip--on' : ''}`;
          });
          renderDevPreviewOnly(previewDiv, f);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-rule-min],[data-aw-dev-rule-max]').forEach(inp => {
        inp.oninput = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const isMin = inp.hasAttribute('data-aw-dev-rule-min');
          const axis = inp.getAttribute(isMin ? 'data-aw-dev-rule-min' : 'data-aw-dev-rule-max');
          const val = Number(inp.value);
          if (axis === 'celsius') {
            ru.celsiusEnabled = true;
            if (isMin) { ru.celsiusMin = Math.min(val, ru.celsiusMax); }
            else { ru.celsiusMax = Math.max(val, ru.celsiusMin); }
          } else if (axis === 'temp' || axis === 'moist' || axis === 'magic') {
            const minK = `${axis}Min`;
            const maxK = `${axis}Max`;
            if (isMin) ru[minK] = Math.min(val, ru[maxK]);
            else ru[maxK] = Math.max(val, ru[minK]);
          }
          const lblSpan = inp.parentElement && inp.parentElement.querySelector('span');
          if (lblSpan && axis !== 'celsius') {
            const nameMap = { temp: '寒暑轴', moist: '水汽轴', magic: '魔力轴' };
            lblSpan.textContent = `${nameMap[axis]} [${ru[`${axis}Min`]}–${ru[`${axis}Max`]}]`;
          }
          syncWeatherFormRule(f);
          renderDevPreviewOnly(previewDiv, f);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-microtag]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          const tag = btn.getAttribute('data-aw-dev-microtag');
          const ix = ru.microTags.indexOf(tag);
          if (ix >= 0) ru.microTags.splice(ix, 1);
          else ru.microTags.push(tag);
          btn.className = `aw-chip ${ru.microTags.includes(tag) ? 'aw-chip--on' : ''}`;
          syncWeatherFormRule(f);
          renderDevPreviewOnly(previewDiv, f);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-cel-gate]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          const gate = btn.getAttribute('data-aw-dev-cel-gate');
          const ix = ru.celGates.indexOf(gate);
          if (ix >= 0) ru.celGates.splice(ix, 1);
          else ru.celGates.push(gate);
          btn.className = `aw-chip ${ru.celGates.includes(gate) ? 'aw-chip--on' : ''}`;
          syncWeatherFormRule(f);
          renderDevPreviewOnly(previewDiv, f);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-rule-flag]').forEach(chk => {
        chk.onchange = ev => {
          ev.stopPropagation();
          const flag = chk.getAttribute('data-aw-dev-rule-flag');
          if (flag) ru[flag] = Boolean(chk.checked);
          syncWeatherFormRule(f);
          renderDevPreviewOnly(previewDiv, f);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev]').forEach(el => {
        const act = el.getAttribute('data-aw-dev');
        if (act === 'bind-global') {
          el.onchange = ev => { ev.stopPropagation(); f.bindGlobal = Boolean(el.checked); };
          return;
        }
        el.onclick = ev => {
          ev.stopPropagation();
          if (act === 'mode-existing') { f.bookMode = 'existing'; renderDevStudioPane(modalOrShell, maybeShell); }
          else if (act === 'mode-new') { f.bookMode = 'new'; renderDevStudioPane(modalOrShell, maybeShell); }
          else if (act === 'all-regions') {
            f.allRegions = true;
            f.regionIds = [];
            el.className = 'aw-chip aw-chip--on';
            formDiv.querySelectorAll('[data-aw-dev-reg]').forEach(rb => { rb.className = 'aw-chip'; });
            renderDevPreviewOnly(previewDiv, f);
          }
          else if (act === 'rewatch-covenant') {
            if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
              c.pageRegistry.clearSubviews();
              c.pageRegistry.pushSubview('covenant');
            } else {
              UI.codexDevOpen = false;
              UI.codexCovenantOpen = true;
            }
            UI._covChecks = (covClauses || []).map(() => true);
            triggerRender(true);
          } else if (act === 'reset') {
            UI.devForm = createForm();
            UI.devForm.bookMode = f.bookMode;
            UI.devForm.targetBook = f.targetBook;
            UI.devForm.newBookName = f.newBookName;
            ensureWeatherRuleUi(UI.devForm);
            renderDevStudioPane(modalOrShell, maybeShell);
          } else if (act === 'reload-page') {
            try {
              const topW = (host && host.top) || host;
              if (topW && topW.location && typeof topW.location.reload === 'function') topW.location.reload();
            } catch (e) { /* ignore */ }
          } else if (act === 'save') {
            syncWeatherFormRule(f);
            const useApiSave = Boolean(opts.api?.authoring?.saveEntry);
            const saveP = useApiSave
              ? opts.api.authoring.saveEntry('weather', f)
              : savePhenomenonToWorldbook(host, f);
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
          }
        };
      });
      return;
    }

    // =========================================================================
    // MODE 2: CREATURE
    // =========================================================================
    if (activeDomain === 'creature') {
      const cf = ensureCreatureDraft();
      if (!cf.targetBook && books.length) cf.targetBook = books[0];

      let fh = renderWorldbookTargetSection(cf, books);
      fh += `<div style="display:grid;grid-template-columns:1.1fr 1fr 0.9fr;gap:6px">
        <div class="aw-dev-row"><label>魔物真名</label><input type="text" class="aw-dev-inp" placeholder="如：霜冠林枭" value="${esc(cf.name)}" data-aw-dev-c-inp="name"></div>
        <div class="aw-dev-row"><label>生物分类</label><select class="aw-dev-sel" data-aw-dev-c-sel="category">${CREATURE_CATEGORIES.map(cat => `<option value="${esc(cat)}" ${cf.category === cat ? 'selected' : ''}>${esc(cat)}</option>`).join('')}</select></div>
        <div class="aw-dev-row"><label>生命层级</label><select class="aw-dev-sel" data-aw-dev-c-sel="lifeLevel">${CREATURE_LIFE_LEVELS.map(lv => `<option value="${esc(lv)}" ${cf.lifeLevel === lv ? 'selected' : ''}>${esc(lv)}</option>`).join('')}</select></div>
      </div>`;

      fh += `<div style="display:grid;grid-template-columns:0.8fr 1.2fr 0.8fr;gap:6px">
        <div class="aw-dev-row"><label>稀有度</label><select class="aw-dev-sel" data-aw-dev-c-sel="rarity">${CREATURE_RARITIES.map(rr => `<option value="${esc(rr)}" ${cf.rarity === rr ? 'selected' : ''}>${esc(rr)}</option>`).join('')}</select></div>
        <div class="aw-dev-row"><label>体型分档</label><select class="aw-dev-sel" data-aw-dev-c-sel="sizeClass">${CREATURE_SIZE_CLASSES.map(([k, lbl]) => `<option value="${k}" ${cf.sizeClass === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}</select></div>
        <div class="aw-dev-row"><label>作息偏好</label><select class="aw-dev-sel" data-aw-dev-c-sel="schedule">${['全天', '昼行', '夜行'].map(sc => `<option value="${sc}" ${cf.schedule === sc ? 'selected' : ''}>${sc}</option>`).join('')}</select></div>
      </div>`;

      fh += `<div class="aw-dev-row"><label>图鉴配图外链（http/https 直链）</label><input type="text" class="aw-dev-inp" placeholder="https://i.ibb.co/..." value="${esc(cf.imageUrl)}" data-aw-dev-c-inp="imageUrl"></div>`;

      fh += `<div class="aw-dev-row"><label>栖息大区（多选）</label>
        <div class="aw-chip-row">${REGIONS.map(r => `<button type="button" class="aw-chip ${(cf.regionIds || []).includes(r.id) ? 'aw-chip--on' : ''}" data-aw-dev-c-region="${r.id}">${esc(r.shortName)}</button>`).join('')}</div>
      </div>`;

      fh += `<div class="aw-dev-row"><label>栖息地貌（多选）</label>
        <div class="aw-chip-row">${CREATURE_TERRAINS.map(t => `<button type="button" class="aw-chip ${(cf.terrains || []).includes(t) ? 'aw-chip--on' : ''}" data-aw-dev-c-terrain="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      </div>`;

      fh += `<div class="aw-dev-rule-box">
        <div class="aw-sec-label">⚙ 生态三轴偏好（写入 &lt;%# astaria-creature-rules:v1 %&gt;）</div>
        <div class="aw-dev-range-grid">
          <div class="aw-dev-range-row"><span>生境安全 [${cf.safetyMin}–${cf.safetyMax}]</span>
            <input type="range" class="aw-slider" min="0" max="100" value="${cf.safetyMin}" data-aw-dev-c-rule-min="safety">
            <input type="range" class="aw-slider" min="0" max="100" value="${cf.safetyMax}" data-aw-dev-c-rule-max="safety">
          </div>
          <div class="aw-dev-range-row"><span>魔力浓度 [${cf.manaMin}–${cf.manaMax}]</span>
            <input type="range" class="aw-slider" min="0" max="100" value="${cf.manaMin}" data-aw-dev-c-rule-min="mana">
            <input type="range" class="aw-slider" min="0" max="100" value="${cf.manaMax}" data-aw-dev-c-rule-max="mana">
          </div>
          <div class="aw-dev-range-row"><span>气候剧烈 [${cf.intensityMin}–${cf.intensityMax}]</span>
            <input type="range" class="aw-slider" min="0" max="100" value="${cf.intensityMin}" data-aw-dev-c-rule-min="intensity">
            <input type="range" class="aw-slider" min="0" max="100" value="${cf.intensityMax}" data-aw-dev-c-rule-max="intensity">
          </div>
        </div>
      </div>`;

      ['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性', '驯养与用途'].forEach(k => {
        fh += `<div class="aw-dev-row"><label>${esc(k)}</label><textarea class="aw-dev-ta" style="min-height:38px" data-aw-dev-c-ta="${esc(k)}">${esc(cf.fields[k] || '')}</textarea></div>`;
      });

      fh += `<div class="aw-dev-row"><label style="display:flex;justify-content:space-between;align-items:center"><span>能力列表（自动对应 ability_0..N）</span><button type="button" class="aw-chip" data-aw-dev-c-add-ability="1">+ 新增能力</button></label>
        ${(cf.abilities || []).map((ab, idx) => `<div class="aw-dev-kv-row">
          <input type="text" class="aw-dev-inp" placeholder="能力名" value="${esc(ab.name)}" data-aw-dev-c-ab-name="${idx}">
          <input type="text" class="aw-dev-inp" placeholder="能力效果描写" value="${esc(ab.desc)}" data-aw-dev-c-ab-desc="${idx}">
          <button type="button" class="aw-chip" data-aw-dev-c-del-ability="${idx}">✕</button>
        </div>`).join('')}
      </div>`;

      fh += `<div class="aw-dev-row"><label style="display:flex;justify-content:space-between;align-items:center"><span>材料价值（自动对应 drop_0..N）</span><button type="button" class="aw-chip" data-aw-dev-c-add-drop="1">+ 新增材料</button></label>
        ${(cf.drops || []).map((dr, idx) => `<div class="aw-dev-kv-row">
          <input type="text" class="aw-dev-inp" placeholder="材料名" value="${esc(dr.name)}" data-aw-dev-c-dr-name="${idx}">
          <input type="text" class="aw-dev-inp" placeholder="用途/价值描写" value="${esc(dr.desc)}" data-aw-dev-c-dr-desc="${idx}">
          <button type="button" class="aw-chip" data-aw-dev-c-del-drop="${idx}">✕</button>
        </div>`).join('')}
      </div>`;

      fh += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
        <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-c-save="1">💾 保存魔物到所选世界书</button>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-c-reset="1">清空表单</button>
        <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(cf.statusMsg || '')}</span>
      </div>`;

      formDiv.innerHTML = fh;
      renderCreaturePreview(previewDiv, cf);
      syncBooksAsync(cf);

      formDiv.querySelectorAll('[data-aw-dev="mode-existing"],[data-aw-dev="mode-new"]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          cf.bookMode = btn.getAttribute('data-aw-dev') === 'mode-new' ? 'new' : 'existing';
          renderDevStudioPane(modalOrShell, maybeShell);
        };
      });
      const bgChk = formDiv.querySelector('[data-aw-dev="bind-global"]');
      if (bgChk) bgChk.onchange = ev => { ev.stopPropagation(); cf.bindGlobal = Boolean(bgChk.checked); };
      const nbInp = formDiv.querySelector('[data-aw-dev-inp="newBookName"]');
      if (nbInp) nbInp.oninput = ev => { ev.stopPropagation(); cf.newBookName = nbInp.value || ''; };
      const tbSel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
      if (tbSel) tbSel.onchange = ev => { ev.stopPropagation(); cf.targetBook = tbSel.value || ''; };

      formDiv.querySelectorAll('[data-aw-dev-c-inp]').forEach(inp => {
        inp.oninput = ev => {
          ev.stopPropagation();
          cf[inp.getAttribute('data-aw-dev-c-inp')] = inp.value || '';
          renderCreaturePreview(previewDiv, cf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-c-sel]').forEach(sel => {
        sel.onchange = ev => {
          ev.stopPropagation();
          cf[sel.getAttribute('data-aw-dev-c-sel')] = sel.value || '';
          renderCreaturePreview(previewDiv, cf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-c-ta]').forEach(ta => {
        ta.oninput = ev => {
          ev.stopPropagation();
          cf.fields[ta.getAttribute('data-aw-dev-c-ta')] = ta.value || '';
          renderCreaturePreview(previewDiv, cf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-c-region]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          const rid = btn.getAttribute('data-aw-dev-c-region');
          const ix = cf.regionIds.indexOf(rid);
          if (ix >= 0) cf.regionIds.splice(ix, 1);
          else cf.regionIds.push(rid);
          btn.className = `aw-chip ${cf.regionIds.includes(rid) ? 'aw-chip--on' : ''}`;
          renderCreaturePreview(previewDiv, cf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-c-terrain]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          const t = btn.getAttribute('data-aw-dev-c-terrain');
          const ix = cf.terrains.indexOf(t);
          if (ix >= 0) cf.terrains.splice(ix, 1);
          else cf.terrains.push(t);
          btn.className = `aw-chip ${cf.terrains.includes(t) ? 'aw-chip--on' : ''}`;
          renderCreaturePreview(previewDiv, cf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-c-rule-min],[data-aw-dev-c-rule-max]').forEach(inp => {
        inp.oninput = ev => {
          ev.stopPropagation();
          const isMin = inp.hasAttribute('data-aw-dev-c-rule-min');
          const axis = inp.getAttribute(isMin ? 'data-aw-dev-c-rule-min' : 'data-aw-dev-c-rule-max');
          const val = clampNum(inp.value, 0, 100, 50);
          if (isMin) cf[`${axis}Min`] = Math.min(val, cf[`${axis}Max`]);
          else cf[`${axis}Max`] = Math.max(val, cf[`${axis}Min`]);
          const lblSpan = inp.parentElement && inp.parentElement.querySelector('span');
          const mapName = { safety: '生境安全', mana: '魔力浓度', intensity: '气候剧烈' };
          if (lblSpan) lblSpan.textContent = `${mapName[axis]} [${cf[`${axis}Min`]}–${cf[`${axis}Max`]}]`;
          renderCreaturePreview(previewDiv, cf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-c-ab-name],[data-aw-dev-c-ab-desc]').forEach(inp => {
        inp.oninput = ev => {
          ev.stopPropagation();
          const isName = inp.hasAttribute('data-aw-dev-c-ab-name');
          const idx = Number(inp.getAttribute(isName ? 'data-aw-dev-c-ab-name' : 'data-aw-dev-c-ab-desc'));
          if (cf.abilities[idx]) cf.abilities[idx][isName ? 'name' : 'desc'] = inp.value || '';
          renderCreaturePreview(previewDiv, cf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-c-dr-name],[data-aw-dev-c-dr-desc]').forEach(inp => {
        inp.oninput = ev => {
          ev.stopPropagation();
          const isName = inp.hasAttribute('data-aw-dev-c-dr-name');
          const idx = Number(inp.getAttribute(isName ? 'data-aw-dev-c-dr-name' : 'data-aw-dev-c-dr-desc'));
          if (cf.drops[idx]) cf.drops[idx][isName ? 'name' : 'desc'] = inp.value || '';
          renderCreaturePreview(previewDiv, cf);
        };
      });
      const addAb = formDiv.querySelector('[data-aw-dev-c-add-ability="1"]');
      if (addAb) addAb.onclick = ev => { ev.stopPropagation(); cf.abilities.push({ name: '', desc: '' }); renderDevStudioPane(modalOrShell, maybeShell); };
      formDiv.querySelectorAll('[data-aw-dev-c-del-ability]').forEach(btn => {
        btn.onclick = ev => { ev.stopPropagation(); cf.abilities.splice(Number(btn.getAttribute('data-aw-dev-c-del-ability')), 1); renderDevStudioPane(modalOrShell, maybeShell); };
      });
      const addDr = formDiv.querySelector('[data-aw-dev-c-add-drop="1"]');
      if (addDr) addDr.onclick = ev => { ev.stopPropagation(); cf.drops.push({ name: '', desc: '' }); renderDevStudioPane(modalOrShell, maybeShell); };
      formDiv.querySelectorAll('[data-aw-dev-c-del-drop]').forEach(btn => {
        btn.onclick = ev => { ev.stopPropagation(); cf.drops.splice(Number(btn.getAttribute('data-aw-dev-c-del-drop')), 1); renderDevStudioPane(modalOrShell, maybeShell); };
      });
      const resetC = formDiv.querySelector('[data-aw-dev-c-reset="1"]');
      if (resetC) resetC.onclick = ev => { ev.stopPropagation(); UI.devCreatureForm = createDefaultCreatureForm(cf); renderDevStudioPane(modalOrShell, maybeShell); };
      const saveC = formDiv.querySelector('[data-aw-dev-c-save="1"]');
      if (saveC) {
        saveC.onclick = ev => {
          ev.stopPropagation();
          const payload = buildCreaturePayload(cf, false);
          if (!payload.name) { setActiveStatus('请填写魔物真名'); return; }
          if (!opts.api?.authoring?.saveEntry) { setActiveStatus('当前环境缺少 authoring.saveEntry 接口'); return; }
          Promise.resolve(opts.api.authoring.saveEntry('creature', payload)).then(res => {
            if (!res || !res.ok) { setActiveStatus((res && res.error) || '写入失败'); return; }
            syncSavedEntryToCodex('creature', payload.name);
            setActiveStatus(`✓ 已${res.replaced ? '更新' : '新增'}魔物 ${res.entryName} -> ${res.bookName || res.book || ''}`);
          });
        };
      }
      return;
    }

    // =========================================================================
    // MODE 3: PHENOLOGY
    // =========================================================================
    if (activeDomain === 'phenology') {
      const pf = ensurePhenologyDraft();
      if (!pf.targetBook && books.length) pf.targetBook = books[0];

      let fh = renderWorldbookTargetSection(pf, books);
      fh += `<div class="aw-dev-row"><label>现象名称</label><input type="text" class="aw-dev-inp" placeholder="如：霜叶初凝" value="${esc(pf.name)}" data-aw-dev-p-inp="name"></div>`;

      fh += `<div class="aw-dev-row"><label>维度 1 · 地域范围（多选）</label>
        <div class="aw-chip-row">
          <button type="button" class="aw-chip ${pf.allRegions ? 'aw-chip--on' : ''}" data-aw-dev-p-all-regions="1">全大陆</button>
          ${REGIONS.map(r => `<button type="button" class="aw-chip ${!pf.allRegions && (pf.regionIds || []).includes(r.id) ? 'aw-chip--on' : ''}" data-aw-dev-p-region="${r.id}">${esc(r.shortName)}</button>`).join('')}
        </div>
      </div>`;

      fh += `<div class="aw-dev-row"><label>维度 2 · 季节时令</label>
        <div class="aw-chip-row">${PHENO_SEASONS.map(s => `<button type="button" class="aw-chip ${pf.season === s ? 'aw-chip--on' : ''}" data-aw-dev-p-season="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      </div>`;

      fh += `<div class="aw-dev-row"><label>维度 3 · 现象性质分类</label>
        <div class="aw-chip-row">${PHENO_VALENCES.map(([v, lbl]) => `<button type="button" class="aw-chip ${pf.valence === v ? 'aw-chip--on' : ''}" data-aw-dev-p-valence="${esc(v)}">${esc(lbl)}</button>`).join('')}</div>
      </div>`;

      fh += `<div class="aw-dev-row"><label>维度 4 · 显现时机（五槽 × 低/中/高）</label>
        <div class="aw-chip-row">${PHENO_SLOTS.map(([, lbl]) => `<button type="button" class="aw-chip ${pf.slotLabel === lbl ? 'aw-chip--on' : ''}" data-aw-dev-p-slot="${esc(lbl)}">${esc(lbl)}</button>`).join('')}</div>
        <div class="aw-chip-row" style="margin-top:4px">${PHENO_STAGES.map(([st, lbl]) => `<button type="button" class="aw-chip ${pf.stage === st ? 'aw-chip--on' : ''}" data-aw-dev-p-stage="${esc(st)}">${esc(lbl)}</button>`).join('')}</div>
      </div>`;

      fh += `<div class="aw-dev-row"><label>维度 5 · 现象烈度（五档）</label>
        <div class="aw-chip-row">${PHENO_SEVERITIES.map(sv => `<button type="button" class="aw-chip ${pf.severity === sv ? 'aw-chip--on' : ''}" data-aw-dev-p-severity="${esc(sv)}">${esc(sv)}</button>`).join('')}</div>
      </div>`;

      fh += `<div class="aw-dev-row"><label>景象描写</label><textarea class="aw-dev-ta" placeholder="田野、市集或草木呈现的现象风貌…" data-aw-dev-p-ta="scene">${esc(pf.scene)}</textarea></div>`;
      fh += `<div class="aw-dev-row"><label>旅途钩子</label><textarea class="aw-dev-ta" placeholder="旅人或当地居民的反应与行动…" data-aw-dev-p-ta="hook">${esc(pf.hook)}</textarea></div>`;

      fh += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
        <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-p-save="1">💾 保存现象到所选世界书</button>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-p-reset="1">清空表单</button>
        <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(pf.statusMsg || '')}</span>
      </div>`;

      formDiv.innerHTML = fh;
      renderPhenologyPreview(previewDiv, pf);
      syncBooksAsync(pf);

      formDiv.querySelectorAll('[data-aw-dev="mode-existing"],[data-aw-dev="mode-new"]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          pf.bookMode = btn.getAttribute('data-aw-dev') === 'mode-new' ? 'new' : 'existing';
          renderDevStudioPane(modalOrShell, maybeShell);
        };
      });
      const bgChk = formDiv.querySelector('[data-aw-dev="bind-global"]');
      if (bgChk) bgChk.onchange = ev => { ev.stopPropagation(); pf.bindGlobal = Boolean(bgChk.checked); };
      const nbInp = formDiv.querySelector('[data-aw-dev-inp="newBookName"]');
      if (nbInp) nbInp.oninput = ev => { ev.stopPropagation(); pf.newBookName = nbInp.value || ''; };
      const tbSel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
      if (tbSel) tbSel.onchange = ev => { ev.stopPropagation(); pf.targetBook = tbSel.value || ''; };

      formDiv.querySelectorAll('[data-aw-dev-p-inp],[data-aw-dev-p-ta]').forEach(el => {
        el.oninput = ev => {
          ev.stopPropagation();
          const k = el.getAttribute('data-aw-dev-p-inp') || el.getAttribute('data-aw-dev-p-ta');
          if (k) pf[k] = el.value || '';
          renderPhenologyPreview(previewDiv, pf);
        };
      });
      const allRegBtn = formDiv.querySelector('[data-aw-dev-p-all-regions="1"]');
      if (allRegBtn) {
        allRegBtn.onclick = ev => {
          ev.stopPropagation();
          pf.allRegions = true;
          pf.regionIds = [];
          allRegBtn.className = 'aw-chip aw-chip--on';
          formDiv.querySelectorAll('[data-aw-dev-p-region]').forEach(rb => { rb.className = 'aw-chip'; });
          renderPhenologyPreview(previewDiv, pf);
        };
      }
      formDiv.querySelectorAll('[data-aw-dev-p-region]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          const rid = btn.getAttribute('data-aw-dev-p-region');
          pf.allRegions = false;
          const ix = pf.regionIds.indexOf(rid);
          if (ix >= 0) pf.regionIds.splice(ix, 1);
          else pf.regionIds.push(rid);
          if (!pf.regionIds.length) pf.allRegions = true;
          if (allRegBtn) allRegBtn.className = `aw-chip ${pf.allRegions ? 'aw-chip--on' : ''}`;
          formDiv.querySelectorAll('[data-aw-dev-p-region]').forEach(rb => {
            const id = rb.getAttribute('data-aw-dev-p-region');
            rb.className = `aw-chip ${!pf.allRegions && pf.regionIds.includes(id) ? 'aw-chip--on' : ''}`;
          });
          renderPhenologyPreview(previewDiv, pf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-p-season]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          pf.season = btn.getAttribute('data-aw-dev-p-season');
          formDiv.querySelectorAll('[data-aw-dev-p-season]').forEach(b => { b.className = `aw-chip ${b === btn ? 'aw-chip--on' : ''}`; });
          renderPhenologyPreview(previewDiv, pf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-p-valence]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          pf.valence = btn.getAttribute('data-aw-dev-p-valence');
          formDiv.querySelectorAll('[data-aw-dev-p-valence]').forEach(b => { b.className = `aw-chip ${b === btn ? 'aw-chip--on' : ''}`; });
          renderPhenologyPreview(previewDiv, pf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-p-slot]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          pf.slotLabel = btn.getAttribute('data-aw-dev-p-slot');
          formDiv.querySelectorAll('[data-aw-dev-p-slot]').forEach(b => { b.className = `aw-chip ${b === btn ? 'aw-chip--on' : ''}`; });
          renderPhenologyPreview(previewDiv, pf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-p-stage]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          pf.stage = btn.getAttribute('data-aw-dev-p-stage');
          formDiv.querySelectorAll('[data-aw-dev-p-stage]').forEach(b => { b.className = `aw-chip ${b === btn ? 'aw-chip--on' : ''}`; });
          renderPhenologyPreview(previewDiv, pf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-p-severity]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          pf.severity = btn.getAttribute('data-aw-dev-p-severity');
          formDiv.querySelectorAll('[data-aw-dev-p-severity]').forEach(b => { b.className = `aw-chip ${b === btn ? 'aw-chip--on' : ''}`; });
          renderPhenologyPreview(previewDiv, pf);
        };
      });
      const resetP = formDiv.querySelector('[data-aw-dev-p-reset="1"]');
      if (resetP) resetP.onclick = ev => { ev.stopPropagation(); UI.devPhenologyForm = createDefaultPhenologyForm(pf); renderDevStudioPane(modalOrShell, maybeShell); };
      const saveP = formDiv.querySelector('[data-aw-dev-p-save="1"]');
      if (saveP) {
        saveP.onclick = ev => {
          ev.stopPropagation();
          const payload = buildPhenologyPayload(pf, false);
          if (!payload.name) { setActiveStatus('请填写现象名称'); return; }
          if (!opts.api?.authoring?.saveEntry) { setActiveStatus('当前环境缺少 authoring.saveEntry 接口'); return; }
          Promise.resolve(opts.api.authoring.saveEntry('phenology', payload)).then(res => {
            if (!res || !res.ok) { setActiveStatus((res && res.error) || '写入失败'); return; }
            syncSavedEntryToCodex('phenology', payload.name);
            setActiveStatus(`✓ 已${res.replaced ? '更新' : '新增'}现象 ${res.entryName} -> ${res.bookName || res.book || ''}`);
          });
        };
      }
      return;
    }

    // =========================================================================
    // MODE 4A: MANIFEST WIZARD (__manifest__)
    // =========================================================================
    if (activeDomain === '__manifest__') {
      const mf = ensureManifestDraft();
      if (!mf.targetBook && books.length) mf.targetBook = books[0];

      let fh = renderWorldbookTargetSection(mf, books);
      fh += `<div style="display:grid;grid-template-columns:1.1fr 0.9fr 0.6fr;gap:6px">
        <div class="aw-dev-row"><label>域 ID（须 custom_ 开头）</label><input type="text" class="aw-dev-inp" value="${esc(mf.id)}" placeholder="custom_flora" data-aw-dev-m-inp="id"></div>
        <div class="aw-dev-row"><label>展示名称</label><input type="text" class="aw-dev-inp" value="${esc(mf.label)}" placeholder="植物" data-aw-dev-m-inp="label"></div>
        <div class="aw-dev-row"><label>Tab 图标</label><input type="text" class="aw-dev-inp" value="${esc(mf.tabIcon)}" placeholder="🌿" data-aw-dev-m-inp="tabIcon"></div>
      </div>`;

      fh += `<div style="display:grid;grid-template-columns:1fr 0.6fr 1.2fr;gap:6px">
        <div class="aw-dev-row"><label>词条标题前缀</label><input type="text" class="aw-dev-inp" value="${esc(mf.entryPrefix)}" placeholder="[DLC][植物]" data-aw-dev-m-inp="entryPrefix"></div>
        <div class="aw-dev-row"><label>每楼最多抽几条</label><select class="aw-dev-sel" data-aw-dev-m-sel="maxItemsPerTurn">
          <option value="1" ${Number(mf.maxItemsPerTurn) === 1 ? 'selected' : ''}>1 条</option>
          <option value="2" ${Number(mf.maxItemsPerTurn) === 2 ? 'selected' : ''}>2 条</option>
        </select></div>
        <div class="aw-dev-row"><label>Prompt 汇总小标题</label><input type="text" class="aw-dev-inp" value="${esc(mf.promptHeader)}" placeholder="当地可见植物风物" data-aw-dev-m-inp="promptHeader"></div>
      </div>`;

      fh += `<div class="aw-dev-row"><label style="display:flex;justify-content:space-between;align-items:center"><span>自定义词条字段表</span><button type="button" class="aw-chip" data-aw-dev-m-add-field="1">+ 新增字段</button></label>
        ${(mf.fields || []).map((fd, idx) => `<div class="aw-dev-mfield-row">
          <input type="text" class="aw-dev-inp" placeholder="字段键名" value="${esc(fd.key)}" data-aw-dev-m-fkey="${idx}">
          <select class="aw-dev-sel" data-aw-dev-m-ftype="${idx}">
            <option value="text" ${fd.type === 'text' ? 'selected' : ''}>单行文本</option>
            <option value="textarea" ${fd.type === 'textarea' ? 'selected' : ''}>多行描写</option>
            <option value="select" ${fd.type === 'select' ? 'selected' : ''}>下拉单选</option>
            <option value="number" ${fd.type === 'number' ? 'selected' : ''}>数值</option>
          </select>
          <input type="text" class="aw-dev-inp" placeholder="${fd.type === 'select' ? '选项(逗号分隔)' : '展示标签(可选)'}" value="${esc(fd.type === 'select' ? (Array.isArray(fd.options) ? fd.options.join(',') : (fd.options || '')) : (fd.label || fd.key || ''))}" data-aw-dev-m-fopt="${idx}">
          <label style="display:inline-flex;align-items:center;gap:3px;font-size:10px;white-space:nowrap;cursor:pointer"><input type="checkbox" ${fd.injectOnHere ? 'checked' : ''} data-aw-dev-m-finj="${idx}">注入</label>
          <button type="button" class="aw-chip" data-aw-dev-m-del-field="${idx}">✕</button>
        </div>`).join('')}
      </div>`;

      fh += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
        <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-manifest-save="1">🚀 创建/更新该图鉴域到酒馆世界书</button>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-manifest-export="1">📤 导出该新域标准世界书 JSON</button>
        <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(mf.statusMsg || '')}</span>
      </div>`;

      formDiv.innerHTML = fh;
      renderManifestPreview(previewDiv, mf);
      syncBooksAsync(mf);

      formDiv.querySelectorAll('[data-aw-dev="mode-existing"],[data-aw-dev="mode-new"]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          mf.bookMode = btn.getAttribute('data-aw-dev') === 'mode-new' ? 'new' : 'existing';
          renderDevStudioPane(modalOrShell, maybeShell);
        };
      });
      const bgChk = formDiv.querySelector('[data-aw-dev="bind-global"]');
      if (bgChk) bgChk.onchange = ev => { ev.stopPropagation(); mf.bindGlobal = Boolean(bgChk.checked); };
      const nbInp = formDiv.querySelector('[data-aw-dev-inp="newBookName"]');
      if (nbInp) nbInp.oninput = ev => { ev.stopPropagation(); mf.newBookName = nbInp.value || ''; };
      const tbSel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
      if (tbSel) tbSel.onchange = ev => { ev.stopPropagation(); mf.targetBook = tbSel.value || ''; };

      formDiv.querySelectorAll('[data-aw-dev-m-inp]').forEach(inp => {
        inp.oninput = ev => {
          ev.stopPropagation();
          mf[inp.getAttribute('data-aw-dev-m-inp')] = inp.value || '';
          renderManifestPreview(previewDiv, mf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-m-sel]').forEach(sel => {
        sel.onchange = ev => {
          ev.stopPropagation();
          mf[sel.getAttribute('data-aw-dev-m-sel')] = Number(sel.value) || 1;
          renderManifestPreview(previewDiv, mf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-m-fkey]').forEach(inp => {
        inp.oninput = ev => {
          ev.stopPropagation();
          const idx = Number(inp.getAttribute('data-aw-dev-m-fkey'));
          if (mf.fields[idx]) { mf.fields[idx].key = inp.value || ''; mf.fields[idx].label = inp.value || ''; }
          renderManifestPreview(previewDiv, mf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-m-ftype]').forEach(sel => {
        sel.onchange = ev => {
          ev.stopPropagation();
          const idx = Number(sel.getAttribute('data-aw-dev-m-ftype'));
          if (mf.fields[idx]) mf.fields[idx].type = sel.value || 'text';
          renderDevStudioPane(modalOrShell, maybeShell);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-m-fopt]').forEach(inp => {
        inp.oninput = ev => {
          ev.stopPropagation();
          const idx = Number(inp.getAttribute('data-aw-dev-m-fopt'));
          if (mf.fields[idx]) {
            if (mf.fields[idx].type === 'select') {
              mf.fields[idx].options = String(inp.value || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
            } else {
              mf.fields[idx].label = inp.value || mf.fields[idx].key;
            }
          }
          renderManifestPreview(previewDiv, mf);
        };
      });
      formDiv.querySelectorAll('[data-aw-dev-m-finj]').forEach(chk => {
        chk.onchange = ev => {
          ev.stopPropagation();
          const idx = Number(chk.getAttribute('data-aw-dev-m-finj'));
          if (mf.fields[idx]) mf.fields[idx].injectOnHere = Boolean(chk.checked);
          renderManifestPreview(previewDiv, mf);
        };
      });
      const addFld = formDiv.querySelector('[data-aw-dev-m-add-field="1"]');
      if (addFld) {
        addFld.onclick = ev => {
          ev.stopPropagation();
          mf.fields.push({ key: `字段${mf.fields.length + 1}`, label: `字段${mf.fields.length + 1}`, type: 'text', options: [], injectOnHere: false });
          renderDevStudioPane(modalOrShell, maybeShell);
        };
      }
      formDiv.querySelectorAll('[data-aw-dev-m-del-field]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          mf.fields.splice(Number(btn.getAttribute('data-aw-dev-m-del-field')), 1);
          renderDevStudioPane(modalOrShell, maybeShell);
        };
      });

      const mExportBtn = formDiv.querySelector('[data-aw-dev-manifest-export="1"]');
      if (mExportBtn) {
        mExportBtn.onclick = ev => {
          ev.stopPropagation();
          const clean = buildCleanManifest(mf);
          if (!/^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id)) {
            setActiveStatus('域 ID 须满足 /^custom_[a-z][a-z0-9_]{0,48}$/');
            return;
          }
          if (!opts.api?.authoring?.exportWorldbook) {
            setActiveStatus('当前环境缺少 exportWorldbook 接口');
            return;
          }
          const wbObj = opts.api.authoring.exportWorldbook('weather', [], clean);
          const jsonStr = JSON.stringify(wbObj, null, 2);
          UI.devLastExportedJson = jsonStr;
          triggerJsonDownload(clean.id, jsonStr);
          setActiveStatus('✓ 已导出标准世界书 JSON（含 uid: 0 域定义元词条）');
          renderManifestPreview(previewDiv, mf);
        };
      }

      const mSaveBtn = formDiv.querySelector('[data-aw-dev-manifest-save="1"]');
      if (mSaveBtn) {
        mSaveBtn.onclick = ev => {
          ev.stopPropagation();
          const clean = buildCleanManifest(mf);
          if (!/^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id)) {
            setActiveStatus('域 ID 须满足 /^custom_[a-z][a-z0-9_]{0,48}$/');
            return;
          }
          if (!clean.entryPrefix.startsWith('[DLC][')) {
            setActiveStatus('词条标题前缀必须以 [DLC][ 开头');
            return;
          }
          if (!opts.api?.authoring?.saveEntry) {
            setActiveStatus('当前环境缺少 authoring.saveEntry 接口');
            return;
          }
          const manifestSaveForm = {
            uid: 0,
            name: `[DLC][系统定义][${clean.label}]`,
            comment: `[DLC][系统定义][${clean.label}]`,
            content: `<%# astaria-domain-manifest:v1\n${JSON.stringify(clean, null, 2)}\n%>`,
            bookMode: mf.bookMode,
            targetBook: mf.targetBook,
            newBookName: mf.newBookName,
            bindGlobal: mf.bindGlobal
          };
          Promise.resolve(opts.api.authoring.saveEntry('weather', manifestSaveForm)).then(res => {
            if (!res || !res.ok) {
              setActiveStatus((res && res.error) || '创建图鉴域失败');
              return;
            }
            mf.statusMsg = `✓ 已${res.replaced ? '更新' : '创建'}图鉴域「${clean.label}」(${clean.id}) -> ${res.bookName || res.book || ''}`;
            triggerRender(true);
          });
        };
      }
      return;
    }

    // =========================================================================
    // MODE 4B: DYNAMIC CUSTOM DOMAIN (custom_*)
    // =========================================================================
    let customMeta = { id: activeDomain, label: activeDomain, tabIcon: '🧩', entryPrefix: `[DLC][${activeDomain}]`, fields: [] };
    try {
      const m = opts.api?.authoring?.getDomainMeta?.(activeDomain);
      if (m) customMeta = m;
    } catch (e) { /* ignore */ }
    const xf = ensureCustomDomainDraft(activeDomain, customMeta);
    if (!xf.targetBook && books.length) xf.targetBook = books[0];

    let fh = renderWorldbookTargetSection(xf, books);
    fh += `<div class="aw-dev-row"><label>${esc(customMeta.label || activeDomain)} 词条名称</label><input type="text" class="aw-dev-inp" placeholder="输入词条名称…" value="${esc(xf.name)}" data-aw-dev-x-inp="name"></div>`;
    fh += renderSchemaForm(customMeta.fields || [], xf.fields || {});
    fh += `<details class="aw-dev-rule-box">
      <summary>⚙ 可选环境三轴门控（写入 &lt;%# astaria-rules:v1 %&gt;）</summary>
      <div class="aw-dev-rule-body aw-dev-range-grid">
        <div class="aw-dev-range-row"><span>寒暑 [${xf.tempMin}–${xf.tempMax}]</span>
          <input type="range" class="aw-slider" min="0" max="100" value="${xf.tempMin}" data-aw-dev-x-rule-min="temp">
          <input type="range" class="aw-slider" min="0" max="100" value="${xf.tempMax}" data-aw-dev-x-rule-max="temp">
        </div>
        <div class="aw-dev-range-row"><span>水汽 [${xf.moistMin}–${xf.moistMax}]</span>
          <input type="range" class="aw-slider" min="0" max="100" value="${xf.moistMin}" data-aw-dev-x-rule-min="moist">
          <input type="range" class="aw-slider" min="0" max="100" value="${xf.moistMax}" data-aw-dev-x-rule-max="moist">
        </div>
        <div class="aw-dev-range-row"><span>魔力 [${xf.magicMin}–${xf.magicMax}]</span>
          <input type="range" class="aw-slider" min="0" max="100" value="${xf.magicMin}" data-aw-dev-x-rule-min="magic">
          <input type="range" class="aw-slider" min="0" max="100" value="${xf.magicMax}" data-aw-dev-x-rule-max="magic">
        </div>
      </div>
    </details>`;

    fh += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-x-save="1">💾 保存词条到所选世界书</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(xf.statusMsg || '')}</span>
    </div>`;

    formDiv.innerHTML = fh;
    renderCustomDomainPreview(previewDiv, activeDomain, xf, customMeta);
    syncBooksAsync(xf);

    formDiv.querySelectorAll('[data-aw-dev="mode-existing"],[data-aw-dev="mode-new"]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        xf.bookMode = btn.getAttribute('data-aw-dev') === 'mode-new' ? 'new' : 'existing';
        renderDevStudioPane(modalOrShell, maybeShell);
      };
    });
    const bgChk = formDiv.querySelector('[data-aw-dev="bind-global"]');
    if (bgChk) bgChk.onchange = ev => { ev.stopPropagation(); xf.bindGlobal = Boolean(bgChk.checked); };
    const nbInp = formDiv.querySelector('[data-aw-dev-inp="newBookName"]');
    if (nbInp) nbInp.oninput = ev => { ev.stopPropagation(); xf.newBookName = nbInp.value || ''; };
    const tbSel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
    if (tbSel) tbSel.onchange = ev => { ev.stopPropagation(); xf.targetBook = tbSel.value || ''; };

    const xName = formDiv.querySelector('[data-aw-dev-x-inp="name"]');
    if (xName) xName.oninput = ev => { ev.stopPropagation(); xf.name = xName.value || ''; renderCustomDomainPreview(previewDiv, activeDomain, xf, customMeta); };

    bindSchemaFormEvents(formDiv, customMeta.fields || [], xf.fields, () => {
      renderCustomDomainPreview(previewDiv, activeDomain, xf, customMeta);
    });

    formDiv.querySelectorAll('[data-aw-dev-x-rule-min],[data-aw-dev-x-rule-max]').forEach(inp => {
      inp.oninput = ev => {
        ev.stopPropagation();
        const isMin = inp.hasAttribute('data-aw-dev-x-rule-min');
        const axis = inp.getAttribute(isMin ? 'data-aw-dev-x-rule-min' : 'data-aw-dev-x-rule-max');
        const val = clampNum(inp.value, 0, 100, 50);
        if (isMin) xf[`${axis}Min`] = Math.min(val, xf[`${axis}Max`]);
        else xf[`${axis}Max`] = Math.max(val, xf[`${axis}Min`]);
        const lblSpan = inp.parentElement && inp.parentElement.querySelector('span');
        const mapName = { temp: '寒暑', moist: '水汽', magic: '魔力' };
        if (lblSpan) lblSpan.textContent = `${mapName[axis]} [${xf[`${axis}Min`]}–${xf[`${axis}Max`]}]`;
        renderCustomDomainPreview(previewDiv, activeDomain, xf, customMeta);
      };
    });

    const saveX = formDiv.querySelector('[data-aw-dev-x-save="1"]');
    if (saveX) {
      saveX.onclick = ev => {
        ev.stopPropagation();
        const payload = buildCustomDomainPayload(activeDomain, xf, customMeta, false);
        if (!payload.name) { setActiveStatus('请填写词条名称'); return; }
        if (!opts.api?.authoring?.saveEntry) { setActiveStatus('当前环境缺少 authoring.saveEntry 接口'); return; }
        Promise.resolve(opts.api.authoring.saveEntry(activeDomain, payload)).then(res => {
          if (!res || !res.ok) { setActiveStatus((res && res.error) || '写入失败'); return; }
          syncSavedEntryToCodex(activeDomain, payload.name);
          setActiveStatus(`✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${res.bookName || res.book || ''}`);
        });
      };
    }
  }

  function renderCovenantSubview(modalOrShell, maybeShell) {
    const modal = maybeShell ? modalOrShell : (getUI().codexModal || null);
    const shell = maybeShell || modalOrShell;
    if (!shell) return;
    const UI = getUI();
    shell.bodyDiv.setAttribute('class', 'aw-covenant-wrap');
    const clauses = Array.isArray(getAuthoringMeta().COVENANT_CLAUSES) ? getAuthoringMeta().COVENANT_CLAUSES : [];
    if (!Array.isArray(UI._covChecks) || UI._covChecks.length !== clauses.length) {
      UI._covChecks = clauses.map(() => Boolean(UI.covenantSigned));
    }
    const allChecked = clauses.length > 0 && UI._covChecks.every(Boolean);

    let html = `<div class="aw-covenant-scroll">
      <div class="aw-covenant-title">📜 《阿斯塔利亚 · 天象共创公约》</div>
      <div class="aw-covenant-sub">原作者 / 共创发起：<b>蛋黄鸟派</b> ｜ 在推开通用制作台的幕布前，请逐项确认并共护这份约定</div>
      <div class="aw-covenant-heart">喜欢这份内容的话，记得给我的帖子和创意工坊版本点个心！这很重要！</div>`;

    clauses.forEach((clause, idx) => {
      const ck = Boolean(UI._covChecks[idx]);
      html += `<label class="aw-cov-clause">
        <input type="checkbox" ${ck ? 'checked' : ''} data-aw-cov-chk="${idx}">
        <div><div style="font-weight:700;font-size:12px">${idx + 1}. ${esc(clause.title)}</div><div class="aw-note-muted" style="margin-top:2px;line-height:1.55">${esc(clause.desc)}</div></div>
      </label>`;
    });

    html += `<div class="aw-cov-actions">
      <button type="button" class="aw-btn aw-btn--mini" data-aw-cov-act="cancel">暂不签署，返回图鉴</button>
      <button type="button" class="aw-btn aw-btn--active ${allChecked ? '' : 'aw-btn--disabled'}" ${allChecked ? '' : 'disabled'} data-aw-cov-act="sign">${UI.covenantSigned ? '✦ 重温帷幕寄语并步入舞台' : '✦ 签署公约，步入舞台'}</button>
    </div>
    <div class="aw-cov-tip">${esc(COVENANT_AUTHOR_TIP)}</div>
    </div>`;

    shell.bodyDiv.innerHTML = html;
    shell.bodyDiv.querySelectorAll('[data-aw-cov-chk]').forEach(inp => {
      inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const i = Number(inp.getAttribute('data-aw-cov-chk'));
        if (isFinite(i)) {
          UI._covChecks[i] = Boolean(inp.checked);
          renderCovenantSubview(modalOrShell, maybeShell);
        }
      };
    });

    const cancelBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="cancel"]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        ev.stopPropagation();
        if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
          c.pageRegistry.clearSubviews();
        } else {
          UI.codexCovenantOpen = false;
        }
        triggerRender(true);
      };
    }
    const signBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="sign"]');
    if (signBtn) {
      signBtn.onclick = ev => {
        ev.stopPropagation();
        if (!UI._covChecks.every(Boolean)) return;
        UI.covenantSigned = true;
        if (typeof c.savePrefs === 'function') c.savePrefs();
        if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
          c.pageRegistry.clearSubviews();
        } else {
          UI.codexCovenantOpen = false;
        }
        playCurtainReveal(modal || UI.codexModal, () => {
          if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
            c.pageRegistry.pushSubview('devStudio');
          } else {
            UI.codexDevOpen = true;
          }
          triggerRender(true);
        });
      };
    }
  }

  return {
    isDevEditionAvailable,
    isPlayerEdition,
    ensureDevDraft,
    applyEntryToDevDraft,
    applyEntryToCreatureDraft,
    applyEntryToPhenologyDraft,
    applyEntryToCustomDraft,
    openAndLoadEntry,
    renderDevPreviewOnly,
    playCurtainReveal,
    renderDevStudioPane,
    renderCovenantSubview
  };
}

module.exports = {
  createDevStudioController
};
