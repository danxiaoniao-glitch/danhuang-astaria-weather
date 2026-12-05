const { esc } = require('../host/domUtils');
const { resolveCodexOwnerDoc } = require('../host/docBridge');
const {
  cleanIllustrationUrl,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  readPureChassisGuard,
  confirmCodexReset,
  isCodexCueActive,
  unlockAndShareCodexEntry,
  revokeCodexManualEntries,
  openCodexConfirmDialog,
  dismissCodexConfirmDialog,
  toggleStoryShareForUnlockedEntry,
  askCodexInStory,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes } = require('../units/directoryTreeUnit');
const { sortCodexDirectoryEntries, resolveCodexDomainSortMode, setCodexDomainSortMode } = require('../units/directorySortUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSegmentedPolicyHtml, bindSegmentedPolicyEvents, updateWorkbenchFilterBar } = require('../units/filterToolbarUnit');
const {
  formatLoreSections,
  extractLoreFragmentList,
  formatLoreFragmentSections,
  resolveCodexEntryPresentation,
  formatCodexMonthsDisplay,
  formatCodexPeriodsDisplay,
  formatCodexBiomesDisplay,
  renderCodexDetailCard
} = require('../units/loreArticleUnit');
const { normalizeMacroCategory } = require('../../loreScanner');
const { poolAdmMatchGeo } = require('../../poolAdmission');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../regions');
const { getEffectiveGeo } = require('../../effectiveGeo');

const DEFAULT_PHENO_VOLUMES = ['自然', '生态', '人文社会'];
const PHENOLOGY_EMPTY_WEIGHT_FALLBACK = 2.2;
const PHENO_DOWN_WEIGHT_MULT = 0.04;
const PHENO_UP_WEIGHT_MULT = 4;

function isPhenologyPrototypePlaceholder(entry) {
  return Boolean(entry && !entry.rule && !entry.body && !entry.content && !entry.w3);
}

function createPhenologyCodexPage(ctx) {
  const baseCtx = ctx || {};
  const VALENCE_LABELS = {
    good: '良性',
    neutral: '中性',
    bad: '恶性',
    '好': '良性',
    '中': '中性',
    '坏': '恶性',
    '良性': '良性',
    '中性': '中性',
    '恶性': '恶性'
  };
  const SLOT_LABELS = {
    heat: '炽暖',
    cold: '严寒',
    drought: '旱燥',
    mana: '魔力',
    imbalance: '失衡',
    safety: '安全度',
    'axis.safety': '安全度',
    stable: '平稳',
    calm: '平稳',
    none: '平稳'
  };
  const STAGE_LABELS = {
    low: '低[45..64]',
    mid: '中[65..87]',
    high: '高[>=88]',
    stable: '平稳[低位]',
    trough: '低谷[0..35)',
    low_calm: '低平[0..45)',
    receding_low: '消退[0..55)',
    unguarded: '未盛[0..65)',
    gentle: '温和[25..65)',
    secondary: '副势[>=45]',
    gradual: '渐浓[45..88)',
    severe_high: '爆发[>=82]',
    extreme_high: '爆发[>=98]',
    custom: '精确区间',
    '低平稳定': '低平稳定',
    '趋势渐浓': '趋势渐浓',
    '积压爆发': '积压爆发'
  };
  const SEVERITY_LABELS = {
    trace: '极轻度',
    light: '轻度',
    moderate: '中度',
    severe: '剧烈',
    extreme: '极端剧烈',
    '极轻度': '极轻度',
    '轻度': '轻度',
    '中度': '中度',
    '剧烈': '剧烈',
    '极度剧烈': '极端剧烈',
    '极端剧烈': '极端剧烈'
  };
  const SEVERITY_CODES_BY_LABEL = {
    '极轻度': 'trace',
    '轻度': 'light',
    '中度': 'moderate',
    '剧烈': 'severe',
    '极端剧烈': 'extreme'
  };
  const GATE_MODE_LABELS = {
    sanctuary: '结界',
    city: '聚落',
    wild: '荒野'
  };
  const EFFECT_AXIS_LABELS = {
    'axis.safety': '安全度',
    'slot.heat': '炽暖',
    'slot.cold': '严寒',
    'slot.drought': '旱燥',
    'slot.mana': '魔力',
    'slot.imbalance': '生态失衡'
  };
  const SEASON_LABELS = {
    spring: '春季',
    summer: '夏季',
    autumn: '秋季',
    fall: '秋季',
    winter: '冬季',
    0: '春季',
    1: '夏季',
    2: '秋季',
    3: '冬季'
  };

  function formatEncounterPercent(fraction) {
    const f = Number.isFinite(Number(fraction)) ? Math.max(0, Number(fraction)) : 0;
    const pct = f * 100;
    return `${pct > 0 && pct < 0.01 ? '<0.01' : Number(pct.toFixed(2))}%`;
  }

  function isUnmappedAsciiToken(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return true;
    const low = s.toLowerCase();
    if (low === 'unknown' || low === 'undefined' || low === 'null' || low === 'nan' || low === 'none') return true;
    return /^[a-z0-9_.-]+$/i.test(s);
  }

  function formatSlotLabel(rawSlot) {
    const s = String(rawSlot == null ? '' : rawSlot).trim();
    if (SLOT_LABELS[s]) return SLOT_LABELS[s];
    if (SLOT_LABELS[s.toLowerCase()]) return SLOT_LABELS[s.toLowerCase()];
    if (isUnmappedAsciiToken(s)) return '未指定趋势';
    return s;
  }

  function formatStageLabel(rawStage, gate) {
    const st = String(rawStage == null ? '' : rawStage).trim();
    if (STAGE_LABELS[st]) return STAGE_LABELS[st];
    if (STAGE_LABELS[st.toLowerCase()]) return STAGE_LABELS[st.toLowerCase()];
    if (gate && typeof gate === 'object') {
      const hasMin = gate.min != null && Number.isFinite(Number(gate.min));
      const hasMax = gate.max != null && Number.isFinite(Number(gate.max)) && Number(gate.max) < 155;
      if (hasMin && hasMax) return `${Number(gate.min)}%..${Number(gate.max)}%`;
      if (hasMin) return `≥${Number(gate.min)}%`;
      if (hasMax) return `≤${Number(gate.max)}%`;
    }
    if (isUnmappedAsciiToken(st)) return '按规则判定';
    return st;
  }

  function formatSeverityLabel(rawSev) {
    const s = String(rawSev == null ? '' : rawSev).trim();
    if (!s) return '';
    if (SEVERITY_LABELS[s]) return SEVERITY_LABELS[s];
    if (SEVERITY_LABELS[s.toLowerCase()]) return SEVERITY_LABELS[s.toLowerCase()];
    if (isUnmappedAsciiToken(s)) return '常规烈度';
    return s;
  }

  function resolveSeverityCode(entry) {
    if (!entry) return '';
    const raw = String((entry.rule && entry.rule.severity) || entry.severity || entry.severityLabel || '').trim();
    if (!raw) {
      const body = String(entry.body || entry.content || '');
      const m = body.match(/^\s*现象烈度\s*[:：]\s*([^\r\n]+)/m);
      if (m) {
        const lbl = formatSeverityLabel(m[1]);
        return SEVERITY_CODES_BY_LABEL[lbl] || '';
      }
      return '';
    }
    const low = raw.toLowerCase();
    if (SEVERITY_LABELS[low] && SEVERITY_CODES_BY_LABEL[SEVERITY_LABELS[low]]) {
      return SEVERITY_CODES_BY_LABEL[SEVERITY_LABELS[low]];
    }
    const lbl = formatSeverityLabel(raw);
    return SEVERITY_CODES_BY_LABEL[lbl] || '';
  }

  function resolveValenceLabel(entry) {
    if (!entry) return '';
    const candidates = [
      entry.category,
      entry.categoryLabel,
      entry.rule && entry.rule.valence
    ];
    for (const c of candidates) {
      const s = String(c == null ? '' : c).trim();
      if (!s) continue;
      if (VALENCE_LABELS[s]) return VALENCE_LABELS[s];
      if (VALENCE_LABELS[s.toLowerCase()]) return VALENCE_LABELS[s.toLowerCase()];
    }
    const body = String(entry.body || entry.content || '');
    const m = body.match(/^\s*现象(?:分类|性质)\s*[:：]\s*([^\r\n]+)/m);
    if (m) {
      const raw = m[1].trim();
      if (VALENCE_LABELS[raw]) return VALENCE_LABELS[raw];
    }
    const fallback = String(entry.category || entry.categoryLabel || '').trim();
    if (fallback && !isUnmappedAsciiToken(fallback)) {
      return typeof normalizeMacroCategory === 'function'
        ? normalizeMacroCategory(fallback, entry.name, '现象')
        : (fallback.split(/\s*[-－—~～·/／|｜]\s*/)[0].trim() || '现象');
    }
    return '';
  }

  function resolveEffectiveGeoData(opts) {
    if (opts && opts.api && opts.api.environment && typeof opts.api.environment.getEffectiveGeo === 'function') {
      try {
        const g = opts.api.environment.getEffectiveGeo();
        if (g && Array.isArray(g.regions)) return g;
      } catch (e) { /* fallback */ }
    }
    if (typeof getEffectiveGeo === 'function') {
      try {
        const g = getEffectiveGeo();
        if (g && Array.isArray(g.regions)) return g;
      } catch (e) { /* fallback */ }
    }
    return {
      regions: REGIONS || [],
      regionById: REGION_BY_ID || {},
      subRegionById: SUBREGION_BY_ID || {},
      subRegionRedirects: {},
      legacyGeoRedirects: {}
    };
  }

  function resolveSnapshotAndView(UI, opts, result) {
    const snap = UI.snapshot
      || (opts.api?.environment?.getCurrentSnapshot ? opts.api.environment.getCurrentSnapshot() : null)
      || (typeof opts.getSnapshot === 'function' ? opts.getSnapshot() : null)
      || (result && result.snapshot)
      || null;
    const view = (snap && snap.environment)
      || (result && result.environment)
      || (result && result.site && result.site.view)
      || null;
    return { snap, view };
  }

  function resolveCurrentLocation(UI, snap, view, result, geo) {
    const loc = (snap && snap.location)
      || (view && view.location)
      || (result && result.site && result.site.location)
      || {};
    let subRegionId = String(loc.subRegionId || (snap && snap.currentSubRegion && snap.currentSubRegion.id) || '').trim();
    const redirects = (geo && geo.subRegionRedirects) || {};
    if (subRegionId && redirects[subRegionId]) subRegionId = redirects[subRegionId];

    let regionId = String(loc.regionId || (snap && snap.currentRegion && snap.currentRegion.id) || UI.selectedRegionId || '').trim();
    if (!regionId && subRegionId && geo && geo.subRegionById && geo.subRegionById[subRegionId]) {
      regionId = geo.subRegionById[subRegionId].regionId || '';
    }
    return {
      regionId,
      subRegionId,
      sanctuary: Boolean(loc.sanctuary)
    };
  }

  function formatSafetyMonitorPillHtml(view, snap) {
    const rawS = view && view.axes ? view.axes.safety : undefined;
    const rawE = view && view.ecology ? view.ecology.safetyEquilibrium : undefined;
    const rawMode = (view && view.ecology && view.ecology.gateMode) || '';
    const hasS = rawS != null && rawS !== '' && Number.isFinite(Number(rawS));
    const hasE = rawE != null && rawE !== '' && Number.isFinite(Number(rawE));
    const modeLabel = GATE_MODE_LABELS[rawMode] || '';

    const parts = [];
    parts.push(`动态安全度 ${hasS ? Math.round(Number(rawS)) : '—'}`);
    if (hasE) parts.push(`基线 ${Math.round(Number(rawE))}`);
    if (modeLabel) parts.push(modeLabel);
    const provisional = Boolean((snap && snap.timeProvisional === true) || (view && view.timeProvisional === true));
    const provisionalHtml = provisional
      ? ' <span class="aw-tag-pill" data-aw-pheno-time-provisional="1" title="开局参考时间（待正文或变量锚定后转为确定时间）">参考时间</span>'
      : '';
    return `<span class="aw-tag-pill" data-aw-pheno-safety-monitor="1">${esc(parts.join(' · '))}</span>${provisionalHtml}`;
  }

  function resolveEntrySafetyBounds(entry) {
    if (!entry) return null;
    const sg = entry.safetyGate;
    const r = entry.rule || {};
    const exp = entry.explicitRule || {};
    const rawMin = (sg && sg.min != null) ? sg.min : (r.safetyMin != null ? r.safetyMin : (exp.safetyMin != null ? exp.safetyMin : null));
    const rawMax = (sg && sg.max != null) ? sg.max : (r.safetyMax != null ? r.safetyMax : (exp.safetyMax != null ? exp.safetyMax : null));
    const hasMin = rawMin != null && rawMin !== '' && Number.isFinite(Number(rawMin));
    const hasMax = rawMax != null && rawMax !== '' && Number.isFinite(Number(rawMax));
    if (!hasMin && !hasMax) return null;
    const min = hasMin ? Number(rawMin) : null;
    const max = hasMax ? Number(rawMax) : null;
    const label = (hasMin && hasMax)
      ? `安全度 ${min}–${max}`
      : (hasMin ? `安全度 ≥ ${min}` : `安全度 ≤ ${max}`);
    const met = sg && typeof sg.met === 'boolean' ? sg.met : null;
    const curVal = (sg && sg.value != null && Number.isFinite(Number(sg.value))) ? Math.round(Number(sg.value)) : null;
    return { min, max, label, met, curVal };
  }

  function formatCrossTickEffectList(effects) {
    if (!Array.isArray(effects) || !effects.length) return [];
    return effects
      .map(ef => {
        if (!ef || !ef.axis || !Number.isFinite(Number(ef.offset))) return '';
        const rawAxis = String(ef.axis);
        const axisName = EFFECT_AXIS_LABELS[rawAxis] || formatSlotLabel(rawAxis.replace(/^(?:axis|slot)\./, ''));
        const off = Number(ef.offset);
        const sign = off > 0 ? `+${off}` : String(off);
        const dur = Number.isFinite(Number(ef.duration)) && Number(ef.duration) > 0 ? ` (${Number(ef.duration)}时段)` : '';
        return `${axisName} ${sign}${dur}`;
      })
      .filter(Boolean);
  }

  function resolveEntryVolume(entry) {
    if (!entry) return '';
    const direct = String(entry.volume || (entry.rule && entry.rule.volume) || '').trim();
    const rawVol = direct || (() => {
      const body = String(entry.body || entry.content || '');
      const m = body.match(/^\s*现象归卷\s*[:：]\s*([^\r\n]+)/m);
      return m ? m[1].trim() : '';
    })();
    if (!rawVol) return '';
    return typeof normalizeMacroCategory === 'function'
      ? normalizeMacroCategory(rawVol, entry.name, '')
      : rawVol.split(/\s*[-－—~～·/／|｜]\s*/)[0].trim();
  }

  function resolveEntryCooldown(entry, result) {
    if (!entry) return 0;
    if (Number.isFinite(Number(entry.cooldownRemainingSlots)) && Number(entry.cooldownRemainingSlots) > 0) {
      return Number(entry.cooldownRemainingSlots);
    }
    const map = result && result.cooldownRemainingSlots;
    if (map && typeof map === 'object') {
      const v = map[entry.id] ?? map[entry.name];
      if (Number.isFinite(Number(v)) && Number(v) > 0) return Number(v);
    }
    return 0;
  }

  function normalizeSubIds(subIds, geo) {
    const redirects = (geo && geo.subRegionRedirects) || {};
    const out = [];
    for (const raw of (Array.isArray(subIds) ? subIds : [])) {
      const s = String(raw || '').trim();
      if (!s) continue;
      out.push(redirects[s] || s);
    }
    return out;
  }

  function expandEntryGeoCoverage(entry, geo) {
    const regionsList = (geo && Array.isArray(geo.regions)) ? geo.regions : [];
    const regionById = (geo && geo.regionById) || {};
    const subRegionById = (geo && geo.subRegionById) || {};
    const legRedirects = (geo && geo.legacyGeoRedirects) || {};
    const r = (entry && entry.rule) || {};
    const scope = (entry && (entry.v2GeoScope || entry.geoScope)) || (r && (r.v2GeoScope || r.geoScope)) || null;
    const hasV2Scope = Boolean(scope && scope.declared === true);

    const excludedRegSet = new Set([
      ...(Array.isArray(r.excludedRegions) ? r.excludedRegions : []),
      ...(Array.isArray(entry && entry.excludedRegionIds) ? entry.excludedRegionIds : []),
      ...(Array.isArray(scope && scope.excludedRegionIds) ? scope.excludedRegionIds : [])
    ].filter(Boolean));
    const excludedSubSet = new Set([
      ...normalizeSubIds(r.excludedSubRegions, geo),
      ...normalizeSubIds(entry && entry.excludedSubRegionIds, geo),
      ...normalizeSubIds(scope && scope.excludedSubRegionIds, geo)
    ].filter(Boolean));
    const excludedPlacesSet = new Set(Array.isArray(scope && scope.excludedPlaces) ? scope.excludedPlaces.filter(Boolean) : []);

    const rawWhole = [...new Set([
      ...(Array.isArray(r.wholeRegionIds) ? r.wholeRegionIds : []),
      ...(Array.isArray(entry && entry.wholeRegionIds) ? entry.wholeRegionIds : []),
      ...(Array.isArray(scope && scope.wholeRegionIds) ? scope.wholeRegionIds : [])
    ].filter(Boolean))];
    const rawRegions = [...new Set([
      ...(Array.isArray(r.regions) ? r.regions : []),
      ...(Array.isArray(entry && entry.regionIds) ? entry.regionIds : []),
      ...(Array.isArray(scope && scope.regionIds) ? scope.regionIds : [])
    ].filter(Boolean))];
    const rawSubs = [...new Set([
      ...normalizeSubIds(r.subRegions, geo),
      ...normalizeSubIds(entry && entry.subRegionIds, geo),
      ...normalizeSubIds(scope && scope.subRegionIds, geo)
    ].filter(Boolean))];
    const places = Array.isArray(scope && scope.places) ? scope.places : [];

    const coveredRegIds = new Set();
    const wholeRegIds = new Set();
    const coveredSubIds = new Set();

    const addRegOrLegacy = (rid, asWhole) => {
      if (!rid || excludedRegSet.has(rid)) return;
      if (regionById[rid]) {
        coveredRegIds.add(rid);
        if (asWhole) wholeRegIds.add(rid);
      } else if (Array.isArray(legRedirects[rid])) {
        legRedirects[rid].forEach(sid => {
          if (!excludedSubSet.has(sid) && subRegionById[sid]) {
            coveredSubIds.add(sid);
            coveredRegIds.add(subRegionById[sid].regionId);
          }
        });
      }
    };

    rawWhole.forEach(rid => addRegOrLegacy(rid, true));
    rawSubs.forEach(sid => {
      if (excludedSubSet.has(sid)) return;
      coveredSubIds.add(sid);
      const sr = subRegionById[sid];
      if (sr && sr.regionId && !excludedRegSet.has(sr.regionId)) {
        coveredRegIds.add(sr.regionId);
      }
    });
    places.forEach(p => {
      if (!p || !Array.isArray(p.parents)) return;
      p.parents.forEach(par => {
        if (!par) return;
        if (par.subRegionId && !excludedSubSet.has(par.subRegionId)) {
          coveredSubIds.add(par.subRegionId);
        }
        if (par.regionId && !excludedRegSet.has(par.regionId)) {
          coveredRegIds.add(par.regionId);
        }
      });
    });

    const subRestrictedParents = new Set();
    coveredSubIds.forEach(sid => {
      const sr = subRegionById[sid];
      if (sr && sr.regionId) subRestrictedParents.add(sr.regionId);
    });

    rawRegions.forEach(rid => {
      const treatWhole = hasV2Scope
        ? rawWhole.includes(rid)
        : (r.wholeRegion === true || rawSubs.length === 0 || !subRestrictedParents.has(rid));
      addRegOrLegacy(rid, treatWhole);
    });

    const isContinentWide = hasV2Scope
      ? (Boolean(scope.unrestricted) || r.globalScope === 'always')
      : (r.globalScope === 'always'
        || (rawRegions.length === 0 && rawWhole.length === 0 && rawSubs.length === 0 && places.length === 0 && r.wholeRegion !== false));

    if (isContinentWide) {
      regionsList.forEach(reg => {
        if (!excludedRegSet.has(reg.id)) {
          coveredRegIds.add(reg.id);
          wholeRegIds.add(reg.id);
        }
      });
    }

    wholeRegIds.forEach(rid => {
      const reg = regionById[rid];
      if (!reg || !Array.isArray(reg.subRegions)) return;
      reg.subRegions.forEach(sr => {
        if (!excludedSubSet.has(sr.id)) coveredSubIds.add(sr.id);
      });
    });

    return {
      isContinentWide,
      hasV2Scope,
      scope,
      places,
      excludedPlacesSet,
      coveredRegIds,
      wholeRegIds,
      coveredSubIds,
      excludedRegSet,
      excludedSubSet
    };
  }

  function isEntryMatchCurrentLocation(entry, curLoc, geo, result) {
    if (!entry) return false;
    if (typeof entry.geoMatched === 'boolean') return entry.geoMatched;
    if (typeof entry.eligible === 'boolean') return entry.eligible;
    if (result && Array.isArray(result.eligible) && result.eligible.some(x => x === entry || (x && (x.id === entry.id || x.name === entry.name)))) {
      return true;
    }
    if (typeof entry.siteMatches === 'boolean') return entry.siteMatches;

    const regId = curLoc && curLoc.regionId;
    const subId = curLoc && curLoc.subRegionId;
    if (!regId && !subId && !(curLoc && (curLoc.raw || curLoc.siteName))) return true;

    const r = entry.rule || {};
    if (curLoc && curLoc.sanctuary && r.valence !== 'good' && r.allowSanctuary !== true && r.globalScope !== 'always') {
      return false;
    }
    const cov = expandEntryGeoCoverage(entry, geo);
    if (cov.hasV2Scope && cov.scope && typeof poolAdmMatchGeo === 'function') {
      if (subId || (curLoc && (curLoc.raw || curLoc.siteName || (Array.isArray(curLoc.landmarkTerms) && curLoc.landmarkTerms.length)))) {
        return poolAdmMatchGeo(cov.scope, curLoc);
      }
      if (regId) {
        if (cov.excludedRegSet.has(regId)) return false;
        return cov.isContinentWide || cov.coveredRegIds.has(regId);
      }
    }
    if (regId && cov.excludedRegSet.has(regId)) return false;
    if (subId && cov.excludedSubSet.has(subId)) return false;
    if (cov.isContinentWide) return true;
    if (subId) return cov.coveredSubIds.has(subId);
    return cov.coveredRegIds.has(regId);
  }

  function buildEntryGeoSearchTokens(entry, geo, customLandmarks) {
    const cov = expandEntryGeoCoverage(entry, geo);
    const regionById = (geo && geo.regionById) || {};
    const subRegionById = (geo && geo.subRegionById) || {};
    const excludedSubKeywords = new Set();
    cov.excludedSubSet.forEach(sid => {
      const sr = subRegionById[sid];
      if (!sr) return;
      if (sr.name) excludedSubKeywords.add(sr.name);
      if (Array.isArray(sr.keywords)) sr.keywords.forEach(kw => excludedSubKeywords.add(kw));
    });
    const parts = [];

    cov.coveredRegIds.forEach(rid => {
      const reg = regionById[rid];
      if (!reg) return;
      if (reg.name) parts.push(reg.name);
      if (reg.shortName) parts.push(reg.shortName);
      if (Array.isArray(reg.adminRegions)) {
        parts.push(...reg.adminRegions.filter(w => !excludedSubKeywords.has(w)));
      }
      if (cov.wholeRegIds.has(rid) && Array.isArray(reg.keywords)) {
        parts.push(...reg.keywords.filter(w => !excludedSubKeywords.has(w)));
      }
    });

    cov.coveredSubIds.forEach(sid => {
      const sr = subRegionById[sid];
      if (!sr) return;
      if (sr.name) parts.push(sr.name);
      if (Array.isArray(sr.keywords)) parts.push(...sr.keywords);
    });

    (cov.places || []).forEach(p => {
      const term = p && (p.term || p.raw || p.name);
      if (term) parts.push(term);
    });

    if (Array.isArray(customLandmarks) && customLandmarks.length) {
      customLandmarks.forEach(lm => {
        if (!lm) return;
        const hitSub = lm.subRegionId && cov.coveredSubIds.has(lm.subRegionId);
        const hitReg = !lm.subRegionId && lm.regionId && cov.wholeRegIds.has(lm.regionId);
        if (hitSub || hitReg) {
          if (lm.name) parts.push(lm.name);
          if (Array.isArray(lm.aliases)) parts.push(...lm.aliases);
        }
      });
    }

    const body = String((entry && (entry.body || entry.content)) || '');
    const geoLines = body.match(/^\s*(?:出现大区|出现子区|出现城市\/区域|适用大区|适用子区|常见地带)\s*[:：]\s*([^\r\n]+)/gm);
    if (geoLines) parts.push(...geoLines);

    return parts.join(' ');
  }

  function formatEntryRegionHint(entry, geo) {
    const cov = expandEntryGeoCoverage(entry, geo);
    const totalRegs = (geo && Array.isArray(geo.regions) && geo.regions.length) ? geo.regions.length : 13;
    if (cov.isContinentWide && cov.excludedRegSet.size === 0 && cov.excludedSubSet.size === 0 && cov.excludedPlacesSet.size === 0) {
      return '全大陆广域';
    }
    const regionById = (geo && geo.regionById) || {};
    const subRegionById = (geo && geo.subRegionById) || {};
    const wholeNames = Array.from(cov.wholeRegIds)
      .map(rid => (regionById[rid] && (regionById[rid].shortName || regionById[rid].name)) || '')
      .filter(Boolean);
    const regNames = Array.from(cov.coveredRegIds)
      .map(rid => (regionById[rid] && (regionById[rid].shortName || regionById[rid].name)) || '')
      .filter(Boolean);
    const specificSubNames = Array.from(cov.coveredSubIds)
      .filter(sid => {
        const sr = subRegionById[sid];
        return sr && !cov.wholeRegIds.has(sr.regionId);
      })
      .map(sid => (subRegionById[sid] && subRegionById[sid].name) || '')
      .filter(Boolean);
    const placeNames = (cov.places || [])
      .map(p => String((p && (p.term || p.raw || p.name)) || '').trim())
      .filter(Boolean);
    const fineNames = [...new Set([...specificSubNames, ...placeNames])];

    if (wholeNames.length >= Math.max(10, totalRegs - 2)) {
      return '全大陆多数大区';
    }
    if (wholeNames.length > 0 && fineNames.length === 0) {
      return wholeNames.slice(0, 5).join('、') + (wholeNames.length > 5 ? ' 等地' : '');
    }
    if (wholeNames.length === 0 && fineNames.length > 0) {
      const fineLabel = fineNames.slice(0, 4).join('、') + (fineNames.length > 4 ? ' 等地' : '');
      if (regNames.length > 0 && regNames.length <= 4) {
        return `${regNames.join('、')}（${fineLabel}）`;
      }
      return fineLabel;
    }
    if (regNames.length > 0) {
      const regLabel = regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '');
      if (fineNames.length > 0) {
        return `${regLabel}（含${fineNames.slice(0, 3).join('、')}${fineNames.length > 3 ? '等' : ''}）`;
      }
      return regLabel;
    }
    if (fineNames.length > 0) {
      return fineNames.slice(0, 5).join('、') + (fineNames.length > 5 ? ' 等地' : '');
    }
    const body = String((entry && (entry.body || entry.content)) || '');
    const m = body.match(/^\s*(?:出现大区|出现子区|出现城市\/区域|适用大区|常见地带)\s*[:：]\s*([^\r\n]+)/m);
    if (m && m[1].trim() && m[1].trim() !== '无') return m[1].trim();
    return '待探索地域';
  }

  function formatEntrySeasonHint(entry, pres) {
    const r = (entry && entry.rule) || {};
    const allowedMonths = (pres && pres.allowedMonths) || (entry && entry.allowedMonths) || r.months || [];
    const excludedMonths = (pres && pres.excludedMonths) || (entry && entry.excludedMonths) || r.excludedMonths || [];
    if ((Array.isArray(allowedMonths) && allowedMonths.length) || (Array.isArray(excludedMonths) && excludedMonths.length)) {
      return formatCodexMonthsDisplay(allowedMonths, excludedMonths);
    }
    if (Array.isArray(r.seasons) && r.seasons.length) {
      const sNames = r.seasons.map(s => SEASON_LABELS[s] || String(s)).filter(s => !isUnmappedAsciiToken(s));
      if (sNames.length) return sNames.join('、');
    }
    const body = String((entry && (entry.body || entry.content)) || '');
    const m = body.match(/^\s*(?:时令倾向|时令|适用月份)\s*[:：]\s*([^\r\n]+)/m);
    if (m && m[1].trim()) return formatCodexMonthsDisplay([], [], m[1].trim());
    return '全年皆可';
  }

  function doesEntryMatchTrendFilter(entry, trendFilter) {
    if (!trendFilter || trendFilter === 'all') return true;
    if (trendFilter === 'safety') {
      return Boolean(resolveEntrySafetyBounds(entry));
    }
    const gates = (entry && entry.rule && Array.isArray(entry.rule.slotGates) && entry.rule.slotGates.length)
      ? entry.rule.slotGates
      : (Array.isArray(entry && entry.requirements) ? entry.requirements : []);
    const body = String((entry && (entry.body || entry.content)) || '');
    const trendLineMatch = body.match(/^\s*(?:关联趋势|显现时机)\s*[:：]\s*([^\r\n]+)/gm);
    const trendLines = trendLineMatch ? trendLineMatch.join(' ') : '';

    if (trendFilter === 'stable') {
      if (gates.some(g => ['stable', 'low_calm', 'trough', 'unguarded'].includes(String(g && g.stage || '').toLowerCase()))) {
        return true;
      }
      return /平稳|低平稳定|低谷|未盛/.test(trendLines);
    }

    if (gates.some(g => g && g.slot === trendFilter)) return true;
    const cnSlot = SLOT_LABELS[trendFilter];
    return Boolean(cnSlot && trendLines.includes(cnSlot));
  }

  function collectUnlockedPhenologyMap(UI, opts, result) {
    const map = {};
    const revoked = (UI && UI.phenologyRevokedManual) || {};
    const mergeObj = (src, allowRevokeFilter) => {
      if (!src) return;
      const checkAndSet = k => {
        if (!k) return;
        const s = String(k);
        if (allowRevokeFilter && (revoked[s] || revoked[s.replace(/^phenology:/, '')])) return;
        map[s] = true;
      };
      if (Array.isArray(src)) {
        src.forEach(checkAndSet);
      } else if (src instanceof Set) {
        src.forEach(checkAndSet);
      } else if (typeof src === 'object') {
        Object.keys(src).forEach(k => { if (src[k]) checkAndSet(k); });
      }
    };
    try {
      const prog = opts.api?.codex?.getDomainProgress ? opts.api.codex.getDomainProgress('phenology') : null;
      if (prog) mergeObj(prog.unlocked || prog.seen || prog.items, true);
    } catch (e) { /* ignore */ }
    try {
      const wxCodex = opts.api?.codex?.getDomainCodex
        ? opts.api.codex.getDomainCodex('weather')
        : (typeof opts.getCodex === 'function' ? opts.getCodex() : null);
      if (wxCodex && wxCodex.unlocked) mergeObj(wxCodex.unlocked, true);
    } catch (e) { /* ignore */ }
    if (result) {
      mergeObj(result.unlocked, true);
      if (result.journalState) mergeObj(result.journalState.unlocked, true);
    }
    mergeObj(UI && UI.phenologyUnlocked, false);
    return map;
  }

  function resolvePhenologyImageUrl(entry) {
    if (!entry) return '';
    const direct = cleanIllustrationUrl(entry.imageUrl);
    if (direct) return direct;
    const raw = String(entry.body || entry.content || '');
    const m = raw.match(/^\s*(?:图鉴配图|配图|插图|图片)\s*[:：]\s*([^\r\n]+)/m);
    return m ? cleanIllustrationUrl(m[1]) : '';
  }

  function isEntryNaturalEncountered(entry, unlockedMap, pickedEntry, result, UI) {
    if (!entry) return false;
    if (entry.unlocked || entry.seen) return true;
    if (pickedEntry && (pickedEntry.id === entry.id || pickedEntry.name === entry.name)) return true;
    if (resolveEntryCooldown(entry, result) > 0) return true;
    const isManualOnly = Boolean(UI && UI.phenologyUnlocked && (UI.phenologyUnlocked[entry.id] || UI.phenologyUnlocked[entry.name]));
    if (!isManualOnly && unlockedMap && (unlockedMap[entry.id] || unlockedMap[entry.name])) return true;
    return false;
  }

  function isEntryEncountered(entry, unlockedMap, pickedEntry, result) {
    if (!entry) return false;
    if (entry.unlocked || entry.seen) return true;
    if (unlockedMap && (unlockedMap[entry.id] || unlockedMap[entry.name])) return true;
    if (pickedEntry && (pickedEntry.id === entry.id || pickedEntry.name === entry.name)) return true;
    if (resolveEntryCooldown(entry, result) > 0) return true;
    return false;
  }

  function computePhenologyPoolProbabilities(allEntries, result, curLoc, geo, opts, unlockedMap) {
    const probMap = Object.create(null);
    const eligibleSource = Array.isArray(result && result.eligible)
      ? result.eligible
      : (allEntries || []).filter(entry =>
        entry
        && Boolean(entry.active)
        && resolveEntryCooldown(entry, result) <= 0
        && isEntryMatchCurrentLocation(entry, curLoc, geo, result)
      );

    const eligibleIds = new Set(eligibleSource.map(e => e && (e.id || e.name)).filter(Boolean));
    const poolApi = opts && opts.api && opts.api.pool;
    const globalPol = (poolApi && typeof poolApi.getGlobalPolicy === 'function')
      ? poolApi.getGlobalPolicy('phenology')
      : null;
    const globalMode = globalPol && globalPol.unlockedMode;

    const poolRows = [];
    for (const entry of (allEntries || [])) {
      if (!entry) continue;
      const key = String(entry.id || entry.name || '');
      if (!eligibleIds.has(key) && !eligibleSource.includes(entry)) {
        probMap[key] = 0;
        continue;
      }
      const itemPol = (poolApi && typeof poolApi.getItemPolicy === 'function')
        ? poolApi.getItemPolicy('phenology', key)
        : { mode: 'normal', muted: false };
      if (itemPol && itemPol.muted) {
        probMap[key] = 0;
        continue;
      }
      const mode = itemPol && itemPol.mode;
      let mult = (mode === 'down' || mode === 'downweight')
        ? PHENO_DOWN_WEIGHT_MULT
        : ((mode === 'up' || mode === 'upweight') ? PHENO_UP_WEIGHT_MULT : 1);
      const isUnl = Boolean(unlockedMap && (unlockedMap[entry.id] || unlockedMap[entry.name]));
      if (isUnl && globalMode === 'mute') mult = 0;
      else if (isUnl && globalMode === 'downweight') mult *= PHENO_DOWN_WEIGHT_MULT;

      const baseW = Math.max(0, Number(entry.baseWeight ?? (entry.rule && entry.rule.weight) ?? 1));
      const weight = Math.max(0, baseW * mult);
      if (weight > 0) {
        poolRows.push({ key, weight });
      } else {
        probMap[key] = 0;
      }
    }

    const sumWeight = poolRows.reduce((s, r) => s + r.weight, 0);
    const denom = sumWeight + PHENOLOGY_EMPTY_WEIGHT_FALLBACK;
    poolRows.forEach(r => {
      probMap[r.key] = sumWeight > 0 ? (r.weight / denom) : 0;
    });

    const poolProbFraction = sumWeight > 0 ? (sumWeight / denom) : 0;
    return {
      probMap,
      poolProbFraction,
      passCount: poolRows.length
    };
  }

  function formatPhenologyPoolExplanation(allEntries, poolStats, curLoc, pureChassis) {
    if (!Array.isArray(allEntries) || allEntries.length === 0) {
      return '本区触发概率 0% · 随机池数量：0（未启用现象世界书）';
    }
    if (pureChassis) {
      return '本区触发概率 0% · 随机池数量：0（纯底盘留白模式）';
    }
    if (curLoc && curLoc.sanctuary && poolStats.passCount === 0) {
      return '本区触发概率 0% · 结界庇护（非良性现象不刷新）';
    }
    if (poolStats.passCount === 0) {
      return '本区触发概率 0% · 随机池数量：0（当前区域与五槽无达标候选）';
    }
    return `本区触发概率 ${formatEncounterPercent(poolStats.poolProbFraction)} · 随机池数量：${poolStats.passCount}（以下按概率抽取）`;
  }

  function hasAnyPhenologyManualRecord(UI) {
    if (!UI) return false;
    if (UI.phenologyUnlocked && Object.keys(UI.phenologyUnlocked).length > 0) return true;
    if (UI.phenologyManualLights) {
      return Object.values(UI.phenologyManualLights).some(m => m && Object.keys(m).length > 0);
    }
    return false;
  }

  function clearPhenologyPeekState(UI, pageState) {
    if (UI) {
      UI.phenologyPeekEntryId = '';
      UI.phenologyPeekImageId = '';
      if (UI.phenologyPeekFields && typeof UI.phenologyPeekFields.clear === 'function') {
        UI.phenologyPeekFields.clear();
      }
    }
    if (pageState) {
      pageState.peekEntryId = '';
      pageState.peekImageEntryId = '';
      if (pageState.peekFields && typeof pageState.peekFields.clear === 'function') {
        pageState.peekFields.clear();
      }
    }
  }

  function renderPhenologyCodexPage(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const sortMode = resolveCodexDomainSortMode(UI, 'phenology', pageState);
    const opts = c.opts || {};
    const domainChanged = Boolean(extraOpts && extraOpts.domainChanged);
    const result = (extraOpts && extraOpts.phenologyState)
      || (opts.api?.domains?.getEvaluatedState ? opts.api.domains.getEvaluatedState('phenology') : null)
      || (typeof opts.getPhenology === 'function' ? opts.getPhenology() : null)
      || {};

    const triggerRender = (force = true) => {
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
      else if (typeof c.requestRender === 'function') c.requestRender(force);
    };

    const gauges = result.slots || {};
    const allEntries = Array.isArray(result.entries) ? result.entries : [];
    const active = Array.isArray(result.active) ? result.active : [];
    const pickedEntry = result.picked || null;
    const slotIds = ['heat', 'cold', 'drought', 'mana', 'imbalance'];
    const labels = { heat: '炽暖', cold: '严寒', drought: '旱燥', mana: '魔力', imbalance: '失衡' };

    const geo = resolveEffectiveGeoData(opts);
    const { snap, view } = resolveSnapshotAndView(UI, opts, result);
    const curLoc = resolveCurrentLocation(UI, snap, view, result, geo);
    const customLandmarks = (opts.api?.environment?.landmarks?.list)
      ? opts.api.environment.landmarks.list(UI.msgId != null ? { maxMsgId: UI.msgId } : {})
      : [];
    const chatRev = String((snap && (snap.chatId || snap.sessionKey || snap.msgId)) || '');
    if (UI._phenologyManualChatRev !== undefined && UI._phenologyManualChatRev !== chatRev) {
      try {
        const wxCodex = opts.api?.codex?.getDomainCodex
          ? opts.api.codex.getDomainCodex('weather')
          : (typeof opts.getCodex === 'function' ? opts.getCodex() : null);
        if (wxCodex && wxCodex.unlocked && Object.keys(wxCodex.unlocked).length > 0) {
          UI.phenologyUnlocked = {};
          UI.phenologyManualLights = {};
          UI.phenologyRevokedManual = {};
        }
      } catch (e) { /* ignore */ }
      clearPhenologyPeekState(UI, pageState);
      dismissCodexConfirmDialog(UI);
    }
    UI._phenologyManualChatRev = chatRev;

    if (!UI.phenologyPeekFields || typeof UI.phenologyPeekFields.has !== 'function') {
      UI.phenologyPeekFields = new Set();
    }
    if (!UI.phenologyManualLights || typeof UI.phenologyManualLights !== 'object') {
      UI.phenologyManualLights = {};
    }
    if (!UI.phenologyRevokedManual || typeof UI.phenologyRevokedManual !== 'object') {
      UI.phenologyRevokedManual = {};
    }

    const unlockedMap = collectUnlockedPhenologyMap(UI, opts, result);
    const pureChassis = readPureChassisGuard(opts);
    const fragmentMode = 'peek';
    let nextTurnCueSig = '';
    try {
      nextTurnCueSig = (opts.api?.injection?.getNextTurnCues?.() || []).map(row =>
        `${row.domain}:${row.subkind || ''}:${row.entryId}`).join('|');
    } catch (e) { /* render inactive; mutations report their own API errors */ }

    const browseAll = (pageState && pageState.browseAll !== undefined)
      ? Boolean(pageState.browseAll)
      : (UI.phenologyBrowseAll !== undefined ? Boolean(UI.phenologyBrowseAll) : false);
    const gaugesExpanded = (pageState && pageState.gaugesExpanded !== undefined)
      ? Boolean(pageState.gaugesExpanded)
      : Boolean(UI.phenologyGaugesExpanded);

    const poolStats = computePhenologyPoolProbabilities(allEntries, result, curLoc, geo, opts, unlockedMap);

    const volumeSet = new Set(DEFAULT_PHENO_VOLUMES);
    allEntries.forEach(e => {
      const v = resolveEntryVolume(e);
      if (v) volumeSet.add(v);
    });
    const volumeOptions = Array.from(volumeSet);

    const activeVolume = (pageState && pageState.volume) || UI.phenologyVolumeFilter || 'all';
    const activeValence = (pageState && pageState.valence) || UI.phenologyValenceFilter || 'all';
    const onlyHere = Boolean((pageState && pageState.onlyHere !== undefined) ? pageState.onlyHere : UI.phenologyOnlyHere);
    const activeSeverity = (pageState && pageState.severity) || UI.phenologySeverityFilter || 'all';
    const activeTrend = (pageState && pageState.trend) || UI.phenologyTrendFilter || 'all';

    const rawSearch = String((pageState && pageState.search) || '').trim().toLowerCase();
    const searchTokens = rawSearch ? rawSearch.split(/\s+/).filter(Boolean) : [];

    const encounteredCount = allEntries.filter(e => isEntryEncountered(e, unlockedMap, pickedEntry, result)).length;

    const filteredEntries = allEntries.filter(entry => {
      if (activeVolume && activeVolume !== 'all') {
        if (resolveEntryVolume(entry) !== activeVolume) return false;
      }
      if (activeValence && activeValence !== 'all') {
        if (resolveValenceLabel(entry) !== activeValence) return false;
      }
      if (onlyHere) {
        if (!isEntryMatchCurrentLocation(entry, curLoc, geo, result)) return false;
      }
      if (activeSeverity && activeSeverity !== 'all') {
        if (resolveSeverityCode(entry) !== activeSeverity) return false;
      }
      if (activeTrend && activeTrend !== 'all') {
        if (!doesEntryMatchTrendFilter(entry, activeTrend)) return false;
      }
      if (!searchTokens.length) return true;

      const revealed = Boolean(browseAll || isPhenologyPrototypePlaceholder(entry) || isEntryEncountered(entry, unlockedMap, pickedEntry, result));
      const slotNames = (entry.rule?.slotGates || entry.requirements || [])
        .map(g => `${formatSlotLabel(g.slot)} ${formatStageLabel(g.stage, g)}`)
        .join(' ');
      const geoSearchText = buildEntryGeoSearchTokens(entry, geo, customLandmarks);
      const publicHaystackParts = [
        resolveEntryVolume(entry),
        resolveValenceLabel(entry),
        formatSeverityLabel(entry.rule && entry.rule.severity),
        slotNames,
        geoSearchText,
        formatEntrySeasonHint(entry),
        (entry.worldTags || []).join(' ')
      ];
      if (revealed) {
        publicHaystackParts.push(
          entry.name || '',
          entry.summary || '',
          entry.body || entry.content || ''
        );
      }
      const haystack = publicHaystackParts.join(' ').toLowerCase();
      return searchTokens.every(tok => haystack.includes(tok));
    });

    const entries = sortCodexDirectoryEntries(filteredEntries, {
      mode: sortMode,
      extractMeta: (entry, catalogIndex) => {
        const entryIdentity = String(entry.id || entry.name || '');
        const isPicked = Boolean(pickedEntry && (pickedEntry.id === entry.id || pickedEntry.name === entry.name));
        const encountered = isEntryEncountered(entry, unlockedMap, pickedEntry, result);
        const isPeeked = UI.phenologyPeekEntryId === entryIdentity || UI.phenologyPeekFields.has('__all__') || UI.phenologyPeekFields.has('__title__');
        const isRevealed = Boolean(browseAll || isPhenologyPrototypePlaceholder(entry) || encountered || isPeeked);
        const probFrac = poolStats.probMap[entryIdentity] ?? 0;
        return {
          pinTop: isPicked,
          inHerePool: probFrac > 0,
          probFrac,
          isRevealed,
          isCollected: encountered,
          publicTitle: isRevealed ? String(entry.name || entry.id || '') : '',
          macroCategory: resolveEntryVolume(entry) || resolveValenceLabel(entry) || '现象',
          catalogIndex
        };
      }
    });

    const selected = entries.find(entry => entry.id === UI.phenologySelectedId || entry.name === UI.phenologySelectedId) || entries[0];
    const selectedIdentity = selected ? String(selected.id || selected.name || '') : '';
    if (UI._phenologyLastSelectedId && (!selected || UI._phenologyLastSelectedId !== selectedIdentity)) {
      clearPhenologyPeekState(UI, pageState);
    }
    UI._phenologyLastSelectedId = selectedIdentity;

    const curPeekId = String((pageState && pageState.peekEntryId) || UI.phenologyPeekEntryId || '');
    const curPeekImgId = String((pageState && pageState.peekImageEntryId) || UI.phenologyPeekImageId || '');
    if (curPeekId && (!selected || curPeekId !== selectedIdentity)) {
      UI.phenologyPeekEntryId = '';
      if (pageState) pageState.peekEntryId = '';
    }
    if (curPeekImgId && (!selected || curPeekImgId !== selectedIdentity)) {
      UI.phenologyPeekImageId = '';
      if (pageState) pageState.peekImageEntryId = '';
    }
    if (selected && pageState) pageState.selectedId = selected.id;
    const activeIds = new Set(
      [
        ...(selected?.requirements?.map(req => req.slot) || []),
        ...(selected?.rule?.slotGates?.map(g => g.slot) || [])
      ].filter(s => slotIds.includes(s))
    );

    const safetyMonitorHtml = formatSafetyMonitorPillHtml(view, snap);

    if (shell.headDiv) {
      const pageActionsHtml = `<button type="button" class="aw-chip" data-aw-pheno-fragment-reset="all" data-aw-codex-fragment-reset="all" title="清除全部手动字段点亮与临时偷看；保留剧情遭遇收录，移除仅手动点亮的条目">全部重置</button>`;

      const updatedHead = updateWorkbenchShellHeader(shell, {
        ctx: c,
        domainId: 'phenology',
        headKey: `pheno|${browseAll}|${pureChassis}|${nextTurnCueSig}|${active.length}|${encounteredCount}|${allEntries.length}|${safetyMonitorHtml}|${Boolean(UI.codexDevOpen)}|${UI.codexTheme || 'journal'}`,
        force: domainChanged,
        sharedActions: true,
        closeAriaLabel: '关闭现象图鉴',
        actionsWrapClass: 'aw-creature-fragment-controls',
        isLocked: () => Boolean(UI.codexConfirmDialog),
        titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">现象图鉴</span> <span class="aw-tag-pill" data-aw-pheno-progress="1">已收录 ${encounteredCount}/${allEntries.length}</span><span style="display:none" aria-hidden="true">${safetyMonitorHtml}</span></div>`,
        pageActionsHtml,
        browseToggle: {
          pressed: Boolean(browseAll),
          dataAttribute: 'data-aw-pheno-cx="toggle-mask" data-aw-pheno-explore="1"',
          onToggle: () => {
            clearPhenologyPeekState(UI, pageState);
            const nextVal = !browseAll;
            UI.phenologyBrowseAll = nextVal;
            if (pageState) pageState.browseAll = nextVal;
            triggerRender(true);
          }
        },
        onRender: triggerRender
      });

      if (updatedHead && shell.headDiv) {
        const resetAllBtn = shell.headDiv.querySelector('[data-aw-pheno-fragment-reset="all"]');
        if (resetAllBtn) {
          resetAllBtn.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (UI.codexConfirmDialog) return;
            if (!confirmCodexReset(UI, '重置现象图鉴的手动点亮与临时偷看？自然收录记录会保留。')) return;
            revokeCodexManualEntries(UI, opts, 'phenology');
            clearPhenologyPeekState(UI, pageState);
            setCodexDomainSortMode(UI, 'phenology', 'prob_desc', pageState);
            triggerRender(true);
            shell.headDiv.querySelector('[data-aw-pheno-fragment-reset="all"]')?.focus?.({ preventScroll: true });
          };
        }

      }
    }

    if (renderStudioSubviewIfActive(shell, c, extraOpts)) {
      return;
    }

    const filterControls = [];
    ['all', ...volumeOptions].forEach(vol => {
      filterControls.push({
        id: `vol-${vol}`,
        label: vol === 'all' ? '全部' : vol,
        active: activeVolume === vol,
        ariaPressed: activeVolume === vol,
        attrName: 'data-aw-pheno-volume-filter',
        attrValue: vol,
        onClick: () => {
          if (UI.codexConfirmDialog) return;
          const nextV = (vol === 'all' || activeVolume === vol) ? 'all' : vol;
          if (pageState) pageState.volume = nextV;
          UI.phenologyVolumeFilter = nextV;
          triggerRender(true);
        }
      });
    });

    filterControls.push({ type: 'raw', html: '<span class="aw-pheno-filter-sep" aria-hidden="true"></span>' });

    ['all', '良性', '中性', '恶性'].forEach(val => {
      filterControls.push({
        id: `val-${val}`,
        label: val === 'all' ? '全性质' : val,
        active: activeValence === val,
        ariaPressed: activeValence === val,
        attrName: 'data-aw-pheno-valence-filter',
        attrValue: val,
        onClick: () => {
          if (UI.codexConfirmDialog) return;
          const nextVal = (val === 'all' || activeValence === val) ? 'all' : val;
          if (pageState) pageState.valence = nextVal;
          UI.phenologyValenceFilter = nextVal;
          triggerRender(true);
        }
      });
    });

    filterControls.push({
      id: 'only-here',
      label: '仅看当前地点',
      active: onlyHere,
      ariaPressed: onlyHere,
      attrName: 'data-aw-pheno-here-filter',
      attrValue: '1',
      title: '仅展示在当前所在大区/子区可发生的现象词条',
      onClick: () => {
        if (UI.codexConfirmDialog) return;
        const nextHere = !onlyHere;
        if (pageState) pageState.onlyHere = nextHere;
        UI.phenologyOnlyHere = nextHere;
        triggerRender(true);
      }
    });

    filterControls.push({
      type: 'select',
      key: 'severity',
      label: '',
      attrName: 'data-aw-pheno-select',
      value: activeSeverity,
      options: [
        ['all', '烈度: 全部'],
        ['trace', '烈度: 极轻度'],
        ['light', '烈度: 轻度'],
        ['moderate', '烈度: 中度'],
        ['severe', '烈度: 剧烈'],
        ['extreme', '烈度: 极端剧烈']
      ]
    });

    filterControls.push({
      type: 'select',
      key: 'trend',
      label: '',
      attrName: 'data-aw-pheno-select',
      value: activeTrend,
      options: [
        ['all', '趋势: 全部'],
        ['heat', '趋势: 炽暖'],
        ['cold', '趋势: 严寒'],
        ['drought', '趋势: 旱燥'],
        ['mana', '趋势: 魔力'],
        ['imbalance', '趋势: 失衡'],
        ['stable', '趋势: 平稳'],
        ['safety', '趋势: 含安全度门槛']
      ]
    });

    filterControls.push({
      type: 'raw',
      html: `<span class="aw-note-muted" data-aw-pheno-count="1">条目：${entries.length}/${allEntries.length}</span>`
    });

    updateWorkbenchFilterBar(shell, {
      visible: true,
      filterKey: `${activeVolume}|${activeValence}|${onlyHere}|${activeSeverity}|${activeTrend}|${browseAll}|${entries.length}|${allEntries.length}|${volumeOptions.join(',')}|sort:${sortMode}`,
      searchPlaceholder: '搜现象、大区、子区或城名（如挽歌堡/铁炉堡）…',
      searchValue: (pageState && pageState.search) || '',
      sort: {
        domainId: 'phenology',
        value: sortMode,
        onChange: nextMode => {
          setCodexDomainSortMode(UI, 'phenology', nextMode, pageState);
          if (typeof c.savePrefs === 'function') c.savePrefs();
          triggerRender(true);
        }
      },
      controls: filterControls,
      handlers: {
        selectAttr: 'data-aw-pheno-select',
        isLocked: () => Boolean(UI.codexConfirmDialog),
        onSelectChange: (key, val) => {
          const next = val || 'all';
          if (key === 'severity') {
            if (pageState) pageState.severity = next;
            UI.phenologySeverityFilter = next;
          } else if (key === 'trend') {
            if (pageState) pageState.trend = next;
            UI.phenologyTrendFilter = next;
          }
          triggerRender(true);
        }
      }
    });

    const theme = esc(UI.codexTheme || 'journal');
    const poolExplanation = formatPhenologyPoolExplanation(allEntries, poolStats, curLoc, pureChassis);
    const poolBannerHtml = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-pheno-pool-summary="1" data-aw-codex-pool-summary="1">${esc(poolExplanation)}</div>`;

    const pickTokenMap = Object.create(null);
    const dirItems = entries.map((entry, idx) => {
      const catLabel = resolveValenceLabel(entry) || '现象';
      const volLabel = resolveEntryVolume(entry);
      const isPicked = Boolean(pickedEntry && (pickedEntry.id === entry.id || pickedEntry.name === entry.name));
      const cdSlots = resolveEntryCooldown(entry, result);
      const encountered = isEntryEncountered(entry, unlockedMap, pickedEntry, result);
      const entryIdentity = String(entry.id || entry.name || '');
      const isPeekedRow = Boolean(
        entry === selected && !browseAll && !encountered && (
          (UI.phenologyPeekEntryId && UI.phenologyPeekEntryId === entryIdentity)
          || UI.phenologyPeekFields.has('__all__')
          || UI.phenologyPeekFields.has('__title__')
        )
      );
      const revealed = Boolean(browseAll || isPhenologyPrototypePlaceholder(entry) || encountered || isPeekedRow);
      const pickToken = revealed ? entry.id : `masked:${idx}`;
      pickTokenMap[pickToken] = entry.id;

      let badgeState;
      if (isPicked) {
        badgeState = 'picked';
      } else if (cdSlots > 0) {
        badgeState = 'cooldown';
      } else if (isPeekedRow) {
        badgeState = 'peeked';
      } else if (entry.active) {
        badgeState = 'active';
      } else {
        badgeState = 'charging';
      }

      const rowPres = resolveCodexEntryPresentation(opts.api, 'phenology', entry);
      const rowAdm = (rowPres && rowPres.admission) || entry.admission || null;
      const isCodexOnlyRow = Boolean(rowAdm && rowAdm.poolEligible === false);
      const rowProb = poolStats.probMap[entryIdentity] ?? 0;
      const badgeText = isCodexOnlyRow
        ? (rowAdm.badgeText || '仅图鉴 · 不随机刷新')
        : `本区概率 ${formatEncounterPercent(rowProb)}`;

      const maskedTitle = `??? · 未知${volLabel || catLabel}现象`;
      return {
        id: pickToken,
        pickAttrName: 'data-aw-phenology-pick',
        pickAttrValue: pickToken,
        active: entry === selected,
        locked: !revealed,
        title: revealed ? entry.name : maskedTitle,
        subtitle: volLabel ? `[${volLabel}·${catLabel}]` : `[${catLabel}]`,
        badgeHtml: `<span class="aw-tag-pill" data-aw-pheno-badge="${badgeState}"${isCodexOnlyRow ? ' data-aw-admission-badge="codex_only"' : ''}>${esc(badgeText)}</span>`
      };
    });

    const gaugeDims = slotIds.map(id => {
      const slot = gauges[id] || {};
      const value = Number(slot.value || 0);
      const requirement = selected?.requirements?.find(bound => bound.slot === id);
      const threshold = requirement?.min ?? requirement?.max ?? slot.threshold ?? 75;
      return {
        id,
        label: labels[id],
        value,
        threshold,
        focused: activeIds.has(id),
        trend: slot.trend || 'steady'
      };
    });

    const miniSlotPillsHtml = gaugeDims.map(dim => {
      const dispVal = Math.round(Math.max(0, Math.min(155, Number(dim.value || 0))));
      const isSuper = dispVal > 100;
      const trendArrow = dim.trend === 'rising' ? '↑' : (dim.trend === 'falling' ? '↓' : '');
      const cls = `aw-pheno-mini-slot${dim.focused ? ' is-focused' : ''}${isSuper ? ' is-supercritical' : ''}`;
      return `<span class="${cls}" data-aw-pheno-mini-slot="${esc(dim.id)}">${esc(dim.label)} ${dispVal}%${esc(trendArrow)}</span>`;
    }).join('');

    const gaugesPanelHtml = renderNDimViewHtml({
      renderer: 'vertical-gauges',
      theme: UI.codexTheme || 'journal',
      panelAttrs: 'data-aw-phenology-panel="1"',
      title: '◎ 五槽蓄压与现象投射',
      toggle: {
        attr: 'data-aw-pheno-gauges-toggle="1"',
        expanded: gaugesExpanded,
        title: '点击展开或收起完整五槽蓄压柱状图与现象投射提示',
        labelHtml: `<b>◎ 五槽</b> ${miniSlotPillsHtml}`,
        hintText: gaugesExpanded ? '收起详情 ▴' : '展开详情 ▾'
      },
      dimensions: gaugeDims,
      cue: result.projection?.cue || ''
    });

    const requirementsParts = (selected?.requirements || []).map(requirement => {
      const hasMin = requirement.min != null && Number.isFinite(Number(requirement.min));
      const hasMax = requirement.max != null && Number.isFinite(Number(requirement.max)) && Number(requirement.max) < 155;
      let threshold;
      if (hasMin && hasMax) threshold = `${requirement.min}%..${requirement.max}%`;
      else if (hasMin) threshold = `≥${requirement.min}%`;
      else if (hasMax) threshold = `≤${requirement.max}%`;
      else threshold = formatStageLabel(requirement.stage, requirement);
      return `<div>${esc(formatSlotLabel(requirement.slot))} ${esc(threshold)} · ${requirement.met ? '已达成' : '未达成'}</div>`;
    });
    const selectedSafetyBounds = resolveEntrySafetyBounds(selected);
    if (selectedSafetyBounds) {
      const statusSuffix = selectedSafetyBounds.met === true
        ? ' · 已达成'
        : (selectedSafetyBounds.met === false ? ' · 未达成' : '');
      const curSuffix = selectedSafetyBounds.curVal != null ? `（当前 ${selectedSafetyBounds.curVal}）` : '';
      requirementsParts.push(`<div data-aw-pheno-req-safety="1">${esc(selectedSafetyBounds.label)}${esc(curSuffix)}${esc(statusSuffix)}</div>`);
    }
    const requirements = requirementsParts.join('');

    let detailHtml = '';
    const hasPoolApi = Boolean(opts.api?.pool?.setItemMode);
    const selectedItemKey = selected ? (selected.id || selected.name) : '';
    if (!selected) {
      detailHtml = '<div class="aw-note-muted" style="margin-top:8px">当前筛选条件下暂无匹配的现象词条。</div>';
    } else {
      const selectedEncountered = isEntryEncountered(selected, unlockedMap, pickedEntry, result);
      const isNaturalEnc = isEntryNaturalEncountered(selected, unlockedMap, pickedEntry, result, UI);
      const manualMap = (UI.phenologyManualLights && UI.phenologyManualLights[selectedIdentity]) || {};
      const hasManualFields = Object.keys(manualMap).length > 0;
      const isManualEntry = Boolean(
        (UI.phenologyUnlocked && (UI.phenologyUnlocked[selectedIdentity] || UI.phenologyUnlocked[selected.name]))
        || hasManualFields
      );

      const isFullPeeked = Boolean(!browseAll && !selectedEncountered && ((UI.phenologyPeekEntryId && UI.phenologyPeekEntryId === selectedIdentity) || UI.phenologyPeekFields.has('__all__')));
      const hasPartialPeek = Boolean(!browseAll && !selectedEncountered && UI.phenologyPeekFields.size > 0);
      const isTitlePeeked = Boolean(!browseAll && !selectedEncountered && (isFullPeeked || UI.phenologyPeekFields.has('__title__')));
      const isImagePeekedSel = Boolean(!browseAll && !selectedEncountered && !isFullPeeked && UI.phenologyPeekImageId && UI.phenologyPeekImageId === selectedIdentity);
      const maskActionsHtml = !selectedEncountered ? renderEntryMaskDualActionsHtml({ pureChassis, peekActive: isFullPeeked || hasPartialPeek }) : '';
      const selectedRevealed = Boolean(browseAll || isPhenologyPrototypePlaceholder(selected) || selectedEncountered || isFullPeeked);
      const showTrueTitle = Boolean(selectedRevealed || isTitlePeeked);
      const selectedImgUrl = resolvePhenologyImageUrl(selected);
      const isWorldbookEntry = Boolean(selected.rule || selected.body || selected.baseWeight != null);
      const selectedVol = resolveEntryVolume(selected);
      const valenceText = resolveValenceLabel(selected);
      const severityText = selected.rule?.severity ? formatSeverityLabel(selected.rule.severity) : '';

      let timingText = '';
      if (Array.isArray(selected.rule?.slotGates) && selected.rule.slotGates.length) {
        timingText = selected.rule.slotGates
          .map(g => {
            const sLbl = formatSlotLabel(g.slot);
            const stLbl = formatStageLabel(g.stage, g);
            return `${sLbl}·${stLbl}`;
          })
          .join(' / ');
      }

      const pills = [];
      if (selectedVol) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-volume="1">${esc(selectedVol)}</span>`);
      }
      if (valenceText) pills.push(`<span class="aw-tag-pill">性质：${esc(valenceText)}</span>`);
      if (timingText) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-timing="1">显现时机：${esc(timingText)}</span>`);
      }
      if (severityText) {
        pills.push(`<span class="aw-tag-pill">烈度：${esc(severityText)}</span>`);
      }
      pills.push(`<span class="aw-tag-pill">${selectedEncountered ? '已收录' : '未收录'}</span>`);
      if (selectedSafetyBounds) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-safety-gate="1">${esc(selectedSafetyBounds.label)}</span>`);
      }
      if (selectedRevealed) {
        const effectLabels = formatCrossTickEffectList(selected.crossTickEffects || (selected.rule && selected.rule.crossTickEffects));
        if (effectLabels.length > 0) {
          pills.push(`<span class="aw-tag-pill" data-aw-pheno-aftermath-effects="1">余波：${esc(effectLabels.join(' / '))}</span>`);
        }
        if (selected.baseWeight != null && Number.isFinite(Number(selected.baseWeight))) {
          pills.push(`<span class="aw-tag-pill">基础权重：${esc(String(selected.baseWeight))}</span>`);
        }
      }
      const selectedCooldown = resolveEntryCooldown(selected, result);
      if (selectedCooldown > 0) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-cooldown="1">冷却余韵 · 剩 ${esc(String(selectedCooldown))} 时段</span>`);
      }

      const selectedPres = resolveCodexEntryPresentation(opts.api, 'phenology', selected);
      const selectedAdm = (selectedPres && selectedPres.admission) || selected.admission || null;
      const isSelectedCodexOnly = Boolean(selectedAdm && selectedAdm.poolEligible === false);
      if (isSelectedCodexOnly) {
        pills.push(`<span class="aw-tag-pill" data-aw-admission-badge="codex_only">${esc(selectedAdm.badgeText || '仅图鉴 · 不随机刷新')}</span>`);
      }

      const canResetEntry = Boolean(isManualEntry || isFullPeeked || hasPartialPeek || isImagePeekedSel);
      const resetTitle = canResetEntry
        ? '清除本条目字段点亮与临时偷看；若仅手动点亮则退回未收录'
        : '当前条目尚无手动点亮或临时偷看记录可重置';
      const resetBtnHtml = `<button type="button" class="aw-seg-btn" data-aw-pheno-fragment-reset="entry" data-aw-codex-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${esc(resetTitle)}">重置</button>`;

      let policyHtml = '';
      if (!isSelectedCodexOnly && hasPoolApi && selectedItemKey) {
        const pol = opts.api.pool.getItemPolicy
          ? opts.api.pool.getItemPolicy('phenology', selectedItemKey)
          : { mode: 'normal', muted: false };
        policyHtml = renderSegmentedPolicyHtml({
          mode: pol.mode,
          muted: pol.muted,
          modeAttr: 'data-aw-pheno-policy-mode',
          muteAttr: 'data-aw-pheno-policy-mute',
          ariaLabel: showTrueTitle ? `现象词条权重控制：${selected.name}` : '未知现象词条权重控制',
          extraHtml: resetBtnHtml
        });
      } else {
        policyHtml = `<span class="aw-weight-seg aw-weight-ctrl-bar" data-aw-weight-ctrl="1">${resetBtnHtml}</span>`;
      }

      const editBtnHtml = renderEditEntryBtnHtml(c, {
        domain: 'phenology',
        entryId: selected.id || selected.name
      });

      const isSharedNow = isCodexCueActive(opts, 'phenology', selected.entryId ?? selected.id ?? selected.name);
      const shareBtnHtml = `<button type="button" class="aw-chip ${isSharedNow ? 'aw-chip--on' : ''}" data-aw-codex-share-story="1"${pureChassis ? ' disabled aria-disabled="true"' : ''} title="${pureChassis ? '纯底盘模式开启中：不可写入故事正文' : (isSharedNow ? '点击撤回本回合对故事正文的同步' : '把本条现象已知信息排入下一轮故事正文')}">${isSharedNow ? '已排入下轮正文 · 点击撤回' : '告诉正文'}</button>`;

      if (!isNaturalEnc && !browseAll && !isFullPeeked && !(selectedEncountered && !hasManualFields)) {
        const maskedTitle = `??? · 未知${selectedVol || valenceText || ''}现象`;
        const regionHint = formatEntryRegionHint(selected, geo);
        const seasonHint = formatEntrySeasonHint(selected, selectedPres);
        const trendClue = timingText || '随当地环境气机自然演化';
        const clueMap = (pageState && pageState.expandedClues) || UI.phenologyExpandedClues || {};
        const clueExpanded = Boolean(clueMap[selected.id || selected.name]);

        const expandedClueHtml = clueExpanded
          ? `<div class="aw-lore-meta" data-aw-pheno-mask-reqs="1" style="margin-top:6px">
              <div class="aw-lore-lbl">触发门槛与引导线索</div>
              ${requirements || '<div class="aw-note-muted">无固定五槽数值硬锁，在对应地域与时令下即可自然触发。</div>'}
            </div>`
          : '';

        const clueBtnHtml = `<button type="button" class="aw-chip ${clueExpanded ? 'aw-chip--on' : ''}" data-aw-pheno-clue-toggle="1">${clueExpanded ? '收起触发细则 ▴' : '查看如何触发 ▾'}</button>`;
        const imgMaskedHtml = selectedImgUrl
          ? renderCodexIllustrationHtml({
            imageUrl: selectedImgUrl,
            title: selected.name,
            maskedTitle: `${maskedTitle} · 临时偷看原图`,
            concealed: true,
            isPeekedImage: isImagePeekedSel,
            nameRevealed: showTrueTitle,
            wrapAttrs: 'data-aw-pheno-img-wrap="1"',
            imgAttrs: 'data-aw-pheno-img="1"'
          })
          : '';

        const titleBarHtml = showTrueTitle
          ? `<div class="aw-card-title" data-aw-pheno-title="${selectedEncountered ? 'manual' : 'peek'}"><button type="button" class="aw-creature-fragment aw-creature-fragment--${selectedEncountered ? 'manual' : 'peek'} aw-creature-title-btn" data-aw-pheno-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="${selectedEncountered ? 'manual' : 'peek'}" aria-pressed="true" title="点击盖回遮罩">${esc(selected.name)}</button></div>`
          : `<div class="aw-card-title"><button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-pheno-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="${esc(maskedTitle)}：${fragmentMode === 'story' ? '点亮并记入图鉴' : '临时偷看真名'}" title="${fragmentMode === 'story' ? '点击点亮真名并记入图鉴（告诉故事正文）' : '点击临时翻开真名偷看一眼'}"><span class="aw-creature-mask" aria-hidden="true"></span></button><span>${esc(maskedTitle)}</span></div>`;

        const rawText = selected.body || selected.content || '';
        const fragmentSectionsHtml = formatLoreFragmentSections(rawText, selected.name, selected.summary, UI.codexTheme, {
          domain: 'phenology',
          entry: selected,
          mode: fragmentMode,
          canReveal: !pureChassis || fragmentMode === 'peek',
          manual: manualMap,
          encounter: false,
          peek: UI.phenologyPeekFields,
          browseAll: false,
          extraSections: [
            {
              key: 'trigger_reqs',
              label: '五槽与触发条件',
              style: 'aw-lore-sec',
              icon: '◈',
              text: `${trendClue} ｜ 地域：${regionHint} ｜ 时令：${seasonHint}`,
              html: requirements || '<div class="aw-note-muted">无固定五槽门槛</div>'
            }
          ]
        });

        detailHtml = renderCodexDetailCard({
          rootTag: 'section',
          rootClass: 'aw-lore-sec aw-phenology-detail aw-phenology-detail--masked',
          rootAttrs: 'data-aw-phenology-detail="1" data-aw-pheno-masked="1"',
          titleHtml: titleBarHtml,
          editBtnHtml,
          tagPillsHtml: pills.join(''),
          maskActionsHtml,
          cueBtnHtml: shareBtnHtml,
          policyBarHtml: policyHtml,
          peekBannerHtml: hasPartialPeek ? renderEntryPeekBannerHtml({ pureChassis }) : '',
          illustrationHtml: imgMaskedHtml,
          summaryHtml: `${gaugesPanelHtml}<div class="aw-lore-meta" data-aw-pheno-mask-hint="1">
            <div><span class="aw-lore-chip">所属归卷</span><span>${esc(selectedVol || '未分卷')} · ${esc(valenceText || '未知性质')}</span></div>
            <div><span class="aw-lore-chip">出没地域</span><span>${esc(regionHint)}</span></div>
            <div><span class="aw-lore-chip">趋势方向</span><span>${esc(trendClue)}（时令：${esc(seasonHint)}）</span></div>
          </div>`,
          dossierHtml: fragmentSectionsHtml,
          hookSpec: {
            mode: 'explore',
            title: '探索提示',
            text: '前往对应地域并在相应气候与生态趋势下历练，本条目将在故事命中后自动揭晓。顶部「告诉正文」只投递下一轮线索，可随时撤回；下方补录只改变本条目收录状态。',
            extraHtml: `${clueBtnHtml}${expandedClueHtml}`,
            manualBtnLabel: '手动补录图鉴',
            manualBtnAttrs: 'data-aw-pheno-manual-record="1"'
          }
        });
      } else {
        const rawText = selected.body || selected.content || '';
        const loreHtml = rawText
          ? formatLoreSections(rawText, selected.name, selected.summary, UI.codexTheme, selected)
          : `<div class="aw-lore-quote"><div class="aw-lore-lbl">景象</div><div>${esc(selected.summary || '暂无景象描述。')}</div></div>`;

        const sourceNote = isWorldbookEntry
          ? ''
          : '<div class="aw-note-muted">当前为内置现象条目，挂载 [现象] 世界书后将自动切换为世界书词条池。</div>';
        const peekBannerHtml = isFullPeeked ? renderEntryPeekBannerHtml({ pureChassis }) : '';
        const imgRevealedHtml = selectedImgUrl
          ? renderCodexIllustrationHtml({
            imageUrl: selectedImgUrl,
            title: selected.name,
            maskedTitle: `未知${selectedVol || valenceText || ''}现象 · 临时偷看原图`,
            concealed: false,
            isPeekedImage: false,
            nameRevealed: true,
            wrapAttrs: 'data-aw-pheno-img-wrap="1"',
            imgAttrs: 'data-aw-pheno-img="1"'
          })
          : '';

        const canRetractTitle = isManualEntry && !isNaturalEnc && !browseAll && fragmentMode === 'story';
        const unmaskedTitleHtml = canRetractTitle
          ? `<div class="aw-card-title" data-aw-pheno-title="manual"><button type="button" class="aw-creature-fragment aw-creature-fragment--manual aw-creature-title-btn" data-aw-pheno-title-mask="1" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="manual" aria-pressed="true" title="已手动点亮收录 · 点击撤回并盖回遮罩">${esc(selected.name)}</button></div>`
          : `<div class="aw-card-title">${esc(selected.name)}</div>`;

        detailHtml = renderCodexDetailCard({
          rootTag: 'section',
          rootClass: 'aw-lore-sec aw-phenology-detail',
          rootAttrs: 'data-aw-phenology-detail="1"',
          titleHtml: unmaskedTitleHtml,
          editBtnHtml,
          tagPillsHtml: pills.join(''),
          maskActionsHtml,
          cueBtnHtml: shareBtnHtml,
          policyBarHtml: policyHtml,
          peekBannerHtml,
          sourceNoticeHtml: sourceNote,
          illustrationHtml: imgRevealedHtml,
          summaryHtml: `${gaugesPanelHtml}<div class="aw-lore-meta"><div class="aw-lore-lbl">现象规则与触发门槛</div>${requirements || '<div class="aw-note-muted">无固定五槽门槛</div>'}</div>`,
          dossierHtml: loreHtml,
          hookSpec: (isManualEntry && !isNaturalEnc)
            ? {
              mode: 'manual_recorded',
              title: '收录提示',
              text: '本条目为手动补录，未向故事正文投递任何内容。',
              manualBtnLabel: '撤回手动补录',
              manualBtnAttrs: 'data-aw-pheno-manual-record="1"'
            }
            : { mode: 'hidden' }
        });
      }
    }

    const selectedCuePayload = () => {
      if (!selected) return null;
      const regionHint = formatEntryRegionHint(selected, geo);
      const selectedVol = resolveEntryVolume(selected);
      return {
        domain: 'phenology',
        id: selected.entryId ?? selected.id ?? selected.name,
        name: selected.name,
        region: regionHint,
        tier: selectedVol || resolveValenceLabel(selected) || '',
        groupName: selectedVol ? `世界现象 · ${selectedVol}` : '世界现象',
        noteText: selected.summary || selected.body || selected.content || ''
      };
    };

    const queueSelectedPhenologyToStory = () => {
      const payload = selectedCuePayload();
      if (!payload || !unlockAndShareCodexEntry(UI, opts, payload)) return false;
      clearPhenologyPeekState(UI, pageState);
      triggerRender(true);
      return true;
    };

    const peekSelectedPhenologyEntry = () => {
      if (!selected) return;
      UI.phenologyPeekEntryId = selectedIdentity;
      UI.phenologyPeekFields.add('__all__');
      UI.phenologyPeekFields.add('__title__');
      extractLoreFragmentList(selected.body || selected.content || '', selected.name, selected.summary, selected)
        .forEach(f => UI.phenologyPeekFields.add(f.key));
      UI.phenologyPeekFields.add('trigger_reqs');
      if (pageState) pageState.peekEntryId = selectedIdentity;
      triggerRender(true);
    };

    const confirmSelectedPhenologyToStory = () => {
      if (!selected) return;
      if (isEntryEncountered(selected, unlockedMap, pickedEntry, result)) {
        queueSelectedPhenologyToStory();
        return;
      }
      clearPhenologyPeekState(UI, pageState);
      triggerRender(true);
      openCodexConfirmDialog(UI, {
        message: '这条线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
        acceptLabel: '排入下轮正文',
        cancelLabel: '取消',
        onAccept: queueSelectedPhenologyToStory
      });
    };

    const bindDetailActions = readerEl => {
      if (!readerEl) return;

      const gaugesTog = readerEl.querySelector('[data-aw-pheno-gauges-toggle="1"]');
      if (gaugesTog) {
        gaugesTog.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          const nextExp = !gaugesExpanded;
          UI.phenologyGaugesExpanded = nextExp;
          if (pageState) pageState.gaugesExpanded = nextExp;
          triggerRender(true);
        };
      }

      const clueTog = readerEl.querySelector('[data-aw-pheno-clue-toggle="1"]');
      if (clueTog && selected) {
        clueTog.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          const key = selected.id || selected.name;
          if (!UI.phenologyExpandedClues) UI.phenologyExpandedClues = {};
          const next = !UI.phenologyExpandedClues[key];
          UI.phenologyExpandedClues[key] = next;
          if (pageState) {
            if (!pageState.expandedClues) pageState.expandedClues = {};
            pageState.expandedClues[key] = next;
          }
          triggerRender(true);
        };
      }

      const manualRecordBtn = readerEl.querySelector('[data-aw-pheno-manual-record="1"]');
      if (manualRecordBtn && selected) {
        manualRecordBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          if (isManualEntry && !isNaturalEnc) { revokeCodexManualEntries(UI, opts, 'phenology', selectedIdentity); triggerRender(true); return; }
          openCodexConfirmDialog(UI, {
            message: '将该条目手动标记为“已收录”？（适合旧档迁移或剧情已目击但未自动识别；不会强塞下轮正文，后续可随时撤回补录）',
            acceptLabel: '确认补录',
            cancelLabel: '取消',
            onAccept: () => {
              if (!UI.phenologyUnlocked) UI.phenologyUnlocked = {};
              UI.phenologyUnlocked[selectedIdentity] = true;
              UI.phenologyUnlocked[selected.name] = true;
              try { opts.api?.memo?.saveMemoNote?.(selected.name, selected.summary || selected.body || selected.content || '', { firstAt: '手动补录', region: formatEntryRegionHint(selected, geo), kind: 'entry', name: selected.name }); } catch (error) { /* session manual state remains usable */ }
              triggerRender(true);
            }
          });
        };
      }

      const resetEntryBtn = readerEl.querySelector('[data-aw-pheno-fragment-reset="entry"]');
      if (resetEntryBtn && selected) {
        resetEntryBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog || resetEntryBtn.disabled || resetEntryBtn.hasAttribute?.('disabled')) return;
          revokeCodexManualEntries(UI, opts, 'phenology', selectedIdentity);
          clearPhenologyPeekState(UI, pageState);
          triggerRender(true);
        };
      }

      const titleMaskBtn = readerEl.querySelector('[data-aw-pheno-title-mask]');
      if (titleMaskBtn && selected) {
        titleMaskBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          if (fragmentMode === 'story') {
            if (readPureChassisGuard(opts)) return;
            const isCurrentlyManual = Boolean(UI.phenologyUnlocked && (UI.phenologyUnlocked[selectedIdentity] || UI.phenologyUnlocked[selected.name]));
            if (isCurrentlyManual) {
              revokeCodexManualEntries(UI, opts, 'phenology', selectedIdentity);
            } else {
              queueSelectedPhenologyToStory();
            }
            triggerRender(true);
          } else {
            if (UI.phenologyPeekFields.has('__title__')) {
              UI.phenologyPeekFields.delete('__title__');
            } else {
              UI.phenologyPeekFields.add('__title__');
            }
            triggerRender(true);
          }
        };
      }

      readerEl.querySelectorAll('[data-aw-codex-fragment]').forEach(btn => {
        if (String(btn.tagName || '').toLowerCase() !== 'button') return;
        btn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog || !selected) return;
          const key = btn.getAttribute('data-aw-codex-fragment');
          if (!key) return;
          if (fragmentMode === 'story') {
            if (readPureChassisGuard(opts)) return;
            if (!UI.phenologyManualLights[selectedIdentity]) UI.phenologyManualLights[selectedIdentity] = {};
            const curMap = UI.phenologyManualLights[selectedIdentity];
            if (curMap[key]) {
              delete curMap[key];
              if (Object.keys(curMap).length === 0) {
                revokeCodexManualEntries(UI, opts, 'phenology', selectedIdentity);
              }
            } else {
              curMap[key] = true;
              queueSelectedPhenologyToStory();
            }
            triggerRender(true);
          } else {
            if (UI.phenologyPeekFields.has(key)) {
              UI.phenologyPeekFields.delete(key);
            } else {
              UI.phenologyPeekFields.add(key);
            }
            triggerRender(true);
          }
        };
      });

      const peekBtn = readerEl.querySelector('[data-aw-codex-peek-entry="1"]');
      if (peekBtn && selected) {
        peekBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          UI.phenologyPeekEntryId = selectedIdentity;
          UI.phenologyPeekFields.add('__all__');
          UI.phenologyPeekFields.add('__title__');
          extractLoreFragmentList(selected.body || selected.content || '', selected.name, selected.summary, selected)
            .forEach(f => UI.phenologyPeekFields.add(f.key));
          UI.phenologyPeekFields.add('trigger_reqs');
          if (pageState) pageState.peekEntryId = selectedIdentity;
          triggerRender(true);
        };
      }

      const rehideBtn = readerEl.querySelector('[data-aw-codex-rehide-entry="1"]');
      if (rehideBtn && selected) {
        rehideBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog) return;
          clearPhenologyPeekState(UI, pageState);
          triggerRender(true);
        };
      }

      const askStoryBtn = readerEl.querySelector('[data-aw-codex-ask-story="1"]');
      if (askStoryBtn && selected) {
        askStoryBtn.onclick = ev => {
          ev.stopPropagation();
          const encNow = isEntryEncountered(selected, unlockedMap, pickedEntry, result);
          const dispLbl = (encNow || browseAll || UI.phenologyPeekEntryId === selectedIdentity || UI.phenologyPeekFields.has('__title__'))
            ? selected.name
            : `未知${resolveEntryVolume(selected) || resolveValenceLabel(selected) || ''}现象`;
          askCodexInStory(UI, opts, {
            domain: 'phenology',
            id: selected.entryId ?? selected.id ?? selected.name,
            name: selected.name,
            displayLabel: dispLbl,
            onUpdated: () => triggerRender(true)
          });
          triggerRender(true);
        };
      }
      const shareStoryBtn = readerEl.querySelector('[data-aw-codex-share-story="1"]');
      if (shareStoryBtn && selected) {
        shareStoryBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (UI.codexConfirmDialog || readPureChassisGuard(opts)) return;
          const payload = selectedCuePayload();
          if (!payload) return;
          if (!isEntryEncountered(selected, unlockedMap, pickedEntry, result) && !isCodexCueActive(opts, 'phenology', selected.entryId ?? selected.id ?? selected.w3Id ?? selected.name)) {
            confirmSelectedPhenologyToStory();
            return;
          }
          toggleStoryShareForUnlockedEntry(UI, opts, payload);
          triggerRender(true);
        };
      }

      const selectedImgUrlNow = selected ? resolvePhenologyImageUrl(selected) : '';
      if (selected && selectedImgUrlNow) {
        const selectedEncNow = isEntryEncountered(selected, unlockedMap, pickedEntry, result);
        const isPeekedSelNow = Boolean(!browseAll && !selectedEncNow && (UI.phenologyPeekEntryId === selectedIdentity || UI.phenologyPeekFields.has('__all__')));
        const titlePeekedNow = Boolean(!browseAll && !selectedEncNow && (isPeekedSelNow || UI.phenologyPeekFields.has('__title__')));
        const revealedNow = Boolean(browseAll || isPhenologyPrototypePlaceholder(selected) || selectedEncNow || isPeekedSelNow);
        const selectedVol = resolveEntryVolume(selected);
        const valenceText = resolveValenceLabel(selected);
        bindCodexIllustrationEvents(readerEl, {
          doc: resolveCodexOwnerDoc(c.host, UI) || readerEl.ownerDocument,
          imageUrl: selectedImgUrlNow,
          title: selected.name,
          maskedTitle: `未知${selectedVol || valenceText || ''}现象 · 临时偷看原图`,
          subtitle: selectedVol ? `${selectedVol} · ${valenceText || '现象'}` : (valenceText || '世界现象'),
          concealed: !revealedNow,
          nameRevealed: revealedNow || titlePeekedNow,
          themeSourceEl: UI.codexModal,
          onToggleImagePeek: nextPeek => {
            const val = nextPeek ? selectedIdentity : '';
            UI.phenologyPeekImageId = val;
            if (pageState) pageState.peekImageEntryId = val;
            triggerRender(true);
          }
        });
      }

      if (selected) {
        bindDetailEditEntryAction(readerEl, c, {
          domain: 'phenology',
          entry: selected,
          entryId: selected.id || selected.name,
          onRender: triggerRender
        });
      }

      if (!hasPoolApi || !selectedItemKey) return;
      bindSegmentedPolicyEvents(readerEl, {
        modeAttr: 'data-aw-pheno-policy-mode',
        muteAttr: 'data-aw-pheno-policy-mute',
        isLocked: () => Boolean(UI.codexConfirmDialog),
        onModeChange: mode => {
          Promise.resolve(opts.api.pool.setItemMode('phenology', selectedItemKey, mode)).then(() => triggerRender(true));
        },
        onMuteToggle: () => {
          if (typeof opts.api.pool.toggleItemMuted === 'function') {
            Promise.resolve(opts.api.pool.toggleItemMuted('phenology', selectedItemKey)).then(() => triggerRender(true));
          }
        }
      });
    };

    const { readerEl } = mountWorkbenchSplitPanes(shell, c, {
      entryKey: selected?.id || '',
      listSelector: '.aw-phenology-list',
      readerSelector: '.aw-phenology-reader',
      readerClass: 'aw-phenology-reader',
      listDataAttr: 'data-aw-phenology-list',
      keepListScroll: true,
      readerHtml: selected ? detailHtml : `${gaugesPanelHtml}${detailHtml}`,
      dirCfg: {
        items: dirItems,
        headerSlotHtml: poolBannerHtml,
        listClass: 'aw-phenology-list',
        listAttrs: 'data-aw-phenology-list="1"',
        pickAttrName: 'data-aw-phenology-pick',
        emptyText: '当前筛选条件下暂无现象条目。',
        isLocked: () => Boolean(UI.codexConfirmDialog),
        onSelect: token => {
          const resolvedId = (token && pickTokenMap[token]) || token || '';
          if (resolvedId !== UI.phenologySelectedId) {
            clearPhenologyPeekState(UI, pageState);
          }
          UI.phenologySelectedId = resolvedId;
          triggerRender(true);
        }
      }
    });
    bindDetailActions(readerEl);
  }

  return {
    id: 'phenology',
    label: '现象',
    tabLabel: '现象',
    title: '现象图鉴',
    order: 30,
    splitRatio: [0.95, 1.35],
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      return Boolean(opts.api?.domains?.getEvaluatedState || typeof opts.getCreatureState === 'function' || typeof opts.getPhenology === 'function');
    },
    initialState: () => ({
      search: '',
      selectedId: '',
      volume: 'all',
      valence: 'all',
      onlyHere: false,
      severity: 'all',
      trend: 'all',
      gaugesExpanded: false,
      peekEntryId: '',
      peekImageEntryId: ''
    }),
    onOpenTerm(termName, pageState, liveCtx) {
      const targetUI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      const name = String(termName || '');
      if (targetUI) targetUI.phenologySelectedId = name;
      if (pageState) pageState.selectedId = name;
    },
    render: renderPhenologyCodexPage
  };
}

module.exports = {
  DEFAULT_PHENO_VOLUMES,
  createPhenologyCodexPage
};
