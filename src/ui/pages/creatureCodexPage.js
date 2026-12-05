const { esc } = require('../host/domUtils');
const { resolveCodexOwnerDoc } = require('../host/docBridge');
const {
  openAwImageLightbox,
  closeAwImageLightbox,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  readPureChassisGuard,
  confirmCodexReset,
  isCodexCueActive,
  toggleCodexCue,
  askCodexInStory,
  revokeCodexManualEntries,
  openCodexConfirmDialog,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml,
  renderScopedConfirmHtml,
  bindScopedConfirmEvents
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes } = require('../units/directoryTreeUnit');
const { sortCodexDirectoryEntries, resolveCodexDomainSortMode, setCodexDomainSortMode } = require('../units/directorySortUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const {
  renderSegmentedPolicyHtml,
  bindSegmentedPolicyEvents,
  updateWorkbenchFilterBar
} = require('../units/filterToolbarUnit');
const {
  formatCreatureSections,
  formatCodexEntryIdentity,
  resolveCodexEntryPresentation,
  formatCodexMonthsDisplay,
  formatCodexPeriodsDisplay,
  formatCodexBiomesDisplay,
  formatResourceFragmentSections,
  renderCodexDetailCard
} = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');
const { REGION_BY_ID } = require('../../regions');
const { CREATURE_RARITIES, normalizeCreatureRarity } = require('../../creatures');
const { renderUiIcon } = require('../../icons');

const PUBLIC_RESOURCE_FIELDS = ['出现大区', '出现子区', '出现城市/区域', '出现地貌', '时令'];

function formatResourcePublicSeason(raw, entry, pres) {
  const allowedMonths = (pres && pres.allowedMonths) || (entry && entry.allowedMonths) || [];
  const excludedMonths = (pres && pres.excludedMonths) || (entry && entry.excludedMonths) || [];
  if ((Array.isArray(allowedMonths) && allowedMonths.length) || (Array.isArray(excludedMonths) && excludedMonths.length)) {
    return formatCodexMonthsDisplay(allowedMonths, excludedMonths, raw);
  }
  return formatCodexMonthsDisplay([], [], raw);
}

function renderResourceGradePill(idInfo, revealed) {
  const full = String(idInfo?.fullGrade || '');
  const short = String(idInfo?.shortGrade || '');
  const useFull = Boolean(revealed && full && full.length <= 18);
  const label = useFull ? full : short;
  if (!label) return '';
  const title = revealed && full.length > 18 ? ` title="${esc(full)}"` : '';
  return `<span class="aw-tag-pill"${title}>${esc(label)}</span>`;
}

const RESOURCE_ALL_FRAGMENT_KEYS = ['story', 'definition', 'appearance', 'occult', 'harvest', 'links', 'use_0', 'use_1', 'use_2', 'use_3', 'use_4', 'use_5', 'use_6', 'use_7'];

function findMaterial(api, name) {
  const catalog = api?.domains?.getCatalog?.('material');
  return (catalog?.all || catalog?.enabled || []).find(row => row && (row.name === name || row.id === name)) || null;
}

function resourcePublicSearchText(entry, domainHint) {
  const idInfo = formatCodexEntryIdentity(entry, domainHint, false);
  const fields = entry?.fields || {};
  return [
    idInfo.macroCategory,
    idInfo.shortGrade,
    ...PUBLIC_RESOURCE_FIELDS.map(key => fields[key] || '')
  ].filter(Boolean).join(' ');
}

function buildResourcePublicSummaryHtml(entry, resourceRow, isPlant, revealed = false, idInfo = null, pres = null, api = null) {
  const fields = (entry && entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const info = idInfo || formatCodexEntryIdentity(entry, isPlant ? 'plant' : 'material', revealed);
  const metaRows = [];
  for (const key of PUBLIC_RESOURCE_FIELDS) {
    if (key === '时令' && !isPlant && !fields[key] && !(pres?.allowedMonths?.length) && !(pres?.excludedMonths?.length)) continue;
    const val = String(fields[key] || '').trim();
    if ((!val || val === '无') && key !== '时令' && key !== '出现地貌') continue;
    if (key === '时令') {
      const displayVal = formatResourcePublicSeason(val, entry, pres);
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
    ? (resourceRow?.displayName || resourceRow?.name || entry?.name || info.displayTitle)
    : info.displayTitle;
  const isGuaranteedHere = Boolean((pres && pres.guaranteedHere) || (resourceRow && (resourceRow.guaranteedEffective || resourceRow.guaranteed)));
  const isEligibleHere = Boolean((pres && pres.activeHere) || (resourceRow && resourceRow.eligibleHere !== false));
  const admBadge = (pres && pres.admission && pres.admission.badgeText) || '按需唤醒 · 天象伴生';
  const poolLine = isGuaranteedHere
    ? `<div class="aw-creature-pool-summary" data-aw-resource-status="guaranteed">伴生显现中：${esc(displayTarget)}（受当前活跃天象/现象牵引在场显现）</div>`
    : (isEligibleHere
      ? `<div class="aw-creature-pool-summary" data-aw-resource-status="eligible">${esc(admBadge)} · 当前地点与时令适配：${esc(displayTarget)}${resourceRow && resourceRow.multiplier && Number(resourceRow.multiplier) !== 1 ? ` · 环境牵引 ×${esc(String(resourceRow.multiplier))}` : ''}</div>`
      : `<div class="aw-note-muted" style="margin-top:4px" data-aw-resource-status="inactive">${esc(admBadge)} · ${isPlant ? '当前所在地点或时令暂不满足该植物生长条件（对话提及关键词仍可按需唤醒）。' : '当前所在地点暂不满足该材料富集条件（对话提及关键词仍可按需唤醒）。'}</div>`);
  const metaBlock = metaRows.length
    ? `<div class="aw-lore-meta">${metaRows.join('')}</div>`
    : '';
  return `${poolLine}${metaBlock}`;
}

function renderResourceCrossLinkChips(fieldKey, rawVal, attrName = 'data-aw-material-link') {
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

function readOccultEnabledFlag(api) {
  try {
    if (api?.store?.getOccultSystemEnabled) return Boolean(api.store.getOccultSystemEnabled());
    const prefs = api?.store?.getPrefs ? api.store.getPrefs() : null;
    if (prefs && prefs.occultSystemEnabled !== undefined) return Boolean(prefs.occultSystemEnabled);
  } catch (e) { /* ignore */ }
  return true;
}

function extractPlantLifeLevels(entry) {
  if (Array.isArray(entry?.lifeLevels) && entry.lifeLevels.length) {
    return entry.lifeLevels.map(Number).filter(Number.isFinite);
  }
  const gradeStr = String(entry?.grade || entry?.fields?.['品质与层级'] || '');
  const map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6 };
  const matches = [];
  for (const m of gradeStr.matchAll(/第([一二三四五六1-6])层级/g)) {
    if (map[m[1]]) matches.push(map[m[1]]);
  }
  return matches;
}

function createMaterialCodexPage(ctx) {
  const baseCtx = ctx || {};

  function ensureMaterialUiBags(UI, pageState) {
    if (UI) {
      if (!UI.materialManualUnlocked || typeof UI.materialManualUnlocked !== 'object') UI.materialManualUnlocked = {};
      if (!UI.materialManualLights || typeof UI.materialManualLights !== 'object') UI.materialManualLights = {};
      if (!(UI.materialPeekFields instanceof Set)) UI.materialPeekFields = new Set();
    }
    if (pageState && !(pageState.peekFields instanceof Set)) {
      pageState.peekFields = new Set();
    }
  }

  function clearMaterialPeekState(UI, pageState) {
    if (UI) {
      UI.materialPeekEntryId = '';
      UI.materialPeekImageId = '';
      if (UI.materialPeekFields && typeof UI.materialPeekFields.clear === 'function') UI.materialPeekFields.clear();
    }
    if (pageState) {
      pageState.peekEntryId = '';
      pageState.peekImageEntryId = '';
      if (pageState.peekFields && typeof pageState.peekFields.clear === 'function') pageState.peekFields.clear();
    }
  }

  function render(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const opts = c.opts || {};
    const api = opts.api;
    const stateBag = pageState || { search: '', selectedId: '', filterValues: { status: 'all', category: 'all', grade: 'all' } };
    const sortMode = resolveCodexDomainSortMode(UI, 'material', stateBag);
    if (!stateBag.filterValues) stateBag.filterValues = { status: 'all', category: 'all', grade: 'all' };
    ensureMaterialUiBags(UI, stateBag);

    const cat = api?.domains?.getCatalog?.('material');
    const entries = (cat?.enabled || cat?.all || []).filter(entry =>
      entry && entry.role !== 'occultMeta' && entry.role !== 'meta' && entry.subkind !== 'plant' && entry.domain !== 'plant'
    );
    const codex = api?.codex?.getDomainCodex?.('material') || {};
    const naturalSeen = new Set([...(codex.seen || []), ...Object.keys(codex.unlocked || {})]);
    const manualUnlocked = UI.materialManualUnlocked || {};
    const manualLights = UI.materialManualLights || {};
    const isMaterialKnown = entry => {
      if (!entry) return false;
      const eid = entry.id || entry.name;
      return Boolean(
        naturalSeen.has(eid)
        || naturalSeen.has(entry.name)
        || manualUnlocked[eid]
        || manualUnlocked[entry.name]
        || Object.keys(manualLights[eid] || {}).length > 0
      );
    };

    const state = api?.domains?.getEvaluatedState?.('material') || {};
    const resources = [...(state.materials || []), ...(state.rows || []).filter(row => row && (!row.domain || row.domain === 'material'))];
    const resourceMap = new Map(resources.map(row => [row.name || row.entry?.name || row.id, row]));

    const q = String(stateBag.search || '').trim().toLowerCase();
    const status = stateBag.filterValues.status || 'all';
    const categoryFilter = stateBag.filterValues.category || 'all';
    const gradeFilter = stateBag.filterValues.grade || 'all';

    const categories = [...new Set(entries.map(entry => formatCodexEntryIdentity(entry, 'material', false).macroCategory).filter(Boolean))];
    const grades = [...new Set(entries.map(entry => formatCodexEntryIdentity(entry, 'material', false).shortGrade || entry.grade || entry.fields?.['品质与层级']).filter(Boolean))];
    const terms = q.split(/\s+/).filter(Boolean);

    const listSource = entries.filter(entry => {
      const unlocked = isMaterialKnown(entry);
      const idInfo = formatCodexEntryIdentity(entry, 'material', unlocked || Boolean(stateBag.browseAll));
      if (status === 'seen' && !unlocked) return false;
      if (status === 'locked' && unlocked) return false;
      if (status === 'here' && !resourceMap.has(entry.name)) return false;
      if (categoryFilter !== 'all' && idInfo.macroCategory !== categoryFilter) return false;
      const entryGrade = idInfo.shortGrade || entry.grade || entry.fields?.['品质与层级'] || '';
      if (gradeFilter !== 'all' && entryGrade !== gradeFilter && (entry.grade || entry.fields?.['品质与层级']) !== gradeFilter) return false;
      if (!terms.length) return true;
      const hay = (unlocked || stateBag.browseAll)
        ? `${entry.name} ${idInfo.fullClassification} ${entry.summary || ''} ${entry.body || ''} ${resourcePublicSearchText(entry, 'material')}`
        : `${resourcePublicSearchText(entry, 'material')} ${entry.id || ''}`;
      return terms.every(term => hay.toLowerCase().includes(term));
    });
    const list = sortCodexDirectoryEntries(listSource, {
      mode: sortMode,
      extractMeta: (entry, catalogIndex) => {
        const eid = entry.id || entry.name;
        const known = isMaterialKnown(entry);
        const resource = resourceMap.get(entry.name);
        const peekFields = UI.materialPeekFields instanceof Set ? UI.materialPeekFields : stateBag.peekFields;
        const peeked = !known && (stateBag.peekEntryId === eid || UI.materialPeekEntryId === eid) && (peekFields?.has?.('__all__') || peekFields?.has?.('__title__'));
        const revealed = Boolean(known || stateBag.browseAll || peeked);
        const weight = Number(resource?.weight);
        const totalWeight = Number(resource?.totalWeight);
        const probability = Number(resource?.probability);
        const probFrac = Number.isFinite(weight) && weight > 0
          ? weight / Math.max(weight, Number.isFinite(totalWeight) && totalWeight > 0 ? totalWeight : 1)
          : (Number.isFinite(probability) ? probability : 0);
        return {
          pinTop: Boolean(resource?.guaranteedEffective),
          inHerePool: Boolean(resource && (probFrac > 0 || resource.guaranteedEffective)),
          probFrac,
          isRevealed: revealed,
          isCollected: known,
          publicTitle: revealed ? String(entry.name || entry.id || '') : '',
          macroCategory: formatCodexEntryIdentity(entry, 'material', false).macroCategory,
          catalogIndex
        };
      }
    });

    const selected = list.find(entry => entry.id === stateBag.selectedId || entry.name === stateBag.selectedId) || list[0] || null;
    const selectedId = selected ? (selected.id || selected.name) : '';
    if (selected) {
      if (stateBag.selectedId !== selectedId && stateBag.peekEntryId && stateBag.peekEntryId !== selectedId) {
        clearMaterialPeekState(UI, stateBag);
      }
      stateBag.selectedId = selectedId;
    }

    const activePeekFields = UI.materialPeekFields instanceof Set ? UI.materialPeekFields : stateBag.peekFields;
    const isTargetPeek = Boolean(selected && (stateBag.peekEntryId === selectedId || UI.materialPeekEntryId === selectedId));
    if (!isTargetPeek && activePeekFields.size > 0) {
      activePeekFields.clear();
    }

    const isNatural = Boolean(selected && (naturalSeen.has(selectedId) || naturalSeen.has(selected.name)));
    const isManualEntry = Boolean(selected && (manualUnlocked[selectedId] || manualUnlocked[selected.name] || Object.keys(manualLights[selectedId] || {}).length > 0));
    const unlocked = Boolean(isNatural || isManualEntry);
    const isFullPeeked = Boolean(selected && !unlocked && isTargetPeek && activePeekFields.has('__all__'));
    const hasPartialPeek = Boolean(selected && !unlocked && isTargetPeek && activePeekFields.size > 0 && !isFullPeeked);
    const isImagePeekedSel = Boolean(selected && (UI.materialPeekImageId === selectedId || stateBag.peekImageEntryId === selectedId || isFullPeeked));
    const cueActive = Boolean(selected && isCodexCueActive(opts, 'material', selectedId));
    const pureChassis = readPureChassisGuard(opts);
    const occultEnabled = readOccultEnabledFlag(api);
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
      force: Boolean(extraOpts?.domainChanged),
      sharedActions: true,
      closeAriaLabel: '关闭材料图鉴',
      titleHtml: `<div class="aw-card-title">阿斯塔利亚世界 <span class="aw-note-muted">材料图鉴</span> <span class="aw-tag-pill">已收录 ${collectedCount}/${entries.length}</span></div>`,
      pageActionsHtml: `<button type="button" class="aw-chip" data-aw-material-reset="1">全部重置</button>`,
      browseToggle: {
        pressed: Boolean(stateBag.browseAll),
        dataAttribute: 'data-aw-material-browse="1"',
        onToggle: () => {
          stateBag.browseAll = !stateBag.browseAll;
          clearMaterialPeekState(UI, stateBag);
          rerender();
        }
      },
      onRender: rerender
    });
    if (header && shell.headDiv) {
      const resetAllBtn = shell.headDiv.querySelector('[data-aw-material-reset]');
      if (resetAllBtn) {
        resetAllBtn.onclick = ev => {
          ev?.stopPropagation?.();
          if (!confirmCodexReset(UI, '重置材料图鉴的手动补录、临时偷看与单次投递？自然收录记录会保留。')) return;
          revokeCodexManualEntries(UI, opts, 'material');
          clearMaterialPeekState(UI, stateBag);
          stateBag.browseAll = false;
          setCodexDomainSortMode(UI, 'material', 'prob_desc', stateBag);
          for (const cue of api?.injection?.getNextTurnCues?.() || []) {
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
      force: Boolean(extraOpts?.domainChanged),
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
        {
          type: 'select',
          key: 'category',
          label: '分类',
          attrName: 'data-aw-material-filter',
          value: categoryFilter,
          options: [['all', '全部'], ...categories.map(v => [v, v])]
        },
        {
          type: 'select',
          key: 'grade',
          label: '品质',
          attrName: 'data-aw-material-filter',
          value: gradeFilter,
          options: [['all', '全部'], ...grades.map(v => [v, v])]
        }
      ],
      handlers: {
        chipAttr: 'data-aw-material-status',
        selectAttr: 'data-aw-material-filter',
        onChipClick: id => {
          stateBag.filterValues.status = id;
          clearMaterialPeekState(UI, stateBag);
          rerender();
        },
        onSelectChange: (key, value) => {
          stateBag.filterValues[key] = value;
          clearMaterialPeekState(UI, stateBag);
          rerender();
        }
      }
    });

    const items = list.map(entry => {
      const eid = entry.id || entry.name;
      const known = isMaterialKnown(entry);
      const resource = resourceMap.get(entry.name);
      const entryPres = resolveCodexEntryPresentation(api, 'material', entry);
      const entryPeeked = !known && (stateBag.peekEntryId === eid || UI.materialPeekEntryId === eid) && (activePeekFields.has('__all__') || activePeekFields.has('__title__'));
      const revealed = Boolean(known || stateBag.browseAll || entryPeeked);
      const idInfo = formatCodexEntryIdentity(entry, 'material', revealed);
      const isGuaranteed = Boolean((entryPres && entryPres.guaranteedHere) || (resource && (resource.guaranteedEffective || resource.guaranteed)));
      const isEligible = Boolean((entryPres && entryPres.activeHere) || (resource && resource.eligibleHere !== false));
      const badgeLabel = isGuaranteed
        ? '伴生显现中'
        : (isEligible ? '按需唤醒 · 本区适配' : ((entryPres?.admission && entryPres.admission.badgeText) || '按需唤醒 · 天象伴生'));
      const badge = `<span class="aw-tag-pill" data-aw-admission-badge="${isGuaranteed ? 'guaranteed' : 'impact_only'}">${esc(badgeLabel)}</span>`;
      return {
        id: eid,
        title: idInfo.displayTitle,
        subtitle: idInfo.buildSubtitle({ fallbackTail: '物产素材' }),
        locked: !revealed,
        iconHtml: renderUiIcon('material_crystal', 15),
        badgeHtml: badge,
        pickAttrName: 'data-aw-material-pick',
        pickAttrValue: eid,
        active: selectedId === eid
      };
    });

    let readerHtml = '<div class="aw-note-muted">点击左侧材料查看详情。</div>';
    if (selected) {
      const isTitlePeeked = Boolean(!unlocked && isTargetPeek && (activePeekFields.has('__title__') || isFullPeeked));
      const showTrueTitle = Boolean(unlocked || stateBag.browseAll || isTitlePeeked);
      const revealAll = Boolean(unlocked || stateBag.browseAll || isFullPeeked);
      const showTrueVisual = Boolean(unlocked || stateBag.browseAll);
      const idInfo = formatCodexEntryIdentity(selected, 'material', showTrueTitle);
      const resource = resourceMap.get(selected.name);
      const selectedPres = resolveCodexEntryPresentation(api, 'material', selected);
      const isGuaranteedSel = Boolean((selectedPres && selectedPres.guaranteedHere) || (resource && (resource.guaranteedEffective || resource.guaranteed)));

      let titleHtml;
      if (unlocked || stateBag.browseAll) {
        titleHtml = `<div class="aw-card-title" data-aw-material-title="unlocked">${renderUiIcon('material_crystal', 18)}<span>${esc(selected.name)}</span></div>`;
      } else if (isTitlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-material-title="peek">${renderUiIcon('material_crystal', 18)}<button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-material-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" title="仅临时偷看 · 点击盖回遮罩">${esc(selected.name)}</button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title">${renderUiIcon('material_crystal', 18)}<button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-material-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="${esc(idInfo.maskedTitle)}" title="点击临时翻开真名偷看一眼"><span class="aw-creature-mask" aria-hidden="true"></span></button><span>${esc(idInfo.displayTitle)}</span></div>`;
      }

      const editBtnHtml = renderEditEntryBtnHtml(c, { domain: 'material', entryId: selectedId, entry: selected });
      const admPillHtml = isGuaranteedSel
        ? '<span class="aw-tag-pill" data-aw-admission-badge="guaranteed">伴生显现中</span>'
        : `<span class="aw-tag-pill" data-aw-admission-badge="impact_only">${esc((selectedPres?.admission && selectedPres.admission.badgeText) || '按需唤醒 · 天象伴生')}</span>`;
      const tagPillsHtml = `<span class="aw-tag-pill">${esc(revealAll ? idInfo.fullClassification : idInfo.macroCategory)}</span>`
        + renderResourceGradePill(idInfo, revealAll)
        + `<span class="aw-tag-pill">${unlocked ? '已收录' : '未收录'}</span>`
        + admPillHtml;
      const maskActionsHtml = (!unlocked && !stateBag.browseAll)
        ? renderEntryMaskDualActionsHtml({
          pureChassis,
          peekActive: isFullPeeked,
          peekExtraAttr: 'data-aw-material-peek="1"',
          askExtraAttr: 'data-aw-material-ask="1"'
        })
        : '';
      const cueBtnHtml = `<button type="button" class="aw-chip ${cueActive ? 'aw-chip--on' : ''}" data-aw-material-cue="1" data-aw-codex-share-story="1"${pureChassis ? ' disabled aria-disabled="true"' : ''}>${cueActive ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;

      const hasPoolApi = Boolean(api?.pool?.getItemPolicy || api?.pool?.setItemMode);
      const pol = (hasPoolApi && api?.pool?.getItemPolicy)
        ? api.pool.getItemPolicy('material', selectedId)
        : { mode: 'normal', muted: false };
      const canResetEntry = Boolean(isManualEntry || isFullPeeked || hasPartialPeek || isImagePeekedSel);
      const resetBtnHtml = `<button type="button" class="aw-seg-btn" data-aw-material-fragment-reset="entry" data-aw-codex-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${canResetEntry ? '清除本条目手动补录与临时偷看' : '当前条目尚无手动补录或临时偷看记录可重置'}">重置</button>`;
      const policyBarHtml = renderSegmentedPolicyHtml({
        mode: pol.mode || 'normal',
        muted: Boolean(pol.muted),
        modeAttr: 'data-aw-material-policy-mode',
        muteAttr: 'data-aw-material-policy-mute',
        allowDown: Boolean(api?.pool?.setItemMode),
        allowNormal: Boolean(api?.pool?.setItemMode),
        allowUp: Boolean(api?.pool?.setItemMode),
        allowMute: Boolean(api?.pool?.toggleItemMuted),
        ariaLabel: showTrueTitle ? `材料权重控制：${selected.name}` : '未知材料权重控制',
        extraHtml: resetBtnHtml
      });

      const peekBannerHtml = (!unlocked && !stateBag.browseAll && (isFullPeeked || hasPartialPeek))
        ? renderEntryPeekBannerHtml({ pureChassis })
        : '';
      const imgUrl = selected.imageUrl || (Array.isArray(selected.imageUrls) && selected.imageUrls[0]) || '';
      const illustrationHtml = imgUrl
        ? renderCodexIllustrationHtml({
          imageUrl: imgUrl,
          title: selected.name,
          maskedTitle: idInfo.maskedTitle,
          concealed: !showTrueVisual,
          isPeekedImage: isImagePeekedSel,
          nameRevealed: showTrueTitle,
          wrapAttrs: 'data-aw-material-img-wrap="1"'
        })
        : '';
      const summaryHtml = buildResourcePublicSummaryHtml(selected, resource, false, showTrueTitle, idInfo, selectedPres, api);
      const dossierHtml = formatResourceFragmentSections(selected, UI.codexTheme || 'journal', {
        mode: 'peek',
        canReveal: !unlocked && !stateBag.browseAll,
        manual: manualLights[selectedId] || {},
        encounter: isNatural,
        peek: isTargetPeek ? activePeekFields : new Set(),
        browseAll: Boolean(unlocked || stateBag.browseAll || isFullPeeked),
        occultEnabled,
        occultProperty: selectedPres ? selectedPres.occultProperty : undefined,
        renderLinkChip: (fk, val) => renderResourceCrossLinkChips(fk, val, 'data-aw-material-link')
      });

      readerHtml = renderCodexDetailCard({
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
        hookSpec: (isNatural && !isManualEntry)
          ? { mode: 'hidden' }
          : {
            mode: isManualEntry ? 'manual_recorded' : 'explore',
            title: isManualEntry ? '收录提示' : '探索提示',
            text: isManualEntry
              ? '本条目为手动补录，未向故事正文投递任何内容；可随时撤回补录。'
              : '在对应产地与环境条件下探索采集即可自然收录。顶部「告诉正文」只投递下一轮线索，可随时撤回；下方补录只改变本条目收录状态。',
            manualBtnLabel: isManualEntry ? '撤回手动补录' : '手动补录图鉴',
            manualBtnAttrs: 'data-aw-material-manual-record="1"'
          }
      });
    }

    const eligibleMatCount = Number.isFinite(Number(state?.eligibleCounts?.material))
      ? Number(state.eligibleCounts.material)
      : resources.length;
    const guaranteedMatCount = Array.isArray(state?.guaranteedRefs)
      ? state.guaranteedRefs.filter(r => String(r).startsWith('material:') && !String(r).startsWith('material:plant:')).length
      : resources.filter(r => r && (r.guaranteedEffective || r.guaranteed)).length;
    const { readerEl } = mountWorkbenchSplitPanes(shell, c, {
      entryKey: selectedId,
      readerHtml,
      dirCfg: {
        items,
        headerSlotHtml: `<div class="aw-creature-pool-summary">按需唤醒 · 天象伴生 · 本区适配数量：${eligibleMatCount}（当前伴生必现：${guaranteedMatCount}）</div>`,
        pickAttrName: 'data-aw-material-pick',
        emptyText: entries.length === 0 ? '未检测到已启用的《世界材料拓展》词条。' : '当前筛选条件下暂无匹配材料。',
        onSelect: id => {
          if (id !== stateBag.selectedId) clearMaterialPeekState(UI, stateBag);
          stateBag.selectedId = id;
          rerender();
        }
      }
    });

    const selectedEntry = selected;
    if (!selectedEntry) return;
    const bindOnce = (selector, handler) => {
      const button = readerEl.querySelector(selector);
      if (button) button.onclick = handler;
    };

    bindOnce('[data-aw-material-cue]', ev => {
      ev?.stopPropagation?.();
      const queue = () => {
        try { toggleCodexCue(UI, opts, 'material', selectedId, undefined, selectedEntry); }
        catch (error) { opts?.onWarn?.(error); }
        rerender();
      };
      if (!unlocked && !cueActive) {
        openCodexConfirmDialog(UI, {
          message: '这条材料线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
          acceptLabel: '排入下轮正文',
          cancelLabel: '取消',
          onAccept: queue
        });
        return;
      }
      queue();
    });

    bindOnce('[data-aw-codex-peek-entry="1"]', ev => {
      ev?.stopPropagation?.();
      stateBag.peekEntryId = selectedId;
      UI.materialPeekEntryId = selectedId;
      activePeekFields.add('__all__');
      activePeekFields.add('__title__');
      RESOURCE_ALL_FRAGMENT_KEYS.forEach(k => activePeekFields.add(k));
      if (selectedEntry.imageUrl || selectedEntry.imageUrls?.length) {
        UI.materialPeekImageId = selectedId;
        stateBag.peekImageEntryId = selectedId;
      }
      rerender();
    });

    bindOnce('[data-aw-codex-rehide-entry="1"]', ev => {
      ev?.stopPropagation?.();
      clearMaterialPeekState(UI, stateBag);
      rerender();
    });

    bindOnce('[data-aw-material-title-mask="1"]', ev => {
      ev?.stopPropagation?.();
      stateBag.peekEntryId = selectedId;
      UI.materialPeekEntryId = selectedId;
      if (activePeekFields.has('__title__')) activePeekFields.delete('__title__');
      else activePeekFields.add('__title__');
      rerender();
    });

    readerEl.querySelectorAll('[data-aw-codex-fragment]').forEach(btn => {
      if (String(btn.tagName || '').toLowerCase() !== 'button') return;
      btn.onclick = ev => {
        ev?.stopPropagation?.();
        const key = btn.getAttribute('data-aw-codex-fragment');
        if (!key) return;
        stateBag.peekEntryId = selectedId;
        UI.materialPeekEntryId = selectedId;
        if (activePeekFields.has('__all__')) {
          activePeekFields.delete('__all__');
          RESOURCE_ALL_FRAGMENT_KEYS.forEach(k => { if (k !== key) activePeekFields.add(k); });
        } else if (activePeekFields.has(key)) {
          activePeekFields.delete(key);
        } else {
          activePeekFields.add(key);
        }
        rerender();
      };
    });

    bindOnce('[data-aw-codex-ask-story="1"]', ev => {
      ev?.stopPropagation?.();
      try {
        askCodexInStory(UI, opts, { domain: 'material', id: selectedId, entry: selectedEntry, name: selectedEntry.name });
      } catch (error) { opts?.onWarn?.(error); }
    });

    bindOnce('[data-aw-material-manual-record="1"]', ev => {
      ev?.stopPropagation?.();
      if (isManualEntry) {
        revokeCodexManualEntries(UI, opts, 'material', selectedId);
        if (selectedEntry.name) revokeCodexManualEntries(UI, opts, 'material', selectedEntry.name);
        rerender();
        return;
      }
      openCodexConfirmDialog(UI, {
        message: '将该材料手动标记为“已收录”？（适合旧档迁移或剧情已采集但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
        acceptLabel: '确认补录',
        cancelLabel: '取消',
        onAccept: () => {
          if (!UI.materialManualUnlocked) UI.materialManualUnlocked = {};
          UI.materialManualUnlocked[selectedId] = { firstAt: '手动补录' };
          clearMaterialPeekState(UI, stateBag);
          rerender();
        }
      });
    });

    bindOnce('[data-aw-material-fragment-reset="entry"]', ev => {
      ev?.stopPropagation?.();
      revokeCodexManualEntries(UI, opts, 'material', selectedId);
      clearMaterialPeekState(UI, stateBag);
      rerender();
    });

    bindSegmentedPolicyEvents(readerEl, {
      modeAttr: 'data-aw-material-policy-mode',
      muteAttr: 'data-aw-material-policy-mute',
      onModeChange: mode => {
        if (api?.pool?.setItemMode) api.pool.setItemMode('material', selectedId, mode);
        rerender();
      },
      onMuteToggle: () => {
        if (api?.pool?.toggleItemMuted) api.pool.toggleItemMuted('material', selectedId);
        rerender();
      }
    });

    readerEl.querySelectorAll('[data-aw-material-link], [data-aw-lore-link]').forEach(button => {
      button.onclick = ev => {
        ev?.stopPropagation?.();
        const term = button.getAttribute('data-aw-material-link') || button.getAttribute('data-aw-lore-link');
        if (!term) return;
        const target = findMaterial(api, term);
        c.onDomainSwitch?.(target ? 'material' : 'creature');
        c.openCodexForTerm?.(term, target ? 'material' : 'creature');
      };
    });

    bindDetailEditEntryAction(readerEl, c, { domain: 'material', entry: selectedEntry, entryId: selectedId, onRender: rerender });
    const imgUrl = selectedEntry.imageUrl || (Array.isArray(selectedEntry.imageUrls) && selectedEntry.imageUrls[0]) || '';
    if (imgUrl) {
      const idInfo = formatCodexEntryIdentity(selectedEntry, 'material', Boolean(unlocked || stateBag.browseAll));
      bindCodexIllustrationEvents(readerEl, {
        doc: resolveCodexOwnerDoc(c.host, UI) || readerEl.ownerDocument,
        imageUrl: imgUrl,
        title: selectedEntry.name,
        maskedTitle: idInfo.maskedTitle,
        concealed: !(unlocked || stateBag.browseAll || isFullPeeked),
        nameRevealed: Boolean(unlocked || stateBag.browseAll || isFullPeeked),
        themeSourceEl: UI.codexModal,
        onToggleImagePeek: next => {
          UI.materialPeekImageId = next ? selectedId : '';
          stateBag.peekImageEntryId = next ? selectedId : '';
          rerender();
        }
      });
    }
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
    render
  };
}

function createCreatureCodexPage(ctx) {
  const baseCtx = ctx || {};

  function formatEncounterPercent(fraction) {
    const pct = fraction * 100;
    return `${pct > 0 && pct < 0.01 ? '<0.01' : Number(pct.toFixed(2))}%`;
  }

  function creatureProbabilityLabel(row) {
    if (!Number.isFinite(row?.probability)) return '本区概率待演算';
    return `本区概率 ${formatEncounterPercent(row.probability)}`;
  }

  function creaturePoolExplanation(enabled, pool, hasEntries, activeSubkind, plantResourcesCount, plantEntriesCount, guaranteedPlantCount = 0) {
    if (activeSubkind === 'plant') {
      if (!plantEntriesCount) return '未检测到《世界植物拓展》 · 随机池数量: 0';
      return `按需唤醒 · 天象伴生 · 本区适配植物: ${plantResourcesCount}（当前伴生必现: ${guaranteedPlantCount}）`;
    }
    if (hasEntries === false && !plantEntriesCount) return '未检测到《魔物世界书》 · 随机池数量: 0';
    if (!enabled) return '生物生态暂未开启 · 随机池数量: 0';
    if (!pool) return '遭遇总概率待演算';
    const { poolGateMode, poolGatePct, passCount } = pool;
    const plantSuffix = activeSubkind === 'all' && plantEntriesCount > 0 ? ` · 本区适配植物: ${plantResourcesCount}` : '';
    if (poolGateMode === 'sanctuary') return `遭遇总概率 0% · 结界庇护（魔物不刷新）${plantSuffix}`;
    return `遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}${passCount ? '（以下按概率抽取）' : ''}${plantSuffix}`;
  }

  function renderCreatureImageHtml(entry, concealed, isPeekedImage, nameRevealed, maskedTitleText) {
    const imgUrl = entry && (entry.imageUrl || (Array.isArray(entry.imageUrls) && entry.imageUrls[0]));
    if (!imgUrl) return '';
    return renderCodexIllustrationHtml({
      imageUrl: imgUrl,
      title: entry.name,
      maskedTitle: maskedTitleText || `未知${entry.category || ''}生灵 · 临时偷看原图`,
      concealed,
      isPeekedImage,
      nameRevealed: Boolean(!concealed || nameRevealed),
      containMode: true,
      legacyZoomAttr: 'data-aw-creature-image-zoom',
      wrapAttrs: 'data-aw-creature-image="1"'
    });
  }

  function bindCreatureImageEl(container, entry, doc, subtitle, optsSpec) {
    const imgUrl = entry && (entry.imageUrl || (Array.isArray(entry.imageUrls) && entry.imageUrls[0]));
    if (!container || !imgUrl) return;
    const o = (typeof optsSpec === 'function') ? { onLightbox: optsSpec } : (optsSpec || {});
    const targetId = entry.codexId || entry.id || entry.name;
    bindCodexIllustrationEvents(container, {
      doc,
      imageUrl: imgUrl,
      title: entry.name,
      maskedTitle: o.maskedTitle || `未知${entry.category || ''}生灵 · 临时偷看原图`,
      subtitle,
      concealed: Boolean(o.concealed),
      nameRevealed: Boolean(o.nameRevealed),
      themeSourceEl: o.themeSourceEl || null,
      onToggleImagePeek: o.onToggleImagePeek,
      onOpenLightbox: lb => {
        lb?.setAttribute?.('data-aw-creature-lightbox', targetId);
        if (typeof o.onLightbox === 'function') o.onLightbox(lb);
      },
      onCloseLightbox: o.onCloseLightbox
    });
  }

  function formatCreatureRadar(row, open, theme) {
    if (!row) return '';
    const { tips, gates, poolGatePct, passCount } = row;
    const { regionName } = row.environment;
    const probPct = formatEncounterPercent(row.probability);
    const blockedGates = gates.filter(gate => !gate.ok).map(gate => gate.label);
    const reason = row.poolBlock || (blockedGates.length ? `${blockedGates.join('、')}未放行` : '当前环境安宁 · 本区静默');
    const formula = row.weight > 0 && row.totalWeight > 0
      ? `P = ${probPct}（遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}）`
      : `P = 0%（${reason}）`;

    const buildDim = (key, label) => {
      const { current, min, max, ok } = row.axes[key];
      return {
        label,
        current,
        min,
        max,
        reference: (min + max) / 2,
        ok,
        status: `${min}–${max} ${ok ? '✓' : '△'}`
      };
    };

    return renderNDimViewHtml({
      renderer: 'polygon-radar',
      theme: theme || 'journal',
      panelAttrs: 'data-aw-creature-radar-panel="1"',
      toggle: {
        attr: 'data-aw-creature-radar-toggle="1"',
        expanded: Boolean(open),
        labelHtml: `<b>◎ 生物雷达</b> · ${esc(regionName)} · 本项 ${esc(probPct)}`,
        hintText: open ? '收起雷达 ▾' : '展开三维演算 ▸'
      },
      dimensions: [
        buildDim('safety', '环境安全'),
        buildDim('mana', '魔力浓度'),
        buildDim('intensity', '气候烈度')
      ],
      vertexOrder: [0, 2, 1],
      rowOrder: [0, 1, 2],
      labelCoords: [
        { x: 62, y: 13, anchor: 'middle' },
        { x: 123, y: 96, anchor: 'end' },
        { x: 1, y: 96, anchor: 'start' }
      ],
      gates,
      colorGates: true,
      formula,
      tipsTitle: '如何提高遇见概率',
      tips
    });
  }

  function clearCreaturePeek(UI) {
    if (!UI) return;
    if (UI.creatureCodex) {
      UI.creatureCodex.peekEntry = '';
      UI.creatureCodex.peekImageId = '';
      if (UI.creatureCodex.peekFields && typeof UI.creatureCodex.peekFields.clear === 'function') {
        UI.creatureCodex.peekFields.clear();
      }
    }
    UI.plantPeekEntryId = '';
    UI.plantPeekImageId = '';
    if (UI.plantPeekFields && typeof UI.plantPeekFields.clear === 'function') {
      UI.plantPeekFields.clear();
    }
  }

  function dismissCreatureFragmentConfirm(UI) {
    if (!UI || !UI.creatureCodex) return;
    UI.creatureCodex.confirmDialog?.remove?.();
    UI.creatureCodex.confirmDialog = null;
  }

  function revalidateCreatureCodexLightbox(UI, state, close = false) {
    const view = UI && UI.creatureCodex;
    const image = view && view.lightbox;
    if (!image) return;
    const canKeep = !close
      && (state?.chatRevision || 0) === image.chatRevision
      && Boolean(
        state?.unlocked?.[image.id]
        || UI?.plantManualUnlocked?.[image.id]
        || view.browseAll
        || view.peekImageId === image.id
        || UI?.plantPeekImageId === image.id
      );
    if (!canKeep) {
      const lightboxDoc = image.element?.ownerDocument || UI?.codexModal?.ownerDocument || UI?.hostDoc || UI?.doc;
      if (lightboxDoc) {
        closeAwImageLightbox(lightboxDoc);
      } else if (image.element && image.element.getAttribute && image.element.getAttribute('data-aw-creature-lightbox') === image.id) {
        image.element.style.display = 'none';
        image.element.innerHTML = '';
        image.element.removeAttribute?.('data-aw-creature-lightbox');
      }
      view.lightbox = null;
    }
  }

  function openCreatureConfirmDialog(UI, { message, acceptLabel, onAccept, focusSelector }) {
    if (!UI || !UI.creatureCodex || UI.creatureCodex.confirmDialog || !UI.codexModal) return;
    const doc = UI.codexModal.ownerDocument || UI.doc;
    if (!doc) return;
    const hostDiv = doc.createElement('div');
    hostDiv.style.display = 'contents';
    hostDiv.innerHTML = renderScopedConfirmHtml(
      { message, acceptLabel, cancelLabel: '取消' },
      {
        id: '__aw_creature_confirm__',
        messageId: '__aw_creature_confirm_message__',
        overlayAttr: 'data-aw-creature-confirm-overlay',
        actionAttr: 'data-aw-creature-fragment-confirm',
        cancelValue: 'cancel',
        okValue: 'accept'
      }
    );
    const overlay = hostDiv.firstElementChild || hostDiv;
    const cancel = () => {
      dismissCreatureFragmentConfirm(UI);
      if (focusSelector) UI.codexModal?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
    };
    bindScopedConfirmEvents(overlay, { onAccept }, {
      actionAttr: 'data-aw-creature-fragment-confirm',
      cancelValue: 'cancel',
      okValue: 'accept',
      onCancel: cancel,
      onAccept: () => {
        dismissCreatureFragmentConfirm(UI);
        if (typeof onAccept === 'function') onAccept();
      }
    });
    UI.creatureCodex.confirmDialog = overlay;
    UI.codexModal.appendChild(overlay);
    overlay.querySelector('[data-aw-creature-fragment-confirm="cancel"]')?.focus?.({ preventScroll: true });
  }

  function collectCreatureUnifiedPool(c, state) {
    const api = c?.opts?.api;
    const monsters = (state.entries || []).filter(entry => entry && (entry.subdomain === 'monster' || (!entry.subdomain && !entry.subkind && entry.codexId)));
    const creatureCat = api?.domains?.getCatalog?.('creature') || {};
    const materialCat = api?.domains?.getCatalog?.('material') || {};
    const materialState = api?.domains?.getEvaluatedState?.('material') || {};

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
      if (!isPlant) continue;
      if (entry.role && entry.role !== 'entry') continue;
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
    const plantResourceMap = new Map(plantResourceRows.map(r => [r.name || r.displayName || r.entry?.name || r.entryId || r.id, r]));

    return {
      monsters,
      plants,
      plantResourceRows,
      plantResourceMap,
      monsterCount: monsters.length,
      plantCount: plants.length,
      totalCount: monsters.length + plants.length
    };
  }

  function renderCreatureCodexPage(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    if (!UI.creatureCodex) {
      UI.creatureCodex = {
        subkind: 'all', category: 'all', level: 'all', status: 'all', rarity: 'all',
        search: '', selected: '', browseAll: false, radarOpen: false,
        chatRevision: 0, peekEntry: '', peekFields: new Set(), confirmDialog: null, lightbox: null, pending: false
      };
    }
    if (!(UI.creatureCodex.peekFields instanceof Set)) UI.creatureCodex.peekFields = new Set();
    if (!UI.plantManualUnlocked || typeof UI.plantManualUnlocked !== 'object') UI.plantManualUnlocked = {};
    if (!UI.plantManualLights || typeof UI.plantManualLights !== 'object') UI.plantManualLights = {};
    if (!(UI.plantPeekFields instanceof Set)) UI.plantPeekFields = new Set();

    const opts = c.opts || {};
    const api = opts.api;
    const readCreatureState = () => {
      const evalState = api?.domains?.getEvaluatedState ? api.domains.getEvaluatedState('creature') : null;
      const codexState = api?.codex?.getDomainCodex ? api.codex.getDomainCodex('creature') : null;
      if (evalState || codexState) {
        const merged = Object.assign({}, evalState || {}, codexState || {});
        merged.unlocked = Object.assign({}, evalState?.unlocked || {}, codexState?.unlocked || {});
        merged.fragmentLights = Object.assign({}, evalState?.fragmentLights || {}, codexState?.fragmentLights || {});
        return merged;
      }
      return (typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null) || {};
    };
    const state = (extraOpts && extraOpts.creatureState && Object.keys(extraOpts.creatureState).length)
      ? extraOpts.creatureState
      : readCreatureState();
    const domainChanged = Boolean(extraOpts && extraOpts.domainChanged);

    const triggerRender = (force = true) => {
      if (typeof c.savePrefs === 'function') c.savePrefs();
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
      else if (typeof c.requestRender === 'function') c.requestRender(force);
    };

    const { headDiv, filterBtnsSpan, bodyDiv } = shell;
    const view = UI.creatureCodex;
    const sortMode = resolveCodexDomainSortMode(UI, 'creature', pageState);
    const activeSubkind = (view.subkind === 'monster' || view.subkind === 'plant') ? view.subkind : 'all';
    view.subkind = activeSubkind;

    const poolData = collectCreatureUnifiedPool(c, state);
    const { monsters, plants, plantResourceRows, plantResourceMap, monsterCount, plantCount, totalCount } = poolData;

    const unlocked = state.unlocked || {};
    const materialCodex = api?.codex?.getDomainCodex?.('material') || {};
    const materialUnlocked = materialCodex.unlocked || {};
    const materialLights = materialCodex.fragmentLights || {};
    const materialSeenSet = new Set(Array.isArray(materialCodex.seen) ? materialCodex.seen : []);
    const modes = state.poolModes || {};
    const mutedIds = new Set(state.mutedIds || []);
    const lights = state.fragmentLights || {};
    const pureChassis = readPureChassisGuard(opts);
    const occultEnabled = readOccultEnabledFlag(api);
    const fragmentMode = 'peek';
    const chatRevision = state.chatRevision || 0;
    if (view.chatRevision !== chatRevision) {
      view.chatRevision = chatRevision;
      clearCreaturePeek(UI);
      dismissCreatureFragmentConfirm(UI);
    }

    const isPlantKnown = entry => {
      if (!entry) return false;
      const pid = String(entry.id || entry.codexId || entry.name || '');
      return Boolean(
        unlocked[pid]
        || unlocked[entry.name]
        || materialUnlocked[pid]
        || materialUnlocked[entry.name]
        || materialSeenSet.has(pid)
        || materialSeenSet.has(entry.name)
        || Object.keys(lights[pid] || materialLights[pid] || {}).length > 0
        || UI.plantManualUnlocked[pid]
        || UI.plantManualUnlocked[entry.name]
        || Object.keys(UI.plantManualLights[pid] || {}).length > 0
      );
    };

    const dispatchJournal = api?.codex?.dispatchJournalAction;
    const canReset = Boolean(dispatchJournal || typeof opts.resetCreatureFragments === 'function' || plantCount > 0);
    const canBatchFeed = Boolean((dispatchJournal || typeof opts.batchFeedCreatures === 'function') && activeSubkind !== 'plant');
    const updateFragments = async (action, focusSelector) => {
      if (view.pending || UI.creatureCodex.confirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
      view.pending = true;
      try {
        const res = action();
        if (res && typeof res.then === 'function') await res;
        triggerRender(true);
        if (UI.codexOpen && UI.codexDomain === 'creature' && focusSelector && view.chatRevision === chatRevision) {
          UI.codexModal?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
        }
      } finally {
        view.pending = false;
      }
    };

    const rows = new Map((state.rows || []).filter(r => r && r.entry).map(row => [row.entry.codexId, row]));
    const baseMonsterCategories = ['自然', '元素', '亚龙', '不死', '异种', '魔造', '传说级', '事件总纲'];
    const plantCategories = [...new Set(plants.map(p => formatCodexEntryIdentity(p, 'plant', false).macroCategory).filter(Boolean))];
    const categories = activeSubkind === 'plant'
      ? plantCategories
      : (activeSubkind === 'monster'
        ? baseMonsterCategories
        : [...new Set([...baseMonsterCategories, ...plantCategories])]);

    if (view.category && view.category !== 'all' && !categories.includes(view.category)) {
      view.category = 'all';
    }

    const badge = entry => ({ 传说级: '传说', 事件总纲: '总纲' })[entry.category] || entry.category;
    const hiddenMonster = entry => !unlocked[entry.codexId] && !view.browseAll;
    const monsterPickKeys = new Map(monsters.map((entry, index) => [entry, unlocked[entry.codexId] ? entry.codexId : `unknown-${index}`]));

    const collectedMonsters = monsters.filter(entry => Boolean(unlocked[entry.codexId])).length;
    const collectedPlants = plants.filter(entry => isPlantKnown(entry)).length;
    const headerCollected = activeSubkind === 'plant'
      ? collectedPlants
      : (activeSubkind === 'monster' ? collectedMonsters : (collectedMonsters + collectedPlants));
    const headerTotal = activeSubkind === 'plant'
      ? plantCount
      : (activeSubkind === 'monster' ? monsterCount : totalCount);

    const curRarityFilter = view.rarity || 'all';
    const needle = String(view.search || '').trim().toLowerCase();
    const terms = needle.split(/\s+/).filter(Boolean);

    let unifiedCandidates = [];
    if (activeSubkind === 'all' || activeSubkind === 'monster') {
      for (const entry of monsters) {
        const idInfo = formatCodexEntryIdentity(entry, 'creature', !hiddenMonster(entry) || view.browseAll);
        const entryCat = entry.category || idInfo.macroCategory;
        if (view.category !== 'all' && entryCat !== view.category && idInfo.macroCategory !== view.category) continue;
        if (view.level !== 'all' && !(entry.lifeLevels || []).includes(Number(view.level))) continue;
        if (view.status !== 'all' && Boolean(unlocked[entry.codexId]) !== (view.status === 'unlocked')) continue;
        if (curRarityFilter !== 'all') {
          const entryRarity = (typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(entry.rarityLabel)) || entry.rarityLabel || '';
          if (entryRarity !== curRarityFilter) continue;
        }
        if (terms.length) {
          const light = lights[entry.codexId];
          const visibleFragments = view.browseAll
            ? (entry.fragments || [])
            : unlocked[entry.codexId]
              ? (entry.fragments || []).filter(fragment =>
                Object.hasOwn(light?.manual || {}, fragment.key) || Object.hasOwn(light?.encounter || {}, fragment.key))
              : [];
          const haystack = (hiddenMonster(entry) && !view.browseAll)
            ? `${entryCat} ${idInfo.macroCategory}`
            : [entry.name, entryCat, ...visibleFragments.map(item => `${item.name || ''} ${item.text || ''}`)].join(' ');
          const lower = haystack.toLowerCase();
          if (!terms.every(t => lower.includes(t))) continue;
        }
        const row = rows.get(entry.codexId);
        unifiedCandidates.push({
          kind: 'monster',
          entry,
          itemId: entry.codexId,
          pickKey: monsterPickKeys.get(entry),
          known: Boolean(unlocked[entry.codexId])
        });
      }
    }

    if (activeSubkind === 'all' || activeSubkind === 'plant') {
      for (const entry of plants) {
        const pid = String(entry.id || entry.codexId || entry.name || '');
        const known = isPlantKnown(entry);
        const idInfo = formatCodexEntryIdentity(entry, 'plant', known || view.browseAll);
        if (view.category !== 'all' && idInfo.macroCategory !== view.category) continue;
        if (view.level !== 'all') {
          const levels = extractPlantLifeLevels(entry);
          if (!levels.includes(Number(view.level))) continue;
        }
        if (view.status !== 'all' && known !== (view.status === 'unlocked')) continue;
        if (curRarityFilter !== 'all' && activeSubkind !== 'plant') {
          const entryRarity = (typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(entry.rarityLabel)) || entry.rarityLabel || '';
          if (entryRarity !== curRarityFilter) continue;
        }
        if (terms.length) {
          const hay = (known || view.browseAll)
            ? `${entry.name} ${idInfo.fullClassification} ${entry.body || ''} ${entry.summary || ''} ${resourcePublicSearchText(entry, 'plant')}`
            : resourcePublicSearchText(entry, 'plant');
          const lower = hay.toLowerCase();
          if (!terms.every(t => lower.includes(t))) continue;
        }
        const resRow = plantResourceMap.get(entry.name) || plantResourceMap.get(pid);
        unifiedCandidates.push({
          kind: 'plant',
          entry,
          itemId: pid,
          pickKey: pid,
          known
        });
      }
    }

    unifiedCandidates = sortCodexDirectoryEntries(unifiedCandidates, {
      mode: sortMode,
      extractMeta: (candidate, catalogIndex) => {
        const entry = candidate.entry;
        if (candidate.kind === 'monster') {
          const row = rows.get(entry.codexId);
          const probFrac = Number(row?.probability) || 0;
          const peeked = Boolean(view.browseAll || view.peekEntry === entry.codexId || view.peekEntry === candidate.pickKey);
          const revealed = Boolean(candidate.known || peeked);
          return {
            pinTop: view.selected === entry.codexId || view.selected === candidate.pickKey,
            inHerePool: probFrac > 0,
            probFrac,
            isRevealed: revealed,
            isCollected: candidate.known,
            publicTitle: revealed ? String(entry.name || entry.codexId || '') : '',
            macroCategory: entry.category || formatCodexEntryIdentity(entry, 'creature', false).macroCategory,
            subkindRank: 0,
            catalogIndex
          };
        }
        const pid = String(entry.id || entry.codexId || entry.name || '');
        const resRow = plantResourceMap.get(entry.name) || plantResourceMap.get(pid);
        const weight = Number(resRow?.weight);
        const totalWeight = Number(resRow?.totalWeight);
        const probability = Number(resRow?.probability);
        const probFrac = Number.isFinite(weight) && weight > 0
          ? weight / Math.max(weight, Number.isFinite(totalWeight) && totalWeight > 0 ? totalWeight : 1)
          : (Number.isFinite(probability) ? probability : 0);
        const peeked = UI.plantPeekEntryId === pid;
        const revealed = Boolean(candidate.known || view.browseAll || peeked);
        return {
          pinTop: Boolean(resRow?.guaranteedEffective),
          inHerePool: probFrac > 0 || Boolean(resRow?.guaranteedEffective),
          probFrac,
          isRevealed: revealed,
          isCollected: candidate.known,
          publicTitle: revealed ? String(entry.name || entry.id || '') : '',
          macroCategory: formatCodexEntryIdentity(entry, 'plant', false).macroCategory,
          subkindRank: 1,
          catalogIndex
        };
      }
    });

    const filteredMonsters = unifiedCandidates.filter(cItem => cItem.kind === 'monster').map(cItem => cItem.entry);

    const setupKey = JSON.stringify([
      activeSubkind,
      view.category,
      view.level,
      view.status,
      curRarityFilter,
      view.rarityOpen,
      state.enabled,
      headerCollected,
      headerTotal,
      monsterCount,
      plantCount,
      view.browseAll,
      pureChassis,
      chatRevision,
      unifiedCandidates.length,
      sortMode
    ]);
    const pageActionsHtml = `${canReset ? '<button type="button" class="aw-chip" data-aw-creature-fragment-reset="all" title="清除全部字段点亮与临时偷看；保留遭遇建卡，移除仅手动建卡的条目">全部重置</button>' : ''}`;

    const subtitleSuffix = activeSubkind === 'plant' ? ' · 植物' : (activeSubkind === 'monster' ? ' · 魔物' : '');
    const updatedHead = updateWorkbenchShellHeader(shell, {
      ctx: c,
      domainId: 'creature',
      headKey: setupKey,
      force: domainChanged,
      sharedActions: true,
      closeAriaLabel: '关闭生物图鉴',
      actionsWrapClass: 'aw-creature-fragment-controls',
      isLocked: () => Boolean(UI.creatureCodex && UI.creatureCodex.confirmDialog),
      titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">生物图鉴${subTitleSuffix(subtitleSuffix)}</span> <span class="aw-tag-pill">已收录 ${headerCollected}/${headerTotal}</span>${state.enabled || activeSubkind === 'plant' ? '' : ' <span class="aw-tag-pill">生态已关闭</span>'}</div>`,
      pageActionsHtml,
      browseToggle: {
        pressed: Boolean(view.browseAll),
        dataAttribute: 'data-aw-creature-explore="1"',
        onToggle: () => {
          clearCreaturePeek(UI);
          view.browseAll = !view.browseAll;
          view.search = '';
          triggerRender(true);
          headDiv.querySelector('[data-aw-creature-explore]')?.focus?.({ preventScroll: true });
        }
      },
      onRender: triggerRender
    });

    function subTitleSuffix(s) { return s || ''; }

    if (updatedHead && headDiv) {
      const resetAll = headDiv.querySelector('[data-aw-creature-fragment-reset="all"]');
      if (resetAll) {
        resetAll.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog) return;
          if (!confirmCodexReset(UI, '重置生物图鉴（含魔物与植物）的手动点亮与临时偷看？自然收录记录会保留。')) return;
          setCodexDomainSortMode(UI, 'creature', 'prob_desc', pageState);
          updateFragments(() => {
            clearCreaturePeek(UI);
            revokeCodexManualEntries(UI, opts, 'plant');
            if (dispatchJournal) return dispatchJournal('creature', { op: 'resetAll' });
            if (typeof opts.resetCreatureFragments === 'function') return opts.resetCreatureFragments();
            return undefined;
          }, '[data-aw-creature-fragment-reset="all"]');
        };
      }

    }

    if (renderStudioSubviewIfActive(shell, c, extraOpts)) {
      return;
    }

    const batchDisabled = !canBatchFeed || !filteredMonsters.length;
    const batchTitle = !filteredMonsters.length
      ? '当前筛选条件下暂无可喂给正文的生物条目'
      : '点击后将把当前筛选出的生物全部点亮（弹窗预报 Token 后确认）';
    const rarityTiers = Array.isArray(CREATURE_RARITIES) && CREATURE_RARITIES.length
      ? CREATURE_RARITIES
      : ['常见', '偶见', '罕见', '奇珍', '传说'];
    const filterControls = [
      { id: 'all', label: `全部 (${totalCount})`, active: activeSubkind === 'all', ariaPressed: activeSubkind === 'all', attrName: 'data-aw-creature-subtab', attrValue: 'all' },
      { id: 'monster', label: `魔物 (${monsterCount})`, active: activeSubkind === 'monster', ariaPressed: activeSubkind === 'monster', attrName: 'data-aw-creature-subtab', attrValue: 'monster' },
      { id: 'plant', label: `植物 (${plantCount})`, active: activeSubkind === 'plant', ariaPressed: activeSubkind === 'plant', attrName: 'data-aw-creature-subtab', attrValue: 'plant' },
      { id: 'normal', label: '普通生态', disabled: true, title: '普通生态子区尚无条目', attrName: 'data-aw-creature-subtab', attrValue: 'normal' },
      { type: 'select', key: 'category', label: '大类', attrName: 'data-aw-creature-filter', value: view.category || 'all', options: [['all', '全部'], ...categories.map(category => [category, category])] },
      { type: 'select', key: 'level', label: '生命层级', attrName: 'data-aw-creature-filter', value: view.level || 'all', options: [['all', '全部'], ...[1, 2, 3, 4, 5, 6].map(level => [String(level), `${level} 级`])] },
      { type: 'select', key: 'status', label: '收录状态', attrName: 'data-aw-creature-filter', value: view.status || 'all', options: [['all', '全部'], ['unlocked', '已收录'], ['locked', '未收录']] }
    ];
    if (activeSubkind !== 'plant') {
      filterControls.push(
        { type: 'drawer-toggle', id: 'rarity', label: curRarityFilter === 'all' ? '生态频度 ▾' : `生态频度:${curRarityFilter} ▾`, active: curRarityFilter !== 'all', title: '展开生态频度筛选' },
        { type: 'drawer', id: 'rarity', open: Boolean(view.rarityOpen), controls: [['all', '全部'], ...rarityTiers.map(tier => [tier, tier])].map(([id, label]) => ({ id, label, active: curRarityFilter === id, attrName: 'data-aw-creature-rarity-filter', attrValue: id })) }
      );
    }
    if (canBatchFeed) {
      filterControls.push({
        id: 'batch-feed',
        label: '按当前筛选喂给正文',
        attrName: 'data-aw-creature-batch-feed',
        attrValue: '1',
        disabled: batchDisabled,
        title: batchTitle
      });
    }

    updateWorkbenchFilterBar(shell, {
      visible: true,
      filterKey: setupKey,
      force: domainChanged,
      searchPlaceholder: activeSubkind === 'plant' ? '搜植物、大区、子区或城名…' : '搜生物/关键词…',
      searchValue: view.search || '',
      sort: {
        domainId: 'creature',
        value: sortMode,
        onChange: nextMode => {
          setCodexDomainSortMode(UI, 'creature', nextMode, pageState);
          triggerRender(true);
        }
      },
      controls: filterControls,
      handlers: {
        selectAttr: 'data-aw-creature-filter',
        chipAttr: 'data-aw-creature-subtab',
        onChipClick: id => {
          const nextSubkind = (id === 'monster' || id === 'plant') ? id : 'all';
          view.subkind = nextSubkind;
          view.category = 'all';
          view.selected = '';
          clearCreaturePeek(UI);
          triggerRender(true);
        },
        onDrawerToggle: id => {
          if (id === 'rarity') {
            view.rarityOpen = !view.rarityOpen;
            triggerRender(true);
          }
        },
        isLocked: () => Boolean(UI.creatureCodex.confirmDialog),
        onSelectChange: (key, val) => {
          view[key] = val;
          clearCreaturePeek(UI);
          triggerRender(true);
        }
      }
    });

    const batchFeedBtn = filterBtnsSpan.querySelector('[data-aw-creature-batch-feed]');
    filterBtnsSpan.querySelectorAll('[data-aw-creature-rarity-filter]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        view.rarity = btn.getAttribute('data-aw-creature-rarity-filter');
        view.rarityOpen = false;
        triggerRender(true);
      };
    });
    if (batchFeedBtn) {
      batchFeedBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || view.pending || !filteredMonsters.length) return;
        const current = readCreatureState();
        const curLights = current.fragmentLights || {};
        const curUnlocked = current.unlocked || {};
        let unlitCount = 0;
        for (const entry of filteredMonsters) {
          const frags = entry.fragments || [];
          const lit = new Set([
            ...Object.keys(curLights[entry.codexId]?.encounter || {}),
            ...Object.keys(curLights[entry.codexId]?.manual || {})
          ]);
          const isFullyLit = Boolean(curUnlocked[entry.codexId]) && frags.every(f => lit.has(f.key));
          if (!isFullyLit) unlitCount += 1;
        }
        const targetIds = filteredMonsters.map(e => e.codexId);
        const totalBatchTokens = api?.codex?.estimateCreatureFeedTokens
          ? Number(api.codex.estimateCreatureFeedTokens(targetIds)) || 0
          : 0;
        const mCount = filteredMonsters.length;
        const avgTokens = mCount > 0 ? Math.round(totalBatchTokens / mCount) : 0;
        openCreatureConfirmDialog(UI, {
          message: `将把当前筛选出的 ${mCount} 条生物（${unlitCount} 条未全亮）全部点亮并设为可喂给正文，预计单轮触发全档案时每条约 ${avgTokens} Tokens，整批合计约 ${totalBatchTokens} Tokens，是否继续？`,
          acceptLabel: '确认喂给正文',
          focusSelector: '[data-aw-creature-batch-feed]',
          onAccept: () => updateFragments(() => {
            clearCreaturePeek(UI);
            return dispatchJournal
              ? dispatchJournal('creature', { op: 'batchFeed', ids: targetIds })
              : opts.batchFeedCreatures(targetIds);
          }, '[data-aw-creature-batch-feed]')
        });
      };
    }

    const selectedWrapper = unifiedCandidates.find(cItem =>
      cItem.itemId === view.selected
      || cItem.pickKey === view.selected
      || cItem.entry.name === view.selected
      || cItem.entry.codexId === view.selected
      || cItem.entry.id === view.selected
    ) || unifiedCandidates[0] || null;

    const selected = selectedWrapper ? selectedWrapper.entry : null;
    const selectedKind = selectedWrapper ? selectedWrapper.kind : (activeSubkind === 'plant' ? 'plant' : 'monster');
    const selectedId = selectedWrapper ? selectedWrapper.itemId : '';
    view.selected = selectedId;
    if (pageState) {
      pageState.selectedId = selectedId;
      pageState.search = view.search || '';
    }
    if (view.peekEntry !== selectedId || fragmentMode !== 'peek') {
      view.peekEntry = '';
      if (view.peekFields && typeof view.peekFields.clear === 'function') view.peekFields.clear();
    }
    if (view.peekImageId && view.peekImageId !== selectedId) {
      view.peekImageId = '';
    }
    if (UI.plantPeekEntryId && UI.plantPeekEntryId !== selectedId) {
      UI.plantPeekEntryId = '';
      UI.plantPeekImageId = '';
      if (UI.plantPeekFields && typeof UI.plantPeekFields.clear === 'function') UI.plantPeekFields.clear();
    }

    const tierLabel = entry => {
      const { min, max } = entry.lifeLevel || {};
      return min == null ? '层级未标注' : min === max ? `第${min}层级` : `第${min}–${max}层级`;
    };
    const statusLabel = entry => unlocked[entry.codexId] ? '已收录' : '未收录';

    const dirItems = unifiedCandidates.map(cItem => {
      const entry = cItem.entry;
      if (cItem.kind === 'plant') {
        const pid = cItem.itemId;
        const known = cItem.known;
        const isPlantPeek = !known && UI.plantPeekEntryId === pid && (UI.plantPeekFields.has('__all__') || UI.plantPeekFields.has('__title__'));
        const revealed = Boolean(known || view.browseAll || isPlantPeek);
        const idInfo = formatCodexEntryIdentity(entry, 'plant', revealed);
        const resRow = plantResourceMap.get(entry.name) || plantResourceMap.get(pid);
        const plantPres = resolveCodexEntryPresentation(api, 'creature', entry, 'plant');
        const isGuaranteed = Boolean((plantPres && plantPres.guaranteedHere) || (resRow && (resRow.guaranteedEffective || resRow.guaranteed)));
        const isEligible = Boolean((plantPres && plantPres.activeHere) || (resRow && resRow.eligibleHere !== false));
        const badgeLabel = isGuaranteed
          ? '伴生显现中'
          : (isEligible ? '按需唤醒 · 本区适配' : ((plantPres?.admission && plantPres.admission.badgeText) || '按需唤醒 · 天象伴生'));
        const badgeHtml = `<span class="aw-tag-pill" data-aw-admission-badge="${isGuaranteed ? 'guaranteed' : 'impact_only'}">${esc(badgeLabel)}</span>`;
        return {
          id: cItem.pickKey,
          pickAttrName: 'data-aw-creature-pick',
          pickAttrValue: cItem.pickKey,
          extraAttrs: `data-aw-plant-pick="${esc(cItem.pickKey)}"`,
          active: cItem === selectedWrapper,
          locked: !revealed,
          iconHtml: renderUiIcon('plant_sprout', 15),
          title: idInfo.displayTitle,
          subtitle: idInfo.buildSubtitle({ fallbackTail: '植物生态' }),
          badgeHtml
        };
      }
      const concealed = hiddenMonster(entry);
      const idInfo = formatCodexEntryIdentity(entry, 'creature', !concealed);
      const catBadge = !concealed ? (badge(entry) || idInfo.macroCategory) : idInfo.macroCategory;
      const monsterPres = resolveCodexEntryPresentation(api, 'creature', entry, 'monster');
      const monsterAdm = (monsterPres && monsterPres.admission) || entry.admission || null;
      const isCompanionRow = Boolean(monsterAdm && monsterAdm.channel === 'companion');
      const isCodexOnlyRow = Boolean(monsterAdm && monsterAdm.poolEligible === false);
      const compRow = isCompanionRow && Array.isArray(state?.companion?.rows)
        ? state.companion.rows.find(r => r && r.ref === entry.codexId)
        : null;
      const compProb = compRow ? compRow.probability : (monsterPres && Number.isFinite(monsterPres.probFrac) ? monsterPres.probFrac : 0);
      const monsterBadgeHtml = isCodexOnlyRow
        ? `<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(monsterAdm.badgeText || '仅图鉴 · 不随机刷新')}</span>`
        : (isCompanionRow
          ? `<span class="aw-tag-pill" data-aw-admission-channel="companion">伴生日常轨 · ${esc(formatEncounterPercent(compProb || 0))}</span>`
          : `<span class="aw-tag-pill">${esc(creatureProbabilityLabel(rows.get(entry.codexId)))}</span>`);
      return {
        id: cItem.pickKey,
        pickAttrName: 'data-aw-creature-pick',
        pickAttrValue: cItem.pickKey,
        active: cItem === selectedWrapper,
        locked: concealed,
        title: concealed ? `??? · 未知${idInfo.macroCategory}` : entry.name,
        subtitle: `[${catBadge}] · ${tierLabel(entry)}`,
        badgeHtml: monsterBadgeHtml
      };
    });

    let detailHtml = `<div class="aw-note-muted">${activeSubkind === 'plant' ? '当前筛选条件下暂无植物条目。' : '当前筛选条件下暂无生物条目。'}</div>`;
    let creatureCueActive = false;
    let selectedPlantKnown = false;

    if (selected && selectedKind === 'plant') {
      const pid = selectedId;
      const isNaturalPlant = Boolean(
        unlocked[pid]
        || unlocked[selected.name]
        || materialUnlocked[pid]
        || materialUnlocked[selected.name]
        || materialSeenSet.has(pid)
        || materialSeenSet.has(selected.name)
        || Object.keys(lights[pid] || materialLights[pid] || {}).length > 0
      );
      const isManualPlant = Boolean(UI.plantManualUnlocked[pid] || UI.plantManualUnlocked[selected.name] || Object.keys(UI.plantManualLights[pid] || {}).length > 0);
      const known = Boolean(isNaturalPlant || isManualPlant);
      selectedPlantKnown = known;

      const isTargetPeek = UI.plantPeekEntryId === pid;
      const isFullPeeked = Boolean(!known && isTargetPeek && UI.plantPeekFields.has('__all__'));
      const hasPartialPeek = Boolean(!known && isTargetPeek && UI.plantPeekFields.size > 0 && !isFullPeeked);
      const isTitlePeeked = Boolean(!known && isTargetPeek && (UI.plantPeekFields.has('__title__') || isFullPeeked));
      const isImagePeekedSel = Boolean(!known && (UI.plantPeekImageId === pid || isFullPeeked));
      const showTrueTitle = Boolean(known || view.browseAll || isTitlePeeked);
      const revealAll = Boolean(known || view.browseAll || isFullPeeked);
      const showTrueVisual = Boolean(known || view.browseAll);
      const idInfo = formatCodexEntryIdentity(selected, 'plant', showTrueTitle);
      const resRow = plantResourceMap.get(selected.name) || plantResourceMap.get(pid);
      const selectedPlantPres = resolveCodexEntryPresentation(api, 'creature', selected, 'plant');
      const isGuaranteedPlantSel = Boolean((selectedPlantPres && selectedPlantPres.guaranteedHere) || (resRow && (resRow.guaranteedEffective || resRow.guaranteed)));

      let titleHtml;
      if (known || view.browseAll) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="${view.browseAll && !known ? 'browse' : 'unlocked'}">${renderUiIcon('plant_sprout', 18)}<span>${esc(selected.name)}</span></div>`;
      } else if (isTitlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="peek">${renderUiIcon('plant_sprout', 18)}<button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" title="仅临时偷看 · 点击盖回遮罩">${esc(selected.name)}</button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title">${renderUiIcon('plant_sprout', 18)}<button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="${esc(idInfo.maskedTitle)}" title="点击临时翻开真名偷看一眼"><span class="aw-creature-mask" aria-hidden="true"></span></button><span>${esc(idInfo.displayTitle)}</span></div>`;
      }

      const editBtnHtml = renderEditEntryBtnHtml(c, { domain: 'plant', entryId: pid, entry: selected });
      const plantAdmPill = isGuaranteedPlantSel
        ? '<span class="aw-tag-pill" data-aw-admission-badge="guaranteed">伴生显现中</span>'
        : `<span class="aw-tag-pill" data-aw-admission-badge="impact_only">${esc((selectedPlantPres?.admission && selectedPlantPres.admission.badgeText) || '按需唤醒 · 天象伴生')}</span>`;
      const tagPillsHtml = `<span class="aw-tag-pill">${esc(revealAll ? idInfo.fullClassification : idInfo.macroCategory)}</span>`
        + renderResourceGradePill(idInfo, revealAll)
        + `<span class="aw-tag-pill">${known ? '已收录' : '未收录'}</span>`
        + plantAdmPill;
      const maskActionsHtml = (!known && !view.browseAll)
        ? renderEntryMaskDualActionsHtml({
          pureChassis,
          peekActive: isFullPeeked,
          peekExtraAttr: 'data-aw-plant-peek="1"',
          askExtraAttr: 'data-aw-plant-ask="1"'
        })
        : '';
      creatureCueActive = isCodexCueActive(opts, 'creature', pid, 'plant');
      const cueBtnHtml = `<button type="button" class="aw-chip ${creatureCueActive ? 'aw-chip--on' : ''}" data-aw-creature-cue="1" data-aw-plant-cue="1" data-aw-codex-share-story="1"${pureChassis ? ' disabled aria-disabled="true"' : ''}>${creatureCueActive ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;

      const pol = api?.pool?.getItemPolicy
        ? api.pool.getItemPolicy('creature', pid)
        : { mode: modes[pid] || 'normal', muted: mutedIds.has(pid) };
      const canResetPlant = Boolean(isManualPlant || isFullPeeked || hasPartialPeek || isImagePeekedSel);
      const resetHtml = `<button type="button" class="aw-seg-btn" data-aw-creature-fragment-reset="entry"${canResetPlant ? '' : ' disabled'} title="${canResetPlant ? '清除本植物手动补录与临时偷看' : '当前条目尚无手动补录或临时偷看记录可重置'}">重置</button>`;
      const allowPoolMode = Boolean(api?.pool?.setItemMode || typeof opts.setCreaturePoolMode === 'function');
      const allowPoolMute = Boolean(api?.pool?.toggleItemMuted || typeof opts.toggleCreatureMuted === 'function');
      const controls = renderSegmentedPolicyHtml({
        mode: pol.mode || 'normal',
        muted: Boolean(pol.muted),
        modeAttr: 'data-aw-creature-pool',
        muteAttr: 'data-aw-creature-pool',
        allowDown: allowPoolMode,
        allowNormal: allowPoolMode,
        allowUp: allowPoolMode,
        allowMute: allowPoolMute,
        ariaLabel: showTrueTitle ? `植物刷新权重控制：${selected.name}` : '未知植物刷新权重控制',
        extraHtml: resetHtml
      });

      const peekBannerHtml = (!known && !view.browseAll && (isFullPeeked || hasPartialPeek || isImagePeekedSel))
        ? renderEntryPeekBannerHtml({ pureChassis })
        : '';
      const illustrationHtml = renderCreatureImageHtml(selected, !showTrueVisual, isImagePeekedSel, showTrueTitle, idInfo.maskedTitle);
      const summaryHtml = buildResourcePublicSummaryHtml(selected, resRow, true, showTrueTitle, idInfo, selectedPlantPres, api);
      const dossierHtml = formatResourceFragmentSections(selected, UI.codexTheme || 'journal', {
        mode: 'peek',
        canReveal: !known && !view.browseAll,
        manual: UI.plantManualLights[pid] || {},
        encounter: isNaturalPlant,
        peek: isTargetPeek ? UI.plantPeekFields : new Set(),
        browseAll: Boolean(known || view.browseAll || isFullPeeked),
        occultEnabled,
        occultProperty: selectedPlantPres ? selectedPlantPres.occultProperty : undefined,
        renderLinkChip: (fk, val) => renderResourceCrossLinkChips(fk, val, 'data-aw-material-link')
      });

      detailHtml = renderCodexDetailCard({
        titleHtml,
        editBtnHtml,
        tagPillsHtml,
        maskActionsHtml,
        cueBtnHtml,
        policyBarHtml: controls,
        peekBannerHtml,
        illustrationHtml,
        summaryHtml,
        dossierHtml,
        hookSpec: (isNaturalPlant && !isManualPlant)
          ? { mode: 'hidden' }
          : {
            mode: isManualPlant ? 'manual_recorded' : 'explore',
            title: isManualPlant ? '收录提示' : '探索提示',
            text: isManualPlant
              ? '本植物条目为手动补录，未向故事正文投递任何内容；可随时撤回补录。'
              : '在对应地域、地貌与时令下探索采集即可自然收录。顶部「告诉正文」只投递下一轮线索，可随时撤回；下方补录只改变本条目收录状态。',
            manualBtnLabel: isManualPlant ? '撤回手动补录' : '手动补录图鉴',
            manualBtnAttrs: 'data-aw-creature-manual-record="1"'
          }
      });
    } else if (selected) {
      const row = rows.get(selected.codexId);
      const mode = modes[selected.codexId] || row?.basePoolMode || 'normal';
      const muted = mutedIds.has(selected.codexId);
      const entryLights = lights[selected.codexId] || {};
      const hasImagePeek = Boolean(!unlocked[selected.codexId] && !view.browseAll && view.peekImageId === selected.codexId);
      const hasEntryPeek = (fragmentMode === 'peek' && view.peekEntry === selected.codexId && view.peekFields.size > 0) || hasImagePeek;
      const hasEntryRecord = Boolean(
        hasEntryPeek ||
        unlocked[selected.codexId] ||
        Object.keys(entryLights.manual || {}).length ||
        Object.keys(entryLights.encounter || {}).length
      );
      const canResetEntry = Boolean((canReset || hasEntryPeek) && hasEntryRecord);
      const resetTitle = canResetEntry
        ? '清除本条目字段点亮与临时偷看；若仅手动建卡则退回未收录'
        : '当前条目尚无收录或点亮记录可重置';
      const resetHtml = `<button type="button" class="aw-seg-btn" data-aw-creature-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${esc(resetTitle)}">重置</button>`;
      const allowPoolMode = Boolean(api?.pool?.setItemMode || typeof opts.setCreaturePoolMode === 'function');
      const allowPoolMute = Boolean(api?.pool?.toggleItemMuted || typeof opts.toggleCreatureMuted === 'function');
      const controls = renderSegmentedPolicyHtml({
        mode,
        muted,
        modeAttr: 'data-aw-creature-pool',
        muteAttr: 'data-aw-creature-pool',
        allowDown: allowPoolMode,
        allowNormal: allowPoolMode,
        allowUp: allowPoolMode,
        allowMute: allowPoolMute,
        ariaLabel: '生物随机池与档案',
        extraHtml: resetHtml
      });

      const concealed = !unlocked[selected.codexId] && !view.browseAll;
      const titlePeeked = concealed && !view.browseAll && view.peekEntry === selected.codexId && view.peekFields.has('__title__');
      const showTrueTitle = !concealed || titlePeeked;
      const showTrueVisual = !concealed;
      const isImagePeeked = Boolean(!showTrueVisual && view.peekImageId === selected.codexId);
      const { manual = {}, encounter = {} } = concealed ? {} : entryLights;
      const hasManualRecord = Object.keys(entryLights.manual || {}).length > 0;
      const allFrags = Array.isArray(selected.fragments) ? selected.fragments : [];
      const litKeysSet = new Set([...Object.keys(encounter), ...Object.keys(manual)]);
      const isFullyLit = !concealed && allFrags.every(f => litKeysSet.has(f.key));
      const isFullPeekedNow = Boolean(concealed && view.peekEntry === selected.codexId && allFrags.length > 0 && allFrags.every(f => view.peekFields.has(f.key)));
      const canReveal = !view.browseAll;
      const mScope = selected.v2GeoScope || selected.geoScope || null;
      const mRegIds = (selected.geography?.regionIds && selected.geography.regionIds.length)
        ? selected.geography.regionIds
        : (Array.isArray(mScope && mScope.regionIds) ? mScope.regionIds : []);
      const mPlaceNames = (Array.isArray(mScope && mScope.places) ? mScope.places : [])
        .map(p => String((p && (p.term || p.raw || p.name)) || '').trim())
        .filter(Boolean);
      const regionHints = mRegIds.length >= 13
        ? ['全大陆广域']
        : (mRegIds.slice(0, 4).map(id => REGION_BY_ID[id]?.name).filter(Boolean).length
          ? mRegIds.slice(0, 4).map(id => REGION_BY_ID[id]?.name).filter(Boolean)
          : mPlaceNames.slice(0, 4));
      const exploration = `<div class="aw-lore-sec" data-aw-creature-clue="1">
        <div class="aw-lore-lbl">出没线索</div>
        <div>${regionHints.length ? `可在 ${esc(regionHints.join('、'))} 一带寻找。` : '暂无可确认的出没地貌。'}</div>
        <div class="aw-note-muted">近距遭遇后建卡，首次只点亮可观察到的档案字段。</div>
      </div>`;

      const peekBannerHtml = (!view.browseAll && hasEntryPeek)
        ? renderEntryPeekBannerHtml({ pureChassis })
        : '';

      const needsMaskActions = concealed || (!isFullyLit && !view.browseAll);
      const maskActionsHtml = needsMaskActions ? renderEntryMaskDualActionsHtml({ pureChassis, peekActive: hasEntryPeek }) : '';
      const idInfo = formatCodexEntryIdentity(selected, 'creature', showTrueTitle);

      let titleHtml;
      if (!concealed) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="${view.browseAll && !unlocked[selected.codexId] ? 'browse' : 'unlocked'}">${esc(selected.name)}</div>`;
      } else if (titlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="peek"><button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" aria-label="生物真名：盖回遮罩" title="仅临时偷看 · 点击盖回遮罩">${esc(selected.name)}</button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title"><button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="未知${esc(idInfo.macroCategory)}生物真名：临时偷看真名" title="点击临时翻开真名偷看一眼"><span class="aw-creature-mask" aria-hidden="true"></span></button></div>`;
      }

      const editBtnHtml = renderEditEntryBtnHtml(c, {
        domain: 'creature',
        entryId: selected.codexId || selected.name
      });

      const selectedMonsterPres = resolveCodexEntryPresentation(api, 'creature', selected, 'monster');
      const selectedMonsterAdm = (selectedMonsterPres && selectedMonsterPres.admission) || selected.admission || null;
      const isCompanionSel = Boolean(selectedMonsterAdm && selectedMonsterAdm.channel === 'companion');
      const isCodexOnlySel = Boolean(selectedMonsterAdm && selectedMonsterAdm.poolEligible === false);
      const compRowSel = isCompanionSel && Array.isArray(state?.companion?.rows)
        ? state.companion.rows.find(r => r && r.ref === selected.codexId)
        : null;
      const compProbSel = compRowSel ? compRowSel.probability : (selectedMonsterPres && Number.isFinite(selectedMonsterPres.probFrac) ? selectedMonsterPres.probFrac : 0);

      creatureCueActive = isCodexCueActive(opts, 'creature', selected.codexId, 'monster');
      const cueBtnHtml = `<button type="button" class="aw-chip ${creatureCueActive ? 'aw-chip--on' : ''}" data-aw-creature-cue="1" data-aw-codex-share-story="1"${pureChassis ? ' disabled' : ''}>${creatureCueActive ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;
      const normSelectedRarity = selected.rarityLabel
        ? ((typeof normalizeCreatureRarity === 'function' && normalizeCreatureRarity(selected.rarityLabel)) || selected.rarityLabel)
        : '';
      const admissionChannelPill = isCodexOnlySel
        ? `<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(selectedMonsterAdm.badgeText || '仅图鉴 · 不随机刷新')}</span>`
        : (isCompanionSel
          ? `<span class="aw-tag-pill" data-aw-admission-channel="companion">伴生日常轨</span>`
          : '');
      const tagPillsHtml = `<span class="aw-tag-pill">${esc((!concealed || isFullPeekedNow) ? (selected.classification || selected.category) : idInfo.macroCategory)}</span>`
        + `<span class="aw-tag-pill">${esc(tierLabel(selected))}</span>`
        + `<span class="aw-tag-pill">${statusLabel(selected)}</span>`
        + (normSelectedRarity ? `<span class="aw-tag-pill" title="生态频度：${esc(normSelectedRarity)}" data-aw-rarity-tier="${esc(normSelectedRarity)}" data-aw-creature-rarity="1">${esc(normSelectedRarity)}</span>` : '')
        + admissionChannelPill;

      const monsterSummaryBodyHtml = isCodexOnlySel
        ? `<div class="aw-creature-pool-summary" data-aw-admission-banner="codex_only">${esc(selectedMonsterAdm.badgeText || '仅图鉴 · 不随机刷新')} · 此生物为静态图鉴或特定剧情档案，不进入日常随机遭遇池。</div>`
        : (isCompanionSel
          ? `<div class="aw-creature-pool-summary" data-aw-companion-summary="1">伴生日常轨 · 本回合入镜边际概率 ${esc(formatEncounterPercent(compProbSel || 0))}（不占用荒野遭遇池、不扣减环境安全度）</div>${formatCreatureRadar(row, view.radarOpen, UI.codexTheme)}`
          : formatCreatureRadar(row, view.radarOpen, UI.codexTheme));

      detailHtml = renderCodexDetailCard({
        titleHtml,
        editBtnHtml,
        tagPillsHtml,
        maskActionsHtml,
        cueBtnHtml,
        policyBarHtml: isCodexOnlySel ? `<span class="aw-weight-seg aw-weight-ctrl-bar" data-aw-weight-ctrl="1">${resetHtml}</span>` : controls,
        peekBannerHtml,
        illustrationHtml: renderCreatureImageHtml(selected, !showTrueVisual, isImagePeeked, showTrueTitle, idInfo.maskedTitle),
        summaryHtml: `${monsterSummaryBodyHtml}${concealed ? exploration : ''}`,
        dossierHtml: formatCreatureSections(selected, UI.codexTheme, {
          mode: 'peek',
          canReveal,
          manual,
          encounter,
          peek: view.peekFields,
          browseAll: concealed ? false : view.browseAll,
          occultEnabled,
          occultProperty: selectedMonsterPres ? selectedMonsterPres.occultProperty : undefined
        }),
        hookSpec: (concealed || hasManualRecord)
          ? {
            mode: hasManualRecord ? 'manual_recorded' : 'explore',
            title: '探索提示',
            text: hasManualRecord
              ? '本条目为手动补录，未向故事正文投递任何内容。'
              : '近距遭遇后建卡会自然点亮基础档案；手动补录只标记收录，不投递正文。',
            manualBtnLabel: hasManualRecord ? '撤回手动补录' : '手动补录图鉴',
            manualBtnAttrs: 'data-aw-creature-manual-record="1"'
          }
          : { mode: 'hidden' }
      });
    }

    const theme = esc(UI.codexTheme || 'journal');
    const canToggleDomainEnabled = Boolean(api?.pool?.setDomainEnabled || typeof opts.setCreatureEnabled === 'function');
    const matEvalState = api?.domains?.getEvaluatedState?.('material') || null;
    const eligiblePlantCount = Number.isFinite(Number(matEvalState?.eligibleCounts?.plant))
      ? Number(matEvalState.eligibleCounts.plant)
      : plantResourceRows.length;
    const guaranteedPlantCount = Array.isArray(matEvalState?.guaranteedRefs)
      ? matEvalState.guaranteedRefs.filter(r => String(r).startsWith('material:plant:') || String(r).startsWith('plant:')).length
      : plantResourceRows.filter(r => r && (r.guaranteedEffective || r.guaranteed)).length;
    const explanation = creaturePoolExplanation(state.enabled, state.poolSummary, monsterCount > 0, activeSubkind, eligiblePlantCount, plantCount, guaranteedPlantCount);
    const enableDemoBtnHtml = (!state.enabled && monsterCount > 0 && canToggleDomainEnabled && activeSubkind !== 'plant')
      ? ' <button type="button" class="aw-chip aw-chip--on" data-aw-creature-enable-demo="1" style="margin-left:6px;padding:1px 7px">开启生物生态</button>'
      : '';
    const poolBanner = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-creature-pool-summary="1">${esc(explanation)}${enableDemoBtnHtml}</div>`;
    const bodySig = `${activeSubkind}|sort:${sortMode}|${poolBanner}|${dirItems.map(i => `${i.id}:${i.active}:${i.title}:${i.subtitle}:${i.badgeHtml}`).join(',')}|${detailHtml}`;
    const filterKey = JSON.stringify([activeSubkind, view.category, view.level, view.status, curRarityFilter, view.search, view.browseAll, chatRevision, sortMode]);
    const existingListEl = bodyDiv.querySelector ? bodyDiv.querySelector('.aw-codex-list') : null;
    const existingReaderEl = bodyDiv.querySelector ? bodyDiv.querySelector('.aw-codex-reader') : null;
    if (!domainChanged && existingListEl && existingReaderEl && shell.creatureBodyHtml === bodySig && shell.creatureFilterKey === filterKey) return;
    const keepList = !domainChanged && shell.creatureFilterKey === filterKey;
    const keepReader = !domainChanged && shell.creatureSelected === view.selected;
    shell.creatureBodyHtml = bodySig;
    shell.creatureFilterKey = filterKey;
    shell.creatureSelected = view.selected;

    const emptyText = activeSubkind === 'plant'
      ? (plantCount === 0 ? '未检测到《世界植物拓展》词条。' : '当前筛选条件下暂无植物条目。')
      : (totalCount === 0 ? '未检测到《魔物世界书》词条。' : '当前筛选条件下暂无生物条目。');

    const { readerEl: readerDiv } = mountWorkbenchSplitPanes(shell, c, {
      entryKey: selectedId,
      keepListScroll: keepList,
      keepReaderScroll: keepReader,
      readerHtml: detailHtml,
      dirCfg: {
        items: dirItems,
        headerSlotHtml: poolBanner,
        pickAttrName: 'data-aw-creature-pick',
        emptyText,
        isLocked: () => Boolean(UI.creatureCodex.confirmDialog),
        onSelect: key => {
          const hit = unifiedCandidates.find(cItem => cItem.pickKey === key || cItem.itemId === key);
          const nextId = hit ? hit.itemId : '';
          if (nextId !== view.selected) {
            clearCreaturePeek(UI);
          }
          view.selected = nextId;
          triggerRender(true);
        }
      }
    });

    const enableDemoBtn = bodyDiv.querySelector ? bodyDiv.querySelector('[data-aw-creature-enable-demo="1"]') : null;
    if (enableDemoBtn) {
      enableDemoBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        const p = api?.pool?.setDomainEnabled
          ? api.pool.setDomainEnabled('creature', true)
          : (typeof opts.setCreatureEnabled === 'function' ? opts.setCreatureEnabled(true) : null);
        Promise.resolve(p).then(() => { triggerRender(true); });
      };
    }

    if (!selected) return;

    if (selectedKind === 'plant') {
      const pid = selectedId;
      const isNaturalPlant = Boolean(
        unlocked[pid]
        || unlocked[selected.name]
        || materialUnlocked[pid]
        || materialUnlocked[selected.name]
        || materialSeenSet.has(pid)
        || materialSeenSet.has(selected.name)
      );
      const isManualPlant = Boolean(UI.plantManualUnlocked[pid] || UI.plantManualUnlocked[selected.name]);
      const idInfo = formatCodexEntryIdentity(selected, 'plant', Boolean(selectedPlantKnown || view.browseAll));

      bindDetailEditEntryAction(readerDiv, c, {
        domain: 'plant',
        entry: selected,
        entryId: pid,
        onRender: triggerRender
      });
      bindCreatureImageEl(bodyDiv, selected, resolveCodexOwnerDoc(c.host, UI) || bodyDiv.ownerDocument, idInfo.macroCategory, {
        maskedTitle: idInfo.maskedTitle,
        concealed: !(selectedPlantKnown || view.browseAll),
        nameRevealed: Boolean(selectedPlantKnown || view.browseAll || (UI.plantPeekEntryId === pid && UI.plantPeekFields.has('__title__'))),
        themeSourceEl: UI.codexModal,
        onToggleImagePeek: nextPeek => {
          UI.plantPeekEntryId = nextPeek ? pid : '';
          UI.plantPeekImageId = nextPeek ? pid : '';
          revalidateCreatureCodexLightbox(UI, readCreatureState());
          triggerRender(true);
        },
        onLightbox: element => {
          if (!element) return;
          view.lightbox = { id: pid, chatRevision, element };
          revalidateCreatureCodexLightbox(UI, readCreatureState());
        },
        onCloseLightbox: () => {
          if (view.lightbox && view.lightbox.id === pid) view.lightbox = null;
        }
      });

      const resetEntry = bodyDiv.querySelector('[data-aw-creature-fragment-reset="entry"]');
      if (resetEntry) {
        resetEntry.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog || resetEntry.disabled) return;
          revokeCodexManualEntries(UI, opts, 'plant', pid);
          if (selected.name) revokeCodexManualEntries(UI, opts, 'plant', selected.name);
          clearCreaturePeek(UI);
          triggerRender(true);
        };
      }

      const titleMaskBtn = bodyDiv.querySelector('[data-aw-creature-title-mask]');
      if (titleMaskBtn) {
        titleMaskBtn.onclick = ev => {
          ev.stopPropagation();
          UI.plantPeekEntryId = pid;
          if (UI.plantPeekFields.has('__title__')) UI.plantPeekFields.delete('__title__');
          else UI.plantPeekFields.add('__title__');
          triggerRender(true);
        };
      }

      bodyDiv.querySelectorAll('[data-aw-codex-fragment], [data-aw-creature-fragment]').forEach(button => {
        if (String(button.tagName || '').toLowerCase() !== 'button' || (button.getAttribute && button.getAttribute('data-aw-creature-title-mask') != null)) return;
        button.onclick = ev => {
          ev.stopPropagation();
          const key = button.getAttribute('data-aw-codex-fragment') || button.getAttribute('data-aw-creature-fragment');
          if (!key) return;
          UI.plantPeekEntryId = pid;
          if (UI.plantPeekFields.has('__all__')) {
            UI.plantPeekFields.delete('__all__');
            RESOURCE_ALL_FRAGMENT_KEYS.forEach(k => { if (k !== key) UI.plantPeekFields.add(k); });
          } else if (UI.plantPeekFields.has(key)) {
            UI.plantPeekFields.delete(key);
          } else {
            UI.plantPeekFields.add(key);
          }
          triggerRender(true);
        };
      });

      const plantCueBtn = readerDiv.querySelector('[data-aw-creature-cue="1"]');
      if (plantCueBtn) {
        plantCueBtn.onclick = ev => {
          ev.stopPropagation();
          const queue = () => {
            try { toggleCodexCue(UI, opts, 'creature', pid, 'plant', selected); }
            catch (error) { opts?.onWarn?.(error); }
            triggerRender(true);
          };
          if (!selectedPlantKnown && !creatureCueActive) {
            openCodexConfirmDialog(UI, {
              message: '这条植物线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
              acceptLabel: '排入下轮正文',
              cancelLabel: '取消',
              onAccept: queue
            });
            return;
          }
          queue();
        };
      }

      const askStoryBtn = readerDiv.querySelector('[data-aw-codex-ask-story="1"]');
      if (askStoryBtn) {
        askStoryBtn.onclick = ev => {
          ev.stopPropagation();
          try {
            askCodexInStory(UI, opts, { domain: 'creature', subkind: 'plant', id: pid, entry: selected, name: selected.name });
          } catch (error) { opts?.onWarn?.(error); }
          triggerRender(true);
        };
      }

      const manualRecordBtn = readerDiv.querySelector('[data-aw-creature-manual-record="1"]');
      if (manualRecordBtn) {
        manualRecordBtn.onclick = ev => {
          ev.stopPropagation();
          if (isManualPlant && !isNaturalPlant) {
            revokeCodexManualEntries(UI, opts, 'plant', pid);
            if (selected.name) revokeCodexManualEntries(UI, opts, 'plant', selected.name);
            triggerRender(true);
            return;
          }
          openCreatureConfirmDialog(UI, {
            message: '将该植物条目手动标记为“已收录”？（适合旧档迁移或剧情已采集但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
            acceptLabel: '确认补录',
            onAccept: () => {
              if (!UI.plantManualUnlocked) UI.plantManualUnlocked = {};
              UI.plantManualUnlocked[pid] = { firstAt: '手动补录' };
              clearCreaturePeek(UI);
              triggerRender(true);
            }
          });
        };
      }

      const peekEntryBtn = readerDiv.querySelector('[data-aw-codex-peek-entry="1"]');
      if (peekEntryBtn) {
        peekEntryBtn.onclick = ev => {
          ev.stopPropagation();
          UI.plantPeekEntryId = pid;
          UI.plantPeekFields.add('__all__');
          UI.plantPeekFields.add('__title__');
          RESOURCE_ALL_FRAGMENT_KEYS.forEach(k => UI.plantPeekFields.add(k));
          if (selected.imageUrl || selected.imageUrls?.length) UI.plantPeekImageId = pid;
          triggerRender(true);
        };
      }

      const rehideEntryBtn = readerDiv.querySelector('[data-aw-codex-rehide-entry="1"]');
      if (rehideEntryBtn) {
        rehideEntryBtn.onclick = ev => {
          ev.stopPropagation();
          clearCreaturePeek(UI);
          triggerRender(true);
        };
      }

      readerDiv.querySelectorAll('[data-aw-material-link], [data-aw-lore-link]').forEach(button => {
        button.onclick = ev => {
          ev?.stopPropagation?.();
          const term = button.getAttribute('data-aw-material-link') || button.getAttribute('data-aw-lore-link');
          if (!term) return;
          const target = findMaterial(api, term);
          c.onDomainSwitch?.(target ? 'material' : 'creature');
          c.openCodexForTerm?.(term, target ? 'material' : 'creature');
        };
      });

      bindSegmentedPolicyEvents(readerDiv, {
        modeAttr: 'data-aw-creature-pool',
        muteAttr: 'data-aw-creature-pool',
        isLocked: () => Boolean(UI.creatureCodex.confirmDialog),
        onModeChange: choice => {
          if (api?.pool?.setItemMode) api.pool.setItemMode('creature', pid, choice);
          triggerRender(true);
        },
        onMuteToggle: () => {
          if (api?.pool?.toggleItemMuted) api.pool.toggleItemMuted('creature', pid);
          triggerRender(true);
        }
      });
      return;
    }

    const concealedImg = !Boolean(unlocked[selected.codexId]) && !view.browseAll;
    const titlePeekedNow = concealedImg && fragmentMode === 'peek' && view.peekEntry === selected.codexId && view.peekFields.has('__title__');
    bindDetailEditEntryAction(readerDiv, c, {
      domain: 'creature',
      entry: selected,
      entryId: selected.codexId || selected.name,
      onRender: triggerRender
    });
    bindCreatureImageEl(bodyDiv, selected, resolveCodexOwnerDoc(c.host, UI) || bodyDiv.ownerDocument, selected.category, {
      concealed: concealedImg,
      nameRevealed: !concealedImg || titlePeekedNow,
      themeSourceEl: UI.codexModal,
      onToggleImagePeek: nextPeek => {
        view.peekImageId = nextPeek ? selected.codexId : '';
        revalidateCreatureCodexLightbox(UI, readCreatureState());
        triggerRender(true);
      },
      onLightbox: element => {
        if (!element) return;
        view.lightbox = { id: selected.codexId, chatRevision, element };
        revalidateCreatureCodexLightbox(UI, readCreatureState());
      },
      onCloseLightbox: () => {
        if (view.lightbox && view.lightbox.id === selected.codexId) {
          view.lightbox = null;
        }
      }
    });

    const resetEntry = bodyDiv.querySelector('[data-aw-creature-fragment-reset="entry"]');
    if (resetEntry) {
      resetEntry.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || resetEntry.disabled || resetEntry.hasAttribute?.('disabled')) return;
        updateFragments(() => {
          clearCreaturePeek(UI);
          if (!canReset) return undefined;
          return dispatchJournal
            ? dispatchJournal('creature', { op: 'resetEntry', id: selected.codexId })
            : (typeof opts.resetCreatureFragments === 'function' ? opts.resetCreatureFragments(selected.codexId) : undefined);
        }, '[data-aw-creature-fragment-reset="entry"]');
      };
    }

    const titleMaskBtn = bodyDiv.querySelector('[data-aw-creature-title-mask]');
    if (titleMaskBtn) {
      titleMaskBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
        const focusTitle = () => bodyDiv.querySelector('[data-aw-creature-title-mask]')?.focus?.({ preventScroll: true });
        view.peekEntry = selected.codexId;
        if (view.peekFields.has('__title__')) view.peekFields.delete('__title__');
        else view.peekFields.add('__title__');
        triggerRender(true);
        focusTitle();
      };
    }

    bodyDiv.querySelectorAll('[data-aw-creature-fragment]').forEach(button => {
      if (String(button.tagName || '').toLowerCase() !== 'button' || (button.getAttribute && button.getAttribute('data-aw-creature-title-mask') != null)) return;
      button.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || (readCreatureState().chatRevision || 0) !== chatRevision) return;
        const key = button.getAttribute('data-aw-creature-fragment');
        const focus = () => Array.from(bodyDiv.querySelectorAll('[data-aw-creature-fragment]'))
          .find(control => String(control.tagName || '').toLowerCase() === 'button' && control.getAttribute('data-aw-creature-fragment') === key)?.focus?.({ preventScroll: true });
        view.peekEntry = selected.codexId;
        if (view.peekFields.has(key)) view.peekFields.delete(key);
        else view.peekFields.add(key);
        triggerRender(true);
        focus();
      };
    });

    const creatureCueBtn = readerDiv.querySelector('[data-aw-creature-cue="1"]');
    if (creatureCueBtn) {
      creatureCueBtn.onclick = ev => {
        ev.stopPropagation();
        if (!unlocked[selected.codexId] && !creatureCueActive) {
          openCodexConfirmDialog(UI, {
            message: '这条生物线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
            acceptLabel: '排入下轮正文',
            cancelLabel: '取消',
            onAccept: () => {
              toggleCodexCue(UI, opts, 'creature', selected.codexId, 'monster', selected);
              triggerRender(true);
            }
          });
          return;
        }
        toggleCodexCue(UI, opts, 'creature', selected.codexId, 'monster', selected);
        triggerRender(true);
      };
    }

    const askStoryBtn = readerDiv.querySelector('[data-aw-codex-ask-story="1"]');
    if (askStoryBtn) {
      askStoryBtn.onclick = ev => {
        ev.stopPropagation();
        askCodexInStory(UI, opts, { domain: 'creature', subkind: 'monster', id: (selected.id || selected.codexId), name: selected.name });
        triggerRender(true);
      };
    }

    const manualRecordBtn = readerDiv.querySelector('[data-aw-creature-manual-record="1"]');
    if (manualRecordBtn) {
      manualRecordBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || view.pending) return;
        const manualKeys = Object.keys(lights[selected.codexId]?.manual || {});
        if (manualKeys.length) {
          updateFragments(async () => {
            if (dispatchJournal) await dispatchJournal('creature', { op: 'setFragmentMode', value: 'story' });
            else if (typeof opts.setCreatureFragmentMode === 'function') await opts.setCreatureFragmentMode('story');
            for (const key of manualKeys) {
              if (dispatchJournal) await dispatchJournal('creature', { op: 'toggleFragment', id: selected.codexId, key });
              else if (typeof opts.toggleCreatureFragment === 'function') await opts.toggleCreatureFragment(selected.codexId, key);
            }
          }, '[data-aw-creature-manual-record="1"]');
          return;
        }
        openCreatureConfirmDialog(UI, {
          message: '将该条目手动标记为“已收录”？（适合旧档迁移或剧情已目击但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
          acceptLabel: '确认补录',
          onAccept: () => updateFragments(async () => {
            if (dispatchJournal) {
              await dispatchJournal('creature', { op: 'setFragmentMode', value: 'story' });
              await dispatchJournal('creature', { op: 'batchFeed', ids: [selected.codexId] });
            } else {
              if (typeof opts.setCreatureFragmentMode === 'function') await opts.setCreatureFragmentMode('story');
              if (typeof opts.batchFeedCreatures === 'function') await opts.batchFeedCreatures([selected.codexId]);
            }
          }, '[data-aw-creature-manual-record="1"]')
        });
      };
    }

    const peekEntryBtn = readerDiv.querySelector('[data-aw-codex-peek-entry="1"]');
    if (peekEntryBtn) {
      peekEntryBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        view.peekEntry = selected.codexId;
        view.peekFields.add('__title__');
        (selected.fragments || []).forEach(f => {
          if (f && f.key) view.peekFields.add(f.key);
        });
        if (selected.imageUrl) view.peekImageId = selected.codexId;
        triggerRender(true);
      };
    }

    const rehideEntryBtn = readerDiv.querySelector('[data-aw-codex-rehide-entry="1"]');
    if (rehideEntryBtn) {
      rehideEntryBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        clearCreaturePeek(UI);
        triggerRender(true);
      };
    }

    const radarToggle = bodyDiv.querySelector('[data-aw-creature-radar-toggle]');
    if (radarToggle) {
      radarToggle.onclick = () => {
        if (UI.creatureCodex.confirmDialog) return;
        view.radarOpen = !view.radarOpen;
        triggerRender(true);
        bodyDiv.querySelector('[data-aw-creature-radar-toggle]')?.focus?.({ preventScroll: true });
      };
    }

    const poolButtons = readerDiv.querySelectorAll('[data-aw-creature-pool]');
    const runPoolAction = async fn => {
      poolButtons.forEach(control => { control.disabled = true; });
      try {
        await fn();
        triggerRender(true);
      } finally {
        poolButtons.forEach(control => { control.disabled = false; });
      }
    };
    bindSegmentedPolicyEvents(readerDiv, {
      modeAttr: 'data-aw-creature-pool',
      muteAttr: 'data-aw-creature-pool',
      isLocked: () => Boolean(UI.creatureCodex.confirmDialog),
      onModeChange: choice => {
        if (api?.pool?.setItemMode) {
          runPoolAction(() => api.pool.setItemMode('creature', selected.codexId, choice));
        } else if (typeof opts.setCreaturePoolMode === 'function') {
          runPoolAction(() => opts.setCreaturePoolMode(selected.codexId, choice));
        }
      },
      onMuteToggle: () => {
        if (api?.pool?.toggleItemMuted) {
          runPoolAction(() => api.pool.toggleItemMuted('creature', selected.codexId));
        } else if (typeof opts.toggleCreatureMuted === 'function') {
          runPoolAction(() => opts.toggleCreatureMuted(selected.codexId));
        }
      }
    });
  }

  return {
    id: 'creature',
    label: '生物',
    title: '生物图鉴',
    order: 20,
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      return Boolean(opts.api?.domains?.getEvaluatedState || typeof opts.getCreatureState === 'function');
    },
    initialState: () => ({ search: '', selectedId: '' }),
    onOpenTerm(termName, pageState, liveCtx) {
      const targetUI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const name = String(termName || '');
      if (targetUI && targetUI.creatureCodex) {
        Object.assign(targetUI.creatureCodex, {
          category: 'all',
          level: 'all',
          status: 'all',
          search: '',
          selected: name
        });
        if (name && targetUI.creatureCodex.subkind && targetUI.creatureCodex.subkind !== 'all') {
          targetUI.creatureCodex.subkind = 'all';
        }
      }
      if (pageState) {
        pageState.selectedId = name;
        pageState.search = '';
      }
    },
    clearCreaturePeek: targetUI => clearCreaturePeek(targetUI || baseCtx.UI),
    dismissCreatureFragmentConfirm: targetUI => dismissCreatureFragmentConfirm(targetUI || baseCtx.UI),
    revalidateCreatureCodexLightbox: (stateOrUI, stateOrClose, close) => {
      if (stateOrUI && stateOrUI.creatureCodex) {
        return revalidateCreatureCodexLightbox(stateOrUI, stateOrClose, Boolean(close));
      }
      return revalidateCreatureCodexLightbox(baseCtx.UI, stateOrUI, Boolean(stateOrClose));
    },
    render: renderCreatureCodexPage
  };
}

module.exports = {
  createCreatureCodexPage,
  createMaterialCodexPage
};
