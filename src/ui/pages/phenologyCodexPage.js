const { esc } = require('../host/domUtils');
const {
  cleanIllustrationUrl,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  readPureChassisGuard,
  readActiveMemoShareName,
  unlockAndShareCodexEntry,
  toggleStoryShareForUnlockedEntry,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml
} = require('../host/overlayManager');
const { mountWorkbenchSplitPanes } = require('../units/directoryTreeUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSegmentedPolicyHtml, bindSegmentedPolicyEvents, updateWorkbenchFilterBar } = require('../units/filterToolbarUnit');
const { formatLoreSections } = require('../units/loreArticleUnit');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  renderEditEntryBtnHtml,
  bindDetailEditEntryAction
} = require('../units/splitShellUnit');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../regions');
const { getEffectiveGeo } = require('../../effectiveGeo');

const DEFAULT_PHENO_VOLUMES = ['自然', '生态', '人文社会'];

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
    if (fallback && !isUnmappedAsciiToken(fallback)) return fallback;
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
    parts.push(`🛡 动态安全度 ${hasS ? Math.round(Number(rawS)) : '—'}`);
    if (hasE) parts.push(`基线 ${Math.round(Number(rawE))}`);
    if (modeLabel) parts.push(modeLabel);
    const provisional = Boolean((snap && snap.timeProvisional === true) || (view && view.timeProvisional === true));
    const provisionalHtml = provisional
      ? ' <span class="aw-tag-pill" data-aw-pheno-time-provisional="1" title="开局参考时间（待正文或变量锚定后转为确定时间）">⏳ 参考时间</span>'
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
    if (direct) return direct;
    const body = String(entry.body || entry.content || '');
    const m = body.match(/^\s*现象归卷\s*[:：]\s*([^\r\n]+)/m);
    return m ? m[1].trim() : '';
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

    const excludedRegSet = new Set(Array.isArray(r.excludedRegions) ? r.excludedRegions : []);
    const excludedSubSet = new Set(normalizeSubIds(r.excludedSubRegions, geo));

    const rawRegions = Array.isArray(r.regions) ? r.regions : [];
    const rawWhole = Array.isArray(r.wholeRegionIds) ? r.wholeRegionIds : [];
    const rawSubs = normalizeSubIds(r.subRegions, geo);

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

    const subRestrictedParents = new Set();
    coveredSubIds.forEach(sid => {
      const sr = subRegionById[sid];
      if (sr && sr.regionId) subRestrictedParents.add(sr.regionId);
    });

    rawRegions.forEach(rid => {
      const treatWhole = r.wholeRegion === true || rawSubs.length === 0 || !subRestrictedParents.has(rid);
      addRegOrLegacy(rid, treatWhole);
    });

    const isContinentWide = r.globalScope === 'always'
      || (rawRegions.length === 0 && rawWhole.length === 0 && rawSubs.length === 0 && r.wholeRegion !== false);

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
    if (!regId && !subId) return true;

    const r = entry.rule || {};
    if (curLoc && curLoc.sanctuary && r.valence !== 'good' && r.allowSanctuary !== true && r.globalScope !== 'always') {
      return false;
    }
    const cov = expandEntryGeoCoverage(entry, geo);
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
    const geoLines = body.match(/^\s*(?:适用大区|适用子区|常见地带)\s*[:：]\s*([^\r\n]+)/gm);
    if (geoLines) parts.push(...geoLines);

    return parts.join(' ');
  }

  function formatEntryRegionHint(entry, geo) {
    const cov = expandEntryGeoCoverage(entry, geo);
    const totalRegs = (geo && Array.isArray(geo.regions) && geo.regions.length) ? geo.regions.length : 15;
    if (cov.isContinentWide && cov.excludedRegSet.size === 0 && cov.excludedSubSet.size === 0) {
      return '全大陆广域';
    }
    const regionById = (geo && geo.regionById) || {};
    const regNames = Array.from(cov.coveredRegIds)
      .map(rid => (regionById[rid] && (regionById[rid].shortName || regionById[rid].name)) || '')
      .filter(Boolean);
    if (regNames.length >= Math.max(10, totalRegs - 2)) {
      return '全大陆多数大区';
    }
    if (regNames.length > 0) {
      return regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '');
    }
    const body = String((entry && (entry.body || entry.content)) || '');
    const m = body.match(/^\s*(?:适用大区|常见地带)\s*[:：]\s*([^\r\n]+)/m);
    if (m && m[1].trim()) return m[1].trim();
    return '待探索地域';
  }

  function formatEntrySeasonHint(entry) {
    const r = (entry && entry.rule) || {};
    if (Array.isArray(r.months) && r.months.length) {
      return `${r.months.join('/')}月`;
    }
    if (Array.isArray(r.seasons) && r.seasons.length) {
      const sNames = r.seasons.map(s => SEASON_LABELS[s] || String(s)).filter(s => !isUnmappedAsciiToken(s));
      if (sNames.length) return sNames.join('、');
    }
    const body = String((entry && (entry.body || entry.content)) || '');
    const m = body.match(/^\s*(?:时令倾向|时令|适用月份)\s*[:：]\s*([^\r\n]+)/m);
    if (m && m[1].trim()) return m[1].trim();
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
    const mergeObj = src => {
      if (!src) return;
      if (Array.isArray(src)) {
        src.forEach(k => { if (k) map[String(k)] = true; });
      } else if (src instanceof Set) {
        src.forEach(k => { if (k) map[String(k)] = true; });
      } else if (typeof src === 'object') {
        Object.keys(src).forEach(k => { if (src[k]) map[k] = src[k]; });
      }
    };
    try {
      const prog = opts.api?.codex?.getDomainProgress ? opts.api.codex.getDomainProgress('phenology') : null;
      if (prog) mergeObj(prog.unlocked || prog.seen || prog.items);
    } catch (e) { /* ignore */ }
    try {
      const wxCodex = opts.api?.codex?.getDomainCodex
        ? opts.api.codex.getDomainCodex('weather')
        : (typeof opts.getCodex === 'function' ? opts.getCodex() : null);
      if (wxCodex && wxCodex.unlocked) mergeObj(wxCodex.unlocked);
    } catch (e) { /* ignore */ }
    if (result) {
      mergeObj(result.unlocked);
      if (result.journalState) mergeObj(result.journalState.unlocked);
    }
    mergeObj(UI.phenologyUnlocked);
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

  function isEntryEncountered(entry, unlockedMap, pickedEntry, result) {
    if (!entry) return false;
    if (entry.unlocked || entry.seen) return true;
    if (unlockedMap && (unlockedMap[entry.id] || unlockedMap[entry.name])) return true;
    if (pickedEntry && (pickedEntry.id === entry.id || pickedEntry.name === entry.name)) return true;
    if (resolveEntryCooldown(entry, result) > 0) return true;
    return false;
  }

  function renderPhenologyCodexPage(liveCtx, shell, pageState, extraOpts) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const opts = c.opts || {};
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
        }
      } catch (e) { /* ignore */ }
    }
    UI._phenologyManualChatRev = chatRev;
    const unlockedMap = collectUnlockedPhenologyMap(UI, opts, result);
    const pureChassis = readPureChassisGuard(opts);
    const activeShareName = readActiveMemoShareName(opts);

    const browseAll = (pageState && pageState.browseAll !== undefined)
      ? Boolean(pageState.browseAll)
      : (UI.phenologyBrowseAll !== undefined ? Boolean(UI.phenologyBrowseAll) : true);
    const gaugesExpanded = (pageState && pageState.gaugesExpanded !== undefined)
      ? Boolean(pageState.gaugesExpanded)
      : Boolean(UI.phenologyGaugesExpanded);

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

    const entries = allEntries.filter(entry => {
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

      const revealed = Boolean(browseAll || isEntryEncountered(entry, unlockedMap, pickedEntry, result));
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

    const selected = entries.find(entry => entry.id === UI.phenologySelectedId || entry.name === UI.phenologySelectedId) || entries[0];
    const selectedIdentity = selected ? String(selected.id || selected.name || '') : '';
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
      const maskToggleHtml = `<button type="button" class="aw-chip ${browseAll ? 'aw-chip--on' : ''}" data-aw-pheno-cx="toggle-mask" data-aw-cx="toggle-all" aria-pressed="${browseAll ? 'true' : 'false'}" title="隐藏：未遭遇现象以探索遮罩展示线索；全览：直接查阅全部现象档案">${browseAll ? '全览' : '隐藏'}</button>`;
      const updatedHead = updateWorkbenchShellHeader(shell, {
        ctx: c,
        domainId: 'phenology',
        headKey: `pheno|${browseAll}|${active.length}|${encounteredCount}|${allEntries.length}|${safetyMonitorHtml}|${Boolean(UI.codexDevOpen)}|${UI.codexTheme || 'journal'}`,
        sharedActions: true,
        titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">现象</span> <span class="aw-tag-pill" data-aw-pheno-progress="1">已探索 ${encounteredCount}/${allEntries.length}</span> <span class="aw-tag-pill">${active.length ? `当前激活现象 ${active.length}` : '现象蓄压五槽'}</span> ${safetyMonitorHtml}</div>`,
        pageActionsHtml: maskToggleHtml,
        onRender: triggerRender
      });
      if (updatedHead && shell.headDiv) {
        const maskBtn = shell.headDiv.querySelector('[data-aw-pheno-cx="toggle-mask"]');
        if (maskBtn) {
          maskBtn.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const nextVal = !browseAll;
            UI.phenologyBrowseAll = nextVal;
            if (pageState) pageState.browseAll = nextVal;
            triggerRender(true);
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
          const nextVal = (val === 'all' || activeValence === val) ? 'all' : val;
          if (pageState) pageState.valence = nextVal;
          UI.phenologyValenceFilter = nextVal;
          triggerRender(true);
        }
      });
    });

    filterControls.push({
      id: 'only-here',
      label: '📍 仅看当前地点',
      active: onlyHere,
      ariaPressed: onlyHere,
      attrName: 'data-aw-pheno-here-filter',
      attrValue: '1',
      title: '仅展示在当前所在大区/子区可发生的现象词条',
      onClick: () => {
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
      filterKey: `${ activeVolume }|${ activeValence }|${ onlyHere }|${ activeSeverity }|${ activeTrend }|${ browseAll }|${ entries.length }|${ allEntries.length }|${ volumeOptions.join(',') }`,
      searchPlaceholder: '搜现象、大区、子区或城名（如挽歌堡/铁炉堡）…',
      searchValue: (pageState && pageState.search) || '',
      controls: filterControls,
      handlers: {
        selectAttr: 'data-aw-pheno-select',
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

    const pickTokenMap = Object.create(null);
    const dirItems = entries.map((entry, idx) => {
      const reqs = Array.isArray(entry.requirements) && entry.requirements.length ? entry.requirements : [];
      const progress = reqs.length
        ? Math.round(Math.min(1, ...reqs.map(requirement => Number(requirement.ratio) || 0)) * 100)
        : 0;
      const catLabel = resolveValenceLabel(entry) || '现象';
      const volLabel = resolveEntryVolume(entry);
      const isPicked = Boolean(pickedEntry && (pickedEntry.id === entry.id || pickedEntry.name === entry.name));
      const cdSlots = resolveEntryCooldown(entry, result);
      const encountered = isEntryEncountered(entry, unlockedMap, pickedEntry, result);
      const entryIdentity = String(entry.id || entry.name || '');
      const isPeekedRow = Boolean(entry === selected && !browseAll && !encountered && UI.phenologyPeekEntryId && UI.phenologyPeekEntryId === entryIdentity);
      const revealed = Boolean(browseAll || encountered || isPeekedRow);
      const pickToken = revealed ? entry.id : `masked:${idx}`;
      pickTokenMap[pickToken] = entry.id;

      let badgeText;
      let badgeState;
      if (isPicked) {
        badgeText = '本轮命中';
        badgeState = 'picked';
      } else if (cdSlots > 0) {
        badgeText = '冷却中';
        badgeState = 'cooldown';
      } else if (isPeekedRow) {
        badgeText = '👁 偷看中';
        badgeState = 'peeked';
      } else if (entry.active) {
        badgeText = '达标待抽';
        badgeState = 'active';
      } else {
        badgeText = `蓄压 ${progress}%`;
        badgeState = 'charging';
      }

      const maskedTitle = `??? · 未知${volLabel || catLabel}现象`;
      return {
        id: pickToken,
        pickAttrName: 'data-aw-phenology-pick',
        pickAttrValue: pickToken,
        active: entry === selected,
        locked: !revealed,
        title: revealed ? entry.name : maskedTitle,
        subtitle: volLabel ? `[${volLabel}·${catLabel}]` : `[${catLabel}]`,
        badgeHtml: `<span class="aw-tag-pill" data-aw-pheno-badge="${badgeState}">${esc(badgeText)}</span>`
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
      requirementsParts.push(`<div data-aw-pheno-req-safety="1">🛡 ${esc(selectedSafetyBounds.label)}${esc(curSuffix)}${esc(statusSuffix)}</div>`);
    }
    const requirements = requirementsParts.join('');

    let detailHtml = '';
    const hasPoolApi = Boolean(opts.api?.pool?.setItemMode);
    const selectedItemKey = selected ? (selected.id || selected.name) : '';
    if (!selected) {
      detailHtml = '<div class="aw-note-muted" style="margin-top:8px">当前筛选条件下暂无匹配的现象词条。</div>';
    } else {
      const selectedEncountered = isEntryEncountered(selected, unlockedMap, pickedEntry, result);
      const isPeekedSel = Boolean(!browseAll && !selectedEncountered && UI.phenologyPeekEntryId && UI.phenologyPeekEntryId === selectedIdentity);
      const isImagePeekedSel = Boolean(!browseAll && !selectedEncountered && !isPeekedSel && UI.phenologyPeekImageId && UI.phenologyPeekImageId === selectedIdentity);
      const selectedRevealed = Boolean(browseAll || selectedEncountered || isPeekedSel);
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
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-volume="1">📜 ${esc(selectedVol)}</span>`);
      }
      if (valenceText) pills.push(`<span class="aw-tag-pill">性质：${esc(valenceText)}</span>`);
      if (timingText) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-timing="1">显现时机：${esc(timingText)}</span>`);
      }
      if (severityText) {
        pills.push(`<span class="aw-tag-pill">烈度：${esc(severityText)}</span>`);
      }
      if (selectedSafetyBounds) {
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-safety-gate="1">🛡 ${esc(selectedSafetyBounds.label)}</span>`);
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
        pills.push(`<span class="aw-tag-pill" data-aw-pheno-cooldown="1">⏳ 冷却余韵 · 剩 ${esc(String(selectedCooldown))} 时段</span>`);
      }

      let policyHtml = '';
      if (hasPoolApi && selectedItemKey) {
        const pol = opts.api.pool.getItemPolicy
          ? opts.api.pool.getItemPolicy('phenology', selectedItemKey)
          : { mode: 'normal', muted: false };
        policyHtml = renderSegmentedPolicyHtml({
          mode: pol.mode,
          muted: pol.muted,
          modeAttr: 'data-aw-pheno-policy-mode',
          muteAttr: 'data-aw-pheno-policy-mute',
          ariaLabel: selectedRevealed ? `现象词条权重控制：${selected.name}` : '未知现象词条权重控制'
        });
      }

      if (!selectedRevealed) {
        const maskedTitle = `??? · 未知${selectedVol || valenceText || ''}现象`;
        const regionHint = formatEntryRegionHint(selected, geo);
        const seasonHint = formatEntrySeasonHint(selected);
        const trendClue = timingText || '随当地环境气机自然演化';
        const clueMap = (pageState && pageState.expandedClues) || UI.phenologyExpandedClues || {};
        const clueExpanded = Boolean(clueMap[selected.id || selected.name]);

        const expandedClueHtml = clueExpanded
          ? `<div class="aw-lore-meta" data-aw-pheno-mask-reqs="1" style="margin-top:6px">
              <div class="aw-lore-lbl">触发门槛与引导线索</div>
              ${requirements || '<div class="aw-note-muted">无固定五槽数值硬锁，在对应地域与时令下即可自然触发。</div>'}
            </div>`
          : '';

        const clueBtnHtml = `<button type="button" class="aw-chip ${clueExpanded ? 'aw-chip--on' : ''}" data-aw-pheno-clue-toggle="1">${clueExpanded ? '收起触发细则 ▴' : '🔍 查看如何触发 ▾'}</button>`;
        const imgMaskedHtml = selectedImgUrl
          ? renderCodexIllustrationHtml({
            imageUrl: selectedImgUrl,
            title: selected.name,
            maskedTitle: `${maskedTitle} · 临时偷看原图`,
            concealed: true,
            isPeekedImage: isImagePeekedSel,
            nameRevealed: false,
            wrapAttrs: 'data-aw-pheno-img-wrap="1"',
            imgAttrs: 'data-aw-pheno-img="1"'
          })
          : '';

        detailHtml = `<section class="aw-lore-sec aw-phenology-detail aw-phenology-detail--masked" data-aw-phenology-detail="1" data-aw-pheno-masked="1">
          <div class="aw-card-head" style="margin-bottom:6px;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <div class="aw-card-title">${esc(maskedTitle)}</div>
            <div style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">${policyHtml}</div>
          </div>
          <div class="aw-chip-row">${pills.join('')}</div>
          ${imgMaskedHtml}
          <div class="aw-lore-meta" data-aw-pheno-mask-hint="1">
            <div><span class="aw-lore-chip">所属归卷</span><span>${esc(selectedVol || '未分卷')} · ${esc(valenceText || '未知性质')}</span></div>
            <div><span class="aw-lore-chip">出没地域</span><span>${esc(regionHint)}</span></div>
            <div><span class="aw-lore-chip">趋势方向</span><span>${esc(trendClue)}（时令：${esc(seasonHint)}）</span></div>
          </div>
          <div class="aw-lore-hook">
            <div class="aw-lore-lbl">探索提示</div>
            <div class="aw-lore-txt">前往对应地域并在相应气候与生态趋势下历练，本条目将在故事命中后自动揭晓；也可在下方选择「偷偷看」临时查阅，或「记入图鉴 / 告诉正文」永久录入。</div>
            ${renderEntryMaskDualActionsHtml({ pureChassis, extraBtnsHtml: clueBtnHtml })}
          </div>
          ${expandedClueHtml}
        </section>`;
      } else {
        const rawText = selected.body || selected.content || '';
        const loreHtml = rawText
          ? formatLoreSections(rawText, selected.name, selected.summary, UI.codexTheme, selected)
          : `<div class="aw-lore-quote"><div class="aw-lore-lbl">景象</div><div>${esc(selected.summary || '暂无景象描述。')}</div></div>`;

        const sourceNote = isWorldbookEntry
          ? ''
          : '<div class="aw-note-muted">当前为内置现象条目，挂载 [现象] 世界书后将自动切换为世界书词条池。</div>';
        const editBtnHtml = renderEditEntryBtnHtml(c, {
          domain: 'phenology',
          entryId: selected.id || selected.name
        });
        const isSharedNow = activeShareName === selected.name;
        const shareBtnHtml = selectedEncountered
          ? `<button type="button" class="aw-chip ${isSharedNow ? 'aw-chip--on' : ''}" data-aw-codex-share-story="1"${pureChassis ? ' disabled aria-disabled="true"' : ''} title="${pureChassis ? '纯底盘模式开启中：不可写入故事正文' : (isSharedNow ? '点击撤回本回合对故事正文的同步' : '把本条现象已知信息同步给当前回合故事正文')}">${isSharedNow ? '✓ 本轮已同步正文' : '📣 告诉正文'}</button>`
          : '';
        const peekBannerHtml = isPeekedSel ? renderEntryPeekBannerHtml({ pureChassis }) : '';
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

        detailHtml = `<section class="aw-lore-sec aw-phenology-detail" data-aw-phenology-detail="1">
          <div class="aw-card-head" style="margin-bottom:6px;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <div class="aw-card-title">${esc(selected.name)}</div>
            <div style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">${shareBtnHtml}${editBtnHtml}${policyHtml}</div>
          </div>
          ${peekBannerHtml}
          <div class="aw-chip-row">${pills.join('')}</div>
          ${sourceNote}
          ${imgRevealedHtml}
          ${loreHtml}
          <div class="aw-lore-meta"><div class="aw-lore-lbl">现象规则与触发门槛</div>${requirements || '<div class="aw-note-muted">无固定五槽门槛</div>'}</div>
        </section>`;
      }
    }

    const bindDetailActions = readerEl => {
      if (!readerEl) return;

      const gaugesTog = readerEl.querySelector('[data-aw-pheno-gauges-toggle="1"]');
      if (gaugesTog) {
        gaugesTog.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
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

      const peekBtn = readerEl.querySelector('[data-aw-codex-peek-entry="1"]');
      if (peekBtn && selected) {
        peekBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          UI.phenologyPeekEntryId = selectedIdentity;
          if (pageState) pageState.peekEntryId = selectedIdentity;
          triggerRender(true);
        };
      }

      const rehideBtn = readerEl.querySelector('[data-aw-codex-rehide-entry="1"]');
      if (rehideBtn && selected) {
        rehideBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          UI.phenologyPeekEntryId = '';
          UI.phenologyPeekImageId = '';
          if (pageState) {
            pageState.peekEntryId = '';
            pageState.peekImageEntryId = '';
          }
          triggerRender(true);
        };
      }

      const storyUnlockBtns = readerEl.querySelectorAll('[data-aw-codex-story-unlock="1"]');
      if (storyUnlockBtns && storyUnlockBtns.length && selected) {
        storyUnlockBtns.forEach(btn => {
          btn.onclick = ev => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (readPureChassisGuard(opts)) return;
            const regionHint = formatEntryRegionHint(selected, geo);
            const selectedVol = resolveEntryVolume(selected);
            unlockAndShareCodexEntry(UI, opts, {
              domain: 'phenology',
              id: selectedIdentity,
              name: selected.name,
              region: regionHint,
              tier: selectedVol || resolveValenceLabel(selected) || '',
              groupName: selectedVol ? `世界现象 · ${selectedVol}` : '世界现象',
              noteText: selected.summary || selected.body || selected.content || ''
            });
            if (pageState) {
              pageState.peekEntryId = '';
              pageState.peekImageEntryId = '';
            }
            triggerRender(true);
          };
        });
      }

      const shareStoryBtn = readerEl.querySelector('[data-aw-codex-share-story="1"]');
      if (shareStoryBtn && selected) {
        shareStoryBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (readPureChassisGuard(opts)) return;
          const regionHint = formatEntryRegionHint(selected, geo);
          const selectedVol = resolveEntryVolume(selected);
          toggleStoryShareForUnlockedEntry(opts, {
            name: selected.name,
            firstAt: '图鉴探索',
            region: regionHint,
            groupName: selectedVol ? `世界现象 · ${selectedVol}` : '世界现象',
            noteText: selected.summary || selected.body || selected.content || ''
          });
          triggerRender(true);
        };
      }

      const selectedImgUrlNow = selected ? resolvePhenologyImageUrl(selected) : '';
      if (selected && selectedImgUrlNow) {
        const selectedEncNow = isEntryEncountered(selected, unlockedMap, pickedEntry, result);
        const isPeekedSelNow = Boolean(!browseAll && !selectedEncNow && UI.phenologyPeekEntryId === selectedIdentity);
        const revealedNow = Boolean(browseAll || selectedEncNow || isPeekedSelNow);
        const selectedVol = resolveEntryVolume(selected);
        const valenceText = resolveValenceLabel(selected);
        bindCodexIllustrationEvents(readerEl, {
          doc: UI.doc,
          imageUrl: selectedImgUrlNow,
          title: selected.name,
          maskedTitle: `未知${selectedVol || valenceText || ''}现象 · 临时偷看原图`,
          subtitle: selectedVol ? `${selectedVol} · ${valenceText || '现象'}` : (valenceText || '世界现象'),
          concealed: !revealedNow,
          nameRevealed: revealedNow,
          themeSourceEl: UI.codexModal,
          onToggleImagePeek: nextPeek => {
            const val = nextPeek ? selectedIdentity : '';
            UI.phenologyPeekImageId = val;
            if (pageState) pageState.peekImageEntryId = val;
            triggerRender(true);
          }
        });
      }

      if (selected && (browseAll || isEntryEncountered(selected, unlockedMap, pickedEntry, result) || UI.phenologyPeekEntryId === selectedIdentity)) {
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
      listSelector: '.aw-phenology-list',
      readerSelector: '.aw-phenology-reader',
      readerClass: 'aw-phenology-reader',
      listDataAttr: 'data-aw-phenology-list',
      keepListScroll: true,
      readerHtml: `${gaugesPanelHtml}${detailHtml}`,
      dirCfg: {
        items: dirItems,
        listClass: 'aw-phenology-list',
        listAttrs: 'data-aw-phenology-list="1"',
        pickAttrName: 'data-aw-phenology-pick',
        emptyText: '当前筛选条件下暂无现象条目。',
        onSelect: token => {
          const resolvedId = (token && pickTokenMap[token]) || token || '';
          if (resolvedId !== UI.phenologySelectedId) {
            UI.phenologyPeekEntryId = '';
            UI.phenologyPeekImageId = '';
            if (pageState) {
              pageState.peekEntryId = '';
              pageState.peekImageEntryId = '';
            }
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
    label: '🌾 现象',
    tabLabel: '🌾 现象',
    title: '现象监测',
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
