const { esc } = require('../host/domUtils');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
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
  resolveStudioRegionOptions,
  resolveStudioSubRegionOptions,
  normalizeStudioSubRegionIds,
  resolveSubRegionNamesList,
  xsmYamlMerge,
  xsmYamlGet,
  xsmYamlSet,
  xsmYamlEqual
} = require('./studioShared');
const { REGIONS } = require('../../regions');
const { CREATURE_RARITIES, normalizeCreatureRarity } = require('../../creatures');

const CREATURE_STUDIO_CATEGORIES = [
  '自然魔物',
  '自然魔物-亚龙类',
  '元素生物',
  '不死生物',
  '异种魔物',
  '魔造生物',
  '自然魔物-传说级'
];

const CREATURE_STUDIO_LIFE_LEVELS = [
  '第一层级',
  '第二层级',
  '第三层级',
  '第四层级',
  '第五层级',
  '第六层级'
];

const CREATURE_STUDIO_RARITIES = Array.isArray(CREATURE_RARITIES) && CREATURE_RARITIES.length
  ? [...CREATURE_RARITIES]
  : ['常见', '偶见', '罕见', '奇珍', '传说'];

const CREATURE_STUDIO_SIZE_CLASSES = [
  ['tiny', '微小型 (<1.2m)'],
  ['medium', '中小型 (1.2-3.5m)'],
  ['large', '大型 (3.5-12m · 禁入城镇)'],
  ['colossal', '超巨型 (>=12m · 仅限开阔荒野)']
];

const CREATURE_STUDIO_TERRAINS = [
  '森林', '草原', '农田', '山地', '高山', '沙漠', '雪原', '沼泽', '河湖',
  '海岸', '海洋', '火山', '城镇', '工坊', '洞窟', '遗迹', '战场', '圣地', '空域'
];

const CREATURE_TERRAIN_TO_INTERNAL = {
  '森林': 'forest',
  '草原': 'grassland',
  '农田': 'farmland',
  '山地': 'mountain',
  '高山': 'alpine',
  '沙漠': 'desert',
  '雪原': 'snowfield',
  '沼泽': 'swamp',
  '河湖': 'freshwater',
  '海岸': 'coast',
  '海洋': 'ocean',
  '火山': 'volcano',
  '城镇': 'town',
  '工坊': 'workshop',
  '洞窟': 'cave',
  '遗迹': 'ruin',
  '战场': 'battlefield',
  '圣地': 'sanctum',
  '空域': 'sky'
};

const CREATURE_INTERNAL_TO_TERRAIN = {
  forest: '森林',
  rainforest: '森林',
  grassland: '草原',
  steppe: '草原',
  plain: '草原',
  farmland: '农田',
  mountain: '山地',
  canyon: '山地',
  mineral: '山地',
  alpine: '高山',
  high_altitude: '高山',
  cliff: '高山',
  desert: '沙漠',
  arid: '沙漠',
  snowfield: '雪原',
  glacier: '雪原',
  arctic: '雪原',
  swamp: '沼泽',
  wetland: '沼泽',
  freshwater: '河湖',
  lake: '河湖',
  river: '河湖',
  water: '河湖',
  coast: '海岸',
  port: '海岸',
  ocean: '海洋',
  deep_sea: '海洋',
  island: '海洋',
  volcano: '火山',
  hotspring: '火山',
  lava: '火山',
  volcanic: '火山',
  town: '城镇',
  city: '城镇',
  citySquare: '城镇',
  indoor: '城镇',
  road: '城镇',
  workshop: '工坊',
  forge: '工坊',
  cave: '洞窟',
  mine: '洞窟',
  underground: '洞窟',
  ruin: '遗迹',
  ruins: '遗迹',
  battlefield: '战场',
  undead: '战场',
  sanctum: '圣地',
  holy: '圣地',
  church: '圣地',
  academy: '圣地',
  sanctuary: '圣地',
  sky: '空域',
  cloudsea: '空域'
};

const CREATURE_STUDIO_TEXT_KEYS = ['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性', '驯养与用途'];

function createCreatureStudioPlugin(deps) {
  const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;

  function createDefaultCreatureForm(baseBook) {
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'existing',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: (baseBook && baseBook.newBookName) || '《阿斯塔利亚魔物二创拓展》',
      bindGlobal: Boolean(baseBook && baseBook.bindGlobal),
      ruleFormat: 'preserve',
      dirtyPaths: [],
      name: '',
      category: '自然魔物',
      lifeLevel: '第二层级',
      rarity: '偶见',
      sizeClass: 'medium',
      imageUrl: '',
      regionIds: [],
      subRegionIds: [],
      inferredSubRegionHint: '',
      _preservedRuleBase: {},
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

  function ensureDraft() {
    const UI = getUI();
    if (!UI.devCreatureForm) UI.devCreatureForm = createDefaultCreatureForm(UI.devForm);
    if (!Array.isArray(UI.devCreatureForm.subRegionIds)) UI.devCreatureForm.subRegionIds = [];
    if (!UI.devCreatureForm.ruleFormat) UI.devCreatureForm.ruleFormat = 'preserve';
    if (!Array.isArray(UI.devCreatureForm.dirtyPaths)) UI.devCreatureForm.dirtyPaths = [];
    if (!UI.devCreatureForm._preservedRuleBase || typeof UI.devCreatureForm._preservedRuleBase !== 'object') {
      UI.devCreatureForm._preservedRuleBase = {};
    }
    return UI.devCreatureForm;
  }

  function takeCreatureFormSnapshot(cf) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    return {
      name: String(cf.name || ''),
      category: String(cf.category || ''),
      lifeLevel: String(cf.lifeLevel || ''),
      rarity: String(cf.rarity || ''),
      sizeClass: String(cf.sizeClass || 'medium'),
      imageUrl: String(cf.imageUrl || ''),
      regionIds: Array.isArray(cf.regionIds) ? cf.regionIds.slice() : [],
      subRegionIds: normalizeStudioSubRegionIds(cf.subRegionIds || [], opts),
      terrains: Array.isArray(cf.terrains) ? cf.terrains.slice() : [],
      schedule: String(cf.schedule || '全天'),
      safetyMin: Number(cf.safetyMin ?? 0),
      safetyMax: Number(cf.safetyMax ?? 100),
      manaMin: Number(cf.manaMin ?? 0),
      manaMax: Number(cf.manaMax ?? 100),
      intensityMin: Number(cf.intensityMin ?? 0),
      intensityMax: Number(cf.intensityMax ?? 100),
      fields: Object.fromEntries(CREATURE_STUDIO_TEXT_KEYS.map(k => [k, String((cf.fields && cf.fields[k]) || '')])),
      abilities: (cf.abilities || []).map(a => ({ name: String((a && a.name) || ''), desc: String((a && a.desc) || '') })),
      drops: (cf.drops || []).map(d => ({ name: String((d && d.name) || ''), desc: String((d && d.desc) || '') }))
    };
  }

  function buildCreatureNarrativeContent(cf, cleanName) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const regionNames = (cf.regionIds || [])
      .map(id => REGIONS.find(r => r.id === id))
      .filter(Boolean)
      .map(r => r.shortName);
    const subNames = resolveSubRegionNamesList(cf.subRegionIds || [], opts);
    const autoHabitatParts = [
      regionNames.length ? regionNames.join('、') : '',
      subNames.length ? subNames.join('、') : '',
      (cf.terrains || []).length ? cf.terrains.join('、') : ''
    ].filter(Boolean);
    const habitatText = String(cf.fields['栖息地'] || '').trim() || autoHabitatParts.join('的') || '全大陆荒野';
    const rawHabits = String(cf.fields['生态与习性'] || '').trim();
    const schedNote = cf.schedule === '昼行' ? '昼行活跃' : (cf.schedule === '夜行' ? '夜行活跃' : '');
    const habitsText = (schedNote && !rawHabits.includes(schedNote))
      ? [rawHabits, schedNote].filter(Boolean).join('；')
      : rawHabits;

    const lines = [`${cleanName || '未命名魔物'}:`];
    lines.push(`  生物分类: ${cf.category || '自然魔物'}`);
    lines.push(`  生命层级: ${cf.lifeLevel || '第二层级'}`);
    const normRarity = (typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(cf.rarity)) || cf.rarity || '偶见';
    lines.push(`  生态频度: ${normRarity}`);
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
        lines.push(`    ${String(a.name || `能力${i + 1}`).trim()}: ${String(a.desc || '').trim()}`);
      });
    }
    if (String(cf.fields['驯养与用途'] || '').trim()) lines.push(`  驯养与用途: ${String(cf.fields['驯养与用途']).trim()}`);
    const validDrops = (cf.drops || []).filter(d => d && (String(d.name || '').trim() || String(d.desc || '').trim()));
    if (validDrops.length) {
      lines.push('  材料价值:');
      validDrops.forEach((d, i) => {
        lines.push(`    ${String(d.name || `材料${i + 1}`).trim()}: ${String(d.desc || '').trim()}`);
      });
    }
    return lines.join('\n');
  }

  function buildPayload(cf, forEval) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const cleanName = String(cf.name || '').trim() || (forEval ? '示例魔物' : '');
    const comment = (cf.sourceEntry && cf.sourceEntry.comment && (!cleanName || cf.sourceEntry.comment.includes(cleanName)))
      ? cf.sourceEntry.comment
      : `[DLC][魔物][${cleanName || '未命名魔物'}]`;

    if (typeof cf._rawOverrideContent === 'string') {
      const reInspected = studioInspectEntry('creature', { name: cleanName, comment, content: cf._rawOverrideContent }, opts);
      return {
        bookMode: cf.bookMode,
        targetBook: cf.targetBook,
        newBookName: cf.newBookName,
        bindGlobal: cf.bindGlobal,
        name: cleanName,
        comment,
        content: cf._rawOverrideContent,
        sourceContent: cf._rawOverrideContent,
        sourceEntry: cf.sourceEntry,
        ruleFormat: cf.ruleFormat || 'preserve',
        dirtyPaths: cf.dirtyPaths || [],
        rule: (reInspected && reInspected.explicitRule) ? xsmYamlMerge(reInspected.explicitRule) : {}
      };
    }

    const prefs = {
      safety: [studioClampNum(cf.safetyMin, 0, 100, 0), studioClampNum(cf.safetyMax, 0, 100, 100)],
      mana: [studioClampNum(cf.manaMin, 0, 100, 0), studioClampNum(cf.manaMax, 0, 100, 100)],
      intensity: [studioClampNum(cf.intensityMin, 0, 100, 0), studioClampNum(cf.intensityMax, 0, 100, 100)]
    };
    const normSubIds = normalizeStudioSubRegionIds(cf.subRegionIds || [], opts);

    const snap = cf._hydratedSnapshot;
    if (snap && typeof cf.sourceContent === 'string') {
      const sources = cf._sources || {};
      const isStructSource = cf._sourceFormat === 'yaml' || cf._sourceFormat === 'ejs' || cf._sourceFormat === 'mixed';
      const wantsStruct = isStructSource || (cf.ruleFormat && cf.ruleFormat !== 'preserve');

      if (String(cf.sizeClass || 'medium') !== snap.sizeClass) {
        studioMarkDirtyPath(cf, 'sizeClass');
      }
      if (!xsmYamlEqual(cf.regionIds || [], snap.regionIds)) {
        studioMarkDirtyPath(cf, 'regionIds');
      }
      if (!xsmYamlEqual(normSubIds, snap.subRegionIds)) {
        studioMarkDirtyPath(cf, 'subRegionIds');
      }
      if (Number(cf.safetyMin) !== snap.safetyMin || Number(cf.safetyMax) !== snap.safetyMax) {
        studioMarkDirtyPath(cf, 'ecologicalProfile.preferences.safety');
      }
      if (Number(cf.manaMin) !== snap.manaMin || Number(cf.manaMax) !== snap.manaMax) {
        studioMarkDirtyPath(cf, 'ecologicalProfile.preferences.mana');
      }
      if (Number(cf.intensityMin) !== snap.intensityMin || Number(cf.intensityMax) !== snap.intensityMax) {
        studioMarkDirtyPath(cf, 'ecologicalProfile.preferences.intensity');
      }
      if (String(cf.schedule || '全天') !== snap.schedule) {
        if (sources['ecologicalProfile.schedule'] || wantsStruct) {
          studioMarkDirtyPath(cf, 'ecologicalProfile.schedule');
        } else {
          studioMarkDirtyPath(cf, 'fields.生态与习性');
        }
      }
      if (!xsmYamlEqual(cf.terrains || [], snap.terrains)) {
        if (sources['ecologicalProfile.habitatTerrain'] || wantsStruct) {
          studioMarkDirtyPath(cf, 'ecologicalProfile.habitatTerrain');
        } else {
          studioMarkDirtyPath(cf, 'fields.栖息地');
        }
      }

      if (String(cf.name || '') !== snap.name) studioMarkDirtyPath(cf, 'fields.真名');
      if (String(cf.category || '') !== snap.category) studioMarkDirtyPath(cf, 'fields.生物分类');
      if (String(cf.lifeLevel || '') !== snap.lifeLevel) studioMarkDirtyPath(cf, 'fields.生命层级');
      if (String(cf.rarity || '') !== snap.rarity) studioMarkDirtyPath(cf, 'fields.生态频度');
      if (String(cf.imageUrl || '') !== snap.imageUrl) studioMarkDirtyPath(cf, 'fields.图鉴配图');
      CREATURE_STUDIO_TEXT_KEYS.forEach(k => {
        if (String((cf.fields && cf.fields[k]) || '') !== snap.fields[k]) {
          studioMarkDirtyPath(cf, `fields.${k}`);
        }
      });
      if (!xsmYamlEqual((cf.abilities || []).map(a => ({ name: String(a?.name || ''), desc: String(a?.desc || '') })), snap.abilities)) {
        studioMarkDirtyPath(cf, 'fields.能力');
      }
      if (!xsmYamlEqual((cf.drops || []).map(d => ({ name: String(d?.name || ''), desc: String(d?.desc || '') })), snap.drops)) {
        studioMarkDirtyPath(cf, 'fields.材料价值');
      }

      const merged = xsmYamlMerge(cf._baselineExplicitRule || {});
      delete merged.preferences;
      const dirtyRules = (cf.dirtyPaths || []).filter(p => !p.startsWith('fields.'));
      const schedInternal = cf.schedule === '昼行' ? 'day' : (cf.schedule === '夜行' ? 'night' : null);
      const terrainInternal = (cf.terrains || []).map(t => CREATURE_TERRAIN_TO_INTERNAL[t]).filter(Boolean);
      const candidatePatch = {
        sizeClass: cf.sizeClass || 'medium',
        regionIds: (Array.isArray(cf.regionIds) && cf.regionIds.length > 0) ? cf.regionIds.slice() : undefined,
        subRegionIds: normSubIds.length > 0 ? normSubIds : (Array.isArray(cf._baselineExplicitRule?.subRegionIds) ? undefined : undefined),
        ecologicalProfile: {
          schedule: schedInternal,
          habitatTerrain: terrainInternal.length ? terrainInternal : undefined,
          preferences: prefs
        }
      };

      for (const p of dirtyRules) {
        const keys = p.split('.');
        const val = xsmYamlGet(candidatePatch, keys);
        xsmYamlSet(merged, keys, val);
      }

      const hasNarrativeDirty = (cf.dirtyPaths || []).some(p => p.startsWith('fields.'));
      const builtNarrative = buildCreatureNarrativeContent(cf, cleanName);
      const finalContent = studioComposeContentWithSourceRules('creature', cf.sourceContent, builtNarrative, hasNarrativeDirty);

      const cleanRule = xsmYamlMerge(merged);
      studioPruneUndefinedRuleLeaves(cleanRule);

      return {
        bookMode: cf.bookMode,
        targetBook: cf.targetBook,
        newBookName: cf.newBookName,
        bindGlobal: cf.bindGlobal,
        name: cleanName,
        comment,
        content: finalContent,
        sourceContent: cf.sourceContent,
        sourceEntry: cf.sourceEntry,
        ruleFormat: cf.ruleFormat || 'preserve',
        dirtyPaths: (cf.dirtyPaths || []).slice(),
        rule: cleanRule
      };
    }

    // Fresh draft (not loaded from existing entry)
    const preserved = (cf._preservedRuleBase && typeof cf._preservedRuleBase === 'object') ? xsmYamlMerge(cf._preservedRuleBase) : {};
    delete preserved.preferences;
    const rule = Object.assign({}, preserved, {
      sizeClass: cf.sizeClass || 'medium',
      ecologicalProfile: Object.assign(
        {},
        (preserved.ecologicalProfile && typeof preserved.ecologicalProfile === 'object') ? preserved.ecologicalProfile : {},
        { preferences: prefs }
      )
    });
    if (Array.isArray(cf.regionIds) && cf.regionIds.length > 0) {
      rule.regionIds = cf.regionIds.slice();
    } else {
      delete rule.regionIds;
    }
    if (normSubIds.length > 0) {
      rule.subRegionIds = normSubIds;
    } else {
      delete rule.subRegionIds;
    }

    return {
      bookMode: cf.bookMode,
      targetBook: cf.targetBook,
      newBookName: cf.newBookName,
      bindGlobal: cf.bindGlobal,
      name: cleanName,
      comment,
      content: buildCreatureNarrativeContent(cf, cleanName),
      ruleFormat: cf.ruleFormat || 'preserve',
      dirtyPaths: (cf.dirtyPaths || []).slice(),
      rule
    };
  }

  function applyEntryToDraft(entry) {
    const cf = ensureDraft();
    if (!entry) return cf;
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) cf.targetBook = srcBook;

    cf._domain = 'creature';
    const inspected = studioInspectEntry('creature', entry, opts);
    const effEntry = (inspected && inspected.entry) || entry;
    const explicitRule = (inspected && inspected.explicitRule) || {};
    studioResetAuthoringState(cf, inspected, entry, opts);

    // 1. Strictly reset all entry-private fields, abilities, drops, and ranges first to prevent A/B card bleed
    cf.name = entry.name || effEntry.name || '';
    cf.category = '自然魔物';
    cf.lifeLevel = '第二层级';
    cf.rarity = '偶见';
    cf.sizeClass = 'medium';
    cf.imageUrl = '';
    cf.regionIds = [];
    cf.subRegionIds = [];
    cf.inferredSubRegionHint = '';
    cf.terrains = [];
    cf.schedule = '全天';
    cf.safetyMin = 0;
    cf.safetyMax = 100;
    cf.manaMin = 0;
    cf.manaMax = 100;
    cf.intensityMin = 0;
    cf.intensityMax = 100;
    cf.fields = {
      '核心定义': '',
      '生命本质': '',
      '外形': '',
      '体型': '',
      '栖息地': '',
      '生态与习性': '',
      '驯养与用途': ''
    };
    cf.abilities = [];
    cf.drops = [];

    const narrativeSource = (inspected && typeof inspected.narrativeContent === 'string' && inspected.narrativeContent)
      ? inspected.narrativeContent
      : (entry.body || entry.content || (entry.rawEntry && entry.rawEntry.content) || '');
    const parsed = parseStudioYamlFields(narrativeSource, 'creature');
    const fd = Object.assign({}, parsed.fields, effEntry.fields || {}, entry.fields || {});

    if (effEntry.classification || effEntry.category || entry.classification || entry.category || fd['生物分类']) {
      const rawCat = fd['生物分类'] || effEntry.classification || effEntry.category || entry.classification || entry.category || cf.category;
      const matchedCat = CREATURE_STUDIO_CATEGORIES.find(c => c === rawCat || c.includes(rawCat) || rawCat.includes(c));
      cf.category = matchedCat || rawCat;
    }
    if (fd['生命层级']) {
      cf.lifeLevel = fd['生命层级'];
    } else {
      const lvObj = effEntry.lifeLevel || entry.lifeLevel;
      if (lvObj && Number.isFinite(lvObj.min)) {
        const lvIdx = Math.max(1, Math.min(6, Number(lvObj.min))) - 1;
        if (CREATURE_STUDIO_LIFE_LEVELS[lvIdx]) cf.lifeLevel = CREATURE_STUDIO_LIFE_LEVELS[lvIdx];
      }
    }
    const rawRarity = fd['生态频率'] || fd['生态频度'] || fd['罕见度'] || fd['稀有度'] || effEntry.rarityLabel || entry.rarityLabel || '';
    if (rawRarity) {
      cf.rarity = (typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(rawRarity)) || rawRarity;
    } else {
      cf.rarity = '偶见';
    }

    if (explicitRule.sizeClass) cf.sizeClass = explicitRule.sizeClass;
    else if (effEntry.sizeClass || entry.sizeClass) cf.sizeClass = effEntry.sizeClass || entry.sizeClass;

    cf.imageUrl = effEntry.imageUrl || entry.imageUrl || fd['图鉴配图'] || fd['配图'] || fd['插图'] || fd['图片'] || '';

    const cleanExplicit = xsmYamlMerge(explicitRule);
    delete cleanExplicit.preferences;
    cf._preservedRuleBase = cleanExplicit;

    if (Array.isArray(explicitRule.regionIds)) {
      cf.regionIds = explicitRule.regionIds.slice();
    } else if (effEntry.geography && Array.isArray(effEntry.geography.regionIds) && effEntry.geography.regionIds.length) {
      cf.regionIds = effEntry.geography.regionIds.slice();
    } else if (entry.geography && Array.isArray(entry.geography.regionIds) && entry.geography.regionIds.length) {
      cf.regionIds = entry.geography.regionIds.slice();
    } else {
      cf.regionIds = [];
    }

    // Only explicit rule.subRegionIds becomes a hard gate in the draft; inferred habitat landmarks stay a hint!
    if (Array.isArray(explicitRule.subRegionIds)) {
      cf.subRegionIds = explicitRule.subRegionIds.slice();
    } else {
      cf.subRegionIds = [];
    }
    const landmarkSrc = Array.isArray(effEntry.habitatLandmarks) ? effEntry.habitatLandmarks : entry.habitatLandmarks;
    const geoSrc = effEntry.geography || entry.geography;
    const inferredLandmarks = Array.isArray(landmarkSrc)
      ? landmarkSrc.map(x => x && x.name).filter(Boolean)
      : (geoSrc && Array.isArray(geoSrc.subRegionIds)
        ? resolveSubRegionNamesList(geoSrc.subRegionIds, opts)
        : []);
    cf.inferredSubRegionHint = inferredLandmarks.length ? [...new Set(inferredLandmarks)].join('、') : '';

    const frags = (Array.isArray(effEntry.fragments) && effEntry.fragments.length)
      ? effEntry.fragments
      : (Array.isArray(entry.fragments) ? entry.fragments : []);
    if (frags.length) {
      const abFromFrags = [];
      const drFromFrags = [];
      frags.forEach(fr => {
        if (!fr || !fr.key) return;
        const label = fr.label || fr.key;
        if (['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性'].includes(label) && fr.text) {
          cf.fields[label] = String(fr.text);
        } else if (['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性'].includes(fr.key) && fr.text) {
          cf.fields[fr.key] = String(fr.text);
        } else if ((label === '驯养与用途' || label === '互动与用途' || fr.key === '驯养与用途' || fr.key === '互动与用途' || fr.key === 'taming') && fr.text) {
          cf.fields['驯养与用途'] = String(fr.text);
        } else if ((fr.group === 'ability' || fr.key.startsWith('ability_')) && (fr.name || fr.text)) {
          abFromFrags.push({ name: String(fr.name || ''), desc: String(fr.text || '') });
        } else if ((fr.group === 'drop' || fr.key.startsWith('drop_')) && (fr.name || fr.text)) {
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
    if (parsed.nested['能力'] && parsed.nested['能力'].length) cf.abilities = parsed.nested['能力'].slice();
    if (parsed.nested['材料价值'] && parsed.nested['材料价值'].length) cf.drops = parsed.nested['材料价值'].slice();

    const ep = (explicitRule.ecologicalProfile && typeof explicitRule.ecologicalProfile === 'object')
      ? explicitRule.ecologicalProfile
      : ((effEntry.ecologicalProfile && typeof effEntry.ecologicalProfile === 'object')
        ? effEntry.ecologicalProfile
        : (entry.ecologicalProfile || {}));

    if (ep.schedule === 'day') cf.schedule = '昼行';
    else if (ep.schedule === 'night') cf.schedule = '夜行';
    else cf.schedule = '全天';

    if (Array.isArray(ep.habitatTerrain) && ep.habitatTerrain.length) {
      cf.terrains = [...new Set(ep.habitatTerrain.map(t => CREATURE_INTERNAL_TO_TERRAIN[t] || t).filter(t => CREATURE_STUDIO_TERRAINS.includes(t)))];
    } else if (cf.fields['栖息地']) {
      cf.terrains = CREATURE_STUDIO_TERRAINS.filter(t => cf.fields['栖息地'].includes(t));
    }

    // Nested ecologicalProfile.preferences takes strict precedence over legacy top-level preferences
    const nestedPrefs = (explicitRule.ecologicalProfile && explicitRule.ecologicalProfile.preferences)
      || (entry.rule && entry.rule.ecologicalProfile && entry.rule.ecologicalProfile.preferences)
      || (effEntry.rule && effEntry.rule.ecologicalProfile && effEntry.rule.ecologicalProfile.preferences)
      || (effEntry.ecologicalProfile && effEntry.ecologicalProfile.preferences)
      || (entry.ecologicalProfile && entry.ecologicalProfile.preferences);
    const fallbackLegacyTopPrefs = explicitRule.preferences || (entry.rule && entry.rule.preferences);
    const prefs = Object.assign({}, fallbackLegacyTopPrefs || {}, nestedPrefs || {});

    if (Array.isArray(prefs.safety)) {
      cf.safetyMin = studioClampNum(prefs.safety[0], 0, 100, 0);
      cf.safetyMax = studioClampNum(prefs.safety[1], 0, 100, 100);
    }
    if (Array.isArray(prefs.mana)) {
      cf.manaMin = studioClampNum(prefs.mana[0], 0, 100, 0);
      cf.manaMax = studioClampNum(prefs.mana[1], 0, 100, 100);
    }
    if (Array.isArray(prefs.intensity)) {
      cf.intensityMin = studioClampNum(prefs.intensity[0], 0, 100, 0);
      cf.intensityMax = studioClampNum(prefs.intensity[1], 0, 100, 100);
    }

    cf._hydratedSnapshot = takeCreatureFormSnapshot(cf);
    cf.dirtyPaths = [];
    return cf;
  }

  function buildCreatureSchema(cf) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    return [
      {
        type: 'grid',
        columns: '1.1fr 1fr 0.9fr',
        fields: [
          { key: 'name', type: 'text', label: '魔物真名', placeholder: '如：霜冠林枭', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-c-inp="name"' },
          { key: 'category', type: 'select', label: '生物分类', options: CREATURE_STUDIO_CATEGORIES, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="category"' },
          { key: 'lifeLevel', type: 'select', label: '生命层级', options: CREATURE_STUDIO_LIFE_LEVELS, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="lifeLevel"' }
        ]
      },
      {
        type: 'grid',
        columns: '0.8fr 1.2fr 0.8fr',
        fields: [
          { key: 'rarity', type: 'select', label: '生态频度', options: CREATURE_STUDIO_RARITIES, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="rarity"' },
          { key: 'sizeClass', type: 'select', label: '体型分档', options: CREATURE_STUDIO_SIZE_CLASSES, rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="sizeClass"' },
          { key: 'schedule', type: 'select', label: '作息偏好', options: ['全天', '昼行', '夜行'], rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-c-sel="schedule"' }
        ]
      },
      { key: 'imageUrl', type: 'text', label: '图鉴配图外链（http/https 直链）', placeholder: 'https://i.ibb.co/...', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-c-inp="imageUrl"' },
      { key: 'regionIds', type: 'multiselect', label: '栖息大区（多选）', options: resolveStudioRegionOptions(opts), rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-c-region' },
      {
        key: 'subRegionIds',
        type: 'multiselect',
        enhancedGroupSearch: true,
        label: '精细栖息子区限定（可选硬门控，留空按栖息地自然语言与大区匹配）',
        hint: cf && cf.inferredSubRegionHint ? `原书文本推断亲和地标（未勾选时不作硬门控）：${cf.inferredSubRegionHint}` : '',
        options: resolveStudioSubRegionOptions(opts),
        rowClass: 'aw-dev-row',
        chipAttr: 'data-aw-dev-c-subreg'
      },
      { key: 'terrains', type: 'multiselect', label: '栖息地貌（多选）', options: CREATURE_STUDIO_TERRAINS, rowClass: 'aw-dev-row', chipAttr: 'data-aw-dev-c-terrain' },
      {
        type: 'rule-box',
        summary: '生态三轴偏好（按所选格式同步写入自然 YAML 或 <%# astaria-creature-rules:v1 %>）',
        bodyClass: 'aw-dev-range-grid',
        fields: [
          { type: 'slider-range', key: 'c_safety', label: '生境安全', minKey: 'safetyMin', maxKey: 'safetyMax', min: 0, max: 100, minAttrs: 'data-aw-dev-c-rule-min="safety"', maxAttrs: 'data-aw-dev-c-rule-max="safety"' },
          { type: 'slider-range', key: 'c_mana', label: '魔力浓度', minKey: 'manaMin', maxKey: 'manaMax', min: 0, max: 100, minAttrs: 'data-aw-dev-c-rule-min="mana"', maxAttrs: 'data-aw-dev-c-rule-max="mana"' },
          { type: 'slider-range', key: 'c_intensity', label: '气候剧烈', minKey: 'intensityMin', maxKey: 'intensityMax', min: 0, max: 100, minAttrs: 'data-aw-dev-c-rule-min="intensity"', maxAttrs: 'data-aw-dev-c-rule-max="intensity"' }
        ]
      },
      ...CREATURE_STUDIO_TEXT_KEYS.map(k => ({
        key: `fields.${k}`,
        type: 'textarea',
        label: k,
        rowClass: 'aw-dev-row',
        controlClass: 'aw-dev-ta',
        controlStyle: 'min-height:38px',
        extraAttrs: `data-aw-dev-c-ta="${esc(k)}"`
      })),
      {
        type: 'kv-list',
        key: 'abilities',
        label: '能力列表（自动对应 ability_0..N）',
        addLabel: '+ 新增能力',
        addAttrs: 'data-aw-dev-c-add-ability="1"',
        namePlaceholder: '能力名',
        descPlaceholder: '能力效果描写',
        nameAttrPrefix: 'data-aw-dev-c-ab-name',
        descAttrPrefix: 'data-aw-dev-c-ab-desc',
        delAttrPrefix: 'data-aw-dev-c-del-ability'
      },
      {
        type: 'kv-list',
        key: 'drops',
        label: '材料价值（自动对应 drop_0..N）',
        addLabel: '+ 新增材料',
        addAttrs: 'data-aw-dev-c-add-drop="1"',
        namePlaceholder: '材料名',
        descPlaceholder: '用途/价值描写',
        nameAttrPrefix: 'data-aw-dev-c-dr-name',
        descAttrPrefix: 'data-aw-dev-c-dr-desc',
        delAttrPrefix: 'data-aw-dev-c-del-drop'
      }
    ];
  }

  function renderPreview(previewEl, form) {
    const cf = form || ensureDraft();
    if (!previewEl) return;
    const UI = getUI();
    const opts = getOpts();
    const payload = buildPayload(cf, true);
    const preview = opts.api?.authoring?.previewEntry
      ? opts.api.authoring.previewEntry('creature', payload)
      : { title: payload.comment, content: payload.content, diagnostics: cf._sourceDiagnostics || [], canSave: true };
    const masked = Boolean(UI.devCreatureMaskPreview);

    let radarHtml = '';
    let liveDiags = [];
    if (opts.api?.authoring?.evaluateDraftLive) {
      try {
        const live = opts.api.authoring.evaluateDraftLive('creature', payload);
        if (live && Array.isArray(live.diagnostics)) liveDiags = live.diagnostics;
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

    const previewDiags = (preview && Array.isArray(preview.diagnostics))
      ? preview.diagnostics
      : (liveDiags.length ? liveDiags : (cf._sourceDiagnostics || []));
    const canSave = preview && typeof preview.canSave === 'boolean'
      ? preview.canSave
      : !previewDiags.some(d => d && d.severity === 'error');
    const rawContent = preview.content != null ? preview.content : payload.content;
    const entryTitle = preview.title || payload.comment;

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
        <button type="button" class="aw-chip ${masked ? 'aw-chip--on' : ''}" data-aw-dev-c-mask-toggle="1">${masked ? '首遇近距遮罩态（点此切全解锁）' : '全解锁态（点此预览首遇遮罩）'}</button>
      </div>
      ${radarHtml}
      <div class="aw-lore-sec aw-codex-reader--${esc(UI.codexTheme || 'journal')}" style="border-style:solid">
        <div class="aw-card-title"><span>${esc(cf.name || '未命名魔物')}</span><span class="aw-tag-pill">${esc(cf.category)}</span><span class="aw-tag-pill">${esc(cf.lifeLevel)}</span><span class="aw-tag-pill" data-aw-rarity-tier="${esc((typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(cf.rarity)) || cf.rarity || '偶见')}">${esc((typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(cf.rarity)) || cf.rarity || '偶见')}</span></div>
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
      ${studioRenderRawAndDiagnosticsHtml(entryTitle, rawContent, 'creature')}
      ${renderStudioExportedJsonBlock(UI)}
    `;

    const img = previewEl.querySelector('.aw-codex-img');
    if (img) img.onerror = () => { if (img.parentElement) img.parentElement.style.display = 'none'; };
    const maskBtn = previewEl.querySelector('[data-aw-dev-c-mask-toggle="1"]');
    if (maskBtn) {
      maskBtn.onclick = ev => {
        ev.stopPropagation();
        UI.devCreatureMaskPreview = !UI.devCreatureMaskPreview;
        renderPreview(previewEl, cf);
      };
    }

    studioBindRawEditorAndDiagnostics({
      previewEl,
      formDiv: previewEl.parentElement,
      form: cf,
      domain: 'creature',
      diagnostics: previewDiags,
      canSave,
      onRawChange: (nextRaw, rawEditorEl) => {
        const reInspected = studioInspectEntry('creature', { name: cf.name, comment: entryTitle, content: nextRaw }, opts);
        if (reInspected) {
          cf._baselineExplicitRule = xsmYamlMerge(reInspected.explicitRule || {});
          cf._sourceFormat = reInspected.sourceFormat || 'plain';
          cf._sources = reInspected.sources || {};
          cf._sourceDiagnostics = reInspected.diagnostics || [];
        }
        const rawDiv = previewEl.querySelector('[data-aw-dev-raw="1"]');
        const nextPayload = buildPayload(cf, true);
        const nextPreview = opts.api?.authoring?.previewEntry
          ? opts.api.authoring.previewEntry('creature', nextPayload)
          : { content: nextRaw, diagnostics: reInspected?.diagnostics || [], canSave: !(reInspected?.diagnostics || []).some(d => d.severity === 'error') };
        if (rawDiv) rawDiv.textContent = nextPreview.content || nextRaw;
        const diagBox = previewEl.querySelector('[data-aw-dev-diagnostics="1"]');
        if (diagBox) {
          studioMountDiagnosticsDom(diagBox, nextPreview.diagnostics || [], ln => studioFocusRawLine(previewEl, ln));
        }
        cf._lastDiagnostics = nextPreview.diagnostics || [];
        cf._lastCanSave = nextPreview.canSave !== false;
        if (rawEditorEl && typeof rawEditorEl.focus === 'function') rawEditorEl.focus();
      }
    });
  }

  function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const opts = getOpts();
    const cf = ensureDraft();
    if (!cf.targetBook && books.length) cf.targetBook = books[0];
    const schema = buildCreatureSchema(cf);

    formDiv.innerHTML = `${renderStudioWorldbookSection(cf, books)}${studioRenderFormatBarHtml(cf)}${renderSchemaFormHtml(schema, cf)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-c-save="1">保存魔物到所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-c-reset="1">清空表单</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(cf.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, cf);
    syncBooksAsync(cf);

    bindStudioWorldbookEvents(formDiv, cf, rebuildStudio);
    studioBindFormatBarEvents(formDiv, cf, () => {
      renderPreview(previewDiv, cf);
    });
    bindSchemaFormEvents(formDiv, schema, cf, (_vals, _key, meta) => {
      cf._rawOverrideContent = null;
      if (meta && meta.structural) rebuildStudio();
      else renderPreview(previewDiv, cf);
    });

    const resetC = formDiv.querySelector('[data-aw-dev-c-reset="1"]');
    if (resetC) {
      resetC.onclick = ev => {
        ev.stopPropagation();
        UI.devCreatureForm = createDefaultCreatureForm(cf);
        studioResetAuthoringState(UI.devCreatureForm, null, null);
        UI.devCreatureForm._hydratedSnapshot = null;
        rebuildStudio();
      };
    }

    const saveC = formDiv.querySelector('[data-aw-dev-c-save="1"]');
    if (saveC) {
      saveC.onclick = ev => {
        ev.stopPropagation();
        const payload = buildPayload(cf, false);
        if (!payload.name) { setActiveStatus(formDiv, 'creature', '请填写魔物真名'); return; }
        if (!opts.api?.authoring?.saveEntry) { setActiveStatus(formDiv, 'creature', '当前环境缺少 authoring.saveEntry 接口'); return; }
        if (cf._lastCanSave === false) {
          const firstErr = (cf._lastDiagnostics || []).find(d => d && d.severity === 'error');
          setActiveStatus(formDiv, 'creature', `规则校验未通过（${firstErr ? firstErr.message : '存在错误'}），已阻断保存`);
          return;
        }
        Promise.resolve(opts.api.authoring.saveEntry('creature', payload)).then(res => {
          if (!res || !res.ok) {
            if (res && Array.isArray(res.diagnostics) && res.diagnostics.length) {
              cf._exportErrorDiagnostics = res.diagnostics;
              renderPreview(previewDiv, cf);
            }
            const firstDiag = res && Array.isArray(res.diagnostics) && res.diagnostics.find(d => d && d.severity === 'error');
            setActiveStatus(formDiv, 'creature', (res && res.error) || (firstDiag && firstDiag.message) || '写入失败：存在未修正的规则错误');
            return;
          }
          syncSavedEntryToCodex('creature', payload.name);
          setActiveStatus(formDiv, 'creature', `✓ 已${res.replaced ? '更新' : '新增'}魔物 ${res.entryName} -> ${res.bookName || res.book || ''}`);
        });
      };
    }
  }

  function buildExportSpec() {
    const cf = ensureDraft();
    return { domain: 'creature', entries: [buildPayload(cf, true)], manifest: null, fileName: cf.name || cf.newBookName || 'astaria-creature' };
  }

  return {
    id: 'creature',
    ensureDraft,
    buildPayload,
    applyEntryToDraft,
    renderPreview,
    mountPane,
    buildExportSpec
  };
}

module.exports = {
  CREATURE_STUDIO_CATEGORIES,
  createCreatureStudioPlugin
};
