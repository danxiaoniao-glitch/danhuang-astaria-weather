const {
  studioClampNum,
  studioReadEntryFields,
  studioInspectEntry,
  studioResetAuthoringState,
  studioMarkDirtyPath,
  studioPruneUndefinedRuleLeaves,
  studioComposeContentWithSourceRules,
  studioResolveHydratedName,
  studioBuildEntryTitle,
  resolveStudioBiomeOptions,
  normalizeStudioSubRegionIds,
  resolveSubRegionNamesList,
  xsmYamlMerge,
  xsmYamlGet,
  xsmYamlSet,
  xsmYamlEqual
} = require('./studioShared');
const { REGIONS } = require('../../regions');
const { CREATURE_RARITIES, CREATURE_RARITY_ALIASES, CREATURE_FRAGMENT_FIELDS, CREATURE_AUTHORING_CATEGORIES, CREATURE_AUTHORING_LIFE_LEVELS, CREATURE_AUTHORING_SIZE_OPTIONS } = require('../../catalog/creatureEcologyCatalog');
const creatureAuthoringTextKeys = CREATURE_FRAGMENT_FIELDS.filter(([key])=>key!=='occultProperty').map(([,label])=>label);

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
      '外观特征': '',
      '体型': '约 2.2 米，矫健修长',
      '出现地貌': '',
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

function creatureAuthoringNormalizeRarity(value, opts) {
  const fn = opts?.api?.authoring?.normalizeCreatureRarity;
  if (typeof fn === 'function' && typeof value === 'string') return fn(value) || value;
  const label = String(value || '').trim();
  return CREATURE_RARITIES.includes(label) ? label : (CREATURE_RARITY_ALIASES[label] || value);
}

function creatureAuthoringResolveBiome(value, opts) {
  const fn = opts?.api?.environment?.biomeLexResolve;
  if (typeof fn === 'function' && typeof value === 'string') return fn(value);
  return null;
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
  const habitatText = String(cf.fields['出现地貌'] || cf.fields['栖息地'] || '').trim() || autoHabitatParts.join('的') || '全大陆荒野';
  const rawHabits = String(cf.fields['生态与习性'] || '').trim();
  const schedNote = cf.schedule === '昼行' ? '昼行活跃' : (cf.schedule === '夜行' ? '夜行活跃' : '');
  const habitsText = (schedNote && !rawHabits.includes(schedNote))
    ? [rawHabits, schedNote].filter(Boolean).join('；')
    : rawHabits;

  const lines = [`${cleanName || '未命名魔物'}:`];
  lines.push(`  生物分类: ${cf.category || '自然魔物'}`);
  lines.push(`  生命层级: ${cf.lifeLevel || '第二层级'}`);
  const normRarity = creatureAuthoringNormalizeRarity(cf.rarity, opts) || cf.rarity || '偶见';
  if (cf.rarity) lines.push(`  生态频度: ${normRarity}`);
  if (cf._explicitRarityWeight !== undefined && cf._explicitRarityWeight !== null && cf._explicitRarityWeight !== '') {
    lines.push(`  稀有权重: ${cf._explicitRarityWeight}`);
  }
  const cleanImg = String(cf.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
  if (/^https?:\/\/[^\s"'<>]+$/i.test(cleanImg)) lines.push(`  图鉴配图: ${cleanImg}`);
  if (String(cf.fields['核心定义'] || '').trim()) lines.push(`  核心定义: ${String(cf.fields['核心定义']).trim()}`);
  if (String(cf.fields['生命本质'] || '').trim()) lines.push(`  生命本质: ${String(cf.fields['生命本质']).trim()}`);
  if (String(cf.fields['外观特征'] || cf.fields['外形'] || '').trim()) lines.push(`  外观特征: ${String(cf.fields['外观特征'] || cf.fields['外形']).trim()}`);
  if (String(cf.fields['体型'] || '').trim()) lines.push(`  体型: ${String(cf.fields['体型']).trim()}`);
  lines.push(`  出现地貌: ${habitatText}`);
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
  const comment = studioBuildEntryTitle({
    sourceEntry: cf.sourceEntry,
    rawEntry: cf.rawEntry,
    fallbackTitle: cf.comment,
    hydratedName: cf._hydratedSnapshot ? cf._hydratedSnapshot.name : '',
    entryPrefix: '[DLC][魔物]',
    allowUntaggedComment: true,
    name: cleanName,
    placeholder: '未命名魔物'
  });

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
    const terrainInternal = (cf.terrains || []).map(value => creatureAuthoringResolveBiome(value, opts)).filter(Boolean);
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
    const finalContent = studioComposeContentWithSourceRules('creature', cf.sourceContent, builtNarrative, hasNarrativeDirty, opts?.api);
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
    ...(cf.sourceEntry ? { sourceEntry: cf.sourceEntry } : {}),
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

  cf.name = studioResolveHydratedName(entry, effEntry, '[DLC][魔物]');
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
    '外观特征': '',
    '体型': '',
    '出现地貌': '',
    '生态与习性': '',
    '驯养与用途': ''
  };
  cf.abilities = [];
  cf.drops = [];

  const narrativeSource = (inspected && typeof inspected.narrativeContent === 'string' && inspected.narrativeContent)
    ? inspected.narrativeContent
    : (entry.body || entry.content || (entry.rawEntry && entry.rawEntry.content) || '');
  const parsed = studioReadEntryFields(opts?.api, 'creature', narrativeSource, cf.name);
  const fd = Object.assign({}, parsed.fields, effEntry.fields || {}, entry.fields || {});

  if (effEntry.classification || effEntry.category || entry.classification || entry.category || fd['生物分类']) {
    const rawCat = fd['生物分类'] || effEntry.classification || effEntry.category || entry.classification || entry.category || cf.category;
    cf.category = CREATURE_AUTHORING_CATEGORIES.find(c => c === rawCat || c.includes(rawCat) || rawCat.includes(c)) || rawCat;
  }
  if (fd['生命层级']) cf.lifeLevel = fd['生命层级'];
  else {
    const lvObj = effEntry.lifeLevel || entry.lifeLevel;
    if (lvObj && Number.isFinite(lvObj.min)) {
      const lvIdx = Math.max(1, Math.min(6, Number(lvObj.min))) - 1;
      if (CREATURE_AUTHORING_LIFE_LEVELS[lvIdx]) cf.lifeLevel = CREATURE_AUTHORING_LIFE_LEVELS[lvIdx];
    }
  }
  const authoredRarity = fd['生态频率'] || fd['生态频度'] || fd['罕见度'] || fd['稀有度'] || '';
  const rarityLabelSource = effEntry.rarityLabelSource || entry.rarityLabelSource || (authoredRarity ? 'authored' : 'inferred');
  const rawRarity = authoredRarity || (rarityLabelSource === 'authored' ? (effEntry.rarityLabel || entry.rarityLabel || '') : '');
  cf.rarityLabelSource = rarityLabelSource;
  cf.rarityPreview = rarityLabelSource === 'authored' ? '' : (effEntry.rarityLabel || entry.rarityLabel || '');
  cf.rarity = rawRarity
    ? (creatureAuthoringNormalizeRarity(rawRarity, opts) || rawRarity)
    : '';
  cf._explicitRarityWeight = effEntry.explicitRarityWeight ?? entry.explicitRarityWeight
    ?? explicitRule.baseWeight ?? fd['稀有权重'] ?? fd['基础权重'] ?? fd['权重'];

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
      if (['核心定义', '生命本质', '外观特征', '外形', '体型', '出现地貌', '栖息地', '生态与习性'].includes(label) && fr.text) cf.fields[label === '外形' ? '外观特征' : label === '栖息地' ? '出现地貌' : label] = String(fr.text);
      else if (['核心定义', '生命本质', '外观特征', '外形', '体型', '出现地貌', '栖息地', '生态与习性'].includes(fr.key) && fr.text) cf.fields[fr.key === '外形' ? '外观特征' : fr.key === '栖息地' ? '出现地貌' : fr.key] = String(fr.text);
      else if ((label === '驯养与用途' || label === '互动与用途' || fr.key === '驯养与用途' || fr.key === '互动与用途' || fr.key === 'taming') && fr.text) cf.fields['驯养与用途'] = String(fr.text);
      else if ((fr.group === 'ability' || fr.key.startsWith('ability_')) && (fr.name || fr.text)) abFromFrags.push({ name: String(fr.name || ''), desc: String(fr.text || '') });
      else if ((fr.group === 'drop' || fr.key.startsWith('drop_')) && (fr.name || fr.text)) drFromFrags.push({ name: String(fr.name || ''), desc: String(fr.text || '') });
    });
    if (abFromFrags.length) cf.abilities = abFromFrags;
    if (drFromFrags.length) cf.drops = drFromFrags;
  }

  [['核心定义','核心定义'], ['生命本质','生命本质'], ['外观特征','外观特征'], ['外形','外观特征'], ['体型','体型'], ['出现地貌','出现地貌'], ['栖息地','出现地貌'], ['生态与习性','生态与习性']].forEach(([source, target]) => {
    if (fd[source] != null && !cf.fields[target]) cf.fields[target] = String(fd[source]);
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
    const biomeOptions = resolveStudioBiomeOptions(opts);
    const biomeLabelById = Object.fromEntries(biomeOptions);
    const biomeLabels = biomeOptions.map(([, label]) => label);
    cf.terrains = [...new Set(ep.habitatTerrain.map(t => biomeLabelById[creatureAuthoringResolveBiome(t, opts)] || t).filter(t => biomeLabels.includes(t)))];
  } else if (cf.fields['出现地貌']) {
    cf.terrains = resolveStudioBiomeOptions(opts).map(([, label]) => label).filter(t => cf.fields['出现地貌'].includes(t));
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

const CREATURE_STUDIO_CATEGORIES = CREATURE_AUTHORING_CATEGORIES;
const CREATURE_STUDIO_LIFE_LEVELS = CREATURE_AUTHORING_LIFE_LEVELS;
const CREATURE_STUDIO_RARITIES = CREATURE_RARITIES;
const CREATURE_STUDIO_SIZE_CLASSES = CREATURE_AUTHORING_SIZE_OPTIONS;
const CREATURE_STUDIO_TEXT_KEYS = creatureAuthoringTextKeys;

module.exports = {
  CREATURE_STUDIO_CATEGORIES,
  CREATURE_STUDIO_LIFE_LEVELS,
  CREATURE_STUDIO_RARITIES,
  CREATURE_STUDIO_SIZE_CLASSES,
  CREATURE_STUDIO_TEXT_KEYS,
  creatureAuthoringCreateDefaultForm,
  creatureAuthoringTakeSnapshot,
  creatureAuthoringBuildNarrative,
  creatureAuthoringBuildPayload,
  creatureAuthoringApplyEntryToDraft
};
