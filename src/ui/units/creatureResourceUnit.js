const { esc, formatEncounterPercent } = require('../host/domUtils');
const { codexRunStoryCueWithConfirm, codexRunManualRecordWithConfirm } = require('./codexActionConfirmUnit');
const {
  renderCodexIllustrationHtml,
  readPureChassisGuard,
  isCodexCueActive,
  toggleCodexCue,
  askCodexInStory,
  recordCodexManualEntry,
  resetCodexManualEntry,
  openCodexConfirmDialog,
  renderEntryMaskDualActionsHtml
} = require('../host/overlayManager');
const {
  sortCodexDirectoryEntries,
  resolveCodexDomainSortMode,
  setCodexDomainSortMode,
  codexSearchEntryAliases,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate
} = require('./directorySortUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents
} = require('./filterToolbarUnit');
const { renderCodexTriggerGuideHtml } = require('./codexTriggerGuideUnit');
const {
  formatCodexEntryIdentity,
  resolveCodexEntryPresentation,
  awLoreCachedDomainCodex,
  awLoreCachedEvaluatedState,
  awLoreCachedPoolPolicy,
  formatCodexMonthsDisplay,
  formatCodexBiomesDisplay,
  formatResourceFragmentSections,
  extractResourceUsageChildren,
  renderCodexDetailCard,
  bindCodexDetailActions
} = require('./loreArticleUnit');
const {
  ensureCanonicalPageState,
  clearPagePeek,
  peekPageEntryFull,
  togglePageEntryTitlePeek,
  togglePageEntryFragmentPeek,
  setPageEntryImagePeek,
  resolveEntryPeekView,
  bindDeclarativePageRender
} = require('../registry/codexPageRegistry');
const { renderUiIcon } = require('../../icons');

const creatureResourcePublicFields = ['出现大区', '出现子区', '出现城市/区域', '出现地貌', '时令'];
const creatureResourceAllFragmentKeys = ['story', 'definition', 'appearance', 'occult', 'harvest', 'links', 'use_0', 'use_1', 'use_2', 'use_3', 'use_4', 'use_5', 'use_6', 'use_7'];

function creatureResourceKindSpec(kind) {
  const plant = kind === 'plant';
  return {
    kind: plant ? 'plant' : 'material',
    domain: plant ? 'creature' : 'material',
    domainHint: plant ? 'plant' : 'material',
    cueSubkind: plant ? 'plant' : undefined,
    peekEntryKey: plant ? 'plantPeekEntryId' : 'materialPeekEntryId',
    peekImageKey: plant ? 'plantPeekImageId' : 'materialPeekImageId',
    peekFieldsKey: plant ? 'plantPeekFields' : 'materialPeekFields',
    manualUnlockedKey: plant ? 'plantManualUnlocked' : 'materialManualUnlocked',
    manualLightsKey: plant ? 'plantManualLights' : 'materialManualLights',
    pickAttrName: plant ? 'data-aw-creature-pick' : 'data-aw-material-pick',
    extraPickAttr: plant ? 'data-aw-plant-pick' : '',
    titleDataAttr: plant ? 'data-aw-creature-title' : 'data-aw-material-title',
    titleMaskAttrs: plant
      ? 'data-aw-codex-title-mask="1" data-aw-creature-title-mask="1"'
      : 'data-aw-codex-title-mask="1" data-aw-material-title-mask="1" data-aw-creature-title-mask="1"',
    peekExtraAttr: plant ? 'data-aw-plant-peek="1"' : 'data-aw-material-peek="1"',
    askExtraAttr: plant ? 'data-aw-plant-ask="1"' : 'data-aw-material-ask="1"',
    cueAttrs: plant
      ? 'data-aw-creature-cue="1" data-aw-plant-cue="1" data-aw-codex-share-story="1"'
      : 'data-aw-material-cue="1" data-aw-codex-share-story="1"',
    policyModeAttr: plant ? 'data-aw-creature-pool' : 'data-aw-material-policy-mode',
    policyMuteAttr: plant ? 'data-aw-creature-pool' : 'data-aw-material-policy-mute',
    resetAttrs: plant
      ? 'data-aw-codex-reset="entry" data-aw-creature-fragment-reset="entry"'
      : 'data-aw-codex-reset="entry" data-aw-material-fragment-reset="entry" data-aw-codex-fragment-reset="entry"',
    manualAttrs: plant ? 'data-aw-creature-manual-record="1"' : 'data-aw-material-manual-record="1"',
    imageWrapAttrs: plant ? 'data-aw-creature-image="1"' : 'data-aw-material-img-wrap="1"',
    iconKey: plant ? 'plant_sprout' : 'material_crystal',
    label: plant ? '植物' : '材料',
    fragmentSelector: plant ? '[data-aw-codex-fragment], [data-aw-creature-fragment]' : '[data-aw-codex-fragment]',
    titleMaskSelector: plant ? '[data-aw-codex-title-mask="1"], [data-aw-creature-title-mask="1"]' : '[data-aw-codex-title-mask="1"], [data-aw-material-title-mask="1"]',
    resetSelector: plant ? '[data-aw-codex-reset="entry"], [data-aw-creature-fragment-reset="entry"]' : '[data-aw-codex-reset="entry"], [data-aw-material-fragment-reset="entry"]',
    manualSelector: plant ? '[data-aw-codex-manual-record="1"], [data-aw-creature-manual-record="1"]' : '[data-aw-codex-manual-record="1"], [data-aw-material-manual-record="1"]',
    peekBannerIncludesImage: true
  };
}

function creatureResourceEnsureBags(UI, pageState, kind) {
  const spec = creatureResourceKindSpec(kind);
  if (UI) {
    if (!UI[spec.manualUnlockedKey] || typeof UI[spec.manualUnlockedKey] !== 'object') UI[spec.manualUnlockedKey] = {};
    if (!UI[spec.manualLightsKey] || typeof UI[spec.manualLightsKey] !== 'object') UI[spec.manualLightsKey] = {};
  }
  return ensureCanonicalPageState(pageState, UI, spec.kind);
}

function creatureResourceClearPeek(UI, pageState) {
  if (pageState) clearPagePeek(pageState);
}

function creatureResourceEntryId(entry) {
  return String(entry && (entry.id || entry.codexId || entry.w3Id || entry.name) || '');
}

function creatureResourceEntryKeys(entry) {
  return [...new Set([creatureResourceEntryId(entry), entry && entry.name, entry && entry.codexId].filter(Boolean).map(String))];
}

// Plant entries are gated per section by the backend `sectionFloors` journal, so the
// codex page must resolve candidate id/name aliases before deciding what is lit.
function creatureResourcePlantGateKeys(entry, entryId) {
  return [...new Set([
    entryId,
    ...creatureResourceEntryKeys(entry),
    entry && entry.entryId,
    entry && entry.id,
    entry && entry.codexId,
    entry && entry.w3Id,
    entry && entry.name ? `plant:${entry.name}` : ''
  ].filter(Boolean).map(String))];
}

function creatureResourceBagHasKey(bag, keys) {
  if (!bag || typeof bag !== 'object') return false;
  return (Array.isArray(keys) ? keys : []).some(key => Object.prototype.hasOwnProperty.call(bag, key));
}

function creatureResourceBagPickValue(bag, keys) {
  if (!bag || typeof bag !== 'object') return undefined;
  for (const key of (Array.isArray(keys) ? keys : [])) {
    if (Object.prototype.hasOwnProperty.call(bag, key)) return bag[key];
  }
  return undefined;
}

function creatureResourcePlantSectionKeys(entry) {
  const e = entry && typeof entry === 'object' ? entry : {};
  const fields = (e.fields && typeof e.fields === 'object') ? e.fields : {};
  const keys = [];
  if (String(e.travelerNote || fields['背后的故事'] || fields['旅人手记'] || '').trim()) keys.push('story');
  if (String(fields['核心定义'] || e.summary || '').trim()) keys.push('definition');
  if (String(fields['外观特征'] || fields['外形'] || e.appearance || '').trim()) keys.push('appearance');
  if (String(e.occultProperty || fields['性质与神秘学定性'] || '').trim()) keys.push('occult');
  if (String(fields['获取与生长环境'] || fields['获取与保存方式'] || '').trim()) keys.push('harvest');
  const crossVals = [
    fields['来源生物'] || e.sourceCreature || '',
    fields['来源植物'] || '',
    fields['伴生材料'] || '',
    fields['影响'] || e.impactText || ''
  ].map(v => String(v || '').trim()).filter(v => v && v !== '无');
  if (crossVals.length) keys.push('links');
  let usageCount = 0;
  try { usageCount = extractResourceUsageChildren(e).length; } catch (error) { usageCount = 0; }
  for (let i = 0; i < Math.min(usageCount, 8); i++) keys.push(`use_${i}`);
  return keys;
}

function creatureResourcePlantSectionUnlocked(key, sectionFloors, manualLights) {
  const k = String(key || '');
  const bags = [sectionFloors, manualLights].filter(bag => bag && typeof bag === 'object');
  const has = name => bags.some(bag => Object.prototype.hasOwnProperty.call(bag, name) && bag[name] !== false && bag[name] != null);
  if (has(k)) return true;
  if (k === 'harvest') return has('growth') || has('获取与生长环境') || has('获取与保存方式');
  if (k.startsWith('use_')) return has('usage') || has('特性与用途');
  if (k === 'definition') return has('核心定义');
  if (k === 'appearance') return has('外观特征') || has('外形');
  if (k === 'story') return has('背后的故事') || has('旅人手记');
  if (k === 'occult') return has('性质与神秘学定性');
  if (k === 'links') return has('生态关联与来源');
  return false;
}

function creatureResourceRecordState(entry, cfg) {
  const c = cfg || {};
  const keys = creatureResourceEntryKeys(entry);
  const hit = (bag, key) => Boolean(bag && (typeof bag.has === 'function' ? bag.has(key) : bag[key]));
  const hasLights = key => Object.keys((c.lights && c.lights[key]) || {}).length > 0;
  const isBackendManual = key => Boolean(c.codexManualUnlocked && c.codexManualUnlocked[key]);
  const isRevoked = key => Boolean(c.revokedManual && c.revokedManual[key]);
  const manual = keys.some(key =>
    (!isRevoked(key) && isBackendManual(key))
    || hit(c.manualUnlocked, key)
    || Object.keys((c.manualLights && c.manualLights[key]) || {}).length > 0
  );
  const natural = keys.some(key => {
    if (hasLights(key)) return true;
    const inSeenOrUnl = hit(c.seen, key) || hit(c.unlocked, key);
    if (!inSeenOrUnl) return false;
    if (isBackendManual(key)) {
      const unlObj = c.unlocked && typeof c.unlocked === 'object' && !Array.isArray(c.unlocked) ? c.unlocked[key] : null;
      return Boolean(unlObj && unlObj.sources && unlObj.sources.story);
    }
    return !isRevoked(key);
  });
  return { natural, manual, known: natural || manual };
}

function creatureResourcePeekState(UI, pageState, kind, entryId) {
  const st = creatureResourceEnsureBags(UI, pageState, kind);
  return resolveEntryPeekView(st, entryId, false, false);
}

function creatureResourceReadOccultEnabledFlag(api, opts) {
  try {
    if (typeof api?.store?.getOccultSystemEnabled === 'function' && api.store.getOccultSystemEnabled() === true) return true;
    if (typeof opts?.getOccultSystemEnabled === 'function' && opts.getOccultSystemEnabled() === true) return true;
    return api?.store?.getPrefs?.()?.occultSystemEnabled === true;
  } catch (e) { /* missing or invalid occult state defaults to disabled */ }
  return false;
}

function creatureResourceFormatPublicSeason(raw, entry, pres) {
  const allowedMonths = (pres && pres.allowedMonths) || (entry && entry.allowedMonths) || [];
  const excludedMonths = (pres && pres.excludedMonths) || (entry && entry.excludedMonths) || [];
  if ((Array.isArray(allowedMonths) && allowedMonths.length) || (Array.isArray(excludedMonths) && excludedMonths.length)) {
    return formatCodexMonthsDisplay(allowedMonths, excludedMonths, raw);
  }
  return formatCodexMonthsDisplay([], [], raw);
}

function creatureResourceRenderGradePill(idInfo, revealed) {
  const full = String(idInfo && idInfo.fullGrade || '');
  const short = String(idInfo && idInfo.shortGrade || '');
  const useFull = Boolean(revealed && full && full.length <= 18);
  const label = useFull ? full : short;
  if (!label) return '';
  const title = revealed && full.length > 18 ? ` title="${esc(full)}"` : '';
  return `<span class="aw-tag-pill"${title}>${esc(label)}</span>`;
}

function creatureResourcePublicSearchText(entry, domainHint) {
  const idInfo = formatCodexEntryIdentity(entry, domainHint, false);
  const fields = (entry && entry.fields) || {};
  return [
    idInfo.macroCategory,
    idInfo.shortGrade,
    ...creatureResourcePublicFields.map(key => fields[key] || '')
  ].filter(Boolean).join(' ');
}

function creatureResourceSafeOpaqueId(entry) {
  const rawId = String((entry && entry.id) || '').trim();
  if (!rawId || !/^[A-Za-z0-9_:-]+$/.test(rawId)) return '';
  const lowId = rawId.toLowerCase();
  const forbidden = [entry && entry.name, ...codexSearchEntryAliases(entry)]
    .map(v => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  if (forbidden.some(f => lowId === f || lowId.endsWith(':' + f) || lowId.includes(f))) return '';
  return rawId;
}

function creatureResourceBuildSearchTiers(entry, cfg) {
  const c = cfg || {};
  const spec = creatureResourceKindSpec(c.kind || 'material');
  const isPlant = spec.kind === 'plant';
  const UI = c.UI || {};
  const api = c.api;
  const entryId = c.entryId || creatureResourceEntryId(entry);
  const peek = c.peek || creatureResourcePeekState(UI, c.pageState, spec.kind, entryId);
  const known = Boolean(c.known);
  const browseAll = Boolean(c.browseAll);
  const matCodex = awLoreCachedDomainCodex(api, 'material', null) || {};
  const rawPlantCodex = isPlant ? (awLoreCachedDomainCodex(api, 'plant', null) || {}) : {};
  const domCodex = isPlant && Object.keys(rawPlantCodex).length ? rawPlantCodex : matCodex;
  const gateKeys = creatureResourcePlantGateKeys(entry, entryId);
  const maskBag = creatureResourceBagHasKey(domCodex.imageUnmasked, gateKeys)
    ? domCodex.imageUnmasked
    : (creatureResourceBagHasKey(matCodex.imageUnmasked, gateKeys) ? matCodex.imageUnmasked : null);
  const explicitMask = maskBag ? Boolean(creatureResourceBagPickValue(maskBag, gateKeys)) : undefined;
  const sectionFloorsProvided = Boolean(
    (domCodex.sectionFloors && typeof domCodex.sectionFloors === 'object')
    || (isPlant && matCodex.sectionFloors && typeof matCodex.sectionFloors === 'object')
  );
  const hasEntrySectionKey = Boolean(
    creatureResourceBagHasKey(domCodex.sectionFloors, gateKeys)
    || (isPlant && creatureResourceBagHasKey(matCodex.sectionFloors, gateKeys))
  );
  const sectionFloors = creatureResourceBagPickValue(domCodex.sectionFloors, gateKeys)
    || (isPlant ? creatureResourceBagPickValue(matCodex.sectionFloors, gateKeys) : null)
    || {};
  const manualLights = UI[spec.manualLightsKey] || {};
  const manualEntryLights = manualLights[entryId] || {};
  const wholeManual = Boolean(c.manual && !Object.keys(manualEntryLights).length);

  const isSecOpen = secKey => {
    if (browseAll || (peek.target && (peek.full || peek.fields.has(secKey)))) return true;
    if (!known) return false;
    if (wholeManual) return true;
    if (isPlant && sectionFloorsProvided) {
      return creatureResourcePlantSectionUnlocked(secKey, sectionFloors, manualEntryLights);
    }
    if (!isPlant && hasEntrySectionKey) {
      return creatureResourcePlantSectionUnlocked(secKey, sectionFloors, manualEntryLights);
    }
    return Boolean(c.natural || c.manual);
  };

  const secKeys = creatureResourcePlantSectionKeys(entry);
  const anySecOpen = secKeys.some(isSecOpen);
  const gateProvided = isPlant
    ? (explicitMask !== undefined || sectionFloorsProvided)
    : (explicitMask !== undefined || hasEntrySectionKey);
  const visualOpen = Boolean(known && (gateProvided
    ? (Boolean(explicitMask) || isSecOpen('appearance') || wholeManual)
    : explicitMask !== false));
  const cardGateOpen = Boolean(known && (!gateProvided || visualOpen || anySecOpen));
  const nameRevealed = Boolean(browseAll || cardGateOpen || (peek.target && (peek.full || peek.title)));
  const geoRevealed = Boolean(browseAll || cardGateOpen || (peek.target && (peek.full || peek.fields.has('harvest'))));
  const idInfo = formatCodexEntryIdentity(entry, spec.domainHint, nameRevealed);
  const pres = c.presentation || resolveCodexEntryPresentation(api, spec.domain, entry, spec.cueSubkind);
  const fields = (entry && entry.fields && typeof entry.fields === 'object') ? entry.fields : {};

  const titles = [idInfo.macroCategory, idInfo.shortGrade, idInfo.displayTitle];
  if (nameRevealed) titles.push(idInfo.fullClassification, idInfo.fullGrade);
  if (!isPlant) {
    const opaqueId = creatureResourceSafeOpaqueId(entry);
    if (opaqueId) titles.push(opaqueId);
  }

  let geo = [];
  if (geoRevealed) {
    const harvestText = isSecOpen('harvest')
      ? String(fields['获取与生长环境'] || fields['获取与保存方式'] || '').trim()
      : '';
    geo = codexSearchBuildGeoTokens(entry, pres, api, {
      extraGeoTexts: harvestText ? [harvestText] : []
    });
  }

  const extra = [];
  if (isSecOpen('story')) extra.push(entry.travelerNote || '', fields['背后的故事'] || '', fields['旅人手记'] || '');
  if (isSecOpen('definition')) extra.push(fields['核心定义'] || '', entry.summary || '');
  if (isSecOpen('appearance')) extra.push(fields['外观特征'] || '', fields['外形'] || '', entry.appearance || '');
  if (c.occultEnabled && isSecOpen('occult')) {
    extra.push((pres && pres.occultProperty) || entry.occultProperty || fields['性质与神秘学定性'] || '');
  }
  if (isSecOpen('links')) {
    extra.push(
      fields['来源生物'] || entry.sourceCreature || '',
      fields['来源植物'] || '',
      fields['伴生材料'] || '',
      fields['影响'] || entry.impactText || ''
    );
  }
  let usageKids = [];
  try { usageKids = extractResourceUsageChildren(entry); } catch (e) { usageKids = []; }
  for (let i = 0; i < Math.min(usageKids.length, 8); i++) {
    if (isSecOpen(`use_${i}`)) extra.push(usageKids[i].name || '', usageKids[i].text || '');
  }
  if (geoRevealed) {
    extra.push(creatureResourceFormatPublicSeason(fields['时令'] || '', entry, pres));
  }

  return {
    nameRevealed,
    geoRevealed,
    primaryNames: nameRevealed ? [entry.name] : [],
    aliases: nameRevealed ? codexSearchEntryAliases(entry) : [],
    titles,
    geo,
    extra
  };
}

function creatureResourceSanitizeBadgeLabel(rawText, fallbackCn = '按需唤醒 · 天象伴生') {
  const s = String(rawText || '').trim();
  if (!s) return fallbackCn;
  const MAP = {
    codex_only: '仅图鉴 · 不随机刷新',
    plant_pool: '植物随机池',
    impact_only: '按需唤醒 · 天象伴生',
    companion: '天象伴生',
    wild: '野外随机池',
    all: fallbackCn,
    any: fallbackCn,
    none: fallbackCn
  };
  if (MAP[s.toLowerCase()]) return MAP[s.toLowerCase()];
  if (/^[A-Za-z0-9_:-]+$/.test(s)) return fallbackCn;
  return s;
}

function creatureResourceSanitizeGeoFieldText(rawText) {
  const s = String(rawText || '').trim();
  if (!s || /^(?:none|null|undefined|无)$/i.test(s)) return '';
  if (/^(?:all|any|every|\*)$/i.test(s)) return '全大陆';
  const tokens = s.split(/[、,，;；/／]+/).map(t => {
    const clean = t.trim();
    if (!clean || /^(?:none|null|undefined)$/i.test(clean)) return '';
    if (/^(?:all|any|every|\*)$/i.test(clean)) return '全大陆';
    return /^[A-Za-z0-9_:-]+$/.test(clean) ? '' : clean;
  }).filter(Boolean);
  return [...new Set(tokens)].join('、');
}

function creatureResourceBuildPublicSummaryHtml(entry, resourceRow, isPlant, revealed, idInfo, pres, api) {
  const fields = (entry && entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const info = idInfo || formatCodexEntryIdentity(entry, isPlant ? 'plant' : 'material', revealed);
  const metaRows = [];
  const geoTokens = [];
  let compactBiomeText = '';
  let compactSeasonText = '';
  const authoredGeo = pres && pres.authoredGeo;
  const geoFieldMap = { '出现大区': 'regions', '出现子区': 'subRegions', '出现城市/区域': 'places' };
  for (const key of creatureResourcePublicFields) {
    if (key === '时令' && !isPlant && !fields[key] && !(pres && pres.allowedMonths && pres.allowedMonths.length) && !(pres && pres.excludedMonths && pres.excludedMonths.length)) continue;
    let val = String(fields[key] || '').trim();
    if (geoFieldMap[key] && authoredGeo) {
      val = creatureResourceAuthoredGeoValue(pres, geoFieldMap[key]);
      if (key === '出现大区' && !val) val = creatureResourceAuthoredGeoValue(pres, 'macroScopes');
      if (!val) continue;
    }
    if (key === '时令') {
      const displayVal = creatureResourceFormatPublicSeason(val, entry, pres);
      if (displayVal) {
        compactSeasonText = displayVal;
        metaRows.push(`<div><span class="aw-lore-chip">${esc(key)}</span><span>${esc(displayVal)}</span></div>`);
      }
      continue;
    }
    if (key === '出现地貌') {
      const biomeDisp = formatCodexBiomesDisplay((pres && pres.biomeIds) || (entry && entry.biomeIds), api, val);
      if (biomeDisp && biomeDisp !== '无') {
        compactBiomeText = biomeDisp;
        metaRows.push(`<div><span class="aw-lore-chip">${esc(key)}</span><span>${esc(biomeDisp)}</span></div>`);
      }
      continue;
    }
    const cleanVal = creatureResourceSanitizeGeoFieldText(val);
    if (!cleanVal || cleanVal === '无') continue;
    cleanVal.split('、').forEach(tok => {
      if (tok && !geoTokens.includes(tok)) geoTokens.push(tok);
    });
    metaRows.push(`<div><span class="aw-lore-chip">${esc(key)}</span><span>${esc(cleanVal)}</span></div>`);
  }
  const displayTarget = revealed
    ? (resourceRow && (resourceRow.displayName || resourceRow.name) || entry && entry.name || info.displayTitle)
    : info.displayTitle;
  const isGuaranteedHere = creatureResourceHasPresentationDto(pres) && typeof pres.guaranteedHere === 'boolean' ? pres.guaranteedHere : Boolean(resourceRow && (resourceRow.guaranteedEffective || resourceRow.guaranteed));
  const isEligibleHere = creatureResourceHasPresentationDto(pres) && typeof pres.activeHere === 'boolean' ? pres.activeHere : Boolean(resourceRow && resourceRow.eligibleHere !== false);
  const admBadge = creatureResourceSanitizeBadgeLabel(pres && pres.admission && pres.admission.badgeText, '按需唤醒 · 天象伴生');
  const channel = creatureResourceChannelBadge(isPlant, pres, resourceRow, entry);
  const plantProb = isPlant ? creatureResourceProbability(resourceRow, pres) : null;
  const zeroHint = isPlant && channel.kind === 'plant_pool' && plantProb === 0 ? creatureResourcePlantZeroHint(pres) : null;
  const zeroHintHtml = zeroHint && zeroHint.summaryHint
    ? `<span class="aw-note-muted" data-aw-plant-zero-hint="${zeroHint.kind}">（${esc(zeroHint.summaryHint)}）</span>`
    : '';
  const reasonText = isPlant ? creatureResourceProbabilityReasonText(pres) : '';
  const randomOdds = isPlant && pres && pres.randomPoolEligible === true && pres.probabilityReason !== 'impact_guaranteed'
    ? ` · 野外触发 ${formatEncounterPercent(pres.wildAppearChance)} · 池内占比 ${formatEncounterPercent(pres.poolShare)}`
    : '';
  const poolLine = isPlant
    ? `<div class="aw-creature-pool-summary" data-aw-resource-status="${channel.kind}">${esc(channel.label)}${zeroHintHtml} · ${esc(displayTarget)}${esc(randomOdds)}${reasonText ? ` · ${esc(reasonText)}` : ''}</div>`
    : (isGuaranteedHere
      ? `<div class="aw-creature-pool-summary" data-aw-resource-status="guaranteed">伴生显现中：${esc(displayTarget)}（受当前活跃天象/现象牵引在场显现）</div>`
      : (isEligibleHere
        ? `<div class="aw-creature-pool-summary" data-aw-resource-status="eligible">${esc(admBadge)} · 当前地点与时令适配：${esc(displayTarget)}${resourceRow && resourceRow.multiplier && Number(resourceRow.multiplier) !== 1 ? ` · 环境牵引 ×${esc(String(resourceRow.multiplier))}` : ''}</div>`
        : `<div class="aw-note-muted" style="margin-top:4px" data-aw-resource-status="inactive">${esc(admBadge)} · ${isPlant ? '当前所在地点或时令暂不满足该植物生长条件（对话提及关键词仍可按需唤醒）。' : '当前所在地点暂不满足该材料富集条件（对话提及关键词仍可按需唤醒）。'}</div>`));
  const terrainText = isPlant ? creatureResourceTerrainAffinityText(pres) : '';
  if (terrainText) metaRows.push(`<div><span class="aw-lore-chip">地貌软加权</span><span data-aw-terrain-affinity="1">${esc(terrainText)}</span></div>`);
  const raritySourceText = { authored: '作者设定', weight: '显式权重推导', inferred: '规则推导' };
  const rarityLabel = pres && pres.rarityLabel;
  const rarityRow = isPlant && revealed && rarityLabel
    ? `<div><span class="aw-lore-chip">生态频率</span><span data-aw-rarity-source="${esc(pres.rarityLabelSource || 'inferred')}">${esc(rarityLabel)}${raritySourceText[pres.rarityLabelSource] ? ` · ${raritySourceText[pres.rarityLabelSource]}` : ''}</span></div>`
    : '';
  if (rarityRow) metaRows.push(rarityRow);

  const compactParts = [];
  if (geoTokens.length) compactParts.push(`出没范围：${geoTokens.slice(0, 4).join('、')}`);
  if (compactBiomeText) compactParts.push(`地貌：${compactBiomeText}`);
  if (compactSeasonText) compactParts.push(`时令：${compactSeasonText}`);
  if (isPlant && revealed && rarityLabel && !/^[A-Za-z0-9_:-]+$/.test(String(rarityLabel))) {
    compactParts.push(`频度：${rarityLabel}`);
  }
  const compactLine = compactParts.length
    ? `<div class="aw-resource-compact-summary" data-aw-resource-compact-summary="1">${esc(compactParts.join(' · '))}</div>`
    : '';
  const metaBlock = metaRows.length
    ? `<details class="aw-lore-details aw-resource-geo-details" data-aw-resource-geo-details="1"><summary class="aw-resource-geo-summary"><span class="aw-resource-geo-summary-title">展开产地与演算详情</span></summary><div class="aw-lore-meta">${metaRows.join('')}</div></details>`
    : '';
  return `${poolLine}${compactLine}${metaBlock}`;
}

function creatureResourceRenderCrossLinkChips(rawVal, attrName = 'data-aw-material-link') {
  const lines = String(rawVal || '').split(/\r?\n/);
  return lines.map(line => {
    const parts = line.split(/[、,，;；]/).map(p => p.trim()).filter(Boolean);
    return parts.map(part => {
      const targetName = part.replace(/[↑↓]{1,3}\s*\(?[\d.]+x?\)?/gi, '').replace(/\[必现\]/g, '').trim();
      return targetName
        ? `<button type="button" class="aw-chip" ${attrName}="${esc(targetName)}">${esc(part)}</button>`
        : esc(part);
    }).join(' ');
  }).join('<br>');
}

function creatureResourceFindMaterial(api, name) {
  const catalog = api && api.domains && api.domains.getCatalog ? api.domains.getCatalog('material') : null;
  return ((catalog && (catalog.all || catalog.enabled)) || []).find(row => row && (row.name === name || row.id === name)) || null;
}

function creatureResourceExtractPlantLifeLevels(entry) {
  if (Array.isArray(entry && entry.lifeLevels) && entry.lifeLevels.length) {
    return entry.lifeLevels.map(Number).filter(Number.isFinite);
  }
  const gradeStr = String(entry && (entry.grade || entry.fields && entry.fields['品质与层级']) || '');
  const map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6 };
  const matches = [];
  for (const m of gradeStr.matchAll(/第([一二三四五六1-6])层级/g)) {
    if (map[m[1]]) matches.push(map[m[1]]);
  }
  return matches;
}

function creatureResourceCollectPlants(c, state) {
  const api = c && c.opts && c.opts.api;
  const creatureCat = (api && api.domains && api.domains.getCatalog && api.domains.getCatalog('creature')) || {};
  const materialCat = (api && api.domains && api.domains.getCatalog && api.domains.getCatalog('material')) || {};
  const materialState = awLoreCachedEvaluatedState(api, 'material', null) || {};
  const cached = c && c._awPlantCollectCache;
  if (cached && cached.state === state && cached.creatureCat === creatureCat && cached.materialCat === materialCat && cached.materialState === materialState) {
    return cached.value;
  }
  const rawPlants = [
    ...(Array.isArray(creatureCat.all) ? creatureCat.all : []),
    ...(Array.isArray(creatureCat.plants) ? creatureCat.plants : []),
    ...(Array.isArray(materialCat.plants) ? materialCat.plants : []),
    ...(Array.isArray(state.entries) ? state.entries : []),
    ...(Array.isArray(state.plants) ? state.plants : []),
    ...(Array.isArray(materialState.plants) ? materialState.plants : [])
  ];
  const seenPlantIds = new Set();
  const plants = [];
  for (const row of rawPlants) {
    const entry = row && row.entry ? row.entry : row;
    if (!entry || typeof entry !== 'object' || entry.disabled) continue;
    const isPlant = entry.subkind === 'plant' || entry.subdomain === 'plant' || entry.domain === 'plant' || Boolean(entry.fields && entry.fields['植物分类']);
    if (!isPlant || (entry.role && entry.role !== 'entry')) continue;
    const pid = String(entry.id || entry.codexId || entry.w3Id || entry.name || '').trim();
    if (!pid || seenPlantIds.has(pid)) continue;
    seenPlantIds.add(pid);
    plants.push(entry);
  }
  const plantResourceRows = [
    ...(Array.isArray(materialState.plants) ? materialState.plants : []),
    ...(Array.isArray(state.plants) ? state.plants : []),
    ...(Array.isArray(state.rows) ? state.rows.filter(r => r && (r.subkind === 'plant' || r.domain === 'plant')) : [])
  ].filter(r => r && (r.entry || r.multiplier != null || r.weight != null || r.guaranteed != null));
  const plantResourceMap = new Map(plantResourceRows.map(r => [r.name || r.displayName || r.entry && r.entry.name || r.entryId || r.id, r]));
  const value = { plants, plantResourceRows, plantResourceMap, plantCount: plants.length };
  if (c && typeof c === 'object') c._awPlantCollectCache = { state, creatureCat, materialCat, materialState, value };
  return value;
}

function creatureResourceHasPresentationDto(presentation) {
  if (!presentation) return false;
  if (Object.prototype.hasOwnProperty.call(presentation, 'randomPoolEligible')
    || Object.prototype.hasOwnProperty.call(presentation, 'poolShare')
    || Object.prototype.hasOwnProperty.call(presentation, 'probabilityReason')
    || Object.prototype.hasOwnProperty.call(presentation, 'terrainAffinity')) return true;
  return Object.prototype.hasOwnProperty.call(presentation, 'probFrac') && presentation.displayName !== '???';
}

function creatureResourceProbability(resource, presentation) {
  if (creatureResourceHasPresentationDto(presentation) && Object.prototype.hasOwnProperty.call(presentation, 'probFrac')) {
    return presentation.probFrac === null ? null : (Number.isFinite(Number(presentation.probFrac)) ? Number(presentation.probFrac) : 0);
  }
  const probability = Number(resource && resource.probability);
  return Number.isFinite(probability) ? probability : 0;
}

function creatureResourceAuthoredGeoValue(presentation, key) {
  const geo = presentation && presentation.authoredGeo;
  if (!geo || !Array.isArray(geo[key])) return '';
  return [...new Set(geo[key].map(value => {
    const s = String(value || '').trim();
    if (!s || /^(?:none|null|undefined)$/i.test(s)) return '';
    if (/^(?:all|any|every|\*)$/i.test(s)) return '全大陆';
    return /^[A-Za-z0-9_:-]+$/.test(s) ? '' : s;
  }).filter(Boolean))].join('、');
}

function creatureResourceChineseTerrainLabels(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(value => String(value || '').replace(/[A-Za-z0-9_]+/g, '').trim())
    .filter(Boolean).filter(value => /[\u3400-\u9fff]/.test(value)))];
}

function creatureResourceTerrainAffinityText(presentation) {
  const affinity = presentation && presentation.terrainAffinity;
  if (!affinity) return '';
  const multiplier = Number.isFinite(Number(affinity.multiplier)) ? Number(affinity.multiplier) : 1;
  const requiredLabels = creatureResourceChineseTerrainLabels(affinity.requiredLabels);
  const requested = creatureResourceChineseTerrainLabels(affinity.requested);
  const labels = [...new Set([...requiredLabels, ...requested])];
  const unresolved = creatureResourceChineseTerrainLabels(affinity.unresolved);
  const unresolvedText = unresolved.length
    ? `待解析地貌：${unresolved.join('、')} · `
    : (Array.isArray(affinity.unresolved) && affinity.unresolved.length ? '部分地貌标签待解析 · ' : '');
  const matchText = affinity.matched === true ? '已命中' : affinity.matched === false ? '未命中' : '待定';
  return `${unresolvedText}${matchText} · 软加权 ×${multiplier}（不是硬门）${labels.length ? ` · 作者地貌：${labels.join('、')}` : ''}`;
}

function creatureResourceProbabilityReasonText(presentation) {
  const reason = String((presentation && presentation.probabilityReason) || '').trim();
  const REASON_CN = {
    impact_guaranteed: '伴生必现',
    wild_gate_closed: '野外触发未开启',
    collected_rumor: '已收录不重复进远景池',
    near_active: '近距观察中',
    rumor_only: '时段或天色未达远景门槛',
    not_in_random_pool: '不进入随机池',
    wild_random: '随机池内',
    geography: '当前地理未覆盖',
    site: '当前地点未命中',
    season: '时令月份未命中',
    period: '昼夜时段未命中',
    sanctuary: '结界庇护暂不刷新',
    muted: '手动屏蔽',
    source_blocked: '前置伴生未满足',
    occult_locked: '神秘学未开启',
    codex_only: '仅图鉴收录',
    not_evaluated: '待演算',
    pool_disabled: '随机池未开启',
    cooldown: '冷却休眠中',
    quota: '当轮配额已满'
  };
  if (REASON_CN[reason] || REASON_CN[reason.toLowerCase()]) {
    return REASON_CN[reason] || REASON_CN[reason.toLowerCase()];
  }
  return '';
}

function creatureResourceChannelBadge(isPlant, presentation, resource, entry) {
  const admission = (presentation && presentation.admission) || (entry && entry.admission) || null;
  const channel = (admission && admission.channel) || (isPlant ? 'plant_pool' : 'impact_only');
  if (channel === 'codex_only') {
    return { kind: 'codex_only', label: '仅图鉴 · 不随机刷新' };
  }
  if (!isPlant) return { kind: 'impact_only', label: '按需唤醒 · 天象伴生' };
  if (admission && admission.poolEligible === false) return { kind: 'codex_only', label: '仅图鉴 · 不随机刷新' };
  const probability = creatureResourceProbability(resource, presentation);
  return {
    kind: channel === 'impact_only' ? 'impact_only' : 'plant_pool',
    label: probability === null ? '本区概率待演算' : `本区概率 ${formatEncounterPercent(probability)}`
  };
}

function creatureResourceBuildSortMeta(entry, cfg, catalogIndex) {
  const c = cfg || {};
  const spec = creatureResourceKindSpec(c.kind || (c.domainHint === 'plant' ? 'plant' : 'material'));
  const resource = c.resource || null;
  const presentation = c.presentation || resolveCodexEntryPresentation(c.api, spec.domain, entry, spec.cueSubkind);
  const probFrac = creatureResourceProbability(resource, presentation) ?? 0;
  const admission = (presentation && presentation.admission) || (entry && entry.admission) || null;
  const codexOnly = Boolean(admission && (admission.channel === 'codex_only' || (admission.poolEligible === false && admission.channel !== 'impact_only')));
  const revealed = Boolean(c.known || c.browseAll || c.peeked);
  const guaranteedHere = creatureResourceHasPresentationDto(presentation) && typeof presentation.guaranteedHere === 'boolean' ? presentation.guaranteedHere : Boolean(resource && resource.guaranteedEffective);
  const activeHere = creatureResourceHasPresentationDto(presentation) && typeof presentation.activeHere === 'boolean' ? presentation.activeHere : Boolean(resource && resource.eligibleHere !== false);
  return {
    pinTop: c.pinTop === undefined ? guaranteedHere : Boolean(c.pinTop),
    codexOnly,
    inHerePool: c.inHerePool === undefined ? Boolean(!codexOnly && (probFrac > 0 || guaranteedHere || activeHere)) : Boolean(c.inHerePool),
    probFrac,
    isRevealed: revealed,
    isCollected: Boolean(c.known),
    publicTitle: revealed ? String(entry.name || entry.id || entry.codexId || '') : '',
    macroCategory: formatCodexEntryIdentity(entry, c.domainHint || 'material', false).macroCategory,
    subkindRank: Number(c.subkindRank) || 0,
    searchTier: Number(c.searchTier) || 0,
    searchRank: Number(c.searchRank) || 0,
    catalogIndex
  };
}

function creatureResourcePlantZeroHint(presentation) {
  const reason = String((presentation && presentation.probabilityReason) || '').trim();
  if (['wild_gate_closed', 'collected_rumor', 'near_active', 'rumor_only'].includes(reason)
      || (reason === 'not_in_random_pool' && presentation && presentation.activeHere === true)) {
    return { kind: 'rumor', dirShort: '风闻不占池', summaryHint: '风闻名录不占随机池' };
  }
  const GATED_SHORT = { geography: '跨区', site: '跨区', season: '非当季', muted: '已屏蔽', source_blocked: '伴生未满', occult_locked: '神秘未开' };
  return GATED_SHORT[reason] ? { kind: 'gated', dirShort: GATED_SHORT[reason], summaryHint: '' } : null;
}

function creatureResourceBuildDirectoryItem(cfg) {
  const c = cfg || {};
  const spec = creatureResourceKindSpec(c.kind || 'material');
  const entry = c.entry;
  const idInfo = formatCodexEntryIdentity(entry, spec.domainHint, Boolean(c.known || c.browseAll || c.peeked));
  const resource = c.resource || null;
  const pres = c.presentation || resolveCodexEntryPresentation(c.api, spec.domain, entry, spec.cueSubkind);
  const channel = creatureResourceChannelBadge(spec.kind === 'plant', pres, resource, entry);
  const zeroHint = spec.kind === 'plant' && channel.kind === 'plant_pool' && creatureResourceProbability(resource, pres) === 0
    ? creatureResourcePlantZeroHint(pres)
    : null;
  const dirLabel = zeroHint && zeroHint.dirShort ? `${channel.label} · ${zeroHint.dirShort}` : channel.label;
  const badgeHtml = `<span class="aw-tag-pill" data-aw-admission-badge="${channel.kind}"${zeroHint ? ` data-aw-plant-zero-kind="${zeroHint.kind}"` : ''}>${esc(dirLabel)}</span>`;
  return {
    id: c.id || creatureResourceEntryId(entry),
    pickAttrName: spec.pickAttrName,
    pickAttrValue: c.id || creatureResourceEntryId(entry),
    extraAttrs: spec.extraPickAttr ? `${spec.extraPickAttr}="${esc(c.id || creatureResourceEntryId(entry))}"` : '',
    active: Boolean(c.active),
    locked: !(c.known || c.browseAll || c.peeked),
    iconHtml: renderUiIcon(spec.iconKey, 15),
    title: idInfo.displayTitle,
    subtitle: idInfo.buildSubtitle({ fallbackTail: c.fallbackTail || (spec.kind === 'plant' ? '植物生态' : '物产素材') }),
    badgeHtml
  };
}

function creatureResourceRenderDetail(cfg) {
  const c = cfg || {};
  const spec = creatureResourceKindSpec(c.kind || 'material');
  const UI = c.UI || {};
  const api = c.api;
  const entry = c.entry;
  const entryId = c.entryId || creatureResourceEntryId(entry);
  const peek = c.peek || creatureResourcePeekState(UI, c.pageState, spec.kind, entryId);
  const known = Boolean(c.known);
  const browseAll = Boolean(c.browseAll);
  const matCodex = awLoreCachedDomainCodex(api, 'material', null) || {};
  const isPlantKind = spec.kind === 'plant';
  const rawPlantCodex = isPlantKind ? (awLoreCachedDomainCodex(api, 'plant', null) || {}) : {};
  const plantCodex = isPlantKind && !Object.keys(rawPlantCodex).length ? matCodex : rawPlantCodex;
  const plantGateKeys = isPlantKind ? creatureResourcePlantGateKeys(entry, entryId) : [];
  const plantMaskBag = isPlantKind
    ? (creatureResourceBagHasKey(plantCodex.imageUnmasked, plantGateKeys)
      ? plantCodex.imageUnmasked
      : (creatureResourceBagHasKey(matCodex.imageUnmasked, plantGateKeys) ? matCodex.imageUnmasked : null))
    : null;
  const explicitPlantMask = isPlantKind
    ? (plantMaskBag ? Boolean(creatureResourceBagPickValue(plantMaskBag, plantGateKeys)) : undefined)
    : undefined;
  const plantSectionFloorsProvided = isPlantKind && Boolean(
    (plantCodex.sectionFloors && typeof plantCodex.sectionFloors === 'object')
    || (matCodex.sectionFloors && typeof matCodex.sectionFloors === 'object'));
  const plantSectionFloors = isPlantKind
    ? (creatureResourceBagPickValue(plantCodex.sectionFloors, plantGateKeys)
      || creatureResourceBagPickValue(matCodex.sectionFloors, plantGateKeys)
      || {})
    : {};
  const manualLights = UI[spec.manualLightsKey] || {};
  const manualEntryLights = manualLights[entryId] || {};
  const plantAppearanceLit = isPlantKind && creatureResourcePlantSectionUnlocked('appearance', plantSectionFloors, manualEntryLights);
  const plantGateProvided = isPlantKind && (explicitPlantMask !== undefined || plantSectionFloorsProvided);
  const baseVisualUnlocked = isPlantKind
    ? (known && (plantGateProvided ? (Boolean(explicitPlantMask) || plantAppearanceLit) : explicitPlantMask !== false))
    : (known && explicitPlantMask !== false);
  const showTrueTitle = Boolean(known || browseAll || peek.title);
  const revealAll = isPlantKind ? Boolean(browseAll || peek.full) : Boolean(known || browseAll || peek.full);
  const showIdentityMeta = isPlantKind ? Boolean(known || browseAll || peek.full) : revealAll;
  const showTrueVisual = Boolean(browseAll || baseVisualUnlocked);
  const isPlantFullyUnlocked = isPlantKind && Boolean(baseVisualUnlocked)
    && creatureResourcePlantSectionKeys(entry).every(key => creatureResourcePlantSectionUnlocked(key, plantSectionFloors, manualEntryLights));
  const idInfo = formatCodexEntryIdentity(entry, spec.domainHint, showTrueTitle);
  const iconHtml = renderUiIcon(spec.iconKey, 18);

  let titleHtml;
  if (known || browseAll) {
    titleHtml = `<div class="aw-card-title" ${spec.titleDataAttr}="${browseAll && !known ? 'browse' : 'unlocked'}">${iconHtml}<span>${esc(entry.name)}</span></div>`;
  } else if (peek.title) {
    titleHtml = `<div class="aw-card-title" ${spec.titleDataAttr}="peek">${iconHtml}<button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" ${spec.titleMaskAttrs} data-aw-creature-fragment-state="peek" aria-pressed="true" title="点击盖回遮罩"><span>${esc(entry.name)}</span><span class="aw-peek-rehide-note aw-peek-rehide-note--inline">临时偷看 · 点击盖回</span></button></div>`;
  } else {
    titleHtml = `<div class="aw-card-title">${iconHtml}<button type="button" class="aw-creature-fragment aw-creature-title-mask" ${spec.titleMaskAttrs} data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="${esc(idInfo.maskedTitle)}" title="点击临时翻开真名"><span class="aw-creature-mask" aria-hidden="true"></span></button><span>${esc(idInfo.displayTitle)}</span></div>`;
  }

  const presentation = c.presentation || resolveCodexEntryPresentation(api, spec.domain, entry, spec.cueSubkind);
  const resource = c.resource || null;
  const channel = creatureResourceChannelBadge(isPlantKind, presentation, resource, entry);
  const admissionPill = `<span class="aw-tag-pill" data-aw-admission-badge="${channel.kind}">${esc(channel.label)}</span>`;
  const tagPillsHtml = `<span class="aw-tag-pill">${esc(showIdentityMeta ? idInfo.fullClassification : idInfo.macroCategory)}</span>`
    + creatureResourceRenderGradePill(idInfo, showIdentityMeta)
    + `<span class="aw-tag-pill">${known ? '已收录' : '未收录'}</span>`
    + admissionPill;
  const maskActionsHtml = (isPlantKind ? (!browseAll && !isPlantFullyUnlocked) : (!known && !browseAll))
    ? renderEntryMaskDualActionsHtml({
      pureChassis: c.pureChassis,
      peekActive: peek.full,
      peekExtraAttr: spec.peekExtraAttr,
      askExtraAttr: spec.askExtraAttr
    })
    : '';
  const cueActive = Boolean(isCodexCueActive(c.opts || {}, spec.domain, entryId, spec.cueSubkind));
  const cueBtnHtml = `<button type="button" class="aw-chip ${cueActive ? 'aw-chip--on' : ''}" ${spec.cueAttrs}${c.pureChassis ? ' disabled aria-disabled="true"' : ''}>${cueActive ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;

  const policy = c.policy || { mode: 'normal', muted: false };
  const canReset = Boolean(c.manual || peek.full || peek.partial || peek.image);
  const resetBtnHtml = `<button type="button" class="aw-seg-btn" ${spec.resetAttrs}${canReset ? '' : ' disabled'} title="${canReset ? `清除本${spec.label}手动补录与临时偷看` : `当前条目尚无手动补录或临时偷看记录可重置`}">重置</button>`;
  const policyBarHtml = renderSegmentedPolicyHtml({
    mode: policy.mode || 'normal',
    muted: Boolean(policy.muted),
    modeAttr: spec.policyModeAttr,
    muteAttr: spec.policyMuteAttr,
    allowDown: Boolean(c.allowPoolMode),
    allowNormal: Boolean(c.allowPoolMode),
    allowUp: Boolean(c.allowPoolMode),
    allowMute: Boolean(c.allowPoolMute),
    ariaLabel: showTrueTitle ? `${spec.label}刷新权重控制：${entry.name}` : `未知${spec.label}刷新权重控制`,
    extraHtml: resetBtnHtml
  });

  const peekBannerHtml = '';
  const imageUrl = entry.imageUrl || (Array.isArray(entry.imageUrls) && entry.imageUrls[0]) || '';
  const illustrationHtml = imageUrl
    ? renderCodexIllustrationHtml({
      imageUrl, images: entry.images,
      title: entry.name,
      maskedTitle: idInfo.maskedTitle,
      concealed: !showTrueVisual,
      isPeekedImage: peek.image,
      nameRevealed: showTrueTitle,
      containMode: spec.kind === 'plant',
      legacyZoomAttr: spec.kind === 'plant' ? 'data-aw-creature-image-zoom' : undefined,
      wrapAttrs: spec.imageWrapAttrs
    })
    : '';
  const summaryBaseHtml = creatureResourceBuildPublicSummaryHtml(entry, resource, spec.kind === 'plant', showTrueTitle, idInfo, presentation, api);
  const triggerGuideHtml = renderCodexTriggerGuideHtml({
    domain: spec.kind === 'plant' ? 'plant' : 'material',
    entry,
    presentation
  });
  const summaryHtml = `${summaryBaseHtml}${triggerGuideHtml}`;
  const dossierHtml = formatResourceFragmentSections(entry, UI.codexTheme || 'journal', {
    mode: 'peek',
    canReveal: isPlantKind ? !browseAll : (!known && !browseAll),
    manual: manualEntryLights,
    encounter: isPlantKind
      ? (plantSectionFloorsProvided ? plantSectionFloors : Boolean(c.natural))
      : Boolean(c.natural),
    peek: peek.target ? peek.fields : new Set(),
    browseAll: revealAll,
    occultEnabled: c.occultEnabled,
    occultProperty: presentation ? presentation.occultProperty : undefined,
    renderLinkChip: (fk, val) => creatureResourceRenderCrossLinkChips(val)
  });
  const hookSpec = (c.natural && !c.manual)
    ? { mode: 'hidden' }
    : {
      mode: c.manual ? 'manual_recorded' : 'explore',
      title: c.manual ? '收录提示' : '探索提示',
      text: c.manual
        ? `本${spec.label}条目为手动补录，未向故事正文投递任何内容；可随时撤回补录。`
        : (spec.kind === 'plant'
          ? '在对应地域、地貌与时令下探索采集即可自然收录。顶部「告诉正文」只投递下一轮线索，可随时撤回；下方补录只改变本条目收录状态。'
          : '在对应产地与环境条件下探索采集即可自然收录。顶部「告诉正文」只投递下一轮线索，可随时撤回；下方补录只改变本条目收录状态。'),
      manualBtnLabel: c.manual ? '撤回手动补录' : '手动补录图鉴',
      manualBtnAttrs: spec.manualAttrs
    };
  const html = renderCodexDetailCard({
    titleHtml,
    tagPillsHtml,
    maskActionsHtml,
    cueBtnHtml,
    policyBarHtml,
    peekBannerHtml,
    illustrationHtml,
    summaryHtml,
    dossierHtml,
    hookSpec
  });
  return { html, cueActive, idInfo, imageUnmasked: baseVisualUnlocked };
}

function creatureResourceBindDetailActions(container, cfg) {
  const c = cfg || {};
  if (!container) return;
  const spec = creatureResourceKindSpec(c.kind || 'material');
  const UI = c.UI || {};
  const opts = c.opts || {};
  const api = c.api;
  const entry = c.entry;
  const entryId = c.entryId || creatureResourceEntryId(entry);
  const pageState = creatureResourceEnsureBags(UI, c.pageState, spec.kind);
  const render = () => { if (typeof c.onRender === 'function') c.onRender(true); };
  const setPeekAll = () => {
    const hasImg = Boolean(entry.imageUrl || (Array.isArray(entry.imageUrls) && entry.imageUrls.length));
    peekPageEntryFull(pageState, entryId, creatureResourceAllFragmentKeys, hasImg);
  };
  const cuePayload = {
    domain: spec.domain,
    id: entryId,
    entry,
    name: entry.name,
    ...(spec.cueSubkind ? { subkind: spec.cueSubkind } : {})
  };

  bindCodexDetailActions(container, {
    UI,
    opts,
    domain: spec.domain,
    domainTitle: c.idInfo && c.idInfo.macroCategory || spec.label,
    pageState,
    entryId,
    entry,
    name: entry.name,
    title: entry.name,
    maskedTitle: c.idInfo && c.idInfo.maskedTitle,
    cuePayload,
    masked: !((c.known && c.imageUnmasked !== false) || c.browseAll),
    onRender: render,
    fragmentSelector: spec.fragmentSelector,
    titleMaskSelector: spec.titleMaskSelector,
    resetSelector: spec.resetSelector,
    manualSelector: spec.manualSelector,
    onReset: () => {
      if (typeof c.onReset === 'function') {
        c.onReset();
      } else {
        clearPagePeek(pageState);
        resetCodexManualEntry(UI, opts, spec.kind, entryId);
      }
    },
    onTitleMask: () => {
      togglePageEntryTitlePeek(pageState, entryId, creatureResourceAllFragmentKeys);
    },
    onFragment: button => {
      const key = button.getAttribute('data-aw-codex-fragment') || button.getAttribute('data-aw-creature-fragment');
      if (!key) return;
      togglePageEntryFragmentPeek(pageState, entryId, key, creatureResourceAllFragmentKeys);
    },
    onShare: () => {
      codexRunStoryCueWithConfirm({
        UI,
        opts,
        domain: spec.domain,
        entryId,
        cueSubkind: spec.cueSubkind,
        entry,
        label: spec.label,
        isKnown: c.known,
        isCueActive: c.cueActive
      });
    },
    onAsk: () => {
      try { askCodexInStory(UI, opts, cuePayload); }
      catch (error) { if (typeof opts.onWarn === 'function') opts.onWarn(error); }
    },
    onManualRecord: () => {
      codexRunManualRecordWithConfirm({
        UI,
        opts,
        domain: spec.kind,
        entryId,
        entryName: entry.name,
        aliases: creatureResourceEntryKeys(entry),
        label: spec.label,
        isManual: c.manual,
        isNatural: c.natural,
        revokeWhenNatural: c.revokeManualWhenNatural !== false,
        pageState
      });
    },
    onPeek: setPeekAll,
    onRehide: () => clearPagePeek(pageState),
    onCrossLink: button => {
      const term = button.getAttribute('data-aw-material-link') || button.getAttribute('data-aw-lore-link');
      if (!term) return;
      const target = creatureResourceFindMaterial(api, term);
      if (typeof c.c.onDomainSwitch === 'function') c.c.onDomainSwitch(target ? 'material' : 'creature');
      if (typeof c.c.openCodexForTerm === 'function') c.c.openCodexForTerm(term, target ? 'material' : 'creature');
    },
    illustrationSpec: {
      title: entry.name,
      maskedTitle: c.idInfo && c.idInfo.maskedTitle,
      subtitle: c.idInfo && c.idInfo.macroCategory,
      containMode: spec.kind === 'plant',
      legacyZoomAttr: spec.kind === 'plant' ? 'data-aw-creature-image-zoom' : undefined,
      wrapAttrs: spec.imageWrapAttrs,
      onOpenLightbox: c.onOpenLightbox,
      onCloseLightbox: c.onCloseLightbox
    },
    onImagePeek: nextPeek => {
      setPageEntryImagePeek(pageState, entryId, nextPeek);
      if (typeof c.onImagePeek === 'function') c.onImagePeek(nextPeek);
    },
    extraBindings: reader => {
      bindSegmentedPolicyEvents(reader, {
        modeAttr: spec.policyModeAttr,
        muteAttr: spec.policyMuteAttr,
        isLocked: () => Boolean(UI.codexConfirmDialog),
        onModeChange: mode => {
          if (api && api.pool && api.pool.setItemMode) api.pool.setItemMode(spec.domain, entryId, mode);
          else if (typeof c.onLegacyModeChange === 'function') c.onLegacyModeChange(mode);
          render();
        },
        onMuteToggle: () => {
          if (api && api.pool && api.pool.toggleItemMuted) api.pool.toggleItemMuted(spec.domain, entryId);
          else if (typeof c.onLegacyMuteToggle === 'function') c.onLegacyMuteToggle();
          render();
        }
      });
      if (typeof c.extraBindings === 'function') c.extraBindings(reader);
    }
  });
}


module.exports = {
  creatureResourceEnsureBags,
  creatureResourceEntryId,
  creatureResourceRecordState,
  creatureResourcePeekState,
  creatureResourceReadOccultEnabledFlag,
  creatureResourcePublicSearchText,
  creatureResourceBuildSearchTiers,
  creatureResourceExtractPlantLifeLevels,
  creatureResourceCollectPlants,
  creatureResourceProbability,
  creatureResourceBuildPublicSummaryHtml,
  creatureResourceChannelBadge,
  creatureResourceBuildSortMeta,
  creatureResourceBuildDirectoryItem,
  creatureResourceRenderDetail,
  creatureResourceBindDetailActions
};
