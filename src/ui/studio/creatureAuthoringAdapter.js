const {
  studioClampNum,
  parseStudioYamlFields,
  studioInspectEntry,
  studioResetAuthoringState,
  studioMarkDirtyPath,
  studioPruneUndefinedRuleLeaves,
  studioComposeContentWithSourceRules,
  normalizeStudioSubRegionIds,
  resolveSubRegionNamesList,
  xsmYamlMerge,
  xsmYamlGet,
  xsmYamlSet,
  xsmYamlEqual
} = require('./studioShared');
const { REGIONS } = require('../../regions');
const { CREATURE_RARITIES, normalizeCreatureRarity } = require('../../creatures');

const creatureAuthoringCategories = [
  '自然魔物',
  '自然魔物-亚龙类',
  '元素生物',
  '不死生物',
  '异种魔物',
  '魔造生物',
  '自然魔物-传说级'
];

const creatureAuthoringLifeLevels = [
  '第一层级',
  '第二层级',
  '第三层级',
  '第四层级',
  '第五层级',
  '第六层级'
];

const creatureAuthoringRarities = Array.isArray(CREATURE_RARITIES) && CREATURE_RARITIES.length
  ? [...CREATURE_RARITIES]
  : ['常见', '偶见', '罕见', '奇珍', '传说'];

const creatureAuthoringSizeClasses = [
  ['tiny', '微小型 (<1.2m)'],
  ['medium', '中小型 (1.2-3.5m)'],
  ['large', '大型 (3.5-12m · 禁入城镇)'],
  ['colossal', '超巨型 (>=12m · 仅限开阔荒野)']
];

const creatureAuthoringTerrains = [
  '森林', '草原', '农田', '山地', '高山', '沙漠', '雪原', '沼泽', '河湖',
  '海岸', '海洋', '火山', '城镇', '工坊', '洞窟', '遗迹', '战场', '圣地', '空域'
];

const creatureAuthoringTerrainToInternal = {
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

const creatureAuthoringInternalToTerrain = {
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

const creatureAuthoringTextKeys = ['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性', '驯养与用途'];

function creatureAuthoringCreateDefaultForm(baseBook) {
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

function creatureAuthoringTakeSnapshot(cf, opts) {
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
    fields: Object.fromEntries(creatureAuthoringTextKeys.map(k => [k, String((cf.fields && cf.fields[k]) || '')])),
    abilities: (cf.abilities || []).map(a => ({ name: String((a && a.name) || ''), desc: String((a && a.desc) || '') })),
    drops: (cf.drops || []).map(d => ({ name: String((d && d.name) || ''), desc: String((d && d.desc) || '') }))
  };
}

function creatureAuthoringBuildNarrative(cf, cleanName, opts) {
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

function creatureAuthoringBuildPayload(cf, forEval, opts) {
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

    if (String(cf.sizeClass || 'medium') !== snap.sizeClass) studioMarkDirtyPath(cf, 'sizeClass');
    if (!xsmYamlEqual(cf.regionIds || [], snap.regionIds)) studioMarkDirtyPath(cf, 'regionIds');
    if (!xsmYamlEqual(normSubIds, snap.subRegionIds)) studioMarkDirtyPath(cf, 'subRegionIds');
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
      studioMarkDirtyPath(cf, sources['ecologicalProfile.schedule'] || wantsStruct
        ? 'ecologicalProfile.schedule'
        : 'fields.生态与习性');
    }
    if (!xsmYamlEqual(cf.terrains || [], snap.terrains)) {
      studioMarkDirtyPath(cf, sources['ecologicalProfile.habitatTerrain'] || wantsStruct
        ? 'ecologicalProfile.habitatTerrain'
        : 'fields.栖息地');
    }

    if (String(cf.name || '') !== snap.name) studioMarkDirtyPath(cf, 'fields.真名');
    if (String(cf.category || '') !== snap.category) studioMarkDirtyPath(cf, 'fields.生物分类');
    if (String(cf.lifeLevel || '') !== snap.lifeLevel) studioMarkDirtyPath(cf, 'fields.生命层级');
    if (String(cf.rarity || '') !== snap.rarity) studioMarkDirtyPath(cf, 'fields.生态频度');
    if (String(cf.imageUrl || '') !== snap.imageUrl) studioMarkDirtyPath(cf, 'fields.图鉴配图');
    creatureAuthoringTextKeys.forEach(k => {
      if (String((cf.fields && cf.fields[k]) || '') !== snap.fields[k]) studioMarkDirtyPath(cf, `fields.${k}`);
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
    const terrainInternal = (cf.terrains || []).map(t => creatureAuthoringTerrainToInternal[t]).filter(Boolean);
    const candidatePatch = {
      sizeClass: cf.sizeClass || 'medium',
      regionIds: (Array.isArray(cf.regionIds) && cf.regionIds.length > 0) ? cf.regionIds.slice() : undefined,
      subRegionIds: normSubIds.length > 0 ? normSubIds : undefined,
      ecologicalProfile: {
        schedule: schedInternal,
        habitatTerrain: terrainInternal.length ? terrainInternal : undefined,
        preferences: prefs
      }
    };
    for (const p of dirtyRules) {
      xsmYamlSet(merged, p.split('.'), xsmYamlGet(candidatePatch, p.split('.')));
    }

    const hasNarrativeDirty = (cf.dirtyPaths || []).some(p => p.startsWith('fields.'));
    const builtNarrative = creatureAuthoringBuildNarrative(cf, cleanName, opts);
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
  if (Array.isArray(cf.regionIds) && cf.regionIds.length > 0) rule.regionIds = cf.regionIds.slice();
  else delete rule.regionIds;
  if (normSubIds.length > 0) rule.subRegionIds = normSubIds;
  else delete rule.subRegionIds;

  return {
    bookMode: cf.bookMode,
    targetBook: cf.targetBook,
    newBookName: cf.newBookName,
    bindGlobal: cf.bindGlobal,
    name: cleanName,
    comment,
    content: creatureAuthoringBuildNarrative(cf, cleanName, opts),
    ruleFormat: cf.ruleFormat || 'preserve',
    dirtyPaths: (cf.dirtyPaths || []).slice(),
    rule
  };
}

function creatureAuthoringApplyEntryToDraft(entry, ensureDraft, opts) {
  const cf = ensureDraft();
  if (!entry) return cf;
  const srcBook = entry._world || entry.world || entry.book || '';
  if (srcBook) cf.targetBook = srcBook;

  cf._domain = 'creature';
  const inspected = studioInspectEntry('creature', entry, opts);
  const effEntry = (inspected && inspected.entry) || entry;
  const explicitRule = (inspected && inspected.explicitRule) || {};
  studioResetAuthoringState(cf, inspected, entry, opts);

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
    cf.category = creatureAuthoringCategories.find(c => c === rawCat || c.includes(rawCat) || rawCat.includes(c)) || rawCat;
  }
  if (fd['生命层级']) cf.lifeLevel = fd['生命层级'];
  else {
    const lvObj = effEntry.lifeLevel || entry.lifeLevel;
    if (lvObj && Number.isFinite(lvObj.min)) {
      const lvIdx = Math.max(1, Math.min(6, Number(lvObj.min))) - 1;
      if (creatureAuthoringLifeLevels[lvIdx]) cf.lifeLevel = creatureAuthoringLifeLevels[lvIdx];
    }
  }
  const rawRarity = fd['生态频率'] || fd['生态频度'] || fd['罕见度'] || fd['稀有度'] || effEntry.rarityLabel || entry.rarityLabel || '';
  cf.rarity = rawRarity
    ? ((typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(rawRarity)) || rawRarity)
    : '偶见';

  if (explicitRule.sizeClass) cf.sizeClass = explicitRule.sizeClass;
  else if (effEntry.sizeClass || entry.sizeClass) cf.sizeClass = effEntry.sizeClass || entry.sizeClass;
  cf.imageUrl = effEntry.imageUrl || entry.imageUrl || fd['图鉴配图'] || fd['配图'] || fd['插图'] || fd['图片'] || '';

  const cleanExplicit = xsmYamlMerge(explicitRule);
  delete cleanExplicit.preferences;
  cf._preservedRuleBase = cleanExplicit;

  if (Array.isArray(explicitRule.regionIds)) cf.regionIds = explicitRule.regionIds.slice();
  else if (effEntry.geography && Array.isArray(effEntry.geography.regionIds) && effEntry.geography.regionIds.length) cf.regionIds = effEntry.geography.regionIds.slice();
  else if (entry.geography && Array.isArray(entry.geography.regionIds) && entry.geography.regionIds.length) cf.regionIds = entry.geography.regionIds.slice();

  if (Array.isArray(explicitRule.subRegionIds)) cf.subRegionIds = explicitRule.subRegionIds.slice();
  const landmarkSrc = Array.isArray(effEntry.habitatLandmarks) ? effEntry.habitatLandmarks : entry.habitatLandmarks;
  const geoSrc = effEntry.geography || entry.geography;
  const inferredLandmarks = Array.isArray(landmarkSrc)
    ? landmarkSrc.map(x => x && x.name).filter(Boolean)
    : (geoSrc && Array.isArray(geoSrc.subRegionIds) ? resolveSubRegionNamesList(geoSrc.subRegionIds, opts) : []);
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
      if (['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性'].includes(label) && fr.text) cf.fields[label] = String(fr.text);
      else if (['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性'].includes(fr.key) && fr.text) cf.fields[fr.key] = String(fr.text);
      else if ((label === '驯养与用途' || label === '互动与用途' || fr.key === '驯养与用途' || fr.key === '互动与用途' || fr.key === 'taming') && fr.text) cf.fields['驯养与用途'] = String(fr.text);
      else if ((fr.group === 'ability' || fr.key.startsWith('ability_')) && (fr.name || fr.text)) abFromFrags.push({ name: String(fr.name || ''), desc: String(fr.text || '') });
      else if ((fr.group === 'drop' || fr.key.startsWith('drop_')) && (fr.name || fr.text)) drFromFrags.push({ name: String(fr.name || ''), desc: String(fr.text || '') });
    });
    if (abFromFrags.length) cf.abilities = abFromFrags;
    if (drFromFrags.length) cf.drops = drFromFrags;
  }

  ['核心定义', '生命本质', '外形', '体型', '栖息地', '生态与习性'].forEach(k => {
    if (fd[k] != null) cf.fields[k] = String(fd[k]);
  });
  if (fd['驯养与用途'] != null || fd['互动与用途'] != null) cf.fields['驯养与用途'] = String(fd['驯养与用途'] != null ? fd['驯养与用途'] : fd['互动与用途']);
  if (parsed.nested['能力'] && parsed.nested['能力'].length) cf.abilities = parsed.nested['能力'].slice();
  if (parsed.nested['材料价值'] && parsed.nested['材料价值'].length) cf.drops = parsed.nested['材料价值'].slice();

  const ep = (explicitRule.ecologicalProfile && typeof explicitRule.ecologicalProfile === 'object')
    ? explicitRule.ecologicalProfile
    : ((effEntry.ecologicalProfile && typeof effEntry.ecologicalProfile === 'object')
      ? effEntry.ecologicalProfile
      : (entry.ecologicalProfile || {}));
  cf.schedule = ep.schedule === 'day' ? '昼行' : (ep.schedule === 'night' ? '夜行' : '全天');
  if (Array.isArray(ep.habitatTerrain) && ep.habitatTerrain.length) {
    cf.terrains = [...new Set(ep.habitatTerrain.map(t => creatureAuthoringInternalToTerrain[t] || t).filter(t => creatureAuthoringTerrains.includes(t)))];
  } else if (cf.fields['栖息地']) {
    cf.terrains = creatureAuthoringTerrains.filter(t => cf.fields['栖息地'].includes(t));
  }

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

  cf._hydratedSnapshot = creatureAuthoringTakeSnapshot(cf, opts);
  cf.dirtyPaths = [];
  return cf;
}

const CREATURE_STUDIO_CATEGORIES = creatureAuthoringCategories;
const CREATURE_STUDIO_LIFE_LEVELS = creatureAuthoringLifeLevels;
const CREATURE_STUDIO_RARITIES = creatureAuthoringRarities;
const CREATURE_STUDIO_SIZE_CLASSES = creatureAuthoringSizeClasses;
const CREATURE_STUDIO_TERRAINS = creatureAuthoringTerrains;
const CREATURE_STUDIO_TEXT_KEYS = creatureAuthoringTextKeys;

module.exports = {
  CREATURE_STUDIO_CATEGORIES,
  CREATURE_STUDIO_LIFE_LEVELS,
  CREATURE_STUDIO_RARITIES,
  CREATURE_STUDIO_SIZE_CLASSES,
  CREATURE_STUDIO_TERRAINS,
  CREATURE_STUDIO_TEXT_KEYS,
  creatureAuthoringCreateDefaultForm,
  creatureAuthoringTakeSnapshot,
  creatureAuthoringBuildNarrative,
  creatureAuthoringBuildPayload,
  creatureAuthoringApplyEntryToDraft
};
