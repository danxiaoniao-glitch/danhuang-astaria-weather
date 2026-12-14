const { domainFrozenDto } = require('./domainRegistry');
// Perf memoization for read-only replay paths (WeakMap keys die with their source object).
const AW_THIN_REPLAY_CACHE = new WeakMap();
const AW_REGION_DETAIL_VIEW_CACHE = new WeakMap();
const { hostHasLiveChatSource, hostIsUserMessage, hostIsCompletedChatMessage, hostIsCompletedAssistant } = require('./hostResolver');
const { resolveSafetySite, projectPhysicalTempC, buildBlackboardBase, projectSiteSafety, isEnvironmentCrossTickAxis } = require('./envKernel');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION } = require('./versioning');
const { DEFAULT_CDN_REPO, createCdnVersionChecker, loadCdnConfig, saveCdnConfig, fetchAndRunCdnBundle } = require('./cdnUpdater');
const { evaluateUpdateState, compareSemVer } = require('./versioning');
const { evaluatePhenology, createPhenologyDomain } = require('./phenology');
const { isEnvironmentTextConfigRow, readWorldbookEnvironmentText } = require('./environmentTextConfig');
const { scanActiveWorldbooks, parseBracketPair, extractGeoPatchesFromLorebooks, loreGeoMetadataOnly, normalizeMacroCategory, getLoreAuthorSource, loreScannerEvaluateEphemeris,
  findBracketedLoreTerms, readLoreDossier, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID, BASE_REGIONS, resolveLocation } = require('./regions');
const { getEffectiveGeo, getGeoRevision, applyEffectiveGeoPatches, normalizeGeoPatchPayload, locateNormalizedPoint, getSubRegionShape,
  getActiveCustomLandmarks, setGeoLandmarkProvider, effGeoLandmarkBinding, effGeoLandmarkRecord, effGeoCleanLandmark, effGeoCanonical, effGeoName, effGeoError, CUSTOM_LANDMARK_KEY } = require('./effectiveGeo');
const { evaluateCreature, extractPublicAppearance, plantRemoteKey } = require('./creatures');
const { biomeLexTable, biomeLexResolve, biomeLexScan } = require('./biomeLexicon');
const { normalizeCreatureRarity } = require('./catalog/creatureEcologyCatalog');
const { createMaterialDomain, buildPlantEcologySlice, computeRegionalPlantRumorPool } = require('./floraMaterialPool');
const { createCreatureDomain, CREATURE_POOL_MODES, buildCreatureBluePrompt, creatureSelectRemoteHook, appendCreatureBlueLines,
  appendCreatureDisclosureRule, buildWorldAppearPrompt, buildRegionalRumorPrompt, computeRegionalRumorPool, creatureBroadRumorContext, buildCreatureRadarView } = require('./creaturePool');
const { PENDING_NEAR_INSPECTIONS_KEY } = require('./storageAdapter');
const { CREATURE_JOURNAL_KEY, loadCreatureJournal, replayCreatureJournal, creatureLitKeys } = require('./creatureJournal');
const { hashStr, poolModeMultiplier } = require('./poolKernel');
const { poolAdmMatchGeo, poolAdmParseGeo } = require('./poolAdmission');
const { parseWorldTime, resolveOpeningTime } = require('./calendar');
const { computeWorldWeather, computeRegionSubRegions, weatherProjectCurrentObservation, evaluateEntryRadar, extractChasedPhenomena, resolveDisplayMoistLabel, createWeatherDomain } = require('./engine');
const {
  saveWeatherToChat, readWeatherHistory, loadCodex, recordCodexFromSnapshot,
  loadMemoBook, ackMemoTurn, buildTurnKey, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker,
  tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync, listMemoVaultSnapshots,
  saveMemoVaultSnapshot, setMemoShare, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, importMemoDiaryText, exportMemoDiaryText,
  loadChasePins, toggleChasePin, loadBlacklist, saveBlacklist, toggleBlacklist, clearBlacklist,
  loadMutedPool, saveMutedPool, toggleMutedPool, clearMutedPool, loadPoolPolicy, savePoolPolicy,
  loadMemoShare, clearMemoShare, loadRealismMode, saveRealismMode,
  loadWeatherBracket, saveWeatherBracket, loadContinentBrief, saveContinentBrief,
  loadSubRegionBrief, saveSubRegionBrief, loadPureChassisMode, savePureChassisMode,
  loadOccultSystemEnabled, saveOccultSystemEnabled, syncOccultWorldbooks,
  getRealismTokenStats, estimateTextTokens, STORY_YIELD_RULE,
  formatSnapshotTimestamp, capturePresentCharacters, extractStorySnippetForMemo, readRecentSignalChat,
  OCCULT_CHAT_KEY
} = require('./bridge');
const { createAuthoringRegistry, readDomainManifests, createManifestDomain } = require('./authoringRegistry');
const { registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots } = require('./catalog/authoringCatalog');
const { createImpactRegistry, buildImpactIndex, collectImpactContributions } = require('./impactBridge');
const { createVglRegistry, runVirtualGreenLightTurn, readNextTurnCues, prepareNextTurnCuesPatch,
  queueNextTurnCue, ackNextTurnCues, w3EntryRef, w3RefKey, w3NarrativeOnly, W3_CUE_VAR } = require('./virtualGreenLight');

function turnApiNormalizeCreatureRarity(value) {
  if (typeof value !== 'string') throw new TypeError('Invalid creature rarity');
  return normalizeCreatureRarity(value);
}
function turnApiBiomeLexResolve(value) {
  if (typeof value !== 'string') throw new TypeError('Invalid biome');
  return biomeLexResolve(value);
}
function turnApiBiomeLexScan(raw, tags = []) {
  if (typeof raw !== 'string' || (typeof tags !== 'string' && !Array.isArray(tags))
    || (Array.isArray(tags) && tags.some(tag => typeof tag !== 'string'))) throw new TypeError('Invalid biome scan arguments');
  return biomeLexScan(raw, tags);
}

function turnAuditPromptBlocks(text, items) {
  const ranges = [];
  for (const item of items) {
    for (const fragment of item.fragments || [item.text]) {
      if (!fragment) continue;
      let start = text.indexOf(fragment);
      while (start >= 0) {
        const end = start + fragment.length;
        if (!ranges.some(range => start < range.end && end > range.start)) {
          ranges.push({ start, end, domain: item.domain, channel: item.channel, name: item.name });
          break;
        }
        start = text.indexOf(fragment, start + 1);
      }
    }
  }
  const tags = [...text.matchAll(/^<(\w+)>\r?$/gm)].filter(match =>
    ['weather_current', 'weather_lore', 'memo_page_shown', 'creature_ecology', 'world_materials', 'world_books'].includes(match[1]));
  const blocks = [];
  const addBlock = (start, end, item) => {
    if (start === end) return;
    const section = tags.findLast(match => match.index <= start)?.[1] ?? 'slot';
    blocks.push({ section, ...(item && { domain: item.domain, channel: item.channel, name: item.name }), text: text.slice(start, end) });
  };
  let offset = 0;
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    for (const match of tags) {
      if (match.index > offset && match.index < range.start) {
        addBlock(offset, match.index);
        offset = match.index;
      }
    }
    addBlock(offset, range.start);
    addBlock(range.start, range.end, range);
    offset = range.end;
  }
  for (const match of tags) {
    if (match.index > offset) { addBlock(offset, match.index); offset = match.index; }
  }
  addBlock(offset, text.length);
  return blocks;
}

function turnAuditReport({ turnCtx, snapshot, evaluated, prompts, rendered, patch, catalogs, scanWarnings, revision, occultEnabled }) {
  const delivered = [];
  const skipped = [];
  const injectedPayloads = [];
  const location = snapshot.location || {};
  const time = snapshot.time || {};
  const current = snapshot.currentRegion;
  const micro = snapshot.currentSubRegion;
  const { creature, material, phenology } = evaluated.outputs;
  const virtual = evaluated.delivery?.audit;
  const addSkip = (domain, name, reason) => skipped.push({ domain, name, reason });
  const reasons = {
    fixed_cycle: '星历周期规律在场', regional_brief: '作为周边或全大陆天象参考', disaster_stage: '宿主灾厄调度进入当前阶段',
    phenology_context: '当前环境存在现象变化', companion_rail: '伴生日常微池抽中', encounter_continuation: '沿用当前场景的生灵遭遇',
    directory: '玩家查询本地生物名录', green_light: '近期正文点名已收录生灵', manual_cue: '玩家主动投递', memo_share: '玩家主动分享手账页面'
  };
  const addItems = (items, slotId, text, matched) => {
    for (const item of items || []) {
      const fragments = item.fragments || [item.text];
      if (!fragments.length || !fragments.every(fragment => fragment && text.includes(fragment))) continue;
      matched.push(item);
      const candidate = item.domain === 'weather' && item.scope !== 'global' && snapshot.auditDraws?.find(draw =>
        draw.channel === item.scope && draw.regionId === location.regionId
        && (item.scope === 'local' || draw.subRegionId === (current?.activeSubRegionId || null)))?.candidates.find(row => row.picked && row.name === item.name);
      const probability = item.probability ?? candidate?.probability;
      const weight = item.weight ?? candidate?.weight;
      const metrics = [Number.isFinite(weight) && `weight=${+weight.toPrecision(5)}`, Number.isFinite(probability) && `prob=${+(probability * 100).toFixed(4)}%`].filter(Boolean);
      const reason = item.reason ?? (item.channel === 'random_pool' ? '随机池加权抽中' : reasons[item.channel] || '已写入注入槽');
      const body = fragments.join('\n');
      delivered.push({ domain: item.domain, name: item.name, channel: item.channel, slotId,
        reason: metrics.length ? `${reason} (${metrics.join(', ')})` : reason,
        ...(Number.isFinite(weight) && { weight }), ...(Number.isFinite(probability) && { probability }),
        estimatedChars: body.length, estimatedTokens: estimateTextTokens(body) });
    }
  };
  for (const { slotId, varKey, label } of rendered.auditSlots || []) {
    const text = patch[varKey]?.text;
    if (!text) continue;
    const chars = text.length;
    const tokens = estimateTextTokens(text);
    const start = delivered.length;
    const matched = [];
    if (slotId === 'weather') addItems(prompts.weatherAuditItems, slotId, text, matched);
    if (slotId === 'creature') addItems(creature?.auditItems, slotId, text, matched);
    if (slotId === 'extensions') {
      for (const output of Object.values(evaluated.outputs)) {
        if (!output?.auditCustomDraw) continue;
        for (const item of output.auditItems || []) {
          if (text.includes(item.text)) addItems([item], slotId, text, matched);
          else addSkip(item.domain, item.name, '扩展汇总 Token预算截断');
        }
      }
    }
    addItems(virtual?.delivered.filter(row => row.slotId === slotId), slotId, text, matched);
    const blocks = turnAuditPromptBlocks(text, matched);
    injectedPayloads.push({ slotId, varKey, label, text, blocks, estimatedChars: chars, estimatedTokens: tokens });
    const context = blocks.filter(block => !block.channel).map(block => block.text).join('');
    if (context || delivered.length === start) delivered.push({ domain: 'base', slotId,
      name: slotId === 'weather' ? '环境底色' : label,
      channel: slotId === 'weather' ? 'climate_base' : 'slot_context',
      reason: slotId === 'weather' ? '当前地点、时令、天气与叙事边界' : '注入槽上下文与叙事边界',
      estimatedChars: context.length, estimatedTokens: estimateTextTokens(context) });
  }
  skipped.push(...(virtual?.skipped || []));
  if (turnCtx.pureChassisMode) addSkip('base', '非底盘注入', '纯底盘模式已开启');
  for (const [domain, result] of Object.entries(evaluated.journals)) {
    if (!result.policy.enabled) addSkip(domain, '域投递', '域开关关闭');
  }
  for (const [domain, rows] of Object.entries(catalogs)) {
    for (const entry of rows || []) {
      if (entry.disabled || entry.admission?.channel !== 'codex_only') continue;
      addSkip(entry.subkind === 'plant' ? 'plant' : domain, entry.name, '仅图鉴(codex_only)不入随机池');
    }
  }
  const entryOnSite = snapshot.environment?.location || location;
  const weatherCandidates = new Set((current?.candidates || []).map(row => row.name));
  for (const entry of catalogs.weather || []) {
    if (entry.disabled || entry.admission?.channel === 'codex_only' || weatherCandidates.has(entry.name)
      || delivered.some(row => row.domain === 'weather' && row.name === entry.name)) continue;
    const months = entry.rule?.time?.months;
    const periods = entry.rule?.time?.periods;
    if ((entry.v2GeoScope && !poolAdmMatchGeo(entry.v2GeoScope, entryOnSite))
      || (months?.length && !months.includes(time.month)) || entry.rule?.time?.excludedMonths?.includes(time.month)
      || (periods?.length && !periods.includes(time.periodId) && !(snapshot.eternalNight && periods.includes('night')))) {
      addSkip('weather', entry.name, '地区或时令不匹配');
    }
  }
  for (const entry of phenology?.entries || []) {
    if (entry.disabled || entry.admission?.channel === 'codex_only') continue;
    const remaining = phenology.cooldownRemainingSlots?.[entry.id];
    if (remaining > 0) addSkip('phenology', entry.name, `冷却中（剩余${remaining}时段）`);
    else if (entry.active && entry.rule?.severity === 'extreme' && phenology.regionGuardRemainingSlots > 0) {
      addSkip('phenology', entry.name, `大区极端现象保护冷却（剩余${phenology.regionGuardRemainingSlots}时段）`);
    } else if (entry.siteMatches === false) addSkip('phenology', entry.name, '地区、时令或场景条件不匹配');
  }
  for (const row of material?.rows || []) {
    if (row.entry?.disabled || row.entry?.admission?.channel === 'codex_only' || (row.siteMatched && row.seasonMatched)) continue;
    addSkip(row.subkind === 'plant' ? 'plant' : 'material', row.name, '地区或时令不匹配');
  }
  for (const row of creature?.view?.companion?.rows || []) {
    if (row.reason === 'disabled' && turnCtx.wakeConfig?.companionMaxPerTurn === 0) addSkip('companion', row.entry.name, '达到分域上限');
    else if (row.reason === 'cooldown') addSkip('companion', row.entry.name, `冷却中（剩余${row.cooldownRemaining}轮）`);
    else if (['geography', 'site', 'physical'].includes(row.reason)) addSkip('companion', row.entry.name, '地区或生境不匹配');
  }
  for (const row of creature?.view?.rows || []) {
    if (row.weight > 0 || row.entry.disabled || row.entry.admission?.channel === 'codex_only' || row.entry.admission?.channel === 'companion') continue;
    const gates = row.gates?.filter(gate => !gate.ok);
    if (row.poolBlock) addSkip('creature', row.entry.name, row.poolBlock);
    else if (gates?.length) addSkip('creature', row.entry.name, `生境或活动门槛不匹配：${gates.map(gate => gate.reason || gate.label || gate.key).filter(Boolean).join('；')}`);
  }
  const wildCooldown = creature?.auditDraws?.find(draw => draw.channel === 'wild_encounter')?.cooldownRemaining;
  if (wildCooldown) addSkip('creature', '野生遭遇池', `冷却中（剩余${wildCooldown}轮，防重抽）`);
  const coord = { msgId: turnCtx.msgId, regionId: location.regionId ?? null, region: current?.name ?? null,
    subRegionId: location.subRegionId ?? null, subRegion: micro?.name ?? location.subRegion?.name ?? null,
    landmark: location.landmark?.name ?? entryOnSite.landmarkName ?? null, place: location.raw || location.landmark?.name || micro?.name || current?.name || '未知地点',
    biomes: entryOnSite.biomes || [], month: time.month ?? null, season: time.season ?? null,
    period: time.periodId ?? null, periodLabel: time.periodLabel ?? null,
    macroWeather: { base: current?.base?.label ?? null, special: current?.special?.name ?? null },
    microWeather: { base: micro?.base?.label ?? snapshot.environment?.weather?.label ?? null, special: snapshot.localSurprise?.name ?? micro?.special?.name ?? null },
    occultEnabled, wakeQuota: turnCtx.wakeConfig ?? null };
  const diagnostics = [...scanWarnings];
  for (const entries of Object.values(catalogs)) for (const entry of entries) {
    const source = getLoreAuthorSource(entry);
    for (const issue of entry.diagnostics || []) diagnostics.push({
      code: issue.code, severity: issue.severity ?? 'warning', line: issue.line ?? null,
      fieldPath: issue.fieldPath ?? issue.field ?? null, message: issue.message ?? issue.code,
      name: entry.name, uid: entry.sourceUid ?? source?.uid ?? null, source: entry.sourceWorld ?? source?._world ?? ''
    });
  }
  const greenLightHits = virtual?.greenLightHits || [];
  const poolDraws = [...(snapshot.auditDraws || []), phenology?.auditDraw, ...(creature?.auditDraws || []),
    ...Object.values(evaluated.outputs).flatMap(output => output?.auditCustomDraw ? [output.auditCustomDraw] : [])].filter(Boolean);
  const poolCandidates = [...poolDraws.filter(draw => draw.domain !== 'companion').flatMap(draw =>
    draw.candidates.map(row => ({ domain: draw.domain, channel: draw.channel, regionId: draw.regionId ?? null,
      subRegionId: draw.subRegionId ?? null, ...(draw.draw != null && { draw: draw.draw }), ...row }))),
    ...(creature?.auditCandidates || [])];
  for (const draw of poolDraws) for (const row of draw.excluded || []) addSkip(draw.domain, row.name, row.reason);
  const totals = { delivered: delivered.length, skipped: skipped.length, greenLightHits: greenLightHits.length, scanWarnings: diagnostics.length,
    poolCandidates: poolCandidates.length, poolDraws: poolDraws.length,
    injectedPayloads: injectedPayloads.length,
    estimatedChars: injectedPayloads.reduce((sum, slot) => sum + slot.estimatedChars, 0),
    estimatedTokens: injectedPayloads.reduce((sum, slot) => sum + slot.estimatedTokens, 0) };
  return domainFrozenDto({ revision, timestamp: new Date().toISOString(), floor: turnCtx.msgId, coord,
    delivered, skipped, greenLightHits, scanWarnings: diagnostics, poolCandidates, poolDraws, injectedPayloads, totals });
}

function turnFoldAuditCandidates(candidates) {
  const groups = new Map();
  for (const row of candidates) {
    if (row.domain !== 'weather' || row.channel !== 'macro' || row.picked || !row.subRegionId) {
      groups.set(Symbol(), row);
      continue;
    }
    const { domain, channel, id, name, reason, probabilityBasis, regionId, subRegionId, probability, weight, start, end } = row;
    const key = JSON.stringify([domain, channel, id ?? name, reason, probabilityBasis]);
    let group = groups.get(key);
    if (!group) groups.set(key, group = { ...row, scopes: [] });
    group.scopes.push({ regionId, subRegionId, probability, weight, start, end });
  }
  return [...groups.values()].map(row => {
    if (!row.scopes || row.scopes.length < 2) {
      const { scopes, ...single } = row;
      return single;
    }
    const { regionId, subRegionId, probability, weight, start, end, ...shared } = row;
    return { ...shared, scopeCount: shared.scopes.length };
  });
}

function turnLogAudit(report, logger = globalThis.console) {
  const { coord, totals } = report;
  // Keep the public DTO detailed; console views avoid listing each candidate again in every subregion draw.
  const candidates = turnFoldAuditCandidates(report.poolCandidates);
  const draws = report.poolDraws.map(({ candidates, ...draw }) => ({ ...draw, candidateCount: candidates.length }));
  const title = `[Astaria Debug] 本轮注入审计 | ${coord.place}·${coord.month ?? '?'}月·${coord.periodLabel || coord.period || '未知时段'} | 注入 ${totals.delivered} 条 (约 ${totals.estimatedTokens} Tokens)`;
  const print = (logger?.info || logger?.log)?.bind(logger);
  const grouped = typeof logger?.groupCollapsed === 'function' && typeof logger?.groupEnd === 'function';
  try {
    if (grouped) logger.groupCollapsed(title, coord);
    else print?.(title, coord);
    for (const [label, rows] of [['实际注入及触发原因', report.delivered], ['虚拟蓝灯命中线索', report.greenLightHits],
      ['被拦截/跳过及原因', report.skipped], ['随机池/伴生微池候选及结果', candidates],
      ['逐次抽签与落选原因', draws], ['世界书解析告警', report.scanWarnings]]) {
      if (rows.length || label === '实际注入及触发原因') print?.(`[${label}]`, rows);
    }
    print?.('[实际注入正文]');
    for (const slot of report.injectedPayloads) {
      print?.(`[${slot.slotId}] ${slot.varKey}`);
      for (const block of slot.blocks) {
        print?.(`[${[block.section, block.channel, block.name].filter(Boolean).join(' · ')}]`);
        print?.('%s', block.text);
      }
    }
  } finally {
    if (grouped) logger.groupEnd();
  }
}

// Effects are data returned by a descriptor, not mutations applied by that descriptor.
function turnW3ApplyModifiers(spec, modifiers, envView, blackboard, snapshot, turnCtx) {
  if (!modifiers) return {envView,blackboard,effects:[]};
  const permitted = new Set(spec.modifierAxes || (spec.id === 'creature'
    ? ['axis.temperature','axis.moisture','axis.mana','axis.intensity','axis.safety','ecology.multiplier'] : []));
  const {environmentPatch,ecologyMultiplier,nextEffects} = modifiers;
  const axes = { ...envView.axes };
  let changed = false;
  for (const [key, value] of Object.entries(environmentPatch?.axes || {})) {
    const axis = `axis.${key}`;
    if (Number.isFinite(value) && permitted.has(axis) && isEnvironmentCrossTickAxis(axis)) {
      axes[key] = Math.min(100, Math.max(0, value));
      changed = true;
    }
  }
  if (changed) envView = domainFrozenDto(projectSiteSafety({ ...envView, axes }, axes.safety));
  const ecology = { ...blackboard.ecology, ...envView.ecology };
  if (Number.isFinite(ecologyMultiplier)&&permitted.has('ecology.multiplier')) ecology.multiplier=Math.min(10,Math.max(.05,ecologyMultiplier));
  blackboard=Object.freeze({...blackboard,base:Object.freeze({...blackboard.base,environment:envView}),ecology:Object.freeze(ecology)});
  const effects = [];
  const slot = envView.time?.totalSlots;
  if (Number.isSafeInteger(slot) && Number.isSafeInteger(turnCtx.msgId)) for (const effect of Array.isArray(nextEffects)?nextEffects:[]) {
    if (!permitted.has(effect?.axis) || !Number.isFinite(effect.offset)) continue;
    if (!isEnvironmentCrossTickAxis(effect.axis)) continue;
    if (!Number.isSafeInteger(effect.expiresAt) || effect.expiresAt<slot || effect.expiresAt>slot+1440) continue;
    effects.push({...effect,sourceDomain:spec.id});
  }
  return {envView,blackboard,effects};
}

function turnVglMetadata(descriptors) {
  return Object.fromEntries(descriptors.filter(spec => spec.vglDomain).map(spec => [spec.id, spec.vglDomain]));
}

function turnPlantRemoteHook(entry, context, snapshot, seed) {
  const hook = creatureSelectRemoteHook(entry, context);
  const appearance = extractPublicAppearance(entry, { anonymous: true });
  const hidden = [entry.name, ...(entry.aliases || [])].filter(Boolean);
  const observable = text => {
    const parts = String(text || '').split(/[；;。！？\n]/)[0].split(/[，,]/);
    const clauses = [];
    for (const part of parts) {
      if (!part || /[|｜<>]|剥开|切开|掰开|研磨|服用|烘烤|药|入味|功效|用途|炼制|治疗|解毒|食用|采摘|咀嚼|内服|毒性|配方/.test(part)
          || hidden.some(name => part.includes(name)) || clauses.join('，').length + part.length > 55) break;
      clauses.push(part);
    }
    return clauses.join('，');
  };
  const text = (hook.matched && observable(hook.text)) || observable(appearance) || '远处植被间有一抹难辨的轮廓';
  const slice = buildPlantEcologySlice(entry, snapshot, seed);
  const label = slice.toxicLabel || slice.label;
  return { text: label ? `${text}；切面参考:${label}` : text };
}

function turnPublicMaterialNames(entry, litKeys, materials, impacts) {
  const names = new Set();
  for (const part of entry.fragments || []) {
    if (part.group === 'drop' && litKeys.includes(part.key) && part.name) names.add(part.name);
  }
  for (const item of materials || []) {
    if (!item.name || item.disabled || item.admission?.wikiEligible === false || item.admission?.reason === 'xsm_rule_error'
      || item.occultExclusive || item.w3?.occultExclusive || item.hidden || item.secret || item.public === false) continue;
    const sources = String(item.sourceCreature || item.fields?.['来源生物'] || '').split(/[、，,；;]/).map(name => name.trim());
    if (sources.includes(entry.name) || impacts.some(hit => hit.domain === 'material' && hit.sourceDomain === 'creature'
      && hit.sourceName === entry.name && hit.targetName === item.name)) names.add(item.name);
  }
  return [...names].filter(name => typeof name === 'string' && !/[<>|\n：:]/.test(name) && name.length <= 16).slice(0, 2);
}

function createTurnCoordinator({ domains, pools, injection, estimateTokens, phenologyExtensions }) {
  // Pre-registry embedders supplied bare built-in evaluators. Borrow only their
  // coordination contract, never sampling, persistence, or lifecycle methods.
  const legacyFactories = new Map([[ 'weather', createWeatherDomain ], [ 'creature', createCreatureDomain ],
    [ 'material', createMaterialDomain ], [ 'phenology', createPhenologyDomain ]]);
  const orderedSpecs = () => domains.ordered().map(spec => {
    if (domains.activeDomains || spec.capabilities != null || !legacyFactories.has(spec.id)) return spec;
    const builtin = legacyFactories.get(spec.id)();
    const keys = ['capabilities','impactSources','impactTargets','applyModifiers','preparePressureReplay','signalExports','signalAliases','signalMappings'];
    return { ...Object.fromEntries(keys.filter(key => key in builtin).map(key => [key, builtin[key]])), ...spec };
  });
  const has = (spec, cap) => (spec.capabilities || []).includes(cap);
  function turnW3CollectCurrentImpacts(snapshot, outputs, active, catalogs, impactIndex) {
    const sourceRows = [];
    const addPickedSource = (entry, sourceDomain) => {
      if (!entry || sourceRows.some(row => row.entry === entry && row.sourceDomain === sourceDomain)) return;
      sourceRows.push({ entry, sourceDomain, appliesAtSlot: snapshot.time?.totalSlots });
    };
    for (const spec of active) {
      const catalog = catalogs[spec.id], output = outputs[spec.id];
      if (!output) continue;
      for (const entry of spec.impactSources?.({catalog, snapshot, output}) || []) addPickedSource(entry, spec.id);
    }
    return collectImpactContributions(sourceRows, impactIndex, { location: snapshot.location, appliesAtSlot: snapshot.time?.totalSlots }).contributions;
  }
  function evaluateDomains(turnCtx, envView, history, vars, snapshot) {
    const pressureWrites = new Map();
    const mergePressure = (pressure, slots, provider) => {
      for (const [slot, reading] of Object.entries(slots)) {
        pressure[slot] = reading?.value ?? reading;
        if (!pressureWrites.has(slot)) pressureWrites.set(slot, new Map());
        pressureWrites.get(slot).set(provider.id, pressure[slot]);
      }
    };
    history = history.filter(row => row.generated !== false);
    const frozenSnapshot = domainFrozenDto(snapshot);
    const outputs = {};
    const journals = {};
    const crossTickEffects = [];
    let activeImpacts = [];
    history = (history || []).filter(row=>row && (!Number.isSafeInteger(turnCtx.msgId) || row.msgId == null || Number(row.msgId)<turnCtx.msgId));
    let blackboard = buildBlackboardBase({snapshot:{...snapshot,msgId:turnCtx.msgId},history});
    let currentEnvView = blackboard.base.environment;
    const preparedPressure = new Map();
    // Pressure is a declared capability, not a singleton phenology role. Keep the
    // legacy `preparedReplay` DTO for each provider while merging their exported
    // slot readings into the shared blackboard without changing existing DTOs.
    const ensurePressureReplay = provider => {
      if (!provider) return null;
      if (preparedPressure.has(provider.id)) return preparedPressure.get(provider.id);
      const phaseSnapshot = Object.freeze({ ...frozenSnapshot, environment: currentEnvView });
      const catalog = catalogs[provider.id];
      const replayHook = provider.preparePressureReplay || provider.prepareReplay;
      const replay = typeof replayHook === 'function'
        ? replayHook({ snapshot: phaseSnapshot, history, catalog, blackboard, turnCtx, extensions: phenologyExtensions }) ?? null
        : null;
      preparedPressure.set(provider.id, replay);
      return replay;
    };
    const ensurePressure = () => {
      const pressure = { ...(blackboard.base.pressure || {}) };
      let found = false;
      for (const provider of pressureProviders) {
        const slots = ensurePressureReplay(provider)?.slots;
        if (!slots) continue;
        found = true;
        mergePressure(pressure, slots, provider);
      }
      if (found) blackboard = Object.freeze({...blackboard,base:Object.freeze({...blackboard.base,pressure:Object.freeze(pressure)})});
    };
    const chat = turnCtx.recentChatText ?? turnCtx.chatHistory ?? turnCtx.chat;
    const recentChatText = readRecentSignalChat(chat ?? [turnCtx.recentAiTexts?.[0], turnCtx.recentUserTexts?.[0]], turnCtx.msgId);
    const specs = orderedSpecs();
    const signalExports = {};
    const policies = new Map(specs.map(spec => [spec.id, pools.getPoolPolicy(spec.id)]));
    const canEvaluate = spec => policies.get(spec.id).enabled && !(turnCtx.pureChassisMode && spec.skipSamplingInPureChassis);
    const active = domains.activeDomains?.(canEvaluate) ?? specs.filter(canEvaluate);
    const pressureProviders = active.filter(spec => spec.preparePressureReplay || spec.prepareReplay || has(spec, 'pressureProvider'));
    const activeSet = new Set(active);
    const catalogs = Object.fromEntries(active.map(spec => [spec.id, domains.getCatalog(spec.id)]));
    const impactRegistry = createImpactRegistry({defaults:false});
    for (const spec of active) {
      impactRegistry.registerDescriptor(spec);
    }
    const impactIndex = buildImpactIndex(catalogs, impactRegistry);
    const weatherId = active.find(spec => has(spec, 'weatherImpactSource'))?.id;
    const phenomenonId = active.find(spec => has(spec, 'phenologyImpactSource'))?.id;
    const monsterId = active.find(spec => has(spec, 'monsterDisclosure'))?.id;
    const resourceId = active.find(spec => has(spec, 'resourceDisclosure'))?.id;
    const metadata = turnVglMetadata(active);
    const nextTurnCues = domainFrozenDto(turnCtx.preparedCues ?? readNextTurnCues(vars, catalogs, createVglRegistry({ metadata })));
    for (const spec of specs) {
      const catalog = domains.getCatalog(spec.id);
      const policy = policies.get(spec.id);
      // Impacts are material inputs, not XSM blackboard mutations. Resolve them only
      // after weather/phenology have produced their actual picks and before material evaluates.
      if (has(spec,'impactConsumer') || spec.impactTargets?.length) activeImpacts = turnW3CollectCurrentImpacts(snapshot, outputs, active, catalogs, impactIndex);
      const events = pools.readJournal(spec.id, vars, turnCtx.msgId ?? -1);
      const journalState = pools.replay(spec.id, events);
      const silent = !activeSet.has(spec);
      if (pressureProviders.length && !silent && (has(spec, 'pressureConsumer') || spec.manifest)) ensurePressure();
      const phaseSnapshot=Object.freeze({...frozenSnapshot,environment:currentEnvView});
      const args = { turnCtx, envView:currentEnvView, blackboard, catalog, poolPolicy: policy, journalState, history,
        ...(pressureProviders.includes(spec) ? { preparedReplay: ensurePressureReplay(spec) } : {}),
        upstream: domainFrozenDto(Object.fromEntries([...(spec.consumes || []),...(spec.optionalConsumes || [])].filter(id => outputs[id]).map(id => [id, outputs[id]]))),
        promptEstimateTokens: estimateTokens };
      const signals = {};
      const aliases = {};
      const impacts = domainFrozenDto(activeImpacts);
      const readPath = path => path.split('.').reduce((value, key) => value?.[key], args.upstream);
      for (const [name, path] of Object.entries(spec.signalMappings || {})) {
        if (typeof path === 'string') {
          const value = readPath(path);
          if (value !== undefined) signals[name] = value;
        } else if (typeof path === 'function') {
          const value = path({ upstream:args.upstream, blackboard, impacts });
          if (value !== undefined) signals[name] = value;
        }
      }
      for (const [alias, source] of Object.entries(spec.signalAliases || {})) {
        const value = source === '$impacts' ? impacts : readPath(source);
        if (value !== undefined) aliases[alias] = value;
      }
      const signalCtx = Object.freeze({ envView:currentEnvView, blackboard, snapshot:phaseSnapshot,
        ...Object.assign({}, ...Object.keys(args.upstream).map(id => signalExports[id])), ...aliases,
        signals:domainFrozenDto(signals), impacts, upstreamContext:args.upstream, upstream:args.upstream,
        prevPhenomena:blackboard.prevPhenomena, activeCrossTickEffects:blackboard.activeCrossTickEffects,
        recentChatText:Object.freeze(recentChatText),
        occultSystemEnabled: typeof vars?.astaria_occult_system_enabled === 'boolean' ? vars.astaria_occult_system_enabled
          : turnCtx.occultSystemEnabled === true,
        nextTurnCues });
      Object.assign(args, { snapshot: phaseSnapshot, signalCtx, journalEvents: domainFrozenDto(events) });
      const blocked = canEvaluate(spec) && silent;
      const result = blocked ? undefined : silent ? spec.evaluateSilent?.(args) : spec.evaluate(args);
      outputs[spec.id] = domainFrozenDto(result ?? {});
      if (pressureProviders.includes(spec) && result?.slots) {
        const pressure = { ...(blackboard.base.pressure || {}) };
        mergePressure(pressure, result.slots, spec);
        blackboard = Object.freeze({ ...blackboard, base: Object.freeze({ ...blackboard.base, pressure: Object.freeze(pressure) }) });
        preparedPressure.set(spec.id, { ...(preparedPressure.get(spec.id) || {}), ...result });
      }
      if (policy.enabled && !silent) {
        signalExports[spec.id] = Object.fromEntries(Object.entries(spec.signalExports || {}).map(([name, select]) => {
          const value = select({ output: outputs[spec.id], catalog });
          return [name, value === catalog || value === outputs[spec.id] ? value : domainFrozenDto(value)];
        }));
        const modifiers = spec.applyModifiers?.(outputs[spec.id],Object.freeze({blackboard,envView:currentEnvView}));
        const applied = turnW3ApplyModifiers(spec,modifiers,currentEnvView,blackboard,snapshot,turnCtx);
        currentEnvView = applied.envView;
        blackboard = applied.blackboard;
        crossTickEffects.push(...applied.effects);
      }
      journals[spec.id] = { state:journalState, policy, silent };
    }
    const resources = outputs[resourceId] || {};
    const phenomenon = outputs[phenomenonId]?.picked;
    let delivery;
    {
      const local = snapshot.currentSubRegion || snapshot.currentRegion;
      const hookCtx = local && { weatherLabel: local.base?.label || local.base?.name,
        periodId: snapshot.periodId || snapshot.time?.periodId || snapshot.period,
        ecologySeed: `${snapshot.seed || ''}|${snapshot.currentRegion?.id || snapshot.currentRegion?.regionId || ''}|${snapshot.currentSubRegion?.id || snapshot.currentSubRegion?.subRegionId || ''}|${turnCtx.msgId || 0}`,
        localEventNames: [local.special?.name, snapshot.localSurprise?.name, phenomenon?.name,
          ...(activeImpacts || []).map(item => item.sourceName)].filter(Boolean) } || {};
      if (outputs[monsterId]?.view) {
        const creature = outputs[monsterId];
        let promptText = creature.promptText || '';
        let auditItems = creature.auditItems;
        if (creature.distantEntry) {
          const hook = creatureSelectRemoteHook(creature.distantEntry, hookCtx);
          if (hook.matched) {
            const replace = text => text.replace(/(^- 前台可见：.*$)/m, `$1\n- 远景动静：${hook.text}`);
            promptText = replace(promptText);
            auditItems = auditItems?.map(row => ({ ...row, text: replace(row.text) }));
          }
          if (creature.worldAppearEntry) {
            const entry = creature.worldAppearEntry;
            const block = buildWorldAppearPrompt([{ entry, hook, unlocked: Boolean(creature.unlocked?.[entry.codexId]),
              nameUnlocked: Boolean(creature.unlocked?.[entry.codexId]),
              appearanceUnlocked: creatureLitKeys(creature.view?.fragmentLights?.[entry.codexId]).includes('appearance') }]);
            promptText = promptText.replace('</creature_ecology>', () => `${block}\n</creature_ecology>`);
          }
        }
        outputs[monsterId] = domainFrozenDto({ ...creature, promptText, auditItems });
      }
      if (!turnCtx.pureChassisMode) {
        const creature = outputs[monsterId];
        const previousVisible = w3NarrativeOnly(turnCtx.recentAiTexts?.[0] || turnCtx.latestRawAiMessage || '').slice(-800);
        const currentVisible = w3NarrativeOnly(turnCtx.recentUserTexts?.[0] || turnCtx.userText || '', false);
        const catalogRows = active.flatMap(spec => {
          const catalog = catalogs[spec.id];
          if (spec.wakeCatalogRows) return spec.wakeCatalogRows({catalog, output:outputs[spec.id]}) || [];
          if (!spec.vglDomain && !has(spec,'wakeCatalog')) return [];
          return (catalog?.all || []).map(entry => ({ entry,
            domain: entry.subkind === 'plant' ? 'creature' : spec.id,
            subkind: entry.subkind || (has(spec,'monsterDisclosure') ? 'monster' : undefined) }));
        });
        const config = turnCtx.wakeConfig || {};
        const localWeather = [local?.special, snapshot.localSurprise].filter(Boolean);
        const companion = creature?.view?.companion;
        const creatures = catalogs[monsterId]?.all || [];
        const occupied = [
          ...localWeather.map(hit => w3EntryRef(catalogs[weatherId]?.byName?.[hit.name], 'weather')),
          w3EntryRef(phenomenon, 'phenology'),
          ...[...(creature?.revealedIds || []), creature?.distantEntry?.codexId, ...(companion?.pickedRefs || [])]
            .filter(Boolean).map(id => w3EntryRef(creatures.find(row => row.codexId === id), 'creature')),
          ...[...(resources.plantNear || []), resources.plantFar].filter(Boolean)
            .map(entry => w3EntryRef(entry, 'creature', 'plant'))
        ].filter(Boolean);
        const access = (entry, ref) => ref?.subkind === 'plant'
          ? { unlocked: journals[resourceId]?.state?.seen?.includes(ref.entryId), litKeys: Object.keys(resources.sectionFloors?.[ref.entryId] || {}) }
          : { unlocked: Boolean(creature?.unlocked?.[entry.codexId]), litKeys: creatureLitKeys(creature?.view?.fragmentLights?.[entry.codexId]) };
        const publicMaterials = entry => turnPublicMaterialNames(entry, access(entry).litKeys, catalogs[resourceId]?.materials, activeImpacts || []);
        const plantFar = resources.plantFar;
        const plantFarHook = plantFar ? turnPlantRemoteHook(plantFar, hookCtx, snapshot,
          `${snapshot.seed || turnCtx.seed || 'astaria'}|${turnCtx.msgId || 0}`) : null;
        const plantFarText = plantFar ? buildWorldAppearPrompt([{ entry: plantFar, hook: plantFarHook,
          unlocked: false, nameUnlocked: false, appearanceUnlocked: false }], hookCtx) : '';
        const location = { ...currentEnvView?.location, ...snapshot.location };
        const virtual = runVirtualGreenLightTurn({ catalogRows,history,config,metadata,cues:nextTurnCues,occupied,
          calendarState: snapshot.time, site: { ...location, gateMode: currentEnvView?.ecology?.gateMode,
            landmarkTerms: [location.landmark?.name, ...(location.landmark?.aliases || []), location.city, location.siteName].filter(Boolean) },
          plantNear: resources.plantNear, plantFar: plantFarText,
          renderCreatureSlot: lines => {
            const prompt = appendCreatureDisclosureRule(appendCreatureBlueLines(creature?.promptText || '', lines));
            return prompt ? { text: `${prompt}\n${STORY_YIELD_RULE}`, raw: prompt } : { text: '', raw: '' };
          },
          resources:resources.candidates||[],resourceIntent:resources.resourceIntent===true,
          occultEnabled:(vars?.astaria_occult_system_enabled ?? turnCtx.occultSystemEnabled) === true,wakeMessages:turnCtx.wakeMessages,
          userText: currentVisible,
          previousAssistantText:previousVisible,
          estimateTokens,resolveNarrativeAccess:access,audit:turnCtx.auditInjection,
          renderMonster: entry => {
            if (!creature?.enabled) return '';
            const { unlocked, litKeys } = access(entry);
            return buildCreatureBluePrompt(entry, litKeys, { unlocked, publicMaterials: publicMaterials(entry) });
          } });
        const deliveredResources = virtual.receipts.filter(row=>row.kind==='guaranteed'||row.kind==='resource');
        delivery = virtual;
        // Only accepted receipts reserve a wake slot. Draw background rows last, outside the passive budget.
        let plantRumorRows = [];
        if (creature?.enabled && creature.rumorContext) {
          const excluded = new Set(creature.rumorExcluded);
          for (const ref of [...occupied, ...virtual.receipts.map(row => row.ref)]) {
            if (ref.domain !== 'creature') continue;
            excluded.add(ref.entryId);
            const entry = (ref.subkind === 'plant' ? catalogs[resourceId]?.plants : creatures)
              ?.find(item => w3EntryRef(item, 'creature', ref.subkind)?.entryId === ref.entryId);
            if (entry) excluded.add(entry.name);
          }
          const contextText = `${currentVisible} ${previousVisible}`;
          const policy = policies.get(monsterId);
          const monsterRows = computeRegionalRumorPool({ entries: creatures, snapshot: { ...snapshot, environment: currentEnvView },
            selected: [...excluded], contextText, publicMaterials, mutedIds: policy.mutedIds, poolModes: policy.modes });
          if (resourceId) plantRumorRows = computeRegionalPlantRumorPool(catalogs[resourceId]?.plants, currentEnvView, {
            excluded, broad: creatureBroadRumorContext(contextText), catalogs: { creatures }, policy: policies.get(resourceId),
            seed: snapshot.seed || turnCtx.seed, occultEnabled: (vars?.astaria_occult_system_enabled ?? turnCtx.occultSystemEnabled) === true });
          const rumorRows = [...monsterRows, ...plantRumorRows];
          const tail = buildRegionalRumorPrompt(rumorRows, creature.rumorContext);
          if (tail) {
            const body = virtual.creatureTextRaw || creature.promptText || '';
            const raw = body ? body.replace('</creature_ecology>', () => `${tail}\n</creature_ecology>`)
              : `<creature_ecology>\n${tail}\n</creature_ecology>`;
            // InjectionRegistry accepts receipts only when the final wire matches byte for byte.
            delivery = domainFrozenDto({ ...virtual, creatureTextRaw: raw, creatureText: `${raw}\n${STORY_YIELD_RULE}` });
            outputs[monsterId] = domainFrozenDto({ ...creature, rumorRows });
          }
        }
        if (resourceId) outputs[resourceId] = domainFrozenDto({ ...resources, plantRumorRows, pickedIds:deliveredResources.map(row=>row.ref.entryId),
          deliveredRefs:deliveredResources.map(row=>row.ref),promptText:virtual.text,virtualGreenLight:delivery });
      }

    }
    if(outputs[monsterId]?.view){
      const creature=outputs[monsterId];
      const rendered = delivery?.creatureText;
      const promptText = rendered === undefined ? appendCreatureDisclosureRule(creature.promptText || '')
        : delivery?.creatureTextRaw || '';
      outputs[monsterId]=domainFrozenDto({...creature,promptText,view:{...creature.view,promptText}});
    }
    const resolvedSnapshot = Object.freeze({...frozenSnapshot,environment:currentEnvView,
      ...(frozenSnapshot.currentRegion ? {currentRegion:Object.freeze({...frozenSnapshot.currentRegion,environment:currentEnvView})} : {})});
    const pressureSlotConflicts = Array.from(pressureWrites).filter(([, writers]) => writers.size > 1)
      .map(([slot, writers]) => ({ slot, providers: [...writers.keys()], value: blackboard.base.pressure[slot] }));
    return {outputs:Object.freeze(outputs),delivery,journals,resolvedSnapshot,safetyState:blackboard.safetyState,blackboard,crossTickEffects:domainFrozenDto(crossTickEffects),
      diagnostics: domainFrozenDto({ pressureSlotConflicts })};
  }
  function reduceJournals(turnCtx, evaluated, vars, receipts, { commitDelivery = turnCtx.allowCollect } = {}) {
    const patch = {};
    const views = {};
    const floors = {};
    for (const spec of orderedSpecs()) {
      let result = evaluated.outputs[spec.id];
      const { state, policy, silent } = evaluated.journals[spec.id];
      const catalog = domains.getCatalog(spec.id);
      if (!silent && spec.reduceDelivery) {
        result = domainFrozenDto(spec.reduceDelivery({ result, receipts: domainFrozenDto(receipts || []),
          turnCtx, commitDelivery, catalog, journalState: state }) ?? result);
      } else if (!silent && has(spec, 'resourceDisclosure') && receipts) {
        const delivered=receipts.filter(row=>row.kind==='guaranteed'||row.kind==='resource'
          || row.kind==='cue' && (row.ref?.domain==='material' || row.ref?.subkind==='plant')
          || row.kind==='passive' && row.ref?.subkind==='plant');
        result=domainFrozenDto({...result,pickedIds:delivered.map(row=>row.ref.entryId),deliveredRefs:delivered.map(row=>row.ref)});
      }
      if (!silent && !spec.reduceDelivery && has(spec, 'monsterDisclosure') && result.view) {
        const events = [...(result.events || [])];
        if (result.enabled && commitDelivery && turnCtx.allowCollect && Number.isSafeInteger(turnCtx.msgId) && turnCtx.msgId >= 0) {
          const byRef = new Map((catalog?.all || []).map(entry => [w3EntryRef(entry, 'creature')?.entryId, entry]));
          for (const receipt of receipts || []) {
            if (receipt.kind !== 'passive' || receipt.slotId !== 'creature' || receipt.ref?.subkind !== 'monster') continue;
            const entry = byRef.get(receipt.ref.entryId);
            if (!entry || result.unlocked?.[entry.codexId] || events.some(row => row.op === 'wake' && row.id === entry.codexId)) continue;
            events.push({ op: 'wake', id: entry.codexId, floor: turnCtx.msgId });
          }
        }
        if (events.length > (result.events?.length || 0)) {
          const journal = replayCreatureJournal(events, catalog.all);
          Object.assign(patch, { [CREATURE_JOURNAL_KEY]: events, astaria_creature_codex: journal.unlocked });
          result = { ...result, events, unlocked: journal.unlocked, view: { ...result.view, ...journal } };
        }
        result = domainFrozenDto({ ...result, ...(result.view.companion ? { companion: result.view.companion } : {}) });
      }
      let journalState = state;
      if (spec.persistence?.storageMode === 'namespaced' && turnCtx.allowCollect
          && policy.enabled && !silent && Number.isSafeInteger(turnCtx.msgId)) {
        const additions = spec.collectTurnEvents?.({ turnCtx, evalResult: result, journalState, catalog, commitDelivery });
        if (additions?.length) {
          const staged = pools.stageEvents(spec.id, vars, additions, turnCtx.msgId);
          journalState = staged.state;
          Object.assign(patch, staged.patch);
        }
      }
      views[spec.id] = spec.projectView?.({ catalog, evalResult: result, journalState, poolPolicy: policy }) ?? result;
      if (result.floorRecord !== undefined) floors[spec.id] = result.floorRecord;
    }
    return { views, floors, patch };
  }
  function projectPrompts(turnCtx, envView, outputs, delivery, prompts) {
    if (prompts) outputs = domainFrozenDto(Object.fromEntries(Object.entries(outputs).map(([id,result]) => {
      const spec = domains.getDescriptor?.(id);
      const prompt = spec?.composePrompt ? spec.composePrompt({ result, prompts, turnCtx, delivery }) : prompts[id] ?? result.prompt;
      return [id, {...result,prompt}];
    })));
    const rendered = injection.renderAll(turnCtx, envView, outputs, estimateTokens, delivery, id => pools.getPoolPolicy(id).enabled);
    return {receipts:[], ...rendered};
  }
  return Object.freeze({ evaluateDomains, reduceJournals, projectPrompts,
    commitAndPublish(reduced, breakdown) {
      domains.publishViews(reduced.views);
      injection.publishBreakdown(breakdown);
    } });
}

function createAstariaApi({ version, buildToken, namespaces, frozenResultMethods = [] }) {
  const trustedFrozenResults = new Set(frozenResultMethods);
  const subscriptions = new Set();
  function subscribe(topics, listener) {
    if (!Array.isArray(topics) || typeof listener !== 'function') throw new TypeError('Invalid store subscription');
    const subscription = { topics: new Set(topics), listener };
    subscriptions.add(subscription);
    return () => subscriptions.delete(subscription);
  }
  function publish(topics) {
    for (const { topics: selected, listener } of [...subscriptions]) {
      const changed = topics.filter(topic => selected.has(topic));
      if (changed.length) {
        try { listener(Object.freeze(changed)); } catch (error) { console.warn('[AstariaWeather] store subscriber failed', error); }
      }
    }
  }
  function wrapMethods(methods) {
    return Object.freeze(Object.fromEntries(Object.entries(methods).map(([name, method]) => [name,
      typeof method !== 'function' ? (name==='landmarks'&&method?wrapMethods(method):method) : (...args) => {
        const value = method(...args);
        if (trustedFrozenResults.has(method)) return value;
        if(method===getEffectiveGeo||method===getSubRegionShape||name==='resolveSignalOptions'||name==='createDefaultDevForm')return value;
        return value?.then ? value.then(domainFrozenDto) : domainFrozenDto(value);
      }])));
  }
  const api = { version, buildToken,apiVersion:'1.1.0' };
  for (const [id, methods] of Object.entries({ ...namespaces, store: { ...namespaces.store, subscribe } })) {
    api[id] = wrapMethods(methods);
  }
  return { api: Object.freeze(api), publish };
}

function createTurnRuntime({ h, STATE, chatVars, domains, pools, injection, coordinator,
  environmentExtensions, phenologyExtensions, prefsStore, readers, reportWorldbooks, isActive, versionFetcher, deferRuntimeAttachment = false }) {
  const { getLatestMessageId, readStatData, readOpeningHint, getOrCreateSeed, getEternalOverride, setEternalOverride, getMageBias, setMageBias,
    readChatSlice, readChatContext = readChatSlice, readWakeWindow, readRecentUserMessages, readRecentAssistantMessages, hasPlayerStartedStory, clearChatCache } = readers;
  let firstInvalidFloor = null;
  let clearShareOnSync = false;
  let occultHostSynced = false;
  let chatRevision = 0;
  let scanWarnings = [];
  let catalogScanCache = {};
  let ephemerisRows = [];
  let currentMeteorDays = null;
  let lastTurnDebugReport = null;
  let turnDebugRevision = 0;
  let lastPreSendAudit = null;
  const getLastTurnDebugReport = () => lastTurnDebugReport;
  const getTurnDebugSummary = () => ({ enabled: prefsStore.get('debugInjectionLog') === true,
    lastTurn: lastTurnDebugReport && { revision: lastTurnDebugReport.revision, floor: lastTurnDebugReport.floor,
      timestamp: lastTurnDebugReport.timestamp, totals: lastTurnDebugReport.totals } });
  let geoSources=[], geoBooks=new Map(), lastGeoRows=[], geoWarnings=[], pendingGeo=false, lastLandmarkSignature='[]';
  let localGeo;
  function normalizeRuntimeLocal(value) {
    if(value==null)return null;
    if(Object.hasOwn(value,'enabled')){
      if(typeof value.enabled!=='boolean')throw effGeoError('INVALID_PATCH','enabled');
      return {enabled:value.enabled,patch:normalizeGeoPatchPayload(value.patch)};
    }
    return {enabled:true,patch:normalizeGeoPatchPayload(value)};
  }
  try{localGeo=normalizeRuntimeLocal(prefsStore.getLocalGeoPatch?.());}catch{localGeo=null;}
  try{applyEffectiveGeoPatches([],localGeo);}catch{localGeo=null;applyEffectiveGeoPatches([]);}
  const { getVersionState, checkVersionUpdates } = createCdnVersionChecker(h, () => STATE.catalog?.worldbookMeta, () => {
    if (!isActive()) return;
    publishApi(['version']);
    STATE.uiCtrl?.notifyUpdated?.();
  }, versionFetcher);
  const operations = createTurnOperations();
  const resync = () => syncLatest(false, { skipCodex: true });
  let runtimeReadCache = null;
  function effectiveMaxFloor(id = getLatestMessageId()) {
    if (!hostHasLiveChatSource(h)) return undefined;
    if (Number.isSafeInteger(id) && id >= 0) return id;
    if (typeof h.getChatMessages === 'function') {
      try {
        const probe = h.getChatMessages('0-0');
        if (Array.isArray(probe) && probe.length > 0) return 0;
      } catch { /* ignore strict host validation on empty chat */ }
    }
    return -1;
  }
  function runtimeReads(maxFloor = effectiveMaxFloor(), storageRevision = chatVars.getRevision?.() ?? 0) {
    const revision = `${chatRevision}:${storageRevision}:${maxFloor ?? 'na'}`;
    if (runtimeReadCache?.revision === revision) return runtimeReadCache;
    const vars = chatVars.getSnapshot?.() || h.getVariables?.({ type: 'chat' }) || {};
    runtimeReadCache = { revision, vars, codex: loadCodex(h, maxFloor === undefined ? undefined : { maxFloor }), history: readWeatherHistory(vars) };
    return runtimeReadCache;
  }
  const varsNow = () => runtimeReads().vars;
  const occultEnabled = (vars = varsNow()) => typeof vars.astaria_occult_system_enabled === 'boolean'
    ? vars.astaria_occult_system_enabled : prefsStore.get('occultSystemEnabled') === true;
  const w3CatalogMap = () => Object.fromEntries(domains.ordered().map(spec => [spec.id, domains.getCatalog(spec.id)]));
  const cueRegistry = () => createVglRegistry({ metadata: turnVglMetadata(domains.ordered()) });
  const CODEX_MANUAL_KEY = 'astaria_codex_manual_v1';
  function normalizeCodexRef(refOrDomain, maybeEntryId, maybeSubkind) {
    const ref = refOrDomain && typeof refOrDomain === 'object' ? refOrDomain
      : { domain: refOrDomain, entryId: maybeEntryId, subkind: maybeSubkind };
    let domain = String(ref.domain || '').trim();
    let subkind = ref.subkind || null;
    let catalogDomain = domain;
    if (domain === 'plant') { subkind = 'plant'; catalogDomain = 'material'; }
    else if ((domain === 'material' || domain === 'creature') && subkind === 'plant') { domain = 'plant'; catalogDomain = 'material'; }
    const entryId = String(ref.entryId ?? ref.id ?? ref.codexId ?? ref.name ?? '').trim();
    const canonicalId = domain === 'phenology' ? entryId.replace(/^phenology:/, '') : entryId;
    return { domain: domain === 'plant' ? 'plant' : domain, subkind, catalogDomain, entryId: canonicalId, canonicalId };
  }
  function manualCodexTable() { return varsNow()[CODEX_MANUAL_KEY] || {}; }
  function patchManualCodex(ref, manual) {
    const table = JSON.parse(JSON.stringify(manualCodexTable()));
    const normalized = normalizeCodexRef(ref);
    const key = normalized.domain === 'plant' ? 'plant' : normalized.domain;
    table[key] ||= {};
    const catalog = domains.getCatalog(normalized.catalogDomain) || (normalized.domain === 'plant' ? domains.getCatalog('creature') : null);
    const entry = (catalog?.all || []).find(row => (normalized.domain !== 'plant' || row.subkind === 'plant') && [row.entryId, row.id, row.codexId, row.w3Id, row.name,
      String(row.id || '').replace(/^phenology:/, '')].filter(Boolean).map(String).includes(String(normalized.canonicalId)));
    const ids = entry
      ? [normalized.canonicalId, entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name,
        String(entry.id || '').replace(/^phenology:/, '')].filter(Boolean).map(String)
      : normalized.canonicalId ? [normalized.canonicalId] : Object.keys(table[key]);
    for (const id of new Set(ids)) table[key][id] = { ...(table[key][id] || {}), manual: Boolean(manual), firstAt: table[key][id]?.firstAt || new Date().toISOString(), floor: journalFloor() };
    chatVars.run(() => h.insertOrAssignVariables({ [CODEX_MANUAL_KEY]: table }, { type: 'chat' }));
    chatVars.invalidate?.(); runtimeReadCache = null;
    return normalized;
  }
  function getNextTurnCues() { return domainFrozenDto(readNextTurnCues(varsNow(), w3CatalogMap(), cueRegistry())); }
  function queueNextTurnCueRuntime(cue) {
    let result;
    chatVars.run(() => {
      const vars = varsNow();
      result = queueNextTurnCue(vars, cue, w3CatalogMap(), cueRegistry());
      if (result.changed) h.insertOrAssignVariables(result.patch, { type: 'chat' });
    });
    if (result?.changed) publishApi?.(['cues']);
    return domainFrozenDto(result);
  }
  function prepareNextTurnCuesPatchRuntime(identity = {}) {
    return prepareNextTurnCuesPatch(varsNow(), w3CatalogMap(), identity, cueRegistry());
  }
  function prepareNextTurnCuesRuntime(identity = {}) {
    const result = prepareNextTurnCuesPatchRuntime(identity);
    if (result.patch[W3_CUE_VAR]?.length) h.insertOrAssignVariables(result.patch, { type: 'chat' });
    return domainFrozenDto(result.prepared);
  }
  function ackNextTurnCuesRuntime(deliveryIds, msgId = getLatestMessageId()) {
    let result;
    chatVars.run(() => {
      result = ackNextTurnCues(varsNow(), deliveryIds, msgId);
      h.insertOrAssignVariables(result, { type: 'chat' });
    });
    publishApi?.(['cues']);
    return domainFrozenDto(result);
  }
  const policyFor = pools.getPoolPolicy;
  // Keep date-sensitive catalog projections out of the immutable scan cache.
  const publicCatalog = id => {
    const catalog = domains.getCatalog(id);
    const project = domains.getDescriptor?.(id)?.projectCatalog;
    return catalog && project ? domainFrozenDto(project({ catalog, snapshot: STATE.lastSnapshot })) : catalog;
  };
  const syncInjectionBridge = () => injection.ensureBridgeWorldbookSlots(h, id => policyFor(id).enabled);
  const authoring = createAuthoringRegistry(h,()=>syncLatest(true),()=>STATE.lastSnapshot,domains.getCatalog,id=>{
    const spec = domains.getDescriptor?.(id === 'plant' ? 'material' : id);
    const active = domains.activeDomains?.(provider => policyFor(provider.id).enabled) || [];
    const dependencies = new Set([...(spec?.consumes || []), ...(spec?.optionalConsumes || [])]);
    const upstream = Object.fromEntries(active.filter(provider => dependencies.has(provider.id))
      .map(provider => [provider.id, domains.getEvaluatedState(provider.id)]).filter(([, output]) => output != null));
    const exports = Object.fromEntries(active.filter(provider => Object.hasOwn(upstream, provider.id))
      .flatMap(provider => Object.entries(provider.signalExports || {}).map(([name, select]) =>
        [name, select({ output: upstream[provider.id], catalog: domains.getCatalog(provider.id) })])));
    return domainFrozenDto({ ...exports, upstream, recentChatText: readRecentSignalChat(readChatSlice(getLatestMessageId()),getLatestMessageId()) });
  }, id => !domains.getDescriptor || Boolean(domains.getDescriptor(id === 'plant' ? 'material' : id)));
  const registrations = new Map(), manifestIds = new Map();
  const pendingNearDomainCleanup = new Set();
  let manifestCount = 0, removeSummarySlot;
  function clearCreatureProjection({ clearCatalog = false } = {}) {
    Object.assign(STATE.creature, { enabled: false, ...(clearCatalog && { entries: [] }), rows: [], companion: null,
      candidates: [], pickedId: null, revealedId: null, revealedIds: [], encountered: new Set(), unlocked: {},
      woken: [], fragmentLights: {}, promptText: '', poolSummary: null, cooldownActive: false,
      scene: null, events: [], distantEntry: null, worldAppearEntry: null, guaranteedRefs: [],
      playerTier: null, playerTierOverride: null, fragmentMode: 'peek' });
  }
  // Attach side effects only after graph validation; a rejected removal keeps them intact.
  domains.bindLifecycle?.(spec => {
    const cleanups = [];
    const dispose = () => { for (const fn of cleanups.splice(0).reverse()) fn(); };
    try {
      if (spec.environmentModifier) cleanups.push(environmentExtensions.registerEnvironmentModifier({ ...spec.environmentModifier, id: spec.id }));
      if (spec.authoring || spec.manifest) cleanups.push(authoring.registerAdapter(spec.id, spec.authoring || spec.manifest));
      if (spec.manifest) {
        if (!manifestCount) removeSummarySlot = injection.registerSummarySlot();
        manifestCount++;
        cleanups.push(() => { if (--manifestCount === 0) { removeSummarySlot(); removeSummarySlot = null; } });
      }
      return () => {
        dispose();
        if (['creature', 'material'].includes(spec.id)) void scheduleNearDomainCleanup(spec.id, spec).catch(() => {});
        if (spec.id === 'creature') clearCreatureProjection({ clearCatalog: true });
      };
    } catch (error) { dispose(); throw error; }
  });
  let extensionReady = Boolean(h.AstariaWeather?.isReady);
  let extensionReadyUnsubscribe = null;
  const extensionUiKinds = Object.freeze([
    ['codexPage', 'registerCodexPage', 'unregisterCodexPage'],
    ['hudApplet', 'registerHudApplet', 'unregisterHudApplet']
  ]);
  const extensionError = error => error?.message ? String(error.message) : String(error || 'Extension attachment failed');
  function extensionAttachment(record, kind, spec) {
    let attachment = record.attachments.find(item => item.kind === kind);
    if (!attachment) {
      attachment = {domainId:record.domainId,kind,spec,status:'pending',reason:null,dispose:null,token:record.token};
      record.attachments.push(attachment);
    }
    return attachment;
  }
  function disposeExtensionAttachment(attachment) {
    if (typeof attachment.dispose !== 'function') return;
    const dispose=attachment.dispose;
    attachment.dispose=null;
    try { dispose(); } catch (error) { attachment.reason=extensionError(error); }
  }
  function rollbackExtension(record, error) {
    const reason=extensionError(error);
    for (const attachment of [...record.attachments].reverse()) {
      disposeExtensionAttachment(attachment);
      if (attachment.status === 'attached' || attachment.status === 'pending') attachment.status='failed';
      attachment.reason=attachment.reason || `rolled back: ${reason}`;
    }
    if (domains.getDescriptor(record.domainId)) {
      try { domains.unregister(record.domainId); } catch (cleanupError) { record.cleanupErrors.push(extensionError(cleanupError)); }
    }
    record.status='failed';
    record.reason=reason;
  }
  function attachExtensionUi(record) {
    const ui=h.AstariaWeather?.ui;
    for (const [kind,reg,unreg] of extensionUiKinds) {
      const definition=record.spec[kind];
      if (!definition) continue;
      const attachment=extensionAttachment(record,kind,definition);
      if (attachment.status === 'attached' || attachment.status === 'unsupported') continue;
      if (!ui || typeof ui[reg] !== 'function') {
        if (!extensionReady) { attachment.status='pending'; attachment.reason=null; continue; }
        attachment.status='unsupported';
        attachment.reason=`Missing AstariaWeather.ui.${reg}`;
        continue;
      }
      try {
        ui[reg](definition);
        attachment.status='attached';
        attachment.reason=null;
        attachment.dispose=()=>ui[unreg]?.(definition.id);
      } catch (error) {
        attachment.status='failed';
        attachment.reason=extensionError(error);
        throw error;
      }
    }
  }
  function registerExtension(spec) {
    const id=spec?.id;
    if (domains.getDescriptor(id) || registrations.has(id) || ['extensions','phenomena'].includes(id)) throw Error('Reserved or duplicate domain ID');
    if (h.AstariaWeather?.isReady) extensionReady=true;
    const record={domainId:id,spec,token:{},status:'pending',reason:null,attachments:[],cleanupErrors:[]};
    registrations.set(id,record);
    try {
      domains.registerDomain(spec);
      attachExtensionUi(record);
      record.status=record.attachments.some(item=>item.status==='pending')?'pending':'attached';
    } catch (error) {
      rollbackExtension(record,error);
      throw error;
    }
  }
  function flushExtensions() {
    extensionReady=true;
    for (const record of registrations.values()) {
      if (record.status !== 'pending') continue;
      try {
        attachExtensionUi(record);
        record.status=record.attachments.some(item=>item.status==='pending')?'pending':'attached';
      } catch (error) { rollbackExtension(record,error); }
    }
    return domainFrozenDto([...registrations.values()].map(record=>({id:record.domainId,status:record.status,
      reason:record.reason,attachments:record.attachments.map(({domainId,kind,status,reason})=>({domainId,kind,status,reason}))})));
  }
  function getExtensionStatus(id) {
    const record=registrations.get(id);
    if (!record) return null;
    return domainFrozenDto({id:record.domainId,status:record.status,reason:record.reason,
      attachments:record.attachments.map(({domainId,kind,status,reason})=>({domainId,kind,status,reason}))});
  }
  function unregisterExtension(id){
    const record=registrations.get(id);
    if (!record) return domains.unregister(id);
    if (domains.getDescriptor(id)) domains.unregister(id);
    for (const attachment of [...record.attachments].reverse()) disposeExtensionAttachment(attachment);
    registrations.delete(id);
    return true;
  }
  function attachRuntime() {
    if (typeof h.AstariaWeather?.onReady === 'function') {
      extensionReadyUnsubscribe=h.AstariaWeather.onReady(()=>{ if (isActive?.() !== false) flushExtensions(); });
    }
    if (h.AstariaWeather?.isReady) flushExtensions();
    // The implicit location resolver should not query variables or rebuild polygons in helper hot paths.
    setGeoLandmarkProvider(()=>isActive()?runtimeLandmarkCache??[]:[]);
  }
  function syncManifests(raw,options){
    const defs=readDomainManifests(raw);
    const remove=[...manifestIds.keys()].filter(id=>!defs.has(id));
    const upsert=[];
    for(const [id,m] of defs) {
      if (!manifestIds.has(id) && domains.getDescriptor(id)) continue;
      if (manifestIds.get(id)!==JSON.stringify(m)) upsert.push(createManifestDomain(m));
    }
    domains.ingest(raw,options,{remove,upsert});
    for(const id of remove) manifestIds.delete(id);
    for(const {id,manifest} of upsert) manifestIds.set(id,JSON.stringify(manifest));
  }
  const memoOperations = { loadMemoBook, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker, removeMemoSticker,
    tearMemoPage, claimInboxPaper, dismissInboxPaper, clearInboxPapers, applyMemoCodexSync, listMemoVaultSnapshots,
    saveMemoVaultSnapshot, loadMemoShare, setMemoShare, clearMemoShare, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme, importMemoDiaryText };
  const getTurnKey = (msgId = getLatestMessageId(), snapshot = STATE.lastSnapshot) => buildTurnKey(snapshot, msgId);
  const memoApi = Object.freeze({ exportMemoDiaryText, formatSnapshotTimestamp, extractStorySnippetForMemo,
    captureContext(phenomName = '') {
      const vars = varsNow() || {};
      const statData = vars.stat_data || vars;
      const aiTexts = readRecentAssistantMessages(getLatestMessageId(), 1);
      return domainFrozenDto({ characters: capturePresentCharacters(statData, aiTexts), snippet: extractStorySnippetForMemo(aiTexts, phenomName) });
    },
    capturePresentCharacters: (...args) => domainFrozenDto(capturePresentCharacters(...args)),
    getTurnKey,
    acknowledgeTurn(turnKey = getTurnKey()) {
      if (!turnKey) return;
      STATE.ackedPurpleTurnKey = turnKey;
      STATE.pendingPurpleGlow = false;
      const result = ackMemoTurn(h, turnKey);
      STATE.memoBookCtrl?.setPurpleGlow(false);
      publishApi(['memo']);
      return domainFrozenDto(result);
    }, ...Object.fromEntries(Object.entries(memoOperations).map(([name, fn]) => [name, (...args) => {
    const result = fn(h, ...args);
    if (!/^(load|list)/.test(name)) publishApi(['memo', 'codex']);
    return domainFrozenDto(result);
  }])) });
  function disclosureViewList() {
    return domains.list().flatMap(domain => Array.isArray(domain.codexViews) ? domain.codexViews : []);
  }
  let disclosureIndexCache = null;
  let disclosureIndexRevision = 0;
  function disclosureEntryForView(view, entry, codex) {
    const id = entry.entryId ?? entry.id ?? entry.codexId ?? entry.name;
    const ref = { domain: view.domain, entryId: id, ...(view.subkind ? { subkind: view.subkind } : {}) };
    const presentation = astariaApi.codex.getEntryPresentation(ref) || {};
    const aliases = [...new Set([entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name].filter(Boolean).map(String))];
    const unlocked = aliases.some(key => Boolean(codex.unlocked?.[key]));
    const imageUnmasked = aliases.some(key => codex.imageUnmasked?.[key] === true);
    const sectionFloors = {};
    const fragmentLights = {};
    for (const key of aliases) {
      if (codex.sectionFloors?.[key]) sectionFloors[key] = codex.sectionFloors[key];
      if (codex.fragmentLights?.[key]) fragmentLights[key] = codex.fragmentLights[key];
    }
    let brief = '';
    if (unlocked) {
      const dossier = readLoreDossier(entry.content || entry.body || '', view.domain, entry.name);
      brief = dossier.fields.景象 || dossier.fields.外观特征 || dossier.fields.核心定义 || dossier.fields.天象表现
        || dossier.fields.现象表现 || dossier.fields.场景表现 || dossier.fields.预报简介 || dossier.fields.地图简介
        || dossier.fields.特性与用途 || entry.summary || dossier.publicBody || '';
    } else {
      brief = entry.silhouette || (view.kind === 'weather' ? '遭遇后解锁详细档案。' : '遭遇或采集后解锁详细档案。');
    }
    const authoredGeo = presentation.authoredGeo || entry.v2GeoScope?.authoredGeo || entry.geoScope?.authoredGeo || null;
    const scopeParts = authoredGeo
      ? [...(authoredGeo.places || []), ...(authoredGeo.subRegions || []), ...(authoredGeo.regions || []), ...(authoredGeo.macroScopes || [])]
      : [];
    const fragments = Array.isArray(entry.fragments) ? entry.fragments.map(fragment => ({ key: fragment.key, title: fragment.title || fragment.label || fragment.key })) : [];
    return domainFrozenDto({
      viewId: view.id, pageId: view.pageId || view.id, domain: view.id, catalogDomain: view.domain,
      subkind: view.subkind || null, label: view.label, kind: view.kind, ref,
      entry: view.subkind === 'plant' ? { ...entry, aliases: [...(entry.aliases || []), plantRemoteKey(entry)] } : entry,
      entryId: id == null ? null : String(id), name: entry.name || '', displayName: unlocked ? entry.name : '???',
      unlocked, imageUnmasked, sectionFloors, fragmentLights, fragments,
      hasSectionGate: view.kind === 'creature' || view.kind === 'plant',
      category: presentation.category || entry.category || view.label,
      brief: String(brief || '').trim(), authoredGeo,
      scopeText: scopeParts.length ? scopeParts.join('、') : (view.kind === 'weather' ? '全大陆' : '待探索'),
      regionIds: Array.isArray(entry.regionIds) ? entry.regionIds : [],
      presentation
    });
  }
  function disclosureIndex() {
    // Check the cheap signals before doing any catalog enumeration or DTO work.
    const registryRevision = domains.getDisclosureRevision?.();
    const storageRevision = chatVars.getRevision?.({ refreshSource: true });
    const latestId = getLatestMessageId();
    const maxFloor = effectiveMaxFloor(latestId);
    const creature = STATE.creature;
    const signals = [chatRevision, latestId, maxFloor, registryRevision, storageRevision,
      occultEnabled(runtimeReads(maxFloor, storageRevision).vars), getGeoRevision(), STATE.lastSnapshot,
      creature.entries, creature.rows, creature.companion, creature.unlocked, creature.fragmentLights,
      creature.woken, creature.fragmentMode];
    const canCache = registryRevision !== undefined && storageRevision !== undefined;
    if (canCache && disclosureIndexCache && signals.every((signal, i) => signal === disclosureIndexCache.signals[i])) {
      return disclosureIndexCache.index;
    }
    const views = disclosureViewList();
    const rows = [];
    const codexByDomain = new Map();
    for (const view of views) {
      const catalog = domains.getCatalog(view.domain);
      const codexDomain = view.subkind === 'plant' ? 'plant' : view.domain;
      for (const entry of catalog?.all || []) {
        if (view.subkind && entry.subkind !== view.subkind) continue;
        if (!codexByDomain.has(codexDomain)) codexByDomain.set(codexDomain, astariaApi.codex.getDomainCodex(codexDomain) || {});
        rows.push(disclosureEntryForView(view, entry, codexByDomain.get(codexDomain)));
      }
    }
    const index = domainFrozenDto({ revision: String(++disclosureIndexRevision), views, rows });
    if (canCache) disclosureIndexCache = { signals, index };
    return index;
  }
  function findDisclosureRow(refOrName, maybeDomain) {
    const index = disclosureIndex();
    const ref = typeof refOrName === 'object' && refOrName ? normalizeCodexRef(refOrName) : null;
    const name = String(ref?.entryId ?? refOrName ?? '').replace(/^phenology:/, '');
    const domain = maybeDomain || ref?.domain || '';
    return index.rows.find(row => (!domain || row.domain === domain || row.catalogDomain === domain)
      && [row.entryId, row.name, row.entry?.id, row.entry?.codexId, row.entry?.w3Id].some(key => key != null && String(key) === name)) || null;
  }
  function disclosureRemoteAppearance(refOrName, context = {}) {
    const row = findDisclosureRow(refOrName, context.domain);
    if (!row) return null;
    const entry = row.entry;
    const dossier = readLoreDossier(entry.content || entry.body || '', row.catalogDomain, entry.name);
    const authoredRaw = [entry.distantHook, entry.remoteHook, entry.fields?.远景钩子, dossier.fields.远景钩子]
      .find(value => typeof value === 'string' && value.trim()) || '';
    const hookContext = { weatherLabel: context.weatherLabel || '', localEventNames: Array.isArray(context.localEventNames) ? context.localEventNames : [] };
    if (!authoredRaw && !['creature', 'plant'].includes(row.kind)) return domainFrozenDto({ text: '', source: 'none', matched: false });
    const { text, matched } = creatureSelectRemoteHook({ name: entry.name, silhouette: entry.silhouette,
      subkind: row.subkind, distantHook: authoredRaw }, hookContext);
    return domainFrozenDto({ text, source: matched ? 'distantHook' : 'silhouette', matched });
  }
  const { api: astariaApi, publish: publishApi } = createAstariaApi({
    version: SCRIPT_VERSION, buildToken: typeof ASTARIA_BUILD_TOKEN === 'undefined' ? null : ASTARIA_BUILD_TOKEN,
    // Both methods return only the deep-frozen cached DTO (or a row from it).
    frozenResultMethods: [disclosureIndex, findDisclosureRow],
    namespaces: {
      store: {
        getSnapshot: () => STATE.lastSnapshot,
        getFloorSnapshot(id, { computeFallback = false } = {}) {
          if (id == null || id === '' || !Number.isSafeInteger(Number(id)) || Number(id) < 0) return null;
          // Perf: the map UI re-requests its own floor on every store/tick refresh. The live
          // snapshot for that floor is already computed and deep-frozen, so hand it back
          // instead of running computeForMessage -> computeWorldWeather for the whole
          // continent again. Never short-circuits the awaitingWorldTime standby shape.
          const latestSnap = STATE.lastSnapshot;
          if (latestSnap && latestSnap.awaitingWorldTime !== true && Number.isSafeInteger(STATE.lastSnapshotFloor)
            && Number(STATE.lastSnapshotFloor) === Number(id)) return latestSnap;
          const row=readWeatherHistory(varsNow()).find(item=>Number(item.msgId)===Number(id));
          if(row?.thinVersion===2){
            const thin=row.snapshot||{};
            const replayKey = `${Number(id)}|${thin.seed || ''}|${thin.time?.year ?? ''}-${thin.time?.month ?? ''}-${thin.time?.day ?? ''}-${thin.time?.period ?? ''}`
              + `|${JSON.stringify(getMageBias() || {})}|${String(getEternalOverride())}|${JSON.stringify(loadPoolPolicy(h) || {})}`;
            const perThin = AW_THIN_REPLAY_CACHE.get(thin) || (AW_THIN_REPLAY_CACHE.set(thin, new Map()), AW_THIN_REPLAY_CACHE.get(thin));
            const memo = perThin.get(replayKey);
            if (memo) return memo;
            const liveReplay=computeForMessage(Number(id),{persistSeed:false,historical:true,saved:thin});
            const sameSite=thin.location?.regionId===liveReplay.location.regionId&&thin.location?.subRegionId===liveReplay.location.subRegionId;
            const restoredEnvironment=thin.environment?domainFrozenDto({...liveReplay.environment,...thin.environment,time:thin.environment.time||liveReplay.environment?.time,
              location:sameSite?thin.environment.location||liveReplay.environment?.location:liveReplay.environment.location,axes:thin.environment.axes||liveReplay.environment?.axes,
              ecology:sameSite?thin.environment.ecology||liveReplay.environment?.ecology:liveReplay.environment.ecology,weather:thin.environment.weather||liveReplay.environment?.weather,
              celestial:sameSite?thin.environment.celestial||liveReplay.environment?.celestial:liveReplay.environment.celestial}):liveReplay.environment;
            const localSurprise = thin.localSurprise ?? null;
            const savedBase = thin.currentBase || thin.environment?.weather;
            const base = savedBase ? { ...savedBase, ...(localSurprise ? {localSurpriseName:localSurprise.name,
              localSurpriseTier:localSurprise.tier ?? localSurprise.kind} : {}) } : liveReplay.currentRegion.base;
            const currentRegion = { ...weatherProjectCurrentObservation(liveReplay.currentRegion, base, localSurprise, thin.localCandidate), environment:restoredEnvironment };
            const currentSubRegion = currentRegion.subRegions.find(sub => sub.id === currentRegion.activeSubRegionId) || null;
            const replayDto = domainFrozenDto({...liveReplay,time:thin.time||liveReplay.time,location:sameSite?{...liveReplay.location,...thin.location}:liveReplay.location,environment:restoredEnvironment,
              regions:{...liveReplay.regions,[currentRegion.id]:currentRegion},currentRegion,currentSubRegion,
              celestial:sameSite?thin.celestial||liveReplay.celestial:liveReplay.celestial,hasDisaster:thin.hasDisaster??liveReplay.hasDisaster,localSurprise,seed:thin.seed||liveReplay.seed});
            perThin.set(replayKey, replayDto);
            return replayDto;
          }
          if(row?.snapshot){
            const saved=row.snapshot;
            if (saved.awaitingWorldTime === true || saved.timeProvisional === true || saved.timeSource === 'seed-fallback') return domainFrozenDto({ version: SCRIPT_VERSION, awaitingWorldTime: true, timeProvisional: true,
              timeSource: saved.timeSource || 'seed-fallback', time: null, location: null, environment: null, currentRegion: null,
              currentSubRegion: null, regions: {}, forecastNext: [], upcomingCelestial: [], celestial: null, ephemeris: null, globalPhenomena: [] });
            const old=saved.location;
            if(!old||SUBREGION_BY_ID[old.subRegionId]?.regionId===old.regionId)return domainFrozenDto(saved);
            const live=computeForMessage(Number(id),{persistSeed:false,historical:true,saved});
            return domainFrozenDto({...live,time:saved.time||live.time});
          }
          if (!computeFallback) return null;
          const timing = resolveTurnTiming(Number(id), readStatData(Number(id), { historical: true }));
          if (timing.timeProvisional === true) return domainFrozenDto({ version: SCRIPT_VERSION, awaitingWorldTime: true, timeProvisional: true,
            timeSource: timing.timeSource || 'seed-fallback', time: null, location: null, environment: null, currentRegion: null,
            currentSubRegion: null, regions: {}, forecastNext: [], upcomingCelestial: [], celestial: null, ephemeris: null, globalPhenomena: [] });
          return domainFrozenDto(computeForMessage(Number(id),{persistSeed:false,historical:true}));
        },
        getPrefs: prefsStore.snapshot,
        getTriggerFrequencyConfig: () => domainFrozenDto(prefsStore.getTriggerFrequencyConfig()),
        setTriggerFrequencyConfig: partial => domainFrozenDto(prefsStore.setTriggerFrequencyConfig(partial)),
        resetTriggerFrequencyConfig: () => domainFrozenDto(prefsStore.resetTriggerFrequencyConfig()),
        getLastTurnDebugReport,
        getWakeQuotaConfig: () => domainFrozenDto(prefsStore.getWakeQuotaConfig()),
        setWakeQuotaConfig: async (patch, opts = {}) => domainFrozenDto(await prefsStore.setWakeQuotaConfig(patch, opts)),
        resetWakeQuotaConfig: async (opts = {}) => domainFrozenDto(await prefsStore.resetWakeQuotaConfig(opts)),
        async patchPrefs(partial) {
          prefsStore.patch(partial);
          if (Object.keys(partial).every(key => key === 'debugInjectionLog')) return prefsStore.snapshot();
          STATE.creature.enabled = prefsStore.get('modCreature');
          STATE.textFloatCtrl?.refresh();
          STATE.memoBookCtrl?.refresh();
          if (partial && Object.prototype.hasOwnProperty.call(partial, 'occultSystemEnabled')) {
            await syncOccultWorldbooks(h, prefsStore.get('occultSystemEnabled') === true);
          }
          await resync();
          return prefsStore.snapshot();
        }
      },
      domains: {
        triggerNearInspection, revokeNearInspection, getPendingNearInspections, isNearInspectionPending,
        register: registerExtension, unregister: unregisterExtension, flushExtensions, getExtensionStatus,
        list: () => domains.list().map(row => ({ ...row, enabled: policyFor(row.id).enabled })),
        getCatalog(id) {
          const catalog = publicCatalog(id);
          return id === 'creature' && catalog ? { ...catalog, entries: catalog.all } : catalog;
        },
        getEvaluatedState(id) {
          const domain = id === 'plant' ? 'material' : id === 'phenomena' ? 'phenology' : id;
          if (domains.getDescriptor && !domains.getDescriptor(domain)) return null;
          return domain === 'creature' ? STATE.creature : domain === 'phenology' ? operations.getPhenology() : domains.getEvaluatedState(domain);
        },
        refreshCatalogs: force => syncLatest(Boolean(force))
      },
      pool: {
        MODES:Object.freeze(['down','normal','up']), WEIGHTS:Object.freeze({down:poolModeMultiplier('down'),normal:1,up:poolModeMultiplier('up')}),
        scoreDomainCandidates(id,items,opts={}) {const p=policyFor(id==='plant'?'material':id);return items.map(e=>{const key=e.id||e.name;const mode=opts.modes?.[key]||p.modes[key];const blocked=e.disabled===true||e.admission&&(!e.admission.poolEligible||['codex_only','impact_only'].includes(e.admission.channel));return {...e,weight:blocked||p.mutedIds.includes(key)?0:(e.baseWeight??1)*poolModeMultiplier(mode)};});},
        isDomainEnabled: id => policyFor(id).enabled,
        async setDomainEnabled(id, enabled) {
          if (id === 'creature') return operations.setCreatureEnabled(enabled);
          if (id === 'weather') throw new Error('Weather chassis is always enabled');
          pools.patchPolicy(id, { enabled: Boolean(enabled) });
          if (id === 'material' && !enabled) await scheduleNearDomainCleanup(id);
          await resync();
        },
        getItemPolicy(id, itemId, { regionId } = {}) {
          const domain = id === 'plant' ? 'material' : id;
          const policy = policyFor(domain);
          const result = { mode: policy.modes[itemId] || 'normal', muted: policy.mutedIds.includes(itemId) };
          if (id === 'weather') {
            const pins = loadChasePins(h).items.filter(row => row.name === itemId && (!regionId || row.regionId === regionId));
            result.regionScope = regionId || null;
            result.pins = pins;
            result.muted ||= loadMutedPool(h).includes(itemId);
          }
          return result;
        },
        async setItemMode(id, itemId, mode, { regionId } = {}) {
          if (!CREATURE_POOL_MODES.has(mode)) throw new TypeError('Invalid pool mode');
          if (id === 'creature') {
            await operations.setCreaturePoolMode(itemId, mode);
            if (STATE.creature.mutedIds.includes(itemId)) await operations.toggleCreatureMuted(itemId);
            return;
          }
          if (id === 'weather') {
            const pins = loadChasePins(h).items.filter(row => row.name === itemId);
            const target = regionId || '__all__';
            if (mode !== 'up') {
              for (const pin of pins) if (!regionId || pin.regionId === target) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
            } else if (!pins.some(pin => pin.regionId === target)) toggleChasePin(h, itemId, target, getLatestMessageId());
            saveMutedPool(h, loadMutedPool(h).filter(name => name !== itemId));
            saveBlacklist(h, [...loadBlacklist(h).filter(name => name !== itemId), ...(mode === 'down' ? [itemId] : [])]);
          } else {
            const domain = id === 'plant' ? 'material' : id;
            const policy = policyFor(domain);
            pools.patchPolicy(domain, { modes: { ...policy.modes, [itemId]: mode }, mutedIds: policy.mutedIds.filter(value => value !== itemId) });
          }
          await resync();
        },
        async toggleItemMuted(id, itemId) {
          if (id === 'plant') id = 'material';
          if (id === 'weather') return (await operations.toggleMutedPool(itemId))?.muted;
          if (id === 'creature') {
            await operations.toggleCreatureMuted(itemId);
            return STATE.creature.mutedIds.includes(itemId);
          }
          const muted = new Set(policyFor(id).mutedIds);
          if (!muted.delete(itemId)) muted.add(itemId);
          pools.patchPolicy(id, { mutedIds: [...muted] });
          await resync();
          return muted.has(itemId);
        },
        getGlobalPolicy: id => policyFor(id).global,
        async setGlobalPolicy(id, patch) {
          if (id === 'weather' || id === 'creature') return operations.setPoolPolicy(patch);
          pools.patchPolicy(id, { global: { ...policyFor(id).global, ...patch } });
          await resync();
        },
        getChasePins: () => loadChasePins(h),
        listDomainPolicies(id) {
          const { modes, mutedIds } = policyFor(id);
          const items = Object.entries(modes);
          return { upIds: items.filter(([, mode]) => mode === 'up').map(([item]) => item),
            downIds: items.filter(([, mode]) => mode === 'down').map(([item]) => item), mutedIds };
        },
        async clearDomainPolicies(id, { up = false, down = false, muted = false } = {}) {
          if (id === 'weather') {
            if (down) clearBlacklist(h);
            if (muted) clearMutedPool(h);
            if (up) for (const pin of loadChasePins(h).items) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
          } else {
            const policy = policyFor(id);
            const modes = Object.fromEntries(Object.entries(policy.modes)
              .filter(([, mode]) => !(up && mode === 'up') && !(down && mode === 'down')));
            pools.patchPolicy(id, { modes, ...(muted ? { mutedIds: [] } : {}) });
          }
          await resync();
        },
        async resetDomainPolicy(id) {
          if (id === 'weather') {
            clearBlacklist(h);
            clearMutedPool(h);
            for (const pin of loadChasePins(h).items) toggleChasePin(h, pin.name, pin.regionId, getLatestMessageId());
          } else if (id === 'creature') {
            pools.patchPolicy('creature', { modes: {}, mutedIds: [] });
          } else pools.patchPolicy(id, { modes: {}, mutedIds: [], global: {} });
          await resync();
        },
        getDomainSummary: id => ({ enabled: policyFor(id).enabled,
          ...(id === 'creature' ? STATE.creature.poolSummary : domains.getEvaluatedState(id)?.summary) })
      },
      codex: {
        triggerNearInspection, revokeNearInspection, getPendingNearInspections, isNearInspectionPending,
        normalizeCodexRef,
        manualRecord(ref, meta = {}) {
          const normalized = normalizeCodexRef(ref);
          if (normalized.domain === 'creature' && normalized.subkind !== 'plant') {
            const result = operations.batchFeedCreatures([normalized.canonicalId]);
            return result?.then ? result.then(() => ({ ref: normalized, manual: true })) : { ref: normalized, manual: true };
          }
          patchManualCodex(normalized, true);
          if (normalized.domain === 'weather' && normalized.canonicalId) {
            const codex = loadCodex(h, effectiveMaxFloor() === undefined ? undefined : { maxFloor: effectiveMaxFloor() }); const current = codex.unlocked || {};
            const key = Object.keys(current).find(name => name === normalized.canonicalId || current[name]?.id === normalized.canonicalId) || normalized.canonicalId;
            const entry = current[key] || {};
            h.insertOrAssignVariables({ astaria_weather_codex: { unlocked: { ...current, [key]: {
              ...entry, sources: { story: Boolean(entry.sources?.story), memo: Boolean(entry.sources?.memo), manual: true },
              manualUnlocked: true, syncedFromMemo: false } } } }, { type: 'chat' });
          }
          publishApi?.(['codex']);
          resync();
          return { ref: normalized, manual: true, ...meta };
        },
        revokeManualRecord(ref) {
          const normalized = normalizeCodexRef(ref);
          if (normalized.domain === 'creature' && normalized.subkind !== 'plant') return changeCreatureJournal(state => {
            const ids = normalized.canonicalId ? [normalized.canonicalId] : Object.keys(state.fragmentLights || {});
            return ids.filter(id => Object.keys(state.fragmentLights?.[id]?.manual || {}).length)
              .map(id => ({ op: 'manualReset', id }));
          });
          patchManualCodex(normalized, false);
          if (normalized.domain === 'weather') {
            const codex = loadCodex(h, effectiveMaxFloor() === undefined ? undefined : { maxFloor: effectiveMaxFloor() }); const unlocked = { ...(codex.unlocked || {}) };
            const names = normalized.canonicalId ? [normalized.canonicalId] : Object.keys(unlocked);
            for (const name of names) {
              const key = Object.keys(unlocked).find(candidate => candidate === name || unlocked[candidate]?.id === name) || name;
              const entry = unlocked[key]; if (!entry) continue;
              const sources = { story: Boolean(entry.sources?.story), memo: Boolean(entry.sources?.memo), manual: false };
              if (!sources.story && !sources.memo) unlocked[key] = null;
              else unlocked[key] = { ...entry, sources, manualUnlocked: false, syncedFromMemo: false };
            }
            h.insertOrAssignVariables({ astaria_weather_codex: { unlocked } }, { type: 'chat' });
          }
          publishApi?.(['codex']);
          resync(); return { ref: normalized, manual: false };
        },
        resetEntry(ref) {
          const normalized = normalizeCodexRef(ref);
          if (normalized.domain === 'creature' && normalized.subkind !== 'plant') return operations.resetCreatureFragments(normalized.canonicalId || undefined);
          return astariaApi.codex.revokeManualRecord(normalized);
        },
        getDisclosureIndex: disclosureIndex,
        getDisclosureViews: () => domainFrozenDto(disclosureViewList()),
        getDisclosureEntry: findDisclosureRow,
        getDisclosureBracket: () => domainFrozenDto(parseBracketPair(loadWeatherBracket(h) || DEFAULT_WEATHER_BRACKET)),
        parseBracketPair: raw => domainFrozenDto(parseBracketPair(raw)),
        matchBracketedTerms: (text, bracket, names) => domainFrozenDto(findBracketedLoreTerms(String(text || ''), Array.isArray(names) ? names : [], bracket?.raw || DEFAULT_WEATHER_BRACKET)),
        getRemoteAppearance: disclosureRemoteAppearance,
        getEntryPresentation(ref) {
          ref = normalizeCodexRef(ref);
          const domain=ref?.domain;
          const plant=domain==='plant'||((domain==='creature'||domain==='material')&&ref.subkind==='plant');
          const catalogDomain=plant?'material':domain;
          const catalog=domains.getCatalog(catalogDomain) || (plant ? domains.getCatalog('creature') : null);
          const entries=catalog?.all||[];
          const entry=entries.find(row=>(!plant||row.subkind==='plant')&&
            [row.entryId,row.id,row.codexId,row.w3Id,row.name].some(id=>id!=null&&String(id)===String(ref?.entryId).replace(/^phenology:/,'')));
          if(!entry)return null;
          const monster=domain==='creature'&&!plant;
          const state=monster?STATE.creature:domains.getEvaluatedState(catalogDomain);
          const id=entry.entryId??entry.id??entry.codexId;
          const row=state?.rows?.find(item=>monster?item.entry?.codexId===entry.codexId:item.entryId===id);
          const poolSource = monster ? (entry.admission?.poolEligible === false || entry.admission?.channel === 'codex_only'
            ? 'codex_only' : entry.admission?.channel === 'companion' ? 'companion' : 'wild') : null;
          // Never substitute main-pool odds or gates for a companion, even if its rail has no row this turn.
          const companion = poolSource === 'companion' ? state?.companion?.rows?.find(item=>item.ref===entry.codexId) : null;
          const companionStatus = poolSource === 'companion' ? {
            companionEligible: companion?.eligible === true,
            companionWeight: companion?.weight ?? 0,
            companionProbability: companion?.radarProbabilityKnown === false ? null : companion?.probability ?? 0,
            companionReason: companion ? (companion.reason ?? null) : 'not_evaluated'
          } : {};
          const authoredGeo = (monster || plant) ? entry.v2GeoScope?.authoredGeo ?? entry.geoScope?.authoredGeo
            ?? poolAdmParseGeo(entry.fields, getEffectiveGeo()).authoredGeo : null;
          const pheno=domain==='phenology'?state?.entries?.find(item=>item.id===entry.id):null;
          const radar=domain==='weather'&&STATE.lastSnapshot?evaluateEntryRadar(entry,STATE.lastSnapshot):null;
          const runtime = runtimeReads();
          let revealed;
          if (monster) revealed = Boolean(state?.unlocked?.[entry.codexId]);
          else if (catalogDomain === 'material') {
            const journal = pools.replay('material', pools.readJournal('material', runtime.vars, journalFloor()));
            const aliases = [ref.entryId, ref.canonicalId, entry.entryId, entry.id, entry.codexId, entry.w3Id].filter(Boolean).map(String);
            revealed = aliases.some(key => journal.seen?.includes(key) || Boolean(journal.unlocked?.[key]));
          } else if (domain === 'weather' || domain === 'phenology') {
            revealed = Boolean(runtime.codex.unlocked?.[entry.name]);
            if (domain === 'phenology') revealed ||= runtime.history.some(floor => floor.phenomenaPicked?.includes(entry.id));
          } else {
            const journal = pools.replay(domain, pools.readJournal(domain, runtime.vars, journalFloor()));
            const aliases = [ref.entryId, ref.canonicalId, entry.entryId, entry.id, entry.codexId, entry.w3Id].filter(Boolean).map(String);
            revealed = aliases.some(key => journal.seen?.includes(key) || Boolean(journal.unlocked?.[key]));
          }
          const manualTable = manualCodexTable();
          const manualKey = plant ? 'plant' : domain;
          const manualAliases = [ref.canonicalId, entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name,
            String(entry.id || '').replace(/^phenology:/, '')].filter(Boolean).map(String);
          const manualUnlocked = manualAliases.some(key => manualTable[manualKey]?.[key]?.manual === true);
          revealed ||= manualUnlocked;
          const sources = { story: Boolean(runtime.codex.unlocked?.[entry.name]?.sources?.story),
            manual: manualUnlocked, memo: Boolean(runtime.codex.unlocked?.[entry.name]?.sources?.memo || runtime.codex.unlocked?.[entry.name]?.syncedFromMemo) };
          const naturalUnlocked = sources.story || Boolean(row?.unlocked || state?.unlocked?.[id] || revealed && !manualUnlocked);
          const occultAccess = occultEnabled() && revealed
            && (!monster || creatureLitKeys(state?.fragmentLights?.[entry.codexId]).includes('occultProperty'));
          const probFrac=poolSource==='codex_only'||entry.admission?.poolEligible===false?null:
            poolSource==='companion'?companionStatus.companionProbability:
            monster&&row&&Object.hasOwn(row,'radarProbability')?row.radarProbability:row?.probability??
            (domain==='phenology'?state?.probabilities?.[entry.id]:undefined)??(radar?.probPct!=null?radar.probPct/100:0);
          const activeHere = poolSource === 'companion' ? companionStatus.companionEligible
            : poolSource !== 'codex_only' && Boolean(row?.eligibleHere || row?.weight > 0 || pheno?.active || radar?.inCandidatePool);
          return domainFrozenDto({ref:w3EntryRef(entry,domain,ref.subkind)||{domain,entryId:id},catalogIndex:entries.indexOf(entry),
            isRevealed:revealed,naturalUnlocked,manualUnlocked,memoUnlocked:sources.memo,sources,
            displayName:revealed?entry.name:'???',category:normalizeMacroCategory(entry.category, entry.name, '未明'),
            admission:entry.admission||null,scheduleKind:entry.scheduleKind||entry.admission?.scheduleKind||'random',probFrac,
            ...((monster||plant) ? {rarityLabel:entry.rarityLabel??null,rarityLabelSource:entry.rarityLabelSource??null,
              explicitRarityWeight:entry.explicitRarityWeight??null,authoredGeo} : {}),
            ...(monster ? {poolSource,...companionStatus,radarView:buildCreatureRadarView(entry, {
              snapshot:STATE.lastSnapshot,authoredGeo,poolSource,row:poolSource==='companion'?companion:row
            })} : {}),
            ...(plant ? {poolShare:row?.poolShare??0,wildAppearChance:row?.wildAppearChance??state?.plantPoolSummary?.wildAppearChance??0,
              randomPoolEligible:row?.randomPoolEligible===true,probabilityReason:row?.probabilityReason??'not_in_random_pool',
              terrainAffinity:row?.terrainAffinity??null} : {}),
            activeHere,guaranteedHere:poolSource!=='companion'&&Boolean(row?.guaranteedEffective),
            occultProperty:occultAccess?entry.occultProperty||null:null,
            allowedMonths:entry.allowedMonths||entry.rule?.time?.months||[],excludedMonths:entry.excludedMonths||[],
            allowedPeriods:entry.allowedPeriods||entry.rule?.time?.allowedPeriods||entry.rule?.time?.periods||[],biomeIds:entry.biomeIds||[]});
        },
        getDomainCodex(id) {
          if (id === 'creature') {
            const unlocked = {}, manualUnlocked = {}, naturalUnlocked = {}, sources = {};
            for (const entry of STATE.creature.entries || []) {
              const key = String(entry.codexId);
              if (STATE.creature.unlocked?.[key]) { unlocked[key] = entry; naturalUnlocked[key] = entry; }
              const manual = Boolean(Object.keys(STATE.creature.fragmentLights?.[key]?.manual || {}).length);
              if (STATE.creature.unlocked?.[key] || manual) unlocked[key] = entry;
              if (manual) manualUnlocked[key] = entry;
              sources[key] = { story: Boolean(STATE.creature.woken?.includes(key)
                || Object.keys(STATE.creature.fragmentLights?.[key]?.encounter || {}).length), manual, memo: false };
            }
            const imageUnmasked = Object.fromEntries(Object.entries(STATE.creature.unlocked || {})
              .map(([key, card]) => [key, card.imageUnmasked === true]));
            return domainFrozenDto({ unlocked, manualUnlocked, naturalUnlocked, sources, imageUnmasked,
              fragmentLights: STATE.creature.fragmentLights, fragmentMode: STATE.creature.fragmentMode });
          }
          const domain = id === 'plant' ? 'plant' : id;
          const catalogDomain = domain === 'plant' ? 'material' : domain;
          const catalog = publicCatalog(catalogDomain);
          const runtime = runtimeReads();
          const manualTable = manualCodexTable();
          const state = domains.getEvaluatedState(catalogDomain);
          const journal = (domain === 'material' || domain === 'plant')
            ? pools.replay('material', pools.readJournal('material', runtime.vars, journalFloor())) : null;
          const phenologyJournal = domain === 'phenology'
            ? pools.replay('phenology', pools.readJournal('phenology', runtime.vars, journalFloor())) : null;
          const rawWeatherCodex = domain === 'weather' ? runtime.codex : null;
          const unlocked = rawWeatherCodex?.unlocked ? { ...rawWeatherCodex.unlocked } : {};
          const manualUnlocked = {}, naturalUnlocked = {}, sources = {}, plantImageUnmasked = {};
          const put = (target, key, entry) => {
            if (target === unlocked && rawWeatherCodex && Object.hasOwn(rawWeatherCodex.unlocked || {}, key)) return;
            target[key] = entry;
          };
          for (const entry of catalog?.all || []) {
            if (domain === 'plant' && entry.subkind !== 'plant') continue;
            const entryId = String(entry.entryId ?? entry.id ?? entry.codexId ?? entry.name);
            const idForJournal = String(entry.id ?? entry.entryId ?? entry.codexId ?? entry.name);
            const aliasKeys = [...new Set([entryId, entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name,
              idForJournal.replace(/^phenology:/, '')].filter(Boolean).map(String))];
            const manualKey = domain === 'plant' ? 'plant' : domain;
            const isManual = aliasKeys.some(key => manualTable[manualKey]?.[key]?.manual === true);
            const stateRow = state?.rows?.find(row => row.entryId === entryId || row.entryId === idForJournal);
            const stateUnlocked = Boolean(stateRow?.unlocked || state?.unlocked?.[entryId] || state?.unlocked?.[idForJournal]);
            let revealed;
            if (domain === 'weather') revealed = Boolean(runtime.codex.unlocked?.[entry.name]);
            else if (domain === 'phenology') revealed = Boolean(phenologyJournal?.seen?.includes(idForJournal.replace(/^phenology:/, ''))
              || phenologyJournal?.unlocked?.[idForJournal.replace(/^phenology:/, '')]
              || runtime.history.some(floor => floor.phenomenaPicked?.includes(idForJournal.replace(/^phenology:/, '')))
              || runtime.codex.unlocked?.[entry.name]);
            else revealed = aliasKeys.some(key => journal?.seen?.includes(key) || Boolean(journal?.unlocked?.[key]));
            revealed ||= isManual;
            const natural = domain === 'weather' || domain === 'phenology' || catalogDomain === 'material'
              ? Boolean(stateUnlocked || revealed && !isManual || (domain === 'weather' && runtime.codex.unlocked?.[entry.name]))
              : false;
            if (revealed) for (const key of aliasKeys) put(unlocked, key, entry);
            if (isManual) for (const key of aliasKeys) put(manualUnlocked, key, entry);
            if (natural) for (const key of aliasKeys) put(naturalUnlocked, key, entry);
            if (domain === 'plant') {
              const unmasked = aliasKeys.some(key => Object.hasOwn(journal?.sectionFloors?.[key] || {}, 'appearance'));
              for (const key of aliasKeys) plantImageUnmasked[key] = unmasked;
            }
            const raw = runtime.codex.unlocked?.[entry.name];
            const sourceRow = { story: Boolean(raw?.sources?.story || (domain === 'phenology' && runtime.history.some(floor => floor.phenomenaPicked?.includes(idForJournal.replace(/^phenology:/, ''))))),
              memo: Boolean(raw?.sources?.memo || raw?.syncedFromMemo), manual: isManual };
            for (const key of aliasKeys) sources[key] = sourceRow;
          }
          return domainFrozenDto({ ...(rawWeatherCodex || {}), unlocked, manualUnlocked, naturalUnlocked, sources,
            ...(domain === 'plant' ? { sectionFloors: journal?.sectionFloors || {}, imageUnmasked: plantImageUnmasked } : {}),
            ...(domain === 'phenology' ? { journal: phenologyJournal } : {}),
            ...(domain === 'book' ? { books: catalog?.books || [], occultEnabled: occultEnabled(runtime.vars) } : {}) });
        },
        async dispatchJournalAction(id, action) {
          if (id === 'creature') {
            const handlers = {
              toggleFragment: () => operations.toggleCreatureFragment(action.id, action.key),
              setFragmentMode: () => operations.setCreatureFragmentMode(action.value),
              batchFeed: () => operations.batchFeedCreatures(action.ids),
              resetEntry: () => operations.resetCreatureFragments(action.id),
              resetAll: () => operations.resetCreatureFragments(),
              setPlayerTier: () => operations.setCreaturePlayerTier(action.value)
            };
            if (Object.hasOwn(handlers, action.op)) return handlers[action.op]();
          } else if (domains.getDescriptor(id)?.persistence?.storageMode === 'namespaced' && journalFloor() >= 0) {
            chatVars.run(() => h.insertOrAssignVariables(pools.stageEvents(id, varsNow(), [action], journalFloor()).patch, { type: 'chat' }));
            return resync();
          }
          throw new TypeError('Unsupported journal action');
        },
        estimateCreatureFeedTokens(ids) {
          const requested = new Set(Array.isArray(ids) ? ids : []);
          return STATE.creature.entries.reduce((total, entry) => {
            if (entry.disabled || !requested.has(entry.codexId)) return total;
            return total + estimateTextTokens(buildCreatureBluePrompt(entry, (entry.fragments || []).map(fragment => fragment.key)));
          }, 0);
        },
        memo: memoApi
      },
      environment: {
        getCurrentEphemeris: () => STATE.lastSnapshot?.ephemeris || null,
        getBiomeLexicon: () => biomeLexTable.map(row => ({id:row.id,label:row.label,terms:[row.label,...row.terms],legacyTags:row.legacyTags})),
        getGeoCatalog: () => domainFrozenDto({
          regions: REGIONS,
          baseRegions: BASE_REGIONS,
          regionById: REGION_BY_ID,
          subRegionById: SUBREGION_BY_ID
        }),
        getEffectiveGeo, getGeoRevision, locateNormalizedPoint, getSubRegionShape,
        getLocalGeoPatch:()=>localGeo,
        setLocalGeoPatch(next) {
          const revision=chatRevision;
          return enqueueTurn(async()=>{
            if(revision!==chatRevision||!isActive())throw effGeoError('STALE_CHAT','geo');
            const candidate=normalizeRuntimeLocal(next),before=getGeoRevision();
            if(effGeoCanonical(localGeo)===effGeoCanonical(candidate))return getEffectiveGeo();
            applyEffectiveGeoPatches(geoSources,candidate);
            localGeo=candidate;
            const persisted=prefsStore.setLocalGeoPatch?.(candidate);
            if(getGeoRevision()!==before){
              pendingGeo=true;
              ingestGeoRows(lastGeoRows);
              await runSyncLatest(false,{skipCodex:true,skipGeoScan:true});
            }
            if(revision!==chatRevision||!isActive())throw effGeoError('STALE_CHAT','geo');
            return persisted?getEffectiveGeo():{...getEffectiveGeo(),persistence:'session-only'};
          });
        },
        listLandmarks, getLandmark, previewLandmark, createLandmark, updateLandmark, removeLandmark, exportLandmarks, importLandmarks,
        landmarks: {list:listLandmarks,get:getLandmark,preview:previewLandmark,create:createLandmark,update:updateLandmark,remove:removeLandmark,exportJSON:exportLandmarks,importJSON:importLandmarks},
        getCurrentView: () => STATE.lastSnapshot?.environment || null,
        biomeLexResolve: turnApiBiomeLexResolve,
        biomeLexScan: turnApiBiomeLexScan,
        getRegionDetailView(regionId, subRegionId, snapOverride = STATE.lastSnapshot) {
          const row = snapOverride?.regions?.[regionId];
          if (!row) return null;
          // Perf: renderDetailCard / renderSubRegionPop re-request the same view on every
          // refresh. Cache the frozen DTO per (snapshot object, region, subRegion) so the
          // hit path is a WeakMap lookup with zero object assembly and zero DOMAIN_FROZEN_DTO_SET work.
          let byRegion = AW_REGION_DETAIL_VIEW_CACHE.get(snapOverride);
          if (!byRegion) { byRegion = new Map(); AW_REGION_DETAIL_VIEW_CACHE.set(snapOverride, byRegion); }
          const cacheKey = `${String(regionId)}|${String(subRegionId ?? '')}`;
          const memo = byRegion.get(cacheKey);
          if (memo) return memo;
          const subRegions = operations.getRegionSubRegions(regionId, snapOverride);
          const subRegion = subRegions.find(sub => sub.id === subRegionId) || null;
          const site = subRegion || row;
          const schedule = !subRegion || subRegion.id === row.activeSubRegionId ? row : subRegion;
          const isCurrentSite = regionId === snapOverride.location?.regionId && (!subRegionId || subRegion?.id === row.activeSubRegionId);
          const view = domainFrozenDto({ ...row, subRegions, subRegion, base: site.base, moistLabel: resolveDisplayMoistLabel(site.base, site.axes),
            localSurprise: isCurrentSite ? snapOverride.localSurprise ?? null : null,
            candidates: isCurrentSite ? row.candidates : (subRegion?.macroCandidates || row.candidates?.filter(candidate => !candidate.isLocalOnly) || []),
            schedule: { todayPeriods: schedule.todayPeriods || [], forecast: schedule.forecast || [], forecastNext: schedule.forecastNext || [] } });
          byRegion.set(cacheKey, view);
          return view;
        },
        evaluateItemNDim(id, itemId, opts = {}) {
          const snapshot = STATE.lastSnapshot;
          if (!snapshot || snapshot.awaitingWorldTime === true) return null;
          const currentRegion = snapshot.regions?.[opts.regionId] || snapshot.currentRegion;
          if (!currentRegion) return null;
          const currentSubRegion = currentRegion.subRegions?.find(row => row.id === opts.subRegionId);
          if (id === 'weather') return evaluateEntryRadar(STATE.catalog?.byName?.[itemId], { ...snapshot, currentRegion }, opts);
          if (id === 'creature') {
            const entry = STATE.creature.entries.find(row => row.codexId === itemId);
            const useOverride = opts.regionId || opts.subRegionId;
            return entry ? evaluateCreature(entry, useOverride ? { ...snapshot, environment: null,
              currentRegion: { ...currentRegion, environment: null }, currentSubRegion,
              location: { regionId: currentRegion.id }, subRegionId: currentSubRegion?.id } : snapshot) : null;
          }
          const entry = domains.getCatalog(id)?.byId?.[itemId];
          return entry ? domains.getDescriptor(id)?.evaluateItemNDim?.(entry, snapshot.environment, domains.getEvaluatedState(id)) || null : null;
        },
        projectPhysicalTempC: snapshot => projectPhysicalTempC(snapshot || STATE.lastSnapshot || {}),
        getMageBias, adjustMageBias: operations.setMageBias, getEternalOverride, setEternalOverride: operations.setEternalOverride,
        listDimensions: environmentExtensions.listDimensions, registerEnvironmentModifier: environmentExtensions.registerEnvironmentModifier, registerCirculationProvider: environmentExtensions.registerCirculationProvider, registerDimension: environmentExtensions.registerDimension,
        registerPhenologyPrototype: phenologyExtensions.registerPhenologyPrototype, registerPhenologyPulseRule: phenologyExtensions.registerPhenologyPulseRule,
         getEnvironmentText: environmentExtensions.getEnvironmentText, registerPhenologyProjection: environmentExtensions.registerPhenologyProjection,
         overrideSanctuaryConfig: environmentExtensions.overrideSanctuaryConfig
      },
      debug: { getLastTurnReport: getLastTurnDebugReport, diag: getTurnDebugSummary },
      injection: { registerSlot: injection.registerSlot, registerDeliverySlot: injection.registerDeliverySlot, previewTokenStats: previewTurnTokenStats,
        getTokenBreakdown: () => ({ ...operations.getTokenStats(), ...injection.getTokenBreakdown() }),
        getNextTurnCues: getNextTurnCues, queueNextTurnCue: queueNextTurnCueRuntime,
        prepareNextTurnCues: prepareNextTurnCuesRuntime, ackNextTurnCues: ackNextTurnCuesRuntime },
      authoring: { ...Object.fromEntries(Object.entries(authoring).filter(([k])=>k!=='registerAdapter')),
         normalizeCreatureRarity: turnApiNormalizeCreatureRarity,
         registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots,
         overrideSanctuaryConfig: environmentExtensions.overrideSanctuaryConfig, registerPhenologyProjection: environmentExtensions.registerPhenologyProjection },
      cdn: { getConfig: operations.getCdnConfig, applyUpdate: operations.applyCdnUpdate, disable: operations.disableCdnUpdate,
        getVersionState, checkUpdates: checkVersionUpdates,
        getVersionInfo: () => domainFrozenDto({ scriptVersion: SCRIPT_VERSION, worldbookVersion: WORLDBOOK_VERSION, minWorldbookVersion: MIN_WORLDBOOK_VERSION }),
        evaluateVersionState: input => domainFrozenDto(evaluateUpdateState(input)),
        compareVersions: (left, right) => compareSemVer(left, right) }
    }
  });
  function previewTurnTokenStats(overrides = {}) {
    const pureChassisMode = overrides.pureChassisMode ?? prefsStore.get('pureChassisMode');
    const creatureEnabled = overrides.modCreature ?? STATE.creature.enabled;
    const prompt = STATE.creature.promptText;
    return getRealismTokenStats(STATE.lastSnapshot, {
      realismMode: overrides.realismMode ?? prefsStore.get('realismMode'),
      bracketPair: overrides.weatherBracket ?? overrides.bracketPair ?? prefsStore.get('weatherBracket'),
      continentBrief: overrides.continentBrief ?? prefsStore.get('continentBrief'),
      subRegionBrief: overrides.subRegionBrief ?? prefsStore.get('subRegionBrief'),
      pureChassisMode,
      phenology: operations.getPhenology(),
      creatureText: creatureEnabled && !pureChassisMode && prompt ? `${prompt}\n${STORY_YIELD_RULE}` : ''
    });
  }

  function ingestGeoRows(raw) {
    syncManifests(raw.filter(row => !loreGeoMetadataOnly(row) && !isEnvironmentTextConfigRow(row)), {bridgeResult:STATE.bridgeResult});
    STATE.catalog=domains.getCatalog('weather');
    STATE.creature.entries=domains.getCatalog('creature')?.all || [];
  }
  let runtimeLandmarkCache;
  function listLandmarks({maxMsgId=journalFloor()}={}) {
    if(!Number.isSafeInteger(maxMsgId)||maxMsgId< -1)throw effGeoError('NO_FLOOR','maxMsgId');
    return getActiveCustomLandmarks(chatVars,maxMsgId);
  }

  function getLandmark(id,opts){return listLandmarks(opts).find(row=>row.id===id)||null;}
  function cleanBoundLandmark(draft,prior){
    const clean=effGeoCleanLandmark(draft), bound=effGeoLandmarkBinding(clean);
    if(bound.bindingStatus==='unresolved'){
      if(prior?.geoMode==='manual'&&prior.subRegionId===clean.subRegionId&&prior.regionId===clean.regionId)return clean;
      throw effGeoError('INVALID_BINDING','subRegionId');
    }
    if(clean.geoMode==='manual'&&bound.bindingStatus==='valid'&&clean.regionId!=null&&clean.regionId!==bound.regionId)throw effGeoError('INVALID_BINDING','regionId');
    return {...clean,regionId:bound.regionId,subRegionId:bound.subRegionId};
  }
  function previewLandmark(draft){
    const clean=cleanBoundLandmark(draft), point=effGeoLandmarkBinding(clean);
    const region=REGION_BY_ID[point.regionId],subRegion=SUBREGION_BY_ID[point.subRegionId];
    const locationText=`${region.shortName}·${clean.name}`;
    const loc=resolveLocation(locationText,{customLandmarks:[{...point,id:'lm_0'}]});
    const site=resolveSafetySite({...loc,regionId:region.id,subRegionId:subRegion.id,explicitSubRegionId:subRegion.id,landmark:{...point,id:'lm_0'}});
    const {baseEquilibrium,equilibrium,gateMode,maxSize}=site;
    return {regionId:region.id,subRegionId:subRegion.id,bindingStatus:point.bindingStatus,baseEquilibrium,equilibrium,gateMode,maxSize,locationText};
  }
  function validateLandmarkNames(items){
    if(items.length>64)throw effGeoError('LIMIT','64 landmarks');
    const seen=new Set();
    for(const row of items)for(const n of [row.name,...row.aliases].map(effGeoName)){
      if(seen.has(n))throw effGeoError('NAME_CONFLICT',n);seen.add(n);
    }
  }
  function allocateLandmark(record,row,floor){
    if(floor<0&&!row.pinnedPermanent)throw effGeoError('NO_FLOOR','create');
    if(record.seq>=Number.MAX_SAFE_INTEGER)throw effGeoError('LIMIT','landmark sequence');
    return {...row,id:`lm_${++record.seq}`,createdAtMsgId:row.pinnedPermanent?0:floor};
  }
  function mutateLandmarks(change){
    const revision=chatRevision,floor=journalFloor();
    return enqueueTurn(async()=>{
      const check=()=>{if(revision!==chatRevision||floor!==journalFloor()||!isActive())throw effGeoError('STALE_CHAT','landmarks');};
      check();
      if(firstInvalidFloor!=null)await runSyncLatest(false,{skipCodex:true});
      check();
      let changed=false, result;
      try{result=chatVars.run(()=>{
        const record=effGeoLandmarkRecord(varsNow()[CUSTOM_LANDMARK_KEY]), before=effGeoCanonical(record);
        const value=change(record,floor);
        if(before!==effGeoCanonical(record)){
          validateLandmarkNames(record.items);
          h.insertOrAssignVariables({[CUSTOM_LANDMARK_KEY]:record},{type:'chat'});
          changed=true;
        }
        return value;
      });}catch(error){if(error.code)throw error;throw effGeoError('WRITE_FAILED',error.message);}
      if(changed){
        try{await runSyncLatest(false,{skipCodex:true});}
        catch(error){
          // The landmark commit already succeeded. Retain it and report the refresh failure separately.
          if(revision!==chatRevision||!isActive())throw effGeoError('STALE_CHAT','landmarks');
          runtimeLandmarkCache=listLandmarks();lastLandmarkSignature=effGeoCanonical(runtimeLandmarkCache);
          publishApi(['landmarks']);
          console.warn('[AstariaWeather] landmark refresh failed',error);
        }
        check();
      }
      return result;
    });
  }
  function createLandmark(draft){return mutateLandmarks((record,floor)=>{
    const row=allocateLandmark(record,cleanBoundLandmark(draft),floor);record.items.push(row);return effGeoLandmarkBinding(row);
  });}
  function updateLandmark(id,partial){return mutateLandmarks((record,floor)=>{
    const i=record.items.findIndex(r=>r.id===id);if(i<0)throw effGeoError('NOT_FOUND',id);
    const old=record.items[i],clean=cleanBoundLandmark({...old,...partial},old);
    if(old.pinnedPermanent&&!clean.pinnedPermanent&&floor<0)throw effGeoError('NO_FLOOR','update');
    const row={...clean,id:old.id,createdAtMsgId:clean.pinnedPermanent?0:old.pinnedPermanent?floor:old.createdAtMsgId};
    record.items[i]=row;return effGeoLandmarkBinding(row);
  });}
  function removeLandmark(id){return mutateLandmarks(record=>{const i=record.items.findIndex(r=>r.id===id);if(i<0)return false;record.items.splice(i,1);return true;});}
  function exportLandmarks(){const record=effGeoLandmarkRecord(varsNow()[CUSTOM_LANDMARK_KEY]);return JSON.stringify({...record,items:record.items.filter(r=>r.pinnedPermanent||r.createdAtMsgId<=journalFloor())},null,2);}
  function importLandmarks(json,{mode='merge'}={}){
    return mutateLandmarks((record,floor)=>{
      let data;try{data=JSON.parse(json);}catch{throw effGeoError('BAD_LANDMARK','import JSON');}
      if(!['merge','replace'].includes(mode)||data?.schema!=='astaria.landmarks.v1'||!Array.isArray(data.items))throw effGeoError('BAD_LANDMARK','import schema');
      const incoming=data.items.map(r=>cleanBoundLandmark(r));validateLandmarkNames(incoming);
      let added=0,updated=0,skipped=0;
      const original=record.items,replacement=mode==='replace'?[]:[...original];
      for(const item of incoming){
        const old=original.find(r=>effGeoName(r.name)===effGeoName(item.name));
        if(old&&effGeoCanonical(cleanBoundLandmark(old,old))===effGeoCanonical(item)){skipped++;if(mode==='replace')replacement.push(old);continue;}
        if(old&&mode==='merge')throw effGeoError('NAME_CONFLICT',item.name);
        if(old){
          if(old.pinnedPermanent&&!item.pinnedPermanent&&floor<0)throw effGeoError('NO_FLOOR','import');
          replacement.push({...item,id:old.id,createdAtMsgId:item.pinnedPermanent?0:old.pinnedPermanent?floor:old.createdAtMsgId});updated++;
        }else{replacement.push(allocateLandmark(record,item,floor));added++;}
      }
      record.items=replacement;return {added,updated,skipped,total:replacement.length};
    });
  }
  async function refreshCatalog(force) {
    const now = Date.now();
    if (!force && STATE.lastScanAt && now - STATE.lastScanAt < 8000) return STATE.catalog;
    const revision=chatRevision;
    try {
      const catalog=await scanActiveWorldbooks(h,{force: Boolean(force), cache:catalogScanCache,reuseRawProjection:true,onScanReport:details=>{
        if (isActive() && revision === chatRevision) {
          if (details.status === 'completed') scanWarnings = [...(details.warnings || []), ...geoWarnings];
          reportWorldbooks?.({ ...details, geoWarnings });
        }
      },bridgeResult:STATE.bridgeResult},(rawEntries,{books, environmentText})=>{
        if(!isActive()||revision!==chatRevision)return STATE.catalog;
        const bookRows=new Map(books.map(book=>[book.name,book.status==='read'?[]:(geoBooks.get(book.name)||[])]));
        for(const row of rawEntries)bookRows.get(row._world)?.push(row);
        const rows=[...bookRows.values()].flat();
        const {patches,warnings}=extractGeoPatchesFromLorebooks(rows),before=getGeoRevision();
        try{applyEffectiveGeoPatches(patches,localGeo);geoSources=patches;geoWarnings=[...warnings,...getEffectiveGeo().warnings];}
        catch(error){geoWarnings=[...warnings,{code:error.code,source:'effective',path:error.path}];}
        if(before!==getGeoRevision())pendingGeo=true;
        geoBooks=bookRows;lastGeoRows=rows;
        ephemerisRows = rows;
        const bookText = books.every(book => book.status === 'read') ? environmentText : null;
        environmentExtensions.setWorldbookEnvironmentText?.(bookText ?? readWorldbookEnvironmentText(rows));
        ingestGeoRows(rows);
        return STATE.catalog;
      });
      if(!isActive()||revision!==chatRevision)return STATE.lastSnapshot;
      STATE.catalog=catalog;
      STATE.lastScanAt=now;
    } catch (e) { /* keep previous */ }
    return STATE.catalog;
  }

  function computeForMessage(msgId, {persistSeed=true,historical=false,saved,auditInjection=false,statData=readStatData(msgId,{historical})}={}) {
    const world=statData?.世界 || {};
    const worldTime=world.时间 || '';
    const savedLoc=saved?.location;
    const worldLocation=savedLoc?.raw || savedLoc?.subRegionId || savedLoc?.regionId || world.地点 || '';
    const seed=saved?.seed || getOrCreateSeed({persist:persistSeed});
    const confirmedTime=msgId==null?null:readWeatherHistory(varsNow()).filter(row=>Number(row.msgId)<Number(msgId)&&row.snapshot?.time&&
      row.snapshot.timeSource!=='seed-fallback'&&row.snapshot.timeProvisional!==true).sort((a,b)=>Number(b.msgId)-Number(a.msgId))[0]?.snapshot;
    const statTime=saved?.time?null:parseWorldTime(worldTime);
    const timing=saved?.time ? {time:saved.time,timeSource:saved.timeSource,timeProvisional:saved.timeProvisional} :
      resolveOpeningTime({seed,statTime,confirmed:confirmedTime,hint:statTime||confirmedTime?undefined:readOpeningHint?.(msgId)});
    const userTexts = readRecentUserMessages(msgId, 2);
    const chasedNames = extractChasedPhenomena(userTexts, STATE.catalog);
    const pins = loadChasePins(h);
    const blacklistNames = loadBlacklist(h);
    const mutedNames = loadMutedPool(h);
    const poolPolicy = loadPoolPolicy(h);
    const codexData = loadCodex(h, effectiveMaxFloor() === undefined ? undefined : { maxFloor: effectiveMaxFloor() });
    const unlockedNames = Object.keys((codexData && codexData.unlocked) || {});
    const weatherSnapshot = computeWorldWeather({
      seed,
      ...timing,
      worldLocation,
      customLandmarks: saved ? (saved.location?.landmark&&SUBREGION_BY_ID[saved.location.subRegionId]?[{...saved.location.landmark,regionId:saved.location.regionId,subRegionId:saved.location.subRegionId,aliases:[worldLocation]}]:[]) :
        listLandmarks({maxMsgId:Number.isSafeInteger(msgId)?msgId:journalFloor()}),
      extension: environmentExtensions,
      statData,
      loreCatalog: STATE.catalog,
      eternalOverride: getEternalOverride(),
      chasedNames,
      blacklistedNames: blacklistNames,
      mutedNames,
      unlockedNames,
      poolPolicy,
      chasePins: pins.items,
      msgId,
      mageBias: getMageBias(),
      auditInjection
    });
    return { ...weatherSnapshot, ephemeris: loreScannerEvaluateEphemeris(ephemerisRows, statData, currentMeteorDays) };
  }

  function resolveTurnTiming(msgId, statData) {
    const worldTime = statData?.世界?.时间 || '';
    const confirmedTime = msgId == null ? null : readWeatherHistory(varsNow()).filter(row => Number(row.msgId) < Number(msgId) && row.snapshot?.time &&
      row.snapshot.timeSource !== 'seed-fallback' && row.snapshot.timeProvisional !== true).sort((a, b) => Number(b.msgId) - Number(a.msgId))[0]?.snapshot;
    const statTime = parseWorldTime(worldTime);
    const seed = getOrCreateSeed({ persist: false });
    return resolveOpeningTime({ seed, statTime, confirmed: confirmedTime, hint: statTime || confirmedTime ? undefined : readOpeningHint?.(msgId) });
  }

  function journalFloor() {
    const id = getLatestMessageId();
    return Number.isSafeInteger(id) ? id : -1;
  }

  const nearName = value => String(value ?? '').normalize('NFKC').trim();
  const nearCatalogDomain = domain => domain === 'plant' ? 'material' : 'creature';
  const nearEntryId = (entry, domain) => String((domain === 'plant' ? entry.entryId ?? entry.w3Id ?? entry.id : entry.codexId) ?? '');
  const nearRows = vars => Array.isArray(vars[PENDING_NEAR_INSPECTIONS_KEY]) ? vars[PENDING_NEAR_INSPECTIONS_KEY] : [];
  const nearSameTarget = (a, b) => a.domain === b.domain && a.entryId === b.entryId;
  function nearTargetEntry(domain, matches) {
    if (!['creature', 'plant'].includes(domain)) return null;
    const catalogDomain = nearCatalogDomain(domain);
    const spec = domains.getDescriptor?.(catalogDomain);
    const pureChassis = loadPureChassisMode(h);
    const canEvaluate = provider => policyFor(provider.id).enabled && !(provider.skipSamplingInPureChassis && pureChassis);
    if (pendingNearDomainCleanup.has(catalogDomain)
      || (domains.getDescriptor && !spec) || (spec && !spec.capabilities?.includes(domain === 'plant' ? 'resourceDisclosure' : 'monsterDisclosure'))
      || (domains.activeDomains ? !domains.activeDomains(canEvaluate).includes(spec) : !policyFor(catalogDomain).enabled)) return null;
    const allowOccult = occultEnabled();
    return (domains.getCatalog(catalogDomain)?.all || []).find(entry => (domain !== 'plant' || entry.subkind === 'plant')
      && !entry.disabled && entry.admission?.wikiEligible !== false && entry.admission?.reason !== 'invalid_record'
      && (allowOccult || !(entry.occultExclusive || entry.w3?.occultExclusive)) && matches(entry)) || null;
  }
  function resolveNearTarget(name) {
    const key = nearName(name);
    if (!key) return null;
    for (const domain of ['creature', 'plant']) {
      const entry = nearTargetEntry(domain, row => [row.name, ...(row.aliases || [])].some(alias => nearName(alias) === key));
      const entryId = entry && nearEntryId(entry, domain);
      if (entryId) return { domain, entryId, name: entry.name };
    }
    return null;
  }
  function scheduleNearDomainCleanup(catalogDomain, removedSpec) {
    const revision = chatRevision;
    pendingNearDomainCleanup.add(catalogDomain);
    return enqueueTurn(() => {
      if (revision !== chatRevision || !isActive()) return;
      pendingNearDomainCleanup.delete(catalogDomain);
      if (removedSpec && domains.getDescriptor?.(catalogDomain) === removedSpec) return; // domain transaction rolled back
      const rows = nearRows(h.getVariables({ type: 'chat' }));
      const next = rows.filter(row => row?.resolvedAtFloor != null || nearCatalogDomain(row?.domain) !== catalogDomain);
      if (next.length === rows.length) return;
      chatVars.run(() => h.insertOrAssignVariables({ [PENDING_NEAR_INSPECTIONS_KEY]: next }, { type: 'chat' }));
      publishApi(['pendingNear', 'codex']);
    });
  }
  function nearMessageReader() {
    const rows = new Map();
    return floor => {
      if (!rows.has(floor)) {
        const row = readChatSlice(floor)?.at(-1);
        const id = row?.message_id ?? row?.msgId ?? row?.id;
        rows.set(floor, id == null || Number(id) === floor ? row : undefined);
      }
      return rows.get(floor);
    };
  }
  function nearMessageHash(row) {
    return hostIsCompletedChatMessage(row) ? hashStr(JSON.stringify([hostIsUserMessage(row), row.send_date ?? row.timestamp,
      row.swipe_id, row.swipes?.[row.swipe_id] ?? row.message ?? row.mes])) : null;
  }
  function nearSourceValid(row, floor, readMessage) {
    return Number.isSafeInteger(row.originFloor) && Number.isSafeInteger(row.requestedAtFloor)
      && row.originFloor >= 0 && row.originFloor <= row.requestedAtFloor && row.requestedAtFloor <= floor
      && row.originHash != null && nearMessageHash(readMessage(row.originFloor)) === row.originHash
      && (row.requestHash == null || nearMessageHash(readMessage(row.requestedAtFloor)) === row.requestHash);
  }
  function pendingNearDto(row, entry) {
    return { domain: row.domain, entryId: row.entryId, name: entry.name, originFloor: row.originFloor,
      requestedAtFloor: row.requestedAtFloor, status: 'pendingNear' };
  }
  function getPendingNearInspections() {
    if (!isActive()) return domainFrozenDto([]);
    const floor = journalFloor(), readMessage = nearMessageReader();
    const cutoff = Math.min(floor, firstInvalidFloor == null ? floor : firstInvalidFloor - 1);
    return domainFrozenDto(nearRows(varsNow()).flatMap(row => {
      if (!row || (row.resolvedAtFloor != null && row.resolvedAtFloor <= cutoff) || !nearSourceValid(row, cutoff, readMessage)) return [];
      const entry = nearTargetEntry(row.domain, item => nearEntryId(item, row.domain) === row.entryId);
      return entry ? [pendingNearDto(row, entry)] : [];
    }));
  }
  function isNearInspectionPending(name, floor) {
    const target = resolveNearTarget(name);
    if (!target || (floor !== undefined && !validNearCardFloor(Number(floor), journalFloor()))) return false;
    return getPendingNearInspections().some(row => nearSameTarget(row, target));
  }
  function validNearCardFloor(floor, latest) {
    return Number.isSafeInteger(floor) && floor >= 0 && floor <= latest && (firstInvalidFloor == null || floor < firstInvalidFloor);
  }
  function triggerNearInspection(name, floor = getLatestMessageId()) {
    return changePendingNear(name, Number(floor), false);
  }
  function revokeNearInspection(name, floor = getLatestMessageId()) {
    return changePendingNear(name, Number(floor), true);
  }
  function nextNearUserFloor(after, through, readMessage) {
    for (let floor = after + 1; floor <= through; floor++) {
      const row = readMessage(floor);
      if (hostIsUserMessage(row) && hostIsCompletedChatMessage(row)) return floor;
    }
    return null;
  }
  function changePendingNear(name, originFloor, revoke) {
    const requestedAtFloor = journalFloor(), revision = chatRevision;
    if (!isActive() || !validNearCardFloor(originFloor, requestedAtFloor)) return revoke ? false : null;
    clearChatCache?.();
    const readMessage = nearMessageReader();
    const originHash = nearMessageHash(readMessage(originFloor));
    const target = originHash != null && resolveNearTarget(name);
    if (!target) return revoke ? false : null;
    const request = { ...target, originFloor, originHash, requestedAtFloor,
      requestHash: nearMessageHash(readMessage(requestedAtFloor)), status: 'pendingNear' };
    const descriptor = domains.getDescriptor?.(nearCatalogDomain(target.domain));
    return enqueueTurn(() => {
      const latest = journalFloor();
      if (!isActive() || revision !== chatRevision || !validNearCardFloor(requestedAtFloor, latest)
        || descriptor !== domains.getDescriptor?.(nearCatalogDomain(target.domain))) return revoke ? false : null;
      clearChatCache?.();
      const readCurrent = nearMessageReader();
      const entry = nearTargetEntry(target.domain, row => nearEntryId(row, target.domain) === target.entryId);
      if (!entry || !nearSourceValid(request, latest, readCurrent)) return revoke ? false : null;
      let changed = false;
      const result = chatVars.run(() => {
        const rows = nearRows(h.getVariables({ type: 'chat' }));
        const index = rows.findIndex(row => row && row.resolvedAtFloor == null && nearSameTarget(row, target) && nearSourceValid(row, latest, readCurrent));
        if (revoke && (index < 0 || nextNearUserFloor(rows[index].requestedAtFloor, requestedAtFloor, readCurrent) != null)) return false;
        if (!revoke && index >= 0) return pendingNearDto(rows[index], entry);
        const next = [...rows];
        if (revoke) next[index] = { ...rows[index], status: 'revoked', resolvedAtFloor: requestedAtFloor };
        else next.push(request);
        h.insertOrAssignVariables({ [PENDING_NEAR_INSPECTIONS_KEY]: next }, { type: 'chat' });
        changed = true;
        return revoke ? true : pendingNearDto(request, entry);
      });
      if (changed) {
        publishApi(['pendingNear', 'codex']);
        STATE.textFloatCtrl?.scheduleScan?.(0);
      }
      return result;
    });
  }

  function advancePendingNear(floor, message, ready) {
    const vars = h.getVariables({ type: 'chat' });
    const rows = nearRows(vars);
    if (!rows.some(row => row && row.resolvedAtFloor == null)) return;
    const readMessage = nearMessageReader();
    const advance = ready && hostIsUserMessage(message) && hostIsCompletedChatMessage(message);
    const additions = { creature: [], material: [] };
    let changed = false;
    const next = rows.flatMap(row => {
      if (!row || row.resolvedAtFloor != null) return [row];
      const entry = nearSourceValid(row, floor, readMessage)
        && nearTargetEntry(row.domain, item => nearEntryId(item, row.domain) === row.entryId);
      if (!entry) { changed = true; return []; }
      // If the host missed the real next user turn, don't apply this on a later one.
      const missedFloor = nextNearUserFloor(row.requestedAtFloor, floor - 1, readMessage);
      if (missedFloor != null) {
        changed = true;
        return [{ ...row, status: 'expired', resolvedAtFloor: missedFloor }];
      }
      if (!advance || floor <= row.requestedAtFloor) return [row];
      changed = true;
      const domain = nearCatalogDomain(row.domain);
      additions[domain].push(domain === 'creature'
        ? { op: 'near', id: row.entryId, imageUnmasked: true }
        : { op: 'near', domain, entryId: row.entryId, originFloor: floor, imageUnmasked: true });
      return [{ ...row, status: 'consumed', resolvedAtFloor: floor }];
    });
    if (!changed) return;
    const patch = { [PENDING_NEAR_INSPECTIONS_KEY]: next };
    for (const [domain, events] of Object.entries(additions)) {
      if (events.length) Object.assign(patch, pools.stageEvents(domain, vars, events, floor).patch);
    }
    h.insertOrAssignVariables(patch, { type: 'chat' });
  }

  function turnChangeJournal(change) {
    const revision = chatRevision;
    const floor = journalFloor();
    if (floor < 0) return;
    return enqueueTurn(async () => {
      if (!isActive() || revision !== chatRevision || floor !== journalFloor()) return;
      if (firstInvalidFloor != null) await runSyncLatest(false);
      if (!isActive() || revision !== chatRevision || floor !== journalFloor() || firstInvalidFloor != null) return;
      const updated = chatVars.run(() => change(h.getVariables({ type: 'chat' }), floor));
      if (updated) return runSyncLatest(false, { skipCodex: true });
    });
  }

  function changeCreatureJournal(makeEvents) {
    return turnChangeJournal((vars, floor) => {
      const events = loadCreatureJournal(vars, floor);
      const additions = makeEvents(replayCreatureJournal(events, STATE.creature.entries));
      if (!additions.length) return false;
      events.push(...additions.map(event => ({ ...event, floor })));
      h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: events }, { type: 'chat' });
      return true;
    });
  }

  function invalidateCreatureFloor(firstInvalid) {
    if (!Number.isSafeInteger(firstInvalid)) return;
    firstInvalidFloor = firstInvalidFloor == null ? firstInvalid : Math.min(firstInvalid, firstInvalidFloor);
  }

  let turnTail = Promise.resolve();
  function enqueueTurn(task) {
    STATE.queuedSync = null;
    const done = turnTail.then(task);
    turnTail = done.catch(() => {});
    return done;
  }

  function syncLatest(forceCatalog, syncOpts) {
    const queued = STATE.queuedSync;
    if (queued) {
      queued.forceCatalog ||= Boolean(forceCatalog);
      queued.skipCodex &&= Boolean(syncOpts?.skipCodex);
      queued.auditPreSend ||= Boolean(syncOpts?.auditPreSend);
      return queued.done;
    }
    const request = { forceCatalog: Boolean(forceCatalog), skipCodex: Boolean(syncOpts?.skipCodex),
      auditPreSend: Boolean(syncOpts?.auditPreSend) };
    request.done = enqueueTurn(() => {
      if (STATE.queuedSync === request) STATE.queuedSync = null;
      return runSyncLatest(request.forceCatalog, request);
    });
    STATE.queuedSync = request;
    return request.done;
  }

  async function runSyncLatest(forceCatalog, syncOpts) {
    STATE.busy = true;
    clearChatCache?.();
    const skipCodex = Boolean(syncOpts?.skipCodex);
    const revision = chatRevision;
    try {
      if (!occultHostSynced || syncOpts?.syncOccult) {
        const setting = typeof varsNow()[OCCULT_CHAT_KEY] === 'boolean' ? varsNow()[OCCULT_CHAT_KEY] : prefsStore.get('occultSystemEnabled') === true;
        await syncOccultWorldbooks(h, setting === true);
        occultHostSynced = true;
      }
      if(!syncOpts?.skipGeoScan)await refreshCatalog(Boolean(forceCatalog));
      if (!isActive() || revision !== chatRevision) return STATE.lastSnapshot;
      let nextPhenology;
      let glow;
      const oldCreature = { ...STATE.creature };
      const oldPhenology = STATE.phenology;
      let turn;
      try {
        turn = chatVars.run(() => {
          const msgId = getLatestMessageId();
          const message = readChatSlice(msgId)?.at(-1);
          // Some hosts regenerate via MESSAGE_RECEIVED/UPDATED without emitting MESSAGE_SWIPED.
          // Ordinary refreshes on the same floor are not a regeneration.
          const stamp = message && { id: msgId, hash: hashStr(JSON.stringify([message.swipe_id, message.is_user, message.role, hostIsCompletedChatMessage(message), message.message ?? message.mes])) };
          if (stamp && STATE.creatureFloorStamp?.id === msgId && STATE.creatureFloorStamp.hash !== stamp.hash) invalidateCreatureFloor(msgId);
          if (Number.isSafeInteger(msgId)&&Number.isSafeInteger(STATE.creatureFloorStamp?.id)&&msgId<STATE.creatureFloorStamp.id)invalidateCreatureFloor(msgId+1);
          if (hostHasLiveChatSource(h)) {
            const cutoff = Number.isSafeInteger(msgId) ? msgId : -1;
            const vars = h.getVariables({ type: 'chat' }) || {};
            const staleHistory = (Array.isArray(vars.astaria_weather_history) && vars.astaria_weather_history.some(row => Number(row?.msgId) > cutoff))
              || pools.journalKeys().some(key => Array.isArray(vars[key]) && vars[key].some(row => Number(row?.floor) > cutoff))
              || nearRows(vars).some(row => row?.requestedAtFloor > cutoff || row?.resolvedAtFloor > cutoff)
              || Object.values(vars.astaria_weather_codex?.unlocked || {}).some(row => Array.isArray(row?.storyFloors) && row.storyFloors.some(f => f > cutoff));
            if (staleHistory) invalidateCreatureFloor(cutoff + 1);
          }
          if (firstInvalidFloor != null) {
            const vars = h.getVariables({ type: 'chat' });
            if (!Array.isArray(vars[CREATURE_JOURNAL_KEY])) {
              h.insertOrAssignVariables({ [CREATURE_JOURNAL_KEY]: loadCreatureJournal(vars, firstInvalidFloor - 1) }, { type: 'chat' });
            }
            chatVars.rollbackAfterFloor(firstInvalidFloor - 1, pools.journalKeys(),{creatureEntries:STATE.creature.entries||[],replayCreature:replayCreatureJournal});
          }
          if (clearShareOnSync && loadMemoShare(h)) clearMemoShare(h);
          const statData=readStatData(msgId);
          try { currentMeteorDays = h.getLocalStorage?.()?.getItem?.('asteria-sky:meteorDays') ?? null; } catch { currentMeteorDays = null; }
          const timing = resolveTurnTiming(msgId, statData);
          // Stage both the reservation transition and the near journals before evaluating this turn's prompts.
          advancePendingNear(Number.isSafeInteger(msgId) ? msgId : -1, message, timing.timeProvisional !== true);
          if (timing.timeProvisional === true) {
            const standbySnap = domainFrozenDto({ version: SCRIPT_VERSION, awaitingWorldTime: true, timeProvisional: true,
              timeSource: timing.timeSource || 'seed-fallback', time: null, location: null, environment: null, currentRegion: null,
              currentSubRegion: null, regions: {}, forecastNext: [], upcomingCelestial: [], celestial: null, ephemeris: null, globalPhenomena: [] });
            const slotKeys = injection.listVarKeys?.() ?? injection.listSlots?.().map(slot => slot.varKey)
              ?? ['astaria_weather_inject', 'astaria_creature_inject', 'astaria_phenology_inject', 'astaria_material_inject', 'astaria_book_inject'];
            const vars = varsNow();
            if (slotKeys.some(key => vars[key]?.text)) h.insertOrAssignVariables(Object.fromEntries(slotKeys.map(key => [key, { text: '', awaitingWorldTime: true }])), { type: 'chat' });
            return { standbySnap, stamp, floor: msgId };
          }
          const aiTexts = readRecentAssistantMessages(msgId, 1);
          const completedAssistant = hostIsCompletedAssistant(message);
          const collect = !skipCodex && completedAssistant && hasPlayerStartedStory(msgId);
          const priorGeneratedFloor = completedAssistant && readWeatherHistory(varsNow())
            .find(row => Number(row.msgId) === msgId && row.generated === true);
          const alreadyGenerated = Boolean(priorGeneratedFloor);
          const commitDelivery = Boolean(collect && completedAssistant && !alreadyGenerated);
          const preSendStamp = stamp && syncOpts?.auditPreSend && (message.is_user === true || message.role === 'user')
            ? `${stamp.id}:${stamp.hash}` : null;
          const auditInjection = prefsStore.get('debugInjectionLog') === true
            && (commitDelivery || (preSendStamp !== null && preSendStamp !== lastPreSendAudit));
          const { auditDraws, ...snapshot } = computeForMessage(msgId, { statData, auditInjection });
          let snap = snapshot;
          let auditReport = null;
          let auditProjection = null;
          const wakeConfig = prefsStore.getWakeQuotaConfig?.();
          let wakeMessages = readWakeWindow?.(msgId, wakeConfig);
          if (wakeMessages && hostIsUserMessage(message) && hostIsCompletedChatMessage(message)) {
            const text = w3NarrativeOnly(message.message ?? message.mes ?? '', false);
            const maxChars = wakeConfig?.greenLightScanCharsPerFloor ?? Infinity;
            if (text) wakeMessages = [{ floor: msgId, role: 'user', text: Array.from(text).slice(0, maxChars).join('') }, ...wakeMessages]
              .slice(0, wakeConfig?.greenLightScanFloors ?? 4);
          }
          const cues = prepareNextTurnCuesPatchRuntime({ generation: `${msgId}:${stamp?.hash ?? ''}` });
          const turnCtx = domainFrozenDto({ msgId, messageHash: stamp?.hash, allowCollect: collect, seed: snap.seed, auditInjection,
            pureChassisMode: loadPureChassisMode(h), occultSystemEnabled: typeof varsNow()[OCCULT_CHAT_KEY] === 'boolean' ? varsNow()[OCCULT_CHAT_KEY] : prefsStore.get('occultSystemEnabled') === true,
            statData, prefs: prefsStore.snapshot(), wakeConfig, preparedCues: cues.prepared,
            wakeMessages,
            chat: readChatContext(msgId) || [], recentUserTexts: readRecentUserMessages(msgId, 2), recentAiTexts: aiTexts, latestRawAiMessage: aiTexts[0] || '',
            syncMode: firstInvalidFloor != null ? 'swipe_or_edit' : skipCodex ? 'pre_send' : 'normal' });
          let reduced;
          let renderReceipts = [];
          let deliveredPhenologyBanners = [];
          let deliveredEntries = [];
          let breakdown;
          let cueDeliveryIds = [];
          const saved = saveWeatherToChat(h, msgId, snap, null, phenology => {
            if (phenology) nextPhenology = { ...phenology, bannerItems: deliveredPhenologyBanners };
          }, null, {
            auditInjection, persistFloor: completedAssistant || hostIsUserMessage(message) && hostIsCompletedChatMessage(message),
            persistStory: collect || alreadyGenerated,
            evaluate: (history, vars) => {
              const evaluated=coordinator.evaluateDomains(turnCtx,snap.environment,domainFrozenDto(history),vars,snap);
              snap=evaluated.resolvedSnapshot;
              return evaluated;
            },
            reduce: (evaluated, vars) => {
              reduced = coordinator.reduceJournals(turnCtx, evaluated, vars, renderReceipts, { commitDelivery });
              return reduced;
            },
            finalizePatch: patch => {
              if (cueDeliveryIds.length) Object.assign(patch, ackNextTurnCues(cues.patch, cueDeliveryIds, msgId));
              if (auditProjection?.rendered.auditSlots.some(slot => patch[slot.varKey]?.text)) {
                const catalogs = Object.fromEntries(Object.entries(w3CatalogMap()).map(([id, catalog]) => [id, catalog?.all || []]));
                auditReport = turnAuditReport({ ...auditProjection, turnCtx, snapshot: { ...snap, auditDraws }, patch, catalogs,
                  scanWarnings, revision: turnDebugRevision + 1, occultEnabled: occultEnabled() });
              }
              return patch;
            },
            project: (evaluated, prompts) => {
              const computed = coordinator.projectPrompts(turnCtx, snap.environment, evaluated.outputs, evaluated.delivery, prompts);
              renderReceipts = computed.receipts;
              const catalogs = w3CatalogMap();
              const cuesDelivered = renderReceipts.filter(row => row.kind === 'cue'
                && ['weather', 'phenology'].includes(row.ref?.domain));
              deliveredEntries = cuesDelivered.map(({ ref }) => (catalogs[ref.domain]?.all || [])
                .find(entry => w3EntryRef(entry, ref.domain)?.entryId === ref.entryId)).filter(Boolean);
              if (evaluated.outputs.phenology?.picked && prompts.phenomenonCue && computed.patch.astaria_weather_inject?.text?.includes(prompts.phenomenonCue)) {
                deliveredEntries.push(evaluated.outputs.phenology.picked);
                deliveredPhenologyBanners = evaluated.outputs.phenology.bannerItems || [];
              }
              if (auditInjection) auditProjection = { evaluated, prompts, rendered: computed };
              const floor = prompts.floor;
              if (floor) {
                floor.generated = commitDelivery || alreadyGenerated;
                if (priorGeneratedFloor?.wake) floor.wake = priorGeneratedFloor.wake;
              }
              if (floor && !floor.projectionOnly && commitDelivery) {
                const companion=evaluated.outputs.creature?.view?.companion;
                if(companion?.pickedRefs?.length&&computed.patch.astaria_creature_inject?.text){
                  const {turnIndex,sceneKey,pickedRefs:refs}=companion;
                  floor.domains.creature={...floor.domains.creature,companion:{turnIndex,sceneKey,refs}};
                }
                floor.wake = {
                  passiveKeys:computed.receipts.filter(row=>row.kind==='passive').map(row=>row.key),
                  guaranteedKeys:computed.receipts.filter(row=>row.kind==='guaranteed').map(row=>row.key)
                };
                if (evaluated.journals.material?.policy.enabled) floor.domains.material = {...floor.domains.material,wake:floor.wake};
              }
              if (commitDelivery) cueDeliveryIds = computed.receipts.filter(row => row.kind === 'cue').map(row => row.deliveryId).filter(Boolean);
              const fields = getRealismTokenStats(snap, { weatherText: computed.patch.astaria_weather_inject?.text ?? '',
                creatureText: computed.patch.astaria_creature_inject?.text ?? '',
                phenology: evaluated.outputs.phenology, customTexts: Object.entries(computed.patch)
                  .filter(([key]) => !['astaria_weather_inject', 'astaria_creature_inject'].includes(key)).map(([, slot]) => slot.text) });
              breakdown = { ...computed.breakdown, ...fields };
              return computed.patch;
            }
          });
          if (!saved) throw new Error('Could not stage the weather snapshot');
          if (turnCtx.pureChassisMode) glow = false;
          if (collect && !turnCtx.pureChassisMode) {
            const autoMintMemo = prefsStore.get('modMemoAutoCollect');
            const codexRes = recordCodexFromSnapshot(h, snap, {
              aiTexts: completedAssistant ? [message.message ?? message.mes ?? ''] : [],
              loreCatalog: STATE.catalog,
              phenologyEntries: domains.getCatalog('phenology')?.all,
              deliveredEntries,
              weatherBracket: turnCtx.prefs.weatherBracket,
              msgId,
              blacklistNames: loadBlacklist(h),
              mutedNames: loadMutedPool(h),
              autoMintMemo
            });
            const curTurnKey = buildTurnKey(snap, msgId);
            const memoNow = loadMemoBook(h);
            const isTurnAcked = Boolean(
              curTurnKey && (
                STATE.ackedPurpleTurnKey === curTurnKey ||
                (memoNow && memoNow.ackedTurnKey === curTurnKey)
              )
            );
            const hasNewGrant = Boolean(
              codexRes && (
                (Array.isArray(codexRes.newlyUnlocked) && codexRes.newlyUnlocked.length) ||
                (Array.isArray(codexRes.inboxAdded) && codexRes.inboxAdded.length)
              )
            );
            const hasActivePhenom = Boolean(
              (codexRes && codexRes.narrativeMatchedCount > 0) ||
              (snap && snap.currentRegion && snap.currentRegion.special) ||
              (snap && snap.localSurprise)
            );
            if (hasNewGrant || (!isTurnAcked && hasActivePhenom)) glow = true;
            else if (isTurnAcked) glow = false;
          }
          return { snap, stamp, reduced, breakdown, auditReport, preSendStamp, floor: msgId };
        });
      } catch (e) {
        for (const key of Object.keys(STATE.creature)) {
          if (!Object.hasOwn(oldCreature, key)) delete STATE.creature[key];
        }
        Object.assign(STATE.creature, oldCreature);
        STATE.phenology = oldPhenology;
        throw e;
      }
      if (turn.standbySnap) {
        firstInvalidFloor = null;
        clearShareOnSync = false;
        STATE.lastSnapshot = turn.standbySnap;
        STATE.lastSnapshotFloor = Number.isSafeInteger(turn.floor) ? turn.floor : null;
        STATE.creature = { ...STATE.creature, entries: STATE.creature.entries || [], rows: [], companion: null, candidates: [], pickedId: null, encountered: new Set(), unlocked: {}, woken: [], fragmentLights: {}, promptText: '' };
        STATE.phenology = null;
        injection.publishBreakdown({ slots: [], totalTokens: 0 });
        const bridgeResult = await syncInjectionBridge();
        if (!isActive() || revision !== chatRevision) return STATE.lastSnapshot;
        STATE.bridgeResult = bridgeResult;
        publishApi(['snapshot', 'catalog', 'pool', 'codex', 'tokenBudget', 'pendingNear']);
        return turn.standbySnap;
      }
      firstInvalidFloor = null;
      clearShareOnSync = false;
      STATE.creatureFloorStamp = turn.stamp;
      STATE.lastSnapshot = domainFrozenDto(turn.snap);
      STATE.lastSnapshotFloor = Number.isSafeInteger(turn.floor) ? turn.floor : null;
      STATE.phenology = nextPhenology;
      const creatureView = turn.reduced.views.creature?.view;
      if (creatureView && policyFor('creature').enabled) Object.assign(STATE.creature, creatureView, { enabled: true, encountered: new Set(creatureView.encountered) });
      else if (!policyFor('creature').enabled || (domains.getDescriptor && !domains.getDescriptor('creature'))) {
        clearCreatureProjection({ clearCatalog: !domains.getDescriptor?.('creature') });
      }
      coordinator.commitAndPublish(turn.reduced, turn.breakdown);
      if (turn.auditReport) {
        lastTurnDebugReport = turn.auditReport;
        turnDebugRevision = turn.auditReport.revision;
        if (turn.preSendStamp) lastPreSendAudit = turn.preSendStamp;
        try { turnLogAudit(turn.auditReport); } catch { /* Console diagnostics do not affect a committed turn. */ }
      }
      const bridgeResult = await syncInjectionBridge();
      if (!isActive() || revision !== chatRevision) return STATE.lastSnapshot;
      const previousBridge = STATE.bridgeResult;
      STATE.bridgeResult = bridgeResult;
      if (previousBridge?.ok !== bridgeResult.ok || previousBridge?.reason !== bridgeResult.reason) {
        await refreshCatalog(true);
        if (!isActive() || revision !== chatRevision) return STATE.lastSnapshot;
      }
      runtimeLandmarkCache=listLandmarks();
      const lmSignature=effGeoCanonical(runtimeLandmarkCache);
      const topics=['snapshot','catalog','pool','codex','memo','tokenBudget','pendingNear'];
      if (turn.auditReport) topics.push('debug');
      if(pendingGeo){topics.push('geo');pendingGeo=false;}
      if(lastLandmarkSignature!==lmSignature){topics.push('landmarks');lastLandmarkSignature=lmSignature;}
      publishApi(topics);
      if (glow !== undefined) {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.setPurpleGlow(glow);
        else STATE.pendingPurpleGlow = glow;
      }
      // `publishApi(topics)` above is the single UI invalidation path. Calling
      // notifyUpdated here would synchronously refresh and render the same floor twice.
      if (STATE.textFloatCtrl) STATE.textFloatCtrl.scheduleScan(120);
      if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      return turn.snap;
    } finally {
      STATE.busy = false;
    }
  }

  function createTurnOperations() {
    return {
      computeFallback: (msgId) => computeForMessage(msgId,{persistSeed:false,historical:true}),
      getEternalOverride,
      setEternalOverride: async (mode) => {
        setEternalOverride(mode);
        await syncLatest(false);
      },
      getMageBias,
      setMageBias: async (bias) => {
        setMageBias(bias);
        await syncLatest(false);
      },
      getCatalog: () => STATE.catalog,
      getCodex: () => loadCodex(h, effectiveMaxFloor() === undefined ? undefined : { maxFloor: effectiveMaxFloor() }),
      getCreatureState: () => STATE.creature,
      getCreatureEnabled: () => STATE.creature.enabled,
      triggerNearInspection, revokeNearInspection, getPendingNearInspections, isNearInspectionPending,
      setCreatureFragmentMode: mode => changeCreatureJournal(state => {
        if (!['story', 'peek'].includes(mode) || mode === state.fragmentMode) return [];
        return [...(mode === 'peek' ? [{ op: 'manualReset' }] : []), { op: 'mode', value: mode }];
      }),
      toggleCreatureFragment: (id, key) => changeCreatureJournal(state => {
        const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
        if (state.fragmentMode !== 'story' || !entry || (key !== '__title__' && !entry.fragments.some(f => f.key === key))) return [];
        const lights = state.fragmentLights[id];
        if (key === '__title__') {
          if (state.encountered?.has(id)) return [];
          const manualKeys = Object.keys(lights?.manual || {});
          if (manualKeys.length) return manualKeys.map(k => ({ op: 'off', id, key: k }));
          return [{ op: 'on', id, key: '__title__' }];
        }
        if (Object.hasOwn(lights?.encounter || {}, key)) return [];
        return [{ op: Object.hasOwn(lights?.manual || {}, key) ? 'off' : 'on', id, key }];
      }),
      batchFeedCreatures: ids => changeCreatureJournal(state => {
        const targetIds = Array.isArray(ids) ? ids : [];
        const additions = [];
        if (state.fragmentMode !== 'story') {
          additions.push({ op: 'mode', value: 'story' });
        }
        for (const id of targetIds) {
          const entry = STATE.creature.entries.find(e => e.codexId === id && !e.disabled);
          if (!entry) continue;
          const lights = state.fragmentLights[id];
          const encounter = lights?.encounter || {};
          const manual = lights?.manual || {};
          const fragments = entry.fragments || [];
          if (!fragments.length) {
            if (!state.unlocked?.[id]) additions.push({ op: 'on', id, key: '__title__' });
            continue;
          }
          for (const frag of fragments) {
            if (!Object.hasOwn(encounter, frag.key) && !Object.hasOwn(manual, frag.key)) {
              additions.push({ op: 'on', id, key: frag.key });
            }
          }
        }
        return additions;
      }),
      resetCreatureFragments: id => changeCreatureJournal(state => {
        if (id) {
          const entryLights = state.fragmentLights?.[id];
          const hasLights = Boolean(Object.keys(entryLights?.manual || {}).length || Object.keys(entryLights?.encounter || {}).length);
          const hasManualCard = Boolean(state.unlocked?.[id] && !state.encountered?.has(id));
          return (hasLights || hasManualCard) ? [{ op: 'reset', id }] : [];
        }
        const hasAny = Object.entries(state.fragmentLights || {}).some(([card, l]) =>
          Object.keys(l?.manual || {}).length || Object.keys(l?.encounter || {}).length || (state.unlocked?.[card] && !state.encountered?.has(card))
        );
        return hasAny ? [{ op: 'reset', id }] : [];
      }),
      setCreaturePlayerTier: value => changeCreatureJournal(() => value == null || (Number.isInteger(Number(value)) && value >= 1 && value <= 6)
        ? [{ op: 'tier', value: value == null ? null : Number(value) }] : []),
      setCreatureEnabled: async (enabled) => {
        pools.patchPolicy('creature', { enabled: enabled === true });
        if (enabled !== true) {
          clearCreatureProjection();
          await scheduleNearDomainCleanup('creature');
        }
        STATE.textFloatCtrl?.refresh();
        await syncLatest(false, { skipCodex: true });
        return STATE.creature.enabled;
      },
      setCreaturePoolMode: async (id, mode) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id) || !CREATURE_POOL_MODES.has(mode)) return;
        pools.patchPolicy('creature', { modes: { ...STATE.creature.poolModes, [id]: mode } });
        await syncLatest(false, { skipCodex: true });
      },
      toggleCreatureMuted: async (id) => {
        if (!STATE.creature.entries.some(entry => entry.codexId === id)) return;
        const muted = new Set(STATE.creature.mutedIds);
        if (!muted.delete(id)) muted.add(id);
        pools.patchPolicy('creature', { mutedIds: [...muted] });
        await syncLatest(false, { skipCodex: true });
      },
      getChasePins: () => loadChasePins(h),
      toggleChasePin: async (name, regionId) => {
        const curMsgId = getLatestMessageId();
        const res = toggleChasePin(h, name, regionId || '__all__', curMsgId);
        if (res && res.pinned && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
        }
        await syncLatest(false);
        return res;
      },
      getBlacklist: () => loadBlacklist(h),
      toggleBlacklist: async (name) => {
        const res = toggleBlacklist(h, name);
        if (res && res.blacklisted && name) {
          saveMutedPool(h, loadMutedPool(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearBlacklist: async () => {
        const res = clearBlacklist(h);
        await syncLatest(false);
        return res;
      },
      getMutedPool: () => loadMutedPool(h),
      toggleMutedPool: async (name) => {
        const res = toggleMutedPool(h, name);
        if (res && res.muted && name) {
          saveBlacklist(h, loadBlacklist(h).filter(x => x !== name));
          if (loadChasePins(h).items.some(it => it && it.name === name)) {
            toggleChasePin(h, name, '__all__', getLatestMessageId());
          }
        }
        await syncLatest(false);
        return res;
      },
      clearMutedPool: async () => {
        const res = clearMutedPool(h);
        await syncLatest(false);
        return res;
      },
      getPoolPolicy: () => loadPoolPolicy(h),
      setPoolPolicy: async (patch) => {
        const res = savePoolPolicy(h, patch);
        await syncLatest(false);
        return res;
      },
      getRealismMode: () => prefsStore.get('realismMode'),
      setRealismMode: async (mode) => {
        prefsStore.patch({ realismMode: mode });
        await syncLatest(false);
      },
      getWeatherBracket: () => prefsStore.get('weatherBracket'),
      setWeatherBracket: async (spec) => {
        prefsStore.patch({ weatherBracket: spec });
        const next = prefsStore.get('weatherBracket');
        await syncLatest(false);
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        return next;
      },
      getContinentBrief: () => prefsStore.get('continentBrief'),
      setContinentBrief: async (on) => {
        prefsStore.patch({ continentBrief: on });
        const next = prefsStore.get('continentBrief');
        await syncLatest(false);
        return next;
      },
      getSubRegionBrief: () => prefsStore.get('subRegionBrief'),
      getOccultSystemEnabled: () => prefsStore.get('occultSystemEnabled'),
      setOccultSystemEnabled: async (on, { chatOverride = false } = {}) => {
        const next = on === true;
        if (chatOverride) saveOccultSystemEnabled(h, next, { chatOverride: true });
        else prefsStore.patch({ occultSystemEnabled: next });
        const hostResult = await syncOccultWorldbooks(h, next);
        await syncLatest(false);
        return domainFrozenDto({ enabled: next, host: hostResult });
      },
      getPureChassisMode: () => prefsStore.get('pureChassisMode'),
      getPhenology: () => {
        if (!domains.getDescriptor('phenology')) return null;
        if (STATE.phenology) return STATE.phenology;
        let history = [];
        try { history = readWeatherHistory(h.getVariables?.({ type: 'chat' })); } catch (e) { /* Host not ready. */ }
        return evaluatePhenology(STATE.lastSnapshot || history.at(-1)?.snapshot || {}, history, phenologyExtensions, domains.getCatalog('phenology'),
           { projectionText: environmentExtensions.getEnvironmentText?.()?.phenology });
      },
      setPureChassisMode: async (on) => {
        prefsStore.patch({ pureChassisMode: on });
        const next = prefsStore.get('pureChassisMode');
        await syncLatest(false);
        return next;
      },
      setSubRegionBrief: async (on) => {
        prefsStore.patch({ subRegionBrief: on });
        const next = prefsStore.get('subRegionBrief');
        await syncLatest(false);
        return next;
      },
      getRegionSubRegions: (rid, snapRef) => {
        const s = snapRef || STATE.lastSnapshot;
        if (!s) return [];
        const savedRows = s.regions?.[rid]?.subRegions;
        if (Array.isArray(savedRows)) return savedRows;
        const pins = loadChasePins(h);
        const chasedSet = new Set(s.chasedNames || []);
        (pins.items || []).forEach(p => {
          if (p && p.name && (p.regionId === '__all__' || p.regionId === rid)) chasedSet.add(p.name);
        });
        return computeRegionSubRegions(rid, {
          extension: environmentExtensions,
          seed: s.seed || getOrCreateSeed({persist:false}),
          time: s.time,
          eternalNight: s.eternalNight,
          disasters: s.disasters,
          loreCatalog: STATE.catalog,
          chasedSet,
          blacklistSet: new Set(loadBlacklist(h)),
          mutedSet: new Set(loadMutedPool(h)),
          locInfo: s.location,
          regBias: s.location && s.location.regionId === rid ? s.effectiveMageBias : null,
          globalNames: (s.globalPhenomena || []).map(g => g.name)
        });
      },
      getTokenStats: (realismMode, bracketPair, continentBrief, subRegionBrief) =>
        previewTurnTokenStats({ realismMode, bracketPair, continentBrief, subRegionBrief }),
      onModulePrefsChanged: partial => {
        prefsStore.patch(partial || {});
        if (STATE.textFloatCtrl) STATE.textFloatCtrl.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onMemoSizeChanged: () => {
        prefsStore.refresh();
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.refresh();
      },
      onTextFloatFontSizeChanged: (fs) => {
        prefsStore.patch({ textFloatFontSize: fs });
        if (STATE.textFloatCtrl && typeof STATE.textFloatCtrl.setFontSize === 'function') {
          STATE.textFloatCtrl.setFontSize(fs);
        } else if (STATE.textFloatCtrl) {
          STATE.textFloatCtrl.refresh();
        }
      },
      onOpenMemoBook: (termName) => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.openBook(termName);
      },
      onCloseMemoBook: () => {
        if (STATE.memoBookCtrl) STATE.memoBookCtrl.closeBook();
      },
      scriptVersion: SCRIPT_VERSION,
      getVersionState: () => astariaApi.cdn.getVersionState(),
      checkVersionUpdates: force => astariaApi.cdn.checkUpdates(force),
      defaultCdnRepo: DEFAULT_CDN_REPO,
      getCdnConfig: () => loadCdnConfig(h),
      applyCdnUpdate: async (patch) => {
        return fetchAndRunCdnBundle(h, patch, { saveConfig: true, isDestroyed: () => !isActive(), closePanels: () => STATE.uiCtrl?.closePanelsForMemo?.() });
      },
      disableCdnUpdate: () => saveCdnConfig(h, { enabled: false }),
      refreshCatalog: () => syncLatest(true),
      onWarn: error => console.warn('[AstariaWeather]', error?.message)
    };
  }

  if (!deferRuntimeAttachment) attachRuntime();
  return { astariaApi, publishApi, computeForMessage, journalFloor, syncLatest, invalidateCreatureFloor, changeCreatureJournal, attachRuntime,
    operations,
    changeChat() {
      pendingNearDomainCleanup.clear();
      h.clearChatCache?.();
      clearChatCache?.();
      chatRevision++;runtimeReadCache=null;disclosureIndexCache=null;firstInvalidFloor=null;clearShareOnSync=false;
      scanWarnings = []; lastTurnDebugReport = null; lastPreSendAudit = null;
      geoSources=[];geoBooks.clear();lastGeoRows=[];geoWarnings=[];lastLandmarkSignature='[]';runtimeLandmarkCache=undefined;
      const before=getGeoRevision();applyEffectiveGeoPatches([],localGeo);pendingGeo=before!==getGeoRevision();
      environmentExtensions.setWorldbookEnvironmentText?.();
      STATE.lastScanAt=0;STATE.lastSnapshot=null;STATE.lastSnapshotFloor=null;STATE.phenology=null;STATE.creatureFloorStamp=null;
      catalogScanCache = {};
      ingestGeoRows([]);
      const topics=pendingGeo?['geo','landmarks','snapshot','catalog','debug','pendingNear']:['landmarks','snapshot','catalog','debug','pendingNear'];
      pendingGeo=false;publishApi(topics);
    },
    releaseGeo(){chatRevision++;disclosureIndexCache=null;geoBooks.clear();geoSources=[];lastGeoRows=[];setGeoLandmarkProvider(null);applyEffectiveGeoPatches([]);if(extensionReadyUnsubscribe){extensionReadyUnsubscribe();extensionReadyUnsubscribe=null;}},
    flushExtensions,
    clearShareNextSync() { clearShareOnSync = true; } };
}

module.exports = { createTurnCoordinator, createAstariaApi, createTurnRuntime };
