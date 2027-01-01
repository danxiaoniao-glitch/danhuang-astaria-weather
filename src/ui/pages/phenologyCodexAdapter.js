const { esc, formatEncounterPercent } = require('../host/domUtils');
const { filterEntriesByActivePack } = require('../units/codexPackSwitcherUnit');
const { renderCodexTriggerGuideHtml } = require('../units/codexTriggerGuideUnit');
const { renderCodexIllustrationHtml } = require('../host/overlayManager');
const {
  formatCodexMonthsDisplay,
  formatLoreFragmentSections,
  formatLoreSections,
  extractLoreFragmentList,
  resolveCodexEntryPresentation,
  awLoreCachedEvaluatedState,
  awLoreCachedDomainCodex
} = require('../units/loreArticleUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { ensureCanonicalPageState, clearPagePeek, resolveEntryPeekView } = require('../registry/codexPageRegistry');
const {
  sortCodexDirectoryEntries,
  resolveCodexDomainSortMode,
  codexSearchEntryAliases,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate,
  codexResolveCurrentRegionInfo,
  matchesCurrentRegion
} = require('../units/directorySortUnit');
const { PHENO_SLOT_IDS, PHENO_SLOT_SHORT_LABELS, PHENO_SEVERITY_CODES, PHENO_SEVERITY_DISPLAY, PHENO_VALENCE_DISPLAY } = require('../../catalog/domainSignalCatalog');
const { CALENDAR_OPENING_SEASONS } = require('../../catalog/calendarCatalog');

const phenologyCodexAdapterVolumes = Object.freeze(['自然', '生态', '人文社会']);
const phenologyCodexAdapterSlotIds = PHENO_SLOT_IDS;
const phenologyCodexAdapterSlotLabels = Object.freeze({ ...PHENO_SLOT_SHORT_LABELS, safety: '安全度', 'axis.safety': '安全度', stable: '平稳', calm: '平稳', none: '平稳' });
const phenologyCodexAdapterStageLabels = Object.freeze({
  low: '低[45..64]', mid: '中[65..87]', high: '高[>=88]', stable: '平稳[低位]', trough: '低谷[0..35)',
  low_calm: '低平[0..45)', receding_low: '消退[0..55)', unguarded: '未盛[0..65)', gentle: '温和[25..65)',
  secondary: '副势[>=45]', gradual: '渐浓[45..88)', severe_high: '爆发[>=82]', extreme_high: '爆发[>=98]',
  custom: '精确区间', '低平稳定': '低平稳定', '趋势渐浓': '趋势渐浓', '积压爆发': '积压爆发'
});
const phenologyCodexAdapterSeverityLabels = PHENO_SEVERITY_DISPLAY;
const phenologyCodexAdapterSeverityCodes = PHENO_SEVERITY_CODES;
const phenologyCodexAdapterValenceLabels = PHENO_VALENCE_DISPLAY;
const phenologyCodexAdapterSeasonLabels = Object.freeze(Object.fromEntries(CALENDAR_OPENING_SEASONS.flatMap(([,label],i)=>
  [i,...[['spring'],['summer'],['autumn','fall'],['winter']][i]].map(key=>[key,label]))));

function phenologyCodexAdapterIdentity(entry) {
  return String(entry && (entry.entryId ?? entry.id ?? entry.w3Id ?? entry.name) || '').trim();
}

function phenologyCodexAdapterIsAsciiUnknown(raw) {
  const value = String(raw == null ? '' : raw).trim();
  return !value || /^(unknown|undefined|null|nan|none)$/i.test(value) || /^[a-z0-9_.-]+$/i.test(value);
}

function phenologyCodexAdapterSlotLabel(raw) {
  const value = String(raw == null ? '' : raw).trim();
  return phenologyCodexAdapterSlotLabels[value] || phenologyCodexAdapterSlotLabels[value.toLowerCase()]
    || (phenologyCodexAdapterIsAsciiUnknown(value) ? '未指定趋势' : value);
}

function phenologyCodexAdapterStageLabel(raw, gate) {
  const value = String(raw == null ? '' : raw).trim();
  if (phenologyCodexAdapterStageLabels[value] || phenologyCodexAdapterStageLabels[value.toLowerCase()]) {
    return phenologyCodexAdapterStageLabels[value] || phenologyCodexAdapterStageLabels[value.toLowerCase()];
  }
  const min = gate && gate.min != null && Number.isFinite(Number(gate.min)) ? Number(gate.min) : null;
  const max = gate && gate.max != null && Number.isFinite(Number(gate.max)) && Number(gate.max) < 155 ? Number(gate.max) : null;
  if (min != null && max != null) return `${min}%..${max}%`;
  if (min != null) return `≥${min}%`;
  if (max != null) return `≤${max}%`;
  return phenologyCodexAdapterIsAsciiUnknown(value) ? '按规则判定' : value;
}

function phenologyCodexAdapterSeverityLabel(raw) {
  const value = String(raw == null ? '' : raw).trim();
  if (!value) return '';
  return phenologyCodexAdapterSeverityLabels[value] || phenologyCodexAdapterSeverityLabels[value.toLowerCase()]
    || (phenologyCodexAdapterIsAsciiUnknown(value) ? '常规烈度' : value);
}

function phenologyCodexAdapterSeverityCode(entry) {
  const raw = String(entry && (entry.severity || entry.severityLabel || (entry.rule && entry.rule.severity)) || '').trim();
  if (raw) {
    const label = phenologyCodexAdapterSeverityLabel(raw);
    return phenologyCodexAdapterSeverityCodes[label] || '';
  }
  const match = String(entry && (entry.body || entry.content) || '').match(/^\s*现象烈度\s*[:：]\s*([^\r\n]+)/m);
  return match ? (phenologyCodexAdapterSeverityCodes[phenologyCodexAdapterSeverityLabel(match[1])] || '') : '';
}

function phenologyCodexAdapterVolume(entry) {
  const raw = String(entry && (entry.volume || (entry.rule && entry.rule.volume)) || '').trim()
    || (String(entry && (entry.body || entry.content) || '').match(/^\s*现象归卷\s*[:：]\s*([^\r\n]+)/m) || [])[1]
    || '';
  if (!raw) return '';
  return raw;
}

function phenologyCodexAdapterValence(entry) {
  const candidates = [entry && entry.category, entry && entry.categoryLabel, entry && entry.rule && entry.rule.valence];
  for (const raw of candidates) {
    const value = String(raw == null ? '' : raw).trim();
    const label = phenologyCodexAdapterValenceLabels[value] || phenologyCodexAdapterValenceLabels[value.toLowerCase()];
    if (label) return label;
  }
  const match = String(entry && (entry.body || entry.content) || '').match(/^\s*现象(?:分类|性质)\s*[:：]\s*([^\r\n]+)/m);
  return match ? (phenologyCodexAdapterValenceLabels[match[1].trim()] || '') : '';
}

function phenologyCodexAdapterRequirements(entry) {
  const gates = entry && entry.rule && Array.isArray(entry.rule.slotGates) ? entry.rule.slotGates : [];
  const gateBySlot = new Map(gates.filter(Boolean).map(gate => [String(gate.slot || ''), gate]));
  const requirementRows = entry && Array.isArray(entry.requirements) ? entry.requirements.filter(Boolean) : [];
  const requirementSlots = new Set(requirementRows.map(row => String(row.slot || '')));
  const rows = requirementRows.length
    ? [...requirementRows, ...gates.filter(gate => gate && !requirementSlots.has(String(gate.slot || '')))]
    : gates;
  return rows.filter(Boolean).map(row => {
    const gate = gateBySlot.get(String(row.slot || '')) || {};
    const merged = Object.assign({}, gate, row, { stage: row.stage || gate.stage });
    return { ...merged, slotLabel: phenologyCodexAdapterSlotLabel(merged.slot), stageLabel: phenologyCodexAdapterStageLabel(merged.stage, merged) };
  });
}

function phenologyCodexAdapterTiming(entry) {
  return phenologyCodexAdapterRequirements(entry).map(row => `${row.slotLabel}·${row.stageLabel}`).join(' / ');
}

function phenologyCodexAdapterSafety(entry) {
  if (!entry) return null;
  const gate = entry.safetyGate || {};
  const rule = entry.rule || {};
  const minRaw = gate.min != null ? gate.min : (rule.safetyMin != null ? rule.safetyMin : null);
  const maxRaw = gate.max != null ? gate.max : (rule.safetyMax != null ? rule.safetyMax : null);
  const min = minRaw != null && Number.isFinite(Number(minRaw)) ? Number(minRaw) : null;
  const max = maxRaw != null && Number.isFinite(Number(maxRaw)) ? Number(maxRaw) : null;
  if (min == null && max == null) return null;
  return {
    min, max,
    label: min != null && max != null ? `安全度 ${min}–${max}` : (min != null ? `安全度 ≥ ${min}` : `安全度 ≤ ${max}`),
    met: typeof gate.met === 'boolean' ? gate.met : null,
    current: gate.value != null && Number.isFinite(Number(gate.value)) ? Math.round(Number(gate.value)) : null
  };
}

function phenologyCodexAdapterCooldown(entry, result) {
  const direct = Number(entry && entry.cooldownRemainingSlots);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const value = Number(result && result.cooldownRemainingSlots && (result.cooldownRemainingSlots[phenologyCodexAdapterIdentity(entry)] ?? result.cooldownRemainingSlots[entry && entry.name]));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function phenologyCodexAdapterGeo(api) {
  try {
    const value = api && api.environment && typeof api.environment.getEffectiveGeo === 'function' ? api.environment.getEffectiveGeo() : null;
    if (value && Array.isArray(value.regions)) return value;
  } catch (error) { /* Old hosts have no effective geography. */ }
  return { regions: [], regionById: {}, subRegionById: {}, subRegionRedirects: {}, legacyGeoRedirects: {} };
}

function phenologyCodexAdapterGeoList(entry, geo, presentation, api) {
  const geoLines = [];
  const rawBody = String(entry && (entry.body || entry.content) || '');
  for (const m of rawBody.matchAll(/^\s*(?:出现大区|出现子区|出现城市\/区域|适用大区|适用子区|常见地带|出现地貌)\s*[:：]\s*([^\r\n]+)/gm)) {
    const v = String(m[1] || '').trim();
    if (v && !/^(?:无|none|null|undefined)$/i.test(v)) geoLines.push(v);
  }
  return codexSearchBuildGeoTokens(entry, presentation, api, {
    effectiveGeo: geo,
    extraGeoTexts: geoLines
  });
}

function phenologyCodexAdapterSeason(entry, presentation) {
  const pres = presentation || {};
  const rule = entry && entry.rule || {};
  const allowed = pres.allowedMonths || (entry && entry.allowedMonths) || rule.months || [];
  const excluded = pres.excludedMonths || (entry && entry.excludedMonths) || rule.excludedMonths || [];
  if ((Array.isArray(allowed) && allowed.length) || (Array.isArray(excluded) && excluded.length)) return formatCodexMonthsDisplay(allowed, excluded);
  if (Array.isArray(rule.seasons) && rule.seasons.length) {
    const labels = rule.seasons.map(value => phenologyCodexAdapterSeasonLabels[value] || String(value)).filter(value => !phenologyCodexAdapterIsAsciiUnknown(value));
    if (labels.length) return labels.join('、');
  }
  const match = String(entry && (entry.body || entry.content) || '').match(/^\s*(?:时令倾向|时令|适用月份)\s*[:：]\s*([^\r\n]+)/m);
  return match && match[1].trim() ? formatCodexMonthsDisplay([], [], match[1].trim()) : '全年皆可';
}

function phenologyCodexAdapterRegionHint(entry, geo) {
  const rule = entry && entry.rule || {};
  const scope = entry && (entry.v2GeoScope || entry.geoScope) || rule.v2GeoScope || rule.geoScope || {};
  const regionIds = Array.from(new Set([...(Array.isArray(rule.regions) ? rule.regions : []), ...(Array.isArray(scope.regionIds) ? scope.regionIds : []), ...(Array.isArray(entry.wholeRegionIds) ? entry.wholeRegionIds : [])]));
  const subIds = Array.from(new Set([...(Array.isArray(rule.subRegions) ? rule.subRegions : []), ...(Array.isArray(scope.subRegions) ? scope.subRegions : []), ...(Array.isArray(entry.subRegionIds) ? entry.subRegionIds : [])]));
  const regionNames = regionIds.map(id => geo.regionById && geo.regionById[id] && (geo.regionById[id].shortName || geo.regionById[id].name)).filter(Boolean);
  const subNames = subIds.map(id => geo.subRegionById && geo.subRegionById[id] && geo.subRegionById[id].name).filter(Boolean);
  if (regionNames.length && subNames.length) return `${regionNames.slice(0, 4).join('、')}（${subNames.slice(0, 4).join('、')}${subNames.length > 4 ? '等' : ''}）`;
  if (regionNames.length) return regionNames.slice(0, 5).join('、') + (regionNames.length > 5 ? ' 等地' : '');
  if (subNames.length) return subNames.slice(0, 5).join('、') + (subNames.length > 5 ? ' 等地' : '');
  const match = String(entry && (entry.body || entry.content) || '').match(/^\s*(?:出现大区|出现子区|出现城市\/区域|适用大区|常见地带)\s*[:：]\s*([^\r\n]+)/m);
  return match && match[1].trim() && match[1].trim() !== '无' ? match[1].trim() : '待探索地域';
}

function phenologyCodexAdapterPresentation(api, entry) {
  const id = phenologyCodexAdapterIdentity(entry);
  if (!id || !api || !api.codex || typeof api.codex.getEntryPresentation !== 'function') return null;
  try { return resolveCodexEntryPresentation(api, 'phenology', entry); } catch (error) { return null; }
}

function phenologyCodexAdapterEncountered(entry, unlocked, result) {
  const id = phenologyCodexAdapterIdentity(entry);
  const name = String(entry && entry.name || '');
  return Boolean(entry && (entry.unlocked || entry.seen) || unlocked[id] || unlocked[name]
    || result && result.picked && (result.picked.id === entry.id || result.picked.name === entry.name)
    || phenologyCodexAdapterCooldown(entry, result) > 0);
}

function phenologyCodexAdapterUnlocked(UI, api, result) {
  const unlocked = Object.create(null);
  const revoked = UI && UI.phenologyRevokedManual || {};
  const merge = (source, filterRevoked) => {
    if (Array.isArray(source) || source instanceof Set) source.forEach(id => { if (id) unlocked[String(id)] = true; });
    else if (source && typeof source === 'object') Object.keys(source).forEach(id => { if (source[id]) unlocked[id] = true; });
    if (filterRevoked !== false) Object.keys(unlocked).forEach(id => { if (revoked[id] || revoked[id.replace(/^phenology:/, '')]) delete unlocked[id]; });
  };
  try {
    const domCodex = awLoreCachedDomainCodex(api, 'phenology', null);
    merge(domCodex && (domCodex.unlocked || domCodex.seen || domCodex.items), true);
  } catch (error) { /* unavailable in old hosts */ }
  try {
    const progress = api && api.codex && typeof api.codex.getDomainProgress === 'function' ? api.codex.getDomainProgress('phenology') : null;
    merge(progress && (progress.unlocked || progress.seen || progress.items), true);
    if (progress) Object.keys(unlocked).forEach(id => { if (revoked[id] || revoked[id.replace(/^phenology:/, '')]) delete unlocked[id]; });
  } catch (error) { /* unavailable in old hosts */ }
  if (result) {
    merge(result.unlocked, true);
    if (result.journalState) merge(result.journalState.unlocked, true);
  }
  merge(UI && UI.phenologyUnlocked, false);
  return unlocked;
}

function phenologyCodexAdapterMatchesTrend(entry, trend) {
  if (!trend || trend === 'all') return true;
  if (trend === 'safety') return Boolean(phenologyCodexAdapterSafety(entry));
  const rows = phenologyCodexAdapterRequirements(entry);
  if (trend === 'stable') return rows.some(row => ['stable', 'low_calm', 'trough', 'unguarded'].includes(String(row.stage || '').toLowerCase()));
  return rows.some(row => row.slot === trend);
}

function phenologyCodexAdapterClearPeek(UI, pageState) {
  if (pageState) clearPagePeek(pageState);
  if (UI) {
    UI.phenologyPeekEntryId = '';
    UI.phenologyPeekImageId = '';
    if (UI.phenologyPeekFields && typeof UI.phenologyPeekFields.clear === 'function') UI.phenologyPeekFields.clear();
  }
}

function phenologyCodexAdapterEnsureState(UI, pageState) {
  const st = ensureCanonicalPageState(pageState, UI, 'phenology');
  if (UI) {
    if (!UI.phenologyManualLights || typeof UI.phenologyManualLights !== 'object') UI.phenologyManualLights = {};
    if (!UI.phenologyRevokedManual || typeof UI.phenologyRevokedManual !== 'object') UI.phenologyRevokedManual = {};
  }
  return st;
}

function phenologyCodexAdapterResolveState(ctx, extraOpts) {
  const opts = ctx && ctx.opts || {};
  const supplied = extraOpts && extraOpts.phenologyState;
  if (supplied) return supplied;
  try {
    const value = awLoreCachedEvaluatedState(opts.api, 'phenology', null);
    if (value) return value;
  } catch (error) { /* Compatibility with pre-domain hosts; no invented probability data. */ }
  return typeof opts.getPhenology === 'function' ? opts.getPhenology() : {};
}

function phenologyCodexAdapterBuildView(ctx, rawPageState, extraOpts) {
  const UI = ctx && ctx.UI || {};
  const pageState = ensureCanonicalPageState(rawPageState, UI, 'phenology');
  const opts = ctx && ctx.opts || {};
  const result = phenologyCodexAdapterResolveState(ctx, extraOpts) || {};
  const rawEntries = Array.isArray(result.entries) ? result.entries : [];
  const packFiltered = filterEntriesByActivePack(rawEntries, 'phenology', ctx);
  const entries = packFiltered.entries;
  const eligible = Array.isArray(result.eligible) ? result.eligible : [];
  const eligibleIds = new Set(eligible.map(phenologyCodexAdapterIdentity).filter(Boolean));
  const probabilities = result.probabilities && typeof result.probabilities === 'object' ? result.probabilities : {};
  const hasProbabilityMap = Object.keys(probabilities).length > 0;
  const fallbackWeightTotal = entries.reduce((sum, entry) => sum + Math.max(0, Number(entry && entry.baseWeight) || 0), 0);
  const geo = phenologyCodexAdapterGeo(opts.api);
  const regionInfo = codexResolveCurrentRegionInfo(UI, opts.api, opts, geo);
  const unlocked = phenologyCodexAdapterUnlocked(UI, opts.api, result);
  const picked = result.picked || null;
  const browseAll = pageState && pageState.browseAll !== undefined ? Boolean(pageState.browseAll) : Boolean(UI.phenologyBrowseAll);
  const volume = pageState && pageState.volume || UI.phenologyVolumeFilter || 'all';
  const valence = pageState && pageState.valence || UI.phenologyValenceFilter || 'all';
  const severity = pageState && pageState.severity || UI.phenologySeverityFilter || 'all';
  const trend = pageState && pageState.trend || UI.phenologyTrendFilter || 'all';
  const onlyHere = Boolean(UI.codexHereOnly || UI.phenologyOnlyHere || (pageState && pageState.onlyHere));
  const rawSearch = String(pageState && pageState.search || '');
  const hasSearch = Boolean(rawSearch.trim());
  const sortMode = resolveCodexDomainSortMode(UI, 'phenology', pageState);
  const rows = entries.map((entry, catalogIndex) => {
    const id = phenologyCodexAdapterIdentity(entry);
    const presentation = phenologyCodexAdapterPresentation(opts.api, entry) || {};
    const encountered = phenologyCodexAdapterEncountered(entry, unlocked, result);
    const probabilityRaw = probabilities[id] ?? probabilities[entry.name] ?? presentation.probFrac;
    const hasRawProbability = probabilityRaw != null && Number.isFinite(Number(probabilityRaw));
    const fallbackProbability = !hasProbabilityMap && eligibleIds.has(id) && fallbackWeightTotal > 0
      ? Math.max(0, Number(entry.baseWeight) || 0) / fallbackWeightTotal : 0;
    const probability = hasRawProbability ? Math.max(0, Number(probabilityRaw)) : fallbackProbability;
    const activeHere = typeof presentation.activeHere === 'boolean' ? presentation.activeHere
      : (typeof entry.activeHere === 'boolean' ? entry.activeHere : (Array.isArray(result.eligible) ? eligibleIds.has(id) : Boolean(entry.active)));
    const peekView = resolveEntryPeekView(pageState, id, encountered, browseAll);
    const peeked = Boolean(peekView.full || peekView.title);
    const unmaskedFallback = !entry.rule && !entry.body && !entry.content && !entry.w3;
    const revealed = Boolean(browseAll || encountered || peekView.isRevealed || unmaskedFallback);
    const fullBody = Boolean(browseAll || encountered || peekView.full || unmaskedFallback);
    const volumeLabel = phenologyCodexAdapterVolume(entry);
    const valenceLabel = phenologyCodexAdapterValence(entry) || '现象';
    const requirements = phenologyCodexAdapterRequirements(entry);
    const season = phenologyCodexAdapterSeason(entry, presentation);
    const geoList = phenologyCodexAdapterGeoList(entry, geo, presentation, opts.api);
    const geoTokens = geoList.join(' ');
    const matchesRegionHere = regionInfo.hasRegion
      && matchesCurrentRegion(entry, regionInfo.regionId, { api: opts.api, effectiveGeo: geo, presentation });
    const filterPass = (volume === 'all' || volumeLabel === volume)
      && (valence === 'all' || valenceLabel === valence)
      && (!onlyHere || matchesRegionHere)
      && (severity === 'all' || phenologyCodexAdapterSeverityCode(entry) === severity)
      && phenologyCodexAdapterMatchesTrend(entry, trend);
    let searchMatch = { matched: true, tier: 0, rank: 0 };
    if (filterPass && hasSearch) {
      const manualMap = (UI.phenologyManualLights && UI.phenologyManualLights[id]) || {};
      const extraParts = [
        phenologyCodexAdapterSeverityLabel(entry.rule && entry.rule.severity),
        requirements.map(row => `${row.slotLabel} ${row.stageLabel}`).join(' '),
        season,
        ...(entry.worldTags || [])
      ];
      if (fullBody) {
        extraParts.push(entry.summary || '', entry.body || entry.content || '');
      } else if (Object.keys(manualMap).length > 0 || peekView.fields.size > 0) {
        extractLoreFragmentList(entry.body || entry.content || '', entry.name, entry.summary, entry).forEach(frag => {
          if (frag && (manualMap[frag.key] || peekView.fields.has(frag.key))) extraParts.push(frag.label || '', frag.text || '');
        });
      }
      searchMatch = codexSearchEvaluate(rawSearch, {
        primaryNames: revealed ? [entry.name] : [],
        aliases: revealed ? codexSearchEntryAliases(entry) : [],
        titles: revealed ? [volumeLabel, valenceLabel] : [volumeLabel, valenceLabel, `未知${volumeLabel || valenceLabel}现象`],
        geo: geoList,
        extra: extraParts
      });
    }
    const visible = filterPass && searchMatch.matched;
    const admissionForSort = presentation?.admission || entry.admission || null;
    return {
      entry, id, presentation, encountered, probability, activeHere, revealed, peeked, volumeLabel, valenceLabel,
      requirements, season, geoTokens, visible, catalogIndex, cooldown: phenologyCodexAdapterCooldown(entry, result),
      picked: Boolean(picked && (picked.id === entry.id || picked.name === entry.name)),
      sortMeta: {
        pinTop: Boolean(picked && (picked.id === entry.id || picked.name === entry.name)),
        codexOnly: Boolean(admissionForSort && (admissionForSort.poolEligible === false || admissionForSort.channel === 'codex_only')),
        inHerePool: activeHere || probability > 0,
        probFrac: probability,
        isRevealed: revealed,
        isCollected: encountered,
        publicTitle: revealed ? String(entry.name || id) : '',
        macroCategory: volumeLabel || valenceLabel,
        searchTier: searchMatch.tier,
        searchRank: searchMatch.rank,
        catalogIndex
      }
    };
  });
  const filtered = sortCodexDirectoryEntries(rows.filter(row => row.visible), {
    mode: sortMode,
    extractMeta: row => row.sortMeta
  });
  const probabilityTotal = rows.reduce((sum, row) => sum + row.probability, 0);
  const passCount = rows.filter(row => row.probability > 0 || (!hasProbabilityMap && eligibleIds.has(row.id))).length;
  const emptyProbability = Number(result.auditDraw && result.auditDraw.emptyProbability);
  const poolFraction = Number.isFinite(emptyProbability) ? Math.max(0, 1 - emptyProbability) : Math.min(1, probabilityTotal);
  const volumes = Array.from(new Set([...phenologyCodexAdapterVolumes, ...rows.map(row => row.volumeLabel).filter(Boolean)]));
  return { UI, pageState, opts, result, entries, rows, filtered, browseAll, volume, valence, severity, trend, onlyHere, regionInfo,
    volumes, geo, picked, poolFraction, passCount, encounteredCount: rows.filter(row => row.encountered).length,
    showMergeToggle: packFiltered.showMergeToggle,
    gaugesExpanded: pageState && pageState.gaugesExpanded !== undefined ? Boolean(pageState.gaugesExpanded) : Boolean(UI.phenologyGaugesExpanded) };
}

function phenologyCodexAdapterGaugeHtml(view, selectedRow) {
  const selected = selectedRow || view.selected;
  const dimensions = phenologyCodexAdapterSlotIds.map(id => {
    const slot = view.result.slots && view.result.slots[id] || {};
    const requirement = selected && selected.requirements.find(row => row.slot === id);
    return { id, label: phenologyCodexAdapterSlotLabels[id], value: Number(slot.value) || 0,
      threshold: requirement && (requirement.min ?? requirement.max) != null ? (requirement.min ?? requirement.max) : (slot.threshold ?? 75),
      focused: Boolean(requirement), trend: slot.trend || 'steady' };
  });
  const mini = dimensions.map(dim => {
    const value = Math.round(Math.max(0, Math.min(155, dim.value)));
    return `<span class="aw-pheno-mini-slot${dim.focused ? ' is-focused' : ''}${value > 100 ? ' is-supercritical' : ''}" data-aw-pheno-mini-slot="${esc(dim.id)}">${esc(dim.label)} ${value}%${dim.trend === 'rising' ? '↑' : dim.trend === 'falling' ? '↓' : ''}</span>`;
  }).join('');
  return renderNDimViewHtml({ renderer: 'vertical-gauges', theme: view.UI.codexTheme || 'journal', panelAttrs: 'data-aw-phenology-panel="1"',
    title: '◎ 五槽蓄压与现象投射', toggle: { attr: 'data-aw-pheno-gauges-toggle="1"', expanded: view.gaugesExpanded,
      title: '点击展开或收起完整五槽蓄压柱状图与现象投射提示', labelHtml: `<b>◎ 五槽</b> ${mini}`, hintText: view.gaugesExpanded ? '收起详情 ▴' : '展开详情 ▾' },
    dimensions, cue: view.result.projection && view.result.projection.cue || '' });
}

function phenologyCodexAdapterRequirementsHtml(row) {
  const parts = row ? row.requirements.map(req => {
    const hasMax = req.max != null && Number(req.max) < 155;
    const threshold = req.min != null && hasMax ? `${req.min}%..${req.max}%` : req.min != null ? `≥${req.min}%` : hasMax ? `≤${req.max}%` : req.stageLabel;
    return `<div>${esc(req.slotLabel)} ${esc(threshold)} · ${req.met ? '已达成' : '未达成'}</div>`;
  }) : [];
  const safety = row && phenologyCodexAdapterSafety(row.entry);
  if (safety) parts.push(`<div data-aw-pheno-req-safety="1">${esc(safety.label)}${safety.current != null ? `（当前 ${safety.current}）` : ''}${safety.met != null ? (safety.met ? ' · 已达成' : ' · 未达成') : ''}</div>`);
  return parts.join('') || '<div class="aw-note-muted">无固定五槽数值硬锁，在对应地域与时令下即可自然触发。</div>';
}

function phenologyCodexAdapterPills(row, view) {
  if (!row) return '';
  const entry = row.entry;
  const pills = [];
  if (row.volumeLabel) pills.push(`<span class="aw-tag-pill" data-aw-pheno-volume="1">${esc(row.volumeLabel)}</span>`);
  pills.push(`<span class="aw-tag-pill">性质：${esc(row.valenceLabel)}</span>`);
  const admission = row.presentation.admission || entry.admission;
  const severity = phenologyCodexAdapterSeverityLabel(entry.rule && entry.rule.severity || entry.severity);
  if (admission && admission.poolEligible === false) {
    pills.push(`<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(admission.badgeText || '仅图鉴 · 不随机刷新')}</span>`);
  } else if (severity) {
    pills.push(`<span class="aw-tag-pill">烈度：${esc(severity)}</span>`);
  }
  pills.push(`<span class="aw-tag-pill">${row.encountered ? '已收录' : '未收录'}</span>`);
  return pills.slice(0, 4).join('');
}

function phenologyCodexAdapterDetailParamsHtml(row, isMasked) {
  if (!row) return '';
  const entry = row.entry;
  const rows = [];
  const timing = row.requirements.map(req => `${req.slotLabel}·${req.stageLabel}`).join(' / ');
  if (timing && !isMasked) rows.push(`<div><span class="aw-lore-chip">显现时机</span><span data-aw-pheno-timing="1">${esc(timing).replace(/&gt;/g, '>')}</span></div>`);
  const admission = row.presentation.admission || entry.admission;
  const severity = phenologyCodexAdapterSeverityLabel(entry.rule && entry.rule.severity || entry.severity);
  if (admission && admission.poolEligible === false && severity) {
    rows.push(`<div><span class="aw-lore-chip">现象烈度</span><span>${esc(severity)}</span></div>`);
  }
  const safety = phenologyCodexAdapterSafety(entry);
  if (safety) rows.push(`<div><span class="aw-lore-chip">安全门槛</span><span data-aw-pheno-safety-gate="1">${esc(safety.label)}</span></div>`);
  const aftermathEffects = Array.isArray(entry.crossTickEffects) ? entry.crossTickEffects
    : (Array.isArray(entry.rule && entry.rule.crossTickEffects) ? entry.rule.crossTickEffects : []);
  if (aftermathEffects.length) {
    const effectText = aftermathEffects.map(effect => {
      const axis = String(effect && effect.axis || '').replace(/^axis\./, '');
      const label = phenologyCodexAdapterSlotLabel(axis);
      const offset = Number(effect && effect.offset);
      return `${label} ${Number.isFinite(offset) ? (offset > 0 ? `+${offset}` : String(offset)) : '—'}`;
    }).join(' · ');
    rows.push(`<div><span class="aw-lore-chip">余韵影响</span><span data-aw-pheno-aftermath-effects="1">${esc(effectText)}</span></div>`);
  }
  if (row.revealed && entry.baseWeight != null) {
    rows.push(`<div><span class="aw-lore-chip">基础权重</span><span>${esc(String(entry.baseWeight))}</span></div>`);
  }
  if (row.cooldown > 0) {
    rows.push(`<div><span class="aw-lore-chip">冷却状态</span><span data-aw-pheno-cooldown="1">冷却余韵 · 剩 ${esc(String(row.cooldown))} 时段</span></div>`);
  }
  return rows.length ? `<div class="aw-lore-meta aw-pheno-params-box">${rows.join('')}</div>` : '';
}

function phenologyCodexAdapterCuePayload(row, view) {
  if (!row) return null;
  return { domain: 'phenology', id: row.entry.entryId ?? row.entry.id ?? row.entry.w3Id ?? row.entry.name,
    name: row.entry.name, region: phenologyCodexAdapterRegionHint(row.entry, view.geo), tier: row.volumeLabel || row.valenceLabel,
    groupName: row.volumeLabel ? `世界现象 · ${row.volumeLabel}` : '世界现象', noteText: row.entry.summary || row.entry.body || row.entry.content || '' };
}

function phenologyCodexAdapterArticle(row, view) {
  if (!row) {
    const emptyMsg = view && view.onlyHere && view.regionInfo && !view.regionInfo.hasRegion
      ? '暂未获取到当前所在地，关闭「当前地区」筛选即可浏览全部现象词条。'
      : (view && view.onlyHere && view.regionInfo
        ? `当前所在大区（${esc(view.regionInfo.regionName)}）与筛选条件下暂无匹配的现象词条。`
        : '当前筛选条件下暂无匹配的现象词条。');
    const resetBtn = view && view.onlyHere
      ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-cx="reset-here-only">查看全部地区</button></div>'
      : '';
    const emptyHtml = `${phenologyCodexAdapterGaugeHtml(view, null)}<div class="aw-note-muted" style="margin-top:8px">${emptyMsg}${resetBtn}</div>`;
    return { emptyHtml, entry: null };
  }
  const entry = row.entry;
  const UI = view.UI;
  const maskedTitle = `??? · 未知${row.volumeLabel || row.valenceLabel}现象`;
  const peekView = resolveEntryPeekView(view.pageState, row.id, row.encountered, view.browseAll);
  const isMasked = peekView.isLockedBase;
  const partial = peekView.partial;
  const titlePeeked = peekView.title;
  const fullPeeked = peekView.full;
  const imagePeeked = Boolean(isMasked && !fullPeeked && peekView.image);
  const imageUrl = entry.imageUrl || entry.imageUrls?.[0] || '';
  const imageHtml = imageUrl ? renderCodexIllustrationHtml({ imageUrl, images: entry.images, title: entry.name, maskedTitle: `${maskedTitle} · 临时偷看原图`,
    concealed: isMasked && !fullPeeked, isPeekedImage: imagePeeked, nameRevealed: !isMasked || titlePeeked,
    wrapAttrs: 'data-aw-pheno-img-wrap="1"', imgAttrs: 'data-aw-pheno-img="1"' }) : '';
  const regionHint = phenologyCodexAdapterRegionHint(entry, view.geo);
  const gauges = phenologyCodexAdapterGaugeHtml(view, row);
  const requirements = phenologyCodexAdapterRequirementsHtml(row);
  const timing = row.requirements.map(req => `${req.slotLabel}·${req.stageLabel}`).join(' / ');
  const clueMap = view.pageState && view.pageState.expandedClues || UI.phenologyExpandedClues || {};
  const clueExpanded = Boolean(clueMap[entry.id || entry.name]);
  const clueHtml = `<button type="button" class="aw-chip ${clueExpanded ? 'aw-chip--on' : ''}" data-aw-pheno-clue-toggle="1">${clueExpanded ? '收起触发细则 ▴' : '查看如何触发 ▾'}</button>${clueExpanded ? `<div class="aw-lore-meta" data-aw-pheno-mask-reqs="1" style="margin-top:6px"><div class="aw-lore-lbl">触发门槛与引导线索</div>${requirements}</div>` : ''}`;
  const domCodex = awLoreCachedDomainCodex(view.opts && view.opts.api, 'phenology', null) || {};
  const strippedId = String(row.id || '').replace(/^phenology:/, '');
  const manualMap = UI.phenologyManualLights && UI.phenologyManualLights[row.id] || {};
  const manualFromBackend = Boolean(domCodex.manualUnlocked && (domCodex.manualUnlocked[row.id] || domCodex.manualUnlocked[strippedId] || domCodex.manualUnlocked[entry.name]));
  const manual = Boolean(manualFromBackend || (UI.phenologyUnlocked && (UI.phenologyUnlocked[row.id] || UI.phenologyUnlocked[strippedId] || UI.phenologyUnlocked[entry.name])) || Object.keys(manualMap).length);
  const natural = Boolean(entry.unlocked || entry.seen || (!manual && row.encountered));
  const canRetract = manual && !natural && !view.browseAll;
  const titleHtml = !isMasked
    ? (canRetract ? `<div class="aw-card-title" data-aw-pheno-title="manual"><button type="button" class="aw-creature-fragment aw-creature-fragment--manual aw-creature-title-btn" data-aw-codex-title-mask="1" data-aw-pheno-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="manual" aria-pressed="true" title="已手动点亮收录 · 点击撤回并盖回遮罩">${esc(entry.name)}</button></div>` : `<div class="aw-card-title">${esc(entry.name)}</div>`)
    : (titlePeeked ? `<div class="aw-card-title" data-aw-pheno-title="peek"><button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-codex-title-mask="1" data-aw-pheno-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" title="点击盖回遮罩"><span>${esc(entry.name)}</span><span class="aw-peek-rehide-note aw-peek-rehide-note--inline">临时偷看 · 点击盖回</span></button></div>` : `<div class="aw-card-title"><button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-codex-title-mask="1" data-aw-pheno-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="${esc(maskedTitle)}：临时偷看真名" title="点击临时翻开真名"><span class="aw-creature-mask" aria-hidden="true"></span></button><span>${esc(maskedTitle)}</span></div>`);
  const content = entry.body || entry.content || '';
  const fragments = extractLoreFragmentList(content, entry.name, entry.summary, entry);
  const dossierHtml = isMasked && !fullPeeked
    ? formatLoreFragmentSections(content, entry.name, entry.summary, UI.codexTheme, { domain: 'phenology', entry, mode: 'peek', canReveal: true,
      manual: manualMap, encounter: false, peek: peekView.fields, browseAll: false,
      extraSections: [{ key: 'trigger_reqs', label: '五槽与触发条件', style: 'aw-lore-sec', icon: '◈', text: `${timing || '随当地环境气机自然演化'} ｜ 地域：${regionHint} ｜ 时令：${row.season}`, html: requirements }] })
    : (content ? formatLoreSections(content, entry.name, entry.summary, UI.codexTheme, entry) : `<div class="aw-lore-quote"><div class="aw-lore-lbl">景象</div><div>${esc(entry.summary || '暂无景象描述。')}</div></div>`);
  const paramsHtml = phenologyCodexAdapterDetailParamsHtml(row, isMasked);
  const triggerGuideHtml = renderCodexTriggerGuideHtml({ domain: 'phenology', entry, presentation: row.presentation });
  const summaryHtml = isMasked
    ? `<div data-aw-pheno-gauge-host="1">${gauges}</div>${paramsHtml}<div class="aw-lore-meta" data-aw-pheno-mask-hint="1"><div><span class="aw-lore-chip">所属归卷</span><span>${esc(row.volumeLabel || '未分卷')} · ${esc(row.valenceLabel)}</span></div><div><span class="aw-lore-chip">出没地域</span><span>${esc(regionHint)}</span></div><div><span class="aw-lore-chip">趋势方向</span><span data-aw-pheno-timing="1">${esc(timing || '随当地环境气机自然演化')}（时令：${esc(row.season)}）</span></div></div>${triggerGuideHtml}`
    : `<div data-aw-pheno-gauge-host="1">${gauges}</div>${paramsHtml}<div class="aw-lore-meta"><div class="aw-lore-lbl">现象规则与触发门槛</div>${requirements}</div>${triggerGuideHtml}`;
  const hookSpec = isMasked ? { mode: 'explore', title: '探索提示', text: '前往对应地域并在相应气候与生态趋势下历练，本条目将在故事命中后自动揭晓。顶部「告诉正文」只投递下一轮线索，可随时撤回；下方补录只改变本条目收录状态。', extraHtml: clueHtml, manualBtnLabel: '手动补录图鉴', manualBtnAttrs: 'data-aw-pheno-manual-record="1"' }
    : (manual && !natural ? { mode: 'manual_recorded', title: '收录提示', text: '本条目为手动补录，未向故事正文投递任何内容。', manualBtnLabel: '撤回手动补录', manualBtnAttrs: 'data-aw-pheno-manual-record="1"' } : { mode: 'hidden' });
  return { title: entry.name, entry, entryId: row.id, name: entry.name, content, summary: entry.summary || '', fragments,
    masked: isMasked, maskedTitle, peekState: Boolean(fullPeeked || partial), dossierHtml, summaryHtml, tagPillsHtml: phenologyCodexAdapterPills(row, view),
    titleHtml, illustrationHtml: imageHtml, illustrationSpec: { title: entry.name, maskedTitle: `${maskedTitle} · 临时偷看原图`, subtitle: row.volumeLabel ? `${row.volumeLabel} · ${row.valenceLabel}` : row.valenceLabel },
    hookSpec, manualRecord: { manualBtnLabel: hookSpec.manualBtnLabel, manualBtnAttrs: hookSpec.manualBtnAttrs },
    rootAttrs: `data-aw-phenology-detail="1"${isMasked ? ' data-aw-pheno-masked="1"' : ''}`,
    rootClass: `aw-lore-sec aw-phenology-detail${isMasked ? ' aw-phenology-detail--masked' : ''}`,
    cuePayload: phenologyCodexAdapterCuePayload(row, view), _row: row, _manual: manual, _natural: natural };
}

function phenologyCodexAdapterPoolText(view) {
  if (!view.entries.length) return '本区触发概率 0% · 随机池数量：0（未启用现象世界书）';
  if (view.passCount === 0) return '本区触发概率 0% · 随机池数量：0（当前区域与五槽无达标候选）';
  return `本区触发概率 ${formatEncounterPercent(view.poolFraction)} · 随机池数量：${view.passCount}（以下按概率抽取）`;
}

function phenologyCodexAdapterDirectoryRow(row, index, selectedId) {
  const entry = row.entry;
  const revealed = row.revealed;
  const token = revealed ? row.id : `masked:${index}`;
  const admission = row.presentation.admission || entry.admission;
  const codexOnly = admission && admission.poolEligible === false;
  const badge = row.picked ? 'picked' : row.cooldown > 0 ? 'cooldown' : row.peeked ? 'peeked' : row.activeHere ? 'active' : 'charging';
  const badgeText = codexOnly ? (admission.badgeText || '仅图鉴 · 不随机刷新') : `本区概率 ${formatEncounterPercent(row.cooldown > 0 ? 0 : row.probability)}`;
  const isGuaranteedMasked = !revealed && ((row.presentation && row.presentation.scheduleKind === 'guaranteed_scene') || entry.scheduleKind === 'guaranteed_scene' || (admission && admission.scheduleKind === 'guaranteed_scene'));
  return { id: token, entryId: row.id, pickAttrName: 'data-aw-phenology-pick', pickAttrValue: token,
    active: row.id === selectedId, locked: !revealed, title: revealed ? entry.name : `??? · 未知${row.volumeLabel || row.valenceLabel}现象`,
    ...(isGuaranteedMasked ? { extraClass: 'aw-codex-item--guaranteed-masked', extraAttrs: 'data-aw-guaranteed-masked="1"' } : {}),
    subtitle: row.volumeLabel ? `[${row.volumeLabel}·${row.valenceLabel}]` : `[${row.valenceLabel}]`, collected: row.encountered,
    probFrac: row.probability, pinTop: row.picked, sortMeta: row.sortMeta,
    badgeHtml: `<span class="aw-tag-pill" data-aw-pheno-badge="${badge}"${codexOnly ? ' data-aw-admission-badge="codex_only"' : ''}>${esc(badgeText)}</span>` };
}

const DEFAULT_PHENO_VOLUMES = phenologyCodexAdapterVolumes;
const buildView = phenologyCodexAdapterBuildView;
const clearPeek = phenologyCodexAdapterClearPeek;
const ensureState = phenologyCodexAdapterEnsureState;
const identity = phenologyCodexAdapterIdentity;
const article = phenologyCodexAdapterArticle;
const cuePayload = phenologyCodexAdapterCuePayload;
const directoryRow = phenologyCodexAdapterDirectoryRow;
const gaugeHtml = phenologyCodexAdapterGaugeHtml;
const poolText = phenologyCodexAdapterPoolText;
const regionHint = phenologyCodexAdapterRegionHint;
const requirementsHtml = phenologyCodexAdapterRequirementsHtml;
const timing = phenologyCodexAdapterTiming;
const safety = phenologyCodexAdapterSafety;
const volume = phenologyCodexAdapterVolume;
const valence = phenologyCodexAdapterValence;

module.exports = {
  DEFAULT_PHENO_VOLUMES,
  buildView,
  clearPeek,
  ensureState,
  identity,
  article,
  cuePayload,
  directoryRow,
  gaugeHtml,
  poolText,
  regionHint,
  timing,
  safety,
  volume,
  valence
};
