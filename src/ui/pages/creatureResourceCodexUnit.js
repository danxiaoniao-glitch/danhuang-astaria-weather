const { esc } = require('../host/domUtils');
const {
  renderCodexIllustrationHtml,
  readPureChassisGuard,
  confirmCodexReset,
  isCodexCueActive,
  toggleCodexCue,
  askCodexInStory,
  revokeCodexManualEntries,
  openCodexConfirmDialog,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes, updateCodexReaderSelection } = require('../units/directoryTreeUnit');
const { sortCodexDirectoryEntries, resolveCodexDomainSortMode, setCodexDomainSortMode } = require('../units/directorySortUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  updateWorkbenchFilterBar
} = require('../units/filterToolbarUnit');
const {
  formatCodexEntryIdentity,
  resolveCodexEntryPresentation,
  awLoreCachedDomainCodex,
  awLoreCachedEvaluatedState,
  awLoreCachedPoolPolicy,
  awLoreWithCodexCache,
  formatCodexMonthsDisplay,
  formatCodexBiomesDisplay,
  formatResourceFragmentSections,
  renderCodexDetailCard,
  bindCodexDetailActions
} = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');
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
      ? 'data-aw-creature-title-mask="1"'
      : 'data-aw-material-title-mask="1" data-aw-creature-title-mask="1"',
    peekExtraAttr: plant ? 'data-aw-plant-peek="1"' : 'data-aw-material-peek="1"',
    askExtraAttr: plant ? 'data-aw-plant-ask="1"' : 'data-aw-material-ask="1"',
    cueAttrs: plant
      ? 'data-aw-creature-cue="1" data-aw-plant-cue="1" data-aw-codex-share-story="1"'
      : 'data-aw-material-cue="1" data-aw-codex-share-story="1"',
    policyModeAttr: plant ? 'data-aw-creature-pool' : 'data-aw-material-policy-mode',
    policyMuteAttr: plant ? 'data-aw-creature-pool' : 'data-aw-material-policy-mute',
    resetAttrs: plant
      ? 'data-aw-creature-fragment-reset="entry"'
      : 'data-aw-material-fragment-reset="entry" data-aw-codex-fragment-reset="entry"',
    manualAttrs: plant ? 'data-aw-creature-manual-record="1"' : 'data-aw-material-manual-record="1"',
    imageWrapAttrs: plant ? 'data-aw-creature-image="1"' : 'data-aw-material-img-wrap="1"',
    iconKey: plant ? 'plant_sprout' : 'material_crystal',
    label: plant ? '植物' : '材料',
    fragmentSelector: plant ? '[data-aw-codex-fragment], [data-aw-creature-fragment]' : '[data-aw-codex-fragment]',
    titleMaskSelector: plant ? '[data-aw-creature-title-mask="1"]' : '[data-aw-material-title-mask="1"]',
    resetSelector: plant ? '[data-aw-creature-fragment-reset="entry"]' : '[data-aw-material-fragment-reset="entry"]',
    manualSelector: plant ? '[data-aw-creature-manual-record="1"]' : '[data-aw-material-manual-record="1"]',
    peekBannerIncludesImage: plant
  };
}

function creatureResourceEnsureBags(UI, pageState, kind) {
  const spec = creatureResourceKindSpec(kind);
  if (UI) {
    if (!UI[spec.manualUnlockedKey] || typeof UI[spec.manualUnlockedKey] !== 'object') UI[spec.manualUnlockedKey] = {};
    if (!UI[spec.manualLightsKey] || typeof UI[spec.manualLightsKey] !== 'object') UI[spec.manualLightsKey] = {};
    if (!(UI[spec.peekFieldsKey] instanceof Set)) UI[spec.peekFieldsKey] = new Set();
  }
  if (pageState && !(pageState.peekFields instanceof Set)) pageState.peekFields = new Set();
}

function creatureResourceClearPeek(UI, pageState, kind) {
  const spec = creatureResourceKindSpec(kind);
  if (UI) {
    UI[spec.peekEntryKey] = '';
    UI[spec.peekImageKey] = '';
    if (UI[spec.peekFieldsKey] && typeof UI[spec.peekFieldsKey].clear === 'function') UI[spec.peekFieldsKey].clear();
  }
  if (pageState) {
    pageState.peekEntryId = '';
    pageState.peekImageEntryId = '';
    if (pageState.peekFields && typeof pageState.peekFields.clear === 'function') pageState.peekFields.clear();
  }
}

function creatureResourceEntryId(entry) {
  return String(entry && (entry.id || entry.codexId || entry.w3Id || entry.name) || '');
}

function creatureResourceEntryKeys(entry) {
  return [...new Set([creatureResourceEntryId(entry), entry && entry.name, entry && entry.codexId].filter(Boolean).map(String))];
}

function creatureResourceRecordState(entry, cfg) {
  const c = cfg || {};
  const keys = creatureResourceEntryKeys(entry);
  const hit = (bag, key) => Boolean(bag && (typeof bag.has === 'function' ? bag.has(key) : bag[key]));
  const hasLights = key => Object.keys((c.lights && c.lights[key]) || {}).length > 0;
  const natural = keys.some(key => hit(c.seen, key) || hit(c.unlocked, key) || hasLights(key));
  const manual = keys.some(key =>
    hit(c.manualUnlocked, key)
    || Object.keys((c.manualLights && c.manualLights[key]) || {}).length > 0
  );
  return { natural, manual, known: natural || manual };
}

function creatureResourcePeekState(UI, pageState, kind, entryId) {
  creatureResourceEnsureBags(UI, pageState, kind);
  const spec = creatureResourceKindSpec(kind);
  const fields = UI && UI[spec.peekFieldsKey] instanceof Set
    ? UI[spec.peekFieldsKey]
    : (pageState && pageState.peekFields instanceof Set ? pageState.peekFields : new Set());
  const peekEntryId = String((UI && UI[spec.peekEntryKey]) || (pageState && pageState.peekEntryId) || '');
  const peekImageId = String((UI && UI[spec.peekImageKey]) || (pageState && pageState.peekImageEntryId) || '');
  const target = Boolean(entryId && peekEntryId === String(entryId));
  const full = Boolean(target && fields.has('__all__'));
  return {
    fields,
    target,
    full,
    partial: Boolean(target && fields.size > 0 && !full),
    title: Boolean(target && (fields.has('__title__') || full)),
    image: Boolean(entryId && (peekImageId === String(entryId) || full))
  };
}

function creatureResourceReadOccultEnabledFlag(api) {
  try {
    if (api && api.store && api.store.getOccultSystemEnabled) return Boolean(api.store.getOccultSystemEnabled());
    const prefs = api && api.store && api.store.getPrefs ? api.store.getPrefs() : null;
    if (prefs && prefs.occultSystemEnabled !== undefined) return Boolean(prefs.occultSystemEnabled);
  } catch (e) { /* ignore */ }
  return true;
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

function creatureResourceBuildPublicSummaryHtml(entry, resourceRow, isPlant, revealed, idInfo, pres, api) {
  const fields = (entry && entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const info = idInfo || formatCodexEntryIdentity(entry, isPlant ? 'plant' : 'material', revealed);
  const metaRows = [];
  for (const key of creatureResourcePublicFields) {
    if (key === '时令' && !isPlant && !fields[key] && !(pres && pres.allowedMonths && pres.allowedMonths.length) && !(pres && pres.excludedMonths && pres.excludedMonths.length)) continue;
    const val = String(fields[key] || '').trim();
    if ((!val || val === '无') && key !== '时令' && key !== '出现地貌') continue;
    if (key === '时令') {
      const displayVal = creatureResourceFormatPublicSeason(val, entry, pres);
      if (displayVal) metaRows.push(`<div><span class="aw-lore-chip">${esc(key)}</span><span>${esc(displayVal)}</span></div>`);
      continue;
    }
    if (key === '出现地貌') {
      const biomeDisp = formatCodexBiomesDisplay((pres && pres.biomeIds) || (entry && entry.biomeIds), api, val);
      if (biomeDisp && biomeDisp !== '无') metaRows.push(`<div><span class="aw-lore-chip">${esc(key)}</span><span>${esc(biomeDisp)}</span></div>`);
      continue;
    }
    metaRows.push(`<div><span class="aw-lore-chip">${esc(key)}</span><span>${esc(val)}</span></div>`);
  }
  const displayTarget = revealed
    ? (resourceRow && (resourceRow.displayName || resourceRow.name) || entry && entry.name || info.displayTitle)
    : info.displayTitle;
  const isGuaranteedHere = Boolean((pres && pres.guaranteedHere) || (resourceRow && (resourceRow.guaranteedEffective || resourceRow.guaranteed)));
  const isEligibleHere = Boolean((pres && pres.activeHere) || (resourceRow && resourceRow.eligibleHere !== false));
  const admBadge = (pres && pres.admission && pres.admission.badgeText) || '按需唤醒 · 天象伴生';
  const poolLine = isGuaranteedHere
    ? `<div class="aw-creature-pool-summary" data-aw-resource-status="guaranteed">伴生显现中：${esc(displayTarget)}（受当前活跃天象/现象牵引在场显现）</div>`
    : (isEligibleHere
      ? `<div class="aw-creature-pool-summary" data-aw-resource-status="eligible">${esc(admBadge)} · 当前地点与时令适配：${esc(displayTarget)}${resourceRow && resourceRow.multiplier && Number(resourceRow.multiplier) !== 1 ? ` · 环境牵引 ×${esc(String(resourceRow.multiplier))}` : ''}</div>`
      : `<div class="aw-note-muted" style="margin-top:4px" data-aw-resource-status="inactive">${esc(admBadge)} · ${isPlant ? '当前所在地点或时令暂不满足该植物生长条件（对话提及关键词仍可按需唤醒）。' : '当前所在地点暂不满足该材料富集条件（对话提及关键词仍可按需唤醒）。'}</div>`);
  const metaBlock = metaRows.length ? `<div class="aw-lore-meta">${metaRows.join('')}</div>` : '';
  return `${poolLine}${metaBlock}`;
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
  return { plants, plantResourceRows, plantResourceMap, plantCount: plants.length };
}

function creatureResourceProbability(resource) {
  const weight = Number(resource && resource.weight);
  const totalWeight = Number(resource && resource.totalWeight);
  const probability = Number(resource && resource.probability);
  return Number.isFinite(weight) && weight > 0
    ? weight / Math.max(weight, Number.isFinite(totalWeight) && totalWeight > 0 ? totalWeight : 1)
    : (Number.isFinite(probability) ? probability : 0);
}

function creatureResourceBuildSortMeta(entry, cfg, catalogIndex) {
  const c = cfg || {};
  const resource = c.resource || null;
  const probFrac = creatureResourceProbability(resource);
  const revealed = Boolean(c.known || c.browseAll || c.peeked);
  return {
    pinTop: c.pinTop === undefined ? Boolean(resource && resource.guaranteedEffective) : Boolean(c.pinTop),
    inHerePool: c.inHerePool === undefined ? Boolean(resource && (probFrac > 0 || resource.guaranteedEffective)) : Boolean(c.inHerePool),
    probFrac,
    isRevealed: revealed,
    isCollected: Boolean(c.known),
    publicTitle: revealed ? String(entry.name || entry.id || entry.codexId || '') : '',
    macroCategory: formatCodexEntryIdentity(entry, c.domainHint || 'material', false).macroCategory,
    subkindRank: Number(c.subkindRank) || 0,
    catalogIndex
  };
}

function creatureResourceBuildDirectoryItem(cfg) {
  const c = cfg || {};
  const spec = creatureResourceKindSpec(c.kind || 'material');
  const entry = c.entry;
  const idInfo = formatCodexEntryIdentity(entry, spec.domainHint, Boolean(c.known || c.browseAll || c.peeked));
  const resource = c.resource || null;
  const pres = c.presentation || resolveCodexEntryPresentation(c.api, spec.domain, entry, spec.cueSubkind);
  const guaranteed = Boolean((pres && pres.guaranteedHere) || (resource && (resource.guaranteedEffective || resource.guaranteed)));
  const eligible = Boolean((pres && pres.activeHere) || (resource && resource.eligibleHere !== false));
  const badgeLabel = guaranteed
    ? '伴生显现中'
    : (eligible ? '按需唤醒 · 本区适配' : ((pres && pres.admission && pres.admission.badgeText) || '按需唤醒 · 天象伴生'));
  const badgeHtml = `<span class="aw-tag-pill" data-aw-admission-badge="${guaranteed ? 'guaranteed' : 'impact_only'}">${esc(badgeLabel)}</span>`;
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
  const showTrueTitle = Boolean(known || browseAll || peek.title);
  const revealAll = Boolean(known || browseAll || peek.full);
  const showTrueVisual = Boolean(known || browseAll);
  const idInfo = formatCodexEntryIdentity(entry, spec.domainHint, showTrueTitle);
  const iconHtml = renderUiIcon(spec.iconKey, 18);

  let titleHtml;
  if (known || browseAll) {
    titleHtml = `<div class="aw-card-title" ${spec.titleDataAttr}="${browseAll && !known ? 'browse' : 'unlocked'}">${iconHtml}<span>${esc(entry.name)}</span></div>`;
  } else if (peek.title) {
    titleHtml = `<div class="aw-card-title" ${spec.titleDataAttr}="peek">${iconHtml}<button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" ${spec.titleMaskAttrs} data-aw-creature-fragment-state="peek" aria-pressed="true" title="仅临时偷看 · 点击盖回遮罩">${esc(entry.name)}</button></div>`;
  } else {
    titleHtml = `<div class="aw-card-title">${iconHtml}<button type="button" class="aw-creature-fragment aw-creature-title-mask" ${spec.titleMaskAttrs} data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="${esc(idInfo.maskedTitle)}" title="点击临时翻开真名偷看一眼"><span class="aw-creature-mask" aria-hidden="true"></span></button><span>${esc(idInfo.displayTitle)}</span></div>`;
  }

  const editBtnHtml = typeof c.editBtnHtml === 'string'
    ? c.editBtnHtml
    : renderEditEntryBtnHtml(c.c, { domain: spec.domainHint, entryId, entry });
  const presentation = c.presentation || resolveCodexEntryPresentation(api, spec.domain, entry, spec.cueSubkind);
  const resource = c.resource || null;
  const guaranteed = Boolean((presentation && presentation.guaranteedHere) || (resource && (resource.guaranteedEffective || resource.guaranteed)));
  const admissionPill = guaranteed
    ? '<span class="aw-tag-pill" data-aw-admission-badge="guaranteed">伴生显现中</span>'
    : `<span class="aw-tag-pill" data-aw-admission-badge="impact_only">${esc((presentation && presentation.admission && presentation.admission.badgeText) || '按需唤醒 · 天象伴生')}</span>`;
  const tagPillsHtml = `<span class="aw-tag-pill">${esc(revealAll ? idInfo.fullClassification : idInfo.macroCategory)}</span>`
    + creatureResourceRenderGradePill(idInfo, revealAll)
    + `<span class="aw-tag-pill">${known ? '已收录' : '未收录'}</span>`
    + admissionPill;
  const maskActionsHtml = (!known && !browseAll)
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

  const peekBannerHtml = (!known && !browseAll && (peek.full || peek.partial || (spec.peekBannerIncludesImage && peek.image)))
    ? renderEntryPeekBannerHtml({ pureChassis: c.pureChassis })
    : '';
  const imageUrl = entry.imageUrl || (Array.isArray(entry.imageUrls) && entry.imageUrls[0]) || '';
  const illustrationHtml = imageUrl
    ? renderCodexIllustrationHtml({
      imageUrl,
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
  const summaryHtml = creatureResourceBuildPublicSummaryHtml(entry, resource, spec.kind === 'plant', showTrueTitle, idInfo, presentation, api);
  const manualLights = UI[spec.manualLightsKey] || {};
  const dossierHtml = formatResourceFragmentSections(entry, UI.codexTheme || 'journal', {
    mode: 'peek',
    canReveal: !known && !browseAll,
    manual: manualLights[entryId] || {},
    encounter: Boolean(c.natural),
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
    editBtnHtml,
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
  return { html, cueActive, idInfo };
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
  const peek = c.peek || creatureResourcePeekState(UI, c.pageState, spec.kind, entryId);
  const render = () => { if (typeof c.onRender === 'function') c.onRender(true); };
  const setPeekAll = () => {
    UI[spec.peekEntryKey] = entryId;
    if (c.pageState) c.pageState.peekEntryId = entryId;
    peek.fields.add('__all__');
    peek.fields.add('__title__');
    creatureResourceAllFragmentKeys.forEach(key => peek.fields.add(key));
    if (entry.imageUrl || (Array.isArray(entry.imageUrls) && entry.imageUrls.length)) {
      UI[spec.peekImageKey] = entryId;
      if (c.pageState) c.pageState.peekImageEntryId = entryId;
    }
  };
  const cuePayload = {
    domain: spec.domain,
    id: entryId,
    entry,
    name: entry.name,
    ...(spec.cueSubkind ? { subkind: spec.cueSubkind } : {})
  };

  if (c.bindEdit !== false) {
    bindDetailEditEntryAction(container, c.c, {
      domain: spec.domainHint,
      entry,
      entryId,
      onRender: render
    });
  }
  bindCodexDetailActions(container, {
    UI,
    opts,
    domain: spec.domain,
    domainTitle: c.idInfo && c.idInfo.macroCategory || spec.label,
    pageState: c.pageState,
    entryId,
    entry,
    name: entry.name,
    title: entry.name,
    maskedTitle: c.idInfo && c.idInfo.maskedTitle,
    cuePayload,
    masked: !(c.known || c.browseAll),
    onRender: render,
    fragmentSelector: spec.fragmentSelector,
    titleMaskSelector: spec.titleMaskSelector,
    resetSelector: spec.resetSelector,
    manualSelector: spec.manualSelector,
    onReset: () => { if (typeof c.onReset === 'function') c.onReset(); },
    onTitleMask: () => {
      UI[spec.peekEntryKey] = entryId;
      if (c.pageState) c.pageState.peekEntryId = entryId;
      if (peek.fields.has('__title__')) peek.fields.delete('__title__');
      else peek.fields.add('__title__');
    },
    onFragment: button => {
      const key = button.getAttribute('data-aw-codex-fragment') || button.getAttribute('data-aw-creature-fragment');
      if (!key) return;
      UI[spec.peekEntryKey] = entryId;
      if (c.pageState) c.pageState.peekEntryId = entryId;
      if (peek.fields.has('__all__')) {
        peek.fields.delete('__all__');
        creatureResourceAllFragmentKeys.forEach(fragmentKey => { if (fragmentKey !== key) peek.fields.add(fragmentKey); });
      } else if (peek.fields.has(key)) {
        peek.fields.delete(key);
      } else {
        peek.fields.add(key);
      }
    },
    onShare: () => {
      const queue = () => {
        try { toggleCodexCue(UI, opts, spec.domain, entryId, spec.cueSubkind, entry); }
        catch (error) { if (typeof opts.onWarn === 'function') opts.onWarn(error); }
      };
      if (!c.known && !c.cueActive) {
        openCodexConfirmDialog(UI, {
          message: `这条${spec.label}线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。`,
          acceptLabel: '排入下轮正文',
          cancelLabel: '取消',
          onAccept: queue
        });
        return;
      }
      queue();
    },
    onAsk: () => {
      try { askCodexInStory(UI, opts, cuePayload); }
      catch (error) { if (typeof opts.onWarn === 'function') opts.onWarn(error); }
    },
    onManualRecord: () => {
      if (c.manual && (c.revokeManualWhenNatural !== false || !c.natural)) {
        revokeCodexManualEntries(UI, opts, spec.kind, entryId);
        if (entry.name) revokeCodexManualEntries(UI, opts, spec.kind, entry.name);
        creatureResourceClearPeek(UI, c.pageState, spec.kind);
        return;
      }
      openCodexConfirmDialog(UI, {
        message: `将该${spec.label}条目手动标记为“已收录”？（适合旧档迁移或剧情已采集但未自动识别；不会强塞下轮正文，后续可随时撤回补录）`,
        acceptLabel: '确认补录',
        cancelLabel: '取消',
        onAccept: () => {
          if (!UI[spec.manualUnlockedKey]) UI[spec.manualUnlockedKey] = {};
          UI[spec.manualUnlockedKey][entryId] = { firstAt: '手动补录' };
          creatureResourceClearPeek(UI, c.pageState, spec.kind);
        }
      });
    },
    onPeek: setPeekAll,
    onRehide: () => creatureResourceClearPeek(UI, c.pageState, spec.kind),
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
      UI[spec.peekImageKey] = nextPeek ? entryId : '';
      if (c.pageState) c.pageState.peekImageEntryId = nextPeek ? entryId : '';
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

function creatureResourceCreateMaterialCodexPage(ctx, renderEditBtn) {
  const baseCtx = ctx || {};

  function render(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const opts = c.opts || {};
    const api = opts.api;
    const stateBag = pageState || { search: '', selectedId: '', filterValues: { status: 'all', category: 'all', grade: 'all' } };
    const sortMode = resolveCodexDomainSortMode(UI, 'material', stateBag);
    if (!stateBag.filterValues) stateBag.filterValues = { status: 'all', category: 'all', grade: 'all' };
    creatureResourceEnsureBags(UI, stateBag, 'material');

    const cat = api && api.domains && api.domains.getCatalog ? api.domains.getCatalog('material') : null;
    const entries = ((cat && (cat.enabled || cat.all)) || []).filter(entry =>
      entry && entry.role !== 'occultMeta' && entry.role !== 'meta' && entry.subkind !== 'plant' && entry.domain !== 'plant'
    );
    const codex = awLoreCachedDomainCodex(api, 'material', null) || {};
    const naturalSeen = new Set([...(codex.seen || []), ...Object.keys(codex.unlocked || {})]);
    const isMaterialKnown = entry => creatureResourceRecordState(entry, {
      seen: naturalSeen,
      manualUnlocked: UI.materialManualUnlocked,
      manualLights: UI.materialManualLights
    }).known;

    const state = awLoreCachedEvaluatedState(api, 'material', null) || {};
    const resources = [...(state.materials || []), ...(state.rows || []).filter(row => row && (!row.domain || row.domain === 'material'))];
    const resourceMap = new Map(resources.map(row => [row.name || row.entry && row.entry.name || row.id, row]));

    const q = String(stateBag.search || '').trim().toLowerCase();
    const status = stateBag.filterValues.status || 'all';
    const categoryFilter = stateBag.filterValues.category || 'all';
    const gradeFilter = stateBag.filterValues.grade || 'all';
    const categories = [...new Set(entries.map(entry => formatCodexEntryIdentity(entry, 'material', false).macroCategory).filter(Boolean))];
    const grades = [...new Set(entries.map(entry => formatCodexEntryIdentity(entry, 'material', false).shortGrade || entry.grade || entry.fields && entry.fields['品质与层级']).filter(Boolean))];
    const terms = q.split(/\s+/).filter(Boolean);

    const listSource = entries.filter(entry => {
      const known = isMaterialKnown(entry);
      const idInfo = formatCodexEntryIdentity(entry, 'material', known || Boolean(stateBag.browseAll));
      if (status === 'seen' && !known) return false;
      if (status === 'locked' && known) return false;
      if (status === 'here' && !resourceMap.has(entry.name)) return false;
      if (categoryFilter !== 'all' && idInfo.macroCategory !== categoryFilter) return false;
      const entryGrade = idInfo.shortGrade || entry.grade || entry.fields && entry.fields['品质与层级'] || '';
      if (gradeFilter !== 'all' && entryGrade !== gradeFilter && (entry.grade || entry.fields && entry.fields['品质与层级']) !== gradeFilter) return false;
      if (!terms.length) return true;
      const hay = (known || stateBag.browseAll)
        ? `${entry.name} ${idInfo.fullClassification} ${entry.summary || ''} ${entry.body || ''} ${creatureResourcePublicSearchText(entry, 'material')}`
        : `${creatureResourcePublicSearchText(entry, 'material')} ${entry.id || ''}`;
      return terms.every(term => hay.toLowerCase().includes(term));
    });
    const list = sortCodexDirectoryEntries(listSource, {
      mode: sortMode,
      extractMeta: (entry, catalogIndex) => {
        const entryId = creatureResourceEntryId(entry);
        const record = creatureResourceRecordState(entry, {
          seen: naturalSeen,
          manualUnlocked: UI.materialManualUnlocked,
          manualLights: UI.materialManualLights
        });
        const peek = creatureResourcePeekState(UI, stateBag, 'material', entryId);
        return creatureResourceBuildSortMeta(entry, {
          domainHint: 'material',
          known: record.known,
          browseAll: stateBag.browseAll,
          peeked: !record.known && peek.target && (peek.full || peek.title),
          resource: resourceMap.get(entry.name)
        }, catalogIndex);
      }
    });

    const selected = list.find(entry => entry.id === stateBag.selectedId || entry.name === stateBag.selectedId) || list[0] || null;
    const selectedId = selected ? creatureResourceEntryId(selected) : '';
    if (selected) {
      if (stateBag.selectedId !== selectedId && stateBag.peekEntryId && stateBag.peekEntryId !== selectedId) {
        creatureResourceClearPeek(UI, stateBag, 'material');
      }
      stateBag.selectedId = selectedId;
    }
    const selectedRecord = selected ? creatureResourceRecordState(selected, {
      seen: naturalSeen,
      manualUnlocked: UI.materialManualUnlocked,
      manualLights: UI.materialManualLights
    }) : { natural: false, manual: false, known: false };
    const selectedPeek = creatureResourcePeekState(UI, stateBag, 'material', selectedId);
    if (!selectedPeek.target && selectedPeek.fields.size > 0) selectedPeek.fields.clear();

    const pureChassis = readPureChassisGuard(opts);
    const occultEnabled = creatureResourceReadOccultEnabledFlag(api);
    const rerender = () => {
      if (typeof c.savePrefs === 'function') c.savePrefs();
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(true);
      else if (typeof c.requestRender === 'function') c.requestRender(true);
    };
    const collectedCount = entries.filter(entry => isMaterialKnown(entry)).length;
    const headKey = `material|${collectedCount}/${entries.length}|${Boolean(stateBag.browseAll)}|${pureChassis}|${Boolean(UI.codexDevOpen)}|${Boolean(UI.codexCovenantOpen)}|${UI.codexTheme || 'journal'}`;
    const header = updateWorkbenchShellHeader(shell, {
      ctx: c,
      domainId: 'material',
      headKey,
      force: Boolean(extraOpts && extraOpts.domainChanged),
      sharedActions: true,
      closeAriaLabel: '关闭材料图鉴',
      titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">材料图鉴</span> <span class="aw-tag-pill">已收录 ${collectedCount}/${entries.length}</span></div>`,
      pageActionsHtml: '<button type="button" class="aw-chip" data-aw-material-reset="1">全部重置</button>',
      browseToggle: {
        pressed: Boolean(stateBag.browseAll),
        dataAttribute: 'data-aw-material-browse="1"',
        onToggle: () => {
          stateBag.browseAll = !stateBag.browseAll;
          creatureResourceClearPeek(UI, stateBag, 'material');
          rerender();
        }
      },
      onRender: rerender
    });
    if (header && shell.headDiv) {
      const resetAllBtn = shell.headDiv.querySelector('[data-aw-material-reset]');
      if (resetAllBtn) {
        resetAllBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (!confirmCodexReset(UI, '重置材料图鉴的手动补录、临时偷看与单次投递？自然收录记录会保留。')) return;
          revokeCodexManualEntries(UI, opts, 'material');
          creatureResourceClearPeek(UI, stateBag, 'material');
          stateBag.browseAll = false;
          setCodexDomainSortMode(UI, 'material', 'prob_desc', stateBag);
          for (const cue of api && api.injection && api.injection.getNextTurnCues ? api.injection.getNextTurnCues() : []) {
            if (cue && cue.domain === 'material') toggleCodexCue(UI, opts, 'material', cue.entryId);
          }
          rerender();
        };
      }
    }
    if (renderStudioSubviewIfActive(shell, c, extraOpts)) return;

    const filterKey = `material|${status}|${categoryFilter}|${gradeFilter}|${q}|${categories.join(',')}|${grades.join(',')}|sort:${sortMode}`;
    updateWorkbenchFilterBar(shell, {
      visible: true,
      filterKey,
      force: Boolean(extraOpts && extraOpts.domainChanged),
      searchPlaceholder: '搜材料、大区、子区或城名…',
      searchValue: stateBag.search || '',
      sort: {
        domainId: 'material',
        value: sortMode,
        onChange: nextMode => {
          setCodexDomainSortMode(UI, 'material', nextMode, stateBag);
          rerender();
        }
      },
      controls: [
        ...[['all', '全部'], ['seen', '已收录'], ['locked', '未收录'], ['here', '本区可遇']].map(([id, label]) => ({
          id,
          label,
          active: status === id,
          attrName: 'data-aw-material-status',
          attrValue: id
        })),
        { type: 'select', key: 'category', label: '分类', attrName: 'data-aw-material-filter', value: categoryFilter, options: [['all', '全部'], ...categories.map(v => [v, v])] },
        { type: 'select', key: 'grade', label: '品质', attrName: 'data-aw-material-filter', value: gradeFilter, options: [['all', '全部'], ...grades.map(v => [v, v])] }
      ],
      handlers: {
        chipAttr: 'data-aw-material-status',
        selectAttr: 'data-aw-material-filter',
        onChipClick: id => {
          stateBag.filterValues.status = id;
          creatureResourceClearPeek(UI, stateBag, 'material');
          rerender();
        },
        onSelectChange: (key, value) => {
          stateBag.filterValues[key] = value;
          creatureResourceClearPeek(UI, stateBag, 'material');
          rerender();
        }
      }
    });

    const items = list.map(entry => {
      const entryId = creatureResourceEntryId(entry);
      const record = creatureResourceRecordState(entry, {
        seen: naturalSeen,
        manualUnlocked: UI.materialManualUnlocked,
        manualLights: UI.materialManualLights
      });
      const peek = creatureResourcePeekState(UI, stateBag, 'material', entryId);
      return creatureResourceBuildDirectoryItem({
        kind: 'material',
        api,
        entry,
        id: entryId,
        known: record.known,
        browseAll: stateBag.browseAll,
        peeked: !record.known && peek.target && (peek.full || peek.title),
        resource: resourceMap.get(entry.name),
        active: selectedId === entryId
      });
    });

    const buildDetail = entry => {
      if (!entry) return { entry: null, entryId: '', detail: null, html: '<div class="aw-note-muted">点击左侧材料查看详情。</div>' };
      const entryId = creatureResourceEntryId(entry);
      const record = creatureResourceRecordState(entry, {
        seen: naturalSeen, manualUnlocked: UI.materialManualUnlocked, manualLights: UI.materialManualLights
      });
      const peek = creatureResourcePeekState(UI, stateBag, 'material', entryId);
      if (!peek.target && peek.fields.size > 0) peek.fields.clear();
      const hasPoolApi = Boolean(api && api.pool && (api.pool.getItemPolicy || api.pool.setItemMode));
      const policy = hasPoolApi
        ? (awLoreCachedPoolPolicy(api, 'material', entryId, null) || { mode: 'normal', muted: false })
        : { mode: 'normal', muted: false };
      const detail = creatureResourceRenderDetail({
        c, UI, opts, api, kind: 'material', pageState: stateBag, entry, entryId,
        editBtnHtml: typeof renderEditBtn === 'function' ? renderEditBtn(c, entryId, entry) : undefined,
        resource: resourceMap.get(entry.name), known: record.known, natural: record.natural, manual: record.manual,
        browseAll: stateBag.browseAll, peek, pureChassis, occultEnabled, policy,
        allowPoolMode: Boolean(api && api.pool && api.pool.setItemMode),
        allowPoolMute: Boolean(api && api.pool && api.pool.toggleItemMuted)
      });
      return { entry, entryId, detail, record, peek, html: detail.html };
    };
    const bindDetail = (readerEl, built) => {
      if (!built.entry || !built.detail) return;
      creatureResourceBindDetailActions(readerEl, {
        c, UI, opts, api, kind: 'material', pageState: stateBag, entry: built.entry, entryId: built.entryId,
        known: built.record.known, natural: built.record.natural, manual: built.record.manual,
        browseAll: stateBag.browseAll, peek: built.peek, idInfo: built.detail.idInfo, cueActive: built.detail.cueActive,
        allowPoolMode: Boolean(api && api.pool && api.pool.setItemMode),
        allowPoolMute: Boolean(api && api.pool && api.pool.toggleItemMuted), onRender: rerender,
        onReset: () => {
          revokeCodexManualEntries(UI, opts, 'material', built.entryId);
          creatureResourceClearPeek(UI, stateBag, 'material');
        }
      });
    };

    const eligibleMatCount = Number.isFinite(Number(state && state.eligibleCounts && state.eligibleCounts.material))
      ? Number(state.eligibleCounts.material)
      : resources.length;
    const guaranteedMatCount = Array.isArray(state && state.guaranteedRefs)
      ? state.guaranteedRefs.filter(r => String(r).startsWith('material:') && !String(r).startsWith('material:plant:')).length
      : resources.filter(r => r && (r.guaranteedEffective || r.guaranteed)).length;
    const dirConfig = {
      items,
      headerSlotHtml: `<div class="aw-creature-pool-summary">按需唤醒 · 天象伴生 · 本区适配数量：${eligibleMatCount}（当前伴生必现：${guaranteedMatCount}）</div>`,
      pickAttrName: 'data-aw-material-pick',
      emptyText: entries.length === 0 ? '未检测到已启用的《世界材料拓展》词条。' : '当前筛选条件下暂无匹配材料。',
      onSelect: id => {
        const next = list.find(entry => creatureResourceEntryId(entry) === id || entry.id === id || entry.name === id) || null;
        if (!next) return;
        const nextCanonicalId = creatureResourceEntryId(next);
        const switched = nextCanonicalId !== stateBag.selectedId;
        const hadMatPeek = Boolean(
          stateBag.peekEntryId ||
          stateBag.peekImageId ||
          (stateBag.peekFields && stateBag.peekFields.size > 0) ||
          UI.materialPeekEntryId ||
          UI.materialPeekImageId ||
          (UI.materialPeekFields && UI.materialPeekFields.size > 0)
        );
        if (switched) creatureResourceClearPeek(UI, stateBag, 'material');
        stateBag.selectedId = nextCanonicalId;
        if (switched && hadMatPeek) {
          rerender();
          return;
        }
        const renderSelected = () => {
          const built = buildDetail(next);
          const mounted = updateCodexReaderSelection(shell, dirConfig, built.entryId, built.html);
          bindDetail(mounted.readerEl, built);
        };
        if (extraOpts && extraOpts.codexCache) awLoreWithCodexCache(extraOpts.codexCache, renderSelected);
        else renderSelected();
      }
    };
    const initialDetail = buildDetail(selected);
    const { readerEl } = mountWorkbenchSplitPanes(shell, c, { entryKey: initialDetail.entryId, readerHtml: initialDetail.html, dirCfg: dirConfig });
    bindDetail(readerEl, initialDetail);
  }

  return {
    id: 'material',
    label: '材料',
    title: '材料图鉴',
    order: 40,
    isVisible: () => true,
    initialState: () => ({ search: '', selectedId: '', filterValues: { status: 'all', category: 'all', grade: 'all' } }),
    onOpenTerm(name, state) {
      if (state) {
        state.selectedId = name;
        state.search = '';
      }
    },
    applySelection(derived, pageState, liveCtx, selectedId) {
      const rows = derived && (derived.entries || derived.list || derived.resources) || [];
      const id = String(selectedId || '');
      const next = rows.find(entry => entry && [creatureResourceEntryId(entry), entry.id, entry.name].some(key => key != null && String(key) === id)) || null;
      if (!next || !pageState) return;
      const canonicalId = creatureResourceEntryId(next);
      if (pageState.selectedId !== canonicalId) creatureResourceClearPeek((liveCtx && liveCtx.UI) || baseCtx.UI, pageState, 'material');
      pageState.selectedId = canonicalId;
    },
    render
  };
}

module.exports = {
  creatureResourceEnsureBags,
  creatureResourceClearPeek,
  creatureResourceEntryId,
  creatureResourceRecordState,
  creatureResourcePeekState,
  creatureResourceReadOccultEnabledFlag,
  creatureResourcePublicSearchText,
  creatureResourceExtractPlantLifeLevels,
  creatureResourceCollectPlants,
  creatureResourceBuildSortMeta,
  creatureResourceBuildDirectoryItem,
  creatureResourceRenderDetail,
  creatureResourceBindDetailActions,
  creatureResourceCreateMaterialCodexPage
};
